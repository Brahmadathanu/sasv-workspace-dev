# Sales Performance — comprehensive design and implementation plan (R8, 29 November 2026)

Planning package for the whole Sales Performance lens and its six existing sub-lenses. Responds to `SALES_PERFORMANCE_PLANNING_ASSIGNMENT_20261129.md`.

**Boundaries observed.** Planning and evidence only. No production client code, no server object, no PWA or Electron publication, no Sales Viewer retirement, no PR. Starting point: `main` at `626d227e`, which already contains accepted PRs #555 and #557. The six unrelated CRLF migration changes and the WP10 evidence files in the working tree were left untouched; only the files listed in the index at the end are added.

**Evidence labels used below.** `[C]` read from the client or migration source at the checkpoint. `[F]` measured or observed by running the real client against the repository's synthetic in-page Supabase stub (not production, not hosted, not an authenticated session). `[D]` taken from a programme document. `[M]` the fixture-only mockups in this package. Nothing here was verified against production data, the hosted PWA, or an installed PWA.

---

> **Owner decisions recorded 29 November 2026 (they override anything below that conflicts).** O-1 approved: the six-view arrangement. O-2 approved: Facility reconciliation and Coverage & refresh combine into Data Health. O-3 approved: narrow-screen selector with an accessible list sheet. **O-6 decided differently from the recommendation: the monthly line chart is retained and refined, not replaced by columns** (§6.6 below describes the superseded column proposal; the implemented chart is a refined line, see `SALES_PERFORMANCE_R8_IMPLEMENTATION_20261129.md`). Phases 1–3 are implemented in one package; Phases 4–5 stay with the server work.

---

## 1. Summary and recommendation

**What the owner values stays.** Every figure, caveat and drill-down in the six sub-lenses has a named destination in §4.3. Missing-data-is-not-zero, not-certified wording, sales-only isolation and bounded exports are preserved as rules, not decoration.

**What changes.**

1. **Information architecture.** Six sub-lenses stay six, but are regrouped by purpose instead of listed flat:
   - *Analyse:* **Summary** (was Overview), **Products** (was Month to date), **History**, **Territory** (new).
   - *Review:* **Exceptions**, **Data health** (Facility reconciliation and Coverage & refresh become two sections of one view).
   Territory is a sub-lens inside Sales, not a new top-level lens.
2. **Narrow-screen navigation.** Segmented control with a divider between the two groups at ≥701 px. At ≤700 px it becomes one selector row that always names the current view and its group, and opens an accessible list sheet. This replaces the underline strip that today leaves three of six views off-screen at both 390 px and 320 px (Exceptions only partly visible), and fixes a keyboard defect (§3, D2).
3. **Presentation.** Finance's position-card, toolbar (filter → sort → search → layout → export), zebra-table, mobile-card, in-page-dialog and single-scroll-region patterns are applied to every view. Secondary measures move into the existing detail dialog instead of appearing as 4–5 extra columns everywhere.
4. **Charts.** The monthly history chart becomes zero-based columns on a labelled axis, built at pixel size so text cannot scale or overflow. No chart is repeated across views.
5. **Territory.** Phase A uses only contracts that exist today (Region and Godown ranking, region → godown drill, product-hierarchy cross-cut through filters). State, District, Area and Debtor Type are **not** buildable from today's sales facts and wait for the server's customer-attribution work (§9).
6. **Server.** Of the ten items in the requirement matrix (§9.4), two (S-1 share/growth, S-2 cross-tab) improve Territory, one (S-3) is needed to filter Products without losing fields, and one (S-5) is the customer-attribution prerequisite for the geographic grain. Everything in Phases 1–3 runs on the installed contracts.

**Decisions needed before Phase 1 can start:** O-1, O-2, O-3, O-6 (§13), each with a recommended default.

---

## 2. Evidence base and method

| What was inspected | Source |
|---|---|
| Sales client | `public/shared/js/executive-mis-dashboard.js` (`SALES_VIEWS` L2215, `SX_CALLS` L2244, `renderSalesShell` L2346, `SX_FILTERS` L2361, view renderers L2507–L2790, `exportSalesPage` L2866, `trendHtml` L606), `executive-intelligence-model.js` (groupings, labels, hierarchy, CSV), CSS in `executive-mis-dashboard.html` |
| Installed contracts | `supabase/migrations/20261126102211_executive_intelligence_r3_r4_reporting_parity.sql` (signatures, bounds, access), `…154330_ei_guarded_summary_refresh.sql` and `SALES_FRESHNESS_LIVE_RECEIPT_20261127.md` for freshness |
| Programme rules | `PROGRAMME_STATUS_20261129.md`, `R8_LIVE_REFINEMENT.md`, `R3_PARITY_MATRIX.md` (Sales Viewer functional parity), `debtor-kyc/STATE_SORTING_CLIENT_CONTRACT_20261128.md` |
| Real-client renders | Current client served by `scripts/mis-c1/mis-harness.mjs` with its synthetic Supabase stub, six sub-views × 1440/768/390/320 px, plus filter sheet and a keyboard probe. Finance rendered the same way as the design reference. Files under `sales-performance-r8/before/` and `reference/`. |
| Proposal | One container-responsive fixture page using the real SASV tokens, rendered at the same four widths with numbered annotations. `sales-performance-r8/mockups/` and `after/`. |

**Limits.** Fixture values are synthetic (for example the Month-to-date fixture shows a 31 May 2026 date). Production godown, hierarchy and product counts were not queried. The test suites were not run (planning only). The scripts that produced the captures are in `sales-performance-r8/tools/` for reproduction; they are evidence helpers, not CI tests.

---

## 3. Current state

### 3.1 Inventory of the six sub-lenses `[C]`

| # | Sub-lens | Contract(s) | What the server accepts | Content today | Controls today | Drill / export |
|---|---|---|---|---|---|---|
| 1 | **Overview** | `ei_sales_comparison`, `ei_sales_window_totals` | anchor, region, godown, product, sku, active-only, category, subcategory, group, subgroup | Matched-day comparison table (Current / Previous month / Previous year: value, net actual and billed packages, 2 ASPs, observed days, coverage, return rows) with inline size bars; MoM and YoY as a text line; trailing-months table (months observed, value, reported amount, avg per month, packages, 2 ASPs) | Filter drawer (as-of, region, godown, 4 hierarchy levels, active SKUs) | Phone: record cards → detail dialog. No export. |
| 2 | **Month to date** | `v_ei_sales_mtd_summary` (view), `ei_sales_mtd_product_page` | product page: search, limit (≤100), offset only. No anchor, region, godown, hierarchy or sort. | "Latest day" group (value, actual, billed units); "Month to date" group (value, actual, billed, avg per sales day, products sold, SKUs sold); product table (SKUs, MTD value, units, latest-day value and units, avg per product sales day), ordered by value desc | Search only | Phone cards. No export. |
| 3 | **History** | `ei_sales_history` | anchor, months 1–12, group (17 values), region, godown, product, sku, active-only, search, sort (3), limit ≤200, offset ≤20 000, hierarchy | Monthly trend line (only for `group=month`, needs the whole series), 9-column table (name, month, value, reported amount, net actual, net billed, ASP ×2, coverage), month grid (pivot of the loaded page) | Filter, sort, search, Group by, Months, grid toggle | Product → SKUs drill; CSV of loaded rows with scope line |
| 4 | **Exceptions** | `ei_sales_exceptions` | anchor, region, godown, search, limit, offset, hierarchy (no active-only) | SKU rows: product, SKU, pack, eligibility now, activity this month, net billed, sales/return/missing-measure rows | Filter, search | CSV of loaded rows |
| 5 | **Facility reconciliation** | `ei_facility_sales_scope` | anchor, months 1–12 | Four metrics (rows recorded, billed value, unresolved godown, needs review), classification-by-scope table with billed vs reported, explanatory note | As-of, months | none |
| 6 | **Coverage & refresh** | `ei_sales_coverage`, `ei_sales_refresh_status` | anchor (coverage); none (status) | Daily raw vs mapped coverage table (rows, source keys, missing amounts, last ETL job, state); refresh job status and daily-vs-monthly freshness list | As-of | none |

Filter applicability is hard-coded in `SX_FILTERS` (L2361): Overview and History take anchor, region, godown, hierarchy, active SKUs; Exceptions the same without active SKUs; Facility anchor and months; Coverage anchor; **Month to date takes no filters**.

Access: all six are available to sales-only holders and executives; `SALES_VIEWS` carries an `executiveOnly` hook that no view currently uses `[C]`. Every request keeps its own latest-wins slot and is invalidated on a lens switch; the browser never aggregates, infers coverage, or substitutes reported for certified (comment at L2208). This plan keeps all three rules.

### 3.2 Findings

| ID | Finding | Evidence |
|---|---|---|
| D1 | **Sub-view strip clips.** Six underline tabs sit in a 33 px strip. Horizontal overflow is 299 px at 390 and 369 px at 320, so Facility reconciliation and Coverage & refresh (and part of Exceptions) are invisible without an unmarked sideways swipe. | `[F]` `before/metrics.json`, `01-overview-390.png`, `01-overview-320.png` |
| D2 | **Sub-views are keyboard-unreachable once one is selected.** Tabs use `role="tab"` with roving `tabindex` (inactive = −1, L2351) but no arrow-key handler exists; the only roving handler is bound to the lens tabs (L3697). Probe on the real client: focus on Overview, ArrowRight leaves focus on Overview, Tab goes to the Filters button. | `[C]` + `[F]` `tools/kb.mjs` → `{"before":"overview","afterArrow":"overview","afterTab":"salesFilterToggle"}` |
| D3 | **Three navigation layers at phone width** (lens selector, sub-view strip, toolbar card) before any content. First content starts about 235 px below the header on Overview and about 370 px on History's chart at 390. | `[F]` measured |
| D4 | **Overview has no information hierarchy.** The headline measure is one cell in a nine-column table; MoM/YoY are an unstyled text line below it; no KPI card, no chart; at 1440 the page fills about 630 of 900 px. | `[F]` `01-overview-1440.png` |
| D5 | **Redundancy.** "Basis and definitions" is repeated in eight renderers; "Import completeness not certified" repeats in as-of rows; Overview's Current row and Month to date's "Billed sales value" are the same measure for the same scope; the monthly series is drawn on the Executive Overview card and again on History. | `[C]` |
| D6 | **Filter scope can silently diverge.** Filters persist in `SX` across views, but `SX_FILTERS` hides the control on Month to date, Facility and Coverage and clears the notice host. A user who filtered Overview to a region and then opens Month to date sees whole-business totals with no indication. Active filters appear only as a count on the button. | `[C]` |
| D7 | **Empty toolbar card.** Month to date renders a blank toolbar card above the as-of row; Overview shows a wide card holding one icon. | `[F]` `02-mtd-1440.png`, `01-overview-1440.png` |
| D8 | **Control grammar differs from Finance.** History's Group by and Months are bare labelled selects outside the toolbar; the month-grid toggle and Export are text buttons in a viewbar with a sentence caption; Finance uses icon-only toolbar controls. Sort exists on History only. | `[C]` `[F]` |
| D9 | **History's grouping control mixes two ideas.** 17 flat options combine a dimension with a time pivot ("Region", "Region by month", …). | `[C]` `HISTORY_GROUPS` |
| D10 | **History chart.** (a) The line and its filled area are drawn on a min–max axis with no value labels, so the fill implies a zero baseline that does not exist. (b) The SVG scales with its viewBox: at 1440 the "n/a" gap marker renders oversized; at 320 the plot is 73 px tall and month labels are thinned to every third. (c) `.ei-line-plot` is `overflow: visible` and capped at 960 px and centred, leaving about 240 px blank on each side at 1440. (d) Stat tiles wrap unevenly at 390. **The reported overflow was not reproduced:** at 1440, 768, 390 and 320 every point stayed inside the SVG and card and the document width equalled the viewport. It is treated as a robustness requirement (§6.6) and the owner is asked for the exact screen and data if it persists. | `[F]` `before/metrics-history-chart.json`, `03-history-month-*.png`; CSS L1753, L1845 |
| D11 | **Width and scroll.** At 768 the Month-to-date table is 990 px inside a 768 px viewport and History's 9 columns clip. At 1440, Month to date and History (product group) have two vertical scroll regions (tab panel and table wrap), unlike Finance's single region. | `[F]` `before/metrics.json` |
| D12 | **Filter sheet opens on the date input.** The first control is focused on open, which launches the native date picker on touch. | `[C]` L2409, `[F]` `08-filters-390.png` |
| D13 | **Export only where History and Exceptions render it,** as loaded-rows text buttons. Overview, Month to date, Facility and Coverage have none. The scope line and formula-injection guard are good and are kept. | `[C]` |
| D14 | **Terminology load.** "Net actual packages", "Net billed packages", "ASP per actual / billed package" and "Reported amount (not certified)" appear as 4–5 columns in nearly every table. The semantics must stay; the placement need not. | `[C]` |
| D15 | **Operational views are co-equal with analytical ones.** Facility reconciliation and Coverage & refresh are tabs beside Overview and History. | `[C]` |
| D16 | **Unused `executiveOnly` hook** means Facility reconciliation (raw voucher classification) and ETL job status are visible to every sales-only user. Not necessarily wrong; needs an owner answer (O-5). | `[C]` |

---

## 4. Recommended information architecture

### 4.1 Structure

```
Sales Performance
├─ Analyse
│   ├─ Summary      matched-day position, trailing months          (ei_sales_comparison, ei_sales_window_totals)
│   ├─ Products     whole-business product ranking, latest day     (v_ei_sales_mtd_summary, ei_sales_mtd_product_page)
│   ├─ History      monthly series and groupings                   (ei_sales_history)
│   └─ Territory    region / godown ranking and drill; future geography (ei_sales_history; future S-1, S-5)
└─ Review
    ├─ Exceptions   SKU eligibility vs activity                    (ei_sales_exceptions)
    └─ Data health  coverage, refresh, facility reconciliation     (ei_sales_coverage, ei_sales_refresh_status, ei_facility_sales_scope)
```

Why this shape:

- *Analytical vs operational* is the distinction the assignment asks to make visible; the group label carries it on every width.
- *Products stays separate from Summary* because its contract cannot honour any filter. Putting an unfilterable list under a filterable summary would repeat defect D6.
- *Territory is inside Sales* (assignment recommendation) and shares the Region, Godown and hierarchy filters, sort, search, layout and export with History through one component.
- *Facility and Coverage are merged* into one Data health view with collapsible, lazy-loaded sections, so the nav stays at six and the facility call (which had a latency fix, migration `…103624`) runs only when its section opens. This is O-2; keeping them separate costs one nav item and nothing else.
- No new top-level lens, no removed feature.

### 4.2 Alternatives considered

| Option | Result |
|---|---|
| Keep six legacy names and flat order | Simplest. Leaves D15, no home for Territory, no analytical/operational cue. Rejected. |
| Merge Products into Summary | Mixed filterability in one view (D6). Revisit only after S-3. |
| One "Explore" engine (History + Territory + Products behind one Group by) | Cleanest long term and shares the most code, but changes History's identity and blends time-first and rank-first tasks. Deferred; reachable later because Phase 2 builds the shared component anyway. |
| Territory as a top-level lens | Rejected by the assignment. |

### 4.3 Traceability (nothing silently removed)

Every row of `R3_PARITY_MATRIX.md` and every control inventoried in §3.1 has a destination.

| Existing capability | New location | Notes |
|---|---|---|
| Anchor date, latest-mapped default | Filter drawer › Period (all views that take it); as-of chip on each view | Out-of-range anchor still never sent |
| Region / Godown filters | Filter drawer › Territory; Territory's Region→Godown drill sets the same state | Godown list still follows region |
| Matched-day Current / Previous month / Previous year | Summary position cards | Delta from server only; unavailable stays "Unavailable" |
| Actual and billed packages, both ASPs, observed days, return rows, reported amount | Summary **Details** dialog per card (existing in-page dialog pattern) | All columns kept |
| L3M / L12M windows and every column | Summary trailing-months table + Details dialog | |
| Monthly history 1–12 months | History › Period | |
| 17 groupings incl. `*_month` | History / Territory › **Group by** (dimension) + **Layout** (chart+table or month grid) | Same `p_group` values sent; Region and Godown groupings surface in Territory, the rest in History |
| Top / bottom ranking | Sort control on History, Territory, (Products when S-3) | Server `p_sort` unchanged |
| SKU × month grid | History Layout › Month grid (page-bounded, dash = not returned) | |
| Category … Subgroup filters, active-SKU filter | Filter drawer › Product | Cascade and clear-below rules unchanged |
| Search / paging | Toolbar search; infinite paging in the single scroll region | |
| Export (History, Exceptions) | Toolbar Export on History, Territory, Products, Exceptions, Data health coverage | Scope line and CSV guard unchanged |
| Zero sellers / returns / missing measures | Exceptions | |
| Source freshness / coverage / refresh | Data health | No green badge; statuses as reported |
| Import completeness "not certified" | One chip per view plus Basis drawer | Wording unchanged |
| Facility sales classification and reconciliation | Data health › Facility reconciliation section | All four diagnostics and scope table kept |
| Month to date summary groups and product table | Products | |
| Product → SKUs drill | History › product row → SKU grouping with a "Product X ✕" scope chip | |
| Sales-only entry | unchanged (`ei_sales_access`, launcher exception) | |

---

## 5. Navigation

### 5.1 Options compared at 390 and 320 `[M]` (`after/nav-1440.png`)

![Navigation options](sales-performance-r8/after/nav-1440.png)

| | A. Today (underline strip) | B. Squeezed segmented | C. Selector row + sheet (**recommended**) |
|---|---|---|---|
| Visible at 320 | 3 of 6, partial label | 6 abbreviated labels at 11 px, targets < 44 px | Current view and group, always |
| Discoverability | Hidden views unmarked | Abbreviations lose meaning | All views listed with group and one-line purpose |
| Scales to a 7th view | No | No | Yes |
| Vertical cost | 1 strip + toolbar card | 1 strip | Shares a row with icon tools when a view has no search; one extra row above the Finance-style toolbar otherwise |
| Consistent with shell | Different from lens selector | Different | Same pattern as the lens selector |
| Cost | none | none | New component (reused later by other lenses if wanted) |

I measured essentially no net vertical saving from C at 390 (first content about 228 px on Summary against about 235 px today; History's chart sits lower because search and chips are now visible). **The gain is reachability, clarity and one consistent control language, not height.** If the owner wants height back, the lever is a collapsible search icon on phones (O-11), not a denser nav.

### 5.2 Recommended behaviour

**≥701 px.** Segmented control, two groups separated by a rule, group captions "Analyse" and "Review". Data health carries an amber dot only when the server reports an anomaly; there is no green "healthy" signal anywhere (parity rule: completeness is never inferred).

**≤700 px.** One selector button: small group caption above, view name below, chevron right. Tapping opens a list sheet (grabber, group headings, 44 px rows, name plus one-line purpose, check on the current view). Views without a search box (Summary, Data health) put icon-only Filter/Export on the selector row; views with a search box use Finance's single toolbar row (filter, sort, search, layout, export) below the selector. At ≤360 px layout and export fold into a "⋯" control so search keeps usable width.

**Keyboard and assistive technology.**
- Desktop segmented control: `role="tablist"` with real arrow handling (Left/Right/Home/End, wrap) and roving tabindex, `aria-selected`, panel `role="tabpanel"` with `aria-labelledby`. This fixes D2.
- Selector: button with `aria-haspopup="listbox"` and `aria-expanded`; the sheet is a listbox with Up/Down, Home/End, type-ahead, Enter/Space to choose, Escape to close; focus returns to the selector button; sheet traps Tab on phones like the existing filter sheet (L3867 pattern).
- Current view announced politely on change ("History, 3 of 6").
- Targets ≥ 40 px on phone controls (matches the existing 40 px rule at L1607) and 44 px in the sheet.

**Return state.**
- Sub-view lives in the URL hash (`#sales/history`, `#sales/territory`; unknown or hidden values fall back to Summary). Back/forward move between views. The existing hash router already carries `#finance/debtor-kyc`; this extends it without touching sales-only gating.
- Filters, sort, search, period, layout and the selected view persist in memory for the session (as `SX` does today). Per-view scroll position is remembered so leaving and returning does not jump.
- A removable scope-chip row is always visible and states when a view ignores a filter ("Whole business · filters do not apply here"), closing D6.

---

## 6. Design system harmonisation

All items reuse existing tokens and components; no new palette, font or global selector.

### 6.1 Typography and spacing

Tokens as built: `--ei-fs-xs` 12, `--ei-fs-sm` 13 (controls, tabs, table cells), `--ei-fs-md` 14 (section titles), `--ei-fs-lg` 16; page title 18; Inter via `sasv-fonts.css`; 6 px control radius; 10 px section spacing; 35 px zebra rows (`--sasv-surface-soft`) with selection-soft hover; uppercase table headers as in Finance. KPI figure size and weight should be taken from the shipped Finance chips (`fin-chip*`) rather than re-specified; the mockup's 17 px / 600 is a placeholder.

### 6.2 Position cards (replace KPI strips, comparison table and loose text lines)

Finance's slim chip: label and note left, figure right, optional thin bar; tinted top edge; on ≤640 px one financial-statement block with a row per figure. Used for: Summary (month to date, previous month with delta, previous year, 3-month average), Products (latest day, month to date, average per sales day, products/SKUs sold), Data health (facility diagnostics). Rules: a bar appears only when it compares like with like; a missing value renders hatched with the word "Unavailable", never zero and never a 0 % delta; a delta shows only when the server returned one.

### 6.3 Toolbar

One card, one row, Finance order: **filter → sort → search → layout → export**; icon-only at phone widths with accessible names and tooltips; filter button carries the active count; a sort control appears only where the server supports it (History, Territory; Products after S-3). No empty toolbar card ever renders (D7): a view without search puts its icon tools on the scope row (desktop) or selector row (phone).

### 6.4 Filter drawer

Desktop popover and phone full sheet, as today, with three grouped sections: **Period** (as-of), **Territory** (Region, Godown; later State, District, Area, Debtor type) and **Product** (Category → Subgroup cascade, Active SKUs only). Cascade steps whose parent is unset show disabled with the reason. Only controls the current view's contract accepts are shown. Focus goes to the sheet title, not the first input (D12). Active scope is mirrored as removable chips with "Reset all".

### 6.5 Tables, cards and dialogs

- Desktop tables show the primary measure plus at most three secondary columns; remaining measures open from a row's Details in the existing in-page dialog (full page ≤640 px, page behind locked, single scroll).
- ≤640 px: compact cards (title, one primary measure, two chips, one status) via `recordCardModel` and `applyRecordCards`; tap opens the same dialog.
- Infinite paging inside the one scroll region (`armMore`); no nested scrollers (D11). The month grid stays a contained sideways-scrolling matrix because it is a genuine matrix.
- Inline bars mean "size against the largest loaded row", say so in the column tooltip, and are never labelled share.

### 6.6 Chart (History) — one chart in the lens

Zero-based columns with a labelled value axis (₹ L / ₹ Cr ticks), complete months solid, the anchor month hatched ("partial, to anchor date"), a missing month as a dashed empty slot labelled "n/a" (never a zero bar), legend that wraps, three compact stat lines (latest complete, peak, lowest) beside the plot on wide screens and below it on phones. Built in JS at the container's pixel width so type size is constant (11 px, 10 px under 420 px), month labels thin to initials when narrow, container clipped (`overflow: hidden`), plot capped at a readable width. A monthly-values `<details>` or the table below is the text equivalent. Rationale for columns: discrete months with gaps and a partial month read honestly as bars, a zero baseline is natural, and there are no edge points to overflow. A line remains an option (O-6). Robustness tests must include very large values, negative months, all-missing, single-month and 320 px.

`after/history-1440.png` and `history-320.png` show the proposal.

### 6.7 States and exports

Skeletons in place of spinner-only screens; empty states name the filter or search and offer "Clear"; errors keep the lens usable with Retry; denied, unavailable and expired states keep today's wording. Export opens a small scope popover: "Loaded rows (n of N)" as CSV with the existing scope line, and "All matching rows" **only when a server export contract exists** (S-7). See `after/states-1440.png`.

### 6.8 De-duplication rules

- The monthly series is drawn in exactly two places: the accepted Executive Overview card and History.
- Summary uses no separate chart; the cards' bars are the comparison.
- "Basis and definitions" is one drawer per view (or one section in Data health), not one per table; "Not certified" is one chip per view.
- A measure appears once per view; secondary measures live in Details.

---

## 7. Per-view proposals

Annotated mockups `[M]` use synthetic numbers and are labelled fixture-only. Real-client "before" renders `[F]` are in `sales-performance-r8/before/`. Renders exist at 1440, 768, 390 and 320 for Summary, Products, History and Territory; at 1440 and 390 for the rest.

### 7.1 Summary (was Overview)

| Before (1440) | After (1440) |
|---|---|
| ![](sales-performance-r8/before/01-overview-1440.png) | ![](sales-performance-r8/after/summary-1440.png) |

| Before (390) | After (390) |
|---|---|
| ![](sales-performance-r8/before/01-overview-390.png) | ![](sales-performance-r8/after/summary-390.png) |

- Four position cards: month to date (headline), previous month at the same calendar day with the server's delta, previous year (unavailable, not zero), three-month average. Replaces the nine-column table and the loose MoM/YoY line.
- Trailing complete months as a three-row table plus Details; every old column survives in the dialog.
- Contracts and arguments unchanged: `ei_sales_comparison` and `ei_sales_window_totals` with the same filters; no extra request.
- One as-of chip, one "Not certified" chip, one Basis drawer. The mockup fits 1440×900 without scrolling.

### 7.2 Products (was Month to date)

![](sales-performance-r8/after/products-1440.png)

- Latest-day and month-to-date groups become four position cards.
- Ranked list keeps SKUs, MTD value, units and latest-day value; billed units, latest-day units and average per product sales day move to Details.
- Honest scope: chip "Whole business · latest mapped day", filter button absent, note that region, godown, hierarchy and date filters are future contract-dependent (S-3). Totals stay unfiltered.
- *Candidate, not asserted:* `ei_sales_history(p_months=1, p_group='product')` returns the anchor month's product value from daily data with filters, sort and paging, so it could give Products filters today, but it lacks SKU count, latest-day value and units, and per-product average per sales day. Dropping those would remove information, so the recommendation is S-3 (extend the product contract) unless the owner accepts the loss (O-8). A parity test must compare the two before any switch.

### 7.3 History

| Before (1440, fixture series) | After (1440) |
|---|---|
| ![](sales-performance-r8/before/03-history-month-1440.png) | ![](sales-performance-r8/after/history-1440.png) |

| Before (320) | After (320) |
|---|---|
| ![](sales-performance-r8/before/03-history-month-320.png) | ![](sales-performance-r8/after/history-320.png) |

- Group by (dimension) and Period become compact selector chips; the 17 flat options become dimension plus a Layout toggle. The same `p_group` strings are sent.
- Product-hierarchy dimensions (Category … SKU) live here; Region and Godown live in Territory.
- Chart per §6.6; table keeps value, billed packages, ASP per billed package, coverage; the rest in Details.
- Month grid, product → SKU drill, CSV with scope line, sort and search retained.

### 7.4 Territory — see §8

### 7.5 Exceptions

![](sales-performance-r8/after/exceptions-1440.png)

Same list pattern as Finance. Eligibility and activity become compact tags; the "not a certified zero seller" wording is kept. Filtering by eligibility or activity state and counts per state need server parameters (S-6) and are not faked in the browser.

### 7.6 Data health

![](sales-performance-r8/after/health-1440.png)

One status card states only what the server reports (data through, load order, latest job as recorded). A 14-day strip replaces a long table as the first read; grey means "no difference reported", amber "missing amounts", red "raw/mapped count mismatch" — never "complete". Facility reconciliation keeps all four diagnostics and the scope table; sections collapse and lazy-load; the eight definition disclosures move here once.

---

## 8. Territory / Market Analysis

### 8.1 Placement and purpose

A sub-lens inside Sales Performance, in the Analyse group (assignment recommendation). It answers *where are we selling, how is each area contributing, and what does it look like for a product family?*

### 8.2 What the installed server can and cannot do today

| Dimension or analysis | Filter | Group | Period comparison | Share / growth | Basis |
|---|---|---|---|---|---|
| Region | yes (`p_region`: comparison, windows, history, exceptions) | yes (`region`, `region_month`) | overall scope only | no | `region_id` in canonical sales facts |
| Godown | yes (`p_godown`) | yes (`godown`, `godown_month`) | overall scope only | no | **actual selling godown** from the voucher's godown label, **not** the customer's assigned godown |
| Category / Subcategory / Group / Subgroup | yes (4 ids) | yes (incl. `_month`) | overall scope only | no | product's **current** place in the hierarchy (labelled) |
| Product / SKU | yes (`p_product`, `p_sku`) | yes | overall scope only | no | current master for active-only |
| Time | `p_months` 1–12, anchor | month series | `ei_sales_comparison` matched calendar day (overall scope only) | no | daily source for anchor month, monthly aggregate for closed months |
| State, District, Area, Debtor Type | **no** | **no** | no | no | Not in sales facts; the raw voucher snapshot has no customer, ledger or invoice identity `[D]` |

Consequences: Region and Godown ranking and region → godown drill are buildable now. Share of total and growth per dimension are **not** (no per-dimension prior-period answer and no scope total; the client does not sum). Geography below Region is blocked on customer attribution (S-5). Godown coverage and outstanding balances are never used to allocate sales; district sales are never derived from godown coverage.

### 8.3 Phase A layout (existing contracts) `[M]`

| Desktop 1440 | Phone 390 |
|---|---|
| ![](sales-performance-r8/after/territory-1440.png) | ![](sales-performance-r8/after/territory-390.png) |

- Group by Region | Godown; Period 1–12 months; Filter drawer (as-of, region, godown, product hierarchy, active SKUs); sort, search, layout (ranked / month grid), export.
- Ranked rows: sales value, billed packages, ASP per billed package, coverage; inline bars "size against the largest row" (not share).
- Drill: tapping a region sets `p_region` and groups by godown; breadcrumb chip "All regions › Inside Kerala ✕"; hash and back restore it (`after/territory-drill-1440.png`).
- Product cross-cut: choose Category … Subgroup in Filters to rank the same regions or godowns for one family; every cell is one server answer.
- Basis chip: "Selling godown (billing location), not the customer's assigned godown".
- A note, not disabled controls, explains that State, District, Area and Debtor type need customer attribution. This avoids implying availability (O-10).
- One new request slot (`sales:terr`) that reuses `ei_sales_history`, so History and Territory state cannot overwrite each other. No new contract, permission or grant.

### 8.4 Phase C layout (after customer attribution) `[M]` — illustrative

![](sales-performance-r8/after/territory-future-1440.png)

Banner "Illustrative · requires server contract". Shows what the server answer must carry: classified vs unclassified share of billed value always beside any geographic ranking, share and growth against the matched prior period, a labelled classification basis (at time of sale vs present-day, O-4), and drill from Region → Godown → State → District → Area. Debtor Type is an independent grouping. Figures in the mock are invented for layout only.

### 8.5 Semantics to state on screen

- Selling godown vs customer-assigned godown (two different things; both may eventually be offered).
- Historical sale-time classification vs present-day classification: one default, always labelled; a reclassified customer must not move old sales silently.
- Classified, unclassified and attribution coverage shown with every geographic view; unclassified is its own row and is never allocated by coverage or balance.
- Product hierarchy is the product's current placement.

---

## 9. Server capability and requirement matrix (for review, not implementation)

### 9.1 Available now

All six sub-lenses, Territory Phase A, hierarchy and region/godown filtering on comparison, windows, history and exceptions, bounded paging (history ≤200 per page, offset ≤20 000), and server-side sort on history. Access is `ei_sales_access` (sales or executive), unchanged.

### 9.2 Constraints every new contract must meet

- Reuse canonical sources and the `ei_sales_*` family; **no parallel reporting path** and no versioned duplicate RPC.
- Authorise through `ei_sales_access` so sales-only holders keep access; executive-only data stays executive-only. No debtor name, GSTIN, contact, address or commercial terms in any sales-only answer; territory aggregates use master names only. Debtor-level drill, if ever wanted, requires the existing KYC permissions.
- Anything not certified stays labelled; missing is NULL, not zero; the client does not aggregate or infer.
- Grouping and totals reconcile to the existing canonical totals for the same scope.

### 9.3 Questions the server investigation should answer (ChatGPT's scope)

1. Which independent source carries customer-level sales (ledger, voucher number, invoice), at what grain and history depth, and how does it reconcile to `v_sales_daily_normalized` by day, godown and SKU?
2. Mapping of that identity to canonical debtors and aliases; match quality; unmatched share.
3. Whether classification can be taken as of the sale date (effective-dated) or only as of now.
4. Whether the selling godown and the customer-assigned godown can diverge in the data and by how much.
5. Time grain and refresh path for the attributed data relative to the existing daily and monthly sources.

### 9.4 Requirement matrix

| ID | Need | Today | Gap | Description of contract shape (not SQL) | Grain and metrics | Filters / grouping | Paging / export | Access and reconciliation | Needed for |
|---|---|---|---|---|---|---|---|---|---|
| S-1 | Region/godown/hierarchy breakdown with total, share and matched-period growth | History gives per-dimension values for the selected window only | No scope total, no per-dimension prior period, so no share or growth without client arithmetic | One answer: rows per dimension value with current value, previous-month matched, previous-year matched, share, delta, plus a scope total and a "no value" count | dimension × matched period; value, billed and actual packages, ASP | Same filters as `ei_sales_comparison`; group in {region, godown, hierarchy levels, product, SKU} | Paged like history; export via S-7 | `ei_sales_access`; rows sum to `ei_sales_comparison` for the same scope when all values present, otherwise explicit "unavailable" remainder | Territory share and growth (Phase 4) |
| S-2 | Territory × product-hierarchy cross-tab | One dimension per call | Matrix needs N calls | Bounded two-dimension breakdown (rows × columns), capped sizes | territory × hierarchy; value, billed packages | as S-1 | bounded | as S-1 | Territory cross-cut at scale (Phase 4, optional) |
| S-3 | Filter and sort Products (MTD list) | search, limit, offset only | No anchor, region, godown, hierarchy, sort | Extend the product-page contract with the history filter set and sort, keeping SKU count, latest-day value/units and per-product average | product; same fields as today | `p_anchor`, region, godown, hierarchy, active-only, sort | as today | `ei_can_read_sales`; unfiltered result identical to today's | Products filters (Phase 4) |
| S-4 | Scope total row on History | none | Total/share need client sum | Return the filtered scope total beside rows | any history grouping | as history | n/a | reconciles to comparison | History totals (Phase 4) |
| S-5 | **Customer-attributed sales** | Raw snapshot has no customer identity `[D]` | Whole geographic and Debtor-Type grain | Governed attributed-sales source, canonical debtor identity, classification (state, district, area, type) as of sale and as of now, explicit unattributed bucket, attribution coverage metric | voucher or invoice line × debtor × date; value, packages | region, godown, state, district, area, debtor type, plus S-1 | paged; export via S-7 | `ei_sales_access`; **no debtor identity or KYC fields in sales-only answers**; sums to canonical sales facts per day with the unattributed remainder explicit; aliases/mapping audited | State/District/Area/Type (Phase 5) |
| S-6 | Exceptions filters and counts | search, region, godown, hierarchy | No eligibility or activity filter, no counts per state | Add eligibility and activity filters and per-state counts | SKU | + eligibility, activity | as today | as today | Exceptions (Phase 4) |
| S-7 | Whole-result export | Loaded-rows CSV only | No "all matching rows" | Either a bounded server export or an agreed bounded client multi-page fetch (history pages ≤200, offset ≤20 000) with a consistency rule | any list | as list | n/a | same access; scope line required | Export popover option (Phase 4) |
| S-8 | Server-stated data-health summary | client shows job, counts, order as reported | None required; optional | Optional single anomaly flag so the nav dot needs no client inference | day | n/a | n/a | `ei_sales_access` | Nav dot (nice to have) |
| S-9 | Dimension lists for geography | regions, godowns, hierarchy | No states, districts, areas, types for sales | Extend `ei_sales_dimensions` with master names only | masters | n/a | n/a | names only, no debtor data | Phase 5 filters |
| S-10 | Classification-basis switch | n/a | Depends on S-5 | Parameter or two measures: classification at time of sale vs present-day | as S-5 | as S-5 | n/a | as S-5 | O-4 outcome |

---

## 10. Component reuse and client architecture

Reuse, do not rewrite: `lensHeadHtml`, `metric`, `basisDetails`, `sxState`, `recordCardModel` / `applyRecordCards`, `armMore` / `mergeRows` / `listIsDone`, `buildPageCsv` / `exportLoadedScopeLine` / `csvCell`, `pivotMonthGrid`, `hierarchy*` helpers, `comparisonBars` / `windowBars` / `dbar`, Finance chip and toolbar classes, the in-page dialog pattern, `trapTab`, and the `SX_CALLS` / latest-wins slot model. Keep model rules in `executive-intelligence-model.js` (DOM-free, unit-tested).

New or changed (all behind the same files and guards):

| Item | Notes |
|---|---|
| `SALES_VIEWS` → six entries with `group` | `executiveOnly` stays available for O-5 |
| View nav component | Segmented control and selector sheet, keyboard handling, hash route `#sales/<view>` |
| Scope chip row | Reads `SX`, states which filters a view ignores |
| Position-card builder | Shared by Summary, Products, Data health |
| Layout and group controls | Replace `salesHistGroup` / `salesHistMonths` selects and text buttons |
| `monthlyColumns` renderer | Replaces `trendHtml` for History only; the Executive Overview card keeps its accepted line |
| Territory slot `sales:terr` | `ei_sales_history` only; no new RPC name |
| Data health sections | Lazy-load `fac`; `cov` and `refresh` on entry |
| Export popover | Wraps existing `exportSalesPage` |

Constraints to keep: only installed signatures are called (`SX_CALLS` is pinned); a sales-only session still requests no executive contract; no new global selectors (existing guard); asset versions are bumped; pinned client-blob list in `scripts/wp10-g2-safeguards/ei-approved-delta.mjs` is re-pinned once per consolidated integration.

---

## 11. Phased implementation plan

Each phase is a separate reviewable change set, client only unless stated. None starts without the owner decisions it depends on.

| Phase | Scope | Server | Main files | Acceptance | Size |
|---|---|---|---|---|---|
| **0** (this package) | Plan, evidence, decisions, server requirements | none | docs only | Owner decisions; server team reviews §9 | done |
| **1 Shell and navigation** | Six-view regrouping and nav (segmented ≥701, selector ≤700), hash route, scope chips, keyboard fix (D2), no empty toolbar (D7), filter sheet focus (D12), single scroll region (D11), Summary position cards and Details dialog, Products cards, one Basis drawer per view | none | `executive-mis-dashboard.js` / `.html`, model.js | Every §4.3 row verified; D1–D3, D6, D7, D11, D12 closed; nav passes keyboard and 320 px checks | M |
| **2 History and chart** | Group by + Layout split, selector chips, columns chart (§6.6), month grid under Layout, export popover, Details dialogs | none | same | D8–D10, D13, D14 closed; chart robustness cases pass at 1440/768/390/320 | M |
| **3 Territory A, Data health, Exceptions** | Territory on `ei_sales_history`, region → godown drill, hierarchy cross-cut; merged Data health with lazy sections; Exceptions restyle | none | same | Territory totals reconcile (offline test) to Summary's current value for the same scope when all values present; D5, D15 closed | M |
| **4 Server-assisted** | Share and growth (S-1), Products filters (S-3), totals (S-4), exceptions filters (S-6), full export (S-7), optional cross-tab (S-2) | **needs server work and review** | client per contract | Per-contract reconciliation and sales-only tests | M–L |
| **5 Geographic grain** | State, District, Area, Debtor Type, classified/unclassified, basis switch | **needs S-5, S-9, S-10 after governed backfill** | client per contract | Coverage always shown; no allocation by coverage or balance; no KYC fields to sales-only | L |
| **6 Acceptance and release** | Owner review at 1440/768/390/320, hosted PWA verification, signed-in role checks, then inclusion in the consolidated Electron v6.6.2 | none | n/a | Owner sign-off; hosted asset and role smoke recorded | S |

Order rationale: Phase 1 removes the navigation and keyboard defects and delivers most of the visible improvement with no data risk; Phase 2 and 3 reuse one shared component; Phases 4–5 wait on server decisions and the governed backfill that is already the programme's next step. Sales Viewer retirement stays a separate gated item after Phase 6.

### Verification per phase

- **Contract parity:** fixture tests that every `p_*` sent equals the pinned installed signature; sales-only session makes no executive call; state, query and request-slot isolation (a late response never repaints another view).
- **Semantics:** missing renders "Unavailable" never zero; delta only when server-provided; Basis wording preserved; not-certified chip present; no green completeness signal; export scope line contains filters, anchor, order, rows loaded and total.
- **Reconciliation checks (offline tests, not runtime arithmetic):** Summary current value equals Products month-to-date value for default scope; Territory region values sum to Summary current value when every value is present and the scope is unfiltered; History month series equals the monthly aggregate for closed months.
- **Responsive and accessibility:** 1440, 768, 390, 320; no horizontal page scroll; one vertical scroll region; keyboard operation of nav, sheet and dialogs; focus return; target sizes; reduced-motion safe.
- **Existing suites to update, not weaken:** `scripts/mis-g7-reporting/executive-intelligence-live.test.mjs`, `…-r5*.test.mjs`, `…-r7-parity.test.mjs`, `…-r8-n1.test.mjs`, `scripts/mis-c1/executive-mis-c1.test.mjs` (pinned-name lists and sub-tab expectations).

---

## 12. Risks

| Risk | Mitigation |
|---|---|
| Regrouping surprises current users | Keep the legacy names inside each view's title and the traceability table; Summary and Products map one-to-one to Overview and Month to date |
| Territory Phase A looks like History with different clothes | It is the same engine by design; its value is ranking, drill and cross-cut, and it becomes the home for S-1 and S-5 without another redesign |
| Customer-attributed data later disagrees with canonical totals | S-5 requires per-day reconciliation and an explicit unattributed remainder before any client work |
| Facility call latency | Lazy-load only when its section opens |
| Reported chart overflow not reproduced | Pixel-sized clipped chart plus the robustness cases in §11; ask the owner for screen, data and viewport if seen again |
| Tests pin sub-tab names and client blobs | Update intentionally within each phase; re-pin once at consolidated integration |

---

## 13. Decisions for the owner

Needed before Phase 1 (recommended default in bold):

- **O-1 Sub-lens set and names.** **Summary, Products, History, Territory, Exceptions, Data health** vs the six legacy names plus Territory.
- **O-2 Data health.** **Merge Facility reconciliation and Coverage & refresh into one view with two sections** vs keep both as separate items.
- **O-3 Phone navigation.** **Selector row with a list sheet** vs a squeezed segmented control.
- **O-6 Monthly chart form.** **Zero-based columns** vs keep a line.

Later, but worth answering now:

- **O-4 Classification basis for geography.** **Default to classification at the time of sale, labelled, with present-day as an optional later switch** vs present-day only. Needs the server's answer on effective-dated history (§9.3 Q3).
- **O-5 Sales-only visibility of Data health.** **Keep as today (visible to sales-only)** vs restrict Facility reconciliation or all of Data health to executives using the existing hook.
- **O-7 Selling godown vs customer godown.** **Show selling godown now and add customer-assigned godown only when attributed sales exist** vs wait and show neither.
- **O-8 Products filters.** **Extend the product contract (S-3) and keep every field** vs accept losing SKU count, latest-day and per-product average to use the history engine now.
- **O-9 Export.** **Loaded rows now, add all-rows when S-7 is agreed** vs require S-7 first.
- **O-10 Unavailable geography.** **Explanatory note only** vs disabled State/District/Area/Type choices.
- **O-11 Phone height.** **Accept the measured neutral height** vs make search a collapsible icon on phones.
- **O-12 Overflow report.** If the chart overflow persists in the owner's environment, which screen width, data scope and browser?

---

## 14. Evidence index (all under `docs/executive-intelligence-r2/sales-performance-r8/`)

| Path | Contents |
|---|---|
| `before/` | Real-client renders `[F]`: six sub-views × 1440/768/390/320, History with a monthly series, filter sheet; `metrics.json` (page width, strip overflow, scroll regions, right-edge overflow), `metrics-history-chart.json` (plot and tile geometry) |
| `reference/` | Finance rendered the same way at 1440 and 390 (design reference) |
| `mockups/sales-proposal.html` | Fixture-only proposal page; `?v=summary|products|history|territory|territory-drill|territory-future|exceptions|health|filters|states|nav` |
| `after/` | Annotated renders of the proposal `[M]` at 1440/768/390/320 (and 1440/390 for secondary views); `mock-metrics.json` (no horizontal page overflow in any render) |
| `tools/` | Capture and probe scripts (`cap-before.mjs`, `cap-hist.mjs`, `cap-mock.mjs`, `kb.mjs`, `measure*.mjs`) |

Not done and not claimed: any production or hosted verification, any authenticated role test, any test-suite run, any server query, any client or server code change.
