# E-Aushadhi: product preparation must not depend on an imported source — revised server handover

Date: 2026-12-23 (revision 2). Branch: `claude/eaushadhi-live-finetune`.
Status: **proposal for independent architectural review. Nothing has been applied.** All database evidence was read with SELECT only against
project `qhmoqtxpeasamtlxaoak`. No production data, permission or schema was changed.

**Revision 2 replaces revision 1.** Revision 1 proposed seeding working records automatically when a source resolution becomes VERIFIED.
That proposal is withdrawn: it deepens the dependency on Google-Sheet imports that the owner has ruled out.

## 0. Owner's business decision (authoritative)

Google Sheets were a one-time data collection and migration mechanism. After import the database is the single operational source.
Authorised staff must be able to enter regulatory information, including composition, manually in the application. An imported or
verified sheet must never be a prerequisite for preparing a licensed product. Historical import provenance stays available for audit;
later changes to old sheets never overwrite canonical data; verification, approval, document integrity, audit and portal execution
safeguards stay as they are.

## 1. Findings (read-only)

Terms. **Import provenance**: the file/sheet and its raw rows (`source_import`, `source_composition_line`, snapshots).
**Canonical regulatory data**: what staff have reviewed and selected (`eaushadhi_*_review`, `product_dossier`, `formulation_version/line`).
**Regulatory verification**: `review_status`, approvals, four-eyes guards, portal verification.

### 1.1 What makes preparation depend on an imported source

| # | Object | Dependency | Nature |
|---|---|---|---|
| 1 | `rpc_eaushadhi_prepare_stage_rows_v1` | eligible only if `source_product_resolution.resolution_status='VERIFIED'`; line rows seeded only from `source_composition_line.match_status='AUTO_MATCHED'`; skip reason `NO_VERIFIED_SOURCE` | **Gate.** Only creator of working rows besides one-off migrations. |
| 2 | `rpc_eaushadhi_product_review_save`, `..._product_classification_review_save`, `..._product_actions_save`, `..._save_line_review` | each raises "row not found" when the working row does not exist | **Indirect gate.** Without a seeded row nobody can save even Product Details, so (1) blocks every stage. |
| 3 | `regulatory.v_eaushadhi_server_readiness_v1` (1,520 lines; consumed by the programme RPCs and the client) | `srcres` CTE from VERIFIED resolutions; `scl` CTE counts AUTO_MATCHED source lines; `pd_prep='NO_SOURCE'` when no resolution and no review row; `cp_prep='NO_SOURCE'` when no review lines and no source lines; `qc_prep='NO_SOURCE'` when no QC rows; blockers `SOURCE_RESOLUTION_MISSING`, `COMPOSITION_SOURCE_MISSING`, `COMPOSITION_REVIEW_NOT_SEEDED`, `COMPOSITION_LINES_NOT_SEEDED` (source lines exceed review lines); next action `PREPARE_SOURCE_DATA`; `source_status` | **Presentation and blocking logic.** Wording and blockers speak in import terms. |
| 4 | `eaushadhi_line_review` | PK `source_composition_line_id`, FK to `source_composition_line` (RESTRICT) | **Structural.** A reviewed composition line cannot exist without a source line. |
| 5 | `source_composition_line` | `source_import_id NOT NULL` FK to `source_import` (CASCADE); the `source_type` check has no manual kind (allows `OTHER`, `OPERATIONAL_BOM`, ...) | **Structural.** Every composition line must belong to an import. |
| 6 | `formulation_line_evidence` | PK includes `source_line_id`, FK to `source_composition_line` (RESTRICT) | Provenance of an approved formulation. Correct to keep; written only by promotion. |
| 7 | `rpc_eaushadhi_promote_verified_formulation` | reads reviewed lines joined to source lines for raw quantity, unit and reference text, plus `latest_source_line_resolution` for identity | Promotion works from line review + source line. |
| 8 | `eaushadhi_composition_run.target_source_composition_line_id`, worker payload and content hash (`eaushadhi_composition_snapshot_v1`, `eaushadhi_worker_content_hash`) | FK / reads source lines | Portal execution reads the same lines. Not itself an import dependency once lines exist. |

RLS policies on these tables are generic (deny direct client access plus the external-reviewer quarantine) and carry no source logic.
No trigger on `source_product_resolution`, `source_composition_line`, `eaushadhi_product_workflow` or `eaushadhi_line_review` creates or
removes working rows. No function inserts into `product_dossier`; dossier rows come from migrations or loads outside the database
functions (open question 4).

### 1.2 Are existing working records structurally dependent on source identifiers?

Only the composition lines (item 4). Product workflow, Product Details review, classification review and QC preparation rows are keyed by
`product_id` alone and carry no source column. (`eaushadhi_qc_preparation` has a `source_key` text column; I have not confirmed that it is
not an import reference.)

### 1.3 Can manually entered composition be persisted today?

**No.** No write path creates a composition line. `rpc_eaushadhi_correct_working_source_line` and `rpc_eaushadhi_set_source_reference_bulk_v1`
only update existing source lines; the only inserts into `source_composition_line` come from loads outside the database functions. A manual
ingredient cannot be stored without a `source_import` parent.

### 1.4 Other stages with unnecessary composition-source dependencies

- Product Details, classification, actions: no dependency except the row-seeding gate (items 1, 2).
- QC: `qc_prep='NO_SOURCE'` means "no QC preparation row"; it is wording, not a data dependency.
- Documents: independent of sources.
- Readiness `terminology_status='NO_SOURCE'` follows the composition line count (the lines are what is mapped), so it stays correct once manual lines exist.

### 1.5 How canonical composition is stored after import

Import writes raw rows to `source_composition_line` (449 composition imports: 320 `PROD_ING_INDIVIDUAL`, 129 `MEDICINE_14_COLUMN`, all Google Drive;
6,895 reviewed lines). Staff mapping lives in `eaushadhi_line_review` (selected option ids), identity in `source_line_resolution` (append-only),
and on approval `rpc_eaushadhi_promote_verified_formulation` writes an APPROVED `formulation_version` plus `formulation_line` rows with
`formulation_line_evidence` back to the source lines. Today exactly **1** formulation exists (Product 262). So the canonical regulatory
composition is the approved formulation; before approval the working composition is "source line + line review".
`rpc_eaushadhi_correct_working_source_line` already lets staff edit raw source values in place before verification (audited), so the source
line table already behaves as an editable working store before approval.

### 1.6 Can later imports overwrite manually maintained data?

Imports insert new `source_import` / `source_composition_line` rows. Nothing in the database updates `eaushadhi_line_review`, `formulation_*` or
`product_dossier` from an import. Verified lines are locked by the correction RPC; approved formulations are locked by
`trg_guard_approved_formulation(_line)`. **Residual risk:** readiness counts `AUTO_MATCHED` source lines per product across all imports. If a
replay or second sheet is matched to a product that already has reviewed or manual lines, `src_lines > l_n` raises
`COMPOSITION_LINES_NOT_SEEDED`, and a later run of the prepare RPC would seed duplicate review lines. What sets `matched_product_id` and
`match_status` happens outside the database functions I could inspect and must be confirmed (open question 3).

### 1.7 Readiness, next action, verification, approval, portal payload

- Readiness and next action depend on source only through item 3. The verification and approval RPCs (four-eyes guard, role grants, row-version
  checks) do not read source resolution. Portal payload generation reads source lines through the review rows (item 8), not resolution status.
- `STALE:SOURCE_CHANGED_AFTER_PORTAL_VERIFICATION` compares content hashes and remains valid for manual lines.

### 1.8 Product 262

The 262 restriction is on **execution only**: composition run arm/save/verify, composition stage portal-verified, post-entry line reconcile,
QC run arm, QC prep run arm and QC stage portal-verified all raise "restricted to Product 262". None of the preparation or review RPCs mention
262. So it does not prevent general preparation; it is a deliberate portal-execution rollout gate and must stay. State to preserve: workflow
VERIFIED / PORTAL_VERIFIED, row version 11, 3 line rows, 1 approved formulation, 1 QC preparation row.

### 1.9 Existing formula masters elsewhere in SASV

`public.plm_bom_header` (1,731), `public.rm_bom_header` (831) and `sp_bom_*` hold operational manufacturing BOMs: production recipes in stock units,
with no ingredient identity, part used, form or portal terminology. Using them as the regulatory master would create a second authority. They can at
most **pre-fill a suggestion** for a manual draft, never be copied silently. `regulatory.formulation_version/line` is already the canonical
regulatory formulation store.

### 1.10 Current numbers

931 licensed products (all IN_SCOPE; none lack a dossier row). 491 have working rows (all with a VERIFIED source); 440 have none and cannot get
them. Line reviews: 6,886 PENDING, 6 IN_REVIEW, 3 VERIFIED. No product is currently "eligible but unseeded", so the existing button already does nothing.

## 2. Gap

1. Preparing a product requires a verified imported source; 440 products (47%) and every future product without a sheet cannot be prepared.
2. Composition can only come from an import; there is no governed way to type it.
3. Readiness describes missing data as missing imports and tells staff to "prepare source data", which they cannot do.
4. A replayed or additional import can desynchronise the working composition (1.6).
5. The responsibility split (document-only vs formula editor vs viewer) is not available: one module permission (`module:e-aushadhi-automation`,
   edit or view) plus `eaushadhi_role_grant` VERIFIER / APPROVER.

## 3. Proposed correction (smallest sustainable change)

Principle: **the licensed product (scope + dossier) is the only starting point. Provenance is optional evidence attached to canonical data, never a gate.**

### 3.1 Working records: created transactionally on the first authorised save, not on view and not by trigger

- Add one internal function `regulatory.eaushadhi_ensure_working_rows_v1(p_product_id, p_actor)` (not granted to clients). It inserts the workflow,
  Product Details review and classification review rows with `ON CONFLICT DO NOTHING` when `product_dossier.scope_decision='IN_SCOPE'`. It never
  verifies or approves and writes no placeholder values (selected fields stay null; `suggestion_basis` states that no suggestion exists).
- Call it from the existing save RPCs (`product_review_save`, `classification_review_save`, `actions_save`, and the composition line save in 3.2)
  **after** `rpc_eaushadhi_require_permission(true)` and before the "row not found" test. A viewer fails the permission check first and nothing is
  written. Opening a product creates nothing.
- Expected row version `0` is accepted for a first save only when no row existed. Concurrent first saves: `ON CONFLICT DO NOTHING`, then
  `SELECT ... FOR UPDATE`; the second caller sees version 1 and gets the existing stale-version error. Primary keys already prevent duplicates.
- `rpc_eaushadhi_prepare_stage_rows_v1` drops the VERIFIED-source eligibility (keeps `IN_SCOPE`) and calls the same function, so there is one code
  path. With lazy creation it is not needed for ordinary work. **Recommendation:** keep it only as an administrator repair, remove its grant from
  ordinary editors and the button from the ordinary UI, and delete it after one release if unused.
- Rejected: creating rows for all products automatically (440 inactive rows with no human action; misleading counts); creating on first view (turns
  a read into a write); triggers on resolution or dossier (more hidden paths).

### 3.2 Manual composition without a new authority (decision for the reviewer)

**Option A (recommended): keep `source_composition_line` as the pre-approval working line store and allow a governed manual parent.**
One new RPC `rpc_eaushadhi_composition_line_save_v1` (add / edit / remove a line while the product's composition is not VERIFIED and no APPROVED
formulation exists), editors only. On first use it creates one `source_import` per product with `source_system='SASV_APPLICATION'`,
`import_status='IMPORTED'` and a manual source type (extend the `source_type` check with `MANUAL_ENTRY`; `OTHER` is a fallback). It allocates
`source_row_no` under the product lock, inserts the line with `matched_product_id` set and an explicit manual match status, and creates its
`eaushadhi_line_review` row. Everything downstream is reused unchanged: line review save, identity resolution, promotion, evidence, worker payload,
hash and execution gates. Provenance stays distinguishable (`source_system`), is audited by the existing row audit trigger, and is never mixed with
Drive imports. Edits to imported lines continue to use `rpc_eaushadhi_correct_working_source_line`. No placeholder ingredients: a product without
composition simply has no lines and reads "Composition not entered".

**Option B: make `formulation_version(status='DRAFT', authority_type='WORKING_DRAFT')` / `formulation_line` the working store** and re-point line
review at it. Cleaner long term (one canonical table; imports become suggestions) but it changes the line review key, worker payload, content hash,
composition run FK and promotion. Much larger and riskier. Not recommended now; recorded as the target if the reviewer prefers one canonical table.

### 3.3 Readiness (edit the existing view; no second logic)

- `has_resolution` no longer influences preparation. `NO_SOURCE` becomes `NOT_STARTED`. Blockers `SOURCE_RESOLUTION_MISSING`,
  `COMPOSITION_SOURCE_MISSING`, `COMPOSITION_REVIEW_NOT_SEEDED`, `COMPOSITION_LINES_NOT_SEEDED` become real requirements
  (`PRODUCT_DETAILS_NOT_ENTERED`, `COMPOSITION_NOT_ENTERED`, `COMPOSITION_LINES_INCOMPLETE`).
- Next action `PREPARE_SOURCE_DATA` becomes `ENTER_PRODUCT_INFORMATION` (per stage where the view already distinguishes stages).
- The `src_lines > l_n` check counts only **adopted** lines (lines of the product's working composition), so a stray import cannot create a blocker or
  duplicates (3.4).
- This is a readiness code contract change: the client and programme summary RPC need a coordinated update, and it moves Overview counts (Information
  missing). No stored data changes.

### 3.4 Imports and historical provenance

- Imports stay append-only evidence. A new or replayed import lands unmatched/staged, and only a governed, audited "adopt this import for the product"
  action makes its lines part of the working composition. Until adopted they affect neither readiness nor seeding.
- The 491 existing products and their 6,895 lines keep their current state (they are the adopted lines). No backfill, no data rewrite.

### 3.5 Roles (depends on the responsibility matrix awaiting owner approval)

Reuse `eaushadhi_role_grant` rather than new tables. Needed beyond VERIFIER/APPROVER: a composition editor and a documents-only editor. Until the
owner approves the matrix, behaviour stays as today (any editor edits all stages), and the composition RPC checks the existing editor permission
through a single role-check hook the matrix can later fill in.

## 4. Acceptance cases (server tests) and how each is met

| Case | Expected result |
|---|---|
| Imported product with verified information | No change: rows, review status, approvals and evidence untouched; `ensure` is a no-op. |
| Imported product needing manual correction | Before verification: `correct_working_source_line` as today. After VERIFIED it is locked and needs the existing reopen path. |
| Licensed product, no source at all | The first editor save creates the working rows; readiness says "Product details not entered", not "no source". |
| Partially imported composition | Staff add missing lines through the manual save (3.2); both kinds of lines are reviewed and promoted together. |
| Newly licensed product | Needs only a scope/dossier row (outside this change; open question 4) and an editor's first save. No sheet. |
| Authorised manual composition | Line saved under the product's `SASV_APPLICATION` import; audited; promotion path unchanged. |
| Document-only employee denied formula editing | Not enforceable until the matrix is approved (3.5). The test is specified now and activated with the role hook. |
| Viewer denied all preparation | `require_permission(true)` fails before `ensure`; assert zero rows created, including a first save with version 0. |
| Repeated and concurrent preparation | Two parallel first saves yield exactly one set of rows; the second gets stale-version; manual line row numbers are unique under the product lock. |
| Historical import replay | The new import stays staged/unmatched; working composition, line reviews, formulation and readiness unchanged until an explicit adopt action. |
| Verification, approval, portal safeguards | Four-eyes trigger, role grants, row-version checks, approved-formulation guards, content hash and stale detection untouched; their tests re-run unchanged. |
| Product 262 | Workflow VERIFIED/PORTAL_VERIFIED rv 11, 3 line rows, 1 approved formulation and the QC row identical before and after; execution still restricted to 262. |
| Product with no composition | Never gets placeholder ingredients; the composition requirement stays open; no completion state. |

Migration safety checks: row counts and checksums of `eaushadhi_*`, `formulation_*`, `source_*` identical before and after; grants fingerprint changes
only for the new RPC and any removed grant; a readiness regression compares `overall_status` for every product before and after (expected identical for
the 491 existing products apart from renamed blocker codes).

## 5. Client implications (not to be built until the server is settled)

Flow: select product -> prepare or update -> submit for verification -> approval -> controlled portal entry. Remove Bulk prepare and all
source/working-record wording. Replace "Prepare the source data" with the real requirement ("Enter product details", "Add the composition"). Add a
composition editor for manual lines. The per-product "Prepare review rows..." dialog action goes with the repair RPC. Hiding the button alone is not
acceptable: the server dependency (1.1 items 1-3) has to be removed first.

## 6. Open questions for the reviewer

1. Option A or Option B for manual composition (3.2)? Is a new `source_type` value acceptable?
2. Should the repair RPC remain once saves create rows lazily?
3. What sets `matched_product_id` / `match_status` on import (outside the functions I could read), and can it be constrained to staged until adoption?
4. How does a newly licensed product receive its `product_dossier` row? No function in `public` or `regulatory` inserts it.
5. Exact role model for composition vs documents-only editing, once the owner approves the responsibility matrix.
6. Readiness code renames: acceptable break for the client contract, or aliases for one release?
7. 491 products have a verified source but only 446 have composition lines, so about 45 may have an empty composition. Under the new model they are
   ordinary "Composition not entered" products.
8. Is `eaushadhi_qc_preparation.source_key` an import reference or an internal key?
