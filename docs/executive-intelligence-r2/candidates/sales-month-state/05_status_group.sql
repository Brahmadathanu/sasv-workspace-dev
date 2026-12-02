-- Data Health (status group) on the month state. Production patch of the deployed definitions.
BEGIN;
SET LOCAL lock_timeout='2s';
DO $do$
DECLARE d text; n text;
BEGIN
  d := pg_get_functiondef('app_private.ei_sales_territory_fast(date,date,text,text,jsonb,text,integer,integer,boolean,boolean,text)'::regprocedure);
  n := replace(d,$q$ ), l2 AS (
$q$,$q$ ), excl AS MATERIALIZED (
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
 ), l2 AS (
$q$);
  IF n=d THEN RAISE EXCEPTION 'Sales fast reader patch 1 did not apply'; END IF;
  d := n;
  n := replace(d,$q$   SELECT pn.period,NULL,x.status,2,x.analytical_rows,x.customer_entries,NULL,NULL,x.source_ledgers,x.mapped_customers,x.purchasing_customers,
     x.sales_value,x.absolute_sales_value,x.actual_packages,x.billed_packages
   FROM l2 x JOIN pnames pn ON pn.period_bit=x.period_bit
$q$,$q$   SELECT pn.period,NULL,x.status,2,x.analytical_rows,x.customer_entries,sc.parent_rows,sc.observed_days,x.source_ledgers,x.mapped_customers,x.purchasing_customers,
     x.sales_value,x.absolute_sales_value,x.actual_packages,x.billed_packages
   FROM l2 x LEFT JOIN st_cnt sc ON sc.period_bit=x.period_bit AND sc.status=x.status JOIN pnames pn ON pn.period_bit=x.period_bit
$q$);
  IF n=d THEN RAISE EXCEPTION 'Sales fast reader patch 2 did not apply'; END IF;
  d := n;
  n := replace(d,$q$   SELECT p.period,'ALL',NULL,1,m.analytical_rows,m.customer_entries,m.parent_rows,m.observed_days,m.source_ledgers,
     m.mapped_customers,m.purchasing_customers,m.sales_value,m.absolute_sales_value,m.actual_packages,m.billed_packages
   FROM work_measures m JOIN pnames pn ON pn.period=m.period JOIN period_map p ON p.work_period=pn.period
   WHERE p_group='all' AND m.grouping_level=3
$q$,$q$   SELECT p.period,CASE WHEN p_group='all' THEN 'ALL' ELSE status_labels[m.status] END,NULL,1,m.analytical_rows,m.customer_entries,m.parent_rows,m.observed_days,m.source_ledgers,
     m.mapped_customers,m.purchasing_customers,m.sales_value,m.absolute_sales_value,m.actual_packages,m.billed_packages
   FROM work_measures m JOIN pnames pn ON pn.period=m.period JOIN period_map p ON p.work_period=pn.period
   WHERE (p_group='all' AND m.grouping_level=3) OR (p_group='status' AND m.grouping_level=2)
$q$);
  IF n=d THEN RAISE EXCEPTION 'Sales fast reader patch 3 did not apply'; END IF;
  d := n;
  EXECUTE d;
END $do$;
CREATE OR REPLACE FUNCTION app_private.ei_sales_territory(
 p_from date, p_to date, p_group text, p_period text, p_filters jsonb,
 p_sort text, p_limit integer, p_offset integer, p_export boolean, p_include_dimensions boolean, p_search text
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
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
