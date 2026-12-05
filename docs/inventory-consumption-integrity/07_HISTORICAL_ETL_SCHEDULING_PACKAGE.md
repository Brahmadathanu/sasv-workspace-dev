# 07 — Historical ETL scheduling package (C4 v2) — executable through Supabase only

All calls below use the **service role** (SQL editor / MCP `execute_sql`). Jobs are ordinary `FETCH_XML` rows with `request_path` ∈ `inv_company_probe.xml | inv_movement_upsert.xml | inv_movement_census.xml`; the running agent executes them (fresh worker subprocess per job). Requires the migration (Approval A) **and** the agent file install.

## 0. Company probes (one per company; result = receipt)
```sql
select public.enqueue_inv_company_probe('SASV 2024-2025','probe-20261205');
select public.enqueue_inv_company_probe('SASV 2025-2026','probe-20261205');
select public.enqueue_inv_company_probe('SASV 2026-2027','probe-20261205');
-- wait ~2 min, then:
select company, action, outcome, failure_code, failure_reason, source_size_bytes, created_at
from inv_movement_receipt where action='probe' order by id desc limit 10;
```
Failure text is the sanitised Tally LINEERROR (e.g. company not loaded) — operator action = ask the administrator to load that company, then re-run the probe with a new run key.

## 1. Dry run, then schedule (per company, per batch)
```sql
-- FY 2026-27 pilot-then-recovery (dates must be < today)
select * from public.enqueue_inv_movement_range('SASV 2026-2027','2026-04-01', current_date-1, 'fy2627-r1');            -- dry run (default)
select * from public.enqueue_inv_movement_range('SASV 2026-2027','2026-04-01','2026-04-30','fy2627-r1', p_dry_run=>false);
-- Historical (only after probe SUCCESS and pilot acceptance; 31-day batches)
select * from public.enqueue_inv_movement_range('SASV 2025-2026','2025-04-01','2025-05-01','fy2526-b01', p_dry_run=>false);
select * from public.enqueue_inv_movement_range('SASV 2024-2025','2024-04-01','2024-05-01','fy2425-b01', p_dry_run=>false);
```
Guards (all raise, none partially schedule): company registered; range inside that company's FY; `p_to < current_date`; successful probe receipt ≤ 6 h old (override `p_skip_probe`); queue throttle (`p_max_queue`=500 pending inventory jobs); skips COMPLETE days and existing idempotency keys (`inv_mov:<company>:<date>|run=<run_key>`). Priority **9** (daily ETL is 1–5) and stagger 90 s ⇒ ≈ 40 jobs/h; the FETCH_XML single-in-progress rule serialises with daily fetches. Re-extraction of already COMPLETE days: use a run key beginning `redo` (e.g. `redo-late-20261206`).

## 2. Progress, failures, diagnostics
```sql
select * from v_inv_movement_etl_health;                       -- per company: complete/expected days, failed/unavailable, last success vs last attempt, pending jobs
select * from v_inv_movement_queue;                            -- inventory jobs by template/status
select * from v_inv_movement_job_diagnostics order by created_at desc limit 50;   -- job status + receipt (failure_reason, counts, parser version)
select * from inv_movement_missing_days('SASV 2025-2026');     -- days without a COMPLETE extraction (must be empty when done)
```
## 3. Retry and resumption
Transient failures retry automatically (agent: 5 attempts, 10-min backoff; each attempt writes a receipt). After a stop/crash simply **re-run the same enqueue call with the same run key** — completed days and enqueued keys are skipped. To stop a run: `delete from etl_jobs where job_type='FETCH_XML' and status='queued' and params->'tokens'->>'run_key'='<run>';` (the status enum has no `cancelled`).

## 4. Completion verification, coverage, quality
```sql
select * from v_inv_movement_month_coverage where expected_company is not null order by month_start;   -- extraction_complete per month
select * from v_inv_movement_unclassified order by voucher_date;                                          -- review list (never counted as consumption)
select * from v_inv_movement_unmapped_summary order by lines desc limit 100;                              -- item mapping backlog (+ evidence-only FG classes)
select * from v_inv_movement_normalisation_issues order by 1,2;                                           -- UOM / mapping gaps
select * from v_inv_movement_reconciliation where tally_item_name='Fire Wood' and as_of_date between '2026-03-30' and '2026-04-03';
select * from v_inv_rm_pm_issue_parity where abs(diff) > 0.0005;                                          -- vs legacy RM/PM snapshot
```
Reconciliation residuals on days with `window_fully_covered=false`, `crosses_fy_boundary`, `non_native_uom_lines>0` or `item_in_multiple_snapshot_sources` are informational, not defects.

## 5. Volume / time / storage (to be re-estimated from pilot evidence)
Daily Voucher Register payloads on the sampled days: 0.2–50 MB, ≈ 30–120 s each ⇒ one FY ≈ 365 jobs ≈ 4–9 h elapsed at priority 9. Line volume per day before scope filtering: 300–2,200; stored line-level volume is a fraction (finished-goods unmapped classes are only kept as evidence rows). **Pilot actuals will replace these estimates in `REMOTE_OPERABLE_HANDOVER.md`.**
