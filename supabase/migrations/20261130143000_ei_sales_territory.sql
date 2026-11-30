BEGIN;

CREATE FUNCTION app_private.ei_sales_territory(
 p_from date, p_to date, p_group text, p_period text, p_filters jsonb,
 p_sort text, p_limit integer, p_offset integer, p_export boolean, p_include_dimensions boolean, p_search text
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET jit=off SET work_mem='16MB' AS $$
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
END $$;

REVOKE ALL ON FUNCTION app_private.ei_sales_territory(date,date,text,text,jsonb,text,integer,integer,boolean,boolean,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION app_private.ei_sales_territory(date,date,text,text,jsonb,text,integer,integer,boolean,boolean,text) TO authenticated;

CREATE FUNCTION public.ei_sales_territory(
 p_from date DEFAULT NULL, p_to date DEFAULT NULL, p_group text DEFAULT 'region', p_period text DEFAULT 'mtd',
 p_filters jsonb DEFAULT '{}', p_sort text DEFAULT 'value_desc', p_limit integer DEFAULT 50,
 p_offset integer DEFAULT 0, p_export boolean DEFAULT false, p_include_dimensions boolean DEFAULT false, p_search text DEFAULT NULL
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT app_private.ei_sales_territory(p_from,p_to,p_group,p_period,p_filters,p_sort,p_limit,p_offset,p_export,p_include_dimensions,p_search)
$$;
REVOKE ALL ON FUNCTION public.ei_sales_territory(date,date,text,text,jsonb,text,integer,integer,boolean,boolean,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ei_sales_territory(date,date,text,text,jsonb,text,integer,integer,boolean,boolean,text) TO authenticated;
COMMIT;
