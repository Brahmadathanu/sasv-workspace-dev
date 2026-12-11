# Management Alerts R8 production closure receipt

Supabase project `qhmoqtxpeasamtlxaoak` registered the owner-approved evidence and metadata migration at **2026-12-11 12:51:41 UTC** through its transactional migration channel. The registered definition is mirrored in [migration 20261211125141](../../supabase/migrations/20261211125141_ei_r8_management_alerts_evidence_metadata.sql) and pinned to the approved branch, exact path and SHA-256 by the PEC SHA-256 and WP10 Git-blob source gates. The live registration contains one SQL blob, with SHA-256 `c9a86ab2a8ddfabfef11f7a543f2da3940ccb2484967d8121c1d21dc113c7791`. Its bytes match the candidate at approved commit `d3c5cf8f992d6d7fe6196ca55eccbb183173d91c`. Earlier production migration entries were retained.

| Definition | Verified preimage MD5 | Deployed MD5 |
|---|---|---|
| `public.ei_management_alerts()` | `1453ff7284300b61dc8cf93273308bdb` | `5091c209459bb2314c01d73ec1ed6b3c` |
| `app_private.ei_alerts_compute(text)` | `f9495275affb74eb25946227299592cd` | `2abce7b38ed5259acba07f12fa7c6619` |
| `app_private.ei_alerts_static_metadata()` | New | `76f7b00ab0c24bc19ea53bd7067bd5ab` |
| `app_private.ei_alerts_manifest()` | `be339b3994dac3c1afc737bdb7e237db` | `be339b3994dac3c1afc737bdb7e237db` |
| `app_private.ei_alerts_scope(text)` | `4d98cb91b4df9a8ee61779991554df90` | `4d98cb91b4df9a8ee61779991554df90` |
| `app_private.ei_alerts_refresh(uuid,text,timestamptz,timestamptz)` | `eadff819a720f0943bf703885ade6411` | `eadff819a720f0943bf703885ade6411` |

## Authenticated production acceptance

- The first delivered response during lease renewal had 27 stale rows. All retained scope and presentation metadata and withheld amounts, affected entities, navigation and diagnostic details. Job 78 renewed six Sales, six Finance and six FG publications in three natural minute ticks with zero failures. It took 9.32 s, 3.05 s and 15.54 s respectively, with six attempts each. Sales took 1.36–2.25 s per subject. The existing schedule and work limits stayed in force.
- After renewal, the authenticated full catalogue matched all 33 canonical manifest keys exactly, including 20 Business Alerts and 13 Data Integrity checks. Across all six executive subjects, each publication set contained 33 rows and 14 source-unavailable results. All were published. Nineteen were assessed and fourteen remained source-unavailable. The normalized digest of the ten legacy rows matched exactly before and after cutover, `e5620e65c3e1a582c300a778fa03fe0b`. Each of the four FG demand checks had `SKU_GODOWN` and all three structured godown codes. The twelve Sales comparisons had explicit MTD or FYTD scope, and the MTD integrity check also retained MTD scope. Every row reported a presentation mode. All fourteen source-unavailable rows included a manager explanation.
- The authenticated Finance sample contained named affected entities, with at most five samples across any row. The live Sales comparisons were source-unavailable, including both overall comparisons with null findings and denominators. Authoritative Sales names, repeated-group path disambiguation and qualified overall denominator of one were verified in installed fixtures with eligible evidence.
- The public function retained its stable invoker behavior and execute ACL. A full executive saw five own verified domain rows and zero rows belonging to other actors. The authenticated request without executive claims was rejected with SQLSTATE 42501. Anon RPC execute, authenticated private publication write and execute, and dispatcher execute remained denied. RLS stayed enabled and the hosted Data API rejected the private schema. The Finance KYC link resolved only for the actor with that entitlement. The installed fixtures cover restricted lenses and changed entitlements.

## Performance

| Production measurement | First call | Warm calls | Payload |
|---|---:|---:|---:|
| Authenticated cached RPC before | 30.28 ms | 14.67–15.76 ms | 49,441 bytes |
| Authenticated cached RPC after full renewal | 23.41 ms | 16.43–16.76 ms | 57,087 bytes |

During the natural FG renewal tick, two eight-call authenticated series completed in the interval 12:54:08–12:54:15 UTC. Each call returned all 33 rows at 16.02–24.17 ms, with still-expired FG rows masked. The next sample showed all 33 rows published. Independent authenticated Production Exceptions, Sales Exceptions and FG evidence smoke calls completed successfully at 1,039, 134 and 115 ms respectively. These are server-side SQL-session measurements.

The full FYTD path runs in the background under the authenticated subject. The installed production evidence continues to block a full-path production benchmark. The hosted PG16/17 ready-data fixtures executed the complete comparison at 39–56 ms with the live JIT setting, including SQL client overhead. Read-only production product projection probes counted 76,595 and 75,050 rows in the 2025 and 2026 fiscal windows in 2.85 and 2.90 s respectively. Those production probes measure the product reader only. No timeout or operational schedule change was needed.

## Closure and follow-ups

The remaining 14 source-unavailable results comprise twelve Sales comparisons, FG zero-stock, and the monthly projection reconciliation pending its post-source refresh. No certification or operational records were manufactured. The [source dependency register](MANAGEMENT_ALERTS_R8_EVIDENCE_METADATA_ACCEPTANCE.md#consolidated-source-evidence-and-owner-decisions) records the December 6 artifact, 68 uncertified observation dates across both elapsed windows, 64 missing SKU identities, 57 missing godown identities, the upstream sparse-stock convention and projection alignment. The [historical Finance and packing-material follow-ups](MANAGEMENT_ALERTS_R8_PRODUCTION_RECEIPT_20261211.md#source-follow-ups) remain in their respective provenance lanes.

The approved rollback remains available at [exact rollback](candidates/management-alerts-r8/evidence_metadata_rollback.sql), SHA-256 `33d0ec9c5eceb022b8635abbef77544837c5958f62bf317d13f50fe0b4d669d9`. It uses the same serialization and renews expired slices under the exact restored functions. Rollback was rehearsed in isolation. Production acceptance passed and the new functions remain deployed.

The [deployed Claude handover](MANAGEMENT_ALERTS_R8_DEPLOYED_CLAUDE_HANDOVER.md) is the single current client integration reference for both [PR #594](https://github.com/Brahmadathanu/sasv-workspace-dev/pull/594) and [PR #596](https://github.com/Brahmadathanu/sasv-workspace-dev/pull/596). Final hosted results and repository merge are recorded on PR #596.
