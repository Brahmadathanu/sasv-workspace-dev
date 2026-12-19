# Periodic Reporting corrections (issue 641) — server deployment record

Migration `20261219031139_ei_periodic_reporting_corrections_641` applied to production (guarded; preimages stored as `*_pre641` in `material_readiness_rollback_defs`; rollback: `scripts/periodic-reporting/prepared/corrections-641-rollback.sql`).

Production smoke (authenticated, read-only JWT simulation):
- Daily 18 Dec generates; territory availability AVAILABLE_THROUGH_REQUEST (sales had landed through 18 Dec). The lagging-source path is covered by `corrections-641-acceptance.sql` (PG16/17).
- Weekly 13 Dec territory `unassigned_reasons`: classification missing 16,06,287.27 (21 ledgers) / KYC incomplete 22,461.06 / identity unmapped 31,160.56 — matches the issue.
- Plan commencement (week to 13 Dec): 98 applied/98 linked; 16 commenced (10 valid, 5 conflict, 1 same-day review).
- `material_ranking` state NOT_ESTABLISHED. `render` md5 unchanged; jobs 36–39, 44, 80–82 active.
- New fingerprint triggered a SOURCE_CHANGED refresh; serving layer returned to CURRENT (372 rows).
