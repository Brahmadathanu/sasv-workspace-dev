// Browser harness for the Fill Planner. MOCKED: the Supabase client is replaced by a stub, so nothing here touches a hosted project.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { forecastMonth } from "../../public/shared/js/fill-planner-core.js";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../public");
const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/json" };

export function startServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const u = new URL(req.url, "http://x");
      let p = path.normalize(path.join(ROOT, decodeURIComponent(u.pathname)));
      if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) {
        res.writeHead(404).end("not found");
        return;
      }
      res.writeHead(200, { "content-type": MIME[path.extname(p)] || "application/octet-stream", "cache-control": "no-store" });
      fs.createReadStream(p).pipe(res);
    });
    srv.listen(0, "127.0.0.1", () => resolve({ srv, base: `http://127.0.0.1:${srv.address().port}` }));
  });
}

// Replaces https://esm.sh/@supabase/supabase-js@2. Configuration lives in window.__fp (set by an init script).
export const SUPABASE_STUB = `
export function createClient() {
  const m = window.__fp;
  const chain = (table) => {
    const q = { filters: {} };
    const api = {
      select() { return api; }, order() { return api; }, limit() { return api; }, in() { return api; },
      eq(k, v) { q.filters[k] = v; return api; },
      then(res, rej) {
        m.calls.push({ type: "from", table, filters: { ...q.filters } });
        return Promise.resolve().then(() => {
          if (m.tableError && m.tableError[table]) return { data: null, error: m.tableError[table] };
          let data = m.tables[table] || [];
          data = data.filter((r) => Object.entries(q.filters).every(([k, v]) => String(r[k]) === String(v)));
          return { data, error: null };
        }).then(res, rej);
      },
    };
    return api;
  };
  return {
    auth: {
      async getSession() { return { data: { session: m.session } }; },
      onAuthStateChange(cb) { m.authCb = cb; return { data: { subscription: { unsubscribe() {} } } }; },
    },
    from: (t) => chain(t),
    schema() { return this; },
    rpc(name, args) {
      m.calls.push({ type: "rpc", name, args: JSON.parse(JSON.stringify(args ?? {})) });
      const b = {
        sig: null,
        abortSignal(s) { b.sig = s; return b; },
        then(res, rej) {
          return Promise.resolve().then(async () => {
            const h = m.rpc[name];
            if (!h) return { data: null, error: { code: "PGRST202", message: "no handler " + name } };
            try { return await h(args, b.sig); } catch (e) { throw e; }
          }).then(res, rej);
        },
      };
      return b;
    },
  };
}
`;

export function initScript(cfg) {
  // runs in the page before any module executes
  return `window.__fp = {
    calls: [], session: ${JSON.stringify(cfg.session)}, tables: ${JSON.stringify(cfg.tables)}, tableError: {}, rpc: {}, authCb: null,
  };
  window.__fp.rpc.app_has_permission = async () => ({ data: ${JSON.stringify(cfg.allowed)}, error: null });
  window.__fp.rpc.get_user_permissions = async () => ({ data: [], error: null });
  window.__fp.setRpc = (name, src) => { window.__fp.rpc[name] = (0, eval)('(' + src + ')'); };
  `;
}

export async function launch() {
  const { chromium } = require("playwright");
  const browser = await chromium.launch();
  const { srv, base } = await startServer();
  return {
    browser, base,
    async close() { await browser.close(); srv.close(); },
    async open(cfg, { width = 1280, height = 900, clock = false } = {}) {
      const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: "block" });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
      await page.route("https://esm.sh/**", (r) => r.fulfill({ contentType: "text/javascript", body: SUPABASE_STUB }));
      await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => (r.request().url().startsWith("https://esm.sh/") ? r.fallback() : r.abort()));
      await page.addInitScript(initScript(cfg));
      if (clock) await page.clock.install();
      await page.goto(base + "/shared/fill-planner.html", { waitUntil: "load" });
      return { page, context, errors };
    },
  };
}

export const SESSION = { user: { id: "user-1", email: "planner@example.test" } };
export const PRODUCTS = [
  { id: 247, item: "Sahacharadi Thailam", uom_base: "kg", status: "Active", is_traded_product: false },
  { id: 115, item: "Ashta Choornam", uom_base: "kg", status: "Active", is_traded_product: false },
  { id: 900, item: "Single <img src=x onerror=window.__xss=1> Pack", uom_base: "L", status: "Active", is_traded_product: false },
  { id: 1360, item: "Traded Test Honey", uom_base: "kg", status: "Active", is_traded_product: true }, // traded: must never be offered in the picker
];
export const SKU_ROWS = [
  { id: 295, product_id: 247, pack_size: 100, uom: "mL", is_active: true, is_sample: false },
  { id: 296, product_id: 247, pack_size: 200, uom: "mL", is_active: true, is_sample: false },
  { id: 297, product_id: 247, pack_size: 450, uom: "mL", is_active: true, is_sample: false },
  { id: 298, product_id: 247, pack_size: 10, uom: "mL", is_active: true, is_sample: true }, // sample: must never be offered
  { id: 298001, product_id: 247, pack_size: 50, uom: "mL", is_active: false, is_sample: false }, // inactive: must never be offered
  { id: 299, product_id: 247, pack_size: 5000, uom: "mL", is_active: true, is_sample: false },
  { id: 700, product_id: 115, pack_size: 100, uom: "g", is_active: true, is_sample: false },
  { id: 701, product_id: 115, pack_size: 500, uom: "g", is_active: true, is_sample: false },
  { id: 901, product_id: 900, pack_size: 1, uom: "L", is_active: true, is_sample: false },
  { id: 13601, product_id: 1360, pack_size: 250, uom: "g", is_active: true, is_sample: false },
];
export const MRP_ROWS = [
  { sku_id: 295, mrp_ik: 100, mrp_ok: 110 },
  { sku_id: 297, mrp_ik: 410, mrp_ok: 420 },
];
export const GODOWNS = [
  { id: 1, code: "HO_IK" },
  { id: 2, code: "HO_OK" },
  { id: 3, code: "KKD" },
];
const TODAY = new Date().toISOString().slice(0, 10);
export const STOCK_ROWS = [
  { sku_id: 295, godown_id: 1, qty_units: "1021", as_of_date: TODAY },
  { sku_id: 295, godown_id: 3, qty_units: "40", as_of_date: TODAY },
  { sku_id: 295, godown_id: 2, qty_units: "175", as_of_date: TODAY },
  { sku_id: 296, godown_id: 1, qty_units: "2268", as_of_date: TODAY },
  { sku_id: 296, godown_id: 2, qty_units: "816", as_of_date: TODAY },
];
const MONTH = forecastMonth();
export const FORECAST_ROWS = [
  { sku_id: 295, godown_id: 1, month_start: MONTH, demand_effective: "190" },
  { sku_id: 295, godown_id: 3, month_start: MONTH, demand_effective: "34" },
  { sku_id: 295, godown_id: 2, month_start: MONTH, demand_effective: "54" },
  { sku_id: 296, godown_id: 1, month_start: MONTH, demand_effective: "300" },
  { sku_id: 296, godown_id: 2, month_start: MONTH, demand_effective: "143" },
  { sku_id: 297, godown_id: 1, month_start: MONTH, demand_effective: "100" },
  { sku_id: 297, godown_id: 2, month_start: MONTH, demand_effective: "54" },
  { sku_id: 295, godown_id: 1, month_start: "2020-01-01", demand_effective: "9999" }, // another month: must be ignored
];
export const baseCfg = (over = {}) => ({
  session: SESSION, allowed: true,
  tables: { products: PRODUCTS, product_skus: SKU_ROWS, v_sku_mrp_current: MRP_ROWS, godowns: GODOWNS, v_sku_stock_current: STOCK_ROWS, v_forecast_baseline_effective: FORECAST_ROWS },
  ...over,
});
