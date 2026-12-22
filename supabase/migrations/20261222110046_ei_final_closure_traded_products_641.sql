-- SASV EI final closure (#641) -- canonical traded-product master, one alias identity for Sales/Stock, manufacturing safeguards.
-- Forward-only. No data is written except the new column default. No table other than public.products is altered. No grant is widened.
--   A. public.products.is_traded_product boolean NOT NULL DEFAULT false (metadata-only add; every existing row = false; is_pto untouched).
--   B. public.rpc_create_product / public.rpc_update_product: ONE new optional trailing argument p_is_traded_product (the old
--      argument lists are dropped so PostgREST never sees two overloads) and one additive result column is_traded_product.
--      Omitted/NULL on update preserves the stored flag (never resets true). A change requires an approval reference and fails
--      closed when the product has manufacturing history or active SKUs. The flag change is captured by the existing
--      product_master_audit old/new snapshots.
--   C. costing.fn_sku_activation_missing_items: manufacturing-only essentials (PM BOM, batch size, route) are reported as
--      not_applicable for traded products; MRP policy and selling-price/GST policy stay mandatory; pack/UOM validity is added.
--      Behaviour and output for is_traded_product=false are unchanged. The activation trigger is untouched.
--   D. Manufacturing boundaries: v_product_bulk_consolidated_effective (single source of batch/BMR/fill planning) excludes traded
--      products; authoritative manufacturing writers and plan tables refuse traded products through one guard function.
--   E. One SKU alias identity = normalize_key (as already used by sales, the governed alias writer and its UNIQUE index); the stock
--      resolver views are moved onto the identical expression; precondition proves no prior stock mapping changes.
--   F. public.stock_checker_query: additive is_traded_product row field, optional filters.traded ('only'|'exclude') and additive
--      totals value_traded / value_manufactured. Old response keys are unchanged.
-- Rollback: scripts/periodic-reporting/ei-final-closure-641-rollback.sql.

SET LOCAL lock_timeout = '3s';

-- BEGIN PREIMAGE GUARD (fixture runs strip only this block; production runs it unmodified)
DO $guard$
DECLARE bad text;
BEGIN
 IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='products' AND column_name='is_traded_product') THEN
  RAISE EXCEPTION 'is_traded_product already exists';
 END IF;
 SELECT string_agg(v.sig,', ') INTO bad FROM (VALUES
  ('f','public.rpc_create_product(text,integer,text,text,text,numeric,boolean,boolean,integer,integer,boolean,text,text)','ce845251dc98693ad74bc2f9d2fbc5a3'),
  ('f','public.rpc_update_product(integer,text,integer,text,text,text,numeric,boolean,boolean,integer,integer,boolean,text,text)','edfa3694c7fffda0145b52bb78f413a2'),
  ('f','costing.fn_sku_activation_missing_items(bigint,bigint)','d6cbf7e9518a2ca6433a49921ad3b38c'),
  ('f','public.stock_checker_query(jsonb,integer,integer,text,text)','a37b0f4ab3d1ceb3b5f8bdd097dbf19c'),
  ('v','public.v_product_bulk_consolidated_effective','c7c3b71aa62f3bde6b22e2fc2a2dde34'),
  ('v','public.v_stock_to_ids','eb354c4244afa177bb4aa99e495978c4'),
  ('v','public.v_unmapped_stock_today','2cb18a1063d4aa8dd25c38ef7b262752'),
  ('v','public.v_stock_checker','411ed8444ddf5823b1e33f69f6d8c191'),
  -- sales alias consumers that this migration deliberately does NOT change; drift here would invalidate the single-identity proof
  ('v','public.v_sales_daily_normalized','0b745127a99e140c8477558ce524b1a7'),
  ('v','public.v_sales_unmapped_skus','bccc1b7fd5d72a7023d5c0db3828a153'),
  ('v','app_private.ei_sales_sku_keys','1b80c297b5789d3054ad6ad674386f1f'),
  ('f','public.upsert_sku_alias(text,integer,text)','f2f033bf33aa75e3626455bb12d130bd')
 ) v(k,sig,m) WHERE md5(CASE v.k WHEN 'f' THEN pg_get_functiondef(v.sig::regprocedure) ELSE pg_get_viewdef(v.sig::regclass) END) IS DISTINCT FROM v.m;
 IF bad IS NOT NULL THEN RAISE EXCEPTION 'source guard: pre-image changed for %',bad; END IF;
END $guard$;
-- END PREIMAGE GUARD

-- A. canonical flag ---------------------------------------------------------------------------------------------------------
ALTER TABLE public.products ADD COLUMN is_traded_product boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.products.is_traded_product IS
 'Canonical: product is acquired for resale and not manufactured by SASV. Governed by rpc_create_product/rpc_update_product only. Distinct from is_pto. Never inferred from group or name.';

-- E. ONE SKU alias identity: public.normalize_key(alias_text), already used by the governed writer (upsert_sku_alias, its advisory lock and
-- conflict check), the existing UNIQUE index uq_sku_aliases_normalized_alias_text (race-safe for every writer), v_sales_daily_normalized,
-- v_sales_unmapped_skus, app_private.ei_sales_sku_keys, v_sales_item_classification / sales_item_scope (scope alias_key) and 12 Sales
-- EI functions. The Stock Checker resolver views are moved onto the SAME expression, so stock and sales cannot disagree. No normaliser is
-- redefined and no sales object is modified. Precondition: for every distinct stock item name the set of SKUs resolved by the old stock rule
-- (alias_key = f_norm_key(name)) equals the set resolved by normalize_key, i.e. no prior mapped result changes; otherwise fail closed.
DO $coll$
DECLARE n int;
BEGIN
 SELECT count(*) INTO n FROM (
  SELECT x.name,
   (SELECT array_agg(DISTINCT a.sku_id ORDER BY a.sku_id) FROM public.sku_aliases a WHERE a.alias_key = public.f_norm_key(x.name)) old_set,
   (SELECT array_agg(DISTINCT a.sku_id ORDER BY a.sku_id) FROM public.sku_aliases a WHERE public.normalize_key(a.alias_text) = public.normalize_key(x.name)) new_set
  FROM (SELECT DISTINCT tally_item_name AS name FROM public.tally_stock_by_name) x) d
 WHERE d.old_set IS DISTINCT FROM d.new_set;
 IF n > 0 THEN RAISE EXCEPTION 'stock alias resolution would change for % item names; reconcile aliases/source names first', n; END IF;
END $coll$;

CREATE OR REPLACE VIEW public.v_stock_to_ids AS
 SELECT s.as_of_date, s.godown_label, s.tally_item_name, s.qty_units, ga.godown_id, sa.sku_id
 FROM ((public.tally_stock_by_name s
   LEFT JOIN public.godown_aliases ga ON ((ga.alias_key = lower(btrim(s.godown_label)))))
   LEFT JOIN public.sku_aliases sa ON ((public.normalize_key(sa.alias_text) = public.normalize_key(s.tally_item_name))));

CREATE OR REPLACE VIEW public.v_unmapped_stock_today AS
 WITH d AS (
   SELECT CASE WHEN (EXISTS (SELECT 1 FROM public.tally_stock_by_name WHERE tally_stock_by_name.as_of_date = CURRENT_DATE)) THEN CURRENT_DATE
               ELSE (SELECT max(tally_stock_by_name.as_of_date) FROM public.tally_stock_by_name) END AS as_of_date
 )
 SELECT s.as_of_date, s.godown_label, s.tally_item_name,
        sum(s.qty_units) AS qty_units, sum(s.stock_value) AS stock_value,
        (ga.godown_id IS NULL) AS missing_godown_map, (sa.sku_id IS NULL) AS missing_sku_map
 FROM (((public.tally_stock_by_name s
   JOIN d ON ((d.as_of_date = s.as_of_date)))
   LEFT JOIN public.godown_aliases ga ON ((ga.alias_key = lower(btrim(s.godown_label)))))
   LEFT JOIN public.sku_aliases sa ON ((public.normalize_key(sa.alias_text) = public.normalize_key(s.tally_item_name))))
 WHERE ((ga.godown_id IS NULL) OR (sa.sku_id IS NULL))
 GROUP BY s.as_of_date, s.godown_label, s.tally_item_name, ga.godown_id, sa.sku_id
 ORDER BY (sum(s.stock_value)) DESC NULLS LAST, (sum(s.qty_units)) DESC NULLS LAST;

-- D. manufacturing safeguards ---------------------------------------------------------------------------------------------------
-- Blockers for classifying an existing product as traded: any manufacturing history or any active SKU.
CREATE FUNCTION app_private.fn_traded_reclassification_blockers(p_product_id integer) RETURNS text[]
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, costing, pg_temp
AS $f$
DECLARE r text[] := '{}'; t text; cnt bigint;
BEGIN
 FOREACH t IN ARRAY ARRAY['public.bmr_details','public.batch_plan_lines','public.batch_plan_batches','public.manual_plan_lines',
   'public.production_qty_overrides','public.production_batch_size_ref','public.rm_bom_header','costing.product_process_route',
   'costing.production_route_family_product_map','costing.sku_manufacturing_cop_snapshot'] LOOP
  EXECUTE format('SELECT count(*) FROM %s WHERE product_id = $1', t) INTO cnt USING p_product_id;
  IF cnt > 0 THEN r := r || (t || ':' || cnt); END IF;
 END LOOP;
 SELECT count(*) INTO cnt FROM public.plm_bom_header h JOIN public.product_skus s ON s.id = h.sku_id WHERE s.product_id = p_product_id;
 IF cnt > 0 THEN r := r || ('public.plm_bom_header:' || cnt); END IF;
 SELECT count(*) INTO cnt FROM public.product_skus WHERE product_id = p_product_id AND is_active;
 IF cnt > 0 THEN r := r || ('active_skus:' || cnt); END IF;
 RETURN r;
END $f$;
REVOKE ALL ON FUNCTION app_private.fn_traded_reclassification_blockers(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_private.fn_traded_reclassification_blockers(integer) TO service_role;

CREATE FUNCTION app_private.fn_reject_traded_manufacturing_write() RETURNS trigger
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $f$
DECLARE v_traded boolean;
BEGIN
 IF TG_ARGV[0] = 'sku' THEN
  SELECT p.is_traded_product INTO v_traded FROM public.product_skus s JOIN public.products p ON p.id = s.product_id
   WHERE s.id = (to_jsonb(NEW) ->> 'sku_id')::bigint;
 ELSE
  SELECT p.is_traded_product INTO v_traded FROM public.products p WHERE p.id = (to_jsonb(NEW) ->> 'product_id')::bigint;
 END IF;
 IF v_traded IS TRUE THEN
  RAISE EXCEPTION 'TRADED_PRODUCT_NOT_MANUFACTURED: % cannot reference a traded product', TG_TABLE_SCHEMA || '.' || TG_TABLE_NAME
   USING ERRCODE = '23514', HINT = 'Traded products are acquired for resale and are excluded from manufacturing planning, BMR, BOM, routes and costing.';
 END IF;
 RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION app_private.fn_reject_traded_manufacturing_write() FROM PUBLIC, anon, authenticated;

DO $trg$
DECLARE r record;
BEGIN
 FOR r IN SELECT * FROM (VALUES
   ('public','bmr_details','product_id'),('public','manual_plan_lines','product_id'),('public','production_qty_overrides','product_id'),
   ('public','production_batch_size_ref','product_id'),('public','rm_bom_header','product_id'),('public','batch_plan_lines','product_id'),
   ('public','batch_plan_batches','product_id'),('public','plm_bom_header','sku_id'),('public','mrp_plm_fill_plan_monthly','sku_id'),
   ('costing','product_process_route','product_id'),('costing','production_route_family_product_map','product_id')
  ) v(s,t,c) LOOP
  EXECUTE format('CREATE TRIGGER trg_ei_traded_product_manufacturing_guard BEFORE INSERT OR UPDATE OF %I ON %I.%I FOR EACH ROW EXECUTE FUNCTION app_private.fn_reject_traded_manufacturing_write(%L)',
    r.c, r.s, r.t, CASE WHEN r.c = 'sku_id' THEN 'sku' ELSE 'product' END);
 END LOOP;
END $trg$;

-- batch / BMR / fill planning source: one filter at the single choke point (v_product_bulk_consolidated only feeds this view).
DO $v$
DECLARE d text := pg_get_viewdef('public.v_product_bulk_consolidated_effective'::regclass); a text := '(product.status = ''Active''::text)';
BEGIN
 IF (length(d) - length(replace(d, a, ''))) / length(a) <> 1 THEN RAISE EXCEPTION 'effective view anchor not unique'; END IF;
 d := replace(d, a, a || ' AND (product.is_traded_product IS NOT TRUE)');
 EXECUTE 'CREATE OR REPLACE VIEW public.v_product_bulk_consolidated_effective AS ' || rtrim(d, E';\n ');
END $v$;

-- Stock Checker visibility: held stock of traded products is shown independent of commercial SKU activation (activation still requires
-- approved MRP and selling-price/GST policy). Only the stock-checker origin branch is widened; the fill-planner branch (v_fill_inputs) and the
-- forecast branch keep requiring an active SKU, so traded SKUs never enter fill planning and no demand is implied.
DO $vsc$
DECLARE d text := pg_get_viewdef('public.v_stock_checker'::regclass); a text := '(p.id = s.sku_id) AND p.is_active';
BEGIN
 IF (length(d) - length(replace(d, a, ''))) / length(a) <> 1 THEN RAISE EXCEPTION 'v_stock_checker anchor not unique'; END IF;
 d := replace(d, a, '(p.id = s.sku_id) AND (p.is_active OR (EXISTS ( SELECT 1 FROM products tp WHERE ((tp.id = p.product_id) AND (tp.is_traded_product IS TRUE)))))');
 EXECUTE 'CREATE OR REPLACE VIEW public.v_stock_checker AS ' || rtrim(d, E';\n ');
END $vsc$;

-- C. activation: traded products skip manufacturing-only essentials; everything else identical -------------------------------------
CREATE OR REPLACE FUNCTION costing.fn_sku_activation_missing_items(p_sku_id bigint, p_product_id bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'costing', 'public', 'pg_temp'
AS $function$
declare
  v_product_id bigint;
  v_period date;
  v_val date;
  v_missing jsonb := '[]'::jsonb;
  v_na jsonb := '[]'::jsonb;
  v_family bigint;
  v_valid jsonb;
  v_traded boolean;
  v_sku public.product_skus%rowtype;
begin
  v_product_id := coalesce(p_product_id, (select s.product_id from public.product_skus s where s.id = p_sku_id));
  if v_product_id is null then
    raise exception 'SKU % not found', p_sku_id;
  end if;
  select p.is_traded_product into v_traded from public.products p where p.id = v_product_id;
  v_traded := coalesce(v_traded, false);

  -- Current governed costing period = latest period; its valuation date is the as-of date.
  select cp.period_start, cp.valuation_date into v_period, v_val
  from costing.cost_periods cp order by cp.period_start desc limit 1;
  v_val := greatest(coalesce(v_val, current_date), (now() at time zone 'Asia/Kolkata')::date);  -- CI-038a

  if v_traded then
    -- Manufacturing-only essentials are NOT_APPLICABLE for a product acquired for resale; they are never satisfied by dummy data.
    v_na := jsonb_build_array(
      jsonb_build_object('code','PM_BOM_REVISION','reason','TRADED_PRODUCT'),
      jsonb_build_object('code','BATCH_SIZE_REFERENCE','reason','TRADED_PRODUCT'),
      jsonb_build_object('code','MANUFACTURING_ROUTE','reason','TRADED_PRODUCT'));
    select * into v_sku from public.product_skus s where s.id = p_sku_id;
    if not found or v_sku.pack_size is null or v_sku.pack_size <= 0 or btrim(coalesce(v_sku.uom, '')) = '' then
      v_missing := v_missing || jsonb_build_object('code','PACK_UOM_VALID','label','Valid positive pack size and UOM','where','Manage Products > SKUs');
    end if;
  else
    -- (1) Approved PM-BOM revision (SKU level)
    if not exists (select 1 from public.plm_sku_bom_revision_as_of(p_sku_id, v_val) b where b.id is not null) then
      v_missing := v_missing || jsonb_build_object('code','PM_BOM_REVISION','label','Approved packing-material BOM','where','PM BOM Manager');
    end if;

    -- (2) Batch-size reference (product level)
    if not exists (select 1 from public.production_batch_size_ref b
                   where b.product_id = v_product_id and b.is_active
                     and b.effective_from <= v_val and (b.effective_to is null or b.effective_to >= v_val)) then
      v_missing := v_missing || jsonb_build_object('code','BATCH_SIZE_REFERENCE','label','Batch size reference','where','Batch Sizes (Supply / Batch Plan)');
    end if;

    -- (3) Production route READY (single-product version of costing.fn_product_process_route_readiness)
    v_family := costing.fn_resolve_route_family_for_product(v_product_id::int, v_val);
    v_valid  := costing.fn_validate_effective_product_process_route(v_product_id::int, v_val);
    if v_family is null
       or not exists (select 1 from costing.production_route_family_route r
                      where r.route_family_id = v_family and r.archived_at is null and r.status = 'APPROVED'
                        and r.effective_from <= v_val and (r.effective_to is null or r.effective_to >= v_val))
       or not coalesce((v_valid->>'valid')::boolean, false) then
      v_missing := v_missing || jsonb_build_object('code','MANUFACTURING_ROUTE','label','Production route','where','Production Route Manager');
    end if;
  end if;

  -- (4) MRP policy
  if coalesce((select m.resolution_status from costing.fn_resolve_sku_mrp_as_of(p_sku_id, v_val) m limit 1), '') <> 'RESOLVED' then
    v_missing := v_missing || jsonb_build_object('code','MRP_POLICY','label','MRP policy','where','Pricing Policy Manager > MRP');
  end if;

  -- (5) Selling-price / GST policy
  if coalesce((select x.resolution_status from costing.fn_resolve_sku_selling_price_policy_as_of(p_sku_id, v_val) x limit 1), '') <> 'RESOLVED' then
    v_missing := v_missing || jsonb_build_object('code','SELLING_PRICE_POLICY','label','Selling price / GST policy','where','Pricing Policy Manager > Selling & scheme policies');
  end if;

  if v_traded then
    return jsonb_build_object('sku_id', p_sku_id, 'period_start', v_period, 'as_of_date', v_val, 'missing', v_missing,
                              'is_traded_product', true, 'not_applicable', v_na);
  end if;
  return jsonb_build_object('sku_id', p_sku_id, 'period_start', v_period, 'as_of_date', v_val, 'missing', v_missing);
end
$function$;

-- B. governed product writers (argument list change => drop old, create new, restore ACL) ---------------------------------------
DROP FUNCTION public.rpc_create_product(text,integer,text,text,text,numeric,boolean,boolean,integer,integer,boolean,text,text);
DROP FUNCTION public.rpc_update_product(integer,text,integer,text,text,text,numeric,boolean,boolean,integer,integer,boolean,text,text);

CREATE FUNCTION public.rpc_create_product(p_item text, p_sub_group_id integer, p_malayalam_name text, p_status text, p_uom_base text, p_conversion_to_base numeric, p_is_seasonal boolean, p_is_llt boolean, p_manufacture_lead_time_months integer, p_season_profile_id integer, p_is_pto boolean, p_reason text, p_approval_reference text DEFAULT NULL::text, p_is_traded_product boolean DEFAULT NULL::boolean)
 RETURNS TABLE(product_id integer, item text, sub_group_id integer, malayalam_name text, status text, uom_base text, conversion_to_base numeric, is_seasonal boolean, is_llt boolean, manufacture_lead_time_months integer, season_profile_id integer, is_pto boolean, is_traded_product boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_actor uuid;
    v_item text;
    v_status text;
    v_uom_base text;
    v_reason text;
    v_approval_reference text;
    v_traded boolean;
    v_inserted public.products%rowtype;
begin
    perform public.require_permission('module:manage-products', true);

    v_actor := auth.uid();
    if v_actor is null then
        raise exception 'Not authenticated';
    end if;

    v_item := btrim(coalesce(p_item, ''));
    v_status := initcap(lower(btrim(coalesce(p_status, ''))));
    v_uom_base := nullif(btrim(coalesce(p_uom_base, '')), '');
    v_reason := btrim(coalesce(p_reason, ''));
    v_approval_reference := nullif(btrim(coalesce(p_approval_reference, '')), '');
    v_traded := coalesce(p_is_traded_product, false);

    if v_item = '' then raise exception 'Product name is required'; end if;
    if v_reason = '' then raise exception 'Product creation reason is required'; end if;
    if v_status not in ('Active', 'Inactive') then raise exception 'Product status must be Active or Inactive'; end if;
    if v_traded and v_approval_reference is null then
        raise exception 'Approval reference is required to create a traded product';
    end if;

    if p_sub_group_id is null or not exists (select 1 from public.sub_groups sg where sg.id = p_sub_group_id) then
        raise exception 'Valid product subgroup is required';
    end if;

    if (v_uom_base is null and p_conversion_to_base is not null) or (v_uom_base is not null and p_conversion_to_base is null) then
        raise exception 'Base UOM and conversion-to-base must either both be supplied or both be null';
    end if;
    if v_uom_base is not null and v_uom_base not in ('Kg', 'L', 'Nos') then
        raise exception 'Base UOM must be Kg, L or Nos';
    end if;
    if p_conversion_to_base is not null and p_conversion_to_base <= 0 then
        raise exception 'Conversion-to-base must be greater than zero';
    end if;
    if p_manufacture_lead_time_months is not null and p_manufacture_lead_time_months < 0 then
        raise exception 'Manufacturing lead time cannot be negative';
    end if;
    if p_season_profile_id is not null and not exists (select 1 from public.season_profile sp where sp.id = p_season_profile_id) then
        raise exception 'Season profile % does not exist', p_season_profile_id;
    end if;

    perform pg_advisory_xact_lock(hashtext('PRODUCT_NAME:' || public.normalize_key(v_item)));

    if exists (select 1 from public.products p where public.normalize_key(p.item) = public.normalize_key(v_item)) then
        raise exception 'A product with normalized name "%" already exists', public.normalize_key(v_item);
    end if;

    insert into public.products (item, sub_group_id, malayalam_name, status, uom_base, conversion_to_base, is_seasonal, is_llt,
                                 manufacture_lead_time_months, season_profile_id, is_pto, is_traded_product)
    values (v_item, p_sub_group_id, nullif(btrim(coalesce(p_malayalam_name, '')), ''), v_status, v_uom_base, p_conversion_to_base,
            coalesce(p_is_seasonal, false), coalesce(p_is_llt, false), p_manufacture_lead_time_months, p_season_profile_id,
            coalesce(p_is_pto, false), v_traded)
    returning * into v_inserted;

    insert into public.product_master_audit (product_id, event_type, old_snapshot, new_snapshot, reason, approval_reference, actor_user_id)
    values (v_inserted.id, 'CREATE', null, to_jsonb(v_inserted), v_reason, v_approval_reference, v_actor);

    return query
    select v_inserted.id, v_inserted.item, v_inserted.sub_group_id, v_inserted.malayalam_name, v_inserted.status, v_inserted.uom_base,
           v_inserted.conversion_to_base, coalesce(v_inserted.is_seasonal, false), coalesce(v_inserted.is_llt, false),
           v_inserted.manufacture_lead_time_months, v_inserted.season_profile_id, v_inserted.is_pto, v_inserted.is_traded_product;
end;
$function$;

CREATE FUNCTION public.rpc_update_product(p_product_id integer, p_item text, p_sub_group_id integer, p_malayalam_name text, p_status text, p_uom_base text, p_conversion_to_base numeric, p_is_seasonal boolean, p_is_llt boolean, p_manufacture_lead_time_months integer, p_season_profile_id integer, p_is_pto boolean, p_reason text, p_approval_reference text DEFAULT NULL::text, p_is_traded_product boolean DEFAULT NULL::boolean)
 RETURNS TABLE(product_id integer, item text, sub_group_id integer, malayalam_name text, status text, uom_base text, conversion_to_base numeric, is_seasonal boolean, is_llt boolean, manufacture_lead_time_months integer, season_profile_id integer, is_pto boolean, audit_event_type text, is_traded_product boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_actor uuid;
    v_item text;
    v_status text;
    v_uom_base text;
    v_reason text;
    v_approval_reference text;
    v_event_type text;
    v_target_traded boolean;
    v_blockers text[];
    v_old public.products%rowtype;
    v_new public.products%rowtype;
begin
    perform public.require_permission('module:manage-products', true);

    v_actor := auth.uid();
    if v_actor is null then
        raise exception 'Not authenticated';
    end if;
    if p_product_id is null then
        raise exception 'Product ID is required';
    end if;

    v_item := btrim(coalesce(p_item, ''));
    v_status := initcap(lower(btrim(coalesce(p_status, ''))));
    v_uom_base := nullif(btrim(coalesce(p_uom_base, '')), '');
    v_reason := btrim(coalesce(p_reason, ''));
    v_approval_reference := nullif(btrim(coalesce(p_approval_reference, '')), '');

    if v_item = '' then raise exception 'Product name is required'; end if;
    if v_reason = '' then raise exception 'Product update reason is required'; end if;
    if v_status not in ('Active', 'Inactive') then raise exception 'Product status must be Active or Inactive'; end if;

    if p_sub_group_id is null or not exists (select 1 from public.sub_groups sg where sg.id = p_sub_group_id) then
        raise exception 'Valid product subgroup is required';
    end if;
    if (v_uom_base is null and p_conversion_to_base is not null) or (v_uom_base is not null and p_conversion_to_base is null) then
        raise exception 'Base UOM and conversion-to-base must either both be supplied or both be null';
    end if;
    if v_uom_base is not null and v_uom_base not in ('Kg', 'L', 'Nos') then
        raise exception 'Base UOM must be Kg, L or Nos';
    end if;
    if p_conversion_to_base is not null and p_conversion_to_base <= 0 then
        raise exception 'Conversion-to-base must be greater than zero';
    end if;
    if p_manufacture_lead_time_months is not null and p_manufacture_lead_time_months < 0 then
        raise exception 'Manufacturing lead time cannot be negative';
    end if;
    if p_season_profile_id is not null and not exists (select 1 from public.season_profile sp where sp.id = p_season_profile_id) then
        raise exception 'Season profile % does not exist', p_season_profile_id;
    end if;

    select * into v_old from public.products p where p.id = p_product_id for update;
    if not found then
        raise exception 'Product % does not exist', p_product_id;
    end if;

    perform pg_advisory_xact_lock(hashtext('PRODUCT_NAME:' || public.normalize_key(v_item)));

    if exists (select 1 from public.products p where p.id <> p_product_id and public.normalize_key(p.item) = public.normalize_key(v_item)) then
        raise exception 'Another product with normalized name "%" already exists', public.normalize_key(v_item);
    end if;

    -- Trade classification: omitted or NULL preserves the stored flag (a legacy caller can never reset a true flag).
    v_target_traded := coalesce(p_is_traded_product, v_old.is_traded_product);
    if v_target_traded is distinct from v_old.is_traded_product then
        if v_approval_reference is null then
            raise exception 'Approval reference is required to change product trade classification';
        end if;
        if v_target_traded then
            v_blockers := app_private.fn_traded_reclassification_blockers(p_product_id);
            if coalesce(array_length(v_blockers, 1), 0) > 0 then
                raise exception using errcode = '23514',
                    message = 'Cannot classify product as traded: manufacturing history or active SKUs exist',
                    detail = array_to_string(v_blockers, '; '),
                    hint = 'Deactivate SKUs and resolve manufacturing records through governed review first; history is never hidden.';
            end if;
        elsif exists (select 1 from public.product_skus s where s.product_id = p_product_id and s.is_active) then
            raise exception using errcode = '23514',
                message = 'Cannot reclassify traded product as manufactured while it has active SKUs',
                hint = 'Deactivate the SKUs first; manufacturing essentials are required before reactivation.';
        end if;
    end if;

    if v_old.status is distinct from v_status then
        if v_status = 'Active' then v_event_type := 'ACTIVATE'; else v_event_type := 'DEACTIVATE'; end if;
    else
        v_event_type := 'UPDATE';
    end if;

    update public.products p
    set item = v_item,
        sub_group_id = p_sub_group_id,
        malayalam_name = nullif(btrim(coalesce(p_malayalam_name, '')), ''),
        status = v_status,
        uom_base = v_uom_base,
        conversion_to_base = p_conversion_to_base,
        is_seasonal = coalesce(p_is_seasonal, false),
        is_llt = coalesce(p_is_llt, false),
        manufacture_lead_time_months = p_manufacture_lead_time_months,
        season_profile_id = p_season_profile_id,
        is_pto = coalesce(p_is_pto, false),
        is_traded_product = v_target_traded
    where p.id = p_product_id
    returning * into v_new;

    insert into public.product_master_audit (product_id, event_type, old_snapshot, new_snapshot, reason, approval_reference, actor_user_id)
    values (v_new.id, v_event_type, to_jsonb(v_old), to_jsonb(v_new), v_reason, v_approval_reference, v_actor);

    return query
    select v_new.id, v_new.item, v_new.sub_group_id, v_new.malayalam_name, v_new.status, v_new.uom_base, v_new.conversion_to_base,
           coalesce(v_new.is_seasonal, false), coalesce(v_new.is_llt, false), v_new.manufacture_lead_time_months,
           v_new.season_profile_id, v_new.is_pto, v_event_type, v_new.is_traded_product;
end;
$function$;

REVOKE ALL ON FUNCTION public.rpc_create_product(text,integer,text,text,text,numeric,boolean,boolean,integer,integer,boolean,text,text,boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_update_product(integer,text,integer,text,text,text,numeric,boolean,boolean,integer,integer,boolean,text,text,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_product(text,integer,text,text,text,numeric,boolean,boolean,integer,integer,boolean,text,text,boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_update_product(integer,text,integer,text,text,text,numeric,boolean,boolean,integer,integer,boolean,text,text,boolean) TO authenticated, service_role;

-- F. Stock Checker: additive flag, filter and traded/manufactured totals --------------------------------------------------------
DO $sc$
DECLARE d text := pg_get_functiondef('public.stock_checker_query(jsonb,integer,integer,text,text)'::regprocedure);
 PROCEDURE_ANCHORS text[][] := ARRAY[
  ARRAY['q_samples boolean := coalesce((p_filters #>> ''{quick,samples}'')::boolean, false);',
        E'q_samples boolean := coalesce((p_filters #>> ''{quick,samples}'')::boolean, false);\r\n  f_traded text := lower(nullif(btrim(coalesce(p_filters->>''traded'','''')), ''''));'],
  ARRAY['-- validate sort dir',
        E'if f_traded is not null and f_traded not in (''only'',''exclude'') then\r\n    raise exception ''Invalid traded filter: use only or exclude'';\r\n  end if;\r\n\r\n  -- validate sort dir'],
  ARRAY[E'select *\r\n    from public.v_stock_checker v',
        E'select v.*, coalesce((select pp.is_traded_product from public.products pp where pp.id = v.product_id), false) as is_traded_product, (select ps.is_active from public.product_skus ps where ps.id = v.sku_id) as sku_is_active\r\n    from public.v_stock_checker v'],
  ARRAY['and (f_category_id is null or v.category_id = f_category_id)',
        E'and (f_category_id is null or v.category_id = f_category_id)\r\n      and (f_traded is null or (f_traded = ''only'') = coalesce((select pp.is_traded_product from public.products pp where pp.id = v.product_id), false))'],
  ARRAY['v_sum_ov numeric := 0;', E'v_sum_ov numeric := 0;\r\n  v_sum_tr numeric := 0;'],
  ARRAY['coalesce(sum(stock_value_overall),0)::numeric as s_ov',
        E'coalesce(sum(stock_value_overall),0)::numeric as s_ov,\r\n      coalesce(sum(stock_value_overall) filter (where is_traded_product),0)::numeric as s_tr'],
  ARRAY['(select s_ov from stats),', E'(select s_ov from stats),\r\n    (select s_tr from stats),'],
  ARRAY['into v_count, v_sum_ik, v_sum_kkd, v_sum_ok, v_sum_ov, v_rows', 'into v_count, v_sum_ik, v_sum_kkd, v_sum_ok, v_sum_ov, v_sum_tr, v_rows'],
  ARRAY['''value_overall'', v_sum_ov', '''value_overall'', v_sum_ov, ''value_traded'', v_sum_tr, ''value_manufactured'', v_sum_ov - v_sum_tr']
 ];
 i int;
BEGIN
 FOR i IN 1 .. array_length(PROCEDURE_ANCHORS, 1) LOOP
  IF (length(d) - length(replace(d, PROCEDURE_ANCHORS[i][1], ''))) / length(PROCEDURE_ANCHORS[i][1]) <> 1 THEN
   RAISE EXCEPTION 'stock_checker_query anchor % not unique', i;
  END IF;
  d := replace(d, PROCEDURE_ANCHORS[i][1], PROCEDURE_ANCHORS[i][2]);
 END LOOP;
 EXECUTE d;
END $sc$;

NOTIFY pgrst, 'reload schema';
