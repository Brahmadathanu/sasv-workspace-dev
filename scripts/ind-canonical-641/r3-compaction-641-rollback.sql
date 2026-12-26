-- Rollback of 20261225120000_periodic_report_payload_compaction_641 (#641 R3 part 3), atomically with its ledger row.
-- Restores section_v1 from the pre-image captured by the migration (md5 and ACL verified) and removes the five added functions.  Run BEFORE the part 2 rollback.
SET LOCAL lock_timeout='15s'; SET LOCAL statement_timeout='5min';
DO $rb$
DECLARE fn constant regprocedure:='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'; r record;
BEGIN
 IF to_regclass('app_private.r3_rollback_defs') IS NULL OR NOT EXISTS(SELECT 1 FROM app_private.r3_rollback_defs WHERE part=3) THEN
  RAISE NOTICE 'R3 part 3 is not applied (no captured pre-image); nothing to roll back'; RETURN;
 END IF;
 SELECT * INTO r FROM app_private.r3_rollback_defs WHERE part=3 AND signature=fn::text;
 EXECUTE r.definition;
 IF md5(pg_get_functiondef(fn)) IS DISTINCT FROM r.def_md5 THEN RAISE EXCEPTION 'restored section_v1 is not the captured pre-image'; END IF;
 IF (SELECT proacl::text FROM pg_proc WHERE oid=fn) IS DISTINCT FROM r.acl THEN RAISE EXCEPTION 'section_v1 ACL changed'; END IF;
 DROP FUNCTION IF EXISTS periodic_private.compact_section_v1(text,jsonb);
 DROP FUNCTION IF EXISTS periodic_private.accepts_defaults_v1();
 DROP FUNCTION IF EXISTS periodic_private.compact_rows_v1(jsonb,text[],text[],jsonb);
 DROP FUNCTION IF EXISTS periodic_private.trim_numbers_v1(jsonb,text[]);
 DROP FUNCTION IF EXISTS periodic_private.unfactor_v1(jsonb,jsonb);
 DROP FUNCTION IF EXISTS periodic_private.factor_v1(jsonb,jsonb);
 DELETE FROM app_private.r3_rollback_defs WHERE part=3;
 IF NOT EXISTS(SELECT 1 FROM app_private.r3_rollback_defs) THEN DROP TABLE app_private.r3_rollback_defs; END IF;
END $rb$;
DELETE FROM supabase_migrations.schema_migrations WHERE version='20261225120000' AND name='periodic_report_payload_compaction_641';
