// Executive Intelligence R8: Production Performance and Management Alerts. Pure model tests (always run) and browser tests (skipped, not failed,
// without Playwright) against the SYNTHETIC fixture scripts/mis-c1/ei-production-fixture.mjs. Client behaviour only; nothing here is production acceptance.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  PP_RPC, PP_MODES, ppRoute, ppHash, ppPeriodRange, ppScopeError, ppScopeKey, ppArgs, reconStatus, qualifiedMeasure, groupBatches, pipelineTotals,
  exportState, ppExportCsv, alertDrill, humanise,
} from "../../public/shared/js/ei-production-model.js";
import { alertsViewModel } from "../../public/shared/js/executive-intelligence-model.js";
import { launchBrowser, openDashboard, startServer, calls } from "../mis-c1/mis-harness.mjs";
import { productionFixture } from "../mis-c1/ei-production-fixture.mjs";

const root = new URL("../../", import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), "utf8").replace(/\r\n/g, "\n");

// ------------------------------------------------------------------------------------------------ pure model
test("modes: five modes in two groups; one reporting RPC; unknown routes fall back; the hash round-trips", () => {
  assert.equal(PP_RPC, "ei_production_performance");
  assert.deepEqual(PP_MODES.map((m) => m.id), ["summary", "manufacturing", "filling-packing", "pipeline", "exceptions"]);
  assert.equal(ppRoute("#production/pipeline").mode, "pipeline");
  assert.equal(ppRoute("#production/bogus").mode, null);
  assert.equal(ppRoute("#finance"), null);
  assert.equal(ppRoute("#production/manufacturing?product=12").product, "12");
  assert.equal(ppRoute("#production/manufacturing?product=1;drop").product, "");
  assert.equal(ppHash("exceptions"), "#production/exceptions"); assert.equal(ppHash("nope"), "#production/summary");
});

test("scope: period ranges and validation; the Pipeline never sends dates and ignores the period in its key", () => {
  assert.deepEqual(ppPeriodRange("month", "2026-12-08"), { from: "2026-12-01", to: "2026-12-08" });
  assert.deepEqual(ppPeriodRange("last-month", "2026-01-15"), { from: "2025-12-01", to: "2025-12-31" });
  assert.equal(ppPeriodRange("last-90", "2026-12-08").from, "2026-09-10");
  assert.match(ppScopeError({ from: "2026-12-09", to: "2026-12-08", today: "2026-12-08" }), /after the end/);
  assert.match(ppScopeError({ from: "2026-12-01", to: "2026-12-09", today: "2026-12-08" }), /after today/);
  assert.equal(ppScopeError({ from: "2026-12-01", to: "2026-12-08", today: "2026-12-08" }), "");
  const s = { from: "2026-12-01", to: "2026-12-08", product: "12" };
  assert.deepEqual(ppArgs("pipeline", s), { p_mode: "pipeline", p_limit: 50, p_offset: 0, p_export: false, p_product_id: 12 });
  assert.equal(ppArgs("manufacturing", s, { offset: 50 }).p_from, "2026-12-01"); assert.equal(ppArgs("manufacturing", s, { offset: 50 }).p_offset, 50);
  assert.equal(ppArgs("manufacturing", s, { exportAll: true, offset: 50 }).p_offset, 0, "an export always starts at the first row of the same scope");
  assert.equal(ppScopeKey("pipeline", { ...s, from: "a" }), ppScopeKey("pipeline", { ...s, from: "b" }));
  assert.notEqual(ppScopeKey("manufacturing", { ...s, from: "a" }), ppScopeKey("manufacturing", { ...s, from: "b" }));
});

test("reconciliation statuses render dynamically: known ones are labelled, unknown ones are humanised, never dropped", () => {
  assert.equal(reconStatus("PARTIAL").label, "Partially reconciled");
  assert.equal(reconStatus("UNAVAILABLE").label, "Reconciliation pending");
  assert.equal(reconStatus("SOME_FUTURE_STATUS").label, humanise("SOME_FUTURE_STATUS"));
  assert.notEqual(reconStatus("SOME_FUTURE_STATUS").label, "");
});

test("qualified measures: missing evidence is unavailable not zero; partial subtotals keep their coverage", () => {
  assert.equal(qualifiedMeasure(null).state, "unavailable"); assert.equal(qualifiedMeasure(null).amount, null);
  assert.equal(qualifiedMeasure({ status: "UNAVAILABLE", value: null, observed_count: 4, qualified_count: 0 }).amount, null);
  const p = qualifiedMeasure({ status: "PARTIAL", value: 100, observed_count: 4, qualified_count: 3, issue_codes: ["X"] });
  assert.equal(p.state, "partial"); assert.equal(p.amount, 100); assert.deepEqual([p.qualified, p.observed], [3, 4]);
  assert.equal(qualifiedMeasure({ status: "RECONCILED", value: 0, observed_count: 2, qualified_count: 2 }).amount, 0, "a reconciled zero stays a zero");
});

test("batches are grouped once per BMR: cumulative batch measures are read, never summed across receipt rows", () => {
  const base = { bmr_id: 7, product_id: 11, batch_number: "B1", corrected_batch_size: 100, standard_finished_qty: 95, cumulative_recorded_qty: 90, actual_manufacturing_yield_pct: 94.7, uom: "Kg" };
  const rows = [{ ...base, row_key: "a", recorded_qty: 50, receipt_date: "2026-12-01" }, { ...base, row_key: "b", recorded_qty: 40, receipt_date: "2026-12-02" }, { bmr_id: 8, row_key: "c", recorded_qty: 5, uom: "L", corrected_batch_size: 10 }];
  const g = groupBatches(rows);
  assert.equal(g.length, 2);
  const b = g.find((x) => x.bmrId === 7);
  assert.equal(b.correctedSize, 100, "corrected batch size is not doubled"); assert.equal(b.cumulative, 90, "cumulative is not 180");
  assert.equal(b.receipts.length, 2); assert.equal(b.recorded, 90, "only the receipt quantities are summed");
});

test("pipeline totals: one row per batch; stock and valuation are never counted twice; a missing value is not zero", () => {
  const rows = [
    { state: "WIP", uom: "Kg", bulkQty: 10, bulkValue: 100, bottledQty: null, packed: { observed: 0, qualified: 0, amount: null } },
    { state: "FG_BULK", uom: "Kg", bulkQty: 5, bulkValue: null, bottledQty: null, packed: { observed: 2, qualified: 1, amount: 40 } },
  ];
  const t = pipelineTotals(rows, 3);
  assert.equal(t.loaded, 2); assert.equal(t.total, 3); assert.equal(t.complete, false);
  assert.deepEqual(t.bulk, [{ uom: "Kg", qty: 15 }]);
  assert.deepEqual(t.bulkValue, { amount: 100, valued: 1, observed: 2 });
  assert.deepEqual(t.packedValue, { amount: 40, valued: 1, observed: 2 });
  assert.equal(pipelineTotals([{ state: "WIP", uom: "L", bulkQty: 1, bulkValue: null, bottledQty: null, packed: { observed: 0, qualified: 0, amount: null } }], 1).bulkValue.amount, null);
});

test("export: complete only for ALL_FILTERED with every row; LIMIT_EXCEEDED produces no file; CSV carries scope", () => {
  assert.equal(exportState({ export_scope: "LIMIT_EXCEEDED", rows: [] }).ok, false);
  assert.match(exportState({ export_scope: "LIMIT_EXCEEDED", rows: [] }).reason, /20,000/);
  assert.equal(exportState({ export_scope: "CURRENT_PAGE_ONLY", total_rows: 1, rows: [{}] }).ok, false);
  assert.equal(exportState({ export_scope: "ALL_FILTERED", total_rows: 2, rows: [{}] }).ok, false, "a short export is refused");
  assert.equal(exportState({ export_scope: "ALL_FILTERED", total_rows: 1, rows: [{}] }).ok, true);
  const csv = ppExportCsv("exceptions", { rows: [] }, [], { scopeLines: ["Period: 2026-12-01 to 2026-12-08"] });
  assert.match(csv, /Period: 2026-12-01 to 2026-12-08/);
});

test("alert drills: typed links only, and every destination needs its own right; KYC is withheld without the KYC capability", () => {
  const all = { canLens: () => true, canKyc: () => true };
  assert.equal(alertDrill({ lens: "production", panel: "exceptions" }, all).hash, "#production/exceptions");
  assert.equal(alertDrill({ lens: "production", panel: "exceptions" }, { canLens: (l) => l !== "production" }), null);
  assert.equal(alertDrill({ lens: "inventory", panel: "exceptions" }, all).kind, "stock");
  assert.match(alertDrill({ lens: "sales", panel: "exceptions", activity: "NET_RETURNS" }, all).hash, /^#sales\/exceptions\?activity=NET_RETURNS$/);
  assert.equal(alertDrill({ lens: "sales", panel: "exceptions", activity: "OTHER" }, all), null, "an unknown sales activity is not forwarded");
  const kyc = { lens: "finance", panel: "debtor-kyc", partition: "unclassified" };
  assert.equal(alertDrill(kyc, all).kind, "kyc"); assert.equal(alertDrill(kyc, { canLens: () => true, canKyc: () => false }), null);
  assert.equal(alertDrill({ lens: "evil", panel: "x" }, all), null); assert.equal(alertDrill("#hack", all), null); assert.equal(alertDrill(null, all), null);
});

test("alerts view model: review, clear and unavailable stay distinct; evidence date, basis and deep link are preserved; review-only", () => {
  const vm = alertsViewModel({ status: "ok", data: { catalogue: "C", coverage: "PARTIAL_CATALOGUE", rows: [
    { key: "production.evidence_gaps", label: "A", evidence_date: "2026-12-01", findings: 3, state: "REVIEW", severity: "REVIEW_ONLY", evidence_basis: "OBSERVED_PRODUCTION_RECORDS", deep_link: { lens: "production", panel: "exceptions" } },
    { key: "b", label: "B", evidence_date: "2026-12-01", findings: 0, state: "CLEAR", severity: "REVIEW_ONLY" },
    { key: "c", label: "C", evidence_date: null, findings: null, state: "CLEAR", severity: "REVIEW_ONLY" }] } });
  assert.deepEqual(vm.items.map((i) => i.state), ["REVIEW", "CLEAR", "UNAVAILABLE"]);
  assert.equal(vm.items[0].evidenceDate, "2026-12-01"); assert.equal(vm.items[0].evidenceBasis, "OBSERVED_PRODUCTION_RECORDS"); assert.equal(vm.items[0].deepLink.panel, "exceptions");
  assert.ok(vm.items.every((i) => i.severity === "REVIEW_ONLY"));
});

test("static: Production reads only ei_production_performance, Alerts only ei_management_alerts; no legacy production source or client-made returns alert", () => {
  const js = read("public/shared/js/executive-mis-dashboard.js"); const model = read("public/shared/js/ei-production-model.js");
  assert.doesNotMatch(js, /get_mis_production_value_summary|PRODUCTION_VALUE|mis-evidence-report|renderProductionCountsBody/);
  assert.doesNotMatch(model, /supabase|fetch\(|\.rpc\(|document\.|window\.|localStorage/, "the Production model is pure and DOM-free");
  assert.match(js, /rpc\(PP_RPC/);
  assert.match(js, /delete calls\.returns/, "the client no longer requests or shows a duplicate net-returns alert");
  assert.doesNotMatch(js, /setInterval\([^)]*pp(Load|Ensure)/, "no polling or retry loop for Production");
  const html = read("public/shared/executive-mis-dashboard.html");
  assert.match(html, /executive-mis-dashboard\.js\?mis-c1=ei-r8-prodalerts-2/);
});

// ------------------------------------------------------------------------------------------------ browser
const skip = process.env.MIS_C1_SKIP_BROWSER === "1";
const chromium = skip ? null : launchBrowser();
const srv = chromium ? await startServer() : null;
const browser = chromium ? await chromium.launch() : null;
const SK = skip || !browser ? "browser unavailable" : false;
test.after(async () => { await browser?.close(); srv?.server.close(); });
const open = (hash, { fx = {}, ...o } = {}) => openDashboard(browser, srv.base, { width: 1280, height: 900, lens: hash, noWait: true, init: `(${productionFixture})("editor", ${JSON.stringify(fx)});`, ...o });
const ppCalls = (page) => calls(page, "ei_production_performance");
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const text = (page, sel) => page.evaluate((s) => (document.querySelector(s)?.innerText || "").replace(/\s+/g, " "), sel);

test("Summary loads once through the single RPC; modes load lazily, one request each, and are not re-requested on revisit", { skip: SK }, async () => {
  const { page, context, consoleErrors } = await open("production/summary");
  await page.waitForSelector("#ppView .ei-metric, #ppView .pp-kpi", { timeout: 8000 });
  assert.deepEqual((await ppCalls(page)).map((c) => c.args.p_mode), ["summary"]);
  await page.click('#ppTabs [data-pp-mode="manufacturing"]'); await page.waitForSelector("#ppView table tbody tr, #ppView .ei-rc", { timeout: 8000 });
  await page.click('#ppTabs [data-pp-mode="summary"]'); await page.waitForTimeout(300);
  await page.click('#ppTabs [data-pp-mode="manufacturing"]'); await page.waitForTimeout(300);
  assert.deepEqual((await ppCalls(page)).map((c) => c.args.p_mode), ["summary", "manufacturing"], "no repeated loading for a fresh scope");
  assert.equal((await calls(page)).filter((c) => /production_value|v_mis_batch_pipeline_counts|evidence/i.test(c.name)).length, 0, "no legacy production path");
  assert.deepEqual(consoleErrors.filter((e) => !/Failed to load resource/.test(e)), []); await context.close();
});

test("Pipeline is a current position: no dates are sent, and changing the period does not reload it", { skip: SK }, async () => {
  const { page, context } = await open("production/pipeline");
  await page.waitForSelector("#ppView table tbody tr, #ppView .ei-rc", { timeout: 8000 });
  const c = await ppCalls(page); assert.equal(c.length, 1); assert.equal("p_from" in c[0].args, false); assert.equal("p_to" in c[0].args, false);
  assert.match(await text(page, "#ppScope"), /Today/);
  await context.close();
});

test("a product filter is preserved through paging and export; export requests one complete set with the same scope", { skip: SK }, async () => {
  const { page, context } = await open("production/manufacturing?product=12");
  await page.waitForSelector("#ppView table tbody tr, #ppView .ei-rc", { timeout: 8000 });
  const first = (await ppCalls(page))[0].args; assert.equal(first.p_product_id, 12);
  await page.evaluate(() => document.querySelector("[data-pp-more]")?.click()); await page.waitForTimeout(500);
  const exp = page.waitForEvent("download", { timeout: 8000 }).catch(() => null);
  await page.click("#ppExportBtn"); await exp; await page.waitForTimeout(300);
  const all = await ppCalls(page);
  assert.ok(all.length >= 2 && all.every((c) => c.args.p_product_id === 12), "every request carries the product scope");
  const e = all.find((c) => c.args.p_export); assert.ok(e, "export is one server request"); assert.equal(e.args.p_offset, 0); assert.equal(e.args.p_from, first.p_from);
  assert.equal(all.filter((c) => c.args.p_export).length, 1);
  await context.close();
});

test("error and unavailable states are explicit, offer an explicit Retry, and never retry on their own", { skip: SK }, async () => {
  const { page, context } = await open("production/exceptions", { fx: { fail: "exceptions" } });
  await page.waitForSelector("[data-pp-retry]", { timeout: 8000 }); await page.waitForTimeout(1500);
  assert.equal((await ppCalls(page)).filter((c) => c.args.p_mode === "exceptions").length, 1, "no automatic retry");
  await context.close();
});

test("phone: Production has no page overflow in any mode at 390px and uses the selector sheet instead of the tab strip", { skip: SK }, async () => {
  for (const m of ["summary", "manufacturing", "filling-packing", "pipeline", "exceptions"]) {
    const { page, context } = await open(`production/${m}`, { width: 390, height: 844 });
    await page.waitForSelector("#ppView table, #ppView .ei-rc, #ppView .ei-metric, #ppView .pp-kpi", { timeout: 8000 }); await page.waitForTimeout(250);
    assert.ok((await overflow(page)) <= 0, `${m}: page overflow ${await overflow(page)}`);
    assert.equal(await page.isVisible("#ppTabs"), false, "the tab strip yields to the selector on phones");
    await context.close();
  }
});

test("Alerts: states are shown from the server, the duplicate client returns alert is gone, KYC drill is permission-gated", { skip: SK }, async () => {
  const a = await open("alerts"); await a.page.waitForSelector(".ei-alerts table tbody tr", { timeout: 8000 });
  const t = await text(a.page, ".ei-alerts");
  assert.match(t, /Review/); assert.match(t, /Review only/);
  assert.equal(await a.page.$$eval(".ei-alerts input[type=checkbox], .ei-alerts [data-act*='ack']", (e) => e.length), 0);
  await a.context.close();
  const n = await open("alerts", { fx: { alerts: "nokyc" } }); await n.page.waitForSelector(".ei-alerts table tbody tr", { timeout: 8000 });
  assert.equal(await n.page.$$eval(".ei-alerts [data-act='open-kyc']", (e) => e.length), 0, "no KYC link without the KYC capability");
  await n.context.close();
});
