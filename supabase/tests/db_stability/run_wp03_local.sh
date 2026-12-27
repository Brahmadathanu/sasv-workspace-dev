#!/usr/bin/env bash
# Builds an isolated fixture database, installs the live preimage, applies the S1 migration, runs the regression.
# Usage: PGHOST=... PGPORT=... PGUSER=postgres ./run_wp03_local.sh <migration.sql>
set -euo pipefail
cd "$(dirname "$0")"
MIG=${1:?migration file}; ROLLBACK=../../rollback-evidence/db-stability-20261220/wp03_blockers_staged_rollback.sql
DB=${FX_DB:-wp03_fx}; export PGDATABASE=postgres
dropdb --if-exists "$DB"; createdb "$DB"; export PGDATABASE=$DB
psql -q -v ON_ERROR_STOP=1 -f wp03_fixture_base.sql
# rollback script starts with SET LOCAL (needs a transaction); run both copies inside one
sed 's/FUNCTION public\.refresh_/FUNCTION orig.refresh_/' "$ROLLBACK" | psql -q -1 -v ON_ERROR_STOP=1
psql -q -1 -v ON_ERROR_STOP=1 -f "$ROLLBACK"
psql -q -v ON_ERROR_STOP=1 -c "REVOKE EXECUTE ON FUNCTION public.refresh_blocker_snapshots_current_month(), public.refresh_execution_gate_snapshots_current_month(date) FROM PUBLIC; GRANT EXECUTE ON FUNCTION public.refresh_blocker_snapshots_current_month(), public.refresh_execution_gate_snapshots_current_month(date) TO authenticated, service_role;"
psql -Atc "select 'preimage '||proname||' '||md5(pg_get_functiondef(oid)) from pg_proc where pronamespace='public'::regnamespace and proname like 'refresh_%snapshots_current_month'"
psql -q -1 -v ON_ERROR_STOP=1 -f "$MIG"
echo "migration applied: $MIG"
psql -v ON_ERROR_STOP=1 -f wp03_regression.sql 2>&1 | grep -v '^$'
