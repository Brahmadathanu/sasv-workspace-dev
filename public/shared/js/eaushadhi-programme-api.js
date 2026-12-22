/**
 * e-Aushadhi programme adapter (client integration of the deployed EA-SERVER-FINAL contract).
 *
 * Thin, DOM-free, dependency-injected adapter for exactly six deployed app RPCs and one Edge Function:
 *   rpc_eaushadhi_product_inventory_v1, rpc_eaushadhi_product_readiness_v1, rpc_eaushadhi_programme_summary_v1,
 *   rpc_eaushadhi_error_classify_v1, rpc_eaushadhi_prepare_stage_rows_v1, rpc_eaushadhi_register_supporting_document_v1,
 *   POST eaushadhi-support-doc-verify.
 *
 * Contract rules enforced here (docs/eaushadhi/SERVER_FINAL_CONTRACT_20261220.md):
 *  - exact named parameters, no direct table/view access, no service-role call, no invented endpoint;
 *  - server projection is authoritative: nothing here recomputes completion, readiness or hashes;
 *  - missing/invalid response structure fails closed (ProgrammeContractError); a null is never read as zero;
 *  - an unrecognised enum value is preserved verbatim so the UI can show it as "unknown", never as success.
 *
 * No supabase import here on purpose: the page binds the real client (eaushadhi-programme-ui.js) and the Node
 * contract tests bind mocks, so no test can reach the network.
 */

export const INVENTORY_PARAM_NAMES = Object.freeze([
  "p_search",
  "p_licensed_product_id",
  "p_system",
  "p_classification",
  "p_readiness",
  "p_portal_stage",
  "p_portal_stage_state",
  "p_blocker",
  "p_limit",
  "p_offset",
  "p_after_product_id",
]);

export const READINESS_FILTERS = Object.freeze([
  "IDENTITY_CONFLICT",
  "COMPLETE",
  "EXECUTION_BLOCKED",
  "MISSING_DATA",
  "PENDING_VERIFICATION",
  "PENDING_APPROVAL",
  "PORTAL_ENTRY_PENDING",
  "PORTAL_READY",
]);
export const OVERALL_STATUSES = Object.freeze(READINESS_FILTERS.filter((v) => v !== "PORTAL_READY"));
export const PORTAL_STAGES = Object.freeze(["PRODUCT_DETAILS", "COMPOSITION", "QC_REGISTER"]);
export const PORTAL_STAGE_STATES = Object.freeze(["VERIFIED", "NOT_VERIFIED"]);
export const BLOCKER_CATEGORIES = Object.freeze([
  "IDENTITY",
  "MISSING_DATA",
  "PENDING_VERIFICATION",
  "PENDING_APPROVAL",
  "STALE",
  "EXECUTION",
  "IN_FLIGHT",
]);
export const SUPPORT_DOCUMENT_STATES = Object.freeze([
  "MISSING",
  "INACTIVE",
  "BYTES_MISMATCH",
  "OBJECT_MISSING",
  "OBJECT_CHANGED",
  "VERIFIED",
  "REGISTERED_UNVERIFIED",
]);
export const ERROR_CLASSES = Object.freeze([
  "PERMISSION_DENIED",
  "INVALID_INPUT",
  "MISSING_EVIDENCE",
  "STALE_ROW_VERSION",
  "APPROVAL_CONFLICT",
  "INVALID_TRANSITION",
  "ACTIVE_RUN_CONFLICT",
  "AMBIGUOUS_PORTAL_OUTCOME",
  "ALREADY_COMPLETE",
  "NOT_FOUND",
  "CONTENT_CHANGED",
  "UNCLASSIFIED",
]);
export const SKIP_REASONS = Object.freeze(["PRODUCT_NOT_FOUND", "NOT_IN_SCOPE", "NO_VERIFIED_SOURCE"]);

export const MAX_PAGE_SIZE = 200;
export const MIN_BULK_PRODUCTS = 1;
export const MAX_BULK_PRODUCTS = 500;
export const MIN_REASON_LENGTH = 10;
export const MAX_SUPPORT_PDF_BYTES = 20 * 1024 * 1024;
export const SUPPORT_DOCUMENT_FILE_NAME = /^[A-Za-z0-9_.-]{5,150}\.pdf$/i;
export const SUPPORT_VERIFY_FUNCTION = "eaushadhi-support-doc-verify";

export class ProgrammeContractError extends Error {
  constructor(where, detail) {
    super(`Server response for ${where} did not match the expected contract: ${detail}`);
    this.name = "ProgrammeContractError";
    this.where = where;
    this.detail = detail;
  }
}

export class ProgrammeInputError extends Error {
  constructor(message, field = null) {
    super(message);
    this.name = "ProgrammeInputError";
    this.field = field;
  }
}

/** Thrown for any RPC/Edge failure; carries the raw SQLSTATE/message for classification. */
export class ProgrammeRequestError extends Error {
  constructor(operation, original, { status = null } = {}) {
    super(original?.message || `${operation} failed`);
    this.name = "ProgrammeRequestError";
    this.operation = operation;
    this.original = original || null;
    this.sqlstate = original?.code || original?.errcode || null;
    this.status = status;
    this.aborted = original?.name === "AbortError" || original?.aborted === true;
  }
}

const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isPositiveInt = (v) => Number.isInteger(v) && v > 0;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA256_RE = /^[0-9a-f]{64}$/i;

function need(cond, where, detail) {
  if (!cond) throw new ProgrammeContractError(where, detail);
}

function keysOf(obj) {
  return isPlainObject(obj) ? Object.keys(obj) : [];
}

/* -------------------------------------------------------------------------------------------- *
 * Response validators (fail closed). Extra keys are not an error but are reported so the page can
 * show a "server added fields this client does not know" notice instead of silently using them.
 * -------------------------------------------------------------------------------------------- */

const STAGE_KEYS = [
  "stage",
  "applicable",
  "preparation_status",
  "validation_status",
  "approval_status",
  "portal_ready",
  "portal_status",
  "required_count",
  "complete_count",
  "verified_count",
  "in_review_count",
  "blockers",
  "active_run_id",
  "last_outcome",
  "portal_verified_at",
  "evidence_reference",
  "row_version",
  "content_hash",
  "execution_authorized",
];
const STAGE_OPTIONAL_KEYS = [
  "data_ready",
  "executable",
  "readiness_status",
  "provisional_laboratory",
  "governed_line_count",
  "portal_match_count",
];
const ITEM_KEYS = [
  "product_id",
  "canonical_product_name",
  "licence_identity",
  "system_of_medicine",
  "classification",
  "source_status",
  "attachment_status",
  "terminology_status",
  "terminology_detail",
  "verification_status",
  "approval_status",
  "product_details",
  "composition",
  "qc_register",
  "overall_status",
  "portal_ready",
  "blockers",
  "next_required_action",
  "row_version",
  "content_hash",
  "evidence_timestamps",
];

function validateBlockers(list, where) {
  need(Array.isArray(list), where, "blockers must be an array");
  return list.map((b, i) => {
    need(isPlainObject(b) && typeof b.category === "string" && typeof b.code === "string", where, `blockers[${i}] needs category and code`);
    return { category: b.category, code: b.code, knownCategory: BLOCKER_CATEGORIES.includes(b.category) };
  });
}

function validateStage(stage, expectedName, where) {
  need(isPlainObject(stage), where, `${expectedName} stage object missing`);
  for (const k of STAGE_KEYS) need(k in stage, where, `${expectedName}.${k} missing`);
  need(stage.stage === expectedName, where, `${expectedName}.stage is ${String(stage.stage)}`);
  need(stage.applicable === true, where, `${expectedName} must be applicable (no N/A stage exists)`);
  need(typeof stage.portal_ready === "boolean", where, `${expectedName}.portal_ready must be boolean`);
  need(typeof stage.execution_authorized === "boolean", where, `${expectedName}.execution_authorized must be boolean`);
  const known = new Set([...STAGE_KEYS, ...STAGE_OPTIONAL_KEYS]);
  return {
    ...stage,
    blockers: validateBlockers(stage.blockers, `${where}.${expectedName}`),
    unknownFields: keysOf(stage).filter((k) => !known.has(k)),
  };
}

export function validateReadinessItem(item, where = "readiness item") {
  need(isPlainObject(item), where, "item is not an object");
  for (const k of ITEM_KEYS) need(k in item, where, `${k} missing`);
  need(isPositiveInt(item.product_id), where, "product_id must be a positive integer");
  need(OVERALL_STATUSES.includes(item.overall_status) || typeof item.overall_status === "string", where, "overall_status missing");
  need(typeof item.portal_ready === "boolean", where, "portal_ready must be boolean");
  need(isPlainObject(item.attachment_status), where, "attachment_status missing");
  need(isPlainObject(item.terminology_detail), where, "terminology_detail missing");
  need(isPlainObject(item.licence_identity), where, "licence_identity missing");
  const known = new Set([...ITEM_KEYS, "as_of"]);
  return {
    ...item,
    attachment_status: {
      ...item.attachment_status,
      blockers: validateBlockers(item.attachment_status.blockers ?? [], `${where}.attachment_status`),
    },
    product_details: validateStage(item.product_details, "PRODUCT_DETAILS", where),
    composition: validateStage(item.composition, "COMPOSITION", where),
    qc_register: validateStage(item.qc_register, "QC_REGISTER", where),
    blockers: validateBlockers(item.blockers, where),
    unknownFields: keysOf(item).filter((k) => !known.has(k)),
  };
}

export function validateInventory(resp, request = {}) {
  const where = "product inventory";
  need(isPlainObject(resp), where, "response is not an object");
  for (const k of ["as_of", "total", "limit", "returned", "items"]) need(k in resp, where, `${k} missing`);
  need(Number.isInteger(resp.total) && resp.total >= 0, where, "total must be a non-negative integer");
  need(Number.isInteger(resp.limit) && resp.limit >= 1 && resp.limit <= MAX_PAGE_SIZE, where, "limit out of range");
  need(Array.isArray(resp.items), where, "items must be an array");
  need(resp.returned === resp.items.length, where, "returned does not equal items.length");
  need(resp.items.length <= resp.limit, where, "more items than limit");
  const items = resp.items.map((it, i) => validateReadinessItem(it, `inventory.items[${i}]`));
  let prev = 0;
  for (const it of items) {
    need(it.product_id > prev, where, "items are not in ascending product_id order");
    prev = it.product_id;
  }
  if (request.afterProductId != null && items.length) {
    need(items[0].product_id > request.afterProductId, where, "page does not follow the cursor");
  }
  need(resp.next_cursor == null || isPositiveInt(resp.next_cursor), where, "next_cursor must be null or a positive integer");
  return {
    asOf: resp.as_of,
    total: resp.total,
    limit: resp.limit,
    offset: resp.offset ?? null,
    returned: resp.returned,
    nextCursor: resp.next_cursor ?? null,
    items,
    unknownFields: keysOf(resp).filter((k) => !["as_of", "total", "limit", "offset", "returned", "next_cursor", "items"].includes(k)),
  };
}

/* ---- attachment_status.supporting_document_detail (deployed 22 Dec 2026, migration 20261221150000) ----
 * Required on the FULL product readiness response only. Inventory and summary deliberately do not carry it, so
 * validateReadinessItem (shared with inventory) does not ask for it. Structure is validated strictly and fails closed;
 * agreement with the canonical document state is judged separately by the model (supportDocumentView). */
const SUPPORT_DETAIL_KEYS = ["applies", "available", "unavailable_reason", "current", "history"];
const SUPPORT_CURRENT_KEYS = ["asset_id", "original_file_name", "file_size_bytes", "claimed_sha256", "registered_at", "registered_by_user_id", "verified_at", "verified_by_user_id", "verified_sha256", "verified_size_bytes"];
const SUPPORT_HISTORY_KEYS = ["asset_id", "original_file_name", "registered_at", "superseded_at", "last_state"];
export const SUPPORT_HISTORY_LIMIT = 20;
const isSafePositiveInt = (v) => Number.isSafeInteger(v) && v > 0;
const isSafeNonNegInt = (v) => Number.isSafeInteger(v) && v >= 0;
const TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/;
const isTimestamp = (v) => typeof v === "string" && TIMESTAMP_RE.test(v) && !Number.isNaN(Date.parse(v));

function exactKeys(obj, keys, where, label) {
  need(isPlainObject(obj), where, `${label} must be an object`);
  for (const k of keys) need(k in obj, where, `${label}.${k} missing`);
  const extra = keysOf(obj).filter((k) => !keys.includes(k));
  need(extra.length === 0, where, `${label} has unexpected field ${extra[0]}`);
}
const nullOr = (v, test) => v === null || test(v);

export function validateSupportingDocumentDetail(detail, where = "supporting document detail") {
  exactKeys(detail, SUPPORT_DETAIL_KEYS, where, "supporting_document_detail");
  need(detail.applies === true || detail.applies === false || detail.applies === null, where, "applies must be true, false or null");
  need(typeof detail.available === "boolean", where, "available must be a boolean");
  need(detail.unavailable_reason === null || typeof detail.unavailable_reason === "string", where, "unavailable_reason must be null or text");
  let current = null;
  if (detail.current !== null) {
    const c = detail.current;
    exactKeys(c, SUPPORT_CURRENT_KEYS, where, "current");
    need(isSafePositiveInt(c.asset_id), where, "current.asset_id must be a positive safe integer");
    need(nullOr(c.original_file_name, (v) => typeof v === "string"), where, "current.original_file_name must be text or null");
    need(nullOr(c.file_size_bytes, isSafeNonNegInt), where, "current.file_size_bytes must be a non-negative integer or null");
    need(nullOr(c.claimed_sha256, (v) => typeof v === "string" && SHA256_RE.test(v)), where, "current.claimed_sha256 must be a SHA-256 digest or null");
    need(nullOr(c.verified_sha256, (v) => typeof v === "string" && SHA256_RE.test(v)), where, "current.verified_sha256 must be a SHA-256 digest or null");
    need(nullOr(c.verified_size_bytes, isSafeNonNegInt), where, "current.verified_size_bytes must be a non-negative integer or null");
    for (const k of ["registered_at", "verified_at"]) need(nullOr(c[k], isTimestamp), where, `current.${k} must be a timestamp or null`);
    for (const k of ["registered_by_user_id", "verified_by_user_id"]) need(nullOr(c[k], (v) => typeof v === "string" && UUID_RE.test(v)), where, `current.${k} must be an id or null`);
    current = { ...c };
  }
  need(Array.isArray(detail.history), where, "history must be an array");
  need(detail.history.length <= SUPPORT_HISTORY_LIMIT, where, `history has more than ${SUPPORT_HISTORY_LIMIT} entries`);
  const history = detail.history.map((h, i) => {
    const label = `history[${i}]`;
    exactKeys(h, SUPPORT_HISTORY_KEYS, where, label);
    need(isSafePositiveInt(h.asset_id), where, `${label}.asset_id must be a positive safe integer`);
    need(nullOr(h.original_file_name, (v) => typeof v === "string"), where, `${label}.original_file_name must be text or null`);
    for (const k of ["registered_at", "superseded_at"]) need(nullOr(h[k], isTimestamp), where, `${label}.${k} must be a timestamp or null`);
    need(nullOr(h.last_state, (v) => typeof v === "string"), where, `${label}.last_state must be text or null`);
    return { ...h };
  });
  return { applies: detail.applies, available: detail.available, unavailable_reason: detail.unavailable_reason, current, history };
}

export function validateReadiness(resp, requestedProductId) {
  const where = "product readiness";
  const item = validateReadinessItem(resp, where);
  need("as_of" in resp, where, "as_of missing");
  need(item.product_id === Number(requestedProductId), where, `response is for product ${item.product_id}, requested ${requestedProductId}`);
  need("supporting_document_detail" in item.attachment_status, where, "attachment_status.supporting_document_detail missing");
  const detail = validateSupportingDocumentDetail(item.attachment_status.supporting_document_detail, where);
  return { ...item, attachment_status: { ...item.attachment_status, supporting_document_detail: detail }, asOf: resp.as_of };
}

const SUMMARY_COUNT_KEYS = [
  "total_licensed_products",
  "source_complete_count",
  "verification_complete_count",
  "approval_complete_count",
  "portal_ready_count",
  "product_details_verified_count",
  "composition_verified_count",
  "qc_register_verified_count",
  "fully_complete_count",
  "blocked_count",
  "partition_total",
  "active_run_product_count",
];
const PERCENT_KEYS = ["source_complete", "verification_complete", "approval_complete", "fully_complete"];

export function validateSummary(resp) {
  const where = "programme summary";
  need(isPlainObject(resp), where, "response is not an object");
  need("as_of" in resp, where, "as_of missing");
  for (const k of SUMMARY_COUNT_KEYS) {
    need(k in resp, where, `${k} missing`);
    need(Number.isInteger(resp[k]) && resp[k] >= 0, where, `${k} must be a non-negative integer (null is not zero)`);
  }
  need(Array.isArray(resp.blocker_breakdown), where, "blocker_breakdown must be an array");
  const blockerBreakdown = resp.blocker_breakdown.map((b, i) => {
    need(isPlainObject(b) && typeof b.category === "string" && typeof b.code === "string" && Number.isInteger(b.products), where, `blocker_breakdown[${i}] malformed`);
    return { category: b.category, code: b.code, products: b.products };
  });
  need(Array.isArray(resp.classification_breakdown), where, "classification_breakdown must be an array");
  const partition = resp.overall_status_partition;
  need(isPlainObject(partition), where, "overall_status_partition missing");
  let sum = 0;
  for (const status of OVERALL_STATUSES) {
    need(Number.isInteger(partition[status]) && partition[status] >= 0, where, `partition.${status} missing or invalid`);
    sum += partition[status];
  }
  need(sum === resp.partition_total, where, "partition does not sum to partition_total");
  need(resp.partition_total === resp.total_licensed_products, where, "partition_total does not equal total_licensed_products");
  const pct = resp.percentages;
  need(isPlainObject(pct) && Number.isInteger(pct.denominator), where, "percentages.denominator missing");
  const percentages = {};
  for (const k of PERCENT_KEYS) {
    const entry = pct[k];
    need(isPlainObject(entry) && (entry.status === "AVAILABLE" || entry.status === "UNAVAILABLE"), where, `percentages.${k}.status invalid`);
    if (entry.status === "AVAILABLE") need(typeof entry.value === "number" && Number.isFinite(entry.value), where, `percentages.${k}.value must be a number when AVAILABLE`);
    else need(entry.value === null, where, `percentages.${k}.value must be null when UNAVAILABLE`);
    percentages[k] = { status: entry.status, value: entry.status === "AVAILABLE" ? entry.value : null };
  }
  const stageReady = resp.stage_portal_ready_counts;
  need(isPlainObject(stageReady), where, "stage_portal_ready_counts missing");
  for (const k of ["product_details", "composition", "qc_register"]) need(Number.isInteger(stageReady[k]), where, `stage_portal_ready_counts.${k} missing`);
  need(isPlainObject(resp.count_semantics), where, "count_semantics missing");
  const known = new Set([...SUMMARY_COUNT_KEYS, "as_of", "blocker_breakdown", "classification_breakdown", "percentages", "overall_status_partition", "stage_portal_ready_counts", "count_semantics"]);
  return {
    asOf: resp.as_of,
    counts: Object.fromEntries(SUMMARY_COUNT_KEYS.map((k) => [k, resp[k]])),
    blockerBreakdown,
    classificationBreakdown: resp.classification_breakdown,
    percentages: { denominator: pct.denominator, ...percentages },
    partition: Object.fromEntries(OVERALL_STATUSES.map((s) => [s, partition[s]])),
    stagePortalReady: { ...stageReady },
    countSemantics: resp.count_semantics,
    unknownFields: keysOf(resp).filter((k) => !known.has(k)),
  };
}

export function validateClassification(resp) {
  const where = "error classification";
  need(isPlainObject(resp) && typeof resp.class === "string" && typeof resp.retryable === "boolean", where, "expected {class, retryable}");
  return { class: ERROR_CLASSES.includes(resp.class) ? resp.class : "UNCLASSIFIED", retryable: resp.retryable === true, serverClass: resp.class };
}

function validateMutationEnvelope(resp, where) {
  need(isPlainObject(resp), where, "response is not an object");
  need(typeof resp.success === "boolean", where, "success flag missing");
  need(isPlainObject(resp.validation_result) && typeof resp.validation_result.valid === "boolean", where, "validation_result.valid missing");
  need(Array.isArray(resp.blockers), where, "blockers missing");
  need(typeof resp.replayed === "boolean", where, "replayed flag missing");
  return resp;
}

export function validatePrepareResult(resp, request) {
  const where = "prepare stage rows";
  validateMutationEnvelope(resp, where);
  need(resp.success === true && resp.validation_result.valid === true, where, "server did not report a valid success");
  need(Array.isArray(resp.requested_product_ids) && Array.isArray(resp.eligible_product_ids), where, "requested/eligible id lists missing");
  need(Array.isArray(resp.skipped), where, "skipped list missing");
  const skipped = resp.skipped.map((s, i) => {
    need(isPlainObject(s) && isPositiveInt(s.product_id) && typeof s.reason === "string", where, `skipped[${i}] malformed`);
    return { product_id: s.product_id, reason: s.reason, knownReason: SKIP_REASONS.includes(s.reason) };
  });
  const created = resp.created;
  need(isPlainObject(created), where, "created counts missing");
  for (const k of ["workflow", "product_review", "classification_review", "line_review"]) need(Number.isInteger(created[k]) && created[k] >= 0, where, `created.${k} missing`);
  need(Number.isInteger(resp.preserved_verified_rows) && resp.preserved_verified_rows >= 0, where, "preserved_verified_rows missing");
  if (request?.productIds) {
    const sent = [...new Set(request.productIds)].sort((a, b) => a - b);
    need(JSON.stringify(sent) === JSON.stringify(resp.requested_product_ids), where, "server echoed a different product list than was sent");
  }
  need(resp.eligible_product_ids.length + skipped.length === resp.requested_product_ids.length, where, "eligible + skipped does not equal requested");
  return {
    requested: resp.requested_product_ids,
    eligible: resp.eligible_product_ids,
    skipped,
    created: { ...created },
    preservedVerifiedRows: resp.preserved_verified_rows,
    replayed: resp.replayed,
    resultingStatus: resp.resulting_status,
    auditEventId: resp.audit_event_id ?? null,
    actorUserId: resp.actor_user_id ?? null,
    idempotencyKey: resp.idempotency_key ?? null,
  };
}

export function validateRegisterResult(resp, request) {
  const where = "register supporting document";
  validateMutationEnvelope(resp, where);
  need(resp.success === true && resp.validation_result.valid === true, where, "server did not report a valid success");
  need(typeof resp.resulting_status === "string", where, "resulting_status missing");
  need(isPositiveInt(resp.document_asset_id), where, "document_asset_id missing");
  if (request?.productId) need(resp.product_id === request.productId, where, "response is for a different product");
  return {
    productId: resp.product_id,
    assetId: resp.document_asset_id,
    replacedAssetId: resp.replaced_asset_id ?? null,
    resultingStatus: resp.resulting_status,
    integrityState: resp.integrity_state ?? resp.resulting_status,
    replayed: resp.replayed,
    auditEventId: resp.audit_event_id ?? null,
    actorUserId: resp.actor_user_id ?? null,
  };
}

/* -------------------------------------------------------------------------------------------- *
 * Request builders / input validation
 * -------------------------------------------------------------------------------------------- */

/**
 * Exact named parameter object for the inventory RPC. A request uses either offset paging or a keyset cursor,
 * never both: when afterProductId is set the offset is forced to 0 (the server ignores it in that case).
 */
export function buildInventoryParams(filters = {}, { limit = 50, offset = 0, afterProductId = null } = {}) {
  const f = filters || {};
  const text = (v) => {
    if (v == null) return null;
    const s = String(v).trim();
    return s === "" ? null : s;
  };
  const search = text(f.search);
  const readiness = text(f.readiness);
  const stage = text(f.portalStage);
  const stageState = text(f.portalStageState);
  if (readiness !== null && !READINESS_FILTERS.includes(readiness)) throw new ProgrammeInputError(`Unknown status filter: ${readiness}`, "readiness");
  if (stage !== null && !PORTAL_STAGES.includes(stage)) throw new ProgrammeInputError(`Unknown portal stage: ${stage}`, "portalStage");
  if (stageState !== null && !PORTAL_STAGE_STATES.includes(stageState)) throw new ProgrammeInputError(`Unknown portal stage state: ${stageState}`, "portalStageState");
  if (stageState !== null && stage === null) throw new ProgrammeInputError("A stage state filter needs a stage", "portalStageState");
  const n = Number(limit);
  if (!Number.isInteger(n) || n < 1 || n > MAX_PAGE_SIZE) throw new ProgrammeInputError(`Page size must be 1 to ${MAX_PAGE_SIZE}`, "limit");
  if (afterProductId != null && !isPositiveInt(afterProductId)) throw new ProgrammeInputError("Cursor must be a positive product id", "afterProductId");
  const off = Number(offset);
  if (!Number.isInteger(off) || off < 0) throw new ProgrammeInputError("Offset must be zero or more", "offset");
  const productId = f.productId == null || f.productId === "" ? null : Number(f.productId);
  if (productId !== null && !isPositiveInt(productId)) throw new ProgrammeInputError("Product id must be a positive whole number", "productId");
  return {
    p_search: search, // literal substring: never wrapped in wildcards here
    p_licensed_product_id: productId,
    p_system: text(f.system),
    p_classification: text(f.classification),
    p_readiness: readiness,
    p_portal_stage: stage,
    p_portal_stage_state: stageState,
    p_blocker: text(f.blocker),
    p_limit: n,
    p_offset: afterProductId == null ? off : 0,
    p_after_product_id: afterProductId ?? null,
  };
}

export function normalizeProductIds(ids) {
  const out = [];
  const seen = new Set();
  for (const raw of ids || []) {
    const n = Number(raw);
    if (!isPositiveInt(n)) throw new ProgrammeInputError(`Invalid product id: ${String(raw)}`, "productIds");
    if (!seen.has(n)) {
      seen.add(n);
      out.push(n);
    }
  }
  return out.sort((a, b) => a - b);
}

export function validatePrepareInput({ productIds, reason, idempotencyKey }) {
  const ids = normalizeProductIds(productIds);
  if (ids.length < MIN_BULK_PRODUCTS) throw new ProgrammeInputError("Select at least one product.", "productIds");
  if (ids.length > MAX_BULK_PRODUCTS) throw new ProgrammeInputError(`Select at most ${MAX_BULK_PRODUCTS} products per request.`, "productIds");
  const text = String(reason ?? "").trim();
  if (text.length < MIN_REASON_LENGTH) throw new ProgrammeInputError(`Give a reason of at least ${MIN_REASON_LENGTH} characters.`, "reason");
  if (!UUID_RE.test(String(idempotencyKey ?? ""))) throw new ProgrammeInputError("A request key is required.", "idempotencyKey");
  return { productIds: ids, reason: text, idempotencyKey: String(idempotencyKey).toLowerCase() };
}

export function supportDocumentStoragePath(productId, fileName) {
  return `supporting-document/${productId}/${fileName}`;
}

export function validateRegisterInput(input) {
  const productId = Number(input.productId);
  if (!isPositiveInt(productId)) throw new ProgrammeInputError("Invalid product.", "productId");
  const fileName = String(input.originalFileName ?? "");
  if (!SUPPORT_DOCUMENT_FILE_NAME.test(fileName)) {
    throw new ProgrammeInputError("File name must be 5-150 characters of letters, digits, dot, dash or underscore, ending in .pdf.", "originalFileName");
  }
  const path = String(input.storagePath ?? supportDocumentStoragePath(productId, fileName));
  if (path !== supportDocumentStoragePath(productId, fileName)) throw new ProgrammeInputError("Storage path does not match the governed location.", "storagePath");
  if (String(input.mimeType ?? "").toLowerCase().trim() !== "application/pdf") throw new ProgrammeInputError("Only PDF files are accepted.", "mimeType");
  const size = Number(input.fileSizeBytes);
  if (!Number.isInteger(size) || size <= 0) throw new ProgrammeInputError("The file is empty.", "fileSizeBytes");
  if (size > MAX_SUPPORT_PDF_BYTES) throw new ProgrammeInputError("The file is larger than 20 MiB.", "fileSizeBytes");
  if (!SHA256_RE.test(String(input.contentSha256 ?? ""))) throw new ProgrammeInputError("The file digest could not be computed.", "contentSha256");
  const expected = input.expectedCurrentAssetId ?? null;
  if (expected !== null && !isPositiveInt(Number(expected))) throw new ProgrammeInputError("Invalid current document reference.", "expectedCurrentAssetId");
  const reason = String(input.reason ?? "").trim();
  if (reason.length < MIN_REASON_LENGTH) throw new ProgrammeInputError(`Give a reason of at least ${MIN_REASON_LENGTH} characters.`, "reason");
  if (!UUID_RE.test(String(input.idempotencyKey ?? ""))) throw new ProgrammeInputError("A request key is required.", "idempotencyKey");
  return {
    productId,
    storagePath: path,
    originalFileName: fileName,
    mimeType: "application/pdf",
    fileSizeBytes: size,
    contentSha256: String(input.contentSha256).toLowerCase(),
    expectedCurrentAssetId: expected === null ? null : Number(expected),
    reason,
    idempotencyKey: String(input.idempotencyKey).toLowerCase(),
  };
}

/**
 * Client-side PDF screen (convenience only; the server and the Edge verifier re-check everything and the digest here
 * is a claim, never authority). `file` is a File/Blob-like { name, type, size, slice(a,b).arrayBuffer(), arrayBuffer() }.
 */
export async function inspectSupportPdf(file, { digest } = {}) {
  const problems = [];
  if (!file) return { ok: false, problems: ["No file chosen."] };
  const name = String(file.name || "");
  if (!SUPPORT_DOCUMENT_FILE_NAME.test(name)) problems.push("File name must be 5-150 characters of letters, digits, dot, dash or underscore and end in .pdf.");
  if (String(file.type || "").toLowerCase() !== "application/pdf") problems.push("The file type must be PDF.");
  if (!(file.size > 0)) problems.push("The file is empty.");
  if (file.size > MAX_SUPPORT_PDF_BYTES) problems.push("The file is larger than 20 MiB.");
  let headerOk = false;
  if (file.size > 0) {
    const head = new Uint8Array(await file.slice(0, 5).arrayBuffer());
    headerOk = head.length === 5 && head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46 && head[4] === 0x2d;
    if (!headerOk) problems.push("The file does not start with a PDF header.");
  }
  if (problems.length) return { ok: false, problems, name, size: file.size };
  const sha256 = await (digest || sha256Hex)(file);
  return { ok: true, problems: [], name, size: file.size, sha256 };
}

export async function sha256Hex(file) {
  const bytes = await file.arrayBuffer();
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

/* -------------------------------------------------------------------------------------------- *
 * Idempotency intents: one stable UUID per user intent/payload. Released only after a definitive outcome,
 * kept across an unknown outcome so a retry replays the SAME request; a changed payload gets a new key.
 * -------------------------------------------------------------------------------------------- */
export function createIdempotencyRegistry(uuid = () => globalThis.crypto.randomUUID()) {
  const keys = new Map();
  return {
    keyFor(fingerprint) {
      const f = String(fingerprint);
      if (!keys.has(f)) keys.set(f, uuid());
      return keys.get(f);
    },
    release(fingerprint) {
      keys.delete(String(fingerprint));
    },
    clear() {
      keys.clear();
    },
    size() {
      return keys.size;
    },
  };
}

export function prepareFingerprint(productIds, reason) {
  return `prepare:${normalizeProductIds(productIds).join(",")}:${String(reason ?? "").trim()}`;
}

export function registerFingerprint(input) {
  return `register:${input.productId}:${input.originalFileName}:${input.contentSha256}:${input.fileSizeBytes}:${input.expectedCurrentAssetId ?? "none"}:${String(input.reason ?? "").trim()}`;
}

/* -------------------------------------------------------------------------------------------- *
 * Error classification (server authority + safe local fallback; never recursive, never auto-retry)
 * -------------------------------------------------------------------------------------------- */
const FALLBACK_PATTERNS = [
  ["APPROVAL_CONFLICT", /^(FOUR_EYES_|APPROVAL_CONFLICT)/i],
  ["ALREADY_COMPLETE", /^ALREADY_(ROW_VERIFIED|COMPLETE|WITHDRAWN)/i],
  ["AMBIGUOUS_PORTAL_OUTCOME", /ambiguous|SAVE_AMBIGUOUS/i],
  ["ACTIVE_RUN_CONFLICT", /^ACTIVE_RUN|^GATE_ACTIVE_RUN/i],
  ["STALE_ROW_VERSION", /^STALE_ROW_VERSION|^stale /i],
  ["CONTENT_CHANGED", /^CONTENT_CHANGED|^OBJECT_CHANGED|hash changed/i],
  ["NOT_FOUND", /^NOT_FOUND|not found/i],
  ["MISSING_EVIDENCE", /^MISSING_EVIDENCE/i],
  ["INVALID_TRANSITION", /^INVALID_TRANSITION/i],
  ["INVALID_INPUT", /^INVALID_INPUT|^INVALID_PAYLOAD/i],
];

/** Offline classification used only when the classify RPC itself is unavailable. It under-claims: unknown stays UNCLASSIFIED. */
export function fallbackClassify(message, sqlstate) {
  const text = String(message ?? "");
  if (sqlstate === "42501" || /permission|not authenticated|PERMISSION_DENIED|APPROVER_ROLE_REQUIRED|PORTAL_ENTRY_NOT_ENABLED/i.test(text)) {
    return { class: "PERMISSION_DENIED", retryable: false, source: "fallback" };
  }
  for (const [cls, re] of FALLBACK_PATTERNS) {
    if (re.test(text)) return { class: cls, retryable: cls === "STALE_ROW_VERSION" || cls === "CONTENT_CHANGED", source: "fallback" };
  }
  if (sqlstate === "22023") return { class: "INVALID_INPUT", retryable: false, source: "fallback" };
  if (sqlstate === "P0002") return { class: "NOT_FOUND", retryable: false, source: "fallback" };
  return { class: "UNCLASSIFIED", retryable: false, source: "fallback" };
}

/** Short, non-sensitive reference shown for an unclassified failure (never includes tokens or payloads). */
export function issueReference(operation, now = new Date(), rand = Math.random) {
  const stamp = now.toISOString().replace(/[-:T.Z]/g, "").slice(0, 14);
  const suffix = Math.floor(rand() * 0x10000).toString(16).padStart(4, "0").toUpperCase();
  return `EA-${String(operation || "op").replace(/[^A-Za-z0-9]/g, "").slice(0, 12).toUpperCase()}-${stamp}-${suffix}`;
}

/* -------------------------------------------------------------------------------------------- *
 * Edge verifier result mapping
 * -------------------------------------------------------------------------------------------- */
const EDGE_409 = new Set([
  "SUPPORT_DOCUMENT_INACTIVE",
  "OBJECT_MISSING",
  "OBJECT_CHANGED",
  "ASSET_NOT_VERIFIABLE",
  "INVALID_TRANSITION",
  "RECORD_FAILED",
]);

/**
 * Map an Edge response to a UI outcome. `refresh` tells the page to re-read readiness: the server, not this client,
 * decides what counts as verified. `recordedOutcome` is only set from what the server reports it recorded.
 */
export function mapVerifyResponse(httpStatus, body) {
  const code = isPlainObject(body) && typeof body.code === "string" ? body.code : null;
  const ok = isPlainObject(body) && body.ok === true;
  if (httpStatus === 200 && ok) {
    const status = body.integrity_status;
    if (body.already_checked === true) {
      return { kind: "ALREADY_CHECKED", integrityStatus: status ?? null, state: body.state ?? null, refresh: true, recordedOutcome: status === "VERIFIED_BYTES" ? "VERIFIED" : status === "BYTES_MISMATCH" ? "MISMATCH" : "UNKNOWN" };
    }
    if (status === "VERIFIED_BYTES") return { kind: "VERIFIED_BYTES", integrityStatus: status, replayed: body.replayed === true, refresh: true, recordedOutcome: "VERIFIED" };
    if (status === "BYTES_MISMATCH") return { kind: "BYTES_MISMATCH", integrityStatus: status, refresh: true, recordedOutcome: "MISMATCH" };
    return { kind: "UNKNOWN_RESULT", httpStatus, code, refresh: true, recordedOutcome: "UNKNOWN" };
  }
  if (httpStatus === 401) return { kind: "SIGN_IN_REQUIRED", httpStatus, code, refresh: false, recordedOutcome: "NONE" };
  if (httpStatus === 403) return { kind: "FORBIDDEN", httpStatus, code: code || "FORBIDDEN", refresh: false, recordedOutcome: "NONE" };
  if (httpStatus === 404) {
    if (code === "SUPPORT_DOCUMENT_NOT_CURRENT") return { kind: "NOT_CURRENT", httpStatus, code, refresh: true, recordedOutcome: "NONE" };
    if (code === "OBJECT_MISSING") return { kind: "OBJECT_MISSING", httpStatus, code, refresh: true, recordedOutcome: "NONE" };
    return { kind: "NOT_FOUND", httpStatus, code, refresh: true, recordedOutcome: "NONE" };
  }
  if (httpStatus === 409) return { kind: EDGE_409.has(code) ? code : "CONFLICT", httpStatus, code, refresh: true, recordedOutcome: "NONE" };
  if (httpStatus === 422) return { kind: code === "NOT_A_PDF" ? "NOT_A_PDF" : "UNPROCESSABLE", httpStatus, code, refresh: false, recordedOutcome: "NONE" };
  if (httpStatus === 400 || httpStatus === 405) return { kind: "BAD_REQUEST", httpStatus, code, refresh: false, recordedOutcome: "NONE" };
  return { kind: "UNKNOWN_OUTCOME", httpStatus, code, refresh: true, recordedOutcome: "UNKNOWN" };
}

/* -------------------------------------------------------------------------------------------- *
 * The adapter
 * -------------------------------------------------------------------------------------------- */

/**
 * @param {object} deps
 * @param {(name:string,args:object,opts?:{signal?:AbortSignal})=>Promise<{data:any,error:any}>} deps.rpc
 * @param {(expectedUserId?:string|null)=>Promise<string|null>} deps.getAccessToken  resolves the JWT of the signed-in user, or null when signed out or when the signed-in user is not expectedUserId
 * @param {string} deps.functionsBaseUrl  e.g. https://<ref>.supabase.co/functions/v1
 * @param {string} deps.anonKey           the public anon key (apikey header)
 * @param {typeof fetch} [deps.fetch]
 */
export function createProgrammeApi(deps) {
  const { rpc, getAccessToken, functionsBaseUrl, anonKey } = deps;
  const doFetch = deps.fetch || ((...a) => globalThis.fetch(...a));
  let classifying = false;

  async function call(name, args, opts) {
    let res;
    try {
      res = await rpc(name, args, opts);
    } catch (err) {
      throw new ProgrammeRequestError(name, err);
    }
    if (res?.error) throw new ProgrammeRequestError(name, res.error);
    return res?.data;
  }

  return {
    async fetchInventory(filters, paging, opts) {
      const params = buildInventoryParams(filters, paging);
      const data = await call("rpc_eaushadhi_product_inventory_v1", params, opts);
      return validateInventory(data, { afterProductId: params.p_after_product_id });
    },
    async fetchReadiness(productId, opts) {
      const id = Number(productId);
      if (!isPositiveInt(id)) throw new ProgrammeInputError("Invalid product.", "productId");
      const data = await call("rpc_eaushadhi_product_readiness_v1", { p_product_id: id }, opts);
      return validateReadiness(data, id);
    },
    async fetchSummary(opts) {
      const data = await call("rpc_eaushadhi_programme_summary_v1", undefined, opts);
      return validateSummary(data);
    },
    /**
     * Never throws for a classifier failure: falls back to local pattern matching (class source "fallback").
     * Never recurses: a failure while classifying a failure is not itself classified.
     */
    async classifyError(error) {
      const message = String(error?.original?.message ?? error?.message ?? "");
      const sqlstate = error?.sqlstate ?? error?.original?.code ?? null;
      if (classifying || error instanceof ProgrammeContractError || error?.aborted) return fallbackClassify(message, sqlstate);
      classifying = true;
      try {
        const data = await call("rpc_eaushadhi_error_classify_v1", { p_message: message, p_sqlstate: sqlstate });
        return { ...validateClassification(data), source: "server" };
      } catch {
        return fallbackClassify(message, sqlstate);
      } finally {
        classifying = false;
      }
    },
    async prepareStageRows(input) {
      const v = validatePrepareInput(input);
      const data = await call("rpc_eaushadhi_prepare_stage_rows_v1", {
        p_product_ids: v.productIds,
        p_reason: v.reason,
        p_idempotency_key: v.idempotencyKey,
      });
      return validatePrepareResult(data, v);
    },
    async registerSupportingDocument(input) {
      const v = validateRegisterInput(input);
      const data = await call("rpc_eaushadhi_register_supporting_document_v1", {
        p_product_id: v.productId,
        p_storage_path: v.storagePath,
        p_original_file_name: v.originalFileName,
        p_mime_type: v.mimeType,
        p_file_size_bytes: v.fileSizeBytes,
        p_content_sha256: v.contentSha256,
        p_expected_current_asset_id: v.expectedCurrentAssetId,
        p_reason: v.reason,
        p_idempotency_key: v.idempotencyKey,
      });
      return validateRegisterResult(data, v);
    },
    /**
     * POST eaushadhi-support-doc-verify {product_id, asset_id} with the user's JWT. Resolves to a mapped outcome;
     * never throws for HTTP status. Rejects only for invalid input or when there is no session (no request is sent).
     */
    async verifySupportingDocument({ productId, assetId, signal, expectedUserId = null, authorize = null } = {}) {
      const p = Number(productId);
      const a = Number(assetId);
      if (!isPositiveInt(p) || !isPositiveInt(a)) throw new ProgrammeInputError("Invalid product or document.", "ids");
      // The token is looked up for the actor who started the check, and the caller may refuse the send after the lookup returns
      // (the account may have been switched while it was pending). Neither a token of another user nor a refused send reaches the network.
      const token = await getAccessToken(expectedUserId);
      if (!token) return { kind: "SIGN_IN_REQUIRED", httpStatus: null, code: "NO_SESSION", refresh: false, recordedOutcome: "NONE" };
      if (typeof authorize === "function" && !(await authorize(token))) return { kind: "SESSION_CHANGED", httpStatus: null, code: "SESSION_CHANGED", refresh: false, recordedOutcome: "NONE" };
      let res;
      try {
        res = await doFetch(`${functionsBaseUrl}/${SUPPORT_VERIFY_FUNCTION}`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, apikey: anonKey, "Content-Type": "application/json" },
          body: JSON.stringify({ product_id: p, asset_id: a }),
          credentials: "omit",
          signal,
        });
      } catch (err) {
        return { kind: "UNKNOWN_OUTCOME", httpStatus: null, code: err?.name === "AbortError" ? "ABORTED" : "NETWORK", refresh: true, recordedOutcome: "UNKNOWN" };
      }
      let body = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      return mapVerifyResponse(res.status, body);
    },
  };
}

/**
 * Latest-wins runner for reads: starting a new request aborts the previous one and a late response from a superseded
 * request resolves to STALE so the caller can drop it (no out-of-order paint, no duplicate in-flight reads).
 */
export const STALE = Symbol("stale-response");
export function createLatestRunner() {
  let seq = 0;
  let controller = null;
  return {
    async run(fn) {
      const mine = ++seq;
      if (controller) controller.abort();
      controller = typeof AbortController === "function" ? new AbortController() : { signal: undefined, abort() {} };
      const signal = controller.signal;
      try {
        const out = await fn(signal);
        return mine === seq ? out : STALE;
      } catch (err) {
        if (mine !== seq) return STALE;
        throw err;
      }
    },
    cancel() {
      seq += 1;
      if (controller) controller.abort();
    },
  };
}
