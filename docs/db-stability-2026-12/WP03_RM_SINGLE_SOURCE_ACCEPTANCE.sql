-- Read-only relational parity on one live raw sample, not full function/runtime certification.
WITH raw AS MATERIALIZED (SELECT * FROM public.v_rm_blockers_priority_batches_current_month WHERE month_start=date_trunc('month',current_date)::date), original_priority AS ( WITH params AS (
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
           FROM raw b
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
  GROUP BY month_start, rm_stock_item_id, rm_name, rm_uom), original_unassigned AS ( WITH params AS (
         SELECT date_trunc('month'::text, CURRENT_DATE::timestamp with time zone)::date AS month_start
        )
 SELECT month_start,
    rm_stock_item_id,
    max(rm_name) AS rm_name,
    max(rm_uom) AS rm_uom,
    count(DISTINCT ROW(product_id, batch_number)) AS affected_batches,
    sum(COALESCE(total_risk_reduction_units, 0::numeric)) AS total_risk_locked_units,
    max(last_issue_voucher_date) AS last_issue_voucher_date
   FROM raw b
  WHERE month_start = (( SELECT params.month_start
           FROM params)) AND rm_blocker_class = 'RM_UNASSIGNED_ISSUE'::text
  GROUP BY month_start, rm_stock_item_id), shortage AS (select *,count(*) over(partition by month_start,product_id,batch_number) n from raw where rm_blocker_class='RM_SHORTAGE' and coalesce(remaining_rm_qty,0)>0), candidate_priority AS (select month_start,rm_stock_item_id,rm_name,rm_uom,count(distinct row(product_id,batch_number)) blocked_batch_count,sum(remaining_rm_qty) total_remaining_rm_qty,sum(total_risk_reduction_units/nullif(n::numeric,0)) total_risk_share_units,sum(total_risk_reduction_units/nullif(n::numeric,0))/nullif(sum(remaining_rm_qty),0) risk_share_per_rm_qty from shortage where product_id is not null and batch_number is not null group by 1,2,3,4), candidate_unassigned AS (select month_start,rm_stock_item_id,max(rm_name),max(rm_uom),count(distinct row(product_id,batch_number)),sum(coalesce(total_risk_reduction_units,0)),max(last_issue_voucher_date) from raw where rm_blocker_class='RM_UNASSIGNED_ISSUE' group by 1,2), pd AS ((select * from original_priority except all select * from candidate_priority) union all (select * from candidate_priority except all select * from original_priority)), ud AS ((select * from original_unassigned except all select * from candidate_unassigned) union all (select * from candidate_unassigned except all select * from original_unassigned)) select (select count(*) from raw) raw_rows,(select count(*) from original_priority) priority_rows,(select count(*) from original_unassigned) unassigned_rows,(select count(*) from pd) priority_differences,(select count(*) from ud) unassigned_differences;