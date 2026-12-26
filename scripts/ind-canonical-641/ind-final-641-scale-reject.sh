#!/usr/bin/env bash
# IND final correction (#641): the permanent regression gate.  The migration of the FAILED first correction (kept verbatim in failed-head-3288c769/) is run through the same production-size
# acceptance with the live 8 s API timeout.  It must be rejected BECAUSE OF MEASURED PERFORMANCE FAILURES: the checker (--expect-perf-rejection) refuses a rejection caused by a missing
# measurement or any SQL error, requires measured timeouts of the four calls that failed in production, and requires the deployment probe to abort with ROLLBACK_NOW.
# Usage: PGHOST=127.0.0.1 PGPORT=.. PGUSER=postgres ind-final-641-scale-reject.sh <out-dir>
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; OUT="${1:?out dir}"; rm -rf "$OUT"; mkdir -p "$OUT"
IND_641_SCALE_ONLY=1 IND_641_LOG="$OUT/S1_production.baseline.log" IND_641_PSQL_ARGS="-v scale_baseline=1 -v scale_probe=1 -v scale_only=1 -v only_scn=S1_production" bash "$HERE/ind-canonical-641-coupled-run.sh" >/dev/null || { echo "the baseline run itself failed"; exit 1; }
BASE="$(grep -o 'PROBE_BASELINE|[^ ]*' "$OUT/S1_production.baseline.log" | head -1 | cut -d'|' -f2 | tr -d '\r')"; [ -n "$BASE" ] || { echo "no probe baseline"; exit 1; }
# the failed migration: the run is EXPECTED to stop at the probe (psql exits non-zero); the log is kept either way
IND_641_MIGRATION_FILE="$HERE/failed-head-3288c769/migration.sql" IND_641_SCALE_ONLY=1 IND_641_LOG="$OUT/S1_production.post.log" \
IND_641_PSQL_ARGS="-v scale_post=1 -v scale_only=1 -v only_scn=S1_production -v scale_timeout=8s -v scale_reps=1 -v scale_probe=1 -v probe_baseline=$BASE" bash "$HERE/ind-canonical-641-coupled-run.sh" >/dev/null
"${PYTHON:-$(command -v python3 || command -v python)}" "$HERE/ind-final-641-scale-check.py" "$OUT" "$OUT/scale-report.md" --scenarios=S1_production --expect-perf-rejection
