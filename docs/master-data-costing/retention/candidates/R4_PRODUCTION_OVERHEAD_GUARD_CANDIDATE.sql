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
COMMIT;
