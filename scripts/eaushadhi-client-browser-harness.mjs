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
      // Test hooks: a pending token lookup (window.__getSessionHook) and the signed-in user (window.__sessionUser).
      getSession: async () => { if (window.__getSessionHook) await window.__getSessionHook(); return { data: { session: { user: { id: window.__sessionUser || "00000000-0000-4000-8000-000000000001" }, access_token: "mock-token" } }, error: null }; },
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

export async function launchHarness({ viewport = { width: 1440, height: 900 }, deviceScaleFactor = 1, reducedMotion = false, hasTouch = false, ...mockOptions } = {}) {
  const require = createRequire(import.meta.url);
  const { chromium } = require("playwright");
  const { server, origin } = await startStaticServer();
  const browser = await chromium.launch({ executablePath: BROWSER, args: ["--no-sandbox"] });
  const context = await browser.newContext({ viewport, deviceScaleFactor, hasTouch, isMobile: false, reducedMotion: reducedMotion ? "reduce" : "no-preference" });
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
  // Mock of the canonical server document model (mapping + asset + audit). The readiness RPC reports it as the deployed
  // server does: the state in attachment_status.shelf_life_support_document and identity/provenance in
  // attachment_status.supporting_document_detail (full product readiness only). Inventory carries the state, never the detail.
  const docs = new Map(); // productId -> { state, current, history }
  const detailOverrides = new Map(); // productId -> (readiness) => readiness, applied last (tests inject malformed/unavailable detail)
  const registrations = new Map(); // idempotency key -> response
  let assetSeq = 5000;
  const seedCurrent = (over = {}) => F.supportCurrent({ asset_id: ++assetSeq, ...over });
  const supportState = {
    set(pid, st) {
      if (st === "MISSING" || st === "NOT_REQUIRED") { docs.delete(pid); return; }
      const d = docs.get(pid) || { state: st, current: seedCurrent(), history: [] };
      d.state = st;
      if (st === "VERIFIED" && !d.current.verified_at) Object.assign(d.current, { verified_at: "2026-12-21T09:30:00+00:00", verified_by_user_id: F.ACTOR, verified_sha256: d.current.claimed_sha256, verified_size_bytes: d.current.file_size_bytes });
      docs.set(pid, d);
    },
    get: (pid) => docs.get(pid)?.state,
  };
  const withState = (r, st) => ({ ...r, attachment_status: { ...r.attachment_status, shelf_life_support_document: st, shelf_life_support_document_integrity: st } });
  const overlay = (r) => {
    const d = docs.get(r.product_id);
    return d ? withState(r, d.state) : r;
  };
  const readiness = (pid) => {
    const r0 = readinessById.get(pid) || F.item(pid);
    const d = docs.get(pid);
    const code = r0.attachment_status.shelf_life_support_document;
    const detail = d
      ? F.supportDetail({ current: { ...d.current }, history: d.history.slice(0, 20) })
      : code === "NOT_REQUIRED" ? F.supportDetail({ applies: false }) : code === "MISSING" ? F.supportDetail({}) : F.supportDetail({ available: false, unavailable_reason: "ASSET_UNAVAILABLE" });
    let r = F.readinessWithDetail(overlay(r0), detail);
    const o = detailOverrides.get(pid);
    if (o) r = o(r);
    return r;
  };
  const base = {
    get_user_permissions: () => [{ target: "module:e-aushadhi-automation", can_view: true, can_edit: canEdit }],
    rpc_eaushadhi_my_roles_v1: () => [{ user_id: F.ACTOR, ...roles }],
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
    rpc_eaushadhi_product_readiness_v1: (args) => readiness(args.p_product_id),
    rpc_eaushadhi_error_classify_v1: (args) => (/^STALE_ROW_VERSION/.test(String(args.p_message || "")) ? { class: "STALE_ROW_VERSION", retryable: false } : { class: "UNCLASSIFIED", retryable: false }),
    rpc_eaushadhi_prepare_stage_rows_v1: (args) => F.prepareResponse({ ids: [...new Set(args.p_product_ids)].sort((a, b) => a - b), key: args.p_idempotency_key }),
    rpc_eaushadhi_register_supporting_document_v1: (args) => {
      const pid = args.p_product_id;
      if (registrations.has(args.p_idempotency_key)) return { ...registrations.get(args.p_idempotency_key), replayed: true, audit_event_id: null };
      const d = docs.get(pid);
      if ((args.p_expected_current_asset_id ?? null) !== (d ? d.current.asset_id : null)) throw Object.assign(new Error("STALE_ROW_VERSION: the current supporting document changed; reload and retry"), { code: "P0001" });
      const cur = seedCurrent({ original_file_name: args.p_original_file_name, file_size_bytes: args.p_file_size_bytes, claimed_sha256: args.p_content_sha256, registered_at: "2026-12-22T05:00:00+00:00" });
      const history = d ? [F.supportHistory({ asset_id: d.current.asset_id, original_file_name: d.current.original_file_name, registered_at: d.current.registered_at, superseded_at: cur.registered_at, last_state: d.state === "VERIFIED" ? "VERIFIED" : d.state === "BYTES_MISMATCH" ? "BYTES_MISMATCH" : "REGISTERED_UNVERIFIED" }), ...d.history] : [];
      docs.set(pid, { state: "REGISTERED_UNVERIFIED", current: cur, history });
      const out = F.registerResponse({ productId: pid, assetId: cur.asset_id });
      registrations.set(args.p_idempotency_key, out);
      return out;
    },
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
      const d = docs.get(sent.product_id);
      let out;
      if (h) out = await h(sent);
      else if (!d || d.current.asset_id !== sent.asset_id) out = { status: 404, body: { ok: false, code: "SUPPORT_DOCUMENT_NOT_CURRENT" } };
      else { supportState.set(sent.product_id, "VERIFIED"); Object.assign(d.current, { verified_at: "2026-12-22T05:30:00+00:00", verified_by_user_id: F.ACTOR, verified_sha256: d.current.claimed_sha256, verified_size_bytes: d.current.file_size_bytes }); out = { status: 200, body: { ok: true, integrity_status: "VERIFIED_BYTES" } }; }
      return route.fulfill({ status: out.status, contentType: "application/json", body: JSON.stringify(out.body), headers: { "access-control-allow-origin": origin, "access-control-allow-headers": "*" } });
    }
    blocked.push(route.request().url());
    return route.abort();
  });
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
  page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${e.message}`));
  return { calls, blocked, consoleErrors, catalog, table, supportState, docs, detailOverrides, readiness };
}
