-- Restores periodic_private.sales exactly as it was before 20261229150000 (the reviewed preimage). Refuses if the live body is neither.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $guard$
DECLARE h text:=md5(pg_get_functiondef('periodic_private.sales(date,date)'::regprocedure));
BEGIN
 IF h<>'3fbf8ff203a876dc0230bb9765814838' THEN RAISE EXCEPTION 'periodic_private.sales is not the version this rollback reverses (found %)',h; END IF;
END $guard$;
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
DO $guard$
DECLARE h text:=md5(pg_get_functiondef('periodic_private.sales(date,date)'::regprocedure));
BEGIN
 IF h<>'e420839499851d396bbd76e28c9f20f5' THEN RAISE EXCEPTION 'the restored function is not the preimage (found %)',h; END IF;
END $guard$;
COMMIT;
