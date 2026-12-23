# IND canonical stock and consumption cutover package (#641) — 23 December 2026

Status: **PREPARED, NOT APPLIED, NOT DEPLOYED, NOT ENQUEUED.** Needs independent review and owner deployment approval. Nothing was written to production, the live agent share, or any queue. Evidence is fixture-only (disposable PG16.16 and PG17.12, mocked agent tests); hosted CI and signed HTTP have not run.

## 1. What changes
| Area | Before | After |
|---|---|---|
| Category | consumables parser + separate FUEL snapshot + monthly "consumables" | one category IND; source group (`INDIRECT MATERIALS AND UTILITIES`, `FUEL`) is provenance only |
| Stock table | `tally_consumables_stock_snapshot` + `tally_fuel_stock_snapshot` | `tally_ind_stock_snapshot` (renamed in place; FUEL rows moved in with `source_group='FUEL'`, `legacy_origin`/`legacy_id`, original `inserted_at`/`source_key`). Old fuel table frozen as `tally_fuel_stock_snapshot_retired_641` (write-refused) |
| Monthly table | `tally_consumables_monthly_snapshot` | `tally_ind_monthly_consumption` (renamed in place; `observation_state` OBSERVED/PLACEHOLDER; March 2026 placeholders kept but excluded from consumption view) |
| Writers | agent inserts directly | only `ind_publish_stock_snapshot_v1` / `ind_publish_monthly_consumption_v1` (service_role; one transaction, advisory lock, run-id idempotent, scoped replace, replaced rows archived). Write guard refuses every other writer |
| Job types | `PARSE_CONSUMABLES_STOCK_SNAPSHOT`, `PARSE_FUEL_STOCK_SNAPSHOT`, `PARSE_CONSUMABLES_MONTHLY` | `PARSE_IND_STOCK_SNAPSHOT`, `PARSE_IND_MONTHLY`; retired types fail non-retryably |
| Raw keys | shared chunk files (stale/mixed risk) | run-scoped: `raw/<date>/ind-stock/<IND\|FUEL>/<run>.xml.gz`, `raw/ind-monthly/<from>_<to>/<run>.xml.gz` + `.manifest.json` |
| Tokens | `TO` popped into `TODAY`, `{{TO}}` stayed unresolved | fixed; conflicts and unresolved placeholders rejected before any Tally call |
| Empty data | zero rows treated as success | empty/invalid report rejected; genuine zero accepted; blank closing quantity = `NOT_REPORTED` (NULL, never 0) |

Unchanged: `proc_pec_s5_unified_plan` (hash `ad06a1eb…` verified unchanged after migration), request templates, every other extraction workflow (20 agent files hash-pinned as must-not-change), client code, SW, module registry, Electron.

## 2. Coupling with the evidence candidate `20261222190036` (deviation to review)
The checkpoint ordered "evidence after reconciliation". The candidate is unapplied and hash-pinned, so it cannot be edited. This migration (`20261223120000`, sorts after it) requires its `ind_history_months_v1` and `ind_requirement_core_v1` and re-points them to the canonical tables. **The two migrations must be deployed together, candidate first, in one push.** Hashes: candidate functions `e0a3c967…` / `e1c78e3e…`; after this migration `9f5098de…` / `f35d3473…`. Applying only this migration refuses (guard). Applying only the candidate leaves it reading legacy tables.

## 3. Deployment order (after approval)
1. Pick a window away from cron preflights (08:00, 10:30, 13:00 IST); after cutover those enqueue IND jobs.
2. Wait for the queue to drain: migration refuses if any PARSE retiring job or ind/fuel/monthly FETCH_XML is queued/in progress. (At 05:41 UTC 23 Dec, 21 `inv_movement_upsert.xml` jobs were active; wait for them or confirm unrelated before the window.)
3. Stop the agent gracefully on the ASUS PN41 after current jobs finish.
4. Apply candidate `20261222190036`, then `20261223120000` together (Supabase migration push). Preimage guards fail closed.
5. Install the agent changeset (section 4) at `D:\tally-agent`.
6. Start the agent; verify `agent_heartbeats.agent_ver = 'v5.14-ind641'` and the request-template path.
7. Only then run section 5 targeted jobs.

Rollback: `scripts/ind-canonical-641/ind-canonical-641-rollback.sql` (fails closed with active jobs; archives canonical tables and publication history; restores definitions/ACLs/structure; FUEL rows return to the fuel table, NOT_REPORTED rows stay archive-only). Agent rollback: installer `--rollback`.

## 4. Agent installation (not performed)
Changeset: `tools/tally-agent-canonical/changesets/ind-canonical-641/` (MANIFEST.json holds every SHA-256). Run on the PN41 with the agent stopped:
```powershell
python install_ind_canonical_641.py --agent-root D:\tally-agent --dry-run
python install_ind_canonical_641.py --agent-root D:\tally-agent --apply --confirm-agent-stopped
python install_ind_canonical_641.py --agent-root D:\tally-agent --verify
# rollback: python install_ind_canonical_641.py --agent-root D:\tally-agent --rollback _ind641_backup_<UTC>
```
It refuses unless every replaced file matches the recorded live pre-image, backs up, replaces atomically, compiles, writes a receipt, moves the three retired parsers to `scripts/_retired_ind641/`, and restores everything on any failure. Rehearsed on a byte-exact copy of the live share: dry-run, apply, verify, 65 new tests, rollback — all pre-image hashes restored, 0 mismatches. The live share was only read.

Replace (pre-image → new): `agent.py` 76c885c8→e00120e9, `tally_fetch_generic.py` 2b6d7560→d5a18654, `tally_source_validate.py` dd756517→37c0282f, `fetch_xml_worker.py` 53b438a4→2330fd89, `fetch_xml_guard.py` 8ea71f25→67fb7286. New: `ind_acquisition.py`, `parse_ind_stock_snapshot.py`, `parse_ind_monthly_consumption.py`, `tests/test_ind_canonical_641.py`. Retired (moved): `parse_consumables_stock_snapshot.py`, `parse_fuel_stock_snapshot.py`, `parse_item_monthly_consumption.py`. Note the live `tally_source_validate.py` differs from the repo's expected base (18b7c811), so the older repo installer and the superseded `consumables-stock-structure-641` changeset must not be used.

## 5. Targeted ETL procedure (nothing enqueued)
1. **Stock, 23 Dec**: `enqueue_daily_ind_stock_snapshot_jobs('2026-12-23', <group>)` once per group (IND, then FUEL). Reconcile row count, quantity and rate against a Tally export for the same company/group/date. Stop on any difference.
2. **Monthly single-item test**: `enqueue_ind_monthly_jobs(from,to,company,items,max_items=1,dry_run=true)` for one closed month and one item; then `dry_run=false`; reconcile against Tally.
3. **Bounded Dec 2025–Nov 2026**: use `ind_monthly_coverage_v1(from,to)` to find gaps; run dry-run first, `max_items` small batches, one FY per call (≤12 months; Dec 2025–Mar 2026 and Apr–Nov 2026 are different financial years, so two calls). Stop rules: any rejected/empty report, any reconciliation difference, any queue backlog.
4. **Subsequent closed months**: schedule proposed only (monthly after month-end, one FY, dry-run first); not created.

## 6. Assumptions needing real Tally confirmation
- Blank closing quantity ⇒ `NOT_REPORTED` (unknown, not zero). One constant flips this.
- A listed month with no figures ⇒ `NO_MOVEMENT_LISTED` (0); assumes ITEMMONTHLYSUMMARY lists every month. Confirm with the single-item test.
- Stock tokens FROM = FY start, TO = as-of date.

## 7. Verification performed
PG16.16 and PG17.12: preimage-shaped fixture; acceptance (sections 1–6), planner hash unchanged, concurrency, 6 guard-refusal cases, rollback drill with exact restoration, re-apply — all PASS. Existing periodic chain (fixture…api), operational, closure and origin harnesses, gate parity (906 combinations) PASS. Node guards (migration EOL, PEC protected-path 493/493, inventory resolver, fresh-install overlay, JIT route) PASS. Agent tests: 145 pass; 3 pre-existing failures unchanged (`test_real_failure_still_increments_attempts`, `test_finalize_ready_then_inc_attempts_on_normal_path`, `test_sales_zero_row_guard_before_delete`).

Not run: signed HTTP/PostgREST (binary download not permitted locally; CI only), hosted CI, real Tally output, real Storage.
Local-environment notes (not repo defects): on Windows, `psql -f -` strips CR so the closure/origin harnesses' CRLF stock-checker fixture needs a file instead of stdin; a first local chain attempt failed on a stale cluster and passed after resetting roles/databases.

## 8. Manifest
New/changed repository files (no applied migration, client, SW, registry, CRLF or Electron file touched):
- `supabase/migrations/20261223120000_ind_canonical_stock_consumption_641.sql` sha256 `4bd88e52…6323`
- `scripts/ind-canonical-641/` (run.sh, preimage-fixture, preacceptance, acceptance, concurrency, rollback, rollback-prepare, rollback-acceptance)
- `tools/tally-agent-canonical/changesets/ind-canonical-641/` (installer, MANIFEST.json, PREIMAGE_SHA256.txt, files/)
- `.github/workflows/periodic-reporting.yml` (paths, step, timeout 6→12)
- this document and the receipt appendix.
Protected-blob manifest: none registered; no protected pin is requested. Pre-existing guard `pec-protected-path-guard` passes with this change.

Known stale: `public/shared/js/types/supabase.ts` and UI preset labels still use old names (client changes out of scope).
