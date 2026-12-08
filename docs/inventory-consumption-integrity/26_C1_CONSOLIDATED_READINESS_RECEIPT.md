# 26 — Consolidated C1 readiness receipt and cutover decision (2026-12-08)

Supersedes the readiness statements in receipts 24 and 25. Branch `feat/inventory-canonical-movement-etl`, draft PR #573 (not merged, no reader switched, no legacy retired).

## 1. Migration pin closure (64 files)
- Scope: all 64 migration files added by PR #573 (the 61 in the earlier proposal plus the three C1 corrective migrations). Verified against the PR changed-file list: 64 added, 0 modified, 0 extra, 0 omitted.
- Pins: exact path + exact LF-normalised SHA-256 + exact head branch `feat/inventory-canonical-movement-etl` in `REVIEWED_INVENTORY_CANONICAL_MIGRATION_PINS` (`scripts/lib/pec-protected-path-guard.mjs`). Manifest: `prepared/PEC_GUARD_MIGRATION_PIN_MANIFEST.json`. No wildcard, no policy relaxation, no uncommitted-file exemption. The 61-file proposal hashes were all reproduced unchanged.
- Guard tests: `scripts/pec-protected-path-guard.test.mjs` now 334/334. Every pinned file is tested for exact acceptance, CRLF checkout acceptance, one-line addition rejected, byte change rejected, other branch rejected, staging rejected, no context rejected, unreadable rejected; plus a 65th unreviewed file, a version-shifted path, content under another path, `public/sw.js` and undefined-context cases all rejected.

## 2. Reconciliation with the live registered migration history (Supabase `supabase_migrations.schema_migrations`)
| Result | Files | Detail |
|---|---|---|
| Byte-identical to registered text | 55 | same version, same name, same content |
| Whitespace-only difference | 3 | `20261207102742`, `20261208061615`, `20261208064307` (trailing newline); statements identical |
| Comment-only difference | 6 | `20261205165747`, `20261205165830`, `20261205165834` (inline or header comments not stored) and the three C1 migrations (applied with the header comment omitted); all executable text identical after comment and whitespace normalisation |
| Not registered | 0 | |
- Mismatch found and resolved: the three C1 migrations were applied through the Supabase migration API, which registered them as `20261208111825`, `20261208111900`, `20261208111917`, while the committed files were named `…120000/120100/120200`. A later `db push` would have seen the committed versions as unapplied and re-run them (the priority migration would fail its anchor assertions). The files were renamed (content and hashes unchanged) to the registered versions. No migration was reapplied and the registry was not edited.
- The three C1 migrations were executed once each: fingerprint v2 (49 rows migrated), priority view and generation function, integrity rules.

## 3. Rates: current versus the pre-Maltodextrin baseline
| Window | Qualified now (VALID + VERIFIED_ZERO) | Baseline | Difference |
|---|---|---|---|
| 3 months | 411 + 985 = **1,396** | 1,396 | 0 |
| 6 months | 9 + 65 = **74** | 74 | 0 |
| 12 months | 8 + 64 = **72** | 72 | 0 |
No differences to explain. Fire Wood (item 283) is VALID at 3/6/12 months, fresh, authoritative; April 8,550 Kg, May verified zero, June 105,000 Kg, 3-month average 38,483.33 Kg and 6-month average 48,525 Kg all reproduce from the projection; authoritative movement lines were not touched.

## 4. Correction of the "1,626 unresolved items" figure
That figure in receipt 25 was my arithmetic error (it added 3-month-unresolved items to items that were valid at 3 months). The correct unresolved counts equal the baseline: **3 months 1,223 (+1 classification-incomplete); 6 months 2,546; 12 months 2,546 (+2 classification-incomplete)**, i.e. 2,620 items minus the qualified ones. By category: RM 1,223 items unresolved at 3, 6 and 12 months; PM 1,323 items clear at 3 months and unresolved at 6 and 12; IND 74 items qualified at every window. Source evidence: the withholding is exactly the governed category-scoped unresolved demand lines in the window: 26 RM-category lines (5 in the 3-month window, 13 in 6, 26 in 12) and 21 PM-category lines (0 in 3, 3 in 6, 21 in 12). Those 26 RM lines are the dispositions migrated to fingerprint v2. They remain governed exceptions until their identities are resolved by owner evidence, not by this package. Two global lines (2026-12-07) and four (2025-11) sit outside every window.

## 5. PG17 fixture statement reconciled
Receipt 25 correctly said the fingerprint migration passed 15 isolated PG17 checks (re-run after the rename: `FINGERPRINT_V2_FIXTURE_PASS`). My later statement that the migrations "were not tested through PG17" referred to the priority and alert migrations, which at that time had only schema-checked and live-checked. Now closed: `scripts/inv-integrity-alerts-pg17.sh` runs 22 checks on the alert migration (each rule fires and clears, recording, cron rewiring, privileges: `ALERTS_FIXTURE_PASS`). The priority migration rewrites live view and function text, so a stub fixture would not prove it; it is covered by exact-anchor assertions in the migration, a static test (`scripts/inv-c1-corrective-package.test.mjs`, 8/8) and live checks: all 289 unavailable lines score exactly 50 (191 unavailable demand, 98 unavailable stock), 816 available lines keep tiers 10 to 100, old 70/20 rules gone from both definitions.

## 6. Other verification
- Projection: dirty months 0, last publication 11:20:12 UTC after the migrations, refresh job succeeds every 5 minutes.
- Integrity exceptions: none (`app_private.inv_integrity_exceptions()` returns no rows). Cron 75 was rewired at 11:3x UTC; its first scheduled run with the recorder is 12:15 UTC (a failure there would raise a cron error; none is expected, the function is fixture-tested).
- Neutral MOS: unknown demand or unverified stock no longer creates urgency or suppression. Only the priority view and generation function changed; MRP, JIT, CCF and rate objects were untouched. Regression: `inventory-consumer-preview` 2/2 and `inventory-preview-session` 5/5 pass.

## 7. CI (PR #573)
- Head `c29dfa2c`: `integrated-pec` failed. Cause: `main` had advanced by six migrations (`20261207030833`, `…033049`, `…033154`, `…151410`, `…151516`, `20261208052044`) that the branch lacked, so the guard saw them as unauthorised differences. Not a pin defect and none of the 64 pinned files was implicated.
- Resolution: `origin/main` merged into the branch (clean, no conflicts; branch update only, PR not merged). `public/sw.js` still equals the approved pin `a6caffaa…`; guard tests 341/341.
- Head `7ab2eee6` (merge): **all 16 checks pass, 1 skipped (Pages changed, not applicable)**, including `integrated-pec`, `concurrency-harness`, `pg17-fixture`, `offline-regression`, `mock-sw`, `contract`, `client`.
- Later documentation-only commits re-run the same checks; they change no pinned or protected path.

## 8. Milestones and Approval C1 cutover decision
- **Milestone 11 (CI/dependency closure): ACCEPTED** on the green run above. Formal progress **9/14**.
- Completed for C1: canonical ETL and receipts, qualified-rate logic, dependency-specific fingerprint with evidence-backed migration, neutral MOS, integrity exception rules, projection freshness and invalidation, retry caps, migration pin closure and registry reconciliation, regression tests and isolated PG17 fixtures.
- Governed residual exceptions (not C1 blockers): RM category (1,223 items) unresolved at 3/6/12 months and PM category (1,323) unresolved at 6/12 months because of the 26 RM and 21 PM category-scoped unresolved lines; items 1 of 3-month and 2 of 12-month classification-incomplete; two 2026-12-07 global lines outside all windows. These withhold rather than mislead; they clear only with owner identity evidence.
- Operational follow-up (no approval needed): confirm the first cron 75 run with the recorder (12:15 UTC) shows no error.
- Deferred to C2: Windows acceptance, physical stock certification (Fire Wood 200,840 Kg boundary), shared XML reuse. External alert delivery deferred.
- **Indispensable blockers to C1 cutover: none outstanding in engineering.** The only remaining gate is your explicit Approval C1.
- **Decision requested: Approval C1** — authorise switching production readers to the canonical consumption and qualified-rate outputs (rates only where status is VALID or VERIFIED_ZERO; unresolved items remain withheld; neutral MOS 50 for unavailable inputs), and merge of PR #573 on that approval. Legacy retirement (D1) remains separate and unrequested.
