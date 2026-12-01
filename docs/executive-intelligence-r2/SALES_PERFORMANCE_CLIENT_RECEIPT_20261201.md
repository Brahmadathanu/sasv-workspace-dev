# Sales Performance R8 complete client and Finance ageing basis: receipt (1 December 2026)

Branch `claude/kind-tesla-e7my36` from main `09ec50d6`. Client only: no server migration, data write, Tally request, PEC/costing change, Electron release or Sales Viewer retirement. Draft PR; not merged or released. Assets `executive-mis-dashboard.js?mis-c1=ei-r8-terr-1`, `executive-intelligence-model.js?ei-r8=7`.

## Sales Performance (six views, one lens)
- **Summary:** accepted comparison cards and trailing months kept; added Matched periods (`ei_sales_territory` group `all`) and Contribution by selling region (group `selling_region`, 10 rows), period MTD / YTD / Rolling 12 (default YTD). Current, preceding and year-ago dates, signed values, server growth (null shown as "Growth not available"), purchasing customers, attribution coverage line.
- **Products:** anchor, selling region/godown, four hierarchy ids and active-only now go to `ei_sales_mtd_product_page` with the server sort (value desc/asc, name); filter and sort refetch only the table (position cards are whole-business and not reloaded). Complete export from `ei_sales_mtd_product_export`.
- **History:** unchanged chart and views; server `scope_total` line (source groups, ambiguous groups, value, source-reported amount, billed packages); complete export with `p_export=true`.
- **Territory:** `ei_sales_territory`. Groups: assigned region, assigned godown, state/UT, district, area, debtor type (current valid active KYC); selling region and godown (transaction); product hierarchy, product, SKU; month. Periods MTD, YTD, rolling 12, custom (nothing is requested until both dates are valid). Filters: Region > assigned Godown > State > District (needs State, narrowed by the godown's coverage edges) > Area from the canonical lookups returned once per session; independent Debtor type; separate selling region/godown; product filters; active-only. Columns: sales value (signed), contribution, change and growth vs preceding and year ago (server values; nulls explicit), billed packages, ASP, purchasing customers, absolute value, actuals, observed days (Details on phones). Infinite scroll, sort, search; null-key "Unresolved" rows stay in scope. Collapsed "Attribution coverage and reconciliation" shows coverage percentages, every partition and residuals (0 = reconciled, null = unknown, non-zero shown signed).
- **Exceptions:** Eligibility and Activity filters, eligibility/activity counts under the filters, complete export (`p_export`), and an aggregate "Attribution exceptions" table from `ei_sales_territory` group `status` (CLASSIFIED omitted).
- **Data Health:** new first section "Attribution and classification coverage" (period selector, per-period coverage, partitions, residuals, partial-attribution note, facility-vs-eligible scope note); existing freshness, coverage and lazy facility sections unchanged. Coverage figures are never hardcoded.
- **Errors and bounds:** denied (42501) has no retry; invalid (22023) states the server message; timeout (57014) is reported with a retry and no limit change; export LIMIT_EXCEEDED produces no file and says to narrow; complete exports state scope, count, anchor, period, group, order and filters.

## Finance ageing basis (presentation and export metadata only)
"Ageing basis: Bill date" with the required tooltip (title and aria-label) appears in the ageing summary header (Debtors and Creditors), the classification analysis header, the ageing dialog note and the bill dialogs; the bill export context line states "Ageing basis: Bill date (original bill date, not payment due date)". `ageArgs`, `p_basis: "bill_date"`, bounds, RPCs and signed treatment are untouched (asserted in tests). No due-date selector.

## Exact client blobs for governed WP10 pins

- `public/shared/executive-mis-dashboard.html`: `9d1653f77b87df622295d3b1f2c7343fdc9aa830`
- `public/shared/js/executive-mis-dashboard.js`: `89df50b243eb8335dc6a1e3afb83201d7bf968ba`
- `public/shared/js/executive-intelligence-model.js`: `922952b769d33a9acb51e006e7507f7ea3a00b96`

WP10 pins are owner-governed and were not added; `wp10-g2-safeguards/source` therefore reports these three files as unpinned changes until pinned.

## Verification (local Chromium, synthetic fixtures)
- New `sales-performance-territory.test.mjs` (15), updated `sales-performance-r8` (27) and the affected EI/C1 suites. Full run of `scripts/mis-c1/*.test.mjs scripts/mis-g7-reporting/*.test.mjs`: 324 tests; every failure except nine WebKit cases (WebKit not installable here: download hosts return 403) was an expected wording/argument/export-scope change, corrected and re-run in targeted form (not a second full run).
- Pre-existing, unrelated: `scripts/wp09-protected-sw-pin.test.mjs` fails on unmodified main (`public/sw.js`).
- 320/390/768/1440: no horizontal overflow on Summary, Territory, Exceptions, Data Health; filter sheet fits. Screenshots: `sales-performance-r8/complete/`.
- Contract signatures checked against the final migrations (`20261130160810`, `20261130160821`) for Territory, Products page/export, History, Exceptions.

## Not done (genuine blockers)
- **Live RPC compatibility, latency and reconciliation:** this container has no Supabase session or credentials, so nothing was called against production. Run `scripts/mis-g7-reporting/sales-live-probe.mjs` with an existing signed-in session (read-only; prints status, latency, size, residuals and coverage) and review the authenticated preview: `node scripts/mis-c1/serve-ei-preview.mjs live`.
- **WebKit and hosted CI** are not evidenced here. No installed-PWA check.
- Fixture preview: `node scripts/mis-c1/serve-ei-preview.mjs fixture` (prints URLs). The cloud container's preview is not reachable by the owner; run it locally.
- Sales-only authorization is covered by the isolated server tests; no permission was changed.
