// PR #682 refinements in the browser (synthetic mock only): readiness strip, one cheap re-check with a cooldown (never the whole report), explicit refresh request.
import test from "node:test";
import assert from "node:assert/strict";
import { startServer, launch, openApp } from "./harness.mjs";

let server, base, browser;
test.before(async () => { ({ server, base } = await startServer()); browser = await launch(); });
test.after(async () => { await browser?.close(); server?.close(); });
const STALE = { contract: "MATERIAL_READINESS_SERVING_V1", freshness_state: "STALE_SOURCE_CHANGED", evidence_current: false, calculated_at: "2026-12-25T02:50:00+00:00", source_changed_at: "2026-12-25T03:10:00+00:00", consecutive_failures: 0, refresh_requested_at: null, operational_health: { tick_ok: true, scheduled_refresh_ok: true } };

for (const [w, h] of [[390, 844], [1280, 900]]) {
  test(`readiness at ${w}px: the strip explains the wait, a re-check reads only the status, the report is not re-read, an explicit request is queued`, { timeout: 120000 }, async () => {
    const app = await openApp(browser, base, { open: true, contextOptions: { hasTouch: w < 1000 }, mockOptions: { final: true, ind: true, staleEvidence: "STALE_SOURCE_CHANGED" } });
    const p = app.page; await p.setViewportSize({ width: w, height: h });
    app.mock.st.readiness = STALE;
    await p.locator('.pr-lens .xs-tabs [data-act="kind"][data-k="monthly"]').dispatchEvent("click");
    await p.click('[data-act="run"]'); await p.waitForSelector(".pr-lens .pr-doc");
    const strip = await p.locator('.pr-lens [data-readiness="UPDATING"]').innerText();
    assert.match(strip, /Source records changed after the last material assessment/); assert.match(strip, /Please wait/); assert.doesNotMatch(strip, /STALE_|_/);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    const docCalls = () => app.mock.st.calls.filter((c) => c.name === "ei_periodic_report_document_v1").length;
    const statusCalls = () => app.mock.st.calls.filter((c) => c.name === "ei_material_readiness_status_v1").length;
    assert.equal(statusCalls(), 0, "generating the report does not poll readiness");
    await p.click('[data-act="ready-check"]');
    await p.waitForFunction(() => /Check again in \d+s/.test(document.querySelector('[data-act="ready-check"]')?.textContent || ""));
    assert.equal(statusCalls(), 1); assert.equal(docCalls(), 1, "the report is not read again");
    assert.equal(await p.locator('[data-act="ready-check"]').isDisabled(), true, "cooldown: no repeated reads");
    await p.click('[data-act="ready-request"]'); // explicit refresh request (allowed while the check cools down)
    await p.waitForFunction(() => /requested/i.test(document.querySelector("[data-readiness]")?.textContent || ""));
    assert.equal(app.mock.st.calls.filter((c) => c.name === "ei_material_readiness_request_refresh_v1").length, 1);
    // once the server says current, the strip asks for a new report instead of editing the old one
    app.mock.st.readiness = { ...STALE, freshness_state: "CURRENT", evidence_current: true, source_changed_at: null };
    await p.waitForFunction(() => !document.querySelector('[data-act="ready-check"]')?.disabled, null, { timeout: 30000 });
    await p.click('[data-act="ready-check"]');
    await p.waitForFunction(() => /now current\.\s+Generate the report again/.test(document.querySelector(".pr-lens .pr-doc")?.innerText || ""), null, { timeout: 5000 });
    assert.equal(docCalls(), 1, "still one report read");
    await app.close();
  });
}
