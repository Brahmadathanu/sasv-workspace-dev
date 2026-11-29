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

## Local verification receipt

PostgreSQL 17.4 (Debian 17.4-1.pgdg120+2, x86_64) ran in disposable local clusters. Node v24.22.3 ran the Node suites. The migration's LF SHA-256 is `4eaf6a2db072bd3447646365f57ebdb594f50ea2e395c208113fa20964a93475`.

| Verification | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| Governance, R3/R4 access and G7 exception reconciliation | 20 | 0 | 0 |
| Registered KYC and State/sorting, including concurrent writers | 134 assertions | 0 | 0 |
| Remaining G7, R3/R4 and S7 PostgreSQL suites | 176 | 0 | 43 |
| PEC purchase allocations PostgreSQL fixture | 109 assertions | 0 | 0 |
| PEC regression and real SQL export adapter | 83 | 0 | 0 |
| WP10 database guard, horizon, preview and provenance | 4 files, 148 assertions | 0 | 0 |
| WP10 client, source guard and Finance ageing | 96 | 0 | 0 |
| EI reporting and client regression, initial host run | 176 | 10 | 1 |
| WebKit retry covering all ten initial launch failures | 24 | 0 | 0 |

Of the 43 G7 skips, 41 require the protected production catalog packet and supplement, one requires live definitions and owner authorization, and one marks production-equivalent business-flow self-tests as unavailable. The test substitute for the production valuation data reaches the authorized no-approved-cost branch. The governed stage should exercise the approved-cost result and all originating clients.

The governance harness runs the migration with ROLLBACK before the committed test pass and verifies the canonical lens targets and capability RPC are absent afterwards. A colliding target returns `23505`. An anomalous edit-only legacy entry fails with `23514`. Its two eligible synthetic legacy assignments produced 14 lens assignments and two export views. The synthetic KYC editor received lifecycle, master and identity edits. Both eligible KYC/commercial principals received the audit view.

The negative tests exercise each lens, module-only access, anonymous JWTs, private helper calls, missing source permissions, direct classifications and profiles, raw Finance and stock snapshots, private materializations, ETL logs, alias and master writes, unauthorized lifecycle transitions, stale profile revision, independent commercial and audit access, and verification after Admin Console revocation. Denied set-returning reports and authorized report projections were checked separately. The WP10 source guard pins the three changed server files to their exact blobs and this branch. Its mutation checks reject changed paths, working blobs, other branches and the service worker.

Reproduce the governance replay with `node --test supabase/tests/mis_g7/ei_r3_r4_access_pg.test.mjs scripts/mis-g7-reporting/reconcile.pg.test.mjs` and the legacy KYC/State regression with `bash supabase/tests/mis_g7/debtor_kyc/run.sh`. The G7 run included `supabase/tests/mis_g7/{prod_equivalent,s7}/*.test.mjs`. The PEC export adapter was fed by the existing PostgreSQL fixture and export scripts. All test records used synthetic identities and data.

The initial combined EI run reported ten WebKit launch failures because browser runtime libraries were absent and skipped the PostgreSQL reconciliation test on the browser host. After supplying the libraries in a disposable browser directory, the targeted WebKit retry passed all ten cases, including fourteen nested viewport/theme checks. The skipped SQL reconciliation case passed in the PostgreSQL run above. The broader combined C1/WP10/PEC run yielded 350 passes, five failures and eight skips. Its four missing-PostgreSQL WP10 suites passed in the disposable PostgreSQL run, its pre-commit source-guard failure passed against the committed exact pins, and its eight skipped PEC export parity cases passed with the real fixture export.
