# Management Alerts R8 production recovery closure

**Current deployed contract.** Use the [R8 deployed Claude handover](MANAGEMENT_ALERTS_R8_DEPLOYED_CLAUDE_HANDOVER.md) and [evidence and metadata production closure receipt](MANAGEMENT_ALERTS_R8_EVIDENCE_METADATA_PRODUCTION_RECEIPT_20261211.md). The recovery cutover, catalogue and original dispatcher acceptance are recorded below.

## Verified production cutover

| Registered migration | SHA-256 of registered SQL |
|---|---|
| `20261211034319_ei_r8_management_alerts_performance_recovery` | `683e3902f321bdd488e51aa2738ae2e13dae14f7b73d4d5d31659f7ac66b9422` |
| `20261211034757_ei_r8_management_alerts_reporting_dispatcher` | `7c2dc94e6f4389cb98cad74d2cb1c931dc075548e5d66ebd1505b794c2515fed` |

The owner-approved recovery bytes are unchanged from `e15a4e9fe31b9468266ccef30ae7c478040e7089`. The live public function fingerprint advanced from `659c78ef5c5a5b6e2351b313f24dc0fe` to `1453ff7284300b61dc8cf93273308bdb`. The postgres owner, invoker status, STABLE, explicit search path/IST setting and original public ACL were preserved. The two historical 11 December activation/rollback registrations remain unchanged. The new dispatcher was installed paused, first seeded at 03:48:16 UTC, then enabled while the remaining scopes were populated. Automatic minute ticks completed all 30 scope publications for six executives by approximately 03:52:09 UTC.

The authenticated 33-row response matched all fields of the accepted computation alongside all fields of the ten-row baseline. There were **33 PUBLISHED**, 19 source-assessed and 14 source-unavailable rows for the observed full-lens actor. There were no missing publications in that response. Source examples were 2,377 Finance bills and INR 9,196,295.78 above 90 days, 1,976 bills and INR 7,144,103.78 above 180 days, and 32 significant aged debtors. FG had 230 low-cover and 281 excess-cover positions in 1,197 observed positions. Another 329 of 1,526 demand positions lacked explicit stock evidence. Zero stock remained unavailable. Sales had one unconfirmed day among 20 comparison dates. The new daily load can await its next scheduled projection refresh under the approved evidence rule, separate from the earlier reconciled discrepancy.

The hosted anonymous Data API probe returned PGRST106 for `app_private`. Anon has no RPC EXECUTE, an authenticated session without executive claims received 42501, and a full executive could query only five own verified rows under RLS. No authenticated write authority or dispatcher/publisher EXECUTE exists. The additional KYC actor received the Finance KYC drill; an actor without the KYC entitlement did not. The live eligible cohort has no partial-lens executive. Finance-only and changed-entitlement cases were verified with installed authenticated fixtures, including actor removal, external-reviewer change, missing, failed, expired, concurrent, older slot, retry and recovery outcomes.

### Actual installed performance and refresh load

| SQL-session measure | First call | Repeated calls | Payload |
|---|---:|---:|---:|
| Fresh ten-check baseline | 4,675.68 ms | 3,001.08–3,037.04 ms | 2,402 B |
| Live cached full-lens RPC | 20.36 ms | 14.16–14.73 ms | 49,493 B |
| Live full-lens with separate KYC entitlement | 36.64 ms | 28.34–28.52 ms | 33 keys |

Both retrieval targets passed in the observed SQL sessions. No browser RTT is represented. Separate Production Exceptions and Sales refresh probes retained warm observations near 100 ms and 86 ms before and after activation. Finance count probes remained within the earlier sample range. No unapproved ingestion contention was injected, and these samples are limited to the observed workload.

| Domain | Initial per-slice observed range | Six-subject total |
|---|---:|---:|
| Finance | 464–1,046 ms | 3.50 s |
| Finished Goods | 2,447–4,184 ms | 16.60 s |
| Materials | 174–474 ms | 1.47 s |
| Production | 511–1,608 ms | 4.30 s |
| Sales | 1,334–2,022 ms | 8.99 s |

The initial cohort required 34.85 seconds of serial slice work over five reporting ticks, with 4.98–9.33 seconds per subject across domains. The measured Finance seed dispatch took 3,745.49 ms, with 25,035 shared-hit and 897 shared-read blocks, 38 dirtied blocks, ten written blocks and zero temp blocks. Physical footprint after seed was 32 KiB dispatcher receipts, 64 KiB status and 144 KiB verified payload storage including indexes. Ledger sizes include allocated PostgreSQL storage.

At 04:00 UTC, the routine dispatcher observed a newer accepted Materials reporting completion and renewed all six existing subjects automatically. Its tick took 3,512.73 ms including 3,431.27 ms of publication work. Fourteen authenticated cache reads overlapped that tick, took 18.66–186.75 ms, and returned all 33 rows. The 26-call series around the tick stayed below 187 ms with approximately 49.5 KB per response. Separately, one bounded FG publication succeeded in 2.55 seconds.

## Canonical catalogue in deployed rank order

| Rank | Key | Kind | Canonical title | Unit singular / plural | Meaning |
|---:|---|---|---|---|---|
| 10 | `production.overdue_wip` | BUSINESS | Overdue work in process | WIP batch / WIP batches | WIP batches with a known due date before the assessment date. |
| 20 | `sales.net_returns` | BUSINESS | SKUs with net recorded returns | SKU / SKUs | SKUs with negative net recorded billed package movement. |
| 30 | `production.evidence_gaps` | DATA_INTEGRITY | Production records requiring evidence review | finding / findings | Receipt groups and SKU event rows flagged by Production Exceptions. |
| 40 | `fg.missing_log` | DATA_INTEGRITY | FG transfer groups missing production log | transfer group / transfer groups | Observed transfer groups flagged as missing a production log. |
| 50 | `fg.transfer_breakdown_mismatch` | DATA_INTEGRITY | FG transfer groups with different pack breakdowns | transfer group / transfer groups | Comparable transfer groups whose production and Tally pack breakdowns differ. |
| 60 | `inventory.valuation_gap` | DATA_INTEGRITY | Inventory valuation gaps | inventory item / inventory items | Inventory items with a missing quantity or a missing or invalid applicable rate. |
| 70 | `inventory.unclassified` | DATA_INTEGRITY | Unclassified inventory | inventory item / inventory items | Inventory items outside the canonical material classifications. |
| 80 | `inventory.duplicate_identity` | DATA_INTEGRITY | Duplicate inventory identities | report row / report rows | Extra report rows sharing an inventory identity. |
| 90 | `inventory.missing_identity` | DATA_INTEGRITY | Missing inventory identities | report row / report rows | Inventory report rows without an inventory identity. |
| 100 | `finance.debtor_kyc_incomplete` | DATA_INTEGRITY | Outstanding debtors without active KYC | debtor / debtors | Distinct outstanding debtor identities or normalized ledger names without active KYC. |
| 110 | `sales.missing_measures` | DATA_INTEGRITY | SKUs with missing recorded sales measures | SKU / SKUs | SKUs whose canonical Sales exception state is Missing Measures. |
| 120 | `sales.attribution_gaps` | DATA_INTEGRITY | Sales attribution and classification gaps | status partition / status partitions | Unresolved attribution status partitions where classified absolute sales coverage is below 100%. |
| 201 | `sales.overall_decline.mtd` | BUSINESS | Overall sales decline · MTD | organization / organizations | Net billed sales value against the equivalent elapsed period last year. |
| 202 | `sales.regional_decline.mtd` | BUSINESS | Regional sales decline · MTD | region / regions | Net billed sales value against the equivalent elapsed period last year. |
| 203 | `sales.selling_godown_decline.mtd` | BUSINESS | Selling-godown sales decline · MTD | selling godown / selling godowns | Net billed sales value against the equivalent elapsed period last year. |
| 204 | `sales.product_group_decline.mtd` | BUSINESS | Product-group sales decline · MTD | product group / product groups | Net billed sales value against the equivalent elapsed period last year. |
| 205 | `sales.product_decline.mtd` | BUSINESS | Product sales decline · MTD | product / products | Net billed sales value against the equivalent elapsed period last year. |
| 206 | `sales.product_growth.mtd` | BUSINESS | Product sales growth opportunity · MTD | product / products | Net billed sales value against the equivalent elapsed period last year. |
| 211 | `sales.overall_decline.fytd` | BUSINESS | Overall sales decline · FYTD | organization / organizations | Net billed sales value against the equivalent elapsed period last year. |
| 212 | `sales.regional_decline.fytd` | BUSINESS | Regional sales decline · FYTD | region / regions | Net billed sales value against the equivalent elapsed period last year. |
| 213 | `sales.selling_godown_decline.fytd` | BUSINESS | Selling-godown sales decline · FYTD | selling godown / selling godowns | Net billed sales value against the equivalent elapsed period last year. |
| 214 | `sales.product_group_decline.fytd` | BUSINESS | Product-group sales decline · FYTD | product group / product groups | Net billed sales value against the equivalent elapsed period last year. |
| 215 | `sales.product_decline.fytd` | BUSINESS | Product sales decline · FYTD | product / products | Net billed sales value against the equivalent elapsed period last year. |
| 216 | `sales.product_growth.fytd` | BUSINESS | Product sales growth opportunity · FYTD | product / products | Net billed sales value against the equivalent elapsed period last year. |
| 230 | `sales.comparison_input_gaps` | DATA_INTEGRITY | Sales comparison evidence gaps | assessment day / assessment days | Matched MTD days with incomplete or unreconciled Sales mapping, source observations or load status. |
| 240 | `sales.projection_reconciliation` | DATA_INTEGRITY | Sales daily and monthly projection variance | projection comparison / projection comparisons | Amount reconciliation after the monthly projection has run against the latest observed daily load. |
| 250 | `finance.aged_90` | BUSINESS | Long-aged receivables | bill / bills | Signed receivable exposure measured from recorded bill dates. |
| 251 | `finance.aged_180` | BUSINESS | Very long-aged receivables | bill / bills | Signed receivable exposure measured from recorded bill dates. |
| 252 | `finance.significant_aged_debtors` | BUSINESS | Debtors with significant long-aged exposure | identified debtor / identified debtors | Identified debtors with at least INR 50,000 net receivable exposure aged above 90 days by bill date. |
| 260 | `fg.zero_demand_stock` | BUSINESS | Active demand with explicitly recorded zero stock | SKU and godown pair / SKU and godown pairs | Positive forecast and explicit zero stock for a listed selling SKU and godown. |
| 261 | `fg.low_demand_cover` | BUSINESS | Finished goods below one month of cover | SKU and godown pair / SKU and godown pairs | Explicit positive stock below one month of positive forecast at the selling godown. |
| 262 | `fg.excess_demand_cover` | BUSINESS | Finished goods above six months of cover | SKU and godown pair / SKU and godown pairs | Explicit stock above six months of positive forecast at the selling godown. |
| 263 | `fg.unobserved_demand_stock` | DATA_INTEGRITY | Demand positions without usable stock evidence | SKU and godown pair / SKU and godown pairs | Positive forecast positions without one valid explicit stock observation at that godown. |

## Installed server and reporting integration

The public entry point is `public.ei_management_alerts()`, no arguments, JSONB, STABLE and SECURITY INVOKER. PostgreSQL reads the subject's verified publication under RLS. The publisher computes under the subject's ordinary authenticated source permissions. The sole reporting job is `ei_r8_management_alerts_dispatch`, job 78, owned by postgres and scheduled once per minute. It is serialized with a dispatcher lock and per-subject/domain locks. Each tick starts up to six serial publications and starts no additional work once 22 seconds have elapsed. The limit does not change database timeouts. The private receipt table retains the most recent 128 nonempty ticks. Use its status and duration together with the job's run status and the per-domain last attempted and last verified timestamps. Only the reporting operator can access dispatch or publish functions.

| Domain | Completion signal used by the dispatcher | Maximum publication lease before Kolkata rollover |
|---|---|---|
| Sales | Accepted completed UPSERT_VREG_SALES or successful scheduled monthly projection refresh | 2 hours |
| Finance | Accepted completed Sundry Debtors parser whose date matches the latest available debtor snapshot | 8 hours |
| Finished Goods | Stock push after accepted stock parse for the observed snapshot date, successful baseline forecast closure, or transfer-view refresh following an accepted transfer finalization | 4 hours |
| Materials | Accepted RM, RMS, packing-material, consumables or fuel stock parse | 8 hours |
| Production | Successful canonical production priority queue reporting cycle. Lease renewal also rereads the authorized event-backed sources. | 45 minutes |

Reporting events are coalesced at a closed 15-minute bucket. A successful timer provides an execution signal. Rule-level source evidence and eligibility determine assessment completeness. The indexed recent Cron tail was selected after the original plan read 45,578 blocks. The bounded plan read 234 blocks in the preflight cold probe and took 175 ms. It uses no new operational index. Minute dispatch slots are deterministic. Failed publications retry after at least three minutes. Healthy leases are renewed within six minutes of deadline, with an explicit next-day refresh for a lease clipped at Kolkata midnight. This prevents repeatedly refreshing the same midnight-clipped lease during the last minutes of the day. The reporting job does not modify the existing job schedules or operational inputs.

The dispatcher discovers eligible subjects from canonical permissions each tick. Changes in the effective permission fingerprint or external-reviewer status invalidate old publication scope. Account removal cascades through private status and verified rows. Revocation stops retrieval immediately under the RPC gate and RLS. Each scope publishes or fails atomically. An expired or failed publication can retain its prior evidence date, while findings, financial amounts, entity details and navigation are withheld. A subsequent successful publication restores the current scope. The Kolkata rollover logic was exercised in the disposable PG fixture using a prior-date computation marker. A future natural midnight is independent of this daytime production acceptance window.

## Claude integration handover

Use the canonical RPC once for the current authorized view and reuse the same payload in Overview and originating analytical panels. Manual **Refresh View** retrieves the latest published assessment. The button carries no publication authority and does not trigger recomputation.

Top-level `catalogue=EXECUTIVE_REVIEW` and `coverage=PARTIAL_CATALOGUE` describe programme coverage. `expected_checks` enumerates rows visible to the caller. `checks_assessed` and `unavailable_checks` describe those rows. `served_at` is the interactive read timestamp. `generated_at` is the most recent matching computation across the authorized domains and may be null before seeding. Use per-row timestamps for source-age presentation.

Each row has the canonical `key`, `label`, `kind`, `area`, `rank`, `unit.singular/plural`, `findings`, `state` and `severity=REVIEW_ONLY`. Titles, explanations, implications and next steps come from `title`, `summary`, `implication` and `next_step` where provided. `scope` carries assessment basis and dates, source evidence date, current/prior dates, entity grain and completeness. `comparison` encodes positive prior-year basis, actual changes and both approved thresholds in INR and percent. `exposure_amount` uses signed exposure with currency/basis in `exposure_basis`. Finance age bands and significant-debtor populations overlap. Cross-period and cross-grain Sales monetary effects also overlap. Keep their totals separate. `denominator` is the eligible observed population when present. `affected_entities` is a bounded list of at most five selected canonical entities for applicable rules. A row's `condition=OPPORTUNITY` denotes qualifying positive growth, and severity remains REVIEW_ONLY.

Per-row `assessment_refresh` supplies `state`, `scheduled_for`, `last_attempt_at`, `last_attempt_status`, `computed_at`, `published_at` and `valid_until`. Render business state separately from delivery state.

| Delivery state | Client treatment |
|---|---|
| PUBLISHED | Show the authorized row as computed. A row can still be UNAVAILABLE because of incomplete source evidence. |
| MISSING | Show assessment unavailable while awaiting the first authorized publication. |
| STALE | Show assessment unavailable after its lease. Treat any retained evidence date as historical provenance. |
| REFRESH_FAILED | Show assessment unavailable and an appropriate neutral operational message. Retain any supplied previous evidence date. |

Never coerce null `findings` into zero. Zero can signify CLEAR only within the reported scope and evidence population. Existing authorized `deep_link` targets include Production Pipeline and Exceptions, Sales Exceptions and attribution, Materials exceptions, and Finance KYC when the additional entitlement is present. FG reconciliation retains its honest unavailable-navigation state. Follow supplied route fields and respect each destination's own authorization. Use the canonical row's kind, title, label, units, comparisons and findings in place of client-owned alert classifications, definitions, materiality calculations or money aggregation. Do not retire the separate authorized analytical views used for investigation.

Client acceptance should cover all 33 rows under full eligibility, permission-filtered counts, KYC navigation, zero versus null findings, stable ranks, positive opportunities, evidence and lease dates, all four delivery states, source-unavailable published rows, the ten legacy row fields, and a read-only Refresh View. Retain detailed analytical filters where no canonical deep link is supplied.

The finite follow-up register persists in the [Gate B source audit](MANAGEMENT_ALERTS_R8_GATE_B.md) and [first production receipt](MANAGEMENT_ALERTS_R8_PRODUCTION_RECEIPT_20261211.md). December 6 zero-sales certification, FYTD coverage, dormancy, FG upstream sparse-stock semantics, historical Finance and packing-material provenance remain separate dependencies. The prior Sales projection variance was reconciled.

## Governance, retention and rollback

The two registered recovery artifacts are mirrored byte-for-byte under `supabase/migrations/` and pinned to the reviewed branch, path and SHA-256. The earlier activation and rollback remain in the non-deployable historical ledger. Keep those production registry entries intact. The historical files remain audit and isolated-fixture inputs. They are excluded from deployment discovery.

The active reporting job has no additional application-role authority. An RLS-without-policy advisory on the operator-only receipt table is intentional: that table grants no application SELECT. The live RPC EXPLAIN sample was 20.51 ms with 1,083 shared-buffer hits, one read and no temporary writes. Production remained on the authorized invoker path.

If a material issue requires reversal, pause job 78 by its name and verify the dispatcher has stopped. Apply the exact [dispatcher rollback](candidates/management-alerts-r8/performance_recovery_dispatcher_rollback.sql) before the exact [recovery rollback](candidates/management-alerts-r8/performance_recovery_rollback.sql) through the governed migration channel. Their SHA-256 values are `0abda58b7edb991574dbe99341a96a9c8554e6b45d60891e6c3fc8aed45c1fe6` and `6cb19feb97dd94e95a9ad3a6ff5fa610a8e649017aca404ffa10b6e7b9eb5f40` respectively. Restore and verify `659c78ef5c5a5b6e2351b313f24dc0fe`, the original grants, and a ten-row authenticated result. The rollback removes only the new publication support after restoring the old RPC and keeps the migration events in the audit trail. Both rollback artifacts were rehearsed in the hosted PostgreSQL fixture. No recovery rollback was applied to production at acceptance.
