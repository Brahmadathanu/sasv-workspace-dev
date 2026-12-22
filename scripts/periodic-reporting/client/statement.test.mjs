// Manufacturing Inventory Statement (departmental): validation, combined table, PDF and CSV. Synthetic fixtures only.
// Run: node --test scripts/periodic-reporting/client/statement.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createMock } from "./mock-server.mjs";
import { createReportApi } from "../../../public/shared/js/periodic-reporting-api.js";
import * as ST from "../../../public/shared/js/periodic-reporting-statement.js";
import { fmtToken } from "../../../public/shared/js/periodic-reporting-contract.js";

const mk = (o) => { const m = createMock(o); return { m, api: createReportApi({ getToken: async () => "t", transport: m.transport }) }; };
const END = "2026-11-30", ALL = ["WIP", "FG_BULK", "BOTTLED"];
const text = (h) => h.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const pdfOf = (bytes) => [...Buffer.from(bytes).toString("latin1").matchAll(/\(((?:[^()\\]|\\.)*)\) Tj/g)].map((m) => m[1].replace(/\\([()\\])/g, "$1")).join(" ");
const get = async (wipState, sel = ALL) => { const { api } = mk({ wipState }); return (await api.document("wip", END, { stages: sel })).doc; };
const edit = (doc, fn) => { const d = JSON.parse(JSON.stringify(doc, (k, v) => (v && v.token !== undefined ? v.token : v))); fn(d.sections.wip.data); return d; };

test("the seven non-empty stage combinations, in canonical order; empty, unknown and repeated selections are refused", () => {
  const c = ST.stageCombinations();
  assert.equal(c.length, 7); assert.equal(new Set(c.map((x) => x.join())).size, 7);
  assert.deepEqual(c[6], ALL); assert.ok(c.every((x) => ST.normalizeStages(x).join() === x.join()));
  assert.deepEqual(ST.normalizeStages(["BOTTLED", "WIP"]), ["WIP", "BOTTLED"]);
  for (const bad of [[], null, undefined, ["NOPE"], ["WIP", "WIP"], ["WIP", "wip"], "WIP"]) assert.equal(ST.normalizeStages(bad), null, JSON.stringify(bad));
  assert.deepEqual(ST.DEFAULT_STAGES, ALL);
});

test("the API sends p_stages only for the statement, canonical and valid; there is no trial call any more", async () => {
  const { m, api } = mk({ wipState: "dept" });
  await api.document("wip", END);
  assert.deepEqual(m.st.calls.at(-1).args, { p_kind: "wip", p_end: END, p_stages: ALL });
  await api.document("wip", END, { stages: ["BOTTLED", "WIP"] });
  assert.deepEqual(m.st.calls.at(-1).args.p_stages, ["WIP", "BOTTLED"]);
  const n = m.st.calls.length;
  for (const bad of [[], ["X"], ["WIP", "WIP"]]) await assert.rejects(() => api.document("wip", END, { stages: bad }), (e) => e.code === "22023");
  await assert.rejects(() => api.document("monthly", END, { stages: ["WIP"] }), (e) => e.code === "22023");
  assert.equal(m.st.calls.length, n);
  await api.document("monthly", END);
  assert.equal("p_stages" in m.st.calls.at(-1).args, false);
  assert.equal(api.trial, undefined, "the trial workflow is gone");
});

for (const state of ["dept", "bank"]) {
  test(`${state}: every one of the seven selections is accepted for exactly those stages, as one combined table with server totals`, async () => {
    for (const sel of ST.stageCombinations()) {
      const doc = await get(state, sel), st = ST.statementOf(doc, sel);
      assert.equal(st.state, "OK", sel.join()); assert.deepEqual(st.selected, sel); assert.deepEqual(st.excluded, ALL.filter((t) => !sel.includes(t)));
      assert.ok(st.rows.every((r) => sel.includes(r.stage)));
      const html = ST.statementHtml(doc, sel), t = text(html);
      assert.equal((html.match(/<table[^>]*data-statement/g) || []).length, 1, "one combined table");
      assert.ok(t.includes(ST.scopeText(sel)));
      assert.equal(ST.tableModel(st).length, st.rows.length);
      assert.deepEqual(ST.statementLines(st).filter((l) => l.t !== "line").map((l) => l.product), [...sel.flatMap((x, i) => [`Subtotal (${"ABC"[i]}) — ${ST.stageLabel(x)}`]), `Grand Total (${sel.map((_, i) => "ABC"[i]).join("+")})`], "integrated subtotals and a dynamically lettered grand total");
      // another selection is never accepted for this response
      for (const other of ST.stageCombinations().filter((o) => o.join() !== sel.join())) assert.equal(ST.statementOf(doc, other).state, "INVALID", `${sel} answered for ${other}`);
    }
  });
}

test("display precision: quantity 3 dp, rate 4 dp, value 2 dp, rounded from exact tokens; the note says so and no label claims the rounded figures are exact", async () => {
  const doc = await get("dept"), st = ST.statementOf(doc, ALL), m = ST.tableModel(st);
  const a101 = m.find((r) => r.batch === "A101"); assert.deepEqual([a101.qty, a101.rate, a101.value], ["120.125", "85.3333", "10,250.67"]); assert.deepEqual(ST.COLUMNS, ["No.", "Stage", "Product", "Batch No.", "Status", "Quantity", "UOM", "Rate (₹)", "Value (₹)", "Remarks"]);
  assert.match(ST.ROUNDING_NOTE, /Quantities show 3 decimals, rates 4 and values 2.*CSV carries the source figures unrounded/);
  assert.doesNotMatch(text(ST.statementHtml(doc, ALL)), /exact decimals|bank|certif|digest/i);
});

test("missing figures are never invented: null stays blank, totals are withheld, the CSV cell is empty", async () => {
  const doc = await get("dept-partial"), st = ST.statementOf(doc, ALL);
  assert.equal(st.state, "OK"); assert.equal(st.complete, false); assert.equal(st.unvalued, 1); assert.equal(st.grand, null);
  const line = ST.tableModel(st).find((r) => r.batch === "A102");
  assert.deepEqual([line.rate, line.value, line.remarks], ["", "", "No value: no rate for product at cutoff"]);
  assert.match(text(ST.statementHtml(doc, ALL)), /No complete total is shown: 1 line has no value yet/);
  const cells = Buffer.from(ST.statementCsv(doc, ALL)).toString("utf8").split("\r\n").map((l) => l.split(",")).find((c) => c[3] === "A102");
  assert.deepEqual([cells[5], cells[7], cells[8]], ["300.5", "", ""]);
  assert.doesNotMatch(pdfOf(ST.statementPdf(doc, ALL)), /Statement total/);
  const empty = await get("dept-empty"); assert.equal(ST.statementOf(empty, ALL).state, "OK"); assert.match(text(ST.statementHtml(empty, ALL)), /No inventory lines were returned/);
});

test("adversarial responses are refused with a reason: other selection, unknown or duplicate stages, malformed rows, bank fields on a departmental statement, bad totals", async () => {
  const base = await get("dept");
  const bad = (label, fn, re, sel = ALL) => { const r = ST.statementOf(edit(base, fn), sel); assert.equal(r.state, "INVALID", label); assert.match(r.why, re, label); };
  bad("selection differs from the request", (d) => { d.selected_stages = ["WIP"]; d.excluded_stages = ["FG_BULK", "BOTTLED"]; d.rows = d.rows.filter((r) => r.stage === "WIP"); }, /exactly the stages/);
  bad("a superset of the request", (d) => { d.selected_stages = ALL; }, /exactly the stages/, ["WIP"]);
  bad("unknown selected stage", (d) => { d.selected_stages = ["WIP", "FG_BULK", "NOPE"]; }, /does not recognise/);
  bad("duplicate selected stage", (d) => { d.selected_stages = ["WIP", "WIP", "FG_BULK", "BOTTLED"]; }, /repeated a stage/);
  bad("excluded stages do not match", (d) => { d.excluded_stages = ["WIP"]; }, /excluded stages/);
  bad("a row outside the selection", (d) => { d.rows[0].stage = "NOPE"; }, /outside the selected stages/);
  bad("a repeated line", (d) => { d.rows.push({ ...d.rows[0] }); }, /repeated a line/);
  bad("a row with no product", (d) => { d.rows[0].product_id = null; d.rows[0].product_name = null; }, /no product identity/);
  bad("a non-numeric quantity", (d) => { d.rows[0].quantity = "12 L"; }, /not an exact number/);
  bad("a value with no rate behind it", (d) => { d.rows[0].rate = null; }, /without the quantity and rate/);
  bad("rows not an array", (d) => { d.rows = "x"; }, /rows were not supplied/);
  bad("a bank total on a departmental statement", (d) => { d.bank_total = "1.00"; }, /bank total or an issue right/);
  bad("a bank issue right on a departmental statement", (d) => { d.bank_issue_allowed = true; }, /bank total or an issue right/);
  bad("totals claimed complete although a line has no value", (d) => { d.rows[0].value_exact = null; }, /complete/);
  bad("totals_complete missing", (d) => { delete d.totals_complete; }, /whether its totals are complete/);
  bad("a stage total for an unselected stage", (d) => { d.stage_totals.NOPE = "1.00"; }, /stage totals do not match/);
  bad("no cutoff", (d) => { d.cutoff = null; }, /closing date and cutoff/);
  bad("unknown contract", (d) => { d.contract = "OTHER_V1"; }, /recognised/);
  assert.equal(ST.statementOf(base, []).state, "INVALID"); assert.equal(ST.statementOf(null, ALL).state, "NOT_AVAILABLE");
  const bank = await get("bank");
  const bbad = (label, fn, re) => { const r = ST.statementOf(edit(bank, fn), ALL); assert.notEqual(r.state, "OK", label); assert.match(r.why, re, label); };
  bbad("an unqualified close", (d) => { d.qualified = false; }, /not released/);
  bbad("a close line with no rate", (d) => { d.rows[0].rate = null; }, /no exact quantity, rate or value/);
  bbad("a close without its totals", (d) => { delete d.bank_total; }, /total were not supplied/);
  assert.throws(() => ST.statementPdf(edit(base, (d) => { d.selected_stages = ["WIP"]; }), ALL), /no PDF/);
  assert.throws(() => ST.statementCsv(edit(base, (d) => { d.rows = null; }), ALL), /no CSV/);
});

test("PDF text agrees with the displayed table line by line, with page numbers, A4 landscape, no bank or certification wording", async () => {
  for (const state of ["dept", "bank"]) {
    const doc = await get(state), st = ST.statementOf(doc, ALL), pdf = ST.statementPdf(doc, ALL), t = pdfOf(pdf);
    assert.match(Buffer.from(pdf).toString("latin1"), /MediaBox \[0 0 841\.89 595\.28\]/);
    for (const r of ST.tableModel(st)) for (const c of [r.product.split(" ")[0], r.batch, r.uom, r.qty, r.rate, r.value].filter(Boolean)) assert.ok(t.includes(c), `PDF carries "${c}"`);
    for (const l of ST.statementLines(st).filter((x) => x.t !== "line")) assert.ok(t.includes(l.product.slice(0, 8)) && (!l.value || t.includes(l.value)), `${l.product} ${l.value}`);
    assert.match(t, /Page 1 of 1/); assert.match(t, /Manufacturing Inventory Statement/); assert.doesNotMatch(t, /bank|certif|digest|infographic/i);
  }
});

test("a long statement paginates with a repeating header and correct page count", async () => {
  const doc = edit(await get("dept"), (d) => { const base = d.rows.filter((r) => r.stage === "WIP")[0]; d.rows = Array.from({ length: 140 }, (_, i) => ({ ...base, row_key: `k${i}`, batch_number: `L${i}` })); d.selected_stages = ["WIP"]; d.excluded_stages = ["FG_BULK", "BOTTLED"]; d.stage_totals = { WIP: "1.00" }; d.statement_total = "1.00"; });
  const pdf = ST.statementPdf(doc, ["WIP"]), t = pdfOf(pdf), pages = Number(/Page 1 of (\d+)/.exec(t)[1]);
  assert.ok(pages >= 3); assert.equal((t.match(/Manufacturing Inventory Statement/g) || []).length, pages, "the header repeats on every page");
  assert.ok(t.includes(`Page ${pages} of ${pages}`)); assert.ok(t.includes("L139"), "the last line is on the last page");
});

test("CSV: header, native numeric source figures (unrounded), identity columns, one row per displayed line, UTF-8 with a byte-order mark, formula text neutralised", async () => {
  const doc = await get("dept"), st = ST.statementOf(doc, ALL), raw = Buffer.from(ST.statementCsv(doc, ALL));
  assert.deepEqual([...raw.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  const all = raw.toString("utf8").replace(/^\uFEFF/, "").split("\r\n"); assert.equal(all.at(-1), "");
  const cut = all.indexOf(""), lines = [...all.slice(0, cut), ""]; // table, then a blank line and the notes that carry the valuation basis
  assert.ok(all.slice(cut + 1, -1).every((l) => l.startsWith("Note,")) && all.slice(cut + 1, -1).some((l) => /draft costing run/.test(l)));
  assert.equal(lines[0], ST.CSV_HEADER.join(","));
  const nLines = ST.statementLines(st).length;
  assert.equal(lines.length - 2, nLines, "one CSV row per displayed row, subtotals included");
  const c = lines.find((l) => l.split(",")[3] === "A101").split(",");
  assert.deepEqual([c[1], c[3], c[5], c[6], c[7], c[8]], ["Work in process", "A101", "120.125", "L", "85.3333333", "10250.6666667"]);
  for (const l of lines.slice(1, -1).slice(0, st.rows.filter((x) => x.stage === "WIP").length)) { const cells = l.split(","); for (const i of [5, 7, 8]) assert.match(cells[i], /^-?\d+(\.\d+)?$/); }
  const nasty = edit(doc, (d) => { d.rows[0].product_name = '=HYPERLINK("x"), "q"'; d.rows[1].product_name = "Kalka, Gulika\nline"; });
  const out = Buffer.from(ST.statementCsv(nasty, ALL)).toString("utf8");
  assert.match(out, /"'=HYPERLINK\(""x""\), ""q"""/); assert.match(out, /"Kalka, Gulika line"/);
  assert.equal(ST.fileStem(doc, ["WIP", "BOTTLED"]), "SASV-Manufacturing-Inventory-2026-11-WIP-BOTTLED");
});

test("no module of the departmental statement carries bank, certification, trial, XLSX or infographic interface wording", async () => {
  const { readFileSync } = await import("node:fs");
  for (const f of ["periodic-reporting-statement.js"]) {
    const src = readFileSync(new URL(`../../../public/shared/js/${f}`, import.meta.url), "utf8");
    const ui = src.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n").replace(/BANK_CONTRACT|BANK_MANUFACTURING_CLOSE_V1|bank_issue_allowed|bank_total(_exact)?|bank = |bank &&|\bbank\b(?= \?)|bank\)/g, "");
    assert.doesNotMatch(ui.replace(/"[^"]*bank[^"]*total or an issue right[^"]*"/, ""), /certif|trial|xlsx|infographic|digest/i);
  }
  const ui = readFileSync(new URL("../../../public/shared/js/periodic-reporting.js", import.meta.url), "utf8");
  assert.doesNotMatch(ui, /ei_periodic_manufacturing_trial|openStageDialog|runTrial|data-act="trial"/);
});

test("an unestablished stage is stated, never zero; available stages stay reportable; valuation basis is a footer", async () => {
  const doc = await get("dept-nowip"), st = ST.statementOf(doc, ALL);
  assert.equal(st.state, "OK"); assert.equal(st.complete, false); assert.equal(st.grand, null);
  assert.ok(!st.rows.some((r) => r.stage === "WIP"));
  assert.match(text(ST.statementHtml(doc, ALL)), /Work in process is not established for this month-end \(no month end capture\)\. It is not zero/);
  assert.match(text(ST.statementHtml(doc, ALL)), /latest successful draft costing run.*not approved/);
  const pdf = pdfOf(ST.statementPdf(doc, ALL)); assert.match(pdf, /not established/); assert.match(pdf, /draft costing run/);
  // A stage claimed not established while carrying lines, or complete totals over it, is refused.
  const bad = structuredClone(doc); bad.sections.wip.data.totals_complete = true;
  assert.equal(ST.statementOf(bad, ALL).state, "INVALID");
  const bad2 = structuredClone(doc); bad2.sections.wip.data.stage_status.FG_BULK = { status: "NOT_ESTABLISHED", reason: "X" };
  assert.equal(ST.statementOf(bad2, ALL).state, "INVALID");
});

test("a standard-cost WIP estimate is never an evidenced value: separate label, no total, stated in the screen, PDF and CSV", async () => {
  const doc = await get("dept-wipest"), st = ST.statementOf(doc, ALL);
  assert.equal(st.state, "OK"); assert.equal(st.complete, false); assert.equal(st.grand, null);
  const wip = ST.tableModel(st).filter((r) => r.stage === "Work in process");
  assert.ok(wip.length && wip.every((r) => /^[\d,]+(\.\d+)?$/.test(r.value) && /Standard-cost estimate; not an evidenced value/.test(r.remarks)));
  assert.equal(ST.statementLines(st).find((l) => l.t === "grand"), undefined); assert.ok(ST.noticeLines(st).some((n) => /^No complete total is shown: /.test(n)));
  const html = text(ST.statementHtml(doc, ALL));
  assert.match(html, /Work in process is a standard batch cost estimate, not an evidenced inventory value; it is in no total/);
  assert.match(html, /No complete total is shown: .*work in process is only a standard-cost estimate/);
  assert.match(pdfOf(ST.statementPdf(doc, ALL)), /standard batch cost estimate/);
  const csv = Buffer.from(ST.statementCsv(doc, ALL)).toString("utf8");
  assert.match(csv, /Standard-cost estimate; not an evidenced value/); assert.match(csv, /Note,"?Work in process is a standard batch cost estimate/);
  // Presenting an estimate as evidenced, or a stage total over an estimated stage, is refused.
  const bad = (f) => { const d = structuredClone(doc); f(d.sections.wip.data); return ST.statementOf(d, ALL); };
  assert.equal(bad((d) => { d.rows[0].value_exact = d.rows[0].estimated_value; }).state, "INVALID");
  assert.equal(bad((d) => { d.stage_totals.WIP = d.statement_total ?? { __t: "1" }; }).state, "INVALID");
  assert.equal(bad((d) => { d.stage_status.WIP.complete = true; }).state, "INVALID");
  assert.equal(bad((d) => { d.rows[0].value_basis = "EVIDENCED_INVENTORY"; }).state, "INVALID");
});

// Owner acceptance 19 Dec 2026: production statement numeric tokens reach 120 characters; the lossless parser must not cut them at 64.
test("production-length numeric tokens (up to 120 characters) parse exactly: every stage selection renders the same figures as the short form", async () => {
  const pad = (t) => t.replace(/(\d+\.\d{3,})(?=[,}\]])/g, (m) => m + "0".repeat(Math.max(0, 118 - m.length)));
  for (const state of ["dept", "bank"]) for (const sel of ST.stageCombinations()) {
    const base = mk({ wipState: state }), wide = createMock({ wipState: state });
    const longApi = createReportApi({ getToken: async () => "t", transport: async (req) => { const r = await wide.transport(req); return typeof r?.text === "string" ? { ...r, text: pad(r.text) } : r; } });
    const a = ST.statementOf((await base.api.document("wip", END, { stages: sel })).doc, sel);
    const rawText = [];
    const b = ST.statementOf((await longApi.document("wip", END, { stages: sel })).doc, sel);
    assert.equal(b.state, a.state, `${state} ${sel}`); assert.equal(a.state, "OK");
    const shownOnly = (m) => m.map(({ raw, ...x }) => x);
    assert.deepEqual(shownOnly(ST.tableModel(b)), shownOnly(ST.tableModel(a)), `${state} ${sel}: figures unchanged by trailing-zero tokens`);
    assert.deepEqual(ST.totalsRows(b), ST.totalsRows(a));
    void rawText;
  }
});

test("refusal wording: a WIP-only refusal says what the server requires; other selections keep the neutral message", () => {
  assert.match(ST.refusalMessage("55000", ["WIP"]), /WIP-only statement.*approved, reconciled close/);
  assert.match(ST.refusalMessage("55000", ["WIP", "FG_BULK"]), /no manufacturing inventory statement for this month yet/);
  assert.match(ST.refusalMessage("55000"), /no manufacturing inventory statement for this month yet/);
});
