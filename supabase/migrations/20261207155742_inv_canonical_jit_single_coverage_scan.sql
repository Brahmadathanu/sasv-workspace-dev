-- Authenticated, opt-in preview of the real JIT planner with canonical comparison.
-- The existing planner supplies the MRP/indent/MOQ diagnostics with legacy comparison off.
create or replace function public.proc_pec_jit_mrp_plan_canonical_preview(
    p_start date, p_end date, p_compare_consumption boolean default true
) returns setof jsonb
language plpgsql stable security definer set search_path = pg_catalog, public as $$
begin
    if auth.uid() is null then
        raise exception 'Authenticated session required' using errcode='42501';
    end if;
    perform public.require_permission('module:procurement-execution-console',false);
    return query
    with plan as materialized (
        select row_data, (row_data->>'stock_item_id')::bigint item_id
        from public.proc_pec_jit_mrp_plan(p_start,p_end,false) as p(row_data)
    ), reporting as (
        select count(*)=8 and count(b.extract_date)=8
           and coalesce(bool_and(b.last_attempt_status='SUCCESS'),false) fresh
        from generate_series(1,8) as d(offset_days)
        cross join lateral (select (now() at time zone 'Asia/Kolkata')::date-d.offset_days reporting_date) e
        left join public.inv_movement_company c on c.active and e.reporting_date between c.fy_from and c.fy_to
        left join public.v_inv_movement_receipted_day b on b.company=c.company and b.extract_date=e.reporting_date
    ), history as (
        select m.inv_stock_item_id, sum(m.consumed_qty) used,
               count(*) filter(where m.consumed_qty>0) positive_months,
               count(*) reported_months, bool_and(m.month_valid) all_valid,
               min(m.month_status) filter(where not m.month_valid) hold
        from public.v_inv_consumption_month_scoped m
        where p_compare_consumption is true and m.is_elapsed
          and m.month_start >= (date_trunc('month',now() at time zone 'Asia/Kolkata')-interval '12 months')::date
          and m.month_start < date_trunc('month',now() at time zone 'Asia/Kolkata')::date
          and exists(select 1 from plan p where p.item_id=m.inv_stock_item_id)
        group by 1
    ), eligible as (
        select h.inv_stock_item_id,
               case when h.reported_months<>12 then 'INCOMPLETE_HISTORICAL_WINDOW'
                    when not h.all_valid then h.hold
                    when not r.fresh then 'STALE_REPORTING_COVERAGE'
                    when h.used=0 then 'VERIFIED_ZERO' else 'VALID' end as window_status_12m,
               case when h.reported_months=12 and h.all_valid and r.fresh then h.used end used,
               case when h.reported_months=12 and h.all_valid and r.fresh then h.positive_months end positive_months
        from history h cross join reporting r
    )
    select p.row_data || jsonb_build_object(
        'consumption_comparison', p_compare_consumption is true,
        'usage_12m', case when i.default_uom_id=(p.row_data->>'uom_id')::bigint then e.used end,
        'positive_months', case when i.default_uom_id=(p.row_data->>'uom_id')::bigint then e.positive_months end,
        'period_consumption', case when i.default_uom_id=(p.row_data->>'uom_id')::bigint
              then e.used/12*(p.row_data->>'coverage_months')::integer end,
        'consumption_status', case
            when p_compare_consumption is not true then 'DISABLED'
            when i.default_uom_id is distinct from (p.row_data->>'uom_id')::bigint then 'UOM_REVIEW'
            else coalesce(e.window_status_12m,'NO_DATA') end,
        'physical_stock_status','PHYSICAL_STOCK_UNVERIFIED',
        'gate','PHYSICAL_STOCK_UNVERIFIED',
        'recommended_qty',null, 'increment_vs_mrp',null, 'consumption_gap_vs_mrp',null
    )
    from plan p
    join public.inv_stock_item i on i.id=p.item_id
    left join eligible e on e.inv_stock_item_id=p.item_id
    order by p.row_data->>'stock_item_name',p.item_id;
end;
$$;
revoke all on function public.proc_pec_jit_mrp_plan_canonical_preview(date,date,boolean) from public,anon,authenticated;
grant execute on function public.proc_pec_jit_mrp_plan_canonical_preview(date,date,boolean) to authenticated;
