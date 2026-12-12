CREATE TABLE v_mrp_horizon_active (horizon_start date,horizon_end date,overlay_run_id uuid);
CREATE TABLE inv_stock_item_moq_policy (stock_item_id bigint,material_kind text,moq_qty numeric,uom_id bigint,is_active boolean,effective_from date,effective_to date);
CREATE TABLE inv_uom (id bigint,dimension_id bigint);
CREATE TABLE v_mrp_material_month_grid (material_kind text,stock_item_id bigint,stock_item_name text,uom_id bigint,uom_code text,month_start date,gross_required_qty numeric,opening_qty_anchor numeric);
INSERT INTO inv_uom VALUES (1,1);
INSERT INTO inv_stock_item_moq_policy VALUES (1,'raw_material',40,1,true,null,null),(1,'raw_material',30,1,true,null,null);
INSERT INTO v_mrp_material_month_grid
SELECT 'raw_material',1,'Test',1,'Kg',d::date,10,5 FROM generate_series('2026-12-01'::date,'2027-03-01'::date,interval '1 month') d;
