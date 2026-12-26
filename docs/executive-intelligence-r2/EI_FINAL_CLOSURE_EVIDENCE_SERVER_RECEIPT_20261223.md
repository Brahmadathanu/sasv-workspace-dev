# EI final closure evidence correction — server completion receipt (#641)

> **Confidentiality note (26 December 2026):** live business figures and names tied to them have been withheld from this public copy. Technical decisions, pins, migration identifiers and outstanding work are unchanged. The originals are held privately by the owner.

Status: **server candidate complete and tested on disposable databases. Not applied to production.** No client change, no release.
PR #675 and issue #641 stay open. Package: `EI_FINAL_CLOSURE_EVIDENCE_CORRECTION_PROPOSAL_20261223.md` (owner amendment takes precedence).

## Branch and pins

| Item | Value |
|---|---|
| Server candidate branch | `claude/zen-cori-l3r9so` |
| Based on (PR #675 head, unchanged) | `d603aa0c754461967613a0fdd1b621a734155f5e` |
| Approved package commit | `93475dec84905c2befd772545c81add7d1af214c` |
| Migration | `supabase/migrations/20261222190036_ei_final_closure_evidence_correction_641.sql` (created with `supabase migration new`) |
| Migration SHA-256 | `49dc9f100f3c8e01e6c5dd6cbc6dce7efb65e85e6e12949d1add0426a580e2bd` |
| Rollback SHA-256 | `3df30ea9edefd6db986d910f566767e29ba57643d2d5528652f46cad16ccf517` |

## Changed files

- `supabase/migrations/20261222190036_ei_final_closure_evidence_correction_641.sql` (new)
- `scripts/periodic-reporting/ei-final-closure-evidence-641-acceptance.sql` (new)
- `scripts/periodic-reporting/ei-final-closure-evidence-641-rollback.sql` (new)
- `scripts/periodic-reporting/ei-final-closure-evidence-641-gate-parity.mjs` (new)
- `scripts/periodic-reporting/prepared/pec-s5-planner-preimage.sql` (new; fixture copy of the deployed planner)
- `scripts/periodic-reporting/valuation-641b-acceptance.sql` (one include line)
- `.github/workflows/periodic-reporting.yml` (two trigger paths, one parity step)
- this receipt and the package document

No applied migration, client file, PEQ file, permission, RLS policy, cron job, admission limit or timeout was changed.

## What the server now does

1. **Production queue gates.** `material_shortages` gains `queue_gate_summary` (`PEQ_GATE_SUMMARY_V1`): queue batches, assessed and unassessed,
   blocked / clear / receiving / not applicable / evidence review per gate, RM-only / PM-only / both / either, the PEQ lens counts, refresh times and a
   source revision. `blocker_evidence` and its material ranking use the same queue snapshot and the same gate reading. "Evidence review" is no longer
   counted as blocked in `blocker_evidence`, `active_queue_coverage` (new `evidence_review_batches`) or the pipeline rows. PEQ itself is unchanged.
   The ranking population is now the whole queue snapshot, not its intersection with the active pipeline.
2. **On-screen diagnostics.** New section `exception_diagnostics` of the existing `ei_periodic_report_section_v1` (`EI_EXCEPTION_DIAGNOSTICS_V1`,
   `audience: ON_SCREEN_ONLY`): grouped items with batch or stock key, stage, assessment revision/date, remedy, navigation module (only when the reader
   holds it) and responsibility where established. Documents, PDF and infographics do not call or render it. Batch groups need the same queue and MRP
   access as `material_shortages`; indirect-material groups need materials access. Interpretation to confirm in the client step: this feeds the
   on-screen Exceptions card of Executive Intelligence periodic reporting.
3. **Indirect materials.** The PEC S5 IND calculation moved into `app_private.ind_requirement_core_v1`, used by PEC and by EI.
   `material_shortages` gains `ind_requirement_priority` (`IND_REQUIREMENT_PRIORITY_V1`): one IND category, current IST calendar month, ranked by lowest
   cover of the month's demand by stock plus open indent. No extra IND or PEC permission.
4. **Material assessment contract.** Evidence is read once per request. `requirement_exceptions` keeps `state` and adds `assessment_state`
   (`CURRENT` / `STALE` / `NOT_ESTABLISHED` / `CONFLICT`), `run_id`, `assessment_date`, `identity_reconciled` and
   `evidence_limitation: PLANNING_EVIDENCE_ONLY`. A conflict returns no counts.

### Deliberate PEC behaviour changes

- Fuel consumption now counts in IND history.
- In the plan-plus-consumption method, an item with fewer than 12 observed months **and** no complete plan goes to `IND_DEMAND_SOURCE_REVIEW`
  (previously eligible on an understated average). A month is observed only if its row was written after the month ended.
- Everything else is identical, including the plan-only method, output keys, the plan signature and the PR writer. With today's production data
  (no IND plans, no consumption in the trailing 12 months) PEC shows the same result before and after.

## Test results

| Check | PostgreSQL 16.16 | PostgreSQL 17.12 |
|---|---|---|
| Full periodic SQL chain, including the new acceptance | pass | pass |
| New migration applied with its unmodified preimage guard (hashes equal to production) | pass | pass |
| `EI_EVIDENCE_641_PEC_PARITY_PASS`, `_REPORT_PASS`, `_ACL_PASS`, `_API_ROLE_PASS`, `_ROLLBACK_PASS` | pass | pass |
| Queue gate parity with `peq-gate-state.js` (906 combinations) | pass | pass |
| Existing signed-HTTP checks (`api.py`) | pass | pass |
| Existing #641 traded-product and origin-split harnesses, with signed HTTP | pass | pass |

The protected-path, migration line-ending, PEC JIT route and fresh-install guard tests pass. Hosted CI has not run: the workflow triggers only on
pull requests and none was opened for this branch. PostgreSQL 17 was run from the `@embedded-postgres` binaries, not the `postgres:17` image.

Not covered:

- The new section and the new PEC path are tested as the `authenticated` role inside SQL, not over signed HTTP.
- The PEC S5 writer fixtures in `docs/procurement-execution/` need a production-shaped database and were not run. The writer is unchanged; its input
  (the review rows and signature) is covered by the parity assertions on a minimal fixture.
- End-to-end production timing of the new sections is not measurable before deployment. The production views the IND calculation reads took about
  1.0 s in one `EXPLAIN ANALYZE` (about 0.5 s in the consumption history view), against the unchanged 30 s limit.

## Actual data coverage (production, read-only, 22 December 2026)

| Source | State |
|---|---|
| Queue snapshot, December | [withheld] batches. Canonical: RM blocked [withheld], PM blocked [withheld], both [withheld], either [withheld]. The earlier legacy flags gave RM [withheld], PM [withheld]. These move with each refresh. |
| Active pipeline | [withheld] batches |
| Batch material evidence | run 58, 371/371 reconciled, stale after midnight |
| IND items | 73 active (5 fuel); no operator plans; no IND minimum order quantities |
| IND consumption | observed months: April–August 2025 only. September 2025 – March [withheld] rows were captured before those months ended. **0 of the trailing 12 months** (December 2025 – November 2026) |
| Consumables stock | latest 12 December 2026 (stale) |
| Fuel stock | latest 22 December 2026 (current) |

**Expected after deployment, before the data is repaired:** IND priority reads "not available"; the on-screen diagnostics list the 12 missing months
and the stale consumables stock. This is intended. IND ranking is not operational until the items below are done.

## External dependencies (agent machine; owner or operator action)

The Tally agent code is not in this repository, and nothing was run or written on its behalf.

1. **Consumables stock.** Snapshot jobs report done daily, but stored data stops at 12 December. Every consumables raw chunk since at least
   14 December is 35 bytes, consistent with an empty export (content not read). On the agent machine check
   `D:\tally-agent\config\requests\consumables_stock_and_rate_request.xml`, the company (`SASV 2026-2027`) and the stock group, then run one manual
   fetch. The agent's validator should reject an empty payload instead of accepting it.
2. **Monthly consumption.** The only load is a one-off of 10 September 2025. `enqueue_consumables_monthly_jobs` exists but nothing schedules it.
   Import each closed month from December 2025 onwards (December 2025 – March 2026 from the previous financial year's company), then schedule the
   monthly run. The import must set `inserted_at = now()` when it updates an existing row, or the month stays unobserved.
3. **Plans (alternative or complement).** An item with a complete operator plan for the month is assessable without 12 months of history.

## Controlled production deployment plan

Requires independent review and explicit production approval.

1. Confirm no newer migration is applied and no periodic report function has changed (the guard also enforces the six preimage hashes).
2. Apply the single migration with the Supabase CLI so the version `20261222190036` is kept, in one transaction, outside report hours. It creates
   private functions, patches `section_v1` and the PEC planner, replaces `active_queue_coverage` and records the three prior definitions.
3. Read back: function hashes and grants; `queue_gate_summary` against the PEQ screen; `ind_requirement_priority` and `exception_diagnostics` as an
   authorised user; a PEC IND review before and after; one weekly document to confirm no diagnostic content.
4. Rollback if needed: `psql -1 -v ON_ERROR_STOP=1 -f scripts/periodic-reporting/ei-final-closure-evidence-641-rollback.sql`.
5. No forced refresh, backfill or data change is part of this deployment.

## Still open

Client corrections (bind `queue_gate_summary`, `assessment_state`, `ind_requirement_priority` and `exception_diagnostics`; accept
`PLANNING_EVIDENCE_ONLY`), external data recovery, production approval, and the Electron release.


## Checkpoint — 23 December 2026: IND source canonicalization and agent cutover

**Owner-confirmed:** on the agent PC the request template is now renamed to `D:\tally-agent\config\requests\ind_stock_and_rate_request.xml`; its STOCKGROUPNAME is exactly `INDIRECT MATERIALS AND UTILITIES` (literal AND). The old active request template is not to be retained in parallel. Tally `FUEL` remains a separate extraction group, but both groups are IND for the ERP, PEC and EI. Finished goods are out of scope. Owner reports no scheduled extraction is in progress; recheck active/queued jobs before cutover. No agent job was enqueued or production DB modified by this review.

### Agent review (actual supplied source)
Reviewed agent.py v5.13, tally_fetch_generic.py, fetch_xml_guard.py, tally_source_validate.py, parse_consumables_stock_snapshot.py, parse_fuel_stock_snapshot.py and parse_item_monthly_consumption.py. External agent files are not in this repository; never copy credentials or local environment into the repo.
- Fetcher resolves the template dynamically, guard forwards request_path/save_key/tokens; new filename resolves to stock_dsp because of stock_and_rate. No filename-specific fetcher/guard change needed for rename itself.
- Reproduced with the supplied validator: a synthetic empty ENVELOPE is accepted as VALID_EMPTY_STOCK_DSP, authoritative persistence allowed; an explicit zero-quantity item is also accepted. The latter must remain valid; the former must not publish as a complete IND Stock Summary. Validate recognized item + closing stock structure, not merely file size or DSPACCNAME count. Scope strict nonempty behavior to expected nonempty source; preserve legitimate empty reports in unrelated pipelines.
- Both stock parsers delete date rows before inserting batches through separate calls; a zero-row parse deletes data and returns success, and an insert failure can leave a partial snapshot. Numeric blanks/unparseable values currently become zero; last positive rate and quantity summation need reconciliation against source scope. Validate first, publish atomically per date/source scope, preserve prior data on failure, retain explicit zero and negative quantities, unknown rates/quantities distinct, use canonical item/UOM mapping and provenance.
- Agent imports parse_consumables_stock_snapshot.parse_and_load_consumables_snapshot and parse_item_monthly_consumption.parse_and_load_consumables_monthly, recognizes PARSE_CONSUMABLES_STOCK_SNAPSHOT and PARSE_CONSUMABLES_MONTHLY in the dependency list and dispatcher. Canonicalize these in a coordinated agent/DB release, not by renaming Python file alone. Proposed module/function: parse_ind_stock_snapshot.py / parse_and_load_ind_snapshot; monthly function: parse_and_load_ind_monthly. Proposed job types PARSE_IND_STOCK_SNAPSHOT and PARSE_IND_MONTHLY; ensure the FUEL extraction remains distinguishable by source identity and does not delete the other source's records.
- Monthly parser synthesizes all twelve FY rows, treating omitted months and missing numeric data as zero, and deletes before insert. Fix to import only verifiably observed closed months, distinguish observed zero from absent, preserve other months, reject malformed/incomplete source, capture actual coverage and UOM, and atomically upsert with genuine refreshed inserted_at. No fabricated future, partial-month or historical zero records.
- Fetcher ALWAYS_CHUNK=True (31-day windows) for generic exports. Do not sum closing positions across time chunks; verify download_legacy_or_chunk behavior for date-specific snapshots and monthly reports. Need supplied storage_utils.py and item_monthly_summary_request.xml before signing off the request/parse contract. Test from/to token substitution and raw chunk selection; select exact fresh run, avoid stale/mixed chunks and sanitized filename collisions.

### Database dependency inventory (read-only production)
Exact old stock request path appears in public.build_preset_jobs(text,jsonb) and public.enqueue_daily_consumables_snapshot_jobs(date,text). Both must switch together; old raw key is raw/<date>/consumables_stock_and_rate.xml. Other references to old job kinds or tables include public.compute_idempotency_key, public.rpc_enqueue_job, public.enqueue_all_daily_heavy, public.enqueue_all_daily_light, public.rpc_run_master_aggregator, public.enqueue_consumables_monthly_jobs, public.get_mis_inventory_scope_analytics, public.proc_pec_s5_unified_plan, app_private.ei_alerts_reporting_signals. Inventory all view dependencies, ETL guards/triggers, cron callers, preset/job picker, permissions, indexes and candidate migration references before alteration. Previous query found [withheld] historical done jobs referencing the old template and no pending jobs at that time; preserve historical jobs and raw objects as provenance, not active routes.
Monthly enqueuer currently takes latest fuel/consumables snapshot names, labels them RM Consumable/PLM Consumable, uses punctuation-stripped item names in storage keys and requests the entire FY even for a current partial FY. Use canonical IND item identity and collision-safe keys, both source groups, explicit closed-period coverage and company boundaries. Reconcile trailing closed months Dec 2025–Nov 2026, with Dec–Mar fetched from the verified FY25–26 company and Apr–Nov from FY26–27; schedule future closed-month acquisition only after bounded reconciliation.
Last independently checked stock: 12 Dec 2026 other IND source, 64 records (59 zero quantity); 23 Dec fuel, 6 records. This does not mean zero-qty items are errors.

### Delivery order / current gate
1. Owner local XML rename and exact group correction: DONE (owner reported).
2. Agent source review and DB dependency scouting: DONE for supplied files; storage_utils.py and monthly XML still needed. Do not execute old enqueuer or enqueue against renamed template until compatible release ready.
3. One canonical IND contract: design one authoritative stock and monthly consumption model, source group only for provenance/extraction; no new parallel active stores, no false category RM/PLM, no duplicate item across source groups. If physical consolidation/rename required, migrate persisted historical rows without loss, adapt dependents and retire old active writers in same controlled cutover; no dual writes or historical-job rewrites. Exact schema and migration allowlist require review; prefer minimal in-place rename/alter where compatible. Include atomic scoped publication, currentness and error evidence.
4. Claude prepares coordinated external-agent patch and repository migration/tests, including candidate evidence migration compatibility, guarded preimages, ACLs and rollback, PG16/17, negative empty/zero tests, raw chunk and UOM parity, source isolation, PEC writer/gate parity, signed HTTP and no unrelated changes. User installs agent patch in quiet window before releasing jobs; check active worker version and matching dispatch. Do not apply or modify candidate evidence migration blindly.
5. One targeted 23 Dec stock acquisition for each source as needed, reconcile counts/quantity/rate against matching company/group/date/scope Tally export; no FG, no invented zero. Then bounded historical monthly coverage with health stop rules and recurring closed-month schedule.
6. Independently review and deploy the evidence candidate only against reconciled schema/preimages. Finish client corrections (Stock Checker integrated filter drawer, PEQ gate measures, IND priority same presentation as RM/PM; data integrity diagnostics on-screen Exceptions card only, never PDF/PNG). Re-run exact-head checks and owner PWA acceptance; merge/release only with approval. PR #675 and #641 remain open; no Electron release. Earlier accepted server/client work is preserved.

This checkpoint records findings and next work, not implementation, deployment, or acceptance. No Supabase data/DDL writes, no local agent code edits, no job enqueue.


## Checkpoint — 23 December 2026: final agent-file review and consolidated IND cutover package

Owner supplied storage_utils.py and item_monthly_summary_request.xml; all requested source files now reviewed. No further uploads are required for planning. Implementation must take place with access to the actual Windows agent checkout.

### Confirmed defects and decisions
- Reproduced token mismatch locally using the real _normalize_tokens and inject_tokens functions and the supplied monthly XML: passing FROM=20261101, TO=20261130 leaves literal {{TO}} in SVTODATE, because normalization removes TO in favor of TODAY. XML escaping of item names with ampersands works. The two stock XML templates supplied earlier also contain {{TO}}. Correct the shared alias handling (both placeholders must render the same requested end, never silently default for a historical request; conflicting dates or unresolved placeholders fail before POST), including each chunk's own end. Do not rename unrelated templates. The owner can make the three target templates use {{TODAY}} as a consistent local configuration correction, but shared alias support and unresolved-token tests remain required.
- storage_utils.download_legacy_or_chunk tries an old exact key, then a .gz key, then selects a single chunk whose range covers the requested date with latest start. It does not combine chunks. For stock this avoids summing closing positions across periods, but does not prove the selected chunk ends on the requested date or belongs to the current successful fetch. For monthly parser the requested date is FY start, so it reads only the first covering chunk (not whole FY). Combined with manufactured zero rows this can misstate history. No actual production payload was replayed.
- Use explicit report-specific acquisition: IND stock and FUEL as one request per source at exact as-of date (confirm Tally FY-to-date closing semantics with matching export), one bounded item/closed-month request for consumption (or a validated whole closed-month span with all months read exactly once, no arbitrary 31-day slicing). Unique run-scoped object names and recorded company/date/item/group, exact expected key(s), hash, row counts; no legacy fallback for new IND jobs. Do not alter generic legacy resolver semantics for unrelated modules. Do not silently sum duplicated group/item/godown summary rows; reconcile source/UOM and rate meaning against Tally. True zero valid; null/missing/negative separately represented as appropriate.
- ITEMMONTHLYSUMMARY template is neutral and reusable for both Tally groups; keep its filename and ITEM token, no need for another template. Its FROM/TO must match the closed month and verified company. Source group is provenance, not an ERP category. No claim that old stock dates are reconstructible from current exports.
- fetch_xml_guard launches scripts.fetch_xml_worker; inspect that file in the actual checkout and preserve existing timeout/process ownership. Verify actual installed Python files and invoked paths; attached copies alone cannot certify installation.

### One consolidated implementation assignment (local Claude, not cloud)
Work from evidence candidate branch claude/zen-cori-l3r9so, preserving PR #675 and all already deployed migrations and completed client work. Actual agent checkout D:\tally-agent. Read this receipt, proposal/amendment and PR #675 receipts first. Review current main and exact production preimages read-only. Work in isolated branches/worktrees, no production writes, no active agent replacement, no enqueue, no merge or release until independent acceptance. Physical storage design must result in one canonical IND inventory position and one canonical monthly consumption model with source group/item/date provenance, no dual writes or parallel truth; use a governed transactional publish contract, preserve historical raw keys and job rows, handle overlap explicitly, migrate existing rows without data loss. Do not delete or relabel historical observations as fresh.
Allowed external agent paths: config/requests/ind_stock_and_rate_request.xml (already renamed by owner), fuel_items_stock_and_rate_request.xml, item_monthly_summary_request.xml; scripts/agent.py, tally_fetch_generic.py, fetch_xml_guard.py, fetch_xml_worker.py only as necessary for exact fetch evidence, tally_source_validate.py, storage_utils.py, parse_consumables_stock_snapshot.py -> parse_ind_stock_snapshot.py, parse_fuel_stock_snapshot.py, parse_item_monthly_consumption.py; dedicated tests and documentation. Keep old unrelated resolver behavior, existing worker limits and other job routing. No secrets, .env or credentials in patches. Canonical new job/function names in previous checkpoint, retire old active names only after queue drained and dependent writers synchronized. FUEL remains separate source request not separate planning classification.
Repository scope: new forward migration and matching tested rollback, new focused SQL/HTTP/agent-fixture regression harness under scripts/periodic-reporting/, narrow CI registration and docs; if the unapplied evidence candidate needs adaptation, present exact diff and new hash/preimage guard for review, never edit an applied migration. No client changes now, no protected pin registration without exact owner-approved manifest, no SW/module registry/CRLF/Electron edits. Inventory all references before generating migration and report exact changed object/file manifest. Do not replace working RPCs or broaden grants; governed atomic publish scoped to authorized ingestion role and exact source/run, rejects incorrect or duplicate source keys, counts and dates. Existing readers must reconcile; update shared PEC/EI calculation to canonical source, no separate ranking algorithm. Rollback must preserve data/history and restore ACL and definitions, or fail closed if unsafe.
Regression minimum: token TO/TODAY equivalence, conflicts and unresolved placeholder rejection, escaped company/item, historical cutoff and chunk ends; valid zero stock vs empty/wrong report/invalid rows; absent qty not zero; exact new run key/hash selection, stale/exact/future/mixed/overlapping chunks refused; no cross-source delete, forced failed publish retains old snapshot, retry idempotency and concurrent source isolation; closed-month missing vs true zero, no future/incomplete months, both FYs, name collision/UOM mismatch and history preservation; no fabricated observation freshness. Re-run full existing PG16 and PG17 periodic-reporting acceptance sequence, traded-product/origin-split and safety/rollback markers, signed HTTP real role with unauthenticated/unauthorized negatives, canonical gate parity ([withheld] combinations), PEC S5 planner and writer input/PR signature parity, protected-path/line-ending and PEC JIT/fresh-install guards. Explicitly run new signed HTTP for IND and exception diagnostics and production-like PEC writer fixtures or report actual blocker; no live PR creation. Verify no diagnostic content in document/exports. Record exact-head hosted CI and all limitations.
Deployment only after review: quiesce targeted jobs and verify no active workers/jobs; back up exact agent preimage/definitions securely, verify migration and rollback on rehearsal, install compatible agent patch and DB migration as one quiet cutover, confirm new template resolution and agent process version, reload schema if needed, then bounded 23 Dec IND and FUEL fetch+parse. Compare item/qty/rate/UOM/zero-row coverage to matching Tally export; stop on discrepancy or health degradation. Recover trailing Dec 2025–Nov 2026 in small closed-month batches, correct FY-company boundaries, test one item first, then reconcile coverage and schedule monthly incremental update (no broad backfill or full cron run without separate health check). Continue with evidence candidate acceptance and consolidated client patch only after stock and monthly coverage verified.

Status: investigation complete for provided files, implementation and cutover pending; no production changes or job enqueue in this checkpoint.


## Completion receipt — 23 December 2026: IND canonical implementation package (prepared, not deployed)

Package: `IND_CANONICAL_CUTOVER_PACKAGE_20261223.md`. Branch `claude/ind-closure-641` (from `f808a25d`), uncommitted. Migration `20261223120000_ind_canonical_stock_consumption_641.sql`, harness `scripts/ind-canonical-641/`, agent changeset `tools/tally-agent-canonical/changesets/ind-canonical-641/` (agent v5.14-ind641). PG16/PG17 harness, existing chain, closure/origin and gate parity pass locally; signed HTTP and hosted CI not run. Evidence migration `20261222190036` must deploy coupled and first. No production write, agent install, enqueue, merge, release or issue closure was performed; independent review and owner approval remain required.

## Appendix — IND canonical cutover, revision 2 (corrections of independent review 7985399613)
PR #677, branch `claude/ind-closure-641`. Corrections: (1) the cutover migration now pins the planner as the candidate installs it (`16eee270…`, ACL unchanged) plus the candidate's `exception_diagnostics_v1` (`8727d4b9…`, newly found to read the retired stock tables and now re-pointed); both real migrations run in order with guards intact on a production-shaped pre-image, with reverse-order rollback and re-apply (`ind-canonical-641-coupled-run.sh`); atomic deployment/rollback scripts with ledger rows in one transaction. (2) Canonical tables and their sequences lose all direct API-role DML; the write trigger requires the owner plus a same-transaction publication row. (3) Same-run agent retry reuses and verifies the stored body+manifest pair before any fetch; partial uploads complete without replacing evidence. (4) Zero, unreported, missing and mixed stock/consumption are distinguished through the views, shared core, PEC and EI; partial alias sums are no longer shown as stock; unreported months are `NOT_REPORTED`, never zero. (5) Corrected ETL instructions use the company argument. Signed HTTP for the publishers: `ind-canonical-641-api.py`. Details and hashes: `IND_CANONICAL_CUTOVER_PACKAGE_20261223.md`. Still not performed: production write, agent install, enqueue, merge, release, closing #641.
