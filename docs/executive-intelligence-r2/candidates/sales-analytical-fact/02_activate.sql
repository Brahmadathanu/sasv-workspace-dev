-- Switch the existing reporting path after the staged analytical fact is populated.
BEGIN;
SET LOCAL lock_timeout = '2s';
LOCK TABLE public.tally_sales_vreg_snapshot IN SHARE ROW EXCLUSIVE MODE;
DO $$
BEGIN
  IF NOT coalesce((SELECT populated FROM app_private.ei_sales_fact_progress FOR UPDATE),false) THEN
    RAISE EXCEPTION 'Sales analytical fact backfill is incomplete';
  END IF;
END $$;

-- The role and predicate are unchanged. Evaluate the stable ETL-admin
-- permission once per statement instead of once per visible snapshot row.
ALTER POLICY tally_sales_vreg_snapshot_etl_admin_write ON public.tally_sales_vreg_snapshot
 USING ((SELECT public.is_etl_admin(auth.uid())))
 WITH CHECK ((SELECT public.is_etl_admin(auth.uid())));

-- Shared invoker mappings keep the public product projection and private
-- attribution scan on the same alias cardinality and date-effective scope.
CREATE VIEW app_private.ei_sales_sku_keys WITH (security_invoker=true) AS
  SELECT public.normalize_key(a.alias_text) AS key,min(k.id) AS sku_id,min(k.product_id)::bigint AS product_id,bool_or(k.is_active) AS is_active,count(*) AS matches
  FROM public.sku_aliases a JOIN public.product_skus k ON k.id=a.sku_id
  GROUP BY 1;

CREATE VIEW app_private.ei_sales_godown_keys WITH (security_invoker=true) AS
  SELECT public.normalize_key(a.alias_text) AS key,min(g.id) AS godown_id,min(g.region_id) AS region_id,count(*) AS matches
  FROM public.godown_aliases a JOIN public.godowns g ON g.id=a.godown_id
  GROUP BY 1;

CREATE VIEW app_private.ei_sales_scope_periods WITH (security_invoker=true) AS
 WITH scope_events AS (
  SELECT DISTINCT ON(c.alias_key,c.effective_from) c.alias_key,c.effective_from,c.scope
  FROM public.sales_item_scope c ORDER BY c.alias_key,c.effective_from,c.id DESC
 )
  SELECT e.alias_key,e.effective_from,lead(e.effective_from) OVER(PARTITION BY e.alias_key ORDER BY e.effective_from) AS next_effective_from,e.scope
  FROM scope_events e;

REVOKE ALL ON app_private.ei_sales_sku_keys, app_private.ei_sales_godown_keys,
 app_private.ei_sales_scope_periods FROM PUBLIC,anon,authenticated;
GRANT SELECT ON app_private.ei_sales_sku_keys, app_private.ei_sales_godown_keys,
 app_private.ei_sales_scope_periods TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.ei_sales_product_rows(p_from date,p_to date)
RETURNS TABLE(sales_date date,sku_id integer,product_id bigint,godown_id integer,region_id integer,
 qty_units numeric,qty_billed numeric,billed_amount numeric,source_key text,inserted_at timestamptz,raw_row_id bigint)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,public SET jit=off AS $$
BEGIN
 IF NOT public.ei_can_read_sales() THEN RETURN; END IF;
 IF p_from IS NULL AND p_to IS NULL THEN RETURN; END IF;
 IF p_from IS NULL OR p_to IS NULL OR p_from<date '1900-01-01' OR p_to<p_from OR p_to>p_from+366 THEN
  RAISE EXCEPTION 'Invalid bounded product sales period' USING ERRCODE='22023'; END IF;
 RETURN QUERY
 -- Resolve alias cardinality once. Filter the mapped rows after the joins so
 -- a low uniqueness estimate cannot drive repeated scans of the date slice.
 WITH sku_keys AS MATERIALIZED (SELECT * FROM app_private.ei_sales_sku_keys),
 godown_keys AS MATERIALIZED (SELECT * FROM app_private.ei_sales_godown_keys),
 scope_periods AS MATERIALIZED (
   SELECT * FROM app_private.ei_sales_scope_periods WHERE effective_from<=p_to
 )
 SELECT s.voucher_date,k.sku_id::integer,k.product_id,g.godown_id,g.region_id,s.act_qty_value,s.bill_qty_value,s.billed_amount_value,s.source_key,s.inserted_at,s.id
 FROM public.tally_sales_vreg_snapshot s
 CROSS JOIN LATERAL (SELECT public.normalize_key(s.tally_item_name) AS key OFFSET 0) item
 CROSS JOIN LATERAL (SELECT public.normalize_key(s.godown_label) AS key OFFSET 0) depot
 LEFT JOIN sku_keys k ON k.key=item.key
 LEFT JOIN godown_keys g ON g.key=depot.key
 LEFT JOIN scope_periods c ON c.alias_key=k.key AND c.effective_from<=s.voucher_date AND (c.next_effective_from IS NULL OR s.voucher_date<c.next_effective_from)
 WHERE s.voucher_date BETWEEN p_from AND p_to
 AND coalesce(k.matches=1 AND g.matches=1,false)
 AND s.tally_item_name IS NOT NULL AND s.godown_label IS NOT NULL
 AND (c.scope IS NULL OR c.scope IN ('UNCLASSIFIED','SASV_HISTORICAL_PACK','SASV_SAMPLE'));
END $$;

CREATE TYPE app_private.ei_sales_measure AS (
  analytical_rows bigint,customer_entries bigint,parent_rows bigint,observed_days bigint,source_ledgers bigint,
  mapped_customers bigint,purchasing_customers bigint,sales_value numeric,absolute_sales_value numeric,
  actual_packages numeric,billed_packages numeric
);

CREATE OR REPLACE FUNCTION app_private.ei_sales_territory(
 p_from date, p_to date, p_group text, p_period text, p_filters jsonb,
 p_sort text, p_limit integer, p_offset integer, p_export boolean, p_include_dimensions boolean, p_search text
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET jit=off SET enable_presorted_aggregate=off SET enable_mergejoin=off SET work_mem='32MB' SET plan_cache_mode=force_custom_plan AS $$
DECLARE
 a date;
 start_date date;
 preceding_start date;
 preceding_end date;
 year_start date;
 year_end date;
 latest date;
 result jsonb;
 status_labels constant text[] := ARRAY['CLASSIFIED','KYC_INCOMPLETE','CLASSIFICATION_INVALID',
   'CLASSIFICATION_MISSING','ALIAS_INACTIVE','IDENTITY_UNMAPPED','IDENTITY_MISSING','ATTRIBUTION_UNAVAILABLE'];
 territory_filter boolean;
 f record;
BEGIN
 PERFORM public.ei_sales_access();
 IF p_group IS NULL OR p_group NOT IN ('region','assigned_godown','state','district','area','debtor_type',
    'selling_region','selling_godown','category','subcategory','group','subgroup','product','sku','status','month','all')
    OR p_period IS NULL OR p_period NOT IN ('mtd','ytd','custom','rolling_12')
    OR p_sort IS NULL OR p_sort NOT IN ('value_desc','value_asc','key')
    OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 200
    OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 20000 OR p_export IS NULL
    OR p_include_dimensions IS NULL OR length(coalesce(p_search,''))>120 OR jsonb_typeof(p_filters) IS DISTINCT FROM 'object'
 THEN RAISE EXCEPTION 'Invalid Territory options' USING ERRCODE='22023'; END IF;

 IF EXISTS (SELECT 1 FROM jsonb_each(p_filters) x
    WHERE x.key NOT IN ('region','assigned_godown','state','district','area','debtor_type',
                        'selling_region','selling_godown','category','subcategory','group','subgroup','product','sku','active_only')
    OR CASE WHEN x.key='active_only' THEN jsonb_typeof(x.value)<>'boolean'
       ELSE jsonb_typeof(x.value)<>'number' OR x.value::text !~ '^[1-9][0-9]{0,17}$' END)
 THEN RAISE EXCEPTION 'Invalid Territory filters' USING ERRCODE='22023'; END IF;
 SELECT * INTO f FROM jsonb_to_record(p_filters) AS j(region bigint,assigned_godown bigint,state bigint,district bigint,
    area bigint,debtor_type bigint,selling_region bigint,selling_godown bigint,category bigint,subcategory bigint,
    "group" bigint,subgroup bigint,product bigint,sku bigint,active_only boolean);
 territory_filter := num_nonnulls(f.region,f.assigned_godown,f.state,f.district,f.area,f.debtor_type)>0;

 IF (f.selling_region IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.regions r WHERE r.id=f.selling_region))
 OR (f.selling_godown IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.godowns g WHERE g.id=f.selling_godown
      AND (f.selling_region IS NULL OR g.region_id=f.selling_region)))
 OR (f.debtor_type IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.ei_debtor_type t WHERE t.id=f.debtor_type AND t.is_active))
 OR (num_nonnulls(f.region,f.assigned_godown,f.state,f.district,f.area)>0 AND NOT EXISTS (
    SELECT 1 FROM public.regions r
    LEFT JOIN public.godowns g ON g.region_id=r.id
    LEFT JOIN public.ei_debtor_state st ON st.region_id=r.id AND st.is_active
    LEFT JOIN public.ei_debtor_district d ON d.state_id=st.id AND d.is_active
    LEFT JOIN public.ei_debtor_godown_district gd ON gd.godown_id=g.id AND gd.district_id=d.id AND gd.is_active
    LEFT JOIN public.ei_debtor_area ar ON ar.district_id=d.id AND ar.is_active
    WHERE (f.region IS NULL OR r.id=f.region) AND (f.assigned_godown IS NULL OR g.id=f.assigned_godown)
      AND (f.state IS NULL OR st.id=f.state) AND (f.district IS NULL OR d.id=f.district)
      AND (f.area IS NULL OR ar.id=f.area)
      AND (f.assigned_godown IS NULL OR num_nonnulls(f.state,f.district,f.area)=0 OR gd.godown_id IS NOT NULL)))
 OR (num_nonnulls(f.category,f.subcategory,f."group",f.subgroup,f.product,f.sku)>0 AND NOT EXISTS (
    SELECT 1 FROM public.v_ei_sales_product_hierarchy h
    WHERE (f.category IS NULL OR h.category_id=f.category) AND (f.subcategory IS NULL OR h.subcategory_id=f.subcategory)
      AND (f."group" IS NULL OR h.group_id=f."group") AND (f.subgroup IS NULL OR h.subgroup_id=f.subgroup)
      AND (f.product IS NULL OR h.product_id=f.product)
      AND (f.sku IS NULL OR EXISTS (SELECT 1 FROM public.product_skus sk WHERE sk.id=f.sku AND sk.product_id=h.product_id))))
 THEN RAISE EXCEPTION 'Unknown or conflicting Territory filters' USING ERRCODE='22023'; END IF;

 SELECT n.sales_date INTO latest FROM public.v_sales_daily_normalized n
 WHERE n.sales_date IS NOT NULL ORDER BY n.sales_date DESC LIMIT 1;
 a := coalesce(p_to,latest);
 IF a IS NULL THEN RETURN jsonb_build_object('rows','[]'::jsonb,'total',0,'coverage','NO_MAPPED_DATA'); END IF;
 IF NOT isfinite(a) OR a<date '1902-01-01' OR latest IS NULL OR a>latest
    OR (p_period='custom' AND (p_from IS NULL OR p_to IS NULL))
    OR (p_period<>'custom' AND p_from IS NOT NULL)
 THEN RAISE EXCEPTION 'Invalid Territory anchor' USING ERRCODE='22023'; END IF;
 start_date := CASE p_period WHEN 'custom' THEN p_from WHEN 'mtd' THEN date_trunc('month',a)::date
    WHEN 'ytd' THEN make_date(extract(year FROM a)::integer-(extract(month FROM a)<4)::integer,4,1)
    ELSE (date_trunc('month',a)-interval '11 months')::date END;
 IF NOT isfinite(start_date) OR start_date<date '1902-01-01' OR a<start_date OR a-start_date>365
 THEN RAISE EXCEPTION 'Invalid bounded Territory period' USING ERRCODE='22023'; END IF;

 preceding_start := CASE WHEN p_period='mtd' THEN (start_date-interval '1 month')::date
                         ELSE start_date-(a-start_date+1) END;
 preceding_end := CASE WHEN p_period='mtd' THEN least(preceding_start+(a-start_date),start_date-1)
                       ELSE start_date-1 END;
 year_start := (start_date-interval '1 year')::date;
 year_end := (a-interval '1 year')::date;

 WITH requested_periods AS MATERIALIZED (
   SELECT 'CURRENT' AS period,start_date AS starts,a AS ends
   UNION ALL SELECT 'PRECEDING',preceding_start,preceding_end
   UNION ALL SELECT 'YEAR_AGO',year_start,year_end
 ), period_map AS MATERIALIZED (
   -- Adjacent and year-ago bounds can coincide. Reuse the aggregate in that case.
   SELECT period,starts,ends,first_value(period) OVER (
     PARTITION BY starts,ends ORDER BY CASE period WHEN 'CURRENT' THEN 1 WHEN 'PRECEDING' THEN 2 ELSE 3 END
   ) AS work_period
   FROM requested_periods
 ), periods AS MATERIALIZED (
   SELECT period,starts,ends,
     CASE period WHEN 'CURRENT' THEN 1 WHEN 'PRECEDING' THEN 2 ELSE 4 END AS period_bit
   FROM period_map WHERE period=work_period
 ), items AS MATERIALIZED (
   -- Current alias, product and hierarchy resolution of the fact's item keys,
   -- with the parent-level filters applied so only eligible items join the fact.
   SELECT l.id AS item_id,sk.sku_id,sk.product_id,sk.is_active,sk.key AS sku_key,
     h.category_id,h.subcategory_id,h.group_id,h.subgroup_id
   FROM app_private.ei_sales_label l
   JOIN app_private.ei_sales_sku_keys sk ON sk.key=l.key AND sk.matches=1
   LEFT JOIN public.v_ei_sales_product_hierarchy h ON h.product_id=sk.product_id
   WHERE l.kind='I'
     AND (f.product IS NULL OR sk.product_id=f.product) AND (f.sku IS NULL OR sk.sku_id=f.sku)
     AND (f.category IS NULL OR h.category_id=f.category) AND (f.subcategory IS NULL OR h.subcategory_id=f.subcategory)
     AND (f."group" IS NULL OR h.group_id=f."group") AND (f.subgroup IS NULL OR h.subgroup_id=f.subgroup)
     AND (NOT coalesce(f.active_only,false) OR sk.is_active)
 ), depots AS MATERIALIZED (
   SELECT l.id AS depot_id,g.godown_id,g.region_id
   FROM app_private.ei_sales_label l
   JOIN app_private.ei_sales_godown_keys g ON g.key=l.key AND g.matches=1
   WHERE l.kind='D' AND (f.selling_region IS NULL OR g.region_id=f.selling_region)
     AND (f.selling_godown IS NULL OR g.godown_id=f.selling_godown)
 ), excluded AS MATERIALIZED (
   -- Date windows in which the alias's current scope disqualifies its sales.
   SELECT i.item_id,c.effective_from,c.next_effective_from
   FROM items i JOIN app_private.ei_sales_scope_periods c ON c.alias_key=i.sku_key AND c.effective_from<=a
   WHERE c.scope IS NOT NULL AND c.scope NOT IN ('UNCLASSIFIED','SASV_HISTORICAL_PACK','SASV_SAMPLE')
 ), identities AS MATERIALIZED (
   -- Resolve the small canonical alias register once per query. Keep inactive
   -- aliases in this lookup solely to report their separate exception state.
   SELECT l.id AS party_id,CASE WHEN al.is_active THEN al.debtor_id END AS debtor_id,
     c.region_id AS assigned_region,c.godown_id AS assigned_godown,c.state_id,c.district_id,c.area_id,c.type_id,
     CASE
       WHEN al.is_active IS NOT TRUE THEN 5
       WHEN c.debtor_id IS NULL THEN 4
       WHEN app_private.ei_debtor_effective_status(k.lifecycle_status,c.is_valid)='INVALID' THEN 3
       WHEN app_private.ei_debtor_effective_status(k.lifecycle_status,c.is_valid)='ACTIVE' THEN 1
       ELSE 2
     END::smallint AS status
   FROM app_private.ei_sales_label l
   JOIN public.ei_debtor_alias al ON al.party_key=l.key
   LEFT JOIN public.ei_debtor_kyc k ON k.debtor_id=al.debtor_id AND al.is_active
   LEFT JOIN app_private.ei_debtor_classification_effective c ON c.debtor_id=al.debtor_id AND al.is_active
   WHERE l.kind='P'
 ), entries AS (
   -- One integer-keyed fact scan per work period, each over its own date range.
   -- Exactly one row of each parent carries the authoritative parent measures.
   SELECT 1::smallint AS period,
     x.parent_id AS raw_row_id,x.voucher_date AS sales_date,i.sku_id,i.product_id,d.godown_id,d.region_id,
     i.category_id,i.subcategory_id,i.group_id,i.subgroup_id,
     x.party_id,x.ordinality>0 AS has_entry,x.actual_qty AS actual,x.billed_qty AS billed,
     x.billed_amount AS signed,x.billed_amount_abs AS absolute,
     x.ordinality<=1 AS carries_parent,
     x.parent_inserted_at,x.parent_billed_amount AS parent_signed,x.parent_billed_amount_abs AS parent_absolute,
     x.parent_actual_qty AS parent_actual,x.parent_billed_qty AS parent_billed,
     id.debtor_id,id.assigned_region,id.assigned_godown,id.state_id,id.district_id,id.area_id,id.type_id,
     CASE WHEN x.ordinality=0 THEN 8
          WHEN x.party_id IS NULL THEN 7
          ELSE coalesce(id.status,6) END::smallint AS status
   FROM app_private.ei_sales_fact x
   JOIN items i ON i.item_id=x.item_id
   JOIN depots d ON d.depot_id=x.depot_id
   LEFT JOIN identities id ON id.party_id=x.party_id
   WHERE x.voucher_date BETWEEN start_date AND a
     AND EXISTS (SELECT 1 FROM periods wp WHERE wp.period_bit=1)
     AND NOT EXISTS (SELECT 1 FROM excluded e WHERE e.item_id=x.item_id AND e.effective_from<=x.voucher_date
       AND (e.next_effective_from IS NULL OR x.voucher_date<e.next_effective_from))
   UNION ALL
   SELECT 2::smallint AS period,
     x.parent_id AS raw_row_id,x.voucher_date AS sales_date,i.sku_id,i.product_id,d.godown_id,d.region_id,
     i.category_id,i.subcategory_id,i.group_id,i.subgroup_id,
     x.party_id,x.ordinality>0 AS has_entry,x.actual_qty AS actual,x.billed_qty AS billed,
     x.billed_amount AS signed,x.billed_amount_abs AS absolute,
     x.ordinality<=1 AS carries_parent,
     x.parent_inserted_at,x.parent_billed_amount AS parent_signed,x.parent_billed_amount_abs AS parent_absolute,
     x.parent_actual_qty AS parent_actual,x.parent_billed_qty AS parent_billed,
     id.debtor_id,id.assigned_region,id.assigned_godown,id.state_id,id.district_id,id.area_id,id.type_id,
     CASE WHEN x.ordinality=0 THEN 8
          WHEN x.party_id IS NULL THEN 7
          ELSE coalesce(id.status,6) END::smallint AS status
   FROM app_private.ei_sales_fact x
   JOIN items i ON i.item_id=x.item_id
   JOIN depots d ON d.depot_id=x.depot_id
   LEFT JOIN identities id ON id.party_id=x.party_id
   WHERE x.voucher_date BETWEEN preceding_start AND preceding_end
     AND EXISTS (SELECT 1 FROM periods wp WHERE wp.period_bit=2)
     AND NOT EXISTS (SELECT 1 FROM excluded e WHERE e.item_id=x.item_id AND e.effective_from<=x.voucher_date
       AND (e.next_effective_from IS NULL OR x.voucher_date<e.next_effective_from))
   UNION ALL
   SELECT 4::smallint AS period,
     x.parent_id AS raw_row_id,x.voucher_date AS sales_date,i.sku_id,i.product_id,d.godown_id,d.region_id,
     i.category_id,i.subcategory_id,i.group_id,i.subgroup_id,
     x.party_id,x.ordinality>0 AS has_entry,x.actual_qty AS actual,x.billed_qty AS billed,
     x.billed_amount AS signed,x.billed_amount_abs AS absolute,
     x.ordinality<=1 AS carries_parent,
     x.parent_inserted_at,x.parent_billed_amount AS parent_signed,x.parent_billed_amount_abs AS parent_absolute,
     x.parent_actual_qty AS parent_actual,x.parent_billed_qty AS parent_billed,
     id.debtor_id,id.assigned_region,id.assigned_godown,id.state_id,id.district_id,id.area_id,id.type_id,
     CASE WHEN x.ordinality=0 THEN 8
          WHEN x.party_id IS NULL THEN 7
          ELSE coalesce(id.status,6) END::smallint AS status
   FROM app_private.ei_sales_fact x
   JOIN items i ON i.item_id=x.item_id
   JOIN depots d ON d.depot_id=x.depot_id
   LEFT JOIN identities id ON id.party_id=x.party_id
   WHERE x.voucher_date BETWEEN year_start AND year_end
     AND EXISTS (SELECT 1 FROM periods wp WHERE wp.period_bit=4)
     AND NOT EXISTS (SELECT 1 FROM excluded e WHERE e.item_id=x.item_id AND e.effective_from<=x.voucher_date
       AND (e.next_effective_from IS NULL OR x.voucher_date<e.next_effective_from))
 ), marked AS NOT MATERIALIZED (
   SELECT e.period,
     (NOT territory_filter OR (status=1
       AND (f.region IS NULL OR assigned_region=f.region) AND (f.assigned_godown IS NULL OR assigned_godown=f.assigned_godown)
       AND (f.state IS NULL OR state_id=f.state) AND (f.district IS NULL OR district_id=f.district)
       AND (f.area IS NULL OR area_id=f.area) AND (f.debtor_type IS NULL OR type_id=f.debtor_type))) AS selected,
     (CASE p_group
       WHEN 'region' THEN CASE WHEN status=1 THEN assigned_region END
       WHEN 'assigned_godown' THEN CASE WHEN status=1 THEN assigned_godown END
       WHEN 'state' THEN CASE WHEN status=1 THEN state_id END
       WHEN 'district' THEN CASE WHEN status=1 THEN district_id END
       WHEN 'area' THEN CASE WHEN status=1 THEN area_id END
       WHEN 'debtor_type' THEN CASE WHEN status=1 THEN type_id END
       WHEN 'selling_region' THEN region_id WHEN 'selling_godown' THEN godown_id
       WHEN 'category' THEN category_id WHEN 'subcategory' THEN subcategory_id
       WHEN 'group' THEN group_id WHEN 'subgroup' THEN subgroup_id
       WHEN 'product' THEN product_id WHEN 'sku' THEN sku_id
       WHEN 'month' THEN (date_trunc('month',sales_date)::date-date '2000-01-01')
     END)::bigint AS dimension_key,
     e.status,e.raw_row_id,e.sales_date,e.party_id,e.debtor_id,e.has_entry,e.carries_parent,
     (e.actual>0 OR e.billed>0 OR e.signed>0) AS purchased,
     e.actual,e.billed,e.signed,e.absolute,
     e.parent_inserted_at,e.parent_signed,e.parent_absolute,e.parent_actual,e.parent_billed
   FROM entries e
 ), pnames AS MATERIALIZED (
   SELECT period_bit::smallint AS period_bit,period COLLATE "C" AS period FROM periods
 ), agg_all AS MATERIALIZED (
   -- One streaming hash-aggregate pass (no materialized row set) yields the
   -- additive totals, the per-day parent scope and the per-ledger audit sums.
   -- gid: 7=(period,dimension) 11=(period,status) 15=(period) 13=(period,day) 14=(period,ledger)
   SELECT period,dimension_key,status,sales_date,party_id,
     grouping(period,dimension_key,status,sales_date,party_id) AS gid,
     count(*) FILTER(WHERE selected) AS t_rows,count(*) FILTER(WHERE selected AND has_entry) AS t_entries,
     count(signed) FILTER(WHERE selected) AS t_cs,sum(signed) FILTER(WHERE selected) AS t_ss,
     count(absolute) FILTER(WHERE selected) AS t_ca,sum(absolute) FILTER(WHERE selected) AS t_sa,
     count(actual) FILTER(WHERE selected) AS t_cac,sum(actual) FILTER(WHERE selected) AS t_sac,
     count(billed) FILTER(WHERE selected) AS t_cb,sum(billed) FILTER(WHERE selected) AS t_sb,
     count(*) FILTER(WHERE carries_parent) AS c_rows,count(*) FILTER(WHERE carries_parent AND has_entry) AS c_attr,
     max(parent_inserted_at) FILTER(WHERE carries_parent) AS c_ins,
     count(parent_signed) FILTER(WHERE carries_parent) AS c_cs,sum(parent_signed) FILTER(WHERE carries_parent) AS c_ss,
     count(parent_absolute) FILTER(WHERE carries_parent) AS c_ca,sum(parent_absolute) FILTER(WHERE carries_parent) AS c_sa,
     count(parent_actual) FILTER(WHERE carries_parent) AS c_cac,sum(parent_actual) FILTER(WHERE carries_parent) AS c_sac,
     count(parent_billed) FILTER(WHERE carries_parent) AS c_cb,sum(parent_billed) FILTER(WHERE carries_parent) AS c_sb,
     count(*) FILTER(WHERE debtor_id IS NOT NULL) AS a_me,count(*) FILTER(WHERE status=1) AS a_cl,
     count(*) FILTER(WHERE has_entry) AS a_ce,
     sum(absolute) FILTER(WHERE has_entry) AS a_att,sum(absolute) FILTER(WHERE status=1) AS a_cla,
     sum(absolute) FILTER(WHERE debtor_id IS NOT NULL) AS a_map,
     count(*) AS a_n,count(signed) AS a_cs,sum(signed) AS a_ss,count(absolute) AS a_ca,sum(absolute) AS a_sa,
     count(actual) AS a_cac,sum(actual) AS a_sac,count(billed) AS a_cb,sum(billed) AS a_sb
   FROM marked
   GROUP BY GROUPING SETS ((period,dimension_key),(period,status),(period),(period,sales_date),(period,party_id))
 ), work_totals AS MATERIALIZED (
   SELECT period,dimension_key,status,
     CASE WHEN p_group IN ('all','status') THEN CASE gid WHEN 11 THEN 2 ELSE 3 END
          ELSE CASE gid WHEN 7 THEN 1 WHEN 11 THEN 2 ELSE 3 END END::integer AS grouping_level,
     t_rows AS analytical_rows,t_entries AS customer_entries,
     CASE WHEN t_cs=t_rows THEN t_ss END AS sales_value,
     CASE WHEN t_ca=t_rows THEN t_sa END AS absolute_sales_value,
     CASE WHEN t_cac=t_rows THEN t_sac END AS actual_packages,
     CASE WHEN t_cb=t_rows THEN t_sb END AS billed_packages
   FROM agg_all
   WHERE gid IN (7,11,15) AND t_rows>0 AND (p_group NOT IN ('all','status') OR gid<>7)
 ), work_counts AS MATERIALIZED (
   SELECT period,dimension_key,status,grouping(dimension_key,status) AS grouping_level,
     count(DISTINCT raw_row_id) AS parent_rows,count(DISTINCT sales_date) AS observed_days,
     count(DISTINCT party_id) AS source_ledgers,count(DISTINCT debtor_id) AS mapped_customers,
     count(DISTINCT debtor_id) FILTER(WHERE purchased) AS purchasing_customers
   FROM marked WHERE selected
   GROUP BY GROUPING SETS ((period,dimension_key),(period,status),(period))
   HAVING count(*)>0 AND (p_group NOT IN ('all','status') OR grouping(dimension_key)=1)
 ), work_measures AS MATERIALIZED (
   SELECT t.*,c.parent_rows,c.observed_days,c.source_ledgers,c.mapped_customers,c.purchasing_customers
   FROM work_totals t JOIN work_counts c ON c.period=t.period AND c.grouping_level=t.grouping_level
     -- Dimension keys are dates or numeric IDs. Status codes start at one.
     AND coalesce(c.dimension_key,-9223372036854775808)=coalesce(t.dimension_key,-9223372036854775808)
     AND coalesce(c.status,0)=coalesce(t.status,0)
 ), measures AS (
   SELECT p.period,CASE WHEN p_group='month' THEN (date '2000-01-01'+m.dimension_key::integer)::text ELSE m.dimension_key::text END AS dimension_key,status_labels[m.status] AS status,m.grouping_level,m.analytical_rows,m.customer_entries,
     m.parent_rows,m.observed_days,m.source_ledgers,m.mapped_customers,m.purchasing_customers,
     m.sales_value,m.absolute_sales_value,m.actual_packages,m.billed_packages
   FROM work_measures m JOIN pnames pn ON pn.period_bit=m.period JOIN period_map p ON p.work_period=pn.period
   UNION ALL
   SELECT p.period,CASE WHEN p_group='all' THEN 'ALL' ELSE status_labels[m.status] END,NULL,1,
     m.analytical_rows,m.customer_entries,m.parent_rows,m.observed_days,m.source_ledgers,
     m.mapped_customers,m.purchasing_customers,m.sales_value,m.absolute_sales_value,m.actual_packages,m.billed_packages
   FROM work_measures m JOIN pnames pn ON pn.period_bit=m.period JOIN period_map p ON p.work_period=pn.period
   WHERE (p_group='all' AND m.grouping_level=3) OR (p_group='status' AND m.grouping_level=2)
 ), scope_days AS (
   SELECT pn.period,d.sales_date,d.c_rows AS parent_rows,d.c_attr AS attributed_parent_rows,d.c_ins AS source_max_inserted_at,
     CASE WHEN d.c_cs=d.c_rows THEN d.c_ss END AS sales_value,
     CASE WHEN d.c_ca=d.c_rows THEN d.c_sa END AS absolute_sales_value,
     CASE WHEN d.c_cac=d.c_rows THEN d.c_sac END AS actual_packages,
     CASE WHEN d.c_cb=d.c_rows THEN d.c_sb END AS billed_packages
   FROM agg_all d JOIN pnames pn ON pn.period_bit=d.period WHERE d.gid=13 AND d.c_rows>0
 ), scope AS (
   SELECT period,sum(parent_rows)::bigint AS parent_rows,sum(attributed_parent_rows)::bigint AS attributed_parent_rows,
     count(*) AS observed_days,max(source_max_inserted_at) AS source_max_inserted_at,
     CASE WHEN count(sales_value)=count(*) THEN sum(sales_value) END AS sales_value,
     CASE WHEN count(absolute_sales_value)=count(*) THEN sum(absolute_sales_value) END AS absolute_sales_value,
     CASE WHEN count(actual_packages)=count(*) THEN sum(actual_packages) END AS actual_packages,
     CASE WHEN count(billed_packages)=count(*) THEN sum(billed_packages) END AS billed_packages
   FROM scope_days GROUP BY period
 ), scope_status AS (
   SELECT pn.period,z.status,z.analytical_rows,z.customer_entries,z.mapped_customers,z.sales_value,z.absolute_sales_value,z.actual_packages,z.billed_packages
   FROM (SELECT period,status_labels[status] AS status,count(*) AS analytical_rows,count(*) FILTER(WHERE has_entry) AS customer_entries,
     count(DISTINCT debtor_id) AS mapped_customers,
     CASE WHEN count(signed)=count(*) THEN sum(signed) END AS sales_value,
     CASE WHEN count(absolute)=count(*) THEN sum(absolute) END AS absolute_sales_value,
     CASE WHEN count(actual)=count(*) THEN sum(actual) END AS actual_packages,
     CASE WHEN count(billed)=count(*) THEN sum(billed) END AS billed_packages
   FROM marked WHERE territory_filter GROUP BY period,status) z JOIN pnames pn ON pn.period_bit=z.period
 ), audit AS (
   -- The per-ledger groups are the (period,ledger) sets; the NULL ledger contributes measures only.
   SELECT pn.period,u.source_ledgers,u.mapped_ledgers,u.mapped_entries,u.classified_entries,u.customer_entries,
     u.attributed_absolute,u.classified_absolute,u.mapped_absolute,u.signed_total,u.absolute_total,u.actual_total,u.billed_total
   FROM (SELECT period,count(party_id) AS source_ledgers,count(party_id) FILTER(WHERE a_me>0) AS mapped_ledgers,
       sum(a_me)::bigint AS mapped_entries,sum(a_cl)::bigint AS classified_entries,sum(a_ce)::bigint AS customer_entries,
       sum(a_att) AS attributed_absolute,sum(a_cla) AS classified_absolute,sum(a_map) AS mapped_absolute,
       CASE WHEN count(signed_total)=count(*) THEN sum(signed_total) END AS signed_total,
       CASE WHEN count(absolute_total)=count(*) THEN sum(absolute_total) END AS absolute_total,
       CASE WHEN count(actual_total)=count(*) THEN sum(actual_total) END AS actual_total,
       CASE WHEN count(billed_total)=count(*) THEN sum(billed_total) END AS billed_total
     FROM (SELECT period,party_id,a_me,a_cl,a_ce,a_att,a_cla,a_map,
         CASE WHEN a_cs=a_n THEN a_ss END AS signed_total,CASE WHEN a_ca=a_n THEN a_sa END AS absolute_total,
         CASE WHEN a_cac=a_n THEN a_sac END AS actual_total,CASE WHEN a_cb=a_n THEN a_sb END AS billed_total
       FROM agg_all WHERE gid=14) ledger GROUP BY period) u JOIN pnames pn ON pn.period_bit=u.period
 ), pivot AS MATERIALIZED (
   SELECT dimension_key,
     (array_agg(ROW(analytical_rows,customer_entries,parent_rows,observed_days,source_ledgers,mapped_customers,
        purchasing_customers,sales_value,absolute_sales_value,actual_packages,billed_packages)::app_private.ei_sales_measure)
        FILTER(WHERE period='CURRENT'))[1] AS cur,
     (array_agg(ROW(analytical_rows,customer_entries,parent_rows,observed_days,source_ledgers,mapped_customers,
        purchasing_customers,sales_value,absolute_sales_value,actual_packages,billed_packages)::app_private.ei_sales_measure)
        FILTER(WHERE period='PRECEDING'))[1] AS prec,
     (array_agg(ROW(analytical_rows,customer_entries,parent_rows,observed_days,source_ledgers,mapped_customers,
        purchasing_customers,sales_value,absolute_sales_value,actual_packages,billed_packages)::app_private.ei_sales_measure)
        FILTER(WHERE period='YEAR_AGO'))[1] AS yr
   FROM measures WHERE grouping_level=1 AND (p_group<>'month' OR period='CURRENT')
   GROUP BY dimension_key
 ), grouped AS (
   SELECT k.dimension_key,(k.cur).sales_value AS sales_value,
     CASE WHEN k.dimension_key IS NOT NULL THEN
       CASE p_group
         WHEN 'region' THEN (SELECT name FROM public.regions WHERE id=k.dimension_key::bigint)
         WHEN 'selling_region' THEN (SELECT name FROM public.regions WHERE id=k.dimension_key::bigint)
         WHEN 'assigned_godown' THEN (SELECT name FROM public.godowns WHERE id=k.dimension_key::bigint)
         WHEN 'selling_godown' THEN (SELECT name FROM public.godowns WHERE id=k.dimension_key::bigint)
         WHEN 'state' THEN (SELECT state_name FROM public.ei_debtor_state WHERE id=k.dimension_key::bigint)
         WHEN 'district' THEN (SELECT district_name FROM public.ei_debtor_district WHERE id=k.dimension_key::bigint)
         WHEN 'area' THEN (SELECT area_name FROM public.ei_debtor_area WHERE id=k.dimension_key::bigint)
         WHEN 'debtor_type' THEN (SELECT name FROM public.ei_debtor_type WHERE id=k.dimension_key::bigint)
         WHEN 'category' THEN (SELECT category_name FROM public.categories WHERE id=k.dimension_key::bigint)
         WHEN 'subcategory' THEN (SELECT subcategory_name FROM public.sub_categories WHERE id=k.dimension_key::bigint)
         WHEN 'group' THEN (SELECT group_name FROM public.product_groups WHERE id=k.dimension_key::bigint)
         WHEN 'subgroup' THEN (SELECT sub_group_name FROM public.sub_groups WHERE id=k.dimension_key::bigint)
         WHEN 'product' THEN (SELECT item FROM public.products WHERE id=k.dimension_key::bigint)
         WHEN 'sku' THEN (SELECT concat(pr.item,' · ',sk.pack_size,' ',sk.uom) FROM public.product_skus sk
                           JOIN public.products pr ON pr.id=sk.product_id WHERE sk.id=k.dimension_key::bigint)
         ELSE k.dimension_key END ELSE 'Unresolved or missing' END AS label,
     k.cur AS current_measures,k.prec AS preceding_measures,k.yr AS year_measures,
     (SELECT sc.sales_value FROM scope sc WHERE sc.period='CURRENT') AS scope_sales
   FROM pivot k
 ), ranked AS (
   SELECT grouped.*,row_number() OVER(ORDER BY
     CASE WHEN p_sort='value_desc' THEN sales_value END DESC NULLS LAST,
     CASE WHEN p_sort='value_asc' THEN sales_value END ASC NULLS LAST,
     dimension_key COLLATE "C" NULLS LAST) AS ordinal
   FROM grouped
   WHERE nullif(btrim(p_search),'') IS NULL
     OR strpos(lower(coalesce(label,'')),lower(btrim(p_search)))>0
     OR strpos(lower(coalesce(dimension_key,'')),lower(btrim(p_search)))>0
 ), totals AS (SELECT count(*) AS n FROM ranked)
 SELECT jsonb_build_object('anchor',a,'group',p_group,'period',p_period,'filters',p_filters,'search',p_search,
   'classification_basis','CURRENT_VALID_ACTIVE_KYC','import_completeness','NOT_CERTIFIED',
   'comparison_basis',CASE WHEN p_period='mtd' THEN 'MATCHED_CALENDAR_DAY_CAPPED_AT_MONTH_END' ELSE 'ADJACENT_EQUAL_DAYS_AND_CALENDAR_YEAR_SHIFT' END,
   'contribution_basis','ELIGIBLE_SCOPE_BEFORE_ASSIGNED_TERRITORY_FILTERS',
   'dimensions',CASE WHEN p_include_dimensions THEN jsonb_build_object(
     'regions',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) ORDER BY name,id),'[]') FROM public.regions),
     'godowns',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'region_id',region_id) ORDER BY name,id),'[]') FROM public.godowns),
     'states',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',state_name,'region_id',region_id) ORDER BY state_name,id),'[]')
        FROM public.ei_debtor_state WHERE is_active),
     'districts',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',d.id,'name',d.district_name,'state_id',d.state_id) ORDER BY d.district_name,d.id),'[]')
        FROM public.ei_debtor_district d JOIN public.ei_debtor_state st ON st.id=d.state_id WHERE d.is_active AND st.is_active),
     'godown_districts',(SELECT coalesce(jsonb_agg(jsonb_build_object('godown_id',g.godown_id,'district_id',g.district_id) ORDER BY g.godown_id,g.district_id),'[]')
        FROM public.ei_debtor_godown_district g JOIN public.ei_debtor_district d ON d.id=g.district_id
        JOIN public.ei_debtor_state st ON st.id=d.state_id WHERE g.is_active AND d.is_active AND st.is_active),
     'areas',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',a.area_name,'district_id',a.district_id) ORDER BY a.area_name,a.id),'[]')
        FROM public.ei_debtor_area a JOIN public.ei_debtor_district d ON d.id=a.district_id
        JOIN public.ei_debtor_state st ON st.id=d.state_id WHERE a.is_active AND d.is_active AND st.is_active),
     'debtor_types',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) ORDER BY name,id),'[]')
        FROM public.ei_debtor_type WHERE is_active)) END,
   'total',totals.n,'has_more',NOT p_export AND totals.n>p_offset+p_limit,
   'export_scope',CASE WHEN NOT p_export THEN 'CURRENT_PAGE' WHEN totals.n<=20000 THEN 'ALL_FILTERED' ELSE 'LIMIT_EXCEEDED' END,
   -- Build comparison JSON only for the requested page (or a full export).
   'rows',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'key',dimension_key,'label',label,
      'current',to_jsonb(current_measures)-ARRAY['period','grouping_level','dimension_key','status'],
      'preceding',to_jsonb(preceding_measures)-ARRAY['period','grouping_level','dimension_key','status'],
      'year_ago',to_jsonb(year_measures)-ARRAY['period','grouping_level','dimension_key','status'],
      'asp_actual_package',CASE WHEN (current_measures).actual_packages>0 THEN
        sales_value/(current_measures).actual_packages END,
      'asp_billed_package',CASE WHEN (current_measures).billed_packages>0 THEN
        sales_value/(current_measures).billed_packages END,
      'contribution_pct',CASE WHEN scope_sales>0 THEN 100*sales_value/scope_sales END,
      'preceding_delta',sales_value-(preceding_measures).sales_value,
      'year_ago_delta',sales_value-(year_measures).sales_value,
      'preceding_growth_pct',CASE WHEN (preceding_measures).sales_value>0 THEN
        100*(sales_value-(preceding_measures).sales_value)/(preceding_measures).sales_value END,
      'year_ago_growth_pct',CASE WHEN (year_measures).sales_value>0 THEN
        100*(sales_value-(year_measures).sales_value)/(year_measures).sales_value END
      ) ORDER BY ordinal) FROM ranked
      WHERE (p_export AND totals.n<=20000) OR (NOT p_export AND ordinal>p_offset AND ordinal<=p_offset+p_limit)),'[]'),
   'periods',(SELECT jsonb_agg(jsonb_build_object('key',w.period,'from',w.starts,'to',w.ends,
     'scope',to_jsonb(s)-'period','selection',to_jsonb(m)-ARRAY['period','grouping_level','dimension_key','status'],
     'attribution',to_jsonb(u)-ARRAY['period','signed_total','absolute_total','actual_total','billed_total'],
     'coverage_pct',jsonb_build_object(
       'parents_attributed',100.0*s.attributed_parent_rows/nullif(s.parent_rows,0),
       'source_ledgers_mapped',100.0*u.mapped_ledgers/nullif(u.source_ledgers,0),
       'absolute_sales_attributed',CASE WHEN s.absolute_sales_value>0 THEN 100*coalesce(u.attributed_absolute,0)/s.absolute_sales_value END,
       'absolute_sales_mapped',CASE WHEN s.absolute_sales_value>0 THEN 100*coalesce(u.mapped_absolute,0)/s.absolute_sales_value END,
       'absolute_sales_classified',CASE WHEN s.absolute_sales_value>0 THEN 100*coalesce(u.classified_absolute,0)/s.absolute_sales_value END),
     'scope_statuses',coalesce(CASE WHEN territory_filter THEN (SELECT jsonb_object_agg(z.status,to_jsonb(z)-ARRAY['period','status'])
         FROM scope_status z WHERE z.period=w.work_period) ELSE
       (SELECT jsonb_object_agg(z.status,to_jsonb(z)-ARRAY['period','grouping_level','dimension_key','status'])
         FROM measures z WHERE z.period=w.period AND z.grouping_level=2) END,'{}'),
     'statuses',coalesce((SELECT jsonb_object_agg(z.status,to_jsonb(z)-ARRAY['period','grouping_level','dimension_key','status'])
         FROM measures z WHERE z.period=w.period AND z.grouping_level=2),'{}'),
     'residual',jsonb_build_object('sales_value',s.sales_value-u.signed_total,'absolute_sales_value',s.absolute_sales_value-u.absolute_total,
       'actual_packages',s.actual_packages-u.actual_total,'billed_packages',s.billed_packages-u.billed_total))
     ORDER BY CASE w.period WHEN 'CURRENT' THEN 1 WHEN 'PRECEDING' THEN 2 ELSE 3 END)
     FROM period_map w LEFT JOIN scope s ON s.period=w.work_period LEFT JOIN audit u ON u.period=w.work_period
     LEFT JOIN measures m ON m.period=w.period AND m.grouping_level=3))
 INTO result FROM totals;
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.ei_sales_history(p_anchor date DEFAULT NULL,p_months integer DEFAULT 12,p_group text DEFAULT 'month',p_region integer DEFAULT NULL,p_godown integer DEFAULT NULL,p_product bigint DEFAULT NULL,p_sku integer DEFAULT NULL,p_active_only boolean DEFAULT false,p_search text DEFAULT NULL,p_sort text DEFAULT 'value_desc',p_limit integer DEFAULT 50,p_offset integer DEFAULT 0,p_category integer DEFAULT NULL,p_subcategory integer DEFAULT NULL,p_group_id integer DEFAULT NULL,p_subgroup integer DEFAULT NULL,p_export boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE latest date; anchor_date date; anchor_month date; from_date date; result jsonb;
BEGIN
  PERFORM public.ei_sales_access();
  IF p_export IS NULL OR p_months IS NULL OR p_months NOT BETWEEN 1 AND 12 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 200 OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 20000
    OR p_group IS NULL OR p_group NOT IN ('month','region','godown','product','sku','category','subcategory','group','subgroup','region_month','godown_month','product_month','sku_month','category_month','subcategory_month','group_month','subgroup_month')
    OR p_sort IS NULL OR p_sort NOT IN ('value_desc','value_asc','key') OR length(coalesce(p_search,''))>120
  THEN RAISE EXCEPTION 'Invalid history bounds or grouping' USING ERRCODE='22023'; END IF;
  SELECT sales_date INTO latest FROM public.v_sales_daily_normalized WHERE sales_date IS NOT NULL ORDER BY sales_date DESC LIMIT 1;
  anchor_date:=coalesce(p_anchor,latest);
  IF anchor_date IS NULL THEN RETURN jsonb_build_object('rows','[]'::jsonb,'total',0,'coverage','NO_MAPPED_DATA'); END IF;
  IF latest IS NULL OR anchor_date>latest OR anchor_date<date '1900-01-01' THEN RAISE EXCEPTION 'Invalid anchor' USING ERRCODE='22023'; END IF;
  anchor_month:=date_trunc('month',anchor_date)::date;
  from_date:=(anchor_month-make_interval(months=>p_months-1))::date;
  WITH source AS (
    SELECT h.month_start,h.sku_id,h.product_id,h.region_id,h.godown_id,h.qty_units,h.qty_billed,h.billed_amount,h.source_max_inserted_at AS inserted_at,
      true AS monthly_source,h.amount_ambiguous
    FROM public.ei_sales_verified_months(from_date,anchor_month,p_region,p_godown,p_product,p_sku) h
    WHERE h.month_start>=from_date AND h.month_start<anchor_month
      AND (p_region IS NULL OR h.region_id=p_region) AND (p_godown IS NULL OR h.godown_id=p_godown)
      AND (p_product IS NULL OR h.product_id=p_product) AND (p_sku IS NULL OR h.sku_id=p_sku)
    UNION ALL
    SELECT anchor_month,d.sku_id,d.product_id,d.region_id,d.godown_id,d.qty_units,d.qty_billed,d.billed_amount,d.inserted_at,false,d.billed_amount IS NULL
    FROM public.ei_sales_product_rows(anchor_month,anchor_date) d
    WHERE d.sales_date BETWEEN anchor_month AND anchor_date
      AND (p_region IS NULL OR d.region_id=p_region) AND (p_godown IS NULL OR d.godown_id=p_godown)
      AND (p_product IS NULL OR d.product_id=p_product) AND (p_sku IS NULL OR d.sku_id=p_sku)
  ), enriched AS (
    SELECT s.*,
      CASE split_part(p_group,'_month',1)
        WHEN 'month' THEN 'ALL' WHEN 'region' THEN s.region_id::text WHEN 'godown' THEN s.godown_id::text
        WHEN 'product' THEN s.product_id::text WHEN 'sku' THEN s.sku_id::text WHEN 'category' THEN c.id::text
        WHEN 'subcategory' THEN sc.id::text WHEN 'group' THEN pg.id::text WHEN 'subgroup' THEN sg.id::text END AS dimension_id,
      CASE split_part(p_group,'_month',1)
        WHEN 'month' THEN 'All sales' WHEN 'region' THEN r.name WHEN 'godown' THEN g.name WHEN 'product' THEN p.item
        WHEN 'sku' THEN concat(p.item,' · ',k.pack_size,' ',k.uom) WHEN 'category' THEN c.category_name
        WHEN 'subcategory' THEN sc.subcategory_name WHEN 'group' THEN pg.group_name WHEN 'subgroup' THEN sg.sub_group_name END AS dimension_name
    FROM source s LEFT JOIN public.product_skus k ON k.id=s.sku_id LEFT JOIN public.products p ON p.id=s.product_id
      LEFT JOIN public.sub_groups sg ON sg.id=p.sub_group_id LEFT JOIN public.product_groups pg ON pg.id=sg.product_group_id
      LEFT JOIN public.sub_categories sc ON sc.id=pg.sub_category_id LEFT JOIN public.categories c ON c.id=sc.category_id
      LEFT JOIN public.regions r ON r.id=s.region_id LEFT JOIN public.godowns g ON g.id=s.godown_id
    WHERE (NOT coalesce(p_active_only,false) OR k.is_active IS TRUE)
    AND ((p_category IS NULL AND p_subcategory IS NULL AND p_group_id IS NULL AND p_subgroup IS NULL) OR s.product_id IN (
 SELECT ph.product_id FROM public.v_ei_sales_product_hierarchy ph
 WHERE (p_category IS NULL OR ph.category_id=p_category) AND (p_subcategory IS NULL OR ph.subcategory_id=p_subcategory)
 AND (p_group_id IS NULL OR ph.group_id=p_group_id) AND (p_subgroup IS NULL OR ph.subgroup_id=p_subgroup)))
  ), matched AS (
    SELECT *,CASE WHEN p_group='month' OR right(p_group,6)='_month' THEN month_start END AS report_month
    FROM enriched
    WHERE nullif(trim(p_search),'') IS NULL
      OR strpos(lower(coalesce(dimension_name,'')),lower(trim(p_search)))>0
      OR strpos(lower(coalesce(dimension_id,'')),lower(trim(p_search)))>0
  ), rollup AS (
    -- One aggregate pass provides both the search-filtered scope and the rows.
    SELECT grouping(dimension_id) AS is_scope,dimension_id,coalesce(dimension_name,'Unmapped') AS dimension_name,
      report_month AS month,count(*) AS source_groups,count(*) FILTER(WHERE monthly_source) AS historical_groups,
      count(*) FILTER(WHERE amount_ambiguous) AS ambiguous_amount_groups,
      count(*) FILTER(WHERE qty_units IS NULL) AS missing_actual_groups,
      count(*) FILTER(WHERE qty_billed IS NULL) AS missing_billed_groups,
      CASE WHEN count(*) FILTER(WHERE amount_ambiguous)=0 THEN sum(billed_amount) END AS sales_value,
      sum(billed_amount) AS source_reported_amount,
      CASE WHEN count(qty_units)=count(*) THEN sum(qty_units) END AS actual_packages,
      CASE WHEN count(qty_billed)=count(*) THEN sum(qty_billed) END AS billed_packages,
      max(inserted_at) AS source_max_inserted_at
    FROM matched
    GROUP BY GROUPING SETS ((dimension_id,dimension_name,report_month),())
  ), scope_total AS (
    SELECT source_groups,ambiguous_amount_groups,sales_value,source_reported_amount,actual_packages,billed_packages
    FROM rollup WHERE is_scope=1
  ), grouped AS (
    SELECT dimension_id,dimension_name,month,source_groups,historical_groups,ambiguous_amount_groups,
      missing_actual_groups,missing_billed_groups,sales_value,source_reported_amount,actual_packages,
      billed_packages,source_max_inserted_at
    FROM rollup WHERE is_scope=0
  ), metrics AS (
    SELECT *,CASE WHEN actual_packages>0 THEN sales_value/actual_packages END AS asp_actual_package,
      CASE WHEN billed_packages>0 THEN sales_value/billed_packages END AS asp_billed_package,
      CASE WHEN ambiguous_amount_groups+missing_actual_groups+missing_billed_groups>0 THEN 'MISSING_OR_AMBIGUOUS_MEASURES' ELSE 'OBSERVED_NOT_CERTIFIED' END AS coverage
    FROM grouped
  ), ranked AS (
    SELECT *,row_number() OVER(ORDER BY CASE WHEN p_sort='value_desc' THEN sales_value END DESC NULLS LAST,
      CASE WHEN p_sort='value_asc' THEN sales_value END ASC NULLS LAST,month NULLS LAST,dimension_id NULLS LAST,dimension_name) AS ordinal
    FROM metrics
  )
  SELECT jsonb_build_object('anchor',anchor_date,'start_date',from_date,'latest_mapped_date',latest,'total',(SELECT count(*) FROM ranked),
    'limit',p_limit,'offset',p_offset,'scope_total',(SELECT to_jsonb(t) FROM scope_total t),
    'export_scope',CASE WHEN NOT p_export THEN 'CURRENT_PAGE_ONLY' WHEN (SELECT count(*) FROM ranked)<=20000 THEN 'ALL_FILTERED' ELSE 'LIMIT_EXCEEDED' END,
    'has_more',NOT p_export AND ((SELECT count(*) FROM ranked)>p_offset+p_limit),'quantity_basis','NET_PACKAGE_COUNTS_NOT_PHYSICAL_QUANTITY',
    'import_completeness','NOT_CERTIFIED','historical_measure_basis','BOUNDED_DAILY_SOURCE_MONTHLY_GROUPS',
    'rows',coalesce(jsonb_agg(to_jsonb(page) ORDER BY ordinal),'[]'::jsonb))
  INTO result FROM (SELECT * FROM ranked WHERE (p_export AND (SELECT count(*) FROM ranked)<=20000)
      OR (NOT p_export AND ordinal>p_offset AND ordinal<=p_offset+p_limit)) page;
  RETURN result;
END $$;

COMMIT;
