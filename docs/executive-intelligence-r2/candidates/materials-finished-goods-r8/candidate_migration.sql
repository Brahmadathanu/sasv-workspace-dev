-- CANDIDATE — NOT APPLIED. Executive Intelligence R8: Materials Inventory and Finished Goods server extension.
-- Prepared by the client package for ChatGPT's independent review and production implementation. Claude applies nothing.
--
-- Principles
--  * Evolve the canonical contract: the two installed paged RPCs keep their name, their first four arguments, their defaults and
--    every returned column. New arguments are OPTIONAL and trailing, new columns are appended, so an installed client that sends
--    only (p_source_kind|p_mos_filter, p_search, p_limit, p_offset) keeps working unchanged. No versioned duplicate endpoint.
--  * One canonical scope definition per lens (app_private.ei_inventory_scope / ei_fg_scope) feeds BOTH the page and the analytics RPC,
--    so a filtered total can never disagree with the rows it describes.
--  * Authorisation is the installed lens gate app_private.ei_read_lens('materials'|'finished-goods'); denial raises 42501 on the new
--    analytics RPCs (a silent empty answer would read as "no stock"). No raw table grants. No change to views or ETL.
--  * Nothing here reads movement history, consumption, ageing or turnover (Approval C boundary).
--
-- PREFLIGHT (read-only, run first): preflight.sql. Column names marked [VERIFY] below are assumptions about the live views.
-- ROLLBACK: rollback.sql. The installed functions are recreated from the repository definitions plus the access-governance guard.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='90s';
SET LOCAL search_path=public,pg_catalog;

-- 0. Guard: refuse to run if the installed functions are not the expected 4-argument ones (drift).
DO $guard$
BEGIN
  IF to_regprocedure('public.get_mis_inventory_item_page(text,text,integer,integer)') IS NULL
     OR to_regprocedure('public.get_mis_finished_goods_sku_page(text,text,integer,integer)') IS NULL THEN
    RAISE EXCEPTION 'R8 stock extension: installed paged RPC signatures not found (already applied or drift)';
  END IF;
  IF md5(pg_get_functiondef('public.get_mis_inventory_item_page(text,text,integer,integer)'::regprocedure)) <> '9d94e5247bd599ad5b0e27e062171f90' OR md5(pg_get_functiondef('public.get_mis_finished_goods_sku_page(text,text,integer,integer)'::regprocedure)) <> '6d33395f4dbf0ce309a5025142ae373c' THEN RAISE EXCEPTION 'Installed function definition drift'; END IF;
END $guard$;

-- 1. Materials: canonical filtered/flagged scope ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_private.ei_inventory_scope(
  p_source_kind text DEFAULT 'all', p_search text DEFAULT '', p_exception text DEFAULT 'all',
  p_subcategory_id bigint DEFAULT NULL, p_group_id bigint DEFAULT NULL, p_subgroup_id bigint DEFAULT NULL)
RETURNS TABLE(source_kind text, source_label text, category_code text, inv_stock_item_id bigint, code text, item_name text, qty_value numeric, avg_rate_value numeric,
              stock_value numeric, uom text, category_label text, subcategory_id bigint, subcategory_label text, group_id bigint, group_label text, subgroup_id bigint, subgroup_label text,
              f_negative boolean, f_zero boolean, f_missing_quantity boolean, f_no_usable_rate boolean, f_unclassified boolean, f_duplicate_identity boolean, f_missing_identity boolean)
LANGUAGE sql STABLE SET search_path TO 'pg_catalog','public','pg_temp' AS $f$
  WITH base AS (
    SELECT s.source_kind,
           CASE s.source_kind WHEN 'rm' THEN 'Raw Material' WHEN 'plm' THEN 'Packing Material' WHEN 'consumable' THEN 'Consumables' WHEN 'fuel' THEN 'Fuel' ELSE s.source_kind END AS source_label,
           s.category_code, s.inv_stock_item_id, s.code, s.name AS item_name, s.qty_value, s.avg_rate_value,
           CASE WHEN s.qty_value = 0 THEN 0::numeric
                WHEN s.qty_value IS NULL OR s.avg_rate_value IS NULL OR s.avg_rate_value <= 0 THEN NULL::numeric
                ELSE s.qty_value * s.avg_rate_value END AS stock_value,
           u.code AS uom, -- canonical default UOM; not a conversion of source quantities
           s.category_label, s.subcategory_id, s.subcategory_label, s.group_id, s.group_label, s.subgroup_id, s.subgroup_label,  -- [VERIFY] *_id columns
           count(*) OVER (PARTITION BY s.inv_stock_item_id) AS identity_rows
    FROM public.v_stock_current_by_item s
    LEFT JOIN public.inv_stock_item i ON i.id=s.inv_stock_item_id
    LEFT JOIN public.inv_uom u ON u.id=i.default_uom_id
    WHERE (SELECT app_private.ei_read_lens('materials'))
  ), flagged AS (
    SELECT b.*,
      (b.qty_value < 0) AS f_negative,
      (b.qty_value = 0) AS f_zero,
      (b.qty_value IS NULL) AS f_missing_quantity,
      (b.qty_value IS NOT NULL AND b.qty_value <> 0 AND (b.avg_rate_value IS NULL OR b.avg_rate_value <= 0)) AS f_no_usable_rate,
      (b.category_code IS NULL OR b.category_code NOT IN ('RM','PM','IND')) AS f_unclassified,
      (b.inv_stock_item_id IS NOT NULL AND b.identity_rows > 1) AS f_duplicate_identity,
      (b.inv_stock_item_id IS NULL) AS f_missing_identity
    FROM base b
  )
  SELECT f.source_kind, f.source_label, f.category_code, f.inv_stock_item_id, f.code, f.item_name, f.qty_value, f.avg_rate_value, f.stock_value, f.uom,
         f.category_label, f.subcategory_id, f.subcategory_label, f.group_id, f.group_label, f.subgroup_id, f.subgroup_label,
         f.f_negative, f.f_zero, f.f_missing_quantity, f.f_no_usable_rate, f.f_unclassified, f.f_duplicate_identity, f.f_missing_identity
  FROM flagged f
  WHERE (p_source_kind = 'all'
         OR (p_source_kind IN ('RM','PM','IND') AND f.category_code = p_source_kind)
         OR (p_source_kind NOT IN ('RM','PM','IND') AND f.source_kind = p_source_kind))
    AND (coalesce(trim(p_search),'') = ''
         OR f.code ILIKE '%'||trim(p_search)||'%' OR f.item_name ILIKE '%'||trim(p_search)||'%' OR f.category_label ILIKE '%'||trim(p_search)||'%'
         OR f.subcategory_label ILIKE '%'||trim(p_search)||'%' OR f.group_label ILIKE '%'||trim(p_search)||'%' OR f.subgroup_label ILIKE '%'||trim(p_search)||'%')
    AND (p_exception IS NULL OR p_exception = 'all'
         OR (p_exception = 'negative_quantity' AND f.f_negative) OR (p_exception = 'zero_quantity' AND f.f_zero)
         OR (p_exception = 'missing_quantity' AND f.f_missing_quantity) OR (p_exception = 'no_usable_rate' AND f.f_no_usable_rate)
         OR (p_exception = 'unclassified' AND f.f_unclassified) OR (p_exception = 'duplicate_identity' AND f.f_duplicate_identity)
         OR (p_exception = 'missing_identity' AND f.f_missing_identity))
    AND (p_subcategory_id IS NULL OR f.subcategory_id = p_subcategory_id)
    AND (p_group_id IS NULL OR f.group_id = p_group_id)
    AND (p_subgroup_id IS NULL OR f.subgroup_id = p_subgroup_id);
$f$;
REVOKE ALL ON FUNCTION app_private.ei_inventory_scope(text,text,text,bigint,bigint,bigint) FROM PUBLIC, anon;

-- 2. Materials paged RPC (same name, same first four arguments, same defaults, same columns + appended ones) ---------------
DROP FUNCTION public.get_mis_inventory_item_page(text,text,integer,integer) RESTRICT;
CREATE FUNCTION public.get_mis_inventory_item_page(
  p_source_kind text DEFAULT 'all'::text, p_search text DEFAULT ''::text, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0,
  p_sort text DEFAULT 'value_desc'::text, p_exception text DEFAULT 'all'::text,
  p_subcategory_id bigint DEFAULT NULL, p_group_id bigint DEFAULT NULL, p_subgroup_id bigint DEFAULT NULL, p_export boolean DEFAULT false)
RETURNS TABLE(source_kind text, source_label text, inv_stock_item_id bigint, code text, item_name text, qty_value numeric, avg_rate_value numeric, stock_value numeric,
              category_label text, subcategory_label text, group_label text, subgroup_label text, total_rows bigint,
              uom text, category_code text, export_scope text)
LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog','public','pg_temp' AS $f$
DECLARE
  v_total bigint;
  v_cap constant integer := 5000;
BEGIN
  IF NOT COALESCE((SELECT app_private.ei_read_lens('materials')),false) THEN RETURN; END IF;           -- same silent-empty behaviour as the installed RPC
  IF p_sort NOT IN ('value_desc','value_asc','qty_desc','qty_asc','rate_desc','name_asc') THEN RAISE EXCEPTION 'INVALID_SORT' USING ERRCODE = '22023'; END IF;
  IF p_exception NOT IN ('all','negative_quantity','zero_quantity','missing_quantity','no_usable_rate','unclassified','duplicate_identity','missing_identity') THEN RAISE EXCEPTION 'INVALID_EXCEPTION' USING ERRCODE = '22023'; END IF;
  SELECT count(*) INTO v_total FROM app_private.ei_inventory_scope(p_source_kind, p_search, p_exception, p_subcategory_id, p_group_id, p_subgroup_id);
  IF p_export AND v_total > v_cap THEN RAISE EXCEPTION 'LIMIT_EXCEEDED' USING ERRCODE = 'P0001', DETAIL = format('rows=%s cap=%s', v_total, v_cap); END IF;
  RETURN QUERY
  SELECT s.source_kind, s.source_label, s.inv_stock_item_id, s.code, s.item_name, s.qty_value, s.avg_rate_value, s.stock_value,
         s.category_label, s.subcategory_label, s.group_label, s.subgroup_label, v_total, s.uom, s.category_code,
         CASE WHEN p_export THEN 'ALL_FILTERED' ELSE 'CURRENT_PAGE' END
  FROM app_private.ei_inventory_scope(p_source_kind, p_search, p_exception, p_subcategory_id, p_group_id, p_subgroup_id) s
  ORDER BY
    CASE WHEN p_sort = 'value_desc' THEN s.stock_value END DESC NULLS LAST,
    CASE WHEN p_sort = 'value_asc'  THEN s.stock_value END ASC  NULLS LAST,
    CASE WHEN p_sort = 'qty_desc'   THEN s.qty_value END DESC NULLS LAST,
    CASE WHEN p_sort = 'qty_asc'    THEN s.qty_value END ASC  NULLS LAST,
    CASE WHEN p_sort = 'rate_desc'  THEN s.avg_rate_value END DESC NULLS LAST,
    s.item_name ASC, s.inv_stock_item_id ASC NULLS LAST, s.source_kind ASC
  LIMIT CASE WHEN p_export THEN v_cap ELSE greatest(1, least(coalesce(p_limit, 25), 100)) END
  OFFSET CASE WHEN p_export THEN 0 ELSE greatest(0, coalesce(p_offset, 0)) END;
END;
$f$;

-- 3. Materials scope analytics (one jsonb, one statement, whole scope, exact) ---------------------------------------------
CREATE FUNCTION public.get_mis_inventory_scope_analytics(
  p_source_kind text DEFAULT 'all'::text, p_search text DEFAULT ''::text, p_exception text DEFAULT 'all'::text,
  p_subcategory_id bigint DEFAULT NULL, p_group_id bigint DEFAULT NULL, p_subgroup_id bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog','public','pg_temp' AS $f$
DECLARE r jsonb;
BEGIN
  IF NOT COALESCE((SELECT app_private.ei_read_lens('materials')),false) THEN RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501'; END IF;
  WITH s AS MATERIALIZED (SELECT * FROM app_private.ei_inventory_scope(p_source_kind, p_search, p_exception, p_subcategory_id, p_group_id, p_subgroup_id)),
  dates(source_kind,d) AS (SELECT 'rm',max(as_of_date) FROM public.tally_rm_stock_snapshot UNION ALL SELECT 'plm',max(as_of_date) FROM public.tally_plm_stock_snapshot UNION ALL SELECT 'consumable',max(as_of_date) FROM public.tally_consumables_stock_snapshot UNION ALL SELECT 'fuel',max(as_of_date) FROM public.tally_fuel_stock_snapshot),
  dims AS MATERIALIZED (SELECT * FROM app_private.ei_inventory_scope())
  SELECT jsonb_build_object(
    'contract', 'inventory_scope_analytics_v1',
    'as_of', (SELECT CASE WHEN count(d)=4 AND min(d)=max(d) THEN min(d) END FROM dates),
    'source_dates', (SELECT jsonb_object_agg(source_kind,d) FROM dates),
    'report_date', current_date,
    'scope', (SELECT jsonb_build_object('rows', count(*), 'valued_rows', count(*) FILTER (WHERE stock_value IS NOT NULL), 'known_value', sum(stock_value),
                'zero_quantity', count(*) FILTER (WHERE f_zero), 'negative_quantity', count(*) FILTER (WHERE f_negative), 'missing_quantity', count(*) FILTER (WHERE f_missing_quantity),
                'no_usable_rate', count(*) FILTER (WHERE f_no_usable_rate), 'unclassified', count(*) FILTER (WHERE f_unclassified),
                'duplicate_identity_rows', count(*) FILTER (WHERE f_duplicate_identity), 'missing_identity_rows', count(*) FILTER (WHERE f_missing_identity)) FROM s),
    'by_category', (SELECT coalesce(jsonb_agg(jsonb_build_object('code', c.code, 'label', c.label, 'rows', coalesce(g.n, 0), 'known_value', g.v, 'no_usable_rate', coalesce(g.gap, 0)) ORDER BY c.ord), '[]'::jsonb)
                    FROM (VALUES ('RM','Raw Material',1),('PM','Packing Material',2),('IND','Indirect Materials & Utilities',3),('UNCLASSIFIED','Unclassified',4)) AS c(code,label,ord)
                    LEFT JOIN (SELECT CASE WHEN f_unclassified THEN 'UNCLASSIFIED' ELSE category_code END category_code, count(*) n, sum(stock_value) v, count(*) FILTER (WHERE f_no_usable_rate) gap FROM s GROUP BY 1) g ON g.category_code = c.code),
    'by_subcategory', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', subcategory_id, 'category_code', category_code, 'label', coalesce(subcategory_label,'Unclassified'), 'rows', n, 'known_value', v) ORDER BY v DESC NULLS LAST, subcategory_label), '[]'::jsonb)
                       FROM (SELECT subcategory_id, category_code, subcategory_label, count(*) n, sum(stock_value) v FROM s WHERE subcategory_id IS NOT NULL GROUP BY 1,2,3) x),
    'top', (SELECT coalesce(jsonb_agg(jsonb_build_object('inv_stock_item_id', inv_stock_item_id, 'code', code, 'item_name', item_name, 'category_label', category_label, 'source_label', source_label, 'stock_value', stock_value, 'uom', uom)
                 ORDER BY stock_value DESC, item_name, inv_stock_item_id), '[]'::jsonb)
            FROM (SELECT * FROM s WHERE stock_value > 0 ORDER BY stock_value DESC, item_name, inv_stock_item_id LIMIT 10) t),
    'dimensions', jsonb_build_object(
      'subcategories', (SELECT coalesce(jsonb_agg(DISTINCT jsonb_build_object('id', subcategory_id, 'category_code', category_code, 'name', subcategory_label)), '[]'::jsonb) FROM dims WHERE subcategory_id IS NOT NULL),
      'groups',        (SELECT coalesce(jsonb_agg(DISTINCT jsonb_build_object('id', group_id, 'subcategory_id', subcategory_id, 'name', group_label)), '[]'::jsonb) FROM dims WHERE group_id IS NOT NULL),
      'subgroups',     (SELECT coalesce(jsonb_agg(DISTINCT jsonb_build_object('id', subgroup_id, 'group_id', group_id, 'name', subgroup_label)), '[]'::jsonb) FROM dims WHERE subgroup_id IS NOT NULL))
  ) INTO r;
  RETURN r;
END;
$f$;

-- 4. Finished goods: canonical filtered scope with a corrected, mutually exclusive cover status ----------------------------
-- Independent, gated read of import acceptance and canonical scope evidence.
CREATE FUNCTION app_private.ei_fg_stock_evidence()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $e$
WITH day AS (SELECT max(as_of_date) d FROM public.sku_stock_snapshot WHERE as_of_date<=current_date),
g AS (SELECT id,code FROM public.godowns WHERE code IN ('HO_IK','KKD','HO_OK')),
raw AS MATERIALIZED (
 SELECT t.*,v.sku_id,v.godown_id,c.scope
 FROM public.tally_stock_by_name t JOIN day ON t.as_of_date=day.d
 LEFT JOIN public.v_stock_to_ids v USING(as_of_date,godown_label,tally_item_name)
 LEFT JOIN LATERAL (SELECT scope FROM public.sales_item_scope c WHERE c.alias_key=public.normalize_key(t.tally_item_name) AND c.effective_from<=t.as_of_date ORDER BY effective_from DESC,id DESC LIMIT 1)c ON true
),
mapped AS (SELECT godown_id,sku_id,sum(qty_units) qty,sum(stock_value) val FROM raw WHERE sku_id IS NOT NULL AND godown_id IS NOT NULL GROUP BY 1,2),
snap AS (SELECT s.* FROM public.sku_stock_snapshot s JOIN day ON s.as_of_date=day.d),
diff AS (SELECT coalesce(m.godown_id,s.godown_id) godown_id,count(*) FILTER(WHERE m.sku_id IS NULL OR s.sku_id IS NULL OR m.qty IS DISTINCT FROM s.qty_units OR m.val IS DISTINCT FROM s.stock_value) gaps FROM mapped m FULL JOIN snap s USING(godown_id,sku_id) GROUP BY 1),
coverage AS (
 SELECT g.code, EXISTS(SELECT 1 FROM public.etl_jobs j JOIN public.godown_aliases a ON a.alias_key=lower(btrim(j.params->>'godown_label')) WHERE a.godown_id=g.id AND j.job_type='PARSE_STOCK' AND j.status='done' AND j.params->>'validation_status'='ACCEPTED' AND j.params->>'as_of_date'=(SELECT d::text FROM day)) AND coalesce((SELECT gaps FROM diff WHERE godown_id=g.id),0)=0 AND EXISTS(SELECT 1 FROM raw WHERE godown_id=g.id) AND NOT EXISTS(SELECT 1 FROM raw WHERE (godown_id=g.id OR godown_id IS NULL) AND (godown_id IS NULL OR (sku_id IS NULL AND scope IS DISTINCT FROM 'OTHER_MANUFACTURING_UNIT'))) complete
 FROM g
)
SELECT CASE WHEN app_private.ei_read_lens('finished-goods') THEN jsonb_build_object(
 'as_of',(SELECT d FROM day),
 'coverage',(SELECT jsonb_object_agg(code,complete) FROM coverage),
 'raw_value',(SELECT sum(stock_value) FROM raw),
 'other_unit_value',(SELECT sum(stock_value) FROM raw WHERE sku_id IS NULL AND scope='OTHER_MANUFACTURING_UNIT'),
 'other_unit_rows',(SELECT count(*) FROM raw WHERE sku_id IS NULL AND scope='OTHER_MANUFACTURING_UNIT'),
 'unclassified_rows',(SELECT count(*) FROM raw WHERE godown_id IS NULL OR (sku_id IS NULL AND scope IS DISTINCT FROM 'OTHER_MANUFACTURING_UNIT')),
 'unclassified_value',(SELECT sum(stock_value) FROM raw WHERE godown_id IS NULL OR (sku_id IS NULL AND scope IS DISTINCT FROM 'OTHER_MANUFACTURING_UNIT')),
 'inactive_value',(SELECT sum(s.stock_value) FROM snap s JOIN public.product_skus k ON k.id=s.sku_id WHERE NOT k.is_active),
 'inactive_rows',(SELECT count(*) FROM snap s JOIN public.product_skus k ON k.id=s.sku_id WHERE NOT k.is_active)
 ) ELSE NULL END;
$e$;
REVOKE ALL ON FUNCTION app_private.ei_fg_stock_evidence() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION app_private.ei_fg_stock_evidence() TO authenticated,service_role;

CREATE OR REPLACE FUNCTION app_private.ei_fg_scope(p_mos_filter text DEFAULT 'all', p_search text DEFAULT '', p_location text DEFAULT 'all')
RETURNS TABLE(category_name text, sub_category_name text, product_group_name text, sub_group_name text, product_id integer, item text, sku_id bigint, pack_size numeric, uom text,
              stock_ik numeric, stock_kkd numeric, stock_ok numeric, stock_overall numeric, forecast_ik numeric, forecast_kkd numeric, forecast_ok numeric, forecast_overall numeric,
              mos_ik numeric, mos_kkd numeric, mos_ok numeric, mos_overall numeric, stock_value_ik numeric, stock_value_kkd numeric, stock_value_ok numeric, stock_value_overall numeric,
              shade_flag boolean, mos_status text, cover_status text, classification text)
LANGUAGE sql STABLE SET search_path TO 'pg_catalog','public','pg_temp' AS $f$
  WITH evidence AS MATERIALIZED (SELECT app_private.ei_fg_stock_evidence() e),
  g AS (SELECT id,code FROM public.godowns WHERE code IN ('HO_IK','KKD','HO_OK')),
  cells AS (
   SELECT k.id sku_id,g.code,
    CASE WHEN ss.sku_id IS NOT NULL THEN ss.qty_units WHEN (e.e->'coverage'->>g.code)::boolean THEN 0::numeric END stock,
    CASE WHEN ss.sku_id IS NOT NULL THEN ss.stock_value WHEN (e.e->'coverage'->>g.code)::boolean THEN 0::numeric END val,
    f.y_hat forecast
   FROM public.product_skus k CROSS JOIN g CROSS JOIN evidence e
   LEFT JOIN public.v_sku_stock_current ss ON ss.sku_id=k.id AND ss.godown_id=g.id
   LEFT JOIN public.sku_forecast_monthly_base f ON f.sku_id=k.id AND f.godown_id=g.id AND f.month_start=(date_trunc('month',current_date)+CASE WHEN extract(day FROM current_date)>=25 THEN interval '1 month' ELSE interval '0 month' END)::date
   WHERE k.is_active AND (SELECT app_private.ei_read_lens('finished-goods'))
  ), pivot AS (
    SELECT sku_id,
    max(stock) FILTER(WHERE code='HO_IK') stock_ik,max(stock) FILTER(WHERE code='KKD') stock_kkd,max(stock) FILTER(WHERE code='HO_OK') stock_ok,
    max(val) FILTER(WHERE code='HO_IK') stock_value_ik,max(val) FILTER(WHERE code='KKD') stock_value_kkd,max(val) FILTER(WHERE code='HO_OK') stock_value_ok,
    max(forecast) FILTER(WHERE code='HO_IK') forecast_ik,max(forecast) FILTER(WHERE code='KKD') forecast_kkd,max(forecast) FILTER(WHERE code='HO_OK') forecast_ok
    FROM cells GROUP BY sku_id
  ), base AS (
    SELECT c.category_name,sc.subcategory_name sub_category_name,pg.group_name product_group_name,sg.sub_group_name,p.id product_id,p.item,k.id sku_id,k.pack_size,k.uom,
    a.stock_ik,a.stock_kkd,a.stock_ok,a.stock_ik+a.stock_kkd+a.stock_ok stock_overall,
    a.forecast_ik,a.forecast_kkd,a.forecast_ok,a.forecast_ik+a.forecast_kkd+a.forecast_ok forecast_overall,
    CASE WHEN a.forecast_ik>0 THEN round(a.stock_ik/a.forecast_ik,3) END mos_ik,
    CASE WHEN a.forecast_kkd>0 THEN round(a.stock_kkd/a.forecast_kkd,3) END mos_kkd,
    CASE WHEN a.forecast_ok>0 THEN round(a.stock_ok/a.forecast_ok,3) END mos_ok,
    CASE WHEN a.forecast_ik+a.forecast_kkd+a.forecast_ok>0 THEN round((a.stock_ik+a.stock_kkd+a.stock_ok)/(a.forecast_ik+a.forecast_kkd+a.forecast_ok),3) END mos_overall,
    a.stock_value_ik,a.stock_value_kkd,a.stock_value_ok,a.stock_value_ik+a.stock_value_kkd+a.stock_value_ok stock_value_overall,
    coalesce(m.mrp_ik=m.mrp_ok,false) shade_flag,
    concat_ws(' › ',nullif(c.category_name,''),nullif(sc.subcategory_name,''),nullif(pg.group_name,''),nullif(sg.sub_group_name,'')) classification
    FROM pivot a JOIN public.product_skus k ON k.id=a.sku_id JOIN public.products p ON p.id=k.product_id
    LEFT JOIN public.sub_groups sg ON sg.id=p.sub_group_id LEFT JOIN public.product_groups pg ON pg.id=sg.product_group_id LEFT JOIN public.sub_categories sc ON sc.id=pg.sub_category_id LEFT JOIN public.categories c ON c.id=sc.category_id
    LEFT JOIN public.v_sku_mrp_current m ON m.sku_id=k.id
  ), st AS (
    SELECT b.*,
      -- installed rule, kept unchanged for compatibility (NORMAL still also holds non-zero stock with unknown cover)
      CASE WHEN b.stock_overall = 0 THEN 'ZERO_STOCK' WHEN b.mos_overall < 1 THEN 'BELOW_1_MONTH' WHEN b.mos_overall >= 1 AND b.mos_overall <= 3 THEN 'ONE_TO_THREE_MONTHS' WHEN b.mos_overall > 6 THEN 'ABOVE_6_MONTHS' ELSE 'NORMAL' END AS mos_status,
      -- corrected rule: every SKU in exactly one status; unknown cover is its own status, never NORMAL
      CASE WHEN b.stock_overall < 0 THEN 'NEGATIVE_STOCK' WHEN b.stock_overall = 0 THEN 'ZERO_STOCK' WHEN b.stock_overall IS NULL OR b.forecast_overall IS NULL OR b.forecast_overall <= 0 OR b.mos_overall IS NULL THEN 'COVER_UNAVAILABLE'
           WHEN b.mos_overall < 1 THEN 'BELOW_1_MONTH' WHEN b.mos_overall <= 3 THEN 'ONE_TO_THREE_MONTHS' WHEN b.mos_overall <= 6 THEN 'THREE_TO_SIX_MONTHS' ELSE 'ABOVE_6_MONTHS' END AS cover_status
    FROM base b
  )
  SELECT s.category_name, s.sub_category_name, s.product_group_name, s.sub_group_name, s.product_id, s.item, s.sku_id, s.pack_size, s.uom,
         s.stock_ik, s.stock_kkd, s.stock_ok, s.stock_overall, s.forecast_ik, s.forecast_kkd, s.forecast_ok, s.forecast_overall,
         s.mos_ik, s.mos_kkd, s.mos_ok, s.mos_overall, s.stock_value_ik, s.stock_value_kkd, s.stock_value_ok, s.stock_value_overall,
         s.shade_flag, s.mos_status, s.cover_status, s.classification
  FROM st s
  WHERE (p_mos_filter = 'all' OR p_mos_filter IS NULL
         OR (p_mos_filter = 'zero_stock' AND s.cover_status = 'ZERO_STOCK') OR (p_mos_filter = 'below_1_month' AND s.cover_status = 'BELOW_1_MONTH')
         OR (p_mos_filter = 'one_to_three_months' AND s.cover_status = 'ONE_TO_THREE_MONTHS') OR (p_mos_filter = 'three_to_six_months' AND s.cover_status = 'THREE_TO_SIX_MONTHS')
         OR (p_mos_filter = 'above_6_months' AND s.cover_status = 'ABOVE_6_MONTHS') OR (p_mos_filter = 'cover_unavailable' AND s.cover_status = 'COVER_UNAVAILABLE')
         OR (p_mos_filter = 'negative_stock' AND s.cover_status = 'NEGATIVE_STOCK')
         OR (p_mos_filter = 'normal' AND s.mos_status = 'NORMAL')              -- legacy value, deprecated
         OR (p_mos_filter = 'shaded' AND s.shade_flag IS TRUE))
    AND (coalesce(p_location,'all') = 'all' OR (p_location = 'ik' AND s.stock_ik > 0) OR (p_location = 'kkd' AND s.stock_kkd > 0) OR (p_location = 'ok' AND s.stock_ok > 0))
    AND (coalesce(trim(p_search),'') = '' OR s.item ILIKE '%'||trim(p_search)||'%' OR s.sku_id::text ILIKE '%'||trim(p_search)||'%'
         OR s.category_name ILIKE '%'||trim(p_search)||'%' OR s.sub_category_name ILIKE '%'||trim(p_search)||'%' OR s.product_group_name ILIKE '%'||trim(p_search)||'%'
         OR s.sub_group_name ILIKE '%'||trim(p_search)||'%' OR s.classification ILIKE '%'||trim(p_search)||'%');
$f$;
REVOKE ALL ON FUNCTION app_private.ei_fg_scope(text,text,text) FROM PUBLIC, anon;

DROP FUNCTION public.get_mis_finished_goods_sku_page(text,text,integer,integer) RESTRICT;
CREATE FUNCTION public.get_mis_finished_goods_sku_page(
  p_mos_filter text DEFAULT 'all'::text, p_search text DEFAULT ''::text, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0,
  p_sort text DEFAULT 'priority'::text, p_location text DEFAULT 'all'::text, p_export boolean DEFAULT false)
RETURNS TABLE(category_name text, sub_category_name text, product_group_name text, sub_group_name text, product_id integer, item text, sku_id bigint, pack_size numeric, uom text,
              stock_ik numeric, stock_kkd numeric, stock_ok numeric, stock_overall numeric, forecast_ik numeric, forecast_kkd numeric, forecast_ok numeric, forecast_overall numeric,
              mos_ik numeric, mos_kkd numeric, mos_ok numeric, mos_overall numeric, stock_value_ik numeric, stock_value_kkd numeric, stock_value_ok numeric, stock_value_overall numeric,
              shade_flag boolean, mos_status text, classification text, total_rows bigint,
              cover_status text, export_scope text)
LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog','public','pg_temp' AS $f$
DECLARE
  v_total bigint;
  v_cap constant integer := 5000;
BEGIN
  IF NOT COALESCE((SELECT app_private.ei_read_lens('finished-goods')),false) THEN RETURN; END IF;
  IF p_sort NOT IN ('priority','value_desc','stock_desc','forecast_desc','mos_asc','mos_desc','name_asc') THEN RAISE EXCEPTION 'INVALID_SORT' USING ERRCODE = '22023'; END IF;
  IF coalesce(p_location,'all') NOT IN ('all','ik','kkd','ok') THEN RAISE EXCEPTION 'INVALID_LOCATION' USING ERRCODE = '22023'; END IF;
  SELECT count(*) INTO v_total FROM app_private.ei_fg_scope(p_mos_filter, p_search, p_location);
  IF p_export AND v_total > v_cap THEN RAISE EXCEPTION 'LIMIT_EXCEEDED' USING ERRCODE = 'P0001', DETAIL = format('rows=%s cap=%s', v_total, v_cap); END IF;
  RETURN QUERY
  SELECT f.category_name, f.sub_category_name, f.product_group_name, f.sub_group_name, f.product_id, f.item, f.sku_id, f.pack_size, f.uom,
         f.stock_ik, f.stock_kkd, f.stock_ok, f.stock_overall, f.forecast_ik, f.forecast_kkd, f.forecast_ok, f.forecast_overall,
         f.mos_ik, f.mos_kkd, f.mos_ok, f.mos_overall, f.stock_value_ik, f.stock_value_kkd, f.stock_value_ok, f.stock_value_overall,
         f.shade_flag, f.mos_status, f.classification, v_total, f.cover_status, CASE WHEN p_export THEN 'ALL_FILTERED' ELSE 'CURRENT_PAGE' END
  FROM app_private.ei_fg_scope(p_mos_filter, p_search, p_location) f
  ORDER BY
    CASE WHEN p_sort = 'priority' THEN CASE f.mos_status WHEN 'ZERO_STOCK' THEN 1 WHEN 'BELOW_1_MONTH' THEN 2 WHEN 'NORMAL' THEN 3 WHEN 'ONE_TO_THREE_MONTHS' THEN 4 WHEN 'ABOVE_6_MONTHS' THEN 5 ELSE 6 END END ASC,
    CASE WHEN p_sort IN ('priority','value_desc') THEN f.stock_value_overall END DESC NULLS LAST,
    CASE WHEN p_sort = 'stock_desc' THEN f.stock_overall END DESC NULLS LAST,
    CASE WHEN p_sort = 'forecast_desc' THEN f.forecast_overall END DESC NULLS LAST,
    CASE WHEN p_sort = 'mos_asc' THEN f.mos_overall END ASC NULLS LAST,
    CASE WHEN p_sort = 'mos_desc' THEN f.mos_overall END DESC NULLS LAST,
    f.item ASC, f.pack_size ASC, f.sku_id ASC
  LIMIT CASE WHEN p_export THEN v_cap ELSE greatest(1, least(coalesce(p_limit, 25), 100)) END
  OFFSET CASE WHEN p_export THEN 0 ELSE greatest(0, coalesce(p_offset, 0)) END;
END;
$f$;

CREATE FUNCTION public.get_mis_finished_goods_scope_analytics(p_mos_filter text DEFAULT 'all'::text, p_search text DEFAULT ''::text, p_location text DEFAULT 'all'::text)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog','public','pg_temp' AS $f$
DECLARE r jsonb;
BEGIN
  IF NOT COALESCE((SELECT app_private.ei_read_lens('finished-goods')),false) THEN RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501'; END IF;
  WITH s AS MATERIALIZED (SELECT * FROM app_private.ei_fg_scope(p_mos_filter, p_search, p_location))
  SELECT jsonb_build_object(
    'contract', 'fg_scope_analytics_v1', 'as_of', (app_private.ei_fg_stock_evidence()->>'as_of'), 'report_date', current_date,
    'whole_business_stock_evidence',app_private.ei_fg_stock_evidence(),
    'source_limitations', 'Sparse stock omissions are zero only for accepted, reconciled godowns. Missing forecasts remain unavailable. Other-unit and inactive stock are outside active coverage.',
    'scope', (SELECT jsonb_build_object('skus', count(*), 'missing_stock_cells', count(*) FILTER(WHERE stock_ik IS NULL)+count(*) FILTER(WHERE stock_kkd IS NULL)+count(*) FILTER(WHERE stock_ok IS NULL), 'missing_forecast_cells', count(*) FILTER(WHERE forecast_ik IS NULL)+count(*) FILTER(WHERE forecast_kkd IS NULL)+count(*) FILTER(WHERE forecast_ok IS NULL), 'skus_with_stock', count(*) FILTER (WHERE stock_overall > 0),
                'stock_value', jsonb_build_object('overall', CASE WHEN count(stock_value_overall)=count(*) THEN sum(stock_value_overall) END, 'ik', CASE WHEN count(stock_value_ik)=count(*) THEN sum(stock_value_ik) END, 'kkd', CASE WHEN count(stock_value_kkd)=count(*) THEN sum(stock_value_kkd) END, 'ok', CASE WHEN count(stock_value_ok)=count(*) THEN sum(stock_value_ok) END),
                'stock_units', jsonb_build_object('overall', CASE WHEN count(stock_overall)=count(*) THEN sum(stock_overall) END, 'ik', CASE WHEN count(stock_ik)=count(*) THEN sum(stock_ik) END, 'kkd', CASE WHEN count(stock_kkd)=count(*) THEN sum(stock_kkd) END, 'ok', CASE WHEN count(stock_ok)=count(*) THEN sum(stock_ok) END),
                'forecast_units', jsonb_build_object('overall', CASE WHEN count(forecast_overall)=count(*) THEN sum(forecast_overall) END, 'ik', CASE WHEN count(forecast_ik)=count(*) THEN sum(forecast_ik) END, 'kkd', CASE WHEN count(forecast_kkd)=count(*) THEN sum(forecast_kkd) END, 'ok', CASE WHEN count(forecast_ok)=count(*) THEN sum(forecast_ok) END)) FROM s),
    'statuses', (SELECT jsonb_agg(jsonb_build_object('key', k.key, 'skus', coalesce(g.n, 0), 'stock_value', g.v) ORDER BY k.ord)
                 FROM (VALUES ('NEGATIVE_STOCK',1),('ZERO_STOCK',2),('BELOW_1_MONTH',3),('ONE_TO_THREE_MONTHS',4),('THREE_TO_SIX_MONTHS',5),('ABOVE_6_MONTHS',6),('COVER_UNAVAILABLE',7)) AS k(key,ord)
                 LEFT JOIN (SELECT cover_status, count(*) n, sum(stock_value_overall) v FROM s GROUP BY cover_status) g ON g.cover_status = k.key)
  ) INTO r;
  RETURN r;
END;
$f$;

-- 5. Authorisation, grants, cache reload ------------------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.get_mis_inventory_item_page(text,text,integer,integer,text,text,bigint,bigint,bigint,boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_mis_inventory_scope_analytics(text,text,text,bigint,bigint,bigint) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_mis_finished_goods_sku_page(text,text,integer,integer,text,text,boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_mis_finished_goods_scope_analytics(text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_mis_inventory_item_page(text,text,integer,integer,text,text,bigint,bigint,bigint,boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_mis_inventory_scope_analytics(text,text,text,bigint,bigint,bigint) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_mis_finished_goods_sku_page(text,text,integer,integer,text,text,boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_mis_finished_goods_scope_analytics(text,text,text) TO authenticated, service_role;
-- app_private helpers are called with the invoker's rights from the SECURITY INVOKER public functions: authenticated needs USAGE+EXECUTE.
GRANT EXECUTE ON FUNCTION app_private.ei_inventory_scope(text,text,text,bigint,bigint,bigint) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION app_private.ei_fg_scope(text,text,text) TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
-- Follow-up for ChatGPT (not part of this file): the EI access-governance fingerprint pins for the two replaced functions in the
-- R3/R4 guard and the EI_ACCESS_GOVERNANCE contract list must be re-pinned to the new definitions as part of acceptance.
