CREATE OR REPLACE FUNCTION public.mrp_plm_fill_plan_rebuild_range_fast(p_start date, p_end date, p_product_ids bigint[] DEFAULT NULL::bigint[], p_delete_existing boolean DEFAULT true, p_debug boolean DEFAULT false)
 RETURNS TABLE(out_horizon_start date, out_horizon_end date, out_product_id bigint, mode_used text, skus_count integer, bulk_base_qty numeric, used_base_qty numeric, remainder_base_qty numeric, rows_deleted bigint, rows_inserted bigint)
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
declare
  v_start date := date_trunc('month', p_start)::date;
  v_end   date := date_trunc('month', p_end)::date;
  v_deleted jsonb := '{}'::jsonb;
  report record;
begin
  if v_start is null or v_end is null then
    raise exception 'Start/end cannot be null';
  end if;

  if v_end < v_start then
    raise exception 'End month (%) is before start month (%)', v_end, v_start;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('sasv.mrp_plm_fill_plan_monthly', 0));

  if p_delete_existing then
    with deleted as (
      delete from public.mrp_plm_fill_plan_monthly m
      where m.horizon_start between v_start and v_end
        and (p_product_ids is null or m.product_id = any(p_product_ids))
      returning m.horizon_start, m.product_id
    ), totals as (
      select horizon_start, product_id, count(*) as row_count
      from deleted
      group by horizon_start, product_id
    )
    select coalesce(jsonb_object_agg(horizon_start || '/' || product_id, row_count), '{}'::jsonb)
    into v_deleted
    from totals;
  end if;

  for report in
  with recursive
  sku_requirements as materialized (
    select n.month_start, s.product_id, s.sku_id,
           s.pack_size * s.conversion_to_base as unit_base_qty,
           n.net_production_qty as fill_units,
           n.demand_baseline as effective_demand
    from public.v_forecast_production_plan_net_sku n
    join public.v_sku_catalog_enriched s using (sku_id)
    where n.month_start <= v_end
      and n.net_production_qty > 0
      and s.is_active is true and s.status = 'Active'
      and (p_product_ids is null or s.product_id = any(p_product_ids))
  ),
  product_months as materialized (
    select e.product_id, e.month_start,
           row_number() over (partition by e.product_id order by e.month_start) as seq,
           e.final_make_qty + greatest(b.soh_applied, 0)
             + greatest(w.wip_deducted_this_month, 0) as incoming_bulk
    from public.v_product_bulk_consolidated_effective e
    left join public.v_product_bulk_net_to_make b using (product_id, month_start)
    left join public.v_product_bulk_net_to_make_after_wip w using (product_id, month_start)
    where e.month_start <= v_end
      and (p_product_ids is null or e.product_id = any(p_product_ids))
  ),
  -- Calculate each month once and carry actual unused bulk, including whole-pack
  -- rounding residuals. Earlier months seed carry for subrange rebuilds.
  allocation as (
    select distinct product_id, 0::bigint as seq, null::date as month_start,
           0::numeric as available, 0::numeric as used,
           '[]'::jsonb as fills, 0::integer as invalid_conversions
    from product_months
    union all
    select pm.product_id, pm.seq, pm.month_start, stock.available, chosen.used,
           chosen.fills, chosen.invalid_conversions
    from allocation prev
    join product_months pm on pm.product_id = prev.product_id and pm.seq = prev.seq + 1
    cross join lateral (select prev.available - prev.used + pm.incoming_bulk as available) stock
    cross join lateral (
      select coalesce(sum(f.units * f.unit_base_qty), 0) as used,
             coalesce(jsonb_agg(jsonb_build_object(
               'sku_id', f.sku_id, 'units', f.units, 'unit_base_qty', f.unit_base_qty,
               'effective_demand', f.effective_demand
             ) order by f.sku_id) filter (where f.units > 0), '[]'::jsonb) as fills,
             (count(*) filter (where f.unit_base_qty is null or f.unit_base_qty <= 0))::int as invalid_conversions
      from (
        select s.*,
               case when s.unit_base_qty > 0 then floor(s.fill_units * least(1::numeric,
                 stock.available / nullif(sum(s.fill_units * s.unit_base_qty)
                   filter (where s.unit_base_qty > 0) over (), 0)))::int else 0 end as units
        from sku_requirements s
        where s.product_id = pm.product_id and s.month_start = pm.month_start
      ) f
    ) chosen
  ),
  fill_rows as materialized (
    select a.product_id, a.month_start, f.*
    from allocation a
    cross join lateral jsonb_to_recordset(a.fills) as f(
      sku_id bigint, units integer, unit_base_qty numeric, effective_demand numeric
    )
    where a.month_start between v_start and v_end
  ),
  missing_bom as (
    select f.product_id, f.month_start, array_agg(f.sku_id order by f.sku_id) sku_ids
    from fill_rows f
    where not exists (select from public.v_sku_plm_requirement_unit r where r.sku_id = f.sku_id)
    group by f.product_id, f.month_start
  ),
  inserted as (
    insert into public.mrp_plm_fill_plan_monthly (
      horizon_start, horizon_end, product_id, sku_id, region_code,
      plm_stock_item_id, plm_qty_per_unit, planned_plm_qty, forecast_units_pm,
      is_optional_plm, units_to_fill, used_base_qty, plm_name, plm_uom
    )
    select f.month_start, (f.month_start + interval '1 month - 1 day')::date,
           f.product_id, f.sku_id, 'ALL',
           r.stock_item_id, r.qty_required_unit_final, f.units * r.qty_required_unit_final,
           f.effective_demand, coalesce(r.is_optional, false), f.units, f.units * f.unit_base_qty,
           r.stock_item_name, r.uom_code
    from fill_rows f
    join public.v_sku_plm_requirement_unit r using (sku_id)
    on conflict on constraint mrp_plm_fill_plan_monthly_pk do update set
      horizon_end = excluded.horizon_end,
      plm_qty_per_unit = excluded.plm_qty_per_unit,
      planned_plm_qty = excluded.planned_plm_qty,
      forecast_units_pm = excluded.forecast_units_pm,
      is_optional_plm = excluded.is_optional_plm,
      units_to_fill = excluded.units_to_fill,
      used_base_qty = excluded.used_base_qty,
      plm_name = excluded.plm_name,
      plm_uom = excluded.plm_uom
    returning mrp_plm_fill_plan_monthly.product_id, mrp_plm_fill_plan_monthly.horizon_start
  ),
  inserted_counts as (
    select product_id, horizon_start, count(*) as row_count
    from inserted group by product_id, horizon_start
  )
  select a.*, m.sku_ids, coalesce(i.row_count, 0) as row_count
  from allocation a
  left join missing_bom m using (product_id, month_start)
  left join inserted_counts i on i.product_id = a.product_id and i.horizon_start = a.month_start
  where a.month_start between v_start and v_end
    and (a.available > 0 or a.invalid_conversions > 0)
  order by a.month_start, a.product_id
  loop
    if report.sku_ids is not null or report.invalid_conversions > 0 then
      raise warning 'Packaging coverage for product % in %: missing BOM SKUs %, invalid pack conversions %',
        report.product_id, report.month_start, report.sku_ids, report.invalid_conversions;
    end if;
    out_horizon_start := report.month_start;
    out_horizon_end := (report.month_start + interval '1 month - 1 day')::date;
    out_product_id := report.product_id;
    mode_used := 'FORECAST';
    skus_count := jsonb_array_length(report.fills);
    bulk_base_qty := report.available;
    used_base_qty := report.used;
    remainder_base_qty := report.available - report.used;
    rows_deleted := coalesce((v_deleted ->> (report.month_start || '/' || report.product_id))::bigint, 0);
    rows_inserted := report.row_count;
    return next;
  end loop;
end;
$function$;
