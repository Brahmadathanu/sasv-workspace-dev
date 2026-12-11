#!/usr/bin/env bash
# Runs the C2 serving-layer fixture tests on a disposable PostgreSQL cluster. Usage: run.sh <repo_root>
set -euo pipefail
ROOT="$1"; D="$(mktemp -d)"; chmod 755 "$D"; BIN=/usr/lib/postgresql/16/bin; PORT=54399
if [ "$(id -u)" = 0 ]; then chown -R postgres "$D"; RUN="su postgres -c"; else RUN="bash -c"; fi
cp "$ROOT"/scripts/c2-serving-fixture/*.sql "$ROOT"/supabase/migrations/20261211210000_inv_c2_preview_access.sql "$ROOT"/supabase/migrations/20261211220000_inv_c2_serving_layer.sql "$D"/; chmod 644 "$D"/*.sql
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
