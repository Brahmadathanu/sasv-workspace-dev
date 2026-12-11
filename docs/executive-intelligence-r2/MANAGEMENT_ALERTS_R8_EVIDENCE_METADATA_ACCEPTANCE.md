# Management Alerts R8 evidence and metadata closure

## Candidate and production preimage

Compare `codex/ei-r8-evidence-metadata` against main `042186c7612a6345d05b8010b32f9c16530171e1`. The earlier production recovery is merged at `dbd9752bb966fea4607300b14f1b13b2b025fa2b`. This is a separate draft. The migration is staged at [reviewed candidate path](candidates/management-alerts-r8/20261211122646_ei_r8_management_alerts_evidence_metadata.sql), pending the repository's independent exact-path and hash authorization for protected deployable migrations. The corresponding [rollback](candidates/management-alerts-r8/evidence_metadata_rollback.sql) restores both exact function definitions and invalidates affected reporting leases so the dispatcher replaces them under the restored definitions.

Actual live `pg_get_functiondef` MD5 fingerprints on 11 December 2026:

| Function | Live preimage |
|---|---|
| `public.ei_management_alerts()` | `1453ff7284300b61dc8cf93273308bdb` |
| `app_private.ei_alerts_compute(text)` | `f9495275affb74eb25946227299592cd` |
| `app_private.ei_alerts_manifest()` | `be339b3994dac3c1afc737bdb7e237db` |
| `app_private.ei_alerts_scope(text)` | `4d98cb91b4df9a8ee61779991554df90` |
| `app_private.ei_alerts_refresh(uuid,text,timestamptz,timestamptz)` | `eadff819a720f0943bf703885ade6411` |

The candidate installation checks the first three fingerprints. It changes the public reader and private computation and adds a permission-filtered static extension to the existing manifest. The permission fingerprint, publisher, dispatcher, RLS, session context, public function ACL and all existing assessment keys retain their installed contracts. The candidate and rollback use the dispatcher's transaction lock, expire Sales, Finance and FG leases, and retain the last evidence dates. Job 78 renews those slices through its normal work limits. Approved work remains server-side.

## Candidate response contract

| Field | Meaning |
|---|---|
| `scope` | Static basis and entity grain for every authorized row, plus period where applicable. Available publications also have source-specific dates and completeness. The twelve comparisons retain explicit MTD/FYTD under missing, stale and failed publication states. |
| `scope.entity_scope`, `scope.godown_codes` | The four demand-cover checks use `SKU_GODOWN` with codes `HO_IK`, `KKD`, `HO_OK`. Existing `metrics.godowns` stays available on valid publications. Sales comparison grains are `OVERALL`, `REGION`, `SELLING_GODOWN`, `PRODUCT_GROUP` and `PRODUCT`. Existing Finance and legacy grain values are retained. |
| `condition`, `presentation_mode` | Comparisons retain `OPPORTUNITY` or `ADVERSE`. Presentation modes distinguish `OVERALL_FINANCIAL_COMPARISON`, `AFFECTED_POPULATION`, `INTEGRITY_COUNT` and `EXPOSURE`. Overall Sales keeps a denominator of one when qualified, with review/clear findings of one/zero and distinct prior/current values, signed changes and thresholds under `comparison`. |
| `affected_entities` | Five or fewer samples, ordered as before. Sales adds `entity_type`, `entity_name` from canonical masters where available, and ordered `classification_path` on fully classified groups. Group display names include the category, subcategory and group. Finance adds `entity_type: DEBTOR` and the unique nonblank ledger name in the authorized ageing evidence for the identified debtor. Ambiguous or unavailable names are omitted. IDs and numeric measures are retained. |
| `evidence_detail` | Source-specific structured reasons and plain-language `explanation` on applicable published rows. Sales identifies missing raw observations, uncertified zero activity, an incomplete latest load, unresolved in-scope identity, missing billed amounts, inconsistent projection identities, historical certification gaps and missing comparison input. Elapsed and closed-month details include counts and at most five dates per segment. Projection reconciliation includes `expected_next_refresh_at` when a daily watermark is available. FG details include unobserved positions. |
| Missing, stale and failed rows | Key, title, summary, unit, rank, kind, condition where applicable, safe scope, presentation mode and refresh status survive. Prior evidence dates keep their delivery provenance. Counts stay null. No expired comparison, exposure, entity samples, source diagnostics, or drill links are visible. |

The existing ten legacy fields keep their meanings. The manager review posture, all thresholds, navigation entitlements and percentage rules remain unchanged. FG low and excess cover use the observed stock population. The stock-evidence integrity check uses all positive-demand positions. Zero stock uses explicit valid zeroes and remains unavailable when no explicit zeroes exist and the population has incomplete stock evidence.

## Read-only production results

An authenticated existing full-lens context returned 33 rows, 19 assessed and 14 unavailable, at 49,491 bytes. This sample took 50.18 ms on the first call and 29.50–29.70 ms repeated. The original recovery receipt measured 20.36 ms first / 14.16–14.73 ms repeated and a separate KYC context at 36.64 ms first / 28.34–28.52 ms repeated. This sample did not compare controlled session entitlement and database cache conditions. Candidate production timings are pending activation.

| Family | Live status and evidence |
|---|---|
| Six MTD Sales comparisons | Unavailable. 19 of 20 dates reconcile. The December 6 completed load had no raw or mapped Sales observations. Observed dates had 111 approved exclusions and zero in-scope identity exceptions. December 7, 2025 had INR 7,274.28 of real Sunday Sales. |
| Six FYTD Sales comparisons | Unavailable. The installed calculation has an April-only readiness guard. The candidate compares both complete elapsed April–December windows with the prior cutoff capped to its month end. Each closed-month date must have Data Health evidence, a completed latest load, matching scoped raw and canonical projection identities, and billed amounts. The candidate reuses each bounded projection for the calculation. It defers historical projection when observed coverage or load state already prevents assessment. |
| FG zero stock | Unavailable. The authorized result independently reproduced 1,526 eligible positions and 1,197 stock observations, including 329 unknown positions and no explicit zeroes. HO_IK had 34 unknown of 516, KKD 54 of 500 and HO_OK 241 of 510. Low/excess numbers were 230/281 over 1,197 assessed positions. |
| Projection reconciliation | Unavailable in the latest successful publication examined at 11:30 UTC. Daily INR 4,799,868.04 versus monthly INR 4,004,234.77. The INR 795,633.27 difference equals the December 10 load. The December 11 09:21 IST watermark is newer than the successful 03:15 IST projection start. Next scheduled refresh at December 12 03:15 IST. |

No additional assessment is expected to become available on activation with this same evidence. FYTD works when supplied with independently eligible full-window data, as demonstrated in the isolated test. Projection reconciliation becomes assessable when a verified post-source refresh provides both amounts.

## Consolidated source evidence and owner decisions

| Dependency | Verified evidence and decision needed |
|---|---|
| December 6 and historical zero-observation dates | The latest accepted December 6 fetch for SASV 2026-2027 completed at 03:05:37 UTC on December 11, with source size 260,011 bytes. The accepted Sales upsert completed at 03:24:11 UTC on December 11. Fetch metadata records a source hash, but upsert metadata neither binds the hash nor records the eligible Sales count. The private archive lists a 168-byte parsed Sales CSV from December 6 at 00:23 UTC. Its metadata cannot establish business-day coverage or bind it to the later accepted fetch. Request the exact accepted whole-day voucher artifact for that company/date, the fetch and upsert receipt linkage by hash, and the parser version/settings and disposition with explicit eligible count. Apply the same evidence standard to historical gaps. A future governed certificate must bind the accepted company, day, load ID, source hash, eligible population and explicit zero count, and become invalid when a new load supersedes the certified artifact. This candidate keeps zero-observation dates unavailable pending that evidence. |
| Closed-month coverage | The April–November read-only audit supplied with the assignment identified 27 raw observation gaps in 2025 and 40 in 2026. With December 6, 2026, the matched elapsed FYs have 68 uncertified dates. The candidate uses Data Health and canonical assessment-time reconciliation directly. Consider an immutable, source-versioned month receipt if verified evidence and staging volumes show reusable certification is needed. It would certify source evidence only. User-scoped financial results still require ordinary invoker permissions. |
| Historical mappings | An independent authenticated read reproduced all 121 exceptions on 18 dates. Of these, 64 have no SKU match and 57 have no godown match under the canonical alias evaluator. The observed exceptions had no missing billed amount when a projection existed, ambiguous mapping, or different residual cause. The correction register below requires owner-approved identity or scope dispositions. No mapping is proposed without authoritative master identity evidence. |
| FG extraction | Explicit zeroes survive the canonical writer. Sparse observations exist at named-stock landing, upstream of the writer, and some landing labels are dropped during mapping. The transfer artifacts are separate evidence from the FG closing balance. Request the all-items closing-stock report for the same snapshot, including the HO_OK company/location filter, export's zero-row convention, parser revision and disposition, and SKU/godown reconciliation proving complete eligible coverage. Until verified, absent positions remain unknown. |
| Projection schedule | Job 17 runs at `45 21 * * *` UTC. Job 78 already consumes both accepted Sales completion and successful monthly projection completion and republishes afterward. Repository and cron inspection found no separate completion-driven projection refresh. If the existing availability window is unacceptable, review moving the single projection refresh to a measured post-load window or binding that same refresh to the accepted completion and source watermark with a scheduled fallback. Use one driver/lock, coalesce repeated load notifications, make reruns idempotent by watermark, and retain existing failure masking and retry. The observed refresh took 15–18 seconds. An earlier guaranteed post-load run would shorten the wait, but variable arrival can make a fixed move miss the watermark; completion binding can add daytime contention or repeated refreshes if not coalesced. No cadence change is part of this package. |

Historical correction register by business date and count:

| Missing identity | 2025 | 2026 |
|---|---|---|
| SKU | Apr 12 (1), 18 (1), 30 (3); May 9 (1), 23 (1); Sep 12 (1); Oct 8 (1); Nov 23 (1) | May 26 (1); Jun 11 (1); Jul 3 (1); Aug 20 (27); Sep 18 (1); Oct 30 (23) |
| Godown | Sep 10 (1) | May 9 (13), 12 (32), 14 (11) |

Review those exact dates against the effective `sales_item_scope` event and eligible raw voucher IDs, then compare normalized source label keys against the canonical SKU/godown alias tables. Approve source master identities or evidence-backed scope dispositions in the relevant governance lane. The date/cause result is reproducible under the Sales lens using the read-only audit in this package.

## Acceptance and activation gate

The isolated installation verifies the genuine FYTD window totals and blocked historical periods, all 33 keys and 20/13 partition, the ten original field semantics, publication and authority boundaries, representative load states, identity/path examples, exact rollback fingerprints and cached payload/timing. Original suite coverage includes concurrent reads during source locks, permission changes, retry/expiry, per-domain atomicity and dispatcher work limits. Hosted workflows and the exact tested Git SHA are associated with the draft PR head. PostgreSQL fixtures and local browser checks do not represent production-scale background or other-lens workload measurements.

1. Review the exact candidate SQL and rollback digests on the draft head, hosted PostgreSQL 16/17, WP10 and PEC results, the currently valid live preimages and the private-schema API probe. Rehearse against a representative authorized staging copy, including full FYTD and concurrent refresh to assess background cost, cached timing and other lenses. The candidate opts out of historical scans when elapsed coverage is already missing, and requires complete historical coverage before the corresponding historical projection. Nothing invokes these source reads during delivery.
2. Obtain explicit production activation approval and complete the exact-byte protected migration procedure. Apply one transaction through the approved migration channel with dispatcher serialization and no independent publisher jobs active. Historical activation and rollback migrations stay immutable.
3. Observe renewal through existing Job 78. Confirm candidate Finance, FG and Sales slices within their budgets. Check exact registered fingerprints, permissions and 33 authorized keys, 20/13 metadata, field compatibility and actual availability. Measure first and warm retrieval, source-refresh duration, payload size, other-lens smoke timings and published reads during dispatch. Roll back on failed permissions, incorrect evidence or material regression.
4. On rollback, restore both function bodies and expire affected leases in one transaction, confirm exact fingerprints, and observe verified restoration through the existing dispatcher. After successful deployed validation and repository closure, update the authoritative live handover and give Claude the narrow client delta. Preserve the current design and consume canonical fields without adding client-side rules.
