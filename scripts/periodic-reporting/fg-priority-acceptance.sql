\set ON_ERROR_STOP on
\set u5 '00000000-0000-0000-0000-0000000000a5'
\set u4 '00000000-0000-0000-0000-0000000000a4'
SET client_min_messages=notice;
CREATE TEMP TABLE got AS SELECT public.t_as(:'u5','authenticated','SELECT public.get_mis_finished_goods_scope_analytics() a')->0->'a' a;
SELECT public.t_ok((SELECT a-'priority_skus' FROM got)=(SELECT a FROM public.fgp_before),'every existing Finished Goods key and value is unchanged, by_godown included');
CREATE TEMP TABLE r AS SELECT x.* FROM got,jsonb_to_recordset(a#>'{priority_skus,rows}') x(rank int,sku_id bigint,item text,market text,state text,stock numeric,monthly_demand numeric);
-- counted a second way, from the source tables alone
CREATE TEMP TABLE want AS WITH b AS (SELECT k.id,g.code,coalesce(s.qty_units,0) st,f.y_hat fc,m.mrp_ik,m.mrp_ok FROM public.product_skus k CROSS JOIN public.godowns g
   LEFT JOIN public.sku_stock_snapshot s ON s.sku_id=k.id AND s.godown_id=g.id AND s.as_of_date=current_date
   LEFT JOIN public.sku_forecast_monthly_base f ON f.sku_id=k.id AND f.godown_id=g.id AND f.month_start=(date_trunc('month',current_date)+CASE WHEN extract(day FROM current_date)>=25 THEN interval '1 month' ELSE interval '0' END)::date
   LEFT JOIN public.fixture_mrp m ON m.sku_id=k.id WHERE k.is_active),
  g AS (SELECT id,CASE WHEN mrp_ik<>mrp_ok THEN CASE WHEN code='HO_OK' THEN 'OUTSIDE_KERALA' ELSE 'KERALA' END ELSE 'ALL' END market,sum(st) st,CASE WHEN count(fc)=count(*) THEN sum(fc) END fc FROM b GROUP BY 1,2)
 SELECT *,CASE WHEN st=0 THEN 'OUT_OF_STOCK' ELSE 'LOW' END state FROM g WHERE fc>0 AND st>=0 AND round(st/fc,3)<1;
SELECT public.t_ok((SELECT count(*) FROM want)>0 AND NOT EXISTS((SELECT id,market,state,st,fc FROM want) EXCEPT (SELECT sku_id,market,state,stock,monthly_demand FROM r)) AND NOT EXISTS((SELECT sku_id,market,state,stock,monthly_demand FROM r) EXCEPT (SELECT id,market,state,st,fc FROM want)),
 'the priority SKUs equal an independent reading of the source tables');
SELECT public.t_ok((SELECT (a#>>'{priority_skus,out_of_stock_skus}')::int=(SELECT count(DISTINCT id) FROM want WHERE state='OUT_OF_STOCK') AND (a#>>'{priority_skus,low_skus}')::int=(SELECT count(DISTINCT id) FROM want w WHERE state='LOW' AND NOT EXISTS(SELECT 1 FROM want o WHERE o.id=w.id AND o.state='OUT_OF_STOCK'))
  AND (a#>>'{priority_skus,positions}')::int=(SELECT count(*) FROM want) FROM got),'the counts are distinct SKUs and do not overlap');
SELECT public.t_ok(NOT EXISTS(SELECT 1 FROM r WHERE sku_id=13000),'same MRP: zero at Head Office Inside Kerala with enough stock at another godown is not a shortage');
SELECT public.t_ok(NOT EXISTS(SELECT 1 FROM r WHERE sku_id=13007),'same MRP: zero Outside Kerala and at Kozhikode with ample stock Inside Kerala is not a shortage');
SELECT public.t_ok((SELECT count(*)=1 AND bool_and(state='OUT_OF_STOCK' AND stock=0) FROM r WHERE sku_id=13001 AND market='OUTSIDE_KERALA'),'separate MRP: zero Outside Kerala is a shortage there, whatever is held Inside Kerala');
SELECT public.t_ok((SELECT count(*)=1 AND bool_and(market='OUTSIDE_KERALA' AND state='LOW') FROM r WHERE sku_id=13005),'separate MRP: a market without demand is never short');
SELECT public.t_ok((SELECT bool_and(market='ALL') AND count(*)=2 FROM r WHERE sku_id IN (13010,13011)),'without both MRPs the SKU is judged over all godowns');
SELECT public.t_ok(NOT EXISTS(SELECT 1 FROM r WHERE sku_id IN (13002,13003)),'exactly one month, or rounding to it, is not low');
SELECT public.t_ok((SELECT (a#>>'{priority_skus,negative_skus}')::int=1 FROM got) AND NOT EXISTS(SELECT 1 FROM r WHERE sku_id=13004),'negative stock is counted apart');
SELECT public.t_ok(NOT EXISTS(SELECT 1 FROM r WHERE sku_id IN (13006,13008)) AND (SELECT (a#>>'{priority_skus,not_assessed_skus}')::int>=2 FROM got),'a missing forecast is counted as not assessed, never as a shortage');
SELECT public.t_ok((SELECT bool_and(rank=n) FROM (SELECT rank,row_number() OVER (ORDER BY monthly_demand-stock DESC,monthly_demand DESC,item,sku_id,market) n FROM r) z),'the largest shortfall against one month of demand comes first');
SELECT public.t_ok(public.t_as(:'u4','authenticated','SELECT public.get_mis_finished_goods_scope_analytics()')->>'error'='42501' AND public.t_as(NULL,'anon','SELECT public.get_mis_finished_goods_scope_analytics()')->>'error'='42501','readers without the lens are still refused');
UPDATE public.fixture_coverage SET complete=false WHERE code='KKD';
SELECT public.t_ok(NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.t_as(:'u5','authenticated','SELECT public.get_mis_finished_goods_scope_analytics() a')->0->'a'#>'{priority_skus,rows}') x WHERE x->>'market'<>'OUTSIDE_KERALA' AND x->>'state'='OUT_OF_STOCK'
  AND NOT EXISTS(SELECT 1 FROM public.fixture_case f WHERE f.code='KKD' AND f.sku=(x->>'sku_id')::bigint AND f.stock IS NOT NULL)),'a godown without accepted stock evidence never makes a SKU out of stock');
UPDATE public.fixture_coverage SET complete=true;
\echo FG_PRIORITY_ACCEPTANCE_PASS
