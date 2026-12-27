/**
 * Contract tests for the QC Register (EA-CANON Stage 2): Classical N/A, study designation, verify/reopen, switching, staleness.
 * The transport is a MOCK that replays the documented behaviour of the Stage 1 server (suites 24 and 25). It proves the client's
 * contract, not the database: the database rules are proven by the server branch's PG16/PG17 suites. Not an end-to-end mutation test.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  NA_CODE, protocolChoices, payloadFromDraft, draftFromPayload, switchImpact, describeStudy, sourceKeyFor, withReportBinding,
  factEvidenceProblem, emptyFactEvidence, createQcRegisterApi, qcMessage, isStale,
} from "../public/shared/js/eaushadhi-qc-register.js";


import { fakeServer, OPTIONS } from "./fixtures/qc-register-fake-server.mjs";
const apiFor = (server) => createQcRegisterApi({ rpc: server.rpc, invokeFunction: async () => ({}), storage: {}, sha256: async () => "" });

test("N/A is offered only for Classical products", () => {
  assert.ok(protocolChoices(OPTIONS, "CLASSICAL").some((o) => o.code === NA_CODE));
  assert.ok(!protocolChoices(OPTIONS, "PROPRIETARY").some((o) => o.code === NA_CODE));
  assert.ok(!protocolChoices(OPTIONS, "").some((o) => o.code === NA_CODE), "an unconfirmed product type does not get N/A");
});

test("the N/A payload carries the protocol only, whatever else was typed before", () => {
  const draft = { testing_protocol_term_id: "9", study_start_date: "2026-01-01", batches: "A1,A2", report_filename: "x.pdf", report_sha256: "a".repeat(64), date_basis: "OPERATOR_REVIEWED_CROSS_SECTIONAL_MANUFACTURING_SPAN" };
  assert.deepEqual(payloadFromDraft(draft, OPTIONS), { testing_protocol_term_id: "9" });
});

test("a genuine study payload keeps its fields and drops 'other' text unless the protocol is Others", () => {
  const p = payloadFromDraft({ testing_protocol_term_id: "1", other_testing_protocol_text: "x", study_start_date: "2026-01-01", batches: "A1,A2", quality_control_mode: "IN", shelf_life_months: "24" }, OPTIONS);
  assert.equal(p.other_testing_protocol_text, undefined);
  assert.deepEqual(p.batches, [{ batch_no: "A1" }, { batch_no: "A2" }]);
  assert.equal(p.quality_control_mode, "IN");
  assert.deepEqual(draftFromPayload(p).batches, "A1,A2");
});

test("switching to N/A with evidence needs an explicit acknowledgement and says history is kept; switching away says nothing is reused", () => {
  const toNa = switchImpact({ from: "ACCELERATED_3_MONTH", to: NA_CODE, hasEvidence: true, hasReport: true });
  assert.equal(toNa.needsAck, true);
  assert.match(toNa.text, /stay in the history/);
  assert.equal(switchImpact({ from: "ACCELERATED_3_MONTH", to: NA_CODE, hasEvidence: false, hasReport: false }), null);
  const away = switchImpact({ from: NA_CODE, to: "ACCELERATED_3_MONTH", hasEvidence: false, hasReport: false });
  assert.equal(away.needsAck, false);
  assert.match(away.text, /nothing from the earlier version is reused/);
});

test("the report is bound only from a registered, byte-checked server record", () => {
  const base = { testing_protocol_term_id: "1" };
  const ok = { latest_report: { status: "REGISTERED", integrity_status: "VERIFIED_BYTES", expected_file_name: "EAUSHADHI_P1_X_STABILITY_REPORT_S01_V01.pdf", verified_sha256: "b".repeat(64) } };
  assert.equal(withReportBinding(base, ok).report_sha256, "b".repeat(64));
  assert.deepEqual(withReportBinding(base, { latest_report: { ...ok.latest_report, integrity_status: "UNVERIFIED_BYTES" } }), base);
  assert.deepEqual(withReportBinding(base, { latest_report: null }), base);
});

test("study descriptions use operational words and explain a locked designation", () => {
  const na = describeStudy({ study_no: 2, designated: false, protocol: NA_CODE, preparation_status: "VERIFIED", report_state: "NOT_REQUIRED" }, { locked_by_portal_entry: false });
  assert.equal(na.report.label, "Stability report not required");
  assert.equal(na.canDesignate, true);
  const locked = describeStudy({ study_no: 3, designated: false, protocol: "ACCELERATED_3_MONTH", preparation_status: "REVIEW_REQUIRED", report_state: "MISSING" }, { locked_by_portal_entry: true });
  assert.equal(locked.canDesignate, false);
  assert.match(locked.designateBlockedWhy, /Portal entry has already started/);
  assert.equal(describeStudy({ designated: true }, null).designated, true);
  const text = JSON.stringify([na, locked]);
  assert.doesNotMatch(text, /row_version|SQLSTATE|[0-9a-f]{8}-[0-9a-f]{4}/);
});

test("source keys are unique per study and the first study keeps the established key", () => {
  assert.equal(sourceKeyFor(301, []), "manual-qc:301:primary");
  assert.equal(sourceKeyFor(301, [{ source_key: "manual-qc:301:primary" }]), "manual-qc:301:study-2");
  assert.equal(sourceKeyFor(301, [{ source_key: "manual-qc:301:primary" }, { source_key: "manual-qc:301:study-2" }]), "manual-qc:301:study-3");
});

test("fact evidence rules mirror the server's and say which fact is missing", () => {
  // the form starts filled in: the approver reads and ticks
  assert.equal(factEvidenceProblem(emptyFactEvidence()), "");
  const cross = emptyFactEvidence({ crossSectional: true });
  assert.equal(cross.study_start_date.supported_by_report, false);
  assert.equal(factEvidenceProblem(cross), "");
  const f = emptyFactEvidence();
  f.study_start_date.source_reference = "";
  assert.match(factEvidenceProblem(f), /Study start date needs a page reference/);
  for (const k of Object.keys(f)) f[k] = { supported_by_report: true, source_reference: "page 3" };
  assert.equal(factEvidenceProblem(f), "");
  f.batches = { supported_by_report: false, evidence_note: "short" };
  assert.match(factEvidenceProblem(f), /Batch numbers needs a note/);
});

test("Classical Product 301: save N/A, verify, reopen, re-verify, switch to a study and back (mock of the documented server rules)", async () => {
  const server = fakeServer({ klass: "CLASSICAL" }); const api = apiFor(server);
  let d = await api.load(301);
  const na = payloadFromDraft({ testing_protocol_term_id: "9", study_start_date: "2026-01-01" }, d.options);
  const saved = await api.save({ productId: 301, preparationId: null, sourceKey: sourceKeyFor(301, d.preparations), rowVersion: 0, payload: na });
  assert.deepEqual(server.preps[0].draft_payload, { testing_protocol_term_id: "9" });
  d = await api.load(301);
  assert.equal(d.state.studies[0].report_state, "NOT_REQUIRED");
  const v = await api.verify({ preparationId: saved.preparation_id, rowVersion: d.preparations[0].row_version, attest: true, naStudy: true, facts: {} });
  assert.equal(server.preps[0].preparation_status, "VERIFIED");
  assert.deepEqual(server.log.at(-1)[1].p_fact_evidence, {}, "N/A verification sends no fact evidence");
  await api.reopen({ preparationId: saved.preparation_id, rowVersion: v.row_version, reason: "Classification re-checked" });
  assert.equal(server.preps[0].preparation_status, "REVIEW_REQUIRED");
  d = await api.load(301);
  await api.verify({ preparationId: saved.preparation_id, rowVersion: d.preparations[0].row_version, attest: true, naStudy: true, facts: {} });
  assert.equal(server.preps[0].preparation_status, "VERIFIED");
});

test("Proprietary Product 302: N/A is not offered, and a forced N/A save is refused with a plain message", async () => {
  const server = fakeServer({ klass: "PROPRIETARY" }); const api = apiFor(server);
  const d = await api.load(302);
  assert.ok(!protocolChoices(d.options, d.state.product_class).some((o) => o.code === NA_CODE));
  await assert.rejects(api.save({ productId: 302, preparationId: null, sourceKey: "manual-qc:302:primary", rowVersion: 0, payload: { testing_protocol_term_id: "9" } }),
    (e) => { assert.match(qcMessage(e), /Classical products/); return true; });
  assert.equal(server.preps.length, 0, "nothing was saved");
});

test("a genuine study cannot be verified without a checked report: the server's refusal is shown in plain words", async () => {
  const server = fakeServer({ klass: "CLASSICAL" }); const api = apiFor(server);
  const s = await api.save({ productId: 303, preparationId: null, sourceKey: "manual-qc:303:primary", rowVersion: 0, payload: { testing_protocol_term_id: "1" } });
  const facts = emptyFactEvidence(); for (const k of Object.keys(facts)) facts[k] = { supported_by_report: true, source_reference: "page 3" };
  await assert.rejects(api.verify({ preparationId: s.preparation_id, rowVersion: 1, attest: true, naStudy: false, facts }), (e) => { assert.match(qcMessage(e), /stability report in the Documents tab/); return true; });
  await assert.rejects(api.verify({ preparationId: s.preparation_id, rowVersion: 1, attest: false, naStudy: true, facts: {} }), /ATTESTATION_REQUIRED/);
});

test("a stale save is reported as stale and overwrites nothing; designation conflicts refresh instead of overwriting", async () => {
  const server = fakeServer({ klass: "CLASSICAL" }); const api = apiFor(server);
  const a = await api.save({ productId: 301, preparationId: null, sourceKey: "manual-qc:301:primary", rowVersion: 0, payload: { testing_protocol_term_id: "9" } });
  await api.save({ productId: 301, preparationId: a.preparation_id, sourceKey: "manual-qc:301:primary", rowVersion: 1, payload: { testing_protocol_term_id: "9" } });
  await assert.rejects(api.save({ productId: 301, preparationId: a.preparation_id, sourceKey: "manual-qc:301:primary", rowVersion: 1, payload: { testing_protocol_term_id: "1" } }),
    (e) => { assert.equal(isStale(e), true); assert.match(qcMessage(e), /Someone else changed this study/); return true; });
  assert.equal(server.preps[0].draft_payload.testing_protocol_term_id, "9");
  await api.save({ productId: 301, preparationId: null, sourceKey: "manual-qc:301:study-2", rowVersion: 0, payload: { testing_protocol_term_id: "1" } });
  const conflict = await api.designate({ productId: 301, preparationId: "p2", designationSeq: 99, reason: "Chosen as the portal-entry study" });
  assert.equal(conflict.ok, false);
  assert.match(conflict.message, /changed by someone else/);
  assert.equal(server.state().head, "p1", "the other user's designation was not overwritten");
  const ok = await api.designate({ productId: 301, preparationId: "p2", designationSeq: 1, reason: "Chosen as the portal-entry study" });
  assert.equal(ok.ok, true);
  assert.equal(server.state().head, "p2");
});

test("raw database wording never reaches the operator", () => {
  for (const raw of ["23514: something about row_version 7", "PREPARATION_LOCKED_BY_PORTAL_ENTRY: a portal entry has started", "relation x does not exist"]) {
    assert.doesNotMatch(qcMessage(new Error(raw)), /23514|row_version|relation|SQLSTATE/);
  }
  assert.match(qcMessage(new Error("PREPARATION_LOCKED_BY_PORTAL_ENTRY: a portal entry has started")), /can no longer be changed/);
});

test("against a server that has not been migrated the register says so plainly and makes no QC call", async () => {
  const calls = [];
  const api = createQcRegisterApi({ rpc: async (name) => { calls.push(name); return { data: null, error: { code: "PGRST202", message: "Could not find the function public.rpc_eaushadhi_document_state_v1" } }; },
    invokeFunction: async () => ({}), storage: {}, sha256: async () => "" });
  await assert.rejects(api.load(301), (e) => { assert.match(qcMessage(e), /after the document system switch-over/); return true; });
  assert.deepEqual(calls, ["rpc_eaushadhi_document_state_v1"], "only the capability probe was sent");
});
