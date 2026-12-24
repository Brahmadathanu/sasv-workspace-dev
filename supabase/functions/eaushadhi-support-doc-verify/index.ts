// EA-SERVER-FINAL-CLOSURE A1: server-side byte verification of a registered Proprietary shelf-life support document.
// Deploy with verify_jwt = true (NOT deployed by this change). The service role is used only inside this function.
// Mirrors eaushadhi-qc-report-verify: the caller proves identity and edit permission; the bucket, path and storage
// object are resolved server-side from the governed asset (never from the request); the actual stored bytes are
// downloaded and hashed here; the outcome is recorded atomically by a service-role-only SQL function that re-checks
// the exact object id/version, the exact product and that the asset is still the CURRENT supporting document.
import { createClient } from "jsr:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BYTES = 20 * 1024 * 1024; // bucket limit
const RECORDED = new Set(["VERIFIED_BYTES", "BYTES_MISMATCH"]);

// Browser access (CORS). Exact-match allow-list, no wildcard, no credentials mode: the production PWA and the Electron
// embedded loopback app (http://localhost:3000, see electron/security-hardening.js appOrigin). Any other origin gets no
// Access-Control-Allow-Origin header (browser blocks it); non-browser callers send no Origin and are unaffected.
// This is a browser-read gate only: authentication and permission are still enforced below, for every origin.
const ALLOWED_ORIGINS = new Set(["https://sasv-utilities-hub.netlify.app", "http://localhost:3000"]);
const ALLOW_HEADERS = "authorization, apikey, content-type, x-client-info";

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("Origin");
  const h: Record<string, string> = { Vary: "Origin" };
  if (origin && ALLOWED_ORIGINS.has(origin)) h["Access-Control-Allow-Origin"] = origin;
  return h;
}

function withCors(req: Request, res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(corsHeaders(req))) headers.set(k, v);
  return new Response(res.body, { status: res.status, headers });
}

function preflight(req: Request): Response {
  const origin = req.headers.get("Origin");
  if (!origin || !ALLOWED_ORIGINS.has(origin)) return new Response(null, { status: 403, headers: { Vary: "Origin" } });
  return new Response(null, {
    status: 204,
    headers: {
      ...corsHeaders(req),
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": ALLOW_HEADERS,
      "Access-Control-Max-Age": "86400",
    },
  });
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req: Request) => {
  // OPTIONS is answered first: no authentication, body parsing, client creation, database or storage access.
  if (req.method === "OPTIONS") return preflight(req);
  try {
    return withCors(req, await handle(req));
  } catch {
    return withCors(req, json(500, { ok: false, code: "INTERNAL_ERROR" }));
  }
});

async function handle(req: Request): Promise<Response> {
  if (req.method !== "POST") return json(405, { ok: false, code: "METHOD_NOT_ALLOWED" });

  const authorization = req.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return json(401, { ok: false, code: "UNAUTHENTICATED" });

  let body: { product_id?: unknown; asset_id?: unknown };
  try {
    body = await req.json();
  } catch {
    return json(400, { ok: false, code: "BAD_JSON" });
  }
  const productId = body.product_id;
  const assetId = body.asset_id;
  if (!Number.isInteger(productId) || (productId as number) <= 0) return json(400, { ok: false, code: "PRODUCT_ID_INVALID" });
  if (!Number.isInteger(assetId) || (assetId as number) <= 0) return json(400, { ok: false, code: "ASSET_ID_INVALID" });

  // 1. Caller identity + edit permission, evaluated as the caller (RLS / module permission).
  const asCaller = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: actor, error: permError } = await asCaller.rpc("rpc_eaushadhi_require_permission", { p_edit: true });
  if (permError || typeof actor !== "string" || !UUID_RE.test(actor)) return json(403, { ok: false, code: "FORBIDDEN" });
  // 1b. Responsibility (EA-NATIVE-PREP): once the owner switches enforcement on, byte verification needs the DOCUMENT_EDITOR responsibility. No-op while it is off.
  const { error: respError } = await asCaller.rpc("rpc_eaushadhi_require_responsibility_v1", { p_role: "DOCUMENT_EDITOR" });
  if (respError) return json(403, { ok: false, code: "FORBIDDEN" });

  // 2. Resolve the governed asset server-side; it must be the CURRENT supporting document of exactly this product.
  const svc = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: target, error: targetError } = await svc.rpc("rpc_eaushadhi_support_doc_byte_check_target_v1", {
    p_product_id: productId,
    p_asset_id: assetId,
  });
  if (targetError) return json(500, { ok: false, code: "TARGET_LOOKUP_FAILED" });
  if (!target || target.product_id !== productId || target.asset_id !== assetId) {
    return json(404, { ok: false, code: "SUPPORT_DOCUMENT_NOT_CURRENT" });
  }
  if (!target.is_active) return json(409, { ok: false, code: "SUPPORT_DOCUMENT_INACTIVE" });
  if (RECORDED.has(target.integrity_status)) {
    // Single-shot: report the recorded outcome; no re-hash, no new audit event.
    return json(200, { ok: true, already_checked: true, asset_id: target.asset_id, integrity_status: target.integrity_status, state: target.state });
  }
  if (target.state === "OBJECT_MISSING" || target.state === "OBJECT_CHANGED") {
    return json(409, { ok: false, code: target.state, state: target.state });
  }
  if (typeof target.storage_object_id !== "string" || !UUID_RE.test(target.storage_object_id) ||
      typeof target.storage_object_version !== "string" || !Number.isInteger(target.file_size_bytes) ||
      target.file_size_bytes <= 0 || target.file_size_bytes > MAX_BYTES) {
    return json(409, { ok: false, code: "ASSET_NOT_VERIFIABLE" });
  }

  // 3. Download the actual stored bytes and hash them. The stored size must equal the registered size.
  const { data: blob, error: downloadError } = await svc.storage.from(target.bucket).download(target.path);
  if (downloadError || !blob) return json(404, { ok: false, code: "OBJECT_MISSING" });
  if (blob.size !== target.file_size_bytes) return json(409, { ok: false, code: "OBJECT_CHANGED", reason: "SIZE_DIFFERS" });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const header = bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d; // "%PDF-"
  if (!header) return json(422, { ok: false, code: "NOT_A_PDF" }); // never recorded as verified evidence
  const computedSha = await sha256Hex(bytes);

  // 4. Record atomically: the SQL function re-checks object id/version/size, product binding and currency under a row lock.
  const { data: result, error: recordError } = await svc.rpc("rpc_eaushadhi_support_doc_record_byte_check_v1", {
    p_product_id: productId,
    p_asset_id: assetId,
    p_actor: actor,
    p_object_id: target.storage_object_id,
    p_object_version: target.storage_object_version,
    p_computed_sha256: computedSha,
    p_computed_size: bytes.length,
  });
  if (recordError) {
    // The recorder re-checks the actor's DOCUMENT_EDITOR responsibility at the moment of recording (a revocation after the pre-check above is honoured).
    if (recordError.code === "42501") return json(403, { ok: false, code: "FORBIDDEN" });
    const msg = String(recordError.message ?? "");
    const code = /OBJECT_CHANGED/.test(msg) ? "OBJECT_CHANGED" : /INVALID_TRANSITION/.test(msg) ? "INVALID_TRANSITION" : "RECORD_FAILED";
    return json(409, { ok: false, code, sqlstate: recordError.code ?? null });
  }
  return json(200, { ok: true, ...result });
}
