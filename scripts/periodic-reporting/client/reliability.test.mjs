// Reporting reliability: what a missing sales or production figure says, access against failure, stage names, the RM/PM/IND split and record counts.
// Synthetic documents only.
import test from "node:test";
import assert from "node:assert/strict";
import { createMock } from "./mock-server.mjs";
import { withSupply } from "./fixtures.mjs";
import * as M from "../../../public/shared/js/periodic-reporting-model.js";
import { managementView, MATERIAL_ACCESS } from "../../../public/shared/js/periodic-reporting-management.js";
import { screenHtml } from "../../../public/shared/js/periodic-reporting-view.js";
import { detailHtml, unassessedHtml } from "../../../public/shared/js/periodic-reporting-detail.js";
import { briefingHtml } from "../../../public/shared/js/periodic-reporting-brief.js";
import { buildAnnexures } from "../../../public/shared/js/periodic-reporting-annex.js";
import { buildReportPdf } from "../../../public/shared/js/periodic-reporting-report.js";

const pdfOf = (b) => [...Buffer.from(b).toString("latin1").matchAll(/\(((?:[^()\\]|\\.)*)\) Tj/g)].map((m) => m[1].replace(/\\([()\\])/g, "$1")).join(" ");
const KINDS = ["daily", "weekly", "monthly"], END = { daily: "2026-12-14", weekly: "2026-12-13", monthly: "2026-11-30" };
const base = {};
for (const k of KINDS) base[k] = JSON.parse((await createMock({ final: true, ind: true, categoryEvidence: true }).handle("ei_periodic_report_document_v1", { p_kind: k, p_end: END[k] })).text);
const get = (kind, change) => { const d = structuredClone(base[kind]); change?.(d.sections, d); return d; };
const text = (h) => h.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/\s+/g, " ");
const surfaces = (doc) => ({ screen: text(screenHtml(doc, { live: false })), infographic: text(briefingHtml(doc, { exportedAt: new Date("2026-12-15T05:00:00Z") })), pdf: pdfOf(buildReportPdf({ doc, annexures: buildAnnexures(doc) })).replace(/\s+/g, " ") });
const each = (doc, fn) => { for (const [k, t] of Object.entries(surfaces(doc))) fn(t, k); };
const day = (d, raw, status = "done", finished = null, loaded = finished) => ({ transaction_date: d, raw_rows: raw, mapped_rows: raw, raw_inserted_at: raw ? loaded : null, latest_job_status: status, latest_job_finished_at: finished });
const evidence = (days, confirmed, empty = [], busy = 0, failed = 0) => ({ contract: "SALES_IMPORT_EVIDENCE_V2", days, confirmed_days: confirmed, in_progress_days: busy, failed_days: failed, confirmed_empty_dates: empty });
const none = (x, extra = {}) => Object.assign(x, { observed_mapped_amount: null, status: "UNAVAILABLE", source_watermark: null, unavailable_reason: "NO_TRANSACTIONS_RECORDED", availability: { state: "AVAILABLE_THROUGH_REQUEST", latest_mapped_date: "2026-12-14" } }, extra);

test("a day an accepted import confirms as empty reads 'No sales recorded' on every surface, with no percentage against it", () => {
  const doc = get("daily", (S) => { none(S.sales.data.previous, { import_evidence: evidence(1, 1, [S.sales.data.previous.from]) }); S.sales_coverage.data.days = [day("2026-12-13", null, "done", "2026-12-14T03:40:00Z"), day("2026-12-14", 90, "done", "2026-12-15T03:40:00Z")]; });
  const s = managementView(doc).sales;
  assert.equal(s.bars[1].value, "No sales recorded"); assert.match(surfaces(doc).pdf, /Previous day: no sales recorded\./, "page 1 of the PDF says it beside the chart"); assert.equal(s.previous, null);
  each(doc, (t, k) => { assert.match(t, /No sales recorded/, k); assert.match(t, /the accepted import confirms it/, k); });
});

test("an empty day that no import confirms is 'Not confirmed', never zero and never 'No sales recorded'", () => {
  const doc = get("daily", (S) => none(S.sales.data.prior_year));
  each(doc, (t, k) => { assert.match(t, /Not confirmed/, k); assert.match(t, /no evidence of an accepted import that confirms it, so it is not treated as zero/, k); assert.doesNotMatch(t, /No sales recorded/, k); });
  // an import that finished before the day closed proves nothing either
  const early = get("daily", (S) => { none(S.sales.data.previous); S.sales_coverage.data.days = [day("2026-12-13", null, "done", "2026-12-13T12:00:00Z")]; });
  assert.equal(M.salesReading(early, M.salesTriple(early, "sales").previous).state, "UNCONFIRMED");
});

test("the server's import evidence covers periods outside the report month, and a malformed block is ignored", () => {
  const read = (ev) => { const doc = get("daily", (S) => none(S.sales.data.prior_year, { import_evidence: ev })); return M.salesReading(doc, M.salesTriple(doc, "sales").prior).state; };
  const d = base.daily.sections.sales.data.prior_year.from;
  assert.equal(read(evidence(1, 1, [d])), "NONE");
  assert.equal(read(evidence(1, 0)), "UNCONFIRMED");
  assert.equal(read(evidence(1, 0, [], 1)), "IMPORTING");
  assert.equal(read(evidence(1, 0, [], 0, 1)), "UNCONFIRMED", "a failed latest import");
  for (const contract of ["OTHER", "SALES_IMPORT_EVIDENCE_V1"]) assert.equal(read({ ...evidence(1, 1, [d]), contract }), "UNCONFIRMED");
  assert.equal(read({ ...evidence(1, 1, [d]), failed_days: undefined }), "UNCONFIRMED", "every count must be stated");
  assert.equal(read(evidence(1, 1, ["2024-01-01"])), "UNCONFIRMED", "a day outside the period proves nothing");
  assert.equal(read(evidence(2, 2, [d])), "UNCONFIRMED", "evidence for another number of days");
  assert.equal(read(evidence(1, 1, [d, d])), "UNCONFIRMED", "a repeated day");
  assert.equal(read(evidence(1, 0, [d])), "UNCONFIRMED", "more empty days than confirmed days does not reconcile");
});

test("the coverage section alone never proves a day without sales: finished job, missing count, explicit zero, failed or running import", () => {
  const state = (x, ev) => { const doc = get("daily", (S) => { none(S.sales.data.previous, ev ? { import_evidence: ev(S.sales.data.previous.from) } : {}); S.sales_coverage.data.days = x ? [x] : []; }); return M.salesReading(doc, M.salesTriple(doc, "sales").previous); };
  const late = "2026-12-14T03:40:00Z", one = (d) => evidence(1, 1, [d]);
  for (const x of [null, day("2026-12-13", null, "done", late), day("2026-12-13", 0, "done", late), { ...day("2026-12-13", null, "done", late), state: "NO_RAW_ROWS_NOT_CERTIFIED" }, day("2026-12-13", null, null)]) { const r = state(x); assert.equal(r.state, "UNCONFIRMED"); assert.equal(r.value, "Not confirmed"); }
  assert.equal(M.salesDayEvidence({ sections: { sales_coverage: { status: "OK", data: { days: [day("2026-12-13", null, "done", late)] } } } }, "2026-12-13").state, "NO_EVIDENCE", "a missing count is not zero");
  assert.match(state(day("2026-12-13", null, "error", late)).note, /latest sales import .* failed/);
  assert.equal(state(day("2026-12-13", null, "queued")).state, "IMPORTING");
  // accepted evidence is overruled by anything in the same report that contradicts it
  assert.equal(state(day("2026-12-13", null, "done", late), one).state, "NONE");
  assert.equal(state(day("2026-12-13", 12, "done", late), one).state, "UNCONFIRMED", "raw rows exist");
  assert.equal(state(day("2026-12-13", null, "error", late), one).state, "UNCONFIRMED", "a later import failed");
  assert.equal(state(day("2026-12-13", null, "in_progress"), one).state, "IMPORTING");
});

test("a day with sales: a later failed import is stated, and rows loaded before the day closed are never a full day", () => {
  const read = (x) => { const doc = get("daily", (S) => { S.sales_coverage.data.days = [x]; }); return M.salesReading(doc, M.salesTriple(doc, "sales").current); };
  const late = "2026-12-15T03:40:00Z", early = "2026-12-14T09:00:00Z";
  assert.equal(read(day("2026-12-14", 40, "done", late)).note, "");
  assert.match(read(day("2026-12-14", 40, "error", late)).note, /later sales import .* failed\. The figure is from the import before it/);
  assert.equal(read(day("2026-12-14", 40, "done", late, early)).state, "PART_DAY", "a later job does not make earlier rows complete");
  assert.equal(read(day("2026-12-14", 40, "error", late, early)).state, "PART_DAY");
});

test("importing, not yet available, not fully valued and a day imported before it closed each say so", () => {
  const importing = get("daily", (S) => { none(S.sales.data.current); S.sales_coverage.data.days = [day("2026-12-14", null, "in_progress")]; });
  each(importing, (t, k) => assert.match(t, /import in progress|are being imported/i, k));
  const later = get("daily", (S) => none(S.sales.data.current, { unavailable_reason: "SALES_NOT_YET_AVAILABLE", availability: { state: "NOT_AVAILABLE_FOR_PERIOD", latest_mapped_date: "2026-12-12" } }));
  each(later, (t, k) => assert.match(t, /not yet available: the sales records run to 12 Dec 2026/, k));
  const part = get("daily", (S) => { S.sales_coverage.data.days = [day("2026-12-14", 40, "done", "2026-12-14T09:00:00Z")]; });
  assert.equal(managementView(part).sales.reading, "PART_DAY");
  each(part, (t, k) => assert.match(t, /before the day closed, so this is not a full day/, k));
  const full = get("daily", (S) => { S.sales_coverage.data.days = [day("2026-12-14", 40, "done", "2026-12-15T03:40:00Z")]; });
  assert.equal(managementView(full).sales.reading, "OBSERVED"); assert.deepEqual(managementView(full).sales.notes, []);
});

test("a confirmed zero stays a zero, and no percentage is drawn from a zero or missing base", () => {
  const doc = get("daily", (S) => { S.sales.data.previous.observed_mapped_amount = 0; none(S.sales.data.prior_year); });
  const s = managementView(doc).sales;
  assert.equal(s.previous, null); assert.equal(s.lastYear, null); assert.match(s.bars[1].value, /^₹0$/);
  each(doc, (t, k) => assert.doesNotMatch(t, /Infinity|NaN|undefined/, k));
});

test("weekly: a trailing Sunday that the import confirms as empty does not make the week incomplete; an unconfirmed one does", () => {
  const make = (ev) => get("weekly", (S) => { const c = S.sales.data.current; c.availability = { state: "SOURCE_LAGS_REQUEST", latest_mapped_date: "2026-12-12" }; c.status = "PARTIAL"; if (ev) c.import_evidence = ev; });
  const ok = make(evidence(7, 7, ["2026-12-13"])), not = make(null);
  assert.equal(M.salesReading(ok, M.salesTriple(ok, "sales").current).state, "OBSERVED");
  assert.equal(M.salesReading(not, M.salesTriple(not, "sales").current).state, "PARTIAL");
});

test("production: packed and transferred are read separately, each with its own reason", () => {
  for (const kind of KINDS) {
    const zero = get(kind, (S) => { const d = S.production_summary.data; d.receipt_quantities = []; d.sku_operations = []; Object.assign(d, { activity_state: "ESTABLISHED_ZERO", source_latest_activity_date: "2026-12-20" }); });
    const zp = managementView(zero).production; assert.equal(zp.packed, "0 packs", kind); assert.equal(zp.transferred, "0 packs", kind);
    const un = get(kind, (S) => { const d = S.production_summary.data; d.receipt_quantities = []; d.sku_operations = []; Object.assign(d, { activity_state: "UNAVAILABLE", source_latest_activity_date: "2026-12-12" }); });
    each(un, (t, k) => { assert.match(t, /not yet confirmed/, `${kind} ${k}`); assert.match(t, /The work log has no entry after 12 Dec 2026, so recording may not be finished\. This is not a confirmed zero/, `${kind} ${k}`); });
    const only = get(kind, (S) => { const d = S.production_summary.data; d.activity_state = "OBSERVED"; d.sku_operations = d.sku_operations.filter((x) => !/TRANSFER/i.test(x.measure)); });
    const op = managementView(only).production; assert.match(op.packed, /packs$/); assert.equal(op.transferred, "none recorded", kind);
    each(only, (t, k) => assert.match(t, /no finished-goods transfer entry/, `${kind} ${k}`));
  }
});

test("withheld material evidence is an access statement naming the views; a failed read is never described as access", () => {
  for (const kind of KINDS) {
    const held = get(kind, (S) => { S.material_shortages = { ...S.material_shortages, status: "WITHHELD", data: null }; });
    each(held, (t, k) => { assert.ok(t.includes(MATERIAL_ACCESS.replace(/\s+/g, " ")), `${kind} ${k}`); assert.doesNotMatch(t, /Synthetic|could not be read/, `${kind} ${k}`); });
    assert.equal(managementView(held).headlines.find((h) => h.id === "materials")?.value, "Access restricted");
    const failed = get(kind, (S) => { S.material_shortages = { ...S.material_shortages, status: "UNAVAILABLE", data: null }; });
    each(failed, (t, k) => { assert.match(t, /could not be read\. Generate the report again/, `${kind} ${k}`); assert.doesNotMatch(t, /access|restricted/i, `${kind} ${k}`); });
  }
});

test("a failed quantities read is stated on the screen, the PDF and the infographic", () => {
  for (const kind of KINDS) {
    const doc = withSupply(get(kind), { access: "none" }); doc.sections.material_quantities = { section: "material_quantities", status: "UNAVAILABLE", data: null, client_error: true };
    each(doc, (t, k) => assert.match(t, /Indent coverage and quantities could not be read, so they are not shown/, `${kind} ${k}`));
  }
});

test("stage names are the same everywhere, FG Bulk and Bottled stay apart, and the stages add up to the active total", () => {
  const names = ["Not Initiated", "WIP", "FG Bulk", "Bottled", "Mixed Stages"];
  for (const kind of KINDS) {
    const doc = get(kind), a = managementView(doc).production, mx = M.pipelineMatrix(doc);
    assert.equal(mx.rows.reduce((t, r) => t + r.batches, 0), mx.total);
    each(doc, (t, k) => { for (const r of mx.rows) if (r.batches) assert.ok(t.includes(M.STAGE_NAME[r.state]), `${kind} ${k}: ${r.state}`); assert.doesNotMatch(t, /in process|work in process|finished bulk|bottled stock|bulk or packed|not started/i, `${kind} ${k}`); });
    const ig = briefingHtml(doc), list = ig.match(/ig-stagelist">(.*?)<\/ul>/)[1];
    const shown = [...list.matchAll(/<\/i>([\d,]+) ([^<]+)</g)].map((m) => [Number(m[1].replace(/,/g, "")), m[2]]);
    assert.equal(shown.reduce((t, x) => t + x[0], 0), mx.total, `${kind}: infographic stages add up`);
    assert.ok(shown.every((x) => names.includes(x[1]))); assert.ok(a.available);
    assert.doesNotMatch(text(detailHtml(doc, "production")), /in process|work in process/i);
  }
});

test("materials value: RM, PM and IND parts add up to the total before rounding; a missing part is said, never zero", () => {
  const set = (doc, f) => { const d = doc.sections.materials.data; for (const c of d.by_category) c.known_value = { RM: 1000000.4, PM: 200000.3, IND: 3000.3, UNCLASSIFIED: 0 }[c.code] ?? c.known_value; d.scope.known_value = 1203001; f?.(d); return doc; };
  for (const kind of KINDS) {
    const v = managementView(set(get(kind))).materials.stockValue;
    assert.equal(v.reconciled, true); assert.deepEqual(v.classes.slice(0, 3).map((c) => c.label), ["RM", "PM", "IND"]);
    each(set(get(kind)), (t, k) => { assert.match(t, /Materials stock value at known rates/, k); assert.match(t, /the parts add up to the total before rounding/, `${kind} ${k}`); assert.match(t, /RM\s+\S{0,2}\s*10(\.00)? lakh/, `${kind} ${k}`); assert.match(t, /IND\s+\S{0,2}\s*3,000/, `${kind} ${k}`); });
  }
  const gap = managementView(set(get("daily"), (d) => { d.by_category.find((c) => c.code === "IND").known_value = null; })).materials.stockValue;
  assert.match(gap.split, /IND not available/); assert.equal(gap.reconciled, false); assert.match(gap.note, /split is incomplete/);
  const off = managementView(set(get("daily"), (d) => { d.scope.known_value = 1300000; })).materials.stockValue;
  assert.match(off.note, /differ from the total/);
  const omitted = managementView(set(get("daily"), (d) => { d.by_category = d.by_category.filter((c) => c.code !== "UNCLASSIFIED"); })).materials.stockValue;
  assert.equal(omitted.reconciled, true, "a class the server does not send is not a gap");
  const rate = managementView(set(get("daily"), (d) => { for (const c of d.by_category) c.no_usable_rate = c.code === "PM" ? 4 : 0; })).materials.stockValue;
  assert.match(rate.note, /4 items have no usable rate and are not valued/);
});

test("the not-assessed count equals the grouped worklist and its causes add up", () => {
  const doc = withSupply(get("daily"), {}), m = managementView(doc).materials;
  assert.equal(m.notAssessedCount, 2);
  assert.equal(m.notAssessed.reduce((a, g) => a + g.materials.length, 0), m.notAssessedCount);
  assert.match(m.notAssessedText, /^2 not assessed, not counted as short: /);
  assert.equal([...m.notAssessedText.split(": ")[1].matchAll(/(\d+) /g)].reduce((a, x) => a + Number(x[1]), 0), 2);
  assert.match(text(unassessedHtml(m.notAssessed)), /Materials not assessed: 2/);
});

test("payables: a recent net credit is explained beside the older share, and the values do not change", () => {
  const doc = get("daily", (S) => { const g = S.finance.data.groups[0]; g.bucket_amounts = [-350, 300, 250, 2140]; g.total_amount = 2340; });
  const p = managementView(doc).finance.groups[0];
  assert.match(p.note, /net credit in the last 90 days|net credit/); assert.equal(Math.round(p.overShare * 100), 91);
  assert.equal(managementView(get("daily")).finance.groups[0].note, "");
});
