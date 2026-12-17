// Browser behaviour tests (Playwright/Chromium): canonical HOME + WIP Stock reliability + Stock Checker PDF isolation.
// Serves public/ like Netlify; Supabase and CDN scripts are mocked. PWA = web UA, Electron-equivalent = "Electron" UA.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const root = path.resolve(import.meta.dirname, "../../public");
const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
let server, base, browser;

const SUPABASE_MOCK = `
const h = () => (window.__sb ||= {});
function result(ctx){ const f = h().handler; return Promise.resolve(f ? f(ctx) : { data: [], error: null }); }
function builder(table){
  const ctx = { table, calls: [] };
  const b = new Proxy(function(){}, {
    get(_, prop){
      if (prop === "then") return (res, rej) => result(ctx).then(res, rej);
      return (...args) => { ctx.calls.push([prop, ...args]); return b; };
    }
  });
  return b;
}
export function createClient(){
  return {
    from: builder,
    schema: () => ({ from: builder, rpc: (n, a) => result({ rpc: n, args: a, calls: [] }) }),
    rpc: (name, args) => { const c = { rpc: name, args, calls: [] }; return result(c); },
    auth: {
      getSession: async () => ({ data: { session: { user: { id: "u1", email: "t@example.test" }, access_token: "x", expires_at: 9999999999 } }, error: null }),
      getUser: async () => ({ data: { user: { id: "u1" } }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe(){} } } }),
      signOut: async () => ({ error: null })
    },
    channel: () => ({ on(){ return this; }, subscribe(){ return this; } }),
    removeChannel(){}
  };
}`;

before(async () => {
  server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    let p = path.join(root, decodeURIComponent(u.pathname));
    if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end("nf"); return; }
    res.writeHead(200, { "content-type": MIME[path.extname(p)] || "application/octet-stream" });
    fs.createReadStream(p).pipe(res);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); });

async function open(pathname, { electron = false, viewport, handler, pdf = "abort" } = {}) {
  const ctx = await browser.newContext({
    viewport: viewport || { width: 1280, height: 800 },
    userAgent: electron ? "Mozilla/5.0 Electron/30 Chrome/124" : undefined,
    serviceWorkers: "block",
  });
  const page = await ctx.newPage();
  const navigations = [];
  page.on("dialog", (d) => { page.__dialogs.push(d.message()); d.dismiss().catch(() => {}); });
  page.__dialogs = [];
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === "esm.sh") return route.fulfill({ status: 200, contentType: "text/javascript", body: SUPABASE_MOCK });
    if (url.hostname === "127.0.0.1") {
      if (/\/(utilities-hub\/index\.html|index\.html)$/.test(url.pathname) && route.request().isNavigationRequest() && !url.pathname.startsWith("/shared")) {
        navigations.push(url.pathname);
        return route.fulfill({ status: 200, contentType: "text/html", body: "<html><body>HOME-STUB</body></html>" });
      }
      return route.continue();
    }
    if (/jspdf/.test(url.href)) {
      if (pdf === "abort") return route.abort();
      return route.fulfill({ status: 200, contentType: "text/javascript", body: "window.jspdf={jsPDF:function(){},autoTable:function(){}};" });
    }
    return route.fulfill({ status: 200, contentType: "text/javascript", body: "" });
  });
  await page.addInitScript((src) => { window.__sb = { handler: null }; if (src) window.__sb.handlerSrc = src; }, null);
  if (handler) await page.addInitScript(`window.__sb.handler = (${handler.toString()});`);
  page.__nav = navigations;
  page.__ctx = ctx;
  await page.goto(base + pathname);
  return page;
}
const wipRows = (n, dup = 1) => Array.from({ length: n + dup }, (_, i) => {
  const k = i < n ? i : 0; // trailing `dup` rows duplicate row 0 (dedupe key identical)
  return { id: i + 1, log_date: "2026-12-01", section_id: 1, subsection_id: 1, area_id: 1, item: "Item " + k, batch_number: "B" + k, batch_size: 10, batch_uom: "L", activity: k % 2 ? "Intermediate storage" : "Boiling", started_on: "2026-11-30", due_date: "2026-12-05" };
});
const staffHandler = (extra) => `async (c) => { if (c.rpc === "app_is_external_reviewer") return { data: false, error: null }; ${extra || ""} return window.__sb.wip(c); }`;

for (const mode of [{ name: "PWA", electron: false, dest: "/utilities-hub/index.html" }, { name: "Electron-equivalent", electron: true, dest: "/index.html" }]) {
  test(`${mode.name}: WIP Stock loads after delayed dynamic import, HOME works (normal)`, async () => {
    const page = await open("/shared/wip-stock.html", { electron: mode.electron, handler: (c) => {
      if (c.rpc === "app_is_external_reviewer") return new Promise((r) => setTimeout(() => r({ data: false, error: null }), 900)); // entry resolves AFTER DOMContentLoaded
      return { data: window.__sb.rows, error: null };
    } });
    await page.evaluate((rows) => { window.__sb.rows = rows; }, wipRows(129));
    await page.waitForSelector("#wipTableBody tr", { timeout: 8000 });
    assert.equal((await page.textContent("#rowCount")).trim(), "129 rows");
    await page.click("#homeBtn");
    await page.waitForURL("**" + mode.dest);
    assert.deepEqual(page.__nav, [mode.dest]); // exactly one navigation
    await page.__ctx.close();
  });
}

test("WIP Stock: HOME works while the table query is still pending (slow initialisation)", async () => {
  const page = await open("/shared/wip-stock.html", { handler: (c) => c.rpc ? { data: false, error: null } : new Promise(() => {}) });
  await page.waitForSelector("#wipStatus[data-state=loading]");
  await page.click("#homeBtn");
  await page.waitForURL("**/utilities-hub/index.html");
  await page.__ctx.close();
});

test("WIP Stock: failure shows Retry and blocks export, HOME works, Retry succeeds; empty success is distinct", async () => {
  const page = await open("/shared/wip-stock.html", { handler: (c) => {
    if (c.rpc) return { data: false, error: null };
    window.__sb.n = (window.__sb.n || 0) + 1;
    if (window.__sb.n === 1) return { data: null, error: { message: "boom" } };
    return { data: window.__sb.rows, error: null };
  } });
  await page.evaluate((rows) => { window.__sb.rows = rows; }, wipRows(3, 0));
  await page.waitForSelector("#wipStatus[data-state=failed]");
  assert.match(await page.textContent("#wipStatusMsg"), /Could not load WIP stock/);
  assert.equal(await page.isVisible("#wipRetry"), true);
  assert.equal(await page.locator("#wipTableBody tr").count(), 0);
  await page.click("#downloadCsv");
  await page.waitForFunction(() => true);
  assert.match(page.__dialogs.join("|"), /Export is unavailable/);
  await page.click("#wipRetry");
  await page.waitForSelector("#wipTableBody tr");
  assert.equal((await page.textContent("#rowCount")).trim(), "3 rows");
  assert.equal(await page.isVisible("#wipRetry"), false);
  await page.__ctx.close();

  const empty = await open("/shared/wip-stock.html", { handler: (c) => c.rpc ? { data: false, error: null } : { data: [], error: null } });
  await empty.waitForSelector("#wipStatus[data-state=ready]");
  assert.match(await empty.textContent("#wipStatusMsg"), /zero rows/);
  assert.equal(await empty.isVisible("#wipRetry"), false);
  await empty.__ctx.close();

  const failHome = await open("/shared/wip-stock.html", { handler: (c) => c.rpc ? { data: false, error: null } : { data: null, error: { message: "x" } } });
  await failHome.waitForSelector("#wipStatus[data-state=failed]");
  await failHome.click("#homeBtn");
  await failHome.waitForURL("**/utilities-hub/index.html");
  await failHome.__ctx.close();
});

test("WIP Stock: a delayed older response never overwrites a newer result", async () => {
  const page = await open("/shared/wip-stock.html", { handler: (c) => {
    if (c.rpc) return { data: false, error: null };
    const n = (window.__sb.n = (window.__sb.n || 0) + 1);
    if (n === 1) return { data: window.__sb.rows.slice(0, 2), error: null }; // initial (fast, 2 rows)
    if (n === 2) return new Promise((r) => setTimeout(() => r({ data: window.__sb.rows.slice(0, 7), error: null }), 1200)); // stale & slow
    return { data: window.__sb.rows.slice(0, 4), error: null }; // newest
  } });
  await page.evaluate((rows) => { window.__sb.rows = rows; }, wipRows(10, 0));
  await page.waitForSelector("#wipTableBody tr");
  await page.check("#filterOverdue"); // request 2 (slow)
  await page.uncheck("#filterOverdue"); // request 3 (fast, newest)
  await page.waitForFunction(() => document.getElementById("rowCount").textContent === "4 rows");
  await page.waitForTimeout(1600);
  assert.equal((await page.textContent("#rowCount")).trim(), "4 rows");
  await page.__ctx.close();
});

test("WIP Stock: external reviewer never loads the staff module; access error keeps HOME", async () => {
  const rev = await open("/shared/wip-stock.html", { handler: (c) => {
    window.__sb.tables = (window.__sb.tables || []).concat(c.table || c.rpc);
    if (c.rpc === "app_is_external_reviewer") return { data: true, error: null };
    if (c.rpc === "erp_external_module_workflow") return { data: { note: "n", data: { open_work: [], work_statuses: [] } }, error: null };
    return { data: [], error: null };
  } });
  await rev.waitForSelector("h1");
  assert.ok(!(await rev.evaluate(() => window.__sb.tables)).includes("daily_work_log"), "no staff daily_work_log query for reviewers");
  assert.equal(await rev.locator("#wipTableBody").count(), 0);
  await rev.click("#homeBtn");
  await rev.waitForURL("**/utilities-hub/index.html");
  await rev.__ctx.close();

  const denied = await open("/shared/wip-stock.html", { handler: (c) => c.rpc === "app_is_external_reviewer" ? { data: null, error: { message: "nope" } } : { data: [], error: null } });
  await denied.waitForSelector("text=Access unavailable");
  await denied.click("#homeBtn");
  await denied.waitForURL("**/utilities-hub/index.html");
  await denied.__ctx.close();
});

test("Mobile (390px) HOME stays visible, ≥44px tap target, keyboard activation works", async () => {
  const page = await open("/shared/wip-stock.html", { viewport: { width: 390, height: 800 }, handler: (c) => c.rpc ? { data: false, error: null } : { data: [], error: null } });
  await page.waitForSelector("#wipStatus[data-state=ready]");
  const box = await page.locator("#homeBtn").boundingBox();
  assert.ok(box && box.width >= 44 && box.height >= 44, JSON.stringify(box));
  await page.focus("#homeBtn");
  await page.keyboard.press("Enter");
  await page.waitForURL("**/utilities-hub/index.html");
  await page.__ctx.close();
});

test("Stock Checker: HOME works immediately and with failed PDF dependency; PDF export can be retried", async () => {
  const page = await open("/shared/stock-checker.html", { handler: (c) => c.rpc ? { data: false, error: null } : { data: [], error: null, count: 0 }, pdf: "abort" });
  await page.waitForSelector("#homeBtn .home-label", { state: "attached" });
  assert.equal(await page.getAttribute("#homeBtn", "aria-label"), "HOME");
  const attempts = [];
  page.on("request", (r) => { if (/libs\/jspdf\.umd|jspdf@2\.5\.1\/\+esm/.test(r.url())) attempts.push(r.url()); });
  // Coverage PDF export: PDF engine is loaded lazily here, never during init.
  await page.evaluate(() => document.getElementById("sc-export-godowns").click());
  await page.waitForFunction(() => /PDF engine could not be loaded/.test(document.getElementById("sc-msg")?.textContent || ""), null, { timeout: 15000 });
  const first = attempts.length;
  assert.ok(first > 0, "export click attempted to load the PDF engine");
  await page.evaluate(() => document.getElementById("sc-export-godowns").click());
  for (let i = 0; i < 100 && attempts.length <= first; i++) await page.waitForTimeout(100);
  assert.ok(attempts.length > first, "second export click retries the PDF load (failed promise is not cached)");
  await page.click("#homeBtn");
  await page.waitForURL("**/utilities-hub/index.html");
  assert.equal(page.__nav.length, 1);
  await page.__ctx.close();
});

test("A registered HOME guard that throws is not bypassed (stays on the page); a declining guard also stays", async () => {
  const page = await open("/shared/wip-stock.html", { handler: (c) => c.rpc ? { data: false, error: null } : { data: [], error: null } });
  await page.waitForSelector("#wipStatus[data-state=ready]");
  await page.evaluate(async () => { const m = await import("/shared/js/sasv-home-nav.js"); m.registerHomeHandler(() => { throw new Error("guard exploded"); }); });
  await page.click("#homeBtn");
  await page.waitForTimeout(900);
  assert.deepEqual(page.__nav, [], "no navigation when the guard throws");
  await page.evaluate(async () => { const m = await import("/shared/js/sasv-home-nav.js"); m.registerHomeHandler(() => m.goHomeNow()); });
  await page.waitForTimeout(700);
  await page.click("#homeBtn");
  await page.waitForURL("**/utilities-hub/index.html");
  await page.__ctx.close();
});
