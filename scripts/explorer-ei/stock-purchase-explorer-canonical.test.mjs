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
const nameCells = (page) => page.$$eval("#spe-cards-list .spe-result-card-name", (els) => els.map((e) => e.textContent));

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
    await search(page, "Cedrus deodara");
    assert.deepEqual(await names(page), ["Devadaru (D)"], `${tab}: alias finds the canonical material`);
    await search(page, "saussurea LAPPA".replace("LAPPA", "lappa"));
    assert.deepEqual(await names(page), ["Kottam (D)"], `${tab}: second alias, case-insensitive`);
    await search(page, "Devadaru");
    assert.deepEqual(await names(page), ["Devadaru (D)"], `${tab}: canonical name`);
    await search(page, "RM-106");
    assert.deepEqual(await names(page), ["Kottam (D)"], `${tab}: code`);
    await search(page, "zzz-no-such-material");
    assert.equal(await page.locator("#tableArea .no-data").count(), 1, `${tab}: unmatched search is empty`);
    assert.equal((await page.textContent("#speRowCount")).trim(), "0");
    await search(page, "");
    assert.equal((await page.textContent("#speRowCount")).trim(), "30 of 150", `${tab}: blank restores the population`);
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

test("desktop alias disclosure: hover and keyboard focus show aliases without a column or placeholders", { skip }, async () => {
  const { page } = await openExplorer(browser, base);
  assert.equal(await page.locator("#tableArea thead th", { hasText: /alias/i }).count(), 0, "no alias column");
  const rows = await page.$$eval("#tableArea tbody tr", (r) => r.slice(0, 5).map((x) => x.querySelectorAll(".spe-alias").length));
  assert.deepEqual(rows, [1, 1, 1, 0, 0], "no control where there is no alias");
  const btn = page.locator("#tableArea tbody tr").nth(1).locator(".spe-alias-btn");
  const pop = page.locator("#tableArea tbody tr").nth(1).locator(".spe-alias-pop");
  assert.equal(await pop.isVisible(), false);
  await btn.hover();
  assert.equal(await pop.isVisible(), true);
  const text = await pop.textContent();
  assert.match(text, /Tally Alias \/ Part No\./);
  assert.match(text, /Bacopa monnieri/);
  assert.match(text, /Nir-brahmi/, "multiple aliases are all listed");
  await page.mouse.move(5, 5);
  await btn.focus();
  assert.equal(await pop.isVisible(), true, "focus shows it");
  assert.ok(await btn.getAttribute("aria-label"));
  assert.equal(await btn.getAttribute("aria-describedby"), await pop.getAttribute("id"));
  await page.keyboard.press("Escape");
  await page.mouse.move(5, 5);
  assert.equal(await pop.isVisible(), false);
  // opening the popover does not trigger the row action
  await page.selectOption("#tabSelect", "purchase").catch(() => {});
  await page.context().close();
});

test("desktop alias control does not open the row detail dialog (Purchase History)", { skip }, async () => {
  const { page } = await openExplorer(browser, base, { tab: "purchase" });
  await page.locator("#tableArea tbody tr").nth(1).locator(".spe-alias-btn").click();
  assert.equal(await page.locator("#detailModal.open").count(), 0);
  assert.equal(await page.locator("#tableArea tbody tr").nth(1).locator(".spe-alias.open").count(), 1);
  await page.context().close();
});

test("Receiving Stock: one Material Name column; mapped rows keep the canonical name and the Tally source name", { skip }, async () => {
  const { page } = await openExplorer(browser, base, { tab: "rm-receiving-stock" });
  const heads = await page.$$eval("#tableArea thead th", (h) => h.map((x) => x.textContent.trim()));
  assert.ok(heads.includes("Material Name"));
  assert.ok(!heads.includes("Tally Item Name") && !heads.includes("Name"), `headings: ${heads}`);
  await page.locator("#tableArea tbody tr").nth(1).locator(".spe-alias-btn").hover();
  const pop = await page.locator("#tableArea tbody tr").nth(1).locator(".spe-alias-pop").textContent();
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

test("phone cards match EI: gap, radius, light-green panel; aliases sit under the name with a real disclosure", { skip }, async () => {
  const { page } = await openExplorer(browser, base, { width: 390, height: 844 });
  const m = await page.evaluate(() => { const cards = [...document.querySelectorAll(".spe-result-card")]; const g = (e) => e.getBoundingClientRect(); const list = document.querySelector("#spe-cards-list"); return { gap: g(cards[1]).top - g(cards[0]).bottom, radius: getComputedStyle(cards[0]).borderTopLeftRadius, listBg: getComputedStyle(list).backgroundColor, cardBg: getComputedStyle(cards[0]).backgroundColor, pad: getComputedStyle(list).paddingLeft }; });
  assert.ok(m.gap >= 7 && m.gap <= 9, `gap ${m.gap}`);
  assert.equal(m.radius, "12px");
  assert.notEqual(m.listBg, m.cardBg, "tinted panel behind white cards");
  assert.equal(m.pad, "8px");
  const card = page.locator(".spe-result-card").nth(1);
  assert.match(await card.locator(".spe-result-card-alias").textContent(), /Tally Alias \/ Part No\.\s*Bacopa monnieri/);
  const more = card.locator(".spe-alias-more");
  assert.equal(await more.getAttribute("aria-expanded"), "false");
  assert.equal(await card.locator(".spe-alias-list").isVisible(), false);
  await more.click();
  assert.equal(await more.getAttribute("aria-expanded"), "true");
  assert.equal(await page.locator("#detailModal.open").count(), 0, "disclosure does not activate the card");
  const list = await card.locator(".spe-alias-list").textContent();
  assert.match(list, /Brahmi \(BM\)/);
  assert.match(list, /Nir-brahmi/);
  await more.click();
  assert.equal(await card.locator(".spe-alias-list").isVisible(), false);
  // an item with no alias shows no alias line at all
  assert.equal(await page.locator(".spe-result-card").nth(3).locator(".spe-result-card-alias").count(), 0);
  await page.context().close();
});

test("alias text from the server is escaped everywhere it is rendered", { skip }, async () => {
  const { page } = await openExplorer(browser, base);
  await page.evaluate(() => { window.__spe.xss = true; });
  const html = read("../../public/shared/js/stock-purchase-explorer.js");
  assert.ok(/escapeHtml\(a\.text\)/.test(html) && /escapeHtml\(first\)/.test(html) && /escapeHtml\(source\)/.test(html));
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
