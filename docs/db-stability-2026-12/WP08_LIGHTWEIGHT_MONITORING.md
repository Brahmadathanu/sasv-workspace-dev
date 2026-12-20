# WP-08 — lightweight operational monitoring arrangement (proposal; nothing created in the database)

Principles: Supabase-native first, external read-only second, **no additional heavy cron jobs**. All thresholds are starting values to tune after the 72 h observation.

## 1. Supabase-native (dashboard; zero DB load)
- **Reports → Database:** memory, swap, CPU, disk IO budget, connections. Check daily during observation.
- **Alerts / notifications** on the project: configure for high memory, high CPU and disk IO budget exhaustion where the plan offers them (verify in dashboard → Settings → Notifications).
- **Logs Explorer** saved queries: `postgres_logs` for `server process was terminated`, `database system was not properly shut down`, `out of memory`, `FATAL`; cron errors via `postgres_logs` filter `cron`.
- **Advisors** (performance/security) reviewed weekly.

## 2. External read-only (no schema change)
A scheduled GitHub Actions workflow (or any external runner) executes `MONITORING_QUERIES.sql` M1–M3, M5, M6 over a **read-only** database role every 30 minutes and fails/notifies when: uptime reset since last check (M1), any job failed or showed `startup timeout` (M2), more than 4 overlapping cron runs (M3), job 48 has no success within 14 h (M5), ETL cleanup outcome stays `DEFERRED_BUSY` for >3 consecutive ticks (M6). Prerequisite (owner decision, small): create a dedicated `monitor_ro` role with `pg_monitor` + SELECT on `cron.job_run_details`, `app_private.etl_jobs_cleanup_log` only, and store its connection string as a repository secret. Not created yet; it is a new credential and the owner should approve it.

## 3. In-database (minimal, optional)
Only the ETL cleanup log already exists. No monitoring tables or per-minute cron jobs are proposed. `pg_stat_statements` snapshots are taken by hand (M4) at the start and end of the observation window.

## Observation checklist (72 h, starts after the optimisation changes)
Daily: uptime unchanged (M1); no cron failures except documented expected ones (M2); temp spill for jobs 40/41/79 down vs baseline (M4); job 48 success twice daily (M5); dashboard memory/swap trend.
