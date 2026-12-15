// Periodic Management Reporting — workspace controller, mounted from the Executive Intelligence "Periodic Reporting" drawer (PWA and Electron).
// It is NOT a standalone application module: there is no page, tile or registration of its own; it opens as a full-screen overlay over EI.
// One authenticated session, six server RPCs. Live previews are reads; the formal frozen document is created only by an explicit,
// single, never-retried generation request. Publication records issue inside the application and sends nothing anywhere.
import { supabase } from "./supabaseClient.js";
import { normalizeCapabilities, capabilitiesFromResponse, capabilitySignature } from "./ei-capabilities.js?ei-r8=2";
import * as C from "./periodic-reporting-contract.js?v=20261217-pr3";
import { liveApi, ReportError } from "./periodic-reporting-api.js?v=20261217-pr3";
import { screenHtml, cardsHtml } from "./periodic-reporting-view.js?v=20261217-pr3";
import { buildAnnexures, annexSectionHtml, annexTableHtml, annexIndexHtml } from "./periodic-reporting-annex.js?v=20261217-pr3";
import { wipHtml, wipGateHtml, wipModel, wipXlsx, wipPdf } from "./periodic-reporting-wip.js?v=20261217-pr3";
import { esc, chip } from "./periodic-reporting-charts.js?v=20261217-pr3";
import * as X from "./periodic-reporting-export.js?v=20261217-pr3";

let host = null, root = null, maskEl = null; // the full-screen workspace overlay, created by openPeriodicWorkspace()
const disposers = [];
const api = liveApi(supabase);

const SECTIONS_OF_CHAPTER = {
  sales: ["sales_mtd", "sales_fytd", "sales_daily", "sales_territory", "sales_products", "sales_skus", "sales_coverage", "sales_refresh", "sales_comparison"],
  production: ["production_previous", "production_prior_year", "production_fytd", "production_prior_fytd", "production_daily", "manufacturing", "filling_packing", "production_exceptions", "production_value"],
  plan: ["plan_attainment", "pipeline"], constraints: ["material_shortages"],
  position: ["finance", "materials", "finished_goods", "procurement", "kyc", "collections", "payments", "profitability"], alerts: ["alerts"],
};
const HEADLINE = ["sales", "production_summary", "plan_attainment", "pipeline", "material_shortages"];

const S = {
  access: { status: "loading", caps: null }, userId: null, sig: "",
  kind: "daily", end: C.defaultEnd("daily"), mode: "live", tab: "report", // report | annex
  ctx: null, ctxError: null, live: {}, loading: new Set(), liveErrors: {},
  frozen: null, // { doc, meta, snapshot }
  versions: [], busy: null, notice: null, epoch: 0, annexLimit: 200, view: "report",
};
let observer = null;

// ---- persistence of issuer-held identifiers (UUIDs only, never document content) --------------------------------------------------------
const vkey = () => `sasv.periodic.v1.${S.userId}`;
const loadVersions = () => { try { S.versions = JSON.parse(localStorage.getItem(vkey()) || "[]").filter((v) => v && v.snapshot_id); } catch { S.versions = []; } };
const saveVersions = () => { try { localStorage.setItem(vkey(), JSON.stringify(S.versions.slice(0, 60))); } catch { /* storage unavailable */ } };
const rememberVersion = (doc, extra = {}) => {
  const i = S.versions.findIndex((v) => v.snapshot_id === doc.snapshot_id);
  const rec = { snapshot_id: doc.snapshot_id, kind: doc.kind, end: doc.to, report_id: doc.report_id, generated_at: doc.generated_at, published_at: doc.published_at || null, ...extra };
  if (i >= 0) S.versions[i] = { ...S.versions[i], ...rec }; else S.versions.unshift(rec);
  saveVersions();
};
function clearSensitive(reason) {
  S.epoch++; S.ctx = null; S.live = {}; S.frozen = null; S.loading = new Set(); S.liveErrors = {}; S.versions = []; S.mode = "live";
  try { if (S.userId) localStorage.removeItem(vkey()); } catch { /* ignore */ }
  S.notice = reason ? { tone: "warn", text: reason } : null;
}

// ---- access ----------------------------------------------------------------------------------------------------------------------------
async function readAccess() {
  const { data: { session } = {} } = await supabase.auth.getSession();
  if (!session) return { status: "nosession" };
  S.userId = session.user?.id || null;
  const { data, error } = await supabase.rpc("ei_capabilities");
  const r = capabilitiesFromResponse(data, error);
  return r;
}
const hasEntry = (caps) => !!caps?.entry?.view;

// ---- helpers -----------------------------------------------------------------------------------------------------------------------------
const K = (k = S.kind) => C.KINDS[k];
const doc = () => (S.mode === "frozen" && S.frozen ? S.frozen.doc : liveDoc());
function liveDoc() {
  if (!S.ctx) return null;
  const { capabilities, ...c } = S.ctx;
  return { ...c, snapshot_id: null, generation_state: "LIVE", published_at: null, sections: S.live };
}
const issuer = () => C.issuerRights(S.access.caps, S.kind);
const hardIssuerOk = () => S.access.caps?.entry?.edit === true && (S.access.caps?.specialized?.export?.view === true || S.access.caps?.specialized?.export?.edit === true);

function setBusy(b) { S.busy = b; document.body.classList.toggle("pr-is-busy", !!b); renderMask(); const r = document.getElementById("prApp"); if (r) { if (b) r.setAttribute("inert", ""); else r.removeAttribute("inert"); } }
let ticker = null;
function renderMask() {
  const b = S.busy;
  if (!b) { maskEl.hidden = true; maskEl.innerHTML = ""; clearInterval(ticker); window.onbeforeunload = null; return; }
  window.onbeforeunload = (e) => { if (b.guard) { e.preventDefault(); e.returnValue = ""; } };
  maskEl.hidden = false;
  const paint = () => {
    const secs = Math.floor((Date.now() - b.startedAt) / 1000);
    maskEl.innerHTML = `<div class="pr-mask-card" role="alertdialog" aria-modal="true" aria-labelledby="prMaskT" aria-describedby="prMaskD" aria-busy="true"><div class="pr-orbit" aria-hidden="true"><i></i><i></i><i></i></div><h2 id="prMaskT">${esc(b.title)}</h2><p class="pr-mask-sub">${esc(b.subtitle || "")}</p><p id="prMaskD" class="pr-mask-step">${esc(b.step || "")}</p><div class="pr-indet" aria-hidden="true"><i></i></div><p class="pr-mask-clock" aria-live="off">${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")} elapsed</p><p class="pr-mask-hint">${esc(b.hint || "")}</p></div>`;
  };
  paint();
  clearInterval(ticker); ticker = setInterval(paint, 1000);
}
const updateBusy = (patch) => { if (S.busy) { Object.assign(S.busy, patch); renderMask(); } };

// ---- context and live sections -------------------------------------------------------------------------------------------------------------
async function loadContext() {
  const epoch = ++S.epoch;
  S.ctx = null; S.ctxError = null; S.live = {}; S.loading = new Set(); S.liveErrors = {}; S.frozen = S.mode === "frozen" ? S.frozen : null;
  const problem = C.periodProblem(S.kind, S.end);
  if (problem) { S.ctxError = { kind: "invalid", title: "Check the period", message: problem }; render(); return; }
  render();
  try {
    const { data } = await api.context(S.kind, S.end);
    if (epoch !== S.epoch) return;
    if (data?.contract_version !== C.CONTRACT_VERSION || data.kind !== S.kind || data.to !== S.end) throw new ReportError({ kind: "schema", title: "Unexpected contract", message: "The server answered with an unknown contract version or period.", retryRead: true });
    S.ctx = data;
    const sig = capabilitySignature(normalizeCapabilities(data.capabilities));
    if (S.sig && sig !== S.sig) { clearSensitive("Your access changed. Data from the previous access was cleared."); S.ctx = data; }
    S.sig = sig; S.access.caps = normalizeCapabilities(data.capabilities);
  } catch (e) { if (epoch !== S.epoch) return; handleError(e, "ctx"); return; }
  render();
  if (S.kind === "wip") { loadSections(["wip"], epoch); return; }
  loadSections(HEADLINE.filter((k) => C.sectionKeys(S.kind).includes(k)), epoch);
}
function handleError(e, where) {
  const info = e instanceof ReportError ? e : new ReportError(C.classifyError(e), e);
  if (info.clearState) { clearSensitive(info.kind === "denied" ? "Access was refused by the server. Locally held report data was cleared." : null); readAccess().then((r) => { S.access = r; render(); }); }
  if (where === "ctx") S.ctxError = { kind: info.kind, title: info.title, message: info.message, retry: info.retryRead };
  render();
}
const queue = []; let running = 0;
function loadSections(keys, epoch) {
  let queued = false;
  for (const k of keys) { if (S.live[k] || S.loading.has(k) || S.liveErrors[k] || queue.some((q) => q.k === k)) continue; S.loading.add(k); queue.push({ k, epoch }); queued = true; }
  pump(); if (queued) schedule();
}
function pump() {
  while (running < 3 && queue.length) {
    const { k, epoch } = queue.shift();
    if (epoch !== S.epoch) { S.loading.delete(k); continue; }
    running++;
    const kind = S.kind, end = S.end;
    api.section(kind, end, k, 200, 0).then(({ data }) => {
      if (epoch !== S.epoch) return;
      if (data?.report_id !== C.reportId(kind, end) || data?.section !== k) throw new ReportError({ kind: "unknown", title: "Mismatched section", message: "A section did not match the selected report and was discarded.", retryRead: true });
      S.live[k] = data; delete S.liveErrors[k];
    }).catch((e) => {
      if (epoch !== S.epoch) return;
      const info = e instanceof ReportError ? e : new ReportError(C.classifyError(e), e);
      if (info.clearState) return handleError(info);
      S.liveErrors[k] = info;
    }).finally(() => { running--; S.loading.delete(k); if (S.kind === "wip" && k === "wip" && epoch === S.epoch) render(); else schedule(); pump(); });
  }
}
let raf = 0;
function schedule() { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; renderReportOnly(); }); }

// ---- explicit generation (version-creating, never retried) -----------------------------------------------------------------------------------
async function generate() {
  if (api.isGenerating() || S.busy) return;
  const k = K();
  const ok = await confirmDialog({ title: `Generate ${k.title}?`, body: `This freezes a new draft version of the report for ${C.periodLabel(S.kind, S.end)} on the server. Only you can read it. Nothing is sent to anyone.`, confirm: "Generate frozen version", tone: "primary" });
  if (!ok) return;
  const epoch = S.epoch;
  const typical = C.TYPICAL_GENERATION_SECONDS[S.kind];
  setBusy({ guard: true, startedAt: Date.now(), title: `Generating ${k.title}`, subtitle: C.periodLabel(S.kind, S.end), step: "The server is assembling and freezing the report.", hint: `${typical ? `Typically about ${Math.round(typical)} seconds. ` : ""}The server allows up to 30 seconds. Please keep this page open; nothing else can be started meanwhile.` });
  let snapshot, ms;
  try { ({ snapshot, ms } = await api.generate(S.kind, S.end)); }
  catch (e) { setBusy(null); return showError(e, { generation: true }); }
  const rec = { snapshot_id: snapshot, kind: S.kind, end: S.end, report_id: C.reportId(S.kind, S.end), generated_at: new Date().toISOString(), generate_ms: ms };
  S.versions.unshift(rec); saveVersions();
  await openSnapshot(snapshot, { fromGenerate: true, generateMs: ms, epoch });
}
async function openSnapshot(snapshot, { fromGenerate = false, generateMs = null } = {}) {
  const k = K();
  if (!S.busy) setBusy({ guard: true, startedAt: Date.now(), title: "Retrieving the frozen document", subtitle: C.periodLabel(S.kind, S.end), step: "Reading the manifest.", hint: "Large documents are read in server pages and checked for completeness." });
  else updateBusy({ title: "Retrieving the frozen document", step: "Reading the manifest.", hint: "Large documents are read in server pages and checked for completeness." });
  try {
    const r = await api.retrieveFrozen(snapshot, { onProgress: ({ done, total, section }) => updateBusy({ step: `Section ${done} of ${total} verified · ${C.SECTION_LABELS[section] || section}` }) });
    const d = r.doc;
    S.kind = d.kind; S.end = d.to; S.mode = "frozen";
    S.frozen = { doc: d, meta: { ...r.meta, generateMs }, snapshot };
    rememberVersion(d, generateMs ? { generate_ms: generateMs } : {});
    S.annexLimit = 200; S.view = "report";
    S.notice = { tone: "ok", text: fromGenerate ? `Frozen version created${generateMs ? ` in ${(generateMs / 1000).toFixed(1)} s` : ""} and verified: ${r.meta.calls} server reads, document fingerprint ${r.meta.fingerprint}. It is a draft until you publish it.` : `Frozen document retrieved and verified (fingerprint ${r.meta.fingerprint}).` };
  } catch (e) { setBusy(null); return showError(e, { retrieveSnapshot: snapshot }); }
  setBusy(null);
  render();
}
async function publish() {
  const f = S.frozen; if (!f || S.busy) return;
  const d = f.doc;
  const ok = await confirmDialog({ title: "Publish this report?", body: "Publication records this version as the issued report inside the application. It does not email, message or send it to anyone. Publishing again is harmless.", confirm: "Publish", tone: "primary" });
  if (!ok) return;
  setBusy({ guard: true, startedAt: Date.now(), title: "Recording publication", subtitle: d.report_id, step: "Writing the issue timestamp.", hint: "No message is sent." });
  try {
    const { data } = await api.publish(f.snapshot);
    d.published_at = typeof data === "string" ? data : String(data); d.publication_state = "PUBLISHED";
    rememberVersion(d);
    S.notice = { tone: "ok", text: `Published ${C.fmtInstant(d.published_at)}. Recorded in the application only; nothing was transmitted.` };
  } catch (e) { setBusy(null); return showError(e, {}); }
  setBusy(null); render();
}

// ---- errors / dialogs -----------------------------------------------------------------------------------------------------------------------
function showError(e, o = {}) {
  const info = e instanceof ReportError ? e : new ReportError(C.classifyError(e), e);
  if (info.clearState) { clearSensitive(null); readAccess().then((r) => { S.access = r; render(); }); }
  const extra = o.generation ? `<p class="pr-dlg-warn">${info.unknownOutcome ? "The server may or may not have created a frozen version. <b>No automatic retry was made</b> — a retry could create a second version. If you generate again, do so deliberately." : "No version was created and no retry was attempted."}</p>` : "";
  const retry = o.retrieveSnapshot ? `<button class="pr-btn" data-act="retry-open" data-id="${esc(o.retrieveSnapshot)}">Retry reading this snapshot</button>` : "";
  openDialog(`<h2>${esc(info.title)}</h2><p>${esc(info.message)}</p>${info.code ? `<p class="pr-fine">Code ${esc(info.code)}</p>` : ""}${extra}<div class="pr-dlg-actions">${retry}<button class="pr-btn pr-btn-ghost" data-act="dlg-close">Close</button></div>`, { role: "alertdialog" });
  render();
}
let dlgEl = null;
function openDialog(html, { role = "dialog" } = {}) {
  closeDialog();
  dlgEl = document.createElement("div"); dlgEl.className = "pr-dlg-wrap";
  dlgEl.innerHTML = `<div class="pr-dlg" role="${role}" aria-modal="true" tabindex="-1">${html}</div>`;
  host.appendChild(dlgEl);
  dlgEl.querySelector(".pr-dlg").focus();
  dlgEl.addEventListener("click", (ev) => { const a = ev.target.closest("[data-act]")?.dataset.act; if (a === "dlg-close") closeDialog(); if (a === "retry-open") { const id = ev.target.closest("[data-id]").dataset.id; closeDialog(); openSnapshot(id); } });
  dlgEl.addEventListener("keydown", (ev) => { if (ev.key === "Escape") closeDialog(); });
}
function closeDialog() { dlgEl?.remove(); dlgEl = null; }
function confirmDialog({ title, body, confirm, tone }) {
  return new Promise((resolve) => {
    openDialog(`<h2>${esc(title)}</h2><p>${esc(body)}</p><div class="pr-dlg-actions"><button class="pr-btn pr-btn-${tone || "primary"}" data-c="1">${esc(confirm)}</button><button class="pr-btn pr-btn-ghost" data-c="0">Cancel</button></div>`);
    dlgEl.addEventListener("click", (ev) => { const b = ev.target.closest("[data-c]"); if (b) { closeDialog(); resolve(b.dataset.c === "1"); } });
    dlgEl.addEventListener("keydown", (ev) => { if (ev.key === "Escape") resolve(false); });
  });
}

// ---- exports ------------------------------------------------------------------------------------------------------------------------------
function ensureFrozenForExport() {
  const f = S.frozen;
  if (!f || S.mode !== "frozen") { S.notice = { tone: "warn", text: "Exports are produced from a frozen, verified document. Generate one first so every row is complete." }; render(); return null; }
  return f.doc;
}
async function withExport(title, fn) {
  if (S.busy) return;
  setBusy({ guard: true, startedAt: Date.now(), title, subtitle: K().title, step: "Preparing…", hint: "This runs on your device. Nothing is sent to a server." });
  try { await fn((step) => updateBusy({ step })); } catch (e) { setBusy(null); return showError(Object.assign(e instanceof Error ? e : new Error(String(e)), { code: e?.code }), {}); }
  setBusy(null);
}
async function exportCards() {
  const d = ensureFrozenForExport(); if (!d) return;
  let fallback = null;
  await withExport("Creating mobile report images", async (step) => {
    const cards = cardsHtml(d, {});
    step("Checking this browser can create images");
    if (!(await X.rasterWorks())) { fallback = "This browser cannot turn report pages into image files (common on iPhone and iPad)."; return; }
    let imgs;
    try { imgs = await X.cardImages(cards, { onProgress: ({ done, total }) => step(`Image ${done} of ${total}`) }); }
    catch (e) { if (e instanceof X.RasterUnavailable) { fallback = e.message; return; } throw e; }
    const files = imgs.map((im, i) => new File([im.blob], `${X.fileStem(d)}-${String(i + 1).padStart(2, "0")}-${im.id}.png`, { type: "image/png" }));
    S.images = imgs;
    setBusy(null);
    openImagesDialog(imgs, files, d);
  });
  if (fallback) openCardViewer(d, fallback);
}
// Reliable fallback where image files cannot be produced: the same portrait cards, shown natively at phone width, to screenshot and share.
function openCardViewer(d, why) {
  const cards = cardsHtml(d, {});
  openDialog(`<h2>Report cards for screenshots</h2><p>${esc(why || "")} Here are the same portrait cards, ready to screenshot: on iPhone press <b>Side + Volume Up</b>, on Android <b>Power + Volume Down</b>, then share each screenshot into WhatsApp. The A4 PDF export is also available from the Export menu.</p><div class="pr-cardview" id="prCardView">${cards.map((c, i) => `<figure class="pr-cardview-i"><figcaption>${i + 1} of ${cards.length} · ${esc(c.title)}</figcaption><div class="pr-cardview-fit">${c.html}</div></figure>`).join("")}</div><div class="pr-dlg-actions"><button class="pr-btn pr-btn-ghost" data-act="dlg-close">Close</button></div>`);
  dlgEl.classList.add("pr-dlg-wide");
  const fit = () => { const box = document.getElementById("prCardView"); if (!box) return; const z = Math.min(1, (box.clientWidth - 2) / 540); box.style.setProperty("--pr-z", String(z)); };
  fit(); requestAnimationFrame(fit);
}
function openImagesDialog(imgs, files, d) {
  const urls = imgs.map((im) => URL.createObjectURL(im.blob));
  openDialog(`<h2>Mobile report images</h2><p>${imgs.length} portrait images (${imgs[0].width} px wide) in reading order. Share them one by one into WhatsApp, or save them. <button class="pr-linkbtn" data-act2="viewer">Screenshot view</button></p><div class="pr-imgstrip">${imgs.map((im, i) => `<figure><img src="${urls[i]}" alt="${esc(im.title)} — card ${i + 1} of ${imgs.length}" loading="lazy"><figcaption>${i + 1}. ${esc(im.title)} <a href="${urls[i]}" download="${esc(files[i].name)}">Save</a></figcaption></figure>`).join("")}</div><div class="pr-dlg-actions"><button class="pr-btn" data-act2="share">Share images…</button><button class="pr-btn pr-btn-ghost" data-act2="zip">Download all (zip)</button><button class="pr-btn pr-btn-ghost" data-act="dlg-close">Close</button></div>`);
  dlgEl.classList.add("pr-dlg-wide");
  dlgEl.addEventListener("click", async (ev) => {
    const a = ev.target.closest("[data-act2]")?.dataset.act2;
    if (a === "share") { const ok = await X.shareFiles(files, { title: `${K().title} · ${C.periodLabel(S.kind, S.end)}` }); if (!ok) S.notice = { tone: "warn", text: "This browser cannot open the share sheet for images. Use Save or Download all." }, render(); }
    if (a === "viewer") { closeDialog(); openCardViewer(d, "Showing the cards for screenshots."); }
    if (a === "zip") X.download(await X.zipImages(imgs, X.fileStem(d)), `${X.fileStem(d)}-images.zip`, "application/zip");
  });
}
const PDF_PARTS = {
  executive: { label: "executive report", suffix: "executive", title: "Building the executive report PDF" },
  annexures: { label: "detailed annexures", suffix: "annexures", title: "Building the annexures PDF" },
  complete: { label: "complete document", suffix: "complete", title: "Building the complete A4 PDF" },
};
async function exportPdf(part = "complete") {
  const d = ensureFrozenForExport(); if (!d) return;
  const P = PDF_PARTS[part];
  await withExport(P.title, async (step) => {
    const ann = part === "executive" ? [] : buildAnnexures(d);
    const execHtml = part === "annexures" ? "" : screenHtml(d, { a4: true });
    const bytes = await X.managementPdf({ doc: d, execHtml, annexures: ann, onStep: step, part });
    X.download(bytes, `${X.fileStem(d)}-${P.suffix}.pdf`, "application/pdf");
    const rows = ann.reduce((a, x) => a + x.count, 0).toLocaleString("en-IN");
    S.notice = { tone: "ok", text: part === "executive" ? "PDF created: executive report only (no annexures)." : part === "annexures" ? `PDF created: ${ann.length} annexures with every row (${rows} rows).` : `PDF created: executive report plus ${ann.length} annexures with every row (${rows} annexure rows).` };
  });
  render();
}
function printReport(mode = "executive") { // executive | annexures | complete
  const d = ensureFrozenForExport(); if (!d) return;
  document.body.classList.toggle("pr-print-annex", mode !== "executive");
  document.body.classList.toggle("pr-print-annex-only", mode === "annexures");
  S.printAll = mode !== "executive"; renderReportOnly(true);
  X.printWith({ title: `${X.fileStem(d)}${mode === "executive" ? "-executive" : mode === "annexures" ? "-annexures" : "-complete"}`, header: `${d.report_id} · ${d.publication_state === "PUBLISHED" ? "Published" : "Draft"}`, wip: false });
}
function wipDownload(kind) {
  const d = ensureFrozenForExport(); if (!d) return;
  const stem = `SASV-WIP-${d.to}`;
  try {
    if (kind === "xlsx") X.download(wipXlsx(d), `${stem}.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    if (kind === "pdf") X.download(wipPdf(d), `${stem}.pdf`, "application/pdf");
    if (kind === "print") X.printWith({ title: stem, landscape: true, header: `${d.report_id}`, wip: true });
  } catch (e) { showError(e); }
}

// ---- rendering ----------------------------------------------------------------------------------------------------------------------------
function periodControls() {
  const k = S.kind, ends = C.recentEnds(k, 14);
  const opts = ends.map((e) => `<option value="${e}"${e === S.end ? " selected" : ""}>${esc(C.periodLabel(k, e))}</option>`).join("");
  const custom = ends.includes(S.end) ? "" : `<option value="${S.end}" selected>${esc(C.periodLabel(k, S.end))}</option>`;
  return `<div class="pr-field"><label for="prPeriod">Period</label><select id="prPeriod">${custom}${opts}</select></div><div class="pr-field pr-field-date"><label for="prArchive">Archive date</label><input id="prArchive" type="date" min="${C.ARCHIVE_START}" max="${C.defaultEnd(k)}" value="${esc(S.end)}" aria-describedby="prArchiveH"><small id="prArchiveH">${k === "weekly" ? "Snaps to the week’s Sunday" : k === "daily" ? "Yesterday or earlier" : "Snaps to a month end"}</small></div>`;
}
function versionsFor() { return S.versions.filter((v) => v.kind === S.kind && v.end === S.end); }
function toolbar() {
  const d = doc(), frozen = S.mode === "frozen" && S.frozen;
  const iss = issuer(), hard = hardIssuerOk();
  const wipBlocked = S.kind === "wip" && !(S.live.wip?.status === "CERTIFIED");
  const canGen = !!S.ctx && hard && !wipBlocked;
  const genWhy = !S.ctx ? "" : !hard ? `Needs ${iss.missing.slice(0, 2).join(" and ") || "issuing rights"}` : wipBlocked ? "Server gate: no approved WIP close" : "";
  const vs = versionsFor();
  return `<div class="pr-toolbar" role="toolbar" aria-label="Report actions">
    <div class="pr-seg" role="tablist" aria-label="View">${["live", "frozen"].map((m) => `<button role="tab" aria-selected="${S.mode === m}" data-act="mode" data-m="${m}"${m === "frozen" && !frozen && !vs.length ? " disabled" : ""}>${m === "live" ? "Live preview" : "Frozen document"}</button>`).join("")}</div>
    <div class="pr-actions">
      <button class="pr-btn pr-btn-primary" data-act="generate"${canGen && !S.busy ? "" : " disabled"} title="${esc(genWhy)}">Generate frozen version</button>
      <button class="pr-btn" data-act="publish"${frozen && !d?.published_at && hard ? "" : " disabled"}>${frozen && d?.published_at ? "Published ✓" : "Publish"}</button>
      <details class="pr-menu"><summary class="pr-btn"${frozen ? "" : ' aria-disabled="true"'}>Export ▾</summary><div class="pr-menu-list" role="menu">${S.kind === "wip" ? `<button role="menuitem" data-act="wip-xlsx">Spreadsheet (.xlsx)</button><button role="menuitem" data-act="wip-pdf">PDF file</button><button role="menuitem" data-act="wip-print">Print / save as PDF</button>` : `<p class="pr-menu-h" role="presentation">Executive report</p><button role="menuitem" data-act="cards">Mobile images (WhatsApp)</button><button role="menuitem" data-act="pdf-exec">A4 PDF · executive report</button><button role="menuitem" data-act="print-exec">Print · executive report</button><p class="pr-menu-h" role="presentation">Detailed annexures</p><button role="menuitem" data-act="pdf-annex">A4 PDF · annexures only</button><button role="menuitem" data-act="print-annex">Print · annexures only</button><p class="pr-menu-h" role="presentation">Complete document</p><button role="menuitem" data-act="pdf-all">A4 PDF · executive + annexures</button><button role="menuitem" data-act="print-all">Print · executive + annexures</button>`}</div></details>
    </div></div>${genWhy && S.ctx && S.mode === "live" ? `<p class="pr-hint">${esc(genWhy)}.</p>` : ""}${!frozen && !S.busy ? `<p class="pr-hint pr-hint-soft">Exports use a frozen document so every row is complete.</p>` : ""}`;
}
function versionList() {
  const vs = versionsFor();
  return `<details class="pr-vers"${vs.length ? "" : " hidden"}><summary>Your frozen versions for this period (${vs.length})</summary><ul>${vs.map((v) => `<li><button class="pr-linkbtn" data-act="open" data-id="${esc(v.snapshot_id)}">${esc(C.fmtInstant(v.generated_at))}</button> ${v.published_at ? chip("Published", "certified") : chip("Draft", "provisional")}<code>${esc(v.snapshot_id.slice(0, 8))}…</code></li>`).join("")}</ul></details>
  <details class="pr-open"><summary>Open a version by its ID</summary><form data-form="open"><label for="prSnap" class="pr-sr">Snapshot ID</label><input id="prSnap" inputmode="latin" autocomplete="off" spellcheck="false" placeholder="00000000-0000-0000-0000-000000000000" pattern="[0-9a-fA-F-]{36}"><button class="pr-btn">Open</button></form><p class="pr-fine">Snapshots are readable only by the account that generated them.</p></details>`;
}
function body() {
  const d = doc();
  if (S.ctxError) return `<div class="pr-error" role="alert"><h2>${esc(S.ctxError.title)}</h2><p>${esc(S.ctxError.message)}</p>${S.ctxError.retry ? `<button class="pr-btn" data-act="reload">Try again</button>` : ""}</div>`;
  if (!d) return `<div class="pr-skel-doc" aria-busy="true"><i></i><i></i><i></i><i></i></div>`;
  if (S.kind === "wip") return wipBody(d);
  const ctx = { live: S.mode === "live", loading: S.loading };
  const ann = buildAnnexuresCached(d);
  const tabs = `<div class="pr-seg pr-seg-sub" role="tablist"><button role="tab" aria-selected="${S.view === "report"}" data-act="view" data-v="report">Report</button><button role="tab" aria-selected="${S.view === "annex"}" data-act="view" data-v="annex">Annexures${ann.length ? ` (${ann.length})` : ""}</button></div>`;
  const annexHtml = `<div class="pr-annexes"><p class="pr-note">Complete detail behind the report. ${S.mode === "live" ? "Live preview rows are those loaded so far; the frozen document is complete." : "Every row of the frozen document is included in the PDF and print copies."}</p>${annexIndexHtml(ann)}${ann.map((a) => annexSectionHtml(a, S.printAll ? Infinity : S.annexLimit)).join("")}</div>`;
  return `${tabs}<div class="pr-reportview" ${S.view === "report" ? "" : "hidden"}>${screenHtml(d, ctx)}</div><div class="pr-annexview${S.view === "annex" ? "" : " pr-print-only"}" ${S.view === "annex" ? "" : ""}>${S.view === "annex" || S.mode === "frozen" ? annexHtml : ""}</div>`;
}
let annexCache = { key: "", list: [] };
function buildAnnexuresCached(d) {
  const key = `${d.snapshot_id}|${d.report_id}|${Object.keys(S.live).length}|${S.mode}|${Object.values(d.sections || {}).map((s) => s?.data?.rows?.length ?? 0).join(",")}`;
  if (annexCache.key !== key) annexCache = { key, list: buildAnnexures(d) };
  return annexCache.list;
}
function wipBody(d) {
  const sec = d.sections?.wip;
  if (S.mode === "live" || !S.frozen) {
    if (!sec) return `<div class="pr-skel-doc" aria-busy="true"><i></i><i></i><i></i></div>`;
    if (sec.status === "CERTIFIED") return `<div class="pw-ready"><p>${chip("Certified", "certified")} The server reports an approved, reconciled close for ${esc(C.periodLabel("wip", d.to))}. Generate a frozen version to review, publish and export it.</p></div>`;
    const diag = sec.status === "PARTIAL" && sec.data ? `<details class="pw-diag-wrap"><summary>Diagnostic detail (not certified)</summary><div class="pw-diag-body">${wipHtml({ ...d, sections: { wip: sec } }, { diagnostic: true })}</div></details>` : "";
    return wipGateHtml(sec) + diag;
  }
  return `<div class="pw-actions-note">${d.sections.wip.status === "CERTIFIED" ? "" : wipGateHtml(d.sections.wip, { live: false })}</div>${wipHtml(d)}`;
}
function render() {
  if (S.access.status === "loading") { root.innerHTML = `<p class="pr-boot">Loading…</p>`; return; }
  if (S.access.status === "nosession") { root.innerHTML = `<div class="pr-denied" role="alert"><h1>Periodic Management Reporting</h1><p>Your session has ended. Please sign in again.</p><button class="pr-btn" data-act="home">Close</button></div>`; return; }
  if (S.access.status !== "ok" || !hasEntry(S.access.caps)) {
    root.setAttribute("aria-busy", "false");
    root.innerHTML = `<div class="pr-denied" role="alert"><h1>Periodic Management Reporting</h1><p>${S.access.status === "denied" || (S.access.status === "ok") ? "You do not have permission to open management reporting." : "Could not verify your access. Please refresh the page or try again shortly."}</p><button class="pr-btn" data-act="home">Close</button></div>`;
    return;
  }
  root.setAttribute("aria-busy", "false");
  const focus = document.activeElement?.id;
  root.innerHTML = `<div id="prApp" class="pr-app"><header class="pr-top"><button class="pr-btn pr-btn-ghost pr-home" data-act="home" aria-label="Close and return to Executive Intelligence">✕ Close</button><div class="pr-top-t"><span class="pr-top-k">SASV · Production</span><h1>Periodic Management Reporting</h1></div>${acceptanceEnabled() ? `<button class="pr-btn pr-btn-ghost" data-act="acceptance" title="Acceptance self-check (engineering)">Acceptance check</button>` : ""}</header>
    ${S.notice ? `<p class="pr-notice pr-notice-${esc(S.notice.tone)}" role="status">${esc(S.notice.text)} <button class="pr-linkbtn" data-act="dismiss">Dismiss</button></p>` : ""}
    <nav class="pr-kinds" role="tablist" aria-label="Report">${C.KIND_IDS.map((id) => `<button role="tab" aria-selected="${S.kind === id}" data-act="kind" data-k="${id}" class="pr-kind pr-kind-${id}"><span class="pr-kind-c">${esc(C.KINDS[id].cadence)}</span><b>${esc(C.KINDS[id].short)}</b><small>${id === "wip" ? "Finance · formal" : C.KINDS[id].title}</small></button>`).join("")}</nav>
    <div class="pr-controls">${periodControls()}<div class="pr-ctx-id">${S.ctx ? `<span>${esc(S.ctx.report_id)}</span><span>${esc(C.fmtDate(S.ctx.from))} – ${esc(C.fmtDate(S.ctx.to))} · IST</span>` : ""}</div></div>
    ${toolbar()}${versionList()}
    <main class="pr-stage" id="prStage">${body()}</main></div>`;
  if (focus) document.getElementById(focus)?.focus?.({ preventScroll: true });
  observeChapters();
}
function renderReportOnly(force = false) {
  const stage = document.getElementById("prStage");
  if (!stage) return render();
  const y = host.scrollTop;
  stage.innerHTML = body();
  host.scrollTop = y;
  observeChapters();
  if (force) return;
}
function observeChapters() {
  observer?.disconnect();
  if (S.mode !== "live" || S.kind === "wip" || !S.ctx || typeof IntersectionObserver === "undefined") return;
  observer = new IntersectionObserver((entries) => {
    for (const en of entries) if (en.isIntersecting) { const id = en.target.dataset.chapter; const keys = (SECTIONS_OF_CHAPTER[id] || []).filter((k) => C.sectionKeys(S.kind).includes(k)); if (keys.length) { observer.unobserve(en.target); loadSections(keys, S.epoch); } }
  }, { rootMargin: "400px 0px" });
  document.querySelectorAll(".pr-chapter[data-chapter]").forEach((el) => observer.observe(el));
}

// ---- events -------------------------------------------------------------------------------------------------------------------------------
const onClick = async (ev) => {
  const el = ev.target.closest("[data-act]"); if (!el || el.closest(".pr-dlg-wrap")) return;
  const a = el.dataset.act;
  if (S.busy) return;
  const menu = el.closest("details.pr-menu"); if (menu) menu.open = false;
  if (a === "home") closeWorkspace();
  else if (a === "dismiss") { S.notice = null; render(); }
  else if (a === "kind") { if (S.kind !== el.dataset.k) { S.kind = el.dataset.k; S.end = C.defaultEnd(S.kind); S.mode = "live"; S.frozen = null; S.view = "report"; S.notice = null; await loadContext(); } }
  else if (a === "mode") { if (el.dataset.m === "frozen") { const v = versionsFor()[0]; if (S.frozen && S.frozen.doc.to === S.end && S.frozen.doc.kind === S.kind) { S.mode = "frozen"; render(); } else if (v) openSnapshot(v.snapshot_id); } else { S.mode = "live"; render(); } }
  else if (a === "view") { S.view = el.dataset.v; renderReportOnly(); document.querySelectorAll(".pr-seg-sub [role=tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.v === S.view))); }
  else if (a === "generate") generate();
  else if (a === "publish") publish();
  else if (a === "open") openSnapshot(el.dataset.id);
  else if (a === "reload") loadContext();
  else if (a === "cards") exportCards();
  else if (a === "pdf-exec") exportPdf("executive");
  else if (a === "pdf-annex") exportPdf("annexures");
  else if (a === "pdf-all") exportPdf("complete");
  else if (a === "print-exec") printReport("executive");
  else if (a === "print-annex") printReport("annexures");
  else if (a === "print-all") printReport("complete");
  else if (a === "wip-xlsx") wipDownload("xlsx");
  else if (a === "wip-pdf") wipDownload("pdf");
  else if (a === "wip-print") wipDownload("print");
  else if (a === "acceptance") openAcceptance();
  const more = ev.target.closest("[data-annex-more]");
  if (more) { S.annexLimit = Infinity; renderReportOnly(); }
};
const onChange = (ev) => {
  if (S.busy) return;
  if (ev.target.id === "prPeriod") { S.end = ev.target.value; S.mode = "live"; S.frozen = null; S.view = "report"; loadContext(); }
  if (ev.target.id === "prArchive") { S.end = C.snapEnd(S.kind, ev.target.value); S.mode = "live"; S.frozen = null; loadContext(); }
};
const onSubmit = (ev) => {
  const f = ev.target.closest("[data-form=open]"); if (!f) return;
  ev.preventDefault();
  const id = f.querySelector("input").value.trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) { S.notice = { tone: "warn", text: "That is not a snapshot ID." }; return render(); }
  openSnapshot(id);
};
const onAfterPrint = () => { if (S.printAll) { S.printAll = false; document.body.classList.remove("pr-print-annex", "pr-print-annex-only"); renderReportOnly(); } };

// Acceptance self-check: an engineering tool, NOT part of the production interface. It is offered (and its code loaded) only when the page is
// opened with ?periodic_acceptance=1 and the person is an issuer; ordinary users never see or load it.
const acceptanceEnabled = () => { try { return new URLSearchParams(location.search).get("periodic_acceptance") === "1" && hardIssuerOk(); } catch { return false; } };
async function openAcceptance() {
  if (!acceptanceEnabled()) return;
  const { mountAcceptance } = await import("./periodic-reporting-acceptance.js?v=20261217-pr3");
  openDialog(`<div id="prAcc"></div>`);
  dlgEl.classList.add("pr-dlg-wide");
  mountAcceptance(document.getElementById("prAcc"), { api, supabase, C, getCaps: () => S.access.caps, onClose: closeDialog, remember: (rec) => { S.versions.unshift(rec); saveVersions(); } });
}

// ---- lifecycle ----------------------------------------------------------------------------------------------------------------------------
async function refreshAccess() {
  const next = await readAccess();
  if (next.status === "nosession") { clearSensitive(); return render(); }
  if (next.status === "error" || next.status === "unavailable") return; // keep what was granted; the server enforces every request
  const sig = capabilitySignature(next.caps);
  const had = S.access.caps ? capabilitySignature(S.access.caps) : "";
  S.access = next;
  if (next.status !== "ok" || !hasEntry(next.caps)) { clearSensitive("Your access changed. Locally held report data was cleared."); return render(); }
  if (had && sig !== had) { clearSensitive("Your access changed. Data from the previous access was cleared."); S.sig = sig; await loadContext(); }
}
let lastCheck = Date.now();
const recheck = () => { if (S.busy || Date.now() - lastCheck < 30000) return; lastCheck = Date.now(); refreshAccess(); };
const onVisible = () => { if (document.visibilityState === "visible") recheck(); };

// ---- mounting: a full-screen overlay over Executive Intelligence ------------------------------------------------------------------------------
export function isWorkspaceOpen() { return !!host; }
export function closeWorkspace() {
  if (!host || S.busy) return;
  disposers.splice(0).forEach((f) => { try { f(); } catch { /* ignore */ } });
  clearInterval(ticker); window.onbeforeunload = null;
  S.epoch++; S.live = {}; S.loading = new Set(); S.liveErrors = {}; S.frozen = null; S.ctx = null; S.mode = "live"; S.view = "report"; S.notice = null; // report content is not retained after closing
  document.body.classList.remove("pr-is-busy", "pr-ws-open");
  const back = host.__return; host.remove(); host = root = maskEl = null;
  document.querySelectorAll("[data-pr-inert]").forEach((el) => { el.inert = false; el.removeAttribute("data-pr-inert"); });
  window.dispatchEvent(new CustomEvent("sasv:periodic-closed"));
  back?.isConnected && back.focus?.({ preventScroll: true });
}
/** Opens the workspace. opts: { kind, end, generate } — "generate" asks for the normal confirm-then-generate flow once the period is loaded. */
export async function openPeriodicWorkspace(opts = {}) {
  if (host) return;
  host = document.createElement("div");
  host.className = "pr-overlay pr-page"; host.setAttribute("role", "dialog"); host.setAttribute("aria-modal", "true"); host.setAttribute("aria-label", "Periodic Management Reporting"); host.tabIndex = -1;
  host.innerHTML = `<div id="prRoot" aria-busy="true"></div><div id="prMask" class="pr-mask" hidden></div>`;
  host.__return = opts.returnTo || document.activeElement;
  root = host.querySelector("#prRoot"); maskEl = host.querySelector("#prMask");
  [...document.body.children].forEach((el) => { if (!el.hasAttribute("inert")) { el.inert = true; el.setAttribute("data-pr-inert", ""); } });
  document.body.appendChild(host); document.body.classList.add("pr-ws-open");
  host.addEventListener("click", onClick); host.addEventListener("change", onChange); host.addEventListener("submit", onSubmit);
  host.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && !S.busy && !dlgEl) closeWorkspace(); });
  window.addEventListener("afterprint", onAfterPrint); document.addEventListener("visibilitychange", onVisible); window.addEventListener("focus", recheck);
  const sub = supabase.auth.onAuthStateChange?.((event) => { if (event === "SIGNED_OUT") { clearSensitive(); S.busy = null; closeWorkspace(); } });
  disposers.push(() => { window.removeEventListener("afterprint", onAfterPrint); document.removeEventListener("visibilitychange", onVisible); window.removeEventListener("focus", recheck); sub?.data?.subscription?.unsubscribe?.(); });
  host.focus({ preventScroll: true });
  const mine = host;
  S.access = await readAccess();
  if (host !== mine) return;
  if (S.access.status === "ok" && hasEntry(S.access.caps)) {
    loadVersions();
    if (C.isKind(opts.kind)) { S.kind = opts.kind; S.end = C.defaultEnd(S.kind); }
    if (opts.end && !C.periodProblem(S.kind, opts.end)) S.end = opts.end;
    S.mode = "live"; S.view = "report";
    render();
    await loadContext();
    if (host !== mine) return;
    if (opts.snapshot && /^[0-9a-f-]{36}$/i.test(opts.snapshot)) return openSnapshot(opts.snapshot);
    if (opts.generate) await generateWhenReady(mine);
  } else render();
}
async function generateWhenReady(mine) {
  if (S.kind === "wip") for (let i = 0; i < 60 && host === mine && !S.live.wip && !S.liveErrors.wip; i++) await new Promise((r) => setTimeout(r, 250));
  if (host !== mine || !S.ctx) return;
  const gated = S.kind === "wip" && S.live.wip?.status !== "CERTIFIED";
  if (!hardIssuerOk() || gated) { S.notice = { tone: "warn", text: gated ? "The WIP Statement can be generated only after the server reports an approved, reconciled close." : "Generating a frozen version needs issuing rights." }; return render(); }
  generate();
}
