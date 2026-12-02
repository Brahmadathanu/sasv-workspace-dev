// Representative fixture screenshots of the complete Sales Performance client (synthetic data only): node scripts/mis-g7-reporting/capture-sales-complete.mjs <outDir>
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { openDashboard, startServer, salesView } from "../mis-c1/mis-harness.mjs";
const out = path.resolve(process.argv[2] || "docs/executive-intelligence-r2/sales-performance-r8/complete");
fs.mkdirSync(out, { recursive: true });
const { chromium } = createRequire(import.meta.url)("playwright");
const srv = await startServer();
const browser = await chromium.launch();
for (const width of [320, 390, 768, 1440]) {
  const { page, context } = await openDashboard(browser, srv.base, { lens: "sales", noWait: true, width, height: width < 700 ? 800 : 900 });
  await page.waitForSelector("#salesMatched tbody tr, #salesMatched .ei-rc"); await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(out, `summary-${width}.png`) });
  for (const [view, ready, name] of [["territory", "#salesTerrResults tbody tr, #salesTerrResults .ei-rc", "territory"], ["exceptions", "#salesExcStatus tbody tr, #salesExcStatus .ei-rc", "exceptions"], ["health", "#salesAttr .ei-dl", "health-attribution"]]) {
    await salesView(page, view); await page.waitForSelector(ready); await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(out, `${name}-${width}.png`) });
  }
  await salesView(page, "territory"); await page.click("#salesFilterToggle"); await page.selectOption("#salesAssigned-region", "1"); await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(out, `territory-filters-${width}.png`) });
  await context.close();
}
await browser.close(); srv.server.close();
