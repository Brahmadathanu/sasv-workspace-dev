// Screenshots of the Sales Intelligence extension against the synthetic fixture (owner visual refinement aid). Usage:
//   node scripts/mis-g7-reporting/capture-sales-intelligence.mjs [outDir]
import path from "node:path";
import fs from "node:fs";
import { launchBrowser, openDashboard, startServer } from "../mis-c1/mis-harness.mjs";
const out = process.argv[2] || "docs/executive-intelligence-r2/evidence/sales-intelligence-r8";
fs.mkdirSync(out, { recursive: true });
const srv = await startServer(); const br = await launchBrowser().launch();
const narrow = (w) => w <= 700;
for (const width of [1440, 390]) {
  const shot = async (page, name, sel) => { await page.waitForTimeout(400); await (sel ? page.locator(sel).first() : page).screenshot({ path: path.join(out, `${name}-${width}.png`) }); };
  const go = async (page, id) => { if (narrow(width)) { await page.click("#salesNavBtn"); await page.click(`[data-sales-opt="${id}"]`); } else await page.click(`[data-sales-view="${id}"]`); };
  const { page } = await openDashboard(br, srv.base, { lens: "sales", noWait: true, width, height: 1000, deviceScaleFactor: 1 });
  await page.waitForSelector("#salesLb .sx-lb-row");
  await page.locator("#salesLb").scrollIntoViewIfNeeded(); await shot(page, "summary-rankings");
  await go(page, "products"); await page.waitForSelector("[data-pa-toggle]"); await page.click("[data-pa-toggle]"); await page.waitForSelector("#salesPaResults .sx-quad"); await shot(page, "products-analysis");
  await go(page, "exceptions"); await page.waitForFunction(() => document.querySelectorAll("#salesReview .sx-rv-item").length === 4 && !document.querySelector("#salesReview [data-state='loading']")); await shot(page, "exceptions-review");
  await go(page, "territory"); await page.waitForSelector("#salesTerrResults .sx-lb-row"); await shot(page, "territory-comparison");
  const a = await openDashboard(br, srv.base, { lens: "alerts", noWait: true, width, height: 1000 });
  await a.page.waitForSelector("#alertsSales .sx-rv-item"); await a.page.waitForFunction(() => !document.querySelector("#alertsSales [data-state='loading']")); await shot(a.page, "alerts-sales");
}
await br.close(); srv.server.close();
