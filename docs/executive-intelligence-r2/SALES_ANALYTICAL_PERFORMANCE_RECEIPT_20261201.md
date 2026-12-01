# EI R8 Sales analytical performance receipt

**Hold deployment.** The isolated PG17.4 run met the eight-second authenticated deadline for all eight requests during serial ingestion. MTD and monthly History met their latency goals. YTD and rolling-12 Territory still need more headroom before deployment. Main at investigation start was `09ec50d654190f4e6e2c170b63649a88fdabeb68`.

## Findings and correction

Nested `auto_explain` plans on PostgreSQL 17.4 used 439,288 synthetic live parents, 83,930 dead tuples, and 110,415 rolling-year parents with 197,166 customer entries. The fixture models selling skew, aliases, returns and KYC coverage. Master cardinalities, production RLS, the latest-date view and PostgREST are represented by fixture schema and direct SQL, so these results establish local behavior.

- **Canonical product rows.** The baseline History plan rescanned its 101,355-row raw CTE five times for the depot join. The revised query resolves alias cardinality in the master lookups and scans the bounded snapshot directly. Date-effective eligibility and ambiguous alias exclusion retain their original rules.
- **Territory.** The baseline YTD product query expanded 183,615 parents, sorted 374,780 comparison entries, and wrote 36,245 temporary blocks. The corrected plan streams parents into one lateral JSON expansion, carries authoritative parent values on one expanded row, and counts attribution ledgers from grouped keys. It reuses the response aggregates for identical comparison dates. YTD product temporary writes fell to 16,872 blocks. A rolling-12 selling-godown plan sorted 382,873 expanded rows across two unique windows and wrote 16,957 blocks. Exact distinct aggregation and the raw ID lookups remain material costs.
- **History.** One grouping pass produces the search-filtered scope and the grouped rows. Almost all remaining spill in the initial rewrite occurred below `ei_sales_verified_months`, including a merge-join sort in its canonical input and the monthly sort. The migration scopes a 16 MB per-node budget to verified months and retains the original monthly grouping and null rules. The final monthly plan wrote zero temporary blocks, down from 2,887 on baseline.

A maintained daily totals table would discard the identities needed for exact counts across days and the customer-level data needed for current-KYC reassignment. A viable derived design would need transactionally consistent customer-level state or exact mergeable identity sets and a freshness/recovery design. The SQL correction continues to read the current canonical snapshot.

## Verification

Each cell is one request in the same synthetic workload. Baseline calls ran without ingestion. Candidate calls overlapped a single worker repeatedly replacing a 303-parent day through the existing service-role ingestion RPC, with 75 ms between transactions. The authenticated deadline remained eight seconds.

| Request | Baseline, idle | Candidate with ingestion | Completed replacements | Target |
|---|---:|---:|---:|---:|
| MTD all | 0.54 s | 0.33 s | 3 | <1 s |
| YTD product | 7.07 s | 4.22 s | 37 | <2 s |
| YTD selling godown | — | 3.76 s | 33 | <2 s |
| YTD all | — | 3.43 s | 30 | <2 s |
| Rolling-12 product | — | 4.35 s | 39 | <3 s |
| Rolling-12 selling godown | 57014 | 3.76 s | 34 | <3 s |
| Rolling-12 all | 57014 | 4.08 s | 36 | <3 s |
| Monthly History trend | 0.42 s | 0.36 s | 3 | <1 s |

The regression suite compares full before/after JSON, including exports, missing and signed measures, merged aliases, current KYC edits, period comparisons and empty search results. It also verifies grants, raw-column isolation, reconciliation under ingestion and restoration of all four original definitions. All eight tests passed. Run the same suite on PostgreSQL 17.4.

```sh
EI_SALES_BENCHMARK=1 PG_BIN=/usr/lib/postgresql/17/bin \
  node --test supabase/tests/mis_g7/ei_r8_sales_performance_pg.test.mjs
```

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

3. For rollback, restore the captured `CREATE OR REPLACE FUNCTION` statements in one corrective transaction. The capture includes function-scoped settings. Verify definitions and execute grants, then rerun the bounded reconciliation smoke and the History and Products calls under an authorized Sales role.
