# Periodic reporting — final server package specification (issue #641, 20 Dec 2026)

Authoritative specification of the server correction implemented by migration `20261220120500_ei_periodic_final_server_641.sql`. Results and evidence are in [PERIODIC_REPORTING_FINAL_SERVER_RECEIPT_20261220.md](PERIODIC_REPORTING_FINAL_SERVER_RECEIPT_20261220.md). Server only; the existing implementation stays canonical (no second engine, costing method, inventory source or RPC family).

## Exact file-level allowlist (resolved against the repository)
`scripts/periodic-reporting/server/**` does not exist. The authoritative server regression suite is the flat `scripts/periodic-reporting/*.sql|py` set run by `.github/workflows/periodic-reporting.yml` (PG16/17 + PostgREST v16.8). Individually identified files:

| Path | Change |
|---|---|
| `supabase/migrations/20261220120500_ei_periodic_final_server_641.sql` | new, forward-only, additive, idempotent where it patches |
| `scripts/periodic-reporting/final-server-641-acceptance.sql` | new focused server test (hooked into the existing chain) |
| `scripts/periodic-reporting/final-server-641-rollback.sql` | new rollback restoring the exact prior definitions |
| `scripts/periodic-reporting/valuation-641b-acceptance.sql` | +1 `\ir` line hooking the new test into the existing chain |
| `scripts/periodic-reporting/api.py` | +1 signed-HTTP block (PostgREST v16.8) after the existing final block |
| `docs/executive-intelligence-r2/PERIODIC_REPORTING_FINAL_SERVER_PACKAGE_20261220.md` | this file |
| `docs/executive-intelligence-r2/PERIODIC_REPORTING_FINAL_SERVER_RECEIPT_20261220.md` | receipt |
| `docs/executive-intelligence-r2/PERIODIC_REPORTING_FINAL_HANDOFF_20261220.md` | append-only checkpoint |
| `docs/executive-intelligence-r2/PERIODIC_REPORTING_FINAL_CLIENT_PACKAGE_20261220.md` | consolidated client handover appended |

No workflow, client, protected-pin, Electron, Netlify, PWA, `sw.js` or applied-migration file is changed. The working-tree CRLF difference in `20261220060311_ei_periodic_final_operational_641.sql` is pre-existing and was neither staged nor normalised.

## Contract (additive only; signatures, grants and RPC names unchanged)
Public RPCs are unchanged: `ei_periodic_report_context_v1(p_kind text,p_end date)`, `ei_periodic_report_section_v1(p_kind,p_end,p_section,p_limit int,p_offset int)`, `ei_periodic_report_document_v1(p_kind,p_end[,p_stages jsonb])` and `ei_periodic_manufacturing_trial_v1(p_stages jsonb)`. Validation, authorization (`auth.uid()`, `ei_can_read_executive`, issuer capabilities), `Asia/Kolkata` end-of-day cutoff, stage deduplication and rejection of unsupported/empty stages remain as deployed (`departmental_statement` filters on `p_stages @> x`, so duplicates cannot duplicate rows; the document RPC rejects empty/unknown with `22023`).

Functions changed or added (all in `periodic_private`, ACL: no `PUBLIC/anon/authenticated/service_role` execute):
- `dept_wip_partial_rows(p_end date,p_cutoff timestamptz) → jsonb` **new**.
- `departmental_statement(date,jsonb)` and `dept_valuation_overlay(date,timestamptz,bigint,jsonb)`: `CREATE OR REPLACE`, patched from the deployed text (MD5 `fbcf2741…`, `467b734a…` reproduced exactly from the repository before patching).
- `materials_source_freshness(jsonb,date) → jsonb` **new**; `section_v1` receives a guarded in-place patch of the single `materials` hook (aborts unless the hook occurs exactly once; ACL asserted unchanged; the deployed CRLF text is preserved).

### Historical WIP rule (WP-01/02/03)
Source evidence: `daily_work_log` (`created_at` is a UTC wall-clock timestamp, appended with `CURRENT_TIMESTAMP`; status/`completed_on` are edited in place with no edit-time history), `fg_bulk_stock_ledger` (append-only), `packaging_events`. `app_private.mis_batch_stage_event` and `periodic_private.wip_close` are empty. A batch is listed only if a work-log row **recorded before the cutoff**, logged and commenced on or before the cutoff, is either currently `Doing`, or `In Storage`/`Intermediate storage`, or `Done` with `completed_on` **after** the cutoff (activity ≠ `FG bulk storage`). Such a row is provably open at the cutoff. A completion dated on/before the cutoff cannot be proven (completion dates are routinely back-dated), so completeness is never claimed. Identity is canonical product id (exactly one `products.item` match) + batch string; ambiguous or unmatched identities are counted, not listed. Mixed state with FG bulk recorded at the cutoff is flagged (`reconstruction.bulk_recorded_at_cutoff`), never allocated.

Outcome mapping onto the existing contract:

| Outcome | `stage_status[WIP].status` | `position_availability` |
|---|---|---|
| Captured (month-end capture, unchanged) | `AVAILABLE` | `CAPTURED` |
| Reconstructed (ledger stages, on demand from dated ledgers) | `AVAILABLE` | `RECONSTRUCTED` |
| Partial (lower bound, no capture) | `PARTIAL` | `PARTIAL` |
| Unavailable | `NOT_ESTABLISHED` | `UNAVAILABLE` |
| Established zero (ledger evidence, no keys, no exclusions) | `AVAILABLE` | `ESTABLISHED_ZERO` |

Established zero for WIP is never produced without a capture (an empty lower bound is `UNAVAILABLE`, not zero).

### New fields
- Every detail row: `position_basis` (`CAPTURED` | `RECONSTRUCTED`). WIP lower-bound rows: `quantity/uom/rate/rate_basis/value_exact/estimated_value = null`, `valuation_class='UNAVAILABLE'`, `unvalued_reason/valuation_reason='HISTORICAL_WIP_QUANTITY_NOT_EVIDENCED'`, `identity_matches`, `reconstruction{commenced_on,open_activities[],work_log_rows,open_at_read_rows,completed_after_cutoff_rows,conflicting_batch_sizes,bulk_recorded_at_cutoff}`, `remarks`. Existing `row_key` (`WIP:<product_id>:<batch>`), `stage`, `value_basis='HISTORICAL_OPEN_BATCH_LOWER_BOUND'`.
- Every `stage_status[stage]`: `position_availability`, `detail_row_count`; PARTIAL adds `reason='HISTORICAL_WIP_LOWER_BOUND_ONLY_COMPLETENESS_NOT_ESTABLISHED'`, `established_lines=0`, `provisional_lines=0`, `unavailable_lines=n`, `reconstruction_basis`, `unresolved_identity_keys`.
- Top level: `historical_wip_evidence{basis,position:'LOWER_BOUND_ONLY',candidate_batches,unresolved_identity_keys}` (PARTIAL only). `valuation_totals`: `detail_row_count`, `wip_partial_unavailable_lines`, `unavailable_lines_all_stages`. Existing `unavailable_lines` keeps its meaning (FG_BULK/BOTTLED only) so prior reconciliation holds.
- WIP never enters any total; current WIP is never read (`v_wip_batches`/`v_batch_canonical_*` are not referenced); `statement_total` and `complete_inventory_value` remain null unless every selected stage is complete.
- Materials section: `data.source_freshness{basis,stale_after_days:1,as_of,sources[{source_kind,source_as_at,age_days,state}]}` with `state ∈ CURRENT|STALE|MISSING`; original `source_dates` retained.

## Deliberately not changed (see receipt, section H)
WP-04 (performance), WP-05 (material priority ranking) and WP-07 (zero-vs-unavailable and exception taxonomy) were investigated but not implemented: they need an authenticated session for measurement and/or edits to `ei_production_performance` (a separate Executive Intelligence module outside this package's allowlist). No speculative optimisation was made.
