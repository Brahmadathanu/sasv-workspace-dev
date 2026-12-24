// MOCKED browser tests (Playwright + stubbed Supabase client). These do NOT exercise hosted PostgREST.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { launch, baseCfg } from "./harness.mjs";
import { PLAN_240, PLAN_480, makeResponse } from "./fixtures.mjs";
import { SUPABASE_STUB, initScript } from "./harness.mjs";

const EVIDENCE = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "../../docs/fill-planner/evidence");
fs.mkdirSync(EVIDENCE, { recursive: true });

let H;
before(async () => { H = await launch(); });
after(async () => { await H.close(); });

const ok = (data) => `async () => ({ data: ${JSON.stringify(data)}, error: null })`;
const setCalc = (page, src) => page.evaluate((s) => window.__fp.setRpc("calc_fill_plan", s), src);
const calcCalls = (page) => page.evaluate(() => window.__fp.calls.filter((c) => c.type === "rpc" && c.name === "calc_fill_plan"));
const pick = async (page, id) => {
  await page.evaluate((v) => { const s = document.getElementById("fp-product"); s.value = v; s.dispatchEvent(new Event("change", { bubbles: true })); }, String(id));
  await page.waitForSelector("#fp-metrics-body tr.fp-m", { state: "attached" });
};
const openMetrics = (page) => page.evaluate(() => { document.getElementById("fp-metrics-drawer").open = true; });
const toastText = async (page) => { await page.waitForSelector(".fp-toast"); return page.locator(".fp-toast").last().innerText(); };
const openPrefs = (page) => page.evaluate(() => { document.getElementById("fp-urgent-drawer").open = true; });
const urgent = async (page, sku, region, units) => { await openPrefs(page); await page.locator(`.fp-urg[data-sku="${sku}"][data-region="${region}"]`).fill(String(units)); };
const packs = (page) => page.$$eval("#fp-metrics-body tr.fp-m > th", (ths) => ths.map((t) => t.firstChild.textContent));
const plan = async (page) => page.$$eval("#fp-body tr.fp-r", (trs) => trs.map((t) => [t.querySelector("th").firstChild.textContent, ...[...t.querySelectorAll("td")].map((c) => c.textContent)]));
const open = async (over, opts) => {
  const s = await H.open(baseCfg(over), opts);
  await s.page.waitForSelector("#fp-main:not([hidden]), #fp-access:not([hidden]) #fp-access-actions:not([hidden])");
  return s;
};
const shot = (page, name) => page.screenshot({ path: path.join(EVIDENCE, name + ".png"), fullPage: false });
const noErrors = (errors) => assert.deepEqual(errors.filter((e) => !/Failed to load resource|manifest/i.test(e)), []);

test("authorised user sees the module; products load through the existing picker only", async () => {
  const { page, errors, context } = await open();
  assert.equal(await page.locator("#fp-main").isVisible(), true);
  assert.equal(await page.locator("#fp-access").isVisible(), false);
  const opts = await page.locator("#fp-product option").allTextContents();
  assert.ok(opts.includes("Sahacharadi Thailam"));
  noErrors(errors);
  await context.close();
});

test("traded products are never offered: the picker asks for an explicit false flag and shows no traded product", async () => {
  const { page, errors, context } = await open();
  const opts = await page.locator("#fp-product option").allTextContents();
  assert.equal(opts.some((t) => /Traded Test Honey/.test(t)), false, "a traded product is not in the picker");
  const calls = await page.evaluate(() => window.__fp.calls.filter((c) => c.type === "from" && c.table === "products"));
  assert.ok(calls.length >= 1 && calls.every((c) => String(c.filters.is_traded_product) === "false"), "the products read filters on is_traded_product = false");
  noErrors(errors);
  await context.close();
});

test("denied user: module hidden, no product or calculation traffic", async () => {
  const { page, context } = await open({ allowed: false });
  assert.equal(await page.locator("#fp-main").isVisible(), false);
  assert.match(await page.locator("#fp-access-text").innerText(), /do not have access/i);
  const calls = await page.evaluate(() => window.__fp.calls);
  assert.deepEqual(calls.filter((c) => c.type === "from" || c.name === "calc_fill_plan"), []);
  await shot(page, "access-denied-desktop");
  await context.close();
});

test("permission check failure fails closed with retry", async () => {
  const context = await H.browser.newContext({ serviceWorkers: "block" });
  const page = await context.newPage();
  await page.route("https://esm.sh/**", (r) => r.fulfill({ contentType: "text/javascript", body: SUPABASE_STUB }));
  await page.addInitScript(initScript(baseCfg()));
  await page.addInitScript(() => {
    window.__fp.rpc.app_has_permission = async () => ({ data: null, error: { code: "XX", message: "down" } });
    window.__fp.rpc.get_user_permissions = async () => ({ data: null, error: { code: "XX", message: "down" } });
  });
  await page.goto(H.base + "/shared/fill-planner.html");
  await page.waitForSelector("#fp-access-retry:not([hidden])");
  assert.equal(await page.locator("#fp-main").isVisible(), false);
  assert.match(await page.locator("#fp-access-text").innerText(), /could not be confirmed/i);
  const calls = await page.evaluate(() => window.__fp.calls);
  assert.deepEqual(calls.filter((c) => c.type === "from" || c.name === "calc_fill_plan"), []);
  await context.close();
});

test("240 kg: one canonical RPC with four named args, exact pinned plan, no legacy reads", async () => {
  const { page, errors, context } = await open();
  await setCalc(page, ok(PLAN_240()));
  await pick(page, 247);
  await page.fill("#fp-bulk", "240");
  await page.click("#fp-run");
  await page.waitForSelector("#fp-result:not([hidden])");
  const calls = await page.evaluate(() => window.__fp.calls);
  const rpcs = calls.filter((c) => c.type === "rpc" && c.name === "calc_fill_plan");
  assert.equal(rpcs.length, 1);
  assert.deepEqual(rpcs[0].args, { p_product_id: 247, p_bulk_base_qty: "240", p_urgent: [], p_excluded: [] });
  const tables = calls.filter((c) => c.type === "from").map((c) => c.table).sort();
  assert.deepEqual([...new Set(tables)], ["godowns", "product_skus", "products", "v_forecast_baseline_effective", "v_sku_mrp_current", "v_sku_stock_current"]); // read-only pre-calculation context for the SKU Metrics matrix; no legacy v_fill_inputs
  const rows = await plan(page); // [pack, IK, OK, total, bulk]
  const find = (pack) => rows.find((r) => r[0] === pack);
  assert.deepEqual(find("100 mL").slice(1, 4), ["0", "1", "1"]);
  assert.deepEqual(find("200 mL").slice(1, 4), ["0", "0", "0"]);
  assert.deepEqual(find("450 mL").slice(1, 4), ["214", "94", "308"]);
  assert.deepEqual(find("5000 mL").slice(1, 4), ["16", "9", "25"]);
  assert.equal(find("450 mL")[4], "126.126");
  assert.deepEqual(await page.$$eval("#fp-head th", (t) => t.map((x) => x.textContent)), ["Pack", "IK", "OK", "Total packs", "Bulk (kg)"]); // no urgent/auto columns for an ordinary plan
  assert.deepEqual(await page.$$eval("#fp-foot td", (t) => t.map((x) => x.textContent)), ["", "", "", "239.967"]); // Total row: only the bulk is totalled, never packs of different sizes
  const recon = (await page.locator("#fp-recon").innerText()).replace(/\s+/g, " ");
  assert.match(recon, /Available bulk 240 kg/);
  assert.match(recon, /Utilised 239\.967 kg/);
  assert.match(recon, /Residual 0\.033 kg/);
  assert.equal(await page.locator("#fp-metrics-drawer").evaluate((d) => d.open), false); // SKU Metrics closes once the plan is calculated
  assert.equal(await page.locator("#fp-urgent-drawer").evaluate((d) => d.open), false);
  assert.equal(await page.locator("#fp-detail").evaluate((d) => d.open), false); // technical detail is a closed drawer
  assert.equal(await page.locator("#fp-h-plan").innerText(), "Fill Plan");
  assert.doesNotMatch(await page.locator("body").innerText(), /remaining bulk \(after urgent/i);
  assert.equal(await page.evaluate(() => document.activeElement.id), "fp-h-plan");
  assert.match(await page.locator("#fp-asof").innerText(), /^(Today|Yesterday|\d+d ago)$/); // stock freshness chip (current stock snapshot)
  await shot(page, "plan-240-desktop");
  noErrors(errors);
  await context.close();
});

test("480 kg pinned plan and copy output agrees exactly with the screen", async () => {
  const { page, context } = await open();
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: H.base });
  await setCalc(page, ok(PLAN_480()));
  await pick(page, 247);
  await page.fill("#fp-bulk", "480");
  await page.press("#fp-bulk", "Enter");
  await page.waitForSelector("#fp-result:not([hidden])");
  const rows = await plan(page);
  const by = (pack) => rows.find((r) => r[0] === pack);
  assert.deepEqual([by("100 mL"), by("200 mL"), by("450 mL"), by("5000 mL")].map((r) => r.slice(1, 4).join("/")), ["0/21/21", "0/0/0", "441/193/634", "33/15/48"]);
  await page.click("#fp-copy-plan");
  assert.equal(await toastText(page), "Fill plan copied.");
  const box = await page.locator("#fp-toasts").boundingBox();
  const vp = page.viewportSize();
  assert.ok(box.x + box.width > vp.width - 40 && box.y + box.height > vp.height - 40, "toast sits at the bottom right");
  const copied = (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, "\n"); // the Windows clipboard returns CRLF
  assert.match(copied, /^Date: .+/m);
  assert.match(copied, /^Product: Sahacharadi Thailam$/m);
  assert.match(copied, /^Bulk: 480 kg$/m);
  assert.ok(copied.includes("FILL PLAN FOR REMAINING BULK\nRegion IK:\n450 mL x 441 Nos\n5000 mL x 33 Nos\n\nRegion OK:\n100 mL x 21 Nos\n450 mL x 193 Nos\n5000 mL x 15 Nos"), copied);
  assert.doesNotMatch(copied, /Total|Residual|Utilised/);
  await page.click("#fp-workings > summary");
  await page.click("#fp-workings-copy");
  await page.waitForFunction(() => /workings copied/.test(document.getElementById("fp-toasts").textContent));
  const work = await page.evaluate(() => navigator.clipboard.readText());
  const shown = await page.$$eval("#fp-workings-body li", (ls) => ls.map((l) => l.dataset.line));
  for (const line of shown) assert.ok(work.includes(line), "copied workings contain every displayed line: " + line);
  assert.match(work, /residual_bulk = available_bulk - used_bulk = 480 - 479\.934 = 0\.066 kg/);
  assert.match(work, /^\[Inputs\]$/m);
  assert.doesNotMatch(work, /benefit|score|-1e9/i);
  await shot(page, "workings-480-desktop");
  await context.close();
});

test("mask is shown before the RPC starts, blocks conflicting input, ignores duplicates and clears on success", async () => {
  const { page, context } = await open();
  await pick(page, 247);
  await page.fill("#fp-bulk", "240");
  await page.evaluate((plan) => {
    window.__release = null;
    window.__maskAtCall = null;
    window.__fp.rpc.calc_fill_plan = () => new Promise((res) => {
      window.__maskAtCall = { hidden: document.getElementById("fp-mask").hidden, busy: document.getElementById("fp-page").getAttribute("aria-busy") };
      window.__release = () => res({ data: plan, error: null });
    });
  }, PLAN_240());
  await page.click("#fp-run");
  await page.waitForFunction(() => window.__release);
  assert.deepEqual(await page.evaluate(() => window.__maskAtCall), { hidden: false, busy: "true" });
  assert.equal(await page.locator("#fp-mask").isVisible(), true);
  assert.match(await page.locator("#fp-mask").innerText(), /Calculating fill plan/);
  assert.equal(await page.evaluate(() => document.getElementById("fp-page").hasAttribute("inert")), true);
  assert.equal(await page.locator("#fp-run").isDisabled(), true);
  await page.evaluate(() => document.getElementById("fp-run").click()); // duplicate click while busy
  await page.keyboard.press("Enter");
  await shot(page, "mask-desktop");
  assert.equal((await calcCalls(page)).length, 1);
  await page.evaluate(() => window.__release());
  await page.waitForSelector("#fp-result:not([hidden])");
  assert.equal(await page.locator("#fp-mask").isVisible(), false);
  assert.equal(await page.evaluate(() => document.getElementById("fp-page").hasAttribute("inert")), false);
  assert.equal((await calcCalls(page)).length, 1);
  await context.close();
});

for (const [name, handler, expect] of [
  ["transport failure", `async () => { throw new TypeError("Failed to fetch"); }`, /Could not reach the server/],
  ["server error", `async () => ({ data: null, error: { code: "XX000", message: "boom <img src=x onerror=window.__xss=1>" } })`, /Calculation failed: boom/],
  ["invalid request (22023)", `async () => ({ data: null, error: { code: "22023", message: "Urgent orders exceed the available bulk" } })`, /Urgent orders exceed the available bulk/],
  ["stale traded or inactive product", `async () => ({ data: null, error: { code: "22023", message: "Unknown/inactive product or invalid conversion" } })`, /not available for fill planning[\s\S]*Nothing was calculated\. Choose another product\./],
  ["legacy array response", `async () => ({ data: [{ sku_id: 1, region_code: "IK", units_to_fill: 3 }], error: null })`, /could not be used/],
  ["empty object response", `async () => ({ data: {}, error: null })`, /could not be used/],
  ["null response", `async () => ({ data: null, error: null })`, /could not be used/],
]) {
  test(`failure is never a successful empty plan: ${name}`, async () => {
    const { page, context } = await open();
    await setCalc(page, handler);
    await pick(page, 247);
    await page.fill("#fp-bulk", "240");
    await page.click("#fp-run");
    await page.waitForFunction(() => document.getElementById("fp-mask").hidden);
    assert.match(await page.locator("#msg").innerText(), expect);
    assert.equal(await page.locator("#fp-result").isVisible(), false);
    assert.equal(await page.evaluate(() => window.__xss), undefined);
    assert.equal(await page.locator("#fp-run").isDisabled(), false); // editable and retryable
    assert.equal(await page.evaluate(() => document.getElementById("fp-page").hasAttribute("inert")), false);
    await context.close();
  });
}

test("permission denial from the server clears the plan and shows the denied state", async () => {
  const { page, context } = await open();
  await setCalc(page, ok(PLAN_240()));
  await pick(page, 247);
  await page.fill("#fp-bulk", "240");
  await page.click("#fp-run");
  await page.waitForSelector("#fp-result:not([hidden])");
  await page.evaluate(() => {
    window.__fp.setRpc("calc_fill_plan", `async () => ({ data: null, error: { code: "42501", message: "permission denied for function calc_fill_plan" } })`);
    window.__fp.rpc.app_has_permission = async () => ({ data: false, error: null });
  });
  await page.fill("#fp-bulk", "241");
  await page.click("#fp-run");
  await page.waitForSelector("#fp-access:not([hidden])");
  assert.equal(await page.locator("#fp-main").isVisible(), false);
  assert.equal(await page.locator("#fp-body tr").count(), 0); // DOM holds no residual plan
  assert.equal(await page.locator("#fp-mask").isVisible(), false);
  await context.close();
});

test("session expiry shows a sign-in message and clears the plan", async () => {
  const { page, context } = await open();
  await setCalc(page, `async () => ({ data: null, error: { code: "PGRST301", message: "JWT expired" } })`);
  await pick(page, 247);
  await page.fill("#fp-bulk", "240");
  await page.click("#fp-run");
  await page.waitForSelector("#fp-access[data-state='expired']");
  assert.match(await page.locator("#fp-access-text").innerText(), /session has expired/i);
  assert.equal(await page.locator("#fp-main").isVisible(), false);
  await context.close();
});

test("sign-out clears results and inputs", async () => {
  const { page, context } = await open();
  await setCalc(page, ok(PLAN_240()));
  await pick(page, 247);
  await page.fill("#fp-bulk", "240");
  await page.click("#fp-run");
  await page.waitForSelector("#fp-result:not([hidden])");
  let homeRequested = false;
  await page.route("**/utilities-hub/index.html", (r) => { homeRequested = true; r.fulfill({ status: 204 }); }); // keep the page alive to inspect it
  await page.evaluate(() => window.__fp.authCb("SIGNED_OUT", null));
  await page.waitForTimeout(200);
  assert.equal(homeRequested, true, "signed-out user is sent Home");
  assert.equal(await page.locator("#fp-body tr").count(), 0);
  assert.equal(await page.locator("#fp-workings-body *").count(), 0);
  assert.equal(await page.inputValue("#fp-bulk"), "");
  await context.close();
});

test("a different user signing in never sees the previous user's plan", async () => {
  const { page, context } = await open();
  await setCalc(page, ok(PLAN_240()));
  await pick(page, 247);
  await page.fill("#fp-bulk", "240");
  await page.click("#fp-run");
  await page.waitForSelector("#fp-result:not([hidden])");
  await page.evaluate(() => { window.__fp.session = { user: { id: "user-2" } }; window.__fp.authCb("SIGNED_IN", { user: { id: "user-2" } }); });
  await page.waitForFunction(() => document.getElementById("fp-result").hidden);
  assert.equal(await page.locator("#fp-body tr").count(), 0);
  await context.close();
});

test("a response arriving after the product changed is discarded (no stale render)", async () => {
  const { page, context } = await open();
  await pick(page, 247);
  await page.fill("#fp-bulk", "240");
  await page.evaluate((plan) => {
    window.__release = null;
    window.__fp.rpc.calc_fill_plan = () => new Promise((res) => { window.__release = () => res({ data: plan, error: null }); });
  }, PLAN_240());
  await page.click("#fp-run");
  await page.waitForFunction(() => window.__release);
  await page.evaluate(() => { const s = document.getElementById("fp-product"); s.value = "115"; s.dispatchEvent(new Event("change", { bubbles: true })); });
  assert.equal(await page.locator("#fp-mask").isVisible(), false); // newer state owns the page
  await page.evaluate(() => window.__release());
  await page.waitForTimeout(150);
  assert.equal(await page.locator("#fp-result").isVisible(), false);
  assert.equal(await page.locator("#fp-body tr").count(), 0);
  assert.equal(await page.locator("#fp-run").isDisabled(), false);
  assert.deepEqual(await packs(page), ["100 g", "500 g"]);
  await context.close();
});

test("rapid product switching ends with the last product's pack sizes only", async () => {
  const { page, context } = await open();
  await page.evaluate(() => {
    for (const v of ["247", "115", "900", "247", "115"]) { const s = document.getElementById("fp-product"); s.value = v; s.dispatchEvent(new Event("change", { bubbles: true })); }
  });
  await page.waitForFunction(() => document.querySelectorAll("#fp-metrics-body tr.fp-m").length === 2);
  assert.deepEqual(await packs(page), ["100 g", "500 g"]);
  assert.equal(await page.locator("#fp-uom").innerText(), "kg");
  await context.close();
});

test("changing bulk, urgent orders or exclusions marks the plan stale and disables copy; product change clears it", async () => {
  const { page, context } = await open();
  await setCalc(page, ok(PLAN_240()));
  await pick(page, 247);
  await page.fill("#fp-bulk", "240");
  await page.click("#fp-run");
  await page.waitForSelector("#fp-result:not([hidden])");
  assert.equal(await page.locator("#fp-copy-plan").isDisabled(), false);
  await page.fill("#fp-bulk", "250");
  assert.equal(await page.locator("#fp-stale").isVisible(), true);
  assert.equal(await page.locator("#fp-copy-plan").isDisabled(), true);
  assert.equal(await page.locator("#fp-workings-copy").isDisabled(), true);
  await page.click("#fp-run");
  await page.waitForFunction(() => !document.getElementById("fp-result").hidden && document.getElementById("fp-mask").hidden && document.getElementById("fp-stale").hidden);
  assert.equal(await page.locator("#fp-copy-plan").isDisabled(), false);
  await openMetrics(page);
  await openPrefs(page);
  await page.click('.fp-incl[data-sku="296"]');
  assert.equal(await page.locator("#fp-stale").isVisible(), true);
  await pick(page, 115);
  assert.equal(await page.locator("#fp-result").isVisible(), false);
  await context.close();
});

test("urgent orders and exclusions: request shape, conflict prevention and reversal", async () => {
  const { page, context } = await open();
  const resp = makeResponse({ bulk: "240", excluded: [296], alloc: { 299: { OK: [3, 5] }, 297: { IK: [0, 100], OK: [0, 60] } } });
  await setCalc(page, ok(resp));
  await pick(page, 247);
  await page.fill("#fp-bulk", "240");
  assert.equal(await page.locator("#fp-urgent-drawer").evaluate((d) => d.open), false); // closed by default
  // leave out 200 mL with its Include box
  await page.click('.fp-incl[data-sku="296"]');
  assert.equal(await page.locator("#fp-prefs-line").innerText(), "Excluded: 200 mL");
  assert.match(await page.locator("#fp-excl-count").innerText(), /1 left out/);
  assert.equal(await page.locator("#fp-metrics-body tr.is-excluded").count(), 1);
  // an excluded pack size cannot take an urgent order
  await openPrefs(page);
  assert.equal(await page.locator('.fp-urg[data-sku="296"][data-region="IK"]').isDisabled(), true);
  await urgent(page, "299", "OK", "3");
  await urgent(page, "297", "IK", "4");
  // leaving out a pack size that has an urgent order is refused
  await page.click('.fp-incl[data-sku="299"]');
  assert.match(await page.locator("#fp-excl-msg").innerText(), /urgent order/i);
  assert.equal(await page.locator('.fp-incl[data-sku="299"]').isChecked(), true);
  await page.click("#fp-run");
  await page.waitForSelector("#fp-result:not([hidden])");
  const [call] = await calcCalls(page);
  assert.deepEqual(call.args, {
    p_product_id: 247, p_bulk_base_qty: "240",
    p_urgent: [{ sku_id: 297, region_code: "IK", units: 4 }, { sku_id: 299, region_code: "OK", units: 3 }],
    p_excluded: [296],
  });
  assert.equal(await page.locator("#fp-body tr.is-excluded").count(), 1); // one pack size row
  assert.match(await page.locator("#fp-body tr.is-excluded").first().innerText(), /Excluded/);
  // urgent breakdown columns appear only because urgent orders exist
  assert.deepEqual(await page.$$eval("#fp-head th", (t) => t.map((x) => x.textContent)), ["Pack", "IK", "OK", "Total packs", "Urgent", "automatic", "Bulk (kg)"]);
  assert.equal(await page.locator("#fp-prefs-line").innerText(), "Excluded: 200 mL · Urgent: 450 mL → IK × 4, 5000 mL → OK × 3");
  assert.equal(await page.locator("#fp-urgent-count").innerText(), "2 orders");
  await shot(page, "plan-urgent-excluded-desktop");
  // reverse
  await openMetrics(page);
  await page.click('.fp-incl[data-sku="296"]');
  assert.equal(await page.locator("#fp-metrics-body tr.is-excluded").count(), 0);
  await context.close();
});

test("validation: invalid bulk, quantity, region and conflicts block the request before any call", async () => {
  const { page, context } = await open();
  await setCalc(page, ok(PLAN_240()));
  await pick(page, 247);
  await page.click("#fp-run");
  assert.match(await page.locator("#fp-bulk-err").innerText(), /Enter the available bulk/);
  assert.equal(await page.evaluate(() => document.activeElement.id), "fp-bulk");
  for (const bad of ["0", "-3", "abc", "1e3"]) {
    await page.fill("#fp-bulk", bad);
    await page.click("#fp-run");
    assert.notEqual(await page.locator("#fp-bulk-err").innerText(), "", bad);
  }
  await page.fill("#fp-bulk", "240");
  await urgent(page, "299", "OK", "1.5");
  await page.click("#fp-run");
  assert.match(await page.locator("#fp-urgent-msg").innerText(), /5000 mL OK: .*whole number/);
  assert.equal(await page.locator('.fp-urg[data-sku="299"][data-region="OK"]').getAttribute("aria-invalid"), "true");
  assert.equal((await calcCalls(page)).length, 0);
  await context.close();
});

test("all SKUs excluded and urgent-only results render as normal plans with explicit residual", async () => {
  const { page, context } = await open();
  const allEx = makeResponse({ bulk: "240", excluded: [295, 296, 297, 299], alloc: {}, status: "unallocated", residualReason: "all_excluded" });
  await setCalc(page, ok(allEx));
  await pick(page, 247);
  await page.fill("#fp-bulk", "240");
  await page.click("#fp-run");
  await page.waitForSelector("#fp-result:not([hidden])");
  assert.match((await page.locator("#fp-recon").innerText()).replace(/\s+/g, " "), /Residual 240 kg/);
  assert.match(await page.locator("#fp-recon .is-warn").getAttribute("title"), /Every SKU was excluded/);
  assert.doesNotMatch(await page.locator("#fp-notes").innerText(), /Unallocated residual/);
  assert.equal(await page.locator("#fp-body tr.is-excluded").count(), 4);
  const uo = makeResponse({ bulk: "4.55", alloc: { 299: { OK: [1, 0] } }, residualReason: "no_demand" });
  await setCalc(page, ok(uo));
  await page.fill("#fp-bulk", "4.55");
  await urgent(page, "299", "OK", "1");
  await page.click("#fp-run");
  await page.waitForFunction(() => /Urgent orders only/.test(document.getElementById("fp-status").textContent));
  assert.match((await page.locator("#fp-recon").innerText()).replace(/\s+/g, " "), /Urgent 4\.55 kg/);
  assert.match((await page.locator("#fp-recon").innerText()).replace(/\s+/g, " "), /Automatic 0 kg/);
  assert.match((await page.locator("#fp-recon").innerText()).replace(/\s+/g, " "), /Residual 0 kg/);
  await context.close();
});

test("high projected MOS is a non-blocking review warning", async () => {
  const { page, context } = await open();
  const r = makeResponse({ bulk: "240", alloc: { 295: { IK: [0, 5] } } });
  Object.assign(r.rows.find((x) => x.sku_id === 295 && x.region_code === "IK"), { pre_mos: 8, post_mos: 13.5 });
  await setCalc(page, ok(r));
  await pick(page, 247);
  await page.fill("#fp-bulk", "240");
  await page.click("#fp-run");
  await page.waitForSelector("#fp-result:not([hidden])");
  assert.match(await page.locator("#fp-notes").innerText(), /Newly excessive projected coverage/);
  // the 295 row (newly crossing 12 months) and the 296 row (already high) are flagged for review
  const flagged = await page.locator("#fp-body tr.is-review").allInnerTexts();
  assert.equal(flagged.length, 2);
  assert.ok(flagged.some((t) => /100 mL/.test(t) && /review/.test(t)), flagged.join("|"));
  await page.click("#fp-detail > summary");
  assert.match(await page.locator("#fp-detail-body tr.is-review").first().innerText(), /8\.00[\s\S]*13\.50/);
  assert.equal(await page.locator("#fp-copy-plan").isDisabled(), false);
  await context.close();
});

test("database-derived strings are inert text everywhere", async () => {
  const evil = `<img src=x onerror="window.__xss=1">`;
  const { page, context } = await open();
  const r = makeResponse({ bulk: "240", item: evil, productId: 900, skus: [{ id: 901, pack_size: evil, uom: "L", pack: "1", IK: [0, 5], OK: [0, 5] }], alloc: { 901: { IK: [0, 100], OK: [0, 140] } }, warnings: [evil, "<script>window.__xss=2</script>"] });
  await setCalc(page, ok(r));
  await pick(page, 900);
  assert.equal(await page.evaluate(() => window.__xss), undefined);
  assert.equal(await page.locator("#fp-metrics-body img").count(), 0);
  await page.fill("#fp-bulk", "240");
  await page.click("#fp-run");
  await page.waitForSelector("#fp-result:not([hidden])");
  await page.click("#fp-workings > summary");
  assert.equal(await page.locator("#fp-page img, #fp-page script, #fp-product option img").count(), 0);
  assert.equal(await page.evaluate(() => window.__xss), undefined);
  assert.match(await page.locator("#fp-notes").innerText(), /<img/); // visible as literal text
  await context.close();
});

test("mobile 390px: cards, no horizontal overflow, mask and plan readable", async () => {
  const { page, context } = await open({}, { width: 390, height: 844 });
  await setCalc(page, ok(PLAN_240()));
  await pick(page, 247);
  await page.fill("#fp-bulk", "240");
  await shot(page, "inputs-mobile");
  await page.click("#fp-run");
  await page.waitForSelector("#fp-result:not([hidden])");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, "horizontal overflow " + overflow);
  assert.equal(await page.locator("#fp-table").isVisible(), false); // the plan becomes cards on a phone
  assert.equal(await page.locator("#fp-plan-cards .fp-pcard").count(), 5); // four pack sizes + Total
  assert.equal(await page.locator("#fp-plan-cards .fp-pcard").first().isVisible(), true);
  assert.deepEqual((await plan(page)).find((r) => r[0] === "450 mL").slice(1, 4), ["214", "94", "308"]);
  await page.locator("#fp-result").scrollIntoViewIfNeeded();
  await shot(page, "plan-240-mobile");
  await context.close();
});

test("keyboard: Include boxes are real checkboxes and work with the keyboard", async () => {
  const { page, context } = await open();
  await pick(page, 247);
  const boxes = await page.$$eval(".fp-incl", (bs) => bs.map((b) => [b.checked, b.getAttribute("aria-label")]));
  assert.equal(boxes.length, 4);
  assert.match(boxes[0][1], /^Include 100 mL in the fill$/);
  await page.focus('.fp-incl[data-sku="295"]');
  await page.keyboard.press("Space");
  assert.equal(await page.locator('.fp-incl[data-sku="295"]').isChecked(), false);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.sku), "295");
  await page.keyboard.press("Space");
  assert.equal(await page.locator('.fp-incl[data-sku="295"]').isChecked(), true);
  await context.close();
});

test("searchable product picker still drives the module through the real UI (type, arrow, Enter)", async () => {
  const { page, context } = await open();
  await setCalc(page, ok(PLAN_240()));
  const input = page.locator(".sasv-search-select__input");
  await input.click();
  await input.fill("Sahach");
  await page.waitForTimeout(400); // picker debounce
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.waitForSelector("#fp-metrics-body tr.fp-m", { state: "attached" });
  assert.equal(await page.inputValue("#fp-product"), "247");
  assert.equal(await page.evaluate(() => document.activeElement.id), "fp-bulk");
  assert.equal(await input.inputValue(), "Sahacharadi Thailam");
  await page.keyboard.type("240");
  await page.keyboard.press("Enter");
  await page.waitForSelector("#fp-result:not([hidden])");
  await shot(page, "plan-240-desktop");
  await context.close();
});

test("pack-size selector offers only active, non-sample commercial SKUs (same rule as the server)", async () => {
  const { page, context } = await open();
  await pick(page, 247);
  assert.deepEqual(await packs(page), ["100 mL", "200 mL", "450 mL", "5000 mL"]); // 10 mL sample and 50 mL inactive never shown
  const q = (await page.evaluate(() => window.__fp.calls)).filter((c) => c.type === "from" && c.table === "product_skus").at(-1);
  assert.equal(q.filters.is_sample, false);
  assert.equal(q.filters.is_active, true);
  await context.close();
});

test("very small bulk: exact string is sent and an all-zero plan with the full residual is a normal result", async () => {
  const { page, context } = await open();
  const resp = makeResponse({ bulk: "0.0001", alloc: {}, status: "unallocated", residualReason: "pack_does_not_fit" });
  await setCalc(page, ok(resp));
  await pick(page, 247);
  await page.fill("#fp-bulk", "0.0001");
  await page.click("#fp-run");
  await page.waitForSelector("#fp-result:not([hidden])");
  assert.equal((await calcCalls(page))[0].args.p_bulk_base_qty, "0.0001");
  const recon = (await page.locator("#fp-recon").innerText()).replace(/\s+/g, " ");
  assert.match(recon, /Available bulk 0\.0001 kg/);
  assert.match(recon, /Utilised 0 kg/);
  assert.match(recon, /Residual 0\.0001 kg/);
  assert.match(await page.locator("#fp-status").innerText(), /Nothing allocated/);
  assert.match(await page.locator("#fp-recon .is-warn").getAttribute("title"), /smaller than any eligible pack/);
  assert.equal((await plan(page)).every((r) => r[3] === "0"), true);
  await context.close();
});

test("very large bulk: long decimal string is sent unchanged and big exact totals are not rounded", async () => {
  const { page, context } = await open();
  const resp = makeResponse({ bulk: "1000000", alloc: { 297: { IK: [0, 1500000], OK: [0, 500000] } }, residualReason: "limits_reached" });
  await setCalc(page, ok(resp));
  await pick(page, 247);
  await page.fill("#fp-bulk", "999999999999.123456789");
  await page.click("#fp-run");
  await page.waitForSelector("#fp-result:not([hidden])");
  assert.equal((await calcCalls(page))[0].args.p_bulk_base_qty, "999999999999.123456789");
  const r450 = (await plan(page)).find((r) => r[0] === "450 mL");
  assert.deepEqual(r450.slice(1, 5), ["1500000", "500000", "2000000", "819000"]); // 2,000,000 × 0.4095 exactly
  await page.fill("#fp-bulk", "1000000000000000001");
  await page.click("#fp-run");
  assert.match(await page.locator("#fp-bulk-err").innerText(), /larger than the supported maximum/);
  assert.equal((await calcCalls(page)).length, 1);
  await context.close();
});

test("zero demand: no allocation, dashes for MOS, explicit reason and residual", async () => {
  const { page, context } = await open();
  const skus = [
    { id: 295, pack_size: 100, uom: "mL", pack: "0.091", IK: [10, 0], OK: [0, 0] },
    { id: 296, pack_size: 200, uom: "mL", pack: "0.182", IK: [0, 0], OK: [5, 0] },
  ];
  const resp = makeResponse({ bulk: "50", skus, alloc: {}, status: "unallocated", residualReason: "no_demand", targetMos: null });
  await setCalc(page, ok(resp));
  await pick(page, 247);
  await page.fill("#fp-bulk", "50");
  await page.click("#fp-run");
  await page.waitForSelector("#fp-result:not([hidden])");
  assert.match((await page.locator("#fp-recon").innerText()).replace(/\s+/g, " "), /Residual 50 kg/);
  assert.match(await page.locator("#fp-recon .is-warn").getAttribute("title"), /No eligible SKU has demand/);
  await page.click("#fp-detail > summary");
  const cells = await page.$$eval("#fp-detail-body tr", (trs) => trs.map((t) => [...t.children].map((c) => c.textContent)));
  assert.ok(cells.every((c) => c[6] === "—" && c[9] === "—" && c[10] === "No demand"), JSON.stringify(cells));
  await context.close();
});

test("delayed response: mask stays up until it arrives, then the plan renders", async () => {
  const { page, context } = await open({}, { clock: true });
  await pick(page, 247);
  await page.fill("#fp-bulk", "240");
  await page.evaluate((plan) => { window.__fp.rpc.calc_fill_plan = () => new Promise((res) => setTimeout(() => res({ data: plan, error: null }), 8000)); }, PLAN_240());
  await page.click("#fp-run");
  await page.clock.runFor(200);
  await page.clock.runFor(4000);
  assert.equal(await page.locator("#fp-mask").isVisible(), true);
  assert.equal(await page.locator("#fp-result").isVisible(), false);
  await page.clock.runFor(5000);
  await page.waitForSelector("#fp-result:not([hidden])");
  assert.equal(await page.locator("#fp-mask").isVisible(), false);
  await context.close();
});

test("timeout: request is aborted after 60 s, no plan appears, and the next attempt succeeds", async () => {
  const { page, context } = await open({}, { clock: true });
  await pick(page, 247);
  await page.fill("#fp-bulk", "240");
  await page.evaluate(() => { window.__aborted = false; window.__fp.rpc.calc_fill_plan = (a, sig) => new Promise(() => { sig?.addEventListener("abort", () => { window.__aborted = true; }); }); });
  await page.click("#fp-run");
  await page.clock.runFor(200);
  assert.equal(await page.locator("#fp-mask").isVisible(), true);
  await page.clock.runFor(59000);
  assert.equal(await page.locator("#fp-mask").isVisible(), true); // still waiting before the limit
  await page.clock.runFor(2000);
  await page.waitForFunction(() => document.getElementById("fp-mask").hidden);
  assert.match(await page.locator("#msg").innerText(), /timed out/i);
  assert.equal(await page.locator("#fp-result").isVisible(), false);
  assert.equal(await page.evaluate(() => window.__aborted), true);
  assert.equal(await page.locator("#fp-run").isDisabled(), false);
  // recovery
  await page.evaluate((plan) => { window.__fp.rpc.calc_fill_plan = async () => ({ data: plan, error: null }); }, PLAN_240());
  await page.click("#fp-run");
  await page.clock.runFor(200);
  await page.waitForSelector("#fp-result:not([hidden])");
  assert.equal(await page.locator("#msg").innerText(), "");
  await context.close();
});

test("progressive disclosure: SKU Metrics open, urgent orders and workings closed; active choices and warnings stay visible", async () => {
  const { page, context } = await open();
  const resp = makeResponse({ bulk: "240", excluded: [296], alloc: { 299: { OK: [2, 4] }, 297: { IK: [0, 100] } } });
  await setCalc(page, ok(resp));
  await pick(page, 247);
  await page.fill("#fp-bulk", "240");
  await page.click('.fp-incl[data-sku="296"]');
  await urgent(page, "299", "OK", "2");
  await page.evaluate(() => { document.getElementById("fp-urgent-drawer").open = false; });
  // collapsed drawer: the active choices are still on the page
  assert.equal(await page.locator("#fp-prefs-line").isVisible(), true);
  assert.match(await page.locator("#fp-prefs-line").innerText(), /Excluded: 200 mL/);
  assert.match(await page.locator("#fp-prefs-line").innerText(), /Urgent: 5000 mL → OK × 2/);
  await page.click("#fp-run");
  await page.waitForSelector("#fp-result:not([hidden])");
  assert.equal(await page.locator("#fp-recon").isVisible(), true);
  assert.equal(await page.locator("#fp-notes").isVisible(), true);
  assert.equal(await page.locator("#fp-metrics-table").isVisible(), false); // closed after Calculate; the plan takes over
  await page.click("#fp-metrics-drawer > summary");
  assert.equal(await page.locator("#fp-metrics-table").isVisible(), true); // and can be reopened
  await page.click("#fp-metrics-drawer > summary");
  assert.equal(await page.locator("#fp-detail-table").isVisible(), false);
  assert.equal(await page.locator("#fp-workings-body").isVisible(), false);
  await page.click("#fp-detail > summary");
  assert.equal(await page.locator("#fp-detail-body tr").count(), 8);
  assert.deepEqual(await page.$$eval("#fp-detail-head th", (t) => t.map((x) => x.textContent)), ["Pack", "Region", "Stock", "Forecast / mo", "12-mo avg", "Demand used", "MOS now", "Urgent", "Auto", "MOS after", "Status"]);
  assert.equal(await page.locator("details details").count(), 1); // the only nested disclosure is "About these figures" inside SKU Metrics
  await shot(page, "plan-urgent-detail-desktop");
  await page.click("#fp-reset");
  assert.equal(await page.locator("#fp-prefs-line").isVisible(), false);
  assert.equal(await page.locator("#fp-result").isVisible(), false);
  assert.equal(await page.locator(".fp-urg:not(:placeholder-shown)").count(), 0);
  await context.close();
});

test("SKU Metrics matrix: MRP, depot stock, governed forecast for the planned month, MOS and snapshot chip", async () => {
  const { page, context } = await open();
  await pick(page, 247);
  await page.waitForFunction(() => /Today|Yesterday|d ago/.test(document.getElementById("fp-asof").textContent));
  const rows = await page.$$eval("#fp-metrics-body tr.fp-m", (trs) => trs.map((t) => [t.querySelector("th").firstChild.textContent, ...[...t.querySelectorAll("td")].slice(0, 11).map((c) => c.textContent)]));
  // pack, MRP IK/OK, stock IK/KKD/OK, forecast IK/KKD/OK, MOS IK/KKD/OK
  assert.deepEqual(rows[0], ["100 mL", "100", "110", "1021", "40", "175", "190", "34", "54", "5.37", "1.18", "3.24"].slice(0, 12));
  assert.deepEqual(rows[1].slice(0, 1).concat(rows[1].slice(3, 6)), ["200 mL", "2268", "0", "816"]);
  assert.equal(rows[3][7], "—"); // 5000 mL has no forecast rows: dash, never zero
  // the forecast of another month is ignored (9999 would otherwise be added)
  assert.notEqual(rows[0][7], "10189");
  const calls = await page.evaluate(() => window.__fp.calls.filter((c) => c.type === "from" && c.table === "v_forecast_baseline_effective"));
  assert.match(calls[0].filters.month_start, /^\d{4}-\d{2}-01$/);
  await page.click("#fp-metrics-info > summary");
  assert.equal(await page.locator("#fp-metrics-note").innerText().then((t) => /IK region = IK depot \+ KKD/.test(t)), true);
  await context.close();
});

test("SKU Metrics: a failed stock or forecast read never blocks the plan and is stated plainly", async () => {
  const { page, context } = await open();
  await page.evaluate(() => { window.__fp.tableError.v_sku_stock_current = { message: "boom" }; });
  await setCalc(page, ok(PLAN_240()));
  await pick(page, 247);
  await page.waitForFunction(() => /could not be loaded/.test(document.getElementById("fp-metrics-err").textContent));
  assert.equal(await page.locator("#fp-run").isDisabled(), false);
  await page.fill("#fp-bulk", "240");
  await page.click("#fp-run");
  await page.waitForSelector("#fp-result:not([hidden])");
  assert.equal((await calcCalls(page)).length, 1);
  await context.close();
});

test("phone widths 360 and 390: no horizontal overflow with a plan, urgent columns, drawers open", async () => {
  for (const width of [360, 390]) {
    const { page, context } = await open({}, { width, height: 800 });
    const resp = makeResponse({ bulk: "240", excluded: [296], alloc: { 299: { OK: [3, 5] }, 297: { IK: [0, 214], OK: [0, 94] } } });
    await setCalc(page, ok(resp));
    await pick(page, 247);
    await page.fill("#fp-bulk", "240");
    await urgent(page, "299", "OK", "3");
    await page.click('.fp-incl-card[data-sku="296"]');
    await shot(page, `prefs-open-mobile-${width}`);
    await page.click("#fp-run");
    await page.waitForSelector("#fp-result:not([hidden])");
      await page.click("#fp-workings > summary");
    const pageOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(pageOverflow <= 1, `${width}px page overflow ${pageOverflow}`);
    assert.equal(await page.locator("#fp-metrics-table").isVisible(), false); // matrix becomes one card per pack size
    const mainTable = await page.evaluate(() => { const w = document.querySelector("#fp-table").parentElement; return w.scrollWidth - w.clientWidth; });
    assert.ok(mainTable <= 1, `${width}px compact table fits without scrolling (${mainTable})`);
    const tiny = await page.$$eval("#fp-page button, #fp-page input:not([type=checkbox]), #fp-page select", (els) => els.filter((e) => e.offsetParent && e.getBoundingClientRect().height < 28).map((e) => e.id || e.className || e.tagName));
    assert.equal(tiny.length, 0, "controls keep a usable touch height: " + tiny.join(","));
    if (width === 390) { await page.locator("#fp-result").scrollIntoViewIfNeeded(); await shot(page, "plan-urgent-mobile"); }
    await context.close();
  }
});

test("tablet widths 768, 820 and 1024: SKU Metrics scrolls inside its own box and the page never overflows", async () => {
  for (const width of [768, 820, 1024]) {
    const { page, context } = await open({}, { width, height: 900 });
    await setCalc(page, ok(PLAN_240()));
    await pick(page, 247);
    await page.fill("#fp-bulk", "240");
    await page.click("#fp-run");
    await page.waitForSelector("#fp-result:not([hidden])");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 1, `${width}px page overflow ${overflow}`);
    const header = await page.evaluate(() => { const r = document.getElementById("homeBtn").getBoundingClientRect(); return r.right <= window.innerWidth; });
    assert.equal(header, true, `${width}px HOME button stays on screen`);
    if (width === 820) await shot(page, "plan-240-tablet");
    await context.close();
  }
});

test("SKU Metrics closes when Calculate starts (button or Enter) and reopens on Reset or a new product", async () => {
  const { page, context } = await open();
  await setCalc(page, ok(PLAN_240()));
  await pick(page, 247);
  assert.equal(await page.locator("#fp-metrics-drawer").evaluate((d) => d.open), true);
  await page.fill("#fp-bulk", "240");
  await page.press("#fp-bulk", "Enter");
  await page.waitForSelector("#fp-result:not([hidden])");
  assert.equal(await page.locator("#fp-metrics-drawer").evaluate((d) => d.open), false);
  assert.equal(await page.locator("#fp-prefs-line").isVisible(), false); // nothing excluded: no extra line
  await page.click("#fp-reset");
  assert.equal(await page.locator("#fp-metrics-drawer").evaluate((d) => d.open), true);
  await page.fill("#fp-bulk", "240");
  await page.click("#fp-run");
  await page.waitForSelector("#fp-result:not([hidden])");
  assert.equal(await page.locator("#fp-metrics-drawer").evaluate((d) => d.open), false);
  await pick(page, 115);
  assert.equal(await page.locator("#fp-metrics-drawer").evaluate((d) => d.open), true);
  await context.close();
});

test("an invalid request leaves SKU Metrics open", async () => {
  const { page, context } = await open();
  await pick(page, 247);
  await page.click("#fp-run"); // no bulk
  assert.equal(await page.locator("#fp-metrics-drawer").evaluate((d) => d.open), true);
  await context.close();
});

test("About these figures is a closed drawer; load failure is still plainly visible", async () => {
  const { page, context } = await open();
  await pick(page, 247);
  assert.equal(await page.locator("#fp-metrics-info").evaluate((d) => d.open), false);
  assert.equal(await page.locator("#fp-metrics-note").isVisible(), false);
  await page.click("#fp-metrics-info > summary");
  assert.match(await page.locator("#fp-metrics-note").innerText(), /IK region = IK depot \+ KKD; OK region = OK depot/);
  assert.match(await page.locator("#fp-metrics-note").innerText(), /governed monthly forecast/);
  await context.close();
});

test("drawer heads use a chevron, not an arrow head; bulk shows as chips; the plan sits under a separator", async () => {
  const { page, context } = await open();
  await setCalc(page, ok(PLAN_240()));
  await pick(page, 247);
  const marker = await page.$eval("#fp-urgent-drawer > summary", (el) => { const c = getComputedStyle(el, "::before"); return [c.content, c.borderRightWidth, c.borderBottomWidth, c.transform !== "none"]; });
  assert.deepEqual(marker, ['""', "2px", "2px", true]);
  await page.fill("#fp-bulk", "240");
  await page.click("#fp-run");
  await page.waitForSelector("#fp-result:not([hidden])");
  const chips = await page.$$eval("#fp-recon .fp-chip", (cs) => cs.map((c) => c.textContent.replace(/\s+/g, " ").trim()));
  assert.deepEqual(chips, ["Available bulk 240 kg", "Utilised 239.967 kg", "Residual 0.033 kg"]);
  assert.equal(await page.$eval("#fp-result", (el) => getComputedStyle(el).borderTopWidth), "1px"); // separator before the title
  assert.equal(await page.locator("#fp-notes").innerText().then((t) => /Unallocated residual bulk|Missing stock snapshot/.test(t)), false);
  assert.equal(await page.locator("#fp-detail-notes").count(), 0); // no server-notes box in the detail drawer
  assert.deepEqual(await page.$$eval("#fp-foot th, #fp-foot td", (t) => t.map((x) => x.textContent)), ["Total", "", "", "", "239.967"]);
  await context.close();
});

test("chips wrap on a narrow phone without horizontal overflow", async () => {
  const { page, context } = await open({}, { width: 360, height: 800 });
  await setCalc(page, ok(PLAN_240()));
  await pick(page, 247);
  await page.fill("#fp-bulk", "240");
  await page.click("#fp-run");
  await page.waitForSelector("#fp-result:not([hidden])");
  assert.ok((await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 1);
  const tops = await page.$$eval("#fp-recon .fp-chip", (cs) => cs.map((c) => Math.round(c.getBoundingClientRect().top)));
  assert.equal(new Set(tops).size, 1, "three bulk chips share one row on a phone (saves height)");
  const rights = await page.$$eval("#fp-recon .fp-chip", (cs) => cs.map((c) => c.getBoundingClientRect().right));
  assert.ok(Math.max(...rights) <= 360, "chips stay inside the screen");
  await context.close();
});

test("copy confirmation is a bottom-right toast, never text beside the button", async () => {
  const { page, context } = await open();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
  await setCalc(page, ok(PLAN_240()));
  await pick(page, 247);
  await page.fill("#fp-bulk", "240");
  await page.click("#fp-run");
  await page.waitForSelector("#fp-result:not([hidden])");
  await page.click("#fp-copy-plan");
  assert.equal(await toastText(page), "Fill plan copied.");
  assert.equal(await page.locator("#fp-copy-state, #fp-workings-state").count(), 0);
  await page.click("#fp-workings > summary");
  await page.click("#fp-workings-copy");
  await page.waitForFunction(() => /Calculation workings copied\./.test(document.getElementById("fp-toasts").textContent));
  await page.waitForFunction(() => document.querySelectorAll(".fp-toast").length === 0, null, { timeout: 8000 }); // toasts clear themselves
  await context.close();
});

test("workings are step-wise arithmetic: pairs show the expression and its result", async () => {
  const { page, context } = await open();
  await setCalc(page, ok(PLAN_240()));
  await pick(page, 247);
  await page.fill("#fp-bulk", "240");
  await page.click("#fp-run");
  await page.waitForSelector("#fp-result:not([hidden])");
  await page.click("#fp-workings > summary");
  const lines = await page.$$eval("#fp-workings-body li.fp-eq", (ls) => ls.map((l) => l.dataset.line));
  assert.ok(lines.some((l) => /^MOS_now = stock \/ demand = \d+ \/ [\d.]+ = [\d.]+ months$/.test(l)), "MOS_now shown as arithmetic");
  assert.ok(lines.some((l) => /^bulk = total \* pack = /.test(l)));
  assert.ok(lines.some((l) => /^residual_bulk = available_bulk - used_bulk = 240 - 239\.967 = 0\.033 kg$/.test(l)));
  assert.equal(await page.locator("#fp-workings-body h3").count(), 2 + 8 + 1);
  await context.close();
});

test("wide screen: the page fills the viewport width instead of hugging the left", async () => {
  const { page, context } = await open({}, { width: 1920, height: 1000 });
  await pick(page, 247);
  const w = await page.evaluate(() => { const r = document.getElementById("fp-page").getBoundingClientRect(); return [r.left, r.right, window.innerWidth]; });
  assert.ok(w[1] > w[2] - 40, `content reaches the right edge (${w.join(",")})`);
  const tbl = await page.evaluate(() => { const r = document.getElementById("fp-metrics-table").getBoundingClientRect(); return [r.right, window.innerWidth]; });
  assert.ok(tbl[0] > tbl[1] - 60, "SKU Metrics spans the width");
  await context.close();
});

test("phone: SKU Metrics are compact EI-style cards (title bar, three-line depot grid)", async () => {
  const { page, context } = await open({}, { width: 390, height: 844 });
  await pick(page, 247);
  assert.equal(await page.locator("#fp-metrics-cards .fp-mcard").count(), 4);
  const first = page.locator("#fp-metrics-cards .fp-mcard").first();
  const box = await first.boundingBox();
  assert.ok(box.height < 125, "each pack size takes a short card, not a long list (" + box.height + "px)");
  assert.match((await first.locator(".fp-card-head").innerText()).replace(/\s+/g, " "), /^100 mL MRP ₹100 \/ ₹110 Include$/);
  assert.deepEqual(await first.locator(".fp-mg-h").allInnerTexts(), ["", "IK", "KKD", "OK", "Stock", "Forecast", "MOS"]);
  assert.deepEqual(await first.locator(".fp-mg-v").allInnerTexts(), ["1021", "40", "175", "190", "34", "54", "5.37", "1.18", "3.24"]);
  // the card checkbox drives the same exclusion
  await page.click('.fp-incl-card[data-sku="296"]');
  assert.equal(await page.locator("#fp-metrics-cards .fp-mcard.is-excluded").count(), 1);
  assert.equal(await page.locator("#fp-prefs-line").innerText(), "Excluded: 200 mL");
  await context.close();
});

test("the Bulk column is plain numbers: no bar graphic", async () => {
  const { page, context } = await open();
  await setCalc(page, ok(PLAN_240()));
  await pick(page, 247);
  await page.fill("#fp-bulk", "240");
  await page.click("#fp-run");
  await page.waitForSelector("#fp-result:not([hidden])");
  assert.equal(await page.locator("#fp-table .fp-bar, #fp-table .fp-bar-fill").count(), 0);
  assert.equal(await page.locator("#fp-body td.fp-c-bulk").first().locator("*").count(), 0);
  await context.close();
});

test("focus rings on Product and Available bulk are not clipped at the left or right edge", async () => {
  for (const width of [1920, 1280, 390]) {
    const { page, context } = await open({}, { width, height: 800 });
    await pick(page, 247);
    for (const sel of [".sasv-search-select__input", "#fp-bulk"]) {
      await page.focus(sel);
      const r = await page.evaluate((q) => {
        const el = document.querySelector(q).getBoundingClientRect();
        const main = document.getElementById("fp-main").getBoundingClientRect();
        return { left: el.left - main.left, right: main.right - el.right };
      }, sel);
      assert.ok(r.left >= 5 && r.right >= 5, `${width}px ${sel}: ring needs 4px, has ${JSON.stringify(r)}`);
    }
    await context.close();
  }
});

test("SKU Metrics: headers sit over their numbers; About these figures is inside the SKU Metrics card", async () => {
  const { page, context } = await open({}, { width: 1280, height: 900 });
  await pick(page, 247);
  const al = await page.evaluate(() => {
    const th = [...document.querySelectorAll("#fp-metrics-head tr:nth-child(2) th")].map((x) => getComputedStyle(x).textAlign);
    const td = [...document.querySelectorAll("#fp-metrics-body tr:first-child td.num")].map((x) => getComputedStyle(x).textAlign);
    return { th, td };
  });
  assert.ok(al.th.every((a) => a === "right"), "depot headers right-aligned: " + al.th);
  assert.ok(al.td.every((a) => a === "right"));
  assert.equal(await page.locator("#fp-metrics-drawer #fp-metrics-info").count(), 1);
  const tbl = await page.locator("#fp-metrics-table").boundingBox();
  const info = await page.locator("#fp-metrics-info").boundingBox();
  assert.ok(info.y >= tbl.y + tbl.height, "About these figures sits under the table");
  await context.close();
});

test("text scale matches Executive Intelligence and Stock & Purchase Explorer: root 16px, same tokens, no size control", async () => {
  for (const [w, h] of [[1440, 900], [390, 800]]) {
    const { page, context } = await open({}, { width: w, height: h });
    assert.equal(await page.locator("#fp-text-up, #fp-text-down").count(), 0);
    assert.equal(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize)), 16);
    await pick(page, 247);
    const px = await page.evaluate(() => ({ cell: parseFloat(getComputedStyle(document.querySelector("#fp-metrics-body td")).fontSize), title: parseFloat(getComputedStyle(document.querySelector(".sasv-module-title")).fontSize), input: parseFloat(getComputedStyle(document.getElementById("fp-bulk")).fontSize) }));
    assert.deepEqual(px, { cell: 13, title: w > 520 ? 18 : 15, input: 13 }); // the shared module header shrinks to 15px on small phones
    await context.close();
  }
});

test("Fill Plan heading row: title, status pill and Copy on one line, on a phone too", async () => {
  for (const width of [1280, 390]) {
    const { page, context } = await open({}, { width, height: 800 });
    await setCalc(page, ok(PLAN_240()));
    await pick(page, 247);
    await page.fill("#fp-bulk", "240");
    await page.click("#fp-run");
    await page.waitForSelector("#fp-result:not([hidden])");
    const tops = await page.evaluate(() => ["fp-h-plan", "fp-status", "fp-copy-plan"].map((i) => { const r = document.getElementById(i).getBoundingClientRect(); return [Math.round(r.top + r.height / 2), Math.round(r.right)]; }));
    assert.ok(Math.max(...tops.map((t) => t[0])) - Math.min(...tops.map((t) => t[0])) <= 6, `${width}px one line: ${JSON.stringify(tops)}`);
    assert.ok(tops[2][1] <= width, "Copy stays on screen");
    assert.equal(await page.locator("#fp-h-plan").innerText(), "Fill Plan");
    await context.close();
  }
});

test("buttons carry an icon; on a phone they are icon-only with an accessible name", async () => {
  const names = ["#fp-run", "#fp-reset", "#fp-copy-plan", "#fp-workings-copy"];
  const wide = await open({}, { width: 1280, height: 900 });
  for (const sel of names) assert.equal(await wide.page.locator(`${sel} svg`).count(), 1, sel + " has an icon");
  await pick(wide.page, 247);
  assert.equal(await wide.page.locator("#fp-run .fp-ibtn-label").isVisible(), true);
  await wide.context.close();
  const { page, context } = await open({}, { width: 390, height: 800 });
  await pick(page, 247);
  for (const sel of ["#fp-run", "#fp-reset"]) {
    assert.equal(await page.locator(`${sel} .fp-ibtn-label`).evaluate((e) => e.getBoundingClientRect().width <= 1), true, sel + " label hidden");
    assert.ok(await page.getAttribute(sel, "aria-label"));
    assert.ok((await page.locator(sel).boundingBox()).height >= 36);
  }
  await context.close();
});

test("phone: Urgent Orders are cards with IK and OK inputs, tinted like the other cards", async () => {
  const { page, context } = await open({}, { width: 390, height: 800 });
  await pick(page, 247);
  await openPrefs(page);
  assert.equal(await page.locator("#fp-urgent-table thead").isVisible(), false);
  const row = page.locator("#fp-urgent-body tr").first();
  assert.deepEqual(await row.locator("td").evaluateAll((tds) => tds.map((t) => t.dataset.label)), ["IK (Nos)", "OK (Nos)"]);
  const bg = await row.evaluate((e) => getComputedStyle(e).backgroundColor);
  assert.notEqual(bg, "rgba(0, 0, 0, 0)");
  await urgent(page, "299", "OK", "2");
  assert.equal(await page.locator("#fp-prefs-line").innerText(), "Urgent: 5000 mL → OK × 2");
  await context.close();
});

test("phone: cards have a light fill and the first card clears the title bar; rows have separators; detail drawer is cards", async () => {
  const { page, context } = await open({}, { width: 390, height: 800 });
  await setCalc(page, ok(PLAN_240()));
  await pick(page, 247);
  const gap = await page.evaluate(() => { const s = document.querySelector("#fp-metrics-drawer > summary").getBoundingClientRect(); const c = document.querySelector("#fp-metrics-cards .fp-mcard").getBoundingClientRect(); return c.top - s.bottom; });
  assert.ok(gap >= 5, "first card clears the title bar: " + gap);
  const bg = await page.$eval("#fp-metrics-cards .fp-mcard", (e) => getComputedStyle(e).backgroundColor);
  assert.notEqual(bg, "rgb(255, 255, 255)");
  assert.equal(await page.$eval("#fp-metrics-cards .fp-mg-v", (e) => getComputedStyle(e).borderTopWidth), "1px");
  await page.fill("#fp-bulk", "240");
  await page.click("#fp-run");
  await page.waitForSelector("#fp-result:not([hidden])");
  const pbg = await page.$eval("#fp-plan-cards .fp-pcard", (e) => getComputedStyle(e).backgroundColor);
  assert.notEqual(pbg, "rgb(255, 255, 255)");
  await page.click("#fp-detail > summary");
  assert.equal(await page.locator("#fp-detail .fp-table-wrap").isVisible(), false);
  assert.equal(await page.locator("#fp-detail-cards .fp-dcard").count(), 8);
  assert.deepEqual(await page.locator("#fp-detail-cards .fp-dcard").first().locator(".fp-ps-k").allInnerTexts(), ["Stock", "Forecast / mo", "12-mo avg", "Demand used", "MOS now", "Urgent", "Auto", "MOS after"]);
  await context.close();
});

test("phone: fewer lines before the plan (compact header, no spare gaps)", async () => {
  const { page, context } = await open({}, { width: 390, height: 800 });
  await pick(page, 247);
  const m = await page.evaluate(() => ({ bulkBottom: document.getElementById("fp-bulk").getBoundingClientRect().bottom, metricsTop: document.getElementById("fp-metrics-drawer").getBoundingClientRect().top, sub: getComputedStyle(document.querySelector(".page-sub")).display }));
  assert.ok(m.metricsTop - m.bulkBottom < 22, "no oversized gap between the bulk field and SKU Metrics: " + (m.metricsTop - m.bulkBottom));
  assert.equal(m.sub, "none");
  await context.close();
});
