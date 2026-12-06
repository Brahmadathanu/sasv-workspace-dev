# EI R8 — Sales History refinement and coordinated analytical visualisation: client implementation receipt (6 Dec 2026 IST)

Client only. No server object, SQL migration, Supabase, permission, `public/sw.js`, Costing/PEC, ETL, Electron or legacy Sales Viewer change. Draft PR, not merged, no protected-asset pin registered.

## Baseline
- Base: `origin/main` `f2ff51b5` (includes Portfolio and Finance balance direction, #570). Branch `claude/ei-r8-sales-history-refinement`, rebased onto that base; five conflicts in the dashboard files and four cache-assertion tests were resolved by keeping main's content and adding this package on top.
- The controlling History assignment document (`SALES_HISTORY_LOCAL_REFINEMENT_ASSIGNMENT_20261206.md`) is **not present in the repository**; the owner's pasted briefs and iterative local review directed the work. The Products Growth assignment was used as the delivery stand-in.

## Final accepted refinements (owner-reviewed locally on fixture and live previews)
- **History controls**: As of, Period and Group by in the same shared scope pill design as Products. Group by appears only on grouped views.
- **History navigation**: four named views in the Products tab-bar design — Monthly, Ranking, Month list, Heat map — plus a "Basis" dialog that holds the data-basis statement.
- **Compact figures bar** above the table (single row, four figures, information icons) so the table gets the space.
- **Monthly**: monthly ledger with in-row bars (replaces the column chart that duplicated Overview's month series): signed month-on-month only between adjacent complete valued months with a positive base; partial, unavailable and missing months are marked, never zero.
- **Ranking**: ranked totals by the chosen dimension; **Month list**: group × month rows; **Heat map**: module-teal scale for positives, amber for negatives, 90th-percentile cap with 10+ cells, legend and definition at the top, value / month-on-month switch, hatched not-zero for unavailable measures, partial months not shaded.
- **Row actions** move into a row-click dialog (a card on narrow screens) for History tables, following the Products convention.
- **Scope**: product/SKU scope is view-owned (cleared when leaving the view that set it); Products rows gain an explicit "Monthly history" action; the scope chip names the product.
- **Sales Summary**: the monthly line is replaced by a compact "Matched-period comparison" (current vs previous month vs year ago) with no persistent vertical scroll; the Summary history request was removed. **Overview** keeps its compact monthly trend line unchanged.
- Dead code removed: History column chart, top-five loader, review/comparison chart helpers on History. No request was added for visual variety; History uses `ei_sales_history` and `ei_sales_comparison` only.

## Cross-view visualisation decisions
Overview owns the trend line; Summary owns matched-period comparison; Products owns ranking/growth/portfolio views; History owns month-wise analysis (ledger, ranking, grid) without repeating a chart. Never imply complete coverage or global ranking from a loaded page: grids and rankings state "rows loaded on this page, not a ranking"; scope totals come from the server, not the page; no estimated history and no seasonality claim without enough complete months.

## Cache safety
Latest main used `ei-r8-shell-5` and `ei-r8=13`; local development used `shell-4`/`12` (lower). Advanced to the next unused values: **`executive-mis-dashboard.js?mis-c1=ei-r8-shell-6`** and **`executive-intelligence-model.js?ei-r8=14`**. Assertions updated in static, r5-visual, r5-maturity, r8-access and debtor-kyc tests (the PWA stale-cache test now also seeds `shell-5` and `ei-r8=13` as old entries). `public/sw.js` untouched.

## Changed paths
- `public/shared/executive-mis-dashboard.html`
- `public/shared/js/executive-intelligence-model.js`
- `public/shared/js/executive-mis-dashboard.js`
- `scripts/mis-c1/mis-harness.mjs`
- `scripts/mis-g7-reporting/capture-r5-final.mjs`
- `scripts/mis-g7-reporting/capture-sales-history.mjs`
- `scripts/mis-g7-reporting/executive-intelligence-debtor-kyc.test.mjs`
- `scripts/mis-g7-reporting/executive-intelligence-live.test.mjs`
- `scripts/mis-g7-reporting/executive-intelligence-r5-maturity.test.mjs`
- `scripts/mis-g7-reporting/executive-intelligence-r5-visual.test.mjs`
- `scripts/mis-g7-reporting/executive-intelligence-r8-access.test.mjs`
- `scripts/mis-g7-reporting/executive-intelligence-r8-n1.test.mjs`
- `scripts/mis-g7-reporting/executive-intelligence.test.mjs`
- `scripts/mis-g7-reporting/sales-history-r8.test.mjs`
- `scripts/mis-g7-reporting/sales-intelligence-analytics.test.mjs`
- `scripts/mis-g7-reporting/sales-performance-r8.test.mjs`
- `scripts/mis-g7-reporting/sales-summary-checkpoint.test.mjs`
- `scripts/mis-g7-reporting/static.test.mjs`
- Synthetic screenshots: `docs/executive-intelligence-r2/sales-history-implementation-20261206/` (14 PNG, fixture data only, no live business data).
- SQL migration CRLF-only working-copy differences were excluded.

## Regression results (local Windows host, Node 24.5, Chromium only; run serially)
- `node --test --test-concurrency=1 scripts/mis-g7-reporting/*.test.mjs`: **367 tests, 355 pass, 10 fail, 2 skipped.** No genuine failure.
- `node --test --test-concurrency=1 scripts/mis-c1/*.test.mjs`: **55 tests, 55 pass.**
- **Environment-related failures (9):** every `webkit:` Debtor KYC/Finance test — no WebKit binary on this host. **Pre-existing (1 file):** `ei-number-presentation.test.mjs` fails to load under this CRLF checkout; reproduced on clean main before this work. **Pre-existing skips (2).**
- Governance: `wp10-g2-safeguards/source` 18/20 — S4 reports the changed client files as unpinned (expected until the owner-governed exact-blob pin; no pin or exemption added here); `guards.test.mjs` cannot run (PostgreSQL unavailable, SKIPPED, not PASS).
- Covered by the suites: Overview and Summary; all three Products sub-views; History ledger, KPIs, ranking, month list and heat map; missing, unavailable and partial months, negative values and valid MoM; filters, sorting, pagination, drill-down via row dialog and exports; Finance balance direction; 1440/768/390/320 responsiveness without page overflow; visibility and geometry of navigation and interactive controls.
- **Not verified:** WebKit, hosted CI, live RPC beyond the owner's own previews (Territory/Exceptions dialogs were not checked on live data), real-device touch, installed PWA.

## Owner acceptance
Owner accepted the local fixture and live previews and instructed delivery on 6 Dec 2026 ("current local visual and analytical refinements are accepted").

## Protected asset blobs (`git hash-object`, LF-normalised, at the delivery head)
- `public/shared/executive-mis-dashboard.html` `c25492c19d79204186f159b8027bea8d985443a2`
- `public/shared/js/executive-mis-dashboard.js` `10bf010f2c4f83b9144c52c647c7604a58dc6375`
- `public/shared/js/executive-intelligence-model.js` `7d5d8301f9b00c5845309c55cf2696bc65b9fa92`
Not pinned in `ei-approved-delta.mjs`; registration is left to the reviewer.

## Outstanding limitations
Summary comparison bars remain blue (not teal); `salesLineChartHtml`/`paintLine` are unreferenced and kept; Territory and Exceptions row dialogs follow the shared convention only; the History assignment document is missing.
