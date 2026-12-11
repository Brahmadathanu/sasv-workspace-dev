# EI R8 Management Alerts production acceptance package

Gate A accepted at `bad5f3512786e2a0f05bceb10b5daeb77d7bf265`. This package is the amended candidate for [PR #594](https://github.com/Brahmadathanu/sasv-workspace-dev/pull/594). The PR records the exact tested head and hosted results. The earlier Gate A register remains the baseline source inventory. Activation requires explicit owner approval through Gate B.

## Catalogue and thresholds

The public no-argument `ei_management_alerts()` remains the single invoker RPC. The first 12 checks retain their keys, evidence and grants from the accepted foundation. Every assessment is review-only.

| Partition | Keys or family | Rule |
|---|---|---|
| Business · Production | `production.overdue_wip` | Canonical WIP with a due date before the Kolkata assessment date |
| Business · Sales | `sales.net_returns` | Previously accepted negative net recorded package movement |
| Business · Sales | `sales.overall_decline.{mtd,fytd}` | At least 10% and INR 100,000 decline |
| Business · Sales | `sales.regional_decline.{mtd,fytd}` | At least 10% and INR 50,000 decline |
| Business · Sales | `sales.selling_godown_decline.{mtd,fytd}` | At least 15% and INR 25,000 decline |
| Business · Sales | `sales.product_group_decline.{mtd,fytd}` | At least 15% and INR 25,000 decline |
| Business · Sales | `sales.product_decline.{mtd,fytd}` | At least 20% and INR 10,000 decline |
| Business · Sales | `sales.product_growth.{mtd,fytd}` | At least 20% and INR 10,000 growth, condition OPPORTUNITY |
| Business · Finance | `finance.aged_90`, `finance.aged_180` | Positive signed net exposure in the strictly above-90 or above-180 bill-date age band |
| Business · Finance | `finance.significant_aged_debtors` | At least INR 50,000 signed net above-90 exposure per identified debtor |
| Business · Finished Goods | `fg.zero_demand_stock`, `fg.low_demand_cover`, `fg.excess_demand_cover` | Explicit zero stock, strictly positive stock below one month of cover, or above six months of cover |
| Data Integrity · Sales | `sales.missing_measures`, `sales.attribution_gaps` | Accepted canonical Exceptions and classification checks |
| Data Integrity · Sales | `sales.comparison_input_gaps`, `sales.projection_reconciliation` | Matched-month evidence failures, and same-month amount variance after the eligible projection refresh |
| Data Integrity · Finance | `finance.debtor_kyc_incomplete` | Accepted distinct debtor or ledger population and legacy exposure |
| Data Integrity · Production | `production.evidence_gaps` | Accepted mixed finding population |
| Data Integrity · Finished Goods | `fg.missing_log`, `fg.transfer_breakdown_mismatch`, `fg.unobserved_demand_stock` | Accepted reconciliation and missing explicit stock for listed positive-demand positions |
| Data Integrity · Materials | `inventory.valuation_gap`, `inventory.unclassified`, `inventory.duplicate_identity`, `inventory.missing_identity` | Accepted current inventory checks |

### Sales evidence

The assessed amount is signed net billed INR at matched calendar MTD through the latest mapped date, with the prior-year cutoff capped to month end. For cross-month FYTD, the fiscal year starts on April 1. April's FYTD and MTD windows coincide. Other FYTD rows report unavailable until a verified full elapsed window exists. The monthly projection's `verified_months` reader validates recorded measures and mappings where observed, and its public analytics still explicitly withhold import certification.

MTD requires the full expected set of day results with observed and completed recorded loads. Reconcile qualifying raw voucher IDs against the canonical product projection, apply the effective Sales item scope, and require unique projected identity with an available billed amount. Comparison then reads the bounded canonical product projection, aggregating once at each grain from the same input. Territory means selling region and godown IDs from the projection. Current hierarchy uses canonical product and group IDs. Reporting requires a positive prior figure and an observed current value. The top five affected IDs are ordered by absolute change. Currency changes across levels and periods overlap. Present them independently. Positive new sales with zero prior value remain outside percentage eligibility.

At the Dec 9 anchor, the unscoped Data Health reader flagged 17 of 18 matched days. Current/prior-year raw rows were 2,766/2,688 and mapped rows were 2,711/2,650. The 55/38 unmatched rows all have approved OTHER_MANUFACTURING_UNIT scope, with raw billed amounts of INR 66,507.88 and INR 87,896.84. The candidate reconciles by raw voucher ID after the effective item-scope exclusion, producing one unresolved assessment day out of 18 and 93 approved exclusions. Dec 6 recorded successful source fetch and parser acceptance without an authoritative eligible sales row count or explicit zero confirmation. The twelve comparisons remain unavailable in this observed production projection. The date-level outcome is a coverage gap, with the 93 approved exclusions treated as reconciled scope. The threshold logic was exercised in the verified-window fixture using bounded product, regional, group and godown records.

The INR 579,752.16 daily-minus-monthly discrepancy exactly matched the entire Dec 9 daily billed amount. Monthly was INR 3,424,482.61, equal to the sum through Dec 8, while daily through Dec 9 was INR 4,004,234.77. The Dec 10 03:15 IST projection started before the Dec 10 09:32 daily ingestion watermark. This is an observed schedule dependency. The diagnostic exposes dates, amounts, refresh time and expected next refresh. It reports unavailable while the post-source projection is pending or unverified, and assesses variance after a recorded successful projection start at or after the daily ingestion watermark. Commercial MTD calculations use daily product evidence and remain independently gated by the mapping gap.

The recovered Sales history has incomplete mapping evidence and the SKU master exposes current eligibility without launch, inactivity or market-listing validity dates. A 90-day dormancy check requires both historical eligibility and certified coverage. Existing net package returns remains available. Signed voucher movement does not independently establish a recognized commercial return rate, comparable denominator or quality complaint. Customer and product concentration remain analytical observations without automatic triggers.

### Finance reconciliation

The latest authorized Finance snapshot and canonical bill-date helper supply company polarity, eligibility and date parsing. Positive exposure is the net signed balance within each band, including on-band credits, and the parsed age excludes on-account and invalid dates. Dates in the future and unparseable dates are reported in scope metrics. Unidentified bills stay in company band totals and are counted separately. Significant individual exposure uses identified debtor IDs. No offsets across unrelated age bands are assumed. The >180 population and significant debtors overlap >90, so amounts and bill counts must be presented independently.

Dec 10 had 4,549 receivable bills and raw signed receivables of INR -22,895,829.10. Company-oriented credits totalled INR -7,995,872.22 across 635 bills. The observed bill-date source produced 2,376 above-90 bills and INR 9,159,477.78, 1,979 above-180 bills and INR 7,147,883.78, and 32 identified debtors with 527 bills and INR 6,458,596.50 at the significant threshold. No unusable dates or unidentified above-90 bills were observed on that snapshot.

Historical deterioration remains a defined, approved pending rule. The preferred Nov 10 vs Dec 10 read-only backend calibration used the same parsing and company polarity. It produced INR 8,893,730.78 vs INR 9,159,477.78, an increase of INR 265,747.00 or 2.99%, below the approved 10% floor. Both snapshots contained unique composite bill evidence and non-null amounts. The raw source key repeats within each receivable snapshot and cannot establish bill identity by itself. The standard Finance execution role sees zero direct historical rows under existing ingestion RLS, and the published Finance detail view exposes only latest. A governed historical aggregate with comparable population certification is the dependency. Contractual ageing and supplier exposure also require due-date evidence. Preserve the approved history and remaining authorizations separately.

### Finished Goods reconciliation

The FG lens has a permission to read physical stock. The accepted Stock Checker view has independent Stock Checker/Fill Planner-origin gates, which returned zero rows for a tested full executive without either operational module. The observed region roll-up also collapses HO_IK and KKD, explaining why it reports 869 SKU/region rows while the explicit current stock has 1,313 SKU/godown rows. Those are different grains. The operational view and access policies remain intact.

The candidate invokes the existing security-invoker stock source and the authorized forecast table under FG lens permission. The current stock source selects the latest snapshot no later than the assessment date. Use the canonical forecast month rollover on day 25. Eligible stock and forecast use the same SKU and supply godown. Positive forecast must be valid, active, nonsample and market-listed for that godown. Each assessed position must have exactly one explicit nonnegative stock record. Unknown observations have their own integrity row. Coverage uses pack counts divided by monthly forecast packs and the canonical three-decimal threshold precision, and the source stock is the analytical available-stock measure. Commitments, quarantines and pending transfers are separate evidence.

| Selling godown | Positive forecast positions | Explicit usable stock observations | Below 1 month | Above 6 months |
|---|---:|---:|---:|---:|
| HO_IK | 516 | 487 | 113 | 156 |
| KKD | 500 | 447 | 51 | 72 |
| HO_OK | 510 | 270 | 63 | 53 |
| Total | 1,526 | 1,204 | 227 | 281 |

Actual stock evidence was Dec 10 and forecast month December 2026. There were no explicit zero records and 322 forecast positions lacked explicit stock. The zero-stock check remains unavailable on that evidence. A partial population can support review findings for the observed pairs, with the assessed position denominator and godown breakdown. Regional redistribution requires usable uncommitted transferable stock and valid selling responsibilities. The same apparent regional stock should never be treated as available to different sales territories.

### Production, Materials, cross-functional and freshness

- Canonical in-process WIP has an explicit due date and remains unchanged. In the authenticated probe all 100 WIP rows had due dates. The 40 bulk and eight bottled rows expose observed stage evidence dates without a stage-specific deadline. The 222 not-initiated rows have no started or due date. December plan 34 is applied with 98 mappings, and the mapping supplies a month and identity rather than an approved elapsed target or handoff deadline. Throughput, yield tolerances and delayed filling remain dependent on approved timing or comparison definitions.
- Materials planning uses authorized current-stock and MRP horizon inputs. The planning output is a proposal at material/UOM/month grain. The approved procurement ledger establishes order reference, order date and pending quantity without a supplier delivery date. The effective lead-time policy row count is zero. Inventory consumption recovery, reorder logic and operational planning are outside the SQL delta.
- The applied current plan has 98 mapped BMRs, 92 active and present in the PM reservation scope. The read-only diagnostic found 89 active mapped BMRs with 230 mandatory positive uncovered blocker lines. The snapshot has a month key and no captured refresh timestamp. The operational Cron receipt showed Dec 10 08:00 IST, and the invoker executive path has no published row-level or run-level freshness receipt. Keep the PM continuity alert deferred until an existing authorized refresh/provenance read can make failures and stale inputs visible.
- Demand growth versus FG stock and accumulation versus falling demand require reconciled Sales comparisons plus compatible product-to-saleable-SKU and godown measures. Manufacturing-output-to-shortage also requires traceable allocation from output/transfer to the selling godown. Sales versus collections requires a verified trade-credit historical aggregate and compatible debtor/territory identities. These inputs preclude safe alert counts today.
- Source cadence was traced from actual schedules. The Sales monthly refresh runs daily at 03:15 IST, the forecast enqueue runs monthly on the 26th at 07:30 IST, the FG reconciliation materialized view refresh is scheduled at 04:05 and 08:05 IST, and physical-stock pushes are scheduled at 08:37, 09:07, 09:37 and 10:07 IST with a 23:55 IST catch-up. Sales ingest, Finance outstanding, material stock and FG transfers have separately recorded jobs; production event posting is event-driven. Candidate assessments expose actual evidence dates and avoid universal staleness. Any additional freshness criteria require a verified source-specific expected business date and scoped readiness signal.

## Canonical contract and Claude handover

Use the canonical no-argument RPC once for a given executive interaction. Overview, Alerts and lens review indicators should consume that same response. Existing ten legacy row fields and navigation remain readable by old clients. Existing seven-, three- and ten-row clients can continue to render their supported keys while they adopt the expanded contract.

- `kind` selects BUSINESS or DATA_INTEGRITY. `area` is the originating lens. Sort by `rank`. Keep `REVIEW_ONLY` severity. Use `condition=OPPORTUNITY` for positive commercial growth.
- `findings` measures `unit.singular/plural`. UNAVAILABLE has null findings. CLEAR has zero and applies to the assessed population. `expected_checks` counts visible catalogue entries. `checks_assessed` includes clear rows. `unavailable_checks` is independent of overall partial catalogue coverage.
- `scope` supplies the assessment basis, current and comparison dates, source evidence date, entity grain and evidence coverage. `generated_at` is statement time. A reporting date and actual physical evidence date may differ.
- Sales `comparison` includes the INR and percentage thresholds, observed amount and percentage deltas where applicable, and signed non-additive impact. Entity-level samples include current/prior amount, signed absolute change and percentage change. The sample is capped at five. Show current/prior values at the correct grain and report period. No totals across overlapping rule rows.
- Finance `exposure_amount` uses the declared signed exposure basis. Display the >180 and significant-debtor rows as overlapping slices of >90. Keep contractual overdue terminology for authorized contracts with due dates. Finance significant-debtor samples are capped at five canonical IDs.
- FG `denominator` measures observed positions or forecast positions per rule. Keep HO_IK, KKD and HO_OK separate. A missing position belongs to Data Integrity. Show the current observed coverage and evidence date alongside low/excess findings. Navigation remains limited to current authorized destinations. The new summaries can link to the originating lens using supported controls after client route validation. Existing KYC drill still independently checks KYC rights.
- Keep the canonical net returns and attribution indicators. Replace the independently computed product decline indicator with the corresponding canonical rule once activated. The no-recorded-sales analytical filter retains its historical coverage limitation. No acknowledgement, change history, or trend store is included.
- Client acceptance should cover single retrieval, the legacy shapes, denied and partial lens payloads, unavailable Sales periods, below-floor and exact-boundary comparisons, positive opportunities, zero versus missing FG stock, hierarchy ID handling, and the Finance overlap and navigation restrictions.

## Performance, security and activation

The candidate has one invoker function replacement, no persisted objects, table writes, schedules, grant changes, RLS changes or historical production reprocessing. One Sales assessment validates each matched month once and skips the underlying aggregation when the window is unavailable. One Finance bill-date reader supplies bands and debtor measures. FG uses bounded scalar/small aggregate summaries. Source-specific metrics come from canonical readers. Forward history remains deferred until a management use case and retention policy justify additional infrastructure.

Read-only authorized live inline execution for the 33-check candidate returned all ten legacy fields unchanged, 19 assessed rows, 14 unavailable, and 38,326 JSON text bytes. The separately planned scope-reconciled inline sample was approximately 1.80 seconds. Prior accepted production RPC baseline was 5.68 seconds on its first session call and 3.05/3.04 seconds on repetitions. The hosted test installs and times the actual definition with isolated synthetic data. An installed production-equivalent benchmark at production scale requires an authorized staging target with comparable source statistics. Treat each timing only as evidence for its environment.

Use the candidate SQL as the single activation SQL after exact digest approval. Verify the current main and Sales hierarchy dependency, candidate head, protected path policy, live preimage `659c78ef5c5a5b6e2351b313f24dc0fe`, owner/ACL and the two already-registered Production migrations. Revalidate privileges and security advisors before and after activation. The review SQL lives outside the auto-apply migration path pending the repository's exact path/branch/digest registration. Approve the path pin under independent WP10/PEC review, then use the approved single-migration channel and record the exact installed version/name. Never replay the installed Production migrations or register an unrelated Sales hierarchy dependency. Verify the deployed authenticated payload and timing, reconcile sources and the registry, perform the client acceptance and merge through the owner workflow.

Rollback uses the captured exact function definition in one transaction. PostgreSQL acceptance checks definition checksum, owner, ACL, volatility, invoker status and function configuration restoration. Reconcile the activation registry through approved governance only after the database rollback has been independently verified. No client release is part of this candidate.

Candidate SQL SHA-256 `6115a5c499af0e1781e8782ba38e5aa4db34c3f45e96f3bec2a8b5e9337fb812`. Restore SQL SHA-256 `5ae93796732df0e748cb99a0048da8cf5182eca4c9591c346bcdde1bd66f0321`.
