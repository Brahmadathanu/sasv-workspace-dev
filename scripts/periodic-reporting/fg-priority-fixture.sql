-- Synthetic MRPs for the priority SKUs, after management-indicators-fixture.sql.  13000 and 13007 share one MRP; 13001 and 13005 have a separate Outside Kerala MRP; the others have none.
\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database() !~ 'fixture' THEN RAISE EXCEPTION 'refusing to run outside a disposable fixture database'; END IF; END $$;
CREATE TABLE public.fixture_mrp(sku_id bigint PRIMARY KEY, mrp_ik numeric, mrp_ok numeric); INSERT INTO public.fixture_mrp VALUES (13000,50,50),(13001,50,95),(13005,50,60),(13007,40,40);
CREATE OR REPLACE VIEW public.v_sku_mrp_current AS SELECT sku_id,mrp_ik,mrp_ok FROM public.fixture_mrp;
GRANT SELECT ON public.fixture_mrp,public.v_sku_mrp_current TO authenticated,service_role;
-- the forecast is recorded at every godown for the cases that are judged over more than one
SET session_replication_role=replica;
INSERT INTO public.products(id,item,sub_group_id,status,uom_base,conversion_to_base,is_traded_product) VALUES (3012,'Synthetic Traded 3012',1,'Active','g',1,true);
INSERT INTO public.product_skus(id,product_id,pack_size,uom,is_active) VALUES (13012,3012,100,'g',true);
SET session_replication_role=origin;
INSERT INTO public.fixture_case VALUES (13012,'HO_IK',1,50,'traded'),(13012,'HO_OK',0,0,''),(13012,'KKD',0,0,''),(13002,'HO_OK',0,0,''),(13002,'KKD',0,0,''),(13003,'HO_OK',0,0,''),(13003,'KKD',0,0,''),(13004,'HO_OK',0,0,''),(13004,'KKD',0,0,''),(13005,'KKD',0,0,''),(13007,'HO_OK',0,8,''),
 (13010,'HO_OK',2,30,''),(13010,'KKD',0,0,''),(13011,'HO_OK',0,6,''),(13011,'KKD',0,0,'');
INSERT INTO public.sku_stock_snapshot(sku_id,godown_id,qty_units,as_of_date,stock_value) SELECT f.sku,g.id,f.stock,current_date,f.stock*7 FROM public.fixture_case f JOIN public.godowns g USING(code)
 WHERE NOT EXISTS(SELECT 1 FROM public.sku_stock_snapshot x WHERE x.sku_id=f.sku AND x.godown_id=g.id AND x.as_of_date=current_date) AND f.stock IS NOT NULL;
INSERT INTO public.sku_forecast_monthly_base(month_start,sku_id,godown_id,y_hat)
 SELECT (date_trunc('month',current_date)+CASE WHEN extract(day FROM current_date)>=25 THEN interval '1 month' ELSE interval '0' END)::date m,f.sku,g.id,f.fc FROM public.fixture_case f JOIN public.godowns g USING(code)
 WHERE f.fc IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.sku_forecast_monthly_base x WHERE x.sku_id=f.sku AND x.godown_id=g.id);
