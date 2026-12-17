-- Read-only candidate for explaining active pipeline coverage and queue constraints.
-- Not a production function: integrate into existing protected pipeline section only
-- after regression/ACL acceptance. Match exact product+batch+stage; never apply old gates
-- to a changed stage, never treat missing gate as clear. Demand and quantity checks are
-- CURRENT eligibility observations, not proof of historic snapshot exclusion.
WITH a AS MATERIALIZED (
  SELECT product_id,batch_number,primary_state,in_system_base_qty_est
  FROM public.v_batch_canonical_in_process_keyed
  WHERE primary_state<>'TRANSFERRED_ONLY'
), q AS MATERIALIZED (
  SELECT product_id,batch_number,count(*) n,min(primary_state) stage,
    bool_and(is_rm_ok_for_stage) rm_ok,bool_and(is_pm_blocked) pm_block,
    min(snapshot_refreshed_at) refreshed
  FROM public.priority_queue_snapshot_current_month
  WHERE month_start=date_trunc('month',current_date)::date
  GROUP BY product_id,batch_number
), d AS MATERIALIZED (
  SELECT DISTINCT product_id FROM public.v_fill_inputs_monthly
  WHERE month_start=date_trunc('month',current_date)::date AND godown_code IS NULL
), j AS MATERIALIZED (
  SELECT a.*, q.rm_ok,q.pm_block,q.refreshed,
    CASE WHEN a.product_id IS NULL OR nullif(btrim(a.batch_number),'') IS NULL THEN 'MISSING_PIPELINE_KEY'
      WHEN q.n>1 THEN 'DUPLICATE_QUEUE_KEY'
      WHEN q.n=1 AND q.stage IS DISTINCT FROM a.primary_state THEN 'STAGE_MISMATCH'
      WHEN q.n=1 AND (q.rm_ok IS NULL OR q.pm_block IS NULL) THEN 'GATE_NOT_AVAILABLE'
      WHEN q.n=1 THEN 'MATCHED_QUEUE_GATES'
      WHEN coalesce(a.in_system_base_qty_est,0)<=0 THEN 'ABSENT_NONPOSITIVE_CANDIDATE_QTY'
      WHEN d.product_id IS NULL THEN 'ABSENT_NO_MONTH_DEMAND_INPUT'
      ELSE 'ABSENT_OTHER_OR_SNAPSHOT_LAG' END AS coverage
  FROM a LEFT JOIN q USING(product_id,batch_number) LEFT JOIN d ON d.product_id=a.product_id
), rows AS (
  SELECT primary_state,coverage,count(*) AS batches,
    CASE WHEN coverage='MATCHED_QUEUE_GATES' THEN count(*) FILTER(WHERE NOT rm_ok) END AS rm_gate_flagged,
    CASE WHEN coverage='MATCHED_QUEUE_GATES' THEN count(*) FILTER(WHERE pm_block) END AS pm_gate_flagged,
    CASE WHEN coverage='MATCHED_QUEUE_GATES' THEN count(*) FILTER(WHERE (NOT rm_ok OR pm_block)) END AS either_gate_flagged,
    CASE WHEN coverage='MATCHED_QUEUE_GATES' THEN count(*) FILTER(WHERE NOT rm_ok AND pm_block) END AS both_gate_flagged,
    CASE WHEN coverage='MATCHED_QUEUE_GATES' THEN count(*) FILTER(WHERE rm_ok AND NOT pm_block) END AS no_queue_gate_flag,
    min(refreshed) AS oldest_queue_refresh,max(refreshed) AS newest_queue_refresh
  FROM j GROUP BY 1,2
)
SELECT * FROM rows ORDER BY primary_state,coverage;
