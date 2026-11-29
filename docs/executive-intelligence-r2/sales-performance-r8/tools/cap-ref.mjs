// Evidence helper (not a CI test). Fixture-only: drives the real client against the in-page Supabase stub, or renders the mockup page. Run from the repository root: node docs/executive-intelligence-r2/sales-performance-r8/tools/<script>.mjs <outDir>. cap-mock/measure need Playwright on NODE_PATH.
import { launchBrowser, openDashboard, startServer } from "../../../../scripts/mis-c1/mis-harness.mjs";
const out = process.argv[2];
const chromium = launchBrowser(); const srv = await startServer(); const browser = await chromium.launch();
for (const w of [1440,390]) { const { page, context } = await openDashboard(browser, srv.base, { width: w, height: w<600?800:900, lens: "finance" });
  await page.waitForTimeout(800); await page.screenshot({ path: `${out}/finance-reference-${w}.png` }); await context.close(); }
await browser.close(); srv.server.close(); console.log("done");
