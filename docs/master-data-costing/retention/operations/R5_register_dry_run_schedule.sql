-- Run as DBA after R5. This scheduler registration runs DRY_RUN only.
-- pg_cron must be installed and configured to connect as the executor.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM costing_retention.retention_policy WHERE NOT purge_enabled AND pilot_run_id IS NULL) THEN
  RAISE EXCEPTION 'R5 rehearsal requires disabled execution and no manual pilot';
 END IF;
 IF EXISTS (SELECT 1 FROM cron.job WHERE jobname='costing-retention-automation') THEN
  RAISE EXCEPTION 'Existing costing retention job requires operator review';
 END IF;
END $$;
GRANT USAGE ON SCHEMA cron TO sasv_retention_executor;
GRANT EXECUTE ON FUNCTION cron.schedule(text,text,text) TO sasv_retention_executor;
SET LOCAL ROLE sasv_retention_executor;
SELECT cron.schedule('costing-retention-automation', :'schedule_utc',
                     $$SELECT costing_retention.retention_tick('DRY_RUN');$$);
RESET ROLE;
REVOKE EXECUTE ON FUNCTION cron.schedule(text,text,text) FROM sasv_retention_executor;
COMMIT;
