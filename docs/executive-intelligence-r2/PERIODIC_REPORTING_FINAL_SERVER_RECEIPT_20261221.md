# Periodic Reporting — final safety and WIP server receipt (21 Dec 2026)

Scope: server only, PR #660 (`claude/fervent-sagan-lcsky1`). Issue #641 stays open. PR #659 untouched and frozen. **Nothing is deployed or merged; no production write was made.** Authority: `PERIODIC_REPORTING_FINAL_SERVER_PACKAGE_20261221.md`.

## 1. Commits
- Base: `main` `b1ed5788`, merged into the branch as `bdde6b4f`.
- `02bc609f` migration, rollback, acceptance, hook.
- `be2a914a` signed-HTTP and concurrency regression (`api.py`, `final-safety-wip-641-concurrency.py`).
- A final docs commit follows; the exact head and hosted CI run IDs are stated on the PR and in the accompanying message.
- Allowlist: one migration `20261221061721_ei_periodic_final_safety_wip_641.sql` (md5 `c0238462…`), rollback (md5 `d7d4d5bf…`), acceptance, concurrency script, one hook line in `valuation-641b-acceptance.sql`, `api.py`, docs. No client, workflow, cron, setting or existing-migration file touched. The CRLF working-tree difference of `20261220060311_…` was never staged.

## 2. Database health evidence (read-only)
- Roles `authenticator` and `authenticated`: `statement_timeout` 8 s; database default 120 s; `max_connections` 60; `work_mem` 3500 kB; `track_functions` none.
- Monthly document: 2 calls, mean 20.7 s, max 21.3 s, 47,056 temp blocks written, about 1.17 M buffer touches per call. Three-argument statement calls: mean 3.0 s, max 4.2 s, no temp spill.
- Background `material_readiness_tick` max 25.4 s, `ei_alerts_dispatch` max 15.1 s.
- The 10:55:45 IST restart followed two 57014 timeouts. **Causation is not proven; OOM is not claimed.**

## 3. S1 — admission control (implemented, fixture-proven)
- Helper `periodic_private.report_admission_v1()`: `pg_try_advisory_xact_lock(641221, 1)`, transaction-scoped, nonblocking, not keyed by user, kind or date. ACL: no PUBLIC/anon/authenticated/service_role; plpgsql, `search_path = pg_catalog, pg_temp`.
- Collision check: the month-end capture lock uses `(620636, date)`; all other advisory locks use `hashtext(...)` or single 64-bit keys. Different keyspace, test asserts it.
- Called after auth and cheap validation, before expensive work, in: `report_document_v1(text,date,jsonb)` (the two-argument overload delegates), `generate_v1`, `manufacturing_trial_v1`, and, for the section RPC, **inside `periodic_private.section_v1` after every section-level authorisation decision** (see 3a). Document rendering and the month-end capture call `section_v1` with `complete=true` and are not gated there.
- Busy: SQLSTATE `PT409`, message `REPORT_GENERATION_BUSY`, HTTP 409 body `{"code":"PT409","details":null,"hint":null,"message":"REPORT_GENERATION_BUSY"}`, no data.
- Section RPC now carries `SET statement_timeout TO '30s'` (previously none).
- No table, queue, session lock or setting change.
- Caveats: (a) PostgREST caches function settings; apply `NOTIFY pgrst, 'reload schema'` after deployment. (b) A direct SQL session is governed by its own session timeout (a function-level SET does not re-arm a running timer); HTTP enforces 30 s. (c) Resolved in 3a.

### 3a. Authorisation before admission (owner correction, 21 Dec)
`section_v1` decides every section right (lens view, KYC, plan attainment, material shortages, procurement, costing, WIP) and returns the existing `WITHHELD` or `NOT_APPLICABLE` envelope. The earlier placement in the public RPC admitted before that decision, so an authenticated caller lacking a section right could be told "busy". The gate now sits in `section_v1` immediately before the dispatch `CASE k`, applies only when `complete=false` (the public section RPC), and `section_v1` otherwise differs from the deployed definition by that single line (acceptance asserts it). Migration patches the live definition by an exactly-once anchor and aborts if the anchor is missing or does not follow the authorisation block; rollback removes exactly that line. Read-only check on production: `section_v1` md5 `7cdefcd4e1096d0ed79bb2d447347e6b`, ACL `{postgres=X/postgres}`, anchor present once, authorisation precedes it; the expected post-migration md5 is `f676a5e83fcddcc9f437598d7b01f60b`.
Signed HTTP under contention (one computation held): no token 401; no right 403 (never 409); an executive reader without finance/production/materials/alerts/KYC rights receives HTTP 200 `WITHHELD` for those sections in under 1.5 s; `sales_daily` on a daily report is `NOT_APPLICABLE`; invalid section 400/22023; the reader's authorised `sales_territory` is 409 `REPORT_GENERATION_BUSY`; after release it returns 200 data. Document, generate and trial still require the issuer right before the gate.

## 4. S2 — performance investigation (read-only; optimisation NOT implemented, scope extension proposed)
**Infrastructure first.** The database restarted at 06:32 UTC on 21 Dec for the Micro to Small upgrade. Settings now: `shared_buffers` 512 MB (was 256 MB), `effective_cache_size` 1.5 GB, `work_mem` 5 MB (was 3,500 kB), `max_connections` 60, `random_page_cost` 1.1. Heap cache hit ratio 0.979, index 0.999. Every measurement below is post-upgrade and warm. **No post-upgrade monthly report timing exists** (the 20.7 s / 47,056-temp-block statistics are pre-upgrade), so how much of that was infrastructure cannot be separated until an owner signed-in session measures it.

**Method.** Existing statistics, function definitions and one `EXPLAIN (ANALYZE, BUFFERS)` per canonical source, each run once, read-only, no setting changed. Functions that require an owner identity (`ei_production_performance`, `get_mis_production_value_summary`) were not impersonated and were not timed; their inputs were timed instead.

| Source (called by report) | Warm time | Buffers | Temp spill |
|---|---|---|---|
| `public.v_mrp_rm_by_batch` inside `periodic_private.rm_priority_lines()` → `rm_material_priority(true)` (material shortages, once per report) | **2.8 s** (view alone 1.9 s) | 176,486 hit | **4,423 blocks (35 MB) written** |
| `app_private.ei_production_issue_values` (pipeline mode; timed on 1,291 BMRs, real page ≤200, so an upper bound) | 1.6 s | 23,907 | 3,038 blocks |
| `v_batch_canonical_in_process_keyed` (pipeline) | 0.38 s | 22,332 | none |
| `get_mis_finance_ageing_summary` | 0.42 s | 3,638 | none |
| `get_mis_finished_goods_scope_analytics` | 0.34 s | 69,669 | none |
| `get_mis_inventory_scope_analytics` | 0.18 s | 5,256 | none |
| `material_readiness_serving_v1(true)` (called twice in material shortages) | 0.12 s each | 7,974 | none |
| `requirement_exceptions_v1` | 0.12 s | 8,022 | none |
| `ei_sales_cells`, one month (sales layer is called about 10 times per monthly) | 0.09 s | 2,015 | none |
| `ei_production_receipts(cutoff)` | 0.04 s | 7,996 | none |
| `ei_production_sku_operation_source` (one month) | 0.04 s | 3,092 | none |
| `purchases` (one month) | 0.07 s | 4,264 | none |

**Findings.**
1. The only spilling, multi-second consumer in the reporting path is `v_mrp_rm_by_batch` (its `issue_raw` CTE aggregates 35,767 issue lines over `v_rm_pm_issues_clean`: 1.2 to 1.4 s and 3,267 temp blocks, then an anti-join over 35,165 rows). It is the canonical RM requirement view shared with the material board and readiness refresh. `material_readiness_tick` (max 25.4 s, 8,369 temp blocks over 88 calls) and `refresh_priority_queue_snapshot` (14.3 s, 6,000 temp blocks) draw on the same source family, so background refreshes can overlap a report; that overlap is the likeliest multiplier of the two 57014 timeouts and the restart window, but **causation is not proven**.
2. Table sizes are small (receipts ledger 7 k rows, work log 23 k, sales fact 814 k). No missing-index evidence was found; the 3 to 3.5 GB marketing snapshot tables are not in the reporting path (0 scans).
3. Redundant evaluation inside the report: `material_readiness_serving_v1(true)` runs twice per material-shortages section; the monthly sales sections `sales`, `sales_mtd`, `sales_fytd` evaluate overlapping periods (current period identical to month-to-date on a monthly report). Each is cheap (about 0.1 s), so neither explains the observed 20 s.
4. The five `ei_production_performance` summary calls and the manufacturing, pipeline, filling-packing and exceptions modes could not be timed without an owner session. Their components timed above total well under 1 s each warm, so they are not suspected, but that is inference.
5. The sum of the timed isolated pieces is roughly 4 to 7 s warm. The pre-upgrade 20.7 s mean is therefore explained only by a mix of cold cache, spill on a 3.5 MB `work_mem`, and concurrent refresh jobs; the split is unmeasured.

**No optimisation was implemented.** Content, dates and freshness must not change and the only identified spill lies outside the allowlist. **The 20 s target is not demonstrated and S2 is unaccepted.** The 30 s ceiling and global admission are in place.

**Scope-extension proposal (needs your approval; nothing implemented).**
- *A. Re-measure first, no code:* one signed-in owner run of the monthly report (first and repeat) now that the instance is Small; this alone may meet 20 s because the 5 MB `work_mem` and doubled cache remove most spill.
- *B. If B is still over 20 s: `public.v_mrp_rm_by_batch` / `periodic_private.rm_priority_lines`.* Proposed change: keep the view's output byte-identical but make the issue aggregation spill-free (pre-aggregate `v_rm_pm_issues_clean` by the join keys before the unit join, and replace the anti-join with a keyed NOT EXISTS), measured by an A/B on production-shaped data. Consumers to regress: material board, `material_readiness_tick`, `refresh_priority_queue_snapshot`, `rm_material_priority`, WIP/requirement evidence, queue consumers. Exact files: a new migration replacing only the view body (not in the current allowlist) plus its acceptance fixture. Expected gain is up to about 2.5 s per report plus a faster background refresh; no content change.
- *C. Optional, only if A and B are insufficient:* a short, owner-approved window with `track_functions='pl'` (a settings change; not proposed unless necessary) to time the nested production-performance calls.

## 5. S3 — inline WIP issued material (implemented)
Additive fields in `incurred_material` for reconstructed and valid captured rows: `batch_quantity`, `batch_uom`, `quantity_basis` (`BMR_BATCH_SIZE`/`NOT_ESTABLISHED`), `quantity_reason`, `rate_per_batch_unit` (value / batch size, unrounded), `rate_unit_basis` (`ISSUED_RM_COST_PER_BMR_UNIT`), `unvalued_reason`, `unvalued_lines_by_reason`. Existing fields are unchanged; totals unchanged. Batch size is the BMR size at cutoff (earliest completed post-cutoff size correction's old size, else current), withheld for ambiguous identity, post-cutoff creation or relink, non-positive size, or missing/mismatched UOM. Value is gross recorded RM issues.

Production read-only reconciliation (Nov 2026, run 158, new logic evaluated without deployment): 88 rows, old fields identical 88/88; 37 no issue evidence; 8 output recorded; 25 valued ₹4,14,267.26; 18 partly valued ₹2,90,750.22; 20 post-cutoff lines excluded; batch quantity established 88/88 (Kg 62, Nos 18, L 8); 43 rates present, all exactly value ÷ quantity; no rate where value is null; unvalued lines 15 no resolved rate, 32 unit differs, 0 non-positive, 0 edited after cutoff. Matches the prior evidence exactly.

## 6. Regression
Local PG16 (before the final CI): parity, rollback, data-case, signed-HTTP and concurrency notices pass, then `rollback.sql`, snapshots = 3, zero public `ei_periodic_%` functions, operational fixture. Exact-head hosted PG16 and PG17 results, run IDs and the log-verified notices are recorded in section 9. Busy refusals max 0.013 s; the 30 s ceiling measured at 30.0 s (57014); cancel, disconnect and release recover. The 21 pre/post statements are byte-identical after stripping only the additive keys, and byte-identical to baseline after rollback.

## 7. Deployment readiness and guarded procedure
Not production-ready on fixture evidence; ready for approval. Migration `supabase/migrations/20261221061721_ei_periodic_final_safety_wip_641.sql`: see section 9 for the final hash. Procedure on approval:
1. Quiet window (no month-end capture, no `material_readiness_tick`/refresh running; check `pg_stat_activity`). `SET lock_timeout='3s'` for the apply session.
2. Pre-read: md5 of the 8 touched functions against the package values (section_v1 `7cdefcd4…`), ACLs, `report_admission_v1` absent.
3. Apply the migration (one transaction; the guard aborts on any pre-image difference and the section anchor check aborts if section_v1 differs).
4. `NOTIFY pgrst, 'reload schema'`.
5. Read back: md5s (section_v1 expected `f676a5e83fcddcc9f437598d7b01f60b`), ACLs unchanged, helper ACL `{postgres=X/postgres}`, `statement_timeout=30s` on the section RPC, no new table, snapshots count unchanged, zero advisory locks held.
6. November reconciliation by the read-only query: 88 rows, 25 / 18 / 37 / 8, 20 post-cutoff lines, ₹4,14,267.26 and ₹2,90,750.22, statement totals 149 rows, 18 established ₹10,07,080.27, 29 provisional ₹13,55,293.38, 14 unavailable, 9 excluded keys, no grand total.
7. Bounded smoke test by an owner session, sequential and one at a time: a daily document (expect 200), then a second request from another session while the first is held is not required in production; instead confirm a single gate acquire/release by `pg_locks` (class 641221) returning to zero. No stress test, no repeated heavy calls.
8. Rollback if any read-back differs: `scripts/periodic-reporting/final-safety-wip-641-rollback.sql` (asserts md5 restoration of all 8 functions and removal of the helper); then `NOTIFY pgrst, 'reload schema'`.

## 8. Client contract
Busy: HTTP 409 `{"code":"PT409","message":"REPORT_GENERATION_BUSY"}`; show "Another report is being generated, retry shortly"; no automatic retry loop. A section the user may not see returns 200 `WITHHELD` even while the system is busy. New `incurred_material` fields are additive; older clients ignore them.

## 9. Final migration and exact-head regression
- Migration `supabase/migrations/20261221061721_ei_periodic_final_safety_wip_641.sql`: md5 `adaaaa5d3dff03deaa3d363d9a8ba85e`, sha256 `025c141b800411cf421aaa0e2302cff69b16859fe5aaa6abdcd42d723d50466d`. Rollback `final-safety-wip-641-rollback.sql` md5 `eb53717be5cdf9cfbd04039c641a5c42`.
- Code head `a1f73470` (last code change) and documentation head `4fc61650`: hosted CI green on both. Periodic reporting server acceptance run 50747051418 (`a1f73470`) and 50747173827 (`4fc61650`); SASV inventory readiness runs 50747051234 and 50747173821; `explorer-chromium` and the Netlify checks passed.
- Hosted logs read for jobs `isolated (16)` (156595535385, PostgreSQL 16.16) and `isolated (17)` (156595535599, PostgreSQL 17.12) at `4fc61650`: `FINAL_SAFETY_WIP_641_PARITY_PASS`, `_ROLLBACK_PASS`, `_PASS` (twice each: standalone and in the savepoint chain), `_SIGNED_HTTP_PASS`, `_CONCURRENCY_PASS` once each, plus every earlier notice (`FINAL_SERVER_641_*`, `VALUATION_641B_SERVER_PASS`, material priority and requirement-exception signed HTTP). Busy refusals max 0.011 s on both versions; ceiling enforced at 30.0 s and gate released. The `ERROR` lines in the logs are the expected server-side messages of the negative tests (busy, cancel, statement timeout, invalid parameter).
- The three previously applied migrations and the protected CRLF-discrepancy migration are untouched; valuation totals are unchanged (parity tests).

## 10. Production deployment receipt (21 Dec 2026, owner-authorised)
**Authority:** owner approval of migration md5 `adaaaa5d3dff03deaa3d363d9a8ba85e` / sha256 `025c141b…466d` at accepted PR #660 head `41903c11`; Option A approved. PR #660 is **not merged**; PR #659 untouched; issue #641 open; no Electron release; the CRLF discrepancy and the three earlier migrations untouched.

**Pre-deployment (07:41 UTC, 13:11 IST):** database up since 06:32:42 UTC (Small instance), 0 other active sessions, 0 advisory locks, no helper present, `periodic_private.snapshots` 0 rows. The ten touched or dependent functions matched the package pre-image md5s and ACLs exactly. Ledger last entries `20261221120000/120100` belong to an unrelated module. Cron: 51 jobs listed; none is a periodic capture within the window (`ei_periodic_month_end_capture` runs 18:31–18:41 UTC).

**Applied:** ledger `20261221074459 ei_periodic_final_safety_wip_641` (apply_migration; the file's content, one transaction; the guard and the section anchor checks passed). PostgREST `NOTIFY pgrst, 'reload schema'` sent.

**Catalog read-back (exact equality with the reference definitions produced by the same migration on the PG16 fixture at the hook point):**

| Function | md5 after | Pre-image md5 |
|---|---|---|
| `ei_periodic_generate_v1(text,date)` | `e6198ee756d7a0dcbf2b1943954ef476` | `6736364a…` |
| `ei_periodic_report_document_v1(text,date,jsonb)` | `0c14dbe32c87da3912b8e0740bf8da38` | `d0d8e5a6…` |
| `ei_periodic_report_document_v1(text,date)` | `b3f2d5759b848a9fd1c33d5cb99b67c6` (unchanged) | same |
| `ei_periodic_report_section_v1` | `74f832df7ebedac64a96fcbddcf9d5a7` | `972b84a6…` |
| `ei_periodic_manufacturing_trial_v1(jsonb)` | `c535bc9da3acf7fc82c27e4d2488a12e` | `4a674322…` |
| `periodic_private.section_v1` | `f676a5e83fcddcc9f437598d7b01f60b` (as predicted) | `7cdefcd4…` |
| `periodic_private.departmental_statement` | `7543c955f60ef49c014377d19668a145` | `7af3d042…` |
| `periodic_private.dept_wip_partial_rows` | `be33f0331c0bd945a587dc0070f33463` | `14dea130…` |
| `periodic_private.report_admission_v1` | `afda24bcc08c2b4dc516c45c4c0c6ea3` (new) | none |
| `render`, `dept_valuation_overlay` | `223ffe30…`, `6398c136…` (unchanged) | same |

ACLs unchanged (public RPCs `authenticated` as before, the legacy generate and the section RPC keep `service_role`; private functions `postgres` only). Helper ACL `{postgres=X/postgres}`; `authenticated`, `anon`, `service_role` have no EXECUTE; `anon` has no EXECUTE on the public document RPC. Security mode, volatility, `search_path`, `statement_timeout=30s`, `TimeZone` and `DateStyle` settings as designed. No new table (`periodic_private` still 2 tables), `snapshots` still 0 rows, 0 advisory locks held after the read-back.

**November reconciliation (deployed `departmental_statement('2026-11-30')`, run 158 draft):** 149 detail rows (88 WIP, 50 FG bulk, 11 bottled); established ₹10,07,080.27 and provisional ₹13,55,293.38 (both exactly as before); 14 unavailable lines; 9 excluded negative keys; no grand total (`total_state` INCOMPLETE, `statement_total` null, all stage totals null, `wip_estimate_included` false). WIP issued material: 25 fully valued ₹4,14,267.26, 18 partly valued ₹2,90,750.22, 37 no issue evidence, 8 output recorded, 20 post-cutoff lines excluded. **Batch quantity established for 88 of 88** (Kg 62, Nos 18, L 8); 43 rates present and every one equals value divided by the BMR batch quantity exactly; no rate where value is absent. FG bulk and bottled totals and valuation are unchanged.

**Bounded smoke test:** one transaction acquired the gate twice (re-entrant) and held exactly one advisory lock (class 641221, object 1, sub-id 2); a following session saw 0 locks (released at transaction end). No stress or repeated heavy call was made; the busy path is proven by the PG16 and PG17 HTTP concurrency tests, not by a production contention run.

**Database health baseline before Option A (07:45:43 UTC):** `temp_files` 183, `temp_bytes` 889,472,096 (cumulative), deadlocks 0, backends 7, cache hit 99.578 %, 0 other active sessions, no restart since 06:32:42 UTC. Last pre-upgrade statistics for the monthly document statement: mean 20,658 ms, 47,056 temp blocks written (2 calls).

### Option A — controlled monthly run (needs an owner session; not performed by Claude)
Steps for the owner: (1) confirm no one else is generating a report and no import or month-end job is running; (2) sign in as the executive issuer on the production client; (3) open Periodic Reports, choose **Monthly**, period end **30 Nov 2026**, press Generate **once** and do not open a second tab or retry; (4) record from the browser network panel the request `rpc/ei_periodic_report_document_v1` status and total time (a 409 means another generation was running: wait and try once more); (5) after it completes, repeat once for the repeat-run timing; (6) tell Claude the two timings so the database side (temp bytes, temp files, statement mean, health, any restart) is read back and compared with the baseline above.
Decision rule: under 20 s on both runs with unchanged health, defer invasive optimisation until the full authenticated 24 + 8 matrix; over 20 s, investigate and prepare the `v_mrp_rm_by_batch` proposal (PEQ, material readiness and all consumers) without implementing it; stop at any timeout, restart or health deterioration.

## 11. Final server contract for the client implementation
- **Busy:** HTTP 409, body `{"code":"PT409","details":null,"hint":null,"message":"REPORT_GENERATION_BUSY"}`, no data, returned in milliseconds on `ei_periodic_report_document_v1` (both overloads), `ei_periodic_generate_v1`, `ei_periodic_manufacturing_trial_v1` and `ei_periodic_report_section_v1`. Show "Another report is being generated; try again shortly"; offer a manual retry and no automatic loop. A 409 never accompanies a permission failure: callers without the right receive 401/403, and a section the user may not see returns 200 with `status: "WITHHELD"` even when the system is busy.
- **Ceiling:** every heavy RPC is bounded at 30 s (SQLSTATE 57014, HTTP 500/503 class); treat as "report took too long" and do not retry automatically.
- **WIP rows** (statement, `rows[]` with `stage: "WIP"`): legacy fields (`quantity`, `rate`, `value_exact`, `estimated_value`, `unvalued_reason`) are unchanged and still null for historical WIP. The inline issued-material evidence is `row.incurred_material` with: `state` (`VALUED_LOWER_BOUND` | `PARTLY_VALUED_LOWER_BOUND` | `NO_ISSUE_EVIDENCE` | `OUTPUT_ALREADY_RECORDED_NOT_SEPARABLE`), `value` (gross recorded RM issues, may be null), `value_class` (`PROVISIONAL`), `issue_lines`, `valued_lines`, `unvalued_lines`, `batch_quantity`, `batch_uom`, `quantity_basis` (`BMR_BATCH_SIZE` | `NOT_ESTABLISHED`), `quantity_reason`, `rate_per_batch_unit` (value / batch_quantity, unrounded; null unless quantity, issues and value all exist and output is not recorded), `rate_unit_basis` (`ISSUED_RM_COST_PER_BMR_UNIT`), `unvalued_reason`, `unvalued_lines_by_reason`, `issue_lines_after_cutoff_excluded`. Client column mapping (Section 6 of the package): status text "Issued cost" for `VALUED_LOWER_BOUND`, "Partial cost" for `PARTLY_VALUED_LOWER_BOUND`, "Cost unavailable" otherwise; display `rate_per_batch_unit` per `batch_uom` only where present.
- **Totals:** unchanged and never include issued material (`in_statement_totals` false); `valuation_totals.wip_incurred_material` carries the reconciliation counts and sums (now also for valid captured WIP). `historical_wip_evidence.incurred_material_summary` gains `batch_quantity_established` and `batch_quantity_not_established`.
- **Compatibility:** the deployed client ignores the new fields; no field was renamed, removed or repurposed.

## 12. Option A — owner acceptance and database-side correlation (21 Dec 2026)
**Owner observation (production, Small instance, Monthly Executive Report, November 2026):** first generation 15 s, repeat 13 s, both successful, average 14 s, timed end to end by the owner. Both meet the 20 s preliminary target.

**Database-side correlation (read-only, no heavy query; the two statistics and two log queries ran once):**
| Check | Result |
|---|---|
| Request log (API gateway, 07:45–08:20 UTC) | Five `POST /rest/v1/rpc/ei_periodic_report_document_v1` between 07:57 and 08:16 UTC, **all HTTP 200**; no 409, no 5xx, no 57014. The owner's two runs are among them; the other three are not attributed (they may be earlier attempts or other report kinds), so per-run attribution is by the owner's timing, not by statement counts. |
| Statement statistics (report document statement) | Before the window: 2 calls, mean 20,658 ms, max 21,330 ms, 47,056 temp blocks. Now: 7 calls, mean 16,370 ms, **min 11,566 ms**, max 21,330 ms (the old maximum, not a new one). The five new calls average 14,655 ms and 19,115 temp blocks (about 149 MB) each, 1.10 M buffer touches each. |
| Temporary disk | `pg_stat_database` temp: 889,472,096 bytes / 183 files at 07:45:43 UTC; 1,585,090,831 bytes / 280 files at 08:19:18 UTC (about 696 MB in 35 minutes, including all background activity). Spill per report is unchanged in kind: **the monthly report still writes about 150 MB of temporary files per generation**, now without a timeout. This is recorded as the measured residual, not an incident. |
| PostgreSQL log (07:45–08:20 UTC) | No FATAL, PANIC or timeout. Two ERROR lines at 08:06 UTC, `permission denied for table user_presence`, from an unrelated module (presence), not the reporting path. |
| Restart | `pg_postmaster_start_time` still 06:32:42 UTC (the planned compute change); no restart during or after Option A. |
| Concurrency guard | 0 advisory locks held, 0 lock waiters, 0 other active sessions after the runs; the gate released correctly. No contention (no 409) was observed. |
| Health | Deadlocks 0; cache hit 99.63 % (99.58 % before); backends 9 (7 before); `snapshots` 0 rows; no new table. |

**Acceptance:** Option A is **accepted**. Database-side checks pass: no timeout, no unexpected contention, no restart, no health deterioration. Invasive upstream optimisation, including any change to `v_mrp_rm_by_batch`, is **deferred**; no shared upstream function was modified. The measured residual (about 150 MB temporary spill per monthly generation and a 12 to 21 s database time range) remains documented for the full authenticated matrix.

**Still outstanding (acceptance requirement, not closed):** the full 24 + 8 authenticated performance matrix, to be run in bounded sessions during final client acceptance. Re-open the `v_mrp_rm_by_batch` proposal (section 4, option B) only if that matrix shows a report over 20 s, a timeout, a restart or health deterioration.

## 13. Closure: PR #660 merge readiness and migration reconciliation
- **PR #660** head and exact-head CI: recorded in the closing message and on the PR; the docs-only commits after `a1f73470` (the last code change) do not touch executable files. All prior heads (`a1f73470`, `4fc61650`, `41903c11`, `98cd6fb3`) were green on PG16 and PG17 acceptance, signed HTTP, concurrency, timeout and rollback.
- **Deployed-migration reconciliation:** repository `20261221061721_ei_periodic_final_safety_wip_641.sql` (md5 `adaaaa5d…`, sha256 `025c141b…`) equals the content applied as ledger `20261221074459` (the Supabase ledger records its own apply timestamp; the same repository-to-ledger version offset exists for the three earlier server migrations). Every touched function md5 was read back equal to the reference (section 10). The three earlier migrations and the CRLF discrepancy are untouched and unreconciled by this work.
- **Merge:** not performed. PR #660 contains only server artefacts that are already in production (migration, rollback, acceptance, concurrency test, docs) and awaits explicit merge approval.

## 14. Server-to-client handoff for the remaining PR #659 corrections
PR #659 stays untouched until the consolidated final client package is issued. The server contract is final (section 11). Client work to be specified in that package, in order:
1. **Statement (ten columns, No. serial):** WIP rows render the inline evidence: Status from `incurred_material.state` ("Issued cost" for `VALUED_LOWER_BOUND`, "Partial cost" for `PARTLY_VALUED_LOWER_BOUND`, "Cost unavailable" for `NO_ISSUE_EVIDENCE` and `OUTPUT_ALREADY_RECORDED_NOT_SEPARABLE`); Quantity and UOM from `batch_quantity` and `batch_uom` (the BMR batch size, the nominal quantity) when `quantity_basis` is `BMR_BATCH_SIZE`; Rate from `rate_per_batch_unit` (draft rate noted when `rate_basis` starts with `DRAFT_RUN`); Value from `incurred_material.value` (provisional, never added to a stage total or a grand total); Remarks use `unvalued_reason` and the reason maps in section 11. WIP cost subtotal shown separately and explicitly outside totals; stage subtotals follow each stage; no grand total while any stage is incomplete.
2. **Notes:** "WIP quantities are BMR batch sizes; values reflect recorded raw-material issues, not remaining stock or full manufacturing cost." and "Provisional rates await Finance approval; unavailable figures are blank." and, where `excluded_exception_keys` > 0, "N bottled stock balances are excluded pending reconciliation." Counts from `valuation_totals.wip_incurred_material` and `historical_wip_evidence.incurred_material_summary`.
3. **Footer:** the verified signed-in exporter display name and export date and time in IST only; no source token or administrative paragraph; safe verified fallback required if the profile is unavailable.
4. **Exports and requests:** PDF and CSV exact row parity including source decimals for all seven selections; no statement PNG; management report screen, PDF and PNG from one response with no extra fetch at export; no simultaneous client requests; friendly handling of 409 `REPORT_GENERATION_BUSY` (manual retry only) and of a 30 s timeout.
5. **Process:** new exact-blob approvals and a cache token for changed protected paths; owner phone acceptance; explicit merge approval; production signed-in acceptance including the 24 + 8 matrix in bounded sessions.

## 15. Merge and server closure (21 Dec 2026)
- PR #660 squash-merged to `main` at `cfb626d2297fb924e666e1ddda833978fca2f4b9`, pinned to the accepted head `97f65062e677f661216fa21c8ee00a63b3a553ce` (CI green on that head, mergeable clean). Owner approval given in writing for that exact head.
- Production reconciliation (read-only, at merge): ledger holds `20261220144144`, `20261220144933`, `20261220151237` and `20261221074459 ei_periodic_final_safety_wip_641`; `report_admission_v1` md5 `afda24bcc08c2b4dc516c45c4c0c6ea3`. The merged migration blob has MD5 `adaaaa5d3dff03deaa3d363d9a8ba85e` and SHA256 `025c141b…0466d`, equal to the applied package. No migration was reapplied. The CRLF discrepancy on `20261220060311_ei_periodic_final_operational_641.sql` is preserved (file unchanged on main).
- Server implementation and preliminary production acceptance (Option A) are recorded as complete.
- Deferred: upstream optimisation (`v_mrp_rm_by_batch`), subject to the final 24 + 8 matrix and subsequent monitoring. Reopen only on over 20 s, a timeout, a restart or a health deterioration.
- Monitored consideration: monthly report still spills about 150 MB of temporary disk per generation; watch temp-file volume and report latency during operations.
- Separate maintenance item (not part of this workflow): two `permission denied for table user_presence` errors in the PostgreSQL log at 08:06 UTC on 21 Dec 2026, unrelated to reporting; investigate separately.
- Remaining: full 24 + 8 authenticated matrix in bounded sessions during final client acceptance; consolidated final client package for PR #659 (open, untouched, head `369b51e9`); issue #641 stays open; no Electron release.
