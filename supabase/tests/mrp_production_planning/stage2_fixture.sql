CREATE TABLE v_forecast_production_plan_net_sku (month_start date, sku_id bigint, net_production_qty numeric, demand_baseline numeric);
CREATE TABLE v_sku_catalog_enriched (sku_id bigint, product_id bigint, pack_size numeric, conversion_to_base numeric, is_active boolean, status text);
CREATE TABLE v_product_bulk_consolidated_effective (product_id bigint, month_start date, final_make_qty numeric);
CREATE TABLE v_product_bulk_net_to_make (product_id bigint, month_start date, soh_applied numeric);
CREATE TABLE v_product_bulk_net_to_make_after_wip (product_id bigint, month_start date, wip_deducted_this_month numeric);
CREATE TABLE v_sku_plm_requirement_unit (sku_id bigint, stock_item_id bigint, qty_required_unit_final numeric, is_optional boolean, stock_item_name text, uom_code text);
CREATE TABLE mrp_plm_fill_plan_monthly (
  horizon_start date, horizon_end date, product_id bigint, sku_id bigint, region_code text,
  plm_stock_item_id bigint, plm_qty_per_unit numeric, planned_plm_qty numeric, forecast_units_pm numeric,
  is_optional_plm boolean, units_to_fill int, used_base_qty numeric, plm_name text, plm_uom text,
  CONSTRAINT mrp_plm_fill_plan_monthly_pk PRIMARY KEY (horizon_start, product_id, sku_id, region_code, plm_stock_item_id)
);
INSERT INTO v_sku_catalog_enriched VALUES (1,1,1,1,true,'Active'), (2,1,6,0.5,true,'Active'), (3,1,1,1,false,'Active');
INSERT INTO v_forecast_production_plan_net_sku VALUES
 ('2026-12-01',1,10,20), ('2026-12-01',2,10,20), ('2026-12-01',3,1000,1000),
 ('2027-01-01',1,10,20), ('2027-01-01',2,10,20);
INSERT INTO v_product_bulk_consolidated_effective VALUES (1,'2026-12-01',23), (1,'2027-01-01',0);
INSERT INTO v_product_bulk_net_to_make VALUES (1,'2026-12-01',10), (1,'2027-01-01',21);
INSERT INTO v_product_bulk_net_to_make_after_wip VALUES (1,'2026-12-01',9), (1,'2027-01-01',1);
INSERT INTO v_sku_plm_requirement_unit VALUES (1,10,1,false,'jar','Nos'),(1,11,0.1,true,'carton','Nos'),(2,12,1.05,false,'large jar','Nos');
