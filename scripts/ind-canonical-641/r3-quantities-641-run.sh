#!/usr/bin/env bash
# R3 part 2 (#641) local acceptance runner.  Disposable local cluster only.  Usage: PGHOST=127.0.0.1 PGPORT=.. PGUSER=postgres r3-quantities-641-run.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
case "${PGHOST:-}" in /*|localhost|127.0.0.1|::1) ;; *) echo "REFUSED: PGHOST is not a local socket/loopback" >&2; exit 2;; esac
DB=r3_quantities_fixture; T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
PRE="$ROOT/scripts/periodic-reporting/prepared/pec-s5-planner-preimage.sql"
# planner only (first function), the real production RM/PM plan route
awk '{print} /^\$fn\$;/ && !done {done=1; exit}' "$PRE" > "$T/prepared-planner-only.sql"
cp "$T/prepared-planner-only.sql" "$HERE/prepared-planner-only.sql"; trap 'rm -rf "$T" "$HERE/prepared-planner-only.sql"' EXIT
psql -X -d postgres -v ON_ERROR_STOP=1 -qc "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB"
cd "$HERE"
sed -n '1,/^-- stub md5/p' r3-quantities-641-acceptance.sql > "$T/part1.sql"
sed -n '/^-- stub md5/,$p' r3-quantities-641-acceptance.sql > "$T/part2.sql"
psql -X -d $DB -v ON_ERROR_STOP=1 -q -v migration_sql=/dev/null -f "$T/part1.sql" >/dev/null
MD5="$(psql -X -d $DB -Atc "select md5(pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure))")"
sed "s/4deba97365d13ff50d718b973df7689f/$MD5/" "$ROOT/supabase/migrations/20261225110000_material_requirement_quantities_641.sql" > "$T/migration.sql"
psql -X -d $DB -v ON_ERROR_STOP=1 -q -v migration_sql="$T/migration.sql" -v rollback_sql="$HERE/r3-quantities-641-rollback.sql" -f "$T/part2.sql" 2>&1 | grep -v "^SET$" | tail -30
