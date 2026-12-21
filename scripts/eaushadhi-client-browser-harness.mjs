/**
 * Mocked-network browser harness for the e-Aushadhi client acceptance tests.
 * - Serves ./public from a throwaway localhost server (no production origin is contacted).
 * - Replaces the esm.sh supabase client with an in-page stub whose rpc()/storage are answered from Node handlers.
 * - Fails closed: any request to a host other than the local server is aborted and recorded.
 * No signed-in session, no production data, no portal action. Edge verification is answered locally by page.route.
 */
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import * as F from "./eaushadhi-client-fixtures.mjs";

const here = dirname(fileURLToPath(import.meta.url));
// EAUSHADHI_PUBLIC_DIR lets the same acceptance scripts run against another checkout (for example the review baseline).
export const publicDir = process.env.EAUSHADHI_PUBLIC_DIR || join(here, "..", "public");
export const BROWSER = process.env.EAUSHADHI_BROWSER_PATH || process.env.UX10_BROWSER_PATH || "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome";
const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".png": "image/png", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };

export function startStaticServer() {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url, "http://x");
      let file = normalize(join(publicDir, decodeURIComponent(url.pathname)));
      if (!file.startsWith(publicDir)) { res.writeHead(403).end(); return; }
      if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
      if (!existsSync(file) && existsSync(`${file}.html`)) file = `${file}.html`;
      if (!existsSync(file)) { res.writeHead(404).end("not found"); return; }
      res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream", "cache-control": "no-store" });
      createReadStream(file).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => resolve({ server, origin: `http://127.0.0.1:${server.address().port}` }));
  });
}

const STUB = `
export const createClient = (url, key) => {
  const call = (name, args, signal) => {
    if (signal && signal.aborted) return Promise.reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
    return window.__rpc(name, args === undefined ? null : JSON.parse(JSON.stringify(args))).then((r) => {
      if (signal && signal.aborted) throw Object.assign(new Error("aborted"), { name: "AbortError" });
      return r;
    });
  };
  const builder = (name, args, signal) => ({
    then: (a, b) => call(name, args, signal).then(a, b),
    abortSignal: (s) => builder(name, args, s),
  });
  const client = {
    supabaseUrl: url,
    supabaseKey: key,
    auth: {
      getSession: async () => ({ data: { session: { user: { id: "00000000-0000-4000-8000-000000000001" }, access_token: "mock-token" } }, error: null }),
      onAuthStateChange: (cb) => { (window.__authCbs = window.__authCbs || []).push(cb); return { data: { subscription: { unsubscribe() {} } } }; },
      signOut: async () => ({ error: null }),
    },
    rpc: (name, args) => builder(name, args, null),
    storage: { from: (bucket) => ({
      upload: async (path, file, opts) => window.__upload(bucket, path, { size: file && file.size, type: file && file.type }, opts || {}),
      remove: async (paths) => { window.__rpc("storage.remove", { bucket, paths }); return { data: [], error: null }; },
      createSignedUrl: async () => ({ data: { signedUrl: "https://blocked.invalid/x" }, error: null }),
    }) },
    from: () => { throw new Error("direct table access is not permitted in this client"); },
    channel: () => ({ on() { return this; }, subscribe() { return this; } }),
  };
  client.schema = () => client;
  return client;
};
`;

export function makeCatalog() {
  const items = [];
  const statusPlan = [
    ["COMPLETE", "NONE"],
    ["PORTAL_ENTRY_PENDING", "ENTER_PORTAL_PRODUCT_DETAILS"],
    ["PENDING_APPROVAL", "APPROVE_BY_DIFFERENT_APPROVER"],
    ["PENDING_VERIFICATION", "SAVE_FOR_REVIEW"],
    ["MISSING_DATA", "PREPARE_SOURCE_DATA"],
    ["IDENTITY_CONFLICT", "RESOLVE_PRODUCT_IDENTITY"],
  ];
  for (let i = 1; i <= 120; i += 1) {
    const [overall, next] = statusPlan[i % statusPlan.length];
    const long = i === 7 ? " with an exceptionally long registered name for wrapping checks across every viewport size" : "";
    items.push(F.item(i, { canonical_product_name: `Synthetic Product ${i}${long}`, overall_status: overall, next_required_action: next, classification: i % 5 === 0 ? "Proprietary" : "Classical" }));
  }
  items[9] = { ...F.proprietaryMissingSupport(10), canonical_product_name: "Synthetic Proprietary 10" };
  items.push(F.product262());
  return items;
}

export async function launchHarness({ viewport = { width: 1440, height: 900 }, deviceScaleFactor = 1, reducedMotion = false, ...mockOptions } = {}) {
  const require = createRequire(import.meta.url);
  const { chromium } = require("playwright");
  const { server, origin } = await startStaticServer();
  const browser = await chromium.launch({ executablePath: BROWSER, args: ["--no-sandbox"] });
  const context = await browser.newContext({ viewport, deviceScaleFactor, reducedMotion: reducedMotion ? "reduce" : "no-preference" });
  const page = await context.newPage();
  const mocks = await attachMocks(page, origin, mockOptions);
  return {
    ...mocks,
    page,
    origin,
    async open(path = "/shared/e-aushadhi-review-control.html") {
      await page.goto(`${origin}${path}`, { waitUntil: "load" });
      await page.waitForSelector("#programmeView .eap-view", { timeout: 15000 });
    },
    async close() {
      await browser.close();
      server.close();
    },
  };
}

/** Install the supabase stub, RPC handlers, Edge responder and the fail-closed network guard on any Playwright page (Chromium or Electron). */
export async function attachMocks(page, origin, { handlers = {}, roles = { is_verifier: true, is_approver: false, can_edit: true }, canEdit = true } = {}) {
  const calls = [];
  const blocked = [];
  const consoleErrors = [];
  const catalog = makeCatalog();
  const readinessById = new Map(catalog.map((c) => [c.product_id, c]));
  const summaryData = F.summary();
  // Support-document state as the server would report it: registering moves a product to REGISTERED_UNVERIFIED and a
  // successful byte check to VERIFIED. Tests can override either handler to simulate a server that does not confirm.
  const supportState = new Map();
  const overlay = (r) => {
    const st = supportState.get(r.product_id);
    return st ? { ...r, attachment_status: { ...r.attachment_status, shelf_life_support_document: st, shelf_life_support_document_integrity: st } } : r;
  };
  const base = {
    get_user_permissions: () => [{ target: "module:e-aushadhi-automation", can_view: true, can_edit: canEdit }],
    rpc_eaushadhi_my_roles_v1: () => [{ user_id: "u1", ...roles }],
    rpc_eaushadhi_worklist_v1: () => [{ product_id: 262, product_name: "Karpooradi Thailam", queue: "READY", updated_at: "2026-12-20T09:00:00Z" }, { product_id: 3, product_name: "Synthetic Product 3", queue: "READY", updated_at: "2026-12-21T05:30:00Z" }],
    rpc_eaushadhi_product_queue: () => [],
    rpc_eaushadhi_programme_summary_v1: () => summaryData,
    rpc_eaushadhi_product_inventory_v1: (args) => {
      let rows = catalog.slice();
      if (args.p_readiness) rows = rows.filter((r) => (args.p_readiness === "PORTAL_READY" ? r.portal_ready : r.overall_status === args.p_readiness));
      if (args.p_search) rows = rows.filter((r) => r.canonical_product_name.toLowerCase().includes(String(args.p_search).toLowerCase()) || String(r.product_id) === String(args.p_search));
      if (args.p_system) rows = rows.filter((r) => r.system_of_medicine === args.p_system);
      if (args.p_classification) rows = rows.filter((r) => r.classification === args.p_classification);
      if (args.p_licensed_product_id) rows = rows.filter((r) => r.product_id === args.p_licensed_product_id);
      if (args.p_blocker) rows = rows.filter((r) => r.blockers.some((b) => b.code === args.p_blocker));
      const total = rows.length;
      const after = args.p_after_product_id || 0;
      const start = after ? rows.findIndex((r) => r.product_id > after) : args.p_offset || 0;
      const slice = (start < 0 ? [] : rows.slice(start, start + args.p_limit)).map(overlay);
      const next = start >= 0 && start + args.p_limit < rows.length ? slice[slice.length - 1].product_id : null;
      return { ...F.inventoryPage(slice, { total, limit: args.p_limit, offset: after ? 0 : args.p_offset || 0, afterProductId: after || null }), next_cursor: next };
    },
    rpc_eaushadhi_product_readiness_v1: (args) => ({ ...overlay(readinessById.get(args.p_product_id) || F.item(args.p_product_id)), as_of: "2026-12-21T09:00:00+00:00" }),
    rpc_eaushadhi_error_classify_v1: (args) => (/^STALE_ROW_VERSION/.test(String(args.p_message || "")) ? { class: "STALE_ROW_VERSION", retryable: false } : { class: "UNCLASSIFIED", retryable: false }),
    rpc_eaushadhi_prepare_stage_rows_v1: (args) => F.prepareResponse({ ids: [...new Set(args.p_product_ids)].sort((a, b) => a - b), key: args.p_idempotency_key }),
    rpc_eaushadhi_register_supporting_document_v1: (args) => { supportState.set(args.p_product_id, "REGISTERED_UNVERIFIED"); return F.registerResponse({ productId: args.p_product_id }); },
  };
  const table = { ...base, ...handlers };
  await page.exposeFunction("__rpc", async (name, args) => {
    calls.push({ name, args });
    const h = table[name];
    if (!h) return { data: name.startsWith("rpc_") ? [] : [], error: null };
    try {
      return { data: await h(args || {}), error: null };
    } catch (err) {
      return { data: null, error: { message: String(err.message || err), code: err.code || null, details: null, hint: null } };
    }
  });
  await page.exposeFunction("__upload", async (bucket, path, meta, opts) => {
    calls.push({ name: "storage.upload", args: { bucket, path, meta, opts } });
    const h = table["storage.upload"];
    if (h) { try { return { data: await h({ bucket, path, meta, opts }), error: null }; } catch (err) { return { data: null, error: { message: String(err.message), statusCode: err.statusCode || "400" } }; } }
    return { data: { path }, error: null };
  });
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    if (url.hostname === "esm.sh" && url.pathname.includes("supabase-js")) return route.fulfill({ status: 200, contentType: "text/javascript", body: STUB, headers: { "access-control-allow-origin": "*" } });
    if (url.pathname.includes("/functions/v1/eaushadhi-support-doc-verify")) {
      const sent = JSON.parse(route.request().postData() || "{}");
      calls.push({ name: "edge.verify", args: sent, headers: route.request().headers() });
      const h = table["edge.verify"];
      if (!h) supportState.set(sent.product_id, "VERIFIED");
      const out = h ? await h() : { status: 200, body: { ok: true, integrity_status: "VERIFIED_BYTES" } };
      return route.fulfill({ status: out.status, contentType: "application/json", body: JSON.stringify(out.body), headers: { "access-control-allow-origin": origin, "access-control-allow-headers": "*" } });
    }
    blocked.push(route.request().url());
    return route.abort();
  });
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
  page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${e.message}`));
  return { calls, blocked, consoleErrors, catalog, table, supportState };
}
