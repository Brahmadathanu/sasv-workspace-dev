# Debtor KYC — final client integration (13 Dec 2026)

PR #609 (draft), branch `feat/debtor-kyc-workbench`. Continues the unified workspace on top of the merged server package (PR #614, merge `c1b74627d6a2f`, deployed migration `20261213044532`). Not merged, no Electron release, no production Supabase change, no server migration added by the client. The two earlier prerequisite migrations (`20261212150000`, `20261212151000`) now arrive through `main`; the branch-level exact-blob pins for them were removed from the safeguards (`REVIEWED_EI_KYC_WORKBENCH_SQL`, `EI_KYC_WORKBENCH_SERVER_BLOBS`). All other exact-blob safeguards are kept and the client blobs are re-pinned.

## Scope
1. **Strictly non-financial.** The standalone module and the Executive Intelligence shortcut both read `ei_debtor_kyc_register_page`. Removed: outstanding amounts, balance/ageing/bill figures, balance sorts, the "current outstanding" scope, the Finance-derived UNMAPPED filter, register-from-unmapped, the Finance debtor finder and Add-alias (a new alias is Finance-gated on the server). No Finance data is requested and then hidden — even a Finance-authorised user gets only KYC data. EI Finance analytics and their contracts are untouched.
2. **Verified-profile protection.** VERIFIED and amendment-open profiles are locked for ordinary KYC editing with a visible explanation. Users holding `specialized.amendment` edit + KYC edit see *Reopen for amendment…* (`ei_debtor_save`, `p_action='REOPEN'`, current revision, reason, null class/profile). Re-verification is a separate lifecycle-authorised, status-only save (`p_profile={"verification_status":"VERIFIED"}`). ACTIVE is preserved during amendment. Lifecycle, verification, amendment and classification completeness are separate badges. 40001 reloads the latest profile; 42501 re-reads capabilities. Bulk classification offers no VERIFIED row and skips amendment-open profiles when the batch runs. The audit history tab is unchanged.
3. **New debtor** (KYC edit + Identity edit): name search first (`ei_debtor_kyc_register_page`), then `ei_debtor_create(p_name,p_reason)`. `{status:"duplicate",candidates}` lists the existing debtors to open; `{status:"created",debtor_id,revision:1}` opens the unverified draft. A Tally ledger is never mandatory; with `ledger_name` null the canonical name is shown ("No Tally ledger linked"). No alias or ledger name is invented.
4. **Tally master reconciliation** (new *Tally ledgers* section, KYC view + Identity view; actions need Identity edit): `ei_debtor_tally_master_pending` / `ei_debtor_tally_master_reconcile`. Link to a candidate or to any debtor found by search; "Create Tally-origin draft" is disabled while candidates exist. 23505 (collision) and 40001 (stale ledger revision, queue reloaded) are explained. The queue may be empty because the office ETL is not deployed — the screen says so accurately and points to *New debtor*, which works independently.
5. **Masters** unchanged in behaviour: State availability, District, Area, Godown–district coverage, Debtor Type editable; Region and Godown read-only.
6. **Commercial**: debtor finder replaced by `ei_debtor_commercial_lookup(p_search,p_limit)` (≥2 characters, shows `name #id`). It needs no KYC view and no Finance right. Defaults, overrides, schemes, dates, history, withdrawal and revisions are unchanged.
7. **CSV export** (KYC view + `specialized.kyc_export` view/edit, no Finance): *Export* in the register opens the current filtered register or the entire register (`{}`); filters are sent without limit/offset; the returned `csv` is saved verbatim as UTF-8 `text/csv` named `debtor-kyc-register[-filtered]-YYYY-MM-DD.csv`; the returned `row_count` is shown; 54000 shows narrowing guidance.

## Deployed RPC usage
| Module | RPCs |
|---|---|
| Register / profile / save | `ei_debtor_kyc_register_page`, `ei_debtor_profile`, `ei_debtor_save` (SAVE/ACTIVATE/INACTIVATE/REOPEN), `ei_debtor_lookups`, `ei_debtor_alias_set` (toggle existing alias only) |
| New debtor / Tally | `ei_debtor_create`, `ei_debtor_tally_master_pending`, `ei_debtor_tally_master_reconcile` |
| Export | `ei_debtor_kyc_export` |
| Masters | `ei_debtor_master_set` |
| Commercial | `ei_debtor_commercial_lookup`, `ei_debtor_scheme_page`, `ei_debtor_terms_get/_set/_withdraw/_history` |
| History | `ei_debtor_audit_page` |
| Access | `ei_capabilities` |
Never requested by this module: `ei_debtor_register_page`, `ei_debtor_register`, `get_mis_*`, any ageing/bill/sales reader.

## Permission matrix (from `ei_capabilities()`; nothing is granted by the client)
| Capability | Required |
|---|---|
| View register / profile | `specialized.kyc` view |
| Save classification & fields | KYC edit |
| Activate / Inactivate / Verify | lifecycle control |
| Edit a VERIFIED or amendment-open profile; Reopen | KYC edit + `specialized.amendment` edit (`role:ei-debtor-amendment`) |
| New debtor | KYC edit + `specialized.identity` edit |
| Tally ledgers section | KYC view + identity view (actions: identity edit) |
| CSV export | KYC view + `specialized.kyc_export` view or edit (`role:ei-debtor-export`) |
| Masters / Commercial / History | `specialized.master` / `.commercial` / `.audit` (view or edit) |
The two new targets appear in the Admin Console's assignable list (16 targets) through the existing architecture; no admin identity is hardcoded, and standalone users never need EI entry.

## Cache versions
`?v=20261213-kyc4` on every workbench module, CSS and `debtor-kyc.html`; `executive-mis-dashboard.js …&kyc=20261213a`; `ei-capabilities.js?ei-r8=2`; new module `debtor-kyc-identity.js`. `public/sw.js` is untouched.

## Test evidence
Fixture tests (the in-page Supabase stub with a faithful copy of the server rules — not authenticated production): `scripts/mis-g7-reporting/debtor-kyc-workbench.test.mjs` and the legacy EI suites; see the PR for counts and CI. Authenticated production tests (real accounts) are listed in the local handover. Screenshots: `workbench-evidence/`.

## Known limitations
- Region and Godown stay read-only (no shared governance).
- The Tally queue stays empty until the office ETL is deployed.
- New aliases and register-from-unmapped are not offered: the server gates them on EI Finance.
- A register row cannot reveal an open amendment, so bulk classification checks the profile when the batch runs and reports "Skipped — protected".
- CSV values beginning with `=`, `+`, `-` or `@` are saved verbatim as returned; Excel may treat them as formulas.
- ESLint is not installed in the cloud container; the netlify preview host is not in the cloud allowlist.
