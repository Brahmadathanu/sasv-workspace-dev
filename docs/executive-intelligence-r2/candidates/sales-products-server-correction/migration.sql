BEGIN;
SET LOCAL lock_timeout = '2s';
-- Unapplied production performance correction. Derive the private exact reader
-- directly from the restored month-state baseline after verifying provenance.
-- This route uses the same function-local work_mem as the deployed exact legacy reader.
DO $migration$
DECLARE
  definition text := pg_get_functiondef('app_private.ei_sales_territory_fast(date,date,text,text,jsonb,text,integer,integer,boolean,boolean,text)'::regprocedure);
  patched text;
BEGIN
  IF md5(definition) <> '26fff9a365aebad0ecb85cd992cb8e52'
     OR md5(pg_get_functiondef('app_private.ei_sales_territory(date,date,text,text,jsonb,text,integer,integer,boolean,boolean,text)'::regprocedure))
        <> 'fd619ce9d24576c2475be40640112587'
  THEN
    RAISE EXCEPTION 'Sales reader definitions changed since production readback';
  END IF;
  patched := replace(definition,$before$CREATE OR REPLACE FUNCTION app_private.ei_sales_territory_fast($before$,$after$CREATE FUNCTION app_private.ei_sales_territory_products_corrected($after$);
  IF patched = definition THEN RAISE EXCEPTION 'Unexpected Sales reader definition at patch 1'; END IF;
  definition := patched;
  patched := replace(definition,$before$ SET plan_cache_mode TO 'force_custom_plan'
$before$,$after$ SET plan_cache_mode TO 'force_custom_plan'
 SET work_mem TO '16MB'
$after$);
  IF patched = definition THEN RAISE EXCEPTION 'Unexpected Sales reader definition at patch 2'; END IF;
  definition := patched;
  patched := replace(definition,$before$ territory_filter constant boolean := false;$before$,$after$ territory_filter boolean;
 f record;
 scoped boolean;$after$);
  IF patched = definition THEN RAISE EXCEPTION 'Unexpected Sales reader definition at patch 3'; END IF;
  definition := patched;
  patched := replace(definition,$before$ PERFORM public.ei_sales_access();$before$,$after$ PERFORM public.ei_sales_access();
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

 scoped := num_nonnulls(f.selling_region,f.selling_godown,f.category,f.subcategory,
     f."group",f.subgroup,f.product,f.sku)>0 OR coalesce(f.active_only,false);$after$);
  IF patched = definition THEN RAISE EXCEPTION 'Unexpected Sales reader definition at patch 4'; END IF;
  definition := patched;
  patched := replace(definition,$before$   WHERE l.kind='I'
 ), depots$before$,$after$   WHERE l.kind='I'
     AND (f.product IS NULL OR sk.product_id=f.product) AND (f.sku IS NULL OR sk.sku_id=f.sku)
     AND (f.category IS NULL OR h.category_id=f.category) AND (f.subcategory IS NULL OR h.subcategory_id=f.subcategory)
     AND (f."group" IS NULL OR h.group_id=f."group") AND (f.subgroup IS NULL OR h.subgroup_id=f.subgroup)
     AND (NOT coalesce(f.active_only,false) OR sk.is_active)
 ), depots$after$);
  IF patched = definition THEN RAISE EXCEPTION 'Unexpected Sales reader definition at patch 5'; END IF;
  definition := patched;
  patched := replace(definition,$before$   WHERE l.kind='D'
 ), mapped$before$,$after$   WHERE l.kind='D' AND (f.selling_region IS NULL OR g.region_id=f.selling_region)
     AND (f.selling_godown IS NULL OR g.godown_id=f.selling_godown)
 ), mapped$after$);
  IF patched = definition THEN RAISE EXCEPTION 'Unexpected Sales reader definition at patch 6'; END IF;
  definition := patched;
  patched := replace(definition,$before$ ), identities AS MATERIALIZED (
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
$before$,$after$$after$);
  IF patched = definition THEN RAISE EXCEPTION 'Unexpected Sales reader definition at patch 7'; END IF;
  definition := patched;
  patched := replace(definition,$before$ ), excl AS MATERIALIZED (
   SELECT l.id AS item_id,c.effective_from,c.next_effective_from
   FROM app_private.ei_sales_scope_periods c JOIN app_private.ei_sales_label l ON l.kind='I' AND l.key=c.alias_key
   WHERE c.scope IS NOT NULL AND c.scope NOT IN ('UNCLASSIFIED','SASV_HISTORICAL_PACK','SASV_SAMPLE')
 ), st_cnt AS (
   -- Attribution-status partition only: exact distinct parents and days per status, read from the fact
   -- (a distinct count cannot be composed from month cells). Empty and skipped for every other group.
   SELECT s.period_bit,s.status,count(DISTINCT s.parent_id) AS parent_rows,count(DISTINCT s.voucher_date) AS observed_days
   FROM (SELECT p.period_bit,f.parent_id,f.voucher_date,
           CASE WHEN f.ordinality=0 THEN 8 WHEN f.party_id IS NULL THEN 7 ELSE coalesce(i.status,6) END::smallint AS status
         FROM periods p JOIN app_private.ei_sales_fact f ON f.voucher_date BETWEEN p.starts AND p.ends
         JOIN items it ON it.item_id=f.item_id JOIN depots dp ON dp.depot_id=f.depot_id
         LEFT JOIN identities i ON i.party_id=f.party_id
         WHERE p_group='status' AND NOT EXISTS (SELECT 1 FROM excl e WHERE e.item_id=f.item_id AND e.effective_from<=f.voucher_date
           AND (e.next_effective_from IS NULL OR f.voucher_date<e.next_effective_from))) s
   GROUP BY 1,2
$before$,$after$$after$);
  IF patched = definition THEN RAISE EXCEPTION 'Unexpected Sales reader definition at patch 8'; END IF;
  definition := patched;
  patched := replace(definition,$before$ ), party_cells AS MATERIALIZED ($before$,$after$ ), identities AS MATERIALIZED (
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
 ), excl AS MATERIALIZED (
   SELECT l.id AS item_id,c.effective_from,c.next_effective_from
   FROM app_private.ei_sales_scope_periods c JOIN app_private.ei_sales_label l ON l.kind='I' AND l.key=c.alias_key
   WHERE c.scope IS NOT NULL AND c.scope NOT IN ('UNCLASSIFIED','SASV_HISTORICAL_PACK','SASV_SAMPLE')
 ), blocked AS MATERIALIZED (
   -- One lookup row per item. Keeping the date test on the preserved side
   -- avoids hashing the fact stream for a reverse anti join.
   SELECT item_id,range_agg(daterange(effective_from,next_effective_from,'[)')) AS dates
   FROM excl GROUP BY item_id
 ), exact_entries AS MATERIALIZED (
   -- Read only the dimensions needed by exact counts. Monetary payloads are
   -- carried here for scoped party sums and assigned selection measures.
   SELECT period_bit,parent_id,voucher_date,selected,dk,party_id,status,debtor_id,purchased,
     signed,absolute,actual,billed
   FROM (
     SELECT p.period_bit,x.parent_id,x.voucher_date,it.item_id AS eligible_item,dp.depot_id AS eligible_depot,
       coalesce(x.voucher_date <@ ex.dates,false) AS outside_scope,
       territory_filter AND i.status=1
         AND (f.region IS NULL OR i.assigned_region=f.region)
         AND (f.assigned_godown IS NULL OR i.assigned_godown=f.assigned_godown)
         AND (f.state IS NULL OR i.state_id=f.state)
         AND (f.district IS NULL OR i.district_id=f.district)
         AND (f.area IS NULL OR i.area_id=f.area)
         AND (f.debtor_type IS NULL OR i.type_id=f.debtor_type) AS selected,
       (CASE p_group
         WHEN 'region' THEN i.assigned_region WHEN 'assigned_godown' THEN i.assigned_godown
         WHEN 'state' THEN i.state_id WHEN 'district' THEN i.district_id
         WHEN 'area' THEN i.area_id WHEN 'debtor_type' THEN i.type_id
         WHEN 'month' THEN (date_trunc('month',x.voucher_date)::date-date '2000-01-01')
         WHEN 'selling_region' THEN dp.region_id WHEN 'selling_godown' THEN dp.godown_id
         WHEN 'category' THEN it.category_id WHEN 'subcategory' THEN it.subcategory_id
         WHEN 'group' THEN it.group_id WHEN 'subgroup' THEN it.subgroup_id
         WHEN 'product' THEN it.product_id WHEN 'sku' THEN it.sku_id
       END)::bigint AS dk,
       CASE WHEN x.ordinality=0 THEN -1 ELSE coalesce(x.party_id,0) END AS party_id,
       CASE WHEN x.ordinality=0 THEN 8 WHEN x.party_id IS NULL THEN 7 ELSE coalesce(i.status,6) END::smallint AS status,
       CASE WHEN territory_filter THEN i.debtor_id END AS debtor_id,
       x.actual_qty>0 OR x.billed_qty>0 OR x.billed_amount>0 AS purchased,
       CASE WHEN scoped OR territory_filter THEN x.billed_amount END AS signed,
       CASE WHEN scoped OR territory_filter THEN x.billed_amount_abs END AS absolute,
       CASE WHEN scoped OR territory_filter THEN x.actual_qty END AS actual,
       CASE WHEN scoped OR territory_filter THEN x.billed_qty END AS billed
     FROM periods p JOIN app_private.ei_sales_fact x ON x.voucher_date BETWEEN p.starts AND p.ends
     LEFT JOIN items it ON it.item_id=x.item_id
     LEFT JOIN depots dp ON dp.depot_id=x.depot_id
     LEFT JOIN identities i ON i.party_id=x.party_id
     LEFT JOIN blocked ex ON ex.item_id=x.item_id
     -- Keep the eligibility predicate above the lookup joins. Flattening them
     -- lets the planner rescan the entire date window for each selling depot.
     OFFSET 0
   ) resolved
   WHERE eligible_item IS NOT NULL AND eligible_depot IS NOT NULL AND NOT outside_scope
 ), scoped_parties AS (
   SELECT period_bit,party_id,count(*) AS n_rows,count(*) FILTER(WHERE party_id<>-1) AS n_entries,
     count(*) FILTER(WHERE purchased) AS n_purch,count(signed) AS cs,sum(signed) AS ss,
     count(absolute) AS ca,sum(absolute) AS sa,count(actual) AS cac,sum(actual) AS sac,
     count(billed) AS cb,sum(billed) AS sb,sum(absolute) FILTER(WHERE party_id<>-1) AS ae_sa
   FROM exact_entries WHERE scoped GROUP BY period_bit,party_id
 ), st_cnt AS (
   -- A parent belongs to one voucher date. Count distinct parents by day
   -- before rolling up to the period, using a single presorted aggregation.
   SELECT period_bit,status,sum(parents)::bigint AS parent_rows,count(*) AS observed_days
   FROM (
     SELECT period_bit,status,voucher_date,count(DISTINCT parent_id) AS parents
     FROM exact_entries WHERE NOT territory_filter GROUP BY period_bit,status,voucher_date
   ) days
   GROUP BY period_bit,status
 ), dk_customers AS (
   -- Each ledger has at most one active canonical debtor. Fold exact ledger
   -- membership first, then exact debtor membership. The NULL debtor
   -- bucket contributes to ledger counts and neither debtor count.
   SELECT period_bit,dk,sum(ledgers)::bigint AS source_ledgers,
     count(debtor_id) AS mapped_customers,
     count(debtor_id) FILTER (WHERE purchased) AS purchasing_customers
   FROM (
     SELECT ledger.period_bit,ledger.dk,i.debtor_id,count(*) AS ledgers,bool_or(ledger.purchased) AS purchased
     FROM (
       SELECT period_bit,dk,party_id,bool_or(purchased) AS purchased
       FROM exact_entries
       WHERE party_id>0 AND NOT territory_filter
         AND p_group NOT IN ('all','status','region','assigned_godown','state','district','area','debtor_type')
       GROUP BY period_bit,dk,party_id
     ) ledger
     LEFT JOIN identities i USING(party_id)
     GROUP BY ledger.period_bit,ledger.dk,i.debtor_id
   ) debtors
   GROUP BY period_bit,dk ), party_cells AS MATERIALIZED ($after$);
  IF patched = definition THEN RAISE EXCEPTION 'Unexpected Sales reader definition at patch 9'; END IF;
  definition := patched;
  patched := replace(definition,$before$   FROM segs s JOIN app_private.ei_sales_month_party c ON s.ff<=s.fl AND c.month BETWEEN s.ff AND s.fl$before$,$after$   FROM segs s JOIN app_private.ei_sales_month_party c ON NOT scoped AND s.ff<=s.fl AND c.month BETWEEN s.ff AND s.fl$after$);
  IF patched = definition THEN RAISE EXCEPTION 'Unexpected Sales reader definition at patch 10'; END IF;
  definition := patched;
  patched := replace(definition,$before$   FROM ranges r CROSS JOIN LATERAL app_private.ei_sales_party_cells(r.r_from,r.r_to) c$before$,$after$   FROM ranges r CROSS JOIN LATERAL app_private.ei_sales_party_cells(r.r_from,r.r_to) c WHERE NOT scoped
   UNION ALL
   SELECT * FROM scoped_parties$after$);
  IF patched = definition THEN RAISE EXCEPTION 'Unexpected Sales reader definition at patch 11'; END IF;
  definition := patched;
  patched := replace(definition,$before$     NULL::bigint AS source_ledgers,NULL::bigint AS mapped_customers,NULL::bigint AS purchasing_customers,$before$,$after$     coalesce(dc.source_ledgers,0) AS source_ledgers,coalesce(dc.mapped_customers,0) AS mapped_customers,coalesce(dc.purchasing_customers,0) AS purchasing_customers,$after$);
  IF patched = definition THEN RAISE EXCEPTION 'Unexpected Sales reader definition at patch 12'; END IF;
  definition := patched;
  patched := replace(definition,$before$   FROM dk_level d JOIN pnames pn ON pn.period_bit=d.period_bit$before$,$after$   FROM dk_level d JOIN pnames pn ON pn.period_bit=d.period_bit
   -- One equality key keeps the month/measure join from matching every row
   -- within each period before testing the dimension key.
   LEFT JOIN dk_customers dc ON ARRAY[dc.period_bit::bigint,coalesce(dc.dk,-9223372036854775808)]
    = ARRAY[d.period_bit::bigint,coalesce(d.dk,-9223372036854775808)]$after$);
  IF patched = definition THEN RAISE EXCEPTION 'Unexpected Sales reader definition at patch 13'; END IF;
  definition := patched;
  patched := replace(definition,$before$ ), work_measures AS MATERIALIZED ($before$,$after$ ), assigned AS (
   -- The assignment is applied to the current classified identities only.
   -- Distinct parents must be recomputed because one parent can carry entries
   -- for several assigned territories, including entries outside the selection.
   SELECT period_bit,dk,status,grouping(dk,status) AS grouping_level,
     count(*) AS analytical_rows,count(*) FILTER(WHERE party_id<>-1) AS customer_entries,
     count(DISTINCT parent_id) AS parent_rows,count(DISTINCT voucher_date) AS observed_days,
     count(DISTINCT party_id) FILTER(WHERE party_id>0) AS source_ledgers,
     count(DISTINCT debtor_id) AS mapped_customers,
     count(DISTINCT debtor_id) FILTER(WHERE purchased) AS purchasing_customers,
     CASE WHEN count(signed)=count(*) THEN sum(signed) END AS sales_value,
     CASE WHEN count(absolute)=count(*) THEN sum(absolute) END AS absolute_sales_value,
     CASE WHEN count(actual)=count(*) THEN sum(actual) END AS actual_packages,
     CASE WHEN count(billed)=count(*) THEN sum(billed) END AS billed_packages
   FROM exact_entries WHERE territory_filter AND selected
   GROUP BY period_bit,GROUPING SETS ((dk),(status),())
 ), work_measures AS MATERIALIZED ($after$);
  IF patched = definition THEN RAISE EXCEPTION 'Unexpected Sales reader definition at patch 14'; END IF;
  definition := patched;
  patched := replace(definition,$before$   WHERE p_group NOT IN ('all','status','region','assigned_godown','state','district','area','debtor_type')$before$,$after$   WHERE NOT territory_filter AND p_group NOT IN ('all','status','region','assigned_godown','state','district','area','debtor_type')$after$);
  IF patched = definition THEN RAISE EXCEPTION 'Unexpected Sales reader definition at patch 15'; END IF;
  definition := patched;
  patched := replace(definition,$before$   FROM terr_dk d JOIN pnames pn ON pn.period_bit=d.period_bit$before$,$after$   FROM terr_dk d JOIN pnames pn ON pn.period_bit=d.period_bit WHERE NOT territory_filter$after$);
  IF patched = definition THEN RAISE EXCEPTION 'Unexpected Sales reader definition at patch 16'; END IF;
  definition := patched;
  patched := replace(definition,$before$JOIN pnames pn ON pn.period_bit=x.period_bit
   UNION ALL$before$,$after$JOIN pnames pn ON pn.period_bit=x.period_bit WHERE NOT territory_filter
   UNION ALL$after$);
  IF patched = definition THEN RAISE EXCEPTION 'Unexpected Sales reader definition at patch 17'; END IF;
  definition := patched;
  patched := replace(definition,$before$   JOIN l3c c ON c.period_bit=t.period_bit$before$,$after$   JOIN l3c c ON c.period_bit=t.period_bit WHERE NOT territory_filter
   UNION ALL
   SELECT pn.period,x.dk,x.status,x.grouping_level,x.analytical_rows,x.customer_entries,x.parent_rows,x.observed_days,
     x.source_ledgers,x.mapped_customers,x.purchasing_customers,
     x.sales_value,x.absolute_sales_value,x.actual_packages,x.billed_packages
   FROM assigned x JOIN pnames pn ON pn.period_bit=x.period_bit$after$);
  IF patched = definition THEN RAISE EXCEPTION 'Unexpected Sales reader definition at patch 18'; END IF;
  definition := patched;
  patched := replace(definition,$before$   SELECT NULL::text AS period,NULL::text AS status WHERE false$before$,$after$   SELECT pn.period,status_labels[x.status] AS status,x.analytical_rows,x.customer_entries,x.mapped_customers,
     x.sales_value,x.absolute_sales_value,x.actual_packages,x.billed_packages
   FROM l2 x JOIN pnames pn ON pn.period_bit=x.period_bit WHERE territory_filter$after$);
  IF patched = definition THEN RAISE EXCEPTION 'Unexpected Sales reader definition at patch 19'; END IF;
  definition := patched;
  EXECUTE definition;
END $migration$;
REVOKE ALL ON FUNCTION app_private.ei_sales_territory_products_corrected(date,date,text,text,jsonb,text,integer,integer,boolean,boolean,text)
  FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION app_private.ei_sales_territory(
 p_from date, p_to date, p_group text, p_period text, p_filters jsonb,
 p_sort text, p_limit integer, p_offset integer, p_export boolean, p_include_dimensions boolean, p_search text
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF (p_export IS TRUE OR p_filters <> '{}'::jsonb) AND p_export IS NOT NULL
    AND (p_group IN ('all','product','sku','category','subcategory','group','subgroup','selling_region','selling_godown')
         OR (p_filters ?| ARRAY['region','assigned_godown','state','district','area','debtor_type']
           AND p_group IN ('status','month','region','assigned_godown','state','district','area','debtor_type')))
    AND p_period IN ('mtd','ytd','rolling_12','custom')
    AND p_sort IN ('value_desc','value_asc','key') AND p_limit BETWEEN 1 AND 200 AND p_offset BETWEEN 0 AND 20000
    AND p_include_dimensions IS NOT NULL AND length(coalesce(p_search,''))<=120
    AND jsonb_typeof(p_filters)='object'
    AND coalesce((SELECT ready FROM app_private.ei_sales_month_state),false)
 THEN
   RETURN app_private.ei_sales_territory_products_corrected(p_from,p_to,p_group,p_period,p_filters,
     p_sort,p_limit,p_offset,p_export,p_include_dimensions,p_search);
 END IF;
 IF p_filters = '{}'::jsonb AND p_export IS NOT TRUE AND p_include_dimensions IS NOT NULL
    AND p_group IN ('all','status','product','sku','category','subcategory','group','subgroup','selling_region','selling_godown','month',
                    'region','assigned_godown','state','district','area','debtor_type')
    AND p_period IN ('mtd','ytd','rolling_12','custom')
    AND p_sort IN ('value_desc','value_asc','key') AND p_limit BETWEEN 1 AND 200 AND p_offset BETWEEN 0 AND 20000
    AND length(coalesce(p_search,''))<=120
    AND coalesce((SELECT ready FROM app_private.ei_sales_month_state),false)
 THEN
   BEGIN
     RETURN app_private.ei_sales_territory_fast(p_from,p_to,p_group,p_period,p_filters,p_sort,p_limit,p_offset,p_export,p_include_dimensions,p_search);
   EXCEPTION WHEN OTHERS THEN
     -- Validation, permission and timeout errors are the caller's answer; anything else falls back to the exact reader.
     IF SQLSTATE IN ('22023','42501','57014') THEN RAISE; END IF;
     RAISE WARNING 'Sales month-state reader failed (%); using the exact legacy reader',SQLERRM;
   END;
 END IF;
 RETURN app_private.ei_sales_territory_legacy(p_from,p_to,p_group,p_period,p_filters,p_sort,p_limit,p_offset,p_export,p_include_dimensions,p_search);
END $$;
COMMIT;
