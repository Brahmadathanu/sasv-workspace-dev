-- Review and verify postimage before rollback; original definitions captured 20 Dec 2026.
SET LOCAL lock_timeout='2s';
CREATE OR REPLACE FUNCTION public.refresh_execution_gate_snapshots_current_month(p_month_start date DEFAULT (date_trunc('month'::text, (CURRENT_DATE)::timestamp with time zone))::date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_now timestamptz := now();
  v_lock_ok boolean;
BEGIN
  -- Prevent overlapping runs of the same function
  v_lock_ok := pg_try_advisory_lock(hashtext('public.refresh_execution_gate_snapshots_current_month'));

  IF NOT v_lock_ok THEN
    RAISE NOTICE 'refresh_execution_gate_snapshots_current_month skipped because a previous run is still active';
    RETURN;
  END IF;

  -- =========================
  -- PM snapshot source
  -- =========================
  DROP TABLE IF EXISTS tmp_pm_issue_priority_snapshot_current_month;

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
  FROM tmp_pm_issue_priority_snapshot_current_month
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
      FROM tmp_pm_issue_priority_snapshot_current_month s
      WHERE s.month_start = t.month_start
        AND s.pm_stock_item_id = t.pm_stock_item_id
    );

  -- =========================
  -- RM snapshot source
  -- =========================
  DROP TABLE IF EXISTS tmp_rm_issue_priority_snapshot_current_month;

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
  FROM tmp_rm_issue_priority_snapshot_current_month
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
      FROM tmp_rm_issue_priority_snapshot_current_month s
      WHERE s.month_start = t.month_start
        AND s.rm_stock_item_id = t.rm_stock_item_id
    );

  -- =========================
  -- RM unassigned snapshot source
  -- =========================
  DROP TABLE IF EXISTS tmp_rm_unassigned_issues_snapshot_current_month;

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
  FROM tmp_rm_unassigned_issues_snapshot_current_month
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
      FROM tmp_rm_unassigned_issues_snapshot_current_month s
      WHERE s.month_start = t.month_start
        AND s.rm_stock_item_id = t.rm_stock_item_id
    );

  PERFORM pg_advisory_unlock(hashtext('public.refresh_execution_gate_snapshots_current_month'));

EXCEPTION
  WHEN OTHERS THEN
    PERFORM pg_advisory_unlock(hashtext('public.refresh_execution_gate_snapshots_current_month'));
    RAISE;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.refresh_blocker_snapshots_current_month()
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
DECLARE
  v_month_start date := date_trunc('month', current_date)::date;
  v_lock_ok boolean;
BEGIN
  v_lock_ok := pg_try_advisory_lock(hashtext('refresh_blocker_snapshots_current_month'));

  IF NOT v_lock_ok THEN
    RETURN;
  END IF;

  -- =========================
  -- PM SOURCE (deduplicated)
  -- =========================
  DROP TABLE IF EXISTS tmp_pm_blockers_snapshot_src;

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
    FROM public.v_pm_blockers_priority_batches_current_month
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
  FROM tmp_pm_blockers_snapshot_src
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
      FROM tmp_pm_blockers_snapshot_src s
      WHERE s.month_start = t.month_start
        AND s.product_id = t.product_id
        AND s.batch_number = t.batch_number
        AND s.pm_stock_item_id = t.pm_stock_item_id
    );

  -- =========================
  -- RM SOURCE (deduplicated)
  -- =========================
  DROP TABLE IF EXISTS tmp_rm_blockers_snapshot_src;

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
    FROM public.v_rm_blockers_priority_batches_current_month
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
  FROM tmp_rm_blockers_snapshot_src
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
      FROM tmp_rm_blockers_snapshot_src s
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

  INSERT INTO public.pm_issue_priority_snapshot_current_month
  SELECT *
  FROM public.v_pm_issue_priority_current_month
  WHERE month_start = v_month_start;


  DELETE FROM public.rm_issue_priority_snapshot_current_month
  WHERE month_start = v_month_start;

  INSERT INTO public.rm_issue_priority_snapshot_current_month
  SELECT *
  FROM public.v_rm_issue_priority_current_month
  WHERE month_start = v_month_start;


  DELETE FROM public.rm_unassigned_issues_snapshot_current_month
  WHERE month_start = v_month_start;

  INSERT INTO public.rm_unassigned_issues_snapshot_current_month
  SELECT *
  FROM public.v_rm_unassigned_issues_current_month
  WHERE month_start = v_month_start;

  PERFORM pg_advisory_unlock(hashtext('refresh_blocker_snapshots_current_month'));

EXCEPTION
  WHEN OTHERS THEN
    PERFORM pg_advisory_unlock(hashtext('refresh_blocker_snapshots_current_month'));
    RAISE;
END;
$function$
;
