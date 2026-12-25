# Canonical documents — Stage 1 implementation and acceptance receipt (2026-12-25)

Specification: revision 6, `docs/eaushadhi/SERVER_PLAN_CANONICAL_DOCUMENTS_20261224.md` @ `b4d8a622` (owner-approved for implementation).
Branch: `claude/eaushadhi-canonical-documents-server`, based on `origin/main` `9e241a0e`. The exact commit is the branch tip that contains this file (`git rev-parse HEAD`).
**Nothing in this receipt has been applied to production.** No migration, Edge deployment, storage change, role change, portal operation or production evidence verification was performed.

## 1. Fingerprints (SHA-256 unless stated)
| Artifact | Fingerprint |
|---|---|
| `supabase/migrations/20261225100000_eaushadhi_canonical_documents_stage1.sql` | `d27c386381cb8466931739d9ffb220a2c78d5d20b854e7c94a17c60f6ddf80b6` (md5 `fde7208652baf3b2e0af72460df5cd3e`) |
| `supabase/functions/eaushadhi-qc-report-verify/index.ts` | `b5b4bf2c42d9eaddd11a790a1288abb61e7ee35b95aa0a3860152c8b2ebddf24` |
| `supabase/tests/eaushadhi/24_canonical_documents_stage1_acceptance.sql` | `7d905d62abf5e797bb7875cd030db346b16d73b575f72d25bb9ff3980303e2b5` |
| `docs/eaushadhi/evidence/STORAGE_BUCKET_LIMITS_STAGE1_20261225.sql` (not applied) | `f9a339a3b0e7472193cfa31c3cc92321a53c48037b3dacf548f6852c52144023` |

Migration version frozen at `20261225100000`; production ledger head re-verified read-only on 2026-12-25 as `20261224150000`; `origin/main` `9e241a0e`. No other workstream's migration was touched and no ledger reconciliation was attempted.
The migration is generated from three parts (header/schema, functions, tail) plus production function bodies patched by asserted single-occurrence anchors; the generated file is the artifact.
The migration refuses to apply twice (`ALREADY_APPLIED`) and, where the `supabase_migrations` schema exists (production), refuses unless sixteen live function bodies match the md5 values audited on 2026-12-25.

## 2. What Stage 1 delivers (mapped to the approval items)
1. **Compatibility.** Controlled write freeze, no duplicate mechanisms: `rpc_eaushadhi_document_upload_contract` and `rpc_eaushadhi_register_approved_product_copy` raise `55000` (`APPROVED_COPY_CONTRACT_FROZEN` / `APPROVED_COPY_REGISTRATION_FROZEN`) until the Stage 2 client ships. Deployed clients still use the old report-name pattern; new reservations carry the new naming epoch, so an old client's registration of a new-pattern report fails closed. Product 262's existing report (epoch 1) is untouched. Vocabulary: `QC_TEST_REPORT` → `STABILITY_REPORT` by a keyed relabel (one row in production).
2. **Protocol matrix.** N/A is valid for Classical only, carries only the protocol selection, needs no report and no binding, and verifies by maker–checker alone. Every genuine study (either class) needs a registered, byte-verified report bound at verification. Proprietary N/A is refused at save and flagged NOT_READY if a product is later reclassified.
3. **Identity.** Immutable `study_no` per product (monotonic counter); one designated preparation per product (head + append-only contiguous log); composite foreign keys enforce product/preparation identity; every historically designated preparation is protected from deletion (`ON DELETE RESTRICT` on both the designated and the superseded reference); supersession is blocked once portal entry has started or is verified.
4. **Product 262 preserved.** `scripts/eaushadhi-server-canonical-preservation.mjs` fingerprints every row before and after the migration on a production-faithful miniature. Only authorised differences exist: `document_asset.document_type` relabel; new reservation columns `document_kind`, `naming_epoch`; new identity/designation rows. Stability evidence (asset, reservation, byte events, binding, storage object, preparation) is byte-identical and the recheck stays valid.
5. **Approved-copy verification fingerprint (separate).** The migration adds exactly one REGISTERED reservation (epoch 2, `UNVERIFIED_BYTES`) and one REGISTERED event for each well-formed existing approved copy (production: asset 1). The asset row is not rewritten. The first byte check by the Edge verifier is the only later change: `generation_status` SOURCE → VERIFIED plus added metadata keys; no other column (asserted by the script).
6. **Bucket.** Not changed by the migration. See `STORAGE_BUCKET_LIMITS_STAGE1_20261225.sql` for the audit of consumers (two canonical kinds; the dormant `OTHER` supporting-document path with zero production rows; Electron readers/writers are PDF-only) and a pre-flight query. Requires separate production approval.
7. **History preserved.** No migration edited; no row deleted; audit history intact. Obsolete active mechanisms are frozen (stubs), not rewritten history; Stage 3 retires the study-keyed tables.
8. **Consistent locking.** Order everywhere: product advisory lock → designation head (FOR SHARE; FOR UPDATE for supersession) → preparation → reservation. Designation, reservation, registration, verification, byte recording and run arming all check ownership/designation, the kind-specific responsibility (QC_EDITOR for reports, DOCUMENT_EDITOR for approved copies; enforcement itself stays OFF) and the expected row/designation version (`40001` when stale).

Evidence immutability: a trigger on `document_asset` forbids deleting or altering any column of reservation-linked assets except the one-shot verifier transition (PENDING/SOURCE → VERIFIED/FAILED), gated by a transaction-local setting that only the byte recorder sets.

## 3. Test evidence (disposable PostgreSQL 16.16 and 17.12, local; the CI workflow runs the same on 16 and 17)
- `eaushadhi-server-final-regression.mjs`: **33 suites, 982 assertions, 0 failures on both 16 and 17** (suite 24 = 142 assertions: constants and naming, vocabulary, identity/designation, protocol matrix, one-mechanism reports, approved copy, storage lock/write policy, role-by-kind, privileges, and four true two-session concurrency scenarios — competing supersessions give exactly one winner, concurrent approved-copy reserves return one reservation, concurrent report reserves give distinct versions, designation racing reservation never leaves a half state).
- `eaushadhi-server-canonical-preservation.mjs`: PASS on 16 and 17.
- Edge verifier `node --test`: 11/11 pass (kind-aware roles; unknown kind → 409).
- Suite 10 (scale) failed once when two regressions ran concurrently on one machine (5 s wall-clock assertion) and passes when run alone; not a Stage 1 effect.
- `eaushadhi-server-runner-safety.test.mjs`: three tests fail on this Windows host only (they rely on a unix-socket fake `psql`); unrelated to this change, expected to pass on the Linux CI.
- Not extended to Stage 1 (native-preparation-specific, unchanged by this work): image-roundtrip and cutover-rehearsal runners. **Not run here:** the Supabase-specific behaviours (real storage service, real Edge runtime) — the verifier is tested with a faked service; the fixture has no `supabase_migrations` schema, so the production drift guard itself is exercised only against production on apply.
- Security review (catalog): all definer functions pin `search_path`; internal functions are service_role-only; new public RPCs are authenticated + service_role, never anon; new tables have no client grants, RLS plus the reviewer-quarantine policy and DML-reject trigger. The three renamed `*_study_v1` functions were explicitly locked after review found they would otherwise inherit fixture defaults.

## 4. Deployment sequence (each step needs its own explicit approval)
1. Independent audit of this branch. 2. Re-verify ledger head and the md5 drift guard inputs read-only. 3. Apply the migration (one transaction). 4. Deploy the Edge verifier (`eaushadhi-qc-report-verify`). *Between 3 and 4 approved-copy verification and any new report verification wait; existing evidence is unaffected.* 5. Separately approved: apply the bucket SQL. 6. Stage 2 client (switch to the new reservation/registration RPCs; PDF-only, 2 MiB). 7. Stage 3 retirement. Until Stage 2, approved-copy upload is frozen by design and the portal-run arm remains restricted to product 262.

## 5. Rollback boundary and recovery
- **Pre-data boundary** (rollback is permitted only while all of these hold): the only rows in the four new tables are those created by the migration backfill; no `STABILITY_REPORT` reservation has epoch 2; the only approved-copy reservation rows are the migration-created ones with no byte event; no new asset has been registered through the new RPCs. Within the boundary the procedure is: stop traffic to the RPCs; in one transaction drop the new tables, trigger and functions, restore the sixteen pre-image function bodies (captured from the production audit; the drift-guard md5 values identify them), restore the old constraints, relabel `STABILITY_REPORT` back to `QC_TEST_REPORT`, delete the migration-created approved-copy reservation rows and events, and remove the ledger row. **This reverse script has not been written or rehearsed**; it must be produced and rehearsed on disposable PostgreSQL 16/17 before the migration is applied, if the owner requires a rollback route.
- **After the boundary** (any new canonical record exists): no rollback. Recovery is roll-forward only — a corrective migration that fixes the defect while keeping the records; because the new tables are append-only and every asset is immutable, forward fixes never rewrite evidence. A frozen legacy stub can be re-enabled by a corrective migration if an emergency requires the old approved-copy path.

## 6. Known limits and open items
- Portal runs for N/A preparations are not supported in this release (`NA_PORTAL_RUN_NOT_SUPPORTED_V1`); the arm RPC is restricted to product 262 anyway.
- `rpc_eaushadhi_register_supporting_document_v1` (type `OTHER`, up to 20 MiB, unused in production) is untouched and retired in Stage 3.
- Outstanding records from the specification: R-REG (regulatory citation for Proprietary-only applicability) and R-DATE.
- R9–R20 client commits remain local in the fine-tune worktree; Composition is on hold.
