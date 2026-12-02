-- Run this file ALONE in Supabase SQL Editor as postgres.
-- Owner-authorised Package 2 only. No persistent role grant or selector.
-- Every iteration commits one existing R4 step; final receipts verified before commit.
DO $bulk$
DECLARE
  approved bigint[] := ARRAY[62,65,67,68,69,70,71,72,73,74,79,80,81,82,86,87,88,89,90,92,93,94,95,96,99,102,103,104,107,108,111,112,113,114,115,118,119,121,124,125,126,127,128,148]::bigint[];
  expected jsonb := '{"62":36456,"65":36424,"67":36424,"68":36424,"69":36424,"70":36424,"71":36424,"72":145673,"73":257634,"74":262113,"79":264175,"80":345514,"81":264175,"82":350688,"86":352883,"87":362604,"88":362591,"89":362585,"90":362621,"92":361387,"93":361399,"94":361538,"95":25233,"96":361713,"99":361696,"102":352032,"103":361582,"104":361582,"107":361582,"108":361582,"111":354753,"112":354753,"113":354753,"114":354751,"115":354751,"118":353922,"119":353922,"121":353778,"124":354629,"125":354506,"126":353732,"127":353385,"128":353385,"148":354356}'::jsonb;
  v_run bigint;
  v_checked_run bigint;
  v_remaining bigint;
  v_uncounted integer;
  v_committed bigint;
  v_step jsonb;
  v_ledger costing.costing_run_retention_ledger;
  v_counts jsonb;
  v_total bigint;
  v_finals integer;
  v_relation record;
  v_remains boolean;
  v_steps integer := 0;
  v_start timestamptz := clock_timestamp();
  v_wal_start pg_lsn := pg_current_wal_insert_lsn();
  v_archive_failures bigint := (SELECT failed_count FROM pg_stat_archiver);
BEGIN
  IF current_user <> 'postgres' OR session_user <> 'postgres' THEN
    RAISE EXCEPTION 'Expected authorised postgres SQL Editor session';
  END IF;
  IF (SELECT count(*) FROM costing.costing_run_retention_ledger WHERE refresh_run_id=ANY(approved)) <> cardinality(approved) THEN
    RAISE EXCEPTION 'Approved ledger manifest mismatch';
  END IF;
  LOOP
    EXIT WHEN v_steps >= 50 OR clock_timestamp() - v_start >= interval '45 seconds';
    IF pg_wal_lsn_diff(pg_current_wal_insert_lsn(),v_wal_start) >= 268435456 THEN
      RAISE NOTICE 'WAL interval budget reached; pause and check resources'; EXIT;
    END IF;
    IF (SELECT failed_count FROM pg_stat_archiver) IS DISTINCT FROM v_archive_failures OR EXISTS (SELECT 1 FROM pg_replication_slots) THEN
      RAISE EXCEPTION 'Archive or replication condition changed';
    END IF;
    SET LOCAL lock_timeout = '5s';
    IF current_setting('transaction_isolation') <> 'read committed' THEN
      RAISE EXCEPTION 'Read committed required';
    END IF;
    LOCK TABLE costing_retention.retention_policy IN EXCLUSIVE MODE;
    IF NOT EXISTS (SELECT 1 FROM costing_retention.retention_policy WHERE NOT purge_enabled AND pilot_run_id IS NULL)
      OR EXISTS (SELECT 1 FROM costing.costing_refresh_run WHERE overall_status IN ('QUEUED','RUNNING'))
      OR EXISTS (SELECT 1 FROM costing_retention.fn_purge_structural_blockers())
      OR EXISTS (SELECT 1 FROM pg_auth_members a JOIN pg_roles r ON r.oid=a.roleid WHERE r.rolname='sasv_retention_executor' AND a.set_option)
    THEN RAISE EXCEPTION 'Preflight failed: policy, refresh, structure or executor membership'; END IF;
    IF (SELECT count(*) FROM costing.costing_run_retention_ledger WHERE detail_state='PURGE_IN_PROGRESS') > 1
      OR EXISTS (SELECT 1 FROM costing.costing_run_retention_ledger WHERE detail_state='PURGE_IN_PROGRESS' AND NOT(refresh_run_id=ANY(approved))) THEN
      RAISE EXCEPTION 'Unexpected in-progress run';
    END IF;
    SELECT l.refresh_run_id INTO v_run
    FROM costing.costing_run_retention_ledger l
    WHERE l.refresh_run_id=ANY(approved) AND l.detail_state<>'DETAILS_PURGED'
    ORDER BY (l.detail_state='PURGE_IN_PROGRESS') DESC,l.refresh_run_id LIMIT 1;
    IF v_run IS NULL THEN EXIT; END IF;
    IF NOT EXISTS (SELECT 1 FROM costing.costing_refresh_run WHERE id=v_run AND period_start<'2026-11-01' AND overall_status IN ('SUCCESS','FAILED','CANCELLED'))
      OR EXISTS (SELECT 1 FROM costing_retention.fn_purge_run_blockers(v_run))
    THEN RAISE EXCEPTION 'Run % failed eligibility',v_run; END IF;
    IF v_checked_run IS DISTINCT FROM v_run THEN
      SELECT coalesce(sum(rows_for_run),0),count(*) FILTER (WHERE rows_for_run IS NULL)
        INTO v_remaining,v_uncounted FROM costing_retention.fn_purge_run_preview(v_run);
      SELECT coalesce(sum(deleted_rows),0) INTO v_committed FROM costing_retention.purge_step_receipt WHERE refresh_run_id=v_run AND kind='STEP';
      IF v_uncounted<>0 OR v_remaining+v_committed IS DISTINCT FROM (expected->>v_run::text)::bigint THEN
        RAISE EXCEPTION 'Run % scope drift: remaining %, committed %',v_run,v_remaining,v_committed;
      END IF;
      v_checked_run := v_run;
    END IF;
    UPDATE costing_retention.retention_policy SET pilot_run_id=v_run,updated_at=clock_timestamp();
    EXECUTE 'GRANT sasv_retention_executor TO postgres WITH SET TRUE, INHERIT FALSE';
    EXECUTE 'SET LOCAL ROLE sasv_retention_executor';
    SELECT costing_retention.purge_run_step(v_run,5000) INTO v_step;
    EXECUTE 'RESET ROLE';
    EXECUTE 'REVOKE sasv_retention_executor FROM postgres GRANTED BY postgres';
    IF (v_step->>'run')::bigint IS DISTINCT FROM v_run THEN RAISE EXCEPTION 'Run mismatch'; END IF;
    IF (v_step->>'done')::boolean THEN
      SELECT * INTO STRICT v_ledger FROM costing.costing_run_retention_ledger WHERE refresh_run_id=v_run;
      SELECT coalesce(jsonb_object_agg(table_name,removed),'{}'),coalesce(sum(removed),0)
      INTO v_counts,v_total FROM (SELECT table_name,sum(deleted_rows) removed FROM costing_retention.purge_step_receipt
        WHERE refresh_run_id=v_run AND kind='STEP' AND purge_receipt_id=v_ledger.purge_receipt_id GROUP BY table_name) s;
      SELECT count(*) INTO v_finals FROM costing_retention.purge_step_receipt
        WHERE refresh_run_id=v_run AND kind='FINAL' AND purge_receipt_id=v_ledger.purge_receipt_id AND deleted_rows=v_total AND residual_after=0;
      IF v_ledger.detail_state<>'DETAILS_PURGED' OR v_total IS DISTINCT FROM (expected->>v_run::text)::bigint OR v_finals<>1 OR v_ledger.removed_row_counts IS DISTINCT FROM v_counts OR
        v_ledger.verification_digest IS DISTINCT FROM encode(sha256(convert_to(v_run::text||'|'||v_counts::text||'|zero-residual','UTF8')),'hex')
      THEN RAISE EXCEPTION 'Final receipt mismatch for %',v_run; END IF;
      FOR v_relation IN SELECT * FROM costing_retention.fn_purge_order() LOOP
        EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I.%I WHERE %I=$1)',v_relation.table_schema,v_relation.table_name,v_relation.run_column) INTO v_remains USING v_run;
        IF v_remains THEN RAISE EXCEPTION 'Residual rows for %',v_run; END IF;
      END LOOP;
    ELSIF coalesce((v_step->>'deleted')::bigint,0) NOT BETWEEN 1 AND 5000 THEN
      RAISE EXCEPTION 'Unexpected batch size';
    END IF;
    SELECT coalesce(sum(deleted_rows),0) INTO v_committed FROM costing_retention.purge_step_receipt WHERE refresh_run_id=v_run AND kind='STEP';
    IF v_committed > (expected->>v_run::text)::bigint THEN RAISE EXCEPTION 'Run % exceeds approved baseline',v_run; END IF;
    UPDATE costing_retention.retention_policy SET pilot_run_id=NULL,updated_at=clock_timestamp() WHERE pilot_run_id=v_run AND NOT purge_enabled;
    COMMIT;
    v_steps := v_steps+1;
  END LOOP;
  RAISE NOTICE 'Committed % bounded steps in this invocation',v_steps;
END
$bulk$;
