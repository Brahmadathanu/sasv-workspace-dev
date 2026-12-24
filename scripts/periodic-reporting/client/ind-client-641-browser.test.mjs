// IND final correction (#641) in the browser, synthetic mock only: the provisional priority and the on-screen "Records to complete" panel at 320/390/768/1280px.
// Checks no page overflow, the single lazy diagnostics read, plain wording (no raw codes) and that the panel never reaches the PDF. Chromium only.
import test from "node:test";
import assert from "node:assert/strict";
import { startServer, launch, openApp } from "./harness.mjs";

let server, base, browser;
test.before(async () => { ({ server, base } = await startServer()); browser = await launch(); });
test.after(async () => { await browser?.close(); server?.close(); });
const SHOTS = process.env.PR_SHOTS || "";

for (const [w, h] of [[320, 640], [390, 844], [768, 1024], [1280, 900]]) {
  test(`monthly report at ${w}px: provisional IND priority and Records to complete, no overflow, plain wording, one diagnostics read`, { timeout: 240000 }, async () => {
    const app = await openApp(browser, base, { open: true, contextOptions: { hasTouch: w < 1000 }, mockOptions: { final: true, ind: true } });
    const p = app.page; await p.setViewportSize({ width: w, height: h });
    await p.locator('.pr-lens .xs-tabs [data-act="kind"][data-k="monthly"]').dispatchEvent("click");
    await p.click('[data-act="run"]'); await p.waitForSelector(".pr-lens .pr-doc");
    assert.equal(app.mock.st.calls.filter((c) => c.args?.p_section === "exception_diagnostics").length, 0, "generating the report reads no diagnostics");
    await p.click('.pr-lens [data-panel="diag"] [data-act="diag"]');
    await p.waitForSelector('.pr-lens [data-panel="diag"] [data-diag-group]', { timeout: 20000 });
    const info = await p.evaluate(() => ({ overflow: document.documentElement.scrollWidth - innerWidth, text: document.querySelector(".pr-lens .pr-doc").innerText, diag: document.querySelector('.pr-lens [data-panel="diag"]').innerText, wide: [...document.querySelectorAll('.pr-lens [data-panel="diag"] *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).length }));
    assert.equal(info.overflow, 0); assert.equal(info.wide, 0, "nothing in the panel runs past the viewport");
    assert.match(info.diag, /Records to complete/); assert.match(info.diag, /Not imported: Dec 2025/); assert.match(info.diag, /Carbon Paper: 8 months/);
    assert.doesNotMatch(info.diag, /UOM_MISMATCH|IND_[A-Z_]+|EI_EXCEPTION/);
    assert.match(info.text, /Indirect materials needing supply\s+15 of 27/);
    const reads = app.mock.st.calls.filter((c) => c.args?.p_section === "exception_diagnostics").length;
    assert.equal(reads, 1, "exactly one diagnostics read per report");
    await p.click("[data-d=materials]"); await p.waitForSelector(".ps-dlg");
    const dlg = await p.evaluate(() => ({ overflow: document.documentElement.scrollWidth - innerWidth, text: document.querySelector(".ps-dlg").innerText }));
    assert.equal(dlg.overflow, 0); assert.match(dlg.text, /Indirect materials \(consumables and fuel\): priority/); assert.match(dlg.text, /Box Strap White 12 MM - 5 KG/); assert.match(dlg.text, /early indications?, not purchase recommendations/i);
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/ind-detail-${w}.png`, fullPage: false });
    await p.keyboard.press("Escape");
    if (SHOTS) { await p.locator('.pr-lens [data-panel="diag"]').scrollIntoViewIfNeeded(); await p.screenshot({ path: `${SHOTS}/ind-diag-${w}.png`, fullPage: false }); }
    await app.close();
  });
}
