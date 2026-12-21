# E-AUSHADHI — SERVER FINAL REGRESSION RECEIPT (EA-SERVER-FINAL, 20 December 2026)

## How to run

```bash
# 1. Any disposable PostgreSQL 15/16/17 cluster you may freely create databases in (superuser or CREATEDB + CREATEROLE).
# 2. The runner NEVER defaults to a database: the URL is mandatory and URLs that look like hosted Supabase/production are refused.
EAUSHADHI_TEST_PG_URL='postgres://USER@HOST:PORT/postgres' node scripts/eaushadhi-server-final-regression.mjs
#    EAUSHADHI_KEEP_DB=1 keeps the generated database eaushadhi_reg_<hex> for inspection.
```

The runner (a) runs three pre-gates, (b) creates `eaushadhi_reg_<random>`, (c) loads `00_fixture.sql`, (d) applies the two
candidate migrations, (e) runs suites 01…13 in order, **stopping at the first failing suite** and exiting non-zero, and
(f) drops the database. Assertions are `ASSERT_PASS|name` notices; a failure raises `ASSERT_FAIL|name` and aborts the suite.

Pre-gates: (1) the sixteen reconciled historical migrations are byte-identical to the recorded live-ledger statement MD5
(`docs/eaushadhi/wp07/pr122-reconciliation/live-md5-manifest.tsv`); (2) every committed change lies inside the authorised
path allow-list; (3) no existing migration file was edited or deleted.

## Fixture honesty

The production schema cannot be replayed from the repository, so the fixture builds the minimum Supabase shell (roles, `auth.uid()`,
extensions) and structural stand-ins for the live tables, with the live production default-ACL, table/view/function privilege and
RLS profile (`catalog/12_grants.sql`), verified against a read-only production fingerprint. Verbatim live code is loaded where
behaviour matters (four-eyes, portal-entry gate, permission gate, audit trigger), **including the authoritative live
`regulatory.eaushadhi_qc_readiness_v1`** (an earlier revision of this receipt called it simplified; that was stale — the fixture loads the live
definition, whose md5 `36c977dd…` equals production's, together with `evidence_recheck` and `fact_evidence_reasons`).
All 17 regulatory function definitions equal production; full catalog equivalence is NOT claimed. Known stand-ins: `public.v_product_details` is a
table (live: security_invoker view); `public.products` and `public.user_permissions_canonical` are reduced stand-ins (columns, constraints, indexes, triggers and RLS text differ) and the `regulatory.licensed_product_scope` view text differs; some live indexes are absent;
platform-managed memberships (`postgres`, `supabase_storage_admin`) and the `supabase_admin` default ACL are not reproducible;
MAINTAIN privilege exists only on PG17+. The suites prove the candidate's logic and its authorization profile against the
production-shaped catalog, not behaviour of production itself. Nothing was run against production.

## Result — 2026-12-20, final continuation

**365 / 365 assertions, 16 files, 0 failures — on PostgreSQL 16.15 and on PostgreSQL 17.12** (production is 17.4: same major,
different patch; the conda 17.12 build has no JIT provider, so JIT evidence is from PG16).

| Suite | Assertions |
|---|---:|
| 01 migration acceptance | 15 |
| 02 inventory/source | 41 |
| 03 preparation/validation | 66 |
| 04 permissions/four-eyes | 45 |
| 05 version/hash/audit | 23 |
| 06 QC evidence | 24 |
| 07 portal lifecycle | 39 |
| 08 completeness/reconciliation | 23 |
| 09 idempotency/concurrency (dblink) | 20 |
| 10 scale (4,000 products) | 10 |
| 11 closure (A1/A2, 262, readiness) | 29 |
| 12 supporting-document verifier | 22 |
| 13 production authorization compatibility | 8 |
| **Total** | **365** |

Also: `scripts/eaushadhi-server-runner-safety.test.mjs` + `scripts/eaushadhi-server-support-doc-verify.test.mjs` — 18/18 pass.
Pre-gates: parity 16/16 byte-identical, path allow-list OK, no existing migration edited.

Performance and JIT: see contract §9 (`bench/perf_evidence.sql`).

## Existing contract and CI checks (fresh `origin/main` `11614120`, same commands, not waived)

| Check | main | this branch |
|---|---|---|
| 8 named contract tests | 8/8 | **8/8** |
| 51 `eaushadhi-*-smoke.mjs` | 44 pass / 7 fail | 44 pass / 7 fail (identical set) |
| 78 migration-scanning scripts | 472 pass / 24 fail | identical set of failures (one `c2-serving-fixture` flake passes 3/3 on re-run on both) |

The seven smoke failures are client/UX/packaging files this package does not touch (`ux10-consistency, ux6-layout,
ux61-card-colours, ux62-controls, ux7-composition-table, ux91-composition-toolbar, worker-packaging`) and fail identically on main.

## WP-10 G2 safeguard lane (S6)

An approved e-Aushadhi server lane exists in `scripts/wp10-g2-safeguards/ei-approved-delta.mjs` with controls EA1–EA9 in
`source.test.mjs`. Change types: NEW_MIGRATION, HISTORICAL_REGISTRATION (the two foundation paths), SERVER_TEST, EDGE_FUNCTION
(the exact support-doc-verify path), CONFIG_ENTRY (the single `supabase/config.toml` modification adding `[functions.eaushadhi-support-doc-verify] verify_jwt = true`; the only admitted status-M path; controls EA10 exact blob/status and EA11 exact diff content). 43 pins. Blob pins are generated by `node scripts/eaushadhi-server-pins.mjs` only after the last
`supabase/` change is committed, and checked by `--check`; see the final report for the exact SHA and results.
The dirty CRLF EI migration is never exempted.

## Not run / out of scope

Production deployment, production writes, portal operation, native Save, final Submit, and any browser/Electron run were not
performed. `eaushadhi-qc-report-verify` was not changed (no defect proven). Supabase MCP access to production was SELECT-only.

## Final deployment resolution — 21 December 2026

- **Re-versioning.** `20261220143000_…` -> `20261221120000_eaushadhi_server_final_projection.sql`; `20261220143100_…` -> `20261221120100_eaushadhi_anon_rpc_execute_hardening.sql`
  (live ledger: 947 entries, latest `20261220151237`). `git mv` only: git blobs `cbc988b3…` / `679face7…` and MD5 `de1dee3b…` / `8f8c1004…` are identical before and after.
  Regression references, the pin generator, the safeguard pins and the contract were updated; no SQL changed.
- **Production grants fingerprint, completed (read-only, 2026-12-21).** All 143 oracle rows equal production: 38 column-privilege, 38 relation-owner/RLS, 38 relation-privilege
  rows, the 19 modelled function rows (EXECUTE, owner, SECURITY DEFINER, search_path), role attributes, the three authenticator memberships and the three schema grants.
  The additional rows seen in the current production query are **not discrepancies**: the production catalogue has 142 e-Aushadhi/regulatory functions (100 `rpc_eaushadhi_*`, 41 in
  `regulatory`) against the 19 the isolated catalogue models (the other 123 are legacy RPCs outside this fixture, covered by the anon-hardening migration list and the catalog
  fingerprint), plus production-only platform memberships (`postgres`, `supabase_storage_admin`) and default ACLs that a disposable cluster cannot hold.
- Regression after re-versioning: see the final report (365/365 on PG16 and PG17).
