/** Negative-test evidence for the PROPOSED S4 permit (synthetic pins and synthetic git facts only; no repository state is read). */
import test from "node:test";
import assert from "node:assert/strict";
import { EAUSHADHI_CLIENT_BRANCH as B, eaushadhiClientApproved as ok, eaushadhiClientScopeViolations as viol } from "./eaushadhi-client-s4-pin-proposal.mjs";

const a = "a".repeat(40), b = "b".repeat(40);
const pins = { "public/shared/js/eaushadhi-programme-ui.js": { blob: a, status: "A" }, "public/shared/css/sasv-eaushadhi-review.css": { blob: b, status: "M" } };
const P = "public/shared/js/eaushadhi-programme-ui.js";
const ent = (over = {}) => ({ path: P, status: "A", committedBlob: a, workingBlob: a, ...over });

test("P1 the exact path, blob, status and branch are admitted", () => {
  assert.equal(ok(P, B, a, a, pins, "A"), true);
  assert.deepEqual(viol(B, [ent(), { path: "public/shared/css/sasv-eaushadhi-review.css", status: "M", committedBlob: b, workingBlob: b }], pins), []);
});
test("P2 any other branch is refused", () => {
  for (const br of ["main", "docs/eaushadhi-consolidated-client-20261221", "claude/other", ""]) assert.equal(ok(P, br, a, a, pins, "A"), false, br);
});
test("P3 blob drift is refused (committed drift, working-tree drift, malformed blob)", () => {
  assert.equal(ok(P, B, b, a, pins, "A"), false);
  assert.equal(ok(P, B, a, b, pins, "A"), false);
  assert.equal(ok(P, B, a, "DIRTY_CONTENT", pins, "A"), false);
  assert.equal(ok(P, B, "x", "x", { [P]: { blob: "x", status: "A" } }, "A"), false);
});
test("P4 an unpinned or renamed path is refused; no wildcard exists", () => {
  assert.equal(ok("public/shared/js/eaushadhi-programme-ui.js.copy", B, a, a, pins, "A"), false);
  assert.equal(ok("public/shared/js/eaushadhi-programme-extra.js", B, a, a, pins, "A"), false);
  assert.equal(viol(B, [ent({ path: "public/shared/js/other.js" })], pins).length >= 1, true);
});
test("P5 deletion, rename and a changed status are refused", () => {
  for (const status of ["D", "R", "M", "T"]) assert.equal(ok(P, B, a, a, pins, status), false, status);
});
test("P6 protected paths can never be permitted, even if someone pins them", () => {
  for (const p of ["public/sw.js", "main.js", "preload.js", "index.html", "electron/eaushadhi-worker/x.js", "supabase/migrations/x.sql"]) {
    assert.equal(ok(p, B, a, a, { [p]: { blob: a, status: "M" } }, "M"), false, p);
  }
});
test("P7 a pin that no longer matches a changed file, or an extra changed file, is a violation", () => {
  assert.equal(viol(B, [ent()], pins).some((v) => /pinned path not changed/.test(v)), true);
  assert.equal(viol(B, [ent(), { path: "public/shared/css/sasv-eaushadhi-review.css", status: "M", committedBlob: b, workingBlob: b }, { path: "public/shared/js/stowaway.js", status: "A", committedBlob: a, workingBlob: a }], pins).length, 1);
});
