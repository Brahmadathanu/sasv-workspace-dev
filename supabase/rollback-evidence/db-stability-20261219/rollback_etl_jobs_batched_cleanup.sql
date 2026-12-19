-- Rollback for 20261219120000_etl_jobs_batched_cleanup.sql
-- Rows already deleted by the batched clean-up are NOT restorable from this script (they were `done` jobs past retention;
-- the audit trail in etl_job_status_history was not touched). Stop further deletion first:
SELECT cron.unschedule('etl_jobs_cleanup_batched_night');
-- Restore the pre-change public entry point exactly as captured on 2026-12-19 (note: it is broken - 'cancelled' is not a job_status label):
CREATE OR REPLACE FUNCTION public.cleanup_old_jobs(p_days integer DEFAULT 60)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
DECLARE v_count int;
BEGIN
  DELETE FROM public.etl_jobs
  WHERE created_at < now() - (p_days || ' days')::interval
    AND status IN ('done','error','cancelled');
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN COALESCE(v_count, 0);
END $function$;
GRANT EXECUTE ON FUNCTION public.cleanup_old_jobs(integer) TO PUBLIC, anon, authenticated, service_role;  -- pre-change ACL (authenticated, service_role, postgres)
DROP FUNCTION app_private.cleanup_etl_jobs_batch(integer, integer);
DROP FUNCTION app_private.etl_jobs_cleanup_candidates(integer);
-- Keep the progress log for the record; drop only when no longer needed: DROP TABLE app_private.etl_jobs_cleanup_log;
