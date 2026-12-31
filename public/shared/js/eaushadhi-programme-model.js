/**
 * Pure view-model helpers for the e-Aushadhi programme views. No DOM, no network, no server-state recomputation:
 * every status shown comes from the server projection; this file only turns codes into plain language and tones.
 *
 * Tone is always paired with a text label in the UI so state is never conveyed by colour alone.
 */

/** @typedef {"success"|"info"|"warning"|"danger"|"neutral"} Tone */

export const OVERALL_STATUS_COPY = Object.freeze({
  IDENTITY_CONFLICT: { label: "Identity to resolve", tone: "danger", help: "The product record needs to be matched to the licence before anything else can proceed." },
  COMPLETE: { label: "Complete", tone: "success", help: "Every required step is verified on the portal and nothing is outstanding." },
  EXECUTION_BLOCKED: { label: "Portal outcome to reconcile", tone: "danger", help: "A portal save has an unreconciled or conflicting outcome. Stop and reconcile before any further entry." },
  MISSING_DATA: { label: "Information missing", tone: "neutral", help: "Required source data, documents or terminology are not yet in place." },
  PENDING_VERIFICATION: { label: "Awaiting verification", tone: "info", help: "Data is in place and needs a person to verify it." },
  PENDING_APPROVAL: { label: "Awaiting approval", tone: "info", help: "Verified data needs approval from a different approver." },
  PORTAL_ENTRY_PENDING: { label: "Ready for portal entry", tone: "info", help: "Approved and waiting for portal entry or portal verification." },
});

export const NEXT_ACTION_COPY = Object.freeze({
  RESOLVE_PRODUCT_IDENTITY: { label: "Resolve the product identity", detail: "Match this product to its licence record.", tab: "overview", needs: "edit" },
  RECONCILE_PORTAL_OUTCOME: { label: "Reconcile the portal outcome", detail: "A portal save was ambiguous or conflicting. Check the portal read-only and reconcile before any retry.", tab: "overview", needs: "edit" },
  ENTER_PRODUCT_INFORMATION: { label: "Enter product information", detail: "Fill in Product Details, Composition and the QC Register for this product.", tab: "details", needs: "edit" },
  PREPARE_SOURCE_DATA: { label: "Prepare the source data", detail: "Create the review rows for this product from its verified source.", tab: "overview", needs: "edit" },
  REGISTER_REQUIRED_DOCUMENT: { label: "Add the required document", detail: "Upload the missing approved product copy in the Documents tab.", tab: "documents", needs: "edit" },
  VERIFY_TERMINOLOGY_MAPPING: { label: "Verify the terminology mapping", detail: "A reference term has no verified portal mapping yet.", tab: "composition", needs: "edit" },
  REVERIFY_CHANGED_CONTENT: { label: "Re-verify changed content", detail: "Content changed after approval. Review and save it again.", tab: "overview", needs: "edit" },
  SAVE_FOR_REVIEW: { label: "Save sections for review", detail: "Complete and save the remaining sections so a second person can approve them.", tab: "overview", needs: "edit" },
  APPROVE_BY_DIFFERENT_APPROVER: { label: "Approve (different approver)", detail: "Sections are saved. An approver who did not save them must approve.", tab: "overview", needs: "approve" },
  ENTER_PORTAL_PRODUCT_DETAILS: { label: "Enter Product Details on the portal", detail: "Data is approved. Portal entry runs in the desktop app only.", tab: "details", needs: "portal" },
  VERIFY_PORTAL_PRODUCT_DETAILS: { label: "Verify Product Details on the portal", detail: "Entry was started. The portal result must be verified.", tab: "details", needs: "portal" },
  ENTER_PORTAL_COMPOSITION: { label: "Enter Composition on the portal", detail: "Data is approved. Portal entry runs in the desktop app only.", tab: "composition", needs: "portal" },
  VERIFY_PORTAL_COMPOSITION: { label: "Verify Composition on the portal", detail: "Some lines are on the portal. The exact set must be verified.", tab: "composition", needs: "portal" },
  ENTER_PORTAL_QC_REGISTER: { label: "Enter the QC Register on the portal", detail: "Data is approved. Portal entry runs in the desktop app only.", tab: "qc", needs: "portal" },
  VERIFY_PORTAL_QC_REGISTER: { label: "Verify the QC Register on the portal", detail: "Entry was made. The portal result must be verified.", tab: "qc", needs: "portal" },
  NONE: { label: "Nothing outstanding", detail: "No further action is required.", tab: "overview", needs: null },
});

const PREP_WORDS = { NO_SOURCE: "no source data yet", NOT_STARTED: "not started", IN_PREPARATION: "in preparation" };

/** When the server's next step is to prepare data, say which part is still open (read from the server's own stage preparation states). */
function prepareDetail(item) {
  const parts = [["Product Details", item?.product_details], ["Composition", item?.composition], ["QC Register", item?.qc_register]]
    .filter(([, st]) => st && PREP_WORDS[st.preparation_status])
    .map(([label, st]) => ({ text: `${label}: ${PREP_WORDS[st.preparation_status]}`, started: st.preparation_status === "IN_PREPARATION" }));
  if (!parts.length) return null;
  return { label: parts.some((p) => p.started) ? "Complete the data preparation" : "Prepare the source data", detail: parts.map((p) => p.text).join(" \u00b7 ") };
}

export function describeNextAction(code, item = null) {
  if (code === "PREPARE_SOURCE_DATA" || code === "ENTER_PRODUCT_INFORMATION") {
    const extra = prepareDetail(item);
    if (extra) return { ...NEXT_ACTION_COPY[code], ...extra, ...(code === "ENTER_PRODUCT_INFORMATION" ? { label: NEXT_ACTION_COPY[code].label } : {}), known: true, code };
  }
  if (code == null) return { label: "Not available", detail: "The server did not report a next step.", tab: "overview", needs: null, known: false, code: null };
  const hit = NEXT_ACTION_COPY[code];
  if (hit) return { ...hit, known: true, code };
  return { label: humanizeCode(code), detail: "", tab: "overview", needs: null, known: false, code };
}

export function describeOverallStatus(code) {
  if (code == null) return { label: "Unavailable", tone: "neutral", help: "Status could not be read.", known: false, code: null };
  const hit = OVERALL_STATUS_COPY[code];
  if (hit) return { ...hit, known: true, code };
  return { label: `Unknown status (${humanizeCode(code)})`, tone: "neutral", help: "This status is not recognised by this version of the page. It is not treated as complete.", known: false, code };
}

export function humanizeCode(code) {
  const text = String(code ?? "").replace(/_/g, " ").toLowerCase().trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "Unknown";
}

export const BLOCKER_CATEGORY_COPY = Object.freeze({
  IDENTITY: { label: "Identity", tone: "danger" },
  MISSING_DATA: { label: "Missing information", tone: "neutral" },
  PENDING_VERIFICATION: { label: "Needs verification", tone: "info" },
  PENDING_APPROVAL: { label: "Needs approval", tone: "info" },
  STALE: { label: "Changed since approval", tone: "warning" },
  EXECUTION: { label: "Portal outcome", tone: "danger" },
  IN_FLIGHT: { label: "In progress", tone: "info" },
});

/** Known server blocker codes -> plain wording and what to do. Unknown codes are still shown (never hidden). */
export const BLOCKER_CODE_COPY = Object.freeze({
  PRODUCT_RECORD_MISSING: ["Product record missing", "Create or link the product record before this licence can proceed."],
  NOT_IN_DOSSIER_SCOPE: ["Not in dossier scope", "Bring the product into the licensed dossier scope."],
  LICENSED_CLASSIFICATION_CONFLICT: ["Licensed classification conflict", "The licence records give this product more than one classification (Classical or Proprietary). Correct the licensed product record so there is exactly one; nothing can be registered for this product until then."],
  LICENSED_SYSTEM_OF_MEDICINE_CONFLICT: ["Licensed system of medicine conflict", "The licence records give this product more than one system of medicine. Correct the licensed product record so there is exactly one; nothing can be registered for this product until then."],
  NOT_LICENSED_CLASSIFICATION: ["Not a licensed classification", "The product is not classified as Classical or Proprietary."],
  AMBIGUOUS_PRODUCT_NAME: ["Product name is shared", "More than one product has this name. Resolve which one holds the licence."],
  APPROVED_PRODUCT_COPY_MISSING: ["Approved product copy missing", "Upload and register the approved product copy."],
  ATTACHMENT_INTEGRITY_UNVERIFIED: ["Document integrity not confirmed", "A document is inactive, mismatched, missing or changed. Open Documents and upload a current file."],
  SOURCE_RESOLUTION_MISSING: ["Source not resolved", "The source product has not been verified against this product."],
  COMPOSITION_SOURCE_MISSING: ["Composition source missing", "No composition source lines are available for this product."],
  COMPOSITION_LINES_NOT_SEEDED: ["Composition lines not prepared", "Prepare the stage rows so composition lines can be reviewed."],
  COMPOSITION_REVIEW_NOT_SEEDED: ["Composition review not prepared", "Prepare the stage rows so composition lines can be reviewed."],
  COMPOSITION_LINE_OPTIONS_INCOMPLETE: ["Composition line options incomplete", "Choose the missing options on the composition lines."],
  DETAILS_REVIEW_INCOMPLETE: ["Product Details review incomplete", "Finish and save the Product Details sections."],
  CLASSIFICATION_REVIEW_INCOMPLETE: ["Classification review incomplete", "Finish and save the classification section."],
  ACTIONS_MISSING: ["Pharmacological action missing", "Add the pharmacological action."],
  TERMINOLOGY_MAPPING_MISSING: ["Terminology mapping missing", "Map the reference term to a portal option."],
  TERMINOLOGY_MAPPING_CANDIDATE_ONLY: ["Terminology mapping is a draft", "A draft mapping is not usable. A separate person must verify it."],
  QC_PREPARATION_MISSING: ["QC preparation missing", "Prepare the QC Register data."],
  QC_FIELDS_INCOMPLETE: ["QC fields incomplete", "Complete the remaining QC fields."],
  QC_DATES_INVALID_OR_MISSING: ["QC dates missing or invalid", "Enter Study Start, Study End and Report dates (start \u2264 end \u2264 report \u2264 today)."],
  QC_DATE_BASIS_MISSING_OR_NOT_ALLOWED: ["QC date basis missing", "State where the QC dates come from. Laboratory analysis dates are not a valid basis."],
  QC_OUT_LAB_EVIDENCE_MISSING: ["Outside-laboratory evidence missing", "Attach the outside-laboratory evidence."],
  QC_REPORT_EVIDENCE_NOT_BOUND: ["QC test report not bound", "Reserve, upload and register the QC test report."],
  QC_READINESS_NOT_MET: ["QC readiness not met", "Complete the QC readiness checks."],
  PRODUCT_DETAILS_AWAITING_REVIEW: ["Product Details awaiting verification", "A reviewer must verify Product Details."],
  COMPOSITION_AWAITING_REVIEW: ["Composition awaiting verification", "A reviewer must verify the Composition lines."],
  QC_AWAITING_REVIEW: ["QC Register awaiting verification", "A reviewer must verify the QC Register."],
  PRODUCT_DETAILS_AWAITING_APPROVER: ["Product Details awaiting approval", "An approver other than the saver must approve."],
  COMPOSITION_AWAITING_APPROVER: ["Composition awaiting approval", "An approver other than the saver must approve."],
  QC_AWAITING_APPROVER: ["QC Register awaiting approval", "An approver other than the saver must approve."],
  PRODUCT_DETAILS_APPROVAL_STALE: ["Product Details changed after approval", "Re-verify the changed Product Details."],
  COMPOSITION_APPROVAL_STALE: ["Composition changed after approval", "Re-verify the changed Composition."],
  QC_PAYLOAD_CHANGED_AFTER_VERIFICATION: ["QC data changed after verification", "Re-verify the QC Register."],
  SOURCE_CHANGED_AFTER_PORTAL_VERIFICATION: ["Source changed after portal verification", "The source changed after the portal was verified. Reconcile before any further entry."],
  AMBIGUOUS_SAVE_UNRECONCILED: ["Portal save outcome unknown", "Do not retry. Check the portal read-only and reconcile."],
  DUPLICATE_PORTAL_ROW: ["Duplicate portal row", "A duplicate row exists on the portal. Reconcile before any further entry."],
  PORTAL_ROW_CONFLICT: ["Portal row conflicts", "A portal row conflicts with the approved data. Reconcile."],
  FINAL_SUBMIT_NOT_AUTHORIZED: ["Final submit not authorised", "The product was submitted without authorisation. Escalate."],
  SAVE_UNAUTHORIZED: ["Unauthorised portal save", "A save was made without authorisation. Escalate."],
  SAVE_FOUND_UNAUTHORIZED: ["Unauthorised portal save found", "A save was found that was not authorised. Escalate."],
  ROW_MISMATCH: ["Portal row differs from approved data", "Reconcile the portal row with the approved data."],
  DOCUMENT_MISMATCH: ["Portal document differs", "Reconcile the attached document."],
  ACTIVE_RUN: ["A portal run is in progress", "Wait for the active run, or open it to resume."],
  QC_PORTAL_VERIFICATION_PENDING: ["QC portal verification pending", "Verify the QC Register on the portal."],
  APPROVED_FORMULATION_MISSING: ["Approved formulation missing", "Open the product and approve its formulation."],
  COMPOSITION_TITLE_MISSING: ["Composition title missing", "Open the product and enter the composition title."],
  CONTROLLED_DECLARATION_UNVERIFIED: ["Controlled declaration unverified", "Open the product and have the controlled declaration verified."],
  DISEASES_CONDITIONS_MISSING: ["Diseases and conditions missing", "Open the product and add the diseases and conditions."],
  PHARMACOLOGICAL_ACTION_MISSING: ["Pharmacological action missing", "Open the product and add the pharmacological action."],
  DOSAGE_FORM_MISSING: ["Dosage form missing", "Open the product and choose the dosage form."],
  MEDICINE_CLASS_MISSING: ["Medicine class missing", "Open the product and choose the medicine class."],
  SUBTYPE_MISSING: ["Subtype missing", "Open the product and choose the subtype."],
  SYSTEM_MISSING: ["System of medicine missing", "Open the product and choose the system of medicine."],
  BLOCKING_RECONCILIATION_ISSUE: ["Blocking reconciliation issue", "Open the product and resolve the reconciliation issue before any further entry."],
});

/** Where in the product workspace a requirement is worked on. Unknown or identity-level codes have no destination (nothing is guessed). */
const BLOCKER_TAB_EXPLICIT = Object.freeze({
  QC_PORTAL_VERIFICATION_PENDING: "overview", QC_PAYLOAD_CHANGED_AFTER_VERIFICATION: "qc", QC_AWAITING_REVIEW: "qc", QC_AWAITING_APPROVER: "qc",
  APPROVED_FORMULATION_MISSING: "composition", SOURCE_CHANGED_AFTER_PORTAL_VERIFICATION: "overview", SOURCE_RESOLUTION_MISSING: "composition",
  APPROVED_PRODUCT_COPY_MISSING: "documents", ATTACHMENT_INTEGRITY_UNVERIFIED: "documents",
  ACTIONS_MISSING: "details", PHARMACOLOGICAL_ACTION_MISSING: "details", CONTROLLED_DECLARATION_UNVERIFIED: "details",
  DETAILS_REVIEW_INCOMPLETE: "details", CLASSIFICATION_REVIEW_INCOMPLETE: "details", DISEASES_CONDITIONS_MISSING: "details",
  DOSAGE_FORM_MISSING: "details", MEDICINE_CLASS_MISSING: "details", SUBTYPE_MISSING: "details",
  TERMINOLOGY_MAPPING_MISSING: "composition", TERMINOLOGY_MAPPING_CANDIDATE_ONLY: "composition",
  AMBIGUOUS_SAVE_UNRECONCILED: "overview", DUPLICATE_PORTAL_ROW: "overview", PORTAL_ROW_CONFLICT: "overview", FINAL_SUBMIT_NOT_AUTHORIZED: "overview",
  SAVE_UNAUTHORIZED: "overview", SAVE_FOUND_UNAUTHORIZED: "overview", ROW_MISMATCH: "overview", DOCUMENT_MISMATCH: "overview", ACTIVE_RUN: "overview",
});
export const WORKSPACE_TAB_LABEL = Object.freeze({ details: "Product Details", composition: "Composition", qc: "QC Register", documents: "Documents", readiness: "Readiness" });

export function blockerTab(code) {
  const c = String(code ?? "");
  if (BLOCKER_TAB_EXPLICIT[c]) return BLOCKER_TAB_EXPLICIT[c];
  if (c.startsWith("QC_")) return "qc";
  if (c.startsWith("PRODUCT_DETAILS_")) return "details";
  if (c.startsWith("COMPOSITION_")) return "composition";
  if (c.startsWith("SHELF_LIFE_")) return "documents";
  return null;
}

export function describeBlocker(blocker) {
  const category = String(blocker?.category ?? "");
  const code = String(blocker?.code ?? "");
  const cat = BLOCKER_CATEGORY_COPY[category] || { label: humanizeCode(category) || "Other", tone: "neutral" };
  const hit = BLOCKER_CODE_COPY[code];
  return {
    category,
    code,
    categoryLabel: cat.label,
    tone: cat.tone,
    label: hit ? hit[0] : humanizeCode(code),
    action: hit ? hit[1] : "This requirement is not described by this version of the page. Open the product and check the technical details.",
    known: Boolean(hit) && category in BLOCKER_CATEGORY_COPY,
    tab: blockerTab(code),
  };
}

export const DOCUMENT_STATE_COPY = Object.freeze({
  MISSING: { label: "Missing", tone: "warning", help: "No current document is registered." },
  REGISTERED: { label: "Registered", tone: "info", help: "Registered with a stored digest. The programme overview does not byte-check approved copies; the Documents tab shows the byte check." },
  INTEGRITY_UNVERIFIED: { label: "Integrity not confirmed", tone: "warning", help: "The approved copy is present but not active or has no digest." },
});

export function describeDocumentState(code) {
  if (code == null) return { label: "Unavailable", tone: "neutral", help: "State could not be read.", known: false, code: null };
  const hit = DOCUMENT_STATE_COPY[code];
  if (hit) return { ...hit, known: true, code };
  return { label: `Unknown (${humanizeCode(code)})`, tone: "neutral", help: "Not recognised by this version of the page. It is not counted as verified.", known: false, code };
}

export const STAGE_LABEL = Object.freeze({ PRODUCT_DETAILS: "Product Details", COMPOSITION: "Composition", QC_REGISTER: "QC Register" });
export const STAGE_FIELD = Object.freeze({ PRODUCT_DETAILS: "product_details", COMPOSITION: "composition", QC_REGISTER: "qc_register" });
export const STAGE_TAB = Object.freeze({ PRODUCT_DETAILS: "details", COMPOSITION: "composition", QC_REGISTER: "qc" });

const PREP = { NO_SOURCE: ["No source", "warning"], NOT_STARTED: ["Not started", "neutral"], IN_PREPARATION: ["In preparation", "info"], PREPARED: ["Prepared", "success"] };
const VALID = { VALID: ["Valid", "success"], INVALID: ["Needs fixes", "warning"] };
const APPROVAL = { NOT_VERIFIED: ["Not verified", "neutral"], PARTIALLY_APPROVED: ["Partly approved", "info"], PENDING_APPROVAL: ["Awaiting approval", "info"], APPROVED: ["Approved", "success"], STALE: ["Changed since approval", "warning"] };
const PORTAL = { NOT_STARTED: ["Not entered", "neutral"], PARTIAL: ["Partly entered", "info"], PORTAL_VERIFIED: ["Verified on portal", "success"] };

function pick(map, key, fallbackLabel) {
  if (key == null) return { label: "Unavailable", tone: "neutral", known: false, code: null };
  const hit = map[key];
  if (hit) return { label: hit[0], tone: hit[1], known: true, code: key };
  return { label: `${fallbackLabel}: ${humanizeCode(key)}`, tone: "neutral", known: false, code: key };
}

/**
 * Stage matrix row for one independent portal stage. Preparation, validation, approval, portal status and execution
 * authorisation are shown separately; `ready` is the server's stage flag, never recomputed. Preparation readiness is
 * explicitly NOT permission to execute (execution_authorized means the product is verified, and the portal page check still applies).
 */
export function describeStage(stage) {
  if (!stage) return null;
  const portal = pick(PORTAL, stage.portal_status, "Portal");
  return {
    stage: stage.stage,
    label: STAGE_LABEL[stage.stage] || humanizeCode(stage.stage),
    tab: STAGE_TAB[stage.stage] || "overview",
    preparation: pick(PREP, stage.preparation_status, "Preparation"),
    validation: pick(VALID, stage.validation_status, "Validation"),
    approval: pick(APPROVAL, stage.approval_status, "Approval"),
    portal,
    portalVerified: stage.portal_status === "PORTAL_VERIFIED",
    dataReady: stage.portal_ready === true,
    authorized: stage.execution_authorized === true,
    activeRunId: stage.active_run_id ?? null,
    counts: { required: stage.required_count, complete: stage.complete_count, verified: stage.verified_count, inReview: stage.in_review_count },
    lastOutcome: stage.last_outcome ?? null,
    portalVerifiedAt: stage.portal_verified_at ?? null,
    entryNote: stage.portal_ready === true
      ? stage.execution_authorized === true
        ? "Data is ready. The desktop app checks the portal page before entering."
        : "Data is ready. The product is not yet verified in the product master, so it cannot be entered."
      : "Not ready for portal entry.",
    blockers: (stage.blockers || []).map(describeBlocker),
    provisionalLaboratory: stage.provisional_laboratory === true,
    qcReadinessStatus: stage.readiness_status ?? null,
    governedLineCount: stage.governed_line_count ?? null,
    portalMatchCount: stage.portal_match_count ?? null,
  };
}

export function stageList(item) {
  if (!item) return [];
  const stages = [item.product_details, item.composition, item.qc_register].map(describeStage).filter(Boolean);
  if (String(item.classification || "").toLowerCase() !== "classical") return stages;
  // a classical composition is its book reference, so "no lines" wording would mislead
  const noLines = ["COMPOSITION_SOURCE_MISSING", "COMPOSITION_LINES_NOT_SEEDED", "COMPOSITION_REVIEW_NOT_SEEDED"];
  return stages.map((stage) => stage.tab !== "composition" ? stage : {
    ...stage,
    blockers: stage.blockers.map((b) => noLines.includes(b.code) ? { ...b, label: "Book reference not confirmed", action: "Open the product and confirm the book reference on the Composition tab." } : b),
  });
}

/**
 * Overview card -> exact server drill-down filter, or null when the server offers no such filter.
 * We deliberately do not map overlapping counts that have no server filter (source/verification/approval complete):
 * a card without a filter is rendered as a count only.
 */
export const SUMMARY_DRILLDOWNS = Object.freeze({
  portal_ready_count: { readiness: "PORTAL_READY" },
  fully_complete_count: { readiness: "COMPLETE" },
  blocked_count: { readiness: "EXECUTION_BLOCKED" },
  product_details_verified_count: { portalStage: "PRODUCT_DETAILS", portalStageState: "VERIFIED" },
  composition_verified_count: { portalStage: "COMPOSITION", portalStageState: "VERIFIED" },
  qc_register_verified_count: { portalStage: "QC_REGISTER", portalStageState: "VERIFIED" },
  total_licensed_products: {},
});

export function partitionDrilldown(status) {
  return { readiness: status };
}

export function blockerDrilldown(code) {
  return { blocker: code };
}

/** Human description of an active inventory filter set, used for chips and for the count line. */
export function describeFilters(filters, { stageLabels = STAGE_LABEL } = {}) {
  const f = filters || {};
  const chips = [];
  if (f.search) chips.push({ key: "search", label: `Search: \u201c${f.search}\u201d` });
  if (f.productId) chips.push({ key: "productId", label: `Product ID ${f.productId}` });
  if (f.system) chips.push({ key: "system", label: `System: ${f.system}` });
  if (f.classification) chips.push({ key: "classification", label: `Class: ${f.classification}` });
  if (f.readiness) chips.push({ key: "overview", label: f.readiness === "PORTAL_READY" ? "Ready for portal entry (all steps)" : `Status: ${describeOverallStatus(f.readiness).label}` });
  if (f.portalStage) chips.push({ key: "portalStage", label: `${stageLabels[f.portalStage] || humanizeCode(f.portalStage)}: ${f.portalStageState === "VERIFIED" ? "verified on portal" : f.portalStageState === "NOT_VERIFIED" ? "not verified" : "any"}` });
  if (f.blocker) chips.push({ key: "blocker", label: `Requirement: ${describeBlocker({ category: "", code: f.blocker }).label}` });
  return chips;
}

export function activeFilterCount(filters) {
  const f = filters || {};
  let n = 0;
  for (const k of ["productId", "system", "classification", "readiness", "portalStage", "blocker"]) if (f[k]) n += 1;
  return n;
}

export function emptyFilters() {
  return { search: "", productId: "", system: "", classification: "", readiness: "", portalStage: "", portalStageState: "", blocker: "" };
}

/** Role capability for an action's `needs`. "unknown" = roles not loaded; never silently allowed. */
export function actorCanAct(needs, roles, { portalAvailable = false } = {}) {
  if (needs == null) return { allowed: true, reason: "" };
  if (!roles) return { allowed: "unknown", reason: "Your role could not be read." };
  if (needs === "edit") return roles.can_edit ? { allowed: true, reason: "" } : { allowed: false, reason: "You have view-only access." };
  if (needs === "approve") {
    if (!roles.is_approver) return { allowed: false, reason: "Needs an approver. You are not one." };
    return { allowed: true, reason: "You must not be the person who last saved these sections." };
  }
  if (needs === "portal") {
    if (!roles.can_edit) return { allowed: false, reason: "You have view-only access." };
    if (!portalAvailable) return { allowed: false, reason: "Portal entry runs in the SASV desktop app only." };
    return { allowed: true, reason: "" };
  }
  return { allowed: "unknown", reason: "" };
}

export function rolesSummary(roles) {
  if (!roles) return "Role unavailable";
  const parts = [];
  parts.push(roles.can_edit ? "Editor" : "Viewer (read-only)");
  if (roles.is_verifier) parts.push("Verifier");
  if (roles.is_approver) parts.push("Approver");
  return parts.join(" \u00b7 ");
}

/* -------------------------------------------------------------------------------------------- *
 * Error class -> readable action (package \u00a75 error semantics)
 * -------------------------------------------------------------------------------------------- */
export const ERROR_CLASS_COPY = Object.freeze({
  PERMISSION_DENIED: { title: "You are not allowed to do this", action: "Ask a colleague with the right role, or check that the action is authorised for this product.", severity: "warning", refresh: false },
  INVALID_INPUT: { title: "Something in the request needs correcting", action: "Check the highlighted fields and try again.", severity: "warning", refresh: false },
  MISSING_EVIDENCE: { title: "Required evidence is missing", action: "Add the missing document or evidence first, then try again.", severity: "warning", refresh: true },
  STALE_ROW_VERSION: { title: "Someone else changed this first", action: "The latest version was reloaded. Your entries are kept. Compare, then submit again yourself.", severity: "warning", refresh: true },
  APPROVAL_CONFLICT: { title: "Approval rules were not met", action: "A different approver must approve, on unchanged content that was saved for review.", severity: "warning", refresh: true },
  INVALID_TRANSITION: { title: "This step is not allowed right now", action: "The record is in a different state. Reload and check what is outstanding.", severity: "warning", refresh: true },
  ACTIVE_RUN_CONFLICT: { title: "A portal run is already in progress", action: "Open the existing run instead of starting another.", severity: "warning", refresh: true },
  AMBIGUOUS_PORTAL_OUTCOME: { title: "The portal outcome is unknown", action: "Stop. Do not retry. Check the portal read-only and reconcile.", severity: "danger", refresh: true },
  ALREADY_COMPLETE: { title: "Already done", action: "Nothing more is needed. The page was refreshed.", severity: "info", refresh: true },
  NOT_FOUND: { title: "That record was not found", action: "The list was refreshed. It may have changed or you may need to choose again.", severity: "warning", refresh: true },
  CONTENT_CHANGED: { title: "The content changed", action: "Reload and review the change, then submit again yourself.", severity: "warning", refresh: true },
  UNCLASSIFIED: { title: "Something went wrong", action: "Try again. If it keeps happening, quote the reference below to the administrator.", severity: "danger", refresh: false },
});

export function describeErrorClass(cls) {
  const hit = ERROR_CLASS_COPY[cls];
  if (hit) return { ...hit, class: cls };
  return { ...ERROR_CLASS_COPY.UNCLASSIFIED, class: "UNCLASSIFIED" };
}

/** Format an ISO timestamp as IST (Asia/Kolkata). Returns "Not available" for null/invalid, never a fabricated time. */
export function formatIst(value) {
  if (!value) return "Not available";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "Not available";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
  return `${parts} IST`;
}

export function formatPercent(entry) {
  if (!entry || entry.status !== "AVAILABLE" || entry.value == null) return "Not available";
  return `${Number(entry.value).toFixed(entry.value % 1 === 0 ? 0 : 1)}%`;
}

/** Skipped-reason wording for bulk preparation results. */
export const SKIP_REASON_COPY = Object.freeze({
  PRODUCT_NOT_FOUND: "Product not found",
  NOT_IN_SCOPE: "Not in licensed dossier scope",
  NO_VERIFIED_SOURCE: "No verified source to prepare from",
});
export function describeSkipReason(code) {
  return SKIP_REASON_COPY[code] || `Skipped (${humanizeCode(code)})`;
}
