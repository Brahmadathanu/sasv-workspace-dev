/**
 * The stability report card of the Documents tab (EA-CANON). This is where the report is COLLECTED, once, through the canonical lifecycle in
 * eaushadhi-documents.js. The QC Register only shows the report's state and links here (eaushadhi-qc-register-ui.js).
 *
 * The operator chooses a PDF and, only when a product has several studies, which study it belongs to. The file name, path, version and the study
 * binding are server-assigned; nothing on this card asks for or shows a file name, path, id or revision number.
 *
 * Dependency-injected (no Supabase import) so the production page and the fixture preview run this very code.
 */
import { reportStoragePath, describeStabilityReport, validateDocumentFile, TONE_CLASS } from "./eaushadhi-documents.js";

const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const chip = (cls, label) => `<span class="status-chip ${esc(cls)}">${esc(label)}</span>`;
function sizeText(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v < 0) return "";
  if (v < 1024) return `${v} bytes`;
  return v < 1048576 ? `${(v / 1024).toFixed(1)} KB` : `${(v / 1048576).toFixed(2)} MB`;
}

const svg = (body) => `<svg class="ea-doc-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
const DOC_ICONS = {
  save: svg('<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>'),
  choose: svg('<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>'),
  upload: svg('<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>'),
  replace: svg('<path d="M20 11a8 8 0 0 0-14-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4l2-2M20 20v-5h-5"/>'),
  open: svg('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>'),
  check: svg('<polyline points="20 6 9 17 4 12"/>'),
  cancel: svg('<path d="M18 6 6 18M6 6l12 12"/>'),
  link: svg('<path d="M5 12h14M13 6l6 6-6 6"/>'),
  join: svg('<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/>'),
};

/** A Documents-tab button: icon and words on wide screens, icon only (words kept for screen readers) on narrow ones. */
export function docButton(id, label, icon, { primary = false, attrs = "" } = {}) {
  return `<button type="button" class="icon-btn with-label ea-doc-btn ${primary ? "primary ea-btn ea-btn--primary" : "ea-btn ea-btn--secondary"}" id="${esc(id)}" title="${esc(label)}"${attrs}>${DOC_ICONS[icon] || ""}<span class="ea-doc-btn-label">${esc(label)}</span></button>`;
}

/** The small "i" beside a card title (same popover as the other product tabs). */
export function docInfo(title, text) {
  return `<button type="button" class="eap-info-btn ea-card-info" aria-label="About ${esc(title)}" aria-expanded="false" data-eap-info data-info-title="${esc(title)}" data-info-action="${esc(text)}"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 7.2v3.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" fill="none"/><circle cx="8" cy="5" r=".9" fill="currentColor"/></svg></button>`;
}

export const REPORT_INFO = "The portal's QC Test Report. Proprietary products only. PDF, 2 MB or smaller. The app gives the file its official name, so a file with any name can be chosen.";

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
export function createStabilityReportUi({ api, host, canWrite, toast, getContext, run = (fn) => fn(), onChanged = () => {}, onOpenQcRegister = () => {}, openFile = null, fileSize = null, startStudy = null }) {
  const S = { pick: null, studyId: null, notice: "", productId: null, sizes: {} };
  let bound = null;

  function html() {
    const { mode, state } = getContext();
    if (mode !== "canonical") {
      const label = mode === "unavailable" ? "Unavailable" : mode === "legacy" ? "After switch-over" : "Checking";
      const text = mode === "legacy" ? "The stability report is added here once the document system switch-over is complete."
        : mode === "unavailable" ? "The document status could not be loaded. Reload the page." : "Checking the document status\u2026";
      return `<div class="section-card ea-copy-card" id="stabilityReportCard" data-testid="stability-card" data-mode="pending">
        <div class="ea-copy-head"><div class="ea-copy-title-group"><h3 class="section-title">Stability report</h3>${docInfo("Stability report", REPORT_INFO)}${chip("neutral", label)}</div></div>
        <p class="ea-copy-sub muted-note">${esc(text)}</p></div>`;
    }
    const d = describeStabilityReport(state, S.studyId);
    const maxMb = Math.floor((Number(state?.limits?.max_bytes) || 2097152) / 1048576);
    const editable = d.canUpload && canWrite();
    const study = d.target;
    const selector = d.needsSelector
      ? `<label class="ea-copy-sub muted-note" for="fldReportStudy">Study this report belongs to
          <select id="fldReportStudy" data-edit-action="true">${d.studies.map((s) => `<option value="${esc(s.preparationId)}"${s.preparationId === study?.preparationId ? " selected" : ""}>Study ${esc(s.studyNo)}${s.designated ? " (used for portal entry)" : ""}${s.notApplicable ? " \u2014 not applicable" : ""}</option>`).join("")}</select></label>`
      : ""; // a product has one study: there is nothing to say about which one
    const { path, name } = storedReport(state, study);
    if (path && fileSize && !(path in S.sizes)) {
      S.sizes[path] = null; // asked once; the line shows the name straight away and the size when it arrives
      void Promise.resolve(fileSize(path)).then((n) => { S.sizes[path] = n; paint(); }, () => {});
    }
    let actions = "";
    if (d.applies === true && study) {
      if (S.pick?.file) {
        actions = docButton("btnUploadReport", "Upload report", "upload", { primary: true, attrs: ` data-edit-action="true"${editable && !S.pick.error ? "" : ` data-force-disabled="true" disabled`}` })
          + docButton("btnCancelReport", "Cancel", "cancel");
      } else {
        const first = d.code === "MISSING" || d.code === "STARTED";
        const check = d.canVerify ? docButton("btnCheckReport", "Check file", "check", { primary: true, attrs: ` data-edit-action="true"${canWrite() ? "" : " disabled"}` }) : "";
        const choose = docButton("btnChooseReport", first ? "Choose file" : "Replace report", first ? "choose" : "replace", { attrs: ` data-edit-action="true"${editable ? "" : ` data-force-disabled="true" disabled`}` });
        actions = `${check}${path && openFile ? docButton("btnOpenReport", "Open copy", "open") : ""}${choose}`;
      }
    } else if (d.code === "NO_STUDY" && d.applies === true) {
      // no study yet: the file can still be chosen here, and uploading it starts the study
      const write = canWrite() && !d.frozen;
      if (startStudy && S.pick?.file) {
        actions = docButton("btnUploadReport", "Upload report", "upload", { primary: true, attrs: ` data-edit-action="true"${write && !S.pick.error ? "" : ` data-force-disabled="true" disabled`}` })
          + docButton("btnCancelReport", "Cancel", "cancel");
      } else if (startStudy) actions = docButton("btnChooseReport", "Choose file", "choose", { attrs: ` data-edit-action="true"${write ? "" : ` data-force-disabled="true" disabled`}` });
      else actions = docButton("btnReportOpenQc", "Open QC Register", "link");
    }
    const locked = d.applies === true && study?.status === "VERIFIED" ? `<p class="ea-copy-sub muted-note ea-reopen-hint">This study is verified. Reopen it in the QC Register before replacing its report.</p>` : "";
    const paused = d.frozen ? `<p class="ea-copy-sub muted-note" aria-live="polite">Uploads are paused for a few minutes while the document system is being switched over.${d.canVerify ? " You can check this file now." : ""}</p>` : "";
    const sub = S.pick?.file ? `Selected ${esc(S.pick.file.name)} / ${esc(sizeText(S.pick.file.size))}` : d.applies === true && (d.code === "NO_STUDY" || (study && d.code === "MISSING")) ? `PDF only, up to ${maxMb} MB` : path ? `${esc(name)}${S.sizes[path] ? ` / ${esc(sizeText(S.sizes[path]))}` : ""}` : "";
    // a finished file needs no sentence: the chip already says so
    const detail = d.tone === "success" ? "" : `<p class="ea-copy-sub muted-note">${esc(d.detail)}</p>`;
    return `<div class="section-card ea-copy-card" id="stabilityReportCard" data-testid="stability-card" data-mode="canonical" data-state="${esc(d.code)}">
        <div class="ea-copy-head">
          <div class="ea-copy-title-group"><h3 class="section-title">Stability report</h3>${docInfo("Stability report", REPORT_INFO)}${chip(TONE_CLASS[d.tone] || "gray", d.label)}</div>
          <div class="ea-copy-actions">${actions}</div>
        </div>
        ${sub ? `<p class="ea-copy-sub muted-note">${sub}</p>` : ""}
        ${selector}
        ${detail}
        ${locked}${paused}
        ${S.pick?.error ? `<p class="ea-copy-sub muted-note ea-autosave is-failed" aria-live="polite">${esc(S.pick.error)}</p>` : ""}
        ${S.notice ? `<p class="ea-copy-sub muted-note" aria-live="polite">${esc(S.notice)}</p>` : ""}
        <input id="fldReportFile" class="ea-copy-file" type="file" accept="application/pdf,.pdf" hidden data-edit-action="true" />
      </div>`;
  }

  /** The stored file of the chosen study. Its place follows from the study and the server-assigned name. */
  function storedReport(state, study) {
    const latest = (state?.studies || []).find((r) => r.preparation_id === study?.preparationId)?.latest_report;
    if (latest?.status !== "REGISTERED" || !latest.expected_file_name) return { path: "", name: "" };
    return { path: reportStoragePath(S.productId, study.preparationId, latest), name: latest.expected_file_name };
  }

  function paint() { const el = host(); if (el) el.innerHTML = html(); }

  async function upload() {
    const { state } = getContext();
    const d = describeStabilityReport(state, S.studyId);
    const file = S.pick?.file;
    const error = validateDocumentFile(file, state?.limits);
    const canStart = !d.target && d.applies === true && Boolean(startStudy);
    if (error || (!d.target && !canStart)) { S.pick = { file: null, error: error || "Choose the study this report belongs to." }; paint(); return; }
    const productId = S.productId;
    await run(async () => {
      const documentState = canStart ? await startStudy(productId) : state;
      const target = describeStabilityReport(documentState, S.studyId).target;
      if (!target) throw new Error("The study could not be started. Open the QC Register and save it there.");
      const result = await api.uploadStabilityReport({ productId, preparationId: target.preparationId, file, documentState, isCurrent: () => getContext().productId === productId });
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
    else if (btn.id === "btnOpenReport") {
      const { state } = getContext();
      const { path } = storedReport(state, describeStabilityReport(state, S.studyId).target);
      if (path) void openFile(path);
    }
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
