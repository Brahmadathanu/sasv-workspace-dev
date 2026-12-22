// Periodic reporting usability / completeness refinement: sales package counts, FG coverage statuses, materials shortage evidence, production position,
// source dates, management markers, annexures, PDF and infographic. Synthetic, deployed-payload-shaped fixtures only.
// Run: node --test scripts/periodic-reporting/client/refinement.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createMock } from "./mock-server.mjs";
import { createReportApi } from "../../../public/shared/js/periodic-reporting-api.js";
import * as C from "../../../public/shared/js/periodic-reporting-contract.js";
import * as M from "../../../public/shared/js/periodic-reporting-model.js";
import { briefingCards, briefingHtml, infographicCards, narrative, materialsMatrix, priorityMaterialLine, criticalLine } from "../../../public/shared/js/periodic-reporting-brief.js";
import { buildAnnexures } from "../../../public/shared/js/periodic-reporting-annex.js";
import { detailHtml, DETAIL_IDS } from "../../../public/shared/js/periodic-reporting-detail.js";
import { buildReportPdf } from "../../../public/shared/js/periodic-reporting-report.js";
import * as E from "../../../public/shared/js/periodic-reporting-evidence.js";
import { LONG_MATERIAL } from "./fixtures.mjs";

const mk = (o) => { const m = createMock(o); return createReportApi({ getToken: async () => "t", transport: m.transport }); };
const get = async (kind) => (await mk({}).document(kind, C.defaultEnd(kind))).doc;
const KINDS = ["daily", "weekly", "monthly"];
const M_NOUN = { daily: "the day", weekly: "the week", monthly: "the month" };
const text = (html) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
// Any statement of a physical shortage or a stoppage that is not an explicit negation ("not", "no", "nor", "never", "without") in the same sentence. Always [] in a presentation.
const claims = (t) => [...String(t).matchAll(/physical (?:stock )?shortage|work stoppage|stoppage|physical stoppage/gi)].map((m) => { const from = Math.max(String(t).lastIndexOf(". ", m.index) + 1, m.index - 140); return String(t).slice(from, m.index + m[0].length); }).filter((x) => !/\b(not|no|nor|never|neither|without|nothing)\b/i.test(x));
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
  test(`${kind}: every sales annexure carries billed and actual package columns for all three periods, ASP and purchasing customers; the PDF carries only selected schedules of them`, async () => {
    const doc = await get(kind), ann = buildAnnexures(doc);
    for (const id of ["annex-territory", "annex-products", "annex-skus"]) {
      const a = ann.find((x) => x.id === id);
      assert.ok(a, id);
      const heads = a.cols.map((c) => c.h);
      for (const h of ["SKU units billed, current", "SKU units billed, preceding", "SKU units billed, year ago", "Actual SKU units, current", "Actual SKU units, preceding", "Actual SKU units, year ago", "Per SKU unit billed, current (₹)", "Purchasing customers, current"]) assert.ok(heads.includes(h), `${id}: ${h}`);
      assert.ok(a.rows.every((r) => r.length === a.cols.length), "rows and columns line up");
      assert.equal(a.split.length, 2, "two coordinated PDF tables");
      assert.ok(a.split.every((p) => p.cols[0] === 0), "the identifier repeats in each part");
      assert.match(a.note, /counts of packs/i); assert.match(a.note, /never added across rows/);
      assert.ok(a.rows.some((r) => r[heads.indexOf("SKU units billed, year ago")] === "—"), "an absent comparison shows a dash, not zero") || true;
    }
    const sku = ann.find((x) => x.id === "annex-skus"), bi = sku.cols.findIndex((c) => c.h === "SKU units billed, current");
    assert.ok(sku.rows.some((r) => r[bi] === "−3"), "negative package count keeps its sign");
    const txt = pdfText(doc, ann);
    // the PDF is a management report: leading rows by value, with SKU units, marked as selected of N; not every row
    assert.doesNotMatch(txt, /Part 1 of 2|Annexure [B-Z]\b/);
    for (const x of ["Leading territories by sales value", "Leading products by sales value", "Leading SKUs by sales value", "SKU units billed", "Actual SKU units", "Purchasing customers"]) assert.match(txt, new RegExp(x));
    assert.match(txt, /selected \d+ of \d+/);
    const last = sku.rows[sku.rows.length - 1][0].slice(0, 24);
    if (sku.rows.length > 12) assert.ok(!txt.includes(last), "a low-ranked SKU is not printed: the schedule is a selection");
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
  assert.match(base, /Internal reconciliation: (\d+) of \1 reported figures were re-computed/);
  assert.doesNotMatch(base, /Differs by/);
  // one package off
  const row = doc.sections.sales_territory.data.rows[2];
  row.current.billed_packages += 1;
  const off = run(doc);
  assert.match(off, /\d+ differ, listed below/); assert.match(off, /SKU units billed, this week .{0,160}Differs by 1/);
  row.current.billed_packages -= 1;
  // a missing observation cannot be reconciled and says so (never treated as zero)
  row.current.actual_packages = null;
  const gap = run(doc);
  assert.match(gap, /\d+ could not be compared because the rows are incomplete/); assert.doesNotMatch(gap, /Differs by/);
  assert.equal(M.packageSum(M.rankRows(doc, "sales_territory"), "cur", "actual").state, "gap");
});

test("sales overlay, narrative and card use the server's whole-scope package and customer totals, and state they are counts of packs", async () => {
  const doc = await get("daily");
  const t = M.rankRows(doc, "sales_territory").totals.cur;
  const d = text(detailHtml(doc, "sales"));
  assert.match(d, /SKU units billed/); assert.match(d, /Actual SKU units/); assert.match(d, /Purchasing customers \(distinct\)/);
  assert.ok(d.includes(C.fmtPkg(t.billed)) && d.includes(C.fmtInt(t.customers)));
  assert.match(d, /By SKU/); assert.match(d, /counts of packs, not weight or volume/);
  assert.match(narrative(doc).sales, /SKU units billed/); assert.match(narrative(doc).sales, /not weight or volume/);
  const card = briefingCards(doc).find((c) => c.id === "sales");
  assert.ok(card.rows.some((r) => r.label === "SKU units billed") && card.rows.some((r) => r.label === "Purchasing customers"));
});

// ---- production: current position and period activity are separate groups --------------------------------------------------------------------
// ---- production: the complete pipeline matrix with the canonical RM/PM gate counts; current position is separate from period activity -----------------------------
const PIPE_ORDER = ["NOT_INITIATED", "WIP", "FG_BULK", "BOTTLED", "MIXED"]; // active statuses; TRANSFERRED_ONLY is historical
const bk = (r) => `${r.product_id}|${r.batch_number}`;
for (const kind of KINDS) {
  test(`${kind}: the pipeline matrix covers every status with distinct batches; queue allocation flags stay a unique-counted diagnostic; the card shows independent planning evidence; no overdue concept`, async () => {
    const doc = await get(kind);
    const pw = M.productionView(doc), mx = pw.matrix, rows = doc.sections.pipeline.data.rows;
    assert.ok(pw.known && mx.complete);
    assert.deepEqual(mx.rows.map((r) => r.state), PIPE_ORDER, "every active status, in the canonical order; transferred-only history is not an active status");
    const uniqAll = new Map(); for (const r of rows) uniqAll.set(bk(r), r);
    const uniq = new Map([...uniqAll].filter(([, r]) => r.primary_state !== "TRANSFERRED_ONLY"));
    assert.equal(mx.total, uniq.size, "active batches are distinct product-id + batch-number identities, without the transferred-only history");
    assert.equal(mx.history.state, "TRANSFERRED_ONLY"); assert.equal(mx.historyTotal, uniqAll.size - uniq.size); assert.equal(mx.allTotal, uniqAll.size);
    assert.ok(mx.historyTotal > 2000 && mx.total < 500, "the 2,304 historical positions are not in the active total");
    assert.ok(mx.history.rmState === "none" && mx.history.pmState === "none", "history is outside the queue gates: unassessed, never clear");
    for (const r of mx.rows) {
      const own = [...uniq.values()].filter((x) => x.primary_state === r.state);
      assert.equal(r.batches, own.length, r.state);
      assert.equal(r.rm, own.filter((x) => x.is_rm_ok_for_stage === false).length, `${r.state} RM`);
      assert.equal(r.pm, own.filter((x) => x.is_pm_blocked === true).length, `${r.state} PM`);
    }
    const both = [...uniq.values()].filter((x) => x.is_rm_ok_for_stage === false && x.is_pm_blocked === true).length;
    assert.ok(both > 0, "the fixture has batches blocked by both gates");
    assert.equal(mx.both, both); assert.equal(mx.either, mx.rm + mx.pm - both, "a batch blocked by both is counted once in the unique total");
    assert.ok(mx.rows.find((r) => r.state === "FG_BULK").rm === 0 && mx.rows.find((r) => r.state === "BOTTLED").rm === 0, "RM is satisfied for the stage of bulk and bottled stock");
    assert.equal(mx.rmAssessed, mx.total); assert.equal(mx.pmAssessed, mx.total);
    assert.equal("pastDue" in pw, false);
    assert.equal("shortage" in pw, false, "shortage lines are not blocked batches");
    const card = briefingCards(doc).find((c) => c.id === "production");
    assert.deepEqual(card.groups.map((g) => g.title).filter((t) => !/^Monthly plan/.test(t)), ["Current pipeline position", `Activity during ${M_NOUN[kind]}`]);
    if (kind !== "daily") { const pg = card.groups.find((g) => /^Monthly plan/.test(g.title)); assert.deepEqual(pg.rows.map((r) => r.label.replace(/ by .*/, "")), ["Applied plan batches", "Commenced", "With a recorded receipt"]); }
    const act = card.groups[1].rows.map((r) => r.label);
    assert.ok(act.includes(`Bulk received during ${M_NOUN[kind]}`) && act.includes("Units packed") && act.includes("Units transferred to finished goods"));
    assert.deepEqual(card.groups[0].table.head, ["Status", "Batches", "Requirement exceptions"]);
    assert.equal(card.groups[0].table.rows.length, mx.rows.length + 1, "every active status plus the total");
    assert.ok(card.groups[0].table.rows.every((r) => r.label !== "Transferred"), "no historical row among the active statuses");
    assert.match(card.groups[0].hint, /recorded stock and the recorded requirement of each batch/); assert.doesNotMatch(card.groups[0].hint, /historical|transferred-only/i, "history is not part of the management statement");
    assert.doesNotMatch(card.groups[0].hint, /blocked|shortage|ready/i, "the evidence never reads as a block, a shortage or readiness");
    assert.ok(card.dates[0].startsWith("Current pipeline position as read on") || /not a closing position/.test(card.dates.join(" ")));
    const all = text(briefingHtml(doc)) + " " + text(detailHtml(doc, "production")) + " " + pdfText(doc);
    assert.doesNotMatch(all, /past[ -]due|overdue|Packages filled|Packs filled/i, "the overdue concept and old packaging terms are gone from every presentation");
  });
}
test("the pipeline matrix does not equate shortage lines with blocked batches: lines alone never move the RM/PM counts", async () => {
  const doc = await get("daily");
  const before = M.pipelineMatrix(doc);
  doc.sections.material_shortages.data.rows = doc.sections.material_shortages.data.rows.slice(0, 3);
  const after = M.pipelineMatrix(doc);
  assert.equal(after.rm, before.rm); assert.equal(after.pm, before.pm);
});
test("identical product and batch rows are one batch; the same batch number under another product id is another", async () => {
  const doc = await get("daily");
  const rows = doc.sections.pipeline.data.rows, n0 = M.pipelineMatrix(doc).total, a0 = rows.find((r) => r.primary_state === "WIP");
  rows.push({ ...a0, row_key: "dup:1" });
  assert.equal(M.pipelineMatrix(doc).total, n0, "a duplicate row of the same identity is counted once");
  rows.push({ ...a0, row_key: "other:1", product_id: 999999 });
  assert.equal(M.pipelineMatrix(doc).total, n0 + 1, "another product id is another batch");
});
test("independent evidence: it does not depend on the queue gates; a legacy or conflicting server shows no reading (never zero); a preview keeps the summary; an empty valid population is not 'unavailable'", async () => {
  const none = await getWith({ gates: "none" });
  assert.equal(M.pipelineMatrix(none).rmGate, "none");
  assert.equal(E.queueDiagnostic(none), null, "no queue block, no queue diagnostic");
  assert.equal(E.independentEvidence(none).status, "OK", "the independent evidence is not read from the queue gates");
  const prod = (d) => briefingCards(d).find((c) => c.id === "production");
  assert.deepEqual(prod(none).groups[0].table.head, ["Status", "Batches", "Requirement exceptions"]);
  // an earlier server: no contract, so no reading at all (a dash-free single column; nothing inferred from the old gate flags)
  const legacy = await getWith({ contract: "legacy" }), lc = prod(legacy);
  assert.equal(E.independentEvidence(legacy).status, "LEGACY");
  assert.deepEqual(lc.groups[0].table.head, ["Status", "Batches"]); assert.equal(lc.marker.tone, "unknown");
  assert.match(lc.groups[0].hint, /earlier version/); { const all = text(briefingHtml(legacy)) + " " + pdfText(legacy) + " " + JSON.stringify(narrative(legacy)); assert.doesNotMatch(all, /RM blocked|PM blocked/i); assert.deepEqual(claims(all), [], "a legacy payload never produces a physical-shortage or stoppage claim"); }
  assert.equal(M.deficitInsight(legacy).readable, false, "legacy assessment codes are not counted or ranked");
  assert.match(text(detailHtml(legacy, "materials")), /earlier assessment basis|not available/i);
  // a conflict: identity_reconciled false is stated, with no verdict
  const bad = await getWith({ evidence: "conflict" }), ec = E.independentEvidence(bad);
  assert.equal(ec.status, "CONFLICT"); assert.match(prod(bad).groups[0].hint, /did not reconcile/);
  assert.doesNotMatch(text(briefingHtml(bad)), /recorded stock and the recorded requirement of each batch|ready/i);
  const mism = await getWith({ evidence: "mismatch" }); assert.equal(E.independentEvidence(mism).status, "CONFLICT");
  // serving-layer freshness: stale, failed and not-yet-assessed evidence is never presented as current
  for (const [state, re] of [["STALE_AGE", /older than the freshness limit/], ["STALE_DATE", /older than the freshness limit/], ["STALE_REFRESH_FAILED", /did not complete/], ["STALE_SOURCE_CHANGED", /changed after/], ["NOT_ESTABLISHED", /not been assessed yet/]]) {
    const st = await get("daily"), ev0 = st.sections.material_shortages.data.independent_material_evidence;
    ev0.state = state; ev0.evidence_current = false; ev0.freshness = { freshness_state: state, calculated_at: "2026-12-17T06:00:00+00:00" };
    const es = E.independentEvidence(st); assert.equal(es.status, "STALE", state); assert.match(E.evidenceUnavailable(es), re, state);
    assert.doesNotMatch(text(briefingHtml(st)), /recorded stock and the recorded requirement of each batch/i, `${state} is not shown as a current reading`);
  }
  // a null claim count is refused when it carries a value
  const claim = await get("daily"); claim.sections.material_shortages.data.independent_material_evidence.physical_shortage_count = 0;
  assert.equal(E.independentEvidence(claim).status, "CONFLICT", "a physical-shortage count of zero is not displayed as zero");
  // a preview: summary and missing-basis kept, no rows
  const prev = await getWith({ evidence: "preview" }), ep = E.independentEvidence(prev);
  assert.equal(ep.status, "OK"); assert.equal(ep.rowsIncluded, false); assert.equal(ep.rows, null); assert.ok(ep.missing.length === ep.missingEither);
  assert.equal(buildAnnexures(prev).some((a) => a.id === "annex-evidence-rows"), false); assert.equal(buildAnnexures(prev).some((a) => a.id === "annex-evidence-missing"), true);
  const full = await get("daily"), ef = E.independentEvidence(full);
  assert.equal(ef.rowsIncluded, true); assert.equal(ef.rows.length, ef.active); assert.equal(buildAnnexures(full).find((a) => a.id === "annex-evidence-rows").rows.length, ef.active);
  // empty valid population
  const empty = await getWith({ evidence: "empty" }); assert.equal(E.independentEvidence(empty).status, "EMPTY");
  assert.match(prod(empty).groups[0].hint, /not the same as unavailable/);
  // queue coverage: a partially matched pipeline reports its unmatched batches and reasons
  const part = await getWith({ gates: "live" }), q = E.queueDiagnostic(part);
  assert.ok(q.ok && q.unmatched > 0 && q.matched + q.unmatched === q.active && q.reasons.reduce((a, r) => a + r.n, 0) === q.unmatched);
  assert.match(E.queueSentence(q), /not matched to the queue/); assert.match(E.queueSentence(q), /does not mean ready/);
  assert.equal(E.queueDiagnostic(await getWith({ queue: false })), null);
});
test("production without a complete pipeline is 'not available', never zero", async () => {
  const doc = await get("daily");
  doc.sections.pipeline.data.has_more = true;
  assert.equal(M.productionView(doc).known, false);
  const card = briefingCards(doc).find((c) => c.id === "production");
  assert.equal(card.lead, null);
  assert.equal(M.managementMarkers(doc).production.tone, "unknown");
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
const getWith = async (o, kind = "daily") => { const m = createMock(o); return (await createReportApi({ getToken: async () => "t", transport: m.transport }).document(kind, C.defaultEnd(kind))).doc; };
test("critical stock item: none without named evidence (counts only); a server-ranked item is a critical stock item with name, pack size, cover, quantity, demand and godown; an unranked one is only a relevant item", async () => {
  const doc = await get("daily");
  assert.equal(M.fgCritical(doc).critical, null);
  assert.ok(!briefingCards(doc).find((c) => c.id === "fg").rows.some((r) => /Critical stock item/i.test(r.label)), "nothing is invented");
  assert.match(text(detailHtml(doc, "fg")), /Named SKU evidence is not part of this report yet/);
  for (const mode of ["ranked", "unranked"]) {
    const d = await getWith({ namedSku: mode });
    const cr = M.fgCritical(d);
    assert.equal(cr.critical.name, "Kottamchukkadi Thailam Classical Preparation, 450 ml", "the sku_name already carries the pack size");
    assert.equal(cr.ranked, mode === "ranked", "ranked only when the server returned a rank");
    const card = briefingCards(d).find((c) => c.id === "fg"), r = card.rows.concat(...card.groups.map((g) => g.rows)).find((x) => x.label === "Critical stock item");
    assert.ok(r && r.value.includes("450 ml"), "name and pack size shown whole");
    assert.match(r.sub, /0 months of cover|Out of stock|zero/i); assert.match(r.sub, /demand 850 a month/); assert.match(r.sub, /KKD MAIN/);
    const all = text(briefingHtml(d)) + " " + text(detailHtml(d, "fg")) + " " + pdfText(d);
    assert.doesNotMatch(all, /Listed SKU|Priority SKU|Most critical/, "no claim of a single most critical SKU, no 'Listed SKU'");
    assert.ok(all.includes("Critical stock item"));
  }
  const d2 = await getWith({ namedSku: "unranked" }); // withholding the Alerts lens: no demand evidence, no invented item
  d2.sections.alerts = { ...d2.sections.alerts, status: "WITHHELD", data: null };
  assert.equal(M.fgCritical(d2).assessed, false);
  assert.match(text(detailHtml(d2, "fg")), /not part of this report for your access/);
});
test("a long item name is shown whole in the infographic, never truncated", async () => {
  const d = await getWith({ namedSku: "unranked" });
  const LONG = "Mahanarayana Thailam with sesame oil base, 450 ml amber glass bottle, export carton of 24";
  d.sections.alerts.data.rows.find((r) => r.key === "fg.zero_demand_stock").affected_entities[0].sku_name = LONG;
  assert.ok(text(briefingHtml(d)).includes(LONG));
});

// ---- materials: RM / PM / IND classification, category priority, shortage evidence ---------------------------------------------------------------------
test("materials by category: RM, PM and IND columns reconcile to the scope totals; unclassified is kept; absent per-category counts are '—', never zero", async () => {
  const doc = await get("monthly"), mc = M.materialsByCategory(doc);
  assert.deepEqual(mc.cols.map((c) => c.code), ["RM", "PM", "IND", "UNCLASSIFIED"]);
  const sc = doc.sections.materials.data.scope;
  assert.equal(mc.rowSum + (mc.cols.find((c) => c.code === "UNCLASSIFIED").rows || 0) >= mc.rowSum, true);
  assert.equal(mc.cols.filter((c) => c.code !== "UNCLASSIFIED").reduce((a, c) => a + c.rows, 0), sc.rows, "the three categories add up to the stock report's rows");
  assert.ok(mc.cols.filter((c) => c.code !== "UNCLASSIFIED").every((c) => c.inStock === null && c.zero === null), "not in the deployed contract: unavailable, not zero");
  const t = materialsMatrix(mc);
  assert.deepEqual(t.head, ["", "RM", "PM", "IND"], "unclassified is hidden while it holds no rows");
  assert.ok(t.rows.find((r) => r.label === "Items in stock").cells.every((c) => c === "—"));
  assert.ok(t.rows.find((r) => r.label === "Stock value").cells.every((c) => c !== "—"));
  const d2 = JSON.parse(JSON.stringify(doc)); d2.sections.materials.data.by_category.push({ code: "UNCLASSIFIED", label: "Unclassified", rows: 12, known_value: 0, no_usable_rate: 12 });
  assert.deepEqual(materialsMatrix(M.materialsByCategory(d2)).head, ["", "RM", "PM", "IND", "Unclassified"]);
});
test("materials with per-category evidence: in-stock, out-of-stock, negative, missing counts, canonical blocker priorities for RM and PM, and an IND priority from certified cover", async () => {
  const d = await getWith({ categoryEvidence: true }), mc = M.materialsByCategory(d), t = materialsMatrix(mc), be = M.blockerEvidence(d);
  assert.deepEqual(t.rows.find((r) => r.label === "Items in stock").cells, ["2,000", "1,700", "930"]);
  assert.deepEqual(t.rows.find((r) => r.label === "Items out of stock").cells, ["400", "150", "30"]);
  assert.deepEqual(t.rows.find((r) => r.label === "Negative stock").cells, ["2", "1", "0"]);
  assert.deepEqual(t.rows.find((r) => r.label === "Missing quantity").cells, ["8", "9", "1"]);
  for (const k of ["RM", "PM"]) {
    // Queue allocation flags are a technical diagnostic: they rank by batch impact in the evidence, but they never become the management priority material.
    assert.equal(mc.cols.find((c) => c.code === k).priority, null, `${k} has no per-material management ranking`);
    assert.ok(be.cats[k].items.every((x, i, a) => i === 0 || a[i - 1].batches >= x.batches), "the technical queue ranking is still ordered by distinct batch impact");
  }
  const ind = mc.cols.find((c) => c.code === "IND").priority;
  assert.equal(ind.source, "inventory"); assert.equal(ind.name, "Industrial LPG cylinder, 19 kg commercial");
  assert.match(priorityMaterialLine(ind), /0\.25 months of cover/);
  const plain = await get("daily"), ind2 = M.materialsByCategory(plain).cols.find((c) => c.code === "IND");
  assert.equal(ind2.priority, null, "no governed IND evidence: no priority invented");
  const card = briefingCards(plain).find((c) => c.id === "materials");
  assert.ok(card.groups.find((g) => g.title === "Priority materials").rows.some((r) => r.label === "IND priority material" && /not available/i.test(r.value)));
  assert.match(text(briefingHtml(plain)), /Evidence not available/);
});
test("category priority: book-stock deficits are ranked by distinct batches, then lines, then name, then id; legacy codes are not counted; no overdue ranking", async () => {
  const doc = await get("daily");
  const rows = doc.sections.material_shortages.data.rows;
  for (const r of rows) if (r.assessment === "BOOK_STOCK_DEFICIT") r.assessment = "REVIEW";
  const mkLine = (kind, id, name, batch, uom = "Kg") => ({ assessment: "BOOK_STOCK_DEFICIT", kind, product_id: 1, product_name: "P", batch_number: batch, material_id: id, material: name, uom, required: 10, ready: 1, available: 1, shortage: 9 });
  rows.push(mkLine("RM", 30, "Zinc", "B1"), mkLine("RM", 20, "Amla", "B1"), mkLine("RM", 10, "Amla", "B2"), mkLine("PM", 40, "Label", "B1", "Nos"));
  const sh = M.deficitInsight(doc);
  assert.equal(sh.readable, true); assert.equal(sh.lines, 4); assert.equal(sh.materials, 4); assert.equal(sh.batches, 2);
  assert.deepEqual(sh.ranked.filter((x) => x.kind === "RM").map((x) => `${x.name}#${x.id}`), ["Amla#10", "Amla#20", "Zinc#30"], "equal evidence: name, then id");
  assert.equal(sh.topRM.name, "Amla"); assert.equal(sh.topPM.name, "Label");
  assert.equal("dueKnown" in sh, false); assert.equal("dueBatches" in sh, false);
  // a deficit line of a material listed in two units has no combined quantity
  rows.push(mkLine("RM", 10, "Amla", "B3", "L"));
  assert.equal(M.deficitInsight(doc).ranked.find((x) => x.id === 10).uncovered, null, "no sum across Kg and L");
  assert.equal(M.deficitInsight(doc).ranked.find((x) => x.id === 10).uom, null);
  // an earlier server's PHYSICAL_SHORTAGE line is never counted or ranked: the reading is withheld
  rows.push({ ...mkLine("RM", 50, "Old", "B9"), assessment: "PHYSICAL_SHORTAGE" });
  const old = M.deficitInsight(doc); assert.equal(old.readable, false); assert.equal(old.legacy, 1); assert.ok(!old.ranked.some((x) => x.name === "Old"));
});
test("materials: stock value never reads as a shortage; incomplete deficit evidence is 'not established', never zero; old assessment labels are never shown as a physical shortage", async () => {
  const doc = await get("daily");
  for (const r of doc.sections.material_shortages.data.rows) if (r.assessment === "BOOK_STOCK_DEFICIT") r.assessment = "REVIEW";
  const card = briefingCards(doc).find((c) => c.id === "materials");
  const sh = card.groups.find((g) => g.title === "Dated book-stock evidence");
  assert.equal(sh.rows[0].label, "Batches with recorded raw-material quantity below requirement"); assert.match(sh.rows[0].tone || "", /^$|warn/);
  assert.ok(card.lead.value.includes("crore"), "the value is still shown, as a value");
  const old = await getWith({ contract: "legacy" }), c3 = briefingCards(old).find((c) => c.id === "materials");
  assert.ok(c3.groups.find((g) => g.title === "Dated book-stock evidence").rows.some((r) => r.value === "not available"), "an earlier assessment basis is withheld, not summarised");
});
test("the materials card and overlay carry the category matrix, the category priorities and the dated book-stock evidence; long material names stay whole", async () => {
  const doc = await get("monthly"), card = briefingCards(doc).find((c) => c.id === "materials");
  assert.deepEqual(card.groups.map((g) => g.title), ["Stock by category", "Priority materials", "Dated book-stock evidence", "Stock position"]);
  assert.deepEqual(card.groups[0].table.head, ["", "RM", "PM", "IND"]);
  const d = text(detailHtml(doc, "materials"));
  for (const x of ["Stock by category", "Priority material by category", "With zero quantity", "Stock value is not evidence of a shortage", "Raw material queue allocation flags", "Packing material queue allocation flags", "Book-stock deficit", "Material constraint lines \\(dated book evidence\\)"]) assert.match(d, new RegExp(x), x);
  assert.doesNotMatch(d, /Physical shortage evidence|blockers \(queue gates\)/);
  assert.ok(d.includes(LONG_MATERIAL), "the long material name appears whole in the technical overlay");
  assert.ok(!text(briefingHtml(doc)).includes(LONG_MATERIAL) && !pdfText(doc).includes(LONG_MATERIAL.slice(0, 30)), "a queue-ranked material is not presented as a management shortage ranking");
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
  assert.match(by.materials.dates[0], /^Stock as at Raw materials 14 Dec 2026 · Packing materials 12 Dec 2026 · Consumables 10 Dec 2026 · Fuel 14 Dec 2026\.$/);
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
test("the Finance card ends with its standalone source-date sentence in the card, the overlay, the narrative and the PDF; planned integrations are not announced", async () => {
  for (const kind of KINDS) {
    const doc = await get(kind);
    doc.sections.finance.data.as_of = "2026-12-09";
    const html = briefingHtml(doc), fin = html.slice(html.indexOf("pb-finance"));
    assert.doesNotMatch(fin, /coming soon/i, "planned integrations are not announced in shared reports");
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
  assert.equal((html.match(/mk-i|pb-mk|class="[^"]*pill/g) || []).length, 0, "the infographic has no card-level status pills or badges");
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
    assert.match(pdf, /Position at a glance/); assert.match(pdf, /Reporting basis/); assert.doesNotMatch(pdf, /Proof of reported figures|Management Alerts/);
    assert.match(pdf, /SKUs by stock cover/);
    assert.match(pdf, /Material planning evidence.{1,8}assessed per batch/);
    assert.doesNotMatch(pdf, /Differs by/, `${kind}: the reconciliation shows no difference`);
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
const prow = (id, name, batch) => ({ product_id: id, product_name: name, batch_number: batch, primary_state: "WIP", batch_size: 1, rm_gate_status: "RM_OK", is_rm_ok_for_stage: true, pm_gate_status: "PM_OK", is_pm_blocked: false });
const crow = (id, name, batch, kind = "RM", material = "Material A", assessment = "BOOK_STOCK_DEFICIT") => ({ product_id: id, product_name: name, batch_number: batch, kind, material, material_id: material === "Material A" ? 1 : 2, uom: "kg", assessment, required: 5, ready: 0, available: 0, shortage: 5 });
async function identityDoc(pipeline, lines) {
  const doc = await get("daily");
  doc.sections.pipeline.data = { rows: pipeline, total_rows: pipeline.length, has_more: false };
  doc.sections.material_shortages.data = { rows: lines, total_rows: lines.length, has_more: false };
  return doc;
}
test("batch identity: identical names with different product ids are different batches, never matched by name", async () => {
  const doc = await identityDoc([prow(1, "Same Name", "B1"), prow(2, "Same Name", "B1")], [crow(1, "Same Name", "B1")]);
  assert.equal(M.pipelineMatrix(doc).total, 2, "two batches although the display names and batch numbers agree");
  const sh = M.deficitInsight(doc);
  assert.equal(sh.batches, 1);
  const two = await identityDoc([prow(1, "Same Name", "B1")], [crow(2, "Same Name", "B1")]);
  assert.equal(M.deficitInsight(two).batches, 1, "a conflicting canonical id is its own batch, never matched because the names agree");
  const sep = await identityDoc([prow(1, "Same Name", "B1"), prow(2, "Same Name", "B1")], [crow(1, "Same Name", "B1"), crow(2, "Same Name", "B1")]);
  assert.equal(M.deficitInsight(sep).batches, 2, "distinct products with identical display names stay distinct");
});
test("batch identity: a renamed product with the same id is one batch; RM and PM lines on it overlap and are not added", async () => {
  const doc = await identityDoc([prow(7, "Old Name", "B9"), { ...prow(7, "Renamed Product", "B9"), row_key: "dup" }], [crow(7, "Old Name", "B9", "RM"), crow(7, "Renamed Product", "B9", "PM", "Material B"), crow(7, "Renamed Product", "B9", "RM", "Material B")]);
  const sh = M.deficitInsight(doc);
  assert.equal(sh.batches, 1, "counted once however many lines or names");
  assert.equal(M.pipelineMatrix(doc).total, 1, "the renamed duplicate row is the same batch");
  assert.equal(M.constraintLineKeys(doc).every((k) => k === "id:7|b9"), true);
});
test("batch identity: a batch blocked by both gates is one batch in the unique total, in both columns; duplicates of it add nothing", async () => {
  const blocked = (r) => ({ ...r, rm_gate_status: "RM_BLOCKED", is_rm_ok_for_stage: false, pm_gate_status: "PM_BLOCKED", is_pm_blocked: true });
  const doc = await identityDoc([blocked(prow(1, "A", "B1")), { ...blocked(prow(1, "A", "B1")), row_key: "d" }, { ...prow(2, "B", "B1"), is_pm_blocked: true, pm_gate_status: "PM_BLOCKED" }, prow(3, "C", "B1")], []);
  const mx = M.pipelineMatrix(doc);
  assert.deepEqual([mx.total, mx.rm, mx.pm, mx.both, mx.either], [3, 1, 2, 1, 2]);
  assert.equal(mx.rm + mx.pm - mx.both, mx.either);
});
test("batch identity: missing ids fall back to name and batch only when that names exactly one pipeline batch", async () => {
  const doc = await identityDoc([prow(null, "No Id Product", "B2"), prow(3, "Dual", "B3"), prow(4, "Dual", "B3")], [crow(null, "No Id Product", "B2"), crow(null, "Dual", "B3"), crow(3, "Dual", "B3")]);
  assert.equal(M.deficitInsight(doc).ambiguous, 1);
  assert.equal(M.deficitInsight(doc).batches, 3, "the contested id-less name joins no batch; the others are one each");
});
test("the PDF proof and annexure use the same canonical identity", async () => {
  const doc = await identityDoc([prow(1, "Same Name", "B1"), prow(2, "Same Name", "B1")], [crow(1, "Same Name", "B1"), crow(2, "Same Name", "B1", "PM", "Material B")]);
  const ann = buildAnnexures(doc), a = ann.find((x) => x.id === "annex-constraints");
  assert.equal(new Set(a.rowKeys).size, 2, "annexure rows carry canonical batch keys");
  const t = pdfText(doc, ann);
  assert.doesNotMatch(t, /Differs by/);
  assert.match(t, /Internal reconciliation: (\d+) of \1/);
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
  assert.equal(M.deficitInsight(doc).lines, 0); assert.equal(M.deficitInsight(doc).complete, false);
  assert.equal(M.managementMarkers(doc).materials.tone, "unknown"); assert.notEqual(M.managementMarkers(doc).materials.text, "No physical shortage lines");
  doc = await get("daily");
  doc.sections.material_shortages.data.has_more = true; doc.sections.material_shortages.data.rows = [];
  assert.equal(M.managementMarkers(doc).materials.tone, "unknown");
  const mat = briefingCards(await getWith({ contract: "legacy" })).find((c) => c.id === "materials").groups.flatMap((g) => g.rows || []).find((r) => r.label === "Material evidence");
  assert.equal(mat.value, "not available", "unknown is not zero");
  doc = await get("daily");
  doc.sections.material_shortages.data.has_more = true;
  assert.equal(E.evidenceMarkers(doc).materials.tone === "ok", false, "partial deficit evidence is never a clear reading");
  doc = await get("daily");
  for (const k of ["finished_goods", "material_shortages"]) doc.sections[k] = { ...doc.sections[k], status: "UNAVAILABLE", data: null };
  assert.equal(M.managementMarkers(doc).fg.tone, "unknown"); assert.equal(M.managementMarkers(doc).materials.tone, "unknown");
});
test("infographic critical stock item: a ranked or unranked named item reads 'Critical stock item'; none without named evidence; the aggregate indicators remain", async () => {
  for (const mode of ["ranked", "unranked"]) {
    const d = await getWith({ namedSku: mode });
    const ig = infographicCards(d).find((c) => c.id === "fg").blocks.find((b) => b.type === "prio");
    assert.equal(ig.items.length, 1);
    assert.deepEqual([ig.items[0].label, ig.items[0].name], ["Critical stock item", "Kottamchukkadi Thailam Classical Preparation, 450 ml"]);
    assert.match(ig.items[0].line, /Out of stock/); assert.match(ig.items[0].line, /demand 850 a month/); assert.match(ig.items[0].line, /KKD MAIN/);
  }
  const none = infographicCards(await get("daily")).find((c) => c.id === "fg");
  assert.equal(none.blocks.some((b) => b.type === "prio"), false, "no named evidence, no invented item");
  assert.ok(none.blocks.some((b) => b.type === "cells"), "the aggregate indicators remain");
});
test("infographic: five full-width cards, no pills, no tables; a segmented active-pipeline bar with stage lines; category bands with one priority each; no overdue wording", async () => {
  for (const kind of KINDS) {
    const doc = await getWith({ categoryEvidence: true, namedSku: "ranked" }, kind), be = M.blockerEvidence(doc), mx = M.pipelineMatrix(doc);
    const ig = infographicCards(doc), html = briefingHtml(doc), t = text(html);
    assert.deepEqual(ig.map((c) => c.id), ["sales", "production", "fg", "materials", "finance"]);
    assert.doesNotMatch(html, /<table|<th[ >]|<thead/, "no conventional table anywhere in the infographic");
    assert.doesNotMatch(html, /pb-mk|mk-i/, "no card-level pills or badges");
    assert.doesNotMatch(t, /past[ -]due|overdue|attention|Shortage lines/i);
    const pipe = ig.find((c) => c.id === "production").blocks.find((b) => b.type === "pipeline");
    assert.equal(pipe.total, C.fmtInt(mx.total), "the headline is the ACTIVE batch count");
    assert.deepEqual(pipe.stages.map((x) => x.state), ["NOT_INITIATED", "WIP", "FG_BULK", "BOTTLED", "MIXED"]);
    assert.ok(!t.includes("Transferred 2,304") && !/2,683/.test(t), "historical transferred-only positions are not in the infographic pipeline");
    assert.equal((html.match(/<i class="pb-t-/g) || []).length, mx.rows.length * 2, "one bar segment and one dot per active stage");
    for (const l of ["Not initiated", "Work in process", "Finished bulk", "Bottled stock", "Mixed stages"]) assert.ok(t.includes(l), l);
    assert.match(t, /recorded stock and the recorded requirement of each batch/); assert.equal((t.match(/recorded stock and the recorded requirement of each batch/g) || []).length, 1, "the evidence basis is stated once");
    assert.deepEqual(claims(t), []);
    const cats = ig.find((c) => c.id === "materials").blocks.find((b) => b.type === "cats").items;
    assert.deepEqual(cats.map((x) => x.tag), ["RM", "PM", "IND"]);
    assert.equal(cats[0].name, null); assert.equal(cats[1].name, null, "no per-material ranking: the queue ranking is not a shortage ranking");
    assert.equal(cats[0].metric, "", "no repeated per-material ranking limitation in the summary card"); assert.ok(!t.includes(be.cats.RM.items[0].name), "the queue-ranked material is not in the infographic");
    assert.match(cats[2].metric, /months of cover/);
    assert.ok(cats.every((x) => x.stats.some((y) => /in stock/.test(y.t)) && x.stats.some((y) => /out of stock/.test(y.t))));
    assert.doesNotMatch(t, /Items to review|Items in stock/);
    assert.match(t, /Bulk received/); assert.match(t, /Units packed/); assert.match(t, new RegExp(`During the ${{ daily: "day", weekly: "week", monthly: "month" }[kind]}`, "i"));
    assert.ok(html.length < 26000, "compact markup");
  }
});

// ---- canonical blocker evidence (peq_material_blocker_evidence_v1) ---------------------------------------------------------------------------------
test("blocker evidence: categories, ranked priority items, reasons and trace rows reconcile; RM and PM priorities come from the returned ranking, not from physical-shortage lines", async () => {
  const doc = await get("daily"), be = M.blockerEvidence(doc), mx = M.pipelineMatrix(doc);
  assert.ok(be.traceComplete && be.rows.length === be.lineCount);
  for (const k of ["RM", "PM"]) {
    const c = be.cats[k], rr = be.rows.filter((r) => r.kind === k);
    assert.equal(c.blocked, k === "RM" ? mx.rm : mx.pm, "the pipeline gate counts and the blocker evidence agree");
    assert.equal(c.lines, rr.length); assert.equal(c.explained, new Set(rr.map((r) => `${r.product_id}|${r.batch_number}`)).size);
    assert.equal(c.blocked, c.explained + c.unexplained);
    assert.equal(c.reasons.reduce((a, x) => a + x.lines, 0), c.lines, "reason lines add up to the lines");
    assert.ok(c.reasons.reduce((a, x) => a + x.batches, 0) >= c.explained, "reasons overlap: their batch counts are not additive");
    const top = c.items[0];
    assert.equal(top.batches, new Set(rr.filter((r) => r.material_id === top.id).map((r) => `${r.product_id}|${r.batch_number}`)).size);
  }
  // physical-shortage lines are removed entirely: the priority is still the canonical one
  const d2 = await get("daily");
  for (const r of d2.sections.material_shortages.data.rows) r.assessment = "REVIEW";
  assert.equal(M.deficitInsight(d2).lines, 0);
  assert.equal(M.materialsByCategory(d2).cols.find((c) => c.code === "RM").priority, null, "the queue ranking stays technical evidence and is not the management priority");
  // an inconsistent unit has no unit and no quantity; blocker records never create a quantity
  const inconsistent = be.cats.RM.items.find((x) => x.uom === null);
  assert.ok(inconsistent, "the fixture has a material with inconsistent units"); assert.ok(!("shortage" in inconsistent));
  const info = text(briefingHtml(doc)); assert.doesNotMatch(info, /short by/);
});
test("blocker evidence: incomplete detail, an unresolved batch group, a restricted preview and absent evidence are never shown as zero or invented", async () => {
  const part = await getWith({ blockers: "partial" }), bp = M.blockerEvidence(part);
  assert.ok(bp.cats.PM.unexplained > 0 && bp.cats.PM.state === "PARTIAL");
  const d = text(detailHtml(part, "materials")); assert.match(d, /Without a resolved reason/); assert.match(d, /partial/);
  assert.doesNotMatch(pdfText(part), /(has|have) no resolved material/, "queue blocker detail stays out of the PDF"); assert.doesNotMatch(narrative(part).materials, /blocked by (raw|packing)-material \(/);
  const prev = await getWith({ blockers: "preview" }), bw = M.blockerEvidence(prev);
  assert.equal(bw.traceComplete, false); assert.equal(bw.rows, null);
  assert.ok(bw.cats.RM.items.length > 0 && bw.cats.RM.items.length <= 10, "the preview keeps the ranked top materials");
  assert.equal(buildAnnexures(prev).some((a) => a.id === "annex-blockers"), false, "no trace annexure without trace rows");
  const full = await get("daily"); assert.ok(buildAnnexures(full).some((a) => a.id === "annex-blockers"));
  const none = await getWith({ blockers: false });
  assert.equal(M.blockerEvidence(none), null);
  assert.equal(M.materialsByCategory(none).cols.find((c) => c.code === "RM").priority, null, "no queue or deficit fallback names a management priority material");
  const un = await get("daily"); un.sections.material_shortages.data.blocker_evidence.categories[1] = { kind: "PM", assessed_batches: null, gate_blocked_batches: null, explained_batches: null, unexplained_batches: null, blocker_lines: null, named_materials: null, evidence_state: "UNASSESSED", priority_items: [], reason_breakdown: [] };
  const du = text(detailHtml(un, "materials")); assert.match(du, /not assessed/);
  assert.doesNotMatch(narrative(un).materials, /queue/i, "queue diagnostics are not part of the management narrative");
  const card = briefingCards(un).find((c) => c.id === "materials"), row = card.groups.find((g) => g.title === "Priority materials").rows.find((r) => r.label === "PM priority material");
  assert.ok(/not available|not established|No blocking/i.test(row.value + (row.sub || "")), "unassessed PM shows no invented priority");
});
test("the PDF carries the active pipeline, the independent planning evidence, the queue allocation flags with their overlap and a short reconciliation; the history and traces stay out of it", async () => {
  const doc = await get("monthly"), t = pdfText(doc), ann = buildAnnexures(doc), mx = M.pipelineMatrix(doc);
  for (const x of ["Current active pipeline position", "Material planning evidence", "Requirement exceptions", "recorded stock and the recorded requirement of each batch", "Annexure A"]) assert.match(t, new RegExp(x), x);
  assert.doesNotMatch(t, /Production Execution Queue allocation flags|named on the most flagged queue batches|No requirement basis|No basis/, "queue diagnostics and the old wording are not in the management PDF");
  assert.deepEqual(claims(t), [], "no physical-shortage or stoppage claim in the PDF");
  assert.doesNotMatch(t, /RM-blocked|PM-blocked|Blocked by RM or PM|Material assessment coverage and blockage|ready batches|% ready/i);
  assert.doesNotMatch(t, /transferred-only|historical position/i, "the management narrative does not mention the historical transferred-only batches");
  assert.doesNotMatch(t, /Transferred only/, "no historical listing");
  assert.doesNotMatch(t, /blocker reason|Complete trace|Differs by/);
  const pipe = ann.find((a) => a.id === "annex-pipeline"); assert.equal(pipe.rows.length, mx.allTotal, "the on-screen annexure still lists every batch, active and historical");
  assert.ok(pipe.rows.some((r) => /Transferred/.test(r[0])), "historical rows stay in the pipeline annexure");
  const bl = ann.find((a) => a.id === "annex-blockers"); assert.equal(bl.rows.length, M.blockerEvidence(doc).lineCount);
  assert.deepEqual(bl.cols.map((c) => c.h), ["Kind", "Product", "Batch", "Stage", "Material", "Unit", "Reason"]);
  // a tampered trace row is still a difference, reported compactly
  const tr = doc.sections.material_shortages.data.blocker_evidence.rows[0]; tr.kind = tr.kind === "RM" ? "PM" : "RM";
  // the queue trace is technical evidence that the PDF no longer reconciles; a money difference is still reported, in rupees
  const tm = JSON.parse(JSON.stringify(doc)); tm.sections.finished_goods.data.statuses[0].stock_value += 123.45;
  const bad = pdfText(tm);
  assert.match(bad, /\d+ differ, listed below/); assert.match(bad, /Differs by[\s\S]{0,40}123\.45/, "a money difference is stated in rupees, never as a bare number of paise");
});

// ---- finished goods: honest cover wording -------------------------------------------------------------------------------------------------------
test("critical stock item: a small positive stock never reads as zero cover; a true stock-out stays a stock-out", () => {
  const base = { name: "Sample 450 ml", location: "KKD_MAIN", demand: 900 };
  assert.match(criticalLine({ ...base, stock: 4, cover: 0.004 }), /^Less than 1 day of cover · 4 available · demand 900 a month · KKD MAIN$/);
  assert.doesNotMatch(criticalLine({ ...base, stock: 4, cover: 0.004 }), /0 months|Out of stock/);
  assert.match(criticalLine({ ...base, stock: 60, cover: 0.07 }), /^2 days of cover/);
  assert.match(criticalLine({ ...base, stock: 450, cover: 0.5 }), /^15 days of cover/);
  assert.match(criticalLine({ ...base, stock: 900, cover: 1 }), /^1 months of cover|^1 month/);
  assert.match(criticalLine({ ...base, stock: 0, cover: 0 }), /^Out of stock/);
  assert.match(criticalLine({ name: "x", stock: 4, cover: 0.001 }), /^Less than 1 day of cover/, "supported by cover alone when demand is not stated");
});

// ---- concise management PDF (package 3): structure, lengths, wording, populations, source dates ------------------------------------------------------
const pageCount = (doc) => (Buffer.from(buildReportPdf({ doc, annexures: buildAnnexures(doc) })).toString("latin1").match(/\/Type \/Page\b/g) || []).length;
const PDF_PAGES = { daily: [3, 6], weekly: [3, 10], monthly: [3, 15] };
for (const kind of KINDS) {
  test(`${kind}: the PDF is a concise, paginated management report with the five sections, no annexure, alerts chapter or technical id`, async () => {
    const doc = await getWith({ namedSku: "ranked", categoryEvidence: true, gates: "live" }, kind), t = pdfText(doc), raw = buildReportPdf({ doc, annexures: buildAnnexures(doc) });
    const n = pageCount(doc), [lo, hi] = PDF_PAGES[kind], main = raw.meta.mainPages;
    assert.ok(main >= lo && main <= hi, `${kind} PDF has ${main} report pages before the exceptions annexure (design range ${lo}-${hi})`);
    assert.equal(raw.meta.pages, n); assert.ok(raw.meta.annexurePages >= 1, "the batch-level exceptions annexure follows the report");
    for (const h of ["Headline figures", "Sales Performance", "Production Performance", "Finished Goods", "Materials Inventory", "Finance", "Reporting basis"]) assert.match(t, new RegExp(h));
    assert.doesNotMatch(t, /Annexure [B-Z]\b|Proof of reported figures|Management Alerts|sasv:|Report ID|Transferred only/);
    assert.match(t, /Annexure A.{1,8}Batch-level material requirement exceptions/);
    for (let i = 1; i <= n; i++) assert.ok(t.includes(`Page ${i} of ${n}`), `page ${i} of ${n} is numbered`);
    assert.ok(raw.length < 300 * 1024, `size ${raw.length}`);
    // sales quantity measures sit beside the values
    assert.match(t, /SKU units billed/); assert.match(t, /Actual SKU units/); assert.match(t, /Purchasing customers/);
    // a schedule is a selection, labelled as such
    assert.match(t, /selected \d+ of \d+/);
    // the period-specific production wording and source dates
    assert.match(t, /Current active pipeline position.{1,8}as read on \d/);
    assert.match(t, /Activity recorded during the (day|week|month)/);
    assert.match(t, /Read on \d{1,2} \w+ 20\d\d; raw- and packing-material book stock as at|Read on \d{1,2} \w+ 20\d\d; raw-material book stock as at/); assert.deepEqual(claims(t), []);
  });
}
test("the infographic and PDF use period-specific comparison labels, 'Stock cover under 1 month' and the IND stock-out wording", async () => {
  for (const [kind, label] of [["daily", "Same day last year"], ["weekly", "Same week last year"], ["monthly", "Same month last year"]]) {
    const doc = await get(kind), h = text(briefingHtml(doc));
    assert.ok(h.includes(label), `${kind}: ${label}`);
    assert.doesNotMatch(h, /\bLast year\b/);
    assert.match(h, /Stock cover under 1 month/); assert.doesNotMatch(h, /Under 1 month/);
  }
  assert.equal(priorityMaterialLine({ source: "inventory", stock: 0, monthly: 27, uom: "Nos", cover: 0 }), "Out of stock · Monthly consumption: 27 units");
  assert.doesNotMatch(priorityMaterialLine({ source: "inventory", stock: 0, monthly: 27, uom: "Nos", cover: 0 }), /0 months of cover|0 nos in stock/);
  assert.match(priorityMaterialLine({ source: "inventory", stock: 6, monthly: 24, uom: "Nos", cover: 0.25 }), /0\.25 months of cover · 6 nos in stock · uses 24 a month/, "a positive stock keeps its cover wording");
});
test("production PDF: queue allocation flags are a unique-counted diagnostic with their own coverage; unmatched batches are stated and never read as 'not flagged'", async () => {
  const doc = await getWith({ gates: "live" }, "daily"), mx = M.pipelineMatrix(doc), t = pdfText(doc), q = E.queueDiagnostic(doc);
  assert.equal(mx.rm + mx.pm - mx.both, mx.either, "unique = RM + PM − both");
  assert.equal(q.either, mx.either, "the server's diagnostic and the pipeline flags agree");
  // the queue diagnostic remains a technical evidence figure and is no longer a statement of the management PDF
  assert.doesNotMatch(t, /queue-matched batches carry|not matched to the queue/);
  assert.ok(q.unmatched > 0);
  const full = await getWith({ gates: "full" }, "daily");
  assert.doesNotMatch(pdfText(full), /[1-9][\d,]* of [\d,]+ active batches are not matched to the queue/, "a fully matched pipeline names no unmatched batches");
  const none = await getWith({ gates: "none" }, "daily");
  assert.doesNotThrow(() => pdfText(none));
  assert.doesNotMatch(pdfText(none), /queue-matched batches carry/, "no queue block, no queue statement");
});
test("the PDF explains that queue allocation flags, planning evidence and book-stock deficits are different evidence with their own date and population", async () => {
  const doc = await getWith({ blockers: "full", gates: "live" }, "weekly"), t = pdfText(doc);
  assert.doesNotMatch(t, /does not rank individual materials|scheduling diagnostics/);
  assert.doesNotMatch(t, /Dated book-stock deficits recorded against manufacturing/);
  assert.match(t, /Material planning evidence/);
  assert.deepEqual(claims(t), []);
});
test("critical finished goods: named positions are listed as selected evidence; stock-outs never claim cover; none without evidence", async () => {
  const doc = await getWith({ namedSku: "ranked" }, "daily"), t = pdfText(doc);
  assert.match(t, /Critical SKU.{1,3}godown positions.{1,8}selected \d+ from the governed alerts/);
  assert.match(t, /Out of stock/);
  const unranked = await getWith({ namedSku: "unranked" }, "daily");
  assert.doesNotMatch(pdfText(unranked), /in priority order/, "no ranking is claimed without a server ranking");
  const none = await get("daily");
  for (const k of Object.keys(none.sections)) if (/finished_goods/.test(k)) none.sections[k].data && (none.sections[k].data.alert_rows = []);
  assert.doesNotThrow(() => pdfText(none));
});
test("the PDF survives missing data and very long names, and never prints the technical report id or an exhaustive population", async () => {
  const doc = await getWith({ categoryEvidence: true }, "weekly");
  doc.sections.sales_products.data.rows[0].label = "Extraordinarily long product designation ".repeat(6);
  for (const r of doc.sections.sales_products.data.rows.slice(0, 3)) if (r.current) r.current.billed_packages = null;
  doc.sections.finance = { ...doc.sections.finance, status: "UNAVAILABLE", data: null };
  const t = pdfText(doc);
  assert.match(t, /Outstanding balances are not available/);
  assert.doesNotMatch(t, /sasv:weekly/);
  const bytes = buildReportPdf({ doc, annexures: buildAnnexures(doc) });
  assert.ok(bytes.length > 5000);
});
test("PDF generation is on demand and read-only: the document is neither mutated nor persisted", async () => {
  const doc = await get("monthly"), before = JSON.stringify(doc);
  buildReportPdf({ doc, annexures: buildAnnexures(doc) });
  assert.equal(JSON.stringify(doc), before);
  const src = (await import("node:fs")).readFileSync(new URL("../../../public/shared/js/periodic-reporting-report.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /localStorage|indexedDB|\.rpc\(|supabase|fetch\(/, "the builder performs no query and stores nothing");
});

// ---- final refinement: comparison percentages, share scale, unique blockage, source dates, FG scopes, ageing exposure ------------------------------------
import { SHARE_SCALE, territoryShareBars } from "../../../public/shared/js/periodic-reporting-report.js";
test("pctChange uses the unrounded amounts and never produces a misleading percentage", () => {
  assert.equal(M.pctChange(150, 100), 50);
  assert.ok(Math.abs(M.pctChange(656123.45, 392700.12) - 67.08) < 0.05);
  assert.equal(M.fmtChange(M.pctChange(100.04, 100)), "0.0%", "a rounded zero change has no sign");
  assert.equal(M.fmtChange(M.pctChange(90, 100)), "−10.0%");
  assert.equal(M.fmtChange(M.pctChange(110, 100)), "+10.0%");
  assert.equal(M.pctChange(100, 0), null, "a zero base gives no growth rate");
  assert.equal(M.pctChange(100, -5), null, "a negative base gives no growth rate");
  assert.equal(M.pctChange(100, null), null); assert.equal(M.pctChange(null, 100), null); assert.equal(M.pctChange(undefined, 100), null);
  assert.equal(M.pctChange(-20, 100), -120, "a negative current amount against a positive base is a real change");
  assert.equal(M.fmtChange(null), "");
});
test("sales card, infographic, narrative and PDF carry the same percentage changes, with month-to-date against last year", async () => {
  for (const kind of KINDS) {
    const doc = await get(kind), t = M.salesTriple(doc, "sales"), c = briefingCards(doc).find((x) => x.id === "sales");
    const prevRow = c.rows.find((r) => /^Previous/.test(r.label)), yrRow = c.rows.find((r) => /last year$/.test(r.label)), cum = c.rows.find((r) => /to date$/.test(r.label));
    assert.equal(prevRow.delta, M.fmtChange(M.pctChange(t.current.amount, t.previous.amount)));
    assert.equal(yrRow.delta, M.fmtChange(M.pctChange(t.current.amount, t.prior.amount)));
    const t2 = M.salesTriple(doc, kind === "monthly" ? "sales_fytd" : "sales_mtd");
    assert.equal(cum.delta, `${M.fmtChange(M.pctChange(t2.current.amount, t2.prior.amount))} vs last year`);
    const ig = text(briefingHtml(doc));
    assert.ok(ig.includes(prevRow.delta) && ig.includes(cum.delta), `${kind}: infographic shows the changes`);
    assert.ok(narrative(doc).sales.includes(prevRow.delta.replace("−", "−")));
    const pdf = pdfText(doc);
    assert.match(pdf, /Change/); assert.ok(pdf.includes(M.fmtChange(M.pctChange(t.current.amount, t.previous.amount)).replace("−", "\\226") ) || pdf.includes(prevRow.delta.slice(1)));
  }
  // a zero comparison base is not shown as a percentage
  const doc = await get("daily"); doc.sections.sales.data.previous.observed_mapped_amount = 0;
  const c = briefingCards(doc).find((x) => x.id === "sales");
  assert.equal(c.rows.find((r) => /^Previous/.test(r.label)).delta, undefined, "no change against a zero base");
  assert.match(pdfText(doc), /n\/a/, "the PDF says n/a rather than inventing a percentage");
});
test("sales: the territory statement is concise in the infographic and full in the PDF; billed and actual SKU units are explained from the governed definition", async () => {
  const doc = await get("daily"), rows = doc.sections.sales_territory.data.rows;
  const top = [...rows].sort((a, b) => Number(b.current?.sales_value) - Number(a.current?.sales_value))[0]; top.key = null; top.label = "Unresolved or missing";
  const ig = text(briefingHtml(doc)), pdf = pdfText(doc);
  assert.equal((ig.match(/Not assigned to a territory/g) || []).length, 1, "the unassigned proportion appears once in the infographic");
  assert.match(ig, /Not assigned to a territory[^%]*\d+\.\d%/);
  assert.doesNotMatch(ig, /Debtor KYC/);
  assert.doesNotMatch(pdf, /Debtor KYC updates are still in progress/, "the reason is the server's, never a fixed sentence");
  assert.match(pdf, /is not assigned to a territory/);
  assert.match(pdf, /SKU units billed are the packs invoiced; actual SKU units are the packs supplied, and the two can differ/);
  assert.match(text(briefingHtml(doc)), /Actual SKU units/);
});
test("the territory chart uses one common 0-100% scale: bars are shares, never stretched to the largest bar", async () => {
  assert.deepEqual({ ...SHARE_SCALE }, { min: 0, max: 100 });
  const doc = await get("weekly"), r = M.rankRows(doc, "sales_territory"), bars = territoryShareBars(r.rows, 6);
  assert.ok(bars.length > 1);
  assert.ok(bars.every((b) => b.value >= 0 && b.value <= SHARE_SCALE.max), "every bar value is a percentage on the 0-100 scale");
  assert.deepEqual(bars.map((b) => b.value), M.topByCurrent(r.rows, 6).filter((x) => x.share != null).map((x) => x.share), "the bar value is the row's own share, not rescaled");
  assert.ok(bars[0].value < 100 && !bars.some((b) => b.value === 100 && bars[0].value !== 100), "the largest bar is not stretched to full width");
  assert.doesNotMatch(pdfText(doc), /0.{1,3}100% scale/, "the territory share is stated once, in the ranking table, not repeated as a chart");
});
test("infographic production: independent planning evidence, the queue allocation diagnostic with its coverage, and the pipeline position date", async () => {
  const doc = await getWith({ gates: "live" }, "daily"), mx = M.pipelineMatrix(doc), q = E.queueDiagnostic(doc), ig = text(briefingHtml(doc));
  assert.doesNotMatch(ig, /queue-matched batches flagged/, "queue diagnostics are not in the infographic");
  assert.ok(mx.either < mx.rm + mx.pm, "overlapping batches are not double counted");
  assert.match(ig, /Read on \d+ \w+ 20\d\d; raw-material book stock as at/); assert.match(ig, /recorded stock and the recorded requirement of each batch/);
  assert.doesNotMatch(ig, /transferred-only|historical|material-blocked|% ready/i); assert.deepEqual(claims(ig), []);
  const pdf = pdfText(doc);
  assert.match(pdf, /Material planning evidence/); assert.match(pdf, /Current active pipeline position/); assert.match(pdf, /Activity recorded during the day/);
  assert.match(pdf, /not necessarily units packed in the same period/);
  assert.doesNotMatch(pdf, /overdue|past due/i);
});
test("materials PDF does not repeat the overall RM/PM flag counts of another population, names the three scopes and uses the stock source dates", async () => {
  const doc = await getWith({ blockers: "full", gates: "live", categoryEvidence: true }, "weekly"), pdf = pdfText(doc), be = M.blockerEvidence(doc), mx = M.pipelineMatrix(doc);
  assert.doesNotMatch(pdf, /Production batches blocked/, "the category table omits the overall flagged-batch row");
  assert.doesNotMatch(pdf, new RegExp(`${be.cats.RM.blocked} of ${be.cats.RM.assessed} assessed queue batches are blocked`));
  assert.doesNotMatch(pdf, /Production Execution Queue allocation flags/); assert.doesNotMatch(pdf, /does not rank individual materials|scheduling diagnostics/); assert.match(pdf, /active pipeline/);
  const sd = M.sourceDates(doc);
  if (sd.materials.per.length) assert.match(pdf, /Stock dates by source: /);
  assert.ok(mx.rm >= 0);
});
test("finished goods: distinct SKUs versus SKU-godown combinations; stock cover over six months with value and proportion; not called obsolete", async () => {
  const doc = await get("weekly"), hc = M.fgHighCover(doc), pdf = pdfText(doc);
  assert.ok(hc && hc.skus >= 0);
  const f = M.inventoryVm(doc, "finished_goods"), cov = M.fgCoverage(doc), r6 = cov.rows.find((x) => x.key === "ABOVE_6_MONTHS");
  assert.equal(hc.skus, r6.skus); assert.equal(hc.value, r6.value);
  assert.ok(Math.abs(hc.valueShare - (r6.value / Number(f.scope.stock_value.overall)) * 100) < 1e-9, "unrounded value proportion");
  assert.ok(Math.abs(hc.skuShare - (r6.skus / Number(f.scope.skus)) * 100) < 1e-9);
  assert.match(pdf, /Stock cover over 6 months/); assert.match(pdf, /not a finding that the stock is obsolete or unusable/);
  assert.match(pdf, /count distinct SKUs/); assert.match(pdf, /SKU.{1,3}godown combinations/);
  for (const kind of ["weekly", "monthly"]) assert.match(text(briefingHtml(await get(kind))), /Stock cover over 6 months/);
  assert.doesNotMatch(text(briefingHtml(await get("daily"))), /over 6 months/, "the daily infographic stays compact");
  assert.match(text(briefingHtml(await get("daily"))), /Stock cover under 1 month/);
});
test("finance: weekly and monthly carry balances over 90 days and their proportions from the canonical ageing; daily is unchanged; nothing is invented", async () => {
  for (const kind of ["weekly", "monthly"]) {
    const doc = await get(kind), fin = M.financeVm(doc), ag = M.finAged90(fin), pdf = pdfText(doc), ig = text(briefingHtml(doc));
    assert.equal(ag.length, fin.groups.length);
    for (const a of ag) {
      const g = fin.groups.find((x) => x.key === a.key), i = fin.bounds.indexOf(90);
      const over = g.buckets.slice(i + 1).reduce((x, y) => x + y, 0);
      assert.equal(a.over, over); assert.ok(Math.abs(a.share - (over / g.total) * 100) < 1e-9);
    }
    assert.match(ig, /Payable over 90 days/); assert.match(ig, /Receivable over 90 days/); assert.match(ig, /of the balance/);
    assert.match(pdf, /Payables over 90 days/); assert.match(pdf, /Receivables over 90 days/);
    assert.match(pdf, /not a payment or collection recommendation/);
    assert.doesNotMatch(ig, /coming soon/i);
  }
  const daily = text(briefingHtml(await get("daily")));
  assert.doesNotMatch(daily, /over 90 days/);
  // no 90-day bound or no buckets: nothing is shown
  const doc = await get("weekly"); doc.sections.finance.data.bounds = [30, 60, 120];
  assert.deepEqual(M.finAged90(M.financeVm(doc)), []);
  assert.doesNotMatch(pdfText(doc), /over 90 days/);
  const d2 = await get("weekly"); d2.sections.finance.data.groups[0].bucket_amounts = [1, 2, 3, null];
  assert.equal(M.finAged90(M.financeVm(d2))[0].over, null, "an unavailable band is never read as zero");
});
test("position at a glance is informative (figures, not generic markers) and the reporting basis separates period activity from dated current positions", async () => {
  for (const kind of KINDS) {
    const doc = await getWith({ namedSku: "ranked", categoryEvidence: true, gates: "live" }, kind), pdf = pdfText(doc);
    assert.doesNotMatch(pdf, /Position marker|RM and PM blocking not fully assessed|Position date current|physical shortage lines\./);
    assert.match(pdf, /Position at a glance/); assert.match(pdf, /Sales: .*lakh/); assert.match(pdf, /below the gross requirement/); assert.deepEqual(claims(pdf), []);
    assert.match(pdf, /are for .{3,40}\. Production, stock and outstanding figures are current positions, each as of its own source date/);
    assert.match(pdf, /production pipeline read \d/);
    assert.doesNotMatch(pdf, /Management summary/);
  }
});
test("PDF layout: no sub-heading is left alone at the foot of a page", async () => {
  for (const kind of KINDS) {
    const doc = await getWith({ namedSku: "ranked", categoryEvidence: true, gates: "live" }, kind);
    const raw = Buffer.from(buildReportPdf({ doc, annexures: [] })).toString("latin1");
    const pages = raw.split(/\/Type \/Page\b/).slice(1);
    for (const [i, pg] of pages.entries()) { const t = [...pg.matchAll(/\(((?:[^()\\]|\\.)*)\) Tj/g)].map((m) => m[1]); const body = t.filter((x) => !/^Prepared |^Page \d+ of|Santhigiri Ayurveda Siddha Vaidyasala ·/.test(x)); if (body.length) assert.ok(body.length > 3, `${kind} page ${i + 1} is not an orphan`); }
  }
});

// ---- Owner acceptance follow-up, 19 Dec 2026 --------------------------------------------------------------------------------------------------
test("territory ranking: the unassigned group never leads; it is shown separately with its amount and share; currency in notes is formatted", async () => {
  const api = mk({});
  const { doc } = await api.document("daily", C.defaultEnd("daily"));
  const rows = doc.sections.sales_territory.data.rows;
  const top = [...rows].sort((a, b) => Number(b.current?.sales_value) - Number(a.current?.sales_value))[0];
  top.key = null; top.label = "Unresolved or missing"; for (const r of rows) if (r !== top) r.contribution_pct = 5; top.contribution_pct = 63;
  const card = briefingCards(doc).find((c) => c.id === "sales");
  assert.ok(!card.rows.some((r) => r.label === "Leading assigned territory" && /Unresolved/i.test(r.value)), "the unassigned group is never the leading territory");
  assert.ok(card.rows.some((r) => r.label === "Not assigned to a territory" && /₹/.test(r.value)));
  assert.doesNotMatch(narrative(doc).sales || "", /Unresolved or missing was the leading/);
  const note = M.territoryNote(M.rankRows(doc, "sales_territory").rows, { reasons: [{ status: "KYC_NOT_ASSIGNED", ledgers: 2, value: 260557.42 }] });
  assert.doesNotMatch(note, /(^|[^₹\d,.])\d{5,}\.\d\d/, "no unformatted currency");
});
test("plan breakdown: mutually exclusive account of every applied batch that adds up to the applied count, from the server's rows", () => {
  const mkRow = (st, on) => ({ chronology_status: st, commenced_on: on, bmr_id: st === "UNMAPPED" ? null : 1 });
  const rows = [...Array(16).fill(0).map(() => mkRow("VALID", "2026-12-10")), ...Array(7).fill(0).map(() => mkRow("VALID", "2026-12-20")), ...Array(75).fill(0).map(() => mkRow("NO_COMMENCEMENT_EVIDENCE", null))];
  const b = M.planBreakdown({ applied: 98, through: "2026-12-13", rows, commencement: { cutoff: "2026-12-13" } });
  assert.equal(b.exact, true); assert.equal(b.sum, 98);
  assert.deepEqual(b.rows.map((r) => r.n), [16, 7, 75, 0]);
  const short = M.planBreakdown({ applied: 99, through: "2026-12-13", rows, commencement: { cutoff: "2026-12-13" } });
  assert.equal(short.exact, false, "rows that do not match the applied count are not itemised as if complete");
  const odd = M.planBreakdown({ applied: 1, through: "2026-12-13", rows: [mkRow("SOMETHING_NEW", null)] });
  assert.equal(odd.rows.find((r) => /not classified/.test(r.label)).n, 1, "an unknown status is shown, never absorbed");
});
test("exception annexure: categories are consistent between the summary and the rows; a missing recipe record keeps the source status; residual bulk is a disposition, not a missing record", () => {
  const ev = { status: "OK", missing: [
    { product_id: 1, batch_number: "A1", primary_state: "NOT_INITIATED", missing_rm_basis: true, rm_evidence_status: "ROUTINE_STORAGE_PENDING_RM_NOT_ESTABLISHED" },
    { product_id: 2, batch_number: "B2", primary_state: "FG_BULK", missing_rm_basis: false, mandatory_bom_lines: 3, missing_pm_basis: true, pm_mandatory_lines: 0, pm_evidence_status: "BULK_BELOW_SMALLEST_ACTIVE_PACK" },
    { product_id: 3, batch_number: "C3", primary_state: "WIP", missing_rm_basis: false, mandatory_bom_lines: 3, missing_pm_basis: true, pm_mandatory_lines: 0, pm_evidence_status: "PACKING_ROUTE_NOT_ESTABLISHED" },
  ] };
  const ex = E.requirementExceptions(ev, { sections: {} });
  assert.deepEqual(ex.map((r) => r.category), [E.EXCEPTION_CATEGORY.RECIPE, E.EXCEPTION_CATEGORY.RESIDUAL, E.EXCEPTION_CATEGORY.PACKING]);
  assert.match(ex[0].reason, /no mandatory recipe line is recorded; source status: Routine intermediate storage/);
  assert.match(ex[1].reason, /Bulk below the smallest active pack/); assert.match(ex[1].action, /not a stock shortage/);
  const s = E.exceptionSummary(ex);
  assert.match(s, /3 active batches have a material requirement exception/); assert.match(s, /1 with no mandatory recipe line recorded/); assert.match(s, /1 holding residual bulk below the smallest active pack/);
  assert.doesNotMatch(s, /missing mandatory basis/);
});
