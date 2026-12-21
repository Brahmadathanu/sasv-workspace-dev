// Final client package: the deployed historical-WIP statement (stage AVAILABLE / PARTIAL / not complete), the separate issued-material annexure, stage and serial number on every row,
// continuous numbering and screen / PDF / CSV parity. Synthetic fixtures built from the deployed contract only.
// Run: node --test scripts/periodic-reporting/client/partial-wip.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createMock } from "./mock-server.mjs";
import { createReportApi } from "../../../public/shared/js/periodic-reporting-api.js";
import * as ST from "../../../public/shared/js/periodic-reporting-statement.js";

const END = "2026-11-30", ALL = ["WIP", "FG_BULK", "BOTTLED"];
const text = (h) => h.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const pdfOf = (bytes) => [...Buffer.from(bytes).toString("latin1").matchAll(/\(((?:[^()\\]|\\.)*)\) Tj/g)].map((m) => m[1].replace(/\\([()\\])/g, "$1")).join(" ");
const pagesOf = (bytes) => (Buffer.from(bytes).toString("latin1").match(/\/Type\s*\/Page\b/g) || []).length;
const get = async (sel = ALL, wipState = "dept-wippartial") => { const m = createMock({ wipState }); const api = createReportApi({ getToken: async () => "t", transport: m.transport }); return (await api.document("wip", END, { stages: sel })).doc; };
const edit = (doc, fn) => { const d = JSON.parse(JSON.stringify(doc, (k, v) => (v && v.token !== undefined ? v.token : v))); fn(d.sections.wip.data); return d; };
const csvOf = (doc, sel = ALL) => Buffer.from(ST.statementCsv(doc, sel)).toString("utf8").replace(/^\uFEFF/, "").split("\r\n");

test("a historical-month statement with a partial WIP position is accepted and never presented as a value", async () => {
  const doc = await get(), st = ST.statementOf(doc, ALL);
  assert.equal(st.state, "OK", st.why); assert.equal(st.partialWip, true); assert.equal(st.complete, false); assert.equal(st.grand, null);
  const lines = ST.statementLines(st), wip = lines.filter((l) => l.t === "line" && l.token === "WIP");
  assert.equal(wip.length, 4);
  for (const l of wip) { assert.equal(l.status, "Partial"); assert.deepEqual([l.qty, l.uom, l.rate, l.value], ["", "", "", ""], "no zero, no invented figure"); assert.match(l.remarks, /^Open at month-end since 20 Nov 2026/); }
  const sub = lines.find((l) => l.t === "sub" && l.token === "WIP");
  assert.equal(sub.value, ""); assert.match(sub.remarks, /^Not established: 4 batches recorded open at month-end, no quantity or value\. A partial position, not zero; not in any total$/);
  assert.equal(lines.find((l) => l.t === "grand").value, "");
  const t = text(ST.statementHtml(doc, ALL));
  assert.match(t, /recorded as open at month-end by dated work-log records\. Quantity and value are not established/);
  assert.match(t, /never combined with the current work-in-process estimate/);
  assert.doesNotMatch(t, /post-cutoff review was not supplied|prospective month-end observation|standard-cost estimate/i, "no current-observation wording for a historical position");
  assert.match(t, /work in process is a partial position, with quantity and value not established/);
  assert.match(t, /4 work-in-process batches partial/);
});

test("the stage and a continuous serial number stand on every row; subtotals follow the last row of their stage", async () => {
  const doc = await get(), st = ST.statementOf(doc, ALL), lines = ST.statementLines(st);
  const detail = lines.filter((l) => l.t === "line");
  assert.deepEqual(detail.map((l) => l.no), [1, 2, 3, 4, 5, 6], "numbering continues across stages");
  assert.deepEqual(detail.map((l) => l.stage), ["Work in process", "Work in process", "Work in process", "Work in process", "Finished bulk", "Bottled stock"]);
  assert.deepEqual(lines.map((l) => l.t), ["line", "line", "line", "line", "sub", "line", "sub", "line", "sub", "grand", "avail"]);
  const tbl = text(ST.statementHtml(doc, ALL)), csv = csvOf(doc);
  assert.equal(csv[0], ST.COLUMNS.join(","));
  const body = csv.slice(1, csv.indexOf("")).map((l) => l.split(","));
  assert.deepEqual(body.filter((c) => c[0] !== "").map((c) => [c[0], c[1]]).slice(0, 6), [["1", "Work in process"], ["2", "Work in process"], ["3", "Work in process"], ["4", "Work in process"], ["5", "Finished bulk"], ["6", "Bottled stock"]]);
  assert.ok(tbl.includes("Subtotal (A)"));
  const pdf = pdfOf(ST.statementPdf(doc, ALL)); assert.match(pdf, /Subtotal \(A\)/);
});

test("batch numbers keep leading zeros on screen, in the PDF and in the CSV", async () => {
  const doc = await get(), html = ST.statementHtml(doc, ALL);
  assert.match(html, /<td>007<\/td>/); assert.match(pdfOf(ST.statementPdf(doc, ALL)), /\b007\b/);
  assert.ok(csvOf(doc).some((l) => l.split(",")[3] === "007"));
});

test("issued raw material is a separate provisional annexure: lower bound, never in a total, never combined", async () => {
  const doc = await get(), st = ST.statementOf(doc, ALL), an = ST.annexOf(st);
  assert.equal(an.rows.length, 4);
  assert.deepEqual(an.rows.map((r) => [r.batch, r.evidence, r.value]), [["007", "Issued, lower bound", "41,426.70"], ["B208", "Issued, some lines unvalued (lower bound)", "2,500.50"], ["C310", "No issue recorded before month-end", ""], ["D411", "Output recorded; not separable", ""]]);
  assert.deepEqual(an.subs.map((x) => x.raw), ["41426.7", "2500.5"], "the server's two subtotals, exact and separate");
  assert.match(an.note, /Not inventory value; not in the closing inventory valuation or any total\. The two subtotals are separate and are not added together here/);
  const html = ST.statementHtml(doc, ALL), main = html.slice(0, html.indexOf("data-annex=")), t = text(html);
  assert.ok(!/41,426|2,500/.test(text(main)), "no issued-material figure inside the stock table");
  assert.doesNotMatch(t, /43,927/, "the two lower bounds are never summed on the device");
  assert.equal(ST.statementLines(st).find((l) => l.t === "avail").value, "82,819.34", "the established amount is unchanged by the annexure");
  const csv = csvOf(doc), at = csv.findIndex((l) => l.startsWith("Annexure 1"));
  assert.ok(at > csv.indexOf("")); assert.equal(csv[at + 1], ST.ANNEX_COLUMNS.join(","));
  const ar = csv.slice(at + 2, at + 6);
  assert.ok(ar[0].startsWith('1,Kottamchukkadi Thailam,007,"Issued, lower bound",4,4,41426.7,'), ar[0]);
  assert.ok(ar[1].startsWith('2,Dhanwantharam Kuzhambu,B208,"Issued, some lines unvalued (lower bound)",3,2,2500.5,'), ar[1]);
  assert.ok(ar[2].startsWith("3,Yashti Lehyam,C310,No issue recorded before month-end,0,0,,"), ar[2]);
  assert.ok(ar[3].startsWith("4,Mahanarayana Thailam,D411,Output recorded; not separable,5,5,,"), ar[3]);
  assert.ok(csv[at + 6].includes(",41426.7,") && csv[at + 7].includes(",2500.5,"), "the server's two subtotals, exact");
  const pdf = ST.statementPdf(doc, ALL), p = pdfOf(pdf);
  assert.match(p, /Annexure 1/); assert.match(p, /Issued material/); assert.match(p, /41,426\.70/); assert.match(p, /\bNo\./);
  assert.equal(pagesOf(pdf), 1, "the annexure follows the table on the same page: no nearly empty trailing page");
});

test("a statement that counts issued material in a total, or presents a partial position as a value, is refused", async () => {
  const doc = await get();
  for (const [why, fn] of [
    ["partial line with a quantity", (d) => { d.rows[0].quantity = "10"; }],
    ["partial line with an estimate", (d) => { d.rows[0].estimated_value = "5"; d.rows[0].value_basis = "STANDARD_COST_ESTIMATE"; }],
    ["partial stage with a total", (d) => { d.stage_totals.WIP = "0"; }],
    ["partial stage marked complete", (d) => { d.stage_status.WIP.complete = true; }],
    ["issued material in a total (row)", (d) => { d.rows[0].incurred_material.in_statement_totals = true; }],
    ["issued material in a total (summary)", (d) => { d.valuation_totals.wip_incurred_material.in_statement_totals = true; }],
    ["issued material unknown state", (d) => { d.rows[0].incurred_material.state = "WHATEVER"; }],
    ["issued value without a state that allows one", (d) => { d.rows[2].incurred_material.value = "9"; d.rows[2].incurred_material.value_class = "PROVISIONAL"; }],
    ["issued value not provisional", (d) => { d.rows[0].incurred_material.value_class = "ESTABLISHED"; }],
    ["issued value malformed", (d) => { d.rows[0].incurred_material.value = "12abc"; }],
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
    assert.equal(!!ST.annexOf(st), sel.includes("WIP"), `${sel}: annexure only with WIP`);
    assert.equal(/Annexure 1/.test(html), sel.includes("WIP")); assert.equal(csv.some((l) => l.startsWith("Annexure 1")), sel.includes("WIP"));
    if (!sel.includes("WIP")) assert.equal(st.complete, true, `${sel}: a statement without WIP is complete`);
    assert.equal(st.partialWip, sel.includes("WIP"));
  }
});

test("the earlier standard-cost WIP estimate contract still renders as before (no partial notice, no annexure)", async () => {
  const doc = await get(ALL, "dept-wipest"), st = ST.statementOf(doc, ALL);
  assert.equal(st.state, "OK"); assert.equal(st.partialWip, false); assert.equal(ST.annexOf(st), null);
  assert.match(text(ST.statementHtml(doc, ALL)), /prospective month-end observation/);
});
