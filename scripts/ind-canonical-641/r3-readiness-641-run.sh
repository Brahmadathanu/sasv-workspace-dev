#!/usr/bin/env bash
# R3 part 1 (#641) readiness acceptance runner.  Disposable local cluster only.  The acceptance script is self-contained: it asserts the seven production definitions
# in r3-readiness-preimage.sql still match the pinned md5s, applies the migration and the rollback, and prints R3_P1_READINESS_PASS / R3_P1_ROLLBACK_PASS.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
case "${PGHOST:-}" in /*|localhost|127.0.0.1|::1) ;; *) echo "REFUSED: PGHOST is not a local socket/loopback" >&2; exit 2;; esac
DB=r3_readiness_fixture
psql -X -d postgres -v ON_ERROR_STOP=1 -qc "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB"
cd "$HERE"
psql -X -d $DB -v ON_ERROR_STOP=1 -q -f r3-readiness-641-acceptance.sql 2>&1 | grep -v "^SET$" | tail -60
