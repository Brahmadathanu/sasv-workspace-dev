# Stock & Purchase Explorer performance checkpoint

## Production baseline

Supabase gateway origin timings for authenticated traffic in the 24-hour log window ending on 8 December 2026 UTC. Times are milliseconds. These are gateway-to-origin observations and exclude device transit and rendering. A dash means the sample did not provide a comparable successful observation.

| Lens or request | HTTP | n | Median | p95 | Max |
| --- | ---: | ---: | ---: | ---: | ---: |
| Overview | 200 | 20 | 4,758 | 7,898 | 7,898 |
| Overview ranged | 206 | 9 | 5,689 | 7,183 | 7,183 |
| Overview failures | 500 | 3 | 8,136 | 8,181 | 8,181 |
| Stock Snapshot | 400 | 3 | 40 | 76 | 76 |
| Purchase list | 200 | 9 | 1,021 | 1,746 | 1,746 |
| Purchase count view | 200 | 8 | 2,753 | 3,185 | 3,185 |
| Purchase detail | 200 | 4 | 659 | 723 | 723 |
| Legacy Consumption list | 200 | 12 | 3,842 | 6,579 | 6,579 |
| Legacy Consumption count | 200 | 13 | 3,735 | 5,856 | 5,856 |
| Legacy Consumption detail | 200 | 3 | 57 | 86 | 86 |
| Canonical Consumption | 200 | 4 | 41,566 | 41,569 | 41,569 |
| Canonical Consumption failures | 500 | 8 | 58,216 | 59,540 | 59,540 |
| RM Receiving Stock | — | — | — | — | — |
| Stock valuation | 200 | 34 | 47 | 266 | 406 |

In the PostgreSQL timeout logs, the statements named `inv_explorer_consumption_canonical_preview` (8), `v_item_supply_overview` (3), and `inv_material_rates_canonical_preview` (2). Cumulative PostgreSQL execution statistics include 79 calls each for Receiving Stock list and count, with means of 59 and 48 ms and maxima of 575 and 616 ms. Completed Stock Snapshot statements include 210 calls with a mean of 287 ms and maximum of 3,521 ms, and 56 calls with a mean of 168 ms and maximum of 591 ms. PostgreSQL's cumulative statement statistics lack medians and p95. Gateway 400 responses cannot establish successful Stock Snapshot latency.

The executed demand-scope plan took 101,316 ms (one observation). The finished-goods branch took roughly 98 seconds in that plan. The historical-sales join made 363,419 probes of the sales snapshot. Materialized voucher contexts also rejoined wide ledger rows. This is a slow-plan example at database execution level. Sampled API traffic used different filters and cache conditions.

## Delivered changes

- Overview and Stock Snapshot request only the displayed columns, page in stable order, and infer continuation from the batch size. An exact multiple of the page size can require one final empty request. The Stock and Overview views and their policies retain their existing contract.
- Purchase and legacy Consumption also use batch continuation, removing the second database query for a total on each page. Default UOM enrichment uses the existing foreign key in one request. Initial classification requests can run alongside the active lens. Stock valuation shares an identical in-flight request. The existing search debounce remains in effect.
- Active list and detail requests are canceled on superseding reads. Pagination and detail responses check that they still belong to the active request before updating the screen. Canonical modes keep their existing error path, eligibility and preview write guards. PWA cache generation is 398. Inventory requests remain outside its static asset cache.
- The preview evidence query retains source line keys and hashes, removes the voucher-context self-join and probes two distinct corroborated days only when needed. Two partial indexes support the live lookups. The monthly preview reuses one finished-goods computation for both demand and non-demand diagnostics. IAM checks, reporting freshness and receipt coverage run through the same calculation predicates.
- The optimized views are private to the opt-in Explorer, PEC and MRP preview contracts. Anonymous and authenticated roles have zero direct SELECT grants on the three private views. No production reader switch or legacy ETL retirement was made.
- An incremental material-month projection was investigated. A movement can change eligibility outside its own month through historical sale corroboration, mapping and scope fingerprints, or return links, so a month-only dirty key would be insufficient. This checkpoint uses transactionally maintained indexes and a live preview calculation. A persistent month projection and fully targeted aggregate refresh are still open. Historical amendments, master corrections, returns and receipt changes are picked up directly by the live source queries.

## Regression and timing evidence

The indexed finished-goods candidate ran in 3,561 ms in one executed plan. Its historical sales inner probe ran 227 times. The original versus candidate comparison matched all 73,152 evidence rows in both directions, including line IDs, hashes, evidence kind and multiplicity. The narrower candidate also matched all 73,152 rows. With finished-goods parity established separately, the original monthly calculation and the revised calculation shared the verified evidence input and matched all 31,428 material-month rows for December 2025 through November 2026, with zero differences in either direction. The candidate plan and the original demand-scope plan cover different statement shapes and are not an API before-and-after comparison.

Three successive production-data SQL samples exercised the private monthly and rate views. These timings exclude HTTP and rendering. The first sample used the existing database cache state. The payload column is serialized SQL JSON, not transfer size or the wider public RPC response.

| SQL probe | n | First (ms) | Median (ms) | p95 (ms) | Max (ms) | JSON bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| First 30 materials, three months | 3 | 5,809 | 5,050 | 5,809 | 5,809 | 1,729 |
| Fire Wood, 12 monthly rows | 3 | 4,764 | 4,764 | 4,920 | 4,920 | 804 |
| Fire Wood rates | 3 | 4,407 | 4,392 | 4,407 | 4,407 | 53 |

These samples had zero timeouts. The typical list target remains unmet at the database layer. With JIT off, a single 12-month Fire Wood SQL plan took 11,314 ms with nested loops disabled and 4,209 ms with them enabled. The five opt-in RPCs now allow nested loops for the indexed evidence probes. Their statement budgets were preserved. The 12 Fire Wood rows totaled 442,453 Kg and included a verified zero for May. During profiling, the reporting freshness gate withheld its averages because 7 December had no successful receipt. The other seven reporting days had successful receipts. This gate must pass before the qualified rates can be displayed again. The owner-accepted averages on verified fresh coverage were 38,483.333, 48,525 and 36,871.083 Kg/month for 3, 6 and 12 months.

The browser module, helper and service worker passed syntax checks. The existing inventory consumer tests passed the verified-zero/MOS and canonical failure-path assertions. The legacy fallback fixture also passed. A 390 px Chromium fixture with 150 ms added latency, 200 KB/s download and 75 KB/s upload exercised all five lenses, canonical and legacy entry points, rapid search and competing detail selections. The fixture observed 30 requests and three cancellations. The latest detail won, search emitted one request for the settled input and the layout stayed within the viewport. These responses came from the fixture. Registered Supabase migration SQL matched the SHA-256 digests of all three migration files.

## Preview acceptance

- [Canonical Explorer](https://deploy-preview-573--sasv-utilities-hub.netlify.app/shared/stock-purchase-explorer.html?inventoryPreview=canonical)
- [Legacy Explorer](https://deploy-preview-573--sasv-utilities-hub.netlify.app/shared/stock-purchase-explorer.html)
- [PEC canonical preview](https://deploy-preview-573--sasv-utilities-hub.netlify.app/shared/procurement-execution-console.html?inventoryPreview=canonical)
- [MRP Material Board canonical preview](https://deploy-preview-573--sasv-utilities-hub.netlify.app/shared/mrp-material-board.html?inventoryPreview=canonical)

Performance acceptance remains open. The Cloud Browser session could open the persistent preview but had no SASV IAM access to inventory. A paired authenticated mobile capture remains outstanding. Use cold navigation and repeat warm runs at 390 px on an unthrottled and a constrained connection. Record request count, transferred response bytes, time to usable results, and median, p95, maximum and sample count for initial Overview, all five lens switches, Fire Wood detail, a 12-month window, and rapid search/filter changes. Check for canceled superseded requests and SQLSTATE 57014. A brief integrity smoke should verify Fire Wood and one withheld case, a verified zero, disabled preview write actions and unverified physical stock/MOS. Approval C remains held.
