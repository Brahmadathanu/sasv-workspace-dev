#!/usr/bin/env bash
# IND final correction (#641): production-scale timed acceptance.  Each population (S1 production, S2 5x, S3 20x) is measured in its OWN freshly built database
# (rolled-back populations leave dead tuples that would bias the next measurement), baseline (pre-correction) and corrected, then ind-final-641-scale-check.py asserts the thresholds.
# Usage: PGHOST=127.0.0.1 PGPORT=.. PGUSER=postgres [SCALE_BASELINE=1] ind-final-641-scale-run.sh <out-dir>
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; OUT="${1:?out dir}"; mkdir -p "$OUT"
for scn in S1_production S2_growth_5x S3_growth_20x; do
  if [ "${SCALE_BASELINE:-1}" = 1 ]; then
    IND_641_SCALE_ONLY=1 IND_641_LOG="$OUT/$scn.baseline.log" IND_641_PSQL_ARGS="-v scale_baseline=1 -v scale_only=1 -v only_scn=$scn" bash "$HERE/ind-canonical-641-coupled-run.sh" >/dev/null
  fi
  IND_641_SCALE_ONLY=1 IND_641_LOG="$OUT/$scn.post.log" IND_641_PSQL_ARGS="-v scale_post=1 -v scale_only=1 -v only_scn=$scn" bash "$HERE/ind-canonical-641-coupled-run.sh" >/dev/null
done
"${PYTHON:-$(command -v python3 || command -v python)}" "$HERE/ind-final-641-scale-check.py" "$OUT" "$OUT/scale-report.md"
