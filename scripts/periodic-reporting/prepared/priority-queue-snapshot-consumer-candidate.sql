-- Candidate only: queue allocation evidence, never current physically confirmed readiness.
-- Unknown gates remain NULL; queue scope is unchanged. No cron/ACL changes.
CREATE OR REPLACE FUNCTION public.refresh_priority_queue_snapshot()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_month date := date_trunc('month', now())::date;
begin
  perform set_config('statement_timeout', '10min', true);

  delete from public.priority_queue_snapshot_current_month
  where month_start = v_month;

  insert into public.priority_queue_snapshot_current_month (
    month_start,
    product_id,
    product_name,
    batch_number,
    primary_state,
    expected_output_base_qty,
    transferred_out_base_qty,
    in_system_base_qty_est,
    pm_gate_status,
    pending_pm_lines,
    has_mandatory_pm_pending,
    has_label_or_override_pending,
    pm_issue_completion_ratio,
    rm_gate_status,
    rm_pending_lines,
    rm_issue_completion_ratio,
    has_unassigned_rm_issues,
    candidate_supply_base_qty,
    is_pm_ok,
    is_pm_blocked,
    is_rm_ok_for_stage,
    total_risk_reduction_units,
    top_region,
    top_sku_id,
    top_sku_label,
    top_risk_reduction_units,
    stage_rank,
    queue_lane,
    time_sensitivity_score,
    time_sensitivity_reason,
    supply_continuity_score,
    supply_continuity_reason,
    priority_rank_v3,
    priority_rank_v4,
    rm_gate_status_display,
    batch_size_declared,
    batch_uom,
    fg_bulk_on_hand_base_qty,
    bottled_on_hand_units,
    bottled_on_hand_base_qty,
    rm_supply_tier,
    rm_ready_shortage_qty,
    rm_receiving_cover_qty,
    rm_shortage_after_receiving_qty
  )
  with src as materialized (
    select * from public.mv_production_priority_queue_current_month where month_start=v_month
  ), rm_plan as materialized (
    select m.product_id,m.batch_number,m.rm_stock_item_id,count(*) n,
      min(m.rm_uom) uom,min(m.planned_rm_qty) planned,min(m.issued_rm_qty) issued,
      min(m.remaining_rm_qty) remaining,
      bool_or(m.has_unassigned_issues is distinct from false or m.allocation_approx is distinct from false
        or m.issued_rm_qty is null or m.issued_rm_qty<0 or m.remaining_rm_qty is null or m.remaining_rm_qty<0 or nullif(btrim(m.rm_uom),'') is null or m.over_issued_qty>0) issue_review,
      bool_or(m.is_optional_rm is null or m.rm_procurement_mode is distinct from 'stock_required' or m.planned_rm_qty is null or m.planned_rm_qty<0) requirement_review
    from public.v_mrp_rm_by_batch m
    join src s using(product_id,batch_number)
    where s.primary_state in ('NOT_INITIATED','WIP','MIXED')
      and m.is_optional_rm is distinct from true and m.rm_procurement_mode is distinct from 'jit_procured'
      and (m.planned_rm_qty is distinct from 0 or m.has_unassigned_issues is distinct from false)
    group by 1,2,3
  ), rm_res as (
    select r.product_id,r.batch_number,r.rm_stock_item_id,count(*) n,min(r.primary_state) stage,
      min(r.rm_uom) uom,min(r.planned_rm_qty) planned,min(r.issued_rm_qty) issued,
      min(r.required_from_stock_qty) required,min(r.stock_qty_current) stock,
      min(r.uncovered_qty) uncovered,min(r.higher_priority_required_qty) higher
    from public.rm_reservation_snapshot_current_month r where r.month_start=v_month group by 1,2,3
  ), rm_lines as (
    select p.*, t.rm_status_class, t.shortage_after_ready_qty, t.shortage_after_receiving_qty,
      case when p.n<>1 or p.issue_review or p.requirement_review then 'REVIEW'
           when p.remaining=0 then 'COVERED'
           when r.n is distinct from 1 or r.stage is distinct from s.primary_state
             or r.uom is distinct from p.uom or r.planned is distinct from p.planned
             or r.issued is distinct from p.issued or r.required is distinct from p.remaining
             or t.rm_stock_item_id is null or t.rm_uom is distinct from r.uom
             or t.planned_rm_qty is distinct from p.planned or t.issued_rm_qty is distinct from p.issued
             or r.stock is null or r.stock<0 or r.uncovered is null or r.uncovered<0
             or t.stock_qty is distinct from r.stock or t.uncovered_qty is distinct from r.uncovered
             or t.higher_priority_required_qty is distinct from coalesce(r.higher,0)
             or t.required_from_stock_qty is distinct from r.required
             or t.shortage_after_ready_qty is null or t.shortage_after_receiving_qty is null then 'REVIEW'
           when t.rm_status_class='BLOCKING_SHORTAGE' and t.shortage_after_receiving_qty>0 then 'BLOCKED'
           when t.rm_status_class='RECEIVING_BACKED' and t.shortage_after_ready_qty>0 and t.shortage_after_receiving_qty=0 then 'RECEIVING'
           when t.rm_status_class='SUFFICIENT_STOCK_REQUIRED' and t.shortage_after_ready_qty=0 and t.shortage_after_receiving_qty=0 then 'COVERED'
           else 'REVIEW' end line_state
    from rm_plan p join src s using(product_id,batch_number)
    left join rm_res r using(product_id,batch_number,rm_stock_item_id)
    left join public.rm_status_snapshot_current_month t on t.month_start=v_month and t.product_id=p.product_id
      and t.batch_number=p.batch_number and t.rm_stock_item_id=p.rm_stock_item_id
  ), rm_agg as (
    select product_id,batch_number,count(*) filter(where line_state='BLOCKED') pending,
      bool_or(line_state='REVIEW') review,bool_or(line_state='BLOCKED') blocked,
      bool_or(line_state='RECEIVING') receiving,bool_or(issue_review or rm_status_class='UNASSIGNED_ISSUE') issue_review,
      case when count(distinct lower(trim(uom)))=1 and bool_and(uom is not null and line_state<>'REVIEW') then
        sum(case when remaining=0 then 0 else shortage_after_ready_qty end) end ready_shortage,
      case when count(distinct lower(trim(uom)))=1 and bool_and(uom is not null and line_state<>'REVIEW') then
        sum(case when remaining=0 then 0 else shortage_after_ready_qty-shortage_after_receiving_qty end) end receiving_cover,
      case when count(distinct lower(trim(uom)))=1 and bool_and(uom is not null and line_state<>'REVIEW') then
        sum(case when remaining=0 then 0 else shortage_after_receiving_qty end) end receiving_shortage
    from rm_lines group by 1,2
  ), pm_plan as materialized (
    select m.product_id,m.batch_number,m.pm_stock_item_id,count(*) n,min(m.primary_state) stage,
      min(m.pm_uom) uom,min(m.planned_pm_qty_issue) planned,min(m.issued_pm_qty) issued,
      min(m.remaining_pm_qty_issue) remaining,bool_or(m.is_override_pm) override,
      bool_or(m.allocation_approx_present is distinct from false or m.issued_pm_qty is null or m.issued_pm_qty<0 or m.remaining_pm_qty_issue is null or m.remaining_pm_qty_issue<0) issue_review,
      bool_or(m.is_optional_pm is null or m.planned_pm_qty_issue is null or m.planned_pm_qty_issue<0) requirement_review
    from public.v_mrp_pm_by_batch_issue_ready m join src s using(product_id,batch_number)
    where m.is_optional_pm is distinct from true and m.planned_pm_qty_issue is distinct from 0 group by 1,2,3
  ), pm_res as (
    select r.product_id,r.batch_number,r.pm_stock_item_id,count(*) n,min(r.primary_state) stage,
      min(r.pm_uom) uom,min(r.planned_pm_qty_issue) planned,min(r.issued_pm_qty) issued,
      min(r.required_from_stock_qty) required,min(r.stock_qty_current) stock,
      min(r.uncovered_qty) uncovered
    from public.pm_reservation_snapshot_current_month r where r.month_start=v_month and r.is_optional_pm is false group by 1,2,3
  ), pm_lines as (
    select p.*,case when p.n<>1 or p.stage is distinct from s.primary_state or nullif(btrim(p.uom),'') is null or p.issue_review or p.requirement_review then 'REVIEW'
      when r.n is distinct from 1 or r.stage is distinct from s.primary_state or r.uom is distinct from p.uom
        or r.planned is distinct from p.planned or r.issued is distinct from p.issued or r.required is distinct from p.remaining
        or t.pm_stock_item_id is null or t.primary_state is distinct from s.primary_state or t.pm_uom is distinct from p.uom
        or t.planned_pm_qty is distinct from p.planned or t.issued_pm_qty is distinct from p.issued
        or r.stock is null or r.stock<0 or r.uncovered<0
        or t.required_from_stock_qty is distinct from r.required or t.stock_qty is distinct from r.stock
        or t.uncovered_qty is distinct from r.uncovered or r.uncovered is null then 'REVIEW'
      when t.pm_status_class in ('BLOCKING_SHORTAGE','LABEL_OR_OVERRIDE_BLOCKING') and r.uncovered>0 then 'BLOCKED'
      when t.pm_status_class='SUFFICIENT_MANDATORY' and r.uncovered=0 then 'COVERED'
      else 'REVIEW' end line_state
    from pm_plan p join src s using(product_id,batch_number)
    left join pm_res r using(product_id,batch_number,pm_stock_item_id)
    left join public.pm_status_snapshot_current_month t on t.month_start=v_month and t.product_id=p.product_id
      and t.batch_number=p.batch_number and t.pm_stock_item_id=p.pm_stock_item_id
  ), pm_agg as (
    select product_id,batch_number,count(*) filter(where line_state='BLOCKED') pending,
      bool_or(line_state='REVIEW') review,bool_or(line_state='BLOCKED') blocked,
      bool_or(line_state='BLOCKED' and override) override_blocked
    from pm_lines group by 1,2
  ), gates as (
    select s.*,a.pending rm_pending,a.issue_review rm_issue_review,a.ready_shortage,a.receiving_cover,a.receiving_shortage,
      p.pending pm_pending,p.override_blocked,
      case when s.primary_state in ('FG_BULK','BOTTLED') then 'RM_OK'
        when a.blocked then 'RM_BLOCKED' when a.review is distinct from false then 'RM_EVIDENCE_REVIEW'
        when a.receiving then 'RM_RECEIVING' else 'RM_OK' end rm_gate,
      case when p.blocked then 'PM_BLOCKED' when p.review is distinct from false then 'PM_EVIDENCE_REVIEW' else 'PM_OK' end pm_gate
    from src s left join rm_agg a using(product_id,batch_number) left join pm_agg p using(product_id,batch_number)
  )
  select s.month_start,s.product_id,s.product_name,s.batch_number,s.primary_state,s.expected_output_base_qty,
    s.transferred_out_base_qty,s.in_system_base_qty_est,
    s.pm_gate,s.pm_pending::integer,
    case when s.pm_gate='PM_EVIDENCE_REVIEW' then null else s.pm_gate='PM_BLOCKED' end,
    case when s.pm_gate='PM_EVIDENCE_REVIEW' then null else s.override_blocked end,
    s.pm_issue_completion_ratio,s.rm_gate,
    case when s.primary_state in ('FG_BULK','BOTTLED') then 0 else s.rm_pending::integer end,
    s.rm_issue_completion_ratio,s.rm_issue_review,s.candidate_supply_base_qty,
    case when s.pm_gate='PM_EVIDENCE_REVIEW' then null else s.pm_gate='PM_OK' end,
    case when s.pm_gate='PM_EVIDENCE_REVIEW' then null else s.pm_gate='PM_BLOCKED' end,
    case when s.rm_gate='RM_EVIDENCE_REVIEW' then null else s.rm_gate in ('RM_OK','RM_RECEIVING') end,
    s.total_risk_reduction_units,s.top_region,s.top_sku_id,s.top_sku_label,s.top_risk_reduction_units,s.stage_rank,
    case when s.rm_gate in ('RM_BLOCKED','RM_EVIDENCE_REVIEW') then 3 when s.pm_gate<>'PM_OK' then 2 else 1 end,
    s.time_sensitivity_score,s.time_sensitivity_reason,s.supply_continuity_score,s.supply_continuity_reason,s.priority_rank_v3,
    (coalesce(s.priority_rank_v4,999999)::numeric*10)+case s.rm_gate when 'RM_BLOCKED' then 9 when 'RM_EVIDENCE_REVIEW' then 9 when 'RM_RECEIVING' then 5 else 0 end,
    case when s.primary_state in ('FG_BULK','BOTTLED') then 'N/A' else s.rm_gate end,
    s.batch_size_declared,s.batch_uom,s.fg_bulk_on_hand_base_qty,s.bottled_on_hand_units,s.bottled_on_hand_base_qty,
    case s.rm_gate when 'RM_BLOCKED' then 2 when 'RM_RECEIVING' then 1 when 'RM_OK' then 0 else null end,
    s.ready_shortage,s.receiving_cover,s.receiving_shortage
  from gates s;
end;
$function$;
