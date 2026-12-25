// Offline contract tests for supabase/functions/eaushadhi-qc-report-verify/index.ts (closure review, correction 1: verifier responsibility).
// The Edge Function is loaded with its Supabase client and Deno runtime replaced by in-memory fakes: no network, no deployment.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { stripTypeScriptTypes } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FN = path.join(root, "supabase/functions/eaushadhi-qc-report-verify/index.ts");
const ACTOR = "11111111-2222-4333-8444-555555555555";
const RES = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const OBJ = "bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const PDF = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.from("qc test report")]);

async function load(scenario, fnPath = FN) {
  const log = { clients: [], rpcs: [], downloads: [] };
  const src = readFileSync(fnPath, "utf8").replace(/^import \{ createClient \} from "jsr:[^"]+";\n/m, "const createClient = globalThis.__createClient;\n");
  const js = stripTypeScriptTypes(src);
  let handler;
  const env = { SUPABASE_URL: "https://x.invalid", SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: "service-key" };
  globalThis.Deno = { env: { get: (k) => env[k] }, serve: (h) => { handler = h; } };
  globalThis.__createClient = (url, key, opts) => {
    log.clients.push({ key, opts });
    return {
      rpc: async (name, args) => {
        log.rpcs.push({ key, name, args });
        if (name === "rpc_eaushadhi_require_permission") return scenario.permission ?? { data: ACTOR, error: null };
        if (name === "rpc_eaushadhi_require_responsibility_v1") {
          if (scenario.rolesHeld) return scenario.rolesHeld.includes(args.p_role) ? { data: ACTOR, error: null } : { data: null, error: { message: "RESPONSIBILITY_ROLE_REQUIRED" } };
          return scenario.responsibility ?? { data: ACTOR, error: null };
        }
        if (name === "rpc_eaushadhi_qc_report_byte_check_target_v1") return scenario.target ?? { data: null, error: null };
        if (name === "rpc_eaushadhi_qc_report_record_byte_check_v1") return scenario.record ?? { data: { integrity_status: "VERIFIED_BYTES" }, error: null };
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
const goodTarget = (over = {}) => ({ data: { reservation_id: RES, document_kind: "STABILITY_REPORT", product_id: 320, status: "REGISTERED", integrity_status: "UNVERIFIED_BYTES", bucket: "eaushadhi-evidence",
  path: "qc-reports/320/EAUSHADHI_P320_S1_QC_TEST_REPORT_V1.pdf", storage_object_id: OBJ, storage_object_version: "v1", document_asset_id: 5, ...over }, error: null });

test("rejects non-POST, missing bearer, malformed ids before any client is created", async () => {
  const { handler, log } = await load({});
  assert.equal((await handler(req({}, { method: "GET" }))).status, 405);
  assert.equal((await handler(req({ product_id: 320, reservation_id: RES }, { auth: "" }))).status, 401);
  assert.equal((await handler(req({ product_id: 0, reservation_id: RES }))).status, 400);
  assert.equal((await handler(req({ product_id: 320, reservation_id: "nope" }))).status, 400);
  assert.equal(log.clients.length, 0);
});

test("a caller without module edit permission never reaches the service role", async () => {
  const { handler, log } = await load({ permission: { data: null, error: { message: "permission denied" } } });
  assert.equal((await handler(req({ product_id: 320, reservation_id: RES }))).status, 403);
  assert.ok(!log.rpcs.some((x) => x.key === "service-key"));
});

test("closure review: a caller without the QC_EDITOR responsibility is refused (403) before the service role is used", async () => {
  const { handler, log } = await load({ responsibility: { data: null, error: { message: "RESPONSIBILITY_ROLE_REQUIRED" } } });
  assert.equal((await handler(req({ product_id: 320, reservation_id: RES }))).status, 403);
  const calls = log.rpcs.filter((x) => x.name === "rpc_eaushadhi_require_responsibility_v1");
  assert.ok(calls.every((c) => c.key === "anon-key"));
  assert.deepEqual(calls.map((c) => c.args.p_role).sort(), ["DOCUMENT_EDITOR", "QC_EDITOR"]);
  assert.ok(!log.rpcs.some((x) => x.key === "service-key"));
  assert.equal(log.downloads.length, 0);
});

test("the recorder is called only by the service client and carries the caller's actor (so the SQL wrapper can re-check the responsibility)", async () => {
  const { handler, log } = await load({ target: goodTarget() });
  const r = await handler(req({ product_id: 320, reservation_id: RES }));
  assert.equal(r.status, 200);
  const rec = log.rpcs.find((x) => x.name === "rpc_eaushadhi_qc_report_record_byte_check_v1");
  assert.equal(rec.key, "service-key");
  assert.equal(rec.args.p_actor, ACTOR);
  assert.equal(rec.args.p_reservation_id, RES);
  assert.equal(log.rpcs.filter((x) => x.key === "anon-key").map((x) => x.name).join(","), "rpc_eaushadhi_require_permission,rpc_eaushadhi_require_responsibility_v1,rpc_eaushadhi_require_responsibility_v1");
});

test("closure review: a responsibility revoked between the pre-check and the record is refused by the recorder and reported as 403, never as a recorded result", async () => {
  const { handler } = await load({ target: goodTarget(), record: { data: null, error: { code: "42501", message: "RESPONSIBILITY_ROLE_REQUIRED: this action needs the QC_EDITOR responsibility" } } });
  const r = await handler(req({ product_id: 320, reservation_id: RES }));
  assert.equal(r.status, 403);
  assert.equal((await r.json()).code, "FORBIDDEN");
});

test("a reservation of another product, an unregistered reservation and an already recorded outcome behave as before", async () => {
  let { handler, log } = await load({ target: goodTarget({ product_id: 321 }) });
  assert.equal((await handler(req({ product_id: 320, reservation_id: RES }))).status, 404);
  ({ handler, log } = await load({ target: goodTarget({ status: "RESERVED" }) }));
  assert.equal((await handler(req({ product_id: 320, reservation_id: RES }))).status, 409);
  ({ handler, log } = await load({ target: goodTarget({ integrity_status: "VERIFIED_BYTES" }) }));
  const r = await handler(req({ product_id: 320, reservation_id: RES }));
  assert.equal((await r.json()).already_checked, true);
  assert.equal(log.downloads.length, 0);
});

test("an object that changed since registration is reported as OBJECT_CHANGED (409)", async () => {
  const { handler } = await load({ target: goodTarget(), record: { data: null, error: { code: "40001", message: "object version changed since registration" } } });
  const r = await handler(req({ product_id: 320, reservation_id: RES }));
  assert.equal(r.status, 409);
  assert.equal((await r.json()).code, "OBJECT_CHANGED");
});

// EA-CANON Stage 1: one verifier for both governed document kinds; the responsibility follows the kind.
const APPROVED = { document_kind: "APPROVED_PRODUCT_COPY", path: "approved-product-copy/320/EAUSHADHI_P0320_X_APPROVED_PRODUCT_COPY_V01.pdf" };

test("an approved product copy is verified by the same verifier for a DOCUMENT_EDITOR holder", async () => {
  const { handler, log } = await load({ rolesHeld: ["DOCUMENT_EDITOR"], target: goodTarget(APPROVED) });
  const r = await handler(req({ product_id: 320, reservation_id: RES }));
  assert.equal(r.status, 200);
  assert.equal(log.downloads.length, 1);
  assert.equal(log.rpcs.find((x) => x.name === "rpc_eaushadhi_qc_report_record_byte_check_v1").key, "service-key");
});

test("a QC_EDITOR-only holder cannot verify an approved product copy, and a DOCUMENT_EDITOR-only holder cannot verify a stability report (403 before any download)", async () => {
  let { handler, log } = await load({ rolesHeld: ["QC_EDITOR"], target: goodTarget(APPROVED) });
  assert.equal((await handler(req({ product_id: 320, reservation_id: RES }))).status, 403);
  assert.equal(log.downloads.length, 0);
  assert.ok(!log.rpcs.some((x) => x.name === "rpc_eaushadhi_qc_report_record_byte_check_v1"));
  ({ handler, log } = await load({ rolesHeld: ["DOCUMENT_EDITOR"], target: goodTarget() }));
  assert.equal((await handler(req({ product_id: 320, reservation_id: RES }))).status, 403);
  assert.equal(log.downloads.length, 0);
});

test("an unknown document kind is refused (409) and never downloaded", async () => {
  const { handler, log } = await load({ target: goodTarget({ document_kind: "OTHER" }) });
  const r = await handler(req({ product_id: 320, reservation_id: RES }));
  assert.equal(r.status, 409);
  assert.equal((await r.json()).code, "DOCUMENT_KIND_UNSUPPORTED");
  assert.equal(log.downloads.length, 0);
});

test("a holder of neither role is refused before the service role is used", async () => {
  const { handler, log } = await load({ rolesHeld: [], target: goodTarget() });
  assert.equal((await handler(req({ product_id: 320, reservation_id: RES }))).status, 403);
  assert.ok(!log.rpcs.some((x) => x.key === "service-key"));
});

// ---- intermediate SQL/Edge states of the coordinated deployment (see CANONICAL_DOCUMENTS_DEPLOYMENT_PLAN) -------------------------------------
const V3 = path.join(root, "supabase/tests/eaushadhi/fixtures/edge_verifier_v3_deployed_20261225.ts");
const V3_SHA = "2509399bba08f5957e4cc3b954b600c1273f008a187d47e011cb4afb0ff87bbe";   // origin/main source of the Edge version 3 deployed on production
test("the retained copy of the deployed verifier (Edge version 3) is byte-identical to the audited production source", () => {
  assert.equal(createHash("sha256").update(readFileSync(V3, "utf8").replace(/\r\n/g, "\n")).digest("hex"), V3_SHA);
});
test("state S1 (new SQL, old Edge v3): the old verifier reads every field it needs from the new target shape and records through the new recorder", async () => {
  const { handler, log } = await load({ target: goodTarget() }, V3);
  const r = await handler(req({ product_id: 320, reservation_id: RES }));
  assert.equal(r.status, 200);
  assert.equal(log.downloads.length, 1);
  const rec = log.rpcs.find((x) => x.name === "rpc_eaushadhi_qc_report_record_byte_check_v1");
  assert.equal(rec.key, "service-key");           // the recorder (SQL) remains the single authority on size, header, hash and object identity
});
test("state S2 (old SQL, new Edge): a target without document_kind is refused and never downloaded (fails closed, so the new Edge must follow the migration)", async () => {
  const { document_kind, ...legacy } = goodTarget().data;
  const { handler, log } = await load({ target: { data: legacy, error: null } });
  const r = await handler(req({ product_id: 320, reservation_id: RES }));
  assert.equal(r.status, 409);
  assert.equal(log.downloads.length, 0);
  assert.equal(log.rpcs.some((x) => x.name === "rpc_eaushadhi_qc_report_record_byte_check_v1"), false);
});

// ---- browser access: the PWA and the Electron app call this function cross-origin, so the preflight and the response headers are part of the contract ----
const PWA = "https://sasv-utilities-hub.netlify.app";
const withOrigin = (r, origin) => { const h = new Headers(r.headers); h.set("Origin", origin); return new Request(r, { headers: h }); };
test("preflight is answered for the PWA and Electron origins only, without creating any client", async () => {
  const { handler, log } = await load({});
  for (const origin of [PWA, "http://localhost:3000"]) {
    const r = await handler(new Request("https://f.invalid/", { method: "OPTIONS", headers: { Origin: origin } }));
    assert.equal(r.status, 204);
    assert.equal(r.headers.get("access-control-allow-origin"), origin);
    assert.equal(r.headers.get("access-control-allow-methods"), "POST, OPTIONS");
    assert.equal(r.headers.get("access-control-allow-headers"), "authorization, apikey, content-type, x-client-info");
  }
  const r = await handler(new Request("https://f.invalid/", { method: "OPTIONS", headers: { Origin: "https://evil.invalid" } }));
  assert.equal(r.status, 403);
  assert.equal(r.headers.get("access-control-allow-origin"), null);
  assert.equal(log.clients.length, 0);
});
test("success and refusal responses carry the allow-origin header for an allowed origin only", async () => {
  const { handler } = await load({ target: goodTarget() });
  const body = { product_id: 320, reservation_id: RES };
  const ok = await handler(withOrigin(req(body), PWA));
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("access-control-allow-origin"), PWA);
  const refused = await handler(withOrigin(req(body, { auth: "" }), PWA));
  assert.equal(refused.status, 401);
  assert.equal(refused.headers.get("access-control-allow-origin"), PWA);
  const foreign = await handler(withOrigin(req(body), "https://evil.invalid"));
  assert.equal(foreign.headers.get("access-control-allow-origin"), null);
});
