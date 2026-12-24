#!/usr/bin/env bash
# IND final correction (#641): self-test of the probe's FAIL-CLOSED behaviour on an empty database (no data, no objects needed: every case must stop before or at the first call).
# Usage: PGHOST=127.0.0.1 PGPORT=.. PGUSER=postgres ind-final-641-probe-selftest.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; fail=0
FULL='ind_history_months_v1=1.0:5;v_item_consumption_ind_monthly=1.0:5;v_item_consumption_monthly_by_item=1.0:5;v_stock_current_by_item=1.0:5;ind_requirement_core_v1=1.0:5;ind_priority_v1=1.0:1;exception_diagnostics_v1=1.0:1;proc_pec_s5_review_plan=1.0:1'
run() { PROBE_FIXTURE=1 bash "$HERE/ind-final-641-probe-run.sh" "$@" 2>&1; }
expect() { local name="$1" want="$2"; shift 2; local o; o="$(run "$@")"; if printf '%s\n' "$o" | grep -q "PROBE_VERDICT=ROLLBACK_NOW" && printf '%s\n' "$o" | grep -q -- "$want"; then echo "ok   $name"; else echo "FAIL $name"; printf '%s\n' "$o" | tail -n 6; fail=1; fi; }
expect "post without a baseline"            "baseline token has 0 entries"            post "" ""
expect "post with a missing entry"          "baseline token has 7 entries"            post "" "${FULL%;*}"
expect "post with a duplicated entry"       "missing, duplicated or malformed for"    post "" "ind_history_months_v1=1.0:5;ind_history_months_v1=1.0:5;v_item_consumption_monthly_by_item=1.0:5;v_stock_current_by_item=1.0:5;ind_requirement_core_v1=1.0:5;ind_priority_v1=1.0:1;exception_diagnostics_v1=1.0:1;proc_pec_s5_review_plan=1.0:1"
expect "post with a malformed entry"        "missing, duplicated or malformed for"    post "" "${FULL/ind_priority_v1=1.0:1/ind_priority_v1=oops}"
expect "post with an empty-result baseline" "missing, duplicated or malformed for"    post "" "${FULL/ind_priority_v1=1.0:1/ind_priority_v1=1.0:0}"
expect "a missing probe identity"          "psql exit"                               baseline ""
PGPORT=1 expect "an unreachable server"      "psql exit 2"                             baseline ""
# a complete token passes the validation stage (the first call then fails on the empty database, which is also ROLLBACK_NOW but NOT for a baseline reason)
o="$(run post "" "$FULL")"; if printf '%s\n' "$o" | grep -q "ROLLBACK_NOW" && ! printf '%s\n' "$o" | grep -q "baseline token\|baseline entry"; then echo "ok   a complete token passes validation"; else echo "FAIL complete token"; printf '%s\n' "$o" | tail -n 5; fail=1; fi
[ $fail = 0 ] && echo IND_FINAL_641_PROBE_SELFTEST_PASS || { echo PROBE_SELFTEST_FAIL; exit 1; }
