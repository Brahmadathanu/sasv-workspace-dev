#!/usr/bin/env bash
# Disposable-database harness for the #641 Stock Checker / Fill Planner origin-split correction. Fixture only; refuses non-disposable databases.
# Usage: PGHOST=.. PGPORT=.. PGUSER=.. ei-final-closure-641-origin-run.sh [dbname]     (POSTGREST=/path/to/postgrest enables the signed-HTTP step)
set -euo pipefail
cd "$(dirname "$0")"
HOST="${PGHOST:-/var/run/postgresql}"
case "$HOST" in /*|localhost|127.0.0.1|::1) ;; *) echo "REFUSED: PGHOST '$HOST' is not a local socket/loopback" >&2; exit 2;; esac
case "$HOST" in *supabase*|*pooler*|*amazonaws*) echo "REFUSED: remote-looking host" >&2; exit 2;; esac
DB="${1:-ei_final_closure_fixture_origin}"
case "$DB" in ei_final_closure_fixture*) ;; *) echo "REFUSED: database name must start with ei_final_closure_fixture (got $DB)" >&2; exit 2;; esac
if [ "$(psql -X -d postgres -Atc "select count(*) from pg_database where datname='$DB'")" = 1 ]; then
  test "$(psql -X -d "$DB" -Atc "select coalesce(to_regclass('public.fixture_marker')::text,'')")" = "fixture_marker" || { echo "REFUSED: existing database $DB has no fixture marker" >&2; exit 2; }
fi
MIG1=../../supabase/migrations/20261222110046_ei_final_closure_traded_products_641.sql
MIG2=../../supabase/migrations/20261222153000_ei_final_closure_stock_origin_split_641.sql
test "$(grep -c 'BEGIN PREIMAGE GUARD' $MIG2)" = 1 && test "$(grep -c 'END PREIMAGE GUARD' $MIG2)" = 1
C1="$(mktemp)"; C2="$(mktemp)"; RB="$(mktemp)"; trap 'rm -f "$C1" "$C2" "$RB"' EXIT
# fixtures have no production pre-image: strip ONLY the marked guard / verify blocks (production runs both unmodified)
sed '/-- BEGIN PREIMAGE GUARD/,/-- END PREIMAGE GUARD/d' $MIG1 > "$C1"
sed '/-- BEGIN PREIMAGE GUARD/,/-- END PREIMAGE GUARD/d' $MIG2 > "$C2"
sed '/-- BEGIN PREIMAGE VERIFY/,/-- END PREIMAGE VERIFY/d' ei-final-closure-641-origin-split-rollback.sql > "$RB"
P="psql -X -d $DB -v ON_ERROR_STOP=1 -q"
psql -X -d postgres -v ON_ERROR_STOP=1 -qc "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB"
$P -f ei-final-closure-641-fixture.sql
sed 's/$/\r/' ei-final-closure-641-fixture-stockchecker.sql | $P -f -
$P -1 -f "$C1"                                   # migration 1 (already deployed) applied first
$P -f ei-final-closure-641-origin-fixture.sql
$P -f ei-final-closure-641-origin-fg-fixture.sql
$P -f ei-final-closure-641-origin-data.sql
SIG="select string_agg(o||'='||h, ',' order by o) from (select c.relname o, md5(pg_get_viewdef(c.oid))||coalesce(c.reloptions::text,'') h from pg_class c where c.relnamespace='public'::regnamespace and c.relname in ('v_stock_checker','v_fill_inputs','v_fill_inputs_monthly','v_mis_fg_inventory_position','v_mis_finished_goods_tab_summary') union all select p.oid::regprocedure::text, md5(pg_get_functiondef(p.oid)) from pg_proc p where p.oid in ('app_private.fill_result(bigint,numeric,jsonb,jsonb)'::regprocedure,'app_private.ei_fg_scope(text,text,text)'::regprocedure,'app_private.ei_fg_stock_evidence()'::regprocedure,'public.get_mis_finished_goods_scope_analytics(text,text,text)'::regprocedure)) z"
PRE="$($P -Atc "$SIG")"
$P -f ei-final-closure-641-origin-acceptance-pre.sql
echo EI_FINAL_CLOSURE_641_ORIGIN_DEFECT_REPRODUCED
$P -1 -f "$C2"                                    # the candidate
test "$($P -Atc "$SIG")" != "$PRE"
$P -f ei-final-closure-641-origin-acceptance.sql
# rollback restores the exact pre-image; re-applying after rollback works and passes again
$P -f "$RB"
test "$($P -Atc "$SIG")" = "$PRE" || { echo "objects differ from the pre-image after rollback"; exit 1; }
echo EI_FINAL_CLOSURE_641_ORIGIN_PREIMAGE_RESTORED
$P -c "UPDATE public.product_skus SET is_active=false WHERE id=2000" -c "DELETE FROM public.sku_forecast_monthly_base WHERE sku_id=2000"
$P -1 -f "$C2"
$P -c "DROP TABLE public.origin_baseline"
$P -f ei-final-closure-641-origin-acceptance-pre.sql >/dev/null 2>&1 && { echo "pre-correction expectations unexpectedly hold after the candidate"; exit 1; } || true
echo EI_FINAL_CLOSURE_641_ORIGIN_REAPPLY_OK
# signed HTTP (PostgREST) against the corrected fixture
if [ -n "${POSTGREST:-}" ]; then
  $P -f ei-final-closure-641-api-setup.sql -c "GRANT service_role TO fixture_api_641"
  case "$HOST" in /*) URIHOST="localhost:${PGPORT:-5432}"; URIQ="?host=$HOST";; *) URIHOST="${HOST}:${PGPORT:-5432}"; URIQ="";; esac
  PGRST_DB_URI="postgresql://fixture_api_641:fixture-only@${URIHOST}/${DB}${URIQ}" python3 ei-final-closure-641-origin-api.py "$POSTGREST"
else
  echo "NOTE: POSTGREST not set; signed-HTTP step skipped"
fi
echo EI_FINAL_CLOSURE_641_ORIGIN_HARNESS_DONE
