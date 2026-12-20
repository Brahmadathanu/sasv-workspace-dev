# SASV database performance, resource governance and stability programme

> **Resume point:** see `CHECKPOINT_2026-12-19.md` (compute upgrade deferred; ETL migration pending).

Project `qhmoqtxpeasamtlxaoak` · audit date 2026-12-19 (read-only) · branch `claude/festive-galileo-qcocgx`

Times: **UTC** unless marked IST (IST = UTC+5:30). pg_cron schedules are UTC.

## 0. Status

| Item | State |
|---|---|
| Read-only audit (WP-01, WP-02, WP-06 evidence) | **Done** — this document. Nothing was changed in production. |
| WP-05 job 48 root cause + reconciled fix | **Prepared, verified read-only, not applied** (migration, rollback, tests in this branch). |
| WP-03 / WP-04 refresh and governance changes | **Planned, not implemented** (section 6). Requires per-function plans that need a quiet window to benchmark. |
| WP-06 compute upgrade | **Owner decision** (section 7). |
| WP-08 72-hour observation | Not started — starts after the owner-approved changes are applied. |
| Closure | **Not declared.** No improvement has yet been independently verified in production. |

**Two things need the owner's attention before anything else:**

1. **PostgreSQL restarted a second time today.** Besides the 07:36 IST restart in the brief, the logs show another unclean restart at **07:06 UTC = 12:36 IST** (section 1). It happened in a quiet period, with no heavy job running. The 02:00 UTC job collision therefore cannot be the only trigger.
2. **The Stock & Purchase serving MV has been stale for about 7 months** (job 48 last succeeded 2026-05-21). `rm_receiving` shows **2,294,820** in the MV against **1,220,400** in the authoritative source. Applying the fix changes figures users see (section 5).

## 1. Incident evidence

Sources: `postgres_logs` (Supabase logs), `cron.job_run_details`, `pg_postmaster_start_time()`.

| When (UTC) | IST | Evidence |
|---|---|---|
| 12-18 22:00 – 12-19 01:55 | 03:30 – 07:25 | Job 40 timed out at 122 s. Jobs 65 and 78 hit `job startup timeout` at 23:01, 00:43, 01:13. Job 69 timed out at 136 s (00:42). |
| 12-19 02:00 | 07:30 | Job 40 started and ran 133 s until it was cancelled by `statement timeout`. Job 49 ran 12.8 s alongside it. |
| 12-19 02:01 | 07:31 | Jobs 65 and 78 `job startup timeout` (73 s). |
| 12-19 02:05 | 07:35 | Job 41 started. Its record reads `server restarted`. |
| **12-19 02:06:16** | **07:36:16** | Log: `database system was interrupted; last known up at 02:04:04`, then `not properly shut down; automatic recovery in progress`. |
| 12-19 02:10 | 07:40 | Job 82 ran for the first time (the brief states it began after the restart; the history agrees). |
| 12-19 06:46:50 | 12:16 | Last known up before the second restart. Only routine job 82 ticks (about 25 s) ran in the preceding 30 minutes. |
| **12-19 07:06:03** | **12:36:03** | **Second `not properly shut down; automatic recovery in progress`.** `pg_postmaster_start_time()` confirms. |

What the evidence does and does not show:

- **Shown:** two unclean restarts in one day, both followed by automatic recovery. The first followed several minutes of heavy overlapping jobs and connection-startup timeouts. The second followed none.
- **Not shown:** the cause of either restart. The PostgreSQL logs hold no OOM, signal or `server process was terminated` line in either window, which is consistent with the postmaster itself being killed from outside, but that is an inference and not a finding. **Supabase support can read host-level logs we cannot** (kernel OOM events, container limits). Ask them (section 7).
- Earlier `server restarted` markers exist in cron history (2026-03-01, 03-08, 03-15, 03-22 ×2, 03-28, 04-30, 05-15, 05-22) and may include platform maintenance. So restarts are not new, but they are no longer isolated.
- Cumulative statistics were discarded by crash recovery. `pg_stat_statements` holds only ~27 minutes of data, and `pg_stat_user_tables` live/dead counters are zero. Bloat and autovacuum assessments are not meaningful until stats repopulate (re-run after 24 h).
- Job 82 is not the cause. It began after the first restart, and the first restart's preceding evidence involves jobs 40, 41, 65, 69 and 78.

## 2. Instance and configuration

| Item | Observed | Reference |
|---|---|---|
| Postgres | 17.4 on aarch64 | |
| Memory | ~954 MB physical; commit limit ~1.90 GB; peak commit ~2.31 GB; status SEVERE; swap in use | per the brief |
| Compute tier | Micro-class (1 GB, 2-core shared ARM) | Supabase Compute and Disk docs |
| Database size | **21 GB** | Micro's documented recommended maximum is **10 GB** |
| `shared_buffers` | 256 MB | |
| `work_mem` | 3.5 MB | `maintenance_work_mem` 64 MB |
| `max_connections` | 60 (Micro: 60 direct) | currently 13 in use |
| `statement_timeout` | 120 s (role default) | |
| `temp_file_limit` | −1 (unlimited) | |
| `cron.max_running_jobs` | 32; `cron.use_background_workers` = off | docs recommend ≤ 8 concurrent jobs, each ≤ 10 min |
| Extensions present | `pg_stat_statements`, `pg_cron`, `hypopg`, `index_advisor`, `pg_net` | |
| Cache hit ratio | 98.75 % | since the restart only |

The cron guidance (≤ 8 concurrent, ≤ 10 min) is respected: the highest overlap seen in 7 days is 4 jobs of ≥ 5 s. **The problem is not a job pile-up. It is a 21 GB database on a 1 GB host.**

## 3. Findings

| ID | Sev | Finding | Evidence |
|---|---|---|---|
| F-01 | High | Second unclean restart today at 12:36 IST, outside any heavy job. | §1 |
| F-02 | High | Job 48 failing since 2026-05-21; serving MV stale ~7 months; user-visible figures wrong. | §5 |
| F-03 | High | Database is 2.1× Micro's recommended maximum size on a 954 MB host; memory commitment SEVERE. | §2, §7 |
| F-04 | Med | Jobs 40 and 69 run close to the 120 s statement timeout and fail intermittently: job 40 3 of 14 runs (122–133 s); job 69 136 s once. Job 38: 126 s max, 1 timeout. | §6 |
| F-05 | Med | `job startup timeout` on jobs 65 and 78 (12 occurrences each in 7 days), always while a long job holds the host. Workers can't start a connection: a symptom of memory/CPU starvation, not a bug in 65/78 (each runs in ~0.1 s normally). | §1, §6 |
| F-06 | Med | 02:00–02:50 UTC (07:30–08:20 IST) carries about a dozen refresh jobs in 5-minute steps (27, 36–44, 48–51, 74, 79), in the same minutes as the start of the working day. The 22:00–22:50 UTC cluster is similar. | §4 |
| F-07 | Med | Job 7 (`cleanup_old_jobs`) fails weekly: its SQL references enum label `'cancelled'`, which does not exist (`queued, in_progress, done, error`). `etl_jobs` has grown to 210k rows (210 MB); 167k are past the 60-day retention. | §4 |
| F-08 | Low | `authenticated` holds MAINTAIN (right to REFRESH) on two serving MVs, against the SA5 migration's SELECT-only intent. Both are small (2 MB). The expensive `mv_mis_executive_summary` is **not** exposed. | §5 |
| F-09 | Low | Misleading job names: "…every_4h" jobs run twice daily; `daily_preflight_1300/1030/0800` run at 07:30/05:30/08:00 IST. | §4 |
| F-10 | Low | Job 72 fails by design when no inventory probe succeeded (guard raises). 2 of 7 in the last week. Not a defect. | §4 |
| F-11 | Info | Migration history drift: 105 applied remote migrations are absent from the repo and 8 repo migrations are not applied remotely (by name), e.g. `rm_receiving_single_source_priority`, `ppm_s1_secure_pricing_policy_write_rpcs`. Predates this work; **not touched**. | §8 |
| F-12 | Info | Advisor counts: 342 unindexed foreign keys, 752 unused indexes, 20 tables without a primary key, 13 multiple-permissive-policy, 3 RLS initplan. **None applied**, see §6.4. | Performance Advisor |

## 4. Cron audit (WP-02)

48 jobs: **42 active, 6 inactive** (10, 11, 22, 70, 73, 77: one-off recovery and trial jobs already disabled). 7-day figures from `cron.job_run_details`. "Verdict" is a recommendation, not an action taken. **No job has been disabled, and none will be disabled to save resources.**

### 4.1 Per-minute and per-5-minute jobs (≈ 99 % of all runs)

| Job | Schedule | Runs/7d | Avg | Max | Fail | Concurrency guard | Verdict |
|---|---|---|---|---|---|---|---|
| 65 procurement stage processor | every min | 10,060 | 0.09 s | 282 s | 12 (startup timeout) | queue-driven; no-op when empty | Keep. Cheap. Victim of F-05. |
| 78 management alerts | every min | 10,060 | 0.55 s | 282 s | 12 (startup timeout) | `pg_try_advisory_xact_lock` | Keep. Runs 14–18 s at every quarter-hour (closed-bucket recompute) — see §6.5. |
| 82 material readiness tick | every min (source check every 5th) | 304 since restart | 1.0 s | 45.5 s | 0 | change-driven (fingerprint), 30-min throttle | Keep. Already incremental. |
| 76 inventory projection | */5 | 2,012 | 0.8 s | 127 s | 1 (timeout) | advisory lock + dirty-month queue | Keep. Already incremental; the 127 s case is a full rebuild. |
| 68 costing stage processor | */5 | 2,012 | 0.2 s | 156 s | 0 | queue-driven, own 10-min timeout | Keep. |

### 4.2 Twice-daily refresh cluster (02:00–02:55 and 22:00–22:55 UTC)

| Job | UTC | IST | Avg | Max | Fail | Notes |
|---|---|---|---|---|---|---|
| 40 blocker snapshots | 02:00, 22:00 | 07:30, 03:30 | 91 s | 133 s | **3/14** | Timeouts. Rebuilds `pm_issue_priority`, `rm_unassigned_issues` from views via temp tables. **Primary optimisation target.** |
| 41 execution-gate snapshots | 02:05, 22:05 | 07:35, 03:35 | 36 s | 60 s | 1 (killed by restart) | |
| 39 priority queue snapshot | 06:10, 22:10 | 11:40, 03:40 | 11 s | 67 s | 0 | |
| 42 PM leverage | 02:10, 22:10 | | 16 s | 70 s | 0 | |
| 43 RM leverage | 02:15, 22:15 | | 11 s | 14 s | 0 | |
| 44 material status | 02:20, 22:20 | | 24 s | 32 s | 0 | |
| 37 RM reservation | 02:25, 22:25 | | 2.4 s | 3 s | 0 | |
| 38 PM reservation | 02:30, 22:30 | | 36 s | 127 s | 1 (timeout) | |
| 27 tally FG transfer MV | 02:35, 22:35 | | 1 s | 1.5 s | 0 | |
| 36 priority queue MV | 02:45, 22:45 | | 15 s | 16 s | 0 | |
| **48 stock/purchase value MV** | 02:50, 22:50 | | 1.7 s | 1.9 s | **14/14** | F-02. |
| 49/50/51 daily preflight | 02:00, 00:00, 02:30 | | 3.5/1.5/10.9 s | 13/2/18 s | 0 | |
| 74 inventory retrospective 45 d | 02:20, 02:40 | | 12 s | 39 s | 0 | |
| 79 inventory C2 serving | hourly :55, 00–21 + 23 | | 23 s | 66 s | 0 | Fingerprint + age gate (`max_age` 6 h); the 53–66 s runs are real refreshes. |
| 81 material readiness full refresh | 04:55, 22:55 | | 23 s | 23 s | 0 | Safety-net backstop of the change-driven job 82. Keep until 82 has run a full week. |

**Observation.** The existing design is sound: heavy refreshes already use advisory locks, fingerprints and dirty queues (jobs 69, 76, 79, 82). What is missing is not per-job protection but **spacing and cross-workload awareness**. The twice-daily cluster is serial, only 5 minutes apart, while each member can run 60–130 s. Several run concurrently with each other and with the every-minute jobs.

### 4.3 Remaining jobs

| Job | Schedule (UTC) | Avg / max | Verdict |
|---|---|---|---|
| 52/53 executive summary (forced) | 03:00, 23:00 | 48 s / 84 s | Forced refresh regardless of changes. Backstop for job 69. Candidate to relax **only after** the MV definition is checked for time-dependent content. Do not change blindly. |
| 69 executive summary catch-up | :12,:42, hours 0–1, 4–20, 23 | 2.9 s / 136 s | Change-driven. 136 s run exceeded the 120 s timeout once; the next tick self-healed. Optimise the MV, not the timeout (§6.2). |
| 63/66/67 costing and procurement requests | daily/weekly/month-end | < 1 s | Keep. |
| 71/72 inventory movement probe, refresh | 23:15, 00:15 | 11 s / 0.3 s | Keep. 72 is guarded by 71. |
| 75 inventory recovery hourly | :15, 04–17 | 4 s / 16 s | Keep. |
| 80 periodic month-end capture | 18:31/36/41 | < 0.1 s | Keep. 3 attempts per night are deliberate retries. |
| 7 etl_jobs cleanup | Sun 04:30 | — | **Broken (F-07).** |
| 8/9 maybe_push_stock | 03:07/03:37 (03–04 h), 18:25 | 1–2 s | Keep. |
| 15 cleanup_raw | 19:00 | 0.1 s | Keep. |
| 16 forecast monthly | 26th 02:00 | — | Keep. |
| 17 sales_monthly | 21:45 | 17 s | Keep. |
| 21 forecast MV | 03:10 | 1 s | Keep. |
| 23 supply rollup | 03:40 | 9 s | Keep. |
| 24/25 issue ingest | 19:10 | < 1 s | Keep. |

**Avoidable polling.** The ETL desktop agent polls PostgREST about 23 times a minute (`etl_jobs` select, `agent_heartbeats` upsert). It costs ~0.4 ms per call and does not grow storage (`agent_heartbeats` holds 2 rows), so it is **low impact**; it would only matter on a client-side change, which is out of scope ("avoid unnecessary client-side changes").

## 5. WP-05 — Stock & Purchase integrity (job 48)

### Root cause

1. `app_private.mv_stock_purchase_value_base` has a unique index on `(section_key, inv_stock_item_id)`.
2. Its `rm_receiving` branch reads `v_rm_rms_stock_current`, which is at **Tally-line grain** (one row per Tally stock-item name in the RMS godown), joined to `inv_stock_item_alias`.
3. Stock item **1122** (`I00000UF`, *Gulgulu – Sudhi*) has two valid mapped aliases, both created 2025-11-25: alias 173 *"Gulgulu: Grade 1 - Sudhi (Gulika)"* and alias 813 *"…(Production)"*. Tally currently reports both lines on 2026-12-19:

   | Tally line | qty | rate | stock value |
   |---|---|---|---|
   | …(Gulika) | 0.0 | — | — |
   | …(Production) | 40.16 | 1,842.28 | 73,985.96 |

4. Two source rows for one key → `REFRESH … CONCURRENTLY` fails with `duplicate key … (rm_receiving, 1122)`.

Many-to-one aliasing is intentional master-data design, so the defect is the MV's grain, not the data. **Not used:** `DISTINCT`, deleting rows, dropping or relaxing the unique index, or filtering item 1122.

### Impact (measured read-only)

| | MV (stale) | Authoritative source |
|---|---|---|
| `rm_receiving` items | 165 | 176 |
| `rm_receiving` total | 2,294,820.44 | 1,220,400.42 |
| items whose value differs | **149 of 176** | |
| job 48 history | 566 runs; last success **2026-05-21**; 424 failures, all duplicate-key from 05-21 | |

Consumer: `public.fn_stock_purchase_value_summary` (feeds the Stock & Purchase Explorer). It has been serving the stale snapshot. Other sections (`rm_ready_to_use`, `plm`, `consumable`, `fuel`) are equally stale.

### Fix (prepared, not applied)

`supabase/migrations/20261219092854_stock_purchase_value_base_canonical_item_grain.sql`

- Aggregates the receiving branch by canonical item: `round(sum(coalesce(stock_value,0)),2)`. Per-line values are already `round(qty*rate,2)`, so the sum is exact. Other branches unchanged.
- Builds the replacement beside the live MV, verifies uniqueness and reconciliation **inside the migration** (it aborts atomically on mismatch), then swaps.
- Retains the old MV as `mv_stock_purchase_value_base_pre_20261219` (access revoked) so rollback is an instant rename. Drop it after the observation period.
- Recreates the `security_invoker` public view and restores SELECT-only ACLs (SA5 intent); see F-08.
- Companion `20261219092911_revoke_maintain_from_authenticated_on_serving_mv.sql` removes the stray MAINTAIN grant on the second MV.

### Read-only reconciliation of the proposed definition (run against production)

| Check | Result |
|---|---|
| Source mapped lines / distinct items | 177 / 176 |
| New MV rows / distinct keys | 176 / 176 (unique) |
| New total vs source total | 1,220,400.42 = 1,220,400.42 |
| Items with inconsistent descriptors across alias lines (would break `GROUP BY`) | 0 |
| Unmapped receiving lines excluded | 2 lines, value 0.00 |

### Test baseline (current production, before the change)

`supabase/tests/db_stability/wp05_stock_purchase_integrity.sql`, run read-only against production on 2026-12-19: **A1, A7, A8, A10 pass; A2, A3, A4, A5, A6 fail.** The failures are the expected pre-change state: stale totals, 149 differing items, item 1122 at 0.00, ACL drift. A9 first failed because the test named the wrong consumer function; it now names `fn_stock_purchase_value_summary` (the function that exists in production) and has not been re-run. All checks are expected to pass after the change; that has **not** yet been demonstrated.

## 6. WP-03 / WP-04 — refresh optimisation and resource governance (plan)

I inspected the implementations before proposing anything. **No function body has been changed.** Performance work on 60–130 s analytical queries needs `EXPLAIN (ANALYZE, BUFFERS)` runs that should not happen during operational hours on a host that has restarted twice today. Each item below therefore states what was found and what the verified change would be.

### 6.1 Is native Supabase scheduling enough? (WP-04)

**Mostly yes, with one targeted addition.**

- Per-workload protection already exists and works (advisory locks + fingerprints). No external orchestrator is justified.
- Overlap between different heavy workloads is moderate (max 4). Re-spacing the twice-daily cluster removes most of it with **zero new code**: cron-only change via `cron.alter_job` and a migration that records it.
- Proposed **spacing plan** (preserves every job, frequency and function): spread the 12 cluster jobs across 02:00–03:50 UTC and 22:00–23:50 UTC in ≥ 10-minute steps, longest jobs first, and keep 02:00–02:30 UTC (07:30–08:00 IST) clear of the heaviest ones (40, 41, 38, 42). Exact times require the owner's freshness requirement (decision D-4).
- Only if spacing proves insufficient in the 72-hour window: add **one** shared advisory lock key (`sasv:heavy-refresh`) taken with `pg_try_advisory_xact_lock` by the 5 heaviest refreshes, plus a one-row `app_private.heavy_job_deferral` marker. A deferred job records itself and a **single** existing every-5-minute tick (job 76) drains the marker. Nothing is lost, and no new poller is created. I don't recommend building this speculatively.

### 6.2 Targets and findings

| Target | Finding | Proposed verified change |
|---|---|---|
| Job 40 blocker snapshots | From the timeout errors: snapshots are rebuilt wholesale each run through temp tables fed by views, and the cancelled statements were inside `f_norm_key`/`normalise_alias_key` (per-row key normalisation). 3 of 14 runs hit the timeout. The 11 kB function body has **not** yet been profiled; treat the per-row normalisation as the lead hypothesis, not a conclusion. | Profile with `EXPLAIN (ANALYZE, BUFFERS)` in a quiet window; replace per-row normalisation with a precomputed key or `IMMUTABLE` inline form; avoid rebuilding unchanged months. Gate on source fingerprint as job 79 does. |
| Job 41 / 38 / 42 | Same family as 40. | Same method; fixes in the shared views/functions benefit all. |
| Job 69 / 52 / 53 EI summary | MV is only 64 kB but refreshes in 47–136 s, so the cost is in the defining query, not the data volume. Already change-driven (job 69). | Profile the MV query; materialise the expensive intermediate or add an index. Keep CONCURRENTLY. |
| Job 79 C2 serving | Already fingerprint-gated; full rebuild 53–66 s from `v_inv_c2_stock_mos_shadow`. | Incremental only if profiling shows a separable hot join; otherwise leave. |
| Job 76 projection | Already incremental by dirty month; 127 s is a full rebuild. | Leave; check why a full rebuild was triggered (month rollover or `rebuild_all`). |
| Job 82 / 81 material readiness | Change-driven with a 30-min throttle; every refresh ≈ 24 s. | Leave. Revisit 81 after a clean week. |
| Job 78 alerts dispatch | Per tick it materialises `eligible` users and calls `app_get_permissions_core(u.id)` per eligible user **every minute**, then computes source signals per quarter-hour bucket (14–18 s spikes). | Cache the per-user scope token with an invalidation key, or compute it only when the permissions fingerprint changes. Preserve `scope_token` semantics exactly. |
| Periodic reporting `ei_periodic_report_document_v1` | Wrapper, `statement_timeout=30s`; the expensive part is the documents it assembles. | Look at call frequency from the client and caching of the generated document per `(kind, end)`; needs a client-call audit first. |
| Job 7 | Defect F-07. | Remove `'cancelled'` and **batch** the delete (e.g. 10 k rows per run). A naive fix deletes 167 k rows in one statement on first run. |

### 6.3 Constraints honoured

No timeouts raised; no jobs disabled; calculation semantics, canonical sources, RLS and grants untouched.

### 6.4 Advisor recommendations — assessed individually, none applied

| Advisor | Count | Assessment |
|---|---|---|
| `unused_index` | 752 | **Do not drop on this evidence.** Index usage counters were reset by the crash, so "never used" is unreliable today. Re-assess after ≥ 30 days of stats. Note: each unused index also costs RAM and write time on a 1 GB host. |
| `unindexed_foreign_keys` | 342 | Most are on small tables and add write cost and memory. Index only where `pg_stat_statements` shows a join/delete on that FK is slow. |
| `no_primary_key` | 20 | Review; some are staging/snapshot tables where a key is not meaningful. |
| `multiple_permissive_policies` (13), `auth_rls_initplan` (3) | | Valid, low-risk performance fixes **but they modify RLS policies**; kept out of this performance package to honour "do not weaken permissions". Handle in a reviewed security change. |

## 7. WP-06 — infrastructure assessment

**Optimisation alone is not sufficient to remove the risk; a compute upgrade is justified in addition to it.** This does not claim an upgrade fixes the restarts.

| Evidence | Reading |
|---|---|
| DB 21 GB vs Micro recommended max 10 GB | Working set far exceeds RAM; 256 MB buffer cache over 21 GB. |
| Commit limit 1.90 GB, peak 2.31 GB, status SEVERE, swap occupied | Per the brief; memory headroom is insufficient on any reading. |
| `job startup timeout` only when long jobs run | Host starved while forking workers (F-05). |
| Second restart in a quiet period | Optimising the 02:00 cluster alone cannot be assumed to prevent restarts. |

| Tier | Memory | Recommended max DB | Price (per docs) | Max direct conns |
|---|---|---|---|---|
| Micro (current) | 1 GB | 10 GB | ~$10/mo | 60 |
| **Small** | 2 GB | 50 GB | ~$15/mo | 90 |
| Medium | 4 GB | 100 GB | ~$60/mo | 120 |

Recommendation: **Small as the minimum**; Medium if the owner wants real headroom for the analytic refreshes plus daytime users. A tier change **restarts the database** (brief downtime), so it needs a scheduled window.

**Not changed:** memory settings, `cron.use_background_workers`, `max_connections`, swap behaviour. `cron.use_background_workers = on` would remove the `job startup timeout` failure class and avoids libpq connections, but needs a restart — bundle it with the upgrade window if the owner agrees. I recommend **not** tuning `work_mem`/`shared_buffers` on the current tier.

## 8. WP-07 — verification and rollback provisions

| Requirement | Provision |
|---|---|
| Before/after query performance | Natural benchmark: `cron.job_run_details` durations and failure counts per job, captured as the **before** baseline in §4 (7-day). Compare the same query after the change; no synthetic production benchmark. |
| Cron scheduling comparison | §4 is the before table; the spacing plan will add an after column. |
| Data integrity | §5 reconciliation and test A2–A5. |
| Security / permissions | Test A6, A7; ACLs only narrowed; RLS untouched. |
| Freshness | Job 48 `succeeded` in `cron.job_run_details` at the next 02:50/22:50 UTC run; MV matches source on re-run of A2/A3/A5 right after a refresh. |
| Regression tests | `supabase/tests/db_stability/wp05_stock_purchase_integrity.sql`. |
| Rollback | `supabase/rollback-evidence/db-stability-20261219/` (instant rename; old MV retained through the observation period). |
| Migration consistency | New files follow the repo's preimage-guard convention. Applied remote versions are server-stamped; the repo filename must be aligned to the applied version after apply. Pre-existing drift (F-11) is documented, not fixed here. |

## 9. WP-08 — monitoring and closure

**Native, no new infrastructure** (all read-only queries on existing facilities; run by an operator or a dashboard SQL snippet):

| Signal | Query |
|---|---|
| Restarts | `select pg_postmaster_start_time(), now()-pg_postmaster_start_time();` Alert if uptime < 24 h unexpectedly; also Logs Explorer for `not properly shut down`. |
| Cron failures | `select jobid, count(*) filter (where status='failed') f, count(*) n from cron.job_run_details where start_time>now()-interval '24 hours' group by 1 having count(*) filter (where status='failed')>0;` |
| Stale serving data | Job 48/79/82: `max(start_time) filter (where status='succeeded')` per job older than 2× its period; `app_private.inv_c2_serving_state.status`; `app_private.material_readiness_control.last_success_at`. |
| Query regressions | `pg_stat_statements` top-N by `total_exec_time` and `mean_exec_time`, snapshot before/after. |
| Resource pressure | Supabase Dashboard → Reports (memory, swap, CPU, connections) and Database → Advisors. |
| Table growth | `etl_jobs` row count and `cron.job_run_details` size (docs: not cleaned automatically). |

I recommend a scheduled, cheap (< 100 ms) job later only if the owner wants push alerts; I have not created one.

**Observation protocol (≥ 72 h after the last change):** zero unexpected restarts; job 48 succeeds ×6; jobs 40/69 no timeouts; `job startup timeout` count for 65/78 compared with this week's 12/12; no new advisor warnings; freshness checks green; then closure report. **Closure is not declared until these are independently verified.**

## 10. Owner decisions

| # | Decision | Why it is yours |
|---|---|---|
| D-1 | Apply the WP-05 migrations now. Users will see Stock & Purchase figures change (receiving 2.29 M → 1.22 M) because the old numbers were 7 months stale. | Changes visible financial figures. |
| D-2 | Approve a compute upgrade (Small minimum, Medium recommended for headroom) and a window for the restart; optionally enable `cron.use_background_workers` in the same window. | Paid change and downtime. |
| D-3 | Open a Supabase support request for the cause of the 07:36 and 12:36 IST restarts (host OOM / container events). | Only they can read host logs. |
| D-4 | Freshness requirement for the twice-daily blocker/gate/leverage snapshots (are two refreshes a day acceptable, or is intraday freshness expected as the names imply?). | Determines the spacing plan. |
| D-5 | Approve a batched, off-hours `etl_jobs` clean-up (167 k rows) and the F-07 fix. | Large delete. |

Everything else in this package I will carry out without further approval requests.
