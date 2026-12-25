/**
 * The stability report card of the Documents tab (EA-CANON). This is where the report is COLLECTED, once, through the canonical lifecycle in
 * eaushadhi-documents.js. The QC Register only shows the report's state and links here (eaushadhi-qc-register-ui.js).
 *
 * The operator chooses a PDF and, only when a product has several studies, which study it belongs to. The file name, path, version and the study
 * binding are server-assigned; nothing on this card asks for or shows a file name, path, id or revision number.
 *
 * Dependency-injected (no Supabase import) so the production page and the fixture preview run this very code.
 */
import { describeStabilityReport, validateDocumentFile, TONE_CLASS } from "./eaushadhi-documents.js";

const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const chip = (cls, label) => `<span class="status-chip ${esc(cls)}">${esc(label)}</span>`;
function sizeText(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v < 0) return "";
  if (v < 1024) return `${v} bytes`;
  return v < 1048576 ? `${(v / 1024).toFixed(1)} KB` : `${(v / 1048576).toFixed(2)} MB`;
}

/**
 * @param {object} deps
 * @param {object} deps.api            createDocumentApi(...)
 * @param {() => HTMLElement|null} deps.host
 * @param {() => boolean} deps.canWrite
 * @param {(message:string, kind:string) => void} deps.toast
 * @param {() => {mode:string, state:object|null, productId:number|null}} deps.getContext  the document state the page already holds (the one source)
 * @param {(fn:() => Promise<void>) => Promise<void>} [deps.run]  wraps a mutation (the page's busy/permission/error handling)
 * @param {(productId:number) => Promise<void>|void} [deps.onChanged]  called after an upload or check so every screen re-reads the server state
 * @param {() => void} [deps.onOpenQcRegister]
 */
export function createStabilityReportUi({ api, host, canWrite, toast, getContext, run = (fn) => fn(), onChanged = () => {}, onOpenQcRegister = () => {} }) {
  const S = { pick: null, studyId: null, notice: "", productId: null };
  let bound = null;

  function html() {
    const { mode, state } = getContext();
    if (mode !== "canonical") {
      const label = mode === "unavailable" ? "Unavailable" : mode === "legacy" ? "After switch-over" : "Checking";
      const text = mode === "legacy" ? "The stability report is added here once the document system switch-over is complete."
        : mode === "unavailable" ? "The document status could not be loaded. Reload the page." : "Checking the document status\u2026";
      return `<div class="section-card ea-copy-card" id="stabilityReportCard" data-testid="stability-card" data-mode="pending">
        <div class="ea-copy-head"><div class="ea-copy-title-group"><h3 class="section-title">Stability report</h3>${chip("neutral", label)}</div></div>
        <p class="ea-copy-sub muted-note">${esc(text)}</p></div>`;
    }
    const d = describeStabilityReport(state, S.studyId);
    const maxMb = Math.floor((Number(state?.limits?.max_bytes) || 2097152) / 1048576);
    const editable = d.canUpload && canWrite();
    const study = d.target;
    const selector = d.needsSelector
      ? `<label class="ea-copy-sub muted-note" for="fldReportStudy">Study this report belongs to
          <select id="fldReportStudy" data-edit-action="true">${d.studies.map((s) => `<option value="${esc(s.preparationId)}"${s.preparationId === study?.preparationId ? " selected" : ""}>Study ${esc(s.studyNo)}${s.designated ? " (used for portal entry)" : ""}${s.notApplicable ? " \u2014 not applicable" : ""}</option>`).join("")}</select></label>`
      : study ? `<p class="ea-copy-sub muted-note">Study ${esc(study.studyNo)}${study.designated ? " \u2014 used for portal entry" : ""}</p>` : "";
    let actions = "";
    if (d.applies === true && study) {
      if (S.pick?.file) {
        actions = `<button type="button" class="icon-btn with-label primary ea-btn ea-btn--primary" id="btnUploadReport" data-edit-action="true"${editable && !S.pick.error ? "" : ` data-force-disabled="true" disabled`}>Upload report</button>
          <button type="button" class="icon-btn with-label ea-btn ea-btn--secondary" id="btnCancelReport">Cancel</button>`;
      } else {
        const check = d.canVerify ? `<button type="button" class="icon-btn with-label primary ea-btn ea-btn--primary" id="btnCheckReport" data-edit-action="true"${canWrite() ? "" : " disabled"}>Check file</button>` : "";
        const choose = `<button type="button" class="icon-btn with-label ea-btn ea-btn--secondary" id="btnChooseReport" data-edit-action="true"${editable ? "" : ` data-force-disabled="true" disabled`}>${d.code === "MISSING" || d.code === "STARTED" ? "Choose file" : "Replace report"}</button>`;
        actions = `${check}${choose}`;
      }
    } else if (d.code === "NO_STUDY" && d.applies === true) {
      actions = `<button type="button" class="icon-btn with-label ea-btn ea-btn--secondary" id="btnReportOpenQc">Open QC Register</button>`;
    }
    const locked = d.applies === true && study?.status === "VERIFIED" ? `<p class="ea-copy-sub muted-note">This study is verified. Reopen it in the QC Register before replacing its report.</p>` : "";
    const paused = d.frozen ? `<p class="ea-copy-sub muted-note" aria-live="polite">Uploads are paused for a few minutes while the document system is being switched over.${d.canVerify ? " You can check this file now." : ""}</p>` : "";
    const sub = S.pick?.file ? `Selected ${esc(S.pick.file.name)} / ${esc(sizeText(S.pick.file.size))}` : d.applies === true && study ? `PDF only, up to ${maxMb} MB` : "";
    return `<div class="section-card ea-copy-card" id="stabilityReportCard" data-testid="stability-card" data-mode="canonical" data-state="${esc(d.code)}">
        <div class="ea-copy-head">
          <div class="ea-copy-title-group"><h3 class="section-title">Stability report</h3>${chip(TONE_CLASS[d.tone] || "gray", d.label)}</div>
          <div class="ea-copy-actions">${actions}</div>
        </div>
        ${selector}
        ${sub ? `<p class="ea-copy-sub muted-note">${sub}</p>` : ""}
        <p class="ea-copy-sub muted-note">${esc(d.detail)}</p>
        ${locked}${paused}
        ${S.pick?.error ? `<p class="ea-copy-sub muted-note ea-autosave is-failed" aria-live="polite">${esc(S.pick.error)}</p>` : ""}
        ${S.notice ? `<p class="ea-copy-sub muted-note" aria-live="polite">${esc(S.notice)}</p>` : ""}
        <input id="fldReportFile" class="ea-copy-file" type="file" accept="application/pdf,.pdf" hidden data-edit-action="true" />
      </div>`;
  }

  function paint() { const el = host(); if (el) el.innerHTML = html(); }

  async function upload() {
    const { state } = getContext();
    const d = describeStabilityReport(state, S.studyId);
    const file = S.pick?.file;
    const error = validateDocumentFile(file, state?.limits);
    if (error || !d.target) { S.pick = { file: null, error: error || "Choose the study this report belongs to." }; paint(); return; }
    const productId = S.productId;
    await run(async () => {
      const result = await api.uploadStabilityReport({ productId, preparationId: d.target.preparationId, file, documentState: state, isCurrent: () => getContext().productId === productId });
      if (result.abandoned) return;
      S.notice = result.message || "";
      if (result.ok) S.pick = null;
      toast(result.message || "Done.", result.ok && result.verification?.ok && result.verification?.verified ? "success" : "error");
      await onChanged(productId);
    });
    paint();
  }

  async function check() {
    const { state } = getContext();
    const d = describeStabilityReport(state, S.studyId);
    if (!d.reservationId || !d.canVerify) return;
    const productId = S.productId;
    await run(async () => {
      const result = await api.verifyDocument({ productId, reservationId: d.reservationId });
      S.notice = result.message || "";
      toast(result.message || "Done.", result.ok && result.verified ? "success" : "error");
      await onChanged(productId);
    });
    paint();
  }

  function onClick(event) {
    const btn = event.target.closest("button");
    if (!btn || !host()?.contains(btn) || btn.disabled) return;
    if (btn.id === "btnChooseReport") host().querySelector("#fldReportFile")?.click();
    else if (btn.id === "btnUploadReport") void upload();
    else if (btn.id === "btnCheckReport") void check();
    else if (btn.id === "btnCancelReport") { S.pick = null; paint(); }
    else if (btn.id === "btnReportOpenQc") onOpenQcRegister();
  }
  function onChange(event) {
    const t = event.target;
    if (t.id === "fldReportStudy") { S.studyId = t.value || null; S.pick = null; paint(); }
    else if (t.id === "fldReportFile") {
      const f = t.files?.[0];
      t.value = "";
      if (f) { S.pick = { file: f, error: validateDocumentFile(f, getContext().state?.limits) }; paint(); }
    }
  }

  return {
    state: S,
    /** Paint for the product the page is showing. Choices (file, study) belong to one product and are dropped when it changes. */
    mount(productId) {
      const el = host();
      if (!el) return;
      if (bound !== el) { el.addEventListener("click", onClick); el.addEventListener("change", onChange); bound = el; }
      if (S.productId !== productId) { S.productId = productId; S.pick = null; S.studyId = null; S.notice = ""; }
      paint();
    },
    paint,
    reset() { S.pick = null; S.studyId = null; S.notice = ""; S.productId = null; },
  };
}
