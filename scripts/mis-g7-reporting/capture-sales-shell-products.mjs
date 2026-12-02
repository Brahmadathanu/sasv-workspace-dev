// Representative fixture screenshots of the R8 shell and Products (SYNTHETIC fixture data only, not live): node scripts/mis-g7-reporting/capture-sales-shell-products.mjs <outDir>
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { openDashboard, startServer } from "../mis-c1/mis-harness.mjs";
const out = path.resolve(process.argv[2] || "docs/executive-intelligence-r2/sales-shell-products-implementation-20261202");
fs.mkdirSync(out, { recursive: true });
const { chromium } = createRequire(import.meta.url)("playwright");
const srv = await startServer();
const browser = await chromium.launch();
const products = async (page, mode) => {
  await page.waitForSelector("#detailTabs .pill", { state: "attached" });
  await page.evaluate(() => { location.hash = "#sales/products"; });
  await page.waitForSelector("#prdReg tbody tr, #prdReg .ei-rc", { timeout: 10000 });
  if (mode !== "sales") { await page.click(`[data-prd-mode="${mode}"]`); await page.waitForFunction(() => !/Loading…/.test(document.querySelector("#prdKpis")?.textContent || "") && !/Loading…/.test(document.querySelector("#prdSide")?.textContent || "")); }
  await page.waitForTimeout(400);
  await page.mouse.move(2, 2);
};
const shot = async (page, name) => page.screenshot({ path: path.join(out, `${name}.png`) });
for (const [w, mode] of [[1440, "sales"], [1440, "growth"], [1440, "portfolio"], [768, "growth"], [390, "growth"], [320, "sales"]]) {
  const { page, context } = await openDashboard(browser, srv.base, { lens: "overview", noWait: true, width: w, height: w < 700 ? 800 : 900 });
  await products(page, mode);
  await shot(page, `products-${mode}-${w}${w === 768 ? "-icon-rail" : w < 700 ? "-selector" : ""}`);
  if (w === 768) { await page.click("#lensRailToggle"); await page.mouse.move(700, 600); await page.waitForTimeout(200); await shot(page, "products-growth-768-drawer-open"); }
  if (w === 390) { await page.click("#lensSelBtn"); await page.mouse.move(2, 2); await page.waitForTimeout(200); await shot(page, "products-growth-390-sheet-open"); }
  await context.close();
}
{
  const { page, context } = await openDashboard(browser, srv.base, { lens: "finance", width: 1440, height: 900 });
  await page.mouse.move(2, 2); await page.waitForTimeout(300);
  await shot(page, "finance-1440-with-primary-rail");
  await context.close();
}
{
  const { page, context } = await openDashboard(browser, srv.base, { lens: "overview", noWait: true, width: 1440, height: 900 });
  await products(page, "growth");
  await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  await page.addStyleTag({ content: `html[data-theme="dark"] { color-scheme: dark; --sasv-bg: var(--bg-color); --sasv-surface: var(--panel-bg); --sasv-surface-soft: var(--btn-bg); --sasv-text: var(--text-color); --sasv-text-muted: var(--muted); --sasv-border: var(--table-divider); --sasv-action-primary: var(--sasv-primary-300); }` });
  await page.waitForTimeout(300);
  await shot(page, "products-growth-1440-dark-token-mapping");
  await context.close();
}
await browser.close(); srv.server.close();
