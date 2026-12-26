-- Rollback of 20261225110000_material_requirement_quantities_641 (#641 R3 part 2), atomically with its ledger row.
-- Restores section_v1 from the pre-image the migration captured (guarded by the production md5 4deba97365d13ff50d718b973df7689f at capture time), verifies the restored
-- md5 and ACL, and removes the added function.  The report then simply omits the quantities; no stored data is involved.
SET LOCAL lock_timeout='15s'; SET LOCAL statement_timeout='5min';
DO $rb$
DECLARE fn constant regprocedure:='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'; r record;
BEGIN
 IF to_regclass('app_private.r3_rollback_defs') IS NULL OR NOT EXISTS(SELECT 1 FROM app_private.r3_rollback_defs WHERE part=2) THEN
  RAISE NOTICE 'R3 part 2 is not applied (no captured pre-image); nothing to roll back'; RETURN;
 END IF;
 IF EXISTS(SELECT 1 FROM app_private.r3_rollback_defs WHERE part=3) THEN RAISE EXCEPTION 'R3 part 3 is applied: roll it back first (reverse order)'; END IF;
 SELECT * INTO r FROM app_private.r3_rollback_defs WHERE part=2 AND signature=fn::text;
 EXECUTE r.definition;
 IF md5(pg_get_functiondef(fn)) IS DISTINCT FROM r.def_md5 THEN RAISE EXCEPTION 'restored section_v1 is not the captured pre-image'; END IF;
 IF (SELECT proacl::text FROM pg_proc WHERE oid=fn) IS DISTINCT FROM r.acl THEN RAISE EXCEPTION 'section_v1 ACL changed'; END IF;
 DROP FUNCTION IF EXISTS periodic_private.material_quantities_v1();
 DELETE FROM app_private.r3_rollback_defs WHERE part=2;
 IF NOT EXISTS(SELECT 1 FROM app_private.r3_rollback_defs) THEN DROP TABLE app_private.r3_rollback_defs; END IF;
END $rb$;
DELETE FROM supabase_migrations.schema_migrations WHERE version='20261225110000' AND name='material_requirement_quantities_641';
