/**
 * Contract tests for the e-Aushadhi programme client adapter and view-model.
 * Mock network only: no supabase import, no fetch to any real host. Run: node --test scripts/eaushadhi-client-programme-contract.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  INVENTORY_PARAM_NAMES,
  MAX_BULK_PRODUCTS,
  ProgrammeContractError,
  ProgrammeInputError,
  ProgrammeRequestError,
  STALE,
  buildInventoryParams,
  createIdempotencyRegistry,
  createLatestRunner,
  createProgrammeApi,
  fallbackClassify,
  issueReference,
  prepareFingerprint,
  validateInventory,
  validatePrepareInput,
  validateSummary,
} from "../public/shared/js/eaushadhi-programme-api.js";
import {
  SUMMARY_DRILLDOWNS,
  actorCanAct,
  blockerDrilldown,
  describeBlocker,
  describeDocumentState,
  describeErrorClass,
  describeNextAction,
  describeOverallStatus,
  describeStage,
  formatIst,
  formatPercent,
  partitionDrilldown,
} from "../public/shared/js/eaushadhi-programme-model.js";
import {
  LEGACY_WORKLIST_262,
  inventoryPage,
  item,
  prepareResponse,
  product262,
  proprietaryMissingCopy,
  summary,
} from "./eaushadhi-client-fixtures.mjs";

const KEY = "11111111-2222-4333-8444-555555555555";
const KEY2 = "99999999-2222-4333-8444-555555555555";

function harness(handler, { token = "user-jwt" } = {}) {
  const calls = [];
  const fetches = [];
  const api = createProgrammeApi({
    rpc: async (name, args, opts) => {
      calls.push({ name, args, opts });
      return handler(name, args, opts);
    },
    getAccessToken: async () => token,
    functionsBaseUrl: "https://example.test/functions/v1",
    anonKey: "anon-public-key",
    fetch: async (url, init) => {
      fetches.push({ url, init });
      return harness.nextFetch ? harness.nextFetch(url, init) : new Response("{}", { status: 200 });
    },
  });
  return { api, calls, fetches };
}

/* ---------------------------------- exact RPC contracts ---------------------------------- */

test("inventory sends exactly the 11 deployed named parameters, nothing else", async () => {
  const { api, calls } = harness(async () => ({ data: inventoryPage([item(1), item(2)]) }));
  await api.fetchInventory({ search: "  amrutha ", readiness: "MISSING_DATA", blocker: "ACTIONS_MISSING", portalStage: "COMPOSITION", portalStageState: "VERIFIED" }, { limit: 50 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, "rpc_eaushadhi_product_inventory_v1");
  assert.deepEqual(Object.keys(calls[0].args), [...INVENTORY_PARAM_NAMES]);
  assert.deepEqual(calls[0].args, {
    p_search: "amrutha",
    p_licensed_product_id: null,
    p_system: null,
    p_classification: null,
    p_readiness: "MISSING_DATA",
    p_portal_stage: "COMPOSITION",
    p_portal_stage_state: "VERIFIED",
    p_blocker: "ACTIONS_MISSING",
    p_limit: 50,
    p_offset: 0,
    p_after_product_id: null,
  });
});

test("search is a literal substring: wildcard characters are never added or escaped away", () => {
  const p = buildInventoryParams({ search: "50%_off" });
  assert.equal(p.p_search, "50%_off");
  assert.equal(buildInventoryParams({ search: "   " }).p_search, null);
});

test("cursor and offset are never mixed; limit and filters are validated before any request", () => {
  assert.equal(buildInventoryParams({}, { limit: 25, offset: 50 }).p_offset, 50);
  const withCursor = buildInventoryParams({}, { limit: 25, offset: 50, afterProductId: 300 });
  assert.equal(withCursor.p_offset, 0);
  assert.equal(withCursor.p_after_product_id, 300);
  assert.throws(() => buildInventoryParams({}, { limit: 0 }), ProgrammeInputError);
  assert.throws(() => buildInventoryParams({}, { limit: 201 }), ProgrammeInputError);
  assert.throws(() => buildInventoryParams({ readiness: "DONE" }), ProgrammeInputError);
  assert.throws(() => buildInventoryParams({ portalStage: "SUBMIT" }), ProgrammeInputError);
  assert.throws(() => buildInventoryParams({ portalStageState: "VERIFIED" }), /needs a stage/);
  assert.throws(() => buildInventoryParams({ productId: "abc" }), ProgrammeInputError);
  assert.throws(() => buildInventoryParams({}, { afterProductId: -1 }), ProgrammeInputError);
});

test("readiness, summary, classify use exact parameter names", async () => {
  const { api, calls } = harness(async (name) => {
    if (name === "rpc_eaushadhi_product_readiness_v1") return { data: { ...item(7), as_of: "2026-12-25T09:00:00+00:00" } };
    if (name === "rpc_eaushadhi_programme_summary_v1") return { data: summary() };
    return { data: { class: "STALE_ROW_VERSION", retryable: true } };
  });
  await api.fetchReadiness(7);
  await api.fetchSummary();
  const cls = await api.classifyError(new ProgrammeRequestError("x", { message: "STALE_ROW_VERSION: reload", code: "P0001" }));
  assert.deepEqual(calls.map((c) => c.name), ["rpc_eaushadhi_product_readiness_v1", "rpc_eaushadhi_programme_summary_v1", "rpc_eaushadhi_error_classify_v1"]);
  assert.deepEqual(calls[0].args, { p_product_id: 7 });
  assert.equal(calls[1].args, undefined);
  assert.deepEqual(calls[2].args, { p_message: "STALE_ROW_VERSION: reload", p_sqlstate: "P0001" });
  assert.deepEqual([cls.class, cls.retryable, cls.source], ["STALE_ROW_VERSION", true, "server"]);
});

test("readiness for a different product than requested is rejected (identity check)", async () => {
  const { api } = harness(async () => ({ data: { ...item(8), as_of: "x" } }));
  await assert.rejects(api.fetchReadiness(7), ProgrammeContractError);
});

/* ---------------------------------- fail-closed validation ---------------------------------- */

test("missing, empty, null and malformed responses fail closed", async () => {
  const bad = [undefined, null, {}, [], { as_of: "x", total: null, limit: 50, returned: 0, items: [] }, { as_of: "x", total: 1, limit: 50, returned: 2, items: [item(1)] }];
  for (const data of bad) {
    const { api } = harness(async () => ({ data }));
    await assert.rejects(api.fetchInventory({}, {}), ProgrammeContractError);
  }
  const missingStage = { ...item(1) };
  delete missingStage.qc_register;
  assert.throws(() => validateInventory(inventoryPage([missingStage])), /qc_register missing/);
  const na = item(1);
  na.composition.applicable = false;
  assert.throws(() => validateInventory(inventoryPage([na])), /no N\/A stage/);
  assert.throws(() => validateInventory(inventoryPage([item(3), item(2)])), /ascending/);
});

test("null is never read as zero in the summary; zero denominator is Not available", () => {
  const s = summary({ fully_complete_count: null });
  assert.throws(() => validateSummary(s), /null is not zero/);
  const zero = summary({
    total_licensed_products: 0,
    partition_total: 0,
    source_complete_count: 0,
    verification_complete_count: 0,
    approval_complete_count: 0,
    portal_ready_count: 0,
    product_details_verified_count: 0,
    composition_verified_count: 0,
    qc_register_verified_count: 0,
    fully_complete_count: 0,
    blocked_count: 0,
    overall_status_partition: { IDENTITY_CONFLICT: 0, COMPLETE: 0, EXECUTION_BLOCKED: 0, MISSING_DATA: 0, PENDING_VERIFICATION: 0, PENDING_APPROVAL: 0, PORTAL_ENTRY_PENDING: 0 },
    percentages: {
      denominator: 0,
      source_complete: { status: "UNAVAILABLE", value: null },
      verification_complete: { status: "UNAVAILABLE", value: null },
      approval_complete: { status: "UNAVAILABLE", value: null },
      fully_complete: { status: "UNAVAILABLE", value: null },
    },
  });
  const ok = validateSummary(zero);
  assert.equal(formatPercent(ok.percentages.fully_complete), "Not available");
  assert.notEqual(formatPercent(ok.percentages.fully_complete), "0%");
  assert.notEqual(formatPercent(ok.percentages.fully_complete), "100%");
  const lying = summary();
  lying.percentages.fully_complete = { status: "UNAVAILABLE", value: 0 };
  assert.throws(() => validateSummary(lying), /must be null when UNAVAILABLE/);
});

test("partition must be exhaustive and sum to the licensed total", () => {
  const s = summary();
  s.overall_status_partition.MISSING_DATA = 929;
  assert.throws(() => validateSummary(s), /partition_total/);
  const s2 = summary();
  delete s2.overall_status_partition.PENDING_APPROVAL;
  assert.throws(() => validateSummary(s2), /PENDING_APPROVAL/);
});

test("unknown server fields are reported, never silently used; unknown statuses are not shown as complete", () => {
  const extra = item(5, { surprise_field: 1 });
  const v = validateInventory(inventoryPage([extra]));
  assert.deepEqual(v.items[0].unknownFields, ["surprise_field"]);
  const sx = summary({ new_count: 3 });
  assert.deepEqual(validateSummary(sx).unknownFields, ["new_count"]);
  const unknown = describeOverallStatus("SOMETHING_NEW");
  assert.equal(unknown.known, false);
  assert.notEqual(unknown.tone, "success");
  assert.match(unknown.help, /not treated as complete/);
  assert.equal(describeNextAction("SOMETHING_NEW").known, false);
  assert.equal(describeDocumentState("SOMETHING_NEW").tone, "neutral");
  const b = describeBlocker({ category: "STALE", code: "NEW_UNKNOWN_CODE" });
  assert.equal(b.label, "New unknown code");
  assert.equal(b.known, false);
  assert.ok(b.action.length > 10);
});

test("every blocker category and every known next-action has readable copy", () => {
  for (const c of ["IDENTITY", "MISSING_DATA", "PENDING_VERIFICATION", "PENDING_APPROVAL", "STALE", "EXECUTION", "IN_FLIGHT"]) {
    assert.ok(describeBlocker({ category: c, code: "X" }).categoryLabel.length > 0);
  }
  for (const code of ["RESOLVE_PRODUCT_IDENTITY", "RECONCILE_PORTAL_OUTCOME", "PREPARE_SOURCE_DATA", "REGISTER_REQUIRED_DOCUMENT", "VERIFY_TERMINOLOGY_MAPPING", "REVERIFY_CHANGED_CONTENT", "SAVE_FOR_REVIEW", "APPROVE_BY_DIFFERENT_APPROVER", "ENTER_PORTAL_PRODUCT_DETAILS", "VERIFY_PORTAL_PRODUCT_DETAILS", "ENTER_PORTAL_COMPOSITION", "VERIFY_PORTAL_COMPOSITION", "ENTER_PORTAL_QC_REGISTER", "VERIFY_PORTAL_QC_REGISTER", "NONE"]) {
    assert.equal(describeNextAction(code).known, true, code);
  }
  assert.ok(!Object.keys(describeNextAction("NONE")).includes("submit"));
  assert.doesNotMatch(JSON.stringify(Object.values(describeNextAction("ENTER_PORTAL_QC_REGISTER"))), /submit/i);
});

/* ---------------------------------- Product 262 ---------------------------------- */

test("Product 262: legacy worklist DONE never overrides the server EXECUTION_BLOCKED projection", () => {
  const p = validateInventory(inventoryPage([product262()])).items[0];
  assert.equal(LEGACY_WORKLIST_262.entry_status, "DONE");
  const s = describeOverallStatus(p.overall_status);
  assert.equal(s.code, "EXECUTION_BLOCKED");
  assert.equal(s.tone, "danger");
  assert.notEqual(s.label, "Complete");
  assert.equal(describeNextAction(p.next_required_action).code, "RECONCILE_PORTAL_OUTCOME");
  const qc = describeStage(p.qc_register);
  assert.equal(qc.portalVerified, false);
  assert.equal(describeStage(p.product_details).portalVerified, true);
  assert.ok(p.blockers.some((b) => b.code === "AMBIGUOUS_SAVE_UNRECONCILED"));
  assert.equal(p.blockers.length, 1, "only the portal-outcome blocker is reported; there is no support-document blocker any more");
});

test("stage readiness is not execution authority", () => {
  const ready = item(9, { product_details: { ...item(9).product_details, portal_ready: true, execution_authorized: false } });
  const s = describeStage(ready.product_details);
  assert.equal(s.dataReady, true);
  assert.equal(s.authorized, false);
  assert.match(s.entryNote, /not yet verified/);
  const auth = describeStage({ ...ready.product_details, execution_authorized: true });
  assert.match(auth.entryNote, /checks the portal page/);
});

/* ---------------------------------- drill-down parity ---------------------------------- */

test("summary drill-down filters reproduce the summary counts exactly (parity with a server-semantics oracle)", async () => {
  // A synthetic population evaluated with the documented server predicates.
  const pop = [];
  for (let i = 1; i <= 40; i += 1) {
    const missing = i % 3 === 0;
    pop.push(item(i, {
      overall_status: missing ? "MISSING_DATA" : i % 7 === 0 ? "COMPLETE" : "PENDING_APPROVAL",
      blockers: missing ? [{ category: "MISSING_DATA", code: i % 2 ? "ACTIONS_MISSING" : "TERMINOLOGY_MAPPING_MISSING" }] : [],
      portal_ready: i % 11 === 0,
      composition: { ...item(i).composition, portal_status: i % 5 === 0 ? "PORTAL_VERIFIED" : "NOT_STARTED" },
    }));
  }
  const oracle = (p) => pop.filter((x) => (!p.p_readiness || (p.p_readiness === "PORTAL_READY" ? x.portal_ready : x.overall_status === p.p_readiness))
    && (!p.p_blocker || x.blockers.some((b) => b.code === p.p_blocker))
    && (!p.p_portal_stage || (x.composition.portal_status === "PORTAL_VERIFIED") === (p.p_portal_stage_state === "VERIFIED")));
  const { api } = harness(async (name, args) => {
    const rows = oracle(args);
    return { data: inventoryPage(rows.slice(0, args.p_limit), { total: rows.length, limit: args.p_limit }) };
  });
  const partition = {};
  for (const s of ["COMPLETE", "MISSING_DATA", "PENDING_APPROVAL", "EXECUTION_BLOCKED", "IDENTITY_CONFLICT", "PENDING_VERIFICATION", "PORTAL_ENTRY_PENDING"]) {
    partition[s] = (await api.fetchInventory(partitionDrilldown(s), { limit: 1 })).total;
  }
  assert.equal(Object.values(partition).reduce((a, b) => a + b, 0), pop.length, "partition drill-downs sum to the population");
  assert.equal((await api.fetchInventory({ readiness: "PORTAL_READY" }, {})).total, pop.filter((x) => x.portal_ready).length);
  assert.equal((await api.fetchInventory(blockerDrilldown("ACTIONS_MISSING"), {})).total, pop.filter((x) => x.blockers.some((b) => b.code === "ACTIONS_MISSING")).length);
  assert.equal((await api.fetchInventory(SUMMARY_DRILLDOWNS.composition_verified_count, {})).total, pop.filter((x) => x.composition.portal_status === "PORTAL_VERIFIED").length);
  // overlapping blocker counts must not be summed: a product can carry several blockers
  assert.equal(SUMMARY_DRILLDOWNS.source_complete_count, undefined, "no server filter exists for source-complete, so no drill-down is invented");
  assert.equal(SUMMARY_DRILLDOWNS.approval_complete_count, undefined);
  assert.equal(SUMMARY_DRILLDOWNS.verification_complete_count, undefined);
});

/* ---------------------------------- races and paging ---------------------------------- */

test("latest-wins runner aborts the previous read and drops a late stale response", async () => {
  const runner = createLatestRunner();
  let release;
  const slow = runner.run(async (signal) => {
    await new Promise((r) => { release = r; });
    return { id: "slow", aborted: signal.aborted };
  });
  const fast = await runner.run(async () => ({ id: "fast" }));
  release();
  assert.deepEqual(fast, { id: "fast" });
  assert.equal(await slow, STALE);
});

test("keyset paging: next page follows the cursor and a page that does not follow it is rejected", async () => {
  const page1 = inventoryPage([item(1), item(2)], { total: 5, limit: 2 });
  assert.equal(page1.next_cursor, 2);
  const { api, calls } = harness(async (n, a) => ({ data: a.p_after_product_id ? inventoryPage([item(3), item(4)], { total: 5, limit: 2, afterProductId: 2 }) : page1 }));
  const first = await api.fetchInventory({}, { limit: 2 });
  const second = await api.fetchInventory({}, { limit: 2, afterProductId: first.nextCursor });
  assert.deepEqual(second.items.map((i) => i.product_id), [3, 4]);
  assert.equal(calls[1].args.p_after_product_id, 2);
  assert.equal(calls[1].args.p_offset, 0);
  assert.throws(() => validateInventory(inventoryPage([item(1), item(2)], { limit: 2 }), { afterProductId: 2 }), /follow the cursor/);
});

/* ---------------------------------- bulk preparation ---------------------------------- */

test("bulk preparation accepts 1 and 500 distinct ids and refuses 0 and 501", () => {
  const ids = (n) => Array.from({ length: n }, (_, i) => i + 1);
  assert.equal(validatePrepareInput({ productIds: ids(1), reason: "Prepare rows", idempotencyKey: KEY }).productIds.length, 1);
  assert.equal(validatePrepareInput({ productIds: ids(MAX_BULK_PRODUCTS), reason: "Prepare rows", idempotencyKey: KEY }).productIds.length, 500);
  assert.throws(() => validatePrepareInput({ productIds: [], reason: "Prepare rows", idempotencyKey: KEY }), /at least one/);
  assert.throws(() => validatePrepareInput({ productIds: ids(501), reason: "Prepare rows", idempotencyKey: KEY }), /at most 500/);
  assert.equal(validatePrepareInput({ productIds: [5, 5, 3], reason: "Prepare rows", idempotencyKey: KEY }).productIds.length, 2, "duplicates collapse to distinct ids");
  assert.throws(() => validatePrepareInput({ productIds: [1], reason: "short", idempotencyKey: KEY }), /at least 10/);
  assert.throws(() => validatePrepareInput({ productIds: [1, -2], reason: "Prepare rows", idempotencyKey: KEY }), /Invalid product id/);
  assert.throws(() => validatePrepareInput({ productIds: [1], reason: "Prepare rows", idempotencyKey: "nope" }), /request key/);
});

test("bulk preparation sends exact parameters and shows exactly the returned counts and skipped reasons", async () => {
  const skipped = [{ product_id: 9, reason: "NO_VERIFIED_SOURCE" }];
  const { api, calls } = harness(async (n, a) => ({ data: prepareResponse({ ids: a.p_product_ids, eligible: [1, 2], skipped, key: a.p_idempotency_key }) }));
  const res = await api.prepareStageRows({ productIds: [9, 2, 1], reason: "  Seed rows for pilot ", idempotencyKey: KEY.toUpperCase() });
  assert.deepEqual(calls[0].args, { p_product_ids: [1, 2, 9], p_reason: "Seed rows for pilot", p_idempotency_key: KEY });
  assert.deepEqual(res.eligible, [1, 2]);
  assert.deepEqual(res.skipped.map((s) => [s.product_id, s.reason, s.knownReason]), [[9, "NO_VERIFIED_SOURCE", true]]);
  assert.equal(res.created.line_review, 6);
  assert.equal(res.preservedVerifiedRows, 0);
  assert.equal(res.replayed, false);
});

test("a server response that echoes a different list, or does not account for every id, is rejected", async () => {
  const wrong = harness(async (n, a) => ({ data: prepareResponse({ ids: [1, 2, 3], key: a.p_idempotency_key }) }));
  await assert.rejects(wrong.api.prepareStageRows({ productIds: [1, 2], reason: "Prepare rows", idempotencyKey: KEY }), /different product list/);
  const lossy = harness(async (n, a) => ({ data: prepareResponse({ ids: a.p_product_ids, eligible: [1], skipped: [], key: a.p_idempotency_key }) }));
  await assert.rejects(lossy.api.prepareStageRows({ productIds: [1, 2], reason: "Prepare rows", idempotencyKey: KEY }), /eligible \+ skipped/);
});

test("idempotency: same intent keeps one key until a definitive outcome; changed payload gets a new key", () => {
  let n = 0;
  const reg = createIdempotencyRegistry(() => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`);
  const a = prepareFingerprint([3, 1, 2], "Seed rows for pilot");
  const same = prepareFingerprint([1, 2, 3, 3], " Seed rows for pilot ");
  assert.equal(a, same);
  const k1 = reg.keyFor(a);
  assert.equal(reg.keyFor(same), k1, "after a timeout the same request replays with the same key");
  const changed = prepareFingerprint([1, 2, 3, 4], "Seed rows for pilot");
  assert.notEqual(reg.keyFor(changed), k1, "a changed request must not reuse the key");
  reg.release(a);
  assert.notEqual(reg.keyFor(a), k1, "after a definitive outcome a new intent gets a new key");
});

test("replayed and refused-key responses are surfaced, not hidden", async () => {
  const replay = harness(async (n, a) => ({ data: prepareResponse({ ids: a.p_product_ids, key: a.p_idempotency_key, replayed: true }) }));
  assert.equal((await replay.api.prepareStageRows({ productIds: [1], reason: "Prepare rows", idempotencyKey: KEY })).replayed, true);
  const refused = harness(async () => ({ error: { code: "22023", message: "INVALID_INPUT: idempotency key was already used with a different request" } }));
  await assert.rejects(refused.api.prepareStageRows({ productIds: [1], reason: "Prepare rows", idempotencyKey: KEY2 }), (e) => e instanceof ProgrammeRequestError && e.sqlstate === "22023");
});

/* ---------------------------------- supporting document ---------------------------------- */

const REG = {
  productId: 262,
  originalFileName: "karpooradi-shelf-life.pdf",
  mimeType: "application/pdf",
  fileSizeBytes: 1234,
  contentSha256: "a".repeat(64),
  expectedCurrentAssetId: null,
  reason: "Genuine shelf-life support from QA",
  idempotencyKey: KEY,
};

test("error classification: server class used; failure falls back safely, never recurses, never throws", async () => {
  let classifyCalls = 0;
  const { api } = harness(async (name) => {
    if (name === "rpc_eaushadhi_error_classify_v1") {
      classifyCalls += 1;
      return { error: { code: "XX000", message: "boom" } };
    }
    return { data: null };
  });
  const out = await api.classifyError(new ProgrammeRequestError("op", { message: "FOUR_EYES_SAME_PERSON: no", code: "P0001" }));
  assert.deepEqual([out.class, out.source], ["APPROVAL_CONFLICT", "fallback"]);
  assert.equal(classifyCalls, 1, "exactly one classification attempt, no recursion");
  const contract = await api.classifyError(new ProgrammeContractError("x", "y"));
  assert.equal(contract.class, "UNCLASSIFIED");
  assert.equal(classifyCalls, 1, "contract errors are not sent to the server");
  assert.equal(fallbackClassify("whatever", "42501").class, "PERMISSION_DENIED");
  assert.equal(fallbackClassify("???", null).class, "UNCLASSIFIED");
  assert.equal(describeErrorClass("NOPE").class, "UNCLASSIFIED");
  assert.match(issueReference("rpc_eaushadhi_x", new Date("2026-12-21T09:00:00Z"), () => 0.5), /^EA-RPCEAUSHADHI-20261221090000-8000$/);
});

test("retryable never means automatic retry: the adapter never calls a mutation twice", async () => {
  let n = 0;
  const { api } = harness(async () => { n += 1; return { error: { code: "P0001", message: "STALE_ROW_VERSION: x" } }; });
  await assert.rejects(api.prepareStageRows({ productIds: [1], reason: "A reason that is long enough", idempotencyKey: KEY }));
  assert.equal(n, 1);
});

test("role matrix: anon/viewer cannot edit, editor can, approver needs approver role, portal needs desktop app", () => {
  assert.equal(actorCanAct("edit", null).allowed, "unknown");
  assert.equal(actorCanAct("edit", { can_edit: false }).allowed, false);
  assert.equal(actorCanAct("edit", { can_edit: true }).allowed, true);
  assert.equal(actorCanAct("approve", { can_edit: true, is_approver: false }).allowed, false);
  assert.equal(actorCanAct("approve", { can_edit: true, is_approver: true }).allowed, true);
  assert.match(actorCanAct("approve", { can_edit: true, is_approver: true }).reason, /not be the person who last saved/);
  assert.equal(actorCanAct("portal", { can_edit: true }, { portalAvailable: false }).allowed, false);
  assert.match(actorCanAct("portal", { can_edit: true }, { portalAvailable: false }).reason, /desktop app/);
  assert.equal(actorCanAct("portal", { can_edit: true }, { portalAvailable: true }).allowed, true);
  assert.equal(actorCanAct(null, null).allowed, true);
});

test("a viewer-style 42501 refusal is a permission failure and sends no second request", async () => {
  const { api, calls } = harness(async () => ({ error: { code: "42501", message: "permission denied" } }));
  await assert.rejects(api.prepareStageRows({ productIds: [1], reason: "Prepare rows", idempotencyKey: KEY }));
  assert.equal(calls.length, 1);
  assert.equal((await api.classifyError(new ProgrammeRequestError("x", { message: "permission denied", code: "42501" }))).class, "PERMISSION_DENIED");
});

test("dates are shown in IST and never fabricated", () => {
  assert.match(formatIst("2026-12-21T09:00:00+00:00"), /21 Dec 2026, 14:30 IST/);
  assert.equal(formatIst(null), "Not available");
  assert.equal(formatIst("garbage"), "Not available");
});

test("the adapter has no path to forbidden actions: no submit, service role, direct table or native-save naming", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../public/shared/js/eaushadhi-programme-api.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /service_role|SERVICE_ROLE|supabase\.from\(|\.from\(["\x27]|rpc_eaushadhi_support|SaveData|SUBMIT\b/);
  assert.equal([...src.matchAll(/"(rpc_eaushadhi_[a-z_0-9]+)"/g)].map((m) => m[1]).sort().join(), ["rpc_eaushadhi_error_classify_v1", "rpc_eaushadhi_prepare_stage_rows_v1", "rpc_eaushadhi_product_inventory_v1", "rpc_eaushadhi_product_readiness_v1", "rpc_eaushadhi_programme_summary_v1"].join());
});

test("a Proprietary product needs exactly one product attachment (the approved copy); there is no shelf-life support document requirement", () => {
  const p = validateInventory(inventoryPage([proprietaryMissingCopy(77)])).items[0];
  assert.equal(describeNextAction(p.next_required_action).tab, "documents");
  assert.equal(p.attachment_status.required_count, 1);
  assert.equal(describeDocumentState(p.attachment_status.approved_product_copy).label, "Missing");
  assert.ok(!("shelf_life_support_document" in p.attachment_status) && !("supporting_document_detail" in p.attachment_status), "the retired support fields are not part of the contract");
  assert.equal(describeBlocker({ category: "MISSING_DATA", code: "SHELF_LIFE_SUPPORT_DOCUMENT_MISSING" }).known, false, "the retired blocker has no copy");
});

test("every blocker code seen in the live programme has plain staff guidance (live acceptance 2026-12-23)", () => {
  const liveCodes = ["APPROVED_FORMULATION_MISSING", "COMPOSITION_TITLE_MISSING", "CONTROLLED_DECLARATION_UNVERIFIED", "DISEASES_CONDITIONS_MISSING",
    "PHARMACOLOGICAL_ACTION_MISSING", "DOSAGE_FORM_MISSING", "MEDICINE_CLASS_MISSING", "SUBTYPE_MISSING", "SYSTEM_MISSING", "BLOCKING_RECONCILIATION_ISSUE"];
  for (const code of liveCodes) {
    const b = describeBlocker({ category: "MISSING_DATA", code });
    assert.equal(b.known, true, code);
    assert.ok(!/not described by this version/.test(b.action), code);
  }
});

test("prepare-data next step names the open part and does not pretend nothing exists (Product 148, live fine-tune 2026-12-23)", async () => {
  const M = await import("../public/shared/js/eaushadhi-programme-model.js");
  const started = M.describeNextAction("PREPARE_SOURCE_DATA", {
    product_details: { preparation_status: "IN_PREPARATION" },
    composition: { preparation_status: "IN_PREPARATION" },
    qc_register: { preparation_status: "NO_SOURCE" },
  });
  assert.equal(started.label, "Complete the data preparation");
  assert.match(started.detail, /Product Details: in preparation/);
  assert.match(started.detail, /QC Register: no source data yet/);
  const fresh = M.describeNextAction("PREPARE_SOURCE_DATA", { product_details: { preparation_status: "NOT_STARTED" }, composition: { preparation_status: "NOT_STARTED" }, qc_register: { preparation_status: "NO_SOURCE" } });
  assert.equal(fresh.label, "Prepare the source data");
  assert.equal(M.describeNextAction("PREPARE_SOURCE_DATA").label, "Prepare the source data");
  assert.equal(M.describeNextAction("PREPARE_SOURCE_DATA", { product_details: { preparation_status: "PREPARED" }, composition: { preparation_status: "PREPARED" }, qc_register: { preparation_status: "PREPARED" } }).detail, M.NEXT_ACTION_COPY.PREPARE_SOURCE_DATA.detail);
});
