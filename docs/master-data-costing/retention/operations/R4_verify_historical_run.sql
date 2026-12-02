-- Run before and after each authorized historical run. Save both outputs.
\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='90s';

SELECT period_start,status,valuation_date
FROM costing.cost_periods WHERE period_start>='2026-09-01' ORDER BY 1;
SELECT period_start,approved_run_id,displayed_run_id,is_latest_approved_period,display_state
FROM costing.v_costing_period_run_status ORDER BY 1;
SELECT refresh_run_id,valuation_month,detail_state,detail_verified_at,purge_receipt_id,
       removed_row_counts,verification_digest
FROM costing.costing_run_retention_ledger
WHERE refresh_run_id IN (122,143,:'run_id'::bigint)
   OR valuation_month>='2026-11-01'
ORDER BY valuation_month,refresh_run_id;
SELECT event_kind,count(*),max(id) AS last_event_id
FROM costing.governance_evidence_event GROUP BY 1 ORDER BY 1;
SELECT count(*) AS regional_acceptances,count(governance_event_id) AS linked
FROM costing.regional_marketing_evidence_acceptance;
SELECT count(*) AS sales_acceptances,count(governance_event_id) AS linked
FROM costing.sales_allocation_quantity_driver_acceptance;
SELECT * FROM costing_retention.consumer_hold ORDER BY refresh_run_id,consumer;
SELECT * FROM costing_retention.fn_purge_run_blockers(:'run_id'::bigint);
SELECT count(*) FILTER (WHERE kind='STEP') AS steps,
       sum(deleted_rows) FILTER (WHERE kind='STEP') AS removed,
       count(*) FILTER (WHERE kind='FINAL') AS finals,
       sum(deleted_rows) FILTER (WHERE kind='FINAL') AS final_removed
FROM costing_retention.purge_step_receipt WHERE refresh_run_id=:'run_id'::bigint;
SELECT format('SELECT %L AS relation,count(*) AS exact_rows FROM %I.%I WHERE %I=%L::bigint',
              table_schema||'.'||table_name,table_schema,table_name,run_column,:'run_id')
FROM costing_retention.fn_purge_order() ORDER BY ord
\gexec
COMMIT;
