/**
 * Contract tests for the canonical supporting-document client model (22 Dec 2026): strict validation of
 * attachment_status.supporting_document_detail, the state/detail agreement matrix, the rendered document card for each
 * role and condition, and proof that the old per-tab identity hint is gone. Mock data only; no network, no browser.
 * Run: node --test scripts/eaushadhi-client-support-document.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { ProgrammeContractError, validateInventory, validateReadiness } from "../public/shared/js/eaushadhi-programme-api.js";
import { describeBlocker, supportDocumentView } from "../public/shared/js/eaushadhi-programme-model.js";
import * as W from "../public/shared/js/eaushadhi-programme-workspace.js";
import { ACTOR, DIGEST_A, DIGEST_B, OTHER_ACTOR, inventoryPage, item, proprietaryMissingSupport, readinessWithDetail, supportCurrent, supportDetail, supportHistory } from "./eaushadhi-client-fixtures.mjs";

const prop = (state, detail, over = {}) => {
  const base = proprietaryMissingSupport(10);
  return readinessWithDetail({ ...base, ...over, attachment_status: { ...base.attachment_status, shelf_life_support_document: state, shelf_life_support_document_integrity: state } }, detail);
};
const classical = (detail = supportDetail({ applies: false })) => readinessWithDetail(item(3), detail);
const valid = (r) => validateReadiness(r, r.product_id);
const bad = (r, re) => assert.throws(() => valid(r), (e) => e instanceof ProgrammeContractError && (re ? re.test(e.message) : true));
const withCurrent = (over) => prop("REGISTERED_UNVERIFIED", supportDetail({ current: supportCurrent(over) }));
const omit = (o, k) => Object.fromEntries(Object.entries(o).filter(([key]) => key !== k));
const view = (r) => supportDocumentView(valid(r));

/* -------------------------------- strict validation -------------------------------- */
test("S1 full readiness requires the detail object; inventory and summary shapes stay unchanged", () => {
  const r = classical();
  const noDetail = { ...r, attachment_status: { ...r.attachment_status } };
  delete noDetail.attachment_status.supporting_document_detail;
  bad(noDetail, /supporting_document_detail missing/);
  const inv = validateInventory(inventoryPage([item(1), proprietaryMissingSupport(2)]));
  assert.equal(inv.items.length, 2);
  assert.equal("supporting_document_detail" in inv.items[0].attachment_status, false);
});

test("S2 every valid detail shape is accepted exactly as emitted", () => {
  for (const d of [
    supportDetail({ applies: false }),
    supportDetail({}),
    supportDetail({ applies: null, available: false, unavailable_reason: "CLASSIFICATION_UNCONFIRMED" }),
    supportDetail({ current: supportCurrent(), history: [supportHistory()] }),
    supportDetail({ current: supportCurrent({ original_file_name: null, file_size_bytes: null, claimed_sha256: null, registered_at: null, registered_by_user_id: null }) }),
    supportDetail({ history: Array.from({ length: 20 }, (_, i) => supportHistory({ asset_id: 100 + i })) }),
  ]) assert.doesNotThrow(() => valid(prop("MISSING", d)));
});

test("S3 missing, extra, null and mistyped fields fail closed", () => {
  const cur = supportCurrent();
  const cases = [
    ["detail is null", prop("MISSING", null)],
    ["detail is an array", prop("MISSING", [])],
    ["applies missing", prop("MISSING", omit(supportDetail({}), "applies"))],
    ["applies is a string", prop("MISSING", supportDetail({ applies: "true" }))],
    ["available not boolean", prop("MISSING", supportDetail({ available: "yes" }))],
    ["reason not text", prop("MISSING", supportDetail({ unavailable_reason: 4 }))],
    ["extra detail key", prop("MISSING", { ...supportDetail({}), path: "supporting-document/10/x.pdf" })],
    ["current extra key (storage path)", prop("MISSING", supportDetail({ current: { ...cur, storage_path: "supporting-document/10/x.pdf" } }))],
    ["current key missing", prop("MISSING", supportDetail({ current: omit(cur, "verified_at") }))],
    ["asset id zero", prop("MISSING", supportDetail({ current: { ...cur, asset_id: 0 } }))],
    ["asset id negative", prop("MISSING", supportDetail({ current: { ...cur, asset_id: -3 } }))],
    ["asset id fractional", prop("MISSING", supportDetail({ current: { ...cur, asset_id: 5001.5 } }))],
    ["asset id beyond safe range (never rounded)", prop("MISSING", supportDetail({ current: { ...cur, asset_id: 2 ** 53 } }))],
    ["asset id is a string", prop("MISSING", supportDetail({ current: { ...cur, asset_id: "5001" } }))],
    ["digest not hex", prop("MISSING", supportDetail({ current: { ...cur, claimed_sha256: "zz".repeat(32) } }))],
    ["digest wrong length", prop("MISSING", supportDetail({ current: { ...cur, claimed_sha256: "ab" } }))],
    ["verified digest invalid", prop("MISSING", supportDetail({ current: { ...cur, verified_sha256: "nothex" } }))],
    ["size negative", prop("MISSING", supportDetail({ current: { ...cur, file_size_bytes: -1 } }))],
    ["size fractional", prop("MISSING", supportDetail({ current: { ...cur, file_size_bytes: 1.5 } }))],
    ["verified size negative", prop("MISSING", supportDetail({ current: { ...cur, verified_size_bytes: -9 } }))],
    ["timestamp invalid", prop("MISSING", supportDetail({ current: { ...cur, registered_at: "yesterday" } }))],
    ["uuid invalid", prop("MISSING", supportDetail({ current: { ...cur, registered_by_user_id: "u1" } }))],
    ["history not an array", prop("MISSING", supportDetail({ history: {} }))],
    ["history longer than 20", prop("MISSING", supportDetail({ history: Array.from({ length: 21 }, (_, i) => supportHistory({ asset_id: 100 + i })) }))],
    ["history entry extra key", prop("MISSING", supportDetail({ history: [{ ...supportHistory(), bucket: "eaushadhi-evidence" }] }))],
    ["history asset id invalid", prop("MISSING", supportDetail({ history: [supportHistory({ asset_id: 0 })] }))],
    ["history timestamp invalid", prop("MISSING", supportDetail({ history: [supportHistory({ superseded_at: "x" })] }))],
  ];
  for (const [name, r] of cases) assert.throws(() => valid(r), ProgrammeContractError, name);
});

/* -------------------------------- state/detail agreement -------------------------------- */
test("S4 applies is Proprietary/Classical/unconfirmed and unknown never reads as Classical", () => {
  assert.equal(view(classical()).mode, "not-required");
  assert.equal(view(classical()).canRegister, false);
  const unknown = view(prop("MISSING", supportDetail({ applies: null, available: false, unavailable_reason: "CLASSIFICATION_UNCONFIRMED" })));
  assert.equal(unknown.mode, "unavailable");
  assert.equal(unknown.applies, null);
  assert.equal(unknown.reason, "CLASSIFICATION_UNCONFIRMED");
  assert.equal(unknown.canRegister, false);
  assert.equal(view(prop("MISSING", supportDetail({}))).mode, "missing");
});

test("S5 every unavailable reason, an unknown reason and any current/history on an unavailable detail all fail closed", () => {
  for (const reason of ["SCOPE_UNCONFIRMED", "CLASSIFICATION_UNCONFIRMED", "CURRENT_MAPPING_CONFLICT", "ASSET_UNAVAILABLE", "INTEGRITY_UNAVAILABLE"]) {
    const v = view(prop("MISSING", supportDetail({ available: false, unavailable_reason: reason })));
    assert.deepEqual([v.mode, v.reason, v.canRegister, v.canVerify, v.current], ["unavailable", reason, false, false, null]);
  }
  const unk = view(prop("MISSING", supportDetail({ available: false, unavailable_reason: "SOMETHING_NEW" })));
  assert.deepEqual([unk.mode, unk.reason, unk.canRegister], ["unavailable", "UNRECOGNISED", false]);
  assert.equal(view(prop("MISSING", supportDetail({ available: false, unavailable_reason: "ASSET_UNAVAILABLE", current: supportCurrent() }))).reason, "DETAIL_CONTRADICTION");
  assert.equal(view(prop("MISSING", supportDetail({ available: false, unavailable_reason: "ASSET_UNAVAILABLE", history: [supportHistory()] }))).reason, "DETAIL_CONTRADICTION");
});

test("S6 contradictions between the canonical state and the detail make the document unavailable", () => {
  const contradictions = [
    prop("MISSING", supportDetail({ current: supportCurrent() })), // state says missing but a current exists
    prop("REGISTERED_UNVERIFIED", supportDetail({})), // state says registered but there is no current
    prop("NOT_REQUIRED", supportDetail({})), // applies true but state not required
    prop("MISSING", supportDetail({ applies: false })), // applies false but state missing
    classical(supportDetail({ applies: false, current: supportCurrent() })),
    prop("INACTIVE", supportDetail({ current: supportCurrent() })),
    prop("SOME_NEW_STATE", supportDetail({ current: supportCurrent() })),
    prop("MISSING", supportDetail({ unavailable_reason: "ASSET_UNAVAILABLE" })), // available true with a reason
    prop("MISSING", supportDetail({ applies: null })), // available true with unknown applicability
  ];
  for (const r of contradictions) {
    const v = view(r);
    assert.deepEqual([v.mode, v.reason, v.canRegister, v.canVerify], ["unavailable", "DETAIL_CONTRADICTION", false, false]);
  }
});

test("S7 first registration expects no current document; a replacement expects the exact current id", () => {
  const first = view(prop("MISSING", supportDetail({})));
  assert.deepEqual([first.canRegister, first.firstRegistration, first.expectedAssetId], [true, true, null]);
  const cur = view(withCurrent({ asset_id: 7777 }));
  assert.deepEqual([cur.canRegister, cur.firstRegistration, cur.expectedAssetId, cur.canVerify], [true, false, 7777, true]);
  // history never makes anything actionable
  const histOnly = view(prop("MISSING", supportDetail({ history: [supportHistory({ asset_id: 1 })] })));
  assert.deepEqual([histOnly.expectedAssetId, histOnly.canVerify, histOnly.current], [null, false, null]);
});

test("S8 identity conflicts block registration and replacement even when applies is true", () => {
  const conflict = { category: "IDENTITY", code: "LICENSED_SYSTEM_OF_MEDICINE_CONFLICT" };
  const v = view(prop("MISSING", supportDetail({}), { overall_status: "IDENTITY_CONFLICT", blockers: [conflict] }));
  assert.deepEqual([v.mode, v.identityConflict, v.canRegister], ["missing", true, false]);
  const v2 = view({ ...withCurrent({}), overall_status: "IDENTITY_CONFLICT", blockers: [conflict] });
  assert.deepEqual([v2.identityConflict, v2.canRegister], [true, false]);
  // an IDENTITY blocker alone is enough (the server status may differ)
  assert.equal(view(prop("MISSING", supportDetail({}), { blockers: [conflict] })).canRegister, false);
});

test("S9 verification evidence is trusted only when the canonical state is VERIFIED and all four fields exist", () => {
  const full = { verified_at: "2026-12-21T09:30:00+00:00", verified_by_user_id: OTHER_ACTOR, verified_sha256: DIGEST_A, verified_size_bytes: 22 };
  const ok = view(prop("VERIFIED", supportDetail({ current: supportCurrent(full) })));
  assert.deepEqual([ok.provenance, ok.verified.byUserId, ok.canVerify], ["trusted", OTHER_ACTOR, false]);
  // legitimately nullable provenance (none of the four supplied) stays explicitly unavailable; the authoritative state is kept
  const none = view(prop("VERIFIED", supportDetail({ current: supportCurrent() })));
  assert.deepEqual([none.mode, none.provenance, none.verified, none.stateCode], ["current", "unavailable", null, "VERIFIED"]);
  // verified_* present but the canonical state is not VERIFIED: never presented as trusted
  const stale = view(prop("REGISTERED_UNVERIFIED", supportDetail({ current: supportCurrent(full) })));
  assert.deepEqual([stale.provenance, stale.verified], ["none", null]);
  for (const st of ["BYTES_MISMATCH", "OBJECT_MISSING", "OBJECT_CHANGED"]) assert.equal(view(prop(st, supportDetail({ current: supportCurrent(full) }))).provenance, "none", st);
  assert.equal(view(prop("OBJECT_CHANGED", supportDetail({ current: supportCurrent() }))).canVerify, true);
  assert.equal(view(prop("BYTES_MISMATCH", supportDetail({ current: supportCurrent() }))).canVerify, false);
});

test("S10 the two licensed-identity conflict blockers have plain wording", () => {
  for (const code of ["LICENSED_CLASSIFICATION_CONFLICT", "LICENSED_SYSTEM_OF_MEDICINE_CONFLICT"]) {
    const d = describeBlocker({ category: "IDENTITY", code });
    assert.equal(d.known, true, code);
    assert.doesNotMatch(d.label, /LICENSED_/);
    assert.match(d.action, /exactly one|more than one/);
  }
});

/* -------------------------------- rendered card -------------------------------- */
const html = (r, ui = {}) => W.documentsHtml(valid(r), { canEdit: true, fresh: true, userId: ACTOR, doc: {}, busy: false, ...ui });
const supportCard = (h) => h.slice(h.indexOf('data-testid="support-card"'), h.indexOf("QC test report"));

test("S11 a viewer sees the same evidence as an editor but no mutation control", () => {
  const r = prop("VERIFIED", supportDetail({ current: supportCurrent({ verified_at: "2026-12-21T09:30:00+00:00", verified_by_user_id: OTHER_ACTOR, verified_sha256: DIGEST_A, verified_size_bytes: 22 }), history: [supportHistory()] }));
  const viewer = supportCard(html(r, { canEdit: false }));
  const editor = supportCard(html(r, { canEdit: true }));
  for (const h of [viewer, editor]) {
    assert.match(h, /support-document\.pdf/);
    assert.match(h, /aaaaaaaaaaaa/);
    assert.match(h, /older-study\.pdf/);
    assert.match(h, /by a colleague/);
  }
  assert.doesNotMatch(viewer, /data-eap-doc=|type="file"|<textarea/);
  assert.match(viewer, /view-only/);
  assert.match(editor, /data-eap-doc="register"/);
});

test("S12 registered but unverified: byte check is offered to an editor against the current document only", () => {
  const h = supportCard(html(withCurrent({})));
  assert.match(h, /data-eap-doc="verify"/);
  assert.match(h, /Not verified/);
  assert.doesNotMatch(supportCard(html(prop("VERIFIED", supportDetail({ current: supportCurrent({ verified_at: "2026-12-21T09:30:00+00:00", verified_by_user_id: ACTOR, verified_sha256: DIGEST_A, verified_size_bytes: 22 }) })))), /data-eap-doc="verify"/);
});

test("S13 VERIFIED without provenance says the evidence is not available and invents nothing", () => {
  const h = supportCard(html(prop("VERIFIED", supportDetail({ current: supportCurrent() }))));
  assert.match(h, /evidence of who checked it, when, and the checked size and digest is not available/);
  assert.doesNotMatch(h, /by you|by a colleague/);
});

test("S14 unavailable and unconfirmed never offer an action and never say Classical", () => {
  for (const reason of ["SCOPE_UNCONFIRMED", "CLASSIFICATION_UNCONFIRMED", "CURRENT_MAPPING_CONFLICT", "ASSET_UNAVAILABLE", "INTEGRITY_UNAVAILABLE"]) {
    const h = supportCard(html(prop("MISSING", supportDetail({ applies: reason === "CLASSIFICATION_UNCONFIRMED" ? null : true, available: false, unavailable_reason: reason }))));
    assert.match(h, /data-testid="support-unavailable"/);
    assert.doesNotMatch(h, /data-eap-doc=|type="file"|Not required|data-support-mode="not-required"/);
  }
});

test("S15 identity conflict explains itself and offers no registration; first registration is offered otherwise", () => {
  const conflict = { category: "IDENTITY", code: "LICENSED_CLASSIFICATION_CONFLICT" };
  const h = supportCard(html(prop("MISSING", supportDetail({}), { overall_status: "IDENTITY_CONFLICT", blockers: [conflict] })));
  assert.match(h, /data-testid="doc-identity-conflict"/);
  assert.match(h, /classification conflict/);
  assert.doesNotMatch(h, /data-eap-doc="register"|type="file"/);
  assert.match(supportCard(html(prop("MISSING", supportDetail({})))), /data-eap-doc="register"/);
});

test("S16 history shows up to 20 prior versions, distinguishes empty, and is never actionable", () => {
  const twenty = Array.from({ length: 20 }, (_, i) => supportHistory({ asset_id: 100 + i, original_file_name: `old-${i}.pdf` }));
  const h = supportCard(html(withCurrent({}) && prop("REGISTERED_UNVERIFIED", supportDetail({ current: supportCurrent(), history: twenty }))));
  assert.equal((h.match(/old-\d+\.pdf/g) || []).length, 20);
  assert.match(h, /Up to the 20 most recent/);
  assert.doesNotMatch(h.slice(h.indexOf("doc-history-list")), /data-eap-doc=/);
  assert.match(supportCard(html(prop("MISSING", supportDetail({})))), /No earlier versions of this document are recorded/);
});

test("S17 names and reasons are escaped; no raw storage detail is rendered", () => {
  const h = html(withCurrent({ original_file_name: "<img src=x onerror=alert(1)>.pdf" }));
  assert.doesNotMatch(h, /<img src=x/);
  assert.match(h, /&lt;img src=x/);
  assert.doesNotMatch(h, /storage_path|storage_object|bucket|object_version|signedUrl|https?:\/\//);
});

test("S18 an unresolved registration attempt freezes the editor and offers only the status check until replay is proven safe", () => {
  const input = Object.freeze({ productId: 10, originalFileName: "new.pdf", mimeType: "application/pdf", fileSizeBytes: 22, contentSha256: DIGEST_B, expectedCurrentAssetId: null, reason: "Stability study for shelf life" });
  const mk = (outcome) => supportCard(html(prop("MISSING", supportDetail({})), { doc: { attempt: { input, outcome } } }));
  const unknown = mk(null);
  assert.match(unknown, /data-eap-doc="reconcile"/);
  assert.match(unknown, /data-eap-doc="replay" disabled/);
  assert.match(unknown, /<textarea[^>]* disabled/);
  assert.match(unknown, /id="eapSupportFile"[^>]* disabled/);
  assert.match(mk({ kind: "REPLAYABLE" }), /data-eap-doc="replay"  *>|data-eap-doc="replay" >|data-eap-doc="replay" [^d]/);
  assert.match(mk({ kind: "COMPETING" }), /data-eap-doc="close-attempt"/);
  assert.match(mk({ kind: "OBSERVED" }), /registered but not verified/);
});

/* -------------------------------- the old workaround is gone -------------------------------- */
test("S19 no session hint, memo or remembered document identity remains in the programme client", () => {
  const read = (f) => readFileSync(new URL(`../public/shared/js/${f}`, import.meta.url), "utf8");
  for (const f of ["eaushadhi-programme-ui.js", "eaushadhi-programme-workspace.js", "eaushadhi-programme-model.js", "eaushadhi-programme-api.js"]) {
    const src = read(f);
    assert.doesNotMatch(src, /readHint|writeHint|docMemo|HINT_PREFIX|hintKey|ui\.registered|S\.ws\.registered|expectedAsset\(/, f);
    assert.doesNotMatch(src, /sessionStorage\.(getItem|setItem)|localStorage/, f);
    assert.doesNotMatch(src, /no read endpoint for them yet|cannot tell which file is registered/i, f);
  }
  // the only remaining mention of the legacy key is its deletion
  const ui = read("eaushadhi-programme-ui.js").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const uses = [...ui.matchAll(/sessionStorage[^\n]*/g)].map((m) => m[0]);
  assert.ok(uses.length && uses.every((u) => /Object\.keys\(window\.sessionStorage\)|removeItem/.test(u)), uses.join(" | "));
  assert.doesNotMatch(ui, /isProprietary|classification\)\.toLowerCase|\.classification\s*===/);
});

test("S20 partial or mismatching verification metadata is a contradiction: no evidence, no action, no trusted provenance; state is kept", () => {
  const full = { verified_at: "2026-12-21T09:30:00+00:00", verified_by_user_id: OTHER_ACTOR, verified_sha256: DIGEST_A, verified_size_bytes: 22 };
  const contradiction = (v, why) => {
    assert.equal(v.mode, "unavailable", why);
    assert.equal(v.reason, "DETAIL_CONTRADICTION", why);
    assert.deepEqual([v.provenance, v.verified, v.canRegister, v.canVerify, v.current], ["none", null, false, false, null], why);
    assert.equal(v.stateCode, "VERIFIED", why + ": the authoritative state is preserved");
  };
  for (const k of Object.keys(full)) contradiction(view(prop("VERIFIED", supportDetail({ current: supportCurrent({ ...full, [k]: null }) }))), `partial: ${k} missing`);
  contradiction(view(prop("VERIFIED", supportDetail({ current: supportCurrent({ ...full, verified_sha256: DIGEST_B }) }))), "checked digest differs from the registered digest");
  contradiction(view(prop("VERIFIED", supportDetail({ current: supportCurrent({ ...full, verified_size_bytes: 23 }) }))), "checked size differs from the registered size");
  contradiction(view(prop("VERIFIED", supportDetail({ current: supportCurrent({ ...full, claimed_sha256: null }) }))), "complete evidence but no registered digest to compare with");
  contradiction(view(prop("VERIFIED", supportDetail({ current: supportCurrent({ ...full, file_size_bytes: null }) }))), "complete evidence but no registered size to compare with");
  // the rendered card offers nothing for a contradiction, for an editor
  const out = html(prop("VERIFIED", supportDetail({ current: supportCurrent({ ...full, verified_sha256: DIGEST_B }) })));
  assert.equal(/data-eap-doc="(verify|register|choose)"/.test(out), false);
  assert.equal(/data-testid="doc-name"/.test(out), false);
  assert.match(out, /do not agree with the status/);
});

test("S21 history contradictions: false applicability with history, duplicate ids, and the current document listed as its own history", () => {
  const dup = view(prop("MISSING", supportDetail({ history: [supportHistory({ asset_id: 4001 }), supportHistory({ asset_id: 4001 })] })));
  assert.deepEqual([dup.mode, dup.reason, dup.canRegister], ["unavailable", "DETAIL_CONTRADICTION", false]);
  const own = view(prop("REGISTERED_UNVERIFIED", supportDetail({ current: supportCurrent({ asset_id: 5001 }), history: [supportHistory({ asset_id: 5001 })] })));
  assert.deepEqual([own.mode, own.reason, own.canVerify, own.canRegister], ["unavailable", "DETAIL_CONTRADICTION", false, false]);
  const notRequired = view(classical(supportDetail({ applies: false, history: [supportHistory()] })));
  assert.deepEqual([notRequired.mode, notRequired.reason], ["unavailable", "DETAIL_CONTRADICTION"]);
  assert.equal(view(classical()).mode, "not-required");
  // distinct earlier versions remain fine
  assert.equal(view(prop("REGISTERED_UNVERIFIED", supportDetail({ current: supportCurrent(), history: [supportHistory({ asset_id: 4001 }), supportHistory({ asset_id: 4002 })] }))).mode, "current");
});
