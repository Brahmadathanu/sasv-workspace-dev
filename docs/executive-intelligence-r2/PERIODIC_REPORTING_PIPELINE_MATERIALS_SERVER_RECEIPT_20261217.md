# Periodic reporting — server evidence release receipt (17 December 2026 IST)

Companion to client PR #632. Production migration `20261217065211` (`ei_periodic_pipeline_materials_evidence`) applied successfully after isolated PostgreSQL 16 and 17 candidate acceptance ([run 49995511932](https://github.com/Brahmadathanu/sasv-workspace-dev/actions/runs/49995511932)). Exact candidate and migration text match. Git blob `64cfc58e58c317f07a960b43aab7d0fa58e81a09`; LF SHA-256 `10f11cb9e0e3dcefe172056c1dfd8f65e91d7f8cbdee3ca3fb85a4edf33dc35e`. Registered through both existing exact-path/branch safeguards (no widened allowlist). Do not replay the migration manually.

## Canonical changes

- Existing `periodic_private.section_v1` enriches pipeline rows only for callers with production/materials lens and existing PEQ/MRP permissions. Exact product ID + batch number + matching stage; duplicate or missing matches omit gate fields. Matched row snapshot timestamp and aggregate queue evidence dates supplied. Existing due-date fields remain in the underlying source contract for backward compatibility, not management presentation.
- Existing `get_mis_inventory_scope_analytics` adds positive, zero, negative, missing quantity row counts to canonical categorized aggregates; no alternative inventory query or monetary recalculation.
- The materials report attaches IND low-cover candidates only via the existing permission-checked C2 preview for stock-purchase-explorer, within the fresh fingerprint-matched serving scope, positive validated monthly consumption, certified stock, non-negative cover below one month. Rank is within observed eligible evidence only, not organization-wide. Unavailable or stale evidence is omitted, never replaced with zero. Category summaries remain available without C2 permission.
- No new RPC, tables, permissions, schedule, storage or report snapshots. Existing function signatures, ACLs, STABLE and invoker security preserved. Independent WIP release gate untouched.

## Isolated acceptance

Extended existing rollback-only fixture suite: matches/overlap, mismatching stage, duplicates, missing queue evidence, denied PEQ, categorized count reconciliation, C2 qualified versus uncertified/negative, restricted or stale C2, authenticated on-demand document. PG16 and PG17 passed before production application.

## Live authenticated SQL (owner, read-only)

| Report | Time | Result |
| --- | ---: | --- |
| Daily, 16 Dec | 14.269 s | ON_DEMAND, REQUESTER_ONLY |
| Weekly, 7–13 Dec | 8.288 s | ON_DEMAND |
| Monthly, Nov | 18.911 s | ON_DEMAND |

All below existing 30 s generation timeout. A synthetic unassigned authenticated subject was denied both report generation and inventory analytics. ACL hashes confirmed after deployment: section `cc342b8e3522f4110c8810cb498088d4`, inventory `696cb685cc36640e33a759c32fb44941`, owner-only private section ACL and existing public inventory ACL retained.

Daily pipeline 2,685 rows, 358 matched current queue rows; weekly 2,686/359. This changing live position is intentionally not a historical closing snapshot. Transferred-only rows outside the queue remain unassessed, and other partial gate evidence is not a zero. Queue source 17 Dec 11:40 IST.

Materials: 1,815 stock lines (861 RM, 885 PM, 69 IND, zero unclassified), 1,446 positive, 362 zero, 7 negative, none missing. Category counts reconcile exactly. Known value ₹40,635,790.0756. IND certified positive-demand cover assessed for 8 of 69; 3 below one month. Observed candidates: 48 MM x 65 M Adhesive Tape (0 stock / 27 monthly); Medical Examination Gloves Medium (0 / 66.67 monthly); 48 MM x 130 M Adhesive Tape (77 / 105.5 monthly). C2 stock evidence 16 Dec, certified cutoff 8 Dec. No claim that the observed candidates represent all indirect stock constraints.

## Release boundary

Client PR #632 remains separate. Live signed-in browser/export acceptance is still required. This receipt is SQL verification, not a physical-device/PWA acceptance. No Electron or WIP financial release initiated.
