/**
 * Contract and negative-path tests for the PR #665 review corrections. Mock network only; no supabase import.
 * Run: node --test scripts/eaushadhi-client-review-contract.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { WORKLIST_MAX_PAGES, WORKLIST_PAGE_SIZE, emptyWorklistStatus, readServerStatusMap, rowAuthority, rowNote } from "../public/shared/js/eaushadhi-programme-worklist.js";
import { describeVerifyOutcome } from "../public/shared/js/eaushadhi-programme-model.js";
import { createProgrammeApi, validateRegisterInput } from "../public/shared/js/eaushadhi-programme-api.js";

const here = dirname(fileURLToPath(import.meta.url));
const src = (rel) => readFileSync(join(here, "..", rel), "utf8");

const wl = (over = {}) => ({ ...emptyWorklistStatus(), status: "ready", asOf: "2026-12-21T09:00:00+00:00", ...over });
const rec = (overall, next = null) => ({ overall, next, asOf: "2026-12-21T09:00:00+00:00", blockers: [] });

test("worklist authority: Product 262 is never complete while the server reports an ambiguous portal outcome", () => {
  const w = wl({ byId: new Map([[262, rec("EXECUTION_BLOCKED", "RECONCILE_PORTAL_OUTCOME")]]) });
  const a = rowAuthority({ productId: 262, wl: w, legacyDone: true });
  assert.equal(a.complete, false);
  assert.equal(a.legacyConflict, true);
  assert.match(rowNote(a, { productId: 262 }), /Earlier portal work is on record.*history/);
  assert.match(rowNote(a, { productId: 262 }), /Reconcile the portal outcome/);
});

test("worklist authority: every unavailable, loading, stale, truncated and missing condition is explicitly not complete", () => {
  const cases = {
    idle: rowAuthority({ productId: 1, wl: emptyWorklistStatus(), legacyDone: true }),
    loading: rowAuthority({ productId: 1, wl: wl({ status: "loading" }), legacyDone: true }),
    errorNoData: rowAuthority({ productId: 1, wl: wl({ status: "error" }), legacyDone: true }),
    truncated: rowAuthority({ productId: 1, wl: wl({ truncated: true }), legacyDone: true }),
    noRecord: rowAuthority({ productId: 1, wl: wl({ byId: new Map([[2, rec("COMPLETE", "NONE")]]) }), legacyDone: true }),
    staleError: rowAuthority({ productId: 1, wl: wl({ status: "error", byId: new Map([[1, rec("COMPLETE", "NONE")]]) }), legacyDone: true }),
    staleDirty: rowAuthority({ productId: 1, wl: wl({ dirty: true, byId: new Map([[1, rec("COMPLETE", "NONE")]]) }), legacyDone: true }),
  };
  for (const [name, a] of Object.entries(cases)) {
    assert.equal(a.complete, false, `${name} must not be complete`);
    assert.equal(a.legacyConflict, true, `${name} must be flagged against a legacy DONE row`);
  }
  assert.equal(cases.errorNoData.state, "unavailable");
  assert.equal(cases.staleError.state, "stale");
  assert.match(cases.staleError.label, /not refreshed/);
  assert.equal(cases.noRecord.state, "no-record");
});

test("worklist authority: only a fresh server COMPLETE is complete; every other server status is not", () => {
  const ok = rowAuthority({ productId: 6, wl: wl({ byId: new Map([[6, rec("COMPLETE", "NONE")]]) }), legacyDone: true });
  assert.equal(ok.complete, true);
  assert.equal(ok.legacyConflict, false);
  for (const s of ["PORTAL_ENTRY_PENDING", "PENDING_APPROVAL", "PENDING_VERIFICATION", "MISSING_DATA", "EXECUTION_BLOCKED", "IDENTITY_CONFLICT", "SOMETHING_NEW"]) {
    const a = rowAuthority({ productId: 6, wl: wl({ byId: new Map([[6, rec(s)]]) }), legacyDone: true });
    assert.equal(a.complete, false, s);
    assert.equal(a.legacyConflict, true, s);
  }
  assert.match(rowAuthority({ productId: 6, wl: wl({ byId: new Map([[6, rec("SOMETHING_NEW")]]) }) }).label, /Unknown status/);
});

test("worklist status is read with bounded keyset paging and never calculates readiness", async () => {
  const calls = [];
  const api = {
    async fetchInventory(filters, paging) {
      calls.push({ filters, paging });
      const start = paging.afterProductId || 0;
      const items = Array.from({ length: WORKLIST_PAGE_SIZE }, (_, i) => ({ product_id: start + i + 1, overall_status: "MISSING_DATA", next_required_action: "PREPARE_SOURCE_DATA", blockers: [] }));
      return { asOf: "t", total: 100000, items, nextCursor: start + WORKLIST_PAGE_SIZE };
    },
  };
  const out = await readServerStatusMap(api, {});
  assert.equal(calls.length, WORKLIST_MAX_PAGES);
  assert.equal(out.truncated, true);
  assert.equal(out.byId.size, WORKLIST_MAX_PAGES * WORKLIST_PAGE_SIZE);
  assert.ok(calls.every((c) => c.paging.limit === WORKLIST_PAGE_SIZE && Object.keys(c.filters).length === 0));
  assert.equal(out.byId.get(1).overall, "MISSING_DATA");
});

test("worklist status stops at the last page and propagates a failure instead of returning partial success", async () => {
  let n = 0;
  const api = { async fetchInventory() { n += 1; return { asOf: "t", total: 2, items: [{ product_id: 1, overall_status: "COMPLETE", next_required_action: "NONE", blockers: [] }], nextCursor: null }; } };
  const out = await readServerStatusMap(api, {});
  assert.equal(n, 1);
  assert.equal(out.truncated, false);
  const bad = { async fetchInventory() { throw new Error("down"); } };
  await assert.rejects(() => readServerStatusMap(bad, {}), /down/);
});

test("an 'already checked' byte check that recorded a mismatch never reads as a pass", () => {
  assert.equal(describeVerifyOutcome({ kind: "ALREADY_CHECKED", integrityStatus: "BYTES_MISMATCH" }).tone, "danger");
  assert.equal(describeVerifyOutcome({ kind: "ALREADY_CHECKED", integrityStatus: null }).tone, "warning");
  assert.equal(describeVerifyOutcome({ kind: "ALREADY_CHECKED", integrityStatus: "VERIFIED_BYTES" }).tone, "info");
  assert.equal(describeVerifyOutcome({ kind: "VERIFIED_BYTES" }).tone, "success");
});

test("registration requires an explicit expected current asset, and a malformed one is rejected before any request", () => {
  const base = { productId: 10, originalFileName: "shelf-life.pdf", mimeType: "application/pdf", fileSizeBytes: 100, contentSha256: "a".repeat(64), reason: "At least ten chars", idempotencyKey: "3f6b4e8e-2b0e-4b52-9a39-2f8f0d5d2f11" };
  assert.equal(validateRegisterInput({ ...base, expectedCurrentAssetId: null }).expectedCurrentAssetId, null);
  assert.equal(validateRegisterInput({ ...base, expectedCurrentAssetId: 5001 }).expectedCurrentAssetId, 5001);
  assert.throws(() => validateRegisterInput({ ...base, expectedCurrentAssetId: "abc" }), /current document/);
  assert.throws(() => validateRegisterInput({ ...base, expectedCurrentAssetId: -3 }), /current document/);
});

test("verification is addressed by ids only: no PDF, path or digest is ever sent to the verifier", async () => {
  const sent = [];
  const api = createProgrammeApi({ rpc: async () => ({ data: null, error: null }), getAccessToken: async () => "jwt", functionsBaseUrl: "https://x.invalid/functions/v1", anonKey: "anon", fetch: async (url, init) => { sent.push({ url, init }); return { status: 200, json: async () => ({ ok: true, integrity_status: "VERIFIED_BYTES" }) }; } });
  await api.verifySupportingDocument({ productId: 10, assetId: 5001 });
  assert.deepEqual(JSON.parse(sent[0].init.body), { product_id: 10, asset_id: 5001 });
  assert.equal(sent[0].init.credentials, "omit");
});

test("write announcements cover the existing write RPCs and no read RPC", () => {
  const text = src("public/shared/js/eaushadhi-review-api.js");
  const block = text.slice(text.indexOf("REVIEW_WRITE_RPCS"), text.indexOf("const writeListeners"));
  const names = [...block.matchAll(/"(rpc_eaushadhi_[a-z0-9_]+)"/g)].map((m) => m[1]);
  assert.ok(names.length >= 25);
  for (const name of names) {
    assert.ok(text.includes(`callRpc("${name}"`), `${name} must be an RPC this adapter really calls`);
    assert.doesNotMatch(name, /_get$|_get_v1$|_options$|_queue$|_preview_v1$|_candidates$|_context$|_status$|worklist|my_roles|_issues$|_payload_get$|_content_get$|_preflight$/, `${name} looks like a read`);
  }
  for (const write of ["rpc_eaushadhi_save_line_review", "rpc_eaushadhi_product_review_save", "rpc_eaushadhi_verify_product", "rpc_eaushadhi_reopen_product_review", "rpc_eaushadhi_promote_verified_formulation", "rpc_eaushadhi_reference_alias_verify", "rpc_eaushadhi_reference_mapping_verify", "rpc_eaushadhi_register_approved_product_copy"]) {
    assert.ok(names.includes(write), `${write} must announce`);
  }
});

test("the programme UI has no identify-by-registration path and checks the editor at every mutation entry", () => {
  const ui = src("public/shared/js/eaushadhi-programme-ui.js");
  const ws = src("public/shared/js/eaushadhi-programme-workspace.js");
  assert.doesNotMatch(ui, /identifyOnly|"identify"/);
  assert.doesNotMatch(ws, /data-eap-doc="identify"|Identify registered file/);
  assert.doesNotMatch(ui, /prepareDialog|open-prepare|toggle-select/, "Bulk prepare and the preparation dialog are retired");
  for (const fn of ["registerFlow", "verifyFlow"]) {
    const body = ui.slice(ui.indexOf(`function ${fn}`), ui.indexOf(`function ${fn}`) + 700);
    assert.match(body, /requireEditor\(/, `${fn} must check the editor itself`);
  }
  assert.match(ui, /sameSession\(op\)/);
  assert.match(ui, /sameWorkspace\(op\)/);
});

test("a failed summary read cannot be interpreted as zero stale products", () => {
  const ui = src("public/shared/js/eaushadhi-programme-ui.js");
  const fn = ui.slice(ui.indexOf("function paintStaleLane"), ui.indexOf("async function loadStaleLane"));
  assert.ok(fn.indexOf("if (!sm.data) {") < fn.indexOf("No product has changed since approval"), "the no-data branch must come before the zero message");
  assert.match(fn, /not the same as/);
});
