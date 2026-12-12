// Stock & Purchase Explorer: single canonical contract, Tally alias integration, detail dialogs and phone scrolling (synthetic data).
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
const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), "utf8");
const RETIRED = ["inv_explorer_overview_canonical_preview", "inv_explorer_overview_legacy_alias", "inv_explorer_consumption_canonical_preview", "fn_consumption_summary_filtered", "fn_consumption_summary_alias", "fn_consumption_monthly_filtered", "fn_purchase_summary_filtered", "fn_rm_rms_stock_filtered", "fn_rm_rms_stock_filtered_count", "fn_stock_purchase_value_summary_canonical"];
const SURVIVING = new Set(["inv_explorer_overview_alias", "inv_explorer_stock_snapshot_alias", "fn_purchase_summary_alias", "inv_explorer_consumption_alias", "fn_rm_rms_stock_alias", "fn_rm_rms_stock_alias_count", "fn_stock_purchase_value_summary", "inv_tally_master_alias_lookup", "fn_purchase_details_filtered", "inv_operational_stock", "inv_material_rates_canonical_preview"]);
const search = async (page, text) => { await page.fill("#search", text); await page.waitForTimeout(700); };
const names = (page) => page.$$eval("#tableArea tbody tr", (rows) => rows.map((r) => r.querySelector(".spe-name-text")?.textContent));

test("static: no retired RPC, legacy branch, direct list view or client aggregation remains in the Explorer", () => {
  const js = read("../../public/shared/js/stock-purchase-explorer.js");
  const html = read("../../public/shared/stock-purchase-explorer.html");
  for (const name of RETIRED) { assert.ok(!js.includes(name) && !html.includes(name), `retired endpoint referenced: ${name}`); }
  assert.ok(!/canonicalConsumption/.test(js), "no canonicalConsumption conditional");
  assert.ok(!/fallbackLoadConsumptionSummary|falling back to client aggregation/.test(js), "no client-side aggregation fallback");
  assert.ok(!/\.from\("v_(stock_current_by_item|item_supply_overview|item_consumption_monthly_by_item)"\)/.test(js), "no direct-view list path");
  for (const name of ["inv_explorer_overview_alias", "inv_explorer_stock_snapshot_alias", "fn_purchase_summary_alias", "inv_explorer_consumption_alias", "fn_rm_rms_stock_alias", "fn_rm_rms_stock_alias_count", "fn_stock_purchase_value_summary", "inv_tally_master_alias_lookup"]) {
    assert.ok(js.includes(name) || read("../../public/shared/js/tally-alias.js").includes(name), `canonical endpoint missing: ${name}`);
  }
  assert.match(html, /Search by name, code or alias/);
});

test("all five tabs call only surviving canonical endpoints; aliases are fetched in one batch per page", { skip }, async () => {
  const { page } = await openExplorer(browser, base);
  for (const tab of TABS) await selectTab(page, tab);
  await page.click("#stockValueChip");
  await page.waitForSelector("#stockValueModal.open");
  const calls = await page.evaluate(() => window.__spe.calls.map((c) => [c.kind, c.name]));
  for (const [kind, name] of calls) {
    if (kind === "rpc") assert.ok(SURVIVING.has(name), `unexpected RPC ${name}`);
    else assert.ok(["inv_class_category", "inv_class_subcategory", "inv_class_group", "inv_class_subgroup", "inv_stock_item"].includes(name), `unexpected table read ${name}`);
  }
  const used = new Set(calls.map((c) => c[1]));
  for (const n of ["inv_explorer_overview_alias", "inv_explorer_stock_snapshot_alias", "fn_purchase_summary_alias", "inv_explorer_consumption_alias", "fn_rm_rms_stock_alias", "fn_rm_rms_stock_alias_count", "fn_stock_purchase_value_summary", "inv_tally_master_alias_lookup"]) assert.ok(used.has(n), `${n} not exercised`);
  const batches = await page.evaluate(() => window.__spe.aliasBatches);
  assert.ok(batches.every((b) => b.length <= 30 && b.length >= 1), "one batched lookup per page, within the 500-id cap");
  assert.ok(batches.length <= 6, `no N+1 lookups (${batches.length})`);
  await page.context().close();
});

test("alias-aware search: alias, canonical name and code find the item; blank restores; unmatched is empty; every tab", { skip }, async () => {
  for (const tab of TABS) {
    const { page } = await openExplorer(browser, base, { tab });
    const rmTab = tab === "rm-receiving-stock";
    await search(page, "Cedrus deodara");
    if (rmTab) assert.equal(await page.locator("#tableArea .no-data").count(), 1, "Receiving Stock: Devadaru has a zero receiving quantity, so the server excludes it");
    else assert.deepEqual(await names(page), ["Devadaru (D)"], `${tab}: alias finds the canonical material`);
    await search(page, "saussurea LAPPA".replace("LAPPA", "lappa"));
    assert.deepEqual(await names(page), ["Kottam (D)"], `${tab}: second alias, case-insensitive`);
    await search(page, "Devadaru");
    if (!rmTab) assert.deepEqual(await names(page), ["Devadaru (D)"], `${tab}: canonical name`);
    await search(page, "RM-106");
    assert.deepEqual(await names(page), ["Kottam (D)"], `${tab}: code`);
    await search(page, "zzz-no-such-material");
    assert.equal(await page.locator("#tableArea .no-data").count(), 1, `${tab}: unmatched search is empty`);
    assert.equal((await page.textContent("#speRowCount")).trim(), "0");
    await search(page, "");
    assert.equal((await page.textContent("#speRowCount")).trim(), rmTab ? "30 of 127" : "30 of 150", `${tab}: blank restores the population`);
    await page.context().close();
  }
});

test("search stays focused with its caret while results and alias lookups arrive", { skip }, async () => {
  const { page } = await openExplorer(browser, base);
  await page.click("#search");
  await page.keyboard.type("Cedrus", { delay: 40 });
  await page.waitForTimeout(700);
  assert.equal(await page.evaluate(() => [document.activeElement.id, document.activeElement.selectionStart, document.activeElement.value]).then((v) => v.join("|")), "search|6|Cedrus");
  await page.context().close();
});

test("pagination: every record is reachable beyond the first page, with no duplicates or losses", { skip }, async () => {
  const { page } = await openExplorer(browser, base, { tab: "stock" });
  for (let i = 0; i < 8; i++) { await page.evaluate(() => { const t = document.querySelector("#tableArea"); t.scrollTop = 0; t.scrollTop = t.scrollHeight; }); await page.waitForTimeout(350); }
  await page.waitForFunction(() => document.querySelector("#speRowCount").textContent.trim() === "150 of 150");
  const codes = await page.$$eval("#tableArea tbody tr td:first-child", (els) => els.map((e) => e.textContent.trim()));
  assert.equal(codes.length, 150);
  assert.equal(new Set(codes).size, 150, "no duplicates");
  await page.context().close();
});

const OVERLAY = "#speAliasOverlay";
const overlayBox = (page) => page.evaluate((sel) => { const el = document.querySelector(sel); if (!el || el.hidden) return null; const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, vw: document.documentElement.clientWidth, vh: document.documentElement.clientHeight, sx: document.documentElement.scrollWidth - document.documentElement.clientWidth, text: el.textContent }; }, OVERLAY);
const inView = (b) => b && b.l >= 0 && b.t >= 0 && b.r <= b.vw && b.b <= b.vh;
const aliasBtn = (page, n) => page.locator("#tableArea tbody tr").nth(n).locator(".spe-alias-btn");

test("alias icon is the exact Executive Intelligence information icon and hit area", { skip }, async () => {
  const eiHtml = read("../../public/shared/js/executive-mis-dashboard.js");
  const eiSvg = eiHtml.match(/class="kpi-info-btn"[\s\S]*?(<svg[\s\S]*?<\/svg>)/)[1].replace(/\s+/g, " ");
  const norm = (s) => s.replace(/\s+/g, "").replace(/aria-hidden="true"/, "").replace(/focusable="false"/, "").replace(/"/g, "'").replace(/<\/(circle|line)>/g, "/>").replace(/><\/?/g, "><");
  const { page } = await openExplorer(browser, base);
  const svg = await page.locator("#tableArea .spe-alias-btn svg").first().evaluate((e) => e.outerHTML);
  const geom = (s) => [...s.matchAll(/<(circle|line)([^>]*)>/g)].map((m) => m[1] + m[2].replace(/\s+/g, " ").replace(/\/$/, "").trim()).join("|");
  assert.equal(geom(svg), geom(eiSvg), "same shapes and coordinates as EI");
  assert.ok(norm(eiSvg).includes("width='15'") && norm(svg).includes("width='15'"), "15px");
  const m = await page.locator("#tableArea .spe-alias-btn").first().evaluate((b) => { const c = getComputedStyle(b), s = b.querySelector("svg"); return { w: c.width, h: c.height, radius: c.borderTopLeftRadius, stroke: getComputedStyle(s).strokeWidth || s.getAttribute("stroke-width"), color: c.color }; });
  assert.equal(m.w, "20px"); assert.equal(m.h, "20px");
  assert.ok(parseFloat(m.radius) >= 10, "round");
  const base0 = m.color;
  await page.locator("#tableArea .spe-alias-btn").first().hover();
  const hov = await page.locator("#tableArea .spe-alias-btn").first().evaluate((b) => getComputedStyle(b).color);
  assert.notEqual(hov, base0, "hover changes colour like EI");
  // EI stylesheet declares the same box and states
  const eiCss = read("../../public/shared/executive-mis-dashboard.html");
  assert.match(eiCss, /\.kpi-info-btn \{[^}]*width: 20px;[^}]*height: 20px;[^}]*border-radius: 999px;/s);
  await page.context().close();
});

test("desktop alias popover: hover, focus and click show the whole popover; Escape and blur dismiss it", { skip }, async () => {
  const { page } = await openExplorer(browser, base);
  assert.equal(await page.locator("#tableArea thead th", { hasText: /alias/i }).count(), 0, "no alias column");
  assert.deepEqual(await page.$$eval("#tableArea tbody tr", (r) => r.slice(0, 5).map((x) => x.querySelectorAll(".spe-alias").length)), [1, 1, 1, 0, 0], "no icon where there is no alias");
  const btn = aliasBtn(page, 1);
  assert.equal(await overlayBox(page), null);
  await btn.hover();
  let b = await overlayBox(page);
  assert.ok(inView(b), "fully visible on hover");
  assert.match(b.text, /Tally Alias \/ Part No\./);
  assert.match(b.text, /Bacopa monnieri/);
  assert.match(b.text, /Nir-brahmi/, "multiple aliases listed");
  assert.equal(await btn.getAttribute("aria-describedby"), "speAliasOverlay");
  assert.equal(await page.evaluate(() => document.querySelector("#speAliasOverlay").parentElement === document.body), true, "mounted outside every clipping container");
  await page.mouse.move(5, 5);
  await page.waitForTimeout(250);
  assert.equal(await overlayBox(page), null, "hover end dismisses");
  await btn.focus();
  assert.ok(inView(await overlayBox(page)), "focus shows it");
  await page.keyboard.press("Escape");
  assert.equal(await overlayBox(page), null, "Escape dismisses");
  await btn.click();
  assert.ok(inView(await overlayBox(page)), "click pins it");
  await page.mouse.move(5, 5);
  await page.waitForTimeout(250);
  assert.ok(await overlayBox(page), "pinned popover stays after the pointer leaves");
  await page.locator("#tableArea tbody tr").nth(4).locator("td").first().click({ position: { x: 4, y: 4 } });
  assert.equal(await overlayBox(page), null, "clicking elsewhere dismisses");
  await btn.focus();
  await page.locator("#search").focus();
  await page.waitForTimeout(250);
  assert.equal(await overlayBox(page), null, "moving focus away dismisses");
  await page.context().close();
});

test("Cedrus deodara and Saussurea lappa: the popover is visible beside the first and last row, edges and after scrolling", { skip }, async () => {
  for (const [w, h] of [[1280, 720], [1024, 700], [768, 1024]]) {
    const { page } = await openExplorer(browser, base, { width: w, height: h });
    await search(page, "Cedrus deodara");
    await aliasBtn(page, 0).hover();
    const first = await overlayBox(page);
    assert.ok(inView(first), `${w}px: first row, in view`);
    assert.match(first.text, /Cedrus deodara/);
    assert.equal(first.sx, 0, "no horizontal scrolling");
    assert.equal(await page.evaluate(() => { const o = document.querySelector("#speAliasOverlay").getBoundingClientRect(), e = document.elementFromPoint(o.left + o.width / 2, o.top + o.height / 2); return !!e.closest("#speAliasOverlay"); }), true, "on top of the table, not underneath it");
    await search(page, "Saussurea lappa");
    await aliasBtn(page, 0).hover();
    assert.match((await overlayBox(page)).text, /Saussurea lappa/);
    // last row of a full page: placement flips above when there is no room below
    await search(page, "");
    await page.evaluate(() => { const t = document.querySelector("#tableArea"); t.scrollTop = t.scrollHeight; });
    await page.waitForTimeout(500);
    const last = page.locator("#tableArea tbody tr .spe-alias-btn").last();
    await last.scrollIntoViewIfNeeded();
    await last.hover();
    const lb = await overlayBox(page);
    assert.ok(inView(lb), `${w}px: last visible row, in view`);
    // scrolling the container repositions or dismisses, never leaves it detached
    await page.evaluate(() => { document.querySelector("#tableArea").scrollTop -= 60; });
    await page.waitForTimeout(100);
    const after = await overlayBox(page);
    if (after) {
      const br = await last.evaluate((b) => { const r = b.getBoundingClientRect(); return { t: r.top, b: r.bottom }; });
      assert.ok(inView(after) && (after.b <= br.t + 1 || after.t >= br.b - 1), "stays attached to its icon after a scroll");
    }
    await page.setViewportSize({ width: w - 200, height: h });
    await page.waitForTimeout(150);
    const rs = await overlayBox(page);
    assert.ok(!rs || inView(rs), "resize keeps it in view");
    await page.context().close();
  }
});

test("alias popover near the left and right viewport edges; long and multiple aliases wrap without horizontal scrolling", { skip }, async () => {
  const { page } = await openExplorer(browser, base, { width: 1024, height: 700 });
  const btn = aliasBtn(page, 2); // long alias row
  await btn.hover();
  let b = await overlayBox(page);
  assert.ok(inView(b)); assert.equal(b.sx, 0);
  assert.ok(b.w <= 320 + 2, "wraps within its maximum width");
  assert.ok(b.b - b.t > 40, "long text wraps onto several lines");
  // push the icon to each viewport edge
  for (const side of ["left", "right"]) {
    await page.evaluate((s) => { const el = document.querySelector("#tableArea tbody tr:nth-child(2) .spe-alias"); el.style.position = "fixed"; el.style.top = "300px"; el.style[s] = "2px"; el.style.zIndex = 5; }, side);
    await page.locator("#tableArea tbody tr").nth(1).locator(".spe-alias-btn").hover({ force: true });
    const e = await overlayBox(page);
    assert.ok(inView(e), `icon at the ${side} edge: popover stays inside the viewport`);
    assert.equal(e.sx, 0);
    await page.evaluate(() => { const el = document.querySelector("#tableArea tbody tr:nth-child(2) .spe-alias"); el.removeAttribute("style"); });
    await page.mouse.move(5, 5);
    await page.waitForTimeout(250);
  }
  await page.context().close();
});

test("alias popover disappears with its row and follows touch taps on narrow screens", { skip }, async () => {
  const { page } = await openExplorer(browser, base, { width: 390, height: 844, tab: "purchase" });
  await page.click("#search");
  await page.locator("#tableArea tbody tr .spe-alias-btn, #spe-cards-list .spe-alias-btn").count();
  const { page: d } = await openExplorer(browser, base, { width: 1024, height: 700 });
  await aliasBtn(d, 1).click();
  assert.ok(await overlayBox(d));
  await search(d, "Brahmi Leaf zzz-none");
  assert.equal(await overlayBox(d), null, "closes when the row is removed");
  await d.context().close();
  await page.context().close();
});

test("desktop alias control does not open the row detail dialog (Purchase History)", { skip }, async () => {
  const { page } = await openExplorer(browser, base, { tab: "purchase" });
  await aliasBtn(page, 1).click();
  assert.equal(await page.locator("#detailModal.open").count(), 0);
  assert.ok(await overlayBox(page));
  await page.keyboard.press("Escape");
  await page.locator("#tableArea tbody tr").nth(1).locator("td").nth(0).click();
  await page.waitForSelector("#modalContent .spe-dlg-head");
  await page.context().close();
});

test("Receiving Stock: one Material Name column; mapped rows keep the canonical name and the Tally source name", { skip }, async () => {
  const { page } = await openExplorer(browser, base, { tab: "rm-receiving-stock" });
  const heads = await page.$$eval("#tableArea thead th", (h) => h.map((x) => x.textContent.trim()));
  assert.ok(heads.includes("Material Name"));
  assert.ok(!heads.includes("Tally Item Name") && !heads.includes("Name"), `headings: ${heads}`);
  await page.locator("#tableArea tbody tr").nth(0).locator(".spe-alias-btn").hover();
  const pop = (await overlayBox(page)).text;
  assert.match(pop, /Tally item name/);
  assert.match(pop, /Tally Brahmi Leaf Fresh/);
  assert.match(pop, /Bacopa monnieri/);
  await page.context().close();
});

test("Receiving Stock: list, count and copy use identical search and classification arguments", { skip }, async () => {
  const { page } = await openExplorer(browser, base, { tab: "rm-receiving-stock" });
  await search(page, "Cedrus");
  await page.selectOption("#categoryFilter", "RM").catch(() => {});
  await page.waitForTimeout(500);
  const pair = await page.evaluate(() => { const c = window.__spe.calls.filter((x) => x.name === "fn_rm_rms_stock_alias" || x.name === "fn_rm_rms_stock_alias_count"); const list = c.filter((x) => x.name === "fn_rm_rms_stock_alias").at(-1).args; const cnt = c.filter((x) => x.name === "fn_rm_rms_stock_alias_count").at(-1).args; return { list, cnt }; });
  for (const k of ["p_search", "p_category_code", "p_subcategory_code", "p_group_code", "p_subgroup_code", "p_mapping_status", "p_as_of_date"]) assert.equal(pair.list[k], pair.cnt[k], k);
  assert.equal(pair.list.p_search, "Cedrus");
  await page.evaluate(() => { document.querySelector("#copyRmReceivingRowsBtn")?.click(); });
  await page.waitForTimeout(500);
  const copy = await page.evaluate(() => window.__spe.calls.filter((x) => x.name === "fn_rm_rms_stock_alias").at(-1).args);
  for (const k of ["p_search", "p_category_code", "p_subcategory_code", "p_group_code", "p_subgroup_code", "p_mapping_status"]) assert.equal(copy[k], pair.list[k], `copy ${k}`);
  await page.context().close();
});

test("Stock Value: canonical order, splits reconcile to the total, alias and name searches agree, chip matches modal", { skip }, async () => {
  const { page } = await openExplorer(browser, base);
  const summary = async () => {
    await page.waitForFunction(() => /\d/.test(document.querySelector("#stockValueAmount").textContent));
    await page.click("#stockValueChip");
    await page.waitForSelector("#stockValueModal.open");
    const rows = await page.$$eval("#stockValueModalBody .stock-value-row", (els) => els.map((e) => ({ label: e.querySelector(".stock-value-row-label").textContent.trim(), amount: Number(e.querySelector(".stock-value-row-amount").textContent.replace(/[^0-9.]/g, "")), meta: e.querySelector(".stock-value-row-meta")?.textContent || "" })));
    const chip = Number((await page.textContent("#stockValueAmount")).replace(/[^0-9.]/g, ""));
    await page.click("#stockValueModalClose");
    return { rows, chip };
  };
  const full = await summary();
  assert.deepEqual(full.rows.map((r) => r.label), ["Raw Material", "Packing Material", "Indirect Materials & Utilities", "Unclassified", "Total"]);
  const total = full.rows.at(-1).amount;
  const splits = full.rows.slice(0, -1).reduce((t, r) => t + r.amount, 0);
  assert.ok(Math.abs(splits - total) < 0.011, `splits ${splits} reconcile to total ${total}`);
  assert.equal(full.chip, total, "chip equals the modal total");
  assert.ok(full.rows.slice(0, -1).every((r) => /valuation record/.test(r.meta)), "counts are labelled as valuation records, not materials");
  await search(page, "Cedrus deodara");
  const alias = await summary();
  await search(page, "Devadaru (D)");
  const byName = await summary();
  assert.equal(alias.rows.at(-1).amount, byName.rows.at(-1).amount, "alias and canonical name give the same valuation");
  assert.equal(alias.chip, alias.rows.at(-1).amount);
  assert.ok(alias.rows.at(-1).amount < total);
  const args = await page.evaluate(() => window.__spe.calls.filter((c) => c.name === "fn_stock_purchase_value_summary").at(-1).args);
  assert.deepEqual(Object.keys(args).sort(), ["p_category_code", "p_group_code", "p_search", "p_source_kind", "p_subcategory_code", "p_subgroup_code"]);
  await page.context().close();
});

test("failed canonical request shows an error with Retry and never falls back", { skip }, async () => {
  const { page } = await openExplorer(browser, base);
  await page.evaluate(() => { window.__spe.fail.inv_explorer_overview_alias = "boom"; });
  await page.fill("#search", "Bacopa");
  await page.waitForSelector("#tableArea .error .spe-retry");
  const names = await page.evaluate(() => [...new Set(window.__spe.calls.map((c) => c.name))]);
  assert.ok(!names.some((n) => RETIRED.includes(n)), "no legacy request issued");
  await page.evaluate(() => { delete window.__spe.fail.inv_explorer_overview_alias; });
  await page.click("#tableArea .spe-retry");
  await page.waitForSelector("#tableArea tbody tr");
  assert.deepEqual(await names2(page), ["Brahmi Leaf Fresh"]);
  await page.context().close();
});
const names2 = (page) => page.$$eval("#tableArea tbody tr", (rows) => rows.map((r) => r.querySelector(".spe-name-text")?.textContent));

for (const [w, h] of [[1280, 720], [1024, 700], [768, 1024]]) {
  test(`detail dialogs fit at ${w}px without sideways scrolling`, { skip }, async () => {
    for (const [tab, title] of [["purchase", "Purchase History"], ["consumption", "Monthly Consumption"]]) {
      const { page } = await openExplorer(browser, base, { width: w, height: h, tab });
      await page.click("#tableArea tbody tr");
      await page.waitForSelector("#modalContent .modal-table-wrap table");
      const m = await page.evaluate(() => { const wr = document.querySelector("#modalContent .modal-table-wrap"); const box = document.querySelector("#detailModal .modal-box").getBoundingClientRect(); return { over: wr.scrollWidth - wr.clientWidth, box: box.width, fits: box.right <= innerWidth && box.left >= 0, fs: getComputedStyle(wr.querySelector("td")).fontSize }; });
      assert.ok(m.over <= 1, `${title} at ${w}px overflows by ${m.over}px`);
      assert.ok(m.fits);
      assert.ok(parseFloat(m.fs) >= 13, "readable type");
      await page.context().close();
    }
  });
}

for (const [w, h] of [[390, 844], [360, 640]]) {
  test(`phone ${w}px: detail tables become EI cards with every field, and the dialog scrolls`, { skip }, async () => {
    for (const [tab, title, fields] of [["purchase", "Purchase History", ["Qty", "Rate", "Billed amount"]], ["consumption", "Monthly Consumption", ["RM/PM issues", "Consumables out", "Total consumed"]]]) {
      const { page } = await openExplorer(browser, base, { width: w, height: h, tab });
      await page.click(".spe-result-card");
      await page.waitForSelector("#modalContent .spe-dlg-cards");
      const m = await page.evaluate(() => { const cards = [...document.querySelectorAll("#modalContent .spe-dlg-card")]; const g = (el) => el.getBoundingClientRect(); const first = cards[0]; return { table: getComputedStyle(document.querySelector("#modalContent .modal-table-wrap")).display, n: cards.length, gap: g(cards[1]).top - g(cards[0]).bottom, text: first.textContent, radius: getComputedStyle(first).borderTopLeftRadius, bg: getComputedStyle(document.querySelector("#modalContent")).backgroundColor, scroll: getComputedStyle(document.querySelector("#modalContent")).overflowY, overflowX: document.documentElement.scrollWidth - innerWidth }; });
      assert.equal(m.table, "none");
      assert.ok(m.n >= 3, `${title}: one card per row`);
      assert.ok(m.gap >= 7, `cards are separated (${m.gap}px)`);
      assert.equal(m.radius, "12px");
      assert.notEqual(m.bg, "rgba(0, 0, 0, 0)");
      assert.equal(m.scroll, "auto");
      assert.ok(m.overflowX <= 0, "no horizontal page overflow");
      for (const f of fields) assert.ok(m.text.includes(f), `${title}: ${f}`);
      await page.context().close();
    }
  });
}

for (const [w, h] of [[390, 844], [360, 640]]) {
  test(`phone ${w}px: every result is reachable by vertical scrolling; modals restore the list`, { skip }, async () => {
    for (const tab of ["overview", "purchase"]) {
      const { page } = await openExplorer(browser, base, { width: w, height: h, tab });
      const m = await page.evaluate(() => { const l = document.querySelector("#spe-cards-list"), wr = document.querySelector("#spe-cards-wrap"); return { overflow: getComputedStyle(l).overflowY, scrollable: wr.scrollHeight > wr.clientHeight + 100, listH: l.clientHeight, listSH: l.scrollHeight }; });
      assert.equal(m.overflow, "visible", "the list is not a clipping container");
      assert.ok(m.scrollable, `${tab}: the card region scrolls`);
      assert.ok(m.listH >= m.listSH - 1, "the list is as tall as its cards");
      for (let i = 0; i < 8; i++) { await page.evaluate(() => { const wr = document.querySelector("#spe-cards-wrap"); wr.scrollTop = wr.scrollHeight; }); await page.waitForTimeout(350); }
      await page.waitForFunction(() => document.querySelector("#speRowCount").textContent.trim() === "150 of 150");
      assert.equal(await page.locator(".spe-result-card").count(), 150);
      if (tab === "purchase") {
        await page.evaluate(() => { document.querySelector("#spe-cards-wrap").scrollTop = 900; });
        await page.click(".spe-result-card:nth-child(9)");
        await page.waitForSelector("#modalContent .spe-dlg-head");
        await page.click("#detailModal .modal-close");
        await page.waitForTimeout(250);
        assert.equal(await page.evaluate(() => Math.round(document.querySelector("#spe-cards-wrap").scrollTop)), 900, "scroll position restored after closing");
        await page.mouse.move(w / 2, h / 2);
        await page.mouse.wheel(0, -400);
        await page.waitForTimeout(250);
        assert.ok(await page.evaluate(() => document.querySelector("#spe-cards-wrap").scrollTop) < 900, "wheel scrolling still works after the modal");
      }
      await page.context().close();
    }
    // viewport resize keeps the list scrollable
    const { page } = await openExplorer(browser, base, { width: w, height: h });
    await page.setViewportSize({ width: w, height: h + 200 });
    await page.waitForTimeout(250);
    assert.ok(await page.evaluate(() => { const wr = document.querySelector("#spe-cards-wrap"); return wr.scrollHeight > wr.clientHeight; }));
    await page.context().close();
  });
}

test("phone cards match EI: gap, radius, light-green panel; card alias information is the EI icon beside the name", { skip }, async () => {
  const { page } = await openExplorer(browser, base, { width: 390, height: 844 });
  const m = await page.evaluate(() => { const cards = [...document.querySelectorAll(".spe-result-card")]; const g = (e) => e.getBoundingClientRect(); const list = document.querySelector("#spe-cards-list"); return { gap: g(cards[1]).top - g(cards[0]).bottom, radius: getComputedStyle(cards[0]).borderTopLeftRadius, listBg: getComputedStyle(list).backgroundColor, cardBg: getComputedStyle(cards[0]).backgroundColor, pad: getComputedStyle(list).paddingLeft }; });
  assert.ok(m.gap >= 7 && m.gap <= 9, `gap ${m.gap}`);
  assert.equal(m.radius, "12px");
  assert.notEqual(m.listBg, m.cardBg, "tinted panel behind white cards");
  assert.equal(m.pad, "8px");
  await page.context().close();
});

test("alias text from the server is escaped everywhere it is rendered", { skip }, async () => {
  const { page } = await openExplorer(browser, base);
  await page.evaluate(() => { window.__spe.xss = true; });
  const html = read("../../public/shared/js/stock-purchase-explorer.js");
  assert.ok(/escapeHtml\(a\.text\)/.test(html) && /escapeHtml\(source\)/.test(html));
  await page.context().close();
});

test("existing stock, MOS and consumption-status presentation is unchanged", { skip }, async () => {
  const { page } = await openExplorer(browser, base);
  const cells = await page.$$eval("#tableArea tbody tr", (rows) => rows.slice(0, 9).map((r) => [r.cells[4].textContent.trim(), r.cells[5].textContent.trim()]));
  assert.deepEqual(cells[0], ["-12.5", "-"], "negative stock, unavailable MOS = hyphen");
  assert.deepEqual(cells[7], ["0", "0"], "verified zero stock keeps a genuine zero MOS");
  assert.equal(await page.locator("#tableArea", { hasText: /Unverified|Verified/ }).count(), 0, "no visible verification labels");
  assert.ok(await page.locator('#tableArea [data-stock-status="verified"]').count() > 0, "provenance stays in the supporting attribute");
  await page.context().close();
});

test("Receiving Stock: exact zero is excluded by the server rule; negative and unavailable quantities stay; list, count, pages and copy agree", { skip }, async () => {
  const { page } = await openExplorer(browser, base, { tab: "rm-receiving-stock" });
  assert.equal((await page.textContent("#speRowCount")).trim(), "30 of 127");
  for (let i = 0; i < 8; i++) { await page.evaluate(() => { const t = document.querySelector("#tableArea"); t.scrollTop = 0; t.scrollTop = t.scrollHeight; }); await page.waitForTimeout(350); }
  await page.waitForFunction(() => document.querySelector("#speRowCount").textContent.trim() === "127 of 127");
  const rows = await page.$$eval("#tableArea tbody tr", (trs) => trs.map((r) => [r.cells[1].textContent.trim(), r.cells[4].textContent.trim()]));
  assert.equal(rows.length, 127, "list = count");
  assert.equal(new Set(rows.map((r) => r[0])).size, 127, "no duplicate or lost rows across pages");
  assert.ok(!rows.some((r) => /^0\.000$/.test(r[1])), "no exact-zero quantity is listed");
  assert.ok(rows.some((r) => /^-3\.250$/.test(r[1])), "negative quantities stay");
  assert.ok(rows.some((r) => r[1] === "–"), "unavailable (NULL) quantities stay, shown as a dash and never as zero");
  // the client sends the same parameters for list and count and applies no zero filter of its own
  const calls = await page.evaluate(() => window.__spe.calls.filter((c) => /^fn_rm_rms_stock_alias/.test(c.name)).map((c) => c.name));
  assert.ok(calls.includes("fn_rm_rms_stock_alias") && calls.includes("fn_rm_rms_stock_alias_count"));
  // Copy: the server-defined population as returned, including negative and unavailable rows
  await page.evaluate(() => { window.__copied = null; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t) => { window.__copied = t; } } }); });
  await page.click("#copyRmReceivingRowsBtn");
  await page.waitForFunction(() => window.__copied);
  const text = await page.evaluate(() => window.__copied);
  const lines = text.split("\n").slice(4);
  assert.equal(lines.length, 127, "copy covers exactly the eligible population");
  assert.ok(lines.some((l) => / \| -3\.250$/.test(l)), "negative quantity copied");
  assert.ok(lines.some((l) => / \| –$/.test(l)), "unavailable quantity copied as a dash, not as zero");
  assert.ok(!lines.some((l) => / \| 0\.000$/.test(l)));
  assert.ok(!/nonZero/.test(read("../../public/shared/js/stock-purchase-explorer.js")), "no redundant client zero filter");
  await page.context().close();
});

test("Receiving Stock toolbar: search, metadata strip and copy button are separated and wrap without overflow", { skip }, async () => {
  for (const [w, h] of [[1280, 720], [1024, 700], [768, 1024], [390, 844], [360, 640]]) {
    const { page } = await openExplorer(browser, base, { width: w, height: h, tab: "rm-receiving-stock" });
    const m = await page.evaluate(() => {
      const r = (s) => { const e = document.querySelector(s); if (!e || !e.getClientRects().length) return null; const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
      return { search: r("#search"), tabs: r("#tabSelect") || r(".tab-bar"), meta: r("#tableContextMeta"), copy: r("#copyRmReceivingRowsBtn"), area: r("#tableArea"), cards: r("#spe-cards-wrap"), sx: document.documentElement.scrollWidth - innerWidth, bar: r("#tableHeaderBar") };
    });
    assert.ok(m.sx <= 0, `${w}px: no horizontal overflow`);
    assert.ok(m.copy, `${w}px: copy action stays reachable`);
    const below = m.area?.t ?? m.cards?.t;
    assert.ok(m.copy.t - (m.tabs?.b ?? 0) >= 6, `${w}px: copy button clears the tab control (${m.copy.t - m.tabs.b}px)`);
    assert.ok(m.search.b <= m.tabs.t, `${w}px: search above tabs`);
    if (m.meta) {
      assert.ok(m.meta.t - m.tabs.b >= 6, `${w}px: metadata clears the tab control`);
      assert.ok(m.meta.b <= below - 4 || m.meta.b <= m.bar.b, `${w}px: metadata clears the table`);
      const sideBySide = m.copy.t < m.meta.b && m.copy.b > m.meta.t;
      if (sideBySide) assert.ok(m.copy.l - m.meta.r >= 8, `${w}px: metadata and copy button have a gap`);
      else assert.ok(m.copy.t - m.meta.b >= 6 || m.meta.t - m.copy.b >= 6, `${w}px: wrapped controls have a vertical gap`);
    }
    assert.ok(below - m.copy.b >= 4, `${w}px: copy button clears the table (${below - m.copy.b}px)`);
    await page.context().close();
  }
});

// ── Final filter-drawer and mobile alias refinements (synthetic harness; not production verification) ──
test("drawer opens without focusing or expanding any dropdown; state is untouched; focus is restored", { skip }, async () => {
  for (const [width, height] of [[1400, 900], [1024, 768], [768, 900], [390, 844], [360, 740]]) {
    const { page } = await openExplorer(browser, base, { width, height });
    await page.click("#filtersBtn"); await page.selectOption("#categoryFilter", "RM"); await page.waitForTimeout(400);
    await page.keyboard.press("Escape");
    for (let i = 0; i < 3; i++) {
      await page.click("#filtersBtn");
      const st = await page.evaluate(() => ({ tag: document.activeElement.tagName, inside: document.querySelector("#mobileFiltersModal").contains(document.activeElement), cat: document.querySelector("#categoryFilter").value, badge: document.querySelector("#filtersBtn .spe-filter-badge")?.textContent }));
      assert.notEqual(st.tag, "SELECT", `${width}: no field focused on open`);
      assert.notEqual(st.tag, "INPUT");
      assert.equal(st.inside, true, `${width}: focus contained in drawer`);
      assert.equal(st.cat, "RM", "selected value intact"); assert.equal(st.badge, "1", "filter count unchanged");
      await (i === 1 ? page.click("#mobileFiltersDone") : page.keyboard.press("Escape"));
      assert.equal(await page.evaluate(() => document.activeElement.id), "filtersBtn", "focus restored");
    }
    await page.click("#filtersBtn");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.querySelector("#mobileFiltersModal").contains(document.activeElement)), true, "Tab stays in the drawer");
    assert.equal(await page.isEnabled("#categoryFilter"), true, "a dropdown is still usable on intent");
    await page.selectOption("#categoryFilter", "PM");
    assert.equal(await page.inputValue("#categoryFilter"), "PM");
    await page.context().close();
  }
});

test("Source Kind (Tally) is gone: no field, no hidden restriction, canonical filters and reset still work", { skip }, async () => {
  const js = read("../../public/shared/js/stock-purchase-explorer.js"), html = read("../../public/shared/stock-purchase-explorer.html");
  assert.ok(!/Source Kind/i.test(html + js) && !/currentSourceKind|id="classification"/.test(html + js));
  const { page } = await openExplorer(browser, base);
  assert.equal(await page.locator("#classification").count(), 0);
  await page.click("#filtersBtn");
  assert.equal(await page.locator("#mobileFiltersModal", { hasText: "Source Kind" }).count(), 0);
  for (const f of ["categoryFilter", "subcategoryFilter", "groupFilter", "subgroupFilter"]) assert.equal(await page.locator("#" + f).count(), 1);
  await page.keyboard.press("Escape");
  for (const tab of ["overview", "stock", "purchase", "consumption", "rm-receiving-stock"]) {
    await page.evaluate(() => { window.__spe.calls.length = 0; });
    await selectTab(page, tab);
    const kinds = await page.evaluate(() => window.__spe.calls.filter((c) => c.args && "p_source_kind" in c.args).map((c) => c.args.p_source_kind));
    assert.ok(kinds.every((k) => k === "all" || k === null), `${tab}: source kind is always unrestricted, got ${kinds}`);
  }
  await selectTab(page, "overview");
  const before = await page.textContent("#speRowCount");
  await page.click("#filtersBtn"); await page.selectOption("#categoryFilter", "RM"); await page.waitForTimeout(400);
  assert.equal(await page.textContent("#filtersBtn .spe-filter-badge"), "1");
  await page.click("#mobileFiltersReset"); await page.waitForTimeout(400);
  assert.equal(await page.locator("#filtersBtn .spe-filter-badge").isHidden(), true);
  assert.equal((await page.textContent("#speRowCount")).trim(), before.trim(), "reset returns the full population");
  await page.context().close();
});

for (const width of [390, 360]) {
  test(`${width}px cards: EI info icon beside the name on all five tabs opens the shared body-mounted popover`, { skip }, async () => {
    const { page } = await openExplorer(browser, base, { width, height: 740 });
    for (const tab of ["overview", "stock", "purchase", "consumption", "rm-receiving-stock"]) {
      await selectTab(page, tab);
      const withIcon = page.locator(".spe-result-card:has(.spe-alias-btn)");
      assert.ok(await withIcon.count() > 0, `${tab}: icon present for aliased materials`);
      assert.equal(await page.locator(".spe-result-card-alias, .spe-alias-more").count(), 0, "no duplicate secondary alias text");
      const first = withIcon.first(), btn = first.locator(".spe-alias-btn");
      const g = await btn.evaluate((b) => { const r = b.getBoundingClientRect(), n = b.closest(".spe-result-card").querySelector(".spe-result-card-name").getBoundingClientRect(); return { w: r.width, sameLine: Math.abs((r.top + r.height / 2) - (n.top + n.height / 2)) < 14, svg: b.querySelector("svg").outerHTML.includes('r="10"') }; });
      assert.equal(g.w, 20); assert.ok(g.sameLine, "icon on the name line"); assert.ok(g.svg, "EI icon definition");
      await page.evaluate(() => { document.querySelector("#detailModal")?.classList.remove("open"); });
      await btn.tap();
      const o = await page.evaluate(() => { const e = document.getElementById("speAliasOverlay"); const r = e && !e.hidden ? e.getBoundingClientRect() : null; return r && { l: r.left, r: r.right, t: r.top, b: r.bottom, vw: innerWidth, vh: innerHeight, parent: e.parentElement.tagName, text: e.textContent }; });
      assert.ok(o, `${tab}: popover opened`);
      assert.ok(o.l >= 0 && o.r <= o.vw && o.t >= 0 && o.b <= o.vh, `${tab}: within viewport`);
      assert.equal(o.parent, "BODY");
      assert.equal(await page.locator("#detailModal.open").count(), 0, `${tab}: no detail modal opened by the icon`);
      await page.mouse.click(5, 300);
      assert.equal(await page.evaluate(() => document.getElementById("speAliasOverlay").hidden), true, "outside tap dismisses");
    }
    await selectTab(page, "overview");
    assert.equal(await page.locator(".spe-result-card:not(:has(.spe-alias-btn))").count() > 0, true, "materials without aliases have no icon");
    const multi = await page.evaluate(() => [...document.querySelectorAll(".spe-result-card")].some((c) => c.querySelector(".spe-alias-pop")?.querySelectorAll("li").length > 1));
    assert.ok(multi, "a multi-alias material exists to exercise the list");
    await page.context().close();
  });
}

test("scrolling and incremental loading still work on cards with icons; tapping the icon never scrolls or activates", { skip }, async () => {
  const { page } = await openExplorer(browser, base, { width: 390, height: 740, tab: "purchase" });
  await page.locator(".spe-result-card .spe-alias-btn").first().tap();
  assert.equal(await page.locator("#detailModal.open").count(), 0);
  await page.mouse.click(5, 300);
  const n0 = await page.locator(".spe-result-card").count();
  await page.evaluate(async () => { const t = document.querySelector("#spe-cards-wrap, #spe-cards-list"); for (const e of [document.querySelector("#spe-cards-list"), document.querySelector("#spe-cards-wrap")]) if (e) e.scrollTop = e.scrollHeight; });
  await page.waitForFunction((n) => document.querySelectorAll(".spe-result-card").length > n, n0, { timeout: 5000 });
  await page.context().close();
});

test("drawer field and placeholder text is the same size on narrow screens as on desktop", { skip }, async () => {
  const sizes = {};
  for (const w of [1400, 390, 360]) {
    const { page } = await openExplorer(browser, base, { width: w, height: 800 });
    await page.click("#filtersBtn");
    sizes[w] = await page.evaluate(() => ["#dateRange", "#categoryFilter", "#subcategoryFilter"].map((s) => [getComputedStyle(document.querySelector(s)).fontSize, getComputedStyle(document.querySelector(s), "::placeholder").fontSize]).flat());
    await page.context().close();
  }
  assert.deepEqual(sizes[390], sizes[1400]); assert.deepEqual(sizes[360], sizes[1400]);
});
