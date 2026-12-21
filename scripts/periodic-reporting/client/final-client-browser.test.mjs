// Final client package in the browser at 320/390/768px against the in-repo mock: the partial historical-WIP statement (ten columns, annexure, no page overflow) and the final management report
// (material priorities, requirement exceptions, stale source, unmapped sales). Chromium only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { startServer, launch, openApp } from "./harness.mjs";

let server, base, browser;
test.before(async () => { ({ server, base } = await startServer()); browser = await launch(); });
test.after(async () => { await browser?.close(); server?.close(); });
const SHOTS = process.env.PR_SHOTS || "";

for (const [w, h] of [[320, 640], [390, 844], [768, 1024]]) {
  test(`partial WIP statement at ${w}px: ten columns, stage and number on every row, annexure, no page overflow`, { timeout: 240000 }, async () => {
    const app = await openApp(browser, base, { open: true, contextOptions: { hasTouch: true, acceptDownloads: true }, mockOptions: { wipState: "dept-wippartial" } });
    const p = app.page; await p.setViewportSize({ width: w, height: h });
    await p.locator('.pr-lens .xs-tabs [data-act="kind"][data-k="wip"]').dispatchEvent("click");
    await p.waitForSelector(".pr-lens .pr-stage-set");
    await p.click('[data-act="run"]'); await p.waitForSelector(".pr-lens .pw-doc");
    assert.deepEqual(await p.locator(".pr-lens table[data-statement] thead th").allInnerTexts(), ["No.", "Stage", "Product", "Batch No.", "Status", "Quantity", "UOM", "Rate (₹)", "Value (₹)", "Remarks"]);
    const rows = await p.locator(".pr-lens table[data-statement] tbody tr:not(.pw-sub)").evaluateAll((trs) => trs.map((tr) => [...tr.children].map((c) => c.textContent.trim())));
    assert.deepEqual(rows.map((r) => r[0]), ["1", "2", "3", "4", "5", "6"]);
    assert.deepEqual(rows.map((r) => r[1]), ["Work in process", "Work in process", "Work in process", "Work in process", "Finished bulk", "Bottled stock"]);
    assert.equal(rows[0][3], "007", "leading zeros kept");
    assert.deepEqual(rows.slice(0, 4).map((r) => [r[4], r[5], r[8]]), [["Partial", "", ""], ["Partial", "", ""], ["Partial", "", ""], ["Partial", "", ""]], "no zero, no invented figure");
    const subs = await p.locator(".pr-lens table[data-statement] tr.pw-sub").evaluateAll((trs) => trs.map((tr) => tr.children[0].textContent.trim()));
    assert.ok(subs.every((x) => x === ""), "subtotal and explanatory rows carry no serial number");
    const t = await p.locator(".pr-lens .pw-doc").innerText();
    assert.match(t, /Annexure 1/); assert.match(t, /not a complete work-in-process position/); assert.doesNotMatch(t, /Statement total\b/);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    assert.equal(await p.locator(".pr-lens table[data-annexure]").count(), 1);
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/partial-statement-${w}.png`, fullPage: false });
    await app.close();
  });
  test(`monthly report at ${w}px shows material priorities, requirement exceptions, the stale source and unmapped sales without widening the page`, { timeout: 240000 }, async () => {
    const app = await openApp(browser, base, { open: true, contextOptions: { hasTouch: true }, mockOptions: { final: true, activity: "ESTABLISHED_ZERO" } });
    const p = app.page; await p.setViewportSize({ width: w, height: h });
    await p.locator('.pr-lens .xs-tabs [data-act="kind"][data-k="monthly"]').dispatchEvent("click");
    await p.click('[data-act="run"]'); await p.waitForSelector(".pr-lens .pr-doc");
    const info = await p.evaluate(() => ({ overflow: document.documentElement.scrollWidth - innerWidth, text: document.querySelector(".pr-lens .pr-doc").innerText }));
    assert.equal(info.overflow, 0);
    assert.match(info.text, /Raw materials: batches needing attention\s+248 of 295/); assert.match(info.text, /Packing materials: batches needing attention\s+265 of 350/);
    assert.match(info.text, /RM priority material\s+Cow ghee/); assert.match(info.text, /IND priority material\s+not established/);
    assert.match(info.text, /Consumables stock is stale/); assert.match(info.text, /none recorded; source current/); assert.match(info.text, /not a verified physical shortage/i);
    await p.click("[data-d=materials]"); await p.waitForSelector(".ps-dlg");
    const dlg = await p.evaluate(() => ({ overflow: document.documentElement.scrollWidth - innerWidth, text: document.querySelector(".ps-dlg").innerText }));
    assert.equal(dlg.overflow, 0); assert.match(dlg.text, /Requirement exceptions/); assert.match(dlg.text, /Commit packing material for packing now/); assert.match(dlg.text, /Stock records to correct/);
    await p.keyboard.press("Escape");
    assert.match(info.text, /Sales not mapped to a product/);
    await p.click("[data-d=sales]"); await p.waitForSelector(".ps-dlg");
    assert.match(await p.locator(".ps-dlg").innerText(), /Sales not mapped[\s\S]*312 of 5,400/);
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/final-monthly-${w}.png`, fullPage: false });
    await app.close();
  });
}
