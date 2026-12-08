# EI R8 production and alerts execution receipt

PR [#584](https://github.com/Brahmadathanu/sasv-workspace-dev/pull/584), branch `chatgpt/ei-r8-production-alerts-server`. Checkpoint `cf928f7c127c55a263ddf23fe41da9e0565c4e66`; merge base and fetched `main` at preparation `4ac52b54`. The replaced SQL prototype is preserved in checkpoint history. All R8 server changes are consolidated into the existing unapplied migration `20261208210000`.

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
bcefc3abd5eb392cd421ffa7ddc8a6cde456df85356a6aecfc27fe3c6f6475be  supabase/migrations/20261208210000_ei_production_approved_cost_reference.sql
4f0d7a8a912083807b081e2e219144fee20c143d606fadb57c4d892b48328cfa  supabase/rollback-evidence/ei-r8-production/drop_production_contracts.sql
f2f392afea208870690d2a1d40b23e7288f02b646026834474cc06b5fa28c2b0  supabase/rollback-evidence/ei-r8-production/restore_management_alerts.sql
a0210993849bfa593682b9160c7d47af2e943d1ec04055cb3b311f7615da5f5d  supabase/rollback-evidence/ei-r8-production/restore_production_value_summary.sql
```

See [server contract handover](PRODUCTION_ALERTS_R8_SERVER_HANDOVER.md) for RPC and client integration details.
