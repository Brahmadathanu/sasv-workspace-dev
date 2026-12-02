\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout='90s';
SELECT set_config('costing_retention.requested_run', :'run_id', true);
DO $$
DECLARE requested bigint:=current_setting('costing_retention.requested_run')::bigint;
        l costing.costing_run_retention_ledger;
        s jsonb; total bigint; finals integer; o record; remains boolean;
BEGIN
 SELECT * INTO STRICT l FROM costing.costing_run_retention_ledger WHERE refresh_run_id=requested;
 IF l.detail_state <> 'DETAILS_PURGED' OR l.purge_receipt_id IS NULL THEN
  RAISE EXCEPTION 'Run % has no sealed deletion receipt',requested;
 END IF;
 SELECT coalesce(jsonb_object_agg(table_name,removed),'{}'),coalesce(sum(removed),0)
 INTO s,total FROM (
  SELECT table_name,sum(deleted_rows) removed FROM costing_retention.purge_step_receipt
  WHERE refresh_run_id=requested AND kind='STEP' AND purge_receipt_id=l.purge_receipt_id
  GROUP BY table_name
 ) steps;
 SELECT count(*) INTO finals FROM costing_retention.purge_step_receipt
 WHERE refresh_run_id=requested AND kind='FINAL' AND purge_receipt_id=l.purge_receipt_id
 AND deleted_rows=total AND residual_after=0;
 IF finals<>1 OR l.removed_row_counts IS DISTINCT FROM s OR
    l.verification_digest IS DISTINCT FROM encode(sha256(convert_to(requested::text||'|'||s::text||'|zero-residual','UTF8')),'hex') THEN
  RAISE EXCEPTION 'Run % receipt totals or digest did not reconcile',requested;
 END IF;
 FOR o IN SELECT * FROM costing_retention.fn_purge_order() LOOP
  EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I.%I WHERE %I=$1)',o.table_schema,o.table_name,o.run_column)
   INTO remains USING requested;
  IF remains THEN RAISE EXCEPTION 'Run % has residual detail in %.%',requested,o.table_schema,o.table_name; END IF;
 END LOOP;
END $$;
COMMIT;
