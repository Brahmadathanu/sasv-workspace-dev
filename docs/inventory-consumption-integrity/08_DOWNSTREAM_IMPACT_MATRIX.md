# 08 — Downstream impact and integration matrix (Package D)

Traced from live DB dependency catalogue (`pg_depend`, function bodies) and repo grep. Not every module is affected.

## Dependency chain (live)
`tally_consumables_monthly_snapshot` → `v_item_consumption_consumables_monthly`
`tally_rm_pm_issues_snapshot` → `v_item_consumption_rm_pm_monthly`, `v_rm_pm_issues_clean`
both monthly views → `v_item_consumption_monthly_base`, **`v_item_consumption_monthly_by_item`** → `v_item_consumption_monthly_agg`, **`v_proc_item_consumption_rate`** → **`v_proc_item_mos`** → `v_proc_indent_priority_system`, `proc_build_indent_priority_generation_internal`
`v_item_consumption_monthly_by_item` → `fn_consumption_monthly_filtered`, `fn_consumption_summary_filtered`, `fn_consumption_summary_count_filtered`, `proc_pec_ccf_pr_preview`, `proc_pec_jit_mrp_plan`, `proc_pec_s4_new_pr_plan`, `proc_pec_s5_unified_plan`
`v_rm_pm_issues_clean` → `mrp_rm_issue_lines_ingest_range`, `mrp_plm_issue_lines_ingest_range`, `v_batch_rm_usage`, `v_batch_pm_usage`, `v_rm_pm_issues_unmapped`
`enqueue_rm_pm_issues_missing_fy` reads `tally_rm_pm_issues_snapshot`.

## Defects in the current calculation chain (view definitions)
| Object | Defect |
|---|---|
| `v_item_consumption_consumables_monthly` | exposes monthly *total outward* of the frozen table as `consumable_out_qty`; no UOM; classification `fuel` only for group id 40 (Varali has no group) |
| `v_item_consumption_monthly_by_item` | `FULL JOIN`; `total_consumed_qty = rm_pm_issue_qty + consumable_out_qty` mixes two incompatible bases; RM/PM issues are real consumption, IND is outward-incl-sales/transfers |
| `v_proc_item_consumption_rate` | window anchored on global `max(month_start_date)` (includes current partial month); `AVG` over *existing rows only* (a month with no row is skipped, not zero); `COALESCE(avg,0)` turns "no data" into 0; `nonzero_months_12m` is not coverage |
| `v_proc_item_mos` | `mos_months=NULL` only when avg_6m = 0; stale IND items get avg 0 / NULL MOS with `missing_consumption_record=true` — indistinguishable from "verified no consumption" |

## Consumers
| Consumer | Evidence | Impact | Needed change |
|---|---|---|---|
| **Stock & Purchase Explorer** | `public/shared/js/stock-purchase-explorer.js` L1342-1504, 1611, 1961-2144: RPCs `fn_consumption_monthly_filtered`, `fn_consumption_summary_filtered`, `fn_consumption_summary_count_filtered`; reads `v_item_consumption_monthly_by_item` (`total_consumed_qty`, `rm_pm_issue_qty`, `consumable_out_qty`); shows "RM/PM x · Consumables y" | **Affected** (IND consumption stale/zero) | keep columns; after approval repoint server views so `rm_pm_issue_qty` = canonical RM/PM, `consumable_out_qty` = canonical IND consumption, and add coverage flag/`rate_status` surfacing ("not observed", partial month) |
| **Procurement Execution Console** | `public/shared/js/procurement-execution-console.js` references `proc_pec_*` / indent-priority functions | **Affected indirectly** via `v_proc_item_mos` / `proc_pec_*` | no client change if server contract kept; must show `rate_status` ≠ OK as "insufficient data" instead of 0 demand |
| **MRP / PEC planners** (`proc_pec_jit_mrp_plan`, `proc_pec_s4_new_pr_plan`, `proc_pec_s5_unified_plan`, `proc_pec_ccf_pr_preview`) | read `v_item_consumption_monthly_by_item` | **Affected** (consumption history input) | function bodies not reviewed in this package; each must be diffed before the switch (no existing PR/MRP/plan may be altered) |
| Indent priority (`v_proc_indent_priority_system`) | depends on `v_proc_item_mos` | Affected | handle NULL MOS + status |
| Batch usage / MRP issue ingestion | `v_rm_pm_issues_clean` (RM/PM only) | **Not affected** by IND work; unchanged | none (continues on legacy RM/PM table until parity accepted) |
| Production planning (non-PEC) | repo grep found no reference to these objects in `js/*.html` | Not found affected | confirm |
| Costing Suite | 11 migrations reference these object families (names not individually reviewed here); no costing run touched | **Unassessed** — must be reviewed before any switch | targeted review |
| Executive Intelligence | EI migrations reference inventory registry; no direct consumption-object reference found in grep | Not found affected | confirm |

## Prepared server contract for consumers (side-by-side, nothing replaced)
* `v_inv_consumption_month_v2` — per RM/PM/IND item × calendar month; `consumed_qty` (sign-aware net), `is_complete`, `unnormalised_lines`, `adjustment_qty_excluded`.
* `v_inv_consumption_rate_v2` — averages over **complete** months only: `avg_3m/6m/12m`, `eligible_months_*`, `last_complete_month`, `rate_status` ∈ {OK, INSUFFICIENT_COVERAGE, NO_COVERAGE, UNNORMALISED_LINES}. Zero is "verified zero" only inside covered months; current partial month excluded.
* MOS v2 (to prepare after approval, trivial): `stock_qty / avg_6m` only when `rate_status='OK'`, else NULL + status. **Supply overrides stay separate** (they are plan inputs, not part of the movement fact).
* Switch plan (gate 4): (1) backfill FY26-27 and FY25-26, (2) parity/reconciliation accepted, (3) repoint `v_item_consumption_*` (same column names) in one migration with rollback, (4) client shows status flags, (5) legacy monthly table frozen then retired (gate 5) — historical evidence kept.
