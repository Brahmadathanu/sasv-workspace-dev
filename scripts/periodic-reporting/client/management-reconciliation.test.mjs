// Export-content reconciliation for the management reports: screen, infographic (the PNG's source) and PDF carry the same disclosures; one stage palette; the export-time footer.
import test from "node:test";
import assert from "node:assert/strict";
import { createMock } from "./mock-server.mjs";
import { createReportApi } from "../../../public/shared/js/periodic-reporting-api.js";
import * as C from "../../../public/shared/js/periodic-reporting-contract.js";
import * as M from "../../../public/shared/js/periodic-reporting-model.js";
import { story } from "../../../public/shared/js/periodic-reporting-story.js";
import { detailHtml } from "../../../public/shared/js/periodic-reporting-detail.js";
import { briefingHtml } from "../../../public/shared/js/periodic-reporting-brief.js";
import { buildReportPdf } from "../../../public/shared/js/periodic-reporting-report.js";
import { buildAnnexures } from "../../../public/shared/js/periodic-reporting-annex.js";

const text = (h) => h.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/\s+/g, " ");
const pdfOf = (b) => [...Buffer.from(b).toString("latin1").matchAll(/\(((?:[^()\\]|\\.)*)\) Tj/g)].map((m) => m[1].replace(/\\([()\\])/g, "$1")).join(" ");
const get = async (kind, opts = { final: true }) => { const m = createMock(opts); const api = createReportApi({ getToken: async () => "t", transport: m.transport }); return (await api.document(kind, C.defaultEnd(kind))).doc; };
const plain = (doc) => JSON.parse(JSON.stringify(doc, (k, v) => (v && v.token !== undefined ? v.token : v)));
const exportedAt = new Date("2026-12-21T09:05:00Z");
const surfaces = (doc, ex = exportedAt) => {
  const s = story(doc, {}, {}), screen = text(`${s.headlines || ""} ${s.areas.join(" ")} ${detailHtml(doc, "sales")} ${detailHtml(doc, "materials")}`);
  return { screen, info: text(briefingHtml(doc, { exportedAt: ex })), pdf: pdfOf(buildReportPdf({ doc, annexures: buildAnnexures(doc), exportedAt: ex })) };
};

for (const kind of ["daily", "weekly", "monthly"]) {
  test(`${kind}: no contradictions; stale source, unmapped sales and Indirect-materials status read the same on screen, infographic and PDF`, async () => {
    const doc = await get(kind), v = surfaces(doc);
    for (const [name, t] of Object.entries(v)) {
      assert.match(t, /Consumables stock is stale/, `${name}: stale consumables evidence`);
      // the infographic omits sales source coverage and indirect-material priority (issue 641 design, sections 6.5 and 7)
      if (name !== "info") assert.match(t, /312 of 5,400/, `${name}: unmapped sales disclosed`);
      if (name !== "info") assert.match(t, /Indirect materials[^.]*(priority not established|Consumables stock update pending|Priority data unavailable)/i, `${name}: Indirect materials are never ranked by an alert the evidence does not support`);
      assert.doesNotMatch(t, /no recorded mandatory requirement basis/i, `${name}: no blanket contradiction`);
      assert.doesNotMatch(t, /Packing-material priority is not established/i, `${name}: packing-material priority is established in this evidence`);
      assert.doesNotMatch(t, /\bundefined\b|\bNaN\b|\[object/, name);
    }
    assert.match(v.pdf, /Exported on 21 Dec 2026, 02:35 PM IST/, "the PDF footer");
    assert.match(v.info, /Exported on 21 Dec 2026, 02:35 PM IST/, "the infographic footer");
    assert.doesNotMatch(text(briefingHtml(doc)), /Exported on/, "the on-screen briefing is not an export");
  });
  test(`${kind}: a partly observed sales period is never described as complete, on any surface`, async () => {
    const doc = plain(await get(kind)), cov = doc.sections.sales_coverage.data;
    cov.latest_mapped_date = new Date(Date.parse(doc.to) - 2 * 86400000).toISOString().slice(0, 10);
    const obs = M.salesObservation(doc);
    assert.equal(obs.complete, false); assert.ok(obs.observed < obs.total);
    const v = surfaces(doc);
    for (const [name, t] of Object.entries(v)) assert.match(t, name === "info" ? /Sales evidence (through \d[^·]*· )?\d+ of \d+ days observed/ : /days? observed|observed/i, `${name}: observed-day coverage is stated`);
    assert.doesNotMatch(v.screen, /complete (period|sales)|all days observed/i);
  });
}

test("a fully observed period states no coverage gap, and sales observation is absent without coverage evidence", async () => {
  const doc = await get("weekly");
  assert.equal(M.salesObservation(doc).complete, true);
  const none = plain(doc); delete none.sections.sales_coverage;
  assert.equal(M.salesObservation(none), null);
});

test("one stage palette: the PDF's stage fills are the shared colours and the infographic classes map to the same hex values", async () => {
  const doc = await get("monthly"), bytes = Buffer.from(buildReportPdf({ doc, annexures: buildAnnexures(doc) })).toString("latin1");
  const rg = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3).replace(/0+$/, "").replace(/\.$/, "")).join(" ");
  const pw = M.productionView(doc), mx = pw.matrix;
  const states = mx.rows.filter((r) => r.batches > 0).map((r) => r.state);
  assert.ok(states.length >= 2);
  for (const s of states) assert.ok(bytes.includes(`${rg(M.STAGE_HEX[s])} rg`), `PDF uses ${s}'s shared fill`);
  const html = briefingHtml(doc);
  for (const s of states) assert.ok(html.includes(`pb-t-${M.PIPELINE_STYLE[s]}`), `infographic uses ${s}'s shared class`);
});
