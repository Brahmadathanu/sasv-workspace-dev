/**
 * Pure helpers for e-Aushadhi Review & Control.
 * No DOM, no Supabase, no rendering.
 */

export const MODULE_ID = "e-aushadhi-automation";
export const MODULE_TARGET = "module:e-aushadhi-automation";

export const PORTAL_DOMAINS = Object.freeze([
  "INGREDIENT_TYPE",
  "INGREDIENT_FORM",
  "PART_USED",
  "MEASUREMENT_UNIT",
  "REFERENCE",
]);

export const WORKSPACE_TABS = Object.freeze([
  "overview",
  "details",
  "composition",
  "actions",
  "evidence",
]);

export const WORKFLOW_STAGES = Object.freeze([
  { id: "overview", step: 1, label: "Overview" },
  { id: "details", step: 2, label: "Product Details" },
  { id: "composition", step: 3, label: "Composition" },
  { id: "actions", step: 4, label: "Pharmacological Action" },
  { id: "evidence", step: 5, label: "Documents" },
]);

export const QUEUE_RENDER_CHUNK = 40;
export const QUEUE_SCROLL_THRESHOLD_PX = 100;
export const AUTOSAVE_DEBOUNCE_MS = 800;
export const EVIDENCE_BUCKET = "eaushadhi-evidence";
export const EVIDENCE_MAX_BYTES = 2 * 1024 * 1024;
export const EVIDENCE_ALLOWED_MIME = Object.freeze(["application/pdf"]);
export const EVIDENCE_ALLOWED_EXTENSIONS = Object.freeze(["pdf", "jpg", "jpeg", "png"]); // name parsing only; the type and size checks allow PDF up to 2 MB
export const DOCUMENT_PURPOSE = Object.freeze({
  APPROVED_PRODUCT_COPY: "APPROVED_PRODUCT_COPY",
});
export const CANONICAL_PROMOTE_NOTES =
  "Promoted after complete e-Aushadhi Product Details and Composition review.";
export const CANONICAL_VERIFY_NOTES =
  "Internally verified after completion of Product Details, Pharmacological Action, Composition, Approved Formulation and Approved Product Copy review.";
export const FIRST_CONTROLLED_PRODUCT_ID = 262;
export const POST_ENTRY_COMPOSITION_RECONCILIATION_V1_PRODUCT_ID = 262;

const POST_ENTRY_COMPOSITION_RECONCILIATION_STATUSES = Object.freeze([
  "IN_PROGRESS",
  "ENTERED",
  "PORTAL_VERIFIED",
]);

function isPositiveInteger(value) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0;
}

export function postEntryIngredientFormReconcileAvailability({
  productId,
  reviewStatus,
  canEdit,
  entryStatus,
  lineRowVersion,
  workflowRowVersion,
} = {}) {
  const rawEntryStatus = safeText(entryStatus);
  let reason = "";
  if (Number(productId) !== POST_ENTRY_COMPOSITION_RECONCILIATION_V1_PRODUCT_ID) {
    reason = "Post-entry Ingredient Form reconciliation is not available for this product.";
  } else if (normalizeReviewStatus(reviewStatus) !== "VERIFIED") {
    reason = "The Composition line must remain verified.";
  } else if (canEdit !== true) {
    reason = "Edit permission is required to reconcile this mapping.";
  } else if (!rawEntryStatus) {
    reason = "Portal entry status is unavailable. Reconciliation cannot continue.";
  } else if (!POST_ENTRY_COMPOSITION_RECONCILIATION_STATUSES.includes(rawEntryStatus.toUpperCase())) {
    reason = "Post-entry reconciliation is unavailable in the current lifecycle state.";
  } else if (!isPositiveInteger(lineRowVersion)) {
    reason = "The current Composition line version is unavailable.";
  } else if (!isPositiveInteger(workflowRowVersion)) {
    reason = "The current workflow version is unavailable.";
  }
  const enabled = !reason;
  return { visible: enabled, enabled, reason };
}

export function isEligibleIngredientFormReconcileOption(option) {
  if (!option || typeof option !== "object") return false;
  const id = Number(option.portal_option_id ?? option.id);
  const externalId = safeText(option.external_id);
  return (
    Number.isInteger(id) &&
    id > 0 &&
    safeText(option.domain_code).toUpperCase() === "INGREDIENT_FORM" &&
    option.is_active === true &&
    Boolean(externalId) &&
    externalId !== "-1" &&
    !isDashOrBlankPortalOptionLabel(option.label)
  );
}

export function eligibleIngredientFormReconcileOptions(options) {
  return (Array.isArray(options) ? options : []).filter(
    isEligibleIngredientFormReconcileOption,
  );
}

export function canSubmitPostEntryIngredientFormReconcile({
  availability,
  currentIngredientFormOptionId,
  targetIngredientFormOptionId,
  reason,
} = {}) {
  const currentId = optionId(currentIngredientFormOptionId);
  const targetId = optionId(targetIngredientFormOptionId);
  const targetNumber = Number(targetId);
  return (
    availability?.enabled === true &&
    Number.isInteger(targetNumber) &&
    targetNumber > 0 &&
    !idsEqual(currentId, targetId) &&
    Boolean(safeText(reason))
  );
}

export function isFirstControlledEntryProduct(productId) {
  return Number(productId) === FIRST_CONTROLLED_PRODUCT_ID;
}
export const EVIDENCE_FILENAME_RENAME_COPY =
  "Rename the file exactly as shown above before upload.";
export const EVIDENCE_CONTRACT_UNAVAILABLE =
  "Document filename contract is unavailable.";
export const EVIDENCE_EXTENSION_REQUIRED_COPY =
  "File name must end with .pdf, .jpg, .jpeg, or .png.";
export const EVIDENCE_MIME_EXTENSION_MISMATCH_COPY =
  "The file type does not match its filename extension.";

export const REVIEW_LENSES = Object.freeze([
  { id: "all", label: "All" },
  { id: "pending", label: "Pending" },
  { id: "in_review", label: "In Review" },
  { id: "verified", label: "Approved" },
  { id: "blocked", label: "Blocked" },
  { id: "ready", label: "Ready" },
]);

export const SYSTEM_LENSES = Object.freeze([
  { id: "all", label: "All" },
  { id: "ayurveda", label: "Ayurveda" },
  { id: "siddha", label: "Siddha" },
]);

export const CLASS_LENSES = Object.freeze([
  { id: "all", label: "All" },
  { id: "classical", label: "Classical" },
  { id: "proprietary", label: "Proprietary" },
]);

export const COMPOSITION_REVIEW_LENSES = Object.freeze([
  { id: "all", label: "All" },
  { id: "pending", label: "Pending" },
  { id: "in_review", label: "In Review" },
  { id: "verified", label: "Approved" },
]);

export const COMPOSITION_ATTENTION_FILTERS = Object.freeze([
  { id: "all", label: "All" },
  { id: "issues", label: "Issues" },
  { id: "default_suggestions", label: "Default suggestions" },
]);

export const QUEUE_FILTERS = Object.freeze([
  ...REVIEW_LENSES.map((item) =>
    item.id === "pending" ? { ...item, label: "Pending Review" } : item,
  ),
  ...SYSTEM_LENSES.filter((item) => item.id !== "all"),
  ...CLASS_LENSES.filter((item) => item.id !== "all"),
]);

export const KPI_LENS_MAP = Object.freeze({
  products: "all",
  pending: "pending",
  in_review: "in_review",
  verified: "verified",
  blocked: "blocked",
  ready: "ready",
});

export const PROVENANCE = Object.freeze({
  VERIFIED: "verified",
  MANUALLY_CHANGED: "manually_changed",
  DEFAULT_SUGGESTION: "default_suggestion",
  EXACT_SUGGESTION: "exact_suggestion",
  NO_SUGGESTION: "no_suggestion",
});

export const PROVENANCE_LABELS = Object.freeze({
  verified: "Approved",
  manually_changed: "Manually changed",
  default_suggestion: "Default suggestion",
  exact_suggestion: "Exact suggestion",
  no_suggestion: "No suggestion",
});

export const DUMMY_REVIEW_DEFAULT = "DUMMY_REVIEW_DEFAULT";

export const SUGGESTION_FIELD_KEYS = Object.freeze({
  INGREDIENT_TYPE: "ingredient_type",
  INGREDIENT_FORM: "ingredient_form",
  PART_USED: "part_used",
  MEASUREMENT_UNIT: "measurement_unit",
});

export const ERROR_KIND = Object.freeze({
  AUTHORIZATION: "authorization",
  STALE: "stale",
  LOCKED: "locked",
  VALIDATION: "validation",
  BLOCKER: "blocker",
  NETWORK: "network",
  SERVER: "server",
});

export const FOUR_EYES_REFUSALS = Object.freeze({
  FOUR_EYES_SAME_PERSON: Object.freeze({
    text: "Another person must approve this. You saved it for review.",
    next: "Ask a different approver to approve it.",
  }),
  FOUR_EYES_NOT_SAVED_FOR_REVIEW: Object.freeze({
    text: "This step has not been saved for review yet.",
    next: "Save it for review, then ask a different approver to approve it.",
  }),
  APPROVER_ROLE_REQUIRED: Object.freeze({
    text: "Only an approver can approve this step.",
    next: "Ask an approver to approve it.",
  }),
});

/** Reopening approved work: the server checks all of these again. */
export const REOPEN_CONFIRM_WORD = "REOPEN";

export const REOPEN_REFUSALS = Object.freeze({
  REOPEN_SAME_PERSON: "You approved this, so a different approver must reopen it.",
  REOPEN_REASON_REQUIRED: "Give a reason of at least 10 characters.",
  REOPEN_CONFIRMATION_REQUIRED: "Type REOPEN to confirm.",
  APPROVED_RECORD_LOCKED: "This is approved and locked. Reopen it before changing it.",
  ALREADY_REOPENED: "This product is already reopened.",
  APPROVALS_INCOMPLETE: "Approve the changed entries first.",
});

export function reopenRefusalMessage(error) {
  const text = [error?.message, error?.original?.message, error?.hint, error?.details, error?.original?.hint].map((v) => safeText(v)).join(" ");
  const code = Object.keys(REOPEN_REFUSALS).find((key) => text.includes(key));
  // the server names what is still waiting for approval
  const waiting = code === "APPROVALS_INCOMPLETE" ? /Approve first: [A-Za-z ,]+/.exec(text)?.[0].trim() : "";
  if (code) return waiting ? `${waiting}.` : REOPEN_REFUSALS[code];
  return text.includes("APPROVER_ROLE_REQUIRED") && /can reopen/i.test(text) ? "Only an approver can reopen an approved record." : "";
}

export const APPROVAL_UNKNOWN = Object.freeze({
  text: "This could not be completed.",
  next: "Try again. If it keeps happening, an approver can open Technical details.",
});

export function fourEyesCodeIn(value) {
  const text = safeText(value);
  if (!text) return "";
  return Object.keys(FOUR_EYES_REFUSALS).find((code) => text.includes(code)) || "";
}

export function fourEyesMessage(error) {
  const code = fourEyesCodeIn(error?.message)
    || fourEyesCodeIn(error?.original?.message)
    || fourEyesCodeIn(error?.hint)
    || fourEyesCodeIn(error?.details);
  if (!code) return null;
  const row = FOUR_EYES_REFUSALS[code];
  return {
    code,
    text: row.text,
    next: row.next,
    userMessage: `${row.text} ${row.next}`,
  };
}

export function approvalNoticeFromError(error) {
  const mapped = fourEyesMessage(error);
  if (mapped) return mapped;
  if ([error?.message, error?.original?.message].some((v) => safeText(v).includes("DOSSIER_TERMS_REQUIRED"))) {
    const text = "Product Details cannot be approved yet.";
    const next = "This product has no dosage form or sub-type recorded.";
    // unknown: true keeps the message on the card, not only in a passing toast
    return { code: "DOSSIER_TERMS_REQUIRED", text, next, userMessage: `${text} ${next}`, unknown: true };
  }
  return {
    code: safeText(error?.code || error?.original?.code),
    text: APPROVAL_UNKNOWN.text,
    next: APPROVAL_UNKNOWN.next,
    userMessage: `${APPROVAL_UNKNOWN.text} ${APPROVAL_UNKNOWN.next}`,
    unknown: true,
  };
}

export function stageSaverCopy(row, formatWhen) {
  if (!row?.saved_at) return "";
  const when = typeof formatWhen === "function" ? safeText(formatWhen(row.saved_at)) : "";
  const stamp = when ? ` on ${when}` : "";
  if (row.saved_by_me === true) return `You saved this for review${stamp}.`;
  const name = safeText(row.saved_by_name);
  if (name) return `Saved for review by ${name}${stamp}.`;
  return `Saved for review by another person${stamp}.`;
}

export function stageApprovalBlock(row, { failed = false, loaded = false } = {}) {
  if (failed === true || loaded !== true) return null;
  if (!row) return fourEyesMessage({ message: "FOUR_EYES_NOT_SAVED_FOR_REVIEW" });
  if (!row.block_code || row.review_status === "VERIFIED") return null;
  return fourEyesMessage({ message: row.block_code });
}

export function bulkApprovalSummary(codes) {
  const counts = {
    FOUR_EYES_SAME_PERSON: 0,
    FOUR_EYES_NOT_SAVED_FOR_REVIEW: 0,
    APPROVER_ROLE_REQUIRED: 0,
    OTHER: 0,
  };
  for (const code of Array.isArray(codes) ? codes : []) {
    if (code === "FOUR_EYES_SAME_PERSON" || code === "FOUR_EYES_NOT_SAVED_FOR_REVIEW" || code === "APPROVER_ROLE_REQUIRED") {
      counts[code] += 1;
    } else {
      counts.OTHER += 1;
    }
  }
  const parts = [];
  if (counts.FOUR_EYES_SAME_PERSON) parts.push(`${counts.FOUR_EYES_SAME_PERSON} need a different approver`);
  if (counts.FOUR_EYES_NOT_SAVED_FOR_REVIEW) parts.push(`${counts.FOUR_EYES_NOT_SAVED_FOR_REVIEW} not saved for review yet`);
  if (counts.APPROVER_ROLE_REQUIRED) parts.push(`${counts.APPROVER_ROLE_REQUIRED} need an approver`);
  if (counts.OTHER) parts.push(`${counts.OTHER} could not be approved`);
  return parts.join(". ");
}

const PORTAL_FIELD_SPECS = Object.freeze([
  {
    domain: "INGREDIENT_TYPE",
    selectedKey: "selected_ingredient_type_option_id",
    suggestedKey: "suggested_ingredient_type_option_id",
    draftKey: "ingredientTypeOptionId",
  },
  {
    domain: "INGREDIENT_FORM",
    selectedKey: "selected_ingredient_form_option_id",
    suggestedKey: "suggested_ingredient_form_option_id",
    draftKey: "ingredientFormOptionId",
  },
  {
    domain: "PART_USED",
    selectedKey: "selected_part_used_option_id",
    suggestedKey: "suggested_part_used_option_id",
    draftKey: "partUsedOptionId",
  },
  {
    domain: "MEASUREMENT_UNIT",
    selectedKey: "selected_measurement_option_id",
    suggestedKey: "suggested_measurement_option_id",
    draftKey: "measurementOptionId",
  },
]);

export function portalFieldSpecs() {
  return PORTAL_FIELD_SPECS;
}

export function safeText(value) {
  if (value == null) return "";
  return String(value).trim();
}

export function displayText(value, empty = "-") {
  const text = safeText(value);
  return text || empty;
}

export const UI_HTML_SEP = " &middot; ";

export function joinHtmlParts(parts) {
  return (Array.isArray(parts) ? parts : [])
    .map((part) => safeText(part))
    .filter((part) => part && part !== "-")
    .join(UI_HTML_SEP);
}

export function sourceFieldDisplay(value) {
  const text = safeText(value);
  return text || "Not provided in source";
}

export function formatRawQuantityDisplay(quantityText, unitText) {
  const qty = safeText(quantityText);
  const unit = safeText(unitText);
  if (!qty) return unit;
  if (!unit) return qty;
  const qtyLower = qty.toLowerCase();
  const unitLower = unit.toLowerCase();
  if (qtyLower === unitLower) return qty;
  const escaped = unitLower.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tokenSuffix = new RegExp(`(?:^|[\\s])${escaped}$`, "i");
  if (tokenSuffix.test(qty)) return qty;
  if (
    qtyLower.endsWith(unitLower) &&
    /\d/.test(qtyLower.slice(0, Math.max(0, qtyLower.length - unitLower.length)))
  ) {
    return qty;
  }
  return `${qty} ${unit}`;
}

export function optionId(value) {
  if (value == null || value === "") return null;
  const text = String(value).trim();
  return text || null;
}

export function idsEqual(left, right) {
  const a = optionId(left);
  const b = optionId(right);
  if (a == null && b == null) return true;
  if (a == null || b == null) return false;
  return a === b;
}

export function effectiveOptionId(selectedId, suggestedId) {
  return optionId(selectedId) ?? optionId(suggestedId);
}

export function normalizeReviewStatus(value) {
  return safeText(value).toUpperCase();
}

export function normalizeEntryStatus(value) {
  return safeText(value).toUpperCase() || "NOT_STARTED";
}

export function toInt(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function formatVerifiedTotal(verified, total) {
  return `${toInt(verified)} / ${toInt(total)}`;
}

export function parseSuggestionBasis(raw) {
  if (!raw) return null;
  if (typeof raw === "object") return raw;
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
}

export const SOURCE_RESOLVABLE_ISSUE_CODES = Object.freeze([
  "SOURCE_SCIENTIFIC_IDENTITY_MISSING",
  "SOURCE_PART_USED_MISSING",
]);

export function suggestionBasisSummary(raw) {
  const basis = parseSuggestionBasis(raw);
  if (!basis) {
    const text = safeText(raw);
    if (!text || text.startsWith("{") || text.startsWith("[")) return "";
    return text;
  }
  const candidates = [
    basis.summary,
    basis.evidence_summary,
    basis.evidence_label,
    basis.basis_label,
    basis.display,
    typeof basis.basis === "string" ? basis.basis : "",
  ];
  for (const candidate of candidates) {
    const text = safeText(candidate);
    if (!text) continue;
    if (/_id$/i.test(text) || /^\d+$/.test(text)) continue;
    if (/^[A-Z0-9_]+$/.test(text) && text.includes("_")) {
      return text.toLowerCase().replace(/_/g, " ");
    }
    return text;
  }
  return "";
}

export function isResolvableSourceIssue(issue) {
  const code = safeText(issue?.issue_code).toUpperCase();
  const status = safeText(issue?.status).toUpperCase();
  if (status && status !== "OPEN" && status !== "IN_REVIEW") return false;
  return SOURCE_RESOLVABLE_ISSUE_CODES.includes(code);
}

export function lineHasResolvableSourceIssue(issues, sourceCompositionLineId) {
  return issuesForLine(issues, sourceCompositionLineId).some(isResolvableSourceIssue);
}

export function canSubmitSourceResolution({
  confirmIdentity = false,
  confirmPartUsed = false,
} = {}) {
  return confirmIdentity === true || confirmPartUsed === true;
}

export function parseOptionalNumericQuantity(value) {
  if (value == null || value === "") return null;
  const text = safeText(value);
  if (!text) return null;
  if (!/^-?\d+(\.\d+)?$/.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

export function isNonstandardQuantityText(value) {
  const text = safeText(value);
  if (!text) return false;
  if (/q\.?\s*s\.?/i.test(text)) return true;
  if (/%/.test(text)) return true;
  if (/\bup\s+to\b/i.test(text)) return true;
  return false;
}

export function proposeQuantityText(numericValue, unitText) {
  const numeric = parseOptionalNumericQuantity(numericValue);
  if (numeric == null || numeric < 0) return "";
  const nText = safeText(numericValue);
  const unit = safeText(unitText);
  return unit ? `${nText} ${unit}` : nText;
}

export function quantityTextLooksDerived(quantityText, numericValue, unitText) {
  const text = safeText(quantityText);
  if (!text) return true;
  if (isNonstandardQuantityText(text)) return false;
  const proposed = proposeQuantityText(numericValue, unitText);
  if (proposed && text === proposed) return true;
  const nText = safeText(numericValue);
  return Boolean(nText) && text === nText;
}

export function shouldSyncQuantityText({
  quantityText,
  numericValue,
  unitText,
  lastAutoText = "",
} = {}) {
  const proposed = proposeQuantityText(numericValue, unitText);
  if (!proposed) return false;
  if (isNonstandardQuantityText(quantityText)) return false;
  const current = safeText(quantityText);
  if (!current) return true;
  if (lastAutoText && current === safeText(lastAutoText)) return true;
  return quantityTextLooksDerived(current, numericValue, unitText);
}

export function syncWorkingSourceQuantityDraft(draft, editedField) {
  const next = { ...(draft || {}) };
  const proposed = proposeQuantityText(next.raw_quantity_value, next.raw_unit_text);
  if (editedField === "raw_quantity_text") {
    if (proposed && safeText(next.raw_quantity_text) === proposed) {
      next.lastAutoQuantityText = proposed;
    }
    return next;
  }
  if (editedField === "raw_quantity_value" || editedField === "raw_unit_text") {
    if (
      shouldSyncQuantityText({
        quantityText: next.raw_quantity_text,
        numericValue: next.raw_quantity_value,
        unitText: next.raw_unit_text,
        lastAutoText: next.lastAutoQuantityText,
      })
    ) {
      next.raw_quantity_text = proposed;
      next.lastAutoQuantityText = proposed;
    }
  }
  return next;
}

export function workingSourceSnapshotFromRow(row) {
  const source = row || {};
  const numeric = parseOptionalNumericQuantity(source.raw_quantity_value);
  return {
    raw_ingredient_name: safeText(source.raw_ingredient_name),
    raw_scientific_name: safeText(source.raw_scientific_name),
    raw_part_used: safeText(source.raw_part_used),
    raw_quantity_text: safeText(source.raw_quantity_text),
    raw_quantity_value: numeric,
    raw_unit_text: safeText(source.raw_unit_text),
  };
}

export function workingSourceDraftFromRow(row) {
  const snap = workingSourceSnapshotFromRow(row);
  const proposed = proposeQuantityText(snap.raw_quantity_value, snap.raw_unit_text);
  return {
    ...snap,
    correction_reason: "",
    lastAutoQuantityText:
      proposed && snap.raw_quantity_text === proposed ? proposed : "",
  };
}

export function workingSourceChanges(before, after) {
  const changes = [];
  const nameFields = [
    ["raw_ingredient_name", "Ingredient"],
    ["raw_scientific_name", "Scientific name"],
    ["raw_part_used", "Part Used"],
  ];
  for (const [key, label] of nameFields) {
    const prev = safeText(before?.[key]);
    const next = safeText(after?.[key]);
    if (prev !== next) {
      changes.push({ key, label, before: prev || "-", after: next || "-" });
    }
  }
  const prevQty =
    formatRawQuantityDisplay(before?.raw_quantity_text, before?.raw_unit_text) || "-";
  const nextQty =
    formatRawQuantityDisplay(after?.raw_quantity_text, after?.raw_unit_text) || "-";
  const prevNum = parseOptionalNumericQuantity(before?.raw_quantity_value);
  const nextNum = parseOptionalNumericQuantity(after?.raw_quantity_value);
  if (prevQty !== nextQty) {
    changes.push({ key: "quantity", label: "Quantity", before: prevQty, after: nextQty });
  } else if (prevNum !== nextNum) {
    changes.push({
      key: "raw_quantity_value",
      label: "Numeric quantity",
      before: prevNum == null ? "-" : String(prevNum),
      after: nextNum == null ? "-" : String(nextNum),
    });
  }
  return changes;
}

export function canCorrectWorkingSourceLine({
  reviewStatus,
  approvedFormulationPresent,
} = {}) {
  if (approvedFormulationPresent === true) return false;
  return normalizeReviewStatus(reviewStatus) !== "VERIFIED";
}

export function canSubmitWorkingSourceCorrection({
  ingredientName,
  correctionReason,
  numericQuantity,
  hasChanges,
} = {}) {
  if (!safeText(ingredientName)) return false;
  if (!safeText(correctionReason)) return false;
  if (hasChanges === false) return false;
  const rawNum = numericQuantity;
  if (rawNum != null && safeText(rawNum) !== "") {
    const parsed = parseOptionalNumericQuantity(rawNum);
    if (parsed == null || parsed < 0) return false;
  }
  return true;
}

export function isVerifiedStatus(value) {
  return normalizeReviewStatus(value) === "VERIFIED";
}

export function canEditReviewedSection(reviewStatus) {
  return !isVerifiedStatus(reviewStatus);
}

export function canReopenReviewedSection({ reviewStatus, canEdit } = {}) {
  return canEdit === true && isVerifiedStatus(reviewStatus);
}

export const PRE_ENTRY_REOPEN_STARTED_REASON =
  "Portal entry has already started. This pre-entry correction action is no longer available.";
export const PRE_ENTRY_REOPEN_STATUS_UNAVAILABLE_REASON =
  "Portal entry status is unavailable. This pre-entry correction action cannot be used.";

export function preEntryReopenAvailability({ reviewStatus, canEdit, entryStatus } = {}) {
  const visible = canEdit === true && isVerifiedStatus(reviewStatus);
  const rawEntryStatus = safeText(entryStatus);
  const enabled =
    visible && Boolean(rawEntryStatus) && normalizeEntryStatus(rawEntryStatus) === "NOT_STARTED";
  let reason = null;
  if (visible && !enabled) {
    reason = rawEntryStatus
      ? PRE_ENTRY_REOPEN_STARTED_REASON
      : PRE_ENTRY_REOPEN_STATUS_UNAVAILABLE_REASON;
  }
  return { visible, enabled, reason };
}

export function workingActionReviewStatus(rows) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return "PENDING";
  const statuses = list.map((row) => normalizeReviewStatus(row?.review_status));
  if (statuses.every((status) => status === "VERIFIED")) return "VERIFIED";
  if (statuses.some((status) => status === "IN_REVIEW" || status === "VERIFIED")) {
    return "IN_REVIEW";
  }
  return "PENDING";
}

/** What the licensed source itself still lacks on a line. A line is not approvable without it. */
export function lineSourceGaps(row) {
  const gaps = row && !String(row.raw_reference_text ?? "").trim() ? ["Source reference"] : [];
  if (row?.ingredient_unlinked) gaps.push("Ingredient link");
  return gaps;
}

export function classifyVerifyReviewedLine(row, draft, issues) {
  const status = normalizeReviewStatus(row?.review_status);
  if (status === "VERIFIED") return "verified";
  if (status !== "IN_REVIEW") return "pending";
  if (lineHasBlockerOrError(issues, row?.source_composition_line_id)) return "blocking";
  if (!lineSelectionsComplete(draft || lineDraftFromRow(row))) return "incomplete";
  if (lineSourceGaps(row).length) return "incomplete";
  return "eligible";
}

export function summarizeVerifyReviewedLines(lines, drafts, issues) {
  const summary = {
    eligible: [],
    pending: 0,
    blocking: 0,
    incomplete: 0,
    verified: 0,
  };
  for (const row of Array.isArray(lines) ? lines : []) {
    const id = optionId(row?.source_composition_line_id);
    const draft = drafts instanceof Map ? drafts.get(id) : null;
    const kind = classifyVerifyReviewedLine(row, draft, issues);
    if (kind === "eligible") summary.eligible.push(id);
    else if (kind === "pending") summary.pending += 1;
    else if (kind === "blocking") summary.blocking += 1;
    else if (kind === "incomplete") summary.incomplete += 1;
    else if (kind === "verified") summary.verified += 1;
  }
  return summary;
}

export function autosaveStateLabel(status, { forReview = false } = {}) {
  if (status === "saving") return "Saving...";
  if (status === "saved") return forReview ? "Saved for review" : "Saved";
  if (status === "failed") return "Save failed";
  if (status === "stale") return "Server data changed - refresh/review required";
  if (status === "locked") return "Approved - reopen to edit";
  return "";
}

export function scheduleDebounced(timerMap, key, delayMs, fn) {
  const map = timerMap instanceof Map ? timerMap : new Map();
  const existing = map.get(key);
  if (existing) clearTimeout(existing);
  const handle = setTimeout(() => {
    map.delete(key);
    fn();
  }, delayMs);
  map.set(key, handle);
  return map;
}

export function flushDebounced(timerMap, key) {
  const map = timerMap instanceof Map ? timerMap : new Map();
  const existing = map.get(key);
  if (!existing) return false;
  clearTimeout(existing);
  map.delete(key);
  return true;
}

export function validateEvidenceFile(file) {
  if (!file) return { ok: false, error: "Choose a file first." };
  const mime = safeText(file.type).toLowerCase();
  if (!EVIDENCE_ALLOWED_MIME.includes(mime)) {
    return { ok: false, error: "Only PDF files are accepted." };
  }
  if (toInt(file.size) <= 0) return { ok: false, error: "File is empty." };
  if (toInt(file.size) > EVIDENCE_MAX_BYTES) {
    return { ok: false, error: "File must be 2 MB or smaller." };
  }
  return { ok: true, error: "" };
}

export function evidenceFileExtension(file) {
  const name = typeof file?.name === "string" ? file.name : "";
  const dot = name.lastIndexOf(".");
  if (dot < 0 || dot === name.length - 1) return "";
  const ext = name.slice(dot + 1).toLowerCase();
  return EVIDENCE_ALLOWED_EXTENSIONS.includes(ext) ? ext : "";
}

export function evidenceFileNameMatchesExpected(actual, expected) {
  return typeof actual === "string" && typeof expected === "string" && actual === expected;
}

export function evidenceFileTypeMatchesExtension(file) {
  const mime = safeText(file?.type).toLowerCase();
  const ext = evidenceFileExtension(file);
  if (!mime || !ext) return false;
  if (mime === "application/pdf") return ext === "pdf";
  if (mime === "image/png") return ext === "png";
  if (mime === "image/jpeg") return ext === "jpg" || ext === "jpeg";
  return false;
}

export function governedCopyUploadReady({ file, contract } = {}) {
  if (!file || !contract) return false;
  if (!validateEvidenceFile(file).ok) return false;
  if (!evidenceFileExtension(file)) return false;
  if (!evidenceFileTypeMatchesExtension(file)) return false;
  if (!contract.expected_file_name || !contract.expected_storage_path) return false;
  return evidenceFileNameMatchesExpected(file.name, contract.expected_file_name);
}

export function shouldApplyPromoteNotesDefault({
  formulationPromoted,
  promotionEligible,
  notes,
  origin,
} = {}) {
  if (formulationPromoted === true) return false;
  if (promotionEligible !== true) return false;
  if (origin === "user") return false;
  if (safeText(notes)) return false;
  return origin === "unset" || origin === "default" || origin == null || origin === "";
}

export function shouldApplyVerifyNotesDefault({
  alreadyVerified,
  verificationEligible,
  notes,
  origin,
} = {}) {
  if (alreadyVerified === true) return false;
  if (verificationEligible !== true) return false;
  if (origin === "user") return false;
  if (safeText(notes)) return false;
  return origin === "unset" || origin === "default" || origin == null || origin === "";
}

export function formatFileSize(bytes) {
  const n = toInt(bytes);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round((n / 1024) * 10) / 10} KB`;
  return `${Math.round((n / (1024 * 1024)) * 10) / 10} MB`;
}

export function suggestionFieldMode(suggestionBasis, fieldKey) {
  const basis = parseSuggestionBasis(suggestionBasis);
  if (!basis || !fieldKey) return "";
  const keys =
    fieldKey === "measurement_unit"
      ? ["measurement_unit", "measurement"]
      : [fieldKey];
  for (const key of keys) {
    const node = basis[key];
    if (node && typeof node === "object") {
      return safeText(node.mode).toUpperCase();
    }
    if (typeof node === "string") return node.trim().toUpperCase();
  }
  return "";
}

/**
 * Provenance for one portal-mapped field.
 * Server suggestion_basis is authoritative for dummy vs stronger suggestion.
 */
export function resolveFieldProvenance({
  reviewStatus,
  selectedId,
  suggestedId,
  suggestionBasis,
  fieldKey,
} = {}) {
  if (normalizeReviewStatus(reviewStatus) === "VERIFIED") {
    return PROVENANCE.VERIFIED;
  }
  const selected = optionId(selectedId);
  const suggested = optionId(suggestedId);
  if (selected && suggested && !idsEqual(selected, suggested)) {
    return PROVENANCE.MANUALLY_CHANGED;
  }
  if (!suggested) return PROVENANCE.NO_SUGGESTION;
  const mode = suggestionFieldMode(suggestionBasis, fieldKey);
  if (mode === DUMMY_REVIEW_DEFAULT) return PROVENANCE.DEFAULT_SUGGESTION;
  return PROVENANCE.EXACT_SUGGESTION;
}

export function provenanceLabel(code) {
  return PROVENANCE_LABELS[code] || PROVENANCE_LABELS.no_suggestion;
}

export function matchesSearch(row, query) {
  const q = safeText(query).toLowerCase();
  if (!q) return true;
  const hay = [
    row?.product_name,
    row?.system_label,
    row?.medicine_class_label,
    row?.dosage_form_label,
    row?.subtype_label,
    row?.review_status,
    row?.entry_status,
  ]
    .map((part) => safeText(part).toLowerCase())
    .join(" ");
  return hay.includes(q);
}

export function matchesReviewLens(row, lensId) {
  const id = safeText(lensId) || "all";
  if (id === "all") return true;
  const review = normalizeReviewStatus(row?.review_status);
  if (id === "pending") return review === "PENDING" || review === "";
  if (id === "in_review") return review === "IN_REVIEW";
  if (id === "verified") return review === "VERIFIED";
  if (id === "blocked") return toInt(row?.open_blockers) > 0;
  if (id === "ready") return row?.is_ready_for_entry === true;
  return true;
}

export function matchesSystemLens(row, lensId) {
  const id = safeText(lensId) || "all";
  if (id === "all") return true;
  const system = safeText(row?.system_label).toLowerCase();
  if (id === "ayurveda") return /\bayurveda\b/.test(system);
  if (id === "siddha") return /\bsiddha\b/.test(system);
  return true;
}

export function matchesClassLens(row, lensId) {
  const id = safeText(lensId) || "all";
  if (id === "all") return true;
  const medicineClass = safeText(row?.medicine_class_label).toLowerCase();
  if (id === "classical") return /\bclassical\b/.test(medicineClass);
  if (id === "proprietary") return /\bproprietary\b/.test(medicineClass);
  return true;
}

export function matchesQueueFilter(row, filterId) {
  const id = safeText(filterId) || "all";
  if (id === "all") return true;
  if (["pending", "in_review", "verified", "blocked", "ready"].includes(id)) {
    return matchesReviewLens(row, id);
  }
  if (id === "ayurveda" || id === "siddha") return matchesSystemLens(row, id);
  if (id === "classical" || id === "proprietary") return matchesClassLens(row, id);
  return true;
}

export function filterQueueRows(
  rows,
  {
    filterId,
    search = "",
    reviewLens = "all",
    systemLens = "all",
    classLens = "all",
  } = {},
) {
  const list = Array.isArray(rows) ? rows : [];
  let review = reviewLens;
  let system = systemLens;
  let klass = classLens;
  const legacy = safeText(filterId);
  if (legacy && legacy !== "all") {
    if (["pending", "in_review", "verified", "blocked", "ready"].includes(legacy)) {
      review = legacy;
    } else if (legacy === "ayurveda" || legacy === "siddha") {
      system = legacy;
    } else if (legacy === "classical" || legacy === "proprietary") {
      klass = legacy;
    }
  }
  return list.filter(
    (row) =>
      matchesReviewLens(row, review) &&
      matchesSystemLens(row, system) &&
      matchesClassLens(row, klass) &&
      matchesSearch(row, search),
  );
}

export function nextQueueRenderCount(
  currentCount,
  filteredTotal,
  chunk = QUEUE_RENDER_CHUNK,
) {
  const total = Math.max(0, toInt(filteredTotal));
  const current = Math.max(0, toInt(currentCount));
  const size = Math.max(1, toInt(chunk, QUEUE_RENDER_CHUNK));
  if (total === 0) return 0;
  if (current <= 0) return Math.min(size, total);
  return Math.min(total, current + size);
}

export function visibleQueueRows(rows, renderedCount) {
  const list = Array.isArray(rows) ? rows : [];
  const count = Math.max(0, toInt(renderedCount));
  return list.slice(0, count);
}

export function resetQueueRenderCount(filteredTotal, chunk = QUEUE_RENDER_CHUNK) {
  const total = Math.max(0, toInt(filteredTotal));
  const size = Math.max(1, toInt(chunk, QUEUE_RENDER_CHUNK));
  return Math.min(size, total);
}

export function shouldAppendQueueChunk({
  scrollTop = 0,
  clientHeight = 0,
  scrollHeight = 0,
  threshold = QUEUE_SCROLL_THRESHOLD_PX,
} = {}) {
  return (
    toInt(scrollTop) + toInt(clientHeight) >=
    toInt(scrollHeight) - Math.max(0, toInt(threshold))
  );
}

export function formatShowingCount(shown, total) {
  return `Showing ${toInt(shown)} of ${toInt(total)}`;
}

export function snapshotQueueView(view) {
  return {
    search: safeText(view?.search),
    reviewLens: safeText(view?.reviewLens) || "all",
    systemLens: safeText(view?.systemLens) || "all",
    classLens: safeText(view?.classLens) || "all",
    renderedCount: toInt(view?.renderedCount),
    scrollTop: toInt(view?.scrollTop),
  };
}

export function compositionIsComplete(row, evidence) {
  if (row?.composition_review_complete === true) return true;
  const total = toInt(row?.composition_lines ?? evidence?.composition_lines_total);
  const verified = toInt(
    row?.verified_lines ?? evidence?.composition_lines_verified,
  );
  return total > 0 && verified === total;
}

export function nextRequiredAction({
  reviewStatus,
  queueRow,
  evidence,
  pharmacologicalActionPresent,
} = {}) {
  const row = queueRow || {};
  const ev = evidence || {};
  if (normalizeReviewStatus(reviewStatus || row.review_status) !== "VERIFIED") {
    return {
      code: "details",
      tab: "details",
      label: "Next: Review Product Details",
    };
  }
  if (!compositionIsComplete(row, ev)) {
    return {
      code: "composition",
      tab: "composition",
      label: "Next: Review Composition",
    };
  }
  const actionPresent =
    pharmacologicalActionPresent === true ||
    ev.pharmacological_action_present === true;
  if (!actionPresent) {
    return {
      code: "actions",
      tab: "actions",
      label: "Next: Review Pharmacological Action",
    };
  }
  if (ev.approved_product_copy_present !== true) {
    return {
      code: "copy",
      tab: "evidence",
      label: "Next: Approved Product Copy pending",
    };
  }
  if (ev.approved_formulation_present !== true) {
    return {
      code: "promote",
      tab: "overview",
      label: "Next: Promote verified formulation when eligible",
    };
  }
  if (row.is_ready_for_entry === true) {
    return {
      code: "ready",
      tab: "overview",
      label: "Ready for e-Aushadhi",
    };
  }
  return {
    code: "verify",
    tab: "overview",
    label: "Next: Verify Product internally",
  };
}

export function workflowStageComplete(stageId, ctx = {}) {
  const row = ctx.queueRow || {};
  const ev = ctx.evidence || {};
  const review = ctx.review || {};
  if (stageId === "overview") return true;
  if (stageId === "details") {
    return normalizeReviewStatus(review.review_status) === "VERIFIED";
  }
  if (stageId === "composition") return compositionIsComplete(row, ev);
  if (stageId === "actions") return ev.pharmacological_action_present === true;
  if (stageId === "evidence") {
    return (
      ev.approved_product_copy_present === true &&
      ev.approved_formulation_present === true &&
      ev.pharmacological_action_present === true
    );
  }
  return false;
}

export function isEditableKeyboardTarget(el) {
  if (!el || el === document.body) return false;
  const node = el.nodeType === 1 ? el : el.parentElement;
  if (!node) return false;
  if (node.isContentEditable) return true;
  const tag = safeText(node.tagName).toUpperCase();
  if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || tag === "OPTION") {
    return true;
  }
  return Boolean(node.closest?.("input, select, textarea, [contenteditable='true']"));
}

export function nextRovingIndex(current, length, key, { wrap = true } = {}) {
  const len = Math.max(0, toInt(length));
  if (len <= 0) return 0;
  let index = toInt(current);
  if (index < 0) index = 0;
  if (index >= len) index = len - 1;
  if (key === "Home") return 0;
  if (key === "End") return len - 1;
  if (key === "ArrowRight" || key === "ArrowDown") {
    if (index + 1 >= len) return wrap ? 0 : len - 1;
    return index + 1;
  }
  if (key === "ArrowLeft" || key === "ArrowUp") {
    if (index - 1 < 0) return wrap ? len - 1 : 0;
    return index - 1;
  }
  return index;
}

export function matchesCompositionSearch(row, query) {
  const q = safeText(query).toLowerCase();
  if (!q) return true;
  const hay = [
    row?.raw_ingredient_name,
    row?.raw_scientific_name,
    row?.raw_part_used,
    row?.source_row_no,
    row?.source_composition_line_id,
  ]
    .map((part) => safeText(part).toLowerCase())
    .join(" ");
  return hay.includes(q);
}

export function lineHasLiveIssue(issues, sourceCompositionLineId) {
  return issuesForLine(issues, sourceCompositionLineId).some((issue) => {
    const status = safeText(issue?.status).toUpperCase();
    if (status && status !== "OPEN" && status !== "IN_REVIEW") return false;
    return severityRank(issue?.severity) >= 1;
  });
}

export function lineHasDefaultSuggestion(row) {
  return portalFieldSpecs().some((spec) => {
    const fieldKey = SUGGESTION_FIELD_KEYS[spec.domain];
    return suggestionFieldMode(row?.suggestion_basis, fieldKey) === DUMMY_REVIEW_DEFAULT;
  });
}

export function matchesCompositionReviewLens(row, lensId) {
  const id = safeText(lensId) || "all";
  if (id === "all") return true;
  const review = normalizeReviewStatus(row?.review_status);
  if (id === "pending") return review === "PENDING" || review === "";
  if (id === "in_review") return review === "IN_REVIEW";
  if (id === "verified") return review === "VERIFIED";
  return true;
}

export function filterCompositionLines(
  lines,
  issues,
  { search = "", reviewLens = "all", attention = "all" } = {},
) {
  const list = Array.isArray(lines) ? lines : [];
  return list.filter((row) => {
    if (!matchesCompositionSearch(row, search)) return false;
    if (!matchesCompositionReviewLens(row, reviewLens)) return false;
    const id = optionId(row?.source_composition_line_id);
    if (attention === "issues" && !lineHasLiveIssue(issues, id)) return false;
    if (attention === "default_suggestions" && !lineHasDefaultSuggestion(row)) {
      return false;
    }
    return true;
  });
}

export function compositionFiltersAreActive({ search, reviewLens, attention } = {}) {
  return Boolean(
    safeText(search) ||
      (safeText(reviewLens) && reviewLens !== "all") ||
      (safeText(attention) && attention !== "all"),
  );
}

export function promoteUnavailableReason(args = {}) {
  if (canPromoteFormulation(args)) return "";
  if (args.canEdit !== true) {
    return "Promote is unavailable with read-only access.";
  }
  return "Promote becomes available after Product Details and all composition lines are verified and blocking issues are cleared.";
}

export function verifyProductUnavailableReason(args = {}) {
  if (canVerifyProductWorkflow(args)) return "";
  if (args.canEdit !== true) {
    return "Internal verification is unavailable with read-only access.";
  }
  if (normalizeReviewStatus(args.reviewStatus) === "VERIFIED") {
    return "This product is already internally verified.";
  }
  if (normalizeEntryStatus(args.entryStatus) !== "NOT_STARTED") {
    return "Internal verification is unavailable after portal entry has started.";
  }
  if (args.dossierReady !== true) {
    return "Internal verification becomes available after Product Details, Pharmacological Action, Composition, Approved Formulation, and Approved Product Copy are complete.";
  }
  return "Verify Product internally becomes available after composition is complete and blocking issues are cleared.";
}

export function reviewStatusChipClass(status) {
  const value = normalizeReviewStatus(status);
  if (value === "VERIFIED") return "success";
  if (value === "IN_REVIEW") return "warning";
  return "neutral";
}

export function entryStatusChipClass(status) {
  const value = normalizeEntryStatus(status);
  if (value === "NOT_STARTED") return "neutral";
  if (value === "IN_PROGRESS") return "warning";
  if (value === "ENTERED" || value === "PORTAL_VERIFIED" || value === "SUBMITTED") {
    return "info";
  }
  return "neutral";
}

export function severityRank(severity) {
  const value = safeText(severity).toUpperCase();
  if (value === "BLOCKER") return 3;
  if (value === "ERROR") return 2;
  if (value === "WARNING") return 1;
  return 0;
}

export function severityLabel(severity) {
  const value = safeText(severity).toUpperCase();
  return value || "UNKNOWN";
}

export function issuesForLine(issues, sourceCompositionLineId) {
  const lineId = optionId(sourceCompositionLineId);
  const list = Array.isArray(issues) ? issues : [];
  if (!lineId) return [];
  return list.filter((issue) =>
    idsEqual(issue?.source_composition_line_id, lineId),
  );
}

export function lineHasBlockerOrError(issues, sourceCompositionLineId) {
  return issuesForLine(issues, sourceCompositionLineId).some(
    (issue) => severityRank(issue?.severity) >= 2,
  );
}

export function openErrorOrBlockerCount(issues) {
  const list = Array.isArray(issues) ? issues : [];
  return list.filter((issue) => {
    const status = safeText(issue?.status).toUpperCase();
    if (status && status !== "OPEN" && status !== "IN_REVIEW") return false;
    return severityRank(issue?.severity) >= 2;
  }).length;
}

export function formatIssueDetails(detailsJson) {
  const details = parseSuggestionBasis(detailsJson) || detailsJson;
  if (details == null || details === "") return "";
  if (typeof details !== "object") return safeText(details);
  const preferred = [
    "message",
    "detail",
    "reason",
    "raw_unit_text",
    "raw_quantity_text",
    "raw_part_used",
    "raw_scientific_name",
    "source_unit",
    "note",
  ];
  const parts = [];
  for (const key of preferred) {
    if (details[key] != null && safeText(details[key])) {
      parts.push(`${key}: ${safeText(details[key])}`);
    }
  }
  if (parts.length) return parts.join(" / ");
  try {
    return JSON.stringify(details);
  } catch {
    return "";
  }
}

export function detailsDraftFromReview(review) {
  const row = review || {};
  return {
    permissionPurposeTermId: optionId(
      row.selected_permission_purpose_term_id ??
        row.suggested_permission_purpose_term_id,
    ),
    compositionTitle: row.selected_composition_title ?? "",
    diseasesConditions: row.selected_diseases_conditions_text ?? "",
    containsBhang: row.selected_contains_bhang,
    containsOpium: row.selected_contains_opium,
    containsOtherNarcotic: row.selected_contains_other_narcotic,
    containsScheduleE1: row.selected_contains_schedule_e1,
    containsSelfGeneratedAlcohol: row.selected_contains_self_generated_alcohol,
    reviewNotes: row.review_notes ?? "",
    rowVersion: row.row_version ?? null,
  };
}

export const PORTAL_SHELFMONTH_ROUTE_OPTIONS = Object.freeze([
  { value: "RegularAsPerClause", label: "Regular As Per Clause" },
  { value: "Applyforaccessofshelflife", label: "Apply for access of shelf life" },
]);

export function portalFieldsDraftFromRow(row) {
  const source = row || {};
  return {
    remarks: source.remarks ?? "",
    portalShelfmonthRoute: source.portal_shelfmonth_route ?? "",
    rowVersion: source.row_version ?? null,
  };
}

export function portalFieldsDirty(draft, baseline) {
  return (
    JSON.stringify(omitRowVersion(draft)) !==
    JSON.stringify(omitRowVersion(baseline))
  );
}

export function portalFieldsSaveReady(draft) {
  return (
    safeText(draft?.remarks) &&
    safeText(draft?.portalShelfmonthRoute) &&
    draft?.rowVersion != null
  );
}

// Characters the e-Aushadhi portal accepts in the Diseases / Conditions field.
export const PORTAL_DISEASES_CHARSET_RE = /^[A-Za-z0-9 ,;:/@.'-]+$/;

export const DEFAULT_IN_PROGRESS_PORTAL_REASON =
  "Portal compatibility correction after native validation rejected Unicode diacritics; canonical text preserved.";

export function portalTextDraftFromRow(row) {
  const source = row || {};
  return {
    canonicalText: source.canonical_text ?? "",
    suggestedPortalText: source.suggested_portal_text ?? "",
    selectedPortalText: source.selected_portal_text ?? "",
    generationVersion: source.generation_version ?? null,
    portalReviewStatus: normalizeReviewStatus(source.portal_review_status) || "PENDING",
    portalReviewNotes: source.portal_review_notes ?? "",
    rowVersion: source.row_version ?? null,
    reviewedBy: source.reviewed_by ?? null,
    reviewedAt: source.reviewed_at ?? null,
  };
}

export function isPortalDiseasesVerified(row) {
  const source = row || {};
  const status = normalizeReviewStatus(
    source.portal_review_status ?? source.portalReviewStatus,
  );
  const selected = safeText(source.selected_portal_text ?? source.selectedPortalText);
  return status === "VERIFIED" && selected !== "";
}

export function portalDiseasesCharsetOk(text) {
  const value = safeText(text);
  if (!value) return false;
  return PORTAL_DISEASES_CHARSET_RE.test(value);
}

export function portalTextEditableValue(draft) {
  const source = draft || {};
  if (safeText(source.selectedPortalText)) return source.selectedPortalText;
  if (safeText(source.suggestedPortalText)) return source.suggestedPortalText;
  return "";
}

export function lineDraftFromRow(row) {
  const source = row || {};
  return {
    sourceCompositionLineId: optionId(source.source_composition_line_id),
    ingredientTypeOptionId: effectiveOptionId(
      source.selected_ingredient_type_option_id,
      source.suggested_ingredient_type_option_id,
    ),
    ingredientFormOptionId: effectiveOptionId(
      source.selected_ingredient_form_option_id,
      source.suggested_ingredient_form_option_id,
    ),
    partUsedOptionId: effectiveOptionId(
      source.selected_part_used_option_id,
      source.suggested_part_used_option_id,
    ),
    measurementOptionId: effectiveOptionId(
      source.selected_measurement_option_id,
      source.suggested_measurement_option_id,
    ),
    reviewNotes: source.review_notes ?? "",
    rowVersion: source.row_version ?? null,
  };
}

export function actionsDraftFromRows(rows) {
  const list = Array.isArray(rows) ? rows : [];
  return list
    .slice()
    .sort((a, b) => toInt(a?.sequence_no) - toInt(b?.sequence_no))
    .map((row) => safeText(row?.action_text))
    .filter(Boolean);
}

function omitRowVersion(draft) {
  if (!draft || typeof draft !== "object") return draft || {};
  const copy = { ...draft };
  delete copy.rowVersion;
  return copy;
}

export function detailsDirty(draft, baseline) {
  return (
    JSON.stringify(omitRowVersion(draft)) !==
    JSON.stringify(omitRowVersion(baseline))
  );
}

export function lineDirty(draft, baseline) {
  return (
    JSON.stringify(omitRowVersion(draft)) !==
    JSON.stringify(omitRowVersion(baseline))
  );
}

export function actionsDirty(draft, baseline) {
  const a = Array.isArray(draft) ? draft.map((item) => safeText(item)) : [];
  const b = Array.isArray(baseline) ? baseline.map((item) => safeText(item)) : [];
  return JSON.stringify(a) !== JSON.stringify(b);
}

export function lineSelectionsComplete(draft) {
  return Boolean(
    optionId(draft?.ingredientTypeOptionId) &&
      optionId(draft?.ingredientFormOptionId) &&
      optionId(draft?.partUsedOptionId) &&
      optionId(draft?.measurementOptionId),
  );
}

function joinListWithAnd(items) {
  const list = (Array.isArray(items) ? items : []).map((item) => safeText(item)).filter(Boolean);
  if (!list.length) return "";
  if (list.length === 1) return list[0];
  if (list.length === 2) return `${list[0]} and ${list[1]}`;
  return `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
}

export const PRODUCT_DETAILS_DECLARATION_FIELDS = Object.freeze([
  { key: "containsBhang", label: "Contains Bhang" },
  { key: "containsOpium", label: "Contains Opium" },
  { key: "containsOtherNarcotic", label: "Contains Other Narcotic" },
  { key: "containsScheduleE1", label: "Contains Schedule E1" },
  { key: "containsSelfGeneratedAlcohol", label: "Contains Self-generated Alcohol" },
]);

export const COMBINED_RESTRICTED_DECLARATION_LABEL =
  "Contains Bhang / Apheem (Opium) / Other Narcotics Ingredients / Schedule E-1 Ingredients / Self Generated Alcohol?";

export const COMBINED_RESTRICTED_YES_UNAVAILABLE_COPY =
  "Yes cannot be recorded on this screen. It would need the specific restricted ingredient to be identified, which this screen does not capture.";

export function combinedRestrictedDeclarationState(draft) {
  const values = PRODUCT_DETAILS_DECLARATION_FIELDS.map((item) => draft?.[item.key]);
  if (values.some((value) => value === true)) return "yes";
  if (values.length && values.every((value) => value === false)) return "no";
  return "unreviewed";
}

export function applyCombinedRestrictedDeclaration(draft, value) {
  const next = { ...(draft || {}) };
  if (value === true) return next;
  const stored = value === false ? false : null;
  for (const item of PRODUCT_DETAILS_DECLARATION_FIELDS) {
    next[item.key] = stored;
  }
  return next;
}

export function actionLabelKey(value) {
  return safeText(value).toLowerCase();
}

export function vocabActionLabelSet(vocab) {
  const set = new Set();
  for (const item of Array.isArray(vocab) ? vocab : []) {
    const key = actionLabelKey(item?.label);
    if (key) set.add(key);
  }
  return set;
}

export function isVocabActionLabel(text, vocab) {
  return vocabActionLabelSet(vocab).has(actionLabelKey(text));
}

export function toggleVocabActionDraft(actions, label, selected) {
  const list = Array.isArray(actions) ? [...actions] : [];
  const key = actionLabelKey(label);
  if (!key) return list;
  const without = list.filter((item) => actionLabelKey(item) !== key);
  if (selected === false) return without;
  if (without.length !== list.length) return list;
  without.push(safeText(label));
  return without;
}

export function customActionDraftRows(actions, vocab) {
  const vocabKeys = vocabActionLabelSet(vocab);
  return (Array.isArray(actions) ? actions : []).filter((item) => {
    if (!safeText(item)) return true;
    return !vocabKeys.has(actionLabelKey(item));
  });
}

export function composeActionsDraft(vocab, actions) {
  const selected = new Set(
    (Array.isArray(actions) ? actions : []).map((item) => actionLabelKey(item)).filter(Boolean),
  );
  const vocabRows = (Array.isArray(vocab) ? vocab : [])
    .map((item) => safeText(item?.label))
    .filter((label) => selected.has(actionLabelKey(label)));
  return [...vocabRows, ...customActionDraftRows(actions, vocab)];
}

export function productDetailsVerifyGaps(draft) {
  const fields = [];
  if (!optionId(draft?.permissionPurposeTermId)) fields.push("Permission Purpose");
  if (!safeText(draft?.compositionTitle)) fields.push("Composition Title");
  if (!safeText(draft?.diseasesConditions)) fields.push("Diseases / Conditions");
  const declarations =
    combinedRestrictedDeclarationState(draft) === "unreviewed"
      ? ["Restricted-ingredient declaration"]
      : [];
  return {
    fields,
    declarations,
    ok: fields.length === 0 && declarations.length === 0,
  };
}

export function productDetailsVerifyPendingCopy(draft, { saveStatus } = {}) {
  if (saveStatus === "stale") return "Server data changed - refresh/review required";
  if (saveStatus === "failed") return "Save failed. Refresh and retry before verifying.";
  const gaps = productDetailsVerifyGaps(draft);
  if (gaps.ok) return "";
  const parts = [...gaps.fields];
  if (gaps.declarations.length === 1) {
    parts.push(`${gaps.declarations[0]} requires review`);
  } else if (gaps.declarations.length > 1) {
    parts.push(`${gaps.declarations.length} declarations require review`);
  }
  return `Verification pending: ${joinListWithAnd(parts)}.`;
}

export function canVerifyProductDetails(draft, { canEdit = true, saveStatus } = {}) {
  if (canEdit === false) return false;
  if (saveStatus === "failed" || saveStatus === "stale") return false;
  return productDetailsVerifyGaps(draft).ok === true;
}

export function lineMappingGaps(draft) {
  const missing = [];
  if (!optionId(draft?.ingredientTypeOptionId)) missing.push("Ingredient Type");
  if (!optionId(draft?.ingredientFormOptionId)) missing.push("Ingredient Form");
  if (!optionId(draft?.partUsedOptionId)) missing.push("Part Used");
  if (!optionId(draft?.measurementOptionId)) missing.push("Measurement Unit");
  return missing;
}

export function lineVerifyPendingCopy({
  draft,
  issues,
  lineId,
  reviewStatus,
  saveStatus,
  row,
} = {}) {
  if (isVerifiedStatus(reviewStatus)) return "This line is already approved.";
  if (saveStatus === "stale") return "Server data changed - refresh/review required";
  if (saveStatus === "failed") return "Save failed. Refresh and retry before verifying.";
  if (lineHasBlockerOrError(issues, lineId)) {
    return "This line has an open ERROR or BLOCKER issue.";
  }
  const missing = [...lineMappingGaps(draft), ...lineSourceGaps(row)];
  if (missing.length) {
    return `${joinListWithAnd(missing)} ${missing.length === 1 ? "is" : "are"} required.`;
  }
  return "";
}

export function canVerifyCompositionLine({
  draft,
  issues,
  lineId,
  reviewStatus,
  saveStatus,
  canEdit = true,
  row,
} = {}) {
  if (canEdit === false) return false;
  return !lineVerifyPendingCopy({ draft, issues, lineId, reviewStatus, saveStatus, row });
}

export function actionSetVerifyPendingCopy({ actions, reviewStatus, saveStatus } = {}) {
  if (isVerifiedStatus(reviewStatus)) return "Pharmacological actions are already approved.";
  if (saveStatus === "stale") return "Server data changed - refresh/review required";
  if (saveStatus === "failed") return "Save failed. Refresh and retry before verifying.";
  const list = Array.isArray(actions) ? actions : [];
  if (!list.length) return "Add at least one pharmacological action before verifying.";
  if (list.some((item) => !safeText(item))) {
    return "Every action needs approved wording before verifying.";
  }
  return "";
}

export function canVerifyActionSet({
  actions,
  reviewStatus,
  saveStatus,
  canEdit = true,
} = {}) {
  if (canEdit === false) return false;
  return !actionSetVerifyPendingCopy({ actions, reviewStatus, saveStatus });
}

export function verifyReviewedConfirmLabel(eligibleCount) {
  const count = toInt(eligibleCount);
  if (count < 1) return "No lines eligible";
  return `Approve ${count} reviewed lines`;
}

export function verifyReviewedEmptyGuidance(eligibleCount) {
  if (toInt(eligibleCount) > 0) return "";
  return "No ingredient lines are eligible yet. Use Save for review on a Pending line (or change a field so autosave runs) to move it to In Review.";
}

/** Display-only: live correction notes may store a literal \\n or \n between appends. */
export function normalizeReviewNotesForDisplay(value) {
  const text = value == null ? "" : String(value);
  return text.replace(/\\\\n/g, "\n").replace(/\\n/g, "\n");
}

export const CLASSIFICATION_OPTIONS_UNLOADED_COPY =
  "Options for this product type have not been loaded yet";

export function classificationScopedOptionsUnloaded(options, { productTypeSelected = false } = {}) {
  return productTypeSelected === true && selectableClassificationOptions(options).length === 0;
}

export const LINE_SAVE_FOR_REVIEW_LABEL = "Save for review";
export const LINE_SAVED_FOR_REVIEW_LABEL = "Saved for review";

/**
 * Explicit composition Save for review control.
 * Visible whenever the line is not VERIFIED. Stays enabled when values are unchanged
 * so default suggestions can be accepted; stays disabled (and does not re-save) when
 * another person already saved and the draft is still clean.
 */
export function lineSaveForReviewUi({
  reviewStatus,
  draft,
  baseline,
  stageRow,
  canWrite = true,
  busy = false,
} = {}) {
  if (isVerifiedStatus(reviewStatus)) {
    return {
      visible: false,
      enabled: false,
      label: LINE_SAVE_FOR_REVIEW_LABEL,
      title: "",
    };
  }
  const dirty = lineDirty(draft, baseline);
  const hasSaver = Boolean(stageRow?.saved_at);
  const savedByMe = hasSaver && stageRow?.saved_by_me === true;
  const savedByOther = hasSaver && stageRow?.saved_by_me !== true;
  if (!dirty && (savedByMe || savedByOther)) {
    return {
      visible: true,
      enabled: false,
      label: LINE_SAVED_FOR_REVIEW_LABEL,
      title: savedByOther
        ? "Another person already saved this line for review."
        : "This line is already saved for review.",
    };
  }
  const enabled = canWrite === true && busy !== true;
  return {
    visible: true,
    enabled,
    label: LINE_SAVE_FOR_REVIEW_LABEL,
    title: enabled
      ? "Save the current mapping for review, including accepted suggestions."
      : "",
  };
}

export function canPromoteFormulation({
  canEdit,
  productReviewStatus,
  compositionReviewComplete,
  verifiedLines,
  compositionLines,
  openBlockers,
  errorOrBlockerIssueCount,
  approvedFormulationPresent,
  workflowRowVersion,
} = {}) {
  if (!canEdit) return false;
  if (normalizeReviewStatus(productReviewStatus) !== "VERIFIED") return false;
  const linesComplete =
    compositionReviewComplete === true ||
    (toInt(compositionLines) > 0 &&
      toInt(verifiedLines) === toInt(compositionLines));
  if (!linesComplete) return false;
  if (toInt(openBlockers) > 0) return false;
  if (toInt(errorOrBlockerIssueCount) > 0) return false;
  if (approvedFormulationPresent === true) return false;
  if (workflowRowVersion == null || workflowRowVersion === "") return false;
  return true;
}

export function canVerifyProductWorkflow({
  canEdit,
  compositionReviewComplete,
  verifiedLines,
  compositionLines,
  openBlockers,
  workflowRowVersion,
  dossierReady,
  entryStatus,
  reviewStatus,
} = {}) {
  if (!canEdit) return false;
  if (normalizeReviewStatus(reviewStatus) === "VERIFIED") return false;
  if (normalizeEntryStatus(entryStatus) !== "NOT_STARTED") return false;
  if (dossierReady !== true) return false;
  const linesComplete =
    compositionReviewComplete === true ||
    (toInt(compositionLines) > 0 &&
      toInt(verifiedLines) === toInt(compositionLines));
  if (!linesComplete) return false;
  if (toInt(openBlockers) > 0) return false;
  if (workflowRowVersion == null || workflowRowVersion === "") return false;
  return true;
}

export function classifyRpcError(error) {
  const reopenRefusal = reopenRefusalMessage(error);
  if (reopenRefusal) {
    return { kind: ERROR_KIND.AUTHORIZATION, userMessage: reopenRefusal, retryable: false };
  }
  const fourEyes = fourEyesMessage(error);
  if (fourEyes) {
    return {
      kind: ERROR_KIND.AUTHORIZATION,
      userMessage: fourEyes.userMessage,
      retryable: false,
      fourEyes,
    };
  }

  const code = safeText(error?.code || error?.errcode);
  const message = safeText(error?.message || error?.error_description || error);
  const combined = `${code} ${message}`.toLowerCase();

  if (
    code === "42501" ||
    /not authenticated|permission is required|permission denied|42501/.test(
      combined,
    )
  ) {
    return {
      kind: ERROR_KIND.AUTHORIZATION,
      userMessage: "You do not have permission for this e-Aushadhi action.",
      retryable: false,
    };
  }

  if (
    code === "40001" ||
    /stale|row changed|changed or not found|refresh and retry|expected version/.test(
      combined,
    )
  ) {
    return {
      kind: ERROR_KIND.STALE,
      userMessage: "Server data changed - refresh/review required",
      retryable: false,
    };
  }

  if (
    /verified .* locked|reopen it for correction before editing|reopen .* before editing/.test(
      combined,
    )
  ) {
    return {
      kind: ERROR_KIND.LOCKED,
      userMessage:
        message ||
        "Approved ingredient line is locked. Reopen it for correction before editing.",
      retryable: false,
    };
  }

  if (
    /blocker|open error|prevents formulation|still has .*unverified|not in scope|must be verified|already exists/.test(
      combined,
    )
  ) {
    return {
      kind: ERROR_KIND.BLOCKER,
      userMessage: message || "Readiness or blocker rules prevented this action.",
      retryable: false,
    };
  }

  if (
    /required|invalid|blank|duplicate|cannot be|unsupported|unusable quantity/.test(
      combined,
    )
  ) {
    return {
      kind: ERROR_KIND.VALIDATION,
      userMessage: message || "Please correct the highlighted fields and retry.",
      retryable: false,
    };
  }

  if (
    /failed to fetch|network|cors|timeout|fetch/.test(combined) ||
    error?.isCorsError
  ) {
    return {
      kind: ERROR_KIND.NETWORK,
      userMessage: "Network error. Check the connection and try again.",
      retryable: true,
    };
  }

  return {
    kind: ERROR_KIND.SERVER,
    userMessage: looksLikeRawDatabaseError(message)
      ? "The server could not complete this action. Refresh and retry."
      : message || "The server could not complete this action.",
    retryable: false,
  };
}

export function looksLikeRawDatabaseError(message) {
  const text = safeText(message);
  if (!text) return false;
  return /pgrst|sqlstate|postgres|plpgsql|relation ["']|function .* is not unique|could not choose|ambiguous function|42725|42p01|42703|column .* does not exist|operator does not exist|\bhint:|\bdetail:/i.test(
    text,
  );
}

export function userMessageForError(error) {
  const classified = classifyRpcError(error);
  if (looksLikeRawDatabaseError(classified.userMessage)) {
    return "The server could not complete this action. Refresh and retry.";
  }
  return classified.userMessage;
}

export function mergePreservedLineDraft(serverRow, localDraft) {
  const fresh = lineDraftFromRow(serverRow);
  if (!localDraft) return { draft: fresh, preserved: false };
  const baselineShape = {
    ...fresh,
    ingredientTypeOptionId: localDraft.ingredientTypeOptionId,
    ingredientFormOptionId: localDraft.ingredientFormOptionId,
    partUsedOptionId: localDraft.partUsedOptionId,
    measurementOptionId: localDraft.measurementOptionId,
    reviewNotes: localDraft.reviewNotes,
  };
  const wasDirty = lineDirty(localDraft, lineDraftFromRow(serverRow));
  if (!wasDirty) return { draft: fresh, preserved: false };
  return {
    draft: {
      ...baselineShape,
      rowVersion: fresh.rowVersion,
    },
    preserved: true,
  };
}

export function findQueueRow(rows, productId) {
  const id = optionId(productId);
  const list = Array.isArray(rows) ? rows : [];
  return list.find((row) => idsEqual(row?.product_id, id)) || null;
}

export const CLASSIFICATION_OPTION_DOMAINS = Object.freeze([
  "PRODUCT_TYPE",
  "PRODUCT_CATEGORY",
  "PRODUCT_SUBTYPE",
]);

export const CLASSIFICATION_SUBTYPE_MODES = Object.freeze([
  "UNRESOLVED",
  "OPTION",
  "BLANK",
]);

export const CLASSIFICATION_SUBTYPE_INDEPENDENCE_NOTE =
  "Portal Sub Type is independent of internal dosage subtype. Internal Kuzhambu is not reused.";

export function normalizeClassificationSubtypeMode(value) {
  const mode = safeText(value).toUpperCase();
  return CLASSIFICATION_SUBTYPE_MODES.includes(mode) ? mode : "UNRESOLVED";
}

export function isDashOrBlankPortalOptionLabel(label) {
  const text = safeText(label);
  if (!text) return true;
  const lower = text.toLowerCase();
  return text === "-" || text === "–" || text === "—" || lower === "blank";
}

/** Portal Sub Type placeholders that mean “no subtype” (e.g. portal values 31 / 32). */
export const CLASSIFICATION_PLACEHOLDER_SUBTYPE_COPY =
  "No sub type (portal shows '-')";
export const CLASSIFICATION_MISSING_OPTION_COPY =
  "Selected option is not in the current list. Re-open the product or contact the administrator.";

export function classificationOptionPortalValue(option) {
  return safeText(option?.portal_external_id ?? option?.portal_value ?? option?.external_id);
}

/** Portal external ids 31/32 mean “no subtype” — Sub Type domain only. */
export function isPortalValuePlaceholderSubtype(option) {
  const portalValue = classificationOptionPortalValue(option);
  return portalValue === "31" || portalValue === "32";
}

export function isPortalPlaceholderSubtypeOption(option) {
  if (!option || typeof option !== "object") return false;
  if (isDashOrBlankPortalOptionLabel(option.label)) return true;
  return isPortalValuePlaceholderSubtype(option);
}

export function findClassificationOptionById(options, selectedId) {
  const id = optionId(selectedId);
  if (!id) return null;
  return (Array.isArray(options) ? options : []).find((opt) =>
    idsEqual(opt?.portal_option_id ?? opt?.id, id),
  ) || null;
}

/**
 * Display label for a selected classification option that is not in the fill-eligible list.
 * Never returns a raw option id.
 */
export function classificationSelectedOptionDisplay(options, selectedId, { domain } = {}) {
  const id = optionId(selectedId);
  if (!id) return { kind: "none", label: "" };
  const found = findClassificationOptionById(options, id);
  if (!found) {
    return { kind: "missing", label: CLASSIFICATION_MISSING_OPTION_COPY };
  }
  const domainCode = safeText(domain).toUpperCase();
  if (domainCode === "PRODUCT_SUBTYPE" && isPortalPlaceholderSubtypeOption(found)) {
    return { kind: "placeholder", label: CLASSIFICATION_PLACEHOLDER_SUBTYPE_COPY };
  }
  const label = safeText(found.label);
  if (!label) {
    return { kind: "missing", label: CLASSIFICATION_MISSING_OPTION_COPY };
  }
  return { kind: "ok", label };
}

export function isFillEligibleClassificationOption(option, { domain } = {}) {
  if (!option || typeof option !== "object") return false;
  if (option.fill_eligible === false) return false;
  if (isDashOrBlankPortalOptionLabel(option.label)) return false;
  const domainCode = safeText(domain).toUpperCase();
  if (domainCode === "PRODUCT_SUBTYPE" && isPortalValuePlaceholderSubtype(option)) {
    return false;
  }
  return Boolean(optionId(option.portal_option_id ?? option.id));
}

export function selectableClassificationOptions(options, { domain } = {}) {
  return (Array.isArray(options) ? options : []).filter((opt) =>
    isFillEligibleClassificationOption(opt, { domain }),
  );
}

export function classificationDraftFromReview(review) {
  const row = review || {};
  const subtypeMode = normalizeClassificationSubtypeMode(row.selected_subtype_mode);
  const selectedSubtype = optionId(row.selected_product_subtype_option_id);
  const suggestedSubtype = optionId(row.suggested_product_subtype_option_id);
  let productSubtypeOptionId = null;
  let draftMode = subtypeMode;
  if (subtypeMode === "OPTION") {
    productSubtypeOptionId = selectedSubtype ?? suggestedSubtype;
    draftMode = productSubtypeOptionId ? "OPTION" : "UNRESOLVED";
  } else if (subtypeMode === "BLANK") {
    productSubtypeOptionId = null;
    draftMode = "BLANK";
  } else {
    productSubtypeOptionId = null;
    draftMode = "UNRESOLVED";
  }
  return {
    productTypeOptionId: effectiveOptionId(
      row.selected_product_type_option_id,
      row.suggested_product_type_option_id,
    ),
    productCategoryOptionId: effectiveOptionId(
      row.selected_product_category_option_id,
      row.suggested_product_category_option_id,
    ),
    productSubtypeOptionId,
    subtypeMode: draftMode,
    reviewNotes: row.review_notes ?? "",
    rowVersion: row.row_version ?? null,
    reviewStatus: normalizeReviewStatus(row.review_status) || "PENDING",
  };
}

export function classificationDirty(draft, baseline) {
  return (
    JSON.stringify(omitRowVersion(draft)) !==
    JSON.stringify(omitRowVersion(baseline))
  );
}

export function classificationSuggestionCopy(review) {
  const row = review || {};
  return {
    productType: safeText(row.suggested_product_type_label) || "No suggestion",
    productCategory: safeText(row.suggested_product_category_label) || "No suggestion",
    productSubtype: safeText(row.suggested_product_subtype_label) || "No suggestion / Not yet resolved",
  };
}

export function classificationVerifyGaps(draft) {
  const gaps = [];
  if (!optionId(draft?.productTypeOptionId)) gaps.push("Product Type");
  if (!optionId(draft?.productCategoryOptionId)) gaps.push("Category / Dosage Form");
  const mode = normalizeClassificationSubtypeMode(draft?.subtypeMode);
  if (mode === "UNRESOLVED") gaps.push("Portal Sub Type (not yet resolved)");
  if (mode === "BLANK") gaps.push("Portal Sub Type (blank is not verifiable)");
  if (mode === "OPTION" && !optionId(draft?.productSubtypeOptionId)) {
    gaps.push("Portal Sub Type");
  }
  return gaps;
}

export function classificationVerifyPendingCopy(
  draft,
  { saveStatus, reviewStatus, categoryOptions, subtypeOptions } = {},
) {
  if (isVerifiedStatus(reviewStatus ?? draft?.reviewStatus)) {
    return "Portal Classification is already approved.";
  }
  if (saveStatus === "saving") return "Saving classification...";
  if (saveStatus === "stale") return "Server data changed - refresh/review required";
  if (saveStatus === "failed") return "Save failed. Refresh and retry before verifying.";
  const typeSelected = Boolean(optionId(draft?.productTypeOptionId));
  if (
    classificationScopedOptionsUnloaded(categoryOptions, { productTypeSelected: typeSelected })
    || classificationScopedOptionsUnloaded(subtypeOptions, { productTypeSelected: typeSelected })
  ) {
    return CLASSIFICATION_OPTIONS_UNLOADED_COPY;
  }
  const gaps = classificationVerifyGaps(draft);
  if (!gaps.length) return "";
  return `Verification pending: ${joinListWithAnd(gaps)}.`;
}

export function canVerifyClassification(
  draft,
  { canEdit = true, saveStatus, reviewStatus, categoryOptions, subtypeOptions } = {},
) {
  if (canEdit === false) return false;
  if (isVerifiedStatus(reviewStatus ?? draft?.reviewStatus)) return false;
  if (saveStatus === "saving" || saveStatus === "failed" || saveStatus === "stale") {
    return false;
  }
  const typeSelected = Boolean(optionId(draft?.productTypeOptionId));
  if (
    classificationScopedOptionsUnloaded(categoryOptions, { productTypeSelected: typeSelected })
    || classificationScopedOptionsUnloaded(subtypeOptions, { productTypeSelected: typeSelected })
  ) {
    return false;
  }
  return classificationVerifyGaps(draft).length === 0;
}

/**
 * Resolve subtype mode for draft/save.
 * BLANK is never a selectable mode: with a fill-eligible subtype → OPTION;
 * without one, recoverable drafts become UNRESOLVED (not an invisible BLANK trap).
 * Pass preserveBlank=true only when mirroring a server BLANK row before operator edit.
 */
export function resolveClassificationSubtypeMode({
  subtypeMode,
  productSubtypeOptionId,
  preserveBlank = false,
} = {}) {
  if (optionId(productSubtypeOptionId)) return "OPTION";
  const mode = normalizeClassificationSubtypeMode(subtypeMode);
  if (mode === "BLANK" && preserveBlank) return "BLANK";
  return "UNRESOLVED";
}

export function clearIncompatibleClassificationChildren({
  productTypeOptionId,
  productCategoryOptionId,
  productSubtypeOptionId,
  categoryOptions,
  subtypeOptions,
} = {}) {
  const typeId = optionId(productTypeOptionId);
  if (!typeId) {
    return {
      productCategoryOptionId: null,
      productSubtypeOptionId: null,
      subtypeMode: "UNRESOLVED",
    };
  }
  const categories = selectableClassificationOptions(categoryOptions);
  const subtypes = selectableClassificationOptions(subtypeOptions);
  const categoryOk = categories.some((opt) =>
    idsEqual(opt.portal_option_id ?? opt.id, productCategoryOptionId),
  );
  const subtypeOk = subtypes.some((opt) =>
    idsEqual(opt.portal_option_id ?? opt.id, productSubtypeOptionId),
  );
  const nextCategory = categoryOk ? optionId(productCategoryOptionId) : null;
  const nextSubtype = subtypeOk ? optionId(productSubtypeOptionId) : null;
  return {
    productCategoryOptionId: nextCategory,
    productSubtypeOptionId: nextSubtype,
    subtypeMode: resolveClassificationSubtypeMode({
      productSubtypeOptionId: nextSubtype,
    }),
  };
}

/** Never derive portal subtype from internal dosage/subtype labels (e.g. Kuzhambu). */
export function neverMapInternalDosageToPortalSubtype(internalSubtypeLabel) {
  const label = safeText(internalSubtypeLabel).toLowerCase();
  if (!label) return null;
  if (label.includes("kuzhambu")) return null;
  return null;
}

/** UX-3 Phase A — Fill on portal (display only; no enablement inference). */
export const PORTAL_ENTRY_NOT_ENABLED_COPY =
  "Portal entry is not enabled for this product yet.";
export const PORTAL_PRODUCT_CLOSED_COPY =
  "Already saved and confirmed on the portal.";
export const PORTAL_STEP_COMPOSITION_BLOCKED_COPY =
  "Composition portal fill is not available in this phase.";
export const PORTAL_STEP_QC_BLOCKED_COPY =
  "QC portal fill is not available in this phase.";
export const PORTAL_SAME_PERSON_WARNING_COPY =
  "You saved Product Details for review. Another Approver will need to fill this on the portal when entry is enabled.";
export const PORTAL_ENTRY_ON_NO_AUTOSAVE_COPY =
  "Portal entry is turned on. Automatic portal Save for this product is not available yet.";
export const PORTAL_MULTIPLE_SAVERS_COPY =
  "More than one person saved steps for review on this product, including you. An Approver who saved none of them must authorize the portal Save.";
export const PORTAL_APPROVER_ONLY_GATE_COPY =
  "Only an Approver can turn on portal entry or authorize a Save.";
export const PORTAL_GATE_APPROVER_REFUSAL_COPY = "Only an Approver can do this.";
export const PORTAL_GATE_REASON_RANGE_COPY =
  "Enter a reason between 10 and 1000 characters.";

export function portalGateReasonOk(reason) {
  const length = safeText(reason).length;
  return length >= 10 && length <= 1000;
}

export function portalGateRefusalMessage(error) {
  const code =
    fourEyesCodeIn(error?.message)
    || fourEyesCodeIn(error?.original?.message)
    || fourEyesCodeIn(error?.code)
    || fourEyesCodeIn(error?.original?.code);
  if (code === "APPROVER_ROLE_REQUIRED") return PORTAL_GATE_APPROVER_REFUSAL_COPY;
  return userMessageForError(error);
}

function portalFillStatusLabel(status) {
  return displayText(normalizeReviewStatus(status) || "PENDING", "PENDING");
}

function findStageReviewRow(stageReview, stage, itemKey = null) {
  const key = itemKey == null || itemKey === "" ? "" : String(itemKey);
  return (Array.isArray(stageReview) ? stageReview : []).find(
    (row) => row?.stage === stage && String(row.item_key || "") === key,
  ) || null;
}

/**
 * Fill on portal model for the Readiness tab.
 * Never decides enablement/readiness for Save; gate comes from the server row only.
 * B1: no Authorize / typed confirmation / worker calls.
 */
export function portalFillStepperModel({
  productId,
  review,
  classification,
  lines,
  actionsDraft,
  actionsReviewStatus,
  stageReview,
  gateEnabled = false,
  isApprover = false,
} = {}) {
  const closedProduct = Number(productId) === FIRST_CONTROLLED_PRODUCT_ID;
  const detailsStatus = normalizeReviewStatus(review?.review_status) || "PENDING";
  const classificationStatus =
    normalizeReviewStatus(classification?.review_status) || "PENDING";
  const actionsStatus = normalizeReviewStatus(actionsReviewStatus) || "PENDING";
  const statusRows = [
    {
      kind: "details",
      label: "Product Details",
      status: detailsStatus,
      statusLabel: portalFillStatusLabel(detailsStatus),
    },
    {
      kind: "classification",
      label: "Portal Classification",
      status: classificationStatus,
      statusLabel: portalFillStatusLabel(classificationStatus),
    },
  ];
  for (const line of Array.isArray(lines) ? lines : []) {
    const lineId = optionId(line?.source_composition_line_id);
    const lineStatus = normalizeReviewStatus(line?.review_status) || "PENDING";
    const rowNo = displayText(line?.source_row_no, "");
    const name = safeText(line?.raw_ingredient_name) || (lineId ? `Line ${lineId}` : "Line");
    statusRows.push({
      kind: "line",
      itemKey: lineId,
      label: rowNo ? `Composition line ${rowNo}: ${name}` : `Composition line: ${name}`,
      status: lineStatus,
      statusLabel: portalFillStatusLabel(lineStatus),
    });
  }
  const actionTexts = (Array.isArray(actionsDraft) ? actionsDraft : [])
    .map((text) => safeText(text))
    .filter(Boolean);
  if (!actionTexts.length) {
    statusRows.push({
      kind: "actions",
      label: "Pharmacological Action",
      status: actionsStatus,
      statusLabel: portalFillStatusLabel(actionsStatus),
    });
  } else {
    for (const text of actionTexts) {
      statusRows.push({
        kind: "action",
        label: `Pharmacological action: ${text}`,
        status: actionsStatus,
        statusLabel: portalFillStatusLabel(actionsStatus),
      });
    }
  }

  const detailsStage = findStageReviewRow(stageReview, "details");
  const classificationStage = findStageReviewRow(stageReview, "classification");
  const actionsStage = findStageReviewRow(stageReview, "actions");
  const authStages = [detailsStage, classificationStage, actionsStage].filter(Boolean);
  const savedByMe = authStages.some((row) => row.saved_by_me === true && row.saved_at);
  const savedByOther = authStages.some((row) => row.saved_at && row.saved_by_me !== true);
  const multipleSavers = !closedProduct && savedByMe && savedByOther;

  const samePersonWarning =
    !closedProduct
    && detailsStage?.saved_by_me === true
    && !isVerifiedStatus(detailsStatus)
      ? PORTAL_SAME_PERSON_WARNING_COPY
      : "";

  const unverifiedStageLabels = [];
  if (!isVerifiedStatus(detailsStatus)) unverifiedStageLabels.push("Product Details");
  if (!isVerifiedStatus(classificationStatus)) unverifiedStageLabels.push("Portal Classification");
  if (!isVerifiedStatus(actionsStatus)) unverifiedStageLabels.push("Pharmacological Action");
  for (const row of statusRows.filter((item) => item.kind === "line")) {
    if (!isVerifiedStatus(row.status)) unverifiedStageLabels.push(row.label);
  }

  const gateOn = gateEnabled === true;
  let screenState = "gate_off";
  let screenMessage = PORTAL_ENTRY_NOT_ENABLED_COPY;
  if (closedProduct) {
    screenState = "closed";
    screenMessage = PORTAL_PRODUCT_CLOSED_COPY;
  } else if (!gateOn) {
    screenState = "gate_off";
    screenMessage = PORTAL_ENTRY_NOT_ENABLED_COPY;
  } else if (multipleSavers) {
    screenState = "multiple_savers";
    screenMessage = PORTAL_MULTIPLE_SAVERS_COPY;
  } else if (savedByMe && unverifiedStageLabels.length === 0) {
    screenState = "same_person_blocked";
    screenMessage =
      "You saved a review step for this product. Another Approver must authorize the portal Save.";
  } else if (unverifiedStageLabels.length) {
    screenState = "stages_unverified";
    screenMessage = `Portal entry is turned on, but these steps are not verified yet: ${unverifiedStageLabels.join(", ")}.`;
  } else {
    screenState = "ready";
    screenMessage = PORTAL_ENTRY_ON_NO_AUTOSAVE_COPY;
  }

  const detailsStepReason = !gateOn
    ? PORTAL_ENTRY_NOT_ENABLED_COPY
    : PORTAL_ENTRY_ON_NO_AUTOSAVE_COPY;

  const portalSteps = closedProduct
    ? []
    : [
        {
          id: "product_details",
          label: "Product Details",
          blocked: true,
          reason: detailsStepReason,
        },
        {
          id: "composition",
          label: "Composition",
          blocked: true,
          reason: PORTAL_STEP_COMPOSITION_BLOCKED_COPY,
        },
        {
          id: "qc",
          label: "QC",
          blocked: true,
          reason: PORTAL_STEP_QC_BLOCKED_COPY,
        },
      ];

  return {
    closedProduct,
    closedMessage: closedProduct ? PORTAL_PRODUCT_CLOSED_COPY : "",
    portalEntryMessage: closedProduct ? "" : screenMessage,
    gateEnabled: gateOn,
    gateOnMessage: gateOn && !closedProduct ? PORTAL_ENTRY_ON_NO_AUTOSAVE_COPY : "",
    screenState,
    unverifiedStageLabels,
    multipleSavers,
    statusRows,
    portalSteps,
    samePersonWarning,
    samePersonWarningBlocks: false,
    isApprover: isApprover === true,
    showGateToggle: !closedProduct && isApprover === true,
    approverOnlyCopy: PORTAL_APPROVER_ONLY_GATE_COPY,
    showSaveUi: false,
    showSubmit: false,
    showAuthorizeUi: false,
    showTypedConfirmation: false,
  };
}
