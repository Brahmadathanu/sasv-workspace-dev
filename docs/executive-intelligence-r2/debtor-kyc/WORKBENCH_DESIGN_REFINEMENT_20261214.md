# Debtor KYC — local design refinement and acceptance receipt (14 Dec 2026)

PR #609, `feat/debtor-kyc-workbench`. Client only: no server, permission, contract, registry or service-worker-list change. Not merged; no Electron release.

## What changed (presentation and interaction only)
- **Debtors**: Executive Intelligence toolbar (filter drawer, sort, search with counter, actions menu), ID column, EI-style table, phone cards (compact), page-level scrolling on phones with a pinned toolbar.
- **Profile modal**: full-page modal over the whole module; Profile / Aliases / History sub-tabs (dropdown below 700px, full-width strip); cards Classification, Profile details, Verification, Reason & save; two-column equal-height layout from 1100px.
- **New debtor**: stepper header, Identity and Reason & create cards, live Existing-debtors panel (single scrollbar, full-width rows); creation still sends only name and reason.
- **Masters, Commercial terms, Tally ledgers**: same frame — sub-tab strip, filter drawer before the search field, counter inside the search field, shared table style, record editors as full-page modals.
- **Commercial terms**: debtor finder accepts a name or a debtor ID.
- **Reasons**: every reason field starts from an editable template (Marketing KYC completion, New debtor onboarding, Ledger alias maintenance, Bulk classification, Classification master maintenance, Commercial terms update, Debtor override withdrawn, Tally ledger reconciliation). A cleared reason is still refused with “Enter a reason”.
- **Unsaved input**: one shared discard prompt on Back, Cancel, Prev/Next, section change and Esc; Esc works straight after a modal opens or a prompt closes.
- Contracts preserved: both KYC entry points non-financial regardless of Finance permission; permission, verification, amendment, identity, classification and export controls unchanged; Region and Godown remain read-only.

## Cache busting
`?v=20261214-kyc6` on the Debtor KYC modules and `kyc=20261214b` on the EI dashboard script; exact client blobs for `executive-mis-dashboard.html` and `executive-mis-dashboard.js` re-pinned in `EI_DEBTOR_KYC_CLIENT_BLOBS`.

## Delivery and hosted verification
- Implementation commit `3ff9e142`; pin correction `cf31c860` (the first push failed three hosted guards — protected files, shared-components byte-identical, WP10 S4 — because the branch's own exact-blob list `EI_KYC_WORKBENCH_CLIENT_BLOBS` still held the previous blobs of the eleven refined client files; local runs had compared the uncommitted tree. Only those eleven pins were updated, no assertion changed, and a mistaken edit to the unrelated `codex/r8-debtor-kyc-client` pin set was reverted).
- Hosted CI on `cf31c860`: EI reporting and C1 regression — success; WP10 G2 offline verification (including the PostgreSQL-dependent safeguards) — success; PEC Integrated Browser Acceptance — success; Netlify redirect and header rules — success; Netlify deploy preview — success.
- Acceptance URL: https://deploy-preview-609--sasv-utilities-hub.netlify.app/shared/debtor-kyc.html (EI shortcut: `/shared/executive-mis-dashboard.html#sales`, Debtor KYC entry). The preview serves the `?v=20261214-kyc6` modules and `kyc=20261214b` EI script.

## Post-delivery defect: stale entry module (found by the owner on the preview)
`debtor-kyc.js` still imported the workbench and access modules at `?v=20261212-kyc3`, and, once corrected, kept its own URL while its content changed, so the service worker / HTTP cache served the old entry and the old workbench ran under the new stylesheet (one-letter-per-line register). Fixed in `6178e390` (imports) and `597cf2e5` (whole release advanced to `?v=20261214-kyc6` / `kyc=20261214b`, exact blobs re-pinned). A test now asserts every Debtor KYC module and the stylesheet carry the one version named by `debtor-kyc.html`. Lesson: any content change to any referenced file needs a new version string on every URL, including the entry module.
- Final verified commit: `597cf2e5` - EI reporting and C1, WP10 offline (PostgreSQL safeguards), PEC browser acceptance, Netlify rules and deploy preview all green. The preview loads only `20261214-kyc6` modules.

## Local verification (fixture, no production data)
- Workbench + EI shortcut browser suites: 50/50.
- Full `scripts/mis-g7-reporting` run: two EI stock/sales tests and one KYC filtration test timed out once under full-suite load and passed when run alone; hosted CI ran the same suites green.

## Still to do by the owner (hosted preview, real accounts)
Authenticated permission matrix on the 1,900-debtor register, CSV in Excel, PWA upgrade with a populated cache, Electron runtime check — as listed in `WORKBENCH_HANDOVER_LOCAL_ACCEPTANCE_20261213.md`, using the new `?v=20261214-kyc6` assets. Mutating checks use rollback-only procedures or controlled fixtures; no temporary grants are left behind.
