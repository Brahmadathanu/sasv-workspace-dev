# EI R8 — Sales scope and Territory filter closure: client receipt (3 Dec 2026 IST)

Client only. Controlling assignment: `SALES_SCOPE_TERRITORY_CLIENT_CLOSURE_20261203.md`. Base `origin/main` `c24464c6`, one new branch `claude/ei-r8-scope-territory-closure`, one draft PR. No server object, migration, permission, `sw.js`, global CSS, Costing/PEC, Tally/ETL, Electron or legacy Sales Viewer change. No pin approved or registered here. Asset query versions (`?mis-c1=ei-r8-shell-1`, `?ei-r8=9`) were left as governed (five tests pin them; PR #566 shipped content changes under the same versions); ChatGPT to decide whether the pin registration needs a bump.

## A — One editable as-of pill
- `asOfPill()` (the accepted Summary pill) renders in Summary, Products, History, Territory, Exceptions and Data Health; exactly one `#salesAnchor` per view, in the scope row, never in the drawer (the drawer's Period section is removed).
- Canonical state `SX.anchor` (empty = latest mapped day). Shown value = pinned date or the resolved latest day; `min`/`max` are the mapped range; an out-of-range entry is refused with the existing notice and never sent. A **Latest** control appears only while a date is pinned and returns to the default.
- The date is scope, not a filter: it is excluded from the drawer count and the chips; drawer **Reset** and the **Reset all** chip keep it. Products pin/invalidation, request args and export consistency run through the unchanged `salesFilterChanged` path.
- Territory with Period = Custom: the pill is disabled and blank ("the custom From/To range is in use"); From/To stay authoritative and no ignored date is sent or shown. Leaving custom restores the chosen date.
- Data Health: its attribution, coverage and facility sections take the anchor, so it gets the pill (moved from the drawer, not invented) with a tooltip stating that refresh status always shows the latest run; the now-empty drawer is not rendered.

## B — Territory filters
- Root cause of "only region and godown": the controls existed (model and drawer already had all six assigned levels), but the desktop popover was bounded only by `max-height` below its button, so on a 1280x640 window it ran past the bottom of the viewport and the Customer territory block was cut off and unreachable. The popover is now fitted to the room under its button (scrolls inside), 680px wide on desktop (minus the rail), and unchanged as a full-page sheet on phones.
- Two sections: **Selling location** (Selling region, Selling godown) and **Customer territory (current valid KYC)** (Assigned region, Assigned godown, State / UT, District, Area, Debtor type). Chips read `Selling region:` / `Assigned region:` etc.; the model's `ASSIGNED_LABELS` were renamed accordingly. Selling and assigned selections are independent; cascades (region -> godown/state, state -> district, godown coverage narrows districts, district -> area, debtor type independent, descendants cleared with the existing notice) are the unchanged canonical model.
- Lookups: while loading the levels say "Loading..."; if the Territory request fails they say "Unavailable" with a Retry in the section; a level whose parent is chosen but has no children says "None configured". No new contract and no lookup values invented; assigned filters remain Territory-only (History, Exceptions and Products offer none).

## C — Dependency hints
Removed the "Choose Category/Subcategory/Group first" and "Choose State/District first" helper lines from the shared drawer renderers (the only EI occurrences; audit of every EI drawer, including Finance, Inventory, Finished Goods and the debtor register, found no others). Fields remain disabled until their parent is chosen, keep labels, and the real invalid-selection notice remains. KYC data-entry validation text is untouched.

## Changed paths
`public/shared/executive-mis-dashboard.html`, `public/shared/js/executive-mis-dashboard.js`, `public/shared/js/executive-intelligence-model.js` (labels only); tests `scripts/mis-g7-reporting/{executive-intelligence, -live, -r5, sales-performance-r8, sales-performance-territory, ei-number-presentation}.test.mjs` (drawer date, health drawer, chip labels, reset keeps date); new `scripts/mis-g7-reporting/ei-scope-territory.test.mjs` (10 tests); this receipt. The seven pre-existing CRLF `supabase/migrations/*` working-copy changes were left untouched and uncommitted.

## Verification (local Windows, Node 24.5, real Chromium 151 via Playwright 1.62.1 core; WebKit not installed here)
`node --test scripts/mis-g7-reporting/*.test.mjs scripts/mis-c1/*.test.mjs`: **400 tests, 389 pass, 9 fail, 2 skipped.** The 9 failures are exactly the WebKit cases of `executive-intelligence-debtor-kyc.test.mjs` (`webkit-2336` executable missing); every Chromium case passes. The 2 skips are the pre-existing `executive-intelligence-r8-n1` skip. Hosted CI installs WebKit and must confirm those 9.
New `ei-scope-territory.test.mjs` (10/10): one date input per view and none in the drawer; bounds, latest default, Latest control, out-of-range refusal; date excluded from the count, kept by Reset and Reset all, Products re-pinning, shared across views; Territory custom period; Data Health scope truthfulness; Selling vs Customer territory sections, all eight fields, independence and cascades, chips, count and export parity; lookup failure, Retry and recovery; no `Choose ... first` anywhere (Sales and Finance, Inventory, Finished Goods drawers); every Territory filter reachable at 1280x600, 834x1112 and 390x844 without horizontal overflow.
Existing tests changed (intent kept): drawer-date steps now use the scope pill; Data Health has no drawer; chips and labels (`Selling region`, `Assigned region`, `Assigned godown`, `Any state / UT`); Reset keeps the date.
Governance suites were not part of this package's change surface (the three client blobs are not yet pinned, so `wp10-g2-safeguards/source` S4 reports them unpinned as expected). Evidence: in-app browser observation of the Territory drawer at 1280x640 (both sections, popover bottom inside the viewport) plus the automated viewport checks above.

## Protected client blobs (none pinned or approved here)
- `public/shared/executive-mis-dashboard.html` `b1ababf67b6a3895b2cff31c6c9d6e681392c791`
- `public/shared/js/executive-mis-dashboard.js` `29fb973f28e40dd684bca62ab72c775607962c71`
- `public/shared/js/executive-intelligence-model.js` `09ccce0d07ebe134a0ffd657392effc96369572b`

## Independent integration — 3 December 2026
Reviewed original head 6cb83bc63f02f16c08960426b17ce5a09b3e298f, all three original blobs matched. Service worker unchanged; EI scripts are cache-first, so advance dashboard to ei-r8-shell-2 and model to ei-r8=10. Five existing cache assertions updated, including previous-release cache entries in the PWA test. Exact branch-only WP10 pins registered with committed/working equality unchanged. Final blobs (supersede earlier receipt):
- public/shared/executive-mis-dashboard.html 3c05faafcc0a1e8cb4f596f0ddfa016f45f5416b
- public/shared/js/executive-mis-dashboard.js c5f8251e7c30f9f8eb4953595fa5b8bb8df5a1ed
- public/shared/js/executive-intelligence-model.js 09ccce0d07ebe134a0ffd657392effc96369572b
Hosted regression and WP10 checks required on this integration commit before merge. No authenticated browser or production deployment verified by reviewer yet.
