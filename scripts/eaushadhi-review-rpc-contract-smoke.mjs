/**
 * e-Aushadhi Review & Control — static RPC / safety contract smoke.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

let failed = 0;

function assert(cond, msg) {
  if (!cond) {
    failed += 1;
    console.error("FAIL", msg);
  } else {
    console.log("OK", msg);
  }
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const apiSrc = readFileSync(join(root, "public/shared/js/eaushadhi-review-api.js"), "utf8");
const helpersSrc = readFileSync(join(root, "public/shared/js/eaushadhi-review-helpers.js"), "utf8");
const controlSrc = readFileSync(join(root, "public/shared/js/eaushadhi-review-control.js"), "utf8");
const htmlSrc = readFileSync(join(root, "public/shared/e-aushadhi-review-control.html"), "utf8");
const cssSrc = readFileSync(join(root, "public/shared/css/sasv-eaushadhi-review.css"), "utf8");
const workerClientSrc = readFileSync(join(root, "public/shared/js/eaushadhi-review-worker-client.js"), "utf8");
const indexSrc = readFileSync(join(root, "index.html"), "utf8");
const combined = `${apiSrc}\n${helpersSrc}\n${controlSrc}\n${htmlSrc}`;

const requiredRpcs = [
  "rpc_eaushadhi_product_queue",
  "rpc_eaushadhi_review_queue",
  "rpc_eaushadhi_portal_options",
  "rpc_eaushadhi_permission_purpose_options",
  "rpc_eaushadhi_save_line_review",
  "rpc_eaushadhi_product_review_get",
  "rpc_eaushadhi_stage_review_state_v1",
  "rpc_eaushadhi_product_review_save",
  "rpc_eaushadhi_pharmacological_action_options",
  "rpc_eaushadhi_product_actions_get",
  "rpc_eaushadhi_product_actions_save",
  "rpc_eaushadhi_product_evidence_status",
  "rpc_eaushadhi_product_issues",
  "rpc_eaushadhi_promote_verified_formulation",
  "rpc_eaushadhi_verify_product",
  "rpc_eaushadhi_source_issue_context",
  "rpc_eaushadhi_resolve_source_issue",
  "rpc_eaushadhi_correct_working_source_line",
  "rpc_eaushadhi_reopen_line_review",
  "rpc_eaushadhi_post_entry_reconcile_line_ingredient_form",
  "rpc_eaushadhi_reopen_product_review",
  "rpc_eaushadhi_reopen_product_actions",
  "rpc_eaushadhi_reopen_product_classification",
  "rpc_eaushadhi_product_classification_review_get",
  "rpc_eaushadhi_product_classification_review_save",
  "rpc_eaushadhi_product_classification_options",
  "rpc_eaushadhi_approved_product_copy_get",
  "rpc_eaushadhi_register_approved_product_copy",
  "rpc_eaushadhi_document_upload_contract",
  "rpc_eaushadhi_worker_preflight",
  "rpc_eaushadhi_worker_payload_get",
  "rpc_eaushadhi_worker_content_get",
  "rpc_eaushadhi_product_dossier_portal_fields_get",
  "rpc_eaushadhi_product_dossier_portal_fields_save",
  "rpc_eaushadhi_product_portal_text_get",
  "rpc_eaushadhi_product_portal_text_save",
  "rpc_eaushadhi_reference_mapping_get",
  "rpc_eaushadhi_reference_mapping_verify",
  "rpc_eaushadhi_reference_dictionary_get",
  "rpc_eaushadhi_reference_alias_candidates",
  "rpc_eaushadhi_reference_alias_draft_create",
  "rpc_eaushadhi_reference_alias_verify",
  "rpc_eaushadhi_reference_work_options",
  "rpc_eaushadhi_reference_work_create",
  "rpc_eaushadhi_reference_portal_mapping_draft_create",
];

for (const name of requiredRpcs) {
  assert(apiSrc.includes(`"${name}"`), `adapter calls ${name}`);
}

assert(
  !apiSrc.includes("rpc_eaushadhi_worker_run_rebase_portal_projection"),
  "renderer API does not call rebase RPC",
);
assert(
  !apiSrc.includes("rpc_eaushadhi_worker_mark_save_ambiguous"),
  "renderer API does not call SAVE_AMBIGUOUS marker RPC",
);
assert(
  !apiSrc.includes("rpc_eaushadhi_worker_payload_get_legacy_v1") &&
    !apiSrc.includes("rpc_eaushadhi_verify_product_legacy_v1"),
  "renderer API does not call sealed legacy payload/verify RPCs",
);

assert(
  apiSrc.includes("p_product_id: id") &&
    apiSrc.includes("rpc_eaushadhi_review_queue") &&
    apiSrc.includes("p_product_id is required"),
  "review queue requires p_product_id",
);

const saveLineArgs = [
  "p_source_composition_line_id",
  "p_expected_row_version",
  "p_ingredient_type_option_id",
  "p_ingredient_form_option_id",
  "p_part_used_option_id",
  "p_measurement_option_id",
  "p_verify",
  "p_review_notes",
];
for (const arg of saveLineArgs) {
  assert(apiSrc.includes(`${arg}:`), `save_line_review arg ${arg}`);
}

const reviewSaveArgs = [
  "p_product_id",
  "p_expected_row_version",
  "p_permission_purpose_term_id",
  "p_composition_title",
  "p_diseases_conditions_text",
  "p_contains_bhang",
  "p_contains_opium",
  "p_contains_other_narcotic",
  "p_contains_schedule_e1",
  "p_contains_self_generated_alcohol",
  "p_review_notes",
  "p_verify",
];
for (const arg of reviewSaveArgs) {
  assert(apiSrc.includes(`${arg}:`), `product_review_save arg ${arg}`);
}

const dossierPortalSaveArgs = [
  "p_product_id",
  "p_expected_row_version",
  "p_remarks",
  "p_portal_shelfmonth_route",
];
for (const arg of dossierPortalSaveArgs) {
  assert(apiSrc.includes(`${arg}:`), `dossier portal fields save arg ${arg}`);
}
assert(apiSrc.includes("fetchProductDossierPortalFields"), "dossier portal fields fetch wrapper exists");
assert(apiSrc.includes("saveProductDossierPortalFields"), "dossier portal fields save wrapper exists");
assert(controlSrc.includes("fldPortalRemarks"), "Review UI exposes Portal Remarks");
assert(controlSrc.includes("fldPortalShelfmonthRoute"), "Review UI exposes Shelf-life Route");
assert(helpersSrc.includes("RegularAsPerClause"), "helpers lock shelfmonth enum values");

assert(apiSrc.includes("p_expected_workflow_row_version:"), "actions/promote use workflow row version");
assert(apiSrc.includes("p_actions:"), "actions save uses p_actions");
assert(apiSrc.includes("p_approval_notes:"), "promote uses p_approval_notes");
assert(apiSrc.includes("p_notes:"), "verify product uses p_notes");
assert(apiSrc.includes("p_confirm_current_identity:"), "source resolve uses p_confirm_current_identity");
assert(apiSrc.includes("p_expected_resolution_id:"), "source resolve uses p_expected_resolution_id");
assert(apiSrc.includes("p_part_used_term_id:"), "source resolve uses p_part_used_term_id");
assert(apiSrc.includes("p_resolution_notes:"), "source resolve uses p_resolution_notes");
assert(apiSrc.includes("p_raw_ingredient_name:"), "source correct uses p_raw_ingredient_name");
assert(apiSrc.includes("p_raw_scientific_name:"), "source correct uses p_raw_scientific_name");
assert(apiSrc.includes("p_raw_part_used:"), "source correct uses p_raw_part_used");
assert(apiSrc.includes("p_raw_quantity_text:"), "source correct uses p_raw_quantity_text");
assert(apiSrc.includes("p_raw_quantity_value:"), "source correct uses p_raw_quantity_value");
assert(apiSrc.includes("p_raw_unit_text:"), "source correct uses p_raw_unit_text");
assert(apiSrc.includes("p_correction_reason:"), "source correct uses p_correction_reason");
assert(apiSrc.includes("p_reason:"), "reopen RPCs use p_reason");
assert(apiSrc.includes("reopenProductClassification"), "classification reopen wrapper exists");
assert(
  /rpc_eaushadhi_reopen_product_classification[\s\S]*p_reason/.test(apiSrc),
  "classification reopen passes p_reason to server",
);
assert(apiSrc.includes("p_subtype_mode:"), "classification save uses p_subtype_mode");
assert(apiSrc.includes("p_product_type_option_id:"), "classification save uses type option id");
assert(apiSrc.includes("p_product_category_option_id:"), "classification save uses category option id");
assert(apiSrc.includes("p_product_subtype_option_id:"), "classification save uses subtype option id");
assert(apiSrc.includes('p_verify: verify === true'), "classification/ordinary saves use p_verify");
assert(apiSrc.includes("fetchProductClassificationOptions"), "classification options wrapper exists");
assert(
  !apiSrc.includes('fetchPortalOptions("PRODUCT_TYPE")') &&
    !apiSrc.includes('fetchPortalOptions("PRODUCT_CATEGORY")') &&
    !apiSrc.includes('fetchPortalOptions("PRODUCT_SUBTYPE")'),
  "generic portal_options is not used for classification domains",
);
assert(controlSrc.includes("function syncClassificationVerifyUi"), "classification verify UI sync exists");
assert(
  controlSrc.includes('if (id === "classificationAutosave") syncClassificationVerifyUi()'),
  "patchAutosaveEl classification path invokes classification verify sync",
);
assert(
  controlSrc.includes("syncClassificationVerifyUi();"),
  "classification draft sync refreshes Verify without full navigation",
);
assert(
  /const classDisable = classLocked\s*\?\s*' disabled aria-disabled="true" data-force-disabled="true"'\s*:\s*""/.test(
    controlSrc,
  ),
  "only VERIFIED globally locks classification fields with force-disabled",
);
assert(
  !/classDisable = classLocked \|\|/.test(controlSrc),
  "editable BLANK does not disable Product Type via global classDisable",
);
assert(
  !/childDisable \|\| resolveClassificationSubtypeMode\(classDraft\) === "BLANK"/.test(controlSrc),
  "editable BLANK does not disable Category/Sub Type via BLANK special-case",
);
assert(
  /classificationSubtypeOptionHtml[\s\S]*Not yet resolved[\s\S]*fill-eligible/.test(controlSrc) ||
    (controlSrc.includes("classificationSubtypeOptionHtml") &&
      controlSrc.includes('emptyLabel: "Not yet resolved"') &&
      !/if \(mode === "BLANK"\) \{\s*return `<option value="" selected>Not yet resolved<\/option>`/.test(
        controlSrc,
      )),
  "editable BLANK renders Sub Type as safely unresolved/correctable",
);
assert(
  controlSrc.includes("preserveBlank: false"),
  "form sync recovers BLANK to UNRESOLVED/OPTION",
);
assert(helpersSrc.includes('saveStatus === "saving"'), "saving status gates classification Verify");
assert(controlSrc.includes("Regulatory purpose"), "existing Product Details section retained");
assert(controlSrc.includes('id="btnVerifyClassification"') && controlSrc.includes(">Approve</button>"), "classification approval action exists");
assert(controlSrc.includes("Reopen Portal Classification"), "Reopen action exists");
assert(controlSrc.includes("openReopen(\"classification\""), "classification uses reopen modal");
assert(helpersSrc.includes("preEntryReopenAvailability"), "shared pre-entry reopen availability helper exists");
assert(
  helpersSrc.includes("Boolean(rawEntryStatus)") && helpersSrc.includes('normalizeEntryStatus(rawEntryStatus) === "NOT_STARTED"'),
  "pre-entry reopen requires explicit nonblank NOT_STARTED lifecycle evidence",
);
assert(controlSrc.includes("currentPreEntryReopenAvailability"), "controller centralizes pre-entry reopen authority");
for (const kind of ["line", "details", "classification", "actions"]) {
  assert(controlSrc.includes(`kind: "${kind}"`), `${kind} reopen uses shared lifecycle renderer`);
}
assert(
  controlSrc.includes('disabled aria-disabled="true" data-force-disabled="true"'),
  "post-entry reopen buttons remain visible with native disabled semantics",
);
assert(
  helpersSrc.includes("Portal entry status is unavailable. This pre-entry correction action cannot be used.") &&
    controlSrc.includes("escapeHtml(availability.reason)"),
  "missing lifecycle evidence has a bounded disabled reason",
);
assert(
  /function openReopen[\s\S]*currentPreEntryReopenAvailability\(kind, lineId\)[\s\S]*if \(!availability\.enabled\)[\s\S]*return false/.test(controlSrc),
  "openReopen blocks stale or direct post-entry invocation",
);
assert(
  /async function submitReopen[\s\S]*currentPreEntryReopenAvailability\(kind, lineId\)[\s\S]*if \(!availability\.enabled\)[\s\S]*return;[\s\S]*await runMutation/.test(controlSrc),
  "submitReopen rechecks lifecycle before any reopen RPC",
);
assert(
  controlSrc.includes('normalizeEntryStatus(editingEntryStatus()) === "NOT_STARTED"'),
  "existing portalFieldsEditable NOT_STARTED gate remains",
);
assert(helpersSrc.includes("POST_ENTRY_COMPOSITION_RECONCILIATION_V1_PRODUCT_ID = 262"), "post-entry reconciliation mirrors Product 262-only server scope");
assert(helpersSrc.includes("postEntryIngredientFormReconcileAvailability"), "post-entry reconciliation uses a pure availability helper");
assert(helpersSrc.includes("canSubmitPostEntryIngredientFormReconcile"), "post-entry reconciliation uses a pure confirmation helper");
const ingredientFilterStart = helpersSrc.indexOf("function isEligibleIngredientFormReconcileOption");
const ingredientFilterEnd = helpersSrc.indexOf("\nexport function ", ingredientFilterStart + 1);
const ingredientFilterSrc = helpersSrc.slice(ingredientFilterStart, ingredientFilterEnd);
assert(ingredientFilterSrc.includes('=== "INGREDIENT_FORM"'), "reconciliation option filter requires INGREDIENT_FORM domain");
assert(ingredientFilterSrc.includes("option.is_active === true"), "reconciliation option filter requires active option");
assert(ingredientFilterSrc.includes('externalId !== "-1"'), "reconciliation option filter rejects external -1");
assert(!ingredientFilterSrc.includes("fill_eligible"), "reconciliation option filter has no fill_eligible dependency");
assert(
  /reconcilePostEntryLineIngredientForm[\s\S]*rpc_eaushadhi_post_entry_reconcile_line_ingredient_form[\s\S]*p_source_composition_line_id:[\s\S]*p_expected_line_row_version:[\s\S]*p_expected_workflow_row_version:[\s\S]*p_ingredient_form_option_id:[\s\S]*p_reason:/.test(apiSrc),
  "post-entry reconciliation wrapper sends the exact bounded RPC arguments",
);
assert(controlSrc.includes("postEntryReconcile:"), "post-entry reconciliation has dedicated state");
assert(!/state\.reopen[\s\S]{0,120}reconcilePostEntryLineIngredientForm/.test(controlSrc), "post-entry reconciliation does not overload reopen state");
assert(htmlSrc.includes('id="postEntryReconcileDialog"') && htmlSrc.includes("Reconcile post-entry Ingredient Form"), "dedicated reconciliation modal shell exists");
assert(controlSrc.includes('data-line-reconcile="${escapeHtml(lineId)}"'), "eligible Composition line renders Reconcile mapping action");
assert(controlSrc.includes("currentPostEntryIngredientFormReconcile(lineId)"), "modal-open path resolves current reconciliation authority");
assert(/async function submitPostEntryReconcile[\s\S]*currentPostEntryIngredientFormReconcile\(lineId\)[\s\S]*targetEligible[\s\S]*reconcilePostEntryLineIngredientForm/.test(controlSrc), "submit reruns lifecycle and eligible-target authority before RPC");
assert(/reconcilePostEntryLineIngredientForm\(\{[\s\S]*sourceCompositionLineId: authority\.line\.source_composition_line_id[\s\S]*expectedLineRowVersion: authority\.draft\.rowVersion[\s\S]*expectedWorkflowRowVersion: state\.queueRow\.workflow_row_version/.test(controlSrc), "submit uses current line and workflow versions");
assert(controlSrc.includes('focusControl: "reconcile"'), "success restores focus to reconciled line action");
assert(controlSrc.includes("Post-entry reconciliation updates the governed Composition mapping only. It does not modify the e-Aushadhi portal."), "modal explicitly denies portal mutation");
assert(!/SaveCompositionData|AddCompositionData|DeleteCompositionData|GetCompositionDataUpdate/.test(apiSrc + helpersSrc), "client reconciliation adds no native Composition mutation surface");
assert(controlSrc.includes("queueClassificationAutosave(true)"), "dropdown edits trigger immediate autosave");
assert(controlSrc.includes("queueClassificationAutosave(false)"), "notes use debounced autosave");
assert(controlSrc.includes("persistClassification(false)"), "ordinary dropdown edit saves with p_verify=false");
assert(controlSrc.includes("persistClassification(true)"), "Verify calls classification save with p_verify=true");
assert(controlSrc.includes('scope === "classification"'), "stale row_version visible/reload for classification");
assert(controlSrc.includes("reloadSelected({ preserveDrafts: false })"), "stale classification reloads workspace");
assert(controlSrc.includes("handleClassificationTypeChange"), "Type change reloads Category/Sub Type scope");
assert(controlSrc.includes("clearIncompatibleClassificationChildren"), "incompatible children cleared on Type change");
assert(controlSrc.includes("CLASSIFICATION_SUBTYPE_INDEPENDENCE_NOTE"), "Kuzhambu independence note rendered");
assert(controlSrc.includes("is_ready_for_entry === true"), "readiness remains server-owned");
assert(
  readFileSync(new URL("../public/shared/js/eaushadhi-programme-workspace.js", import.meta.url), "utf8").includes('"Portal Classification"'),
  "Overview shows the Portal Classification status",
);
assert(!controlSrc.includes("classification_review_complete") || controlSrc.includes("is_ready_for_entry"), "READY not invented client-side from classification alone");
assert(!/rpc_eaushadhi_worker_/.test(controlSrc.match(/persistClassification[\s\S]*?^async function/m)?.[0] || ""), "classification path has no worker calls");
assert(!/mark_submitted|Submit QC|portal write/i.test(controlSrc.slice(controlSrc.indexOf("persistClassification"), controlSrc.indexOf("persistClassification") + 800)), "no Submit/QC in classification persist");
assert(helpersSrc.includes("neverMapInternalDosageToPortalSubtype"), "helper blocks Kuzhambu auto-map");
assert(helpersSrc.includes("selectableClassificationOptions"), "fill_eligible filtering helper exists");
assert(apiSrc.includes("classification,"), "workspace loads classification payload");
assert(controlSrc.includes("Pharmacological"), "Actions unaffected");
assert(controlSrc.includes("Composition"), "Composition tab retained");
assert(!controlSrc.includes("fetchWorkerMarkSubmitted"), "no Submit wrapper usage");
assert(!/Enter Product/.test(controlSrc), "UI does not expose Enter Product");
assert(apiSrc.includes("p_storage_bucket:"), "copy register uses p_storage_bucket");
assert(apiSrc.includes("p_storage_path:"), "copy register uses p_storage_path");
assert(apiSrc.includes("p_original_file_name:"), "copy register uses p_original_file_name");
assert(apiSrc.includes("p_mime_type:"), "copy register uses p_mime_type");
assert(apiSrc.includes("p_file_size_bytes:"), "copy register uses p_file_size_bytes");
assert(apiSrc.includes("p_content_sha256:"), "copy register uses p_content_sha256");
assert(apiSrc.includes("fetchDocumentUploadContract"), "document contract wrapper exists");
assert(apiSrc.includes("p_document_purpose:"), "document contract uses p_document_purpose");
assert(apiSrc.includes("p_extension:"), "document contract uses p_extension");
assert(controlSrc.includes("DOCUMENT_PURPOSE.APPROVED_PRODUCT_COPY"), "legacy document contract (pre-migration server only) requests Approved Product Copy");
assert(helpersSrc.includes("eaushadhi-evidence"), "private evidence bucket is used");
assert(controlSrc.includes("expected_storage_path"), "governed upload uses server storage path");
assert(controlSrc.includes("evidenceFileTypeMatchesExtension"), "controller requires MIME/extension coherence");
assert(controlSrc.includes("EVIDENCE_MIME_EXTENSION_MISMATCH_COPY"), "MIME/extension mismatch copy is shown");
assert(helpersSrc.includes("evidenceFileTypeMatchesExtension"), "MIME/extension helper exists");
assert(!controlSrc.includes("buildApprovedProductCopyPath"), "controller no longer uses legacy token path");
assert(!/version_no\s*\+|parseInt\([^)]*V0|replace\(["']V01/.test(controlSrc), "no client-side version arithmetic");
assert(controlSrc.includes("btnCopyExpectedFileName"), "expected filename Copy action exists");
assert(controlSrc.includes("navigator.clipboard.writeText"), "clipboard uses writeText when available");
assert(controlSrc.includes("document.execCommand(\"copy\")"), "clipboard has a safe fallback");
assert(controlSrc.includes("reloadSelected()"), "successful copy registration reloads workspace");
assert(controlSrc.includes("promoteNotesOrigin"), "promotion notes origin is tracked");
assert(controlSrc.includes("CANONICAL_PROMOTE_NOTES"), "canonical promotion notes are used");
assert(controlSrc.includes("state.promoteNotesOrigin = \"unset\""), "product switch resets promotion notes origin");
assert(helpersSrc.includes("Pharmacological Action review") === false, "promotion default does not claim pharmacological-action review");
assert(controlSrc.includes("verifyNotesOrigin"), "verification notes origin is tracked");
assert(controlSrc.includes("CANONICAL_VERIFY_NOTES"), "canonical verification notes are used");
assert(controlSrc.includes("state.verifyNotesOrigin = \"unset\""), "product switch resets verification notes origin");
assert(
  controlSrc.includes(
    'showVerify = normalizeReviewStatus(review.review_status ?? row.review_status) !== "VERIFIED"',
  ),
  "Verify Product controls hide when overall review_status is VERIFIED",
);
assert(!controlSrc.includes("showVerify = ready !== true"), "Verify Product visibility is not derived from is_ready_for_entry");
{
  const start = controlSrc.indexOf("function applyVerifyNotesIfNeeded");
  const end = controlSrc.indexOf("\nfunction ", start + 1);
  const fn = controlSrc.slice(start, end === -1 ? undefined : end);
  assert(!fn.includes("is_ready_for_entry"), "verify notes default does not use READY");
  assert(fn.includes('=== "VERIFIED"'), "already verified uses overall review_status VERIFIED");
}
{
  const start = helpersSrc.indexOf("export function canVerifyProductWorkflow");
  const end = helpersSrc.indexOf("\nexport function ", start + 1);
  const fn = helpersSrc.slice(start, end === -1 ? undefined : end);
  assert(fn.includes("dossierReady"), "product verify eligibility requires dossier_ready");
  assert(fn.includes("entryStatus"), "product verify eligibility requires entry_status");
  assert(fn.includes("reviewStatus"), "product verify eligibility requires review_status");
}
{
  const renderStart = controlSrc.indexOf("function renderEvidence()");
  const renderEnd = controlSrc.indexOf("\nfunction ", renderStart + 1);
  const renderFn = controlSrc.slice(renderStart, renderEnd === -1 ? undefined : renderEnd);
  assert(renderFn.includes("eaExpectedFileName"), "expected filename is always rendered in Evidence");
  assert(!renderFn.includes("composition_review_complete"), "expected filename is not gated on composition status");
  assert(!renderFn.includes("is_ready_for_entry"), "expected filename is not gated on READY status");
  assert(!renderFn.includes("review_status"), "expected filename is not gated on product details status");
  const copyHeadAt = renderFn.indexOf("ea-copy-head");
  const copySubAt = renderFn.indexOf("ea-copy-sub");
  const expectedAt = renderFn.indexOf("ea-expected-file");
  const contractErrorAt = renderFn.indexOf("copyContractError");
  const pickErrorAt = renderFn.indexOf("pick?.error");
  const fileInputAt = renderFn.indexOf('id="fldCopyFile"');
  assert(copyHeadAt !== -1 && copySubAt !== -1 && expectedAt !== -1, "copy card has heading, subline, and expected filename");
  assert(copyHeadAt < copySubAt, "Approved Product Copy heading markup occurs before copy subline");
  assert(copySubAt < expectedAt, "dynamic copy subline occurs before Expected Filename");
  assert(copyHeadAt < expectedAt, "Approved Product Copy heading markup occurs before Expected Filename markup");
  assert(renderFn.includes("copyCardSubline"), "dynamic ea-copy-sub remains");
  assert(renderFn.includes("btnCopyExpectedFileName"), "Copy expected filename button remains in Evidence card");
  assert(renderFn.includes("copyCardActions"), "Choose file / Replace / Open actions remain in Evidence card");
  assert(fileInputAt > expectedAt, "hidden native file input remains after the filename section");
  assert(pickErrorAt !== -1 && pickErrorAt < expectedAt, "selected-file validation stays with the heading/subline section");
  assert(contractErrorAt !== -1 && contractErrorAt > expectedAt, "filename-contract error stays with Expected Filename");
}
{
  const start = helpersSrc.indexOf("export function governedCopyUploadReady");
  const end = helpersSrc.indexOf("\nexport function ", start + 1);
  const fn = helpersSrc.slice(start, end === -1 ? undefined : end);
  assert(!fn.includes("review_status"), "governed upload is independent of other review statuses");
  assert(!fn.includes("is_ready_for_entry"), "governed upload is independent of READY status");
}
assert(controlSrc.includes('id="btnChooseCopy"'), "copy picker uses a labeled module button");
assert(controlSrc.includes("ea-copy-head"), "copy card uses a compact header row");
assert(controlSrc.includes('id="fldCopyFile"') && controlSrc.includes("ea-copy-file"), "native file input stays hidden");
assert(!controlSrc.includes("<label for=\"fldCopyFile\">"), "native Choose file label is not used");
assert(cssSrc.includes(".ea-copy-file"), "copy file input is visually hidden");
assert(cssSrc.includes(".evidence-card > .status-chip"), "evidence status chips are scoped to hug content");
assert(cssSrc.includes(".readiness-chip > .status-chip"), "readiness chips are scoped to hug content");
assert(apiSrc.includes("fetchDocumentUploadContract"), "workspace load requests the document contract");
assert(
  /export async function loadProductWorkspace[\s\S]*fetchDocumentUploadContract[\s\S]*review_status/.test(apiSrc) === false,
  "document contract fetch is not gated on review status",
);
assert(controlSrc.includes('data-line-verify') && controlSrc.includes(">Approve</button>"), "composition approval wording");
assert(controlSrc.includes("data-source-correct"), "correct source action exists");
assert(!/Save progress/.test(controlSrc + htmlSrc), "routine save progress button removed");
assert(!/Save as In Review/.test(controlSrc + htmlSrc), "routine save as in review buttons removed");
assert(
  controlSrc.includes("Approve reviewed lines") || htmlSrc.includes("Approve reviewed lines"),
  "approve reviewed lines action exists",
);
assert(controlSrc.includes("verifyReviewedConfirmLabel"), "verify reviewed confirm label helper is used");
assert(controlSrc.includes("canVerifyProductDetails"), "product details verify eligibility is used");
assert(controlSrc.includes("canVerifyCompositionLine"), "line verify eligibility is used");
assert(controlSrc.includes("canVerifyActionSet"), "actions verify eligibility is used");
assert(!/Verify \$\{eligible\} reviewed lines/.test(controlSrc), "zero-count verify label is not interpolated directly");

{
  // WP-07 UX-9: renderComposition() is now the table/modal shell; the line-card
  // markup (lifecycle lock, saveStatus, verify hint) lives in renderCompositionLegacy(),
  // which still feeds the line modal (see ux10 smoke check (c)).
  const renderStart = controlSrc.indexOf("function renderCompositionLegacy()");
  assert(renderStart !== -1, "line-card renderer exists");
  const renderEnd = controlSrc.indexOf("\nfunction ", renderStart + 1);
  const renderFn = controlSrc.slice(renderStart, renderEnd === -1 ? undefined : renderEnd);
  const declIdx = renderFn.indexOf("const saveStatus = state.lineSaveStatus.get(String(id))");
  const useIdx = renderFn.indexOf("lineVerifyPendingCopy");
  assert(declIdx !== -1 && useIdx !== -1 && declIdx < useIdx, "renderComposition declares saveStatus before first verify use");
  assert((renderFn.match(/const saveStatus =/g) || []).length === 1, "renderComposition has exactly one saveStatus declaration");
  assert(
    /const lockedControlAttrs = locked\s*\? ' disabled aria-disabled="true" data-force-disabled="true"'\s*: ""/.test(renderFn),
    "VERIFIED Composition controls have persistent lifecycle lock attributes",
  );
  assert(
    /<select[^>]*data-draft-key="\$\{escapeHtml\(spec\.draftKey\)\}"\$\{lockedControlAttrs\}>/.test(renderFn),
    "all four governed Composition selects consume the persistent lifecycle lock",
  );
  for (const domain of ["INGREDIENT_TYPE", "INGREDIENT_FORM", "PART_USED", "MEASUREMENT_UNIT"]) {
    assert(renderFn.includes(`${domain}:`), `${domain} remains in the locked governed Composition field set`);
  }
  assert(
    /<(?:input|textarea)[^>]*data-draft-key="reviewNotes"[^>]*\$\{lockedControlAttrs\}/.test(renderFn)
      || /data-draft-key="reviewNotes"[^]*\$\{lockedControlAttrs\}/.test(renderFn),
    "VERIFIED Composition Notes consumes the persistent lifecycle lock",
  );
  assert(
    renderFn.includes('const locked = isVerifiedStatus(row.review_status)') &&
      renderFn.includes(': "";'),
    "IN_REVIEW rerender naturally omits lifecycle lock attributes",
  );
}
assert(
  /function applyPermissionUi\(\)[\s\S]*el\.disabled = !canWrite\(\) \|\| state\.busy \|\| el\.dataset\.forceDisabled === "true"/.test(controlSrc),
  "permission refresh preserves view-only, busy, and persistent force-disable authority",
);
{
  const changeStart = controlSrc.indexOf('$("tab-composition")?.addEventListener("change"');
  const inputStart = controlSrc.indexOf('$("tab-composition")?.addEventListener("input"', changeStart);
  const focusoutStart = controlSrc.indexOf('$("tab-composition")?.addEventListener("focusout"', inputStart);
  const clickStart = controlSrc.indexOf('$("tab-composition")?.addEventListener("click"', focusoutStart);
  const changeHandler = controlSrc.slice(changeStart, inputStart);
  const inputHandler = controlSrc.slice(inputStart, focusoutStart);
  const focusoutHandler = controlSrc.slice(focusoutStart, clickStart);
  const changeGuard = changeHandler.indexOf("if (!row || isVerifiedStatus(row.review_status))");
  assert(changeGuard !== -1, "Composition mapping change fails closed for VERIFIED or missing rows");
  assert(
    changeGuard < changeHandler.indexOf("draft[key] =") &&
      changeGuard < changeHandler.indexOf("resolveFieldProvenance") &&
      changeGuard < changeHandler.indexOf("queueLineAutosave") &&
      changeGuard < changeHandler.indexOf("syncLineVerifyUi"),
    "Composition mapping guard precedes draft, provenance, autosave, and verify-state mutation",
  );
  assert(
    (/normalizeReviewNotesForDisplay\(draft\.reviewNotes \|\| ""\)/.test(changeHandler)
      || changeHandler.includes('el.value = key === "reviewNotes" ? draft.reviewNotes || "" : draft[key] || "";'))
      && /if \(!row \|\| isVerifiedStatus\(row\.review_status\)\) \{[\s\S]*return;/.test(changeHandler),
    "rejected Composition mapping events restore the unchanged draft value",
  );
  const inputGuard = inputHandler.indexOf("if (!row || isVerifiedStatus(row.review_status))");
  assert(inputGuard !== -1, "Composition Notes input fails closed for VERIFIED or missing rows");
  assert(
    inputGuard < inputHandler.indexOf("draft.reviewNotes =") &&
      inputGuard < inputHandler.indexOf("queueLineAutosave"),
    "Composition Notes input guard precedes draft mutation and autosave",
  );
  assert(
    inputHandler.includes('if (draft) el.value = normalizeReviewNotesForDisplay(draft.reviewNotes || "");')
      || inputHandler.includes('if (draft) el.value = draft.reviewNotes || "";'),
    "rejected Composition Notes input restores the unchanged draft value",
  );
  const focusoutGuard = focusoutHandler.indexOf("if (!row || isVerifiedStatus(row.review_status)) return;");
  assert(focusoutGuard !== -1, "Composition Notes focusout fails closed for VERIFIED or missing rows");
  assert(
    focusoutGuard < focusoutHandler.indexOf("flushDebounced") &&
      focusoutGuard < focusoutHandler.indexOf("autosaveLine"),
    "Composition Notes focusout guard precedes autosave flush and execution",
  );
}
assert(
  controlSrc.includes("if (!verify && row && isVerifiedStatus(row.review_status)) return null;"),
  "persistLine retains its final VERIFIED ordinary-save guard",
);
assert(controlSrc.includes("data-bool-key=\"combinedRestricted\""), "restricted declarations use one combined control");
assert(controlSrc.includes("data-action-vocab-toggle"), "actions vocabulary is a multi-select checklist");
assert(!/\b46\b/.test(controlSrc), "pharmacological action terms are not hard-coded as 46");
assert(apiSrc.includes("rpc_eaushadhi_pharmacological_action_options"), "action vocabulary remains server-supplied");
assert(controlSrc.includes("registerApprovedProductCopy"), "copy registration is called after upload");
assert(
  controlSrc.includes("removeApprovedProductCopyObject(path)"),
  "registration failure still removes uploaded storage object",
);
assert(!helpersSrc.includes("buildApprovedProductCopyPath"), "legacy token path helper is removed");
assert(!helpersSrc.includes("sanitizeEvidenceFileName"), "obsolete filename sanitizer is removed");
assert(controlSrc.includes("createSignedUrl") || apiSrc.includes("createSignedUrl"), "private copy open uses signed URL");
assert(!/correctAll|correct all sources|auto.?correct/i.test(controlSrc), "no bulk/auto source correction");
const STOP_BROWSER_TOOLTIP =
  "Stop Browser — closes the dedicated browser; does not log out of e-Aushadhi.";
const QC_PREP_VERIFIED_NOTE = "Approved — editing is not available in C1.";
// Canonical Stop wording, the frozen C1 verified-state sentence, and the C1b
// checklist / defaults sentences intentionally use an em dash. Exclude those
// approved literals before scanning for other mojibake-prone punctuation.
const uiLiteralsWithoutCanonicalStop = [
  "C2 — Lab report PDF uploaded (PDF, ≤ 2 MB)",
  "B3 — Evidence governance accepted",
  "B4 — QC portal readiness confirmed",
  "Defaults filled — review every value before saving.",
  " — not done",
  "QC Register: ${qcPrepStatusText(state.qcPrepServer, state.qcPrepLoading)} — ${openChecks} form checks open. ${b1}. B2: Server byte check: ${byte}. B4 readiness: ${readinessLabel}.",
  "This marks the QC draft as source-verified against V${version} (SHA-256 ${model.sha12}…). Any later edit will require verifying again. Continue?",
  "${label}: Shown — ${shown}",
  "${label}: Not shown — note: ${shown}",
  "${text.slice(0, 60)}…",
  "Suggested — confirm against the PDF",
  "Reopened — verify again",
  // WP-07 UX-9 bulk source-reference flow: valid UTF-8 ellipsis in progress copy.
  "Loading source-reference options…",
  "Applying…",
  " · ",
].reduce(
  (text, literal) => text.split(literal).join(""),
  (controlSrc + htmlSrc).split(STOP_BROWSER_TOOLTIP).join("").split(QC_PREP_VERIFIED_NOTE).join(""),
);
assert(
  !/[·…←→↑↓—]/.test(uiLiteralsWithoutCanonicalStop) &&
    !/Â·|â€/.test(controlSrc + htmlSrc),
  "module-authored UI literals avoid mojibake-prone punctuation",
);
assert(controlSrc.includes("data-source-resolve"), "resolve source issue action exists");
assert(!/resolveAll|resolve all issues|auto.?resolve/i.test(controlSrc), "no bulk/auto source resolve");

assert(!/\.from\(\s*["']regulatory/i.test(combined), "no direct regulatory table access");
assert(!/playwright/i.test(combined), "no Playwright");
assert(!/playwright/i.test(workerClientSrc), "worker client has no Playwright");
assert(!/captcha/i.test(combined), "no CAPTCHA automation");
assert(!/sop-attachments|tally-raw/.test(combined), "no SOP/tally bucket reuse");
assert(htmlSrc.includes("ea-icon-search"), "inline SVG search icon exists");
assert(htmlSrc.includes('stroke="currentColor"'), "search SVG uses currentColor");
assert(htmlSrc.includes('aria-label="Clear search"'), "clear search is labelled");
assert(!/mask:\s*url\(/.test(cssSrc), "no CSS mask search icon");
assert(helpersSrc.includes("filterCompositionLines"), "composition filter helper exists");
assert(controlSrc.includes("nextRovingIndex"), "roving keyboard helper is used");
assert(controlSrc.includes("role=\"tab\""), "workflow stages are tabs");
assert(!/verify all|bulkVerify|bulk_verify|verifyAll/i.test(combined), "no bulk verify");
assert(apiSrc.includes("rpc_eaushadhi_register_approved_product_copy"), "approved copy registration RPC is retained");
assert(!/p_product_id:\s*null/.test(apiSrc), "review queue is never called with null product id");

assert(htmlSrc.includes("sasv-modal sasv-modal--lg"), "correct source uses canonical large modal");
assert(!/sourceCorrectDialog[\s\S]{0,80}style=/i.test(htmlSrc), "correct source has no inline modal width");
assert(
  !/--ea-modal-width|max-width:\s*520px|max-width:\s*480px/.test(cssSrc),
  "no obsolete e-Aushadhi custom modal width",
);
assert(cssSrc.includes("--sasv-text-sm"), "module CSS consumes --sasv-text-sm");
assert(cssSrc.includes("--sasv-text-xs"), "module CSS consumes --sasv-text-xs");
assert(cssSrc.includes("--sasv-text-lg"), "module CSS consumes --sasv-text-lg");
assert(cssSrc.includes("--sasv-font-sans"), "module CSS consumes --sasv-font-sans");
assert(cssSrc.includes("--sasv-control-md"), "module CSS consumes --sasv-control-md");
assert(cssSrc.includes("ea-identity-grid"), "correct source identity grid exists");
assert(cssSrc.includes("ea-quantity-grid"), "correct source quantity grid exists");
assert(controlSrc.includes("ea-callout"), "correct source intro uses callout");
assert(controlSrc.includes('srcCorrectIngredient")?.focus'), "source correct focuses first field");
assert(controlSrc.includes("userMessageForError"), "autosave uses public error messages");

assert(controlSrc.includes("module:e-aushadhi-automation"), "canonical permission target");
assert(controlSrc.includes("get_user_permissions"), "canonical permission RPC");
assert(controlSrc.includes("can_view === true"), "fail-closed strict can_view");
assert(htmlSrc.includes("id=\"workspaceTabs\""), "workspace tabs exist");
assert(htmlSrc.includes("Composition"), "composition tab copy");
assert(htmlSrc.includes('aria-label="Final approval and portal entry"') && !htmlSrc.includes("wf-tab-readiness"), "final approval sits on Overview, not on its own tab");
assert(htmlSrc.includes("ea-mode-programme") && controlSrc.includes('classList.toggle("ea-mode-queue"'), "programme boot mode class is present and the queue mode class is still applied by setAppMode");
assert(controlSrc.includes("ea-mode-product"), "product mode is applied in controller");
assert(controlSrc.includes("QUEUE_RENDER_CHUNK"), "progressive queue chunk is used");
assert(controlSrc.includes("renderedCount"), "queue view keeps renderedCount");
assert(helpersSrc.includes("nextRequiredAction"), "next required action helper exists");
assert(controlSrc.includes("data-provenance"), "composition provenance is labelled in markup");
assert(
  !/hasEaushadhiReview/.test(indexSrc),
  "e-Aushadhi Electron local fallback removed",
);
assert(
  indexSrc.includes("hasProductShelfLife"),
  "Product Shelf Life fallback remains",
);
assert(
  indexSrc.includes("hasStaffDirectory"),
  "Staff Directory fallback remains",
);
assert(controlSrc.includes("btnWorkerFoundation"), "Readiness has Foundation Check");
assert(controlSrc.includes("syncWorkerToolbarUi"), "worker toolbar has a canonical sync function");
assert(htmlSrc.includes('id="eaWorkerToolbar"'), "header contains the worker toolbar");
assert((htmlSrc.match(/id="btnWorkerConnect"/g) || []).length === 1, "exactly one Connect button");
assert((htmlSrc.match(/id="btnWorkerRecheckLogin"/g) || []).length === 1, "exactly one Recheck Login button");
assert(htmlSrc.includes(">Recheck Login<"), "Recheck Login copy is used");
assert((htmlSrc.match(/id="btnWorkerStop"/g) || []).length === 1, "exactly one Stop button");
assert(htmlSrc.includes(STOP_BROWSER_TOOLTIP), "Stop tooltip clarifies no portal logout");
assert(controlSrc.includes("does not log out of e-Aushadhi"), "controller keeps Stop no-logout wording");
assert((htmlSrc.match(/id="btnWorkerCapture"/g) || []).length === 1, "exactly one Capture button");
assert((htmlSrc.match(/id="btnWorkerOpenCapture"/g) || []).length === 1, "exactly one Open Capture Folder button");
assert((htmlSrc.match(/id="workerBrowserStatus"/g) || []).length === 1, "exactly one worker status node");
assert((htmlSrc.match(/id="btnWorkerMenuTrigger"/g) || []).length === 1, "exactly one compact worker trigger");
assert((htmlSrc.match(/id="eaWorkerMenu"/g) || []).length === 1, "exactly one worker overflow menu");
assert(!htmlSrc.includes("<span>Worker</span>"), "status is not the old two-column Worker chip");
assert(htmlSrc.includes("Browser:"), "status copy is compact Browser: label");
assert(!controlSrc.includes("Auth required"), "header does not invent Auth required");
assert(htmlSrc.includes('aria-haspopup="menu"'), "worker trigger exposes aria-haspopup=menu");
assert(htmlSrc.includes('aria-controls="eaWorkerMenu"'), "worker trigger points at the worker menu");
assert(htmlSrc.includes('aria-expanded="false"'), "worker trigger starts collapsed");
assert(htmlSrc.includes('role="menu"'), "overflow uses role=menu");
assert(htmlSrc.includes('role="menuitem"'), "overflow actions use menuitem semantics");
assert(
  htmlSrc.indexOf('id="eaWorkerMenu"') < htmlSrc.indexOf('id="btnWorkerCapture"') &&
    htmlSrc.indexOf('id="btnWorkerCapture"') < htmlSrc.indexOf('id="homeBtn"'),
  "Capture and Folder live in overflow before HOME",
);
assert(controlSrc.includes("isConnectPrimaryState"), "Connect vs Stop visibility is state-dependent");
assert(controlSrc.includes('"FAILED"'), "FAILED keeps Connect as the primary header action");
assert(!controlSrc.includes("placeWorkerStop"), "worker actions are not dynamically relocated");
assert(controlSrc.includes("syncWorkerActionVisibility(connectPrimary)"), "Connect vs Stop menu visibility is synchronized in place");
assert(controlSrc.includes('event.key !== "Escape"') || controlSrc.includes('event.key === "Escape"'), "Escape closes the overflow menu");
assert(controlSrc.includes("toolbar.contains"), "outside click closes the overflow menu");
assert(controlSrc.includes('restoreFocus: true'), "Escape returns focus to the compact worker trigger");
assert((htmlSrc.match(/id="btnWorkerFoundation"/g) || []).length === 0, "Foundation Check is not in static header HTML");
assert(htmlSrc.indexOf('id="eaWorkerToolbar"') < htmlSrc.indexOf('id="homeBtn"'), "worker toolbar is left of HOME");
assert(htmlSrc.indexOf('id="eaWorkerMenu"') < htmlSrc.indexOf('id="homeBtn"'), "worker menu is left of HOME");
assert(!htmlSrc.includes('id="refreshBtn"'), "the header Refresh button is retired (views re-read the server when opened)");
assert(htmlSrc.includes('data-edit-action="true"'), "header worker controls keep data-edit-action");
assert(
  /id="btnWorkerConnect"[^>]*data-edit-action="true"/.test(htmlSrc) &&
    /id="btnWorkerRecheckLogin"[^>]*data-edit-action="true"/.test(htmlSrc) &&
    /id="btnWorkerStop"[^>]*data-edit-action="true"/.test(htmlSrc) &&
    /id="btnWorkerCapture"[^>]*data-edit-action="true"/.test(htmlSrc) &&
    /id="btnWorkerOpenCapture"[^>]*data-edit-action="true"/.test(htmlSrc),
  "view-only permission still applies to global worker controls",
);
assert(
  controlSrc.includes('workerState === "READY"') &&
    controlSrc.includes("captureEnabled") &&
    !/captureEnabled\s*=\s*available && !busy && \(workerState === "AUTH_REQUIRED" \|\| workerState === "READY"\)/.test(
      controlSrc,
    ),
  "Capture stays gated to READY and is not enabled for AUTH_REQUIRED",
);
assert(controlSrc.includes('if (status !== "READY") return;'), "Capture submit requires READY");
assert(controlSrc.includes("recheckWorkerLogin"), "toolbar can invoke login recheck");
assert(controlSrc.includes("submitWorkerRecheckLogin"), "Recheck Login has a submit handler");
assert(
  htmlSrc.indexOf('id="btnWorkerRecheckLogin"') < htmlSrc.indexOf('id="btnWorkerStop"'),
  "Recheck Login sits before Stop",
);
const foundationCardSrc = controlSrc.slice(
  controlSrc.indexOf("function renderWorkerFoundationCard"),
  controlSrc.indexOf("async function submitWorkerConnect"),
);
assert(foundationCardSrc.includes("btnWorkerFoundation"), "Readiness card still renders Foundation Check");
assert(!foundationCardSrc.includes("btnWorkerConnect"), "Readiness card does not render Connect");
assert(!foundationCardSrc.includes("btnWorkerRecheckLogin"), "Readiness card does not render Recheck Login");
assert(!foundationCardSrc.includes("btnWorkerStop"), "Readiness card does not render Stop");
assert(!foundationCardSrc.includes("btnWorkerCapture"), "Readiness card does not render Capture");
assert(!foundationCardSrc.includes("btnWorkerOpenCapture"), "Readiness card does not render Open Folder");
assert(!foundationCardSrc.includes("workerBrowserStatus"), "Readiness card does not own worker status id");
assert(!foundationCardSrc.includes("workerCaptureResult"), "Readiness card does not show capture summary");
const readinessClickSrc = controlSrc.slice(
  controlSrc.indexOf('$("tab-readiness")?.addEventListener("click"'),
  controlSrc.indexOf('$("tab-readiness")?.addEventListener("input"'),
);
assert(readinessClickSrc.includes("btnWorkerFoundation"), "Readiness click handles Foundation Check");
assert(!readinessClickSrc.includes("btnWorkerConnect"), "Readiness click does not handle Connect");
assert(!readinessClickSrc.includes("btnWorkerStop"), "Readiness click does not handle Stop");
assert(!readinessClickSrc.includes("btnWorkerCapture"), "Readiness click does not handle Capture");
assert(!readinessClickSrc.includes("btnWorkerOpenCapture"), "Readiness click does not handle Open Folder");
assert((controlSrc.match(/async function submitWorkerConnect/g) || []).length === 1, "one submitWorkerConnect definition");
assert((controlSrc.match(/async function submitWorkerRecheckLogin/g) || []).length === 1, "one submitWorkerRecheckLogin definition");
assert((controlSrc.match(/async function submitWorkerStop/g) || []).length === 1, "one submitWorkerStop definition");
assert((controlSrc.match(/async function submitWorkerCapture/g) || []).length === 1, "one submitWorkerCapture definition");
assert((controlSrc.match(/async function submitWorkerOpenCapture/g) || []).length === 1, "one submitWorkerOpenCapture definition");
assert(controlSrc.includes('$("eaWorkerToolbar")?.addEventListener("click"'), "header worker listener is canonical");
assert(
  /onWorkerStatus\(\(status\) => \{[\s\S]*?syncWorkerToolbarUi\(\);/.test(controlSrc),
  "status subscription syncs the header toolbar",
);
const syncSrc = controlSrc.slice(
  controlSrc.indexOf("function syncWorkerToolbarUi"),
  controlSrc.indexOf("function refreshReadinessIfActive"),
);
assert(!syncSrc.includes("selectedProductId"), "toolbar sync is independent of selected product");
assert(controlSrc.includes('function toolbarWorkerStatusText()') && controlSrc.includes('return "Unavailable"'), "PWA toolbar status is Unavailable");
const openSrc = controlSrc.slice(
  controlSrc.indexOf("async function openProduct"),
  controlSrc.indexOf("async function reloadSelected"),
);
assert(openSrc.includes("workerFoundationResult = null"), "Foundation result clears on product switch");
assert(!openSrc.includes("workerStatus = null"), "worker status is not cleared on product switch");
assert(!openSrc.includes("workerCaptureResult = null"), "capture result is not cleared on product switch");
assert(controlSrc.includes("The dedicated e-Aushadhi browser worker is available only in the SASV Electron app"), "PWA Readiness note remains");
assert(!/screenshot/i.test(controlSrc), "Review UI does not request screenshots");
assert(controlSrc.includes("Internal verification is not portal entry"), "internal vs portal copy");
assert(workerClientSrc.includes("runFoundationCheck"), "worker client exposes foundation check");
assert(workerClientSrc.includes("recheckLogin"), "worker client exposes login recheck");
assert(workerClientSrc.includes("capturePortalContract"), "worker client exposes portal contract capture");
assert(workerClientSrc.includes("openCaptureFolder"), "worker client exposes open capture folder");
assert(apiSrc.includes("rpc_eaushadhi_worker_run_begin"), "run_begin wrapper exists");
assert(apiSrc.includes("p_expected_content_hash:"), "run_begin uses p_expected_content_hash");
assert(apiSrc.includes("rpc_eaushadhi_worker_run_resume"), "run_resume wrapper exists");
assert(apiSrc.includes("rpc_eaushadhi_worker_mark_entered"), "mark_entered wrapper exists");
assert(apiSrc.includes("rpc_eaushadhi_worker_mark_portal_verified"), "mark_portal_verified wrapper exists");
assert(!/rpc_eaushadhi_worker_mark_submitted|fetchWorkerMarkSubmitted/.test(apiSrc), "no SUBMITTED wrapper");
assert(!controlSrc.includes("fetchWorkerRunBegin"), "controller does not call run_begin");
assert(!controlSrc.includes("fetchWorkerRunResume"), "controller does not call run_resume");
assert(!controlSrc.includes("fetchWorkerMarkEntered"), "controller does not call mark_entered");
assert(!controlSrc.includes("fetchWorkerMarkPortalVerified"), "controller does not call mark_portal_verified");
assert(!/Enter Product/.test(controlSrc), "UI does not expose Enter Product");
assert(controlSrc.includes("Check Entry Readiness"), "UI exposes Check Entry Readiness");
assert(controlSrc.includes("btnWorkerEntryDryRun"), "dry-run action exists");
assert(controlSrc.includes("Preview Product Details"), "UI exposes Product Details preview");
assert(controlSrc.includes("Start Product Details"), "UI exposes Start Product Details");
assert(controlSrc.includes("btnWorkerProductDetailsPreview"), "Product Details preview action exists");
assert(controlSrc.includes("btnWorkerProductDetailsStart"), "Product Details start action exists");
assert(controlSrc.includes("isFirstControlledEntryProduct"), "dry-run card is locked to the first controlled product");
assert(workerClientSrc.includes("runEntryDryRun"), "worker client exposes entry dry-run");
assert(workerClientSrc.includes("previewProductDetails"), "worker client exposes product details preview");
assert(workerClientSrc.includes("startProductDetails"), "worker client exposes product details start");
assert(
  workerClientSrc.includes("userConfirmed: options?.userConfirmed === true"),
  "worker client start sends only userConfirmed",
);
assert(!workerClientSrc.includes("contentHash"), "worker client does not send contentHash");
assert(!/\bsubmit\b/i.test(workerClientSrc), "worker client has no Submit");

const classificationMigration = readFileSync(
  join(root, "supabase/migrations/20260909112939_eaushadhi_worker_payload_classification.sql"),
  "utf8",
);
assert(classificationMigration.includes("'classification', v_classification"), "worker payload migration binds classification");
assert(!/suggested_product_/.test(classificationMigration), "worker payload never emits suggested classification");
assert(!/rpc_eaushadhi_worker_run_begin/.test(classificationMigration), "classification payload migration has no run_begin");
assert(!/mark_submitted/.test(classificationMigration), "classification payload migration has no SUBMITTED");

const preflightLastSaveMigration = readFileSync(
  join(root, "supabase/migrations/20260920120000_eaushadhi_preflight_last_save_outcome.sql"),
  "utf8",
);
assert(
  preflightLastSaveMigration.includes("rpc_eaushadhi_worker_preflight"),
  "preflight last_save migration replaces worker preflight",
);
assert(
  /'last_save_outcome',\s*v_run\.last_save_outcome/.test(preflightLastSaveMigration) &&
    /'last_save_observed_at',\s*v_run\.last_save_observed_at/.test(preflightLastSaveMigration),
  "preflight active_run includes last_save_outcome and last_save_observed_at",
);
assert(
  !/'last_save_evidence'/.test(preflightLastSaveMigration),
  "preflight migration does not expose last_save_evidence",
);
assert(
  /v_eligible\s*:=\s*v_has_readiness[\s\S]{0,160}NOT_STARTED/.test(preflightLastSaveMigration),
  "preflight migration keeps NOT_STARTED Start eligibility",
);

const adoptIdentityMigration = readFileSync(
  join(root, "supabase/migrations/20260920161931_eaushadhi_adopt_ambiguous_save_identity.sql"),
  "utf8",
);
assert(
  adoptIdentityMigration.includes("rpc_eaushadhi_worker_adopt_ambiguous_save_identity"),
  "adopt ambiguous-save identity migration present",
);
assert(
  /v_payload\s*:=\s*public\.rpc_eaushadhi_worker_content_get\s*\(/.test(adoptIdentityMigration),
  "adopt migration calls worker_content_get for fresh hash",
);
assert(
  /v_current_hash\s*:=\s*v_payload->>'content_hash'/.test(adoptIdentityMigration),
  "adopt migration reads content_hash from content_get payload",
);
assert(
  !/v_current_hash\s*:=\s*v_run\.start_content_hash/.test(adoptIdentityMigration),
  "adopt migration does not assign current hash from start_content_hash",
);
assert(
  /'last_save_evidence_outcome'/.test(adoptIdentityMigration) &&
    /'last_save_invoked'/.test(adoptIdentityMigration) &&
    /'last_save_invoke_count'/.test(adoptIdentityMigration) &&
    /'last_save_settled'/.test(adoptIdentityMigration) &&
    /'last_save_business_success'/.test(adoptIdentityMigration) &&
    /'last_save_phase'/.test(adoptIdentityMigration),
  "adopt migration preflight exposes bounded save-evidence category fields",
);
assert(
  !/'last_save_evidence',\s*v_run\.last_save_evidence/.test(adoptIdentityMigration),
  "adopt migration preflight does not expose full last_save_evidence blob",
);
assert(
  /current_workflow_row_version\s*=\s*v_workflow\.row_version\s*\+\s*1/.test(
    adoptIdentityMigration,
  ),
  "adopt migration increments run current_workflow_row_version",
);

const adoptIdentityAclMigration = readFileSync(
  join(
    root,
    "supabase/migrations/20260922090000_eaushadhi_adopt_ambiguous_save_identity_acl.sql",
  ),
  "utf8",
);
assert(
  /revoke\s+all\s+on\s+function\s+public\.rpc_eaushadhi_worker_adopt_ambiguous_save_identity\s*\(\s*uuid\s*,\s*bigint\s*,\s*text\s*,\s*text\s*,\s*jsonb\s*\)\s+from\s+anon\s*;/i.test(
    adoptIdentityAclMigration,
  ),
  "adopt identity ACL migration explicitly revokes anon execute",
);

const trustedShelfmonthMigration = readFileSync(
  join(root, "supabase/migrations/20260923084119_eaushadhi_p262_trusted_shelfmonth_unavailable.sql"),
  "utf8",
);

const referenceMappingMigration = readFileSync(
  join(root, "supabase/migrations/20260923115648_eaushadhi_reference_mapping_composition_bootstrap.sql"),
  "utf8",
);
assert(
  /returns table\(\s*portal_option_id bigint,\s*external_id text,\s*label text,\s*domain_code text,\s*is_active boolean\s*\)/.test(referenceMappingMigration),
  "portal_options preserves its deployed OUT-column order",
);
assert(
  /select\s+po\.id,\s*po\.external_id,\s*po\.label,\s*po\.domain_code,\s*po\.is_active\s+from regulatory\.portal_option po/.test(referenceMappingMigration),
  "portal_options preserves its deployed SELECT order",
);
assert(
  /p_domain_code not in \('INGREDIENT_TYPE','INGREDIENT_FORM','PART_USED','MEASUREMENT_UNIT','REFERENCE'\)/.test(referenceMappingMigration),
  "portal_options allowlist includes REFERENCE",
);
assert(/'REFERENCE_WORK',\s*'SAHASRAYOGAM'/.test(referenceMappingMigration), "canonical reference work is seeded");
assert(referenceMappingMigration.includes("('28','Sahasrayoga')"), "Sahasrayoga portal value 28 is seeded");
assert(!referenceMappingMigration.includes("('-1',"), "REFERENCE placeholder -1 is not seeded");
assert(referenceMappingMigration.includes("PARENT_WORK_TRANSLITERATION_MATCH"), "reference mapping retains non-exact match basis");
assert(referenceMappingMigration.includes("rpc_eaushadhi_require_permission(true)"), "reference verify requires edit permission");
assert(/revoke all on function public\.rpc_eaushadhi_reference_mapping_verify\(bigint,text,bigint,text\) from public, anon;/.test(referenceMappingMigration), "reference verify closes PUBLIC and anon ACL");
assert(
  !/(?:m|candidate|v_mapping|new)\.is_active/.test(referenceMappingMigration),
  "reference migration does not depend on nonexistent term_portal_mapping.is_active",
);
assert(
  /mapping_status in \('DRAFT', 'VERIFIED'\)/.test(referenceMappingMigration) &&
    /effective_from is null/.test(referenceMappingMigration) &&
    /effective_to is null/.test(referenceMappingMigration),
  "current reference mappings use lifecycle status and effective window",
);
assert(
  /return v_payload \|\| jsonb_build_object\('content_hash', v_hash\)/.test(referenceMappingMigration) &&
    !/return jsonb_build_object\('payload',\s*v_payload/.test(referenceMappingMigration),
  "worker_content_get retains its flat external contract",
);
assert(
  /source_composition_line_ids bigint\[\]/.test(referenceMappingMigration),
  "reference getter exposes deterministic line association",
);
assert(
  /when v_option\.id = v_mapping\.portal_option_id then m\.match_basis/.test(referenceMappingMigration) &&
    /when v_option\.id = v_mapping\.portal_option_id then m\.comparison_evidence/.test(referenceMappingMigration),
  "verifying the suggested option preserves its match basis and comparison evidence",
);
assert(
  /else 'MANUAL'/.test(referenceMappingMigration) &&
    /'verification_mode', 'MANUAL_SELECTION'/.test(referenceMappingMigration),
  "changing the suggested option records a manual-selection basis",
);
assert(
  /'original_suggested_portal_option_id', v_original_option\.id/.test(referenceMappingMigration) &&
    /'original_suggested_external_id', v_original_option\.external_id/.test(referenceMappingMigration) &&
    /'original_suggested_label', v_original_option\.label/.test(referenceMappingMigration) &&
    /'verified_portal_option_id', v_option\.id/.test(referenceMappingMigration) &&
    /'verified_external_id', v_option\.external_id/.test(referenceMappingMigration) &&
    /'verified_label', v_option\.label/.test(referenceMappingMigration),
  "manual verification evidence uses server-resolved original and selected portal identities",
);
assert(
  !/p_(?:portal_label|match_basis|comparison_evidence)/.test(referenceMappingMigration),
  "renderer cannot supply reference labels, basis, or structured evidence",
);
assert(
  /alter function public\.rpc_eaushadhi_reference_mapping_(?:get|verify)[\s\S]*owner to postgres/.test(referenceMappingMigration),
  "reference mapping RPC ownership remains postgres",
);
for (const token of [
  "MATCH_WITH_TRUSTED_UNAVAILABLE",
  "PORTAL_REREAD_UNAVAILABLE_TRUSTED",
  "RegularAsPerClause",
  "GetproductDataUpdate_response",
  "last_save_evidence",
  "SAVE_CONFIRMED",
  "RUN_RESUME",
  "jsonb_object_keys",
]) {
  assert(trustedShelfmonthMigration.includes(token), `trusted shelfmonth migration validates ${token}`);
}
assert(
  (trustedShelfmonthMigration.match(/create or replace function public\.rpc_eaushadhi_worker_(?:adopt_ambiguous_save_identity|mark_portal_verified)/g) || []).length === 2,
  "forward migration replaces both lifecycle RPCs",
);
for (const signature of [
  "rpc_eaushadhi_worker_adopt_ambiguous_save_identity\\(uuid,bigint,text,text,jsonb\\)",
  "rpc_eaushadhi_worker_mark_portal_verified\\(uuid,bigint,text,jsonb\\)",
]) {
  assert(
    new RegExp(`revoke all on function public\\.${signature} from anon;`, "i").test(trustedShelfmonthMigration) &&
      new RegExp(`revoke all on function public\\.${signature} from public;`, "i").test(trustedShelfmonthMigration) &&
      new RegExp(`grant execute on function public\\.${signature} to authenticated, service_role;`, "i").test(trustedShelfmonthMigration),
    `${signature} has closed ACL and authenticated/service_role execute`,
  );
}
assert(
  /v_special[\s\S]*v_exception_count<>1 or v_shelfmonth_count<>1/.test(trustedShelfmonthMigration),
  "server contract requires exactly one exceptional and one shelfmonth item",
);
assert(
  /jsonb_typeof\(v_item->'actual'\)\s*<>\s*'null'/.test(trustedShelfmonthMigration) &&
    /array\['domCheckedValue','domMonth','responseMonth','responseValue','source'\]/.test(trustedShelfmonthMigration),
  "server contract rejects non-null actual and extra/missing exceptional evidence keys",
);
assert(
  /v_run\.last_save_outcome is distinct from 'AMBIGUOUS'[\s\S]*invokeCount[\s\S]*businessSuccess[\s\S]*SAVE_CONFIRMED/.test(trustedShelfmonthMigration),
  "special mode independently requires strong durable save evidence",
);

function acceptsServerCompareContract(report, save) {
  if (!report || !Array.isArray(report.items) || report.items.length === 0) return false;
  if (report.equal === true) return report.items.every((item) => item.result === "MATCH");
  if (
    report.equal !== false ||
    report.overall !== "MATCH_WITH_TRUSTED_UNAVAILABLE" ||
    report.verificationAcceptable !== true
  ) return false;
  const exceptional = report.items.filter(
    (item) => item.result === "PORTAL_REREAD_UNAVAILABLE_TRUSTED",
  );
  const shelfItems = report.items.filter((item) => item.path === "shelfmonth");
  const item = exceptional[0];
  const evidence = item?.evidence;
  const keys = evidence && typeof evidence === "object" ? Object.keys(evidence).sort() : [];
  const primitive = (value) => value == null || typeof value === "string" || typeof value === "number";
  return (
    exceptional.length === 1 && shelfItems.length === 1 &&
    report.items.every((entry) => entry === item || entry.result === "MATCH") &&
    item?.path === "shelfmonth" && item?.expected === "RegularAsPerClause" && item?.actual === null &&
    keys.join(",") === "domCheckedValue,domMonth,responseMonth,responseValue,source" &&
    evidence.source === "GetproductDataUpdate_response" && evidence.responseValue === null &&
    evidence.domCheckedValue === null && primitive(evidence.responseMonth) && primitive(evidence.domMonth) &&
    save?.outcome === "AMBIGUOUS" && save?.invoked === true && save?.invokeCount === 1 &&
    save?.settled === true && save?.businessSuccess === true &&
    ["SAVE_CONFIRMED", "RUN_RESUME"].includes(save?.phase)
  );
}
const ordinaryReport = { equal: true, items: [{ path: "name", result: "MATCH" }] };
const strongSave = { outcome: "AMBIGUOUS", invoked: true, invokeCount: 1, settled: true, businessSuccess: true, phase: "SAVE_CONFIRMED" };
const specialItem = {
  path: "shelfmonth", expected: "RegularAsPerClause", actual: null,
  result: "PORTAL_REREAD_UNAVAILABLE_TRUSTED",
  evidence: { source: "GetproductDataUpdate_response", responseValue: null, domCheckedValue: null, responseMonth: -1, domMonth: "-1" },
};
const specialReport = { equal: false, overall: "MATCH_WITH_TRUSTED_UNAVAILABLE", verificationAcceptable: true, items: [{ path: "name", result: "MATCH" }, specialItem] };
assert(acceptsServerCompareContract(ordinaryReport, null), "old all-MATCH report remains structurally accepted");
assert(acceptsServerCompareContract(specialReport, strongSave), "exact special report remains structurally accepted");
for (const [label, report, save] of [
  ["duplicate exception", { ...specialReport, items: [...specialReport.items, specialItem] }, strongSave],
  ["wrong path", { ...specialReport, items: [{ ...specialItem, path: "remarks" }] }, strongSave],
  ["wrong expected", { ...specialReport, items: [{ ...specialItem, expected: "Applyforaccessofshelflife" }] }, strongSave],
  ["non-null actual", { ...specialReport, items: [{ ...specialItem, actual: "RegularAsPerClause" }] }, strongSave],
  ["extra evidence key", { ...specialReport, items: [{ ...specialItem, evidence: { ...specialItem.evidence, extra: true } }] }, strongSave],
  ["weak save evidence", specialReport, { ...strongSave, invoked: false }],
  ["wrong phase", specialReport, { ...strongSave, phase: "SAVE_STARTED" }],
]) {
  assert(!acceptsServerCompareContract(report, save), `${label} is structurally rejected`);
}

if (failed) {
  console.error(`\n${failed} RPC contract assertion(s) failed`);
  process.exit(1);
}
console.log("\neaushadhi-review-rpc-contract-smoke: all assertions passed");
