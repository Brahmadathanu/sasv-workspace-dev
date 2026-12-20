# E-AUSHADHI — SERVER FINAL CONTRACT (EA-SERVER-FINAL, 20 December 2026)

Status: **candidate — in a draft pull request, NOT applied to production.** Everything below is implemented by
`supabase/migrations/20261220143000_eaushadhi_server_final_projection.sql` and
`supabase/migrations/20261220143100_eaushadhi_anon_rpc_execute_hardening.sql` and proved by
`supabase/tests/eaushadhi/01…10_*.sql` (see `SERVER_FINAL_REGRESSION_20261220.md`).
It is additive: no existing table, column, row or function is altered, and nothing is persisted as a snapshot or a
manual completion flag. Completeness is **derived on every read** from the existing authoritative tables.

## 1. Reuse map (S1–S5 → existing contracts)

| Capability | Existing authority (reused unchanged) | New in this package |
|---|---|---|
| Licensed population | `regulatory.licensed_product_scope`, `regulatory.product_dossier` | `v_eaushadhi_server_readiness_v1`, inventory/readiness RPCs |
| Source resolution / composition source | `source_product_resolution`, `source_composition_line` | surfaced in the projection |
| Product Details review | `eaushadhi_product_review`, `…_classification_review`, `…_product_action_review`, `eaushadhi_product_workflow` | — |
| Composition review | `eaushadhi_line_review`, `eaushadhi_composition_stage`, `eaushadhi_composition_run` | — |
| QC | `eaushadhi_qc_preparation`, `…_evidence_binding`, `…_lab_basis`, `…_prep_run`, `eaushadhi_qc_stage`, `eaushadhi_qc_readiness_v1` | — |
| Four-eyes / saver tracking / row-version / audit | `eaushadhi_four_eyes_guard`, `eaushadhi_saver_track`, `trg_audit_row`, `eaushadhi_role_grant` | — |
| Permission gate | `public.rpc_eaushadhi_require_permission(boolean)` (module `e-aushadhi-automation`) | reused by every new RPC |
| Execution authority | `eaushadhi_portal_entry_gate`, `eaushadhi_portal_entry_require_v1`; Product-262 restriction | reported (`gate_enabled`, `execution_authorized`), never granted |
| Approved copy registration | `rpc_eaushadhi_register_approved_product_copy` | **not duplicated** |
| Server hashing | `eaushadhi_worker_content_hash`; `verified_payload_hash` (SHA-256, `extensions.digest`) | read-only use |
| Portal execution RPCs (PD / Composition / QC) | existing worker RPCs | **not duplicated, not generalised** |
| Bulk preparation | one-time `20261027135522_wp07_ux3_bulk_seed_review_rows.sql` (preflight-bound, 358 products) | `rpc_eaushadhi_prepare_stage_rows_v1` (idempotent, reusable) |
| Proprietary shelf-life support document | `product_document` purpose `SUPPORTING_DOCUMENT` | `rpc_eaushadhi_register_supporting_document_v1` |

Operations in the package brief that map onto existing RPCs rather than new ones: field validation/approval
(`rpc_eaushadhi_*_review_save`, four-eyes triggers), approved-copy registration, portal runs. The unified mutation
envelope (§4) is used by the two new mutation RPCs only; legacy RPCs keep their documented shapes.

## 2. Objects, signatures, permissions

All new `public` RPCs are `SECURITY DEFINER`, `search_path = 'public','regulatory','extensions','pg_temp'` (the
two preparation RPCs: `'public','regulatory','pg_temp'`), `EXECUTE` revoked from `PUBLIC`/`anon` and granted to
`authenticated`; each re-checks `module:e-aushadhi-automation` (view permission for reads, edit for mutations) and
derives the actor from `auth.uid()` — a caller-supplied actor is never accepted. The three read RPCs pin
`jit = off` (see §9). Helper functions and the view are not granted to any API role.

| Object | Signature | Permission | Notes |
|---|---|---|---|
| view `regulatory.v_eaushadhi_server_readiness_v1` | one row per licensed product | none (internal) | revoked from public/anon/authenticated |
| `public.rpc_eaushadhi_product_inventory_v1` | `(p_search text=null, p_licensed_product_id int=null, p_system text=null, p_classification text=null, p_readiness text=null, p_portal_stage text=null, p_portal_stage_state text=null, p_blocker text=null, p_limit int=50, p_offset int=0, p_after_product_id int=null) → jsonb` | view | S1/S4; keyset cursor via `p_after_product_id` |
| `public.rpc_eaushadhi_product_readiness_v1` | `(p_product_id int) → jsonb` | view | S1/S3/S4 drill-down; equals the inventory item plus `as_of` |
| `public.rpc_eaushadhi_programme_summary_v1` | `() → jsonb` | view | S5 |
| `public.rpc_eaushadhi_error_classify_v1` | `(p_message text, p_sqlstate text=null) → jsonb` | view | `{class, retryable}` |
| `public.rpc_eaushadhi_prepare_stage_rows_v1` | `(p_product_ids int[], p_reason text, p_idempotency_key uuid) → jsonb` | **edit** | S2 |
| `public.rpc_eaushadhi_register_supporting_document_v1` | `(p_product_id int, p_storage_path text, p_original_file_name text, p_mime_type text, p_file_size_bytes bigint, p_content_sha256 text, p_expected_current_asset_id bigint, p_reason text, p_idempotency_key uuid) → jsonb` | **edit** | S2/S3 (WP-03) |

Hardening migration `20261220143100`: revokes `anon`/`PUBLIC` `EXECUTE` and grants `authenticated` on the 13 live
`rpc_eaushadhi_*` functions that currently expose `EXECUTE` to `anon` (all already enforce the module check
internally; this removes the anonymous surface). It resolves the functions by name and is a no-op where they are
absent. Listed: capture_portal_vocabulary, document_upload_contract, pharmacological_action_options,
prefill_diseases_from_therapeutic_master, product_actions_get, product_classification_options,
product_classification_review_get, product_classification_review_save, product_evidence_status, product_review_get,
promote_verified_formulation, register_approved_product_copy, reopen_product_classification.

## 3. Population and identity (S1)

Universe = union of in-scope dossiers and `licensed_product_scope` (licensed products, **never SKUs**; a product
with six SKUs is one row). Nothing is excluded for missing or conflicting identity; it is surfaced:

| Blocker (`IDENTITY:`) | Meaning |
|---|---|
| `PRODUCT_RECORD_MISSING` | dossier row without a `products` record |
| `NOT_IN_DOSSIER_SCOPE` | licensed classification, dossier not IN_SCOPE |
| `NOT_LICENSED_CLASSIFICATION` | in-scope dossier, classification not Classical/Proprietary |
| `AMBIGUOUS_PRODUCT_NAME` | normalised name shared by more than one product |

An identity blocker forces `overall_status = IDENTITY_CONFLICT`, never complete, never portal-ready.
`licence_identity.licence_number_source = NOT_MODELLED_IN_SCHEMA` (no licence-number column exists; reported honestly).

## 4. Response schemas

### 4.1 Product readiness (item of `inventory.items[]`, and `rpc_eaushadhi_product_readiness_v1`)
`product_id, canonical_product_name, licence_identity{…}, system_of_medicine, classification,
source_status (NO_SOURCE|PARTIAL|COMPLETE), attachment_status{required_count,complete_count,approved_product_copy,
shelf_life_support_document,blockers}, terminology_status (NO_SOURCE|MISSING_MAPPING|CANDIDATE_ONLY|VERIFIED),
terminology_detail{lines,verified,candidate_only,missing}, verification_status (NOT_STARTED|PARTIAL|COMPLETE),
approval_status (NOT_STARTED|PARTIAL|STALE|COMPLETE), product_details, composition, qc_register, overall_status,
portal_ready, blockers[{category,code}], next_required_action, row_version (workflow row), content_hash{…},
evidence_timestamps{…}`.

### 4.2 Stage object (`product_details` | `composition` | `qc_register`)
`stage, applicable (always true — assumption A2), preparation_status (NO_SOURCE|NOT_STARTED|IN_PREPARATION|PREPARED),
validation_status (VALID|INVALID), approval_status (NOT_VERIFIED|PARTIALLY_APPROVED|PENDING_APPROVAL|APPROVED|STALE),
portal_ready, portal_status, required_count, complete_count, verified_count, in_review_count, blockers[],
active_run_id, last_outcome, portal_verified_at, evidence_reference, row_version, content_hash, execution_authorized`.
QC adds `readiness_status` and `provisional_laboratory`; Composition adds `governed_line_count`, `portal_match_count`.
`execution_authorized` reflects only the Product-262-style gate row; **data readiness never implies execution authority.**

### 4.3 Inventory
`{as_of, total, limit (1–200), offset, returned, next_cursor, items[]}`. Ordered by `product_id`.
Filters: `p_readiness` ∈ the seven `overall_status` values or the pseudo-value `PORTAL_READY`; `p_portal_stage` ∈
`PRODUCT_DETAILS|COMPOSITION|QC_REGISTER` with `p_portal_stage_state` ∈ `VERIFIED|NOT_VERIFIED`; `p_blocker` = code.
Search is a literal substring (no wildcards). Invalid filters raise `22023 INVALID_INPUT`.

### 4.4 Programme summary
`as_of, total_licensed_products, source_complete_count, verification_complete_count, approval_complete_count,
portal_ready_count, product_details_verified_count, composition_verified_count, qc_register_verified_count,
fully_complete_count, blocked_count, blocker_breakdown[{category,code,products}], classification_breakdown[…],
percentages{denominator, source_complete|verification_complete|approval_complete|fully_complete:{status,value}},
overall_status_partition{…}, partition_total, stage_portal_ready_counts, active_run_product_count, count_semantics{…}`.
A zero denominator returns `{status:"UNAVAILABLE", value:null}` — never 0 or 100.

**Partition vs overlap (documented, tested).** `overall_status_partition` is **mutually exclusive and exhaustive**
(sums to `total_licensed_products`; precedence: IDENTITY_CONFLICT → COMPLETE → EXECUTION_BLOCKED → MISSING_DATA →
PENDING_VERIFICATION → PENDING_APPROVAL → PORTAL_ENTRY_PENDING). The other counts (`source_complete`,
`verification_complete`, `approval_complete`, `portal_ready`, the three `*_verified` counts, `blocked`) are
**overlapping or subset counts and are not additive**. `fully_complete_count` is a subset of every `*_verified_count`
and of `approval_complete_count`. Test 08 reconciles the summary to a full paged drill-down for every status and every blocker.

### 4.5 Mutation envelope (new mutation RPCs)
`{success, product_id, stage, resulting_row_version, validation_result{valid}, blockers[], resulting_status,
actor_user_id, replayed, audit_event_id, …operation fields}`. `replayed:true` = an identical request was already applied.

## 5. State model and blockers

Blocker encoding `CATEGORY:CODE`; categories `IDENTITY, MISSING_DATA, PENDING_VERIFICATION, PENDING_APPROVAL, STALE,
EXECUTION, IN_FLIGHT`. `portal_ready` (product level) is true **only when no blocker of any category remains** and the
product is not already complete. Stage `portal_ready` flags are independent (a stage is offered only if it is itself
prepared + approved, not portal-verified, and has no active/ambiguous run).

`is_complete` requires: identity ok, attachments complete, terminology VERIFIED, all three stages PORTAL_VERIFIED, and
no EXECUTION blocker. One verified stage is never a complete product. Provisional QC readiness (`READY_PROVISIONAL`,
the maximum reachable because `legal_lab_identity_verified` and `portal_eligibility_verified` are constrained false)
counts as portal-ready (operator decision 2026-10-12) but is exposed as `provisional_laboratory:true` and is never
`PORTAL_VERIFIED`.

Main blockers: MISSING_DATA — `APPROVED_PRODUCT_COPY_MISSING`, `SHELF_LIFE_SUPPORT_DOCUMENT_MISSING`,
`ATTACHMENT_INTEGRITY_UNVERIFIED`, dossier reasons (`SYSTEM_MISSING`, `COMPOSITION_TITLE_MISSING`, …),
`SOURCE_RESOLUTION_MISSING`, `COMPOSITION_SOURCE_MISSING`, `COMPOSITION_LINE_OPTIONS_INCOMPLETE`,
`TERMINOLOGY_MAPPING_MISSING`, `QC_PREPARATION_MISSING`, `QC_DATES_INVALID_OR_MISSING`,
`QC_DATE_BASIS_MISSING_OR_NOT_ALLOWED`, `QC_OUT_LAB_EVIDENCE_MISSING`, `QC_REPORT_EVIDENCE_NOT_BOUND`;
PENDING_VERIFICATION — `…_AWAITING_REVIEW`, `TERMINOLOGY_MAPPING_CANDIDATE_ONLY`, `QC_READINESS_NOT_MET`;
PENDING_APPROVAL — `…_AWAITING_APPROVER`; STALE — `PRODUCT_DETAILS_APPROVAL_STALE`, `COMPOSITION_APPROVAL_STALE`,
`QC_PAYLOAD_CHANGED_AFTER_VERIFICATION`, `SOURCE_CHANGED_AFTER_PORTAL_VERIFICATION`; EXECUTION —
`AMBIGUOUS_SAVE_UNRECONCILED`, `DUPLICATE_PORTAL_ROW`, `PORTAL_ROW_CONFLICT`, `SAVE_UNAUTHORIZED`,
`SAVE_FOUND_UNAUTHORIZED`, `ROW_MISMATCH`, `DOCUMENT_MISMATCH`, `FINAL_SUBMIT_NOT_AUTHORIZED`; IN_FLIGHT —
`ACTIVE_RUN`, `QC_PORTAL_VERIFICATION_PENDING`.

`next_required_action`: `RESOLVE_PRODUCT_IDENTITY → RECONCILE_PORTAL_OUTCOME → PREPARE_SOURCE_DATA →
REGISTER_REQUIRED_DOCUMENT → VERIFY_TERMINOLOGY_MAPPING → (verify/approve actions) → ENTER_PORTAL_PRODUCT_DETAILS /
COMPOSITION / QC_REGISTER → NONE`. There is no submit action.

### Rules proved by the regression
- QC Study Start/End/Report dates are **never inferred from laboratory analysis dates**; a `date_basis` that names
  analysis dates (or is absent) is refused; dates are strict ISO, calendar-valid, `start ≤ end ≤ report ≤ today`.
- OUT-laboratory mode requires a provisionally approved lab basis; verified QC requires a report-evidence binding whose
  hash matches the frozen payload; editing the payload afterwards is detected by hash drift.
- Terminology: a selected Reference term (or alias → term) must have a VERIFIED portal mapping; `DRAFT` mappings are
  `CANDIDATE_ONLY` and are never promoted by this package.
- Source change after approval (`updated_at` newer than the verification anchor) marks the stage STALE; after portal
  verification it raises `STALE:SOURCE_CHANGED_AFTER_PORTAL_VERIFICATION` (EXECUTION_BLOCKED).
- Ambiguous Save is never success: `EXECUTION:AMBIGUOUS_SAVE_UNRECONCILED` → `RECONCILE_PORTAL_OUTCOME`.
- `entry_status = SUBMITTED` is reported as `EXECUTION:FINAL_SUBMIT_NOT_AUTHORIZED`; no submit RPC exists.

## 6. Mutations

### `rpc_eaushadhi_prepare_stage_rows_v1(p_product_ids, p_reason, p_idempotency_key)`
Seeds **PENDING** `eaushadhi_product_workflow`, `…_product_review`, `…_classification_review` and `…_line_review`
rows (provenance in `suggestion_basis`) for in-scope products with a VERIFIED source resolution, with
`ON CONFLICT DO NOTHING`. It never updates or deletes an existing row, never verifies, never maps terminology.
Limits: 1–500 distinct ids; reason ≥ 10 chars; key required. Ineligible ids are returned in `skipped[{product_id,reason}]`
(`PRODUCT_NOT_FOUND | NOT_IN_SCOPE | NO_VERIFIED_SOURCE`) — never silently dropped. `preserved_verified_rows` reports
verified rows left untouched. Idempotency: same key + same request → stored response with `replayed:true`; same key +
different request → `22023`. Serialised by an advisory lock on the key; one `audit_event` per executed key.

### `rpc_eaushadhi_register_supporting_document_v1(…)`
Proprietary products only; path must equal `supporting-document/<product_id>/<file>.pdf`; PDF; SHA-256 required;
`p_expected_current_asset_id` must equal the current asset (else `P0001 STALE_ROW_VERSION`). Same path with different
bytes → `INVALID_TRANSITION`; identical bytes → `replayed:true`. The previous document is retained as non-current
history. Serialised per product by an advisory lock; audited.

## 7. Error semantics

`rpc_eaushadhi_error_classify_v1` / `regulatory.eaushadhi_error_class_v1` map SQLSTATE + message to exactly one class:
`PERMISSION_DENIED` (42501, `APPROVER_ROLE_REQUIRED`, `PORTAL_ENTRY_NOT_ENABLED`, Product-262 restriction),
`INVALID_INPUT` (22023), `MISSING_EVIDENCE`, `STALE_ROW_VERSION` (retryable), `APPROVAL_CONFLICT`
(`FOUR_EYES_SAME_PERSON`, `FOUR_EYES_NOT_SAVED_FOR_REVIEW`, `FOUR_EYES_CHANGED_ON_APPROVE`), `INVALID_TRANSITION`,
`ACTIVE_RUN_CONFLICT`, `AMBIGUOUS_PORTAL_OUTCOME`, `ALREADY_COMPLETE`, plus `NOT_FOUND` (P0002), `CONTENT_CHANGED`
(retryable) and `UNCLASSIFIED`. New RPCs raise `INVALID_INPUT:`, `NOT_FOUND:`, `STALE_ROW_VERSION:`, `INVALID_TRANSITION:`
message prefixes; legacy RPC messages are mapped by pattern and are not rewritten.

## 8. Security, audit, concurrency

- Anonymous: every new RPC and the view are denied (`42501`); the 13 legacy anon-executable RPCs are hardened.
- Viewers can read; only edit-permission users can mutate; direct table DML is denied for API roles (tested).
- Four-eyes (saver ≠ approver, approver role, no content change at approval) is enforced by the existing triggers and
  re-proved here under role contexts; this package adds no bypass.
- Audit rows are append-only for API roles; failed calls leave no audit row.
- Two-session tests (dblink): same-key race executes once; different-key races never duplicate rows; racing document
  replacement has one winner; the unique active-run indexes prevent a second concurrent run.
- No new broad grants; no `service_role`-only paths.

## 9. Performance

Set-based single-view design: no per-product query loops. Measured on PostgreSQL 16, 1,000 / 4,000 licensed products
(with composition lines and QC rows): summary 216 / 769 ms; page of 50: 255 / 607 ms; single product 57 / 74 ms.
**Finding:** with default `jit = on` the view planner spent ~10 s JIT-compiling the wide expression at 1,000 rows
(90 ms with `jit = off`); the three read RPCs therefore pin `SET jit = off`. Direct `SELECT` on the view (internal only)
should be run with `jit = off`. Inventory paging re-evaluates the view per call (bounded by `p_limit ≤ 200`); cursor and
offset have the same cost. Index coverage on the live schema (product_id indexes on the review/run tables) is assumed;
the disposable fixture does not replicate every live index.

## 10. Assumptions and open owner decisions

- **A1** Proprietary products require one current `SUPPORTING_DOCUMENT` (shelf-life support) in addition to the approved copy.
  Owner to confirm the document-purpose mapping and that Classical products need no second document.
- **A2** All three portal stages are mandatory for every licensed product; nothing is `NOT_APPLICABLE`.
- Hash recomputation authority stays in the existing preflight RPCs; the projection exposes stored hashes and detects
  drift through payload hashes and `updated_at` anchors rather than re-deriving Product Details hashes per product.
- The live worklist (`rpc_eaushadhi_worklist_v1`) reports Product 262 portal DONE; this projection does not call 262
  COMPLETE (Proprietary, no support document registered; QC portal verification is `SAVE_CONFIRMED`/`AMBIGUOUS` rather than `FULLY_VERIFIED`).
