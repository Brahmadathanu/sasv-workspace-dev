# Inventory Consumption Integrity programme (RM / PM / IND)

| # | Document | Status |
|---|---|---|
| 0 | [PACKAGE_1B_LOCAL_TALLY_AGENT_AUDIT.md](PACKAGE_1B_LOCAL_TALLY_AGENT_AUDIT.md) | Historical evidence (unchanged) |
| 1 | [01_CANONICAL_ARCHITECTURE_DECISION_RECORD.md](01_CANONICAL_ARCHITECTURE_DECISION_RECORD.md) | Decision record |
| 2 | [02_VOUCHER_CENSUS_AND_CLASSIFICATION_MATRIX.md](02_VOUCHER_CENSUS_AND_CLASSIFICATION_MATRIX.md) | Evidence + proposed rules |
| 3 | [03_SOURCE_COVERAGE_AND_GAP_ASSESSMENT.md](03_SOURCE_COVERAGE_AND_GAP_ASSESSMENT.md) | Assessment |
| 4 | [04_LOCAL_AGENT_IMPLEMENTATION_AND_TESTS.md](04_LOCAL_AGENT_IMPLEMENTATION_AND_TESTS.md) | Code in `tools/tally-agent-canonical/` |
| 5 | [05_SERVER_MIGRATION_PACKAGE.md](05_SERVER_MIGRATION_PACKAGE.md) | SQL in `prepared/` (NOT applied) |
| 6 | [06_CURRENT_YEAR_VALIDATION_EVIDENCE.md](06_CURRENT_YEAR_VALIDATION_EVIDENCE.md) | Evidence |
| 7 | [07_HISTORICAL_ETL_SCHEDULING_PACKAGE.md](07_HISTORICAL_ETL_SCHEDULING_PACKAGE.md) | Readiness |
| 8 | [08_DOWNSTREAM_IMPACT_MATRIX.md](08_DOWNSTREAM_IMPACT_MATRIX.md) | Matrix |
| 9 | [09_DEPLOYMENT_AND_ROLLBACK_RUNBOOK.md](09_DEPLOYMENT_AND_ROLLBACK_RUNBOOK.md) | Runbook |
| 10 | [10_CONSOLIDATED_APPROVAL_REQUEST.md](10_CONSOLIDATED_APPROVAL_REQUEST.md) | Approvals |

Nothing in this branch has been deployed: the SQL lives under `docs/…/prepared/` (so `supabase/migrations` sweeps cannot apply it) and the agent code is not installed on the Tally PC.
