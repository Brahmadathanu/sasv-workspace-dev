// Captures the owner-accepted R8 Materials Inventory / Finished Goods REFINEMENT evidence from the SYNTHETIC fixtures (never production data).
// usage: node scripts/mis-c1/capture-r8-matfg-refinement.mjs <outDir>
import fs from "node:fs";
import path from "node:path";
import { launchBrowser, startServer, openDashboard } from "./mis-harness.mjs";
import { stockFixture } from "./ei-stock-fixture.mjs";

const out = process.argv[2] || "evidence";
fs.mkdirSync(out, { recursive: true });
const browser = await launchBrowser().launch();
const { server, base } = await startServer({});
const shots = [];
const wrap = (p) => `#${p === "inventory" ? "inventoryItemTableWrap" : "fgSkuTableWrap"}`;
async function run(name, caption, { lens, width, height = 900, dsf = 1, steps, fx = {} }) {
  const { page, context } = await openDashboard(browser, base, { width, height, lens, noWait: true, deviceScaleFactor: dsf, init: `(${stockFixture})({}, ${JSON.stringify({ contract: "candidate", ...fx })});` });
  const p = lens === "inventory" ? "inventory" : "fg";
  await page.waitForSelector(`${wrap(p)} table tbody tr, ${wrap(p)} .ei-rc`, { timeout: 10000 });
  await page.waitForTimeout(500);
  await steps?.(page, p);
  await page.waitForTimeout(450);
  await page.screenshot({ path: path.join(out, `${name}.png`), fullPage: false });
  shots.push({ file: `${name}.png`, caption, width });
  await context.close();
}
const mode = async (page, p, m) => { await page.click(`[data-x-lens="${p}"][data-x-mode="${m}"]`); await page.waitForTimeout(500); };
const drawer = async (page, p) => { await page.click(`#${p}FilterBtn`); await page.waitForTimeout(300); };
const detail = async (page, p) => { await page.locator(`${wrap(p)} tr[data-x-i], ${wrap(p)} .ei-rc-btn`).first().click(); await page.waitForSelector("#eiRecOverlay:not([hidden])"); };
const M = { lens: "inventory" }, F = { lens: "finished-goods" };
const VIEWS = [["desktop", { width: 1280, height: 720 }], ["tablet", { width: 820, height: 1000 }], ["phone", { width: 390, height: 844, dsf: 2 }]];
const MODES = [["1-materials-stock", M, null, "Materials: Stock"], ["2-materials-analysis", M, "analysis", "Materials: Analysis"], ["3-materials-exceptions", M, "exceptions", "Materials: Exceptions"],
  ["4-fg-stock", F, null, "Finished Goods: Stock"], ["5-fg-coverage", F, "coverage", "Finished Goods: Coverage"], ["6-fg-distribution", F, "distribution", "Finished Goods: Distribution"]];
for (const [id, lens, m, cap] of MODES) for (const [vn, v] of VIEWS) await run(`${id}-${vn}`, `${cap} (${vn} ${v.width}px)`, { ...lens, ...v, steps: m ? (pg, p) => mode(pg, p, m) : undefined });
for (const [vn, v] of [VIEWS[0], VIEWS[2]]) {
  await run(`7-materials-filter-drawer-${vn}`, `Materials: filter drawer with Reset and Done (${vn})`, { ...M, ...v, steps: drawer });
  await run(`8-fg-filter-drawer-${vn}`, `Finished Goods: filter drawer (${vn})`, { ...F, ...v, steps: drawer });
  await run(`9-materials-detail-${vn}`, `Materials: item dialog (${vn})`, { ...M, ...v, steps: detail });
  await run(`10-fg-detail-${vn}`, `Finished Goods: SKU dialog with stock by location (${vn})`, { ...F, ...v, steps: detail });
}
await run("11-fg-incomplete-stock-distribution-desktop", "Finished Goods: Distribution with stock unavailable for some cells (hatched), never zero", { ...F, width: 1280, height: 720, fx: { gaps: "stock" }, steps: (pg, p) => mode(pg, p, "distribution") });
await run("12-fg-reconciliation-unclassified-tablet", "Finished Goods: Coverage reconciliation with unclassified stock present", { ...F, width: 820, height: 1000, fx: { evidence: "unclassified" }, steps: (pg, p) => mode(pg, p, "coverage") });
await run("13-fg-incomplete-reconciliation-desktop", "Finished Goods: reconciliation not calculated when evidence is incomplete", { ...F, width: 1280, height: 720, fx: { gaps: "stock" }, steps: (pg, p) => mode(pg, p, "coverage") });
await run("14-materials-installed-contract-desktop", "Materials: Stock with the installed contract states what needs the server extension", { ...M, width: 1280, height: 720, fx: { contract: "installed" } });
fs.writeFileSync(path.join(out, "index.json"), JSON.stringify(shots, null, 1));
await browser.close(); server.close();
console.log(shots.length, "screenshots ->", out);
