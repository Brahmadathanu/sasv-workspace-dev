# 27 — Approval C1 production activation receipt (2026-12-08)

Owner approved C1 (canonical consumption and qualified analytical rates, production reader changes, merge of PR #573). C2 (physical stock/MOS certification, Windows shared XML, Windows acceptance) and D (legacy retirement) were excluded and not touched.

## 1. Pre-cutover verification
| Check | Result |
|---|---|
| PR head and CI | head `33bc8825`: 16 checks pass, 1 skipped; mergeable CLEAN. An earlier head failed `integrated-pec` because the PEC layout smoke stubbed only the legacy CCF review RPC; the stub now answers the canonical reader too |
| Migration parity | 64 files pinned and reconciled to the registry (55 exact, 3 whitespace-only, 6 comment-only, 0 unregistered); no migration reapplied |
| Cron 75 with recorder | first run 12:15 UTC succeeded (`1 row`); nothing to record because no exception was active |
| Coverage / freshness | current FY 251/251 complete, 0 days behind, 0 failed or unavailable days; projection dirty months 0; cron 76 succeeding every 5 minutes |
| Stale dispositions | 0 of 49; integrity exceptions 0 |
| Manifest contradictions | corrected in `23_APPROVAL_C_D_PACKAGES.md`: legacy views are not reassigned; the neutral MOS 50 priority rule is recorded as applied, superseding "leave priority on legacy" |
| Rollback, grants, routing | `prepared/C1_ROLLBACK.sql`; grants captured there; client routing below |

## 2. What was activated
- Client (production PWA), merged as `325257d7` (squash of PR #573):
  - Explorer and MRP Material Board read the canonical readers by default (`inv_explorer_overview_canonical_preview`, `inv_explorer_consumption_canonical_preview`, `inv_material_rates_canonical_preview`) and use the restored-session gate (sign-in returns to the page).
  - PEC planner and CCF review panels use the canonical readers by default; PEC writers, the MRP allocation link and frozen historical evidence (`proc_pec_s4_pr_evidence`) are unchanged. The explicit `?inventoryPreview=canonical` remains the read-only preview.
  - `?inventoryPreview=legacy` on any of the three pages restores the previous readers (client rollback).
- Server (live earlier today, same authorisation chain): fingerprint v2 with evidence-backed migration, neutral MOS 50 with `mos_status`, integrity exception rules, cron 75 recorder.
- Not changed: legacy consumption views, `v_proc_item_mos`, legacy planners and MRP writers, recorded stock snapshots (shown as recorded, never certified), cron 51 and 70–76 schedules, all legacy ETL. Nothing retired.

## 3. Production verification
- **Deployed provenance** (`https://sasv-utilities-hub.netlify.app`): `sw.js` (hash `a6caffaa…`, equals the approved pin, cache `hub-cache-v396`, no-cache header), `canonical-inventory-preview.js`, `inventory-preview-session.js`, `supabaseClient.js`, the three module scripts and the Explorer and MRP board pages are byte-identical (LF-normalised SHA-256) to the merge commit. The procurement page differs only because Netlify rewrote two links to pretty URLs. JS is served `must-revalidate` and the five inventory modules plus the PEC script are network-first in the approved service worker, so installed PWAs pick the new modules up on their next load without a cache bump.
- **Routes**: an unauthenticated visit to `/shared/stock-purchase-explorer.html` now lands on the hub sign-in with `returnTo=/shared/stock-purchase-explorer.html` (default canonical session gate working).
- **IAM and roles** (live REST and role-simulated SQL, rolled back): anon is refused on all five canonical RPCs (401, or 404 where the RPC is not exposed to anon) and on the scoped rate/month views, the integrity view, `inv_movement_line` and the fingerprint audit table (401). An authenticated user without the module permission is refused (`Permission denied for module:stock-purchase-explorer`); a module viewer is allowed on their own module and refused on another module's reader (`mrp-material-board`).
- **Fire Wood** (item 283, as returned to a viewer): 3/6/12-month averages 38,483.33 / 48,525 / 36,871.08 Kg, all VALID, through anchor 2026-11; physical stock null, `PHYSICAL_STOCK_UNVERIFIED`, MOS null. Month detail: April 8,550, May verified zero, June 105,000, July 26,400, August 44,300, September 39,300, October 22,700, November 53,450 Kg.
- **Varali** (item 978): 3-month 1,132.13 and 6-month 1,624.48 Kg VALID; 12 months withheld (`CLASSIFICATION_INCOMPLETE`, null, not zero); physical stock and MOS unavailable.
- **Qualified-rate eligibility**: 3/6/12-month qualified (VALID + VERIFIED_ZERO) 1,396 / 74 / 72, identical to the pre-Maltodextrin baseline; unresolved 1,223 / 2,546 / 2,546 are the governed RM (26 lines) and PM (21 lines) category exceptions.
- **Unavailable outputs and neutral MOS**: 1,105 open indent lines: 816 AVAILABLE, 191 UNAVAILABLE_DEMAND, 98 UNAVAILABLE_STOCK; every unavailable line scores 50.
- **Independent planning**: legacy `v_proc_item_consumption_rate` 1,443 rows, `v_item_consumption_monthly_by_item` 12,151, `v_proc_item_mos` 1,818, priority view 1,105 lines still queried normally; MRP and PEC writers untouched.
- **Historical-record preservation** (row counts and MD5 over sorted rows, before and after): `proc_pr_header` 11, `proc_pr_line` 4,700, `proc_pr_ccf_generation_evidence` 1,422, `proc_indent_header` 66, `proc_indent_line` 1,725, `mrp_rm_plan_monthly` 8,048, `mrp_plm_fill_plan_monthly` 21,800, `mrp_rm_overlay_season_runs` 10: all identical (`prepared/C1_PRE_CUTOVER_BASELINE.json`).
- **Reconciliation to the accepted preview and baseline**: rates, Fire Wood, dispositions, MOS distribution and ETL counters equal the baseline recorded before cutover; no differences to explain.
- Not performed by me: a signed-in browser render of the production pages (I do not enter your credentials). Equivalent coverage: byte-identical assets, the CI browser smokes, and the role-level reader checks above. One normal sign-in on the owner device to open Explorer is a sufficient final confirmation; it is not a blocker.

## 4. Rollback reference
- Client, per page, instant: add `?inventoryPreview=legacy`.
- Client, global: revert merge commit `325257d7` (new PR) or restore the previous Netlify production deploy.
- Server: `docs/inventory-consumption-integrity/prepared/C1_ROLLBACK.sql` (cron 75 command, priority scoring, fingerprint v1). Tables, evidence and cron 51/70–76 are never rolled back.

## 5. Monitoring status
Six rules are live in `public.v_inv_integrity_exceptions` (service role) and are recorded in `app_private.inv_recovery_run` by cron 75 hourly (04:15–17:15 UTC): unrecovered extraction failure, missing coverage, stale dispositions, overdue projection publication, failed projection refresh, freshness failure. Current output: none. Cron 76 last success 12:55 UTC, no cron failures in the last three hours. Watch for seven days; external email/webhook delivery is deferred.

## 6. Milestones and what is next
- **Formal progress: 10/14** (11 and 12 accepted). Remaining: 07 (residual identity dispositions), 10 (independent stock/receipt/issue parity), 13 (operational closure: first full scheduled cycles and alert soak), 14 (Approval D).
- Not undertaken, by instruction: C2 (physical stock certification, Fire Wood 200,840 Kg boundary, Windows acceptance, shared XML), D (legacy retirement).
