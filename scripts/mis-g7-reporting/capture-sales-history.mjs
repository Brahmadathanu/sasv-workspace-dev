// Representative fixture screenshots of Overview, Summary and History (SYNTHETIC fixture data only, not live):
//   node scripts/mis-g7-reporting/capture-sales-history.mjs <outDir>
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { openDashboard, startServer, salesView, histView, histGroup } from "../mis-c1/mis-harness.mjs";
const out = path.resolve(process.argv[2] || "docs/executive-intelligence-r2/sales-history-implementation-20261206");
fs.mkdirSync(out, { recursive: true });
const { chromium } = createRequire(import.meta.url)("playwright");
const srv = await startServer();
const browser = await chromium.launch();
const settle = async (page) => { await page.waitForFunction(() => !document.querySelector("#salesView .sx-skel"), null, { timeout: 10000 }).catch(() => {}); await page.waitForTimeout(400); await page.mouse.move(2, 2); };
const open = async (w, h = 900) => { const r = await openDashboard(browser, srv.base, { lens: "sales", width: w, height: h }); await r.page.waitForSelector("#salesTabs", { state: "attached" }); await r.page.waitForSelector("#salesView", { state: "attached" }); await settle(r.page); return r; };
const shot = (page, name) => page.screenshot({ path: path.join(out, `${name}.png`) });
const shots = [];
for (const [w, h] of [[1440, 900], [768, 1000], [390, 800], [320, 700]]) {
  const { page, context } = await open(w, h);
  if (w === 1440) { await shot(page, "overview-1440"); }
  await salesView(page, "summary"); await settle(page); if (w !== 320) await shot(page, `summary-matched-period-${w}`);
  await salesView(page, "history"); await settle(page);
  await shot(page, `history-monthly-${w}`);
  if (w === 1440 || w === 390) {
    await histView(page, "ranked"); await settle(page); await shot(page, `history-ranking-${w}`);
    await histGroup(page, "product"); await histView(page, "grid"); await page.waitForSelector(".hx-heat", { timeout: 10000 }).catch(() => {}); await settle(page); await shot(page, `history-heatmap-${w}`);
    if (w === 1440) { await page.$eval("[data-hx-measure=mom]", (e) => e.click()); await settle(page); await shot(page, "history-heatmap-mom-1440"); }
  }
  if (w === 1440) {
    await histView(page, "ledger"); await settle(page);
    await page.click("#salesHistResults tr.sx-row"); await page.waitForTimeout(300); await shot(page, "history-row-dialog-1440");
    await page.keyboard.press("Escape"); await page.click("[data-hist-basis]"); await page.waitForSelector("#eiRecOverlay:not([hidden]) .hx-basis-list"); await page.waitForTimeout(300); await shot(page, "history-basis-scope-total-1440");
  }
  await context.close();
}
await browser.close(); srv.close?.();
console.log(fs.readdirSync(out).join("\n"));
