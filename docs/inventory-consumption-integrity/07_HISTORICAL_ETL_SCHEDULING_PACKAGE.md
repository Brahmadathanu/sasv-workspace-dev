# 07 — Historical ETL scheduling package (Package C4)

## Company accessibility (as of writing, 2026-12-05 21:55 IST)
**Not verified yet.** `SASV 2025-2026` was inaccessible at 20:27 IST (job `4034cdec…`, LINEERROR ×15). The administrator's window starts 22:30 IST. Two single-day probes were queued to run after the window (`not_before` 17:05 UTC = 22:35 IST), using the existing, proven `FETCH_VREG_LOCAL` handler (the new probe handler is not installed):

| Company | Probe date | Job |
|---|---|---|
| SASV 2024-2025 | 2025-03-30 | `324ef01c-d0e1-4aa9-9d08-6dc18b587ac6` |
| SASV 2025-2026 | 2026-03-29 | `6ae25782-534e-4235-9cff-0a98dc71af71` |

Read the result (done ⇒ accessible; error ⇒ `error_text` holds the generic message; the sanitised Tally LINEERROR text only appears after the validator patch is installed):
```sql
select params->>'company' company, status, attempts, error_text, finished_at
from etl_jobs where idempotency_key like 'probe_pkgC4:%' order by 1;
```
Probes write only a flat XML file on the Tally PC (`D:\tally-agent\work\vreg-in\voucher_register_2025-03-30.xml` / `…2026-03-29.xml`) — safe to delete later. A failing probe retries 5× at 10-minute backoff and ends `error` (harmless).

## Job types and parameters
| Job type | Params | Notes |
|---|---|---|
| `PROBE_TALLY_COMPANY` | `company`, optional `probe_date` | no DB writes; result patched into job params (`available`) |
| `UPSERT_INV_MOVEMENTS` | `company` (required), `vreg_date`, `run_key`, optional `throttle_seconds` | one company-day; own fetch + parse + RPC |

Same mechanism for every FY; only `company` and date range differ.

## Scheduling function (prepared)
`enqueue_inv_movement_range(p_company, p_from, p_to, p_run_key, p_priority=9, p_stagger_seconds=90, p_max_queue=500, p_dry_run=true, p_skip_probe=false)`
* FY bounds: `SASV 2024-2025` ⇒ 2024-04-01..2025-03-31; `SASV 2025-2026` ⇒ 2025-04-01..2026-03-31 (anything else refused).
* Requires a successful `PROBE_TALLY_COMPANY` for that company within 6 h; refuses queue > 500 pending inventory jobs; refuses ranges reaching today.
* Idempotency key `inv_mov:<company_key>:<date>|run=<run_key>`; skips COMPLETE days and existing keys ⇒ re-runnable after any failure.
* Priority 9 (daily ETL is 1–5, `fetch_job` orders by priority) and 90 s stagger ⇒ ≈ 40 jobs/hour, i.e. a full FY (365 days) ≈ 9 h of Tally time, never starving daily jobs. Suggested batches: 31 days/run_key.
* Retry: transient errors follow the agent's 5×10-min policy; `CompanyUnavailable` and parse errors are non-retryable; every failure is a FAILED/UNAVAILABLE batch row ⇒ visible in `v_inv_movement_etl_health`.

## Fetch-to-parse dependency
None across jobs: each `UPSERT_INV_MOVEMENTS` fetches and parses its own day (no separate FETCH job, no storage artefact), so there is no unmet-prerequisite state to defer.

## Completion verification and reconciliation queries
```sql
select * from v_inv_movement_etl_health;                                   -- coverage/failures/pending
select * from inv_movement_missing_days('SASV 2025-2026');                 -- must be empty when done
select * from v_inv_movement_unclassified order by voucher_date;           -- review list
select * from v_inv_movement_normalisation_issues order by 1,2;            -- UOM/item-mapping gaps
select * from v_inv_movement_reconciliation where abs(residual) > 0.0005 and window_fully_covered;
select * from v_inv_rm_pm_issue_parity where abs(diff) > 0.0005;           -- vs legacy RM/PM snapshot
```
## Restart / recovery
Any interruption: re-run the same `enqueue_inv_movement_range` call (same run key) — completed days and already-enqueued keys are skipped. To stop: the status enum has no `cancelled` (queued/in_progress/done/error), so stopping means deleting the *queued* rows of that run: `delete from etl_jobs where job_type='UPSERT_INV_MOVEMENTS' and status='queued' and params->>'run_key'='<run>'` (own backfill rows only; gate 5 wording covers deletes, so this is included in the approval request).

**Not scheduled.** No backfill rows exist; scheduling awaits approval (doc 10).
