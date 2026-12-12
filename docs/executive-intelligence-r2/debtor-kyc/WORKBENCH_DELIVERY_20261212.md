# Debtor KYC Workbench — client delivery (12 December 2026)

Branch `feat/debtor-kyc-workbench`. Server contract: accepted live baseline (PR #604); no server redesign, no production writes.

## What shipped
- **One shared client** (`debtor-kyc-workbench.js` + `debtor-kyc-model.js` + `debtor-kyc-access.js`) mounted by two entry points: the standalone page `public/shared/debtor-kyc.html` (Electron and PWA, module key `module:debtor-kyc`) and the Executive Intelligence dialog (full viewport). No second data path.
- Master-detail register on the canonical 16-argument `ei_debtor_register_page`: server counts and pagination, sort by name / completeness / updated (balance sort only with the Finance grant), quick filters, advanced drawer, Unassigned / Not filled selectors with Any/All, geography filters that work for drafts. Search, filters, sort and position persist across profile navigation.
- Profile workflow: save draft, Save & Next, Previous / Next, Activate & Next (supervisors only), mandatory-field flags, genuine NULLs preserved, unsaved-change guard, stale-revision reconciliation (only fields the user edited stay theirs; no silent overwrite), re-check of capabilities on server denial. `classification_valid` is authoritative; the completion percentage never implies activation eligibility.
- Legacy `ei-debtor-workspace.js` stays for masters, commercial terms, aliases and audit via "Masters & tools" (`#finance/debtor-tools`).

## Permission matrix
| Principal | View | Save draft / create profile | Activate | Finance / Sales data |
|---|---|---|---|---|
| `module:debtor-kyc` View Only | yes | no | no | no |
| `module:debtor-kyc` Full Use (Marketing) | yes | yes | no | no |
| + lifecycle control | yes | yes | yes | no |
| EI-authorised KYC users | unchanged | unchanged | unchanged | per existing EI grants |
Standalone users never need EI entry; the workbench makes no EI dataset calls.

## Repository synchronisation
- `20261212150000_debtor_kyc_live_contract_snapshot.sql`: verbatim live definitions of `app_private.ei_has_capability(text,text)` and the 16-argument `ei_debtor_register_page`. Idempotent no-op. Reconcile history with `supabase migration repair --status applied 20261212150000`; do not replay.
- `20261212151000_debtor_kyc_module_registration.sql`: `app_modules` / `app_module_clients` rows for the standalone page (PWA and Electron). **Not applied.** The launcher tile appears only after the owner applies it and assigns `module:debtor-kyc`.

## Test receipt (fixture-based, Playwright with an in-page Supabase stub)
- New suite `debtor-kyc-workbench.test.mjs`: 18 tests (contract, no-second-implementation, migrations, SW rule, Marketing, supervisor, View Only, no access, filtration, Finance, unsaved/stale, revoked right, persistence, layouts 1440/1024/768/390/320, EI shortcut).
- Legacy suites adapted because the EI dialog is now the shared workbench: `executive-intelligence-debtor-kyc` 26/26, `executive-intelligence-r8-access` 24/24. Assertions on the old register UI were repointed to the tools route or rewritten; none were relaxed on permissions.
- Screenshots: `workbench-evidence/`.
- `public/sw.js` is deliberately unchanged (protected by the repository guards). Workbench assets are cache-busted by `?v=` query; the page HTML is already network-first. Owner decision (optional): a pinned SW rule making the workbench scripts network-first, as for other EI modules.

## Not verified / limitations
- No authenticated run against live Supabase; no Electron build yet (PWA preview for owner acceptance first).
- Not in the workbench: Inactivate, alias editing, audit history, register-debtor (remain in the legacy tools for entitled users); clearing a stored profile value (null leaves unchanged); Sales activity filter; unmapped Finance-only rows are not openable.
- Launcher presentation contract is generated; the tile falls back to the default subgroup.
