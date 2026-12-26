# IND canonical stock and consumption cutover package (#641) — 23 December 2026 (revision 2, after the independent server review)

Status: **PREPARED, NOT APPLIED, NOT DEPLOYED, NOT ENQUEUED.** Needs independent acceptance and owner deployment approval. Nothing was written to production, the live agent share, or any queue. Production was only read (SELECT). Revision 2 implements every correction of the independent review (PR comment 7985399613) without changing the architecture.

## 1. What changes
| Area | Before | After |
|---|---|---|
| Category | consumables parser + separate FUEL snapshot + monthly "consumables" | one category IND; source group (`INDIRECT MATERIALS AND UTILITIES`, `FUEL`) is provenance only; both stay distinct Tally acquisition sources |
| Stock table | `tally_consumables_stock_snapshot` + `tally_fuel_stock_snapshot` | `tally_ind_stock_snapshot` (renamed in place; FUEL rows moved in with `source_group='FUEL'`, `legacy_origin`/`legacy_id`, original `inserted_at`/`source_key`). Old fuel table frozen as `tally_fuel_stock_snapshot_retired_641` (write-refused) |
| Monthly table | `tally_consumables_monthly_snapshot` | `tally_ind_monthly_consumption` (renamed in place; `observation_state` OBSERVED / PLACEHOLDER / NOT_REPORTED; March 2026 placeholders kept but excluded from the consumption view) |
| Writers | agent inserts directly; `authenticated` and `service_role` held INSERT/UPDATE/DELETE/TRUNCATE | only `ind_publish_stock_snapshot_v1` / `ind_publish_monthly_consumption_v1` (service_role only; one transaction, advisory lock, run-id idempotent, scoped replace, replaced rows archived). **No API role holds direct DML or sequence rights on the canonical tables**; the write trigger additionally requires the table owner and a publication registered by the same transaction (section 3) |
| Job types | `PARSE_CONSUMABLES_STOCK_SNAPSHOT`, `PARSE_FUEL_STOCK_SNAPSHOT`, `PARSE_CONSUMABLES_MONTHLY` | `PARSE_IND_STOCK_SNAPSHOT`, `PARSE_IND_MONTHLY`; retired types fail non-retryably |
| Raw keys | shared chunk files (stale/mixed risk) | run-scoped: `raw/<date>/ind-stock/<IND\|FUEL>/<run>.xml.gz`, `raw/ind-monthly/<from>_<to>/<run>.xml.gz` + `.manifest.json`; a complete pair is immutable and reused on retry (section 5) |
| Tokens | `TO` popped into `TODAY`, `{{TO}}` stayed unresolved | fixed; conflicts and unresolved placeholders rejected before any Tally call |
| Empty data | zero rows treated as success | empty/invalid report rejected; genuine zero accepted; unknown is never zero (section 6) |

Unchanged: `proc_pec_s5_unified_plan` (the migration never touches it; after the candidate its hash is `16eee270…` and ACL `{postgres=X/postgres,authenticated=X/postgres}`, both asserted before and after), request templates, every other extraction workflow (20 agent files hash-pinned as must-not-change), client code, SW, module registry, Electron.

## 2. Coupling with the evidence candidate `20261222190036` (corrected)
The candidate is unapplied and hash-pinned, so it is not edited. It rewrites the production planner `proc_pec_s5_unified_plan` (production pre-image `ad06a1eb…`) and installs `app_private.ind_history_months_v1`, `ind_requirement_core_v1` and `periodic_private.exception_diagnostics_v1`. **Revision 1 of this migration pinned the pre-candidate planner hash and could never have passed after the candidate; revision 2 pins what the candidate actually installs**, derived by running the real candidate:

| Object | Pinned (state after the candidate) |
|---|---|
| `public.proc_pec_s5_unified_plan(date,date,integer,text,text,boolean)` | `16eee2702ba4eb246e5284d58bad7ef8` (not modified by this migration) |
| `app_private.ind_history_months_v1(date,date)` | `e0a3c96776ac315430367832c8fb5ee6` (re-pointed here) |
| `app_private.ind_requirement_core_v1(date,date,text,boolean)` | `e1c78e3eec8a9ea492dbdb9f36485808` (re-pointed here) |
| `periodic_private.exception_diagnostics_v1(boolean)` | `8727d4b91f10502fb1c5a7c338fd49f3` (**new finding**: it reads the two legacy stock tables for its staleness check; re-pointed here) |
| 11 production functions and 5 views | unchanged production pre-image hashes (guard in the migration) |

Hashes are computed over the text the server prints under the default search path and a UTF8 client; the migration and rollback set `search_path` themselves, and psql must run with `PGCLIENTENCODING=UTF8` (a WIN1252 client yields different text and the guard refuses, fail-closed).

**Proof (both migrations real, guard intact, in order, on the production-shaped fixture):** `scripts/ind-canonical-641/ind-canonical-641-coupled-run.sh` runs the evidence candidate's own acceptance chain and, at the point where the real candidate is applied, `ind-canonical-641-coupled.sql`:
1. loads a production-shaped pre-image (the 5 production view definitions and the 11 production function bodies verbatim, CRLF, md5-verified by the migration's own guard);
2. captures the shared core and PEC gates, applies the **real** `20261223120000` (guard intact), and asserts planner definition and ACL unchanged, candidate functions repointed, core and PEC output unchanged (item 9108 excepted: it only had values captured before their month ended, which the canonical model by design no longer counts as consumption), API roles without DML;
3. exercises zero / unreported / missing / mixed stock and unreported months through the canonical view, the shared core, the PEC review plan and the EI section;
4. runs the rollback of this cutover (exact restoration of 100% of captured functions, views, table and sequence ACLs, policies, triggers, columns), re-applies with the guard, rolls back again, and finally lets the candidate's own rollback proof run (reverse order).

**Deployment is one explicit transaction** (a single `supabase db push` is not proof of one): `scripts/ind-canonical-641/deploy-atomic-641.sql` applies both files, inserts both ledger rows and checks post-conditions inside `BEGIN … COMMIT`; any failure rolls back all of it. `rollback-atomic-641.sql` is the reverse (this cutover first, then the candidate, ledger rows deleted in the same transaction). Neither migration contains transaction control. Production ledger `supabase_migrations.schema_migrations` columns (read-only check): `version text NOT NULL, statements text[], name text, created_by text, idempotency_key text, rollback text[]`; neither version is recorded today.

## 3. Publication-only ownership (corrected)
Production grants (read-only check): the three tables had `authenticated=arwd`, `service_role=arwdDxtm`, sequences `anon/authenticated/service_role=rwU`, with an `etl_admin_write` policy for authenticated, and the previous guard only checked that a custom setting was non-empty. Now:
- `REVOKE INSERT, UPDATE, DELETE, TRUNCATE` on both canonical tables from PUBLIC, anon, authenticated, service_role; `REVOKE ALL` on the three id sequences. Reads and RLS stay; publisher RPC grants stay (service_role only). The inert `etl_admin_write` policies are kept so the rollback restores the exact policy set.
- The write trigger requires `current_user` = table owner (the SECURITY DEFINER publishers and this migration) **and** either the owner-only migration/rollback sentinel or a `app_private.ind_publication_run` row created by the *same transaction* (`txid`). A caller-set custom setting alone can never open it.
- Tests: spoofed setting as service_role/authenticated/anon is denied (permission denied) for INSERT/UPDATE/DELETE/TRUNCATE; a role that was mistakenly granted DML is still refused by the trigger; the owner is refused with an unregistered run; service_role publishes through the governed writer; anon/authenticated are denied on the publishers; rollback restores exact table **and sequence** ACLs (production-shaped baseline, PG16 and PG17 ACL letters). Signed HTTP (PostgREST, real JWT verification) repeats this through the API: anon 401, authenticated 403, service_role publishes, direct `POST/PATCH/DELETE` on both tables are 403 for every API role (`ind-canonical-641-api.py`, CI only).

## 4. Deployment order (after approval)
1. Pick a window away from cron preflights (08:00, 10:30, 13:00 IST); after cutover those enqueue IND jobs.
2. Wait for the queue to drain (read-only preflight: no `queued`/`in_progress` rows in `etl_jobs`). The deployment script refuses a non-empty queue.
3. Stop the agent gracefully on the ASUS PN41 after current jobs finish.
4. `PGCLIENTENCODING=UTF8 psql "$DIRECT_DB_URL" -X -f scripts/ind-canonical-641/deploy-atomic-641.sql` from `scripts/ind-canonical-641` (direct, non-pooled connection). Do not also push these two versions with the CLI.
5. Install the agent changeset (section 7) at `D:\tally-agent`.
6. Start the agent; verify `agent_heartbeats.agent_ver = 'v5.14-ind641'`.
7. Only then run section 8 targeted jobs.

Rollback: `rollback-atomic-641.sql` (fails closed with active IND jobs; archives canonical tables and publication history under microsecond-stamped names; restores definitions/ACLs/structure; FUEL rows return to the fuel table, NOT_REPORTED rows stay archive-only). Agent rollback: installer `--rollback`.

## 5. Immutable agent retry (corrected)
A run id names one acquisition for ever. `fetch_ind_report` now looks at storage **before** any Tally request: a complete body + manifest pair is verified (contract, run identity, size, SHA-256) and returned untouched — no new fetch, no new clock, nothing uploaded. A body without a manifest is never replaced: Tally is queried again, the same bytes are accepted and only the manifest is written; different bytes raise `RUN_OBJECT_CONFLICT`. A manifest without a body (`RUN_OBJECT_PARTIAL`), a damaged body or a different run identity is refused. Tests: same run UUID with a clock 7 h later reuses the stored pair (identical manifest and `fetched_at`, zero POSTs, zero uploads); partial upload completes without rewriting the body (body uploaded exactly once overall); manifest-without-body, tampered body and wrong company are refused.

## 6. Zero versus missing (corrected)
- Stock: the NULL stock gate stays (`STOCK_MAPPING_REVIEW`). An explicit reported zero is stock evidence (not a review reason); an unreported quantity is `NOT_REPORTED` (NULL); an item absent from the report has no row. **New**: `v_stock_current_by_item` sums a mapped item's Tally names all-or-nothing — if any mapped name is unreported or not listed, the item's stock is NULL, so a partial sum is never shown as stock (production view text rewritten by anchored, count-checked replacements). Tested on the view, the shared core, the PEC review plan and the EI section: zero, unreported, missing, mixed-alias (reported + unreported) cases.
- Consumption: a month the report lists without an outward figure is **`NOT_REPORTED` (no quantity, never zero)**; a printed zero is a zero; an unlisted month is never invented. `NOT_REPORTED` rows are excluded from the consumption view and history, count as missing in `ind_monthly_coverage_v1`, and can fill with a later real figure, but an observed month can never be replaced by an unreported one (`IND_PUBLISH_OBSERVATION_REGRESSION`). The agent policy constant `BLANK_MONTH_POLICY = "NOT_REPORTED"` may become `"ZERO_LISTED"` (blank = no movement) only by a reviewed code change after the production pilot shows, against a Tally export, that Tally prints a blank for a month without movement. **No synthetic history is created.**

## 7. Agent installation (not performed)
Changeset: `tools/tally-agent-canonical/changesets/ind-canonical-641/` (MANIFEST.json holds every SHA-256). Run on the PN41 with the agent stopped:
```powershell
python install_ind_canonical_641.py --agent-root D:\tally-agent --dry-run
python install_ind_canonical_641.py --agent-root D:\tally-agent --apply --confirm-agent-stopped
python install_ind_canonical_641.py --agent-root D:\tally-agent --verify
# rollback: python install_ind_canonical_641.py --agent-root D:\tally-agent --rollback _ind641_backup_<UTC>
```
It refuses unless every replaced file matches the recorded live pre-image, backs up, replaces atomically, compiles, writes a receipt, moves the three retired parsers to `scripts/_retired_ind641/`, and restores everything on any failure. Rehearsed again for this revision on a fresh byte-exact copy of the live share: dry-run, apply, verify, 72 new tests, rollback — all pre-image hashes restored, 0 mismatches. The live share was only read.

Replace (pre-image → new): `agent.py` 76c885c8→e00120e9, `tally_fetch_generic.py` 2b6d7560→d5a18654, `tally_source_validate.py` dd756517→37c0282f, `fetch_xml_worker.py` 53b438a4→2330fd89, `fetch_xml_guard.py` 8ea71f25→67fb7286. New: `ind_acquisition.py` (→922f234d), `parse_ind_stock_snapshot.py` (a19e929c), `parse_ind_monthly_consumption.py` (2c44808b), `tests/test_ind_canonical_641.py` (b46d741a). Retired (moved): `parse_consumables_stock_snapshot.py`, `parse_fuel_stock_snapshot.py`, `parse_item_monthly_consumption.py`. The live `tally_source_validate.py` differs from the repo's expected base (18b7c811), so the older repo installer and the superseded `consumables-stock-structure-641` changeset must not be used.

## 8. Targeted ETL procedure (corrected; nothing enqueued)
`enqueue_daily_ind_stock_snapshot_jobs(date, company)` takes a **company**, not a stock group, and already loops both Tally sources. Never call it with group strings.

1. **Stock, 23 Dec 2026** — one call creates the two fetch/parse pairs (IND, FUEL):
   ```sql
   SELECT public.enqueue_daily_ind_stock_snapshot_jobs(DATE '2026-12-23','SASV 2026-2027');
   ```
   Expect exactly 4 jobs (2 `FETCH_XML`, 2 `PARSE_IND_STOCK_SNAPSHOT`). Reconcile row count, quantity and rate for each source group against a Tally export for the same company and date; blank quantities must appear as `NOT_REPORTED`. **Stop** on any difference, empty/rejected report, or queue backlog.
2. **Monthly dry run** (default is dry run; read-only plan, one FY company per call, closed months only):
   ```sql
   SELECT * FROM public.enqueue_ind_monthly_jobs(DATE '2026-04-01', DATE '2026-04-30', 'SASV 2026-2027', NULL, 1, false, true);
   ```
3. **Monthly single-item real call** (one item, one closed month): same call with the item and `p_dry_run=false`, e.g. `…(DATE '2026-04-01', DATE '2026-04-30', 'SASV 2026-2027', ARRAY['<exact Tally item name>'], 1, false, false)`. Reconcile the item's month against Tally ITEMMONTHLYSUMMARY. **This pilot decides** whether a blank month figure means "no movement" (then and only then change `BLANK_MONTH_POLICY` by reviewed code) — until then blank stays `NOT_REPORTED`.
4. **Bounded Dec 2025 – Nov 2026**, one financial year per call, dry run first, small `p_max_items` batches, gaps from `ind_monthly_coverage_v1(from,to)` (`items_missing` counts unreported months as missing): FY 2025-26 `…(DATE '2025-12-01', DATE '2026-03-31', 'SASV 2025-2026', NULL, <n>, false, true|false)`, then FY 2026-27 `…(DATE '2026-04-01', DATE '2026-11-30', 'SASV 2026-2027', NULL, <n>, false, true|false)`. **Stop rules**: any rejected/empty report, any reconciliation difference against Tally, any `NOT_REPORTED` month that Tally shows a figure for, any queue backlog, any `RUN_OBJECT_CONFLICT`.
5. **Subsequent closed months**: schedule proposed only (monthly after month-end, one FY, dry-run first); not created.

## 9. Assumptions needing real Tally confirmation
- Blank closing quantity ⇒ `NOT_REPORTED` (unknown, not zero).
- A month listed without an outward figure ⇒ `NOT_REPORTED`; whether Tally ever prints a blank for "no movement" is validated by the section 8 pilot (item 3).
- Stock tokens FROM = FY start, TO = as-of date; Tally item names match the aliases mapped in `inv_stock_item_alias` (all-or-nothing stock per item).

## 10. Verification performed
Disposable PG16.16 and PG17.12 locally; hosted PG16 and PG17 with signed HTTP is reported in the PR receipt for the exact head.
- Standalone harness (`ind-canonical-641-run.sh`): acceptance sections 1–7 (ownership matrix, spoofed settings, service_role publication, zero/unreported/missing/mixed, monthly NOT_REPORTED), planner unchanged, concurrency, 6 guard refusals, rollback drill with exact table **and sequence** ACL restoration, re-apply; signed HTTP step when `POSTGREST` is set.
- Coupled harness (`ind-canonical-641-coupled-run.sh`): section 2.
- Existing periodic chain, operational, closure, origin harnesses and gate parity PASS; node guards (migration EOL, PEC protected-path, inventory resolver, fresh-install overlay, JIT route) PASS; agent tests: 152 pass (72 in the IND suite), 3 pre-existing failures unchanged (`test_real_failure_still_increments_attempts`, `test_finalize_ready_then_inc_attempts_on_normal_path`, `test_sales_zero_row_guard_before_delete`).

Not run: real Tally output, real Storage. Local-environment notes (not repo defects): `PGCLIENTENCODING=UTF8` is required for hash-pinned tests on Windows; `psql -f -` strips CR on Windows.

## 11. Manifest
New/changed repository files (no applied migration, client, SW, registry, CRLF or Electron file touched):
- `supabase/migrations/20261223120000_ind_canonical_stock_consumption_641.sql` (sha256 `3f35fceb…`)
- `scripts/ind-canonical-641/` (run.sh, coupled-run.sh, coupled.sql, coupled-preimage.sql, production-views-641.sql, production-functions-641.sql (`-text`, CRLF bodies), preimage-fixture, preacceptance, acceptance, concurrency, rollback, rollback-prepare, rollback-acceptance, api.py, api-setup.sql, deploy-atomic-641.sql, rollback-atomic-641.sql)
- `tools/tally-agent-canonical/changesets/ind-canonical-641/` (installer, MANIFEST.json, PREIMAGE_SHA256.txt, files/)
- `.github/workflows/periodic-reporting.yml` (paths, IND harness with PostgREST, coupled step, timeout 30)
- this document and the receipt appendix.
Protected-blob manifest: none registered; no protected pin is requested. The applied CRLF migration discrepancy is untouched.

Known stale: `public/shared/js/types/supabase.ts` and UI preset labels still use old names (client changes out of scope).
