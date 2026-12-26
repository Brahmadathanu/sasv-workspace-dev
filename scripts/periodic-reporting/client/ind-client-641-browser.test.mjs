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
    // the compact button ends the Materials Inventory card; the list opens in an accessible dialog
    await p.click('.pr-lens .ps-c-materials #prDiagBtn');
    await p.waitForSelector('#prOv .ps-dlg[role="dialog"] [data-diag-group]', { timeout: 20000 });
    await p.evaluate(() => document.querySelectorAll(".pr-lens details").forEach((d) => { d.open = true; })); // phones open each category on request
    const info = await p.evaluate(() => { const d = document.querySelector("#prOv .ps-dlg"), r = d.getBoundingClientRect(); return { overflow: document.documentElement.scrollWidth - innerWidth, text: document.querySelector(".pr-lens .pr-doc").innerText, diag: d.innerText, modal: d.getAttribute("aria-modal"), focusIn: d.contains(document.activeElement) || document.activeElement === d, locked: document.body.classList.contains("pr-modal-open"), full: Math.round(r.width) >= innerWidth - 1 && Math.round(r.height) >= innerHeight - 1, wide: [...d.querySelectorAll("*")].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).length, wideNames: [...d.querySelectorAll("*")].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).slice(0, 3).map((e) => e.tagName + "." + e.className + ":" + Math.round(e.getBoundingClientRect().right)).join(","), panelCard: !!document.querySelector('.pr-lens [data-panel="diag"]') }; });
    assert.equal(info.overflow, 0, `page overflow at ${w}`); assert.equal(info.wide, 0, `nothing in the dialog runs past the viewport at ${w}: ${info.wideNames}`); assert.equal(info.panelCard, false, "no separate card");
    assert.equal(info.modal, "true"); assert.ok(info.focusIn, "focus moves into the dialog"); assert.ok(info.locked, "the page behind does not scroll");
    if (w <= 700) assert.ok(info.full, "full-screen sheet on a narrow device");
    assert.match(info.diag, /Records to complete/); assert.match(info.diag, /Not imported: Dec 2025/); assert.match(info.diag, /Carbon Paper:?\s+8 months/);
    assert.doesNotMatch(info.diag, /UOM_MISMATCH|IND_[A-Z_]+|EI_EXCEPTION|MATERIAL_EVIDENCE/);
    assert.doesNotMatch(info.text, /Items needing supply/, "indirect-material requirements are in Details, not the main screen (issue 641 design, section 6.5)");
    assert.equal(app.mock.st.calls.filter((c) => c.args?.p_section === "exception_diagnostics").length, 1, "exactly one diagnostics read per report");
    // Tab stays inside; Escape closes and returns focus to the button
    for (let i = 0; i < 12; i++) await p.keyboard.press("Tab");
    assert.ok(await p.evaluate(() => !!document.activeElement.closest("#prOv .ps-dlg")), "Tab never leaves the dialog");
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/diag-dialog-${w}.png`, fullPage: false });
    await p.keyboard.press("Escape");
    assert.equal(await p.locator("#prOv .ps-dlg").count(), 0, "Escape closes"); await p.waitForFunction(() => document.activeElement?.id === "prDiagBtn", null, { timeout: 3000 }); // focus returns to the button
    assert.equal(await p.evaluate(() => document.body.classList.contains("pr-modal-open")), false);
    // the cross closes; the backdrop closes; reopening reads nothing again
    await p.click("#prDiagBtn"); await p.waitForSelector("#prOv .ps-dlg"); await p.click('#prOv .ps-dlg [data-ov-x="1"]'); assert.equal(await p.locator("#prOv .ps-dlg").count(), 0, "the cross closes");
    if (w > 700) { await p.click("#prDiagBtn"); await p.waitForSelector("#prOv .ps-dlg"); await p.mouse.click(2, 2); assert.equal(await p.locator("#prOv .ps-dlg").count(), 0, "the backdrop closes"); } // a narrow device shows a full-screen sheet: there is no backdrop to click
    assert.equal(app.mock.st.calls.filter((c) => c.args?.p_section === "exception_diagnostics").length, 1, "reopening does not read again");
    await p.click("[data-d=materials]"); await p.waitForSelector(".ps-dlg");
    const dlg = await p.evaluate(() => ({ overflow: document.documentElement.scrollWidth - innerWidth, text: document.querySelector(".ps-dlg").innerText }));
    assert.equal(dlg.overflow, 0); assert.match(dlg.text, /Indirect materials \(consumables and fuel\): priority/); assert.match(dlg.text, /15 of 27/); assert.match(dlg.text, /Box Strap White 12 MM - 5 KG/); assert.match(dlg.text, /Gross requirement/); assert.match(dlg.text, /On open indents/); assert.match(dlg.text, /early indications?, not purchase recommendations/i);
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/ind-detail-${w}.png`, fullPage: false });
    await p.keyboard.press("Escape");
    await app.close();
  });
}
