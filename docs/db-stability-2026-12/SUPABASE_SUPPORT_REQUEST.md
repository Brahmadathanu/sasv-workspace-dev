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
