BEGIN;
CREATE OR REPLACE FUNCTION public.mrp_plm_fill_plan_rebuild_range_fast(p_start date, p_end date, p_product_ids bigint[] DEFAULT NULL::bigint[], p_delete_existing boolean DEFAULT true, p_debug boolean DEFAULT false)
 RETURNS TABLE(out_horizon_start date, out_horizon_end date, out_product_id bigint, mode_used text, skus_count integer, bulk_base_qty numeric, used_base_qty numeric, remainder_base_qty numeric, rows_deleted bigint, rows_inserted bigint)
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
declare
  v_start date := date_trunc('month', p_start)::date;
  v_end   date := date_trunc('month', p_end)::date;
begin
  if v_start is null or v_end is null then
    raise exception 'Start/end cannot be null';
  end if;

  if v_end < v_start then
    raise exception 'End month (%) is before start month (%)', v_end, v_start;
  end if;

  return query
  with
  bulk_plan as (
    select
      e.month_start::date                                as bp_month_start,
      (e.month_start + interval '1 month - 1 day')::date as bp_month_end,
      e.product_id::bigint                               as bp_product_id,
      e.final_make_qty::numeric                          as bp_bulk_base_qty
    from public.v_product_bulk_consolidated_effective e
    where e.month_start between v_start and v_end
      and e.final_make_qty > 0
      and (p_product_ids is null or e.product_id = any(p_product_ids))
  ),

  sku_base as (
    select
      bp.bp_month_start as sb_month_start,
      bp.bp_product_id  as sb_product_id,
      ps.id::bigint     as sku_id,
      (ps.pack_size * coalesce(p.conversion_to_base, 1::numeric))::numeric as um_base
    from bulk_plan bp
    join public.product_skus ps
      on ps.product_id = bp.bp_product_id
     and ps.is_active = true
    left join public.products p
      on p.id = ps.product_id
    where (ps.pack_size * coalesce(p.conversion_to_base, 1::numeric)) > 0
  ),

  fc_sku as (
    select
      f.month_start::date as fc_month_start,
      f.sku_id::bigint    as fc_sku_id,
      sum(coalesce(f.y_hat,0))::numeric as forecast_units_pm
    from public.sku_forecast_monthly_base f
    where f.month_start between v_start and v_end
    group by 1,2
  ),

  sku_with_fc as (
    select
      sb.sb_month_start as m_start,
      sb.sb_product_id  as prod_id,
      sb.sku_id,
      sb.um_base,
      coalesce(fc.forecast_units_pm, 0)::numeric as forecast_units_pm
    from sku_base sb
    left join fc_sku fc
      on fc.fc_month_start = sb.sb_month_start
     and fc.fc_sku_id      = sb.sku_id
  ),

  prod_totals as (
    select
      s.m_start,
      s.prod_id,
      count(*)::int as skus_count,
      sum(s.forecast_units_pm)::numeric as tot_forecast_units
    from sku_with_fc s
    group by 1,2
  ),

  shares as (
    select
      s.m_start,
      s.prod_id,
      s.sku_id,
      s.um_base,
      s.forecast_units_pm,
      pt.skus_count,
      pt.tot_forecast_units,
      case when pt.tot_forecast_units > 0 then 'FORECAST' else 'EQUAL' end as mode_used,
      case
        when pt.tot_forecast_units > 0 then (s.forecast_units_pm / nullif(pt.tot_forecast_units,0))
        else (1::numeric / nullif(pt.skus_count,0))
      end as share_ratio
    from sku_with_fc s
    join prod_totals pt
      on pt.m_start = s.m_start
     and pt.prod_id = s.prod_id
  ),

  baseline_units as (
    select
      bp.bp_month_start as m_start,
      bp.bp_month_end   as m_end,
      bp.bp_product_id  as prod_id,
      sh.sku_id,
      sh.um_base,
      sh.forecast_units_pm,
      sh.skus_count,
      sh.mode_used,
      bp.bp_bulk_base_qty as bulk_base_qty,
      greatest(
        floor( (bp.bp_bulk_base_qty * sh.share_ratio) / nullif(sh.um_base,0) )::int,
        0
      ) as units_to_fill
    from bulk_plan bp
    join shares sh
      on sh.m_start = bp.bp_month_start
     and sh.prod_id = bp.bp_product_id
  ),

  used_rollup as (
    select
      b.m_start,
      b.prod_id,
      sum((b.units_to_fill::numeric) * b.um_base)::numeric as used_base_qty,
      max(b.bulk_base_qty)::numeric as bulk_base_qty,
      max(b.skus_count)::int as skus_count,
      max(b.mode_used)::text as mode_used
    from baseline_units b
    group by 1,2
  ),

  winner as (
    select distinct on (b.m_start, b.prod_id)
      b.m_start,
      b.prod_id,
      b.sku_id as winner_sku_id,
      b.um_base as winner_um
    from baseline_units b
    order by b.m_start, b.prod_id, b.um_base asc, b.sku_id asc
  ),

  remainder_alloc as (
    select
      ur.m_start,
      ur.prod_id,
      (ur.bulk_base_qty - ur.used_base_qty)::numeric as remainder_base_qty,
      w.winner_sku_id,
      w.winner_um,
      greatest(
        floor( (ur.bulk_base_qty - ur.used_base_qty) / nullif(w.winner_um,0) )::int,
        0
      ) as extra_units
    from used_rollup ur
    join winner w
      on w.m_start = ur.m_start
     and w.prod_id = ur.prod_id
  ),

  final_sku_units as (
    select
      b.m_start,
      b.m_end,
      b.prod_id,
      b.sku_id,
      b.um_base,
      b.forecast_units_pm,
      b.mode_used,
      b.skus_count,
      b.bulk_base_qty,
      case when b.sku_id = ra.winner_sku_id then (b.units_to_fill + ra.extra_units)
           else b.units_to_fill end as units_to_fill,
      case when b.sku_id = ra.winner_sku_id then ((b.units_to_fill + ra.extra_units)::numeric * b.um_base)
           else (b.units_to_fill::numeric * b.um_base) end as used_base_qty_row
    from baseline_units b
    join remainder_alloc ra
      on ra.m_start = b.m_start
     and ra.prod_id = b.prod_id
  ),

  final_used_rollup as (
    select
      f.m_start,
      f.m_end,
      f.prod_id,
      max(f.bulk_base_qty)::numeric as bulk_base_qty,
      sum(f.used_base_qty_row)::numeric as used_base_qty,
      (max(f.bulk_base_qty) - sum(f.used_base_qty_row))::numeric as remainder_base_qty,
      max(f.skus_count)::int as skus_count,
      max(f.mode_used)::text as mode_used
    from final_sku_units f
    group by 1,2,3
  ),

  del as (
    delete from public.mrp_plm_fill_plan_monthly m
    where p_delete_existing = true
      and m.horizon_start between v_start and v_end
      and (p_product_ids is null or m.product_id = any(p_product_ids))
    returning
      m.horizon_start as del_month_start,
      m.product_id    as del_product_id
  ),
  del_rollup as (
    select
      d.del_month_start as m_start,
      d.del_product_id  as prod_id,
      count(*)::bigint  as rows_deleted
    from del d
    group by 1,2
  ),

  plm_rows as (
    select
      f.m_start,
      f.m_end,
      f.prod_id,
      f.sku_id,
      'ALL'::text as region_code,
      r.stock_item_id::bigint as plm_stock_item_id,
      r.qty_required_unit_final::numeric as plm_qty_per_unit,
      (f.units_to_fill::numeric * r.qty_required_unit_final)::numeric as planned_plm_qty,
      null::numeric as target_mos,
      null::numeric as curr_mos,
      null::numeric as gap_mos,
      f.forecast_units_pm::numeric as forecast_units_pm,
      null::numeric as stock_units,
      coalesce(r.is_optional,false) as is_optional_plm,
      f.units_to_fill::int as units_to_fill,
      (f.units_to_fill::numeric * f.um_base)::numeric as used_base_qty,
      r.stock_item_name::text as plm_name,
      r.uom_code::text as plm_uom
    from final_sku_units f
    join public.v_sku_plm_requirement_unit r
      on r.sku_id = f.sku_id
    where f.units_to_fill > 0
  ),

  ins as (
    insert into public.mrp_plm_fill_plan_monthly (
      horizon_start, horizon_end,
      product_id, sku_id, region_code,
      plm_stock_item_id, plm_qty_per_unit, planned_plm_qty,
      target_mos, curr_mos, gap_mos,
      forecast_units_pm, stock_units,
      is_optional_plm,
      units_to_fill, used_base_qty,
      plm_name, plm_uom
    )
    select
      p.m_start, p.m_end,
      p.prod_id, p.sku_id, p.region_code,
      p.plm_stock_item_id, p.plm_qty_per_unit, p.planned_plm_qty,
      p.target_mos, p.curr_mos, p.gap_mos,
      p.forecast_units_pm, p.stock_units,
      p.is_optional_plm,
      p.units_to_fill, p.used_base_qty,
      p.plm_name, p.plm_uom
    from plm_rows p
    returning
      public.mrp_plm_fill_plan_monthly.horizon_start as ins_month_start,
      public.mrp_plm_fill_plan_monthly.product_id    as ins_product_id
  ),
  ins_rollup as (
    select
      i.ins_month_start as m_start,
      i.ins_product_id  as prod_id,
      count(*)::bigint  as rows_inserted
    from ins i
    group by 1,2
  )

  select
    fur.m_start as out_horizon_start,
    fur.m_end   as out_horizon_end,
    fur.prod_id as out_product_id,
    fur.mode_used,
    fur.skus_count,
    fur.bulk_base_qty,
    fur.used_base_qty,
    fur.remainder_base_qty,
    coalesce(dr.rows_deleted, 0) as rows_deleted,
    coalesce(ir.rows_inserted, 0) as rows_inserted
  from final_used_rollup fur
  left join del_rollup dr
    on dr.m_start = fur.m_start
   and dr.prod_id = fur.prod_id
  left join ins_rollup ir
    on ir.m_start = fur.m_start
   and ir.prod_id = fur.prod_id
  order by fur.m_start, fur.prod_id;

end;
$function$
;
COMMIT;
