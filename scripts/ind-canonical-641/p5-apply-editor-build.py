# Builds the two pasteable Supabase SQL Editor scripts for P5 (#641): apply and rollback.  Each is ONE transaction.
# Usage: python p5-apply-editor-build.py <output-folder> [--any-time]   (--any-time is for the local test only)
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
apply_sql = ("-- IND #641: APPLY P5 (one ordered material refresh) to the live database.  Run the whole script at once.\n"
 "BEGIN;\nSET LOCAL lock_timeout='15s'; SET LOCAL statement_timeout='5min';\n"
 "DO $pre$ BEGIN\n" + window + quiet +
 " IF EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='20261228100000') THEN\n"
 "  RAISE EXCEPTION 'STOPPED: P5 is already applied. Nothing was changed.'; END IF;\nEND $pre$;\n"
 + read('supabase/migrations/20261228100000_material_refresh_sequence_641.sql') +
 "\nINSERT INTO supabase_migrations.schema_migrations(version,name) VALUES('20261228100000','material_refresh_sequence_641');\n"
 "DO $post$ BEGIN\n"
 " IF (SELECT count(*) FROM cron.job WHERE jobname LIKE 'ei_material_refresh_%' AND active)<>3 THEN RAISE EXCEPTION 'P5 check: new jobs missing'; END IF;\n"
 " IF EXISTS(SELECT 1 FROM cron.job j JOIN app_private.r3_rollback_defs d ON d.part=5 AND d.signature='cron:'||j.jobname WHERE j.active) THEN RAISE EXCEPTION 'P5 check: an old job is still active'; END IF;\n"
 " IF (SELECT count(*) FROM app_private.r3_rollback_defs WHERE part=5)<>9 THEN RAISE EXCEPTION 'P5 check: undo records missing'; END IF;\n"
 "END $post$;\nCOMMIT;\n"
 "SELECT 'P5_APPLIED' AS result, (SELECT count(*) FROM cron.job WHERE jobname LIKE 'ei_material_refresh_%' AND active) AS new_jobs,\n"
 " (SELECT count(*) FROM app_private.r3_rollback_defs WHERE part=5 AND signature LIKE 'cron:%') AS old_jobs_switched_off;\n")
rollback_sql = ("-- IND #641: UNDO P5.  Run the whole script at once.  Use only if asked to.\n"
 "BEGIN;\n" + read('scripts/ind-canonical-641/p5-refresh-641-rollback.sql') +
 "\nDELETE FROM supabase_migrations.schema_migrations WHERE version='20261228100000';\nCOMMIT;\n"
 "SELECT 'P5_UNDONE' AS result, (SELECT count(*) FROM cron.job WHERE jobname LIKE 'ei_material_refresh_%') AS new_jobs_left;\n")
for name, sql in (('ind641-p5-APPLY.sql', apply_sql), ('ind641-p5-UNDO.sql', rollback_sql)):
    (out / name).write_text(sql, encoding='utf-8', newline='\n')
    print(name, len(sql))
