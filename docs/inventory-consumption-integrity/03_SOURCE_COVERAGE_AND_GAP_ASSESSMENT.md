# 03 — Current source coverage and gap assessment

| Requirement | Current state (live DB / agent) | Gap | Addressed by |
|---|---|---|---|
| RM/PM issues | `tally_rm_pm_issues_snapshot` 46,385 rows, 504 days, 2025-04-01→2026-12-04 | no GUID/voucher_type/direction/company; returns and stub typos counted; ALTERID absent | C2/C1 |
| IND issues (fuel etc.) | none (`Firewood - Issue` filtered out; 0 Fire Wood/Varali rows) | missing entirely | C2/C1 |
| IND other consumables | stale `tally_consumables_monthly_snapshot` (528 rows, one-off 2025-09-10) | stale/zero-filled/total-outward | C2 (voucher types for IND issues beyond `Firewood - Issue` and `PM - Issue` still to be censused) |
| Purchases & returns | `tally_purchases_vreg_snapshot` aggregated by (supplier, godown, item) — no GUID | cannot reconcile line-level | `purchase*` classes in movement fact (purchase fact untouched) |
| Opening/closing | daily snapshots: fuel 441 d, consumables 442 d, RM inward 435 d (from 2025-04-06) | closing only; UOM dropped; godowns summed | reconciliation view; UOM carried in movement fact |
| Transfers/adjustments/wastage | not extracted for RM/PM/IND | missing | movement fact |
| FY opening change | not captured | snapshot residual across FY start will show as unexplained | reconciliation flags; opening-balance report extraction **not proven** (needs Tally access) |
| Company/FY isolation | RM/PM, purchases write/read **flat** `D:\tally-agent\work\vreg-in\voucher_register_<date>.xml` with no company check; only sales uses company-keyed paths | historical backfill under another company could cross-contaminate | handler fetches its own XML for an explicit company; `company` in key; FY bounds enforced in enqueue function |
| Freshness/completeness | `v_proc_item_consumption_rate` anchors on `max(month)` across all items, averages only months that have rows (absent ≠ zero), includes the current partial month, `COALESCE(...,0)` hides absence; `v_proc_item_mos` exposes `mos_months=NULL` only when avg=0 | silent valid-looking rates | v2 views with `eligible_months_*`, `rate_status` |
| Failure visibility | LINEERROR text dropped; retries 5×3 | cannot diagnose; FAILED day indistinguishable from empty | validator patch + batch status |
| Unit-of-measure | tally text only (`Kg.`,`Gm.`,`Ltr`,`Nos`,`Btl`,`Pcs`,`Pkt`,`Tin`) | `inv_uom` has Kg,g,L,mL,Nos,m,Box,Pkt; **no Btl/Pcs/Tin**, `inv_uom_conversion` has only 4 rows (g→Kg missing) | `inv_tally_uom_alias`; inverse of verified conversion; unmapped UOM ⇒ `UOM_UNMAPPED` (excluded, visible) |
| Item mapping | 2,162 tally aliases: 1,976 mapped, **186 unmapped** | unmapped lines can't be normalised | kept visible (`ITEM_UNMAPPED`) |

Not assessed (no access): Tally master "Stock Journal" voucher classes configured for other IND items; Receipt Note ↔ invoice linkage semantics.
