SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='90s';
SET LOCAL search_path=public,pg_catalog;
LOCK TABLE public.user_permissions_canonical,public.permission_targets,public.app_modules,public.app_module_clients IN SHARE ROW EXCLUSIVE MODE;
DO $guard$
BEGIN
IF md5(pg_get_viewdef('public.v_sdv_exc_zero_sellers_3m'::regclass,true)) IS DISTINCT FROM '6e2de867688ef0fddfb773226b0e0e5b' THEN RAISE EXCEPTION 'Definition drift: v_sdv_exc_zero_sellers_3m'; END IF;
IF md5(pg_get_viewdef('public.v_sdv_rollup_month_category'::regclass,true)) IS DISTINCT FROM 'b4af386bcd76a0ff8c8a23a054cf04da' THEN RAISE EXCEPTION 'Definition drift: v_sdv_rollup_month_category'; END IF;
IF md5(pg_get_viewdef('public.v_sdv_rollup_month_godown_group'::regclass,true)) IS DISTINCT FROM 'fe427424828226a9fea1fefc0da248af' THEN RAISE EXCEPTION 'Definition drift: v_sdv_rollup_month_godown_group'; END IF;
IF md5(pg_get_viewdef('public.v_sdv_rollup_month_region'::regclass,true)) IS DISTINCT FROM '4ab890e1410838fade81d45ce61c685d' THEN RAISE EXCEPTION 'Definition drift: v_sdv_rollup_month_region'; END IF;
IF md5(pg_get_viewdef('public.v_sdv_rollup_month_sku'::regclass,true)) IS DISTINCT FROM 'c91ecf291a6fb390b3e64a1405196907' THEN RAISE EXCEPTION 'Definition drift: v_sdv_rollup_month_sku'; END IF;
IF md5(pg_get_viewdef('public.v_sdv_freshness'::regclass,true)) IS DISTINCT FROM 'c06ba60d28eb5a782f952a445ab408e1' THEN RAISE EXCEPTION 'Definition drift: v_sdv_freshness'; END IF;
IF md5(pg_get_viewdef('public.v_sdv_sales_enriched'::regclass,true)) IS DISTINCT FROM '215e0c3ffc87dd65def62edc5d6005ac' THEN RAISE EXCEPTION 'Definition drift: v_sdv_sales_enriched'; END IF;
IF md5(pg_get_viewdef('public.v_sdv_dim_godown_region'::regclass,true)) IS DISTINCT FROM '75ab51a3efb1dc45e2f6510473b11967' THEN RAISE EXCEPTION 'Definition drift: v_sdv_dim_godown_region'; END IF;
IF md5(pg_get_viewdef('public.v_sdv_dim_month'::regclass,true)) IS DISTINCT FROM '039324adc44ae6d36bc393214c5223b2' THEN RAISE EXCEPTION 'Definition drift: v_sdv_dim_month'; END IF;
IF md5(pg_get_viewdef('public.v_sdv_dim_product_hierarchy'::regclass,true)) IS DISTINCT FROM '14832b6a25f314d45ebe8106a4cb5715' THEN RAISE EXCEPTION 'Definition drift: v_sdv_dim_product_hierarchy'; END IF;
IF md5(pg_get_viewdef('public.v_sdv_dim_sku'::regclass,true)) IS DISTINCT FROM '66c79abc452ff1f89bcba9b49ddd9516' THEN RAISE EXCEPTION 'Definition drift: v_sdv_dim_sku'; END IF;
IF md5(pg_get_viewdef('public.sales_monthly'::regclass,true)) IS DISTINCT FROM 'de69a0f67652aa942b70be6446c9dd96' THEN RAISE EXCEPTION 'Definition drift: sales_monthly'; END IF;
IF md5(pg_get_functiondef('public.sdv_zero_revenue_abs(date,integer,integer,integer,boolean)'::regprocedure)) IS DISTINCT FROM 'ff820d95943766431cbe5b0e86670fbe' THEN RAISE EXCEPTION 'Definition drift: public.sdv_zero_revenue_abs(date,integer,integer,integer,boolean)'; END IF;
IF md5(pg_get_functiondef('public.sdv_zero_sellers_abs(date,integer,integer,integer,boolean)'::regprocedure)) IS DISTINCT FROM '31cdcecf709971554d284d7d5980527d' THEN RAISE EXCEPTION 'Definition drift: public.sdv_zero_sellers_abs(date,integer,integer,integer,boolean)'; END IF;
IF md5(pg_get_functiondef('app_private.ei_read_fg_stock()'::regprocedure)) IS DISTINCT FROM '501b8f7cb314d715edb8e05fe2fb7501' THEN RAISE EXCEPTION 'Definition drift: app_private.ei_read_fg_stock()'; END IF;
IF (SELECT count(*) FROM public.user_permissions_canonical WHERE target IN ('module:sales-data-viewer','module:sales-viewer','role:sales-viewer','module:sales-runrate'))<>24 OR (SELECT count(DISTINCT user_id) FROM public.user_permissions_canonical WHERE target IN ('module:sales-data-viewer','module:sales-viewer','role:sales-viewer','module:sales-runrate'))<>8 OR (SELECT count(*) FROM public.user_permissions_canonical WHERE target='module:sales-runrate')<>0 OR (SELECT count(*) FROM public.permission_targets WHERE key IN ('module:sales-data-viewer','module:sales-viewer','role:sales-viewer','module:sales-runrate'))<>4 OR (SELECT count(*) FROM public.app_modules WHERE module_key IN ('sales-viewer','sales-data-viewer'))<>2 OR (SELECT count(*) FROM public.app_module_clients WHERE module_key IN ('sales-viewer','sales-data-viewer'))<>2 THEN RAISE EXCEPTION 'Authorization scope drift'; END IF;
IF (SELECT qual FROM pg_policies WHERE schemaname='public' AND tablename='tally_sales_vreg_snapshot' AND policyname='tally_sales_vreg_snapshot_authenticated_read') IS DISTINCT FROM '( SELECT (app_private.ei_read_lens(''sales''::text) OR app_private.ei_origin_read(VARIADIC ARRAY[''module:sales-data-viewer''::text, ''module:sales-viewer''::text, ''module:sales-runrate''::text])))' THEN RAISE EXCEPTION 'Sales policy drift'; END IF;
PERFORM set_config('retirement.permission_hash',(SELECT md5(string_agg(md5(to_jsonb(t)::text),'' ORDER BY user_id,target)) FROM public.user_permissions_canonical t WHERE target NOT IN ('module:sales-data-viewer','module:sales-viewer','role:sales-viewer','module:sales-runrate')),true);
PERFORM set_config('retirement.sales_hash',(SELECT md5(string_agg(md5(to_jsonb(t)::text),'' ORDER BY sku_id,godown_id,month_start,region_id)) FROM app_private.sales_monthly t),true);
END $guard$;
CREATE OR REPLACE VIEW public.sales_monthly AS
SELECT sku_id,product_id,region_id,godown_id,month_start,qty_units,qty_billed,billed_amount,source_max_inserted_at
FROM app_private.sales_monthly
WHERE (SELECT app_private.ei_read_lens('sales'::text));
ALTER POLICY tally_sales_vreg_snapshot_authenticated_read ON public.tally_sales_vreg_snapshot USING ((SELECT app_private.ei_read_lens('sales'::text)));
CREATE OR REPLACE FUNCTION app_private.ei_read_fg_stock() RETURNS boolean LANGUAGE sql STABLE SET search_path TO 'pg_catalog' AS $function$
SELECT app_private.ei_read_lens('finished-goods') OR app_private.ei_origin_read('module:stock-checker','module:forecast-console','module:fill-planner','module:production-planning-workbench','module:supply-batch-plan','module:stockouts-risk','module:sop-dashboard');
$function$;
DROP FUNCTION public.sdv_zero_revenue_abs(date,integer,integer,integer,boolean) RESTRICT;
DROP FUNCTION public.sdv_zero_sellers_abs(date,integer,integer,integer,boolean) RESTRICT;
DROP VIEW public.v_sdv_exc_zero_sellers_3m RESTRICT;
DROP VIEW public.v_sdv_rollup_month_category RESTRICT;
DROP VIEW public.v_sdv_rollup_month_godown_group RESTRICT;
DROP VIEW public.v_sdv_rollup_month_region RESTRICT;
DROP VIEW public.v_sdv_rollup_month_sku RESTRICT;
DROP VIEW public.v_sdv_freshness RESTRICT;
DROP VIEW public.v_sdv_sales_enriched RESTRICT;
DROP VIEW public.v_sdv_dim_godown_region RESTRICT;
DROP VIEW public.v_sdv_dim_month RESTRICT;
DROP VIEW public.v_sdv_dim_product_hierarchy RESTRICT;
DROP VIEW public.v_sdv_dim_sku RESTRICT;
DELETE FROM public.user_permissions_canonical WHERE target IN ('module:sales-data-viewer','module:sales-viewer','role:sales-viewer','module:sales-runrate');
DELETE FROM public.app_module_clients WHERE module_key IN ('sales-viewer','sales-data-viewer');
DELETE FROM public.app_modules WHERE module_key IN ('sales-viewer','sales-data-viewer');
DELETE FROM public.permission_targets WHERE key IN ('module:sales-data-viewer','module:sales-viewer','role:sales-viewer','module:sales-runrate');
DO $post$
BEGIN
IF (SELECT md5(string_agg(md5(to_jsonb(t)::text),'' ORDER BY user_id,target)) FROM public.user_permissions_canonical t) IS DISTINCT FROM current_setting('retirement.permission_hash') THEN RAISE EXCEPTION 'Unrelated permission drift'; END IF;
IF (SELECT md5(string_agg(md5(to_jsonb(t)::text),'' ORDER BY sku_id,godown_id,month_start,region_id)) FROM app_private.sales_monthly t) IS DISTINCT FROM current_setting('retirement.sales_hash') THEN RAISE EXCEPTION 'Canonical sales drift'; END IF;
IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname LIKE 'v_sdv_%') OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname LIKE 'sdv_%') THEN RAISE EXCEPTION 'Legacy objects remain'; END IF;
IF EXISTS (SELECT 1 FROM public.user_permissions_canonical WHERE target IN ('module:sales-data-viewer','module:sales-viewer','role:sales-viewer','module:sales-runrate')) OR EXISTS (SELECT 1 FROM public.permission_targets WHERE key IN ('module:sales-data-viewer','module:sales-viewer','role:sales-viewer','module:sales-runrate')) OR EXISTS (SELECT 1 FROM public.app_modules WHERE module_key IN ('sales-viewer','sales-data-viewer')) OR EXISTS (SELECT 1 FROM public.app_module_clients WHERE module_key IN ('sales-viewer','sales-data-viewer')) THEN RAISE EXCEPTION 'Legacy authorization remains'; END IF;
END $post$;
