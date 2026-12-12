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
**Verified against live (12 Dec 2026, read-only).** The bodies in `20261212150000_debtor_kyc_live_contract_snapshot.sql` hash identically to the live `prosrc` of `app_private.ei_has_capability(text,text)` (md5 `8a1b0d4b...`, 2,973 chars) and the 16-argument `public.ei_debtor_register_page` (md5 `ade4462f...`, 15,873 chars). The file was corrected twice after review: first the exact live text replaced a reformatted reconstruction; then it was made to reproduce the whole deployed contract from the previous repository baseline (see below). Live holds 0 `app_modules`, 0 `app_module_clients` rows and 1 `permission_targets` row for `debtor-kyc`.

**What the snapshot now does (review fix).** The repository baseline held an 11-argument `public.ei_debtor_register_page` with ACL `authenticated` only. The snapshot therefore (1) `DROP FUNCTION IF EXISTS` the 11-argument signature (no CASCADE, so a dependent would fail loudly), (2) `CREATE OR REPLACE` the exact live 16-argument body, (3) `REVOKE ALL ... FROM PUBLIC, anon, service_role` and `GRANT EXECUTE ... TO authenticated` (live ACL `{postgres, authenticated}`), (4) `NOTIFY pgrst, 'reload schema'`. `app_private.ei_has_capability(text,text)` keeps its existing ACL (`authenticated`, `service_role`; `CREATE OR REPLACE` preserves it, and the file contains no grant for it). Against production it is a no-op and must not be replayed.

**Replay proof (non-production, local PostgreSQL 19 on loopback TCP; `debtor-kyc-snapshot-replay.test.mjs`).** From the repository fixture chain (baseline, finance ageing, canonical KYC, state sorting, refinement, permission fix, structured fields) with the 11-argument register present: after the snapshot exactly one register signature remains (16 arguments); ACL is `postgres` + `authenticated` with no PUBLIC/anon/service_role; the capability ACL is unchanged; both `prosrc` md5 values equal live (`8a1b0d4ba7f03e06273816b6821f0c1f`, `ade4462f3b34ccb196cb51c1ec729eb7`); security definer, STABLE and `search_path` match; a second application is idempotent; the registration migration applies twice against live-shaped catalogue tables with the expected 1 module row and two client rows. The same test proves the clearing contract on the repository `ei_debtor_save`: an omitted key is kept, JSON null stores a genuine NULL, and a stale revision is refused. Production was not touched.

Owner actions, in order (nothing here was executed by the delivery):
1. **Supabase SQL Editor**: paste and run the whole of `supabase/migrations/20261212151000_debtor_kyc_module_registration.sql` (data-only, idempotent; section `admin` and the `pwa`/`electron` clients already exist in the live catalogue). It grants nothing.
2. **Verify** in the SQL Editor: `select module_key,target_key,section_key from public.app_modules where module_key='debtor-kyc'; select client_key,route_path from public.app_module_clients where module_key='debtor-kyc';` (expect 1 row; 2 rows `pwa`/`electron` -> `public/shared/debtor-kyc.html`).
3. **History reconciliation** (the snapshot is already live, so mark rather than run it; then the registration after step 1):
   `supabase migration repair --status applied 20261212150000 20261212151000`
   (Do not use `supabase db push`: main also carries `20261212161244_spe_receiving_stock_nonzero`, which is independent of this work.)
4. **Admin Console -> permissions**: assign `module:debtor-kyc` (View Only or Full Use) to the Marketing operators; assign the existing `role:ei-debtor-lifecycle` only to supervisors. Do not grant EI module entry for standalone users.

## PWA service-worker compatibility
`public/sw.js` is unchanged. Its rules: HTML navigations are network-first; scripts/styles are cache-first keyed by the full URL including query. An installed PWA therefore upgrades only if every changed asset has a new URL. This was the real risk: `executive-mis-dashboard.js` (changed) was referenced by an unchanged URL and `ei-debtor-workspace.js?kyc=9` likewise. Fixed: EI script URL now `...&kyc=20261212b`, workspace `?kyc=10`, contract `?kyc=4`, and every workbench module, stylesheet and page import carries `?v=20261212-kyc2` (one URL per module, so ES module instances are not duplicated). The existing SW unit test now seeds the cache with the exact previous production URLs and the first PR #609 preview URLs (`&kyc=20261212`, `?v=20261212-kyc`) and proves they are bypassed. **Rule for future edits: bump the query on any changed workbench file.**

## Test receipt
Fixture-based (Playwright with an in-page Supabase stub): `scripts/mis-g7-reporting/*.test.mjs` 587 tests, 586 pass, 0 fail, 1 skipped (pre-existing), run after merging current `origin/main`; includes the new intentional-clearing, stale-revision-with-clearing and inactivation tests and the PostgreSQL replay test (which skips itself where no local PostgreSQL exists; hosted CI therefore reports it skipped). Repository safeguards (`source.test.mjs`, `pec-protected-path-guard.test.mjs`) 23/23 with exact-blob pins for this branch in `ei-approved-delta.mjs`; no assertion was weakened. ESLint clean on new files; the EI dashboard keeps its 65 pre-existing errors (identical to main).

**Live Supabase (read-only, impersonating existing users inside a rolled-back read-only transaction, aggregate output only):** the 16-argument register returns the accepted baseline (1,900 registered, 1,505 active verified, 353 draft, 42 no profile, 395 pending), `classification_valid` present, Finance+edit+lifecycle flags true for a supervisor, geography/missing-field/lifecycle filters accepted (270 drafts missing phone or GSTIN); a user with no KYC grant gets `false` from `ei_has_capability`. Not possible without granting permissions: a live standalone `module:debtor-kyc` user, and any write. Those remain fixture-verified until step 4 above.

Details of the earlier fixture suites:
- New suite `debtor-kyc-workbench.test.mjs`: 18 tests (contract, no-second-implementation, migrations, SW rule, Marketing, supervisor, View Only, no access, filtration, Finance, unsaved/stale, revoked right, persistence, layouts 1440/1024/768/390/320, EI shortcut).
- Legacy suites adapted because the EI dialog is now the shared workbench: `executive-intelligence-debtor-kyc` 26/26, `executive-intelligence-r8-access` 24/24. Assertions on the old register UI were repointed to the tools route or rewritten; none were relaxed on permissions.
- Screenshots: `workbench-evidence/`.
- `public/sw.js` is deliberately unchanged (protected by the repository guards). Workbench assets are cache-busted by `?v=` query; the page HTML is already network-first. Owner decision (optional): a pinned SW rule making the workbench scripts network-first, as for other EI modules.

## Not verified / limitations
- No authenticated run against live Supabase; no Electron build yet (PWA preview for owner acceptance first).
- **Intentional clearing (added after review).** Per optional field: untouched -> omitted from `p_profile`; emptied stored value -> JSON `null` (server stores a genuine NULL); changed value -> validated value; empty-and-still-empty -> never sent. Revision checks are unchanged, and after a stale-revision conflict "keep my edits" preserves a clearing while adopting the colleague's other changes (regression-tested). Verification status is never cleared.
- **Inactivation (added after review).** A supervisor with the separate lifecycle permission sees **Inactivate...** on an ACTIVE debtor in the standalone page and in the EI shortcut: reason required, pending edits must be saved or discarded first, confirmation prompt, status-only `INACTIVATE` call (no class/profile patch, as the server requires), reactivation through the existing Reactivate & Next. Marketing Full Use and View Only never see it. Nothing that EI-authorised users could already do was removed: the legacy tools (masters, commercial terms, aliases, audit, register-debtor) are unchanged behind "Masters & terms" for users with EI entry. A standalone-only account never had those tools; bringing them into the standalone page (they depend on the EI shell and stylesheet) is an optional owner decision, not part of this acceptance.
- Not in the workbench: alias editing, audit history, register-debtor (legacy tools above); Sales activity filter; unmapped Finance-only rows are not openable.
- Launcher presentation contract is generated; the tile falls back to the default subgroup.
