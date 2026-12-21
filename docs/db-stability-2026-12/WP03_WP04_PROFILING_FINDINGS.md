# WP-03 / WP-04 — read-only profiling findings (2026-12-20, no production change made)

Source: `pg_stat_statements` since the 2026-12-19 12:28 UTC restart (~14 h) and `cron.job_run_details` (24 h, which still includes the two 19 Dec restarts, so max durations ≈ 574 s on jobs 68/82 are restart artefacts). Heavy `EXPLAIN (ANALYZE, BUFFERS)` is deliberately **not** run in the 02:00–02:55 / 22:00–22:55 UTC clusters or during IST operating hours; do it in a quiet window (suggest Sunday 20:30–21:30 UTC, i.e. after the ETL night-clean slot is idle, or 17:00–18:30 UTC).

## Ranked by total execution time (post-restart)
| Rank | Statement (cron job) | Calls | Total s | Mean ms | Max ms | Temp written | Note |
|---|---|---|---|---|---|---|---|
| 1 | `material_readiness_tick` (82, every minute) | 825 | 547 | 662 | 49,304 | 50,760 blk (~0.4 GB) | median 0 s; cost is in a few runs that do real work |
| 2 | `ei_alerts_dispatch` (78, every minute) | 825 | 380 | 460 | 17,929 | 7,482 blk | per-minute per-user permission recompute (hypothesis from audit; still unprofiled) |
| 3 | `inv_c2_serving_refresh` (79) | 13 | 201 | 15,463 | 52,864 | 112,628 blk (~0.9 GB) | 331k shared blocks read |
| 4 | `refresh_execution_gate_snapshots_current_month` (41) | 2 | 138 | 68,755 | 88,354 | 137,178 blk (~1.1 GB) | |
| 5 | `refresh_blocker_snapshots_current_month` (40) | 1 | 109 | 108,845 | 108,845 | 115,182 blk (~0.9 GB) | runs ~115 s against a 120 s statement timeout: failed 1 of the last 2 runs |
| 6 | `refresh_inv_month_projection` (≈ every 5 min) | 165 | 74 | 448 | 47,273 | 20,406 blk | |
| 7 | `ei_refresh_summary_guarded` (52/53/69) | 24 | 49 | 2,043 | 48,598 | 4,876 blk | |

## Evidence-based conclusions
1. **Temp-file spill is the dominant, fixable pattern.** Jobs 40, 41, 79 each write ~0.9–1.1 GB of temp blocks per run on a 1 GB host. The remedy is query-shape work (pre-aggregate before joins, drop redundant sorts/DISTINCTs, narrower projections), not raising `work_mem` or timeouts. Needs `EXPLAIN (ANALYZE, BUFFERS)` in the quiet window to name the operators.
2. **Job 40 is a near-miss, not a slow job to be given more time.** 115 s of a 120 s limit; raising the limit is prohibited as a substitute for optimisation. First target.
3. **Job 41 runs 5 minutes after job 40** (02:05 UTC) and job 40's tail overlaps job 41's start; both together with 02:00/02:10 siblings form the cluster that preceded restart #1. Re-spacing (≥10–15 min steps, heaviest outside 02:00–02:30 UTC, same twice-daily frequency, no job disabled) is low-risk and independent of query tuning.
4. **Per-minute jobs 78 and 82 cost ~927 s/14 h combined** mostly in a few long runs. Both already use fingerprint/advisory gating; the next step is to profile what the long runs recompute, not to change frequency.
5. **New finding — job 72** (`inv_movement_daily_refresh_0545_IST`, 00:15 UTC) failed with `No recent successful inventory probe for SASV 2026-2027`. This is a guard in the function, probably correct behaviour when the upstream inventory probe has not run; needs the owner/inventory team to confirm the probe schedule precedes 00:15 UTC. No change made.
6. Jobs 52/53/69/76 each show statement-timeout failures in the window (47–50 s); they coincide with the restart periods and must be re-evaluated after the 72 h observation before attributing them to query cost.

## Proposed change set (nothing applied; each a separate reviewed migration with preimage guard, rollback and test)
- **P1** cron re-spacing of the 02:00–02:55 and 22:00–22:55 UTC clusters (frequency unchanged). Migration = `cron.alter_job(schedule => …)` only; rollback = restore old schedules (captured in `rollback-evidence/…/cron_schedules_before.sql` when applied).
- **P2** rewrite of jobs 40 / 41 refresh functions to eliminate temp spill (after EXPLAIN).
- **P3** job 79 serving refresh: avoid re-reading 331k blocks per run (after EXPLAIN).
- **P4** index work only where unused/duplicate-index and FK-index advisors are confirmed with ≥ 24 h of repopulated stats; no advisor recommendation applied yet.

## Order of work after allowance reset
P1 (design, apply off-hours) → quiet-window EXPLAINs for 40/41/79/78/82 → P2/P3 → start the **72-hour observation** only after these are in.
