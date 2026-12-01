// Reproduces the R8 access/KYC/Finance fixture screenshots (synthetic data only): node scripts/mis-g7-reporting/capture-r8-access.mjs <outDir>
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { openDashboard, startServer } from "../mis-c1/mis-harness.mjs";
import { debtorFixture } from "../mis-c1/ei-debtor-fixture.mjs";
const out = path.resolve(process.argv[2] || "docs/executive-intelligence-r2/r8-access");
fs.mkdirSync(out, { recursive: true });
const { chromium } = createRequire(import.meta.url)("playwright");
const srv = await startServer();
const browser = await chromium.launch();
const init = (caps) => new Function(`window.__mis = window.__mis || {}; window.__mis.caps = ${JSON.stringify(caps)}; (${debtorFixture.toString()})("editor");`);
const shot = async (page, name, width) => page.screenshot({ path: path.join(out, `${name}-${width}.png`) });
for (const width of [320, 390, 768, 1440]) {
  const open = (caps, lens, wait = true) => openDashboard(browser, srv.base, { width, height: width < 700 ? 800 : 900, lens, noWait: !wait, init: init(caps) });
  for (const [caps, lens, ready, name] of [["view-only", "overview", ".ei-overview .kpi-card", "role-view-only"], ["sales", "sales", "#salesSumDash .sd-sum", "role-sales-only"], ["kyc", "finance", 'button:has-text("Open Debtor KYC")', "role-kyc-only"], ["module-only", "overview", "#statusArea", "role-module-only"]]) {
    const { page, context } = await open(caps, lens, false);
    await page.waitForSelector(ready).catch(() => {}); await page.waitForTimeout(400);
    await shot(page, name, width); await context.close();
  }
  { // Finance filter drawer with debtors selected
    const { page, context } = await open("full", "finance");
    await page.click("#financeFilterBtn");
    await page.check('input[name="financeFilter"][value="receivables"]');
    await page.locator("#financeClassFields").getByLabel("Region", { exact: true }).selectOption("2");
    await page.waitForTimeout(500); await shot(page, "finance-filter-drawer", width); await context.close();
  }
  { // Classification Master compact selector, focused
    const { page, context } = await open("full", "finance");
    await page.click("#openDebtorKyc"); await page.getByRole("tab", { name: "Classification Masters" }).click();
    await page.getByLabel("Master", { exact: true }).focus(); await page.waitForTimeout(200);
    await shot(page, "classification-master-selector", width); await context.close();
  }
  { // KYC profile inline validation
    const { page, context } = await open("full", "finance");
    await page.click("#openDebtorKyc"); await page.getByRole("button", { name: "Fixture Debtor 1" }).first().click();
    const d = page.locator("dialog[open]").last();
    await d.getByLabel("Business name", { exact: true }).fill("IK AYURVEDA & CO.");
    await d.getByLabel("Postal code", { exact: true }).fill("07 3004"); await d.getByLabel("GSTIN", { exact: true }).fill("27AAPFU0939F1ZW");
    await d.getByLabel("Reason", { exact: true }).fill("Fixture"); await d.getByRole("button", { name: "Save draft" }).click();
    await page.waitForTimeout(300); await d.getByLabel("Postal code", { exact: true }).scrollIntoViewIfNeeded(); await shot(page, "kyc-inline-validation", width); await context.close();
  }
}
await browser.close(); srv.server.close();
console.log("written to", out);
