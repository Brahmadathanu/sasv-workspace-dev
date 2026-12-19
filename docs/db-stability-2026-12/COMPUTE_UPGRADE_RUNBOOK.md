# Compute upgrade runbook — Micro → Small only (Medium not approved)

**Status: DEFERRED by owner pending evidence (optimisation + Supabase Support findings). Not to be started without explicit new approval.**

## Cost (from Supabase published pricing; verify on the dashboard confirmation screen)
- Micro $0.01344/h, Small $0.0206/h. Billed hourly in arrears; no upfront charge.
- Pro plan includes a $10/month compute credit, so net incremental ≈ **$5/month** (≈ $5.04–5.23 depending on month length).
- Small: 2 GB RAM, 90 direct connections, 50 GB recommended max DB (DB is 21 GB).

## Downtime
Supabase documents that a compute change causes downtime but publishes no duration. The dashboard shows an estimate before confirmation; the Support request asks for an explicit figure. Plan for a few minutes of unavailability, and do not state a duration to users until Support/dashboard confirms.

## Window selection (owner decision)
Avoid the heavy cron clusters (02:00–02:55 and 22:00–22:55 UTC = 07:30–08:25 IST and 03:30–04:25 IST) and ETL ingestion hours. Candidate: a Sunday low-activity slot. **Owner to confirm date/time.**

## Procedure
1. Pre-checks (T-60 min): no running cron job (`select * from cron.job_run_details where status='running'`), no open ETL jobs `in_progress`, latest daily backup/restore point present on dashboard (Database → Backups).
2. Notify users of the window.
3. Dashboard → Settings → Compute and Disk → select **Small** → review estimate → confirm.
4. Wait for project healthy. Do not issue writes meanwhile.
5. Post-checks: `select version(), pg_postmaster_start_time()`; `show shared_buffers; show max_connections;`; cron jobs resume (`cron.job_run_details` next run succeeded); app login + one read from each critical screen; ETL agent heartbeat resumes (`agent_heartbeats`).
6. Optional, only if owner approves in the same window: set `cron.use_background_workers = on` (needs restart) to eliminate libpq "job startup timeout" failures.
7. Start the 72-hour observation clock from the end of the last production change.

## Rollback
Downgrade via the same dashboard screen (another short downtime). Not expected to be needed; nothing in the schema depends on the tier.

## Reminder
The upgrade complements, and does not replace, query/refresh optimisation (WP-03/WP-04).
