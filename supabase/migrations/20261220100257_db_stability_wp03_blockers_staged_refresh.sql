SET LOCAL lock_timeout = '2s';
DO $guard$ BEGIN
  IF md5(pg_get_functiondef('public.refresh_execution_gate_snapshots_current_month(date)'::regprocedure)) IS DISTINCT FROM 'b0cce548f52a6091217afef2a7bcab7a' THEN RAISE EXCEPTION 'Function preimage changed: refresh_execution_gate_snapshots_current_month(date)'; END IF;
  IF md5(pg_get_functiondef('public.refresh_blocker_snapshots_current_month()'::regprocedure)) IS DISTINCT FROM 'd89f5438b938d1b2bf005d6f52e29ba8' THEN RAISE EXCEPTION 'Function preimage changed: refresh_blocker_snapshots_current_month()'; END IF;
  IF md5(pg_get_viewdef('public.v_pm_issue_priority_current_month'::regclass,true)) IS DISTINCT FROM '3a3a42ccaf67aba7f2f91c674aac8420' THEN RAISE EXCEPTION 'View preimage changed: v_pm_issue_priority_current_month'; END IF;
  IF md5(pg_get_viewdef('public.v_rm_issue_priority_current_month'::regclass,true)) IS DISTINCT FROM 'c4b368d91d2e18d3ac8afeb9c2993ba2' THEN RAISE EXCEPTION 'View preimage changed: v_rm_issue_priority_current_month'; END IF;
  IF md5(pg_get_viewdef('public.v_rm_unassigned_issues_current_month'::regclass,true)) IS DISTINCT FROM 'e22ed0b108e785b969583d1f65e83818' THEN RAISE EXCEPTION 'View preimage changed: v_rm_unassigned_issues_current_month'; END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.oid IN ('public.refresh_blocker_snapshots_current_month()'::regprocedure,'public.refresh_execution_gate_snapshots_current_month(date)'::regprocedure) AND pg_get_userbyid(p.proowner)='postgres') <> 2 THEN RAISE EXCEPTION 'Function owner preimage changed'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.refresh_blocker_snapshots_current_month()
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
DECLARE
  v_month_start date := date_trunc('month', current_date)::date;
  v_lock_ok boolean;
  v_prev_lt text;
BEGIN
  v_lock_ok := pg_try_advisory_xact_lock(hashtext('refresh_blocker_snapshots_current_month'));

  IF NOT v_lock_ok THEN
    RETURN;
  END IF;

  -- Shared publication lock: both jobs write the same three aggregate tables. Always taken
  -- AFTER the function's own try-lock and BEFORE any source staging, so a waiter recomputes from
  -- fresh state after the other writer commits. Fixed ordering => no deadlock. Bounded wait.
  v_prev_lt := current_setting('lock_timeout');
  PERFORM set_config('lock_timeout','60s',true);
  PERFORM pg_advisory_xact_lock(hashtext('sasv.blocker_aggregate_publication'));
  PERFORM set_config('lock_timeout',v_prev_lt,true);


  -- =========================
  -- PM SOURCE (deduplicated)
  -- =========================
  DROP TABLE IF EXISTS pg_temp.tmp_pm_blockers_snapshot_src;

  DROP TABLE IF EXISTS pg_temp.sasv_pm_raw_stage;
  CREATE TEMP TABLE sasv_pm_raw_stage ON COMMIT DROP AS
    SELECT * FROM public.v_pm_blockers_priority_batches_current_month WHERE month_start = v_month_start;

  CREATE TEMP TABLE tmp_pm_blockers_snapshot_src ON COMMIT DROP AS
  WITH ranked AS (
    SELECT
      month_start,
      priority_rank,
      queue_lane,
      product_id,
      batch_number,
      primary_state,
      pm_gate_status,
      stage_rank,
      total_risk_reduction_units,
      top_region,
      top_sku_id,
      top_risk_reduction_units,
      pm_stock_item_id,
      pm_name,
      pm_uom,
      planned_pm_qty,
      issued_pm_qty,
      remaining_pm_qty,
      over_issued_qty,
      is_optional_pm,
      is_override_pm,
      pm_blocker_class,
      allocation_approx_present,
      first_issue_date,
      last_issue_date,
      issue_vouchers,
      issue_source_keys,
      stock_qty,
      row_number() OVER (
        PARTITION BY month_start, product_id, batch_number, pm_stock_item_id
        ORDER BY
          last_issue_date DESC NULLS LAST,
          first_issue_date DESC NULLS LAST,
          priority_rank NULLS LAST
      ) AS rn
    FROM pg_temp.sasv_pm_raw_stage
    WHERE month_start = v_month_start
  )
  SELECT
    month_start,
    priority_rank,
    queue_lane,
    product_id,
    batch_number,
    primary_state,
    pm_gate_status,
    stage_rank,
    total_risk_reduction_units,
    top_region,
    top_sku_id,
    top_risk_reduction_units,
    pm_stock_item_id,
    pm_name,
    pm_uom,
    planned_pm_qty,
    issued_pm_qty,
    remaining_pm_qty,
    over_issued_qty,
    is_optional_pm,
    is_override_pm,
    pm_blocker_class,
    allocation_approx_present,
    first_issue_date,
    last_issue_date,
    issue_vouchers,
    issue_source_keys,
    stock_qty
  FROM ranked
  WHERE rn = 1;

  INSERT INTO public.pm_blockers_snapshot_current_month (
    month_start,
    priority_rank,
    queue_lane,
    product_id,
    batch_number,
    primary_state,
    pm_gate_status,
    stage_rank,
    total_risk_reduction_units,
    top_region,
    top_sku_id,
    top_risk_reduction_units,
    pm_stock_item_id,
    pm_name,
    pm_uom,
    planned_pm_qty,
    issued_pm_qty,
    remaining_pm_qty,
    over_issued_qty,
    is_optional_pm,
    is_override_pm,
    pm_blocker_class,
    allocation_approx_present,
    first_issue_date,
    last_issue_date,
    issue_vouchers,
    issue_source_keys,
    stock_qty
  )
  SELECT
    month_start,
    priority_rank,
    queue_lane,
    product_id,
    batch_number,
    primary_state,
    pm_gate_status,
    stage_rank,
    total_risk_reduction_units,
    top_region,
    top_sku_id,
    top_risk_reduction_units,
    pm_stock_item_id,
    pm_name,
    pm_uom,
    planned_pm_qty,
    issued_pm_qty,
    remaining_pm_qty,
    over_issued_qty,
    is_optional_pm,
    is_override_pm,
    pm_blocker_class,
    allocation_approx_present,
    first_issue_date,
    last_issue_date,
    issue_vouchers,
    issue_source_keys,
    stock_qty
  FROM pg_temp.tmp_pm_blockers_snapshot_src
  ON CONFLICT (month_start, product_id, batch_number, pm_stock_item_id)
  DO UPDATE SET
    priority_rank = EXCLUDED.priority_rank,
    queue_lane = EXCLUDED.queue_lane,
    primary_state = EXCLUDED.primary_state,
    pm_gate_status = EXCLUDED.pm_gate_status,
    stage_rank = EXCLUDED.stage_rank,
    total_risk_reduction_units = EXCLUDED.total_risk_reduction_units,
    top_region = EXCLUDED.top_region,
    top_sku_id = EXCLUDED.top_sku_id,
    top_risk_reduction_units = EXCLUDED.top_risk_reduction_units,
    pm_name = EXCLUDED.pm_name,
    pm_uom = EXCLUDED.pm_uom,
    planned_pm_qty = EXCLUDED.planned_pm_qty,
    issued_pm_qty = EXCLUDED.issued_pm_qty,
    remaining_pm_qty = EXCLUDED.remaining_pm_qty,
    over_issued_qty = EXCLUDED.over_issued_qty,
    is_optional_pm = EXCLUDED.is_optional_pm,
    is_override_pm = EXCLUDED.is_override_pm,
    pm_blocker_class = EXCLUDED.pm_blocker_class,
    allocation_approx_present = EXCLUDED.allocation_approx_present,
    first_issue_date = EXCLUDED.first_issue_date,
    last_issue_date = EXCLUDED.last_issue_date,
    issue_vouchers = EXCLUDED.issue_vouchers,
    issue_source_keys = EXCLUDED.issue_source_keys,
    stock_qty = EXCLUDED.stock_qty;

  DELETE FROM public.pm_blockers_snapshot_current_month t
  WHERE t.month_start = v_month_start
    AND NOT EXISTS (
      SELECT 1
      FROM pg_temp.tmp_pm_blockers_snapshot_src s
      WHERE s.month_start = t.month_start
        AND s.product_id = t.product_id
        AND s.batch_number = t.batch_number
        AND s.pm_stock_item_id = t.pm_stock_item_id
    );

  -- =========================
  -- RM SOURCE (deduplicated)
  -- =========================
  DROP TABLE IF EXISTS pg_temp.tmp_rm_blockers_snapshot_src;

  DROP TABLE IF EXISTS pg_temp.sasv_rm_raw_stage;
  CREATE TEMP TABLE sasv_rm_raw_stage ON COMMIT DROP AS
    SELECT * FROM public.v_rm_blockers_priority_batches_current_month WHERE month_start = v_month_start;

  CREATE TEMP TABLE tmp_rm_blockers_snapshot_src ON COMMIT DROP AS
  WITH ranked AS (
    SELECT
      month_start,
      priority_rank,
      queue_lane,
      product_id,
      batch_number,
      primary_state,
      stage_rank,
      rm_gate_status,
      rm_pending_lines,
      pm_gate_status,
      total_risk_reduction_units,
      batch_id,
      rm_stock_item_id,
      rm_name,
      rm_uom,
      planned_rm_qty,
      issued_rm_qty,
      remaining_rm_qty,
      over_issued_qty,
      allocation_approx,
      has_unassigned_issues,
      last_issue_voucher_date,
      issue_vouchers,
      rm_trace_path,
      rm_blocker_class,
      is_optional_rm,
      rm_procurement_mode,
      row_number() OVER (
        PARTITION BY
          month_start,
          product_id,
          batch_number,
          rm_stock_item_id,
          rm_blocker_class
        ORDER BY
          last_issue_voucher_date DESC NULLS LAST,
          priority_rank NULLS LAST,
          batch_id DESC NULLS LAST
      ) AS rn
    FROM pg_temp.sasv_rm_raw_stage
    WHERE month_start = v_month_start
  )
  SELECT
    month_start,
    priority_rank,
    queue_lane,
    product_id,
    batch_number,
    primary_state,
    stage_rank,
    rm_gate_status,
    rm_pending_lines,
    pm_gate_status,
    total_risk_reduction_units,
    batch_id,
    rm_stock_item_id,
    rm_name,
    rm_uom,
    planned_rm_qty,
    issued_rm_qty,
    remaining_rm_qty,
    over_issued_qty,
    allocation_approx,
    has_unassigned_issues,
    last_issue_voucher_date,
    issue_vouchers,
    rm_trace_path,
    rm_blocker_class,
    is_optional_rm,
    rm_procurement_mode
  FROM ranked
  WHERE rn = 1;

  INSERT INTO public.rm_blockers_snapshot_current_month (
    month_start,
    priority_rank,
    queue_lane,
    product_id,
    batch_number,
    primary_state,
    stage_rank,
    rm_gate_status,
    rm_pending_lines,
    pm_gate_status,
    total_risk_reduction_units,
    batch_id,
    rm_stock_item_id,
    rm_name,
    rm_uom,
    planned_rm_qty,
    issued_rm_qty,
    remaining_rm_qty,
    over_issued_qty,
    allocation_approx,
    has_unassigned_issues,
    last_issue_voucher_date,
    issue_vouchers,
    rm_trace_path,
    rm_blocker_class,
    is_optional_rm,
    rm_procurement_mode
  )
  SELECT
    month_start,
    priority_rank,
    queue_lane,
    product_id,
    batch_number,
    primary_state,
    stage_rank,
    rm_gate_status,
    rm_pending_lines,
    pm_gate_status,
    total_risk_reduction_units,
    batch_id,
    rm_stock_item_id,
    rm_name,
    rm_uom,
    planned_rm_qty,
    issued_rm_qty,
    remaining_rm_qty,
    over_issued_qty,
    allocation_approx,
    has_unassigned_issues,
    last_issue_voucher_date,
    issue_vouchers,
    rm_trace_path,
    rm_blocker_class,
    is_optional_rm,
    rm_procurement_mode
  FROM pg_temp.tmp_rm_blockers_snapshot_src
  ON CONFLICT (
    month_start,
    product_id,
    batch_number,
    rm_stock_item_id,
    rm_blocker_class
  )
  DO UPDATE SET
    priority_rank = EXCLUDED.priority_rank,
    queue_lane = EXCLUDED.queue_lane,
    primary_state = EXCLUDED.primary_state,
    stage_rank = EXCLUDED.stage_rank,
    rm_gate_status = EXCLUDED.rm_gate_status,
    rm_pending_lines = EXCLUDED.rm_pending_lines,
    pm_gate_status = EXCLUDED.pm_gate_status,
    total_risk_reduction_units = EXCLUDED.total_risk_reduction_units,
    batch_id = EXCLUDED.batch_id,
    rm_name = EXCLUDED.rm_name,
    rm_uom = EXCLUDED.rm_uom,
    planned_rm_qty = EXCLUDED.planned_rm_qty,
    issued_rm_qty = EXCLUDED.issued_rm_qty,
    remaining_rm_qty = EXCLUDED.remaining_rm_qty,
    over_issued_qty = EXCLUDED.over_issued_qty,
    allocation_approx = EXCLUDED.allocation_approx,
    has_unassigned_issues = EXCLUDED.has_unassigned_issues,
    last_issue_voucher_date = EXCLUDED.last_issue_voucher_date,
    issue_vouchers = EXCLUDED.issue_vouchers,
    rm_trace_path = EXCLUDED.rm_trace_path,
    is_optional_rm = EXCLUDED.is_optional_rm,
    rm_procurement_mode = EXCLUDED.rm_procurement_mode;

  DELETE FROM public.rm_blockers_snapshot_current_month t
  WHERE t.month_start = v_month_start
    AND NOT EXISTS (
      SELECT 1
      FROM pg_temp.tmp_rm_blockers_snapshot_src s
      WHERE s.month_start = t.month_start
        AND s.product_id = t.product_id
        AND s.batch_number = t.batch_number
        AND s.rm_stock_item_id = t.rm_stock_item_id
        AND s.rm_blocker_class = t.rm_blocker_class
    );

  -- =========================
  -- ACTION PRIORITY SNAPSHOTS
  -- =========================

  DELETE FROM public.pm_issue_priority_snapshot_current_month
  WHERE month_start = v_month_start;

  IF md5(pg_get_viewdef('public.v_pm_issue_priority_current_month'::regclass,true)) = '3a3a42ccaf67aba7f2f91c674aac8420' THEN
    INSERT INTO public.pm_issue_priority_snapshot_current_month
    SELECT * FROM (WITH params AS (
         SELECT date_trunc('month'::text, CURRENT_DATE::timestamp with time zone)::date AS month_start
        ), blockers AS (
         SELECT pg_temp.sasv_pm_raw_stage.month_start,
            pg_temp.sasv_pm_raw_stage.priority_rank,
            pg_temp.sasv_pm_raw_stage.queue_lane,
            pg_temp.sasv_pm_raw_stage.product_id,
            pg_temp.sasv_pm_raw_stage.batch_number,
            pg_temp.sasv_pm_raw_stage.primary_state,
            pg_temp.sasv_pm_raw_stage.pm_gate_status,
            pg_temp.sasv_pm_raw_stage.stage_rank,
            pg_temp.sasv_pm_raw_stage.total_risk_reduction_units,
            pg_temp.sasv_pm_raw_stage.top_region,
            pg_temp.sasv_pm_raw_stage.top_sku_id,
            pg_temp.sasv_pm_raw_stage.top_risk_reduction_units,
            pg_temp.sasv_pm_raw_stage.pm_stock_item_id,
            pg_temp.sasv_pm_raw_stage.pm_name,
            pg_temp.sasv_pm_raw_stage.pm_uom,
            pg_temp.sasv_pm_raw_stage.planned_pm_qty,
            pg_temp.sasv_pm_raw_stage.issued_pm_qty,
            pg_temp.sasv_pm_raw_stage.remaining_pm_qty,
            pg_temp.sasv_pm_raw_stage.over_issued_qty,
            pg_temp.sasv_pm_raw_stage.is_optional_pm,
            pg_temp.sasv_pm_raw_stage.is_override_pm,
            pg_temp.sasv_pm_raw_stage.pm_blocker_class,
            pg_temp.sasv_pm_raw_stage.allocation_approx_present,
            pg_temp.sasv_pm_raw_stage.first_issue_date,
            pg_temp.sasv_pm_raw_stage.last_issue_date,
            pg_temp.sasv_pm_raw_stage.issue_vouchers,
            pg_temp.sasv_pm_raw_stage.issue_source_keys
           FROM pg_temp.sasv_pm_raw_stage
          WHERE pg_temp.sasv_pm_raw_stage.month_start = (( SELECT params.month_start
                   FROM params))
        )
 SELECT month_start,
    pm_stock_item_id,
    pm_name,
    pm_uom,
    count(DISTINCT (product_id::text || '|'::text) || batch_number) AS blocked_batch_count,
    sum(remaining_pm_qty) AS total_remaining_pm_qty,
    sum(total_risk_reduction_units) AS total_risk_unlocked_units,
    sum(total_risk_reduction_units) / NULLIF(sum(remaining_pm_qty), 0::numeric) AS risk_per_pm_qty
   FROM blockers
  WHERE COALESCE(remaining_pm_qty, 0::numeric) > 0::numeric
  GROUP BY month_start, pm_stock_item_id, pm_name, pm_uom) s WHERE month_start = v_month_start;
  ELSE
  INSERT INTO public.pm_issue_priority_snapshot_current_month
  SELECT *
  FROM public.v_pm_issue_priority_current_month
  WHERE month_start = v_month_start;
  END IF;


  DELETE FROM public.rm_issue_priority_snapshot_current_month
  WHERE month_start = v_month_start;

  IF md5(pg_get_viewdef('public.v_rm_issue_priority_current_month'::regclass,true)) = 'c4b368d91d2e18d3ac8afeb9c2993ba2' THEN
    INSERT INTO public.rm_issue_priority_snapshot_current_month
    SELECT * FROM (WITH params AS (
         SELECT date_trunc('month'::text, CURRENT_DATE::timestamp with time zone)::date AS month_start
        ), shortage_lines AS (
         SELECT b.month_start,
            b.product_id,
            b.batch_number,
            b.rm_stock_item_id,
            b.rm_name,
            b.rm_uom,
            b.remaining_rm_qty,
            b.total_risk_reduction_units
           FROM pg_temp.sasv_rm_raw_stage b
          WHERE b.month_start = (( SELECT params.month_start
                   FROM params)) AND b.rm_blocker_class = 'RM_SHORTAGE'::text AND COALESCE(b.remaining_rm_qty, 0::numeric) > 0::numeric
        ), batch_shortage_counts AS (
         SELECT s.month_start,
            s.product_id,
            s.batch_number,
            count(*) AS rm_shortage_line_count
           FROM shortage_lines s
          GROUP BY s.month_start, s.product_id, s.batch_number
        ), scored AS (
         SELECT l.month_start,
            l.rm_stock_item_id,
            l.rm_name,
            l.rm_uom,
            l.product_id,
            l.batch_number,
            l.remaining_rm_qty,
            l.total_risk_reduction_units,
            c.rm_shortage_line_count,
            l.total_risk_reduction_units / NULLIF(c.rm_shortage_line_count::numeric, 0::numeric) AS risk_share_units
           FROM shortage_lines l
             JOIN batch_shortage_counts c ON c.month_start = l.month_start AND c.product_id = l.product_id AND c.batch_number = l.batch_number
        )
 SELECT month_start,
    rm_stock_item_id,
    rm_name,
    rm_uom,
    count(DISTINCT ROW(product_id, batch_number)) AS blocked_batch_count,
    sum(remaining_rm_qty) AS total_remaining_rm_qty,
    sum(risk_share_units) AS total_risk_share_units,
    sum(risk_share_units) / NULLIF(sum(remaining_rm_qty), 0::numeric) AS risk_share_per_rm_qty
   FROM scored
  GROUP BY month_start, rm_stock_item_id, rm_name, rm_uom) s WHERE month_start = v_month_start;
  ELSE
  INSERT INTO public.rm_issue_priority_snapshot_current_month
  SELECT *
  FROM public.v_rm_issue_priority_current_month
  WHERE month_start = v_month_start;
  END IF;


  DELETE FROM public.rm_unassigned_issues_snapshot_current_month
  WHERE month_start = v_month_start;

  IF md5(pg_get_viewdef('public.v_rm_unassigned_issues_current_month'::regclass,true)) = 'e22ed0b108e785b969583d1f65e83818' THEN
    INSERT INTO public.rm_unassigned_issues_snapshot_current_month
    SELECT * FROM (WITH params AS (
         SELECT date_trunc('month'::text, CURRENT_DATE::timestamp with time zone)::date AS month_start
        )
 SELECT month_start,
    rm_stock_item_id,
    max(rm_name) AS rm_name,
    max(rm_uom) AS rm_uom,
    count(DISTINCT ROW(product_id, batch_number)) AS affected_batches,
    sum(COALESCE(total_risk_reduction_units, 0::numeric)) AS total_risk_locked_units,
    max(last_issue_voucher_date) AS last_issue_voucher_date
   FROM pg_temp.sasv_rm_raw_stage b
  WHERE month_start = (( SELECT params.month_start
           FROM params)) AND rm_blocker_class = 'RM_UNASSIGNED_ISSUE'::text
  GROUP BY month_start, rm_stock_item_id) s WHERE month_start = v_month_start;
  ELSE
  INSERT INTO public.rm_unassigned_issues_snapshot_current_month
  SELECT *
  FROM public.v_rm_unassigned_issues_current_month
  WHERE month_start = v_month_start;
  END IF;

END;
$function$
;

CREATE OR REPLACE FUNCTION public.refresh_execution_gate_snapshots_current_month(p_month_start date DEFAULT (date_trunc('month'::text, (CURRENT_DATE)::timestamp with time zone))::date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_now timestamptz := now();
  v_lock_ok boolean;
  v_prev_lt text;
BEGIN
  -- Prevent overlapping runs of the same function
  v_lock_ok := pg_try_advisory_xact_lock(hashtext('public.refresh_execution_gate_snapshots_current_month'));

  IF NOT v_lock_ok THEN
    RAISE NOTICE 'refresh_execution_gate_snapshots_current_month skipped because a previous run is still active';
    RETURN;
  END IF;

  -- Shared publication lock: both jobs write the same three aggregate tables. Always taken
  -- AFTER the function's own try-lock and BEFORE any source staging, so a waiter recomputes from
  -- fresh state after the other writer commits. Fixed ordering => no deadlock. Bounded wait.
  v_prev_lt := current_setting('lock_timeout');
  PERFORM set_config('lock_timeout','60s',true);
  PERFORM pg_advisory_xact_lock(hashtext('sasv.blocker_aggregate_publication'));
  PERFORM set_config('lock_timeout',v_prev_lt,true);


  -- =========================
  -- PM snapshot source
  -- =========================
  DROP TABLE IF EXISTS pg_temp.tmp_pm_issue_priority_snapshot_current_month;

  CREATE TEMP TABLE tmp_pm_issue_priority_snapshot_current_month ON COMMIT DROP AS
  SELECT
    month_start,
    pm_stock_item_id,
    pm_name,
    pm_uom,
    blocked_batch_count,
    total_remaining_pm_qty,
    total_risk_unlocked_units,
    risk_per_pm_qty
  FROM public.v_pm_issue_priority_current_month
  WHERE month_start = p_month_start;

  INSERT INTO public.pm_issue_priority_snapshot_current_month (
    month_start,
    pm_stock_item_id,
    pm_name,
    pm_uom,
    blocked_batch_count,
    total_remaining_pm_qty,
    total_risk_unlocked_units,
    risk_per_pm_qty,
    refreshed_at
  )
  SELECT
    month_start,
    pm_stock_item_id,
    pm_name,
    pm_uom,
    blocked_batch_count,
    total_remaining_pm_qty,
    total_risk_unlocked_units,
    risk_per_pm_qty,
    v_now
  FROM pg_temp.tmp_pm_issue_priority_snapshot_current_month
  ON CONFLICT (month_start, pm_stock_item_id)
  DO UPDATE SET
    pm_name = EXCLUDED.pm_name,
    pm_uom = EXCLUDED.pm_uom,
    blocked_batch_count = EXCLUDED.blocked_batch_count,
    total_remaining_pm_qty = EXCLUDED.total_remaining_pm_qty,
    total_risk_unlocked_units = EXCLUDED.total_risk_unlocked_units,
    risk_per_pm_qty = EXCLUDED.risk_per_pm_qty,
    refreshed_at = EXCLUDED.refreshed_at;

  DELETE FROM public.pm_issue_priority_snapshot_current_month t
  WHERE t.month_start = p_month_start
    AND NOT EXISTS (
      SELECT 1
      FROM pg_temp.tmp_pm_issue_priority_snapshot_current_month s
      WHERE s.month_start = t.month_start
        AND s.pm_stock_item_id = t.pm_stock_item_id
    );

  -- =========================
  -- RM snapshot source
  -- =========================
  -- Stage RM only if both aggregate definitions are unchanged and current month applies.
  DROP TABLE IF EXISTS pg_temp.sasv_gate_rm_raw_stage;
  IF p_month_start = date_trunc('month',current_date)::date AND md5(pg_get_viewdef('public.v_rm_issue_priority_current_month'::regclass,true)) = 'c4b368d91d2e18d3ac8afeb9c2993ba2' AND md5(pg_get_viewdef('public.v_rm_unassigned_issues_current_month'::regclass,true)) = 'e22ed0b108e785b969583d1f65e83818' THEN
    CREATE TEMP TABLE sasv_gate_rm_raw_stage ON COMMIT DROP AS
      SELECT * FROM public.v_rm_blockers_priority_batches_current_month WHERE month_start = p_month_start;
  END IF;
  DROP TABLE IF EXISTS pg_temp.tmp_rm_issue_priority_snapshot_current_month;

  IF p_month_start = date_trunc('month',current_date)::date AND md5(pg_get_viewdef('public.v_rm_issue_priority_current_month'::regclass,true)) = 'c4b368d91d2e18d3ac8afeb9c2993ba2' AND md5(pg_get_viewdef('public.v_rm_unassigned_issues_current_month'::regclass,true)) = 'e22ed0b108e785b969583d1f65e83818' THEN
  CREATE TEMP TABLE tmp_rm_issue_priority_snapshot_current_month ON COMMIT DROP AS
  SELECT
    month_start,
    rm_stock_item_id,
    rm_name,
    rm_uom,
    blocked_batch_count,
    total_remaining_rm_qty,
    total_risk_share_units,
    risk_share_per_rm_qty
  FROM (WITH params AS (
         SELECT date_trunc('month'::text, CURRENT_DATE::timestamp with time zone)::date AS month_start
        ), shortage_lines AS (
         SELECT b.month_start,
            b.product_id,
            b.batch_number,
            b.rm_stock_item_id,
            b.rm_name,
            b.rm_uom,
            b.remaining_rm_qty,
            b.total_risk_reduction_units
           FROM pg_temp.sasv_gate_rm_raw_stage b
          WHERE b.month_start = (( SELECT params.month_start
                   FROM params)) AND b.rm_blocker_class = 'RM_SHORTAGE'::text AND COALESCE(b.remaining_rm_qty, 0::numeric) > 0::numeric
        ), batch_shortage_counts AS (
         SELECT s.month_start,
            s.product_id,
            s.batch_number,
            count(*) AS rm_shortage_line_count
           FROM shortage_lines s
          GROUP BY s.month_start, s.product_id, s.batch_number
        ), scored AS (
         SELECT l.month_start,
            l.rm_stock_item_id,
            l.rm_name,
            l.rm_uom,
            l.product_id,
            l.batch_number,
            l.remaining_rm_qty,
            l.total_risk_reduction_units,
            c.rm_shortage_line_count,
            l.total_risk_reduction_units / NULLIF(c.rm_shortage_line_count::numeric, 0::numeric) AS risk_share_units
           FROM shortage_lines l
             JOIN batch_shortage_counts c ON c.month_start = l.month_start AND c.product_id = l.product_id AND c.batch_number = l.batch_number
        )
 SELECT month_start,
    rm_stock_item_id,
    rm_name,
    rm_uom,
    count(DISTINCT ROW(product_id, batch_number)) AS blocked_batch_count,
    sum(remaining_rm_qty) AS total_remaining_rm_qty,
    sum(risk_share_units) AS total_risk_share_units,
    sum(risk_share_units) / NULLIF(sum(remaining_rm_qty), 0::numeric) AS risk_share_per_rm_qty
   FROM scored
  GROUP BY month_start, rm_stock_item_id, rm_name, rm_uom) s
  WHERE month_start = p_month_start;
  ELSE
  CREATE TEMP TABLE tmp_rm_issue_priority_snapshot_current_month ON COMMIT DROP AS
  SELECT
    month_start,
    rm_stock_item_id,
    rm_name,
    rm_uom,
    blocked_batch_count,
    total_remaining_rm_qty,
    total_risk_share_units,
    risk_share_per_rm_qty
  FROM public.v_rm_issue_priority_current_month
  WHERE month_start = p_month_start;
  END IF;

  INSERT INTO public.rm_issue_priority_snapshot_current_month (
    month_start,
    rm_stock_item_id,
    rm_name,
    rm_uom,
    blocked_batch_count,
    total_remaining_rm_qty,
    total_risk_share_units,
    risk_share_per_rm_qty,
    refreshed_at
  )
  SELECT
    month_start,
    rm_stock_item_id,
    rm_name,
    rm_uom,
    blocked_batch_count,
    total_remaining_rm_qty,
    total_risk_share_units,
    risk_share_per_rm_qty,
    v_now
  FROM pg_temp.tmp_rm_issue_priority_snapshot_current_month
  ON CONFLICT (month_start, rm_stock_item_id)
  DO UPDATE SET
    rm_name = EXCLUDED.rm_name,
    rm_uom = EXCLUDED.rm_uom,
    blocked_batch_count = EXCLUDED.blocked_batch_count,
    total_remaining_rm_qty = EXCLUDED.total_remaining_rm_qty,
    total_risk_share_units = EXCLUDED.total_risk_share_units,
    risk_share_per_rm_qty = EXCLUDED.risk_share_per_rm_qty,
    refreshed_at = EXCLUDED.refreshed_at;

  DELETE FROM public.rm_issue_priority_snapshot_current_month t
  WHERE t.month_start = p_month_start
    AND NOT EXISTS (
      SELECT 1
      FROM pg_temp.tmp_rm_issue_priority_snapshot_current_month s
      WHERE s.month_start = t.month_start
        AND s.rm_stock_item_id = t.rm_stock_item_id
    );

  -- =========================
  -- RM unassigned snapshot source
  -- =========================
  DROP TABLE IF EXISTS pg_temp.tmp_rm_unassigned_issues_snapshot_current_month;

  IF p_month_start = date_trunc('month',current_date)::date AND md5(pg_get_viewdef('public.v_rm_issue_priority_current_month'::regclass,true)) = 'c4b368d91d2e18d3ac8afeb9c2993ba2' AND md5(pg_get_viewdef('public.v_rm_unassigned_issues_current_month'::regclass,true)) = 'e22ed0b108e785b969583d1f65e83818' THEN
  CREATE TEMP TABLE tmp_rm_unassigned_issues_snapshot_current_month ON COMMIT DROP AS
  SELECT
    month_start,
    rm_stock_item_id,
    rm_name,
    rm_uom,
    affected_batches,
    total_risk_locked_units,
    last_issue_voucher_date
  FROM (WITH params AS (
         SELECT date_trunc('month'::text, CURRENT_DATE::timestamp with time zone)::date AS month_start
        )
 SELECT month_start,
    rm_stock_item_id,
    max(rm_name) AS rm_name,
    max(rm_uom) AS rm_uom,
    count(DISTINCT ROW(product_id, batch_number)) AS affected_batches,
    sum(COALESCE(total_risk_reduction_units, 0::numeric)) AS total_risk_locked_units,
    max(last_issue_voucher_date) AS last_issue_voucher_date
   FROM pg_temp.sasv_gate_rm_raw_stage b
  WHERE month_start = (( SELECT params.month_start
           FROM params)) AND rm_blocker_class = 'RM_UNASSIGNED_ISSUE'::text
  GROUP BY month_start, rm_stock_item_id) s
  WHERE month_start = p_month_start;
  ELSE
  CREATE TEMP TABLE tmp_rm_unassigned_issues_snapshot_current_month ON COMMIT DROP AS
  SELECT
    month_start,
    rm_stock_item_id,
    rm_name,
    rm_uom,
    affected_batches,
    total_risk_locked_units,
    last_issue_voucher_date
  FROM public.v_rm_unassigned_issues_current_month
  WHERE month_start = p_month_start;
  END IF;

  INSERT INTO public.rm_unassigned_issues_snapshot_current_month (
    month_start,
    rm_stock_item_id,
    rm_name,
    rm_uom,
    affected_batches,
    total_risk_locked_units,
    last_issue_voucher_date,
    refreshed_at
  )
  SELECT
    month_start,
    rm_stock_item_id,
    rm_name,
    rm_uom,
    affected_batches,
    total_risk_locked_units,
    last_issue_voucher_date,
    v_now
  FROM pg_temp.tmp_rm_unassigned_issues_snapshot_current_month
  ON CONFLICT (month_start, rm_stock_item_id)
  DO UPDATE SET
    rm_name = EXCLUDED.rm_name,
    rm_uom = EXCLUDED.rm_uom,
    affected_batches = EXCLUDED.affected_batches,
    total_risk_locked_units = EXCLUDED.total_risk_locked_units,
    last_issue_voucher_date = EXCLUDED.last_issue_voucher_date,
    refreshed_at = EXCLUDED.refreshed_at;

  DELETE FROM public.rm_unassigned_issues_snapshot_current_month t
  WHERE t.month_start = p_month_start
    AND NOT EXISTS (
      SELECT 1
      FROM pg_temp.tmp_rm_unassigned_issues_snapshot_current_month s
      WHERE s.month_start = t.month_start
        AND s.rm_stock_item_id = t.rm_stock_item_id
    );

END;
$function$
;

-- Postimage assertion: attributes must be exactly the preimage attributes.
DO $post$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid='public.refresh_blocker_snapshots_current_month()'::regprocedure
        AND NOT prosecdef AND prorettype='void'::regtype AND pg_get_userbyid(proowner)='postgres'
        AND proconfig=ARRAY['search_path=pg_catalog, public, public, pg_temp']) THEN RAISE EXCEPTION 'postimage mismatch: job40 attributes'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid='public.refresh_execution_gate_snapshots_current_month(date)'::regprocedure
        AND prosecdef AND prorettype='void'::regtype AND pg_get_userbyid(proowner)='postgres'
        AND proconfig=ARRAY['search_path=pg_catalog, public, pg_temp']) THEN RAISE EXCEPTION 'postimage mismatch: job41 attributes'; END IF;
END $post$;
