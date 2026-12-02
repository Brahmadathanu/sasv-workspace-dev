# Finance classification analytics and Sales wording: client receipt

Package: `FINANCE_ANALYTICS_AND_SALES_WORDING_CLIENT_ASSIGNMENT_20261129.md`. Branch `claude/kind-tesla-e7my36`, base main `292944b`. Draft PR only; not merged, published or released. No server, Electron, Sales Viewer, service-worker or PEC change.

## Changed paths
- `public/shared/js/executive-mis-dashboard.js`, `public/shared/executive-mis-dashboard.html` (asset query `ei-r8-class-1`), `public/shared/js/executive-intelligence-model.js` (`ei-r8=6`).
- Fixture `scripts/mis-c1/ei-debtor-fixture.mjs` (canonical RPC mock); new `executive-intelligence-finance-classification.test.mjs` and `capture-finance-classification.mjs`; wording and request-set expectations updated in existing EI tests.
- Evidence: `docs/executive-intelligence-r2/finance-classification/` (320/390/768/1440, Finance and Overview, synthetic fixture).

## Finance
- Layers icon in the Finance toolbar, shown only while the receivables scope is active. It toggles an analytic view in place of the ledger (same region, same scroll); the ageing summary is not duplicated while it is on.
- One call to `ei_finance_classification_breakdown`: Finance search, classification selectors/partition and (only when ageing is on) as-of, bounds and age range are carried. Latest-wins request key, 42501/22023/empty/error states, retire on tab change, revoke and leaving receivables.
- Group by region, godown, state, district, area or type; sort and direction are display-only. Bill, ledger and debtor counts labelled; outstanding, share (negative or over 100% preserved), oldest age; ageing buckets and undated amounts under "Ageing detail". Shows report date, age as-of date and "Current active classification".
- A group name drills back to the existing ledger through the existing classification filter (unclassified group sets the unclassified partition, no selectors). No new export route.
- Overview: the existing "Receivables cover of payables" caption now reads "Classified X · Unclassified Y · Analysis" (no new card or height; opens the analysis). One extra bounded call, only with Overview and Finance rights. No KYC link.

## Sales wording
Removed the "Not certified" chip and column/tooltip wording on Overview trend, Summary, Products, History, Territory, Exceptions and CSV scope notes. Now "Recorded sales", "Source-reported amount", "No sales recorded for selected period". Data Health keeps a single "Import coverage not independently verified" statement. Internal enums, calculations, CSV protection, partial-month and unavailable-value handling, and Materials valuation "not a certified total" semantics are unchanged.

## Verification (local fixture, Chromium)
`node --test scripts/mis-c1/*.test.mjs scripts/mis-g7-reporting/*.test.mjs`: 307 run, 295 pass, 1 skipped, 11 fail on the first full run. Nine failures were WebKit, which is not installed in this container (`Executable doesn't exist`); two were genuine and are fixed (toolbar order expectation, 320px search width). Re-run after the fixes: new, R5 and R8-access suites 56 of 56 pass. WebKit, hosted CI, authenticated preview and installed PWA are not evidenced here.

## Limitations and owner decisions
- WP10: pins are owner-governed and not added. Final client blobs: html `d7a38de016f4dde0eaba3748e31a563ac57c4e73`, dashboard js `94d171654a4dd92419dfa9ae8937ac6704cf9db0`, model js `09ca386412e0045f57ffdd200a07592face9d16e`.
- At 360px and below the icon joins the row-count line (24px) instead of squeezing search: that line is about 9px taller, only on receivables.
- Live preview not run (needs an authenticated session); fixture preview: `node scripts/mis-c1/serve-ei-preview.mjs fixture`.

## Correction: drill-down parents
Drilling into godown, state, district or area now fills Region, Godown, State and District from the canonical `ei_debtor_lookups` records only (each record's own parent keys). Godown is set only when exactly one active coverage link serves the district; otherwise it stays unset and the drawer still shows the applied District. The drawer always mirrors the ledger filters; Clear all resets both. Tests: drill (area, district, godown), analysis carries the same selectors, Clear, multi-godown district, drawer fit at 320/390/768/1440. Chromium pass; WebKit not installed here.

## Finance analytics and Sales wording — owner-accepted integration, 30 November 2026 IST

PR #561 accepted by owner, final head 90337279fafb7ff73a446005483ca834449ba5aa, squash merged e471eb0cc8e76174c26dcf3b4431fc2d8e0919d5. Final hosted checks all successful: WP10 46296229066, EI reporting/C1 46296229078, PEC integrated 46296229115. Exact three client blob pins approved in ee7c2b853b6ba7b695788b57c293dacd948b4930; nested KYC dialog wait test corrected in final head, no client blob changes. Finance compact analytics toggle, six dimensions, canonical drill-down parent selectors including unique active godown coverage only, unclassified partition and Clear parity; Overview inline classification; neutral Sales wording with meaningful coverage caveat in Data Health. Owner accepted narrow-phone 9px row accommodation. Server migration 20261129162821 remains live. No further Claude work needed for this package. Authenticated production PWA, actual Netlify deployment and Admin Console assignment/revocation still not independently verified; no Electron release or Sales Viewer retirement. Resume owner-led tab-wise refinement from main; retain primary visual acceptance 3/10 with completed Finance/Overview enhancements, pending integrated production smoke. No unrelated changes.
