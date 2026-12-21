# Supabase Support escalation — DRAFT (not submitted)
Project ref: qhmoqtxpeasamtlxaoak | Region: ap-south-1 | Postgres 17.4 | Compute: Micro | Prepared 20 Dec 2026 (UTC times unless stated). Submission is by the project owner; no automated submission has been made.

## Request
Please investigate an unexplained loss of database connectivity and simultaneous cessation of ALL platform logs, and reconcile it with earlier unexplained restarts. Please report host-level CPU, memory, I/O, OOM-kill and connection-pooler (Supavisor/PgBouncer) evidence for the windows below. We are not asserting a cause.

## Incident 20 Dec 2026
- 10:02:57 UTC: a schema migration (two function replacements, DDL only) was applied through the management API and succeeded; a read-only verification query succeeded at 10:03:03.
- Last log of any source: postgres_logs 10:03:31, edge_logs 10:03:56, postgrest_logs 10:03:10. Nothing from any source afterwards (checked 10:20 UTC), including the API gateway.
- Shortly after 10:03:03 one client-initiated SQL call (a transaction expected to run about 45-60 s and roll back) was sent through the management API; it timed out client-side at 60 s. It is NOT established that it began executing before logs stopped. Earlier at ~09:5x-10:00 one similar transaction ran ~112 s and wrote ~780 MB of temporary files before the client disconnected; that session left no residue (checked afterwards).
- Since ~10:04 every SQL connection attempt (management API) has failed with "Connection terminated due to connection timeout" (probes ~10:08-10:22). Project status in the control plane reports ACTIVE_HEALTHY; the health issues check returned nothing.
- Before this incident the server had been up since 19 Dec 12:28:54 UTC (17:58:54 IST).

## Update 21 Dec 03:00 IST (20 Dec 21:30 UTC)
- Connectivity had returned by 21:30 UTC (not probed between ~10:22 and 21:30). Postmaster start time is unchanged (19 Dec 12:28:54 UTC): the instance did NOT restart.
- Log gap is bounded: postgres_logs and edge_logs both missing from about 10:10 to 10:30 UTC, normal volume afterwards. SQL connections timed out from ~10:08. pg_cron job runs resumed normally by 10:55 UTC. Please determine what interrupted the logging agent AND the connection path for roughly 20 minutes without a restart (pooler, network, host, management API).

## Earlier restart evidence already recorded
- Unclean/unexplained restarts at approximately 07:36 and 12:36 on the incident timeline in the closure ledger, plus the 19 Dec 12:28:54 UTC (17:58:54 IST) start; host-level cause never established. See docs/db-stability-2026-12/CLOSURE_LEDGER_20261220.md ("Live evidence 20 Dec 10:17 IST").
- Separate platform item already raised: pg_net objects carry PUBLIC privileges that we cannot change; external monitoring role stays NOLOGIN.

## Workload context
Compute Micro, shared_buffers 256 MB, work_mem 3.5 MB, statement_timeout 2 min; 21 GB database. Two scheduled jobs (cron 40, 41) historically take 49-133 s and spill ~780 MB temp each run; an optimisation (migration 20261220100257) is deployed but has not yet had a scheduled run.

## Questions
1. What happened to the instance/log pipeline at ~10:04 UTC 20 Dec? Restart, OOM, host event, network or logging-agent failure?
2. Reconcile all restarts since 19 Dec, with host metrics (memory, swap, disk I/O, burst-balance/credit exhaustion for Micro).
3. Is the pooler or management API connection path implicated?
4. Can PUBLIC execute on pg_net functions be revoked or is there a supported alternative?
