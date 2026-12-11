-- Install together in a single transaction. The existing dispatcher republishes
-- expired slices under current permissions.
DO $guard$
BEGIN
 IF md5(pg_get_functiondef(to_regprocedure('public.ei_management_alerts()')))
      IS DISTINCT FROM '1453ff7284300b61dc8cf93273308bdb'
    OR md5(pg_get_functiondef(to_regprocedure('app_private.ei_alerts_compute(text)')))
      IS DISTINCT FROM 'f9495275affb74eb25946227299592cd'
    OR md5(pg_get_functiondef(to_regprocedure('app_private.ei_alerts_manifest()')))
      IS DISTINCT FROM 'be339b3994dac3c1afc737bdb7e237db' THEN
   RAISE EXCEPTION 'Management Alerts closure preimage differs from the reviewed definitions';
 END IF;
END
$guard$;

-- Serialize with the existing reporting dispatcher during contract cutover.
DO $reporting_lock$
BEGIN
 IF NOT pg_try_advisory_xact_lock(hashtextextended('ei_alerts_dispatch',0)) THEN
   RAISE EXCEPTION 'Management Alerts dispatcher is busy; retry the migration transaction';
 END IF;
END
$reporting_lock$;

-- Only static metadata. Visibility comes from the installed rule manifest.
CREATE FUNCTION app_private.ei_alerts_static_metadata()
RETURNS TABLE(rule_key text,area text,kind text,label text,rank integer,singular text,plural text,
  summary text,scope jsonb,condition text,presentation_mode text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO pg_catalog
AS $static$
 SELECT m.*,v.summary,
   jsonb_strip_nulls(jsonb_build_object('period',v.period,'entity_scope',v.grain,
     'assessment_basis',v.basis,
     'godown_codes',CASE WHEN v.grain='SKU_GODOWN' THEN jsonb_build_array('HO_IK','KKD','HO_OK') END)),
   v.condition,v.presentation_mode
 FROM app_private.ei_alerts_manifest() m
 JOIN (VALUES
   ('production.overdue_wip', NULL, 'VISIBLE_LENS_POPULATION', 'CANONICAL_WIP_DUE_DATE', NULL, 'AFFECTED_POPULATION', 'WIP batches with a known due date before the assessment date.'),
   ('sales.net_returns', NULL, 'VISIBLE_LENS_POPULATION', 'RECORDED_NET_PACKAGE_COUNTS', NULL, 'AFFECTED_POPULATION', 'SKUs with negative net recorded billed package movement.'),
   ('production.evidence_gaps', NULL, 'VISIBLE_LENS_POPULATION', 'OBSERVED_PRODUCTION_RECORDS', NULL, 'INTEGRITY_COUNT', 'Receipt groups and SKU event rows flagged by Production Exceptions.'),
   ('fg.missing_log', NULL, 'VISIBLE_LENS_POPULATION', 'OBSERVED_FG_TRANSFER_GROUPS', NULL, 'INTEGRITY_COUNT', 'Observed transfer groups flagged as missing a production log.'),
   ('fg.transfer_breakdown_mismatch', NULL, 'VISIBLE_LENS_POPULATION', 'COMPARABLE_FG_TRANSFER_GROUPS', NULL, 'INTEGRITY_COUNT', 'Comparable transfer groups whose production and Tally pack breakdowns differ.'),
   ('inventory.valuation_gap', NULL, 'VISIBLE_LENS_POPULATION', 'CURRENT_INVENTORY_REPORT', NULL, 'INTEGRITY_COUNT', 'Inventory items with a missing quantity or a missing or invalid applicable rate.'),
   ('inventory.unclassified', NULL, 'VISIBLE_LENS_POPULATION', 'CURRENT_INVENTORY_REPORT', NULL, 'INTEGRITY_COUNT', 'Inventory items outside the canonical material classifications.'),
   ('inventory.duplicate_identity', NULL, 'VISIBLE_LENS_POPULATION', 'CURRENT_INVENTORY_REPORT', NULL, 'INTEGRITY_COUNT', 'Extra report rows sharing an inventory identity.'),
   ('inventory.missing_identity', NULL, 'VISIBLE_LENS_POPULATION', 'CURRENT_INVENTORY_REPORT', NULL, 'INTEGRITY_COUNT', 'Inventory report rows without an inventory identity.'),
   ('finance.debtor_kyc_incomplete', NULL, 'VISIBLE_LENS_POPULATION', 'LATEST_FINANCE_OUTSTANDING_SNAPSHOT', NULL, 'EXPOSURE', 'Distinct outstanding debtor identities or normalized ledger names without active KYC.'),
   ('sales.missing_measures', NULL, 'VISIBLE_LENS_POPULATION', 'RECORDED_SALES_MEASURES', NULL, 'INTEGRITY_COUNT', 'SKUs whose canonical Sales exception state is Missing Measures.'),
   ('sales.attribution_gaps', NULL, 'VISIBLE_LENS_POPULATION', 'SALES_CURRENT_CLASSIFICATION_COVERAGE', NULL, 'INTEGRITY_COUNT', 'Unresolved attribution status partitions where classified absolute sales coverage is below 100%.'),
   ('sales.overall_decline.mtd', 'MTD', 'OVERALL', 'MATCHED_ELAPSED_PRIOR_YEAR_NET_BILLED_INR', 'ADVERSE', 'OVERALL_FINANCIAL_COMPARISON', 'Net billed sales value against the equivalent elapsed period last year.'),
   ('sales.regional_decline.mtd', 'MTD', 'REGION', 'MATCHED_ELAPSED_PRIOR_YEAR_NET_BILLED_INR', 'ADVERSE', 'AFFECTED_POPULATION', 'Net billed sales value against the equivalent elapsed period last year.'),
   ('sales.selling_godown_decline.mtd', 'MTD', 'SELLING_GODOWN', 'MATCHED_ELAPSED_PRIOR_YEAR_NET_BILLED_INR', 'ADVERSE', 'AFFECTED_POPULATION', 'Net billed sales value against the equivalent elapsed period last year.'),
   ('sales.product_group_decline.mtd', 'MTD', 'PRODUCT_GROUP', 'MATCHED_ELAPSED_PRIOR_YEAR_NET_BILLED_INR', 'ADVERSE', 'AFFECTED_POPULATION', 'Net billed sales value against the equivalent elapsed period last year.'),
   ('sales.product_decline.mtd', 'MTD', 'PRODUCT', 'MATCHED_ELAPSED_PRIOR_YEAR_NET_BILLED_INR', 'ADVERSE', 'AFFECTED_POPULATION', 'Net billed sales value against the equivalent elapsed period last year.'),
   ('sales.product_growth.mtd', 'MTD', 'PRODUCT', 'MATCHED_ELAPSED_PRIOR_YEAR_NET_BILLED_INR', 'OPPORTUNITY', 'AFFECTED_POPULATION', 'Net billed sales value against the equivalent elapsed period last year.'),
   ('sales.overall_decline.fytd', 'FYTD', 'OVERALL', 'MATCHED_ELAPSED_PRIOR_YEAR_NET_BILLED_INR', 'ADVERSE', 'OVERALL_FINANCIAL_COMPARISON', 'Net billed sales value against the equivalent elapsed period last year.'),
   ('sales.regional_decline.fytd', 'FYTD', 'REGION', 'MATCHED_ELAPSED_PRIOR_YEAR_NET_BILLED_INR', 'ADVERSE', 'AFFECTED_POPULATION', 'Net billed sales value against the equivalent elapsed period last year.'),
   ('sales.selling_godown_decline.fytd', 'FYTD', 'SELLING_GODOWN', 'MATCHED_ELAPSED_PRIOR_YEAR_NET_BILLED_INR', 'ADVERSE', 'AFFECTED_POPULATION', 'Net billed sales value against the equivalent elapsed period last year.'),
   ('sales.product_group_decline.fytd', 'FYTD', 'PRODUCT_GROUP', 'MATCHED_ELAPSED_PRIOR_YEAR_NET_BILLED_INR', 'ADVERSE', 'AFFECTED_POPULATION', 'Net billed sales value against the equivalent elapsed period last year.'),
   ('sales.product_decline.fytd', 'FYTD', 'PRODUCT', 'MATCHED_ELAPSED_PRIOR_YEAR_NET_BILLED_INR', 'ADVERSE', 'AFFECTED_POPULATION', 'Net billed sales value against the equivalent elapsed period last year.'),
   ('sales.product_growth.fytd', 'FYTD', 'PRODUCT', 'MATCHED_ELAPSED_PRIOR_YEAR_NET_BILLED_INR', 'OPPORTUNITY', 'AFFECTED_POPULATION', 'Net billed sales value against the equivalent elapsed period last year.'),
   ('sales.comparison_input_gaps', 'MTD', 'ASSESSMENT_DAY', 'SALES_DATA_HEALTH_MTD_AND_PRIOR_YEAR', NULL, 'INTEGRITY_COUNT', 'Matched MTD days with incomplete or unreconciled Sales mapping, source observations or load status.'),
   ('sales.projection_reconciliation', NULL, 'PROJECTION_COMPARISON', 'SALES_DATA_HEALTH_DAILY_VERSUS_MONTHLY', NULL, 'INTEGRITY_COUNT', 'Amount reconciliation after the monthly projection has run against the latest observed daily load.'),
   ('finance.aged_90', NULL, 'SUNDRY_DEBTORS', 'LATEST_SNAPSHOT_BILL_DATE', NULL, 'EXPOSURE', 'Signed receivable exposure measured from recorded bill dates.'),
   ('finance.aged_180', NULL, 'SUNDRY_DEBTORS', 'LATEST_SNAPSHOT_BILL_DATE', NULL, 'EXPOSURE', 'Signed receivable exposure measured from recorded bill dates.'),
   ('finance.significant_aged_debtors', NULL, 'IDENTIFIED_SUNDRY_DEBTORS', 'LATEST_SNAPSHOT_BILL_DATE', NULL, 'EXPOSURE', 'Identified debtors with at least INR 50,000 net receivable exposure aged above 90 days by bill date.'),
   ('fg.zero_demand_stock', NULL, 'SKU_GODOWN', 'GODOWN_STOCK_PACKS_DIVIDED_BY_MONTHLY_FORECAST_PACKS', NULL, 'AFFECTED_POPULATION', 'Positive forecast and explicit zero stock for a listed selling SKU and godown.'),
   ('fg.low_demand_cover', NULL, 'SKU_GODOWN', 'GODOWN_STOCK_PACKS_DIVIDED_BY_MONTHLY_FORECAST_PACKS', NULL, 'AFFECTED_POPULATION', 'Explicit positive stock below one month of positive forecast at the selling godown.'),
   ('fg.excess_demand_cover', NULL, 'SKU_GODOWN', 'GODOWN_STOCK_PACKS_DIVIDED_BY_MONTHLY_FORECAST_PACKS', NULL, 'AFFECTED_POPULATION', 'Explicit stock above six months of positive forecast at the selling godown.'),
   ('fg.unobserved_demand_stock', NULL, 'SKU_GODOWN', 'GODOWN_STOCK_PACKS_DIVIDED_BY_MONTHLY_FORECAST_PACKS', NULL, 'INTEGRITY_COUNT', 'Positive forecast positions without one valid explicit stock observation at that godown.')
 ) v(rule_key,period,grain,basis,condition,presentation_mode,summary) USING (rule_key);
$static$;
REVOKE ALL ON FUNCTION app_private.ei_alerts_static_metadata() FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION app_private.ei_alerts_static_metadata() TO authenticated;

CREATE OR REPLACE FUNCTION app_private.ei_alerts_compute(p_area text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
 SET "TimeZone" TO 'Asia/Kolkata'
AS $function$
DECLARE
 result jsonb;
 allow_materials boolean := (p_area IS NULL OR p_area='MATERIALS') AND app_private.ei_has_capability('role:ei-lens-materials');
 allow_production boolean := (p_area IS NULL OR p_area='PRODUCTION') AND app_private.ei_has_capability('role:ei-lens-production');
 allow_fg boolean := (p_area IS NULL OR p_area='FINISHED_GOODS') AND app_private.ei_has_capability('role:ei-lens-finished-goods');
 allow_finance boolean := (p_area IS NULL OR p_area='FINANCE') AND app_private.ei_has_capability('role:ei-lens-finance');
 allow_sales boolean := (p_area IS NULL OR p_area='SALES') AND app_private.ei_has_capability('role:ei-lens-sales');
 prod jsonb;
 sales_review jsonb;
 sales_attribution jsonb;
 sales_anchor date;
 sales_month date;
 sales_prior_month date;
 sales_prior_end date;
 sales_fy_start date;
 sales_day_health jsonb;
 sales_elapsed_observed boolean := false;
 sales_refresh jsonb;
 projection_ready boolean := false;
 projection_expected_refresh timestamptz;
 forecast_month date := (date_trunc('month',current_date) +
   CASE WHEN extract(day FROM current_date)>=25 THEN interval '1 month' ELSE interval '0' END)::date;
BEGIN
 IF NOT app_private.ei_has_capability('role:ei-lens-alerts') THEN RAISE EXCEPTION 'Executive access denied' USING ERRCODE='42501'; END IF;
 IF allow_production THEN
   prod := public.ei_production_performance('exceptions',p_limit=>1);
 END IF;
 IF allow_sales THEN
   sales_review := public.ei_sales_exceptions(p_limit=>1,p_activity=>NULL);
   IF sales_review->>'anchor' IS NOT NULL THEN
     SELECT period INTO sales_attribution
     FROM jsonb_array_elements(public.ei_sales_territory(
       p_to=>(sales_review->>'anchor')::date,p_group=>'status',p_limit=>1)->'periods') period
     WHERE period->>'key'='CURRENT';
     sales_anchor := (sales_review->>'anchor')::date;
     sales_month := date_trunc('month',sales_anchor)::date;
     sales_prior_month := (sales_month-interval '1 year')::date;
     sales_prior_end := least(sales_prior_month+(sales_anchor-sales_month),
       (sales_prior_month+interval '1 month')::date-1);
     sales_fy_start := make_date(extract(year FROM sales_anchor)::integer
       - CASE WHEN extract(month FROM sales_anchor)<4 THEN 1 ELSE 0 END,4,1);
     SELECT jsonb_agg(day),coalesce(bool_and(coalesce((day->>'raw_rows')::bigint,0)>0
       AND day->>'latest_job_status' IS NOT DISTINCT FROM 'done'),false)
     INTO sales_day_health,sales_elapsed_observed
     FROM (VALUES (sales_anchor),(sales_prior_end)) v(anchor)
     CROSS JOIN LATERAL jsonb_array_elements(nullif(public.ei_sales_coverage(v.anchor)->'days','null'::jsonb)) day;
     sales_refresh := public.ei_sales_refresh_status();
     IF sales_refresh->>'daily_source_max_inserted_at' IS NOT NULL THEN
       projection_expected_refresh := date_trunc('day',(sales_refresh->>'daily_source_max_inserted_at')::timestamptz)
         + interval '3 hours 15 minutes';
       IF projection_expected_refresh <= (sales_refresh->>'daily_source_max_inserted_at')::timestamptz THEN
         projection_expected_refresh := projection_expected_refresh + interval '1 day';
       END IF;
       projection_ready := coalesce(sales_refresh->>'refresh_job_status'='succeeded'
         AND (sales_refresh#>>'{refresh_job,last_started_at}')::timestamptz >=
             (sales_refresh->>'daily_source_max_inserted_at')::timestamptz,false);
     END IF;
   END IF;
 END IF;
 WITH allowed AS MATERIALIZED (
 SELECT allow_materials AS materials,allow_production AS production,allow_fg AS finished_goods,
        allow_finance AS finance,allow_finance AND app_private.ei_has_capability('role:ei-debtor-kyc') AS kyc
 ), inventory AS (
 SELECT CASE WHEN count(*)=1 THEN max(report_date) END AS report_date,CASE WHEN count(*)=1 THEN max(valuation_gap_item_count) END AS valuation_gap_item_count,CASE WHEN count(*)=1 THEN max(unclassified_item_count) END AS unclassified_item_count,CASE WHEN count(*)=1 THEN max(duplicate_item_row_count) END AS duplicate_item_row_count,CASE WHEN count(*)=1 THEN max(missing_item_id_count) END AS missing_item_id_count FROM public.v_mis_inventory_tab_summary WHERE (SELECT materials FROM allowed)
 ), pipeline AS (
 SELECT CASE WHEN count(*)=1 THEN max(overdue_work_in_process_batch_count) END AS overdue_work_in_process_batch_count FROM public.v_mis_batch_pipeline WHERE (SELECT production FROM allowed)
 ), fg AS (
 SELECT count(*) AS observed_groups,count(*) FILTER(WHERE recon_status='MISSING_LOG') AS missing_log_groups,
   count(*) FILTER(WHERE exists_in_log AND exists_in_tally AND is_exact_breakdown_match IS NOT NULL) AS comparable_groups,
   count(*) FILTER(WHERE exists_in_log AND exists_in_tally AND is_exact_breakdown_match IS FALSE) AS different_breakdown_groups,
   max(transfer_date) AS evidence_date,
   max(transfer_date) FILTER(WHERE exists_in_log AND exists_in_tally AND is_exact_breakdown_match IS NOT NULL) AS comparable_evidence_date
 FROM public.v_fg_transfer_reconciliation WHERE transfer_date>=date_trunc('month',current_date)::date AND transfer_date<=current_date AND (SELECT finished_goods FROM allowed)
 ), debtor_kyc AS (
 SELECT max(report_date) AS evidence_date,
   count(DISTINCT coalesce('debtor:'||debtor_id,'ledger:'||nullif(lower(btrim(party_name)),'')))
     FILTER (WHERE group_name='Sundry Debtors' AND kyc_status<>'ACTIVE') AS findings,
   coalesce(sum(outstanding_amount_tally_value) FILTER (WHERE group_name='Sundry Debtors' AND kyc_status<>'ACTIVE'),0)
     * CASE WHEN sum(outstanding_amount_tally_value) FILTER (WHERE group_name='Sundry Debtors')<0 THEN -1 ELSE 1 END AS exposure_amount
 FROM public.v_mis_finance_outstanding_detail WHERE (SELECT finance FROM allowed)
 ), attribution AS (
 SELECT (sales_attribution#>>'{coverage_pct,absolute_sales_classified}')::numeric AS classified_pct,
        (sales_attribution#>>'{scope,absolute_sales_value}')::numeric AS absolute_sales,
        (sales_attribution#>>'{attribution,classified_absolute}')::numeric AS classified_amount,
        (sales_attribution#>>'{residual,absolute_sales_value}')::numeric AS residual,
        (SELECT count(*) FROM jsonb_object_keys(coalesce(sales_attribution->'scope_statuses','{}')) s(status)
         WHERE status <> 'CLASSIFIED') AS unresolved_partitions


 ), sales_windows AS MATERIALIZED (
 SELECT w.* FROM (VALUES
   (false,false,sales_month,sales_anchor),(true,false,sales_prior_month,sales_prior_end),
   (false,true,sales_fy_start,sales_month-1),
   (true,true,(sales_fy_start-interval '1 year')::date,sales_prior_month-1)
 ) w(is_prior,is_closed,from_date,to_date)
 WHERE sales_anchor IS NOT NULL AND w.from_date<=w.to_date
 ), sales_health_windows AS MATERIALIZED (
 SELECT * FROM sales_windows WHERE is_closed AND sales_elapsed_observed
 ), sales_health AS MATERIALIZED (
 SELECT false AS is_closed,(d->>'transaction_date')::date AS business_date,
   (d->>'raw_rows')::bigint AS raw_rows,d->>'latest_job_status' AS load_status
 FROM jsonb_array_elements(sales_day_health) d
 UNION ALL
 SELECT w.is_closed, (d->>'transaction_date')::date AS business_date,
   (d->>'raw_rows')::bigint AS raw_rows, d->>'latest_job_status' AS load_status
 FROM sales_health_windows w
 CROSS JOIN LATERAL generate_series(date_trunc('month',w.from_date)::timestamp,
   date_trunc('month',w.to_date)::timestamp,interval '1 month') m(month_start)
 CROSS JOIN LATERAL jsonb_array_elements(nullif(public.ei_sales_coverage(
   least(w.to_date,(m.month_start+interval '1 month -1 day')::date))->'days','null'::jsonb)) d
 ), sales_window_gate AS MATERIALIZED (
 SELECT w.*,NOT w.is_closed OR (
   count(h.business_date)=w.to_date-w.from_date+1
   AND count(DISTINCT h.business_date)=w.to_date-w.from_date+1
   AND bool_and(coalesce(h.raw_rows,0)>0 AND h.load_status IS NOT DISTINCT FROM 'done')
 ) AS inspect_projection
 FROM sales_windows w LEFT JOIN sales_health h ON h.is_closed=w.is_closed
   AND h.business_date BETWEEN w.from_date AND w.to_date
 GROUP BY w.is_prior,w.is_closed,w.from_date,w.to_date
 ), sales_projection AS MATERIALIZED (
 SELECT w.is_prior,w.is_closed,x.sales_date,x.raw_row_id,x.region_id,x.godown_id,x.product_id,x.billed_amount
 FROM sales_window_gate w CROSS JOIN LATERAL public.ei_sales_product_rows(
   CASE WHEN w.inspect_projection THEN w.from_date END,
   CASE WHEN w.inspect_projection THEN w.to_date END) x
 WHERE w.inspect_projection
 ), sales_scoped_raw AS MATERIALIZED (
 SELECT t.id,t.voucher_date,
   (s.scope IS NULL OR s.scope IN ('UNCLASSIFIED','SASV_HISTORICAL_PACK','SASV_SAMPLE')) AS in_scope
 FROM sales_window_gate w JOIN public.tally_sales_vreg_snapshot t ON t.voucher_date BETWEEN w.from_date AND w.to_date
 LEFT JOIN LATERAL (
   SELECT e.scope FROM public.sales_item_scope e
   WHERE e.alias_key=public.normalize_key(t.tally_item_name) AND e.effective_from<=t.voucher_date
   ORDER BY e.effective_from DESC,e.id DESC LIMIT 1
 ) s ON true
 WHERE w.inspect_projection
 ), sales_identity AS (
 SELECT sales_date,raw_row_id,count(*) AS copies,count(billed_amount) AS billed_rows
 FROM sales_projection GROUP BY sales_date,raw_row_id
 ), sales_source_days AS (
 SELECT t.voucher_date,count(*) AS raw_rows,count(*) FILTER(WHERE NOT t.in_scope) AS excluded,
   count(*) FILTER(WHERE t.in_scope) AS included,
   count(*) FILTER(WHERE t.in_scope AND x.raw_row_id IS NULL) AS unresolved,
   count(*) FILTER(WHERE t.in_scope AND x.raw_row_id IS NOT NULL AND x.billed_rows<>x.copies) AS missing_amount,
   count(*) FILTER(WHERE t.in_scope AND x.raw_row_id IS NOT NULL) AS matched
 FROM sales_scoped_raw t LEFT JOIN sales_identity x ON x.sales_date=t.voucher_date AND x.raw_row_id=t.id
 GROUP BY t.voucher_date
 ), sales_projected_days AS (
 SELECT sales_date,sum(copies) AS mapped_rows,count(*) AS distinct_source_rows
 FROM sales_identity GROUP BY sales_date
 ), sales_day_checks AS MATERIALIZED (
 SELECT w.is_closed,w.inspect_projection,d.business_date,h.business_date IS NOT NULL AS has_health,
   coalesce(r.excluded,0) AS excluded,coalesce(r.unresolved,0) AS unresolved,
   coalesce(r.missing_amount,0) AS missing_amount,
   h.business_date IS NOT NULL AND coalesce(h.raw_rows,0)=0 AND h.load_status IS NOT DISTINCT FROM 'done' AS uncertified_zero,
   h.business_date IS NOT NULL AND h.load_status IS DISTINCT FROM 'done' AS incomplete_load,
   h.business_date IS NOT NULL AND (
     (coalesce(h.raw_rows,0)=0 AND h.load_status IS DISTINCT FROM 'done')
     OR (h.raw_rows>0 AND w.inspect_projection AND r.raw_rows IS DISTINCT FROM h.raw_rows)
   ) AS missing_raw,
   w.inspect_projection AND (p.mapped_rows IS DISTINCT FROM p.distinct_source_rows
     OR coalesce(r.matched,0)<>coalesce(p.mapped_rows,0)) AS inconsistent_projection,
   h.business_date IS NOT NULL AND coalesce(h.raw_rows,0)=0 AS unobserved
 FROM sales_window_gate w
 CROSS JOIN LATERAL generate_series(w.from_date::timestamp,w.to_date::timestamp,interval '1 day') g(day)
 CROSS JOIN LATERAL (SELECT g.day::date AS business_date) d
 LEFT JOIN sales_health h ON h.is_closed=w.is_closed AND h.business_date=d.business_date
 LEFT JOIN sales_source_days r ON r.voucher_date=d.business_date
 LEFT JOIN sales_projected_days p ON p.sales_date=d.business_date
 ), sales_day_results AS MATERIALIZED (
 SELECT *, NOT has_health OR uncertified_zero OR incomplete_load
   OR missing_raw OR inconsistent_projection OR unresolved>0 OR missing_amount>0 AS gap
 FROM sales_day_checks
 ), sales_evidence AS (
 SELECT is_closed,count(*) FILTER(WHERE has_health) AS days,count(*) FILTER(WHERE gap AND has_health) AS gaps,
   coalesce(sum(excluded),0) AS scope_exclusions,count(*) FILTER(WHERE unobserved) AS unobserved_days,
   bool_and(inspect_projection AND NOT gap) AND count(*)=count(DISTINCT business_date) AS ready,
   count(*) FILTER(WHERE NOT has_health) AS missing_health,
   jsonb_strip_nulls(jsonb_build_object(
     'missing_raw_observation_days',nullif(count(*) FILTER(WHERE missing_raw),0),
     'uncertified_zero_activity_days',nullif(count(*) FILTER(WHERE uncertified_zero),0),
     'incomplete_load_days',nullif(count(*) FILTER(WHERE incomplete_load),0),
     'unresolved_in_scope_rows',nullif(sum(unresolved),0),
     'missing_billed_amount_rows',nullif(sum(missing_amount),0),
     'inconsistent_projection_days',nullif(count(*) FILTER(WHERE inconsistent_projection),0),
     'affected_date_count',nullif(count(DISTINCT business_date) FILTER(WHERE gap),0),
     'affected_dates',(SELECT jsonb_agg(sample.business_date ORDER BY sample.business_date)
       FROM (SELECT DISTINCT d.business_date FROM sales_day_results d
         WHERE d.is_closed=e.is_closed AND d.gap ORDER BY d.business_date LIMIT 5) sample),
     'approved_scope_exclusion_rows',CASE WHEN bool_and(inspect_projection) THEN sum(excluded) END
   )) AS detail
 FROM sales_day_results e GROUP BY is_closed
 ), sales_comparison_evidence AS (
 SELECT m.* FROM (VALUES (false)) k(is_closed) LEFT JOIN sales_evidence m USING (is_closed)
 ), sales_periods AS MATERIALIZED (
 SELECT w.period,w.is_prior,w.from_date,w.to_date,
   coalesce(m.ready,false) AND (w.period='MTD' OR sales_fy_start=sales_month OR coalesce(h.ready,false)) AS ready,
   CASE w.period WHEN 'MTD' THEN 'DAILY_MAPPING_OR_OBSERVATION_GAP'
     ELSE 'CLOSED_MONTH_IMPORT_NOT_CERTIFIED' END AS coverage_reason,
   jsonb_strip_nulls(jsonb_build_object(
     'reason_codes',to_jsonb(array_remove(ARRAY[
       CASE WHEN m.days IS NULL OR m.missing_health>0 OR (w.period='FYTD' AND m.ready AND h.missing_health>0)
         THEN 'FULL_PERIOD_COMPARISON_INPUT_UNAVAILABLE' END,
       CASE WHEN w.period='FYTD' AND sales_fy_start<sales_month AND h.ready IS DISTINCT FROM true
         THEN 'CLOSED_MONTH_CERTIFICATION_UNAVAILABLE' END,
       CASE WHEN m.detail?'missing_raw_observation_days' OR (w.period='FYTD' AND h.detail?'missing_raw_observation_days')
         THEN 'MISSING_RAW_OBSERVATIONS' END,
       CASE WHEN m.detail?'uncertified_zero_activity_days' OR (w.period='FYTD' AND h.detail?'uncertified_zero_activity_days')
         THEN 'UNCERTIFIED_ZERO_ACTIVITY' END,
       CASE WHEN m.detail?'incomplete_load_days' OR (w.period='FYTD' AND h.detail?'incomplete_load_days')
         THEN 'LATEST_REQUIRED_LOAD_NOT_COMPLETED' END,
       CASE WHEN m.detail?'unresolved_in_scope_rows' OR (w.period='FYTD' AND h.detail?'unresolved_in_scope_rows')
         THEN 'UNRESOLVED_IN_SCOPE_IDENTITY' END,
       CASE WHEN m.detail?'missing_billed_amount_rows' OR (w.period='FYTD' AND h.detail?'missing_billed_amount_rows')
         THEN 'MISSING_BILLED_AMOUNT' END,
       CASE WHEN m.detail?'inconsistent_projection_days' OR (w.period='FYTD' AND h.detail?'inconsistent_projection_days')
         THEN 'INCONSISTENT_PROJECTION_IDENTITY' END
     ]::text[],NULL)),
     'elapsed_month',m.detail,
     'closed_months',CASE WHEN w.period='FYTD' AND h.days>0 THEN h.detail END,
     'explanation',CASE WHEN w.period='FYTD' AND sales_fy_start<sales_month AND h.ready IS DISTINCT FROM true
       THEN 'Both financial-year windows require complete, reconciled Sales evidence for all closed months and elapsed dates.'
       WHEN m.detail?'uncertified_zero_activity_days' THEN 'A completed load returned no Sales observations. Zero eligible Sales has not been verified.'
       WHEN m.detail?'incomplete_load_days' THEN 'A required Sales load has yet to complete successfully.'
       WHEN m.detail?'missing_billed_amount_rows' THEN 'Some in-scope observations lack a billed amount.'
       WHEN m.detail?'unresolved_in_scope_rows' THEN 'Some in-scope observations could not be matched to the canonical Sales projection.'
       WHEN m.detail?'inconsistent_projection_days' THEN 'The Sales projection contains duplicate or inconsistent source identities.'
       WHEN m.detail?'missing_raw_observation_days' THEN 'Required raw Sales observations are missing or disagree with Data Health.'
       ELSE 'Required matched-period Sales evidence is unavailable.' END
   )) AS evidence_detail
 FROM (VALUES
   ('MTD',false,sales_month,sales_anchor),('MTD',true,sales_prior_month,sales_prior_end),
   ('FYTD',false,sales_fy_start,sales_anchor),('FYTD',true,(sales_fy_start-interval '1 year')::date,sales_prior_end)
 ) w(period,is_prior,from_date,to_date)
 LEFT JOIN sales_evidence m ON NOT m.is_closed
 LEFT JOIN sales_evidence h ON h.is_closed
 WHERE sales_review IS NOT NULL
 ), sales_values AS MATERIALIZED (
 SELECT w.period,w.is_prior,x.region_id,x.godown_id,x.product_id,h.group_id,x.billed_amount
 FROM sales_periods w JOIN sales_projection x ON x.is_prior=w.is_prior AND x.sales_date BETWEEN w.from_date AND w.to_date
 LEFT JOIN public.v_ei_sales_product_hierarchy h ON h.product_id=x.product_id
 WHERE w.ready
 ), sales_grouped AS (
 SELECT period,CASE WHEN grouping(region_id)=0 THEN 'REGION' WHEN grouping(godown_id)=0 THEN 'SELLING_GODOWN'
   WHEN grouping(group_id)=0 THEN 'PRODUCT_GROUP' WHEN grouping(product_id)=0 THEN 'PRODUCT' ELSE 'OVERALL' END AS grain,
   coalesce(region_id::bigint,godown_id::bigint,group_id::bigint,product_id) AS entity_id,
   CASE WHEN count(*) FILTER(WHERE NOT is_prior AND billed_amount IS NULL)=0
      THEN sum(billed_amount) FILTER(WHERE NOT is_prior) END AS current_value,
   CASE WHEN count(*) FILTER(WHERE is_prior AND billed_amount IS NULL)=0
      THEN sum(billed_amount) FILTER(WHERE is_prior) END AS previous_value
 FROM sales_values
 GROUP BY period,GROUPING SETS ((),(region_id),(godown_id),(group_id),(product_id))
 ), sales_rules(grain,rule,rule_label,direction,percentage,floor,presentation_rank) AS (VALUES
   ('OVERALL','overall_decline','Overall sales decline',-1,10,100000,201),
   ('REGION','regional_decline','Regional sales decline',-1,10,50000,202),
   ('SELLING_GODOWN','selling_godown_decline','Selling-godown sales decline',-1,15,25000,203),
   ('PRODUCT_GROUP','product_group_decline','Product-group sales decline',-1,15,25000,204),
   ('PRODUCT','product_decline','Product sales decline',-1,20,10000,205),
   ('PRODUCT','product_growth','Product sales growth opportunity',1,20,10000,206)
 ), sales_comparison AS (
 SELECT w.period,w.from_date,w.to_date,p.from_date prior_from,p.to_date prior_to,w.ready,w.coverage_reason,w.evidence_detail,r.*,
        m.qualified,m.findings,
        m.current_value,m.previous_value,m.impact,
        coalesce((SELECT jsonb_agg(to_jsonb(t) || jsonb_strip_nulls(jsonb_build_object(
            'entity_type',r.grain,'entity_name', coalesce(region.name,godown.name,product.item,
              CASE WHEN category.category_name IS NOT NULL AND subcategory.subcategory_name IS NOT NULL
                THEN concat_ws(' / ',category.category_name,subcategory.subcategory_name,product_group.group_name) END),
            'classification_path',CASE WHEN category.category_name IS NOT NULL AND subcategory.subcategory_name IS NOT NULL
                AND product_group.group_name IS NOT NULL
              THEN jsonb_build_array(category.category_name,subcategory.subcategory_name,product_group.group_name) END
          )) ORDER BY abs(t.absolute_change) DESC,t.entity_id)
          FROM (
            SELECT g.entity_id,g.current_value,g.previous_value,g.current_value-g.previous_value AS absolute_change,
                   round(100*(g.current_value-g.previous_value)/nullif(g.previous_value,0),4) AS percentage_change
            FROM sales_grouped g WHERE g.period=w.period AND g.grain=r.grain AND g.entity_id IS NOT NULL
              AND g.previous_value>0 AND r.direction*(g.current_value-g.previous_value)>=r.floor
              AND 100*r.direction*(g.current_value-g.previous_value)>=r.percentage*g.previous_value
            ORDER BY abs(g.current_value-g.previous_value) DESC,g.entity_id LIMIT 5
          ) t
          LEFT JOIN public.regions region ON r.grain='REGION' AND region.id=t.entity_id
          LEFT JOIN public.godowns godown ON r.grain='SELLING_GODOWN' AND godown.id=t.entity_id
          LEFT JOIN public.products product ON r.grain='PRODUCT' AND product.id=t.entity_id
          LEFT JOIN public.product_groups product_group ON r.grain='PRODUCT_GROUP' AND product_group.id=t.entity_id
          LEFT JOIN public.sub_categories subcategory ON subcategory.id=product_group.sub_category_id
          LEFT JOIN public.categories category ON category.id=subcategory.category_id
        ),'[]'::jsonb) AS affected_entities
 FROM sales_periods w JOIN sales_periods p ON p.period=w.period AND p.is_prior
 CROSS JOIN sales_rules r
 CROSS JOIN LATERAL (
   SELECT count(*) AS qualified,
     count(*) FILTER (WHERE r.direction*(g.current_value-g.previous_value)>=r.floor
       AND 100*r.direction*(g.current_value-g.previous_value)>=r.percentage*g.previous_value) AS findings,
     max(g.current_value) FILTER(WHERE r.grain='OVERALL') AS current_value,
     max(g.previous_value) FILTER(WHERE r.grain='OVERALL') AS previous_value,
     sum(g.current_value-g.previous_value) FILTER (WHERE r.direction*(g.current_value-g.previous_value)>=r.floor
       AND 100*r.direction*(g.current_value-g.previous_value)>=r.percentage*g.previous_value) AS impact
   FROM sales_grouped g
   WHERE g.period=w.period AND g.grain=r.grain AND (r.grain='OVERALL' OR g.entity_id IS NOT NULL)
     AND g.previous_value>0 AND g.current_value IS NOT NULL
 ) m
 WHERE NOT w.is_prior

 ), ageing_bills AS MATERIALIZED (
 SELECT (b.bill).debtor_id AS debtor_id,nullif(btrim((b.bill).party_name),'') AS ledger_name,
   b.age,b.company_polarity*(b.bill).outstanding_amount_tally_value AS amount
 FROM (SELECT evidence_date FROM debtor_kyc WHERE evidence_date IS NOT NULL AND (SELECT finance FROM allowed)) s
 CROSS JOIN LATERAL app_private.ei_debtor_ageing_bills(s.evidence_date,ARRAY[90,180],
   NULL,NULL,'receivables','',NULL,NULL,NULL,NULL,NULL,NULL,'all',NULL) b
 WHERE b.selected AND (b.bill).group_name='Sundry Debtors'
 ), ageing_by_debtor AS (
 SELECT debtor_id,sum(amount) AS exposure,count(*) AS bill_count,
   CASE WHEN count(DISTINCT ledger_name)=1 THEN min(ledger_name) END AS entity_name
 FROM ageing_bills WHERE age>90 AND debtor_id IS NOT NULL
 GROUP BY debtor_id HAVING sum(amount)>=50000
 ), finance_band AS (
 SELECT v.key,v.minimum_days,count(b.age) AS bill_count,sum(b.amount) AS exposure,
   count(DISTINCT b.debtor_id) AS identified_debtors,
   count(b.age) FILTER(WHERE b.debtor_id IS NULL) AS unidentified_bills,
   count(b.age) FILTER(WHERE b.amount<0) AS credit_bills,
   sum(b.amount) FILTER(WHERE b.amount<0) AS aged_credit_amount
 FROM (VALUES ('finance.aged_90',90),('finance.aged_180',180)) v(key,minimum_days)
 LEFT JOIN ageing_bills b ON b.age>v.minimum_days GROUP BY 1,2
 ), finance_population AS (
 SELECT count(*) AS observed,count(*) FILTER(WHERE age>=0) AS dated,
   count(*) FILTER(WHERE age IS NULL OR age<0) AS unusable_dates
 FROM ageing_bills

 ), fg_demand AS MATERIALIZED (
 SELECT f.sku_id,k.product_id,g.id AS godown_id,upper(g.code) AS godown_code,
    sum(f.y_hat) AS monthly_packs
 FROM public.sku_forecast_monthly_base f JOIN public.product_skus k ON k.id=f.sku_id
 JOIN public.godowns g ON g.id=f.godown_id AND g.region_id=f.region_id
 WHERE (SELECT finished_goods FROM allowed) AND k.is_active IS TRUE AND k.is_sample IS NOT TRUE
   AND f.month_start=forecast_month
   AND ((upper(g.code) IN ('HO_IK','KKD') AND k.price_list_ik IS TRUE)
       OR (upper(g.code)='HO_OK' AND k.price_list_ok IS TRUE))
 GROUP BY 1,2,3,4 HAVING count(f.y_hat)=count(*) AND min(f.y_hat)>=0 AND sum(f.y_hat)>0
 ), fg_position AS MATERIALIZED (
 SELECT x.sku_id,x.godown_id,sum(x.qty_units) AS stock_packs,max(x.as_of_date) AS evidence_date
 FROM public.v_sku_stock_current x JOIN fg_demand d USING (sku_id,godown_id)
 GROUP BY x.sku_id,x.godown_id HAVING count(*)=1 AND min(x.qty_units)>=0
 ), fg_eligible AS MATERIALIZED (
 SELECT d.*,s.stock_packs,s.evidence_date,round(s.stock_packs/d.monthly_packs,3) AS months_of_cover
 FROM fg_demand d LEFT JOIN fg_position s USING (sku_id,godown_id)
 ), fg_godown_population AS (
 SELECT godown_code,count(*) AS forecast_positions,count(stock_packs) AS stock_positions,
   count(*) FILTER(WHERE stock_packs IS NULL) AS unobserved_positions,
   count(*) FILTER(WHERE stock_packs=0) AS explicit_zero_positions,
   count(*) FILTER(WHERE stock_packs>0 AND months_of_cover<1) AS low_positions,
   count(*) FILTER(WHERE months_of_cover>6) AS excess_positions
 FROM fg_eligible GROUP BY godown_code
 ), fg_population AS (
 SELECT count(*) AS demand_positions,count(stock_packs) AS assessed_positions,max(evidence_date) AS evidence_date,
   count(*) FILTER (WHERE stock_packs=0) AS zero_positions,
   count(*) FILTER (WHERE stock_packs>0 AND months_of_cover<1) AS low_positions,
   count(*) FILTER (WHERE months_of_cover>6) AS high_positions
 FROM fg_eligible

 ), new_checks(key,label,evidence_date,findings,kind,area,rank,singular,plural,summary,details) AS (
 SELECT 'sales.'||rule||'.'||lower(period),rule_label||' · '||period,to_date,
   CASE WHEN ready AND qualified>0 THEN findings END,
   'BUSINESS','SALES',presentation_rank+CASE WHEN period='FYTD' THEN 10 ELSE 0 END,
   CASE grain WHEN 'OVERALL' THEN 'organization' WHEN 'REGION' THEN 'region' WHEN 'SELLING_GODOWN' THEN 'selling godown'
     WHEN 'PRODUCT_GROUP' THEN 'product group' ELSE 'product' END,
   CASE grain WHEN 'OVERALL' THEN 'organizations' WHEN 'REGION' THEN 'regions' WHEN 'SELLING_GODOWN' THEN 'selling godowns'
     WHEN 'PRODUCT_GROUP' THEN 'product groups' ELSE 'products' END,
   'Net billed sales value against the equivalent elapsed period last year.',
   jsonb_build_object('condition',CASE WHEN direction=1 THEN 'OPPORTUNITY' ELSE 'ADVERSE' END,
     'scope',jsonb_build_object('assessment_basis','MATCHED_ELAPSED_PRIOR_YEAR_NET_BILLED_INR','assessment_date',current_date,
       'period',period,'period_start',from_date,'period_end',to_date,'comparison_start',prior_from,'comparison_end',prior_to,
       'entity_scope',grain,'source_evidence_date',sales_anchor,'completeness',CASE WHEN NOT ready THEN coverage_reason
          WHEN qualified=0 THEN 'NO_POSITIVE_COMPARABLE_BASELINE' ELSE 'RECONCILED_OBSERVED_SCOPE' END),
     'comparison',jsonb_build_object('current_value',current_value,'previous_value',previous_value,
       'absolute_change',current_value-previous_value,
       'percentage_change',round(100*(current_value-previous_value)/nullif(previous_value,0),4),
       'threshold_percentage',percentage,'threshold_absolute',floor,'currency','INR'),
     'denominator',CASE WHEN ready AND qualified>0 THEN qualified END,
     'affected_entities',affected_entities,
     'evidence_detail',CASE WHEN NOT ready THEN evidence_detail
       WHEN qualified=0 THEN jsonb_build_object('reason_codes',jsonb_build_array('NO_POSITIVE_COMPARABLE_BASELINE'),
         'explanation','No entities had a positive prior amount and a comparable current amount.') END,
     'metrics',jsonb_build_object('signed_impact_inr',impact,'additivity','NON_ADDITIVE_ACROSS_GRAINS_AND_PERIODS'))
 FROM sales_comparison
 UNION ALL SELECT 'sales.comparison_input_gaps','Sales comparison evidence gaps',sales_anchor,
   CASE WHEN sales_anchor IS NOT NULL AND e.days>0 THEN e.gaps END,
   'DATA_INTEGRITY','SALES',230,'assessment day','assessment days',
   'Matched MTD days with incomplete or unreconciled Sales mapping, source observations or load status.',
   jsonb_build_object('denominator',nullif(e.days,0),'metrics',jsonb_build_object(
     'approved_scope_exclusion_rows',coalesce(e.scope_exclusions,0),'unobserved_days',coalesce(e.unobserved_days,0)),
     'evidence_detail',CASE WHEN e.gaps>0 THEN e.detail END,'scope',jsonb_build_object(
     'assessment_basis','SALES_DATA_HEALTH_MTD_AND_PRIOR_YEAR','assessment_date',current_date,'period_start',sales_month,
     'period_end',sales_anchor,'comparison_start',sales_prior_month,'comparison_end',sales_prior_end,'source_evidence_date',sales_anchor))
 FROM sales_comparison_evidence e WHERE sales_review IS NOT NULL
 UNION ALL SELECT 'sales.projection_reconciliation','Sales daily and monthly projection variance',
   (sales_refresh->>'daily_last_date_in_month')::date,
   CASE WHEN projection_ready AND sales_refresh->>'amount_difference' IS NOT NULL THEN
     CASE WHEN (sales_refresh->>'amount_difference')::numeric=0 THEN 0 ELSE 1 END END,
   'DATA_INTEGRITY','SALES',240,'projection comparison','projection comparisons',
   'Amount reconciliation after the monthly projection has run against the latest observed daily load.',
   jsonb_build_object('metrics',(sales_refresh-'refresh_job')||jsonb_build_object('expected_refresh_at',projection_expected_refresh,
       'last_refresh_started_at',sales_refresh#>>'{refresh_job,last_started_at}',
       'last_refresh_finished_at',sales_refresh#>>'{refresh_job,last_finished_at}'),
     'evidence_detail',CASE WHEN NOT projection_ready OR sales_refresh->>'amount_difference' IS NULL
       THEN jsonb_strip_nulls(jsonb_build_object('reason_codes',jsonb_build_array(
         CASE WHEN projection_expected_refresh>statement_timestamp() THEN 'AWAITING_POST_SOURCE_PROJECTION_REFRESH'
           WHEN NOT projection_ready THEN 'POST_SOURCE_REFRESH_UNVERIFIED'
           ELSE 'PROJECTION_COMPARISON_INPUT_UNAVAILABLE' END),
         'expected_next_refresh_at',CASE WHEN sales_refresh->>'daily_source_max_inserted_at' IS NOT NULL THEN
           date_trunc('day',statement_timestamp()-interval '3 hours 15 minutes')+interval '1 day 3 hours 15 minutes' END,
         'explanation',CASE WHEN projection_expected_refresh>statement_timestamp()
           THEN 'The latest daily Sales load arrived after the last eligible monthly refresh. Comparison awaits the next scheduled refresh.'
           WHEN NOT projection_ready THEN 'A successful monthly refresh covering the latest daily Sales load has yet to be verified.'
           ELSE 'The daily and monthly projections lack comparable billed amounts.' END)) END,
     'scope',jsonb_build_object(
     'assessment_basis','SALES_DATA_HEALTH_DAILY_VERSUS_MONTHLY','assessment_date',current_date,
     'period_start',(sales_refresh->>'monthly_latest_month')::date,
     'period_end',(sales_refresh->>'daily_last_date_in_month')::date,
     'source_evidence_date',(sales_refresh->>'daily_last_date_in_month')::date,
     'completeness',CASE WHEN projection_ready THEN 'OBSERVED_POST_REFRESH_COMPARISON'
       WHEN projection_expected_refresh>statement_timestamp() THEN 'AWAITING_SCHEDULED_REFRESH'
       ELSE 'POST_SOURCE_REFRESH_UNVERIFIED' END))
 WHERE sales_review IS NOT NULL
 UNION ALL SELECT b.key,CASE b.minimum_days WHEN 90 THEN 'Long-aged receivables' ELSE 'Very long-aged receivables' END,
   d.evidence_date,CASE WHEN f.dated>0 THEN CASE WHEN b.exposure>0 THEN b.bill_count ELSE 0 END END,
   'BUSINESS','FINANCE',CASE b.minimum_days WHEN 90 THEN 250 ELSE 251 END,'bill','bills',
   'Signed receivable exposure measured from recorded bill dates.',
   jsonb_build_object('exposure_amount',CASE WHEN f.dated>0 THEN coalesce(b.exposure,0) END,
     'exposure_basis',jsonb_build_object('currency','INR','basis','COMPANY_POLARITY_NET_OF_IN_BAND_CREDITS'),
     'metrics',jsonb_build_object('minimum_days_exclusive',b.minimum_days,'identified_debtors',b.identified_debtors,
       'bills_in_band',b.bill_count,'bills_with_unidentified_debtor',b.unidentified_bills,'credit_bills',b.credit_bills,
       'credit_amount_inr',b.aged_credit_amount,'unusable_bill_dates',f.unusable_dates,
       'additivity','OVERLAPPING_AGE_BANDS_AND_DEBTOR_EXPOSURE'),
     'scope',jsonb_build_object('assessment_basis','LATEST_SNAPSHOT_BILL_DATE','assessment_date',current_date,
       'source_evidence_date',d.evidence_date,'entity_scope','SUNDRY_DEBTORS',
       'completeness',CASE WHEN f.dated=0 THEN 'NO_VALID_DATED_BILLS' WHEN f.unusable_dates>0 THEN 'PARTIAL_DATED_SCOPE'
         ELSE 'OBSERVED_SNAPSHOT' END))
 FROM finance_band b CROSS JOIN finance_population f CROSS JOIN debtor_kyc d WHERE (SELECT finance FROM allowed)
 UNION ALL SELECT 'finance.significant_aged_debtors','Debtors with significant long-aged exposure',d.evidence_date,
   CASE WHEN f.dated>0 AND EXISTS(SELECT FROM ageing_bills WHERE debtor_id IS NOT NULL AND age>=0)
     THEN (SELECT count(*) FROM ageing_by_debtor) END,
   'BUSINESS','FINANCE',252,'identified debtor','identified debtors',
   'Identified debtors with at least INR 50,000 net receivable exposure aged above 90 days by bill date.',
   jsonb_build_object('exposure_amount',CASE WHEN f.dated>0 AND EXISTS(SELECT FROM ageing_bills WHERE debtor_id IS NOT NULL AND age>=0)
     THEN (SELECT coalesce(sum(exposure),0) FROM ageing_by_debtor) END,
     'exposure_basis',jsonb_build_object('currency','INR','basis','COMPANY_POLARITY_NET_OF_IN_BAND_CREDITS'),
     'metrics',jsonb_build_object('minimum_exposure_inr',50000,'minimum_days_exclusive',90,
       'bill_count',(SELECT sum(bill_count) FROM ageing_by_debtor),'additivity','SUBSET_OF_LONG_AGED_EXPOSURE'),
     'affected_entities',coalesce((SELECT jsonb_agg(jsonb_strip_nulls(to_jsonb(t)) || jsonb_build_object('entity_type','DEBTOR')
        ORDER BY t.exposure DESC,t.debtor_id)
        FROM (SELECT * FROM ageing_by_debtor ORDER BY exposure DESC,debtor_id LIMIT 5) t),'[]'::jsonb),
     'scope',jsonb_build_object('assessment_basis','LATEST_SNAPSHOT_BILL_DATE','assessment_date',current_date,
       'source_evidence_date',d.evidence_date,'entity_scope','IDENTIFIED_SUNDRY_DEBTORS'))
 FROM finance_population f CROSS JOIN debtor_kyc d WHERE (SELECT finance FROM allowed)
 UNION ALL SELECT 'fg.'||v.rule,v.label,p.evidence_date,
   CASE WHEN v.rule='unobserved_demand_stock' AND p.demand_positions>0 THEN p.demand_positions-p.assessed_positions
        WHEN v.rule='zero_demand_stock' AND (p.zero_positions>0 OR (p.assessed_positions>0 AND p.assessed_positions=p.demand_positions)) THEN p.zero_positions
        WHEN v.rule='low_demand_cover' AND p.assessed_positions>0 THEN p.low_positions
        WHEN v.rule='excess_demand_cover' AND p.assessed_positions>0 THEN p.high_positions END,
   v.kind,'FINISHED_GOODS',v.rank,'SKU and godown pair','SKU and godown pairs',v.summary,
   jsonb_build_object('denominator',CASE WHEN v.kind='DATA_INTEGRITY' THEN nullif(p.demand_positions,0)
     WHEN v.rule='zero_demand_stock' THEN CASE WHEN p.zero_positions>0 OR p.assessed_positions=p.demand_positions THEN nullif(p.assessed_positions,0) END
     ELSE nullif(p.assessed_positions,0) END,
     'metrics',jsonb_build_object('positive_forecast_positions',p.demand_positions,'observed_stock_positions',p.assessed_positions,
       'forecast_month',forecast_month,'godowns',(SELECT jsonb_agg(to_jsonb(s) ORDER BY godown_code) FROM fg_godown_population s)),
     'scope',jsonb_build_object('assessment_basis','GODOWN_STOCK_PACKS_DIVIDED_BY_MONTHLY_FORECAST_PACKS',
       'assessment_date',current_date,'entity_scope','SKU_GODOWN',
       'godown_codes',jsonb_build_array('HO_IK','KKD','HO_OK'),'source_evidence_date',p.evidence_date,
       'completeness',CASE WHEN p.assessed_positions=0 THEN 'NO_MATCHED_STOCK_EVIDENCE'
         WHEN p.assessed_positions<p.demand_positions THEN 'PARTIAL_MATCHED_STOCK_EVIDENCE'
         ELSE 'OBSERVED_MATCHED_STOCK_EVIDENCE' END),
     'evidence_detail',CASE WHEN p.assessed_positions<p.demand_positions THEN jsonb_build_object(
       'reason_codes',jsonb_build_array(CASE WHEN p.assessed_positions=0 THEN 'NO_MATCHED_STOCK_EVIDENCE'
         ELSE 'PARTIAL_MATCHED_STOCK_EVIDENCE' END),
       'unobserved_positions',p.demand_positions-p.assessed_positions,
       'explanation','Some positive-demand positions have no valid explicit stock observation. Their stock quantity is unknown.') END)
 FROM fg_population p CROSS JOIN (VALUES
   ('zero_demand_stock','Active demand with explicitly recorded zero stock','BUSINESS',260,
     'Positive forecast and explicit zero stock for a listed selling SKU and godown.'),
   ('low_demand_cover','Finished goods below one month of cover','BUSINESS',261,
     'Explicit positive stock below one month of positive forecast at the selling godown.'),
   ('excess_demand_cover','Finished goods above six months of cover','BUSINESS',262,
     'Explicit stock above six months of positive forecast at the selling godown.'),
   ('unobserved_demand_stock','Demand positions without usable stock evidence','DATA_INTEGRITY',263,
     'Positive forecast positions without one valid explicit stock observation at that godown.')
 ) v(rule,label,kind,rank,summary) WHERE (SELECT finished_goods FROM allowed)
 ), additions AS (
 SELECT coalesce(jsonb_agg(jsonb_build_object(
   'key',key,'label',label,'title',label,'evidence_date',evidence_date,'findings',findings,
   'state',CASE WHEN findings IS NULL THEN 'UNAVAILABLE' WHEN findings>0 THEN 'REVIEW' ELSE 'CLEAR' END,
   'severity','REVIEW_ONLY','kind',kind,'area',area,'rank',rank,'summary',summary,
   'next_step',CASE area WHEN 'SALES' THEN 'Review the matching Sales evidence and scope.'
     WHEN 'FINANCE' THEN 'Review the matching bill-date ageing population in Finance.'
     ELSE 'Review stock evidence for the affected selling godown.' END,
   'unit',jsonb_build_object('singular',singular,'plural',plural))||details ORDER BY key),'[]'::jsonb) AS rows,
   count(*) AS expected,count(findings) AS assessed,count(*) FILTER(WHERE findings IS NULL) AS unavailable
 FROM new_checks

 ), alerts AS (
 SELECT v.key,v.label,i.report_date AS evidence_date,v.findings FROM inventory i CROSS JOIN LATERAL (VALUES
 ('inventory.valuation_gap','Inventory valuation gaps',i.valuation_gap_item_count),
 ('inventory.unclassified','Unclassified inventory',i.unclassified_item_count),
 ('inventory.duplicate_identity','Duplicate inventory identities',i.duplicate_item_row_count),
 ('inventory.missing_identity','Missing inventory identities',i.missing_item_id_count)) v(key,label,findings) WHERE (SELECT materials FROM allowed)
 UNION ALL SELECT 'production.overdue_wip','Overdue work in process',current_date,overdue_work_in_process_batch_count FROM pipeline WHERE (SELECT production FROM allowed)
 UNION ALL SELECT 'fg.missing_log','FG transfer groups missing production log',evidence_date,CASE WHEN observed_groups>0 THEN missing_log_groups END FROM fg WHERE (SELECT finished_goods FROM allowed)
 UNION ALL SELECT 'fg.transfer_breakdown_mismatch','FG transfer groups with different pack breakdowns',
   evidence_date,CASE WHEN comparable_groups>0 THEN different_breakdown_groups END FROM fg WHERE (SELECT finished_goods FROM allowed)
 UNION ALL SELECT 'finance.debtor_kyc_incomplete','Outstanding debtors without active KYC',evidence_date,
   CASE WHEN evidence_date IS NOT NULL THEN findings END FROM debtor_kyc WHERE (SELECT finance FROM allowed)
 UNION ALL SELECT 'production.evidence_gaps','Production records requiring evidence review',
   (prod->>'as_of_date')::date,
   CASE WHEN (prod->>'observed_receipt_groups')::bigint+(prod->>'observed_sku_rows')::bigint>0
     THEN (prod->>'total_rows')::bigint END
 WHERE prod IS NOT NULL
 UNION ALL SELECT 'sales.net_returns','SKUs with net recorded returns',
   (sales_review->>'anchor')::date,
   CASE WHEN sales_review->>'anchor' IS NOT NULL THEN coalesce((sales_review#>>'{activity_counts,NET_RETURNS}')::bigint,0) END
 WHERE sales_review IS NOT NULL
 UNION ALL SELECT 'sales.missing_measures','SKUs with missing recorded sales measures',
   (sales_review->>'anchor')::date,
   CASE WHEN sales_review->>'anchor' IS NOT NULL
     AND jsonb_typeof(sales_review->'activity_counts')='object'
     THEN coalesce((sales_review#>>'{activity_counts,MISSING_MEASURES}')::bigint,0) END
 WHERE sales_review IS NOT NULL
 UNION ALL SELECT 'sales.attribution_gaps','Sales attribution and classification gaps',
   (sales_attribution->>'to')::date,
   CASE WHEN classified_pct BETWEEN 0 AND 100 AND absolute_sales>0 AND residual=0
             AND (classified_pct=100 OR unresolved_partitions>0)
     THEN CASE WHEN classified_pct=100 THEN 0 ELSE unresolved_partitions END END
 FROM attribution WHERE sales_review IS NOT NULL
 ), presentation(key,kind,area,rank,singular,plural,basis,summary,implication,next_step) AS (VALUES
   ('production.overdue_wip', 'BUSINESS', 'PRODUCTION', 10, 'WIP batch', 'WIP batches', 'CANONICAL_WIP_DUE_DATE', 'WIP batches with a known due date before the assessment date.', 'Open batches have passed their recorded due date.', 'Review the affected batches in Pipeline.'),
   ('sales.net_returns', 'BUSINESS', 'SALES', 20, 'SKU', 'SKUs', 'RECORDED_NET_PACKAGE_COUNTS', 'SKUs with negative net recorded billed package movement.', 'Returns exceeded billed package movement in the observed period.', 'Review recorded movement in Sales Exceptions.'),
   ('production.evidence_gaps', 'DATA_INTEGRITY', 'PRODUCTION', 30, 'finding', 'findings', 'OBSERVED_PRODUCTION_RECORDS', 'Receipt groups and SKU event rows flagged by Production Exceptions.', 'Gaps limit reconciliation of the observed production records.', 'Review the individual exceptions and their evidence states.'),
   ('fg.missing_log', 'DATA_INTEGRITY', 'FINISHED_GOODS', 40, 'transfer group', 'transfer groups', 'OBSERVED_FG_TRANSFER_GROUPS', 'Observed transfer groups flagged as missing a production log.', 'Transfer evidence is incomplete for the affected groups.', 'Review the affected source records with Finished Goods.'),
   ('fg.transfer_breakdown_mismatch', 'DATA_INTEGRITY', 'FINISHED_GOODS', 50, 'transfer group', 'transfer groups', 'COMPARABLE_FG_TRANSFER_GROUPS', 'Comparable transfer groups whose production and Tally pack breakdowns differ.', 'Pack composition differs across the two sources.', 'Reconcile pack breakdowns with Finished Goods.'),
   ('inventory.valuation_gap', 'DATA_INTEGRITY', 'MATERIALS', 60, 'inventory item', 'inventory items', 'CURRENT_INVENTORY_REPORT', 'Inventory items with a missing quantity or a missing or invalid applicable rate.', 'Reported inventory value has incomplete valuation evidence.', 'Review valuation evidence in Materials Exceptions.'),
   ('inventory.unclassified', 'DATA_INTEGRITY', 'MATERIALS', 70, 'inventory item', 'inventory items', 'CURRENT_INVENTORY_REPORT', 'Inventory items outside the canonical material classifications.', 'Category totals lack classification for these items.', 'Review material classification in Materials Exceptions.'),
   ('inventory.duplicate_identity', 'DATA_INTEGRITY', 'MATERIALS', 80, 'report row', 'report rows', 'CURRENT_INVENTORY_REPORT', 'Extra report rows sharing an inventory identity.', 'Duplicate report identities complicate item-level reconciliation.', 'Review duplicate identities in Materials Exceptions.'),
   ('inventory.missing_identity', 'DATA_INTEGRITY', 'MATERIALS', 90, 'report row', 'report rows', 'CURRENT_INVENTORY_REPORT', 'Inventory report rows without an inventory identity.', 'These rows cannot be reliably linked to canonical items.', 'Review missing identities in Materials Exceptions.'),
   ('finance.debtor_kyc_incomplete', 'DATA_INTEGRITY', 'FINANCE', 100, 'debtor', 'debtors', 'LATEST_FINANCE_OUTSTANDING_SNAPSHOT', 'Distinct outstanding debtor identities or normalized ledger names without active KYC.', 'Debtor classification is incomplete for the associated outstanding balances.', 'Review Finance KYC if authorized.'),
   ('sales.missing_measures', 'DATA_INTEGRITY', 'SALES', 110, 'SKU', 'SKUs', 'RECORDED_SALES_MEASURES', 'SKUs whose canonical Sales exception state is Missing Measures.', 'Recorded package or billed value fields are incomplete.', 'Review Missing Measures in Sales Exceptions.'),
   ('sales.attribution_gaps', 'DATA_INTEGRITY', 'SALES', 120, 'status partition', 'status partitions', 'SALES_CURRENT_CLASSIFICATION_COVERAGE', 'Unresolved attribution status partitions where classified absolute sales coverage is below 100%.', 'Part of the observed absolute Sales value lacks current classification.', 'Review customer attribution and classification in Sales Exceptions.')
 )
 SELECT jsonb_build_object('catalogue','EXECUTIVE_REVIEW','coverage','PARTIAL_CATALOGUE','generated_at',statement_timestamp(),
   'partial_reason','CATALOGUE_EXPANSION_IN_PROGRESS',
   'expected_checks',count(*)+(SELECT expected FROM additions),
   'checks_assessed',count(findings)+(SELECT assessed FROM additions),
   'unavailable_checks',count(*) FILTER(WHERE findings IS NULL)+(SELECT unavailable FROM additions),
   'rows',coalesce(jsonb_agg(to_jsonb(alerts) || jsonb_build_object(
     'kind',p.kind,'area',p.area,'rank',p.rank,'title',label,
     'unit',jsonb_build_object('singular',p.singular,'plural',p.plural),
     'summary',p.summary,'implication',p.implication,'next_step',p.next_step,
     'scope',jsonb_build_object('assessment_basis',p.basis,'assessment_date',current_date,
       'entity_scope','VISIBLE_LENS_POPULATION',
       'period_start',CASE WHEN alerts.key LIKE 'fg.%' THEN date_trunc('month',current_date)::date
         WHEN alerts.key='production.evidence_gaps' THEN (prod->>'period_from')::date
         WHEN alerts.key='sales.attribution_gaps' THEN (sales_attribution->>'from')::date
         WHEN alerts.key LIKE 'sales.%' THEN (sales_review->>'start_date')::date END,
       'period_end',CASE WHEN alerts.key LIKE 'fg.%' THEN current_date
         WHEN alerts.key='production.evidence_gaps' OR alerts.key LIKE 'sales.%' THEN evidence_date END,
       'source_evidence_date',CASE WHEN alerts.key='fg.transfer_breakdown_mismatch' THEN (SELECT comparable_evidence_date FROM fg)
         WHEN alerts.key='sales.attribution_gaps' THEN NULL::date
         WHEN alerts.key IN ('finance.debtor_kyc_incomplete','fg.missing_log') OR alerts.key LIKE 'sales.%' THEN evidence_date END,
       'evidence_date_basis',CASE WHEN alerts.key LIKE 'inventory.%' OR alerts.key='production.overdue_wip' THEN 'ASSESSMENT_DATE'
         WHEN alerts.key IN ('production.evidence_gaps','sales.attribution_gaps') THEN 'PERIOD_CUTOFF'
         WHEN alerts.key='finance.debtor_kyc_incomplete' THEN 'SNAPSHOT_DATE' ELSE 'LAST_OBSERVED_DATE' END,
       'completeness',CASE WHEN findings IS NULL THEN 'UNAVAILABLE'
         WHEN alerts.key='sales.attribution_gaps' THEN 'OBSERVED_NOT_CERTIFIED'
         WHEN alerts.key LIKE 'sales.%' THEN sales_review->>'import_completeness'
         WHEN alerts.key='production.evidence_gaps' THEN prod->>'coverage' END))||jsonb_build_object('state',CASE WHEN findings IS NULL THEN 'UNAVAILABLE' WHEN findings>0 THEN 'REVIEW' ELSE 'CLEAR' END,'severity','REVIEW_ONLY') || CASE WHEN alerts.key='finance.debtor_kyc_incomplete' THEN jsonb_build_object(
   'exposure_basis',jsonb_build_object('currency','INR','basis','SIGNED_OUTSTANDING_LINES_NORMALIZED_BY_DEBTOR_GROUP_POLARITY'),
   'exposure_amount',(SELECT CASE WHEN evidence_date IS NOT NULL THEN exposure_amount END FROM debtor_kyc),
   'deep_link',CASE WHEN (SELECT kyc FROM allowed) THEN jsonb_build_object('lens','finance','panel','debtor-kyc','partition','unclassified') END) WHEN alerts.key='production.evidence_gaps' THEN jsonb_build_object(
   'evidence_basis','OBSERVED_PRODUCTION_RECORDS',
   'findings_note','Legacy count combines flagged receipt groups and SKU event rows. It is not a count of distinct batches.',
   'metrics',jsonb_build_object('observed_receipt_groups',(prod->>'observed_receipt_groups')::bigint,
     'observed_sku_rows',(prod->>'observed_sku_rows')::bigint),
   'deep_link',jsonb_build_object('lens','production','panel','exceptions'))
 WHEN alerts.key='sales.net_returns' THEN jsonb_build_object(
   'evidence_basis','RECORDED_NET_PACKAGE_COUNTS',
   'deep_link',CASE WHEN evidence_date IS NOT NULL THEN jsonb_build_object('lens','sales','panel','exceptions','activity','NET_RETURNS') END)
 WHEN alerts.key LIKE 'inventory.%' THEN jsonb_build_object(
   'deep_link',jsonb_build_object('lens','inventory','panel','exceptions'))
 WHEN alerts.key='production.overdue_wip' THEN jsonb_build_object(
   'deep_link',jsonb_build_object('lens','production','panel','pipeline'))
 WHEN alerts.key='sales.attribution_gaps' THEN jsonb_build_object(
   'findings_note','Counts distinct status partitions. Amounts describe absolute recorded Sales and may relate to the same evidence as other checks.',
   'metrics',(SELECT jsonb_build_object('classified_pct',classified_pct,'classified_absolute_sales',classified_amount,
     'absolute_sales',absolute_sales,'absolute_sales_residual',residual,'currency','INR') FROM attribution),
   'deep_link',CASE WHEN findings IS NOT NULL THEN
      jsonb_build_object('lens','sales','panel','exceptions','filters',jsonb_build_object('review','attribution')) END)
 WHEN alerts.key='sales.missing_measures' THEN jsonb_build_object(
   'deep_link',CASE WHEN evidence_date IS NOT NULL THEN jsonb_build_object('lens','sales','panel','exceptions','activity','MISSING_MEASURES') END)
 WHEN alerts.key LIKE 'fg.%' THEN jsonb_build_object('denominator',CASE WHEN findings IS NOT NULL THEN
   CASE WHEN alerts.key='fg.missing_log' THEN (SELECT observed_groups FROM fg) ELSE (SELECT comparable_groups FROM fg) END END,
   'navigation_status','UNAVAILABLE')
 ELSE '{}'::jsonb END
 ORDER BY alerts.key),'[]'::jsonb)||(SELECT rows FROM additions)) INTO result FROM alerts JOIN presentation p ON p.key=alerts.key;
 RETURN result;
END $function$;

CREATE OR REPLACE FUNCTION public.ei_management_alerts()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
 SET "TimeZone" TO 'Asia/Kolkata'
AS $function$
DECLARE
 result jsonb;
BEGIN
 IF NOT app_private.ei_has_capability('role:ei-lens-alerts') THEN
   RAISE EXCEPTION 'Executive access denied' USING ERRCODE='42501';
 END IF;
 WITH areas AS MATERIALIZED (
   SELECT a.area FROM (VALUES ('FINANCE'),('FINISHED_GOODS'),('MATERIALS'),('PRODUCTION'),('SALES')) a(area)
   WHERE app_private.ei_alerts_scope(a.area) IS NOT NULL
 ), support AS MATERIALIZED (
   SELECT a.area,s.last_slot,s.last_attempt_at,s.last_status,s.computed_at,s.published_at,s.valid_until,s.evidence_dates,v.rows,
     CASE WHEN v.rows IS NOT NULL THEN 'PUBLISHED'
          WHEN s.last_status='FAILED' THEN 'REFRESH_FAILED'
          WHEN s.published_at IS NOT NULL THEN 'STALE'
          ELSE 'MISSING' END AS delivery_state
   FROM areas a LEFT JOIN app_private.ei_alerts_status s ON s.actor=auth.uid() AND s.area=a.area
   LEFT JOIN app_private.ei_alerts_verified v ON v.actor=auth.uid() AND v.area=a.area
 ), published AS MATERIALIZED (
   SELECT s.area,item->>'key' rule_key,item
   FROM support s CROSS JOIN LATERAL jsonb_array_elements(s.rows) item
 ), visible_rows AS (
   SELECT m.rule_key,m.rank,coalesce(p.item,jsonb_build_object(
     'key',m.rule_key,'label',m.label,'title',m.label,'kind',m.kind,'area',m.area,'rank',m.rank,
     'severity','REVIEW_ONLY','state','UNAVAILABLE','findings',NULL,
     'evidence_date',s.evidence_dates->m.rule_key,
     'unit',jsonb_build_object('singular',m.singular,'plural',m.plural))) ||
     jsonb_strip_nulls(jsonb_build_object('summary',m.summary,'condition',m.condition,
       'presentation_mode',m.presentation_mode)) ||
     jsonb_build_object('scope',coalesce(p.item->'scope','{}'::jsonb)||m.scope,
       'assessment_refresh',jsonb_build_object('state',s.delivery_state,
       'scheduled_for',s.last_slot,'last_attempt_at',s.last_attempt_at,'last_attempt_status',s.last_status,'computed_at',s.computed_at,
       'published_at',s.published_at,'valid_until',s.valid_until)) AS row
   FROM app_private.ei_alerts_static_metadata() m JOIN support s USING (area)
   LEFT JOIN published p ON p.area=m.area AND p.rule_key=m.rule_key
 )
 SELECT jsonb_build_object('catalogue','EXECUTIVE_REVIEW','coverage','PARTIAL_CATALOGUE',
   'generated_at',(SELECT max(computed_at) FROM support),'served_at',statement_timestamp(),
   'partial_reason','CATALOGUE_EXPANSION_IN_PROGRESS','expected_checks',count(*),
   'checks_assessed',count(*) FILTER(WHERE row->>'state'<>'UNAVAILABLE'),
   'unavailable_checks',count(*) FILTER(WHERE row->>'state'='UNAVAILABLE'),
   'rows',coalesce(jsonb_agg(row ORDER BY (rank>=200),rule_key),'[]'::jsonb))
 INTO result FROM visible_rows;
 RETURN result;
END;
$function$;

-- Preserve the evidence dates and invalidate affected publications. The existing
-- dispatcher renews expired leases under each subject's current permissions.
UPDATE app_private.ei_alerts_status
SET valid_until=statement_timestamp()
WHERE area IN ('FINANCE','FINISHED_GOODS','SALES')
  AND last_status='SUCCEEDED' AND valid_until>statement_timestamp();
