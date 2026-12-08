-- Authenticated, opt-in preview of the real JIT planner with canonical comparison.
-- The existing planner supplies the MRP/indent/MOQ diagnostics with legacy comparison off.
create or replace function public.proc_pec_jit_mrp_plan_canonical_preview(
    p_start date, p_end date, p_compare_consumption boolean default true
) returns setof jsonb
language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare v_global boolean := false;
begin
    if auth.uid() is null then
        raise exception 'Authenticated session required' using errcode='42501';
    end if;
    perform public.require_permission('module:procurement-execution-console',false);
    -- An unreviewed unmapped RM issue cannot qualify for depot, sale,
    -- purchase or custody disposition. One such line blocks a 12-month rate.
    if p_compare_consumption is true then
        select exists (
            select 1 from public.inv_movement_line l
            where l.voucher_type='RM - Issue' and l.inv_stock_item_id is null
              and l.voucher_date >= (date_trunc('month',now() at time zone 'Asia/Kolkata')-interval '12 months')::date
              and l.voucher_date < date_trunc('month',now() at time zone 'Asia/Kolkata')::date
              and l.movement_class not in ('production_stub','order_no_stock_effect')
              and (l.consumption_sign<>0 or l.replenishment_sign<>0 or l.classification_status='UNCLASSIFIED')
              and exists (select 1 from public.v_inv_movement_month_coverage m
                          where m.expected_company=l.company
                            and m.month_start=date_trunc('month',l.voucher_date)::date
                            and m.is_elapsed)
              and not exists (select 1 from public.inv_movement_demand_scope d
                              where (d.company,d.voucher_guid,d.line_key)=(l.company,l.voucher_guid,l.line_key))
        ) into v_global;
    end if;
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
        where p_compare_consumption is true and not v_global and m.is_elapsed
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
            when v_global then 'UNRESOLVED_IDENTITIES'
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
