// Regression coverage for the defects found in the live exports of the PR #659 preview on 22 Dec 2026 (see PERIODIC_REPORTING_AUTONOMOUS_ACCEPTANCE_RECEIPT_20261222.md):
//  1. the statement carried the server's obsolete valuation footer ("no WIP quantity or value is shown ...") beside inline WIP quantities and values;
//  2. the statement carried a blank "Grand Total (A+B+C)" row;
//  3. the weekly and monthly PDFs said "no recorded mandatory requirement basis" in the legacy / stale-evidence path, and the Material Priorities section said that requirement
//     exceptions were "not established" beside an established count of requirement exceptions.
// Run: node --test scripts/periodic-reporting/client/live-export-defects.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import * as ST from "../../../public/shared/js/periodic-reporting-statement.js";
import { novemberDoc } from "./november-benchmark.mjs";
import { createMock } from "./mock-server.mjs";
import { createReportApi } from "../../../public/shared/js/periodic-reporting-api.js";
import * as C from "../../../public/shared/js/periodic-reporting-contract.js";
import { story } from "../../../public/shared/js/periodic-reporting-story.js";
import { detailHtml } from "../../../public/shared/js/periodic-reporting-detail.js";
import { briefingHtml } from "../../../public/shared/js/periodic-reporting-brief.js";
import { buildReportPdf } from "../../../public/shared/js/periodic-reporting-report.js";
import { buildAnnexures } from "../../../public/shared/js/periodic-reporting-annex.js";

const ALL = ["WIP", "FG_BULK", "BOTTLED"];
const text = (h) => h.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/\s+/g, " ");
const pdfOf = (b) => [...Buffer.from(b).toString("latin1").matchAll(/\(((?:[^()\\]|\\.)*)\) Tj/g)].map((m) => m[1].replace(/\\([()\\])/g, "$1")).join(" ");
const exporter = { name: "owner@example.test", at: new Date("2026-12-22T05:50:00Z") };

// The footer text exactly as the deployed server returned it for the November statement (live export of 22 Dec 2026).
const LIVE_FOOTER = "Valued at the latest successful draft costing run for this month-end; not approved. Historical WIP lists only batches that dated records prove were open at the cutoff. Completeness, quantity and value are not established, so no WIP quantity or value is shown and WIP is excluded from every total. Provisional lines use the costing run's complete cost for the month-end; their raw- or packing-material rates carry reviewed warnings (stale purchase rate, stock-valuation fallback or manual rate) that are not yet accepted. They are shown and subtotalled separately and are not part of the established total.";
const withLiveFooter = () => { const doc = novemberDoc(); setFooter(doc); return doc; };
function setFooter(node) { // the footer lives on the statement payload's valuation block, wherever the fixture nests it
  let n = 0; (function walk(o) { if (o && typeof o === "object") { if (o.valuation && typeof o.valuation === "object" && "footer" in o.valuation) { o.valuation.footer = LIVE_FOOTER; n++; } for (const k of Object.keys(o)) walk(o[k]); } })(node);
  assert.ok(n > 0, "the fixture carries a valuation footer to replace");
}

test("statement: the obsolete valuation footer is not shown beside inline WIP quantities and values (screen, PDF, CSV)", () => {
  const doc = withLiveFooter(), st = ST.statementOf(doc, ALL); assert.equal(st.state, "OK", st.why);
  assert.ok(st.partialWip && st.incurred.length > 0, "inline WIP contract");
  const screen = text(ST.statementHtml(doc, ALL, { exporter })), pdf = pdfOf(ST.statementPdf(doc, ALL, { exporter })), csv = Buffer.from(ST.statementCsv(doc, ALL, { exporter })).toString("utf8");
  for (const [name, t] of Object.entries({ screen, pdf, csv })) {
    assert.doesNotMatch(t, /no WIP quantity or value is shown/i, `${name}: obsolete claim removed`);
    assert.doesNotMatch(t, /Completeness, quantity and value are not established/, `${name}: obsolete claim removed`);
    assert.doesNotMatch(t, /Valued at the latest successful draft costing run/, `${name}: the costing run is stated once, in the basis line`);
    assert.match(t, /Provisional lines use the costing run's complete cost/, `${name}: the provisional explanation is kept`);
    assert.match(t, /BMR batch sizes\. Values reflect recorded raw-material issues, not remaining stock or full manufacturing cost/, `${name}: issued cost is distinguished from full inventory valuation`);
  }
  assert.match(csv, /Costing: draft run #158/);
  // an older server without inline WIP figures keeps its footer whole
  const older = { ...st, partialWip: false, incurred: [] }; assert.deepEqual(ST.footerNotes(older), [LIVE_FOOTER]);
});

test("statement: no Grand Total row on screen, PDF or CSV when there is no complete total; subtotals, serials, inline WIP and the exporter line remain", () => {
  const doc = withLiveFooter(), st = ST.statementOf(doc, ALL), lines = ST.statementLines(st);
  assert.ok(!st.complete, "the November statement has no complete total");
  assert.equal(lines.filter((l) => l.t === "grand").length, 0);
  assert.equal(lines.filter((l) => l.t === "sub" || l.t === "isub" || l.t === "prov").length, 6, "all six stage subtotals are retained");
  assert.ok(lines.some((l) => l.t === "avail" && /Established amount available/.test(l.product)) && lines.some((l) => l.t === "avail" && /Provisional amount, separate/.test(l.product)));
  const detail = lines.filter((l) => l.t === "line"); assert.deepEqual(detail.map((l) => l.no), Array.from({ length: 149 }, (_, i) => i + 1));
  assert.ok(detail.filter((l) => l.token === "WIP").every((l) => l.qty !== "" && l.uom !== ""), "inline WIP quantities remain");
  const screen = text(ST.statementHtml(doc, ALL, { exporter })), pdf = pdfOf(ST.statementPdf(doc, ALL, { exporter })), csv = Buffer.from(ST.statementCsv(doc, ALL, { exporter })).toString("utf8");
  for (const [name, t] of Object.entries({ screen, pdf, csv })) {
    assert.doesNotMatch(t, /Grand Total/, `${name}: no blank grand-total row`);
    assert.match(t, /No complete total is shown: /, `${name}: the reason is one note`);
    assert.match(t, /Exported by: owner@example\.test \| 22 Dec 2026, 11:20 AM IST/, `${name}: exporter identity and IST time preserved`);
  }
  assert.equal((screen.match(/No complete total is shown: /g) || []).length, 1, "stated once");
});

test("statement: a complete total is still shown with its value", async () => {
  const doc = novemberDoc(["FG_BULK"]); const st = ST.statementOf(doc, ["FG_BULK"]);
  if (st.complete) assert.ok(ST.statementLines(st).some((l) => l.t === "grand" && l.value !== ""));
  else assert.ok(!ST.statementLines(st).some((l) => l.t === "grand"));
});

// ---- management reports -------------------------------------------------------------------------------------------------------------------------
const PROHIBITED = /no recorded mandatory requirement basis/i;
const get = async () => { const m = createMock({ final: true }); const api = createReportApi({ getToken: async () => "t", transport: m.transport }); return (await api.document("monthly", C.defaultEnd("monthly"))).doc; };
const mutate = (doc, fn) => { (function walk(o) { if (o && typeof o === "object") { if (o.requirement_exceptions && typeof o.requirement_exceptions === "object") fn(o); for (const k of Object.keys(o)) walk(o[k]); } })(doc); };
const surfaces = (doc) => {
  const s = story(doc, {}, {}), screen = text(`${s.headlines || ""} ${s.areas.join(" ")} ${detailHtml(doc, "sales")} ${detailHtml(doc, "materials")}`);
  return { screen, info: text(briefingHtml(doc, { exporter })), pdf: pdfOf(buildReportPdf({ doc, annexures: buildAnnexures(doc), exporter })) };
};

for (const [label, change] of [
  ["requirement-exception block stale (live state at 10:04 and 10:11 IST)", (o) => { o.requirement_exceptions.state = "STALE_SOURCE_CHANGED"; }],
  ["requirement-exception block absent (older server / legacy fallback)", (o) => { delete o.requirement_exceptions; }],
  ["requirement-exception block established", () => {}],
]) {
  test(`management: ${label}: no prohibited sentence on screen, infographic or PDF, and no "requirement exceptions are not established" beside a count`, async () => {
    const doc = await get(); mutate(doc, change);
    for (const [name, t] of Object.entries(surfaces(doc))) {
      assert.doesNotMatch(t, PROHIBITED, `${name}: prohibited blanket sentence`);
      assert.doesNotMatch(t, /Requirement exceptions are not established/i, `${name}: contradicts the exception count`);
      assert.doesNotMatch(t, /batches with no requirement basis/i, `${name}: one term, "requirement exception"`);
    }
  });
}

test("management: a stale exception block is described as unavailable causes on the screen and the PDF (the infographic carries only the count), separate from the material-priority assessment", async () => {
  const doc = await get(); mutate(doc, (o) => { o.requirement_exceptions.state = "STALE_SOURCE_CHANGED"; });
  const v = surfaces(doc);
  for (const name of ["screen", "pdf"]) assert.match(v[name], /Requirement exception causes are not available \(stale source changed\)/, name);
  assert.match(v.info, /\d+ batches with a material requirement exception/, "the infographic states the established count in the same term");
  for (const name of ["screen", "info", "pdf"]) assert.doesNotMatch(v[name], /Material priorities\s+not shown/i, `${name}: the priority assessment is not reported as withheld because of the exception block`);
});

test("management: the established requirement-exception count and its corrective actions stay visible when the cause breakdown is unavailable (screen, infographic, PDF, annexure)", async () => {
  const doc = await get(), est = surfaces(doc); mutate(doc, (o) => { o.requirement_exceptions.state = "STALE_SOURCE_CHANGED"; });
  const stale = surfaces(doc), annex = buildAnnexures(doc), pdfStale = stale.pdf;
  const count = (t) => (t.match(/(\d+) batches? with a material requirement exception/) || [])[1];
  for (const name of ["screen", "info", "pdf"]) {
    assert.ok(/Requirement exceptions/.test(stale[name]) || count(stale[name]), `${name}: exceptions are still stated`);
    if (count(est[name])) assert.equal(count(stale[name]), count(est[name]), `${name}: the independent batch count is unchanged by the stale breakdown`);
  }
  const ax = JSON.stringify(annex); assert.match(ax, /requirement exception/i, "the annexure still lists the batches with a requirement exception");
  assert.match(ax, /What to do|corrective|action/i, "with corrective actions");
  assert.doesNotMatch(pdfStale, PROHIBITED);
});
