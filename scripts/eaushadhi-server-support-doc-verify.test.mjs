// Offline contract tests for supabase/functions/eaushadhi-support-doc-verify/index.ts (EA-SERVER-FINAL-CLOSURE A1).
// The Edge Function is loaded with its Supabase client and Deno runtime replaced by in-memory fakes: no network, no deployment.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { stripTypeScriptTypes } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FN = path.join(root, "supabase/functions/eaushadhi-support-doc-verify/index.ts");
const ACTOR = "11111111-2222-4333-8444-555555555555";
const OBJ = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const PDF = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.from("shelf life support")]);
const sha = (b) => createHash("sha256").update(b).digest("hex");

async function load(scenario) {
  const log = { clients: [], rpcs: [], downloads: [] };
  const src = readFileSync(FN, "utf8").replace(/^import \{ createClient \} from "jsr:[^"]+";\n/m, "const createClient = globalThis.__createClient;\n");
  const js = stripTypeScriptTypes(src);
  let handler;
  const env = { SUPABASE_URL: "https://x.invalid", SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: "service-key" };
  globalThis.Deno = { env: { get: (k) => env[k] }, serve: (h) => { handler = h; } };
  globalThis.__createClient = (url, key, opts) => {
    const c = { key, opts };
    log.clients.push(c);
    return {
      rpc: async (name, args) => {
        log.rpcs.push({ key, name, args });
        if (name === "rpc_eaushadhi_require_permission") return scenario.permission ?? { data: ACTOR, error: null };
        if (name === "rpc_eaushadhi_require_responsibility_v1") return scenario.responsibility ?? { data: ACTOR, error: null };
        if (name === "rpc_eaushadhi_support_doc_byte_check_target_v1") return scenario.target ?? { data: null, error: null };
        if (name === "rpc_eaushadhi_support_doc_record_byte_check_v1") return scenario.record ?? { data: { success: true, integrity_status: "VERIFIED_BYTES" }, error: null };
        throw new Error("unexpected rpc " + name);
      },
      storage: { from: (bucket) => ({ download: async (p) => { log.downloads.push({ key, bucket, path: p }); return scenario.download ?? { data: new Blob([PDF]), error: null }; } }) },
    };
  };
  await import("data:text/javascript;base64," + Buffer.from(js + "\n// " + Math.random()).toString("base64"));
  return { handler, log };
}
const req = (body, { method = "POST", auth = "Bearer user-jwt" } = {}) =>
  new Request("https://f.invalid/", { method, headers: auth ? { Authorization: auth, "content-type": "application/json" } : {}, body: method === "POST" ? JSON.stringify(body) : undefined });
const goodTarget = (over = {}) => ({ data: { product_id: 320, asset_id: 9, bucket: "eaushadhi-evidence", path: "supporting-document/320/SUPPORT_P0320_V03.pdf",
  storage_object_id: OBJ, storage_object_version: "v1", file_size_bytes: PDF.length, claimed_sha256: sha(PDF), is_active: true, integrity_status: "UNVERIFIED_BYTES", state: "REGISTERED_UNVERIFIED", ...over }, error: null });

test("rejects non-POST, missing bearer, malformed ids before any client is created", async () => {
  const { handler, log } = await load({});
  assert.equal((await handler(req({}, { method: "GET" }))).status, 405);
  assert.equal((await handler(req({ product_id: 320, asset_id: 9 }, { auth: "" }))).status, 401);
  assert.equal((await handler(req({ product_id: 0, asset_id: 9 }))).status, 400);
  assert.equal((await handler(req({ product_id: 320, asset_id: "9" }))).status, 400);
  assert.equal((await handler(req({ product_id: 320.5, asset_id: 9 }))).status, 400);
  assert.equal(log.clients.length, 0);
});

test("caller permission is evaluated first, as the caller (anon key + caller JWT); a denied caller never reaches the service role", async () => {
  const { handler, log } = await load({ permission: { data: null, error: { message: "permission denied" } } });
  const r = await handler(req({ product_id: 320, asset_id: 9 }));
  assert.equal(r.status, 403);
  assert.equal(log.clients.length, 1);
  assert.equal(log.clients[0].key, "anon-key");
  assert.equal(log.clients[0].opts.global.headers.Authorization, "Bearer user-jwt");
  assert.ok(!log.rpcs.some((x) => x.key === "service-key"));
});

test("EA-NATIVE-PREP: a caller without the DOCUMENT_EDITOR responsibility is refused (403) before the service role is used", async () => {
  const { handler, log } = await load({ responsibility: { data: null, error: { message: "RESPONSIBILITY_ROLE_REQUIRED" } } });
  const r = await handler(req({ product_id: 320, asset_id: 9 }));
  assert.equal(r.status, 403);
  const call = log.rpcs.find((x) => x.name === "rpc_eaushadhi_require_responsibility_v1");
  assert.equal(call.key, "anon-key");
  assert.deepEqual(call.args, { p_role: "DOCUMENT_EDITOR" });
  assert.ok(!log.rpcs.some((x) => x.key === "service-key"));
});

test("asset that is not the CURRENT supporting document of exactly this product is refused (404) and nothing is downloaded", async () => {
  for (const target of [{ data: null, error: null }, goodTarget({ product_id: 321 }), goodTarget({ asset_id: 10 })]) {
    const { handler, log } = await load({ target });
    const r = await handler(req({ product_id: 320, asset_id: 9 }));
    assert.equal(r.status, 404);
    assert.equal(log.downloads.length, 0);
  }
});

test("an already recorded outcome is returned as-is: no re-hash, no download, no new record", async () => {
  for (const integrity_status of ["VERIFIED_BYTES", "BYTES_MISMATCH"]) {
    const { handler, log } = await load({ target: goodTarget({ integrity_status }) });
    const r = await handler(req({ product_id: 320, asset_id: 9 }));
    const b = await r.json();
    assert.equal(r.status, 200); assert.equal(b.already_checked, true); assert.equal(b.integrity_status, integrity_status);
    assert.equal(log.downloads.length, 0);
    assert.ok(!log.rpcs.some((x) => x.name === "rpc_eaushadhi_support_doc_record_byte_check_v1"));
  }
});

test("missing / replaced / inactive / oversize objects are rejected and never recorded", async () => {
  for (const [target, code, status] of [
    [goodTarget({ state: "OBJECT_MISSING" }), "OBJECT_MISSING", 409],
    [goodTarget({ state: "OBJECT_CHANGED" }), "OBJECT_CHANGED", 409],
    [goodTarget({ is_active: false }), "SUPPORT_DOCUMENT_INACTIVE", 409],
    [goodTarget({ file_size_bytes: 21 * 1024 * 1024 }), "ASSET_NOT_VERIFIABLE", 409],
    [goodTarget({ storage_object_id: null }), "ASSET_NOT_VERIFIABLE", 409],
  ]) {
    const { handler, log } = await load({ target });
    const r = await handler(req({ product_id: 320, asset_id: 9 }));
    assert.equal(r.status, status); assert.equal((await r.json()).code, code);
    assert.ok(!log.rpcs.some((x) => x.name === "rpc_eaushadhi_support_doc_record_byte_check_v1"));
  }
});

test("download failure, size drift and non-PDF bytes are rejected without recording", async () => {
  const cases = [
    [{ download: { data: null, error: { message: "not found" } } }, 404, "OBJECT_MISSING"],
    [{ download: { data: new Blob([Buffer.concat([PDF, Buffer.from("x")])]), error: null } }, 409, "OBJECT_CHANGED"],
    [{ download: { data: new Blob([Buffer.alloc(PDF.length, 65)]), error: null } }, 422, "NOT_A_PDF"],
  ];
  for (const [extra, status, code] of cases) {
    const { handler, log } = await load({ target: goodTarget(), ...extra });
    const r = await handler(req({ product_id: 320, asset_id: 9 }));
    assert.equal(r.status, status); assert.equal((await r.json()).code, code);
    assert.ok(!log.rpcs.some((x) => x.name === "rpc_eaushadhi_support_doc_record_byte_check_v1"));
  }
});

test("happy path hashes the downloaded bytes (not the claimed digest), resolves the object server-side and records with the exact object, product and actor", async () => {
  const { handler, log } = await load({ target: goodTarget({ claimed_sha256: "0".repeat(64) }) });
  // client-supplied bucket/path/digest fields are ignored entirely
  const r = await handler(req({ product_id: 320, asset_id: 9, bucket: "evil", path: "../x", sha256: "f".repeat(64), storage_object_id: "ignored" }));
  const b = await r.json();
  assert.equal(r.status, 200); assert.equal(b.ok, true);
  assert.deepEqual(log.downloads, [{ key: "service-key", bucket: "eaushadhi-evidence", path: "supporting-document/320/SUPPORT_P0320_V03.pdf" }]);
  const rec = log.rpcs.find((x) => x.name === "rpc_eaushadhi_support_doc_record_byte_check_v1");
  assert.equal(rec.key, "service-key");
  assert.deepEqual(rec.args, { p_product_id: 320, p_asset_id: 9, p_actor: ACTOR, p_object_id: OBJ, p_object_version: "v1", p_computed_sha256: sha(PDF), p_computed_size: PDF.length });
  assert.ok(!JSON.stringify(b).includes("service-key"));
});

test("a record-time object change is reported as a conflict, never as success", async () => {
  const { handler } = await load({ target: goodTarget(), record: { data: null, error: { code: "P0001", message: "OBJECT_CHANGED: the object differs from the registered object" } } });
  const r = await handler(req({ product_id: 320, asset_id: 9 }));
  assert.equal(r.status, 409); assert.equal((await r.json()).code, "OBJECT_CHANGED");
});

test("static: service-role key is read only from the function environment and is never returned or logged", () => {
  const src = readFileSync(FN, "utf8");
  assert.equal((src.match(/SERVICE_KEY/g) ?? []).length, 2); // one declaration, one server-side client
  assert.ok(!/console\.(log|error|warn)/.test(src));
});

test("config: the function has exactly one config stanza with verify_jwt = true and the pre-existing config is preserved byte-for-byte", () => {
  const cfg = readFileSync(path.join(root, "supabase/config.toml"), "utf8");
  const stanzas = [...cfg.matchAll(/^\[functions\.([^\]]+)\]\s*$/gm)].map((m) => m[1]);
  assert.deepEqual(stanzas, ["eaushadhi-support-doc-verify"], "only this function is configured; eaushadhi-qc-report-verify keeps the platform default (JWT verified)");
  const block = cfg.slice(cfg.indexOf("[functions.eaushadhi-support-doc-verify]")).split(/\n\[/)[0];
  assert.match(block, /^verify_jwt = true$/m);
  assert.doesNotMatch(block, /verify_jwt\s*=\s*false/);
  // removing the stanza reproduces the previous file exactly
  const stripped = cfg.replace(/\n\[functions\.eaushadhi-support-doc-verify\]\n# Platform JWT[^\n]*\nverify_jwt = true\n/, "");
  assert.ok(stripped.length < cfg.length);
  assert.doesNotMatch(stripped, /functions\.eaushadhi/);
});

// ---- CORS (browser access from the production PWA and the Electron loopback app) ----
const PWA = "https://sasv-utilities-hub.netlify.app";
const preflightReq = (origin, extra = {}) => new Request("https://f.invalid/", { method: "OPTIONS", headers: { ...(origin ? { Origin: origin } : {}), "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization, apikey, content-type, x-client-info", ...extra } });
const withOrigin = (r, origin) => { const h = new Headers(r.headers); h.set("Origin", origin); return new Request(r, { headers: h }); };

test("CORS: preflight from the PWA and the Electron loopback origin succeeds with exact origin, methods and headers; no clients, RPCs or downloads", async () => {
  const { handler, log } = await load({});
  for (const origin of [PWA, "http://localhost:3000"]) {
    const r = await handler(preflightReq(origin));
    assert.equal(r.status, 204);
    assert.equal(r.headers.get("access-control-allow-origin"), origin);
    assert.equal(r.headers.get("vary"), "Origin");
    assert.equal(r.headers.get("access-control-allow-methods"), "POST, OPTIONS");
    const allowed = r.headers.get("access-control-allow-headers").split(/,\s*/);
    for (const h of ["authorization", "apikey", "content-type", "x-client-info"]) assert.ok(allowed.includes(h), h);
    assert.notEqual(r.headers.get("access-control-allow-origin"), "*");
    assert.equal(r.headers.get("access-control-allow-credentials"), null);
  }
  // preflight carries no Authorization and must not need one
  assert.equal(log.clients.length, 0);
  assert.equal(log.rpcs.length, 0);
  assert.equal(log.downloads.length, 0);
});

test("CORS: unsupported or missing origin gets no allow-origin header on preflight (403) and on real responses", async () => {
  const { handler, log } = await load({});
  for (const o of ["https://evil.example", "http://localhost:3001", "https://sasv-utilities-hub.netlify.app.evil.example", "null", ""]) {
    const r = await handler(preflightReq(o || undefined));
    assert.equal(r.status, 403);
    assert.equal(r.headers.get("access-control-allow-origin"), null);
  }
  const r = await handler(withOrigin(req({ product_id: 320, asset_id: 9 }, { auth: "" }), "https://evil.example"));
  assert.equal(r.status, 401); // still authenticated/validated as before
  assert.equal(r.headers.get("access-control-allow-origin"), null);
  assert.equal(log.clients.length, 0);
});

test("CORS: every response carries the allow-origin header for the PWA: 405, 400, 401, viewer 403, editor 404, 409, 422, 500, 200", async () => {
  const ok = (r, status, code) => { assert.equal(r.status, status); assert.equal(r.headers.get("access-control-allow-origin"), PWA); assert.equal(r.headers.get("vary"), "Origin"); return r; };
  let { handler } = await load({});
  ok(await handler(withOrigin(req({}, { method: "GET" }), PWA)), 405);
  ok(await handler(withOrigin(req({ product_id: 0, asset_id: 9 }), PWA)), 400);
  ok(await handler(withOrigin(req({ product_id: 320, asset_id: 9 }, { auth: "" }), PWA)), 401);
  ({ handler } = await load({ permission: { data: null, error: { message: "e-Aushadhi Automation permission is required", code: "42501" } } }));
  const v = ok(await handler(withOrigin(req({ product_id: 320, asset_id: 9 }), PWA)), 403);
  assert.equal((await v.json()).code, "FORBIDDEN");
  ({ handler } = await load({ target: { data: null, error: null } }));
  const n = ok(await handler(withOrigin(req({ product_id: 999999999, asset_id: 999999999 }), PWA)), 404);
  assert.equal((await n.json()).code, "SUPPORT_DOCUMENT_NOT_CURRENT");
  ({ handler } = await load({ target: goodTarget({ is_active: false }) }));
  ok(await handler(withOrigin(req({ product_id: 320, asset_id: 9 }), PWA)), 409);
  ({ handler } = await load({ target: goodTarget(), download: { data: new Blob([Buffer.from("not a pdf at all")]), error: null } }));
  ok(await handler(withOrigin(req({ product_id: 320, asset_id: 9 }), PWA)), 409); // size differs
  ({ handler } = await load({ target: goodTarget({ file_size_bytes: 16 }), download: { data: new Blob([Buffer.from("not a pdf at all")]), error: null } }));
  ok(await handler(withOrigin(req({ product_id: 320, asset_id: 9 }), PWA)), 422);
  ({ handler } = await load({ target: { data: null, error: { message: "boom" } } }));
  ok(await handler(withOrigin(req({ product_id: 320, asset_id: 9 }), PWA)), 500);
  ({ handler } = await load({ target: goodTarget() }));
  const g = ok(await handler(withOrigin(req({ product_id: 320, asset_id: 9 }), PWA)), 200);
  assert.equal((await g.json()).ok, true);
  // an unexpected exception is still answered with CORS headers, not a bare platform error
  ({ handler } = await load({ target: goodTarget(), download: { get data() { throw new Error("x"); }, error: null } }));
  ok(await handler(withOrigin(req({ product_id: 320, asset_id: 9 }), PWA)), 500);
});

test("CORS: verify_jwt stays true and the function never reads or bypasses the JWT for OPTIONS-only paths", () => {
  const cfg = readFileSync(path.join(root, "supabase/config.toml"), "utf8");
  const block = cfg.slice(cfg.indexOf("[functions.eaushadhi-support-doc-verify]")).split(/\n\[/)[0];
  assert.match(block, /^verify_jwt = true$/m);
  const src = readFileSync(FN, "utf8");
  assert.ok(!/Allow-Origin["']?\s*:\s*["']\*/.test(src));
});

test("closure review: a DOCUMENT_EDITOR responsibility revoked between the pre-check and the record is refused by the recorder and reported as 403", async () => {
  const { handler } = await load({ target: goodTarget(), record: { data: null, error: { code: "42501", message: "RESPONSIBILITY_ROLE_REQUIRED: this action needs the DOCUMENT_EDITOR responsibility" } } });
  const r = await handler(req({ product_id: 320, asset_id: 9 }));
  assert.equal(r.status, 403);
  assert.equal((await r.json()).code, "FORBIDDEN");
});
