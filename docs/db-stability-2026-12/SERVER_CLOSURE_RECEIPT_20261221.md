# Consolidated server closure receipt — 21 Dec 2026 (IST ≈ 10:30–11:30)

**Verified gates: 5/12 (41.7%).** Full server acceptance and 72-hour operational closure are **NOT claimed**. Retained: Micro compute. No production change was made in this run (read-only queries only; statement_timeout 8 s, lock_timeout 1 s). No merge, no client package.

## WP1 — Repository alignment
| PR | State | Applied production migration(s) | Repo status |
|---|---|---|---|
| #645 | MERGED | 20261219092854, 20261219092911, 20261220021133 | files on main; names match applied versions |
| #651 | OPEN | 20261220022120, 20261220022245, 20261220023308 | in PR; versions present in prod |
| #652 | OPEN | 20261220022653 | in PR; present in prod |
| #654 | OPEN | 20261220042735 (applied by owner) | in PR; present in prod |
| S1 (this PR) | new | 20261220100257 `db_stability_wp03_blockers_staged_refresh` | registered here byte-for-byte (git blob `5aaf60afa7b5b098218be91c2ffeeb477de20ec5` verified); live function hashes job40 `4419500d…`, job41 `7760afad…` unchanged; `schema_migrations` row present |
CI on #651/#652/#654/#656: only Netlify checks (Redirect rules success, Header rules success, Pages changed neutral, deploy-preview success); all mergeable-clean. No existing workflow executes `supabase/tests/db_stability/**`. Existing applied migrations untouched. Merges awaiting owner.

## WP2 — S1 server regression (isolated PostgreSQL)
Environment: PostgreSQL 16.15 (Ubuntu), fresh cluster, local socket. **PostgreSQL 17 was NOT run**: no PG17 binaries are installable here (apt.postgresql.org blocked; an alternative third-party binary source was refused by the permission gate). Recorded as a limitation.
Commands (from repo root, `PGHOST=/tmp PGPORT=55432 PGUSER=postgres`):
```
supabase/tests/db_stability/run_wp03_local.sh supabase/migrations/20261220100257_db_stability_wp03_blockers_staged_refresh.sql
supabase/tests/db_stability/run_wp03_concurrency.sh
```
Results: regression **108 PASS / 0 FAIL, "ALL SERVER ASSERTIONS PASSED"** (identical to the S1 session's committed run — the earlier "109" figure in handoff text was the PASS lines plus the closing line); concurrency **15 PASS / 0 FAIL**, zero deadlocks. Output: `supabase/rollback-evidence/db-stability-20261220/wp03_pg16_regression_rerun_20261221.txt`, `…_concurrency_rerun_20261221.txt`. The rollback script was exercised as the preimage installer in the same harness; it has not been run against production.
Scheduled production evidence (unchanged by me): job 40 34.889 s / 33.589 s; job 41 26.019 s / 26.405 s (pre-S1 avg 73.9 s / 41.7 s); live 21 Dec 02:00/02:05 UTC runs `succeeded`; postmaster start still 2026-12-19 12:28:54 UTC (no restart).

### R01–R20 matrix — CORRECTED 21 Dec (numbering caveat)
Only R01–R11 are numbered in a retrievable source (`wp03_regression.sql`). For R12–R20 the only retrievable labels are the S1 handoff note: **R12 replacement timing, R14 (unspecified), R15–R18 acceptance queries, R19 repo/CI alignment, R20 CI**; R13 is unspecified there. The first version of this table assigned R13 = C2 guards and R14 = PG17; **that assignment was not from the original Server Package and is withdrawn**. The rows below keep results but are labelled by item; R13/R14 and the exact R15–R18 split must be confirmed against the original Server Package text, which I could not recover. PG17 repetition remains mandatory for full server acceptance and is listed as an unnumbered item.
| ID | Item | Result |
|---|---|---|
| R01 | columns/types/ACL/owner/signature/defaults parity | PASS (PG16) |
| R02–R06 | symmetric `EXCEPT ALL` for the 5 snapshot outputs vs original, null/zero/duplicate/tie/empty, month rollover | PASS (PG16 fixture); production-scale parity not re-run (ChatGPT's earlier live samples: 0 differences) |
| R07 | grain / multiplicity | PASS |
| R08 | lifecycle, stale-row removal, other-month isolation, `refreshed_at` semantics | PASS |
| R09 | repeated + concurrent calls (C1–C6) | PASS |
| R10 | failure atomicity | PASS |
| R11 | temp-schema spoofing / security | PASS |
| R12 | measured isolated runtime/temp-IO improvement | **NOT MEASURED** (fixture counts only; production scheduled durations above) |
| R13 | (definition not recoverable) — item "C2 (job 79) fingerprint/generation atomicity" from the mandatory-regression list | **NOT RUN** (no C2 change exists; design only) |
| R14 | (definition not recoverable) | not assessed |
| (unnumbered, mandatory) | PostgreSQL 17 repetition of the S1 regression | **NOT RUN** — official PostgreSQL binaries only; third-party packages not to be used; blocked by environment permissions |
| R15–R18 (S4 acceptance queries; split unconfirmed) | existing job 48/probe/lab/monitor guards | PASS live, read-only 21 Dec: job 48 succeeded 02:50 UTC 1.27 s; job 72/84 succeeded; lab ACL `{postgres,authenticated,service_role}`, anon false; `monitor_ro` NOLOGIN |
| (within R15–R18) | ETL protected-record integrity | PASS (see WP3) |
| (within R15–R18) | cron dependency/frequency/freshness | schedules unchanged; all of 36–44, 48, 74, 79, 83, 84 last-run `succeeded`; coordination change not deployed → design only |
| (within R15–R18) | rollback evidence | S1 rollback runs on PG16 fixture; production rollback not executed |
| R19 | repo ↔ production alignment | PASS (WP1 table) |
| R20 | existing relevant server CI | none covers this path (Netlify checks only); **OPEN** |

## WP3 — ETL cleanup protected-record integrity (bounded read-only, 21 Dec)
Ten scheduled job-83 batches: 20,000 rows deleted, max 2,000/batch, max 4,811.7 ms, all outcome `DELETED` (no DEFERRED_BUSY). Candidate set now 111,685 (grew with ageing; log last `eligible_remaining`=111,255). Within candidates: not-done 0; error_text present 0; non-ACCEPTED validation 0; created <60 d 0; current-FY `vreg_date_extracted` 0. Retained: statuses queued 26, in_progress 1, error 2, done 189,532; non-done rows older than 60 d: 0; oldest done row 2026-02-25. **Gate 04 verified.** No further cleanup forced.

## WP4/WP5/WP6
Design only: `WP4_WP5_WP6_DESIGNS_20261221.md` (exact restoration SQL, feedback-cycle preserved, PM shared-computation plan with 10× as target only, secure cleanup-raw scheduler). No production change.

## Indispensable owner approvals (single list)
1. Merge decisions: #651, #652, #654, #656 and this PR (S1 registration).
2. Allow `apt.postgresql.org` (or run a one-off PG17 workflow) so R14 can be completed; otherwise accept PG16-only evidence.
3. Cleanup-raw secure scheduler: approval to implement/deploy (Edge Function change + job 15 change).
4. Any production cron re-spacing/lock-wrapper (WP4) — only after two further observed cycles.
5. Separately approved quiet window for any further PM/RM/C2 profiling.
6. Submission of the Support request (pg_net PUBLIC grants, both restarts, the 20 Dec 10:03–10:35 UTC stall).
7. e-Aushadhi `anon` decision (deferred) and any compute decision (none authorised).
