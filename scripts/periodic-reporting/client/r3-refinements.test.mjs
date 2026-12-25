// Issue #641, PR #682 owner-acceptance refinements: the material priority matrix, the readiness of the material evidence, and the Records to complete dialog.
// Everything is read as the server supplies it; these tests prove that nothing is calculated, defaulted to zero or shown as current when it is not.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createMock } from "./mock-server.mjs";
import { createReportApi, expandSectionData } from "../../../public/shared/js/periodic-reporting-api.js";
import * as E from "../../../public/shared/js/periodic-reporting-evidence.js";
import { readinessOf, readinessNote, readinessHtml, requestOutcome } from "../../../public/shared/js/periodic-reporting-readiness.js";
import { matrixModel } from "../../../public/shared/js/periodic-reporting-matrix.js";
import { story } from "../../../public/shared/js/periodic-reporting-story.js";
import { detailHtml } from "../../../public/shared/js/periodic-reporting-detail.js";
import { briefingHtml } from "../../../public/shared/js/periodic-reporting-brief.js";
import { buildReportPdf } from "../../../public/shared/js/periodic-reporting-report.js";
import { buildAnnexures } from "../../../public/shared/js/periodic-reporting-annex.js";
import { screenHtml } from "../../../public/shared/js/periodic-reporting-view.js";
import { esc } from "../../../public/shared/js/periodic-reporting-charts.js";

const root = new URL("../../../", import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), "utf8").replace(/\r\n/g, "\n");
const text = (h) => h.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ");
const pdfOf = (b) => [...Buffer.from(b).toString("latin1").matchAll(/\(((?:[^()\\]|\\.)*)\) Tj/g)].map((m) => m[1].replace(/\\([()\\])/g, "$1")).join(" ");
const plain = (doc) => JSON.parse(JSON.stringify(doc, (k, v) => (v && v.token !== undefined ? v.token : v)));
const exporter = { name: "Verified Person", at: new Date("2026-12-24T09:05:00Z") };
async function get(kind = "monthly") {
  const m = createMock({ final: true, ind: true }); const api = createReportApi({ getToken: async () => "t", transport: m.transport });
  const end = kind === "daily" ? "2026-12-23" : kind === "weekly" ? "2026-12-20" : "2026-11-30";
  return plain((await api.document(kind, end)).doc);
}
const surfaces = (doc) => ({ screen: text(`${story(doc, {}, {}).areas.join(" ")} ${detailHtml(doc, "materials")}`), info: text(briefingHtml(doc, { exporter })), pdf: pdfOf(buildReportPdf({ doc, annexures: buildAnnexures(doc), exporter })) });
const Q = (o = {}) => ({ contract: "MATERIAL_REQUIREMENT_QUANTITIES_V1", gross_required_qty: 120, stock_qty: 45, outstanding_indent_qty: 30, net_requirement_qty: 45, stock_as_of: "2026-12-14", planning_month: "2026-12-01", ...o });
const withQty = (doc, fn) => { const d = plain(doc); for (const k of d.sections.material_shortages.data.material_priority_v1?.kinds || d.sections.material_shortages.data.material_priority_v1?.categories || []) void k; fn(d); return d; };

test("readiness: every state has one plain reading, with who waits and who acts", () => {
  const base = { evidence_current: false, calculated_at: "2026-12-25T08:20:00+05:30", operational_health: { tick_ok: true, scheduled_refresh_ok: true } };
  const cases = [
    [{ ...base, freshness_state: "CURRENT", evidence_current: true }, "READY", false],
    [{ ...base, freshness_state: "STALE_SOURCE_CHANGED", source_changed_at: "2026-12-25T08:40:00+05:30" }, "UPDATING", false],
    [{ ...base, freshness_state: "STALE_SOURCE_CHANGED", source_changed_at: "2026-12-25T08:40:00+05:30", last_attempt_at: "2026-12-25T08:20:00+05:30", refresh_requested_at: "2026-12-25T08:45:00+05:30" }, "QUEUED", false],
    [{ ...base, freshness_state: "STALE_SOURCE_CHANGED", refresh_in_progress: true }, "RUNNING", false],
    [{ ...base, freshness_state: "STALE_DATE" }, "NEW_DAY", false],
    [{ ...base, freshness_state: "STALE_REFRESH_FAILED", consecutive_failures: 1 }, "FAILED", false],
    [{ ...base, freshness_state: "STALE_REFRESH_FAILED", consecutive_failures: 4 }, "FAILED_REPEATEDLY", true],
    [{ ...base, freshness_state: "STALE_AGE" }, "AGED", false],
    [{ ...base, freshness_state: "STALE_AGE", operational_health: { tick_ok: false } }, "STALLED", true],
    [{ ...base, freshness_state: "NOT_ESTABLISHED" }, "NEVER", false],
    [{ ...base, freshness_state: "SOMETHING_NEW" }, "UNKNOWN", false],
  ];
  for (const [st, kind, attention] of cases) { const r = readinessOf(st); assert.equal(r.kind, kind, JSON.stringify(st)); assert.equal(r.attention, attention, kind); assert.ok(r.headline.length > 10); assert.doesNotMatch(`${r.headline} ${r.detail} ${r.action}`, /STALE_|NOT_ESTABLISHED|_/, `no internal code in ${kind}`); }
  assert.equal(readinessOf(null).kind, "UNKNOWN"); assert.equal(readinessOf({ freshness_state: "CURRENT", evidence_current: false }).kind, "UNKNOWN", "CURRENT without the current flag is never read as current");
  assert.equal(readinessNote(readinessOf(cases[0][0])), null, "a current assessment adds no qualification");
  assert.match(readinessNote(readinessOf(cases[1][0])), /^Material evidence is not current:/);
});
test("readiness strip: waiting states offer one cooled-down check; failures that need a person do not invite waiting", () => {
  const w = readinessOf({ freshness_state: "STALE_SOURCE_CHANGED", evidence_current: false });
  assert.match(readinessHtml(w, { esc }), /data-act="ready-check"/); assert.match(readinessHtml(w, { esc }), /Please wait/);
  assert.match(readinessHtml(w, { esc, cooldown: 12 }), /disabled[^>]*>Check again in 12s/); assert.match(readinessHtml(w, { esc, checking: true }), /Checking…/);
  assert.match(readinessHtml(w, { esc, canRequest: true }), /data-act="ready-request"/); assert.doesNotMatch(readinessHtml(w, { esc }), /ready-request/, "refresh request only for readers who may ask");
  const stalled = readinessOf({ freshness_state: "STALE_AGE", evidence_current: false, operational_health: { tick_ok: false } });
  assert.doesNotMatch(readinessHtml(stalled, { esc }), /ready-check/); assert.match(readinessHtml(stalled, { esc }), /Needs attention/);
  assert.equal(readinessHtml(readinessOf({ freshness_state: "CURRENT", evidence_current: true }), { esc }), "");
});
test("a stale assessment says why on every surface (no generic Not Available) and is never shown as current", async () => {
  const doc = await get(); const d = plain(doc);
  const ev = d.sections.material_shortages.data.independent_material_evidence;
  ev.state = "STALE_SOURCE_CHANGED"; ev.freshness = { ...(ev.freshness || {}), freshness_state: "STALE_SOURCE_CHANGED", evidence_current: false, calculated_at: "2026-12-25T08:20:00+05:30", source_changed_at: "2026-12-25T08:40:00+05:30", operational_health: { tick_ok: true } };
  const e = E.independentEvidence(d); assert.equal(e.status, "STALE"); assert.equal(e.readiness.kind, "UPDATING");
  const s = surfaces(d);
  for (const [name, t] of Object.entries(s)) { assert.match(t, /Source records changed after the last material assessment/, name); assert.doesNotMatch(t, /Material evidence\s+not available/i, name); }
  assert.match(screenHtml(d, { live: false, loading: new Set() }), /data-readiness="UPDATING"/);
  assert.match(text(screenHtml(d, { live: false, loading: new Set() })), /Check again/);
  const fresh = await get(); assert.doesNotMatch(screenHtml(fresh, { live: false, loading: new Set() }), /data-readiness/, "a current assessment shows no strip");
  // a fresh check replaces the report's own reading; a now-current answer asks for a new report rather than editing the old one
  const ok = readinessOf({ freshness_state: "CURRENT", evidence_current: true });
  assert.match(text(screenHtml(d, { live: false, loading: new Set(), ready: { reading: ok } })), /now current\. Generate the report again/);
});
test("priority matrix: IND shows gross, stock, open indents and net as supplied; provisional rows say so; a missing quantity is a dash, never zero", async () => {
  const doc = await get(); const ip = E.indRequirementPriority(doc);
  assert.ok(ip.items.every((i) => i.gross === null || typeof i.gross === "number"));
  const mm = matrixModel(E.priorityView(doc, 8)), ind = mm.kinds.find((k) => k.kind === "IND");
  assert.deepEqual(ind.cols.slice(0, 7), ["#", "Item", "Unit", "Gross requirement", "In stock", "On open indents", "Still needed"]);
  assert.ok(ind.rows.some((r) => r.provisional && /early indication/.test(r.cells[1])));
  const d = plain(doc); const it = d.sections.material_shortages.data.ind_requirement_priority.items[0]; delete it.demand_qty; it.stock_qty = null; it.outstanding_indent_qty = null;
  const r0 = matrixModel(E.priorityView(d, 8)).kinds.find((k) => k.kind === "IND").rows[0];
  assert.equal(r0.cells[3], "—"); assert.equal(r0.cells[4], "—"); assert.equal(r0.cells[5], "—", "unavailable evidence is a dash, never 0");
  for (const kind of ["daily", "monthly"]) { const s = surfaces(await get(kind)); assert.match(s.screen, /Gross requirement/); assert.match(s.pdf, /Gross requirement/); assert.match(s.pdf, /On open indents/); assert.match(s.info, /to procure|needed/); }
});
const QS = (items, o = {}) => ({ section: "material_quantities", status: "PARTIAL", reason: "PLANNING_EVIDENCE_NOT_PHYSICAL_SHORTAGE", data: { contract: "MATERIAL_REQUIREMENT_QUANTITIES_V1", state: "PARTIAL", planning_month: "2026-12-01", stock_as_of: "2026-12-25", scope: "NORMAL_PROCUREMENT_PLAN", method: "plan", basis: "x", counts: {}, items, ...o } });
test("priority matrix: RM and PM carry quantities only from the on-demand requirement quantities section, each with its explicit state", async () => {
  const doc = await get();
  const bare = matrixModel(E.priorityView(doc, 8)).kinds.filter((k) => k.kind !== "IND");
  assert.ok(bare.length, "RM/PM kinds are present"); for (const k of bare) { assert.equal(k.hasQty, false); assert.deepEqual(k.cols, ["#", "Material", "Unit", "Batches", "Deficit", "Competing"]); assert.match(k.note, /not supplied by the server yet/); }
  const d = plain(doc);
  const blocks = { 901: { state: "ESTABLISHED", gate: "AUTO_ELIGIBLE", uom: "Kg", gross_required_qty: 120, stock_qty: 45, mrp_net_qty: 75, outstanding_indent_qty: 30, net_requirement_qty: 45, moq_qty: 25, queue_basis: { required_from_stock_qty: 70, uncovered_qty: 20 } },
    902: { state: "REVIEW_REQUIRED", gate: "STOCK_MAPPING_REVIEW", uom: "Kg", gross_required_qty: 30 }, 903: { state: "PROVISIONAL", gate: "MOQ_POLICY_REVIEW", uom: "Kg", gross_required_qty: 70, stock_qty: 41, mrp_net_qty: 29, outstanding_indent_qty: 0, net_requirement_qty: 29 },
    904: { state: "NOT_IN_PROCUREMENT_PLAN" } };
  d.sections.material_quantities = QS({ RM: blocks, PM: { 901: blocks[901], 902: blocks[904] } });
  const mm = matrixModel(E.priorityView(d, 8)), m = mm.kinds.find((k) => k.kind === "RM"), pm = mm.kinds.find((k) => k.kind === "PM");
  assert.ok(m.hasQty, "a kind with quantities gains the quantity columns"); assert.deepEqual(m.cols.slice(6), ["Gross requirement", "In stock", "On open indents", "Still to procure"]);
  assert.deepEqual(m.rows[0].cells.slice(6), ["120", "45", "30", "45"]);
  assert.deepEqual(m.rows[1].cells.slice(6), ["30", "—", "—", "—"], "a review state shows only the gross requirement; the rest is a dash, never zero");
  assert.match(m.rows[2].cells[1], /\(provisional\)/); assert.equal(m.rows[2].provisional, true);
  assert.deepEqual(pm.rows[1].cells.slice(6), ["—", "—", "—", "—"], "not in the procurement plan: no quantity");
  assert.match(m.rows[0].compact, /on open indents · [^·]*still to procure/, "the compact line names the indent cover and the additional procurement separately");
  assert.match(m.rows[1].compact, /requirement under review/); assert.match(pm.rows[1].compact, /not in the procurement plan/);
  assert.match(m.note, /procurement plan for December 2026, stock as of/); assert.match(m.note, /not added/);
  assert.equal(m.rows[0].qty.queue.uncovered, 20, "the queue basis is carried separately and never added to the requirement");
  // an inconsistent block is refused whole; an unknown contract is not shown; a withheld, failed or unavailable section is stated, never zero
  d.sections.material_quantities = QS({ RM: { 901: { ...blocks[901], net_requirement_qty: -1 } } });
  assert.equal(matrixModel(E.priorityView(d, 8)).kinds.find((k) => k.kind === "RM").rows[0].cells.slice(6).join("|"), "", "no quantity columns when the only block does not reconcile");
  d.sections.material_quantities = QS({}, { contract: "OTHER" }); assert.match(matrixModel(E.priorityView(d, 8)).kinds.find((k) => k.kind === "RM").note, /not in the expected form/);
  d.sections.material_quantities = { section: "material_quantities", status: "WITHHELD", data: null }; assert.match(matrixModel(E.priorityView(d, 8)).kinds.find((k) => k.kind === "RM").note, /procurement access/);
  d.sections.material_quantities = { section: "material_quantities", status: "UNAVAILABLE", data: null, client_error: true }; assert.match(matrixModel(E.priorityView(d, 8)).kinds.find((k) => k.kind === "RM").note, /could not be read just now/);
  d.sections.material_quantities = QS({}, { state: "UNAVAILABLE" }); assert.match(matrixModel(E.priorityView(d, 8)).kinds.find((k) => k.kind === "RM").note, /procurement plan could not be read/);
  assert.match(read("public/shared/js/periodic-reporting-matrix.js"), /never zero|not a zero|dash/);
});
test("interim report: exports say so when the material evidence is not current, and only then", async () => {
  const cur = await get(), stale = plain(cur);
  assert.equal(E.interimStatus(cur).interim, false);
  const ev = stale.sections.material_shortages.data.independent_material_evidence; ev.state = "STALE_SOURCE_CHANGED"; ev.freshness = { freshness_state: "STALE_SOURCE_CHANGED", evidence_current: false, calculated_at: "2026-12-24T01:00:00+05:30", source_changed_at: "2026-12-24T09:00:00+05:30", source_changed_detail: { changed_inputs: ["snapshots.public.tally_rm_stock_snapshot"] }, next_eligible_attempt_at: "2026-12-24T09:10:00+05:30" };
  const im = E.interimStatus(stale); assert.equal(im.interim, true); assert.match(im.label, /^Interim material position/); assert.match(im.reason, /not current/);
  assert.match(text(briefingHtml(stale, { exporter })), /Interim material position: material evidence not current/); assert.doesNotMatch(text(briefingHtml(cur, { exporter })), /Interim material position/);
  assert.match(pdfOf(buildReportPdf({ doc: stale, annexures: buildAnnexures(stale), exporter })), /INTERIM MATERIAL POSITION: MATERIAL EVIDENCE NOT CURRENT/); assert.doesNotMatch(pdfOf(buildReportPdf({ doc: cur, annexures: buildAnnexures(cur), exporter })), /INTERIM MATERIALRT/);
  const r = readinessOf(ev.freshness); assert.match(r.detail, /Changed: raw-material stock\./); assert.match(r.detail, /The next refresh can start at/);
});
test("server request outcomes are reported as the server states them", () => {
  const o = (request_state, extra = {}) => requestOutcome({ request_state, ...extra });
  assert.match(o("QUEUED_FOR_NEXT_MINUTE_TICK").text, /starts within about a minute/); assert.match(o("ALREADY_QUEUED").text, /already queued/); assert.match(o("REFRESH_RUNNING").text, /running now/);
  assert.match(o("ALREADY_CURRENT").text, /already current/); const t = o("TOO_SOON", { request_next_eligible_at: "2026-12-25T10:00:00+05:30" }); assert.equal(t.tone, "warn"); assert.match(t.text, /cannot be requested yet/);
  assert.equal(requestOutcome({}), null); assert.equal(requestOutcome(null), null);
  const r = readinessOf({ freshness_state: "STALE_AGE", evidence_current: false, refresh_in_progress: true, refresh_running_since: "2026-12-25T09:54:07+05:30", last_success_at: "2026-12-24T01:00:00+05:30" }); assert.equal(r.kind, "RUNNING"); assert.match(r.detail, /started at/);
});
test("compacted rows (DEFAULTS_V1) are restored exactly where the response is received", () => {
  const d = { p: { primary_state: "WIP", cost: { a: 1 } }, n: { ref: { p: { status: "UNAVAILABLE", basis: "B" }, n: { RM: { p: { value: null, unit: "Kg" }, n: {} } } } } };
  const rows = [{ id: 1, ref: { RM: {} } }, { id: 2, primary_state: "FG_BULK", ref: { status: "PARTIAL", RM: { value: 5 } } }, { id: 3, cost: { a: 2 }, ref: { RM: { unit: "g" } } }];
  const got = expandSectionData({ rows, row_defaults: d, rows_encoding: "DEFAULTS_V1", total_rows: 3, other: 1 });
  assert.equal(got.rows_encoding, undefined); assert.equal(got.row_defaults, undefined); assert.equal(got.total_rows, 3);
  assert.deepEqual(got.rows[0], { id: 1, primary_state: "WIP", cost: { a: 1 }, ref: { status: "UNAVAILABLE", basis: "B", RM: { value: null, unit: "Kg" } } });
  assert.deepEqual(got.rows[1], { id: 2, primary_state: "FG_BULK", cost: { a: 1 }, ref: { status: "PARTIAL", basis: "B", RM: { value: 5, unit: "Kg" } } });
  assert.deepEqual(got.rows[2], { id: 3, primary_state: "WIP", cost: { a: 2 }, ref: { status: "UNAVAILABLE", basis: "B", RM: { value: null, unit: "g" } } });
  const nested = expandSectionData({ rows: [], blocker_evidence: { rows, row_defaults: d, rows_encoding: "DEFAULTS_V1" } }); assert.equal(nested.blocker_evidence.rows.length, 3);
  const plainData = { rows: [{ a: 1 }], x: 1 }; assert.equal(expandSectionData(plainData), plainData, "uncompacted data is returned untouched");
  assert.throws(() => expandSectionData({ rows: [{}], rows_encoding: "SOMETHING_ELSE" }), /unknown compact form/);
  assert.throws(() => expandSectionData({ rows: "x", row_defaults: {}, rows_encoding: "DEFAULTS_V1" }), /unknown compact form/);
});
test("infographic keeps the leading three per category; screen and PDF carry the detailed matrix", async () => {
  const doc = await get();
  const mm = matrixModel(E.priorityView(doc, 3)); for (const k of mm.kinds) assert.ok(k.rows.length <= 3);
  const info = briefingHtml(doc, { exporter }); assert.match(info, /class="pb-mtx"/);
  assert.ok(((info.match(/class="pb-mtx-k"/g) || []).length) >= 2);
  const screen = story(doc, {}, {}).areas.join(" ") + detailHtml(doc, "materials"); assert.match(screen, /data-matrix="IND"/);
  assert.match(text(detailHtml(doc, "materials")), /Indirect materials \(consumables and fuel\): priority/);
});
test("the client holds no arithmetic on the quantities and calls only the deployed readiness RPCs", () => {
  for (const f of ["matrix", "readiness"]) { const src = read(`public/shared/js/periodic-reporting-${f}.js`).split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n"); assert.doesNotMatch(src, /[^\w]\.reduce\(|Math\.(max|min|round)|\bnet\s*[-+*]|gross\s*[-+*]/, f); }
  const api = read("public/shared/js/periodic-reporting-api.js"); assert.match(api, /ei_material_readiness_status_v1/); assert.match(api, /ei_material_readiness_request_refresh_v1/);
  const ctl = read("public/shared/js/periodic-reporting.js"); assert.doesNotMatch(ctl, /setInterval\([^)]*checkReadiness/, "no automatic polling of readiness"); assert.match(ctl, /READY_COOLDOWN_MS/);
});

test("capability negotiation: the client asks for DEFAULTS_V1 with a header and still reads a server that ignores it (old server)", async () => {
  const { browserTransport, expandSectionData: ex } = await import("../../../public/shared/js/periodic-reporting-api.js");
  const seen = []; const realFetch = globalThis.fetch;
  globalThis.fetch = async (u, o) => { seen.push(o.headers); return { status: 200, text: async () => "{}" }; };
  try { await browserTransport({ url: "https://x.test", key: "k" })({ name: "ei_periodic_report_section_v1", args: {}, token: "t" }); } finally { globalThis.fetch = realFetch; }
  assert.equal(seen[0]["X-Report-Encoding"], "defaults-v1");
  const plain = { rows: [{ a: 1 }, { a: 2 }], total_rows: 2 };
  assert.equal(ex(plain), plain, "new client / old server: original rows are used as they are");
});

test("quantities read against a different material assessment than the report are identified, not combined", () => {
  const doc = { sections: { material_quantities: { section: "material_quantities", status: "UNAVAILABLE", data: null, source_changed: true, client_error: false } } };
  const q = E.quantitySection(doc);
  assert.equal(q.state, "UNAVAILABLE"); assert.match(q.note, /refreshed while this report was being prepared/); assert.equal(q.items, null);
});
