CREATE SCHEMA auth;
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS 'SELECT null::uuid';
CREATE FUNCTION public.app_has_permission_core(uuid,text,text) RETURNS boolean LANGUAGE sql AS 'SELECT true';
CREATE TABLE products(id bigint PRIMARY KEY,item text,malayalam_name text,status text);
CREATE TABLE product_skus(id bigint PRIMARY KEY,product_id bigint,pack_size numeric,uom text,is_active boolean);
CREATE TABLE godowns(id integer PRIMARY KEY,code text,region_id int);
CREATE TABLE sku_forecast_monthly_base(sku_id bigint,region_id int,godown_id int,month_start date,y_hat numeric);
CREATE TABLE forecast_demand_overrides(sku_id bigint,region_id int,godown_id int,month_start date,delta_units numeric,is_active boolean,source text);
INSERT INTO products VALUES (1,'Active product',NULL,'Active'),(2,'Inactive product',NULL,'Inactive');
INSERT INTO product_skus VALUES (1,1,1,'kg',true),(2,1,1,'kg',true),(3,2,1,'kg',true),(4,1,1,'kg',false);
INSERT INTO godowns VALUES (1,'HO_IK',1),(3,'KKD',1);
INSERT INTO sku_forecast_monthly_base VALUES (1,1,1,'2026-12-01',60),(1,1,3,'2026-12-01',40);
INSERT INTO forecast_demand_overrides VALUES (1,1,1,'2026-12-01',55,true,'MARKETING'),(2,1,1,'2026-11-01',18,true,'MARKETING');
