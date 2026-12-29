-- periodic_private.sales as deployed on 29 Dec 2026 (md5 of pg_get_functiondef: e420839499851d396bbd76e28c9f20f5).
CREATE OR REPLACE FUNCTION periodic_private.sales(a date, b date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
 SELECT jsonb_build_object('from',a,'to',b,'source_watermark',x.wm,'observed_mapped_amount',x.amt,'availability',av.j,
  'status',CASE WHEN x.n=0 THEN 'UNAVAILABLE'
   WHEN av.j->>'state'<>'AVAILABLE_THROUGH_REQUEST' THEN 'PARTIAL'
   WHEN x.ok THEN 'PROVISIONAL' ELSE 'PARTIAL' END,
  'unavailable_reason',CASE WHEN x.n>0 THEN NULL WHEN av.j->>'state' IN ('NO_SALES_DATA','NOT_AVAILABLE_FOR_PERIOD','SOURCE_LAGS_REQUEST') THEN 'SALES_NOT_YET_AVAILABLE' ELSE 'NO_TRANSACTIONS_RECORDED' END)
 FROM (SELECT periodic_private.sales_availability(a,b) j) av,
 LATERAL (SELECT count(*) n,max(source_max_inserted_at) wm,
   CASE WHEN bool_and(n_amb=0 AND billed_amount IS NOT NULL) THEN sum(billed_amount) END amt,
   coalesce(bool_and(n_amb=0 AND billed_amount IS NOT NULL),false) ok
   FROM public.ei_sales_period_groups(a,b)) x
$function$;
