// Stock & Purchase Explorer browser harness: serves /public and answers /shared/js/supabaseClient.js with explorer-stub.js.
// SYNTHETIC data only; no network, no Supabase, no writes. A pass here is a simulation result, not authenticated production acceptance.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
export const EXPLORER_PATH = "/shared/stock-purchase-explorer.html";
const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2" };

export function launchBrowser() {
  try { return createRequire(import.meta.url)("playwright").chromium; } catch { return null; }
}

export function startExplorerServer({ port = 0 } = {}) {
  const pub = path.join(root, "public");
  const stub = fs.readFileSync(path.join(here, "explorer-stub.js"), "utf8");
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent((req.url || "/").split("?")[0]);
    if (url === "/shared/js/supabaseClient.js") {
      res.writeHead(200, { "content-type": "text/javascript", "cache-control": "no-store" });
      return res.end(stub);
    }
    const file = path.join(pub, url);
    if (!file.startsWith(pub + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end("not found"); }
    res.writeHead(200, { "cache-control": "no-store", "content-type": MIME[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ server, base: `http://127.0.0.1:${server.address().port}` })));
}

export async function selectTab(page, tab) {
  if (await page.locator("#tabSelect").isVisible()) await page.selectOption("#tabSelect", tab);
  else await page.click(`.tab-btn[data-tab="${tab}"]`);
  await page.waitForFunction(() => { const o = document.querySelector("#tableCardBusy"); return !o || getComputedStyle(o).display === "none"; });
  await page.waitForTimeout(150);
}

export async function openExplorer(browser, base, { width = 1440, height = 900, tab = "" } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: width < 700, timezoneId: "UTC" });
  const page = await context.newPage();
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  await page.route("**/*", (route) => (route.request().url().startsWith(base) ? route.continue() : route.abort()));
  await page.goto(base + EXPLORER_PATH);
  await page.waitForSelector(width <= 520 ? ".spe-result-card" : "#tableArea tbody tr");
  if (tab) await selectTab(page, tab);
  return { context, page, errors };
}
