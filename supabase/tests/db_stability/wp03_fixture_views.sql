CREATE VIEW public.v_pm_issue_priority_current_month AS
WITH params AS (
         SELECT date_trunc('month'::text, CURRENT_DATE::timestamp with time zone)::date AS month_start
        ), blockers AS (
         SELECT public.v_pm_blockers_priority_batches_current_month.month_start,
            public.v_pm_blockers_priority_batches_current_month.priority_rank,
            public.v_pm_blockers_priority_batches_current_month.queue_lane,
            public.v_pm_blockers_priority_batches_current_month.product_id,
            public.v_pm_blockers_priority_batches_current_month.batch_number,
            public.v_pm_blockers_priority_batches_current_month.primary_state,
            public.v_pm_blockers_priority_batches_current_month.pm_gate_status,
            public.v_pm_blockers_priority_batches_current_month.stage_rank,
            public.v_pm_blockers_priority_batches_current_month.total_risk_reduction_units,
            public.v_pm_blockers_priority_batches_current_month.top_region,
            public.v_pm_blockers_priority_batches_current_month.top_sku_id,
            public.v_pm_blockers_priority_batches_current_month.top_risk_reduction_units,
            public.v_pm_blockers_priority_batches_current_month.pm_stock_item_id,
            public.v_pm_blockers_priority_batches_current_month.pm_name,
            public.v_pm_blockers_priority_batches_current_month.pm_uom,
            public.v_pm_blockers_priority_batches_current_month.planned_pm_qty,
            public.v_pm_blockers_priority_batches_current_month.issued_pm_qty,
            public.v_pm_blockers_priority_batches_current_month.remaining_pm_qty,
            public.v_pm_blockers_priority_batches_current_month.over_issued_qty,
            public.v_pm_blockers_priority_batches_current_month.is_optional_pm,
            public.v_pm_blockers_priority_batches_current_month.is_override_pm,
            public.v_pm_blockers_priority_batches_current_month.pm_blocker_class,
            public.v_pm_blockers_priority_batches_current_month.allocation_approx_present,
            public.v_pm_blockers_priority_batches_current_month.first_issue_date,
            public.v_pm_blockers_priority_batches_current_month.last_issue_date,
            public.v_pm_blockers_priority_batches_current_month.issue_vouchers,
            public.v_pm_blockers_priority_batches_current_month.issue_source_keys
           FROM public.v_pm_blockers_priority_batches_current_month
          WHERE public.v_pm_blockers_priority_batches_current_month.month_start = (( SELECT params.month_start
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
  GROUP BY month_start, pm_stock_item_id, pm_name, pm_uom;

CREATE VIEW public.v_rm_issue_priority_current_month AS
WITH params AS (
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
           FROM public.v_rm_blockers_priority_batches_current_month b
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
  GROUP BY month_start, rm_stock_item_id, rm_name, rm_uom;

CREATE VIEW public.v_rm_unassigned_issues_current_month AS
WITH params AS (
         SELECT date_trunc('month'::text, CURRENT_DATE::timestamp with time zone)::date AS month_start
        )
 SELECT month_start,
    rm_stock_item_id,
    max(rm_name) AS rm_name,
    max(rm_uom) AS rm_uom,
    count(DISTINCT ROW(product_id, batch_number)) AS affected_batches,
    sum(COALESCE(total_risk_reduction_units, 0::numeric)) AS total_risk_locked_units,
    max(last_issue_voucher_date) AS last_issue_voucher_date
   FROM public.v_rm_blockers_priority_batches_current_month b
  WHERE month_start = (( SELECT params.month_start
           FROM params)) AND rm_blocker_class = 'RM_UNASSIGNED_ISSUE'::text
  GROUP BY month_start, rm_stock_item_id;
