// Stock & Purchase Explorer: "Sort and view" (server-side ordering) and name display modes, on synthetic data.
// The stub mirrors the RPC ordering contract; the SQL itself is verified against the database separately.
// Skips (not fails) when Playwright/Chromium is unavailable, like the other Explorer browser tests.
import test from "node:test";
import assert from "node:assert/strict";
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
const LIST_RPC = { overview: "inv_explorer_overview_alias", stock: "inv_explorer_stock_snapshot_alias", purchase: "fn_purchase_summary_alias", consumption: "inv_explorer_consumption_alias", "rm-receiving-stock": "fn_rm_rms_stock_alias" };
const FIELDS = {
  overview: ["name", "code", "classification", "stock", "mos", "rate", "purchased_qty", "purchase_rate", "consumed", "usage_months", "last_purchase"],
  stock: ["name", "code", "classification", "stock", "mos", "rate"],
  purchase: ["name", "code", "classification", "purchased_qty", "purchase_rate", "last_purchase", "transactions"],
  consumption: ["name", "code", "classification", "consumed", "rm_pm", "consumables", "usage_months", "first_month", "last_month"],
  "rm-receiving-stock": ["name", "code", "classification", "qty", "rate", "value"],
};
const settle = async (page) => {
  await page.waitForFunction(() => { const o = document.querySelector("#tableCardBusy"); return !o || getComputedStyle(o).display === "none"; });
  await page.waitForTimeout(120);
};
const lastArgs = (page, name) => page.evaluate((n) => window.__spe.calls.filter((c) => c.name === n && !c.args.p_item).at(-1).args, name);
const column = (page, heading) => page.evaluate((h) => {
  const i = [...document.querySelectorAll("#tableArea thead th")].findIndex((th) => th.textContent.replace(/[▲▼]/g, "").trim() === h);
  return [...document.querySelectorAll("#tableArea tbody tr")].map((tr) => tr.cells[i].textContent.trim());
}, heading);
const openPanel = (page) => page.click("#sortViewBtn");
const pick = async (page, group, value) => { await page.check(`#sortViewBody input[name="${group}"][value="${value}"]`, { force: true }); await settle(page); };
const done = (page) => page.click("#sortViewDone");

test("untouched page: default arguments, no arrow, no active state", { skip }, async () => {
  const { page, errors } = await openExplorer(browser, base);
  for (const tab of TABS) {
    await selectTab(page, tab);
    const args = await lastArgs(page, LIST_RPC[tab]);
    assert.deepEqual([args.p_sort, args.p_sort_dir, args.p_name_mode], ["name", "asc", "name"], tab);
    assert.equal(await page.locator(".spe-sort-ind").count(), 0, tab);
    assert.equal(await page.locator("#sortViewBtn.is-active").count(), 0, tab);
  }
  assert.deepEqual(errors, []);
  await page.context().close();
});

test("every tab: the panel lists its fields; every field and direction reaches the server from page one", { skip }, async () => {
  const { page, errors } = await openExplorer(browser, base);
  for (const tab of TABS) {
    await selectTab(page, tab);
    await openPanel(page);
    const keys = await page.$$eval('#sortViewBody input[name="speSortKey"]', (els) => els.map((e) => e.value));
    assert.deepEqual(keys, FIELDS[tab], tab);
    for (const key of [...keys.slice(1), keys[0]]) {
      await pick(page, "speSortKey", key);
      for (const dir of ["asc", "desc"]) {
        await pick(page, "speSortDir", dir);
        const args = await lastArgs(page, LIST_RPC[tab]);
        assert.deepEqual([args.p_sort, args.p_sort_dir, args.p_offset], [key, dir, 0], `${tab} ${key} ${dir}`);
      }
    }
    await done(page);
  }
  assert.deepEqual(errors, []);
  await page.context().close();
});

test("sort survives paging, search and tab changes; no row is repeated or left from the old order", { skip }, async () => {
  const { page, errors } = await openExplorer(browser, base);
  await openPanel(page);
  await pick(page, "speSortKey", "rate");
  await done(page);
  assert.equal(await page.textContent("#sortViewBtn"), "Highest rate");
  const num = (t) => Number(t.replace(/[^\d.-]/g, ""));
  for (let i = 0; i < 6; i += 1) {
    await page.evaluate(() => { const a = document.querySelector("#tableArea"); a.scrollTop = a.scrollHeight; });
    await page.waitForTimeout(150);
  }
  const rates = (await column(page, "Current Stock Rate")).map(num);
  assert.equal(rates.length, 150);
  assert.deepEqual(rates, [...rates].sort((a, b) => b - a), "one order across every page");
  assert.equal(new Set(await column(page, "Code")).size, 150, "no row repeated");

  await page.fill("#search", "Brahmi");
  await page.waitForTimeout(700);
  await settle(page);
  const found = (await column(page, "Current Stock Rate")).map(num);
  assert.ok(found.length > 0 && found.length < 150);
  assert.deepEqual(found, [...found].sort((a, b) => b - a));

  await selectTab(page, "stock");
  assert.equal(await page.textContent("#sortViewBtn"), "Name A–Z", "each tab keeps its own sort");
  await selectTab(page, "overview");
  assert.equal(await page.textContent("#sortViewBtn"), "Highest rate");
  assert.deepEqual(errors, []);
  await page.context().close();
});

test("headings cycle natural, reversed, default; aria-sort and keyboard follow", { skip }, async () => {
  const { page, errors } = await openExplorer(browser, base, { tab: "stock" });
  const state = () => page.evaluate(() => {
    const th = document.querySelector('#tableArea th:has(button[data-sort-key="rate"])');
    return [th.getAttribute("aria-sort"), th.querySelector(".spe-sort-ind")?.textContent || "", document.querySelector("#sortViewBtn").textContent];
  });
  const click = async () => { await page.click('#tableArea button[data-sort-key="rate"]'); await settle(page); };
  await click();
  assert.deepEqual(await state(), ["descending", "▼", "Highest rate"]);
  await click();
  assert.deepEqual(await state(), ["ascending", "▲", "Lowest rate"]);
  await click();
  assert.deepEqual(await state(), ["none", "", "Name A–Z"]);
  await page.focus('#tableArea button[data-sort-key="rate"]');
  await page.keyboard.press("Enter");
  await settle(page);
  assert.deepEqual(await state(), ["descending", "▼", "Highest rate"]);
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.sortKey), "rate", "focus stays on the heading");
  assert.equal(await page.locator('#tableArea th button[data-sort-key="uom"]').count(), 0);
  assert.deepEqual(errors, []);
  await page.context().close();
});

test("name modes in the table: two aliases, no alias, escaping, info icon and memory across visits", { skip }, async () => {
  const { page, context, errors } = await openExplorer(browser, base);
  await page.fill("#search", "Brahmi Leaf Fresh");
  await page.waitForTimeout(700);
  await settle(page);
  const cells = () => page.$$eval("#tableArea tbody .spe-name-text", (els) => els.map((e) => e.textContent.trim()));
  const rowWithAlias = async () => (await cells()).find((t) => t.includes("Bacopa") || t === "Brahmi Leaf Fresh");
  const icons = () => page.locator("#tableArea tbody .spe-alias").count();
  assert.equal(await icons(), 1);
  await openPanel(page);
  await pick(page, "speNameMode", "name_alias");
  assert.equal(await rowWithAlias(), "Brahmi Leaf Fresh (Bacopa monnieri / Brahmi (BM) / Nir-brahmi)");
  assert.equal(await icons(), 0, "the icon would repeat what the name shows");
  assert.ok((await cells()).includes("Brahmi Leaf Fresh 2"), "no alias: name only");
  await pick(page, "speNameMode", "alias");
  assert.ok((await cells()).includes("Bacopa monnieri / Brahmi (BM) / Nir-brahmi"));
  assert.equal(await page.locator("#tableArea tbody .spe-name-fallback").count(), (await cells()).length - 1);
  assert.equal(await icons(), 1, "alias mode keeps the item name one click away");
  assert.match(await page.textContent("#tableArea tbody .spe-alias-pop"), /Item name\s*Brahmi Leaf Fresh/);
  await done(page);

  await page.reload();
  await page.waitForSelector("#tableArea tbody tr");
  assert.equal((await lastArgs(page, LIST_RPC.overview)).p_name_mode, "alias", "remembered");
  await page.evaluate(() => localStorage.setItem("spe.nameMode", "<b>"));
  await page.reload();
  await page.waitForSelector("#tableArea tbody tr");
  assert.equal((await lastArgs(page, LIST_RPC.overview)).p_name_mode, "name", "a bad stored value is ignored");
  assert.equal(await page.locator("#tableArea tbody .spe-name-text b").count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test("copy follows the sort, direction and name mode; the default output keeps its shape", { skip }, async () => {
  const { page, errors } = await openExplorer(browser, base, { tab: "rm-receiving-stock" });
  await page.evaluate(() => { window.__copied = null; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t) => { window.__copied = t; } } }); });
  const copy = async () => {
    await page.evaluate(() => { window.__copied = null; });
    await page.click("#copyRmReceivingRowsBtn");
    await page.waitForFunction(() => window.__copied !== null);
    return page.evaluate(() => window.__copied.split("\n"));
  };
  const plain = await copy();
  assert.equal(plain[3], "*Item Name | Qty*");
  assert.ok(plain.slice(4).every((l) => !/\(Bacopa/.test(l)));

  await openPanel(page);
  await pick(page, "speNameMode", "name_alias");
  await pick(page, "speSortKey", "qty");
  await done(page);
  const sorted = await copy();
  const args = await lastArgs(page, LIST_RPC["rm-receiving-stock"]);
  assert.deepEqual([args.p_sort, args.p_sort_dir, args.p_name_mode, args.p_limit], ["qty", "desc", "name_alias", 10000]);
  assert.equal(sorted.length, plain.length);
  assert.ok(sorted.some((l) => l.startsWith("Brahmi Leaf Fresh (Bacopa monnieri / Brahmi (BM) / Nir-brahmi) | ")), "aliases on rows that were never scrolled into view");
  const qty = sorted.slice(4).map((l) => l.split(" | ")[1]).filter((t) => /\d/.test(t)).map((t) => Number(t.replace(/[^\d.-]/g, "")));
  assert.deepEqual(qty, [...qty].sort((a, b) => b - a));
  assert.deepEqual(errors, []);
  await page.context().close();
});

test("panel behaviour: desktop popover fits, phone sheet, one panel at a time, Escape, Reset, no overflow", { skip }, async () => {
  for (const [width, height] of [[1440, 800], [768, 900], [390, 780], [360, 740]]) {
    const { page, errors } = await openExplorer(browser, base, { width, height });
    const tag = `${width}px`;
    await openPanel(page);
    const box = await page.evaluate(() => {
      const p = document.querySelector("#sortViewPanel").getBoundingClientRect();
      const body = document.querySelector("#sortViewBody");
      return { left: p.left, right: p.right, bottom: p.bottom, w: p.width, h: p.height, vw: innerWidth, vh: innerHeight, scrolls: body.scrollHeight - body.clientHeight, locked: document.body.classList.contains("spe-sheet-open") };
    });
    assert.ok(box.left >= 0 && box.right <= box.vw && box.bottom <= box.vh, `${tag} stays on screen`);
    if (width <= 640) assert.deepEqual([box.w, box.h, box.locked], [box.vw, box.vh, true], tag);
    else assert.ok(box.scrolls <= 0, `${tag}: every choice visible without scrolling (${box.scrolls}px hidden)`);
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#sortViewPanel.open").count(), 0, tag);
    assert.equal(await page.evaluate(() => document.activeElement?.id), "sortViewBtn", tag);
    assert.equal(await page.evaluate(() => document.body.classList.contains("spe-sheet-open")), false, tag);

    if (width > 640) {
      await openPanel(page);
      await page.click("#filtersBtn");
      assert.equal(await page.locator("#sortViewPanel.open").count(), 0, `${tag}: opening Filters closes it`);
      await openPanel(page);
      assert.equal(await page.locator("#mobileFiltersModal.open").count(), 0, `${tag}: opening it closes Filters`);
    } else await openPanel(page);
    await pick(page, "speNameMode", "name_alias");
    await pick(page, "speSortKey", "code");
    await page.click("#sortViewReset");
    await settle(page);
    const args = await lastArgs(page, LIST_RPC.overview);
    assert.deepEqual([args.p_sort, args.p_sort_dir, args.p_name_mode], ["name", "asc", "name"], `${tag} reset`);
    await done(page);
    assert.equal(await page.locator("#sortViewBtn.is-active").count(), 0, tag);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, tag);
    assert.deepEqual(errors, [], tag);
    await page.context().close();
  }
});
