# Executive Intelligence shell and Sales → Products: design and implementation plan (revision 2, 2 Dec 2026 IST)

PLAN ONLY. No application code, migration, Supabase object, asset pin or service worker was changed. Controlling documents: `SALES_PRODUCTS_CLAUDE_PLANNING_ASSIGNMENT_20261202.md`, `SALES_PRODUCTS_NAVIGATION_SCOPE_CLARIFICATION_20261202.md` (supersedes revision 1 §2.2), `CLAUDE_PACKAGING_AND_CREDIT_GOVERNANCE.md`.

**Revision 2 changes:** the approved sidebar is the **primary Executive Intelligence lens navigation** (shell), not a Products mode rail; Sales/Growth/Portfolio stay a small segmented control inside Products. Revised from review: the legacy-information inventory, the verified meaning of the server `total`, signed-contribution rules for concentration and running totals, and removal of the "80 % of sales" KPI. Revision 1 evidence images that showed a Products-internal rail were deleted.

## 0. Baseline and evidence status

| Item | Fact |
|---|---|
| Repository / base | `Brahmadathanu/sasv-workspace-dev`, `origin/main` = `fa3b82c` (docs(ei): clarify primary lens sidebar design scope), merged into the branch. Revision 1 head was `73bad8a81da1d62ce6eb993ac91b4e04afae3ea5`; the new head SHA is in the delivery message. |
| Branch | `claude/zen-lovelace-e6fog6` (existing; no parallel branch, no PR). |
| Housekeeping | `EI_REPOSITORY_HOUSEKEEPING_RECEIPT_20261202.md` is **still absent** from main. **Reconcile with Codex's final checkpoint before any implementation.** |
| Preview worktree `D:\claude-sessions\sasv-wt-ei-r8-preview` | **Not verifiable** from this Linux cloud container (only `/home/user/sasv-workspace-dev` exists). Verify locally; if dirty use a separate clean worktree. Preview scripts exist on main: `node scripts/mis-c1/serve-ei-preview.mjs fixture` (5181) / `live` (5180). |
| Working copy | Four unrelated modified `supabase/migrations/2026111*_pec_*.sql` (CRLF) files left untouched and uncommitted. |
| Evidence type | **Local synthetic-fixture only** (Chromium). No live RPC, authenticated preview, WebKit, hosted CI or installed-PWA check; no credentials. |

## 1. Inventory of the current shell and Products view (verified from source)

### 1.1 Shell (`executive-mis-dashboard.html`, `executive-mis-dashboard.js`, `LENSES` in the model)

| Item | Current behaviour |
|---|---|
| Lenses (actual order/labels, `LENSES`) | Overview · Finance · **Sales Performance** · Materials Inventory · Finished Goods · Production Performance · Management Alerts (the clarification lists Sales later; the code order above is authoritative and is kept). Visibility: `visibleLenses() = LENSES.filter(can(id))`. |
| Navigation | `#detailTabs` (`.lens-pills` tablist, roving tabindex, arrow/Home/End) ≥ 961 px; `#detailTabSelect` native select ≤ 960 px. `selectTab()`, hash routes via `lensFromHash` (`#overview`, `#finance`, `#sales/<view>`, KYC routes), `replaceState` (no extra history entries). |
| Header (kept as is) | Title/subtitle, Debtor KYC (`#openDebtorKyc`, shown when `canEnterKyc`), refresh, freshness (`#lastRefreshed`), canonical HOME (`mountModuleHome`). |
| Permission cases | `body.ei-sales-only` and `ei-single-lens` hide `.tabs-card` (a single lens needs no navigation); `ei-kyc-only`; denied state hides tabs card and detail section. |
| Icons | Shared registry `public/shared/js/ui-icons.js` (`iconHtml(name,size)`, 24-unit stroke grammar, `currentColor`): `layout-grid`, `calculator`, `chart`, `package`, `layers`, `factory`, `alert-triangle` all exist. No new icon is needed. |
| Tests referencing the tabs | `#detailTabs`/`detailTabSelect` appear in ≥ 8 EI/C1 test files (`executive-intelligence`, `-live`, `-r7-parity`, `-r8-access`, `-r8-n1`, `-finance-classification`, `sales-performance-r8`, `executive-mis-c1`); they must be migrated in the same package (intent kept, not weakened). |

### 1.2 Reference computed styles (fixture, 1440 px, measured this session)

| | Stock & Purchase Explorer | Executive Intelligence |
|---|---|---|
| Body | Inter, 14 px, `rgb(21,37,40)` on `rgb(244,247,248)` | identical (padding 12×16 vs 20) |
| Title (h1) | 18 px / 600 | identical |
| HOME | 13 px / 600, `rgb(13,77,70)` on `rgb(213,239,233)`, 6×12, radius 6 | identical |
| Active control | 13 px / 600, same colours, 6×10, radius 6 | EI `.lens-pills .pill.active` identical |
| Inactive control | — | 13 px / 500, `rgb(107,124,128)` |
| Finance table | — | th 12 px/600 `rgb(107,124,128)`; td 13 px, padding 9×10 |

The rail below reuses exactly these token-driven values (`--sasv-selection-soft`, `--sasv-action-primary-active`, `--sasv-text-muted`, `--sasv-border`, `--sasv-surface`, `--sasv-focus-ring`, radius `--sasv-radius-sm`), no hard-coded palette.

### 1.3 Products today

Collapsed "Product performance analysis" (`SX.pa`, slot `pq`: `ei_sales_territory`, complete set), four **whole-business** cards from `v_ei_sales_mtd_summary` (latest day, MTD, average per sales day, products/SKUs sold, "Basis and definitions"), and the MTD register from `ei_sales_mtd_product_page` with complete export `ei_sales_mtd_product_export`; shared Sales filters (as-of, selling region/godown, four hierarchy ids, active-only), server sort, search, infinite scroll, phone record cards, Details dialog, Territory drill. See `before-products-*.png` and `before-finance-*.png`.

## 2. Shell design (Executive Intelligence only)

**Scope:** the shared EI navigation shell inside `executive-mis-dashboard.html/.js`. No change to other modules, global SASV navigation, HOME, `style.css`, header controls, permissions, routes or lens content.

### 2.1 Hierarchy

1. **Primary lenses → vertical rail** (this section).
2. **Sales Performance → six sub-views** unchanged: compact segmented control (ANALYSE/REVIEW captions) / selector sheet.
3. **Products → Sales | Growth | Portfolio**: small mutually exclusive segmented control (§3), not a sidebar.

### 2.2 Rail behaviour

| Width | Behaviour |
|---|---|
| ≥ 1100 px | Persistent left rail, 216 px, below the header, left of the lens content. One button per visible lens: 18 px registry icon + label; selected = existing active pill look (`selection-soft`, active text, 600) with `aria-current="page"`; hover = `action-primary-soft`; `:focus-visible` = 3 px `--sasv-focus-ring` outline. The rail reclaims the ~50 px the horizontal tabs used. |
| 700–1099 px | **Collapsed icon rail**, 52 px, same order, accessible name and `title` on each button; a toggle (or tapping the rail header) opens a labelled overlay drawer with scrim; Escape / outside tap / selecting a lens closes it and returns focus to the invoking control. |
| < 700 px | No permanent rail. The current native select is replaced by a closed selector button (current lens icon + name + chevron) that opens a bottom sheet listbox with the seven icons/labels (same accessible pattern as the existing Sales view sheet: arrows, Home/End, type-ahead, Escape, focus return, 44 px rows). |
| Roving focus | `role="navigation"`, vertical arrow/Home/End, Enter/Space selects; the focus-and-scroll-reset behaviour of `selectTab()` is unchanged. |
| Single lens (sales-only, KYC-only, one lens) | No rail and no selector (today's `ei-single-lens` rule); layout unchanged. |
| Lens set | Exactly `visibleLenses()` — the rail never lists a lens the user cannot open and never invents one. |
| State | Routes, hash updates, deep links, per-lens state, scroll and the KYC dialog are not touched. |

Risk to flag: the Sales and list views size themselves against the viewport (`100dvh`, `.detail-section {flex:1; overflow:hidden}`); the rail must be a sibling column so each lens keeps **one logical scroll region**. This is an acceptance check, not an assumption.

### 2.3 Shell evidence (synthetic fixture, real EI theme, real registry icons)

`sales-products-design-20261202/`:
- Before: `before-products-{1440,768,390,320}.png`, `before-finance-{1440,390}.png`.
- After, desktop: `shell-products-growth-1440.png` (also `-sales-`, `-portfolio-`), `shell-finance-1440.png` (accepted Finance content unchanged beside the rail).
- Tablet: `shell-products-growth-768-closed.png` (collapsed icon rail), `-768-open.png` (overlay drawer).
- Phone: `shell-products-growth-390-closed.png`, `-390-open.png` (sheet), `-320-closed.png`, `shell-finance-390.png`.
Prototype generator: `prototype-shell-disposable.mjs.txt` (injects markup into the real fixture page; not application code). Programmatic horizontal-overflow check passed at every captured width. **Prototype limits:** figures are illustrative and not reconciled; tablet drawer and phone sheet are drawn statically (no focus trap/animation); the Finance image shows only the shell change.

Annotation legend (1440 images): **R** primary lens rail · **H** header (unchanged) · **S** Sales six-view control (unchanged) · **M** Products mode segmented control · **C** scope chips · **K** KPI strip · **T** register · **P** side panels.

## 3. Products design (retained from revision 1, corrected)

### 3.1 Scope decision
One scope per view: **period + as-of date + comparison + filters** drive every KPI, row, panel and export. Whole-business, latest-day figures are *not* mixed into the scoped strip (see §3.5 for how they are preserved).

### 3.2 Layout (inside the lens panel, right of the rail)
Sales sub-views → scope row (As of, Period, Compare, filter chips, Filter and Sort icons) → mode segmented control (Sales | Growth | Portfolio, `sx-seg`, three equal segments, fits 320 px) → 4 KPI cards, each with an info icon → search/export toolbar → register → side panels. Side panels appear when the **Products body** is ≥ 1080 px wide (content width after the rail, ≈ viewport ≥ 1340 px); otherwise one collapsed `details` under the register (collapsed on phones). No large headings, no how-to panel.

### 3.3 Per-mode specification

Group by **Product** (default) | **SKU**. Default Period **month to date**, as-of latest mapped day, Compare **Last year** (D3). Periods: Month to date, Year to date, Rolling 12 months.

| | Sales | Growth | Portfolio |
|---|---|---|---|
| KPI 1 | Sales value | Sales value | Top 5 products (share of sales) |
| KPI 2 | Purchasing customers (server distinct count, `group=all`) | Change vs compared period (server delta and %) | Largest product (name, share) |
| KPI 3 | Billed packages (sub: actual packages) | Growing · Declining (sub: Not comparable) — complete set | Larger share, growing — complete set |
| KPI 4 | Average selling value per billed package (only if net billed packages > 0) | Largest gain (name, signed value) — complete set | Smaller share, declining — complete set |
| Columns | Product · Sales value · Contribution · Billed pkgs · Actual pkgs · Avg value/pkg · Customers · Details | Product · Sales value · Compared value · Change · Growth · Status · Details | Product · Sales value · Contribution · Running total · Growth · Group · Details |
| Panels | Leading products (top 5) | Largest gains, Largest declines | Growth and share (four boxes + Not comparable), Top products |
| Sorts | Highest value, Lowest value, Name | + Largest gain, Largest decline, Highest growth % (complete set) | Highest value, Name |

Shared rules: statuses Growing (> 0), Declining (< 0), No change (= 0), **Not comparable** (null growth). Quadrant labels reuse the approved thresholds (share ≥ 2 %, growth ≥ 0 %); no "gain share". Null → "Not recorded"/"Not available"/"Not comparable", never 0; signed net preserved; actual vs billed packages separate and not physical volume. Search narrows rows/count only (server `p_search`; KPIs and panels keep the pre-search scope and say so). 50 rows per page, infinite scroll, anchor pinned from the first response; any filter/sort/search/period change resets and ignores stale chunks. Drill: Details → "Open in Territory" (existing `paDrill`) and, new, "View SKUs" (product filter, Group by SKU); hash routing restores mode/filters/sort/search/scroll.

### 3.4 Concentration, running total and complete-set rules (verified against the server)

Server facts (migration `20261130160810` + recovery `20261202122409`, same `keys`/`grouped` logic): `contribution_pct = 100 × current.sales_value ÷ scope.sales_value` **only when the scope total is positive, else null**; signed (returns can make it negative); the unresolved group is a row with `key = null` ("Unresolved or missing") that is included in the scope total.

- **Top 5 products / Largest product** come from a separate, cached, **pre-search** request (`group=product`, `value_desc`, `limit 6`), unresolved row dropped and the next row used, summing the server's `contribution_pct` (same denominator, so exact). If any needed contribution is null → "Not available". Never computed from the visible page when a search or another sort is active.
- **Running total** = cumulative sum of server `contribution_pct` over resolved product rows in value-descending order from the top of the list; exact for any loaded prefix. It is **hidden** when sort ≠ Highest value, when a search is active (a subset is not a share of the whole), or when any contribution is null. The unresolved row shows no running total and is listed separately. Negative rows appear only at the tail and are shown with their sign; the running total is never labelled "coverage".
- **No "products making 80 % of sales" metric** (removed from revision 1: with negative and unresolved rows it would be misleading).
- **Complete-set rule:** Growing/Declining counts, Largest gain/decline, quadrant counts, growth sorts and growth ranks require `isCompleteSet` (`ALL_FILTERED`, `rows.length = total`). Until then the card shows a skeleton; if the set exceeds the 20,000 cap or times out, "Not available for this scope — narrow the filters". No page-only ranking is presented as global, no estimate, no automatic retry (57014 gets a manual Retry; timeouts are not extended).

### 3.5 The server `total` and the legacy information (corrected)

**`total` is not a count of products with sales.** In the territory SQL the group keys are `SELECT DISTINCT dimension_key FROM measures WHERE grouping_level = 1` across **all three periods** (CURRENT, PRECEDING, YEAR_AGO) for every group except `month`; `total = count(*)` of those keys. So it includes products that sold only in a comparison period (current = null), net-zero and returns-only products, and one extra row for the unresolved/null key. Revision 1's "Products with sales = total" is withdrawn. The register footer instead shows "N rows" from `total` with the wording "includes comparison-period products" under Growth/Portfolio, and a **"Products sold / SKUs sold" count only from the complete set** (rows with a non-null `current`, key not null), lazily and labelled with its basis. (ChatGPT to confirm the production function body matches the repository migrations; this review used the repository files, not the live database.)

**Legacy-information inventory** (what the current Products view shows; the client's only consumer of `v_ei_sales_mtd_summary` is Products, so these exist nowhere else in the client today):

| Legacy item | Source | Under the plan | Status |
|---|---|---|---|
| Latest day billed sales and units | summary view | not in Territory | **Kept** in a collapsed *Whole-business position* panel (below) |
| Month-to-date value, actual/billed units | summary view | scoped Sales value + packages (in scope); whole-business MTD stays in Summary | **Kept** (scoped) |
| Average per sales day (+ days in month) | summary view | whole-business only | **Kept** in the panel |
| Products sold, SKUs sold (whole business) | summary view | whole-business only | **Kept** in the panel; scoped counts from complete set (above) |
| Per-product SKU count | page contract | per-SKU rows via Group by SKU / "View SKUs" | **Kept in substance** (exact per product) |
| Per-product latest-day sales/units | page contract | **no Territory equivalent** | **Retire — owner decision** (D2) |
| Per-product average per product sales day | page contract | **no Territory equivalent** | **Retire — owner decision** (D2) |
| MTD billed/actual units per product | page contract | Territory actual/billed packages (MTD) | **Kept** (same measures, package wording) |
| Basis and definitions disclosure | client | replaced by info icons; wording preserved there | **Kept** |

*Whole-business position panel:* a collapsed section under the KPI strip, titled "Whole business · latest mapped day · not affected by filters", opened on demand (one lazy request to the existing `v_ei_sales_mtd_summary`), containing the four legacy cards with their existing wording and info text. This preserves accepted figures with no silent loss and no mixing of scopes.

### 3.6 Export
One **Export CSV**: same RPC and arguments as the visible register with `p_export=true` (group, period, pinned anchor, filters, search, sort), writing the visible mode's columns in visible order. Growth sorts re-apply the same client comparator on the complete set. Header lines: mode, period with current/preceding/year-ago spans, anchor, group, comparison basis, filters, search, sort, row count, null/signed-net wording. States: LIMIT_EXCEEDED (no file), timeout (no file, no retry), denied, empty, unexpected response.

### 3.7 Information-icon copy (existing `kpi-info-btn`: hover/focus/tap-pin, Escape/outside dismiss)

Sales value; Purchasing customers (people who bought in the period, counted once each); Billed vs actual packages (not physical volume across pack sizes); Average selling value (sales ÷ net billed packages, only when packages are positive); Contribution (share of the scope's total, before search, can be negative, unavailable when the total is not positive); Compared value / Change / Growth (same dates a year earlier or the preceding period; growth needs a positive earlier value, else Not comparable); Status; Running total (shown only when sorted by highest value without a search); Larger/Smaller share, growing/declining (2 % and 0 % viewing settings, not targets); Period / As of (starts on the 1st of the as-of month; today's date not used); Scope note (selling location is where the sale was made, not the customer's region); Rows (includes products that sold only in the comparison period); Whole-business position (all products, latest mapped day, ignores filters).

### 3.8 Responsive (content width = viewport minus rail)

| Viewport | Shell | Products |
|---|---|---|
| 1440 | 216 px rail | KPI strip 4-up, table (≤ 7 columns), side panels |
| 768 | 52 px icon rail + overlay drawer | segmented modes, 4-up/2×2 KPIs, lower-priority columns in Details, panels collapsed |
| 390 / 320 | selector → sheet | 2×2 KPIs, record cards, icon-only Filter/Sort/Export, panels collapsed, no horizontal page scroll |

## 4. Contract assessment (no server work)

| Need | RPC | Parameters | Fields | Scope/denominator | Null vs zero | Sort/page | Export |
|---|---|---|---|---|---|---|---|
| Scoped totals and comparison | `ei_sales_territory` | `p_group=all`, `p_period`, `p_to`, `p_filters` (selling_region, selling_godown, hierarchy ids, active_only), `p_limit=1` | period `selection` measures incl. `purchasing_customers`, packages; row deltas/growth, ASP | matched dates; contribution base = positive scope total | null = no observations; growth needs positive baseline | n/a | n/a |
| Register (all modes) | `ei_sales_territory` | `p_group=product\|sku`, same period/filters, `p_sort=value_desc\|value_asc\|key`, `p_search`, `p_limit` ≤ 200 (50), `p_offset` ≤ 20,000 | per-period measures, `contribution_pct`, `*_delta`, `*_growth_pct`, `asp_*`, `total`, `has_more`, `anchor` | unresolved key row kept; **`total` includes comparison-only keys** | as above | value/key only; no growth sort | `p_export=true`, ≤ 20,000 |
| Top-N share / panels | same, `limit 6`, no search | | | pre-search | | | |
| Complete set (lazy) | same, `p_export=true` | | | one snapshot | | client comparator | |
| Whole-business panel | `v_ei_sales_mtd_summary` (existing) | none | existing fields (`analyzeSalesSummary`) | whole business, latest day | existing "Not reported" wording | n/a | n/a |
| Permissions | Sales authorisation; 42501 denied (no retry), 22023 invalid, 57014 timeout (manual Retry, limits unchanged) | | | | | | |

`ei_sales_mtd_product_page/_export` remain installed and untouched; Products would stop calling them (all fields preserved or explicitly retired per §3.5). Every proposed KPI maps to an exact existing field above; none is invented.

**Gaps and alternatives.** G1 no server growth/contribution-rank sort → complete-set client sort (labelled). G2 per-product latest-day and average-per-product-sales-day have no Territory equivalent → retire (D2) or keep the legacy page for Sales/MTD (Alternative B). G3 scoped distinct product/SKU counts are not server fields → complete-set derivation or whole-business panel only. G4 filtered requests and exports run the exact legacy reader (warm MTD ≈ 1–1.4 s, annual ≈ 5–8 s, not certified, 8 s deadline); explicit timeout states, no retry, no extension.

## 5. Sequencing, cache and performance

Products entry (MTD, latest anchor, no filters): (1) `group=all`, (2) `group=product` page 1, (3) wide only: top-6 pre-search request (skipped when page 1 is already value-desc without search). Sequential via `sxCached`/`beginRequest`, identical arguments share one entry. Complete set and the whole-business panel are lazy. Shell work adds **no** request. States to implement and test: loading skeleton, empty, partial (complete set pending), denied, invalid, timeout (manual Retry only), LIMIT_EXCEEDED, export timeout, stale response ignored.

## 6. One bounded implementation package (not started): Shell + Products

**Files:** `public/shared/executive-mis-dashboard.html` (rail/selector CSS and markup, Products KPI/panel CSS), `public/shared/js/executive-mis-dashboard.js` (`renderDetailTabs`, rail/drawer/sheet, `selectTab` wiring, Products shell and slots, export spec, whole-business panel), `public/shared/js/executive-intelligence-model.js` (pure helpers: lens icon map, rail mode by width, mode columns, growth status, top-N share, running total, complete-set sorts), fixtures/harness handlers, tests, capture script. **Excluded:** other modules, global shell/`style.css`, HOME/header behaviour, permissions, routes, server, migrations, Supabase, PWA assets/`sw.js`, Electron, Costing/PEC, legacy Sales Viewer, other lenses' content.

**Protected paths / WP10:** the three client files change; new blobs need owner-governed exact WP10 pins; bump asset query strings; no weakened guard or broad exemption.

### 6.1 Acceptance — Shell
1. Visible lenses only; order/labels exactly `LENSES`; sales-only, KYC-only and single-lens show no rail/selector; denied state unchanged.
2. ≥ 1100 px rail (216 px) / 700–1099 icon rail + drawer / < 700 selector + sheet; no horizontal page overflow and ≤ 1 vertical scroller at 320/390/768/1440 for every lens.
3. Keyboard: arrows/Home/End, Enter/Space, Escape, focus return, tab order; accessible names on icon-only buttons; `aria-current`; touch targets ≥ 24 px (44 px rows in sheet); visible focus.
4. Header controls (Debtor KYC, refresh, freshness, HOME) pixel/behaviour unchanged; routes, deep links, KYC hash, `replaceState`, scroll reset and per-lens state unchanged.
5. Theme tokens only; computed active/inactive values equal the measured pill values in §1.2; light/dark.
6. Existing EI/C1/R5/R7/R8 suites pass with navigation selectors migrated (intent kept), Chromium and WebKit; Finance, Overview, Summary content untouched.

### 6.2 Acceptance — Products
1. Request shapes/arguments per mode, period, group, filters; default entry ≤ 3 requests, exact order; scoped KPIs equal `group=all`; no whole-business figure inside the scoped strip.
2. Search never changes KPIs/panels (disclosed); running total hidden under search/other sort/null; top-N from the pre-search request; unresolved row excluded from rankings and shown separately; negative rows signed; no 80 % metric.
3. Growth sorts and counts only from `isCompleteSet`; skeleton → value; LIMIT_EXCEEDED/timeout messages; no auto-retry on 57014; stale responses ignored.
4. Export args, columns and order equal the visible mode/scope/sort; context lines; all error states.
5. Legacy inventory honoured: whole-business panel shows the four legacy cards with original wording from `v_ei_sales_mtd_summary`; "View SKUs" works; retired items match the owner decision.
6. Null semantics ("Not recorded/Not available/Not comparable"), signed values, packages ≠ volume; info icons keyboard/touch operable; 320/390/768/1440 layouts; role isolation (sales-only sees Products without executive requests); Summary and the other five Sales views unchanged.

### 6.3 Gates and testing
Reconcile base with the housekeeping checkpoint → owner visual acceptance of this plan → fixture preview → signed-in live preview by the owner (`serve-ei-preview.mjs live`, `scripts/mis-g7-reporting/sales-live-probe.mjs` for the new shapes) → ChatGPT CI/protected-path review → PWA-first acceptance before publication. Run `scripts/mis-c1/*.test.mjs scripts/mis-g7-reporting/*.test.mjs` once on the final candidate (Chromium; WebKit via hosted CI), targeted reruns only for genuine failures; one draft PR; no CI polling. Shell and Products acceptance are tracked separately.

## 7. Outstanding decisions (owner)

- **D1 — Register source.** Recommended: `ei_sales_territory` for every mode (one consistent scope/period/comparison/export family). Alternative B: keep the legacy product page for Sales + MTD only (preserves per-product latest-day/average columns but loses Contribution/Customers in that mode and splits sources by period).
- **D2 — Per-product latest-day and average-per-product-sales-day columns** have no server equivalent under D1: retire them (recommended; the whole-business equivalents are kept in the collapsed panel) or choose Alternative B.
- **D3 — Default period/comparison:** month to date / last year (recommended) vs year to date.
- **D4 — Phones:** replace the native lens select with the icon sheet (recommended, consistent with the Sales view sheet; requires migrating the select-based tests) or keep the native select and add icons only on the rail.

For ChatGPT, not the owner: confirm the deployed `ei_sales_territory` body matches the repository (`keys` across all three periods; null-key row; contribution null when the scope total is not positive).
