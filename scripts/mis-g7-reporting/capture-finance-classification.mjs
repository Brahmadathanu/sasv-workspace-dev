// Representative fixture screenshots (synthetic data only): node scripts/mis-g7-reporting/capture-finance-classification.mjs <outDir>
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { openDashboard, startServer } from "../mis-c1/mis-harness.mjs";
import { debtorFixture } from "../mis-c1/ei-debtor-fixture.mjs";
const out = path.resolve(process.argv[2] || "docs/executive-intelligence-r2/finance-classification");
fs.mkdirSync(out, { recursive: true });
const { chromium } = createRequire(import.meta.url)("playwright");
const srv = await startServer();
const browser = await chromium.launch();
const init = new Function(`(${debtorFixture.toString()})("editor");`);
for (const width of [320, 390, 768, 1440]) {
  const open = (lens) => openDashboard(browser, srv.base, { width, height: width < 700 ? 800 : 900, lens, init });
  { const { page, context } = await open("finance");
    await page.click("#financeFilterBtn"); await page.check('input[name="financeFilter"][value="receivables"]'); await page.keyboard.press("Escape");
    await page.locator("#financeClassBtn").waitFor({ state: "visible" }); await page.click("#financeClassBtn");
    await page.waitForSelector(".fin-class-row"); await page.locator(".fin-class-detail summary").first().click();
    await page.screenshot({ path: path.join(out, `finance-classification-${width}.png`) }); await context.close(); }
  { const { page, context } = await open("overview");
    await page.waitForFunction(() => /Classified/.test(document.querySelector("section.ei-group[data-domain=finance]").innerText));
    await page.screenshot({ path: path.join(out, `overview-finance-${width}.png`) }); await context.close(); }
}
await browser.close(); srv.server.close();
