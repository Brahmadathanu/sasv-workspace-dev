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
- Called after auth and cheap validation, before expensive work, in: `report_document_v1(text,date,jsonb)` (the two-argument overload delegates), `generate_v1`, `report_section_v1`, `manufacturing_trial_v1`. Nested private functions take no lock.
- Busy: SQLSTATE `PT409`, message `REPORT_GENERATION_BUSY`, HTTP 409 body `{"code":"PT409","details":null,"hint":null,"message":"REPORT_GENERATION_BUSY"}`, no data.
- Section RPC now carries `SET statement_timeout TO '30s'` (previously none).
- No table, queue, session lock or setting change.
- Caveats: (a) PostgREST caches function settings; apply `NOTIFY pgrst, 'reload schema'` after deployment. (b) A direct SQL session is governed by its own session timeout (a function-level SET does not re-arm a running timer); HTTP enforces 30 s. (c) Under contention an authenticated caller who lacks the section right can receive the 409 on the section RPC; it carries no data. Unauthorised callers get 401/403 before the gate.

## 4. S2 — optimisation (NOT accepted)
- Measured, isolated: assembly of a 30-section 7.8 MB payload (`render`/`section_v1` layer) takes about 60 ms with no spill; a loop alternative was slower. No change was made to `render` or `section_v1` (md5 unchanged); no speculative change was invented.
- The cost lies in upstream canonical functions invoked by `section_v1` (production performance modes, `get_mis_*`, material readiness/priority, sales), which are outside the allowlist, and `track_functions` is off, so per-source production timing is unavailable and fixtures stub those sources.
- **The 20 s target is not demonstrated; the 30 s ceiling is enforced; S2 is unaccepted.** Proposal needing owner approval: a source-level review of the production-performance path, and optionally temporary `track_functions='pl'` for a read-only measurement window. The gate removes concurrent load, the likely multiplier of the observed timeouts.
- The signed-in 24 + 8 performance matrix remains pending an owner session.

## 5. S3 — inline WIP issued material (implemented)
Additive fields in `incurred_material` for reconstructed and valid captured rows: `batch_quantity`, `batch_uom`, `quantity_basis` (`BMR_BATCH_SIZE`/`NOT_ESTABLISHED`), `quantity_reason`, `rate_per_batch_unit` (value / batch size, unrounded), `rate_unit_basis` (`ISSUED_RM_COST_PER_BMR_UNIT`), `unvalued_reason`, `unvalued_lines_by_reason`. Existing fields are unchanged; totals unchanged. Batch size is the BMR size at cutoff (earliest completed post-cutoff size correction's old size, else current), withheld for ambiguous identity, post-cutoff creation or relink, non-positive size, or missing/mismatched UOM. Value is gross recorded RM issues.

Production read-only reconciliation (Nov 2026, run 158, new logic evaluated without deployment): 88 rows, old fields identical 88/88; 37 no issue evidence; 8 output recorded; 25 valued ₹4,14,267.26; 18 partly valued ₹2,90,750.22; 20 post-cutoff lines excluded; batch quantity established 88/88 (Kg 62, Nos 18, L 8); 43 rates present, all exactly value ÷ quantity; no rate where value is null; unvalued lines 15 no resolved rate, 32 unit differs, 0 non-positive, 0 edited after cutoff. Matches the prior evidence exactly.

## 6. Regression (local PG16 only)
`FINAL_SAFETY_WIP_641_PARITY_PASS`, `_ROLLBACK_PASS`, `_PASS`, `_SIGNED_HTTP_PASS`, `_CONCURRENCY_PASS`, plus all prior notices, then workflow tail: `rollback.sql`, snapshots = 3, zero public `ei_periodic_%` functions, operational fixture pass. Busy refusals max 0.012 s over 12 cases and an 8-thread burst; cancel, disconnect and release recover; 30 s ceiling measured at 30.0 s (57014). The 21 pre/post statements are byte-identical after stripping only the additive keys, and byte-identical to baseline after rollback. **PG17 has not been run locally; it is proven only by hosted CI.**

## 7. Deployment readiness
Not production-ready on fixture evidence alone. Plan on approval: quiet window; apply the migration; `NOTIFY pgrst, 'reload schema'`; read back md5s, ACLs, helper config, no new tables; one sequential 409/200 smoke test by an owner session; rollback script (asserts md5 equality with the pre-image). Outstanding: S2 target, 24 + 8 matrix, consumables ETL, IND evidence, December capture, job 85 trend.

## 8. Client contract
Busy: HTTP 409 `REPORT_GENERATION_BUSY` — show "Another report is being generated, retry shortly"; do not auto-retry in a loop. New `incurred_material` fields are additive; older clients ignore them. Statement totals and stage statuses are unchanged.
