# Inventory Consumption Integrity programme (RM / PM / IND)

**Start here:** [WORKFLOW_TRACKER.md](WORKFLOW_TRACKER.md) — current end-to-end milestones, evidence, approval gates and continuation steps. [REMOTE_OPERABLE_HANDOVER.md](REMOTE_OPERABLE_HANDOVER.md) records deployed agent and pilot receipts.

| # | Document | Status |
|---|---|---|
| 0 | [PACKAGE_1B_LOCAL_TALLY_AGENT_AUDIT.md](PACKAGE_1B_LOCAL_TALLY_AGENT_AUDIT.md) | Historical evidence (unchanged) |
| 1 | [01_CANONICAL_ARCHITECTURE_DECISION_RECORD.md](01_CANONICAL_ARCHITECTURE_DECISION_RECORD.md) | Decision record |
| 2 | [02_VOUCHER_CENSUS_AND_CLASSIFICATION_MATRIX.md](02_VOUCHER_CENSUS_AND_CLASSIFICATION_MATRIX.md) | Evidence + proposed rules |
| 3 | [03_SOURCE_COVERAGE_AND_GAP_ASSESSMENT.md](03_SOURCE_COVERAGE_AND_GAP_ASSESSMENT.md) | Assessment |
| 4 | [04_LOCAL_AGENT_IMPLEMENTATION_AND_TESTS.md](04_LOCAL_AGENT_IMPLEMENTATION_AND_TESTS.md) | Code in `tools/tally-agent-canonical/` |
| 5 | [05_SERVER_MIGRATION_PACKAGE.md](05_SERVER_MIGRATION_PACKAGE.md) | Preparation evidence; deployed v2 migrations registered in `supabase/migrations/` |
| 6 | [06_CURRENT_YEAR_VALIDATION_EVIDENCE.md](06_CURRENT_YEAR_VALIDATION_EVIDENCE.md) | Evidence |
| 7 | [07_HISTORICAL_ETL_SCHEDULING_PACKAGE.md](07_HISTORICAL_ETL_SCHEDULING_PACKAGE.md) | Readiness |
| 8 | [08_DOWNSTREAM_IMPACT_MATRIX.md](08_DOWNSTREAM_IMPACT_MATRIX.md) | Matrix |
| 9 | [09_DEPLOYMENT_AND_ROLLBACK_RUNBOOK.md](09_DEPLOYMENT_AND_ROLLBACK_RUNBOOK.md) | Runbook |
| 10 | [10_CONSOLIDATED_APPROVAL_REQUEST.md](10_CONSOLIDATED_APPROVAL_REQUEST.md) | Approvals |
| 15 | [Inventory Voucher Classification and Accounting Policy](15_INVENTORY_VOUCHER_CLASSIFICATION_AND_ACCOUNTING_POLICY.md) | Owner policy and deployed rule inventory |
| 16 | [Approval B owner policy execution receipt](16_APPROVAL_B_OWNER_POLICY_EXECUTION_RECEIPT.md) | Live replay and acceptance evidence |
| 17 | [Approval B residual execution receipt](17_APPROVAL_B_RESIDUAL_EXECUTION_RECEIPT.md) | Live reconciliation controls and remaining acceptance |

**Current status (2026-12-07):** Approval A deployed and pilot accepted. Approval B historical recovery is complete and operational closure is in progress. Approval C is on hold. Earlier preparation documents describe their original checkpoint. Use the workflow tracker for current status; do not reapply registered migrations.

**Post-acceptance client change (2026-12-12):** [Stock & Purchase Explorer — Executive Intelligence UI/UX harmonisation](EXPLORER_EI_UI_HARMONISATION_20261212.md). Presentation only; no milestone, data or calculation is affected.
