#!/usr/bin/env bash
# Disposable-database harness for the EI final closure candidate (#641). Fixture only; refuses non-disposable databases.
# Usage: PGHOST=.. PGPORT=.. PGUSER=.. ei-final-closure-641-run.sh [dbname]
set -euo pipefail
cd "$(dirname "$0")"
DB="${1:-ei_final_closure_fixture}"
MIG=../../supabase/migrations/20261222110046_ei_final_closure_traded_products_641.sql
psql -X -d postgres -v ON_ERROR_STOP=1 -qc "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB"
P="psql -X -d $DB -v ON_ERROR_STOP=1 -q"
$P -f ei-final-closure-641-fixture.sql
sed 's/$/\r/' ei-final-closure-641-fixture-stockchecker.sql | $P -f -
# the fixture has no production pre-image: strip ONLY the marked guard block (a self-check proves exactly one block was removed)
test "$(grep -c 'BEGIN PREIMAGE GUARD' $MIG)" = 1 && test "$(grep -c 'END PREIMAGE GUARD' $MIG)" = 1
CAND="$(mktemp)"
sed '/-- BEGIN PREIMAGE GUARD/,/-- END PREIMAGE GUARD/d' $MIG > "$CAND"
$P -1 -f "$CAND"
rm -f "$CAND"
$P -f ei-final-closure-641-acceptance.sql
# rollback must REFUSE while traded products exist (history is never hidden), change nothing, then succeed after the fixture removes them
if $P -f ei-final-closure-641-rollback.sql 2>/tmp/ei_rb_refusal_$$.log; then echo "rollback unexpectedly succeeded with traded products"; exit 1; fi
grep -q ROLLBACK_REFUSED /tmp/ei_rb_refusal_$$.log && rm -f /tmp/ei_rb_refusal_$$.log
$P -f ei-final-closure-641-rollback-prepare.sql
RB="$(mktemp)"
sed '/-- BEGIN PREIMAGE VERIFY/,/-- END PREIMAGE VERIFY/d' ei-final-closure-641-rollback.sql > "$RB"
$P -f "$RB"
rm -f "$RB"
$P -f ei-final-closure-641-acceptance-postrollback.sql
echo EI_FINAL_CLOSURE_641_HARNESS_DONE
