# Stock & Purchase Explorer: sorting and name display — implementation plan

Status: PLAN, nothing implemented. Prepared 2026-12-28 against main `d126e43` and the live database (read-only checks).

## 1. Outcome

1. Every tab can be sorted by its meaningful values, over the **whole** result set, on desktop and phone.
2. The user can switch item names between **Name**, **Name (Alias)** and **Alias**.
3. What leaves the module (today: the Receiving Stock copy) follows both choices.
4. Until a user touches the new control, the module looks and behaves exactly as now.

## 2. Facts that shape the design

| Fact | Consequence |
|---|---|
| Lists load 30 rows at a time from the server (live rows: Snapshot 1,820; Purchase 1,261; Consumption 2,618; Receiving 28). None of the five list RPCs accepts a sort. | Sorting loaded rows in the browser would give a false "highest". Sorting must be done in the RPCs, before paging. |
| Displayed stock is not the list RPC's quantity: `describeOperationalStock` prefers the certified quantity from `inv_operational_stock`, and MOS comes only from there. | Stock and MOS must sort on the displayed value, otherwise the order looks wrong. |
| 1,404 materials have an alias; 20 have two; the longest is 52 characters. Many materials have none. | "Alias" needs a fallback to the name, and a rule for two aliases. |
| The only export in the module is **Copy** on Receiving Stock. The other four tabs have none. | See decision D1. |
| Installed Electron v6.9.0 calls the same live RPCs. | The database change must stay compatible with old callers. |
| The page already follows the Executive Intelligence (EI) language, which has its own sort control (`.ei-ctl-sort`, `.ei-sort-list`, `.xs-sort` headers). | Follow EI, not Stock Checker's select and arrow. |
| `public/sw.js` is protected by the PEC guard; Explorer CSS and JS are refreshed through `?v=`. | Do not touch `sw.js`; advance `?v=`. |

Timings of the heavy underlying queries, uncached: purchase + stock join about 0.6 s, all-item usage totals about 0.6 s, 12-month consumption totals about 1.1 s. Acceptable, but compute the expensive totals for all items only when that sort is chosen.

## 3. User experience

### 3.1 One new button: "Sort and view"
Placed between Filters and Search in `.filters-primary`, the same 36px button as Filters. One button, not two, keeps the search field usable at 360px. No new row or strip.

- Above 640px: button shows the sort icon and the current sort, e.g. "Highest stock"; opens an anchored popover like Filters.
- 640px and below: icon only; opens the full-page sheet that Filters uses, with the same header and Done.
- Highlighted (`is-active`) when sort or name display is not the default.

Contents, using the existing `.spe-filter-group` fieldset style:
1. **Item name** — three-part control: `Name` | `Name (Alias)` | `Alias`
2. **Sort by** — radio list for the current tab
3. **Order** — two-part control, worded for the field: "Highest first / Lowest first", "A to Z / Z to A", "Newest first / Oldest first"
4. Footer: Reset (Name, A to Z) and Done. Choices apply immediately.

Filters and this panel never stay open together. Escape, outside click, focus return and sheet scroll lock match Filters.

### 3.2 Sortable headings (desktop and tablet table)
Sortable headings contain a real button in the existing heading type, with a small arrow only on the active column and `aria-sort` on the `th`. Cycle: natural direction, reversed, back to Name A to Z. Figures and dates start highest/newest first; text starts A to Z. Alignment and column widths must not change. Headings and panel stay in step.

### 3.3 Sort fields

| Tab | Fields (besides Name and Code) |
|---|---|
| Overview | Classification, Current stock, MOS, Current stock rate, Total purchased, Avg purchase rate, Total consumed, Usage months, Last purchase date |
| Stock Snapshot | Classification, Company-wide stock, MOS, Valuation rate |
| Purchase History | Classification, Total purchased, Avg purchase rate, Last purchase date, Transactions |
| Consumption | Classification, Total consumed, RM/PM issues, Consumables out, Usage months, First month, Last month |
| Receiving Stock | Classification, Qty, Rate, Stock value (no Date: one snapshot date) |

UOM is not offered. Quantities in different units are compared as plain numbers, as printed; do not imply conversion.

Rules:
- Missing values ("–", "-", "Unavailable") are **always last**, in both directions. Negative stock is a real value and sorts first under lowest first.
- Ties: name, item id, source kind. This also fixes Purchase History, which has no tie-break and can repeat or skip rows between pages.
- Each tab remembers its own sort while the page is open. Search, filters and tab changes keep it. A fresh visit starts at Name A to Z.

### 3.4 Item name display

| Mode | With alias | Without alias |
|---|---|---|
| Name (default) | Devadaru (D) | Name |
| Name (Alias) | Devadaru (D) (Cedrus deodara) — alias in muted regular weight | Name |
| Alias | Cedrus deodara | Name, in muted text, so no row is unidentifiable |

- Two aliases are joined with " / ", alphabetically.
- Applies to tables, cards, detail dialog subtitle and copy. Remembered on the device (`localStorage` key `spe.nameMode`, guarded by try/catch and validated).
- Sorting by Name uses the text shown: in Alias mode it orders by the displayed alias or fallback name.
- Search is unchanged; it already matches name, code and alias in every mode.
- If alias lookup fails, names show; never blank.

### 3.5 Information icon: keep, only where it adds something
- Name: exactly as today.
- Name (Alias): hidden, since the alias is visible, except on Receiving Stock when the Tally source name differs (then it shows only that).
- Alias: kept, and shows the **canonical name**, so the item can always be confirmed.

### 3.6 Copy (Receiving Stock)
Copies all matching rows with the same search, filters, sort and direction as the screen, names written in the chosen mode as plain text. The heading, godown line and `Name | Qty` columns stay the same. Aliases are attached to the copied rows first (batches of 500 are handled by `attachTallyAliases`). In the default mode and order the copied text must be byte-identical to today.

## 4. Database change (one migration, applied before the client)

Extend, do not duplicate, these list RPCs: `inv_explorer_overview_alias`, `inv_explorer_stock_snapshot_alias`, `fn_purchase_summary_alias`, `inv_explorer_consumption_alias`, `fn_rm_rms_stock_alias`. The count and value-summary RPCs do not change.

Append three defaulted parameters after all existing ones:
`p_sort text DEFAULT 'name'`, `p_sort_dir text DEFAULT 'asc'`, `p_name_mode text DEFAULT 'name'` (`name`, `name_alias`, `alias`).

- In one transaction, DROP each old signature (RESTRICT) and CREATE the new one. Leaving both would make PostgREST calls ambiguous. Named calls from Electron v6.9.0 resolve through the defaults. No other SQL function calls these RPCs (checked live).
- **Start from `pg_get_functiondef` on the live database**, not from repository files. Preserve security mode, `search_path`, `jit`, `enable_nestloop`, `statement_timeout`, permission checks, row shapes, page caps and ownership. Restore grants: revoke from PUBLIC and anon; execute to authenticated and service_role.
- Whitelist sort keys per RPC. Unknown key, direction or mode raises `22023`. No dynamic SQL.
- Pattern: compute `sk_num` and `sk_txt` with CASE on the key (dates as numbers), then
  `ORDER BY CASE WHEN desc THEN sk_num END DESC NULLS LAST, CASE WHEN asc THEN sk_num END ASC NULLS LAST,` the same pair for `sk_txt`, then name, id, source kind.
- With default arguments, keep each RPC's present ordering, adding only the tie-break to Purchase. Receiving keeps its mapped-first grouping.
- Every CTE stage that re-orders the page (Overview's final select, Consumption's outer select) must carry the sort keys or a row number; otherwise the page is chosen correctly and then shown by name.
- Classification sorts by the text shown (category label), then deeper labels.
- **Stock and MOS keys** follow `describeOperationalStock` exactly: certified quantity when `VERIFIED_BOOK_STOCK` > 0, `VERIFIED_ZERO_STOCK` = 0 or `NEGATIVE_BOOK_STOCK` < 0; otherwise the reported quantity. MOS only when stock is verified, `mos_status = 'AVAILABLE'` and months >= 0.
- Those values live in private `app_private.inv_c2_serving`. Add one small `app_private` SECURITY DEFINER helper that returns item id, displayed certified quantity and MOS under the same permission check, publication switch, freshness, age and fingerprint conditions as `inv_operational_stock`; revoke from PUBLIC and anon. If the serving data is stale it returns nothing, and sorting falls back to reported quantity, matching the screen.
- Overview consumed/usage totals and Consumption totals: compute for all matches only for those sort keys; otherwise keep the page-first path so the default speed is unchanged.
- Do not alter any `v_*` view or stock-serving function: the serving layer pins those definitions.

Checks, in a transaction as an authorised viewer:
1. Default-argument output of every RPC equals the pre-change output for all pages (Purchase: same row set, stable order).
2. For every key and direction: all pages together contain each row once; order is monotonic; missing values last.
3. Old argument lists still work. anon is denied. Invalid keys are rejected.
4. First page of each sort under 2.5 s; default within 10% of today.

Record the migration in `supabase/migrations/` with the exact version the live database assigns, and keep a rollback script (previous definitions and grants) in `docs/stock-purchase-explorer/`. Applying to production needs the owner's explicit go-ahead at that step.

## 5. Client change

`public/shared/js/stock-purchase-explorer.js`
1. `SORTS`: one table per tab (`key`, label, kind `text|num|date`, heading). Panel, headings, button label and RPC arguments all read from it.
2. State: `sortByTab`, `nameMode`. `sortArgs()` returns the three RPC parameters and is spread into the four loaders **and** the copy. Do not add it to the count RPC or to the consumption monthly detail call.
3. `displayName(row)` returns `{ primary, aliasText, isFallback }`; `nameTd`, `speResultCardHtml`, `detailHeadHtml` and copy all use it. All alias text stays escaped.
4. `th()` gains an optional sort key.
5. Sort change: `resetPages()` and `reloadActiveTab()`, whose stale-request guard already covers races; scroll both lists to top.
6. Name-mode change: re-label loaded rows in place, as `relabelClassification` does, with no reload and no scroll jump. Reload only when the current sort is Name and the change enters or leaves Alias mode.
7. `aliasInfoHtml` follows section 3.5, including its accessible label.

`public/shared/stock-purchase-explorer.html`: button and panel markup; advance both `?v=` values together.

`public/shared/css/sasv-stock-purchase-explorer.css`: reuse the Filters button and panel rules by extending selectors. Only `--sasv-*` and `--ei-fs-*` tokens; no new colours, fonts or literal sizes. Phone targets at least 40px, as Filters.

No change to `sw.js`, `tally-alias.js`, `operational-stock.js`, Stock Checker or EI.

## 6. Tests (`scripts/explorer-ei/`; baseline today 48/48 pass)

Extend `explorer-stub.js` to honour the three parameters across its 150 rows, sorting on displayed stock. Add a new `stock-purchase-explorer-sort-view.test.mjs`:
- every field, both directions, each tab: order correct **across page boundaries**, no duplicate or lost rows, missing values last
- heading cycle, `aria-sort`, keyboard use, panel and headings in step
- sort survives search, filter and tab change; rapid changes never show stale rows
- three name modes in table, cards and dialog; two aliases; no alias; failed lookup; escaped text
- icon rules; mode remembered after reload; corrupted stored value falls back to Name
- copy follows sort, direction and mode; default copy identical to today
- 1440, 768, 390 and 360px: no page overflow, search still usable, sheet behaves like Filters
- untouched defaults: column widths and alignment as before

Update the existing version-pin test to the new `?v=`. Also run `spe-search-focus`, `inventory-consumer-preview`, `inv-c1-client-activation`, `c2-preview-flag`, the PEC protected-path guard and eslint. Compare before/after screenshots at 1440 and 390 for all five tabs, light and dark.

## 7. Delivery order

1. Server: write migration and rollback, run section 4 checks, **owner go-ahead**, apply, re-check live. Old clients keep working throughout.
2. Client and tests on `claude/trusting-ptolemy-ruo5w4`; full checks and screenshots.
3. Pull request to main with migration record, client, tests and this plan. CI and Netlify preview green; owner looks at the preview.
4. Merge. Netlify publishes `public/` to the PWA from main. Confirm the live HTML carries the new `?v=`, and that an installed PWA shows the feature after reopening.
5. Electron: no version bump or release here. The files ship in the next regular release; add a line to its notes.

Rollback: revert the client PR first, then, only if needed, run the SQL rollback. The extended RPCs are harmless to the old client, so the client can be reverted alone.

## 8. Decisions for the owner

- **D1 — exports.** Only Receiving Stock has an export (Copy). Recommended: make it follow the new choices now, and treat a CSV export for all five tabs as a separate addition. If wanted in this release, use EI's Export button and page through the same RPCs with the same arguments, so it inherits sort, filters and name mode.
- **D2 — information icon.** Recommended: keep it as in section 3.5.
- **D3 — default view.** Recommended: Name, A to Z, as today.

Out of scope, noticed: Purchase History filters only by Category; Subcategory, Group and Subgroup are ignored by its RPC today.

## Delivery record (2026-12-28)

- Migration `20261228175553_spe_server_sort_and_name_mode` applied to the live database with the owner's approval. The live function bodies match the file (md5 of `prosrc`).
- Live read-only check as a permitted viewer: 88 sort calls across the five tabs, no errors, slowest 0.86 s.
- Before applying: ordering, paging, missing-values-last, rejection and grant checks ran on a local PostgreSQL copy with synthetic data; live column types were compared with it.
- Rollback: revert the client first, then run `SPE_SORT_ROLLBACK_20261228.sql`.
- One change from the plan: on wide screens the "Sort by" list is in two columns, so the whole panel fits without scrolling.
