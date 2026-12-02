-- Only after explicit owner authorization and review of the two dry-run receipts.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout='5s';
DO $$
DECLARE job_id bigint;
BEGIN
 IF (SELECT count(DISTINCT today_ist) FROM costing_retention.retention_job_log
     WHERE mode='DRY_RUN' AND outcome='PLANNED'
       AND today_ist>=costing_retention.fn_today_ist()-2)<2 THEN
  RAISE EXCEPTION 'Two recent successful IST dry-run days are required';
 END IF;
 IF EXISTS (SELECT FROM costing_retention.fn_purge_structural_blockers()) OR
    EXISTS (SELECT FROM costing_retention.retention_policy WHERE pilot_run_id IS NOT NULL OR purge_enabled) THEN
  RAISE EXCEPTION 'Structural blockers or an active execution policy require review';
 END IF;
 SELECT jobid INTO STRICT job_id FROM cron.job WHERE jobname='costing-retention-automation'
   AND username='sasv_retention_executor' AND active
   AND command=$command$SELECT costing_retention.retention_tick('DRY_RUN');$command$;
 PERFORM cron.alter_job(job_id,command=>$command$SET lock_timeout='5s'; SET statement_timeout='60s'; SELECT costing_retention.retention_tick('EXECUTE');$command$);
 UPDATE costing_retention.retention_policy SET purge_enabled=true,updated_at=clock_timestamp();
END $$;
COMMIT;
