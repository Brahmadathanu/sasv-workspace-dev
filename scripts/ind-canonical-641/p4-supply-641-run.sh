#!/usr/bin/env bash
# P4 (#641) local acceptance.  Disposable local cluster only.  Usage: PGHOST=127.0.0.1 PGPORT=.. PGUSER=postgres p4-supply-641-run.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
case "${PGHOST:-}" in /*|localhost|127.0.0.1|::1) ;; *) echo "REFUSED: PGHOST is not a local socket/loopback" >&2; exit 2;; esac
DB=p4_supply_fixture; T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
MIG="$ROOT/supabase/migrations/20261228110000_material_supply_position_641.sql"
P5="$ROOT/supabase/migrations/20261228100000_material_refresh_sequence_641.sql"
q() { psql -X -d $DB -v ON_ERROR_STOP=1 -q "$@"; }
one() { psql -X -d $DB -v ON_ERROR_STOP=1 -Atc "$1" | tr -d '\r'; }
psql -X -d postgres -v ON_ERROR_STOP=1 -qc "DROP DATABASE IF EXISTS $DB" -c "DROP DATABASE IF EXISTS p5_refresh_fixture" -c "DROP ROLE IF EXISTS authenticated" -c "CREATE DATABASE $DB"
# the generation table, digest and stamps exactly as P5 defines them
{ echo 'CREATE SCHEMA app_private; CREATE SCHEMA periodic_private;'
  sed 's/\r//' "$P5" | sed -n '/^CREATE TABLE app_private.material_refresh_generation(/,/gates_outcome text);/p'
  sed 's/\r//' "$P5" | sed -n '/^CREATE FUNCTION app_private.material_stock_digest_v1/,/^END \$f\$;/p'
  sed 's/\r//' "$P5" | sed -n '/^CREATE FUNCTION app_private.material_set_stamps_v1/,/^END \$f\$;/p'; } >"$T/p5part.sql"
q -f "$T/p5part.sql" >/dev/null
q -f "$HERE/p4-supply-641-fixture.sql" >/dev/null
# the indirect-material priority exactly as the 24 Dec migration defines it, over a synthetic requirement core
sed 's/\r//' "$ROOT/supabase/migrations/20261224100000_ind_final_planning_correction_641.sql" | sed -n '/^CREATE OR REPLACE FUNCTION periodic_private.ind_priority_v1(complete boolean)/,/^\$function\$;/p' >"$T/ind.sql"
q -f "$T/ind.sql" >/dev/null
q -c "REVOKE ALL ON FUNCTION periodic_private.ind_priority_v1(boolean) FROM PUBLIC" >/dev/null
if q -1 -f "$MIG" >"$T/guard.log" 2>&1; then echo "P4 FAIL: applied without a generation"; exit 1; fi
grep -q 'no published generation' "$T/guard.log" || { cat "$T/guard.log"; exit 1; }
q -c "select public.fixture_publish()" >/dev/null
if q -1 -f "$MIG" >"$T/guard.log" 2>&1; then echo "P4 FAIL: unpinned pre-image accepted"; exit 1; fi
grep -q 'not the pinned production definition' "$T/guard.log" || { cat "$T/guard.log"; exit 1; }
cp "$MIG" "$T/mig.sql"
while IFS='|' read -r sig pin; do
  here="$(one "select md5(pg_get_functiondef('$sig'::regprocedure))")"; sed -i "s/$pin/$here/" "$T/mig.sql"
done < <(grep -oE '"[a-z_]+\.[a-z_0-9]+\([^"]*\)":"[0-9a-f]{32}"' "$MIG" | sed -E 's/^"([^"]+)":"([0-9a-f]{32})"$/\1|\2/')
defs() { one "select md5(string_agg(pg_get_functiondef(p.oid)||coalesce(p.proacl::text,''),'' order by p.oid::regprocedure::text)) from pg_proc p where p.pronamespace='periodic_private'::regnamespace or p.proname='ei_periodic_report_document_v1'"; }
PRE="$(defs)"
q -1 -f "$T/mig.sql" >/dev/null
# the production rehearsal's checks, run as a reader without procurement access
PGOPTIONS="-c fixture.procurement=off" psql -X -d $DB -v ON_ERROR_STOP=1 -Atf "$HERE/p5p4-rehearsal-checks.sql" | tr -d '\r'
q -f "$HERE/p4-supply-641-acceptance.sql" 2>&1 | grep -E 'ok |FAIL|ERROR|PASS' | sed 's/^psql:.*NOTICE:  //'
q -1 -f "$HERE/p4-supply-641-rollback.sql" >/dev/null
[ "$(defs)" = "$PRE" ] || { echo "P4 FAIL: rollback did not restore"; exit 1; }
q -1 -f "$T/mig.sql" >/dev/null
echo "P4_ROLLBACK_AND_REAPPLY_PASS"
# the pasteable apply / undo packages and the bounded deploy check, against stand-ins for the ledger, upload-job and scheduler tables
q -1 -f "$HERE/p4-supply-641-rollback.sql" >/dev/null
[ -n "$(one "select 1 from pg_roles where rolname='anon'")" ] || q -c "create role anon" >/dev/null
q -c "create schema if not exists supabase_migrations; create table supabase_migrations.schema_migrations(version text primary key,name text); insert into supabase_migrations.schema_migrations values('20261228100000','p5');
 create table if not exists public.etl_jobs(status text,created_at timestamptz default now()); create schema if not exists cron; create table if not exists cron.job_run_details(start_time timestamptz,status text)" >/dev/null
python3 "$HERE/p4-apply-editor-build.py" "$T" --any-time >/dev/null
while IFS='|' read -r sig pin; do
  here="$(one "select md5(pg_get_functiondef('$sig'::regprocedure))")"; sed -i "s/$pin/$here/" "$T/ind641-p4-APPLY.sql"
done < <(grep -oE '"[a-z_]+\.[a-z_0-9]+\([^"]*\)":"[0-9a-f]{32}"' "$MIG" | sed -E 's/^"([^"]+)":"([0-9a-f]{32})"$/\1|\2/')
q -f "$T/ind641-p4-APPLY.sql" | grep -q 'P4_APPLIED' || { echo "P4 FAIL: apply package"; exit 1; }
q -At -f "$HERE/p4-supply-641-verify.sql" | tr -d '\r'
if q -f "$T/ind641-p4-APPLY.sql" >"$T/guard.log" 2>&1; then echo "P4 FAIL: package applied twice"; exit 1; fi
grep -q 'P4 is already applied' "$T/guard.log" || { cat "$T/guard.log"; exit 1; }
q -f "$T/ind641-p4-UNDO.sql" | grep -q 'P4_UNDONE' || { echo "P4 FAIL: undo package"; exit 1; }
[ "$(defs)" = "$PRE" ] || { echo "P4 FAIL: undo package did not restore"; exit 1; }
echo "P4_DEPLOY_PACKAGE_PASS"
