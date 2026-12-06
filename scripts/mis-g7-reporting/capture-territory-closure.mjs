// Representative fixture screenshots of the Territory revamp and the History heat map closure (SYNTHETIC fixture data only, not live):
//   node scripts/mis-g7-reporting/capture-territory-closure.mjs <outDir>
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { openDashboard, startServer, salesView, histView, histGroup } from "../mis-c1/mis-harness.mjs";
const out = path.resolve(process.argv[2] || "docs/executive-intelligence-r2/territory-heatmap-closure-20261206");
fs.mkdirSync(out, { recursive: true });
const { chromium } = createRequire(import.meta.url)("playwright");
const srv = await startServer();
const browser = await chromium.launch();
const settle = async (page) => { await page.waitForFunction(() => !document.querySelector("#salesView .sx-skel") && !/Loading/.test(document.querySelector("#terrKpis")?.textContent || ""), null, { timeout: 10000 }).catch(() => {}); await page.waitForTimeout(500); };
const open = async (w, h = 900) => { const r = await openDashboard(browser, srv.base, { lens: "sales", width: w, height: h }); await r.page.waitForSelector("#salesTabs", { state: "attached" }); await r.page.waitForSelector("#salesSumDash .sd-sum"); return r; };
const shot = (page, name) => page.screenshot({ path: path.join(out, `${name}.png`) });
const pick = async (page, level) => { await page.click("#terrNavBtn"); await page.click(`#terrMenu [data-terr-level="${level}"]`); };
for (const [w, h] of [[1440, 900], [768, 1000], [390, 800], [320, 700]]) {
  const { page, context } = await open(w, h);
  await salesView(page, "territory"); await page.waitForSelector("#salesTerrResults tbody tr, #salesTerrResults .ei-rc"); await settle(page);
  await shot(page, `territory-${w}`);
  if (w === 1440) {
    await page.click("#terrNavBtn"); await page.waitForSelector("#terrMenu:not([hidden])"); await shot(page, "territory-navigator-menu-1440"); await page.keyboard.press("Escape");
    await page.click("#salesTerrResults tbody tr:nth-child(2) td:nth-child(2)"); await page.waitForSelector("#eiRecOverlay:not([hidden])"); await page.waitForTimeout(300); await shot(page, "territory-row-dialog-1440"); await page.keyboard.press("Escape");
    await page.click('[data-terr-perf="behind"]'); await settle(page); await shot(page, "territory-performance-filter-1440"); await page.click('[data-sx-clear="terr:perf"]'); await settle(page);
    await page.click('[data-terr-panel="insights"]'); await page.waitForSelector("#eiRecOverlay:not([hidden]) #terrSide"); await page.waitForTimeout(300); await shot(page, "territory-insights-1440"); await page.keyboard.press("Escape");
    await page.click("#salesTerrResults tbody tr:nth-child(2) [data-terr-go]"); await page.waitForSelector("#terrLevel .terr-back"); await settle(page); await shot(page, "territory-drill-path-1440");
  }
  if (w <= 390) { await page.click("#terrNavBtn"); await page.waitForSelector("#terrMenu:not([hidden])"); await shot(page, `territory-navigator-menu-${w}`); await page.keyboard.press("Escape"); }
  await salesView(page, "history"); await settle(page);
  if (w === 1440 || w === 390 || w === 320) {
    await histView(page, "ranked"); await settle(page); if (w === 1440) await shot(page, "history-ranking-sticky-header-1440");
    await histGroup(page, "product"); await histView(page, "grid"); await page.waitForSelector(".hx-heat", { timeout: 10000 }).catch(() => {}); await settle(page); await shot(page, `history-heatmap-${w}`);
    if (w === 1440) { await page.click("[data-hx-info]"); await page.waitForSelector("#eiRecOverlay:not([hidden]) .hx-legend"); await page.waitForTimeout(300); await shot(page, "history-heatmap-info-dialog-1440"); await page.keyboard.press("Escape"); }
  }
  await context.close();
}
await browser.close(); srv.server.close();
console.log(fs.readdirSync(out).join("\n"));
