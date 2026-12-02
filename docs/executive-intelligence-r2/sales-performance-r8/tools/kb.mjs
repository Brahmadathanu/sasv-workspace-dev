// Evidence helper (not a CI test). Fixture-only: drives the real client against the in-page Supabase stub, or renders the mockup page. Run from the repository root: node docs/executive-intelligence-r2/sales-performance-r8/tools/<script>.mjs <outDir>. cap-mock/measure need Playwright on NODE_PATH.
import { launchBrowser, openDashboard, startServer } from "../../../../scripts/mis-c1/mis-harness.mjs";
const chromium = launchBrowser(); const srv = await startServer(); const browser = await chromium.launch();
const { page, context } = await openDashboard(browser, srv.base, { width: 1440, height: 900, lens: "sales", noWait: true });
await page.waitForSelector("[data-sales-view]"); await page.waitForTimeout(800);
await page.focus('[data-sales-view="overview"]');
const before = await page.evaluate(()=>document.activeElement.getAttribute("data-sales-view"));
await page.keyboard.press("ArrowRight"); await page.waitForTimeout(200);
const afterArrow = await page.evaluate(()=>document.activeElement.getAttribute("data-sales-view")||document.activeElement.tagName);
await page.keyboard.press("Tab"); await page.waitForTimeout(200);
const afterTab = await page.evaluate(()=>{const a=document.activeElement; return (a.getAttribute("data-sales-view")||a.id||a.tagName)});
console.log(JSON.stringify({before,afterArrow,afterTab}));
await browser.close(); srv.server.close();
