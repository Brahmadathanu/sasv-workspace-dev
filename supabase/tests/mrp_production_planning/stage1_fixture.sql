CREATE SCHEMA app_private;
CREATE TABLE products (id bigint PRIMARY KEY, status text);
CREATE TABLE product_skus (id bigint PRIMARY KEY, product_id bigint, is_active boolean);
CREATE TABLE sku_stock_snapshot (sku_id bigint, godown_id int, qty_units numeric, as_of_date date);
CREATE TABLE v_forecast_plan_12m (sku_id bigint, region_id int, godown_id int, month_start date, demand_baseline numeric, supply_llt numeric, supply_seasonal numeric, supply_final numeric);
CREATE VIEW public.v_forecast_production_plan_godown WITH (security_invoker=true) AS
SELECT sku_id, region_id, godown_id, month_start, 0::numeric opening_stock_at_start, demand_baseline, supply_final target_stock, 0::numeric projected_stock_before_prod, 0::numeric production_qty, 0::numeric projected_stock_after_prod
FROM public.v_forecast_plan_12m;
CREATE TABLE production_qty_overrides (product_id bigint, month_start date, delta_units numeric, is_active boolean);
CREATE TABLE v_product_bulk_consolidated (
 product_id bigint, month_start date, need_qty numeric, preferred_batch_size numeric, min_batch_size numeric,
 max_batch_size numeric, need_after_carry numeric, adjusted_bulk_to_make numeric, carry_to_next numeric,
 needs_batch_ref boolean, source_rule text
);
CREATE VIEW public.v_product_bulk_consolidated_effective AS SELECT
 product_id, month_start, need_qty, preferred_batch_size, min_batch_size, max_batch_size,
 need_after_carry, adjusted_bulk_to_make planned_make_qty, 0::numeric override_delta,
 adjusted_bulk_to_make final_make_qty, carry_to_next, needs_batch_ref needs_base_qty, source_rule
FROM public.v_product_bulk_consolidated;
CREATE MATERIALIZED VIEW app_private.mv_forecast_plan_12m AS SELECT * FROM public.v_forecast_plan_12m;
CREATE UNIQUE INDEX ON app_private.mv_forecast_plan_12m (sku_id,region_id,godown_id,month_start);
CREATE MATERIALIZED VIEW app_private.mv_system_plan_monthly AS
SELECT product_id,month_start,final_make_qty FROM public.v_product_bulk_consolidated_effective;
CREATE MATERIALIZED VIEW app_private.mv_bottled_rollup AS SELECT id product_id FROM public.products;
CREATE MATERIALIZED VIEW app_private.mv_fg_bulk_rollup AS SELECT id product_id FROM public.products;
CREATE MATERIALIZED VIEW app_private.mv_wip_rollup AS SELECT id product_id FROM public.products;
CREATE MATERIALIZED VIEW app_private.mv_bmr_rollup AS SELECT id product_id FROM public.products;
CREATE TABLE public.supply_rollup_refresh_queue(id int primary key, last_requested timestamptz,last_run timestamptz);
INSERT INTO public.supply_rollup_refresh_queue VALUES (1,now(),null);
CREATE FUNCTION public.mark_supply_rollups_dirty() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE public.supply_rollup_refresh_queue SET last_requested = clock_timestamp() WHERE id=1;
 RETURN NULL;
END
$$;
CREATE TABLE public.sku_forecast_monthly_base (sku_id bigint);
CREATE TABLE public.forecast_demand_overrides (sku_id bigint);
CREATE TABLE public.sku_forecast_monthly_llt (sku_id bigint);
CREATE TABLE public.sku_forecast_monthly_seasonal (sku_id bigint);
CREATE TABLE public.production_batch_size_ref (product_id bigint);
INSERT INTO public.products VALUES (1,'Active'),(2,'Active'),(3,'Inactive'),(4,'Inactive'),(5,'Active');
INSERT INTO public.product_skus VALUES (1,1,true),(2,2,false),(3,3,true),(4,4,false);
INSERT INTO public.v_forecast_plan_12m
SELECT id,1,1,date_trunc('month',current_date + case when extract(day from current_date)>25 then 15 else 0 end)::date,10,11,12,12 FROM public.product_skus;
INSERT INTO public.v_product_bulk_consolidated (product_id,month_start,adjusted_bulk_to_make)
SELECT id,date_trunc('month',current_date)::date,10 FROM public.products;
INSERT INTO public.production_qty_overrides
SELECT id,date_trunc('month',current_date)::date,2,true FROM public.products;
