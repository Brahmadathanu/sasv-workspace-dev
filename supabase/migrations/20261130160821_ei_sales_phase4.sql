BEGIN;

DROP FUNCTION public.ei_sales_history(date,integer,text,integer,integer,bigint,integer,boolean,text,text,integer,integer,integer,integer,integer,integer) RESTRICT;

DROP FUNCTION public.ei_sales_exceptions(date,integer,integer,text,integer,integer,integer,integer,integer,integer) RESTRICT;

DROP FUNCTION public.ei_sales_mtd_product_page(text,integer,integer) RESTRICT;

CREATE FUNCTION public.ei_sales_history(p_anchor date DEFAULT NULL,p_months integer DEFAULT 12,p_group text DEFAULT 'month',p_region integer DEFAULT NULL,p_godown integer DEFAULT NULL,p_product bigint DEFAULT NULL,p_sku integer DEFAULT NULL,p_active_only boolean DEFAULT false,p_search text DEFAULT NULL,p_sort text DEFAULT 'value_desc',p_limit integer DEFAULT 50,p_offset integer DEFAULT 0,p_category integer DEFAULT NULL,p_subcategory integer DEFAULT NULL,p_group_id integer DEFAULT NULL,p_subgroup integer DEFAULT NULL,p_export boolean DEFAULT false) RETURNS jsonb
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
END $$;

CREATE FUNCTION public.ei_sales_exceptions(p_anchor date DEFAULT NULL,p_region integer DEFAULT NULL,p_godown integer DEFAULT NULL,p_search text DEFAULT NULL,p_limit integer DEFAULT 50,p_offset integer DEFAULT 0,p_category integer DEFAULT NULL,p_subcategory integer DEFAULT NULL,p_group_id integer DEFAULT NULL,p_subgroup integer DEFAULT NULL,
 p_eligibility text DEFAULT NULL,p_activity text DEFAULT NULL,p_export boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE latest date; a date; m date; region_code text; result jsonb;
BEGIN
  PERFORM public.ei_sales_access();
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 200 OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 20000 OR length(coalesce(p_search,''))>120 THEN RAISE EXCEPTION 'Invalid page' USING ERRCODE='22023'; END IF;
  IF p_export IS NULL OR p_eligibility NOT IN ('INACTIVE_CURRENT_MASTER','CURRENT_ELIGIBLE','NOT_CURRENTLY_LISTED','ELIGIBILITY_UNKNOWN')
    OR p_activity NOT IN ('NO_RECORDED_SALES_COVERAGE_UNCERTIFIED','MISSING_MEASURES','BILLED_SALES_OFFSET_BY_RETURNS',
      'ZERO_NET_BILLED_OTHER_ACTIVITY','NET_RETURNS','NET_POSITIVE_BILLED')
  THEN RAISE EXCEPTION 'Invalid exception filters' USING ERRCODE='22023'; END IF;
  SELECT sales_date INTO latest FROM public.v_sales_daily_normalized WHERE sales_date IS NOT NULL ORDER BY sales_date DESC LIMIT 1;
  a:=coalesce(p_anchor,latest);
  IF a IS NULL THEN RETURN jsonb_build_object('rows','[]'::jsonb,'total',0,'coverage','NO_MAPPED_DATA'); END IF;
  IF latest IS NULL OR a>latest THEN RAISE EXCEPTION 'Invalid anchor' USING ERRCODE='22023'; END IF;
  m:=date_trunc('month',a)::date;
  IF p_godown IS NOT NULL THEN
    SELECT r.code INTO region_code FROM public.godowns g JOIN public.regions r ON r.id=g.region_id WHERE g.id=p_godown AND (p_region IS NULL OR g.region_id=p_region);
    IF region_code IS NULL THEN RAISE EXCEPTION 'Unknown or conflicting godown/region' USING ERRCODE='22023'; END IF;
  ELSIF p_region IS NOT NULL THEN
    SELECT code INTO region_code FROM public.regions WHERE id=p_region;
    IF region_code IS NULL THEN RAISE EXCEPTION 'Unknown region' USING ERRCODE='22023'; END IF;
  END IF;
  WITH activity AS (
    SELECT d.sku_id,count(*) AS recorded_rows,sum(d.qty_billed) AS net_billed,
      count(*) FILTER(WHERE d.qty_billed>0) AS positive_rows,count(*) FILTER(WHERE d.qty_billed<0) AS return_rows,
      count(*) FILTER(WHERE d.qty_billed IS NULL OR d.qty_units IS NULL OR d.billed_amount IS NULL) AS missing_rows
    FROM public.ei_sales_product_rows(m,a) d WHERE d.sales_date BETWEEN m AND a
      AND (p_region IS NULL OR d.region_id=p_region) AND (p_godown IS NULL OR d.godown_id=p_godown) GROUP BY d.sku_id
  ), classified AS (
    SELECT k.id AS sku_id,k.product_id,p.item AS product_name,k.pack_size,k.uom,k.is_active,k.price_list_ik,k.price_list_ok,
      x.recorded_rows,x.net_billed,x.positive_rows,x.return_rows,x.missing_rows,
      CASE WHEN k.is_active IS NOT TRUE THEN 'INACTIVE_CURRENT_MASTER'
        WHEN region_code='IK' AND k.price_list_ik IS TRUE THEN 'CURRENT_ELIGIBLE'
        WHEN region_code='OK' AND k.price_list_ok IS TRUE THEN 'CURRENT_ELIGIBLE'
        WHEN region_code IS NULL AND (k.price_list_ik IS TRUE OR k.price_list_ok IS TRUE) THEN 'CURRENT_ELIGIBLE'
        WHEN region_code IS NULL OR region_code IN ('IK','OK') THEN 'NOT_CURRENTLY_LISTED'
        ELSE 'ELIGIBILITY_UNKNOWN' END AS eligibility,
      CASE WHEN x.recorded_rows IS NULL THEN 'NO_RECORDED_SALES_COVERAGE_UNCERTIFIED'
        WHEN x.missing_rows>0 THEN 'MISSING_MEASURES'
        WHEN x.net_billed=0 AND x.positive_rows>0 AND x.return_rows>0 THEN 'BILLED_SALES_OFFSET_BY_RETURNS'
        WHEN x.net_billed=0 THEN 'ZERO_NET_BILLED_OTHER_ACTIVITY'
        WHEN x.net_billed<0 THEN 'NET_RETURNS' ELSE 'NET_POSITIVE_BILLED' END AS activity_state
    FROM public.product_skus k JOIN public.products p ON p.id=k.product_id LEFT JOIN activity x ON x.sku_id=k.id
    WHERE (nullif(trim(p_search),'') IS NULL OR strpos(lower(p.item),lower(trim(p_search)))>0 OR strpos(k.id::text,trim(p_search))>0)
    AND ((p_category IS NULL AND p_subcategory IS NULL AND p_group_id IS NULL AND p_subgroup IS NULL) OR k.product_id IN (
 SELECT ph.product_id FROM public.v_ei_sales_product_hierarchy ph
 WHERE (p_category IS NULL OR ph.category_id=p_category) AND (p_subcategory IS NULL OR ph.subcategory_id=p_subcategory)
 AND (p_group_id IS NULL OR ph.group_id=p_group_id) AND (p_subgroup IS NULL OR ph.subgroup_id=p_subgroup)))
  ), ranked AS (
    SELECT *,row_number() OVER(ORDER BY product_name,sku_id) AS ordinal FROM classified
    WHERE (p_eligibility IS NULL OR eligibility=p_eligibility)
      AND (p_activity IS NULL AND activity_state<>'NET_POSITIVE_BILLED' OR activity_state=p_activity)
  )
  SELECT jsonb_build_object('anchor',a,'start_date',m,'import_completeness','NOT_CERTIFIED','eligibility_basis','CURRENT_MASTER_ONLY',
    'eligibility_counts',coalesce((SELECT jsonb_object_agg(eligibility,n)
      FROM (SELECT eligibility,count(*) n FROM ranked GROUP BY eligibility) counts),'{}'),
    'activity_counts',coalesce((SELECT jsonb_object_agg(activity_state,n)
      FROM (SELECT activity_state,count(*) n FROM ranked GROUP BY activity_state) counts),'{}'),
    'export_scope',CASE WHEN NOT p_export THEN 'CURRENT_PAGE_ONLY' WHEN (SELECT count(*) FROM ranked)<=20000 THEN 'ALL_FILTERED' ELSE 'LIMIT_EXCEEDED' END,
    'has_more',NOT p_export AND (SELECT count(*) FROM ranked)>p_offset+p_limit,
    'total',(SELECT count(*) FROM ranked),'limit',p_limit,'offset',p_offset,'rows',coalesce(jsonb_agg(to_jsonb(page) ORDER BY ordinal),'[]'::jsonb))
    INTO result FROM (SELECT * FROM ranked WHERE (p_export AND (SELECT count(*) FROM ranked)<=20000)
      OR (NOT p_export AND ordinal>p_offset AND ordinal<=p_offset+p_limit)) page;
  RETURN result;
END $$;

CREATE FUNCTION public.ei_sales_mtd_product_page(p_search text DEFAULT ''::text, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0,
 p_anchor date DEFAULT NULL,p_region integer DEFAULT NULL,p_godown integer DEFAULT NULL,
 p_category integer DEFAULT NULL,p_subcategory integer DEFAULT NULL,p_group_id integer DEFAULT NULL,p_subgroup integer DEFAULT NULL,
 p_active_only boolean DEFAULT false,p_sort text DEFAULT 'value_desc',p_export boolean DEFAULT false)
 RETURNS TABLE(report_date date, month_start date, month_upto_date date, product_id bigint, product_name text, sku_count bigint, sales_value numeric, sales_units numeric, billed_units numeric, latest_day_sales_value numeric, latest_day_sales_units numeric, average_daily_sales_value numeric, total_rows bigint)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
DECLARE latest date;
BEGIN
  -- Retain the original empty result for authenticated callers without access.
  IF NOT public.ei_can_read_sales() THEN RETURN; END IF;
  SELECT n.sales_date INTO latest FROM public.v_sales_daily_normalized n
  WHERE n.sales_date IS NOT NULL ORDER BY n.sales_date DESC LIMIT 1;
  IF p_anchor IS NOT NULL AND (latest IS NULL OR p_anchor>latest OR p_anchor<date '1900-01-01')
    OR p_sort IS NULL OR p_sort NOT IN ('value_desc','value_asc','name') OR p_export IS NULL
    OR length(coalesce(p_search,''))>120
  THEN RAISE EXCEPTION 'Invalid product options' USING ERRCODE='22023'; END IF;
  IF p_godown IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.godowns g WHERE g.id=p_godown AND (p_region IS NULL OR g.region_id=p_region))
  THEN RAISE EXCEPTION 'Unknown or conflicting selling godown' USING ERRCODE='22023'; END IF;
  RETURN QUERY
  with latest_sales as (
    select coalesce(p_anchor,latest) as report_date
  ),
  periods as (
    select
      l.report_date,
      date_trunc('month', l.report_date)::date as month_start,
      l.report_date as month_upto_date
    from latest_sales l
  ),
  product_sales as (
    select
      p.report_date,
      p.month_start,
      p.month_upto_date,
      s.product_id,
      coalesce(pr.item, 'Product ID ' || s.product_id::text) as product_name,
      count(distinct s.sku_id) as sku_count,
      sum(s.billed_amount) as sales_value,
      sum(s.qty_units) as sales_units,
      sum(s.qty_billed) as billed_units,
      sum(s.billed_amount) filter (where s.sales_date = p.report_date) as latest_day_sales_value,
      sum(s.qty_units) filter (where s.sales_date = p.report_date) as latest_day_sales_units,
      case
        when count(distinct s.sales_date) > 0
        then sum(s.billed_amount) / count(distinct s.sales_date)
        else null
      end as average_daily_sales_value
    from periods p cross join lateral public.ei_sales_product_rows(p.month_start,p.month_upto_date) s
    left join public.products pr
      on pr.id = s.product_id
    join public.product_skus k on k.id=s.sku_id
    where (p_region is null or s.region_id=p_region) and (p_godown is null or s.godown_id=p_godown)
      and (not coalesce(p_active_only,false) or k.is_active)
      and (num_nonnulls(p_category,p_subcategory,p_group_id,p_subgroup)=0 or exists (
        select 1 from public.v_ei_sales_product_hierarchy h where h.product_id=s.product_id
        and (p_category is null or h.category_id=p_category) and (p_subcategory is null or h.subcategory_id=p_subcategory)
        and (p_group_id is null or h.group_id=p_group_id) and (p_subgroup is null or h.subgroup_id=p_subgroup)))
      and s.sales_date >= p.month_start
      and s.sales_date <= p.month_upto_date
    group by
      p.report_date,
      p.month_start,
      p.month_upto_date,
      s.product_id,
      pr.item
  ),
  filtered as (
    select *
    from product_sales ps
    where
      coalesce(trim(p_search), '') = ''
      or ps.product_name ilike '%' || trim(p_search) || '%'
      or ps.product_id::text ilike '%' || trim(p_search) || '%'
  ),
  counted as (
    select count(*) as total_rows from filtered
  )
  select
    f.report_date,
    f.month_start,
    f.month_upto_date,
    f.product_id,
    f.product_name,
    f.sku_count,
    f.sales_value,
    f.sales_units,
    f.billed_units,
    f.latest_day_sales_value,
    f.latest_day_sales_units,
    f.average_daily_sales_value,
    c.total_rows
  from filtered f
  cross join counted c
  where (select public.ei_can_read_sales())
  order by CASE WHEN p_sort='value_desc' THEN f.sales_value END desc nulls last,
    CASE WHEN p_sort='value_asc' THEN f.sales_value END asc nulls last, f.product_name asc, f.product_id asc
  limit CASE WHEN NOT p_export THEN greatest(1, least(coalesce(p_limit, 25), 100)) ELSE 20001 END
  offset CASE WHEN NOT p_export THEN greatest(0, least(coalesce(p_offset, 0), 20000)) ELSE 0 END;
END
$function$;

REVOKE ALL ON FUNCTION public.ei_sales_history(date,integer,text,integer,integer,bigint,integer,boolean,text,text,integer,integer,integer,integer,integer,integer,boolean) FROM PUBLIC,anon;

GRANT EXECUTE ON FUNCTION public.ei_sales_history(date,integer,text,integer,integer,bigint,integer,boolean,text,text,integer,integer,integer,integer,integer,integer,boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.ei_sales_exceptions(date,integer,integer,text,integer,integer,integer,integer,integer,integer,text,text,boolean) FROM PUBLIC,anon;

GRANT EXECUTE ON FUNCTION public.ei_sales_exceptions(date,integer,integer,text,integer,integer,integer,integer,integer,integer,text,text,boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.ei_sales_mtd_product_page(text,integer,integer,date,integer,integer,integer,integer,integer,integer,boolean,text,boolean) FROM PUBLIC,anon;

GRANT EXECUTE ON FUNCTION public.ei_sales_mtd_product_page(text,integer,integer,date,integer,integer,integer,integer,integer,integer,boolean,text,boolean) TO authenticated;

-- Wrap the existing page contract so PostgREST's per-response row limit
-- cannot truncate a complete product export.
CREATE FUNCTION public.ei_sales_mtd_product_export(
 p_search text DEFAULT '',p_anchor date DEFAULT NULL,p_region integer DEFAULT NULL,p_godown integer DEFAULT NULL,
 p_category integer DEFAULT NULL,p_subcategory integer DEFAULT NULL,p_group_id integer DEFAULT NULL,p_subgroup integer DEFAULT NULL,
 p_active_only boolean DEFAULT false,p_sort text DEFAULT 'value_desc'
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE payload jsonb;
BEGIN
 PERFORM public.ei_sales_access();
 SELECT jsonb_build_object('total',coalesce(max(p.total_rows),0),
   'export_scope',CASE WHEN max(p.total_rows)>20000 THEN 'LIMIT_EXCEEDED' ELSE 'ALL_FILTERED' END,
   'rows',CASE WHEN max(p.total_rows)>20000 THEN '[]'::jsonb ELSE coalesce(jsonb_agg(to_jsonb(p)-'ordinality' ORDER BY p.ordinality),'[]'::jsonb) END)
 INTO payload
 FROM public.ei_sales_mtd_product_page(p_search,25,0,p_anchor,p_region,p_godown,p_category,p_subcategory,
   p_group_id,p_subgroup,p_active_only,p_sort,true) WITH ORDINALITY p;
 RETURN payload;
END $$;
REVOKE ALL ON FUNCTION public.ei_sales_mtd_product_export(text,date,integer,integer,integer,integer,integer,integer,boolean,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ei_sales_mtd_product_export(text,date,integer,integer,integer,integer,integer,integer,boolean,text) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
