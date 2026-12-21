CREATE TABLE v_product_bulk_net_to_make_after_wip(product_id bigint,month_start date,net_bulk_after_wip numeric);
CREATE TABLE production_batch_size_ref(product_id bigint,is_active boolean,preferred_batch_size numeric,min_batch_size numeric,max_batch_size numeric);
CREATE TABLE production_qty_overrides(product_id bigint,month_start date,is_active boolean,delta_units numeric);
INSERT INTO production_batch_size_ref VALUES (1,true,100,NULL,NULL),(2,true,100,NULL,NULL);
INSERT INTO production_qty_overrides VALUES (1,'2026-12-01',true,-100),(2,'2026-12-01',true,20),(2,'2027-01-01',false,-100);
INSERT INTO v_product_bulk_net_to_make_after_wip VALUES
 (1,'2026-12-01',49),(1,'2027-01-01',20),(1,'2027-02-01',30),(1,'2027-03-01',60),
 (2,'2026-12-01',25),(2,'2027-01-01',20),(2,'2027-02-01',30),(2,'2027-03-01',20);
