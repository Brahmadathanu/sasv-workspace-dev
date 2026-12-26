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
-- 7. commercial finished-goods position (two executive MIS views): same valuation for every Finished Goods lens holder irrespective of module permissions;
--    manufactured and traded values separately identifiable; nothing without the lens ------------------------------------------------------------
CREATE TEMP TABLE lens_principals(k text, u text, r text);
INSERT INTO lens_principals VALUES ('lens-only',:'u5','authenticated'),('stock+fill+lens',:'u6','authenticated'),('stock+lens',:'u7','authenticated'),('job',NULL,'service_role');
SELECT public.t_ok((SELECT bool_and((x->>'v')::numeric = 1910 AND (x->>'units')::numeric = 38 AND (x->>'ik')::numeric = 25 AND (x->>'kkd')::numeric = 9 AND (x->>'ok')::numeric = 4 AND (x->>'vik')::numeric + (x->>'vkkd')::numeric + (x->>'vok')::numeric = 1910)
   FROM (SELECT public.t_as(u,r,'SELECT fg_inventory_value_overall v, fg_stock_units_overall units, fg_stock_units_ik ik, fg_stock_units_kkd kkd, fg_stock_units_ok ok, fg_inventory_value_ik vik, fg_inventory_value_kkd vkkd, fg_inventory_value_ok vok FROM public.v_mis_fg_inventory_position')->0 x FROM lens_principals) z),
   'executive FG position: 1910 (210 manufactured + 1700 traded; 38 units, regions add up) for lens-only, stock+fill+lens, stock+lens holders and the reporting job');
SELECT public.t_ok((SELECT bool_and((x->>'v')::numeric = 1910 AND (x->>'units')::numeric = 38)
   FROM (SELECT public.t_as(u,r,'SELECT stock_value_overall v, stock_units_overall units FROM public.v_mis_finished_goods_tab_summary')->0 x FROM lens_principals) z), 'executive FG tab summary: same valuation for every lens holder');
SELECT public.t_ok((public.t_as(:'u6','authenticated','SELECT fg_sku_count n FROM public.v_mis_fg_inventory_position')->0->>'n')::int = 2
   AND (public.t_as(:'u7','authenticated','SELECT fg_sku_count n FROM public.v_mis_fg_inventory_position')->0->>'n')::int = 2
   AND (public.t_as(NULL,'service_role','SELECT fg_sku_count n FROM public.v_mis_fg_inventory_position')->0->>'n')::int = 2
   AND public.t_as(:'u5','authenticated','SELECT fg_sku_count n, fg_items_below_1_month_cover b FROM public.v_mis_fg_inventory_position')->0 = '{"n": null, "b": null}'::jsonb
   AND public.t_as(:'u5','authenticated','SELECT sku_count n, zero_stock_sku_count z FROM public.v_mis_finished_goods_tab_summary')->0 = '{"n": null, "z": null}'::jsonb,
   'manufactured counts (SKUs, cover buckets) keep their source: manufactured-only, NULL (unavailable, not a misleading 0) when the module-gated register is not readable');
SELECT public.t_ok((SELECT (v->0) - 'fg_stock_units_ik' - 'fg_stock_units_kkd' - 'fg_stock_units_ok' - 'fg_stock_units_overall' - 'fg_inventory_value_ik' - 'fg_inventory_value_kkd' - 'fg_inventory_value_ok' - 'fg_inventory_value_overall' - 'fg_inventory_value_overall_note' - 'fg_months_of_stock_cover_note' - 'fg_stock_units_note'
          = (SELECT (b.v->0) - 'fg_stock_units_ik' - 'fg_stock_units_kkd' - 'fg_stock_units_ok' - 'fg_stock_units_overall' - 'fg_inventory_value_ik' - 'fg_inventory_value_kkd' - 'fg_inventory_value_ok' - 'fg_inventory_value_overall' - 'fg_inventory_value_overall_note' - 'fg_months_of_stock_cover_note' - 'fg_stock_units_note' FROM public.origin_baseline b WHERE b.k='mis:u6')
     FROM (SELECT public.t_as(:'u6','authenticated','SELECT * FROM public.v_mis_fg_inventory_position') v) q),
   'previously-correct viewer: every legacy count column identical to the pre-correction result; only valuation/units (now incl. traded) and the explanatory notes differ; column list unchanged');
SELECT public.t_ok((SELECT (public.t_as(:'u6','authenticated','SELECT * FROM public.v_mis_fg_inventory_position')->0) ?& ARRAY(SELECT jsonb_object_keys(v->0) FROM public.origin_baseline WHERE k='mis:u6'))
   AND (SELECT count(*) FROM jsonb_object_keys(public.t_as(:'u6','authenticated','SELECT * FROM public.v_mis_fg_inventory_position')->0)) = (SELECT count(*) FROM jsonb_object_keys((SELECT v->0 FROM public.origin_baseline WHERE k='mis:u6'))), 'position view column list unchanged (no added or dropped column)');
SELECT public.t_ok((SELECT (a->'scope'->'stock_value_by_origin'->>'manufactured')::numeric FROM (SELECT public.t_as(:'u6','authenticated','SELECT public.get_mis_finished_goods_scope_analytics() a')->0->'a' a) q)
   = (SELECT (v->0->>'fg_inventory_value_overall')::numeric FROM public.origin_baseline WHERE k='mis:u6'), 'manufactured valuation (analytics split) equals the pre-correction position valuation');
SELECT public.t_ok((SELECT bool_and(public.t_as(u,'authenticated','SELECT * FROM public.v_mis_fg_inventory_position') = '[]'::jsonb AND public.t_as(u,'authenticated','SELECT * FROM public.v_mis_finished_goods_tab_summary') = '[]'::jsonb)
   FROM (VALUES (:'u1'),(:'u2'),(:'u3'),(:'u4')) y(u)), 'users without the Finished Goods lens (any module combination) see no executive finished-goods position');
SELECT public.t_ok(public.t_as(NULL,'anon','SELECT * FROM public.v_mis_fg_inventory_position')->>'error' = '42501' AND public.t_as(NULL,'anon','SELECT * FROM public.v_mis_finished_goods_tab_summary')->>'error' = '42501', 'anon denied on both executive views');
-- 7b. Finished Goods lens position (register, analytics, evidence, exports, report section) includes held traded stock, separately identifiable ----------------
SELECT public.t_ok((SELECT bool_and(public.t_as(u,r,'SELECT array_agg(sku_id ORDER BY sku_id) a FROM app_private.ei_fg_scope(''all'','''',''all'')')->0->'a' = '[1000,1003,2000,2001]'::jsonb) FROM lens_principals),
   'ei_fg_scope lists the held traded SKUs (commercially inactive) beside the manufactured SKUs for every lens holder and the job');
SELECT public.t_ok(public.t_as(:'u6','authenticated','SELECT * FROM app_private.ei_fg_scope(''all'','''',''all'') WHERE product_id = 100 ORDER BY sku_id') = (SELECT v FROM public.origin_baseline WHERE k='scope_rows:u6'), 'manufactured rows of the executive register byte-identical to the baseline');
SELECT public.t_ok((SELECT bool_and((a->'scope'->>'skus')::int = 4 AND (a->'scope'->>'skus_traded')::int = 2 AND (a->'scope'->'stock_value'->>'overall')::numeric = 1910
      AND (a->'scope'->'stock_value_by_origin'->>'manufactured')::numeric = 210 AND (a->'scope'->'stock_value_by_origin'->>'traded')::numeric = 1700
      AND (a->'scope'->'missing_forecast_cells') = (SELECT b.v->0->'a'->'scope'->'missing_forecast_cells' FROM public.origin_baseline b WHERE b.k='scope_an:u6')
      AND (a->'scope'->'forecast_units') = (SELECT b.v->0->'a'->'scope'->'forecast_units' FROM public.origin_baseline b WHERE b.k='scope_an:u6')
      AND (SELECT sum((s->>'skus')::int) FROM jsonb_array_elements(a->'statuses') s) = 4)
   FROM (SELECT public.t_as(u,r,'SELECT public.get_mis_finished_goods_scope_analytics() a')->0->'a' a FROM lens_principals) z),
   'scope analytics: 4 SKUs, 1910 = 210 + 1700, 2 traded; traded SKUs add no missing-forecast cell and no forecast; every SKU still in exactly one status');
SELECT public.t_ok((SELECT bool_and((e->>'inactive_value')::numeric = 55 AND (e->>'traded_value')::numeric = 1700 AND (e->>'traded_rows')::int = 4 AND (e->>'raw_value')::numeric = 1965
      AND (e->>'inactive_value')::numeric + 1910 = (e->>'raw_value')::numeric)
   FROM (SELECT public.t_as(u,r,'SELECT app_private.ei_fg_stock_evidence() e')->0->'e' e FROM lens_principals) z),
   'evidence: traded stock no longer reported as inactive residual (55 = manufactured only); reconciliation raw 1965 = 1910 position + 55 inactive, no double count');
SELECT public.t_ok((SELECT bool_and(jsonb_array_length(p) = 4 AND (SELECT count(DISTINCT x->>'sku_id') FROM jsonb_array_elements(p) x) = 4 AND (SELECT bool_and((x->>'total_rows')::int = 4) FROM jsonb_array_elements(p) x))
   FROM (SELECT public.t_as(u,r,'SELECT * FROM public.get_mis_finished_goods_sku_page(''all'','''',50,0,''priority'',''all'',false)') p FROM lens_principals) z), 'SKU register (sku_page): 4 rows, total_rows 4, one row per SKU for every lens holder');
SELECT public.t_ok(jsonb_array_length(public.t_as(:'u6','authenticated','SELECT * FROM public.get_mis_finished_goods_sku_page(''all'','''',50,0,''priority'',''all'',true)')) = 4
   AND jsonb_array_length(public.t_as(:'u6','authenticated','SELECT * FROM public.get_mis_finished_goods_sku_page(''all'',''Traded'',50,0,''priority'',''all'',false)')) = 2
   AND jsonb_array_length(public.t_as(:'u6','authenticated','SELECT * FROM public.get_mis_finished_goods_sku_page(''all'','''',50,0,''priority'',''kkd'',false)')) = 2
   AND jsonb_array_length(public.t_as(:'u6','authenticated','SELECT * FROM public.get_mis_finished_goods_sku_page(''cover_unavailable'','''',50,0,''priority'',''all'',false)')) >= 2
   AND (SELECT count(DISTINCT x->>'sku_id') = 4 FROM (SELECT jsonb_array_elements(public.t_as(:'u6','authenticated','SELECT * FROM public.get_mis_finished_goods_sku_page(''all'','''',2,'||o||',''name_asc'',''all'',false)')) x FROM unnest(ARRAY[0,2]) o) q),
   'SKU register export / search / location / cover filters / pagination consistent (traded SKUs are COVER_UNAVAILABLE: no forecast exists for them)');
SELECT public.t_ok((SELECT bool_and(public.t_as(u,'authenticated','SELECT * FROM app_private.ei_fg_scope(''all'','''',''all'')') = '[]'::jsonb AND public.t_as(u,'authenticated','SELECT public.get_mis_finished_goods_scope_analytics()')->>'error' = '42501'
      AND public.t_as(u,'authenticated','SELECT * FROM public.get_mis_finished_goods_sku_page()') = '[]'::jsonb) FROM (VALUES (:'u1'),(:'u2'),(:'u3'),(:'u4')) y(u)), 'executive Finished Goods position stays denied without the lens (any module combination)');
SELECT public.t_ok(public.t_as(NULL,'anon','SELECT public.get_mis_finished_goods_scope_analytics()')->>'error' = '42501' AND public.t_as(NULL,'anon','SELECT * FROM public.get_mis_finished_goods_sku_page()')->>'error' = '42501', 'anon denied on the executive Finished Goods RPCs');
-- a traded SKU with no held stock appears in no commercial view (held stock only): remove the stock of the traded sample SKU, check, restore
CREATE TEMP TABLE saved_snapshot AS SELECT * FROM public.sku_stock_snapshot WHERE sku_id = 2001;
DELETE FROM public.sku_stock_snapshot WHERE sku_id = 2001;
SELECT public.t_ok((public.t_as(:'u6','authenticated','SELECT count(*) c FROM app_private.ei_fg_scope(''all'','''',''all'') WHERE sku_id = 2001')->0->>'c')::int = 0
   AND (public.t_as(:'u3','authenticated','SELECT count(*) c FROM public.v_stock_checker WHERE sku_id = 2001')->0->>'c')::int = 0
   AND (public.t_as(:'u5','authenticated','SELECT (public.get_mis_finished_goods_scope_analytics()->''scope''->>''skus_traded'')::int n')->0->>'n')::int = 1, 'a traded SKU without held stock appears in no commercial view');
INSERT INTO public.sku_stock_snapshot SELECT * FROM saved_snapshot;
DROP TABLE saved_snapshot;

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
SELECT public.t_ok((SELECT bool_and((a->'scope'->>'skus')::int = 4 AND (a->'scope'->'stock_value'->>'overall')::numeric = 1910 AND (a->'scope'->'stock_value_by_origin'->>'traded')::numeric = 1700)
   FROM (SELECT public.t_as(u,r,'SELECT public.get_mis_finished_goods_scope_analytics() a')->0->'a' a FROM lens_principals) z), 'traded SKU activated with stock and forecast: still 4 SKUs / 1910 / 1700 traded (no duplicate, no inflation)');
-- 8. structure: security options and ACLs preserved, no extra refresh work, no data change ---------------------------------------------------------
SELECT public.t_ok((SELECT string_agg(relname||'='||coalesce(reloptions::text,'null'), ',' ORDER BY relname) FROM pg_class WHERE oid IN ('public.v_fill_inputs'::regclass,'public.v_fill_inputs_monthly'::regclass,'public.v_stock_checker'::regclass))
   = 'v_fill_inputs={security_barrier=true,security_invoker=t},v_fill_inputs_monthly={security_invoker=true},v_stock_checker=null', 'view security options preserved');
SELECT public.t_ok(NOT has_table_privilege('anon','public.v_stock_checker','SELECT') AND NOT has_table_privilege('anon','public.v_fill_inputs','SELECT') AND NOT has_table_privilege('anon','public.v_fill_inputs_monthly','SELECT')
   AND has_table_privilege('authenticated','public.v_stock_checker','SELECT') AND NOT has_function_privilege('anon','public.calc_fill_plan(bigint,numeric,jsonb,jsonb)','EXECUTE'), 'ACLs preserved (anon none; authenticated select)');
SELECT public.t_ok((SELECT to_jsonb(count(*)) FROM app_private.ei_sales_refresh_log) = (SELECT v FROM public.origin_baseline WHERE k='refresh_log'), 'no sales refresh work triggered by the correction');
SELECT public.t_ok((SELECT count(*) FROM pg_trigger WHERE tgrelid IN ('public.v_stock_checker'::regclass) ) = 0, 'no triggers on the views');
DO $$ BEGIN RAISE NOTICE 'EI_FINAL_CLOSURE_641_ORIGIN_SPLIT_PASS'; END $$;
