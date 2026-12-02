# Sales month state: targeted authenticated acceptance and the two remaining exceptions (2 December 2026)

Run at 2026-12-02T13:26:24Z against migration `20261202131949` (Data Health on the month state): 14 request shapes, 42 requests,
**12/14 shapes and 40/42 requests within their ceilings**, zero RPC errors, zero Territory reconciliation residuals.

| Data Health maximum (ms) | Latest anchor | 30 November |
|---|---:|---:|
| MTD | 254 | 388 |
| YTD | 1589 | 1363 |
| Rolling 12 | 1925 | 1371 |

All six Data Health shapes passed and the Data Health correction is accepted. Exceptions: *Summary totals (sumt) @latest*
(2771 / 1182 / 758 ms) and *History monthly (sumh) @30Nov* (2104 / 1878 / 1927 ms), both against 2000 ms.

## Investigation (production, owner reporting path; nothing impersonated)

`ei_reporting_job()` is the sanctioned service-role path, so the real reader functions can be executed on production data and timed
database-side. All figures are production hardware.

**Summary totals.** The reader is the month-state fast path for group `all`, month to date, latest anchor (three one-day ranges).
Database execution of the real function: **115-219 ms** (219 ms is the first call in the session, 115 ms warm). Components:
identity resolution with current KYC 49 ms cold / 5 ms warm, one-day cells 4-7 ms, party cells 19-25 ms, anchor lookup 8 ms, access
check about 0 ms. The browser saw 758-2771 ms, so 0.6-2.6 s is outside the query: connection and pool set-up, authentication, network
and client. The 2771 ms sample was the first RPC of the page session and the next two samples decayed (1182, 758) as pooled
backends warmed; every later request of the same run, including heavier shapes, was fast. This is the pattern of first-request
connection/backend cost, not of database work, and it is not something a read function can remove. The retest therefore keeps
initial requests in the verdict, measures a trivial-RPC baseline after the shapes, and the server-side statement statistics
(cleared before the run) give each request's database time to set against the browser's time.

**History.** Database execution was dominated by the months read joining the SKU and godown mapping views inline: the planner
estimated the one-row materialised maps and nested-looped them against 10-14k cells (about 165k buffer visits, 456 ms of a 548 ms call
locally; 1.0 s inline against 80-139 ms with hashed maps on production hardware). The anchor month (all of November at the
30 November anchor) was additionally read one product row per parent from the snapshot. Corrections (migration
`20261202134703`): the months read uses hash joins (function-level `enable_nestloop=off` on two small, simple functions only),
and the anchor month is built from the state's cells (`ei_sales_period_groups`, partial month through the same cell builder).
Group counts, null and ambiguity counts and every History field are reproduced exactly: History output is byte-identical to the
legacy function in the suite (nine argument sets, four anchors, mid-month, search, filters, sort, export, after every kind of write)
and on production data (six cases, all identical). Locally the monthly trend fell from 547 ms to 75 ms; on production the
real History function runs in 123-238 ms database-side (158-238 ms cold) against 144-267 ms for the legacy function.

## Production data parity and timing (real functions, owner reporting path)

Fast versus legacy (rows, periods, statuses after removing only the documented omissions), database time in ms:

| Shape | Fast cold / warm | Legacy | Equal |
|---|---:|---:|---|
| all, MTD, latest | 219 / 115 | 100 | yes |
| product, MTD, latest | 128 / 122 | 183 | yes |
| region, MTD, latest | 118 / 113 | 82 | yes |
| selling godown, MTD, 30 Nov | 208 / 186 | 1214 | yes |
| status (Data Health), MTD, 30 Nov | 313 / 294 | 9965 | yes |
| status, MTD, latest | 115 / 114 | 80 | yes |
| all, YTD, latest | 427 / 328 | 9706 | yes |
| product, YTD, 30 Nov | 361 / 356 | 10006 | yes |
| state, YTD, latest | 327 / 321 | 8930 | yes |
| selling godown, rolling, 30 Nov | 472 / 271 | 16497 | yes |
| debtor type, rolling, latest | 471 / 391 | 14457 | yes |
| status (Data Health), YTD, 30 Nov | 4320 / 1266 | 9250 | yes |

Note for the record: annual Data Health (status YTD) is the slowest remaining state-backed shape (1.3 s warm, 4.3 s cold in the
first call of a session): its exact per-status distinct parents and days are read from the fact. It is inside its 5 s annual ceiling and
outside the default Data Health view (month to date); it is the first candidate if annual Data Health ever needs more headroom.

## Documented limits (unchanged)

Filtered requests and exports use the exact legacy reader (month-to-date 1-1.4 s warm; annual filtered or exported 5-16 s on
production hardware, which can exceed the 8 s deadline). They are outside the default views and the ten mandatory shapes. The legacy
`ei_sales_territory_legacy`, `ei_sales_history_legacy` and `ei_sales_verified_months_legacy` functions have no direct grants.

## Rollback additions

`candidates/sales-month-state/07_history_rollback.sql` restores the exact legacy History (name, body, ACL) and drops
`ei_sales_period_groups`; run it before `03_rollback.sql`. The suite exercises history rollback, redeployment and removal and checks
that definitions and ACLs return to the originals.
