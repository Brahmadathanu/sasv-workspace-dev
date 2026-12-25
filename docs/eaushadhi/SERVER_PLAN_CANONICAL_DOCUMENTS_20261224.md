# E-Aushadhi — Canonical Document Model: Final Consolidated Specification

Status: **FINAL SPECIFICATION (revision 7 = revision 6 plus the owner-approved scope adjustment of 2026-12-25, section 7.1; supersedes revisions 1–6). Nothing in it has been applied.** No production change, migration, Edge deployment, storage operation or portal write is authorised. Production access was SELECT-only (project `qhmoqtxpeasamtlxaoak`). Evidence: `evidence/CANONICAL_DOCUMENTS_PRODUCTION_AUDIT_20261224.md` (E1–E15) and `evidence/PORTAL_DOCUMENT_REQUIREMENTS_G0_20261224.md`. The Composition tab remains on hold.

> **Revision 8 implementation clarification (2026-12-25, QC report collection closure).** (1) The shelf-life support document is retired **inside the Stage 1 migration** (not deferred): production holds none, and the migration refuses to run if any support link or object exists. (2) The stability report is **one** requirement (the portal's QC Test Report): it is collected **once, in the Documents tab**, through the same lifecycle as the approved copy; the QC Register collects structured data only and references the report. (3) Section 195's `att_required` is implemented as **1 for every product** (the approved copy); the stability report enters through QC readiness (the verified study bound to its checked report), so there is one readiness and no second attachment counter. (4) The Electron report-upload route is removed; only the read side remains. Authority: `CANONICAL_DOCUMENTS_CONSOLIDATED_RECEIPT_20261225.md` (server branch, PR #683), section 0.

Objective: a clean, secure, permanent canonical document model — not a prolonged server programme. Scope is limited to what the model needs; everything else stays frozen.

---

> **Implementation status (2026-12-25):** Stage 1 (server) and Stage 2 (client, including Classical N/A, study designation and the QC Register for every product) are implemented on `claude/eaushadhi-canonical-documents-server` and `claude/eaushadhi-canonical-documents-client`, unmerged and unapplied. The single authoritative current status, heads, evidence and owner actions are in `CANONICAL_DOCUMENTS_CONSOLIDATED_RECEIPT_20261225.md` on the server branch. One refinement to this specification arose in implementation: while the cutover freeze is active the byte-check recorder accepts only an approved product copy and only from an approver.

## 1. The model in one page

**Two canonical document types**

| Type | Portal field it feeds | One per |
|---|---|---|
| `APPROVED_PRODUCT_COPY` | Product Details → Approved Product Copy | Product (current version) |
| `STABILITY_REPORT` | QC Register → Test Report | Portal-entry study of a Proprietary product |

**Applicability (owner's confirmed internal decision, 2026-12-24).** Approved product copy: every product. Stability report: **Proprietary products only**. A Classical product's QC Register entry is the portal's `N/A` protocol, which carries no report. This is an internal governance decision; it is **not** claimed as independently established statutory evidence. The statutory or regulatory citation is outstanding and is tracked as record R-REG (section 12); the decision does not wait on it, and the citation does not change the decision.

**One mechanism for every governed file.** A document is: reservation → upload → byte verification by the one Edge verifier → registration of the asset → (for a report) binding to a preparation row version. Registration never trusts a client-supplied digest. A registered, byte-verified document is immutable evidence.

**One designated portal-entry preparation per product**, enforced by the server (section 5).

**One constant per limit**, defined once on the server and pinned in the client by a test: maximum file size 2 MiB (2 097 152 bytes, the portal's client-side limit for both uploads) and PDF only (the portal's Approved Product Copy control is `.pdf`; the Test Report control has no filter; the module governs both as PDF).

**Removed:** the shelf-life support document chain, the digest-on-trust approved-copy registration, the three unused regulatory stability-study tables, and every 20 MiB / JPEG / PNG allowance. Closure requires all of it (section 11).

---

## 2. Evidence base

### 2.1 Production facts (read-only, 2026-12-24/25)

| Object | Finding |
|---|---|
| `document_asset` | 2 rows, both Product 262: id 1 `APPROVED_PRODUCT_COPY` (SOURCE, 904 982 B, sha `2e85e006…`, registered by digest on trust); id 2 `QC_TEST_REPORT` (VERIFIED, 1 723 549 B, sha `0795de1d…`). |
| `product_document` | 1 row (262, approved copy). **No `SUPPORTING_DOCUMENT` row for any product.** |
| Support chain | No storage object, no audit event, no use, ever. |
| `eaushadhi_qc_preparation` | 1 row: `manual-qc:262:primary`, VERIFIED, row_version 7. `source_key` is free text chosen by the client; the server enforces only `unique (product_id, source_key)`, so **today nothing limits a product to one preparation**. The verified `draft_payload` embeds `report_filename` and `report_sha256` and is covered by `verified_payload_hash`. |
| Reservation / events / bindings | 1 reservation (REGISTERED, `VERIFIED_BYTES`, asset 2); events RESERVED, REGISTERED, BYTES_VERIFIED; bindings ids 1 and 3. |
| Storage `eaushadhi-evidence` | Private; 20 MiB; PDF/JPEG/PNG; exactly 2 objects (approved copy; QC report, id `5ebc41c6…`, version `306b7fc8…`). |
| `stability_study`, `stability_study_batch`, `stability_study_document`, `eaushadhi_qc_run` | **0 rows each.** |
| Readiness baseline | 931 products (799 Classical, 132 Proprietary); 930 `MISSING_DATA`, 1 `EXECUTION_BLOCKED` (262, `RECONCILE_PORTAL_OUTCOME`); blockers: `APPROVED_PRODUCT_COPY_MISSING` 930, `SHELF_LIFE_SUPPORT_DOCUMENT_MISSING` 132. `att_required/att_complete`: (1,0)×799, (2,0)×131, (2,1)×1. |
| Responsibility enforcement | OFF (`eaushadhi_responsibility_enforced_v1() = false`). Unchanged by this work. |

### 2.2 Portal facts (client-side behaviour only; server-side limits are not observable without submitting)

Approved Product Copy: PDF only, 2 MB limit, mandatory, no filename rule applied. Test Report: no type filter, 2 MB limit, mandatory on add (replace-optional on edit), disabled when protocol is `N/A`, one attachment per QC row, batch numbers in one comma-separated field, one QC row per product suggested by the product picker. Classical products lose the 3- and 6-month accelerated protocols and get a mandatory shelf-life radio on Product Details; Proprietary products have no shelf-life field there. The portal has no shelf-life support document. Details: the portal evidence log.

### 2.3 Portal date handling (finding, no normalisation)

The portal's Q.C Register edit loader (`addQCRegister.js`, two code paths) **adds one day** to the study start, study end and report date when it fills the Edit form (`setDate(getDate()+1)` before `toISOString`). On the existing row the form showed 2021-10-03 / 2025-01-06 / 2025-01-06 against table values 02-10-2021 / 05-01-2025 / 05-01-2025, consistent with that code. The table values themselves moved by one day between two views on 2026-12-24 (01-10-2021 → 02-10-2021; 04-01-2025 → 05-01-2025); the cause is unconfirmed (an edit-and-save by the owner is the likely explanation, but it is not established).

Rules that follow (these are the whole rule; no tolerance window is introduced):

1. **Our verified source dates are authoritative.** The module never derives a source date from what the portal displays.
2. **A portal discrepancy is recorded, not absorbed.** Any difference between an entered date and what the portal displays is stored in the portal-verification report as an explicit `PORTAL_DATE_DISCREPANCY` observation (field, source value, observed value, surface observed) and keeps the row unresolved until the owner decides.
3. **The read surface for verification is the QC Register table, never the Edit form.** The Edit form's +1 is a loader artefact; the runbook must never open Edit and re-save a row merely to inspect it.
4. **No deterministic normalisation rule is introduced** until the behaviour has been characterised: at least the first two real entries are observed on the table surface, discrepancies recorded, and the owner approves a named rule (separate, later, out of scope here).

---

## 3. Target data model

### 3.1 Records (single source of truth)

| Document | Records | Verification state |
|---|---|---|
| Approved product copy | Reservation (kind `APPROVED_PRODUCT_COPY`, per product) → `document_asset` (type `APPROVED_PRODUCT_COPY`) → `product_document` (purpose `APPROVED_PRODUCT_COPY`, one current) | The reservation's integrity status and byte event. |
| Stability report | Reservation (kind `STABILITY_REPORT`, per preparation) → `document_asset` (type `STABILITY_REPORT`) → byte event → `eaushadhi_qc_evidence_binding` to a preparation row version | Same. |

The **existing reservation table, event table, recorder and Edge verifier are generalised, not duplicated.** Table and function names are not renamed for cosmetic reasons.

### 3.2 Reservation generalisation (approved copy as the second kind)

- Add `document_kind text not null default 'STABILITY_REPORT'` (metadata-only default: existing rows take it without being rewritten), CHECK in `{APPROVED_PRODUCT_COPY, STABILITY_REPORT}`.
- `preparation_id` and `preparation_row_version` become nullable, and a CHECK ties them to the kind: a stability report requires both; an approved copy requires both NULL. `product_id` (already present) carries the approved copy's scope.
- Version uniqueness stays `(preparation_id, version_no)` for reports; add a partial unique `(product_id, version_no) where document_kind = 'APPROVED_PRODUCT_COPY'`.
- File-name and path rules are kind-conditional (3.3). Integrity, status and registered-consistency CHECKs are unchanged.
- The Edge function `eaushadhi-qc-report-verify` becomes kind-aware: role by kind (`QC_EDITOR` for reports, `DOCUMENT_EDITOR` for approved copies), PDF `%PDF-` check for both, size ≤ the single server constant. Its name stays (a rename is a separate cosmetic decision; the name is documented as historical).
- **Registration becomes verification-gated.** The approved-copy registration RPC is rewritten so that it (a) accepts only a reservation, never a free path; (b) recomputes nothing client-side-trusted: the asset is created `INSERT`-only and is only marked verified by the recorder after the Edge byte check; (c) has no `ON CONFLICT … DO UPDATE` on `(bucket, path)` and no `coalesce(excluded…)` overwrite of name, size or digest.
- **Evidence metadata is immutable once registered.** A trigger on `document_asset` rejects any UPDATE of `document_type`, `storage_bucket`, `storage_path`, `original_file_name`, `mime_type`, `file_size_bytes`, `content_sha256` and `is_active` after the asset is registered, except through the recorder's single permitted verification transition and the one audited re-label of section 4. Deactivation or replacement of an approved copy is a new reservation and a new current `product_document`, never an edit.

### 3.3 Naming, versions, identity

One generator, `regulatory.eaushadhi_document_name_v1(kind, product_id, study_no, version_no)`, used by both kinds:

- Approved copy: `EAUSHADHI_P<pid4>_<SLUG>_APPROVED_PRODUCT_COPY_V<nn>.pdf`, path `approved-product-copy/<pid>/<file>`.
- Stability report: `EAUSHADHI_P<pid4>_<SLUG>_STABILITY_REPORT_S<ss>_V<nn>.pdf`, path `stability-report/<pid>/<preparation_id>/<file>`.

**Study identifier** (approved: immutable, unique within the product, independent of display order, deletion or supersession) is allocated, never derived: table `eaushadhi_qc_study_identity(preparation_id pk, product_id, study_no > 0, allocated_at, allocated_by, unique(product_id, study_no))`, immutable by a trigger that rejects UPDATE and DELETE; per-product monotonic counter `eaushadhi_product_study_counter`, advanced under the reservation's advisory lock so a number is never reused. Allocated on the preparation's first reservation, read thereafter. Product 262's preparation receives `study_no = 1` by inserting one identity row; the verified preparation row is not modified.

### 3.4 Retained historical names

`naming_epoch smallint not null` on the reservation (`DEFAULT 1` for existing rows, then default 2) with the CHECK `(epoch 1 and legacy pattern) or (epoch 2 and kind-conditional new pattern)`; a trigger refuses epoch 1 on any new insert. This is one model with a dated history. It contains no product identifier.

---

## 4. Historical-evidence preservation (general rule; Product 262 is the first case)

**Rule.** The content of registered, byte-verified evidence is immutable: object, path, name, size, checksum, object version, reservation, events and bindings are never rewritten, renamed or moved by any migration or later convention change. Only the classification label may be re-labelled, by one audited migration keyed by `document_type` (never by id), when the vocabulary changes.

**Applied to Product 262** (mechanisms in 3.3/3.4; no product-specific code or identifier):

| Item | Treatment |
|---|---|
| Asset 2 | Only `document_type` `QC_TEST_REPORT` → `STABILITY_REPORT`; all other columns untouched. |
| Storage object `5ebc41c6…` (version `306b7fc8…`) | Never moved, renamed or rewritten (the hashed payload records its name). |
| Reservation, events 1–3, bindings 1 and 3 | Untouched; reservation takes epoch 1 and kind `STABILITY_REPORT` by column default. |
| Preparation (rv 7, `verified_payload_hash`) | Untouched; gains `study_no = 1` and designation seq 1 only through new rows in separate tables. |
| Approved copy asset 1 | Content untouched. It is **verified, not rewritten**: a migration inserts one reservation row (kind approved, REGISTERED, `UNVERIFIED_BYTES`, existing asset) and the standard Edge verification then records its first byte event. A mismatch surfaces as `BYTES_MISMATCH`; nothing is altered. |
| Unresolved portal reconciliation (`EXECUTION_BLOCKED`, `RECONCILE_PORTAL_OUTCOME`) | Preserved exactly; this work does not read, write or resolve it. |
| Proof | Pre/post fingerprint of every 262 record above (all columns except the re-labelled `document_type` and the additive new columns), object id/version/size/sha, and 262's QC recheck and readiness output: byte-identical. |

---

## 5. Exactly one designated portal-entry preparation per product

**Why.** The portal takes one QC row, one report and many batches per product. The server today allows any number of preparations per product (section 2.1), so the single-row fact must be enforced, not assumed.

### 5.1 Records

- `regulatory.eaushadhi_qc_entry_head(product_id pk, preparation_id not null unique, designation_seq int not null, updated_at, updated_by)`. The primary key makes "exactly one designated preparation per product" a structural fact; `unique(preparation_id)` stops one preparation heading two products.
- `regulatory.eaushadhi_qc_entry_designation_log(log_id, product_id, designation_seq, preparation_id, supersedes_preparation_id null, reason not null, designated_at, designated_by)` — append-only (UPDATE/DELETE rejected), `unique(product_id, designation_seq)`.
- Both are written only by the functions below (no direct client grant; `service_role` and SECURITY DEFINER functions only, RLS deny-by-default like the neighbouring QC tables).

### 5.2 Operations

1. **First designation** is created in the same transaction as a product's first preparation (seq 1). Product 262's existing preparation receives seq 1 by migration.
2. **Supersession** is the single RPC `rpc_eaushadhi_qc_designate_entry_preparation_v1(product, new_preparation, expected_seq, reason)`:
   - takes the per-product advisory lock (the same lock the reservation uses) and `SELECT … FOR UPDATE` on the head row; fails with `DESIGNATION_SEQ_CONFLICT` if `expected_seq` is stale (optimistic concurrency, so two simultaneous supersessions cannot both succeed; the primary key and the log's unique key are the backstop if the lock were ever bypassed);
   - requires the new preparation to belong to the product and to differ from the current head;
   - requires the caller's existing `QC_EDITOR` responsibility (through the existing responsibility helper; enforcement stays OFF);
   - refuses with `DESIGNATION_LOCKED_BY_PORTAL_ENTRY` while the current head has portal entry in progress or confirmed (section 5.3);
   - updates the head, appends the log row (`supersedes_preparation_id` = old head), and writes the existing audit event.
3. **No delete path** for a head or a log row exists. A preparation that has been designated can never be deleted (the head's foreign key is `RESTRICT`).

### 5.3 Internal approval versus confirmed portal entry

These stay two distinct facts on two distinct records, and the head records neither:

| Fact | Where it lives today | Meaning |
|---|---|---|
| Internally approved | `eaushadhi_qc_preparation.preparation_status = VERIFIED` (maker-checker, `verified_payload_hash`) | The content was checked by a second person. It does not mean the portal has it. |
| Portal entry in progress / confirmed | `eaushadhi_qc_run` (`SAVE_ARMED … ROW_VERIFIED`) and the stage mark `rpc_eaushadhi_qc_stage_mark_portal_verified` | The row exists on the portal and was read back. |

Supersession is allowed only while the current head has **no** `eaushadhi_qc_run` in a non-terminal or `ROW_VERIFIED` state and its stage is not portal-verified. After portal confirmation, replacing the row is a portal amendment, outside this work, and the server refuses it.

### 5.4 Effect on everything else

- Readiness, the Documents state, the QC stage, report reservation and run arming read **only the designated preparation**. Reserving a report against a non-designated preparation is refused (`PREPARATION_NOT_DESIGNATED`).
- Non-designated preparations are historical evidence: their registered reports, bindings and events stay intact and readable; they are never counted as the product's current report.
- Historical evidence preservation (section 4) applies to every preparation that was ever verified.

---

## 6. Protocol-conditional evidence (Classical `N/A`, Proprietary report)

Production already holds `QC_PROTOCOL` terms 11 `ACCELERATED_3_MONTH`, 12 `ACCELERATED_6_MONTH`, 13 `REAL_TIME_STABILITY`, 14 `OTHER`, 161 `NOT_APPLICABLE`. No QC function handles 161. The requirement is made explicit as one matrix, enforced in one helper `eaushadhi_qc_protocol_requirements_v1(class, protocol)` used by the preparation save, the maker-checker verify, the report reservation and the readiness projection.

| Protocol | Allowed for | Study dates, shelf life, batches, QC mode | Laboratory (QC Out) | Report and binding |
|---|---|---|---|---|
| `NOT_APPLICABLE` | **Classical only**; rejected for Proprietary (`QC_PROTOCOL_NA_NOT_ALLOWED_FOR_PROPRIETARY`) | Not required, not entered | Not required | **None.** No reservation is accepted, **no binding is created or manufactured.** |
| `ACCELERATED_3/6_MONTH`, `REAL_TIME_STABILITY`, `OTHER` (`OTHER` also needs its free-text protocol) | Proprietary (required); Classical only if the owner enters a genuine study, in which case the report is validated identically but is not required for completeness | Required (existing rules) | Required when QC mode is Out | Required for Proprietary; bound to the current verified row version |

What an `N/A` preparation **keeps**: the same maker-checker lifecycle (PREPARING → REVIEW_REQUIRED → VERIFIED), a verified payload and `verified_payload_hash` (protocol `N/A` and class), row versioning and the audit trail. What it does **not** have: a report, a reservation or a binding. The report blockers (`QC_REPORT_EVIDENCE_NOT_BOUND`, `QC_OUT_LAB_EVIDENCE_MISSING`, `QC_DATES_INVALID_OR_MISSING`, `QC_DATE_BASIS_MISSING_OR_NOT_ALLOWED`) are evaluated through the matrix and do not fire for an `N/A` preparation.

**Enforcement is layered and server-side:** the save and verify functions reject violations; the reservation function refuses a report for `N/A`; and the readiness projection independently raises `QC_PROTOCOL_CLASS_INVALID` for any verified row that violates the matrix (defence in depth, including rows that predate the rule). The portal's own hiding of accelerated protocols for Classical products is observed portal behaviour and is **not** imposed by this work.

---

## 7. Readiness and requirements (the single change of requirement)

### 7.1 Scope adjustment of 2026-12-25 (owner-approved): Classical `N/A` readiness moves into Stage 1 and is NOT a Stage 3 item

One canonical source of truth: the preparation RPC, the programme overview, the product list, the product readiness RPC and the worklist read the same determination. **A verified Classical `N/A` preparation satisfies the QC requirement without a report or evidence binding, in every consumer, from Stage 1.** The implementation (migration section 17e) reuses the existing readiness view, with no parallel view, no compatibility version and no duplicated logic:

- `eaushadhi_qc_is_na_v1(class, payload)` is the one N/A determination (Classical + the `NOT_APPLICABLE` protocol, derived from the protocol matrix of section 6); `eaushadhi_qc_na_payload_valid_v1` is the one N/A payload check; `eaushadhi_product_class_v1` reads the licensed classification once (identical to the view's own classification for all 931 production products, verified read-only).
- The readiness view calls the one readiness dispatcher (N/A or study) instead of reconstructing readiness; its fields, dates, basis, evidence-binding and readiness clauses treat a valid Classical `N/A` as complete and unbound-free. A Proprietary product, a genuine study, or a Classical product reclassified to Proprietary keeps every mandatory evidence requirement.
- The worklist's "report requirement met" test reads the same determination (a verified valid N/A, or a bound report).
- All other independent product-readiness requirements (details, composition, actions, portal stages) are unchanged. Running the portal for an `N/A` preparation stays refused (`NA_PORTAL_RUN_NOT_SUPPORTED_V1`) until a separately approved portal-execution release.
- Therefore Stage 3 contains **no** `N/A` readiness work; the item must not be implemented again.

### 7.2 The requirement change that remains in Stage 3

After the client switch, the requirement change is one coherent step:

| Class | Approved copy | Stability report |
|---|---|---|
| Proprietary | Required, byte-verified | Required, byte-verified and bound, on the designated preparation |
| Classical | Required, byte-verified | Not required (QC entry is `N/A`) |

- `att_required` stays 1 (Classical) / 2 (Proprietary); for Proprietary the second item is the stability report instead of the shelf-life support document. The class is read from the existing classification logic (no new source).
- **The 132 `SHELF_LIFE_SUPPORT_DOCUMENT_MISSING` blockers retire** only in this step, with the client already switched; none is removed or imposed earlier. For the 131 Proprietary products without documents the gap is carried by the existing `QC_REPORT_EVIDENCE_NOT_BOUND` (its trigger widens from "a prepared row has no bound report" to "a Proprietary product's designated preparation has no bound report"); for 262 the gap closes (it has both documents). Blocker codes that remain are not renamed.
- Approved-copy integrity (`ATTACHMENT_INTEGRITY_UNVERIFIED`, next action `VERIFY_DOCUMENT_INTEGRITY`) now applies to the approved copy through the common verifier.
- A snapshot test compares the 931-row blocker multiset before and after and asserts exactly these differences and no others.

---

## 8. The three unused regulatory stability-study tables

**Audit result (E12).** `stability_study`, `stability_study_batch`, `stability_study_document`: 0 rows each, no client or Electron use, no view, no RLS-reachable access (deny-by-default, `service_role` only). They are **not** dead in the schema, however. `stability_study` is the source of the older QC execution chain:

- `eaushadhi_qc_run.target_stability_study_id` is a foreign key to `stability_study(id)` (`RESTRICT`), and `eaushadhi_qc_run` is empty;
- `eaushadhi_qc_snapshot_v1` builds its records from the three tables;
- `rpc_eaushadhi_qc_run_arm`, `rpc_eaushadhi_qc_execution_preflight`, `rpc_eaushadhi_qc_run_verify_row` and `rpc_eaushadhi_qc_stage_mark_portal_verified` take or return a `stability_study_id`;
- trigger functions `trg_validate_stability_study_qc_contract` and `trg_validate_stability_study_term`, plus audit and reject-DML triggers, hang off the tables.

None of those RPCs is called by the client or Electron worker in the repository (the only reference is a read probe smoke); `eaushadhi_qc_run` has never held a row. The live QC model is the native preparation (`eaushadhi_qc_preparation`), which the QC stage, readiness and the report evidence already use.

**Decision: retire them. No alternative future canonical QC model is retained.** The native preparation is the one model; keeping an empty parallel "regulatory study" model has no justified purpose (the proprietary/classical rules and the portal's one-row-per-product form fit the preparation and its designation). Retirement requires re-keying the execution chain, which is the only coupling:

1. `eaushadhi_qc_run`: replace `target_stability_study_id` with `target_preparation_id uuid` (FK to `eaushadhi_qc_preparation`, `RESTRICT`); the table is empty so this is a clean structural change.
2. `eaushadhi_qc_snapshot_v1` is rebuilt over the **designated preparation** (it already has the equivalent projection `eaushadhi_qc_prep_projection_v1`; the snapshot becomes a thin wrapper of it or is removed if the four RPCs call the projection directly).
3. The four RPCs take `p_target_preparation_id` instead of a study id and verify that it is the product's designated preparation (section 5).
4. Drop `stability_study_document`, `stability_study_batch`, `stability_study` (with their triggers, policies and the two trigger functions) once steps 1–3 pass the rehearsal.
5. Document type value `TEST_REPORT` links disappear with the tables; no asset reference is lost (the three tables hold no rows).

This is the single place where retiring dead schema touches live functions, so it is gated by the rehearsal and the regression files covering the run chain; it is part of closure (section 11).

---

## 9. Migration sequence

One migration file per stage, each applied through the repository's psql runner pattern (not `apply_migration`), each versioned later than the production head **read immediately before apply** (see section 10), each with pre-flight assertions that abort if production no longer matches the audit. The stages are a **temporary compatibility arrangement**; the workstream is complete only when stage 3 is done (section 11).

**Stage 1 — server, additive plus new enforcement (client unchanged, no requirement or blocker changed).**
1. Pre-flight: asset count 2, support rows 0, support objects 0, study tables 0 rows, `eaushadhi_qc_run` 0 rows, 262 fingerprints.
2. Document type vocabulary: replace `document_asset_type_check` with `{CONSOLIDATED_LICENSE_SCAN, APPROVED_PRODUCT_COPY, STABILITY_REPORT, PORTAL_UPLOAD_ARTIFACT, OTHER}` after the single keyed re-label.
3. Reservation generalisation (3.2), naming epoch (3.4), study identity and counter (3.3), name generator, kind-aware Edge verifier and recorder, verification-gated approved-copy registration, `document_asset` immutability trigger, the single size and type constants (functions `eaushadhi_document_max_bytes_v1()` and the allowed type), `binding` CHECK referencing the constant, storage path lock and write policy derived from the reservation table.
4. Designation tables and the supersession RPC (section 5), with 262's seq 1 and `study_no = 1`.
5. Protocol-conditional helper and `N/A` handling (section 6).
6. Insert the approved-copy reservation row for existing asset 1 (4) so it can be byte-verified.
7. Readiness projection: new `stability_report` and approved-copy verification fields **added**, every existing key and blocker unchanged; **plus (section 7.1) the Classical `N/A` reading of the QC requirement in the readiness view and the worklist.**
8. Bucket limits: change `eaushadhi-evidence` `file_size_limit` to 2 097 152 and `allowed_mime_types` to `application/pdf` (a storage configuration change, separately approved when applied).

**Stage 2 — client switch (separate release).** Documents card, QC screen (including `N/A` and designation), approved-copy upload flow (reserve → upload → verify), size/type messages, the single constants pinned by a test; support-document UI, API calls and tests removed; PWA cache version and client pins refreshed; Electron display strings updated. Verified read-only against production before stage 3.

**Stage 3 — retirement and requirement switch (mandatory).** Apply the section 7 requirement change; retire the 132 blockers; drop the support-document RPCs, state and record functions (including the `authenticated` grant), the `SUPPORTING_DOCUMENT` purpose (tighten `product_document_purpose_check` to `{APPROVED_PRODUCT_COPY, LICENSE_SOURCE}`), the readiness projection keys `shelf_life_support_document*` / `supporting_document_detail`; delete Edge `eaushadhi-support-doc-verify` and its `config.toml` entry; retire the digest-on-trust registration RPC and its grants; re-key the run chain and drop the study tables (section 8); remove retired SQL acceptance files and tests; run the closing audit script.

---

## 10. Migration ledger reconciliation (2026-12-25)

| Item | Finding |
|---|---|
| Production head | **`20261224150000` `periodic_pipeline_gate_alias_fix_641`** (the earlier-reported head was `20261224100000` `ind_final_planning_correction_641`; both are 641 workstream migrations owned by other sessions). |
| E-Aushadhi's last production migration | `20261223210000` `eaushadhi_native_manual_preparation` — present on both production and `main`. |
| `main` | HEAD `9e241a0e`; its newest migration is `20261223210000`. No migration after it. |
| Production-only versions | 145 across all modules, including the five 641 migrations from `20261222190036` to `20261224150000` (applied to production from the 641 branches, not yet on `main`). |
| `main`-only versions | 51 across all modules. |
| E-Aushadhi divergence | 59 E-Aushadhi-named versions in production against 32 on `main`: the pre-existing timestamp/name divergence (the same migrations recorded under different timestamps, plus some recorded on one side only). No E-Aushadhi migration is missing from production that `main` expects, and the native-preparation migration matches. This is the standing maintenance item and is **not touched** by this work. |

**Rules for this workstream:** (1) re-read the production ledger head immediately before preparing and again immediately before each apply; a new migration must be versioned later than whatever the head is at that moment (today later than `20261224150000`); (2) the repository file name must equal the version recorded by the runner so the file and the ledger agree from the start; (3) pre-flight assertions guard the objects the stage touches, not the ledger order, so another module's later migration cannot invalidate a stage; (4) no migration of another session is staged in the E-Aushadhi worktrees; (5) the 641 migrations reaching `main` later does not require any change here.

---

## 11. Closure criteria (all mandatory; the workstream cannot be reported complete otherwise)

A closing audit script (read-only, repeatable) must show **all** of the following, with its output committed as evidence:

1. No `SUPPORTING_DOCUMENT` purpose, no support-document RPC, state or record function, no `eaushadhi-support-doc-verify` Edge function or `config.toml` entry, no `shelf_life_support_document*` / `supporting_document_detail` projection key, no `SHELF_LIFE_*` blocker code in the server, client or tests.
2. **Approved-copy verification:** every registered approved copy has a reservation with a byte event; the digest-on-trust registration RPC and its grants are gone; no `ON CONFLICT … DO UPDATE` writes registered evidence metadata anywhere; the `document_asset` immutability trigger is present and tested.
3. A single verifier path: one Edge function, one recorder, one reservation table serving both kinds; no second verifier family.
4. One size constant (2 097 152) and one type rule, equal across client, registration/reservation RPCs, the recorder, the binding CHECK, the Edge function and the bucket configuration, asserted by one test.
5. `stability_study`, `stability_study_batch`, `stability_study_document` do not exist; `eaushadhi_qc_run` references a preparation; no function references a study id.
6. Exactly one head row per product with a preparation; the concurrency test (two simultaneous supersessions) passes with one winner.
7. Product 262 fingerprint identical to its pre-change fingerprint (section 4); its `EXECUTION_BLOCKED` / `RECONCILE_PORTAL_OUTCOME` state unchanged.
8. The 931-row readiness snapshot differs from the baseline only as section 7 states.
9. Catalog and grants fingerprints regenerated and reviewed; the PG16/PG17 regression workflow green; client smokes green on the two-document model.

---

## 12. Decisions of record and outstanding records

| Ref | Record |
|---|---|
| A1 | **Superseded** by the owner's confirmed internal applicability decision (2026-12-24): stability report for Proprietary only; the separate shelf-life support document is retired. Draft `CHANGELOG_DECISIONS.md` entry in the evidence log. |
| A2 | Clarified: every product has a QC Register entry; for Classical products that entry is the portal `N/A` protocol. |
| A3 | Unchanged: the 262 reconciliation stays read-only and out of scope. |
| D-2 | Study ordinal `S<ss>` in the report name: approved; immutable, allocated identity (3.3). |
| D-4 | 2 MiB, PDF only, one constant (section 1). |
| D-7 | One attachment per portal QC row; several batches in one comma-separated field; one designated preparation per product (section 5). |
| D-8 | Filename portability: owner does not expect a problem; the canonical name is also the upload name; no test. |
| D-9 / D-10 | Classical entry is `N/A`; `N/A` rejected for Proprietary (section 6). |
| D-11 | One attachment only; a Classical study report, if entered, is validated identically and is not required. |
| Approved-copy verification and retirement | In scope and mandatory (sections 3.2, 8, 9, 11). |
| **R-REG (outstanding)** | The statutory or regulatory citation for the applicability decision is not yet supplied. Recorded explicitly in the evidence log; it neither gates nor alters the decision. |
| R-DATE (outstanding) | Characterisation of portal date handling and any later normalisation rule need two real entries and an owner decision (section 2.3). |

**Risks accepted:** a legacy-epoch file name differs from the new pattern (the preservation rule forbids renaming verified evidence); the run-chain re-key touches functions that have never run in production (mitigated by the rehearsal and the closure test); the bucket configuration change is a storage write approved separately at apply time.

## 13. Out of scope

Composition tab; responsibility enforcement and role assignments; the historical ledger divergence; Product 262 reconciliation; any portal operation or automation; any production backfill beyond the specific rows named above; renaming tables, RPCs or the Edge function for cosmetic consistency.

## 14. Deployment and rollback

Review sign-off → disposable PG16/PG17 rehearsal against a restored catalog copy → read-only pre-flight → each stage applied only on its own approval, with a pre-image of every replaced function, view, constraint and the bucket configuration (the `generate-native-preparation-rollback.py` pattern). Data change is bounded: one keyed `document_type` value, additive rows (study identity 262, head and log 262, one reservation for asset 1), and its reversal is one statement per item; dropped RPCs and tables are re-creatable from the pre-image because they hold no data. Rollback after stage 2 requires the previous client build re-served, so stage 3 starts only after stage 2 is accepted. The Edge verifier is redeployed from the recorded prior version if reverted.
