BEGIN;
SET LOCAL search_path TO public, app_private, pg_catalog;
SET LOCAL lock_timeout = '5s';

DROP TRIGGER trg_mark_products_supply_dirty ON public.products;
DROP TRIGGER trg_mark_product_skus_supply_dirty ON public.product_skus;
DROP TRIGGER trg_mark_sku_forecast_monthly_base_supply_dirty ON public.sku_forecast_monthly_base;
DROP TRIGGER trg_mark_forecast_demand_overrides_supply_dirty ON public.forecast_demand_overrides;
DROP TRIGGER trg_mark_sku_forecast_monthly_llt_supply_dirty ON public.sku_forecast_monthly_llt;
DROP TRIGGER trg_mark_sku_forecast_monthly_seasonal_supply_dirty ON public.sku_forecast_monthly_seasonal;
DROP TRIGGER trg_mark_sku_stock_snapshot_supply_dirty ON public.sku_stock_snapshot;
DROP TRIGGER trg_mark_production_batch_size_ref_supply_dirty ON public.production_batch_size_ref;

CREATE OR REPLACE VIEW public.v_forecast_production_plan_godown WITH (security_invoker=true) AS
WITH RECURSIVE fence AS (
         SELECT
                CASE
                    WHEN EXTRACT(day FROM CURRENT_DATE)::integer > 25 THEN (date_trunc('month'::text, CURRENT_DATE::timestamp with time zone) + '1 mon'::interval)::date
                    ELSE date_trunc('month'::text, CURRENT_DATE::timestamp with time zone)::date
                END AS start_m,
            12 AS horizon
        ), win AS (
         SELECT fence.start_m,
            (fence.start_m + '1 year'::interval)::date AS end_m
           FROM fence
        ), plan AS (
         SELECT v.sku_id,
            v.region_id,
            v.godown_id,
            v.month_start,
            v.demand_baseline,
            v.supply_final AS target_stock
           FROM v_forecast_plan_12m v
             JOIN win ON v.month_start >= win.start_m AND v.month_start < win.end_m
        ), opening AS (
         SELECT DISTINCT ON (s.sku_id, s.godown_id) s.sku_id,
            s.godown_id,
            s.qty_units::numeric AS opening_qty,
            s.as_of_date
           FROM sku_stock_snapshot s
             JOIN fence f ON s.as_of_date <= f.start_m
          ORDER BY s.sku_id, s.godown_id, s.as_of_date DESC
        ), first_month AS (
         SELECT p.sku_id,
            p.region_id,
            p.godown_id,
            p.month_start,
            COALESCE(o.opening_qty, 0::numeric) AS opening_stock_at_start,
            p.demand_baseline,
            p.target_stock
           FROM plan p
             JOIN ( SELECT plan.sku_id,
                    plan.region_id,
                    plan.godown_id,
                    min(plan.month_start) AS first_m
                   FROM plan
                  GROUP BY plan.sku_id, plan.region_id, plan.godown_id) fm ON p.sku_id = fm.sku_id AND p.region_id = fm.region_id AND p.godown_id = fm.godown_id AND p.month_start = fm.first_m
             LEFT JOIN opening o ON o.sku_id = p.sku_id AND o.godown_id = p.godown_id
        ), rec AS (
         SELECT fm.sku_id,
            fm.region_id,
            fm.godown_id,
            fm.month_start,
            fm.opening_stock_at_start,
            fm.opening_stock_at_start - fm.demand_baseline AS projected_stock_before_prod,
            GREATEST(0::numeric, fm.target_stock - (fm.opening_stock_at_start - fm.demand_baseline)) AS production_qty,
            fm.opening_stock_at_start - fm.demand_baseline + GREATEST(0::numeric, fm.target_stock - (fm.opening_stock_at_start - fm.demand_baseline)) AS projected_stock_after_prod,
            fm.demand_baseline,
            fm.target_stock
           FROM first_month fm
        UNION ALL
         SELECT p.sku_id,
            p.region_id,
            p.godown_id,
            p.month_start,
            NULL::numeric AS opening_stock_at_start,
            r.projected_stock_after_prod - p.demand_baseline AS projected_stock_before_prod,
            GREATEST(0::numeric, p.target_stock - (r.projected_stock_after_prod - p.demand_baseline)) AS production_qty,
            r.projected_stock_after_prod - p.demand_baseline + GREATEST(0::numeric, p.target_stock - (r.projected_stock_after_prod - p.demand_baseline)) AS projected_stock_after_prod,
            p.demand_baseline,
            p.target_stock
           FROM rec r
             JOIN plan p ON p.sku_id = r.sku_id AND p.region_id = r.region_id AND p.godown_id = r.godown_id AND p.month_start = (r.month_start + '1 mon'::interval)::date
        )
 SELECT sku_id,
    region_id,
    godown_id,
    month_start,
    opening_stock_at_start,
    demand_baseline,
    target_stock,
    projected_stock_before_prod,
    production_qty,
    projected_stock_after_prod
   FROM rec
  ORDER BY sku_id, region_id, godown_id, month_start;

CREATE OR REPLACE VIEW public.v_product_bulk_consolidated_effective AS
WITH c AS (
         SELECT v.product_id,
            v.month_start,
            v.need_qty,
            v.preferred_batch_size,
            v.min_batch_size,
            v.max_batch_size,
            v.need_after_carry,
            v.adjusted_bulk_to_make,
            v.carry_to_next,
            v.needs_batch_ref AS needs_base_qty,
            v.source_rule
           FROM v_product_bulk_consolidated v
        ), ov AS (
         SELECT o.product_id,
            o.month_start,
            sum(o.delta_units) AS override_delta
           FROM production_qty_overrides o
          WHERE o.is_active = true
          GROUP BY o.product_id, o.month_start
        )
 SELECT c.product_id,
    c.month_start,
    c.need_qty,
    c.preferred_batch_size,
    c.min_batch_size,
    c.max_batch_size,
    c.need_after_carry,
    c.adjusted_bulk_to_make AS planned_make_qty,
    COALESCE(ov.override_delta, 0::numeric) AS override_delta,
    GREATEST(0::numeric, c.adjusted_bulk_to_make + COALESCE(ov.override_delta, 0::numeric)) AS final_make_qty,
    c.carry_to_next,
    c.needs_base_qty,
    c.source_rule
   FROM c
     LEFT JOIN ov ON ov.product_id = c.product_id AND ov.month_start = c.month_start
  ORDER BY c.product_id, c.month_start;

CREATE OR REPLACE FUNCTION public.refresh_supply_rollups()
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'app_private', 'pg_temp'
AS $function$
begin
  perform 1;
  refresh materialized view concurrently app_private.mv_system_plan_monthly;
  refresh materialized view concurrently app_private.mv_bottled_rollup;
  refresh materialized view concurrently app_private.mv_fg_bulk_rollup;
  refresh materialized view concurrently app_private.mv_wip_rollup;
  refresh materialized view concurrently app_private.mv_bmr_rollup;
end;
$function$;

CREATE OR REPLACE FUNCTION public.process_supply_rollup_refresh()
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'app_private', 'pg_temp'
AS $function$
declare
  req timestamptz;
  ran timestamptz;
  ok boolean := true;
begin
  select last_requested, last_run into req, ran
  from public.supply_rollup_refresh_queue
  where id = 1;

  if req is null or (ran is not null and ran >= req) then
    return;
  end if;

  begin
    refresh materialized view app_private.mv_bottled_rollup;
  exception when others then
    ok := false;
    raise notice 'Refresh failed for mv_bottled_rollup: %', sqlerrm;
  end;

  begin
    refresh materialized view app_private.mv_fg_bulk_rollup;
  exception when others then
    ok := false;
    raise notice 'Refresh failed for mv_fg_bulk_rollup: %', sqlerrm;
  end;

  begin
    refresh materialized view app_private.mv_wip_rollup;
  exception when others then
    ok := false;
    raise notice 'Refresh failed for mv_wip_rollup: %', sqlerrm;
  end;

  begin
    refresh materialized view app_private.mv_bmr_rollup;
  exception when others then
    ok := false;
    raise notice 'Refresh failed for mv_bmr_rollup: %', sqlerrm;
  end;

  if ok then
    update public.supply_rollup_refresh_queue
       set last_run = now()
     where id = 1;
  else
    raise notice 'One or more rollup refreshes failed; last_run not updated so it will retry.';
  end if;
end
$function$;

DROP INDEX app_private.uq_mv_system_plan_monthly;
DROP INDEX app_private.uq_mv_bottled_rollup;
DROP INDEX app_private.uq_mv_fg_bulk_rollup;
DROP INDEX app_private.uq_mv_wip_rollup;
DROP INDEX app_private.uq_mv_bmr_rollup;
COMMIT;
