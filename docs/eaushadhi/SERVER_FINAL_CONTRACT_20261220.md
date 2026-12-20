# E-AUSHADHI — SERVER FINAL CONTRACT (EA-SERVER-FINAL, 20 December 2026)

Status: **candidate — in a draft pull request, NOT applied to production.** Everything below is implemented by
`supabase/migrations/20261220143000_eaushadhi_server_final_projection.sql` and
`supabase/migrations/20261220143100_eaushadhi_anon_rpc_execute_hardening.sql` and proved by
`supabase/tests/eaushadhi/01…13_*.sql` (see `SERVER_FINAL_REGRESSION_20261220.md`). The closure continuation adds the trusted
supporting-document byte-verification path (§11) and two registered historical foundation migrations (§12).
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
`jit = off` where measured to matter (summary and inventory only; see §9). Helper functions and the view are not granted to any API role.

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

Set-based single-view design: no per-product query loops. Final evidence (`supabase/tests/eaushadhi/bench/perf_evidence.sql`,
rolled back, n = 1,000 / 4,000 licensed products with composition lines and QC rows), PostgreSQL 16.15 with LLVM JIT:
view 42 / 35 ms; summary 206 / 945 ms; first page of 50: 338 / 1,076 ms; deep page 278 / 1,094 ms; single product 75 / 96 ms.
PostgreSQL 17.12 (conda build, no JIT provider): n=1,000 summary ~169, first page 212; n=4,000 summary 814, first page 1,088,
single product 68 ms.

**JIT finding (measured, not assumed).** Without a pin, at n=1,000 the summary RPC took 26,921 ms and the first inventory page
27,678 ms; `EXPLAIN (ANALYZE)` at n=4,000 shows a JIT block (505 functions, 6.5 s of 6.64 s). With `jit = off` the same query is
~165 ms. Therefore `rpc_eaushadhi_programme_summary_v1` and `rpc_eaushadhi_product_inventory_v1` keep `SET jit = off`.
`rpc_eaushadhi_product_readiness_v1` (single product, 75 ms unpinned, no JIT trigger) carries **no** pin: it showed no measured
benefit. Production is PG 17.4 with JIT available, so the pins on the two list RPCs remain required. Direct `SELECT` on the view
(internal only) should be run with `jit = off`. Inventory paging re-evaluates the view per call (bounded by `p_limit <= 200`).
No index, table, job or materialised snapshot was added.

## 10. Final owner decisions (closure, no longer open)

- **A1 (final).** Every Proprietary product needs one **current approved copy** and one **current `SUPPORTING_DOCUMENT`
  (shelf-life support)** whose bytes are verified by the trusted verifier (§11): until `integrity_status = VERIFIED_BYTES`
  the blocker `MISSING_DATA:ATTACHMENT_INTEGRITY_UNVERIFIED` is raised. Classical products are not blocked by this. Superseded
  versions are retained as history and never count.
- **A2 (final).** Product Details, Composition and QC Register are mandatory for every licensed product; there is no
  `NOT_APPLICABLE` bypass.
- **A3 (final).** Product 262 DONE-vs-COMPLETE reconciliation is read-only. 262 stays classified incomplete /
  reconciliation-required (ambiguous QC Save, no `eaushadhi_qc_stage` rows, no supporting document). The operator procedure is
  `wp07/PRODUCT_262_READONLY_RECONCILIATION.md`. No evidence was fabricated and no portal write was made.
- Hash recomputation authority stays in the existing preflight RPCs; the projection exposes stored hashes and detects drift
  through payload hashes and `updated_at` anchors.
- The live worklist (`rpc_eaushadhi_worklist_v1`) reports Product 262 portal DONE; this projection does not call it COMPLETE.

## 11. Trusted supporting-document byte verification

State machine of `regulatory.eaushadhi_attachment_assets.integrity_status` for the current `SUPPORTING_DOCUMENT`:
`UNVERIFIED -> VERIFIED_BYTES | BYTES_MISMATCH` (and, on read, `OBJECT_MISSING | OBJECT_CHANGED` when the stored object is gone
or replaced). Only the service role may record a result; a caller-supplied checksum alone is never trusted.

**Edge Function `eaushadhi-support-doc-verify`** (`supabase/functions/eaushadhi-support-doc-verify/index.ts`; new, NOT deployed;
deploy with `verify_jwt = true`). `POST {product_id:int>0, asset_id:int>0}`, `Authorization: Bearer <user JWT>`.
1. Caller identity/permission: `rpc_eaushadhi_require_permission(p_edit := true)` with the anon key + caller JWT (viewer, anon
   or missing token refused). The service-role key exists only inside the function and is never returned or logged.
2. `rpc_eaushadhi_support_doc_byte_check_target_v1(p_product_id, p_asset_id)` (service_role only) returns
   `{product_id, asset_id, bucket, path, storage_object_id, storage_object_version, file_size_bytes, claimed_sha256, is_active,
   integrity_status, state}` only when the asset is the **current** SUPPORTING_DOCUMENT of that product, else null.
3. The function downloads that bucket/path, requires `%PDF-` header and size equal to the registered object (<= 20 MiB),
   computes SHA-256 itself, and records via `rpc_eaushadhi_support_doc_record_byte_check_v1(p_product_id, p_asset_id, p_actor,
   p_object_id, p_object_version, p_computed_sha256, p_computed_size)` (service_role only) which re-checks asset/product binding
   and the storage object id/version/size, then writes the status and an audit row carrying `product_id` and `actor_user_id`.

| Outcome | HTTP | code |
|---|---:|---|
| not current / wrong product | 404 | `SUPPORT_DOCUMENT_NOT_CURRENT` |
| superseded asset | 409 | `SUPPORT_DOCUMENT_INACTIVE` |
| object absent / replaced since registration | 409 | `OBJECT_MISSING` / `OBJECT_CHANGED` |
| invalid object id/version/size or > 20 MiB | 409 | `ASSET_NOT_VERIFIABLE` |
| not a PDF | 422 | `NOT_A_PDF` (nothing recorded) |
| already recorded | 200 | `already_checked` (no re-hash) |
| recorder refusal | 409 | `OBJECT_CHANGED` / `INVALID_TRANSITION` / `RECORD_FAILED` |

`eaushadhi-qc-report-verify` is unchanged. Out of scope here (named dependencies): a `supabase/config.toml` function entry, and
the client/worker that invokes the verifier. Proved by `supabase/tests/eaushadhi/12_support_doc_verifier_acceptance.sql` (22) and
`scripts/eaushadhi-server-support-doc-verify.test.mjs` (9 mocked Edge Function tests).

## 12. Migration provenance, fingerprints

- Sixteen live-ledger migrations are byte-identical to the live statement MD5 (`pr122-reconciliation/live-md5-manifest.tsv`,
  16/16). The two historical foundation migrations `20260901144223_create_regulatory_foundation.sql` (51,326 bytes, MD5
  `fa96e67da49e941f26f9d1d1e5b882db`) and `20260901150723_add_immutable_source_capture_and_relational_resolution.sql` (14,638
  bytes, MD5 `1342a647ecd9cd225ca5047f017a0a6b`) were recovered verbatim from the ledger; they are **registered, never
  executed** against production.
- Catalog fingerprint (columns, constraints, indexes, RLS, triggers, functions): fixture EQUAL to production.
- Grants fingerprint (`catalog/grants_fingerprint.sql`, 143 production rows): 142 equal; the single documented divergence is the
  `public.v_product_details` stand-in (table locally, `security_invoker` view in production). Production-only, not reproducible
  locally: `postgres`/`supabase_storage_admin` memberships, the `supabase_admin` default ACL, owner naming. New RPCs have no
  anon/PUBLIC EXECUTE; the verifier RPCs and the byte-check recorder are service_role only; the hardening migration's 13 functions
  equal exactly the 13 live anon-executable `rpc_eaushadhi_*` functions. Suite 13 enforces this.

## 13. Deployment sequence (awaiting independent approval — nothing below has been run)

1. Merge only after the architect accepts PR #661 and the WP-10 G2 lane pins match the final blobs.
2. Register (do not execute) the historical migrations in the ledger-reconciliation step per `pr122-reconciliation/README.md`.
3. Apply `20261220143000_eaushadhi_server_final_projection.sql`, then `20261220143100_eaushadhi_anon_rpc_execute_hardening.sql`
   (ordering matters: the second assumes the first's RPCs).
4. Deploy Edge Function `eaushadhi-support-doc-verify` (`verify_jwt = true`; needs `SUPABASE_URL`, `SUPABASE_ANON_KEY`,
   `SUPABASE_SERVICE_ROLE_KEY` as platform secrets). The migrations must precede it.
5. Post-deployment acceptance: re-run `grants_fingerprint.sql` and compare to `prod_fingerprint_20261220.txt` plus the 13
   hardened functions; call the readiness/summary RPCs as authenticated (allowed) and anon (42501); verify a test document via the
   function with a real PDF and with a replaced object (expect `OBJECT_CHANGED`); confirm Product 262 is still reported incomplete.
6. Rollback: Edge Function — delete/disable it (no data dependency). Migrations — additive; `drop function` the new RPCs/view
   (listed in §2) and re-grant anon EXECUTE only if the architect explicitly requires reverting the hardening. No data is migrated.
