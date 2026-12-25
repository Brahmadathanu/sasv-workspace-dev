// Final client package in the browser at 320/390/768px against the in-repo mock: the partial historical-WIP statement (ten columns, inline issued-cost evidence, no annexure, no page overflow) and the final management report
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
  test(`partial WIP statement at ${w}px: ten columns, stage and number on every row, inline WIP quantity, rate and value, no annexure, no page overflow`, { timeout: 240000 }, async () => {
    const app = await openApp(browser, base, { open: true, contextOptions: { hasTouch: true, acceptDownloads: true }, mockOptions: { wipState: "dept-wippartial" } });
    const p = app.page; await p.setViewportSize({ width: w, height: h });
    await p.locator('.pr-lens .xs-tabs [data-act="kind"][data-k="wip"]').dispatchEvent("click");
    await p.waitForSelector(".pr-lens .pr-stage-set");
    await p.click('[data-act="run"]'); await p.waitForSelector(".pr-lens .pw-doc");
    assert.deepEqual(await p.locator(".pr-lens table[data-statement] thead th").allInnerTexts(), ["No.", "Stage", "Product", "Batch No.", "Status", "Quantity", "UOM", "Rate (₹)", "Value (₹)", "Remarks"]);
    const rows = await p.locator(".pr-lens table[data-statement] tbody tr:not(.pw-sub)").evaluateAll((trs) => trs.map((tr) => [...tr.children].map((c) => c.textContent.trim())));
    assert.deepEqual(rows.map((r) => r[0]), ["1", "2", "3", "4", "5", "6", "7"]);
    assert.deepEqual(rows.map((r) => r[1]), ["Work in process", "Work in process", "Work in process", "Work in process", "Work in process", "Finished bulk", "Bottled stock"]);
    const kz = rows.find((r) => r[3] === "007"); assert.deepEqual([kz[4], kz[5], kz[6], kz[7], kz[8]], ["Issued cost", "120.125", "L", "344.8633", "41,426.70"], "inline quantity, unit, rate and value; leading zeros kept");
    const none = rows.find((r) => r[3] === "E512"); assert.deepEqual([none[4], none[5], none[6], none[7], none[8]], ["Cost unavailable", "", "", "", ""], "no zero, no invented figure");
    const subs = await p.locator(".pr-lens table[data-statement] tr.pw-sub").evaluateAll((trs) => trs.map((tr) => tr.children[0].textContent.trim()));
    assert.ok(subs.every((x) => x === ""), "subtotal and explanatory rows carry no serial number");
    const t = await p.locator(".pr-lens .pw-doc").innerText();
    assert.doesNotMatch(t, /Annexure/); assert.match(t, /WIP quantities are BMR batch sizes/); assert.match(t, /not a full month-end capture/); assert.doesNotMatch(t, /Statement total\b/);
    const cell = await p.locator(".pr-lens table[data-statement] tbody tr:not(.pw-sub) td").first().evaluate((td) => getComputedStyle(td).verticalAlign); assert.equal(cell, "middle");
    assert.equal(await p.locator(".pr-lens table[data-statement] tbody tr:not(.pw-sub) td.pw-item").first().evaluate((td) => getComputedStyle(td).fontWeight), "400", "ordinary detail rows are regular weight");
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    assert.equal(await p.locator(".pr-lens table[data-annexure]").count(), 0);
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/partial-statement-${w}.png`, fullPage: false });
    await app.close();
  });
  test(`monthly report at ${w}px shows material priorities, requirement exceptions, the stale source and unmapped sales without widening the page`, { timeout: 240000 }, async () => {
    const app = await openApp(browser, base, { open: true, contextOptions: { hasTouch: true }, mockOptions: { final: true, activity: "ESTABLISHED_ZERO" } });
    const p = app.page; await p.setViewportSize({ width: w, height: h });
    await p.locator('.pr-lens .xs-tabs [data-act="kind"][data-k="monthly"]').dispatchEvent("click");
    await p.click('[data-act="run"]'); await p.waitForSelector(".pr-lens .pr-doc");
    await p.evaluate(() => document.querySelectorAll(".pr-lens details").forEach((d) => { d.open = true; })); // phones open each category on request
    const info = await p.evaluate(() => ({ overflow: document.documentElement.scrollWidth - innerWidth, text: document.querySelector(".pr-lens .pr-doc").innerText }));
    assert.equal(info.overflow, 0);
    assert.match(info.text, /RM · Raw materials[\s\S]*?Batches needing attention\s+248 of 295/); assert.match(info.text, /PM · Packing materials[\s\S]*?Batches needing attention\s+265 of 350/);
    assert.match(info.text, /RM · Raw materials[\s\S]*?Cow ghee/); assert.match(info.text, /IND · Indirect materials and utilities[\s\S]*?Consumables stock update pending/);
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
