# Materials Inventory and Finished Goods R8: owner refinement acceptance log

Branch `claude/ei-r8-materials-fg-refinement`, base `f11538142a8cf9ef9019eb547319be1074ce7152` (PR #579). Sequence: Materials Stock, Analysis, Exceptions, then Finished Goods Stock, Coverage, Distribution. A mode listed as accepted is not to be changed by later work without the owner reopening it.

## Accepted
| # | Mode | Accepted | Refinements |
|---|---|---|---|
| 1 | Materials Inventory > Stock | 2026-12-08 | Read-only as-of pill with scope and per-source dates in its info popover. Sales-style sort button and popover after the filter button. Row counter inside the search field. One-line register rows (name with muted code); classification, source and status detail in the in-page dialog. Sales-style tab strip (ANALYSE: Stock, Analysis; REVIEW: Exceptions), 36px minimum touch height. |
| 2 | Materials Inventory > Analysis | 2026-12-08 | Fits one screen at 1280x720 and 1366x768 with no inner scrollbar. KPI strip (known value, largest category, top-10 share, without a usable value). "Where the value sits": stacked category bar, drillable category legend, all subcategories as drillable bars. "Largest items": top-10 compact table with category swatch, share and cumulative. Both cards equal height. Items without a usable value linked to Exceptions from the card header. Filter drawer gains Reset and Done (Reset keeps the search). |
| 3 | Materials Inventory > Exceptions | 2026-12-08 | Two equal-height panels (Quantity and value; Classification and identity), one row per check with dot, one-line explanation, share-of-items bar, count and chevron into Stock; clear checks muted with a tick. KPI strip: Items, Checks with findings, Left out of the value. Fits one screen at 1280x720. |
| 4 | Finished Goods > Stock | 2026-12-08 | One-line register rows (SKU name with muted pack; pack column kept only for phone cards). Single-group tab strip with no ANALYSE caption. As-of pill with a neutral source-coverage chip ("N SKU-locations without a forecast", explanation in its info icon); the Production Performance pointer moved into the pill info. SKU detail dialog rebuilt: status-coloured header, four figure tiles, By location table with coloured cover text instead of chips, one type scale. |
| 5 | Finished Goods > Coverage | 2026-12-08 | Two equal-height frameless cards: SKUs by months of stock (stacked bar, one-line rows, bordered rows with a chevron where a status opens Stock; zero-count statuses are plain text) and Stock reconciliation (active, inactive, other-unit, total, reconciled badge). Explanatory paragraphs moved into info icons; the other-manufacturing-unit statement and the whole-business scope wording stay visible. Fits one screen at 1280x720. |
| 6 | Finished Goods > Distribution | 2026-12-08 | Duplicate coverage notice removed (shown once as the neutral chip under the as-of pill). Stock value by location as three compact two-line tiles (label and share, value; share bar along the bottom edge; units in tooltip), each with its own hue (IK teal, KKD blue, OK green), clickable into Stock, with an info icon. One-line legend (full wording in tooltip). One-line SKU rows with the pack as muted text; months-of-stock cells as coloured text, no second stock line. Fits one screen at 1280x720; single scroll region on narrow screens. |

## Shared code touched by #1 to #3 (check when reviewing later modes)
- Analysis and Exceptions (panel modes) drop the register frame (`.inventory-table-shell:has(.xs-an)`) and, below 900px, drop the shell height so only one scroll region remains. Finished Goods modes using `.xs-an` inherit this.
- Filter drawer footer (`stockDrawerBodyHtml` Reset and Done, `xsClear(p, "filters")`) is shared with Finished Goods and the Exceptions mode.
- `xsAsOf` pill, `stockSortHtml` and the stock sort popover, the in-search `RowCount`, and `stockBarHtml` tab strip are shared with every Materials and Finished Goods mode. Finished Goods gets the same pill, sort (short labels) and tab strip (single ANALYSE group) and is not yet owner-reviewed.
- `inventoryTableHtml` (register) is Stock only.

- `xsAsOf(f, scope, extra, noteDetail)` gained two optional arguments (FG uses them for the coverage chip and the transfers note). `fgGapsHtml` now returns a chip, not a banner.

- `fgReconHtml` now returns a panel inside a `div.xs-recon` wrapper (tests select `.xs-recon`). Coverage rows use `.xs-lg-row` with an added chevron column inside `.xs-an` only.

## Pending
None for mode acceptance. All six modes accepted in production PWA by the owner on 8 December 2026. PR #580 merged at `f2bf16918ab7caa1cb3701121a51a40da70c77f7`; reviewed head `737328017f273693b11c380eb791f8e4e4c8b9d8`. WP10, EI reporting/C1 and PEC integrated CI all passed (runs 48066357089, 48066357224, 48066357074). Final exact client pins approved; unavailable stock observations and unknown exception checks clarified. No database or Electron change. Both lenses locked; next Production Performance and Management Alerts, followed by integrated R8 review.

Cross-mode note (2026-12-08): on phones (<=640px) the stock toolbar (filter, sort, search with row count, export) stays on a single row in Materials and Finished Goods Stock; Sales Performance is untouched.
## Legacy test debt (resolved in consolidation)
- `executive-intelligence.test.mjs`, `executive-intelligence-r5.test.mjs` and `executive-intelligence-r5-maturity.test.mjs` assertions were updated to the accepted layout. Remaining failures are pre-existing or environment-related and are classified in the receipt.
