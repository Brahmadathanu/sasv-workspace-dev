# Debtor KYC Workbench — client delivery (12 December 2026)

Branch `feat/debtor-kyc-workbench`. Server contract: accepted live baseline (PR #604); no server redesign, no production writes.

## Delivery references
- Draft PR: https://github.com/Brahmadathanu/sasv-workspace-dev/pull/609 (branch `feat/debtor-kyc-workbench`, code head before this doc commit `5de5ba6c`; git log lists every commit).
- **PWA acceptance URL (Netlify deploy preview):** https://deploy-preview-609--sasv-utilities-hub.netlify.app/shared/debtor-kyc.html — all workbench assets and the unchanged `sw.js` serve 200; sign-in required, and the tile/permission appear only after the owner SQL actions below.
- Electron release: not started; waits for owner PWA acceptance.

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

## Repository synchronisation and owner SQL actions
**Verified against live (12 Dec 2026, read-only).** The bodies in `20261212150000_debtor_kyc_live_contract_snapshot.sql` hash identically to the live `prosrc` of `app_private.ei_has_capability(text,text)` (md5 `8a1b0d4b...`, 2,973 chars) and the 16-argument `public.ei_debtor_register_page` (md5 `ade4462f...`, 15,873 chars). An earlier draft of this file was a reformatted reconstruction and was replaced by the exact live text. Live holds 0 `app_modules`, 0 `app_module_clients` rows and 1 `permission_targets` row for `debtor-kyc`.

Owner actions, in order (nothing here was executed by the delivery):
1. **Supabase SQL Editor**: paste and run the whole of `supabase/migrations/20261212151000_debtor_kyc_module_registration.sql` (data-only, idempotent; section `admin` and the `pwa`/`electron` clients already exist in the live catalogue). It grants nothing.
2. **Verify** in the SQL Editor: `select module_key,target_key,section_key from public.app_modules where module_key='debtor-kyc'; select client_key,route_path from public.app_module_clients where module_key='debtor-kyc';` (expect 1 row; 2 rows `pwa`/`electron` -> `public/shared/debtor-kyc.html`).
3. **History reconciliation** (the snapshot is already live, so mark rather than run it; then the registration after step 1):
   `supabase migration repair --status applied 20261212150000`
   `supabase migration repair --status applied 20261212151000`
4. **Admin Console -> permissions**: assign `module:debtor-kyc` (View Only or Full Use) to the Marketing operators; assign the existing `role:ei-debtor-lifecycle` only to supervisors. Do not grant EI module entry for standalone users.

## PWA service-worker compatibility
`public/sw.js` is unchanged. Its rules: HTML navigations are network-first; scripts/styles are cache-first keyed by the full URL including query. An installed PWA therefore upgrades only if every changed asset has a new URL. This was the real risk: `executive-mis-dashboard.js` (changed) was referenced by an unchanged URL and `ei-debtor-workspace.js?kyc=9` likewise. Fixed: EI script URL now `...&kyc=20261212`, workspace `?kyc=10`, contract `?kyc=4`, and every workbench module import carries `?v=20261212-kyc` (one URL per module, so ES module instances are not duplicated). The existing SW unit test now seeds the cache with the exact previous production URLs and proves they are bypassed. **Rule for future edits: bump the query on any changed workbench file.**

## Test receipt
Fixture-based (Playwright with an in-page Supabase stub): `scripts/mis-g7-reporting/*.test.mjs` 585 tests, 584 pass, 0 fail, 1 skipped (pre-existing). Repository safeguards (`source.test.mjs`, `pec-protected-path-guard.test.mjs`) 23/23 with exact-blob pins for this branch in `ei-approved-delta.mjs`; no assertion was weakened. ESLint clean on new files; the EI dashboard keeps its 65 pre-existing errors (identical to main).

**Live Supabase (read-only, impersonating existing users inside a rolled-back read-only transaction, aggregate output only):** the 16-argument register returns the accepted baseline (1,900 registered, 1,505 active verified, 353 draft, 42 no profile, 395 pending), `classification_valid` present, Finance+edit+lifecycle flags true for a supervisor, geography/missing-field/lifecycle filters accepted (270 drafts missing phone or GSTIN); a user with no KYC grant gets `false` from `ei_has_capability`. Not possible without granting permissions: a live standalone `module:debtor-kyc` user, and any write. Those remain fixture-verified until step 4 above.

Details of the earlier fixture suites:
- New suite `debtor-kyc-workbench.test.mjs`: 18 tests (contract, no-second-implementation, migrations, SW rule, Marketing, supervisor, View Only, no access, filtration, Finance, unsaved/stale, revoked right, persistence, layouts 1440/1024/768/390/320, EI shortcut).
- Legacy suites adapted because the EI dialog is now the shared workbench: `executive-intelligence-debtor-kyc` 26/26, `executive-intelligence-r8-access` 24/24. Assertions on the old register UI were repointed to the tools route or rewritten; none were relaxed on permissions.
- Screenshots: `workbench-evidence/`.
- `public/sw.js` is deliberately unchanged (protected by the repository guards). Workbench assets are cache-busted by `?v=` query; the page HTML is already network-first. Owner decision (optional): a pinned SW rule making the workbench scripts network-first, as for other EI modules.

## Not verified / limitations
- No authenticated run against live Supabase; no Electron build yet (PWA preview for owner acceptance first).
- Not in the workbench: Inactivate, alias editing, audit history, register-debtor (remain in the legacy tools for entitled users); clearing a stored profile value (null leaves unchanged); Sales activity filter; unmapped Finance-only rows are not openable.
- Launcher presentation contract is generated; the tile falls back to the default subgroup.
