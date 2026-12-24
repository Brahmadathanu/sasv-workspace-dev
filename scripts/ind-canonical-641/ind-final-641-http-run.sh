#!/usr/bin/env bash
# Signed-HTTP harness of the IND final correction (#641): builds the production-shaped chain fixture, applies the REAL migration (guard intact) COMMITTED, and serves it
# through PostgREST with real JWT verification, then rolls back and re-applies through psql.  Disposable local cluster only.
# Usage: POSTGREST=/path/to/postgrest PGHOST=127.0.0.1 PGPORT=.. PGUSER=postgres ind-final-641-http-run.sh
set -euo pipefail
export PGCLIENTENCODING=UTF8
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
HOST="${PGHOST:-/var/run/postgresql}"
case "$HOST" in /*|localhost|127.0.0.1|::1) ;; *) echo "REFUSED: PGHOST '$HOST' is not a local socket/loopback" >&2; exit 2;; esac
: "${POSTGREST:?POSTGREST must point to the PostgREST binary}"
DB=ind_final_http_fixture
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
mkdir -p "$T/scripts" "$T/docs"
cp -r "$ROOT/scripts/periodic-reporting" "$T/scripts/periodic-reporting"; rm -f "$T/scripts/periodic-reporting/postgrest"
cp -r "$ROOT/scripts/ind-canonical-641" "$T/scripts/ind-canonical-641"
cp -r "$ROOT/supabase" "$T/supabase"
cp -r "$ROOT/docs/executive-intelligence-r2" "$T/docs/executive-intelligence-r2"
# the deployed S5 writer, verbatim from its migration (the planner functions are not touched)
MIG0="$ROOT/supabase/migrations/20261122191542_pec_s5_unified_planning_ind_source_and_pr_reason.sql"
sed -n '/^CREATE OR REPLACE FUNCTION public.proc_pec_s5_generate_pr(/,/^ TO authenticated;/p' "$MIG0" > "$T/scripts/ind-canonical-641/pr-writer-fixture.sql"
test "$(grep -c 'proc_pec_s5_generate_pr' "$T/scripts/ind-canonical-641/pr-writer-fixture.sql")" -ge 3
{ echo "CREATE TEMP TABLE IF NOT EXISTS _c641_pre_acl AS SELECT '{postgres=X/postgres,authenticated=X/postgres}'::text AS acl;"
  sed -n '/^INSERT INTO supabase_migrations/,/^END \$post\$;/p' "$ROOT/scripts/ind-canonical-641/deploy-atomic-641.sql"; } > "$T/scripts/ind-canonical-641/deploy-tail-641.sql"
ACC="$T/scripts/periodic-reporting/ei-final-closure-evidence-641-acceptance.sql"
test "$(grep -c '^\\ir ei-final-closure-evidence-641-rollback.sql' "$ACC")" = 1
sed -i 's#^\\ir ei-final-closure-evidence-641-rollback.sql#\\ir ../ind-canonical-641/ind-canonical-641-coupled.sql\n&#' "$ACC"
cd "$T/scripts/periodic-reporting"
"${PYTHON:-$(command -v python3 || command -v python)}" - <<'PY'
import re
for f in ("fixture.sql","authenticated_acceptance.sql","api.sql"):
    t=open(f,encoding="utf-8",newline="").read()
    t=re.sub(r"^CREATE ROLE (\w+)([^;\n]*);",lambda m:"DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='%s') THEN CREATE ROLE %s%s; END IF; END $$;"%(m.group(1),m.group(1),m.group(2)),t,flags=re.M)
    open(f,"w",encoding="utf-8",newline="").write(t)
PY
psql -X -d postgres -v ON_ERROR_STOP=1 -qc "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB"
export PGDATABASE=$DB
# the chain runs inside one transaction; the prep file COMMITS the migrated state and ends the session (the later chain files are not needed)
psql -X -v ON_ERROR_STOP=1 -v ind_http_prep=1 -q -f fixture.sql -f candidate_v1.sql -f context_acceptance.sql -f authenticated_acceptance.sql -f scale_acceptance.sql -f benchmark.sql -f on_demand_acceptance.sql > "$T/out" 2>&1 || true
grep -q 'IND_HTTP_PREP_DONE' "$T/out" || { echo 'the migrated fixture was not prepared'; tail -30 "$T/out"; exit 1; }
test "$(psql -X -Atc "select count(*) from pg_attribute where attrelid='public.inv_stock_item_alias'::regclass and attname='is_current_stock_alias' and not attisdropped")" = 1 || { echo "the migrated state was not committed"; tail -20 "$T/out"; exit 1; }
case "$HOST" in /*) URIHOST="localhost:${PGPORT:-5432}"; URIQ="?host=$HOST";; *) URIHOST="${HOST}:${PGPORT:-5432}"; URIQ="";; esac
export PGRST_DB_URI="postgresql://fixture_api_ind641f:fixture-only@${URIHOST}/${DB}${URIQ}"
cd "$T/scripts/ind-canonical-641"
"${PYTHON:-$(command -v python3 || command -v python)}" ind-final-641-api.py "$POSTGREST" "$T/supabase/migrations/20261224100000_ind_final_planning_correction_641.sql" "$T/scripts/ind-canonical-641/ind-final-correction-641-rollback.sql"
echo IND_FINAL_641_HTTP_DONE
