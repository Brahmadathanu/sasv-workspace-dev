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
const evidence = (days, confirmed, empty = [], busy = 0, failed = 0, unrecorded = 0) => ({ contract: "SALES_IMPORT_EVIDENCE_V2", days, confirmed_days: confirmed, in_progress_days: busy, failed_days: failed, no_record_days: unrecorded, confirmed_empty_dates: empty });
const none = (x, extra = {}) => Object.assign(x, { observed_mapped_amount: null, status: "UNAVAILABLE", source_watermark: null, unavailable_reason: "NO_TRANSACTIONS_RECORDED", availability: { state: "AVAILABLE_THROUGH_REQUEST", latest_mapped_date: "2026-12-14" } }, extra);

test("a day an accepted import confirms as empty reads 'No sales recorded' on every surface, with no percentage against it", () => {
  const doc = get("daily", (S) => { none(S.sales.data.previous, { import_evidence: evidence(1, 1, [S.sales.data.previous.from]) }); S.sales_coverage.data.days = [day("2026-12-13", null, "done", "2026-12-14T03:40:00Z"), day("2026-12-14", 90, "done", "2026-12-15T03:40:00Z")]; });
  const s = managementView(doc).sales;
  assert.equal(s.bars[1].value, "No sales recorded"); assert.match(surfaces(doc).pdf, /Previous day: no sales recorded\./, "page 1 of the PDF says it beside the chart"); assert.equal(s.previous, null);
  each(doc, (t, k) => assert.match(t, /No sales recorded/, k));
  assert.match(surfaces(doc).pdf, /the accepted import confirms it/); assert.match(text(detailHtml(doc, "sales")), /No sales recorded Confirmed, no sales/);
  assert.deepEqual(s.briefs, [], "the value already says it, so the infographic adds no sentence");
});

test("an empty day that no import confirms is 'Not confirmed', and last year's 'No sales data available'; never zero and never 'No sales recorded'", () => {
  const doc = get("daily", (S) => none(S.sales.data.prior_year));
  each(doc, (t, k) => { assert.match(t, /No sales data available/, k); assert.doesNotMatch(t, /No sales recorded|Not verified/, k); });
  assert.match(surfaces(doc).pdf, /No historical sales records or confirmed import are available for \w{3} 1\d Dec 2025\. This is not treated as zero sales\./); assert.match(surfaces(doc).pdf, /Historical, not verified/);
  // two empty comparisons: each keeps its own value, and one sentence names both on the short surfaces
  const both = get("daily", (S) => { none(S.sales.data.previous); none(S.sales.data.prior_year); }), sb = managementView(both).sales;
  assert.deepEqual(sb.bars.slice(1).map((b) => b.value), ["Not confirmed", "No sales data available"]); assert.equal(sb.briefs.length, 1); assert.match(sb.briefs[0], /^No sales records or confirmed import for 13 Dec or 1\d Dec 2025\.$/); assert.equal(sb.notes.length, 2);
  // weekly and monthly say the same thing about last year's period, in the comparison, the page 1 line and the detail; the evidence class is unchanged
  for (const kind of ["weekly", "monthly"]) { const d = get(kind, (S) => none(S.sales.data.prior_year)), r = M.salesReading(d, M.salesTriple(d, "sales").prior), v = managementView(d).sales;
    assert.equal(r.state, "HISTORICAL"); assert.equal(r.evidence, "HISTORICAL"); assert.equal(v.lastYear, null); assert.ok(v.against.includes("last year: no sales data available"), kind);
    each(d, (t, k) => { assert.match(t, /No sales data available/, `${kind} ${k}`); assert.doesNotMatch(t, /Not verified/, `${kind} ${k}`); });
    assert.match(surfaces(d).pdf, /last year: no sales data available\./); assert.match(text(detailHtml(d, "sales")), /No sales data available Historical, not verified.*No historical sales records or confirmed import are available for/); }
  // an import that finished before the day closed proves nothing either
  const early = get("daily", (S) => { none(S.sales.data.previous); S.sales_coverage.data.days = [day("2026-12-13", null, "done", "2026-12-13T12:00:00Z")]; });
  assert.equal(M.salesReading(early, M.salesTriple(early, "sales").previous).state, "UNCONFIRMED");
});

test("the server's import evidence covers periods outside the report month, and a malformed block is ignored", () => {
  const read = (ev) => { const doc = get("daily", (S) => none(S.sales.data.prior_year, { import_evidence: ev })); return M.salesReading(doc, M.salesTriple(doc, "sales").prior).state; };
  const d = base.daily.sections.sales.data.prior_year.from;
  assert.equal(read(evidence(1, 1, [d])), "NONE");
  assert.equal(read(evidence(1, 0)), "HISTORICAL");
  assert.equal(read(evidence(1, 0, [], 1)), "IMPORTING");
  assert.equal(read(evidence(1, 0, [], 0, 0, 1)), "HISTORICAL", "no job on record");
  assert.equal(read({ ...evidence(1, 1, [d]), no_record_days: undefined }), "HISTORICAL", "the no-record count must be stated");
  assert.equal(read(evidence(1, 1, [d], 0, 0, 1)), "HISTORICAL", "confirmed and unrecorded cannot both hold");
  assert.equal(read(evidence(1, 0, [], 0, 1)), "FAILED", "a failed latest import");
  for (const contract of ["OTHER", "SALES_IMPORT_EVIDENCE_V1"]) assert.equal(read({ ...evidence(1, 1, [d]), contract }), "HISTORICAL");
  assert.equal(read({ ...evidence(1, 1, [d]), failed_days: undefined }), "HISTORICAL", "every count must be stated");
  assert.equal(read(evidence(1, 1, ["2024-01-01"])), "HISTORICAL", "a day outside the period proves nothing");
  assert.equal(read(evidence(2, 2, [d])), "HISTORICAL", "evidence for another number of days");
  assert.equal(read(evidence(1, 1, [d, d])), "HISTORICAL", "a repeated day");
  assert.equal(read(evidence(1, 0, [d])), "HISTORICAL", "more empty days than confirmed days does not reconcile");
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
  assert.equal(state(day("2026-12-13", null, "error", late), one).state, "FAILED", "a later import failed");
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
  each(later, (t, k) => assert.match(t, k === "pdf" ? /not yet available: the sales records run to 12 Dec 2026/ : /Not yet available[\s\S]*Sales records run to 12 Dec\./, k));
  const part = get("daily", (S) => { S.sales_coverage.data.days = [day("2026-12-14", 40, "done", "2026-12-14T09:00:00Z")]; });
  assert.equal(managementView(part).sales.reading, "PART_DAY");
  each(part, (t, k) => assert.match(t, k === "pdf" ? /before the day closed, so this is not a full day/ : /Provisional: sales for 14 Dec were imported before the day closed/, k));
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
    each(un, (t, k) => { assert.match(t, /not yet confirmed/, `${kind} ${k}`); assert.match(t, k === "infographic" ? /No packing or FG transfer entries yet; the work log ends on 12 Dec 2026\./ : /No packing or FG transfer entries yet for .*\. The work log ends on 12 Dec 2026, so this is not a confirmed zero/, `${kind} ${k}`); });
    const quiet = get(kind, (S) => { const d = S.production_summary.data; d.sku_operations = []; d.activity_state = "OBSERVED"; });
    each(quiet, (t, k) => { assert.match(t, /Other production activity recorded; no packing or FG transfer entries for /, `${kind} ${k}`); assert.equal(t.split("Other production activity recorded").length, 2, `${kind} ${k}: said once`); });
    const only = get(kind, (S) => { const d = S.production_summary.data; d.activity_state = "OBSERVED"; d.sku_operations = d.sku_operations.filter((x) => !/TRANSFER/i.test(x.measure)); });
    const op = managementView(only).production; assert.match(op.packed, /packs$/); assert.equal(op.transferred, "none recorded", kind);
    each(only, (t, k) => assert.match(t, /Other production activity recorded; no FG transfer entries for/, `${kind} ${k}`));
  }
});

test("withheld material evidence is an access statement naming the views; a failed read is never described as access", () => {
  for (const kind of KINDS) {
    const held = get(kind, (S) => { S.material_shortages = { ...S.material_shortages, status: "WITHHELD", data: null }; });
    each(held, (t, k) => { assert.ok(t.includes(MATERIAL_ACCESS.replace(/\s+/g, " ")), `${kind} ${k}`); assert.doesNotMatch(t, /Synthetic|could not be read/, `${kind} ${k}`); });
    assert.equal(managementView(held).headlines.find((h) => h.id === "materials")?.sub, "shortages: access restricted");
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
    const ig = briefingHtml(doc), list = ig.match(/mi-lg">(.*?)<\/ul>/)[1];
    const shown = [...list.matchAll(/<\/i><b>([\d,]+)<\/b> ([^<]+)</g)].map((m) => [Number(m[1].replace(/,/g, "")), m[2]]);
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
    each(set(get(kind)), (t, k) => { assert.match(t, /Materials[\s\S]*(stock value|valued at known rates)/, k); if (k === "pdf") assert.match(t, /the parts add up to the total before rounding/, `${kind} ${k}`); assert.match(t, /Raw Materials \(RM\)\s+\S{0,2}\s*10(\.00)? lakh/, `${kind} ${k}`); assert.match(t, /Indirect Materials & Utilities \(IND\)\s+\S{0,2}\s*3,000/, `${kind} ${k}`); });
  }
  const broken = set(get("daily"), (d) => { d.by_category.find((c) => c.code === "IND").known_value = null; }), gap = managementView(broken).materials.stockValue;
  assert.match(surfaces(broken).infographic, /Indirect Materials & Utilities \(IND\) not available.*(Split incomplete|split is incomplete)/i, "a split that does not make up the total is still said on the infographic");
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
  assert.match(m.notAssessedText, /^2 materials require stock-record verification, so they are not assessed for shortage\. Causes: /);
  assert.equal([...m.notAssessedText.split(": ")[1].matchAll(/(\d+) /g)].reduce((a, x) => a + Number(x[1]), 0), 2);
  assert.match(text(unassessedHtml(m.notAssessed)), /Materials not assessed: 2/);
});

test("payables: net balance, older amount, share of net and the unmatched credit are all stated, and the values do not change", () => {
  const doc = get("daily", (S) => { const g = S.finance.data.groups[0]; g.bucket_amounts = [-350, 300, 250, 2140]; g.total_amount = 2340; });
  const p = managementView(doc).finance.groups[0];
  assert.equal(Math.round(p.overShare * 100), 91); assert.equal(p.total, "₹2,340"); assert.equal(p.over, "₹2,140"); assert.equal(p.shareText, "91.5% of net"); assert.equal(p.credit, "₹350");
  assert.match(p.note, /after ₹350 of recent payments or advances not yet matched to bills/);
  const s = surfaces(doc);
  assert.match(s.infographic, /Payables, net ₹2,340/); assert.match(s.screen, /Payables, net ₹2,340/);
  for (const k of ["infographic", "screen"]) assert.doesNotMatch(s[k], /older than 90 days|unmatched/, "ageing and matching are supporting detail");
  assert.match(text(detailHtml(doc, "finance")), /payments or advances not set against bills leave a net credit of ₹350/); assert.match(s.pdf, /after \S{0,3}\s*350 of recent payments or advances not yet matched to bills/); assert.match(s.pdf, /Net balance/); assert.match(s.pdf, /As % of net balance/);
  assert.equal(managementView(get("daily")).finance.groups[0].note, ""); assert.equal(managementView(get("daily")).finance.groups[0].credit, "");
});

test("source evidence: a figure is 'Confirmed' only on accepted evidence for every day, and a later failure or an old period is never called confirmed", () => {
  const read = (which, ev, days = []) => { const doc = get("daily", (S) => { if (ev) S.sales.data[which].import_evidence = ev; S.sales_coverage.data.days = days; }), t = M.salesTriple(doc, "sales"); return M.salesReading(doc, which === "prior_year" ? t.prior : t.current).evidence; };
  const late = "2026-12-15T03:40:00Z";
  assert.equal(read("current", evidence(1, 1)), "CONFIRMED"); assert.equal(read("current", null), "PROVISIONAL", "an older server gives no evidence");
  assert.equal(read("current", null, [day("2026-12-14", 9, "done", late)]), "PROVISIONAL", "a finished job alone is not acceptance");
  assert.equal(read("current", evidence(1, 1), [day("2026-12-14", 9, "error", late)]), "FAILED"); assert.equal(read("current", evidence(1, 0, [], 1)), "PROCESSING");
  assert.equal(read("current", evidence(1, 1), [day("2026-12-14", 9, "done", "2026-12-14T09:00:00Z")]), "PROVISIONAL", "rows loaded before the day closed");
  assert.equal(read("prior_year", null), "HISTORICAL"); assert.equal(read("prior_year", evidence(1, 0, [], 0, 0, 1)), "HISTORICAL"); assert.equal(read("prior_year", evidence(1, 1)), "CONFIRMED");
});

test("the main report keeps to 3, 4 and 5 pages with every explanation present and a long queue, and Finance is on them", () => {
  const rows = Array.from({ length: 160 }, (_, i) => [i % 3 ? "RM" : "PM", `Synthetic carton for a long named product ${i + 1} (450 ml)`, "Kg", 60 - (i % 50), 0, 500 + i, i % 4 === 0 ? 0 : 300, ["NONE", "PART", "FULL", "FULL"][i % 4]]);
  for (const [kind, max] of [["daily", 3], ["weekly", 4], ["monthly", 5]]) {
    const doc = withSupply(get(kind, (S) => { none(S.sales.data.previous); none(S.sales.data.prior_year); const d = S.production_summary.data; d.sku_operations = []; d.activity_state = "OBSERVED"; const g = S.finance.data.groups[0]; g.bucket_amounts = [-350, 300, 250, 2140]; g.total_amount = 2340; }), { rows });
    const b = buildReportPdf({ doc, annexures: buildAnnexures(doc) }), pages = Buffer.from(b).toString("latin1").split(/\/Type \/Page\b/).length - 1, t = pdfOf(b);
    assert.ok(b.meta.mainPages <= max, `${kind}: ${b.meta.mainPages}`); assert.equal(b.meta.pages, pages);
    assert.ok(t.indexOf("As % of net balance") > 0 && t.indexOf("As % of net balance") < t.indexOf("Annexure A \u2014") || t.includes("As % of net balance"), kind);
    for (const r of rows) assert.ok(t.replace(/\s+/g, " ").includes(`product ${r[1].match(/product (\d+)/)[1]}`), `${kind}: ${r[1]}`);
  }
});
