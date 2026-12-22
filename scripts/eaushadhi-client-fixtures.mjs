/**
 * Mock-network fixtures for the e-Aushadhi client tests. Shapes mirror the deployed SQL exactly
 * (supabase/migrations/20261221120000_eaushadhi_server_final_projection.sql, regulatory.eaushadhi_readiness_json_v1).
 * Nothing here is production data; product names are synthetic. No test using these may reach the network.
 */

const b = (category, code) => ({ category, code });

export function stage(name, over = {}) {
  const base = {
    stage: name,
    applicable: true,
    preparation_status: "PREPARED",
    validation_status: "VALID",
    approval_status: "NOT_VERIFIED",
    portal_ready: false,
    portal_status: "NOT_STARTED",
    required_count: 1,
    complete_count: 0,
    verified_count: 0,
    in_review_count: 0,
    blockers: [],
    active_run_id: null,
    last_outcome: null,
    portal_verified_at: null,
    evidence_reference: null,
    row_version: 1,
    content_hash: null,
    data_ready: false,
    execution_authorized: false,
    executable: false,
  };
  if (name === "COMPOSITION") Object.assign(base, { governed_line_count: 3, portal_match_count: 0, content_hash: "ch-cp" });
  if (name === "QC_REGISTER") Object.assign(base, { readiness_status: "NOT_READY", provisional_laboratory: false, content_hash: "ch-qc" });
  return { ...base, ...over };
}

export function item(id, over = {}) {
  const base = {
    product_id: id,
    canonical_product_name: `Synthetic Product ${id}`,
    licence_identity: {
      product_id: id,
      portal_product_name: `Synthetic Product ${id}`,
      in_dossier_scope: true,
      in_licensed_scope: true,
      product_record_exists: true,
      duplicate_name_count: 1,
      identity_ok: true,
      dossier_status: "READY",
      approved_product_copy_current: true,
      licence_number_source: "NOT_MODELLED_IN_SCHEMA",
    },
    system_of_medicine: "Ayurveda",
    classification: "Classical",
    source_status: "COMPLETE",
    attachment_status: {
      required_count: 1,
      complete_count: 1,
      approved_product_copy: "REGISTERED",
      approved_product_copy_integrity: "CLAIMED_DIGEST_ONLY_NOT_BYTE_VERIFIED",
      shelf_life_support_document: "NOT_REQUIRED",
      shelf_life_support_document_integrity: null,
      blockers: [],
    },
    terminology_status: "VERIFIED",
    terminology_detail: { lines: 3, verified: 3, candidate_only: 0, missing: 0 },
    verification_status: "NOT_STARTED",
    approval_status: "NOT_STARTED",
    product_details: stage("PRODUCT_DETAILS"),
    composition: stage("COMPOSITION"),
    qc_register: stage("QC_REGISTER"),
    overall_status: "PENDING_VERIFICATION",
    portal_ready: false,
    blockers: [b("PENDING_VERIFICATION", "PRODUCT_DETAILS_AWAITING_REVIEW")],
    next_required_action: "SAVE_FOR_REVIEW",
    row_version: 1,
    content_hash: { product_details: null, composition: "ch-cp", qc_register: "ch-qc" },
    evidence_timestamps: { product_details_portal_verified_at: null, composition_portal_verified_at: null, qc_register_portal_verified_at: null },
  };
  return { ...base, ...over };
}

export function proprietaryMissingSupport(id) {
  return item(id, {
    classification: "Proprietary",
    system_of_medicine: "Siddha",
    attachment_status: {
      required_count: 2,
      complete_count: 1,
      approved_product_copy: "REGISTERED",
      approved_product_copy_integrity: "CLAIMED_DIGEST_ONLY_NOT_BYTE_VERIFIED",
      shelf_life_support_document: "MISSING",
      shelf_life_support_document_integrity: "MISSING",
      blockers: [b("MISSING_DATA", "SHELF_LIFE_SUPPORT_DOCUMENT_MISSING")],
    },
    overall_status: "MISSING_DATA",
    blockers: [b("MISSING_DATA", "SHELF_LIFE_SUPPORT_DOCUMENT_MISSING")],
    next_required_action: "REGISTER_REQUIRED_DOCUMENT",
  });
}

export const ACTOR = "00000000-0000-4000-8000-000000000001";
export const OTHER_ACTOR = "00000000-0000-4000-8000-000000000002";
export const DIGEST_A = "a".repeat(64);
export const DIGEST_B = "b".repeat(64);

/** attachment_status.supporting_document_detail exactly as the deployed server emits it (migration 20261221150000). */
export function supportDetail(over = {}) {
  return { applies: true, available: true, unavailable_reason: null, current: null, history: [], ...over };
}
export function supportCurrent(over = {}) {
  return {
    asset_id: 5001,
    original_file_name: "support-document.pdf",
    file_size_bytes: 22,
    claimed_sha256: DIGEST_A,
    registered_at: "2026-12-21T08:00:00+00:00",
    registered_by_user_id: ACTOR,
    verified_at: null,
    verified_by_user_id: null,
    verified_sha256: null,
    verified_size_bytes: null,
    ...over,
  };
}
export function supportHistory(over = {}) {
  return { asset_id: 4001, original_file_name: "older-study.pdf", registered_at: "2026-12-10T08:00:00+00:00", superseded_at: "2026-12-15T08:00:00+00:00", last_state: "VERIFIED", ...over };
}
/** Full product readiness (the only response that carries the detail) from an inventory-shaped item. */
export function readinessWithDetail(it, detail, over = {}) {
  return { ...it, attachment_status: { ...it.attachment_status, supporting_document_detail: detail, ...(over.attachment || {}) }, as_of: "2026-12-21T09:00:00+00:00" };
}

export function product262() {
  return item(262, {
    canonical_product_name: "Karpooradi Thailam",
    classification: "Proprietary",
    attachment_status: {
      required_count: 2,
      complete_count: 1,
      approved_product_copy: "REGISTERED",
      approved_product_copy_integrity: "CLAIMED_DIGEST_ONLY_NOT_BYTE_VERIFIED",
      shelf_life_support_document: "MISSING",
      shelf_life_support_document_integrity: "MISSING",
      blockers: [b("MISSING_DATA", "SHELF_LIFE_SUPPORT_DOCUMENT_MISSING")],
    },
    product_details: stage("PRODUCT_DETAILS", { approval_status: "APPROVED", portal_status: "PORTAL_VERIFIED", verified_count: 1, complete_count: 1 }),
    composition: stage("COMPOSITION", { approval_status: "APPROVED", portal_status: "PORTAL_VERIFIED", verified_count: 3, complete_count: 3, portal_match_count: 3 }),
    qc_register: stage("QC_REGISTER", { approval_status: "APPROVED", portal_status: "SAVE_CONFIRMED_PENDING_VERIFICATION", last_outcome: "SAVE_AMBIGUOUS" }),
    overall_status: "EXECUTION_BLOCKED",
    blockers: [b("EXECUTION", "AMBIGUOUS_SAVE_UNRECONCILED"), b("MISSING_DATA", "SHELF_LIFE_SUPPORT_DOCUMENT_MISSING")],
    next_required_action: "RECONCILE_PORTAL_OUTCOME",
  });
}

export const LEGACY_WORKLIST_262 = Object.freeze({ product_id: 262, product_name: "Karpooradi Thailam", entry_status: "DONE", overall: "DONE" });

export function inventoryPage(items, { total = items.length, limit = 50, offset = 0, afterProductId = null, asOf = "2026-12-21T09:00:00+00:00" } = {}) {
  const last = items.length ? items[items.length - 1].product_id : null;
  return {
    as_of: asOf,
    total,
    limit,
    offset: afterProductId == null ? offset : null,
    returned: items.length,
    next_cursor: items.length === limit ? last : null,
    items,
  };
}

export function summary(over = {}) {
  const base = {
    as_of: "2026-12-21T09:00:00+00:00",
    total_licensed_products: 931,
    source_complete_count: 40,
    verification_complete_count: 2,
    approval_complete_count: 1,
    portal_ready_count: 0,
    product_details_verified_count: 1,
    composition_verified_count: 1,
    qc_register_verified_count: 0,
    fully_complete_count: 0,
    blocked_count: 1,
    blocker_breakdown: [
      { category: "MISSING_DATA", code: "SHELF_LIFE_SUPPORT_DOCUMENT_MISSING", products: 132 },
      { category: "MISSING_DATA", code: "TERMINOLOGY_MAPPING_MISSING", products: 700 },
      { category: "EXECUTION", code: "AMBIGUOUS_SAVE_UNRECONCILED", products: 1 },
    ],
    classification_breakdown: [
      { classification: "Classical", system_of_medicine: "Ayurveda", total: 799, fully_complete: 0 },
      { classification: "Proprietary", system_of_medicine: "Siddha", total: 132, fully_complete: 0 },
    ],
    percentages: {
      denominator: 931,
      source_complete: { status: "AVAILABLE", value: 4.3 },
      verification_complete: { status: "AVAILABLE", value: 0.21 },
      approval_complete: { status: "AVAILABLE", value: 0.11 },
      fully_complete: { status: "AVAILABLE", value: 0 },
    },
    overall_status_partition: {
      IDENTITY_CONFLICT: 0,
      COMPLETE: 0,
      EXECUTION_BLOCKED: 1,
      MISSING_DATA: 930,
      PENDING_VERIFICATION: 0,
      PENDING_APPROVAL: 0,
      PORTAL_ENTRY_PENDING: 0,
    },
    partition_total: 931,
    stage_portal_ready_counts: { product_details: 0, composition: 0, qc_register: 0 },
    active_run_product_count: 0,
    count_semantics: { partition: "exclusive", overlapping: "not additive", subset: "fully_complete subset" },
  };
  return { ...base, ...over };
}

export function prepareResponse({ ids, eligible = ids, skipped = [], key, replayed = false }) {
  return {
    success: true,
    product_id: null,
    stage: "PREPARATION",
    resulting_row_version: null,
    validation_result: { valid: true },
    blockers: [],
    resulting_status: eligible.length ? "PREPARED" : "NOTHING_TO_PREPARE",
    actor_user_id: "00000000-0000-4000-8000-000000000001",
    reason: "synthetic",
    idempotency_key: key,
    requested_product_ids: ids,
    eligible_product_ids: eligible,
    skipped,
    created: { workflow: eligible.length, product_review: eligible.length, classification_review: eligible.length, line_review: eligible.length * 3 },
    preserved_verified_rows: 0,
    replayed,
    audit_event_id: replayed ? undefined : 9001,
  };
}

export function registerResponse({ productId, assetId = 5001, replayed = false }) {
  return {
    success: true,
    product_id: productId,
    stage: "ATTACHMENTS",
    resulting_row_version: null,
    validation_result: { valid: true },
    blockers: [],
    resulting_status: "REGISTERED_UNVERIFIED",
    integrity_state: "REGISTERED_UNVERIFIED",
    document_asset_id: assetId,
    replaced_asset_id: null,
    actor_user_id: "00000000-0000-4000-8000-000000000001",
    replayed,
    audit_event_id: replayed ? null : 9002,
  };
}

/** A tiny File-like for Node tests (Blob-compatible slice().arrayBuffer()). */
export function pdfFile(name = "support-document.pdf", { type = "application/pdf", body = "%PDF-1.7\nfixture\n%%EOF" } = {}) {
  const blob = new Blob([body], { type });
  return { name, type, size: blob.size, slice: (a, z) => blob.slice(a, z), arrayBuffer: () => blob.arrayBuffer() };
}
