# EI R8 Sales analytical performance receipt

**Hold deployment.** The focused pass clears the eight-second authenticated deadline in the isolated fixture. MTD, monthly History and rolling-12 totals meet their latency targets. YTD and rolling-12 product and selling-geography calls still need more headroom. The accepted checkpoint was `9d8642ad26ad8d5288409c1bc2ab38e273acc001`.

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

## Smallest derived option

If the latency targets remain release gates, prototype one private, typed child relation at the source-entry grain. Keep `tally_sales_vreg_snapshot` authoritative for parent measures and the original attribution payload. Store the parent ID, entry ordinal, normalized source alias, and four nullable numeric measures. A session-local storage sample of 370,873 entries used about 30 MiB for the heap and 11 MiB for the `(parent_id, ordinal)` primary key. Budget additional space for ingestion churn and retention growth.

Maintain the projection synchronously in the existing parent replacement transaction, with cascading deletion and transactional insert/update projection. Backfill by voucher date under the existing replacement lock and reconcile before enabling reads. Statements then see parent and child rows from the same MVCC snapshot. Empty or missing arrays retain the parent fallback. Resolve aliases and current KYC at query time, and deduplicate canonical debtor IDs across the requested grouping and window. Keep source aliases for exact coverage and unmapped counts. Daily totals cannot supply these distinct counts or reflect KYC edits without rebuilding history.

The prototype should measure ingestion overhead and prove the latency targets before adoption. Typed entries remove repeated JSON parsing, while exact distinct aggregation still has a cost. No derived relation is included in this migration.

## Deployment and recovery

1. Keep the draft out of deployment until representative testing confirms acceptable YTD and rolling-12 headroom. Recheck authenticated PostgREST calls with owner-authorized access before any client release. The isolated fixture already meets the basic eight-second gate under its tested ingestion cadence.
2. Before any authorized deployment, verify the linked catalogue and ledger against the previous server receipt. Use the established targeted migration process for the exact reviewed SQL if the known ledger mismatch prevents a clean linked dry run. Capture precise definitions from the target before applying:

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

3. For rollback, restore the captured `CREATE OR REPLACE FUNCTION` statements in one corrective transaction. The capture includes function-scoped settings. Drop the three private mapping views after restoring the old functions. Verify definitions and execute grants, then rerun the bounded reconciliation smoke and the History and Products calls under an authorized Sales role.
