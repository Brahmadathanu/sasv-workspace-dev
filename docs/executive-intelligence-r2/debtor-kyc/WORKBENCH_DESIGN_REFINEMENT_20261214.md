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
`?v=20261214-kyc5` on the Debtor KYC modules and `kyc=20261214a` on the EI dashboard script; exact client blobs for `executive-mis-dashboard.html` and `executive-mis-dashboard.js` re-pinned in `EI_DEBTOR_KYC_CLIENT_BLOBS`.

## Local verification (fixture, no production data)
- Workbench + EI shortcut browser suites: 50/50.
- Full `scripts/mis-g7-reporting` run: all pass except two EI stock/sales tests that timed out under load and pass when run alone (60/60); one KYC filtration test timed out once under the same load and passes alone.
- Safeguard browser/classification/client-unit tests: 159/159. PostgreSQL-dependent WP10 guard fixtures are skipped locally (no PostgreSQL) and are covered by hosted CI.

## Still to do by the owner (hosted preview, real accounts)
Authenticated permission matrix on the 1,900-debtor register, CSV in Excel, PWA upgrade with a populated cache, Electron runtime check — as listed in `WORKBENCH_HANDOVER_LOCAL_ACCEPTANCE_20261213.md`, using the new `?v=20261214-kyc5` assets. Mutating checks use rollback-only procedures or controlled fixtures; no temporary grants are left behind.
