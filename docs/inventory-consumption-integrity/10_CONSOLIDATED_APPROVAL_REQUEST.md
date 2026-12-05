# 10 — Consolidated approval request

Four approvals cover all controlled gates, in dependency order. Nothing below has been done.

## Approval A — Build and prove (Gates 1 + 2 + limited pilot)
1. Apply `PREPARED_C2_inv_movement_canonical_contract.sql` and `PREPARED_C4_historical_enqueue_and_health.sql` (additive; rollback prepared).
2. Install the agent change on the Tally PC (2 new files + 2 patches; backup + rollback in doc 09).
3. Pilot: `SASV 2026-2027`, 2026-04-01 … 2026-04-07 only.
**Success test:** Fire Wood 5,600 Kg consumption with 5,587 Kg adjustment excluded; zero RM/PM parity diff for 2026-04-01/06-01/06-05; unclassified list reviewed; reconciliation residual 0 for Fire Wood and Varali (already shown on snapshots, doc 06).
**Owner decisions needed with A:** (a) wastage as consumption? (b) treatment of `Stock Journal : RMS` entries other than excess/short; (c) Varali classified as fuel (master data); (d) governed UOMs for Btl/Pcs/Tin.

## Approval B — Recovery scheduling (Gate 3), after A's pilot passes
FY 2026-27 full recovery (staged), recurring daily job with 8-day trailing re-extraction + health alert, then `SASV 2025-2026` and `SASV 2024-2025` after a successful company probe. Priority 9, ≈ 40 jobs/h.

## Approval C — Downstream switch (Gate 4), after B's parity/reconciliation is accepted
Repoint `v_item_consumption_*` to canonical sources (same column names), add MOS v2 + status surfacing in Stock & Purchase Explorer / Procurement Execution Console; prior review of the four `proc_pec_*` functions and Costing/EI dependents; no existing PR, approved MRP, production plan or costing run is modified.

## Approval D — Retirement (Gate 5), later
Freeze then retire the legacy monthly consumables source (evidence retained); optionally retire `tally_rm_pm_issues_snapshot` writes only after a full cycle on the canonical fact. Includes permission to delete queued rows of a stopped backfill run.

## Genuine blockers / limitations
1. **Tally is unreachable from the dev machine** (port 9011) and the XML written by daily/census jobs is on `D:\tally-agent` which the share does not expose ⇒ no live-Tally cross-check and the 8 extra census days cannot be read remotely (run doc 09 step 0 on the Tally PC, or expose `D:\tally-agent\work\vreg-in` read-only).
2. **Historical company access unverified** (probes queued for 22:35 IST, doc 07).
3. **No storage-read credential was used**; Fire Wood chunk XML in `tally-raw` remains untabulated (not needed for the new design; the voucher-level evidence supersedes it).
4. Costing Suite / EI / `proc_pec_*` consumer review not done (listed as prerequisites to Approval C).
