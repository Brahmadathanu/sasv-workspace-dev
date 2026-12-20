# ETL jobs cleanup review (`public.etl_jobs`)

Problem: weekly cron job 7 `cleanup_old_jobs(60)` fails (enum has no `'cancelled'`), so the table grows unbounded: 209,692 `done`, 376 `queued`, 1 `in_progress`, 1 `error`; 167,302 `done` rows older than 60 days; 211 MB incl. 16 indexes.

## Review results
- Inbound FKs: none.
- Audit trail `etl_job_status_history` (266,450 rows) is **not touched**.
- Idempotency keys embed `|run=<timestamp>`; freeing a key cannot cause a replay collision. Unique indexes: `etl_jobs_idemp_key_unique`, `etl_jobs_active_idem_uniq`.
- Current-FY VREG-dated rows are used by `v_missing_vreg_dates` and `ei_sales_coverage`: **kept** (34,116 rows).
- 422 `done` rows carry `error_text`: kept. Validation status of all `done` rows is ACCEPTED/null.
- Eligible under the rule: **133,186** rows.

## Design (migration `20261220021133_etl_jobs_batched_cleanup`, pending apply)
Only `status='done'`, finished > 60 days, `error_text IS NULL`, validation ACCEPTED, and VREG date null or before current IST financial-year start. Never queued/in_progress/error. 2,000-row batches, 30 s statement timeout, 2 s lock timeout, advisory lock, deferral if another session has been active > 20 s, logged in `app_private.etl_jobs_cleanup_log`. Scheduled 01:30–03:29 IST (`12,22,32,42,52 20-21 * * *` UTC), ≤ 20,000 rows/night (~7 nights to drain). No VACUUM FULL; autovacuum reclaims. `cleanup_old_jobs` is kept (service_role only) and delegates to the batch function.

Tests: `supabase/tests/db_stability/etl_jobs_cleanup.sql` (rolled back). Rollback: `supabase/rollback-evidence/db-stability-20261219/rollback_etl_jobs_batched_cleanup.sql`.
