/**
 * e-Aushadhi QC Register (EA-CANON Stage 2): studies, the Classical "not applicable" path, designation, verification.
 * Pure logic plus a thin API over injected transport (no Supabase import), so every rule is testable offline.
 * The server is the only authority: this module never decides readiness, never decides who may do what, and never builds a
 * file name or path. It only (a) shapes what the operator typed into the payload the server expects and (b) explains
 * the server's answers in plain words.
 */
import { createDocumentApi, documentMessage, validateDocumentFile, FALLBACK_LIMITS } from "./eaushadhi-documents.js";

export const NA_CODE = "NOT_APPLICABLE";
export const DATE_BASIS = "OPERATOR_REVIEWED_CROSS_SECTIONAL_MANUFACTURING_SPAN";
export const FACT_KEYS = Object.freeze(["study_start_date", "study_end_date", "report_date", "testing_protocol", "batches", "shelf_life_months"]);
export const FACT_LABELS = Object.freeze({
  study_start_date: "Study start date", study_end_date: "Study end date", report_date: "Report date",
  testing_protocol: "Testing protocol", batches: "Batch numbers", shelf_life_months: "Shelf life",
});
const STUDY_FIELDS = Object.freeze(["other_testing_protocol_text", "study_start_date", "study_end_date", "date_basis", "date_evidence_note", "shelf_life_months", "batches",
  "report_date", "report_date_evidence_note", "quality_control_mode", "source_report_issuer", "source_report_approval_no", "report_evidence_note",
  "portal_laboratory_candidate", "report_filename", "report_sha256"]);

export const RPC = Object.freeze({
  options: "rpc_eaushadhi_qc_protocol_options_v1",
  labs: "rpc_eaushadhi_qc_portal_laboratory_options_v1",
  read: "rpc_eaushadhi_qc_preparation_read_v1",
  review: "rpc_eaushadhi_qc_preparation_review_v1",
  save: "rpc_eaushadhi_qc_preparation_save_v1",
  verify: "rpc_eaushadhi_qc_preparation_verify_v2",
  reopen: "rpc_eaushadhi_qc_preparation_reopen_v1",
  reportReserve: "rpc_eaushadhi_qc_report_reserve_v1",
  reportRegister: "rpc_eaushadhi_qc_report_register_v1",
  designate: "rpc_eaushadhi_qc_designate_entry_preparation_v1",
});

const MESSAGES = Object.freeze({
  QC_PROTOCOL_NA_NOT_ALLOWED_FOR_PROPRIETARY: "'Not applicable' can only be chosen for Classical products. Proprietary products need a stability study and its report.",
  QC_PROTOCOL_CLASS_INVALID: "The product type must be confirmed before 'Not applicable' can be used.",
  PREPARATION_LOCKED_BY_PORTAL_ENTRY: "Portal entry has already started for this study, so it can no longer be changed.",
  DESIGNATION_LOCKED_BY_PORTAL_ENTRY: "Portal entry has already started for the current study, so the study used for portal entry can no longer be changed.",
  DESIGNATION_SEQ_CONFLICT: "Someone else changed the portal-entry study. The latest information is shown.",
  ALREADY_DESIGNATED: "This study is already the one used for portal entry.",
  REPORT_NOT_REGISTERED: "Upload the stability report and check it before verifying this study.",
  REPORT_BYTES_NOT_VERIFIED: "The stability report has been uploaded but not checked yet. Check the file first.",
  PAYLOAD_SHA_NOT_VERIFIED_BYTES: "The saved study does not match the checked report. Save the study again, then verify.",
  PAYLOAD_FILENAME_MISMATCH: "The saved study does not match the checked report. Save the study again, then verify.",
  OBJECT_CHANGED_OR_MISSING: "The stored report changed after it was checked. Upload it again.",
  ATTESTATION_REQUIRED: "Tick the confirmation first.",
  FACT_EVIDENCE_INCOMPLETE: "Every fact needs a page reference (if the report supports it) or a note (if it does not).",
  NOT_SOURCE_VERIFIED: "This study has not been verified yet.",
  PAYLOAD_DRIFT_SINCE_VERIFY: "This study was changed after it was verified. Verify it again.",
});

export function qcMessage(error, fallback) {
  if (error?.notYet) return NOT_YET_MESSAGE;
  const raw = String(error?.message || error?.original?.message || error || "");
  const key = raw.match(/^([A-Z][A-Z0-9_]{3,}):?/)?.[1];
  if (key && MESSAGES[key]) return MESSAGES[key];
  const known = Object.keys(MESSAGES).find((k) => raw.includes(k));
  if (known) return MESSAGES[known];
  if (/Stale QC draft version|40001/.test(raw) || String(error?.code) === "40001") return "Someone else changed this study. The latest information is shown; nothing was overwritten.";
  if (/source verification requires complete/i.test(raw)) return "Some required fields are still empty or invalid. Fix the highlighted items, save and try again.";
  return documentMessage(error, fallback || "The action could not be completed. Reload the page and try again.");
}

export const NOT_YET_MESSAGE = "The QC Register for every product becomes available after the document system switch-over.";

export function isStale(error) {
  return String(error?.code || error?.original?.code) === "40001" || /Stale QC|STALE|DESIGNATION_SEQ_CONFLICT/.test(String(error?.message || ""));
}

export function protocolCode(options, termId) {
  return (options || []).find((o) => String(o.term_id) === String(termId))?.code || "";
}

/** N/A is offered only for Classical products. The server refuses it elsewhere; this only avoids offering a doomed choice. */
export function protocolChoices(options, productClass) {
  return (options || []).filter((o) => o.code !== NA_CODE || productClass === "CLASSICAL");
}

export function draftFromPayload(payload) {
  const src = payload && typeof payload === "object" ? payload : {};
  const d = { testing_protocol_term_id: src.testing_protocol_term_id != null ? String(src.testing_protocol_term_id) : "" };
  for (const k of STUDY_FIELDS) if (src[k] != null && String(src[k]).trim() !== "") d[k] = String(src[k]);
  if (Array.isArray(src.batches)) d.batches = src.batches.map((b) => String(b?.batch_no ?? "")).join(",");
  return d;
}

/** The payload the server expects. N/A carries the protocol selection only; nothing else is ever sent for it. */
export function payloadFromDraft(draft, options) {
  const out = {};
  const term = String(draft?.testing_protocol_term_id || "").trim();
  if (term) out.testing_protocol_term_id = term;
  if (protocolCode(options, term) === NA_CODE) return out;
  const code = protocolCode(options, term);
  for (const k of STUDY_FIELDS) {
    if (k === "batches" || k === "report_filename" && !draft[k]) continue;
    if (k === "other_testing_protocol_text" && code !== "OTHER") continue;
    const v = String(draft?.[k] ?? "").trim();
    if (v) out[k] = v;
  }
  if (draft?.date_basis === DATE_BASIS) out.date_basis = DATE_BASIS; else delete out.date_basis;
  const batches = String(draft?.batches ?? "").trim();
  if (batches) out.batches = batches.split(",").map((batch_no) => ({ batch_no }));
  if (draft?.quality_control_mode !== "IN" && draft?.quality_control_mode !== "OUT") delete out.quality_control_mode;
  return out;
}

/** After a report has been uploaded and byte-checked, the saved study must name that exact file and hash; both come from the server's record, never from the operator. */
export function withReportBinding(payload, study) {
  const r = study?.latest_report;
  if (!r || r.integrity_status !== "VERIFIED_BYTES" || r.status !== "REGISTERED" || !r.expected_file_name || !r.verified_sha256) return payload;
  return { ...payload, report_filename: r.expected_file_name, report_sha256: r.verified_sha256 };
}

export function hasStudyEvidence(draft, hasReport) {
  if (hasReport) return true;
  return STUDY_FIELDS.some((k) => k !== "date_basis" && String(draft?.[k] ?? "").trim() !== "");
}

/** What changing the protocol does to existing evidence; shown to the operator before they save. Nothing is deleted from history. */
export function switchImpact({ from, to, hasEvidence, hasReport }) {
  if (!from || from === to) return null;
  if (to === NA_CODE && hasEvidence) {
    return { needsAck: true, text: `Choosing 'Not applicable' removes the study details${hasReport ? " and stops using the uploaded report" : ""} from this study's current version. Earlier versions and any uploaded report stay in the history and are never reused for this study.` };
  }
  if (from === NA_CODE) {
    return { needsAck: false, text: "A stability study needs its dates, batches and a checked report. Fill them in; nothing from the earlier version is reused." };
  }
  return null;
}

export function describeStudy(study, designation) {
  const isNa = study?.protocol === NA_CODE;
  const designated = study?.designated === true;
  const locked = designation?.locked_by_portal_entry === true;
  const status = study?.preparation_status === "VERIFIED" ? { label: "Verified", tone: "success" }
    : study?.preparation_status === "REVIEW_REQUIRED" ? { label: "Needs review", tone: "warning" }
    : { label: "Draft", tone: "neutral" };
  const reportMap = { VERIFIED_BYTES: ["Report checked", "success"], REGISTERED_UNVERIFIED: ["Report uploaded, not checked", "warning"],
    RESERVED: ["Report upload not finished", "warning"], BYTES_MISMATCH: ["Report check failed", "danger"], MISSING: ["Report missing", "neutral"] };
  const [reportLabel, reportTone] = isNa ? ["Stability report not required", "success"] : (reportMap[study?.report_state] || reportMap.MISSING);
  return {
    title: `Study ${study?.study_no ?? ""}`.trim(), designated, isNa, status, report: { label: reportLabel, tone: reportTone },
    canDesignate: !designated && !locked,
    designateBlockedWhy: designated ? "" : locked ? "Portal entry has already started for the current study, so it cannot be changed." : "",
  };
}

export function sourceKeyFor(productId, preparations) {
  const keys = new Set((preparations || []).map((p) => p.source_key));
  const primary = `manual-qc:${productId}:primary`;
  if (!keys.has(primary)) return primary;
  let n = (preparations || []).length + 1;
  while (keys.has(`manual-qc:${productId}:study-${n}`)) n += 1;
  return `manual-qc:${productId}:study-${n}`;
}

export function emptyFactEvidence() {
  return Object.fromEntries(FACT_KEYS.map((k) => [k, { supported_by_report: true, source_reference: "", evidence_note: "" }]));
}

export function factEvidenceProblem(facts) {
  for (const k of FACT_KEYS) {
    const f = facts?.[k];
    if (!f) return `${FACT_LABELS[k]} needs a page reference or note.`;
    if (f.supported_by_report === true ? String(f.source_reference || "").trim().length < 5 : String(f.evidence_note || "").trim().length < 10) {
      return `${FACT_LABELS[k]} needs ${f.supported_by_report ? "a page reference (at least 5 characters)" : "a note (at least 10 characters)"}.`;
    }
  }
  return "";
}

function clean(facts) {
  return Object.fromEntries(FACT_KEYS.map((k) => {
    const f = facts[k];
    return [k, f.supported_by_report ? { supported_by_report: true, source_reference: String(f.source_reference).trim() } : { supported_by_report: false, evidence_note: String(f.evidence_note).trim() }];
  }));
}

export function createQcRegisterApi({ rpc, invokeFunction, storage, sha256 }) {
  const docs = createDocumentApi({ rpc, invokeFunction, storage, sha256 });
  const call = async (name, args) => {
    const { data, error } = await rpc(name, args);
    if (error) throw Object.assign(new Error(String(error.message || error)), { original: error, code: error.code });
    return data;
  };
  /** A failed lookup is reported as failed; it is never shown as an empty list. */
  async function loadLabs() {
    try { const labs = await call(RPC.labs, {}); return { labs: Array.isArray(labs) ? labs : [], failed: !Array.isArray(labs) }; }
    catch { return { labs: [], failed: true }; }
  }
  return {
    docs,
    async load(productId) {
      // The state function only exists once the Stage 1 server migration is applied. Before that, say so plainly instead of failing.
      const probe = await docs.probeDocumentMode(productId);
      if (probe.mode === "legacy") throw Object.assign(new Error("QC_REGISTER_NOT_YET_AVAILABLE"), { notYet: true });
      if (probe.mode !== "canonical") throw probe.error;
      const state = probe.state;
      const [options, preparations] = await Promise.all([call(RPC.options, {}), call(RPC.read, { p_product_id: productId })]);
      const labResult = await loadLabs();
      return { options: Array.isArray(options) ? options : [], preparations: Array.isArray(preparations) ? preparations : [], state, labs: labResult.labs, labsFailed: labResult.failed };
    },
    loadLabs,
    review: (payload) => call(RPC.review, { p_payload: payload }),
    save: ({ productId, preparationId, sourceKey, rowVersion, payload }) => call(RPC.save, {
      p_preparation_id: preparationId || null, p_product_id: productId, p_source_key: sourceKey, p_expected_row_version: preparationId ? Number(rowVersion) : 0, p_payload: payload }),
    verify: async ({ preparationId, rowVersion, attest, naStudy, facts }) => {
      if (attest !== true) throw new Error("ATTESTATION_REQUIRED");
      if (!naStudy) { const p = factEvidenceProblem(facts); if (p) throw new Error(`FACT_EVIDENCE_INCOMPLETE: ${p}`); }
      return call(RPC.verify, { p_preparation_id: preparationId, p_expected_row_version: Number(rowVersion), p_attest: true, p_fact_evidence: naStudy ? {} : clean(facts) });
    },
    reopen: ({ preparationId, rowVersion, reason }) => {
      const note = String(reason || "").trim();
      if (note.length < 10) throw new Error("Write a reason of at least 10 characters.");
      return call(RPC.reopen, { p_preparation_id: preparationId, p_expected_row_version: Number(rowVersion), p_attest: true, p_reason_note: note });
    },
    designate: ({ productId, preparationId, designationSeq, reason }) => String(reason || "").trim().length < 10
      ? Promise.resolve({ ok: false, message: "Write the reason for the change (at least 10 characters)." })
      : docs.designateEntryStudy({ productId, preparationId, expectedDesignationSeq: designationSeq, reason }),
    /** reserve -> upload -> register -> byte check for a stability report of one study. */
    async uploadReport({ productId, preparationId, rowVersion, file, limits = FALLBACK_LIMITS }) {
      const invalid = validateDocumentFile(file, limits);
      if (invalid) return { ok: false, message: invalid };
      let reservation;
      try { reservation = await call(RPC.reportReserve, { p_product_id: productId, p_preparation_id: preparationId, p_expected_row_version: Number(rowVersion) }); }
      catch (e) { return { ok: false, message: qcMessage(e), stale: isStale(e) }; }
      reservation = Array.isArray(reservation) ? reservation[0] : reservation;
      if (!reservation?.reservation_id || !reservation?.expected_storage_path) return { ok: false, message: "The upload could not be prepared. Reload the page and try again." };
      let uploaded;
      try { uploaded = await storage.upload(reservation.expected_storage_path, file, { upsert: false, contentType: "application/pdf" }); }
      catch { return { ok: false, message: "The file could not be uploaded. Try again." }; }
      if (!uploaded?.id) { try { await storage.remove(reservation.expected_storage_path); } catch { /* path lock keeps it unusable */ } return { ok: false, message: "The upload could not be completed. Nothing was saved." }; }
      const sha = typeof sha256 === "function" ? await sha256(file) : "";
      try {
        await call(RPC.reportRegister, { p_reservation_id: reservation.reservation_id, p_expected_row_version: Number(rowVersion), p_object_id: uploaded.id, p_original_upload_file_name: file.name, p_claimed_sha256: sha });
      } catch (e) { try { await storage.remove(reservation.expected_storage_path); } catch { /* best effort */ } return { ok: false, message: qcMessage(e), stale: isStale(e) }; }
      const verification = await docs.verifyDocument({ productId, reservationId: reservation.reservation_id });
      return { ok: true, reservationId: reservation.reservation_id, verification, message: verification.ok && verification.verified ? "Report uploaded and checked." : verification.ok ? verification.message : "Report uploaded. The file check did not finish; use \"Check file\"." };
    },
  };
}
