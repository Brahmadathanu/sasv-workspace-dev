import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = await import(process.env.SASV_PLAYWRIGHT_MODULE || "playwright");
const publicRoot = fileURLToPath(new URL("../public/", import.meta.url));
const origin = "http://inventory-fixture.test";
const url = origin + "/shared/stock-purchase-explorer.html";
const types = { html: "text/html", css: "text/css", js: "text/javascript", svg: "image/svg+xml" };

// The real page and modules run in Chromium. Only the data transport is
// replaced. Old requests deliberately settle after new ones, even when aborted.
const transport = `
export async function inventoryPreviewReady() { return true; }
export function handleSupabaseError(error) { return error.message; }
window.fixtureCalls = [];
function request(endpoint, query = "") {
  const api = {
    abortSignal() { return api; }, select() { return api; }, order() { return api; },
    eq() { return api; }, in() { return api; }, range() { return api; }, limit() { return api; },
    or(s) { query = s.match(/name\\.ilike\\.%([^%]*)%/)?.[1] || ""; return api; },
    then(ok, fail) {
      window.fixtureCalls.push({endpoint, query});
      const name = query || "All materials";
      const item = {inv_stock_item_id:5, code:"RM-5", name, tally_item_name:name,
        uom:"Kg", uom_code:"Kg", source_kind:"rm", qty_value:38, current_stock_qty:38,
        avg_rate_value:1, current_stock_rate:1, total_consumed_qty:2, total_count:1};
      const data = endpoint === "inv_operational_stock"
        ? {enabled:true,scope:"COMPANY",rows:[{stock_item_id:5,stock_status:"VERIFIED_ZERO_STOCK",
            stock_qty:0,mos_months:0,mos_status:"AVAILABLE"}]}
        : endpoint === "fn_rm_rms_stock_filtered_count" ? 1
        : endpoint === "inv_explorer_consumption_canonical_preview" ? [item]
        : /overview|summary_filtered|rms_stock_filtered|v_stock_current_by_item/.test(endpoint) ? [item]
        : [];
      return new Promise(resolve => setTimeout(() => resolve({data,error:null}), query === "Old" ? 850 : 10)).then(ok, fail);
    },
  };
  return api;
}
export const supabase = { from(name) { return request(name); },
  rpc(name, params) { return request(name, params?.p_search || ""); } };
`;

const tabs = [
  ["overview", "inv_explorer_overview_canonical_preview"],
  ["stock", "v_stock_current_by_item"],
  ["purchase", "fn_purchase_summary_filtered"],
  ["consumption", "inv_explorer_consumption_canonical_preview"],
  ["rm-receiving-stock", "fn_rm_rms_stock_filtered"],
];

const browser = await chromium.launch({
  executablePath: process.env.SASV_CHROMIUM || undefined, args: ["--no-sandbox"],
});
try {
  for (const mobile of [false, true]) {
    const context = await browser.newContext({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1400, height: 900 },
      isMobile: mobile, hasTouch: mobile, serviceWorkers: "block",
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", async (route) => {
      const uri = new URL(route.request().url());
      if (uri.origin !== origin) return route.abort();
      if (uri.pathname.endsWith("/supabaseClient.js")) {
        return route.fulfill({ contentType: types.js, body: transport });
      }
      const path = join(publicRoot, uri.pathname);
      try { await access(path); } catch { return route.fulfill({ status: 404 }); }
      await route.fulfill({ path, contentType: types[path.split(".").at(-1)] });
    });
    await page.goto(url);
    const search = page.locator("#search");
    const results = page.locator(mobile ? "#spe-cards-list" : "#tableArea");
    const call = (endpoint, query) => page.waitForFunction(
      ([name, value]) => window.fixtureCalls?.some((entry) => entry.endpoint === name && entry.query === value),
      [endpoint, query],
    );
    const focus = async (text, offset = text.length) => assert.deepEqual(
      await search.evaluate(el => [document.activeElement === el, el.value, el.selectionStart, el.selectionEnd]),
      [true, text, offset, offset],
    );
    const activate = (tab) => mobile ? page.locator("#tabSelect").selectOption(tab) :
      page.locator(`[data-tab="${tab}"]`).click();
    for (const [tab, endpoint] of tabs) {
      await activate(tab);
      const prefix = tab.slice(0, 2);
      const fast = prefix + "Fast";
      await search.fill("");
      await search.pressSequentially(fast, { delay: 35 });
      await call(endpoint, fast);
      await results.getByText(fast, { exact: true }).first().waitFor();
      await focus(fast);

      const slow = prefix + "Slow";
      await search.fill("");
      for (let length = 1; length <= slow.length; length++) {
        const key = slow[length - 1];
        await search.pressSequentially(key);
        await call(endpoint, slow.slice(0, length));
        await results.getByText(slow.slice(0, length), { exact: true }).first().waitFor();
        await focus(slow.slice(0, length));
      }
      await search.press("ArrowLeft");
      await search.press("X");
      const edited = slow.slice(0, -1) + "X" + slow.at(-1);
      await call(endpoint, edited);
      await results.getByText(edited, { exact: true }).first().waitFor();
      await focus(edited, edited.length - 1);

      await search.fill("Old");
      await call(endpoint, "Old");
      const latest = prefix + "Latest";
      await search.fill(latest);
      await call(endpoint, latest);
      await results.getByText(latest, { exact: true }).first().waitFor();
      await page.waitForTimeout(600);
      await results.getByText(latest, { exact: true }).first().waitFor();
      assert.equal(await results.getByText("Old", { exact: true }).count(), 0);
      await focus(latest);
      await page.locator("#searchClear").click();
      await focus("");
      await results.getByText("All materials", { exact: true }).first().waitFor();
      if (tab === "stock") {
        // Provenance lives in the tooltip/data attribute (labels were removed in 8e715a80); MOS is its own column or card line.
        await results.locator('[data-stock-status="verified"]').first().waitFor();
        if (mobile) await results.getByText(/MOS:\s*0$/).first().waitFor();
        else await results.locator("td", { hasText: /^0$/ }).first().waitFor();
      }
      if (tab === "rm-receiving-stock") {
        assert.equal(await results.getByText("Verified", { exact: true }).count(), 0);
      }
    }
    const chip = page.locator("#stockValueChip");
    await chip.click();
    const valueModal = page.getByRole("dialog", { name: "Inventory Stock Value" });
    await valueModal.waitFor();
    await page.keyboard.press("Escape");
    await valueModal.waitFor({ state: "hidden" });
    assert.equal(await chip.evaluate(el => document.activeElement === el), true);

    await activate("purchase");
    const trigger = mobile ? results.locator("[data-id]").first() :
      results.locator("tr[data-id]").first();
    await trigger.waitFor();
    await trigger.evaluate(el => { el.tabIndex = 0; el.focus(); });
    if (mobile) await trigger.press("Enter");
    else await trigger.click();
    const detail = page.getByRole("dialog", { name: "Material details" });
    await detail.waitFor();
    const close = detail.getByRole("button", { name: "Close details" });
    assert.equal(await close.evaluate(el => document.activeElement === el), true);
    await page.keyboard.press("Tab");
    assert.equal(await detail.evaluate(el => el.contains(document.activeElement)), true);
    await page.keyboard.press("Escape");
    await detail.waitFor({ state: "hidden" });
    assert.equal(await trigger.evaluate(el => document.activeElement === el), true);
    assert.deepEqual(errors, []);
    console.log(`PASS: ${mobile ? "390px touch" : "1400px desktop"} · five tabs, caret, clear, out-of-order results and both dialogs`);
    await context.close();
  }

  // Verify the installed service worker serves the release's versioned JS
  // and can reuse those exact assets offline. No RPC result is cached here.
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, "http://localhost").pathname;
    if (path === "/test-pwa") {
      response.writeHead(200, { "content-type": "text/html" }).end("<title>Inventory service worker fixture</title>");
      return;
    }
    try {
      const content = await readFile(join(publicRoot, path));
      response.writeHead(200, { "content-type": types[path.split(".").at(-1)] || "application/octet-stream" }).end(content);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject).listen(0, "127.0.0.1", resolve);
  });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/test-pwa`);
    await page.evaluate(() => navigator.serviceWorker.register("/sw.js").then(() => navigator.serviceWorker.ready));
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    const asset = "/shared/js/operational-stock.js?v=20261211-stock";
    const network = await page.evaluate(path => fetch(path).then(r => r.text()), asset);
    assert.match(network, /inv_operational_stock/);
    await page.waitForFunction(async path => Boolean(await caches.match(path)), asset);
    await context.setOffline(true);
    const cached = await page.evaluate(path => fetch(path).then(r => r.text()), asset);
    assert.equal(cached, network);
    const rpcOffline = await page.evaluate(() => fetch("/rest/v1/rpc/inv_operational_stock", { method: "POST" })
      .then(() => false, () => true));
    assert.equal(rpcOffline, true);
    await context.close();
    console.log("PASS: installed service worker serves versioned stock module and an offline RPC stays unavailable");
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
} finally {
  await browser.close();
}
