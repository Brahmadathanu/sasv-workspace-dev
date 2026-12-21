/** Negative-test evidence for the PROPOSED closure permit (synthetic pins and synthetic git facts only; no repository state is read). */
import test from "node:test";
import assert from "node:assert/strict";
import { EAUSHADHI_CLOSURE_BRANCH as B, eaushadhiClosureApproved as ok, eaushadhiClosureScopeViolations as viol } from "./eaushadhi-server-closure-pin-proposal.mjs";

const n = (c) => c.repeat(40);
const MIG = "supabase/migrations/20261221150000_eaushadhi_extend_product_readiness_document_detail.sql";
const NEW_T = "supabase/tests/eaushadhi/14_support_document_read.sql";
const MOD_T = "supabase/tests/eaushadhi/08_completeness_acceptance.sql";
const pins = { [MIG]: { blob: n("a"), status: "A" }, [NEW_T]: { blob: n("b"), status: "A" }, [MOD_T]: { blob: n("c"), status: "M", previous: n("d") } };
const f = (over = {}) => ({ committed: n("a"), working: n("a"), previous: null, status: "A", ...over });
const entries = () => [{ path: MIG, ...f() }, { path: NEW_T, ...f({ committed: n("b"), working: n("b") }) }, { path: MOD_T, ...f({ committed: n("c"), working: n("c"), previous: n("d"), status: "M" }) }];

test("S1 the exact added and modified paths with exact blobs are admitted as a whole", () => {
  assert.deepEqual(viol(B, entries(), pins), []);
});
test("S2 any other branch is refused (and the whole-branch evaluation is empty elsewhere)", () => {
  for (const br of ["main", "claude/bold-wozniak-mmhuxw", "claude/modest-gauss-nickgp", ""]) assert.equal(ok(MIG, br, f(), pins), false, br);
  assert.deepEqual(viol("main", entries(), pins), []);
});
test("S3 blob drift is refused (committed, working tree, malformed)", () => {
  assert.equal(ok(MIG, B, f({ committed: n("e") }), pins), false);
  assert.equal(ok(MIG, B, f({ working: n("e") }), pins), false);
  assert.equal(ok(MIG, B, f({ working: "DIRTY" }), pins), false);
});
test("S4 a modification must start from exactly the recorded previous blob", () => {
  const m = f({ committed: n("c"), working: n("c"), status: "M" });
  assert.equal(ok(MOD_T, B, { ...m, previous: n("d") }, pins), true);
  assert.equal(ok(MOD_T, B, { ...m, previous: n("e") }, pins), false);
  assert.equal(ok(MOD_T, B, { ...m, previous: null }, pins), false);
});
test("S5 status must match the pin: an added file cannot arrive as a modification and vice versa", () => {
  assert.equal(ok(MIG, B, f({ status: "M", previous: n("d") }), pins), false);
  assert.equal(ok(MOD_T, B, f({ committed: n("c"), working: n("c"), status: "A" }), pins), false);
  for (const status of ["D", "R", "T"]) assert.equal(ok(MIG, B, f({ status }), pins), false, status);
});
test("S6 an existing migration can never be modified, even with a matching pin", () => {
  const hist = "supabase/migrations/20261221120000_eaushadhi_server_final_projection.sql";
  assert.equal(ok(hist, B, f({ committed: n("c"), working: n("c"), previous: n("d"), status: "M" }), { [hist]: { blob: n("c"), status: "M", previous: n("d") } }), false);
});
test("S7 config, Edge Function and non-e-Aushadhi paths are never admitted, whatever the pins say", () => {
  for (const p of ["supabase/config.toml", "supabase/functions/eaushadhi-support-doc-verify/index.ts", "supabase/migrations/20261221150001_other_change.sql", "supabase/tests/other/x.sql", "supabase/tests/eaushadhi/../../x.sql"])
    assert.equal(ok(p, B, f(), { [p]: { blob: n("a"), status: "A" } }), false, p);
});
test("S8 an unpinned extra file, an unused pin and an untracked file are violations; there is no wildcard", () => {
  assert.equal(viol(B, [...entries(), { path: "supabase/tests/eaushadhi/15_extra.sql", ...f() }], pins).length, 1);
  assert.equal(viol(B, entries().slice(0, 2), pins).length, 1);
  assert.equal(viol(B, entries(), pins, ["supabase/migrations/20261221150002_eaushadhi_untracked.sql"]).length, 1);
  assert.equal(ok("supabase/tests/eaushadhi/*", B, f(), { "supabase/tests/eaushadhi/*": { blob: n("a"), status: "A" } }), false);
});
