// Stock & Purchase Explorer: Executive Intelligence presentation harmonisation (client-side, synthetic data).
// Skips (not fails) when Playwright/Chromium is unavailable, like the EI browser tests.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { launchBrowser, startExplorerServer, openExplorer, selectTab } from "./explorer-harness.mjs";

const chromium = launchBrowser();
let browser = null;
let server = null;
let base = "";
if (chromium) {
  try {
    browser = await chromium.launch();
    ({ server, base } = await startExplorerServer());
  } catch {
    browser = null;
  }
}
const skip = !browser && "Playwright Chromium unavailable";
test.after(async () => { await browser?.close(); await new Promise((r) => (server ? server.close(r) : r())); });

const TABS = ["overview", "stock", "purchase", "consumption", "rm-receiving-stock"];
const alignments = (page) => page.evaluate(() => {
  const head = [...document.querySelectorAll("#tableArea thead th")];
  const rows = [...document.querySelectorAll("#tableArea tbody tr")].slice(0, 8);
  return head.map((th, i) => ({
    label: th.textContent.trim(),
    th: getComputedStyle(th).textAlign,
    td: [...new Set(rows.map((r) => getComputedStyle(r.cells[i]).textAlign))],
  }));
});

test("every tab: each heading follows its column, figures right, dates centre, text left", { skip }, async () => {
  for (const tab of TABS) {
    const { page, errors } = await openExplorer(browser, base, { tab });
    const cols = await alignments(page);
    assert.ok(cols.length >= 7, tab);
    for (const c of cols) {
      assert.deepEqual(c.td, [c.th], `${tab}: heading "${c.label}" is ${c.th} but its cells are ${c.td}`);
      if (/qty|rate|value|stock|mos|issues|out|months|transactions/i.test(c.label) && !/first|last/i.test(c.label)) assert.equal(c.th, "right", `${tab}: ${c.label}`);
      if (/date|first month|last month/i.test(c.label)) assert.equal(c.th, "center", `${tab}: ${c.label}`);
      if (/^(code|name|uom|classification|tally item name)$/i.test(c.label)) assert.equal(c.th, "left", `${tab}: ${c.label}`);
    }
    assert.deepEqual(errors, [], tab);
    await page.context().close();
  }
});

test("Company-wide Stock heading sits over its right-aligned values; MOS stays beside it", { skip }, async () => {
  const { page } = await openExplorer(browser, base, { tab: "stock" });
  const geo = await page.evaluate(() => {
    const th = [...document.querySelectorAll("#tableArea thead th")];
    const i = th.findIndex((h) => /company-wide stock/i.test(h.textContent));
    const cell = document.querySelector("#tableArea tbody tr").cells[i];
    const r = (e) => e.getBoundingClientRect();
    return { i, mos: th[i + 1].textContent.trim(), edge: Math.abs(r(th[i]).right - r(cell).right), tabular: getComputedStyle(cell).fontVariantNumeric };
  });
  assert.equal(geo.mos, "MOS");
  assert.ok(geo.edge < 1, `heading and value share the right edge (${geo.edge}px apart)`);
  assert.match(geo.tabular, /tabular-nums/);
  await page.context().close();
});

test("stock and MOS: zero, unavailable and negative values; provenance stays in the tooltip, not in repeated labels", { skip }, async () => {
  const { page } = await openExplorer(browser, base);
  const out = await page.evaluate(() => {
    const rows = [...document.querySelectorAll("#tableArea tbody tr")];
    const mos = rows.map((r) => r.cells[5].textContent.trim());
    const neg = rows.find((r) => r.cells[4].querySelector('[data-stock-status="negative"]'));
    return {
      mos,
      hasHyphen: mos.includes("-"),
      hasZero: mos.includes("0"),
      negative: neg ? getComputedStyle(neg.cells[4].firstElementChild).color : null,
      labels: /Verified|Unverified/.test(document.querySelector("#tableArea").innerText),
      tooltip: rows[1].cells[4].firstElementChild.title,
      unavailableAria: rows[0].cells[5].querySelector("[aria-label]")?.getAttribute("aria-label") ?? null,
    };
  });
  assert.ok(out.hasHyphen, "unavailable MOS is a hyphen");
  assert.ok(out.hasZero, "a genuine zero MOS stays 0");
  assert.ok(out.negative, "negative stock is flagged");
  assert.equal(out.labels, false, "no repeated Verified/Unverified labels");
  assert.match(out.tooltip, /company-wide book stock/);
  await page.context().close();
});

test("classification shows human-readable labels (no underscores); the full path is the tooltip", { skip }, async () => {
  for (const tab of TABS) {
    const { page } = await openExplorer(browser, base, { tab });
    const cells = await page.$$eval("#tableArea td[data-cls]", (els) => els.slice(0, 10).map((e) => ({ text: e.textContent, title: e.title })));
    assert.ok(cells.length, tab);
    for (const c of cells) assert.ok(!/[A-Z]_[A-Z]/.test(c.text), `${tab}: "${c.text}"`);
    assert.ok(cells.every((c) => !c.text.includes(" · ")), `${tab}: table cells show the category only`);
    assert.ok(cells.some((c) => c.text === "Raw Material"), tab);
    assert.ok(cells.some((c) => /^Raw Material › (Herbs|Oils & Fats)/.test(c.title)), `${tab}: full path tooltip`);
    assert.ok(cells.some((c) => c.title.includes(" › ")), `${tab}: full path tooltip`);
    await page.context().close();
  }
});

test("fonts, header chrome and row rhythm follow the EI register", { skip }, async () => {
  const { page } = await openExplorer(browser, base);
  const m = await page.evaluate(() => {
    const cs = (s) => getComputedStyle(document.querySelector(s));
    const td = cs("#tableArea tbody td"), th = cs("#tableArea thead th"), h1 = cs(".page-header h1");
    return { family: td.fontFamily, tdSize: td.fontSize, thSize: th.fontSize, thCase: th.textTransform, thWeight: th.fontWeight, h1Size: h1.fontSize, rowH: document.querySelector("#tableArea tbody tr").getBoundingClientRect().height, pageOverflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
  assert.match(m.family, /Inter/);
  assert.equal(m.tdSize, "13px");
  assert.equal(m.thSize, "12px");
  assert.equal(m.thCase, "uppercase");
  assert.equal(m.h1Size, "18px");
  assert.ok(m.rowH >= 30 && m.rowH <= 40, `row height ${m.rowH}`);
  assert.equal(m.pageOverflowX, 0);
  await page.context().close();
});

test("search: caret and focus survive typing, bursts are debounced, clearing restores the list", { skip }, async () => {
  const { page } = await openExplorer(browser, base);
  await page.evaluate(() => { window.__spe.calls.length = 0; });
  await page.click("#search");
  await page.keyboard.type("ash", { delay: 40 });
  await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(700);
  const state = await page.evaluate(() => ({ focused: document.activeElement.id, caret: document.activeElement.selectionStart, value: document.querySelector("#search").value, overviewCalls: window.__spe.calls.filter((c) => c.name === "inv_explorer_overview_alias").length, rows: document.querySelectorAll("#tableArea tbody tr").length }));
  assert.equal(state.focused, "search");
  assert.equal(state.caret, 2);
  assert.equal(state.value, "ash");
  assert.equal(state.overviewCalls, 1, "one request for one burst");
  assert.ok(state.rows > 0 && state.rows < 60);
  await page.click("#searchClear");
  await page.waitForTimeout(500);
  const cleared = await page.evaluate(() => ({ focused: document.activeElement.id, value: document.querySelector("#search").value }));
  assert.deepEqual(cleared, { focused: "search", value: "" });
  await page.context().close();
});

test("filter drawer: opens with focus inside, counts active filters, applies, resets, closes and restores focus", { skip }, async () => {
  const { page } = await openExplorer(browser, base);
  const drawer = page.locator("#mobileFiltersModal");
  assert.equal(await drawer.isVisible(), false);
  await page.click("#filtersBtn");
  assert.equal(await drawer.isVisible(), true);
  assert.equal(await page.getAttribute("#filtersBtn", "aria-expanded"), "true");
  assert.equal(await page.evaluate(() => document.querySelector("#mobileFiltersModal").contains(document.activeElement)), true, "focus moves into the drawer");
  assert.equal(await page.isDisabled("#mobileFiltersReset"), true, "nothing to reset yet");
  assert.equal(await page.locator("#filtersBtn .spe-filter-badge").isHidden(), true);
  await page.selectOption("#categoryFilter", "RM");
  await page.waitForTimeout(500);
  assert.equal(await page.textContent("#filtersBtn .spe-filter-badge"), "1");
  assert.match(await page.getAttribute("#filtersBtn", "aria-label"), /1 active/);
  const kinds = await page.$$eval("#tableArea tbody td[data-cls]", (els) => [...new Set(els.map((e) => e.textContent.split(" · ")[0]))]);
  assert.deepEqual(kinds, ["Raw Material"], "the filter still narrows the query");
  assert.equal(await page.isDisabled("#mobileFiltersReset"), false);
  await page.click("#mobileFiltersReset");
  await page.waitForTimeout(500);
  assert.equal(await page.locator("#filtersBtn .spe-filter-badge").isHidden(), true);
  assert.equal(await page.inputValue("#categoryFilter"), "all");
  await page.keyboard.press("Escape");
  assert.equal(await drawer.isVisible(), false);
  assert.equal(await page.evaluate(() => document.activeElement.id), "filtersBtn", "Escape restores focus");
  await page.click("#filtersBtn");
  await page.click("#mobileFiltersDone");
  assert.equal(await drawer.isVisible(), false);
  assert.equal(await page.evaluate(() => document.activeElement.id), "filtersBtn", "Done restores focus");
  // EI popover: opens beneath the toolbar (never over the search field), no head band or close button on desktop.
  await page.click("#filtersBtn");
  const geo = await page.evaluate(() => ({ pop: document.querySelector("#mobileFiltersModal").getBoundingClientRect().top, bar: document.querySelector(".filters-primary").getBoundingClientRect().bottom, head: getComputedStyle(document.querySelector("#mobileFiltersModal .popover-header")).display }));
  assert.ok(geo.pop >= geo.bar, "popover sits below the search row");
  assert.equal(geo.head, "none");
  await page.keyboard.press("Escape");
  await page.context().close();
});

test("search field carries the EI row count and the table has no End of results line", { skip }, async () => {
  const { page } = await openExplorer(browser, base);
  for (const tab of ["overview", "stock", "purchase", "consumption", "rm-receiving-stock"]) {
    await selectTab(page, tab);
    assert.equal((await page.textContent("#speRowCount")).trim(), tab === "rm-receiving-stock" ? "30 of 127" : "30 of 150", tab);
    assert.equal(await page.evaluate(() => /End of results/i.test(document.querySelector("#tableArea").textContent)), false, tab);
  }
  await page.evaluate(() => { const t = document.querySelector("#tableArea"); t.scrollTop = 0; });
  await page.waitForTimeout(100);
  for (let i = 0; i < 8; i++) { await page.evaluate(() => { const t = document.querySelector("#tableArea"); t.scrollTop = 0; t.scrollTop = t.scrollHeight; }); await page.waitForTimeout(300); }
  await page.waitForFunction(() => document.querySelector("#speRowCount").textContent.trim() === "127 of 127");
  await page.evaluate(() => { const t = document.querySelector("#tableArea"); t.scrollTop = t.scrollHeight; });
  assert.equal(await page.evaluate(() => /End of results/i.test(document.body.textContent)), false);
  const box = await page.evaluate(() => { const c = document.querySelector("#speRowCount").getBoundingClientRect(), i = document.querySelector("#search").getBoundingClientRect(); return c.left >= i.left && c.right <= i.right && c.width > 0; });
  assert.equal(box, true, "count sits inside the search field");
  await page.fill("#search", "zzzz-no-match");
  await page.waitForFunction(() => document.querySelector("#speRowCount").textContent.trim() === "0");
  await page.context().close();
});

test("name column is capped so the figures are not pushed right; dialogs carry item context and fit EI sizing", { skip }, async () => {
  for (const tab of TABS) {
    const { page } = await openExplorer(browser, base, { tab });
    const m = await page.evaluate(() => { const th = document.querySelector("#tableArea thead th:nth-child(2)"); const w = document.querySelector("#tableArea").clientWidth; return { name: th.getBoundingClientRect().width, table: w }; });
    assert.ok(m.name <= 21 * 16 + 4 || m.name < m.table * 0.35, `${tab}: name column ${m.name}px of ${m.table}px`);
    await page.context().close();
  }
  const { page } = await openExplorer(browser, base, { tab: "purchase" });
  await page.click("#tableArea tbody tr");
  await page.waitForSelector("#modalContent .spe-dlg-head");
  assert.match(await page.textContent("#modalContent .spe-modal-sub"), /^RM-100 · /);
  const w = await page.evaluate(() => document.querySelector("#detailModal .modal-box").getBoundingClientRect().width);
  assert.ok(w <= 861, `detail dialog width ${w}`);
  await page.keyboard.press("Escape");
  await page.click("#stockValueChip");
  await page.waitForSelector("#stockValueModal.open");
  assert.match(await page.textContent("#stockValueModalBody"), /% of total/);
  await page.context().close();
});

test("detail dialogs: Purchase and Consumption histories centre dates and right-align figures", { skip }, async () => {
  for (const [tab, label] of [["purchase", "Purchase History"], ["consumption", "Monthly Consumption"]]) {
    const { page } = await openExplorer(browser, base, { tab });
    await page.click("#tableArea tbody tr");
    await page.waitForSelector("#modalContent table");
    const out = await page.evaluate(() => {
      const th = [...document.querySelectorAll("#modalContent thead th")];
      const cells = [...document.querySelector("#modalContent tbody tr").cells];
      return { title: document.querySelector("#modalContent h3")?.textContent, align: th.map((h, i) => [h.textContent.trim(), getComputedStyle(h).textAlign, getComputedStyle(cells[i]).textAlign]), date: cells[0].textContent };
    });
    assert.equal(out.title, label);
    for (const [name, h, c] of out.align) assert.equal(h, c, `${tab}: ${name}`);
    assert.equal(out.align[0][1], "center");
    assert.equal(out.align.at(-1)[1], "right");
    assert.match(out.date, /^(\d{2} [A-Z][a-z]{2} \d{4}|[A-Z][a-z]{2} \d{4})$/);
    await page.keyboard.press("Escape");
    await page.context().close();
  }
});

test("Stock Value chip opens the split-up dialog", { skip }, async () => {
  const { page } = await openExplorer(browser, base);
  await page.waitForFunction(() => /\d/.test(document.querySelector("#stockValueAmount").textContent));
  await page.click("#stockValueChip");
  await page.waitForSelector("#stockValueModal.open");
  const rows = await page.$$eval("#stockValueModalBody .stock-value-row", (els) => els.map((e) => e.querySelector(".stock-value-row-label").textContent.trim()));
  assert.deepEqual(rows, ["Raw Material", "Packing Material", "Indirect Materials & Utilities", "Unclassified", "Total"], "canonical split order, Total last");
  await page.click("#stockValueModalClose");
  assert.equal(await page.evaluate(() => document.activeElement.id), "stockValueChip");
  await page.context().close();
});

test("phone: tab selector, result cards, full-page filter sheet, no horizontal page overflow", { skip }, async () => {
  const { page, errors } = await openExplorer(browser, base, { width: 390, height: 844 });
  const m = await page.evaluate(() => ({
    select: getComputedStyle(document.querySelector("#tabSelect")).display,
    strip: getComputedStyle(document.querySelector(".tab-buttons")).display,
    tableHidden: getComputedStyle(document.querySelector("#tableArea")).display,
    cards: document.querySelectorAll(".spe-result-card").length,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    inputSize: getComputedStyle(document.querySelector("#search")).fontSize,
    card: document.querySelector(".spe-result-card").innerText,
    metricRows: document.querySelectorAll(".spe-result-card:first-child .spe-result-card-metrics").length,
  }));
  assert.equal(m.select, "block");
  assert.equal(m.strip, "none");
  assert.equal(m.tableHidden, "none");
  assert.ok(m.cards >= 20);
  assert.equal(m.overflow, 0);
  assert.equal(m.inputSize, "16px");
  assert.match(m.card, /Raw Material · Herbs/);
  assert.match(m.card, /MOS:/);
  assert.equal(m.metricRows, 1);
  await page.click("#filtersBtn");
  const sheet = await page.evaluate(() => { const r = document.querySelector("#mobileFiltersModal").getBoundingClientRect(); return { w: r.width, h: r.height, vw: innerWidth, vh: innerHeight, scrollLocked: document.body.classList.contains("spe-sheet-open") }; });
  assert.deepEqual([sheet.w, sheet.h], [sheet.vw, sheet.vh]);
  assert.equal(sheet.scrollLocked, true);
  await page.click("#mobileFiltersClose");
  assert.equal(await page.evaluate(() => document.body.classList.contains("spe-sheet-open")), false);
  for (const tab of TABS.slice(1)) {
    await selectTab(page, tab);
    assert.ok((await page.$$(".spe-result-card")).length > 0, tab);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, tab);
  }
  assert.deepEqual(errors, []);
  await page.context().close();
});

test("tablet width keeps the table lens with horizontal scroll inside the table area only", { skip }, async () => {
  const { page } = await openExplorer(browser, base, { width: 768, height: 900 });
  const m = await page.evaluate(() => { const a = document.querySelector("#tableArea"); return { pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, areaScrolls: a.scrollWidth > a.clientWidth, strip: getComputedStyle(document.querySelector(".tab-buttons")).display }; });
  assert.equal(m.pageOverflow, 0);
  assert.equal(m.areaScrolls, true);
  assert.notEqual(m.strip, "none");
  await page.context().close();
});

test("PWA compatibility: page, script and stylesheet versions advance together; the service worker is untouched", () => {
  const html = fs.readFileSync(new URL("../../public/shared/stock-purchase-explorer.html", import.meta.url), "utf8");
  assert.match(html, /css\/sasv-stock-purchase-explorer\.css\?v=20261212-refine/);
  assert.match(html, /js\/stock-purchase-explorer\.js\?v=20261212-refine/);
  const sw = fs.readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
  assert.ok(!sw.includes("sasv-stock-purchase-explorer.css"), "service worker untouched (protected by the PEC guard; the versioned URL is a fresh cache key)");
});

test("presentation-only: no stock, MOS or query code changed in the loaders", () => {
  const js = fs.readFileSync(new URL("../../public/shared/js/stock-purchase-explorer.js", import.meta.url), "utf8");
  assert.match(js, /describeOperationalStock\(row, reportedQty\)/);
  assert.match(js, /stock\.mosText === "unavailable"/);
  assert.match(js, /p_category_code: state\.currentCategoryCode \|\| null/);
});
