-- PREPARED: retain scheduled entry point, do not alter schedules or refresh source data here.
CREATE OR REPLACE FUNCTION public.refresh_material_status_snapshots_current_month()
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_month_start date := date_trunc('month', current_date)::date;
begin
  perform set_config('statement_timeout', '10min', true);

  -- ============================================================
  -- PM STATUS SNAPSHOT: queue allocation evidence, not physical readiness
  -- ============================================================
  delete from public.pm_status_snapshot_current_month
  where month_start = v_month_start;

  insert into public.pm_status_snapshot_current_month (
    month_start,
    product_id,
    batch_number,
    primary_state,
    pm_stock_item_id,
    pm_name,
    pm_uom,
    planned_pm_qty,
    issued_pm_qty,
    stock_qty,
    required_from_stock_qty,
    higher_priority_required_qty,
    available_before_reservation,
    reserved_qty,
    uncovered_qty,
    is_optional_pm,
    is_override_pm,
    is_blocking_line,
    pm_status_class,
    pm_status_reason,
    refreshed_at
  )
  with pm_base as (
    select
      m.product_id,
      m.batch_number,
      max(m.primary_state) as primary_state,
      m.pm_stock_item_id,
      max(m.pm_name) as pm_name,
      max(m.pm_uom) as pm_uom,
      case when count(*)=1 then max(m.planned_pm_qty_issue) end as planned_pm_qty,
      case when count(*)=1 then max(m.issued_pm_qty) end as issued_pm_qty,
      bool_or(coalesce(m.allocation_approx_present,true)) as issue_review,
      bool_or(coalesce(m.is_optional_pm, false)) as is_optional_pm,
      bool_or(coalesce(m.is_override_pm, false)) as is_override_pm
    from public.v_mrp_pm_by_batch_issue_ready m
    where m.batch_number is not null
    group by m.product_id, m.batch_number, m.pm_stock_item_id
  ),
  pm_res as (
    select
      r.product_id,
      r.batch_number,
      r.pm_stock_item_id,
      max(r.primary_state) primary_state,
      case when count(*)=1 then max(r.stock_qty_current) end as stock_qty_current,
      case when count(*)=1 then max(r.required_from_stock_qty) end as required_from_stock_qty,
      case when count(*)=1 then max(r.higher_priority_required_qty) end as higher_priority_required_qty,
      case when count(*)=1 then max(r.available_before_reservation) end as available_before_reservation,
      case when count(*)=1 then max(r.reserved_qty) end as reserved_qty,
      case when count(*)=1 then max(r.uncovered_qty) end as uncovered_qty,
      bool_or(coalesce(r.is_blocking_after_reservation, true)) or count(*)<>1 as is_blocking_after_reservation
    from public.pm_reservation_snapshot_current_month r
    where r.month_start = v_month_start
    group by r.product_id, r.batch_number, r.pm_stock_item_id
  )
  select
    v_month_start,
    b.product_id,
    b.batch_number,
    b.primary_state,
    b.pm_stock_item_id,
    b.pm_name,
    b.pm_uom,
    b.planned_pm_qty,
    b.issued_pm_qty,
    r.stock_qty_current,
    r.required_from_stock_qty,
    r.higher_priority_required_qty,
    r.available_before_reservation,
    r.reserved_qty,
    r.uncovered_qty,
    b.is_optional_pm,
    b.is_override_pm,
    coalesce(r.is_blocking_after_reservation, false),
    case
      when b.is_optional_pm then 'OPTIONAL_PM'
      when r.pm_stock_item_id is null then 'NOT_IN_QUEUE_RESERVATION'
      when r.uncovered_qty is null then 'PM_EVIDENCE_REVIEW'
      when r.is_blocking_after_reservation and b.is_override_pm then 'LABEL_OR_OVERRIDE_BLOCKING'
      when r.is_blocking_after_reservation then 'BLOCKING_SHORTAGE'
      when b.is_optional_pm then 'OPTIONAL_PM'
      else 'SUFFICIENT_MANDATORY'
    end,
    case
      when b.is_optional_pm then 'Optional PM.'
      when r.pm_stock_item_id is null then 'No matching stage-compatible queue reservation; readiness is not established.'
      when r.uncovered_qty is null then 'Missing or incompatible allocation evidence; shortage not established.'
      when r.is_blocking_after_reservation and b.is_override_pm then 'Mandatory label / override planning allocation deficit.'
      when r.is_blocking_after_reservation then 'Mandatory PM shortage after reservation-aware allocation.'
      when b.is_optional_pm then 'Optional PM.'
      when b.issue_review then 'No gross planning deficit recorded; issue attribution requires reconciliation.'
      else 'No planning deficit in the matching queue reservation.'
    end,
    now()
  from pm_base b
  left join pm_res r
    on r.product_id = b.product_id
   and r.batch_number = b.batch_number
   and r.pm_stock_item_id = b.pm_stock_item_id AND r.primary_state=b.primary_state;

  -- Only the canonical reservation-to-status function may write the RM status snapshot.
  PERFORM public.refresh_rm_status_from_reservation_current_month();
END;
$function$;
