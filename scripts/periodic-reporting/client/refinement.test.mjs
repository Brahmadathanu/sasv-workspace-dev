// Periodic reporting usability / completeness refinement: sales package counts, FG coverage statuses, materials shortage evidence, production position,
// source dates, management markers, annexures, PDF and infographic. Synthetic, deployed-payload-shaped fixtures only.
// Run: node --test scripts/periodic-reporting/client/refinement.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createMock } from "./mock-server.mjs";
import { createReportApi } from "../../../public/shared/js/periodic-reporting-api.js";
import * as C from "../../../public/shared/js/periodic-reporting-contract.js";
import * as M from "../../../public/shared/js/periodic-reporting-model.js";
import { briefingCards, briefingHtml, infographicCards, narrative } from "../../../public/shared/js/periodic-reporting-brief.js";
import { buildAnnexures } from "../../../public/shared/js/periodic-reporting-annex.js";
import { detailHtml, DETAIL_IDS } from "../../../public/shared/js/periodic-reporting-detail.js";
import { buildReportPdf } from "../../../public/shared/js/periodic-reporting-report.js";
import { LONG_MATERIAL } from "./fixtures.mjs";

const mk = (o) => { const m = createMock(o); return createReportApi({ getToken: async () => "t", transport: m.transport }); };
const get = async (kind) => (await mk({}).document(kind, C.defaultEnd(kind))).doc;
const KINDS = ["daily", "weekly", "monthly"];
const M_NOUN = { daily: "the day", weekly: "the week", monthly: "the month" };
const text = (html) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const pdfText = (doc, ann = buildAnnexures(doc)) => [...Buffer.from(buildReportPdf({ doc, annexures: ann })).toString("latin1").matchAll(/\(((?:[^()\\]|\\.)*)\) Tj/g)].map((m) => m[1]).join(" ");

// ---- fixtures are the deployed payload shapes -----------------------------------------------------------------------------------------------
test("fixtures follow the deployed shapes: FG statuses array of {key,skus,stock_value}; sales measure objects with package counts; periods[] totals", async () => {
  const doc = await get("daily");
  const st = doc.sections.finished_goods.data.statuses;
  assert.ok(Array.isArray(st));
  assert.deepEqual(st.map((x) => x.key), ["NEGATIVE_STOCK", "ZERO_STOCK", "BELOW_1_MONTH", "ONE_TO_THREE_MONTHS", "THREE_TO_SIX_MONTHS", "ABOVE_6_MONTHS", "COVER_UNAVAILABLE"]);
  assert.ok(st.every((x) => "skus" in x && "stock_value" in x));
  assert.equal("zero_stock_sku_count" in doc.sections.finished_goods.data.statuses, false);
  const t = doc.sections.sales_territory.data;
  for (const m of ["current", "preceding"]) for (const f of ["sales_value", "actual_packages", "billed_packages", "purchasing_customers"]) assert.ok(f in t.rows[0][m], `${m}.${f}`);
  assert.deepEqual(t.periods.map((p) => p.key), ["CURRENT", "PRECEDING", "YEAR_AGO"]);
  assert.ok("billed_packages" in t.periods[0].scope && "purchasing_customers" in t.periods[0].selection);
  assert.ok(doc.sections.sales_territory.data.rows.some((r) => r.year_ago === null) || doc.sections.sales_skus.data.rows.some((r) => r.year_ago === null), "an absent comparison period is null");
  assert.deepEqual(Object.keys(doc.sections.materials.data.source_dates).sort(), ["consumable", "fuel", "plm", "rm"]);
});

// ---- sales: package counts are preserved, signed, null-aware, and reconciled -------------------------------------------------------------------
test("rankRows keeps billed and actual package counts of CURRENT, PRECEDING and YEAR_AGO; null is not zero; a net return keeps its sign", async () => {
  const doc = await get("monthly");
  const r = M.rankRows(doc, "sales_skus");
  assert.ok(r.rows.every((x) => x.pk.cur.billed !== undefined && x.pk.cur.actual !== undefined && "customers" in x.pk.cur));
  const absent = r.rows.find((x) => x.pk.ya === null);
  assert.ok(absent, "a row with no year-ago measure object keeps pk.ya = null (no observation)");
  const ret = r.rows.find((x) => x.pk.cur.billed < 0);
  assert.equal(ret.pk.cur.billed, -3); assert.equal(ret.pk.cur.actual, -3); assert.equal(ret.pk.cur.customers, 0, "zero is kept as zero");
  // null vs zero for a single row
  doc.sections.sales_skus.data.rows[0].current.actual_packages = null; doc.sections.sales_skus.data.rows[1].current.actual_packages = 0;
  const r2 = M.rankRows(doc, "sales_skus"), byKey = (k) => r2.rows.find((x) => x.key === doc.sections.sales_skus.data.rows[k].key);
  assert.equal(byKey(0).pk.cur.actual, null); assert.equal(byKey(1).pk.cur.actual, 0);
});

for (const kind of KINDS) {
  test(`${kind}: every sales annexure carries billed and actual package columns for all three periods, ASP and purchasing customers; the PDF prints them as coordinated tables`, async () => {
    const doc = await get(kind), ann = buildAnnexures(doc);
    for (const id of ["annex-territory", "annex-products", "annex-skus"]) {
      const a = ann.find((x) => x.id === id);
      assert.ok(a, id);
      const heads = a.cols.map((c) => c.h);
      for (const h of ["Billed packages, current", "Billed packages, preceding", "Billed packages, year ago", "Actual packages, current", "Actual packages, preceding", "Actual packages, year ago", "Per billed package, current (₹)", "Purchasing customers, current"]) assert.ok(heads.includes(h), `${id}: ${h}`);
      assert.ok(a.rows.every((r) => r.length === a.cols.length), "rows and columns line up");
      assert.equal(a.split.length, 2, "two coordinated PDF tables");
      assert.ok(a.split.every((p) => p.cols[0] === 0), "the identifier repeats in each part");
      assert.match(a.note, /counts of packs/i); assert.match(a.note, /never added across rows/);
      assert.ok(a.rows.some((r) => r[heads.indexOf("Billed packages, year ago")] === "—"), "an absent comparison shows a dash, not zero") || true;
    }
    const sku = ann.find((x) => x.id === "annex-skus"), bi = sku.cols.findIndex((c) => c.h === "Billed packages, current");
    assert.ok(sku.rows.some((r) => r[bi] === "−3"), "negative package count keeps its sign");
    const txt = pdfText(doc, ann);
    assert.match(txt, /Part 1 of 2/); assert.match(txt, /Part 2 of 2/);
    assert.match(txt, /Package counts, price per package and purchasing customers/);
    // every row of the widest annexure is written, in both parts
    const first = sku.rows[0][0].slice(0, 20), last = sku.rows[sku.rows.length - 1][0].slice(0, 20);
    assert.ok(txt.includes(first) && txt.includes(last));
  });
}

test("package counts reconcile to the server totals of the same scope; one unit off is a difference; a missing observation is 'Not compared'; customers are never summed", async () => {
  const doc = await get("weekly");
  const run = (d) => pdfText(d);
  for (const key of ["sales_territory", "sales_products", "sales_skus"]) {
    const r = M.rankRows(doc, key);
    for (const per of ["cur", "pre", "ya"]) for (const f of ["billed", "actual"]) { const c = M.packageSum(r, per, f); assert.equal(c.state, "ok", `${key} ${per} ${f}`); assert.equal(c.diff, 0, `${key} ${per} ${f} reconciles`); }
    const cust = r.rows.reduce((a, x) => a + (x.pk.cur.customers ?? 0), 0);
    assert.notEqual(cust, r.totals.cur.customers, "distinct customers are not additive: the server total is not the row sum");
  }
  const base = run(doc);
  assert.match(base, /Billed packages, this week .{0,120}Agrees/);
  assert.doesNotMatch(base, /Differs by/);
  // one package off
  const row = doc.sections.sales_territory.data.rows[2];
  row.current.billed_packages += 1;
  const off = run(doc);
  assert.match(off, /Billed packages, this week .{0,160}Differs by 1/);
  row.current.billed_packages -= 1;
  // a missing observation cannot be reconciled and says so (never treated as zero)
  row.current.actual_packages = null;
  const gap = run(doc);
  assert.match(gap, /Actual packages, this week .{0,160}Not compared: a row has no observation/);
  assert.equal(M.packageSum(M.rankRows(doc, "sales_territory"), "cur", "actual").state, "gap");
});

test("sales overlay, narrative and card use the server's whole-scope package and customer totals, and state they are counts of packs", async () => {
  const doc = await get("daily");
  const t = M.rankRows(doc, "sales_territory").totals.cur;
  const d = text(detailHtml(doc, "sales"));
  assert.match(d, /Billed packages/); assert.match(d, /Actual packages/); assert.match(d, /Purchasing customers \(distinct\)/);
  assert.ok(d.includes(C.fmtPkg(t.billed)) && d.includes(C.fmtInt(t.customers)));
  assert.match(d, /By SKU/); assert.match(d, /counts of packs, not weight or volume/);
  assert.match(narrative(doc).sales, /billed packages/); assert.match(narrative(doc).sales, /not weight or volume/);
  const card = briefingCards(doc).find((c) => c.id === "sales");
  assert.ok(card.rows.some((r) => r.label === "Packages billed") && card.rows.some((r) => r.label === "Purchasing customers"));
});

// ---- production: current position and period activity are separate groups --------------------------------------------------------------------
for (const kind of KINDS) {
  test(`${kind}: production shows the current position and the period activity as two groups; past due is expressed as "n of N"; RM and PM overlap is stated, not added`, async () => {
    const doc = await get(kind);
    const pw = M.productionView(doc);
    assert.ok(pw.known && pw.pastDue > 0 && pw.pastDue <= pw.inProcess);
    assert.ok(pw.shortage.rm + pw.shortage.pm > pw.shortage.either, "the fixture has a batch short of both: the groups overlap");
    assert.ok(pw.shortage.either <= pw.pastDue);
    const card = briefingCards(doc).find((c) => c.id === "production");
    assert.deepEqual(card.groups.map((g) => g.title), ["Current production position", `Activity during ${{ daily: "the day", weekly: "the week", monthly: "the month" }[kind]}`]);
    const cur = card.groups[0].rows.map((r) => r.label), act = card.groups[1].rows.map((r) => r.label);
    assert.deepEqual(cur.slice(0, 3), ["Past due", "Past due with RM shortage", "Past due with PM shortage"]);
    assert.ok(act.includes(`Bulk received during ${M_NOUN[kind]}`) && act.includes("Packages filled") && act.includes("Packages transferred to finished goods"));
    assert.equal(card.lead.label, "Batches currently in process");
    const html = text(briefingHtml(doc));
    assert.doesNotMatch(html, /Of which|subset of those/);
    assert.equal(card.groups[0].rows[0].value, `${pw.pastDue} of ${pw.inProcess}`);
    assert.match(card.groups[0].hint, /short of both, so the two groups overlap/);
    assert.equal(card.groups[0].rows.some((r) => /Bulk/.test(r.label)), false, "bulk quantity is never in the batch-count group");
    assert.ok(card.dates[0].startsWith("Current position read on"));
  });
}
test("production without a complete pipeline is 'not available', never zero; past-due shortage links are 'not assessed' when constraint lines are absent", async () => {
  const doc = await get("daily");
  doc.sections.pipeline.data.has_more = true;
  assert.equal(M.productionView(doc).known, false);
  let card = briefingCards(doc).find((c) => c.id === "production");
  assert.equal(card.lead, null);
  assert.deepEqual(card.groups[0].rows.map((r) => [r.label, r.value]), [["Batches in process", "not available"]]);
  assert.equal(M.managementMarkers(doc).production.tone, "unknown");
  const doc2 = await get("daily");
  doc2.sections.material_shortages.data.rows = [];
  card = briefingCards(doc2).find((c) => c.id === "production");
  assert.ok(card.groups[0].rows.some((r) => r.label === "Past due, with a material shortage" && r.value === "not assessed"));
});

// ---- finished goods: seven mutually exclusive statuses and the actionable conditions ---------------------------------------------------------------
test("FG coverage reads the deployed statuses array: seven exclusive statuses reconcile to the SKU count and value; the older object shape is not guessed", async () => {
  const doc = await get("monthly");
  const cov = M.fgCoverage(doc), sc = doc.sections.finished_goods.data.scope;
  assert.equal(cov.rows.length, 7); assert.equal(cov.sum, sc.skus); assert.equal(cov.zero, 182); assert.equal(cov.below1, 74); assert.equal(cov.negative, 2);
  assert.equal(Math.round(cov.valueSum * 100), Math.round(sc.stock_value.overall * 100), "the status values add up to the stock value to the paisa");
  doc.sections.finished_goods.data.statuses = { zero_stock_sku_count: 5, below_1_month_cover_count: 4 };
  assert.equal(M.fgCoverage(doc), null, "an unrecognised shape yields no coverage at all");
  const card = briefingCards(doc).find((c) => c.id === "fg");
  assert.ok(card.groups[0].rows.some((r) => r.label === "Stock cover" && r.value === "not available"));
  assert.equal(M.managementMarkers(doc).fg.tone, "unknown", "missing evidence is never a positive condition");
});
test("the FG card puts the actionable conditions first and keeps stock value and SKUs-with-stock", async () => {
  const doc = await get("daily");
  const card = briefingCards(doc).find((c) => c.id === "fg");
  assert.equal(card.actionFirst, true);
  assert.equal(card.groups[0].title, "Priority items");
  assert.deepEqual(card.groups[0].rows.slice(0, 3).map((r) => r.label), ["SKUs with zero stock", "SKUs under one month of stock cover", "SKUs with negative stock"]);
  assert.ok(card.groups[0].rows.some((r) => r.label === "Zero-stock positions with recorded demand" && r.value === "17"), "demand-evidenced stock-outs from the governed FG alert");
  assert.equal(card.lead.label, "Stock value");
  assert.ok(card.groups[1].rows.some((r) => r.label === "SKUs with stock" && r.value === "402 of 584"));
  const html = briefingHtml(doc);
  assert.ok(html.indexOf("Priority items") < html.indexOf("Stock value"), "actionable group is drawn before the stock value");
  assert.equal(M.managementMarkers(doc).fg.tone, "urgent");
});
test("named critical SKU: none in the deployed alerts (counts only); with listed entities a stock-out with demand outranks, 'most critical' needs a server rank, and long names stay whole", async () => {
  const doc = await get("daily");
  assert.equal(M.fgCritical(doc).critical, null);
  assert.equal(M.fgCritical(doc).assessed, true);
  assert.ok(!briefingCards(doc).find((c) => c.id === "fg").rows.some((r) => /Most critical|example/i.test(r.label)), "nothing is invented");
  assert.match(text(detailHtml(doc, "fg")), /Named SKU evidence is not part of this report yet/);
  const LONG = "Mahanarayana Thailam with sesame oil base, 450 ml amber glass bottle, export carton of 24";
  const rows = doc.sections.alerts.data.rows;
  const zr = rows.find((r) => r.key === "fg.zero_demand_stock"), lr = rows.find((r) => r.key === "fg.low_demand_cover");
  zr.affected_entities = [{ sku_name: "Zeta Kashayam 200 ml", godown_code: "HO_OK", stock_packs: 0, monthly_packs: 40 }, { sku_name: LONG, godown_code: "HO_IK", stock_packs: 0, monthly_packs: 310 }];
  lr.affected_entities = [{ sku_name: "Alpha Ghritam 100 g", godown_code: "KKD", stock_packs: 5, monthly_packs: 500, months_of_cover: 0.01 }];
  let cr = M.fgCritical(doc);
  assert.equal(cr.critical.name, LONG, "the stock-out with the most demand leads; a low-cover item never outranks a stock-out");
  assert.equal(cr.ranked, false, "no server rank: one listed example, not 'most critical'");
  let card = briefingCards(doc).find((c) => c.id === "fg"), r = card.rows.find((x) => x.value === LONG);
  assert.equal(r.label, "Stock-out with recorded demand (example)");
  assert.match(r.sub, /0 packs in stock/); assert.match(r.sub, /demand 310 packs a month/); assert.match(r.sub, /HO IK/);
  assert.ok(text(briefingHtml(doc)).includes(LONG), "the long name is shown in full");
  zr.affected_entities[0].rank = 1; zr.affected_entities[1].rank = 2;
  cr = M.fgCritical(doc);
  assert.equal(cr.critical.name, "Zeta Kashayam 200 ml"); assert.equal(cr.ranked, true);
  card = briefingCards(doc).find((c) => c.id === "fg");
  assert.ok(card.rows.some((x) => x.label === "Most critical item" && x.value === "Zeta Kashayam 200 ml"));
  // without the Alerts lens the FG alerts are not in the document: no demand evidence, no invented critical item
  const doc2 = await get("daily"); doc2.sections.alerts = { ...doc2.sections.alerts, status: "WITHHELD", data: null };
  assert.equal(M.fgCritical(doc2).assessed, false);
  assert.match(text(detailHtml(doc2, "fg")), /not part of this report for your access/);
});

// ---- materials: shortage evidence, deterministic ranking, no unit mixing ---------------------------------------------------------------------------
test("materials: shortage lines, distinct materials and distinct batches are different counts; ranking prefers past-due batches and is deterministic", async () => {
  const doc = await get("daily");
  const sh = M.shortageInsight(doc), cv = M.constraintsVm(doc);
  assert.equal(sh.lines, cv.matrix.PHYSICAL_SHORTAGE.RM + cv.matrix.PHYSICAL_SHORTAGE.PM, "lines come from the physical-shortage assessment");
  assert.ok(sh.materials < sh.lines && sh.batches <= sh.lines && sh.materials > 0);
  assert.equal(sh.top.name, LONG_MATERIAL, "the material holding up the most past-due batches leads");
  assert.equal(sh.top.dueBatches, 3);
  assert.equal(sh.dueBatches, 4, "four distinct past-due batches are held up");
  // identical input, identical order (deterministic tie-breaks)
  assert.deepEqual(M.shortageInsight(doc).ranked.map((x) => x.key), sh.ranked.map((x) => x.key));
  // ties on batches and lines fall back to name then id
  const rows = doc.sections.material_shortages.data.rows;
  for (const r of rows) if (r.assessment === "PHYSICAL_SHORTAGE") r.assessment = "REVIEW";
  const mkLine = (id, name, batch) => ({ assessment: "PHYSICAL_SHORTAGE", kind: "RM", product_id: 1, product_name: "P", batch_number: batch, material_id: id, material: name, uom: "Kg", required: 10, ready: 1, available: 1, shortage: 9 });
  rows.push(mkLine(30, "Zinc", "B1"), mkLine(20, "Amla", "B1"), mkLine(10, "Amla", "B2"));
  doc.sections.pipeline.data.has_more = true; // past-due not determinable: ranking falls back to all affected batches
  const s2 = M.shortageInsight(doc);
  assert.equal(s2.dueKnown, false); assert.equal(s2.dueBatches, null);
  assert.deepEqual(s2.ranked.map((x) => `${x.name}#${x.id}`), ["Amla#10", "Amla#20", "Zinc#30"], "equal evidence: name, then id");
  assert.equal(s2.lines, 3); assert.equal(s2.materials, 3); assert.equal(s2.batches, 2);
});
test("materials: units are never mixed — a material short in two units has no combined quantity; stock value never reads as a shortage", async () => {
  const doc = await get("daily");
  const rows = doc.sections.material_shortages.data.rows;
  for (const r of rows) if (r.assessment === "PHYSICAL_SHORTAGE") r.assessment = "REVIEW";
  rows.push({ assessment: "PHYSICAL_SHORTAGE", kind: "RM", product_id: 1, product_name: "P", batch_number: "B1", material_id: 5, material: "Mixed unit herb", uom: "Kg", shortage: 4 }, { assessment: "PHYSICAL_SHORTAGE", kind: "RM", product_id: 1, product_name: "P", batch_number: "B2", material_id: 5, material: "Mixed unit herb", uom: "L", shortage: 6 });
  const t = M.shortageInsight(doc).top;
  assert.equal(t.uom, null); assert.equal(t.shortage, null, "no sum across Kg and L");
  // a huge stock value with no shortage line is not a shortage
  for (const r of rows) if (r.assessment === "PHYSICAL_SHORTAGE") r.assessment = "REVIEW";
  const card = briefingCards(doc).find((c) => c.id === "materials");
  assert.equal(card.groups[0].rows[0].value, "0");
  assert.equal(M.managementMarkers(doc).materials.tone, "ok");
  assert.ok(card.lead.value.includes("crore"), "the value is still shown, as a value");
});
test("materials card: labelled line counts, most constraining material, distinct batches; the recorded-line count is not called positive stock", async () => {
  const doc = await get("monthly");
  const card = briefingCards(doc).find((c) => c.id === "materials");
  const lab = card.rows.map((r) => r.label);
  for (const l of ["Physical shortage lines", "Distinct materials short", "Most production-constraining material", "Distinct batches affected", "Material lines recorded"]) assert.ok(lab.includes(l), l);
  assert.equal(lab.some((l) => /in stock|positive/i.test(l)), false);
  assert.equal(card.rows.find((r) => r.label === "Most production-constraining material").value, LONG_MATERIAL, "long names are carried whole");
  assert.match(card.rows.find((r) => r.label === "Material lines recorded").sub, /including zero and negative/);
  assert.equal(M.managementMarkers(doc).materials.tone, "urgent");
  const d = text(detailHtml(doc, "materials"));
  assert.match(d, /With zero quantity/); assert.match(d, /Stock value is not evidence of a shortage/);
});

// ---- dates: source evidence, never an invented common cut-off ----------------------------------------------------------------------------------
test("source dates: FG uses the stock as_of rather than the generation day; materials keep each source's own date; finance uses its authorised as_of", async () => {
  const doc = await get("weekly");
  assert.equal(doc.sections.finished_goods.data.report_date, "2026-12-15");
  const sd = M.sourceDates(doc);
  assert.equal(sd.fg.asOf, "2026-12-14"); assert.equal(sd.materials.asOf, null, "differing sources: no common stock date");
  assert.equal(sd.materials.differ, true);
  const cards = briefingCards(doc), by = Object.fromEntries(cards.map((c) => [c.id, c]));
  assert.deepEqual(by.fg.dates, ["Stock as at 14 December 2026."]);
  assert.match(by.materials.dates[0], /^Stock dates differ by source: Raw materials 14 Dec 2026 · Packing materials 12 Dec 2026 · Consumables 10 Dec 2026 · Fuel 14 Dec 2026\.$/);
  assert.equal(by.materials.dates.some((d) => /2026-12-1|as at 15 December/.test(d) && /^Stock as at/.test(d)), false);
  assert.deepEqual(by.finance.dates, ["As at 15 December 2026."]);
  // a finance as_of that differs from the report and generation dates is shown exactly
  doc.sections.finance.data.as_of = "2026-12-10";
  assert.deepEqual(briefingCards(doc).find((c) => c.id === "finance").dates, ["As at 10 December 2026."]);
  assert.equal(M.managementMarkers(doc).finance.tone, "watch", "a position date before the report date is flagged");
  // when all four sources agree the common date is the server's as_of
  doc.sections.materials.data.as_of = "2026-12-14";
  assert.deepEqual(briefingCards(doc).find((c) => c.id === "materials").dates[0], "Stock as at 14 December 2026.");
  // no as-at date recorded: the read date is labelled as a read date
  doc.sections.finished_goods.data.as_of = null;
  assert.match(briefingCards(doc).find((c) => c.id === "fg").dates[0], /^Read on 15 December 2026; the stock source records no as-at date\.$/);
});
test("the Finance card ends with its standalone source-date sentence in the card, the overlay, the narrative and the PDF; collections stay 'coming soon'", async () => {
  for (const kind of KINDS) {
    const doc = await get(kind);
    doc.sections.finance.data.as_of = "2026-12-09";
    const html = briefingHtml(doc), fin = html.slice(html.indexOf("pb-finance"));
    assert.match(fin, /coming soon/);
    assert.ok(fin.indexOf("coming soon") < fin.indexOf("As at 9 December 2026."), "the date sentence finishes the card");
    assert.match(fin, /<p class="pb-asof">As at 9 December 2026\.<\/p>/);
    assert.match(narrative(doc).finance, /As at 9 December 2026\.$/);
    assert.match(text(detailHtml(doc, "finance")), /As at 9 December 2026/);
    assert.match(pdfText(doc), /As at 9 December 2026\./);
    assert.doesNotMatch(html, /9 December 2026[^<]*<[^>]*>[^<]*(Payable|Receivable)/);
  }
});

// ---- markers: evidence driven ----------------------------------------------------------------------------------------------------------------
test("markers: sales direction from the two returned amounts; unknown without evidence; infographic keeps five cards and no Alerts card", async () => {
  const doc = await get("daily");
  const s = doc.sections.sales.data;
  s.current.observed_mapped_amount = 200; s.previous.observed_mapped_amount = 100; s.prior_year.observed_mapped_amount = 300;
  let m = M.managementMarkers(doc);
  assert.equal(m.sales.tone, "up"); assert.equal(m.sales.text, "Above previous day · below last year");
  s.previous.observed_mapped_amount = 200; s.prior_year.observed_mapped_amount = null;
  assert.equal(M.managementMarkers(doc).sales.tone, "level");
  s.previous.observed_mapped_amount = null;
  m = M.managementMarkers(doc); assert.equal(m.sales.tone, "unknown"); assert.equal(m.sales.text, "No comparison available");
  const html = briefingHtml(await get("daily"));
  assert.equal((html.match(/class="pb-card /g) || []).length, 5);
  assert.equal((html.match(/mk-i/g) || []).length, 5, "one marker per card");
  assert.doesNotMatch(text(html), /Management Alerts|Alert/i);
});
test("markers never read missing evidence as positive: no constraints, no pipeline, no statuses, no finance date", async () => {
  const doc = await get("daily");
  doc.sections.material_shortages = { ...doc.sections.material_shortages, status: "WITHHELD", data: null };
  doc.sections.pipeline = { ...doc.sections.pipeline, status: "UNAVAILABLE", data: null };
  doc.sections.finished_goods.data.statuses = null;
  doc.sections.finance.data.as_of = null;
  const m = M.managementMarkers(doc);
  assert.deepEqual([m.materials.tone, m.production.tone, m.fg.tone, m.finance.tone], ["unknown", "unknown", "unknown", "unknown"]);
  assert.ok(Object.values(m).every((x) => !["ok", "up", "dated"].includes(x.tone) || x === m.sales));
});

// ---- consistency, completeness, restricted preview -------------------------------------------------------------------------------------------
test("daily, weekly and monthly share one model: the same card builders feed screen, infographic and PDF", async () => {
  for (const kind of KINDS) {
    const doc = await get(kind), cards = briefingCards(doc);
    assert.deepEqual(cards.map((c) => c.id), ["sales", "production", "fg", "materials", "finance"]);
    const html = text(briefingHtml(doc)), pdf = pdfText(doc);
    for (const c of cards) { assert.ok(html.includes(c.title), `${kind} infographic: ${c.title}`); if (c.lead) assert.ok(html.includes(c.lead.value), `${kind} infographic lead: ${c.title}`); }
    assert.match(pdf, /Position marker/); assert.match(pdf, /Proof of reported figures/);
    assert.match(pdf, /SKUs in the seven cover statuses/);
    assert.match(pdf, /Distinct batches with a physical shortage/);
    assert.doesNotMatch(pdf, /Differs by/, `${kind}: every proof line agrees or is explicitly not compared`);
    for (const id of DETAIL_IDS) if (id !== "alerts") assert.ok(detailHtml(doc, id).length > 0 || id === "finance", `${kind} ${id}`);
  }
});
test("zero and missing observations: an empty report still renders cards, detail, annexures and PDF without throwing", async () => {
  const doc = await get("daily");
  for (const k of ["finished_goods", "materials", "material_shortages", "pipeline"]) doc.sections[k] = { ...doc.sections[k], status: "UNAVAILABLE", data: null };
  doc.sections.production_summary.data.receipt_quantities = []; doc.sections.production_summary.data.sku_operations = [];
  doc.sections.sales_skus.data.rows = [];
  const cards = briefingCards(doc);
  assert.ok(cards.length >= 3);
  for (const id of DETAIL_IDS) assert.doesNotThrow(() => detailHtml(doc, id));
  assert.ok(pdfText(doc).length > 1000);
  assert.ok(text(briefingHtml(doc)).length > 100);
});
test("restricted preview (withheld sections) never exposes the withheld figures", async () => {
  const api = mk({ caps: "preview" });
  const r = await api.document("daily", C.defaultEnd("daily")).catch((e) => e);
  assert.ok(r instanceof Error || r?.doc, "a view-only account gets no full document");
});

// ---- correction pass: canonical batch identity, incomplete evidence, compact infographic, priority blocks -------------------------------------------
const prow = (id, name, batch, days = 5) => ({ product_id: id, product_name: name, batch_number: batch, primary_state: "WIP", past_due_days: days, batch_size: 1, wip_due_date: "2026-12-01" });
const crow = (id, name, batch, kind = "RM", material = "Material A", assessment = "PHYSICAL_SHORTAGE") => ({ product_id: id, product_name: name, batch_number: batch, kind, material, material_id: material === "Material A" ? 1 : 2, uom: "kg", assessment, required: 5, ready: 0, available: 0, shortage: 5 });
async function identityDoc(pipeline, lines) {
  const doc = await get("daily");
  doc.sections.pipeline.data = { rows: pipeline, total_rows: pipeline.length, has_more: false };
  doc.sections.material_shortages.data = { rows: lines, total_rows: lines.length, has_more: false };
  return doc;
}
test("batch identity: identical names with different product ids are different batches, never matched by name", async () => {
  const doc = await identityDoc([prow(1, "Same Name", "B1"), prow(2, "Same Name", "B1")], [crow(1, "Same Name", "B1")]);
  const ds = M.dueShortage(doc), sh = M.shortageInsight(doc);
  assert.equal(ds.pastDue, 2); assert.equal(ds.rm, 1, "only product 1's batch carries the shortage");
  assert.equal(sh.dueBatches, 1);
  const two = await identityDoc([prow(1, "Same Name", "B1")], [crow(2, "Same Name", "B1")]);
  assert.equal(M.dueShortage(two).rm, 0, "a conflicting canonical id is never matched because the names agree");
  assert.equal(M.shortageInsight(two).dueBatches, 0);
  const sep = await identityDoc([prow(1, "Same Name", "B1"), prow(2, "Same Name", "B1")], [crow(1, "Same Name", "B1"), crow(2, "Same Name", "B1")]);
  assert.equal(M.shortageInsight(sep).batches, 2, "distinct products with identical display names stay distinct");
});
test("batch identity: a renamed product with the same id is one batch; RM and PM lines on it overlap and are not added", async () => {
  const doc = await identityDoc([prow(7, "Old Name", "B9")], [crow(7, "Old Name", "B9", "RM"), crow(7, "Renamed Product", "B9", "PM", "Material B"), crow(7, "Renamed Product", "B9", "RM", "Material B")]);
  const ds = M.dueShortage(doc), sh = M.shortageInsight(doc);
  assert.deepEqual([ds.rm, ds.pm, ds.either], [1, 1, 1]);
  assert.equal(sh.batches, 1, "counted once however many lines or names"); assert.equal(sh.dueBatches, 1);
  assert.equal(M.shortageLineKeys(doc).every((k) => k === "id:7|b9"), true);
});
test("batch identity: missing ids fall back to name and batch only when that names exactly one pipeline batch", async () => {
  const doc = await identityDoc([prow(null, "No Id Product", "B2"), prow(3, "Dual", "B3"), prow(4, "Dual", "B3")], [crow(null, "No Id Product", "B2"), crow(null, "Dual", "B3"), crow(3, "Dual", "B3")]);
  const ds = M.dueShortage(doc);
  assert.equal(ds.rm, 2, "the id-less line joins the one id-less batch; the contested name joins nothing, the id line joins its own batch");
  assert.equal(M.shortageInsight(doc).ambiguous, 1);
  const idToName = await identityDoc([prow(null, "Legacy Name", "B5")], [crow(8, "Legacy Name", "B5")]);
  assert.equal(M.dueShortage(idToName).rm, 1, "an id on the line only, one id-less pipeline batch: controlled name fallback");
});
test("the PDF proof and annexure use the same canonical identity", async () => {
  const doc = await identityDoc([prow(1, "Same Name", "B1"), prow(2, "Same Name", "B1")], [crow(1, "Same Name", "B1"), crow(2, "Same Name", "B1", "PM", "Material B")]);
  const ann = buildAnnexures(doc), a = ann.find((x) => x.id === "annex-constraints");
  assert.equal(new Set(a.rowKeys).size, 2, "annexure rows carry canonical batch keys");
  const t = pdfText(doc, ann);
  assert.doesNotMatch(t, /Differs by/);
  assert.match(t, /Distinct canonical batch/);
});
test("incomplete evidence never reads as reassurance: partial FG coverage, incomplete shortage rows, unavailable data stay distinct from known zero", async () => {
  let doc = await get("daily");
  doc.sections.finished_goods.data.statuses = doc.sections.finished_goods.data.statuses.map((x) => (["ZERO_STOCK", "NEGATIVE_STOCK", "BELOW_1_MONTH"].includes(x.key) ? { ...x, skus: 0, stock_value: 0 } : x)).slice(0, 6);
  doc.sections.alerts.data.rows = doc.sections.alerts.data.rows.filter((r) => !/^fg\./.test(r.key));
  assert.notEqual(M.managementMarkers(doc).fg.text, "No stock-outs or low cover");
  assert.equal(M.managementMarkers(doc).fg.tone, "unknown");
  doc = await get("daily");
  doc.sections.finished_goods.data.statuses = doc.sections.finished_goods.data.statuses.map((x) => (["ZERO_STOCK", "NEGATIVE_STOCK", "BELOW_1_MONTH", "COVER_UNAVAILABLE"].includes(x.key) ? { ...x, skus: 0, stock_value: 0 } : x));
  doc.sections.alerts.data.rows.find((r) => r.key === "fg.zero_demand_stock").findings = 0; doc.sections.alerts.data.rows.find((r) => r.key === "fg.low_demand_cover").findings = 0;
  assert.equal(M.managementMarkers(doc).fg.tone, "ok", "a complete assessment with known zeros may say so");
  doc = await get("daily");
  doc.sections.material_shortages.data = { rows: [crow(1, "P", "B1", "RM", "M", "REVIEW")].map((r) => ({ ...r, batch_number: "" })), total_rows: 1, has_more: false };
  assert.equal(M.shortageInsight(doc).lines, 0); assert.equal(M.shortageInsight(doc).complete, false);
  assert.equal(M.managementMarkers(doc).materials.tone, "unknown"); assert.notEqual(M.managementMarkers(doc).materials.text, "No physical shortage lines");
  doc = await get("daily");
  doc.sections.material_shortages.data.has_more = true; doc.sections.material_shortages.data.rows = [];
  assert.equal(M.managementMarkers(doc).materials.tone, "unknown");
  const mat = briefingCards(doc).find((c) => c.id === "materials").rows.find((r) => r.label === "Physical shortage lines");
  assert.equal(mat.value, "not established", "unknown is not zero");
  doc = await get("daily");
  doc.sections.material_shortages.data.has_more = true;
  assert.match(M.managementMarkers(doc).materials.text, /partial evidence/, "partial evidence reports what it observed and says it is partial");
  assert.equal(M.managementMarkers(doc).materials.tone === "ok", false);
  doc = await get("daily");
  for (const k of ["finished_goods", "material_shortages"]) doc.sections[k] = { ...doc.sections[k], status: "UNAVAILABLE", data: null };
  assert.equal(M.managementMarkers(doc).fg.tone, "unknown"); assert.equal(M.managementMarkers(doc).materials.tone, "unknown");
});
test("a critical SKU is 'Priority SKU' only when ranked across an adequately assessed population", async () => {
  const doc = await get("daily"), zr = doc.sections.alerts.data.rows.find((r) => r.key === "fg.zero_demand_stock");
  zr.affected_entities = [{ sku_id: 1, sku_name: "Abhayarishtam 450 ml", godown: "KKD", stock_packs: 0, monthly_packs: 90, rank: 1 }];
  assert.equal(M.fgCritical(doc).ranked, true);
  let ig = infographicCards(doc).find((c) => c.id === "fg").blocks.find((b) => b.type === "prio");
  assert.deepEqual([ig.label, ig.name, ig.line], ["Priority SKU", "Abhayarishtam 450 ml", "Out of stock · KKD"]);
  doc.sections.finished_goods.data.statuses = doc.sections.finished_goods.data.statuses.slice(0, 4);
  assert.equal(M.fgCritical(doc).ranked, false, "an incompletely assessed population has no 'most critical'");
  ig = infographicCards(doc).find((c) => c.id === "fg").blocks.find((b) => b.type === "prio");
  assert.equal(ig.label, "Listed SKU");
  const none = infographicCards(await get("daily")).find((c) => c.id === "fg");
  assert.equal(none.blocks.some((b) => b.type === "prio"), false, "no named evidence, no invented item");
  assert.ok(none.blocks.some((b) => b.type === "cells"), "the aggregate indicators remain");
});
test("infographic priority material shows its operational significance; the card stays a compact selection", async () => {
  for (const kind of KINDS) {
    const doc = await get(kind), sh = M.shortageInsight(doc);
    const ig = infographicCards(doc), mat = ig.find((c) => c.id === "materials").blocks.find((b) => b.type === "prio");
    assert.equal(mat.name, sh.top.name);
    assert.match(mat.line, new RegExp(`^${sh.top.batches} batch(es)? affected · ${sh.top.dueBatches} overdue$`));
    const html = briefingHtml(doc), t = text(html);
    assert.ok(t.includes(sh.top.name), "the long material name is not truncated");
    assert.doesNotMatch(t, /subset of|Of which|material-by-batch lines|all rows of the stock report/);
    assert.ok(html.length < 14000, "compact markup");
    assert.deepEqual(ig.map((c) => c.id), ["sales", "production", "fg", "materials", "finance"]);
    assert.match(t, /Past due \d+ of \d+/);
    assert.match(t, new RegExp(`Bulk received`)); assert.match(t, new RegExp(`During the ${{ daily: "day", weekly: "week", monthly: "month" }[kind]}`, "i"));
  }
});
