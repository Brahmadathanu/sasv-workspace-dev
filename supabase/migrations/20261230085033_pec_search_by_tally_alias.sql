-- Procurement Execution Console: every item search also finds an item by its Tally alias.
--
-- Adds one condition to four existing search functions, next to the item-name condition. Nothing else in them
-- changes: same signatures, columns, ordering, totals, owner and grants (CREATE OR REPLACE keeps both).
-- The alias is matched as plain text, ignoring case; % _ ( ) , have no special meaning.
-- Each function is patched from its live definition, and only if that definition is the reviewed one (md5) and
-- the condition is found exactly once. Anything else stops the whole migration with no change.
--
-- Rollback: run the same block with the two texts of each step exchanged and without the md5 check, then
--   DROP FUNCTION public.proc_pec_item_ids_by_alias(text, bigint);
--   DROP FUNCTION app_private.pec_alias_item_ids(text);

-- Items with an active alias containing the text. A blank text matches nothing.
CREATE FUNCTION app_private.pec_alias_item_ids(p_q text)
 RETURNS bigint[]
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $fn$
 SELECT coalesce(array_agg(DISTINCT a.inv_stock_item_id), '{}'::bigint[])
   FROM public.inv_stock_item_tally_master_alias a
  WHERE a.active
    AND nullif(btrim(p_q), '') IS NOT NULL
    AND strpos(lower(a.alias_text), lower(btrim(p_q))) > 0;
$fn$;
REVOKE ALL ON FUNCTION app_private.pec_alias_item_ids(text) FROM PUBLIC, anon, authenticated;

-- For the item pickers: the first 50 active items by name whose alias contains the text.
CREATE FUNCTION public.proc_pec_item_ids_by_alias(p_q text, p_material_class_id bigint DEFAULT NULL)
 RETURNS bigint[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $fn$
BEGIN
 PERFORM public.require_permission('module:procurement-execution-console', false);
 RETURN (SELECT coalesce(array_agg(x.stock_item_id), '{}'::bigint[]) FROM (
   SELECT i.stock_item_id
     FROM public.v_inv_stock_item_with_class i
    WHERE i.active
      AND (p_material_class_id IS NULL OR i.category_id = p_material_class_id)
      AND i.stock_item_id = ANY ((SELECT app_private.pec_alias_item_ids(p_q))::bigint[])
    ORDER BY i.name, i.stock_item_id
    LIMIT 50) x);
END $fn$;
REVOKE ALL ON FUNCTION public.proc_pec_item_ids_by_alias(text, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.proc_pec_item_ids_by_alias(text, bigint) TO authenticated, service_role;

DO $patch$
DECLARE
 s record;
 v_def text;
BEGIN
 FOR s IN SELECT * FROM (VALUES
  -- Procurement Action Queue
  (1, 'public.proc_procurement_action_queue_paged_pec_internal(bigint,text,bigint,text,text,text,text,integer,integer)',
   'fb241b2dd515cfcabfc8fa0d2ba344b3',
   $a$or e.stock_item_name ilike ('%' || trim(p_q) || '%')$a$,
   $b$or e.stock_item_name ilike ('%' || trim(p_q) || '%') or e.stock_item_id = any ((select app_private.pec_alias_item_ids(p_q))::bigint[])$b$),
  -- Vendor-wise Buying List (page, vendor options and split items all read this one)
  (2, 'public.proc_vendorwise_buylist_filtered_pec_internal(bigint,text,text,text,text)',
   'b098fe60bd37c6b16f0b59ae4a94de27',
   $a$or b.stock_item_name ilike$a$,
   $b$or b.stock_item_id = any ((select app_private.pec_alias_item_ids(p_q))::bigint[]) or b.stock_item_name ilike$b$),
  -- Excess Purchases: search box, then the Item filter
  (3, 'public.proc_pec_purchase_excess_filtered_paged(text,text,date,date,numeric,text,text,boolean,integer,integer)',
   '1b0a8ae7ed575e942108788beb08ffce',
   $a$strpos(lower(coalesce(f.stock_item_name,'')),lower(p_q))>0$a$,
   $b$strpos(lower(coalesce(f.stock_item_name,'')),lower(p_q))>0 OR f.stock_item_id=ANY((SELECT app_private.pec_alias_item_ids(p_q))::bigint[])$b$),
  (4, 'public.proc_pec_purchase_excess_filtered_paged(text,text,date,date,numeric,text,text,boolean,integer,integer)',
   NULL,
   $a$strpos(lower(coalesce(f.stock_item_code,'')),lower(p_item_q))>0$a$,
   $b$strpos(lower(coalesce(f.stock_item_code,'')),lower(p_item_q))>0 OR f.stock_item_id=ANY((SELECT app_private.pec_alias_item_ids(p_item_q))::bigint[])$b$),
  -- Purchase Allocations (summary, indent, material, vendor and trail all read this one)
  (5, 'public._proc_pec_pa_report(text,date,date,text,text,text,text,text,integer,integer,bigint,bigint,bigint,text,bigint)',
   'be5d3d22e5626106678c0cbd1d7302d8',
   $a$strpos(lower(i.code),lower(btrim(p_q)))>0$a$,
   $b$strpos(lower(i.code),lower(btrim(p_q)))>0 or e.stock_item_id=any((select app_private.pec_alias_item_ids(p_q))::bigint[])$b$)
 ) AS t(step, fn, reviewed_md5, old_text, new_text) ORDER BY step
 LOOP
  v_def := pg_get_functiondef(s.fn::regprocedure);
  IF s.reviewed_md5 IS NOT NULL AND md5(v_def) <> s.reviewed_md5 THEN
   RAISE EXCEPTION '% is not the reviewed version; nothing was changed', s.fn;
  END IF;
  IF (length(v_def) - length(replace(v_def, s.old_text, ''))) <> length(s.old_text) THEN
   RAISE EXCEPTION 'Search condition not found exactly once in %; nothing was changed', s.fn;
  END IF;
  EXECUTE replace(v_def, s.old_text, s.new_text);
 END LOOP;
END $patch$;

NOTIFY pgrst, 'reload schema';
