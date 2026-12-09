// Captures R8 Production Performance and Management Alerts evidence from the SYNTHETIC fixture (never production data).
// usage: node scripts/mis-c1/capture-r8-production-alerts.mjs <outDir>
import fs from "node:fs";
import path from "node:path";
import { launchBrowser, startServer, openDashboard } from "./mis-harness.mjs";
import { productionFixture } from "./ei-production-fixture.mjs";

const out = process.argv[2] || "evidence";
fs.mkdirSync(out, { recursive: true });
const browser = await launchBrowser().launch();
const { server, base } = await startServer({});
const shots = [];
async function run(name, caption, { lens, width, height = 900, dsf = 1, steps, fx = {}, wait = "#ppView table tbody tr, #ppView .ei-rc, #ppView .ei-metric, #ppView .pp-kpi" }) {
  const { page, context } = await openDashboard(browser, base, { width, height, lens, noWait: true, deviceScaleFactor: dsf, init: `(${productionFixture})("editor", ${JSON.stringify(fx)});` });
  await page.waitForSelector(wait, { timeout: 10000 });
  await page.waitForTimeout(500);
  await steps?.(page);
  await page.waitForTimeout(450);
  await page.screenshot({ path: path.join(out, `${name}.png`), fullPage: false });
  shots.push({ file: `${name}.png`, caption, width });
  await context.close();
}
const VIEWS = [["desktop", { width: 1280, height: 720 }], ["tablet", { width: 820, height: 1000 }], ["phone", { width: 390, height: 844, dsf: 2 }]];
const MODES = [["1-summary", "summary", "Summary"], ["2-manufacturing", "manufacturing", "Manufacturing"], ["3-filling-packing", "filling-packing", "Filling & Packing"], ["4-pipeline", "pipeline", "Pipeline"], ["5-exceptions", "exceptions", "Exceptions"]];
for (const [id, m, cap] of MODES) for (const [vn, v] of VIEWS) await run(`${id}-${vn}`, `Production ${cap} (${vn} ${v.width}px)`, { lens: `production/${m}`, ...v });
for (const [vn, v] of [VIEWS[0], VIEWS[2]]) {
  await run(`6-filter-drawer-${vn}`, `Production: filter drawer (${vn})`, { lens: "production/manufacturing", ...v, steps: (p) => p.click("#ppFilterToggle") });
  await run(`7-detail-${vn}`, `Production: record dialog (${vn})`, { lens: "production/manufacturing", ...v, steps: async (p) => { await p.locator("#ppView tr[data-pp-i], #ppView .ei-rc-btn").first().click(); await p.waitForSelector("#eiRecOverlay:not([hidden])"); } });
}
await run("8-mode-selector-phone", "Production: mode selector sheet (phone)", { lens: "production/summary", width: 390, height: 844, dsf: 2, steps: (p) => p.click("#ppNavBtn") });
await run("9-no-cost-reference-desktop", "Production: no approved costing reference, values unavailable not zero", { lens: "production/summary", width: 1280, height: 720, fx: { cost: "none" } });
await run("10-error-desktop", "Production: explicit error with Retry", { lens: "production/exceptions", width: 1280, height: 720, fx: { fail: "exceptions" }, wait: "[data-pp-retry]" });
for (const [vn, v] of VIEWS) await run(`11-alerts-${vn}`, `Management Alerts (${vn})`, { lens: "alerts", ...v, wait: ".ei-alerts table tbody tr, .ei-alerts .ei-rc" });
await run("12-alerts-no-kyc-desktop", "Management Alerts without the KYC capability: no KYC link", { lens: "alerts", width: 1280, height: 720, fx: { alerts: "nokyc" }, wait: ".ei-alerts table tbody tr, .ei-alerts .ei-rc" });
fs.writeFileSync(path.join(out, "index.json"), JSON.stringify(shots, null, 1));
await browser.close(); server.close();
console.log(shots.length, "screenshots ->", out);
