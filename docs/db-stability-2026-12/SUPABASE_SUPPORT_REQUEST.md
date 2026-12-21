# Draft support request — unclean restarts on 2026-12-19

**Project ref:** qhmoqtxpeasamtlxaoak  **Region:** ap-south-1  **Compute:** Micro  **Postgres:** 17.4

We saw two unclean restarts of the database on 2026-12-19:

1. **02:06:16 UTC (07:36 IST)** — preceded by cron job timeouts/"job startup timeout" at 02:00–02:05 UTC.
2. **07:06:03 UTC (12:36 IST)** — last known up 06:46:50 UTC; no heavy scheduled job was running.

Postgres logs show crash recovery but no OOM line in either window. Earlier "server restarted" markers also exist in cron history from March–May 2026. Host monitoring shows ~954 MB RAM, commit limit ~1.9 GB, peak commit ~2.31 GB, swap in use.

**Please provide host-level evidence we cannot see from inside the database:**
1. Any kernel/container OOM-kill events for these two times (and the earlier ones if retained).
2. Any infrastructure interruption, host migration, or maintenance on the instance.
3. Memory allocation failures / commit-limit events.
4. Which process was terminated and with which signal.
5. For a planned change Micro → Small: the expected downtime, whether it is an in-place restart or a host replacement, and anything that would help us pick a low-impact window.

We are not asserting a root cause; we want the evidence before deciding. Additional detail (cron timeline, memory graphs) is in our audit doc and can be sent on request.

---
## Additional question — pg_net (`net` schema) privileges
On this project (pg_net 0.14.0) the `net` schema and its tables carry PUBLIC grants: `net.http_request_queue` and `net._http_response` have `ALL` to PUBLIC, the queue sequence has `rwU` to PUBLIC, and schema `net` has `USAGE` to PUBLIC (plus explicit grants to postgres, anon, authenticated, service_role, supabase_functions_admin). The tables are owned by `supabase_admin`; `postgres` cannot alter these privileges. Metadata only was inspected; no payloads were read.
1. Are PUBLIC grants on these objects intended for 0.14.0 (the `net.http_*` functions are SECURITY INVOKER here, so callers need INSERT on the queue)?
2. Is there a supported way to restrict them to the platform roles (e.g. replace PUBLIC grants with explicit grants to postgres, service_role, supabase_functions_admin, anon, authenticated) without breaking Database Webhooks or pg_cron + pg_net? Can Supabase apply it, or confirm the project may?
3. Please confirm that request/response rows (including headers) are visible to any role with database access, and whether `pg_net.ttl` can be shortened for us.
