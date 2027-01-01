/**
 * Thin RPC adapter for e-Aushadhi Review & Control.
 * No rendering. No direct regulatory table access.
 */
import { supabase } from "./supabaseClient.js";
import { loadClassicalReference } from "./eaushadhi-classical.js";
import {
  classifyRpcError,
  DOCUMENT_PURPOSE,
  EVIDENCE_BUCKET,
  optionId,
  PORTAL_DOMAINS,
} from "./eaushadhi-review-helpers.js";

export class EaushadhiRpcError extends Error {
  constructor(rpcName, original, classified) {
    super(classified?.userMessage || original?.message || "RPC failed");
    this.name = "EaushadhiRpcError";
    this.rpcName = rpcName;
    this.kind = classified?.kind || "server";
    this.original = original;
    this.code = original?.code || original?.errcode || null;
    this.retryable = classified?.retryable === true;
  }
}

function asArray(data) {
  if (data == null) return [];
  return Array.isArray(data) ? data : [data];
}

function asFirst(data) {
  if (data == null) return null;
  return Array.isArray(data) ? data[0] ?? null : data;
}

function throwIfRpcError(rpcName, error) {
  if (!error) return;
  const classified = classifyRpcError(error);
  console.error(`[eaushadhi] ${rpcName} failed`, error, classified);
  throw new EaushadhiRpcError(rpcName, error, classified);
}

/**
 * Successful writes announce themselves so the programme layer can refresh the server readiness it shows. This is an
 * allow-list of the existing write RPCs; reads never notify. A listener failure never affects the write that succeeded.
 */
export const REVIEW_WRITE_RPCS = Object.freeze(new Set([
  "rpc_eaushadhi_composition_line_remove_v1",
  "rpc_eaushadhi_composition_line_save_v1",
  "rpc_eaushadhi_correct_working_source_line",
  "rpc_eaushadhi_post_entry_reconcile_line_ingredient_form",
  "rpc_eaushadhi_product_actions_save",
  "rpc_eaushadhi_product_classification_review_save",
  "rpc_eaushadhi_product_dossier_portal_fields_save",
  "rpc_eaushadhi_product_portal_text_save",
  "rpc_eaushadhi_product_review_save",
  "rpc_eaushadhi_promote_verified_formulation",
  "rpc_eaushadhi_reference_alias_draft_create",
  "rpc_eaushadhi_reference_alias_verify",
  "rpc_eaushadhi_reference_mapping_verify",
  "rpc_eaushadhi_reference_yoga_add_v1",
  "rpc_eaushadhi_reference_portal_mapping_draft_create",
  "rpc_eaushadhi_reference_work_create",
  "rpc_eaushadhi_register_approved_product_copy",
  "rpc_eaushadhi_reopen_line_review",
  "rpc_eaushadhi_reopen_product_actions",
  "rpc_eaushadhi_reopen_product_classification",
  "rpc_eaushadhi_reopen_product_review",
  "rpc_eaushadhi_resolve_source_issue",
  "rpc_eaushadhi_save_line_review",
  "rpc_eaushadhi_set_line_reference_v1",
  "rpc_eaushadhi_unlinked_lines_v1",
  "rpc_eaushadhi_recipe_state_v1",
  "rpc_eaushadhi_activity_v1",
  "rpc_eaushadhi_ingredient_identity_create_v1",
  "rpc_eaushadhi_line_identity_set_v1",
  "rpc_eaushadhi_link_same_name_v1",
  "rpc_eaushadhi_verify_product",
  "rpc_eaushadhi_worker_mark_entered",
  "rpc_eaushadhi_worker_mark_portal_verified",
  "rpc_eaushadhi_worker_run_begin",
  "rpc_eaushadhi_worker_run_resume",
]));

const writeListeners = new Set();

/** @returns {() => void} unsubscribe */
export function onReviewWrite(listener) {
  writeListeners.add(listener);
  return () => writeListeners.delete(listener);
}

function announceWrite(rpcName, args) {
  if (!REVIEW_WRITE_RPCS.has(rpcName) || writeListeners.size === 0) return;
  const pid = Number(args?.p_product_id);
  const event = {
    rpc: rpcName,
    productId: Number.isInteger(pid) && pid > 0 ? pid : null,
    kind: rpcName.includes("_reference_") ? "terminology" : "review",
  };
  for (const fn of [...writeListeners]) {
    try {
      fn(event);
    } catch (err) {
      console.error("[eaushadhi] write listener failed", err);
    }
  }
}

async function callRpc(rpcName, args) {
  const { data, error } = args
    ? await supabase.rpc(rpcName, args)
    : await supabase.rpc(rpcName);
  throwIfRpcError(rpcName, error);
  announceWrite(rpcName, args);
  return data;
}

export async function fetchProductQueue() {
  return asArray(await callRpc("rpc_eaushadhi_product_queue"));
}

export async function fetchWorklist() {
  return asArray(await callRpc("rpc_eaushadhi_worklist_v1"));
}

/** Read only: who did what, from the permanent change record. */
export async function fetchActivity({ search = "", kind = "", person = "", from = "", to = "", limit = 50, offset = 0 } = {}) {
  return callRpc("rpc_eaushadhi_activity_v1", {
    p_search: search || null, p_kind: kind || null, p_person: person || null, p_from: from || null, p_to: to || null, p_limit: limit, p_offset: offset,
  });
}

export async function fetchMyRoles() {
  return asFirst(await callRpc("rpc_eaushadhi_my_roles_v1"));
}

export async function fetchStageReviewState(productId) {
  return asArray(await callRpc("rpc_eaushadhi_stage_review_state_v1", {
    p_product_id: Number(productId),
  }));
}

/** PKG3a: missing row means enabled = false. */
export async function fetchPortalOptions(domainCode) {
  const domain = String(domainCode || "").toUpperCase();
  if (!PORTAL_DOMAINS.includes(domain)) {
    throw new EaushadhiRpcError(
      "rpc_eaushadhi_portal_options",
      new Error(`Unsupported e-Aushadhi portal option domain: ${domainCode}`),
      classifyRpcError({ message: `Unsupported e-Aushadhi portal option domain: ${domainCode}` }),
    );
  }
  return asArray(
    await callRpc("rpc_eaushadhi_portal_options", {
      p_domain_code: domain,
    }),
  );
}

export async function fetchPermissionPurposeOptions() {
  return asArray(await callRpc("rpc_eaushadhi_permission_purpose_options"));
}

export async function fetchPharmacologicalActionOptions() {
  return asArray(await callRpc("rpc_eaushadhi_pharmacological_action_options"));
}

export async function fetchReviewQueue(productId) {
  const id = Number(optionId(productId));
  if (!Number.isInteger(id) || id <= 0) {
    throw new EaushadhiRpcError(
      "rpc_eaushadhi_review_queue",
      new Error("p_product_id is required"),
      classifyRpcError({ message: "p_product_id is required" }),
    );
  }
  return asArray(
    await callRpc("rpc_eaushadhi_review_queue", {
      p_product_id: id,
    }),
  );
}

/** Lines whose ingredient has no link to the master ingredient list; the line query itself returns only the written text. */
export async function fetchUnlinkedLines(productId) {
  return asArray(await callRpc("rpc_eaushadhi_unlinked_lines_v1", { p_product_id: Number(optionId(productId)) }));
}

/** Whether the composition comes from the product recipe, and how far the two agree. */
export async function fetchRecipeState(productId) {
  const args = { p_product_id: Number(optionId(productId)) };
  const info = asFirst(await callRpc("rpc_eaushadhi_recipe_state_v1", args));
  // on a reopened product the rows still to be corrected on the portal are listed until Finish changes
  if (info?.stage === "REOPENED") info.portal_rows = await callRpc("rpc_eaushadhi_portal_rows_v1", args).catch(() => []);
  return info;
}

export async function createIngredientIdentity({ name, scientificName }) {
  return asFirst(await callRpc("rpc_eaushadhi_ingredient_identity_create_v1", {
    p_canonical_name: name, p_scientific_name: scientificName || null, p_ingredient_kind: null, p_notes: "Added while linking a composition line.",
  }));
}

export async function linkLineIdentity({ productId, lineId, identityId, rowVersion }) {
  return asFirst(await callRpc("rpc_eaushadhi_line_identity_set_v1", {
    p_product_id: Number(productId), p_line_id: Number(lineId), p_ingredient_identity_id: Number(identityId),
    p_expected_row_version: Number(rowVersion), p_reason: "Linked to the ingredient list from the composition screen.",
  }));
}

/** Other unlinked lines with the same written and scientific name: counted, or linked when apply is true. */
export async function linkSameNameLines({ lineId, identityId = null, apply = false }) {
  return asFirst(await callRpc("rpc_eaushadhi_link_same_name_v1", {
    p_line_id: Number(lineId), p_ingredient_identity_id: identityId == null ? null : Number(identityId), p_apply: apply,
  }));
}

export async function fetchReferenceMappings(productId) {
  return asArray(
    await callRpc("rpc_eaushadhi_reference_mapping_get", {
      p_product_id: Number(optionId(productId)),
    }),
  );
}

export async function fetchReferenceDictionary() {
  return asArray(await callRpc("rpc_eaushadhi_reference_dictionary_get"));
}

export async function fetchReferenceAliasCandidates(sourceText) {
  return asArray(await callRpc("rpc_eaushadhi_reference_alias_candidates", {
    p_source_reference_text: String(sourceText || "").trim(),
  }));
}

export async function createReferenceAliasDraft(sourceText, controlledTermId) {
  return asFirst(await callRpc("rpc_eaushadhi_reference_alias_draft_create", {
    p_source_reference_text: String(sourceText || "").trim(),
    p_controlled_term_id: Number(optionId(controlledTermId)),
  }));
}

export async function verifyReferenceAlias(mappingId, expectedStatus, controlledTermId) {
  return asFirst(await callRpc("rpc_eaushadhi_reference_alias_verify", {
    p_alias_mapping_id: Number(mappingId),
    p_expected_status: expectedStatus,
    p_controlled_term_id: Number(optionId(controlledTermId)),
  }));
}

export async function fetchReferenceWorkOptions() {
  return asArray(await callRpc("rpc_eaushadhi_reference_work_options"));
}

export async function createReferenceWork(label) {
  return asFirst(await callRpc("rpc_eaushadhi_reference_work_create", {
    p_label: String(label || "").trim(),
  }));
}

export async function createReferencePortalMappingDraft(controlledTermId, portalOptionId) {
  return asFirst(await callRpc("rpc_eaushadhi_reference_portal_mapping_draft_create", {
    p_controlled_term_id: Number(optionId(controlledTermId)),
    p_portal_option_id: Number(optionId(portalOptionId)),
  }));
}

export async function verifyReferenceMapping({
  mappingId,
  expectedStatus,
  portalOptionId,
  mappingReason = null,
} = {}) {
  return asFirst(
    await callRpc("rpc_eaushadhi_reference_mapping_verify", {
      p_mapping_id: Number(mappingId),
      p_expected_status: expectedStatus,
      p_portal_option_id: Number(portalOptionId),
      p_mapping_reason: mappingReason,
    }),
  );
}

export async function saveLineReview({
  sourceCompositionLineId,
  expectedRowVersion,
  ingredientTypeOptionId,
  ingredientFormOptionId,
  partUsedOptionId,
  measurementOptionId,
  verify = false,
  reviewNotes = null,
} = {}) {
  return asFirst(
    await callRpc("rpc_eaushadhi_save_line_review", {
      p_source_composition_line_id: Number(sourceCompositionLineId),
      p_expected_row_version: Number(expectedRowVersion),
      p_ingredient_type_option_id: ingredientTypeOptionId == null
        ? null
        : Number(ingredientTypeOptionId),
      p_ingredient_form_option_id: ingredientFormOptionId == null
        ? null
        : Number(ingredientFormOptionId),
      p_part_used_option_id: partUsedOptionId == null
        ? null
        : Number(partUsedOptionId),
      p_measurement_option_id: measurementOptionId == null
        ? null
        : Number(measurementOptionId),
      p_verify: verify === true,
      p_review_notes: reviewNotes,
    }),
  );
}

export async function fetchProductReview(productId) {
  return asFirst(
    await callRpc("rpc_eaushadhi_product_review_get", {
      p_product_id: Number(productId),
    }),
  );
}

export async function fetchProductDossierPortalFields(productId) {
  return asFirst(
    await callRpc("rpc_eaushadhi_product_dossier_portal_fields_get", {
      p_product_id: Number(productId),
    }),
  );
}

export async function saveProductDossierPortalFields({
  productId,
  expectedRowVersion,
  remarks,
  portalShelfmonthRoute,
} = {}) {
  return asFirst(
    await callRpc("rpc_eaushadhi_product_dossier_portal_fields_save", {
      p_product_id: Number(productId),
      p_expected_row_version: Number(expectedRowVersion),
      p_remarks: remarks,
      p_portal_shelfmonth_route: portalShelfmonthRoute,
    }),
  );
}

export async function saveProductReview({
  productId,
  expectedRowVersion,
  permissionPurposeTermId,
  compositionTitle,
  diseasesConditionsText,
  containsBhang,
  containsOpium,
  containsOtherNarcotic,
  containsScheduleE1,
  containsSelfGeneratedAlcohol,
  reviewNotes = null,
  verify = false,
} = {}) {
  return asFirst(
    await callRpc("rpc_eaushadhi_product_review_save", {
      p_product_id: Number(productId),
      p_expected_row_version: Number(expectedRowVersion),
      p_permission_purpose_term_id:
        permissionPurposeTermId == null
          ? null
          : Number(permissionPurposeTermId),
      p_composition_title: compositionTitle,
      p_diseases_conditions_text: diseasesConditionsText,
      p_contains_bhang: containsBhang,
      p_contains_opium: containsOpium,
      p_contains_other_narcotic: containsOtherNarcotic,
      p_contains_schedule_e1: containsScheduleE1,
      p_contains_self_generated_alcohol: containsSelfGeneratedAlcohol,
      p_review_notes: reviewNotes,
      p_verify: verify === true,
    }),
  );
}

export async function fetchProductPortalText(productId) {
  return asFirst(
    await callRpc("rpc_eaushadhi_product_portal_text_get", {
      p_product_id: Number(productId),
    }),
  );
}

export async function saveProductPortalText({
  productId,
  expectedRowVersion,
  portalText,
  verify = false,
  reason = null,
} = {}) {
  return asFirst(
    await callRpc("rpc_eaushadhi_product_portal_text_save", {
      p_product_id: Number(productId),
      p_expected_row_version: Number(expectedRowVersion),
      p_portal_text: portalText,
      p_verify: verify === true,
      p_reason: reason,
    }),
  );
}

export async function fetchProductActions(productId) {
  return asArray(
    await callRpc("rpc_eaushadhi_product_actions_get", {
      p_product_id: Number(productId),
    }),
  );
}

export async function saveProductActions({
  productId,
  expectedWorkflowRowVersion,
  actions,
  verify = false,
} = {}) {
  return asFirst(
    await callRpc("rpc_eaushadhi_product_actions_save", {
      p_product_id: Number(productId),
      p_expected_workflow_row_version: Number(expectedWorkflowRowVersion),
      p_actions: Array.isArray(actions) ? actions : [],
      p_verify: verify === true,
    }),
  );
}

export async function fetchEvidenceStatus(productId) {
  return asFirst(
    await callRpc("rpc_eaushadhi_product_evidence_status", {
      p_product_id: Number(productId),
    }),
  );
}

export async function fetchProductIssues(productId) {
  return asArray(
    await callRpc("rpc_eaushadhi_product_issues", {
      p_product_id: Number(productId),
    }),
  );
}

export async function promoteVerifiedFormulation({
  productId,
  expectedWorkflowRowVersion,
  approvalNotes = null,
} = {}) {
  return asFirst(
    await callRpc("rpc_eaushadhi_promote_verified_formulation", {
      p_product_id: Number(productId),
      p_expected_workflow_row_version: Number(expectedWorkflowRowVersion),
      p_approval_notes: approvalNotes,
    }),
  );
}

export async function verifyProduct({
  productId,
  expectedRowVersion,
  notes = null,
} = {}) {
  return asFirst(
    await callRpc("rpc_eaushadhi_verify_product", {
      p_product_id: Number(productId),
      p_expected_row_version: Number(expectedRowVersion),
      p_notes: notes,
    }),
  );
}

export async function fetchSourceIssueContext(sourceCompositionLineId) {
  return asFirst(
    await callRpc("rpc_eaushadhi_source_issue_context", {
      p_source_composition_line_id: Number(sourceCompositionLineId),
    }),
  );
}

export async function resolveSourceIssue({
  sourceCompositionLineId,
  expectedResolutionId,
  confirmCurrentIdentity = false,
  partUsedTermId = null,
  resolutionNotes = null,
} = {}) {
  return asFirst(
    await callRpc("rpc_eaushadhi_resolve_source_issue", {
      p_source_composition_line_id: Number(sourceCompositionLineId),
      p_expected_resolution_id:
        expectedResolutionId == null || expectedResolutionId === ""
          ? null
          : Number(expectedResolutionId),
      p_confirm_current_identity: confirmCurrentIdentity === true,
      p_part_used_term_id:
        partUsedTermId == null || partUsedTermId === ""
          ? null
          : Number(partUsedTermId),
      p_resolution_notes: resolutionNotes,
    }),
  );
}

/** Item master lookup: every item with its names and recorded parts, and each part's portal name. Read only. */
export async function fetchIngredientLookup() {
  return callRpc("rpc_eaushadhi_ingredient_lookup_v1");
}

/** The product's reference record (Manage References): book, page and chapter, with the book's publication details. */
export async function fetchProductReferenceRecords(productId) {
  const { data, error } = await supabase
    .from("product_references")
    .select("pn,chapter,reference_nature,publication_details(text_name,publisher,commentator,year_of_publication)")
    .eq("product_id", Number(productId));
  if (error) throw error;
  return asArray(data);
}

/** Units from the inventory unit master. */
export async function fetchInventoryUnitCodes() {
  const { data, error } = await supabase.from("inv_uom").select("code").order("code");
  if (error) throw error;
  return asArray(data).map((row) => row.code).filter(Boolean);
}

export async function searchIngredientIdentities(query) {
  return asArray(await callRpc("rpc_eaushadhi_ingredient_identity_search_v1", { p_query: query, p_limit: 25 }));
}

/** Add one manually entered line to the working composition. The database is the master; it re-checks every rule. */
export async function addCompositionLine({ productId, expectedWorkflowRowVersion, values, confirmDistinct = false }) {
  return asFirst(
    await callRpc("rpc_eaushadhi_composition_line_save_v1", {
      p_product_id: Number(productId),
      p_line_id: null,
      p_expected_row_version: Number(expectedWorkflowRowVersion || 0),
      p_ingredient_name: values.ingredientName,
      p_scientific_name: values.scientificName,
      p_part_used: values.partUsed,
      p_quantity_text: values.quantityText,
      p_quantity_value: values.quantityValue,
      p_unit_text: values.unitText,
      p_reference_text: values.referenceText,
      p_reason: null,
      p_confirm_distinct_entry: confirmDistinct === true,
    }),
  );
}

/** Books, the product's reference and each line's saved page, chapter and yoga. Read only. */
export async function fetchLineReferenceData(productId) {
  return asFirst(await callRpc("rpc_eaushadhi_line_reference_get_v1", { p_product_id: Number(productId) }));
}

export async function setLineReference({ productId, reason, lines }) {
  return asFirst(
    await callRpc("rpc_eaushadhi_set_line_reference_v1", { p_product_id: Number(productId), p_reason: reason, p_lines: lines }),
  );
}

export async function removeCompositionLine({ productId, lineId, expectedRowVersion, reason }) {
  return asFirst(
    await callRpc("rpc_eaushadhi_composition_line_remove_v1", {
      p_product_id: Number(productId),
      p_line_id: Number(lineId),
      p_expected_row_version: Number(expectedRowVersion),
      p_reason: reason,
    }),
  );
}

export async function correctWorkingSourceLine({
  sourceCompositionLineId,
  rawIngredientName,
  rawScientificName = null,
  rawPartUsed = null,
  rawQuantityText = null,
  rawQuantityValue = null,
  rawUnitText = null,
  correctionReason,
} = {}) {
  return asFirst(
    await callRpc("rpc_eaushadhi_correct_working_source_line", {
      p_source_composition_line_id: Number(sourceCompositionLineId),
      p_raw_ingredient_name: rawIngredientName,
      p_raw_scientific_name: rawScientificName,
      p_raw_part_used: rawPartUsed,
      p_raw_quantity_text: rawQuantityText,
      p_raw_quantity_value: rawQuantityValue,
      p_raw_unit_text: rawUnitText,
      p_correction_reason: correctionReason,
    }),
  );
}

export async function reopenLineReview({
  sourceCompositionLineId,
  expectedRowVersion,
  reason,
  confirmWord,
} = {}) {
  return asFirst(
    await callRpc("rpc_eaushadhi_reopen_line_review", {
      p_source_composition_line_id: Number(sourceCompositionLineId),
      p_expected_row_version: Number(expectedRowVersion),
      p_reason: reason,
      p_confirm: confirmWord,
    }),
  );
}

export async function reconcilePostEntryLineIngredientForm({
  sourceCompositionLineId,
  expectedLineRowVersion,
  expectedWorkflowRowVersion,
  ingredientFormOptionId,
  reason,
} = {}) {
  return asFirst(
    await callRpc("rpc_eaushadhi_post_entry_reconcile_line_ingredient_form", {
      p_source_composition_line_id: Number(sourceCompositionLineId),
      p_expected_line_row_version: Number(expectedLineRowVersion),
      p_expected_workflow_row_version: Number(expectedWorkflowRowVersion),
      p_ingredient_form_option_id: Number(ingredientFormOptionId),
      p_reason: reason,
    }),
  );
}

export async function reopenProductReview({
  productId,
  expectedRowVersion,
  reason,
  confirmWord,
} = {}) {
  return asFirst(
    await callRpc("rpc_eaushadhi_reopen_product_review", {
      p_product_id: Number(productId),
      p_expected_row_version: Number(expectedRowVersion),
      p_reason: reason,
      p_confirm: confirmWord,
    }),
  );
}

/** A read: it must not announce a write, or every screen would refresh itself in a loop. */
export async function fetchPortalStatus(productId) {
  const { data, error } = await supabase.rpc("rpc_eaushadhi_portal_status_v1", { p_product_id: Number(productId) });
  throwIfRpcError("rpc_eaushadhi_portal_status_v1", error);
  return data;
}

/** Whether the product is reopened and what has changed since. A read. */
export async function fetchProductChanges(productId) {
  const { data, error } = await supabase.rpc("rpc_eaushadhi_product_changes_v1", { p_product_id: Number(productId) });
  throwIfRpcError("rpc_eaushadhi_product_changes_v1", error);
  return data;
}

export async function recordPortalAction(rpcName, args) {
  return callRpc(rpcName, args);
}

export async function reopenProductActions({
  productId,
  expectedWorkflowRowVersion,
  reason,
  confirmWord,
} = {}) {
  return asFirst(
    await callRpc("rpc_eaushadhi_reopen_product_actions", {
      p_product_id: Number(productId),
      p_expected_workflow_row_version: Number(expectedWorkflowRowVersion),
      p_reason: reason,
      p_confirm: confirmWord,
    }),
  );
}

export async function fetchProductClassificationReview(productId) {
  return asFirst(
    await callRpc("rpc_eaushadhi_product_classification_review_get", {
      p_product_id: Number(productId),
    }),
  );
}

export async function saveProductClassificationReview({
  productId,
  expectedRowVersion,
  productTypeOptionId,
  productCategoryOptionId,
  productSubtypeOptionId,
  subtypeMode,
  reviewNotes = null,
  verify = false,
} = {}) {
  return asFirst(
    await callRpc("rpc_eaushadhi_product_classification_review_save", {
      p_product_id: Number(productId),
      p_expected_row_version: Number(expectedRowVersion),
      p_product_type_option_id:
        productTypeOptionId == null || productTypeOptionId === ""
          ? null
          : Number(productTypeOptionId),
      p_product_category_option_id:
        productCategoryOptionId == null || productCategoryOptionId === ""
          ? null
          : Number(productCategoryOptionId),
      p_product_subtype_option_id:
        productSubtypeOptionId == null || productSubtypeOptionId === ""
          ? null
          : Number(productSubtypeOptionId),
      p_subtype_mode: subtypeMode,
      p_review_notes: reviewNotes,
      p_verify: verify === true,
    }),
  );
}

export async function reopenProductClassification({
  productId,
  expectedRowVersion,
  reason,
  confirmWord,
} = {}) {
  return asFirst(
    await callRpc("rpc_eaushadhi_reopen_product_classification", {
      p_product_id: Number(productId),
      p_expected_row_version: Number(expectedRowVersion),
      p_reason: reason,
      p_confirm: confirmWord,
    }),
  );
}

export async function fetchProductClassificationOptions(domainCode, productTypeOptionId = null) {
  const domain = String(domainCode || "").toUpperCase();
  if (!["PRODUCT_TYPE", "PRODUCT_CATEGORY", "PRODUCT_SUBTYPE"].includes(domain)) {
    throw new EaushadhiRpcError(
      "rpc_eaushadhi_product_classification_options",
      new Error(`Unsupported e-Aushadhi product classification domain: ${domainCode}`),
      classifyRpcError({
        message: `Unsupported e-Aushadhi product classification domain: ${domainCode}`,
      }),
    );
  }
  const args = { p_domain_code: domain };
  if (domain === "PRODUCT_CATEGORY" || domain === "PRODUCT_SUBTYPE") {
    const typeId = Number(optionId(productTypeOptionId));
    if (!Number.isInteger(typeId) || typeId <= 0) {
      throw new EaushadhiRpcError(
        "rpc_eaushadhi_product_classification_options",
        new Error(`p_product_type_option_id is required for ${domain}`),
        classifyRpcError({ message: `p_product_type_option_id is required for ${domain}` }),
      );
    }
    args.p_product_type_option_id = typeId;
  } else {
    args.p_product_type_option_id = null;
  }
  return asArray(await callRpc("rpc_eaushadhi_product_classification_options", args));
}

export async function fetchDocumentUploadContract({
  productId,
  documentPurpose,
  extension,
} = {}) {
  const id = Number(optionId(productId));
  if (!Number.isInteger(id) || id <= 0) {
    throw new EaushadhiRpcError(
      "rpc_eaushadhi_document_upload_contract",
      new Error("p_product_id is required"),
      classifyRpcError({ message: "p_product_id is required" }),
    );
  }
  return asFirst(
    await callRpc("rpc_eaushadhi_document_upload_contract", {
      p_product_id: id,
      p_document_purpose: documentPurpose,
      p_extension: extension,
    }),
  );
}

export async function fetchApprovedProductCopy(productId) {
  return asFirst(
    await callRpc("rpc_eaushadhi_approved_product_copy_get", {
      p_product_id: Number(productId),
    }),
  );
}

export async function registerApprovedProductCopy({
  productId,
  storageBucket,
  storagePath,
  originalFileName,
  mimeType,
  fileSizeBytes,
  contentSha256 = null,
  mappingNotes = null,
} = {}) {
  return asFirst(
    await callRpc("rpc_eaushadhi_register_approved_product_copy", {
      p_product_id: Number(productId),
      p_storage_bucket: storageBucket,
      p_storage_path: storagePath,
      p_original_file_name: originalFileName,
      p_mime_type: mimeType,
      p_file_size_bytes: Number(fileSizeBytes),
      p_content_sha256: contentSha256,
      p_mapping_notes: mappingNotes,
    }),
  );
}

export async function uploadApprovedProductCopyObject(path, file, contentType) {
  const { data, error } = await supabase.storage
    .from(EVIDENCE_BUCKET)
    .upload(path, file, {
      contentType,
      upsert: false,
    });
  throwIfRpcError("storage.upload", error);
  return data;
}

export async function removeApprovedProductCopyObject(path) {
  const { error } = await supabase.storage.from(EVIDENCE_BUCKET).remove([path]);
  if (error) {
    console.error("[eaushadhi] storage.remove failed", error);
  }
}

export async function signedApprovedProductCopyUrl(path, expiresIn = 60) {
  const { data, error } = await supabase.storage
    .from(EVIDENCE_BUCKET)
    .createSignedUrl(path, expiresIn);
  throwIfRpcError("storage.createSignedUrl", error);
  return data?.signedUrl || "";
}

/** The stored size of an evidence file, or null when it cannot be read. */
export async function evidenceFileSize(path) {
  const cut = String(path || "").lastIndexOf("/");
  const { data, error } = await supabase.storage.from(EVIDENCE_BUCKET).list(path.slice(0, cut), { search: path.slice(cut + 1) });
  if (error) return null;
  return data?.find((f) => f.name === path.slice(cut + 1))?.metadata?.size ?? null;
}

export async function loadSessionCatalogs() {
  const [
    typeOptions,
    formOptions,
    partOptions,
    unitOptions,
    referenceOptions,
    permissionPurposeOptions,
    pharmacologicalActionOptions,
  ] = await Promise.all([
    fetchPortalOptions("INGREDIENT_TYPE"),
    fetchPortalOptions("INGREDIENT_FORM"),
    fetchPortalOptions("PART_USED"),
    fetchPortalOptions("MEASUREMENT_UNIT"),
    fetchPortalOptions("REFERENCE"),
    fetchPermissionPurposeOptions(),
    fetchPharmacologicalActionOptions(),
  ]);
  return {
    portalOptions: {
      INGREDIENT_TYPE: typeOptions,
      INGREDIENT_FORM: formOptions,
      PART_USED: partOptions,
      MEASUREMENT_UNIT: unitOptions,
      REFERENCE: referenceOptions,
    },
    permissionPurposeOptions,
    pharmacologicalActionOptions,
  };
}

export async function fetchWorkerPreflight(productId) {
  const id = Number(optionId(productId));
  if (!Number.isInteger(id) || id <= 0) {
    throw new EaushadhiRpcError(
      "rpc_eaushadhi_worker_preflight",
      new Error("p_product_id is required"),
      classifyRpcError({ message: "p_product_id is required" }),
    );
  }
  return asFirst(
    await callRpc("rpc_eaushadhi_worker_preflight", {
      p_product_id: id,
    }),
  );
}

export async function fetchWorkerPayload(productId, expectedWorkflowRowVersion) {
  const id = Number(optionId(productId));
  const version = Number(expectedWorkflowRowVersion);
  if (!Number.isInteger(id) || id <= 0) {
    throw new EaushadhiRpcError(
      "rpc_eaushadhi_worker_payload_get",
      new Error("p_product_id is required"),
      classifyRpcError({ message: "p_product_id is required" }),
    );
  }
  if (!Number.isInteger(version)) {
    throw new EaushadhiRpcError(
      "rpc_eaushadhi_worker_payload_get",
      new Error("p_expected_workflow_row_version is required"),
      classifyRpcError({ message: "p_expected_workflow_row_version is required" }),
    );
  }
  return asFirst(
    await callRpc("rpc_eaushadhi_worker_payload_get", {
      p_product_id: id,
      p_expected_workflow_row_version: version,
    }),
  );
}

export async function fetchWorkerContentGet(productId, expectedWorkflowRowVersion) {
  const id = Number(optionId(productId));
  const version = Number(expectedWorkflowRowVersion);
  if (!Number.isInteger(id) || id <= 0) {
    throw new EaushadhiRpcError(
      "rpc_eaushadhi_worker_content_get",
      new Error("p_product_id is required"),
      classifyRpcError({ message: "p_product_id is required" }),
    );
  }
  if (!Number.isInteger(version)) {
    throw new EaushadhiRpcError(
      "rpc_eaushadhi_worker_content_get",
      new Error("p_expected_workflow_row_version is required"),
      classifyRpcError({ message: "p_expected_workflow_row_version is required" }),
    );
  }
  return asFirst(
    await callRpc("rpc_eaushadhi_worker_content_get", {
      p_product_id: id,
      p_expected_workflow_row_version: version,
    }),
  );
}

export async function fetchWorkerRunBegin(
  productId,
  expectedWorkflowRowVersion,
  expectedContentHash,
  expectedPayloadHash,
  startContext,
) {
  return asFirst(
    await callRpc("rpc_eaushadhi_worker_run_begin", {
      p_product_id: Number(optionId(productId)),
      p_expected_workflow_row_version: Number(expectedWorkflowRowVersion),
      p_expected_content_hash: expectedContentHash,
      p_expected_payload_hash: expectedPayloadHash ?? null,
      p_start_context: startContext ?? {},
    }),
  );
}

export async function fetchWorkerRunResume(runId, expectedWorkflowRowVersion, expectedContentHash) {
  return asFirst(
    await callRpc("rpc_eaushadhi_worker_run_resume", {
      p_run_id: runId,
      p_expected_workflow_row_version: Number(expectedWorkflowRowVersion),
      p_expected_content_hash: expectedContentHash,
    }),
  );
}

export async function fetchWorkerMarkEntered(
  runId,
  expectedWorkflowRowVersion,
  expectedContentHash,
  portalProductRef,
  enteredAudit,
) {
  return asFirst(
    await callRpc("rpc_eaushadhi_worker_mark_entered", {
      p_run_id: runId,
      p_expected_workflow_row_version: Number(expectedWorkflowRowVersion),
      p_expected_content_hash: expectedContentHash,
      p_portal_product_ref: portalProductRef ?? null,
      p_entered_audit: enteredAudit ?? {},
    }),
  );
}

export async function fetchWorkerMarkPortalVerified(
  runId,
  expectedWorkflowRowVersion,
  expectedContentHash,
  compareReport,
) {
  return asFirst(
    await callRpc("rpc_eaushadhi_worker_mark_portal_verified", {
      p_run_id: runId,
      p_expected_workflow_row_version: Number(expectedWorkflowRowVersion),
      p_expected_content_hash: expectedContentHash,
      p_compare_report: compareReport,
    }),
  );
}

export async function loadProductWorkspace(productId) {
  const id = Number(optionId(productId));
  const [
    review,
    lines,
    actions,
    evidence,
    issues,
    copy,
    classification,
    classificationTypeOptions,
    dossierPortalFields,
    portalText,
    referenceMappings,
    unlinkedLines,
    classicalReference,
    recipeState,
  ] = await Promise.all([
    fetchProductReview(id),
    fetchReviewQueue(id),
    fetchProductActions(id),
    fetchEvidenceStatus(id),
    fetchProductIssues(id),
    fetchApprovedProductCopy(id).catch(() => null),
    fetchProductClassificationReview(id),
    fetchProductClassificationOptions("PRODUCT_TYPE"),
    fetchProductDossierPortalFields(id).catch(() => null),
    fetchProductPortalText(id).catch(() => null),
    fetchReferenceMappings(id),
    fetchUnlinkedLines(id).catch(() => null),
    loadClassicalReference(id),
    // if the recipe's status cannot be read, it counts as not approved
    fetchRecipeState(id).catch(() => ({ product_id: Number(id), recipe_status: "UNKNOWN" })),
  ]);
  const typeId =
    optionId(classification?.selected_product_type_option_id) ??
    optionId(classification?.suggested_product_type_option_id);
  let classificationCategoryOptions = [];
  let classificationSubtypeOptions = [];
  if (typeId) {
    [classificationCategoryOptions, classificationSubtypeOptions] = await Promise.all([
      fetchProductClassificationOptions("PRODUCT_CATEGORY", typeId),
      fetchProductClassificationOptions("PRODUCT_SUBTYPE", typeId),
  ]);
  }
  return {
    review,
    lines,
    actions,
    evidence,
    issues,
    copy,
    classification,
    dossierPortalFields,
    portalText,
    referenceMappings,
    unlinkedLines,
    classicalReference,
    recipeState,
    classificationOptions: {
      PRODUCT_TYPE: classificationTypeOptions,
      PRODUCT_CATEGORY: classificationCategoryOptions,
      PRODUCT_SUBTYPE: classificationSubtypeOptions,
    },
  };
}

export async function addReferenceYoga({ textId, chapter, yoga, page }) {
  return asFirst(
    await callRpc("rpc_eaushadhi_reference_yoga_add_v1", { p_text_id: Number(textId), p_chapter: chapter, p_yoga: yoga, p_page: page }),
  );
}
