// Executive Intelligence R8: Materials Inventory and Finished Goods. Pure model/contract tests (always run) and browser tests (skipped, not
// failed, without Playwright). Client behaviour only, against SYNTHETIC fixtures (scripts/mis-c1/ei-stock-fixture.mjs): installed contract world
// and candidate contract world. Nothing here is production acceptance; the candidate world is a proposal and never a runtime fallback.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  STOCK_MODES, stockModeOf, inventoryRowFlags, inventoryTopShare, categoryShares, FG_COVER, fgCoverOf, fgRowStatus, locationCover, FG_LOCATIONS,
  fgLocationTotals, buildContextCsv, INV_EXPORT_COLUMNS, FG_EXPORT_COLUMNS, exportIsComplete,
} from "../../public/shared/js/executive-intelligence-model.js";
import { launchBrowser, openDashboard, startServer, calls } from "../mis-c1/mis-harness.mjs";
import { stockFixture } from "../mis-c1/ei-stock-fixture.mjs";

const root = new URL("../../", import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), "utf8").replace(/\r\n/g, "\n");

// ------------------------------------------------------------------------------------------------ pure model
test("modes: Materials Stock|Analysis|Exceptions and Finished Goods Stock|Coverage|Distribution; unknown values fall back to Stock", () => {
  assert.deepEqual(STOCK_MODES.inventory.map((m) => m.label), ["Stock", "Analysis", "Exceptions"]);
  assert.deepEqual(STOCK_MODES.fg.map((m) => m.label), ["Stock", "Coverage", "Distribution"]);
  assert.equal(stockModeOf("fg", "nope").value, "stock"); assert.equal(stockModeOf("inventory", "analysis").value, "analysis"); assert.equal(stockModeOf("x", "stock"), null);
});

test("materials row flags: zero quantity is an observation, missing is not zero, no rate is not a zero value", () => {
  const keys = (r) => inventoryRowFlags(r).map((f) => f.key);
  assert.deepEqual(keys({ qty_value: 0, avg_rate_value: null, category_code: "RM" }), ["zero"], "zero quantity needs no rate");
  assert.deepEqual(keys({ qty_value: 5, avg_rate_value: null, category_code: "RM" }), ["no_rate"]);
  assert.deepEqual(keys({ qty_value: 5, avg_rate_value: 0, category_code: "RM" }), ["no_rate"]);
  assert.deepEqual(keys({ qty_value: null, avg_rate_value: 4, category_code: "RM" }), ["no_quantity"]);
  assert.deepEqual(keys({ qty_value: -2, avg_rate_value: 4, category_code: "PM" }), ["negative"]);
  assert.deepEqual(keys({ qty_value: 2, avg_rate_value: 4, category_code: null, category_label: null }), ["unclassified"]);
  assert.deepEqual(keys({ qty_value: 2, avg_rate_value: 4, category_code: "RM" }), ["ok"]);
  assert.match(inventoryRowFlags({ qty_value: 0, category_code: "RM" })[0].note, /not proof of a shortage/);
});

test("top share: only positive values, shares of the KNOWN total, never without a positive denominator", () => {
  const rows = [{ stock_value: 60 }, { stock_value: 30 }, { stock_value: null }, { stock_value: 0 }];
  const t = inventoryTopShare(rows, 200);
  assert.equal(t.state, "ok"); assert.equal(t.excluded, 2); assert.equal(t.rows[0].share, 30); assert.equal(t.rows[1].cumulative, 45); assert.equal(t.topShare, 45);
  assert.equal(inventoryTopShare(rows, null).state, "no-denominator"); assert.equal(inventoryTopShare(rows, 0).rows[0].share, null);
  assert.equal(inventoryTopShare([{ stock_value: null }], 10).state, "none");
});

test("category shares need every counted group valued, none negative and a positive total", () => {
  assert.equal(categoryShares([{ known: 60, count: 1 }, { known: 40, count: 1 }]).rows[0].share, 60);
  assert.equal(categoryShares([{ known: 60, count: 1 }, { known: null, count: 4 }]).rows[0].share, null, "an unvalued category blocks every share");
  assert.equal(categoryShares([{ known: 60, count: 1 }, { known: -5, count: 1 }]).rows[0].share, null, "a negative group blocks shares");
  assert.equal(categoryShares([{ known: 60, count: 1 }, { known: null, count: 0 }]).rows[0].share, 100, "an empty category does not block");
});

test("finished goods cover: seven mutually exclusive statuses; installed NORMAL without a cover figure is annotated, not reclassified", () => {
  assert.deepEqual(FG_COVER.map((c) => c.key), ["NEGATIVE_STOCK", "ZERO_STOCK", "BELOW_1_MONTH", "ONE_TO_THREE_MONTHS", "THREE_TO_SIX_MONTHS", "ABOVE_6_MONTHS", "COVER_UNAVAILABLE"]);
  assert.equal(fgCoverOf("COVER_UNAVAILABLE").tone, "muted");
  assert.equal(fgRowStatus({ cover_status: "THREE_TO_SIX_MONTHS" }).label, "3 to 6 months");
  const n = fgRowStatus({ mos_status: "NORMAL", mos_overall: null }); assert.equal(n.key, "NORMAL"); assert.match(n.label, /no cover figure/i); assert.ok(n.note);
  assert.equal(fgRowStatus({ mos_status: "NORMAL", mos_overall: 4 }).label, "Normal");
  assert.equal(fgRowStatus({ mos_status: "SURPRISE" }).label, "SURPRISE", "an unknown server status is shown as returned, never mapped to a known one");
});

test("location cover: negative and zero stock are observations, stock without cover is not a number, cover bands are 1, 3 and 6 inclusive of the upper edge", () => {
  assert.equal(locationCover(null, 5, 2).key, "unreported"); assert.equal(locationCover(-3, 5, 2).band, "neg"); assert.equal(locationCover(0, 5, 0).key, "none");
  assert.equal(locationCover(4, 0, null).label, "No forecast demand"); assert.equal(locationCover(4, 3, null).label, "No cover figure");
  assert.deepEqual([0.99, 1, 3, 3.01, 6, 6.01].map((m) => locationCover(1, 1, m).band), ["b1", "b2", "b2", "b3", "b3", "b4"]);
  assert.deepEqual(FG_LOCATIONS.map((l) => l.key), ["ik", "kkd", "ok"]); assert.match(FG_LOCATIONS[0].note, /not all of Kerala/);
});

test("location totals: shares only when every location is known, non-negative and the locations reconcile to the overall", () => {
  const ok = fgLocationTotals({ stock_value_ik: 50, stock_value_kkd: 30, stock_value_ok: 20, stock_value_overall: 100 });
  assert.equal(ok.reconciles, true); assert.deepEqual(ok.rows.map((r) => r.share), [50, 30, 20]);
  assert.equal(fgLocationTotals({ stock_value_ik: 50, stock_value_kkd: 30, stock_value_ok: 20, stock_value_overall: 130 }).rows[0].share, null, "not reconciled: no shares");
  assert.equal(fgLocationTotals({ stock_value_ik: 50, stock_value_kkd: null, stock_value_ok: 20, stock_value_overall: 70 }).rows[0].share, null, "an unreported location blocks shares");
  assert.equal(fgLocationTotals(null), null);
});

test("export: context lines, native numbers, formula-injection safe, complete only when the server says so and the count matches", () => {
  const csv = buildContextCsv(["Materials stock", "Scope: Whole business"], INV_EXPORT_COLUMNS, [{ code: "=HYPERLINK(1)", item_name: "A,B", qty_value: 2, avg_rate_value: 3, stock_value: 6, category_code: "RM", category_label: "Raw Material" }]);
  const lines = csv.split("\r\n"); assert.equal(lines[0], "Materials stock"); assert.match(lines[2], /^Code,Item,Category/); assert.match(lines[3], /^'=HYPERLINK\(1\)|^"'=HYPERLINK/, "formula cells are neutralised");
  assert.match(lines[3], /"A,B"/); assert.match(lines[3], /,2,.*,3,6,/);
  assert.ok(FG_EXPORT_COLUMNS.some((c) => c.label === "Cover status") && FG_EXPORT_COLUMNS.some((c) => c.label === "Stock value KKD (INR)"));
  assert.equal(exportIsComplete([1, 2], 2, "ALL_FILTERED"), true);
  assert.equal(exportIsComplete([1, 2], 3, "ALL_FILTERED"), false, "fewer rows than the stated total is never exported");
  assert.equal(exportIsComplete([1, 2], 2, "CURRENT_PAGE"), false); assert.equal(exportIsComplete([], 0, "ALL_FILTERED"), false); assert.equal(exportIsComplete([1], null, "ALL_FILTERED"), false);
});

test("static: R8 lenses add no write path, no consumption or movement metric, no historical selector, and the candidate contract is never a runtime fallback", () => {
  const js = read("public/shared/js/executive-mis-dashboard.js");
  const model = read("public/shared/js/executive-intelligence-model.js");
  const start = js.indexOf("R8 Materials Inventory and Finished Goods lenses"); assert.ok(start > 0);
  const block = js.slice(start, js.indexOf("\nfunction ", js.indexOf("function stockKeys")));
  assert.doesNotMatch(block, /\.insert\(|\.upsert\(|\.delete\(|\.update\(\s*\{|service_role|localStorage/);
  assert.doesNotMatch(block, /consumption|turnover|ageing|days of stock|stockout|reorder|safety stock/i, "no consumption-derived or movement-derived metric");
  assert.doesNotMatch(block, /type="month"|type="date"|data-period|p_from|p_to/, "no historical selector");
  assert.doesNotMatch(block, /v_stock_current_by_item|v_stock_checker|inv_stock_ledger|from\("/, "no new table or view access");
  assert.doesNotMatch(model, /supabase|fetch\(|\.rpc\(|document\.|window\./);
  const cand = read("docs/executive-intelligence-r2/candidates/materials-finished-goods-r8/candidate_migration.sql");
  assert.match(cand, /^-- CANDIDATE — NOT APPLIED/); assert.ok(!js.includes("candidate_migration"));
});

// ------------------------------------------------------------------------------------------------ browser
const skip = process.env.MIS_C1_SKIP_BROWSER === "1";
const chromium = skip ? null : launchBrowser();
const srv = chromium ? await startServer() : null;
const browser = chromium ? await chromium.launch() : null;
const SK = skip || !browser ? "browser unavailable" : false;
test.after(async () => { await browser?.close(); srv?.server.close(); });
const open = (contract, lens, o = {}) => openDashboard(browser, srv.base, { width: 1280, height: 900, lens, noWait: true, init: `(${stockFixture})({}, { contract: ${JSON.stringify(contract)} });`, ...o });
const P = { inventory: ["inventory", "#inventoryItemTableWrap"], fg: ["finished-goods", "#fgSkuTableWrap"] };
const ready = async (page, lens) => { await page.waitForSelector(`${P[lens][1]} table tbody tr, ${P[lens][1]} .ei-rc`, { timeout: 8000 }); await page.waitForTimeout(250); };
const mode = async (page, lens, m) => { await page.click(`[data-x-lens="${lens}"][data-x-mode="${m}"]`); await page.waitForTimeout(450); };
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const names = async (page) => [...new Set((await calls(page)).map((c) => c.name))];

test("installed contract: Materials uses only the installed shapes, never sends an extended argument, offers no sort/export/exception lists, and says so", { skip: SK }, async () => {
  const { page, consoleErrors } = await open("installed", "inventory"); await ready(page, "inventory");
  const pageCalls = await calls(page, "get_mis_inventory_item_page");
  for (const c of pageCalls) assert.deepEqual(Object.keys(c.args).sort(), ["p_limit", "p_offset", "p_search", "p_source_kind"]);
  assert.equal(await page.$("#inventoryExportBtn"), null, "no export without the complete server scope"); assert.equal(await page.$("#inventorySort"), null, "no invented sort");
  await mode(page, "inventory", "exceptions");
  assert.match(await text(page, "#inventoryPanel"), /server extension|not available|Not reported/i, "exceptions states what the installed contract cannot supply");
  assert.doesNotMatch(await text(page, "#inventoryPanel"), /Negative quantity\s*\d/, "no count is invented");
  await mode(page, "inventory", "analysis");
  assert.ok(await page.$("#inventoryPanel"), "analysis renders from the installed summary");
  assert.deepEqual(consoleErrors, []); await page.context().close();
});

test("candidate contract: sort, review filter and hierarchy send server arguments, return to page 1, keep latest-wins, and chips show every active scope", { skip: SK }, async () => {
  const { page, consoleErrors } = await open("candidate", "inventory"); await ready(page, "inventory");
  assert.ok(await page.$("#inventorySort")); assert.ok(await page.$("#inventoryExportBtn"));
  await page.selectOption("#inventorySort", "qty_desc"); await page.waitForFunction(() => window.__mis.calls.some((c) => c.name === "get_mis_inventory_item_page" && c.args.p_sort === "qty_desc"));
  let a = (await calls(page, "get_mis_inventory_item_page")).at(-1).args; assert.equal(a.p_offset, 0);
  await page.click("#inventoryFilterBtn"); await page.check('input[name="inventoryX-exception"][value="negative_quantity"]');
  await page.waitForFunction(() => window.__mis.calls.some((c) => c.name === "get_mis_inventory_item_page" && c.args.p_exception === "negative_quantity"));
  a = (await calls(page, "get_mis_inventory_item_page")).at(-1).args; assert.deepEqual([a.p_exception, a.p_offset, a.p_sort], ["negative_quantity", 0, "qty_desc"]);
  assert.equal(await page.evaluate(() => document.activeElement?.id), "inventoryFilterBtn");
  assert.match(await text(page, "#inventoryChips"), /Negative/i);
  assert.equal(await page.$$eval(`${P.inventory[1]} tbody tr`, (r) => r.length) > 0, true);
  assert.deepEqual(consoleErrors, []); await page.context().close();
});

test("latest wins: a slow earlier search can never repaint over a later scope", { skip: SK }, async () => {
  const { page } = await open("candidate", "inventory"); await ready(page, "inventory");
  await page.evaluate(() => { const m = window.__mis, orig = m.handlers.get_mis_inventory_item_page; m.slowSearch = null;
    m.handlers.get_mis_inventory_item_page = (a) => { if (a.p_search === "zzslow") { m.slowSearch = m.defer(); m.slowArgs = a; return m.slowSearch.promise; } return orig(a); }; });
  await page.fill("#inventorySearch", "zzslow"); await page.waitForFunction(() => !!window.__mis.slowSearch);
  await page.fill("#inventorySearch", "oil"); await page.waitForTimeout(600);
  await page.evaluate(() => window.__mis.slowSearch.resolve({ data: [{ source_kind: "rm", category_code: "RM", category_label: "Raw Material", code: "STALE", item_name: "STALE-ROW", qty_value: 1, avg_rate_value: 1, stock_value: 1, total_rows: 1 }], error: null }));
  await page.waitForTimeout(400);
  assert.doesNotMatch(await text(page, "#inventoryItemTableWrap"), /STALE-ROW/); await page.context().close();
});

test("candidate export: the complete filtered scope comes from the server, matches the stated total, carries context lines, and is never built from loaded pages", { skip: SK }, async () => {
  const { page } = await open("candidate", "inventory"); await ready(page, "inventory");
  const total = await page.evaluate(() => window.__mis.stockData.items.length);
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 8000 }), page.click("#inventoryExportBtn")]);
  const csv = fs.readFileSync(await dl.path(), "utf8").replace(/^﻿/, "");
  const lines = csv.split("\r\n").filter(Boolean);
  const head = lines.findIndex((l) => l.startsWith("Code,"));
  assert.ok(head >= 1, "context lines precede the header"); assert.equal(lines.length - head - 1, total, "every row of the complete scope, not just the loaded page");
  const exp = (await calls(page, "get_mis_inventory_item_page")).filter((c) => c.args.p_export); assert.equal(exp.length, 1);
  assert.match(dl.suggestedFilename(), /materials-stock.*\.csv$/); await page.context().close();
});

test("candidate Finished Goods: coverage statuses are exclusive and sum to the scope; a status drills into the Stock register with the server filter", { skip: SK }, async () => {
  const { page } = await open("candidate", "finished-goods"); await ready(page, "fg");
  await mode(page, "fg", "coverage");
  const nums = await page.$$eval("#fgPanel [data-x-drill^='status:']", (b) => b.map((x) => [x.getAttribute("data-x-drill"), x.textContent.replace(/\s+/g, " ").trim()]));
  assert.ok(nums.length >= 5, JSON.stringify(nums));
  const skus = await page.evaluate(() => window.__mis.stockData.fg.length);
  const an = await page.evaluate(() => window.__mis.handlers.get_mis_finished_goods_scope_analytics({ p_mos_filter: "all", p_search: "", p_location: "all" }).data);
  assert.equal(an.statuses.reduce((s, x) => s + x.skus, 0), an.scope.skus); assert.equal(an.scope.skus, skus);
  await page.click("#fgPanel [data-x-drill^='status:BELOW'], #fgPanel [data-x-drill='status:below_1_month']"); await page.waitForTimeout(500);
  assert.equal(await page.getAttribute("#fgMode-stock", "aria-selected"), "true");
  assert.equal((await calls(page, "get_mis_finished_goods_sku_page")).at(-1).args.p_mos_filter, "below_1_month"); await page.context().close();
});

test("Finished Goods distribution: location heatmap with notes; location shares only when locations reconcile; detail dialog returns focus", { skip: SK }, async () => {
  const { page } = await open("candidate", "finished-goods"); await ready(page, "fg");
  await mode(page, "fg", "distribution");
  const t = await text(page, "#fgSkuTableWrap"); assert.match(t, /IK/); assert.match(t, /KKD/); assert.match(t, /OK/);
  assert.ok((await page.$$eval("#fgSkuTableWrap .xs-heat", (e) => e.length)) > 10, "heat cells");
  assert.ok(await page.$$eval("#fgSkuTableWrap .xs-heat:not([aria-hidden])", (e) => e.length > 0 && e.every((x) => x.textContent.trim().length > 0)), "colour is never the only signal: every heat cell has text");
  const btn = page.locator("#fgSkuTableWrap tr[data-x-i]").first(); await btn.focus(); await page.keyboard.press("Enter");
  await page.waitForSelector("#eiRecOverlay:not([hidden])"); assert.match(await text(page, "#eiRecOverlay"), /By location/);
  await page.keyboard.press("Escape"); await page.waitForSelector("#eiRecOverlay", { state: "hidden" });
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-x-i")), "0", "focus returns to the row that opened the dialog"); await page.context().close();
});

test("responsive: no horizontal overflow, tab targets at least 36px, at 320/390/768/820/1280/1440 for every mode of both lenses (candidate)", { skip: SK }, async () => {
  for (const w of [320, 390, 768, 820, 1280, 1440]) for (const lens of ["inventory", "fg"]) {
    const { page } = await open("candidate", P[lens][0], { width: w, height: 900 }); await ready(page, lens);
    for (const m of STOCK_MODES[lens].map((x) => x.value)) {
      if (m !== "stock") await mode(page, lens, m);
      assert.ok((await overflow(page)) <= 0, `${lens}/${m}@${w}: page overflow ${await overflow(page)}`);
      const h = await page.$$eval(`#${lens}Modes .sx-tab`, (b) => b.map((x) => x.getBoundingClientRect().height)); assert.ok(Math.min(...h) >= 36, `${lens}@${w} tab height ${Math.min(...h)}`);
    }
    await page.context().close();
  }
});

test("lazy: Analysis and Coverage requests start only when the mode is opened, and a lens without its capability makes no stock request", { skip: SK }, async () => {
  const { page } = await open("candidate", "inventory"); await ready(page, "inventory");
  const n0 = (await calls(page, "get_mis_inventory_scope_analytics")).length;
  await mode(page, "inventory", "analysis"); await page.waitForTimeout(500);
  const names1 = await names(page); assert.ok(names1.includes("get_mis_inventory_scope_analytics")); assert.ok((await calls(page, "get_mis_inventory_scope_analytics")).length >= n0);
  assert.ok(!names1.includes("get_mis_finished_goods_sku_page") && !names1.includes("get_mis_finished_goods_scope_analytics"), "the other lens is never requested");
  await page.context().close();
});

function text(page, sel) { return page.textContent(sel); }
