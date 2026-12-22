#!/usr/bin/env bash
# Disposable-database harness for the EI final closure candidate (#641). Fixture only; refuses non-disposable databases.
# Usage: PGHOST=.. PGPORT=.. PGUSER=.. ei-final-closure-641-run.sh [dbname]
set -euo pipefail
cd "$(dirname "$0")"
# ---- disposable-database safety (fail closed BEFORE any DROP/CREATE) --------------------------------------------------------------------
HOST="${PGHOST:-/var/run/postgresql}"
case "$HOST" in /*|localhost|127.0.0.1|::1) ;; *) echo "REFUSED: PGHOST '$HOST' is not a local socket/loopback; this harness only runs on disposable local clusters" >&2; exit 2;; esac
case "$HOST" in *supabase*|*pooler*|*amazonaws*) echo "REFUSED: remote-looking host" >&2; exit 2;; esac
DB="${1:-ei_final_closure_fixture}"
case "$DB" in ei_final_closure_fixture*) ;; *) echo "REFUSED: database name must start with ei_final_closure_fixture (got $DB)" >&2; exit 2;; esac
safe_drop_ok() { # existing database may only be replaced if it carries the fixture marker
  if [ "$(psql -X -d postgres -Atc "select count(*) from pg_database where datname='$1'")" = 1 ]; then
    test "$(psql -X -d "$1" -Atc "select coalesce(to_regclass('public.fixture_marker')::text,'')")" = "fixture_marker" || { echo "REFUSED: existing database $1 has no fixture marker; not dropping it" >&2; exit 2; }
  fi
}
SEEDDB="${DB}_seed"
MIG=../../supabase/migrations/20261222110046_ei_final_closure_traded_products_641.sql
test "$(grep -c 'BEGIN PREIMAGE GUARD' $MIG)" = 1 && test "$(grep -c 'END PREIMAGE GUARD' $MIG)" = 1
CAND="$(mktemp)"; RB="$(mktemp)"; PRESIG="$(mktemp)"; trap 'rm -f "$CAND" "$RB" "$PRESIG" "$PRESIG".*' EXIT
# the fixture has no production pre-image: strip ONLY the marked guard / verify blocks (production runs both unmodified)
sed '/-- BEGIN PREIMAGE GUARD/,/-- END PREIMAGE GUARD/d' $MIG > "$CAND"
sed '/-- BEGIN PREIMAGE VERIFY/,/-- END PREIMAGE VERIFY/d' ei-final-closure-641-rollback.sql > "$RB"
build() { # $1 = database name; fixture + candidate migration (single transaction)
  safe_drop_ok "$1"
  psql -X -d postgres -v ON_ERROR_STOP=1 -qc "DROP DATABASE IF EXISTS $1" -c "CREATE DATABASE $1"
  psql -X -d "$1" -v ON_ERROR_STOP=1 -q -f ei-final-closure-641-fixture.sql
  sed 's/$/\r/' ei-final-closure-641-fixture-stockchecker.sql | psql -X -d "$1" -v ON_ERROR_STOP=1 -q -f -
  VIEWSIG="select string_agg(c.relname||'='||md5(pg_get_viewdef(c.oid)),',' order by c.relname) from pg_class c where c.relnamespace='public'::regnamespace and c.relname in ('v_stock_checker','v_stock_to_ids','v_unmapped_stock_today','v_product_bulk_consolidated_effective')"
  psql -X -d "$1" -Atc "$VIEWSIG" > "$PRESIG.$1"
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
test "$($P -Atc "$VIEWSIG")" = "$(cat "$PRESIG.$DB")" || { echo "views differ from the pre-image after rollback"; exit 1; }
echo EI_FINAL_CLOSURE_641_VIEW_PREIMAGE_RESTORED
$P -f ei-final-closure-641-acceptance-postrollback.sql
# governed seed: dry-run, commit, idempotent re-run on the 22 Dec production stock rows
build "$SEEDDB"
S="psql -X -d $SEEDDB -v ON_ERROR_STOP=1 -q"
$S -f ei-final-closure-641-seed-fixture-data.sql
$S -f ei-final-closure-641-seed-fixture-sales.sql
$S -f ei-final-closure-641-seed-acceptance.sql
# --- seed failure matrix: each refusal must be for the EXPECTED reason, change nothing, and leave the sales month state ready ---------------------------------
SGMAP='{"Charma Mahima":65,"Charma Sudhi":65,"Kripa Virgin Coconut Oil":65,"Nallamangalam Blue":65,"Agarbathi \u2013 Jasmin":65,"Agarbathi \u2013 Raat Rani":65,"Agarbathi \u2013 Sandal":65,"Honey":65}'
ACTOR=00000000-0000-0000-0000-0000000000f1
seed_fail() { # $1=db $2=expected message fragment ; remaining args are extra psql -v options
  local db="$1" want="$2"; shift 2
  local out; out="$(psql -X -d "$db" -v ON_ERROR_STOP=1 -q -v actor=$ACTOR -v approval_ref=X -v "sg_map=$SGMAP" -v stock_date=2026-12-22 -v commit=1 "$@" -f ei-final-closure-641-seed.sql 2>&1)" && { echo "seed unexpectedly succeeded on $db"; exit 1; }
  echo "$out" | grep -q "$want" || { echo "seed failed for the wrong reason on $db (wanted: $want)"; echo "$out"; exit 1; }
  test "$(psql -X -d "$db" -Atc "select (select count(*) from products where is_traded_product)||','||(select count(*) from sku_aliases)||','||(select ready from app_private.ei_sales_month_state)||','||(select count(*) from app_private.ei_sales_refresh_log)")" = "0,1,true,0" || { echo "failed seed left state behind on $db"; exit 1; }
}
for CASE in conflict ambiguous noperm notready nomap; do build "${SEEDDB}_$CASE"; psql -X -d "${SEEDDB}_$CASE" -v ON_ERROR_STOP=1 -q -f ei-final-closure-641-seed-fixture-data.sql -f ei-final-closure-641-seed-fixture-sales.sql; done
psql -X -d "${SEEDDB}_conflict" -qc "INSERT INTO public.products(item,sub_group_id,status) VALUES ('Honey',1,'Active')"
seed_fail "${SEEDDB}_conflict" "SEED_CONFLICT"
psql -X -d "${SEEDDB}_ambiguous" -qc "INSERT INTO public.products(item,sub_group_id,status) VALUES ('Honey',1,'Active'),('HONEY',1,'Active')"
seed_fail "${SEEDDB}_ambiguous" "SEED_AMBIGUOUS"
psql -X -d "${SEEDDB}_noperm" -qc "DELETE FROM public.fixture_permissions WHERE module='module:tally-inv-mapping'"
seed_fail "${SEEDDB}_noperm" "lacks edit permission"
psql -X -d "${SEEDDB}_notready" -qc "UPDATE app_private.ei_sales_month_state SET ready=false"
out="$(psql -X -d "${SEEDDB}_notready" -v ON_ERROR_STOP=1 -q -v actor=$ACTOR -v approval_ref=X -v "sg_map=$SGMAP" -v stock_date=2026-12-22 -v commit=1 -f ei-final-closure-641-seed.sql 2>&1)" && { echo "seed ran while the sales month state was not ready"; exit 1; }
echo "$out" | grep -q "not ready" || { echo "$out"; exit 1; }
seed_fail "${SEEDDB}_nomap" "has no sub_group id" -v 'sg_map={"Honey":65}'
# a second concurrent alias writer for the same canonical identity is refused by the unique invariant (two real sessions)
psql -X -d "${SEEDDB}_nomap" -v ON_ERROR_STOP=1 -q -c "INSERT INTO public.products(id,item,sub_group_id,status) VALUES (950,'Race Product',1,'Active') ON CONFLICT DO NOTHING" -c "INSERT INTO public.product_skus(id,product_id,pack_size,uom) VALUES (9500,950,10,'g') ON CONFLICT DO NOTHING"
( psql -X -d "${SEEDDB}_nomap" -q -c "BEGIN" -c "INSERT INTO public.sku_aliases(alias_text,sku_id) VALUES ('RACE ALIAS 10 GM',9500)" -c "SELECT pg_sleep(2)" -c "COMMIT" >/dev/null 2>&1 ) &
sleep 0.7
if psql -X -d "${SEEDDB}_nomap" -q -v ON_ERROR_STOP=1 -c "INSERT INTO public.sku_aliases(alias_text,sku_id) VALUES (E'race   alias  10 gm',9500)" 2>/dev/null; then echo "concurrent duplicate identity accepted"; exit 1; fi
wait
test "$(psql -X -d "${SEEDDB}_nomap" -Atc "select count(*) from sku_aliases where normalize_key(alias_text)='race alias 10 gm'")" = 1
echo EI_FINAL_CLOSURE_641_SEED_FAILURE_MATRIX_PASS
# unbounded baseline for comparison (what the seed would cost WITHOUT the bounded publication): one full refresh per statement
psql -X -d "${SEEDDB}_nomap" -q -c "TRUNCATE app_private.ei_sales_refresh_log" -c "DO \$\$ BEGIN FOR g IN 1..14 LOOP INSERT INTO public.sku_aliases(alias_text,sku_id) VALUES ('BASELINE '||g, 9500); END LOOP; FOR g IN 1..10 LOOP INSERT INTO public.product_skus(product_id,pack_size,uom) VALUES (950,100+g,'g'); END LOOP; END \$\$" >/dev/null
echo "EI_FINAL_CLOSURE_641_UNBOUNDED_BASELINE_REFRESHES=$(psql -X -d "${SEEDDB}_nomap" -Atc "select count(*) from app_private.ei_sales_refresh_log")_FOR_14_ALIAS_AND_10_SKU_STATEMENTS_WITHOUT_BOUNDED_PUBLICATION"
# signed HTTP against the seeded candidate (set POSTGREST=/path/to/postgrest; CI always sets it)
if [ -n "${POSTGREST:-}" ]; then
  psql -X -d "$SEEDDB" -v ON_ERROR_STOP=1 -q -f ei-final-closure-641-api-setup.sql
  case "$HOST" in /*) URIHOST="localhost:${PGPORT:-5432}"; URIQ="?host=$HOST";; *) URIHOST="${HOST}:${PGPORT:-5432}"; URIQ="";; esac
  PGRST_DB_URI="postgresql://fixture_api_641:fixture-only@${URIHOST}/${SEEDDB}${URIQ}" python3 ei-final-closure-641-api.py "$POSTGREST"
else
  echo "NOTE: POSTGREST not set; signed-HTTP step skipped"
fi
echo EI_FINAL_CLOSURE_641_HARNESS_DONE
