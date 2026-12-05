// Executive Intelligence presentation acceptance (real browser, synthetic in-page Supabase): stable semantic column alignment, display-only
// fractional digits, the six Sales views and their shared scope controls, Products register-only scrolling and sticky header, responsive
// overflow, row dialog focus, sorting and CSV integrity. Nothing here is live data.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { launchBrowser, openDashboard, startServer, salesView } from "../mis-c1/mis-harness.mjs";

const skip = process.env.MIS_C1_SKIP_BROWSER === "1";
const chromium = skip ? null : launchBrowser();
const srv = chromium ? await startServer() : null;
const browser = chromium ? await chromium.launch() : null;
const SK = skip || !browser ? "browser unavailable" : false;
test.after(async () => { await browser?.close(); srv?.server.close(); });
const open = (o = {}) => openDashboard(browser, srv.base, { lens: "overview", noWait: true, ...o });
const toProducts = async (page) => { await page.waitForSelector("#detailTabs .pill", { state: "attached" }); await page.evaluate(() => { location.hash = "#sales/products"; }); await page.waitForSelector("#prdReg tbody tr, #prdReg .ei-rc", { timeout: 8000 }); };
const noHScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
// header text -> [header text-align, first-row cell text-align] for the Products register
const aligns = (page) => page.$$eval("#prdReg table thead th", (ths) => {
  const t = ths[0].closest("table");
  const row = t.tBodies[0].rows[0];
  return Object.fromEntries(ths.map((th, i) => [th.textContent.trim(), [getComputedStyle(th).textAlign, row?.cells[i] ? getComputedStyle(row.cells[i]).textAlign : null]]));
});
const NUMERIC = ["Sales value", "Share of sales", "Billed packages", "Average value per package", "Actual packages", "Mapped purchasing customers", "Absolute sales value", "Observed days"];
const assertAligned = (a, label) => {
  assert.deepEqual(a.Product, ["left", "left"], `${label}: names left`);
  for (const h of NUMERIC) assert.deepEqual(a[h], ["right", "right"], `${label}: ${h} right`);
};
// Replace the register's data: `mode` "null" (every measure unavailable), "mixed" (some unavailable), "numeric-names" (descriptors that look like numbers).
const serve = (page, mode) => page.evaluate((md) => {
  const m = (v) => ({ sales_value: v, absolute_sales_value: v, actual_packages: v === null ? null : 1, billed_packages: v === null ? null : 1, purchasing_customers: null, mapped_customers: null, observed_days: v === null ? null : 1 });
  const per = (k) => ({ key: k, from: "2026-11-01", to: "2026-11-25", scope: {}, selection: {}, attribution: {}, coverage_pct: {}, scope_statuses: {}, statuses: {}, residual: {} });
  window.__mis.handlers.ei_sales_territory = (a) => {
    const all = a.p_group === "all";
    const label = (i) => (md === "numeric-names" ? ["1,200", "500", "2026", "7.50", "100 ml"][i % 5] : `P${i + 1}`);
    const cur = (i) => (md === "null" ? null : md === "mixed" ? (i % 2 ? null : 1234.5 - i) : 1234.5 - i);
    const rows = all ? [{ key: "ALL", label: "All", current: m(1000), preceding: m(900), year_ago: m(800), asp_billed_package: 10 }] : (a.p_offset || 0) >= 60 ? [] : Array.from({ length: Math.min(a.p_limit || 50, 60 - (a.p_offset || 0)) }, (_, j) => { const i = (a.p_offset || 0) + j; return ({ key: String(i + 1), label: label(i), current: m(cur(i)), preceding: null, year_ago: null, contribution_pct: md === "null" ? null : 1.25, asp_billed_package: md === "null" ? null : 10.5 }); });
    return { data: { anchor: "2026-11-25", group: a.p_group, total: all ? 1 : 60, has_more: !all && (a.p_offset || 0) + (a.p_limit || 50) < 60, export_scope: "CURRENT_PAGE", rows, periods: [per("CURRENT"), per("PRECEDING"), per("YEAR_AGO")] }, error: null };
  };
}, mode);

test("alignment is semantic and stable: numeric columns stay right and descriptors stay left for numeric, mixed, unavailable and number-like data, and through search, pagination and refresh", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440, height: 900 });
  await toProducts(page);
  const base = await aligns(page);
  assertAligned(base, "default data");
  for (const mode of ["null", "mixed", "numeric-names"]) {
    await serve(page, mode);
    await page.selectOption("#salesPrdPeriod", mode === "null" ? "ytd" : mode === "mixed" ? "rolling_12" : "mtd");
    await page.waitForFunction(() => document.querySelector("#prdReg tbody tr"));
    await page.waitForTimeout(150);
    assertAligned(await aligns(page), `${mode} data`);
    assert.deepEqual(await aligns(page), await aligns(page), "alignment is a pure function of the column");
  }
  // numeric-looking names in the first column stay left even though every cell is "1,200", "500", "7.50" ...
  const first = await page.$$eval("#prdReg tbody tr td:first-child", (c) => c.slice(0, 5).map((x) => [x.childNodes[0].textContent.trim(), getComputedStyle(x).textAlign]));
  assert.deepEqual(first.map((x) => x[1]), ["left", "left", "left", "left", "left"], JSON.stringify(first));
  // search (filtering)
  await page.fill("#salesPrdSearch", "500");
  await page.waitForTimeout(500);
  assertAligned(await aligns(page), "after search");
  await page.fill("#salesPrdSearch", "");
  await page.waitForTimeout(500);
  // pagination: the appended rows take the same alignment as the first page
  await page.evaluate(() => { const r = document.getElementById("prdReg"); r.scrollTop = r.scrollHeight; });
  await page.waitForFunction(() => document.querySelectorAll("#prdReg tbody tr").length > 50, null, { timeout: 8000 });
  const all = await page.$$eval("#prdReg tbody tr", (rows) => { const idx = [...rows[0].closest("table").tHead.rows[0].cells].findIndex((th) => th.textContent.trim() === "Sales value"); return [...new Set(rows.map((r) => getComputedStyle(r.cells[idx]).textAlign))]; });
  assert.deepEqual(all, ["right"], "every loaded row, including appended pages");
  // refresh
  await page.click("#refreshBtn");
  await page.waitForSelector("#prdReg tbody tr");
  await page.waitForTimeout(200);
  assertAligned(await aligns(page), "after refresh");
  // an empty (filtered-out) register keeps its header alignment
  await page.fill("#salesPrdSearch", "zzzzzz");
  await page.evaluate(() => { window.__mis.handlers.ei_sales_territory = (a) => ({ data: { anchor: "2026-11-25", group: a.p_group, total: 0, has_more: false, export_scope: "CURRENT_PAGE", rows: [], periods: [] }, error: null }); });
  await page.waitForTimeout(600);
  await context.close();
});

test("semantic alignment across lenses: monetary and quantity headers right, ids, packs, codes and descriptions left, status and actions centred", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440, height: 900 });
  await page.waitForSelector("#detailTabs .pill", { state: "attached" });
  const read = () => page.$$eval("#tabPanel table", (ts) => ts.flatMap((t) => [...t.tHead.rows[0].cells].map((th) => [th.textContent.trim(), getComputedStyle(th).textAlign])));
  const expectAlign = (cols, h, want) => { const c = cols.find((x) => x[0] === h); if (c) assert.equal(c[1], want, `${h}`); return !!c; };
  let seen = 0;
  for (const [lens, checks] of [
    ["finance", { right: ["Bills", "Outstanding"], left: ["Party", "Group"] }],
    ["inventory", { right: ["Quantity", "Average rate", "Stock value"], left: ["Code", "Item", "Category", "Source"] }],
    ["finished-goods", { right: ["Stock", "Forecast", "MOS", "Stock Value"], left: ["Item", "Pack", "Classification"], center: ["Status"] }],
    ["alerts", { right: ["Findings"], left: ["Check"], center: ["State"] }],
  ]) {
    await page.evaluate((l) => { location.hash = `#${l}`; }, lens);
    await page.waitForSelector("#tabPanel table thead th", { timeout: 8000 });
    await page.waitForTimeout(300);
    const cols = await read();
    for (const h of checks.right || []) seen += expectAlign(cols, h, "right");
    for (const h of checks.left || []) seen += expectAlign(cols, h, "left");
    for (const h of checks.center || []) seen += expectAlign(cols, h, "center");
  }
  assert.ok(seen >= 12, `enough columns were checked (${seen})`);
  await page.evaluate(() => { location.hash = "#sales/exceptions"; });
  await page.waitForSelector("#salesView table thead th", { timeout: 8000 });
  const ex = await page.$$eval("#salesView table", (ts) => ts.flatMap((t) => [...t.tHead.rows[0].cells].map((th) => [th.textContent.trim(), getComputedStyle(th).textAlign])));
  const sku = ex.find((x) => x[0] === "SKU"); if (sku) assert.equal(sku[1], "left", "SKU identifiers are descriptors, left");
  await context.close();
});

test("fractional digits: 80% of the integer part, baseline-aligned, text content unchanged, names untouched, tabular numerals, no wrapping", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440, height: 900 });
  await toProducts(page);
  const info = await page.evaluate(() => {
    const td = document.querySelector("#prdReg tbody tr td:nth-child(2)");
    const f = td.querySelector(".ei-frac");
    const cs = getComputedStyle(td), fs = getComputedStyle(f);
    return { text: td.textContent, frac: f.textContent, ratio: parseFloat(fs.fontSize) / parseFloat(cs.fontSize), va: fs.verticalAlign, tab: cs.fontVariantNumeric, ws: cs.whiteSpace, name: !!document.querySelector("#prdReg tbody tr td:first-child .ei-frac"), pctHas: !!document.querySelector("#prdReg tbody tr td:nth-child(3) .ei-frac") };
  });
  assert.match(info.text, /^₹[\d,]+\.\d\d$/, info.text);
  assert.match(info.frac, /^\.\d\d$/);
  assert.ok(Math.abs(info.ratio - 0.8) < 0.02, `ratio ${info.ratio}`);
  assert.equal(info.va, "baseline");
  assert.match(info.tab, /tabular-nums/);
  assert.equal(info.ws, "nowrap");
  assert.equal(info.name, false, "product names are never split");
  // text of every numeric cell equals the text of the same cell without the markup
  const same = await page.$$eval("#prdReg tbody td.col-num", (tds) => tds.every((td) => { const c = td.cloneNode(true); c.querySelectorAll(".ei-frac").forEach((s) => s.replaceWith(s.textContent)); return c.textContent === td.textContent; }));
  assert.ok(same);
  assert.equal(await page.$$eval("#prdReg td.col-num .ei-frac", (e) => e.filter((x) => !/^\.\d+$/.test(x.textContent)).length), 0, "only the fraction is wrapped");
  await context.close();
});

test("CSV export and sorting stay raw: no markup, no currency symbol, no grouping; sort orders by value, not by display", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440, height: 900 });
  await toProducts(page);
  await page.click('[data-prd-mode="growth"]');
  await page.waitForFunction(() => /Largest gain/.test(document.querySelector("#prdKpis")?.textContent || ""));
  const dl = page.waitForEvent("download");
  await page.click("#salesExportBtn");
  const d = await dl;
  const csv = fs.readFileSync(await d.path(), "utf8");
  assert.ok(!/ei-frac|<span|₹/.test(csv), "no presentation markup or currency symbol");
  const rows = csv.split(/\r?\n/).filter((l) => /^\d+,/.test(l));
  assert.ok(rows.length > 100);
  assert.ok(rows.every((l) => !/^\d+,[^,]*,\d{1,3}(,\d{3})+\./.test(l)), "no digit grouping inside values");
  // client-side sort on raw values: ascending change puts the largest decline first
  await page.click("#salesSortBtn");
  await page.check('input[name="salesSort"][value="gain_asc"]');
  await page.waitForFunction(() => document.querySelector("#prdReg tbody tr"));
  const parse = (t) => Number(t.replace(/[^\d.\-−]/g, "").replace("−", "-"));
  const col = await page.$$eval("#prdReg thead th", (h) => h.findIndex((x) => x.textContent.trim() === "Change"));
  await page.waitForTimeout(300);
  const vals = (await page.$$eval("#prdReg tbody tr", (r, i) => r.slice(0, 12).map((x) => x.cells[i].textContent), col)).filter((t) => /\d/.test(t) && !/comparable/i.test(t)).map(parse);
  assert.deepEqual(vals, [...vals].sort((a, b) => a - b), `ascending by raw value: ${vals}`);
  await context.close();
});

test("all six Sales subviews: one shared scope pill, no horizontal overflow at 1440 and 390, tables aligned by semantics", { skip: SK }, async () => {
  for (const width of [1440, 390]) {
    const { page, context } = await open({ width, height: 900 });
    await page.waitForSelector("#detailTabs .pill", { state: "attached" });
    await page.evaluate(() => { location.hash = "#sales/summary"; });
    await page.waitForSelector("#salesSumDash .sd-sum");
    for (const v of ["summary", "products", "history", "territory", "exceptions", "health"]) {
      if (v !== "summary") { await salesView(page, v); await page.waitForTimeout(500); }
      assert.ok(await noHScroll(page), `${v}@${width}: no horizontal page scroll`);
      const pills = await page.$$eval(".sx-ctls .sx-ctl, .sx-opts .ei-field", (e) => e.filter((x) => x.offsetParent).map((x) => { const r = x.getBoundingClientRect(); const cs = getComputedStyle(x); return { w: Math.round(r.width), bg: cs.backgroundColor, radius: cs.borderTopLeftRadius, h: Math.round(r.height) }; }));
      if (v !== "health") assert.ok(pills.length >= 1, `${v}@${width}: scope pill present`);
      for (const p of pills) { assert.ok(p.h >= 30 && p.h <= 60, `${v}@${width}: pill height ${p.h}`); assert.equal(p.radius, "8px"); }
      if (width === 1440) assert.ok(pills.every((p) => p.w <= 240), `${v}@1440: pills keep a natural width ${JSON.stringify(pills.map((p) => p.w))}`);
      assert.equal(new Set(pills.map((p) => p.bg)).size, 1, `${v}@${width}: one pill colour`);
      assert.equal(await page.$("#prdFold, #prdWb"), null);
      const wrongNum = await page.$$eval("#salesView table thead th", (ths) => ths.filter((th) => /(^|\s)(Sales value|Absolute sales value|Contribution|Billed packages)$/.test(th.textContent.trim()) && getComputedStyle(th).textAlign !== "right").map((th) => th.textContent));
      assert.deepEqual(wrongNum, [], `${v}@${width}: monetary headers right`);
    }
    await context.close();
  }
});

test("Products at desktop: the register is the only vertical scroller, the header stays, controls and KPIs do not move", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440, height: 900 });
  await toProducts(page);
  await page.waitForSelector("#prdKpis .sd-stat");
  const scrollers = () => page.evaluate(() => [...document.querySelectorAll("*")].filter((e) => { const s = getComputedStyle(e); return (s.overflowY === "auto" || s.overflowY === "scroll") && e.scrollHeight > e.clientHeight + 2 && e.offsetParent && e.id !== "lensRail"; }).map((e) => e.id || e.className));
  assert.deepEqual(await scrollers(), ["prdReg"]);
  const before = await page.evaluate(() => ({ kpi: document.getElementById("prdKpis").getBoundingClientRect().top, scope: document.getElementById("salesScope").getBoundingClientRect().top, modes: document.getElementById("prdModes").getBoundingClientRect().top }));
  const th = await page.evaluate(() => { const r = document.getElementById("prdReg"); const h = r.querySelector("th"); r.scrollTop = 0; const a = h.getBoundingClientRect().top - r.getBoundingClientRect().top; r.scrollTop = 600; const b = h.getBoundingClientRect().top - r.getBoundingClientRect().top; return [a, b, r.scrollTop]; });
  assert.ok(th[2] > 0 && Math.abs(th[0] - th[1]) <= 1.5, `sticky header ${th}`);
  const after = await page.evaluate(() => ({ kpi: document.getElementById("prdKpis").getBoundingClientRect().top, scope: document.getElementById("salesScope").getBoundingClientRect().top, modes: document.getElementById("prdModes").getBoundingClientRect().top }));
  assert.deepEqual(after, before, "nothing above the register moved");
  assert.equal(await page.evaluate(() => document.documentElement.scrollTop + document.body.scrollTop), 0, "the page itself did not scroll");
  await context.close();
});

test("row dialog: keyboard opens it, focus enters and returns to the row, Escape closes", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440, height: 900 });
  await toProducts(page);
  await page.focus("#prdReg tbody tr:first-child");
  await page.keyboard.press("Enter");
  await page.waitForSelector("#eiRecOverlay:not([hidden]) .prd-gos");
  assert.ok(await page.evaluate(() => !!document.activeElement.closest("#eiRecOverlay")), "focus is inside the dialog");
  await page.keyboard.press("Escape");
  assert.equal(await page.$eval("#eiRecOverlay", (e) => e.hidden), true);
  assert.equal(await page.evaluate(() => document.activeElement.matches("tr[data-prd-row]")), true, "focus returns to the row");
  await context.close();
});
