/**
 * Installed-PWA cache sequence for the e-Aushadhi client, with the REAL, unchanged public/sw.js.
 * A mutable static server serves the OLD tree first (EAUSHADHI_OLD_PUBLIC, e.g. a `git archive` of the previous head), then the NEW tree
 * (this checkout), then goes offline. Proves: after the switch the page, programme scripts and stylesheet are the new ones (network-first),
 * and offline the cached NEW copies load (never the old ones). No sign-in, no Supabase and no production request.
 *   EAUSHADHI_OLD_PUBLIC=<dir of the old public tree> EAUSHADHI_BROWSER_PATH=<chromium> node scripts/eaushadhi-client-pwa-cache-smoke.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const here = path.dirname(fileURLToPath(import.meta.url));
const NEW = path.resolve(here, "..", "public");
const OLD = process.env.EAUSHADHI_OLD_PUBLIC ? path.resolve(process.env.EAUSHADHI_OLD_PUBLIC) : "";
if (!OLD || !fs.existsSync(OLD)) throw new Error("Set EAUSHADHI_OLD_PUBLIC to the previous public tree");
const exe = process.env.EAUSHADHI_BROWSER_PATH;
if (!exe) throw new Error("Set EAUSHADHI_BROWSER_PATH to an installed Chromium browser");

let passed = 0;
const failures = [];
const check = (c, n, d = "") => { if (c) passed += 1; else { failures.push(n); console.error("FAIL", n, d); } };
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };

let root = OLD;
let down = false;
const server = createServer((req, res) => {
  if (down) { req.socket.destroy(); return; }
  const url = new URL(req.url, "http://x");
  const file = path.normalize(path.join(root, decodeURIComponent(url.pathname)));
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end("nf"); return; }
  res.writeHead(200, { "content-type": MIME[path.extname(file)] || "application/octet-stream", "cache-control": "max-age=31536000" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
const PAGE = `${base}/shared/e-aushadhi-review-control.html`;
// Markers present only in the NEW tree: the shared report card module and the reference-only report block of the QC Register.
const MARK = "createStabilityReportUi";

const browser = await chromium.launch({ executablePath: exe, headless: true });
try {
  const ctx = await browser.newContext({ serviceWorkers: "allow" });
  const page = await ctx.newPage();
  // Keep the page inert: only the page document, its scripts and styles matter here; nothing leaves the loopback server.
  await page.route("**/*", (route) => (route.request().url().startsWith(base) ? route.continue() : route.abort()));
  const text = (p) => page.evaluate(async (u) => (await fetch(u)).text(), p);
  const sig = async () => ({
    api: (await text("/shared/js/eaushadhi-documents-ui.js")).includes(MARK),
    ui: (await text("/shared/js/eaushadhi-qc-register-ui.js")).includes("qcr-report-reference"),
    css: (await text("/shared/css/sasv-eaushadhi-review.css")).includes("eap-facts--doc"),
  });

  // 1. OLD tree: install the real service worker and let it control the page.
  await page.goto(PAGE, { waitUntil: "load" });
  await page.evaluate(async () => { await navigator.serviceWorker.register("/sw.js"); await navigator.serviceWorker.ready; });
  await page.reload({ waitUntil: "load" });
  check(await page.evaluate(() => !!navigator.serviceWorker.controller), "the installed service worker controls the page");
  const old = await sig();
  check(!old.api && !old.css, "step 1: the OLD scripts and stylesheet are served", JSON.stringify(old));

  // 2. NEW tree behind the same origin, online: the next navigation must bring every new asset (network-first), not the cached old ones.
  root = NEW;
  await page.reload({ waitUntil: "load" });
  const fresh = await sig();
  check(fresh.api && fresh.ui && fresh.css, "step 2: online after the switch, programme api, ui and stylesheet are the NEW ones", JSON.stringify(fresh));
  const html = await text("/shared/e-aushadhi-review-control.html");
  check(html === fs.readFileSync(path.join(NEW, "shared/e-aushadhi-review-control.html"), "utf8"), "step 2: the page HTML is the NEW one");
  for (const f of ["api", "model", "workspace", "ui", "dom", "worklist"]) {
    const served = await text(`/shared/js/eaushadhi-programme-${f}.js`);
    check(served === fs.readFileSync(path.join(NEW, `shared/js/eaushadhi-programme-${f}.js`), "utf8"), `step 2: eaushadhi-programme-${f}.js is byte-identical to the NEW tree`);
  }

  // 3. Offline: the cache now holds the NEW copies; the OLD ones must never come back.
  down = true;
  await ctx.setOffline(true);
  const offline = await sig();
  check(offline.api && offline.ui && offline.css, "step 3: offline, the cached copies are the NEW ones, never the old", JSON.stringify(offline));
  const cachedHtml = await page.evaluate(async () => { const r = await caches.match("/shared/e-aushadhi-review-control.html"); return r ? r.text() : null; });
  check(cachedHtml === html, "step 3: the cached page HTML is the NEW one");

  // 4. Reconnect: the same new assets, still no old copy.
  down = false;
  await ctx.setOffline(false);
  await page.reload({ waitUntil: "load" });
  const back = await sig();
  check(back.api && back.ui && back.css, "step 4: after reconnect the NEW assets are still served", JSON.stringify(back));

  // The service worker itself is untouched by this work.
  const sw = await text("/sw.js");
  check(sw === fs.readFileSync(path.join(NEW, "sw.js"), "utf8") && sw.includes("hub-cache-v397"), "public/sw.js is the unchanged file (cache name not advanced)");
} finally {
  await browser.close();
  server.close();
}
console.log(`eaushadhi-client-pwa-cache-smoke: ${passed} checks passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
