#!/usr/bin/env bash
# IND final correction (#641): production-scale timed acceptance.  Each population (S1 production, S2 5x, S3 3x legacy / 20x consumption) is measured in its OWN freshly built database
# (rolled-back populations leave dead tuples that would bias the next measurement), baseline (pre-correction) and corrected, then ind-final-641-scale-check.py asserts the thresholds.
# On S1 the deployment probe (ind-final-641-prod-probe.sql) runs in baseline mode before the migration and in post mode after it, with the baseline of the same fixture (automatic thresholds).
# Usage: PGHOST=127.0.0.1 PGPORT=.. PGUSER=postgres [SCALE_BASELINE=1] ind-final-641-scale-run.sh <out-dir>
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; OUT="${1:?out dir}"; mkdir -p "$OUT"
PROBE_BASE=""
for scn in S1_production S2_growth_5x S3_growth_20x; do
  PROBE_ARGS=""; [ "$scn" != S1_production ] || PROBE_ARGS="-v scale_probe=1"
  if [ "${SCALE_BASELINE:-1}" = 1 ]; then
    IND_641_SCALE_ONLY=1 IND_641_LOG="$OUT/$scn.baseline.log" IND_641_PSQL_ARGS="-v scale_baseline=1 -v scale_only=1 -v only_scn=$scn $PROBE_ARGS" bash "$HERE/ind-canonical-641-coupled-run.sh" >/dev/null
    [ "$scn" != S1_production ] || PROBE_BASE="$(grep -o 'PROBE_BASELINE|[^ ]*' "$OUT/$scn.baseline.log" | head -1 | cut -d'|' -f2 | tr -d '\r')"
  fi
  [ "$scn" != S1_production ] || { [ -n "$PROBE_BASE" ] && PROBE_ARGS="-v scale_probe=1 -v probe_baseline=$PROBE_BASE" || PROBE_ARGS=""; }
  IND_641_SCALE_ONLY=1 IND_641_LOG="$OUT/$scn.post.log" IND_641_PSQL_ARGS="-v scale_post=1 -v scale_only=1 -v only_scn=$scn $PROBE_ARGS" bash "$HERE/ind-canonical-641-coupled-run.sh" >/dev/null
done
"${PYTHON:-$(command -v python3 || command -v python)}" "$HERE/ind-final-641-scale-check.py" "$OUT" "$OUT/scale-report.md"
