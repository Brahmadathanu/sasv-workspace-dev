# Executive Intelligence R8 governance delivery

Base main commit `c805ca9f6f88e6cc7b8570b2c6e259c4df927a99`. The candidate is `supabase/migrations/20261129104045_ei_r8_access_governance.sql`. It changes the reporting and permission boundaries in one transaction. The production catalog reads used for preparation were limited to schema definitions, ACLs, policy predicates, module keys and dependencies.

## Transition and cutover

The migration freezes writes to the canonical permission registry and assignments during the copy. A colliding target key aborts the transaction. Review any edit-only EI entry rows before the rehearsal. The migration also aborts on an anomalous edit-only entry assignment. Existing EI, KYC and commercial assignments are preserved. The rehearsal prints per-target assignment counts by mode, without account identifiers.

| Existing effective access | New assignments |
| --- | --- |
| EI entry View Only or Full Use | All seven lenses at the same mode, plus Export View Only for the existing Finance export workflow |
| EI entry and KYC View Only | Master, Identity and Audit View Only to preserve historical inspection |
| EI entry and KYC Full Use | Master, Identity and Lifecycle Full Use, plus Audit View Only |
| EI entry and commercial View Only or Full Use | Audit View Only. Commercial retains its current mode and covers both existing policy scopes |
| Legacy Sales Viewer, KYC or commercial grants without EI entry | No EI lens or specialized inheritance |

Explicitly review **Lifecycle**, **Master**, **Identity** and **Audit** inheritance before registration. Once the transition has run, assignments are independent and newly granted entry rights start with every lens and specialized capability denied. The transition matches legacy entry `can_view`. Flag anomalous edit-only entry rows for resolution before cutover. Normal Admin Console Full Use sets both flags.

1. Run [read-only preflight](EI_ACCESS_GOVERNANCE_PREFLIGHT.sql) under the governed reviewer. Confirm the existing 1,900 identities, 1,858 profiles, 1,422 active profiles and 1,633 classifications against the current approved snapshot. Reconcile the earlier 4,502 receivable and 547 payable bills and signed totals to the live snapshot or record the source date advance. Verify the exposed PostgREST schemas, role membership, grants, job owners and the originating module read paths.
2. Save the pre-change schema and relevant ACLs and canonical assignment rows in the approved backup location. Use a recoverable database checkpoint and keep the captures outside Git. In an isolated production-equivalent rehearsal, replace the final `COMMIT;` with `ROLLBACK;`. Confirm the anonymized copy counts, source fingerprints, role matrix and Admin Console assignment behavior. Verify installation cancels cleanly and capture the exact reversal against this same catalog.
3. Coordinate registration with the permission-aware client rollout. Existing EI users inherit their visible lenses and existing controls to support the handoff. Older pages can render an empty summary, surface a denial, or display unavailable controls for partial-access accounts. Keep partial-access rollout gated until the client described in the [permission contract](EI_ACCESS_GOVERNANCE_CLIENT_CONTRACT.md) is ready. After registration, verify the PostgREST schema cache and `p_export` argument, then run signed-in EI partial-access, legacy viewer, PEC vendor queue, stock/forecast, production and scheduled-job checks.
4. Before commit, an issue rolls back the whole transaction. After commit, pause EI permission assignment changes and capture any intervening changes. Use the rehearsed reverse DDL to restore the replaced views, their options and ACLs, the original RPC bodies and exact bill-page signature, the original policies and helper ACLs from the pre-change capture. Drop the new helpers after their references are restored. Remove the inserted assignments and targets from the canonical tables, and restore the KYC and Commercial registry metadata. Verify against the saved pre-change permissions and source fingerprints before reopening assignment. Prefer targeted reversal so intervening operational transactions are preserved. Coordinate reversal of the client contract with the server, and record the reversal using governed migration history.

## Evidence boundaries

The PostgreSQL replay uses sanitized upstream source rows, captured reporting definitions, registered reporting and KYC migrations, and the captured Admin Console assignment and revocation routines. Production-only historical fingerprint guards were omitted from the synthetic R3/R4 and R6 build. Local tests do not render the new capability-aware UI. That client work and production registration, hosted smoke, cron receipts and live rollback verification remain separate acceptance steps.

The preflight and signed-in staging smoke must verify the operational source allowlists and all scheduled and originating clients. The G7 operational transaction tables retain their existing independent access policies. Some of those policies allow broad authenticated transaction reads, covering source entries from which a separate consumer can derive figures. The EI lens boundary governs EI datasets and the listed shared reporting sources. Any further restriction on transaction visibility must be reviewed against the originating workflow and write policies.
