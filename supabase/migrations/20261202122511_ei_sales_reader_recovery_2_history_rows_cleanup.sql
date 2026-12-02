SET LOCAL lock_timeout='5s';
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
DROP TYPE app_private.ei_sales_measure;
