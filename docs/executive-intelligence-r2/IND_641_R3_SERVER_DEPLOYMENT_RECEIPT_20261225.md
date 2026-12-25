# Issue #641: R3 server package, deployment-readiness receipt (2026-12-25)

**Status: READY FOR REVIEW. NOTHING IS APPLIED.** No migration has been applied, no production data was changed, no `db push`, no ledger repair, no merge of PR #682, no Tally agent install, no Electron release. Issue #641 stays open. No further owner PWA acceptance is requested until these server changes have been reviewed, deployed under separate authorisation and verified.

The three proposals in `IND_641_R3_SERVER_PROPOSALS_20261225.md` (P1 freshness and readiness, P2 requirement quantities, P3 payload) are implemented as three separate, ordered migrations with their own rollback scripts and acceptance scripts. Every production figure below came from **read-only queries or transactions that were rolled back** (the project's own SQL tool, as the owner probe account).

## 1. Migrations, rollbacks and exact pins

Apply strictly in this order. Roll back in the reverse order (the P2 rollback refuses while P3 is applied).

| Part | Migration (new, not applied) | LF SHA-256 | Rollback script | LF SHA-256 |
|---|---|---|---|---|
| P1 | `supabase/migrations/20261225100000_material_readiness_content_aware_641.sql` | `ffe1cafbf8c0ac311a85f1467851ace14bf294e00f3fb052b2bf4c81f60278ba` | `scripts/ind-canonical-641/r3-readiness-641-rollback.sql` | `651ab60e75e9061476963b1f9e693a989dc828d75e67934139045f73ab763d57` |
| P2 | `supabase/migrations/20261225110000_material_requirement_quantities_641.sql` | `e565a2e5c608f6ef61f717087b683fbdf7b729bf5a56101bf387dd92277a40ab` | `scripts/ind-canonical-641/r3-quantities-641-rollback.sql` | `434167a0e5bcbd99676f40d2f263b133c2bc819fe45adf90925eacd562b464ad` |
| P3 | `supabase/migrations/20261225120000_periodic_report_payload_compaction_641.sql` | `9ad4977a2c3b2e2be8518a101f6d17cead208b28b5e0f452216d1d1a23182b73` | `scripts/ind-canonical-641/r3-compaction-641-rollback.sql` | `06d5ef721405efc7c9f68e4afad32f9a30818b76b30ac307d90df53d6b9b67ba` |

Each migration is guarded by the exact production pre-image (pg_get_functiondef md5, measured read-only on 2026-12-25) and captures that pre-image into `app_private.r3_rollback_defs(part, signature, definition, def_md5, acl)` inside the same transaction. The rollback restores the captured definitions, verifies md5 and ACL, removes everything added, and deletes the ledger row. All three are idempotent and are registered as reviewed protected-path entries (`REVIEWED_IND_EI_INTEGRATION`, head `claude/ind-ei-integration-641`).

Production pre-image pins: `section_v1` `4deba97365d13ff50d718b973df7689f`; `material_readiness_source_fingerprint()` `6dff5743872c1dfb6dcf5aaab946f035`; `material_readiness_tick(boolean)` `585c5e9d72d21109e3ca30baa9f139a9`; `refresh_material_readiness_current(text)` `5447bda630edf92bb7c53cceee31ec65`; `material_readiness_status_v1()` `9e612ea1e20752b56b08e5fd577d951f`; `ei_material_readiness_request_refresh_v1(text)` `d99ce8bac821a5d2b46c8f525c31d775`. The seven production readiness definitions are also held verbatim in `r3-readiness-preimage.sql` and the fixture proves they reproduce byte for byte on PostgreSQL 16 and 17.

## 2. P1: freshness and readiness reliability

**What was wrong.** The old fingerprint compared row counters of 58 dependency tables. The daily ETL deletes and re-inserts snapshot tables (for example `tally_fg_transfer_snapshot`, 265 MB for 6,531 live rows), which changes the counters without changing a value, so identical content looked like a change. It also had no history, no progress, and no stated next attempt.

**What it does now.**

- *Content-aware fingerprint (version 2).* Latest-slice content digests (order-insensitive, per-row md5, metadata columns such as `id`, `inserted_at`, `source_key`, `run_id`, `source_hash` excluded) for the RM, PM and IND stock snapshots, the SKU stock snapshot (latest date not after today), issues and the FG-transfer view source; whole-table digests for every other dependency table; view-rule and function-body digests for definitions; pipeline identity digest; current stock digest. An undeclared table over 200,000 estimated rows falls back to counters, never ignored. The dependency set (56 tables, 26 views, 21 functions) is resolved **once per refresh** and stored (6.1 KB), so the minute tick no longer re-walks the catalog.
- *Only real dependencies matter.* The dependency catalog is the assessment's own; unrelated ETL jobs (running, stuck or failed) are never consulted. A failed refresh preserves the last assessment, is retried after 15 minutes, and a stuck or failed ETL job cannot prevent a refresh.
- *Authoritative progress.* The status now carries `refresh_in_progress`, `refresh_running_since` (advisory-lock probe), `refresh_phase` (RUNNING, QUEUED, WAITING_FOR_ELIGIBILITY, DUE_AT_NEXT_TICK, IDLE), `next_eligible_attempt_at`, the two intervals and `source_changed_detail` (which inputs changed). Existing keys and freshness states are unchanged.
- *Throttle.* The 10-minute throttle is kept (`min_refresh_interval_s` = 600; bounded 60 to 3600 by a CHECK constraint). Measured: a content check costs about 2.07 s and a full refresh about 23 s on production; a check every minute is acceptable, a refresh at most every 10 minutes bounds the load to about 4% of one session. Lowering it would add refreshes without adding information (the content digest already detects real changes inside the throttle window), so it is **not** lowered.
- *Manual Refresh now* keeps its permission (edit on the production queue or the MRP board), is serialised (`FOR UPDATE`), has its own 300 s interval, and answers honestly: `REFRESH_RUNNING`, `ALREADY_QUEUED`, `ALREADY_CURRENT`, `TOO_SOON` (with `request_next_eligible_at`) or `QUEUED_FOR_NEXT_MINUTE_TICK`.
- *History.* One small table `app_private.material_readiness_event` records only meaningful transitions (REFRESH with outcome, SOURCE_CHANGED_DETECTED once per detection, MANUAL_REQUEST), pruned at 90 days. Idle ticks write nothing (proved: 60 idle ticks add no row). Storage: about 20 to 60 rows a day at about 200 bytes, at most about 1.2 MB at the 90-day bound.
- *Exports.* A report whose material evidence is not current is now marked **Interim report: material evidence not current** on the infographic and on every PDF page (a client change in the same package); a report with current assessments carries no marker.

**Evidence.** `scripts/ind-canonical-641/r3-readiness-641-acceptance.sql` (self-contained, production-shaped fixture) on PostgreSQL 16 and 17: `R3_P1_READINESS_PASS` and `R3_P1_ROLLBACK_PASS`. It proves: baseline once; identical rewrites (ETL delete/reinsert, new ids and timestamps, historic dates, a future-dated SKU snapshot) give NO_CHANGE; stuck, failed and running ETL job records are irrelevant; 11 meaningful change classes (RM, PM, IND, SKU stock, a new stock date, issues, FG transfer source, pipeline stage, BOM master change and new row, function body, view definition) are each detected, attributed, throttled inside 600 s and refreshed outside it; the advisory-lock progress probe; the manual request matrix and permission; failed refresh preserves the assessment and recovers; large undeclared table fallback; rollback.

**Production dry run (migration text applied in a rolled-back transaction, owner probe).** All five pins accepted; dependency set 812 ms; the first tick performed the version-2 baseline refresh in 23,322 ms (366 rows reconciled, as an ordinary refresh does); two further ticks returned NO_CHANGE in 2,075 ms and 2,073 ms; fingerprint 742 bytes; status keys complete. Nothing persisted.

## 3. P2: canonical RM and PM requirement quantities

**Design decision (needs your review, section 9).** The quantities are served by a **new on-demand section** `material_quantities` of the existing section RPC, **not inside** `ei_periodic_report_document_v1`. Reason, measured: the two planner calls cost about 4.8 s on production and the monthly document already takes 17.6 to 21.8 s of its 30 s statement timeout; adding them would leave about 3 s of margin and timeouts may not be raised. The client reads the section once after the document (same period, same account), attaches each block to its ranked material, and holds exports until it has been read, so screen, PDF and infographic carry identical values.

**What it returns.** For every material present in the current month's queue evidence: state ESTABLISHED (planner gate AUTO_ELIGIBLE), PROVISIONAL (MOQ_POLICY_REVIEW), REVIEW_REQUIRED (other gates: only the gross requirement is given, stock-dependent quantities are omitted), NOT_IN_PROCUREMENT_PLAN, UNIT_MISMATCH; the planning month, stock date, unit, gate, `gross_required_qty` (from `v_mrp_procurement_plan`), `stock_qty`, `mrp_net_qty`, `outstanding_indent_qty`, `net_requirement_qty` (= the planner's `net_after_indent`, so stock and open indents are **never deducted twice**), `moq_qty`. The queue allocation evidence is carried separately as `queue_basis` (required from stock, uncovered) and is never added to or netted against the procurement requirement. A quantity that is not available is **absent**, never zero; a planner failure is the section state UNAVAILABLE (PLANNER_NOT_READ), never a zero.

**Access.** The caller needs VIEW on `module:procurement-execution-console` (the planner's own gate) and the same queue-module and production-lens rights as `material_shortages`; anyone else receives WITHHELD with no data and the planner is not called.

**Evidence.** `r3-quantities-641-acceptance.sql` runs the **real** planner text and checks every block against it on PostgreSQL 16 and 17 (`R3_P2_QUANTITIES_PASS`: access matrix, reconciliation of 9 materials, no double deduction, MOQ and PM cases, indent-covered real zero, JIT, unit mismatch, negative stock, planner failure, current-month-only, rollback).

**PEC reconciliation on production** (monthly report, owner probe, rolled-back transaction): 873 queue materials (RM 479, PM 394) in the section: RM 318 established, 2 provisional, 5 review required, 154 not in the procurement plan (just-in-time and semi routes); PM 382 established, 3 review required, 9 not in the plan; planning month 2026-12-01. The earlier check of the first design (196 ranked items) reconciled **177 of 177** quantity-bearing blocks to the planner within 0.0006 and found no review block carrying a stock-dependent value; the on-demand design takes its values from the same planner call. The section reads 222 KB and 4.8 s.

## 4. P3: payload and performance

**What was proved redundant (production, monthly).** In `pipeline` (2,688 rows, 4.99 MB) the issue-reference block is 2.03 MB: the cost reference is identical in all 2,688 rows, 2,616 rows share an UNAVAILABLE issue status, the packed-stock reference has 9 distinct values, and one numeric carries about 100 trailing zeros. In `material_shortages` (5,944 constraint lines, 3.67 MB) the per-row refresh timestamps are single-valued, numerics carry long scales, and the evidence blocks repeat enums.

**What it does.** Two lossless steps at the end of `section_v1` for those two sections only: `trim_scale` on the long numerics (the same values), and a **defaults-and-residuals encoding** (`rows_encoding: "DEFAULTS_V1"`, `row_defaults`) of any row array of 20 rows or more. Nothing is truncated, no unavailable state is dropped, section totals and `has_more` are untouched, and any failure returns the section exactly as before. The client restores the exact rows once where the response is received (`expandDocument` / `expandSection` in `periodic-reporting-api.js`), so the screen, detail, briefing, PDF, infographic and exports read ordinary rows. Exception diagnostics were already **not** part of the document (`render` never calls that section) and stay on demand; no new table, cache or snapshot is added; no timeout is changed.

**Measured on production (rolled-back transaction, owner probe, same period and account):**

| | Before | After | Change |
|---|---|---|---|
| Monthly document, uncompressed | 11,918,534 B | 6,213,595 B | **-47.9%** |
| Daily document, uncompressed | 10,381,891 B | 4,676,960 B | **-55.0%** |
| `pipeline` section | 4.99 MB | 1.61 MB | -67.7% |
| `material_shortages` section | 4.62 MB | 2.30 MB | -50.2% |
| Monthly document, server time (2 runs) | 18.3 s, 21.8 s | 17.6 s, 18.2 s | no regression |
| Daily document, server time (2 runs) | 12.0 s, 13.1 s | 13.7 s, 13.9 s | about +1 s (compaction cost, inside run-to-run noise) |
| `pipeline` / `material_shortages` section time | 3.5 s / 7.0 s | 4.2 s / 7.6 s | +0.7 s / +0.6 s |
| Client parse + restore, 2,688 pipeline rows (local, synthetic shape) | parse 86.6 ms | parse + restore 54.4 ms | faster |

The round trip is **exact**: for both sections on production, the restored rows are identical to the uncompacted rows (2,688 and 5,944 rows) after sorting keys, and on the local fixture the Node decoder was checked against the real PostgreSQL output. `r3-compaction-641-acceptance.sql` passes on PostgreSQL 16 and 17 (`R3_P3_COMPACTION_PASS`).

**Limits, stated plainly.** The 40 to 50% target is met on uncompressed bytes (48% and 55%). **Compressed transfer was not measured**: the SQL tool cannot run through the HTTP edge; the platform compresses responses and repetition compresses well, so the compressed saving will be smaller than the raw saving. The deployment verification below measures it with the existing `PRM` helper (which records bytes and timings). Client render cost was measured only for parsing and restoring; a full-browser render measurement needs the deployed pair.

## 5. Client changes (PR #682, preview only)

Release token `20261225-pr31` (second-token `pr32`). New reads and wording: the `DEFAULTS_V1` restore; one on-demand `material_quantities` read after the report with explicit states and a scope line on every surface; the interim marker; request outcomes (`TOO_SOON` with the next possible time, `ALREADY_QUEUED`, `ALREADY_CURRENT`, `REFRESH_RUNNING`); the changed inputs and the next eligible refresh time in the readiness text. The console measurement helper now records the quantities read separately so the run plan is unaffected.

## 6. Local and hosted verification

- PostgreSQL 16 and 17: `R3_P1_READINESS_PASS`, `R3_P1_ROLLBACK_PASS`, `R3_P2_QUANTITIES_PASS`, `R3_P3_COMPACTION_PASS` (also wired into `.github/workflows/periodic-reporting.yml`).
- Client suite: 293 of 294 tests pass locally; the one local failure is `peq-pwa.test.mjs` (git ENOENT, environmental), which passes in hosted CI.
- Hosted CI at the exact head: recorded in section 10 after the push.

## 7. Controlled deployment sequence (each step needs its own authorisation)

1. **Client first.** Publish the PR #682 client to production (the new `expandSection` must be live before P3, and the new reads must tolerate the old server). A cached older client reads `DEFAULTS_V1` rows as ordinary rows and would break, so P3 must not be applied until the client token `20261225-pr31` is the one being served.
2. **P1.** Apply `20261225100000`; the pre-image guard aborts on any drift. Within two minutes the first tick runs the version-2 baseline (one refresh, about 23 s). Verify: status keys; `FINGERPRINT_V2_BASELINE` event; two consecutive `NO_CHANGE` ticks; no refresh outside real changes over the next 24 hours.
3. **P2.** Apply `20261225110000`. Verify with the owner probe: the section answers PARTIAL or ESTABLISHED in about 5 s; a non-procurement account receives WITHHELD; sample 20 materials against the procurement console.
4. **P3.** Apply `20261225120000`. Verify: daily, weekly and monthly document sizes, server time, and (with `PRM`) compressed transfer; screen, PDF and PNG parity for one report of each kind.

**Rollback thresholds (any one triggers the reverse-order rollback of the step just applied):**
P1: any refresh failure that repeats 3 times, any `NO_CHANGE` expected tick that triggers a refresh with no source change, or a status RPC error. P2: planner section above 12 s, any block that disagrees with the procurement console, or a WITHHELD check that leaks a quantity. P3: monthly document above 25 s server time on two consecutive runs, any size increase, or any client parse error on a restored section.

## 8. Storage and retention

New persistent objects: `app_private.material_readiness_event` (about 1.2 MB at the 90-day bound), 4 columns on the single-row `material_readiness_control` (dependency set 6.1 KB, fingerprint 742 B), and `app_private.r3_rollback_defs` (five to seven function definitions, removed by the rollbacks). No cache, snapshot or materialised view is added.

## 9. Decisions that are genuinely yours

1. **Throttle.** Keep the 10-minute refresh interval (recommended; it is a database setting that can be changed without a migration within 60 to 3600 s).
2. **Quantities as an on-demand section** (recommended) instead of inside the document. This is the one design change from the proposal text and is why the document keeps its time margin.
3. **Order and authorisation** of the four deployment steps above, including publishing the client to production first.

## 10. Hosted CI at the exact head

Head `8cfbdd04bcdb2a2de01a9c11b17ea32cbea44043` (code, migrations, pins): **all hosted checks passed** on the first run: client, contrast, explorer-chromium, hosted-provenance, integrated-pec, isolated, isolated (16), isolated (17) (these run the R3 acceptance and rollback scripts on PostgreSQL 16 and 17), reporting, wp10-offline, and the Netlify preview. The only later commit is this receipt (documentation only, no pinned file).
