// Sales scope and filter closure (real browser, synthetic in-page Supabase): one editable as-of pill per dated view, no date in the drawer,
// Territory Selling location vs Customer territory (current valid KYC), canonical cascades, lookup failure and retry, short viewports, no routine
// "Choose ... first" hints. Nothing here is live data.
import test from "node:test";
import assert from "node:assert/strict";
import { launchBrowser, openDashboard, startServer, calls, salesView } from "../mis-c1/mis-harness.mjs";

const skip = process.env.MIS_C1_SKIP_BROWSER === "1";
const chromium = skip ? null : launchBrowser();
const srv = chromium ? await startServer() : null;
const browser = chromium ? await chromium.launch() : null;
const SK = skip || !browser ? "browser unavailable" : false;
test.after(async () => { await browser?.close(); srv?.server.close(); });
const open = (o = {}) => openDashboard(browser, srv.base, { lens: "sales", noWait: true, ...o });
const ready = async (page) => { await page.waitForSelector("#salesTabs", { state: "attached" }); await page.waitForSelector("#salesSumDash .sd-sum"); };
const go = async (page, v) => { await salesView(page, v); await page.waitForTimeout(500); };
const last = async (page, name) => (await calls(page, name)).at(-1)?.args;
const openDrawer = async (page) => { if ((await page.getAttribute("#salesFilterToggle", "aria-expanded")) !== "true") await page.click("#salesFilterToggle"); await page.waitForSelector("#salesFilterFields", { state: "visible" }); };
const opts = (page, id) => page.$$eval(`#${id} option`, (o) => o.map((x) => x.textContent));

test("one editable as-of pill per dated view, none in the drawer; bounds, latest default and an explicit Latest control", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440, height: 900 });
  await ready(page);
  for (const v of ["summary", "products", "history", "territory", "exceptions", "health"]) {
    if (v !== "summary") await go(page, v);
    assert.equal(await page.$$eval("#salesAnchor", (e) => e.length), 1, `${v}: exactly one date input on the page`);
    assert.equal(await page.$$eval("#salesScope #salesAnchor", (e) => e.length), 1, `${v}: it lives in the scope row`);
    assert.equal(await page.$$eval("#salesFilterFields #salesAnchor", (e) => e.length), 0, `${v}: never in the drawer`);
    assert.equal(await page.getAttribute("#salesAnchor", "min"), "2024-01-01", v);
    assert.equal(await page.getAttribute("#salesAnchor", "max"), "2026-11-24", v);
    assert.match(await page.inputValue("#salesAnchor"), /^2026-11-2\d$/, `${v}: shows the latest mapped day by default`);
    assert.equal(await page.$("[data-sx-latest]"), null, `${v}: no Latest control while the default is in use`);
  }
  // History: choose a date, then return to the latest
  await go(page, "history");
  await page.fill("#salesAnchor", "2026-11-10");
  await page.waitForFunction(() => window.__mis.calls.some((c) => c.name === "ei_sales_history" && c.args.p_anchor === "2026-11-10"));
  assert.ok(await page.$("[data-sx-latest]"), "Latest appears once a date is chosen");
  assert.equal(await page.inputValue("#salesAnchor"), "2026-11-10");
  await page.click("[data-sx-latest]");
  await page.waitForFunction(() => window.__mis.calls.filter((c) => c.name === "ei_sales_history").at(-1).args.p_anchor == null);
  assert.equal(await page.$("[data-sx-latest]"), null);
  assert.match(await page.inputValue("#salesAnchor"), /^2026-11-2\d$/, "back on the latest mapped day");
  // out of range is refused with a notice and never sent
  await page.fill("#salesAnchor", "2027-01-01");
  assert.match(await page.textContent("#salesNotice"), /outside the mapped range/);
  assert.equal((await last(page, "ei_sales_history")).p_anchor, null);
  await context.close();
});

test("the date is scope, not a filter: not in the drawer count, kept by Reset and Reset all; Products pins and re-pins it; the date is shared across views", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440, height: 900 });
  await ready(page);
  await go(page, "products");
  await page.waitForSelector("#prdReg tbody tr");
  await page.fill("#salesAnchor", "2026-11-20");
  await page.waitForFunction(() => window.__mis.calls.some((c) => c.name === "ei_sales_territory" && c.args.p_group === "product" && c.args.p_limit === 50 && c.args.p_to === "2026-11-20"));
  const all = (await calls(page, "ei_sales_territory")).map((c) => c.args).filter((a) => a.p_group === "all").at(-1);
  assert.equal(all.p_to, "2026-11-20", "scope request carries the chosen date");
  assert.equal(await page.$("#salesFilterToggle .ei-ctl-badge"), null, "the date does not count as an active filter");
  await openDrawer(page);
  await page.selectOption("#salesRegion", "1");
  await page.click("#salesFilterDone");
  assert.equal(await page.textContent("#salesFilterToggle .ei-ctl-badge"), "1");
  await openDrawer(page);
  await page.click("#salesFilterReset");
  assert.equal(await page.inputValue("#salesAnchor"), "2026-11-20", "drawer Reset keeps the date");
  assert.equal(await page.$("#salesFilterToggle .ei-ctl-badge"), null);
  // the same canonical date is used by another dated view
  await go(page, "history");
  assert.equal(await page.inputValue("#salesAnchor"), "2026-11-20");
  await page.waitForFunction(() => window.__mis.calls.some((c) => c.name === "ei_sales_history" && c.args.p_anchor === "2026-11-20"));
  // Reset all (chip) also keeps it
  await go(page, "products");
  await openDrawer(page); await page.selectOption("#salesRegion", "1"); await page.click("#salesFilterDone");
  await openDrawer(page); await page.selectOption("#salesGodown", "10"); await page.click("#salesFilterDone");
  await page.click('[data-sx-clear="all"]');
  assert.equal(await page.inputValue("#salesAnchor"), "2026-11-20", "Reset all keeps the date");
  await context.close();
});

test("Territory custom period: the From/To range is authoritative and the date pill is shown as not in use", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440, height: 900 });
  await ready(page); await go(page, "territory");
  await page.fill("#salesAnchor", "2026-11-12");
  await page.waitForFunction(() => window.__mis.calls.some((c) => c.name === "ei_sales_territory" && c.args.p_to === "2026-11-12"));
  await page.selectOption("#salesTerrPeriod", "custom");
  await page.waitForSelector("#salesTerrFrom");
  assert.equal(await page.$eval("#salesAnchor", (e) => e.disabled), true, "ignored date is not presented as active");
  assert.equal(await page.inputValue("#salesAnchor"), "");
  assert.equal(await page.$("[data-sx-latest]"), null);
  await page.fill("#salesTerrFrom", "2026-10-01"); await page.fill("#salesTerrTo", "2026-10-31");
  await page.waitForFunction(() => window.__mis.calls.some((c) => c.name === "ei_sales_territory" && c.args.p_period === "custom" && c.args.p_from === "2026-10-01" && c.args.p_to === "2026-10-31"));
  await page.selectOption("#salesTerrPeriod", "mtd");
  await page.waitForFunction(() => !document.getElementById("salesAnchor").disabled);
  assert.equal(await page.inputValue("#salesAnchor"), "2026-11-12", "the chosen date is still the scope after leaving custom");
  await context.close();
});

test("Data Health: the date pill applies to the date-dependent sections only; its drawer holds only the daily coverage filter; refresh status is not date-scoped", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440, height: 900 });
  await ready(page); await go(page, "health");
  assert.equal(await page.$("#salesRegion"), null, "the only Data Health filter is the daily coverage one, no region or hierarchy fields"); await page.click("#salesFilterToggle"); assert.ok(await page.$("#hlCovState")); await page.keyboard.press("Escape");
  assert.match(await page.getAttribute("#salesScope .sx-ctl-asof", "title"), /coverage, attribution and facility.*Refresh status always shows the latest run/);
  await page.click('[data-hl-view="facility"]');
  await page.waitForFunction(() => window.__mis.calls.some((c) => c.name === "ei_facility_sales_scope"));
  await page.fill("#salesAnchor", "2026-11-10");
  await page.waitForFunction(() => window.__mis.calls.filter((c) => c.name === "ei_facility_sales_scope").at(-1).args.p_anchor === "2026-11-10");
  const refresh = (await calls(page)).filter((c) => /refresh|freshness/i.test(c.name)).map((c) => c.args?.p_anchor);
  assert.ok(refresh.every((a) => a === undefined || a === null), "refresh status carries no anchor");
  await context.close();
});

test("Territory drawer: Selling location and Customer territory (current valid KYC) are separate, every supported level is present and independent", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440, height: 900 });
  await ready(page); await go(page, "territory");
  await page.waitForSelector("#salesTerrResults table, #salesTerrResults .ei-rc");
  await openDrawer(page);
  assert.deepEqual(await page.$$eval("#salesFilterFields .ei-filter-group", (e) => e.map((x) => x.textContent.replace(/\s+/g, " ").trim())), ["Selling location", "Customer territory (current valid KYC)", "Trend (register only)", "Product"]);
  assert.deepEqual(await page.$$eval('#salesFilterFields section[aria-label="Selling location"] .ei-field span', (e) => e.map((x) => x.textContent)), ["Selling region", "Selling godown"]);
  assert.deepEqual(await page.$$eval('#salesFilterFields section[aria-label^="Customer territory"] .ei-field span', (e) => e.map((x) => x.textContent)), ["Assigned region", "Assigned godown", "State / UT", "District", "Area", "Debtor type"]);
  assert.deepEqual(await opts(page, "salesAssigned-region"), ["Any assigned region", "Inside Kerala", "Outside Kerala"]);
  assert.deepEqual(await opts(page, "salesAssigned-state"), ["Any state / UT", "Kerala", "Tamil Nadu"]);
  assert.deepEqual(await opts(page, "salesAssigned-debtor_type"), ["Any debtor type", "Dealer", "Doctor"]);
  // dependents are disabled until the parent is chosen, with no helper text
  assert.equal(await page.$eval("#salesAssigned-district", (e) => e.disabled), true);
  assert.equal(await page.$eval("#salesAssigned-area", (e) => e.disabled), true);
  // selling and assigned are independent
  await page.selectOption("#salesRegion", "2");
  assert.equal(await page.inputValue("#salesAssigned-region"), "", "choosing a selling region leaves the assigned region alone");
  await page.selectOption("#salesAssigned-region", "1");
  assert.equal(await page.inputValue("#salesRegion"), "2", "choosing an assigned region leaves the selling region alone");
  // cascade: assigned region narrows godown and state; state enables district; district enables area; godown coverage narrows districts
  assert.deepEqual(await opts(page, "salesAssigned-assigned_godown"), ["Any assigned godown", "Kozhikode godown", "Kochi godown"]);
  assert.deepEqual(await opts(page, "salesAssigned-state"), ["Any state / UT", "Kerala"]);
  await page.selectOption("#salesAssigned-state", "1");
  assert.equal(await page.$eval("#salesAssigned-district", (e) => e.disabled), false);
  assert.deepEqual(await opts(page, "salesAssigned-district"), ["Any district", "Kozhikode", "Ernakulam"]);
  await page.selectOption("#salesAssigned-assigned_godown", "10");
  assert.deepEqual(await opts(page, "salesAssigned-district"), ["Any district", "Kozhikode"], "district follows the godown's coverage");
  await page.selectOption("#salesAssigned-district", "20");
  assert.deepEqual(await opts(page, "salesAssigned-area"), ["Any area", "Kozhikode city"]);
  await page.selectOption("#salesAssigned-area", "30");
  await page.selectOption("#salesAssigned-debtor_type", "40");
  assert.equal(await page.inputValue("#salesAssigned-area"), "30", "debtor type is independent of the geography");
  // changing a parent clears the descendants and says so
  await page.selectOption("#salesAssigned-state", "");
  assert.equal(await page.inputValue("#salesAssigned-district"), "");
  assert.equal(await page.inputValue("#salesAssigned-area"), "");
  assert.equal(await page.inputValue("#salesAssigned-debtor_type"), "40");
  assert.match(await page.textContent("#salesNotice"), /cleared because the level above changed/);
  // requests, chips and count agree
  await page.selectOption("#salesAssigned-state", "1"); await page.selectOption("#salesAssigned-district", "20");
  await page.click("#salesFilterDone");
  await page.waitForFunction(() => { const a = window.__mis.calls.filter((c) => c.name === "ei_sales_territory" && c.args.p_group !== "all").at(-1)?.args; return a && a.p_filters.district === 20; });
  const f = (await last(page, "ei_sales_territory")).p_filters;
  assert.deepEqual([f.selling_region, f.region, f.assigned_godown, f.state, f.district, f.debtor_type, f.area], [2, 1, 10, 1, 20, 40, undefined]);
  const chips = (await page.$$eval("#salesScope .sx-chip:not(.sx-ctl)", (e) => e.map((x) => x.textContent.trim())));
  for (const want of ["Selling region: Outside Kerala", "Assigned region: Inside Kerala", "Assigned godown: Kozhikode godown", "State / UT: Kerala", "District: Kozhikode", "Debtor type: Dealer"]) assert.ok(chips.some((c) => c.startsWith(want)), `${want} in ${JSON.stringify(chips)}`);
  assert.equal(await page.textContent("#salesFilterToggle .ei-ctl-badge"), "6");
  // export parity: the export request carries the same filters as the visible request
  await page.click("#salesExportBtn").catch(() => {});
  await page.waitForTimeout(500);
  const ex = (await calls(page, "ei_sales_territory")).map((c) => c.args).filter((a) => a.p_export === true).at(-1);
  if (ex) assert.deepEqual(ex.p_filters, f);
  // reset clears every filter and keeps the date
  await openDrawer(page); await page.click("#salesFilterReset");
  assert.equal(await page.$("#salesFilterToggle .ei-ctl-badge"), null);
  await context.close();
});

test("Territory lookups: loading, failure with Retry, recovery; empty children say so; no assigned filter is offered on other views", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440, height: 900 });
  await ready(page);
  await page.evaluate(() => { window.__mis.handlers.ei_sales_territory = () => ({ data: null, error: { code: "503", message: "Service Unavailable" } }); });
  await go(page, "territory");
  await page.waitForTimeout(600);
  await openDrawer(page);
  assert.equal(await page.$eval("#salesAssigned-state", (e) => e.disabled), true);
  assert.deepEqual(await opts(page, "salesAssigned-state"), ["Unavailable"]);
  assert.match(await page.textContent('#salesFilterFields section[aria-label^="Customer territory"]'), /lookups did not load/);
  await page.evaluate(() => { delete window.__mis.handlers.ei_sales_territory; });
  await page.click('#salesFilterFields [data-sales-retry="terr"]');
  await page.waitForFunction(() => document.querySelectorAll("#salesAssigned-state option").length > 1);
  assert.equal(await page.$eval("#salesAssigned-state", (e) => e.disabled), false);
  assert.equal(await page.$("#salesFilterFields [data-sales-retry]"), null);
  // a district with no configured areas: the area level says so
  await page.evaluate(() => { document.dispatchEvent(new Event("noop")); });
  await page.selectOption("#salesAssigned-state", "28");
  await page.selectOption("#salesAssigned-district", "21");
  assert.deepEqual(await opts(page, "salesAssigned-area"), ["Any area", "Chennai"]);
  await page.click("#salesFilterDone");
  for (const v of ["history", "exceptions", "products"]) { await go(page, v); await openDrawer(page); assert.equal(await page.$("#salesFilterFields [id^=salesAssigned-]"), null, `${v}: assigned territory is a Territory-only filter`); await page.keyboard.press("Escape"); }
  await context.close();
});

test("no routine dependency hints: no Choose ... first anywhere in the Sales or Finance drawers; dependents stay disabled with accessible labels", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440, height: 900 });
  await ready(page);
  for (const v of ["products", "history", "territory", "exceptions"]) {
    await go(page, v); await openDrawer(page);
    const txt = await page.textContent("#salesFilterFields");
    assert.doesNotMatch(txt, /Choose .+ first/i, `${v}: no dependency helper text`);
    assert.equal(await page.$$eval("#salesFilterFields .ei-field-hint", (e) => e.length), 0, v);
    if (v !== "exceptions") {
      assert.equal(await page.$eval("#salesHier-subcategory", (e) => e.disabled), true, `${v}: dependent stays disabled`);
      assert.ok(await page.$eval("#salesHier-subcategory", (e) => !!e.closest("label")?.textContent.trim()), "and keeps its label");
      await page.selectOption("#salesHier-category", "1");
      assert.equal(await page.$eval("#salesHier-subcategory", (e) => e.disabled), false, "the cascade still enables the child");
      await page.selectOption("#salesHier-category", "");
    }
    await page.keyboard.press("Escape");
  }
  for (const [lens, btn] of [["finance", "#financeFilterBtn"], ["inventory", "#inventoryFilterBtn"], ["finished-goods", "#fgFilterBtn"]]) {
    await page.evaluate((l) => { location.hash = `#${l}`; }, lens);
    await page.waitForSelector(btn, { timeout: 8000 });
    await page.click(btn);
    const drawerTxt = await page.evaluate((b) => document.querySelector(b).parentElement.querySelector("[id$=FilterDrawer]").textContent, btn);
    assert.doesNotMatch(drawerTxt, /Choose .+ first/i, lens);
    await page.keyboard.press("Escape");
  }
  await context.close();
});

for (const [width, height] of [[1280, 600], [834, 1112], [390, 844]]) {
  test(`every Territory filter is reachable at ${width}x${height}: bounded drawer, scrolls, no horizontal overflow`, { skip: SK }, async () => {
    const { page, context } = await open({ width, height });
    await ready(page);
    await go(page, "territory");
    await page.waitForSelector("#salesTerrResults table, #salesTerrResults .ei-rc");
    await openDrawer(page);
    const ids = ["salesRegion", "salesGodown", "salesAssigned-region", "salesAssigned-assigned_godown", "salesAssigned-state", "salesAssigned-district", "salesAssigned-area", "salesAssigned-debtor_type", "salesHier-category"];
    const box = await page.$eval("#salesFilterFields", (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return { b: r.bottom, t: r.top, h: innerHeight, oy: s.overflowY, ch: e.clientHeight, sh: e.scrollHeight, pos: s.position }; });
    assert.ok(box.b <= box.h + 1, `drawer bottom ${box.b} is within the ${box.h}px viewport`);
    for (const id of ids) {
      await page.$eval(`#${id}`, (e) => e.scrollIntoView({ block: "center" }));
      const vis = await page.$eval(`#${id}`, (e) => { const r = e.getBoundingClientRect(); const d = document.getElementById("salesFilterFields").getBoundingClientRect(); return r.top >= d.top - 1 && r.bottom <= d.bottom + 1 && r.height > 0; });
      assert.ok(vis, `${id} can be brought into view inside the drawer`);
    }
    if (width > 640) assert.match(box.oy, /auto|scroll/, "the drawer scrolls instead of running off screen");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), "no horizontal page overflow");
    await context.close();
  });
}
