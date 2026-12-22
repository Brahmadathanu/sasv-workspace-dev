-- AFTER the correction: the four permission combinations, Fill Planner exclusion, unchanged manufactured results, consistency, denials. Fixture only.
\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database() !~ 'fixture' THEN RAISE EXCEPTION 'refusing to run outside a disposable fixture database'; END IF; END $$;
\set u1 '00000000-0000-0000-0000-0000000000a1'
\set u2 '00000000-0000-0000-0000-0000000000a2'
\set u3 '00000000-0000-0000-0000-0000000000a3'
\set u4 '00000000-0000-0000-0000-0000000000a4'
\set u5 '00000000-0000-0000-0000-0000000000a5'
\set u6 '00000000-0000-0000-0000-0000000000a6'
\set u7 '00000000-0000-0000-0000-0000000000a7'
-- 1. four combinations of (stock-checker, fill-planner) on the SKU-level view ---------------------------------------------------------------
SELECT public.t_ok((SELECT bool_and(jsonb_array_length(public.t_as(u,'authenticated','SELECT sku_id FROM public.v_stock_checker')) = 4 AND
   public.t_as(u,'authenticated','SELECT array_agg(sku_id ORDER BY sku_id) a FROM public.v_stock_checker')->0->'a' = '[1000,1003,2000,2001]'::jsonb) FROM (VALUES (:'u1'),(:'u3'),(:'u6'),(:'u7')) x(u)),
   'every stock-checker holder (alone, with fill-planner, with lens) sees both manufactured and both held traded SKUs, inactive ones included');
SELECT public.t_ok(public.t_as(:'u2','authenticated','SELECT array_agg(sku_id ORDER BY sku_id) a FROM public.v_stock_checker')->0->'a' = '[1000,1003]'::jsonb, 'fill-planner-only user: manufactured only, no traded stock (not a stock-checker holder)');
SELECT public.t_ok(public.t_as(NULL,'service_role','SELECT array_agg(sku_id ORDER BY sku_id) a FROM public.v_stock_checker')->0->'a' = '[1000,1003]'::jsonb, 'reporting job: manufactured only (unchanged)');
SELECT public.t_ok(public.t_as(:'u4','authenticated','SELECT * FROM public.v_stock_checker') = '[]'::jsonb AND public.t_as(:'u5','authenticated','SELECT * FROM public.v_stock_checker') = '[]'::jsonb, 'authenticated without stock rights / lens-only: no rows');
SELECT public.t_ok(public.t_as(NULL,'anon','SELECT * FROM public.v_stock_checker')->>'error' = '42501' AND public.t_as(NULL,'anon','SELECT public.stock_checker_query(''{}''::jsonb)')->>'error' = '42501', 'anon denied on the view and the RPC');
-- 2. identical valuation, no duplicates, no inflation --------------------------------------------------------------------------------------
SELECT public.t_ok((SELECT bool_and((x->>'v')::numeric = 1910 AND (x->>'n')::int = 4 AND (x->>'t')::numeric = 1700) FROM (SELECT public.t_as(u,'authenticated','SELECT sum(stock_value_overall) v, count(*) n, sum(stock_value_overall) FILTER (WHERE sku_id >= 2000) t FROM public.v_stock_checker')->0 x FROM (VALUES (:'u1'),(:'u3'),(:'u6'),(:'u7')) y(u)) z),
   'valuation 1910 = 210 manufactured + 1700 traded for every stock-checker holder; no duplicate rows, no inflation');
SELECT public.t_ok((SELECT count(*) = count(DISTINCT sku_id) FROM public.v_stock_checker), 'one row per SKU (no duplicates from branch overlap)');
-- 3. stock_checker_query is identical for stock-checker holders irrespective of fill-planner (pagination / filters / totals / sort / samples) ----
CREATE TEMP TABLE qs(name text, args text);
INSERT INTO qs VALUES ('all','''{}''::jsonb, 1, 50'),('traded_only','''{"traded":"only"}''::jsonb, 1, 50, ''stock_value_overall'', ''desc'''),('traded_excl','''{"traded":"exclude"}''::jsonb, 1, 50'),
 ('samples','''{"quick":{"samples":true}}''::jsonb, 1, 50'),('product','''{"product_id":200}''::jsonb, 1, 50'),('page1','''{}''::jsonb, 1, 2, ''item'', ''asc'''),('page2','''{}''::jsonb, 2, 2, ''item'', ''asc'''),('page3','''{}''::jsonb, 3, 2, ''item'', ''asc''');
SELECT public.t_ok((SELECT bool_and(public.t_as(:'u1','authenticated','SELECT public.stock_checker_query('||args||') q') = public.t_as(:'u3','authenticated','SELECT public.stock_checker_query('||args||') q')
                       AND public.t_as(:'u1','authenticated','SELECT public.stock_checker_query('||args||') q') = public.t_as(:'u6','authenticated','SELECT public.stock_checker_query('||args||') q')) FROM qs),
   'stock_checker_query output identical for stock-checker-only, stock-checker+fill-planner and +lens holders across all filter/page/sort cases');
SELECT public.t_ok((public.t_as(:'u3','authenticated','SELECT public.stock_checker_query(''{"traded":"only"}''::jsonb,1,50) q')->0->'q'->>'count')::int = 2
   AND (public.t_as(:'u3','authenticated','SELECT public.stock_checker_query(''{"traded":"only"}''::jsonb,1,50) q')->0->'q'->'totals'->>'value_traded')::numeric = 1700
   AND (public.t_as(:'u3','authenticated','SELECT public.stock_checker_query(''{}''::jsonb,1,50) q')->0->'q'->'totals'->>'value_manufactured')::numeric = 210, 'owner-like user: traded-only count 2, value_traded 1700, manufactured 210');
SELECT public.t_ok((SELECT (a->'q'->'totals') = (b->'q'->'totals') AND (a->'q'->>'count') = '4' AND (a->'q'->>'count') = (b->'q'->>'count')
   FROM (SELECT public.t_as(:'u3','authenticated','SELECT public.stock_checker_query(''{}''::jsonb,1,2) q')->0 a, public.t_as(:'u3','authenticated','SELECT public.stock_checker_query(''{}''::jsonb,2,2) q')->0 b) z), 'pagination: count and totals independent of page');
SELECT public.t_ok((SELECT count(DISTINCT r->>'sku_id') = 4 AND count(*) = 4 FROM (SELECT jsonb_array_elements(public.t_as(:'u3','authenticated','SELECT public.stock_checker_query(''{}''::jsonb,'||p||',2,''item'',''asc'') q')->0->'q'->'rows') r FROM generate_series(1,2) p) z), 'pages 1+2 contain each SKU exactly once');
SELECT public.t_ok((public.t_as(:'u3','authenticated','SELECT public.stock_checker_query(''{"quick":{"samples":true}}''::jsonb) q')->0->'q'->>'count')::int = 2, 'sample filter keeps manufactured and traded sample SKUs separate and visible (2)');
-- 4. unchanged manufactured results for every principal -------------------------------------------------------------------------------------
SELECT public.t_ok((SELECT bool_and(public.t_as(NULLIF(u,'job'), CASE WHEN u='job' THEN 'service_role' ELSE 'authenticated' END, 'SELECT * FROM public.v_stock_checker WHERE product_id = 100 ORDER BY sku_id') = b.v)
   FROM public.origin_baseline b CROSS JOIN LATERAL (SELECT CASE substr(b.k,5) WHEN 'u1' THEN :'u1' WHEN 'u2' THEN :'u2' WHEN 'u3' THEN :'u3' WHEN 'u4' THEN :'u4' WHEN 'u5' THEN :'u5' WHEN 'u6' THEN :'u6' WHEN 'u7' THEN :'u7' ELSE 'job' END u) m(u) WHERE b.k LIKE 'mfg:%'),
   'manufactured and sample rows byte-identical to the pre-correction baseline for all 8 principals');
SELECT public.t_ok(public.t_as(:'u1','authenticated','SELECT public.stock_checker_query(''{"product_id":100}''::jsonb, 1, 50) AS q') = (SELECT v FROM public.origin_baseline WHERE k='sc_query:u1:mfg'), 'stock_checker_query for manufactured product unchanged');
-- 5. Fill Planner: no traded candidate, even after a traded SKU is commercially activated ------------------------------------------------------
SELECT public.t_ok((SELECT v FROM public.origin_baseline WHERE k='fill:u3') = public.t_as(:'u3','authenticated','SELECT * FROM public.v_fill_inputs ORDER BY sku_id, region_code, godown_code NULLS FIRST, stock_units NULLS FIRST, forecast_units_pm NULLS FIRST'), 'v_fill_inputs unchanged while traded SKUs are inactive');
UPDATE public.product_skus SET is_active = true WHERE id = 2000;
INSERT INTO public.sku_forecast_monthly_base(month_start,sku_id,godown_id,y_hat)
 SELECT (date_trunc('month', current_date) + CASE WHEN extract(day FROM current_date) >= 25 THEN interval '1 month' ELSE interval '0' END)::date, 2000, 1, 15;
SELECT public.t_ok(public.t_as(:'u3','authenticated','SELECT count(*) c FROM public.v_fill_inputs WHERE sku_id >= 2000')->0->>'c' = '0'
   AND public.t_as(NULL,'service_role','SELECT count(*) c FROM public.v_fill_inputs WHERE sku_id >= 2000')->0->>'c' = '0'
   AND public.t_as(:'u3','authenticated','SELECT count(*) c FROM public.v_fill_inputs_monthly WHERE sku_id >= 2000')->0->>'c' = '0'
   AND public.t_as(:'u3','authenticated','SELECT count(*) c FROM public.v_demand_products_current_month WHERE product_id = 200')->0->>'c' = '0', 'ACTIVATED traded SKU with stock and forecast is in no fill input, monthly input or demand product list');
SELECT public.t_ok(public.t_as(:'u3','authenticated','SELECT public.calc_fill_plan(200, 1000, ''[]''::jsonb, ''[]''::jsonb)')->>'error' = '22023'
   AND public.t_as(:'u2','authenticated','SELECT public.calc_fill_plan(200, 1000, ''[]''::jsonb, ''[]''::jsonb)')->>'error' = '22023', 'calc_fill_plan refuses the traded product (same refusal class as an unknown product)');
SELECT public.t_ok(public.t_as(:'u3','authenticated','SELECT public.calc_fill_plan(100, 1000, ''[]''::jsonb, ''[]''::jsonb) AS plan') = (SELECT v FROM public.origin_baseline WHERE k='plan:100:u3'), 'fill plan for the manufactured product unchanged');
SELECT public.t_ok(public.t_as(:'u1','authenticated','SELECT public.calc_fill_plan(100, 1000, ''[]''::jsonb, ''[]''::jsonb)')->>'error' = '42501'
   AND public.t_as(:'u4','authenticated','SELECT public.calc_fill_plan(100, 1000, ''[]''::jsonb, ''[]''::jsonb)')->>'error' = '42501', 'Fill Planner still denied to users without module:fill-planner');
-- 6. Stock Checker with the traded SKU activated: still one row per SKU, same valuation, no demand implied for traded stock ------------------
SELECT public.t_ok((SELECT bool_and((x->>'v')::numeric = 1910 AND (x->>'n')::int = 4) FROM (SELECT public.t_as(u,'authenticated','SELECT sum(stock_value_overall) v, count(*) n FROM public.v_stock_checker')->0 x FROM (VALUES (:'u1'),(:'u3'),(:'u6')) y(u)) z), 'activated traded SKU: still 4 rows / 1910 for fill-planner and non-fill-planner holders (no duplication)');
SELECT public.t_ok((SELECT bool_and(f = 0 AND m IS NULL) FROM (SELECT (x->>'forecast_ik')::numeric f, (x->>'mos_ik') m FROM (SELECT jsonb_array_elements(public.t_as(u,'authenticated','SELECT forecast_ik, mos_ik FROM public.v_stock_checker WHERE sku_id = 2000')) x FROM (VALUES (:'u1'),(:'u3')) y(u)) z) w), 'traded SKU shows no forecast / months-of-stock for either audience');
-- 7. executive MIS finished-goods views are manufactured-only for every viewer -------------------------------------------------------------------
SELECT public.t_ok((SELECT bool_and((public.t_as(u,'authenticated','SELECT fg_inventory_value_overall v, fg_sku_count n FROM public.v_mis_fg_inventory_position')->0->>'v')::numeric = 210
   AND (public.t_as(u,'authenticated','SELECT fg_inventory_value_overall v, fg_sku_count n FROM public.v_mis_fg_inventory_position')->0->>'n')::int = 2
   AND (public.t_as(u,'authenticated','SELECT stock_value_overall v FROM public.v_mis_finished_goods_tab_summary')->0->>'v')::numeric = 210) FROM (VALUES (:'u6'),(:'u7')) y(u)), 'executive FG position/tab: 210 / 2 SKUs for every viewer (no viewer-dependent values)');
SELECT public.t_ok(public.t_as(:'u6','authenticated','SELECT * FROM public.v_mis_fg_inventory_position') = (SELECT v FROM public.origin_baseline WHERE k='mis:u6') AND public.t_as(:'u6','authenticated','SELECT * FROM public.v_mis_finished_goods_tab_summary') = (SELECT v FROM public.origin_baseline WHERE k='mis_tab:u6'), 'MIS results unchanged for the previously correct viewer');
-- 8. structure: security options and ACLs preserved, no extra refresh work, no data change ---------------------------------------------------------
SELECT public.t_ok((SELECT string_agg(relname||'='||coalesce(reloptions::text,'null'), ',' ORDER BY relname) FROM pg_class WHERE oid IN ('public.v_fill_inputs'::regclass,'public.v_fill_inputs_monthly'::regclass,'public.v_stock_checker'::regclass))
   = 'v_fill_inputs={security_barrier=true,security_invoker=t},v_fill_inputs_monthly={security_invoker=true},v_stock_checker=null', 'view security options preserved');
SELECT public.t_ok(NOT has_table_privilege('anon','public.v_stock_checker','SELECT') AND NOT has_table_privilege('anon','public.v_fill_inputs','SELECT') AND NOT has_table_privilege('anon','public.v_fill_inputs_monthly','SELECT')
   AND has_table_privilege('authenticated','public.v_stock_checker','SELECT') AND NOT has_function_privilege('anon','public.calc_fill_plan(bigint,numeric,jsonb,jsonb)','EXECUTE'), 'ACLs preserved (anon none; authenticated select)');
SELECT public.t_ok((SELECT to_jsonb(count(*)) FROM app_private.ei_sales_refresh_log) = (SELECT v FROM public.origin_baseline WHERE k='refresh_log'), 'no sales refresh work triggered by the correction');
SELECT public.t_ok((SELECT count(*) FROM pg_trigger WHERE tgrelid IN ('public.v_stock_checker'::regclass) ) = 0, 'no triggers on the views');
DO $$ BEGIN RAISE NOTICE 'EI_FINAL_CLOSURE_641_ORIGIN_SPLIT_PASS'; END $$;
