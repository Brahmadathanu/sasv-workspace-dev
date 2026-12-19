SET LOCAL lock_timeout='5s';
-- Candidate only: ADDITIVE evidence contract. The live refresh body is preserved byte-for-byte as
-- refresh_priority_queue_snapshot_legacy() and still writes every legacy column exactly as before, so installed
-- clients (including Electron) read exactly what they read today. This wrapper then fills NEW columns that only
-- updated clients read: unknown gates are REVIEW there, never blocked/ready and never a physical shortage.
-- Queue allocation evidence only, never current physically confirmed readiness. No cron/ACL widening.
ALTER TABLE public.priority_queue_snapshot_current_month
  ADD COLUMN IF NOT EXISTS rm_evidence_state text,
  ADD COLUMN IF NOT EXISTS pm_evidence_state text,
  ADD COLUMN IF NOT EXISTS evidence_lane integer,
  ADD COLUMN IF NOT EXISTS rm_evidence_pending_lines integer,
  ADD COLUMN IF NOT EXISTS pm_evidence_pending_lines integer,
  ADD COLUMN IF NOT EXISTS evidence_contract text;
ALTER FUNCTION public.refresh_priority_queue_snapshot() RENAME TO refresh_priority_queue_snapshot_legacy;
REVOKE ALL ON FUNCTION public.refresh_priority_queue_snapshot_legacy() FROM PUBLIC, anon, authenticated, service_role;
CREATE FUNCTION public.refresh_priority_queue_snapshot()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_month date := date_trunc('month', now())::date;
begin
  perform set_config('statement_timeout', '10min', true);
  perform public.refresh_priority_queue_snapshot_legacy();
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
  update public.priority_queue_snapshot_current_month t set
    rm_evidence_state=case when s.primary_state in ('FG_BULK','BOTTLED') then 'NA' when s.rm_gate='RM_BLOCKED' then 'BLOCKED'
      when s.rm_gate='RM_EVIDENCE_REVIEW' then 'REVIEW' when s.rm_gate='RM_RECEIVING' then 'RECEIVING' else 'CLEAR' end,
    pm_evidence_state=case s.pm_gate when 'PM_BLOCKED' then 'BLOCKED' when 'PM_EVIDENCE_REVIEW' then 'REVIEW' else 'CLEAR' end,
    evidence_lane=case when s.rm_gate in ('RM_BLOCKED','RM_EVIDENCE_REVIEW') then 3 when s.pm_gate<>'PM_OK' then 2 else 1 end,
    rm_evidence_pending_lines=case when s.primary_state in ('FG_BULK','BOTTLED') then 0 else s.rm_pending::integer end,
    pm_evidence_pending_lines=s.pm_pending::integer,
    evidence_contract='GATE_EVIDENCE_V1'
  from gates s
  where t.month_start=v_month and t.product_id=s.product_id and t.batch_number=s.batch_number and t.primary_state=s.primary_state;
end;
$function$;
-- Restore the exact pre-cutover ACL of the public wrapper (postgres, authenticated, service_role); the new function must not be executable by anon/PUBLIC.
REVOKE ALL ON FUNCTION public.refresh_priority_queue_snapshot() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refresh_priority_queue_snapshot() TO authenticated, service_role;
