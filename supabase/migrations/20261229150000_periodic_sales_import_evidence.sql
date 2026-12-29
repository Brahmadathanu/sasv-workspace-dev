-- Periodic Reporting: sales import evidence for a period (additive, read-only function body change).
-- periodic_private.sales gains one key, import_evidence (SALES_IMPORT_EVIDENCE_V2), for ranges of up to 32 days:
--   confirmed_days        days whose LATEST source fetch and LATEST sales import, both for the company that owns the date, prove the day complete:
--                         the fetch was a forced fresh one (never a reused file), is done, ACCEPTED and SUCCESS with a recorded source hash, and finished after the day closed (IST);
--                         the import is done and ACCEPTED, STARTED after that fetch finished, and could read only the worker's file for that date (allow_fetch false, no refetch, no stored source);
--                         no other job that can write that file, for any company, existed unfinished between that fetch and the end of the import. Creation time is used because a retry
--                         resets the start time, so a job whose own times are missing or reset still counts against the day. Together these identify the file that was read;
--   in_progress_days      days whose latest fetch or import is queued or running;
--   failed_days           days whose latest fetch or import ended in error (an earlier success no longer counts);
--   no_record_days        days with no fetch and no import on record for that company (history that cannot be verified from the job records);
--   confirmed_empty_dates confirmed days that hold no raw sales rows, i.e. verified days without sales. Never inferred from missing rows, a weekday or an insertion time.
-- The database marks every finished import ACCEPTED, so that mark alone proves nothing: the validated source file and the order of the two jobs carry the proof.
-- Jobs finished before validation existed carry no mark and prove nothing (outage replies were once recorded as done).
-- Cost: one bounded read of the import jobs (idx_etl_jobs_upsert_vreg_vdate_created), one of the fetch jobs and one of the jobs that can write the file per call, whatever the number of days. No new index.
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
    'no_record_days',count(*) FILTER (WHERE e.unrecorded),
    'confirmed_empty_dates',coalesce(jsonb_agg(e.d ORDER BY e.d) FILTER (WHERE e.confirmed AND NOT e.has_rows),'[]'::jsonb))
   FROM (SELECT g::date d,
     coalesce(f.st='done' AND f.v='ACCEPTED' AND f.ok AND f.fin>=(g::date+1)::timestamp AT TIME ZONE 'Asia/Kolkata'
      AND u.st='done' AND u.v='ACCEPTED' AND u.local_only AND u.started>=f.fin AND u.fin>=u.started
      AND NOT EXISTS(SELECT FROM unnest(w.ids,w.s,w.e) x(id,s,e) WHERE x.id<>f.id AND x.id<>u.id AND x.s<=u.fin AND x.e>=f.fin),false) confirmed,
     coalesce(u.st IN ('queued','in_progress'),false) OR coalesce(f.st IN ('queued','in_progress'),false) busy,
     coalesce(u.st='error',false) OR coalesce(f.st='error',false) failed,
     u.d IS NULL AND f.d IS NULL unrecorded,
     EXISTS(SELECT FROM public.tally_sales_vreg_snapshot s WHERE s.voucher_date=g::date) has_rows
    FROM generate_series(a::timestamp,b::timestamp,interval '1 day') g
    LEFT JOIN (SELECT DISTINCT ON (j.vreg_date_extracted) j.vreg_date_extracted d,j.id,j.status::text st,j.params->>'validation_status' v,j.started_at started,j.finished_at fin,
      j.params->>'allow_fetch'='false' AND coalesce(j.params->>'force_refetch','false')='false' AND NOT j.params ? 'source_key' local_only
      FROM public.etl_jobs j WHERE j.job_type='UPSERT_VREG_SALES' AND j.vreg_date_extracted BETWEEN a AND b AND j.params->>'company'=public.vreg_company_for_date(j.vreg_date_extracted)
      ORDER BY j.vreg_date_extracted,j.created_at DESC NULLS LAST,j.id DESC) u ON u.d=g::date
    LEFT JOIN (SELECT DISTINCT ON (j.vreg_date_extracted) j.vreg_date_extracted d,j.id,j.status::text st,j.params->>'validation_status' v,j.finished_at fin,
      j.params->>'force_refetch'='true' AND j.params->>'fetch_status'='SUCCESS' AND coalesce(j.params->>'source_hash','')<>'' ok
      FROM public.etl_jobs j WHERE j.job_type='FETCH_VREG_LOCAL' AND j.vreg_date_extracted BETWEEN a AND b AND j.params->>'company'=public.vreg_company_for_date(j.vreg_date_extracted)
      ORDER BY j.vreg_date_extracted,j.created_at DESC NULLS LAST,j.id DESC) f ON f.d=g::date
    LEFT JOIN (SELECT j.vreg_date_extracted d,array_agg(j.id) ids,array_agg(coalesce(j.created_at,'-infinity')) s,array_agg(coalesce(j.finished_at,'infinity')) e
      FROM public.etl_jobs j WHERE j.job_type IN ('FETCH_VREG_LOCAL','UPSERT_VREG_SALES','UPSERT_VREG_PURCHASES','UPSERT_RM_PM_ISSUES') AND j.vreg_date_extracted BETWEEN a AND b
       AND (j.job_type='FETCH_VREG_LOCAL' OR j.params->>'allow_fetch' IS DISTINCT FROM 'false') GROUP BY 1) w ON w.d=g::date) e) END)
 FROM (SELECT periodic_private.sales_availability(a,b) j) av,
 LATERAL (SELECT count(*) n,max(source_max_inserted_at) wm,
   CASE WHEN bool_and(n_amb=0 AND billed_amount IS NOT NULL) THEN sum(billed_amount) END amt,
   coalesce(bool_and(n_amb=0 AND billed_amount IS NOT NULL),false) ok
   FROM public.ei_sales_period_groups(a,b)) x
$function$;
COMMIT;
