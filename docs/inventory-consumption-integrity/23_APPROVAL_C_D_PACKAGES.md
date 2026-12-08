# 23 — Approval C cutover manifest and Approval D retirement manifest

Prepared 8 December 2026. **Nothing here is executed.** Approval C is not ready until the gates in section C0 pass.

## C0. Gates before Approval C is requested
1. ASUS-PN41 session done: openings for three FYs, producer/consumer matched receipt, fallback receipt, rollback rehearsal (receipt 22 §1).
2. Fire Wood 200,840 Kg boundary explained from Tally source, or physical stock/MOS kept withheld by explicit decision.
3. Owner decision on the `public/sw.js` pin; `integrated-pec` green.
4. Fresh live read: 981+ company-days, zero failed, receipts from jobs 71, 72, 74, 75, 76.

## C1. Cutover manifest

**Server (order matters; each in its own transaction with prior definition captured to `docs/.../receipts/` first)**
1. Capture current definitions and grants of: `v_item_consumption_monthly_by_item`, `v_item_consumption_monthly_base`, `v_item_consumption_monthly_agg`, `v_item_consumption_monthly`, `v_item_consumption_rm_pm_monthly`, `v_item_consumption_consumables_monthly`, `v_proc_item_consumption_rate`, `v_proc_item_mos`, `v_item_supply_overview`, `fn_consumption_monthly_filtered`, `fn_consumption_summary_filtered`, `fn_consumption_summary_count_filtered`, `proc_pec_ccf_pr_preview`, `proc_pec_jit_mrp_plan`, `proc_pec_s4_new_pr_plan`, `proc_pec_s5_unified_plan`, `v_proc_indent_priority_system`, `proc_build_indent_priority_generation_internal`.
2. Apply the reviewed adapters (`prepared/APPROVAL_C_SHADOW_CONTRACTS.sql`, `prepared/APPROVAL_C_PLANNER_WINDOW_SHADOW.sql`) so the legacy view names return canonical, status-aware values with unchanged column names. Null (never 0) when withheld.
3. Grants: keep `anon` with no execute/select on `inv_*` and `app_private.*`; keep authenticated execute only on the IAM-gated RPCs; re-run the security advisor and compare.
4. Leave untouched: `tally_rm_pm_issues_snapshot`, `v_rm_pm_issues_*`, `mrp_*_issue_lines_ingest_range`, `v_batch_rm_usage`, `v_batch_pm_usage`, `enqueue_rm_pm_issues_missing_fy`, jobs 51, 71–76.

**Client routing**
- Remove the `?inventoryPreview=canonical` opt-in in `stock-purchase-explorer.js`, `mrp-material-board.js`, `procurement-execution-console.js`, `canonical-inventory-preview.js` and make canonical the default; keep the read-only gating off for normal users (it exists only for the preview).
- Service worker: add the network-first rule (already in this PR) and, if the cache must be retired for installed PWAs, bump `CACHE_NAME` in the same change, updating the 45 files that pin v396 and the PEC pin under owner review.

**Production deploy and cache**
- Merge PR #573 only after C0; Netlify production deploy from the merge commit; confirm the hosted provenance check passes.
- Cache invalidation: `sw.js` changes force installed PWAs to refresh on next load; verify with cold start, warm start and offline; hard-refresh once on the owner device.

**Compatibility and regression checks (post-deploy, before announcing)**
Explorer Overview/Consumption/Stock/Purchase/Receiving lenses; Fire Wood averages 38,483.333 Kg/month (Sep–Nov, *carried*); verified zero vs withheld display; MOS null when withheld; four planner previews vs shadow; indent priority with null MOS; MRP Material Board; one approved historical PR/MRP/plan and one costing run unchanged; roles `anon`, viewer, editor.

**Rollback**
Restore the captured definitions/grants from step 1 in reverse order; revert the client commit (or re-add the opt-in default) and redeploy the prior Netlify build (instant rollback in Netlify); bump `CACHE_NAME` once more if the SW changed. Keep canonical tables, evidence and cron jobs running. Receipt 21 lists the projection-specific rollback.

**Post-cutover monitoring (first 7 days)**
Daily: `v_inv_movement_etl_health` (failed/unavailable/pending 0, `days_behind` ≤ 1), failed `inv_movement_receipt` rows without a later SUCCESS, job 72/74/75/76 run status, `v_inv_movement_unmapped_summary` new names, Netlify and Supabase error logs. Minimum alert (not yet built, needs a channel choice): any job 71/72/74 failure still failing after job 75's next pass, or `days_behind` > 2.

## D1. Legacy retirement manifest (Approval D, after stable operation; nothing removed now)

| Item | Verdict |
|---|---|
| Cron 51 `daily_preflight_0800` | **Shared, keep**: also queues stock, finance, sales, purchase, FG jobs |
| Legacy RM/PM issue fetch inside `enqueue_all_daily_heavy` and `enqueue_rm_pm_issues_missing_fy` | Retire only after MRP issue ingestion and batch usage are moved or accepted as independent; they still read `tally_rm_pm_issues_snapshot` |
| `tally_consumables_monthly_snapshot` and `v_item_consumption_consumables_monthly` | Retire candidate (IND basis replaced by canonical); 312 kB, freeze first |
| `v_item_consumption_monthly_*`, `v_proc_item_consumption_rate`, `v_proc_item_mos` | Keep as adapters until nothing reads the legacy columns; then drop or leave as thin views |
| `tally_rm_pm_issues_snapshot` (22 MB), `v_rm_pm_issues_*`, `v_batch_*_usage` | **Shared, keep** (MRP ingestion, batch usage) |
| `tally_stock_by_name` (237 MB), stock/fuel snapshot jobs | **Shared, keep**: physical-stock source until openings are verified |
| Legacy VREG parser/fetch | Keep: it is the planned shared-XML producer for the handoff |
| `public/shared/js/stock-purchase-explorer.js` legacy branches | Retire after C is stable; the only client reading legacy views directly |
| Canonical tables and evidence (`inv_movement_*`, 170 MB + 233 MB) | Keep permanently; retention review later |
Procedure: freeze (stop writes), keep read-only for one full close cycle, export evidence, then drop in a separate migration with a down-script; explicit approval for each destructive step.
