#!/usr/bin/env bash
# Isolated PG17 fixture for the integrity exception rules migration. No production access.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MIG="$ROOT/supabase/migrations/20261208111917_inv_integrity_alert_rules.sql"
FIX="$ROOT/docs/inventory-consumption-integrity/prepared/INV_INTEGRITY_ALERTS_PG17_FIXTURE.sql"
T="$(mktemp -d)"; trap 'pg_ctl -D "$T/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$T"' EXIT
initdb -D "$T/data" -U postgres -A trust >/dev/null
pg_ctl -D "$T/data" -o "-p 54330 -c listen_addresses=127.0.0.1" -l "$T/log" -w start >/dev/null
psql -h 127.0.0.1 -p 54330 -U postgres -q -X -v migration="$(cygpath -m "$MIG" 2>/dev/null || echo "$MIG")" -f "$FIX" postgres | tee "$T/out.txt"
grep -q ALERTS_FIXTURE_PASS "$T/out.txt"
