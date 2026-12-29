// Export readiness and account changes in the browser (synthetic mock only).
import test from "node:test";
import assert from "node:assert/strict";
import { startServer, launch, openApp } from "./harness.mjs";

let server, base, browser;
test.before(async () => { ({ server, base } = await startServer()); browser = await launch(); });
test.after(async () => { await browser?.close(); server?.close(); });
const mockOptions = { final: true, ind: true, supply: {} };
const open = async (extra = {}, more = {}) => { const app = await openApp(browser, base, { open: true, mockOptions: { ...mockOptions, ...extra }, ...more }); app.page.setDefaultTimeout(8000); return app; };
const calls = (app, key) => app.mock.st.calls.filter((c) => (key === "doc" ? c.name === "ei_periodic_report_document_v1" : c.name === "ei_periodic_report_section_v1" && c.args.p_section === "material_quantities")).length;
const shown = (p) => p.waitForSelector(".pr-lens .pr-doc");
const enabled = (p, act) => p.locator(`.pr-lens [data-act="${act}"]`).isEnabled();
const ready = (p) => p.waitForFunction(() => ["share-image", "pdf"].every((a) => document.querySelector(`.pr-lens [data-act="${a}"]`)?.disabled === false), null, { timeout: 15000 });
const reply = (status, code, message) => ({ status, text: JSON.stringify({ code, message }) });

test("the report shows while the exports wait, the wait is stated, and both buttons work as soon as the one quantities read ends", { timeout: 60000 }, async () => {
  const app = await open({ quantityDelayMs: 1500 }), p = app.page;
  await p.click('[data-act="run"]'); await shown(p);
  assert.match(await p.locator('[data-export="preparing"]').innerText(), /Report ready\. Reading indent coverage for the exports/);
  assert.equal(await enabled(p, "pdf"), false); assert.equal(await enabled(p, "share-image"), false);
  await ready(p);
  assert.equal(await p.locator("[data-export]").count(), 0);
  assert.equal(calls(app, "doc"), 1); assert.equal(calls(app, "qty"), 1);
  const [dl] = await Promise.all([p.waitForEvent("download"), p.click('[data-act="pdf"]')]); assert.match(dl.suggestedFilename(), /\.pdf$/);
  assert.equal(calls(app, "doc"), 1); assert.equal(calls(app, "qty"), 1, "an export reads nothing");
  assert.deepEqual(app.errors.filter((e) => /periodic/i.test(e)), []); await app.close();
});

for (const [name, answer] of [["a server failure", reply(500, "XX000", "x")], ["a server timeout", reply(500, "57014", "canceling statement due to statement timeout")], ["a busy server", reply(409, "PT409", "REPORT_GENERATION_BUSY")]]) {
  test(`${name} on the quantities read leaves the exports usable and qualified, and Read again recovers`, { timeout: 60000 }, async () => {
    const app = await open({ failQuantities: answer }), p = app.page;
    await p.click('[data-act="run"]'); await shown(p); await ready(p);
    assert.match(await p.locator('[data-export="qualified"]').innerText(), /could not be read\. You can export; the export says so/);
    assert.match(await p.locator(".pr-lens .pr-doc").innerText(), /Indent coverage and quantities could not be read/);
    assert.doesNotMatch(await p.locator(".pr-lens .pr-doc").innerText(), /access restricted|do not have permission/i);
    app.mock.st.failQuantities = null; await p.click('[data-act="qty-retry"]');
    await p.waitForFunction(() => !document.querySelector("[data-export]")); await ready(p);
    assert.doesNotMatch(await p.locator(".pr-lens .pr-doc").innerText(), /could not be read/);
    assert.equal(calls(app, "doc"), 1, "the report is not read again"); assert.equal(calls(app, "qty"), 2);
    await app.close();
  });
}

test("regenerating while the quantities are pending, then failing, does not leave the exports disabled", { timeout: 60000 }, async () => {
  const app = await open({ quantityDelayMs: 2500 }), p = app.page;
  await p.click('[data-act="run"]'); await shown(p); await p.waitForSelector('[data-export="preparing"]');
  app.mock.st.failDocument = { response: reply(409, "PT409", "REPORT_GENERATION_BUSY") };
  await p.click('[data-act="run"]');
  await p.waitForFunction(() => /report on screen is unchanged/.test(document.querySelector(".pr-lens")?.innerText || "")); await ready(p);
  await p.waitForTimeout(2600); // the cancelled read would have answered by now
  assert.equal(await p.locator('[data-export="qualified"]').count(), 1, "the late answer of the cancelled read is not used");
  await app.close();
});

test("changing the report while a read is pending discards it: no export of the earlier period", { timeout: 60000 }, async () => {
  const app = await open({ quantityDelayMs: 1200 }), p = app.page;
  await p.click('[data-act="run"]'); await shown(p);
  await p.locator('.pr-lens .xs-tabs [data-act="kind"][data-k="monthly"]').dispatchEvent("click");
  await p.waitForTimeout(1500);
  assert.equal(await p.locator(".pr-lens .pr-doc").count(), 0); assert.equal(await enabled(p, "pdf"), false);
  await p.click('[data-act="run"]'); await shown(p); await ready(p);
  assert.match(await p.locator(".pr-lens .pr-doc").innerText(), /Sales in November/);
  await app.close();
});

test("a reader without the material views gets no quantities read, no wait and an access statement", { timeout: 60000 }, async () => {
  const app = await open({ supply: null, withheld: ["material_shortages"] }), p = app.page;
  await p.click('[data-act="run"]'); await shown(p); await ready(p);
  assert.equal(calls(app, "qty"), 0); assert.equal(await p.locator("[data-export]").count(), 0);
  assert.match(await p.locator(".pr-lens .pr-doc").innerText(), /outside the access used for this report/);
  await app.close();
});

const OTHER = "00000000-0000-4000-8000-0000000000bb";
test("switching account clears the held report at once and reads the new account's access", { timeout: 60000 }, async () => {
  const app = await open(), p = app.page;
  await p.click('[data-act="run"]'); await shown(p); await ready(p);
  await p.evaluate((id) => { window.__userId = id; for (const f of window.__authListeners) f("SIGNED_IN", { user: { id } }); }, OTHER);
  assert.equal(await p.locator(".pr-lens .pr-doc").count(), 0, "cleared in the same turn, before any read");
  await p.waitForTimeout(800); // the dashboard also re-reads the access and mounts the lens again for the new account
  assert.equal(await p.locator(".pr-lens .pr-doc").count(), 0); assert.equal(await enabled(p, "pdf"), false);
  await p.click('[data-act="run"]'); await shown(p);
  // the same account's token refresh is not a switch
  await p.evaluate((id) => { for (const f of window.__authListeners) f("TOKEN_REFRESHED", { user: { id } }); }, OTHER);
  assert.equal(await p.locator(".pr-lens .pr-doc").count(), 1);
  await app.close();
});

test("an export is refused when the session belongs to another account, even if no event arrived", { timeout: 60000 }, async () => {
  const app = await open(), p = app.page;
  await p.click('[data-act="run"]'); await shown(p); await ready(p);
  let downloads = 0; p.on("download", () => downloads++);
  await p.evaluate((id) => { window.__userId = id; }, OTHER);
  await p.click('[data-act="pdf"]');
  await p.waitForFunction(() => /different account is now signed in/.test(document.querySelector(".pr-lens")?.innerText || ""));
  await p.waitForTimeout(500);
  assert.equal(downloads, 0); assert.equal(await p.locator(".pr-lens .pr-doc").count(), 0);
  await app.close();
});

test("at phone width the export status fits and nothing scrolls sideways", { timeout: 60000 }, async () => {
  const app = await open({ failQuantities: reply(500, "XX000", "x") }, { contextOptions: { hasTouch: true } }), p = app.page; await p.setViewportSize({ width: 375, height: 812 });
  await p.click('[data-act="run"]'); await shown(p); await p.waitForSelector('[data-export="qualified"]');
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  assert.equal(await p.locator('[data-act="qty-retry"]').isVisible(), true);
  await app.close();
});

test("choosing a month reports that month, not the one before it", { timeout: 60000 }, async () => {
  const app = await open(), p = app.page;
  await p.locator('.pr-lens .xs-tabs [data-act="kind"][data-k="monthly"]').dispatchEvent("click");
  await p.fill("#prDate", "2026-09"); await p.dispatchEvent("#prDate", "change");
  assert.equal(await p.locator(".pr-lens .pr-range").innerText(), "September 2026");
  await p.click('[data-act="run"]'); await shown(p);
  assert.equal(app.mock.st.calls.find((c) => c.name === "ei_periodic_report_document_v1").args.p_end, "2026-09-30");
  await app.close();
});
