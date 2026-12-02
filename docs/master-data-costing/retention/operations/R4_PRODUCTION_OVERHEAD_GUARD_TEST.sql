BEGIN;
SET LOCAL lock_timeout='5s';
DO $pin$ BEGIN
 IF md5(pg_get_functiondef('costing.fn_immutable_production_overhead_snapshot()'::regprocedure)) <> '8872f8cf2d8efa11d0df0b6fca516614' THEN RAISE EXCEPTION 'Original guard drift'; END IF;
 IF (SELECT count(*) FROM costing_retention.purge_allowlist WHERE table_schema='costing' AND classification='SNAPSHOT_PURGEABLE' AND run_column='refresh_run_id' AND table_name IN ('product_production_overhead_step_snapshot','product_production_overhead_workload_snapshot','sku_production_overhead_allocation_snapshot'))<>3 THEN RAISE EXCEPTION 'Allowlist drift'; END IF;
 IF NOT EXISTS(SELECT 1 FROM costing_retention.retention_policy WHERE NOT purge_enabled AND pilot_run_id IS NULL) OR EXISTS(SELECT 1 FROM costing.costing_refresh_run WHERE overall_status IN ('QUEUED','RUNNING')) THEN RAISE EXCEPTION 'Unsafe deployment state'; END IF;
END $pin$;
CREATE OR REPLACE FUNCTION costing.fn_immutable_production_overhead_snapshot()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'costing','public','pg_temp'
AS $function$
BEGIN
 IF tg_op='DELETE' AND tg_table_schema='costing' AND tg_table_name IN ('product_production_overhead_step_snapshot','product_production_overhead_workload_snapshot','sku_production_overhead_allocation_snapshot') THEN
   IF costing_retention.is_authorized_purge_delete(old.refresh_run_id,tg_table_name) THEN RETURN OLD; END IF;
 END IF;
 RAISE EXCEPTION 'Production Overhead snapshots are immutable';
END;
$function$;
DO $test$
DECLARE t text; target tid; s jsonb;
BEGIN
 FOR t IN SELECT unnest(ARRAY['product_production_overhead_step_snapshot','product_production_overhead_workload_snapshot','sku_production_overhead_allocation_snapshot']) LOOP
  EXECUTE format('SELECT ctid FROM costing.%I WHERE refresh_run_id=82 LIMIT 1',t) INTO target;
  IF target IS NULL THEN RAISE EXCEPTION 'Missing fixture %',t; END IF;
  BEGIN
   EXECUTE format('DELETE FROM costing.%I WHERE ctid=$1',t) USING target;
   RAISE EXCEPTION 'UNEXPECTED_SUCCESS';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Production Overhead snapshots are immutable' THEN RAISE; END IF; END;
  INSERT INTO costing_retention.purge_context(backend_pid,transaction_id,refresh_run_id,table_name) VALUES(pg_backend_pid(),pg_current_xact_id(),82,t);
  BEGIN
   EXECUTE format('UPDATE costing.%I SET refresh_run_id=refresh_run_id WHERE ctid=$1',t) USING target;
   RAISE EXCEPTION 'UNEXPECTED_SUCCESS';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Production Overhead snapshots are immutable' THEN RAISE; END IF; END;
  UPDATE costing_retention.purge_context SET refresh_run_id=81 WHERE backend_pid=pg_backend_pid() AND transaction_id=pg_current_xact_id();
  BEGIN
   EXECUTE format('DELETE FROM costing.%I WHERE ctid=$1',t) USING target;
   RAISE EXCEPTION 'UNEXPECTED_SUCCESS';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Production Overhead snapshots are immutable' THEN RAISE; END IF; END;
  UPDATE costing_retention.purge_context SET refresh_run_id=82,table_name='not_the_target' WHERE backend_pid=pg_backend_pid() AND transaction_id=pg_current_xact_id();
  BEGIN
   EXECUTE format('DELETE FROM costing.%I WHERE ctid=$1',t) USING target;
   RAISE EXCEPTION 'UNEXPECTED_SUCCESS';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Production Overhead snapshots are immutable' THEN RAISE; END IF; END;
  DELETE FROM costing_retention.purge_context WHERE backend_pid=pg_backend_pid() AND transaction_id=pg_current_xact_id();
 END LOOP;
 UPDATE costing_retention.retention_policy SET pilot_run_id=82;
 EXECUTE 'GRANT sasv_retention_executor TO postgres WITH SET TRUE, INHERIT FALSE';
 EXECUTE 'SET LOCAL ROLE sasv_retention_executor';
 SELECT costing_retention.purge_run_step(82,5000) INTO s;
 EXECUTE 'RESET ROLE';
 EXECUTE 'REVOKE sasv_retention_executor FROM postgres GRANTED BY postgres';
 IF s->>'table'<>'product_production_overhead_step_snapshot' OR (s->>'deleted')::bigint<>1414 THEN RAISE EXCEPTION 'Positive mismatch %',s; END IF;
END $test$;
ROLLBACK;