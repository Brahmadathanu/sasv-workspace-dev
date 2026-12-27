CREATE TABLE mrp_rm_overlay_season_runs(overlay_run_id uuid PRIMARY KEY,plan_start date,plan_end date,built_at timestamptz,built_by text,notes text,is_active bool);
CREATE TABLE mrp_rm_overlay_season_detail(overlay_run_id uuid,baseline_month_start date,product_id bigint,rm_stock_item_id bigint,baseline_qty numeric,procure_month_start date,procure_qty numeric,season_profile_id bigint,weight_used numeric,created_at timestamptz);
CREATE TABLE mrp_rm_plan_month_runs(mrp_run_id uuid,month_start date,is_active bool);
CREATE TABLE mrp_rm_plan_detail(mrp_run_id uuid,month_start date,top_product_id bigint,stock_item_id bigint,required_qty numeric,required_uom_id bigint);
CREATE TABLE inv_stock_item_season_profile(stock_item_id bigint,season_profile_id bigint,is_active bool);
CREATE TABLE season_profile(id bigint,entity_kind text);
CREATE TABLE season_profile_weight(season_profile_id bigint,month_num integer,weight numeric);
CREATE TABLE season_profile_month(season_profile_id bigint,month_num integer,is_active bool);
CREATE TABLE inv_rm_form_conversion(consume_stock_item_id bigint,purchase_stock_item_id bigint,factor numeric,is_active bool,effective_to date,effective_from date);
CREATE VIEW v_mrp_horizon_active AS SELECT overlay_run_id,plan_start AS horizon_start,plan_end AS horizon_end FROM mrp_rm_overlay_season_runs WHERE is_active ORDER BY built_at DESC LIMIT 1;
CREATE VIEW v_mrp_rm_procurement_pre_net_baseline AS
SELECT month_start,stock_item_id AS rm_stock_item_id,required_uom_id,sum(required_qty) baseline_required_qty FROM mrp_rm_plan_detail GROUP BY 1,2,3;
INSERT INTO mrp_rm_plan_month_runs VALUES ('00000000-0000-0000-0000-000000000001','2027-01-01',true);
INSERT INTO mrp_rm_plan_detail VALUES
 ('00000000-0000-0000-0000-000000000001','2027-01-01',1,1,120,1),
 ('00000000-0000-0000-0000-000000000001','2027-01-01',1,2,50,1);
INSERT INTO inv_stock_item_season_profile VALUES (1,1,true);
INSERT INTO season_profile VALUES (1,'raw_material');
INSERT INTO season_profile_weight VALUES (1,12,1),(1,1,1),(1,2,1);
INSERT INTO inv_rm_form_conversion VALUES (1,3,2,true,NULL,NULL);
