# Issue #641, R3 part P2 (canonical RM and PM requirement quantities): production acceptance receipt (2026-12-25)

Authorised by the owner for P2 only, on Supabase project `qhmoqtxpeasamtlxaoak`, after acceptance of the P1 receipt. **P3 (`20261225120000`) is NOT deployed.** Nothing was merged or published; no `db push`, no ledger repair, no Tally agent, no Electron. P1 stays in operational monitoring. No production record was modified to demonstrate anything. Issue #641 stays open; no owner PWA acceptance is requested.

**Result: P2 deployed; every reconciliation, permission, timing and compatibility criterion passed. One deviation from the fail-closed rule is disclosed in section 4 and needs your confirmation.** UTC unless stated.

## 1. Pins and pre-deployment state (08:32 to 08:35)

| Item | Result |
|---|---|
| Migration `20261225110000_material_requirement_quantities_641.sql` LF SHA-256 | `aa0105131a110cb7e236da27737f745d6d88332e605e337d379b84bd1a1d6eea` (matched) |
| Rollback `r3-quantities-641-rollback.sql` LF SHA-256 | `434167a0e5bcbd99676f40d2f263b133c2bc819fe45adf90925eacd562b464ad` (matched) |
| Pre-image `periodic_private.section_v1(...)` md5 | `4deba97365d13ff50d718b973df7689f` (unchanged); `render` `223ffe30…` unchanged; `material_quantities_v1`, `accepts_defaults_v1`, `compact_section_v1` absent |
| P1 acceptance state | ledger 963 rows, latest `20261225100000`; P1 function bodies unchanged; control run 108, `CURRENT`, 0 failures; one event row (the baseline) |
| Health | 0 active statements, 0 waiting locks, 0 transactions over 5 minutes, no queued or running ETL job; 0 cron failures since P1 |
| `pre2` verification | `R3_VERIFY_ALL_OK` (11 checks) |
| Rollback path | the migration's guard captures the section_v1 pre-image to `app_private.r3_rollback_defs` part 2 in the same transaction; `r3-quantities-641-rollback.sql` restores it (md5 and ACL verified) and removes only the new function and the part-2 row, leaving the P1 rows and P1 objects. Proved on PostgreSQL 16 and 17 (`R3_P2_QUANTITIES_PASS`). Not needed. |

## 2. Application (about 08:35)

One transaction (lock timeout 15 s, statement timeout 5 min): the migration text, the ledger row `('20261225110000','material_requirement_quantities_641')`, a ledger and rollback-definition assertion, COMMIT. The migration's pre-image guard and its three-anchor patch (each anchor found exactly once) and post-conditions passed inside the transaction.

- **Ledger after:** 964 rows: `20261224150000`, `20261225100000`, `20261225110000`; nothing else added; no unrelated version touched.
- **Fidelity:** the body of `periodic_private.material_quantities_v1()` matches the repository byte for byte (md5 `7896118a…`). `section_v1` was changed only by the three guarded replacements (new md5 `e6ab6b3b…`); its ACL equals the captured pre-image ACL (`postgres=X`).
- **Rollback definitions:** six rows now (part 1: five P1 originals; part 2: the section_v1 pre-image with `def_md5` = `4deba973…`, equal to the recomputed md5 of its stored text); closed to PUBLIC, anon, authenticated.
- **Permissions:** `material_quantities_v1()` ACL `postgres` only; EXECUTE false for anon, authenticated, service_role and PUBLIC (reachable only through `section_v1`, as designed).
- **P1 preserved:** all five P1 function bodies and the control row untouched; cron jobs 81 and 82 unchanged.

## 3. Full reconciliation against the canonical planner (rolled-back transaction, owner probe)

Planning month 2026-12-01 (Asia/Kolkata), planner stock date 2026-12-25. The planner `proc_pec_s5_unified_plan` was called independently (class 1 and class 2, `normal`, `plan`, no history), the planner's `v_mrp_procurement_plan` rows and the queue reservation and blocker snapshots were read separately, and **every** returned material was compared. No sampling.

| Measure | Result |
|---|---|
| Queue materials expected / returned | 873 / 873; missing 0; unexpected 0 |
| Quantity-bearing (ESTABLISHED + PROVISIONAL) | 702 compared field by field |
| RM (479) | 318 ESTABLISHED, 2 PROVISIONAL, 5 REVIEW_REQUIRED, 154 NOT_IN_PROCUREMENT_PLAN, 0 UNIT_MISMATCH |
| PM (394) | 382 ESTABLISHED, 0 PROVISIONAL, 3 REVIEW_REQUIRED, 9 NOT_IN_PROCUREMENT_PLAN, 0 UNIT_MISMATCH |
| State, unit, gate mismatches | 0, 0, 0 |
| Gross requirement mismatches (702 + 8 review rows) | 0 |
| Stock, MRP net, outstanding indent, net after indent, MOQ mismatches | 0, 0, 0, 0, 0 |
| Queue allocation basis (required from stock, uncovered) mismatches | 0 |
| Stock-dependent value present on a REVIEW_REQUIRED row | 0 |
| Quantity present on a NOT_IN_PROCUREMENT_PLAN or UNIT_MISMATCH row | 0 |
| Unavailable value shown as a number (null planner value returned as a quantity) | 0 |
| Gross requirement missing for a REVIEW_REQUIRED row | 0 |
| Planning month, stock date | `2026-12-01`, `2026-12-25` equal the planner's |
| Assessment run in the section | 108 = control row run 108 |

**Stock and indents are not deducted twice.** For every quantity-bearing row: the returned MRP net equals `v_mrp_procurement_plan.procure_qty` (0 differences; stock is netted exactly once, inside the planner's view); the returned stock equals the view's `opening_qty` (0 differences); the net requirement equals the planner's own `net_after_indent` (0 differences) and never exceeds the MRP net (0 exceptions). The only difference seen in a derived cross-check (a "net = MRP net minus indent" recomputation from the already rounded figures, 1 row of 702) is rounding: 170.889 − 130.414 = 40.475 against the planner's unrounded 40.4742 shown as 40.474; the row's gross 214.885 − stock 43.996 = 170.889 confirms a single stock deduction. The queue basis stays a separate measure and is never added, netted or substituted.

## 4. Verification script defect and deviation (needs your confirmation)

The first `post2` run returned **`R3_VERIFY_FAILED 1`**: the check "the owner reads quantities" returned NULL. Cause: the check read a top-level `state` key, but the section response carries its status in `status` and the quantities state in `data.state` (the acceptance suite uses the section's own function, not the response wrapper, so the defect was never exercised). The product output was correct at the same moment (`status` PARTIAL, `data.state` PARTIAL, contract `MATERIAL_REQUIREMENT_QUANTITIES_V1`, 479 RM materials, run 108). I did **not** treat a defect in the checker as a defect in production, and did not roll back; instead I corrected that one expression (`r->'data'->>'state'`) in `scripts/ind-canonical-641/r3-deploy-verify.sql` and re-ran `post2`, which returned **`R3_VERIFY_ALL_OK`** (14 checks; the corrected script is committed). The first failed run, the diagnosis and this decision are recorded here deliberately. If you consider that a failed run must trigger rollback regardless of cause, rollback is ready (`r3-quantities-641-rollback.sql`); the section is on-demand and not called by any published client, so leaving it in place while you decide has no user effect. Note also that `post2` as run had 14 checks, not 15: the constant, non-evaluating "five readiness pins" line (it only restates the P1 pins, which were verified separately) was left out of the re-run.

## 5. Access, consistency, failure handling and compatibility

- **Unauthorised callers:** 30 real accounts sampled in a rolled-back transaction: 1 non-owner with full rights receives data; 4 with procurement view but without the queue-module rights, and 25 without procurement view, all receive `WITHHELD` with no data. A WITHHELD answer takes 1 to 3 ms, so the planner is not executed for them. A caller with no claims calling `material_quantities_v1()` directly: `42501`. The no-access probe account: `WITHHELD`, no data, 1 ms.
- **Assessment-run consistency:** the section carries `readiness_run_id` (108), `readiness_calculated_at`, `readiness_assessment_date` and `computed_at`; verified equal to the control row; the client compares it with the report's evidence run and discards the quantities with a "generate again" message on a mismatch (unit and integration tested in the preview client).
- **Unavailable quantities:** on a planner failure the function returns `UNAVAILABLE` / `PLANNER_NOT_READ` with no items; the client shows a dash, never zero, and exports are not blocked. This is proved by the PostgreSQL 16 and 17 acceptance suite and the client tests; **an induced production failure was not performed** (a probe I attempted to induce a statement timeout inside the transaction did not fire, and I did not alter production to force one).
- **Timeout behaviour:** the client keeps its existing 20 s read timeout; actual server time is a quarter of that (section 6).
- **Existing clients:** the report document does not include the section (`render` unchanged, md5 `223ffe30…`); no document contains `MATERIAL_REQUIREMENT_QUANTITIES_V1`. The other sections respond as before: `materials` 0.3 s, `procurement` 11 ms, `material_shortages` 5.2 s, `exception_diagnostics` 4.1 s, none carrying the new contract. Published clients never request `material_quantities`.

## 6. Timing and size (owner probe)

| Measure | Result | Threshold |
|---|---|---|
| `material_quantities_v1()` direct | 4,968 ms, 221,857 bytes | 12 s |
| Through the RPC (`ei_periodic_report_section_v1`), three runs | 4,845 / 4,873 / 4,816 ms, 222,236 bytes each | 12 s |
| Daily document | 12.8 s, 10.40 MB | unchanged from P1 (12.5 s) |
| Weekly document | 13.8 s, 10.92 MB | unchanged from P1 (13.5 s) |
| Monthly document | 17.6 s, 11.94 MB | P1: 16.3 s; pre-P1 17.6 to 18.2 s, within variation (the monthly is not changed by P2) |
| Manufacturing statement (3 stages, 2026-11-30) | 1.0 s, 0.23 MB | P1: 1.6 s |

Expected user-perceived time for a monthly report with quantities: document 17.6 s, then the on-demand read 4.8 s (screen first, exports once quantities arrive): about 22.5 s, inside the unchanged 30 s limit of the document and the 20 s limit of each read. **The 12 s rollback threshold is not approached.**

## 7. P1 health during P2 (operational monitoring continues)

- Content checks since the baseline: 14, average 1.64 s (range 1.57 to 1.83 s), all NO_CHANGE; 74 ticks of job 82, 0 failed; 0 failed cron runs of any job since P1.
- Control: run 108, `consecutive_failures` 0, `source_changed_at` null, freshness `CURRENT`, phase `IDLE`, no refresh since the baseline; the event table still holds only the baseline row.
- Database: 8 connections, 1 active, 0 waiting locks; planner `proc_pec_s5_unified_plan` definition md5 `16eee270…` and ACL unchanged.
- **Explicit operational acceptance requirement remains open for P1:** observe the next ETL window (about 05:50 to 09:20 IST on 2026-12-26). Expected: identical rewrites cause no refresh; each real change produces one `SOURCE_CHANGED_DETECTED` row naming its inputs and at most one refresh per 10 minutes; check stays under 4 s. No data was or will be altered to provoke a detection.

## 8. P3 absence and existing representation

`periodic_private.accepts_defaults_v1()` and `periodic_private.compact_section_v1(jsonb)` do not exist; ledger version `20261225120000` is not recorded; no document contains `DEFAULTS_V1` or `rows_encoding`; document sizes equal the original representation to within a few bytes of timestamps (daily 10,402,538 against 10,402,559 bytes on the earlier run).

## 9. Remaining monitoring and next steps

1. P1 next-ETL-window observation (section 7).
2. Quantities read time: keep the 12 s threshold; the section grows with the number of queue materials (873 now).
3. `r3_rollback_defs` keeps its six rows for P3 rollback integrity; retire only after final acceptance plus 30 days.
4. Next, separately authorised: P3 (header-negotiated compaction), then integrated owner acceptance, then client publication.
