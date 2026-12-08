create table public.v_mrp_material_gross_requirement_ind(
  stock_item_id bigint,uom_id bigint,month_start date,gross_required_qty numeric
);
create table public.tally_fuel_stock_snapshot(as_of_date date);
create table public.tally_consumables_stock_snapshot(as_of_date date);

do $test$
declare
  month0 date:=date_trunc('month',now() at time zone 'Asia/Kolkata')::date;
  month1 date:=(month0+interval '1 month')::date;
  month2 date:=(month0+interval '2 months')::date;
  today date:=(now() at time zone 'Asia/Kolkata')::date;
  review jsonb;
  p jsonb;
  pr bigint;
begin
  insert into public.v_mrp_material_gross_requirement_ind values(501,2,month1,8),(501,2,month2,7);
  insert into public.v_stock_current_by_item values(501,3,'consumable');
  insert into public.tally_consumables_stock_snapshot values(today);
  insert into public.v_proc_indent_line_balance values(5,501,2,2);
  select x into strict p from inv_planner_isolated.s5_plan(month1,month2,5,'normal','hybrid',true) x;
  perform public.pec_assert(p->>'usage_12m' is null and (p->>'recommended_qty')::numeric=10,
    'S5 governed IND plan survives withheld consumption with commitments deducted once');

  review:=inv_planner_isolated.s5_review(month1,month2,5,'normal','plan',true);
  update public.v_mrp_material_gross_requirement_ind set gross_required_qty=9 where month_start=month1;
  begin
    perform inv_planner_isolated.s5_generate_pr('PR-S5-STALE',today,month1,month2,5,'normal',
      'plan',true,'{}',null,review->>'plan_signature',true);
    raise exception 'S5 signature guard did not fire';
  exception when raise_exception then
    if sqlerrm not like 'Planning evidence changed since review%' then raise; end if;
  end;
  review:=inv_planner_isolated.s5_review(month1,month2,5,'normal','plan',true);
  pr:=(inv_planner_isolated.s5_generate_pr('PR-S5-ISO',today,month1,month2,5,'normal','plan',
      true,'{}',null,review->>'plan_signature',true)->>'pr_id')::bigint;
  perform public.pec_assert((select requested_qty from proc_pr_line where pr_id=pr and stock_item_id=501)=11
    and (select evidence->>'s5_plan_signature' from proc_pr_ccf_generation_evidence
      where pr_id=pr and stock_item_id=501)=review->>'plan_signature',
      'S5 writer freezes reviewed independent quantity and signature');
  perform public.pec_assert(not exists(select from proc_pr_header where pr_number='PR-S5-STALE'),
    'S5 stale preview creates no PR');
  select x into strict p from inv_planner_isolated.s5_plan(month1,month2,1,'jit','hybrid',true) x
  where x->>'stock_item_id'='102';
  perform public.pec_assert(p->>'usage_12m' is null and p->>'stock_netted_consumption' is null
    and (p->>'recommended_qty')::numeric=60,'S5 JIT hybrid preserves MRP and null comparison');
  select x into strict p from inv_planner_isolated.s5_plan(month1,month2,1,'normal','hybrid',true) x
  where x->>'stock_item_id'='201';
  perform public.pec_assert(p->>'gate'='CANONICAL_USAGE_WITHHELD'
    and (p->>'mrp_net_qty')::numeric=50,'S5 RM hybrid inherits the isolated S4 gate');
end
$test$;
