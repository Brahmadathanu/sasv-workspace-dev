# Claude handover for PR #609

Start after the server branch is approved and its exact migration is deployed. Use [the server contract](SERVER_FINAL_20261213.md) as the RPC and permission reference.

1. Point both KYC entry points at `ei_debtor_kyc_register_page`. Remove Finance amounts, outstanding controls, balance sorts, the Finance-derived Unmapped filter and Finance debtor-finder calls from KYC. Leave the separate EI analytical lens on its existing contracts.
2. Use `specialized.amendment.edit` with KYC edit for protected edits. Show VERIFIED and reopened profiles as locked to ordinary users. Send explicit reasons and the current revision. Use `REOPEN` for a status-only reopen and a separate lifecycle-authorized verification request.
3. Put search before independent registration and use `ei_debtor_create` for Identity Management editors with Full Use. Display candidate conflicts and prefer the canonical display name when the ledger name is null. Use the Tally master pending/reconcile RPCs for authoritative observations. The queue may be empty until the office source is connected. Keep existing Region and Godown selectors read-only.
4. Switch the Commercial section debtor selector to `ei_debtor_commercial_lookup`. Preserve existing term history, dates, withdrawal and revision controls.
5. Gate the export action on KYC view and `specialized.kyc_export.view`. Send current filters without pagination, or use default filters for the entire register. Save the `csv` property verbatim as UTF-8 `text/csv`. Do not serialize it again. Show the supplied row count and the filter-narrowing error when applicable.
6. Exercise both entry points with standalone View Only, Full Use, supervisor, amendment, identity, commercial and export fixtures. Preserve the existing blank-vs-null and stale revision UX, bump changed PWA asset query tokens, and re-pin the exact approved blobs.
