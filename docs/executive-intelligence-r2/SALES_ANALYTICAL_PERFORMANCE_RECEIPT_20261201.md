# EI R8 Sales analytical performance receipt

## Final server correction after the reversible production failure

Implementation commit `55732fc4afb0401f4ee82aea551aba47b64a5ba3` uses the canonical snapshot and live mappings. The reviewed SQL is in [cached analytics](candidates/20261201_ei_sales_cached_analytics.sql). The two applied-and-reverted migrations retain their exact Git blobs. Production remains on the restored definitions. This assignment used catalog reads and non-executing plans only. The new candidate requires an authorised authenticated production canary.

### Plan evidence

- The failed canary reported SQLSTATE 57014 at the eight-second deadline with transaction-local 24 MB work memory. Production PostgreSQL 17.4 runs with 3,500 kB default work memory, random page cost 1.1, effective cache 768 MB, one parallel worker per gather and JIT off. The deployed Territory core has 16 MB function-local work memory. The production management role cannot impose a temporary-file cap. Dashboard disk utilisation of 53% does not establish instantaneous backend temp headroom.
- A read-only, non-executing plan of the failed YTD Product query body estimated 2,267 parents per parameterised slice, five matching SKU keys and one godown key. Before JSON, it estimated as few as one parent at the mapping joins and put wide snapshot payloads on the build side of a hash. A separate literal annual date predicate estimated 114,119 parents versus 110,415 observed. On the new fixture the first cached prototype still put the godown lookup outside the fact path and scanned 185,063 YTD comparison parents three times (12 bitmap scans). The same shape after fencing rejects unmatched aliases outside the mapping subquery and scans the four disjoint ranges once each. The rolling Product nested plan read 222,778 parents across two scans and normalized 690 unique item names and seven labels with Memoize. PostgreSQL estimated 100 elements per JSON expansion. The fixture expanded roughly 1.76 entries per eligible parent. The correction expands eligible parents after mapping and keeps a single period-mask tuplestore for comparisons.
- The real authenticated snapshot plan contained `is_etl_admin((InitPlan 1).col1) OR (InitPlan 2).col1`. Only the UUID was cached, leaving the stable, security-definer permission lookup on the per-row path. The new policy caches the complete boolean for both `USING` and `WITH CHECK`. It retains the role, command, predicate, grants and read-policy alternatives. Territory's existing `ei_sales_access()` still guards its definer core. The duplicate Sales permission predicate in the core's fact query is removed.
- Product and History reuse normalized raw keys through parameterized lookups. Territory uses hash aggregation for monetary and quantity totals and carries only identity keys and a purchasing flag into the per-period exact DISTINCT sorts. The two aggregate results join by period, grouping level and exact keys. Audit totals and ledger coverage share one exact ledger grouping. Null propagation and signed amounts follow the original rules. The Territory-only sort budget is 8 MB per operation, half the deployed setting. Caller defaults and timeouts stay in place. There is no analytical table, index, trigger or ingestion change. The previously measured child-table projection remains outside this change.

### Isolated verification

The fixture matches all 24 recent monthly parent counts, 440,431 total rows, 110,415 recent annual parents, 690 distinct source item names, seven source depot labels, three mapped depot aliases and the production master sizes. It uses a skewed JSON fanout based on a 2% production page sample, a shuffled heap, real normalization, the latest-date mapping joins, snapshot RLS with fixture identity data, and the production planner settings above. Production date correlation was -0.094 and total snapshot footprint was about 433 MiB. The fixture has 194,894 annual JSON entries, a 464 MiB snapshot and date correlation of +0.026 in the correction run. The fixture models role data, KYC classification, collation, cache and storage. Genuine authenticated requests and storage pressure remain production acceptance checks.

The paired runs used the same synthetic workload on isolated PostgreSQL 17.4, at the 30 November anchor, with the authenticated role, an 8 s deadline, 3,500 kB ambient work memory and a 96 MiB simultaneous temporary-file cap per backend. One service-role worker replaced a 298-parent day serially with a 75 ms delay between commits. Each cell records client wall time in seconds and cumulative 8 KiB temp blocks written in a separate `EXPLAIN ANALYZE` execution. Cumulative writes can exceed the cap as PostgreSQL recycles files.

| Request | Prior bounded candidate (s / blocks) | Correction (s / blocks) |
|---|---:|---:|
| MTD All | 0.833 / 1,154 | 0.494 / 751 |
| MTD Product | 1.389 / 1,178 | 1.116 / 753 |
| MTD Selling Godown | 0.757 / 1,148 | 0.592 / 746 |
| YTD Product | 7.314 / 32,012 | 4.462 / 12,121 |
| YTD Selling Godown | 6.105 / 31,282 | 3.480 / 12,076 |
| YTD All | 5.468 / 26,835 | 3.188 / 8,572 |
| Rolling Product | 8 s timeout / unavailable | 4.905 / 13,153 |
| Rolling Selling Godown | 6.646 / 40,032 | 4.127 / 13,098 |
| Rolling All | 6.319 / 35,583 | 3.290 / 9,597 |
| Monthly History | 1.711 / 3,374 | 0.335 / 1,717 |

The correction met all ten client wall-time gates and every probe completed under the temporary-file cap. Cumulative writes fell 62% for YTD Product and 67% for rolling Selling Godown. The separately instrumented rolling Product plan took 5.028 s. An independent targeted repeat completed in 4.790 s (13,153 temp blocks). This is the narrowest latency margin. Every Territory period had zero signed value, absolute value, actual quantity and billed quantity residuals. In 25 standalone serial replacements, median and p95 client latencies were 36/56 ms before and 34/45 ms after, including connection and commit. Reads overlapped 6–76 committed replacements across the measured explain and response pair.

The 43-test PostgreSQL suite passed, including full response parity for all grouping contracts, signed and null measures, 500-entry parents, filtering, export, current KYC, alias merging, Sales access denial, raw customer-column isolation, and service-role ingest execution. Snapshot RLS tests exercise Sales-only read, origin read, unauthorized access, and allowed/denied administrator writes. Recovery replays the immutable pair and restores the four definitions, settings, owners, grants and the exact snapshot policy expressions. The complete benchmark and its seven functional tests passed. Production latency for the revised SQL remains unverified.

```sh
EI_SALES_BENCHMARK=1 PG_BIN=/usr/lib/postgresql/17/bin \
  node --test supabase/tests/mis_g7/ei_r8_sales_performance_pg.test.mjs
```

Add `EI_SALES_BOUNDED_BASELINE=1` to reproduce the prior candidate, or `EI_SALES_PLAN_LOG=1` to capture the isolated nested plans with `auto_explain`.

### Deployment and recovery

1. For a separately authorised acceptance window, capture the four exact live function definitions, owner, grants and settings using the catalogue query below. Capture `pg_get_expr(polqual,polrelid)` and `pg_get_expr(polwithcheck,polrelid)` for `tally_sales_vreg_snapshot_etl_admin_write`. Verify migration history and that the three private mapping views are absent. Confirm physical temp headroom with the database owner. Register any approved apply under a new migration ID using the reviewed candidate.
2. At the 30 November 2026 anchor, run MTD, YTD and rolling-12 for All, Product and Selling Godown, plus monthly History through genuine authenticated PostgREST. Use the existing deadline and normal ingestion overlap. Record latency, errors, four reconciliation residuals, financial and quantity totals, coverage, access negatives and ingestion. Require each call to meet the 2/5/5/2 second limits and require zero residuals and no timeout or disk error.
3. On any failure, restore the captured function definitions in a corrective transaction. Restore the original policy with `USING (public.is_etl_admin((SELECT auth.uid()))) WITH CHECK (public.is_etl_admin((SELECT auth.uid())))` on the same named policy. Drop the three candidate mapping views after the functions are restored. Check definitions, ACLs and policy expressions, then repeat authenticated MTD and History smoke checks. Record the corrective migration ID.

## Historical bounded candidate before the final correction

**Hold production deployment.** The new exact SQL candidate passed the functional suite but missed annual latency in the bounded benchmark. It is under [candidates](candidates/20261201173500_ei_sales_bounded_analytics.sql). Both prior applied migration files retain their original bytes and versions.

The Territory reader builds typed SKU and godown lookup hashes and keeps compact status and period membership keys on a single set of expanded facts. Each comparison is aggregated separately from the disjoint source segments, with exact DISTINCT counts. This removes the repeated materialization of overlapping windows and bounds the largest sort to a single period. The aggregate keeps the existing reconciliations, current KYC, output schema, canonical source, RPC grants and ingestion. No persistent data copy was added.

### PostgreSQL 17.4 measurements

The fixture has 439,288 parents, 83,930 dead tuples and 197,166 entries across 110,415 rolling-year parents. One service-role worker replaced a 303-parent day serially while each read ran. The authenticated deadline was 8 s. The temporary file limit was 96 MiB per backend. Normal test work memory was 16 MiB. The historical SQL retained its original function-scoped 16/32 MiB settings. Each cell is client wall seconds / temporary blocks written by a separate `EXPLAIN ANALYZE (BUFFERS)` execution of the same request. PostgreSQL reports cumulative writes in 8 KiB blocks. This can exceed the backend's simultaneous on-disk limit as temporary files are recycled.

| Shape | Historical failed SQL | Candidate, 16 MiB | Candidate, 4 MiB |
|---|---:|---:|---:|
| MTD all | 0.416 / 0 | 0.470 / 0 | 0.386 / 417 |
| MTD product | 0.724 / 0 | 0.767 / 0 | 0.655 / 406 |
| MTD selling godown | 0.363 / 0 | 0.464 / 0 | 0.385 / 403 |
| YTD product | temp limit | 5.230 / 4,354 | 4.546 / 11,524 |
| YTD selling godown | temp limit | 4.483 / 4,328 | 4.070 / 11,498 |
| YTD all | 3.792 / 10,400 | 3.809 / 4,361 | 3.449 / 7,946 |
| Rolling product | temp limit | 4.814 / 12,389 | 5.415 / 14,621 |
| Rolling selling godown | temp limit | 5.489 / 12,359 | timeout |
| Rolling all | 4.173 / 10,463 | 4.495 / 8,767 | 3.772 / 10,987 |
| Monthly trend | 0.449 / 0 | 0.559 / 0 | 0.472 / 0 |

At 16 MiB, all ten candidate requests returned with zero reconciliation residuals wherever reconciliation is part of the response. YTD all temporary writes fell 58%, from 10,400 to 4,361 blocks. Rolling all fell 16%, from 10,463 to 8,767. The historical SQL exceeded the cap in four grouped annual probes. The candidate stayed within it at 16 MiB, but YTD product and rolling selling godown missed 5 s. At 24 MiB, rolling product, selling godown and all completed in 4.620 s, 4.713 s and 3.788 s with 5,144, 5,113 and 5,144 blocks written. All ten requests returned, but YTD product still took 5.138 s. The 4 MiB run had an annual product ceiling miss and a rolling selling-godown timeout. Local workloads and I/O model production cardinality rather than the exact production alias and KYC distributions, hardware or free storage. The benchmark also reports shared blocks read. For example, the 16 MiB YTD product and rolling product plans read 4,369 and 1,688 shared blocks respectively.

The full PostgreSQL acceptance suite passed 43/43. The functional fixture verifies complete JSON parity, signed and null data, high fanout with 500 entries on one parent, overlapping comparisons, filtering, export, current KYC edits, permission negatives, and exact replay and rollback of the historical migration pair. Both historical migration bodies were exercised exclusively in the fixture.

### Sequence and recovery

1. Production is already on `20261201162349_ei_sales_analytical_performance_acceptance_rollback.sql`, which follows `20261201161941_ei_sales_analytical_performance.sql`. Keep them as immutable history. The new SQL stays outside the migration queue.
2. Resolve the remaining annual latency and constrained-memory failure. Require the complete PostgreSQL 17.4 acceptance run and validate host temporary-storage headroom before assigning a new production migration ID. Capture the actual four pre-deploy function definitions with their settings, owners and ACLs.
3. For a separately staffed production canary, compare nine genuine authenticated Territory requests and the History trend at the 30 November anchor against the recorded baseline. Require zero reconciliation residuals, preserved coverage and access boundaries, and the owner-agreed 2/5/5/2 second ceilings. Check ordinary ingestion overlap and absence of SQLSTATE 57014 and 53100.
4. For an authorized rollback, restore the four captured definitions in a new corrective transaction and remove the three private mapping views after the functions are restored. Verify owners, ACLs, reconciliation and authenticated RPC access. Record the actual corrective migration ID.

## Historical isolated evaluation before the failed production canary

The following section records the earlier SQL-only and typed projection comparison. The production failure and rollback are recorded below it.

## Findings and correction

Nested plans on PostgreSQL 17.4 used 439,288 live parents, 83,930 dead tuples, and 110,415 rolling-year parents with 197,166 customer entries. Selling, alias and KYC distributions are modeled. The fixture uses direct SQL and shims the latest-date view and parts of production RLS.

- Territory now scans each disjoint voucher-date range directly. Private invoker views share the alias-cardinality and effective-scope rules with the public product helper. In-memory master lookups avoid both parent-ID probes and a merge join that otherwise sorted wide raw rows and wrote 21,292 temporary blocks in the rolling selling-godown experiment.
- Overall and status groups reuse the existing selection and status aggregates. Exact distinct counts still operate on each relevant bucket. Separate scans for distinct rollups made the YTD product probe slower, at about 6.0 s. Long windows use 32 MB `work_mem` per sort, scoped to the Territory function. Neither the authenticated deadline nor the short-window setting changed.
- The final plans still expanded 374,780 comparison entries for YTD product and 382,873 for rolling selling godown. Temporary writes fell from 16,872 to 15,264 blocks and from 16,957 to 15,390 respectively, compared with the checkpoint. Expanded-row exact aggregation still dominates those requests. The monthly History plan retained zero temporary writes.

## Verification

Each timing is one PG17.4 request under an eight-second authenticated deadline, with a single service-role worker replacing a 303-parent day and waiting 75 ms between transactions. Checkpoint and candidate columns are separate runs.

| Request | Checkpoint | Candidate | Candidate replacements | Target |
|---|---:|---:|---:|---:|
| MTD all | 0.33 s | 0.20 s | 2 | <1 s |
| YTD product | 4.22 s | 4.41 s | 39 | <2 s |
| YTD selling godown | 3.76 s | 3.76 s | 34 | <2 s |
| YTD all | 3.43 s | 2.67 s | 24 | <2 s |
| Rolling-12 product | 4.35 s | 3.82 s | 35 | <3 s |
| Rolling-12 selling godown | 3.76 s | 3.80 s | 33 | <3 s |
| Rolling-12 all | 4.08 s | 2.83 s | 26 | <3 s |
| Monthly History trend | 0.36 s | 0.30 s | 3 | <1 s |

The regression suite compares full before/after JSON, including exports, missing and signed measures, merged aliases, current KYC edits, period comparisons and empty search results. It also verifies grants, raw-column isolation, reconciliation under ingestion and restoration of all four original definitions. All eight tests passed. Run the same suite on PostgreSQL 17.4.

```sh
EI_SALES_BENCHMARK=1 PG_BIN=/usr/lib/postgresql/17/bin \
  node --test supabase/tests/mis_g7/ei_r8_sales_performance_pg.test.mjs
```

## Typed projection experiment

Compared the SQL-only checkpoint `f2f0abfeac9df3450814a270947551cd634402b6` against one private child table at source-entry grain. The raw Tally snapshot remained authoritative. The child stored parent ID, ordinal, normalized source alias and four nullable numeric measures. Statement triggers populated inserts and updated changed arrays, and the foreign key cascaded parent deletes. Backfill took a write-excluding lock so the reader switch, trigger installation and copy committed together. Empty or missing arrays still produced the parent fallback. Aliases and current KYC resolved at read time, and exact distinct counts used the existing grouping rules.

The regression verified bidirectional row parity after backfill, full RPC payload parity for signed and null measures, partial attribution, alias merging and fallback rows, private-table access denial, current KYC edits, replacement and rollback, and restoration of the SQL-only function. The volume exercise checked zero reconciliation residuals during overlapping service-role replacements and compared all child rows against the raw source after ingestion.

The prototype stored 370,873 rows in **41.1 MiB** including the primary key, of which 29.9 MiB was heap and 11.2 MiB was index. At the recent rolling-year density of 197,166 entries per 110,415 parents, 439,288 fully attributed parents would yield about 784,000 entries and **87 MiB** at the measured bytes per entry. This is a planning estimate before churn or any extra indexes. The local bulk backfill took approximately 3.5 s. That isolated lock duration is hardware- and data-dependent.

The ordinary join ran out of temporary disk during YTD product in the first trial. The same prototype with primary-key-bounded child lookups passed all eight tests. The table compares one read of each shape under overlapping serial ingestion in separately initialized copies of the same fixture. Every final read kept the eight-second timeout and overlapped 2–42 committed replacements.

| Request | SQL-only | Indexed projection |
|---|---:|---:|
| MTD all | 0.25 s | 0.24 s |
| YTD product | 4.68 s | 3.57 s |
| YTD selling godown | 3.76 s | 2.69 s |
| YTD all | 2.75 s | 2.21 s |
| Rolling-12 product | 4.04 s | 3.81 s |
| Rolling-12 selling godown | 3.72 s | 2.96 s |
| Rolling-12 all | 3.11 s | 2.38 s |
| Monthly History trend | 0.29 s | 0.31 s |

For 25 serial replacements of 303 parents without a concurrent reader, client wall time rose from 27 to 33 ms at the median and from 31 to 39 ms at p95, including the connection and commit. The remaining product latency, additional storage and approximately 22% higher median replacement time do not justify adopting the projection. PR #564 retains the SQL-only checkpoint, including its existing timeout and public contracts. The experiment ran only in the isolated fixture.

## Controlled production acceptance and recovery

1. Retain the SQL-only migration and hold general deployment. Obtain separate authorization for a staffed acceptance window with the database owner and an existing production Sales role. Record a fixed anchor, the existing 8 s deadline, the deployed definitions and a small set of authenticated PostgREST baseline requests. Use representative MTD, YTD and rolling-12 calls grouped by total, product and selling godown plus the monthly History trend. Record HTTP wall time, database time where available, errors, result counts and reconciliation totals. Use production's ordinary ingestion cadence and capture whether requests overlap a normal replacement.
2. Verify the catalogue and ledger against the previous server receipt. Use the established targeted migration process for the exact reviewed SQL if the known ledger mismatch prevents a clean linked dry run. Capture precise definitions before any authorized apply:

   ```sql
   SET search_path = pg_catalog;
   SELECT pg_get_functiondef(sig::regprocedure) || ';'
   FROM (VALUES
     ('public.ei_sales_product_rows(date,date)'),
     ('public.ei_sales_verified_months(date,date,integer,integer,bigint,integer)'),
     ('public.ei_sales_history(date,integer,text,integer,integer,bigint,integer,boolean,text,text,integer,integer,integer,integer,integer,boolean)'),
     ('app_private.ei_sales_territory(date,date,text,text,jsonb,text,integer,integer,boolean,boolean,text)')
   ) AS functions(sig);
   ```

3. After an authorized SQL-only apply, run the same bounded calls from an authenticated session with current ingestion and compare response invariants and latency. Stop the canary on a timeout, mismatch or clear latency regression. Require MTD and trend under 1 s, YTD under 2 s and rolling-12 under 3 s in the acceptance run before general rollout. Track tail latency in normal traffic if sample counts support it.
4. For rollback, restore the captured `CREATE OR REPLACE FUNCTION` statements in one corrective transaction. The capture includes function-scoped settings. Drop the three private mapping views after restoring the old functions. Verify definitions and execute grants, then rerun the bounded reconciliation smoke and the History and Products calls under an authorized Sales role.

## Controlled production acceptance — 1 December 2026

**FAILED; rolled back. Not an optimisation release.** Owner authorised controlled production application. Hosted PG acceptance #66 passed. Fixed anchor 2026-11-30; signed-in browser baseline supplied by owner: MTD all/product/selling godown HTTP 200 (3258/1970/1523 ms); all six annual calls HTTP 500 SQLSTATE 57014 (8133–8269 ms); monthly history HTTP 200 (3665 ms). MTD residuals all zero. Exact recovery definitions captured in commit ccf4f79d.

Applied exact SQL-only blob f653f0521167d81b3d0b3ba5a3b3047a74bb197c via management migration API, registered 20261201161941. MTD management smoke: signed sales 14084965.10, absolute 14877408.14, actual packages 148198, billed packages 136911, 8754/8754 eligible parents attributed, 42.56615494% absolute sales classified, all four residuals zero. Longer-period production smoke encountered SQLSTATE 53100, could not write temporary file, No space left on device. No genuine signed-in post-apply acceptance completed. Restored exact captured definitions using corrective migration 20261201162349. Post-rollback catalogue confirmed all four definitions and original ownership/ACLs exactly matched capture; all three candidate views absent; MTD signed sales and all four zero residuals reconfirmed. No new Tally requests, no changes to ETL schedules, no staff permissions or role timeout changes. Database size approximately 20 GB, snapshot 415 MB; cumulative temporary writes approximately 3463 GB (not current disk usage). Available disk capacity not established. Do not rerun the failed migration as a performance solution. The migration pair records actual production history only, with no net function change; a future correction requires a new reviewed migration. No claim of general deployment or annual acceptance.

## Reversible live candidate canary — 1 December 2026

Owner authorized controlled testing after dashboard screenshot showed 53% daily disk utilization, 19.7 GB database, 1 GB WAL, memory 73%, CPU 50%, disk IO balance 99%. Physical instantaneous temp headroom unknown. Live default work_mem 3500kB, temp_file_limit -1; management role denied SET LOCAL temp_file_limit (42501). Preflight zero other active queries, 110415 annual source parents, zero candidate views. Exact candidate blob a8415d38e06e928490211977e321c31eeb738dc4 tested in a single uncommitted transaction, lock_timeout 2s, statement_timeout 8s, work_mem 24MB scoped to transaction; candidate COMMIT replaced by YTD product request (anchor 2026-11-30, limit 7, empty filters) then ROLLBACK. First query failed SQLSTATE 57014 statement timeout. Transaction aborted, no permanent deploy or migration entry; no repeat canary. The candidate remains HOLD; actual authenticated latency gate not met. Costing workflow separate. Next engineering should profile live-distribution plan safely with non-executing EXPLAIN and isolated representative tests; no further unbounded live annual attempts or global setting changes. No ETL changes.

## 2 December — reversible final SQL-only production canary

Owner authorized controlled acceptance. Hosted #70 green; reviewed blob 4e9abc835225736033a8c3786fd58fa50e371962. Captured four live definitions, ACLs, owners, settings and original ETL admin RLS predicate at recovery/SALES_CACHED_ANALYTICS_PRE_DEPLOY_20261202.sql (f1ca3453). Live work_mem 3500kB, temp_file_limit -1, 20 GB database, zero other active queries and no candidate views at preflight. Instantaneous disk headroom and hard temp cap not available. Exact candidate executed in an uncommitted transaction with lock_timeout 2s and statement_timeout 8s, existing ambient work_mem and candidate function-local settings. First management-context YTD Product call (2026-11-30, empty filters, limit 7) failed SQLSTATE 57014. No committed deployment, no migration entry, no authenticated acceptance. Stop rather than repeat. SQL-only performance gate remains unsatisfied. Consider isolated engineering evaluation of incremental typed analytical projection or compact exact-grain summary with explicit storage/ingestion and security budget; no production adoption authorized by this receipt. Preserve canonical source, current KYC and exact distinct counts. Do not increase global settings or touch costing.
