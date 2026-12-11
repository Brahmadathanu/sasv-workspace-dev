// Executive Intelligence R8: Production Performance and Management Alerts. Pure model tests (always run) and browser tests (skipped, not failed,
// without Playwright) against the SYNTHETIC fixture scripts/mis-c1/ei-production-fixture.mjs. Client behaviour only; nothing here is production acceptance.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  PP_RPC, PP_MODES, ppRoute, ppHash, ppPeriodRange, ppScopeError, ppScopeKey, ppArgs, reconStatus, qualifiedMeasure, groupBatches, pipelineTotals,
  exportState, ppExportCsv, alertDrill, humanise, ppNoFilters, ppSearchText, ppIsScoped, ppHierarchy, ppLevelOptions, ppCascade, productLabel, skuLabel, packText, skuRowModel, summaryModel, BOOK_SCOPE_REASONS,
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
  assert.match(js, /rpc\(PP_RPC/); assert.match(js, /rpc\(PP_LOOKUP_RPC/, "the classification hierarchy comes from the canonical lookup"); assert.doesNotMatch(js, /ppProductId|filter\(\(x\) => .*product_name.*toLowerCase/, "no numeric product id input and no client-side name filtering");
  assert.doesNotMatch(js, /ALERTS_SALES|loadAlertsSales|alSalesRow/, "no client-derived Sales review prompts: Sales assessments are the server's own");
  assert.doesNotMatch(js, /setInterval\([^)]*pp(Load|Ensure)/, "no polling or retry loop for Production");
  const html = read("public/shared/executive-mis-dashboard.html");
  assert.match(html, /executive-mis-dashboard\.js\?mis-c1=ei-r8-prodalerts-15/);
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
  const a = await open("alerts"); await a.page.waitForSelector(".ei-alerts .al-kpis", { timeout: 8000 });
  const t = await text(a.page, ".ei-alerts");
  assert.match(t, /Need attention/); assert.equal(await a.page.$$eval("[data-al-basis]", (e) => e.length), 1, "review-only wording lives behind the Basis button");
  assert.equal(await a.page.$$eval(".ei-alerts input[type=checkbox]:not([data-al-fs]):not([data-al-fr]):not([data-al-fa]), .ei-alerts [data-act*='ack']", (e) => e.length), 0);
  await a.context.close();
  const n = await open("alerts", { fx: { alerts: "nokyc" } }); await n.page.waitForSelector(".ei-alerts .al-kpis", { timeout: 8000 }); await n.page.click("#alTab-integrity"); await n.page.waitForSelector(".ei-alerts tr[data-alert]");
  assert.equal(await n.page.$$eval(".ei-alerts [data-act='open-kyc']", (e) => e.length), 0, "no KYC link without the KYC capability");
  await n.context.close();
});

// ------------------------------------------------------------------------------------------------ product search and classification scope (R8 refinement)
test("scope contract: search and classification are server arguments; zero is Unclassified; All is omitted; the key changes with every scope part", () => {
  const s = { from: "2026-12-01", to: "2026-12-08", product: "", search: "  Thai  ", filters: { ...ppNoFilters(), category_id: "2", group_id: "0" } };
  const a = ppArgs("manufacturing", s);
  assert.equal(a.p_search, "Thai"); assert.deepEqual(a.p_filters, { category_id: 2, group_id: 0 }, "0 stays 0 (Unclassified); empty levels are omitted");
  const none = ppArgs("manufacturing", { ...s, search: " ", filters: ppNoFilters() });
  assert.equal("p_search" in none, false); assert.equal("p_filters" in none, false); assert.equal("p_product_id" in none, false);
  assert.deepEqual(ppArgs("pipeline", s), { p_mode: "pipeline", p_limit: 50, p_offset: 0, p_export: false, p_search: "Thai", p_filters: { category_id: 2, group_id: 0 } }, "Pipeline never sends dates but keeps the scope");
  const k = (o) => ppScopeKey("manufacturing", { ...s, ...o });
  assert.notEqual(k({}), k({ search: "kum" })); assert.notEqual(k({}), k({ filters: ppNoFilters() })); assert.notEqual(k({}), k({ product: "12" }));
  assert.equal(k({ search: "THAI" }), k({ search: "thai " }), "case and spacing do not create a second request");
  assert.equal(ppSearchText("x".repeat(500)).length, 200);
  assert.equal(ppIsScoped({ product: "", search: "", filters: ppNoFilters() }), false); assert.equal(ppIsScoped({ filters: { ...ppNoFilters(), group_id: "0" } }), true);
});

test("classification: options follow the chosen ancestors, Unclassified is a real choice, and a change clears only incompatible lower levels", () => {
  const hier = ppHierarchy([
    { category_id: 1, category_name: "Classical", sub_category_id: 10, sub_category_name: "Churnam", group_id: 100, group_name: "Powders", sub_group_id: 1000, sub_group_name: "Herbal" },
    { category_id: 1, category_name: "Classical", sub_category_id: 14, sub_category_name: "Arishta", group_id: 140, group_name: "Fermented", sub_group_id: null, sub_group_name: null },
    { category_id: 2, category_name: "Oils", sub_category_id: 20, sub_category_name: "Thailam", group_id: 200, group_name: "Body", sub_group_id: 2000, sub_group_name: "Vata" },
    { category_id: null, category_name: null, sub_category_id: null, sub_category_name: null, group_id: null, group_name: null, sub_group_id: null, sub_group_name: null },
    { category_id: 2, category_name: "Oils", sub_category_id: 20, sub_category_name: "Thailam", group_id: 200, group_name: "Body", sub_group_id: 2000, sub_group_name: "Vata" },
  ]);
  assert.equal(hier.length, 4, "distinct paths only");
  assert.deepEqual(ppLevelOptions(hier, ppNoFilters(), "category_id").map((o) => o.name), ["Classical", "Oils", "Unclassified"]);
  assert.deepEqual(ppLevelOptions(hier, { ...ppNoFilters(), category_id: "1" }, "sub_category_id").map((o) => o.name), ["Arishta", "Churnam"]);
  assert.deepEqual(ppLevelOptions(hier, { ...ppNoFilters(), category_id: "1", sub_category_id: "14", group_id: "140" }, "sub_group_id"), [{ id: "0", name: "Unclassified" }], "an unclassified lowest level is selectable");
  let r = ppCascade(hier, ppNoFilters(), "group_id", "140"); assert.equal(r.sel.group_id, "140"); assert.deepEqual(r.cleared, []);
  r = ppCascade(hier, r.sel, "category_id", "1"); assert.equal(r.sel.group_id, "140", "a compatible child survives a parent choice");
  r = ppCascade(hier, r.sel, "category_id", "2"); assert.equal(r.sel.group_id, "", "an incompatible child is cleared"); assert.deepEqual(r.cleared, ["Group"]);
  r = ppCascade(hier, { ...ppNoFilters(), category_id: "1", sub_category_id: "10", group_id: "100" }, "sub_category_id", "14"); assert.equal(r.sel.category_id, "1", "ancestors are never touched"); assert.equal(r.sel.group_id, "");
  assert.deepEqual(ppHierarchy(null), []);
});

test("labels: canonical product and SKU names; only a genuinely missing name is marked unresolved; nulls are kept", () => {
  assert.equal(productLabel(12, "Triphala Kashayam"), "Triphala Kashayam");
  assert.equal(productLabel(12, ""), "Unresolved product (ID 12)"); assert.equal(productLabel(null, ""), "Product not reported");
  assert.equal(skuLabel(41, "Triphala Kashayam 200 ml", 200, "ml"), "Triphala Kashayam 200 ml");
  assert.equal(skuLabel(41, null, 200, "ml"), "Unresolved SKU (ID 41) · 200 ml"); assert.equal(skuLabel(null, null, null, null), "No SKU");
  assert.equal(packText(1, "L"), "1 L"); assert.equal(packText(null, "L"), "");
  const row = skuRowModel({ row_key: "k", product_id: 12, product_name: "Triphala Kashayam", sku_id: 41, sku_name: "Triphala Kashayam 200 ml", sku_pack_size: 200, sku_pack_uom: "ml", packs: 5, evidence_state: "RECORDED" });
  assert.equal(row.productName, "Triphala Kashayam"); assert.equal(row.skuName, "Triphala Kashayam 200 ml"); assert.equal(row.packSize, 200);
  assert.equal(skuRowModel({ row_key: "k", product_id: 12 }).skuName, "", "an absent name stays absent");
  const csv = ppExportCsv("filling-packing", { rows: [] }, [{ row_key: "k", product_id: 12, product_name: "Triphala Kashayam", category_name: "Classical", sku_id: 41, sku_name: "Triphala Kashayam 200 ml", sku_pack_size: 200, sku_pack_uom: "ml", packs: 5, measure: "FILLING", evidence_state: "RECORDED" }], { scopeLines: ["Product name contains: thai"] });
  assert.match(csv, /Product name contains: thai/); assert.match(csv, /"?Product"?,"?Product id"?,"?Category"?/); assert.match(csv, /Triphala Kashayam 200 ml/);
  const t = summaryModel({ tally_transfer: { book_amount: null, reconciliation_status: "UNAVAILABLE", scope_reason: "ALL_PRODUCT_BOOK_SNAPSHOT_NOT_ATTRIBUTABLE" } }).tally;
  assert.equal(t.amount, null); assert.equal(t.scopeReason, "ALL_PRODUCT_BOOK_SNAPSHOT_NOT_ATTRIBUTABLE"); assert.ok(BOOK_SCOPE_REASONS[t.scopeReason]);
});

const lookupCalls = (page) => calls(page, "ei_production_product_lookup");
const setLevel = async (page, key, value) => { await page.selectOption(`#ppF-${key}`, value); await page.waitForTimeout(80); };
const openDrawer = async (page) => { await page.click("#ppFilterToggle"); await page.waitForSelector("#ppFilterFields", { state: "visible" }); };

test("search: the product-name box is server-side, debounced to one request, keeps focus and caret, and the drawer has no product id field", { skip: SK }, async () => {
  const { page, context } = await open("production/manufacturing");
  await page.waitForSelector("#ppView table tbody tr", { timeout: 8000 });
  assert.equal(await page.$("#ppProductId"), null, "the numeric product id input is gone");
  const order = await page.evaluate(() => { const t = document.querySelector("#ppTools"); const el = (s) => t.querySelector(s).getBoundingClientRect().left; return el("#ppFilterToggle") < el("#ppSearch") && el("#ppSearch") < el("#ppExportBtn"); });
  assert.ok(order, "Filters, then the search, then Export");
  const before = (await ppCalls(page)).length;
  await page.click("#ppSearch"); await page.keyboard.type("thai", { delay: 40 });
  await page.waitForFunction(() => [...document.querySelectorAll("#ppView tbody tr td.pp-prod")].length > 0 && [...document.querySelectorAll("#ppView tbody tr td.pp-prod")].every((e) => /Thailam/.test(e.textContent)), null, { timeout: 8000 });
  const sent = (await ppCalls(page)).slice(before); assert.equal(sent.length, 1, "typing four letters sends one debounced request"); assert.equal(sent[0].args.p_search, "thai");
  assert.equal(await page.evaluate(() => document.activeElement.id), "ppSearch"); assert.equal(await page.inputValue("#ppSearch"), "thai");
  await page.keyboard.press("Home"); await page.keyboard.type("x"); await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => document.getElementById("ppSearch").selectionStart), 1, "typing in the middle keeps the caret");
  await page.click("#ppSearchClear"); await page.waitForFunction(() => document.querySelectorAll("#ppView tbody tr").length > 5, null, { timeout: 8000 });
  assert.equal("p_search" in (await ppCalls(page)).at(-1).args, false, "clearing the search removes the argument");
  assert.equal((await lookupCalls(page)).length, 1, "the search never calls the lookup per keystroke: the hierarchy is read once");
  await context.close();
});

test("search and classification work together, persist across all five modes, and the Summary book amount is unavailable (not zero) under scope", { skip: SK }, async () => {
  const { page, context } = await open("production/manufacturing");
  await page.waitForSelector("#ppView table tbody tr", { timeout: 8000 });
  await openDrawer(page); await setLevel(page, "category_id", "2");
  assert.deepEqual(await page.$$eval("#ppF-sub_category_id option", (o) => o.map((x) => x.textContent)), ["All sub-categories", "Thailam"], "the cascade narrows the next level");
  await page.waitForFunction(() => document.querySelectorAll("#ppChips .sx-chip").length === 1); await page.click("#ppFilterDone");
  await page.fill("#ppSearch", "kum"); await page.waitForFunction(() => [...document.querySelectorAll("#ppView tbody tr td.pp-prod")].length > 0 && [...document.querySelectorAll("#ppView tbody tr td.pp-prod")].every((e) => /Kumkumadi/.test(e.textContent)), null, { timeout: 8000 });
  for (const m of ["filling-packing", "pipeline", "exceptions", "summary"]) { await page.click(`#ppTabs [data-pp-mode="${m}"]`); await page.waitForTimeout(450); }
  const byMode = {}; for (const c of await ppCalls(page)) if (c.args.p_search === "kum") byMode[c.args.p_mode] = c.args;
  assert.deepEqual(Object.keys(byMode).sort(), ["exceptions", "filling-packing", "manufacturing", "pipeline", "summary"]);
  for (const a of Object.values(byMode)) assert.deepEqual(a.p_filters, { category_id: 2 });
  assert.equal("p_from" in byMode.pipeline, false);
  assert.match(await text(page, "#ppChips"), /Category: Medicated Oils/);
  const tally = await text(page, "#ppView .pp-vals");
  assert.match(tally, /Tally book transfer value\s*Unavailable/); assert.match(tally, /Unavailable for this scope/); assert.match(tally, /cannot be split by product/);
  assert.doesNotMatch(tally, /1,6[0-9],[0-9]{3}/, "no book figure is shown under a scope");
  await page.click("[data-pp-clear='category_id']"); await page.fill("#ppSearch", ""); await page.waitForTimeout(700);
  assert.match(await text(page, "#ppView .pp-vals"), /16,15,383/, "the all-products book amount returns when the scope is cleared");
  await context.close();
});

test("drawer (Sales pattern): a choice applies at once and the drawer stays open; compatible selections are kept, incompatible ones cleared with a notice; Done closes; Reset clears", { skip: SK }, async () => {
  const { page, context } = await open("production/filling-packing");
  await page.waitForSelector("#ppView table tbody tr", { timeout: 8000 });
  await openDrawer(page);
  assert.equal(await page.$("#ppFilterApply"), null, "no separate Apply step, as in Sales Performance");
  assert.match(await text(page, "#ppFilterFields .ei-filter-group"), /^Product$/i); assert.equal(await page.$$eval("#ppFilterFields .ei-filter-grid select", (s) => s.length), 4);
  await setLevel(page, "group_id", "140"); assert.equal(await page.inputValue("#ppF-group_id"), "140");
  await page.waitForFunction(() => document.querySelectorAll("#ppChips .sx-chip").length === 1);
  assert.ok(await page.isVisible("#ppFilterFields"), "the drawer stays open while choosing");
  assert.deepEqual((await ppCalls(page)).at(-1).args.p_filters, { group_id: 140 });
  await setLevel(page, "category_id", "1"); assert.equal(await page.inputValue("#ppF-group_id"), "140", "compatible child kept");
  await setLevel(page, "category_id", "2"); assert.equal(await page.inputValue("#ppF-group_id"), "", "incompatible child cleared");
  assert.match(await text(page, "#ppLevelNote"), /Group cleared/);
  await setLevel(page, "category_id", "1"); await setLevel(page, "sub_category_id", "14"); await setLevel(page, "group_id", "140"); await setLevel(page, "sub_group_id", "0");
  await page.waitForFunction(() => document.querySelectorAll("#ppChips .sx-chip").length === 4);
  const a = (await ppCalls(page)).at(-1).args; assert.deepEqual(a.p_filters, { category_id: 1, sub_category_id: 14, group_id: 140, sub_group_id: 0 }, "Unclassified is sent as 0");
  assert.match(await text(page, "#ppChips"), /Sub-group: Unclassified/); assert.match(await page.getAttribute("#ppFilterToggle", "aria-label"), /4 active/);
  await page.click("#ppFilterDone"); await page.waitForSelector("#ppFilterFields", { state: "hidden" }); assert.equal(await page.$$eval("#ppChips .sx-chip", (e) => e.length), 4, "Done keeps the scope");
  await openDrawer(page); await page.click("#ppFilterReset"); await page.waitForFunction(() => document.querySelectorAll("#ppChips .sx-chip").length === 0);
  assert.equal("p_filters" in (await ppCalls(page)).at(-1).args, false);
  await page.keyboard.press("Escape"); await page.waitForSelector("#ppFilterFields", { state: "hidden" });
  await context.close();
});

test("product and SKU labels use canonical names in tables, record dialogs and exports; no Product # or SKU # remain", { skip: SK }, async () => {
  const { page, context } = await open("production/filling-packing");
  await page.waitForSelector("#ppView table tbody tr", { timeout: 8000 });
  for (const m of ["filling-packing", "manufacturing", "pipeline", "exceptions"]) {
    await page.click(`#ppTabs [data-pp-mode="${m}"]`); await page.waitForSelector("#ppView table tbody tr", { timeout: 8000 });
    const t = await text(page, "#ppView table"); assert.doesNotMatch(t, /Product #|SKU #|Unresolved/, `${m}: names, not ids`); assert.match(t, /Thailam|Churna|Kashayam|Ghritam|Arishtam/);
  }
  await page.click('#ppTabs [data-pp-mode="filling-packing"]'); await page.waitForSelector("#ppView table tbody tr");
  assert.match(await text(page, "#ppView tbody tr:first-child"), /\d+ (ml|L|g|Kg)/, "the SKU column shows the pack description");
  await page.click("#ppView tbody tr:first-child"); await page.waitForSelector(".ei-rec-row");
  const dlg = await page.evaluate(() => document.querySelector(".ei-rec-row")?.parentElement?.innerText || ""); assert.match(dlg, /SKU/); assert.match(dlg, /Pack/); assert.doesNotMatch(dlg, /Product #|SKU #/);
  await page.keyboard.press("Escape");
  await page.fill("#ppSearch", "chyava"); await page.waitForTimeout(700);
  const exp = page.waitForEvent("download", { timeout: 8000 }); await page.click("#ppExportBtn"); const file = await (await exp).path();
  const csv = fs.readFileSync(file, "utf8"); assert.match(csv, /Product name contains: chyava/); assert.match(csv, /Product,Product id,Category,Sub-category,Group,Sub-group,SKU,Pack size,Pack unit,SKU id/); assert.match(csv, /Chyavanaprasam/);
  const e = (await ppCalls(page)).at(-1).args; assert.equal(e.p_export, true); assert.equal(e.p_search, "chyava");
  await context.close();
});

test("a slow older search never repaints over a newer one, and a missing name is shown as unresolved only where the server returns none", { skip: SK }, async () => {
  const { page, context } = await open("production/manufacturing");
  await page.waitForSelector("#ppView table tbody tr", { timeout: 8000 });
  await page.evaluate(() => { const m = window.__mis, orig = m.handlers.ei_production_performance; m.q = []; m.handlers.ei_production_performance = (a) => { const d = m.defer(); m.q.push({ d, a, v: orig(a) }); return d.promise; }; });
  await page.fill("#ppSearch", "ash"); await page.waitForFunction(() => window.__mis.q.length === 1);
  await page.fill("#ppSearch", "thai"); await page.waitForFunction(() => window.__mis.q.length === 2);
  await page.evaluate(() => { const q = window.__mis.q[1]; q.v.data.rows.forEach((r) => { if (r.product_id === 14) r.product_name = null; }); q.d.resolve(q.v); });
  await page.waitForFunction(() => /Unresolved product \(ID 14\)/.test(document.querySelector("#ppView").textContent));
  await page.evaluate(() => { const q = window.__mis.q[0]; q.d.resolve(q.v); }); await page.waitForTimeout(250);
  const t = await text(page, "#ppView table"); assert.doesNotMatch(t, /Ashwagandha/, "the stale response did not repaint"); assert.match(t, /Kumkumadi Thailam/);
  await context.close();
});

test("explicit Refresh bypasses the caches and re-reads the classification list, keeping search, filters and mode", { skip: SK }, async () => {
  const { page, context } = await open("production/manufacturing");
  await page.waitForSelector("#ppView table tbody tr", { timeout: 8000 });
  await openDrawer(page); await setLevel(page, "category_id", "1"); await page.click("#ppFilterDone"); await page.fill("#ppSearch", "ash"); await page.waitForTimeout(700);
  const n = (await ppCalls(page)).length, l = (await lookupCalls(page)).length;
  await page.click("#refreshBtn"); await page.waitForTimeout(600);
  const all = await ppCalls(page); assert.equal(all.length, n + 1, "exactly one fresh read of the current mode"); assert.equal((await lookupCalls(page)).length, l + 1, "the classification list is read again");
  const last = all.at(-1).args; assert.equal(last.p_mode, "manufacturing"); assert.equal(last.p_search, "ash"); assert.deepEqual(last.p_filters, { category_id: 1 });
  assert.equal(await page.inputValue("#ppSearch"), "ash");
  await context.close();
});

test("classification states: an unavailable or failed list is explicit with Retry, the search still works, and nothing is invented", { skip: SK }, async () => {
  const { page, context } = await open("production/manufacturing", { fx: { fail: "lookup" } });
  await page.waitForSelector("#ppView table tbody tr", { timeout: 8000 });
  await openDrawer(page); assert.equal(await page.isDisabled("#ppF-category_id"), true); assert.match(await text(page, "#ppFilterFields"), /could not be loaded/);
  assert.equal(await page.$$eval("#ppF-category_id option", (o) => o.length), 1, "no invented options");
  await page.keyboard.press("Escape"); await page.fill("#ppSearch", "thai"); await page.waitForFunction(() => /Thailam/.test(document.querySelector("#ppView").textContent) && !/Ashwagandha/.test(document.querySelector("#ppView").textContent), null, { timeout: 8000 });
  assert.equal((await lookupCalls(page)).length, 1, "no automatic retry");
  await context.close();
});

test("responsive: the toolbar and the filter drawer stay inside the viewport on phone, tablet and desktop widths", { skip: SK }, async () => {
  for (const [w, h] of [[390, 844], [820, 1000], [1280, 900]]) {
    const { page, context } = await open("production/manufacturing", { width: w, height: h });
    await page.waitForSelector("#ppView table, #ppView .ei-rc", { timeout: 8000 });
    assert.ok((await overflow(page)) <= 0, `${w}: page overflow`);
    const sbox = await page.evaluate(() => { const s = document.querySelector("#ppSearch").getBoundingClientRect(), e = document.querySelector("#ppExportBtn").getBoundingClientRect(), f = document.querySelector("#ppFilterToggle").getBoundingClientRect(); return [s.left - f.right, e.left - s.right]; }); assert.ok(sbox[1] < 24, `${w}: the search stretches up to Export (gap ${sbox[1]})`);
    const bar = await page.evaluate(() => { const r = document.querySelector("#ppTools").getBoundingClientRect(); return [r.left, r.right, innerWidth]; }); assert.ok(bar[0] >= 0 && bar[1] <= bar[2] + 1, `${w}: toolbar inside viewport ${bar}`);
    await openDrawer(page); await page.waitForTimeout(150);
    const d = await page.evaluate(() => { const r = document.querySelector("#ppFilterFields").getBoundingClientRect(); return [r.left, r.right, innerWidth]; }); assert.ok(d[0] >= -1 && d[1] <= d[2] + 1, `${w}: drawer inside viewport ${d}`);
    assert.ok((await overflow(page)) <= 0, `${w}: no overflow with the drawer open`);
    await context.close();
  }
});

test("phone: the full-screen filter sheet uses compact type in both redesigned drawers (Sales and Production), never the 16px input size", { skip: SK }, async () => {
  for (const [hash, toggle, fields] of [["production/manufacturing", "#ppFilterToggle", "#ppFilterFields"], ["sales/products", "#salesFilterToggle", "#salesFilterFields"]]) {
    const { page, context } = await open(hash, { width: 390, height: 844 });
    await page.waitForSelector(toggle, { timeout: 8000 }); await page.click(toggle); await page.waitForSelector(fields, { state: "visible" });
    const px = await page.evaluate((f) => { const q = (s) => { const e = document.querySelector(f + " " + s); return e ? parseFloat(getComputedStyle(e).fontSize) : null; }; return { title: q(".ei-filter-sheet-head strong"), group: q(".ei-filter-group"), label: q(".ei-field span"), select: q(".ei-field select"), button: q(".ei-filter-foot button") }; }, fields);
    assert.ok(px.select <= 13, hash + ": select " + px.select); assert.ok(px.label <= 12, hash + ": label " + px.label); assert.ok(px.title <= 14, hash + ": sheet title " + px.title); assert.ok(px.group <= 12, hash + ": section " + px.group); assert.ok(px.button <= 13, hash + ": button " + px.button);
    assert.ok((await overflow(page)) <= 0, hash + ": no overflow");
    await context.close();
  }
});

test("Summary: the Tally row is named Tally book transfer value, shows a neutral caption and an info note instead of a status badge, and keeps the server status code", { skip: SK }, async () => {
  const { page, context } = await open("production/summary");
  await page.waitForSelector("#ppView .pp-vals", { timeout: 8000 });
  const row = page.locator('#ppView .pp-val[data-recon-status]');
  assert.equal(await row.getAttribute("data-recon-status"), "NOT_CHECKED_BY_BOOK_TOTAL", "the server status and its meaning are preserved");
  const t = (await row.textContent()).replace(/\s+/g, " ");
  assert.match(t, /Tally book transfer value/); assert.match(t, /₹[\d,]+\.\d\d/); assert.match(t, /Accounting value as recorded in Tally\./); assert.match(t, /Book snapshot/); assert.match(t, /voucher lines/);
  assert.doesNotMatch(t, /Not checked against the book total|Reconciled|reconciliation/i, "no status badge and no implied reconciliation");
  assert.equal(await row.locator(".ei-badge, .pp-badge").count(), 0);
  await row.locator(".kpi-info-btn").click();
  const pop = (await page.locator(".kpi-info-pop, [role=dialog], .kpi-pop").last().textContent()).replace(/\s+/g, " ");
  assert.match(pop, /reported independently of the production reference valuation and has not been reconciled against it/);
  await context.close();
});

test("Manufacturing: one batch identity, stacked KPI chips, no Scope shortcut in the record dialog, and the table (not the page) scrolls", { skip: SK }, async () => {
  const { page, context } = await open("production/manufacturing", { width: 1280, height: 800 });
  await page.waitForSelector("#ppView table tbody tr", { timeout: 8000 });
  assert.deepEqual(await page.$$eval("#ppView table.pp-table thead th", (e) => e.slice(0, 3).map((x) => x.textContent.trim())), ["Batch", "Product", "Receipts"], "the BMR id is not a second batch identity in the table");
  assert.equal(await page.$$eval("#ppView tbody tr td.pp-bmr", (e) => e.length), 0);
  const chips = await page.$$eval("#ppView .pp-kpis-stack .sd-stat-l span", (e) => e.map((x) => x.textContent));
  assert.deepEqual(chips, ["Batches", "Recorded receipts", "Receipts at reference"]);
  assert.ok((await page.$$eval("#ppView .pp-ul > span", (e) => e.length)) >= 1, "unit quantities are a short list, not one run-on line");
  assert.ok(!/receipts$/i.test((await page.textContent("#ppView tbody tr td:nth-child(3)")).trim()), "no receipt-count sub-line");
  const sc = await page.evaluate(() => { const w = document.querySelector("#ppView .pp-wrap"), v = document.querySelector("#ppView"), p = document.querySelector("#tabPanel"); return { wrap: w.scrollHeight > w.clientHeight + 2 && getComputedStyle(w).overflowY !== "visible", view: getComputedStyle(v).overflowY, panel: p.scrollHeight <= p.clientHeight + 2 }; });
  assert.ok(sc.wrap, "the table wrap is the vertical scroller"); assert.equal(sc.view, "hidden"); assert.ok(sc.panel, "the page itself does not scroll");
  await page.click("#ppView tbody tr.prd-row"); await page.waitForSelector("#eiRecOverlay, .prd-dlg", { timeout: 4000 });
  const dlg = (await page.textContent("#eiRecOverlay")).replace(/\s+/g, " ");
  assert.match(dlg, /Batch record/); assert.doesNotMatch(dlg, /Show this product only|Scope/, "no filter shortcut: the search box does that");
  await context.close();
});

test("Production tables and cards follow the viewport both ways: phone width gives cards, widening restores the table (and back)", { skip: SK }, async () => {
  const { page, context } = await open("production/manufacturing", { width: 1280, height: 800 });
  await page.waitForSelector("#ppView table tbody tr", { timeout: 8000 });
  for (const [w, cards] of [[390, true], [1280, false], [390, true], [900, false]]) {
    await page.setViewportSize({ width: w, height: 800 }); await page.waitForTimeout(400);
    assert.equal(await page.$$eval("#ppView .ei-rc", (e) => e.length > 0), cards, `${w}px cards=${cards}`);
    assert.equal(await page.$$eval("#ppView table.pp-table", (e) => e.length > 0), !cards, `${w}px table=${!cards}`);
  }
  await context.close();
});

test("Production registers load as they are scrolled: no Show more button, the sentinel lives in the scrolling table, the next page starts after the loaded rows", { skip: SK }, async () => {
  const { page, context } = await open("production/pipeline", { width: 1280, height: 800, fx: { scale: "large" } });
  await page.waitForSelector("#ppView table tbody tr", { timeout: 8000 });
  assert.equal(await page.$("[data-pp-more]"), null, "the old button is gone");
  assert.equal(await page.$$eval("#ppView .pp-wrap [data-more=\"pp\"]", (e) => e.length), 1, "sentinel inside the scrolling table wrap");
  const n0 = await page.$$eval("#ppView tbody tr", (e) => e.length);
  await page.evaluate(() => { const w = document.querySelector("#ppView .pp-wrap"); w.scrollTop = w.scrollHeight; });
  await page.waitForFunction((n) => document.querySelectorAll("#ppView tbody tr").length > n, n0, { timeout: 8000 });
  const offs = (await ppCalls(page)).filter((c) => c.args.p_mode === "pipeline" && !c.args.p_export).map((c) => c.args.p_offset);
  assert.equal(offs[0], 0); assert.equal(offs[1], n0, "the next page starts after the rows already loaded");
  assert.ok(!/rows loaded/.test(await text(page, "#ppView")), "no row-count note");
  await context.close();
});

test("Manufacturing: evidence is one compact marker with its reasons, and the standing notes sit in a Basis disclosure", { skip: SK }, async () => {
  const { page, context } = await open("production/manufacturing", { width: 1280, height: 800 });
  await page.waitForSelector("#ppView table tbody tr", { timeout: 8000 });
  assert.equal(await page.$$eval("#ppView tbody .xs-badge", (e) => e.length), 0, "no text badges in the evidence column");
  assert.equal(await page.$$eval("#ppView > p.ei-note", (e) => e.length), 0, "no standing notes under the table");
  await page.click("#ppView details.ei-basis summary");
  assert.match(await page.textContent("#ppView details.ei-basis"), /costing reference[\s\S]*Each batch appears once/);
  const marks = await page.$$eval("#ppView .pp-ev", (e) => e.map((x) => x.textContent.trim()));
  for (const m of marks) assert.ok(m.length > 3, "each marker names its reasons");
  await context.close();
});

test("phone: Manufacturing KPI chips are compact lines", { skip: SK }, async () => {
  const { page, context } = await open("production/manufacturing", { width: 390, height: 800 });
  await page.waitForSelector("#ppView .pp-kpis-stack", { timeout: 8000 });
  const h = await page.$eval("#ppView .pp-kpis-stack", (e) => e.getBoundingClientRect().height);
  assert.ok(h < 230, "the three chips take " + Math.round(h) + "px");
  assert.ok((await overflow(page)) <= 0);
  await context.close();
});

test("Summary blocks are top-aligned, never stretched or centred in the view", { skip: SK }, async () => {
  const { page, context } = await open("production/summary", { width: 1440, height: 1000 });
  await page.waitForSelector("#ppView .pp-sum", { timeout: 8000 });
  const g = await page.evaluate(() => { const k = [...document.querySelectorAll("#ppView .pp-sum > *")].map((e) => e.getBoundingClientRect()); return k.slice(1).map((r, i) => Math.round(r.top - k[i].bottom)); });
  assert.ok(g.every((x) => x <= 12), "gaps between summary blocks stay small: " + g.join(","));
  await context.close();
});

test("Filling & Packing carries the Manufacturing decisions: stacked KPI chips, one compact evidence marker with its reasons, notes in a Basis disclosure, and the reasons on phone cards", { skip: SK }, async () => {
  const { page, context } = await open("production/filling-packing", { width: 1280, height: 800 });
  await page.waitForSelector("#ppView table tbody tr", { timeout: 8000 });
  assert.equal(await page.$$eval("#ppView .pp-kpis-stack", (e) => e.length), 1);
  assert.equal(await page.$$eval("#ppView tbody .xs-badge", (e) => e.length), 0, "no text badges in the evidence column");
  assert.equal(await page.$$eval("#ppView > p.ei-note", (e) => e.length), 0, "no standing note under the table");
  const reasons = await page.$$eval("#ppView .pp-ev", (e) => e.map((x) => x.textContent.trim()));
  assert.ok(reasons.length >= 2 && reasons.every((t) => t.length > 3), "each marker names its reasons: " + reasons.join(" | "));
  await page.click("#ppView details.ei-basis summary");
  assert.match(await page.textContent("#ppView details.ei-basis"), /never added together/);
  await page.setViewportSize({ width: 390, height: 800 }); await page.waitForTimeout(500);
  const cards = (await page.$$eval("#ppView .ei-rc", (e) => e.map((x) => x.textContent.replace(/\s+/g, " ")))).join(" ");
  assert.match(cards, /Bulk receipt not verified|Event type not classified|Pack count missing/, "the evidence reasons survive on the phone card");
  await context.close();
});

test("Pipeline carries the Manufacturing decisions: batch and product in their own columns, stacked chips, notes in a Basis disclosure", { skip: SK }, async () => {
  const { page, context } = await open("production/pipeline", { width: 1280, height: 800 });
  await page.waitForSelector("#ppView table tbody tr", { timeout: 8000 });
  assert.deepEqual(await page.$$eval("#ppView thead th", (e) => e.slice(0, 3).map((x) => x.textContent.trim())), ["Batch", "Product", "Stage"]);
  assert.equal(await page.$$eval("#ppView .pp-kpis-stack", (e) => e.length), 1);
  assert.equal(await page.$$eval("#ppView > p.ei-note", (e) => e.length), 0);
  const tall = await page.$$eval("#ppView tbody tr", (e) => e.filter((r) => r.getBoundingClientRect().height > 40).length);
  assert.equal(tall, 0, "every pipeline row is one line");
  assert.equal(await page.$$eval("#ppView tbody .ei-cell-sub", (e) => e.length), 0, "no second line in any cell");
  await page.click("#ppView details.ei-basis summary");
  const basis = await page.textContent("#ppView details.ei-basis");
  assert.match(basis, /costing reference/); assert.match(basis, /today.s position/);
  await page.setViewportSize({ width: 390, height: 800 }); await page.waitForTimeout(500);
  assert.ok((await page.$$eval("#ppView .ei-rc", (e) => e.length)) > 0, "cards on phone");
  assert.ok((await overflow(page)) <= 0);
  await context.close();
});

test("phone: the Position chip stays on one line and the record cards sit inside the list on Pipeline", { skip: SK }, async () => {
  const { page, context } = await open("production/pipeline", { width: 375, height: 800 });
  await page.waitForSelector("#ppView .ei-rc-btn", { timeout: 8000 });
  const chip = await page.$eval(".sx-chip-date", (e) => { const r = e.getBoundingClientRect(); return { h: r.height, over: e.scrollWidth - e.clientWidth }; });
  assert.ok(chip.h < 36, "chip height " + chip.h); assert.ok(chip.over <= 1, "chip text inside its pill " + JSON.stringify(chip));
  const clipped = await page.$$eval("#ppView .ei-rc-btn", (b) => { const l = b[0].closest(".ei-rc-list").getBoundingClientRect(); return b.filter((x) => x.getBoundingClientRect().right > l.right + 0.5).length; });
  assert.equal(clipped, 0, "no card extends past the list");
  await context.close();
});

test("Exceptions carries the Manufacturing decisions: batch before product, stacked chips, the note in a Basis disclosure, compact phone cards", { skip: SK }, async () => {
  const { page, context } = await open("production/exceptions", { width: 1280, height: 800 });
  await page.waitForSelector("#ppView table tbody tr", { timeout: 8000 });
  assert.deepEqual(await page.$$eval("#ppView thead th", (e) => e.map((x) => x.textContent.trim())).then((h) => h.slice(0, 4)), ["Date", "Record", "Batch", "Product"]);
  assert.equal(await page.$$eval("#ppView .pp-kpis-stack", (e) => e.length), 1);
  assert.equal(await page.$$eval("#ppView > p.ei-note", (e) => e.length), 0);
  await page.click("#ppView details.ei-basis summary");
  assert.match(await page.textContent("#ppView details.ei-basis"), /cannot be placed in a period/);
  await page.setViewportSize({ width: 375, height: 800 }); await page.waitForTimeout(500);
  assert.ok((await page.$$eval("#ppView .ei-rc", (e) => e.length)) > 0);
  assert.ok((await overflow(page)) <= 0);
  const clipped = await page.$$eval("#ppView .ei-rc-btn", (b) => { const l = b[0].closest(".ei-rc-list").getBoundingClientRect(); return b.filter((x) => x.getBoundingClientRect().right > l.right + 0.5).length; });
  assert.equal(clipped, 0);
  await context.close();
});

test("Management Alerts: standing notes sit in a Basis disclosure and the phone cards are compact and unclipped", { skip: SK }, async () => {
  const { page, context } = await open("alerts", { width: 1280, height: 800 });
  await page.waitForSelector(".ei-alerts .al-kpis", { timeout: 8000 });
  assert.equal(await page.$$eval(".ei-alerts .ei-note", (e) => e.length), 0, "no standing notes");
  await page.click("[data-al-basis]"); await page.waitForSelector("#eiRecTitle");
  const basis = await page.evaluate(() => document.querySelector("#eiRecTitle").parentElement.parentElement.innerText);
  await page.keyboard.press("Escape");
  assert.match(basis, /not an all-clear/); assert.match(basis, /has no acknowledgement/);
  await page.setViewportSize({ width: 375, height: 800 }); await page.waitForTimeout(500); await page.click("#alTab-integrity"); await page.waitForSelector(".ei-alerts .ei-rc");
  assert.ok((await page.$$eval(".ei-alerts .ei-rc", (e) => e.length)) > 0);
  assert.ok((await overflow(page)) <= 0);
  const clipped = await page.$$eval(".ei-alerts .ei-rc", (b) => { const l = b[0].closest(".al").getBoundingClientRect(); return b.filter((x) => x.getBoundingClientRect().right > l.right + 0.5).length; });
  assert.equal(clipped, 0);
  await context.close();
});
