# Canonical documents: read-only production audit (evidence)

Date: 2026-12-24. Target: Supabase project `qhmoqtxpeasamtlxaoak`. Method: SELECT / catalog queries only through the SQL connector. No DDL, DML, storage write, Edge deployment or portal action. Migration ledger head at audit time: `20261224100000`. Companion to `SERVER_PLAN_CANONICAL_DOCUMENTS_20261224.md`.

Query results are quoted as returned; row counts are exact (not planner estimates). Where a count could be mistaken for a statistic, the exact `count(*)` form was used.

## E1. Document asset table: shape, constraints, referrers

- Columns: id, document_type, storage_bucket, storage_path, original_file_name, mime_type, file_size_bytes, content_sha256, generation_status (`SOURCE|PENDING|GENERATED|VERIFIED|FAILED`), is_active, metadata_json, source_document_id, page range, audit columns.
- `document_asset_type_check`: `CONSOLIDATED_LICENSE_SCAN, APPROVED_PRODUCT_COPY, QC_TEST_REPORT, PORTAL_UPLOAD_ARTIFACT, OTHER` (no `STABILITY_REPORT`).
- Unique: `(storage_bucket, storage_path)`; unique partial index on `content_sha256` for `SOURCE|GENERATED|VERIFIED`.
- Referenced (`ON DELETE RESTRICT`) by: `eaushadhi_qc_evidence_binding`, `eaushadhi_qc_lab_basis`, `eaushadhi_qc_report_reservation`, `product_document`, `stability_study_document`, and itself (`source_document_id`).
- Triggers: `document_asset_audit` (row audit into `regulatory.audit_event`), `external_reviewer_reject_dml`.

## E2. Row inventory

| Table | Rows |
|---|---|
| `document_asset` | 2: id 1 `APPROVED_PRODUCT_COPY`/SOURCE (904 982 B, sha prefix `2e85e006cc9e`); id 2 `QC_TEST_REPORT`/VERIFIED (1 723 549 B, sha prefix `0795de1d0e18`) |
| `product_document` | 1: product 262, asset 1, `APPROVED_PRODUCT_COPY`, current. **No `SUPPORTING_DOCUMENT` row** |
| `stability_study`, `stability_study_batch`, `stability_study_document` | 0, 0, 0 |
| `eaushadhi_qc_preparation` | 1: `manual-qc:262:primary`, VERIFIED, row_version 7 |
| `eaushadhi_qc_report_reservation` | 1: v1, REGISTERED, `VERIFIED_BYTES`, asset 2 |
| `eaushadhi_qc_report_event` | 3: RESERVED, REGISTERED, BYTES_VERIFIED |
| `eaushadhi_qc_evidence_binding` | 2 (ids 1, 3; prep row versions 5, 7); both asset 2, reservation `7e9bdf61…`, byte event 3 |
| `eaushadhi_qc_preparation_event` | DRAFT_CREATED 1, DRAFT_SAVED 3, SOURCE_REOPENED 1, SOURCE_VERIFIED 2 |
| Audit (`regulatory.audit_event`) | `document_asset` INSERT 2, UPDATE 1; `product_document` INSERT 1; **zero `eaushadhi_supporting_document` events** |

## E3. Storage

Bucket `eaushadhi-evidence`: private, limit 20 971 520 B, MIME `application/pdf, image/jpeg, image/png`. Objects: exactly two, `approved-product-copy/262/EAUSHADHI_P0262_KARPOORADI_THAILAM_APPROVED_PRODUCT_COPY_V01.pdf` (904 982 B) and `qc-test-report/262/d5b425c3-486f-465d-96eb-b1f9d3565e63/EAUSHADHI_P0262_KARPOORADI_THAILAM_QC_TEST_REPORT_V01.pdf` (1 723 549 B, object id `5ebc41c6-0a26-412a-be43-2f937d361f5b`, version `306b7fc8-e5b4-4e88-9b36-45c7f5d38c24`). **Zero objects under `supporting-document/`.** Storage policies: `eaushadhi_evidence_select|insert|update|delete`; `public.eaushadhi_qc_report_path_locked` locks registered report paths; `regulatory.eaushadhi_storage_write_allowed_v1` selects `QC_EDITOR` for `qc-test-report/%`, otherwise `DOCUMENT_EDITOR`.

## E4. Constraints that shape the design

- Reservation: unique `(preparation_id, version_no)`, `(expected_bucket, expected_storage_path)`, `document_asset_id`; `expected_file_name ~ '^EAUSHADHI_P[0-9]+_[A-Z0-9_]+_QC_TEST_REPORT_V[0-9]+[.]pdf$'`; integrity status `UNVERIFIED_BYTES|VERIFIED_BYTES|BYTES_MISMATCH`; consistency checks tying REGISTERED to asset, object and actor.
- Binding: unique `(preparation_id, preparation_row_version)`; `verified_size_bytes > 0 and <= 2097152`.
- Preparation: unique `(product_id, source_key)` (multiple studies per product are structurally supported).
- `product_document_purpose_check`: `APPROVED_PRODUCT_COPY, LICENSE_SOURCE, SUPPORTING_DOCUMENT`; unique current per `(product_id, document_purpose)`.
- `stability_study_document`: purposes `TEST_REPORT, SUPPORTING_DOCUMENT, PORTAL_UPLOAD_ARTIFACT`; unique current per `(study_id, purpose)`.

## E5. Functions referencing documents (production definitions)

References to support documents: `public.rpc_eaushadhi_register_supporting_document_v1` (**EXECUTE granted to `authenticated` and `service_role`**), `rpc_eaushadhi_support_doc_byte_check_target_v1`, `rpc_eaushadhi_support_doc_record_byte_check_v1` (service_role), `regulatory.eaushadhi_support_doc_state_v1`, `regulatory.eaushadhi_support_doc_record_byte_check_v1`, `regulatory.eaushadhi_readiness_json_v1`, `public.rpc_eaushadhi_product_readiness_v1` (`supporting_document_detail`).
Literal `QC_TEST_REPORT`: `eaushadhi_qc_report_reserve_v1`, `eaushadhi_qc_report_register_v1`, `eaushadhi_qc_evidence_recheck_v1`. Literal `qc-test-report/`: `eaushadhi_qc_report_path_locked`, `eaushadhi_storage_write_allowed_v1`, `eaushadhi_qc_report_reserve_v1`.
QC readiness/snapshot functions do **not** consult support documents.
Approved copy: `rpc_eaushadhi_register_approved_product_copy` accepts the client-supplied size/sha without a byte check and upserts on `(bucket, path)`, overwriting name, size and digest on conflict.

## E6. Readiness view dependencies

`regulatory.v_eaushadhi_server_readiness_v1` carries `support_present`, `support_ok`, `support_state`, `is_proprietary` (from `classification = 'proprietary'`), `att_required`, `att_complete`, `att_blockers`. It is the only view referencing them; no other view depends on it.

## E7. Readiness baseline (931 products)

- Classification: Classical 799, Proprietary 132.
- Overall: `MISSING_DATA` 930 (next action `ENTER_PRODUCT_INFORMATION`); `EXECUTION_BLOCKED` 1 (`RECONCILE_PORTAL_OUTCOME`, product 262).
- Attachment blockers: `APPROVED_PRODUCT_COPY_MISSING` 930; `SHELF_LIFE_SUPPORT_DOCUMENT_MISSING` 132.
- `att_required/att_complete`: (1,0) 799; (2,0) 131; (2,1) 1.
- QC: `NOT_STARTED` 930 (validation INVALID); `PREPARED` 1 (VALID).

## E8. Edge functions (production)

`eaushadhi-qc-report-verify` v3, verify_jwt true, source sha `986707d8…`; `eaushadhi-support-doc-verify` v4, verify_jwt true, source sha `83be2d82…` (both ACTIVE).

## E9. Embedded coupling (why the 262 object cannot be renamed)

The verified preparation payload for 262 embeds `report_filename = EAUSHADHI_P0262_KARPOORADI_THAILAM_QC_TEST_REPORT_V01.pdf` and `report_sha256 = 0795de1d…0ee9`, covered by `verified_payload_hash`; bindings record the object id/version. Any rename or move changes recorded evidence.

## E10. Responsibility

`regulatory.eaushadhi_responsibility_enforced_v1()` returns `false`.

## E11. Portal evidence (pending)

Fresh read-only observations (G-0, plan section 13) are not yet recorded. Prior observations (22–23 Dec, `FINETUNE_PORTAL_WORKFLOW_MAP_20261223.md`): Product Details form's only upload is the Approved Product Copy; "Shelf Life in Month" is a radio of two options described as "used for official information, not for verification"; the QC Register has a mandatory Test Report file per row. These remain *portal behaviour* only.

## E12 - Regulatory stability-study tables and dependencies (read-only, 2026-12-25)

- Rows: `stability_study` 0, `stability_study_batch` 0, `stability_study_document` 0, `eaushadhi_qc_run` 0.
- Foreign keys: `eaushadhi_qc_run.target_stability_study_id -> stability_study(id)` (RESTRICT); batch and document `study_id -> stability_study(id)` (CASCADE); `stability_study_document.document_asset_id -> document_asset(id)` (RESTRICT); study -> `product_dossier`, `approved_laboratory`, `controlled_term` (RESTRICT).
- Functions referencing the tables: `eaushadhi_qc_snapshot_v1` (builds its records from all three tables), `rpc_eaushadhi_qc_run_arm`, `rpc_eaushadhi_qc_execution_preflight`, `rpc_eaushadhi_qc_run_verify_row`, `rpc_eaushadhi_qc_stage_mark_portal_verified` (all take or return a study id), trigger functions `trg_validate_stability_study_qc_contract` and `trg_validate_stability_study_term`. The only callers of `eaushadhi_qc_snapshot_v1` are those four RPCs.
- Other: audit triggers, reject-DML triggers, deny-by-default RLS, `service_role`-only grants. No view depends on them.
- Repository use (origin/main and the working branches): no client or Electron code; one read-probe smoke script and documentation only.

## E13 - Approved-copy registration (read-only)

`rpc_eaushadhi_register_approved_product_copy` inserts into `document_asset` with client-supplied size and `lower(content_sha256)`, then `on conflict(storage_bucket, storage_path) do update set ... file_size_bytes = coalesce(excluded..., existing), content_sha256 = coalesce(excluded..., existing)` (overwrites digest and size of a registered row without a byte check), and upserts `product_document` on `(product_id, document_asset_id, document_purpose)`. `document_asset` has triggers `document_asset_audit` and `external_reviewer_reject_dml` only; there is no immutability guard.

## E14 - Reservation and preparation structure (read-only)

Reservation columns include `preparation_id` and `preparation_row_version` (both NOT NULL) and `product_id`; constraints include `qc_report_prep_version_uk (preparation_id, version_no)`, `expected_file_name` CHECK `^EAUSHADHI_P[0-9]+_[A-Z0-9_]+_QC_TEST_REPORT_V[0-9]+[.]pdf$`, status `{RESERVED, REGISTERED, REVOKED}`, integrity `{UNVERIFIED_BYTES, VERIFIED_BYTES, BYTES_MISMATCH}`. Preparation: `unique (product_id, source_key)` only, status `{PREPARING, REVIEW_REQUIRED, VERIFIED}`; no constraint limits preparations per product. `QC_PROTOCOL` terms: 11, 12, 13, 14 and 161 `NOT_APPLICABLE` (active); no QC function references 161.

## E15 - Migration ledger (2026-12-25)

Production head `20261224150000` (`periodic_pipeline_gate_alias_fix_641`), preceded by `20261224100000` (`ind_final_planning_correction_641`); last E-Aushadhi migration `20261223210000` on both production and `main` (HEAD `9e241a0e`, newest migration `20261223210000`). Production-only versions 145, `main`-only 51 (all modules); E-Aushadhi-named versions 59 in production and 32 on `main`, identical names in the matched pairs. Five 641 migrations (`20261222190036`, `20261223120000`, `20261223183000`, `20261223190000`, `20261223193000`) plus the two above are in production and not on `main`.

## E16 - Portal date handling in page code (read-only)

`addQCRegister` script, edit loader (two code paths, lines ~1359-1400 and ~1489-1586): `startDate.setDate(startDate.getDate()+1)`, `endDate1.setDate(endDate1.getDate()+1)`, `reportDate1.setDate(reportDate1.getDate()+1)`, each followed by `toISOString().split('T')[0]`. The loader is invoked by the row's Edit action (OK on the "Are You Sure You Want to Update This Data?" prompt calls `GetQCData`, a read). Observed on the existing row: form 2021-10-03 / 2025-01-06 / 2025-01-06 against table 02-10-2021 / 05-01-2025 / 05-01-2025. Earlier the same day the table showed 01-10-2021 / 04-01-2025 / 04-01-2025; cause unconfirmed.

