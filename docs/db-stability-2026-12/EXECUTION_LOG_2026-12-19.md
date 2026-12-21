# Execution log — 2026-12-19 (production changes)

Project `qhmoqtxpeasamtlxaoak`. All times UTC unless marked IST (UTC+5:30).

## Applied to production

| # | Migration (server version) | What | Verification |
|---|---|---|---|
| 1 | `20261219092854_stock_purchase_value_base_canonical_item_grain` | WP-05. Rebuilds `app_private.mv_stock_purchase_value_base` with the `rm_receiving` branch at canonical item grain (one row per `inv_stock_item_id`), matching the unique index `uq_mv_stock_purchase_value_base_section_item`. Old MV kept as `*_pre_20261219` (no client access) for instant rollback. Public view recreated `security_invoker`; SELECT only to `authenticated`, `service_role`. | `supabase/tests/db_stability/wp05_stock_purchase_integrity.sql` A1–A10 all PASS. `REFRESH MATERIALIZED VIEW CONCURRENTLY` (the exact statement of cron job 48) succeeded. |
| 2 | `20261219092911_revoke_maintain_from_authenticated_on_serving_mv` | Removes the PG17 `MAINTAIN` (refresh) right from client roles on `app_private.mv_tally_fg_transfer_snapshot_latest`. | ACL check in test. |

Rollbacks: `supabase/rollback-evidence/db-stability-20261219/`.

## Pending / not yet applied

- `20261220021133_etl_jobs_batched_cleanup` — written and reviewed, **not applied**: the Supabase-side confirmation prompt for `apply_migration` was not answered (timed out after 230 s). A read-only check confirmed nothing was applied. The DDL was deliberately not routed through `execute_sql` to bypass that gate. Needs owner approval of the prompt, then a retry. Not part of the PR until applied.
- Job 48 **scheduled** run (22:50 UTC today, then 02:50 UTC) has not been observed yet. Closure of WP-05 requires `cron.job_run_details` showing `succeeded`.

## WP-05 root cause

Tally reports two valid aliases of stock item 1122 (alias 173 "(Gulika)", qty 0; alias 813 "(Production)", qty 40.16 × 1842.28 = 73,985.96). The receiving branch of the MV was at Tally-line grain; the unique index is at `(section_key, inv_stock_item_id)`, so every refresh since 2026-05-21 failed (424 failures). No DISTINCT, row deletion or constraint relaxation was used: values are summed per canonical item.

Reconciliation: 177 mapped source lines → 176 items; receiving total 1,220,400.42 in both source (`v_rm_rms_stock_current`) and corrected MV; 0 items differing; 0 items with inconsistent descriptors.

## Historical impact (stale snapshot frozen 2026-05-21 vs corrected today)

Differences include genuine stock movement over seven months, not only the aliasing defect.

| Section | Stale | Corrected | Stale − corrected |
|---|---|---|---|
| consumable | 25,336.09 | 16,945.45 | +8,390.64 |
| fuel | 435,674.48 | 795,998.89 | −360,324.41 |
| plm | 7,354,657.44 | 8,332,776.01 | −978,118.57 |
| rm_ready_to_use | 34,954,604.21 | 30,817,687.27 | +4,136,916.94 |
| rm_receiving | 2,294,820.44 | 1,220,400.42 | +1,074,420.02 |

Consumers: only `public.fn_stock_purchase_value_summary` (SECURITY DEFINER) → client `public/shared/js/stock-purchase-explorer.js`. No other function, view, MV, policy, trigger or cron job references the MV. No costing, inventory-ledger or financial posting path reads it; the exposure is limited to the Stock-Purchase-Value explorer screen showing stale figures since 2026-05-21.

## Security observations fixed or queued

- `authenticated` held `MAINTAIN` on two small MVs: fixed (#1, #2). The expensive `mv_mis_executive_summary` was not exposed.
- `cleanup_old_jobs` executable by `authenticated`, no client use found: narrowed in the pending ETL migration.

## Update 2026-12-20 (UTC)

- **Job 48 scheduled run 2026-12-19 22:50 UTC (= 04:20 IST 20 Dec): `succeeded`** (`REFRESH MATERIALIZED VIEW`, 1.5 s, runid 383398) — first success since 2026-05-21. Post-run reconciliation: unique grain 1995 rows, rm_receiving 1,220,400.42 = source, item 1122 single row 73,985.96, other sections = `v_stock_current_by_item`. Second scheduled run (02:50 UTC / 08:20 IST) — see below.
- No further unclean restart: `pg_postmaster_start_time()` = 2026-12-19 12:28:54 UTC.
- **Applied `20261220021133_etl_jobs_batched_cleanup`** (via `apply_migration`, after the owner answered the confirmation prompt). Regression test `supabase/tests/db_stability/etl_jobs_cleanup.sql` PASS on production (rolled back). 133,069 rows eligible, 128 queued/in_progress/error rows protected; cron `etl_jobs_cleanup_batched_night` active; first run 20:12 UTC. Test note: `etl_jobs` has an insert trigger that rewrites `validation_status`, `vreg_date_extracted` and `error_text` on done rows, so those protections are asserted on real rows.
- Other sessions applied `ei_*` migrations today (20261219015925 … 20261219130451); they are class A drift (remote-only) in `MIGRATION_DRIFT_CLASSIFICATION.md`.

## Update 2026-12-20 04:23 UTC — job 48 second scheduled run
- **Job 48 run 2026-12-20 02:50 UTC (08:20 IST): `succeeded`**, 1.3 s. Two consecutive scheduled successes (22:50 and 02:50 UTC). Reconciliation after the run: A1 unique grain 1,995 rows; A2 rm_receiving 1,220,400.42 = source; A4 item 1122 single row 73,985.96; A5 other sections = `v_stock_current_by_item`. No unclean restart since 2026-12-19 12:28:54 UTC.
- WP-05 acceptance on the scheduled-refresh item is met. PR #645 still waits for the first nightly ETL cleanup batch (20:12 UTC tonight; check scheduled 21:00 UTC).

## Update 2026-12-20 21:00 UTC — first nightly ETL cleanup batches
- Cron `etl_jobs_cleanup_batched_night`: 5 of 5 ticks (20:12, 20:22, 20:32, 20:42, 20:54 UTC) `succeeded`, 2,000 rows each, 0.54–4.8 s, **no `DEFERRED_BUSY`**. Weekly job 7 (repaired `cleanup_old_jobs`) also ran at 04:30 UTC and succeeded (first success since the enum defect): 2,000 rows. Total deleted today 12,000; eligible remaining 121,255 (~7 more nights at 20,000/night).
- Protected-record integrity: candidate set contains 0 non-`done`, 0 `error_text`, 0 current-FY VREG rows; the 2 `error` rows remain. History audit: 0 orphaned job ids in the last 2 days, 0 with a non-`done` last state. The morning's 116 queued / 1 in_progress rows were processed by the ETL agent (361 `done` and 360 `in_progress` transitions in 18 h, last at 04:34 UTC), not deleted.
- ETL operational integrity: agent heartbeat fresh; no new jobs since 04:34 UTC (Sunday, no source activity). No restart since 2026-12-19 12:28:54 UTC.
- Quiet-window profiling window (16:30 UTC) was missed by the scheduler (session idle) and is rescheduled; see CHECKPOINT.
