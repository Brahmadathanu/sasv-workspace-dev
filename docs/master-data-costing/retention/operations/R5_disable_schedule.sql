-- Stop future automatic and manual steps. A transaction already running may finish.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout='5s';
UPDATE costing_retention.retention_policy SET purge_enabled=false,pilot_run_id=NULL,updated_at=clock_timestamp();
DO $$ DECLARE job_id bigint; BEGIN
 SELECT jobid INTO job_id FROM cron.job WHERE jobname='costing-retention-automation'
 AND username='sasv_retention_executor';
 IF FOUND THEN PERFORM cron.alter_job(job_id,active=>false); END IF;
END $$;
COMMIT;
