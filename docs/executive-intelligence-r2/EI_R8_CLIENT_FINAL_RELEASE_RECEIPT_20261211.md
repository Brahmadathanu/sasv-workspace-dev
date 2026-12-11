# Executive Intelligence R8 client: final release receipt (11 Dec 2026)

**Status: released, owner-accepted and closed (11 Dec 2026).**

This is the single current record of the Executive Intelligence (EI) R8 client. It supersedes the intermediate client receipts for the Management Alerts lens. The owner accepted the local design and behaviour on 11 Dec 2026. No server, migration, rule, dispatcher, ETL, Costing, MRP, PEC, inventory-recovery or authorization change is part of this release.

## What the client now is

- **Lenses:** Overview, Finance (with Debtor KYC), Sales Performance, Materials Inventory, Finished Goods, Production Performance and Management Alerts, as accepted in the earlier R8 rounds. Their analytical tables, filters and exports are unchanged by this release.
- **Management Alerts:** one lens with two tabs (Business alerts, Data integrity), the Finished Goods tab-bar tint, a Basis dialog in place of explanatory text, a labelled Comparison select (Month to date, Financial year to date), a status dot, single-line rows, the row count inside the search field, an icon filter drawer, and a click-to-open detail dialog. The table fills the free height so a vertical scrollbar is avoided on wide screens; on narrow screens the page is the only vertical scroller.
- **Overview card:** compact, clickable, status chips and group tiles, top assessments in the server's order. It reads the same response as the lens.
- **Originating lenses:** no alert strips. Management Alerts appear only on the Overview card and in the Management Alerts lens. The canonical assessment decides the alert state; the originating lens keeps the investigation detail. Commercial dormancy and the Sales Exceptions thresholds stay analytical and are labelled as such.

## Live Management Alerts contract

- **Retrieval:** `public.ei_management_alerts()` (no arguments), one shared request with in-flight sharing, a 120 s reuse window and latest-wins; Refresh View only re-reads. Measured in the browser against the live service: one request, about 130 to 180 ms.
- **Server dependencies:** PR #594 (canonical architecture and performance recovery) and PR #596 (evidence and metadata closure; migration `20261211125141`, RPC fingerprint `5091c209459bb2314c01d73ec1ed6b3c`). Authoritative contract: `MANAGEMENT_ALERTS_R8_DEPLOYED_CLAUDE_HANDOVER.md`.
- **Consumed from the server:** key, kind, area, rank, title, label, summary, implication, next step, unit, findings, state, severity (review only), scope (period, grain, basis, godown codes, completeness), `presentation_mode`, condition, denominator, comparison, exposure, affected entities (names and classification paths), `evidence_detail` (explanation, reason codes, counts, expected next refresh), deep link and `assessment_refresh`.
- **Presentation modes:** an overall comparison leads with the financial change and its percentage, with the qualified population of one under Evidence and publication; counts lead for the other modes; exposure uses the supplied basis and is never summed.
- **Retired client logic:** the kind and area tables used for classification, key-suffix period inference, derived Sales review prompts, invented severity or ranking, hardcoded units and title-cased controlled codes. Display-only plumbing remains (area display names, status wording, rank ordering, counting).
- **Semantics kept:** business state and publication state stay separate; null never becomes zero; withheld values are never rebuilt; unavailable is never read as "no findings"; no acknowledge, resolve, dismiss or assign action exists. The number of assessments is permission-dependent (33 for a full executive: 20 Business, 13 Data integrity).

## Known source-evidence limitations (accepted; not client defects)

Fourteen published assessments are legitimately source-unavailable and show "Not available" with the server's own explanation: the twelve Sales comparisons (MTD and FYTD), Finished Goods zero stock, and the Sales projection reconciliation. They depend on source governance recorded in `MANAGEMENT_ALERTS_R8_EVIDENCE_METADATA_ACCEPTANCE.md` (uncertified zero-Sales dates, historical SKU and godown identity exceptions, incomplete Sales certification, the sparse-stock convention and projection refresh timing). The client does not compensate for them.

## Verification

- Focused and consolidated results are recorded in the pull request that merged this receipt.
- Final contract tests live in `scripts/mis-g7-reporting/executive-intelligence-r8-alerts-redesign.test.mjs` (40 tests), including presentation modes, names and paths, SKU and godown wording, source-unavailable explanations, MTD and FYTD across every publication state, the single vertical scroller on narrow screens, request counts, session isolation and unknown future keys.
- Synthetic fixture modes: `scripts/mis-c1/ei-production-fixture.mjs` (all, clear, unavailable, nokyc, nokycdrill, nosales, financeonly, states, legacy, unknownstatus, evidence).

## PWA release

- The EI page is network-first in the service worker. Its script and imported modules carry version pins in their URLs (`executive-mis-dashboard.js?mis-c1=ei-r8-prodalerts-15`, `executive-intelligence-model.js?ei-r8=23`, `ei-production-model.js?ei-prod=2`, `ei-alerts-model.js?ei-alerts=6`). Each differs from the pin on the previous main, so an installed PWA fetches the new modules and never pairs new code with a cached older module. `public/sw.js` and its cache name (`hub-cache-v396`) are intentionally unchanged: it is pinned by other protected suites and EI never needed a cache-name advance. No Electron, package version or installer change is part of this release.
- Deployment is the existing Netlify publish of `public/` on merge to main. Production verification is recorded in the closing report for the release.

## Deferred, separately governed

Sales source certification and historical identity mapping, the FG sparse-stock convention, the Sales projection refresh schedule, historical Finance deterioration provenance and packing-material continuity. Each is tracked in the server acceptance register and is not client work.

## Release and acceptance record

| Item | Value |
|---|---|
| Client PR | #597 (squash-merged) |
| Merged commit | `47a80dab9b07b1f955dcbfd11fde4b27c60ef4b2` |
| Server dependencies | PR #594, PR #596 (migration `20261211125141`, RPC fingerprint `5091c209459bb2314c01d73ec1ed6b3c`) |
| Hosted CI on the PR | `reporting`, `integrated-pec`, `wp10-offline` passed after two guard-test corrections (protected-file allow-list and Sales isolation slice marker); Netlify header and redirect rules passed |
| Hosted CI after merge | `package`, `integrated-pec`, `hosted-provenance` passed |
| Local consolidated EI regression | 573 passed; the one failure (the Sales isolation slice marker) was corrected before merge |
| Source guard | exact blob pins for this branch in `scripts/wp10-g2-safeguards/ei-approved-delta.mjs`, with a test |
| PWA | Netlify production served byte-identical page and module assets (pins `ei-r8-prodalerts-15`, `ei-r8=23`, `ei-prod=2`, `ei-alerts=6`); `sw.js` unchanged (`hub-cache-v396`, `no-cache` header) |
| Owner acceptance | **Authenticated production PWA verification completed by the owner on 11 Dec 2026; the released client is accepted.** |

No further client, server, cache, Electron or deployment change is requested. Executive Intelligence R8 is closed.
