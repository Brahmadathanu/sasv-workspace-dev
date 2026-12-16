# Periodic reporting server verification · 15 December 2026

[PR 621](https://github.com/Brahmadathanu/sasv-workspace-dev/pull/621) continues 35e787b6 against fetched main 00e36815. This receipt supersedes the initial candidate ledger. **Management release and WIP certification have independent gates.** The additive migration has passed isolated tests. Production migration 20261215174138 is live. [Claude implementation reference](PERIODIC_REPORTING_CLAUDE.md) and the adjacent fixture capture describe this revision.

## Production release · 15 December 2026

Supabase project `qhmoqtxpeasamtlxaoak` recorded one additive migration, `20261215174138_ei_periodic_reporting_v1.sql`. The file timestamp tracks the version returned by Supabase. The SQL body is unchanged from the reviewed branch. All six public RPCs grant execution to authenticated callers, deny anon and keep the private schema inaccessible. The authenticated role still has an eight-second default. Only generation has the 30-second function setting.

[Hosted CI run 49605338707](https://github.com/Brahmadathanu/sasv-workspace-dev/actions/runs/49605338707) passed on PostgreSQL 16 and 17 with PostgREST 16.8, signed disposable JWTs, anonymous and restricted callers, all six RPCs, page checks, WIP refusal and rollback. The delayed monthly generation took 9.009 and 9.007 seconds respectively under an eight-second base timeout. The fixture checks the active generation setting is 30 seconds. This delay exists only in the disposable test.

Production tests called all six functions through SQL under SET LOCAL ROLE authenticated with transaction-local claims and existing issuer permissions. Publication, repeat publication and the second 200-row pipeline page were checked against each frozen version. Every test transaction rolled back. The post-check found zero retained snapshots and zero WIP close records. An unassigned subject was denied. An additional Finance and costing context could preview planned profitability and received NO_CUTOFF_EVIDENCE on WIP. WIP generation failed with 55000. Management generation with KYC access but no KYC export was denied with 42501 as designed.

| Production period | Generate s | Retrieve ms | Page ms | Publish ms | Document bytes |
|---|---:|---:|---:|---:|---:|
| daily | 4.801 | 45.9 | 77.9 | 46.9 | 5704923 |
| weekly | 6.246 | 47.3 | 80.9 | 52.1 | 6592167 |
| monthly | 11.503 | 51.3 | 81.9 | 52.3 | 7270195 |

These are single server-side observations for the representative dates below. All included 2,683 pipeline rows. The issuer lacked costing, plan, KYC and material-constraint rights. Their withheld sections were not timed at full scope. HTTP transfer is excluded. The production SQL connector does not provide an issuer's signed HTTP session. A production gateway check of signed-in monthly generation past eight seconds remains outstanding. The hosted signed HTTP checks and the production SQL tests are separate evidence.

## Implementation and recovery

- `supabase/migrations/20261215174138_ei_periodic_reporting_v1.sql` adds six authenticated RPCs, private scoped adapters, a close evidence table and issuer-owned snapshots. No historical replay, existing RPC replacements, paid resources, jobs or distribution.
- Under `scripts/periodic-reporting/`, run fixture.sql, candidate_v1.sql (psql includes the migration), context_acceptance.sql, authenticated_acceptance.sql, scale_acceptance.sql and benchmark.sql with `psql -X -v ON_ERROR_STOP=1` against a new disposable cluster only. Use a cluster with no existing Supabase roles. Assertions use closed periods through 14 December 2026 and require a later IST clock. The fixture supplies EI signatures and synthetic source results. It cannot establish production performance or production RLS behavior.
- The deployed migration is already recorded. Do not replay it. The schema reload notification was included. No protected file changes.
- Roll back with `scripts/periodic-reporting/rollback.sql`. This removes public entry points, reloads the API schema and preserves close evidence, private helpers and issued versions for audit. Re-enable only the public definitions and their grants after review. Never drop the private schema as routine rollback.

## Owner refinement and release acceptance

Collections and payments appear in all three management reports. Realized profitability appears in the monthly report. All three retain the v1 section RPC. An authorized request returns `status=COMING_SOON`, `reason=SOURCE_INTEGRATION_PENDING`, `source=null` and `data=null`. Permissions are checked before this branch. Restricted calls return WITHHELD without the pending reason. No estimates or balance-derived flows are permitted.

These planned integrations do not count as failures and do not delay management release. The separate WIP gate cannot prevent management generation or publication. Missing evidence from an existing source stays UNAVAILABLE. PROVISIONAL denotes observed but uncertified evidence. CERTIFIED requires all applicable checks. PARTIAL and NOT_APPLICABLE retain their prior meanings. See the client package for display and export tests.

### Authenticated and scale verification after the refinement

The isolated tests on both versions verified the three planned sections in previews, snapshots, manifests and pages, including permission precedence. All three management documents published without a WIP close. The separate WIP request failed closed. The gateway test used a non-superuser session, SET ROLE, transaction-local simulated claims and fixed fixture rights. All six new RPCs ran. Issuer, restricted viewer, denied entry, cross-issuer retrieval and anonymous ACL tests passed. This does not test JWT signature verification or HTTP routing.

| Isolated scale test | Daily ms | Weekly ms | Monthly ms | Retrieve ms | Late material page ms | Publish ms |
|---|---:|---:|---:|---:|---:|---:|
| PostgreSQL 16.14 | 1231.797 | 692.665 | 1251.943 | 65.640 | 97.959 | 69.535 |
| PostgreSQL 17.10 | 774.934 | 616.719 | 738.329 | 48.370 | 73.101 | 52.496 |

Each synthetic monthly document measured 10,612,631 bytes. At 200 rows per page, all 50 pages across 2,683 pipeline, 6,582 material and 584 SKU rows matched the frozen document in order. Synthetic timings include application SQL and storage but exclude production source query cost. The renderer aggregates sections once and reuses monthly sales for MTD. The benchmark retains the original source stubs outside the rolled-back scale test.

A separate live read-only run used an existing authenticated issuer context with EI edit, Finance export and full lens access. KYC and costing access were false. A subject without grants returned false for entry, Finance and export. EXPLAIN ANALYZE of combined EI reads measured 5,252.062 ms daily, 6,218.991 ms weekly and 11,714.996 ms monthly. This stress sample included production value in the monthly projection as an existing EI source, even though periodic costing would be withheld for this issuer. It omitted the new cohort, constraints, procurement, snapshot writes and HTTP transfer. These are source timings, not an end-to-end service level.

The authenticated role default is 8 seconds. The migration sets a [function-level REST statement timeout](https://supabase.com/docs/guides/database/postgres/timeouts) of 30 seconds on generation only. There is no role or global change. Confirm the target PostgREST instance honors this setting, then verify signed-in generation, paged retrieval, revocation and publication with production-scale data before activation. The release checks above supersede this pre-deployment estimate. No WIP approval is needed for this management verification.

## Executed checks

PostgreSQL 16.14 and 17.10 each passed 50 context and lifecycle assertion sites plus explicit exception tests. Coverage includes IST midnight, rolling over leap February, fiscal year and prior week, open/invalid periods, absent versus zero, cohort deduplication, SKU/batch identity, reservations, cost and WIP qualification, issue, freeze, paging and repeat publication. Anonymous execution, external reviewer, denied entry, missing lenses, missing export or Finance export, another issuer and changed rights were denied. Rollback left one issued version on each cluster and removed generation. Node/Chromium R8 access 20/20 and production alerts plus alerts redesign 80/80 passed with no skips. These are the targeted regressions.

| Isolated run | Daily ms | Weekly ms | Monthly ms | Monthly retrieval ms |
|---|---:|---:|---:|---:|
| 16 | 8.662 | 7.795 | 5.796 | 0.743 |
| 17 | 8.481 | 5.800 | 5.577 | 0.505 |

Single observations, 19,195-byte synthetic monthly response. The server freezes only formal generations. Live previews are independent reads. No retention policy or audience wider than the issuer was assumed.

## Live read-only reconciliation

Supabase qhmoqtxpeasamtlxaoak, PostgreSQL 17.4. Source checks used read-only SQL including a transaction-local authenticated role with existing full-lens entitlements. No login tokens or account identifiers were exported. This tests installed source contracts, not the new API or a signed-in client. An unassigned authenticated subject had entry false. Anonymous execution privileges were false on EI sales groups and production. The full-lens sample had export, no entry edit and no KYC. Four active-record candidates had EI edit and export in the permission lookup. This does not authorize distribution.

| Inclusive IST dates | Mapped observations | Observed billed INR | Ambiguous |
|---|---:|---:|---:|
| 2026-12-14 – 2026-12-14 | 472 | 697234.34 | 0 |
| 2026-12-07 – 2026-12-13 | 2199 | 3372072.23 | 0 |
| 2026-11-01 – 2026-11-30 | 8754 | 14084965.10 | 0 |
| 2026-04-01 – 2026-11-30 | 71906 | 134026364.33 | 0 |
| 2025-04-01 – 2025-11-30 | 73399 | 135688815.25 | 0 |

Each amount matched the projection and identity joins in the deployed group reader. Daily region and weekly product scopes agreed. November region/product/SKU complete exports returned 2/461/584 rows and each scope agreed to the paise. Mapped October 16,157,016.49, November 2025 16,557,000.40 and preceding week 3,043,830.83 are comparison observations only. November import completeness and refresh remained NOT_CERTIFIED. Do not infer growth or missing days as zero.

November production summary and independent receipts agreed at 9,123.41 Kg, 6,395.2 L and 75,000 Nos. Operations agreed at 115,578 filled packs and 110,170 FG transfer packs. Complete reads returned 104 manufacturing and 376 SKU records. Exceptions had 70 rows. Applied cohort query returned 81 batches, 80 linked, 14 with qualifying positive November receipts after or on mapping (17.284% observed). This is not proof of completion. Cost status was BULK_RECEIPT_COVERED_REFERENCE with PARTIAL_COVERAGE, plan value UNAVAILABLE_PENDING_FROZEN_PLAN and transfer NOT_CHECKED_BY_BOOK_TOTAL.

Current pipeline returned 2,683 rows including 2,304 transferred-only, 197 not initiated, 116 WIP, 49 bulk, 8 bottled and 9 mixed. 91 WIP had past due dates. Mixed is left unclassified for delay. Current queue query for December excluded older months. RM had 2,810 pending with available stock, 461 recorded gaps without receiving coverage, 978 reservation/evidence reviews and 874 other reviews. The separate ready/receiving snapshot columns were null. PM had 117 physical gaps, 824 pending with available stock, 469 reservation/evidence reviews and 49 other reviews. Never sum line quantities across materials. November purchases had 345 distinct voucher facts with amounts totaling INR 6,485,880.88. The lifetime item summary filtered by last purchase would misstate period flow.

Finance and FG positions dated 15 December, materials report date 15 December with individual source dates. Alerts returned PARTIAL_CATALOGUE with 14 unavailable. The owner has designated collections, payments and realized profitability as planned integrations. KYC stays aggregate and entitlement-gated. Historical finance and inventory snapshots cannot be reconstructed by changing the report anchor.

Single live EXPLAIN ANALYZE observations in ms were 62.325 for November mapped sales, 2,059.341 for the current complete pipeline (5,099,060 bytes in a separate read) and 4,077.728 for a combined projection of three November territory exports, two FYTD production summaries, Finance, materials, FG and alerts. Full generation may exceed API timeouts. No live end-to-end claim.

## WIP-only Finance acceptance and release decisions

The unchanged [source workbook](https://docs.google.com/spreadsheets/d/1LNwoVEkfT1JCbiTS_G3bpw0ObbjCaplTr2_GhEqOjeo/edit) displayed DEC 2026 via TODAY()-6. It supplies no approved November close. For reproducibility export unformatted Sheets value arrays in original order including headings, with keys rm (RM RATES A:B), prices (PRODUCT PRICE AT DIFFERENT STAGES A:F), medicines (WIP MEDICINES A:V), stock (FG AND BOTTLED STOCK A:N), siddha (SIDDHA WIP A:F) and statement (MONTHLY CONSOLIDATED WIP REPORT A:M). Pipe this JSON into normalize_wip.py. Bind its inputs and expected JSON arrays to periodic_private.value_wip in isolation. Preserve numeric text. Do not commit source rows. At an approved cutoff only, a database custodian may load those arrays, period_end, exclusive IST cutoff, source_revision and the documented finance_approval into periodic_private.wip_close. No client write path exists.

205 normalized rows from the relevant workbook ranges reproduced the three observed subtotals 8,227,642.428020614 / 3,731,255.433832993 / 672,500.344293486 and combined 12,631,398.206147093 within INR 0.0000001. Exactly 138 of 139 rows matched all 13 cells at this tolerance. Sudhipathram Kashayam Tablet has 10,000 Nos, missing lookup UOM and rate. Its final and total values remain null versus spreadsheet zeros. The authoritative combined total is therefore null. The 46 review items include unit and policy issues even when arithmetic agrees.

- Of 19 pending rows, first-rate versus summed batch values differed by zero. A repeated Siddha Kayathirumeni Thailam batch 41 carries INR 30,243.244660653 twice. Verify identity before any deduplication. No FG/Siddha overlap among valued lines.
- Vathakesari Thailam has signed value −95.0840372652. ABS increases it by 190.1680745303. Koottu Kuzhambu SP885 has no deduction match, leaving workbook value 9,010.26911003935. Workbook arithmetic remains diagnostic. No automatic policy override.
- 51 included lines have UOM conflicts including missing report UOM. 24 excluded unrated Siddha rows sum to 510.665 Kg. Six unpriced RM lines in the larger requirements range did not match the 19 pending rows. Confirm conversions, missing rates and scope against an approved frozen extract.
- Finance must establish the cutoff and resolve or document the exceptions above before certification. Current gates require clean evidence and parity. An exception policy that permits unresolved differences requires an explicit policy change. Broader audiences and financial certification remain outside this management release. No external delivery, scheduling or workbook change occurred.
