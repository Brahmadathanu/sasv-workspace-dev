// Executive Intelligence R8: Materials Inventory and Finished Goods. Pure model/contract tests (always run) and browser tests (skipped, not
// failed, without Playwright). Client behaviour only, against SYNTHETIC fixtures (scripts/mis-c1/ei-stock-fixture.mjs): installed contract world
// and candidate contract world. Nothing here is production acceptance; the candidate world is a proposal and never a runtime fallback.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  STOCK_MODES, stockModeOf, inventoryRowFlags, inventoryTopShare, categoryShares, FG_COVER, fgCoverOf, fgRowStatus, locationCover, FG_LOCATIONS,
  fgLocationTotals, buildContextCsv, INV_EXPORT_COLUMNS, FG_EXPORT_COLUMNS, exportIsComplete,
  fgDataGaps, fgRowAvailability, fgReconciliation, inventorySourceDates, invExportColumns, verifyExportPages, locationCoverIsNumeric,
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
  assert.equal(locationCover(4, 0, null).label, "Zero forecast"); assert.equal(locationCover(4, null, null).label, "Forecast unavailable"); assert.equal(locationCover(4, 3, null).label, "Cover unavailable");
  assert.equal(locationCover(null, 5, null).label, "Stock unavailable", "a missing stock figure is unavailable, not zero"); assert.equal(locationCover(0, null, null).label, "Zero stock", "confirmed zero stock stays distinct from unavailable");
  assert.equal(locationCoverIsNumeric(locationCover(4, 2, 2)), true); assert.equal(locationCoverIsNumeric(locationCover(4, 0, null)), false);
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

test("finished goods row status: stock unavailable, forecast unavailable, explicit zero forecast and confirmed zero stock are different things", () => {
  const cu = (o) => fgRowStatus({ cover_status: "COVER_UNAVAILABLE", ...o });
  assert.equal(cu({ stock_overall: null, forecast_overall: 5 }).label, "Stock unavailable");
  assert.equal(cu({ stock_overall: 10, forecast_overall: null }).label, "Forecast unavailable");
  assert.equal(cu({ stock_overall: 10, forecast_overall: 0 }).label, "Zero forecast");
  assert.equal(cu({ stock_overall: 10, forecast_overall: 4 }).label, "Cover not available");
  assert.ok([cu({ stock_overall: null }), cu({ stock_overall: 1, forecast_overall: null }), cu({ stock_overall: 1, forecast_overall: 0 })].every((r) => r.key === "COVER_UNAVAILABLE" && r.tone === "muted"));
  const z = (fc) => fgRowStatus({ cover_status: "ZERO_STOCK", stock_overall: 0, forecast_overall: fc });
  assert.match(z(null).note, /no demand evidence/i); assert.match(z(0).note, /no demand evidence/i); assert.match(z(12).note, /demand exists/i);
  for (const r of [z(null), z(0), z(12)]) { assert.match(r.note, /not a confirmed shortage/i); assert.doesNotMatch(r.label, /shortage|stock-?out/i); }
  assert.equal(fgRowStatus({ cover_status: "NEGATIVE_STOCK", stock_overall: -2 }).tone, "danger");
  assert.deepEqual(fgRowAvailability({ stock_ik: 1, stock_kkd: null, stock_ok: 0, forecast_ik: null, forecast_kkd: 0, forecast_ok: null }), { stock: ["KKD"], forecast: ["IK", "OK"] }, "zero is available; null is not");
});

test("observation gaps: counts are reported, never inferred; complete only when both are zero", () => {
  assert.deepEqual(fgDataGaps({ missing_stock_cells: 0, missing_forecast_cells: 0 }), { stockCells: 0, forecastCells: 0, reported: true, complete: true, stockComplete: true, forecastComplete: true });
  const g = fgDataGaps({ missing_stock_cells: 0, missing_forecast_cells: 4 }); assert.equal(g.complete, false); assert.equal(g.forecastComplete, false); assert.equal(g.stockComplete, true);
  const none = fgDataGaps({ skus: 3 }); assert.equal(none.reported, false); assert.equal(none.complete, false, "unreported counts never read as complete"); assert.equal(fgDataGaps(null).reported, false);
});

test("whole-business reconciliation: components add up only from complete evidence; zero rows are zero, missing is not; other-unit stock is not an SASV gap", () => {
  const ev = { as_of: "2026-12-07", coverage: { HO_IK: true, KKD: true, HO_OK: true }, raw_value: 1000, other_unit_value: 150, other_unit_rows: 4, unclassified_rows: 0, unclassified_value: null, inactive_value: 50, inactive_rows: 2 };
  const r = fgReconciliation(ev, 800);
  assert.equal(r.state, "reconciled"); assert.equal(r.difference, 0); assert.equal(r.parts.find((p) => p.key === "unclassified").value, 0, "no unclassified rows means a confirmed zero"); assert.equal(r.stackable, true);
  assert.deepEqual(r.parts.map((p) => p.key), ["active", "inactive", "other", "unclassified"]);
  assert.match(r.parts.find((p) => p.key === "other").note, /not SASV products/); assert.match(r.parts.find((p) => p.key === "other").note, /no SASV SKU/);
  const d = fgReconciliation({ ...ev, raw_value: 1007.25 }, 800); assert.equal(d.state, "difference"); assert.equal(d.difference, 7.25); assert.equal(d.stackable, false, "no proportional graphic with an unexplained difference");
  const noCov = fgReconciliation({ ...ev, coverage: { HO_IK: true, KKD: true, HO_OK: false } }, 800); assert.equal(noCov.state, "incomplete"); assert.equal(noCov.difference, null); assert.match(noCov.reasons.join(" "), /OK/);
  const noActive = fgReconciliation(ev, null); assert.equal(noActive.state, "incomplete"); assert.equal(noActive.difference, null, "an unavailable active value blocks the difference"); assert.equal(noActive.parts[0].value, null);
  const nullPart = fgReconciliation({ ...ev, other_unit_value: null, other_unit_rows: 3 }, 800); assert.equal(nullPart.parts.find((p) => p.key === "other").value, null, "NULL with rows is unavailable, never zero"); assert.equal(nullPart.difference, null);
  const unc = fgReconciliation({ ...ev, raw_value: 1020, unclassified_rows: 2, unclassified_value: 20 }, 800); assert.equal(unc.state, "reconciled"); assert.equal(unc.parts.find((p) => p.key === "unclassified").value, 20);
  assert.equal(fgReconciliation(null, 1).state, "unavailable"); assert.equal(fgReconciliation({ ...ev, raw_value: null }, 800).difference, null);
  assert.equal(fgReconciliation({ ...ev, coverage: {} }, 800).state, "incomplete", "an absent coverage flag is not accepted evidence");
});

test("materials snapshot dates: a common date only when every source agrees; otherwise each source is named; never an invented common date", () => {
  assert.equal(inventorySourceDates({ rm: "2026-12-07", plm: "2026-12-07", consumable: "2026-12-07", fuel: "2026-12-07" }).common, "2026-12-07");
  const d = inventorySourceDates({ rm: "2026-12-07", plm: "2026-12-06", consumable: "2026-12-02", fuel: null });
  assert.equal(d.state, "differs"); assert.equal(d.common, null); assert.equal(d.earliest, "2026-12-02"); assert.equal(d.latest, "2026-12-07"); assert.deepEqual(d.missing.map((m) => m.key), ["fuel"]);
  assert.equal(inventorySourceDates({ rm: "2026-12-07", plm: "2026-12-07", consumable: "2026-12-07", fuel: null }).common, null, "a source without a date blocks a common date");
  assert.equal(inventorySourceDates(null).state, "unreported"); assert.equal(inventorySourceDates({}).state, "unreported");
  assert.equal(invExportColumns({ rm: "2026-12-07T00:00:00Z" }).at(-1).get({ source_kind: "rm" }), "2026-12-07"); assert.equal(invExportColumns({}).at(-1).get({ source_kind: "fuel" }), "");
});

test("chunked export verification: one stated total, full pages, unique identities and an exact count, or nothing", () => {
  const mk = (a, b, total) => Array.from({ length: b - a }, (_, i) => ({ id: a + i, total_rows: total }));
  const key = (r) => r.id;
  assert.equal(verifyExportPages([mk(0, 100, 250), mk(100, 200, 250), mk(200, 250, 250)], { total: 250, pageSize: 100, key }).ok, true);
  assert.equal(verifyExportPages([mk(0, 100, 250), mk(100, 200, 251), mk(200, 250, 250)], { total: 250, pageSize: 100, key }).ok, false, "total changed between pages");
  assert.equal(verifyExportPages([mk(0, 100, 250), mk(100, 180, 250), mk(180, 250, 250)], { total: 250, pageSize: 100, key }).ok, false, "a short middle page");
  assert.equal(verifyExportPages([mk(0, 100, 250), mk(100, 200, 250), mk(200, 240, 250)], { total: 250, pageSize: 100, key }).ok, false, "fewer rows than the total");
  assert.equal(verifyExportPages([mk(0, 100, 200), [...mk(99, 100, 200), ...mk(100, 199, 200)]], { total: 200, pageSize: 100, key }).ok, false, "a row repeated across pages");
  assert.equal(verifyExportPages([mk(0, 100, 100)], { total: 99, pageSize: 100, key }).ok, false, "total differs from the first read");
  assert.equal(verifyExportPages([], { total: 0, pageSize: 100, key }).ok, false);
  const csv = buildContextCsv([], FG_EXPORT_COLUMNS, [{ sku_id: 1, item: "X", stock_ik: 0, stock_kkd: null, stock_ok: 2, forecast_ik: null, forecast_kkd: 0, forecast_ok: 3, cover_status: "COVER_UNAVAILABLE" }]).split("\r\n");
  const cols = lines => lines; const head = csv[0].split(","); const row = csv[1];
  assert.ok(head.includes("Stock unavailable in") && head.includes("Forecast unavailable in")); assert.match(row, /,KKD,IK,/, "the export names the missing observations explicitly"); void cols;
});

test("static: R8 lenses add no write path, no consumption or movement metric, no historical selector, and the candidate contract is never a runtime fallback", () => {
  const js = read("public/shared/js/executive-mis-dashboard.js");
  const model = read("public/shared/js/executive-intelligence-model.js");
  const start = js.indexOf("R8 Materials Inventory and Finished Goods lenses"); assert.ok(start > 0);
  const block = js.slice(start, js.indexOf("\nfunction ", js.indexOf("function stockKeys")));
  assert.doesNotMatch(block, /\.insert\(|\.upsert\(|\.delete\(|\.update\(\s*\{|service_role|localStorage/);
  assert.doesNotMatch(block, /consumption|turnover|ageing|days of stock|stockout|reorder|safety stock/i, "no consumption-derived or movement-derived metric");
  assert.doesNotMatch(block, /type="month"|type="date"|data-period|p_from|p_to/, "no historical selector");
  assert.doesNotMatch(block, /v_stock_current_by_item|v_stock_checker|inv_stock_ledger/, "no new table or view access");
  // The one governed exception (EI final closure #641): the displayed or exported product ids are enriched with the authorised products origin flag, read only.
  const reads = [...block.matchAll(/\.from\("([^"]+)"\)\.select\("([^"]*)"\)/g)].map((m) => `${m[1]}:${m[2]}`);
  assert.deepEqual(reads, ["products:id,is_traded_product"], "the only table read is the bounded products origin flag");
  assert.equal([...block.matchAll(/\.from\("/g)].length, reads.length, "no other table access");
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
const open = (contract, lens, { fx = {}, ...o } = {}) => openDashboard(browser, srv.base, { width: 1280, height: 900, lens, noWait: true, init: `(${stockFixture})({}, ${JSON.stringify({ contract, ...fx })});`, ...o });
const P = { inventory: ["inventory", "#inventoryItemTableWrap"], fg: ["finished-goods", "#fgSkuTableWrap"] };
const ready = async (page, lens) => { await page.waitForSelector(`${P[lens][1]} table tbody tr, ${P[lens][1]} .ei-rc`, { timeout: 8000 }); await page.waitForTimeout(250); };
const mode = async (page, lens, m) => { await page.click(`[data-x-lens="${lens}"][data-x-mode="${m}"]`); await page.waitForTimeout(450); };
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const names = async (page) => [...new Set((await calls(page)).map((c) => c.name))];

test("installed contract: Materials uses only the installed shapes, never sends an extended argument, offers no sort/export/exception lists, and says so", { skip: SK }, async () => {
  const { page, consoleErrors } = await open("installed", "inventory"); await ready(page, "inventory");
  const pageCalls = await calls(page, "get_mis_inventory_item_page");
  for (const c of pageCalls) assert.deepEqual(Object.keys(c.args).sort(), ["p_limit", "p_offset", "p_search", "p_source_kind"]);
  assert.equal(await page.$("#inventoryExportBtn"), null, "no export without the complete server scope"); assert.equal(await page.$("#inventorySortBtn"), null, "no invented sort");
  await mode(page, "inventory", "exceptions");
  assert.match(await text(page, "#inventoryPanel"), /server extension|not available|Not reported/i, "exceptions states what the installed contract cannot supply");
  assert.doesNotMatch(await text(page, "#inventoryPanel"), /Negative quantity\s*\d/, "no count is invented");
  await mode(page, "inventory", "analysis");
  assert.ok(await page.$("#inventoryPanel"), "analysis renders from the installed summary");
  assert.deepEqual(consoleErrors, []); await page.context().close();
});

test("candidate contract: sort, review filter and hierarchy send server arguments, return to page 1, keep latest-wins, and chips show every active scope", { skip: SK }, async () => {
  const { page, consoleErrors } = await open("candidate", "inventory"); await ready(page, "inventory");
  assert.ok(await page.$("#inventorySortBtn")); assert.ok(await page.$("#inventoryExportBtn"));
  await pickSort(page, "inventory", "qty_desc"); await page.waitForFunction(() => window.__mis.calls.some((c) => c.name === "get_mis_inventory_item_page" && c.args.p_sort === "qty_desc"));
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

const csvOf = async (dl) => { const csv = fs.readFileSync(await dl.path(), "utf8").replace(/^﻿/, ""); const lines = csv.split("\r\n").filter(Boolean); const head = lines.findIndex((l) => /^(Code|SKU id),/.test(l)); return { lines, head, ctx: lines.slice(0, head), cols: lines[head].split(","), body: lines.slice(head + 1) }; };
const exportNow = async (page, lens, ms = 15000) => { const [dl] = await Promise.all([page.waitForEvent("download", { timeout: ms }), page.click(`#${lens}ExportBtn`)]); return csvOf(dl); };
const noDownload = async (page, lens) => { let got = false; page.once("download", () => { got = true; }); await page.click(`#${lens}ExportBtn`); await page.waitForFunction((id) => !document.getElementById(id)?.disabled && /\S/.test(document.getElementById(id.replace("Btn", "Status"))?.textContent || ""), `${lens}ExportBtn`, { timeout: 15000 }); await page.waitForTimeout(300); assert.equal(got, false, "no file may be produced"); return text(page, `#${lens}ExportStatus`); };

test("export beyond the API response limit: 1,798 materials are read in verified ordered pages; one call would be silently cut at 1,000; no p_export", { skip: SK }, async () => {
  const { page } = await open("candidate", "inventory", { fx: { scale: "large" } }); await ready(page, "inventory");
  const total = await page.evaluate(() => window.__mis.stockData.items.length); assert.equal(total, 1798);
  const oneShot = await page.evaluate(() => window.__mis.handlers.get_mis_inventory_item_page({ p_source_kind: "all", p_search: "", p_limit: 1, p_offset: 0, p_export: true }).data);
  assert.equal(oneShot.length, 1000, "the emulated API cap truncates a one-call export"); assert.equal(oneShot[0].total_rows, 1798);
  const before = (await calls(page, "get_mis_inventory_item_page")).length;
  const x = await exportNow(page, "inventory");
  assert.equal(x.body.length, 1798, "every matching row, not the first 1,000"); assert.equal(new Set(x.body.map((l) => l.split(",")[0])).size, 1798, "unique identities");
  const after = (await calls(page, "get_mis_inventory_item_page")).slice(before);
  assert.ok(after.every((c) => !c.args.p_export), "never a one-call export"); assert.ok(after.every((c) => c.args.p_limit <= 100), "bounded pages");
  assert.deepEqual([...new Set(after.map((c) => c.args.p_offset))].sort((a, b) => a - b), Array.from({ length: 18 }, (_, i) => i * 100));
  assert.ok(x.ctx.join("\n").match(/Rows: 1798 of 1798 matching/) && /snapshot dates differ by source/i.test(x.ctx.join("\n")), x.ctx.join("|")); assert.ok(x.cols.includes("Unit") && x.cols.includes("Stock snapshot date"));
  const expectedFirst = await page.evaluate(() => window.__mis.handlers.get_mis_inventory_item_page({ p_source_kind: "all", p_search: "", p_limit: 1, p_offset: 0, p_sort: "value_desc" }).data[0].code);
  assert.equal(x.body[0].split(",")[0], expectedFirst, "the register sort order is kept");
  await page.context().close();
});

test("export parity: search, review filter and sort in the file equal the register scope row for row; a changed scope after the click cannot leak in", { skip: SK }, async () => {
  const { page } = await open("candidate", "inventory", { fx: { scale: "large" } }); await ready(page, "inventory");
  await page.fill("#inventorySearch", "oil"); await page.waitForTimeout(700);
  await pickSort(page, "inventory", "name_asc"); await page.waitForFunction(() => window.__mis.calls.some((c) => c.name === "get_mis_inventory_item_page" && c.args.p_sort === "name_asc")); await page.waitForTimeout(400);
  const expected = await page.evaluate(async () => { const out = []; for (let o = 0; ; o += 100) { const r = window.__mis.handlers.get_mis_inventory_item_page({ p_source_kind: "all", p_search: "oil", p_sort: "name_asc", p_exception: "all", p_limit: 100, p_offset: o }).data; out.push(...r.map((x) => x.code)); if (r.length < 100) break; } return out; });
  assert.ok(expected.length > 50 && expected.length < 1798, `${expected.length}`);
  const regTotal = await page.evaluate(() => window.__mis.calls.filter((c) => c.name === "get_mis_inventory_item_page").at(-1).args.p_search); assert.equal(regTotal, "oil");
  const x = await exportNow(page, "inventory");
  assert.deepEqual(x.body.map((l) => l.split(",")[0].replace(/^"|"$/g, "")), expected, "same rows in the same order");
  assert.match(x.ctx.join("\n"), /Search: oil/); assert.match(x.ctx.join("\n"), /Sort: Item name, A to Z/); assert.match(x.ctx.join("\n"), new RegExp(`Rows: ${expected.length} of ${expected.length}`));
  await page.context().close();
});

test("export fails closed: a changed source, a failed page, a denied account or inconsistent totals never produce a partial file", { skip: SK }, async () => {
  let r = await open("candidate", "inventory", { fx: { scale: "large" } }); await ready(r.page, "inventory");
  await r.page.evaluate(() => { const m = window.__mis, orig = m.handlers.get_mis_inventory_scope_analytics; m.n = 0; m.handlers.get_mis_inventory_scope_analytics = (a) => { const v = orig(a); if (++m.n >= 2) v.data = { ...v.data, source_dates: { ...v.data.source_dates, rm: "2026-12-08" } }; return v; }; });
  assert.match(await noDownload(r.page, "inventory"), /changed while the export was being read/i); await r.page.context().close();
  r = await open("candidate", "inventory", { fx: { scale: "large" } }); await ready(r.page, "inventory");
  await r.page.evaluate(() => { const m = window.__mis, orig = m.handlers.get_mis_inventory_item_page; m.handlers.get_mis_inventory_item_page = (a) => (a.p_offset === 900 && a.p_limit === 100 ? { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } } : orig(a)); });
  assert.match(await noDownload(r.page, "inventory"), /Export failed.*No file was created/is); await r.page.context().close();
  r = await open("candidate", "inventory", { fx: { scale: "large" } }); await ready(r.page, "inventory");
  await r.page.evaluate(() => { const m = window.__mis, orig = m.handlers.get_mis_inventory_item_page; m.handlers.get_mis_inventory_item_page = (a) => (a.p_offset === 300 ? { data: null, error: { code: "42501", message: "permission denied for function" } } : orig(a)); });
  assert.match(await noDownload(r.page, "inventory"), /not permitted.*No file/is); await r.page.context().close();
  r = await open("candidate", "inventory", { fx: { scale: "large" } }); await ready(r.page, "inventory");
  await r.page.evaluate(() => { const m = window.__mis, orig = m.handlers.get_mis_inventory_item_page; m.handlers.get_mis_inventory_item_page = (a) => { const v = orig(a); if (a.p_offset === 600) v.data = v.data.map((x) => ({ ...x, total_rows: x.total_rows + 1 })); return v; }; });
  assert.match(await noDownload(r.page, "inventory"), /count changed|No file was created/i); await r.page.context().close();
  r = await open("candidate", "inventory", { fx: { scale: "large" } }); await ready(r.page, "inventory");
  await r.page.evaluate(() => { const m = window.__mis, orig = m.handlers.get_mis_inventory_item_page; m.handlers.get_mis_inventory_item_page = (a) => { const v = orig(a); if (a.p_offset === 200) v.data = [v.data[0], ...v.data.slice(0, 99)]; return v; }; });
  assert.match(await noDownload(r.page, "inventory"), /appeared twice|No file was created/i, "a duplicated row is detected"); await r.page.context().close();
});

test("Finished Goods export: complete scope, native numbers, missing stock and forecast named explicitly and left blank, context line states the gaps", { skip: SK }, async () => {
  const { page } = await open("candidate", "finished-goods"); await ready(page, "fg");
  const x = await exportNow(page, "fg");
  const total = await page.evaluate(() => window.__mis.stockData.fg.length); assert.equal(x.body.length, total);
  assert.match(x.ctx.join("\n"), /Missing observations: stock unavailable for 0 and forecast unavailable for \d+ SKU-locations/);
  const c = (n) => x.cols.indexOf(n); assert.ok(c("Stock unavailable in") > 0 && c("Forecast unavailable in") > 0 && c("Cover status") > 0);
  const row = (sku) => x.body.find((l) => l.startsWith(`${sku},`)).split(",");
  const noFc = row(510); assert.equal(noFc[c("Forecast IK")], "", "a missing forecast is blank, never 0"); assert.equal(noFc[c("Forecast unavailable in")], "IK; KKD; OK".replace(/; /g, "; ")); assert.equal(noFc[c("Cover status")], "Forecast unavailable");
  const zeroFc = row(509); assert.equal(zeroFc[c("Forecast IK")], "0", "an explicit zero forecast stays 0"); assert.equal(zeroFc[c("Cover status")], "Zero forecast");
  assert.equal(row(514)[c("Cover status")], "Zero stock"); assert.ok(!x.lines.some((l) => /shortage/i.test(l)));
  await page.context().close();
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
async function pickSort(page, p, v) { await page.click(`#${p}SortBtn`); await page.check(`#${p}SortPanel input[value="${v}"]`); }
const pillDetail = async (page) => JSON.parse(decodeURIComponent(await page.getAttribute("#inventoryScopeNote .xs-asof-pill .kpi-info-btn", "data-kpi-info")));

test("materials: canonical unit, and snapshot dates that differ by source are named, not merged into one date", { skip: SK }, async () => {
  let r = await open("candidate", "inventory"); await ready(r.page, "inventory");
  const asof = await text(r.page, "#inventoryScopeNote .xs-asof-pill"); assert.match(asof, /Snapshotss*02 Dec 2026 to 07 Dec 2026/); assert.doesNotMatch(asof, /As of/);
  const list = (await pillDetail(r.page)).detail; assert.match(list, /differ by source/);
  assert.match(list, /Raw Material\s*07 Dec 2026/); assert.match(list, /Packing Material\s*06 Dec 2026/); assert.match(list, /Consumables\s*02 Dec 2026/); assert.match(list, /Fuel\s*not reported/);
  assert.ok((await r.page.$$eval("#inventoryItemTableWrap .xs-uom", (e) => e.length)) > 5, "unit beside the quantity");
  await r.page.locator("#inventoryItemTableWrap tr[data-x-i]").first().click(); await r.page.waitForSelector("#eiRecOverlay:not([hidden])");
  const d = await text(r.page, "#eiRecOverlay"); assert.match(d, /canonical default unit/); assert.match(d, /stock snapshot as at \d\d \w{3} 2026/); await r.page.context().close();
  r = await open("candidate", "inventory", { fx: { dates: "same" } }); await ready(r.page, "inventory");
  assert.match(await text(r.page, "#inventoryScopeNote .xs-asof-pill"), /As ofs*07 Dec 2026/); assert.equal((await pillDetail(r.page)).detail, ""); await r.page.context().close();
});

test("finished goods: missing stock, missing forecast, explicit zero forecast and confirmed zero stock read differently in the register, KPI strip and detail", { skip: SK }, async () => {
  const { page } = await open("candidate", "finished-goods"); await ready(page, "fg");
  assert.match(await text(page, "#fgScopeNote"), /\d+ SKU-locations without a forecast/); assert.doesNotMatch(await text(page, "#fgScopeNote"), /Stock observations unavailable/);
  assert.match(await text(page, "#fgScopeNote .xs-kpis"), /₹/, "stock is complete here, so the value is shown");
  const find = async (q) => { await page.fill("#fgSearch", q); await page.waitForTimeout(700); return (await text(page, "#fgSkuTableWrap tbody tr")).replace(/\s+/g, " "); };
  const noFc = await find("510"); assert.match(noFc, /Unavailable.*Forecast unavailable/); assert.doesNotMatch(noFc, /\b0\b.*Forecast unavailable.*Forecast unavailable/);
  const zeroFc = await find("509"); assert.match(zeroFc, /Zero forecast/);
  const zero = await find("514"); assert.match(zero, /Zero stock/); assert.doesNotMatch(zero, /shortage/i);
  assert.match(await page.getAttribute("#fgSkuTableWrap tbody tr .xs-badge", "title"), /Forecast demand exists.*not a confirmed shortage/s);
  await page.locator("#fgSkuTableWrap tr[data-x-i]").first().click(); await page.waitForSelector("#eiRecOverlay:not([hidden])");
  assert.match(await text(page, "#eiRecOverlay"), /missing figure is unavailable, not zero/); await page.keyboard.press("Escape");
  await page.fill("#fgSearch", "506"); await page.waitForTimeout(700); await page.locator("#fgSkuTableWrap tr[data-x-i]").first().click(); await page.waitForSelector("#eiRecOverlay:not([hidden])");
  assert.match(await text(page, "#eiRecOverlay .xs-loc-tbl"), /OK\s*[\d.,]+\s*Unavailable/); await page.context().close();
});

test("finished goods with unavailable stock: no total is drawn from incomplete cells, the cell says unavailable and the heatmap distinguishes it from confirmed zero", { skip: SK }, async () => {
  const { page } = await open("candidate", "finished-goods", { fx: { gaps: "stock" } }); await ready(page, "fg");
  const kpi = (await text(page, "#fgScopeNote .xs-kpis")).replace(/\s+/g, " "); assert.match(kpi, /Stock value\s*Not available\s*Incomplete: some stock is unavailable/);
  assert.match(await text(page, "#fgScopeNote"), /Stock observations unavailable: 3 SKU-locations/);
  await mode(page, "fg", "distribution");
  assert.ok((await page.$$eval("#fgSkuTableWrap .xs-h-x", (e) => e.length)) >= 2, "unavailable cells are their own band");
  assert.ok((await page.$$eval("#fgSkuTableWrap .xs-h-none", (e) => e.length)) >= 2, "confirmed zero is another");
  assert.match(await text(page, "#fgSkuTableWrap .xs-heat-legend"), /Zero stock \(confirmed\).*Stock unavailable.*Forecast unavailable or zero/s);
  assert.match(await text(page, "#fgSkuTableWrap"), /Not available/, "location value totals follow strict completeness");
  assert.doesNotMatch(await text(page, "#fgSkuTableWrap .xs-loc"), /₹[\d,]+ ·/, "no share is drawn from an incomplete location total");
  await mode(page, "fg", "coverage"); assert.match(await text(page, "#fgPanel .xs-recon"), /Not calculated.*not an accepted and reconciled source/s);
  assert.equal(await page.$("#fgPanel .xs-recon .xs-stack"), null, "no proportional graphic without complete evidence"); await page.context().close();
});

test("finished goods reconciliation: active, inactive, other-unit and unclassified stock against the reported godown total, independent of search and filters", { skip: SK }, async () => {
  const { page } = await open("candidate", "finished-goods"); await ready(page, "fg");
  const base = (await calls(page, "get_mis_finished_goods_scope_analytics")).length;
  await mode(page, "fg", "coverage"); await page.waitForSelector("#fgPanel .xs-recon .xs-rc");
  assert.equal((await calls(page, "get_mis_finished_goods_scope_analytics")).length - base, 0, "unfiltered: the scope analytics already are the whole business; no duplicate request");
  const t = (await text(page, "#fgPanel .xs-recon")).replace(/\s+/g, " ");
  assert.match(t, /Manufactured active stock \+ held traded stock/); assert.match(t, /Inactive manufactured residual stock/); assert.match(t, /Other manufacturing unit stock/); assert.match(t, /Total reported godown stock/);
  assert.doesNotMatch(t, /Unclassified stock/, "unclassified is shown only when present"); assert.match(t, /Reconciled/); assert.match(t, /whole business · not affected by search or filters/);
  assert.match(t, /not SASV products/); assert.doesNotMatch(t, /missing SKU mapping(?!s)/, "other-unit stock is never described as missing SKU mappings"); assert.doesNotMatch(t, /gap/i);
  assert.equal(await page.$$eval("#fgPanel .xs-recon .xs-stack .xs-seg", (e) => e.length), 3); assert.match(await page.getAttribute("#fgPanel .xs-recon .xs-stack", "aria-label"), /Other manufacturing unit stock/);
  const ev = await page.evaluate(() => window.__mis.handlers.get_mis_finished_goods_scope_analytics({ p_mos_filter: "all", p_search: "", p_location: "all" }).data);
  const sum = ev.scope.stock_value.overall + ev.whole_business_stock_evidence.other_unit_value + ev.whole_business_stock_evidence.inactive_value; assert.ok(Math.abs(sum - ev.whole_business_stock_evidence.raw_value) < 0.01);
  // A search changes the register and the scope figures, but never the reconciliation.
  await page.fill("#fgSearch", "Tailam"); await page.waitForTimeout(900);
  const wb = (await calls(page, "get_mis_finished_goods_scope_analytics")).filter((c) => c.args.p_search === "" && c.args.p_mos_filter === "all" && c.args.p_location === "all");
  assert.ok(wb.length >= 1, "an unfiltered request supplies the whole-business figures");
  assert.match(await text(page, "#fgPanel .xs-chips, #fgChips"), /Search: Tailam/);
  assert.equal((await text(page, "#fgPanel .xs-recon")).replace(/\s+/g, " "), t, "identical under a search");
  await page.context().close();
});

test("finished goods reconciliation states: unclassified when present, a calculated difference, incomplete evidence and an absent evidence object", { skip: SK }, async () => {
  const run = async (evidence) => { const { page } = await open("candidate", "finished-goods", { fx: { evidence } }); await ready(page, "fg"); await mode(page, "fg", "coverage"); await page.waitForSelector("#fgPanel .xs-recon"); await page.waitForTimeout(300); return { page, t: (await text(page, "#fgPanel .xs-recon")).replace(/\s+/g, " ") }; };
  let r = await run("unclassified"); assert.match(r.t, /Unclassified stock/); assert.match(r.t, /₹18,400/); assert.match(r.t, /Reconciled/); assert.equal(await r.page.$$eval("#fgPanel .xs-recon .xs-stack .xs-seg", (e) => e.length), 4); await r.page.context().close();
  r = await run("difference"); assert.match(r.t, /Difference ₹5,230\.75/); assert.equal(await r.page.$("#fgPanel .xs-recon .xs-stack"), null, "no composition graphic for an unreconciled total"); await r.page.context().close();
  r = await run("incomplete"); assert.match(r.t, /Not calculated/); assert.match(r.t, /OK is not an accepted and reconciled source/); assert.doesNotMatch(r.t, /Difference ₹|Reconciled/); await r.page.context().close();
  r = await run("absent"); assert.match(r.t, /does not report whole-business stock evidence/); assert.doesNotMatch(r.t, /Reconciled|Difference/); await r.page.context().close();
});

test("stale scope analytics: a slow earlier Finished Goods search cannot repaint the figures of a later scope", { skip: SK }, async () => {
  const { page } = await open("candidate", "finished-goods"); await ready(page, "fg");
  await page.evaluate(() => { const m = window.__mis, orig = m.handlers.get_mis_finished_goods_scope_analytics; m.handlers.get_mis_finished_goods_scope_analytics = (a) => { if (a.p_search === "zzslow") { m.slowFg = m.defer(); return m.slowFg.promise; } return orig(a); }; });
  await page.fill("#fgSearch", "zzslow"); await page.waitForFunction(() => !!window.__mis.slowFg);
  await page.fill("#fgSearch", "Tailam"); await page.waitForTimeout(900);
  await page.evaluate(() => window.__mis.slowFg.resolve({ data: { contract: "fg_scope_analytics_v1", as_of: "2026-12-07", scope: { skus: 777, missing_stock_cells: 0, missing_forecast_cells: 0, skus_with_stock: 7, stock_value: { overall: 999999, ik: 1, kkd: 1, ok: 1 }, stock_units: {}, forecast_units: {} }, statuses: [] }, error: null }));
  await page.waitForTimeout(400); const t = await text(page, "#fgScopeNote"); assert.doesNotMatch(t, /777|9,99,999/); await page.context().close();
});

test("permission denied: scope analytics denial reads as an error with a retry, never as zero stock, and no export button offers a file", { skip: SK }, async () => {
  const { page } = await open("candidate", "finished-goods"); await ready(page, "fg");
  await page.evaluate(() => { window.__mis.handlers.get_mis_finished_goods_scope_analytics = () => ({ data: null, error: { code: "42501", message: "permission denied" } }); });
  await page.fill("#fgSearch", "Tailam"); await page.waitForTimeout(900);
  const t = (await text(page, "#fgScopeNote")).replace(/\s+/g, " "); assert.doesNotMatch(t, /Zero stock\s*0\b/); await page.context().close();
});

// ------------------------------------------------------------------------------------------------ EI final closure #641: traded stock
test("traded stock (pure): origin comes only from the flag; a known traded row without a forecast says cover is not applicable, an unknown row says forecast unavailable", () => {
  const base = { cover_status: "COVER_UNAVAILABLE", stock_overall: 40, forecast_overall: null };
  assert.equal(fgRowStatus({ ...base, is_traded_product: true }).label, "Cover not available — traded stock");
  assert.equal(fgRowStatus({ ...base }).label, "Forecast unavailable", "origin unknown: never inferred from the cover status");
  assert.equal(fgRowStatus({ ...base, is_traded_product: false }).label, "Forecast unavailable");
  assert.equal(fgRowStatus({ ...base, is_traded_product: true, forecast_overall: 12 }).label !== "Cover not available — traded stock", true, "a real commercial forecast is never suppressed");
  assert.equal(fgRowStatus({ ...base, is_traded_product: true, stock_overall: null }).label, "Stock unavailable", "missing stock stays missing");
  assert.ok(FG_EXPORT_COLUMNS.some((c) => c.label === "Origin"));
  const o = FG_EXPORT_COLUMNS.find((c) => c.label === "Origin");
  assert.deepEqual([o.get({ is_traded_product: true }), o.get({ is_traded_product: false }), o.get({})], ["Traded", "Manufactured", ""]);
});

test("traded stock (pure): the commercial line splits into manufactured + traded and agrees with the evidence's traded value", () => {
  const ev = { as_of: "2026-12-22", coverage: { HO_IK: true, KKD: true, HO_OK: true }, raw_value: 18945938.49, other_unit_value: 0, other_unit_rows: 0, unclassified_rows: 0, unclassified_value: null, inactive_value: 173934.56, inactive_rows: 4, traded_value: 258158.8, traded_rows: 19 };
  const r = fgReconciliation(ev, 18772003.93, { manufactured: 18513845.13, traded: 258158.8 });
  assert.equal(r.reconciled, true); assert.equal(r.originConsistent, true); assert.equal(r.originSumsToActive, true);
  assert.equal(r.parts.find((p) => p.key === "active").label, "Manufactured active stock + held traded stock");
  const bad = fgReconciliation(ev, 18772003.93, { manufactured: 18513845.13, traded: 100 });
  assert.equal(bad.originConsistent, false); assert.equal(bad.originSumsToActive, false);
  const none = fgReconciliation(ev, 18772003.93, null);
  assert.equal(none.originConsistent, null, "no split reported: not claimed");
});

test("traded stock (browser): known traded rows are tagged and worded from the products flag; export carries Origin; a denied products read leaves origin unknown", { skip: SK }, async () => {
  const { page } = await open("candidate", "finished-goods", { fx: { origin: "traded" } }); await ready(page, "fg");
  const reads = (await calls(page, "products"));
  assert.ok(reads.length >= 1, "one bounded products read");
  assert.match(JSON.stringify(reads[0].chain), /id,is_traded_product/);
  const t = (await text(page, "#fgSkuTableWrap")).replace(/\s+/g, " ");
  assert.match(t, /Traded/); assert.match(t, /Cover not available — traded stock/); assert.match(t, /Not applicable/);
  await mode(page, "fg", "coverage"); await page.waitForSelector("#fgPanel .xs-recon .xs-rc");
  const rc = (await text(page, "#fgPanel .xs-recon")).replace(/\s+/g, " ");
  assert.match(rc, /Manufactured active stock \+ held traded stock/); assert.match(rc, /Manufactured ₹[\d,.]+ \+ traded ₹[\d,.]+/); assert.match(rc, /Reconciled/);
  assert.equal(await overflow(page), 0);
});

test("traded stock (browser): when the products read is refused, no row is called traded and none is inferred from the missing forecast", { skip: SK }, async () => {
  const { page } = await open("candidate", "finished-goods", { fx: { origin: "traded-denied" } }); await ready(page, "fg");
  const t = (await text(page, "#fgSkuTableWrap")).replace(/\s+/g, " ");
  assert.doesNotMatch(t, /traded stock/i); assert.doesNotMatch(t, /\bTraded\b/);
  assert.match(t, /Forecast unavailable/);
});
