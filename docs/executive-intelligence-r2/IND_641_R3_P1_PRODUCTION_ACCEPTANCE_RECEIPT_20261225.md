# Issue #641, R3 part P1 (content-aware material readiness): production acceptance receipt (2026-12-25)

> **Confidentiality note (26 December 2026):** live business figures and names tied to them have been withheld from this public copy. Technical decisions, pins, migration identifiers and outstanding work are unchanged. The originals are held privately by the owner.

Authorised by the owner for P1 only, on Supabase project `qhmoqtxpeasamtlxaoak`, against the reviewed head `ec6cbcaa3c584c036ae05f9dfbc1a46609808fe6` (hosted CI green on all eight workflows). **P2 (`20261225110000`) and P3 (`20261225120000`) were NOT deployed.** Nothing was merged or published; no `db push`, no ledger repair, no Tally agent, no Electron. Issue #641 stays open. No owner PWA acceptance is requested.

**Result: P1 ACCEPTED. No rollback threshold was reached.** All times are UTC unless stated (IST = UTC + 5:30).

## 1. Pins and pre-deployment state (07:21 to 07:22)

| Item | Result |
|---|---|
| Migration `20261225100000_material_readiness_content_aware_641.sql` LF SHA-256 | `810cf7f3cb7d511d3c2b540905def95b0b616304bc7bd0acfbdde9f88c95c5bd` (matched) |
| Rollback `r3-readiness-641-rollback.sql` LF SHA-256 | `651ab60e75e9061476963b1f9e693a989dc828d75e67934139045f73ab763d57` (matched) |
| Verifier `r3-deploy-verify.sql` LF SHA-256 | `323f1b73a3daaa7380344b649691901982b1999ae5592898d6fffe729b662670` |
| Production pre-images (five readiness functions, `section_v1`) | all six md5 pins unchanged: `6dff5743…`, `585c5e9d…`, `5447bda6…`, `9e612ea1…`, `d99ce8ba…`, `4deba973…` |
| Ledger before | 962 rows, latest `20261224150000`, no R3 version recorded, nothing newer |
| Health before | PostgreSQL 17.4; 17 connections, no active statement, no waiting lock, no transaction over 5 minutes, no queued or running ETL job; cron jobs 81 and 82 active; last ticks 5 to 8 ms (2.2 s on the 5-minute check) |
| Pre-deployment verification `pre1` | `R3_VERIFY_ALL_OK` (7 checks, run read-only in a rolled-back transaction; the psql-only meta commands of the script were replaced by equivalent plain SQL and the check list is identical) |
| Rollback path | pre-images captured by the migration itself in `app_private.r3_rollback_defs` (5 rows, closed to PUBLIC, anon and authenticated) in the same transaction as the change; `r3-readiness-641-rollback.sql` restores them and was proved on PostgreSQL 16 and 17 (`R3_P1_ROLLBACK_PASS`). Not needed. |

## 2. Application (about 07:23)

One transaction: lock timeout 15 s, statement timeout 5 min, the migration text, the ledger row `('20261225100000','material_readiness_content_aware_641')`, a ledger assertion, then COMMIT. The migration's own guard (exact pre-image md5 of five functions) and its post-condition block both passed inside the transaction. Applied in a single call; no retry.

- **Ledger after:** 963 rows; `20261224150000` then `20261225100000`; nothing else added; no unrelated version touched, repaired or reordered.
- **Fidelity:** the stored body (`prosrc`) md5 of all **nine** objects the migration creates or replaces equals the md5 of the same body extracted from the repository file (`dependency_set_v2` 746756b8, `table_digest_v2` fba2283b, `fingerprint_v2` 5a150c96, `fingerprint` 59d951fb, `fingerprint_diff` dce54cee, `refresh_material_readiness_current` 86631156, `tick` fd458d10, `status_v1` bbe0001d, `ei_material_readiness_request_refresh_v1` 75864f2d).
- **Rollback pre-images:** `app_private.r3_rollback_defs` holds the five pinned originals; stored `def_md5` equals the production pins.
- **Permissions:** `ei_material_readiness_request_refresh_v1` ACL unchanged (`postgres=X`, `authenticated=X`); the new tables carry only `postgres` privileges, no RLS exposure, no grant to PUBLIC, anon or authenticated (`has_table_privilege` = false for all three on both tables).

## 3. Post-deployment verification

- `post1`: **`R3_VERIFY_ALL_OK`** (11 checks: phase, PostgreSQL 16/17, no stray ledger version, exactly one R3 version, the unchanged `section_v1` pin, the readiness pins, closed rollback and event tables, status carries progress and next-eligible keys, throttle settings 600/300, cron jobs 81 and 82 unchanged and active, fingerprint version 2 or baseline pending).
- Status through the public RPC `ei_material_readiness_status_v1()`: 19 ms. **All 25 keys of the previous response are present** (compared against the stored pre-image), so existing clients are unaffected; 6 keys are added.
- Manual request safeguards (rolled-back transactions): owner (permitted) `ALREADY_CURRENT`; an authenticated account without edit permission `insufficient_privilege`; unauthenticated `42501`.

## 4. Baseline, subsequent checks and refresh behaviour

| Time | Check | Duration | Outcome |
|---|---|---|---|
| 07:25 | first %5 tick after deployment | 22.3 s | one `FINGERPRINT_V2_BASELINE` refresh, run 108, [withheld] rows reconciled, SUCCESS |
| 07:30 | content check | 1,598 ms | NO_CHANGE |
| 07:35 | content check | 1,643 ms | NO_CHANGE |
| 07:40 | content check | 1,621 ms | NO_CHANGE |
| 07:45 | content check | 1,641 ms | NO_CHANGE |
| 07:50 | content check | 1,580 ms | NO_CHANGE |
| 07:55 | content check | 1,694 ms | NO_CHANGE |

- Fingerprint 742 bytes; stored dependency set 6,110 bytes (56 tables, 26 views, 21 functions as designed).
- Control row: `consecutive_failures` 0, `last_error` null, `source_changed_at` null, `refresh_phase` IDLE, `next_eligible_attempt_at` null (no pending change), `min_refresh_interval_s` 600, `manual_min_interval_s` 300, freshness `CURRENT`.
- **Unchanged source did not trigger a refresh:** six consecutive checks over 30 minutes, zero refreshes after the baseline, zero rows in the event history other than the baseline. **No genuine source change occurred inside the observation window** (the day's ETL waves had finished), so NO_CHANGE was observed and nothing was forced. Genuine-change detection (11 change classes, new and vanished dependencies, unreadable stored set) is proved by the acceptance suite on PostgreSQL 16 and 17, not by this window; it remains a monitoring item (section 7).
- Cron: 36 ticks of job 82 from 07:21 to 07:56, **0 failed**, maximum 22.3 s (the baseline), 0 failed runs of any cron job.

## 5. Reporting, manufacturing statements, PEC compatibility (owner probe, rolled-back transactions)

| Document | Server time | Size | Note |
|---|---|---|---|
| daily (2026-12-24) | 12.5 s | 10.40 MB | before P1: 13.7 to 13.9 s |
| weekly (ending 2026-12-20) | 13.5 s | 10.92 MB | |
| monthly (2026-11-30) | 16.3 s | 11.94 MB | before P1: 17.6 to 18.2 s |
| manufacturing statement (`wip`, three stages, 2026-11-30) | 1.6 s | 0.23 MB | |

The representation is the original one (no DEFAULTS_V1 marker anywhere): P3 is not deployed. The daily, weekly and monthly documents are 4% to 8% quicker than the pre-deployment measurements, within the normal variation of a changing production database; no deterioration. PEC: the planner `proc_pec_s5_unified_plan` definition md5 `16eee270…` and ACL (`postgres`, `authenticated`, `service_role` execute) are unchanged; `v_mrp_procurement_plan` [withheld] rows in 1.1 s; `v_independent_stage_material_evidence` [withheld] rows in 9.2 s; the assessment table holds the same [withheld] rows.

## 6. Workload, frequency and retention (actual production)

- **Fingerprint frequency:** the content check runs on the five-minute boundary of the every-minute tick (job 82, `minute % 5 = 0`): 288 checks a day. Observed starts 07:25, 07:30 … 07:55 exactly.
- **Check cost:** 1.58 to 1.69 s (mean 1.63 s) against 2.1 to 2.25 s for the previous fingerprint (the 07:20 tick before deployment took 2,248 ms): about 28% less, about 470 s a day instead of 650 s. Pre-deployment measurement had predicted 1.4 s of session time; the cron time adds the call overhead. The 1,152 other ticks stay at 5 to 8 ms.
- **Refresh throttle:** 600 s (manual 300 s), set and constrained; no refresh was started by anything but the baseline.
- **Event retention:** 1 row (49,152 bytes allocated), pruned past 90 days by the tick; bound about 1.2 MB.
- **Database health after:** 7 to 8 connections, 0 to 1 active, 0 waiting locks, 0 transactions over 5 minutes, cache hit 99.64%, database size 21,945 MB, dead tuples on the control row 12 (single row table), `app_private.r3_rollback_defs` 48 KB.

## 7. Remaining monitoring requirements

1. **Next ETL window (tomorrow morning, about 05:50 to 09:20 IST):** confirm that identical rewrites cause no refresh, and that each real change produces one `SOURCE_CHANGED_DETECTED` row naming its inputs followed by at most one refresh per 10 minutes. This is the first production proof of genuine-change versus false-invalidation behaviour. Query: `app_private.material_readiness_event` and the status keys `source_changed_detail`, `next_eligible_attempt_at`.
2. **Thresholds to keep until P2 and P3 are accepted:** a refresh failing 3 times in a row; a refresh with no source change; any status RPC error; a content check above 4 s; a refresh above 60 s; any grant on the event or rollback tables.
3. **Growth:** the issues snapshot digest grows by about 0.3 s a year; review a declared slice at about [withheld] rows (47,443 now).
4. **Rollback definitions:** `app_private.r3_rollback_defs` (P1 part only now) is retained for P2 and P3 rollback integrity and is retired by `r3-rollback-defs-cleanup.sql` only after the owner's final acceptance and 30 days.
5. **Not measured here:** compressed transfer size and browser render time (P3 matters); to be measured at P3.

## 8. State after this step

Production has P1 only. `section_v1` is the original (`4deba973…`), the quantities section and compaction are absent, and existing clients behave exactly as before, with more complete readiness information and a throttle of 10 minutes. Next steps remain separate authorisations: P2, then P3, then integrated owner acceptance, then client publication.
