# Shared Material Readiness Serving Layer (MATERIAL_READINESS_SERVING_V1)

Status: **deployed to production 19 Dec 2026** (migrations `20261219015925`, `20261219020854`; cron jobs 81 and 82).

## Why
Computing the independent stage-aware material evidence on demand costs 10-23 s. With the 30 s report limit, the combined Monthly report
could not carry it. The evidence is now computed on a schedule and **served** from a single table. Reports stay on demand.

## Architecture
* **Calculation authority (unchanged):** `periodic_private.v_independent_stage_material_evidence` (md5 `f0a6a21f...`). No second calculation exists.
* **Serving table:** `app_private.material_readiness_current`, one row per active batch (372 today), latest successful assessment only.
  Atomic replacement (delete + insert + reconciliation in one sub-transaction; any failure rolls back and keeps the previous rows).
* **Control row:** `app_private.material_readiness_control` (run id, calculation timestamp, assessment date, RM/PM book dates, source fingerprint,
  upstream job outcomes, last attempt outcome/reason/error, consecutive failures, pending manual request).
* **Readers (not granted to clients):** `app_private.material_readiness_serving_v1(include_rows)` (same JSON contract the report/PWA already
  consumes, plus `evidence_current` and `freshness`), `app_private.material_readiness_status_v1()`. Reusable by Periodic Reporting, the Production
  Execution Queue, Executive Intelligence and later consumers. Queue allocation diagnostics stay in their own section.
* **Authorised RPCs:** `public.ei_material_readiness_status_v1()` (view/edit on Production Execution Queue or MRP Material Board) and
  `public.ei_material_readiness_request_refresh_v1(reason)` (edit on either; queued, rate limited to one per 60 s).
* **Report adapter:** `section_v1` (`material_shortages`) calls the serving reader instead of computing. `constraints_v1`, `render`, the
  departmental statement, job 80 and the queue evidence columns are unchanged.
* Scope: the whole active production population, independent of current-month demand or queue eligibility. Whole-BOM outstanding quantities are
  never presented as work stoppage; `physical_shortage_count`, `work_stoppage_count` and `ready_batch_count` stay null.

## Refresh dependencies (verified from `pg_depend`)
The evidence view reads live base tables (stock, issue and BOM sources) and `app_private.mv_tally_fg_transfer_snapshot_latest` (job 27, 02:35/22:35 UTC).
It does **not** read the RM/PM reservation, material-status or priority-queue snapshots (jobs 36-39, 44). Those are therefore not prerequisites; the
queue chain order (44 :20, 37 :25, 38 :30, 36 :45, with job 39 at :10) is unchanged and independent.

| Source pattern | Time (UTC) |
|---|---|
| Stock push (jobs 8, 9) | 03:07-04:37, 18:25 |
| Rollups / issue ingest (23, 24, 25) | 03:40; 19:10 |
| MV job 27 | 02:35, 22:35 |
| Queue chain (44, 37, 38, 36) | 02:20-02:45, 22:20-22:45 |
| **Job 81** scheduled refresh | **04:55 and 22:55** (after stock push/rollups and after the MV and queue chain) |
| **Job 82** tick, every minute | manual requests every minute; source-change check every 5th minute |

Refresh takes ~21-23 s under cron (`statement_timeout` 4 min). Job 82 refreshes when: a manual request is pending; no assessment exists; a failure is 15 min old
(retry); or the source fingerprint (canonical pipeline identity and stage, stock totals, assessment date) changed and the last attempt is >30 min old (throttle).
Manual refresh is queued rather than run inside the API call because the API role timeout (8 s) is shorter than a refresh.

## Freshness policy
`freshness_state`: `CURRENT`, `NOT_ESTABLISHED`, `STALE_REFRESH_FAILED`, `STALE_DATE` (assessment date differs from today IST), `STALE_AGE` (>26 h),
`STALE_SOURCE_CHANGED` (fingerprint changed, detected within 5 min). Anything but `CURRENT` sets `evidence_current=false` and the report `state` to the stale state;
the PWA then shows no readiness reading and says why (it never shows a stale assessment as current). A failed refresh preserves the previous rows.

## Verified in production (19 Dec 2026)
* Parity: 372 view rows = 372 serving rows; zero rows differing in either direction on all 24 served columns. Stages: NOT_INITIATED 194, WIP 109, FG_BULK 51, MIXED 10, BOTTLED 8.
* Authenticated reports (JWT-claims simulation, idle): Monthly 14.8 s and 15.3 s, Weekly 12.4 s and 10.8 s, Daily 7.5 s (limit 30 s). Previous Monthly without the evidence: 14.9 s idle.
  In-transaction gate measurements are not representative (36.9 s inside the DDL transaction); the retained gate is the post-deployment measurement.
* Seven statement stage combinations: six AVAILABLE; `["WIP"]` alone still refuses with the approved-reconciled-close requirement (unchanged).
* ACLs: serving functions and tables `{postgres}` only; the two public RPCs execute for `authenticated` only.
* Storage: control 32 KB; current table 188 KB after the first refresh, 311 KB after three (dead tuples before autovacuum; autovacuum threshold 200). Rollback defs 80 KB.
  After autovacuum (it ran automatically): 0 dead tuples, current table 264 KB (heap 184 KB, index 40 KB), so repeated refreshes do not grow storage without bound.

## Acceptance tests (all passed)
PostgreSQL 16 and 17 hosted CI plus local signed HTTP (PostgREST): initial refresh, exact parity, aggregate parity, five repeated refreshes (one run id, 372 rows, no growth),
duplicate-key, unsupported-claim and missing-row failures that preserve the previous assessment and read as `STALE_REFRESH_FAILED`, retry after 15 min, `STALE_AGE`, `STALE_DATE`,
stage change and stock change detection with throttling, manual request (authorised, denied, rate limited, executed by tick), permissions, and Daily/Weekly/Monthly report integration.
Separate two-session test: a concurrent refresh returns `SKIPPED_REFRESH_IN_PROGRESS`, and a reader during a refresh sees the previous complete assessment. Rollback script verified: original functions restored byte-for-byte, all serving objects removed.

## Rollback
`scripts/periodic-reporting/prepared/material-readiness-serving-rollback.sql` restores the exact captured `constraints_v1` and `section_v1`, unschedules jobs 81/82 and drops every serving object.

## Limitations
Planning evidence only: dated book stock and canonical requirements. No physical shortage, work stoppage, readiness or valuation claim is made. The nine bottled lineage exceptions and
the November costing run 158 rate gaps remain as documented. Signed HTTP is verified against PostgREST in CI; a production signed-in HTTP check needs the owner's session (iPhone checklist).
