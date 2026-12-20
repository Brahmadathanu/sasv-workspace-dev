# 20 December 2026 — final statement server hardening receipt

PR #657, issue #641. Owner confirmed bulk quantity unit is the canonical product master unit, not a costing attribute.

Applied migration 20261220054202 at 11:12 IST, with exact function preimage, live November valuation and ACL gates. Production functions replaced in place, no new permanent tables, no cron/permission/cost/source or bank gate changes.

- Bulk UOM always comes from products.uom_base, even without costing; unit mismatch with cost withholds monetary value. Bottled remains PACK.
- Choose latest successful run by ID for the exact valuation cutoff, approved run first under the existing approval guard.
- Departmental WIP capture requires matching cutoff, array rows, hash and source revision. Invalid capture is unavailable. Capture observation timestamp is additive. A WIP-only estimate cannot claim a complete non-WIP total.
- PG16/17 test run 50587145229 passed on cfc68b2c14606701b3daa02adae3726624e0f857. Final reconciled head eefd9508a07113162e285090384657fe057fe24c passed both PG16/17 in run 50587327548; PR #657 merged to main as 697507ba349bddd60dfffb0a73c55ed1c07586bd. The candidate-specific SQL assertions run in a savepoint; the subsequent signed-HTTP fixture uses the prior function definitions. No new authenticated production HTTP acceptance claimed. The migration file reconciles the tested candidate after deployment; production-specific pre/post gates were executed in the application transaction, not copied into clean-db replay. Emergency rollback prepared, not executed.
- Live read-back November: 61 rows, 14 unavailable, 9 excluded keys, established 1007080.2675461029, provisional 1355293.383689623, grand total null, run 158, zero bulk UOM mismatches. Before/after valuation total JSON identical and private function ACLs unchanged.
- Function hashes after: departmental_statement 08d4251c5ec94e55e604cd090ceeaeee; dept_valuation_overlay 467b734ab8e42f62c5f6d59d96f53e72.

## Remaining gates (not claimed complete)
- Exact midnight WIP membership cannot be reconstructed from mutable work logs; existing capture observes live state shortly after midnight. Do not present observation as exact replay. Check for early movements, manifest and checksum on 1 Jan. No fabricated November WIP.
- Add missed-capture and canceled/overdue readiness health notification without extra assessment snapshots. Review shared cron log retention before changing or deleting history. 
- Optimize report execution only with measured plans, parity and load tests; 30s limit unchanged.
- Client: status and remark clarity, rate valuation date, capture observation date, plan infographic and colours, PDF pagination, exceptions and date wording. Preserve existing PWA and export semantics.
- Operational cost-gap and negative-stock corrections remain owner-governed. First 1 Jan capture/costing acceptance remains open. No Electron release.


**Continuation:** [Final completion handoff](PERIODIC_REPORTING_FINAL_HANDOFF_20261220.md) defines the bounded sequence and remaining acceptance gates. Issue #641 stays open.
