# Sales Performance → Products: design and implementation plan (2 Dec 2026 IST)

PLAN ONLY. No application code, migration, Supabase object, asset pin or service worker was changed. Controlling assignment: `SALES_PRODUCTS_CLAUDE_PLANNING_ASSIGNMENT_20261202.md`; governance: `CLAUDE_PACKAGING_AND_CREDIT_GOVERNANCE.md`.

## 0. Baseline and evidence status

| Item | Fact |
|---|---|
| Repository / base | `Brahmadathanu/sasv-workspace-dev`, `origin/main` = `001dfd91f6c94bde9f0856ec865374b33d1170e5` (docs: owner-approved Products planning assignment), fetched 2 Dec 2026. |
| Branch | Cloud session branch `claude/zen-lovelace-e6fog6` (the session's mandated push branch). The assignment's suggested `claude/ei-r8-products-plan-20261202` was not created, to avoid a parallel branch. Head SHA is in the delivery message. |
| Housekeeping | `EI_REPOSITORY_HOUSEKEEPING_RECEIPT_20261202.md` does **not** exist on main yet. Codex housekeeping runs in parallel; **the baseline must be reconciled with its final checkpoint before any implementation is authorised.** Nothing here touches other branches or worktrees. |
| Preview worktree `D:\claude-sessions\sasv-wt-ei-r8-preview` | **Not verifiable.** This is a Linux cloud container (`git worktree list` shows only `/home/user/sasv-workspace-dev`). Its branch, dirtiness and scripts could not be inspected and nothing was touched. The preview scripts themselves exist on main: `node scripts/mis-c1/serve-ei-preview.mjs fixture` (default 5181) / `live` (5180). Verify the D: worktree locally before implementation; if dirty, use a separate clean worktree. |
| Working copy | Four unrelated modified `supabase/migrations/2026111*_pec_*.sql` files were present and were left untouched; only the new docs paths are committed. |
| Evidence type | **Local fixture only** (synthetic Supabase fixture, Chromium). No live RPC, authenticated preview, WebKit, hosted CI or installed-PWA check was performed. No credentials used. |
| Not re-measured | Stock & Purchase Explorer was not re-rendered this session; its alignment with the EI shell is as recorded in `R8_LIVE_REFINEMENT.md` (R8.1, 27 Nov). Finance patterns were taken from current source. |

## 1. Inventory of the current Products view (verified from source)

Source: `public/shared/js/executive-mis-dashboard.js` (5,673 lines), `executive-intelligence-model.js`, `executive-mis-dashboard.html`.

| Area | Current behaviour |
|---|---|
| Shell | Lens tabs (Overview … Management Alerts) → Sales six-view segmented control (ANALYSE: Summary, Products, History, Territory; REVIEW: Exceptions, Data Health; phones: one selector sheet) → filter/sort icons → scope chip row → view body. `#sales/products`. **There is no global sidebar in EI.** |
| Analysis | Collapsed "Product performance analysis" (`SX.pa`, slot `pq`): Level, Analysis period, Rank by, Rows, Compare with, Growth/Share thresholds; one complete `ei_sales_territory` request (`limit 200, exportAll`) when opened; bars, quadrant (`quadrantModel`, defaults growth ≥ 0 %, share ≥ 2 %), row drill to Territory (`paDrill`). |
| Position cards | `v_ei_sales_mtd_summary` (whole business, latest mapped day, **never** follows filters/anchor): latest day, month to date, average per sales day, products/SKUs sold, plus a "Basis and definitions" disclosure. |
| Register | `ei_sales_mtd_product_page` (MTD only): Product, SKUs, MTD billed sales, MTD actual units, MTD billed units, latest-day sales/units, average per product sales day, Details dialog. Server sort (Highest value, Lowest value, Name), search, infinite scroll (25/page), phone record cards. |
| Filters | As-of date, selling region, selling godown, four hierarchy ids, active-only (shared Sales filter drawer, `SALES_FILTER_SUPPORT.products`); product/SKU filter is disclosed as not applicable. |
| Export | `ei_sales_mtd_product_export` complete, same args/order; states LIMIT_EXCEEDED, timeout, denied. |
| Reused components | `metric()` position cards, `sd-panel` + `kpi-info-btn` info popovers (hover/focus/tap pin, Escape/outside close), `sx-chip` scope chips, `sx-seg`/`sx-tab`, `ei-toolbar`/`ei-searchbox`, `ei-rc` record cards, `sx-detail-btn` + Details dialog, `sxState`/`sxCached`/`beginRequest` (stale-response and de-dup), `exportCompleteScopeLine`. |
| Computed style (fixture, 1440) | Body Inter / `rgb(244,247,248)`; table th 12 px `rgb(107,124,128)`, td 13 px, padding 9×10; metric card radius 8 px on tinted surface. |

**The two scopes (the defect to resolve).** The four cards describe the whole business at the latest mapped day; the register and the analysis follow As-of, region, godown, hierarchy and active-only. A filtered register under unfiltered headline cards is misleading (see `before-products-1440.png`: cards show ₹1,13,24,986.78 / 409 products regardless of filters).

## 2. Design

### 2.1 Scope decision (recommended)

**One scope per Products view.** Every KPI, register row, side panel and export is computed for the same **period + as-of date + comparison + filters**. The whole-business latest-day position stays where it already is accepted (Summary hero, Overview). Products no longer shows whole-business cards. When no filter is set, MTD and latest anchor, the scoped figures *are* the whole-business figures (exact `p_group=all`), so nothing is lost for the default case. Scope is always stated in the chip row with server-returned date spans (never fixed dates).

### 2.2 Information hierarchy (top to bottom)

1. Existing Sales six-view control (unchanged).
2. **Scope row** (existing `sx-chip` grammar, as on Summary): `As of [date]` · `Period [MTD ▾]` · `Compare [Last year ▾]` (Growth/Portfolio only) · removable filter chips · Reset all; Filter and Sort icons at right (existing).
3. **Mode selector** — Sales | Growth | Portfolio, mutually exclusive. *Sidebar adaptation:* ≥1100 px an EI-scoped left rail **inside the Products body** (3 buttons, each name + one muted line: "What was sold", "Change vs last year", "Who carries the sales"); <1100 px the existing `sx-seg` segmented control with three equal segments (fits 320 px). Global navigation and the accepted shell are not changed (a true global sidebar would be a separate approval).
4. **KPI strip** — 4 `ei-metric` cards (2×2 on phones), each with an info icon. No large headings, no how-to panel.
5. **Toolbar** — Filter, Sort, Search, Export (existing order). Sort and Search sit with the register.
6. **Register** (prominent, main column) with row count footer, infinite scroll, one logical scroll region.
7. **Contextual side panels** — ≥1280 px right column (≈300 px, two `sd-panel`s, no inner scrollbar); <1280 px a collapsed `details` below the register (collapsed by default on phones).

### 2.3 Per-mode specification

Group by: **Product** (default) | **SKU** (small select beside Sort; Territory groups `product`/`sku`). Hierarchy grouping stays in Summary/Territory.

| | Sales | Growth | Portfolio |
|---|---|---|---|
| Purpose | What was sold | Change against a matched earlier period | Who carries the sales |
| KPI 1 | Sales value (scope, signed) | Sales value (scope) | Top 5 share (sum of server contribution %) |
| KPI 2 | Products with sales (`total` of the group request; label "SKUs with sales" under SKU) | Change vs compared period (signed delta + %, `group=all` server fields) | Products making up 80 % of sales (from running total) |
| KPI 3 | Billed packages (sub: actual packages) | Growing / Declining / Not comparable counts | Larger share, growing (count) |
| KPI 4 | Average selling value per billed package (only if net billed packages > 0, else "Not available") | Largest gain (name + signed value) | Smaller share, declining (count) |
| Columns (desktop) | Product · Sales value · Contribution · Billed packages · Actual packages · Avg value per package · Purchasing customers · Details | Product · Sales value · Compared value · Change · Growth % · Status · Details | Product · Sales value · Contribution · Running total · Growth % · Group · Details |
| Details dialog | absolute billed value, observed days, analytical rows, both comparison bases, "Open in Territory" | contribution, other basis, packages | packages, ASP, both bases |
| Phone card | title + Sales value; chips: Contribution, Billed pkgs | title + Sales value; chips: Change, Growth | title + Sales value; chips: Contribution, Group |
| Side panel 1 | Leading products (top 5 by value, bar) | Largest gains (top 4) | Growth and share (four boxes: Larger/Smaller share × growing/declining) |
| Side panel 2 | Contribution note (top-5 share) | Largest declines | Concentration note |
| Default sort | Highest value | Highest value | Highest value |
| Extra sorts | Lowest value, Name | + Largest gain, Largest decline, Highest growth % | Highest value only plus Name (running total is only meaningful by value) |

Rules shared by all modes:
- **Default period MTD**, as-of = latest mapped day, **default comparison Last year** (year-ago, matching Summary). Period options: Month to date, Year to date, Rolling 12 months (custom not offered here). Compare options: Last year / Previous period (`CMP_OPTIONS`).
- **Growth status** (server growth only): Growing (> 0 %), Declining (< 0 %), No change (= 0 %), **Not comparable** (null growth: no positive baseline or missing observation — never shown as 0 %). Larger/Smaller share and growing/declining use the existing `quadrantModel` thresholds (share ≥ 2 %, growth ≥ 0 %), adjustable only in the Growth-and-share panel's info popover; no "gain share" label.
- **Null vs zero:** null measure → "Not recorded" (counts) / "Not available" (ratios) / "Not comparable" (growth); zero stays "0". Signed net is preserved (returns reduce value; negative contribution shown with sign). Actual vs billed packages are separate columns; packages are not physical volume across pack sizes.
- **Unresolved row** (null key): shown as "Not assigned to a product", included in totals, excluded from ranking, quadrants and extremes with a count, as today.
- **Search** narrows register rows and count only (server `p_search`); KPIs and panels keep the pre-search scope (Territory contract) and say so ("Figures above ignore the search").
- **Running total** = cumulative sum of the server's `contribution_pct` over the loaded value-descending prefix (exact for any prefix); hidden under other sorts.
- **Complete-set rule:** counts of growing/declining, largest gain/decline, quadrants, 80 % concentration and every growth sort/rank require the complete filtered set (`export_scope = ALL_FILTERED`, `rows.length = total`, `isCompleteSet`). Until then the figure shows a skeleton; page-only rankings are never presented as global. If the set exceeds the 20,000 cap or times out: "Not available for this scope — narrow the filters" (no estimate, no auto-retry).
- **Pagination:** 50 rows per page, infinite scroll (Territory pattern); the resolved `anchor` from the first response is pinned for later pages; filter/sort/search/period change resets to page 1 and aborts stale chunks (existing tokens).
- **Drill/return:** row → Details; "Open in Territory" uses the existing `paDrill` patch; hash routing (`#sales/products`, optional `?mode=growth|portfolio`) and `SX` state restore filters, mode, sort, search and scroll on return.

### 2.4 Export semantics

One button **Export CSV** (label notes the mode on tooltip). It calls the same RPC and args as the visible register with `p_export=true` — same group, period, anchor (pinned), filters, search, sort — and writes the **visible mode's columns in the visible order**. Growth-only sorts re-apply the same client comparator to the complete set, so file order equals screen order. CSV header lines (existing `exportCompleteScopeLine`): mode, period with current/preceding/year-ago spans, anchor, group, comparison basis, filters, search, sort, row count/total, signed-net and null wording. States: LIMIT_EXCEEDED (no file; narrow), timeout (no file; no retry), denied, empty, unexpected response.

### 2.5 Information-icon copy (plain words; technical detail in the popover, existing `kpi-info-btn`)

| Item | Text |
|---|---|
| Sales value | Billed sales after returns, for the selected period and filters. Returns reduce it, so it can be lower than gross billing. |
| Products with sales | Products that have at least one sales entry in this period and scope. A product with only returns is still counted. |
| Billed / Actual packages | Billed packages are what was invoiced; actual packages are what was supplied. They can differ. Packages of different pack sizes are not the same physical volume. |
| Average selling value | Sales value ÷ net billed packages. Shown only when net billed packages are above zero. |
| Contribution | This row's share of the total sales value in the same scope, before any search. Returns can make it negative. |
| Compared value / Change / Growth % | Same dates one year earlier (or the period just before). Growth needs a positive earlier value; otherwise it is shown as Not comparable, not zero. |
| Status | Growing, Declining, No change, or Not comparable (earlier period missing or zero/negative). |
| Running total | Share carried by this product and all higher-selling products above it. Shown when sorted by highest value. |
| Larger/Smaller share, growing/declining | Larger share = at least 2 % of sales; growing = growth of 0 % or more. These are viewing settings, not targets. |
| Period / As of | Month to date starts on the 1st of the as-of month; the as-of date is the latest mapped sales day unless you choose another. Today's date is not used. |
| Scope note | Figures follow the selling region, godown, product group and active-SKU filters shown. Selling location is where the sale was made, not the customer's assigned region. |

### 2.6 Responsive behaviour

| Width | Behaviour |
|---|---|
| 1440 | Rail + chips + 4 KPI cards + register + right panels (≈300 px); fits one screen at 1440×900 for 10 rows. |
| 768 | Segmented selector; KPI 4-up or 2×2; register full width; panels in collapsed `details`; low-priority columns move into Details. |
| 390 | Segmented selector full width, 2×2 KPIs, record cards (no table), icon-only Filter/Sort/Export, panels collapsed. |
| 320 | Same as 390; chips wrap; no horizontal page scroll; 24 px minimum info targets. |

Interaction: info popovers hover/focus/tap-pin, Escape/outside dismiss, accessible names; selector is a `tablist`/segmented control (roving tabindex, arrows) with `aria-controls` the register; touch targets ≥ 24 px (44 px rows on sheets).

## 3. Visual evidence (synthetic fixture, real EI theme)

`sales-products-design-20261202/` — **Before** (actual client, fixture): `before-products-{1440,768,390,320}.png`. **Proposed** (disposable prototype injected into the real fixture page so fonts, tokens and components are the real ones; labelled "SYNTHETIC PROTOTYPE"): `proto-sales-{1440,390}.png`, `proto-growth-{1440,768,390,320}.png`, `proto-portfolio-{1440,390}.png`. Generator: `prototype-disposable.mjs.txt` (not application code; run with the harness).

Annotation legend (regions in `proto-*-1440.png`, left to right / top to bottom): **A** Sales view control (unchanged) · **B** scope row with chips · **C** mode rail · **D** KPI strip (info icons) · **E** toolbar · **F** register · **G** side panels. Labels are described here, not burned into the images.

Prototype limits (it is a layout study, not the implementation): figures are illustrative and not reconciled; the toolbar row is drawn inside the prototype (the real build reuses the existing Filter/Sort icons and scope row and does not duplicate them); the shell's own Filter/Sort row remains visible above the banner; bars are simplified; Details button visibility follows the existing table CSS. Horizontal overflow was checked programmatically at all prototype widths (none). The prototype at 320 px only shows Growth; Sales/Portfolio at 390 shown.

## 4. Contract assessment

No server change is needed. All figures come from existing contracts (`SALES_PERFORMANCE_SERVER_CONTRACT_20261130.md`, verified against client request builders).

| Need | RPC | Params | Fields used | Scope / denominator | Null vs zero | Sort / page | Export |
|---|---|---|---|---|---|---|---|
| Scoped totals and comparison | `ei_sales_territory` | `p_group=all`, `p_period`, `p_to` (anchor), `p_filters` {selling_region, selling_godown, category…, active_only}, `p_limit=1` | `periods[CURRENT/PRECEDING/YEAR_AGO].selection` measures, `rows[0]` deltas/growth, ASP | Matched dates; contribution base = positive current eligible-scope signed value | null = no observations; growth needs positive baseline | n/a | n/a |
| Register (all modes) | `ei_sales_territory` | `p_group=product\|sku`, same period/filters, `p_sort=value_desc\|value_asc\|key`, `p_search`, `p_limit` ≤ 200 (use 50), `p_offset` ≤ 20,000 | row `current/preceding/year_ago` measures, `contribution_pct`, `*_delta`, `*_growth_pct`, `asp_*`, `total`, `has_more`, `anchor` | per row; unresolved null key kept | as above | server sorts value/key only; **no growth sort** | `p_export=true`, ≤ 20,000, `ALL_FILTERED` or `LIMIT_EXCEEDED` |
| Complete set (lazy) | same, `p_export=true`, `p_limit` omitted | same filters/search | all of the above | one statement snapshot | as above | client comparator on complete set | — |
| Permissions | Sales authorisation; denied = 42501 (no retry); invalid = 22023 (server message); timeout 57014 (retry button, no automatic retry, limits unchanged) | | | | | | |

Existing product page/export (`ei_sales_mtd_product_page` / `_export`) remain installed and untouched. They cannot serve the plan because they are MTD-only, have no comparison or contribution and no SKU grouping. Under the recommended source (D1) the client stops calling them from Products; `v_ei_sales_mtd_summary` stops being used on Products (still used elsewhere — to be confirmed by a reference audit before removing any code).

**Gaps and practical alternatives (no server work requested):**
- G1. No server growth/contribution-rank sort → client sort on the complete set, gated and labelled (above). Contribution order equals value order, so "Largest share" is a server value sort.
- G2. No scoped distinct SKU count in `group=all` → SKU count appears only as the register total under Group by SKU; the "SKUs sold" card and per-product `sku_count`, latest-day and average-per-sales-day columns of the old register are not carried over (see D2).
- G3. `total` as a "products with sales" count: ChatGPT should confirm it counts groups with matched entries (including net-zero/negative) before the label is finalised.
- G4. Filtered requests/exports run the exact legacy reader: warm MTD ≈ 1–1.4 s, annual ≈ 5–8 s, **not certified**. Filtered YTD/Rolling and complete-set loads may hit the 8 s deadline; the design shows explicit timeout states and does not extend timeouts, approximate or retry.

## 5. Request sequencing, cache and performance

Default entry to Products (MTD, latest anchor, no filters): (1) `group=all` → KPIs, (2) `group=product` page 1 (50) → register, (3) wide screens only: `group=product` limit 5 value_desc for the panel (cached; skipped when register is already value-desc page 1). Strictly sequential through `sxCached`/`beginRequest`; identical argument sets share one cache entry. Complete set is **lazy**: only when Growth KPIs 3–4, a growth sort, Portfolio KPIs/panels or Export need it, one request per scope key. Mode switches reuse cached results; period/filter changes refetch only what depends on them. Expected default load: 3 requests, all inside the accepted unfiltered ceilings (2 s MTD, 5 s annual, 8 s deadline); no change to the accepted 21 shapes / 63 requests except the Products entry shapes, which add to the probe list for re-verification.

States to implement and test: loading skeleton per card/register, empty (no mapped data / no rows / no search match), partial (complete set pending or unavailable), denied (no retry), invalid, timeout (manual Retry only), LIMIT_EXCEEDED, export timeout, stale response ignored.

## 6. Implementation package (for later authorisation; not started)

**Files:** `public/shared/executive-mis-dashboard.html` (rail/KPI/panel CSS, reusing tokens), `public/shared/js/executive-mis-dashboard.js` (Products shell, `SX.prod` mode/group/period/cmp/search, SX_CALLS slots `pscope`, `ppage`, `ppanel`, `pcomplete`, renderers, export spec `prod`; remove the old analysis shell, whole-business cards and `LISTS.sales` page path only after a reference audit), `public/shared/js/executive-intelligence-model.js` (pure helpers: mode columns, growth status, running total, complete-set sorts, route parsing), `scripts/mis-c1/ei-debtor-fixture.mjs`/`mis-harness.mjs` (fixture handlers for the new request shapes), tests, evidence capture script. No server, migration, Supabase, PWA asset, `sw.js`, Electron, Costing/PEC or other-lens changes.

**Protected paths / WP10:** the three client files change, so their new blobs need owner-governed exact WP10 pins (`scripts/wp10-g2-safeguards/ei-approved-delta.mjs`); the receipt must list exact blobs; no weakened guard, no broad exemption. Bump asset query strings.

**Tests:** new `sales-products-r8.test.mjs` plus updated `executive-mis-c1`, `sales-performance-r8`, `sales-summary-checkpoint`, `sales-performance-territory` expectations (intent kept, no weakening): request arguments per mode/period/group/filters; exact sequence and counts; scoped KPIs equal `group=all`; search ignores KPIs; growth sort only on complete set; stale-response; no automatic retry on 57014; export args/columns/order parity per mode incl. LIMIT_EXCEEDED, timeout, denied; null semantics ("Not recorded/Not available/Not comparable", never 0); signed negatives; unresolved row; role isolation (sales-only sees Products, no executive requests); keyboard (selector arrows, info popovers Escape/outside), touch; 320/390/768/1440 no horizontal overflow and ≤ 1 vertical scroller; Summary and the other five views and other lenses regression-unchanged. Run the consolidated suites once on Chromium and WebKit (WebKit via hosted CI; not installable in this sandbox), targeted reruns only for genuine failures.

**Gates:** (1) reconcile base with housekeeping checkpoint; (2) owner visual acceptance of this plan; (3) fixture preview; (4) signed-in live preview run by the owner (`serve-ei-preview.mjs live`) including `scripts/mis-g7-reporting/sales-live-probe.mjs` for new shapes; (5) ChatGPT CI/protected-path review; (6) PWA-first acceptance before any publication. One consolidated draft PR, no repeated CI polling.

## 7. Decisions requiring the owner

- **D1 — Register source.** Recommended: use `ei_sales_territory` (product/SKU) for every mode so scope, period, comparison and export are one consistent family. Consequence: the old register's SKU-count, latest-day and "average per product sales day" columns are not carried over. Alternative: hybrid — keep the legacy page for Sales/MTD and use Territory otherwise (more code, columns change with period).
- **D2 — Retire the whole-business "latest day" and "average per sales day" cards from Products** (they stay in Summary/Overview as accepted)? Recommended yes.
- **D3 — Default period/comparison.** Recommended MTD / Last year. Alternative YTD default (exceeds the uncertified filtered-annual path more often).

Everything else above (rail-in-view instead of a global sidebar, three modes, KPI sets, wording) follows the owner's approved direction; a true global sidebar would need separate approval.
