#!/usr/bin/env bash
set -euo pipefail
test_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
migration_dir="$test_dir/../../migrations"
run_fixture() {
  local fixture=$1 migration=$2 database="sasv_mrp_${1}"
  # This suite creates databases and sample objects on an isolated CI server.
  createdb "$database"
  psql -X -v ON_ERROR_STOP=1 -d "$database" -f "$test_dir/${fixture}_fixture.sql"
  psql -X -v ON_ERROR_STOP=1 --single-transaction -d "$database" -f "$migration_dir/$migration"
  psql -X -v ON_ERROR_STOP=1 -d "$database" -f "$test_dir/${fixture}_checks.sql"
}
run_fixture stage1 20261205124553_mrp_production_eligibility_and_supply_refresh.sql
run_fixture stage2 20261205124802_mrp_packaging_from_eligible_filling.sql
run_fixture stage3 20261205125328_mrp_deduplicate_monthly_moq_stock_sequence.sql
run_fixture stage4 20261205125545_mrp_separate_seasonal_timing_from_rm_consumption.sql
run_fixture closure_marketing 20261205131658_mrp_authoritative_regional_marketing_targets.sql
run_fixture closure_season 20261205131746_mrp_seasonal_purchase_windows_and_legacy_reports.sql
run_fixture closure_outputs 20261205132011_mrp_distinguish_filling_and_procurement_planning_stages.sql
run_fixture closure_carry 20261205132525_mrp_carry_only_effective_bulk_after_overrides.sql
