-- Owner/orchestrator account only. Explicitly authorize one historical run at a time.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
SELECT set_config('costing_retention.requested_run', :'run_id', true);
LOCK TABLE costing_retention.retention_policy IN EXCLUSIVE MODE;
DO $$
DECLARE requested bigint:=current_setting('costing_retention.requested_run')::bigint;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM costing.costing_refresh_run r
   CROSS JOIN costing_retention.retention_policy p
   WHERE r.id=requested AND r.period_start<p.first_authoritative_month
   AND r.overall_status IN ('SUCCESS','FAILED','CANCELLED')
   AND NOT p.purge_enabled AND (p.pilot_run_id IS NULL OR p.pilot_run_id=requested)) THEN
  RAISE EXCEPTION 'Historical manual selection requires one terminal pre-authority run and disabled automation';
 END IF;
 IF EXISTS (SELECT 1 FROM costing_retention.fn_purge_run_blockers(requested)) THEN
  RAISE EXCEPTION 'Run % has blockers. Review fn_purge_run_blockers for details',requested;
 END IF;
 UPDATE costing_retention.retention_policy SET pilot_run_id=requested,updated_at=clock_timestamp();
END $$;
COMMIT;
