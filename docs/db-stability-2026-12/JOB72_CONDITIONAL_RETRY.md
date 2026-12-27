# Job 72 conditional retry (applied 2026-12-20, cron job 84)

Cause (see `JOB72_INVENTORY_PROBE_FINDING.md` on PR #645): the ETL agent sometimes answers the 23:15 UTC probe late, so job 72's probe guard (kept unchanged) fails at 00:15 UTC.

**Change:** cron `inv_movement_daily_refresh_retry_0745_IST` at 02:15 UTC. It returns immediately if job 72 succeeded in the last 4 h; otherwise it executes job 72's stored command (no copied logic).

**Verified:** run key is `redo-daily-<IST date>`; 00:15 UTC and 02:15 UTC share the same IST date, so keys are identical and duplicates are impossible (existence check + unique index). Rolled-back production test: pass 1 enqueued 8, pass 2 enqueued 0 and skipped 8 (`supabase/tests/db_stability/job72_retry_idempotency.sql`). Probe freshness (6 h) is enforced inside the command and again inside `enqueue_inv_movement_range`, so live Tally connectivity is never bypassed; if still stale the retry fails visibly with the same error (the monitor flags it).
Downstream: only `etl_jobs` FETCH_XML rows are created, staggered (`not_before`), throttled at 500 pending; the ETL agent processes them as it does for the 00:15 run.
**Not yet observed:** first real retry 21 Dec 02:15 UTC (a no-op if job 72 succeeded at 00:15). Rollback: `supabase/rollback-evidence/db-stability-20261220/rollback_job72_retry.sql`.
