#!/usr/bin/env bash
# IND final correction (#641): runs the deployment probe and decides.  Usage:
#   ind-final-641-probe-run.sh baseline <probe_uid>
#   ind-final-641-probe-run.sh post <probe_uid> '<PROBE_BASELINE token>'
# Connection through the usual PG* environment (or PGDATABASE/service).  Prints exactly one verdict line:
#   PROBE_VERDICT=PASS     only if psql exited 0 AND the completion line was printed AND every expected PROBE line is OK;
#   PROBE_VERDICT=ROLLBACK_NOW  for everything else - ANY non-zero exit (connection failure 2, script failure 3, ROLLBACK_NOW raised), a missing completion line, a missing or non-OK call.
# The exit code is 0 for PASS and 1 otherwise, so a deployment wrapper can run `... || run_rollback`.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; MODE="${1:?mode}"; UID_="${2:-}"; BASE="${3:-}"
EXTRA=(); [ "${PROBE_FIXTURE:-0}" != 1 ] || EXTRA=(-v probe_fixture=1)
OUT="$(psql -X -v ON_ERROR_STOP=1 -v probe_mode="$MODE" -v probe_uid="$UID_" -v probe_baseline="$BASE" "${EXTRA[@]}" -f "$HERE/ind-final-641-prod-probe.sql" 2>&1)"; RC=$?
printf '%s\n' "$OUT"
EXPECT=8; [ "$MODE" != post ] || EXPECT=10
OKS="$(printf '%s\n' "$OUT" | grep -c "PROBE|$MODE|.*|OK\$")"; ABS="$(printf '%s\n' "$OUT" | grep -c "PROBE|$MODE|.*|ABSENT_EXPECTED\$")"
if [ $RC -ne 0 ]; then echo "PROBE_VERDICT=ROLLBACK_NOW (psql exit $RC)"; exit 1; fi
if ! printf '%s\n' "$OUT" | grep -q "^PROBE_ALL_OK $MODE\$"; then echo "PROBE_VERDICT=ROLLBACK_NOW (completion line missing)"; exit 1; fi
if [ "$OKS" -ne "$EXPECT" ] || { [ "$MODE" = baseline ] && [ "$ABS" -ne 2 ]; } || { [ "$MODE" = post ] && [ "$ABS" -ne 0 ]; }; then echo "PROBE_VERDICT=ROLLBACK_NOW (OK lines $OKS of $EXPECT, absent $ABS)"; exit 1; fi
echo "PROBE_VERDICT=PASS"
