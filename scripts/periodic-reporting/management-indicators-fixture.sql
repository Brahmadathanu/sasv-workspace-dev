-- Disposable fixture for the management indicators (synthetic only).  Runs in the origin-split fixture database, whose Finished Goods analytics equal the production preimage.
-- The report section function is the verbatim definition of an earlier migration (same sales branch); its helpers here are small synthetic stand-ins.
\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database() !~ 'fixture' THEN RAISE EXCEPTION 'refusing to run outside a disposable fixture database'; END IF; END $$;
ALTER TABLE public.godowns ADD COLUMN name text; UPDATE public.godowns SET name='Sample Godown '||code;
CREATE TABLE public.fixture_coverage(code text PRIMARY KEY, complete boolean); INSERT INTO public.fixture_coverage VALUES ('HO_IK',true),('KKD',true),('HO_OK',true);
CREATE TABLE public.fixture_evidence_calls(n int);
DO $$ DECLARE d text:=pg_get_functiondef('app_private.ei_fg_stock_evidence()'::regprocedure); a text:='jsonb_build_object(''HO_IK'',true,''KKD'',true,''HO_OK'',true)';
BEGIN IF position(a in d)=0 THEN RAISE EXCEPTION 'fixture anchor'; END IF; EXECUTE replace(d,a,'(SELECT jsonb_object_agg(code,complete) FROM public.fixture_coverage)'); END $$;
SET session_replication_role=replica;
INSERT INTO public.products(id,item,sub_group_id,status,uom_base,conversion_to_base,is_traded_product) SELECT i,'Synthetic Product '||i,1,'Active','g',1,false FROM generate_series(3000,3011) i;
INSERT INTO public.product_skus(id,product_id,pack_size,uom,is_active) SELECT i+10000,i,100,'g',true FROM generate_series(3000,3011) i;
SET session_replication_role=origin;
-- one SKU per case, at all three godowns (stock, forecast); IK carries the named case, OK and KKD are ordinary unless stated
CREATE TABLE public.fixture_case(sku bigint, code text, stock numeric, fc numeric, note text);
INSERT INTO public.fixture_case VALUES
 (13000,'HO_IK',0,10,'out of stock'),(13001,'HO_IK',5,10,'low'),(13002,'HO_IK',10,10,'exactly one month: not low'),(13003,'HO_IK',9.996,10,'rounds to one month: not low'),
 (13004,'HO_IK',-3,10,'negative'),(13005,'HO_IK',0,0,'no demand here: not critical'),(13006,'HO_IK',2,NULL,'forecast missing'),(13007,'HO_IK',500,10,'ample'),
 (13008,'HO_IK',0,NULL,'no forecast, no stock'),(13009,'HO_IK',NULL,12,'no stock row: zero while the godown is covered'),(13010,'HO_IK',1,30,'low'),(13011,'HO_IK',0,4,'out of stock'),
 (13000,'HO_OK',40,10,''),(13001,'HO_OK',0,10,'out of stock'),(13005,'HO_OK',1,10,'low'),(13000,'KKD',0,0,'not carried'),(13001,'KKD',7,10,'low'),(13007,'KKD',0,3,'out of stock');
INSERT INTO public.sku_stock_snapshot(sku_id,godown_id,qty_units,as_of_date,stock_value) SELECT f.sku,g.id,f.stock,current_date,f.stock*7 FROM public.fixture_case f JOIN public.godowns g USING(code) WHERE f.stock IS NOT NULL;
INSERT INTO public.sku_forecast_monthly_base(month_start,sku_id,godown_id,y_hat)
 SELECT (date_trunc('month',current_date)+CASE WHEN extract(day FROM current_date)>=25 THEN interval '1 month' ELSE interval '0' END)::date,f.sku,g.id,f.fc FROM public.fixture_case f JOIN public.godowns g USING(code) WHERE f.fc IS NOT NULL;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated, service_role;

CREATE SCHEMA periodic_private; CREATE TABLE periodic_private.wip_close(id int);
CREATE FUNCTION periodic_private.sales_availability(a date,b date) RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT jsonb_build_object('state',CASE WHEN b<'2026-01-01' THEN 'NO_SALES_DATA' WHEN b>'2026-11-28' THEN 'SOURCE_LAGS_REQUEST' ELSE 'AVAILABLE_THROUGH_REQUEST' END,'latest_mapped_date','2026-11-28') $$;
CREATE FUNCTION periodic_private.report_admission_v1() RETURNS void LANGUAGE sql AS '';
CREATE TABLE public.fixture_sales(district text, label text, v numeric); INSERT INTO public.fixture_sales SELECT i::text,'Sample District '||i,1000-i*10 FROM generate_series(1,14) i;
INSERT INTO public.fixture_sales VALUES (NULL,'Unresolved or missing',777),('99','Sample District without a value',NULL);
CREATE TABLE public.fixture_sales_calls(grp text, lim int, export boolean, f date, t date);
CREATE FUNCTION public.ei_sales_territory(p_from date DEFAULT NULL,p_to date DEFAULT NULL,p_group text DEFAULT 'region',p_period text DEFAULT 'mtd',p_filters jsonb DEFAULT '{}',p_sort text DEFAULT 'value_desc',
 p_limit integer DEFAULT 50,p_offset integer DEFAULT 0,p_export boolean DEFAULT false,p_include_dimensions boolean DEFAULT false,p_search text DEFAULT '') RETURNS jsonb LANGUAGE plpgsql VOLATILE AS $f$
DECLARE r jsonb; n int; tot numeric:=(SELECT sum(v) FROM public.fixture_sales);
BEGIN
 IF current_setting('fixture.sales',true)='denied' THEN RAISE insufficient_privilege; END IF;
 INSERT INTO public.fixture_sales_calls VALUES (p_group,p_limit,p_export,p_from,p_to);
 IF p_group='district' THEN
  SELECT count(*) INTO n FROM public.fixture_sales;
  SELECT jsonb_agg(jsonb_build_object('key',district,'label',label,'current',CASE WHEN v IS NOT NULL THEN jsonb_build_object('sales_value',v) END,'contribution_pct',100*v/tot) ORDER BY o) INTO r
   FROM (SELECT *,row_number() OVER (ORDER BY v DESC NULLS LAST) o FROM public.fixture_sales) x WHERE o<=p_limit;
 ELSE n:=2; r:=jsonb_build_array(jsonb_build_object('key','1','label','Sample Region A','current',jsonb_build_object('sales_value',tot-777)),jsonb_build_object('key',NULL,'label','Unresolved or missing','current',jsonb_build_object('sales_value',777))); END IF;
 RETURN jsonb_build_object('group',p_group,'rows',r,'total',n,'has_more',NOT p_export AND n>p_limit,'export_scope',CASE WHEN p_export THEN 'ALL_FILTERED' ELSE 'CURRENT_PAGE' END,'import_completeness','NOT_CERTIFIED',
  'periods',jsonb_build_array(jsonb_build_object('key','CURRENT','scope',jsonb_build_object('sales_value',tot),'scope_statuses',jsonb_build_object('CLASSIFIED',jsonb_build_object('sales_value',tot-777),'KYC_INCOMPLETE',jsonb_build_object('sales_value',777)))));
END $f$;
