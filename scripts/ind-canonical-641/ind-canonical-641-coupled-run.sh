#!/usr/bin/env bash
# Coupled migration proof (#641): the REAL evidence-correction candidate (20261222190036) and the REAL canonical IND migration
# (20261223120000, preimage guard intact) are applied in that order on the production-shaped chain fixture, tested, rolled back in
# reverse order (this cutover first, then the candidate) and re-applied.  Disposable local cluster only.
# Usage: PGHOST=127.0.0.1 PGPORT=.. PGUSER=postgres ind-canonical-641-coupled-run.sh
set -euo pipefail
export PGCLIENTENCODING=UTF8
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
HOST="${PGHOST:-/var/run/postgresql}"
case "$HOST" in /*|localhost|127.0.0.1|::1) ;; *) echo "REFUSED: PGHOST '$HOST' is not a local socket/loopback" >&2; exit 2;; esac
DB=ind_canonical_coupled_fixture
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
mkdir -p "$T/scripts" "$T/docs"
cp -r "$ROOT/scripts/periodic-reporting" "$T/scripts/periodic-reporting"; rm -f "$T/scripts/periodic-reporting/postgrest"
cp -r "$ROOT/scripts/ind-canonical-641" "$T/scripts/ind-canonical-641"
cp -r "$ROOT/supabase" "$T/supabase"
cp -r "$ROOT/docs/executive-intelligence-r2" "$T/docs/executive-intelligence-r2"
# the ledger insert and the post-conditions of the atomic deployment script are exercised on the applied state
# the wrapper captures the planner ACL before the migrations; the fixture's pinned ACL stands in for that capture here
{ echo "CREATE TEMP TABLE IF NOT EXISTS _c641_pre_acl AS SELECT '{postgres=X/postgres,authenticated=X/postgres}'::text AS acl;"
  sed -n '/^INSERT INTO supabase_migrations/,/^END \$post\$;/p' "$ROOT/scripts/ind-canonical-641/deploy-atomic-641.sql"; } > "$T/scripts/ind-canonical-641/deploy-tail-641.sql"
test "$(grep -c 'END \$post\$;' "$T/scripts/ind-canonical-641/deploy-tail-641.sql")" = 1
ACC="$T/scripts/periodic-reporting/ei-final-closure-evidence-641-acceptance.sql"
test "$(grep -c '^\\ir ei-final-closure-evidence-641-rollback.sql' "$ACC")" = 1
# the coupled block runs inside the candidate's own acceptance: candidate applied, before its rollback is exercised
sed -i 's#^\\ir ei-final-closure-evidence-641-rollback.sql#\\ir ../ind-canonical-641/ind-canonical-641-coupled.sql\n&#' "$ACC"
# regression aid: replace the migration under test (used to prove the scale acceptance rejects the failed first correction)
[ -z "${IND_641_MIGRATION_FILE:-}" ] || cp "$IND_641_MIGRATION_FILE" "$T/supabase/migrations/20261224100000_ind_final_planning_correction_641.sql"
cd "$T/scripts/periodic-reporting"
# the chain creates its roles unguarded; on a shared cluster (CI) they may already exist from an earlier step
"${PYTHON:-$(command -v python3 || command -v python)}" - <<'PY'
import re
for f in ("fixture.sql","authenticated_acceptance.sql","api.sql"):
    t=open(f,encoding="utf-8",newline="").read()
    t=re.sub(r"^CREATE ROLE (\w+)([^;\n]*);",lambda m:"DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='%s') THEN CREATE ROLE %s%s; END IF; END $$;"%(m.group(1),m.group(1),m.group(2)),t,flags=re.M)
    open(f,"w",encoding="utf-8",newline="").write(t)
PY
psql -X -d postgres -v ON_ERROR_STOP=1 -qc "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB"
export PGDATABASE=$DB
# the timed scale-only runs skip the two timing tests of the EI periodic suite (scale_acceptance.sql, benchmark.sql): they are rolled-back and independent, and a single 8 s assertion of theirs must not decide a measurement run
FILES=(-f fixture.sql -f candidate_v1.sql -f context_acceptance.sql -f authenticated_acceptance.sql -f scale_acceptance.sql -f benchmark.sql -f on_demand_acceptance.sql -f api.sql)
[ -z "${IND_641_SCALE_ONLY:-}" ] || FILES=(-f fixture.sql -f candidate_v1.sql -f context_acceptance.sql -f authenticated_acceptance.sql -f on_demand_acceptance.sql -f api.sql)
psql -X -v ON_ERROR_STOP=1 -q ${IND_641_PSQL_ARGS:-} "${FILES[@]}" > "$T/out" 2>&1 || { [ -z "${IND_641_LOG:-}" ] || cp "$T/out" "$IND_641_LOG"; if [ -n "${IND_641_SCALE_ONLY:-}" ] && grep -q SCALE_ONLY_DONE "$T/out"; then echo "SCALE_RUN_DONE"; exit 0; fi; tail -30 "$T/out"; exit 1; }
[ -z "${IND_641_LOG:-}" ] || cp "$T/out" "$IND_641_LOG"
grep -E 'IND_CANONICAL_641_COUPLED_PASS|IND_FINAL_641_PASS|OK [0-9A-Z][0-9a-z]* |EI_EVIDENCE_641_ROLLBACK_PASS' "$T/out" | sed 's/^[^N]*NOTICE:  //'
for m in IND_CANONICAL_641_COUPLED_PASS IND_FINAL_641_PASS EI_EVIDENCE_641_ROLLBACK_PASS; do grep -q "$m" "$T/out" || { echo "MISSING $m"; exit 1; }; done
echo IND_CANONICAL_641_COUPLED_DONE
