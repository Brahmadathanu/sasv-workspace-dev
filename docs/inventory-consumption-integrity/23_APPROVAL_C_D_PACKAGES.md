# 23 — Approval C1 / C2 cutover manifest and Approval D retirement manifest (revised 8 December 2026)

Supersedes the first version. Nothing here is executed. Four readiness tracks are kept separate on purpose. Evidence is in [receipt 22](22_FINAL_TECHNICAL_CLOSURE_RECEIPT.md) and [receipt 24](24_C1_C2_SPLIT_AND_SERVER_CLOSURE_RECEIPT.md).

| Track | Scope | State |
|---|---|---|
| 1. Consumption activation (C1) | canonical consumption and qualified 3/6/12-month rates | **not ready**: two server conditions (C1.0) |
| 2. Physical stock certification (C2) | verified stock, MOS certification | not started; needs Tally openings and the Fire Wood boundary |
| 3. Windows efficiency | shared XML producer/consumer reuse | optional; direct extraction is reliable and monitored |
| 4. Legacy retirement (D) | retire legacy readers/writers | not before C1 stable |

## C1.0 Conditions before C1 is requested
1. **DONE 2026-12-08 (see receipt 25):** fingerprint v2 + evidence-backed migration applied (23 unchanged, 26 unrelated-new-item, 0 stale); the Chandraprabha June lines already had stale dispositions and are valid again; `prepared/C1_RM_CATEGORY_DISPOSITION_RESTAMP.sql` superseded, never run.
2. CI green on PR #573 (the approved `sw.js` pin and the PEC harness stubs are in; read the final result in the PR).
3. Owner decision on the indent-priority contract for unavailable demand (receipt 24 §6); the current view keeps ranking, but a withheld rate reads as low urgency.
Not required for C1: Windows shared XML, opening balances, Fire Wood stock boundary, MOS certification.

## C1 manifest — canonical consumption and qualified rates
**Server (each step in its own transaction; capture definitions and grants first)**
1. Capture current definitions and grants: `v_item_consumption_monthly_by_item`, `_base`, `_agg`, `v_item_consumption_monthly`, `v_item_consumption_rm_pm_monthly`, `v_item_consumption_consumables_monthly`, `v_proc_item_consumption_rate`, `v_item_supply_overview`, `fn_consumption_monthly_filtered`, `fn_consumption_summary_filtered`, `fn_consumption_summary_count_filtered`, `proc_pec_ccf_pr_preview`, `proc_pec_jit_mrp_plan`, `proc_pec_s4_new_pr_plan`, `proc_pec_s5_unified_plan`.
2. **Corrected (2026-12-08):** the legacy views are NOT reassigned. Production readers switch in the client (step 6) to the existing IAM-gated canonical RPCs, so MRP, procurement and every other consumer of `v_item_consumption_*`, `v_proc_item_consumption_rate`, `v_item_supply_overview` and the legacy planners keeps working unchanged. The shadow adapter scripts stay prepared for a later, separate decision.
3. **Corrected (2026-12-08):** the earlier instruction to leave `v_proc_indent_priority_system` on the legacy path is superseded by the owner's neutral-MOS decision. Applied in C1: unavailable MOS (no verified demand or no stock record) scores a neutral 50 in both `v_proc_indent_priority_system` and `proc_build_indent_priority_generation_internal`; view gains `mos_status`. `v_proc_item_mos` stays legacy; recorded stock snapshots remain visible and labelled recorded (`PHYSICAL_STOCK_UNVERIFIED`), never certified; no MOS or stock is published as authoritative.
4. Grants: `anon` has no execute or select on `inv_*` or `app_private.*`; authenticated execute only on the IAM-gated RPCs; re-run the security advisor and compare.
5. Leave untouched: `tally_rm_pm_issues_snapshot`, `v_rm_pm_issues_*`, `mrp_*_issue_lines_ingest_range`, `v_batch_*_usage`, `enqueue_rm_pm_issues_missing_fy`, cron 51 and 71–76.
**Client and deploy**
6. Make canonical the default in Explorer, MRP Material Board and the PEC planner/CCF reviews: `canonicalConsumption` is on unless `?inventoryPreview=legacy` (the client rollback). The explicit `?inventoryPreview=canonical` remains the read-only preview; PEC writers and the MRP allocation link are NOT disabled by the default. Frozen historical evidence (`proc_pec_s4_pr_evidence`) is untouched.
7. Merge PR #573 after approval; Netlify production deploy; the approved `sw.js` pin covers the network-first rule, cache name stays v396, so installed PWAs pick up the five modules on next load. Verify cold start, warm start, offline, once on the owner device.
**Regression before announcing**
Explorer five lenses; Fire Wood 3/6/12-month averages (previously 38,483.333 Kg/month for Sep–Nov) and Varali; verified zero versus withheld; four planner previews against shadow; one approved historical PR/MRP/plan and one costing run unchanged; roles anon, viewer, editor; indent priority: only unavailable-MOS lines move (neutral 50; 289 of 1,105 open lines, band shifts 61 P2→P3 and 4 P3→P2 predicted), every available-MOS line keeps its score.
**Rollback**
Exact definitions and grants: `prepared/C1_ROLLBACK.sql` (cron 75, priority scoring, fingerprint v1). Client: `?inventoryPreview=legacy`, or revert the merge commit / redeploy the previous Netlify build. In order: revert the client commit or redeploy the previous Netlify build; keep tables, evidence and cron running. Re-stamp rollback uses the recorded old hashes. Receipt 21 covers the projection.
**Monitoring (7 days)**: the six rules in receipt 24 §9, most importantly stale dispositions and projection dirty age.

## C2 — physical stock certification (separate approval)
Requires: ASUS-PN41 session (openings for three FYs, sampled against Tally), Fire Wood 200,840 Kg boundary explained from source, warehouse/return evidence for stock-affecting residuals, the MOS and indent-priority scoring contract, then publication of verified stock beside recorded snapshots. Until then stock and MOS stay unverified and are never shown as authoritative.

## Windows efficiency (not a gate)
Direct extraction handled 981/981 company-days; recovery and retrospective runs coexist with legacy ETL (receipt 22). Shared-XML reuse would cut duplicate Tally load but is not needed for correctness. Do it in the C2 on-site session if convenient: runner `tools/tally-agent-canonical/run_inventory_acceptance.py`, matched producer receipt, withheld-token fallback receipt, `--rollback` rehearsal.

## D1. Legacy retirement manifest (Approval D; nothing removed now)
| Item | Verdict |
|---|---|
| Cron 51 `daily_preflight_0800` | **Shared, keep** (stock, finance, sales, purchase, FG jobs) |
| Legacy RM/PM issue fetch in `enqueue_all_daily_heavy`, `enqueue_rm_pm_issues_missing_fy` | retire only after MRP issue ingestion and batch usage move; they read `tally_rm_pm_issues_snapshot` |
| `tally_consumables_monthly_snapshot`, `v_item_consumption_consumables_monthly` | retire candidate after C1 is stable (312 kB); freeze first |
| `v_item_consumption_monthly_*`, `v_proc_item_consumption_rate`, `v_item_supply_overview` | keep as adapters until nothing reads legacy columns |
| `v_proc_item_mos` | keep until C2 (stock unverified). `v_proc_indent_priority_system` carries the neutral-MOS rule since C1 |
| `tally_rm_pm_issues_snapshot` (22 MB), `v_rm_pm_issues_*`, `v_batch_*_usage` | **shared, keep** |
| `tally_stock_by_name` (237 MB) and stock/fuel snapshot jobs | **shared, keep** until stock is certified |
| Legacy VREG parser/fetch | keep |
| Explorer legacy branches in `stock-purchase-explorer.js` | retire after C1 is stable |
| `inv_movement_*` canonical tables (170 MB + 233 MB) | keep permanently |
Procedure: freeze, one full close cycle read-only, export evidence, drop in a separate migration with a down-script; explicit approval per destructive step.

## Status update 2026-12-08
C1.0 conditions are met (fingerprint v2 applied, pins closed, CI green, milestone 11 accepted). C1 manifest: canonical consumption and qualified-rate readers; PR #573 merge on approval. C2 manifest unchanged: Windows acceptance, physical stock/MOS certification (Fire Wood 200,840 Kg), shared XML. D1 legacy retirement unrequested. See receipt 26.
