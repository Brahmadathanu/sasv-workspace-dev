# Stock & Purchase Explorer — Executive Intelligence UI/UX harmonisation (2026-12-12)

**Nature:** client-side presentation and interaction change performed **after** the accepted inventory implementation. It does not reset, reopen or re-score any inventory milestone ([WORKFLOW_TRACKER.md](WORKFLOW_TRACKER.md) is unchanged). It follows the Explorer stock/MOS presentation correction (`8e715a80`, `bc9dc4a5`), which is preserved.

**Not touched:** Supabase migrations and objects, inventory quantities, consumption, MOS and valuation logic, canonical stock verification, procurement/production planning, PRs and indents, historical reconciliation, ETL schedules and monitoring, Executive Intelligence itself. No C1/C2 wording added. No Electron release (the correction rides the next regular release).

## Reference and method
Executive Intelligence (`executive-mis-dashboard.html`) is the design reference. The Explorer already used the shared `--sasv-*` tokens; the gaps were in alignment, register styling, controls and dialogs. The change reuses the same tokens and the EI patterns (`.sx-seg` tab strip, `.ei-ctl` / `.ei-searchbox` controls, bounded filter popover and phone sheet, `.ei-rec` dialog head, register tables). No second design system was introduced.

## Comparative findings and what changed
| Area | Before | After (EI convention) |
|---|---|---|
| Table headings | every heading centred (`Company-wide Stock` far from right-aligned values) | heading follows its column: text left, figures right (`col-num`, tabular numerals), dates centre (`col-ctr`) |
| Column widths | all columns stretched, wide Classification | content width; item-name column absorbs slack; long figure headings wrap to two lines at most |
| Table chrome | 5px/4px cells, centred bold uppercase head, legacy blues | EI register: 12px uppercase muted head on soft surface, 13px cells, 9px row padding, zebra and hover from the accent token, selected row bar |
| Classification | codes with underscores (`RM_HERB_ROOT`) | authoritative labels from the existing taxonomy tables, resolved parent-by-parent: `Category · Sub-category`; full path in the tooltip; code only if no label exists. Stored values and filter codes unchanged |
| Dates | ISO strings | EI format (`07 Dec 2026`, months as `Dec 2026`), centred |
| Consumption status | `NOT RECORDED` style upper case | sentence case |
| Search | plain field | EI search box (icon, 36px, medium radius, focus ring, 16px on phones); typing, debounce and clear behaviour untouched |
| Filter drawer | small popover, Reset in header | EI drawer: titled head with close, grouped fieldsets (Source and period, Classification), EI field styling, footer Reset (disabled when nothing is active) and Done, active-filter count badge on the button, full-page sheet at ≤640px, focus moves in on open and returns to the Filters button on Done, close and Escape. Filters still apply immediately; query semantics unchanged |
| Tab navigation | pill bar | EI `.sx-seg` strip, active tab raised; collapses to the selector at 640px like EI; five views unchanged |
| Result cards | one ruled line per measure | EI record-card grammar: measures as one wrapped row of label/value pairs |
| Dialogs | Explorer geometry | EI dialog head band, shared radius/shadow/overlay; Purchase/Consumption detail dates centred, figures right |
| Loading/empty/error | legacy white box | EI loading card, muted empty state, danger-token error notice |
| Page rhythm | 14/16px gutter | EI 20px (14px ≤1080px, 8px ≤640px), `100dvh` |

Preserved exactly: separate MOS column after stock quantity (Overview and Stock Snapshot), hyphen for unavailable MOS, genuine zero stays `0`, negative stock indication, provenance in the stock tooltip and `aria-label` (no repeated Verified/Unverified labels).

## Files
- `public/shared/css/sasv-stock-purchase-explorer.css` — new section UI-MOD-SPE-2 (tokens only).
- `public/shared/js/stock-purchase-explorer.js` — display helpers (`th`/`td`, classification labels, EI dates), drawer open/close/focus and badge, card metric wrapper. No loader, RPC, filter or calculation change.
- `public/shared/stock-purchase-explorer.html` — drawer and search-icon markup; asset versions `?v=20261212-ei2` (follow-up).
- `public/sw.js` — **unchanged** (protected by the PEC guard). The stylesheet is cache-first but keyed by URL, so the new `?v=20261212-ei2` (follow-up) is a fresh cache entry while the page and script are network-first: no stale pairing.
- `scripts/spe-search-browser.mjs` — the stock-tab check waited for the removed "Verified" label; it now checks the verified data attribute and the separate MOS cell/card line.
- `scripts/explorer-ei/` — synthetic browser harness and 13 regression tests.
- `scripts/inv-c1-client-activation.test.mjs` — two Explorer-owned assertions that had gone stale (label text removed in `8e715a80`; pinned asset version) now assert the current behaviour.

## Verification
`node --test scripts/explorer-ei/stock-purchase-explorer-presentation.test.mjs` (Chromium, synthetic data): alignment on all five tabs, Company-wide Stock heading/value edge, MOS hyphen and zero, negative stock, no repeated labels, label classification, EI typography and row height, search caret/focus/debounce/clear, drawer open/apply/reset/close/focus restoration, detail dialogs, Stock Value dialog, 390px cards and sheet, 768px horizontal scroll confined to the table area, asset-version and service-worker pairing.

## Remaining design exceptions
- Explorer keeps its own dedicated full-height page and tab strip; it does not adopt the EI application shell or side navigation.
- Rows are EI register height (about 34px); the Overview needs horizontal scroll below roughly 1,250px because it carries twelve columns.
- The Date Range field stays disabled on tabs where it has no meaning (Overview, Stock Snapshot, Raw Material – Receiving Stock), as before.
- The tab selector appears at ≤640px; result cards remain at ≤520px (unchanged breakpoint for the dual presentation).

## Follow-up (same day): EI search count, drawer and phone presentation

Presentation only; no loader, filter, MOS, stock or valuation logic changed.

- The "End of results" / "N of M" line under the table is removed. The row count now sits inside the search field (EI `.ei-searchcount`): `loaded of total` (total from the loader count, else the RPC `total_count` column, else `N+` while more pages remain; `0` for a search with no matches; blank while loading or on error).
- Filter drawer follows the EI popover: 300px, opens beneath the search row, plain stacked sections with the EI accent-bar legends, Reset/Done footer, no head band or close button on desktop; full-page sheet with head and close at ≤640px.
- Phones: the tab selector is the EI lens-selector style (filled accent, white text); result cards become EI hairline-divided rows with a 3px tone bar.
- Assets bumped to `?v=20261212-ei2`. `public/sw.js` remains untouched.

## Follow-up 2 (same day): classification, name column and dialogs

Presentation only; no loader, filter, MOS, stock or valuation logic changed.

- Tables now show the **category only** in the Classification column (as EI's Category column); the full path (`Raw Material › Herbs › …`) is the cell tooltip. Cards keep the two-level line. Stored values and filter codes are untouched.
- The Name column no longer absorbs all spare width (capped at 22rem, minimum 14rem); spare width is shared across columns so figures sit next to the names on every tab.
- Dialogs follow EI's product-style dialog (`.prd-dlg`): surface head with title and the item context (`code · name`), 12px radius, 36px bordered close control, 720px (history) and 460px (Stock Value) widths, full-page sheets with safe-area insets on phones. Stock Value rows become a divided list with a display-only share-of-total bar and a tinted total; amounts are as reported by the RPC.
- Assets bumped to `?v=20261212-ei3`; `public/sw.js` remains untouched.

## Final canonical client consolidation (same day)

The Explorer now uses only the surviving server contracts listed in `TALLY_MASTER_ALIAS_SPE_SERVER_HANDOVER_20261212.md`: `inv_explorer_overview_alias`, `inv_explorer_stock_snapshot_alias`, `fn_purchase_summary_alias` (category-level classification only), `inv_explorer_consumption_alias` (list and monthly detail), `fn_rm_rms_stock_alias` + `fn_rm_rms_stock_alias_count` (also used for copy), `fn_stock_purchase_value_summary`, `inv_tally_master_alias_lookup`, plus the unchanged `fn_purchase_details_filtered`, `inv_operational_stock` and `inv_material_rates_canonical_preview`.

Removed from the Explorer: the legacy-mode query branches, the `canonicalConsumption` conditional, client-side consumption aggregation, the direct-view Overview/Stock Snapshot list paths and all references to the ten retired RPCs. A failed request now shows an error with Retry; there is no alternative path. Shared helpers and the shared preview flag are untouched.

- `public/shared/js/tally-alias.js` — reusable, module-gated alias helper (batched to 500 ids, session cache, in-flight de-duplication, cancellation, never fails a list).
- Aliases appear as an accessible hover/focus/click disclosure beside the canonical name on desktop (no column, nothing rendered when there is none) and as a secondary line with a real "+N more / Show all" button on phones.
- Receiving Stock has one "Material Name" column; the original Tally name and aliases are in its supporting information.
- Stock Value follows the canonical order RM, PM, IND, UNCLASSIFIED, then Total; counts are labelled "valuation records"; nothing is aggregated client-side.
- Detail dialogs: no sideways scroll at laptop widths; ≤640px the tables become EI cards. Phone result cards match EI (tinted panel, 8px gaps, 12px radius).
- Fixed the phone scroll defect introduced with the flat-row card panel: `.spe-cards-list` had `overflow:hidden`, which let the flex column shrink it below its content and froze scrolling after the first cards.
- Tests: `scripts/explorer-ei/stock-purchase-explorer-canonical.test.mjs` plus the updated presentation tests and `scripts/spe-search-browser.mjs`; the stub rejects retired endpoints.
- Assets bumped to `?v=20261212-canon`. `public/sw.js` untouched.

## Final refinements and closure (2026-12-12)

Owner reviewed the refinements locally (synthetic preview plus real-contract preview) and accepted them, then authorised publication. Assets are `?v=20261212-refine`; `public/sw.js` is unchanged.

- **Alias information icon:** exact Executive Intelligence `.kpi-info-btn` icon (15px, same geometry, 20px round hit area, info-tinted hover/focus/open). Rendered only where aliases or a Tally source name exist.
- **Alias popover:** one viewport-aware overlay mounted on `<body>` (it was previously clipped by the table scroll container). Flips above/below, stays inside the viewport at both edges, wraps long and multiple aliases, no horizontal scroll. Hover, focus and click/touch; dismissed by Escape, outside click, focus loss, row removal or the icon leaving its scroll container; repositioned on scroll and resize. Row-click actions are unaffected.
- **Receiving Stock toolbar:** the context strip was a shrinkable flex item and touched the tabs and table; it now keeps EI-token gaps and wraps on narrow screens.
- **Receiving Stock population:** exact-zero quantities are excluded by the server (`fn_rm_rms_stock_alias` and `fn_rm_rms_stock_alias_count`, migration `20261212161244_spe_receiving_stock_nonzero.sql`, main `8e6d3687`). The client no longer filters zeros in Copy (which also dropped unavailable quantities); negative and unavailable quantities are copied as returned. Other tabs still list zero-stock materials. `source_key` is not a row identifier and is never used to deduplicate.
- **Lint:** the three write-only `LAST_RM_RECEIVING_*` variables were removed; the Explorer files lint clean.
- **Evidence:** 42 Explorer browser/static tests (synthetic Supabase stub that mirrors the server zero rule) plus `scripts/spe-search-browser.mjs`; viewports 1280, 1024, 768, 390 and 360. Synthetic results are simulation evidence, not authenticated production readback. Server-side readback (35 mapped records, 141 zero records excluded, 30+5 paging, valuation unchanged, anon denied) is recorded in the server handover.
- **Electron:** no separate release; these client changes ship in the next regular Electron release.

### Deployment status
PR #610 squash-merged to main as `bf93798f` after all CI checks passed (presentation, explorer-chromium, integrated-pec, isolated, Netlify). Production Netlify serves `?v=20261212-refine` for the page, script and stylesheet; the script contains the body-mounted alias overlay and no client zero filter; `public/sw.js` is unchanged (`hub-cache-v396`). Earlier client PR: #608 (`90debc40`). The Explorer is complete; remaining items are outside this module.

## Filter drawer, Source Kind removal and mobile alias icon (2026-12-12)

Client-only package; assets `?v=20261212-final3`; `public/sw.js`, RPCs and server contracts unchanged.

- **Drawer focus:** opening the drawer no longer focuses the first field (which expanded its dropdown on touch/narrow screens). Initial focus goes to the drawer heading (phone sheet) or the drawer container (desktop popover, whose heading is hidden). Dropdowns open only on user action; filter state is untouched; Escape/Done/close restore focus to the Filters button; Reset moves focus to Done.
- **Source Kind (Tally) removed** from the drawer, state, listener, auto-category mapping, reset logic, active-filter count and dead CSS. Nothing was persisted. The canonical RPCs still receive `p_source_kind` as `"all"` (overview/stock/value summary) or `null` (purchase/consumption), so the population and valuation totals are unchanged. Classification is via Category / Subcategory / Group / Subgroup only.
- **Mobile cards:** the EI information icon now sits beside the material name on all five tabs and opens the same body-mounted `speAliasOverlay`. The old secondary alias line and "+N more" disclosure and the Receiving Stock "Tally:" sub-line were removed (the source name is in the popover). The icon appears only when aliases or a differing source name exist; a 44px touch target is provided by an invisible extension of the 20px icon, so card height is unchanged; tapping it never activates the card.
- **Evidence (synthetic only):** 47 Explorer browser/static tests pass (new: drawer focus at 1400/1024/768/390/360, Source Kind absence and unrestricted arguments on all five tabs, 390/360 card icon, popover viewport containment, no detail modal, scroll/pagination). These are simulation results, not authenticated production verification.

**Follow-up (drawer typography):** on narrow screens the drawer fields and placeholders were 16px (an iOS no-zoom size) against 13px on desktop; they now use the EI small size (`?v=20261212-final3`). Trade-off: iOS Safari may zoom the page when such a field is focused; Android/Chrome is unaffected.
