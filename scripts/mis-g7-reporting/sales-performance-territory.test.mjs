// Sales Performance R8 complete client: Summary matched periods, Products filters/sort/export, Exceptions filters and counts, Data Health
// attribution coverage, error and boundary states, plus the Finance ageing-basis clarification. Synthetic in-page Supabase only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { territoryFilters, territoryArgs, assignedOptions, reconcileAssigned, residualState, exportCompleteScopeLine, classifyApiError, TERRITORY_GROUPS, ATTRIBUTION_STATUS_LABELS } from "../../public/shared/js/executive-intelligence-model.js";
import { launchBrowser, openDashboard, startServer, calls, setHandler } from "../mis-c1/mis-harness.mjs";

// ------------------------------------------------------------------------------------------------ pure rules
test("territory request: only positive integer ids, unused keys omitted, custom window needs both dates", () => {
  assert.deepEqual(territoryFilters({ assigned: { region: "1", state: "", area: "x", debtor_type: "0" }, sellingRegion: "2", hier: { category: "5" }, activeOnly: true }), { region: 1, selling_region: 2, category: 5, active_only: true });
  assert.deepEqual(territoryFilters({}), {});
  assert.equal(territoryArgs({ period: "custom", from: "2026-11-01" }), null);
  assert.equal(territoryArgs({ period: "custom", from: "2026-11-10", to: "2026-11-01" }), null);
  assert.deepEqual(territoryArgs({ period: "custom", from: "2026-11-01", to: "2026-11-10", anchor: "2026-11-25" }), { p_group: "region", p_period: "custom", p_filters: {}, p_sort: "value_desc", p_limit: 50, p_offset: 0, p_export: false, p_include_dimensions: false, p_from: "2026-11-01", p_to: "2026-11-10" });
  const a = territoryArgs({ group: "status", period: "ytd", anchor: "2026-11-25", search: "x", exportAll: true, dimensions: true });
  assert.deepEqual([a.p_to, a.p_search, a.p_export, a.p_include_dimensions, "p_from" in a], ["2026-11-25", "x", true, true, false]);
  assert.ok(TERRITORY_GROUPS.every((g) => /^[a-z_]+$/.test(g.value)));
  assert.ok(!TERRITORY_GROUPS.some((g) => ["status", "all"].includes(g.value)), "status and all are internal groupings");
});
test("assigned cascade: Region > Godown > State > District (needs State, narrowed by Godown edges) > Area; Debtor type independent", () => {
  const dims = { regions: [{ id: 1 }, { id: 2 }], godowns: [{ id: 10, region_id: 1 }, { id: 20, region_id: 2 }], states: [{ id: 1, region_id: 1 }, { id: 28, region_id: 2 }],
    districts: [{ id: 20, state_id: 1 }, { id: 22, state_id: 1 }, { id: 21, state_id: 28 }], areas: [{ id: 30, district_id: 20 }], debtor_types: [{ id: 40 }], godown_districts: [{ godown_id: 10, district_id: 20 }] };
  const ids = (k, sel) => assignedOptions(dims, { region: "", assigned_godown: "", state: "", district: "", area: "", debtor_type: "", ...sel }, k).map((r) => r.id);
  assert.deepEqual(ids("assigned_godown", { region: "1" }), [10]); assert.deepEqual(ids("state", { region: "2" }), [28]);
  assert.deepEqual(ids("district", {}), [], "no District until a State is chosen");
  assert.deepEqual(ids("district", { state: "1" }), [20, 22]); assert.deepEqual(ids("district", { state: "1", assigned_godown: "10" }), [20]);
  assert.deepEqual(ids("area", { district: "20" }), [30]); assert.deepEqual(ids("debtor_type", { region: "1" }), [40]);
  assert.deepEqual(reconcileAssigned(dims, { region: "1", assigned_godown: "10", state: "1", district: "20", area: "30", debtor_type: "40" }, "state").sel, { region: "1", assigned_godown: "10", state: "1", district: "", area: "", debtor_type: "40" });
  assert.deepEqual(reconcileAssigned(dims, { region: "2", assigned_godown: "10", state: "", district: "", area: "", debtor_type: "" }).cleared, ["assigned_godown"], "a stale child is dropped");
});
test("residual states, error classes and the export context line never turn unknown into zero or truncate silently", () => {
  assert.deepEqual([0, "0", null, undefined, 12.5, -3].map(residualState), ["reconciled", "reconciled", "unknown", "unknown", "residual", "residual"]);
  assert.equal(classifyApiError({ code: "57014" }), "timeout"); assert.equal(classifyApiError({ code: "42501" }), "denied"); assert.equal(classifyApiError({ code: "22023" }), "invalid");
  assert.ok(ATTRIBUTION_STATUS_LABELS.IDENTITY_UNMAPPED);
  assert.match(exportCompleteScopeLine({ title: "t", rows: 2, total: 2, exportScope: "ALL_FILTERED", anchor: "2026-11-25", period: "mtd", group: "region", sort: "value_desc" }), /COMPLETE FILTERED EXPORT: 2 rows of 2 matching; scope ALL_FILTERED; row cap 20000 \| anchor 2026-11-25 \| period mtd \| group region \| order value_desc \| filters: none/);
});
test("static: Territory and Finance ageing basis are presentation only; ageing arguments and calculations are untouched", () => {
  const js = fs.readFileSync(new URL("../../public/shared/js/executive-mis-dashboard.js", import.meta.url), "utf8");
  assert.match(js, /const ageArgs = \(\) => \(\{ p_as_of: AGE\.asOf \|\| null, p_basis: "bill_date", p_bounds: AGE\.bounds, p_age_min: AGE\.min, p_age_max: AGE\.max \}\);/);
  assert.match(js, /Ageing basis: Bill date/); assert.match(js, /not from the payment due date/);
  assert.doesNotMatch(js, /due_date|p_basis: "due/i, "no due-date ageing selector");
  assert.doesNotMatch(js, /\.reduce\([^)]*sales_value/, "no client-side financial aggregation of Territory values");
});

// ------------------------------------------------------------------------------------------------ browser
const skip = process.env.MIS_C1_SKIP_BROWSER === "1";
const chromium = skip ? null : launchBrowser();
const srv = chromium ? await startServer() : null;
const browser = chromium ? await chromium.launch() : null;
const SK = skip || !browser ? "browser unavailable" : false;
test.after(async () => { await browser?.close(); srv?.server.close(); });
const open = (o = {}) => openDashboard(browser, srv.base, { lens: "sales", noWait: true, ...o });
const last = async (page, name) => (await calls(page, name)).at(-1)?.args;
const narrow = (page) => page.evaluate(() => matchMedia("(max-width: 700px)").matches);
async function go(page, id) {
  if (await narrow(page)) { await page.click("#salesNavBtn"); await page.click(`[data-sales-opt="${id}"]`); } else await page.click(`[data-sales-view="${id}"]`);
  await page.waitForFunction((v) => location.hash === `#sales/${v}`, id);
}
const ready = async (page) => { await page.waitForSelector("#salesTabs", { state: "attached" }); await page.waitForSelector("#salesCmp .ei-metric"); };
const norm = (t) => t.replace(/\s+/g, " ").trim();
const terrData = (over = {}) => ({ data: { anchor: "2026-11-25", group: "region", total: 1, has_more: false, export_scope: "CURRENT_PAGE", rows: [], periods: [], ...over }, error: null });

test("Summary: matched periods and contribution come from ei_sales_territory (group all / selling_region); the period switch refetches", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 }); await ready(page);
  await page.waitForSelector("#salesMatched tbody tr"); await page.waitForSelector("#salesContrib tbody tr");
  await page.waitForSelector("#salesLb .sx-lb-row"); // the ranking request (group product, MTD) is the Rankings section, not a matched-period request
  const a = (await calls(page, "ei_sales_territory")).filter((c) => c.args.p_group !== "product").at(-1)?.args;
  const all = (await calls(page, "ei_sales_territory")).filter((c) => c.args.p_group !== "product").map((c) => [c.args.p_group, c.args.p_period, c.args.p_limit]);
  assert.deepEqual(all.sort(), [["all", "ytd", 1], ["selling_region", "ytd", 10]].sort());
  const rows = await page.$$eval("#salesMatched tbody tr", (r) => r.map((x) => [...x.cells].map((c) => c.textContent.replace(/\s+/g, " ").trim())));
  assert.match(rows[0][0], /Current/); assert.match(rows[0][1], /₹2,00,000\.00/); assert.equal(rows[0][2], "—");
  assert.match(rows[1][2], /\+90\.5%.*Change ₹95,000\.00/); assert.match(rows[2][2], /\+33\.3%/);
  assert.match(norm(await page.textContent("#salesMatched")), /33\.15% classified/);
  assert.match(norm(await page.textContent("#salesContrib")), /Inside Kerala.*75%.*Outside Kerala.*25%/);
  assert.equal(await page.$$eval("#salesCmp .ei-metric", (m) => m.length), 3, "the accepted comparison cards are kept");
  await page.selectOption("#salesSumPeriod", "mtd");
  await page.waitForFunction(() => window.__mis.calls.filter((c) => c.name === "ei_sales_territory" && c.args.p_period === "mtd" && c.args.p_group !== "product").length === 2);
  assert.deepEqual(Object.keys((await calls(page, "ei_sales_territory")).filter((c) => c.args.p_group !== "product").at(-1).args).sort(), ["p_export", "p_filters", "p_group", "p_include_dimensions", "p_limit", "p_offset", "p_period", "p_sort"]);
});

test("Products: server filters, sort and pagination; position cards are not reloaded by a filter", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 }); await ready(page); await go(page, "products");
  await page.waitForSelector(".sales-table tbody tr");
  const sums = () => page.evaluate(() => window.__mis.calls.filter((c) => c.name === "v_ei_sales_mtd_summary").length);
  assert.equal(await sums(), 1);
  await page.click("#salesFilterToggle"); await page.selectOption("#salesRegion", "1"); await page.selectOption("#salesHier-category", "1"); await page.check("#salesActive");
  await page.fill("#salesAnchor", "2026-11-20"); await page.dispatchEvent("#salesAnchor", "change"); await page.click("#salesFilterDone");
  await page.waitForFunction(() => { const a = window.__mis.calls.filter((c) => c.name === "ei_sales_mtd_product_page").at(-1).args; return a.p_region === 1 && a.p_category === 1 && a.p_active_only === true && a.p_anchor === "2026-11-20"; });
  assert.equal(await sums(), 1, "only the product page is refetched");
  assert.match(await page.textContent("#salesScope"), /Month to date · as of 20 Nov 2026/);
  await page.click("#salesSortBtn"); await page.check('input[name="salesSort"][value="name"]');
  await page.waitForFunction(() => window.__mis.calls.filter((c) => c.name === "ei_sales_mtd_product_page").at(-1).args.p_sort === "name");
  assert.deepEqual((await page.$$eval('input[name="salesSort"]', (i) => i.map((x) => x.value))), ["value_desc", "value_asc", "name"]);
  await page.fill("#salesProductsSearch, #salesSearch", "x").catch(() => {});
  // infinite scroll continues with the same filters and sort
  const n0 = (await calls(page, "ei_sales_mtd_product_page")).length;
  await page.evaluate(() => { const w = document.querySelector("#salesProductTableWrap"); w.scrollTop = w.scrollHeight; });
  await page.waitForFunction((n) => window.__mis.calls.filter((c) => c.name === "ei_sales_mtd_product_page").length > n, n0);
  const more = await last(page, "ei_sales_mtd_product_page");
  assert.deepEqual([more.p_region, more.p_sort, more.p_offset > 0], [1, "name", true]);
  // chip removal restores the unfiltered product page
  await page.click('[data-sx-clear="all"]');
  await page.waitForFunction(() => { const a = window.__mis.calls.filter((c) => c.name === "ei_sales_mtd_product_page").at(-1).args; return a.p_region === null && a.p_active_only === false && a.p_offset === 0; });
});

test("Exceptions: eligibility and activity filters, counts under the filters, aggregate attribution exceptions, complete export", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 }); await ready(page); await go(page, "exceptions");
  await page.waitForSelector("#salesExcResults tbody tr"); await page.waitForSelector("#salesExcStatus tbody tr");
  const counts = norm(await page.textContent("#salesExcResults .sx-counts"));
  assert.match(counts, /EligibilityListed now 2Inactive now 1Activity.*Sales offset by returns 1/);
  const st = norm(await page.textContent("#salesExcStatus"));
  assert.match(st, /KYC incomplete/); assert.match(st, /Classification missing/); assert.match(st, /Customer not mapped/); assert.doesNotMatch(st, /Classified/, "only unresolved partitions are listed as exceptions");
  { const st0 = (await calls(page, "ei_sales_territory")).filter((c) => c.args.p_group === "status").at(-1).args; assert.deepEqual([st0.p_group, st0.p_period], ["status", "mtd"]); }
  await page.click("#salesFilterToggle"); await page.selectOption("#salesExcElig", "CURRENT_ELIGIBLE"); await page.selectOption("#salesExcAct", "NET_RETURNS");
  await page.waitForFunction(() => { const a = window.__mis.calls.filter((c) => c.name === "ei_sales_exceptions" && c.args.p_limit !== 1).at(-1).args; return a.p_eligibility === "CURRENT_ELIGIBLE" && a.p_activity === "NET_RETURNS"; });
  await page.click("#salesFilterDone");
  assert.match(await page.textContent("#salesScope"), /Eligibility: Listed now/); assert.match(await page.textContent("#salesScope"), /Activity: Net returns/);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#salesExportBtn")]);
  const csv = fs.readFileSync(await dl.path(), "utf8");
  const e = (await calls(page, "ei_sales_exceptions")).filter((c) => c.args.p_limit !== 1).at(-1).args;
  assert.deepEqual([e.p_export, e.p_eligibility, e.p_activity], [true, "CURRENT_ELIGIBLE", "NET_RETURNS"]);
  assert.match(csv, /COMPLETE FILTERED EXPORT: 3 rows.*filters: Eligibility: Listed now; Activity: Net returns/);
  await page.click('[data-sx-clear="exc:activity"]');
  await page.waitForFunction(() => window.__mis.calls.filter((c) => c.name === "ei_sales_exceptions" && c.args.p_limit !== 1).at(-1).args.p_activity === null);
});

test("Data Health: partial attribution, undefined coverage and unknown residuals are shown as they are; period selector; facility scope note", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 }); await ready(page); await go(page, "health");
  await page.waitForSelector("#salesAttr .ei-dl");
  const full = norm(await page.textContent("#salesAttr"));
  assert.match(full, /Absolute sales classified ?33\.15%/); assert.match(full, /Reconciled exactly \(residual 0\)/);
  assert.match(full, /eligible product scope.*different scopes/); assert.match(full, /Historical customer attribution is still being completed/);
  assert.deepEqual([(await last(page, "ei_sales_territory")).p_group, (await last(page, "ei_sales_territory")).p_period, (await last(page, "ei_sales_territory")).p_filters], ["status", "mtd", {}]);
  await page.evaluate(() => {
    const orig = window.__mis.handlers.ei_sales_territory || null;
    window.__mis.partial = (a) => ({ data: { anchor: "2026-11-25", group: "status", total: 0, has_more: false, export_scope: "CURRENT_PAGE", rows: [], periods: [{ key: "CURRENT", from: "2026-04-01", to: "2026-11-25",
      scope: { sales_value: 1000, parent_rows: 0, attributed_parent_rows: null }, attribution: { customer_entries: 0 }, coverage_pct: { parents_attributed: null, source_ledgers_mapped: 12.5, absolute_sales_attributed: null, absolute_sales_mapped: 0, absolute_sales_classified: null },
      scope_statuses: { IDENTITY_UNMAPPED: { customer_entries: 4, sales_value: -200 } }, residual: { sales_value: 150.5, actual_packages: null, billed_packages: 0, absolute_sales_value: -12 } }] }, error: null });
    window.__mis.handlers.ei_sales_territory = window.__mis.partial;
  });
  await page.selectOption("#salesAttrPeriod", "ytd");
  await page.waitForFunction(() => /Undefined/.test(document.querySelector("#salesAttr")?.textContent || ""));
  const p = norm(await page.textContent("#salesAttr"));
  assert.match(p, /Sales rows attributed to a customer ?Undefined \(no denominator\)/); assert.match(p, /Absolute sales mapped to a customer ?0%/); assert.match(p, /Source ledgers mapped to a customer ?12\.5%/);
  assert.match(p, /Customer not mapped.*-₹200\.00/); assert.match(p, /Sales value ?Residual ₹150\.50/); assert.match(p, /Actual packages ?Unknown \(not zero\)/); assert.match(p, /Billed packages ?Reconciled exactly/); assert.match(p, /Absolute sales value ?Residual -₹12\.00/);
  assert.equal((await last(page, "ei_sales_territory")).p_period, "ytd");
});

test("Territory states: denied, invalid, timeout (no server-limit change), retry recovers; empty and no mapped data", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 }); await ready(page);
  await setHandler(page, "ei_sales_territory", () => ({ data: null, error: { code: "42501", message: "permission denied" } }));
  await go(page, "territory");
  await page.waitForFunction(() => /does not have access to Territory sales/.test(document.querySelector("#salesTerrResults")?.textContent || ""));
  assert.equal(await page.$("#salesTerrResults [data-sales-retry]"), null, "denied has no retry");
  await setHandler(page, "ei_sales_territory", () => ({ data: null, error: { code: "22023", message: "incompatible hierarchy" } }));
  await page.selectOption("#salesTerrGroup", "state");
  await page.waitForFunction(() => /server rejected these filters: incompatible hierarchy/.test(document.querySelector("#salesTerrResults")?.textContent || ""));
  await setHandler(page, "ei_sales_territory", () => ({ data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } }));
  await page.selectOption("#salesTerrGroup", "district");
  await page.waitForFunction(() => /took longer than the server allows/.test(document.querySelector("#salesTerrResults")?.textContent || ""));
  await page.evaluate(() => { delete window.__mis.handlers.ei_sales_territory; });
  await page.click("#salesTerrResults [data-sales-retry]");
  await page.waitForSelector("#salesTerrResults tbody tr");
  await setHandler(page, "ei_sales_territory", () => ({ data: { anchor: null, group: "region", total: 0, has_more: false, coverage: "NO_MAPPED_DATA", rows: [], periods: [] }, error: null }));
  await page.selectOption("#salesTerrGroup", "area");
  await page.waitForFunction(() => /No mapped sales data is available/.test(document.querySelector("#salesTerrResults")?.textContent || ""));
});

test("Territory paging: infinite scroll continues with the same filters, sort and group; returns and negative values keep their sign", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 }); await ready(page); await go(page, "territory");
  await page.selectOption("#salesTerrGroup", "sku"); await page.waitForFunction(() => document.querySelectorAll("#salesTerrResults table[aria-label=\"Territory ranking\"] tbody tr").length >= 50);
  for (let i = 0; i < 6 && (await page.$$eval("#salesTerrResults table[aria-label=\"Territory ranking\"] tbody tr", (r) => r.length)) < 120; i++) { await page.evaluate(() => { const w = document.querySelector("#salesView"); w.scrollTop = w.scrollHeight; }); await page.waitForTimeout(300); }
  await page.waitForFunction(() => document.querySelectorAll("#salesTerrResults table[aria-label=\"Territory ranking\"] tbody tr").length === 120);
  const pages = (await calls(page, "ei_sales_territory")).filter((c) => c.args.p_group === "sku").map((c) => [c.args.p_offset, c.args.p_limit, c.args.p_sort]);
  assert.deepEqual(pages, [[0, 50, "value_desc"], [50, 50, "value_desc"], [100, 50, "value_desc"]], "each chunk continues with the same group, limit and sort");
  await setHandler(page, "ei_sales_territory", () => ({ data: { anchor: "2026-11-25", group: "region", total: 1, has_more: false, export_scope: "CURRENT_PAGE", rows: [{ key: "1", label: "Returns heavy", current: { sales_value: -2500.5, absolute_sales_value: 9000, billed_packages: -4 }, preceding: { sales_value: 100 }, year_ago: null, contribution_pct: -1.5, preceding_delta: -2600.5, year_ago_delta: null, preceding_growth_pct: -2600.5, year_ago_growth_pct: null, asp_actual_package: null, asp_billed_package: null }], periods: [{ key: "CURRENT", from: "2026-11-01", to: "2026-11-25" }] }, error: null }));
  await page.selectOption("#salesTerrGroup", "region");
  await page.waitForFunction(() => /Returns heavy/.test(document.querySelector("#salesTerrResults")?.textContent || ""));
  const r = await page.$$eval("#salesTerrResults table[aria-label=\"Territory ranking\"] tbody tr td", (c) => c.map((x) => x.textContent.replace(/\s+/g, " ").trim()));
  assert.match(r[1], /-₹2,500\.50/); assert.equal(r[2], "-1.5%"); assert.match(r[3], /-2,600\.5%.*Change -₹2,600\.50/); assert.match(r[4], /No observations/);
  assert.match(r[6], /Not available/, "a missing ASP is not zero"); assert.match(r[7], /Not recorded/, "missing customer counts are not zero");
});

for (const width of [320, 390, 768, 1440]) {
  test(`layout ${width}px: Territory, Summary, Exceptions and Data Health have no horizontal overflow; the filter sheet fits`, { skip: SK }, async () => {
    const { page, context } = await open({ width, height: 800 }); await ready(page);
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    for (const v of ["summary", "territory", "exceptions", "health"]) {
      if (v !== "summary") await go(page, v);
      await page.waitForTimeout(250);
      assert.ok((await overflow()) <= 1, `${v} @${width}`);
    }
    await go(page, "territory"); await page.waitForSelector("#salesTerrResults tbody tr, #salesTerrResults .ei-rc");
    await page.click("#salesFilterToggle");
    const fit = await page.evaluate(() => { const d = document.querySelector("#salesFilterFields").getBoundingClientRect(); return { l: d.left, r: d.right, vw: document.documentElement.clientWidth }; });
    assert.ok(fit.l >= -0.5 && fit.r <= fit.vw + 0.5, JSON.stringify(fit));
    assert.ok(await page.$("#salesAssigned-region") && await page.$("#salesAssigned-debtor_type"));
    await context.close();
  });
}

// ------------------------------------------------------------------------------------------------ Finance ageing basis
test("Finance ageing basis: label and tooltip for Debtors and Creditors, in the bill export; calculations unchanged", { skip: SK }, async () => {
  const { page } = await openDashboard(browser, srv.base, { lens: "finance", width: 1440, init: new Function('window.__mis = window.__mis || {}; window.__mis.caps = "full";') });
  await page.waitForSelector("#financeAgeBtn");
  const NOTE = "Ageing is calculated from the original bill date to the selected ageing reference date, not from the payment due date.";
  const basis = async (group) => {
    await page.waitForSelector("#financePartyTableWrap table, #financePartyTableWrap .ei-rc");
    if (!(await page.locator("#financeAgeing .fin-age-basis").count())) {
      await page.click("#financeAgeBtn"); await page.waitForSelector("[data-act=age-apply]"); await page.click("[data-act=age-apply]");
      await page.waitForSelector("#financeAgeing .fin-age-basis");
    }
    assert.equal(norm(await page.textContent("#financeAgeing .fin-age-basis")), "Ageing basis: Bill date", group);
    assert.equal(await page.getAttribute("#financeAgeing .fin-age-basis", "title"), NOTE);
    assert.match(await page.getAttribute("#financeAgeing .fin-age-basis", "aria-label"), /Ageing basis: Bill date\. Ageing is calculated/);
  };
  await basis("creditors (default group)");
  await page.click("#financeFilterBtn"); await page.locator('input[name="financeFilter"][value="receivables"]').check(); await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  await basis("debtors");
  // The calculation arguments are untouched: bill-date basis, bounds, no due-date argument.
  const ageCalls = (await calls(page, "get_mis_finance_ageing_summary")).map((c) => c.args);
  assert.ok(ageCalls.length && ageCalls.every((a) => a.p_basis === "bill_date" && Array.isArray(a.p_bounds) && !Object.keys(a).some((k) => /due/i.test(k))));
  // The ageing dialog states the basis, and the export carries it in its context line.
  await page.click("#financeAgeBtn"); assert.match(norm(await page.textContent(".fin-age-dialog")), /Ageing basis: Bill date\. Ageing is calculated from the original bill date/);
  await page.click('[data-act="age-close"]');
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#financeExportBtn")]);
  const csv = fs.readFileSync(await dl.path(), "utf8").replace(/^﻿/, "");
  assert.match(csv.split(/\r?\n/)[0], /Ageing basis: Bill date \(original bill date, not payment due date\)/);
  assert.match(csv.split(/\r?\n/)[1], /^Group,Party,Bill date,Bill reference,Age \(days\),Bucket index,Tally signed/);
});
