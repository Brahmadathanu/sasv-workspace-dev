# EI R8 Materials Inventory and Finished Goods: owner-led local refinement receipt

Branch `claude/ei-r8-materials-fg-refinement`, base `f11538142a8cf9ef9019eb547319be1074ce7152` (PR #579, merged functional baseline). `origin/main` had not moved from the base when this package was prepared. This is a client-only refinement of the six modes after the owner inspected and accepted each one interactively; the per-mode record is `MATERIALS_FG_R8_REFINEMENT_ACCEPTANCE_LOG.md` (kept as written). Historical PR #579 receipts are unchanged.

## Status
All six modes accepted by the owner on 2026-12-08 (Materials: Stock, Analysis, Exceptions; Finished Goods: Stock, Coverage, Distribution). Delivery: one draft PR for ChatGPT's independent review, governance closure and merge. Not merged, no database change activated, no production deploy, no Electron release.

## Accepted refinements by mode
- **Materials > Stock:** read-only as-of pill (scope and per-source dates in its info popover); Sales-style sort button; row counter inside the search field; one-line register rows with muted code; detail in the dialog; Sales-style tab strip.
- **Materials > Analysis:** two equal-height frameless panels (composition and subcategories, largest items); all subcategories shown (no Show-all toggle); "left out, no usable value" link into Exceptions; fits one screen at 1280x720, one scroll region on narrow screens.
- **Materials > Exceptions:** two equal-height panels (Quantity and value; Classification and identity), one row per check with dot, explanation, share bar, count and chevron into Stock; KPI strip Items, Checks with findings, Left out of the value.
- **Finished Goods > Stock:** compact one-line rows (pack as muted text), neutral coverage chip with info instead of a warning banner, status column, redesigned SKU dialog (status header, four stat tiles, by-location table, coloured months-of-stock text, unavailable never shown as zero).
- **Finished Goods > Coverage:** SKUs by months of stock (stacked bar, bordered clickable rows with chevrons into Stock) beside the whole-business stock reconciliation; explanatory text in info icons; the other-manufacturing-unit statement stays visible.
- **Finished Goods > Distribution:** duplicate notice removed; stock value by location as three compact two-line tiles (IK, KKD, OK, each its own hue, clickable into Stock, share bar on the bottom edge, units in the tooltip); one-line legend; one-line rows; coloured heat text; fits one screen at 1280x720.

## Shared improvements
Filter drawer gains Reset and Done (as Sales Products); panel modes are frameless with a single scroll region at <=900px; the stock toolbar (filter, sort, search with row count, export) stays on one row on phones (<=640px, Materials and Finished Goods only); `xsAsOf` accepts an extra chip and note; `fgReconHtml` keeps a `div.xs-recon` wrapper. Typography stays on the token ladder (12px floor, no palette literals).

## Server contract compatibility
No server, schema, migration, RPC, permission, RLS or cron change. The client still calls only the already-live corrected contracts; stock valuation, classification, forecast-completeness semantics, sparse-stock interpretation, active/inactive/other-unit separation, reconciliation rules, source-date reporting and complete-scope export verification are untouched. Missing observations are never converted to zero. No consumption, turnover, ageing or movement metric was added.

## Behaviour changes to note for review
- The Finished Goods "Period transfers into finished goods are reported in Production Performance" statement is now an info-popover note, not a link (owner found the link confusing). `executive-intelligence.test.mjs` asserts the note and that no navigation link remains.
- The Finished Goods row dialog no longer uses `.ei-rec-row`; the phone record-card test counts `.xs-dstat` tiles as well.

## Cache versions (advanced once)
`public/shared/executive-mis-dashboard.html`: script key `mis-c1=ei-r8-stock-2` to `mis-c1=ei-r8-matfg-1`. `executive-intelligence-model.js?ei-r8=20` and `ei-capabilities.js?ei-r8=1` are unchanged because those files are unchanged. `public/sw.js` is untouched; the PWA cache regression (`executive-intelligence-debtor-kyc.test.mjs`) now lists `ei-r8-stock-2` among the stale cached entries that must not be served. Assertions updated in `static`, `r5-maturity`, `r5-visual`, `r8-access` and the KYC PWA test.

## Tests (Windows, Chromium; WebKit binary unavailable)
Run per file (a single combined `node --test` run hung after ~4 minutes on this machine and was killed; that was an environment issue, not a test result).
- **Passing:** all `scripts/mis-g7-reporting` files (R8 stock 32/32, R8 access 24/24, executive-intelligence 44/44, R5 18/18, R5 maturity 10/10, R5 visual 6/6, static 8/8, R7 parity, live, finance classification, all Sales files, Territory/Data Health/Exceptions), `scripts/mis-c1` (50 + 5), PEC contract tests, `wp10-client-release-contract`, WP10 browser/classification/client-units/sw-delivery/phase1-inventory/wp11 files.
- **Introduced regressions found and fixed:** a palette literal and two sub-12px font sizes in the new tile CSS; legacy assertions of pre-refinement markup (toolbar order, FG dialog rows, scope-note text, transfers link).
- **Pre-existing, identical on the base commit (verified in a clean base worktree):** nine `webkit:` tests in `executive-intelligence-debtor-kyc.test.mjs` (environment: WebKit absent); `pec-r12-preview-contract` (Windows path separators); `wp09-protected-sw-pin` (service-worker pin governance); `wp10-g2-safeguards` `draft-sql-static`, `guards`, `horizon`, `preview`, `provenance`, `phase1-registration` (shell/git environment and pin governance).
- **Protected-file governance requirement (new):** `wp10-g2-safeguards/source.test.mjs` S4 reports `public/shared/executive-mis-dashboard.html` as an unapproved changed client file. Expected for any reviewed EI client change; the pin list in `scripts/wp10-g2-safeguards/ei-approved-delta.mjs` was deliberately not edited. Required action for ChatGPT: approve and pin the blobs below.

| Path | Base blob | Proposed blob |
|---|---|---|
| `public/shared/executive-mis-dashboard.html` | `85d2de415787467695abb4623d6173812add5c91` | `5aa11774186f3048a98cc9e195d5e328d1f3c91f` |
| `public/shared/js/executive-mis-dashboard.js` | `f087534bd432b37e33180335e2932e3df99fcbb1` | `80be45109f6d39b4523a46053b2558e06d0c205a` |

## Visual evidence
`evidence/materials-finished-goods-r8-refinement/`: 30 synthetic-fixture screenshots (index.json): six modes at desktop 1280x720, tablet 820 and phone 390; filter drawers and row dialogs for both lenses (desktop and phone); incomplete-stock Distribution, unclassified and incomplete reconciliation, and the installed-contract Materials state. Generated by `scripts/mis-c1/capture-r8-matfg-refinement.mjs`. Verification used the fixture preview only; the live preview was not exercised.

## Limits
Synthetic fixtures only; WebKit/Safari and screen readers not tested; no live-data visual check; timings not benchmarked.
