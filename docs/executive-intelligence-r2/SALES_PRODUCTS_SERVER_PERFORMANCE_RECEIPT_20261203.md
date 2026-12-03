# Sales Products server performance closure

Candidate for independent ChatGPT review. Production remains on the accepted readers. The SQL under `candidates/sales-products-server/` is staged for review outside the automatic migration directory.

## Baseline and diagnosis

Latest fetched `main` at start was `c24464c62b0011e4d0bee410970ffe8832456917`, including PR #566 at `4340078169a93f1390ee8c3f8dfac94f2ce5dbba`. The separate client filter refinement is outside this package.

The 3 December production role-context probe returned 50 of 339 product rows in 933 ms and all 339 MTD product rows in 474 ms, with zero reconciliation residuals. The YTD complete set hit PostgreSQL 57014 at 8 seconds while expanding the original parent projection. The production dispatcher permits the month-state reader for empty, non-export requests. The exact fallback expands raw parents and their JSON, then calculates attribution, measures and distinct counts for each comparison period. Simply extending the current fast route would lose three counts on individual item rows and two on the status partition.

Read-only catalog readback matched the assignment. Source MD5s were `1ab1946c071ecf25c1beb008b6ebcf74` for the dispatcher, `034c52c551a68b861cc0f999e53b9470` for the fast reader and `866d4d7ad11d5d76ae0a1312c153216c` for the exact legacy reader. Production PostgreSQL was 17.4. The fact estimate was 804,665 rows at 131,194,880 bytes. The two month tables held an estimated 61,935 item/depot cells and 32,166 party cells, at 21,274,624 combined bytes. An estimated November fact plan used the existing date index. A separate bounded, read-only 30 November distinct parent/party component measured 537 rows, 16.079 ms and 73 kB hash memory. That single-day result measures the component only.

## Implementation

- Keep the existing public RPC, security checks, grants and timeout. Keep the accepted default routes for Summary, History, Data Health and unfiltered territory, product and SKU pages. The exact private reader handles eligible Products complete sets, CSV and filtered totals or rows, including combined selling and assigned scopes. The dispatcher continues to reject invalid arguments through the existing validation path and retains the exact legacy path for unsupported or unready shapes.
- Reuse monthly item/depot cells for additive and parent-scope measures. Match partial-month edges with the canonical fact and use current product master, hierarchy, selling location and active status. Use existing party cells when the full scope matches. Compute scoped party totals from the fact when a selling or item filter invalidates those cells. Assigned-only filters reuse the party cube for the full-scope audit.
- Read exact item/ledger membership and status/parent membership from the canonical fact within the same statement snapshot. Deduplicate source ledgers, map aliases to current canonical debtors and count distinct mapped debtors, including the existing positive-entry rule for purchasing. For assigned filters, recompute selected parent/date counts and measures from entries with current valid active KYC. Scope and contribution retain the pre-assignment denominator. The SQL retains separate signed and absolute amounts, actual and billed packages, nullable measures, three comparison periods and comparison-only groups, search totals, deterministic key ties, pagination and the 20,000-row complete-set limit.
- The migration derives the exact reader from the deployed fast definition after checking both predecessor fingerprints. It adds one private function with execution revoked for application roles and replaces the dispatcher body in one transaction. Persistent additions are limited to the new private function. It uses the existing exact reader’s function-local `work_mem` of 16 MB. The database and public RPC retain their existing deadline and settings. Rollback restores the dispatcher and drops the private function.

The prior comprehensive fact reader performed all additive and distinct work at entry grain and failed production annual acceptance. The existing monthly cubes are cheaper for measures they represent. A new monthly item/depot/party cross-product could reduce some read work but would add storage, refresh and WAL costs and would still require exact parent overlap handling for assigned territory or status. The candidate uses the existing cells with a narrower exact fact operation, keeping freshness and write maintenance on the already deployed path.

## Activation and rollback

1. ChatGPT reviews this draft, SQL, parity matrix and latency margin. Review hosted regression results for the exact PR head. Resolve any failure or outstanding evidence before authorising deployment.
2. Run `preflight.sql` read-only against the intended production project. Confirm month-state readiness, existing capture triggers, unchanged ownership and ACLs, no private candidate already installed and both expected dispatcher/fast definition fingerprints. Capture the previous dispatcher definition, ACL and settings. Stop on drift.
3. After explicit approval, register and apply the reviewed bytes of `migration.sql` through the established Supabase migration workflow. Keep the proposed activation and registration in a distinct production step. Validate that the existing endpoint, accepted reader, exact legacy reader, source triggers, application-role grants and deadline match preflight. Confirm the new private reader cannot be executed by anon, authenticated or service_role directly.
4. Use the signed-in owner PWA after a fresh reload. Set `globalThis.EI_PRODUCTS_FILTERS` with known-populated selling region, selling godown, hierarchy, drill product, search and assigned IDs from the PWA. Choose a hierarchy scope with a second SKU register page and a search that matches in the selected selling location. Run `authenticated-acceptance.js` in the page console. The script calls the PWA's own RPC builders, includes the accepted default shape families, samples latest and 30 November, checks three reconciliation periods and verifies exact count fields in complete-set rows. Preserve all first samples and the aggregate receipt. Confirm the actual Products register, Growth, Portfolio and downloaded CSV in the PWA with the same filters. Run the probe with `{ denied: true }` under an authenticated account without Sales access.
5. Revert on parity or role failure, an RPC error, a missing or nonzero reconciliation residual in populated control scopes, any MTD sample at or above 2 seconds, any annual sample at or above 5 seconds, or any sample hitting the 8-second deadline. Apply `rollback.sql` as the reviewed reversal and record the rollback using the same migration governance. Read back the original dispatcher definition MD5 `fd619ce9d24576c2475be40640112587`, ACL and removal of the exact Products function. Recheck the accepted MTD register and default routes. The known annual legacy timeout remains a limitation if rolled back.

The browser probe is prepared for the owner after approval. The production SQL observations are role-context and component evidence, and the candidate performance measurements below are isolated PostgreSQL evidence.

## Isolated PostgreSQL verification

- PostgreSQL 17.4 returned 45/45 passing across the four EI PostgreSQL suites. WP10 provenance and guards passed separately with the container binaries on their expected paths. The Products fixture performs full-response comparisons against the deployed recovery definitions across 818 requests plus unchanged default-path comparisons. It covers zero and missing measures, negative values, current KYC, period and sort ties, filtering, exact export, invalid filters, private grants, rollback and redeploy. The transaction-only 20,000/20,001 SKU fixture verifies the export boundary and rollback of all fixture writes.
- Freshness checks compare the exact candidate and the legacy response after writes and date moves, customer-breakdown removal, KYC changes, scope edits and SKU alias edits. Existing fixture tests compare the month state and fact against canonical recomputation and exercise crash recovery.
- Focused client contract checks returned 19 passing and 47 browser cases skipped when run in model/static mode. WP10 source/static SQL and PEC add-line assertions passed. The PEC purchase-allocation adapter checks require a separate export fixture. Owner-authenticated PWA acceptance is scheduled after approval.

## Volume and concurrency receipt

PostgreSQL 17.4 with durable writes, 440,431 synthetic parents, 776,855 canonical fact rows and 194,894 entries in the November-end rolling year. MTD and YTD used 30 November 2026. Rolling used 19 November to exercise partial edges. The SQL session used the existing 8-second deadline, 96 MiB temporary-file cap and 3,500 kB default work memory. The private exact route used 16 MB of function-local work memory, as does the deployed exact legacy reader. The offline raw oracle used a separate 512 MB temp limit only for full-response parity, with the same 8-second deadline.

All 30 volume cases completed and matched the exact oracle byte for byte after ingestion stopped. The largest observed MTD request was 547 ms and the largest annual request was 3,215 ms. Populated periods reconciled all four residual measures. Empty comparison periods retained the legacy null residuals. Each case ran its first instrumented request and three additional requests during serial day replacement. All samples are shown in milliseconds, including the first instrumentation sample in the percentiles. Peak temporary files sampled at 10 ms intervals reached 85.3 MiB across the first instrumented requests. The profiled YTD product complete set peaked at 32,817 kB in one plan node. PostgreSQL can have several executor nodes live concurrently.

Storage measured 160,309,248 bytes across existing Sales relations and indexes immediately before and after DDL. Catalog storage consists of the additional private function. The workload completed 377 replacements during the read benchmark. Projection equality against the source passed after ingestion.

| Day replacement phase | p50 ms | p95 ms | Max ms | WAL bytes per replacement |
| --- | ---: | ---: | ---: | ---: |
| Before DDL, 25 writes | 210 | 358 | 376 | 2,455,018 |
| After DDL, 25 writes | 206 | 357 | 375 | 2,220,870 |

The before/after write samples are sequential and include checkpoint and page-reuse effects. The overlap column counts completed writes during each read shape. Per-write latency is reported for the serial phases. The migration leaves ingestion on its existing write path.

| Shape | First | Next three | p50 | p95 | Max | Peak temp MiB | Overlapping writes |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| MTD product register | 378 | 200/171/187 | 187 | 378 | 378 | 0.4 | 3 |
| MTD SKU register page 2 | 192 | 178/168/196 | 178 | 196 | 196 | 0.4 | 2 |
| MTD filtered totals | 225 | 225/234/334 | 225 | 334 | 334 | 0.0 | 4 |
| MTD filtered top six | 294 | 290/394/288 | 290 | 394 | 394 | 0.0 | 4 |
| MTD product complete set | 428 | 423/389/428 | 423 | 428 | 428 | 0.0 | 6 |
| MTD SKU complete set | 390 | 431/534/547 | 431 | 547 | 547 | 0.0 | 5 |
| MTD filtered searched CSV | 478 | 334/409/365 | 365 | 478 | 478 | 0.0 | 5 |
| MTD SKU drill complete set | 107 | 132/140/128 | 128 | 140 | 140 | 0.0 | 1 |
| MTD assigned region | 299 | 269/333/290 | 290 | 333 | 333 | 0.0 | 4 |
| MTD assigned and selling | 284 | 263/246/245 | 246 | 284 | 284 | 0.0 | 3 |
| YTD product register | 341 | 300/338/292 | 300 | 341 | 341 | 14.5 | 4 |
| YTD SKU register page 2 | 276 | 327/295/285 | 285 | 327 | 327 | 14.4 | 4 |
| YTD filtered totals | 1305 | 1106/1168/1075 | 1106 | 1305 | 1305 | 28.8 | 15 |
| YTD filtered top six | 1672 | 1629/1680/1602 | 1629 | 1680 | 1680 | 40.1 | 19 |
| YTD product complete set | 2054 | 1837/1927/1816 | 1837 | 2054 | 2054 | 56.6 | 23 |
| YTD SKU complete set | 1832 | 1928/2168/2171 | 1928 | 2171 | 2171 | 56.6 | 24 |
| YTD filtered searched CSV | 1620 | 1948/1775/1576 | 1620 | 1948 | 1948 | 28.1 | 19 |
| YTD SKU drill complete set | 455 | 501/594/489 | 489 | 594 | 594 | 13.6 | 6 |
| YTD assigned region | 1198 | 1248/1060/1093 | 1093 | 1248 | 1248 | 28.9 | 13 |
| YTD assigned and selling | 1376 | 1090/1064/1064 | 1064 | 1376 | 1376 | 24.1 | 13 |
| Rolling product register | 515 | 476/457/511 | 476 | 515 | 515 | 23.0 | 6 |
| Rolling SKU register page 2 | 691 | 498/450/473 | 473 | 691 | 691 | 23.0 | 6 |
| Rolling filtered totals | 2283 | 2578/2250/2455 | 2283 | 2578 | 2578 | 42.0 | 21 |
| Rolling filtered top six | 2889 | 2557/2342/2352 | 2352 | 2889 | 2889 | 64.2 | 28 |
| Rolling product complete set | 2836 | 2695/2691/2865 | 2695 | 2865 | 2865 | 85.3 | 31 |
| Rolling SKU complete set | 3030 | 3215/2981/2892 | 2981 | 3215 | 3215 | 85.3 | 33 |
| Rolling filtered searched CSV | 2529 | 2243/2348/2365 | 2348 | 2529 | 2529 | 57.8 | 27 |
| Rolling SKU drill complete set | 854 | 651/619/794 | 651 | 854 | 854 | 19.9 | 8 |
| Rolling assigned region | 1800 | 1622/2068/1715 | 1715 | 2068 | 2068 | 65.8 | 21 |
| Rolling assigned and selling | 1732 | 1504/1583/1645 | 1583 | 1732 | 1732 | 35.2 | 19 |

Initial candidate plans exceeded the fixture’s 96 MiB temp cap on rolling complete sets. The refined exact path counts status parents per voucher date and uses the existing exact-reader work-memory budget. A subsequent nested plan identified nine fact index-scan loops for three YTD periods after a depot lookup ran on the outer side of a nested loop. The final migration applies selling/item eligibility after the lookups. The final YTD profile shows three date index scans, one per work period.

Production acceptance remains the latency gate. Earlier Sales engineering measured a production-to-fixture factor of 2–3.4 on a different reader. The factor does not transfer directly to these plans. In particular, the local annual maxima leave less production margin than the MTD cases, and the owner probe must retain all first requests and network time.

## Review artifacts and reproduction

| Candidate file | SHA-256 |
| --- | --- |
| `migration.sql` | `38bce61c8ad9fee207d4caf14945f200951c735dffb6a427fe40aed4c1922b49` |
| `rollback.sql` | `132e0a0acb847069b732a6d337357ba9a813b264f3a7c22705d1b0de42e48471` |
| `preflight.sql` | `5e6f6f21b5c74cb74d9f840d575ef1886b26c7ba754840983f2e0082b5b63b39` |
| `authenticated-acceptance.js` | `24affa69c149417c5401842dcb542a79fd9e043299b0d0060baae04b1c92ff4c` |

From the checkout with local PostgreSQL 17.4 binaries on `PATH` or configured using `PG_BIN`, run the PostgreSQL workflow’s four test files. To reproduce the durable, concurrent volume bench:

```bash
EI_SALES_BENCHMARK=1 EI_SALES_PRODUCTS_BENCHMARK=1 \
EI_SALES_DURABLE_BENCHMARK=1 EI_SALES_SAMPLES=3 \
  node --test --test-name-pattern="latency and spill" \
  supabase/tests/mis_g7/ei_r8_sales_performance_pg.test.mjs
```

The commit diff contains the candidate SQL, rollback, read-only preflight, owner console probe, receipt and the existing PostgreSQL fixture extension. Protected client, Costing, PEC, Tally/ETL, published migrations, Electron and Sales Viewer paths are outside the commit diff.

## Production activation and rollback — 3 December 2026 IST
Owner explicitly authorised activation following independent review of head 46ea9361771a3ec7f1e385776e624e3c63450a52. Hosted PG16/17 passed. Preflight matched full definition hashes and ready state. Applied reviewed migration bytes (blob 72af652c8c04b59d4262c0f3cba57310226462e0) as 20261203154149_ei_sales_products_exact_reader. Readback: dispatcher d7369b378a38c817700d94b8a424d1e5, private Products 35984a1b3f4bb06372c88e494977b5a4; public, fast and legacy definitions/ACL unchanged. Direct candidate execution denied anon/authenticated/service_role. No new data relations.

Read-only database-side role-context checks (not browser/HTTP), existing authorised role:ei-lens-sales actor, anchor 2026-12-02, 8s statement timeout. MTD product export limit 200: 653 ms, 339/339, ALL_FILTERED, all residuals zero. YTD same shape: 57014 at 8s, stack in candidate reader. Stop on first failing annual request; rolling not attempted. Owner-authenticated browser acceptance not run. Applied reviewed rollback (blob 074d84af1390cda28e97c271f1a1859cf06dcb84) as 20261203154234_ei_sales_products_exact_reader_rollback. Original dispatcher full fingerprint fd619ce9d24576c2475be40640112587 restored, candidate absent, month state ready. Post-rollback MTD product page: 177 ms, 50/339, all residuals zero. Both applied migration identities recovered in supabase/migrations on this branch; do not replay in production. PR stays draft; no production acceptance. Client PR #567 merged separately at 6762110c99744f46e3455a4b44b0e72290ee2503.

Next engineering round: diagnose production component costs using bounded read-only plans, no repeated full timeout calls. Prior isolated benchmark used 194894 entries in November-end rolling year; measure actual three-period expanded production work and plan/cardinality/spill/IO before choosing architecture. Compare narrow exact membership aggregation and state alternatives; retain exact counts and all response parity, quantify maintenance/storage if derived grain necessary. No global timeout increase or weakening of contract. Keep existing PR, preserve both registered migration files exactly, stage any new candidate separately; no activation before independent review. Target production hardware-faithful component margin as well as fixture benchmarks. The failed annual shape remains unresolved in restored baseline.
