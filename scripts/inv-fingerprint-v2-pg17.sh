#!/usr/bin/env bash
# Isolated PG17 fixture for the dependency-specific demand-scope fingerprint migration. No production access.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MIG="$ROOT/supabase/migrations/20261208120000_inv_scope_fingerprint_dependency_specific.sql"
FIX="$ROOT/docs/inventory-consumption-integrity/prepared/INV_FINGERPRINT_V2_PG17_FIXTURE.sql"
T="$(mktemp -d)"; trap 'pg_ctl -D "$T/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$T"' EXIT
sed '/@@PHASE2@@/,$d' "$MIG" > "$T/a.sql"; sed -n '/@@PHASE2@@/,$p' "$MIG" > "$T/b.sql"
initdb -D "$T/data" -U postgres -A trust >/dev/null
pg_ctl -D "$T/data" -o "-p 54329 -c listen_addresses=127.0.0.1" -l "$T/log" -w start >/dev/null
psql -h 127.0.0.1 -p 54329 -U postgres -q -X -v phase_a="$(cygpath -m "$T/a.sql" 2>/dev/null || echo "$T/a.sql")" -v phase_b="$(cygpath -m "$T/b.sql" 2>/dev/null || echo "$T/b.sql")" -f "$FIX" postgres | tee "$T/out.txt"
grep -q FINGERPRINT_V2_FIXTURE_PASS "$T/out.txt"
