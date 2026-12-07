SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='60s'; SET LOCAL search_path=public,pg_catalog;
DO $guard$ BEGIN
IF md5(pg_get_viewdef('public.v_forecast_exceptions'::regclass,true)) IS DISTINCT FROM 'e62e2ac267aabbdead6a625f21fc7bf0' OR md5(pg_get_functiondef('public.get_publish_lines(bigint,integer,integer)'::regprocedure)) IS DISTINCT FROM 'a670670013d656ad5854144111780504' THEN RAISE EXCEPTION 'Forecast definition drift'; END IF;
END $guard$;
CREATE OR REPLACE VIEW public.v_forecast_exceptions WITH (security_invoker=true) AS
SELECT v.sku_id,v.region_id,v.godown_id,v.month_start,v.demand_baseline,v.supply_llt,v.supply_seasonal,v.supply_final,ps.product_id,p.is_llt,p.is_seasonal,s.sku_label,s.item,s.pack_size,s.uom,r.code AS region_code,g.code AS godown_code
FROM app_private.mv_forecast_plan_12m v
LEFT JOIN public.product_skus ps ON ps.id=v.sku_id
LEFT JOIN public.products p ON p.id=ps.product_id
LEFT JOIN public.v_sku_catalog_enriched s ON s.sku_id=v.sku_id
LEFT JOIN public.regions r ON r.id=v.region_id
LEFT JOIN public.godowns g ON g.id=v.godown_id;
CREATE OR REPLACE FUNCTION public.get_publish_lines(p_plan_id bigint,p_page integer DEFAULT 0,p_page_size integer DEFAULT 1000)
RETURNS TABLE(sku_id bigint,item text,pack_size text,uom text,month_start date,region_id integer,region_code text,godown_id integer,godown_code text,demand_baseline numeric,supply_llt numeric,supply_seasonal numeric,supply_final numeric)
LANGUAGE sql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp'
AS $function$
SELECT l.sku_id,s.item,s.pack_size,s.uom,l.month_start,l.region_id,r.code,l.godown_id,g.code,l.demand_baseline,l.supply_llt,l.supply_seasonal,l.supply_final
FROM public.plan_publish_lines l
LEFT JOIN public.v_sku_catalog_enriched s ON s.sku_id=l.sku_id
LEFT JOIN public.regions r ON r.id=l.region_id
LEFT JOIN public.godowns g ON g.id=l.godown_id
WHERE l.plan_id=p_plan_id
ORDER BY l.sku_id,l.region_id,l.godown_id,l.month_start
OFFSET (p_page*p_page_size) LIMIT p_page_size;
$function$;
DO $post$ BEGIN
IF (SELECT count(*) FROM public.v_forecast_exceptions) <> (SELECT count(*) FROM app_private.mv_forecast_plan_12m) THEN RAISE EXCEPTION 'Forecast cardinality mismatch'; END IF;
IF EXISTS (SELECT 1 FROM (SELECT plan_id,count(*) n FROM public.plan_publish_lines GROUP BY plan_id) p WHERE (SELECT count(*) FROM public.get_publish_lines(p.plan_id,0,2147483647)) <> p.n) THEN RAISE EXCEPTION 'Published plan cardinality mismatch'; END IF;
END $post$;
