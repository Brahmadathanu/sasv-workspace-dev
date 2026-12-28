/**
 * The document actions of the Documents list: a heading's shared copy (upload, check, view, use heading copy) and a proprietary
 * product's own product copy and stability report. Same upload calls as the product window.
 * The server decides which products take a file; this only asks, confirms and reports. Dependency-injected, testable offline.
 * Nothing here is offered unless the server reports a heading (the database change is applied together with these screens).
 */
import { validateDocumentFile, documentMessage, describeStabilityReport, reportStoragePath } from "./eaushadhi-documents.js";

export const SHARED_APPLY_RPC = "rpc_eaushadhi_shared_copy_apply_v1";

const plural = (n) => `${n} product${n === 1 ? "" : "s"}`;

/** The sentence shown before a heading file is sent. `shared` is document_state.shared_copy. */
export function confirmUploadText(shared) {
  const total = Number(shared?.products) || 0;
  const kept = Number(shared?.locked) || 0;
  const take = total - kept;
  return `This one file will serve ${plural(take)} under ${shared?.heading || "this heading"}.`
    + (kept ? ` ${plural(kept)} will keep their own copy because they are approved or submitted.` : "")
    + " Nothing changes until the file passes its check.";
}

export function applyResultText(result) {
  const linked = Number(result?.linked) || 0;
  const removed = Number(result?.removed) || 0;
  const kept = Number(result?.kept) || 0;
  const parts = [linked ? `Heading copy added to ${plural(linked)}.` : "No product needed the heading copy."];
  if (removed) parts.push(`Removed from ${plural(removed)} no longer under this heading.`);
  if (kept) parts.push(`${plural(kept)} keep their own copy.`);
  return parts.join(" ");
}

export function createSharedCopyActions({ api, rpc, confirm, openFile, canWrite, toast = () => {}, onChanged = () => {}, startStudy = null }) {
  let busy = false;
  async function guarded(fn) {
    if (!canWrite()) { toast("This action is not available with read-only access.", "error"); return { ok: false }; }
    if (busy) return { ok: false };
    busy = true;
    try { return await fn(); } catch (error) {
      const message = documentMessage(error);
      toast(message, "error");
      return { ok: false, message };
    } finally { busy = false; }
  }
  const done = (result, productId) => {
    if (result.message) toast(result.message, result.ok && result.verification?.verified !== false ? "success" : "error");
    onChanged(productId);
    return result;
  };
  const refuse = (message) => { toast(message, "error"); return { ok: false, message }; };
  const fileLine = (file) => `File chosen: ${file.name} (${Math.max(1, Math.round(file.size / 1024))} KB).`;
  return {
    canWrite,
    /** A proprietary product's own product copy. */
    uploadOwn: (productId, file, name) => guarded(async () => {
      const state = await api.readState(productId);
      const invalid = validateDocumentFile(file, state?.limits);
      if (invalid) return refuse(invalid);
      if (state?.shared_copy) return refuse("This product now shares a heading copy. Reload the page.");
      if (!(await confirm({ title: "Upload product copy", message: `${name}. ${fileLine(file)}`, okLabel: "Upload" }))) return { ok: false, cancelled: true };
      return done(await api.uploadApprovedCopy({ productId, file, documentState: state }), productId);
    }),
    /** A stability report. It belongs to a study: a product without one gets the same starting study the product window creates. */
    uploadReport: (productId, file, name) => guarded(async () => {
      let state = await api.readState(productId);
      const invalid = validateDocumentFile(file, state?.limits);
      if (invalid) return refuse(invalid);
      let view = describeStabilityReport(state);
      if (view.applies !== true) return refuse(view.detail);
      if (view.target && !view.canUpload) return refuse(view.frozen ? "Uploads are paused for a few minutes. Try again shortly." : "This study is verified. Reopen it in the QC Register before replacing its report.");
      if (!view.target && !startStudy) return refuse("Enter the study in the QC Register first.");
      const choices = view.needsSelector
        ? { label: "Study this report belongs to", value: view.target.preparationId, options: view.studies.map((x) => [x.preparationId, `Study ${x.studyNo}${x.designated ? " (used for portal entry)" : ""}`]) }
        : null;
      const note = view.target ? "" : " This also starts the product's stability study; complete its details in the QC Register.";
      const answer = await confirm({ title: "Upload stability report", message: `${name}. ${fileLine(file)}${note}`, okLabel: "Upload", choices });
      if (!answer) return { ok: false, cancelled: true };
      if (!view.target) state = await startStudy(productId);
      view = describeStabilityReport(state, answer.choice || view.target?.preparationId || null);
      if (!view.target) return refuse("The study could not be started. Open the QC Register and save it there.");
      if (!view.canUpload) return refuse("This study is verified. Reopen it in the QC Register before replacing its report.");
      return done(await api.uploadStabilityReport({ productId, preparationId: view.target.preparationId, file, documentState: state }), productId);
    }),
    checkReport: (productId) => guarded(async () => {
      const view = describeStabilityReport(await api.readState(productId));
      if (!view.reservationId) return { ok: false };
      const result = await api.verifyDocument({ productId, reservationId: view.reservationId });
      return done({ ...result, ok: result.ok && result.verified }, productId);
    }),
    viewReport: async (productId) => {
      try {
        const state = await api.readState(productId);
        const target = describeStabilityReport(state).target;
        const latest = (state?.studies || []).find((r) => r.preparation_id === target?.preparationId)?.latest_report;
        if (latest?.status === "REGISTERED" && latest.expected_file_name) await openFile(reportStoragePath(productId, target.preparationId, latest));
      } catch (error) { toast(documentMessage(error), "error"); }
    },
    /** `productId` is any product under the heading that can still take the file. */
    upload: (productId, file) => guarded(async () => {
      const state = await api.readState(productId);
      const invalid = validateDocumentFile(file, state?.limits);
      if (invalid) { toast(invalid, "error"); return { ok: false, message: invalid }; }
      if (!state?.shared_copy) { const message = "This product no longer shares a heading. Reload the page."; toast(message, "error"); return { ok: false, message }; }
      if (!(await confirm({ title: "Upload approved copy", message: confirmUploadText(state.shared_copy), okLabel: "Upload" }))) return { ok: false, cancelled: true };
      return done(await api.uploadApprovedCopy({ productId, file, documentState: state }), productId);
    }),
    check: (productId) => guarded(async () => {
      const state = await api.readState(productId);
      const reservationId = state?.approved_copy?.latest?.reservation_id;
      if (!reservationId) return { ok: false };
      const result = await api.verifyDocument({ productId, reservationId });
      return done({ ...result, ok: result.ok && result.verified }, productId);
    }),
    view: async (productId) => {
      try {
        const state = await api.readState(productId);
        const path = state?.approved_copy?.latest?.expected_storage_path;
        if (path) await openFile(path);
      } catch (error) { toast(documentMessage(error), "error"); }
    },
    apply: (heading, productId = null) => guarded(async () => {
      const { data, error } = await rpc(SHARED_APPLY_RPC, { p_heading: heading });
      if (error) throw error;
      const message = applyResultText(data);
      toast(message, "success");
      onChanged(productId);
      return { ok: true, message };
    }),
  };
}
