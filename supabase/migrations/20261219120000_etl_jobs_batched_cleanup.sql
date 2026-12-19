-- WP-02/WP-04 (DB stability programme): repair and bound the etl_jobs retention clean-up (cron job 7).
--
-- Defect: public.cleanup_old_jobs() filtered on status 'cancelled', which is not a job_status label
-- (queued, in_progress, done, error). Job 7 has therefore failed every week, and etl_jobs grew to ~210k rows / 211 MB with
-- ~167k `done` rows past the 60-day retention. A naive fix would delete them in one statement (16 indexes, large WAL).
--
-- Dependency review (documented in docs/db-stability-2026-12/ETL_JOBS_CLEANUP_REVIEW.md):
--  * no inbound foreign keys; etl_job_status_history (audit trail, 266k rows) has no FK and is deliberately NOT touched;
--  * idempotency keys embed `|run=<timestamp>`, so freeing keys cannot cause a replay collision;
--  * v_missing_vreg_dates / ei_sales_coverage read UPSERT_VREG_* rows by vreg_date_extracted for the current financial year:
--    those rows are retained until the financial year rolls over;
--  * only status='done' rows are eligible. queued / in_progress / error rows are never deleted; done rows that carry an
--    error_text or a non-ACCEPTED validation_status are retained as potentially unresolved.
--
-- Mechanics: bounded batches (default 2000 rows), oldest first, one batch per cron tick in a night window, deferral when
-- another session has been running > 20 s (retries on the next tick, so nothing is lost), advisory lock, progress log.
-- Rollback: supabase/rollback-evidence/db-stability-20261219/rollback_etl_jobs_batched_cleanup.sql

DO $guard$ BEGIN
 IF pg_get_functiondef('public.cleanup_old_jobs(integer)'::regprocedure) NOT LIKE '%''done'',''error'',''cancelled''%' THEN
   RAISE EXCEPTION 'Preimage drift: cleanup_old_jobs changed';
 END IF;
 IF (SELECT count(*) FROM cron.job WHERE jobid=7 AND command ILIKE '%cleanup_old_jobs(60)%')<>1 THEN
   RAISE EXCEPTION 'Preimage drift: cron job 7 changed';
 END IF;
 IF to_regclass('app_private.etl_jobs_cleanup_log') IS NOT NULL THEN RAISE EXCEPTION 'Preimage drift: cleanup log exists'; END IF;
END $guard$;

CREATE TABLE app_private.etl_jobs_cleanup_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  outcome text NOT NULL,
  deleted integer NOT NULL DEFAULT 0,
  eligible_remaining bigint,
  elapsed_ms numeric,
  detail jsonb
);
ALTER TABLE app_private.etl_jobs_cleanup_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE app_private.etl_jobs_cleanup_log FROM PUBLIC, anon, authenticated, service_role;

-- Single source of truth for eligibility (used by the delete and by the progress count).
CREATE FUNCTION app_private.etl_jobs_cleanup_candidates(p_days integer DEFAULT 60)
RETURNS TABLE(id uuid, created_at timestamptz)
LANGUAGE sql STABLE
SET search_path TO 'pg_catalog', 'public'
AS $f$
  SELECT j.id, j.created_at
  FROM public.etl_jobs j
  WHERE j.status = 'done'::job_status
    AND j.finished_at IS NOT NULL
    AND j.created_at < now() - make_interval(days => p_days)
    AND j.error_text IS NULL
    AND coalesce(j.params->>'validation_status','ACCEPTED') = 'ACCEPTED'
    AND (j.vreg_date_extracted IS NULL
         OR j.vreg_date_extracted < make_date(
              CASE WHEN extract(month FROM (now() AT TIME ZONE 'Asia/Kolkata')) >= 4
                   THEN extract(year FROM (now() AT TIME ZONE 'Asia/Kolkata'))::int
                   ELSE extract(year FROM (now() AT TIME ZONE 'Asia/Kolkata'))::int - 1 END, 4, 1))
$f$;

CREATE FUNCTION app_private.cleanup_etl_jobs_batch(p_days integer DEFAULT 60, p_batch integer DEFAULT 2000)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'app_private'
SET statement_timeout TO '30s'
SET lock_timeout TO '2s'
AS $f$
DECLARE t0 timestamptz := clock_timestamp(); n integer := 0; busy integer; remaining bigint; r jsonb;
BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'Maintenance role required' USING ERRCODE='42501'; END IF;
  IF p_days IS NULL OR p_days < 30 OR p_batch IS NULL OR p_batch < 1 OR p_batch > 5000 THEN
    RAISE EXCEPTION 'cleanup_etl_jobs_batch: p_days must be >= 30 and p_batch within 1..5000' USING ERRCODE='22023';
  END IF;
  IF NOT pg_try_advisory_xact_lock(hashtextextended('sasv:etl-jobs-cleanup',0)) THEN
    r := jsonb_build_object('outcome','SKIPPED_LOCKED','deleted',0);
    INSERT INTO app_private.etl_jobs_cleanup_log(outcome,detail) VALUES ('SKIPPED_LOCKED', r);
    RETURN r;
  END IF;
  -- Resource-aware pacing: defer if any other session has been running a statement for more than 20 s.
  SELECT count(*) INTO busy FROM pg_stat_activity
   WHERE datname = current_database() AND pid <> pg_backend_pid() AND backend_type = 'client backend'
     AND state = 'active' AND query_start < clock_timestamp() - interval '20 seconds';
  IF busy > 0 THEN
    r := jsonb_build_object('outcome','DEFERRED_BUSY','deleted',0,'long_running_sessions',busy);
    INSERT INTO app_private.etl_jobs_cleanup_log(outcome,detail) VALUES ('DEFERRED_BUSY', r);
    RETURN r;
  END IF;

  DELETE FROM public.etl_jobs j
   USING (SELECT c.id FROM app_private.etl_jobs_cleanup_candidates(p_days) c ORDER BY c.created_at LIMIT p_batch) c
   WHERE j.id = c.id AND j.status = 'done'::job_status;   -- status re-checked at delete time (a retry may have re-queued it)
  GET DIAGNOSTICS n = ROW_COUNT;

  SELECT count(*) INTO remaining FROM app_private.etl_jobs_cleanup_candidates(p_days);
  r := jsonb_build_object('outcome','DELETED','deleted',n,'eligible_remaining',remaining,
                          'elapsed_ms', round(extract(epoch FROM clock_timestamp()-t0)*1000,1));
  INSERT INTO app_private.etl_jobs_cleanup_log(outcome,deleted,eligible_remaining,elapsed_ms,detail)
    VALUES ('DELETED', n, remaining, (r->>'elapsed_ms')::numeric, r);
  DELETE FROM app_private.etl_jobs_cleanup_log WHERE id IN (SELECT id FROM app_private.etl_jobs_cleanup_log ORDER BY id DESC OFFSET 500);
  RETURN r;
END $f$;
REVOKE ALL ON FUNCTION app_private.etl_jobs_cleanup_candidates(integer) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION app_private.cleanup_etl_jobs_batch(integer, integer) FROM PUBLIC, anon, authenticated, service_role;

-- Repair the public entry point (same signature and return type). It is now bounded, so the weekly job 7 is a safe backstop.
CREATE OR REPLACE FUNCTION public.cleanup_old_jobs(p_days integer DEFAULT 60)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'app_private'
AS $f$
BEGIN
  RETURN coalesce((app_private.cleanup_etl_jobs_batch(p_days, 2000)->>'deleted')::integer, 0);
END $f$;
-- Narrow only: no client uses this RPC (appears only in generated types); keep postgres and service_role.
REVOKE ALL ON FUNCTION public.cleanup_old_jobs(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_old_jobs(integer) TO service_role;

-- Night window 20:00-21:59 UTC (01:30-03:29 IST), every 10 minutes: up to 10 batches = 20,000 rows per night.
-- Avoids 19:00/19:10 (ingest), 20:05 (63) and the 21:45 sales refresh by minute offsets; no overlap with the 22:00 cluster.
SELECT cron.schedule('etl_jobs_cleanup_batched_night', '12,22,32,42,52 20-21 * * *',
  $c$select app_private.cleanup_etl_jobs_batch(60, 2000);$c$);
