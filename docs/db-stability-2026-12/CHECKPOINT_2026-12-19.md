# Checkpoint — 2026-12-19 (resume here)

Written because the usage allowance was at 98%. **No disruptive production operation is to be started before the allowance resets.** Read-only checks are fine.

## Decisions in force
- **Compute upgrade DEFERRED** until further explicit owner approval. Micro stays. It is an evidence-driven decision, not a predetermined outcome. Small only if ever approved; never Medium. `COMPUTE_UPGRADE_RUNBOOK.md` stays as reference; no window is set.
- Order of work: (1) exhaust practical DB optimisation; (2) obtain Supabase Support findings on both restarts; (3) only then revisit compute.
- Standing constraints from the brief still apply (no disabling jobs, no timeout increases as a substitute, preserve RLS/permissions, native features, 72 h observation before closure).

## State of production (changed today)
| Version | Change | State |
|---|---|---|
| 20261219092854 | WP-05 canonical-item-grain MV for `mv_stock_purchase_value_base` | Applied, A1–A10 pass, manual concurrent refresh OK |
| 20261219092911 | Revoke MAINTAIN from client roles on `mv_tally_fg_transfer_snapshot_latest` | Applied |

Retained rollback target: `app_private.mv_stock_purchase_value_base_pre_20261219` (drop only after the observation period, via a separate migration).

## Pending migrations
- `supabase/migrations/20261220021133_etl_jobs_batched_cleanup.sql` — **NOT applied.** `apply_migration` hit an unanswered Supabase confirmation prompt and timed out; nothing was applied (verified read-only). Next step: owner approves the prompt / says retry → apply → rename file to server-stamped version → run `supabase/tests/db_stability/etl_jobs_cleanup.sql` (self-rolling-back) → check first scheduled run (`app_private.etl_jobs_cleanup_log`, `cron.job_run_details`, watch for `DEFERRED_BUSY`). Rollback: `rollback-evidence/db-stability-20261219/rollback_etl_jobs_batched_cleanup.sql`. This is a production change, so it waits for the allowance reset.

## PR status
- PR #645 (`claude/festive-galileo-qcocgx` → `main`) open: https://github.com/Brahmadathanu/sasv-workspace-dev/pull/645. All work is committed and pushed. **Do not merge** until the ETL migration is applied and renamed. Not subscribed to PR activity.

## Verification still required
1. Job 48 *scheduled* success (22:50 UTC 19 Dec, 02:50 UTC 20 Dec) in `cron.job_run_details`; no new failures.
2. ETL cleanup first run and nightly drain (~7 nights, ≤20,000 rows/night).
3. 72 h observation after the last production change: restarts (`pg_postmaster_start_time()`), cron failures/"job startup timeout" for jobs 40/41/65/68/69/76/78/79/81/82, memory/swap on dashboard.
4. Re-check bloat/autovacuum and index usage once stats repopulate (≥24 h; index usage ideally 30 days). Apply no advisor recommendation before that.

## Remaining work packages
- **WP-03/04 (next, read-only first):** profile with `EXPLAIN (ANALYZE, BUFFERS)` in a quiet window — job 40/41/38/42 (per-row `f_norm_key` is only a hypothesis), EI summary MV (jobs 52/53/69), job 78 per-user `app_get_permissions_core` each minute, C2 serving (job 79). Re-space heavy cron clusters (≥10 min steps; heaviest out of 02:00–02:30 UTC; keep twice-daily frequency; keep all jobs). Shared advisory-lock key only if spacing is insufficient.
- **Snapshot freshness audit:** consumers mapped for 5 snapshot tables (see audit §6); client usage and permanent schedule still to audit. Keep twice-daily for now.
- **Support:** send `SUPABASE_SUPPORT_REQUEST.md` (owner to review/send; nothing sent yet). Record findings in the audit doc.
- **WP-08 monitoring:** propose native queries/alerts.
- **Migration drift:** class A (105 remote-only) SQL export and class B body-equality check; no replay, no history rewrite.
- **Cleanup:** drop `*_pre_20261219` after observation.

## Do not repeat
Audit of restarts, 48 cron jobs, findings F-01..F-12, WP-05 reconciliation/impact, ETL retention/FK review, drift counts, upgrade pricing — all in this folder.


---
## Update 2026-12-20 02:20 UTC (supersedes the "Pending migrations" and "Verification" items above where they differ)
- Job 48 first scheduled success: 22:50 UTC 19 Dec (04:20 IST). Second (02:50 UTC / 08:20 IST): **to verify** — see `EXECUTION_LOG_2026-12-19.md`.
- `20261220021133_etl_jobs_batched_cleanup` **applied**, regression test PASS, file renamed to server version. First nightly batch 20:12 UTC 20 Dec — verify with monitoring query M6.
- PR #645: all migration files now match the server versions; ready to complete after (a) job 48 second run succeeds and (b) first ETL nightly batch is observed (or owner waives (b)).
- WP-03/04 read-only profiling and the ranked change set (P1–P4): `WP03_WP04_PROFILING_FINDINGS.md`. No optimisation applied yet; quiet-window `EXPLAIN` still to run.
- WP-08: native monitoring pack `MONITORING_QUERIES.sql` (no objects created).
- Support request ready for the owner to submit: `SUPABASE_SUPPORT_REQUEST.md`.
- Compute: Micro retained; no upgrade authorised. 72 h observation starts only after P1–P3 are done.
