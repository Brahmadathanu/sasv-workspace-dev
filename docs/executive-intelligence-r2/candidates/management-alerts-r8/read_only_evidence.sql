-- Execute only in an approved SQL session. No operational writes or identity output.
BEGIN READ ONLY;

SELECT md5(pg_get_functiondef(oid)) AS alerts_md5, provolatile, prosecdef, proconfig,
       proacl, pg_get_userbyid(proowner) AS owner
FROM pg_proc WHERE oid=to_regprocedure('public.ei_management_alerts()');

SELECT version,name
FROM supabase_migrations.schema_migrations
WHERE version IN ('20261208161725','20261209120000') OR name ILIKE '%sales%hierarch%'
ORDER BY version;

SELECT h.plan_month,h.status,count(b.id) AS mappings
FROM public.batch_plan_headers h LEFT JOIN public.batch_plan_batches b ON b.header_id=h.id
WHERE h.plan_month BETWEEN date '2026-11-01' AND date '2026-12-01'
GROUP BY h.id,h.plan_month,h.status ORDER BY h.plan_month;

SELECT group_name,min(as_of_date) AS first_snapshot,max(as_of_date) AS latest_snapshot,
       count(DISTINCT as_of_date) AS observed_dates
FROM public.tally_group_outstanding_snapshot
WHERE group_name IN ('Sundry Debtors','Sundry Creditors')
GROUP BY group_name ORDER BY group_name;

SELECT region_id,max(as_of_date) AS evidence_date,count(*) AS sku_rows,
       count(*) FILTER(WHERE qty_units IS NULL) AS unknown_quantity
FROM public.v_fg_stock_latest_sku_region GROUP BY region_id ORDER BY region_id;
ROLLBACK;

-- Run the following separately as an existing authenticated, authorized executive actor.
-- Run independently as each restricted actor in an isolated fixture.
BEGIN READ ONLY;
WITH samples AS MATERIALIZED (
 SELECT n,clock_timestamp() started,
        CASE WHEN n>0 THEN public.ei_management_alerts() END payload,
        clock_timestamp() stopped
 FROM generate_series(1,3) AS s(n)
)
SELECT n,round(extract(epoch FROM stopped-started)*1000,2) AS ms,
       octet_length(payload::text) AS bytes,jsonb_array_length(payload->'rows') AS rows
FROM samples;

SELECT public.ei_sales_comparison() AS comparison,
       public.ei_sales_exceptions(p_limit=>1,p_eligibility=>'CURRENT_ELIGIBLE',
          p_activity=>'NO_RECORDED_SALES_COVERAGE_UNCERTIFIED')-'rows' AS observed_no_sales,
       public.ei_sales_refresh_status()-'refresh_job' AS refresh;

SELECT report_date,sku_count,zero_stock_sku_count,below_1_month_cover_count,above_6_month_cover_count
FROM public.v_mis_finished_goods_tab_summary;
ROLLBACK;
