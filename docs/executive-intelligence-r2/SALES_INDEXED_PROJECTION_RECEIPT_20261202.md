# EI R8 Sales indexed projection engineering receipt

[PR #564](https://github.com/Brahmadathanu/sasv-workspace-dev/pull/564) implements commit `bb8e1bd9bdc61e407fa359b92d2b731e7fa8d3a2` for the [owner assignment](SALES_INDEXED_PROJECTION_ASSIGNMENT_20261202.md) from checkpoint `6c712c03`. The implementation is staged SQL under [sales-indexed-projection](candidates/sales-indexed-projection). Production retains the original definitions, and the PR remains draft pending independent acceptance. The two applied-and-reverted migration files retain their exact Git blobs.

## Evidence and implementation

- The final cached SQL-only production canary reached SQLSTATE 57014 on YTD Product at 8 s. It rolled back without a migration entry. Read-only checks for this assignment matched all four live function hashes and the original snapshot policy in the [pre-canary capture](recovery/SALES_CACHED_ANALYTICS_PRE_DEPLOY_20261202.sql). The private projection was absent. [SQL-only run and previous projection experiment](SALES_ANALYTICAL_PERFORMANCE_RECEIPT_20261201.md)
- A non-executing plan on live data for the final YTD date predicates chose one bitmap heap scan with a three-range `BitmapOr` and estimated 195,809 parents. The live rolling date plan chose the same access pattern for two ranges and estimated 204,627 parents. The previous parameterised scan estimated about 2,267 per range. The live backfill probe chose the snapshot primary key followed by `LockRows` and `Limit`. The new projection cannot be planned against a real live relation before staging. The isolated nested plans show one bounded parent scan, an indexed lookup by `parent_id` estimated at three rows versus about two observed, and zero reporting-time JSON expansion. In the local rolling case the planner chose one sequential pass, so that case read more shared blocks than cached SQL on the fixture. Date masks preserve overlapping comparisons. The Territory function uses a request-specific date plan, the established 8 MB function-local budget, the cached normalization and permission evaluation, and narrow exact distinct sorts.
- The projection reuses the earlier parent/ordinal grain, storing one normalized source party key and four nullable numerics per actual customer entry. The single primary key supports the read path and replacement. Absent and empty arrays consume zero child rows and retain the parent fallback. Parent totals, scope events, product mappings, debtor identities and current KYC stay live. Territory reads the private child and the canonical parent; History continues to use parent measures. The reader ranks and filters before serializing comparison JSON for the page or export.
- Insert and update statement triggers maintain entries in the same transaction as the canonical write. Updates skip unchanged JSON. Foreign keys propagate parent deletes and ID changes. The existing fiscal replacement uses DELETE/INSERT, which the rehearsal exercises. The foreign key requires a separately planned cascading operation for a whole-table truncate. The child has RLS and no grants to API or service roles. The inherited Territory access check still guards the definer function, and snapshot access retains the same predicate and roles.

## Measurement

PostgreSQL 17.4 used the previous production-distribution fixture of 440,431 parents, 110,415 annual parents and 194,894 annual entries. It modeled real label counts, skewed JSON fanout, RLS, KYC and the production planner settings. All read probes used 3,500 kB ambient work memory, an 8 s deadline, a 96 MiB backend temp cap and the authenticated fixture role. One service-role worker replaced a 298-parent day with a 75 ms delay between commits. Read table cells report nearest-rank p50/p95 in seconds. At these sample counts p95 is the observed maximum. Cumulative temp writes are 8 KiB blocks from a separate instrumented request. Peak is the maximum sampled sum of temporary file sizes at 10 ms intervals, a lower bound on the instantaneous peak. PostgreSQL enforced the per-backend cap independently.

The cached control used the preceding harness setting with fsync off. The final indexed run used fsync on. In an additional matched fsync-off comparison, the indexed reader before the pagination refinement lowered rolling Product p95 from 5.151 s to 4.141 s. The durable ingestion comparison below holds fsync constant.

| Request | Cached SQL p50 / p95 | Indexed p50 / p95 | Temp blocks cached / indexed | Peak MiB cached / indexed |
|---|---:|---:|---:|---:|
| MTD All | 0.486 / 0.561 | 0.436 / 0.442 | 751 / 751 | 5.9 / 5.9 |
| MTD Product | 1.062 / 1.072 | 0.942 / 0.954 | 753 / 753 | 5.9 / 5.9 |
| MTD Selling Godown | 0.577 / 0.582 | 0.481 / 0.573 | 746 / 746 | 5.8 / 5.8 |
| YTD Product | 4.192 / 4.255 | 3.717 / 3.723 | 12,121 / 12,121 | 58.0 / 58.0 |
| YTD Selling Godown | 3.551 / 3.679 | 2.880 / 3.120 | 12,076 / 12,076 | 57.6 / 57.6 |
| YTD All | 3.128 / 3.295 | 2.646 / 2.769 | 8,572 / 8,572 | 48.6 / 48.6 |
| Rolling Product | 4.667 / 5.151 | 3.869 / 4.041 | 13,153 / 13,153 | 75.3 / 75.3 |
| Rolling Selling Godown | 4.131 / 4.458 | 3.392 / 3.470 | 13,098 / 13,098 | 74.9 / 74.9 |
| Rolling All | 3.620 / 3.621 | 2.677 / 2.858 | 9,597 / 9,597 | 61.2 / 61.2 |
| Monthly History | 0.527 / 0.533 | 0.448 / 0.464 | 1,717 / 1,717 | 13.4 / 13.4 |

All 38 timed indexed requests across ten shapes met their respective ceilings. The maximum client time was 4.041 s and the maximum sampled simultaneous temp was 75.3 MiB. The cached control missed the rolling Product ceiling once. Annual requests retain less margin than the preferred targets. Temp writes are effectively unchanged because exact count aggregation still has the same spill profile. Every Territory period reconciled to zero on all four measures. Full JSON responses matched the cached baseline byte for byte at volume for all ten shapes.

In a matched fsync-on test of 25 standalone replacements, cached SQL took 36/51 ms p50/p95 and the projection took 40/45 ms. Mean WAL per replacement rose from 301,105 to 801,609 bytes (2.66×). These client timings include connection, commit and the existing ingest function. After 830 concurrent replacements of the same day, the projection occupied 133.6 MiB and still matched the source. This churn pattern deliberately concentrates writes on one day.

The durable staged rehearsal took 22 ms for stage and 19 ms for cutover, including the local client and commit. Backfill took 9.936 s across 89 committed batches, with 166 ms as the longest batch wall time and upper bound on its source row-lock hold. Stage plus backfill produced 468.3 MiB of WAL in the fixture, including source row locks and full-page images. The 96.0 MiB child comprised 73.1 MiB heap, 22.8 MiB primary-key index and 8 KiB TOAST, plus relation metadata. These measurements describe the local workload. Production lock and WAL headroom must be checked separately.

```sh
EI_SALES_BENCHMARK=1 EI_SALES_DURABLE_BENCHMARK=1 EI_SALES_VOLUME_PARITY=1 \
  PG_BIN=/usr/lib/postgresql/17/bin \
  node --test supabase/tests/mis_g7/ei_r8_sales_performance_pg.test.mjs
```

The harness accepts `EI_SALES_CACHED_BASELINE=1` for the cached reader and `EI_SALES_PLAN_LOG=1` for nested plans.

The typed child contains 758,304 rows before replacement churn. At 96.0 MiB it is 9 MiB above the earlier 87 MiB extrapolation, or about 21% of the 464 MiB fixture snapshot. This is incremental storage. The source remains authoritative, and the statement triggers add write latency and WAL. Production disk, WAL retention, autovacuum behaviour and connection contention require independent checks.

## Integrity, security and recovery

PostgreSQL 17.4 passed 44/44 tests, including all 43 existing regressions and a new staged-write and durability test. The client roles could not read the child table, run the backfill or invoke the decoder. The existing Sales check rejected unauthorized callers. An authorized caller could use the RPC but could not read the raw customer column. ETL administrator policy grants and negatives agreed before and after cutover.

The fixture compared the entire response for every supported grouping and representative filters, exports and comparison windows, including signed/null values, a 500-entry parent and a current KYC update. Bidirectional source parity validated every typed field, parent and ordinal before cutover and after the concurrent volume workload. The same transaction rules were exercised for backfill rollback and retry, concurrent source writes against a locked parent, unchanged-payload update, ID change, deletion and rolled-back deletion. A service-role temporary relation could not shadow the trigger transition rows.

Crash recovery ran with fsync enabled. A committed write retained both source and child rows after immediate shutdown and WAL recovery. An in-flight write lost both. Recovery replayed the immutable historical migration pair, restored RPC bodies, settings, owners, ACLs and the snapshot policy, and verified report parity after removal. The projection was staged and reinstalled twice.

## Separately authorised deployment sequence

1. Capture current function definitions, owners, execute grants and settings and both snapshot policy expressions. Confirm the migration ledger, disk and WAL headroom, and the actual write cadence. Confirm that expected JSON arrays are decodable in bounded source ranges. Keep the live RPCs in place throughout staging. Execute [01_stage.sql](candidates/sales-indexed-projection/01_stage.sql) in a short DDL transaction to install the logged projection and capture triggers at a consistent ID high-water mark.
2. As database owner, call `app_private.ei_sales_backfill_entries(batch_size)` in separate transactions until it returns true. Start with a small batch under a local lock and statement timeout. Retry the same call after lock timeout or deadlock. Resume the stored cursor if the backfill is interrupted. A failed transaction leaves the high-water cursor and child writes unchanged. The backfill locks each batch’s source rows before decoding and uses the primary key to keep rows the capture triggers already made current. New writes above or below the cursor are captured synchronously.
3. Analyze the child. Validate every parent-ID range in [verify_range.sql](candidates/sales-indexed-projection/verify_range.sql), passing inclusive `first_parent` and `last_parent` psql variables. Require zero mismatches in each range. Each check compares a consistent snapshot. Later source changes maintain both sides transactionally. Confirm that the progress row is populated and that the capture triggers and foreign key remain enabled.
4. In a staffed acceptance window apply [02_activate.sql](candidates/sales-indexed-projection/02_activate.sql) using the approved new migration version. Cutover verifies the stored completion marker under a short source lock. At the fixed 30 November anchor, run all ten genuine authenticated requests through PostgREST with ordinary ingestion. Require the 2/5/5/2 second ceilings, exact response and reconciliation parity, no timeout or temp-disk errors, and preserved access. Observe ingest latency, WAL headroom and temporary disk during the same window.
5. Before cutover, abort staging with [03_remove.sql](candidates/sales-indexed-projection/03_remove.sql) inside one transaction. After cutover, restore the just-captured function definitions and snapshot policy, drop the three candidate mapping views, and append the same removal statements before the single corrective COMMIT. Preserve the captured owners and ACLs. Recheck definition hashes, grants, policy, authenticated MTD and History, and normal ingestion. For a rebuild, rehearse rollback and repeat staging from the canonical snapshot. Register only the migrations that actually ran.
