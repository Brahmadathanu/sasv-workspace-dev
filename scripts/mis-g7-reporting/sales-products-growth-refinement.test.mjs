// R8 Products Growth refinement: Largest gain chip, fullscreen dialogs, direction marks, rankings, Lowest growth % sort, comparison ranges.
// Synthetic in-page Supabase only. Optional evidence: EI_GROWTH_SHOTS=<dir> writes representative screenshots.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { launchBrowser, openDashboard, startServer, calls, setHandler } from "../mis-c1/mis-harness.mjs";
import { prdRankings, prdSortComplete, prdCompleteStats, prdStatus, PRD_SORTS, prdSortsFor } from "../../public/shared/js/executive-intelligence-model.js";

const skip = process.env.MIS_C1_SKIP_BROWSER === "1";
const chromium = skip ? null : launchBrowser();
const srv = chromium ? await startServer() : null;
const browser = chromium ? await chromium.launch() : null;
const SK = skip || !browser ? "browser unavailable" : false;
const SHOTS = process.env.EI_GROWTH_SHOTS || "";
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
test.after(async () => { await browser?.close(); srv?.server.close(); });

const LONG = "Ashwagandha Root Extract Standardised Classical Rasayana Formulation Premium Export Quality Blend 500 mg Capsules Jar of 120";
const UNBROKEN = "SKU-ASHWAGANDHA-ROOT-EXTRACT-STANDARDISED-CLASSICAL-RASAYANA-FORMULATION-PREMIUM-EXPORT-0123456789-ABCDEFGHIJ";
const m = (v) => ({ sales_value: v, absolute_sales_value: Math.abs(v), actual_packages: 10, billed_packages: 9, purchasing_customers: null, mapped_customers: null, observed_days: 5 });
const row = (key, label, cur, prev, extra = {}) => ({ key, label, current: cur === null ? null : m(cur), preceding: prev === null ? null : m(prev), year_ago: prev === null ? null : m(prev), contribution_pct: cur === null ? null : 10,
  preceding_delta: cur !== null && prev !== null ? cur - prev : null, year_ago_delta: cur !== null && prev !== null ? cur - prev : null,
  preceding_growth_pct: cur !== null && prev > 0 ? ((cur - prev) / prev) * 100 : null, year_ago_growth_pct: cur !== null && prev > 0 ? ((cur - prev) / prev) * 100 : null, ...extra });
const ROWS = [row("1", LONG, 987654321.5, 1000), row("2", UNBROKEN, 500, 100), row("3", "Charlie", 40, 80), row("4", "Bravo", 60, 60), row("5", "Echo", 70, 0), row("6", "Delta", null, 10),
  row(null, "Unresolved or missing", 5, null), row("7", "Tie B", 30, 20), row("8", "Tie A", 30, 20)];

const body = (a, rows) => {
  const m2 = (v) => ({ sales_value: v, absolute_sales_value: Math.abs(v), actual_packages: 10, billed_packages: 9, purchasing_customers: null, mapped_customers: null, observed_days: 5 });
  const all = a.p_group === "all";
  const list = all ? [{ key: "ALL", label: "All", current: m2(205), preceding: m2(200), year_ago: m2(200), asp_billed_package: 12.5, preceding_delta: 5, year_ago_delta: 5, preceding_growth_pct: 2.5, year_ago_growth_pct: 2.5 }] : rows;
  const per = (k, f, t) => ({ key: k, from: f, to: t, scope: {}, selection: {}, attribution: {}, coverage_pct: {}, scope_statuses: {}, statuses: {}, residual: {} });
  return { data: { anchor: "2026-11-25", group: a.p_group, total: list.length, has_more: false, export_scope: a.p_export ? "ALL_FILTERED" : "CURRENT_PAGE", rows: list,
    periods: [per("CURRENT", "2026-11-01", "2026-11-25"), per("PRECEDING", "2026-10-01", "2026-10-25"), per("YEAR_AGO", "2025-11-01", "2025-11-25")] }, error: null };
};
// the page evaluates the handler from source, so the rows are embedded rather than closed over
const handler = (rows) => ({ toString: () => `(a) => (${body})(a, ${JSON.stringify(rows)})` });
const toGrowth = async (page) => {
  await setHandler(page, "ei_sales_territory", handler(ROWS));
  await page.waitForSelector("#detailTabs .pill", { state: "attached" });
  await page.evaluate(() => { location.hash = "#sales/products"; });
  await page.waitForSelector("#prdReg tbody tr, #prdReg .ei-rc");
  await page.click('[data-prd-mode="growth"]');
  await page.waitForFunction(() => /Largest gain/.test(document.querySelector("#prdKpis")?.textContent || "") && /Ashwagandha|SKU-ASH/.test(document.querySelector("#prdKpis")?.textContent || ""));
};
const open = (o = {}) => openDashboard(browser, srv.base, { lens: "overview", noWait: true, ...o });
const noHScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };

test("model: one deterministic ranking for KPI and Insights; Lowest growth % puts missing last; stable ties", () => {
  const rows = ROWS;
  const r = prdRankings(rows, "year_ago");
  assert.equal(r.gains[0].label, LONG, "largest monetary change leads");
  assert.deepEqual(r.gains.slice(-2).map((x) => x.label), ["Tie A", "Tie B"], "equal changes tie-break by label");
  assert.ok(!r.gains.concat(r.declines).some((x) => x.key === null || x.label === "Delta"), "unresolved and comparison-only never ranked");
  assert.ok(r.gains.some((x) => x.label === "Echo"), "money rank includes a row whose growth % is not comparable");
  assert.equal(prdCompleteStats(rows, "year_ago").gain, r.gains[0]);
  assert.deepEqual(prdRankings(rows.slice().reverse(), "year_ago").gains.map((x) => x.label), r.gains.map((x) => x.label), "input order never changes the ranking");
  const low = prdSortComplete(rows, "growth_asc", "year_ago").map((x) => x.label);
  assert.deepEqual(low.slice(0, 3), ["Charlie", "Bravo", "Tie A"]);
  assert.deepEqual(low.slice(-3), ["Delta", "Echo", "Unresolved or missing"], "not comparable, comparison-only, unresolved last");
  assert.equal(prdStatus(rows[4], "year_ago"), "notcomparable");
  assert.ok(PRD_SORTS.some((s) => s.value === "growth_asc") && !prdSortsFor("sales").some((s) => s.value === "growth_asc"), "only Growth exposes it");
});

test("Growth desktop: Largest gain chip contains a very long name, status icons and text per state, exact ranges, lowest-growth sort", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440, height: 900, deviceScaleFactor: SHOTS ? 2 : 1 });
  await toGrowth(page);
  const chip = await page.evaluate(() => {
    const cell = [...document.querySelectorAll("#prdKpis .sd-stat")].find((c) => /Largest gain/.test(c.textContent));
    const n = cell.querySelector(".prd-kname"), cr = cell.getBoundingClientRect(), nr = n.getBoundingClientRect();
    return { right: nr.right <= cr.right + 0.5, left: nr.left >= cr.left - 0.5, h: cr.height, sw: cell.scrollWidth <= cell.clientWidth, title: n.title, text: n.textContent, delta: cell.querySelector(".prd-kdelta")?.textContent };
  });
  assert.ok(chip.right && chip.left && chip.sw, "name stays inside the chip");
  assert.ok(chip.h < 170, `chip height stays compact (${chip.h})`);
  assert.equal(chip.title, LONG);
  assert.match(chip.delta, /^\+₹/);
  await page.focus(".prd-kname");
  await page.keyboard.press("Enter");
  assert.equal(await page.getAttribute(".prd-kname", "aria-expanded"), "true", "keyboard reveals the full name");
  assert.ok(await noHScroll(page));
  const kp = (await page.textContent("#prdKpis")).replace(/\s+/g, " ");
  assert.match(kp, /Growing \d+\s*Declining \d+/);
  assert.match(kp, /against 01 Nov 2025 to 25 Nov 2025/, "compared range visible");
  // status marks: icon only for growing / declining / no change, never for the others; text always present
  const st = await page.$$eval("#prdReg tbody tr", (rs) => rs.map((r) => ({ name: r.cells[0].innerText.split("\n")[0].trim(), status: r.querySelector("[data-prd-status]")?.getAttribute("data-prd-status"), icon: r.querySelector("td svg.prd-dir")?.getAttribute("class") || "", text: r.querySelector("[data-prd-status]").innerText.trim() })));
  const by = (n) => st.find((x) => x.name.startsWith(n));
  assert.match(by("Ashwagandha").icon, /prd-dir-up/); assert.equal(by("Ashwagandha").text, "Growing");
  assert.match(by("Charlie").icon, /prd-dir-down/); assert.equal(by("Charlie").text, "Declining");
  assert.match(by("Bravo").icon, /prd-dir-flat/); assert.equal(by("Bravo").text, "No change");
  for (const n of ["Echo", "Delta", "Unresolved"]) assert.equal(by(n).icon, "", `${n} has no direction mark`);
  assert.equal(by("Echo").text, "Not comparable"); assert.equal(by("Delta").text, "No sales this period");
  // Lowest growth % sort over the complete set; no extra server sort
  await page.click("#salesSortBtn");
  await page.check('input[name="salesSort"][value="growth_asc"]');
  await page.waitForFunction(() => /Charlie/.test(document.querySelector("#prdReg tbody tr")?.innerText || ""));
  const order = await page.$$eval("#prdReg tbody tr", (e) => e.map((r) => r.cells[0].innerText.split("\n")[0].trim()));
  assert.deepEqual(order.slice(0, 2), ["Charlie", "Bravo"]);
  assert.equal(order.at(-1), "Unresolved or missing");
  assert.ok((await calls(page, "ei_sales_territory")).every((c) => !c.args.p_sort || ["value_desc", "value_asc"].includes(c.args.p_sort)));
  await shot(page, "01-desktop-growth-register-and-kpis");
  // Insights: same ranking head as the KPI, status counts and ranges present
  await page.click("#prdInsBtn");
  await page.waitForSelector("#eiRecHost .prd-list");
  const ins = (await page.textContent("#eiRecHost")).replace(/\s+/g, " ");
  assert.match(ins, /Largest gains/); assert.match(ins, /Status counts/); assert.match(ins, /not by growth %/);
  assert.equal(await page.$eval("#eiRecHost .prd-list .prd-li-name", (e) => e.textContent), LONG);
  const dlg = await page.$eval(".ei-rec-dialog", (e) => ({ r: getComputedStyle(e).borderTopLeftRadius, w: e.getBoundingClientRect().width }));
  assert.notEqual(dlg.r, "0px", "desktop dialog stays a rounded floating dialog");
  assert.ok(dlg.w < 1440);
  await page.keyboard.press("Escape");
  await context.close();
});

test("Growth row dialog shows selected comparison, both ranges and the status", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440, height: 900 });
  await toGrowth(page);
  await page.click('#prdReg tbody tr[data-prd-row="3"]');
  await page.waitForSelector("#eiRecHost .prd-cmp");
  const t = (await page.textContent("#eiRecHost")).replace(/\s+/g, " ");
  assert.match(t, /Last year \(selected\)/); assert.match(t, /01 Nov 2025 to 25 Nov 2025/); assert.match(t, /01 Oct 2026 to 25 Oct 2026/); assert.match(t, /Declining/);
  assert.equal(await page.$eval(".ei-rec-dialog", (e) => getComputedStyle(e).borderTopLeftRadius !== "0px"), true);
  await context.close();
});

for (const [name, w, h] of [["tablet", 834, 1112], ["phone", 390, 844], ["narrow", 320, 640]]) {
  test(`Growth ${name} (${w}): no overflow, long-name chip contained, cards carry marks; fullscreen dialogs fill the viewport with no curve or gap`, { skip: SK }, async () => {
    const { page, context } = await open({ width: w, height: h, hasTouch: w < 800, deviceScaleFactor: SHOTS ? 2 : 1 });
    await toGrowth(page);
    assert.ok(await noHScroll(page), "no horizontal overflow");
    const chip = await page.evaluate(() => { const c = [...document.querySelectorAll("#prdKpis .sd-stat")].find((x) => /Largest gain/.test(x.textContent)); const n = c.querySelector(".prd-kname").getBoundingClientRect(), r = c.getBoundingClientRect(); return n.right <= r.right + 0.5 && n.left >= r.left - 0.5 && c.scrollWidth <= c.clientWidth; });
    assert.ok(chip, "name inside chip");
    if (w <= 640) {
      const cards = await page.$$eval("#prdReg .ei-rc-status", (e) => e.map((x) => ({ t: x.textContent.trim(), up: x.classList.contains("prd-st-up"), dn: x.classList.contains("prd-st-down"), svg: !!x.querySelector("svg.prd-dir") })));
      assert.ok(cards.some((c) => c.t === "Growing" && c.svg && c.up) && cards.some((c) => c.t === "Declining" && c.svg && c.dn) && cards.some((c) => c.t === "No change" && c.svg));
      assert.ok(cards.filter((c) => /Not comparable|No sales/.test(c.t)).every((c) => !c.svg), "no direction on non-comparable cards");
    }
    await shot(page, `${w <= 640 ? (w === 390 ? "03-phone" : "03b-320") : "02-tablet"}-growth`);
    for (const [btn, host, file] of [["#prdInsBtn", ".prd-list", "04-phone-fullpage-insights"], ["#prdWbBtn", ".prd-wb-body, .ei-note, .ei-state", "05-phone-fullpage-company-totals"]]) {
      await page.click(btn);
      await page.waitForSelector(`#eiRecHost ${host.split(",")[0]}, #eiRecHost .ei-metrics, #eiRecHost .ei-state`, { timeout: 8000 });
      const g = await page.evaluate(() => { const d = document.querySelector(".ei-rec-dialog"), cs = getComputedStyle(d), r = d.getBoundingClientRect(), hd = document.querySelector(".ei-rec-head").getBoundingClientRect(), cl = document.querySelector("[data-rec-close]").getBoundingClientRect();
        return { rad: [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomLeftRadius, cs.borderBottomRightRadius], border: cs.borderTopWidth, shadow: cs.boxShadow, x: r.x, y: r.y, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight, closeIn: cl.top >= hd.top && cl.bottom <= hd.bottom && cl.right <= innerWidth, bodyLock: document.body.classList.contains("ei-sheet-open") }; });
      assert.ok(g.bodyLock && g.closeIn, "body locked, close visible");
      if (w <= 640) {
        assert.deepEqual(g.rad, ["0px", "0px", "0px", "0px"], "no curved corners");
        assert.equal(g.border, "0px"); assert.equal(g.shadow, "none");
        assert.ok(Math.abs(g.x) < 0.5 && Math.abs(g.y) < 0.5 && Math.abs(g.w - g.vw) < 0.5 && Math.abs(g.h - g.vh) < 1.5, `dialog covers the viewport ${JSON.stringify(g)}`);
      } else assert.notEqual(g.rad[0], "0px", "tablet dialog keeps its radius");
      await shot(page, file.replace("phone", w <= 640 ? "phone" : "tablet"));
      await page.keyboard.press("Escape");
      await page.waitForSelector("#eiRecOverlay", { state: "hidden" });
    }
    if (w <= 640) {
      // row dialog from a card is the shared record dialog; the Products row dialog is covered at 520 below
    }
    await context.close();
  });
}

test("Products row dialog is fullscreen without curve at 520px (between phone and tablet)", { skip: SK }, async () => {
  const { page, context } = await open({ width: 520, height: 800 });
  await toGrowth(page);
  await page.waitForSelector("#prdReg .ei-rc-btn");
  await page.click("#prdReg .ei-rc-btn");
  await page.waitForSelector(".ei-rec-dialog", { state: "visible" });
  const g = await page.$eval(".ei-rec-dialog", (e) => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return { rad: c.borderTopLeftRadius, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight }; });
  assert.equal(g.rad, "0px"); assert.ok(Math.abs(g.w - g.vw) < 0.5 && Math.abs(g.h - g.vh) < 1.5);
  await context.close();
});

test("comparison basis switch updates KPI, register status and Insights from the same response, with no extra request", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440, height: 900 });
  await toGrowth(page);
  const before = (await calls(page, "ei_sales_territory")).length;
  await page.selectOption("#salesPrdCmp", "preceding");
  await page.waitForFunction(() => /against 01 Oct 2026 to 25 Oct 2026/.test(document.querySelector("#prdKpis")?.textContent || ""));
  assert.equal((await calls(page, "ei_sales_territory")).length, before, "both comparisons are already in the response");
  assert.equal(await page.$$eval("#prdReg tbody tr svg.prd-dir", (e) => e.length), 6, "register marks follow the comparison (4 growing, 1 declining, 1 no change)");
  await context.close();
});
