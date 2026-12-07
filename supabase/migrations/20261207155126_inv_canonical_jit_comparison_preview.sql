-- Authenticated, opt-in preview of the real JIT planner with canonical comparison.
-- The existing planner supplies the MRP/indent/MOQ diagnostics with legacy comparison off.
create function public.proc_pec_jit_mrp_plan_canonical_preview(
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
    ), eligible as materialized (
        select r.inv_stock_item_id, r.window_status_12m, r.anchor_month
        from public.v_inv_consumption_rate_scoped r
        where p_compare_consumption is true
          and exists(select 1 from plan p where p.item_id=r.inv_stock_item_id)
    ), history as (
        select m.inv_stock_item_id, sum(m.consumed_qty) used,
               count(*) filter(where m.consumed_qty>0) positive_months
        from public.v_inv_consumption_month_scoped m
        join eligible e on e.inv_stock_item_id=m.inv_stock_item_id
        where e.window_status_12m in ('VALID','VERIFIED_ZERO')
          and m.month_valid and m.month_start between
             (e.anchor_month-interval '11 months')::date and e.anchor_month
        group by 1
        having count(*)=12
    )
    select p.row_data || jsonb_build_object(
        'consumption_comparison', p_compare_consumption is true,
        'usage_12m', case when i.default_uom_id=(p.row_data->>'uom_id')::bigint then h.used end,
        'positive_months', case when i.default_uom_id=(p.row_data->>'uom_id')::bigint then h.positive_months end,
        'period_consumption', case when i.default_uom_id=(p.row_data->>'uom_id')::bigint
              then h.used/12*(p.row_data->>'coverage_months')::integer end,
        'consumption_status', case
            when p_compare_consumption is not true then 'DISABLED'
            when i.default_uom_id is distinct from (p.row_data->>'uom_id')::bigint then 'UOM_REVIEW'
            when h.used=0 then 'VERIFIED_ZERO'
            when h.used is not null then 'VALID'
            when e.window_status_12m in ('VALID','VERIFIED_ZERO') then 'INCOMPLETE_HISTORICAL_WINDOW'
            else coalesce(e.window_status_12m,'NO_DATA') end,
        'physical_stock_status','PHYSICAL_STOCK_UNVERIFIED',
        'gate','PHYSICAL_STOCK_UNVERIFIED',
        'recommended_qty',null, 'increment_vs_mrp',null, 'consumption_gap_vs_mrp',null
    )
    from plan p
    join public.inv_stock_item i on i.id=p.item_id
    left join eligible e on e.inv_stock_item_id=p.item_id
    left join history h on h.inv_stock_item_id=p.item_id
    order by p.row_data->>'stock_item_name',p.item_id;
end;
$$;
revoke all on function public.proc_pec_jit_mrp_plan_canonical_preview(date,date,boolean) from public,anon,authenticated;
grant execute on function public.proc_pec_jit_mrp_plan_canonical_preview(date,date,boolean) to authenticated;
