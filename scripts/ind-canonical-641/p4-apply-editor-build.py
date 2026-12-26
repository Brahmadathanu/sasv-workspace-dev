# Builds the two pasteable Supabase SQL Editor scripts for P4 (#641): apply and rollback.  Each is ONE transaction.
# Usage: python p4-apply-editor-build.py <output-folder> [--any-time]   (--any-time is for the local test only)
# Neither script runs a report: the checks read the catalogue and the ledger only.
import pathlib, sys
root = pathlib.Path(__file__).resolve().parents[2]
read = lambda p: (root / p).read_text(encoding='utf-8').replace('\r', '')
out = pathlib.Path(sys.argv[1]); any_time = '--any-time' in sys.argv
window = "" if any_time else """ IF (now() AT TIME ZONE 'Asia/Kolkata')::time NOT BETWEEN '12:00' AND '18:00' THEN
  RAISE EXCEPTION 'STOPPED: apply only between 12:00 and 18:00 IST. Nothing was changed.'; END IF;
"""
quiet = """ IF EXISTS(SELECT 1 FROM public.etl_jobs WHERE status::text IN ('queued','in_progress') AND created_at>now()-interval '6 hours') THEN
  RAISE EXCEPTION 'STOPPED: an upload or processing job is still running. Try again later. Nothing was changed.'; END IF;
"""
new = "('material_generation_v1','material_shortage_population_v1','material_supply_position_v1','ind_item_visible_v1')"
doc = "'public.ei_periodic_report_document_v1(text,date)'::regprocedure"
apply_sql = ("-- IND #641: APPLY P4 (material supply position) to the live database.  Run the whole script once.\n"
 "BEGIN;\nSET LOCAL lock_timeout='15s'; SET LOCAL statement_timeout='5min';\n"
 "DO $pre$ BEGIN\n" + window + quiet +
 " IF NOT EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='20261228100000') THEN\n"
 "  RAISE EXCEPTION 'STOPPED: P5 is not applied. Nothing was changed.'; END IF;\n"
 " IF EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='20261228110000') THEN\n"
 "  RAISE EXCEPTION 'STOPPED: P4 is already applied. Nothing was changed.'; END IF;\nEND $pre$;\n"
 + read('supabase/migrations/20261228110000_material_supply_position_641.sql') +
 "\nINSERT INTO supabase_migrations.schema_migrations(version,name) VALUES('20261228110000','material_supply_position_641');\n"
 "DO $post$ BEGIN\n"
 f" IF (SELECT count(*) FROM pg_proc WHERE pronamespace='periodic_private'::regnamespace AND proname IN {new})<>4 THEN RAISE EXCEPTION 'P4 check: new functions missing'; END IF;\n"
 " IF (SELECT count(*) FROM app_private.r3_rollback_defs WHERE part=4)<>4 THEN RAISE EXCEPTION 'P4 check: undo records missing'; END IF;\n"
 f" IF NOT (SELECT coalesce('plan_cache_mode=force_custom_plan'=ANY(proconfig),false) FROM pg_proc WHERE oid={doc}) THEN RAISE EXCEPTION 'P4 check: report setting missing'; END IF;\n"
 f" IF (SELECT proacl::text FROM pg_proc WHERE oid={doc}) IS DISTINCT FROM (SELECT acl FROM app_private.r3_rollback_defs WHERE part=4 AND signature='public.ei_periodic_report_document_v1(text,date)') THEN RAISE EXCEPTION 'P4 check: report permissions changed'; END IF;\n"
 "END $post$;\nCOMMIT;\n"
 "SELECT 'P4_APPLIED' AS result,\n"
 f" (SELECT count(*) FROM pg_proc WHERE pronamespace='periodic_private'::regnamespace AND proname IN {new}) AS new_functions,\n"
 " (SELECT count(*) FROM app_private.r3_rollback_defs WHERE part=4) AS undo_records;\n")
rollback_sql = ("-- IND #641: UNDO P4.  Run the whole script once.  Use only if a rollback condition is met.\n"
 "BEGIN;\n" + read('scripts/ind-canonical-641/p4-supply-641-rollback.sql') +
 "\nDELETE FROM supabase_migrations.schema_migrations WHERE version='20261228110000';\nCOMMIT;\n"
 f"SELECT 'P4_UNDONE' AS result, (SELECT count(*) FROM pg_proc WHERE pronamespace='periodic_private'::regnamespace AND proname IN {new}) AS new_functions_left;\n")
for name, sql in (('ind641-p4-APPLY.sql', apply_sql), ('ind641-p4-UNDO.sql', rollback_sql)):
    (out / name).write_text(sql, encoding='utf-8', newline='\n')
    print(name, len(sql))
