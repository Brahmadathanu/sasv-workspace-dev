// WP-07 B2 / EA-CANON Stage 1: the ONE server-side byte verifier for every governed e-Aushadhi document (stability report or approved product copy).
// The role follows the document kind: QC_EDITOR for a stability report, DOCUMENT_EDITOR for an approved product copy.
// Deploy with verify_jwt = true. Service role is used only inside this function.
import { createClient } from "jsr:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
// New API keys first; the legacy variables stay as a fallback until the old keys are disabled.
const apiKey = (list: string, legacy: string) =>
  JSON.parse(Deno.env.get(list) ?? "{}")["default"] ?? Deno.env.get(legacy)!;
const ANON_KEY = apiKey("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY");
const SERVICE_KEY = apiKey("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY");
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Browser access (CORS), same gate as SERVER_FINAL_CONTRACT: exact-match allow-list, no wildcard, no credentials mode. The production PWA and the
// Electron embedded loopback app (electron/security-hardening.js appOrigin). Any other origin gets no Access-Control-Allow-Origin header.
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
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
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

  let body: { product_id?: unknown; reservation_id?: unknown };
  try {
    body = await req.json();
  } catch {
    return json(400, { ok: false, code: "BAD_JSON" });
  }
  const productId = body.product_id;
  const reservationId = body.reservation_id;
  if (!Number.isInteger(productId) || (productId as number) <= 0) {
    return json(400, { ok: false, code: "PRODUCT_ID_INVALID" });
  }
  if (typeof reservationId !== "string" || !UUID_RE.test(reservationId)) {
    return json(400, { ok: false, code: "RESERVATION_ID_INVALID" });
  }

  // 1. Caller identity + edit permission, evaluated as the caller.
  const asCaller = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: actor, error: permError } = await asCaller.rpc("rpc_eaushadhi_require_permission", { p_edit: true });
  if (permError || typeof actor !== "string" || !UUID_RE.test(actor)) {
    return json(403, { ok: false, code: "FORBIDDEN" });
  }
  // 1b. Responsibility (EA-NATIVE-PREP): once the owner switches enforcement on, byte verification needs the responsibility of the document kind.
  //     The kind is only known after the server-side lookup, so this pre-check admits a holder of either role; step 2b then enforces the exact one.
  //     No-op while enforcement is off.
  const [qcResp, docResp] = await Promise.all([
    asCaller.rpc("rpc_eaushadhi_require_responsibility_v1", { p_role: "QC_EDITOR" }),
    asCaller.rpc("rpc_eaushadhi_require_responsibility_v1", { p_role: "DOCUMENT_EDITOR" }),
  ]);
  const mayVerify: Record<string, boolean> = { STABILITY_REPORT: !qcResp.error, APPROVED_PRODUCT_COPY: !docResp.error };
  if (!mayVerify.STABILITY_REPORT && !mayVerify.APPROVED_PRODUCT_COPY) return json(403, { ok: false, code: "FORBIDDEN" });

  // 2. Resolve the reservation server-side (client never supplies bucket/path/object).
  const svc = createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: target, error: targetError } = await svc.rpc("rpc_eaushadhi_qc_report_byte_check_target_v1", {
    p_reservation_id: reservationId,
  });
  if (targetError) return json(500, { ok: false, code: "TARGET_LOOKUP_FAILED" });
  if (!target || target.product_id !== productId) return json(404, { ok: false, code: "RESERVATION_NOT_FOUND" });
  // 2b. The exact responsibility for this document kind (the recorder re-checks it again at the moment of recording).
  if (target.document_kind !== "STABILITY_REPORT" && target.document_kind !== "APPROVED_PRODUCT_COPY") {
    return json(409, { ok: false, code: "DOCUMENT_KIND_UNSUPPORTED" });
  }
  if (!mayVerify[target.document_kind as string]) return json(403, { ok: false, code: "FORBIDDEN" });
  if (target.status !== "REGISTERED") {
    return json(409, { ok: false, code: "RESERVATION_NOT_REGISTERED", status: target.status });
  }
  if (target.integrity_status !== "UNVERIFIED_BYTES") {
    // Single-shot: return the recorded outcome, no re-hash, no new event.
    return json(200, {
      ok: true,
      already_checked: true,
      reservation_id: target.reservation_id,
      document_kind: target.document_kind,
      integrity_status: target.integrity_status,
      document_asset_id: target.document_asset_id,
      verified_sha256: target.verified_sha256,
      verified_size_bytes: target.verified_size_bytes,
    });
  }

  // 3. Download the actual stored bytes and hash them.
  const { data: blob, error: downloadError } = await svc.storage.from(target.bucket).download(target.path);
  if (downloadError || !blob) return json(404, { ok: false, code: "OBJECT_MISSING" });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const computedSha = await sha256Hex(bytes);
  const header = bytes.length >= 5 &&
    bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d; // "%PDF-"

  // 4. Record outcome atomically (object id/version re-checked under row lock; the single server size constant, 2 MiB, enforced there).
  const { data: result, error: recordError } = await svc.rpc("rpc_eaushadhi_qc_report_record_byte_check_v1", {
    p_reservation_id: reservationId,
    p_actor: actor,
    p_object_id: target.storage_object_id,
    p_object_version: target.storage_object_version,
    p_computed_sha256: computedSha,
    p_computed_size: bytes.length,
    p_pdf_header_ok: header,
  });
  if (recordError) {
    // The recorder re-checks the actor's responsibility for the document kind at the moment of recording (a revocation after the pre-check above is honoured).
    if (recordError.code === "42501") return json(403, { ok: false, code: "FORBIDDEN" });
    const code = recordError.code === "40001" ? "OBJECT_CHANGED" : "RECORD_FAILED";
    return json(409, { ok: false, code, sqlstate: recordError.code ?? null });
  }
  return json(200, { ok: true, ...result });
}
