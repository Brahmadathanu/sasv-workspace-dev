# EI R8 Management Alerts production activation and rollback receipt

**Current production state on 11 December 2026 UTC** — the original ten-check `public.ei_management_alerts()` is live. The approved 33-check implementation was briefly installed and passed correctness and access readback. It was rolled back after a material regression in repeated authenticated request latency. [PR #594](https://github.com/Brahmadathanu/sasv-workspace-dev/pull/594) remains draft.

## Approved artifacts and production ledger

The controlled activation used exactly commit `b6c6f67051f235519eecc50e9c11c7bd183e623e`, SQL blob `802674080477eb7d95aee4817e3ebf5d279c31eb`. The PR was current with main `454ac3466abf2695dba71ae38b72b243867c65b9` at preflight. The unchanged PEC protected-path guard accepted the eight-file delta. [PG16/17 run 48621308212](https://github.com/Brahmadathanu/sasv-workspace-dev/actions/runs/48621308212) passed 47/47 on each version. [WP10 run 48621308546](https://github.com/Brahmadathanu/sasv-workspace-dev/actions/runs/48621308546) passed at the same reviewed commit.

| Event | Supabase registered migration | SHA-256 verified against registered SQL | RPC definition MD5 |
|---|---|---|---|
| Activation | `20261211023631_ei_r8_canonical_management_alerts` | `6115a5c499af0e1781e8782ba38e5aa4db34c3f45e96f3bec2a8b5e9337fb812` | `778ab825a9c32731664d542ced918f0f` |
| Restoration | `20261211023824_ei_r8_canonical_management_alerts_rollback` | `5ae93796732df0e748cb99a0048da8cf5182eca4c9591c346bcdde1bd66f0321` | `659c78ef5c5a5b6e2351b313f24dc0fe` |

Both operations used the Supabase migration channel. Production registered one statement blob for each and both ledger entries were retained as the audit trail. The activation SQL and restore SQL remain at their reviewed repository candidate paths. A future migration must use a fresh version and the restored live preimage. Versions `20261208161725` and `20261209120000` remained present throughout. The applied and subsequently reversed change was confined to the Alerts function definition. No operational data, grants, RLS, storage, job schedules or client files were changed.

The installed definition exactly matched PostgreSQL's normalized rendering of the reviewed body. Owner `postgres`, volatility STABLE, invoker execution, `pg_catalog, public` search path, Asia/Kolkata timezone and EXECUTE ACL for `postgres`, `authenticated` and `service_role` matched on preflight, installation and restoration.

## Authenticated verification and rollback reason

Three SQL-session samples used the authenticated PostgreSQL role, real executive claims and the full approved lens set. Timings are server-side and include no browser or network RTT. The first sample is the first call of that session. PostgreSQL cache temperature was uncontrolled.

| Phase | First call | Repeated calls | Size and catalogue |
|---|---:|---:|---|
| Fresh baseline | 5,194.52 ms | 3,062.92 and 2,981.41 ms | 2,402 bytes, 10 rows |
| Installed 33-check RPC | 5,842.68 ms | 4,517.68 and 4,520.23 ms | 38,318 bytes, 33 rows |
| Installed independent retest | 4,710.17 ms | 4,585.76 and 4,605.26 ms | 38,318 bytes |
| Restored RPC | 3,402.92 ms | 3,405.09 and 3,348.03 ms | 2,402 bytes, 10 rows |

The first installed repeated pair was 49.5% slower than the baseline repeated pair. The independent retest was 52.1% slower. The roughly 1.5-second sustained increase is material for an Overview dependency and triggered the approved rollback. The restoration reproduced the baseline definition, ACL and payload size, and returned repeated latency near the original range. No timeout changes were made.

The production period with the 33-check body proved 33 unique keys, 20 assessed and 13 unavailable, and exact equality of every field of the ten legacy rows against the preflight payload. Anon EXECUTE was denied with SQLSTATE 42501. An authenticated session without executive claims received the capability denial. Authenticated direct EXECUTE on the private Production receipts helper was denied. The six existing view-authorized executive identities all have the five contributing lens rights. Restricted-lens fixtures at the exact reviewed commit passed. Production contains no naturally partial actor in the checked cohort, and no permissions were modified to create one.

| Assessment family | Installed observation |
|---|---|
| Legacy review | 333 incomplete debtor KYC with INR 11,655,906.10 exposure, 95 overdue WIP batches, 8 Production evidence gaps and 5 Sales net returns. The two FG reconciliation rows and four Materials rows were clear. |
| Sales integrity | 3 unresolved attribution partitions, zero missing-measure findings, 9 comparison-input gaps, and a clear projection reconciliation with zero amount difference. The current nine days all had newer queued load jobs during installation and the prior-year nine were done. The earlier isolated one-gap observation was taken before that queue transition. |
| Sales Business | All six MTD and all six FYTD assessments were unavailable. Scoped supply and finance signals were independent. |
| Finance | The authorized 11 Dec bill-date source independently reproduced 2,377 bills and INR 9,196,295.78 above 90 days, 1,976 bills and INR 7,144,103.78 above 180 days, and 32 identified debtors at the INR 50,000 threshold with INR 6,451,666.50 exposure. The populations overlap. |
| Finished Goods | 227 observed low-cover positions, 281 observed excess-cover, and 322 forecast positions without an explicit stock observation, out of 1,526 forecast positions. The zero-stock assessment remained unavailable. |

Read-only component samples after rollback measured the two Sales coverage reads at 189/173 ms, two product projections at 88/83 ms, Sales refresh at 79 ms, Sales attribution at 254 ms and Finance bill ageing at 310 ms. These are individual source probes, with distinct query shapes and unrelated cache conditions. The next candidate should reuse scoped Sales evidence across daily coverage and product reads and avoid repeated Finance-detail reads while preserving invoker gates and all legacy semantics. Acceptance requires an installed representative before/after benchmark, including repeated Overview and concurrency. The approved SQL from this attempt has no authorization for replay or replacement.

## Source follow-ups

### December 6 Sales and scheduled refresh

The Dec 6 2026 raw Sales count and canonical scoped product projection both returned zero rows. Data Health reported `NO_RAW_ROWS_NOT_CERTIFIED`. There are completed fetch and upsert records, including 56 completed fetches and 35 completed Sales upserts, with successful fetch and validation metadata on previous runs. Newer work remained queued. The completed job records supply source hashes, size and validation status for fetches, plus parser acceptance for upserts. They supply no explicit eligible Sales count. A genuine zero-sales day remains unproven. Closure requires the accepted whole-day voucher artifact paired with the parser disposition and explicit in-scope Sales count, tied to company, business date, source hash and the authoritative completed load.

The scheduled 11 Dec projection ran at 03:15:00–03:15:15 IST. Both monthly and daily sources match at INR 4,004,234.77 through 9 Dec, with the same Dec 10 09:32:04 IST source watermark. The prior INR 579,752.16 difference is resolved. Monthly refresh reconciliation is distinct from business-day completeness.

### Finished Goods zero-stock provenance

Dec 5–10 `tally_stock_by_name` at the first available database landing stage has no zero or null quantities in any of the three godowns. In Outside Kerala, the Dec 10 landing contained 308 named rows and the canonical snapshot contained 303 SKU/godown rows. All three canonical snapshots had zero explicit zero quantities for Dec 10 and for the entire Nov 30–Dec 10 sample. The snapshot writer retains explicit per-row zeros and documents the empty-payload convention as sparse output. The mapping publisher drops unresolved godown or SKU identities and aggregates quantities without a positive-only filter. The zero-sparse evidence is already present upstream of the publisher. The exact Tally extract or `parse_stock.py` rule was unavailable in this repository and cannot be separated from the source extract using the landing tables alone. An Outside Kerala all-items extract and corresponding parser record, including mapping and location completeness, would establish intentional per-SKU omissions. No missing position was classified as stock zero.

### Historical Finance deterioration

Provide an existing or explicitly approved finance-lens-gated aggregate over immutable, complete verified Sundry Debtors snapshots. Keep ingestion tables protected. Publish actual as-of dates and selection rule, normally a comparable prior-month snapshot. Verify source company, population, ingestion receipt, canonical bill-date parsing including on-account exclusion, valid dates, signed company polarity, credit/advance treatment, no duplicate evidence, and stable identity for affected debtor counts. The repeated raw source key alone is insufficient. Align bill dates to each snapshot's own as-of date and keep unidentified rows in aggregate disclosure where their underlying bills are valid. Keep the positive previous baseline, apply both at least 10% and INR 100,000 increase, and return unavailable on missing, stale or noncomparable evidence. Dec 10 versus Nov 10 calibration was INR 9,159,477.78 versus INR 8,893,730.78, a 2.99% increase. The executive role saw zero historical raw rows under existing RLS.

### Packing material continuity

The earlier read identified 98 mapped applied-plan BMRs, 92 active with observed reservation coverage, and 89 with 230 mandatory materially uncovered blocker lines. The candidate requires the approved plan version and window, canonical BMR/product/batch joins and current stage eligibility, unique mandatory line identity and consistent material UOM, positive uncovered quantity and the canonical reservation policy. Bind that population to a complete published reservation run or immutable receipt with run/version ID, actual source stock evidence date, input plan/BOM/priority generation, publication and finish time, and current/failed/stale state. Expose the necessary provenance under both Production and Materials capabilities. The month key alone is insufficient and the executive role is denied direct Cron history. A missing or failed run must produce unavailable rather than a clear result.

## Claude handover — current deployed contract

The deployed RPC is the **restored ten-check contract**. Use no-argument `public.ei_management_alerts()`, returning JSONB with `catalogue=EXECUTIVE_REVIEW`, `coverage=PARTIAL_CATALOGUE` and `rows`. Each row carries `key`, `label`, `evidence_date`, `findings`, `state`, `severity=REVIEW_ONLY`; some rows include `evidence_basis`, `deep_link` or `exposure_amount`. A null finding stays unavailable. A numeric zero applies to the assessed scope only.

- Business interpretation applies to `production.overdue_wip` and `sales.net_returns`. WIP uses the canonical known due date strictly before assessment date. Net returns measure negative net recorded package movement.
- Data Integrity interpretation applies to `finance.debtor_kyc_incomplete`, `production.evidence_gaps`, `fg.missing_log`, `fg.transfer_breakdown_mismatch`, `inventory.valuation_gap`, `inventory.unclassified`, `inventory.duplicate_identity` and `inventory.missing_identity`. Legacy payload rows carry no canonical kind or area fields. Production evidence findings mix receipt groups and SKU rows. Finance exposure is signed outstanding evidence under the existing normalization rule.
- Legacy navigation is limited to the supplied deep links. KYC requires its additional capability, and the two FG reconciliation rows have no drill destination in the current RPC. The existing WIP date is assessment date. Signed financial measures never share a count unit.
- Overview, Alerts and lenses may safely reuse this restored canonical response for these ten keys. Gate new comparison, risk, kind, unit, rank, denominator, source scope, opportunity, coverage counts and history UI on a future independently accepted live response. The reverted 33-check shape and integration rules are preserved in the [Gate B candidate handover](MANAGEMENT_ALERTS_R8_GATE_B.md). Its new fields have no deployed guarantee after the rollback.
- Focus current client acceptance on ten legacy keys, null versus zero, honest partial coverage, KYC navigation permissions, shared RPC retrieval, and absence of assumptions about the reverted fields. The repository client is unchanged.

## Closure disposition

Production is restored. The approved implementation stays unmerged because its installed performance failed the acceptance criteria. The exact CI-green attempted implementation is preserved for reproducibility. This receipt records the two registered event identities and the current live contract. Any optimized migration requires a new acceptance result, exact reviewed bytes and explicit activation approval.
