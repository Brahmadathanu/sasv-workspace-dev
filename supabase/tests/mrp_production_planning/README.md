# MRP production planning regression fixtures

Run each numbered fixture in a separate empty PostgreSQL 17 database. For each
row, run the fixture, the migration in a transaction, and the checks, in that
order, with psql's ON_ERROR_STOP enabled.

| Fixture and checks | Migration |
| --- | --- |
| `stage1_fixture.sql` and `stage1_checks.sql` | `20261205124553_mrp_production_eligibility_and_supply_refresh.sql` |
| `stage2_fixture.sql` and `stage2_checks.sql` | `20261205124802_mrp_packaging_from_eligible_filling.sql` |
| `stage3_fixture.sql` and `stage3_checks.sql` | `20261205125328_mrp_deduplicate_monthly_moq_stock_sequence.sql` |
| `stage4_fixture.sql` and `stage4_checks.sql` | `20261205125545_mrp_separate_seasonal_timing_from_rm_consumption.sql` |

The fixtures passed locally on PostgreSQL 17 before the corresponding production
migration. Production migration history recorded all four versions. Subsequent
checks compared the forecast and supply materializations to their source views,
confirmed the queue completed a pending refresh, and reconciled the stock and
MOQ arithmetic in the active horizon. The packaging rebuild includes a mixed
pack-size fixture and a rerun scoped to the second month. Live rebuilds were
also repeated within a rolled-back transaction.

The rollback scripts restore database definitions. The range rebuilds ran in
separate transactions and committed after assertions. Restoring an earlier
four-month dataset requires a point-in-time database copy or a separately
retained data backup.

The PR workflow runs all four original fixtures and four closure fixtures on
an isolated PostgreSQL 17 instance. The closure fixtures cover regional uplift
and statistical reforecasting, old override audit retention, year-boundary
seasonal windows, conservation, legacy purchase-form reports, incoming-supply
status, scheduled versus intended packaging, and bulk carry-forward after
active production overrides.

The production Marketing submission is a private operational input.
`prepare_marketing_import.py` validates the supplied submission and emits an
idempotent load for the restricted target table. The generated load and original
CSV belong in the operational workspace. The forecast rollback restores the
reader and retains the private source rows for audit.
