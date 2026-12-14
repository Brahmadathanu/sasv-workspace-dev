# Debtor KYC — handover to the local acceptance session (13 Dec 2026)

PR #609 (draft), `feat/debtor-kyc-workbench`; preview https://deploy-preview-609--sasv-utilities-hub.netlify.app/shared/debtor-kyc.html (not reachable from the cloud session). Not merged, no Electron release. See `WORKBENCH_FINAL_CLIENT_INTEGRATION_20261213.md` for scope, RPCs and the permission matrix.

## Local session covers only
1. Real-data visual inspection of the register, profile, lock banner, New debtor, Tally ledgers and Export menu with the 1,900-row register; design fine-tuning.
2. Authenticated permission/usability acceptance with real accounts (granted temporarily through the Admin Console, never by code): View Only, Full Use, lifecycle supervisor, amendment user (`role:ei-debtor-amendment`), export user (`role:ei-debtor-export`), identity, masters, commercial-only (no KYC view) and a Finance-authorised user (must still see no amounts, balance sort or unmapped scope). Confirm a Finance user's network log shows only `ei_debtor_kyc_register_page` — no `ei_debtor_register_page`.
3. A verified profile: ordinary user locked; amendment user reopens with a reason, edits, a lifecycle user re-verifies; ACTIVE stays throughout; History shows each step.
4. New debtor: a duplicate name (candidates), then a fresh name → unverified draft with no Tally ledger.
5. Tally ledgers: the queue is expected to be empty until the office ETL is deployed; the explanation and *New debtor* path must read correctly.
6. CSV: whole and filtered exports open correctly in Excel (UTF-8 BOM, CRLF); a >10,000-row selection shows the narrowing guidance.
7. PWA upgrade from the previous version with a populated service-worker cache (new `?v=20261214-kyc5` assets must load) and Electron runtime check of `debtor-kyc.html` and the EI shortcut.

## Not for the local session
Server changes, production data, Region/Godown governance, office Tally ETL, permanent grants, merge and release.
