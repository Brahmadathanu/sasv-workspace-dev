// Final C1 presentation refinements (issue 641): statement status/basis/observation/review/footnote, parity of screen, PDF and CSV. Synthetic fixtures only.
import test from "node:test";
import assert from "node:assert/strict";
import { createMock } from "./mock-server.mjs";
import { createReportApi } from "../../../public/shared/js/periodic-reporting-api.js";
import * as ST from "../../../public/shared/js/periodic-reporting-statement.js";

const END = "2026-11-30", ALL = ["WIP", "FG_BULK", "BOTTLED"];
const get = async (wipState, stages = ALL) => { const m = createMock({ wipState }); const api = createReportApi({ getToken: async () => "t", transport: m.transport }); return (await api.document("wip", END, { stages })).doc; };
const plain = (doc) => JSON.parse(JSON.stringify(doc, (k, v) => (v && v.token !== undefined ? v.token : v)));
const pdfText = (bytes) => [...Buffer.from(bytes).toString("latin1").matchAll(/\(((?:[^()\\]|\\.)*)\) Tj/g)].map((m) => m[1].replace(/\\([()\\])/g, "$1")).join(" ");
const pdfPages = (bytes) => (Buffer.from(bytes).toString("latin1").match(/\/Type\s*\/Page[^s]/g) || []).length;
const csvOf = (doc, sel) => Buffer.from(ST.statementCsv(doc, sel)).toString("utf8");

test("Status column is the valuation class, never the stage or sub-stage", async () => {
  const st = ST.statementOf(await get("dept_wipreview"), ALL); assert.equal(st.state, "OK", st.why);
  const m = ST.tableModel(st);
  assert.deepEqual([...new Set(m.map((r) => r.status))].sort(), ["Established", "Estimate", "Under review"]);
  assert.ok(m.filter((r) => r.token !== "WIP").every((r) => r.status === "Established"));
  assert.ok(!m.some((r) => /Bulk|Packed|In stock|In process|Raw material/.test(r.status)));
});
test("costing basis and WIP observation are stated on screen, PDF and CSV; post-cutoff batch is withheld without an invented value", async () => {
  const doc = await get("dept_wipreview"), st = ST.statementOf(doc, ALL);
  assert.match(ST.basisLine(st), /^Costing: draft run #158, rates as at month-end 30 Nov 2026 — not approved$/);
  assert.match(ST.observationLine(st), /^Work in process observed 1 Dec 2026, 00:03 IST|^Work in process observed 1 Dec 2026/);
  const held = ST.tableModel(st).find((r) => r.batch === "B207");
  assert.equal(held.status, "Under review"); assert.equal(held.qty, ""); assert.equal(held.value, ""); assert.match(held.remarks, /activity recorded after the cutoff/);
  const html = ST.statementHtml(doc, ALL);
  assert.match(html, /data-costing-basis="1"/); assert.match(html, /data-wip-observed="1"/); assert.match(html, /not a replay of the cutoff/);
  const note = ST.noticeLines(st).find((t) => /replay/.test(t)); assert.match(note, /1 batch shows work-log or stock activity/);
  assert.match(csvOf(doc, ALL), /Costing: draft run #158/); assert.match(csvOf(doc, ALL), /not a replay of the cutoff/);
  const pt = pdfText(ST.statementPdf(doc, ALL)); assert.match(pt, /Costing: draft run #158/); assert.match(pt, /Work in process observed/); assert.match(pt, /replay of the cutoff/);
  assert.equal(st.complete, false, "no WIP in a grand total");
});
test("a valid prospective WIP estimate with no flagged batch says absence of a marker is not proof", async () => {
  const st = ST.statementOf(await get("dept_wipest"), ALL); assert.equal(st.state, "OK", st.why);
  assert.ok(ST.noticeLines(st).some((t) => /absence of a marker does not prove/.test(t)));
  assert.ok(ST.tableModel(st).filter((r) => r.token === "WIP").every((r) => r.status === "Estimate"));
});
test("malformed or conflicting capture evidence is refused, never shown", async () => {
  const bad = async (fn, state = "dept_wipreview") => { const d = plain(await get(state)); fn(d.sections.wip.data); return ST.statementOf(d, ALL); };
  for (const [name, fn] of Object.entries({
    badBasis: (x) => { x.capture_cutoff_review.basis = "HISTORICAL_REPLAY"; },
    notArray: (x) => { x.capture_cutoff_review.affected_wip_keys = "B207"; },
    unknownBatch: (x) => { x.capture_cutoff_review.affected_wip_keys.push({ product_id: 99, batch_number: "ZZ" }); },
    duplicate: (x) => { x.capture_cutoff_review.affected_wip_keys.push({ product_id: 12, batch_number: "B207" }); },
    keyMissing: (x) => { x.capture_cutoff_review.affected_wip_keys = [{ product_id: 12 }]; },
    estimateOnFlagged: (x) => { const r = x.rows.find((q) => q.batch_number === "B207"); r.quantity = "60.5"; r.rate = "1"; r.estimated_value = "60.5"; },
    flaggedRowNotInReview: (x) => { x.capture_cutoff_review.affected_wip_keys = []; },
    reviewMissingButRowFlagged: (x) => { delete x.capture_cutoff_review; },
    observedGarbage: (x) => { x.capture_observed_at = "yesterday"; },
    observedNoOffset: (x) => { x.capture_observed_at = "2026-12-01T00:03:12"; },
    observedBeforeCutoff: (x) => { x.capture_observed_at = "2026-11-30T23:59:00+05:30"; },
    unknownBasis: (x) => { x.valuation.basis = "MAGIC"; },
    runWithoutId: (x) => { x.valuation.rate_run_id = null; },
  })) assert.equal((await bad(fn)).state, "INVALID", name);
  // a missing review on a statement with no flagged batch is uncertainty, stated, not an error
  const st = await bad((x) => { delete x.capture_cutoff_review; }, "dept_wipest");
  assert.equal(st.state, "OK"); assert.ok(ST.noticeLines(st).some((t) => /review was not supplied/.test(t)));
});
test("provisional lines carry a compact remark and one footnote shared by screen, PDF and CSV", async () => {
  const d = plain(await get("dept")), x = d.sections.wip.data, rows = x.rows.filter((r) => r.stage !== "WIP");
  Object.assign(rows[0], { valuation_class: "PROVISIONAL", valuation_reason: "PROVISIONAL_RATE_WITH_REVIEWED_WARNINGS", value_exact: null, value_provisional: "12.50", quantity: "5", rate: "2.5" });
  Object.assign(rows[1], { valuation_class: "PROVISIONAL", valuation_reason: "PROVISIONAL_RATE_WITH_REVIEWED_WARNINGS", value_exact: null, value_provisional: "7.50", quantity: "3", rate: "2.5" });
  x.totals_complete = false; x.statement_total = null; x.stage_totals = {};
  for (const s of Object.values(x.stage_status)) if (s.status === "AVAILABLE") s.complete = false;
  const st = ST.statementOf(d, ALL); assert.equal(st.state, "OK", st.why);
  const prov = ST.tableModel(st).filter((r) => r.status === "Provisional"); assert.equal(prov.length, 2);
  assert.ok(prov.every((r) => r.remarks === "Provisional"));
  assert.equal(ST.noticeLines(st).filter((t) => t === ST.PROVISIONAL_NOTE).length, 1);
  assert.equal((ST.statementHtml(d, ALL).match(/Provisional rates await Finance approval/g) || []).length, 1);
  assert.equal((csvOf(d, ALL).match(/Provisional rates await Finance approval/g) || []).length, 1);
  assert.match(pdfText(ST.statementPdf(d, ALL)), /Provisional rates await Finance approval\. Unavailable figures are left blank/);
});
test("all seven stage selections render with parity between screen rows, CSV rows and PDF", async () => {
  for (const sel of ST.stageCombinations()) {
    const doc = await get("dept_wipreview", sel), st = ST.statementOf(doc, sel);
    assert.equal(st.state, "OK", sel.join() + st.why);
    const lines = ST.statementLines(st), csv = csvOf(doc, sel).split("\r\n");
    assert.equal(csv[0].replace(/^\uFEFF/, ""), ST.COLUMNS.join(","));
    assert.equal(ST.csvRows(st).length, lines.length);
    const html = ST.statementHtml(doc, sel);
    assert.equal((html.match(/<tr class/g) || []).length, lines.length, sel.join());
    const pt = pdfText(ST.statementPdf(doc, sel));
    for (const l of lines.filter((q) => q.t === "sub" || q.t === "grand")) assert.ok(pt.includes(l.product.slice(0, 12)), `${sel.join()} ${l.product}`);
    assert.equal(sel.includes("WIP"), /observed 1 Dec/.test(ST.observationLine(st)), "observation only with WIP");
  }
});
test("a long set of notes paginates without clipping and keeps totals with their lines", async () => {
  const d = plain(await get("dept_wipreview")), x = d.sections.wip.data, base = x.rows.filter((r) => r.stage !== "WIP");
  for (let i = 0; i < 70; i++) x.rows.push({ ...base[i % base.length], row_key: `extra:${i}`, batch_number: `X${i}` });
  const bytes = ST.statementPdf(d, ALL), pt = pdfText(bytes);
  assert.ok(pdfPages(bytes) >= 2);
  for (const t of ST.noticeLines(ST.statementOf(d, ALL))) assert.ok(pt.includes(t.slice(0, 30)), "note present");
  assert.equal((pt.match(/Grand Total/g) || []).length, 0, "no blank grand-total row when there is no complete total");
});
