# Coordinated Stage 1 deployment, Stage 2 client switch and rollback boundary (2026-12-25, revision 3)

> **Revision 5 note (2026-12-25).** The migration SHA-256 is now `60ded043ba32835d6437fda31133c4c27ebb7aad08d3d3f3cb3207aab23917f8` and the rollback script SHA-256 `f1fb34853e26acdadadfa4ee69b9520ca32d1155dbfabc8688982796a52858f2`. The migration also retires the shelf-life support document (refusing to run if any support link or object exists; production has none) and the Edge function `eaushadhi-support-doc-verify` is no longer part of the deployment: only `eaushadhi-qc-report-verify` is deployed. Read-only check 1 gains: zero `SUPPORTING_DOCUMENT` links and zero `supporting-document/%` objects. Where this plan mentions support documents, the consolidated receipt, section 0, wins.

> Supporting document. The single authoritative current status is `CANONICAL_DOCUMENTS_CONSOLIDATED_RECEIPT_20261225.md`; if the two ever differ, the receipt wins.

**No step below is authorised.** Each numbered step needs its own explicit approval; the 30-minute figure is a target for the freeze, never a reason to skip a checkpoint.

## 1. Two different things that must not be confused

| | Definition | Where it is |
|---|---|---|
| **Planned operational commit point** | Step 6: the owner-supervised byte verification of the existing approved copy of product 262. It is where we *decide* the rollout is accepted and stop planning to roll back. | the deployment sequence |
| **Earliest technical irreversible boundary** | The first of: (a) any preparation, study identity, designation change or new report/approved-copy reservation after the migration; (b) any approved-copy byte verification (including a failed one); (c) any later migration in the ledger. After any of these `rollback_stage1_pre_data_only.sql` refuses (rehearsed: six refusal scenarios), because rolling back would destroy or orphan records. | receipt section 5 |

The planned commit point is (b) for 262. Boundaries (a) and (c) can occur earlier **only** through a path the freeze below closes (a) or the deployment lock closes (c). Whatever happens first, the answer is the same: the rollback script refuses by itself; recovery is roll-forward.

## 2. The freeze: what it covers, how it is enforced, verified and lifted

**Enforced by the database, not by convention.** The migration creates `regulatory.eaushadhi_canonical_freeze` with `frozen = true` in the same transaction that changes everything else, so there is no moment when the new code runs unfrozen. While frozen, every function that can cross boundary (a) raises `55000 CANONICAL_FREEZE_ACTIVE` for **every** caller — web, Electron, stale client, scripts through the public RPCs:

| Closed during the freeze | Boundary it protects |
|---|---|
| `rpc_eaushadhi_qc_preparation_save_v1` (create **and** update), `…verify_v2`, `…reopen_v1` | new preparation / study identity; row states the rollback pre-image would not match |
| `rpc_eaushadhi_qc_designate_entry_preparation_v1` | designation change |
| `rpc_eaushadhi_qc_report_reserve_v1`, `rpc_eaushadhi_approved_copy_reserve_v1` | new reservations (and, because storage writes are path-locked to reservations, any new upload) |
| `rpc_eaushadhi_qc_prep_run_arm_v1` | background automation: no portal run can be armed mid-cutover (also a safety measure) |
| `INSERT` into `eaushadhi_worker_run` and `eaushadhi_composition_run` (triggers) | no Product Details or Composition portal run can start during the switch-over (an unattended or old-client run would act on an unchecked document) |
| legacy `rpc_eaushadhi_document_upload_contract`, `rpc_eaushadhi_register_approved_product_copy` | refuse with `55000 …_FROZEN` permanently until Stage 3 drops them |

Pre-existing reservations: the migration's pre-flight **aborts** if any reservation is still `RESERVED` (a flow mid-way); production holds none (read-only check 2026-12-25: one `REGISTERED/VERIFIED_BYTES` report reservation). Registrations of earlier reservations cannot happen because none are open.

**Left open on purpose, and narrowed (the selective lift for the owner-supervised 262 acceptance):** reading everything, and the Edge verifier → `rpc_eaushadhi_qc_report_record_byte_check_v1`, **which while the freeze is active records only the approved copy of Product 262 that the migration backfilled (marker: no preparation, a `REGISTERED` event with source `canonical-documents-stage1-backfill`) and only for an approver** (`APPROVER` role grant; production holds two active grants, so the role alone is not the scope; the exact reservation is). Anyone else, any other product or reservation, or a stability report, is refused with `CANONICAL_FREEZE_ACTIVE` and nothing changes (rehearsed in the preservation script: refused attempt leaves the copy `UNVERIFIED_BYTES`). Because reservations cannot be created while frozen, the only record that can exist for the verifier to check is Product 262's backfilled approved copy, so the exception is selective by construction and by role. The migration backfills the existing approved copy of 262 as a `REGISTERED / UNVERIFIED_BYTES` reservation, so the acceptance operation needs **no new reservation or upload**: the owner presses "Verify document" on the 262 Documents card (new web client) which calls the Edge verifier. Nothing else is needed, so nothing else is opened.

**Verified at three points:** (1) after the migration, `select regulatory.eaushadhi_canonical_freeze_state_v1()` shows `frozen: true`, and a read-only call of a gated RPC with an unusable argument returns `CANONICAL_FREEZE_ACTIVE` (proof the gate is live, nothing is created); (2) the Documents card reads `canonical_freeze` from `rpc_eaushadhi_document_state_v1` and shows a plain "document system is being switched over" notice instead of a raw error; (3) before the lift, the six rollback-boundary facts are re-queried read-only (no new preparation/identity/designation/reservation; one approved-copy reservation, verified).

**Lifted once, by the database's own rule.** `regulatory.eaushadhi_canonical_freeze_lift_v1(note)` (service role only; the note must carry the acceptance evidence) refuses unless the approved copy of Product 262 has been positively verified (`eaushadhi_canonical_acceptance_verified_v1`: the exact backfilled reservation is `VERIFIED_BYTES` and its asset, digest, storage object and evidence agree; a missing, unchecked, failed, changed or non-current copy refuses, and a failed check is recovered only by a reviewed roll-forward, never by changing the lift) and also while any approved copy still awaits byte verification (`FREEZE_LIFT_REFUSED`), refuses a second lift, and cannot be undone: a trigger forbids re-imposing, deleting or truncating the freeze row. Rehearsed in the preservation script (lift refused before the byte check, accepted after) and suite 24 (K1–K16).

**Retirement.** Purpose: the cutover window only. Removal condition: freeze lifted. Removal: Stage 3 drops the table, the guard, the three functions and the gate calls. It holds no business truth and no other mechanism depends on its history.

**Other concurrent deployment activity (boundary (c)).** A later migration from another workstream landing between steps 4 and 6 would make the rollback refuse (`later migrations are registered in the ledger`). The deployment is therefore run as a **deployment lock**: no other migration or Edge deployment for this project between step 4 and step 7, stated before step 4 and re-verified by reading the ledger head at each checkpoint (it must still be the version of this migration).

## 3. Sequence

| # | Step | Window effect | Checkpoint before moving on |
|---|---|---|---|
| 0 | Independent audit passes; hosted PG16/17 green at the exact head; owner approves that commit and the fingerprints in the receipt | none | fingerprints in the receipt equal the branch |
| 1 | **Deploy the Stage 2 web client in dual mode** | none — it detects the old server and keeps today's flows | smoke: every screen behaves as today |
| 2 | Read-only re-verification: ledger head, the 18 audited function bodies and the readiness view definition (drift guard), bucket config, object count, no `RESERVED` reservation, other-workstream migrations/Edge deployments paused | none | all equal the receipt |
| 3 | **Apply the migration** in one transaction (its own ledger row included). Freeze starts atomically. | **freeze starts** | `ALREADY_APPLIED` guard works; freeze state `true`; 262 recheck valid; readiness view for existing data unchanged |
| 4 | **Deploy the new Edge verifier** | none new | `list_edge_functions` shows the new version and source hash; one read-only call returns the designed 401/405 |
| 5 | Re-run the boundary facts read-only | none | no boundary-(a) record exists |
| 6 | **Owner-supervised acceptance: "Verify document" on the 262 approved copy** | **planned commit point** | asset 1 `VERIFIED`, digest recorded, one `BYTES_VERIFIED` event; sha/size equal the stored values |
| 7 | **Lift the freeze** (note carries step 6 evidence); deployment lock released | **freeze ends** | `frozen: false`; the new web client's flows work for one owner-supervised reservation per kind (separate approval) |
| 8 | Electron worker update to its users (separately approved and released after PWA acceptance) | closes the Electron gap | worker reserves with the server-provided names |
| 9 | **Separately approved:** bucket limits (PDF-only, 2 MiB) | none for canonical kinds | pre-flight query returns the expected counts |
| 10 | Cleanup commit removing the client's legacy branch; Stage 3 later | none | — |

Expected freeze duration: step 3 to step 7, target under 30 minutes, ending when — and only when — every checkpoint above has passed. Steps 1 and 8 deliberately sit outside the window: the PWA is ready before the freeze begins and Electron is not needed for acceptance.

## 4. SQL/Edge intermediate states (tested, not assumed)

| State | SQL | Edge verifier | Behaviour | Evidence |
|---|---|---|---|---|
| S0 | old | v3 (production today) | today's behaviour | production audit |
| **S1** | **new** | **v3** | functional: v3 reads only fields the new target RPC still returns, and the SQL recorder (the single authority on size, header, hash, object identity and responsibility by kind) does the recording. Only the pre-check by responsibility kind is v3's old one. | contract tests `state S1`; target-shape comparison |
| S2 | old | new | **fails closed**: the new verifier refuses a target without `document_kind` (`409 DOCUMENT_KIND_UNSUPPORTED`) and never downloads | contract test `state S2` |
| S3 | new | new | target | suites and preview |

Consequences: **deploy order is SQL first, Edge second** (S0→S1→S3, never through S2); **restoration order is the reverse: restore the Edge (v3 source, hash-checked against the retained copy `supabase/tests/eaushadhi/fixtures/edge_verifier_v3_deployed_20261225.ts`, sha256 `2509399b…87bbe`) first (S3→S1, still fully functional), then run the SQL rollback (S1→S0)**. Restoring the SQL first would pass through S2 and block byte verification until the Edge is restored. If the SQL rollback refuses (boundary crossed), the system simply stays in S1 or S3 — both valid — and recovery is roll-forward.

## 5. Go / no-go and abort

- Abort before step 6 for any checkpoint mismatch, the drift guard refusing the migration (a production body changed since the audit), the verifier not returning the documented responses, or any boundary-(a)/(c) fact appearing: restore Edge (if deployed), then run the SQL rollback; if the script refuses, roll forward.
- After step 6: roll-forward only (receipt section 5).
- No gate may be skipped to meet the target duration; if a checkpoint needs longer, the freeze simply stays on (it blocks only the cutover-relevant mutations, with a plain message).

## 6. Pre-conditions to complete before step 1
Audit report; hosted Linux PG16/17 green at the exact head (including rollback rehearsal and preservation); Stage 2 web client built, contract-tested and read-only checked; owner decisions recorded (Electron release, jpg/png, deployment lock); separate approvals for the migration, the Edge deployment, the freeze lift, and the later bucket change.

## 7. The exact boundary-crossing operation, and the interval before the freeze is lifted

**First crossing (planned):** the Edge function `eaushadhi-qc-report-verify` calls `rpc_eaushadhi_qc_report_record_byte_check_v1` on the backfilled approved-copy reservation of Product 262, moving it from `UNVERIFIED_BYTES` to `VERIFIED_BYTES` (or `BYTES_MISMATCH`). That single call changes the asset row (`SOURCE → VERIFIED`) and appends one event, which is exactly what `ROLLBACK_REFUSED: an approved copy has been verified` detects. Nothing else in the planned flow can cross earlier: every other boundary-(a) operation is closed by the database freeze, and boundary (c) by the deployment lock.

**Interval between the byte check and the lift.** After the check the rollback is already refused (the boundary is crossed), so a concurrent client cannot "use" the interval to do something the rollback would have protected: nothing is left to protect. The freeze nevertheless stays on until the owner lifts it, so the interval is still read-only for everything except further approver byte checks (none can exist). The lift is `service_role` only, needs a note of at least 10 characters, is refused while any approved copy awaits verification (authoritative server evidence, never a client report), and cannot be undone. A client that reports success does not lift anything.

**Stale sessions and old clients.** A stale PWA or an old Electron worker meets the same database gates as any client (see the matrix in the Stage 2 contract); none has a way around a trigger or a gate. Outstanding reservations: the migration aborts if any is `RESERVED`. Background operations: portal-run arming is gated; Product Details and Composition runs write neither documents nor preparations and cannot cross a rollback boundary.

## 8. Roll-forward procedure (after the boundary)

1. **Do not run the rollback script** (it refuses by itself). Keep the freeze on; it costs nothing and blocks only document and QC mutations with a plain message.
2. Classify the defect: **client only** → redeploy the previous or fixed web build (cache refresh); **Edge only** → redeploy the fixed function, or the retained v3 source (fixture) — v3 works on the new SQL (state S1) but cannot verify new-naming reports; **SQL** → a new forward migration (never an edit), rehearsed on PG16/17 with the preservation and regression suites, applied only with a fresh approval; **data** → corrected through the existing RPCs so the append-only ledgers keep the history.
3. Re-run the read-only checkpoints (freeze state, document state of 262, readiness view fingerprint) before lifting.
4. Lift only after the fix is verified and the owner approves.

## 9. File-format and bucket audit (read-only, 2026-12-25)

Bucket `eaushadhi-evidence` today: limit 20 MiB, MIME PDF/JPEG/PNG. Contents: **2 objects, both `application/pdf`, 904,982 and 1,723,549 bytes** (both below 2 MiB). `document_asset`: one approved copy and one stability report, both PDF, both active. There is no support-document table in the database, and the only storage policies naming the bucket are this module's four (`eaushadhi_evidence_select/insert/update/delete`). **No existing legitimate evidence is invalidated by restricting the bucket to PDF and 2 MiB.** Recommended canonical resolution: apply the restriction in the same change window as the migration (after step 6, never before: a restriction before the byte check adds a second failure mode to the acceptance step), and keep JPEG/PNG out of the canonical flow. No exception was found. The restriction is a separate approval; nothing was changed.
