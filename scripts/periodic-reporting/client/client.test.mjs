// Client contract/API tests against the in-repo mock of the six server RPCs (synthetic fixtures only).
// Run: node --test scripts/periodic-reporting/client/client.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createMock } from "./mock-server.mjs";
import { createReportApi } from "../../../public/shared/js/periodic-reporting-api.js";
import * as C from "../../../public/shared/js/periodic-reporting-contract.js";
import { winAnsi } from "../../../public/shared/js/periodic-reporting-pdf.js";

const mk = (o) => { const m = createMock(o); return { m, api: createReportApi({ getToken: async () => "t", transport: m.transport }) }; };

test("period rules: ends are valid and archive limit enforced", () => {
  assert.equal(typeof C.defaultEnd, "function");
  const d = C.defaultEnd("daily"); assert.match(d, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(C.periodProblem("monthly", "2026-11-29")); assert.ok(!C.periodProblem("monthly", "2026-11-30"));
});

test("lossless decimals keep exact tokens", () => {
  const v = C.parseLossless('{"a":45.186848771929824,"b":[37104397.448750615]}');
  assert.equal(String(v.a), "45.186848771929824");
  assert.equal(String(v.b[0]), "37104397.448750615");
});

test("pdf text is single-byte safe; ₹ and ▲▼ are kept for vector drawing, dashes map to cp1252", () => {
  assert.equal(winAnsi("₹5 · x"), "₹5 · x");
  assert.equal(winAnsi("a — b"), "a \x97 b");
  assert.ok(/^[\x20-\xff\u20b9\u25b2\u25bc]*$/.test(winAnsi("₹ — ▲ 日本")));
});

test("monthly on-demand document is complete, creates nothing and is one request", async () => {
  const { m, api } = mk({ wipState: "certified" });
  const r = await api.document("monthly", "2026-11-30");
  assert.equal(r.doc.generation_state, "ON_DEMAND");
  assert.equal(r.doc.audience, "REQUESTER_ONLY");
  assert.equal(r.doc.sections.pipeline.data.rows.length, 2683);
  assert.equal(r.doc.sections.material_shortages.data.rows.length, 6582);
  for (const stale of ["snapshot_id", "publication_state", "published_at"]) assert.equal(stale in r.doc && r.doc[stale] !== null && r.doc[stale] !== undefined, false, stale + " is not part of an on-demand document");
  assert.deepEqual(m.st.calls.map((c) => c.name), ["ei_periodic_report_document_v1"]);
  assert.equal(m.st.snapshots.size, 0, "nothing is stored on the server");
});

test("the client API has no snapshot generation, frozen retrieval, paging or publication calls", () => {
  const { api } = mk({});
  for (const gone of ["generate", "retrieveFrozen", "retrieveManifest", "publish", "isGenerating"]) assert.equal(gone in api, false, gone);
});

test("WIP document refused (55000) without an approved close is classified, not retried", async () => {
  const { m, api } = mk({ wipState: "none" });
  await assert.rejects(() => api.document("wip", "2026-11-30"), (e) => e.kind === "wip-gate" && e.code === "55000");
  assert.equal(m.st.calls.filter((c) => c.name === "ei_periodic_report_document_v1").length, 1);
});

test("a view-only account is refused (42501) and the error clears local state", async () => {
  const { api } = mk({ caps: "viewer" });
  await assert.rejects(() => api.document("daily", C.defaultEnd("daily")), (e) => e.kind === "denied" && e.clearState === true);
});

test("an invalid or open period is refused (22023)", async () => {
  const { api } = mk({});
  await assert.rejects(() => api.document("daily", "2999-01-01"), (e) => e.kind === "invalid");
});

test("WIP exact numeric tokens survive the on-demand document", async () => {
  const { api } = mk({ wipState: "certified" });
  const r = await api.document("wip", "2026-11-30");
  assert.equal(String(r.doc.sections.wip.data.totals[3]), "37104397.448750615");
});

// ---- the executive briefing (WhatsApp infographic and the PDF's opening page) -----------------------------------------------------------
import { briefingHtml, briefingCards, inrWords, ORG_NAME, STAGE_LABEL, narrative } from "../../../public/shared/js/periodic-reporting-brief.js";

for (const kind of ["daily", "weekly", "monthly"]) {
  test(`${kind} briefing: organisation, title and date only; one card per EI lens; no alerts, internal ids or database states`, async () => {
    const { api } = mk({});
    const end = C.defaultEnd(kind);
    const { doc } = await api.document(kind, end);
    const html = briefingHtml(doc);
    const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    assert.ok(text.includes(ORG_NAME));
    assert.ok(text.includes(C.KINDS[kind].title));
    assert.deepEqual(briefingCards(doc).map((c) => c.id).sort(), ["fg", "finance", "materials", "production", "sales"], "a card for each relevant lens");
    assert.doesNotMatch(text, /sasv:|report_id|Alert|attention|TRANSFERRED_ONLY|NOT_INITIATED|FG_BULK|Work in Process/i);
    assert.doesNotMatch(html, /pr-mast-kick|pr-badge|pr-chip/);
    assert.match(text, /Recorded sales value for the (day|week|month)/);
    assert.match(text, /(lakh|crore)/);
    assert.ok(html.length < 12000, "compact");
  });
}

test("money in words, units and stage labels", () => {
  assert.equal(inrWords(696000), "₹6.96 lakh");
  assert.equal(inrWords(76200000), "₹7.62 crore");
  assert.equal(inrWords(12345), "₹12,345");
  assert.equal(inrWords(null), "not available");
  assert.equal(STAGE_LABEL.TRANSFERRED_ONLY, "Transfer to finished goods recorded");
  assert.doesNotMatch(Object.values(STAGE_LABEL).join(" "), /complete|finished\b(?! goods)/i, "no stage claims completion");
});

test("narrative is built from returned figures and states no completion", async () => {
  const { api } = mk({});
  const { doc } = await api.document("weekly", C.defaultEnd("weekly"));
  const n = narrative(doc);
  assert.match(n.sales, /Recorded sales for/); assert.match(n.production, /does not by itself show a batch is complete/);
});

// ---- annexures in the PDF: all portrait A4 ----------------------------------------------------------------------------------------------
import { buildAnnexures } from "../../../public/shared/js/periodic-reporting-annex.js";
import { managementPdf } from "../../../public/shared/js/periodic-reporting-export.js";
for (const kind of ["daily", "monthly"]) {
  test(`${kind} PDF annexures are all portrait A4, with signed amounts and singular headings`, async () => {
    const { api } = mk({});
    const { doc } = await api.document(kind, C.defaultEnd(kind));
    const ann = buildAnnexures(doc);
    assert.ok(ann.length >= 5);
    const terr = ann.find((a) => a.id === "annex-territory");
    assert.equal(terr.cols[0].h, "Territory");
    assert.ok(terr.rows.every((r) => !/^₹/.test(r[1]) && !/^₹/.test(r[5])), "unit is in the header, amounts carry no stray symbol");
    const bytes = await managementPdf({ doc, execHtml: "", annexures: ann, part: "annexures" });
    const txt = Buffer.from(bytes).toString("latin1");
    const boxes = [...txt.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map((m) => `${m[1]}x${m[2]}`);
    assert.ok(boxes.length >= ann.length);
    assert.deepEqual([...new Set(boxes)], ["595.28x841.89"], "every page is portrait");
  });
}

// ---- past-due batches short of raw or packing material ------------------------------------------------------------------------------------
import { dueShortage, pipelineVm } from "../../../public/shared/js/periodic-reporting-model.js";
import { buildReportPdf } from "../../../public/shared/js/periodic-reporting-report.js";
test("past-due batches are counted once each against recorded RM and PM physical shortages; the PDF is a vector report with proof", async () => {
  const { api } = mk({});
  const { doc } = await api.document("daily", C.defaultEnd("daily"));
  const due = pipelineVm(doc).pastDue;
  assert.ok(due.length >= 3);
  const rows = doc.sections.material_shortages.data.rows;
  const add = (x, kind, assessment = "PHYSICAL_SHORTAGE") => rows.push({ assessment, kind, product_name: x.product, batch_number: x.batch, material: "Test material", uom: "Kg", required: 1, ready: 0, available: 0, shortage: 1 });
  add(due[0], "RM"); add(due[0], "RM"); add(due[0], "PM"); add(due[1], "RM"); add(due[2], "PM", "RECEIVING_BACKED");
  const ds = dueShortage(doc);
  assert.equal(ds.rm, 2, "two batches have an RM shortage, each counted once");
  assert.equal(ds.pm, 1, "only a physical-shortage PM line counts");
  assert.equal(ds.either, 2);
  const bytes = buildReportPdf({ doc, annexures: buildAnnexures(doc) });
  const txt = Buffer.from(bytes).toString("latin1");
  assert.ok(!/\/Subtype \/Image/.test(txt), "no raster images in the PDF");
  assert.ok(/Proof of reported figures/.test(txt) && /Agrees/.test(txt));
  assert.ok(/Page 1 of \d+/.test(txt));
});

// ---- generation eligibility mirrors the full server contract (daily included) ----------------------------------------------------------------------
test("generation needs Debtor KYC export whenever Debtor KYC is visible, for every kind", () => {
  const base = { entry: { edit: true }, specialized: { export: { view: true }, kyc: { view: true }, kyc_export: { view: false, edit: false } }, lenses: { finance: { view: true } }, controls: { finance_export: true } };
  for (const kind of ["daily", "weekly", "monthly"]) {
    const r = C.issuerRights(base, kind);
    assert.equal(r.canIssue, false, kind);
    assert.deepEqual(r.missing, ["Debtor KYC export access"]);
    assert.equal(C.issuerRights({ ...base, specialized: { ...base.specialized, kyc_export: { view: true } } }, kind).canIssue, true, `${kind} with the export role`);
  }
  assert.equal(C.issuerRights({ ...base, specialized: { export: { view: true }, kyc: { view: false } } }, "daily").canIssue, true, "no Debtor KYC access, nothing extra needed");
  assert.equal(C.issuerRights(base, "wip").canIssue, true, "the WIP statement is outside the Debtor KYC export check");
});

// ---- unmapped territory is shown as it is, with an explanatory note --------------------------------------------------------------------------
import { isUnmapped, UNMAPPED_TERRITORY_NOTE, rankRows } from "../../../public/shared/js/periodic-reporting-model.js";
test("an unmapped leading territory is kept and explained as pending Debtor KYC updates", async () => {
  const { api } = mk({});
  const { doc } = await api.document("daily", C.defaultEnd("daily"));
  const rows = doc.sections.sales_territory.data.rows;
  const top = [...rows].sort((a, b) => Number(b.current?.sales_value) - Number(a.current?.sales_value))[0];
  assert.equal(briefingCards(doc).find((c) => c.id === "sales").note, "", "no note when the leader is mapped");
  top.key = null; top.label = "Unresolved or missing";
  assert.ok(isUnmapped(rankRows(doc, "sales_territory").rows.find((r) => /unresolved/i.test(r.label))));
  const card = briefingCards(doc).find((c) => c.id === "sales");
  assert.equal(card.note, UNMAPPED_TERRITORY_NOTE);
  assert.ok(card.rows.some((r) => r.label === "Leading territory" && /Unresolved or missing/.test(r.value)), "the row is not skipped");
  assert.match(UNMAPPED_TERRITORY_NOTE, /Debtor KYC updates are still in progress/);
});
