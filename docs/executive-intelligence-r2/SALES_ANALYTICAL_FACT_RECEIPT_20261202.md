# Sales analytical fact: engineering receipt (2 December 2026)

Status: engineering complete and verified in isolation; **not deployed to production and not accepted**. Production
holds only the earlier typed projection (migration 20261202023651, populated and in sync). Authenticated acceptance and
the production performance margin remain open, see "Open items".

## Why the indexed projection was superseded

Bounded production probes (read-only, 8 s deadline, no source locks) showed that the typed customer-entry projection removes
JSON decoding but not the cost that dominates an annual request: text-keyed alias normalization, the join to the entry table,
and repeated wide-row scans and sorts. One 73,002-parent period took 0.95 s just to map parents; the child join and one
DISTINCT-count aggregate brought it to 3.26 s. A three-period request therefore cannot meet the 5 s ceiling on that design.

## Architecture selected

`app_private.ei_sales_fact` replaces the projection (one derived structure, one maintenance path):

* One row per parent and customer entry (ordinality 0 is the parent-measure fallback for a voucher without entries).
* Only **source-intrinsic, integer-keyed** values are stored: voucher date, item/depot/ledger dictionary ids
  (`app_private.ei_sales_label`, append-only, kinds I/D/P holding the exact normalized keys), the four entry measures and the
  parent measures on the first row of each parent.
* SKU, product, hierarchy, scope windows, depot region and **current KYC/classification are resolved at read time** from the
  small master tables, so alias, hierarchy, scope or KYC changes need no re-derivation and no invalidation. The Tally snapshot
  remains the single authority; capture triggers keep the fact transactionally in step (same rules as before, now also
  re-deriving on date, label, measure or `inserted_at` changes).
* Reader (`app_private.ei_sales_territory`, RPC signatures and security model unchanged): one integer-keyed fact scan per
  work period over its own date range, additive totals + per-day scope + per-ledger audit from **one streaming hash-aggregate
  pass** (`GROUPING SETS` with FILTERs, nothing materialized), exact `count(DISTINCT)` in a second pass, a typed composite
  pivot instead of quadratic CTE joins, integer dimension keys converted to text only at output.
* Exact distinct counts, comparison semantics, `selected` territory filtering, residual reconciliation and the full JSON
  contract are preserved; byte-for-byte parity with the cached baseline is asserted for all ten shapes at volume.

Files: `candidates/sales-analytical-fact/{01_stage,02_activate,03_remove,verify_range}.sql`,
`authenticated-acceptance.js`; harness `supabase/tests/mis_g7/ei_r8_sales_performance_pg.test.mjs` retargeted.

## Evidence (PostgreSQL 16.15 locally; production-distribution fixture, 440,431 parents, 110,415 annual parents)

PostgreSQL 17 is the CI target. The PGDG repository is blocked by this environment's network policy, so local runs used the
installed 16.15; the CI workflow must confirm on 17.

* Regression suite 8/8 (all earlier correctness, access, ingestion-replay, rollback, concurrent-write, unchanged-payload,
  ID-change, rolled-back-delete, transition-table-shadowing and crash-recovery cases), run twice after the final change.
* Volume parity: all 10 full JSON responses identical to the cached SQL baseline.
* Same-machine comparison under concurrent day-replacement ingestion (p95, ms; ceilings 2000/5000/5000/2000):

| Shape | Indexed projection | Analytical fact |
|---|---:|---:|
| MTD all / product / selling godown | 531 / 919 / 426 | 331 / 420 / 352 |
| YTD product / selling godown / all | 3430 / 3104 / 2488 | 2698 / 2440 / 2228 |
| Rolling product / selling godown / all | 3949 / 3346 / 3072 | 2703 / 2300 / 2466 |
| Monthly history | 444 | 357 |

* Peak sampled temp 82.4 MiB (YTD/Rolling product, 96 MiB cap; was 88-98 MiB); `work_mem` for the reader is 32 MB (reader
  state stays in memory; the previous design spilled 75-100 MiB).
* Cost: fact 119,095,296 B (heap 77 MB + indexes 42 MB, 776,855 rows incl. 18,551 fallback), the old 96 MB projection is
  dropped by the stage migration. Backfill 32 s over 84 week-batches (max batch 0.56 s), 600 MB WAL locally (includes source
  row locks and full-page images). Ingestion 52/54 ms p50/p95 per day replacement, 758 KB WAL per replacement.
* The first PG test run exposed that the dictionary must be analysed with the fact (planner timed out otherwise); the
  deployment sequence and harness now analyse both.

## Production calibration (why this is not yet claimed to meet the ceilings there)

Local runs are CPU-bound and fully cached; production is slower and colder. Same-probe ratios measured on production:
cold, read-heavy mapping probe 953 ms vs 101 ms locally (9x); CPU-bound exact DISTINCT aggregation over ~400k entries 1.27 s
vs 0.9 s (1.4x). Applying 1.4x-2.4x to the 2.2-2.7 s local annual figures gives roughly 3.2-6.5 s, so the 5 s ceiling is
neither demonstrated nor ruled out; the 8 s deadline is expected to hold. A full-pipeline production probe was attempted via
throwaway UNLOGGED tables in a rolled-back transaction, but the SQL tool is capped at 60 s per call and the attempt was
abandoned with no leftover objects (verified).

## Deployment sequence (unchanged safeguards)

1. Preflight: ledger, disk and WAL headroom (budget ~600 MB WAL; releases ~96 MB when the old projection is dropped),
   confirm no other active queries.
2. `01_stage.sql` in one short transaction (drops the old projection and its two triggers, installs the fact and triggers).
3. `app_private.ei_sales_backfill_fact(7)` repeatedly in separate transactions (owner role; 2 s lock / 30 s statement limits),
   then `ANALYZE app_private.ei_sales_fact, app_private.ei_sales_label`; run `verify_range.sql` over the id range in chunks
   (zero mismatches).
4. Staffed window: `02_activate.sql` (brief source lock, DDL only), then the owner runs `authenticated-acceptance.js`.
5. Rollback: restore the captured definitions and snapshot policy, `DROP VIEW` the three mapping views, `DROP TYPE
   app_private.ei_sales_measure`, then `03_remove.sql`, in one corrective transaction.

## Open items

* Authenticated acceptance (all ten RPC timings, residuals, errors) needs the owner's signed-in browser: run
  `authenticated-acceptance.js`; it prints `ACCEPTANCE_RESULT {...}` with no credentials. Do not merge before it passes.
* If the annual shapes exceed 5 s in production, the next lever is a request-path change (page-limited per-key distinct
  counts, or reusable month-level identity state), not further tuning of this reader.
* Production holds the earlier projection; replacing it with the fact is a deployment step awaiting that decision.
* Costing R3C is unchanged and independent.
