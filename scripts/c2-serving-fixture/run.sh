#!/usr/bin/env bash
# Runs the C2 serving-layer fixture tests on a disposable PostgreSQL cluster. Usage: run.sh <repo_root>
set -euo pipefail
ROOT="$1"; D="$(mktemp -d)"; chmod 755 "$D"; BIN="${SASV_PGBIN:-/usr/lib/postgresql/16/bin}"; PORT=54399
if [ "$(id -u)" = 0 ]; then chown -R postgres "$D"; RUN="su postgres -c"; else RUN="bash -c"; fi
cp "$ROOT"/scripts/c2-serving-fixture/*.sql "$ROOT"/supabase/migrations/20261211210000_inv_c2_preview_access.sql "$ROOT"/supabase/migrations/20261211220000_inv_c2_serving_layer.sql "$ROOT"/supabase/migrations/20261211230000_inv_operational_stock.sql "$ROOT"/docs/inventory-consumption-integrity/prepared/OPERATIONAL_STOCK_ROLLBACK.sql "$D"/; chmod 644 "$D"/*.sql
$RUN "$BIN/initdb -D $D/data -A trust >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D' -l $D/log -w start >/dev/null"
trap "$RUN '$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null' || true; rm -rf $D" EXIT
P="$BIN/psql -h $D -p $PORT -X -q -d postgres"
$RUN "$P -c 'select 1' >/dev/null"
$RUN "$P -v ON_ERROR_STOP=1 -f $D/fixture.sql >/dev/null"
$RUN "$P -v ON_ERROR_STOP=1 -f $D/20261211210000_inv_c2_preview_access.sql >/dev/null"
$RUN "$P -v ON_ERROR_STOP=1 -f $D/20261211220000_inv_c2_serving_layer.sql >/dev/null"
$RUN "$P -v ON_ERROR_STOP=1 -f $D/tests.sql" 2>&1 | grep -E "NOTICE|ERROR|FAIL" | sed "s/^psql:[^ ]* //"
# single-flight: second caller while the lock is held must be skipped, and the first must still finish
$RUN "$P -f $D/holdlock.sql >/dev/null 2>&1 &"; sleep 2
OUT=$($RUN "$P -t -A -f $D/singleflight.sql"); echo "single-flight concurrent call -> $OUT"; [ "$OUT" = "SKIPPED_LOCKED" ] && echo "NOTICE:  PASS: single-flight refresh protection"
sleep 5; OUT2=$($RUN "$P -t -A -f $D/singleflight.sql"); [ "$OUT2" = "REFRESHED" ] && echo "NOTICE:  PASS: refresh available again after lock released"

$RUN "$P -v ON_ERROR_STOP=1 -f $D/operational-setup.sql"
$RUN "$P -v ON_ERROR_STOP=1 -f $D/20261211230000_inv_operational_stock.sql"
$RUN "$P -v ON_ERROR_STOP=1 -f $D/operational-tests.sql"
$RUN "$P -v ON_ERROR_STOP=1 -f $D/operational-race-setup.sql"
$RUN "$P -v ON_ERROR_STOP=1 -t -A -f $D/operational-race-refresh.sql > $D/race-result" &
race_pid=$!
for _ in $(seq 1 40); do
  RACING=$($RUN "$P -t -A -c \"SELECT count(*) FROM pg_stat_activity WHERE application_name='inventory_fixture_slow_stage' AND wait_event='PgSleep'\"")
  [ "$RACING" = "1" ] && break
  sleep 0.05
done
[ "$RACING" = "1" ]
$RUN "$P -v ON_ERROR_STOP=1 -c \"SET lock_timeout='500ms'; UPDATE public.inv_c2_certified_closing SET closing_qty=51 WHERE inv_stock_item_id=5\""
LOCKED=$($RUN "$P -t -A -f $D/singleflight.sql")
[ "$LOCKED" = "SKIPPED_LOCKED" ]
wait "$race_pid"
[ "$(cat "$D/race-result")" = "RETRY_SOURCE_CHANGED" ]
echo "NOTICE:  PASS: concurrent certification commits during staging, single-flight holds and stale stage is rejected"
$RUN "$P -v ON_ERROR_STOP=1 -f $D/OPERATIONAL_STOCK_ROLLBACK.sql"
OUT3=$($RUN "$P -t -A -c \"SELECT to_regprocedure('public.inv_operational_stock(text,bigint[])') IS NULL, app_private.inv_c2_serving_refresh(true)->>'result'\"")
[ "$OUT3" = "t|REFRESHED" ]
echo "NOTICE:  PASS: operational migration rollback restores prior refresh"
