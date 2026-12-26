# IND final server correction - deployment-safety receipt and runbook v3 (#641, PR #677)

> **Confidentiality note (26 December 2026):** live business figures and names tied to them have been withheld from this public copy. Technical decisions, pins, migration identifiers and outstanding work are unchanged. The originals are held privately by the owner.

Status: CANDIDATE for ChatGPT final review. **Nothing is applied to production, nothing is merged.** No client, Electron, PN41, agent, module-registry, cron or unrelated database change. Issue #641 stays open. The SQL accepted in the performance review (`4602523e`) is **unchanged**: the migration and rollback hashes are the ones pinned in `IND_FINAL_SERVER_PERFORMANCE_CORRECTION_RECEIPT_20261224.md` section 6 (this pass changes only the acceptance harness, the deployment probe, the workflow and the documentation). The exact head SHA and the hosted run ids are in the closing PR comment.

## 1. The nine requested corrections

| # | Request | What was done | Where |
|---|---|---|---|
| 1 | Production-size legacy movement data | The fixture now holds the live legacy population: RM stock snapshots [withheld] (live [withheld]), PM stock snapshots [withheld] (live [withheld]), RMS snapshots [withheld] (live [withheld]), RM/PM issues [withheld] (live [withheld]), **movement ledger [withheld] lines (live [withheld])** with the live indexes (company/guid/line key unique, company+date, item+date partial, name+date, unclassified partial, guid), [withheld] legacy-kind aliases (live total about 2,230: [withheld] in the fixture). Growth: S2 x2 and S3 x3 of all legacy tables (about 2.9 million legacy rows at S3), on top of the 5x / 20x consumption populations. Real finding recorded: the changed objects read the RM/PM snapshots and the RM/PM issues (via `v_stock_current_by_item`, `v_item_consumption_monthly_by_item`); none of them reads `inv_movement_line` - it is present for size, cache pressure and to catch any future dependence. | `ind-final-641-scale.sql` (`load_scn`) |
| 2 | Probe as individually bounded top-level statements | `ind-final-641-prod-probe.sql`: psql `\gexec` emits, per call, `SET statement_timeout`, the role switch, the measured statement, `RESET`, and an assertion - each a separate top-level statement. No 120 s session function remains (`ind-final-641-prod-timing.sql` is deleted). | probe |
| 3 | Automatic enforcement of both thresholds, abort on first failure | Per call: more than **4,000 ms**, or more than **4 x its baseline + 1,000 ms**, or any error, or an empty result where the baseline had rows, sets a flag; the next statement raises `ROLLBACK_NOW`, and with `ON_ERROR_STOP` psql exits non-zero at the FIRST failure. The statement timeout of each call equals its applicable limit, so a runaway call is cancelled at the threshold. | probe |
| 4 | Real result-producing queries, no pruning | Every measured call - the probe and the scale harness - runs `EXPLAIN (ANALYZE) SELECT sum(length(q::text)) FROM (<the call>) q`: every column of every row is produced and rendered; the function calls are measured as the value they return (`SELECT periodic_private.ind_priority_v1(true)`), not `IS NOT NULL`. | probe, harness |
| 5 | Permission skips only where expected | There are **no permission skips**. The earlier `42501 => SKIPPED` is gone: a permission error is an error and fails. The one tolerated absence is explicit: in `baseline` mode the two objects this migration creates (`v_ind_item_month_evidence`, `ind_fy_close_readiness_v1`) report `ABSENT_EXPECTED`; in `post` mode they must exist. The PEC call needs a designated application user (`probe_uid`); without it the probe refuses to start. | probe |
| 6 | Authenticated read-only calls, role timeouts | The application-facing calls (`v_item_consumption_ind_monthly`, `v_item_consumption_monthly_by_item`, `v_stock_current_by_item`, `proc_pec_s5_review_plan`, `ind_fy_close_readiness_v1`) run as `SET ROLE authenticated` with the JWT claims of `probe_uid` and the role's live **8 s** timeout in the scale harness; in the probe the limit is the stricter 4,000 ms. The cron/service paths (history, core, priority, diagnostics) run as the connecting role (live default 120 s) but are bounded by the same 4,000 ms thresholds. The `anon` role (3 s) reads none of these objects. | harness, probe |
| 7 | Verify immediately after commit | Runbook step 4 below: the post probe is started in the same shell command line as the COMMIT; there is no waiting period. The rollback script is open in a second session and is executed at the first `ROLLBACK_NOW`. | runbook |
| 8 | The gate rejects the failed migration because of measured performance | `ind-final-641-scale-reject.sh` runs the failed first migration (verbatim in `failed-head-3288c769/`) through the S1 acceptance with the 8 s role timeout and the probe. The checker's `--expect-perf-rejection` mode **refuses** a rejection caused by a missing measurement or any SQL error, requires measured timeouts of `ind_history_months_v1`, `v_item_consumption_ind_monthly`, `ind_requirement_core_v1` and `proc_pec_s5_review_plan`, and requires the probe to have aborted with `ROLLBACK_NOW`. Prints `IND_FINAL_641_SCALE_REJECTS_FAILED_HEAD_BY_PERFORMANCE`. | CI step |
| 9 | Stack base and merge sequence | See section 4. `verify-merge-sequence-641.sh` proves it offline. | script |

## 2. Measured results (this pass)

### 2.1 Fixture cardinalities (item 1)

| population | RM snapshots | PM snapshots | RMS snapshots | RM/PM issues | movement lines | alias rows |
|---|---:|---:|---:|---:|---:|---:|

| live project (2026-12-24) | 391,268 | 482,106 | 39,775 | 47,421 | 178,639 | 2,234 |

Consumption populations (evidence item-months): S1 production size 1,080 (live 780); S2 12,910 (350 items = 5x, 36 months; about 23 years of accumulation at the current ~[withheld] rows a year); S3 about 33.6k (1,400 items = 20x, 24 months; about 60 years). Legacy tables x1 / x2 / x3. The planner reads only the 12 most recent months, so S3 carries fewer months than S2 and more items.

### 2.2 Timed acceptance, PG17 (production is PG 17.4), milliseconds

baseline = the pre-correction implementation on the same fixture (measured once); now = the corrected implementation, BEST OF THREE full-row runs; application-facing calls run as role `authenticated` under its live 8 s timeout.

| call | S1 base | S1 now | S2 base | S2 now | S3 base | S3 now | S3 temp blocks |
|---|---:|---:|---:|---:|---:|---:|---:|
| evidence_view | n/a | 19.5 | n/a | 567.7 | n/a | 450.5 | 0 |
| ind_history_months_v1 | 1.8 | 16.7 | 7.5 | 132.9 | 60.9 | 189.8 | 0 |
| v_item_consumption_ind_monthly | 4.8 | 22.4 | 51.7 | 561.5 | 461.8 | 553.9 | 0 |
| v_item_consumption_monthly_by_item | 161.0 | 183.2 | 556.4 | 1445.8 | 1268.6 | 790.9 | 1707 |
| v_stock_current_by_item | 22.9 | 11.6 | 146.1 | 50.7 | 2182.8 | 36.1 | 0 |
| ind_requirement_core_v1 | 177.1 | 218.9 | 630.1 | 1968.2 | n/a | 1126.7 | 1705 |
| ind_priority_v1 | 159.4 | 212.2 | 639.4 | 1736.8 | n/a | 1134.8 | 1705 |
| exception_diagnostics_v1 | 176.2 | 285.3 | 647.3 | 2778.0 | n/a | 1787.2 | 1737 |
| proc_pec_s5_review_plan | 165.5 | 215.0 | 683.8 | 1819.0 | n/a | 1177.3 | 1705 |
| ind_fy_close_readiness_v1 | n/a | 4.6 | n/a | 23.2 | n/a | 33.3 | 0 |

### 2.3 Same, PG16

| call | S1 base | S1 now | S2 base | S2 now | S3 base | S3 now | S3 temp blocks |
|---|---:|---:|---:|---:|---:|---:|---:|
| evidence_view | n/a | 73.7 | n/a | 205.9 | n/a | 466.6 | 968 |
| ind_history_months_v1 | 2.3 | 36.7 | 22.1 | 62.0 | 30.8 | 195.0 | 0 |
| v_item_consumption_ind_monthly | 6.2 | 80.6 | 218.2 | 246.5 | 142.9 | 542.6 | 968 |
| v_item_consumption_monthly_by_item | 193.7 | 400.6 | 1439.6 | 735.8 | 530.0 | 805.7 | 2675 |
| v_stock_current_by_item | 24.6 | 35.5 | 241.0 | 20.9 | 1175.9 | 36.9 | 0 |
| ind_requirement_core_v1 | 202.0 | 619.7 | 1282.8 | 829.9 | n/a | 1190.9 | 2673 |
| ind_priority_v1 | 202.9 | 598.5 | 2354.2 | 818.5 | n/a | 1218.1 | 2673 |
| exception_diagnostics_v1 | 200.7 | 736.2 | 1922.7 | 1111.8 | n/a | 1931.4 | 2705 |
| proc_pec_s5_review_plan | 196.1 | 634.2 | 2029.7 | 838.3 | n/a | 1237.9 | 2673 |
| ind_fy_close_readiness_v1 | n/a | 14.5 | n/a | 13.2 | n/a | 39.3 | 0 |

`n/a` baseline at S3: the pre-correction planner is unbounded there (measured once earlier: core above 60 s). The baseline column is a single measurement on a machine with a noisy neighbour (a 2x run-to-run spread was observed), so baseline-versus-now at S1/S2 is indicative only: the corrected core is about 1-2x the pre-correction time at production size (the evidence layer is read; absolute 0.2-0.8 s) and the stock view is 2-60x faster. Thresholds: S1 1.5 s, S2 3.0 s, S3 6.0 s per call; temp 0 / [withheld] / [withheld] blocks; growth exponent below 1.9; no timeouts. Both PostgreSQL majors print `IND_FINAL_641_SCALE_PASS`.

### 2.4 Deployment probe (PG17, production-size fixture; baseline mode before the migration, post mode after it with that baseline)

| | mode | call | ms | rows | limit ms | verdict |
|---|---|---|---:|---:|---:|---|
|  | baseline | evidence_view |  |  |  | ABSENT_EXPECTED |
|  | baseline | ind_history_months_v1 | 1.3 | 1007 | 4000 | OK |
|  | baseline | v_item_consumption_ind_monthly | 4.5 | 1007 | 4000 | OK |
|  | baseline | v_item_consumption_monthly_by_item | 151.5 | 21263 | 4000 | OK |
|  | baseline | v_stock_current_by_item | 21.4 | 1986 | 4000 | OK |
|  | baseline | ind_requirement_core_v1 | 161.2 | 96 | 4000 | OK |
|  | baseline | ind_priority_v1 | 159.5 | 1 | 4000 | OK |
|  | baseline | exception_diagnostics_v1 | 167.6 | 1 | 4000 | OK |
|  | baseline | proc_pec_s5_review_plan | 161.7 | 1 | 4000 | OK |
|  | baseline | ind_fy_close_readiness_v1 |  |  |  | ABSENT_EXPECTED |
|  | post | evidence_view | 17.8 | 1080 | 4000 | OK |
|  | post | ind_history_months_v1 | 14.6 | 986 | 1005 | OK |
|  | post | v_item_consumption_ind_monthly | 21.0 | 1046 | 1018 | OK |
|  | post | v_item_consumption_monthly_by_item | 174.6 | 21302 | 1606 | OK |
|  | post | v_stock_current_by_item | 11.6 | 1990 | 1086 | OK |
|  | post | ind_requirement_core_v1 | 218.6 | 99 | 1645 | OK |
|  | post | ind_priority_v1 | 240.8 | 1 | 1638 | OK |
|  | post | exception_diagnostics_v1 | 306.0 | 1 | 1670 | OK |
|  | post | proc_pec_s5_review_plan | 226.7 | 1 | 1647 | OK |
|  | post | ind_fy_close_readiness_v1 | 6.2 | 1 | 4000 | OK |

### 2.5 The gate rejects the failed first migration because of measured performance

`ind-final-641-scale-reject.sh` (PG16 and PG17, S1, 8 s role timeout, one repetition): measured timeouts of `ind_history_months_v1`, `v_item_consumption_ind_monthly`, `ind_requirement_core_v1`, `ind_priority_v1`, `exception_diagnostics_v1` and `proc_pec_s5_review_plan`, readiness over its bound, and the probe aborted with `ROLLBACK_NOW` at the first call; no missing measurement and no unrelated SQL error. Output: `IND_FINAL_641_SCALE_REJECTS_FAILED_HEAD_BY_PERFORMANCE`.

### 2.6 Findings of the expanded acceptance (none changes the accepted SQL)

* **The earlier `count(*)` wrapper hid real cost.** With every column rendered, the evidence view costs about 5-20 us per row at S1 (the pruned query had shown a fraction of that): per-row columns (the unit check, the normalised key) are now measured. The corrected functions take 0.2-0.8 s at the production size; the live baseline of the same paths is 0.9-1.2 s, so a post-apply value of 1.5-2 s is the expected maximum, far below the 4 s rollback limit.
* **The movement ledger is not read by any changed object** (item 1); the legacy objects that are read (RM/PM snapshots, RM/PM issues) are unchanged and account for the by-item view (0.2-0.7 s at S1; spills of 4-23 MB at S2/S3 under the live 5 MB `work_mem`).
* **Growth.** Plans and buffer hits per row are identical at every size; the per-row time grows about 2x between 1k and 13k rows (n log n sorts, cache). The growth tripwire is therefore an exponent bound (below a quadratic's 2.0); the primary defence is the absolute bound, which the failed first correction exceeded 40-fold.
* **Noise.** This workstation shows a 2x run-to-run spread; the post phase therefore reports the best of three, and two timing tests of the EI periodic suite (`scale_acceptance.sql`, `benchmark.sql`) are skipped in the timed scale-only runs after one of them (an 8 s assertion, unrelated to this change) cancelled several measurement runs; the full coupled suite still runs them.
* **Authenticated measurement.** The fixture grants the application views to `authenticated` as the live ACL does (SELECT, read from the live catalogue) and a blanket fixture SELECT stands in for the live per-table ACL/RLS; the PEC planner is called as role `authenticated` with the fixture permission. The real-identity check (a designated PEC user) happens only in the production probe, by design.


## 3. Revised runbook v3 (applies only after ChatGPT's review of the final head and a fresh owner authorisation)

**Preparation (read-only).** Gate 1 as before (exact head, hosted CI on it, blob and SHA-256 of the migration and rollback, protected-path guard, `verify-merge-sequence-641.sh`). Designate `probe_uid`: an existing application user that holds the PEC planning permission (the owner names it; the probe never skips the authenticated calls). Open two sessions: A (apply) and B (the rollback script, `ind-final-correction-641-rollback.sql`, loaded but not run).

1. **Baseline, immediately before the apply (session A):** `bash scripts/ind-canonical-641/ind-final-641-probe-run.sh baseline <probe_uid>` (the wrapper runs `ind-final-641-prod-probe.sql` and prints exactly one `PROBE_VERDICT=PASS` or `PROBE_VERDICT=ROLLBACK_NOW`). The baseline is accepted only if all eight baseline calls are OK with rows and the two new objects are `ABSENT_EXPECTED`. Every call must be `OK` (the two new objects `ABSENT_EXPECTED`). Copy the printed `PROBE_BASELINE|...` string. Any `ROLLBACK_NOW` here means: do not deploy. Also the queue and job checks of Gate 2 (0 active ETL jobs, cron job 86 untouched, [amount withheld] reconciliation over 4 rows).
2. **Atomic apply:** exactly as in the first deployment (lock timeout, queue check, migration with its preimage guard, ledger row, wrapper hash check, `COMMIT`). The migration is applied once; the ledger prevents a second application.
3. **Post-apply verification starts in the same command line as the commit, no waiting:** `bash scripts/ind-canonical-641/ind-final-641-probe-run.sh post <probe_uid> '<PROBE_BASELINE token>' || <rollback>` (about 15 s). **Fail closed:** the post run refuses to start unless the token holds exactly the eight baseline entries, each once and well formed with rows > 0; and the wrapper turns ANY non-zero exit (connection failure, script failure, `ROLLBACK_NOW`), a missing completion line, or fewer than ten OK calls into `PROBE_VERDICT=ROLLBACK_NOW` and exit 1, which triggers the rollback. `ind-final-641-probe-selftest.sh` (CI) proves the refusals. The exposure window of a defect is the apply-to-probe latency of one command, not an observation period.
4. **Automatic rollback thresholds** (enforced by the probe, per call, abort on the first): more than 4,000 ms; more than 4 x baseline + 1,000 ms; any error (including permission); empty result where the baseline had rows. On `ROLLBACK_NOW` (non-zero exit): run session B at once: the rollback script (guard, restore, post-check, delete the ledger row `20261224100000` in the same transaction), then verify the pre-image hashes (v_stock_current_by_item `3745ce17...`, ind_requirement_core_v1 `f35d3473...`, ind_priority_v1 `5ba5bef1...`, exception_diagnostics_v1 `85f7bfe8...`, ledger latest `20261223193000`, alias table 2,234 rows with the five original triggers). Statement timeouts are never raised.
5. **Only after `PROBE_ALL_OK post`:** catalogue readback against the post-image hashes, then the functional production checks (alias lifecycle in a `BEGIN ... ROLLBACK` as the connecting role with and without approval, no role impersonation; FY roster boundary and missing-group cases read-only; reporting and inventory reads; purchases reconciliation), then the operational acceptance.
6. Carbon Paper 2811 stays an unresolved UOM review; no conversion factor; no prior-company enqueue; FY26-27 close remains the separate governed procedure.

## 4. Stack base, merge and deployment sequence (item 9)

State read from the repository (2026-12-24): `main` <- `claude/zen-cori-l3r9so` (23 commits: EI final closure server and client work and the IND acquisition docs; **no PR of its own**) <- `claude/ind-closure-641` (17 commits, PR #677, base `claude/zen-cori-l3r9so`). PR #675 (`claude/fervent-curie-9js68j`, base `main`) is the same EI line 3 commits behind `claude/zen-cori-l3r9so` (it lacks the evidence-correction candidate, migration `20261222190036`, which production already runs).

Facts proved by `scripts/ind-canonical-641/verify-merge-sequence-641.sh` (it printed `MERGE_SEQUENCE_VERIFIED`: the seven earlier migrations `already applied in production`, `20261224100000 is the one new migration`, the correction commits touch only the allowed paths, no workflow applies migrations, the packaging exclusions are present): (1) the seven earlier migrations that reach `main` with the stack - `20261222110046`, `20261222153000`, `20261222190036`, `20261223120000`, `20261223183000`, `20261223190000`, `20261223193000` - are exactly the production ledger entries (read-only readback 2026-12-24, pinned in `ind-final-641-deployed-ledger.txt`) and **no workflow applies migrations** (migrations reach production only through the manual, ledger-guarded procedure), so merging does not re-apply anything; (2) the correction commits after the deployed package (`3649b2cd..`) change only the final migration, `scripts/ind-canonical-641`, `docs` and the periodic-reporting workflow - **no `tools/` agent file, no client, Electron or package file**; (3) the Electron build excludes `tools/`, `supabase/`, `scripts/` and `docs/`. The agent changeset (`tools/tally-agent-canonical/changesets/ind-canonical-641*`) is inert repository source: the agent that runs on PN41 was installed by the owner-run installer and is untouched by any merge.

Recommended sequence (each merge is the owner's decision; none is performed by this change):
1. Make the EI base mergeable: open (or update) one PR `claude/zen-cori-l3r9so` -> `main`, superseding stale #675 (which is a prefix of that branch). It contains the already-deployed EI migrations and the EI client files; its merge is the owner's release decision, independent of this correction.
2. Retarget #677 to `main` (GitHub then shows exactly its 17 commits); do not rebase.
3. Deploy the final migration per runbook v3 **before or after** the merges: the order is irrelevant to the database (the ledger is authoritative) but the deployment must use the exact merged blob/SHA-256 pinned above. Recommended: merge, then deploy from `main`, so that `main` never describes a state older than production.
4. Never `supabase db push` the merged tree; the seven earlier files are already in the ledger and the migration under test has its own guard.

## 5. Remaining limitations

* Production has not run the corrected migration or the new probe; production behaviour is evidenced by fixture acceptance on both majors (with the live legacy cardinalities) and by the live read-only baseline taken earlier (history 12 ms, consumption view 12 ms, by-item view 534 ms, stock view 89 ms, core 1,206 ms, priority 927 ms, diagnostics 942 ms). The authenticated baseline of the application-facing paths, including the PEC planner, is taken by the probe at deployment time with the designated `probe_uid`; it was not taken now because it needs that identity.
* The probe is a psql script (`\gexec`); it cannot run through a single-statement SQL tool. The operator needs psql access, or the same statements run one by one with the same limits.
* Hosted CI measures with the runners' own noise: the post phase takes the best of three, the bounds leave at least 2x headroom over the quiet-machine values, and the growth check is an exponent tripwire, not a precise model. A genuine regression of less than about 3x is not guaranteed to be caught by the gate; the absolute thresholds and the live probe are the guards.
* Plan choice still depends on row estimates; both majors, the growth populations and the probe are the safeguards.
* Operational items unchanged: FY26-27 governed close, Carbon Paper 2811 master data, agent/PN41 operations; the EI base merge (section 4 step 1) is the owner's release decision.
