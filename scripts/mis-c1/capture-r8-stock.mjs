// Captures the R8 Materials Inventory / Finished Goods evidence screenshots from the SYNTHETIC fixtures (never production data).
// usage: node scripts/mis-c1/capture-r8-stock.mjs <outDir>
import fs from "node:fs";
import path from "node:path";
import { launchBrowser, startServer, openDashboard } from "./mis-harness.mjs";
import { stockFixture } from "./ei-stock-fixture.mjs";

const out = process.argv[2] || "evidence";
fs.mkdirSync(out, { recursive: true });
const browser = await launchBrowser().launch();
const { server, base } = await startServer({});
const shots = [];
async function run(name, caption, { contract, lens, width, height = 900, dsf = 1, steps, fx = {} }) {
  const { newPage } = {};
  void newPage;
  const { page, context } = await openDashboard(browser, base, { width, height, lens, noWait: true, deviceScaleFactor: dsf, init: `(${stockFixture})({}, ${JSON.stringify({ contract, ...fx })});` });
  const p = lens === "inventory" ? "inventory" : "fg";
  await page.waitForSelector(`#${p === "inventory" ? "inventoryItemTableWrap" : "fgSkuTableWrap"} table tbody tr, #${p === "inventory" ? "inventoryItemTableWrap" : "fgSkuTableWrap"} .ei-rc`, { timeout: 10000 });
  await page.waitForTimeout(500);
  await steps?.(page, p);
  await page.waitForTimeout(450);
  const file = `${name}.png`;
  await page.screenshot({ path: path.join(out, file), fullPage: false });
  shots.push({ file, caption, contract, width });
  await context.close();
}
const mode = async (page, p, m) => { await page.click(`[data-x-lens="${p}"][data-x-mode="${m}"]`); await page.waitForTimeout(500); };
const drawer = async (page, p) => { await page.click(`#${p}FilterBtn`); await page.waitForTimeout(300); };
const detail = async (page, p) => { await page.locator(`#${p === "inventory" ? "inventoryItemTableWrap" : "fgSkuTableWrap"} tr[data-x-i], #${p === "inventory" ? "inventoryItemTableWrap" : "fgSkuTableWrap"} .ei-rc-btn`).first().click(); await page.waitForSelector("#eiRecOverlay:not([hidden])"); };

const C = "candidate", I = "installed";
await run("01-materials-stock-desktop", "Materials: Stock mode (proposed contract, synthetic data)", { contract: C, lens: "inventory", width: 1280 });
await run("02-materials-analysis-desktop", "Materials: Analysis mode, valuation concentration and category split", { contract: C, lens: "inventory", width: 1280, steps: (pg, p) => mode(pg, p, "analysis") });
await run("03-materials-exceptions-desktop", "Materials: Exceptions mode with whole-scope counts", { contract: C, lens: "inventory", width: 1280, steps: (pg, p) => mode(pg, p, "exceptions") });
await run("04-finished-goods-stock-desktop", "Finished Goods: Stock mode", { contract: C, lens: "finished-goods", width: 1280 });
await run("05-finished-goods-coverage-desktop", "Finished Goods: Coverage mode, seven exclusive statuses", { contract: C, lens: "finished-goods", width: 1280, steps: (pg, p) => mode(pg, p, "coverage") });
await run("06-finished-goods-distribution-desktop", "Finished Goods: Distribution mode, location heatmap", { contract: C, lens: "finished-goods", width: 1280, steps: (pg, p) => mode(pg, p, "distribution") });
await run("07-materials-filter-drawer-desktop", "Materials: filter drawer with review and hierarchy filters", { contract: C, lens: "inventory", width: 1280, steps: (pg, p) => drawer(pg, p) });
await run("08-materials-detail-desktop", "Materials: item detail dialog", { contract: C, lens: "inventory", width: 1280, steps: (pg, p) => detail(pg, p) });
await run("09-finished-goods-detail-desktop", "Finished Goods: SKU detail with stock by location", { contract: C, lens: "finished-goods", width: 1280, steps: (pg, p) => detail(pg, p) });
await run("10-materials-stock-phone", "Materials: Stock on a 390px phone (record cards)", { contract: C, lens: "inventory", width: 390, height: 844, dsf: 2 });
await run("11-materials-analysis-phone", "Materials: Analysis on a phone", { contract: C, lens: "inventory", width: 390, height: 844, dsf: 2, steps: (pg, p) => mode(pg, p, "analysis") });
await run("12-materials-exceptions-phone", "Materials: Exceptions on a phone", { contract: C, lens: "inventory", width: 390, height: 844, dsf: 2, steps: (pg, p) => mode(pg, p, "exceptions") });
await run("13-materials-drawer-phone", "Materials: filter drawer on a phone", { contract: C, lens: "inventory", width: 390, height: 844, dsf: 2, steps: (pg, p) => drawer(pg, p) });
await run("14-materials-detail-phone", "Materials: detail dialog on a phone", { contract: C, lens: "inventory", width: 390, height: 844, dsf: 2, steps: (pg, p) => detail(pg, p) });
await run("15-finished-goods-coverage-phone", "Finished Goods: Coverage on a phone", { contract: C, lens: "finished-goods", width: 390, height: 844, dsf: 2, steps: (pg, p) => mode(pg, p, "coverage") });
await run("16-finished-goods-distribution-phone", "Finished Goods: Distribution on a phone", { contract: C, lens: "finished-goods", width: 390, height: 844, dsf: 2, steps: (pg, p) => mode(pg, p, "distribution") });
await run("17-finished-goods-detail-phone", "Finished Goods: SKU detail on a phone", { contract: C, lens: "finished-goods", width: 390, height: 844, dsf: 2, steps: (pg, p) => detail(pg, p) });
await run("18-materials-analysis-tablet", "Materials: Analysis at 820px", { contract: C, lens: "inventory", width: 820, height: 1000, steps: (pg, p) => mode(pg, p, "analysis") });
await run("19-finished-goods-distribution-tablet", "Finished Goods: Distribution at 820px", { contract: C, lens: "finished-goods", width: 820, height: 1000, steps: (pg, p) => mode(pg, p, "distribution") });
await run("20-materials-stock-installed", "Materials: Stock with the INSTALLED contract (no sort, export or hierarchy; says so)", { contract: I, lens: "inventory", width: 1280 });
await run("21-materials-exceptions-installed", "Materials: Exceptions with the INSTALLED contract states what needs the server extension", { contract: I, lens: "inventory", width: 1280, steps: (pg, p) => mode(pg, p, "exceptions") });
await run("22-finished-goods-stock-installed", "Finished Goods: Stock with the INSTALLED contract (server NORMAL annotated)", { contract: I, lens: "finished-goods", width: 1280 });
await run("23-finished-goods-coverage-installed", "Finished Goods: Coverage with the INSTALLED contract", { contract: I, lens: "finished-goods", width: 1280, steps: (pg, p) => mode(pg, p, "coverage") });
const D = { contract: C, lens: "finished-goods" };
await run("24-fg-reconciliation-desktop", "Finished Goods: Coverage with the whole-business stock reconciliation (reconciled)", { ...D, width: 1280, height: 1100, steps: (pg, p) => mode(pg, p, "coverage") });
await run("25-fg-reconciliation-phone", "Finished Goods: reconciliation on a phone", { ...D, width: 390, height: 1200, dsf: 2, steps: async (pg, p) => { await mode(pg, p, "coverage"); await pg.locator("#fgPanel .xs-recon").scrollIntoViewIfNeeded(); } });
await run("26-fg-reconciliation-unclassified-tablet", "Finished Goods: reconciliation with unclassified stock present (820px)", { ...D, width: 820, height: 1100, fx: { evidence: "unclassified" }, steps: (pg, p) => mode(pg, p, "coverage") });
await run("27-fg-incomplete-stock-distribution-desktop", "Finished Goods: stock unavailable for some cells (hatched), confirmed zero (solid), no total drawn", { ...D, width: 1280, fx: { gaps: "stock" }, steps: (pg, p) => mode(pg, p, "distribution") });
await run("28-fg-incomplete-reconciliation-desktop", "Finished Goods: reconciliation not calculated when evidence is incomplete", { ...D, width: 1280, height: 1100, fx: { gaps: "stock" }, steps: (pg, p) => mode(pg, p, "coverage") });
await run("29-materials-snapshot-dates-phone", "Materials: snapshot dates that differ by source (expanded)", { contract: C, lens: "inventory", width: 390, height: 844, dsf: 2, steps: async (pg) => { await pg.click("#inventoryScopeNote .xs-dates summary"); } });
await run("30-fg-stock-gaps-phone", "Finished Goods: Stock with incomplete forecast coverage named", { ...D, width: 390, height: 844, dsf: 2 });
fs.writeFileSync(path.join(out, "index.json"), JSON.stringify(shots, null, 1));
await browser.close(); server.close();
console.log(shots.length, "screenshots ->", out);
