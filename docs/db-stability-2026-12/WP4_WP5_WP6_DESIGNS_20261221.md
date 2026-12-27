# WP4 / WP5 / WP6 — design only (21 Dec 2026). NOTHING here is applied.

No production schedule, view, function, Edge Function or credential was changed to produce this document. All figures are from read-only `cron.job` / `cron.job_run_details` queries on 21 Dec 2026 (last 10 successful runs, avg/max seconds) or from the committed profiling evidence.

## WP4 — Dependency-aware cron coordination (design; needs owner approval to deploy)

### Current cluster (UTC; IST = +5:30), unchanged
| t (UTC) | job | name | avg / max s |
|---|---|---|---|
| 02:00 | 40 | blocker snapshots (S1) | 73.9 / 114.0 (pre-S1 history; post-S1 runs 34.9, 33.6) |
| 02:05 | 41 | execution-gate snapshots (S1) | 41.7 / 88.5 (post-S1 26.0, 26.4) |
| 02:10 | 42 | PM leverage snapshot | 18.1 / 70.0 |
| 02:15 | 43 | RM leverage snapshot | 12.5 / 14.8 |
| 02:15 | 84 | job-72 conditional retry | 0.6 |
| 02:20 | 44 | material-status snapshots | 16.3 / 31.2 |
| 02:20, 02:40 | 74 | inv_movement_retrospective_45d | 9.4 / 39.0 |
| 02:25 | 37 | RM reservation snapshot | 2.8 / 3.8 |
| 02:30 | 38 | PM reservation snapshot | 26.4 / 58.9 |
| 02:45 | 36 | priority queue MV | 15.0 / 16.2 |
| 02:50 | 48 | stock/purchase MV | 0.8 / 1.7 |
| 03:00 | 52 | EI summary (morning) | 48.1 / 84.1 |
| 06:10, 22:10 | 39 | priority-queue snapshot (also collides with 42 at 22:10) | 15.4 / 67.2 |
| 55 min, most hours | 79 | C2 serving refresh | 21.2 / 57.4 |

Note: jobs 36–44 run at both 02:xx and 22:xx; 39 runs at 06:10 and 22:10 only (it is the daytime-independent job and must stay so).

### Why not a topological order
The priority queue + its serving MV (36) depend on the RM/PM reservation snapshots (37/38); 37 reads the priority MV and 38 reads the live priority view. That is a **feedback cycle**. Each refresh therefore consumes the previous cycle's output of the other; this is the present, tolerated freshness semantic (≤ one 4-hour cycle of lag). No design below assumes a DAG or re-orders jobs to remove "apparent inversions".

### Observed overlap risk (facts)
- Worst-case overlaps from max durations: 40 (≤114 s) over 41's start at +5 min; 42 (≤70 s) over 43/44/37; 38 (≤58.9 s) over 36 at +15 min; 74's 02:20 run coincides with 44; job 84 coincides with 43. These are the pre-S1 maxima; post-S1 job 40/41 are ~35 s / ~26 s, so the cluster is now sequential in practice at S1 durations.
- The 20 Dec ~10:03–10:35 UTC stall had no unique cause established and is NOT attributed to this cluster.

### Proposed mechanism (no schedule change required initially)
1. **Observation-first (no approval needed, read-only):** MONITORING_QUERIES m3_cron_overlap already reports overlaps; after the next two 02:00/22:00 cycles record actual overlap durations from `cron.job_run_details` for 36–44, 48, 74.
2. **If overlaps still occur: serialise by shared advisory-lock wrapper**, not by dropping jobs. Each cluster function (or a thin `SECURITY DEFINER` wrapper registered as the cron command) takes `pg_advisory_xact_lock(<cluster key>)` with `lock_timeout` ≤ 60 s and **skips with a logged row, never fails the later job**, preserving the existing "independent fallback": job 39 and job 41 keep working if any peer is late. S1 already uses this pattern between 40 and 41 (shared bounded publication lock); extending it is additive.
3. **Schedule re-spacing (only if 2 is insufficient)** moves jobs by ≤ 5-minute offsets inside the same 02:xx/22:xx hour, keeping 4-hour frequency and the cycle order 37→38→36 relative to each other as currently scheduled (25, 30, 45).

### Exact restoration (current command text is not edited by this design)
```sql
-- Run only if a future approved re-spacing is applied and must be undone. Current values captured 21 Dec 2026:
SELECT cron.alter_job(36, schedule := '45 2,22 * * *');
SELECT cron.alter_job(37, schedule := '25 2,22 * * *');
SELECT cron.alter_job(38, schedule := '30 2,22 * * *');
SELECT cron.alter_job(39, schedule := '10 6,22 * * *');
SELECT cron.alter_job(40, schedule := '0 2,22 * * *');
SELECT cron.alter_job(41, schedule := '5 2,22 * * *');
SELECT cron.alter_job(42, schedule := '10 2,22 * * *');
SELECT cron.alter_job(43, schedule := '15 2,22 * * *');
SELECT cron.alter_job(44, schedule := '20 2,22 * * *');
SELECT cron.alter_job(48, schedule := '50 2,22 * * *');
SELECT cron.alter_job(74, schedule := '20,40 2 * * *');
SELECT cron.alter_job(79, schedule := '55 0,1,3-21,23 * * *');
SELECT cron.alter_job(84, schedule := '15 2 * * *');
```
(`cron.alter_job` leaves `command` unchanged; verify with `SELECT jobid,schedule,active FROM cron.job` afterwards.)

### Acceptance criteria for a future deployment
Same frequency per job; freshness of each target ≤ previous; zero skipped-for-lock runs lasting >1 cycle; no job disabled; run-details for next two cycles all `succeeded`; restoration SQL above tested on the live catalogue read-only (jobids/schedules match).
**Approval required** to implement 2 or 3.

## WP5 — Shared-computation design for the PM blockers source view (design only)

Evidence preserved in `evidence/PM_BLOCKERS_VIEW_PROFILE_2026-12-21.md` (1,412 rows; ~571,557 buffer touches; ~157 MB temp; 5,681-line plan; repeated inlined subqueries `p_93`, `g_13`, `r_13`). Only a 45-line excerpt was retained; runtime was not captured. **A tenfold buffer reduction is a target, not a result.**

Design:
1. Resolve each repeated inlined subquery to a single computation per call: materialise it once into a `pg_temp`-qualified staging relation (the S1 pattern already proven for the PM/RM raw source), or a `MATERIALIZED` CTE inside a SQL function that returns the view's exact column list.
2. The public view definition stays unchanged for consumers; the job-side function reads the shared stage. The view is replaced only after equivalence is proven.
3. Contract preserved: identical output columns, types, order, row multiplicity (no DISTINCT introduced), NULL handling and business semantics; verified by symmetric `EXCEPT ALL` against the original view on the same inputs, including duplicate, null, tie, empty and month-rollover cases (same harness as `wp03_regression.sql`).
4. Measure in the isolated fixture first (EXPLAIN (ANALYZE, BUFFERS) buffers/temp); any production profile needs a separately approved safe window — none is requested now.
RM view and C2 (job 79) follow after PM acceptance; C2's `v_inv_c2_stock_mos_shadow` fingerprint/generation guards must remain byte-identical in behaviour (failure preserves previous serving data).

## WP6 — Secure cleanup-raw scheduler (design only; Edge Function change needs separate approval)

Facts: Edge Function `cleanup-raw` v6 has `verify_jwt=false`, no handler auth, and service-role storage list/delete; cron job 15 calls it with only `Content-Type`; pg_net's queue tables are PUBLIC-writable/readable and `postgres` cannot revoke that.
Design:
- **Preferred: remove the HTTP hop.** Replace the call with an in-database retention function (`SECURITY DEFINER`, locked search_path, EXECUTE only for `postgres`) that deletes `storage.objects` rows via the supported Storage API pattern, or an Edge Function invoked only by an authenticated scheduler. If storage object deletion must go through the Storage API (it must, to remove the underlying files), keep the Edge Function but gate it.
- **Gate the Edge Function:** `verify_jwt=true` plus an in-handler check that the caller's JWT role is `service_role`, or a shared secret compared in constant time and stored as an Edge Function secret (never in `cron.job.command`, `net.http_request_queue`, or any PUBLIC-readable structure). Secrets visible to a cron command are visible to anything that can read `cron.job` or pg_net queues, so the scheduler must not carry a reusable credential: use a **short-lived, single-purpose signed token minted at run time** (e.g. HMAC of date + nonce with a key held in Vault and read by a SECURITY DEFINER function), and have the handler verify and reject replays; the queued request then contains only a one-time token.
- Retention semantics unchanged; run nightly as now; first run dry-run (list-only) before deletion.
- Until deployed: job 15 continues as it is (not disabled); risk stays recorded as gate 07 OPEN-SECURITY.
Other WP6 items unchanged: `monitor_ro` stays NOLOGIN with no secret; the monitoring workflow stays inert; e-Aushadhi `anon` changes deferred; lab ACL correction preserved (verified live 21 Dec: `{postgres,authenticated,service_role}`, anon false); Micro compute retained.
