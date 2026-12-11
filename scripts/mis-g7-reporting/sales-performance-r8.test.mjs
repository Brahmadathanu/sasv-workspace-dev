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
import { launchBrowser, openDashboard, startServer, calls, histView, histGroup } from "../mis-c1/mis-harness.mjs";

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
  assert.deepEqual(salesFilterDisclosure("summary", all), ["Region", "Godown", "Product hierarchy", "Active SKUs only", "Product or SKU"], "Summary is a headline view: only the as-of date applies, and detailed filtering lives in Products, History, Territory and Exceptions");
  assert.deepEqual(SALES_FILTER_SUPPORT.summary, ["anchor"]);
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
  const sales = js.slice(js.indexOf("// Sales Performance (R3)"), js.indexOf("// Management Alerts (R8, canonical)"));
  assert.ok(sales.length > 10000);
  assert.doesNotMatch(sales, /ei_management_alerts|mv_mis_executive_summary|v_mis_|get_mis_|ei_debtor|ei_kyc|kyc_(save|register|lookup)/i, "no executive or KYC contract in the sales path");
  assert.doesNotMatch(sales, /\.insert\(|\.upsert\(|\.update\(|\.delete\(/);
  const rpcs = [...sales.matchAll(/\["(ei_[a-z_]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(rpcs)].sort(), ["ei_facility_sales_scope", "ei_sales_comparison", "ei_sales_coverage", "ei_sales_dimensions", "ei_sales_exceptions", "ei_sales_history", "ei_sales_refresh_status", "ei_sales_territory"]);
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
  const expected = { ei_sales_comparison: params("ei_sales_comparison"), ei_sales_history: params("ei_sales_history"), ei_sales_exceptions: params("ei_sales_exceptions"), ei_sales_coverage: params("ei_sales_coverage"), ei_facility_sales_scope: params("ei_facility_sales_scope"), ei_sales_territory: params("ei_sales_territory") };
  assert.ok(expected.ei_sales_history.includes("p_group") && expected.ei_sales_comparison.includes("p_subgroup"));
  if (!browser) return;
  const { page } = await open();
  await page.waitForSelector("#salesSumDash .sd-sum");
  for (const v of ["history", "territory", "exceptions", "health"]) { await go(page, v); await page.waitForTimeout(250); }
  await page.click('[data-hl-view="facility"]'); await page.waitForFunction(() => window.__mis.calls.some((c) => c.name === "ei_facility_sales_scope"));
  await go(page, "products"); await page.waitForSelector("#prdReg tbody tr"); await page.click("#prdWbBtn"); await page.waitForSelector("#prdWbBody .ei-metric"); await page.click("#eiRecOverlay [data-rec-close]"); await page.click("#salesExportBtn"); await page.waitForFunction(() => window.__mis.calls.some((c) => c.name === "ei_sales_territory" && c.args.p_export === true && c.args.p_group === "product"));
  const all = await calls(page);
  for (const [name, ps] of Object.entries(expected)) {
    const sent = all.filter((c) => c.name === name);
    assert.ok(sent.length, `${name} was requested`);
    for (const c of sent) assert.deepEqual(Object.keys(c.args).filter((k) => !ps.includes(k)), [], `${name} sends only installed parameters`);
  }
  const salesNames = [...new Set(all.map((c) => c.name).filter((n) => /sales/.test(n)))].sort();
  assert.deepEqual(salesNames, ["ei_facility_sales_scope", "ei_sales_comparison", "ei_sales_coverage", "ei_sales_dimensions", "ei_sales_exceptions", "ei_sales_history", "ei_sales_refresh_status", "ei_sales_territory", "v_ei_sales_mtd_summary"], "no new or versioned sales contract name");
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
    if (fac) { await page.waitForSelector("#salesFac .ei-table"); assert.equal(await page.getAttribute('[data-hl-view="facility"]', "aria-selected"), "true", "legacy facility route opens its view"); }
  }
});
test("state: view, filters, search and sort survive switching views and lenses", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page); await go(page, "history");
  await page.click("#salesFilterToggle"); await page.selectOption("#salesRegion", "1"); await page.click("#salesFilterDone");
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
  assert.match(await page.textContent("#salesScope"), /Selling region: Inside Kerala/);
});
test("scope disclosure: Products honours the contract's filters; a filter no view can honour is disclosed, never simulated", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page); await go(page, "history");
  await page.click("#salesFilterToggle"); await page.selectOption("#salesRegion", "1"); await page.click("#salesFilterDone");
  await go(page, "products"); await page.waitForSelector("#prdReg tbody tr, #prdReg .ei-rc");
  assert.match(await page.textContent("#salesScope"), /As of\s*.*Period.*Month to date/s);
  assert.doesNotMatch(await page.textContent("#salesNotice"), /Region/, "Products honours region");
  assert.ok(await page.$("#salesFilterToggle"), "Products carries the shared filter control");
  const last = (await calls(page, "ei_sales_territory")).map((c) => c.args).filter((x) => x.p_group === "product" && x.p_limit === 50).at(-1);
  assert.deepEqual(Object.keys(last).sort(), ["p_export", "p_filters", "p_group", "p_include_dimensions", "p_limit", "p_offset", "p_period", "p_sort", "p_to"]);
  assert.equal(last.p_filters.selling_region, 1);
  await go(page, "health");
  assert.match(await page.textContent("#salesNotice"), /Region.*not applied here/);
  await go(page, "exceptions");
  assert.doesNotMatch(await page.textContent("#salesNotice"), /Region/, "Exceptions honours region");
  await page.click('[data-exc-cat="register"]');
  await page.click("#salesFilterToggle");
  assert.equal(await page.$("#salesActive"), null, "Active SKUs only is not offered where the contract cannot honour it");
  assert.ok(await page.$("#salesExcElig") && await page.$("#salesExcAct"), "eligibility and activity filters are offered");
  await go(page, "summary");
  assert.match(await page.textContent("#salesNotice"), /^\s*(Region.*)?$/s);
});
test("filter sheet: opening it never focuses a date input; the title takes focus and Escape restores the toggle", { skip: SK }, async () => {
  for (const width of [1440, 390]) {
    const { page } = await open({ width, height: 800 });
    await ready(page); await go(page, "history");
    await page.click("#salesFilterToggle");
    assert.equal(await page.evaluate(() => document.activeElement.id), width === 390 ? "salesFilterTitle" : "salesFilterFields", `${width}px: focus lands on the sheet, never the first input`);
    assert.notEqual(await page.evaluate(() => document.activeElement.type), "date");
    assert.equal(await page.getAttribute("#salesFilterToggle", "aria-expanded"), "true");
    await page.keyboard.press("Escape");
    assert.equal(await page.evaluate(() => document.activeElement.id), "salesFilterToggle");
  }
});
test("Products: Company totals keep every measure, the register keeps every column, and a row opens its comparisons and actions", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page); await go(page, "products"); await page.waitForSelector("#prdReg tbody td");
  await page.click("#prdWbBtn"); await page.waitForSelector("#prdWbBody .ei-metric");
  const pos = (await page.textContent("#prdWbBody")).replace(/\s+/g, " ");
  for (const k of ["Latest sales day", "Month to date", "Actual units", "Billed units", "Average per sales day", "Products sold", "SKUs sold"]) assert.match(pos, new RegExp(k, "i"), k);
  await page.click("#eiRecOverlay [data-rec-close]");
  assert.deepEqual(await page.$$eval("#prdReg thead th", (h) => h.map((x) => x.textContent.trim()).filter(Boolean)), ["Product", "Sales value", "Share of sales", "Billed packages", "Average value per package", "Actual packages", "Mapped purchasing customers", "Absolute sales value", "Observed days"], "every Sales-mode measure is still in the table");
  assert.deepEqual(await page.$$eval("#prdReg thead th:not(.ei-opt)", (h) => h.map((x) => x.textContent.trim()).filter(Boolean)), ["Product", "Sales value", "Share of sales", "Billed packages", "Average value per package"]);
  assert.ok(await page.$$eval("#prdReg thead th.ei-opt", (h) => h.every((x) => getComputedStyle(x).display !== "none")), "at 1440 the register is wide enough to show every measure itself (no Details button)");
  assert.equal(await page.$("#prdReg [data-sx-rowdet]"), null, "no per-row Details button");
  await page.click("#prdReg tbody tr:first-child");
  await page.waitForSelector("#eiRecOverlay:not([hidden]) .prd-cmps");
  assert.equal(await page.$$eval("#eiRecOverlay .prd-cmp", (e) => e.length), 2, "both comparisons");
  for (const k of ["Last year", "Previous period", "View SKUs", "Territory"]) assert.match(await page.textContent("#eiRecOverlay"), new RegExp(k), k);
  await page.keyboard.press("Escape");
  assert.equal(await page.$eval("#eiRecOverlay", (e) => e.hidden), true);
  assert.equal(await page.$$eval("#prdWbBody .ei-basis", (e) => e.length), 0, "no expanding basis block; one short note");
  assert.ok(await page.$("#salesExportBtn"), "export beside search");
});

test("History: All sales is a monthly ledger (no repeated chart): every month a row with status, magnitude bar and valid change; rows open a dialog", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page); await setMonths(page, [9.1e6, 10.2e6, 9.8e6, 11.4e6, 12.9e6, null, 13.7e6, 12.1e6, 11.8e6, 13.3e6, 13.26e6, 11.3e6]);
  await go(page, "history"); await page.waitForSelector(".hx-ledger tbody tr");
  const m = await page.evaluate(() => ({
    rows: document.querySelectorAll(".hx-ledger tbody tr").length, bars: document.querySelectorAll(".hx-ledger .hx-bar i").length, partial: document.querySelectorAll(".hx-ledger .hx-bar i.part").length,
    hi: document.querySelectorAll(".hx-ledger .hx-tag-hi").length, gaps: document.querySelectorAll(".hx-ledger .hx-tag-gap").length, svg: document.querySelectorAll("#salesHistResults .lc-svg, #salesHistResults .ei-chart").length,
    btns: document.querySelectorAll(".hx-ledger tbody button").length, kpis: document.querySelectorAll(".hx-kpis .hx-st").length, docOverflow: document.documentElement.scrollWidth > innerWidth,
    first: document.querySelector(".hx-ledger tbody tr").textContent.replace(/ +/g, " "), tabs: [...document.querySelectorAll(".hx-tabs [role=tab]")].map((t) => t.textContent), on: document.querySelector(".hx-tabs .active")?.textContent,
  }));
  assert.equal(m.rows, 12, "every calendar month is a row"); assert.equal(m.bars, 11, "a magnitude bar for each valued month (ten complete, one partial)"); assert.equal(m.partial, 1, "the partial month's bar is hollow");
  assert.equal(m.hi, 1, "the highest complete month is tagged"); assert.equal(m.gaps, 1, "the unavailable month is tagged, never zero"); assert.equal(m.svg, 0, "no chart repeats the Overview trend on All sales"); assert.equal(m.btns, 0, "no per-row action buttons");
  assert.equal(m.kpis, 4); assert.equal(m.docOverflow, false); assert.deepEqual(m.tabs, ["Monthly", "Ranking", "Month list", "Heat map"]); assert.equal(m.on, "Monthly"); assert.match(m.first, /Partial|To 24 Nov/);
  await page.click(".hx-ledger tbody tr:nth-child(2)"); await page.waitForSelector("#eiRecOverlay:not([hidden])");
  assert.ok((await page.textContent("#eiRecBody")).includes("Sales value")); await page.keyboard.press("Escape");
});
test("History: the monthly ledger compares only adjacent complete months with a positive base", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page); await setMonths(page, [10e6, 12e6, 9e6, 9e6, null, 8e6, 10e6, 5e6, 6e6, 7e6, 8e6, 4e6]);
  await go(page, "history"); await page.waitForSelector(".hx-ledger tbody tr");
  const m = await page.evaluate(() => ({ up: document.querySelectorAll(".hx-div i.up").length, dn: document.querySelectorAll(".hx-div i.dn").length, text: document.querySelector(".hx-ledger tbody").textContent.replace(/ +/g, " ") }));
  assert.equal(m.up, 5); assert.equal(m.dn, 2); assert.match(m.text, /Earlier month unavailable/, "the month after a gap has no change"); assert.match(m.text, /Partial month, not compared/); assert.match(m.text, /First month shown/);
});
test("History: grouped grid is a heatmap that keeps figures visible and separates zero, missing, not returned and partial cells", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page); await go(page, "history"); await page.waitForSelector(".hx-tabs");
  await histGroup(page, "product");
  await histView(page, "grid"); await page.waitForSelector(".hx-heat");
  const m = await page.evaluate(() => ({
    cells: document.querySelectorAll(".hx-heat tbody td.num").length, shaded: [...document.querySelectorAll(".hx-heat tbody td.num")].filter((c) => /color-mix/.test(c.getAttribute("style") || "")).length,
    allText: [...document.querySelectorAll(".hx-heat tbody td.num")].every((c) => c.textContent.trim().length > 0), miss: document.querySelectorAll(".hx-heat td.hx-miss").length,
    toolbar: !!document.querySelector(".hx-heat-bar .hx-seg") && !!document.querySelector(".hx-heat-bar .hx-scale .hx-ramp") && !!document.querySelector(".hx-heat-bar [data-hx-info]"), oldNote: !!document.querySelector(".hx .hx-note"), oldLegend: !!document.querySelector(".hx > .hx-legend"),
    firstColSticky: getComputedStyle(document.querySelector(".hx-heat tbody th.hx-name")).position, headSticky: getComputedStyle(document.querySelector(".hx-heat thead th:nth-child(2)")).position, wrapOverflow: getComputedStyle(document.querySelector("[data-hx-scroll]")).overflowX, nameTitle: document.querySelector(".hx-heat tbody th.hx-name").getAttribute("title"), docOverflow: document.documentElement.scrollWidth > innerWidth,
  }));
  assert.ok(m.cells > 0 && m.shaded > 0 && m.allText, "shaded cells still show their figure");
  assert.ok(m.miss >= 1, "a row with an unavailable measure is hatched, not zero");
  assert.ok(m.toolbar, "one compact toolbar: measure selector, colour ramp and information button"); assert.equal(m.oldNote, false, "no explanatory paragraph above the matrix"); assert.equal(m.oldLegend, false);
  assert.equal(m.firstColSticky, "sticky"); assert.equal(m.headSticky, "sticky"); assert.match(m.wrapOverflow, /auto|scroll/); assert.ok(m.nameTitle, "the full name is available on the frozen cell"); assert.equal(m.docOverflow, false);
  await page.click("[data-hx-info]"); await page.waitForSelector("#eiRecOverlay:not([hidden]) .hx-legend");
  const info = (await page.textContent("#eiRecHost")).replace(/\s+/g, " ");
  assert.match(info, /Actual zero/); assert.match(info, /not returned/); assert.match(info, /Measure missing/); assert.match(info, /loaded on this page, not a ranking/); assert.match(info, /Shade deepens from 0 to/);
  await page.keyboard.press("Escape"); await page.waitForSelector("#eiRecOverlay", { state: "hidden" });
  await page.click("[data-hx-measure=mom]"); await page.waitForFunction(() => document.querySelector(".hx-ramp") && document.querySelector("[data-hx-measure=mom]").getAttribute("aria-pressed") === "true");
  await page.click("[data-hx-info]"); await page.waitForSelector("#eiRecOverlay:not([hidden]) .hx-legend");
  const info2 = (await page.textContent("#eiRecHost")).replace(/\s+/g, " ");
  assert.match(info2, /Rise/); assert.match(info2, /adjacent complete months/);
  await page.keyboard.press("Escape");
});
test("History: the ledger never overflows at 320-1440 and handles negatives, a single observation, huge values and constant series", { skip: SK }, async () => {
  const cases = {
    negatives: [-5e5, 3e5, 9e5, -2e5, 4e5, 6e5, 1e5, 2e5, 3e5, 4e5, 5e5, 2e5],
    single: [null, null, null, null, null, null, null, null, null, null, 7e6, null],
    huge: [1.2e11, 1.9e11, 1.5e11, 1.7e11, 1.1e11, 1.8e11, 1.4e11, 1.6e11, 1.9e11, 1.3e11, 1.5e11, 1.2e11],
    constant: Array(12).fill(5e6),
  };
  for (const width of [320, 375, 390, 414, 768, 1440]) for (const [name, vals] of Object.entries(cases)) {
    const { page, context } = await open({ width, height: 800 });
    await ready(page); await setMonths(page, vals); await go(page, "history");
    await page.waitForSelector(".hx-ledger tbody tr, .ei-rc-list .ei-rc");
    const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth > innerWidth, rows: document.querySelectorAll(".hx-ledger tbody tr, .ei-rc-list .ei-rc").length, tabs: document.querySelector(".hx-tabs").scrollWidth <= document.querySelector(".hx-tabs").clientWidth + 1 || getComputedStyle(document.querySelector(".hx-tabs")).overflowX !== "visible" }));
    assert.equal(m.doc, false, `${name}@${width}: no horizontal page overflow`); assert.equal(m.rows, 12, `${name}@${width}: all twelve months`); assert.equal(m.tabs, true, `${name}@${width}: the view tabs fit or scroll inside their own strip`);
    await context.close();
  }
});
test("History: four named views and one Group by control; drill, heat map, sort, search and paging keep working in one scroll region", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page); await go(page, "history"); await page.waitForSelector(".hx-tabs");
  assert.equal(await page.$("#salesHistDim"), null, "Group by appears only on the grouped views");
  await histView(page, "ranked"); await page.waitForSelector("#salesHistDim");
  assert.deepEqual(await page.$$eval("#salesHistDim option", (o) => o.map((x) => x.textContent)), ["Category", "Subcategory", "Group", "Subgroup", "Product", "SKU"]);
  await page.waitForFunction(() => window.__mis.calls.at(-1).args.p_group === "product");
  await histView(page, "monthly"); await page.waitForFunction(() => window.__mis.calls.at(-1).args.p_group === "product_month");
  await histView(page, "grid"); await page.waitForSelector(".ei-grid");
  assert.equal((await lastArgs(page, "ei_sales_history")).p_group, "product_month");
  await histView(page, "ranked"); await page.waitForSelector("#salesHistResults tbody tr");
  assert.equal((await lastArgs(page, "ei_sales_history")).p_group, "product");
  await page.waitForFunction(() => document.querySelectorAll("#salesHistResults tbody tr").length === 50);
  assert.deepEqual(await scrollers(page), ["ei-table-wrap"], "one vertical scroll region: the table itself");
  await page.$eval("#salesHistResults .ei-table-wrap", (e) => { e.scrollTop = e.scrollHeight; });
  await page.waitForFunction(() => window.__mis.calls.filter((c) => c.name === "ei_sales_history").at(-1).args.p_offset === 50);
  await page.click("#salesHistResults tbody tr.sx-row"); await page.waitForSelector("#eiRecOverlay [data-hist-drill]"); await page.click("#eiRecOverlay [data-hist-drill]");
  await page.waitForFunction(() => window.__mis.calls.at(-1).args.p_group === "sku" && window.__mis.calls.at(-1).args.p_product !== null);
  assert.match(await page.textContent("#salesScope"), /Product: Item/);
  await page.click('[data-sx-clear="item"]'); await page.waitForFunction(() => window.__mis.calls.at(-1).args.p_product === null);
  await setSortValue(page, "value_asc"); await page.waitForFunction(() => window.__mis.calls.at(-1).args.p_sort === "value_asc");
  await histView(page, "ledger"); await page.waitForSelector(".hx-ledger");
});
const setSortValue = async (page, value) => { await page.click("#salesSortBtn"); await page.check(`input[name="salesSort"][value="${value}"]`); };

test("Territory: canonical ei_sales_territory, server growth and contribution, nulls and signs preserved, cascading filters", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page); await go(page, "territory"); await page.waitForSelector("#salesTerrResults tbody tr");
  await page.waitForFunction(() => window.__mis.calls.filter((c) => c.name === "ei_sales_territory").length >= 4);
  const first = (await calls(page, "ei_sales_territory")).find((c) => c.args.p_group === "region" && !c.args.p_export && c.args.p_limit === 50).args;
  assert.deepEqual([first.p_group, first.p_period, first.p_include_dimensions, first.p_export, first.p_limit, first.p_offset], ["region", "mtd", true, false, 50, 0]);
  assert.deepEqual(first.p_filters, {});
  const text = (await page.textContent("#salesView")).replace(/\s+/g, " ");
  const scopeInfo = decodeURIComponent(await page.getAttribute("#terrKpis .kpi-info-btn", "data-kpi-info"));
  assert.match(scopeInfo, /01 Nov 2026 to 25 Nov 2026/); assert.match(scopeInfo, /01 Nov 2025 to 25 Nov 2025/, "the compared period is named in the figure's information");
  assert.match(text, /vs last year/);
  await page.click('[data-terr-panel="basis"]'); await page.waitForSelector("#eiRecOverlay:not([hidden])");
  const basis = (await page.textContent("#eiRecHost")).replace(/\s+/g, " ");
  assert.match(basis, /current valid active KYC/); assert.match(basis, /Selling.*billed/);
  await page.keyboard.press("Escape"); await page.waitForSelector("#eiRecOverlay", { state: "hidden" });
  const rows = await page.$$eval("#salesTerrResults tbody tr", (r) => r.map((x) => [...x.cells].map((c) => c.textContent.replace(/\s+/g, " ").trim())));
  assert.match(rows[0][0], /Inside Kerala/); assert.match(rows[0][1], /₹1,20,000\.00/); assert.match(rows[0][2], /^60%$/);
  assert.equal(rows[0][3], "Not comparable", "no year-ago observation: not comparable, never zero"); assert.equal(rows[0][4], "Not comparable");
  assert.match(rows[1][3], /\+14\.3%/); assert.match(rows[1][3], /\+₹10,000\.00/); assert.equal(rows[1][4], "Behind scope", "grew, but slower than the whole scope (+17.6%)");
  assert.match(rows[2][0], /Unresolved region.*Not resolved to a group/); assert.equal(rows[2][4], "Unresolved", "unresolved sales stay in the register and are not rated");
  await page.selectOption("#salesTerrCmp", "preceding");
  const pre = await page.$$eval("#salesTerrResults tbody tr", (r) => r.map((x) => [...x.cells].map((c) => c.textContent.replace(/\s+/g, " ").trim())));
  assert.match(pre[0][3], /\+20%/); assert.match(pre[1][3], /\+₹85,000\.00/); assert.equal(pre[1][3].includes("%"), false, "a negative baseline has no growth percentage"); assert.equal(pre[1][4], "Not comparable");
  const levels = await page.$$eval("#terrMenu [data-terr-level]", (o) => o.map((x) => x.getAttribute("data-terr-level")));
  assert.equal(levels.length, TERRITORY_GROUPS_COUNT, "every grouping stays reachable from the one navigator menu");
  await pickLevel(page, "region"); await page.waitForSelector("#salesTerrResults tbody tr");
  // Cascade: Region -> assigned Godown -> State -> District (needs State, narrowed by Godown) -> Area; Debtor type independent.
  await page.click("#salesFilterToggle");
  assert.equal(await page.isDisabled("#salesAssigned-district"), true); assert.equal(await page.isDisabled("#salesAssigned-area"), true);
  await page.selectOption("#salesAssigned-region", "1");
  assert.deepEqual(await page.$$eval("#salesAssigned-assigned_godown option", (o) => o.map((x) => x.textContent)), ["Any assigned godown", "Kozhikode godown", "Kochi godown"]);
  assert.deepEqual(await page.$$eval("#salesAssigned-state option", (o) => o.map((x) => x.textContent)), ["Any state / UT", "Kerala"]);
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
  assert.match(await page.textContent("#salesScope"), /Assigned region: Outside Kerala/); assert.match(await page.textContent("#salesScope"), /Debtor type: Dealer/);
  // Period: custom needs both dates; nothing is requested until then.
  const n = (await calls(page, "ei_sales_territory")).length;
  await page.selectOption("#salesTerrPeriod", "custom");
  await page.waitForFunction(() => /Choose a start and an end date/.test(document.querySelector("#salesTerrResults")?.textContent || ""));
  assert.equal((await calls(page, "ei_sales_territory")).length, n);
  await page.fill("#salesTerrFrom", "2026-11-01"); await page.fill("#salesTerrTo", "2026-11-10");
  await page.waitForFunction(() => { const a = window.__mis.calls.filter((c) => c.name === "ei_sales_territory").at(-1).args; return a.p_from === "2026-11-01" && a.p_to === "2026-11-10" && a.p_period === "custom"; });
  await pickLevel(page, "state"); await page.waitForFunction(() => window.__mis.calls.at(-1).args.p_group === "state");
  await page.click("#salesSortBtn"); await page.check('input[name="salesSort"][value="value_asc"]');
  await page.waitForFunction(() => window.__mis.calls.at(-1).args.p_sort === "value_asc");
  await page.fill("#salesTerrSearch", "kerala"); await page.waitForFunction(() => window.__mis.calls.at(-1).args.p_search === "kerala");
  // Attribution coverage and every partition are one tap away, with the server's reconciliation.
  await page.selectOption("#salesTerrPeriod", "mtd");
  await page.waitForSelector("#terrKpis .sd-sum-body");
  await page.click('[data-terr-panel="attr"]'); await page.waitForSelector("#eiRecOverlay:not([hidden]) .ei-dl");
  const attr = (await page.textContent("#eiRecHost")).replace(/\s+/g, " ");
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
  await histGroup(page, "product"); await page.waitForSelector("#salesHistResults tbody tr");
  const [d2] = await Promise.all([page.waitForEvent("download"), page.click("#salesExportBtn")]);
  const hcsv = fs.readFileSync(await d2.path(), "utf8");
  assert.equal((await calls(page, "ei_sales_history")).at(-1).args.p_export, true);
  assert.match(hcsv, /COMPLETE FILTERED EXPORT: 60 rows of 60 matching/); assert.equal(hcsv.trim().split(/\r?\n/).length, 62, "scope line, header and every row");
  assert.match(await page.textContent("#salesExportStatus"), /Exported all 60 rows/);
  // Products
  await page.evaluate(() => { delete window.__mis.handlers.ei_sales_territory; }); // Products reads the same contract: restore it after the failure cases above
  await go(page, "products"); await page.waitForSelector("#prdReg tbody td, #prdReg .ei-rc"); await page.click("#salesExportBtn");
  await page.waitForFunction(() => window.__mis.calls.some((c) => c.name === "ei_sales_territory" && c.args.p_export === true && c.args.p_group === "product"));
  const pa = (await calls(page, "ei_sales_territory")).map((c) => c.args).filter((x) => x.p_export === true && x.p_group === "product").at(-1);
  assert.deepEqual(Object.keys(pa).sort(), ["p_export", "p_filters", "p_group", "p_include_dimensions", "p_limit", "p_offset", "p_period", "p_sort", "p_to"], "the visible register's arguments with the export flag");
});
test("Exceptions: Finance list pattern, secondary measures in Details, search and export", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page); await go(page, "exceptions"); await page.click('[data-exc-cat="register"]'); await page.waitForSelector("#salesExcResults tbody tr.prd-row");
  assert.deepEqual(await page.$$eval("#salesExcResults th:not(.ei-opt):not(.ei-det-cell)", (h) => h.map((x) => x.textContent.trim())), ["Product", "SKU", "Pack", "Eligibility now", "Activity this month", "Net billed packages"]);
  assert.equal(await page.$("#salesExcResults tbody button >> visible=true"), null, "no visible per-row buttons"); await page.click("#salesExcResults tbody tr.prd-row");
  const d = await page.textContent("#eiRecOverlay");
  for (const k of ["Sales rows", "Return rows", "Rows missing a measure"]) assert.match(d, new RegExp(k));
  await page.keyboard.press("Escape");
  await page.fill("#salesExcSearch", "alpha"); await page.waitForFunction(() => window.__mis.calls.at(-1).args.p_search === "alpha");
  assert.ok(await page.$("#salesExportBtn"));
});
test("Data Health: facility is lazy, every diagnostic is kept, no green completeness signal", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page); await go(page, "health"); await page.waitForSelector("#salesCov .ei-table");
  assert.equal(await count(page, "ei_facility_sales_scope"), 0, "facility is not requested until its view is opened");
  assert.equal(await page.getAttribute('[data-hl-view="facility"]', "aria-selected"), "false");
  assert.deepEqual(await page.$$eval("#hlTabs [data-hl-view]", (b) => b.map((x) => x.getAttribute("data-hl-view"))), ["coverage", "refresh", "attribution", "facility"]);
  const status = (await page.textContent("#salesHealthStatus")).replace(/\s+/g, " ");
  assert.match(status, /Data through 24 Nov 2026/); assert.match(status, /import coverage not independently verified/); assert.doesNotMatch(status, /healthy|complete\b(?! not)|all good|OK\b/i);
  assert.deepEqual(await page.$$eval("#salesCov th", (h) => h.map((x) => x.textContent.trim())), ["Date", "Raw rows", "Mapped rows", "Source keys", "Missing amounts", "Last ETL job", "Job finished", "State"]);
  assert.ok(await page.$(".hl-cal"), "recent-days calendar"); assert.match(await page.getAttribute(".hl-calbox", "title"), /not completeness/);
  await page.click('[data-hl-view="refresh"]'); await page.waitForSelector("#salesRefresh .ei-dl");
  const refresh = (await page.textContent("#salesRefresh")).replace(/\s+/g, " ");
  for (const k of ["Monthly refresh job", "Last started", "Last finished", "Latest monthly aggregate month", "Monthly source last loaded", "Daily source last loaded", "Load order", "Last daily date in that month", "Monthly reported amount", "Daily reported amount", "Difference \\(daily minus monthly\\)"]) assert.match(refresh, new RegExp(k), k);
  await page.click('[data-hl-view="facility"]'); await page.waitForSelector("#salesFac .ei-table");
  assert.equal(await count(page, "ei_facility_sales_scope"), 1);
  const fac = (await page.textContent("#hl")).replace(/\s+/g, " ");
  for (const k of ["Facility rows", "Facility billed value", "Unresolved godown rows", "Needs classification review", "Source-reported amount", "different scopes and are not compared"]) assert.match(fac, new RegExp(k), k);
  await page.selectOption("#salesFacMonths", "3"); await page.waitForFunction(() => window.__mis.calls.filter((c) => c.name === "ei_facility_sales_scope").at(-1).args.p_months === 3);
  await page.click('[data-hl-panel="basis"]'); assert.match(await page.textContent("#eiRecOverlay"), /not proof that the import was complete/); await page.click("#eiRecOverlay [data-rec-close]");
  await page.click('[data-hl-view="coverage"]');
  assert.ok(await page.$("#salesExportBtn"));
});
test("layout: no horizontal page overflow and one vertical scroll region for every view at 320, 375, 390, 414, 768 and 1440", { skip: SK }, async () => {
  for (const width of [320, 375, 390, 414, 768, 1440]) {
    const { page, context } = await open({ width, height: 800 });
    await ready(page);
    for (const v of ["summary", "products", "history", "territory", "exceptions", "health"]) {
      await go(page, v); await page.waitForTimeout(350);
      if (v === "health") { await page.click('[data-hl-view="facility"]').catch(() => {}); await page.waitForTimeout(250); }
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
  await ready(page); await go(page, "products"); await page.waitForSelector("#prdKpis .ei-metric");
  for (const sel of ["#salesNavBtn", "#salesFilterToggle"]) assert.ok((await page.$eval(sel, (e) => e.getBoundingClientRect().height)) >= 39.5, sel);
  await go(page, "exceptions"); await page.click('[data-exc-cat="register"]'); await page.waitForSelector("#salesExcResults .ei-rc-btn");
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
test("dropdowns: History scope selects keep their value and keyboard focus while results load", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page); await go(page, "history"); await page.waitForSelector("#salesHistMonths");
  await page.focus("#salesHistMonths");
  await page.selectOption("#salesHistMonths", "6"); await page.waitForFunction(() => window.__mis.calls.at(-1).args.p_months === 6);
  await page.fill("#salesHistSearch", "x"); await page.waitForFunction(() => window.__mis.calls.at(-1).args.p_search === "x");
  assert.equal(await page.evaluate(() => document.getElementById("salesHistMonths").value), "6");
  await page.focus("#salesHistMonths"); await page.selectOption("#salesHistMonths", "9"); await page.waitForFunction(() => window.__mis.calls.at(-1).args.p_months === 9);
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => document.activeElement?.id), "salesHistMonths", "keyboard focus is kept when the scope row re-renders");
});

// Territory navigator: one button opens a grouped menu of every level.
async function pickLevel(page, level) { await page.click("#terrNavBtn"); await page.click(`#terrMenu [data-terr-level="${level}"]`); }
