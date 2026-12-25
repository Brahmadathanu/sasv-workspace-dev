# Canonical documents — Stage 2 client contract and implementation approach (2026-12-25)

Status: **plan only.** No client restructuring begins until the independent audit of the Stage 1 server branch is complete. The R9–R20 local commits in `D:\claude-sessions\sasv-wt-ea-finetune` (branch `claude/eaushadhi-live-finetune`, unpushed) are preserved untouched.
Server source of truth: `supabase/migrations/20261226100000_eaushadhi_canonical_documents_stage1.sql` on `claude/eaushadhi-canonical-documents-server`.

## 1. Server surface the client will use (all `authenticated`; none callable by `anon`)
| Purpose | Call | Notes |
|---|---|---|
| Read everything needed to draw the document panels | `rpc_eaushadhi_document_state_v1(p_product_id)` | Read-only. Returns `product_class`, `limits{max_bytes,mime_type}`, `designation{preparation_id,designation_seq,locked_by_portal_entry}`, `approved_copy{state,latest,latest_registered_version}`, `studies[]{preparation_id,study_no,designated,preparation_status,row_version,protocol,requirements,report_state,latest_report}`. `report_state` ∈ NOT_REQUIRED, MISSING, RESERVED, REGISTERED_UNVERIFIED, VERIFIED_BYTES, BYTES_MISMATCH. Doubles as the **capability probe** (function missing ⇒ pre-Stage-1 server). |
| Approved copy: reserve | `rpc_eaushadhi_approved_copy_reserve_v1(p_product_id, p_expected_latest_version default 0)` | Returns `reservation_id, version_no, bucket, expected_file_name, expected_storage_path, max_bytes, idempotent`. Idempotent while a reservation is open. `40001 STALE_APPROVED_COPY_VERSION` when another version registered meanwhile. DOCUMENT_EDITOR. |
| Approved copy: register | `rpc_eaushadhi_approved_copy_register_v1(p_reservation_id, p_object_id, p_original_upload_file_name, p_claimed_sha256)` | Server checks the uploaded object (exists at the reserved path, PDF, ≤ max_bytes). Returns `document_asset_id, integrity_status=UNVERIFIED_BYTES`. |
| Report: reserve / register | `rpc_eaushadhi_qc_report_reserve_v1(p_product_id, p_preparation_id, p_expected_row_version)` / `rpc_eaushadhi_qc_report_register_v1(p_reservation_id, p_expected_row_version, p_object_id, p_original_upload_file_name, p_claimed_sha256)` | Unchanged names and arguments. Refused for N/A (`QC_REPORT_NOT_APPLICABLE`) and for a non-designated preparation (`PREPARATION_NOT_DESIGNATED`). QC_EDITOR. |
| Byte verification (both kinds) | Edge `eaushadhi-qc-report-verify` body `{product_id, reservation_id}` | The one verifier. Response now carries `document_kind`. 403 when the caller lacks the role for the kind; 409 `DOCUMENT_KIND_UNSUPPORTED` for an unknown kind. |
| Designation | `rpc_eaushadhi_qc_designate_entry_preparation_v1(p_product_id, p_preparation_id, p_expected_designation_seq, p_reason)` | `40001 DESIGNATION_SEQ_CONFLICT`, `23505 ALREADY_DESIGNATED`, `55000 DESIGNATION_LOCKED_BY_PORTAL_ENTRY`. |
| Preparation lifecycle | `rpc_eaushadhi_qc_preparation_save_v1 / review_v1 / verify_v2 / reopen_v1` | Unchanged signatures. N/A preparations: only the protocol key is accepted; verify needs no report; reopen has no binding to supersede. Errors: `23514 QC_PROTOCOL_NA_NOT_ALLOWED_FOR_PROPRIETARY`, `55000 PREPARATION_LOCKED_BY_PORTAL_ENTRY`. |
| Frozen (do not call) | `rpc_eaushadhi_document_upload_contract`, `rpc_eaushadhi_register_approved_product_copy` | Raise `55000 APPROVED_COPY_CONTRACT_FROZEN / APPROVED_COPY_REGISTRATION_FROZEN`. |

Rules for the client: it **never computes** a file name, storage path, version or limit — it uses the reservation. The only upload target is `expected_storage_path` with `upsert:false`, content type `application/pdf`, size ≤ `max_bytes`. Every error is mapped to a plain-language message from the table above; raw SQLSTATEs are not shown.

## 2. Flows
**Approved copy.** probe/state → (user picks a PDF; client checks PDF + size against `limits`) → reserve (expected version = `latest_registered_version`) → storage upload to the returned path → register (client SHA-256 is a claim only) → invoke the verifier → re-read state → show VERIFIED_BYTES (or BYTES_MISMATCH with a re-upload path that reserves the next version). Orphan cleanup: if registration fails after upload, remove the object only while the reservation is still RESERVED.
**Stability report (genuine study).** designated preparation + class from state → reserve → upload → register → verify → fill `report_filename` / `report_sha256` in the preparation from the verified reservation → maker–checker verification binds it.
**Classical N/A.** The protocol selector offers N/A only for Classical; choosing it hides every study/report field and the report panel shows "Not required". Verification, reopen and readiness need no report. (Portal execution for N/A is not part of this release.)
**Designation.** The study list shows study numbers and the designated one; "Make this the portal-entry study" calls the designation RPC with the displayed `designation_seq`; locked state is shown when `locked_by_portal_entry`.

## 3. Files expected to change (from a read of the current client)
- `public/shared/js/eaushadhi-review-helpers.js`: `EVIDENCE_MAX_BYTES` (20 MiB), `EVIDENCE_ALLOWED_MIME/EXTENSIONS` (jpg/png) → driven by `limits` from state, PDF only.
- `public/shared/js/eaushadhi-review-api.js`: replace `fetchDocumentUploadContract` / `registerApprovedProductCopy` with reserve/register/state/verify/designate wrappers; add error mapping.
- `public/shared/js/eaushadhi-review-control.js`: approved-copy upload flow (~line 11800), report constants and the hard-coded P0262 file names (`QC_PREP_CANONICAL_REPORT_FILENAME`, lines ~3830, 4770, 4897, 5426, 11652) → reservation-provided names; designation and N/A UI.
- `electron/eaushadhi-worker/qc-report-upload.js`, `qc-preparation-workspace.js`, `ipc.js`, `qc-report-read.js`: replace the P0262-specific file-name regexes by the reservation contract; same verifier.
- Tests: extend the existing contract smoke scripts; add a mocked-RPC contract suite that replays the server's documented responses and errors.

## 4. Implementation approach (preserving R9–R20)
1. **Do nothing irreversible before the audit.** Until then only a throw-away contract harness (mocked server responses taken from suite 24) is allowed, in the scratchpad.
2. After the audit: new branch `claude/eaushadhi-canonical-documents-client` cut from the **tip of `claude/eaushadhi-live-finetune`** (so R9–R20 are included, not rewritten), in a new worktree. Small commits, one per area (api layer → helpers/limits → approved copy → reports → designation/N/A → Electron), each independently revertable. No rebase of R9–R20.
3. **Dual-mode client (capability probe).** The api layer calls `rpc_eaushadhi_document_state_v1` once per session: present ⇒ new flows; missing (`PGRST202`/42883) ⇒ the current flows unchanged. The web client can therefore be deployed **before** the server migration with zero behaviour change, and switches by itself the moment the migration lands (§ deployment plan). The legacy branch is deleted in a later cleanup commit once Stage 2 is stable.
4. Verification ladder: unit/contract tests on mocked responses → the PG16/17 suites for server truth → read-only preview checks against the signed-in production data → one owner-supervised real upload per kind after deployment approval. **The signed-in preview reads production; it is never used for mutation testing.** A faithful mutation environment is not available locally (no PostgREST/storage); the paid branch stays parked, so first real mutation evidence comes from the supervised production step.

## 5. Open items for the owner before Stage 2 starts
Electron distribution: confirm who runs the Electron worker and how updates reach them (determines the compatibility gap in the deployment plan). Confirm that approved-copy images (jpg/png) are not needed for any product.

---

> **Superseded status.** The "Not done" list below is historical. Items 1, 2 and 5 are done in client head `17a25a92` (QC Register for every product, study list and designation, generalised Product Details text); item 3 is done on the web (report upload in the QC Register) while Electron stays unpublished; item 4 stays until Stage 3. The current status is only in `CANONICAL_DOCUMENTS_CONSOLIDATED_RECEIPT_20261225.md`.

## 6. Implementation status (revision 2) — client branch `claude/eaushadhi-canonical-documents-client`, head `f9808b2db426ec87ae9b3074127b65ec6b365e58`

Cut from the R9–R20 tip `de55b8b8` with no rebase; two commits on top (`4b3019eb` web client, `f9808b2d` Electron worker). Nothing is published.

**Done**
- `public/shared/js/eaushadhi-documents.js` (new, pure logic, no Supabase import): the one document lifecycle (state → reserve → upload to the reserved path → register → byte check), the freeze notice, PDF and size validation from the server's `limits`, plain-language messages for every refusal, and the capability probe. Verifier refusals delivered as HTTP errors are read from the response body.
- Approved Product Copy card (Documents tab): canonical screen with states Not uploaded / Upload not finished / Uploaded, not yet checked / Uploaded and checked / File check failed; a **Check file** action for the "uploaded, not yet checked" state (this is the owner-supervised step 6 for Product 262); no expected-filename step and no filename match; PDF only; uploads disabled with a plain notice while the cutover freeze is active (checking a file stays available).
- The legacy approved-copy contract is requested only when the probe says the server is not migrated; on a migrated server the workspace loader no longer calls the frozen legacy RPC.
- The web client no longer builds any report file name or path: the name is assigned by the server at reservation; the QC preparation card says "assigned by the system at upload"; the dead "Copy name" button and the fabricated next-name are gone. The preparation payload's `report_filename` accepts the server's canonical name.
- Electron worker (`qc-report-upload.js`, `qc-preparation-workspace.js`): accepts the canonical `EAUSHADHI_P<id>_…_STABILITY_REPORT_S<ss>_V<vv>.pdf` name and `stability-report/<product>/<prep>/<file>` path; the pre-migration form is still accepted, marked temporary. Not published.
- Tests: `scripts/eaushadhi-client-documents.test.mjs` (18 tests, mocked transport, plus a pin of the fields the client reads against the Stage 1 migration when checked out beside it); all five existing node:test client suites pass (101 tests total); the QC preparation, QC report upload and RPC contract smokes pass. The failures that remain in other smoke scripts (`ux6`, `ux61`, `ux62`, packaging, anything needing Playwright) are identical on the untouched R9–R20 tip and are environmental or pre-existing.
- Read-only check in the signed-in preview (production data): the probe returns `legacy` and the old Documents screen is unchanged, as required for an unmigrated server. No mutation was performed.

**Not done in this pass (stated precisely, not hidden)**
1. Classical "Not applicable" protocol UI (hide study and report fields, minimal payload, "Report: not required" panel). The server already accepts, verifies, reopens and counts it (suite 25). Until the UI ships, a Classical product cannot be set to N/A from the screen.
2. Study list and "Make this the portal-entry study" action (designation). The wrapper `designateEntryStudy` and its contract tests exist; the screen does not call it yet. Product 262 has exactly one study, so it is not needed for the 262 acceptance operation.
3. ~~Stability-report upload from the PWA stays read-only.~~ **Superseded (revision 5): the Documents tab collects the report through the canonical lifecycle; the Electron report-upload route is removed.**
4. ~~The programme support-document UI stays until Stage 3.~~ **Superseded (revision 5): the support document is obsolete and retired in Stage 1 and Stage 2; the stability report is collected once, in the Documents tab (consolidated receipt, section 0).**
5. Product Details automation text (`PRODUCT_DETAILS_APPROVED_COPY_V01`, `product-details-field-map.js`) still names the pre-migration approved-copy file. It is a display string and a worker field-map constant used only by owner-supervised portal runs, which are server-gated; it must be generalised in the same Electron release that is eventually published.

## 7. Client compatibility matrix (what happens in each pairing)

| Client | Server not migrated | Server migrated, freeze active | Server migrated, freeze lifted |
|---|---|---|---|
| **Existing PWA** (R9–R20 tip, cached) | Unchanged. | Reads work. Preparation save, verify, reopen, designation, report reservation, approved-copy reservation and live-run arming are refused by the database with `CANONICAL_FREEZE_ACTIVE`. The old approved-copy upload is refused with `APPROVED_COPY_CONTRACT_FROZEN` / `APPROVED_COPY_REGISTRATION_FROZEN` (55000). Report names/paths it assumes no longer match: it fails closed. | Same refusals for the legacy approved-copy upload; the old report flow fails closed on naming. Everything else works. The service worker replaces the cached shell at next load; staff are told to reload. |
| **New PWA** (this branch) | Probe says `legacy`: the old screens are drawn, and the server enforces the old rules, so behaviour is unchanged. | Probe says `canonical`: uploads show the pause notice, **Check file** works. | Full canonical flow. |
| **Existing Electron worker** (installed, not updated) | Unchanged. | Cannot arm or run: arming is gated by the database freeze (17c) and every write path is gated or frozen. Its P0262 name/path assertions would also reject the new reservations (`CONTRACT_INCOMPLETE`). | Same: it fails closed on naming; it can not write a document. Nothing it can do changes business truth. |
| **New Electron worker** (this branch, unpublished) | Works (legacy form still accepted). | Gated by the freeze like any client. | Full. |

The capability probe is not a safety mechanism. Every row of the "existing client" column is safe because the server refuses, not because the client behaves.

## 8. Temporary mechanisms (purpose, removal condition, retirement)

| Mechanism | Purpose | Removal condition | Retirement |
|---|---|---|---|
| Server cutover freeze (`eaushadhi_canonical_freeze`, assert calls, `canonical_freeze` in state) | Stop any mutation that would break the pre-data rollback, and stop outdated clients from writing during the switch | Owner-supervised 262 acceptance done, byte check recorded, and `eaushadhi_canonical_freeze_lift_v1` applied (one way) | Stage 3 migration drops the table and the assert calls |
| Legacy approved-copy RPC stubs (raise 55000) | Make stale clients fail with a clear message | All PWA caches replaced and Electron updated | Stage 3 drops them |
| Client capability probe and the `legacy` screen branch | Let one deployed web client run before and after the server migration | Server migrated in production | Post-cutover cleanup commit removes the legacy branch, `fetchDocumentUploadContract`, `registerApprovedProductCopy` and the legacy filename constants |
| Electron legacy-name acceptance | Run against an unmigrated server | Same | Same commit |

None of them stores or derives business truth: the database (reservations, ledger, designation head) is the only source.
| Product 262 Electron pilot workspace | The 262 acceptance flow that already exists | Electron release makes the shared QC Register the only surface | Removed in the Electron release that follows the cutover |
| Byte-check exception for Product 262's backfilled copy (approver only) and the two run-row freeze triggers | Stop any early boundary crossing and any portal run starting mid-cutover | Freeze lifted | Leave with the freeze objects in Stage 3 |
