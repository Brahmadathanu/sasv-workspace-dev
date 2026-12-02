-- Finish or pause one owner-selected historical run after its current batch.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout='5s';
UPDATE costing_retention.retention_policy
SET pilot_run_id=NULL,updated_at=clock_timestamp()
WHERE NOT purge_enabled AND pilot_run_id=:'run_id'::bigint;
COMMIT;
