-- Periodic Reporting: import evidence for periods without sales rows (additive, read-only function body change).
-- periodic_private.sales gains one key, import_evidence (SALES_IMPORT_EVIDENCE_V2), for ranges of up to 32 days:
--   confirmed_days        days whose LATEST sales import for the company that owns the date is done and explicitly ACCEPTED, finished after the day closed (IST), and whose
--                         LATEST voucher-register fetch for the same company and date is done and ACCEPTED, also finished after the day closed and before that import;
--   in_progress_days      days whose latest fetch or import is queued or running;
--   failed_days           days whose latest fetch or import ended in error (an earlier success no longer counts);
--   confirmed_empty_dates confirmed days that hold no raw sales rows, i.e. verified days without sales. Never inferred from missing rows, a weekday or an insertion time.
-- Imports made before validation existed carry no ACCEPTED mark and prove nothing (outage replies were once recorded as done).
-- Every existing key, its value, the grants, the owner and the callers are unchanged. A client that does not know the key ignores it, and the client that reads it also works without it.
-- No table, index, view, grant, scheduler or timeout is touched. Rollback: scripts/periodic-reporting/sales-import-evidence-rollback.sql
BEGIN;
SET LOCAL lock_timeout='3s';
DO $guard$
DECLARE h text:=md5(pg_get_functiondef('periodic_private.sales(date,date)'::regprocedure));
BEGIN
 IF h<>'e420839499851d396bbd76e28c9f20f5' THEN RAISE EXCEPTION 'periodic_private.sales is not the reviewed preimage (found %)',h; END IF;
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
  'unavailable_reason',CASE WHEN x.n>0 THEN NULL WHEN av.j->>'state' IN ('NO_SALES_DATA','NOT_AVAILABLE_FOR_PERIOD','SOURCE_LAGS_REQUEST') THEN 'SALES_NOT_YET_AVAILABLE' ELSE 'NO_TRANSACTIONS_RECORDED' END,
  'import_evidence',CASE WHEN a<=b AND b-a<=31 THEN (
   SELECT jsonb_build_object('contract','SALES_IMPORT_EVIDENCE_V2','days',count(*),
    'confirmed_days',count(*) FILTER (WHERE e.confirmed),
    'in_progress_days',count(*) FILTER (WHERE e.busy),
    'failed_days',count(*) FILTER (WHERE e.failed AND NOT e.busy),
    'confirmed_empty_dates',coalesce(jsonb_agg(e.d ORDER BY e.d) FILTER (WHERE e.confirmed AND NOT e.has_rows),'[]'::jsonb))
   FROM (SELECT g::date d,
     coalesce(u.st='done' AND u.v='ACCEPTED' AND u.fin>=c.closed AND f.st='done' AND f.v='ACCEPTED' AND f.fin>=c.closed AND f.fin<=u.fin,false) confirmed,
     coalesce(u.st IN ('queued','in_progress'),false) OR coalesce(f.st IN ('queued','in_progress'),false) busy,
     coalesce(u.st='error',false) OR coalesce(f.st='error',false) failed,
     EXISTS(SELECT FROM public.tally_sales_vreg_snapshot s WHERE s.voucher_date=g::date) has_rows
    FROM generate_series(a::timestamp,b::timestamp,interval '1 day') g
    CROSS JOIN LATERAL (SELECT (g::date+1)::timestamp AT TIME ZONE 'Asia/Kolkata' closed,public.vreg_company_for_date(g::date) company) c
    LEFT JOIN LATERAL (SELECT j.status::text st,j.params->>'validation_status' v,j.finished_at fin FROM public.etl_jobs j
      WHERE j.job_type='UPSERT_VREG_SALES' AND j.vreg_date_extracted=g::date AND j.params->>'company'=c.company ORDER BY j.created_at DESC NULLS LAST,j.id DESC LIMIT 1) u ON true
    LEFT JOIN LATERAL (SELECT j.status::text st,j.params->>'validation_status' v,j.finished_at fin FROM public.etl_jobs j
      WHERE j.job_type='FETCH_VREG_LOCAL' AND j.vreg_date_extracted=g::date AND j.params->>'company'=c.company ORDER BY j.created_at DESC NULLS LAST,j.id DESC LIMIT 1) f ON true) e) END)
 FROM (SELECT periodic_private.sales_availability(a,b) j) av,
 LATERAL (SELECT count(*) n,max(source_max_inserted_at) wm,
   CASE WHEN bool_and(n_amb=0 AND billed_amount IS NOT NULL) THEN sum(billed_amount) END amt,
   coalesce(bool_and(n_amb=0 AND billed_amount IS NOT NULL),false) ok
   FROM public.ei_sales_period_groups(a,b)) x
$function$;
COMMIT;
