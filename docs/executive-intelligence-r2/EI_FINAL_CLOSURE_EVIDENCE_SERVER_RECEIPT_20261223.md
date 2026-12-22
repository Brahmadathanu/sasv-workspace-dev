# EI final closure evidence correction — server completion receipt (#641)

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
| Queue snapshot, December | 351 batches. Canonical: RM blocked 227, PM blocked 251, both 186, either 292. The earlier legacy flags gave RM 281, PM 265. These move with each refresh. |
| Active pipeline | 371 batches |
| Batch material evidence | run 58, 371/371 reconciled, stale after midnight |
| IND items | 73 active (5 fuel); no operator plans; no IND minimum order quantities |
| IND consumption | observed months: April–August 2025 only. September 2025 – March 2026 rows were captured before those months ended. **0 of the trailing 12 months** (December 2025 – November 2026) |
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
