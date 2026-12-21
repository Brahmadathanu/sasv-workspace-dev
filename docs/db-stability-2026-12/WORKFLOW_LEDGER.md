# Workflow ledger — DB stability programme (updated 2026-12-21 ~02:10 UTC)

Governing rules: Micro compute retained (no upgrade authorised); no client implementation; no further production profiling before the owner's 09:00 IST acceptance assessment; no owner-gated merges without approval.

## Merged
| PR | Content | Production |
|---|---|---|
| #645 | WP-05 job 48 fix, MAINTAIN revoke, ETL batched cleanup, programme docs | applied; job 48 scheduled runs 22:50 + 02:50 UTC succeeded; ETL nightly batches 5/5 OK |

## Open — owner decisions
| PR | Content | State |
|---|---|---|
| #654 | pg_net + lab audit; lab ACL correction | **Applied to production by the owner** as `20261220042735`; repo file/rollback/tests aligned by the owner's commits; live ACL = postgres, authenticated, service_role; anon, monitor_ro denied; status success, mergeable clean. **Ready for owner acceptance. Not merged.** |
| #651 | WP-08 `monitor_ro` + `monitor` schema + inert workflow | applied (3 migrations); `monitor_ro` **NOLOGIN**; workflow inert. Stays so. |
| #652 | Job 72 conditional retry (cron job 84) | applied; first real retry 02:15 UTC 2026-12-21 (check scheduled 02:20 UTC) |

## Decisions recorded (owner, 2026-12-21)
- `monitor_ro` stays NOLOGIN; **pg_net PUBLIC-privilege risk is NOT accepted**; waiting on Supabase Support (question included in the Support request).
- All e-Aushadhi `anon` privilege changes **deferred**.
- Further production profiling deferred to the 09:00 IST acceptance assessment (the 2026-12-22 00:35 UTC profiling task was cancelled).
- PM optimisation proposal **preserved for the next consolidated Server Package** (below). Source-view rewrite NOT implemented.

## Preserved proposal — Server Package item: PM blockers source-view optimisation
Evidence: `evidence/PM_BLOCKERS_VIEW_PROFILE_2026-12-21.md` (filtered excerpt; full plan to be re-captured in the acceptance window). Approach: compute shared sub-results once (`MATERIALIZED` CTE or staged temp tables in `refresh_blocker_snapshots_current_month`), keep view output unchanged; prove equivalence by bidirectional `EXCEPT` on all 28 columns; acceptance metric ≥10× fewer buffer touches and ~0 temp writes; no work_mem/timeout increase; own migration + rollback + test. Not started.

## Remaining queue (unchanged, not started)
RM blockers view, job 41, job 79 profiling (after acceptance window); P1 cron re-spacing (design); Support request submission by owner; 72-hour observation (starts after substantive changes); drift class A export; `*_pre_20261219` drop after observation; compute decision remains evidence-driven (Micro retained).

## Next events
- 02:15 UTC job 72 retry → verified at 02:20 UTC (expected no-op; job 72 succeeded 00:15 UTC).
- 09:00 IST (03:30 UTC) owner acceptance assessment → awaiting its findings.
