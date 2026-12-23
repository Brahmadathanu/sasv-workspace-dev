#!/usr/bin/env bash
# Disposable-database harness for the IND canonical cutover (#641). Refuses anything but a local fixture cluster.
# Usage: PGHOST=127.0.0.1 PGPORT=.. PGUSER=postgres ind-canonical-641-run.sh [dbname]
set -euo pipefail
export PGCLIENTENCODING=UTF8
cd "$(dirname "$0")"
HOST="${PGHOST:-/var/run/postgresql}"
case "$HOST" in /*|localhost|127.0.0.1|::1) ;; *) echo "REFUSED: PGHOST '$HOST' is not a local socket/loopback" >&2; exit 2;; esac
DB="${1:-ind_canonical_fixture}"
case "$DB" in ind_canonical_fixture*) ;; *) echo "REFUSED: database name must start with ind_canonical_fixture (got $DB)" >&2; exit 2;; esac
MIGDIR=../../supabase/migrations
MIG=$MIGDIR/20261223120000_ind_canonical_stock_consumption_641.sql
CAND=$MIGDIR/20261222190036_ei_final_closure_evidence_correction_641.sql
test "$(grep -c 'BEGIN PREIMAGE GUARD' $MIG)" = 1 && test "$(grep -c 'END PREIMAGE GUARD' $MIG)" = 1
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
# the fixture has no production pre-image: strip ONLY the marked guard block (production runs it unmodified)
sed '/-- BEGIN PREIMAGE GUARD/,/-- END PREIMAGE GUARD/d' $MIG > "$T/mig.sql"
# the two IND functions of the evidence-correction candidate, verbatim (the rest of that candidate is outside this cutover)
sed -n '/^CREATE FUNCTION app_private.ind_history_months_v1/,/^END \$fn\$;/p' $CAND > "$T/candidate_ind_functions.sql"
sed -n '/^CREATE FUNCTION periodic_private.exception_diagnostics_v1/,/^END \$f\$;/p' $CAND >> "$T/candidate_ind_functions.sql"
test "$(grep -c '^CREATE FUNCTION' "$T/candidate_ind_functions.sql")" = 3
build() {
  if [ "$(psql -X -d postgres -Atc "select count(*) from pg_database where datname='$1'")" = 1 ]; then
    test "$(psql -X -d "$1" -Atc "select coalesce(to_regclass('public.fixture_marker')::text,'')")" = "fixture_marker" || { echo "REFUSED: $1 has no fixture marker" >&2; exit 2; }
  fi
  psql -X -d postgres -v ON_ERROR_STOP=1 -qc "DROP DATABASE IF EXISTS $1" -c "CREATE DATABASE $1"
  psql -X -d "$1" -v ON_ERROR_STOP=1 -q -f preimage-fixture.sql -f "$T/candidate_ind_functions.sql"
}
P="psql -X -d $DB -v ON_ERROR_STOP=1 -q"
build "$DB"
$P -Atc "select 'PG '||current_setting('server_version')"
$P -Atc "select p.oid::regprocedure||'='||md5(pg_get_functiondef(p.oid)) from pg_proc p where p.proname in ('proc_pec_s5_unified_plan') order by 1" > "$T/planner.pre"
$P -Atc "select p.oid::regprocedure||'='||md5(pg_get_functiondef(p.oid)) from pg_proc p where p.proname in ('ind_history_months_v1','ind_requirement_core_v1') order by 1" > "$T/cand.hashes"
cat "$T/cand.hashes"
$P -f ind-canonical-641-preacceptance.sql
$P -1 -f "$T/mig.sql"
$P -f ind-canonical-641-acceptance.sql
$P -Atc "select p.oid::regprocedure||'='||md5(pg_get_functiondef(p.oid)) from pg_proc p where p.proname in ('proc_pec_s5_unified_plan') order by 1" > "$T/planner.post"
diff "$T/planner.pre" "$T/planner.post" && echo IND_CANONICAL_641_PLANNER_UNCHANGED
# ---- signed HTTP (PostgREST, real JWT verification) against the migrated fixture; CI always sets POSTGREST ------------------------------------------
if [ -n "${POSTGREST:-}" ]; then
  $P -f ind-canonical-641-api-setup.sql
  case "$HOST" in /*) URIHOST="localhost:${PGPORT:-5432}"; URIQ="?host=$HOST";; *) URIHOST="${HOST}:${PGPORT:-5432}"; URIQ="";; esac
  PGRST_DB_URI="postgresql://fixture_api_ind641:fixture-only@${URIHOST}/${DB}${URIQ}" python3 ind-canonical-641-api.py "$POSTGREST"
else
  echo "NOTE: POSTGREST not set; signed-HTTP step skipped"
fi
# ---- concurrency: two real sessions. Stock publications for one date serialise; the second waits and neither loses data -------------------------
CD="$($P -Atc "select (now() AT TIME ZONE 'Asia/Kolkata')::date-5")"
CO="$($P -Atc "select 'SASV '||extract(year from app_private.ind_fy_start_v1('$CD'))::int||'-'||(extract(year from app_private.ind_fy_start_v1('$CD'))::int+1)")"
RA=$(cat /proc/sys/kernel/random/uuid 2>/dev/null || python -c 'import uuid;print(uuid.uuid4())'); RB=$(python -c 'import uuid;print(uuid.uuid4())')
( psql -X -d "$DB" -q -f ind-canonical-641-concurrency.sql -v run=$RA -v grp='INDIRECT MATERIALS AND UTILITIES' -v d=$CD -v co="$CO" -v item='Cotton Waste' -v uom=Kg -v sleep=3 > "$T/conc.a" 2>&1 ) &
sleep 1
S0=$(date +%s)
psql -X -d "$DB" -q -v ON_ERROR_STOP=1 -f ind-canonical-641-concurrency.sql -v run=$RB -v grp=FUEL -v d=$CD -v co="$CO" -v item='Diesel' -v uom=Ltr -v sleep=0 > "$T/conc.b" 2>&1
S1=$(date +%s); wait
test $((S1-S0)) -ge 2 || { echo "second publication did not wait for the first ($((S1-S0))s)"; cat "$T/conc.a" "$T/conc.b"; exit 1; }
grep -q PUBLISHED "$T/conc.a" && grep -q PUBLISHED "$T/conc.b" || { echo "concurrent publication failed"; cat "$T/conc.a" "$T/conc.b"; exit 1; }
test "$($P -Atc "select count(*)||','||count(*) filter (where source_group='FUEL') from public.tally_ind_stock_snapshot where as_of_date='$CD'")" = "2,1"
# the same run submitted twice at the same time publishes once
RC=$(python -c 'import uuid;print(uuid.uuid4())')
( psql -X -d "$DB" -q -f ind-canonical-641-concurrency.sql -v run=$RC -v grp=FUEL -v d=$CD -v co="$CO" -v item='Firewood' -v uom=Kg -v sleep=3 > "$T/conc.c" 2>&1 ) &
sleep 1
psql -X -d "$DB" -q -v ON_ERROR_STOP=1 -f ind-canonical-641-concurrency.sql -v run=$RC -v grp=FUEL -v d=$CD -v co="$CO" -v item='Firewood' -v uom=Kg -v sleep=0 > "$T/conc.d" 2>&1; wait
grep -q ALREADY_PUBLISHED "$T/conc.d" && grep -q 'PUBLISHED' "$T/conc.c" || { echo "duplicate submission not handled"; cat "$T/conc.c" "$T/conc.d"; exit 1; }
echo IND_CANONICAL_641_CONCURRENCY_PASS

# ---- guard isolation: the quiesce / overlap / already-applied refusals, with only the hash comparisons neutralised --------------------------------
sed -n '/-- BEGIN PREIMAGE GUARD/,/-- END PREIMAGE GUARD/p' $MIG | sed -e 's/md5(pg_get_functiondef(r.fn::regprocedure))<>r.hash/false/' -e 's/OR md5(pg_get_viewdef(r.vw::regclass))<>r.hash/OR false/' > "$T/guard.sql"
G="${DB}_guard"
build "$G"
PG_="psql -X -d $G -v ON_ERROR_STOP=1 -q"
$PG_ -f "$T/guard.sql" || { echo "guard must pass on a quiet fixture"; exit 1; }
expect_guard() { # $1=sql to run first, $2=fragment
  build "$G"; psql -X -d "$G" -q -c "$1"
  out="$(psql -X -d "$G" -v ON_ERROR_STOP=1 -q -f "$T/guard.sql" 2>&1)" && { echo "guard unexpectedly passed: $1"; exit 1; }
  echo "$out" | grep -q "$2" || { echo "guard refused for the wrong reason ($2): $out"; exit 1; }
}
expect_guard "INSERT INTO etl_jobs(job_type,status) VALUES ('PARSE_FUEL_STOCK_SNAPSHOT','queued')" "cutover refused"
expect_guard "INSERT INTO etl_jobs(job_type,status) VALUES ('PARSE_CONSUMABLES_MONTHLY','in_progress')" "cutover refused"
expect_guard "INSERT INTO etl_jobs(job_type,params,status) VALUES ('FETCH_XML','{\"request_path\":\"D:\\\\tally-agent\\\\config\\\\requests\\\\item_monthly_summary_request.xml\"}','queued')" "cutover refused"
expect_guard "INSERT INTO tally_fuel_stock_snapshot(as_of_date,tally_item_name,qty_value) VALUES ('2026-12-22','Cotton Waste',1)" "overlap"
expect_guard "CREATE TABLE tally_ind_stock_snapshot(x int)" "already exist"
expect_guard "DROP FUNCTION app_private.ind_history_months_v1(date,date)" "evidence-correction candidate"
echo IND_CANONICAL_641_GUARD_ISOLATION_PASS

# ---- rollback drill: refuses while jobs are active, then restores definitions/ACLs/structure exactly and keeps all history ----------------------
$P -f ind-canonical-641-rollback-prepare.sql
$P -c "INSERT INTO etl_jobs(job_type,params,status) VALUES ('PARSE_IND_STOCK_SNAPSHOT','{}','queued')"
if $P -1 -f ind-canonical-641-rollback.sql 2>"$T/rb.err"; then echo "rollback ran with an active IND job"; exit 1; fi
grep -q "rollback refused" "$T/rb.err" || { echo "rollback refused for the wrong reason"; cat "$T/rb.err"; exit 1; }
$P -c "DELETE FROM etl_jobs"
$P -1 -f ind-canonical-641-rollback.sql
$P -f ind-canonical-641-rollback-acceptance.sql
echo IND_CANONICAL_641_ROLLBACK_PASS
# the cutover can be re-applied after a rollback (history tables were renamed, not dropped)
$P -1 -f "$T/mig.sql"
$P -Atc "select 'REAPPLY rows='||(select count(*) from public.tally_ind_stock_snapshot)||' fuel='||(select count(*) from public.tally_ind_stock_snapshot where source_group='FUEL')||' monthly='||(select count(*) from public.tally_ind_monthly_consumption)"
test "$($P -Atc "select (select count(*) from public.tally_ind_stock_snapshot where source_group='FUEL')>0 and to_regclass('public.tally_fuel_stock_snapshot_retired_641') is not null")" = t
echo IND_CANONICAL_641_REAPPLY_PASS
echo IND_CANONICAL_641_HARNESS_DONE
