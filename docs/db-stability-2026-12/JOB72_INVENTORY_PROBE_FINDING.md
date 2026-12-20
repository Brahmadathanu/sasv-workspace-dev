# Job 72 — inventory probe dependency (read-only investigation, 2026-12-20)

**Conclusion: not a database defect and no business decision is required to explain the failures; one optional resilience change is proposed.**

## Mechanism (from `cron.job` commands and `public.inv_company_probe_ok`)
- Job 71 `inv_movement_daily_probe_0445_IST` (23:15 UTC) enqueues an `inv_company_probe` ETL job per active company.
- The **ETL agent on the Tally-connected machine** executes it and writes `inv_movement_receipt(action='probe', outcome='SUCCESS')`.
- Job 72 `inv_movement_daily_refresh_0545_IST` (00:15 UTC) raises `No recent successful inventory probe for <company>` unless a SUCCESS probe receipt exists in the previous **6 hours** (`inv_company_probe_ok`). Otherwise it enqueues the last 8 days of movement refresh.

## Evidence
| Date (UTC) | Job 71 | Probe receipt | Job 72 (00:15 next day) |
|---|---|---|---|
| 12-16 23:15 | ok | 23:15:47 SUCCESS | 12-17 succeeded |
| 12-17 23:15 | ok | **none until 12-18 00:25:16** (10 min after job 72) | 12-18 **failed** |
| 12-18 23:15 | ok | 23:15:37 SUCCESS | 12-19 succeeded |
| 12-19 23:15 | ok | **none until 12-20 01:54:16** | 12-20 **failed** |

Jobs 71/72 themselves behave correctly; the probe receipt is late on the failing days, i.e. the ETL agent (Tally host) was not answering at 04:45 IST. Earlier evidence agrees: on 2026-12-10 probes returned `UNAVAILABLE` for hours (Tally unreachable), then recovered.

## Impact
The guard prevents queuing Tally extraction jobs when Tally is unreachable (correct). The skipped day is self-healing: the next successful run re-enqueues an 8-day window, so there is no permanent data loss, only a day of delayed movement refresh.

## Optional resilience change (separate package, not applied, needs idempotency check first)
Add a second attempt of job 72's body at ~02:15 UTC (07:45 IST) so a late agent still gets the refresh on the same day. Prerequisite: confirm `enqueue_inv_movement_range(..., run_key, ...)` is idempotent for a repeated key and that the existing "queued/in_progress" skip applies. Load is negligible (a few enqueue rows). If the owner prefers, an operational fix is simply ensuring the ETL agent machine is running by 04:45 IST.
