# EI R8 — Exceptions investigation workspace and Data Health refinement: client implementation receipt (6 Dec 2026 IST)

Client only. No server object, SQL migration, database structure, Supabase, permission, ETL, Costing/PEC, `public/sw.js`, Electron or legacy Sales Viewer change. Exceptions and Data Health read only the existing contracts (`ei_sales_territory`, `ei_sales_exceptions`, `ei_sales_coverage`, `ei_sales_refresh_status`, `ei_facility_sales_scope`). Draft PR, not merged, no protected-asset pin registered.

## Baseline
- Branch `ei-r8-exceptions`, one fresh worktree from `origin/main` `95941643` (after #575). `origin/main` has since moved by documentation commits only (`c911a059`, the Data Health addendum); no client file changed on main, so the branch was rebased onto it without conflict.
- Controlling documents: `SALES_EXCEPTIONS_LOCAL_REFINEMENT_ASSIGNMENT_20261206.md` and `SALES_DATA_HEALTH_LOCAL_REFINEMENT_ADDENDUM_20261206.md`.

## Owner local acceptance
Both views were reviewed on the fixture and live local previews through several refinement rounds and then accepted by the owner ("Both Exceptions and Data Health implementations are now locally accepted", 6 Dec 2026). The authenticated live preview is the owner's own review surface; this receipt records only fixture evidence.

## Exceptions (functional and visual)
- **Five view tabs** in the History pattern (Material decline, Net returns, No recorded sales, Customer attribution, SKU register); short labels on one line at 320px. Each view has its own figures row in the approved KPI card anatomy (info buttons, Basis dialog) and its own register or visual.
- **Material decline**: complete product register from one verified complete `ei_sales_territory` set (matched year-ago MTD), signed monetary decline then percentage, current and year-ago sales, dates, deterministic order (amount, %, name; ties by name then key), client search, row dialog and routes to Territory, History and Products. Thresholds (initial defaults 20% AND INR 10,000, not targets) in a Thresholds dialog; changing them makes no request. Products that cannot be assessed (growth or change not valid) are listed with the reason in a dialog. The CSV exports only the verified complete candidate set with the same thresholds, search and order.
- **Net returns / SKU register**: server-filtered, paged, searchable register from `ei_sales_exceptions` with raw counts and states kept apart (net returns, offset by returns, zero-net other activity, missing measures, no recorded sales, positive activity); mix bars; inline magnitude bars; the quantity is labelled **Net billed packages** (a count of packs, never currency).
- **No recorded sales**: listed SKUs only; four-state key (no recorded rows, verified zero, unavailable, inactive/unlisted); route to Data Health coverage; no stock-out, demand or discontinuation inference.
- **Customer attribution**: four figures with mini bars, a partition bar by kind (identity, mapping, KYC classification), an unresolved-partition register and row dialog; KYC and Data Health links only where permitted. Unresolved sales stay inside the scope totals.
- Search and Export stay in place and are disabled where unused; one export per view; breakpoint changes re-render the register (a stale phone-card list is never kept on wide screens).
- Deep links preserved (`?review=`, `?activity=`, `?eligibility=`); the Management Alerts attribution check now opens Exceptions attribution.

## Data Health (functional and visual)
- Four view tabs (Daily coverage, Freshness, Attribution, Facility scope) with a one-line purpose, a one-line status ("Data through …", latest refresh job, flagged days, import coverage not verified), figures per view and Basis.
- **Daily coverage**: calendar strip of returned days coloured by the server reading, hatched cells for dates the server did not return (no observation, never zero or success), filter in the shared filter drawer (before the search field), date search, sorted register with a day dialog. One Export that always respects the filter and search, with the scope stated in the CSV; with no filter it is the original export of all returned days.
- **Freshness**: job-state and schedule-state chips kept apart (running, succeeded, failed, unavailable, inactive), load chronology of the recorded timestamps (order only), monthly and daily reported amounts with the signed difference, all original detail rows. A succeeded run or an older monthly aggregate is never called complete or defective.
- **Attribution and reconciliation**: all five coverage ratios, partition bar and register, one reconciliation line (residual 0 on all measures "for those measures only", or each non-zero or unknown measure named) with an All measures dialog; Scope details and Exceptions as buttons; period control in the scope bar.
- **Facility scope**: scope mix of voucher rows (disjoint scopes only), register with all measures and a row dialog; unresolved godown stays an independent diagnostic; no gap between facility and product totals is derived. Facility is requested only when its view is opened; the months control is in the scope bar.
- The page scrolls as one region with sticky table headers on normal screens; no health score or healthy/unhealthy status anywhere.

## Analytical safeguards
Complete-set rules (decline needs `ALL_FILTERED`, otherwise partial/unavailable and never an all-clear); unavailable and partial checks are explicit and independently retryable; counts of unlike units, SKUs, partitions and money are never added; not-assessed count now requires both a valid growth and a valid change (shared with Management Alerts); an undefined denominator is "Undefined", a missing count is never zero; export scope is always disclosed; no persistence, acknowledgement or write action.

## Server contract compatibility
No new RPC, parameter or contract. Request signatures of `ei_sales_exceptions` (p_anchor, region, godown, search, limit, offset, hierarchy ids, eligibility, activity, export), `ei_sales_territory` (group product / status, mtd, export), `ei_sales_coverage`, `ei_sales_refresh_status` and `ei_facility_sales_scope` are unchanged. The four review tile requests keep the user's date (so they share the cache with Summary and Alerts); only the paged SKU register reuses the date resolved by the first response.

## Cache safety
Main used `ei-r8-shell-10` and `ei-r8=17`; this package advances to **`executive-mis-dashboard.js?mis-c1=ei-r8-shell-11`** and **`executive-intelligence-model.js?ei-r8=18`**. Assertions updated in `static`, `r5-maturity`, `r5-visual`, `r8-access` and `debtor-kyc` (the PWA stale-cache test seeds shell-10 / model 17 as old entries). `public/sw.js` untouched.

## Changed paths
- `public/shared/executive-mis-dashboard.html`, `public/shared/js/executive-intelligence-model.js`, `public/shared/js/executive-mis-dashboard.js`
- Test infrastructure: `scripts/mis-c1/mis-harness.mjs` (richer synthetic returns / no-sales SKU sets and an 11-day coverage window with gaps; `window.__mis.fixtures` exposed; Data Health view helper)
- New tests: `ei-exceptions-workspace.test.mjs` (12), `ei-data-health.test.mjs` (14); new `capture-exceptions-data-health.mjs`
- Updated tests: `ei-scope-territory`, `executive-intelligence`, `-live`, `-r5`, `-r5-maturity`, `-r5-visual`, `-r7-parity`, `-r8-access`, `-debtor-kyc`, `sales-history-corrections`, `sales-intelligence-analytics`, `sales-performance-r8`, `sales-performance-territory`, `static`
- Synthetic screenshots: `docs/executive-intelligence-r2/exceptions-data-health-20261206/` (28 PNG, fixture data only, 1440, 768, 390 and 320 widths)
- Excluded and restored: SQL migration CRLF-only working-copy differences and test-regenerated `WP10_G2_EVIDENCE` files.

## Regression results (local Windows host, Node 24.5, Chromium only; run serially)
- `node --test --test-concurrency=1 scripts/mis-g7-reporting/*.test.mjs`: 422 tests, 410 pass, 2 skipped, 10 fail: the nine `webkit:` tests (no WebKit binary) and the pre-existing `ei-number-presentation.test.mjs` (CRLF checkout); all ten reproduce on the unmodified base.
- `node --test --test-concurrency=1 scripts/mis-c1/*.test.mjs`: 55/55 pass.
- `node --test scripts/wp10-g2-safeguards/*.test.mjs`: 210/220; the ten failures are identical to the base (S4 reports changed client files as unpinned, expected until the owner-governed exact-blob pin; PostgreSQL-dependent files cannot run).
- **Not verified:** WebKit, hosted CI, live RPC data beyond the owner's previews, real-device touch, installed PWA.

## Protected asset blobs (`git hash-object`, LF-normalised, at the delivery head)
- `public/shared/executive-mis-dashboard.html` `ec995b7de53ecf371ad6e7dd825ea5c789d81649`
- `public/shared/js/executive-mis-dashboard.js` `60d117efa47b9674723dd7a172d4a586e00e9e2e`
- `public/shared/js/executive-intelligence-model.js` `2239bf2596724f5378aae8a8298ed7e445689569`
Not pinned in `ei-approved-delta.mjs`; registration is left to the reviewer.

## Outstanding limitations
- Eligibility is from the current SKU master, not what was listed historically; "no recorded sales" is not a verified zero.
- The attribution contract reports partitions, not debtors; no debtor-level detail is shown.
- Data Health counts (calendar, flagged days) are for the returned window only; dates the server did not return are shown as no observation, not interpreted.
- The fixture holds a small decline set (34 products) and 11 coverage days, so large-scope behaviour is covered only by tests with crafted responses.

## Independent integration corrections
Reject all incomplete SKU exports (including default server order) and no-mapped-data exports; withhold decline and SKU headline figures on NO_MAPPED_DATA; avoid a no-flagged-days claim on unavailable or empty coverage; exclude unknown eligibility from inactive/unlisted counts and disclose it separately. No design or server changes. Added static regression guards. Shell-12/model18 (model unchanged); final blobs HTML `c488c8a46c5a55fb0a82b5d0f7e1784900d3a486`, JS `147e6f0f554b9dfd76427ddeaf75db7bbb5b1e6a`, model `2239bf2596724f5378aae8a8298ed7e445689569`. Earlier hashes refer to original delivery. New checks require hosted CI; independent local execution not performed.

## Hosted regression correction
At integration head 5be1cc904b016281cfd4c7c2051e1128be4a53e8, EI/C1 run 47687636028 reported 500/501 passing, with the only failure a stale source assertion in ei-number-presentation.test.mjs referring to removed Territory renderer syntax. Replaced with scoped assertions for the actual Territory register and detail currency paths; normalised CRLF in test source reads to fix Windows test loading. No application assets or pins changed. Final hosted verification required.
