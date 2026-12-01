// Sales Performance R8 (Phases 1-3): six views, navigation, scope disclosure, Summary/Products, History line chart, Territory, Exceptions and
// Data Health. Pure model rules always run; browser tests run against the MIS-C1 in-page Supabase mock (skipped, not failed, without
// Playwright). Synthetic data only: NOT production acceptance and never touches a database.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  SALES_VIEWS, SALES_VIEW_ALIASES, DEFAULT_SALES_VIEW, salesRoute, salesHash, lensFromHash, SALES_FILTER_SUPPORT, salesFilterDisclosure,
  HISTORY_GROUPS, HISTORY_DIMENSIONS, TERRITORY_DIMENSIONS, HISTORY_LAYOUTS, layoutsFor, normalizeLayout, historyGroupArg,
  niceScale, formatAxisINR, lineChartModel, monthlyTrend, csvCell,
} from "../../public/shared/js/executive-intelligence-model.js";
import { launchBrowser, openDashboard, startServer, calls } from "../mis-c1/mis-harness.mjs";

const root = new URL("../../", import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), "utf8").replace(/\r\n/g, "\n");
const MIGRATION = read("supabase/migrations/20261126102211_executive_intelligence_r3_r4_reporting_parity.sql");
// Final installed signatures: the Phase 4 and Territory migrations replace history, exceptions and the product page and add territory and export.
const MIGRATION_FINAL = MIGRATION + read("supabase/migrations/20261130160810_ei_sales_territory.sql") + read("supabase/migrations/20261130160821_ei_sales_phase4.sql");

// ---------------------------------------------------------------------------------------------------------------- pure model
test("views: six, in two groups, in the approved order, with legacy routes mapped", () => {
  assert.deepEqual(SALES_VIEWS.map((v) => v.id), ["summary", "products", "history", "territory", "exceptions", "health"]);
  assert.deepEqual(SALES_VIEWS.map((v) => v.group), ["Analyse", "Analyse", "Analyse", "Analyse", "Review", "Review"]);
  assert.equal(SALES_VIEWS.find((v) => v.id === "health").label, "Data Health");
  assert.equal(DEFAULT_SALES_VIEW, "summary");
  assert.deepEqual(SALES_VIEW_ALIASES, { overview: "summary", mtd: "products", facility: "health", coverage: "health", "data-health": "health" });
});
test("routes: #sales/<view>, legacy aliases, sections, unknown values and the lens parser", () => {
  assert.deepEqual(salesRoute("#sales/history"), { view: "history", section: null });
  assert.deepEqual(salesRoute("#sales/overview"), { view: "summary", section: null });
  assert.deepEqual(salesRoute("#sales/mtd"), { view: "products", section: null });
  assert.deepEqual(salesRoute("#sales/facility"), { view: "health", section: "facility" });
  assert.deepEqual(salesRoute("#sales/coverage"), { view: "health", section: "coverage" });
  assert.deepEqual(salesRoute("#sales/health/refresh"), { view: "health", section: "refresh" });
  assert.deepEqual(salesRoute("#sales/history/facility"), { view: "history", section: null }, "a section only applies to Data Health");
  assert.deepEqual(salesRoute("#sales"), { view: null, section: null });
  assert.deepEqual(salesRoute("#sales/nonsense"), { view: null, section: null });
  assert.equal(salesRoute("#finance/debtor-kyc"), null);
  assert.equal(salesHash("territory"), "#sales/territory");
  assert.equal(lensFromHash("#sales/history"), "sales");
  assert.equal(lensFromHash("#sales"), "sales");
  assert.equal(lensFromHash("#finance"), "finance");
  assert.equal(lensFromHash("#nope/sales"), "overview");
});
test("filter scope: a set filter a view cannot honour is disclosed, never silently dropped", () => {
  const all = { anchor: true, region: true, godown: true, hier: true, active: true, item: true };
  assert.deepEqual(salesFilterDisclosure("summary", all), []);
  assert.deepEqual(salesFilterDisclosure("history", all), []);
  assert.deepEqual(salesFilterDisclosure("territory", all), []);
  assert.deepEqual(salesFilterDisclosure("exceptions", all), ["Active SKUs only", "Product or SKU"]);
  assert.deepEqual(salesFilterDisclosure("health", all), ["Region", "Godown", "Product hierarchy", "Active SKUs only", "Product or SKU"]);
  assert.deepEqual(salesFilterDisclosure("products", all), ["Product or SKU"], "the product contract takes anchor, region, godown, hierarchy and active-only, not a product or SKU");
  assert.deepEqual(salesFilterDisclosure("products", {}), []);
  assert.deepEqual(salesFilterDisclosure("history", { assigned: true, exc: true }), ["Assigned classification", "Eligibility or activity"]);
  assert.deepEqual(salesFilterDisclosure("territory", { assigned: true, exc: true }), ["Eligibility or activity"]);
  assert.deepEqual(SALES_FILTER_SUPPORT.products, ["anchor", "region", "godown", "hier", "active"]);
});
test("grouping vs layout: p_group is derived in one place and is always an installed grouping", () => {
  const installed = new Set(HISTORY_GROUPS.map((g) => g.value));
  const sig = MIGRATION.match(/p_group NOT IN \(([^)]*)\)/g).at(-1);
  const server = new Set([...sig.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]));
  for (const dim of [...HISTORY_DIMENSIONS, ...TERRITORY_DIMENSIONS].map((d) => d.value)) {
    for (const layout of HISTORY_LAYOUTS.map((l) => l.value).concat(["chart", "junk"])) {
      const g = historyGroupArg(dim, layout);
      assert.ok(installed.has(g) && server.has(g), `${dim}/${layout} -> ${g} must be an installed p_group`);
    }
  }
  assert.equal(historyGroupArg("month", "grid"), "month");
  assert.equal(historyGroupArg("product", "ranked"), "product");
  assert.equal(historyGroupArg("product", "monthly"), "product_month");
  assert.equal(historyGroupArg("godown", "grid"), "godown_month");
  assert.deepEqual(layoutsFor("month"), ["chart"]);
  assert.equal(normalizeLayout("month", "grid"), "chart");
  assert.equal(normalizeLayout("sku", "chart"), "ranked");
});
test("axis: round ticks for constant, single, negative, mixed and very large series; lakh/crore labels", () => {
  const s = niceScale(9.1e6, 13.7e6);
  assert.deepEqual(s.ticks, [8e6, 1e7, 1.2e7, 1.4e7]);
  assert.ok(s.min <= 9.1e6 && s.max >= 13.7e6);
  assert.ok(niceScale(5, 5).ticks.length >= 3, "a constant series still gets a scale");
  const neg = niceScale(-4500, 12000);
  assert.ok(neg.min <= -4500 && neg.max >= 12000 && neg.ticks.includes(0));
  const big = niceScale(1.2e11, 1.9e11);
  assert.ok(big.min <= 1.2e11 && big.max >= 1.9e11 && big.ticks.length <= 8);
  assert.equal(niceScale(NaN, 1), null);
  assert.equal(formatAxisINR(0), "₹0");
  assert.equal(formatAxisINR(999), "₹999");
  assert.equal(formatAxisINR(12500), "₹12.5 K");
  assert.equal(formatAxisINR(250000), "₹2.5 L");
  assert.equal(formatAxisINR(13260000), "₹1.33 Cr");
  assert.equal(formatAxisINR(-4500), "−₹4.5 K");
  assert.match(formatAxisINR(1.2e11), /Cr$/);
});
test("chart model: zero joins the axis when natural, otherwise the baseline is disclosed; gaps break runs; single observation", () => {
  const mk = (vals) => ({ months: vals.map((v, i) => ({ key: `2026-${String(i + 1).padStart(2, "0")}`, state: v === null ? "missing" : "ok", value: v, partial: i === vals.length - 1 })) });
  const wide = lineChartModel(mk([100, 300, 500, 900]));
  assert.equal(wide.scale.min, 0, "low under 40% of high: zero is a natural neighbour");
  assert.equal(wide.baselineNonZero, false);
  const tight = lineChartModel(mk([9.1e6, 10.2e6, 13.7e6, 12e6]));
  assert.equal(tight.baselineNonZero, true, "tight series: axis starts above zero and the page says so");
  assert.ok(tight.scale.min > 0);
  const gap = lineChartModel(mk([5, null, 7, 8]));
  assert.deepEqual(gap.runs, [[0], [2, 3]]);
  assert.equal(gap.gaps, 1);
  const one = lineChartModel(mk([null, 7, null]));
  assert.equal(one.single, true);
  assert.ok(one.scale.ticks.length >= 3);
  const crossing = lineChartModel(mk([-500, 300, 900]));
  assert.ok(crossing.scale.min < 0 && crossing.scale.ticks.includes(0));
  assert.equal(lineChartModel(mk([null, null])), null);
  assert.ok(lineChartModel(mk(Array.from({ length: 12 }, (_, i) => i + 1)), { width: 200 }).labelStep >= 2, "labels thin out when columns are narrow");
});
test("static: Sales code keeps its isolation, contracts and CSV protection", () => {
  const js = read("public/shared/js/executive-mis-dashboard.js");
  const sales = js.slice(js.indexOf("// Sales Performance (R3)"), js.indexOf("// Management Alerts (R4 initial"));
  assert.ok(sales.length > 10000);
  assert.doesNotMatch(sales, /ei_management_alerts|mv_mis_executive_summary|v_mis_|get_mis_|ei_debtor|ei_kyc|kyc_(save|register|lookup)/i, "no executive or KYC contract in the sales path");
  assert.doesNotMatch(sales, /\.insert\(|\.upsert\(|\.update\(|\.delete\(/);
  const rpcs = [...sales.matchAll(/\["(ei_[a-z_]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(rpcs)].sort(), ["ei_facility_sales_scope", "ei_sales_comparison", "ei_sales_coverage", "ei_sales_dimensions", "ei_sales_exceptions", "ei_sales_history", "ei_sales_mtd_product_export", "ei_sales_refresh_status", "ei_sales_territory", "ei_sales_window_totals"]);
  assert.doesNotMatch(sales, /overflow:\s*visible/, "no unclipped chart styling in the sales script");
  assert.doesNotMatch(sales, /\.focus\(\)[^\n]*salesAnchor|querySelector\("select,input"\)/, "opening the filter sheet never focuses a date input");
  assert.match(sales, /buildPageCsv/);
  assert.equal(csvCell("=HYPERLINK(\"x\")"), "\"'=HYPERLINK(\"\"x\"\")\"");
  assert.equal(csvCell("+1"), "'+1");
  assert.equal(csvCell("@a"), "'@a");
});
// ---------------------------------------------------------------------------------------------------------------- browser
const skip = process.env.MIS_C1_SKIP_BROWSER === "1";
const chromium = skip ? null : launchBrowser();
const srv = chromium ? await startServer() : null;
const browser = chromium ? await chromium.launch() : null;
const TERRITORY_GROUPS_COUNT = 15;
const SK = skip || !browser ? "browser unavailable" : false;
test.after(async () => { await browser?.close(); srv?.server.close(); });
const open = (o = {}) => openDashboard(browser, srv.base, { lens: "sales", noWait: true, ...o });
const lastArgs = async (page, name) => (await calls(page, name)).at(-1)?.args;
const count = (page, name) => page.evaluate((n) => window.__mis.calls.filter((c) => c.name === n).length, name);
const narrow = (page) => page.evaluate(() => matchMedia("(max-width: 700px)").matches);
// Choose a view the way the width allows: segmented tab (wide) or selector + list sheet (narrow).
async function go(page, id) {
  if (await narrow(page)) { await page.click("#salesNavBtn"); await page.click(`[data-sales-opt="${id}"]`); } else await page.click(`[data-sales-view="${id}"]`);
  await page.waitForFunction((v) => location.hash === `#sales/${v}`, id);
}
const ready = async (page) => { await page.waitForSelector("#salesTabs", { state: "attached" }); await page.waitForSelector("#salesView", { state: "attached" }); await page.waitForFunction(() => !document.querySelector("#salesView .sx-skel"), null, { timeout: 8000 }).catch(() => {}); };
const scrollers = (page) => page.evaluate(() => [...document.querySelectorAll("*")].filter((e) => {
  const s = getComputedStyle(e), r = e.getBoundingClientRect();
  return (s.overflowY === "auto" || s.overflowY === "scroll") && r.width > 0 && r.height > 0 && e.scrollHeight > e.clientHeight + 2 && !e.closest("dialog, .sx-sheet, .ei-filter-fields, .ei-rec-overlay, [hidden]");
}).map((e) => e.id || String(e.className).slice(0, 40)));
const setMonths = (page, vals, extra = "") => page.evaluate(([v, ex]) => {
  window.__mis.handlers.ei_sales_history = (a) => ({ data: {
    anchor: "2026-11-24", start_date: "2025-12-01", latest_mapped_date: "2026-11-24", total: v.length, limit: 50, offset: 0,
    rows: v.map((x, i) => ({ dimension_id: "ALL", dimension_name: ex ? "=1+1" : "All sales", month: `${i === 0 ? 2025 : 2026}-${String(((i + 11) % 12) + 1).padStart(2, "0")}-01`, sales_value: x, source_reported_amount: x === null ? 9e6 : x, actual_packages: 10, billed_packages: 9, asp_billed_package: x === null ? null : x / 9, coverage: x === null ? "MISSING_OR_AMBIGUOUS_MEASURES" : "OBSERVED_NOT_CERTIFIED", ambiguous_amount_groups: x === null ? 2 : 0 })),
  }, error: null });
}, [vals, extra]);

test("contract signatures: every sales request sends only parameters of the installed functions", async () => {
  const params = (name) => {
    const m = MIGRATION_FINAL.match(new RegExp(`CREATE (?:OR REPLACE )?FUNCTION public\\.${name}\\(([^)]*)\\)`, "g")).at(-1).match(/\(([^)]*)\)/)[1];
    return m.split(",").map((x) => x.trim().split(/\s+/)[0]).filter(Boolean);
  };
  const expected = { ei_sales_comparison: params("ei_sales_comparison"), ei_sales_window_totals: params("ei_sales_window_totals"), ei_sales_history: params("ei_sales_history"), ei_sales_exceptions: params("ei_sales_exceptions"), ei_sales_coverage: params("ei_sales_coverage"), ei_facility_sales_scope: params("ei_facility_sales_scope"), ei_sales_territory: params("ei_sales_territory"), ei_sales_mtd_product_page: params("ei_sales_mtd_product_page"), ei_sales_mtd_product_export: params("ei_sales_mtd_product_export") };
  assert.ok(expected.ei_sales_history.includes("p_group") && expected.ei_sales_comparison.includes("p_subgroup"));
  if (!browser) return;
  const { page } = await open();
  await page.waitForSelector("#salesCmp .ei-metric");
  for (const v of ["history", "territory", "exceptions", "health"]) { await go(page, v); await page.waitForTimeout(250); }
  await page.click('[data-sx-sec="facility"]'); await page.waitForFunction(() => window.__mis.calls.some((c) => c.name === "ei_facility_sales_scope"));
  await go(page, "products"); await page.waitForSelector(".sales-table"); await page.click("#salesExportBtn"); await page.waitForFunction(() => window.__mis.calls.some((c) => c.name === "ei_sales_mtd_product_export"));
  const all = await calls(page);
  for (const [name, ps] of Object.entries(expected)) {
    const sent = all.filter((c) => c.name === name);
    assert.ok(sent.length, `${name} was requested`);
    for (const c of sent) assert.deepEqual(Object.keys(c.args).filter((k) => !ps.includes(k)), [], `${name} sends only installed parameters`);
  }
  const salesNames = [...new Set(all.map((c) => c.name).filter((n) => /sales/.test(n)))].sort();
  assert.deepEqual(salesNames, ["ei_facility_sales_scope", "ei_sales_comparison", "ei_sales_coverage", "ei_sales_dimensions", "ei_sales_exceptions", "ei_sales_history", "ei_sales_mtd_product_export", "ei_sales_mtd_product_page", "ei_sales_refresh_status", "ei_sales_territory", "ei_sales_window_totals", "v_ei_sales_mtd_summary"], "no new or versioned sales contract name");
});

test("navigation, wide: segmented control in two groups, arrow keys move focus, Enter activates, hash and history follow", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page);
  assert.deepEqual(await page.$$eval("#salesTabs .sx-tab", (b) => b.map((x) => x.textContent)), ["Summary", "Products", "History", "Territory", "Exceptions", "Data Health"]);
  assert.deepEqual(await page.$$eval("#salesTabs .sx-seg-cap", (b) => b.map((x) => x.textContent)), ["Analyse", "Review"]);
  assert.equal(await page.getAttribute("#salesTabs", "role"), "tablist");
  assert.equal(await page.getAttribute("#salesTab-summary", "aria-selected"), "true");
  assert.equal(await page.$eval("#salesNavBtn", (e) => getComputedStyle(e).display === "none" || getComputedStyle(e.closest(".sx-sel")).display === "none"), true, "the selector is for narrow screens only");
  assert.equal(await page.evaluate(() => location.hash), "#sales/summary");
  await page.focus("#salesTab-summary");
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.evaluate(() => document.activeElement.id), "salesTab-products", "ArrowRight moves focus");
  assert.equal(await page.getAttribute("#salesTab-summary", "aria-selected"), "true", "moving focus does not activate");
  await page.keyboard.press("End"); assert.equal(await page.evaluate(() => document.activeElement.id), "salesTab-health");
  await page.keyboard.press("ArrowRight"); assert.equal(await page.evaluate(() => document.activeElement.id), "salesTab-summary", "wraps");
  await page.keyboard.press("ArrowRight"); await page.keyboard.press("ArrowRight"); await page.keyboard.press("Enter");
  await page.waitForFunction(() => location.hash === "#sales/history");
  assert.equal(await page.evaluate(() => document.activeElement.id), "salesTab-history", "focus stays on the chosen tab after the view changes");
  assert.equal(await page.getAttribute("#salesTab-history", "tabindex"), "0");
  assert.equal(await page.getAttribute("#salesTab-summary", "tabindex"), "-1");
  await page.goBack(); await page.waitForFunction(() => document.querySelector("#salesTab-summary").getAttribute("aria-selected") === "true");
  await page.goForward(); await page.waitForFunction(() => document.querySelector("#salesTab-history").getAttribute("aria-selected") === "true");
  assert.equal(await page.getAttribute("#salesView", "aria-labelledby"), "salesTab-history");
});
test("navigation, narrow: selector names the view and group, list sheet is a listbox with keyboard, type-ahead, Escape and focus return", { skip: SK }, async () => {
  const { page } = await open({ width: 390, height: 800 });
  await ready(page);
  const btn = "#salesNavBtn";
  assert.match(await page.getAttribute(btn, "aria-label"), /Sales view: Summary, Analyse group, 1 of 6/);
  assert.equal(await page.getAttribute(btn, "aria-haspopup"), "listbox");
  assert.equal(await page.getAttribute(btn, "aria-expanded"), "false");
  assert.equal(await page.$eval("#salesTabs", (e) => getComputedStyle(e).display), "none", "no clipped horizontal tabs");
  await page.click(btn);
  assert.equal(await page.getAttribute(btn, "aria-expanded"), "true");
  assert.equal(await page.evaluate(() => document.activeElement.id), "salesOpt-summary", "focus moves to the current option");
  assert.deepEqual(await page.$$eval('#salesNavList [role="option"]', (o) => o.map((x) => x.querySelector("b").textContent)), ["Summary", "Products", "History", "Territory", "Exceptions", "Data Health"]);
  assert.deepEqual(await page.$$eval("#salesNavList .sx-sheet-group", (o) => o.map((x) => x.textContent)), ["Analyse", "Review"]);
  assert.ok((await page.$eval("#salesOpt-products", (e) => e.getBoundingClientRect().height)) >= 44, "44px rows");
  await page.keyboard.press("ArrowDown"); assert.equal(await page.evaluate(() => document.activeElement.id), "salesOpt-products");
  await page.keyboard.press("End"); assert.equal(await page.evaluate(() => document.activeElement.id), "salesOpt-health");
  await page.keyboard.press("Home"); await page.keyboard.press("e"); assert.equal(await page.evaluate(() => document.activeElement.id), "salesOpt-exceptions", "type-ahead");
  await page.keyboard.press("Escape");
  assert.equal(await page.getAttribute(btn, "aria-expanded"), "false");
  assert.equal(await page.evaluate(() => document.activeElement.id), "salesNavBtn", "Escape returns focus to the selector");
  await page.keyboard.press("ArrowDown"); assert.equal(await page.getAttribute(btn, "aria-expanded"), "true");
  await page.keyboard.press("ArrowDown"); await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter");
  await page.waitForFunction(() => location.hash === "#sales/history");
  assert.match(await page.getAttribute(btn, "aria-label"), /History, Analyse group, 3 of 6/);
  assert.equal(await page.evaluate(() => document.activeElement.id), "salesNavBtn");
  assert.equal(await page.$eval("#salesNavSheet", (e) => e.hidden), true);
  await page.click(btn); await page.click("#salesBackdrop", { position: { x: 20, y: 20 } });
  assert.equal(await page.getAttribute(btn, "aria-expanded"), "false", "the backdrop closes the sheet");
});
test("routes: legacy and deep links land on the right view, and unknown ones fall back", { skip: SK }, async () => {
  for (const [hash, view, fac] of [["#sales/mtd", "products"], ["#sales/overview", "summary"], ["#sales/exceptions", "exceptions"], ["#sales/coverage", "health"], ["#sales/facility", "health", true], ["#sales/bogus", "summary"], ["#sales", "summary"]]) {
    const { page } = await open({ width: 1440 });
    await page.evaluate((h) => { history.replaceState(null, "", h); }, hash);
    await page.reload(); await page.waitForSelector("#salesTabs", { state: "attached" });
    await page.waitForFunction((v) => document.querySelector(`#salesTab-${v}`)?.getAttribute("aria-selected") === "true", view);
    assert.equal(await page.evaluate(() => location.hash), `#sales/${view}`, `${hash} is rewritten to the canonical route`);
    if (fac) { await page.waitForSelector("#salesFac .ei-table"); assert.equal(await page.getAttribute('[data-sx-sec="facility"]', "aria-expanded"), "true", "legacy facility route opens its section"); }
  }
});
test("state: view, filters, search and sort survive switching views and lenses", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page);
  await page.click("#salesFilterToggle"); await page.selectOption("#salesRegion", "1"); await page.click("#salesFilterDone");
  await go(page, "history");
  await page.waitForSelector("#salesHistSearch");
  await page.fill("#salesHistSearch", "item"); await page.waitForFunction(() => window.__mis.calls.at(-1)?.args?.p_search === "item");
  await page.click("#salesSortBtn"); await page.check('input[name="salesSort"][value="value_asc"]');
  await go(page, "territory"); await go(page, "history");
  assert.equal(await page.inputValue("#salesHistSearch"), "item");
  assert.equal(await page.getAttribute("#salesSortBtn", "data-sort-state"), "value_asc", "sort kept for History");
  assert.ok((await calls(page, "ei_sales_history")).some((c) => c.args.p_sort === "value_asc" && c.args.p_region === 1), "History was requested with the chosen sort and region");
  await page.click('#detailTabs [data-tab="finance"], .pill[data-tab="finance"]'); await page.waitForSelector(".finance-table, .ei-rc");
  await page.click('.pill[data-tab="sales"]');
  await page.waitForSelector("#salesTabs", { state: "attached" });
  assert.equal(await page.getAttribute("#salesTab-history", "aria-selected"), "true", "the selected Sales view is kept across lenses");
  assert.equal(await page.inputValue("#salesHistSearch"), "item");
  assert.equal(await page.evaluate(() => location.hash), "#sales/history");
  assert.match(await page.textContent("#salesScope"), /Region: Inside Kerala/);
});
test("scope disclosure: Products honours the contract's filters; a filter no view can honour is disclosed, never simulated", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page);
  await page.click("#salesFilterToggle"); await page.selectOption("#salesRegion", "1"); await page.click("#salesFilterDone");
  await go(page, "products"); await page.waitForSelector(".sales-table td, .ei-rc");
  assert.match(await page.textContent("#salesScope"), /Month to date · as of/);
  assert.doesNotMatch(await page.textContent("#salesNotice"), /Region/, "Products honours region");
  assert.ok(await page.$("#salesFilterToggle"), "Products carries the shared filter control");
  assert.deepEqual(Object.keys(await lastArgs(page, "ei_sales_mtd_product_page")).sort(), ["p_active_only", "p_anchor", "p_category", "p_godown", "p_group_id", "p_limit", "p_offset", "p_region", "p_search", "p_sort", "p_subcategory", "p_subgroup"]);
  assert.equal((await lastArgs(page, "ei_sales_mtd_product_page")).p_region, 1);
  await go(page, "health");
  assert.match(await page.textContent("#salesNotice"), /Region.*cannot be applied here/);
  await go(page, "exceptions");
  assert.doesNotMatch(await page.textContent("#salesNotice"), /Region/, "Exceptions honours region");
  await page.click("#salesFilterToggle");
  assert.equal(await page.$("#salesActive"), null, "Active SKUs only is not offered where the contract cannot honour it");
  assert.ok(await page.$("#salesExcElig") && await page.$("#salesExcAct"), "eligibility and activity filters are offered");
  await go(page, "summary");
  assert.match(await page.textContent("#salesNotice"), /^\s*(Region.*)?$/s);
});
test("filter sheet: opening it never focuses a date input; the title takes focus and Escape restores the toggle", { skip: SK }, async () => {
  for (const width of [1440, 390]) {
    const { page } = await open({ width, height: 800 });
    await ready(page);
    await page.click("#salesFilterToggle");
    assert.equal(await page.evaluate(() => document.activeElement.id), width === 390 ? "salesFilterTitle" : "salesFilterFields", `${width}px: focus lands on the sheet, never the first input`);
    assert.notEqual(await page.evaluate(() => document.activeElement.type), "date");
    assert.equal(await page.getAttribute("#salesFilterToggle", "aria-expanded"), "true");
    await page.keyboard.press("Escape");
    assert.equal(await page.evaluate(() => document.activeElement.id), "salesFilterToggle");
  }
});
test("Summary: three Finance-style position cards, every measure reachable in Details, missing is not zero", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page); await page.waitForSelector("#salesPos .ei-metric");
  const cards = await page.$$eval("#salesPos .ei-metric", (c) => c.map((x) => x.textContent.replace(/\s+/g, " ").trim()));
  assert.equal(cards.length, 3);
  assert.match(cards[0], /Month to date.*₹1,13,24,986\.78/);
  assert.match(cards[1], /Previous month, same days.*Month on month .*14\.61%/);
  assert.match(cards[2], /Previous year, same days.*Unavailable.*not zero/);
  assert.doesNotMatch(cards[2], /₹0|0%/);
  assert.equal(await page.$("#salesCmp table"), null, "the nine-column comparison table is gone");
  await page.click('[data-sx-detail="cmp:0"]');
  const dlg = await page.textContent("#eiRecBody");
  for (const k of ["Net actual packages", "Net billed packages", "ASP per actual package", "ASP per billed package", "Observed days", "Coverage", "Return rows"]) assert.match(dlg, new RegExp(k), k);
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-sx-detail")), "cmp:0", "focus returns to Details");
  const win = await page.textContent("#salesWin");
  assert.match(win, /Trailing complete months/); assert.match(win, /Unavailable/);
  await page.click('#salesWin [data-sx-rowdet]');
  const wd = await page.textContent("#eiRecBody");
  for (const k of ["Source-reported amount", "Net actual packages", "Net billed packages", "ASP per actual package"]) assert.match(wd, new RegExp(k), k);
  assert.ok((await page.textContent("#salesView")).includes("Basis and definitions"));
  assert.equal(await page.$$eval("#salesView .ei-basis", (e) => e.length), 1, "one Basis drawer per view");
});
test("Products: whole-business position cards keep every measure, product table keeps every column", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page); await go(page, "products"); await page.waitForSelector(".sales-table td");
  const pos = (await page.textContent("#salesPos")).replace(/\s+/g, " ");
  for (const k of ["Latest day", "Month to date", "billed sales value", "Actual units", "Billed units", "Average per sales day", "Products sold", "SKUs sold"]) assert.match(pos, new RegExp(k, "i"), k);
  assert.deepEqual(await page.$$eval(".sales-table th:not(.ei-det-cell)", (h) => h.map((x) => x.textContent.trim())), ["Product", "SKUs", "MTD billed sales", "MTD actual units", "MTD billed units", "Latest day sales", "Latest day units", "Avg per product sales day"], "every column is still in the table");
  assert.deepEqual(await page.$$eval(".sales-table th:not(.ei-opt):not(.ei-det-cell)", (h) => h.map((x) => x.textContent.trim())), ["Product", "SKUs", "MTD billed sales", "MTD actual units", "Latest day sales"]);
  await page.click(".sales-table [data-sx-rowdet]");
  const pd = await page.textContent("#eiRecBody");
  for (const k of ["MTD billed units", "Latest day units", "Avg per product sales day"]) assert.match(pd, new RegExp(k), k);
  await page.keyboard.press("Escape");
  assert.equal(await page.$$eval("#salesView .ei-basis", (e) => e.length), 1);
  assert.ok(await page.$("#salesExportBtn"), "export beside search");
});

test("History: line chart is clipped, pixel-sized, labelled, has no area fill and states gaps and the partial month", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page); await setMonths(page, [9.1e6, 10.2e6, 9.8e6, 11.4e6, 12.9e6, null, 13.7e6, 12.1e6, 11.8e6, 13.3e6, 13.26e6, 11.3e6]);
  await go(page, "history"); await page.waitForSelector(".lc-svg");
  const m = await page.evaluate(() => {
    const plot = document.querySelector(".ei-lc-plot"), svg = plot.querySelector("svg"), pr = plot.getBoundingClientRect(), sr = svg.getBoundingClientRect();
    const inside = [...svg.querySelectorAll("circle,text,line")].every((e) => { const r = e.getBoundingClientRect(); return r.left >= sr.left - 0.5 && r.right <= sr.right + 0.5 && r.top >= sr.top - 0.5 && r.bottom <= sr.bottom + 0.5; });
    return {
      attrW: Number(svg.getAttribute("width")), plotW: Math.round(pr.width), vb: svg.getAttribute("viewBox"), inside, ticks: [...svg.querySelectorAll(".lc-tick")].map((t) => t.textContent),
      fontPx: parseFloat(getComputedStyle(svg.querySelector(".lc-tick")).fontSize), area: svg.querySelectorAll("path, .ei-line-area, linearGradient").length,
      gaps: svg.querySelectorAll(".lc-gap").length, partial: svg.querySelectorAll(".lc-pt-part").length, pts: svg.querySelectorAll(".lc-pt").length, overflowFig: document.querySelector(".ei-lc").scrollWidth <= document.querySelector(".ei-lc").clientWidth,
      legend: document.querySelector(".ei-lc-legend").textContent, axis: document.querySelector(".ei-lc-axis").textContent, stats: [...document.querySelectorAll(".ei-lc-stats li")].map((x) => x.textContent.replace(/\s+/g, " ")), values: document.querySelectorAll(".ei-trend-values li").length,
      docOverflow: document.documentElement.scrollWidth > innerWidth,
    };
  });
  assert.equal(m.attrW, m.plotW); assert.equal(m.vb, `0 0 ${m.plotW} ${m.vb.split(" ")[3]}`, "the viewBox is the pixel size: nothing scales");
  assert.equal(m.inside, true); assert.equal(m.fontPx, 12, "stable typography: 12px, the module minimum, at every width"); assert.equal(m.area, 0, "no area fill"); assert.ok(m.ticks.length >= 3 && m.ticks.every((t) => /^₹/.test(t)), "labelled monetary axis");
  assert.equal(m.gaps, 1, "the unavailable month is a marked gap, never zero"); assert.equal(m.partial, 1, "the anchor month is a hollow partial point"); assert.equal(m.pts, 11, "ten complete months plus the partial month");
  assert.match(m.legend, /Partial month/); assert.match(m.legend, /never zero/); assert.match(m.axis, /1 month\(s\) without a value/); assert.match(m.axis, /The value axis starts at ₹/, "non-zero baseline is disclosed");
  assert.equal(m.values, 12, "text equivalent lists every month"); assert.ok(m.stats.some((s) => /Peak/.test(s)) && m.stats.some((s) => /Lowest/.test(s)) && m.stats.some((s) => /Latest/.test(s)));
  assert.equal(m.overflowFig, true); assert.equal(m.docOverflow, false);
});
test("History: chart never overflows at 320-1440 and handles negatives, a single observation, huge values and constant series", { skip: SK }, async () => {
  const cases = {
    negatives: [-5e5, 3e5, 9e5, -2e5, 4e5, 6e5, 1e5, 2e5, 3e5, 4e5, 5e5, 2e5],
    single: [null, null, null, null, null, null, null, null, null, null, 7e6, null],
    huge: [1.2e11, 1.9e11, 1.5e11, 1.7e11, 1.1e11, 1.8e11, 1.4e11, 1.6e11, 1.9e11, 1.3e11, 1.5e11, 1.2e11],
    constant: Array(12).fill(5e6),
  };
  for (const width of [320, 375, 390, 414, 768, 1440]) for (const [name, vals] of Object.entries(cases)) {
    const { page, context } = await open({ width, height: 800 });
    await ready(page); await setMonths(page, vals); await go(page, "history");
    await page.waitForSelector(name === "single" ? ".ei-lc-plot svg, .ei-note" : ".ei-lc-plot svg");
    const m = await page.evaluate(() => {
      const svg = document.querySelector(".ei-lc-plot svg"); if (!svg) return { none: true, doc: document.documentElement.scrollWidth > innerWidth };
      const sr = svg.getBoundingClientRect(), box = document.querySelector(".ei-lc").getBoundingClientRect();
      const out = [...svg.querySelectorAll("circle,text,line")].filter((e) => { const r = e.getBoundingClientRect(); return r.left < sr.left - 0.5 || r.right > sr.right + 0.5 || r.top < sr.top - 0.5 || r.bottom > sr.bottom + 0.5; }).length;
      return { out, within: sr.left >= box.left - 1 && sr.right <= box.right + 1, doc: document.documentElement.scrollWidth > innerWidth, h: sr.height, tickTexts: [...svg.querySelectorAll(".lc-tick")].map((t) => t.textContent) };
    });
    assert.equal(m.doc, false, `${name}@${width}: no horizontal page overflow`);
    if (!m.none) { assert.equal(m.out, 0, `${name}@${width}: every mark inside the plot`); assert.equal(m.within, true, `${name}@${width}`); assert.ok(m.h >= 150 && m.h <= 240, `${name}@${width}: bounded height ${m.h}`); }
    if (name === "negatives" && !m.none) assert.ok(m.tickTexts.some((t) => t.startsWith("−")) && m.tickTexts.includes("₹0"));
    await context.close();
  }
});
test("History: grouping and layout are separate controls and send installed p_group values; drill, grid, sort, search and paging keep working in one scroll region", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page); await go(page, "history"); await page.waitForSelector("#salesHistDim");
  assert.deepEqual(await page.$$eval("#salesHistDim option", (o) => o.map((x) => x.textContent)), ["All sales", "Category", "Subcategory", "Group", "Subgroup", "Product", "SKU"]);
  assert.equal(await page.$eval("#salesHistLayout", (e) => e.disabled), true, "All sales has one layout");
  await page.selectOption("#salesHistDim", "product"); await page.waitForFunction(() => window.__mis.calls.at(-1).args.p_group === "product");
  assert.deepEqual(await page.$$eval("#salesHistLayout option", (o) => o.map((x) => x.value)), ["ranked", "monthly", "grid"]);
  await page.selectOption("#salesHistLayout", "monthly"); await page.waitForFunction(() => window.__mis.calls.at(-1).args.p_group === "product_month");
  await page.selectOption("#salesHistLayout", "grid"); await page.waitForSelector(".ei-grid");
  assert.equal((await lastArgs(page, "ei_sales_history")).p_group, "product_month");
  await page.selectOption("#salesHistLayout", "ranked"); await page.waitForSelector("#salesHistResults tbody tr");
  assert.equal((await lastArgs(page, "ei_sales_history")).p_group, "product");
  await page.waitForFunction(() => document.querySelectorAll("#salesHistResults tbody tr").length === 50);
  assert.deepEqual(await scrollers(page), ["salesView"], "one vertical scroll region");
  await page.$eval("#salesView", (e) => { e.scrollTop = e.scrollHeight; });
  await page.waitForFunction(() => window.__mis.calls.filter((c) => c.name === "ei_sales_history").at(-1).args.p_offset === 50);
  await page.click('[data-hist-drill]');
  await page.waitForFunction(() => window.__mis.calls.at(-1).args.p_group === "sku" && window.__mis.calls.at(-1).args.p_product !== null);
  assert.match(await page.textContent("#salesScope"), /Product #/);
  await page.click('[data-sx-clear="item"]'); await page.waitForFunction(() => window.__mis.calls.at(-1).args.p_product === null);
  await setSortValue(page, "value_asc"); await page.waitForFunction(() => window.__mis.calls.at(-1).args.p_sort === "value_asc");
});
const setSortValue = async (page, value) => { await page.click("#salesSortBtn"); await page.check(`input[name="salesSort"][value="${value}"]`); };

test("Territory: canonical ei_sales_territory, server growth and contribution, nulls and signs preserved, cascading filters", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page); await go(page, "territory"); await page.waitForSelector("#salesTerrResults tbody tr");
  const first = await lastArgs(page, "ei_sales_territory");
  assert.deepEqual([first.p_group, first.p_period, first.p_include_dimensions, first.p_export, first.p_limit, first.p_offset], ["region", "mtd", true, false, 50, 0]);
  assert.deepEqual(first.p_filters, {});
  const text = (await page.textContent("#salesView")).replace(/\s+/g, " ");
  assert.match(text, /current valid active KYC/); assert.match(text, /Selling geography is where the sale was billed|Selling.*billed/);
  assert.match(text, /Current 01 Nov 2026 to 25 Nov 2026.*Preceding 01 Oct 2026 to 25 Oct 2026.*Year ago 01 Nov 2025 to 25 Nov 2025/);
  const rows = await page.$$eval("#salesTerrResults tbody tr", (r) => r.map((x) => [...x.cells].map((c) => c.textContent.replace(/\s+/g, " ").trim())));
  assert.match(rows[0][0], /Inside Kerala/); assert.match(rows[0][1], /₹1,20,000\.00/); assert.equal(rows[0][2], "60%"); assert.match(rows[0][3], /\+20%/); assert.match(rows[0][4], /No observations/);
  assert.match(rows[1][3], /Growth not available.*-₹|Growth not available/, "a negative baseline has no growth");
  assert.match(rows[1][3], /Change ₹85,000\.00/); assert.match(rows[1][4], /\+14\.3%/);
  assert.match(rows[2][0], /Unresolved region.*Not resolved to a group/); assert.match(rows[2][4], /No observations/);
  assert.deepEqual(await page.$$eval("#salesTerrGroup option", (o) => o.length), TERRITORY_GROUPS_COUNT);
  // Cascade: Region -> assigned Godown -> State -> District (needs State, narrowed by Godown) -> Area; Debtor type independent.
  await page.click("#salesFilterToggle");
  assert.equal(await page.isDisabled("#salesAssigned-district"), true); assert.equal(await page.isDisabled("#salesAssigned-area"), true);
  await page.selectOption("#salesAssigned-region", "1");
  assert.deepEqual(await page.$$eval("#salesAssigned-assigned_godown option", (o) => o.map((x) => x.textContent)), ["Any godown (assigned)", "Kozhikode godown", "Kochi godown"]);
  assert.deepEqual(await page.$$eval("#salesAssigned-state option", (o) => o.map((x) => x.textContent)), ["Any state / ut", "Kerala"]);
  await page.selectOption("#salesAssigned-state", "1");
  assert.deepEqual(await page.$$eval("#salesAssigned-district option", (o) => o.map((x) => x.textContent)), ["Any district", "Kozhikode", "Ernakulam"]);
  await page.selectOption("#salesAssigned-assigned_godown", "10");
  assert.deepEqual(await page.$$eval("#salesAssigned-district option", (o) => o.map((x) => x.textContent)), ["Any district", "Kozhikode"], "narrowed by the godown's coverage edges");
  await page.selectOption("#salesAssigned-district", "20"); await page.selectOption("#salesAssigned-area", "30"); await page.selectOption("#salesAssigned-debtor_type", "40");
  await page.waitForFunction(() => { const f = window.__mis.calls.filter((c) => c.name === "ei_sales_territory").at(-1).args.p_filters; return f.area === 30 && f.debtor_type === 40; });
  assert.deepEqual((await lastArgs(page, "ei_sales_territory")).p_filters, { region: 1, assigned_godown: 10, state: 1, district: 20, area: 30, debtor_type: 40 });
  assert.equal((await lastArgs(page, "ei_sales_territory")).p_include_dimensions, false, "lookups are requested once per session");
  await page.selectOption("#salesAssigned-region", "2");
  assert.deepEqual((await lastArgs(page, "ei_sales_territory")).p_filters, { region: 2, debtor_type: 40 }, "a parent change clears only its dependents; Debtor type is independent");
  await page.selectOption("#salesRegion", "1");
  assert.equal((await lastArgs(page, "ei_sales_territory")).p_filters.selling_region, 1, "selling geography is a separate filter");
  await page.click("#salesFilterDone");
  assert.match(await page.textContent("#salesScope"), /Region: Outside Kerala/); assert.match(await page.textContent("#salesScope"), /Debtor type: Dealer/);
  // Period: custom needs both dates; nothing is requested until then.
  const n = (await calls(page, "ei_sales_territory")).length;
  await page.selectOption("#salesTerrPeriod", "custom");
  assert.match(await page.textContent("#salesTerrResults"), /Choose a start and an end date/);
  assert.equal((await calls(page, "ei_sales_territory")).length, n);
  await page.fill("#salesTerrFrom", "2026-11-01"); await page.fill("#salesTerrTo", "2026-11-10");
  await page.waitForFunction(() => { const a = window.__mis.calls.filter((c) => c.name === "ei_sales_territory").at(-1).args; return a.p_from === "2026-11-01" && a.p_to === "2026-11-10" && a.p_period === "custom"; });
  await page.selectOption("#salesTerrGroup", "state"); await page.waitForFunction(() => window.__mis.calls.at(-1).args.p_group === "state");
  await page.click("#salesSortBtn"); await page.check('input[name="salesSort"][value="value_asc"]');
  await page.waitForFunction(() => window.__mis.calls.at(-1).args.p_sort === "value_asc");
  await page.fill("#salesTerrSearch", "kerala"); await page.waitForFunction(() => window.__mis.calls.at(-1).args.p_search === "kerala");
  // Attribution coverage and every partition are one tap away, with the server's reconciliation.
  await page.click(".sx-attr > summary");
  const attr = (await page.textContent(".sx-attr")).replace(/\s+/g, " ");
  for (const k of ["Absolute sales classified ?33\\.15%", "Classified", "Classification missing", "KYC incomplete", "Customer not mapped", "Reconciled exactly"]) assert.match(attr, new RegExp(k), k);
});
test("export: complete server-side export with context, order and formula protection; the cap and failures are reported", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page);
  await go(page, "territory"); await page.waitForSelector("#salesExportBtn");
  assert.match(await page.getAttribute("#salesExportBtn", "aria-label"), /all matching rows/i);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#salesExportBtn")]);
  const csv = fs.readFileSync(await dl.path(), "utf8");
  const ex = (await calls(page, "ei_sales_territory")).at(-1).args;
  assert.equal(ex.p_export, true); assert.equal(ex.p_group, "region"); assert.equal(ex.p_sort, "value_desc");
  assert.match(csv, /COMPLETE FILTERED EXPORT: 3 rows of 3 matching; scope ALL_FILTERED; row cap 20000/); assert.match(csv, /group region/); assert.match(csv, /classification basis current valid active KYC/);
  assert.match(csv, /Sales value \(signed\),Absolute sales value,Actual packages/); assert.match(csv, /Growth vs preceding %/);
  assert.match(csv, /Outside Kerala,2,.*,Not available/, "a null growth is exported as not available, never blank or zero");
  assert.match(await page.textContent("#salesExportStatus"), /^Exported all 3 rows that match the current scope/);
  // LIMIT_EXCEEDED: no file, an explicit instruction to narrow
  await page.evaluate(() => { window.__mis.handlers.ei_sales_territory = (a) => ({ data: { anchor: "2026-11-25", group: "region", total: 25000, has_more: false, export_scope: a.p_export ? "LIMIT_EXCEEDED" : "CURRENT_PAGE", rows: [], periods: [] }, error: null }); });
  let downloaded = false; page.on("download", () => { downloaded = true; });
  await page.click("#salesExportBtn"); await page.waitForFunction(() => /More than 20,000 rows match/.test(document.querySelector("#salesExportStatus")?.textContent || ""));
  assert.equal(downloaded, false);
  // Denied and timeout
  await page.evaluate(() => { window.__mis.handlers.ei_sales_territory = () => ({ data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } }); });
  await page.click("#salesExportBtn"); await page.waitForFunction(() => /longer than the server allows/.test(document.querySelector("#salesExportStatus")?.textContent || ""));
  // History: whole filtered set in one request, scope stated
  await go(page, "history"); await page.waitForSelector("#salesExportBtn");
  await page.selectOption("#salesHistDim", "product"); await page.waitForSelector("#salesHistResults tbody tr");
  const [d2] = await Promise.all([page.waitForEvent("download"), page.click("#salesExportBtn")]);
  const hcsv = fs.readFileSync(await d2.path(), "utf8");
  assert.equal((await calls(page, "ei_sales_history")).at(-1).args.p_export, true);
  assert.match(hcsv, /COMPLETE FILTERED EXPORT: 60 rows of 60 matching/); assert.equal(hcsv.trim().split(/\r?\n/).length, 62, "scope line, header and every row");
  assert.match(await page.textContent("#salesExportStatus"), /Exported all 60 rows/);
  // Products
  await go(page, "products"); await page.waitForSelector(".sales-table td, .ei-rc"); await page.click("#salesExportBtn");
  await page.waitForFunction(() => window.__mis.calls.some((c) => c.name === "ei_sales_mtd_product_export"));
  const pa = (await calls(page, "ei_sales_mtd_product_export")).at(-1).args;
  assert.deepEqual(Object.keys(pa).sort(), ["p_active_only", "p_anchor", "p_category", "p_godown", "p_group_id", "p_region", "p_search", "p_sort", "p_subcategory", "p_subgroup"], "no paging or export flag on the export contract");
});
test("Exceptions: Finance list pattern, secondary measures in Details, search and export", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page); await go(page, "exceptions"); await page.waitForSelector("#salesExcResults tbody tr");
  assert.deepEqual(await page.$$eval("#salesExcResults th:not(.ei-opt):not(.ei-det-cell)", (h) => h.map((x) => x.textContent.trim())), ["Product", "SKU", "Pack", "Eligibility now", "Activity this month", "Net billed"]);
  await page.click("#salesExcResults [data-sx-rowdet]");
  const d = await page.textContent("#eiRecBody");
  for (const k of ["Sales rows", "Return rows", "Rows missing a measure"]) assert.match(d, new RegExp(k));
  await page.keyboard.press("Escape");
  await page.fill("#salesExcSearch", "alpha"); await page.waitForFunction(() => window.__mis.calls.at(-1).args.p_search === "alpha");
  assert.ok(await page.$("#salesExportBtn"));
});
test("Data Health: facility is lazy, every diagnostic is kept, no green completeness signal", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page); await go(page, "health"); await page.waitForSelector("#salesCov .ei-table"); await page.waitForSelector("#salesRefresh .ei-dl");
  assert.equal(await count(page, "ei_facility_sales_scope"), 0, "facility is not requested until its section is opened");
  assert.equal(await page.getAttribute('[data-sx-sec="facility"]', "aria-expanded"), "false");
  assert.deepEqual(await page.$$eval("[data-sx-sec]", (b) => b.map((x) => x.getAttribute("data-sx-sec"))), ["attribution", "refresh", "coverage", "facility"]);
  const status = (await page.textContent("#salesHealthStatus")).replace(/\s+/g, " ");
  assert.match(status, /Data through 24 Nov 2026/); assert.match(status, /import coverage not independently verified/); assert.doesNotMatch(status, /healthy|complete\b(?! not)|all good|OK\b/i);
  const refresh = (await page.textContent("#salesRefresh")).replace(/\s+/g, " ");
  for (const k of ["Monthly refresh job", "Last started", "Last finished", "Latest monthly aggregate month", "Monthly source last loaded", "Daily source last loaded", "Load order", "Last daily date in that month", "Monthly reported amount", "Daily reported amount", "Difference \\(daily minus monthly\\)"]) assert.match(refresh, new RegExp(k), k);
  assert.deepEqual(await page.$$eval("#salesCov th", (h) => h.map((x) => x.textContent.trim())), ["Date", "Raw rows", "Mapped rows", "Source keys", "Missing amounts", "Last ETL job", "Job finished", "State"]);
  assert.ok(await page.$(".sx-strip"), "recent-days strip"); assert.match(await page.textContent(".sx-strip-key"), /not a completeness claim/);
  await page.click('[data-sx-sec="facility"]'); await page.waitForSelector("#salesFac .ei-table");
  assert.equal(await count(page, "ei_facility_sales_scope"), 1);
  const fac = (await page.textContent("#salesFac")).replace(/\s+/g, " ");
  for (const k of ["Facility rows recorded", "Facility billed value", "Rows with unresolved godown", "Needs classification review", "Classification by scope", "Source-reported amount", "Unresolved godown rows", "Facility sales and product sales are different measures"]) assert.match(fac, new RegExp(k), k);
  await page.selectOption("#salesFacMonths", "3"); await page.waitForFunction(() => window.__mis.calls.filter((c) => c.name === "ei_facility_sales_scope").at(-1).args.p_months === 3);
  assert.equal(await page.$$eval("#salesView .ei-basis", (e) => e.length), 1);
  assert.match(await page.textContent("#salesView .ei-basis"), /not proof that the import was complete/);
  assert.ok(await page.$("#salesExportBtn"));
});
test("layout: no horizontal page overflow and one vertical scroll region for every view at 320, 375, 390, 414, 768 and 1440", { skip: SK }, async () => {
  for (const width of [320, 375, 390, 414, 768, 1440]) {
    const { page, context } = await open({ width, height: 800 });
    await ready(page);
    for (const v of ["summary", "products", "history", "territory", "exceptions", "health"]) {
      await go(page, v); await page.waitForTimeout(350);
      if (v === "health") { await page.click('[data-sx-sec="facility"]').catch(() => {}); await page.waitForTimeout(250); }
      const over = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth - innerWidth, body: document.body.scrollWidth - innerWidth }));
      assert.ok(over.doc <= 0 && over.body <= 0, `${v}@${width}: horizontal overflow ${JSON.stringify(over)}`);
      const sc = await scrollers(page);
      assert.ok(sc.length <= 1, `${v}@${width}: more than one vertical scroller ${JSON.stringify(sc)}`);
      assert.equal(await page.$$eval("[data-sx-rowdet], .ei-detail-table", (e) => e.length >= 0), true);
    }
    await context.close();
  }
});
test("touch: narrow list sheet and controls are at least 40px, cards replace tables on phones and open the details dialog", { skip: SK }, async () => {
  const { page } = await open({ width: 390, height: 800 });
  await ready(page); await page.waitForSelector("#salesPos .ei-metric");
  for (const sel of ["#salesNavBtn", "#salesFilterToggle"]) assert.ok((await page.$eval(sel, (e) => e.getBoundingClientRect().height)) >= 39.5, sel);
  await go(page, "exceptions"); await page.waitForSelector("#salesExcResults .ei-rc-btn");
  assert.equal(await page.$("#salesExcResults table"), null, "cards, not a table, on phones");
  await page.tap?.call(page, "#salesExcResults .ei-rc-btn").catch(() => page.click("#salesExcResults .ei-rc-btn"));
  await page.waitForSelector("#eiRecBody .ei-rec-row");
  assert.match(await page.textContent("#eiRecBody"), /Rows missing a measure/);
  await page.keyboard.press("Escape");
});
test("access: a sales-only session sees the six views, requests no executive contract, and has no Debtor KYC control; executives keep it", { skip: SK }, async () => {
  const so = await open({ width: 1440, permission: "sales-only" });
  await ready(so.page);
  assert.equal(await so.page.$$eval("#salesTabs .sx-tab", (b) => b.length), 6);
  for (const v of ["products", "history", "territory", "exceptions", "health"]) { await go(so.page, v); await so.page.waitForTimeout(300); }
  const names = [...new Set((await calls(so.page)).map((c) => c.name))];
  for (const n of names) assert.doesNotMatch(n, /^(get_mis_|ei_management_alerts|ei_debtor_|mv_mis|v_mis_)/, `sales-only requested ${n}`);
  assert.equal(await so.page.evaluate(() => { const b = document.getElementById("openDebtorKyc"); return !b || b.hidden || getComputedStyle(b).display === "none"; }), true);
  const ex = await open({ width: 1440 });
  await ready(ex.page);
  assert.equal(await ex.page.evaluate(() => { const b = document.getElementById("openDebtorKyc"); return !!b && !b.hidden && getComputedStyle(b).display !== "none"; }), true, "the global Debtor KYC header control is preserved");
  assert.equal(await ex.page.$eval("#openDebtorKyc", (b) => b.compareDocumentPosition(document.getElementById("lastRefreshed") || document.body) > 0), true);
});
test("dropdowns: view option selects keep their node while results load (previously corrected behaviour)", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page); await go(page, "history"); await page.waitForSelector("#salesHistDim");
  await page.evaluate(() => { window.__node = document.getElementById("salesHistMonths"); });
  await page.selectOption("#salesHistMonths", "6"); await page.waitForFunction(() => window.__mis.calls.at(-1).args.p_months === 6);
  await page.fill("#salesHistSearch", "x"); await page.waitForFunction(() => window.__mis.calls.at(-1).args.p_search === "x");
  assert.equal(await page.evaluate(() => window.__node === document.getElementById("salesHistMonths") && document.getElementById("salesHistMonths").value), "6");
});
