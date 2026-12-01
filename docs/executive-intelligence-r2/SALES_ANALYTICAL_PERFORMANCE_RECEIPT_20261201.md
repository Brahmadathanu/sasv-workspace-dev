# EI R8 Sales analytical performance receipt

**Retain the SQL-only correction and hold general deployment pending controlled production acceptance.** The typed projection improved several long-window calls, but YTD and rolling-12 product still exceeded their targets and ingestion became slower. The earlier SQL optimization pass started at `9d8642ad26ad8d5288409c1bc2ab38e273acc001`.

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
