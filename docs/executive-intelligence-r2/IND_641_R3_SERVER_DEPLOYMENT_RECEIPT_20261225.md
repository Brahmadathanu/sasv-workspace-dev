# Issue #641: R3 server package, deployment-readiness receipt (2026-12-25)

**Status: READY FOR REVIEW. NOTHING IS APPLIED.** No migration has been applied, no production data was changed, no `db push`, no ledger repair, no merge of PR #682, no Tally agent install, no Electron release. Issue #641 stays open. No further owner PWA acceptance is requested until these server changes have been reviewed, deployed under separate authorisation and verified.

The three proposals in `IND_641_R3_SERVER_PROPOSALS_20261225.md` (P1 freshness and readiness, P2 requirement quantities, P3 payload) are implemented as three separate, ordered migrations with their own rollback scripts and acceptance scripts. Every production figure below came from **read-only queries or transactions that were rolled back** (the project's own SQL tool, as the owner probe account).

## 0. Revision 2: closure of the owner's targeted requirements (2026-12-25)

The owner accepted the three refinements in principle (all eight hosted workflows at `64dd10ee` were green) and required targeted closure. Sections 1 to 10 below are the consolidated, current receipt; this section lists what changed and the new evidence. Nothing is applied; read-only queries and rolled-back transactions only.

**P1 workload (retained 10-minute throttle and 90-day history).**
- Correction of the premise: the cron tick runs every minute, but the content fingerprint runs only when `minute % 5 = 0` (cron job 82), i.e. 288 times a day. The other 1,152 ticks only read the control row.
- Measured on production, three repeated runs, owner probe, rolled back (buffer counts from `pg_stat_get_xact_blocks_*`): **old tick fingerprint 2,114 to 2,137 ms and 62,730 to 68,600 buffer fetches; new content fingerprint (stored dependency set) 1,368 to 1,473 ms and 32,510 buffer fetches; zero physical reads in both.** That is 35 percent less time and 48 percent fewer buffers per check: about 395 s a day instead of 609 s. The 806 ms dependency catalogue is now paid once per refresh (about 23 s), not every check.
- The cost is read-only MVCC work (ACCESS SHARE only); it takes no lock an ETL writer waits for and holds no advisory lock. Largest items: `tally_rm_pm_issues_snapshot` (47,443 rows, about 4,600 rows a month, whole-table digest) 851 ms, then `sku_forecast_monthly_base` 201 ms and `daily_work_log` 167 ms.
- **Evidence-supported optimisation, no loss of detection:** the metadata-excluded digest used a jsonb conversion; replaced by the row text of exactly the same columns (`ROW(...)::text`, metadata columns left out). On the issues snapshot this is **919 ms to 289 ms** (3.2 times), identical content semantics (every non-metadata column, NULL distinct from a value, a column added or dropped changes the digest and is detected). Nothing else was weakened.
- **Growth:** the issues snapshot grows about 55,000 rows a year; the digest costs about 6 microseconds a row, so the check grows by roughly 0.3 s a year; at about 150,000 rows (about two years) the owner should review a declared slice for that table. Undeclared tables above 200,000 rows already fall back to counters, so nothing is ever ignored.
- **Detection review:** excluded fields are only the run metadata columns of the six declared snapshot tables (`id, inserted_at, source_key`, and for IND `run_id, source_hash, legacy_origin, legacy_id`); every business column is digested. The latest slice is selected by `max(as_of_date)` exactly as the views read it (the SKU slice also bounded by `current_date`); a new date moves the slice and is detected. View and function definitions are digested over the stored set, so a changed definition triggers a refresh, and the refresh re-resolves the set, which picks up a **new dependency**. Two gaps found and closed in this pass: (1) a stored dependency whose table had been dropped would have raised inside the digest and stopped every later check; it is now the digest `MISSING` (a detected change), and the tick also treats an unreadable stored set as a change; (2) both are covered by the new acceptance block I2 (a new table read by a changed definition is added to the set and then watched; a vanished dependency is detected and re-resolved), on PostgreSQL 16 and 17.

**P2 final reconciliation (final on-demand implementation, production, rolled back, owner probe).** All 873 queue materials were reconciled, not a sample: 702 quantity-bearing (RM 318 established and 2 provisional; PM 382 established), plus 8 review-required and 163 not in the procurement plan. Against the canonical planner `proc_pec_s5_unified_plan` (called again independently for RM and PM), `v_mrp_procurement_plan` and the reservation snapshots: **0 mismatches** in unit, gate, state, gross requirement, stock, MRP net, outstanding indents, net requirement after indents and MOQ (tolerance 0.0006); **0 mismatches** in the queue-basis figures (required from stock, uncovered); **0 withheld quantity fields leaked** on review-required rows; 0 quantities on not-in-plan or unit-mismatch rows; planning month 2026-12-01, stock as of 2026-12-25, readiness run 106 on both sides. 416 planner rows are for materials that are not in the queue and are intentionally not in this section. The section took about 4.8 s and 222 KB.
- **Source consistency (new).** The section now states `readiness_run_id`, `readiness_calculated_at`, `readiness_assessment_date` and `computed_at`. The client compares the run id with the one in the document it accompanies; a difference means a refresh happened between the two reads, and the quantities are then shown as unavailable with the sentence "refreshed while this report was being prepared; generate the report again". They are never combined. Acceptance covers the stated run.
- **Perceived time.** The report appears when the document read ends (monthly 17.6 to 18.2 s, daily 13.7 to 13.9 s, measured); exports become available after the one quantity read (about 4.8 s more, so about 22 to 23 s monthly and about 18.5 s daily). The read is bounded by the existing 20 s read timeout; on failure or timeout the quantities are shown as unavailable ("a dash is never a zero"), the interim marker applies and exports are **not** blocked (new integration test). No timeout was increased.

**P3 backward compatibility (the unconditional form is withdrawn).** Compaction is now a capability negotiation. The client sends the request header `X-Report-Encoding: defaults-v1` (the production API accepts the custom header in a cross-origin request; verified from the preview origin). `periodic_private.accepts_defaults_v1()` reads `request.headers`; only a caller that sends it receives DEFAULTS_V1 and the trimmed numbers. **Every other caller, including cached PWA clients, already-open sessions, existing Electron installations and scripts, receives the original representation byte for byte** (acceptance asserts equal JSON text; an unknown or unreadable header also means the original). Same RPC, same signature, so no PostgREST overload; permissions and semantics unchanged; one canonical calculation, the compaction is the transport representation applied at the end of the same function. Payload and time were measured for both representations (section 4: original 11.9 MB and 10.4 MB, compact 6.2 MB and 4.7 MB). Compatibility matrix:

| Combination | Result | Proof |
|---|---|---|
| old client, new server | original rows, no marker | acceptance (header absent, unknown, unreadable); `post3` verify check with a recorded baseline md5 |
| new client, old server | header ignored; rows arrive plain; the decoder passes plain data through untouched; the quantities read fails safely and is shown unavailable | client tests (R3 negotiation test, quantities-failure integration test) |
| new client, new server | DEFAULTS_V1 restored exactly | acceptance; Node decoder against real PostgreSQL output, exact equality for 2,688 and 5,944 rows |
| rollback of P3 / P2 / P1 with the new client live | original rows again; quantities unavailable after P2 rollback; readiness works with either status shape | rollback scripts on PostgreSQL 16 and 17; client tests |
| existing Electron installations | send no header, receive the original form; no client release needed | by construction and acceptance |

**Revised deployment sequence (section 7).** The server corrections are now safe **without publishing an unaccepted client**, so they are deployed and verified first; the client is published only after the final integrated owner acceptance.

**Other closures.** Version check: the ledger's latest version is `20261224150000`; the three new versions (`20261225100000`, `110000`, `120000`) are later than every applied and every repository migration, and there is no intervening production deployment (re-checked 2026-12-25: all six pre-image md5s still equal the pins). Rollback definitions: `app_private.r3_rollback_defs` is closed to PUBLIC, anon and authenticated (asserted in acceptance for that table, the event history and the control row); about 7 definitions, under 100 KB; retained 30 days after final owner acceptance and then retired by `scripts/ind-canonical-641/r3-rollback-defs-cleanup.sql` (refuses before 30 days or without an explicit acknowledgement; separate authorisation). New fail-closed verification script `scripts/ind-canonical-641/r3-deploy-verify.sql` (see section 7).


> **P1 DEPLOYED 2026-12-25 07:23 UTC and ACCEPTED** (see `IND_641_R3_P1_PRODUCTION_ACCEPTANCE_RECEIPT_20261225.md`). **P2 DEPLOYED 2026-12-25 08:35 UTC** (see `IND_641_R3_P2_PRODUCTION_ACCEPTANCE_RECEIPT_20261225.md`). P3 remains NOT applied.

## 1. Migrations, rollbacks and exact pins

Apply strictly in this order. Roll back in the reverse order (the P2 rollback refuses while P3 is applied).

| Part | Migration (new, not applied) | LF SHA-256 | Rollback script | LF SHA-256 |
|---|---|---|---|---|
| P1 | `supabase/migrations/20261225100000_material_readiness_content_aware_641.sql` | `810cf7f3cb7d511d3c2b540905def95b0b616304bc7bd0acfbdde9f88c95c5bd` | `scripts/ind-canonical-641/r3-readiness-641-rollback.sql` | `651ab60e75e9061476963b1f9e693a989dc828d75e67934139045f73ab763d57` |
| P2 | `supabase/migrations/20261225110000_material_requirement_quantities_641.sql` | `aa0105131a110cb7e236da27737f745d6d88332e605e337d379b84bd1a1d6eea` | `scripts/ind-canonical-641/r3-quantities-641-rollback.sql` | `434167a0e5bcbd99676f40d2f263b133c2bc819fe45adf90925eacd562b464ad` |
| P3 | `supabase/migrations/20261225120000_periodic_report_payload_compaction_641.sql` | `1efe13af0ce036d78a704c8de86ebd995f4224f5e69731394d93a17dcce63af0` | `scripts/ind-canonical-641/r3-compaction-641-rollback.sql` | `5d83b2c244c0b4283ca6bfa0644c08694acc130fd5b7517ce3ef3e4366f84e11` |

Each migration is guarded by the exact production pre-image (pg_get_functiondef md5, measured read-only on 2026-12-25) and captures that pre-image into `app_private.r3_rollback_defs(part, signature, definition, def_md5, acl)` inside the same transaction. The rollback restores the captured definitions, verifies md5 and ACL, removes everything added, and deletes the ledger row. All three are idempotent and are registered as reviewed protected-path entries (`REVIEWED_IND_EI_INTEGRATION`, head `claude/ind-ei-integration-641`).

Production pre-image pins: `section_v1` `4deba97365d13ff50d718b973df7689f`; `material_readiness_source_fingerprint()` `6dff5743872c1dfb6dcf5aaab946f035`; `material_readiness_tick(boolean)` `585c5e9d72d21109e3ca30baa9f139a9`; `refresh_material_readiness_current(text)` `5447bda630edf92bb7c53cceee31ec65`; `material_readiness_status_v1()` `9e612ea1e20752b56b08e5fd577d951f`; `ei_material_readiness_request_refresh_v1(text)` `d99ce8bac821a5d2b46c8f525c31d775`. The seven production readiness definitions are also held verbatim in `r3-readiness-preimage.sql` and the fixture proves they reproduce byte for byte on PostgreSQL 16 and 17.

## 2. P1: freshness and readiness reliability

**What was wrong.** The old fingerprint compared row counters of 58 dependency tables. The daily ETL deletes and re-inserts snapshot tables (for example `tally_fg_transfer_snapshot`, 265 MB for 6,531 live rows), which changes the counters without changing a value, so identical content looked like a change. It also had no history, no progress, and no stated next attempt.

**What it does now.**

- *Content-aware fingerprint (version 2).* Latest-slice content digests (order-insensitive, per-row md5, metadata columns such as `id`, `inserted_at`, `source_key`, `run_id`, `source_hash` excluded) for the RM, PM and IND stock snapshots, the SKU stock snapshot (latest date not after today), issues and the FG-transfer view source; whole-table digests for every other dependency table; view-rule and function-body digests for definitions; pipeline identity digest; current stock digest. An undeclared table over 200,000 estimated rows falls back to counters, never ignored. The dependency set (56 tables, 26 views, 21 functions) is resolved **once per refresh** and stored (6.1 KB), so the minute tick no longer re-walks the catalog.
- *Only real dependencies matter.* The dependency catalog is the assessment's own; unrelated ETL jobs (running, stuck or failed) are never consulted. A failed refresh preserves the last assessment, is retried after 15 minutes, and a stuck or failed ETL job cannot prevent a refresh.
- *Authoritative progress.* The status now carries `refresh_in_progress`, `refresh_running_since` (advisory-lock probe), `refresh_phase` (RUNNING, QUEUED, WAITING_FOR_ELIGIBILITY, DUE_AT_NEXT_TICK, IDLE), `next_eligible_attempt_at`, the two intervals and `source_changed_detail` (which inputs changed). Existing keys and freshness states are unchanged.
- *Throttle.* The 10-minute throttle is kept (`min_refresh_interval_s` = 600; bounded 60 to 3600 by a CHECK constraint). Measured on production: the content check runs only every fifth minute (288 times a day, not every minute) and costs about 1.6 s in cron after P1 (about 2.2 s before), a full refresh about 22 to 23 s; a refresh at most every 10 minutes bounds the load to about 4% of one session. (Corrected 2026-12-25 after the P1 deployment: earlier text implied a check every minute.) Lowering it would add refreshes without adding information (the content digest already detects real changes inside the throttle window), so it is **not** lowered.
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

**What it does.** (Revision 2: only for a caller that sends the header `X-Report-Encoding: defaults-v1`; all others receive the original form.) Two lossless steps at the end of `section_v1` for those two sections only: `trim_scale` on the long numerics (the same values), and a **defaults-and-residuals encoding** (`rows_encoding: "DEFAULTS_V1"`, `row_defaults`) of any row array of 20 rows or more. Nothing is truncated, no unavailable state is dropped, section totals and `has_more` are untouched, and any failure returns the section exactly as before. The client restores the exact rows once where the response is received (`expandDocument` / `expandSection` in `periodic-reporting-api.js`), so the screen, detail, briefing, PDF, infographic and exports read ordinary rows. Exception diagnostics were already **not** part of the document (`render` never calls that section) and stay on demand; no new table, cache or snapshot is added; no timeout is changed.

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

## 7. Revised controlled deployment sequence (each step needs its own authorisation)

The server package is backward compatible, so it is deployed and verified **before** the integrated owner acceptance and **before** any client is published. Nothing in this sequence requires the unaccepted client.

**Fail-closed rule for every step:** run `scripts/ind-canonical-641/r3-deploy-verify.sql` (`-v phase=preN`) before and (`-v phase=postN`) after. The step is accepted only if the last line is exactly `R3_VERIFY_ALL_OK`. A failed check, an error, a missing line, an unrun check, or a failure to record the pre3 baseline is a failure: stop and roll back the step (reverse order). The `pre1` phase was executed against production read-only on 2026-12-25 and returned `R3_VERIFY_ALL_OK`; the `post` phases and `pre2/pre3` run only at deployment (their logic was exercised in the rolled-back dry runs, not as a script).

1. **P1** (`20261225100000`). pre1 verify, apply, post1 verify. Within two minutes the first tick runs one `FINGERPRINT_V2_BASELINE` refresh (about 23 s). Then watch 30 minutes: status keys present; two consecutive `NO_CHANGE` checks; no refresh without a source change.
   *Rollback thresholds:* any refresh failure repeated 3 times; a refresh with no source change; any status RPC error; a check above 4 s; a refresh above 60 s; a permission leak on the event or rollback tables.
2. **P2** (`20261225110000`). pre2 verify, apply, post2 verify (owner reads quantities; a non-procurement account receives WITHHELD and no data; run id equals the control row). Compare 20 materials with the procurement console.
   *Rollback thresholds:* any quantity leaked to a non-procurement account; any disagreement with the planner or the console; the section above 12 s; a section that returns a zero for an unavailable quantity; the readiness run id missing or different from the control row.
3. **P3** (`20261225120000`). pre3 verify (records the baseline md5 of the original representation; run post3 immediately afterwards so the data has not changed between them; if the readiness run id changed, record again), apply, post3 verify with `-v baseline_md5=<value>`. The old-client check (no header gives the identical original JSON) must pass before anything else. Also measure daily, weekly and monthly document size and server time for both representations.
   *Rollback thresholds:* a caller without the header receives anything but the original bytes (an old-client incompatibility is an immediate rollback); monthly document above 24 s (the existing 30 s timeout is unchanged); compaction not lossless in any comparison.
4. **Integrated owner acceptance** on the PR #682 preview against the deployed server (daily, weekly, monthly; timed; screen, PDF, PNG parity; permission matrix). Only then:
5. **Client publication** (separate authorisation), with the final merge decision. Until then production clients keep the original representation and the original behaviour.

**Incomplete verification.** If any step cannot be fully verified (for example a probe account is unavailable or a check does not run), the step is treated as failed and rolled back; it is never accepted on partial evidence.

## 8. Storage and retention

New persistent objects: `app_private.material_readiness_event` (about 1.2 MB at the 90-day bound), 4 columns on the single-row `material_readiness_control` (dependency set 6.1 KB, fingerprint 742 B), and `app_private.r3_rollback_defs` (five to seven function definitions, removed by the rollbacks). No cache, snapshot or materialised view is added.

## 9. Decisions that are genuinely yours

1. **Throttle.** Keep the 10-minute refresh interval (accepted; a database setting that can change within 60 to 3600 s without a migration).
2. **Quantities as an on-demand section** (accepted).
3. **Authorise the deployment** of the three server steps one at a time, under the sequence above, and decide separately about the client publication after the integrated acceptance.
4. **Issues-snapshot growth:** review a declared slice for `tally_rm_pm_issues_snapshot` at about 150,000 rows (about two years); no action now.

## 10. Hosted CI at the exact head

Head `ebb1320ee822c69b4ec3602d5576d5ae1ca976fe` (code, migrations, pins, release token `20261225-pr33`): **all hosted checks passed**: client, contrast, explorer-chromium, hosted-provenance, integrated-pec, isolated, isolated (16), isolated (17) (these run the P1, P2 and P3 acceptance and rollback scripts on PostgreSQL 16 and 17), reporting, wp10-offline, and the Netlify preview. Later commits, if any, change documentation only. The earlier head `8cfbdd04` (before this review closure) was also green.
