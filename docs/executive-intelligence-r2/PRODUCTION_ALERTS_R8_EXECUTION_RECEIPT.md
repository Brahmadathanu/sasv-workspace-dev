# EI R8 production and alerts execution receipt

PR [#584](https://github.com/Brahmadathanu/sasv-workspace-dev/pull/584), branch `chatgpt/ei-r8-production-alerts-server`. Checkpoint `cf928f7c127c55a263ddf23fe41da9e0565c4e66`; merge base and fetched `main` at preparation `4ac52b54`. The replaced SQL prototype is preserved in checkpoint history. All R8 server changes were consolidated into candidate migration `20261208210000`, now installed and registered as `20261208161725` (unchanged SQL bytes).

## Pipeline BMR correction

Independent live verification on `9d43edf044573cc356f2d2f97313e5b42d5b4d68` identified 2,067 recoverable missing upstream BMR IDs (101 WIP, 54 bulk, 8 bottled, 6 mixed and 1,898 transferred-only). The EI Pipeline now resolves by the exact product and batch pair using the register and completed same-BMR renames. It withholds missing or ambiguous identities. Batch size, UOM and RM/PM issue evidence use the resolved identity for both pages and exports. The upstream operational pipeline and its quantity measures are unchanged.

Regression fixtures cover null upstream IDs, a completed rename, an alias collision, shared batch numbers across products, a wrong-product upstream ID, issue valuation, quantity parity and identical page/export results. The new private identity view is denied to authenticated users and removed by rollback.

Independent production preflight confirmed both rollback preimage fingerprints below and verified that version `20261208210000` remains unapplied after `20261208111917`. Prior live timings below describe the baseline before this correction. The corrected head remains subject to exact-blob approval and authenticated activation checks.

## Verification

- Isolated PG17.12 EI baseline and R8 suite passed 46 tests. The targeted production harness installs the migration, exercises positive and negative access and reporting cases, runs rollback, and checks that the original function definitions match the live fingerprints.
- Live read-only checks confirmed 2,590 pipeline rows (133 not initiated, 101 WIP, 54 bulk, 8 bottled, 6 mixed, 2,288 transferred-only). September/October remain applied. November header 33 has 81 mappings and December header 34 remains draft with zero mappings.
- December receipt reconciliation corroborated 18 Kg rows / 2,489.56 Kg, two L rows / 4,000 L and one Nos row / 70,000 Nos across 20 identified batches. Filling was 22,270 recorded packs and FG transfer was 27,676 recorded packs. Separately, the Dec 8 Tally snapshot had 61 eligible lines and INR 1,615,383.46 in observed book transfer amount. The current eligible costing reference observed was run 143, valuation 22 October 2026.
- Read-only inlined queries against live sources ran in approximately 90 ms for Summary, 49 ms for Manufacturing, 80 ms for Filling & Packing, 89 ms for Exceptions, 1,382 ms for Pipeline page and 1,538 ms for full Pipeline. These are server execution times for instrumented source queries. Authenticated end-to-end timings for the final installed RPCs are pending.
- The PEC JIT/MRP PG17 fixture passed. Protected operational and client files are outside the committed delta. The handover documents withheld and covered values, permission-safe drills and the current limits of issue reconciliation.

## Activation and rollback

Production schema and registry were read only. Latest observed registered version was `20261208111917`; version `20261208210000` was absent. The rollback definitions were captured from live. Preimage MD5 values are `22713fb1ffd29fc2d0006903360d7964` for `get_mis_production_value_summary(date,date)` and `89031ef3e03a4de82ec07e2f0e25716c` for `ei_management_alerts()`.

1. Approve and pin the exact reviewed draft blobs through repository governance. Verify hosted checks and branch head against the reviewed commit. Confirm the exact live preimages and migration registry state, and rehearse authenticated positive, denied, partial-role and timing checks against a production-equivalent target.
2. Apply only `supabase/migrations/20261208210000_ei_production_approved_cost_reference.sql` as one transaction through the approved production migration path. Register the exact approved content under version `20261208210000` and verify the registry entry. Avoid bulk application of unrelated pending migrations.
3. Compare protected state and read-only counts, then smoke test the new Production modes and Management Alerts as authorized callers. Verify positive and denied requests, exports, review-only rows, and authenticated Summary/page <2s and full scope <5s. Keep the client transition gated until this evidence is recorded.
4. If activation must be reversed, use one transaction. Run `restore_management_alerts.sql`, then `restore_production_value_summary.sql`, then `drop_production_contracts.sql` from `supabase/rollback-evidence/ei-r8-production/`. Verify the two preimage MD5 values, ACLs and absence of the new public RPC. Reconcile the migration registry through the repository's approved rollback path after confirming the restored definitions.

### Exact SQL SHA-256 values

```text
8f3a945045d77f3e397e2f9824073349775af6cbae7ce9249c9af00beeb42585  supabase/migrations/20261208161725_ei_production_approved_cost_reference.sql
b4f5c4ae0f1896d8b400455c876fded2eb2018dcd5e7393cd05fb2e801e00207  supabase/rollback-evidence/ei-r8-production/drop_production_contracts.sql
f2f392afea208870690d2a1d40b23e7288f02b646026834474cc06b5fa28c2b0  supabase/rollback-evidence/ei-r8-production/restore_management_alerts.sql
a0210993849bfa593682b9160c7d47af2e943d1ec04055cb3b311f7615da5f5d  supabase/rollback-evidence/ei-r8-production/restore_production_value_summary.sql
```

See [server contract handover](PRODUCTION_ALERTS_R8_SERVER_HANDOVER.md) for RPC and client integration details.

## Production activation and authenticated acceptance — 8 Dec 2026
Exact independently approved source blob 7d98bd684f1e709fd0e6a22465c8c6cf553f9303 installed via Supabase migration connector. Generated registry version 20261208161725, name ei_production_approved_cost_reference; old candidate version 20261208210000 not installed. Rename repository path and its fixture/workflow references without changing migration bytes; do not replay. Pre-activation function fingerprints matched. Hosted PG16/17 and WP10 passed at 5109d17b2ddaf3e7f5d619b84a5c106ccbd4cf51.
Authenticated read-only smoke: Summary 1382.9 ms, Manufacturing 101.9 ms, Filling & Packing 70.7 ms, Pipeline page initial 2501.7 ms (three retest samples 1069.1, 998.5, 1034.3 ms), Exceptions 81.9 ms, full Pipeline 2898.7 ms, Alerts 4173.9 ms, legacy value summary 41.6 ms. SQL session timing, not browser RTT. All modes succeeded. Cold page latency outlier retained; alert performance needs optimization if client experience warrants it; no timeout increase. 2590 export rows, 2200 resolved BMR, all 101 WIP resolved. December receipts 2489.56 Kg, 4000 L, 70000 Nos, 20 distinct batches; 22270 filling packs, 27676 transfer packs; 21 qualified receipt groups reference value INR 1261129.0278439026, run 143 valuation 2026-10-22; Tally book INR 1615383.46/61 lines separately. Alerts 10 rows, 82 overdue WIP, 5 production evidence gaps, 328 incomplete debtor KYC, 6 net returns; review only. KYC deep link withheld for tested actor. Private identity view denial and separate authenticated actor denied both production and alerts passed. All six currently identified executive actors have all six lens permissions, so real partial-lens actor not available from this cohort; isolated fixtures cover that case. November header 33 remains applied 81/81 mapped; December header 34 draft 0/98 mapped. No operational data writes. Final-head CI and merge still required after registration.
