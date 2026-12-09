// R8 replacement of retired DWL evidence-report UI tests. Canonical contract, synthetic browser only.
import test from "node:test";
import assert from "node:assert/strict";
import { launchBrowser, openDashboard, startServer, calls } from "../mis-c1/mis-harness.mjs";
import { productionFixture } from "../mis-c1/ei-production-fixture.mjs";
const chromium = process.env.MIS_C1_SKIP_BROWSER === "1" ? null : launchBrowser();
const srv = chromium ? await startServer() : null;
const browser = chromium ? await chromium.launch() : null;
const SK = !browser ? "browser unavailable" : false;
test.after(async () => { await browser?.close(); srv?.server.close(); });
const open = (lens="production/summary",fx={},opts={}) => openDashboard(browser,srv.base,{lens,noWait:true,init:`(${productionFixture})("editor", ${JSON.stringify(fx)});`,...opts});
const ready = p => p.waitForSelector("#ppView .pp-sum, #ppView .ei-table tbody tr, #ppView .ei-rc");
test("R8 Summary distinguishes UOM receipts, reference and book amounts, withholds plan achievement and exposes no operational writer", {skip:SK}, async()=>{
  const {page,context}=await open();
  try {
    await ready(page);
    const s=await page.textContent("#ppView");
    for(const label of ["Bulk receipts by unit","Bulk receipts at approved reference","Tally book transfer amount","Plan achievement is not shown","Kg","L"]) assert.ok(s.includes(label),label);
    assert.match(s,/not book, sales or Tally amounts/);
    assert.equal((await calls(page,"ei_production_performance")).length,1);
    assert.equal(await page.$$eval("#ppView a[href]",a=>a.length),0);
  } finally {await context.close();}
});
test("No approved cost reference: reference unavailable, independent Tally book observation retained", {skip:SK}, async()=>{
  const {page,context}=await open("production/summary",{cost:"none"});
  try {
    await ready(page);
    assert.match(await page.textContent("#ppView"),/No approved costing reference was available/);
    assert.match(await page.locator(".pp-val").first().textContent(),/Unavailable/);
    assert.match(await page.locator(".pp-val").nth(1).textContent(),/Tally book transfer amount/);
    assert.doesNotMatch(await page.locator(".pp-val").nth(1).textContent(),/Unavailable/);
  } finally {await context.close();}
});
test("Production latest request wins on explicit refresh, stale results do not repaint", {skip:SK}, async()=>{
  const {page,context}=await open();
  try {
    await ready(page);
    await page.evaluate(()=>{const m=window.__mis;const original=m.handlers.ei_production_performance;m.ppQ=[];m.handlers.ei_production_performance=a=>{const d=m.defer();m.ppQ.push({d,value:original(a)});return d.promise;};});
    await page.click("#refreshBtn");await page.waitForFunction(()=>window.__mis.ppQ.length===1);
    await page.click("#refreshBtn");await page.waitForFunction(()=>window.__mis.ppQ.length===2);
    await page.evaluate(()=>{const q=window.__mis.ppQ[1];q.value.data.identified_batch_count=777;q.d.resolve(q.value);});
    await page.waitForFunction(()=>document.querySelector("#ppView").textContent.includes("777"));
    await page.evaluate(()=>{const q=window.__mis.ppQ[0];q.value.data.identified_batch_count=999;q.d.resolve(q.value);});
    await page.waitForTimeout(200);
    assert.match(await page.textContent("#ppView"),/777/);
    assert.doesNotMatch(await page.textContent("#ppView"),/999/);
  } finally {await context.close();}
});
test("Production explicit retry recovers from a failed read without a second automatic request", {skip:SK}, async()=>{
  const {page,context}=await open("production/exceptions",{fail:"exceptions"});
  try {
    await page.waitForSelector("[data-pp-retry]");
    assert.equal((await calls(page,"ei_production_performance")).length,1);
    await page.evaluate(`(${productionFixture})("editor", {});`);
    await page.click("[data-pp-retry]");
    await ready(page);
    assert.equal((await calls(page,"ei_production_performance")).length,2);
  } finally {await context.close();}
});
for(const width of [320,520,768,1280]) test(`R8 exceptions usable at ${width}px without page overflow`,{skip:SK},async()=>{
  const {page,context}=await open("production/exceptions",{},{width,height:850});
  try {
    await ready(page);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  } finally {await context.close();}
});
