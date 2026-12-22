#!/usr/bin/env bash
# Disposable-database harness for the EI final closure candidate (#641). Fixture only; refuses non-disposable databases.
# Usage: PGHOST=.. PGPORT=.. PGUSER=.. ei-final-closure-641-run.sh [dbname]
set -euo pipefail
cd "$(dirname "$0")"
DB="${1:-ei_final_closure_fixture}"
SEEDDB="${DB}_seed"
MIG=../../supabase/migrations/20261222110046_ei_final_closure_traded_products_641.sql
test "$(grep -c 'BEGIN PREIMAGE GUARD' $MIG)" = 1 && test "$(grep -c 'END PREIMAGE GUARD' $MIG)" = 1
CAND="$(mktemp)"; RB="$(mktemp)"; trap 'rm -f "$CAND" "$RB"' EXIT
# the fixture has no production pre-image: strip ONLY the marked guard / verify blocks (production runs both unmodified)
sed '/-- BEGIN PREIMAGE GUARD/,/-- END PREIMAGE GUARD/d' $MIG > "$CAND"
sed '/-- BEGIN PREIMAGE VERIFY/,/-- END PREIMAGE VERIFY/d' ei-final-closure-641-rollback.sql > "$RB"
build() { # $1 = database name; fixture + candidate migration (single transaction)
  psql -X -d postgres -v ON_ERROR_STOP=1 -qc "DROP DATABASE IF EXISTS $1" -c "CREATE DATABASE $1"
  psql -X -d "$1" -v ON_ERROR_STOP=1 -q -f ei-final-closure-641-fixture.sql
  sed 's/$/\r/' ei-final-closure-641-fixture-stockchecker.sql | psql -X -d "$1" -v ON_ERROR_STOP=1 -q -f -
  psql -X -d "$1" -v ON_ERROR_STOP=1 -q -1 -f "$CAND"
}
P="psql -X -d $DB -v ON_ERROR_STOP=1 -q"
build "$DB"
$P -f ei-final-closure-641-acceptance.sql
# rollback must REFUSE while traded products exist (history is never hidden) and change nothing; then succeed once they are removed
if $P -f ei-final-closure-641-rollback.sql 2>/dev/null; then echo "rollback unexpectedly succeeded with traded products"; exit 1; fi
$P -c "SELECT 1 FROM information_schema.columns WHERE table_name='products' AND column_name='is_traded_product'" -At | grep -q 1
$P -f ei-final-closure-641-rollback-prepare.sql
$P -f "$RB"
$P -f ei-final-closure-641-acceptance-postrollback.sql
# governed seed: dry-run, commit, idempotent re-run on the 22 Dec production stock rows
build "$SEEDDB"
S="psql -X -d $SEEDDB -v ON_ERROR_STOP=1 -q"
$S -f ei-final-closure-641-seed-fixture-data.sql
$S -f ei-final-closure-641-seed-acceptance.sql
# seed refuses a contradictory pre-existing identity and leaves nothing behind
build "${SEEDDB}_conflict"
C="psql -X -d ${SEEDDB}_conflict -v ON_ERROR_STOP=1 -q"
$C -f ei-final-closure-641-seed-fixture-data.sql
$C -c "INSERT INTO public.products(item,sub_group_id,status) VALUES ('Honey',1,'Active')"
if $C -v actor=00000000-0000-0000-0000-0000000000f1 -v approval_ref=X -v sub_group_id=65 -v stock_date=2026-12-22 -v commit=1 -f ei-final-closure-641-seed.sql 2>/dev/null; then echo "seed accepted a conflicting identity"; exit 1; fi
test "$($C -Atc "select count(*) from products where is_traded_product union all select count(*) from sku_aliases" | paste -sd,)" = "0,1"
echo EI_FINAL_CLOSURE_641_HARNESS_DONE
