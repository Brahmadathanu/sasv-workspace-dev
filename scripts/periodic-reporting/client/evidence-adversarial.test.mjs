// Independent material evidence: every reconciliation failure fails closed with a precise CONFLICT reason. Synthetic payloads only.
// Run: node --test scripts/periodic-reporting/client/evidence-adversarial.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createMock } from "./mock-server.mjs";
import { createReportApi } from "../../../public/shared/js/periodic-reporting-api.js";
import * as C from "../../../public/shared/js/periodic-reporting-contract.js";
import * as E from "../../../public/shared/js/periodic-reporting-evidence.js";

const mk = (o) => { const m = createMock(o); return createReportApi({ getToken: async () => "t", transport: m.transport }); };
const full = async (o = {}) => (await mk(o).document("weekly", C.defaultEnd("weekly"))).doc;
const mutate = (doc, fn) => { const d = JSON.parse(JSON.stringify(doc)); fn(d.sections.material_shortages.data.independent_material_evidence); return d; };
const conflict = (doc, re, label) => { const ev = E.independentEvidence(doc); assert.equal(ev.status, "CONFLICT", label); assert.match(ev.why, re, label); assert.equal(E.evidenceStatements(ev).length, 0, `${label}: no narrative from a conflicting payload`); assert.equal(E.statusRows(ev).length, 0); assert.equal(E.missingBasisRows(ev, doc), null); assert.equal(E.evidenceRowsAll(ev, doc), null); assert.equal(E.evidenceTable(ev), null); };

test("a valid full payload is accepted and every reconciliation is exact", async () => {
  const doc = await full(), ev = E.independentEvidence(doc);
  assert.equal(ev.status, "OK"); assert.equal(ev.rowsIncluded, true); assert.equal(ev.missing.length, ev.missingEither); assert.equal(ev.rows.length, ev.active);
  const prev = E.independentEvidence(await full({ evidence: "preview" }));
  assert.equal(prev.status, "OK"); assert.equal(prev.rows, null, "a preview carries counts and the missing-basis list, not rows"); assert.equal(prev.missing.length, prev.missingEither);
});

test("missing_basis: length disagreement, absence, malformed, duplicate, unkeyed or wrong-stage entries all fail closed", async () => {
  const doc = await full(), ev = E.independentEvidence(doc);
  assert.ok(ev.missingEither >= 2, "the fixture has missing-basis batches to tamper with");
  conflict(mutate(doc, (e) => { e.missing_basis = e.missing_basis.slice(1); }), /missing-basis list has \d+ batch.* stage counts say/, "one fewer");
  conflict(mutate(doc, (e) => { e.missing_basis = [...e.missing_basis, { ...e.missing_basis[0] }]; }), /missing-basis list has/, "one more");
  conflict(mutate(doc, (e) => { delete e.missing_basis; }), /missing-basis list was not supplied/, "absent");
  conflict(mutate(doc, (e) => { e.missing_basis = null; }), /missing-basis list was not supplied/, "null");
  conflict(mutate(doc, (e) => { e.missing_basis[0] = "x"; }), /malformed entry/, "malformed entry");
  conflict(mutate(doc, (e) => { e.missing_basis[1] = { ...e.missing_basis[0] }; }), /named the same batch twice/, "duplicate key");
  conflict(mutate(doc, (e) => { e.missing_basis[0].batch_number = ""; }), /without a product and batch/, "no batch");
  conflict(mutate(doc, (e) => { e.missing_basis[0].product_id = null; }), /without a product and batch/, "no product");
  conflict(mutate(doc, (e) => { e.missing_basis[0].primary_state = "NOPE"; }), /stage this report does not recognise/, "unknown stage");
  const other = ["NOT_INITIATED", "WIP", "FG_BULK", "BOTTLED", "MIXED"].find((s) => s !== doc.sections.material_shortages.data.independent_material_evidence.missing_basis[0].primary_state);
  conflict(mutate(doc, (e) => { e.missing_basis[0].primary_state = other; }), /does not match the .* stage count/, "right length, wrong stage");
});

test("the complete export: a dropped, short, long, duplicated, unkeyed or inconsistent rows array fails the whole evidence closed", async () => {
  const doc = await full();
  conflict(mutate(doc, (e) => { delete e.rows; }), /announced but not supplied/, "announced, absent");
  conflict(mutate(doc, (e) => { e.rows = e.rows.slice(1); }), /export has \d+ rows for \d+ active/, "short");
  conflict(mutate(doc, (e) => { e.rows = [...e.rows, { ...e.rows[0] }]; }), /export has/, "long");
  conflict(mutate(doc, (e) => { e.rows[1] = { ...e.rows[0] }; }), /named the same batch twice/, "duplicate key, right length");
  conflict(mutate(doc, (e) => { e.rows[0].product_id = null; }), /without a product and batch/, "no product");
  conflict(mutate(doc, (e) => { e.rows[0].primary_state = "NOPE"; }), /stage this report does not recognise/, "unknown stage");
  conflict(mutate(doc, (e) => { const st = ["NOT_INITIATED", "WIP", "FG_BULK", "BOTTLED", "MIXED"]; e.rows[0].primary_state = st[(st.indexOf(e.rows[0].primary_state) + 1) % st.length]; }), /does not match the .* stage count/, "a row in the wrong stage");
  conflict(mutate(doc, (e) => { e.rows_included = false; }), /without the complete-export flag/, "rows silently dropped while the summary stays accepted");
  conflict(mutate(doc, (e) => { const k = e.missing_basis[0]; const row = e.rows.find((r) => r.product_id === k.product_id && String(r.batch_number).toLowerCase() === String(k.batch_number).toLowerCase()); row.batch_number = "NOT-THE-MISSING-ONE"; }), /not in the complete evidence export/, "a missing-basis batch absent from the export");
  // a preview that carries rows without the flag is refused too; a genuine preview (rows null, flag false) is accepted
  const prev = await full({ evidence: "preview" });
  conflict(mutate(prev, (e) => { e.rows = [{ product_id: 1, batch_number: "A", primary_state: "WIP" }]; }), /without the complete-export flag/, "preview with stray rows");
  assert.equal(E.independentEvidence(prev).status, "OK");
});

test("stage and status counts: unrecognised, duplicated or disagreeing counts fail closed", async () => {
  const doc = await full();
  conflict(mutate(doc, (e) => { e.stages[0].primary_state = "NOPE"; }), /stage this report does not recognise \(NOPE\)/, "unknown stage");
  conflict(mutate(doc, (e) => { e.stages.push({ ...e.stages[0] }); }), /counted twice/, "duplicate stage");
  conflict(mutate(doc, (e) => { e.rm_status_counts[0].status = "BRAND_NEW_STATUS"; }), /status this report does not recognise \(BRAND_NEW_STATUS\)/, "unknown RM status");
  conflict(mutate(doc, (e) => { e.pm_status_counts[0].status = "BRAND_NEW_STATUS"; }), /status this report does not recognise \(BRAND_NEW_STATUS\)/, "unknown PM status");
  conflict(mutate(doc, (e) => { e.rm_status_counts.push({ ...e.rm_status_counts[0] }); }), /counted twice/, "duplicate status count");
  conflict(mutate(doc, (e) => { e.rm_status_counts[0].primary_state = "NOPE"; }), /stage this report does not recognise/, "unknown stage in status counts");
  conflict(mutate(doc, (e) => { e.rm_status_counts[0].batches += 1; }), /stage counts do not agree/, "status counts do not sum to the stage");
  conflict(mutate(doc, (e) => { e.stages[0].missing_either_basis += 1; }), /stage counts do not agree/, "overlap arithmetic");
  conflict(mutate(doc, (e) => { e.stages[0].batches += 1; }), /./, "stage total differs from active");
  conflict(mutate(doc, (e) => { e.rm_status_counts[0].batches = -1; }), /malformed/, "negative count");
  conflict(mutate(doc, (e) => { e.rm_status_counts = {}; }), /agreed shape/, "not an array");
  conflict(mutate(doc, (e) => { e.active_batches += 1; }), /do not agree with the active pipeline/, "active differs from rows");
});

test("unsupported claims and unreconciled identity stay conflicts; legacy and withheld remain distinct", async () => {
  const doc = await full();
  for (const k of ["physical_shortage_count", "work_stoppage_count", "ready_batch_count"]) for (const v of [0, 5]) conflict(mutate(doc, (e) => { e[k] = v; }), /cannot support/, `${k}=${v}`);
  conflict(mutate(doc, (e) => { e.identity_reconciled = false; }), /did not reconcile/, "identity");
  conflict(mutate(doc, (e) => { e.invalid_rows = 1; }), /do not agree with the active pipeline/, "invalid rows");
  assert.equal(E.independentEvidence(await full({ evidence: false })).status, "LEGACY");
  assert.equal(E.independentEvidence(await full({ evidence: "empty" })).status, "EMPTY");
  assert.match(E.evidenceUnavailable(E.independentEvidence(mutate(doc, (e) => { e.state = "OTHER"; }))), /./);
});
