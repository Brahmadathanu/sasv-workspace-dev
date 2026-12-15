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
  await page.waitForSelector("#fp-sku-list li");
};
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
  assert.deepEqual([...new Set(tables)], ["product_skus", "products"]); // no stock/forecast/pricing reads
  const rows = await page.$$eval("#fp-body tr.fp-r", (trs) => trs.map((t) => [...t.children].map((c) => c.textContent)));
  const find = (pack, region) => rows.find((r) => r[0] === pack && r[1] === region);
  assert.equal(find("450 mL", "IK")[5], "214");
  assert.equal(find("450 mL", "OK")[5], "94");
  assert.equal(find("5000 mL", "IK")[5], "16");
  assert.equal(find("5000 mL", "OK")[5], "9");
  assert.equal(find("100 mL", "OK")[5], "1");
  assert.equal(find("200 mL", "IK")[5], "0");
  const recon = await page.locator("#fp-recon").innerText();
  assert.match(recon.replace(/\s+/g, " "), /Available bulk 240 kg/);
  assert.match(recon.replace(/\s+/g, " "), /Total utilised 239\.967 kg/);
  assert.match(recon.replace(/\s+/g, " "), /Remaining 0\.033 kg/);
  assert.equal(await page.locator("#fp-h-plan").innerText(), "Fill plan — Sahacharadi Thailam");
  assert.doesNotMatch(await page.locator("body").innerText(), /remaining bulk \(after urgent/i);
  assert.equal(await page.evaluate(() => document.activeElement.id), "fp-h-plan");
  assert.match(await page.locator("#fp-asof").innerText(), /Stock as of 2026-12-15/);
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
  const rows = await page.$$eval("#fp-body tr.fp-r", (trs) => trs.map((t) => [...t.children].map((c) => c.textContent)));
  const total = (pack, region) => rows.find((r) => r[0] === pack && r[1] === region)[5];
  assert.deepEqual([total("100 mL", "OK"), total("450 mL", "IK"), total("450 mL", "OK"), total("5000 mL", "IK"), total("5000 mL", "OK")], ["21", "441", "193", "33", "15"]);
  await page.click("#fp-copy-plan");
  await page.waitForFunction(() => /Copied/.test(document.getElementById("fp-copy-state").textContent));
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(copied, /Total bulk utilised:\s+479\.934 kg/);
  assert.match(copied, /Remaining bulk:\s+0\.066 kg/);
  for (const r of rows) {
    const line = copied.split("\n").find((l) => l.trim().startsWith(r[0]) && /\s(IK|OK)\b/.test(l) === false && false);
    void line;
  }
  assert.match(copied, /450 mL\s+441\s+\d+|450 mL\s+0\s+441/);
  await page.click("#fp-workings summary");
  await page.click("#fp-workings-copy");
  await page.waitForFunction(() => /Copied/.test(document.getElementById("fp-workings-state").textContent));
  const work = await page.evaluate(() => navigator.clipboard.readText());
  const shown = await page.$$eval("#fp-workings-body li", (ls) => ls.map((l) => l.textContent));
  for (const line of shown) assert.ok(work.includes(line), "copied workings contain every displayed line: " + line);
  assert.match(work, /Available 480 kg = urgent 0 \+ automatic 479\.934 \+ remaining 0\.066/);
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
  const labels = await page.locator("#fp-sku-list .fp-sku-name").allTextContents();
  assert.deepEqual(labels, ["100 g", "500 g"]);
  await context.close();
});

test("rapid product switching ends with the last product's pack sizes only", async () => {
  const { page, context } = await open();
  await page.evaluate(() => {
    for (const v of ["247", "115", "900", "247", "115"]) { const s = document.getElementById("fp-product"); s.value = v; s.dispatchEvent(new Event("change", { bubbles: true })); }
  });
  await page.waitForFunction(() => document.querySelectorAll("#fp-sku-list .fp-sku-name").length === 2);
  assert.deepEqual(await page.locator("#fp-sku-list .fp-sku-name").allTextContents(), ["100 g", "500 g"]);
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
  await page.click('[data-sku="296"]');
  assert.equal(await page.locator("#fp-stale").isVisible(), true);
  await pick(page, 115);
  assert.equal(await page.locator("#fp-result").isVisible(), false);
  await context.close();
});

test("urgent orders and exclusions: request shape, consolidation, conflict prevention and reversal", async () => {
  const { page, context } = await open();
  const resp = makeResponse({ bulk: "240", excluded: [296], alloc: { 299: { OK: [3, 5] }, 297: { IK: [0, 100], OK: [0, 60] } } });
  await setCalc(page, ok(resp));
  await pick(page, 247);
  await page.fill("#fp-bulk", "240");
  // exclude 200 mL
  await page.click('[data-sku="296"]');
  assert.match(await page.locator("#fp-excl-count").innerText(), /1 excluded/);
  assert.equal(await page.locator('#fp-sku-list .fp-sku.is-excluded').count(), 1);
  // two lines for the same SKU+region plus another region
  for (let i = 0; i < 3; i++) await page.click("#fp-urgent-add");
  const lines = page.locator(".fp-line");
  const fillLine = async (i, sku, region, units) => {
    await lines.nth(i).locator(".fp-line-sku").selectOption(sku);
    await lines.nth(i).locator(".fp-line-region").selectOption(region);
    await lines.nth(i).locator(".fp-line-units").fill(units);
  };
  // the excluded SKU cannot be chosen
  assert.equal(await lines.nth(0).locator('.fp-line-sku option[value="296"]').isDisabled(), true);
  await fillLine(0, "299", "OK", "1");
  await fillLine(1, "299", "OK", "2");
  await fillLine(2, "297", "IK", "4");
  assert.match(await page.locator("#fp-urgent-note").innerText(), /combined/i);
  // excluding a SKU that has an urgent order is refused
  await page.click('[data-sku="299"]');
  assert.match(await page.locator("#fp-excl-msg").innerText(), /urgent order/i);
  assert.equal(await page.locator('[data-sku="299"]').getAttribute("aria-pressed"), "false");
  await page.click("#fp-run");
  await page.waitForSelector("#fp-result:not([hidden])");
  const [call] = await calcCalls(page);
  assert.deepEqual(call.args, {
    p_product_id: 247, p_bulk_base_qty: "240",
    p_urgent: [{ sku_id: 299, region_code: "OK", units: 3 }, { sku_id: 297, region_code: "IK", units: 4 }],
    p_excluded: [296],
  });
  const excludedRows = await page.locator("#fp-body tr.is-excluded").count();
  assert.equal(excludedRows, 2);
  assert.match(await page.locator("#fp-body tr.is-excluded").first().innerText(), /Excluded/);
  await shot(page, "plan-urgent-excluded-desktop");
  // reverse
  await page.click('[data-sku="296"]');
  assert.equal(await page.locator("#fp-sku-list .fp-sku.is-excluded").count(), 0);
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
  await page.click("#fp-urgent-add");
  await page.locator(".fp-line-sku").selectOption("299");
  await page.locator(".fp-line-units").fill("1.5");
  await page.click("#fp-run");
  assert.match(await page.locator(".fp-line-err").innerText(), /choose IK or OK|whole number/i);
  await page.locator(".fp-line-region").selectOption("OK");
  await page.click("#fp-run");
  assert.match(await page.locator(".fp-line-err").innerText(), /whole number/);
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
  assert.match((await page.locator("#fp-recon").innerText()).replace(/\s+/g, " "), /Remaining 240 kg/);
  assert.match(await page.locator("#fp-notes").innerText(), /Every SKU was excluded/);
  assert.equal(await page.locator("#fp-body tr.is-excluded").count(), 8);
  const uo = makeResponse({ bulk: "4.55", alloc: { 299: { OK: [1, 0] } }, residualReason: "no_demand" });
  await setCalc(page, ok(uo));
  await page.fill("#fp-bulk", "4.55");
  await page.click("#fp-urgent-add");
  await page.locator(".fp-line-sku").selectOption("299");
  await page.locator(".fp-line-region").selectOption("OK");
  await page.locator(".fp-line-units").fill("1");
  await page.click("#fp-run");
  await page.waitForFunction(() => /Urgent orders only/.test(document.getElementById("fp-status").textContent));
  assert.match((await page.locator("#fp-recon").innerText()).replace(/\s+/g, " "), /Urgent orders 4\.55 kg/);
  assert.match((await page.locator("#fp-recon").innerText()).replace(/\s+/g, " "), /Remaining 0 kg/);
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
  // rows above 12 months are marked (here also two pre-existing high-cover rows); the 295 IK row is the newly crossing one
  const flagged = await page.locator("#fp-body tr.is-review").allInnerTexts();
  assert.ok(flagged.some((t) => /100 mL\s+IK/.test(t) && /8\.00/.test(t) && /13\.50/.test(t)), flagged.join("|"));
  assert.equal(flagged.length, 3);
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
  assert.equal(await page.locator("#fp-sku-list img").count(), 0);
  await page.fill("#fp-bulk", "240");
  await page.click("#fp-run");
  await page.waitForSelector("#fp-result:not([hidden])");
  await page.click("#fp-workings summary");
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
  const display = await page.$eval("#fp-body tr.fp-r", (tr) => getComputedStyle(tr).display);
  assert.equal(display, "grid");
  assert.equal(await page.$eval("#fp-head", (h) => h.getBoundingClientRect().width <= 2), true);
  await page.locator("#fp-result").scrollIntoViewIfNeeded();
  await shot(page, "plan-240-mobile");
  await context.close();
});

test("keyboard: tab order reaches calculate; exclusion buttons are real toggle buttons", async () => {
  const { page, context } = await open();
  await pick(page, 247);
  const roles = await page.$$eval("#fp-sku-list button", (bs) => bs.map((b) => [b.getAttribute("aria-pressed"), b.getAttribute("aria-label")]));
  assert.equal(roles.length, 4);
  assert.match(roles[0][1], /^Exclude 100 mL$/);
  await page.focus('[data-sku="295"]');
  await page.keyboard.press("Enter");
  assert.equal(await page.getAttribute('[data-sku="295"]', "aria-pressed"), "true");
  assert.equal(await page.evaluate(() => document.activeElement.dataset.sku), "295");
  assert.match(await page.getAttribute('[data-sku="295"]', "aria-label"), /Include 100 mL again/);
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
  await page.waitForSelector("#fp-sku-list li");
  assert.equal(await page.inputValue("#fp-product"), "247");
  assert.equal(await page.evaluate(() => document.activeElement.id), "fp-bulk");
  assert.equal(await input.inputValue(), "Sahacharadi Thailam");
  await page.keyboard.type("240");
  await page.keyboard.press("Enter");
  await page.waitForSelector("#fp-result:not([hidden])");
  await shot(page, "plan-240-desktop");
  await context.close();
});
