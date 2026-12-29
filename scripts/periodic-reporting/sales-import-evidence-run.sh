#!/usr/bin/env bash
# Local acceptance: apply, verify, roll back to the exact preimage, re-apply. Usage: PGHOST=127.0.0.1 PGPORT=.. PGUSER=postgres sales-import-evidence-run.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
case "${PGHOST:-}" in /*|localhost|127.0.0.1|::1) ;; *) echo "REFUSED: PGHOST is not a local socket/loopback" >&2; exit 2;; esac
DB=periodic_sales_import_fixture; Q=(psql -X -q -v ON_ERROR_STOP=1); MIG=scripts/periodic-reporting/prepared/20261229150000_periodic_sales_import_evidence.sql
cd "$ROOT"
"${Q[@]}" -d postgres -c "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB"
hash() { psql -X -d $DB -Atc "select md5(pg_get_functiondef('periodic_private.sales(date,date)'::regprocedure))"; }
S=scripts/periodic-reporting
"${Q[@]}" -d $DB -f $S/sales-import-evidence-fixture.sql
PRE="$(hash)"
"${Q[@]}" -d $DB -f $MIG; POST="$(hash)"; echo "POST_MD5 $POST"
"${Q[@]}" -d $DB -At -f $S/sales-import-evidence-acceptance.sql | grep PASS
if "${Q[@]}" -d $DB -f $MIG 2>/dev/null; then echo "FAIL: a second apply was not refused" >&2; exit 1; fi
"${Q[@]}" -d $DB -f $S/sales-import-evidence-rollback.sql; test "$(hash)" = "$PRE"
if "${Q[@]}" -d $DB -f $S/sales-import-evidence-rollback.sql 2>/dev/null; then echo "FAIL: a second rollback was not refused" >&2; exit 1; fi
"${Q[@]}" -d $DB -f $MIG; test "$(hash)" = "$POST"
"${Q[@]}" -d postgres -c "DROP DATABASE $DB"
echo SALES_IMPORT_EVIDENCE_ROLLBACK_AND_REAPPLY_PASS
