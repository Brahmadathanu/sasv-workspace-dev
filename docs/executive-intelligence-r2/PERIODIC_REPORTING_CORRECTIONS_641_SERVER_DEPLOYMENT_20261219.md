# Periodic Reporting corrections (issue 641) — server deployment record

Migration `20261219031139_ei_periodic_reporting_corrections_641` applied to production (guarded; preimages stored as `*_pre641` in `material_readiness_rollback_defs`; rollback: `scripts/periodic-reporting/prepared/corrections-641-rollback.sql`).

Production smoke (authenticated, read-only JWT simulation):
- Daily 18 Dec generates; territory availability AVAILABLE_THROUGH_REQUEST (sales had landed through 18 Dec). The lagging-source path is covered by `corrections-641-acceptance.sql` (PG16/17).
- Weekly 13 Dec territory `unassigned_reasons`: classification missing 16,06,287.27 (21 ledgers) / KYC incomplete 22,461.06 / identity unmapped 31,160.56 — matches the issue.
- Plan commencement (week to 13 Dec): 98 applied/98 linked; 16 commenced (10 valid, 5 conflict, 1 same-day review).
- `material_ranking` state NOT_ESTABLISHED. `render` md5 unchanged; jobs 36–39, 44, 80–82 active.
- New fingerprint triggered a SOURCE_CHANGED refresh; serving layer returned to CURRENT (372 rows).

## Follow-up gates (migrations 20261219042853 and 20261219043500)
- Generic `NOT_CERTIFIED` no longer overrides a specific sales reason (`SALES_SOURCE_LAGS_REQUESTED_PERIOD`, `SALES_NOT_AVAILABLE_FOR_PERIOD`); it applies only when no specific reason exists, and never lifts an UNAVAILABLE status.
- Freshness fingerprint now derives its dependency set from the recursive catalog graph of `v_independent_stage_material_evidence` (`material_readiness_dependency_catalog()`): 58 relations (incl. function-body tables such as the route-family and PLM tables), 26 views, 20 functions. Revision = per-table `relfilenode` + insert/update/delete counters (TRUNCATE-safe), plus view rewrite and function-source hashes. Two access-control tables (`user_permissions_canonical`, `external_reviewer_access_subject`) are excluded because they cannot change material evidence. `material_readiness_dependency_audit()` returns no gaps.
- Counters reset after a database crash, which can only cause one extra refresh (fail-safe direction).
- Isolated tests: `scripts/periodic-reporting/followup-641-sessions.sh` commits each change in a separate session (BOM, SKU, route, issue, function-body table, delete, truncate/reload, offsetting stock, nested function/view definition) and asserts the fingerprint changes and is otherwise stable. Rollback and restoration run in `corrections-641-acceptance.sql`; signed HTTP lag cases (daily, partial weekly, partial monthly, no history, invalid periods, denials) in `api.py` (`LAGGING_SALES_SIGNED_HTTP_PASS`).
- Production timings (authenticated simulation, wall clock in one statement): Daily 8.3 s, Weekly 13.2 s, Monthly 16.0 s; a first Monthly call straight after the migration took 28.5 s and was not repeatable (limit 30 s; function has `statement_timeout 30s`).
