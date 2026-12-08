-- Prepared consumer adapter for isolated Approval C shadow deployments.
-- One row per requested material and exactly the requested elapsed calendar window.
create function public.inv_consumption_window_shadow(
  p_items bigint[], p_anchor_month date, p_months integer default 12
) returns table(stock_item_id bigint,window_status text,usage_qty numeric,eligible_months bigint)
language plpgsql stable set search_path=pg_catalog,public as $$
begin
  if p_months not in (3,6,12) or p_months is null or p_anchor_month is null
     or extract(day from p_anchor_month)<>1
     or p_anchor_month>date_trunc('month',now() at time zone 'Asia/Kolkata')::date then
    raise exception 'Use a completed 3-, 6- or 12-month window ending before the anchor month';
  end if;
  return query
  with requested as (
    select distinct i.id item
    from unnest(p_items) requested(id)
    join public.inv_stock_item i on i.id=requested.id and i.active
  ),
  history as (
    select m.inv_stock_item_id item,count(*) observed,
           count(*) filter(where m.month_valid) valid,
           min(m.month_status) filter(where not m.month_valid) issue,
           sum(m.consumed_qty) filter(where m.month_valid) qty
    from public.v_inv_consumption_month_scoped m
    join requested r on r.item=m.inv_stock_item_id
    where m.month_start>=p_anchor_month-make_interval(months=>p_months)
      and m.month_start<p_anchor_month
    group by m.inv_stock_item_id
  ), reporting as (
    select coalesce((select r.data_fresh from public.v_inv_consumption_rate_scoped r limit 1),false) fresh
  )
  select r.item,
         case
           when coalesce(h.observed,0)<>p_months then 'INCOMPLETE_HISTORICAL_WINDOW'
           when h.valid<>p_months then coalesce(h.issue,'INCOMPLETE_EXTRACTION')
           when not f.fresh then 'STALE_REPORTING_COVERAGE'
           when h.qty=0 then 'VERIFIED_ZERO'
           else 'VALID'
         end,
         case when h.observed=p_months and h.valid=p_months and f.fresh then h.qty end,
         coalesce(h.valid,0)
  from requested r left join history h on h.item=r.item cross join reporting f;
end
$$;
revoke all on function public.inv_consumption_window_shadow(bigint[],date,integer) from public,anon,authenticated;
grant execute on function public.inv_consumption_window_shadow(bigint[],date,integer) to service_role;
