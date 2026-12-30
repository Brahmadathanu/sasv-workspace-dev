\set ON_ERROR_STOP on
\set u5 '00000000-0000-0000-0000-0000000000a5'
\set u4 '00000000-0000-0000-0000-0000000000a4'
SET client_min_messages=notice;
-- ---- Finished Goods by godown -------------------------------------------------------------------------------------------------------------
CREATE TEMP TABLE got AS SELECT public.t_as(:'u5','authenticated','SELECT public.get_mis_finished_goods_scope_analytics() a')->0->'a' a;
SELECT public.t_ok((SELECT a-'by_godown' FROM got)=(SELECT a FROM public.fg_before),'every existing Finished Goods key and value is unchanged');
-- counted a second way, from the source tables alone
CREATE TEMP TABLE want AS SELECT g.code,g.name,count(*) FILTER (WHERE f.y_hat>0) applicable,count(*) FILTER (WHERE f.y_hat>0 AND coalesce(s.qty_units,0)=0) zero,
  count(*) FILTER (WHERE f.y_hat>0 AND s.qty_units>0 AND round(s.qty_units/nullif(f.y_hat,0),3)<1) low,count(*) FILTER (WHERE f.y_hat>0 AND s.qty_units<0) neg,sum(coalesce(s.stock_value,0)) val
 FROM public.godowns g CROSS JOIN public.product_skus k JOIN public.products p ON p.id=k.product_id
 LEFT JOIN public.sku_stock_snapshot s ON s.sku_id=k.id AND s.godown_id=g.id AND s.as_of_date=current_date
 LEFT JOIN public.sku_forecast_monthly_base f ON f.sku_id=k.id AND f.godown_id=g.id AND f.month_start=(date_trunc('month',current_date)+CASE WHEN extract(day FROM current_date)>=25 THEN interval '1 month' ELSE interval '0' END)::date
 WHERE k.is_active OR (p.is_traded_product AND EXISTS(SELECT 1 FROM public.sku_stock_snapshot h WHERE h.sku_id=k.id AND h.as_of_date=current_date)) GROUP BY 1,2;
SELECT public.t_ok((SELECT count(*)=3 AND bool_and(x->>'name'=w.name AND (x->>'applicable_skus')::int=w.applicable AND (x->>'out_of_stock_skus')::int=w.zero AND (x->>'low_skus')::int=w.low
   AND (x->>'negative_skus')::int=w.neg AND (x->>'stock_value')::numeric=w.val) FROM got,jsonb_array_elements(a#>'{by_godown,rows}') x JOIN want w ON w.code=x->>'code'),'godown counts and values equal an independent count from the source tables');
SELECT public.t_ok((SELECT (x->>'out_of_stock_skus')::int=3 AND (x->>'low_skus')::int=3 AND (x->>'negative_skus')::int=1 FROM got,jsonb_array_elements(a#>'{by_godown,rows}') x WHERE x->>'code'='HO_IK'),
 'the named cases: one month exactly or rounded to it is not low; no demand and no forecast are never critical; the two counts do not overlap');
SELECT public.t_ok((SELECT sum((x->>'stock_value')::numeric)=(SELECT (a#>>'{scope,stock_value,overall}')::numeric FROM got) FROM got,jsonb_array_elements(a#>'{by_godown,rows}') x),'godown values sum to the total');
SELECT public.t_ok((SELECT string_agg(x->>'code',',')='HO_IK,HO_OK,KKD' FROM got,jsonb_array_elements(a#>'{by_godown,rows}') x),'one fixed godown order');
SELECT public.t_ok(public.t_as(:'u4','authenticated','SELECT public.get_mis_finished_goods_scope_analytics()')->>'error'='42501' AND public.t_as(NULL,'anon','SELECT public.get_mis_finished_goods_scope_analytics()')->>'error'='42501','readers without the lens are still refused');
UPDATE public.fixture_coverage SET complete=false WHERE code='KKD';
SELECT public.t_ok((SELECT x->'stock_value'='null'::jsonb AND (x->>'not_assessed_skus')::int>0 AND (x->>'out_of_stock_skus')::int=(SELECT count(*) FROM public.fixture_case WHERE code='KKD' AND fc>0 AND stock=0)
  FROM jsonb_array_elements(public.t_as(:'u5','authenticated','SELECT public.get_mis_finished_goods_scope_analytics() a')->0->'a'#>'{by_godown,rows}') x WHERE x->>'code'='KKD'),'a godown without accepted stock evidence gives no value, and its missing rows are not counted as out of stock');
UPDATE public.fixture_coverage SET complete=true;
-- ---- Sales by district ------------------------------------------------------------------------------------------------------------------------
CREATE FUNCTION pg_temp.sec(k text,f text,t text,complete boolean DEFAULT true) RETURNS jsonb LANGUAGE sql AS $$ SELECT periodic_private.section_v1(jsonb_build_object('kind','weekly','from',f,'to',t,'mtd_from','2026-11-01','report_id','r',
 'capabilities','{"lenses":{"sales":{"view":true}}}'::jsonb),'{}',k,200,0,complete)-'retrieved_at' $$;
TRUNCATE public.fixture_sales_calls;
CREATE TEMP TABLE sec1 AS SELECT pg_temp.sec('sales_territory','2026-11-20','2026-11-26') j;
SELECT public.t_ok((SELECT j#-'{data,districts}' FROM sec1)=(SELECT j FROM public.section_before),'every existing key of the section is unchanged');
SELECT public.t_ok((SELECT count(*)=2 AND bool_and(CASE WHEN grp='district' THEN NOT export AND lim=200 ELSE export END) FROM public.fixture_sales_calls),'one extra read, in the page form');
SELECT public.t_ok((SELECT j#>>'{data,districts,contract}'='SALES_DISTRICTS_V1' AND jsonb_array_length(j#>'{data,districts,rows}')=10 AND j#>>'{data,districts,rows,0,label}'='Sample District 1' AND (j#>>'{data,districts,rows,0,sales_value}')::numeric=990
  AND (j#>>'{data,districts,districts}')::int=14 AND (j#>>'{data,districts,without_district_value}')::numeric=777 AND (j#>>'{data,districts,complete}')::boolean FROM sec1),'ten leading districts, the count, and the value without a district');
SELECT public.t_ok((SELECT (SELECT sum(v) FROM public.fixture_sales WHERE district IS NOT NULL)+(j#>>'{data,districts,without_district_value}')::numeric=(j#>>'{data,districts,scope_value}')::numeric FROM sec1),'districts and the value without a district sum to the period sales');
SELECT public.t_ok(NOT pg_temp.sec('sales_products','2026-11-20','2026-11-26')->'data' ? 'districts' AND NOT pg_temp.sec('sales_territory','2026-11-20','2026-11-26',false)->'data' ? 'districts','no other section and no paged read gains the key');
SELECT public.t_ok(NOT pg_temp.sec('sales_territory','2025-11-20','2025-11-26')->'data' ? 'districts','a period without sales data asks for no districts');
TRUNCATE public.fixture_sales_calls; SELECT pg_temp.sec('sales_territory','2026-11-24','2026-11-30') IS NOT NULL AS lagging \gset
SELECT public.t_ok((SELECT bool_and(t='2026-11-28') AND count(*)=2 FROM public.fixture_sales_calls),'when the source lags, districts stop at the same day as the region');
INSERT INTO public.fixture_sales SELECT (1000+i)::text,'Sample District '||(1000+i),i/1000.0 FROM generate_series(1,250) i;
SELECT public.t_ok((SELECT NOT (j#>>'{data,districts,complete}')::boolean AND j#>'{data,districts,without_district_value}'='null'::jsonb AND jsonb_array_length(j#>'{data,districts,rows}')=10 FROM (SELECT pg_temp.sec('sales_territory','2026-11-20','2026-11-26') j) z),'a longer list says it is not complete and gives no value without a district');
DELETE FROM public.fixture_sales WHERE district::int>=1000;
SET fixture.sales='denied'; SELECT public.t_ok(pg_temp.sec('sales_territory','2026-11-20','2026-11-26')->>'status'='WITHHELD','a reader without sales access still gets nothing'); RESET fixture.sales;
SELECT public.t_ok(NOT has_function_privilege('authenticated','periodic_private.sales_districts_v1(date,date)','execute') AND NOT has_function_privilege('anon','periodic_private.sales_districts_v1(date,date)','execute'),'the helper is not callable by clients');
\echo MANAGEMENT_INDICATORS_ACCEPTANCE_PASS
