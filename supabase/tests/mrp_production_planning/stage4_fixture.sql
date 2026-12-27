CREATE TABLE v_mrp_rm_procurement_pre_net_baseline_purchase_form (month_start date,rm_stock_item_id bigint,required_uom_id bigint,baseline_required_qty numeric,conversion_applied boolean);
CREATE TABLE v_mrp_rm_overlay_season_monthly_active (month_start date,rm_stock_item_id bigint,overlay_procure_qty numeric,overlay_run_id uuid);
CREATE TABLE inv_stock_item (id bigint,default_uom_id bigint);
CREATE TABLE inv_uom (id bigint,dimension_id bigint);
CREATE FUNCTION mrp_uom_factor_strict(bigint,bigint) RETURNS numeric LANGUAGE sql IMMUTABLE AS 'SELECT CASE WHEN $1 = $2 THEN 1 ELSE 0.001 END';
INSERT INTO inv_uom VALUES (1,1),(2,1);
INSERT INTO inv_stock_item VALUES (1,1);
INSERT INTO v_mrp_rm_procurement_pre_net_baseline_purchase_form VALUES ('2027-01-01',1,2,5000,true);
INSERT INTO v_mrp_rm_overlay_season_monthly_active VALUES ('2027-01-01',1,2000,'00000000-0000-0000-0000-000000000001'),('2026-12-01',1,3000,'00000000-0000-0000-0000-000000000001');
