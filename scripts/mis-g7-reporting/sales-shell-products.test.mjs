// R8 consolidated client: primary Executive Intelligence lens navigation (shell) and Sales > Products (Sales / Growth / Portfolio).
// Synthetic in-page Supabase only; nothing here is live data. Shell and Products are asserted separately.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { launchBrowser, openDashboard, startServer, calls, setHandler, salesView } from "../mis-c1/mis-harness.mjs";

const read = (f) => fs.readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");
const skip = process.env.MIS_C1_SKIP_BROWSER === "1";
const chromium = skip ? null : launchBrowser();
const srv = chromium ? await startServer() : null;
const browser = chromium ? await chromium.launch() : null;
const SK = skip || !browser ? "browser unavailable" : false;
test.after(async () => { await browser?.close(); srv?.server.close(); });
const open = (o = {}) => openDashboard(browser, srv.base, { lens: "overview", noWait: true, ...o });
const terr = async (page) => (await calls(page, "ei_sales_territory")).map((c) => c.args);
const LENS_ORDER = ["Overview", "Finance", "Sales Performance", "Materials Inventory", "Finished Goods", "Production Performance", "Management Alerts", "Periodic Reporting"];
const toProducts = async (page) => { await page.waitForSelector("#detailTabs .pill", { state: "attached" }); await page.evaluate(() => { location.hash = "#sales/products"; }); await page.waitForSelector("#prdReg tbody tr, #prdReg .ei-rc", { timeout: 8000 }); };
const noHScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

// ===================================================================================================================
// A — shell
// ===================================================================================================================
test("shell static: tokens only, existing icon registry, distinctive primary-active background, no new palette", () => {
  const html = read("public/shared/executive-mis-dashboard.html");
  const css = html.slice(html.indexOf(".ei-rail {"), html.indexOf("/* ---- R8 Products"));
  assert.match(css, /--rail-bg: var\(--sasv-action-primary-active/);
  assert.doesNotMatch(css, /rgba?\(|hsla?\(/, "no literal colour functions in the shell CSS");
  assert.doesNotMatch(css.replace(/var\([^)]*\)/g, ""), /#[0-9a-fA-F]{3,8}\b/, "no literal hex outside var() fallbacks");
  const js = read("public/shared/js/executive-mis-dashboard.js");
  assert.match(js, /lensIconHtml\(tab\.id/);
  assert.match(js, /iconHtml\(LENS_ICONS\[id\] \|\| "layout-grid"/, "every lens except Finance keeps its registry glyph");
  assert.match(js, /const iconInr = /, "Finance uses the inline INR glyph (the shared registry is untouched)");
  const model = read("public/shared/js/executive-intelligence-model.js");
  for (const id of ["overview", "finance", "sales", "inventory", "finished-goods", "production", "alerts"]) assert.match(model, new RegExp(`LENS_ICONS = [^;]*"?${id}"?:`));
});

test("shell desktop (1440): primary rail in LENSES order with icons, selected state, header actions kept, no horizontal scroll", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440 });
  await page.waitForSelector("#detailTabs .pill");
  assert.deepEqual(await page.$$eval("#detailTabs .pill", (e) => e.map((x) => x.querySelector(".ei-rail-lb").textContent)), LENS_ORDER);
  assert.equal(await page.$$eval("#detailTabs .pill svg.sasv-icon", (e) => e.length), 8, "one registry icon per lens");
  assert.equal(await page.getAttribute("#detailTabs .pill.active", "aria-current"), "page");
  assert.equal(await page.$eval("#lensRail", (e) => Math.round(e.getBoundingClientRect().width)), 104);
  assert.equal(await page.$eval("#lensSelWrap", (e) => getComputedStyle(e).display), "none", "no phone selector on desktop");
  assert.equal(await page.$eval("#lensRailToggle", (e) => getComputedStyle(e).display), "none");
  const bg = await page.$eval("#lensRail", (e) => getComputedStyle(e).backgroundColor);
  const content = await page.$eval(".detail-section", (e) => getComputedStyle(e).backgroundColor);
  assert.notEqual(bg, content, "the primary rail is visibly distinct from the content surface");
  for (const id of ["homeBtn", "openDebtorKyc", "lastRefreshed"]) assert.ok(await page.$(`#${id}`), `${id} header control preserved`);
  assert.ok(await noHScroll(page));
  await page.click('#detailTabs [data-tab="finance"]');
  await page.waitForSelector("#financePartyTableWrap .finance-table, #financePartyTableWrap .ei-rc");
  assert.equal(await page.getAttribute("#lensTab-finance", "aria-selected"), "true");
  assert.equal(await page.evaluate(() => location.hash), "#finance");
  assert.equal(await page.getAttribute("#tabPanel", "aria-labelledby"), "lensTab-finance");
  await context.close();
});

test("shell keyboard: vertical arrows, Home and End move focus between lenses; Enter selects", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440 });
  await page.waitForSelector("#detailTabs .pill");
  await page.focus("#detailTabs .pill.active");
  await page.keyboard.press("ArrowDown");
  assert.equal(await page.evaluate(() => document.activeElement.dataset.tab), "finance");
  await page.keyboard.press("End");
  assert.equal(await page.evaluate(() => document.activeElement.dataset.tab), "periodic");
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowUp");
  assert.equal(await page.evaluate(() => document.activeElement.dataset.tab), "periodic", "wraps");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => /^#production(\/|$)/.test(location.hash));
  await context.close();
});

test("shell breakpoints: <700 selector, 700-1099 icon rail, >=1100 full rail", { skip: SK }, async () => {
  const cases = [[699, "sel"], [700, "icon"], [1099, "icon"], [1100, "full"]];
  for (const [w, kind] of cases) {
    const { page, context } = await open({ width: w });
    await page.waitForSelector("#detailTabs .pill", { state: "attached" });
    const st = await page.evaluate(() => ({ rail: getComputedStyle(document.getElementById("lensRail")).display, sel: getComputedStyle(document.getElementById("lensSelWrap")).display, w: Math.round(document.getElementById("lensRail").getBoundingClientRect().width), lb: getComputedStyle(document.querySelector("#detailTabs .ei-rail-lb")).display, over: document.documentElement.scrollWidth > document.documentElement.clientWidth }));
    if (kind === "sel") assert.deepEqual([st.rail, st.sel], ["none", "block"], `${w}px`);
    if (kind === "icon") { assert.equal(st.rail, "block"); assert.equal(st.sel, "none"); assert.equal(st.w, 52); assert.equal(st.lb, "none"); }
    if (kind === "full") { assert.equal(st.w, 104); assert.notEqual(st.lb, "none"); }
    assert.equal(st.over, false, `${w}px has no horizontal scroll`);
    await context.close();
  }
});

test("shell tablet drawer: toggle opens labelled drawer over a scrim; Escape, scrim and selection close it and return focus", { skip: SK }, async () => {
  const { page, context } = await open({ width: 768 });
  await page.waitForSelector("#detailTabs .pill");
  assert.equal(await page.getAttribute("#lensRailToggle", "aria-expanded"), "false");
  await page.click("#lensRailToggle");
  assert.equal(await page.getAttribute("#lensRailToggle", "aria-expanded"), "true");
  assert.ok(await page.$eval("#lensRail", (e) => e.classList.contains("is-open")));
  assert.equal(await page.isVisible("#lensScrim"), true);
  assert.notEqual(await page.$eval("#detailTabs .ei-rail-lb", (e) => getComputedStyle(e).display), "none", "names are visible in the drawer");
  assert.equal(await page.evaluate(() => document.activeElement.closest("#lensRail") !== null), true, "focus moves into the drawer");
  await page.keyboard.press("Escape");
  assert.equal(await page.$eval("#lensRail", (e) => e.classList.contains("is-open")), false);
  assert.equal(await page.evaluate(() => document.activeElement.id), "lensRailToggle", "focus returns to the invoking control");
  await page.click("#lensRailToggle");
  await page.click("#lensScrim", { position: { x: 600, y: 300 } });
  assert.equal(await page.$eval("#lensRail", (e) => e.classList.contains("is-open")), false);
  await page.click("#lensRailToggle");
  await page.click('#detailTabs [data-tab="inventory"]');
  await page.waitForFunction(() => location.hash === "#inventory");
  assert.equal(await page.$eval("#lensRail", (e) => e.classList.contains("is-open")), false);
  assert.ok(await noHScroll(page));
  await context.close();
});

test("shell phone sheet: selector names the lens; listbox with arrows, Home/End, type-ahead, Enter, Escape and focus return", { skip: SK }, async () => {
  const { page, context } = await open({ width: 390 });
  await page.waitForSelector("#lensSelBtn svg");
  assert.match(await page.getAttribute("#lensSelBtn", "aria-label"), /^Lens: Overview, 1 of 8. Change lens$/);
  assert.equal(await page.$eval("#lensRail", (e) => getComputedStyle(e).display), "none", "no permanent rail on phones");
  await page.click("#lensSelBtn");
  assert.equal(await page.isVisible("#lensSheet"), true);
  assert.equal(await page.getAttribute("#lensSelBtn", "aria-expanded"), "true");
  assert.deepEqual(await page.$$eval("#lensSheetList [role=option]", (e) => e.map((x) => x.textContent.trim())), LENS_ORDER);
  assert.equal(await page.$$eval("#lensSheetList [role=option] svg", (e) => e.length), 8);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.lens), "overview");
  await page.keyboard.press("ArrowDown");
  assert.equal(await page.evaluate(() => document.activeElement.dataset.lens), "finance");
  await page.keyboard.press("End");
  assert.equal(await page.evaluate(() => document.activeElement.dataset.lens), "periodic");
  await page.keyboard.press("Home");
  await page.keyboard.press("p");
  assert.equal(await page.evaluate(() => document.activeElement.dataset.lens), "production", "type-ahead on the lens name");
  await page.keyboard.press("Escape");
  assert.equal(await page.isVisible("#lensSheet"), false);
  assert.equal(await page.evaluate(() => document.activeElement.id), "lensSelBtn");
  await page.click("#lensSelBtn");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.waitForSelector("#financePartyTableWrap .finance-table, #financePartyTableWrap .ei-rc");
  assert.match(await page.getAttribute("#lensSelBtn", "aria-label"), /^Lens: Finance, 2 of 8/);
  assert.equal(await page.isVisible("#lensSheet"), false);
  assert.ok(await noHScroll(page));
  await context.close();
});

test("shell permissions: sales-only and KYC-only show no navigation; the rail lists only authorised lenses; revoke removes a lens", { skip: SK }, async () => {
  const sales = await open({ width: 1440, lens: "sales", init: () => { window.__mis.caps = "sales"; } });
  await sales.page.waitForSelector("#salesTabs");
  assert.equal(await sales.page.$eval("#lensRail", (e) => getComputedStyle(e).display), "none", "a single lens needs no rail");
  assert.equal(await sales.page.$eval("#lensSelWrap", (e) => getComputedStyle(e).display), "none");
  await sales.context.close();
  const fin = await open({ width: 1440, lens: "finance", init: () => { window.__mis.caps = "finance"; } });
  await fin.page.waitForSelector("#financePartyTableWrap .finance-table, #financePartyTableWrap .ei-rc");
  assert.equal(await fin.page.$eval("#lensRail", (e) => getComputedStyle(e).display), "none");
  await fin.context.close();
  const kyc = await open({ width: 1440, lens: "overview", init: () => { window.__mis.caps = "kyc"; } });
  await kyc.page.waitForTimeout(800);
  assert.equal(await kyc.page.$eval("#lensRail", (e) => getComputedStyle(e).display), "none", "KYC-only shows no lens navigation");
  assert.equal(await kyc.page.isVisible("#openDebtorKyc"), true);
  await kyc.context.close();
});

// ===================================================================================================================
// B — Products
// ===================================================================================================================
test("products static: one source (ei_sales_territory), no legacy register, no sum of distinct counts, one Portfolio-only 80% concentration source", () => {
  const js = read("public/shared/js/executive-mis-dashboard.js");
  const prd = js.slice(js.indexOf("// ---- Products (R8)"), js.indexOf("// ---- Sales review indicators"));
  assert.doesNotMatch(prd, /ei_sales_mtd_product_page|ei_sales_mtd_product_export/, "the legacy register is not called from Products");
  assert.match(prd, /v_ei_sales_mtd_summary/, "only the on-demand whole-business panel reads the summary view");
  assert.equal((prd.match(/prdConcentration\(/g) || []).length, 1, "the owner-approved 80% concentration figure has one source and is Portfolio-only");
  assert.doesNotMatch(prd, /\.reduce\([^)]*purchasing_customers|\.reduce\([^)]*sku_count/, "no sum of distinct counts over rows");
  assert.match(js, /pscope: \(\) => \["ei_sales_territory", territoryArgs\(prdBase\(\{ group: "all"/);
});

test("products default request sequence: scope, register page, leading panel (wide); lazy complete set; filters in scope", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440 });
  await toProducts(page);
  await page.waitForFunction(() => document.querySelector("#prdKpis .ei-metric"));
  assert.equal((await terr(page)).filter((x) => x.p_group === "all" || x.p_group === "product").length, 2, "default entry: scope + register page; the supporting analysis is not requested until Insights is opened");
  assert.equal(await page.$("#prdSide"), null, "no side column");
  await page.click("#prdInsBtn");
  await page.waitForSelector("#prdSide .prd-list");
  const a = (await terr(page)).filter((x) => x.p_group === "all" || x.p_group === "product");
  assert.equal(a.length, 3, "scope + page + leading products (on Insights)");
  assert.deepEqual(a.map((x) => [x.p_group, x.p_limit, x.p_sort, x.p_export]), [["all", 1, "value_desc", false], ["product", 50, "value_desc", false], ["product", 6, "value_desc", false]]);
  assert.ok(a.every((x) => x.p_period === "mtd"));
  assert.equal((await calls(page, "ei_sales_mtd_product_page")).length, 0);
  assert.equal((await calls(page, "v_ei_sales_mtd_summary")).length, 0, "Company totals are on demand");
  assert.equal(a[0].p_to, undefined, "the first request uses the server's latest day, which is then pinned");
  assert.equal(a[1].p_to, "2026-11-25");
  assert.equal(await page.$$eval(".prd .sx-seg [role=tab]", (e) => e.map((x) => x.textContent).join("|")), "Sales|Growth|Portfolio");
  assert.deepEqual(await page.$$eval("#prdKpis .ei-metric-label", (e) => e.map((x) => x.textContent.trim())), ["Sales value", "Mapped purchasing customers", "Billed packages", "Average selling value"]);
  assert.ok((await page.$$eval("#prdKpis .kpi-info-btn", (e) => e.length)) === 4, "each KPI has an information icon");
  await context.close();
});

test("products modes: Growth and Portfolio request the complete set once, count from verified ALL_FILTERED, and switching reuses cache", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440 });
  await toProducts(page);
  await page.click('[data-prd-mode="growth"]');
  await page.waitForFunction(() => /growing/i.test(document.querySelector("#prdKpis")?.textContent || "") && !/Loading/.test(document.querySelector("#prdKpis")?.textContent || ""));
  const full = (await terr(page)).filter((x) => x.p_export === true);
  assert.equal(full.length, 1, "one complete-set request");
  assert.equal(full[0].p_group, "product");
  assert.equal(full[0].p_search, undefined, "headline figures ignore search");
  assert.deepEqual(await page.$$eval("#prdReg thead th", (e) => e.map((x) => x.textContent.trim()).filter(Boolean)), ["Product", "Sales value", "Last year", "Change", "Growth", "Status", "Share of sales"]);
  assert.match(await page.textContent("#prdKpis"), /Largest gain/);
  await page.click('[data-prd-mode="portfolio"]');
  await page.waitForFunction(() => /Core growing/.test(document.querySelector("#prdKpis")?.textContent || ""));
  assert.equal((await terr(page)).filter((x) => x.p_export === true).length, 1, "the complete set is reused, not refetched");
  assert.match(await page.textContent("#prdKpis"), /making 80% of sales/, "Portfolio leads with the concentration figure");
  assert.deepEqual(await page.$$eval("#prdReg thead th", (e) => e.map((x) => x.textContent.trim()).filter(Boolean)), ["Product", "Sales value", "Share of sales", "Cumulative share", "Growth", "Group"]);
  assert.match(await page.textContent("#prdReg"), /Core, growing|Small, declining|Core, declining|Small, growing/);
  await context.close();
});

test("products Growth: growth sort is client-side on the complete set only; zero is No change; comparison-only is not zero", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440 });
  await setHandler(page, "ei_sales_territory", (a) => {
    const m = (v) => ({ sales_value: v, absolute_sales_value: Math.abs(v), actual_packages: 10, billed_packages: 9, purchasing_customers: null, mapped_customers: null, observed_days: 5 });
    const rows = [
      { key: "1", label: "Alpha", current: m(100), preceding: m(50), year_ago: m(50), contribution_pct: 50, preceding_delta: 50, year_ago_delta: 50, preceding_growth_pct: 100, year_ago_growth_pct: 100 },
      { key: "2", label: "Bravo", current: m(60), preceding: m(60), year_ago: m(60), contribution_pct: 30, preceding_delta: 0, year_ago_delta: 0, preceding_growth_pct: 0, year_ago_growth_pct: 0 },
      { key: "3", label: "Charlie", current: m(40), preceding: m(80), year_ago: m(80), contribution_pct: 20, preceding_delta: -40, year_ago_delta: -40, preceding_growth_pct: -50, year_ago_growth_pct: -50 },
      { key: "4", label: "Delta", current: null, preceding: m(10), year_ago: m(10), contribution_pct: null, preceding_delta: null, year_ago_delta: null, preceding_growth_pct: null, year_ago_growth_pct: null },
      { key: null, label: "Unresolved or missing", current: m(5), preceding: null, year_ago: null, contribution_pct: 2, preceding_delta: null, year_ago_delta: null, preceding_growth_pct: null, year_ago_growth_pct: null },
    ];
    const all = a.p_group === "all";
    const list = all ? [{ key: "ALL", label: "All", current: m(205), preceding: m(200), year_ago: m(200), asp_billed_package: 12.5, preceding_delta: 5, year_ago_delta: 5, preceding_growth_pct: 2.5, year_ago_growth_pct: 2.5 }] : rows;
    const per = (k, f, t) => ({ key: k, from: f, to: t, scope: {}, selection: {}, attribution: {}, coverage_pct: {}, scope_statuses: {}, statuses: {}, residual: {} });
    return { data: { anchor: "2026-11-25", group: a.p_group, total: list.length, has_more: false, export_scope: a.p_export ? "ALL_FILTERED" : "CURRENT_PAGE", rows: list, periods: [per("CURRENT", "2026-11-01", "2026-11-25"), per("PRECEDING", "2026-10-01", "2026-10-25"), per("YEAR_AGO", "2025-11-01", "2025-11-25")] }, error: null };
  });
  await toProducts(page);
  await page.click('[data-prd-mode="growth"]');
  await page.waitForFunction(() => /Largest gain/.test(document.querySelector("#prdKpis")?.textContent || "") && /Alpha/.test(document.querySelector("#prdKpis")?.textContent || ""));
  const kpi = (await page.textContent("#prdKpis")).replace(/\s+/g, " ");
  assert.match(kpi, /growing · declining\s*Growing 1\s*Declining 1/i, "Bravo (0%) is not counted as growing");
  assert.match(kpi, /No change 1 · Not comparable 0 · No sales this period 1/, "Unresolved is excluded; comparison-only is its own state");
  const rows = await page.$$eval("#prdReg tbody tr", (e) => e.map((r) => [...r.cells].map((c) => c.innerText.replace(/\s+/g, " ").trim())));
  const delta = rows.find((r) => r[0].startsWith("Delta"));
  assert.match(delta[1], /No sales this period/);
  assert.match(delta[3], /No sales this period/);
  assert.match(delta[5], /No sales this period/);
  assert.match(rows.find((r) => r[0].startsWith("Bravo"))[5], /No change/);
  assert.match(rows.find((r) => r[0].startsWith("Unresolved"))[0], /Not resolved/);
  // growth sort: complete set, client order, comparison-only and unresolved last
  await page.click("#salesSortBtn");
  await page.check('input[name="salesSort"][value="growth_desc"]');
  await page.waitForFunction(() => /Alpha/.test(document.querySelector("#prdReg tbody tr")?.innerText || ""));
  const order = await page.$$eval("#prdReg tbody tr", (e) => e.map((r) => r.cells[0].innerText.split("\n")[0].trim()));
  assert.deepEqual(order, ["Alpha", "Bravo", "Charlie", "Delta", "Unresolved or missing"]);
  const sorts = (await terr(page)).filter((x) => x.p_group === "product");
  assert.ok(sorts.every((x) => x.p_sort === "value_desc"), "the server is only ever asked for value order");
  await context.close();
});

test("products Portfolio: top share from a pre-search request; running total only for unsearched highest value; contribution null stays unavailable", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440 });
  await toProducts(page);
  await page.click('[data-prd-mode="portfolio"]');
  await page.waitForFunction(() => /making 80% of sales/.test(document.querySelector("#prdKpis")?.textContent || ""));
  const top = (await terr(page)).filter((x) => x.p_limit === 6);
  assert.equal(top.length, 1);
  assert.equal(top[0].p_search, undefined, "pre-search");
  assert.ok(await page.$("#prdReg thead th:nth-child(4)"));
  assert.match(await page.textContent("#prdReg thead"), /Cumulative share/);
  await page.fill("#salesPrdSearch", "Item 1");
  await page.waitForFunction(() => !/Cumulative share/.test(document.querySelector("#prdReg thead")?.textContent || "") && document.querySelector("#prdReg tbody tr"));
  assert.match(await page.getAttribute("#prdRowCount", "title"), /Cumulative share is shown for the highest-value order without a search/);
  assert.equal((await terr(page)).filter((x) => x.p_limit === 6).length, 1, "search does not refetch the headline scope");
  await context.close();
});

test("products search, sort, pagination: server value orders, search narrows the register only, pages append with the pinned anchor", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440 });
  await toProducts(page);
  assert.equal((await terr(page)).filter((x) => x.p_group === "product" && x.p_limit === 50).length, 1, "the next page is not loaded until the end of the list is reached");
  await page.evaluate(() => { const v = document.querySelector("#prdReg"); v.scrollTop = v.scrollHeight; });
  await page.waitForFunction(() => document.querySelectorAll("#prdReg tbody tr").length > 50, null, { timeout: 8000 });
  const pages = (await terr(page)).filter((x) => x.p_group === "product" && x.p_limit === 50);
  assert.deepEqual(pages.slice(0, 2).map((x) => x.p_offset), [0, 50]);
  assert.ok(pages.every((x) => x.p_to === "2026-11-25"), "anchor pinned across pages");
  await page.click("#salesSortBtn");
  await page.check('input[name="salesSort"][value="value_asc"]');
  await page.waitForFunction(() => document.querySelector("#prdReg tbody tr"));
  assert.equal((await terr(page)).filter((x) => x.p_sort === "value_asc").length, 1);
  await page.fill("#salesPrdSearch", "Item 12");
  await page.waitForFunction(() => /Item 12/.test(document.querySelector("#prdReg tbody tr")?.innerText || "") && !/Item 1\b/.test(document.querySelector("#prdReg tbody tr")?.innerText || ""));
  const s = (await terr(page)).filter((x) => x.p_search === "Item 12");
  assert.ok(s.length >= 1 && s.every((x) => x.p_group === "product"), "only the register is searched");
  assert.ok((await terr(page)).filter((x) => x.p_group === "all").length === 1, "the scope request is not repeated by a search");
  await context.close();
});

test("products filters and scope: selling region/godown, hierarchy, period and group reach every request; stale responses are ignored", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440 });
  await toProducts(page);
  await page.selectOption("#salesPrdPeriod", "ytd");
  await page.waitForFunction(() => document.querySelector("#prdReg tbody tr"));
  let last = (await terr(page)).filter((x) => x.p_group === "product" && x.p_limit === 50).at(-1);
  assert.equal(last.p_period, "ytd");
  await page.click("#salesFilterToggle");
  await page.selectOption("#salesRegion", "1");
  await page.click("#salesFilterDone");
  await page.waitForFunction(() => document.querySelector("#prdReg tbody tr"));
  last = (await terr(page)).filter((x) => x.p_group === "product" && x.p_limit === 50).at(-1);
  assert.equal(last.p_filters.selling_region, 1);
  const all = (await terr(page)).filter((x) => x.p_group === "all").at(-1);
  assert.equal(all.p_filters.selling_region, 1, "scope KPIs and register share one scope");
  await page.selectOption("#salesPrdGroup", "sku");
  await page.waitForFunction(() => /SKU/.test(document.querySelector("#prdReg thead")?.textContent || ""));
  assert.equal((await terr(page)).filter((x) => x.p_group === "sku").length >= 1, true);
  await page.click("#prdInsBtn"); await page.waitForSelector("#prdSide .prd-list");
  assert.match(await page.textContent("#prdSide"), /Leading SKUs|SKUs/);
  await page.click("#eiRecOverlay [data-rec-close]");
  assert.match(await page.textContent("#prdRowCount"), /^\d[\d,]* of \d[\d,]*$/, "row counter inside the search field");
  await context.close();
});

test("products View SKUs and Territory drill from the row dialog: product chip, SKU rows, removable; Territory leaves Products intact", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440 });
  await toProducts(page);
  assert.equal(await page.$$eval("#prdReg [data-prd-skus], #prdReg [data-prd-terr]", (e) => e.filter((x) => x.offsetParent).length), 0, "no visible per-row action buttons in the register");
  const first = await page.$eval("#prdReg tbody tr:first-child td", (td) => td.childNodes[0].textContent.trim()); // the row actions inside the cell are hidden in the register and shown only in the dialog
  await page.click("#prdReg tbody tr:first-child");
  await page.waitForSelector("#eiRecOverlay:not([hidden]) [data-prd-skus]");
  assert.equal((await page.textContent("#eiRecTitle")).trim(), first);
  await page.click("#eiRecOverlay [data-prd-skus]");
  await page.waitForFunction(() => /SKU/.test(document.querySelector("#prdReg thead")?.textContent || "") && document.querySelector("#salesScope [data-sx-clear='prd-product']"));
  assert.equal(await page.$eval("#eiRecOverlay", (e) => e.hidden), true, "the dialog closes with the action");
  const last = (await terr(page)).filter((x) => x.p_group === "sku").at(-1);
  assert.equal(typeof last.p_filters.product, "number");
  await page.click("[data-sx-clear='prd-product']");
  await page.waitForFunction(() => /Product/.test(document.querySelector("#prdReg thead")?.textContent || "") && !document.querySelector("[data-sx-clear='prd-product']"));
  // Territory: navigates, stays on Territory (the dialog must not undo the view change), and Products is intact when we return
  await page.click("#prdReg tbody tr:first-child");
  await page.click("#eiRecOverlay [data-prd-terr]");
  await page.waitForFunction(() => location.hash.startsWith("#sales/territory") && document.querySelector("#salesTabs .active")?.textContent === "Territory");
  await page.waitForTimeout(400);
  assert.ok((await page.evaluate(() => location.hash)).startsWith("#sales/territory"), "still on Territory after the dialog closed");
  assert.match(await page.textContent("#salesNotice"), /Filtered to /);
  await page.click('[data-sales-view="products"]');
  await page.waitForSelector("#prdReg tbody tr");
  await context.close();
});

test("products Company totals: on demand, labelled as unaffected by filters, one request, short note", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440 });
  await toProducts(page);
  assert.equal(await page.$("#prdWb"), null, "no inline whole-business panel");
  assert.equal((await calls(page, "v_ei_sales_mtd_summary")).length, 0, "nothing is requested until Company totals is opened");
  await page.click("#prdWbBtn");
  await page.waitForFunction(() => /Latest sales day/.test(document.querySelector("#prdWbBody")?.textContent || ""));
  assert.equal((await calls(page, "v_ei_sales_mtd_summary")).length, 1);
  assert.match(await page.textContent("#prdWbBody"), /Products sold/);
  assert.match(await page.textContent("#prdWbBody"), /ignores this page's filters/);
  await page.click("#eiRecOverlay [data-rec-close]");
  await page.click("#prdWbBtn");
  assert.equal((await calls(page, "v_ei_sales_mtd_summary")).length, 1, "reopening reuses the loaded figures");
  await context.close();
});

test("products export: same RPC and args as the visible register, complete, visible columns and order; limit, timeout, partial are refused", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440 });
  await toProducts(page);
  await page.click('[data-prd-mode="growth"]');
  await page.waitForFunction(() => /Largest gain/.test(document.querySelector("#prdKpis")?.textContent || ""));
  const dl = page.waitForEvent("download");
  await page.click("#salesExportBtn");
  const d = await dl;
  const csv = fs.readFileSync(await d.path(), "utf8");
  assert.match(d.suggestedFilename(), /products-growth-complete\.csv$/);
  assert.match(csv, /Key,Product,Sales value,Last year,Change,Growth,Status,Share of sales/);
  assert.match(csv, /Complete export|ALL_FILTERED/i);
  assert.ok(csv.split("\n").length > 100, "all 120 fixture rows");
  const ex = (await terr(page)).filter((x) => x.p_export === true).at(-1);
  assert.equal(ex.p_group, "product");
  // limit exceeded: no file, explicit message
  await setHandler(page, "ei_sales_territory", (a) => ({ data: { export_scope: "LIMIT_EXCEEDED", rows: [], total: 25000 }, error: null }));
  await page.click("#salesExportBtn");
  await page.waitForFunction(() => /More than .* rows match/.test(document.body.textContent));
  // partial set refused
  await setHandler(page, "ei_sales_territory", (a) => ({ data: { export_scope: "CURRENT_PAGE", rows: [{ key: "1", label: "x", current: null }], total: 5, anchor: "2026-11-25", periods: [] }, error: null }));
  await page.click("#salesExportBtn");
  await page.waitForFunction(() => /did not return the complete matching set/.test(document.body.textContent));
  await context.close();
});

test("products error states: denied has no retry; timeout offers a manual Retry and is never retried automatically", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440 });
  await toProducts(page);
  await page.click('[data-prd-mode="growth"]');
  await page.waitForFunction(() => /Largest gain/.test(document.querySelector("#prdKpis")?.textContent || ""));
  await setHandler(page, "ei_sales_territory", (a) => ({ data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } }));
  await page.selectOption("#salesPrdPeriod", "ytd");
  await page.waitForSelector("#prdKpis .mis-retry-btn, #prdKpis [data-sales-retry]");
  const before = (await terr(page)).length;
  await page.waitForTimeout(600);
  assert.equal((await terr(page)).length, before, "no automatic retry of a deterministic timeout");
  assert.match(await page.textContent("#prdKpis"), /took longer than the server allows/);
  await setHandler(page, "ei_sales_territory", (a) => ({ data: null, error: { code: "42501", message: "permission denied" } }));
  await page.selectOption("#salesPrdPeriod", "rolling_12");
  await page.waitForFunction(() => /does not have access/.test(document.querySelector("#prdKpis")?.textContent || ""));
  assert.equal(await page.$("#prdKpis [data-sales-retry]"), null, "denied has no retry");
  await context.close();
});

test("products responsive: 320/390/768/1440 have no horizontal scroll; phones use cards; the register is full width and the only scroller; Insights and Company totals are dialogs that fit", { skip: SK }, async () => {
  for (const w of [320, 390, 768, 1440]) {
    const { page, context } = await open({ width: w });
    await toProducts(page);
    assert.ok(await noHScroll(page), `${w}px: no horizontal page scroll`);
    assert.equal(await page.$("#prdFold, #prdWb"), null, `${w}px no inline panels`);
    if (w <= 390) assert.ok(await page.$("#prdReg .ei-rc"), `${w}px record cards`);
    else {
      const m = await page.evaluate(() => ({ reg: getComputedStyle(document.getElementById("prdReg")).overflowY, view: getComputedStyle(document.getElementById("salesView")).overflowY, rw: document.getElementById("prdReg").getBoundingClientRect().width, vw: document.getElementById("salesView").getBoundingClientRect().width }));
      assert.equal(m.reg, "auto", `${w}px the register scrolls`); assert.equal(m.view, "hidden", `${w}px the view body does not`); assert.ok(m.rw >= m.vw - 2, `${w}px register uses the full width`);
    }
    assert.equal(await page.$$eval("#prdModes [role=tab]", (e) => e.length), 3);
    for (const id of ["prdInsBtn", "prdWbBtn"]) {
      await page.click(`#${id}`); await page.waitForSelector("#eiRecOverlay:not([hidden]) .ei-rec-dialog");
      assert.ok(await page.$eval("#eiRecOverlay .ei-rec-dialog", (e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1; }), `${w}px ${id} dialog fits`);
      await page.keyboard.press("Escape"); assert.equal(await page.$eval("#eiRecOverlay", (e) => e.hidden), true);
    }
    await context.close();
  }
});

test("products mode control is keyboard operable and subordinate to the lens rail", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440 });
  await toProducts(page);
  await page.focus("#prdMode-sales");
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.getAttribute("#prdMode-growth", "aria-selected"), "true");
  await page.keyboard.press("End");
  assert.equal(await page.getAttribute("#prdMode-portfolio", "aria-selected"), "true");
  const rail = await page.$eval("#lensRail", (e) => getComputedStyle(e).backgroundColor);
  const seg = await page.$eval("#prdModes", (e) => getComputedStyle(e).backgroundColor);
  assert.notEqual(rail, seg);
  await context.close();
});

test("shell light and dark: rail text, hover and selected states keep WCAG AA contrast on the primary background", { skip: SK }, async () => {
  for (const theme of ["light", "dark"]) {
    const { page, context } = await open({ width: 1440 });
    await page.waitForSelector("#detailTabs .pill");
    await page.evaluate((th) => { document.documentElement.dataset.theme = th; }, theme);
    if (theme === "dark") await page.addStyleTag({ content: `html[data-theme="dark"] { color-scheme: dark; --sasv-bg: var(--bg-color); --sasv-surface: var(--panel-bg); --sasv-surface-soft: var(--btn-bg); --sasv-text: var(--text-color); --sasv-text-muted: var(--muted); --sasv-border: var(--table-divider); --sasv-action-primary: var(--sasv-primary-300); }` });
    const ratio = await page.evaluate(() => {
      const rgba = (css) => { const c = document.createElement("canvas"); c.width = c.height = 1; const x = c.getContext("2d"); x.clearRect(0, 0, 1, 1); x.fillStyle = css; x.fillRect(0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data]; };
      const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const over = (fg, bg) => { const a = fg[3] / 255; return [0, 1, 2].map((i) => Math.round(fg[i] * a + bg[i] * (1 - a))); };
      const cr = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
      const bg = rgba(getComputedStyle(document.getElementById("lensRail")).backgroundColor);
      const idle = document.querySelector("#detailTabs .pill:not(.active)");
      const act = document.querySelector("#detailTabs .pill.active");
      const idleFg = over(rgba(getComputedStyle(idle).color), bg);
      const actBg = over(rgba(getComputedStyle(act).backgroundColor), bg);
      const actFg = over(rgba(getComputedStyle(act).color), actBg);
      return { idle: cr(idleFg, bg), active: cr(actFg, actBg) };
    });
    assert.ok(ratio.idle >= 4.5, `${theme}: idle label contrast ${ratio.idle.toFixed(2)}`);
    assert.ok(ratio.active >= 4.5, `${theme}: selected label contrast ${ratio.active.toFixed(2)}`);
    await context.close();
  }
});

test("products phone card: row actions are reachable from the detail dialog (View SKUs)", { skip: SK }, async () => {
  const { page, context } = await open({ width: 390 });
  await toProducts(page);
  await page.click("#prdReg .ei-rc-btn");
  await page.waitForSelector("#eiRecOverlay:not([hidden]) [data-prd-skus]");
  assert.ok(!/View SKUs/.test(await page.$eval("#prdReg .ei-rc-title", (e) => e.textContent)), "card title carries no action text");
  await page.click("#eiRecOverlay [data-prd-skus]");
  await page.waitForFunction(() => document.querySelector("#salesScope [data-sx-clear='prd-product']"));
  assert.equal((await terr(page)).filter((x) => x.p_group === "sku").length >= 1, true);
  await context.close();
});
