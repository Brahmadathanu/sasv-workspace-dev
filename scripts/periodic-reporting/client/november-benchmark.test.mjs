// The November 2026 reconciliation benchmark (owner assignment, section 3.5) against the final statement: counts, amounts, WIP evidence classes, serial numbering, subtotal placement
// and screen / PDF / CSV parity for all seven stage selections. FIXTURE evidence (synthetic rows tuned to the deployed aggregates); production figures are reconciled separately.
// Run: node --test scripts/periodic-reporting/client/november-benchmark.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import * as ST from "../../../public/shared/js/periodic-reporting-statement.js";
import { novemberDoc, NOV } from "./november-benchmark.mjs";

const ALL = ["WIP", "FG_BULK", "BOTTLED"];
const text = (h) => h.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const pdfOf = (bytes) => [...Buffer.from(bytes).toString("latin1").matchAll(/\(((?:[^()\\]|\\.)*)\) Tj/g)].map((m) => m[1].replace(/\\([()\\])/g, "$1")).join(" ");
const pages = (bytes) => (Buffer.from(bytes).toString("latin1").match(/\/Type\s*\/Page\b/g) || []).length;
const csvOf = (doc, sel = ALL, o) => Buffer.from(ST.statementCsv(doc, sel, o)).toString("utf8").replace(/^\uFEFF/, "").split("\r\n");
const tk = (v) => String(v?.token ?? v), num = (v) => Number(tk(v)), cents = (s) => BigInt(tk(s).replace(/[^\d]/g, "")); // exact-decimal helpers (2 dp amounts)
const exporter = { name: "Test Exporter", at: new Date("2026-12-21T09:05:00Z") };

test("November benchmark: every count and amount reconciles", () => {
  const doc = novemberDoc(), st = ST.statementOf(doc, ALL); assert.equal(st.state, "OK", st.why);
  const rows = st.rows, by = (s) => rows.filter((r) => r.stage === s);
  assert.deepEqual([rows.length, by("WIP").length, by("FG_BULK").length, by("BOTTLED").length], [NOV.rows, NOV.wip, NOV.fg, NOV.bottled]);
  const im = (r) => r.incurred_material, wip = by("WIP");
  assert.equal(wip.filter((r) => im(r).state === "VALUED_LOWER_BOUND").length, NOV.valuedRows);
  assert.equal(wip.filter((r) => im(r).state === "PARTLY_VALUED_LOWER_BOUND").length, NOV.partlyRows);
  assert.equal(wip.filter((r) => im(r).state === "NO_ISSUE_EVIDENCE").length, NOV.noIssue);
  assert.equal(wip.filter((r) => im(r).state === "OUTPUT_ALREADY_RECORDED_NOT_SEPARABLE").length, NOV.output);
  assert.equal(wip.reduce((a, r) => a + num(im(r).issue_lines_after_cutoff_excluded), 0), NOV.postCutoff);
  assert.equal(wip.filter((r) => tk(im(r).quantity_basis) === "BMR_BATCH_SIZE").length, 88, "batch quantity established 88/88");
  const u = {}; for (const r of wip) u[im(r).batch_uom] = (u[im(r).batch_uom] || 0) + 1; assert.deepEqual(u, NOV.uoms, "62 Kg, 18 Nos, 8 L batch records (row counts, not aggregate quantities)");
  assert.equal(wip.filter((r) => im(r).rate_per_batch_unit !== null).length, NOV.rates, "43 rates available");
  const vt = st.vt;
  assert.equal(ST.money(vt.established_total), "10,07,080.27"); assert.equal(ST.money(vt.provisional_total), "13,55,293.38");
  assert.equal(num(vt.unavailable_lines), NOV.unavailable); assert.equal(num(vt.excluded_exception_keys), NOV.excluded);
  assert.equal(ST.money(vt.wip_incurred_material.valued_lower_bound), "4,14,267.26"); assert.equal(ST.money(vt.wip_incurred_material.partly_valued_lower_bound), "2,90,750.22");
  // The combined recorded issue cost is reported separately in this acceptance only (never on the statement): the two exact subtotals add to the benchmark.
  assert.equal(cents(vt.wip_incurred_material.valued_lower_bound) + cents(vt.wip_incurred_material.partly_valued_lower_bound), cents(NOV.combined));
});

test("November benchmark: ten columns, continuous serials, inline WIP figures, subtotals placed after their group, no annexure, no combined total", () => {
  const doc = novemberDoc(), st = ST.statementOf(doc, ALL), lines = ST.statementLines(st), detail = lines.filter((l) => l.t === "line");
  assert.deepEqual(detail.map((l) => l.no), Array.from({ length: 149 }, (_, i) => i + 1));
  assert.ok(detail.every((l) => l.stage && l.product && l.batch), "stage, product and batch on every line");
  const wip = detail.filter((l) => l.token === "WIP"), statuses = {}; for (const l of wip) statuses[l.status] = (statuses[l.status] || 0) + 1;
  assert.deepEqual(statuses, { "Issued cost": 25, "Partial cost": 18, "Cost unavailable": 45 });
  assert.ok(wip.every((l) => l.qty !== "" && l.uom !== ""), "every WIP batch size is shown, with its unit, even where no cost exists");
  assert.equal(wip.filter((l) => l.rate !== "").length, 43); assert.equal(wip.filter((l) => l.value !== "").length, 43, "blank, never zero, where the value is unavailable");
  assert.ok(wip.filter((l) => l.status === "Cost unavailable").every((l) => l.rate === "" && l.value === "" && l.remarks));
  // Placement: each stage's subtotals come directly after that stage's last detail line; the separate amounts come last (there is no blank grand-total row).
  const kinds = lines.map((l) => (l.t === "line" ? l.token : l.t)), seq = kinds.filter((k, i) => k !== kinds[i - 1]);
  assert.deepEqual(seq, ["WIP", "isub", "FG_BULK", "sub", "prov", "BOTTLED", "sub", "prov", "avail"]);
  assert.equal(lines.filter((l) => l.t === "grand").length, 0, "no combined inventory grand total, and no blank row for one");
  assert.ok(!lines.some((l) => /7,05,017/.test(l.value)), "the combined issue cost is not added or shown on the statement");
  const html = ST.statementHtml(doc, ALL), t = text(html);
  assert.doesNotMatch(t, /Annexure|lower bound|No basis|[A-Z]+_[A-Z_]+/); assert.match(t, /4 finished bulk stock balances are excluded pending reconciliation/); assert.match(t, /5 bottled stock balances are excluded pending reconciliation/);
  assert.match(t, /not a full month-end capture/);
});

test("November benchmark: screen, CSV and PDF agree for all seven stage selections", () => {
  for (const sel of ST.stageCombinations()) {
    const doc = novemberDoc(sel), st = ST.statementOf(doc, sel); assert.equal(st.state, "OK", `${sel}: ${st.why}`);
    const detail = ST.statementLines(st).filter((l) => l.t === "line"), html = ST.statementHtml(doc, sel), csv = csvOf(doc, sel, { exporter }), pdf = ST.statementPdf(doc, sel, { exporter }), p = pdfOf(pdf);
    assert.equal((html.match(/<tr class="">/g) || []).length, detail.length, `${sel}: screen rows`);
    const body = csv.slice(1, csv.indexOf("")).map((l) => l.split(",")); assert.equal(body.filter((c) => /^\d+$/.test(c[0])).length, detail.length, `${sel}: CSV rows`);
    // identical identities and decimals everywhere
    for (const l of detail) { assert.ok(p.includes(l.batch), `${sel}: PDF carries ${l.batch}`); if (l.value) assert.ok(p.includes(l.value), `${sel}: PDF value ${l.value}`); }
    for (const [i, l] of detail.entries()) { const c = body.filter((x) => /^\d+$/.test(x[0]))[i]; assert.equal(c[3], l.batch); assert.equal(c[5], l.raw.qty); assert.equal(c[7], l.raw.rate); assert.equal(c[8], l.raw.value); assert.equal(c[6], l.uom); }
    assert.equal(/WIP quantities are BMR batch sizes/.test(p), sel.includes("WIP"));
  }
});

test("November benchmark: A4 landscape, several pages, header repeated, continuous page numbers, exporter footer, nothing truncated", () => {
  const doc = novemberDoc(), pdf = ST.statementPdf(doc, ALL, { exporter }), raw = Buffer.from(pdf).toString("latin1"), p = pdfOf(pdf), n = pages(pdf);
  assert.match(raw, /\/MediaBox\s*\[\s*0\s+0\s+841\.89\s+595\.28\s*\]/); assert.ok(n >= 6 && n <= 10, `a 149-row statement is ${n} pages`);
  assert.equal((p.match(/No\. Stage Product Batch No\./g) || p.match(/Batch No\./g) || []).length >= n, true, "the column header repeats on every page");
  for (let i = 1; i <= n; i++) assert.ok(p.includes(`Page ${i} of ${n}`));
  assert.equal((p.match(/Exported by: Test Exporter \| 21 Dec 2026, 02:35 PM IST/g) || []).length, n, "the exporter and export time (IST) on every page");
  assert.doesNotMatch(p, /Cutoff|source revision|generated 2|Departmental statement prepared/i);
  for (const r of ST.statementOf(doc, ALL).rows) assert.ok(p.includes(r.batch_number), `${r.batch_number} present`);
});
