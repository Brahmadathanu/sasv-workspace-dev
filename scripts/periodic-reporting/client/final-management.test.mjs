// Final client package: management reports (Daily, Weekly, Monthly) read the deployed material priority, requirement exception, source freshness, activity-state and unmapped-sales contracts.
// Screen (story and detail), PDF and brief carry the same figures. Synthetic fixtures built from the 20 Dec 2026 read-back.
import test from "node:test";
import assert from "node:assert/strict";
import { createMock } from "./mock-server.mjs";
import { createReportApi } from "../../../public/shared/js/periodic-reporting-api.js";
import * as C from "../../../public/shared/js/periodic-reporting-contract.js";
import * as E from "../../../public/shared/js/periodic-reporting-evidence.js";
import { story, priorityHtml } from "../../../public/shared/js/periodic-reporting-story.js";
import { detailHtml } from "../../../public/shared/js/periodic-reporting-detail.js";
import { briefingCards } from "../../../public/shared/js/periodic-reporting-brief.js";
import { buildReportPdf } from "../../../public/shared/js/periodic-reporting-report.js";
import { buildAnnexures } from "../../../public/shared/js/periodic-reporting-annex.js";

const S = (doc, o = {}) => { const v = story(doc, {}, o); return `${v.headlines || ""} ${v.areas.join(" ")}`; };
const D = (doc, id) => detailHtml(doc, id);
const text = (h) => h.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/\s+/g, " ");
const pdfOf = (bytes) => [...Buffer.from(bytes).toString("latin1").matchAll(/\(((?:[^()\\]|\\.)*)\) Tj/g)].map((m) => m[1].replace(/\\([()\\])/g, "$1")).join(" ");
const get = async (kind, opts = { final: true }) => { const m = createMock(opts); const api = createReportApi({ getToken: async () => "t", transport: m.transport }); return (await api.document(kind, C.defaultEnd(kind))).doc; };
const mutate = (doc, fn) => { const d = JSON.parse(JSON.stringify(doc, (k, v) => (v && v.token !== undefined ? v.token : v))); fn(d.sections.material_shortages.data.material_priority_v1); return d; };

for (const kind of ["daily", "weekly", "monthly"]) {
  test(`${kind}: material priorities, requirement exceptions, stale source and unmapped sales read the same on screen, detail and PDF`, async () => {
    const doc = await get(kind), pv = E.priorityView(doc, 5);
    assert.deepEqual(pv.kinds.map((k) => [k.kind, k.assessed, k.actionable, k.deficit, k.competing]), [["RM", 295, 248, 120, 128], ["PM", 350, 265, 150, 115]]);
    assert.equal(pv.exc.evidence, 369); assert.equal(pv.exc.recipe, 2); assert.equal(pv.exc.pack, 10);
    const sh = text(S(doc)), dt = text(D(doc, "materials")), pdf = pdfOf(buildReportPdf({ doc, annexures: buildAnnexures(doc) }));
    assert.match(sh, /248 of 295 batches assessed need attention: 120 with a recorded stock deficit, 128 competing/);
    assert.match(sh, /265 of 350 batches assessed need attention: 150/);
    assert.match(sh, /not a verified physical shortage/i);
    assert.match(sh, /2 with no recorded recipe/); assert.match(sh, /10 with no packing-material basis/);
    assert.match(sh, /Indirect Materials & Utilities: IND stock update pending/);
    assert.match(sh, /Indirect Materials & Utilities stock is stale: last recorded 12 Dec 2026 \(8 days old\)/);
    assert.match(sh, /₹?18\.3 lakh|18\.30 lakh|18,30,000|1\.83 crore/i, "the unmapped value is disclosed in the sales story");
    assert.match(sh, /312 of 5,400 raw rows/);
    for (const [label, t] of [["detail", dt]]) {
      assert.match(t, /248/, label); assert.match(t, /265/, label); assert.match(t, /Cow ghee/, label); assert.match(t, /Amber bottle 200 ml/, label); assert.match(t, /Neem oil/, label);
      assert.match(t, /Indirect Materials & Utilities stock is stale/, label); assert.match(t, /Indirect Materials & Utilities: IND stock update pending/, label);
      assert.match(t, /Commit packing material for packing now/, label); assert.match(t, /Correct the stock record/, label);
      assert.match(t, /No action yet: packing comes at a later stage/, label);
    }
    // Issue 641: the PDF shows material shortages only from the supply contract; this server has none, so it says so and never substitutes the queue counts.
    assert.match(pdf, /Material shortages could not be assessed/); assert.doesNotMatch(pdf, /batches assessed need attention/);
    assert.match(pdf, /Indirect Materials & Utilities stock is stale/); assert.match(pdf, /Indirect Materials & Utilities: IND stock update pending/);
    assert.match(pdf, /Neem oil/, "stock records to correct are listed in Annexure C");
    assert.match(pdf, /312/); assert.match(pdf, /5,400/);
    const card = briefingCards(doc).find((c) => c.id === "materials"), cardText = JSON.stringify(card);
    assert.match(JSON.stringify(briefingCards(doc).find((c) => c.id === "sales")), /Sales not mapped to a product/); assert.match(dt + text(D(doc, "sales")), /Sales not mapped/);
    assert.match(cardText, /248 of 295/); assert.match(cardText, /IND priority/); assert.match(cardText, /Indirect Materials & Utilities stock is stale/);
  });
}

test("requirement exceptions: each kind's categories add up to the batches assessed, and a batch is never called a verified physical shortage", async () => {
  const pv = E.priorityView(await get("monthly"), 5);
  assert.equal(pv.exc.pm.reduce((a, c) => a + c.n, 0), 369); assert.equal(pv.exc.rm.reduce((a, c) => a + c.n, 0), 369);
  assert.equal(pv.exc.pm.find((c) => c.code === "LATER_STAGE_PACKING").actionNeeded, false);
  assert.equal(pv.exc.pm.find((c) => c.code === "RESIDUAL_BULK_DISPOSITION").action, "Decide whether to pack, blend or dispose of the residual bulk");
  assert.ok(pv.exc.rm.every((c) => c.n > 0), "empty categories are not listed");
  const all = text(priorityHtml(await get("monthly"), false));
  assert.doesNotMatch(all.replace(/not a verified physical shortage/gi, ""), /physical shortage/i);
});

test("an inconsistent priority or exception block is refused whole: no figure, one plain sentence", async () => {
  const doc = await get("daily");
  const bad1 = mutate(doc, (p) => { p.kinds[0].actionable_batches = 999; });
  const v1 = E.priorityView(bad1, 5); assert.equal(v1.kinds.length, 0); assert.match(v1.invalid[0], /do not reconcile/);
  const bad2 = mutate(doc, (p) => { p.requirement_exceptions.rm_batches_by_category.STOCK_RECORD_EXCEPTION = 5; });
  assert.equal(E.priorityView(bad2, 5).exc, null); assert.match(E.priorityView(bad2, 5).invalid.join(" "), /requirement exception counts do not reconcile/);
  const bad3 = mutate(doc, (p) => { p.contract = "SOMETHING_ELSE"; }); assert.match(E.priorityView(bad3, 5).invalid[0], /not in the expected form/);
  assert.ok(!/248/.test(text(priorityHtml(bad1, false))));
});

test("an earlier server (no final contracts) shows none of it and nothing breaks", async () => {
  const doc = await get("daily", {}); assert.equal(E.priorityView(doc, 5), null);
  const sh = text(S(doc)); assert.doesNotMatch(sh, /Material priorities|stale|raw rows/);
  assert.ok(buildReportPdf({ doc, annexures: buildAnnexures(doc) }).length > 1000);
});

for (const kind of ["daily", "weekly", "monthly"]) {
  test(`${kind}: production activity keeps an established zero apart from an unavailable source, on screen, detail and PDF`, async () => {
    const zero = await get(kind, { final: true, activity: "ESTABLISHED_ZERO" }), un = await get(kind, { final: true, activity: "UNAVAILABLE" }), obs = await get(kind, { final: true, activity: "OBSERVED" });
    const pz = pdfOf(buildReportPdf({ doc: zero, annexures: buildAnnexures(zero) })), pu = pdfOf(buildReportPdf({ doc: un, annexures: buildAnnexures(un) })), po = pdfOf(buildReportPdf({ doc: obs, annexures: buildAnnexures(obs) }));
    assert.match(text(S(zero)), /none recorded; source current/); assert.match(pz, /none recorded; source current/);
    assert.match(text(D(zero, "production")), /none recorded; source current/);
    assert.match(text(S(un)), /not yet confirmed/i); assert.match(pu, /not yet confirmed/); assert.match(pu, /so this is not a confirmed zero/); assert.doesNotMatch(pu, /none recorded/);
    assert.match(text(D(un, "production")), /not yet confirmed/);
    assert.doesNotMatch(po, /none recorded; source current|Bulk received\s+not available/);
    const cardU = JSON.stringify(briefingCards(un).find((c) => c.id === "production")); assert.match(cardU, /not yet confirmed/); assert.doesNotMatch(cardU, /none recorded/);
  });
}

test("a stale source is shown with its own date; a current source is not flagged", async () => {
  const fr = E.sourceFreshness(await get("monthly"));
  assert.deepEqual(fr.sources.map((s) => [s.label, s.state, s.at]), [["Indirect Materials & Utilities", "STALE", "2026-12-12"], ["IND fuel", "CURRENT", "2026-12-20"], ["Packing Materials", "CURRENT", "2026-12-20"], ["Raw Materials", "CURRENT", "2026-12-20"]]);
  assert.equal(E.freshnessNotes(fr).length, 1);
});
