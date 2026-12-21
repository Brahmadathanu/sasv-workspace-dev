// Final client package: the deployed historical-WIP statement (stage AVAILABLE / PARTIAL / not complete) with the issued-material evidence shown INLINE (no annexure):
// batch size, unit, issued-cost rate and value on each WIP line, Issued cost / Partial cost / Cost unavailable, separate subtotals, stage and serial number on every row, screen / PDF / CSV parity.
// Synthetic fixtures built from the deployed contract only.
// Run: node --test scripts/periodic-reporting/client/partial-wip.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createMock } from "./mock-server.mjs";
import { createReportApi } from "../../../public/shared/js/periodic-reporting-api.js";
import * as ST from "../../../public/shared/js/periodic-reporting-statement.js";

const END = "2026-11-30", ALL = ["WIP", "FG_BULK", "BOTTLED"];
const text = (h) => h.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const pdfOf = (bytes) => [...Buffer.from(bytes).toString("latin1").matchAll(/\(((?:[^()\\]|\\.)*)\) Tj/g)].map((m) => m[1].replace(/\\([()\\])/g, "$1")).join(" ");
const get = async (sel = ALL, wipState = "dept-wippartial") => { const m = createMock({ wipState }); const api = createReportApi({ getToken: async () => "t", transport: m.transport }); return (await api.document("wip", END, { stages: sel })).doc; };
const edit = (doc, fn) => { const d = JSON.parse(JSON.stringify(doc, (k, v) => (v && v.token !== undefined ? v.token : v))); fn(d.sections.wip.data); return d; };
const csvOf = (doc, sel = ALL) => Buffer.from(ST.statementCsv(doc, sel)).toString("utf8").replace(/^\uFEFF/, "").split("\r\n");
const wipLine = (lines, batch) => lines.find((l) => l.t === "line" && l.token === "WIP" && l.batch === batch);

test("WIP lines carry the BMR batch size, unit, issued-cost rate and value inline, with plain status wording", async () => {
  const doc = await get(), st = ST.statementOf(doc, ALL);
  assert.equal(st.state, "OK", st.why); assert.equal(st.partialWip, true); assert.equal(st.complete, false); assert.equal(st.grand, null);
  const lines = ST.statementLines(st);
  const a = wipLine(lines, "007"), b = wipLine(lines, "B208"), c = wipLine(lines, "C310"), d = wipLine(lines, "D411"), e = wipLine(lines, "E512");
  assert.deepEqual([a.status, a.qty, a.uom, a.rate, a.value], ["Issued cost", "120.125", "L", "344.8633", "41,426.70"]);
  assert.deepEqual([b.status, b.qty, b.uom, b.value], ["Partial cost", "60.500", "L", "2,500.50"]); assert.match(b.rate, /^41\.3/); assert.match(b.remarks, /1 of 3 issue lines not costed \(1 no rate\)/);
  assert.deepEqual([c.status, c.qty, c.uom, c.rate, c.value], ["Cost unavailable", "250.000", "Kg", "", ""], "a known batch size is shown although no cost is"); assert.match(c.remarks, /No raw-material issue recorded/);
  assert.deepEqual([d.status, d.qty, d.uom, d.rate, d.value], ["Cost unavailable", "80.000", "L", "", ""]); assert.match(d.remarks, /Output already recorded; issued cost not separable/);
  assert.deepEqual([e.status, e.qty, e.uom, e.rate, e.value], ["Cost unavailable", "", "", "", ""], "all eligible issues unvalued, batch size not established: blank, never zero"); assert.match(e.remarks, /none could be costed \(2 unit differs\).*Batch size not established: batch and product units differ/);
  assert.match(a.remarks, /2 later issues excluded/);
  for (const l of [a, b, c, d, e]) assert.doesNotMatch(JSON.stringify(l), /VALUED_LOWER_BOUND|NO_ISSUE_EVIDENCE|No basis|NOT_ESTABLISHED|BMR_/, "no internal enum name is shown");
});

test("raw values stay exact and numeric in the CSV; unavailable cells are empty, never zero", async () => {
  const doc = await get(), csv = csvOf(doc), rows = csv.slice(1, csv.indexOf("")).map((l) => l.split(","));
  const r = (batch) => rows.find((c) => c[3] === batch && c[1] === "Work in process");
  assert.deepEqual([r("007")[4], r("007")[5], r("007")[6], r("007")[8]], ["Issued cost", "120.125", "L", "41426.7"]); assert.equal(r("007")[7], "344.8632674");
  assert.deepEqual([r("C310")[5], r("C310")[6], r("C310")[7], r("C310")[8]], ["250", "Kg", "", ""]);
  assert.deepEqual([r("E512")[5], r("E512")[6], r("E512")[7], r("E512")[8]], ["", "", "", ""]);
  assert.ok(!csv.some((l) => /^Annexure|Issued material \(/.test(l)), "no annexure in the CSV");
});

test("WIP issued-cost subtotals sit directly after the WIP lines, are separate, and never enter a total", async () => {
  const doc = await get(), st = ST.statementOf(doc, ALL), lines = ST.statementLines(st);
  assert.deepEqual(lines.map((l) => l.t), ["line", "line", "line", "line", "line", "isub", "isub", "line", "sub", "line", "sub", "grand", "avail"]);
  const [s1, s2] = lines.filter((l) => l.t === "isub");
  assert.match(s1.product, /^Subtotal \(A\) — Work in process: fully valued issued cost \(1 batch\)$/); assert.equal(s1.raw.value, "41426.7"); assert.match(s1.remarks, /not stock value; in no total/);
  assert.match(s2.product, /partly valued issued cost \(1 batch\)$/); assert.equal(s2.raw.value, "2500.5");
  const t = text(ST.statementHtml(doc, ALL));
  assert.doesNotMatch(t, /43,927/, "the two lower bounds are never summed on the device");
  assert.equal(lines.find((l) => l.t === "avail").value, "82,819.34", "the established amount is unchanged by the WIP evidence");
  assert.equal(lines.find((l) => l.t === "grand").value, "");
  assert.equal(lines.filter((l) => l.t !== "line").every((l) => l.no === ""), true, "subtotal rows carry no serial number");
});

test("notes are concise and accurate; no annexure and no technical disclaimers", async () => {
  const doc = await get(), st = ST.statementOf(doc, ALL), n = ST.noticeLines(st), t = text(ST.statementHtml(doc, ALL));
  assert.ok(n.includes("WIP quantities are BMR batch sizes. Values reflect recorded raw-material issues, not remaining stock or full manufacturing cost."));
  assert.ok(n.includes("Provisional rates await Finance approval. Unavailable figures are left blank."));
  assert.ok(n.some((x) => /rebuilt from dated work-log records.*not a full month-end capture/.test(x)), "historical partial coverage is stated once");
  assert.match(n.find((x) => /^WIP batches:/.test(x)), /^WIP batches: 5 \(1 fully valued, 1 partly valued, 1 issued but not costed, 1 with no issue recorded, 1 with output already recorded\)\. 2 issue entries dated after month-end excluded\.$/);
  assert.doesNotMatch(t, /Annexure|lower bound|source revision|Departmental statement prepared|Nothing is estimated on this device/i);
  assert.equal((t.match(/not remaining stock or full manufacturing cost/g) || []).length, 1, "the same limitation is not repeated");
  assert.doesNotMatch(t, /Statement total\b/);
});

test("the stage and a continuous serial number stand on every row; subtotals follow the last row of their stage", async () => {
  const doc = await get(), st = ST.statementOf(doc, ALL), lines = ST.statementLines(st);
  const detail = lines.filter((l) => l.t === "line");
  assert.deepEqual(detail.map((l) => l.no), [1, 2, 3, 4, 5, 6, 7], "numbering continues across stages");
  assert.deepEqual(detail.map((l) => l.stage), ["Work in process", "Work in process", "Work in process", "Work in process", "Work in process", "Finished bulk", "Bottled stock"]);
  assert.deepEqual(detail.filter((l) => l.token === "WIP").map((l) => l.product), ["Ashwagandha Rasayanam", "Dhanwantharam Kuzhambu", "Kottamchukkadi Thailam", "Mahanarayana Thailam", "Yashti Lehyam"], "deterministic product order within a stage");
  const csv = csvOf(doc); assert.equal(csv[0], ST.COLUMNS.join(","));
  const body = csv.slice(1, csv.indexOf("")).map((l) => l.split(","));
  assert.deepEqual(body.filter((c) => c[0] !== "").map((c) => c[0]), ["1", "2", "3", "4", "5", "6", "7"]);
  assert.ok(text(ST.statementHtml(doc, ALL)).includes("Subtotal (A)")); assert.match(pdfOf(ST.statementPdf(doc, ALL)), /Subtotal \(A\)/);
});

test("batch numbers keep leading zeros on screen, in the PDF and in the CSV", async () => {
  const doc = await get(), html = ST.statementHtml(doc, ALL);
  assert.match(html, /<td>007<\/td>/); assert.match(pdfOf(ST.statementPdf(doc, ALL, { exporter: { name: "A. Person", at: new Date() } })), /\b007\b/);
  assert.ok(csvOf(doc).some((l) => l.split(",")[3] === "007"));
});

test("a statement that counts issued material in a total, or presents a partial position as a stock value, is refused", async () => {
  const doc = await get();
  for (const [why, fn] of [
    ["partial line with a legacy quantity", (d) => { d.rows[0].quantity = "10"; }],
    ["partial line with an estimate", (d) => { d.rows[0].estimated_value = "5"; d.rows[0].value_basis = "STANDARD_COST_ESTIMATE"; }],
    ["partial stage with a total", (d) => { d.stage_totals.WIP = "0"; }],
    ["partial stage marked complete", (d) => { d.stage_status.WIP.complete = true; }],
    ["issued material in a total (row)", (d) => { d.rows[0].incurred_material.in_statement_totals = true; }],
    ["issued material in a total (summary)", (d) => { d.valuation_totals.wip_incurred_material.in_statement_totals = true; }],
    ["issued material unknown state", (d) => { d.rows[0].incurred_material.state = "WHATEVER"; }],
    ["issued value without a state that allows one", (d) => { const r = d.rows.find((x) => x.batch_number === "C310"); r.incurred_material.value = "9"; r.incurred_material.value_class = "PROVISIONAL"; }],
    ["issued value not provisional", (d) => { d.rows[0].incurred_material.value_class = "ESTABLISHED"; }],
    ["issued value malformed", (d) => { d.rows[0].incurred_material.value = "12abc"; }],
    ["batch quantity without its unit", (d) => { d.rows[0].incurred_material.batch_uom = null; }],
    ["batch quantity not positive", (d) => { d.rows[0].incurred_material.batch_quantity = "0"; }],
    ["batch quantity announced but missing", (d) => { d.rows[0].incurred_material.batch_quantity = null; }],
    ["unknown quantity basis", (d) => { d.rows[0].incurred_material.quantity_basis = "ASSUMED_YIELD"; }],
    ["a rate without a batch size", (d) => { const r = d.rows.find((x) => x.batch_number === "E512"); r.incurred_material.rate_per_batch_unit = "3"; }],
    ["a rate where the output is already recorded", (d) => { const r = d.rows.find((x) => x.batch_number === "D411"); r.incurred_material.rate_per_batch_unit = "3"; }],
    ["a rate that is not an exact number", (d) => { d.rows[0].incurred_material.rate_per_batch_unit = "3,4"; }],
  ]) assert.equal(ST.statementOf(edit(doc, fn), ALL).state, "INVALID", why);
  assert.equal(ST.statementOf(doc, ALL).state, "OK");
});

test("the seven stage selections: screen, CSV and PDF carry the same lines, numbers and stage names", async () => {
  for (const sel of ST.stageCombinations()) {
    const doc = await get(sel), st = ST.statementOf(doc, sel);
    assert.equal(st.state, "OK", `${sel}: ${st.why}`);
    const lines = ST.statementLines(st).filter((l) => l.t === "line"), html = ST.statementHtml(doc, sel), csv = csvOf(doc, sel), pdf = pdfOf(ST.statementPdf(doc, sel));
    assert.equal((html.match(/<tr class="">/g) || []).length, lines.length, `${sel}: screen rows`);
    assert.equal(csv.slice(1, csv.indexOf("")).filter((l) => /^\d+,/.test(l)).length, lines.length, `${sel}: CSV rows`);
    for (const l of lines) assert.ok(pdf.includes(l.product.split(" — ")[0].split(" ")[0]), `${sel}: PDF carries ${l.product}`);
    assert.equal(/Annexure/.test(html), false); assert.equal(csv.some((l) => /^Annexure/.test(l)), false);
    assert.equal(/WIP quantities are BMR batch sizes/.test(html), sel.includes("WIP"), `${sel}: the WIP note only with WIP`);
    if (!sel.includes("WIP")) assert.equal(st.complete, true, `${sel}: a statement without WIP is complete`);
    assert.equal(st.partialWip, sel.includes("WIP"));
  }
});

test("an earlier server without the inline fields still renders safely: status from the state, no quantity, no rate", async () => {
  const doc = await get(), old = edit(doc, (d) => { for (const r of d.rows) if (r.incurred_material) for (const k of ["batch_quantity", "batch_uom", "quantity_basis", "quantity_reason", "rate_per_batch_unit", "rate_unit_basis", "unvalued_reason", "unvalued_lines_by_reason"]) delete r.incurred_material[k]; });
  const st = ST.statementOf(old, ALL); assert.equal(st.state, "OK", st.why);
  const a = wipLine(ST.statementLines(st), "007"); assert.deepEqual([a.status, a.qty, a.uom, a.rate, a.value], ["Issued cost", "", "", "", "41,426.70"]);
});

test("the earlier standard-cost WIP estimate contract still renders as before (no partial notice, no inline issue evidence)", async () => {
  const doc = await get(ALL, "dept-wipest"), st = ST.statementOf(doc, ALL);
  assert.equal(st.state, "OK"); assert.equal(st.partialWip, false);
  assert.match(text(ST.statementHtml(doc, ALL)), /month-end observation/); assert.doesNotMatch(text(ST.statementHtml(doc, ALL)), /WIP quantities are BMR batch sizes/);
});
