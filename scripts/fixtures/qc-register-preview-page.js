/**
 * FIXTURE PREVIEW of the Documents tab's stability report card TOGETHER WITH the QC Register. Same screen code as production
 * (eaushadhi-documents-ui.js / eaushadhi-qc-register-ui.js / eaushadhi-qc-register.js / eaushadhi-documents.js), nothing re-implemented here,
 * driven by the same mock server the contract tests use (qc-register-fake-server.mjs). The data below is invented and says nothing about any real product.
 * Nothing here can reach Supabase, the network or the e-Aushadhi portal: fetch, XMLHttpRequest, WebSocket and sendBeacon are replaced by refusals and the
 * page declares a content-security-policy that forbids connections.
 */
import { fakeServer, OPTIONS } from "./qc-register-fake-server.mjs";
import { createQcRegisterApi } from "./eaushadhi-qc-register.js";
import { createQcRegisterUi } from "./eaushadhi-qc-register-ui.js";
import { createStabilityReportUi } from "./eaushadhi-documents-ui.js";

const blocked = () => { throw new Error("Fixture preview: network access is disabled."); };
try { window.fetch = async () => blocked(); window.XMLHttpRequest = function () { blocked(); }; window.WebSocket = function () { blocked(); }; navigator.sendBeacon = () => blocked(); } catch { /* read-only environment: the CSP still forbids connections */ }

const DB = "OPERATOR_REVIEWED_CROSS_SECTIONAL_MANUFACTURING_SPAN";
const study = (term, extra = {}) => ({ testing_protocol_term_id: String(term), study_start_date: "2020-01-01", study_end_date: "2020-04-01", report_date: "2020-04-15", date_basis: DB,
  shelf_life_months: "36", batches: [{ batch_no: "FIXTURE-B1" }, { batch_no: "FIXTURE-B2" }], quality_control_mode: "IN", portal_laboratory_candidate: "Fixture Laboratory A", ...extra });
const NA = { testing_protocol_term_id: "9" };
const PRODUCTS = [
  { id: 901, klass: "CLASSICAL", label: "Fixture 901 · Classical · one verified N/A study", seed: [{ payload: NA, status: "VERIFIED", designated: true }] },
  { id: 902, klass: "CLASSICAL", label: "Fixture 902 · Classical · N/A study plus a verified stability study", seed: [{ payload: NA, status: "REVIEW_REQUIRED", designated: true }, { payload: study(1), status: "VERIFIED", report: "VERIFIED_BYTES" }] },
  { id: 903, klass: "PROPRIETARY", label: "Fixture 903 · Proprietary · report uploaded, not yet checked", seed: [{ payload: study(1), status: "REVIEW_REQUIRED", report: "REGISTERED_UNVERIFIED", designated: true }, { payload: study(1, { shelf_life_months: "24" }), status: "VERIFIED", report: "VERIFIED_BYTES" }] },
  { id: 904, klass: "PROPRIETARY", label: "Fixture 904 · Proprietary · failed check, unfinished upload, no report", seed: [{ payload: study(1), status: "REVIEW_REQUIRED", report: "BYTES_MISMATCH", designated: true }, { payload: study(4, { other_testing_protocol_text: "Fixture protocol" }), status: "REVIEW_REQUIRED", report: "RESERVED" }, { payload: study(1), status: "REVIEW_REQUIRED" }] },
  { id: 905, klass: "PROPRIETARY", label: "Fixture 905 · Proprietary · nothing entered yet", seed: [] },
];
const cfg = { labsFail: false, labsEmpty: false, frozen: false, reportState: null, canCheck: null };
let servers; let nextCheckPasses = true; let canWriteNow = true; let current = PRODUCTS[0].id;
const build = () => { servers = Object.fromEntries(PRODUCTS.map((p) => [p.id, fakeServer({ klass: p.klass, cfg, idPrefix: `s${p.id}-`, seed: structuredClone(p.seed) })])); };
build();
const owner = (args) => servers[args?.p_product_id] || servers[/s(\d+)-/.exec(String(args?.p_preparation_id || args?.p_reservation_id || ""))?.[1]] || servers[current];
const rpc = (name, args) => owner(args).rpc(name, args);
const invokeFunction = async (_name, body) => {
  const s = owner({ p_reservation_id: body.reservation_id });
  s.checkReport(body.reservation_id, nextCheckPasses);
  return { data: nextCheckPasses ? { ok: true, integrity_status: "VERIFIED_BYTES", reasons: [] } : { ok: true, integrity_status: "BYTES_MISMATCH", reasons: ["SHA256_MISMATCH"] } };
};
const api = createQcRegisterApi({ rpc, invokeFunction, storage: { upload: async () => ({ id: "fixture-object" }), remove: async () => {} }, sha256: async () => "a".repeat(64) });

const $ = (id) => document.getElementById(id);
const toast = (m, kind) => { const el = document.createElement("div"); el.className = `fx-toast fx-${kind || "info"}`; el.textContent = m; $("fxToasts").append(el); setTimeout(() => el.remove(), 6000); };
const confirmDiscard = () => new Promise((resolve) => {
  const d = $("fxConfirm"); d.hidden = false;
  const done = (v) => { d.hidden = true; resolve(v); };
  $("fxKeep").onclick = () => done(false); $("fxDiscard").onclick = () => done(true);
});
// The two screens share ONE source of truth: the document state the (mock) server returns. The Documents card collects the report; the QC Register
// only shows its state and links to the Documents tab, exactly as in the application.
const docCtx = { mode: "canonical", state: null, productId: null };
let tab = "docs";
const showTab = async (name) => {
  tab = name;
  $("panelDocs").hidden = name !== "docs"; $("tab-qc").hidden = name !== "qc";
  $("fxTabDocs").setAttribute("aria-selected", String(name === "docs")); $("fxTabQc").setAttribute("aria-selected", String(name === "qc"));
  if (name === "docs") await refreshDocs(); else await ui.reload();
};
const docUi = createStabilityReportUi({
  api: api.docs, host: () => $("stabilityReportHost"), canWrite: () => canWriteNow, toast,
  getContext: () => docCtx,
  onChanged: async () => { await refreshDocs(); },
  onOpenQcRegister: () => showTab("qc"),
});
async function refreshDocs() {
  docCtx.productId = current;
  try { docCtx.state = await api.docs.readState(current); docCtx.mode = "canonical"; } catch { docCtx.mode = "unavailable"; }
  const p = PRODUCTS.find((x) => x.id === current);
  $("fxHeading").textContent = `Product ${current} \u00b7 ${p.klass === "CLASSICAL" ? "Classical" : "Proprietary"}`;
  docUi.mount(current);
}
const ui = createQcRegisterUi({ api, host: () => $("tab-qc"), canWrite: () => canWriteNow, toast, confirmDiscard, onOpenDocuments: () => showTab("docs") });

$("fxProduct").innerHTML = PRODUCTS.map((p) => `<option value="${p.id}">${p.label}</option>`).join("");
$("fxProduct").onchange = async (e) => {
  const next = Number(e.target.value);
  if (ui.hasUnsaved() && !(await confirmDiscard())) { e.target.value = String(current); return; }
  current = next; ui.state.dirty = false; docUi.reset(); ui.mount(current); await refreshDocs();
};
$("fxPause").onchange = async (e) => { cfg.frozen = e.target.checked; await ui.reload(); await refreshDocs(); };
$("fxCheck").onchange = (e) => { nextCheckPasses = e.target.value === "pass"; };
$("fxLabs").onchange = (e) => { cfg.labsFail = e.target.value === "fail"; cfg.labsEmpty = e.target.value === "empty"; ui.reload(); };
$("fxRole").onchange = async (e) => { canWriteNow = e.target.value === "edit"; await ui.reload(); await refreshDocs(); };
$("fxReset").onclick = async () => { build(); ui.state.dirty = false; ui.state.productId = null; docUi.reset(); ui.mount(current); await refreshDocs(); toast("Fixture data reset.", "success"); };
$("fxTabDocs").onclick = () => showTab("docs");
$("fxTabQc").onclick = async () => { if (tab === "qc") return; await showTab("qc"); };
ui.mount(current);
$("panelDocs").hidden = false; $("tab-qc").hidden = true;
void refreshDocs();
window.__fx = { ui, docUi, cfg, servers: () => servers, showTab, refreshDocs };
