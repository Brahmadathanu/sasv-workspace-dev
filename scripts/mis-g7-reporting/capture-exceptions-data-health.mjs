// Representative fixture screenshots of the Exceptions workspace and Data Health (SYNTHETIC fixture data only, not live):
//   node scripts/mis-g7-reporting/capture-exceptions-data-health.mjs <outDir>
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { openDashboard, startServer } from "../mis-c1/mis-harness.mjs";
const out = path.resolve(process.argv[2] || "docs/executive-intelligence-r2/exceptions-data-health-20261206");
fs.mkdirSync(out, { recursive: true });
const { chromium } = createRequire(import.meta.url)("playwright");
const srv = await startServer();
const browser = await chromium.launch();
const open = async (w, h) => { const r = await openDashboard(browser, srv.base, { lens: "sales", width: w, height: h }); await r.page.waitForSelector("#salesTabs", { state: "attached" }); await r.page.waitForSelector("#salesSumDash .sd-sum"); return r; };
const shot = (page, name) => page.screenshot({ path: path.join(out, `${name}.png`) });
const go = async (page, id) => { if (await page.evaluate(() => matchMedia("(max-width: 700px)").matches)) { await page.click("#salesNavBtn"); await page.click(`[data-sales-opt="${id}"]`); } else await page.click(`[data-sales-view="${id}"]`); };
const settle = (page) => page.waitForFunction(() => !/Loading/.test(document.querySelector("#excKpis, #hlKpis")?.textContent || "") && !document.querySelector("#salesView .sx-skel"), null, { timeout: 10000 }).then(() => page.waitForTimeout(250)).catch(() => {});
const exc = async (page, cat, name) => { await page.click(`[data-exc-cat="${cat}"]`); await settle(page); await shot(page, name); };
const hl = async (page, view, name) => { await page.click(`[data-hl-view="${view}"]`); await settle(page); await page.waitForTimeout(300); await shot(page, name); };
for (const [w, h] of [[1440, 900], [768, 1000], [390, 800], [320, 700]]) {
  const { page, context } = await open(w, h);
  await go(page, "exceptions"); await page.waitForSelector("#excTiles [data-exc-cat]"); await settle(page);
  await shot(page, `exceptions-decline-${w}`);
  for (const c of ["returns", "nosales", "attribution", "register"]) if (w === 1440 || w === 390) await exc(page, c, `exceptions-${c}-${w}`);
  if (w === 1440) {
    await page.click('[data-exc-cat="decline"]'); await settle(page);
    await page.click("#salesExcResults tbody tr:nth-child(1)"); await page.waitForSelector("#eiRecOverlay:not([hidden])"); await page.waitForTimeout(250); await shot(page, "exceptions-row-dialog-1440"); await page.keyboard.press("Escape");
    await page.click('[data-exc-panel="notassessed"]'); await page.waitForSelector("#eiRecOverlay:not([hidden]) .exc-na-list"); await page.waitForTimeout(250); await shot(page, "exceptions-not-assessed-dialog-1440"); await page.keyboard.press("Escape");
    await page.click('[data-exc-panel="settings"]'); await page.waitForSelector("#eiRecOverlay:not([hidden])"); await page.waitForTimeout(250); await shot(page, "exceptions-thresholds-dialog-1440"); await page.keyboard.press("Escape");
  }
  await go(page, "health"); await page.waitForSelector("#hlTabs [data-hl-view]"); await settle(page); await page.waitForTimeout(300);
  await shot(page, `health-coverage-${w}`);
  for (const v of ["refresh", "attribution", "facility"]) if (w === 1440 || w === 390) await hl(page, v, `health-${v}-${w}`);
  if (w === 1440) {
    await page.click('[data-hl-view="coverage"]'); await settle(page);
    await page.click("#salesFilterToggle"); await page.selectOption("#hlCovState", "flagged"); await page.waitForTimeout(250); await shot(page, "health-coverage-filter-drawer-1440"); await page.click("#salesFilterDone"); await page.waitForTimeout(250); await shot(page, "health-coverage-filtered-1440");
    await page.click('[data-hl-day="2026-11-24"]'); await page.waitForSelector("#eiRecOverlay:not([hidden])"); await page.waitForTimeout(250); await shot(page, "health-day-dialog-1440"); await page.keyboard.press("Escape");
  }
  await context.close();
}
await browser.close(); srv.server.close();
console.log(fs.readdirSync(out).join("\n"));
