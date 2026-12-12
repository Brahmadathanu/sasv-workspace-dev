-- Run after the existing PEC JIT fixture setup and before generating any PR.
create table public.v_inv_consumption_month_scoped(
  inv_stock_item_id bigint,month_start date,month_valid boolean,consumed_qty numeric
);
create table public.v_inv_consumption_rate_scoped(inv_stock_item_id bigint,data_fresh boolean);

insert into public.v_inv_consumption_rate_scoped values (101,true),(102,true),(105,true);
insert into public.v_inv_consumption_month_scoped
select id,month_start,true,case when id=101 then 10 else 0 end
from unnest(array[101,105]) id
cross join generate_series(date_trunc('month',now() at time zone 'Asia/Kolkata')-interval '12 months',
  date_trunc('month',now() at time zone 'Asia/Kolkata')-interval '1 month',interval '1 month') month_start;

do $test$
declare
  month0 date:=date_trunc('month',now() at time zone 'Asia/Kolkata')::date;
  month1 date:=(month0+interval '1 month')::date;
  month2 date:=(month0+interval '2 months')::date;
  p jsonb;
  result jsonb;
  pr bigint;
  prior jsonb;
begin
  select x into strict p from inv_planner_isolated.jit_mrp_plan(month1,month2,true) x
  where x->>'stock_item_id'='101';
  perform public.pec_assert(p->>'comparison_status'='VALID' and (p->>'usage_12m')::numeric=120
    and (p->>'recommended_qty')::numeric=100,'canonical comparison and independent MRP');
  select x into strict p from inv_planner_isolated.jit_mrp_plan(month1,month2,true) x
  where x->>'stock_item_id'='102';
  perform public.pec_assert(p->>'comparison_status'='WITHHELD' and p->>'usage_12m' is null
    and (p->>'recommended_qty')::numeric=60,'withheld comparison preserves commitment netting');
  select x into strict p from inv_planner_isolated.jit_mrp_plan(month1,month2,true) x
  where x->>'stock_item_id'='105';
  perform public.pec_assert(p->>'comparison_status'='VERIFIED_ZERO' and (p->>'usage_12m')::numeric=0
    and (p->>'recommended_qty')::numeric=120,'verified zero and MOQ');

  result:=inv_planner_isolated.jit_generate_pr('PR-CANON-ISO',current_date,month1,month2,'{}',null,true,true);
  pr:=(result->>'pr_id')::bigint;
  perform public.pec_assert((select requested_qty from proc_pr_line where pr_id=pr and stock_item_id=102)=60
    and (select requested_qty from proc_pr_line where pr_id=pr and stock_item_id=105)=120,
    'isolated writer preserves net quantity and MOQ');
  select evidence into strict prior from proc_pr_ccf_generation_evidence where pr_id=pr and stock_item_id=101;
  update public.v_inv_consumption_month_scoped set consumed_qty=0 where inv_stock_item_id=101;
  perform public.pec_assert((select evidence from proc_pr_ccf_generation_evidence where pr_id=pr and stock_item_id=101)=prior
    and prior->>'comparison_status'='VALID','generation evidence is frozen');
  begin
    perform inv_planner_isolated.jit_generate_pr('PR-CANON-DUP',current_date,month1,month2,'{}',null,true,true);
    raise exception 'duplicate guard did not fire';
  exception when raise_exception then
    if sqlerrm not like 'An active or draft PR already exists%' then raise; end if;
  end;
  perform public.pec_assert(not exists(select 1 from proc_pr_header where pr_number='PR-CANON-DUP'),
    'duplicate rejected without writing a PR');
end
$test$;
