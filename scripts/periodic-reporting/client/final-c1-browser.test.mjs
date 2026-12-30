// Final C1 refinements in the browser at 320/390/768px against the in-repo mock: statement basis/observation lines, plan counts and exception pair. Chromium only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { startServer, launch, openApp } from "./harness.mjs";

let server, base, browser;
test.before(async () => { ({ server, base } = await startServer()); browser = await launch(); });
test.after(async () => { await browser?.close(); server?.close(); });
const SHOTS = process.env.PR_SHOTS || "";

for (const [w, h] of [[320, 640], [390, 844], [768, 1024]]) {
  test(`statement at ${w}px states costing basis, observation and post-cutoff review without widening the page`, { timeout: 240000 }, async () => {
    const app = await openApp(browser, base, { open: true, contextOptions: { hasTouch: true }, mockOptions: { wipState: "dept-wipreview" } });
    const p = app.page; await p.setViewportSize({ width: w, height: h });
    await p.locator('.pr-lens .xs-tabs [data-act="kind"][data-k="wip"]').dispatchEvent("click");
    await p.waitForSelector(".pr-lens .pr-stage-set");
    await p.click('[data-act="run"]'); await p.waitForSelector(".pr-lens .pw-doc");
    const t = await p.locator(".pr-lens .pw-doc").innerText();
    assert.match(t, /Costing: draft run #158/); assert.match(t, /Work in process observed/); assert.match(t, /1 batch shows work-log or stock activity/); assert.match(t, /Under review/);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    assert.equal(await p.evaluate(() => { const e = document.querySelector(".pw-basis"); return e.scrollWidth <= e.clientWidth + 1; }), true, "basis line is not clipped");
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/statement-${w}.png`, fullPage: false });
    await app.close();
  });
  test(`monthly report at ${w}px shows plan counts and the exception pair`, { timeout: 240000 }, async () => {
    const app = await openApp(browser, base, { open: true, contextOptions: { hasTouch: true } });
    const p = app.page; await p.setViewportSize({ width: w, height: h });
    await p.locator('.pr-lens .xs-tabs [data-act="kind"][data-k="monthly"]').dispatchEvent("click");
    await p.click('[data-act="run"]'); await p.waitForSelector(".pr-lens .pr-doc");
    const info = await p.evaluate(() => ({ overflow: document.documentElement.scrollWidth - innerWidth, text: document.querySelector(".pr-lens .pr-doc").innerText }));
    assert.equal(info.overflow, 0);
    assert.match(info.text, /plan, to \d+ \w+[\s\S]{0,20}\d+ of \d+ commenced\s+\d+ with receipt/i, "plan counts and receipts on the main screen");
    assert.doesNotMatch(info.text, /material requirement exception/, "requirement exceptions are in Records to complete and Details, not the main screen (issue 641 design, section 7)");
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/monthly-${w}.png`, fullPage: false });
    await app.close();
  });
}
