// Browser harness: serves /public from disk, replaces the Supabase ESM import with a session stub and answers the REST RPC
// endpoint from the in-memory mock server. No network, no real Supabase, no writes. A pass is a SIMULATION result.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { createMock } from "./mock-server.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../public");
const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".webmanifest": "application/json" };
export const SUPABASE_ORIGIN = "https://qhmoqtxpeasamtlxaoak.supabase.co";

const STUB = `export function createClient(url, key) {
  const session = { access_token: "stub-token", user: { id: "00000000-0000-4000-8000-0000000000aa" } };
  const listeners = [];
  window.__authListeners = listeners;
  const self = { supabaseUrl: url, supabaseKey: key, schema() { return self; },
    auth: { getUser: async () => ({ data: { user: window.__exporter === undefined ? { id: "00000000-0000-4000-8000-0000000000aa", email: "stub@example.test", user_metadata: { full_name: "Unverified Metadata Name" } } : window.__exporter } }), getSession: async () => { if (window.__sessionHook) await window.__sessionHook(); if (window.__sessionFails === "throw") throw new Error("stub session failure"); if (window.__sessionFails) return { data: { session: null }, error: { message: "stub session failure" } }; return { data: { session: window.__noSession ? null : window.__userId ? { access_token: "stub-token-2", user: window.__noUserId ? {} : { id: window.__userId } } : window.__noUserId ? { access_token: "stub-token", user: {} } : session } }; }, onAuthStateChange(cb) { listeners.push(cb); return { data: { subscription: { unsubscribe() {} } } }; } },
    rpc: async (name, args) => { const r = await fetch(url + "/rest/v1/rpc/" + name, { method: "POST", headers: { apikey: key, Authorization: "Bearer stub-token", "Content-Type": "application/json" }, body: JSON.stringify(args || {}) }); const t = await r.text(); const b = t ? JSON.parse(t) : null; return r.ok ? { data: b, error: null } : { data: null, error: { code: b && b.code, message: b && b.message, status: r.status } }; },
  };
  return self;
}`;

export const TOKEN_A = "20261229-pr38", TOKEN_B = "20261225-pr34";
// Static server for public/. Also: "/sw-under-test.js" = the REAL public/sw.js with only the install-time PRECACHE list emptied (its hosts are not
// reachable from every test machine); the fetch/caching logic is untouched. server.release.on simulates the next release by swapping the Periodic
// Reporting cache-bust token in text assets; server.hits counts requests per URL (path + query).
export function startServer(port = 0) {
  const hits = new Map(), release = { on: false };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    hits.set(u.pathname + u.search, (hits.get(u.pathname + u.search) || 0) + 1);
    if (u.pathname === "/sw-under-test.js") {
      const sw = fs.readFileSync(path.join(root, "sw.js"), "utf8").replace(/const PRECACHE = \[[\s\S]*?\n\];/, "const PRECACHE = [];");
      res.writeHead(200, { "Content-Type": "text/javascript", "Cache-Control": "no-store", "Service-Worker-Allowed": "/" }); return res.end(sw);
    }
    let p = path.join(root, decodeURIComponent(u.pathname));
    if (!p.startsWith(root)) { res.writeHead(403); return res.end(); }
    if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, "index.html");
    if (!fs.existsSync(p)) { res.writeHead(404); return res.end("not found"); }
    const ext = path.extname(p);
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream", "Cache-Control": "no-store" });
    if (release.on && [".js", ".html", ".css"].includes(ext)) return res.end(fs.readFileSync(p, "utf8").split(TOKEN_A).join(TOKEN_B));
    fs.createReadStream(p).pipe(res);
  });
  server.hits = hits; server.release = release;
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ server, base: `http://127.0.0.1:${server.address().port}` })));
}

export async function launch() {
  const require = createRequire(import.meta.url);
  const { chromium } = require("playwright");
  return chromium.launch();
}

// Opens a page wired to a fresh mock. Returns { page, mock, close }.
export async function openApp(browser, base, { mockOptions = {}, viewport = { width: 1280, height: 900 }, query = "", contextOptions = {}, path = "/shared/executive-mis-dashboard.html", open = false } = {}) {
  const mock = createMock(mockOptions);
  const context = await browser.newContext({ viewport, ...contextOptions });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.route(/^https:\/\/(?!qhmoqtxpeasamtlxaoak)[^/]+\//, (r) => (r.request().url().startsWith(base) ? r.continue() : r.abort()));
  await page.route("https://esm.sh/**", (r) => r.fulfill({ status: 200, contentType: "text/javascript", body: STUB }));
  await page.route(`${SUPABASE_ORIGIN}/rest/v1/rpc/*`, async (route) => {
    const name = new URL(route.request().url()).pathname.split("/").pop();
    let args = {}; try { args = JSON.parse(route.request().postData() || "{}"); } catch { /* none */ }
    const r = await mock.handle(name, args);
    await route.fulfill({ status: r.status, contentType: "application/json", body: r.text });
  });
  await page.goto(`${base}${path}${query}`);
  if (open) { await page.waitForSelector("#lensTab-periodic", { timeout: 15000 }); await page.click("#lensTab-periodic"); await page.waitForSelector(".pr-lens .pr-bar"); }
  return { page, mock, errors, close: () => context.close() };
}
