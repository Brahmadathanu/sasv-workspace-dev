// Periodic Management Reporting — the Periodic Reporting lens of Executive Intelligence (PWA and Electron).
// Generate Report reads ONE complete, non-persistent document (ei_periodic_report_document_v1) for the chosen report and period and holds it in memory only.
// The same document feeds the on-screen report, the WhatsApp infographic and the A4 PDF: changing format never reads it again.
// Nothing is stored on the server, in the browser or in any cache. People without full issuing rights get the permission-restricted live preview
// (context and section reads) and no exports. Closing the lens, changing report or period, an access change or sign-out discards the document.
import { supabase } from "./supabaseClient.js";
import { normalizeCapabilities, capabilitiesFromResponse, capabilitySignature } from "./ei-capabilities.js?ei-r8=2";
import * as C from "./periodic-reporting-contract.js?v=20261229-pr38";
import { liveApi, ReportError } from "./periodic-reporting-api.js?v=20261229-pr38";
import { detailHtml, unassessedHtml } from "./periodic-reporting-detail.js?v=20261229-pr38";
import { materialsView } from "./periodic-reporting-management.js?v=20261229-pr38";
import { independentEvidence, requirementExceptions, EXCEPTION_CATEGORY } from "./periodic-reporting-evidence.js?v=20261229-pr38";
import { DIAGNOSTICS_SECTION, diagnosticsModel, diagnosticsDialogHtml } from "./periodic-reporting-diagnostics.js?v=20261229-pr38";
import { readinessOf, requestOutcome } from "./periodic-reporting-readiness.js?v=20261229-pr38";
import { screenHtml, infographicCard, sourceNotesHtml } from "./periodic-reporting-view.js?v=20261229-pr38";
import { buildAnnexures, annexTableHtml, annexRowsHtml, annexGroup } from "./periodic-reporting-annex.js?v=20261229-pr38";
import * as ST from "./periodic-reporting-statement.js?v=20261229-pr38";
import { esc } from "./periodic-reporting-charts.js?v=20261229-pr38";
import * as X from "./periodic-reporting-export.js?v=20261229-pr38";


let host = null, root = null, maskEl = null; // the Periodic Reporting lens, mounted into the EI details card by mountPeriodicLens()
const disposers = [];
const api = liveApi(supabase);

const S = {
  nav: null, detail: null, annex: null, // detail: the card whose overlay is open
  access: { status: "loading", caps: null }, userId: null, owner: null, sig: "", // owner: the account whose session read the held report
  kind: "daily", end: C.defaultEnd("daily"), view: "report", // report | annex
  qty: "idle", qtyAbort: null, // the supplementary quantities read: idle | loading | ready | failed. Exports wait only while it is loading.
  doc: null, abort: null, // the complete on-demand document, in memory only
  ctx: null, ctxError: null, live: {}, loading: new Set(), liveErrors: {}, full: new Set(), // the restricted preview (section reads)
  gen: { state: "idle", done: 0, total: 0, at: null }, // idle | loading | ready | partial
  busy: null, notice: null, epoch: 0, inflight: false, diag: null, diagOpen: false, ready: { checking: false, reading: null, until: 0, supported: true, canRequest: true }, // diag: the on-screen list of records to complete (never part of a document)
  stages: [...ST.DEFAULT_STAGES], docStages: null, refusal: null, // the manufacturing statement: selected stages (all three by default), the stages of the held document, and a refusal (55000 / 42501)
};
const LOCK = () => (S.gen.state === "loading" ? " disabled" : ""); // period and stage controls rest while a report is being prepared
const IDLE = () => ({ state: "idle", done: 0, total: 0, at: null });
// A superseded quantities read is cancelled and its answer is never used.
function stopQuantities(state = "idle") { const a = S.qtyAbort; S.qtyAbort = null; S.qty = state; try { a?.abort(); } catch { /* ignore */ } }
function dropReport() {
  try { S.abort?.abort(); } catch { /* ignore */ }
  stopQuantities();
  S.abort = null; S.inflight = false; S.doc = null; S.owner = null; S.ctx = null; S.ctxError = null; S.live = {}; S.loading = new Set(); S.liveErrors = {}; S.full = new Set(); S.gen = IDLE(); S.detail = null; S.diag = null; setDiagOpen(false, false); S.ready = { checking: false, reading: null, until: 0, supported: true, canRequest: true }; annexCache = { key: "", list: [] }; S.docStages = null; S.refusal = null; S.diag = null;
}
function clearSensitive(reason) { S.epoch++; dropReport(); closeDialog({ restore: false }); S.notice = reason ? { tone: "warn", text: reason } : null; }

// ---- access ----------------------------------------------------------------------------------------------------------------------------
const SWITCHED = "A different account is now signed in. The report held for the previous account was cleared.";
// Everything held belongs to the account that read it: it is dropped before the new account's access is read.
function accountChanged(id) { clearSensitive(SWITCHED); S.userId = id; readSig = ""; S.access = { status: "loading", caps: null }; if (S.busy) setBusy(null); render(); }
function signedOut() { accessSeq++; clearSensitive(); S.userId = null; readSig = ""; S.access = { status: "nosession", caps: null }; if (S.busy) setBusy(null); if (host) render(); }
/** The account of the current session: { id } when a valid session names one, { none: true } without a session, { failed: true } when that could not be established. */
async function sessionAccount() {
  let timer;
  try {
    const { data, error } = await Promise.race([supabase.auth.getSession(), new Promise((_, no) => { timer = setTimeout(() => no(new Error("timeout")), 10000); })]);
    if (error || !data) return { failed: true };
    if (!data.session) return { none: true };
    const { access_token: token, expires_at: until, user } = data.session;
    return !token || !user?.id || (until && until * 1000 <= Date.now()) ? { failed: true } : { id: user.id };
  } catch { return { failed: true }; } finally { clearTimeout(timer); }
}
let accessSeq = 0; // only the latest access read counts; an earlier one may belong to the previous account
/** The current access, or null when a later read has replaced this one. */
async function readAccess() {
  const seq = ++accessSeq;
  const { data: { session } = {} } = await supabase.auth.getSession();
  if (seq !== accessSeq) return null;
  if (!session) return { status: "nosession" };
  const id = session.user?.id || null;
  if (S.userId && id !== S.userId) accountChanged(id); else S.userId = id;
  const { data, error } = await supabase.rpc("ei_capabilities");
  return seq === accessSeq ? capabilitiesFromResponse(data, error) : null;
}
const hasEntry = (caps) => !!caps?.entry?.view;

// ---- helpers -----------------------------------------------------------------------------------------------------------------------------
const K = (k = S.kind) => C.KINDS[k];
const doc = () => S.doc || previewDoc();
function previewDoc() {
  if (!S.ctx) return null;
  const { capabilities, ...c } = S.ctx;
  return { ...c, snapshot_id: null, generation_state: "PREVIEW", generated_at: S.gen.at, sections: S.live };
}
const issuer = () => C.issuerRights(S.access.caps, S.kind);

function setBusy(b) { S.busy = b; document.body.classList.toggle("pr-is-busy", !!b); renderMask(); const r = document.getElementById("prApp"); if (r) { if (b) r.setAttribute("inert", ""); else r.removeAttribute("inert"); } }
let ticker = null;
function renderMask() {
  const b = S.busy;
  if (!b) { maskEl.hidden = true; maskEl.innerHTML = ""; clearInterval(ticker); window.onbeforeunload = null; return; }
  window.onbeforeunload = (e) => { if (b.guard) { e.preventDefault(); e.returnValue = ""; } };
  maskEl.hidden = false;
  const paint = () => {
    const secs = Math.floor((Date.now() - b.startedAt) / 1000);
    maskEl.innerHTML = `<div class="pr-mask-card" role="alertdialog" aria-modal="true" aria-labelledby="prMaskT" aria-describedby="prMaskD" aria-busy="true"><div class="pr-spin" aria-hidden="true"></div><h2 id="prMaskT">${esc(b.title)}</h2><p class="pr-mask-sub">${esc(b.subtitle || "")}</p><p id="prMaskD" class="pr-mask-step">${esc(b.step || "")}</p><div class="pr-indet" aria-hidden="true"><i></i></div><p class="pr-mask-clock" aria-live="off">${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")} elapsed</p><p class="pr-mask-hint">${esc(b.hint || "")}</p></div>`;
  };
  paint();
  clearInterval(ticker); ticker = setInterval(paint, 1000);
}
const updateBusy = (patch) => { if (S.busy) { Object.assign(S.busy, patch); renderMask(); } };

// ---- generation ---------------------------------------------------------------------------------------------------------------------------
// Generate Report. Full issuers read the complete document in one request; everyone else gets the restricted section-by-section preview.
// One expensive generation at a time: a second press, a second handler or a re-render cannot start another request while one is in flight (the server admits only one).
const holdsCurrent = () => !!S.doc && S.doc.report_id === C.reportId(S.kind, S.end) && (S.kind !== "wip" || (S.docStages || []).join() === (ST.normalizeStages(S.stages) || []).join());
async function run() {
  if (S.gen.state === "loading" || S.inflight) return;
  const keep = holdsCurrent(); // a report already held for exactly this selection stays on screen until a new one replaces it
  S.epoch++; const epoch = S.epoch;
  // Regenerating while the quantities are still being read cancels that read. If the new report then fails, the held one stays exportable and says what it lacks.
  if (keep) { S.ctxError = null; S.refusal = null; if (S.qty === "loading") quantitiesUnread(); } else dropReport();
  S.view = "report"; S.notice = null;
  const problem = C.periodProblem(S.kind, S.end);
  if (problem) { S.ctxError = { kind: "invalid", title: "Check the period", message: problem }; render(); return; }
  if (S.kind === "wip") return runStatement(epoch, keep);
  if (issuer().canIssue) return generateDocument(epoch, undefined, keep);
  return runPreview(epoch);
}
function assertDocument(d, kind, end) {
  const bad = (message) => { throw new ReportError({ kind: "incomplete", title: "Incomplete report", message: message + " No report was produced.", retryRead: true }); };
  if (!d || typeof d !== "object" || Array.isArray(d)) bad("The server returned no report.");
  if (String(d.contract_version) !== String(C.CONTRACT_VERSION) || d.kind !== kind || d.to !== end || d.report_id !== C.reportId(kind, end)) bad("The report did not match the selected type and period.");
  if (d.generation_state !== "ON_DEMAND") bad("The server did not return an on-demand report.");
  if (!d.sections || typeof d.sections !== "object") bad("The report had no sections.");
  for (const k of kind === "wip" ? ["wip"] : C.sectionKeys(kind)) {
    const sec = d.sections[k], label = C.SECTION_LABELS[k] || k;
    if (!sec || typeof sec !== "object") bad(`Section "${label}" is missing.`);
    if (sec.section !== k || (sec.report_id && sec.report_id !== d.report_id)) bad(`Section "${label}" did not belong to this report.`);
    const rows = sec.data?.rows;
    if (Array.isArray(rows)) {
      if (sec.data.has_more === true) bad(`Section "${label}" was cut short.`);
      const total = sec.data.total_rows;
      if (total !== null && total !== undefined && rows.length !== Number(String(total))) bad(`Section "${label}" has ${rows.length} rows but the server counted ${total}.`);
    }
  }
}
async function runStatement(epoch, keep = false) {
  if (!ST.normalizeStages(S.stages)) { S.notice = { tone: "warn", text: "Choose at least one stage." }; return render(); }
  if (!issuer().canIssue) { S.refusal = { code: "42501" }; return render(); }
  return generateDocument(epoch, S.stages.slice(), keep);
}
// A failed attempt never replaces a report that is already on screen: the held report stays, with a notice saying what happened and a manual way to try again.
function failedWithHeld(info) {
  S.gen = { ...IDLE(), state: "ready", at: S.doc.generated_at };
  S.notice = { tone: "warn", text: `${info.message} The report on screen is unchanged.`, retry: info.retryRead && info.kind !== "denied" };
  render();
}
async function generateDocument(epoch, stages, keep = false) {
  const kind = S.kind, end = S.end;
  const ctl = new AbortController(); S.abort = ctl; S.inflight = true;
  S.gen = { ...IDLE(), state: "loading" };
  render();
  // The report belongs to the account whose session asks for it, and that session must still be the same one when the answer arrives.
  const asked = await sessionAccount();
  if (epoch !== S.epoch) return;
  if (asked.none) return signedOut();
  if (asked.id && asked.id !== S.userId) return onAccount(asked.id);
  let r;
  try { if (!asked.id) throw new ReportError({ kind: "session", title: "Sign-in not confirmed", message: "Your sign-in could not be confirmed.", retryRead: true }); r = await api.document(kind, end, kind === "wip" ? { signal: ctl.signal, stages } : { signal: ctl.signal }); }
  catch (e) {
    if (epoch !== S.epoch) return; // a stale answer (the selection changed since) never touches the current report or the in-flight marker
    S.inflight = false;
    const info = e instanceof ReportError ? e : new ReportError(C.classifyError(e), e);
    S.abort = null;
    if (keep && S.doc && !info.clearState && info.kind !== "wip-gate") return failedWithHeld(info);
    S.gen = IDLE();
    if (kind === "wip" && info.kind === "wip-gate") { S.refusal = { code: "55000", stages: [...stages] }; return render(); } // the server has no statement source for the month: nothing is estimated, nothing is exported
    return handleError(info, "ctx");
  }
  if (epoch !== S.epoch) return;
  const now = await sessionAccount();
  if (epoch !== S.epoch) return;
  if (now.none) return signedOut();
  if (now.id && now.id !== asked.id) return onAccount(now.id);
  S.inflight = false;
  S.abort = null;
  try { assertDocument(r.doc, kind, end); } catch (e) { if (keep && S.doc) return failedWithHeld(e instanceof ReportError ? e : new ReportError(C.classifyError(e), e)); S.gen = IDLE(); return handleError(e, "ctx"); }
  S.doc = { ...r.doc, generated_at: r.doc.generated_at || new Date().toISOString() }; S.docStages = kind === "wip" ? stages : null; S.owner = asked.id;
  S.gen = { ...IDLE(), state: "ready", at: S.doc.generated_at };
  S.diag = { state: "idle" };
  // The quantities request leaves before the report is drawn: drawing a long report holds the browser, and the request would otherwise wait behind it.
  const reading = loadQuantities(kind, end);
  await new Promise((done) => setTimeout(done));
  if (epoch !== S.epoch) return;
  render();
  return reading;
}
// The requirement quantities (R3): one read after the report, from the procurement planner (never part of the document, which keeps its time budget). Exports wait for it so the screen, the PDF and
// the infographic all carry the same authoritative values. A failed read is stated as unavailable; it is never presented as zero.
const setQuantities = (sec) => { S.doc = { ...S.doc, sections: { ...S.doc.sections, material_quantities: sec } }; };
function quantitiesUnread() { stopQuantities("failed"); setQuantities({ section: "material_quantities", status: "UNAVAILABLE", data: null, client_error: true }); }
async function loadQuantities(kind, end) {
  stopQuantities();
  const ms = S.doc?.sections?.material_shortages;
  if (kind === "wip" || !C.hasPayload(ms)) return; // nothing to add: withheld or absent material evidence never holds the exports back
  const ctl = new AbortController(), current = () => S.qtyAbort === ctl && !!S.doc;
  S.qtyAbort = ctl; S.qty = "loading";
  let sec;
  try {
    sec = (await api.materialQuantities(kind, end, { signal: ctl.signal })).data;
    // The quantities must come from the same material assessment as the report they accompany; a refresh between the two reads is identified, never combined.
    const docRun = ms?.data?.independent_material_evidence?.freshness?.run_id, qRun = sec?.data?.readiness_run_id;
    if (docRun != null && qRun != null && String(docRun) !== String(qRun)) sec = { section: "material_quantities", status: "UNAVAILABLE", data: null, source_changed: true, client_error: false };
  }
  catch (e) {
    if (!current()) return;
    const info = e instanceof ReportError ? e : new ReportError(C.classifyError(e), e);
    if (info.clearState) return handleError(info);
    sec = { section: "material_quantities", status: info.kind === "denied" ? "WITHHELD" : "UNAVAILABLE", data: null, client_error: info.kind !== "denied" };
  }
  if (!current()) return;
  setQuantities(sec); S.qtyAbort = null; S.qty = sec?.client_error ? "failed" : "ready";
  render();
}
function retryQuantities() { if (S.qty !== "failed" || !S.doc || S.gen.state !== "ready") return; loadQuantities(S.kind, S.end); render(); }
// One read of the server's list of records to complete, only when the reader asks for it (the report itself stays a single document read). Not part of the document; a failure never affects the report.
async function loadDiagnostics(epoch) {
  const kind = S.kind, end = S.end;
  if (kind === "wip" || S.diag?.state === "loading") return;
  S.diag = { state: "loading" }; schedule(); refreshDiagDialog();
  try {
    const { data } = await api.section(kind, end, DIAGNOSTICS_SECTION, 200, 0);
    if (epoch !== S.epoch) return;
    S.diag = { state: "done", section: data };
  } catch (e) {
    if (epoch !== S.epoch) return;
    const info = e instanceof ReportError ? e : new ReportError(C.classifyError(e), e);
    if (info.clearState) return handleError(info);
    S.diag = info.kind === "denied" ? { state: "done", section: { status: "WITHHELD" } } : { state: "error", message: "The list of records to complete could not be read just now. The report above is not affected." };
  }
  schedule(); refreshDiagDialog();
}
// ---- Records to complete: an accessible in-page dialog (full-screen sheet on narrow screens) ----------------------------------------------------------
let diagReturn = null;
function setDiagOpen(open, restore = true) {
  if (S.diagOpen === open) return;
  S.diagOpen = open;
  document.body?.classList.toggle("pr-modal-open", open);
  if (open) { diagReturn = document.activeElement instanceof HTMLElement ? document.activeElement : null; return; }
  if (restore) setTimeout(() => (document.getElementById("prDiagBtn") || diagReturn)?.focus?.({ preventScroll: true }), 0);
}
function diagDialogHtml() {
  const d = S.diag || { state: "idle" };
  const model = d.state === "done" ? diagnosticsModel(d.section) : null;
  const ev = S.doc ? independentEvidence(S.doc) : null, residual = ev?.status === "OK" ? (requirementExceptions(ev, S.doc) || []).filter((r) => r.category === EXCEPTION_CATEGORY.RESIDUAL) : [];
  return diagnosticsDialogHtml(model, { loading: d.state === "loading" || d.state === "idle", error: d.state === "error" ? d.message : null, residual, unassessed: S.doc ? unassessedHtml(materialsView(S.doc).notAssessed || []) : "" });
}
function refreshDiagDialog() {
  if (!S.diagOpen) return;
  const o = document.getElementById("prOv"); if (!o) return;
  const keep = o.querySelector(".ps-db")?.scrollTop || 0, hadFocus = o.contains(document.activeElement);
  o.innerHTML = diagDialogHtml();
  const dlg = o.querySelector(".ps-dlg"), body = o.querySelector(".ps-db");
  if (body) body.scrollTop = keep;
  if (hadFocus || document.activeElement === document.body) dlg?.focus({ preventScroll: true }); // the content was replaced: focus stays in the dialog
}
function openDiag() {
  if (S.kind === "wip" || !S.diag) return;
  setDiagOpen(true);
  if (S.diag.state === "idle" || S.diag.state === "error") loadDiagnostics(S.epoch);
  const o = document.getElementById("prOv"); if (o) { o.innerHTML = diagDialogHtml(); o.querySelector(".ps-dlg")?.focus({ preventScroll: true }); }
}
function closeDiag() { setDiagOpen(false); const o = document.getElementById("prOv"); if (o) o.innerHTML = overlayHtml(); }
// keep Tab inside whichever dialog is open
function trapTab(ev) {
  const dlg = document.querySelector("#prOv .ps-dlg"); if (!dlg || ev.key !== "Tab") return;
  const f = [...dlg.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((x) => !x.disabled && x.offsetParent !== null);
  if (!f.length) { ev.preventDefault(); dlg.focus(); return; }
  const first = f[0], last = f[f.length - 1], at = document.activeElement;
  if (ev.shiftKey && (at === first || at === dlg)) { ev.preventDefault(); last.focus(); }
  else if (!ev.shiftKey && at === last) { ev.preventDefault(); first.focus(); }
}
// ---- readiness of the material evidence: a small status read the reader can repeat (never the whole report), with a cooldown and no automatic polling -------
const READY_COOLDOWN_MS = 20000;
const readySecs = () => Math.max(0, Math.ceil((S.ready.until - Date.now()) / 1000));
let readyTick = null;
function paintReadyBtn() {
  const b = host?.querySelector('[data-act="ready-check"]'); if (!b) { clearInterval(readyTick); readyTick = null; return; }
  const n = readySecs(); b.disabled = S.ready.checking || n > 0; b.textContent = S.ready.checking ? "Checking…" : n > 0 ? `Check again in ${n}s` : "Check again";
  if (!S.ready.checking && n === 0) { clearInterval(readyTick); readyTick = null; }
}
async function checkReadiness(request = false) {
  if (S.ready.checking || (!request && readySecs() > 0)) return;
  const epoch = S.epoch;
  S.ready = { ...S.ready, checking: true }; renderReportOnly();
  try {
    const { data } = request ? await api.requestRefresh("REPORT_READER_REQUEST") : await api.readiness();
    if (epoch !== S.epoch) return;
    S.ready = { ...S.ready, checking: false, reading: readinessOf(data), until: Date.now() + READY_COOLDOWN_MS, supported: true, canRequest: S.ready.canRequest };
    if (request) { const o = requestOutcome(data); if (o) S.notice = { tone: o.tone, text: o.text, retry: false }; }
  } catch (e) {
    if (epoch !== S.epoch) return;
    const info = e instanceof ReportError ? e : new ReportError(C.classifyError(e), e);
    if (info.clearState) return handleError(info);
    const denied = info.kind === "denied";
    S.ready = { ...S.ready, checking: false, supported: !denied && S.ready.supported, canRequest: request && denied ? false : S.ready.canRequest, until: Date.now() + READY_COOLDOWN_MS };
    S.notice = { tone: "warn", text: denied ? "Your access does not include checking or requesting a refresh of the material evidence." : "The state of the material evidence could not be checked just now. Try again in a moment.", retry: false };
    render();
    return;
  }
  renderReportOnly(); clearInterval(readyTick); readyTick = setInterval(paintReadyBtn, 1000);
}
// ---- manufacturing statement: stage selection (seven non-empty combinations, all three by default) is part of the toolbar, not a dialog ----------------------------
function stageControls() {
  const boxes = ST.STAGES.map(([t, l]) => `<label class="pr-stage-opt"><input type="checkbox" name="stage" value="${t}"${S.stages.includes(t) ? " checked" : ""}${LOCK()}> <span>${esc(l)}</span></label>`).join("");
  return `<fieldset class="pr-stage-set pr-stage-inline"><legend>Stages</legend>${boxes}</fieldset>${ST.normalizeStages(S.stages) ? "" : `<span class="pr-stage-err" role="alert">Choose at least one stage.</span>`}`;
}
// ---- restricted preview: context, then every section, read in order for the person's own access; no exports ----------------------------------------------------
async function runPreview(epoch, { fromDocument = false } = {}) {
  S.ctx = null; S.live = {}; S.full = new Set(); S.loading = new Set(); S.liveErrors = {};
  render();
  try {
    const { data } = await api.context(S.kind, S.end);
    if (epoch !== S.epoch) return;
    if (data?.contract_version !== C.CONTRACT_VERSION || data.kind !== S.kind || data.to !== S.end) throw new ReportError({ kind: "schema", title: "Unexpected contract", message: "The server answered with an unknown contract version or period.", retryRead: true });
    S.ctx = data;
    S.access.caps = normalizeCapabilities(data.capabilities);
    // The server's own capability read is authoritative: a person with issuing rights gets the complete report from this same press of Generate Report.
    if (!fromDocument && issuer().canIssue) { S.ctx = null; return generateDocument(epoch); }
  } catch (e) { if (epoch !== S.epoch) return; handleError(e, "ctx"); return; }
  render();
  generateReport(epoch);
}
async function generateReport(epoch) {
  const kind = S.kind, end = S.end;
  const keys = kind === "wip" ? ["wip"] : C.sectionKeys(kind);
  S.gen = { state: "loading", done: 0, total: keys.length, at: null }; S.liveErrors = {};
  renderReportOnly();
  const q = keys.slice(); let done = 0;
  const worker = async () => {
    while (q.length) {
      if (epoch !== S.epoch) return;
      const k = q.shift(); S.loading.add(k);
      try {
        const data = await api.sectionAll(kind, end, k);
        if (epoch !== S.epoch) return;
        if (data?.report_id !== C.reportId(kind, end) || data?.section !== k) throw new ReportError({ kind: "unknown", title: "Mismatched section", message: "A section did not match the selected report and was discarded.", retryRead: true });
        S.live[k] = data; S.full.add(k); delete S.liveErrors[k];
      } catch (e) {
        if (epoch !== S.epoch) return;
        const info = e instanceof ReportError ? e : new ReportError(C.classifyError(e), e);
        if (info.clearState) return handleError(info);
        S.liveErrors[k] = info;
        if (info.kind === "busy" || info.kind === "timeout") { for (const rest of q.splice(0)) S.liveErrors[rest] = info; } // the server is occupied or slow: no further requests are sent; the person retries deliberately
      } finally { S.loading.delete(k); if (epoch === S.epoch) { S.gen.done = ++done; schedule(); } }
    }
  };
  await worker(); // one request at a time: the server admits a single report computation
  if (epoch !== S.epoch) return;
  S.gen = { ...S.gen, state: Object.keys(S.liveErrors).length ? "partial" : "ready", at: new Date().toISOString() };
  render();
  S.diag = { state: "idle" }; schedule();
}
function loadingHtml() {
  const g = S.gen, title = K().title, when = C.periodLabel(S.kind, S.end);
  const sub = g.total ? `Reading ${g.done} of ${g.total} sections from the source.` : "Reading the live sources. This usually takes a few seconds and can take up to 30.";
  return `<div class="pr-load" role="status" aria-live="polite" aria-busy="true"><div class="pr-spin" aria-hidden="true"></div><h2>Preparing the ${esc(title)}</h2><p class="pr-load-p">${esc(when)}</p><p class="pr-load-s">${esc(sub)}</p><div class="pr-indet" aria-hidden="true"><i></i></div></div>`;
}
const genBar = () => {
  const g = S.gen;
  if (g.state === "loading") {
    if (!g.total) return `<p class="pr-gen" role="status"><span class="pr-gen-dot" aria-hidden="true"></span>Preparing the ${esc(K().title.toLowerCase())} from the source. This usually takes a few seconds and can take up to 30.<span class="pr-gen-bar pr-gen-indet" aria-hidden="true"><i></i></span></p>`;
    return `<p class="pr-gen" role="status"><span class="pr-gen-dot" aria-hidden="true"></span>Reading the preview from the source: ${g.done} of ${g.total} sections.<span class="pr-gen-bar" aria-hidden="true"><i style="width:${Math.round((g.done / g.total) * 100)}%"></i></span></p>`;
  }
  if (g.state === "partial") { const busy = Object.values(S.liveErrors).find((e) => e.kind === "busy"); return `<p class="pr-notice pr-notice-warn" role="alert">${busy ? esc(busy.message) : `${Object.keys(S.liveErrors).length} section(s) could not be read.`} <button class="pr-linkbtn" data-act="regen">Try again</button></p>`; }
  if (g.state === "ready" && !S.doc) return S.kind === "wip" && issuer().canIssue ? "" : `<p class="pr-note">This is a read-only preview for your access. The infographic and PDF are available to people with full reporting rights.</p>`;
  return "";
};
function handleError(e, where) {
  const info = e instanceof ReportError ? e : new ReportError(C.classifyError(e), e);
  if (info.clearState) { clearSensitive(info.kind === "denied" ? "Access was refused by the server. Locally held report data was cleared." : null); readAccess().then((r) => { if (r) { S.access = r; render(); } }); }
  if (where === "ctx") S.ctxError = { kind: info.kind, title: info.title, message: info.message, retry: info.retryRead };
  render();
}
let raf = 0;
function schedule() { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; renderReportOnly(); }); }

// ---- errors / dialogs -----------------------------------------------------------------------------------------------------------------------
function showError(e) {
  const info = e instanceof ReportError ? e : new ReportError(C.classifyError(e), e);
  if (info.clearState) { clearSensitive(null); readAccess().then((r) => { if (r) { S.access = r; render(); } }); }
  openDialog(`<h2>${esc(info.title)}</h2><p>${esc(info.message)}</p>${info.code ? `<p class="pr-fine">Code ${esc(info.code)}</p>` : ""}<div class="pr-dlg-actions"><button class="pr-btn pr-btn-ghost" data-act="dlg-close">Close</button></div>`, { role: "alertdialog" });
  render();
}
// One dialog at a time (the infographic preview, its on-device fallback and error notices). Lifecycle: opening replaces any open dialog without leaking its
// listeners; ONE document-level Escape handler (capture phase, so the topmost dialog gets it whatever has focus, and the dashboard behind never sees it) and
// ONE backdrop handler exist only while a dialog is open; closing removes them, restores the page scroll (the shared ei-sheet-open convention) and returns
// focus to the control that opened it. The generated report underneath is never touched.
let dlgEl = null, dlgOpener = null, dlgKey = null, exportTrigger = null; // exportTrigger: the control that started an export (the app is inert while it runs)
function openDialog(html, { role = "dialog" } = {}) {
  const a0 = document.activeElement, opener = dlgEl ? dlgOpener : (a0 && a0 !== document.body ? a0 : exportTrigger);
  closeDialog({ restore: false });
  dlgOpener = opener;
  const wrap = dlgEl = document.createElement("div"); wrap.className = "pr-dlg-wrap";
  wrap.innerHTML = `<div class="pr-dlg" role="${role}" aria-modal="true" tabindex="-1">${html}</div>`;
  host.appendChild(wrap);
  document.body.classList.add("ei-sheet-open");
  wrap.querySelector(".pr-dlg").focus();
  let downOnBackdrop = false;
  wrap.addEventListener("pointerdown", (ev) => { downOnBackdrop = ev.target === wrap; });
  // A click closes only when it both started and ended on the backdrop itself: a click inside, or a drag that ends outside, never dismisses.
  wrap.addEventListener("click", (ev) => {
    if (ev.target === wrap) { if (downOnBackdrop) closeDialog(); return; }
    const a = ev.target.closest("[data-act]")?.dataset.act; if (a === "dlg-close") closeDialog();
  });
  dlgKey = (ev) => {
    if (ev.key !== "Escape") return;
    if (!dlgEl?.isConnected) { closeDialog({ restore: false }); return; }
    ev.preventDefault(); ev.stopPropagation(); closeDialog();
  };
  document.addEventListener("keydown", dlgKey, true);
}
function closeDialog({ restore = true } = {}) {
  if (dlgKey) { document.removeEventListener("keydown", dlgKey, true); dlgKey = null; }
  const had = !!dlgEl;
  dlgEl?.remove(); dlgEl = null;
  if (had) document.body.classList.remove("ei-sheet-open");
  const o = dlgOpener; if (restore) dlgOpener = null;
  const target = o && (o.isConnected ? o : (o.dataset?.act && host.querySelector(`[data-act="${o.dataset.act}"]:not([disabled])`)));
  if (had && restore && target) { try { target.focus({ preventScroll: true }); } catch { /* the control is gone */ } }
}

// ---- exports ------------------------------------------------------------------------------------------------------------------------------
// Two formats from the one in-memory document: a WhatsApp infographic and a complete A4 PDF. They need the export right and the complete document,
// and read no report data again; the account and its access are confirmed first. The manufacturing statement exports a PDF and a CSV of the same displayed table; it has no infographic.
const exportRight = (caps = S.access.caps) => caps?.specialized?.export?.view === true || caps?.specialized?.export?.edit === true;
const stmtReady = () => ST.statementOf(S.doc, S.docStages).state === "OK";
function exportWhy() {
  if (S.gen.state === "loading") return "Available when the report is ready";
  if (S.qty === "loading") return "Available when indent coverage has been read";
  if (!S.doc) { const m = issuer().missing; return m.length ? `Needs ${m.join(", ")}` : S.gen.state === "ready" ? "Needs full reporting rights" : "Generate the report first"; }
  if (!exportRight()) return "Needs the Finance export right";
  if (S.kind === "wip" && !stmtReady()) return "The statement is not available";
  return "";
}
const canExportNow = () => !S.busy && !exportWhy();
function exportDoc() {
  const why = exportWhy();
  if (why) { S.notice = { tone: "warn", text: why + "." }; render(); return null; }
  return S.doc;
}
const refuseExport = (text) => { S.notice = { tone: "warn", text }; render(); return false; };
// An export needs a valid session of the account that read the held report. Anything else refuses: signed out, another account, or a session that could not be read.
async function ownerPresent() {
  const epoch = S.epoch, s = await sessionAccount();
  if (epoch !== S.epoch || !host) return false;
  if (s.none) { signedOut(); return false; }
  if (s.failed) return refuseExport("Nothing was exported: your sign-in could not be confirmed. Try again, or sign in again.");
  if (s.id !== S.userId) { onAccount(s.id); return false; }
  if (!S.owner || s.id !== S.owner) { clearSensitive(SWITCHED); render(); return false; }
  return true;
}
// Before an export starts, the account's current access is confirmed as well: a report read under other rights is cleared, not exported.
async function mayExport() {
  if (!(await ownerPresent())) return false;
  const epoch = S.epoch;
  let next = null; try { next = await readAccess(); } catch { /* not confirmed */ }
  if (epoch !== S.epoch || !host) return false;
  if (next?.status === "nosession") { signedOut(); return false; }
  if (!next || next.status === "error" || next.status === "unavailable") return refuseExport("Nothing was exported: your access could not be confirmed. Try again.");
  applyAccess(next);
  return epoch === S.epoch && !exportWhy();
}
let checking = false; // one export check at a time
async function cleared() { if (checking) return false; checking = true; try { return await mayExport(); } finally { checking = false; } }
async function withExport(title, fn) {
  if (S.busy) return;
  exportTrigger = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
  setBusy({ guard: true, startedAt: Date.now(), title, subtitle: K().title, step: "Preparing…", hint: "This runs on your device. Nothing is sent to a server." });
  try { await fn((step) => updateBusy({ step })); } catch (e) { setBusy(null); return showError(Object.assign(e instanceof Error ? e : new Error(String(e)), { code: e?.code })); }
  setBusy(null);
}
// Share infographic: one portrait image. The share sheet needs a fresh tap on iPhone, so the finished image is shown with Share and Save buttons.
async function shareInfographic() {
  const d = exportDoc(); if (!d || !(await cleared())) return;
  const epoch = S.epoch;
  const exportedAt = new Date();
  const card = infographicCard(d, { exportedAt });
  let fallback = null, shown = null;
  await withExport("Creating the infographic", async (step) => {
    step("Checking this browser can create images");
    if (!(await X.rasterWorks())) { fallback = "This browser cannot turn the infographic into an image file."; return; }
    try { const [im] = await X.cardImages([card], { onProgress: () => step("Drawing the infographic") }); shown = im; }
    catch (e) { if (e instanceof X.RasterUnavailable) { fallback = e.message; return; } throw e; }
  });
  if (epoch !== S.epoch || !(await ownerPresent())) return; // signed out or switched account while the image was drawn
  if (shown) openInfographicDialog(shown, new File([shown.blob], `${X.fileStem(d)}-infographic.png`, { type: "image/png" }));
  else if (fallback) openCardViewer(card, fallback);
}
function openCardViewer(card, why) {
  openDialog(`<h2>Infographic</h2><p>${esc(why || "")} Here is the same infographic. To share it, take a screenshot (iPhone: <b>Side + Volume Up</b>; Android: <b>Power + Volume Down</b>) and send that to WhatsApp. The PDF is also available.</p><div class="pr-cardview" id="prCardView"><figure class="pr-cardview-i"><div class="pr-cardview-fit">${card.html}</div></figure></div><div class="pr-dlg-actions"><button class="pr-btn pr-btn-ghost" data-act="dlg-close">Close</button></div>`);
  dlgEl.classList.add("pr-dlg-wide");
  const fit = () => { const box = document.getElementById("prCardView"); if (!box) return; box.style.setProperty("--pr-z", String(Math.min(1, (box.clientWidth - 2) / 540))); };
  fit(); requestAnimationFrame(fit);
}
function openInfographicDialog(im, file) {
  const url = URL.createObjectURL(im.blob);
  const canShare = !!navigator.canShare?.({ files: [file] });
  openDialog(`<h2>Infographic ready</h2><p>${esc(K().title)} · ${esc(C.periodLabel(S.kind, S.end))}. One portrait image (${im.width} × ${im.height} px) for WhatsApp.</p><div class="pr-imgstrip pr-imgone"><figure><img src="${url}" alt="${esc(K().title)} infographic for ${esc(C.periodLabel(S.kind, S.end))}"></figure></div><div class="pr-dlg-actions">${canShare ? `<button class="pr-btn pr-btn-primary" data-act2="share">Share…</button>` : ""}<button class="pr-btn${canShare ? "" : " pr-btn-primary"}" data-act2="save">Save image</button><button class="pr-btn pr-btn-ghost" data-act="dlg-close">Close</button></div>`);
  dlgEl.classList.add("pr-dlg-wide");
  const mine = dlgEl;
  mine.addEventListener("click", async (ev) => {
    const act = ev.target.closest("[data-act2]")?.dataset.act2;
    if (!act || !(await ownerPresent()) || dlgEl !== mine) return; // the finished image belongs to the same account as its report
    if (act === "save") return X.download(file, file.name);
    const ok = await X.shareFiles([file], { title: `${K().title} · ${C.periodLabel(S.kind, S.end)}` });
    if (!ok) { S.notice = { tone: "warn", text: "This device could not open the share sheet. Use Save image." }; render(); }
  });
  const obs = new MutationObserver(() => { if (dlgEl !== mine) { URL.revokeObjectURL(url); obs.disconnect(); } });
  obs.observe(host, { childList: true });
}
// Download PDF: the concise A4 management report (summary, five sections, selected schedules), or the A4 manufacturing inventory statement.
async function downloadPdf() {
  const d = exportDoc(); if (!d) return;
  if (S.kind === "wip") return wipDownload();
  if (!(await cleared())) return;
  const exportedAt = new Date(), epoch = S.epoch;
  await withExport("Building the A4 PDF", async (step) => {
    const ann = buildAnnexures(d);
    const bytes = await X.managementPdf({ doc: d, annexures: ann, onStep: step, exportedAt });
    if (epoch !== S.epoch || !(await ownerPresent())) return;
    X.download(bytes, `${X.fileStem(d)}.pdf`, "application/pdf");
    S.notice = { tone: "ok", text: "PDF created: the concise management report, with selected schedules." };
  });
  render();
}
async function wipDownload() {
  const d = exportDoc(); if (!d || !(await cleared())) return;
  const exportedAt = new Date();
  try { X.download(ST.statementPdf(d, S.docStages, { exportedAt }), `${ST.fileStem(d, S.docStages)}.pdf`, "application/pdf"); S.notice = { tone: "ok", text: "PDF created: the manufacturing inventory statement." }; render(); } catch (e) { showError(e); }
}
async function wipCsv() {
  const d = exportDoc(); if (!d || !(await cleared())) return;
  const exportedAt = new Date();
  try { X.download(ST.statementCsv(d, S.docStages, { exportedAt }), `${ST.fileStem(d, S.docStages)}.csv`, "text/csv;charset=utf-8"); S.notice = { tone: "ok", text: "CSV created: the same table, with the source figures unrounded." }; render(); } catch (e) { showError(e); }
}

const MONTHLY = (k) => k === "monthly" || k === "wip";
const PERIOD_LABEL = { daily: "Day", weekly: "Week of", monthly: "Month", wip: "Month" };
const PERIOD_TIP = { daily: "Choose the day (yesterday or earlier)", weekly: "Choose any date; the report covers that week, Monday to Sunday", monthly: "Choose the month", wip: "Choose the month of the statement" };
function periodControls() {
  const k = S.kind, max = C.defaultEnd(k), m = MONTHLY(k);
  const input = m
    ? `<input type="month" id="prDate" value="${esc(S.end.slice(0, 7))}" min="${esc(C.ARCHIVE_START.slice(0, 7))}" max="${esc(max.slice(0, 7))}" aria-label="${esc(PERIOD_TIP[k])}"${LOCK()}>`
    : `<input type="date" id="prDate" value="${esc(S.end)}" min="${esc(C.ARCHIVE_START)}" max="${esc(max)}" aria-label="${esc(PERIOD_TIP[k])}"${LOCK()}>`;
  return `<span class="sx-chip sx-chip-info sx-chip-date sx-ctl" title="${esc(PERIOD_TIP[k])}"><label class="sx-ctl-lab"><span class="sx-ctl-l">${PERIOD_LABEL[k]}</span>${input}</label></span><span class="pr-range">${esc(C.periodLabel(k, S.end))}</span>`;
}
const SV = (p) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const IC = { csv: SV('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M8 13h8M8 17h8"/>'), run: SV('<path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 4v5h-5"/>'), share: SV('<path d="M12 3v12"/><path d="m7 8 5-5 5 5"/><path d="M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/>'), pdf: SV('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M12 11v6"/><path d="m9.5 14.5 2.5 2.5 2.5-2.5"/>'), more: SV('<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>'), retry: SV('<path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 4v5h-5"/>') };
const ibtn = (cls, act, label, icon, extra = "") => `<button class="pr-btn ${cls} pr-ic" data-act="${act}" aria-label="${esc(label)}"${extra.includes("title=") ? "" : ` title="${esc(label)}"`}${extra}>${icon}<span class="pr-bl">${esc(label)}</span></button>`;
function preparedNote() { const d = doc(); return d && S.kind !== "wip" && d.generated_at ? `<span class="pr-prep">Prepared ${esc(C.fmtInstant(d.generated_at))}</span>` : ""; }
// The report on screen and the exports become ready separately; this line says which, beside the export buttons.
function exportStatus() {
  if (S.kind === "wip" || !S.doc || S.gen.state !== "ready" || !exportRight()) return "";
  if (S.qty === "loading") return `<p class="pr-xstate" role="status" data-export="preparing"><span class="pr-gen-dot" aria-hidden="true"></span>Report ready. Reading indent coverage for the exports…</p>`;
  if (S.qty === "failed") return `<p class="pr-xstate pr-xstate-warn" role="status" data-export="qualified">Indent coverage could not be read. You can export; the export says so. <button type="button" class="pr-linkbtn" data-act="qty-retry">Read again</button></p>`;
  return "";
}
function toolbar() {
  const ok = canExportNow(), why = exportWhy();
  const dis = ok ? "" : ` disabled${why ? ` title="${esc(why)}"` : ""}`;
  return `<div class="pr-toolbar" role="toolbar" aria-label="Report actions">
    <div class="pr-tl">${periodControls()}${S.kind === "wip" ? stageControls() : ""}${ibtn("pr-btn-primary", "run", "Generate Report", IC.run, S.busy || S.gen.state === "loading" ? " disabled" : "")}${preparedNote()}</div>
    <div class="pr-actions">
      ${S.kind === "wip" ? "" : ibtn("pr-btn-export", "share-image", "Share infographic", IC.share, dis)}
      ${ibtn("pr-btn-export", "pdf", "Download PDF", IC.pdf, dis)}${S.kind === "wip" ? ibtn("pr-btn-export", "csv", "Download CSV", IC.csv, dis) : ""}
    </div></div>${exportStatus()}`;
}
function body() {
  const d = doc();
  if (S.ctxError) return `<div class="pr-error" role="alert"><h2>${esc(S.ctxError.title)}</h2><p>${esc(S.ctxError.message)}</p>${S.ctxError.retry ? ibtn("", "reload", "Try again", IC.retry) : ""}</div>`;
  if (S.kind === "wip") return wipStage();
  if (!d && S.gen.state === "idle" && !S.ctx) return idleHtml();
  if (!d) return loadingHtml();
  const ctx = { live: !S.doc, loading: S.loading, diag: S.kind === "wip" ? null : S.diag, ready: { ...S.ready, cooldown: readySecs() } };
  // The annexures are built when their view is opened (and by the PDF for itself): building them with every render held a phone for seconds and kept the exports waiting.
  return `${viewBar()}<div class="pr-scroll${S.view === "report" ? "" : " ps-fit"}">${genBar()}<div class="pr-reportview" ${S.view === "report" ? "" : "hidden"}>${screenHtml(d, ctx)}</div><div class="pr-annexview${S.view === "annex" ? "" : " pr-print-only"}">${S.view === "annex" ? annexScreen(buildAnnexuresCached(d)) : ""}</div><div class="pr-notesview" ${S.view === "notes" ? "" : "hidden"}>${S.view === "notes" ? sourceNotesHtml(d) : ""}</div></div>`;
}
const LETTER = (i) => String.fromCharCode(65 + i);
const AX_PAGE = 120; // rows drawn first and added per scroll
function annexScreen(ann) {
  if (!ann.length) return `<p class="pr-note">This report has no annexures.</p>`;
  const cur = ann.find((a) => a.id === S.annex) || ann[0], idx = ann.indexOf(cur);
  const items = ann.map((a, i) => ({ act: "annex", attr: `data-id="${esc(a.id)}"`, label: `${LETTER(i)} · ${a.title}`, purpose: `${a.count.toLocaleString("en-IN")} rows`, on: a.id === cur.id }));
  const groups = []; ann.forEach((a, i) => { const g = annexGroup(a.id); let e = groups.find((x) => x[0] === g); if (!e) groups.push((e = [g, []])); e[1].push([a, i]); });
  const toc = `<nav class="ps-toc" aria-label="Contents"><h3>Contents</h3>${groups.map(([g, list]) => `<div class="ps-toc-g"><h4>${esc(g)}</h4>${list.map(([a, i]) => `<button type="button" class="ps-toc-i${a.id === cur.id ? " on" : ""}" data-act="annex" data-id="${esc(a.id)}"${a.id === cur.id ? ' aria-current="true"' : ""}><b>${LETTER(i)}</b><span class="ps-toc-t">${esc(a.title)}</span><i aria-hidden="true"></i><small>${a.count.toLocaleString("en-IN")}</small></button>`).join("")}</div>`).join("")}</nav>`;
  const shown = Math.min(AX_PAGE, cur.rows.length);
  return `<div class="ps-ax">${toc}<div class="ps-ax-sel">${dropdown("annex", "Annexure", items)}</div><section class="ps-card ps-ax-card"><header class="ps-ch"><h2>Annexure ${LETTER(idx)} · ${esc(cur.title)}</h2><span class="ps-asof" data-ax-count>${axCount(shown, cur.rows.length)}</span></header><div class="ps-cb"><p class="ps-note ps-wide">${esc(cur.note)}</p><details class="ps-drawer ps-narrow"><summary>About this annexure</summary><p class="ps-note">${esc(cur.note)}</p></details><div class="ps-tbwrap" data-annex-id="${esc(cur.id)}" data-shown="${shown}">${annexTableHtml(cur, shown)}</div></div></section></div>`;
}
const axCount = (shown, total) => (shown < total ? `${shown.toLocaleString("en-IN")} of ${total.toLocaleString("en-IN")} rows` : `${total.toLocaleString("en-IN")} rows`);
// Infinite scrolling: as the table nears its end the next rows are appended in place (no re-render, no button).
function onTableScroll(ev) {
  let w = ev.target;
  if (w instanceof Element && (w.classList.contains("pr-scroll") || (w !== host && w.contains(host)))) { const t = w.querySelector(".ps-tbwrap[data-annex-id]"); if (!t || w.scrollTop + w.clientHeight < w.scrollHeight - 400) return; w = t; }
  else if (!(w instanceof Element) || !w.classList.contains("ps-tbwrap") || !w.dataset.annexId) return;
  else if (w.scrollTop + w.clientHeight < w.scrollHeight - 300) return;
  const a = annexCache.list.find((x) => x.id === w.dataset.annexId), from = Number(w.dataset.shown);
  if (!a || from >= a.rows.length) return;
  const to = Math.min(a.rows.length, from + AX_PAGE);
  w.querySelector("tbody").insertAdjacentHTML("beforeend", annexRowsHtml(a, from, to));
  w.dataset.shown = String(to);
  const c = host.querySelector("[data-ax-count]"); if (c) c.textContent = axCount(to, a.rows.length);
}
let annexCache = { key: "", list: [] };
function buildAnnexuresCached(d) {
  const key = `${d.report_id}|${d.generated_at}|${Object.keys(d.sections || {}).length}|${Object.values(d.sections || {}).map((s) => s?.data?.rows?.length ?? 0).join(",")}`;
  if (annexCache.key !== key) annexCache = { key, list: buildAnnexures(d) };
  return annexCache.list;
}
function wipStage() {
  if (S.gen.state === "loading") return loadingHtml();
  if (S.refusal) return ST.unavailableHtml({ why: ST.refusalMessage(S.refusal.code, S.refusal.stages) }, { denied: S.refusal.code === "42501" });
  if (S.doc) return ST.statementHtml(S.doc, S.docStages);
  return idleHtml();
}
const CHEV = `<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const CHECK = `<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false"><path d="M5 12l5 5 9-10" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
// Narrow screens: the tab strips become drop-downs, the same pattern as Sales Performance.
function dropdown(id, cap, items) {
  const cur = items.find((i) => i.on) || items[0], open = S.nav === id;
  return `<div class="sx-sel pr-sel" data-sel="${id}"><button type="button" class="sx-sel-btn" data-act="nav" data-n="${id}" aria-haspopup="listbox" aria-expanded="${open}" aria-label="${esc(cap)}: ${esc(cur.label)}. Change"><span class="sx-sel-txt"><small>${esc(cap)}</small><b>${esc(cur.label)}</b></span>${CHEV}</button><div class="sx-sheet"${open ? "" : " hidden"}><ul class="sx-list" role="listbox" aria-label="${esc(cap)}">${items.map((i) => `<li role="option" class="sx-opt${i.on ? " active" : ""}" data-act="${i.act}" ${i.attr} aria-selected="${i.on}" tabindex="0"><span class="sx-opt-txt"><b>${esc(i.label)}</b><small>${esc(i.purpose)}</small></span>${i.on ? CHECK : ""}</li>`).join("")}</ul></div></div>`;
}
// Sub-tabs in the Materials Inventory pattern: captioned groups in one strip.
function subTabs() {
  const kinds = C.KIND_IDS.map((id) => `<button type="button" role="tab" class="sx-tab${S.kind === id ? " active" : ""}" data-act="kind" data-k="${id}" aria-selected="${S.kind === id}" tabindex="${S.kind === id ? "0" : "-1"}" title="${esc(C.KINDS[id].title)}">${esc(C.KINDS[id].short)}</button>`).join("");
  const kindItems = C.KIND_IDS.map((id) => ({ act: "kind", attr: `data-k="${id}"`, label: C.KINDS[id].short, purpose: IDLE_PURPOSE[id] || "", on: S.kind === id }));
  return `<div class="xs-bar pr-bar"><div class="sx-seg xs-tabs" role="tablist" aria-label="Periodic Reporting">${kinds}</div><div class="pr-sels">${dropdown("kind", "Report", kindItems)}</div></div>`;
}
// Views live inside each report, as Sales / Growth / Portfolio do inside Sales Performance.
function viewBar() {
  const d = doc();
  if (!d || S.gen.state !== "ready" || S.kind === "wip") return "";
  const items = [["report", "Report", "The summary report"], ["annex", "Annexures", "Complete detail behind the report"], ["notes", "Source notes", "How the figures were read, for reference"]];
  const tabs = items.map(([v, l, t]) => `<button type="button" role="tab" class="sx-tab${S.view === v ? " active" : ""}" id="prView-${v}" data-v="${v}" data-act="view" aria-selected="${S.view === v}" aria-controls="prStage" tabindex="${S.view === v ? 0 : -1}" title="${esc(t)}">${esc(l)}</button>`).join("");
  return `<div class="prd-bar pr-viewbar"><div class="sx-seg prd-seg pr-views" id="prViews" role="tablist" aria-label="Report views">${tabs}</div></div>`;
}
const IDLE_PURPOSE = { daily: "What happened yesterday and what needs a decision today.", weekly: "The week's movement and the priorities for the next one.", monthly: "The month against its comparisons, and the financial year so far.", wip: "The month's manufacturing inventory for Finance review: one table of work in process, finished bulk and bottled stock, as a PDF and a CSV." };
const IDLE_HOW = { daily: "Pick the day above (yesterday or earlier), then press Generate Report.", weekly: "Pick any date in the week you want, then press Generate Report. The report covers that week, Monday to Sunday.", monthly: "Pick the month above, then press Generate Report.", wip: "Pick the month, tick the stages to include (all three by default) and press Generate Report. Then download the PDF or the CSV." };
const idleHtml = () => `<div class="pr-idle"><h2>${esc(K().title)}</h2><p>${esc(IDLE_PURPOSE[S.kind] || "")}</p><p class="pr-idle-how">${esc(IDLE_HOW[S.kind] || "")}</p><p class="pr-idle-fine">Read from the live sources when you generate it; nothing is saved.</p></div>`;
function render() {
  if (!host || !root) return; // the lens was left while a read was finishing
  if (S.access.status === "loading") { root.innerHTML = `<p class="pr-boot">Loading…</p>`; return; }
  if (S.access.status === "nosession") { root.innerHTML = `<div class="pr-denied" role="alert"><h1>Periodic Management Reporting</h1><p>Your session has ended. Please sign in again.</p><button class="pr-btn" data-act="home">Close</button></div>`; return; }
  if (S.access.status !== "ok" || !hasEntry(S.access.caps)) {
    root.setAttribute("aria-busy", "false");
    root.innerHTML = `<div class="pr-denied" role="alert"><h1>Periodic Management Reporting</h1><p>${S.access.status === "denied" || (S.access.status === "ok") ? "You do not have permission to open management reporting." : "Could not verify your access. Please refresh the page or try again shortly."}</p><button class="pr-btn" data-act="home">Close</button></div>`;
    return;
  }
  root.setAttribute("aria-busy", "false");
  const focus = document.activeElement?.id;
  root.innerHTML = `<div id="prApp" class="pr-app">
    ${S.notice ? `<p class="pr-notice pr-notice-${esc(S.notice.tone)}" role="status">${esc(S.notice.text)} ${S.notice.retry ? `<button class="pr-linkbtn" data-act="run">Try again</button> ` : ""}<button class="pr-linkbtn" data-act="dismiss">Dismiss</button></p>` : ""}
    ${subTabs()}
    ${toolbar()}
    <main class="pr-stage" id="prStage">${body()}</main><div id="prOv">${overlayHtml()}</div></div>`;
  if (focus) document.getElementById(focus)?.focus?.({ preventScroll: true });
}
// Narrow screens: a table row is a one-line card; the rest of its columns open in an in-page dialog.
function openRow(tr) {
  if (!window.matchMedia("(max-width: 700px)").matches) return;
  const cells = [...tr.children], title = cells[0]?.textContent.trim() || "", rest = cells.slice(1);
  const o = document.getElementById("prOv"); if (!o) return;
  const sub = host.querySelector(".ps-ax-card h2, .ps-tbl-card h2")?.textContent || "";
  o.innerHTML = `<div class="ps-ov" data-act="ov-close"><section class="ps-dlg" role="dialog" aria-modal="true" aria-label="${esc(title)}" tabindex="-1"><header class="ps-dh"><div><h2>${esc(title)}</h2><p>${esc(sub)}</p></div><button type="button" class="pr-btn pr-ic" data-act="ov-close" data-ov-x="1" aria-label="Close" title="Close">${SV('<path d="M6 6l12 12M18 6 6 18"/>')}<span class="pr-bl">Close</span></button></header><div class="ps-db"><dl class="ps-kv">${rest.map((c) => `<div><dt>${esc(c.dataset.l || "")}</dt><dd>${esc(c.textContent.trim() || "—")}</dd></div>`).join("")}</dl></div></section></div>`;
  o.querySelector(".ps-dlg")?.focus({ preventScroll: true });
}
function overlayHtml() { if (S.diagOpen) return diagDialogHtml(); const d = doc(); return S.detail && d ? detailHtml(d, S.detail) : ""; }
function showOverlay() { const o = document.getElementById("prOv"); if (!o) return; o.innerHTML = overlayHtml(); o.querySelector(".ps-dlg")?.focus({ preventScroll: true }); }
function renderReportOnly(force = false) {
  if (!host || !root) return;
  const stage = document.getElementById("prStage");
  if (!stage) return render();
  const y = document.scrollingElement?.scrollTop || 0;
  stage.innerHTML = body();
  if (document.scrollingElement) document.scrollingElement.scrollTop = y;
}

// ---- events -------------------------------------------------------------------------------------------------------------------------------
const onClick = async (ev) => {
  const el = ev.target.closest("[data-act]");
  if (S.nav && (!el || el.dataset.act === "nav" || el.dataset.act === "kind" || el.dataset.act === "view")) { const same = el?.dataset.act === "nav" && el.dataset.n === S.nav; S.nav = null; if (!el || same) { render(); return; } }
  if (!el || el.closest(".pr-dlg-wrap")) return;
  const a = el.dataset.act;
  if (S.busy) return;
  const menu = el.closest("details.pr-menu"); if (menu) menu.open = false;
  if (a === "dismiss") { S.notice = null; render(); }
  else if (a === "nav") { S.nav = S.nav === el.dataset.n ? null : el.dataset.n; render(); }
  else if (a === "kind") { if (S.kind !== el.dataset.k) { S.kind = el.dataset.k; S.end = C.defaultEnd(S.kind); resetReport(); } }
  else if (a === "run" || a === "reload") await run();
  else if (a === "diag") { openDiag(); }
  else if (a === "ready-check") { checkReadiness(false); }
  else if (a === "ready-request") { checkReadiness(true); }
  else if (a === "annex") { S.annex = el.dataset.id; S.nav = null; render(); }
  else if (a === "view") { S.view = el.dataset.v; S.detail = null; render(); }
  else if (a === "row") { openRow(el); }
  else if (a === "detail") { S.detail = el.dataset.d; showOverlay(); }
  else if (a === "ov-close") { if (ev.target === el || ev.target.closest("[data-ov-x]")) { if (S.diagOpen) { closeDiag(); return; } S.detail = null; showOverlay(); document.querySelector(`[data-act="detail"][data-d="${el.dataset.d || ""}"]`); } }
  else if (a === "qty-retry") retryQuantities();
  else if (a === "regen") { if (S.gen.state === "loading") return; S.liveErrors = {}; generateReport(S.epoch); }
  else if (a === "share-image") shareInfographic();
  else if (a === "pdf") downloadPdf();
  else if (a === "csv") wipCsv();
};
// A new report or period starts from nothing: no read happens until Generate Report.
function resetReport() { S.epoch++; dropReport(); S.view = "report"; S.notice = null; render(); }
const onChange = (ev) => {
  if (S.busy) return;
  if (ev.target.name === "stage") { const picked = [...host.querySelectorAll('input[name="stage"]:checked')].map((x) => x.value); S.stages = ST.normalizeStages(picked) || picked; resetReport(); return; } // a changed selection never leaves a statement for other stages on screen
  if (ev.target.id === "prDate" && ev.target.value) { const v = ev.target.value; S.end = C.snapEnd(S.kind, MONTHLY(S.kind) ? C.monthEnd(`${v}-01`) : v); /* the chosen month itself: its first day would snap to the month before */ resetReport(); }
};

// ---- lifecycle ----------------------------------------------------------------------------------------------------------------------------
let readSig = ""; // signature of the last ei_capabilities read, compared only with later reads of the same source
async function refreshAccess() {
  const was = S.userId, next = await readAccess();
  if (!next) return; // replaced by a later read
  if (next.status === "nosession") { clearSensitive(); S.userId = null; S.access = next; return render(); }
  if (was !== S.userId) { S.access = next; readSig = next.caps ? capabilitySignature(next.caps) : ""; return render(); } // another account: nothing granted earlier is kept, whatever the answer
  if (next.status === "error" || next.status === "unavailable") return; // keep what was granted; the server enforces every request
  applyAccess(next);
}
// A change of rights clears what was read under the earlier ones.
function applyAccess(next) {
  const sig = capabilitySignature(next.caps);
  const had = readSig;
  S.access = next; readSig = next.caps ? sig : readSig;
  if (next.status !== "ok" || !hasEntry(next.caps)) { clearSensitive("Your access changed. Locally held report data was cleared."); return render(); }
  if (had && sig !== had) { clearSensitive("Your access changed. Data from the previous access was cleared."); render(); }
}
// The session now belongs to someone else (this window or another tab): clear at once, then read the new account's access outside the auth callback.
function onAccount(id) { if (id === S.userId) return; accountChanged(id); setTimeout(async () => { const next = await readAccess(); if (!next || !host) return; S.access = next; readSig = next.caps ? capabilitySignature(next.caps) : ""; render(); }); }
let lastCheck = Date.now();
const recheck = () => { if (S.busy || Date.now() - lastCheck < 30000) return; lastCheck = Date.now(); refreshAccess(); };
const onVisible = () => { if (document.visibilityState === "visible") recheck(); };

export function unmountPeriodicLens() {
  if (!host) return;
  disposers.splice(0).forEach((f) => { try { f(); } catch { /* ignore */ } });
  clearInterval(ticker); window.onbeforeunload = null;
  S.epoch++; dropReport(); S.view = "report"; S.notice = null; S.busy = null; // report content is not retained after leaving the lens
  document.body.classList.remove("pr-is-busy", "pr-ws-open", "pr-modal-open"); clearInterval(readyTick); readyTick = null;
  host.remove(); host = root = maskEl = null;
  window.dispatchEvent(new CustomEvent("sasv:periodic-closed"));
}
/** Mounts Periodic Reporting as an Executive Intelligence lens inside the given container (the lens panel). Nothing is read until Generate Report. */
export async function mountPeriodicLens(container) {
  unmountPeriodicLens();
  host = document.createElement("div");
  host.className = "pr-overlay pr-page pr-lens xs"; host.setAttribute("role", "region"); host.setAttribute("aria-label", "Periodic Reporting");
  host.innerHTML = `<div id="prRoot" aria-busy="true"></div><div id="prMask" class="pr-mask" hidden></div>`;
  root = host.querySelector("#prRoot"); maskEl = host.querySelector("#prMask");
  container.replaceChildren(host); document.body.classList.add("pr-ws-open"); window.dispatchEvent(new CustomEvent("sasv:periodic-opened"));
  host.addEventListener("click", onClick); host.addEventListener("change", onChange); document.addEventListener("scroll", onTableScroll, true);
  host.addEventListener("keydown", (ev) => {
    const t = ev.target.closest?.("#prViews .sx-tab");
    if (t && ["ArrowLeft", "ArrowRight", "Home", "End"].includes(ev.key)) { const all = [...host.querySelectorAll("#prViews .sx-tab")], i = all.indexOf(t); const n = all[ev.key === "Home" ? 0 : ev.key === "End" ? all.length - 1 : (i + (ev.key === "ArrowRight" ? 1 : -1) + all.length) % all.length]; ev.preventDefault(); S.view = n.dataset.v; S.detail = null; render(); document.getElementById("prView-" + S.view)?.focus(); return; } if (ev.key === "Tab") trapTab(ev); if (ev.key === "Escape" && S.diagOpen) { ev.preventDefault(); closeDiag(); } else if (ev.key === "Escape" && S.detail) { S.detail = null; showOverlay(); } });
  document.addEventListener("visibilitychange", onVisible); window.addEventListener("focus", recheck);
  const sub = supabase.auth.onAuthStateChange?.((event, session) => {
    if (event === "SIGNED_OUT") signedOut();
    else if (session?.user?.id && (S.userId || S.access.status === "nosession")) onAccount(session.user.id);
  });
  disposers.push(() => { document.removeEventListener("visibilitychange", onVisible); window.removeEventListener("focus", recheck); sub?.data?.subscription?.unsubscribe?.(); });
  const mine = host;
  S.kind = C.isKind(S.kind) ? S.kind : "daily"; S.end = C.periodProblem(S.kind, S.end) ? C.defaultEnd(S.kind) : S.end;
  S.view = "report"; S.gen = IDLE();
  render();
  const first = await readAccess();
  if (host !== mine || !first) return;
  S.access = first;
  if (S.access.status === "ok" && hasEntry(S.access.caps)) readSig = capabilitySignature(S.access.caps);
  render();
}
