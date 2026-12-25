# Coordinated Stage 1 deployment and Stage 2 client switch (2026-12-25)

Goal: the temporary write freeze (approved-copy registration, new-pattern report reservations) is as short as possible, and nothing is applied without its own approval. **No step below is authorised yet.**

## 1. What is frozen, and for whom
From the moment the migration commits until a Stage 2 client is in use: (a) approved-copy upload/registration (legacy RPCs raise `55000`), (b) report reservations from a client that still uses the old file-name pattern (fails closed at registration). Everything else — reading, editing preparations, verification, readiness, portal-side work for product 262's existing report — is unaffected. The signed-in web client for most users only reads.

## 2. Sequence (each numbered step is a separate approval; checkpoints are read-only)
| # | Step | Window effect | Checkpoint before moving on |
|---|---|---|---|
| 0 | Independent audit passes; hosted PG16/17 run green; owner approves the exact commit and fingerprints in the receipt | none | receipt fingerprints match the branch |
| 1 | **Pre-stage the Stage 2 web client in dual-mode** (§ Stage 2 contract, approach 3) and deploy it *before* the migration | **none** — probe finds no state RPC, legacy flows continue | smoke: every screen behaves as today |
| 2 | Re-verify read-only: ledger head, the 17 function md5 values of the drift guard, bucket config, object count | none | all equal the receipt |
| 3 | **Apply the migration** (one transaction, atomic with its ledger row) | freeze **starts**; the dual-mode web client switches itself on at the next page load | post-checks: `ALREADY_APPLIED` guard works, 262 recheck valid, readiness view unchanged |
| 4 | **Deploy the Edge verifier** (new source) | approved-copy and new-report verification now work | `list_edge_functions`: new version/source hash recorded; one read-only call returns 401/405 as designed |
| 5 | Owner-supervised verification step: reserve → upload → register → verify the **approved copy of product 262** with the new web client | freeze effectively **ends** for web users | asset 1 becomes VERIFIED with the recorded digest; byte event present |
| 6 | Electron worker update delivered to its users | closes the Electron gap | worker reads state and reserves for the next report version |
| 7 | **Separately approved:** bucket limits SQL (PDF-only, 2 MiB) | none for canonical kinds | pre-flight query returns the expected counts |
| 8 | Cleanup commit removing the legacy branch of the client; Stage 3 later | none | — |

Expected freeze duration: from step 3 to step 5, target **under 30 minutes** (the migration itself runs in seconds; steps 4–5 are the owner-supervised ones). Because step 1 removes the client-side dependency, no web user needs a new deployment during the window. Electron users are the residual risk (step 6): until updated, an Electron report upload fails closed with a visible message; its read paths and portal runs on existing evidence are unaffected.

## 3. Go / no-go and rollback
- **Pre-data rollback** is available only while the boundary holds (`rollback_stage1_pre_data_only.sql`, receipt section 5). Steps 3 and 4 create no canonical records, so a failed checkpoint there can still be rolled back: run the rollback script, then restore the previous Edge verifier (receipt section 5). **Step 5 crosses the boundary** (it verifies the approved copy): after it, recovery is roll-forward only. Therefore step 5 is the commit point and is taken only after step 4's checkpoint, with the owner present.
- Between steps 3 and 5 nothing is written by users that the rollback boundary would reject, except an approved-copy reservation by a user who starts the new flow early; the rollback script refuses in that case (rehearsed) and the roll-forward path applies.
- Abort criteria: any checkpoint mismatch; the drift guard refusing the migration (production body changed since the audit); the verifier not returning the documented responses.

## 4. Pre-conditions to complete before step 1
Audit report; hosted Linux PG16/17 green including the rollback rehearsal; owner decision on Electron distribution; Stage 2 client built, contract-tested and read-only checked in the preview; separate approvals recorded for migration, Edge deployment, and (later) bucket change.
