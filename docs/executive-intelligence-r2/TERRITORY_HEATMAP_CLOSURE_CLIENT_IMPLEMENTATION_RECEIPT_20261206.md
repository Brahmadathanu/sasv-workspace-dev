# EI R8 — Territory revamp and History heat map closure: client implementation receipt (6 Dec 2026 IST)

Client only. No server object, SQL migration, Supabase, permission, `public/sw.js`, Costing/PEC, ETL, Electron or legacy Sales Viewer change. Territory reads only the existing `ei_sales_territory` contract. Draft PR, not merged, no protected-asset pin registered.

## Baseline
- Base: `origin/main` `05eacd23` (includes #574 and every earlier EI R8 refinement). Branch `claude/ei-r8-territory-heatmap-closure`, one fresh worktree.
- Exceptions and Data Health were not refined (only their shared helpers are reused).

## Owner-accepted refinements (reviewed on fixture and live previews; "Yes, accepted", 6 Dec 2026)
### History
- **Heat map toolbar**: one row — value / MoM selector, information button, colour ramp with end values (capped end marked), three markers (zero, missing, not returned) and the loaded-row count. The long explanation moved to an information dialog; the Basis dialog is unchanged. Computation (values, 90th-percentile cap, zero and missing distinction, partial month, MoM eligibility) is untouched.
- **Matrix**: separated rounded cells, frozen name column and month headers, two-line clamp with the full name on hover, edge shadow and a "scroll" hint only while it overflows; on phones it opens at the latest months.
- **One scroller in every view** (Monthly, Ranking, Month list, Heat map): on normal screens the History body is pinned (the Products mode) and the table scrolls with a sticky header; phones and very short windows scroll the page and the matrix only sideways.

### Territory (rebuilt on the Products anatomy)
- **Navigator**: one button names the view and level (for example "Customer territory › State / UT") and opens one grouped menu of all 15 groupings (Customer territory, Selling location, Product, Monthly); arrow keys, Escape, outside click, bottom sheet on phones. Scope row keeps As of, Period, Compare with (+ From/To).
- **Drill-down**: the territory name is the one drill action (title names the next level); a row click opens the details dialog; Back and a path (All … › row › level) appear after a drill and clear when the level is picked by hand. Selling-location and assigned-territory filters stay independent; a row the lookups cannot place is never opened through a partial chain.
- **Tiles**: Sales value (growth mark, percentage and signed change), Leading row with share, Largest gain, Purchasing customers (scope figure from the server; never summed across rows).
- **Attribution**: the coverage warning is a badge on the Attribution button (dialog holds coverage and reconciliation); unresolved sales stay as their own register row and in every total.
- **Register**: name, Sales value, Share of sales, Growth (signed change beneath), Performance, Purchasing customers, with secondary measures in the row dialog (and as columns on very wide screens). Server order for value and name; Largest gain/decline and Highest/Lowest growth use the verified complete set and the CSV follows the same order.
- **Performance evaluation** (`terrPerfKey` / `terrPerfCounts` in the model): ahead of scope (grew at least as fast as the whole scope), behind scope (grew more slowly), declining, not comparable, unresolved (not rated). Viewing rule, not a target. Pills show counts from the complete set and filter the register, the scope chip and the export (new `Performance vs scope` column).
- **Complete-set rules**: leader from a server-ranked request ignoring the search; gain, declines and counts only from a verified complete set, otherwise "Not available for this scope"; the as-of date resolved by the first request is pinned for the rest.
- Removed: current-versus-comparison bar chart (duplicated the register), the visible basis paragraphs (now in the Basis dialog), the old Group by drop-down and attribution strip.

## Cache safety
Main used `ei-r8-shell-8` and `ei-r8=15`; this package advances to **`executive-mis-dashboard.js?mis-c1=ei-r8-shell-9`** and **`executive-intelligence-model.js?ei-r8=16`** (model changed: performance rules). Assertions updated in `static`, `r5-visual`, `r5-maturity`, `r8-access` and `debtor-kyc` (the PWA stale-cache test seeds shell-8 / model 15 as old entries). `public/sw.js` untouched.

## Changed paths
- `public/shared/executive-mis-dashboard.html`, `public/shared/js/executive-intelligence-model.js`, `public/shared/js/executive-mis-dashboard.js`
- New: `scripts/mis-g7-reporting/ei-territory-closure.test.mjs` (18 tests: request set, incomplete sets, drill path, navigator menu, performance pills and export, growth orders, layouts 320–1440 and a 560px-tall window, History scrollers, heat map at 320px, model rules), `scripts/mis-g7-reporting/capture-territory-closure.mjs`
- Updated tests: `executive-intelligence.test`, `executive-intelligence-live.test`, `executive-intelligence-r5-maturity.test`, `executive-intelligence-r5-visual.test`, `executive-intelligence-r8-access.test`, `executive-intelligence-debtor-kyc.test`, `sales-history-corrections.test`, `sales-intelligence-analytics.test`, `sales-performance-r8.test`, `sales-performance-territory.test`, `static.test`
- Synthetic screenshots: `docs/executive-intelligence-r2/territory-heatmap-closure-20261206/` (16 PNG, fixture data only, no live business data)
- SQL migration CRLF-only working-copy differences and test-regenerated `WP10_G2_EVIDENCE` files were excluded and restored.

## Regression results (local Windows host, Node 24.5, Chromium only; run serially)
- `node --test --test-concurrency=1 scripts/mis-g7-reporting/*.test.mjs`: 404 tests, 389 pass, 2 skipped; the failures were the nine `webkit:` tests (no WebKit binary), the pre-existing `ei-number-presentation.test.mjs` load failure (CRLF checkout, reproduced on the unmodified History branch) and four caused by this package — the R5 token CSS test, the static typography test, the R7 module-wide 12px test (one 10px badge size) and the R5 maturity History-scroller expectation. The badge now uses the typography token and the maturity test now expects the table to be the History scroller; `executive-intelligence-r5`, `-r5-maturity`, `-r7-parity`, `-live` and `static` were re-run and pass.
- `node --test --test-concurrency=1 scripts/mis-c1/*.test.mjs`: 55/55 pass.
- `node --test scripts/wp10-g2-safeguards/*.test.mjs`: 210/220; the ten failures are identical to the unmodified History branch (S4 reports changed client files as unpinned, expected until the owner-governed exact-blob pin; PostgreSQL-dependent files cannot run).
- Related suites re-run after the final change set: `ei-territory-closure` 18, `sales-performance-r8` 28, `sales-performance-territory` 14, `sales-intelligence-analytics` 20, `sales-history-corrections` 10, `executive-intelligence` 44, `executive-intelligence-live` 24, `sales-portfolio-finance-direction` 16, `ei-scope-territory` 10, `sales-products-growth-refinement` 8, `sales-shell-products` 22, `sales-summary-checkpoint` 10, `ei-presentation-browser` 7 — all pass.
- **Not verified:** WebKit, hosted CI, live RPC data beyond the owner's own previews, real-device touch, installed PWA.

## Protected asset blobs (`git hash-object`, LF-normalised, at the delivery head)
- `public/shared/executive-mis-dashboard.html` `9da291ef5b5927101d4df9bdfa1af82df762cc94`
- `public/shared/js/executive-mis-dashboard.js` `45dc9f27b5fef8de07299e28e7c7d649d5f6f573`
- `public/shared/js/executive-intelligence-model.js` `561d22894822e0987f3b356366e9b8e8abc325a1`
Not pinned in `ei-approved-delta.mjs`; registration is left to the reviewer.

## Outstanding limitations
Performance ratings use the server's growth for the whole scope as the yardstick (no target data exists); counts, leaders and gains need a complete set under the export cap, otherwise they are withheld; the fixture holds three Territory rows, so large-scope behaviour was exercised only through tests with crafted responses.

## Independent integration correction
Owner authorised analytical closure. Non-declining rows with unavailable scope growth are Not comparable, not ahead; their own Growth remains available. Declining remains an independent negative-growth classification. With a valid scope benchmark, unchanged sales meet a zero floor when the scope is flat or declining, but are behind positive scope growth. All Territory CSV exports now require the complete set, including default server-sorted exports. Added regression coverage for unknown and zero benchmarks and incomplete default export. Cache shell-10/model17; final protected blobs: HTML `bb1a6f0a20559176c705c244a15d3637f607fc10`, JS `baaa7eb2c0f7f274567f94fd3a03aef0bc9f222f`, model `fbcbdfeb3148b071c079a31b41c17322ed33e10a`. Prior hashes above describe the original delivery. Reviewer has not run the new tests locally; hosted CI is required. No server or other lens changes.
