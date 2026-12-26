-- Disposable fixture data for the origin-split correction (never a linked database). Mirrors the production situation: 8-product / 10-SKU traded
-- stock held under INACTIVE SKUs (here reduced to 1 product / 2 SKUs with distinct values so doubling or omission is detectable).
\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database() !~ 'fixture' THEN RAISE EXCEPTION 'refusing to run outside a disposable fixture database'; END IF; END $$;
INSERT INTO public.fixture_permissions(uid, module, can_edit) VALUES
 ('00000000-0000-0000-0000-0000000000a1','module:stock-checker',false),                                         -- u1 stock checker only
 ('00000000-0000-0000-0000-0000000000a2','module:fill-planner',false),                                          -- u2 fill planner only
 ('00000000-0000-0000-0000-0000000000a3','module:stock-checker',false),('00000000-0000-0000-0000-0000000000a3','module:fill-planner',false), -- u3 both (owner-like)
 ('00000000-0000-0000-0000-0000000000a5','lens:finished-goods',false),                                          -- u5 executive lens only
 ('00000000-0000-0000-0000-0000000000a6','module:stock-checker',false),('00000000-0000-0000-0000-0000000000a6','module:fill-planner',false),('00000000-0000-0000-0000-0000000000a6','lens:finished-goods',false), -- u6 both + lens
 ('00000000-0000-0000-0000-0000000000a7','module:stock-checker',false),('00000000-0000-0000-0000-0000000000a7','lens:finished-goods',false);  -- u7 stock checker + lens
-- u4 (a4) = authenticated, no module rights
INSERT INTO public.products(id,item,sub_group_id,status,uom_base,conversion_to_base,is_traded_product) VALUES
 (100,'Manufactured Oil',1,'Active','g',1,false),
 (200,'Traded Soap',1,'Active','g',1,true);
INSERT INTO public.product_skus(id,product_id,pack_size,uom,is_active,is_sample) VALUES
 (1000,100,100,'g',false,false),     -- active manufactured SKU
 (1003,100,10,'g',false,true),       -- active manufactured SAMPLE SKU
 (1002,100,50,'g',false,false),     -- INACTIVE manufactured SKU holding stock: must stay hidden exactly as before
 (2000,200,75,'g',false,false),     -- traded, commercially inactive, holds stock
 (2001,200,15,'g',false,true);      -- traded sample, commercially inactive, holds stock
-- manufactured SKUs activate through the real guard with their manufacturing controls present; the traded SKU never gets any
INSERT INTO public.fixture_activation_ready(sku_id,pm_bom,batch_size,route,mrp,selling) VALUES (1000,true,true,true,true,true),(1003,true,true,true,true,true),(2000,false,false,false,true,true);
INSERT INTO public.production_batch_size_ref(product_id,is_active,effective_from) VALUES (100,true,'2020-01-01');
UPDATE public.product_skus SET is_active = true WHERE id IN (1000,1003);
INSERT INTO public.sku_stock_snapshot(sku_id,godown_id,qty_units,as_of_date,stock_value) VALUES
 (1000,1,10,current_date,100),(1000,2,5,current_date,50),(1000,3,2,current_date,20),
 (1003,1,4,current_date,40),
 (1002,1,5,current_date,55),
 (2000,1,8,current_date,800),(2000,2,4,current_date,400),(2000,3,2,current_date,200),
 (2001,1,3,current_date,300);
INSERT INTO public.sku_forecast_monthly_base(month_start,sku_id,godown_id,y_hat)
 SELECT (date_trunc('month', current_date) + CASE WHEN extract(day FROM current_date) >= 25 THEN interval '1 month' ELSE interval '0' END)::date, 1000, 1, 20;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated, service_role;
SELECT 'EI_FINAL_CLOSURE_ORIGIN_DATA_READY' AS notice;
