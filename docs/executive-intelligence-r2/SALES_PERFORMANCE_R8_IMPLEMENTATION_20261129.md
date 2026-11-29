# Sales Performance R8: Phases 1-3 implementation receipt (29 November 2026)

Client-only. Implements `SALES_PERFORMANCE_DESIGN_PLAN_20261129.md` (plan commit `d694b8b`) with the owner decisions O-1, O-2, O-3 and **O-6 (the monthly line chart is retained and refined, not replaced by columns)**. Phases 4 (server-assisted) and 5 (customer-attributed geography) are with the server team and are not part of this package. No server object, migration, RPC, permission, Electron build or Sales Viewer change.

## What changed
- **Six views in two groups.** Analyse: Summary, Products, History, Territory. Review: Exceptions, Data Health. Segmented control with group captions from 701px; below that, one selector button naming the current view and group, opening an accessible list sheet (listbox: arrows, Home/End, type-ahead, Enter/Space, Escape and Tab close it and return focus; 44px rows; backdrop and full-width bottom sheet on phones).
- **Routing.** `#sales/<view>` (pushState on a user choice, so Back and Forward move between views). Legacy routes still work: `#sales`, `#sales/overview`, `/mtd`, `/facility`, `/coverage` (the last two open their Data Health section). Unknown values fall back to Summary. The selected view, filters, search, sort, layout and per-view scroll survive switching views and lenses.
- **Scope chips and disclosure.** Every view shows its basis and active filters as removable chips. A filter a contract cannot honour is disclosed on that view ("... is set but cannot be applied here, so this view shows whole-business figures") and is never simulated in the browser. Products takes search only; Data Health takes the as-of date only; Exceptions has no Active-SKUs or product filter.
- **Toolbar.** Finance order: filter, sort, search, export. No empty toolbar card: views without search carry their icon controls on the scope row (wide) or selector row (narrow). Filter drawer grouped Period / Territory / Product; opening it focuses the sheet, never a date input.
- **Summary / Products.** Finance-style position cards (`#salesPos` mirrors the `#financeMetrics` rules). Summary: month to date, previous month with server delta, previous year (Unavailable, never zero), plus the trailing-months table; every other measure opens from Details in the existing in-page dialog. Products: latest day, month to date, average per sales day, products and SKUs sold; table keeps every column (secondary ones in Details). Basis wording kept verbatim.
- **History.** Group by (dimension) is separate from Layout (ranked, by month list, month grid); `p_group` is derived in one function (`historyGroupArg`). Product to SKU drill, sort, search, infinite paging, loaded-rows CSV kept. **Refined line chart:** built in JS at the container's pixel width (no viewBox scaling, 12px text), clipped container, labelled lakh/crore value axis with round ticks, no area fill, a disclosed non-zero baseline, hollow dashed partial month, unavailable or missing months as marked gaps (never zero), single observation, negatives, huge values and constant series handled, label thinning by real column width, compact Latest/Peak/Lowest tiles over complete months, and a text list of every month.
- **Territory (Phase A).** Region and selling-godown ranking on the installed `ei_sales_history` (own request slot), 1-12 months, Region to Godown drill, product-hierarchy cross-cut through the filters. The selling godown is distinguished from a customer's assigned godown. No share or growth, no geography selectors beyond Region and Godown; State, District, Area and Debtor Type wait for the customer-attribution contract. Coverage and balances are never used to allocate sales.
- **Exceptions.** Finance list pattern; Eligibility and Activity kept, secondary counts in Details.
- **Data Health.** One status line (what the server reports, no green signal) plus three sections: refresh status and freshness, daily coverage (14-day strip, grey means only "no difference reported"), facility reconciliation (requested only when opened). Every diagnostic kept; basis texts consolidated into one drawer with the original wording.
- **One scroll region per view:** the view body (wide) or the tab panel (phones); Products scrolls in its table shell like Finance. Debtor KYC header control untouched.

## Files
`public/shared/executive-mis-dashboard.html`, `public/shared/js/executive-mis-dashboard.js`, `public/shared/js/executive-intelligence-model.js` (pure rules: routes, filter support, grouping, axis, chart model); assets `executive-mis-dashboard.js?mis-c1=ei-r8-sales-1`, `executive-intelligence-model.js?ei-r8=4`; tests (`scripts/mis-g7-reporting/sales-performance-r8.test.mjs` new; existing EI/C1 suites updated for the new markup, intent kept; `scripts/mis-c1/mis-harness.mjs` gains `salesView()` and an optional `EI_TEST_TIMEOUT`); `scripts/wp10-g2-safeguards/ei-approved-delta.mjs` pins the five exact client blobs for branch `claude/intelligent-euler-9hsk7l`.

## Verification (this environment, Chromium, synthetic fixtures)
| Check | Result |
|---|---|
| New suite `sales-performance-r8` | 27 pass |
| `executive-intelligence`, `-live`, `-r5`, `-r5-maturity`, `-r5-visual`, `-r7-parity`, `-r8-n1` | all pass (45, 24, 18, 10, 6, 7, 15) |
| C1 (`executive-mis-c1`, launcher) | 50, 5 pass |
| Debtor KYC (Chromium) | all Chromium cases pass; the WebKit cases cannot run here (see blockers) |
| Static, dashboard, report, pipeline, R6 retirement, Finance ageing parity | all pass |
| WP10 `source` (exact client-blob guard), `guards` | 18, 1 pass |
| PEC protected-path, PWA cache, JIT, probe, model, VWL, R12, add-line guard; costing served-assets | all pass |
| Widths 320, 375, 390, 414, 768, 1440 | no horizontal page overflow and at most one vertical scroller for every view (new suite); chart marks stay inside the plot for normal, negative, single, huge and constant series |
| Contract signatures | every request sends only parameters of the installed function (parsed from the migration); only installed sales contract names are used |
| Access isolation | sales-only session sees six views, requests no executive contract and has no Debtor KYC control; executives keep it |

## Blockers and limits
- **WebKit not run locally.** The sandbox blocks the Playwright download hosts (`cdn.playwright.dev`, `playwright.download.prss.microsoft.com`). The PR's `EI reporting and C1 regression` workflow installs Chromium and WebKit; its result is the WebKit evidence.
- Hosted Netlify preview, installed-PWA and signed-in role checks are not done here; owner acceptance is pending. No merge, publication, Electron or Sales Viewer change.
- Phase 4 (share and growth, Products filters, totals, Exceptions filters, whole-result export) and Phase 5 (State, District, Area, Debtor Type) remain with the server team.

Evidence images: `sales-performance-r8/implementation/` (real client, 1440/768/390/320, nav sheet, filter sheet, scope disclosure); `tools/cap-implementation.mjs` reproduces them.
