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
