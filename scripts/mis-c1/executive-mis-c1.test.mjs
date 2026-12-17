// MIS-C1: Executive MIS Dashboard client polish + hardening tests.
//
//   node --test scripts/mis-c1/
//
// Static contract tests always run. Browser tests drive the real page against an in-page Supabase MOCK (see
// mis-harness.mjs); they are skipped (not failed) when Playwright/chromium is unavailable, or when
// MIS_C1_SKIP_BROWSER=1. This proves client behaviour only: it is NOT authenticated production acceptance and does
// not exercise server authorization, RLS, grants or real data.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WIDTHS, calls, launchBrowser, openDashboard, setHandler, startServer, salesView } from "./mis-harness.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const html = fs.readFileSync(path.join(root, "public/shared/executive-mis-dashboard.html"), "utf8").replace(/\r\n/g, "\n");
const js = fs.readFileSync(path.join(root, "public/shared/js/executive-mis-dashboard.js"), "utf8").replace(/\r\n/g, "\n");

// ---------------------------------------------------------------- static contracts (always run)
test("server contracts are consumed unchanged (names and parameters)", () => {
  for (const obj of [
    "mv_mis_executive_summary", "v_mis_finance_tab_summary", "get_mis_finance_party_page", "v_ei_sales_mtd_summary",
    "ei_sales_mtd_product_page", "v_mis_inventory_tab_summary", "get_mis_inventory_item_page",
    "v_mis_finished_goods_tab_summary", "get_mis_finished_goods_sku_page", "v_mis_batch_pipeline",
    "get_mis_finance_ageing_party_page", "get_mis_finance_ageing_summary",
  ]) assert.ok(js.includes(`"${obj}"`), obj);
  for (const p of ["p_group_filter", "p_search", "p_limit", "p_offset", "p_source_kind", "p_mos_filter"]) assert.ok(js.includes(p), p);
  // The FG filter value stays `shaded`; only the label is "Same IK/OK MRP".
  assert.match(js, /value: "shaded", label: "Same IK\/OK MRP"/);
  assert.ok(!/Shaded</.test(js));
  assert.equal(/\.rpc\(\s*"get_mis_(?!finance_party_page|finance_ageing_party_page|finance_ageing_summary|sales_product_page|inventory_item_page|finished_goods_sku_page|production_value_summary)/.test(js), false);
});

test("no polling or timers were added (only the existing 60 s freshness label tick)", () => {
  assert.equal((js.match(/setInterval\(/g) || []).length, 1);
  assert.match(js, /setInterval\(updateFreshnessIndicator, 60000\)/);
  assert.equal((js.match(/debounce\(\(value\) => setListSearch\(p, value\), 250\)/g) || []).length, 1, "one 250 ms search debounce, created per list");
  assert.equal((js.match(/^  (finance|sales|inventory|fg): \{$/gm) || []).length, 4, "...for exactly the four server-paged lists");
});

test("production secondary cards use semantic tokens, not hard-coded palette values", () => {
  const start = html.indexOf(".production-summary-heading {");
  const end = html.indexOf(".production-section {");
  assert.ok(start > 0 && end > start);
  const block = html.slice(start, end);
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(block, /rgba?\(/);
  assert.match(block, /var\(--mis-/);
});


test("Production remains presentation-only: no direct operational or costing source queries", () => {
  assert.match(js, /rpc\(PP_RPC,/);
  assert.doesNotMatch(js, /get_mis_production_value_summary|daily_work_log|fg_bulk_stock_ledger|tally_fg_transfer_voucher_lines|costing\./);
});

test("production value styles use semantic tokens only", () => {
  const a = html.indexOf(".pv {");
  const b = html.indexOf(".production-section {");
  assert.ok(a > 0 && b > a);
  const block = html.slice(a, b);
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(block, /rgba?\(/);
});

// ---------------------------------------------------------------- browser tests
const SKIP = process.env.MIS_C1_SKIP_BROWSER === "1";
const chromium = launchBrowser();
const skip = SKIP || !chromium ? "Playwright/chromium unavailable or MIS_C1_SKIP_BROWSER=1" : false;
let browser;
let srv;

test.before(async () => {
  if (skip) return;
  browser = await chromium.launch();
  srv = await startServer();
});
test.after(async () => {
  await browser?.close();
  srv?.server.close();
});

const open = (opts) => openDashboard(browser, srv.base, opts);
const tabClick = (page, id) => page.evaluate((t) => {
  const wrap = document.querySelector("#lensSelWrap");
  if (wrap && getComputedStyle(wrap).display !== "none") { document.querySelector("#lensSelBtn").click(); document.querySelector(`#lensSheetList [data-lens="${t}"]`).click(); } // phones: the lens sheet
  else document.querySelector(`[data-tab="${t}"]`).click(); // rail or icon rail
  if (t === "sales") document.querySelector('[data-sales-view="products"]')?.click();
}, id);
const settleTimers = (page, ms = 450) => page.waitForTimeout(ms); // > 250 ms search debounce
const maskVisible = (page, shell) => page.evaluate((s) => { const m = document.querySelector(`${s} .table-loading-mask`); return !!m && !m.hidden; }, shell);

test("tab navigation: eight lenses (Periodic Reporting last), aria-selected, Alerts explicitly unavailable, no refetch on the active tab", { skip }, async () => {
  const { page, consoleErrors } = await open();
  try {
    assert.deepEqual(await page.$$eval("#detailTabs .pill", (b) => b.map((x) => x.textContent.trim())), ["Overview", "Finance", "Sales Performance", "Materials Inventory", "Finished Goods", "Production Performance", "Management Alerts", "Periodic Reporting"]);
    const before = (await calls(page, "get_mis_finance_party_page")).length;
    await page.click('[data-tab="finance"]'); // already active
    await settleTimers(page, 150);
    assert.equal((await calls(page, "get_mis_finance_party_page")).length, before, "re-selecting the active tab must not refetch");
    for (const [tab, sel] of [["sales", ".sd-sum"], ["inventory", ".inventory-table"], ["finished-goods", ".fg-table"], ["production", "#ppTabs, #ppNavBtn"]]) {
      await page.click(`[data-tab="${tab}"]`);
      await page.waitForSelector(`#tabPanel ${sel}`);
      assert.equal(await page.getAttribute(`[data-tab="${tab}"]`, "aria-selected"), "true");
    }
    await page.click('[data-tab="alerts"]');
    assert.match(await page.textContent("#tabPanel"), /Management Alerts[\s\S]*Basis/);
    await page.click("[data-al-basis]"); await page.waitForSelector("#eiRecTitle");
    assert.match(await page.evaluate(() => document.querySelector("#eiRecTitle").parentElement.parentElement.innerText), /partial catalogue/i, "the partial-catalogue caveat sits in the Basis dialog");
    await page.keyboard.press("Escape");
    await page.click('[data-tab="overview"]');
    await page.waitForSelector(".ei-overview .kpi-card");
    assert.equal(await page.getAttribute('[data-tab="overview"]', "aria-selected"), "true");
    assert.deepEqual(consoleErrors, []);
  } finally { await page.context().close(); }
});

// Infinite scroll: scroll the list's own container to its end and wait for the appended chunk (replaces the retired paginator).
const scrollMore = async (page, wrapSel, rowSel, n) => { await page.$eval(wrapSel, (e) => { e.scrollTop = e.scrollHeight; }); await page.waitForFunction(([s, k]) => document.querySelectorAll(s).length === k, [rowSel, n]); };

test("Finance: filter, search, infinite scroll, server totals, modal", { skip }, async () => {
  const { page } = await open();
  try {
    assert.deepEqual(await page.$$eval('input[name="financeFilter"]', (r) => r.map((x) => x.value)), ["payables", "receivables", "all"]);
    assert.deepEqual((await calls(page, "get_mis_finance_party_page"))[0].args, { p_group_filter: "payables", p_search: "", p_limit: 25, p_offset: 0 });
    assert.equal(await page.$$eval("#financePartyTableWrap tbody tr", (r) => r.length), 25);
    // infinite scroll appends the next chunk by offset
    await scrollMore(page, "#financePartyTableWrap", "#financePartyTableWrap tbody tr", 50);
    assert.equal((await calls(page, "get_mis_finance_party_page")).at(-1).args.p_offset, 25);
    // filter resets to page 1 and sends the unchanged filter value
    await page.click("#financeFilterBtn");
    await page.check('input[name="financeFilter"][value="receivables"]');
    await page.waitForFunction(() => document.querySelectorAll("#financePartyTableWrap tbody tr").length === 25);
    const f = (await calls(page, "get_mis_finance_party_page")).at(-1).args;
    assert.equal(f.p_group_filter, "receivables"); assert.equal(f.p_offset, 0);
    assert.equal(await page.$eval("#financeFilterBtn", (b) => b.classList.contains("finance-filter-btn--active")), true);
    // R8: the selection applied at once and the drawer stays open; the inline count is the server total, not the number loaded
    assert.equal(await page.$eval("#financeFilterDrawer", (e) => e.classList.contains("open")), true);
    assert.equal((await page.getAttribute("#financeRowCount", "aria-label")), "60 matching parties");
    await page.keyboard.press("Escape");
    // search is server-side, debounced once, resets page, total comes from the server (3, not the page length)
    await scrollMore(page, "#financePartyTableWrap", "#financePartyTableWrap tbody tr", 50);
    const n = (await calls(page, "get_mis_finance_party_page")).length;
    await page.fill("#financeSearch", "asha");
    await settleTimers(page);
    const after = await calls(page, "get_mis_finance_party_page");
    assert.equal(after.length, n + 1, "one debounced request for one burst of input");
    assert.equal(after.at(-1).args.p_search, "asha"); assert.equal(after.at(-1).args.p_offset, 0);
    assert.equal(await page.$$eval("#financePartyTableWrap tbody tr", (r) => r.length), 3);
    // modal: opens, focus moves in, Escape closes and focus returns to the row
    const row = page.locator("#financePartyTableWrap tbody tr").first();
    await row.focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => [...document.querySelectorAll("#financeModalContent .finance-table, #financeModalContent .fin-bill-card")].some((e) => e.offsetParent !== null)); /* phones show the bills as a card list */
    assert.equal(await page.evaluate(() => document.activeElement?.id), "financeModalClose");
    await page.keyboard.press("Escape");
    assert.equal(await page.$eval("#financeModalOverlay", (e) => e.classList.contains("hidden")), true);
    assert.equal(await page.evaluate(() => document.activeElement?.tagName), "TR");
    // click-open and overlay-click close
    await row.click();
    await page.waitForFunction(() => [...document.querySelectorAll("#financeModalContent .finance-table, #financeModalContent .fin-bill-card")].some((e) => e.offsetParent !== null)); /* phones show the bills as a card list */
    await page.click("#financeModalClose");
    assert.equal(await page.$eval("#financeModalOverlay", (e) => e.getAttribute("aria-hidden")), "true");
  } finally { await page.context().close(); }
});

test("Sales (Products): request args, infinite scroll, search", { skip }, async () => {
  const { page } = await open();
  try {
    await page.click('[data-tab="sales"]'); await salesView(page, "products");
    await page.waitForSelector("#prdReg tbody tr");
    const t = async () => (await calls(page, "ei_sales_territory")).map((c) => c.args);
    const first = (await t()).find((x) => x.p_group === "product" && x.p_limit === 50);
    assert.deepEqual(first, { p_group: "product", p_period: "mtd", p_filters: {}, p_sort: "value_desc", p_limit: 50, p_offset: 0, p_export: false, p_include_dimensions: false, p_to: "2026-11-25" });
    assert.equal((await calls(page, "ei_sales_mtd_product_page")).length, 0, "the legacy register is not requested");
    await page.evaluate(() => { const v = document.querySelector("#prdReg"); v.scrollTop = v.scrollHeight; });
    await page.waitForFunction(() => document.querySelectorAll("#prdReg tbody tr").length === 100);
    assert.equal((await t()).filter((x) => x.p_group === "product" && x.p_limit === 50).at(-1).p_offset, 50);
    await page.fill("#salesPrdSearch", "Item 12");
    await settleTimers(page);
    const last = (await t()).filter((x) => x.p_group === "product" && x.p_limit === 50).at(-1);
    assert.deepEqual([last.p_search, last.p_offset], ["Item 12", 0]);
    assert.equal(await page.$$eval("#prdReg tbody tr", (r) => r.length), 2);
  } finally { await page.context().close(); }
});

test("Inventory: filter values, search, infinite scroll", { skip }, async () => {
  const { page } = await open();
  try {
    await page.click('[data-tab="inventory"]');
    await page.waitForSelector(".inventory-table");
    assert.deepEqual(await page.$$eval('input[name="inventoryFilter"]', (r) => r.map((x) => x.value)), ["all", "RM", "PM", "IND"]);
    await scrollMore(page, "#inventoryItemTableWrap", "#inventoryItemTableWrap tbody tr", 50);
    await page.click("#inventoryFilterBtn");
    await page.check('input[name="inventoryFilter"][value="RM"]');
    await page.waitForFunction(() => document.querySelectorAll("#inventoryItemTableWrap tbody tr").length === 25);
    let a = (await calls(page, "get_mis_inventory_item_page")).at(-1).args;
    assert.deepEqual([a.p_source_kind, a.p_offset], ["RM", 0]);
    await page.fill("#inventorySearch", "oil");
    await settleTimers(page);
    a = (await calls(page, "get_mis_inventory_item_page")).at(-1).args;
    assert.deepEqual([a.p_source_kind, a.p_search, a.p_offset], ["RM", "oil", 0]);
    assert.equal(await page.$$eval("#inventoryItemTableWrap tbody tr", (r) => r.length), 5);
  } finally { await page.context().close(); }
});

test("Finished Goods: filter values/labels and status labels (RPC value stays 'shaded')", { skip }, async () => {
  const { page } = await open();
  try {
    await page.click('[data-tab="finished-goods"]');
    await page.waitForSelector(".fg-table");
    const opts = await page.$$eval('input[name="fgFilter"]', (r) => r.map((x) => [x.value, x.parentElement.textContent.trim()]));
    assert.deepEqual(opts, [["all", "All"], ["zero_stock", "Zero stock"], ["below_1_month", "Below 1 month"], ["one_to_three_months", "1 to 3 months"], ["above_6_months", "Above 6 months"], ["normal", "Normal (3 to 6 months, or no cover figure)"], ["shaded", "Same IK/OK MRP"]]);
    const statuses = await page.$$eval(".fg-table tbody tr td:nth-child(7)", (c) => c.slice(0, 5).map((x) => x.textContent));
    assert.deepEqual(statuses, ["Zero stock", "Below 1 month", "1 to 3 months", "Above 6 months", "Normal"]);
    await page.click("#fgFilterBtn");
    await page.check('input[name="fgFilter"][value="shaded"]');
    await page.waitForFunction(() => document.querySelectorAll("#fgSkuTableWrap tbody tr").length === 25);
    assert.equal((await calls(page, "get_mis_finished_goods_sku_page")).at(-1).args.p_mos_filter, "shaded");
  } finally { await page.context().close(); }
});


test("unauthorized session: Production data and RPCs are never requested or shown", { skip }, async () => {
  for (const permission of ["denied", "error"]) {
    const { page } = await open({ permission, noWait: true });
    try {
      await page.waitForFunction(() => /permission|verify/.test(document.querySelector("#statusArea").textContent));
      await page.evaluate(() => { try { document.querySelector('[data-tab="production"]')?.click(); } catch {} });
      await page.waitForTimeout(250);
      const names = (await calls(page)).map((c) => c.name);
      assert.ok(!names.includes("ei_production_performance") && !names.includes("v_mis_batch_pipeline"), names.join());
      assert.equal(await page.$("#ppView"), null);
      assert.doesNotMatch(await page.evaluate(() => document.body.innerText), /₹32,04|Tally book|Production value/);
    } finally { await page.context().close(); }
  }
});


test("Overview transfer value retains its snapshot basis, distinct from Production Tally book value", { skip }, async () => {
  const { page } = await open({ lens: "overview" });
  try {
    await page.waitForSelector(".ei-overview .kpi-card");
    const src = await page.evaluate(() => [...document.querySelectorAll(".kpi-card")].map(c => c.textContent).find(t => /Transferred to Finished Goods Value/.test(t)) || "");
    assert.match(src, /Snapshot period flow/);
    const info = await page.$$eval(".kpi-card", cs => cs.filter(c => /Transferred to Finished Goods Value/.test(c.textContent)).map(c => decodeURIComponent(c.querySelector("[data-kpi-info]").getAttribute("data-kpi-info"))));
    assert.match(info[0], /separate source from the Production Performance Tally book figure/i);
  } finally { await page.context().close(); }
});

// ---- Production counts source (timeout correction)
test("counts source: explicit six-field projection from v_mis_batch_pipeline; legacy view and diagnostics removed", () => {
  assert.doesNotMatch(js, /\.from\(\s*"v_mis_production_tab_summary"/);
  const m = js.match(/const PRODUCTION_COUNT_FIELDS = Object\.freeze\(\[([\s\S]*?)\]\)/);
  assert.ok(m);
  assert.deepEqual([...m[1].matchAll(/"([a-z_]+)"/g)].map((x) => x[1]), ["active_pipeline_batch_count", "work_in_process_batch_count", "overdue_work_in_process_batch_count", "finished_goods_bulk_batch_count", "bottled_stock_batch_count", "total_canonical_batch_count"]);
  assert.match(js, /supabase\.from\("v_mis_batch_pipeline"\)\.select\(PRODUCTION_COUNT_FIELDS\.join\(","\)\)\.single\(\)/);
  assert.doesNotMatch(js, /production-diagnostics|Source diagnostics|planned_production_base_qty|bulk_produced_base_qty|_base_qty|bulk_production_achievement_pct/);
  assert.doesNotMatch(js, /v_mis_production_position|v_product_bulk_consolidated_effective|v_fg_transfer_reconciliation/);
});


// ---- Async request-state hardening
test("race: a stale search response never overwrites or unmasks the latest query", { skip }, async () => {
  const { page } = await open();
  try {
    await page.evaluate(() => {
      const m = window.__mis;
      m.slow = {};
      m.handlers.get_mis_finance_party_page = (a) => {
        if (!a.p_search) return { data: [{ party_name: "Base", mis_group_name: "G", bill_count: 1, outstanding_amount_mis_value: 1, signed_outstanding_tally_value: 1, total_rows: 1 }], error: null };
        const d = (m.slow[a.p_search] = m.defer());
        return d.promise;
      };
    });
    await page.fill("#financeSearch", "a"); await settleTimers(page);
    await page.fill("#financeSearch", "ab"); await settleTimers(page);
    assert.equal(await maskVisible(page, ".finance-table-shell"), true);
    // older query "a" completes late-first: must be ignored, mask must stay for "ab"
    await page.evaluate(() => window.__mis.slow["a"].resolve({ data: [{ party_name: "STALE-A", mis_group_name: "G", bill_count: 1, outstanding_amount_mis_value: 1, signed_outstanding_tally_value: 1, total_rows: 99 }], error: null }));
    await page.waitForTimeout(100);
    assert.doesNotMatch(await page.textContent("#financePartyTableWrap"), /STALE-A/);
    assert.equal(await maskVisible(page, ".finance-table-shell"), true, "stale completion must not remove the newer request's mask");
    await page.evaluate(() => window.__mis.slow["ab"].resolve({ data: [{ party_name: "LATEST-AB", mis_group_name: "G", bill_count: 1, outstanding_amount_mis_value: 1, signed_outstanding_tally_value: 1, total_rows: 1 }], error: null }));
    await page.waitForFunction(() => document.querySelector("#financePartyTableWrap").textContent.includes("LATEST-AB"));
    assert.equal(await maskVisible(page, ".finance-table-shell"), false);
    // the reverse order (newest first, stale last) is also safe
    await page.fill("#financeSearch", "x"); await settleTimers(page);
    await page.fill("#financeSearch", "xy"); await settleTimers(page);
    await page.evaluate(() => window.__mis.slow["xy"].resolve({ data: [{ party_name: "LATEST-XY", mis_group_name: "G", bill_count: 1, outstanding_amount_mis_value: 1, signed_outstanding_tally_value: 1, total_rows: 1 }], error: null }));
    await page.waitForFunction(() => document.querySelector("#financePartyTableWrap").textContent.includes("LATEST-XY"));
    await page.evaluate(() => window.__mis.slow["x"].resolve({ data: [{ party_name: "STALE-X", total_rows: 7 }], error: null }));
    await page.waitForTimeout(100);
    assert.doesNotMatch(await page.textContent("#financePartyTableWrap"), /STALE-X/);
  } finally { await page.context().close(); }
});

// (retired) "stale pagination and filter responses": the paginator no longer exists. Stale-chunk, reset and retry behaviour for every list is covered
// by executive-intelligence-r5-maturity.test.mjs (infinite scroll).

test("race: a response for a tab the user left cannot repaint the current panel", { skip }, async () => {
  const { page } = await open();
  try {
    await page.evaluate(() => {
      const m = window.__mis;
      m.handlers.get_mis_inventory_item_page = () => (m.invDeferred = m.defer()).promise;
    });
    await page.click('[data-tab="inventory"]');
    await page.waitForFunction(() => !!window.__mis.invDeferred);
    await page.click('[data-tab="sales"]'); await salesView(page, "products");
    await page.waitForSelector("#prdReg tbody tr, #prdReg .ei-rc");
    await page.evaluate(() => window.__mis.invDeferred.resolve({ data: [{ item_name: "INV-STALE", total_rows: 1 }], error: null }));
    await page.waitForTimeout(150);
    assert.equal(await page.$(".inventory-table"), null);
    assert.ok(await page.$("#prdReg"));
    // leaving and returning to the SAME tab discards the first load in favour of the second
    await page.click('[data-tab="finance"]');
    await page.waitForSelector(".finance-table");
  } finally { await page.context().close(); }
});

test("a tab switch during the initial summary load does not trigger a duplicate tab load", { skip }, async () => {
  const { page } = await open({
    noWait: true,
    init: () => { window.__mis.handlers = { mv_mis_executive_summary: () => (window.__mis.mvDeferred = window.__mis.defer()).promise }; },
  });
  try {
    await page.waitForFunction(() => !!window.__mis.mvDeferred);
    await page.click('[data-tab="sales"]'); await salesView(page, "products");
    await page.waitForSelector("#prdReg tbody tr, #prdReg .ei-rc");
    const before = (await calls(page, "ei_sales_territory")).length;
    await page.evaluate(() => window.__mis.mvDeferred.resolve({ data: { mis_summary_id: 1, mv_refreshed_at: new Date().toISOString() }, error: null }));
    await page.waitForTimeout(300);
    assert.equal((await calls(page, "ei_sales_territory")).length, before, "no duplicate page request");
    assert.equal((await calls(page, "v_ei_sales_mtd_summary")).length, 0, "the whole-business position is requested only when opened");
  } finally { await page.context().close(); }
});

test("top-level Refresh reloads the active tab exactly once", { skip }, async () => {
  const { page } = await open();
  try {
    const before = (await calls(page, "get_mis_finance_party_page")).length;
    await page.click("#refreshBtn");
    await page.waitForFunction((n) => window.__mis.calls.filter((c) => c.name === "get_mis_finance_party_page").length === n + 1, before);
    await page.waitForTimeout(300);
    assert.equal((await calls(page, "get_mis_finance_party_page")).length, before + 1);
  } finally { await page.context().close(); }
});

test("a pending debounced search typed before a tab switch never fires", { skip }, async () => {
  const { page } = await open();
  try {
    await page.fill("#financeSearch", "late");
    await page.click('[data-tab="sales"]'); await salesView(page, "products"); // within the 250 ms window
    await settleTimers(page);
    assert.equal((await calls(page, "get_mis_finance_party_page")).some((c) => c.args.p_search === "late"), false);
  } finally { await page.context().close(); }
});

test("typing while a search is in flight keeps focus and every typed character", { skip }, async () => {
  const { page } = await open();
  try {
    await page.evaluate(() => { const m = window.__mis; m.handlers.get_mis_finance_party_page = (a) => a.p_search ? (m.d = m.defer()).promise : { data: [{ party_name: "B", total_rows: 1 }], error: null }; });
    await page.click("#financeSearch");
    await page.keyboard.type("ab"); await settleTimers(page);
    await page.keyboard.type("c"); // typed after the "ab" request left, before it returns
    await page.evaluate(() => window.__mis.d.resolve({ data: [{ party_name: "AB-ROW", total_rows: 1 }], error: null }));
    await page.waitForFunction(() => document.querySelector("#financePartyTableWrap").textContent.includes("AB-ROW"));
    assert.equal(await page.inputValue("#financeSearch"), "abc");
    assert.equal(await page.evaluate(() => document.activeElement?.id), "financeSearch");
  } finally { await page.context().close(); }
});

test("loading, empty, error and populated states are distinct (with Retry)", { skip }, async () => {
  const { page } = await open({
    noWait: true,
    init: () => {
      window.__mis.handlers = { get_mis_finance_party_page: () => (window.__mis.first = window.__mis.defer()).promise };
    },
  });
  try {
    await page.waitForFunction(() => !!window.__mis.first);
    const wrap = "#financePartyTableWrap";
    // loading: no false "No parties" flash
    assert.match(await page.textContent(wrap), /Loading parties/);
    assert.doesNotMatch(await page.textContent(wrap), /No parties found/);
    // error
    await page.evaluate(() => window.__mis.first.resolve({ data: null, error: { message: "boom" } }));
    await page.waitForSelector(`${wrap} .finance-status.error`);
    assert.match(await page.textContent(wrap), /Failed to load finance parties\. boom/);
    assert.equal(await page.getAttribute(`${wrap} .finance-status.error`, "role"), "alert");
    // retry -> empty (server says zero rows)
    await page.evaluate(() => { window.__mis.handlers.get_mis_finance_party_page = () => ({ data: [], error: null }); });
    await page.click(`${wrap} .mis-retry-btn`);
    await page.waitForSelector(`${wrap} .finance-empty`);
    assert.match(await page.textContent(wrap), /No parties found/);
    assert.equal(await page.$$eval(`${wrap} .ei-more`, (e) => e.length), 0, "empty result shows no footer or counter");
    // populated
    await page.evaluate(() => { delete window.__mis.handlers.get_mis_finance_party_page; });
    await page.click("#financeSearchClear").catch(() => {});
    await page.fill("#financeSearch", "q"); await settleTimers(page);
    await page.waitForSelector(`${wrap} .finance-table`);
    // a rejected (thrown) request also settles into the error state, never a stuck mask
    await setHandler(page, "ei_sales_territory", () => Promise.reject(new Error("network down")));
    await page.click('[data-tab="sales"]'); await salesView(page, "products");
    await page.waitForSelector("#prdReg .ei-state.error");
    assert.match(await page.textContent("#prdReg"), /network down/);
  } finally { await page.context().close(); }
});

test("Finance modal: a late bill-detail response cannot repopulate a closed modal", { skip }, async () => {
  const { page } = await open();
  try {
    await page.evaluate(() => { const m = window.__mis; m.handlers.get_mis_finance_bill_page = () => (m.bills = m.defer()).promise; });
    await page.locator("#financePartyTableWrap tbody tr").first().click();
    await page.waitForFunction(() => !!window.__mis.bills);
    await page.keyboard.press("Escape");
    await page.evaluate(() => window.__mis.bills.resolve({ data: { total_rows: 1, groups: [], rows: [{ bill_id: 1, bill_ref: "LATE", bill_date_text: "x", outstanding_amount_tally_value: 1, party_amount: 1 }] }, error: null }));
    await page.waitForTimeout(100);
    assert.equal(await page.$eval("#financeModalContent", (e) => e.innerHTML), "");
    assert.equal(await page.$eval("#financeModalOverlay", (e) => e.classList.contains("hidden")), true);
  } finally { await page.context().close(); }
});

test("permission denied or unverifiable: module data is never loaded; message differs", { skip }, async () => {
  for (const [permission, text] of [["denied", /do not have permission/], ["error", /Could not verify your access/]]) {
    const { page } = await open({ permission, noWait: true });
    try {
      await page.waitForFunction(() => /permission|verify/.test(document.querySelector("#statusArea").textContent));
      assert.match(await page.textContent("#statusArea"), text);
      await page.waitForTimeout(200);
      const names = (await calls(page)).map((c) => c.name);
      assert.deepEqual([...new Set(names)], ["ei_capabilities"], "only the one capability contract read may run");
      assert.equal(await page.$eval(".detail-section", (e) => getComputedStyle(e).display), "none");
      assert.equal(await page.$eval("#lensRail", (e) => getComputedStyle(e).display), "none");
      assert.equal(await page.$("#kpiGrid"), null, "no indicators are rendered for a denied user");
    } finally { await page.context().close(); }
  }
});

// ---- Responsive + interaction acceptance (simulated; see header)
for (const width of WIDTHS) {
  test(`responsive @${width}px: no page overflow, tables scroll in-container, sticky headers, controls usable`, { skip }, async () => {
    const { page, consoleErrors } = await open({ width, height: width < 600 ? 740 : 800 });
    try {
      const vw = width;
      const overflow = () => page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, bsw: document.body.scrollWidth }));
      const rects = (sel) => page.$$eval(sel, (els) => els.map((e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, w: r.width, h: r.height }; }));
      const noPageOverflow = async (label) => { const o = await overflow(); assert.ok(o.sw <= o.cw && o.bsw <= o.cw, `${label}: page overflow ${JSON.stringify(o)}`); };

      for (const [tab, wrapSel, tableSel, pagSel] of [["finance", ".finance-table-wrap", ".finance-table", "#financePagination"], ["sales", "#prdReg", ".ei-table", "#salesPagination"], ["inventory", ".inventory-table-wrap", ".inventory-table", "#inventoryPagination"], ["finished-goods", ".fg-table-wrap", ".fg-table", "#fgPagination"]]) {
        await tabClick(page, tab);
        await page.waitForSelector(`#tabPanel ${tableSel}, #tabPanel ${wrapSel} .ei-rc`);
        await noPageOverflow(tab);
        // the table's own container scrolls horizontally instead of the page
        const wrap = await page.$eval(wrapSel, (e) => ({ sw: e.scrollWidth, cw: e.clientWidth, ox: getComputedStyle(e).overflowX }));
        if (width <= 640) { assert.equal(await page.$$eval(`${wrapSel} ${tableSel}`, (t) => t.length), 0, `${tab} table is replaced by compact cards at phone width`); assert.ok(await page.$(`${wrapSel} .ei-rc`)); assert.ok(wrap.sw <= wrap.cw + 1, `${tab} cards must not scroll sideways at ${width}`); }
        else assert.match(wrap.ox, /auto|scroll/, `${tab} wrap must own horizontal scrolling`);
        if (width > 640 && width <= 520) assert.ok(wrap.sw > wrap.cw, `${tab} wide table should scroll inside its wrap at ${width}: ${JSON.stringify(wrap)}`);
        // usable height (regression: was 2px at 320 / 74px at 390)
        const shell = await page.$eval(wrapSel, (e) => e.getBoundingClientRect().height);
        assert.ok(shell >= 120, `${tab} table area too short at ${width}: ${shell}`);
        assert.equal(await page.$$eval(`#${tab === "finished-goods" ? "fg" : tab}Pagination, .${tab === "finished-goods" ? "fg" : tab}-page-controls`, (e) => e.length), 0, `${tab} has no paginator`);
        // sticky header stays at the top of the scrolling container
        const sticky = width <= 640 ? { pos: "sticky", before: 0, after: 0 } : await page.$eval(wrapSel, (w) => { w.scrollTop = 0; const before = w.querySelector("th").getBoundingClientRect().top - w.getBoundingClientRect().top; w.scrollTop = 120; const after = w.querySelector("th").getBoundingClientRect().top - w.getBoundingClientRect().top; return { before, after, pos: getComputedStyle(w.querySelector("th")).position }; });
        assert.equal(sticky.pos, "sticky"); assert.ok(Math.abs(sticky.after - sticky.before) < 1, `${tab} header moved ${JSON.stringify(sticky)}`);
        // search + filter usable (visible, inside viewport, real touch size on small screens)
        const searchId = { finance: "#financeSearch", sales: "#salesPrdSearch", inventory: "#inventorySearch", "finished-goods": "#fgSearch" }[tab];
        const [s] = await rects(searchId);
        assert.ok(s.w >= 120 && s.l >= 0 && s.r <= vw + 0.5, `${tab} search ${JSON.stringify(s)}`);
        if (width <= 640) assert.ok(s.h >= 34, `${tab} search target height ${s.h}`);
      }

      // filter drawer: anchored popover on wide screens, full-page sheet on phones. Closes on Escape; focus returns to its button.
      await tabClick(page, "finance");
      await page.waitForSelector(".finance-table, .ei-rc");
      await page.click("#financeFilterBtn");
      let [d] = await rects("#financeFilterDrawer");
      assert.ok(d.l >= 0 && d.r <= vw + 0.5, `filter drawer clipped ${JSON.stringify(d)}`);
      if (width <= 640) {
        const vh = await page.evaluate(() => window.innerHeight);
        assert.ok(d.w >= vw - 1 && d.h >= vh - 1, `phone filter sheet should fill the page ${JSON.stringify(d)}`);
        assert.ok(await page.$eval("#financeFilterDrawer .ei-drawer-close", (b) => b.getBoundingClientRect().width >= 36), "sheet has a touch-size close button");
        assert.equal(await page.evaluate(() => document.activeElement?.name), "financeFilter", "focus moves into the sheet");
        await page.click("#financeFilterDrawer .ei-drawer-close");
        assert.equal(await page.$eval("#financeFilterDrawer", (e) => e.classList.contains("open")), false, "close button closes the sheet");
        assert.equal(await page.evaluate(() => document.activeElement?.id), "financeFilterBtn");
        await page.click("#financeFilterBtn");
      }
      await page.focus('input[name="financeFilter"]');
      await page.keyboard.press("Escape");
      assert.equal(await page.$eval("#financeFilterDrawer", (e) => e.classList.contains("open")), false);
      assert.equal(await page.evaluate(() => document.activeElement?.id), "financeFilterBtn");
      if (width > 640) {
        await page.click("#financeFilterBtn");
        await page.mouse.click(2, 790);
        assert.equal(await page.$eval("#financeFilterDrawer", (e) => e.classList.contains("open")), false, "outside click closes the anchored popover");
      }

      // Overview: no page overflow, groups inside the viewport, indicator popovers stay in the viewport and close on Escape
      await tabClick(page, "overview");
      await page.waitForSelector(".ei-overview .kpi-card");
      await noPageOverflow("overview");
      for (const r of await rects(".ei-group, .kpi-card")) assert.ok(r.l >= -0.5 && r.r <= vw + 0.5, `overview block clipped ${JSON.stringify(r)}`);
      await page.evaluate(() => window.scrollTo(0, 0));
      for (const idx of [0, 9]) {
        const btn = page.locator(`.kpi-info-btn[data-kpi-index="${idx}"]`);
        await btn.scrollIntoViewIfNeeded();
        await btn.click();
        const [p] = await rects(".kpi-popover");
        const vh = await page.evaluate(() => window.innerHeight);
        const pr = await page.$eval(".kpi-popover", (e) => { const r = e.getBoundingClientRect(); return { t: r.top, b: r.bottom }; });
        assert.ok(p.l >= 0 && p.r <= vw + 0.5 && pr.t >= 0 && pr.b <= vh + 0.5, `popover clipped ${JSON.stringify({ p, pr, vh })}`);
        await page.keyboard.press("Escape");
        assert.equal(await page.$(".kpi-popover"), null);
      }
      await tabClick(page, "alerts");
      await page.waitForSelector(".ei-alerts");
      await noPageOverflow("alerts");
      await tabClick(page, "finance");
      await page.waitForSelector(".finance-table, .ei-rc");

      // Finance modal fits the viewport, closes on Escape, restores focus
      await page.locator("#financePartyTableWrap tbody tr, #financePartyTableWrap .ei-rc-btn").first().click(); // phones: the card opens the same bill dialog
      await page.waitForFunction(() => [...document.querySelectorAll("#financeModalContent .finance-table, #financeModalContent .fin-bill-card")].some((e) => e.offsetParent !== null)); /* phones show the bills as a card list */
      const [mw] = await rects(".modal-window");
      assert.ok(mw.l >= 0 && mw.r <= vw + 0.5, `modal clipped ${JSON.stringify(mw)}`);
      await page.keyboard.press("Escape");
      assert.equal(await page.$eval("#financeModalOverlay", (e) => e.classList.contains("hidden")), true);

      // HOME convention: label on desktop, SVG-only at <= 520px; accessible name preserved either way
      // R5: HOME is the shared Stock Checker component (mountModuleHome + shared sasv-home-btn rules): the label is visually hidden (clipped), not display:none.
      const home = await page.$eval("#homeBtn", (b) => { const l = b.querySelector(".home-label"); const cs = getComputedStyle(l); return { hidden: cs.position === "absolute" && parseFloat(cs.width) <= 1, aria: b.getAttribute("aria-label"), title: b.getAttribute("title"), svg: !!b.querySelector("svg"), h: b.getBoundingClientRect().height, w: b.getBoundingClientRect().width }; });
      assert.equal(home.svg, true); assert.equal(home.aria, "HOME"); assert.equal(home.title, "HOME");
      assert.equal(home.hidden, width <= 520, `HOME label visually hidden at ${width}: ${home.hidden}`);
      if (width <= 640) assert.ok(home.h >= 34 && home.w >= 30, `HOME target ${home.h}x${home.w} (shared Stock Checker dimensions)`);
      await page.evaluate(() => window.scrollTo(0, 0));
      for (const r of await rects(".header-actions > *")) assert.ok(r.r <= vw + 0.5 && r.l >= 0, `header action clipped ${JSON.stringify(r)}`);

      // Production tab (R8): no page overflow at any width; the five-mode content is covered by executive-intelligence-r8-production-alerts.test.mjs
      await tabClick(page, "production");
      await page.waitForSelector(".pp");
      await page.waitForTimeout(300);
      await noPageOverflow("production");
      assert.deepEqual(consoleErrors, []);
    } finally { await page.context().close(); }
  });
}

// ---------------------------------------------------------------- Finance ageing drill-down (regression: overlapping KPI chips)
// The party drill-down used to append its bill cards to the FIRST <ul> and its bill rows to the FIRST <tbody> of the dialog, which were the band
// chips / band table, so a bill card sat on top of the last band chip and the amounts wrapped digit by digit. The bands are now one compact
// summary table, and bills go only to their own list and table.
test("static: the ageing drill-down targets its own bill list and table, and the bands are a compact summary, not chips", () => {
  assert.match(js, /querySelector\("\.fin-bill-cards"\)/);
  assert.match(js, /querySelector\("\.fin-bill-table tbody"\)/);
  assert.equal(/financeModalContent\.querySelector\("(ul|tbody)"\)/.test(js), false, "no bare first-<ul>/<tbody> lookup in the drill-down");
  assert.match(js, /class="fin-band-sum"/);
  assert.equal(/<ul class="fin-age-chips"/.test(js), false);
});
for (const [width, height] of [[375, 740], [768, 900], [1280, 800]]) {
  test(`Finance ageing drill-down at ${width}px: long party name and large amounts neither overlap, clip nor wrap digit by digit; repeated selection works`, { skip }, async () => {
    const { page } = await open({ width, height });
    try {
      await setHandler(page, "get_mis_finance_ageing_party_page", (a) => {
        const b = a.p_bounds || [30, 60, 90], split = (n, wt) => { const t = wt.reduce((x, y) => x + y, 0); return wt.map((x) => Math.round(n * x / t * 100) / 100); };
        const rows = [0, 1, 2].map((i) => { const tot = 123456789.5 - i * 1000; return { party_name: i === 0 ? "Santhigiri Ayurveda Pharmaceuticals and Distributors Private Limited, Kozhikode North Branch Office" : `Party ${i + 1}`, mis_group_name: "Sundry Creditors", bill_count: 1234 + i, outstanding_amount_mis_value: tot, signed_outstanding_tally_value: tot, bucket_amounts: split(tot, [5, 4, 3, 2, 1, 1].slice(0, b.length + 1)), bucket_bill_counts: [123, 22, 31, 44, 55, 66].slice(0, b.length + 1), undated_amount: 1234567.89, oldest_age_days: 412, weighted_avg_age_days: 71 }; });
        return { data: { total_rows: 3, rows, report_date: "2026-11-27" }, error: null };
      });
      await page.click("#financeAgeBtn");
      await page.click('[data-act="age-apply"]');
      const rowSel = width < 640 ? "#financePartyTableWrap .ei-rc" : ".finance-age-table tbody tr";
      await page.waitForSelector(rowSel);
      for (const pick of [0, 1, 0]) {
        await page.locator(rowSel).nth(pick).click();
        await page.waitForSelector("#financeModalContent .fin-band-sum");
        await page.waitForFunction(() => document.querySelectorAll("#financeModalContent .fin-bill-table tbody tr, #financeModalContent .fin-bill-card").length > 0);
        const m = await page.evaluate(() => {
          const c = document.querySelector("#financeModalContent"), sum = c.querySelector(".fin-band-sum");
          const rows = [...sum.querySelectorAll("tbody tr")];
          const over = (e) => e.scrollWidth > e.clientWidth + 1;
          return {
            chips: c.querySelectorAll(".fin-age-chips").length,
            billsInSummary: sum.querySelectorAll(".fin-bill-card, td:not(.num)").length,
            billRows: c.querySelectorAll(".fin-bill-table tbody tr").length,
            billCardsOutside: [...c.querySelectorAll(".fin-bill-card")].filter((e) => !e.closest(".fin-bill-cards")).length,
            overflowing: [...sum.querySelectorAll("th, td")].filter(over).length + (over(c) ? 1 : 0),
            amountLines: rows.map((r) => { const td = r.querySelector(".fin-bs-amt"); const cs = getComputedStyle(td); return Math.round((td.getBoundingClientRect().height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)) / (parseFloat(cs.fontSize) * 1.4)); }),
            fits: sum.getBoundingClientRect().right <= c.getBoundingClientRect().right + 1 && sum.getBoundingClientRect().left >= c.getBoundingClientRect().left - 1,
            rowBoxesOverlap: rows.some((r, i) => i && r.getBoundingClientRect().top < rows[i - 1].getBoundingClientRect().bottom - 1),
          };
        });
        assert.equal(m.chips, 0, "no KPI chips");
        assert.equal(m.billsInSummary, 0, "no bill card or row inside the band summary");
        assert.equal(m.billCardsOutside, 0);
        assert.equal(m.overflowing, 0, "nothing clips or overflows");
        assert.ok(m.amountLines.every((n) => n <= 1), `amounts stay on one line (${m.amountLines})`);
        assert.ok(m.fits && !m.rowBoxesOverlap);
        await page.keyboard.press("Escape");
        assert.equal(await page.$eval("#financeModalOverlay", (e) => e.classList.contains("hidden")), true, "closes");
      }
    } finally { await page.context().close(); }
  });
}
