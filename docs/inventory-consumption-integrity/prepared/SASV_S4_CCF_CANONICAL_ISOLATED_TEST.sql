alter table public.inv_uom add column dimension_id bigint;
do $test$
declare
  month0 date:=date_trunc('month',now() at time zone 'Asia/Kolkata')::date;
  month1 date:=(month0+interval '1 month')::date;
  month2 date:=(month0+interval '2 months')::date;
  today date:=(now() at time zone 'Asia/Kolkata')::date;
  p jsonb;
  pr bigint;
  ccf_pr bigint;
  pr_line bigint;
  floor_qty numeric;
begin
  select x into strict p from inv_planner_isolated.s4_plan(month1,month2,1,'normal') x
  where x->>'stock_item_id'='201';
  perform public.pec_assert(p->>'gate'='CANONICAL_USAGE_WITHHELD'
    and p->>'usage_12m' is null and (p->>'mrp_net_qty')::numeric=50,
    'S4 preserves independent MRP and holds its consumption calculation');
  pr:=(inv_planner_isolated.s4_generate_pr('PR-S4-ISO',today,month1,month2,1,'{}',null,true)->>'pr_id')::bigint;
  perform public.pec_assert((select requested_qty from proc_pr_line where pr_id=pr and stock_item_id=201)=50
    and (select decision from proc_pr_ccf_generation_evidence where pr_id=pr and stock_item_id=201)
      ='CANONICAL_USAGE_WITHHELD','S4 generator stores MRP and frozen hold evidence');

  insert into proc_pr_header(pr_number,status,horizon_start_month,horizon_end_month,material_class_id)
    values ('PR-CCF-ISO','draft',month0,month0,2) returning pr_id into ccf_pr;
  insert into proc_pr_line(pr_id,material_class_id,stock_item_id,uom_id,system_suggested_qty,requested_qty)
    values(ccf_pr,2,301,2,40,40) returning pr_line_id into pr_line;
  select x into strict p from inv_planner_isolated.ccf_preview(ccf_pr) x;
  perform public.pec_assert(p->>'review_state'='CANONICAL_USAGE_WITHHELD'
    and p->>'illustrative_ccf_floor' is null,'CCF withholding leaves no floor');
  begin
    perform inv_planner_isolated.ccf_apply_draft_line(pr_line,40,1000,today,'Reviewed fixture coverage adjustment',true);
    raise exception 'withheld apply guard failed';
  exception when raise_exception then
    if sqlerrm not like 'Coverage evidence requires additional review:%' then raise; end if;
  end;
  insert into public.v_inv_consumption_rate_scoped values(301,true);
  insert into public.v_inv_consumption_month_scoped
    select 301,g,true,2000 from generate_series(month0-interval '12 months',
      month0-interval '1 month',interval '1 month') g;
  select (x->>'illustrative_ccf_floor')::numeric into strict floor_qty from inv_planner_isolated.ccf_preview(ccf_pr) x;
  perform public.pec_assert(floor_qty=1000,'CCF verified canonical coverage nets existing stock');
  begin
    perform inv_planner_isolated.ccf_apply_draft_line(pr_line,40,999,today,'Reviewed fixture coverage adjustment',true);
    raise exception 'stale floor apply guard failed';
  exception when raise_exception then
    if sqlerrm not like 'Coverage floor is stale%' then raise; end if;
  end;
  perform inv_planner_isolated.ccf_apply_draft_line(pr_line,40,floor_qty,today,'Reviewed fixture coverage adjustment',true);
  perform public.pec_assert((select requested_qty=40 and system_suggested_qty=40 and manual_delta_qty=960
    from proc_pr_line where pr_line_id=pr_line),'CCF writes only the approved manual delta');
  update proc_pr_header set status='active' where pr_id=ccf_pr;
  begin
    perform inv_planner_isolated.ccf_apply_draft_line(pr_line,1000,1100,today,'Reviewed fixture coverage adjustment',true);
    raise exception 'active PR guard failed';
  exception when raise_exception then
    if sqlerrm not like 'CCF is editable only on draft PRs%' then raise; end if;
  end;
  perform public.pec_assert((select requested_qty=40 and manual_delta_qty=960
    from proc_pr_line where pr_line_id=pr_line),'CCF preserves the active PR');
end
$test$;
