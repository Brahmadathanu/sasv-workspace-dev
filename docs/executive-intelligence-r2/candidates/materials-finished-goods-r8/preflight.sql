-- PREFLIGHT for candidate_migration.sql. READ-ONLY. Run on production (or a fresh copy) BEFORE applying anything.
-- 1. Installed signatures (expect exactly the 4-argument versions and no overloads)
SELECT p.oid::regprocedure AS signature, p.prosecdef AS security_definer, pg_get_function_result(p.oid) AS result
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname IN ('get_mis_inventory_item_page','get_mis_finished_goods_sku_page','get_mis_inventory_scope_analytics','get_mis_finished_goods_scope_analytics');
-- 2. Columns the candidate reads ([VERIFY] items). Every row must exist with a compatible type.
SELECT table_name, column_name, data_type FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'v_stock_current_by_item'
  AND column_name IN ('source_kind','category_code','inv_stock_item_id','code','name','qty_value','avg_rate_value','uom','category_label','subcategory_id','subcategory_label','group_id','group_label','subgroup_id','subgroup_label')
ORDER BY column_name;                                  -- expect 15 rows; any missing column (uom, *_id) must be mapped before apply
SELECT table_name, column_name, data_type FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'v_stock_checker'
  AND column_name IN ('category_name','sub_category_name','product_group_name','sub_group_name','product_id','item','sku_id','pack_size','uom','stock_ik','stock_kkd','stock_ok','forecast_ik','forecast_kkd','forecast_ok','mos_ik','mos_kkd','mos_ok','mos_overall','stock_value_ik','stock_value_kkd','stock_value_ok','stock_value_overall','shade_flag')
ORDER BY column_name;                                  -- expect 24 rows
-- 3. Capture the installed definitions for rollback.sql (store the output with the receipt)
SELECT pg_get_functiondef('public.get_mis_inventory_item_page(text,text,integer,integer)'::regprocedure);
SELECT pg_get_functiondef('public.get_mis_finished_goods_sku_page(text,text,integer,integer)'::regprocedure);
-- 4. Reconciliation of the installed FG status rule against the corrected cover_status the candidate adds (informational)
SELECT count(*) FILTER (WHERE mos_overall IS NULL AND coalesce(stock_ik,0)+coalesce(stock_kkd,0)+coalesce(stock_ok,0) > 0) AS stock_without_cover_reported_as_normal_today,
       count(*) FILTER (WHERE coalesce(stock_ik,0)+coalesce(stock_kkd,0)+coalesce(stock_ok,0) < 0) AS negative_stock_skus,
       count(*) AS skus
FROM public.v_stock_checker;
-- 5. Grants and dependants: nothing else should depend on the 4-argument functions (the migration drops and recreates them)
SELECT d.classid::regclass, d.objid, d.deptype FROM pg_depend d WHERE d.refobjid IN ('public.get_mis_inventory_item_page(text,text,integer,integer)'::regprocedure, 'public.get_mis_finished_goods_sku_page(text,text,integer,integer)'::regprocedure) AND d.deptype <> 'a';
-- 6. Access-governance pins: the repository R3/R4 guards pin these two functions by fingerprint; plan to re-pin after acceptance.
