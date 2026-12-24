# E-Aushadhi native manual preparation — server implementation receipt

Date: 2026-12-23 · Branch: `claude/eaushadhi-native-preparation-server` (cut from `origin/main` `2a7428d2`) · Head: reported in the hand-off message (a commit cannot contain its own hash)
Authority: owner authorisation "Native Manual Preparation: Server Implementation Authorization"; ChatGPT-accepted handover revision 3 (`SERVER_HANDOVER_AUTOMATIC_PREPARATION_20261223.md`).
Environment boundary: **dev/test only.** No production mutation, no migration deployment, no role assignment, no Edge Function deployment, no merge, no release.
Production was touched only by earlier SELECT-only reads (shape/ACL/definition harvesting).

## 1. What changed, in one paragraph

A licensed product is now the starting point of preparation. Product Details, the working composition, documents and QC can be prepared by staff directly in
the application with **no import record, no verified source resolution and no placeholder data**. Working records are created transparently inside the first
authorised write (viewing never creates a record). Imports/backfill remain only as provenance-tagged *pre-population* through the same canonical tables.
Responsibility-based authorisation (five editor roles + administrator) is implemented but **off by default** and assigns nobody. An approved formulation can be
revised through a controlled, approver-opened revision that keeps the approved version and its evidence immutable until the replacement is approved.

## 2. Deliverables on the branch

| Item | Path |
|---|---|
| Migration package (one additive, idempotent migration, no explicit BEGIN/COMMIT) | `supabase/migrations/20261223210000_eaushadhi_native_manual_preparation.sql` |
| Test baseline (reduced-catalog extension: 51 live production function bodies, lineage tables; **never deployed**) | `supabase/tests/eaushadhi/fixtures/native_prep_baseline_20261223.sql` |
| New suites 17–21 | `supabase/tests/eaushadhi/17_native_preparation_acceptance.sql`, `18_responsibility_acceptance.sql`, `19_backfill_acceptance.sql`, `20_controlled_revision_acceptance.sql` |
| Data-preservation check (row-level fingerprints before/after the migration) | `scripts/eaushadhi-server-data-preservation.mjs` + `fixtures/preservation_seed_20261223.sql` |
| Runner changes (baseline + native migration + suites 17–20) | `scripts/eaushadhi-server-final-regression.mjs` |
| CI: preservation step added to the PG16/17 workflow | `.github/workflows/eaushadhi-server-regression-pg16-pg17.yml` |
| Edge Functions (responsibility check; **not deployed**) | `supabase/functions/eaushadhi-support-doc-verify/index.ts`, `eaushadhi-qc-report-verify/index.ts` |
| Owner role proposal | `docs/eaushadhi/NATIVE_PREPARATION_ROLE_TRANSITION_20261223.md` |

The migration version `20261223210000` follows the production ledger's latest entry (`20261223120000`) and sorts after the four earlier e-Aushadhi candidates.

## 3. Design decisions that need a reviewer's eyes

1. **Membership.** The working composition = rows of `eaushadhi_line_review` joined to `source_composition_line`. Readiness (`cp_required`), snapshot, content hash, payload, promotion and execution already used this; the migration removes the last places that inferred membership from imports or demanded a verified source resolution.
2. **`source_composition_line` is reused**, not duplicated. `source_import_id` is now nullable; new `line_origin` (`IMPORT`/`BACKFILL`/`MANUAL`) with `CHECK ((line_origin='MANUAL') = (source_import_id is null))`, `match_status` gains `DIRECT_ENTRY`, evidence roles gain `MANUAL_ENTRY` and `BACKFILL_SOURCE`. Every existing line stays `IMPORT` (preservation check proves it).
3. **Dossier status.** The CHECK has no `NOT_STARTED`; new dossiers use the existing `DISCOVERED` with `scope_decision='IN_SCOPE'`. *Deliberate deviation from the handover wording.* An explicit HOLD/out-of-scope decision, an unknown product, or an ambiguous licensed classification is **refused** (`PRODUCT_NOT_IN_SCOPE`, `NOT_FOUND`, `IDENTITY_CONFLICT`) and creates nothing.
4. **FK `source_composition_line.source_import_id` stays `ON DELETE CASCADE`** (not changed to RESTRICT): changing an existing constraint on a production table is outside "additive"; evidence FKs are already RESTRICT and the new evidence trigger blocks mutation/deletion of evidencing lines.
5. **First-save convention.** The version a client holds for a not-yet-existing row is **0**. The write creates the row set (version 1) and the caller's own handshake is honoured: concurrent first saves → exactly one wins, the other gets `40001 STALE_ROW_VERSION` (suite 09b proves it with two real sessions).
6. **Documents** use a *soft* ensure: an unresolved identity is reported by the write's own historical validation (22023), not a new error.
7. **Promotion authorisation.** Pre-existing behaviour (module edit access) is kept; `APPROVER` is additionally required once enforcement is on. Every verified input to promotion was already `APPROVER`-gated by the four-eyes triggers.
8. **Revision cancel** (added after review, section 10 item 5): `rpc_eaushadhi_formulation_revision_cancel_v1`, approver-only, refused once the working composition has diverged from the approved evidence.
9. **`worklist_v1`** (legacy, source-resolution based queue present only in production) is intentionally untouched; it is not used by the new flow and is a candidate for retirement with the legacy bulk path.
10. `has_resolution` / `src_lines` readiness columns are **kept for column-order compatibility but deprecated** (constants `true` / `0`); the bulk RPC keeps its response shape and adds `deprecated: true`.

## 4. Affected-object manifest (exact)

**New tables:** `regulatory.eaushadhi_responsibility_setting` (singleton, RLS, audit + external-reviewer triggers).
**Altered tables:** `regulatory.eaushadhi_role_grant` (role CHECK → 8 roles); `regulatory.source_composition_line` (`source_import_id` nullable, `line_origin`, CHECKs for `match_status`/origin, partial unique index `source_composition_line_manual_row_key`, trigger `source_composition_line_evidence_guard`); `regulatory.formulation_line_evidence` (role CHECK widened); `regulatory.formulation_version` (unique partial index `formulation_version_open_revision_uidx`).
**New client RPCs (public; authenticated + service_role; revoked from anon/PUBLIC):** `rpc_eaushadhi_preparation_state_v1`, `rpc_eaushadhi_composition_line_save_v1`, `rpc_eaushadhi_composition_line_remove_v1`, `rpc_eaushadhi_line_identity_set_v1`, `rpc_eaushadhi_ingredient_identity_create_v1`, `rpc_eaushadhi_ingredient_identity_search_v1`, `rpc_eaushadhi_formulation_revision_open_v1`, `rpc_eaushadhi_formulation_revision_cancel_v1`, `rpc_eaushadhi_require_responsibility_v1`, `rpc_eaushadhi_responsibility_enforcement_set_v1`.
**Rewritten RPCs (same signature/ACL):** `rpc_eaushadhi_promote_verified_formulation`, `rpc_eaushadhi_prepare_stage_rows_v1`, `rpc_eaushadhi_role_grant_set_v1`, `rpc_eaushadhi_my_roles_v1` (additive keys), `rpc_eaushadhi_support_doc_record_byte_check_v1` (support-doc byte-check service wrapper).
**Patched in place from the live catalog body (single permission call wrapped, nothing else changed):** product_review_save, classification_review_save, actions_save, portal_text_save, dossier_portal_fields_save, reopen_product_review/classification/actions (PRODUCT_DETAILS_EDITOR); save_line_review, reopen_line_review, correct_working_source_line, resolve_source_issue, set_source_reference_bulk_v1 (COMPOSITION_EDITOR); register_supporting_document_v1, register_approved_product_copy (DOCUMENT_EDITOR); qc_preparation_save_v1, qc_preparation_reopen_v1, qc_report_reserve_v1, qc_report_register_v1 (QC_EDITOR); reference_work_create, reference_alias_draft_create, reference_portal_mapping_draft_create, capture_portal_vocabulary (TERMINOLOGY_EDITOR); first-save ensure added to the Product Details/actions/portal-text/dossier-field writes and document registration; open-revision exemption added to the approved-formulation guard in reopen_line_review, correct_working_source_line, set_source_reference_bulk_v1; `eaushadhi_error_class_v1` (new codes classify as permission); composition snapshot (reason `COMPOSITION_REVISION_OPEN`).
**New internal functions (`regulatory.*`, not client-callable):** `eaushadhi_responsibility_enforced_v1`, `eaushadhi_require_responsibility_v1`, `eaushadhi_storage_write_allowed_v1(text)`, `eaushadhi_working_scope_check_v1`, `eaushadhi_ensure_working_rows_v1` / `_detail_v1` / `_soft_v1`, `eaushadhi_line_key_v1`, `eaushadhi_composition_edit_guard_v1`, `eaushadhi_composition_touch_workflow_v1`, `eaushadhi_guard_evidenced_source_line`; **service-role-only backfill:** `regulatory.eaushadhi_backfill_composition_v1`, `regulatory.eaushadhi_backfill_product_details_v1`.
**View:** `regulatory.v_eaushadhi_server_readiness_v1` replaced (same columns, same order), transformed from the live definition by exact-once anchor replacement.
**Storage policies:** `eaushadhi_evidence_insert/update/delete` on `storage.objects` additionally require `eaushadhi_storage_write_allowed_v1(name)` — category-specific: `qc-test-report/…` needs QC_EDITOR, every other evidence object needs DOCUMENT_EDITOR (true for everyone while enforcement is off); applied only when the policies exist.
**Patched (one expression):** `rpc_eaushadhi_worklist_v1` (`has_src`, section 10 item 2).
**Not touched otherwise:** worker RPCs (they read the readiness view/snapshot), `anon` grants, any production row.

## 5. Test evidence (this environment)

* **Local PostgreSQL 19.0 only.** Full regression: 28 steps (fixture, 4 earlier candidate migrations, baseline, native migration, suites 01–21), **671 assertions, 0 failures** (after the review fixes; 645 before), all pre-gates passed.
* Node tests: `eaushadhi-server-support-doc-verify.test.mjs` 15/15 (one new test for the DOCUMENT_EDITOR refusal). `eaushadhi-server-runner-safety.test.mjs` has Windows-only failures (it uses a Unix-socket cluster stand-in: "Network is down"); it touches no file changed here and runs on Linux in CI — **not claimed as passing locally**.
* PostgreSQL 16 and 17 are **not installed locally**; their results are the CI results in section 9.
* Data preservation (`scripts/eaushadhi-server-data-preservation.mjs`, PG19): 24 pre-existing tables fingerprinted row by row before and after the migration — all unchanged; all existing source lines `IMPORT`; the migration creates no responsibility grant; enforcement is off.
* New suites cover: viewing creates nothing; empty/partial/newly-licensed (no dossier) products; HOLD/ambiguous/unknown products refused with nothing created; rollback of a failed first write; first-save versions; duplicate lines; evidenced-line replacement; shared-identity create/search duplicate-safety; legacy bulk compatibility; responsibility defaults, grant rules, enforcement refusal without holders, document-only denial across Product Details/classification/actions/portal text/composition/legacy line review/QC/terminology/ingredient identity/bulk path, storage-policy wrapping (idempotent), role-specific success; service-role-only backfill, dry run, partial population, identical replay, conflict, ambiguity, protected and removed lines, never overwriting manual/verified/approved data; controlled revision (approver-only, stale version, entry-started refusal, immediate readiness invalidation, byte-identical approved version/evidence, evidence immutability, replacement, atomic retire-and-approve, single approved version); true two-session concurrent first saves.

### Existing assertions changed on purpose (nothing was loosened silently)

| Suite | Change | Why |
|---|---|---|
| 01 | stand-ins conditional; replay list ends with the native migration | baseline provides the real RPCs; replay must end in the final state |
| 02 (E3) | `NO_SOURCE` → `NOT_STARTED`; blockers `COMPOSITION_NOT_ENTERED` present, `SOURCE_RESOLUTION_MISSING`/`COMPOSITION_SOURCE_MISSING` absent | source no longer a precondition |
| 03 | next action `ENTER_PRODUCT_INFORMATION`; bulk: 313 now eligible (3 created), no line seeding (`line_review` 0), composition `NOT_STARTED` | bulk no longer source-gated nor seeds membership from imports |
| 09 | bulk race counts workflow rows, not seeded lines | same |
| 11 | blocker `COMPOSITION_NOT_ENTERED` | vocabulary |
| 14 | "exactly the deployed set" → the 9 historical RPCs still present + exactly the new set | catalog now carries the production RPC surface plus the new RPCs |

## 6. Client integration contract (additive; for the UI branch, which stays independent)

* **Start of preparation:** call `rpc_eaushadhi_preparation_state_v1(product)` (read-only). `workflow.row_version` is `0` when no working rows exist; send that value as the expected version of the first write. Returns lines (origin, identity, status), revision state and `can` flags.
* **Add a line:** `rpc_eaushadhi_composition_line_save_v1(product, null, workflow_version, name, scientific, part, qty_text, qty_value, unit, reference, reason)`. **Edit:** pass `line_id` and the **line review's** `row_version` (reason required). Evidenced lines are replaced (response carries the new `line_id`). Errors: `40001 STALE_ROW_VERSION`, `23505 DUPLICATE_LINE`, `22023 INVALID_INPUT`, `55000 PRODUCT_NOT_IN_SCOPE|IDENTITY_CONFLICT|PORTAL_ENTRY_STARTED|FORMULATION_APPROVED`, `42501 RESPONSIBILITY_ROLE_REQUIRED`.
* **Remove:** `rpc_eaushadhi_composition_line_remove_v1`. **Pick identity:** `rpc_eaushadhi_line_identity_set_v1` (proposal; verification stays four-eyes). **Search/create identity:** `…_search_v1` (read-only), `…_create_v1` (TERMINOLOGY_EDITOR; returns existing on duplicate).
* **Revision:** Approver calls `rpc_eaushadhi_formulation_revision_open_v1`; the product shows `PENDING_VERIFICATION:COMPOSITION_REVISION_OPEN`; completion = reopen/edit/verify then the existing promote.
* **Roles:** `rpc_eaushadhi_my_roles_v1` adds `responsibility_enforced`, `is_administrator`, `is_*_editor`; `rpc_eaushadhi_role_grant_set_v1` / `rpc_eaushadhi_responsibility_enforcement_set_v1` for administration.
* **Readiness vocabulary:** `NO_SOURCE` → `NOT_STARTED`; blocker `COMPOSITION_NOT_ENTERED`; `SOURCE_RESOLUTION_MISSING`/`COMPOSITION_SOURCE_MISSING` removed; next action `PREPARE_SOURCE_DATA` → `ENTER_PRODUCT_INFORMATION`; `has_resolution`/`src_lines` deprecated.
* **Edge Functions:** byte verification needs DOCUMENT_EDITOR / QC_EDITOR once enforcement is on (403 `FORBIDDEN`).

## 7. PWA / Electron transition strategy

1. Deploy the migration (owner-controlled) with enforcement **off**: deployed PWA/Electron builds keep working — no RPC is dropped, signatures and ACLs are unchanged, the readiness view keeps its columns. A deployed client that does not know the new vocabulary shows unknown strings as plain text and treats `NOT_STARTED` as an unprepared state; the legacy Bulk-prepare button still works (it now creates working rows only and never seeds lines).
2. Ship the UI branch against the new RPCs (no Electron release is part of this work). Remove the Bulk-prepare button and the source-first copy in that branch, **after** the server is settled.
3. Assign responsibilities and switch enforcement on per `NATIVE_PREPARATION_ROLE_TRANSITION_20261223.md`.
4. Retire legacy paths (`rpc_eaushadhi_prepare_stage_rows_v1`, `worklist_v1`) only once no supported client calls them.

## 8. Open items / limits (stated, not hidden)

* Edge Function changes and the migration are not deployed; role assignment not done.
* `worklist_v1` (legacy review client) and the two deprecated readiness columns remain until the client is retired.
* Backfill is a service-role procedure (no employee-facing import, scheduler or Sheets sync). A real backfill run needs the owner's go-ahead and, per product, a dry run first.
* Product 262 was **not** altered; its workflow (`VERIFIED/PORTAL_VERIFIED`, row_version 11, 3 lines, 1 approved version) cannot open a revision because portal entry has started, and its execution restrictions are untouched. A production dry-run of the migration against a copy of production data was not possible without a paid branch (parked by the owner).

## 9. CI evidence (GitHub Actions, workflow `e-Aushadhi server regression (isolated PostgreSQL 16 and 17)`, `workflow_dispatch`)

**Tested commit: `bdabd5c457e8996e606a51d99785249998e3f3a9`** — run **51495457328** — <https://github.com/Brahmadathanu/sasv-workspace-dev/actions/runs/51495457328> — conclusion **success**. The final head differs from the tested commit only by this receipt (documentation; the workflow's path filter does not cover `docs/`).

| | PostgreSQL 16.16 (job 159141188420) | PostgreSQL 17.12 (job 159141188817) |
|---|---|---|
| Runner-safety + support-doc verifier tests (Linux, `node --test`) | 24 tests, 24 pass, 0 fail, 0 skipped | 24 tests, 24 pass, 0 fail, 0 skipped |
| Pre-gates (historical SQL parity / path allow-list / no existing migration edited) | pass / pass / pass (16/16 historical files byte-identical) | pass / pass / pass |
| Full regression | 28 steps, **671 assertions, 0 failures** | 28 steps, **671 assertions, 0 failures** |
| Data preservation | PASS: 24 pre-existing tables unchanged row by row; 11/11 existing source lines `IMPORT`; 0 responsibility grants created; enforcement off | identical |

Job URLs: `…/runs/51495457328/job/159141188420` (PG16), `…/runs/51495457328/job/159141188817` (PG17). Local PostgreSQL 19.0 also passes the identical 671 assertions.

Earlier runs on this branch, reported rather than hidden:
* Run 51492990721 (head `46b43394`): **failed on both versions at the first step** — the Linux runner-safety test hard-coded the runner's step count (21; the runner now has 27). A genuine test-maintenance defect, corrected (count updated to the real number of steps; no assertion weakened); the regression itself had not started.
* Run 51495146742 (head `18499d03`): PG16 and PG17 passed everything through suite 20; **suite 21 failed on PG16** because PostgreSQL 16 reports a RESTRICT refusal as SQLSTATE 23503 while PostgreSQL 19 reports 23001. The suite-21 assertions now require the named `eaushadhi_line_review_source_composition_line_id_fkey` constraint in the message regardless of SQLSTATE (still strictly proving the refusal). Not an implementation defect.

Limitations: CI uses the reduced fixture catalog plus the production-derived baseline (not a copy of production data); the migration itself has not been executed against production or a production copy (paid branch parked by the owner); Edge Functions and the migration are not deployed.

## 10. Findings from the first receipt review — evidence-backed conclusions

**1. `ON DELETE CASCADE` between `source_import` and `source_composition_line`.** Production's foreign keys were re-read (SELECT-only): every dependant of a source line is protected — `eaushadhi_line_review`, `formulation_line_evidence` and `reconciliation_issue` are `RESTRICT`; `source_line_resolution` and `eaushadhi_composition_run` are `NO ACTION`. The cascade therefore only ever removes lines that are not members of any working composition, not evidence, not resolved and not in an issue. Where an import's line is evidence of an approved/retired formulation, the new evidence trigger refuses first (`EVIDENCE_IMMUTABLE`). Suite 21 mirrors the production key set and proves, for an approved formulation's evidence, unapproved working members and backfilled working members, that deleting the import is refused and **nothing changes** (row counts of lines, members, evidence, formulation lines and imports identical before/after), that a direct delete of a protected line is refused, and that a genuinely dependant-free import can still be deleted. *Conclusion: protected; no schema change needed; the cascade is deliberately left as production has it.* One residual to know: a line that was removed from a working composition (kept as `REJECTED` history, no member row) has no dependant and disappears with its import; that history is also summarised in the audit trail.

**2. Legacy source-dependent worklist.** Read from production: `rpc_eaushadhi_worklist_v1` is the legacy review client's queue (`public/shared/js/eaushadhi-review-api.js`); it derived "has source" only from a verified source resolution or an import-linked line, so a natively prepared product was shown as *No sheet data / NEEDS_DATA*. The migration now changes that single expression (a product with a workflow row or any working member counts as having data). Suite 21 proves a natively prepared product is no longer labelled "no data". The function, its signature and its columns are otherwise unchanged. *Retirement plan:* keep it for as long as the legacy review client is deployed; retire it (with `rpc_eaushadhi_prepare_stage_rows_v1`) in the cleanup that follows the UI branch, once the client no longer calls either — the programme client already reads the readiness view. Its user-facing texts ("Add sheet data") are client-side wording and belong to that cleanup.

**3. Enforcement switch and storage permissions.** The switch is `rpc_eaushadhi_responsibility_enforcement_set_v1`: ADMINISTRATOR only, reason ≥ 10 characters, refused until all five editor roles and APPROVER have a holder, audited; the table itself has no client privileges (suite 18 proves an approver who is not an administrator, a Product Details editor and a direct `UPDATE` are all refused, and the switch stays on). `ADMINISTRATOR` can be created only through owner-approved service-role SQL and can neither be granted nor revoked through any RPC. **Storage was too coarse** in the first receipt (DOCUMENT_EDITOR *or* QC_EDITOR could write any evidence object). Changed: the policy helper now takes the object name — `qc-test-report/…` requires QC_EDITOR, every other evidence object requires DOCUMENT_EDITOR; suite 18 proves a document editor cannot write a QC report path, a QC editor cannot write a supporting-document path, and a composition-only editor neither. Existing protections (the QC-report path lock for registered reports) are unchanged because the new term is ANDed with them.

**4. Backfill coverage.** Covered with existing structures: working composition and Product Details (dossier text fields). The remaining classes have no existing structured pre-population source and each already has a governed path, so no further backfill was added: *classification and pharmacological actions* are reviewer selections of portal options/terms entered through the existing save RPCs (first-save convention now supported; the registry's `product_therapeutic_indication` is not wired into any action row today); *QC values* must never be invented and need a laboratory report bound as evidence; *documents* must pass byte verification through `register_supporting_document_v1` and the verifier Edge Function, which a bulk write would bypass. If the owner names a trustworthy source for classification/actions, the same `regulatory.eaushadhi_backfill_*` pattern (dry run, fill-gaps-only, conflicts reported, audited) extends to it without schema change.

**5. Accidentally opened revision.** Added `rpc_eaushadhi_formulation_revision_cancel_v1(product, expected_workflow_version, reason)`: APPROVER only, stale-version safe, refused (`REVISION_HAS_WORKING_CHANGES`) once any working line was added, replaced or removed relative to the approved version's evidence, otherwise it deletes only the empty working-draft version, leaves the approved version and all evidence byte-identical (suite 20 compares fingerprints), keeps the product `IN_REVIEW` so it must be re-verified by the normal four-eyes path before execution (it never restores `VERIFIED` automatically), keeps portal entry disabled for the owner to re-enable, and writes an audit event. A revision with real working changes is completed by re-verification and promotion as before.
