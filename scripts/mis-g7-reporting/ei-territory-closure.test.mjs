// Executive Intelligence R8 closure: Territory (scope controls, KPI strip, register, drill path, dialogs, complete-set rules) and the History heat map
// toolbar. Synthetic in-page Supabase only; a pass is a simulation result, not authenticated acceptance.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { launchBrowser, openDashboard, startServer, calls, setHandler } from "../mis-c1/mis-harness.mjs";

import { terrPerfKey, terrPerfCounts } from "../../public/shared/js/executive-intelligence-model.js";

// ------------------------------------------------------------------------------------------------ pure rules
test("territory performance: ahead, behind, declining and not comparable are judged against the whole scope; unresolved rows are never rated", () => {
  const row = (key, cur, ya) => ({ key, label: String(key), current: { sales_value: cur }, year_ago: ya === null ? null : { sales_value: ya }, year_ago_growth_pct: ya && ya > 0 ? ((cur - ya) / ya) * 100 : null });
  const rows = [row("a", 130, 100), row("b", 105, 100), row("c", 80, 100), row("d", 50, null), row("e", 10, 0), row(null, 5, 5), { key: "f", label: "f", current: null, year_ago: { sales_value: 10 }, year_ago_growth_pct: null }];
  assert.deepEqual(rows.map((r) => terrPerfKey(r, "year_ago", 17.6)), ["ahead", "behind", "declining", "nc", "nc", "unresolved", "nc"]);
  assert.equal(terrPerfKey(row("b", 105, 100), "year_ago", 3), "ahead", "growing at least as fast as the scope");
  assert.equal(terrPerfKey(row("b", 105, 100), "year_ago", -10), "ahead", "when the whole scope shrank every growing row is ahead");
  assert.equal(terrPerfKey(row("c", 80, 100), "year_ago", -10), "declining", "a falling row is declining even if the scope fell more");
  assert.equal(terrPerfKey(row("b", 105, 100), "year_ago", null), "nc", "unknown scope growth cannot establish ahead or behind");
  assert.equal(terrPerfKey(row("b", 100, 100), "year_ago", null), "nc");
  assert.equal(terrPerfKey(row("b", 100, 100), "year_ago", -10), "ahead", "unchanged sales meet the zero floor");
  assert.equal(terrPerfKey(row("b", 100, 100), "year_ago", 5), "behind");
  assert.equal(terrPerfKey(row("b", 95, 100), "year_ago", null), "declining", "own decline needs no scope benchmark");
  assert.deepEqual(terrPerfCounts(rows, "year_ago", 17.6), { ahead: 1, behind: 1, declining: 1, nc: 3, unresolved: 1, total: 7 });
});

const js = fs.readFileSync(new URL("../../public/shared/js/executive-mis-dashboard.js", import.meta.url), "utf8");

// ------------------------------------------------------------------------------------------------ static safeguards
test("static: every Territory request uses the existing ei_sales_territory contract; customer counts and sales are never summed in the browser", () => {
  for (const slot of ["terr", "tscope", "ttop", "tfull"]) assert.match(js, new RegExp(`\\n  ${slot}: \\(\\) => \\["ei_sales_territory", territoryArgs\\(terrScope\\(`), `${slot} reads ei_sales_territory`);
  assert.doesNotMatch(js, /\.reduce\([^)]*(purchasing_customers|mapped_customers|sales_value)/, "no client-side aggregation of customers or sales");
  assert.doesNotMatch(js, /terrBarsHtml|cmpBarsHtml/, "the duplicate comparison-bar chart is gone");
});

// ------------------------------------------------------------------------------------------------ browser
const skip = process.env.MIS_C1_SKIP_BROWSER === "1";
const chromium = skip ? null : launchBrowser();
const srv = chromium ? await startServer() : null;
const browser = chromium ? await chromium.launch() : null;
const SK = skip || !browser ? "browser unavailable" : false;
test.after(async () => { await browser?.close(); srv?.server.close(); });
const open = (o = {}) => openDashboard(browser, srv.base, { lens: "sales", noWait: true, ...o });
const norm = (t) => String(t).replace(/\s+/g, " ").trim();
const narrow = (page) => page.evaluate(() => matchMedia("(max-width: 700px)").matches);
async function go(page, id) {
  if (await narrow(page)) { await page.click("#salesNavBtn"); await page.click(`[data-sales-opt="${id}"]`); } else await page.click(`[data-sales-view="${id}"]`);
  await page.waitForFunction((v) => location.hash === `#sales/${v}`, id);
}
const ready = async (page) => { await page.waitForSelector("#salesTabs", { state: "attached" }); await page.waitForSelector("#salesSumDash .sd-sum"); };
const terrCalls = async (page) => (await calls(page, "ei_sales_territory")).map((c) => c.args);
const settled = (page) => page.waitForFunction(() => document.querySelector("#terrKpis .sd-sum-body") && document.querySelector("#salesTerrResults tbody tr, #salesTerrResults .ei-rc") && !/Loading/.test(document.querySelector("#terrKpis").textContent));

test("Territory: the scope total, the leader and the complete set are separate server requests; search and sort touch only the register", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440 });
  await ready(page); await go(page, "territory"); await settled(page);
  await page.waitForFunction(() => window.__mis.calls.filter((c) => c.name === "ei_sales_territory" && c.args.p_export === true).length >= 1);
  const all = await terrCalls(page);
  const scope = all.find((a) => a.p_group === "all"), top = all.find((a) => a.p_group === "region" && a.p_limit === 6), full = all.find((a) => a.p_group === "region" && a.p_export === true), reg = all.find((a) => a.p_group === "region" && a.p_limit === 50 && !a.p_export);
  assert.deepEqual([scope.p_limit, scope.p_export, scope.p_period], [1, false, "mtd"]);
  assert.deepEqual([top.p_sort, top.p_search, top.p_export], ["value_desc", undefined, false], "the leader is a server-ranked request that ignores the register search");
  assert.deepEqual([full.p_sort, full.p_search], ["value_desc", undefined]);
  assert.equal(reg.p_include_dimensions, true);
  assert.deepEqual([top.p_to, full.p_to, reg.p_to], ["2026-11-25", "2026-11-25", "2026-11-25"], "the as-of date the scope request resolved is pinned for every later request");
  const kpi = norm(await page.textContent("#terrKpis"));
  assert.match(kpi, /Sales value ?₹20,00,000/); assert.match(kpi, /Leading region ?Inside Kerala.*60% of sales/); assert.match(kpi, /Largest gain ?Outside Kerala.*\+₹10,000/);
  assert.match(kpi, /Purchasing customers ?6 ?of 8 mapped/, "the scope's own distinct count, not the sum of the rows (18)");
  const n0 = (await terrCalls(page)).length;
  await page.fill("#salesTerrSearch", "kerala");
  await page.waitForFunction((n) => window.__mis.calls.filter((c) => c.name === "ei_sales_territory").length > n, n0);
  await page.waitForTimeout(400);
  const added = (await terrCalls(page)).slice(n0);
  assert.ok(added.length >= 1 && added.every((a) => a.p_search === "kerala" && a.p_limit === 50 && !a.p_export), "only the register is re-requested for a search");
  await context.close();
});

test("Territory: an unverifiable complete set never produces a gain; the leader still comes from the server ranking", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440 });
  await ready(page);
  await page.evaluate(() => {
    const cur = (v) => ({ sales_value: v, absolute_sales_value: v, billed_packages: 1, actual_packages: 1, purchasing_customers: 2, mapped_customers: 3, observed_days: 10 });
    const row = (key, label, c, p, y) => ({ key, label, current: cur(c), preceding: cur(p), year_ago: cur(y), contribution_pct: Math.round((c / 3) * 10) / 10, preceding_delta: c - p, preceding_growth_pct: ((c - p) / p) * 100, year_ago_delta: c - y, year_ago_growth_pct: ((c - y) / y) * 100 });
    window.__mis.handlers.ei_sales_territory = (a) => {
      const rows = a.p_group === "all" ? [row("ALL", "All", 300, 200, 100)] : [row("1", "North", 200, 100, 50), row("2", "South", 100, 100, 50)];
      const limit = a.p_export === true;
      return { data: { anchor: "2026-11-25", group: a.p_group, total: rows.length, has_more: false, export_scope: limit ? "LIMIT_EXCEEDED" : "CURRENT_PAGE", rows: limit ? [] : rows,
        dimensions: a.p_include_dimensions ? { regions: [{ id: 1, name: "North" }, { id: 2, name: "South" }] } : undefined,
        periods: [{ key: "CURRENT", from: "2026-11-01", to: "2026-11-25", coverage_pct: { absolute_sales_attributed: 100, absolute_sales_classified: 100 } }, { key: "PRECEDING", from: "2026-10-01", to: "2026-10-25" }, { key: "YEAR_AGO", from: "2025-11-01", to: "2025-11-25" }] }, error: null };
    };
  });
  await go(page, "territory");
  await page.waitForFunction(() => /Leading region ?North/.test(document.querySelector("#terrKpis")?.textContent.replace(/\s+/g, " ") || ""));
  await page.waitForFunction(() => /Largest gain ?Not available for this scope/.test(document.querySelector("#terrKpis")?.textContent.replace(/\s+/g, " ") || ""));
  const kpi = norm(await page.textContent("#terrKpis"));
  assert.doesNotMatch(kpi, /Largest gain ?(North|South)/, "no global figure is inferred from a page");
  assert.equal((await page.$$("#salesTerrResults tbody tr")).length, 2, "the register itself still lists the server page");
  await page.click('[data-terr-panel="insights"]'); await page.waitForSelector("#eiRecOverlay:not([hidden]) #terrSide");
  assert.match(norm(await page.textContent("#terrSide")), /Not available for this scope/);
  await context.close();
});

test("Territory: default server-sorted export rejects incomplete responses", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440 });
  await ready(page); await go(page, "territory"); await settled(page);
  await page.evaluate(() => { const old = window.__mis.handlers.ei_sales_territory; window.__mis.handlers.ei_sales_territory = (a) => { if (a.p_export) return { data: { anchor: "2026-11-25", group: a.p_group, total: 2, has_more: true, export_scope: "CURRENT_PAGE", rows: [{ key: "1", label: "North" }] }, error: null }; return old(a); }; });
  let downloaded = false; page.on("download", () => { downloaded = true; });
  await page.click("#salesExportBtn");
  await page.waitForFunction(() => /did not return the complete matching set/.test(document.querySelector("#salesExportStatus")?.textContent || ""));
  assert.equal(downloaded, false);
  await context.close();
});

test("Territory: drilling names the level, keeps the selling and assigned scopes apart, and Back restores the broader scope", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440 });
  await ready(page); await go(page, "territory"); await settled(page);
  assert.match(norm(await page.textContent("#terrNavBtn")), /Assigned region/, "the current level is named"); assert.match(await page.getAttribute("#salesTerrResults [data-terr-go]", "title"), /State \/ UT/, "the next drill-down is named on the row's name button");
  await page.click("#salesFilterToggle"); await page.selectOption("#salesRegion", "1"); await page.click("#salesFilterDone");
  await page.waitForFunction(() => /Selling region: Inside Kerala/.test(document.querySelector("#salesScope").textContent));
  await settled(page);
  await page.click("#salesTerrResults tbody tr.prd-row:nth-child(2)"); await page.waitForSelector("#eiRecOverlay [data-terr-sub]");
  await page.click("#eiRecOverlay [data-terr-sub]");
  await page.waitForFunction(() => document.querySelector('[data-terr-level="state"]')?.getAttribute("aria-selected") === "true");
  const scope = norm(await page.textContent("#salesScope"));
  assert.match(scope, /Selling region: Inside Kerala/, "the selling filter is independent and survives the drill"); assert.match(scope, /Assigned region: Outside Kerala/);
  assert.match(norm(await page.textContent("#terrLevel")), /Back ?All assigned region.*Outside Kerala.*State \/ UT/);
  await page.waitForFunction(() => { const a = window.__mis.calls.filter((c) => c.name === "ei_sales_territory").at(-1).args; return a.p_group === "state" && a.p_filters.region === 2 && a.p_filters.selling_region === 1; });
  // A row the canonical lookups cannot place is never opened through a partial chain.
  await settled(page);
  const before = (await terrCalls(page)).length;
  await page.click("#salesTerrResults tbody tr.prd-row:first-child"); await page.waitForSelector("#eiRecOverlay [data-terr-sub]");
  await page.click("#eiRecOverlay [data-terr-sub]");
  await page.waitForFunction(() => /cannot be opened further/.test(document.querySelector("#salesNotice").textContent));
  assert.equal((await terrCalls(page)).length, before, "nothing is requested for a row that cannot be drilled");
  await page.click("#terrLevel [data-terr-back]");
  await page.waitForFunction(() => document.querySelector('[data-terr-level="region"]')?.getAttribute("aria-selected") === "true");
  const back = norm(await page.textContent("#salesScope"));
  assert.doesNotMatch(back, /Assigned region:/); assert.match(back, /Selling region: Inside Kerala/);
  assert.equal(await page.$("#terrLevel [data-terr-back]"), null);
  await context.close();
});

test("Territory: a growth order asks for the complete set, orders it in the browser, and the export follows the same order", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440 });
  await ready(page); await go(page, "territory"); await settled(page);
  await page.click("#salesSortBtn"); await page.check('input[name="salesSort"][value="gain_desc"]');
  await page.waitForFunction(() => window.__mis.calls.filter((c) => c.name === "ei_sales_territory").at(-1).args.p_export === true);
  const a = (await terrCalls(page)).at(-1);
  assert.deepEqual([a.p_sort, a.p_export, a.p_group], ["value_desc", true, "region"], "the server order stays value_desc; the growth order is applied to the complete set");
  await page.waitForFunction(() => document.querySelectorAll("#salesTerrResults tbody tr").length === 3);
  const names = await page.$$eval("#salesTerrResults tbody tr", (r) => r.map((x) => x.cells[0].textContent.trim().split("\n")[0].trim()));
  assert.match(names[0], /^Outside Kerala/, "the largest gain first"); assert.match(names[2], /^Unresolved region/, "unresolved rows are last");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#salesExportBtn")]);
  const csv = fs.readFileSync(await dl.path(), "utf8").split(/\r?\n/);
  const data = csv.filter((l) => /Kerala|Unresolved/.test(l) && !/^Executive|COMPLETE/.test(l)).map((l) => l.replace(/^"/, ""));
  assert.match(data[0], /^Outside Kerala/); assert.match(data[data.length - 1], /^Unresolved region/);
  await context.close();
});

for (const [width, height] of [[320, 640], [390, 844], [768, 1024], [1280, 800], [1440, 900], [1280, 560]]) {
  test(`layout ${width}x${height}: Territory has no page-wide overflow, touch-sized controls on phones and the register as the one scroller on desktop`, { skip: SK }, async () => {
    const { page, context } = await open({ width, height });
    await ready(page); await go(page, "territory"); await settled(page);
    const m = await page.evaluate(() => ({ x: document.documentElement.scrollWidth - document.documentElement.clientWidth, y: document.documentElement.scrollHeight - innerHeight,
      reg: getComputedStyle(document.querySelector("#salesTerrResults")).overflowY, btn: Math.min(...[...document.querySelectorAll("[data-terr-panel]")].map((b) => b.getBoundingClientRect().height)),
      ctl: Math.min(...[...document.querySelectorAll(".sx-ctls .sx-ctl")].map((b) => b.getBoundingClientRect().height)) }));
    assert.ok(m.x <= 1, `no horizontal page overflow (${m.x})`);
    assert.ok(m.btn >= 32, `panel buttons are at least 32px tall (${m.btn})`);
    if (width > 640 && height >= 620) { assert.ok(m.y <= 2, `the page itself does not scroll vertically (${m.y})`); assert.match(m.reg, /auto|scroll/, "the register scrolls inside its frame"); }
    if (width <= 640) assert.ok(await page.$("#salesTerrResults .ei-rc"), "flat record cards on phones");
    await context.close();
  });
}

test("Territory: one navigator button opens a grouped menu of every view and level", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440 });
  await ready(page); await go(page, "territory"); await settled(page);
  assert.match(norm(await page.textContent("#terrNavBtn")), /Customer territory.*Assigned region/);
  assert.equal(await page.getAttribute("#terrNavBtn", "aria-expanded"), "false");
  await page.click("#terrNavBtn"); await page.waitForSelector("#terrMenu:not([hidden])");
  assert.deepEqual(await page.$$eval("#terrMenu .terr-menu-h", (h) => h.map((x) => x.firstChild.textContent)), ["Customer territory", "Selling location", "Product", "Monthly"]);
  assert.equal(await page.$$eval("#terrMenu [data-terr-level]", (o) => o.length), 15, "every level of every view is in the one menu");
  await page.keyboard.press("Escape"); await page.waitForSelector("#terrMenu", { state: "hidden" });
  await pickLevel(page, "selling_region");
  await page.waitForFunction(() => window.__mis.calls.filter((c) => c.name === "ei_sales_territory").at(-1).args.p_group === "selling_region");
  assert.match(norm(await page.textContent("#terrNavBtn")), /Selling location.*Selling region/);
  await pickLevel(page, "month"); await page.waitForFunction(() => /Monthly/.test(document.querySelector("#terrNavBtn").textContent));
  await context.close();
});

test("Territory: the open-next-level button on a row and the navigator menu drill and navigate without a dialog", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440 });
  await ready(page); await go(page, "territory"); await settled(page);
  await pickLevel(page, "state");
  await page.waitForFunction(() => window.__mis.calls.filter((c) => c.name === "ei_sales_territory").at(-1).args.p_group === "state");
  await pickLevel(page, "region"); await settled(page);
  await page.click('#salesTerrResults tbody tr:nth-child(2) [data-terr-go]');
  await page.waitForFunction(() => document.querySelector('[data-terr-level="state"]')?.getAttribute("aria-selected") === "true" && document.querySelector("#terrLevel .terr-back"));
  assert.match(norm(await page.textContent("#terrLevel")), /Back ?All assigned region.*Outside Kerala/);
  await page.click("#terrNavBtn"); await page.waitForFunction(() => document.activeElement?.getAttribute("data-terr-level") === "state");
  await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector('[data-terr-level="district"]')?.getAttribute("aria-selected") === "true");
  assert.equal(await page.$("#terrLevel .terr-back"), null, "choosing a level by hand ends the drill path");
  await context.close();
});

test("Territory: performance pills count the complete set and filter the register; the Attribution button carries the coverage warning instead of a text strip", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440 });
  await ready(page); await go(page, "territory"); await settled(page);
  await page.waitForSelector("#terrPerf .terr-pill");
  const pills = norm(await page.textContent("#terrPerf"));
  assert.match(pills, /Ahead of scope ?0.*Behind scope ?1.*Declining ?0.*Not comparable ?1.*\+ 1 unresolved/);
  assert.equal(await page.$("#terrAttn"), null, "no warning strip above the register");
  assert.match(norm(await page.textContent("#terrAttrBtn")), /Attribution ?33\.15%/);
  assert.equal(await page.$eval("#terrAttrBtn", (b) => b.classList.contains("is-warn")), true);
  await page.click('[data-terr-perf="behind"]');
  await page.waitForFunction(() => document.querySelectorAll("#salesTerrResults tbody tr").length === 1);
  assert.match(norm(await page.textContent("#salesTerrResults tbody tr")), /Outside Kerala.*Behind scope/);
  assert.match(norm(await page.textContent("#salesScope")), /Performance: Behind scope/);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#salesExportBtn")]);
  const csv = fs.readFileSync(await dl.path(), "utf8");
  assert.match(csv, /Performance vs scope/); assert.match(csv, /Behind scope/); assert.doesNotMatch(csv, /Inside Kerala/, "the export follows the same filter");
  await page.click('[data-sx-clear="terr:perf"]');
  await page.waitForFunction(() => document.querySelectorAll("#salesTerrResults tbody tr").length === 3);
  await context.close();
});

test("History: in every view the table is the vertical scroller and its header stays visible", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1280, height: 800 });
  await ready(page); await go(page, "history"); await page.waitForSelector(".hx-tabs");
  for (const v of ["ledger", "ranked", "list", "grid"]) {
    await page.click(`[data-hist-view="${v}"]`);
    await page.waitForSelector(v === "grid" ? ".hx-heat" : ".hx .ei-table");
    const m = await page.evaluate(() => {
      const wrap = document.querySelector("#salesHistResults .ei-table-wrap");
      const sc = [...document.querySelectorAll("*")].filter((e) => { const s = getComputedStyle(e); return /auto|scroll/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 1 && e.clientHeight > 0; }).map((e) => e.id || String(e.className));
      return { sticky: getComputedStyle(wrap.querySelector("thead th")).position, wrapY: getComputedStyle(wrap).overflowY, sc, docY: document.documentElement.scrollHeight - innerHeight };
    });
    assert.equal(m.sticky, "sticky", `${v}: header sticks`); assert.match(m.wrapY, /auto|scroll/, `${v}: the table scrolls`);
    assert.ok(!m.sc.some((x) => /^(salesView|tabPanel)$/.test(x)), `${v}: no second vertical scroller (${m.sc.join(", ")})`); assert.ok(m.docY <= 2, `${v}: the page does not scroll`);
  }
  await context.close();
});

test("History heat map: one vertical scroller (the matrix) on desktop; the page scrolls on phones and the matrix only sideways", { skip: SK }, async () => {
  for (const [w, h] of [[1280, 800], [390, 844]]) {
    const { page, context } = await open({ width: w, height: h });
    await ready(page); await go(page, "history"); await page.waitForSelector(".hx-tabs");
    await page.click('[data-hist-view="grid"]'); await page.waitForSelector(".hx-heat");
    const m = await page.evaluate(() => {
      const scrollers = [...document.querySelectorAll("*")].filter((e) => { const s = getComputedStyle(e); return /auto|scroll/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 1 && e.clientHeight > 0; }).map((e) => e.id || e.className || e.tagName);
      return { scrollers, wrapY: getComputedStyle(document.querySelector("[data-hx-scroll]")).overflowY };
    });
    if (w > 640) { assert.ok(m.scrollers.some((x) => /hx-heat-wrap/.test(String(x))), "the matrix scrolls"); assert.ok(!m.scrollers.some((x) => /^(salesView|tabPanel)$/.test(String(x))), `no second vertical scroller (${m.scrollers.join(", ")})`); }
    else assert.ok(!m.scrollers.some((x) => /hx-heat-wrap/.test(String(x))), "no nested vertical scroller on phones");
    await context.close();
  }
});

test("History heat map: the matrix keeps its frozen name column and month headers and scrolls inside its own frame at 320px", { skip: SK }, async () => {
  const { page, context } = await open({ width: 320, height: 640 });
  await ready(page); await go(page, "history"); await page.waitForSelector(".hx-tabs");
  await page.click('[data-hist-view="grid"]'); await page.waitForSelector(".hx-heat");
  const m = await page.evaluate(() => { const w = document.querySelector("[data-hx-scroll]"); return { over: w.scrollWidth > w.clientWidth, doc: document.documentElement.scrollWidth - document.documentElement.clientWidth, hint: !document.querySelector(".hx-scroll-hint").hidden,
    info: document.querySelector("[data-hx-info]").getBoundingClientRect().width, nameW: document.querySelector(".hx-heat tbody th.hx-name").getBoundingClientRect().width, sticky: getComputedStyle(document.querySelector(".hx-heat tbody th.hx-name")).position }; });
  assert.ok(m.doc <= 1, "no page-wide scrolling"); assert.equal(m.sticky, "sticky"); assert.ok(m.nameW <= 110, `the frozen column stays narrow (${m.nameW})`); assert.ok(m.info >= 32, "the information button is touch-sized");
  if (m.over) assert.ok(m.hint, "scrollability is discoverable when the matrix overflows");
  await context.close();
});

// Territory navigator: one button opens a grouped menu of every level.
async function pickLevel(page, level) { await page.click("#terrNavBtn"); await page.click(`#terrMenu [data-terr-level="${level}"]`); }
