-- BEFORE the correction: reproduce the defect and capture the baselines that must not change. Disposable fixture only.
\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database() !~ 'fixture' THEN RAISE EXCEPTION 'refusing to run outside a disposable fixture database'; END IF; END $$;
CREATE TABLE public.origin_baseline(k text PRIMARY KEY, v jsonb);
\set u1 '00000000-0000-0000-0000-0000000000a1'
\set u2 '00000000-0000-0000-0000-0000000000a2'
\set u3 '00000000-0000-0000-0000-0000000000a3'
\set u4 '00000000-0000-0000-0000-0000000000a4'
\set u5 '00000000-0000-0000-0000-0000000000a5'
\set u6 '00000000-0000-0000-0000-0000000000a6'
\set u7 '00000000-0000-0000-0000-0000000000a7'
-- the defect, exactly as seen in production: a user holding BOTH modules loses the held traded stock; a stock-checker-only user sees it
SELECT public.t_ok((SELECT jsonb_array_length(public.t_as(:'u1','authenticated','SELECT sku_id FROM public.v_stock_checker'))) = 4, 'DEFECT BASELINE: stock-checker-only user sees 4 SKU rows (2 manufactured + 2 traded)');
SELECT public.t_ok((SELECT jsonb_array_length(public.t_as(:'u3','authenticated','SELECT sku_id FROM public.v_stock_checker WHERE sku_id >= 2000'))) = 0, 'DEFECT REPRODUCED: user holding stock-checker AND fill-planner sees NO traded SKU');
SELECT public.t_ok((SELECT jsonb_array_length(public.t_as(:'u3','authenticated','SELECT sku_id FROM public.v_stock_checker'))) = 2, 'DEFECT REPRODUCED: that user still sees the 2 manufactured active SKUs');
-- viewer-dependent executive totals before the fix: by module permissions, not by the Finished Goods lens (stock-checker + lens includes traded, fill-planner + lens does not, lens-only sees nothing)
SELECT public.t_ok((public.t_as(:'u7','authenticated','SELECT fg_inventory_value_overall FROM public.v_mis_fg_inventory_position')->0->>'fg_inventory_value_overall')::numeric = 1910
   AND (public.t_as(:'u6','authenticated','SELECT fg_inventory_value_overall FROM public.v_mis_fg_inventory_position')->0->>'fg_inventory_value_overall')::numeric = 210
   AND (public.t_as(:'u5','authenticated','SELECT fg_inventory_value_overall FROM public.v_mis_fg_inventory_position')->0->>'fg_inventory_value_overall')::numeric = 0, 'DEFECT REPRODUCED: executive FG value differs by module permissions (1910 / 210 / 0 for lens-only)');
-- the executive Finished Goods position reports the held traded stock only as inactive residual stock
SELECT public.t_ok((public.t_as(:'u6','authenticated','SELECT public.get_mis_finished_goods_scope_analytics() a')->0->'a'->'scope'->'stock_value'->>'overall')::numeric = 210
   AND (public.t_as(:'u6','authenticated','SELECT app_private.ei_fg_stock_evidence() e')->0->'e'->>'inactive_value')::numeric = 1755, 'DEFECT REPRODUCED: executive position 210; held traded stock (1700) reported as inactive residual (1755 = 1700 + 55)');
-- baselines of manufactured rows per principal (must be byte-identical after the correction)
INSERT INTO public.origin_baseline
 SELECT 'mfg:' || k, public.t_as(u, r, 'SELECT * FROM public.v_stock_checker WHERE product_id = 100 ORDER BY sku_id')
 FROM (VALUES ('u1',:'u1','authenticated'),('u2',:'u2','authenticated'),('u3',:'u3','authenticated'),('u4',:'u4','authenticated'),('u5',:'u5','authenticated'),('u6',:'u6','authenticated'),('u7',:'u7','authenticated'),('job',NULL,'service_role')) t(k,u,r);
INSERT INTO public.origin_baseline VALUES
 ('fill:u3', public.t_as(:'u3','authenticated','SELECT * FROM public.v_fill_inputs ORDER BY sku_id, region_code, godown_code NULLS FIRST, stock_units NULLS FIRST, forecast_units_pm NULLS FIRST')),
 ('fill:job', public.t_as(NULL,'service_role','SELECT * FROM public.v_fill_inputs ORDER BY sku_id, region_code, godown_code NULLS FIRST, stock_units NULLS FIRST, forecast_units_pm NULLS FIRST')),
 ('monthly', public.t_as(:'u3','authenticated','SELECT * FROM public.v_fill_inputs_monthly ORDER BY 1,2,4,5 NULLS FIRST,6 NULLS FIRST,7 NULLS FIRST')),
 ('plan:100:u3', public.t_as(:'u3','authenticated','SELECT public.calc_fill_plan(100, 1000, ''[]''::jsonb, ''[]''::jsonb) AS plan')),
 ('mis:u6', public.t_as(:'u6','authenticated','SELECT * FROM public.v_mis_fg_inventory_position')),
 ('scope_rows:u6', public.t_as(:'u6','authenticated','SELECT * FROM app_private.ei_fg_scope(''all'','''',''all'') WHERE product_id = 100 ORDER BY sku_id')),
 ('scope_an:u6', public.t_as(:'u6','authenticated','SELECT public.get_mis_finished_goods_scope_analytics() a')),
 ('evidence:u6', public.t_as(:'u6','authenticated','SELECT app_private.ei_fg_stock_evidence() e')),
 ('mis_tab:u6', public.t_as(:'u6','authenticated','SELECT * FROM public.v_mis_finished_goods_tab_summary')),
 ('sc_query:u1:mfg', public.t_as(:'u1','authenticated','SELECT public.stock_checker_query(''{"product_id":100}''::jsonb, 1, 50) AS q')),
 ('refresh_log', (SELECT to_jsonb(count(*)) FROM app_private.ei_sales_refresh_log));
SELECT public.t_ok((SELECT count(*) FROM public.origin_baseline) = 8 + 11, 'baselines captured');
