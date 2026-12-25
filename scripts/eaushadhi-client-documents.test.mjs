/**
 * Contract tests for the canonical document lifecycle (EA-CANON Stage 2, web client). Mock transport only: no network, no Supabase import.
 * The mocked server responses and refusals are the ones documented by suite 24 / suite 25 of the Stage 1 server branch.
 * Run: node --test scripts/eaushadhi-client-documents.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  FALLBACK_LIMITS, createDocumentApi, describeApprovedCopy, describeStudies, documentMessage, validateDocumentFile, byteCheckReasonText,
} from "../public/shared/js/eaushadhi-documents.js";

const here = dirname(fileURLToPath(import.meta.url));
const pdf = (over = {}) => ({ name: "Approved copy.pdf", type: "application/pdf", size: 904982, ...over });
const okState = (over = {}) => ({
  product_id: 262, product_class: "PROPRIETARY", limits: { max_bytes: 2097152, mime_type: "application/pdf" },
  approved_copy: { state: "MISSING", latest_registered_version: 0 }, studies: [], canonical_freeze: { frozen: false }, ...over,
});

function harness({ reserve, register, verify, upload, state = okState() } = {}) {
  const calls = [];
  const rpc = async (name, args) => {
    calls.push([name, args]);
    if (name === "rpc_eaushadhi_document_state_v1") return { data: state, error: null };
    if (name === "rpc_eaushadhi_approved_copy_reserve_v1") return reserve ?? { data: { reservation_id: "res-1", expected_storage_path: "approved-product-copy/262/EAUSHADHI_P0262_X_APPROVED_PRODUCT_COPY_V01.pdf", max_bytes: 2097152 }, error: null };
    if (name === "rpc_eaushadhi_approved_copy_register_v1") return register ?? { data: { document_asset_id: 9, integrity_status: "UNVERIFIED_BYTES" }, error: null };
    if (name === "rpc_eaushadhi_qc_designate_entry_preparation_v1") return { data: null, error: null };
    throw new Error("unexpected rpc " + name);
  };
  const invokeFunction = async (name, body) => { calls.push([name, body]); return verify ?? { data: { ok: true, integrity_status: "VERIFIED_BYTES", reasons: [] }, error: null }; };
  const storage = {
    upload: async (path, file, opts) => { calls.push(["storage.upload", path, opts]); if (upload instanceof Error) throw upload; return upload ?? { id: "obj-1" }; },
    remove: async (path) => { calls.push(["storage.remove", path]); },
  };
  return { calls, api: createDocumentApi({ rpc, invokeFunction, storage, sha256: async () => "a".repeat(64) }) };
}

test("the one lifecycle runs in order: reserve, upload to the reserved path, register, then the byte check", async () => {
  const { api, calls } = harness();
  const r = await api.uploadApprovedCopy({ productId: 262, file: pdf(), documentState: okState() });
  assert.equal(r.ok, true);
  assert.deepEqual(r.steps, ["reserve", "upload", "register", "verify"]);
  assert.deepEqual(calls.map((c) => c[0]), ["rpc_eaushadhi_approved_copy_reserve_v1", "storage.upload", "rpc_eaushadhi_approved_copy_register_v1", "eaushadhi-qc-report-verify"]);
  assert.equal(calls[1][1], "approved-product-copy/262/EAUSHADHI_P0262_X_APPROVED_PRODUCT_COPY_V01.pdf");   // only the server's path is ever used
  assert.deepEqual(calls[1][2], { upsert: false, contentType: "application/pdf" });
  assert.equal(calls[2][1].p_claimed_sha256, "a".repeat(64));
  assert.equal(calls[0][1].p_expected_latest_version, 0);
  assert.match(r.message, /uploaded and checked/i);
});

test("the client never computes a name, path, version or limit: the expected version and the limit come from the server state", async () => {
  const { api, calls } = harness();
  const st = okState({ approved_copy: { state: "VERIFIED_BYTES", latest_registered_version: 3 }, limits: { max_bytes: 1000, mime_type: "application/pdf" } });
  assert.match((await api.uploadApprovedCopy({ productId: 262, file: pdf({ size: 1001 }), documentState: st })).message, /larger than/);
  assert.equal(calls.length, 0);
  await api.uploadApprovedCopy({ productId: 262, file: pdf({ size: 900 }), documentState: st });
  assert.equal(calls[0][1].p_expected_latest_version, 3);
});

test("only a PDF within the limit is accepted, whatever the extension claims", () => {
  assert.equal(validateDocumentFile(pdf()), "");
  assert.match(validateDocumentFile(pdf({ type: "image/png", name: "a.png" })), /Only PDF/);
  assert.match(validateDocumentFile(pdf({ type: "application/pdf", name: "a.png" })), /Only PDF/);
  assert.match(validateDocumentFile(pdf({ size: 0 })), /empty/);
  assert.match(validateDocumentFile(pdf({ size: 2 * 1048576 + 1 })), /larger than 2 MB/);
  assert.match(validateDocumentFile(null), /Choose a PDF/);
});

test("the fallback limit is the server constant (2 MiB, PDF) and is not duplicated anywhere else in the client", () => {
  assert.deepEqual({ ...FALLBACK_LIMITS }, { max_bytes: 2097152, mime_type: "application/pdf" });
  const control = readFileSync(join(here, "..", "public/shared/js/eaushadhi-review-control.js"), "utf8");
  assert.equal(/EVIDENCE_MAX_BYTES\s*=\s*20/.test(readFileSync(join(here, "..", "public/shared/js/eaushadhi-review-helpers.js"), "utf8")), true, "legacy constant is still present only in the helpers (retired in the cleanup commit)");
  assert.equal(control.includes("createDocumentApi"), true, "the review screen uses the one lifecycle module");
});

test("the freeze: uploads are refused with a plain message and nothing is sent; the byte check is offered only when the server says this user may do it", async () => {
  const { api, calls } = harness();
  const st = okState({ canonical_freeze: { frozen: true }, approved_copy: { state: "REGISTERED_UNVERIFIED", latest_registered_version: 1 } });
  const r = await api.uploadApprovedCopy({ productId: 262, file: pdf(), documentState: st });
  assert.equal(r.ok, false);
  assert.match(r.message, /paused for a few minutes/);
  assert.equal(calls.length, 0);
  const d = describeApprovedCopy(st);
  assert.equal(d.canUpload, false);
  assert.equal(d.canVerify, false, "no server permission recorded: no check button is drawn, the screen invents no rule");
  assert.equal(d.frozen, true);
  const allowed = describeApprovedCopy(okState({ canonical_freeze: { frozen: true }, approved_copy: { state: "REGISTERED_UNVERIFIED", latest: { can_check: true }, latest_registered_version: 1 } }));
  assert.equal(allowed.canVerify, true, "the server says the carried-over copy may be checked by this approver");
  const refused = describeApprovedCopy(okState({ canonical_freeze: { frozen: true }, approved_copy: { state: "REGISTERED_UNVERIFIED", latest: { can_check: false }, latest_registered_version: 1 } }));
  assert.equal(refused.canVerify, false);
  assert.match(refused.detail, /switch-over is finished/);
});

test("a server freeze refusal that arrives anyway (stale page) is shown as the same plain message", async () => {
  const { api } = harness({ reserve: { data: null, error: { code: "55000", message: "CANONICAL_FREEZE_ACTIVE: reserving an approved copy is paused while the document system is being switched over; please try again shortly" } } });
  const r = await api.uploadApprovedCopy({ productId: 262, file: pdf(), documentState: okState() });
  assert.equal(r.ok, false);
  assert.match(r.message, /paused for a few minutes/);
  assert.deepEqual(r.steps, []);
});

test("an out-of-date page meets the frozen legacy contract and is told to reload, never shown a database message", () => {
  assert.match(documentMessage({ code: "55000", message: "APPROVED_COPY_REGISTRATION_FROZEN: use the canonical flow" }), /out of date/);
  assert.match(documentMessage({ code: "40001", message: "STALE_APPROVED_COPY_VERSION: latest is 2" }), /Someone else/);
  assert.doesNotMatch(documentMessage({ code: "XX000", message: "relation \"regulatory.x\" does not exist" }), /relation|regulatory|XX000/);
});

test("a failed registration removes the uploaded object and reports a plain message", async () => {
  const { api, calls } = harness({ register: { data: null, error: { code: "23514", message: "REGISTRATION_REFUSED: object missing" } } });
  const r = await api.uploadApprovedCopy({ productId: 262, file: pdf(), documentState: okState() });
  assert.equal(r.ok, false);
  assert.ok(calls.some((c) => c[0] === "storage.remove"));
  assert.deepEqual(r.steps, ["reserve", "upload"]);
});

test("an upload that did not return an object id is abandoned and cleaned up", async () => {
  const { api, calls } = harness({ upload: {} });
  const r = await api.uploadApprovedCopy({ productId: 262, file: pdf(), documentState: okState() });
  assert.equal(r.ok, false);
  assert.ok(calls.some((c) => c[0] === "storage.remove"));
  assert.equal(calls.some((c) => c[0] === "rpc_eaushadhi_approved_copy_register_v1"), false);
});

test("registered but the file check did not finish: the upload still counts and the operator is told how to finish", async () => {
  const { api } = harness({ verify: { data: null, error: { message: "Failed to fetch" } } });
  const r = await api.uploadApprovedCopy({ productId: 262, file: pdf(), documentState: okState() });
  assert.equal(r.ok, true);
  assert.equal(r.verification.ok, false);
  assert.match(r.message, /Check file/);
});

test("a failed byte check explains the reason in words", async () => {
  const { api } = harness({ verify: { data: { ok: true, integrity_status: "BYTES_MISMATCH", reasons: ["SHA256_MISMATCH"] }, error: null } });
  const r = await api.verifyDocument({ productId: 262, reservationId: "res-1" });
  assert.equal(r.ok, true);
  assert.equal(r.verified, false);
  assert.match(r.message, /not the file you picked/);
  assert.equal(byteCheckReasonText(["NOT_PDF_HEADER", "SIZE_OUT_OF_RANGE_2MB"]), "the file is not a PDF; the file is larger than 2 MB");
});

test("verifier refusals map to plain messages (403, unknown kind, changed object)", async () => {
  for (const [code, re] of [["FORBIDDEN", /permission/], ["DOCUMENT_KIND_UNSUPPORTED", /could not be checked/], ["OBJECT_CHANGED", /changed after/]]) {
    const { api } = harness({ verify: { data: { ok: false, code }, error: null } });
    const r = await api.verifyDocument({ productId: 262, reservationId: "res-1" });
    assert.equal(r.ok, false);
    assert.equal(r.code, code);
    assert.match(r.message, re);
  }
});

test("the capability probe: canonical when the state function exists, legacy only when it is absent, unavailable on any other failure (never guesses legacy)", async () => {
  let r = await createDocumentApi({ rpc: async () => ({ data: okState(), error: null }), invokeFunction: async () => ({}) }).probeDocumentMode(262);
  assert.equal(r.mode, "canonical");
  r = await createDocumentApi({ rpc: async () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function public.rpc_eaushadhi_document_state_v1" } }), invokeFunction: async () => ({}) }).probeDocumentMode(262);
  assert.equal(r.mode, "legacy");
  r = await createDocumentApi({ rpc: async () => ({ data: null, error: { code: "42501", message: "permission denied" } }), invokeFunction: async () => ({}) }).probeDocumentMode(262);
  assert.equal(r.mode, "unavailable");
  r = await createDocumentApi({ rpc: async () => ({ data: null, error: { message: "Failed to fetch" } }), invokeFunction: async () => ({}) }).probeDocumentMode(262);
  assert.equal(r.mode, "unavailable");
});

test("each approved-copy state has one plain description and the right actions", () => {
  const s = (state) => describeApprovedCopy(okState({ approved_copy: { state } }));
  assert.deepEqual([s("MISSING").label, s("MISSING").canUpload, s("MISSING").canVerify], ["Not uploaded", true, false]);
  assert.deepEqual([s("RESERVED").label, s("RESERVED").canUpload], ["Upload not finished", true]);
  assert.deepEqual([s("REGISTERED_UNVERIFIED").label, s("REGISTERED_UNVERIFIED").canVerify], ["Uploaded, not yet checked", false]);
  assert.equal(describeApprovedCopy(okState({ approved_copy: { state: "REGISTERED_UNVERIFIED", latest: { can_check: true } } })).canVerify, true);
  assert.deepEqual([s("VERIFIED_BYTES").label, s("VERIFIED_BYTES").tone, s("VERIFIED_BYTES").canVerify], ["Uploaded and checked", "success", false]);
  assert.deepEqual([s("BYTES_MISMATCH").label, s("BYTES_MISMATCH").tone], ["File check failed", "danger"]);
});

test("studies are described from the server state; N/A studies need no report and the designated one is marked", () => {
  const rows = describeStudies(okState({ studies: [
    { preparation_id: "p1", study_no: 1, designated: true, protocol: "ACCELERATED_3_MONTH", requirements: { report_required: true }, report_state: "VERIFIED_BYTES", preparation_status: "VERIFIED" },
    { preparation_id: "p2", study_no: 2, designated: false, protocol: "NOT_APPLICABLE", requirements: { report_required: false }, report_state: "NOT_REQUIRED", preparation_status: "PREPARING" },
  ] }));
  assert.deepEqual(rows.map((r) => [r.studyNo, r.designated, r.notApplicable, r.reportRequired]), [[1, true, false, true], [2, false, true, false]]);
});

test("designation passes the displayed designation number and reports a conflict in plain words", async () => {
  const { api, calls } = harness();
  assert.equal((await api.designateEntryStudy({ productId: 262, preparationId: "p2", expectedDesignationSeq: 1, reason: " better study " })).ok, true);
  assert.deepEqual(calls[0][1], { p_product_id: 262, p_preparation_id: "p2", p_expected_designation_seq: 1, p_reason: "better study" });
  const failing = createDocumentApi({ rpc: async () => ({ data: null, error: { code: "40001", message: "DESIGNATION_SEQ_CONFLICT: designation is at 2, not 1" } }), invokeFunction: async () => ({}) });
  const r = await failing.designateEntryStudy({ productId: 262, preparationId: "p2", expectedDesignationSeq: 1, reason: "reason text here" });
  assert.equal(r.ok, false);
  assert.match(r.message, /changed by someone else/);
});

test("a verifier refusal delivered as an HTTP error (403/409) is read from the response body, not mistaken for a network failure", async () => {
  const refusal = (code) => ({ data: null, error: { name: "FunctionsHttpError", context: { json: async () => ({ ok: false, code }) } } });
  for (const [code, re] of [["FORBIDDEN", /permission/], ["OBJECT_CHANGED", /changed after/], ["DOCUMENT_KIND_UNSUPPORTED", /could not be checked/]]) {
    const { api } = harness({ verify: refusal(code) });
    const r = await api.verifyDocument({ productId: 262, reservationId: "res-1" });
    assert.equal(r.code, code);
    assert.match(r.message, re);
  }
  const { api } = harness({ verify: { data: null, error: { message: "Failed to send a request to the Edge Function" } } });
  assert.equal((await api.verifyDocument({ productId: 262, reservationId: "res-1" })).code, "NETWORK");
});

test("the client reads exactly the fields the server's state function returns (pinned against the Stage 1 migration when it is checked out beside it)", () => {
  const candidates = [join(here, "..", "..", "sasv-wt-ea-canon", "supabase", "migrations", "20261225100000_eaushadhi_canonical_documents_stage1.sql")];
  const file = candidates.find((c) => { try { readFileSync(c); return true; } catch { return false; } });
  if (!file) return;   // not available in CI for this branch: the server branch's own suite 24 pins the same shape
  const sql = readFileSync(file, "utf8");
  for (const key of ["'state'", "'latest_registered_version'", "'latest'", "'reservation_id'", "'studies'", "'canonical_freeze'", "'limits'", "'max_bytes'", "'designation_seq'", "'report_required'", "'report_state'", "'designated'", "'study_no'", "'preparation_status'"]) {
    assert.ok(sql.includes(key), `server state function exposes ${key}`);
  }
  assert.ok(sql.includes("'expected_storage_path'") && sql.includes("p_expected_latest_version"), "reserve contract");
});
