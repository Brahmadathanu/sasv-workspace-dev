# E-AUSHADHI — SERVER FINAL REGRESSION RECEIPT (EA-SERVER-FINAL, 20 December 2026)

## How to run

```bash
# 1. Any disposable PostgreSQL 15/16/17 cluster you may freely create databases in (superuser or CREATEDB + CREATEROLE).
# 2. The runner NEVER defaults to a database: the URL is mandatory and URLs that look like hosted Supabase/production are refused.
EAUSHADHI_TEST_PG_URL='postgres://USER@HOST:PORT/postgres' node scripts/eaushadhi-server-final-regression.mjs
#    EAUSHADHI_KEEP_DB=1 keeps the generated database eaushadhi_reg_<hex> for inspection.
```

The runner (a) runs three pre-gates, (b) creates `eaushadhi_reg_<random>`, (c) loads `00_fixture.sql`, (d) applies the two
candidate migrations, (e) runs suites 01…10 in order, **stopping at the first failing suite** and exiting non-zero, and
(f) drops the database. Assertions are `ASSERT_PASS|name` notices; a failure raises `ASSERT_FAIL|name` and aborts the suite.

Pre-gates: (1) the nine reconciled historical migrations are byte-identical to the recorded live-ledger statement MD5
(`docs/eaushadhi/wp07/pr122-reconciliation/live-md5-manifest.tsv`); (2) every committed change lies inside the authorised
path allow-list; (3) no existing migration file was edited or deleted.

## Fixture honesty

The production schema cannot be replayed from the repository (840 repo migrations vs 944 live; ≈52 live e-Aushadhi/WP-07
migrations from September 2026 have no repo counterpart under their live version). The fixture therefore builds the
**minimum Supabase shell** (roles, `auth.uid()`, extensions) and **structural stand-ins** for the live tables with their
live columns/constraints (read-only catalog inspection, 2026-12-20). Verbatim live code is loaded where behaviour matters:
`fixtures/live_governance_contract_20261220.sql` (four-eyes, saver tracking, portal-entry gate, permission gate, worker
content hash) and the live audit trigger. Known stand-ins: `public.v_product_details` is a table (live: a view);
`regulatory.eaushadhi_qc_readiness_v1` is a simplified stub (NOT_READY without evidence binding, READY_PROVISIONAL with a
provisional lab basis, else READY); some live indexes are absent. These are the limits of the evidence: the suites prove the
candidate's logic and contracts, **not** behaviour of the production catalog, and nothing was run against production.

## Result — 2026-12-20, PostgreSQL 16 disposable cluster

| Suite | Assertions | Edge cases |
|---|---:|---|
| 00_fixture + 2 migrations | — | applies cleanly; hardening re-applies idempotently |
| 01_migration_acceptance | 15 | additive-only, no snapshot/flag columns, grants, anon hardening, empty-DB |
| 02_inventory_source_acceptance | 41 | 1 multi-SKU, 2 duplicate/ambiguous identity, 3 no source, 4 partial source, 26 empty programme, 28 non-applicable vs missing |
| 03_preparation_validation_acceptance | 45 | 5 missing attachment, 6 invalid document bytes, 7 missing mapping, 8 candidate mapping unverified, 14 repeated bulk prep, 15 verified data preserved |
| 04_permissions_four_eyes_acceptance | 45 | 10 self-approval, 12 viewer mutation, 13 anonymous RPC, 29/30 authority gate |
| 05_version_hash_audit_acceptance | 23 | 9 verified source changed after approval, 11 stale row version, 24 source changed after payload freeze |
| 06_qc_evidence_acceptance | 23 | 6 report bytes, 16 missing/impossible QC dates, 17 OUT lab without evidence, 18 provisional shown as verified |
| 07_portal_lifecycle_acceptance | 39 | 19 PD verified only, 20 composition already verified, 21 active run, 22 ambiguous Save, 23 duplicate portal row, 25 completed stage repeat, 29 non-262 execution, 30 final Submit |
| 08_completeness_acceptance | 23 | 27 summary ↔ drill-down reconciliation (40-product mix) |
| 09_idempotency_concurrency_acceptance | 20 | two-session races (dblink) |
| 10_scale_acceptance | 10 | 4,000 products; PERF lines |
| **Total** | **284 passed, 0 failed** | all 30 listed edge cases covered |

Performance (best of 3, ms): n=1,000 view 25 · summary 216 · first page 255 · deep page 240 · single product 57;
n=4,000 view 39 · summary 769 · first page 607 · deep page 594 · single product 74. Growth is sub-linear to linear.
The view's wide expression triggers a ~10 s JIT compile at default settings; the read RPCs pin `jit = off`.

## Existing contract and CI checks (fresh baseline, not waived)

| Check | main `2d043763` | this branch |
|---|---|---|
| 8 named e-Aushadhi contract smokes (`node --test …`) | not run separately | **8/8 pass** |
| all 51 `scripts/eaushadhi-*-smoke.mjs` | 44 pass / 7 fail | 44 pass / 7 fail (identical set) |
| 79 scripts that reference `supabase/migrations` | 470 pass / 22 fail (493) | 469 pass / 23 fail (493): the one extra failure is `scripts/wp10-g2-safeguards/source.test.mjs` S6, see below |

**Merge blocker found (not waived, not edited): WP-10 G2 supabase-path guard.** `source.test.mjs` S6 (run by
`.github/workflows/wp10-g2-offline-verification.yml`) fails any branch that adds files under `supabase/` unless that
branch and the exact blob SHA of each file are pinned in `scripts/wp10-g2-safeguards/ei-approved-delta.mjs`
(Executive-Intelligence/Costing lanes). The ten new/registered migration files on this branch are therefore rejected
("new registration only on the owner-approved server lane"). That guard, its pins and its workflow are outside the
authorised paths for this package, so they were not touched. To merge, the owner/architect must add an approved
e-Aushadhi server lane (branch + blob pins) in a separate, explicitly authorised change. The same guard would reject
PR #122's nine migration files. Until then the draft PR's `wp10-g2-offline-verification` check is expected to fail.

The seven e-Aushadhi smoke failures are client/UX/packaging files this package does not touch
(`ux10-consistency, ux6-layout, ux61-card-colours, ux62-controls, ux7-composition-table, ux91-composition-toolbar,
worker-packaging`) and fail identically on main. No historical failure was waived or edited; the "63 historical failures"
figure from the brief was not reproduced by these commands and is not claimed. The repository's `.github/workflows` have no
e-Aushadhi SQL workflow; the new runner is the SQL regression gate.

## Not run / out of scope

Production deployment, production writes, portal operation, native Save, final Submit, and any browser/Electron run were not
performed. `eaushadhi-qc-report-verify` was not changed (no defect proven). Supabase MCP access to production was SELECT-only.
