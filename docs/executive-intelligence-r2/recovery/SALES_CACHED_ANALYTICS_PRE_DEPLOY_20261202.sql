-- Captured immediately before final cached analytics canary.
BEGIN;
SET LOCAL lock_timeout='5s';
-- app_private.ei_sales_territory p_from date, p_to date, p_group text, p_period text, p_filters jsonb, p_sort text, p_limit integer, p_offset integer, p_export boolean, p_include_dimensions boolean, p_search text; owner=postgres; acl={postgres=X/postgres,authenticated=X/postgres}; md5=545d99b3e6c099eec42bb1bfa2771c05
CREATE OR REPLACE FUNCTION app_private.ei_sales_territory(p_from date, p_to date, p_group text, p_period text, p_filters jsonb, p_sort text, p_limit integer, p_offset integer, p_export boolean, p_include_dimensions boolean, p_search text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
 SET jit TO 'off'
 SET work_mem TO '16MB'
AS $function$
DECLARE
 a date;
 start_date date;
 latest date;
 result jsonb;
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

 WITH periods AS MATERIALIZED (
   SELECT 'CURRENT' AS period,start_date AS starts,a AS ends
   UNION ALL SELECT 'PRECEDING',
     CASE WHEN p_period='mtd' THEN (start_date-interval '1 month')::date ELSE start_date-(a-start_date+1) END,
     CASE WHEN p_period='mtd' THEN least((start_date-interval '1 month')::date+(a-start_date),start_date-1) ELSE start_date-1 END
   UNION ALL SELECT 'YEAR_AGO',(start_date-interval '1 year')::date,(a-interval '1 year')::date
 ), boundaries AS (
   SELECT starts AS boundary FROM periods UNION SELECT ends+1 FROM periods
 ), segments AS (
   SELECT boundary AS starts,lead(boundary) OVER(ORDER BY boundary)-1 AS ends FROM boundaries
 ), scan_windows AS MATERIALIZED (
   -- Expand an eligible parent only once, even when comparisons overlap.
   SELECT s.starts,s.ends,array_agg(p.period) AS period_keys
   FROM segments s JOIN periods p ON s.starts BETWEEN p.starts AND p.ends
   WHERE s.ends IS NOT NULL GROUP BY s.starts,s.ends
 ), parents AS MATERIALIZED (
   SELECT w.period_keys,s.*,r.customer_breakdown,r.billed_amount_abs,h.category_id,h.subcategory_id,h.group_id,h.subgroup_id
   FROM scan_windows w CROSS JOIN LATERAL public.ei_sales_product_rows(w.starts,w.ends) s
   JOIN public.tally_sales_vreg_snapshot r ON r.id=s.raw_row_id
   JOIN public.product_skus k ON k.id=s.sku_id
   LEFT JOIN public.v_ei_sales_product_hierarchy h ON h.product_id=s.product_id
   WHERE (f.selling_region IS NULL OR s.region_id=f.selling_region) AND (f.selling_godown IS NULL OR s.godown_id=f.selling_godown)
     AND (f.product IS NULL OR s.product_id=f.product) AND (f.sku IS NULL OR s.sku_id=f.sku)
     AND (f.category IS NULL OR h.category_id=f.category) AND (f.subcategory IS NULL OR h.subcategory_id=f.subcategory)
     AND (f."group" IS NULL OR h.group_id=f."group") AND (f.subgroup IS NULL OR h.subgroup_id=f.subgroup)
     AND (NOT coalesce(f.active_only,false) OR k.is_active)
 ), identities AS MATERIALIZED (
   -- Resolve the small canonical alias register once per query. Keep inactive
   -- aliases in this lookup solely to report their separate exception state.
   SELECT al.party_key,CASE WHEN al.is_active THEN al.debtor_id END AS debtor_id,
     c.region_id AS assigned_region,c.godown_id AS assigned_godown,c.state_id,c.district_id,c.area_id,c.type_id,
     CASE
       WHEN al.is_active IS NOT TRUE THEN 'ALIAS_INACTIVE'
       WHEN c.debtor_id IS NULL THEN 'CLASSIFICATION_MISSING'
       WHEN app_private.ei_debtor_effective_status(k.lifecycle_status,c.is_valid)='INVALID' THEN 'CLASSIFICATION_INVALID'
       WHEN app_private.ei_debtor_effective_status(k.lifecycle_status,c.is_valid)='ACTIVE' THEN 'CLASSIFIED'
       ELSE 'KYC_INCOMPLETE'
     END AS status
   FROM public.ei_debtor_alias al
   LEFT JOIN public.ei_debtor_kyc k ON k.debtor_id=al.debtor_id AND al.is_active
   LEFT JOIN app_private.ei_debtor_classification_effective c ON c.debtor_id=al.debtor_id AND al.is_active
 ), entries AS (
   SELECT p.period_keys,p.raw_row_id,p.sales_date,p.sku_id,p.product_id,p.godown_id,p.region_id,
     p.category_id,p.subcategory_id,p.group_id,p.subgroup_id,
     x.party_key,x.has_entry,x.actual,x.billed,x.signed,x.absolute,
     i.debtor_id,i.assigned_region,i.assigned_godown,i.state_id,i.district_id,i.area_id,i.type_id,
     CASE WHEN NOT x.has_entry THEN 'ATTRIBUTION_UNAVAILABLE'
          WHEN x.party_key IS NULL THEN 'IDENTITY_MISSING'
          ELSE coalesce(i.status,'IDENTITY_UNMAPPED') END AS status
   FROM parents p
   CROSS JOIN LATERAL (
     SELECT nullif(lower(btrim(j.party)),'') AS party_key,true AS has_entry,
       j.actual_qty AS actual,j.billed_qty AS billed,j.billed_amount AS signed,j.billed_amount_abs AS absolute
     FROM jsonb_to_recordset(p.customer_breakdown) j(party text,actual_qty numeric,billed_qty numeric,billed_amount numeric,billed_amount_abs numeric)
     UNION ALL
     SELECT NULL,false,p.qty_units,p.qty_billed,p.billed_amount,p.billed_amount_abs
     WHERE coalesce(jsonb_array_length(p.customer_breakdown),0)=0
   ) x
   LEFT JOIN identities i ON i.party_key=x.party_key
 ), marked AS MATERIALIZED (
   SELECT w.period,e.raw_row_id,e.sales_date,e.party_key,e.debtor_id,e.has_entry,
     e.actual,e.billed,e.signed,e.absolute,e.status,
     (NOT territory_filter OR (status='CLASSIFIED'
       AND (f.region IS NULL OR assigned_region=f.region) AND (f.assigned_godown IS NULL OR assigned_godown=f.assigned_godown)
       AND (f.state IS NULL OR state_id=f.state) AND (f.district IS NULL OR district_id=f.district)
       AND (f.area IS NULL OR area_id=f.area) AND (f.debtor_type IS NULL OR type_id=f.debtor_type))) AS selected,
     CASE p_group
       WHEN 'region' THEN CASE WHEN status='CLASSIFIED' THEN assigned_region::text END
       WHEN 'assigned_godown' THEN CASE WHEN status='CLASSIFIED' THEN assigned_godown::text END
       WHEN 'state' THEN CASE WHEN status='CLASSIFIED' THEN state_id::text END
       WHEN 'district' THEN CASE WHEN status='CLASSIFIED' THEN district_id::text END
       WHEN 'area' THEN CASE WHEN status='CLASSIFIED' THEN area_id::text END
       WHEN 'debtor_type' THEN CASE WHEN status='CLASSIFIED' THEN type_id::text END
       WHEN 'selling_region' THEN region_id::text WHEN 'selling_godown' THEN godown_id::text
       WHEN 'category' THEN category_id::text WHEN 'subcategory' THEN subcategory_id::text
       WHEN 'group' THEN group_id::text WHEN 'subgroup' THEN subgroup_id::text
       WHEN 'product' THEN product_id::text WHEN 'sku' THEN sku_id::text
       WHEN 'all' THEN 'ALL' WHEN 'status' THEN status WHEN 'month' THEN date_trunc('month',sales_date)::date::text
     END AS dimension_key
   FROM entries e CROSS JOIN LATERAL unnest(e.period_keys) w(period)
 ), measures AS (
   SELECT period,dimension_key,status,grouping(dimension_key,status) AS grouping_level,
     count(*) AS analytical_rows,count(*) FILTER(WHERE has_entry) AS customer_entries,
     count(DISTINCT raw_row_id) AS parent_rows,count(DISTINCT sales_date) AS observed_days,
     count(DISTINCT party_key) AS source_ledgers,count(DISTINCT debtor_id) AS mapped_customers,
     count(DISTINCT debtor_id) FILTER(WHERE actual>0 OR billed>0 OR signed>0) AS purchasing_customers,
     CASE WHEN count(signed)=count(*) THEN sum(signed) END AS sales_value,
     CASE WHEN count(absolute)=count(*) THEN sum(absolute) END AS absolute_sales_value,
     CASE WHEN count(actual)=count(*) THEN sum(actual) END AS actual_packages,
     CASE WHEN count(billed)=count(*) THEN sum(billed) END AS billed_packages
   FROM marked WHERE selected
   GROUP BY period,GROUPING SETS ((dimension_key),(status),())
 ), scope AS (
   SELECT period,count(*) AS parent_rows,count(*) FILTER(WHERE jsonb_array_length(customer_breakdown)>0) AS attributed_parent_rows,
     count(DISTINCT sales_date) AS observed_days,max(inserted_at) AS source_max_inserted_at,
     CASE WHEN count(billed_amount)=count(*) THEN sum(billed_amount) END AS sales_value,
     CASE WHEN count(billed_amount_abs)=count(*) THEN sum(billed_amount_abs) END AS absolute_sales_value,
     CASE WHEN count(qty_units)=count(*) THEN sum(qty_units) END AS actual_packages,
     CASE WHEN count(qty_billed)=count(*) THEN sum(qty_billed) END AS billed_packages
   FROM parents CROSS JOIN LATERAL unnest(period_keys) w(period) GROUP BY period
 ), scope_status AS (
   SELECT period,status,count(*) AS analytical_rows,count(*) FILTER(WHERE has_entry) AS customer_entries,
     count(DISTINCT debtor_id) AS mapped_customers,
     CASE WHEN count(signed)=count(*) THEN sum(signed) END AS sales_value,
     CASE WHEN count(absolute)=count(*) THEN sum(absolute) END AS absolute_sales_value,
     CASE WHEN count(actual)=count(*) THEN sum(actual) END AS actual_packages,
     CASE WHEN count(billed)=count(*) THEN sum(billed) END AS billed_packages
   FROM marked WHERE territory_filter GROUP BY period,status
 ), audit AS (
   SELECT period,count(*) FILTER(WHERE debtor_id IS NOT NULL) AS mapped_entries,
     count(*) FILTER(WHERE status='CLASSIFIED') AS classified_entries,
     count(DISTINCT party_key) AS source_ledgers,count(DISTINCT party_key) FILTER(WHERE debtor_id IS NOT NULL) AS mapped_ledgers,
     count(*) FILTER(WHERE has_entry) AS customer_entries,
     sum(absolute) FILTER(WHERE has_entry) AS attributed_absolute,
     sum(absolute) FILTER(WHERE status='CLASSIFIED') AS classified_absolute,
     sum(absolute) FILTER(WHERE debtor_id IS NOT NULL) AS mapped_absolute,
     CASE WHEN count(signed)=count(*) THEN sum(signed) END AS signed_total,
     CASE WHEN count(absolute)=count(*) THEN sum(absolute) END AS absolute_total,
     CASE WHEN count(actual)=count(*) THEN sum(actual) END AS actual_total,
     CASE WHEN count(billed)=count(*) THEN sum(billed) END AS billed_total
   FROM marked GROUP BY period
 ), keys AS (
   SELECT DISTINCT dimension_key FROM measures WHERE grouping_level=1 AND (p_group<>'month' OR period='CURRENT')
 ), grouped AS (
   SELECT k.dimension_key,c.sales_value,
     jsonb_build_object('key',k.dimension_key,'label',CASE WHEN k.dimension_key IS NOT NULL THEN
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
         ELSE k.dimension_key END ELSE 'Unresolved or missing' END,'current',to_jsonb(c)-ARRAY['period','grouping_level','dimension_key','status'],
       'preceding',to_jsonb(p)-ARRAY['period','grouping_level','dimension_key','status'],
       'year_ago',to_jsonb(y)-ARRAY['period','grouping_level','dimension_key','status'],
       'asp_actual_package',CASE WHEN c.actual_packages>0 THEN c.sales_value/c.actual_packages END,
       'asp_billed_package',CASE WHEN c.billed_packages>0 THEN c.sales_value/c.billed_packages END,
       'contribution_pct',CASE WHEN s.sales_value>0 THEN 100*c.sales_value/s.sales_value END,
       'preceding_delta',c.sales_value-p.sales_value,'year_ago_delta',c.sales_value-y.sales_value,
       'preceding_growth_pct',CASE WHEN p.sales_value>0 THEN 100*(c.sales_value-p.sales_value)/p.sales_value END,
       'year_ago_growth_pct',CASE WHEN y.sales_value>0 THEN 100*(c.sales_value-y.sales_value)/y.sales_value END) AS row_data
   FROM keys k
   LEFT JOIN measures c ON c.period='CURRENT' AND c.grouping_level=1 AND c.dimension_key IS NOT DISTINCT FROM k.dimension_key
   LEFT JOIN measures p ON p.period='PRECEDING' AND p_group<>'month' AND p.grouping_level=1 AND p.dimension_key IS NOT DISTINCT FROM k.dimension_key
   LEFT JOIN measures y ON y.period='YEAR_AGO' AND p_group<>'month' AND y.grouping_level=1 AND y.dimension_key IS NOT DISTINCT FROM k.dimension_key
   LEFT JOIN scope s ON s.period='CURRENT'
 ), ranked AS (
   SELECT row_data,row_number() OVER(ORDER BY
     CASE WHEN p_sort='value_desc' THEN sales_value END DESC NULLS LAST,
     CASE WHEN p_sort='value_asc' THEN sales_value END ASC NULLS LAST,
     dimension_key COLLATE "C" NULLS LAST) AS ordinal
   FROM grouped
   WHERE nullif(btrim(p_search),'') IS NULL
     OR strpos(lower(coalesce(row_data->>'label','')),lower(btrim(p_search)))>0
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
   'rows',coalesce((SELECT jsonb_agg(row_data ORDER BY ordinal) FROM ranked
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
         FROM scope_status z WHERE z.period=w.period) ELSE
       (SELECT jsonb_object_agg(z.status,to_jsonb(z)-ARRAY['period','grouping_level','dimension_key','status'])
         FROM measures z WHERE z.period=w.period AND z.grouping_level=2) END,'{}'),
     'statuses',coalesce((SELECT jsonb_object_agg(z.status,to_jsonb(z)-ARRAY['period','grouping_level','dimension_key','status'])
         FROM measures z WHERE z.period=w.period AND z.grouping_level=2),'{}'),
     'residual',jsonb_build_object('sales_value',s.sales_value-u.signed_total,'absolute_sales_value',s.absolute_sales_value-u.absolute_total,
       'actual_packages',s.actual_packages-u.actual_total,'billed_packages',s.billed_packages-u.billed_total))
     ORDER BY CASE w.period WHEN 'CURRENT' THEN 1 WHEN 'PRECEDING' THEN 2 ELSE 3 END)
     FROM periods w LEFT JOIN scope s USING(period) LEFT JOIN audit u USING(period)
     LEFT JOIN measures m ON m.period=w.period AND m.grouping_level=3))
 INTO result FROM totals;
 RETURN result;
END $function$;

-- public.ei_sales_history p_anchor date, p_months integer, p_group text, p_region integer, p_godown integer, p_product bigint, p_sku integer, p_active_only boolean, p_search text, p_sort text, p_limit integer, p_offset integer, p_category integer, p_subcategory integer, p_group_id integer, p_subgroup integer, p_export boolean; owner=postgres; acl={postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}; md5=4e8c8a69a4f7c741e9fd14202f573d0b
CREATE OR REPLACE FUNCTION public.ei_sales_history(p_anchor date DEFAULT NULL::date, p_months integer DEFAULT 12, p_group text DEFAULT 'month'::text, p_region integer DEFAULT NULL::integer, p_godown integer DEFAULT NULL::integer, p_product bigint DEFAULT NULL::bigint, p_sku integer DEFAULT NULL::integer, p_active_only boolean DEFAULT false, p_search text DEFAULT NULL::text, p_sort text DEFAULT 'value_desc'::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0, p_category integer DEFAULT NULL::integer, p_subcategory integer DEFAULT NULL::integer, p_group_id integer DEFAULT NULL::integer, p_subgroup integer DEFAULT NULL::integer, p_export boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
    SELECT s.*,k.pack_size,k.uom,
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
    SELECT * FROM enriched WHERE nullif(trim(p_search),'') IS NULL OR strpos(lower(coalesce(dimension_name,'')),lower(trim(p_search)))>0 OR strpos(lower(coalesce(dimension_id,'')),lower(trim(p_search)))>0
  ), scope_total AS (
    SELECT count(*) AS source_groups,count(*) FILTER(WHERE amount_ambiguous) AS ambiguous_amount_groups,
      CASE WHEN NOT bool_or(amount_ambiguous) THEN sum(billed_amount) END AS sales_value,
      sum(billed_amount) AS source_reported_amount,
      CASE WHEN count(qty_units)=count(*) THEN sum(qty_units) END AS actual_packages,
      CASE WHEN count(qty_billed)=count(*) THEN sum(qty_billed) END AS billed_packages
    FROM matched
  ), grouped AS (
    SELECT dimension_id,coalesce(dimension_name,'Unmapped') AS dimension_name,
      CASE WHEN p_group='month' OR right(p_group,6)='_month' THEN month_start END AS month,
      count(*) AS source_groups,count(*) FILTER(WHERE monthly_source) AS historical_groups,
      count(*) FILTER(WHERE amount_ambiguous) AS ambiguous_amount_groups,
      count(*) FILTER(WHERE qty_units IS NULL) AS missing_actual_groups,
      count(*) FILTER(WHERE qty_billed IS NULL) AS missing_billed_groups,
      CASE WHEN count(*) FILTER(WHERE amount_ambiguous)=0 THEN sum(billed_amount) END AS sales_value,
      sum(billed_amount) AS source_reported_amount,
      CASE WHEN count(*) FILTER(WHERE qty_units IS NULL)=0 THEN sum(qty_units) END AS actual_packages,
      CASE WHEN count(*) FILTER(WHERE qty_billed IS NULL)=0 THEN sum(qty_billed) END AS billed_packages,
      max(inserted_at) AS source_max_inserted_at
    FROM matched
    GROUP BY dimension_id,dimension_name,CASE WHEN p_group='month' OR right(p_group,6)='_month' THEN month_start END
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
END $function$;

-- public.ei_sales_product_rows p_from date, p_to date; owner=postgres; acl={postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}; md5=cbda6465540e06f70f289279a3a8a8b6
CREATE OR REPLACE FUNCTION public.ei_sales_product_rows(p_from date, p_to date)
 RETURNS TABLE(sales_date date, sku_id integer, product_id bigint, godown_id integer, region_id integer, qty_units numeric, qty_billed numeric, billed_amount numeric, source_key text, inserted_at timestamp with time zone, raw_row_id bigint)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
 IF NOT public.ei_can_read_sales() THEN RETURN; END IF;
 IF p_from IS NULL AND p_to IS NULL THEN RETURN; END IF;
 IF p_from IS NULL OR p_to IS NULL OR p_from<date '1900-01-01' OR p_to<p_from OR p_to>p_from+366 THEN
  RAISE EXCEPTION 'Invalid bounded product sales period' USING ERRCODE='22023'; END IF;
 RETURN QUERY
 WITH raw AS MATERIALIZED (
  SELECT s.id,s.voucher_date,s.tally_item_name,s.godown_label,s.act_qty_value,s.bill_qty_value,s.billed_amount_value,s.source_key,s.inserted_at
  FROM public.tally_sales_vreg_snapshot s WHERE s.voucher_date BETWEEN p_from AND p_to
 ), labels AS MATERIALIZED (
  SELECT l.tally_item_name,public.normalize_key(l.tally_item_name) AS key FROM (SELECT DISTINCT r.tally_item_name FROM raw r) l
 ), locations AS MATERIALIZED (
  SELECT l.godown_label,public.normalize_key(l.godown_label) AS key FROM (SELECT DISTINCT r.godown_label FROM raw r) l
 ), sku_keys AS MATERIALIZED (
  SELECT public.normalize_key(a.alias_text) AS key,min(k.id) AS sku_id,min(k.product_id)::bigint AS product_id,count(*) AS matches
  FROM public.sku_aliases a JOIN public.product_skus k ON k.id=a.sku_id GROUP BY 1
 ), godown_keys AS MATERIALIZED (
  SELECT public.normalize_key(a.alias_text) AS key,min(g.id) AS godown_id,min(g.region_id) AS region_id,count(*) AS matches
  FROM public.godown_aliases a JOIN public.godowns g ON g.id=a.godown_id GROUP BY 1
 ), items AS MATERIALIZED (
  SELECT l.tally_item_name,l.key,k.sku_id,k.product_id FROM labels l JOIN sku_keys k ON k.key=l.key AND k.matches=1
 ), depots AS MATERIALIZED (
  SELECT l.godown_label,g.godown_id,g.region_id FROM locations l JOIN godown_keys g ON g.key=l.key AND g.matches=1
 ), scope_events AS MATERIALIZED (
  SELECT DISTINCT ON(c.alias_key,c.effective_from) c.alias_key,c.effective_from,c.scope
  FROM public.sales_item_scope c WHERE c.effective_from<=p_to ORDER BY c.alias_key,c.effective_from,c.id DESC
 ), scope_periods AS MATERIALIZED (
  SELECT e.alias_key,e.effective_from,lead(e.effective_from) OVER(PARTITION BY e.alias_key ORDER BY e.effective_from) AS next_effective_from,e.scope
  FROM scope_events e
 )
 SELECT s.voucher_date,k.sku_id::integer,k.product_id,g.godown_id,g.region_id,s.act_qty_value,s.bill_qty_value,s.billed_amount_value,s.source_key,s.inserted_at,s.id
 FROM raw s JOIN items k ON k.tally_item_name=s.tally_item_name JOIN depots g ON g.godown_label=s.godown_label
 LEFT JOIN scope_periods c ON c.alias_key=k.key AND c.effective_from<=s.voucher_date AND (c.next_effective_from IS NULL OR s.voucher_date<c.next_effective_from)
 WHERE c.scope IS NULL OR c.scope IN ('UNCLASSIFIED','SASV_HISTORICAL_PACK','SASV_SAMPLE');
END $function$;

-- public.ei_sales_verified_months p_from date, p_to date, p_region integer, p_godown integer, p_product bigint, p_sku integer; owner=postgres; acl={postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}; md5=ae492f7cf10c19a9e6d36e0f46e0c3dd
CREATE OR REPLACE FUNCTION public.ei_sales_verified_months(p_from date, p_to date, p_region integer DEFAULT NULL::integer, p_godown integer DEFAULT NULL::integer, p_product bigint DEFAULT NULL::bigint, p_sku integer DEFAULT NULL::integer)
 RETURNS TABLE(month_start date, sku_id integer, product_id bigint, region_id integer, godown_id integer, qty_units numeric, qty_billed numeric, billed_amount numeric, source_max_inserted_at timestamp with time zone, amount_ambiguous boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
 PERFORM public.ei_sales_access();
 IF p_from IS NULL OR p_to IS NULL OR p_from<>date_trunc('month',p_from)::date OR p_to<>date_trunc('month',p_to)::date OR p_from>p_to OR p_to> (p_from+interval '12 months')::date THEN RAISE EXCEPTION 'Invalid month bounds' USING ERRCODE='22023'; END IF;
 IF p_from=p_to THEN RETURN; END IF;
 RETURN QUERY
 SELECT date_trunc('month',d.sales_date)::date,d.sku_id,d.product_id,d.region_id,d.godown_id,
 CASE WHEN count(*) FILTER(WHERE d.qty_units IS NULL)=0 THEN sum(d.qty_units) END,
 CASE WHEN count(*) FILTER(WHERE d.qty_billed IS NULL)=0 THEN sum(d.qty_billed) END,
 sum(d.billed_amount),max(d.inserted_at),count(*) FILTER(WHERE d.billed_amount IS NULL)>0
 FROM public.ei_sales_product_rows(p_from,p_to-1) d WHERE d.sales_date>=p_from AND d.sales_date<p_to
 AND (p_region IS NULL OR d.region_id=p_region) AND (p_godown IS NULL OR d.godown_id=p_godown) AND (p_product IS NULL OR d.product_id=p_product) AND (p_sku IS NULL OR d.sku_id=p_sku)
 GROUP BY 1,2,3,4,5;
END $function$;
ALTER POLICY tally_sales_vreg_snapshot_etl_admin_write ON public.tally_sales_vreg_snapshot USING (is_etl_admin(( SELECT auth.uid() AS uid))) WITH CHECK (is_etl_admin(( SELECT auth.uid() AS uid)));
DROP VIEW app_private.ei_sales_sku_keys, app_private.ei_sales_godown_keys, app_private.ei_sales_scope_periods;
COMMIT;
