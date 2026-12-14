# Debtor KYC Workbench — handover to the local design-acceptance session (12 Dec 2026)

PR #609 (draft), branch `feat/debtor-kyc-workbench`; preview https://deploy-preview-609--sasv-utilities-hub.netlify.app/shared/debtor-kyc.html. Not merged; no Electron release; production Supabase untouched.

## Done in the cloud run
Unified ERP-style workspace (Debtors / Masters / Commercial sections, identity + history tabs, bulk classification, register-from-unmapped), all behind independent permissions; legacy EI dialogs retired; server-side filtration retained; PWA cache tokens bumped; safeguards re-pinned. Evidence: `workbench-evidence/` screenshots at 1440/1280/1024/768/390/320 and the test receipt in `WORKBENCH_DELIVERY_20261212.md`.

## Needs the owner's PC / live feedback (not doable in the cloud)
1. Real-data look and feel: density, column widths, row height, colour/badge weight, keyboard feel (Ctrl+S, Ctrl+Enter, Alt+N/P) with live users and the 1,900-row register.
2. Electron runtime check of `debtor-kyc.html` and the EI shortcut; PWA install/upgrade from the previous production version in a real browser profile with a populated service-worker cache.
3. Authenticated runs with real accounts: a `module:debtor-kyc` View/Full user, a lifecycle supervisor, master/commercial/identity/audit specialists, and a commercial-only user (debtor finder path).
4. Owner SQL actions still pending from the delivery doc (registration migration, `migration repair`, Admin Console grants).

## Open owner decisions
- Commercial-only users without Finance: accept direct debtor-ID entry, or ask ChatGPT for a permissioned debtor-lookup RPC.
- Whether regions/godowns should become editable (needs a server master kind).
- Whether to tighten alias/register server gates to the identity right.
- Optional pinned network-first SW rule for workbench scripts.

## Rules for the next edit
Bump `?v=` on every changed workbench file; re-pin blobs in `ei-approved-delta.mjs` and the live/r5 guard tests read them from there; never weaken a guard.
