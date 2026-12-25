-- Rollback of 20261225100000_material_readiness_content_aware_641 (#641 R3 part 1), atomically with its ledger row.
-- Restores the five production definitions captured by the migration itself (app_private.r3_rollback_defs, part 1) and verifies each against the pinned md5,
-- removes every object the migration added, and re-baselines the stored fingerprint to the old shape ONLY when the assessment is current (a stale assessment is left
-- stale so the restored tick refreshes it).  Use only after a post-commit regression; deployment thresholds are in IND_641_R3_SERVER_DEPLOYMENT_RECEIPT_20261225.md.
SET LOCAL lock_timeout='15s'; SET LOCAL statement_timeout='5min';
DO $rb$
DECLARE r record; pins constant jsonb:='{
  "app_private.material_readiness_source_fingerprint()":"6dff5743872c1dfb6dcf5aaab946f035",
  "app_private.material_readiness_tick(boolean)":"585c5e9d72d21109e3ca30baa9f139a9",
  "app_private.refresh_material_readiness_current(text)":"5447bda630edf92bb7c53cceee31ec65",
  "app_private.material_readiness_status_v1()":"9e612ea1e20752b56b08e5fd577d951f",
  "public.ei_material_readiness_request_refresh_v1(text)":"d99ce8bac821a5d2b46c8f525c31d775"}'::jsonb;
 was_current boolean;
BEGIN
 IF to_regclass('app_private.r3_rollback_defs') IS NULL OR (SELECT count(*) FROM app_private.r3_rollback_defs WHERE part=1)<>5 THEN
  RAISE NOTICE 'R3 part 1 is not applied (no captured pre-image); nothing to roll back'; RETURN;
 END IF;
 IF app_private.material_readiness_status_v1()->>'refresh_in_progress'='true' THEN RAISE EXCEPTION 'a readiness refresh is running; retry after it completes'; END IF;
 was_current:=app_private.material_readiness_status_v1()->>'freshness_state'='CURRENT';
 FOR r IN SELECT signature,definition,def_md5,acl FROM app_private.r3_rollback_defs WHERE part=1 ORDER BY signature LOOP
  EXECUTE r.definition;
  IF md5(pg_get_functiondef(r.signature::regprocedure)) IS DISTINCT FROM r.def_md5 OR r.def_md5 IS DISTINCT FROM pins->>r.signature THEN
   RAISE EXCEPTION 'restored % is not the pinned production pre-image', r.signature;
  END IF;
  IF (SELECT proacl::text FROM pg_proc WHERE oid=r.signature::regprocedure) IS DISTINCT FROM r.acl THEN RAISE EXCEPTION 'ACL of % changed', r.signature; END IF;
 END LOOP;
 DROP FUNCTION IF EXISTS app_private.material_readiness_fingerprint_diff(jsonb,jsonb);
 DROP FUNCTION IF EXISTS app_private.material_readiness_source_fingerprint_v2(jsonb);
 DROP FUNCTION IF EXISTS app_private.material_readiness_table_digest_v2(oid,text);
 DROP FUNCTION IF EXISTS app_private.material_readiness_dependency_set_v2();
 DROP TABLE IF EXISTS app_private.material_readiness_event;
 ALTER TABLE app_private.material_readiness_control DROP CONSTRAINT IF EXISTS material_readiness_control_intervals_chk;
 ALTER TABLE app_private.material_readiness_control DROP COLUMN IF EXISTS dependency_set, DROP COLUMN IF EXISTS source_changed_detail,
  DROP COLUMN IF EXISTS min_refresh_interval_s, DROP COLUMN IF EXISTS manual_min_interval_s;
 DELETE FROM app_private.r3_rollback_defs WHERE part=1;
 IF NOT EXISTS(SELECT 1 FROM app_private.r3_rollback_defs) THEN DROP TABLE app_private.r3_rollback_defs; END IF;
 -- the restored tick compares the OLD fingerprint shape: re-baseline it when (and only when) nothing was pending
 IF was_current THEN
  UPDATE app_private.material_readiness_control SET source_fingerprint=app_private.material_readiness_source_fingerprint(),source_changed_at=NULL,source_changed_fingerprint=NULL WHERE singleton;
 ELSE
  UPDATE app_private.material_readiness_control SET source_fingerprint=NULL WHERE singleton;
 END IF;
END $rb$;
DELETE FROM supabase_migrations.schema_migrations WHERE version='20261225100000' AND name='material_readiness_content_aware_641';
