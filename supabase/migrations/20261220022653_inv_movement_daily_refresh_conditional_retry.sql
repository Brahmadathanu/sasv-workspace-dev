-- Job 72 conditional retry at 02:15 UTC (07:45 IST). Runs only if job 72 has not succeeded in the last 4 hours, then executes
-- job 72's own stored command, so every guard is inherited: live-Tally probe (inv_company_probe_ok, 6 h; also enforced inside
-- enqueue_inv_movement_range), advisory lock, queued/in_progress skip, and duplicate protection (same IST-date run key => same
-- idempotency key => SKIP_ALREADY_ENQUEUED, backed by the unique index). The probe is never bypassed.
-- Rollback: supabase/rollback-evidence/db-stability-20261220/rollback_job72_retry.sql
DO $g$ BEGIN
  IF (SELECT count(*) FROM cron.job WHERE jobname='inv_movement_daily_refresh_0545_IST' AND jobid=72 AND schedule='15 0 * * *')<>1 THEN RAISE EXCEPTION 'Preimage drift: job 72 changed'; END IF;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname='inv_movement_daily_refresh_retry_0745_IST') THEN RAISE EXCEPTION 'Preimage drift: retry job exists'; END IF;
END $g$;
SELECT cron.schedule('inv_movement_daily_refresh_retry_0745_IST', '15 2 * * *',
$c$DO $b$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job_run_details d JOIN cron.job j ON j.jobid=d.jobid
             WHERE j.jobname='inv_movement_daily_refresh_0545_IST' AND d.status='succeeded' AND d.start_time > now() - interval '4 hours') THEN
    RETURN;
  END IF;
  EXECUTE (SELECT command FROM cron.job WHERE jobname='inv_movement_daily_refresh_0545_IST');
END $b$;$c$);
