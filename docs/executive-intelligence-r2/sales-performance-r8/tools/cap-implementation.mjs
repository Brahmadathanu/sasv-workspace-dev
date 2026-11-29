// Evidence helper (not a CI test). Renders the IMPLEMENTED Sales Performance client (all six views) against the in-page Supabase stub
// at 1440, 768, 390 and 320 CSS px. Synthetic fixtures only. Run from the repository root:
//   node docs/executive-intelligence-r2/sales-performance-r8/tools/cap-implementation.mjs <outDir>
import fs from "node:fs";
import { launchBrowser, openDashboard, startServer } from "../../../../scripts/mis-c1/mis-harness.mjs";
const out = process.argv[2];
if (!out) throw new Error("usage: cap-implementation.mjs <outDir>");
fs.mkdirSync(out, { recursive: true });
const chromium = launchBrowser(); const srv = await startServer(); const browser = await chromium.launch();
const vals = [9.1e6, 10.2e6, 9.8e6, 11.4e6, 12.9e6, null, 13.7e6, 12.1e6, 11.8e6, 13.3e6, 13.26e6, 11.3e6];
const series = (page) => page.evaluate((v) => {
  window.__mis.handlers.ei_sales_history = (a) => {
    if (a.p_group === "month") return { data: { anchor: "2026-11-24", start_date: "2025-12-01", latest_mapped_date: "2026-11-24", total: v.length, limit: 50, offset: 0, rows: v.map((x, i) => ({ dimension_id: "ALL", dimension_name: "All sales", month: `${i === 0 ? 2025 : 2026}-${String(((i + 11) % 12) + 1).padStart(2, "0")}-01`, sales_value: x, source_reported_amount: x === null ? 9e6 : x, actual_packages: 100000, billed_packages: 93000, asp_actual_package: x ? x / 100000 : null, asp_billed_package: x ? x / 93000 : null, coverage: x === null ? "MISSING_OR_AMBIGUOUS_MEASURES" : "OBSERVED_NOT_CERTIFIED", ambiguous_amount_groups: x === null ? 2 : 0 })) }, error: null };
    const names = a.p_group.startsWith("godown") ? ["Kozhikode", "Ernakulam", "Coimbatore", "Chennai"] : ["Inside Kerala", "Outside Kerala"];
    const base = [7841230, 3483756.78, 4102330, 3738900];
    return { data: { anchor: "2026-11-24", start_date: "2026-09-01", latest_mapped_date: "2026-11-24", total: names.length, limit: 50, offset: 0, rows: names.map((n, i) => ({ dimension_id: String(i + 1), dimension_name: n, sales_value: base[i], source_reported_amount: base[i], actual_packages: 40000 - i * 5000, billed_packages: 36000 - i * 4500, asp_actual_package: 100 + i, asp_billed_package: 110 + i, coverage: "OBSERVED_NOT_CERTIFIED", ambiguous_amount_groups: 0 })) }, error: null };
  };
}, vals);
const shots = [
  ["summary", async () => {}], ["products", async () => {}], ["history", async () => {}], ["territory", async () => {}],
  ["exceptions", async () => {}], ["health", async (p) => { await p.click('[data-sx-sec="facility"]'); await p.waitForSelector("#salesFac .ei-table, #salesFac .ei-rc"); }],
];
for (const w of [1440, 768, 390, 320]) for (const [v, prep] of shots) {
  const { page, context } = await openDashboard(browser, srv.base, { width: w, height: w < 600 ? 800 : 900, lens: "sales", noWait: true });
  await page.waitForSelector("#salesTabs", { state: "attached" }); await series(page); await page.waitForTimeout(600);
  const narrow = await page.evaluate(() => matchMedia("(max-width: 700px)").matches);
  if (narrow) { await page.click("#salesNavBtn"); await page.click(`[data-sales-opt="${v}"]`); } else await page.click(`[data-sales-view="${v}"]`);
  await page.waitForTimeout(900); await prep(page); await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/${v}-${w}.png` });
  await context.close();
}
for (const w of [390, 320]) {
  const { page, context } = await openDashboard(browser, srv.base, { width: w, height: 800, lens: "sales", noWait: true });
  await page.waitForSelector("#salesTabs", { state: "attached" }); await page.waitForTimeout(900);
  await page.click("#salesNavBtn"); await page.waitForTimeout(250); await page.screenshot({ path: `${out}/nav-sheet-${w}.png` });
  await context.close();
}
{
  const { page, context } = await openDashboard(browser, srv.base, { width: 390, height: 800, lens: "sales", noWait: true });
  await page.waitForSelector("#salesTabs", { state: "attached" }); await page.waitForTimeout(900);
  await page.click("#salesFilterToggle"); await page.waitForTimeout(250); await page.screenshot({ path: `${out}/filters-390.png` });
  await context.close();
}
{
  const { page, context } = await openDashboard(browser, srv.base, { width: 1440, height: 900, lens: "sales", noWait: true });
  await page.waitForSelector("#salesTabs", { state: "attached" }); await page.waitForTimeout(900);
  await page.click("#salesFilterToggle"); await page.selectOption("#salesRegion", "1"); await page.click("#salesFilterDone");
  await page.click('[data-sales-view="products"]'); await page.waitForTimeout(900);
  await page.screenshot({ path: `${out}/scope-disclosure-1440.png` });
  await context.close();
}
await browser.close(); srv.server.close();
console.log("written", out);
