import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
const root = path.resolve(import.meta.dirname, "../..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

const pages = {
  "public/shared/wip-stock.html": "./js/wip-stock-reviewer-entry.js",
  "public/shared/view-logs.html": "./js/view-logs-reviewer-entry.js",
  "public/shared/stock-checker.html": "js/stock-checker.js",
  "public/shared/bmr-card-not-initiated.html": "./js/bmr-card-not-initiated.js",
  "public/shared/bottled-stock.html": "./js/bottled-stock.js",
  "public/shared/fg-bulk-stock.html": "./js/fg-bulk-stock.js",
  "public/shared/production-execution-queue.html": "js/production-execution-queue.js",
  "update-log-status.html": "js/update-log-status.js",
  "production-planning-workbench.html": "js/production-planning-workbench.js",
  "manage-category-map.html": "public/shared/js/manage-category-map.js",
};
test("early HOME binder precedes the page module on every audited page", () => {
  for (const [page, mod] of Object.entries(pages)) {
    const html = read(page);
    const early = html.indexOf("sasv-home-nav-early.js");
    const entry = html.indexOf(mod);
    assert.ok(early > 0 && entry > early, `${page}: early binder must precede ${mod}`);
  }
});
test("no audited module re-binds HOME with a competing click handler", () => {
  for (const f of ["wip-stock", "log-view", "stock-checker", "bmr-card-not-initiated", "bottled-stock", "fg-bulk-stock", "production-execution-queue"]) {
    const src = read(`public/shared/js/${f}.js`);
    assert.doesNotMatch(src, /homeBtn[^\n]*(onclick|addEventListener)/i, f);
    assert.doesNotMatch(src, /elHome\.addEventListener/, f);
    assert.match(src, /installHomeNavigation/, f);
  }
});
test("WIP Stock initialises regardless of document readiness and does not clear before success", () => {
  const src = read("public/shared/js/wip-stock.js");
  assert.match(src, /document\.readyState === "loading"/);
  assert.match(src, /initStarted/);
  assert.ok(src.indexOf("new TomSelect") > src.indexOf("function initEnhancedSelects"), "Tom Select must not be created at module load");
  assert.match(src, /exportReady/);
  assert.match(src, /status\.eq\.Doing,[\s\S]*Intermediate storage/, "existing WIP classification preserved");
});
test("Stock Checker no longer awaits the PDF engine during init and clears failed loads", () => {
  const src = read("public/shared/js/stock-checker.js");
  const init = src.slice(src.indexOf("async function init()"), src.indexOf("async function init()") + 600);
  assert.doesNotMatch(init, /loadPdfEngine/);
  assert.match(src, /__pdfLoading = null; \/\/ allow retry/);
  assert.match(src, /const PDF_ESM_PATHS/);
});
test("service worker serves every changed script network-first (installed PWAs get the fix)", () => {
  const sw = read("public/sw.js");
  assert.equal((sw.match(/const CACHE_NAME = "hub-cache-v397"/g) ?? []).length, 1, "repo convention: no cache-generation advance");
  const re = sw.match(/^.*\(\?:sasv-home-nav\|.*$/m);
  assert.ok(re, "network-first pattern present");
  for (const f of ["sasv-home-nav", "sasv-home-nav-early", "wip-stock", "wip-stock-reviewer-entry", "view-logs-reviewer-entry", "external-reviewer-workflow-entry", "log-view", "stock-checker", "bmr-card-not-initiated", "bottled-stock", "fg-bulk-stock", "production-execution-queue", "manage-category-map", "executive-mis-dashboard", "rm-seasonal-overlay"]) {
    assert.ok(re[0].includes(f), f);
  }
});
test("Procurement Execution Console binds HOME before session/access gates (access-denied HOME works)", () => {
  const src = read("public/shared/js/procurement-execution-console.js");
  const main = src.slice(src.indexOf("(async function main() {"));
  assert.ok(main.indexOf('?.addEventListener("click", () => Platform.goHome())') < main.indexOf("await requireSession()"));
  assert.equal((src.match(/\?\.addEventListener\("click", \(\) => Platform\.goHome\(\)\)/g) ?? []).length, 1, "single HOME handler");
});
test("HOME is bound before awaited gates in the late-binding modules fixed in the closure pass", () => {
  const mis = read("public/shared/js/executive-mis-dashboard.js");
  const init = mis.slice(mis.indexOf("(async function init() {"));
  assert.ok(init.indexOf('homeBtn.addEventListener("click", () => Platform.goHome())') < init.indexOf("await supabase.auth.getSession()"));
  const mrp = read("public/shared/js/mrp-material-board.js");
  assert.ok(mrp.indexOf("installHomeNavigation();") < mrp.indexOf("await inventoryPreviewReady()"));
  const rm = read("public/shared/js/rm-seasonal-overlay.js");
  assert.ok(rm.indexOf("installHomeNavigation({ target") < rm.indexOf("await loadAccessContext()"));
});
test("shared HOME handler never falls back to navigation when a registered guard throws", () => {
  const src = read("public/shared/js/sasv-home-nav.js");
  assert.doesNotMatch(src.slice(src.indexOf("catch (err)"), src.indexOf("finally")), /defaultNavigate/);
});
test("Procurement Execution Console and MRP board scripts are already network-first in the service worker", () => {
  const sw = read("public/sw.js");
  assert.match(sw, /procurement-execution-console\\\.js\$\//);
  assert.match(sw, /mrp-material-board/);
});
