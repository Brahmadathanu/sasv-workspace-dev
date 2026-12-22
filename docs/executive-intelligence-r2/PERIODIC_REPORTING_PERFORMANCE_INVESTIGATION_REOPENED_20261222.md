# Periodic Reporting: performance investigation reopened (read-only), 22 Dec 2026

Trigger: three of 33 successful report computations in the PR #659 acceptance run exceeded the 20 s target (W-F3 22.6 s, W-R1 21.3 s, overlap recovery after O2 24.0 s; none reached the 30 s ceiling). This reopens section 4 ("S2, performance investigation") of `PERIODIC_REPORTING_FINAL_SERVER_RECEIPT_20261221.md`. Everything here is read-only `SELECT`s against `pg_stat_statements`, `pg_stat_database` and `cron.job_run_details`. **No server optimisation is implemented and no setting, function or migration was changed; any change needs owner approval.**

## 1. What the post-upgrade measurements now show
The earlier receipt noted that no post-upgrade timing existed. It does now.
| Measure | Value |
| --- | --- |
| Report document RPC, server side (`pg_stat_statements`, 42 calls since the last statistics reset) | mean 15.15 s, max 23.79 s, standard deviation 3.26 s |
| Same RPC, browser side (33 successful computations) | 11.0 to 24.0 s; the slowest browser time (23.98 s) matches the slowest server time (23.79 s), so the delay is in the database, not the network or the client |
| Statement path (3 calls) | mean 2.74 s, max 4.20 s |
| Temporary-file spill | 732,798 blocks written over those 42 calls, about 17,400 blocks (about 136 MB) per computation; unchanged by the Small upgrade and consistent with the known monthly temp-disk item |
| Response size | 10.1 MB daily, 10.9 MB weekly, 11.9 MB monthly |
| Per-kind browser times | daily 11.0 to 18.7 s, weekly 12.7 to 22.6 s, monthly 15.0 to 17.9 s |

## 2. Hypothesis tested: contention with scheduled jobs
Cron jobs 78 (`ei_r8_management_alerts_dispatch`, every minute, up to 3.9 s, one 15.8 s run at 10:15) and 82 (`ei_material_readiness_tick`, every five minutes, about 2.3 s, one 31.1 s run at 10:00 IST) run in the same database. I compared their run windows with the report runs.
- W-F3 (10:34:01 IST, 22.6 s) and W-R1 (10:36:31, 21.3 s) did **not** overlap any recorded cron run (the nearest were 10:30 and 10:35, which had ended or not started).
- M-R1 (10:15:12) overlapped the 15.8 s run of job 78 and was not slow (15.0 s); D-F2 (10:00:02) overlapped the 31.1 s run of job 82 and was not slow (14.7 s).
- **The scheduled-job contention hypothesis is not supported for the slow runs.** The cause of the three slow runs is **undetermined**. The remaining candidates are plan variation on the weekly path, temp-spill I/O variance, and the material-evidence refresh state flipping between "available" and "not available" (observed in the same period between 10:04 and 10:11), which changes how much work the material section does.

## 3. What a next, approved step would be (not done)
1. Capture per-call timing for the weekly path with `auto_explain` or an owner-run `EXPLAIN (ANALYZE, BUFFERS)` inside an owner session at both evidence states (assessment current and stale).
2. Decide, with the owner, among: a statement-local `work_mem` for the heavy material view to remove the temp spill; reusing the served material assessment instead of recomputing; reducing the 10 to 12 MB payload; or accepting the current 11 to 24 s and re-stating the target. Each is a server change and is not proposed for implementation here.
3. Re-measure after any change with the same helper; the 20 s target stays "not demonstrated" until all runs are under it.

## 4. Status
The 20 s target is **not met in every run**; the 30 s ceiling and the single-computation admission control held throughout (five overlap pairs, five refusals of 82 to 299 ms). The investigation stays open.
