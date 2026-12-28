/**
 * e-Aushadhi canonical document lifecycle (client side of EA-CANON Stage 2).
 *
 * ONE lifecycle for every governed document (approved product copy, stability report). This module is the only place a document is collected;
 * the QC Register only displays the report state it is given:
 *   state -> reserve -> upload to the reserved path -> register -> byte check by the one server verifier.
 * The client never computes a file name, storage path, version or limit: it uses what the server returns. No Supabase import here:
 * the caller injects the transport, so the whole lifecycle is testable offline (scripts/eaushadhi-client-documents.test.mjs).
 *
 * TEMPORARY (removal condition: the Stage 1 migration is applied everywhere and the post-cutover cleanup commit lands):
 * probeDocumentMode() lets one deployed web client run before and after the server migration. It only selects which screen to draw.
 * It is NOT a safety mechanism: the server refuses outdated or unsafe requests by itself (database freeze, frozen legacy RPCs,
 * path-locked storage), and a wrong guess here fails closed.
 */

export const DOCUMENT_KIND = Object.freeze({
  APPROVED_PRODUCT_COPY: "APPROVED_PRODUCT_COPY",
  STABILITY_REPORT: "STABILITY_REPORT",
});

/** The established SASV chip colours (sasv-primitives.css). */
export const TONE_CLASS = Object.freeze({ success: "green", warning: "amber", danger: "red", neutral: "gray" });

export const DOCUMENT_STATE_RPC = "rpc_eaushadhi_document_state_v1";
export const APPROVED_COPY_RESERVE_RPC = "rpc_eaushadhi_approved_copy_reserve_v1";
export const APPROVED_COPY_REGISTER_RPC = "rpc_eaushadhi_approved_copy_register_v1";
export const REPORT_RESERVE_RPC = "rpc_eaushadhi_qc_report_reserve_v1";
export const REPORT_REGISTER_RPC = "rpc_eaushadhi_qc_report_register_v1";
export const DESIGNATE_RPC = "rpc_eaushadhi_qc_designate_entry_preparation_v1";
export const VERIFY_FUNCTION = "eaushadhi-qc-report-verify";

/** Used only before the server has been asked. The server's value (state.limits) always wins. Pinned by a test to the server constant (2 MiB, PDF). */
export const FALLBACK_LIMITS = Object.freeze({ max_bytes: 2 * 1024 * 1024, mime_type: "application/pdf" });

const MISSING_FUNCTION = /PGRST202|42883|could not find the function|does not exist/i;

function codeOf(error) {
  return String(error?.code || error?.errcode || error?.original?.code || "");
}
function messageOf(error) {
  return String(error?.message || error?.original?.message || error?.error_description || error || "");
}

/** Plain-language messages for every refusal the document lifecycle can meet. Technical details never reach the screen. */
const MESSAGES = Object.freeze({
  CANONICAL_FREEZE_ACTIVE: "Document actions are paused for a few minutes while the document system is being switched over. Please try again shortly.",
  STALE_APPROVED_COPY_VERSION: "Someone else has just changed this document. Reload the page and try again.",
  SAME_FILE_ALREADY_STORED: "This exact file is already stored. Choose a different file.",
  APPROVED_FILE_LOCKED: "This file is approved. Reopen the product before replacing it.",
  APPROVED_COPY_CONTRACT_FROZEN: "This page is out of date. Reload the page to continue.",
  APPROVED_COPY_REGISTRATION_FROZEN: "This page is out of date. Reload the page to continue.",
  DOCUMENT_KIND_UNSUPPORTED: "This document could not be checked. Please tell support.",
  RESERVATION_NOT_FOUND: "This upload could not be found. Reload the page and try again.",
  RESERVATION_NOT_REGISTERED: "This upload is not finished yet. Upload the file again.",
  OBJECT_CHANGED: "The uploaded file changed after it was received. Upload it again.",
  FORBIDDEN: "You do not have permission to check or upload this document.",
  TARGET_LOOKUP_FAILED: "The file check is temporarily unavailable. Try again shortly.",
  RECORD_FAILED: "The file check could not be saved. Try again shortly.",
  NETWORK: "Network error. Check the connection and try again.",
  VERIFY_FAILED: "The file check could not be completed. Try again shortly.",
  DESIGNATION_SEQ_CONFLICT: "The portal-entry study was changed by someone else. Reload the page and try again.",
  ALREADY_DESIGNATED: "This study is already the one used for portal entry.",
  DESIGNATION_LOCKED_BY_PORTAL_ENTRY: "Portal entry has already started for the current study, so it can no longer be changed.",
  QC_REPORT_NOT_APPLICABLE: "This product does not need a stability report.",
  QC_PROTOCOL_NA_NOT_ALLOWED_FOR_PROPRIETARY: "'Not applicable' can only be chosen for Classical products. Proprietary products need a stability study and its report.",
  QC_PROTOCOL_CLASS_INVALID: "The product type must be confirmed before 'Not applicable' can be used.",
  PREPARATION_NOT_DESIGNATED: "Only the study chosen for portal entry can be used here.",
  NA_PORTAL_RUN_NOT_SUPPORTED_V1: "Automatic portal entry is not available for 'Not applicable' studies.",
});

const BYTE_REASONS = Object.freeze({
  SHA256_MISMATCH: "the stored file is not the file you picked",
  SIZE_MISMATCH_STORAGE_METADATA: "the stored size does not match",
  SIZE_OUT_OF_RANGE_2MB: "the file is larger than 2 MB",
  NOT_PDF_HEADER: "the file is not a PDF",
});

export function documentMessage(error, fallback = "The action could not be completed. Reload the page and try again.") {
  const raw = messageOf(error);
  const prefix = raw.match(/^([A-Z][A-Z0-9_]{3,}):/)?.[1] || raw.match(/\b(SAME_FILE_ALREADY_STORED|APPROVED_FILE_LOCKED|CANONICAL_FREEZE_ACTIVE|STALE_APPROVED_COPY_VERSION|APPROVED_COPY_(?:CONTRACT|REGISTRATION)_FROZEN)\b/)?.[1];
  if (prefix && MESSAGES[prefix]) return MESSAGES[prefix];
  const verifier = String(error?.verifierCode || "");
  if (verifier && MESSAGES[verifier]) return MESSAGES[verifier];
  if (/failed to fetch|network|timeout|cors/i.test(raw)) return MESSAGES.NETWORK;
  if (codeOf(error) === "42501" || /not authenticated|permission/i.test(raw)) return MESSAGES.FORBIDDEN;
  if (codeOf(error) === "40001") return MESSAGES.STALE_APPROVED_COPY_VERSION;
  return fallback;
}

export function byteCheckReasonText(codes) {
  const list = (Array.isArray(codes) ? codes : []).map((c) => BYTE_REASONS[c] || "").filter(Boolean);
  return list.length ? list.join("; ") : "";
}

/** The file the operator picked: PDF only and within the server's limit. Returns "" when acceptable. */
export function validateDocumentFile(file, limits = FALLBACK_LIMITS) {
  if (!file) return "Choose a PDF file first.";
  const max = Number(limits?.max_bytes) > 0 ? Number(limits.max_bytes) : FALLBACK_LIMITS.max_bytes;
  const name = String(file.name || "");
  const isPdf = String(file.type || "").toLowerCase() === "application/pdf" && /\.pdf$/i.test(name);
  if (!isPdf) return "Only PDF files can be uploaded here.";
  if (!Number.isFinite(file.size) || file.size <= 0) return "The PDF is empty.";
  if (file.size > max) return `The PDF is larger than ${Math.floor(max / 1048576)} MB, which the portal refuses. Scan it in grey at 150 dpi and choose the smaller file.`;
  return "";
}

/**
 * What to draw for the approved product copy, from the server's document state alone.
 * Returns { code, label, tone, detail, canUpload, canVerify, frozen }.
 */
export function describeApprovedCopy(documentState) {
  const frozen = documentState?.canonical_freeze?.frozen === true;
  const copy = documentState?.approved_copy || {};
  // Whether the file check is offered comes from the server alone (copy.latest.can_check): while the switch-over is in progress the server allows it
  // only for the one carried-over copy and only for an approver. The screen does not work that out itself.
  const checkAllowed = copy.latest?.can_check === true;
  const base = { frozen, canUpload: !frozen, canVerify: false, checkAllowed };
  switch (copy.state) {
    case "VERIFIED_BYTES":
      return { ...base, code: "VERIFIED", label: "Uploaded and checked", tone: "success", detail: "The file has been checked and matches what was uploaded." };
    case "REGISTERED_UNVERIFIED":
      return { ...base, code: "UNCHECKED", label: "Uploaded, not yet checked", tone: "warning", detail: checkAllowed ? "The file is stored. Run the file check to finish." : frozen ? "The file is stored. It will be checked once the switch-over is finished." : "The file is stored. It still needs its file check.", canVerify: checkAllowed };
    case "BYTES_MISMATCH":
      return { ...base, code: "FAILED", label: "File check failed", tone: "danger", detail: "The stored file could not be confirmed. Upload the file again." };
    case "RESERVED":
      return { ...base, code: "STARTED", label: "Upload not finished", tone: "warning", detail: "An earlier upload was started but not completed. Choose the file again to finish." };
    default:
      return { ...base, code: "MISSING", label: "Not uploaded", tone: "neutral", detail: "Upload the approved product copy as a PDF.", canVerify: false };
  }
}

/** The study that is used for portal entry, and how to describe each study to the operator. */
export function describeStudies(documentState) {
  const studies = Array.isArray(documentState?.studies) ? documentState.studies : [];
  return studies.map((s) => ({
    preparationId: s.preparation_id,
    studyNo: s.study_no,
    designated: s.designated === true,
    notApplicable: s.protocol === "NOT_APPLICABLE",
    reportRequired: s.requirements?.report_required === true,
    reportState: s.report_state || "MISSING",
    status: s.preparation_status,
  }));
}

/**
 * The stability report for the product, from the server's document state alone. ONE report requirement: the portal's QC Test Report is the stability report.
 * Which study the report belongs to: the portal-entry study (or the only study). A selector is offered only when there is more than one study.
 * Returns { applies, studies, target, needsSelector, code, label, tone, detail, canUpload, canVerify, reservationId }.
 */
/** Where a study's registered report is stored: the first Karpooradi report, then versioned names, then names with the version as a folder. */
export function reportStoragePath(productId, preparationId, report) {
  const name = String(report?.expected_file_name || "");
  if (!name) return "";
  if (report.expected_storage_path) return report.expected_storage_path;
  if (name.includes("_QC_TEST_REPORT_")) return `qc-test-report/${productId}/${preparationId}/${name}`;
  return `stability-report/${productId}/${preparationId}/${/_V\d+\.pdf$/.test(name) ? "" : `v${report.version_no}/`}${name}`;
}

export function describeStabilityReport(documentState, selectedPreparationId = null) {
  const frozen = documentState?.canonical_freeze?.frozen === true;
  const cls = String(documentState?.product_class || "").toUpperCase();
  const studies = describeStudies(documentState);
  const rows = Array.isArray(documentState?.studies) ? documentState.studies : [];
  const needsSelector = studies.length > 1;
  const chosen = studies.find((s) => s.preparationId === selectedPreparationId) || studies.find((s) => s.designated) || studies[0] || null;
  const row = chosen ? rows.find((r) => r.preparation_id === chosen.preparationId) : null;
  const base = { studies, target: chosen, needsSelector, frozen, applies: null, canUpload: false, canVerify: false, reservationId: null };
  if (!chosen) {
    if (cls === "CLASSICAL") return { ...base, applies: false, code: "NOT_REQUIRED", label: "Not required", tone: "neutral", detail: "A Classical product needs no stability report when the portal's QC Register is marked 'Not applicable'. If you enter a study with a protocol, its report is added here." };
    return { ...base, applies: cls === "PROPRIETARY" ? true : null, code: "NO_STUDY", label: cls === "PROPRIETARY" ? "Not uploaded" : "Enter the study first", tone: "neutral", detail: cls === "PROPRIETARY" ? "Upload the report here. This starts the study; complete its details in the QC Register." : "The product type must be confirmed before the report requirement is known." };
  }
  if (chosen.notApplicable) return { ...base, applies: false, code: "NOT_REQUIRED", label: "Not required", tone: "neutral", detail: "This study is 'Not applicable', so the portal needs no stability report." };
  const latest = row?.latest_report || null;
  const locked = chosen.status === "VERIFIED";
  const canUpload = !frozen && !locked;
  const common = { ...base, applies: true, canUpload, reservationId: latest?.reservation_id || null };
  switch (chosen.reportState) {
    case "VERIFIED_BYTES": return { ...common, code: "VERIFIED", label: "Uploaded and checked", tone: "success", detail: "The report has been checked and matches what was uploaded." };
    case "REGISTERED_UNVERIFIED": {
      const canVerify = latest?.can_check === true;
      return { ...common, canVerify, code: "UNCHECKED", label: "Uploaded, not yet checked", tone: "warning", detail: canVerify ? "The report is stored. Run the file check to finish." : frozen ? "The report is stored. It can be checked after the document switch-over." : "The report is stored and waiting for its file check." };
    }
    case "BYTES_MISMATCH": return { ...common, code: "FAILED", label: "File check failed", tone: "danger", detail: "The stored report could not be confirmed. Upload it again." };
    case "RESERVED": return { ...common, code: "STARTED", label: "Upload not finished", tone: "warning", detail: "An earlier upload was started but not completed. Choose the file again to finish." };
    default: return { ...common, code: "MISSING", label: "Not uploaded", tone: "neutral", detail: "Upload the stability report as a PDF." };
  }
}

export function createDocumentApi({ rpc, invokeFunction, storage, sha256 } = {}) {
  if (typeof rpc !== "function" || typeof invokeFunction !== "function") throw new Error("createDocumentApi needs rpc and invokeFunction");

  async function readState(productId) {
    const id = Number(productId);
    if (!Number.isInteger(id) || id <= 0) throw new Error("A product is required.");
    const { data, error } = await rpc(DOCUMENT_STATE_RPC, { p_product_id: id });
    if (error) throw Object.assign(new Error(messageOf(error)), { original: error, code: codeOf(error) });
    return data;
  }

  /** @returns {{mode:'canonical', state:object} | {mode:'legacy'} | {mode:'unavailable', error:Error}} */
  async function probeDocumentMode(productId) {
    try {
      return { mode: "canonical", state: await readState(productId) };
    } catch (error) {
      if (MISSING_FUNCTION.test(messageOf(error)) || /PGRST202|42883/.test(codeOf(error))) return { mode: "legacy" };
      return { mode: "unavailable", error };
    }
  }

  async function verifyDocument({ productId, reservationId }) {
    let invoked;
    try {
      invoked = await invokeFunction(VERIFY_FUNCTION, { product_id: Number(productId), reservation_id: reservationId });
    } catch (error) {
      return { ok: false, code: "NETWORK", message: MESSAGES.NETWORK };
    }
    let body = invoked?.data ?? invoked?.body ?? null;
    // a non-2xx answer arrives as an error whose context is the HTTP response; the verifier's refusal code is in its body
    if (!body && typeof invoked?.error?.context?.json === "function") {
      try { body = await invoked.error.context.json(); } catch { body = null; }
    }
    if (!body || body.ok !== true) {
      const code = String(body?.code || (invoked?.error && !invoked.error.context ? "NETWORK" : "VERIFY_FAILED"));
      return { ok: false, code, message: MESSAGES[code] || MESSAGES.VERIFY_FAILED };
    }
    const verified = body.integrity_status === "VERIFIED_BYTES";
    return {
      ok: true,
      verified,
      integrityStatus: body.integrity_status,
      reasons: body.reasons || [],
      message: verified ? "The file was checked and is correct." : `The file check failed: ${byteCheckReasonText(body.reasons) || "the stored file could not be confirmed"}. Upload the file again.`,
      raw: body,
    };
  }

  /**
   * The one collection lifecycle: reserve -> upload to the reserved path -> register -> byte check. The two kinds differ only in the reserve and register calls
   * (and the name shown to the operator). Never throws for expected refusals.
   */
  async function collect({ noun, productId, file, documentState, isCurrent, reserve, register, stale: staleCode }) {
    const steps = [];
    const limits = documentState?.limits || FALLBACK_LIMITS;
    const invalid = validateDocumentFile(file, limits);
    if (invalid) return { ok: false, message: invalid, steps };
    if (documentState?.canonical_freeze?.frozen === true) return { ok: false, message: MESSAGES.CANONICAL_FREEZE_ACTIVE, steps };
    let reservation;
    try {
      const { data, error } = await rpc(reserve.name, reserve.args);
      if (error) throw Object.assign(new Error(messageOf(error)), { original: error, code: codeOf(error) });
      reservation = Array.isArray(data) ? data[0] : data;
    } catch (error) {
      return { ok: false, message: documentMessage(error), steps, stale: codeOf(error) === "40001" || staleCode?.test(messageOf(error)) === true };
    }
    steps.push("reserve");
    if (!reservation?.reservation_id || !reservation?.expected_storage_path) return { ok: false, message: "The upload could not be prepared. Reload the page and try again.", steps };
    if (!isCurrent()) return { ok: false, abandoned: true, steps };
    const path = reservation.expected_storage_path;
    let uploaded;
    try {
      uploaded = await storage.upload(path, file, { upsert: false, contentType: "application/pdf" });
    } catch (error) {
      const exists = Number(error?.status || error?.statusCode || 0) === 409 || /exists/i.test(messageOf(error));
      return { ok: false, steps, message: exists ? "A file is already waiting for this upload. Reload the page and try again." : "The file could not be uploaded. Try again." };
    }
    steps.push("upload");
    const objectId = uploaded?.id;
    const cleanup = async () => { try { await storage.remove(path); } catch { /* best effort: the server path lock keeps the object unusable */ } };
    if (!objectId) { await cleanup(); return { ok: false, steps, message: "The upload could not be completed. Nothing was saved." }; }
    const claimed = typeof sha256 === "function" ? await sha256(file) : "";
    try {
      const { error } = await rpc(register.name, register.args(reservation.reservation_id, objectId, file.name, claimed));
      if (error) throw Object.assign(new Error(messageOf(error)), { original: error, code: codeOf(error) });
    } catch (error) {
      await cleanup();
      return { ok: false, steps, message: documentMessage(error), stale: codeOf(error) === "40001" || staleCode?.test(messageOf(error)) === true };
    }
    steps.push("register");
    if (!isCurrent()) return { ok: false, abandoned: true, steps, reservationId: reservation.reservation_id };
    const verification = await verifyDocument({ productId, reservationId: reservation.reservation_id });
    steps.push("verify");
    return {
      ok: true,
      steps,
      reservationId: reservation.reservation_id,
      verification,
      message: verification.ok && verification.verified
        ? `${noun} uploaded and checked.`
        : verification.ok
          ? verification.message
          : `${noun} uploaded. The file check did not finish; use "Check file" to complete it.`,
    };
  }

  /** The approved product copy. */
  function uploadApprovedCopy({ productId, file, documentState, isCurrent = () => true }) {
    return collect({
      noun: "Approved product copy", productId, file, documentState, isCurrent,
      reserve: { name: APPROVED_COPY_RESERVE_RPC, args: { p_product_id: Number(productId), p_expected_latest_version: Number(documentState?.approved_copy?.latest_registered_version ?? 0) } },
      register: { name: APPROVED_COPY_REGISTER_RPC, args: (rid, oid, fname, sha) => ({ p_reservation_id: rid, p_object_id: oid, p_original_upload_file_name: fname, p_claimed_sha256: sha }) },
    });
  }

  /** The stability report, bound to one study. The study's row version comes from the server's document state (stale clients are refused by the server). */
  function uploadStabilityReport({ productId, preparationId, file, documentState, isCurrent = () => true }) {
    const row = (documentState?.studies || []).find((s) => s.preparation_id === preparationId);
    if (!row) return Promise.resolve({ ok: false, message: "Choose the study this report belongs to.", steps: [] });
    const rowVersion = Number(row.row_version);
    return collect({
      noun: "Stability report", productId, file, documentState, isCurrent, stale: /Stale QC|STALE|row version/i,
      reserve: { name: REPORT_RESERVE_RPC, args: { p_product_id: Number(productId), p_preparation_id: preparationId, p_expected_row_version: rowVersion } },
      register: { name: REPORT_REGISTER_RPC, args: (rid, oid, fname, sha) => ({ p_reservation_id: rid, p_expected_row_version: rowVersion, p_object_id: oid, p_original_upload_file_name: fname, p_claimed_sha256: sha }) },
    });
  }

  async function designateEntryStudy({ productId, preparationId, expectedDesignationSeq, reason }) {
    try {
      const { error } = await rpc(DESIGNATE_RPC, {
        p_product_id: Number(productId), p_preparation_id: preparationId,
        p_expected_designation_seq: Number(expectedDesignationSeq), p_reason: String(reason || "").trim(),
      });
      if (error) throw Object.assign(new Error(messageOf(error)), { original: error, code: codeOf(error) });
      return { ok: true };
    } catch (error) {
      return { ok: false, message: documentMessage(error) };
    }
  }

  return { readState, probeDocumentMode, verifyDocument, uploadApprovedCopy, uploadStabilityReport, designateEntryStudy };
}
