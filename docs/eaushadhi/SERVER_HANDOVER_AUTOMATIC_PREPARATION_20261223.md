# E-Aushadhi: native manual preparation, optional backend backfill — final server architecture proposal

Date: 2026-12-23 (revision 3, replaces revisions 1 and 2). Branch: `claude/eaushadhi-live-finetune`.
Status: **proposal for independent architectural review. Nothing has been applied.** All database evidence was read with SELECT only against
project `qhmoqtxpeasamtlxaoak`. No production data, permission or schema was changed.

Revision 1 (seed rows when a source is verified) and revision 2 (a per-product artificial import parent for manual lines) are withdrawn.
Both kept the import as the foundation. This revision starts from the owner's operating model.

## 0. Operating model (owner, authoritative)

E-Aushadhi is a manual regulatory data preparation and portal-entry assistance application. The licensed product master gives identity. The database
holds canonical regulatory information. Authorised staff enter and maintain it in SASV Workspace. Sheets or other sources are an occasional
**backend backfill** by administrators; backfilled data lands in the same working structures, is never auto-verified or auto-approved, never
overwrites manual, verified or approved data, keeps provenance, and after backfill lives only in the database. Readiness depends on regulatory
information and its verification, approval and portal status, never on origin. Viewing must not mutate. No employee-facing import, adoption,
source-management or sync facility.

## 1. What the schema already provides (reuse)

| Capability | Existing object | Source-dependent? |
|---|---|---|
| Product identity / universe | view `regulatory.licensed_product_scope` over `v_product_details` (subcategory Classical or Proprietary); 931 products | No. A new product with that subcategory appears automatically. |
| Product dossier | `regulatory.product_dossier` (PK product_id, scope_decision, term ids, composition title, ...) | No creator function exists; rows came from migrations/loads. `dossier_status` has source-flavoured values (440 are `SOURCE_MATCH_PENDING`). |
| Product Details / classification / actions | `eaushadhi_product_review`, `..._classification_review`, `rpc_eaushadhi_product_actions_save`, `*_save`, `*_reopen_*` | Only through the row-must-exist gate (below). |
| Verification / approval | four-eyes guard triggers, `eaushadhi_role_grant` (VERIFIER, APPROVER), `rpc_eaushadhi_promote_verified_formulation`, row versions | No. |
| Documents | `rpc_eaushadhi_register_supporting_document_v1`, `rpc_eaushadhi_document_upload_contract`, `regulatory.product_document` | No. Needs a role split. |
| QC Register | `eaushadhi_qc_preparation*`, `rpc_eaushadhi_qc_preparation_save_v1`, `..._reopen_v1` | No (confirm `source_key` is an internal key). |
| Composition working store | `source_composition_line` (22 columns, raw_* text, `matched_product_id`) + `eaushadhi_line_review` (staff selections) + append-only `source_line_resolution` (identity, terms) | Yes, structurally (see 2.2). |
| Approved composition | `formulation_version` / `formulation_line` / `formulation_line_evidence`, approved-row guard triggers | Evidence row must point at a `source_composition_line`. |
| Portal execution | `eaushadhi_composition_run`, QC runs, worker payload/hash, `portal_entry_gate`, restriction to Product 262 | No dependency on source resolution. Stays unchanged. |
| Operational BOMs | `plm_bom_*`, `rm_bom_*` | Production recipes; not a regulatory master; never copied silently. |

Not reusable and therefore genuinely missing: a way to **create/edit/remove composition lines** natively, a way to **select or create an
ingredient identity** natively (349 identities, no creator function; identity rows are written only by `resolve_source_issue` and
`correct_working_source_line`), a way to **revise an approved formulation** (`promote` refuses while an active APPROVED version exists and no function
retires one), and **responsibility roles beyond VERIFIER/APPROVER**.

## 2. Source dependencies to remove or relax (complete list)

### 2.1 Gates and wording
1. `rpc_eaushadhi_prepare_stage_rows_v1`: eligibility requires a VERIFIED source resolution; line rows only from `AUTO_MATCHED` lines.
2. Save RPCs (`product_review_save`, `product_classification_review_save`, `product_actions_save`, `save_line_review`): raise "row not found" when the
   working row was never seeded, so (1) blocks every stage for 440 products.
3. `v_eaushadhi_server_readiness_v1`: CTEs `srcres` (VERIFIED resolutions) and `scl` (`AUTO_MATCHED` lines); `NO_SOURCE` for prep states; blockers
   `SOURCE_RESOLUTION_MISSING`, `COMPOSITION_SOURCE_MISSING`, `COMPOSITION_REVIEW_NOT_SEEDED`, `COMPOSITION_LINES_NOT_SEEDED`; next action
   `PREPARE_SOURCE_DATA`; column `source_status`. Also uses `dossier_status` (9 references, to be reviewed).
4. `rpc_eaushadhi_worklist_v1` (reads resolution, `AUTO_MATCHED`, `source_import`, `dossier_status`) and `eaushadhi_readiness_json_v1` (`dossier_status`).

### 2.2 Structural constraints
5. `source_composition_line.source_import_id NOT NULL` (FK to `source_import`, ON DELETE CASCADE).
6. `source_composition_line.match_status` check has no value for "entered directly for this product".
7. `source_composition_line_source_row_key UNIQUE (source_import_id, source_row_no)` cannot number lines that have no import.
8. `formulation_line_evidence.evidence_role` check has no manual role, and promotion writes `STRUCTURED_SOURCE`/`NORMALIZED_MATCH` regardless of origin
   (would assert a source comparison that never happened).
9. `product_dossier.dossier_status` vocabulary encodes the source pipeline; not a hard gate but misleading.

### 2.3 Not dependencies (confirmed)
Verification, approval, document integrity, QC preparation, portal payload and hash, execution gates and the Product 262 restriction do not read
source resolution or import status. The 262 restriction covers execution RPCs only (composition and QC run arm/save/verify, stage portal-verified,
post-entry reconcile); no preparation RPC mentions 262.

## 3. Final architecture

**One working structure, any origin.** Composition working lines stay in `source_composition_line` + `eaushadhi_line_review` + `source_line_resolution`.
The table name is historical; renaming 20+ functions is churn with no benefit now (a later cosmetic view/rename is optional). No import record is ever
created for manual lines. Provenance is a property of the line, not a parent.

### 3.1 Schema changes (small, additive, no data rewrite)
1. `source_composition_line.source_import_id` DROP NOT NULL; FK `ON DELETE RESTRICT` (provenance may never silently delete working lines).
2. Add `line_origin text NOT NULL DEFAULT 'IMPORT' CHECK (line_origin IN ('IMPORT','BACKFILL','MANUAL'))`. All 6,895 existing lines become `IMPORT`
   by default (no rewrite). CHECK: `line_origin='MANUAL'` <=> `source_import_id IS NULL`.
3. Extend `match_status` with `'DIRECT_ENTRY'` (manual lines are linked to their product by construction; this is not a verification).
4. Manual row numbering: partial unique index `(matched_product_id, source_row_no) WHERE source_import_id IS NULL`; numbers allocated under the
   workflow row lock.
5. Extend `formulation_line_evidence.evidence_role` with `MANUAL_ENTRY` and `BACKFILL_SOURCE`; promotion picks the role from `line_origin`
   (comparison_result `NOT_COMPARED` for manual lines).
6. `product_dossier.dossier_status`: stop using it as a gate; extend the vocabulary with `NOT_STARTED` (default for lazily created dossiers) and
   leave the existing 440 `SOURCE_MATCH_PENDING` values untouched (informational only after the change).
7. `eaushadhi_role_grant.role` check extended (see 3.6).

### 3.2 Working records: transparent, server-side, only on an authorised write
- One internal function `regulatory.eaushadhi_ensure_working_rows_v1(p_product_id int, p_actor uuid)` (no client grant). Preconditions: the
  product is in `licensed_product_scope`. It creates, `ON CONFLICT DO NOTHING`: the `product_dossier` row if absent (`scope_decision='IN_SCOPE'`,
  `dossier_status='NOT_STARTED'`, no term values), then workflow, Product Details review, classification review. It writes no placeholder values,
  never verifies or approves.
- Called by the existing save/reopen RPCs and by the new composition RPCs **after** the permission and role check and **before** the row lookup;
  first save passes `expected_row_version = 0`, accepted only when the row did not exist. Concurrent first saves resolve through the primary keys:
  one set of rows, the loser receives the existing stale-version error.
- Read paths never call it. Viewers fail the permission check before it. Opening a product mutates nothing.
- `rpc_eaushadhi_prepare_stage_rows_v1`, "Bulk prepare" and the per-product "Prepare review rows" dialog are **retired**: the RPC is dropped in the
  same release (no repair need: rows are created exactly when the first authorised write needs them, and the 491 existing products already have them).

### 3.3 Native composition and ingredient identity (three small RPCs)
All three: module edit permission + the `COMPOSITION_EDITOR` role, `ensure` first, row-version checked, refuse when the line is VERIFIED or an APPROVED
formulation is active (revision path 3.5), audited by the existing triggers.
1. `rpc_eaushadhi_composition_line_save_v1(product, expected_workflow_row_version, line_id|null, raw name, scientific name, part used text, quantity text/value,
   unit text, reference text, reason)`: creates a `MANUAL` line (`DIRECT_ENTRY`, `raw_json='{}'`, `source_product_name` = product master name, row number
   allocated) with its PENDING `eaushadhi_line_review` row; or edits an existing line of any origin (replaces the logic of
   `rpc_eaushadhi_correct_working_source_line`, which then becomes a thin wrapper or is retired, so there is no second edit path).
2. `rpc_eaushadhi_composition_line_remove_v1(...)`: allowed only before the line review is VERIFIED; deletes the PENDING/IN_REVIEW `line_review` row and
   sets the line `REJECTED` (evidence kept, never hard-deleted); readiness and promotion ignore `REJECTED` lines.
3. `rpc_eaushadhi_line_identity_set_v1(line, ingredient_identity_id, ...)` and `rpc_eaushadhi_ingredient_identity_create_v1(canonical_name, scientific_name,
   kind, ...)`: select an existing identity (appends a `source_line_resolution` row, status never VERIFIED by this call) or create a new one with
   case-insensitive duplicate protection and no placeholder names. If `rpc_eaushadhi_resolve_source_issue` already covers identity selection it is
   reused instead of adding; the reviewer decides.
Terminology options per line continue through the existing `rpc_eaushadhi_save_line_review` and the reference dictionary RPCs. Pharmacological action,
Product Details, classification: existing RPCs, unchanged except `ensure`.

### 3.4 Backend backfill (administrators only)
`regulatory.eaushadhi_backfill_composition_v1(p_product_id, p_lines jsonb, p_provenance jsonb, p_reason)` granted to `postgres`/`service_role` only. It
optionally records one `source_import` as provenance, inserts lines `line_origin='BACKFILL'` with PENDING line reviews, calls `ensure`, and writes an
audit event. **Refuses** (reported in a result list, nothing written for that product) when the product has any MANUAL line, any IN_REVIEW/VERIFIED line
review, an APPROVED formulation, or any existing non-rejected lines. Idempotent (`source_row_no` unique per provenance import). It never changes status.
No employee UI, no scheduler, no sync. All existing imported lines remain as `IMPORT` and are already working information.

### 3.5 Controlled revision of approved information
- Product Details, classification, actions, line review and QC preparation: existing `*_reopen_*` RPCs (verifier/approver roles unchanged).
- Approved formulation: new `rpc_eaushadhi_formulation_revise_v1(product, reason)` (APPROVER role). It reopens the composition for editing without
  touching the APPROVED version: lines return to editable review, the product's composition approval becomes STALE through the existing content-hash
  mechanism, and the active APPROVED version stays in force until the new promotion creates version N+1 and the old version gets `effective_to`
  (status RETIRED). `promote` is changed to allow a new version when a revision is open and to retire the previous one in the same transaction.
  Portal-verified state is invalidated by the existing stale detection. Product 262 is excluded from revision during the controlled rollout.

### 3.6 Responsibility roles (existing SASV architecture)
Use `eaushadhi_role_grant` (already per user, audited, `granted_by <> user_id`, checked by `eaushadhi_has_role_v1`) under the module permission
`module:e-aushadhi-automation` (`user_permissions_canonical`). Extend its role check with: `COMPOSITION_EDITOR`, `DOCUMENT_EDITOR`, `QC_EDITOR`.
Existing `VERIFIER`, `APPROVER` and the portal-entry gate stay.

| Action | Requirement |
|---|---|
| View anything | module view |
| Product Details, classification, actions preparation | module edit |
| Composition lines and ingredient identity | module edit + `COMPOSITION_EDITOR` |
| Register / upload supporting documents | module edit + `DOCUMENT_EDITOR` (document upload never implies formula editing) |
| QC Register preparation | module edit + `QC_EDITOR` |
| Verify | module edit + `VERIFIER`, not the saver (existing four-eyes) |
| Approve / revise approved | `APPROVER`, not the verifier (existing) |
| Portal execution | existing portal-entry gate and Product 262 restriction |

The migration adds roles to the check only. **No grants are created.** Role assignments (including for the three current editors) are an owner action
after approval; the proposal does not use an implicit fallback. Until assigned, composition and document functions deny everyone, which is why the
deployment is sequenced after the owner approves the matrix.

### 3.7 Readiness and next action
- Remove `srcres`, `scl`, `has_resolution`, `src_lines`; count working lines as `matched_product_id` lines with `match_status <> 'REJECTED'` of any origin.
- `NO_SOURCE` -> `NOT_STARTED`; `source_status` -> `preparation_status` (alias kept one release).
- Blockers become real requirements: `PRODUCT_DETAILS_NOT_ENTERED`, `COMPOSITION_NOT_ENTERED`, `COMPOSITION_LINES_INCOMPLETE` (lines missing identity/terms/
  quantity), plus the existing verification, approval, document and QC blockers.
- Next action `PREPARE_SOURCE_DATA` -> per stage: `ENTER_PRODUCT_DETAILS`, `ENTER_COMPOSITION`, `COMPLETE_TERMINOLOGY`, then existing verify/approve/document codes.
- A licensed product with no dossier row is `NOT_STARTED`, not an identity error (the exact `id_ok` rule must be checked in implementation).
- `rpc_eaushadhi_worklist_v1`, `eaushadhi_readiness_json_v1` and the programme summary are updated from the same view; no duplicate logic.

### 3.8 Newly licensed product lifecycle
Product master created with subcategory Classical/Proprietary -> appears in the programme universe as `NOT_STARTED` -> first authorised save creates
dossier and working rows -> prepare -> verify -> approve -> controlled portal entry. No sheet, resolution, import or bulk action at any point.

## 4. Exact implementation scope

One migration, one regulatory regression suite, one client change set (after server acceptance).

Server objects changed: `source_composition_line` (columns/constraints/index), `formulation_line_evidence` (check), `eaushadhi_role_grant` (check),
`product_dossier` (check), `v_eaushadhi_server_readiness_v1`, `rpc_eaushadhi_worklist_v1`, `eaushadhi_readiness_json_v1`, `rpc_eaushadhi_programme_summary_v1`
if it forwards `source_status`, the four save RPCs plus the five `reopen` RPCs (add `ensure` where the row may be absent),
`rpc_eaushadhi_promote_verified_formulation`, `rpc_eaushadhi_register_supporting_document_v1`, `rpc_eaushadhi_qc_preparation_save_v1` (role checks),
`rpc_eaushadhi_correct_working_source_line` (wrap or retire), `rpc_eaushadhi_prepare_stage_rows_v1` (drop).
New: `eaushadhi_ensure_working_rows_v1` (internal), `eaushadhi_backfill_composition_v1` (admin), and RPCs `composition_line_save_v1`,
`composition_line_remove_v1`, `line_identity_set_v1`, `ingredient_identity_create_v1`, `formulation_revise_v1`. Nothing else: no new tables, no triggers,
no import-management layer.

Client (later): remove Bulk prepare and the "Prepare review rows" dialog; replace source wording; add composition editor (lines, identity, terminology);
role-aware controls from `my_roles`; revision actions.

## 5. Acceptance tests

Data preservation (run before and after, must match): row counts and checksums of `eaushadhi_*`, `formulation_*`, `source_*`, `product_dossier`,
`product_document`; Product 262 workflow VERIFIED/PORTAL_VERIFIED rv 11, 3 line rows, 1 approved formulation, QC row; readiness `overall_status` for all
931 products identical except renamed codes/labels; grants fingerprint diff limited to the listed objects.

| # | Case | Expected |
|---|---|---|
| 1 | Existing imported product with verified info | untouched; `ensure` no-op; approvals intact |
| 2 | Existing imported product needing correction | editable until VERIFIED via `composition_line_save`; after VERIFIED needs reopen; approved needs revise |
| 3 | Product with no information at all | first authorised save creates dossier + rows; all stages preparable end to end without any import, resolution or bulk action |
| 4 | Partially imported composition | manual lines added beside imported ones; both reviewed and promoted together; evidence role per origin |
| 5 | Newly licensed product (new product master row) | appears as NOT_STARTED, no mutation; first save creates records; no identity error |
| 6 | Manual composition: add, edit, remove | audited; removed lines `REJECTED`, evidence retained, ignored by readiness/promotion; row numbers unique under concurrency |
| 7 | Ingredient identity: select existing / create new | no duplicates (case-insensitive); never VERIFIED automatically; no placeholder identity |
| 8 | Document-only employee | can register documents; composition, identity and QC RPCs return permission denied |
| 9 | Composition editor without verifier role | cannot verify; saver cannot verify own work (four-eyes) |
| 10 | Viewer | every preparation RPC denied; zero rows written, including first-save with version 0 |
| 11 | Viewing a product / calling readiness | zero writes (row counts unchanged) |
| 12 | Repeated and concurrent first saves | exactly one dossier/workflow/review/classification set; loser gets stale-version |
| 13 | Backfill into a blank product | lines `BACKFILL`, PENDING, not verified/approved; provenance and audit recorded |
| 14 | Backfill into a product with manual / reviewed / approved data | refused for that product, nothing written, reason reported |
| 15 | Backfill replay | idempotent; no duplicates; no status change |
| 16 | Revision of approved formulation | old APPROVED stays until new approval; stale detection fires; version N+1 promoted; old retired; audit trail |
| 17 | Verification, approval, document integrity, portal gates | existing test suites pass unchanged |
| 18 | Product 262 | state identical; execution still restricted; revision excluded |
| 19 | Readiness vocabulary | no `SOURCE_*`/`NOT_SEEDED` code or `PREPARE_SOURCE_DATA` anywhere in RPC output; actionable codes present |
| 20 | Role administration | roles can be added to the check; no grant exists after migration |

## 6. Decisions requested from the reviewer

1. Accept relaxing `source_composition_line` instead of creating a new working table (3.1). The alternative (draft `formulation_line` as the working
   store) would need a larger change to line review, worker payload, hash and run FKs.
2. `line_origin` + `DIRECT_ENTRY` + the evidence roles in 3.1 (alternative: derive origin from NULL `source_import_id`).
3. Drop `prepare_stage_rows_v1` in the same release (recommended) rather than keeping an admin repair.
4. Role set `COMPOSITION_EDITOR`, `DOCUMENT_EDITOR`, `QC_EDITOR` and owner-driven grant assignment (3.6); and whether existing editors may keep QC and
   documents without a new grant during a transition (the proposal says no implicit fallback).
5. Revision semantics in 3.5, in particular retirement of the old APPROVED version only at promotion of the new one.
6. Whether `rpc_eaushadhi_resolve_source_issue` already provides identity selection (so `line_identity_set_v1` can be avoided).
7. Open facts to confirm during implementation: the exact `id_ok` rule for a licensed product without a dossier; that `eaushadhi_qc_preparation.source_key`
   is not an import reference; where `matched_product_id`/`match_status` are set by the existing loads (they should switch to the backfill function).
