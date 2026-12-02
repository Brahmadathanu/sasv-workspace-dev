#!/usr/bin/env bash
# Full retention acceptance on an isolated PostgreSQL 17 cluster with synthetic data.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
: "${PGHOST:?}" "${PGUSER:?}"
receipt="${RETENTION_RECEIPT:-/tmp/retention-pg-receipt.txt}"
{
  echo "server_version=$(psql -X -qAt -d postgres -c 'show server_version')"
  "$here/run_pg_tests.sh" 01_seed.sql 02_apply_r1_r2a_r2b.sql 03_r2_adversarial.sql 04_r2_commit_and_concurrency.sh 05_r1_ledger.sql \
    06_r2c_cutover_and_purged_source.sql 07_r3_availability.sql 13_r3b_read_guards_verification.sql 08_r4_purge.sql 09_r4_resume_and_races.sh \
    10_r5_turnover.sql 11_r5_lock_and_isolation.sh 14_install_order.sh 15_r7_server_candidate.sh 12_preflight_scripts_parse.sql
  RETENTION_DB=retention_r3b_live_fixture bash "$here/run_pg_tests.sh" \
    01_seed.sql 02_apply_r1_r2a_r2b.sql 16_r3b_live_reader_guards.sh
  RETENTION_DB=retention_r4_live_fixture bash "$here/run_pg_tests.sh" \
    01_seed.sql 02_apply_r1_r2a_r2b.sql 17_r4_live_topology.sh
} 2>&1 | tee "$receipt"
grep -q '^server_version=17\.' "$receipt"
grep -q '^PASS 16_r3b_live_reader_behavior$' "$receipt"
grep -q '^PASS 16_r3b_live_reader_rollback$' "$receipt"
grep -q '^PASS 16_r3c_exact_projections$' "$receipt"
grep -q '^PASS 17_r4_live_topology$' "$receipt"
test "$(grep -c '^RETENTION_PG_TESTS_DONE$' "$receipt")" -eq 3
if grep -E '^(FAIL|psql:.*ERROR)' "$receipt"; then exit 1; fi
echo "RETENTION_PG_ALL_PASS count=$(grep -c '^PASS ' "$receipt")"
