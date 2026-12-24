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
  RECONCILE_PORTAL_OUTCOME: { label: "Reconcile the portal outcome", detail: "A portal save was ambiguous or conflicting. Check the portal read-only and reconcile before any retry.", tab: "readiness", needs: "edit" },
  ENTER_PRODUCT_INFORMATION: { label: "Enter product information", detail: "Fill in Product Details, Composition and the QC Register for this product.", tab: "details", needs: "edit" },
  PREPARE_SOURCE_DATA: { label: "Prepare the source data", detail: "Create the review rows for this product from its verified source.", tab: "overview", needs: "edit" },
  REGISTER_REQUIRED_DOCUMENT: { label: "Add the required document", detail: "Upload and register the missing approved copy or shelf-life support document.", tab: "documents", needs: "edit" },
  VERIFY_DOCUMENT_INTEGRITY: { label: "Check the document bytes", detail: "The shelf-life support document is registered. Run the byte check so the server can confirm it.", tab: "documents", needs: "edit" },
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
  SHELF_LIFE_SUPPORT_DOCUMENT_MISSING: ["Shelf-life support document missing", "Upload and register the shelf-life support document (Proprietary products)."],
  SHELF_LIFE_SUPPORT_DOCUMENT_INTEGRITY_FAILED: ["Support document failed its byte check", "The stored file does not match what was registered. Register a corrected file."],
  ATTACHMENT_INTEGRITY_UNVERIFIED: ["Document integrity not confirmed", "A document is inactive, mismatched, missing or changed. Open Documents and register a current file."],
  SHELF_LIFE_SUPPORT_DOCUMENT_BYTES_UNVERIFIED: ["Support document not byte-checked", "Run the byte check on the registered shelf-life support document."],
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
  QC_PORTAL_VERIFICATION_PENDING: "readiness", QC_PAYLOAD_CHANGED_AFTER_VERIFICATION: "qc", QC_AWAITING_REVIEW: "qc", QC_AWAITING_APPROVER: "qc",
  APPROVED_FORMULATION_MISSING: "composition", SOURCE_CHANGED_AFTER_PORTAL_VERIFICATION: "readiness", SOURCE_RESOLUTION_MISSING: "composition",
  APPROVED_PRODUCT_COPY_MISSING: "documents", ATTACHMENT_INTEGRITY_UNVERIFIED: "documents",
  ACTIONS_MISSING: "details", PHARMACOLOGICAL_ACTION_MISSING: "details", CONTROLLED_DECLARATION_UNVERIFIED: "details",
  DETAILS_REVIEW_INCOMPLETE: "details", CLASSIFICATION_REVIEW_INCOMPLETE: "details", DISEASES_CONDITIONS_MISSING: "details",
  DOSAGE_FORM_MISSING: "details", MEDICINE_CLASS_MISSING: "details", SUBTYPE_MISSING: "details",
  TERMINOLOGY_MAPPING_MISSING: "composition", TERMINOLOGY_MAPPING_CANDIDATE_ONLY: "composition",
  AMBIGUOUS_SAVE_UNRECONCILED: "readiness", DUPLICATE_PORTAL_ROW: "readiness", PORTAL_ROW_CONFLICT: "readiness", FINAL_SUBMIT_NOT_AUTHORIZED: "readiness",
  SAVE_UNAUTHORIZED: "readiness", SAVE_FOUND_UNAUTHORIZED: "readiness", ROW_MISMATCH: "readiness", DOCUMENT_MISMATCH: "readiness", ACTIVE_RUN: "readiness",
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

export const SUPPORT_DOCUMENT_COPY = Object.freeze({
  NOT_REQUIRED: { label: "Not required", tone: "neutral", help: "Classical products do not need a shelf-life support document." },
  MISSING: { label: "Missing", tone: "warning", help: "No current document is registered." },
  INACTIVE: { label: "Superseded", tone: "warning", help: "The registered document is no longer current." },
  REGISTERED_UNVERIFIED: { label: "Registered, bytes not checked", tone: "info", help: "The file is registered. Run the byte check; a registered file alone is not verified." },
  VERIFIED: { label: "Verified", tone: "success", help: "The server downloaded the stored file, matched size and digest and recorded the check." },
  BYTES_MISMATCH: { label: "Bytes do not match", tone: "danger", help: "The stored file does not match the registered digest. Register a corrected file." },
  OBJECT_MISSING: { label: "Stored file missing", tone: "danger", help: "The stored object no longer exists. Register the file again." },
  OBJECT_CHANGED: { label: "Stored file changed", tone: "danger", help: "The stored object was replaced after registration. Register the file again." },
  REGISTERED: { label: "Registered", tone: "info", help: "Registered with a stored digest. The server does not byte-check approved copies." },
  INTEGRITY_UNVERIFIED: { label: "Integrity not confirmed", tone: "warning", help: "The approved copy is present but not active or has no digest." },
});

export function describeDocumentState(code) {
  if (code == null) return { label: "Unavailable", tone: "neutral", help: "State could not be read.", known: false, code: null };
  const hit = SUPPORT_DOCUMENT_COPY[code];
  if (hit) return { ...hit, known: true, code };
  return { label: `Unknown (${humanizeCode(code)})`, tone: "neutral", help: "Not recognised by this version of the page. It is not counted as verified.", known: false, code };
}

/* ------------------------------------------------------------------------------------------------------------------ *
 * Supporting-document evidence. The single canonical source is the product readiness response:
 *   attachment_status.shelf_life_support_document  (the only state)  +  attachment_status.supporting_document_detail
 * (identity and provenance). This function checks that the two agree and describes what may be shown or done; it never
 * derives a readiness predicate, never reads storage, and never uses a remembered identity.
 * ------------------------------------------------------------------------------------------------------------------ */
export const SUPPORT_UNAVAILABLE_COPY = Object.freeze({
  SCOPE_UNCONFIRMED: { title: "Not yet confirmed in the licence scope", help: "The product is not confirmed as in scope of the licence dossier, so documents cannot be registered yet." },
  CLASSIFICATION_UNCONFIRMED: { title: "Classification not confirmed", help: "The licence records do not give this product one clear classification (Classical or Proprietary), so it is not known whether a shelf-life support document is required. Correct the licensed product record." },
  CURRENT_MAPPING_CONFLICT: { title: "More than one current document", help: "The server found conflicting current documents for this product. Nothing can be changed from this page. Ask support to resolve it." },
  ASSET_UNAVAILABLE: { title: "The current document record is unavailable", help: "The server cannot report the current document record. Refresh; if it persists, ask support." },
  INTEGRITY_UNAVAILABLE: { title: "Document integrity could not be read", help: "The server cannot read the stored document identity. Refresh; if it persists, ask support." },
  UNRECOGNISED: { title: "Document details could not be understood", help: "The server returned a reason this page does not recognise, so it is treated as unavailable. Refresh; if it persists, ask support." },
  DETAIL_CONTRADICTION: { title: "Document details do not agree with the status", help: "The document details and the document status disagree, so nothing is shown as current and nothing can be changed. Refresh; if it persists, ask support." },
});
const SUPPORT_CURRENT_STATES = ["REGISTERED_UNVERIFIED", "VERIFIED", "BYTES_MISMATCH", "OBJECT_MISSING", "OBJECT_CHANGED"];
const SUPPORT_VERIFIABLE_STATES = ["REGISTERED_UNVERIFIED", "OBJECT_CHANGED"];
const HISTORY_STATE_COPY = Object.freeze({
  VERIFIED: "Was verified",
  BYTES_MISMATCH: "Bytes did not match",
  REGISTERED_UNVERIFIED: "Registered, never verified",
});
export function describeHistoryState(code) {
  if (code == null) return "No outcome recorded";
  return HISTORY_STATE_COPY[code] || `Outcome: ${humanizeCode(code)}`;
}

export function supportDocumentView(item) {
  const a = item?.attachment_status || {};
  const stateCode = a.shelf_life_support_document ?? null;
  const state = describeDocumentState(stateCode);
  const d = a.supporting_document_detail;
  const identityConflict = item?.overall_status === "IDENTITY_CONFLICT" || (item?.blockers || []).some((b) => b?.category === "IDENTITY");
  const base = { stateCode, state, identityConflict, current: null, history: [], applies: null, reason: null, copy: null, canRegister: false, canVerify: false, expectedAssetId: null, firstRegistration: false, provenance: "none", verified: null };
  const unavailable = (reason) => ({ ...base, mode: "unavailable", reason, copy: SUPPORT_UNAVAILABLE_COPY[reason] || SUPPORT_UNAVAILABLE_COPY.UNRECOGNISED });
  if (!d || typeof d !== "object") return unavailable("DETAIL_CONTRADICTION");
  if (d.available !== true) {
    const r = d.unavailable_reason;
    const known = typeof r === "string" && r !== "UNRECOGNISED" && r !== "DETAIL_CONTRADICTION" && Object.prototype.hasOwnProperty.call(SUPPORT_UNAVAILABLE_COPY, r);
    if (d.current != null || (Array.isArray(d.history) && d.history.length)) return unavailable("DETAIL_CONTRADICTION");
    return { ...unavailable(known ? r : "UNRECOGNISED"), applies: d.applies ?? null };
  }
  if (d.unavailable_reason != null || d.applies == null || !Array.isArray(d.history)) return unavailable("DETAIL_CONTRADICTION");
  const history = d.history;
  // Earlier versions are distinct documents: a repeated id, or the current document listed as its own history, is a contradiction.
  const historyIds = history.map((h) => h?.asset_id);
  if (new Set(historyIds).size !== historyIds.length) return unavailable("DETAIL_CONTRADICTION");
  if (d.current != null && historyIds.includes(d.current.asset_id)) return unavailable("DETAIL_CONTRADICTION");
  if (d.applies === false) {
    if (stateCode !== "NOT_REQUIRED" || d.current != null || history.length > 0) return unavailable("DETAIL_CONTRADICTION");
    return { ...base, mode: "not-required", applies: false, history };
  }
  // applies === true: a Proprietary product, so a shelf-life support document is required.
  if (stateCode === "NOT_REQUIRED") return unavailable("DETAIL_CONTRADICTION");
  const cur = d.current ?? null;
  if (cur == null) {
    if (stateCode !== "MISSING") return unavailable("DETAIL_CONTRADICTION");
    return { ...base, mode: "missing", applies: true, history, canRegister: !identityConflict, firstRegistration: true, expectedAssetId: null };
  }
  if (!SUPPORT_CURRENT_STATES.includes(stateCode)) return unavailable("DETAIL_CONTRADICTION");
  // Trusted verification evidence is shown only when the canonical state is VERIFIED and all four fields are present.
  let provenance = "none";
  let verified = null;
  if (stateCode === "VERIFIED") {
    const supplied = [cur.verified_at, cur.verified_by_user_id, cur.verified_sha256, cur.verified_size_bytes].filter((x) => x != null).length;
    // Evidence is all or nothing. A part of it is a contradiction, and so is a check that does not match what was registered:
    // neither may produce evidence or any action, but the authoritative status and counts of the product are left as the server gave them.
    if (supplied !== 0 && supplied !== 4) return unavailable("DETAIL_CONTRADICTION");
    const complete = supplied === 4;
    if (complete && (cur.verified_sha256 !== cur.claimed_sha256 || cur.verified_size_bytes !== cur.file_size_bytes)) return unavailable("DETAIL_CONTRADICTION");
    provenance = complete ? "trusted" : "unavailable";
    verified = complete ? { at: cur.verified_at, byUserId: cur.verified_by_user_id, sha256: cur.verified_sha256, sizeBytes: cur.verified_size_bytes } : null;
  }
  return {
    ...base,
    mode: "current",
    applies: true,
    current: cur,
    history,
    provenance,
    verified,
    canRegister: !identityConflict,
    expectedAssetId: cur.asset_id,
    canVerify: SUPPORT_VERIFIABLE_STATES.includes(stateCode),
  };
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
 * explicitly NOT permission to execute (execution_authorized is the gate row, and trusted preflight still applies).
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
        ? "Data is ready and entry is authorised. A trusted preflight in the desktop app is still required."
        : "Data is ready. Portal entry is not authorised for this product, so it cannot run."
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
  return [item.product_details, item.composition, item.qc_register].map(describeStage).filter(Boolean);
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
  if (f.readiness) chips.push({ key: "readiness", label: f.readiness === "PORTAL_READY" ? "Ready for portal entry (all steps)" : `Status: ${describeOverallStatus(f.readiness).label}` });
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

export const VERIFY_OUTCOME_COPY = Object.freeze({
  VERIFIED_BYTES: { title: "Document verified", message: "The server downloaded the stored file and confirmed its size and digest.", tone: "success" },
  ALREADY_CHECKED: { title: "Already checked", message: "A byte check was already recorded for this document. No new check was made.", tone: "info" },
  BYTES_MISMATCH: { title: "Bytes do not match", message: "The check was recorded as a mismatch. Register a corrected file.", tone: "danger" },
  SIGN_IN_REQUIRED: { title: "Please sign in again", message: "Your session has ended. Sign in and try again.", tone: "warning" },
  SESSION_CHANGED: { title: "The check was not sent", message: "The signed-in user, the product or the current document changed before the check was sent, so nothing was sent. Review the status and start it again if it is still needed.", tone: "warning" },
  FORBIDDEN: { title: "You cannot run this check", message: "Only users with edit access can run the byte check.", tone: "warning" },
  NOT_CURRENT: { title: "Not the current document", message: "This is no longer the current support document. The page was refreshed.", tone: "warning" },
  OBJECT_MISSING: { title: "Stored file is missing", message: "The file is no longer in storage. Register it again.", tone: "danger" },
  OBJECT_CHANGED: { title: "Stored file changed", message: "The stored file was replaced after registration. Register it again.", tone: "danger" },
  SUPPORT_DOCUMENT_INACTIVE: { title: "Document was superseded", message: "A newer document replaced this one. The page was refreshed.", tone: "warning" },
  ASSET_NOT_VERIFIABLE: { title: "Cannot be verified", message: "This registration cannot be byte-checked (invalid object details or over 20 MiB).", tone: "danger" },
  INVALID_TRANSITION: { title: "Not allowed right now", message: "The document is in a state that cannot be checked. The page was refreshed.", tone: "warning" },
  RECORD_FAILED: { title: "The result could not be recorded", message: "Nothing was recorded. Refresh and try once more.", tone: "danger" },
  NOT_A_PDF: { title: "Not a PDF", message: "The stored file is not a PDF, so nothing was recorded as verified.", tone: "danger" },
  UNKNOWN_OUTCOME: { title: "The result is unknown", message: "The connection failed before a result arrived. The page was refreshed. Check the document status before trying again.", tone: "warning" },
  BAD_REQUEST: { title: "The request was rejected", message: "The request was not accepted. Refresh and try again.", tone: "warning" },
  CONFLICT: { title: "Conflict", message: "The document changed. The page was refreshed.", tone: "warning" },
  NOT_FOUND: { title: "Not found", message: "The document was not found. The page was refreshed.", tone: "warning" },
  UNPROCESSABLE: { title: "Could not be processed", message: "The file could not be processed.", tone: "danger" },
  UNKNOWN_RESULT: { title: "Unrecognised result", message: "The server answered in a way this page does not recognise. Refresh and check the document status.", tone: "warning" },
});

export function describeVerifyOutcome(outcome) {
  // "Already checked" is a fact about WHEN, not about the result: a recorded mismatch must never read as a pass.
  if (outcome?.kind === "ALREADY_CHECKED" && outcome.integrityStatus === "BYTES_MISMATCH") {
    return { title: "Already checked: bytes do not match", message: "A byte check was already recorded and it found a mismatch. Register a corrected file.", tone: "danger", kind: "ALREADY_CHECKED" };
  }
  if (outcome?.kind === "ALREADY_CHECKED" && outcome.integrityStatus !== "VERIFIED_BYTES") {
    return { title: "Already checked, result not confirmed", message: "A check was recorded earlier, but this page cannot confirm that it passed. Refresh and read the document status.", tone: "warning", kind: "ALREADY_CHECKED" };
  }
  const hit = VERIFY_OUTCOME_COPY[outcome?.kind] || VERIFY_OUTCOME_COPY.UNKNOWN_RESULT;
  return { ...hit, kind: outcome?.kind ?? "UNKNOWN_RESULT" };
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
