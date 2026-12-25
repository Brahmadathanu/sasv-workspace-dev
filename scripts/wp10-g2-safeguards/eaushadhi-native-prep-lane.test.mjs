// PROPOSED tests for the S6 native-preparation lane (install path: scripts/wp10-g2-safeguards/eaushadhi-native-prep-lane.test.mjs).
// Synthetic pins and synthetic git facts only; one test reads the live branch to prove the shipped pin block is exactly the committed supabase diff.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EAUSHADHI_NATIVE_PREP_BRANCH, EAUSHADHI_NATIVE_PREP_PINS, eaushadhiNativePrepApproved, eaushadhiNativePrepScopeViolations } from "./eaushadhi-native-prep-lane.mjs";
import { EAUSHADHI_SERVER_BRANCH, EAUSHADHI_CLOSURE_BRANCH, eaushadhiServerApproved, eaushadhiClosureApproved } from "./ei-approved-delta.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const h = (c) => c.repeat(40);
const MIG = "supabase/migrations/20261223210000_eaushadhi_native_manual_preparation.sql";
const EDGE = "supabase/functions/eaushadhi-qc-report-verify/index.ts";
const T_NEW = "supabase/tests/eaushadhi/23_closure_review_corrections_acceptance.sql";
const T_MOD = "supabase/tests/eaushadhi/01_migration_acceptance.sql";
const PINS = Object.freeze({
  [MIG]: { status: "A", type: "NEW_MIGRATION", blob: h("a") },
  [EDGE]: { status: "M", type: "EDGE_FUNCTION", blob: h("b"), previous: h("1") },
  [T_NEW]: { status: "A", type: "SERVER_TEST", blob: h("c") },
  [T_MOD]: { status: "M", type: "SERVER_TEST", blob: h("d"), previous: h("2") },
});
const facts = (p, over = {}) => ({ path: p, status: PINS[p].status, committed: PINS[p].blob, working: PINS[p].blob, previous: PINS[p].previous ?? null, ...over });
const ALL = () => Object.keys(PINS).map((p) => facts(p));
const B = EAUSHADHI_NATIVE_PREP_BRANCH;

test("NP1 the exact branch admits exactly the pinned added and modified blobs", () => {
  assert.deepEqual(eaushadhiNativePrepScopeViolations(B, ALL(), PINS, []), []);
});
test("NP2 the lane is inert on every other branch", () => {
  for (const b of ["main", "claude/eaushadhi-native-preparation-server-2", "claude/eaushadhi-native-preparation-server/x", "claude/bold-wozniak-mmhuxw", ""]) {
    for (const p of Object.keys(PINS)) assert.equal(eaushadhiNativePrepApproved(p, b, facts(p), PINS), false, `${b}:${p}`);
  }
  assert.deepEqual(eaushadhiNativePrepScopeViolations("main", ALL(), PINS, ["supabase/x.sql"]), []);
});
test("NP3 blob drift (committed or working tree) fails", () => {
  for (const p of Object.keys(PINS)) {
    assert.equal(eaushadhiNativePrepApproved(p, B, facts(p, { committed: h("e") }), PINS), false, p);
    assert.equal(eaushadhiNativePrepApproved(p, B, facts(p, { working: h("e") }), PINS), false, p);
  }
});
test("NP4 an already-applied or any other migration is never admitted: not modified, not deleted, not added", () => {
  const applied = "supabase/migrations/20261221160000_eaushadhi_canonical_uniqueness_and_integrity_resilience.sql";
  for (const st of ["M", "D", "R", "A", "C", "T"]) {
    const pins = { ...PINS, [applied]: { status: st, type: "NEW_MIGRATION", blob: h("f"), previous: st === "A" ? undefined : h("3") } };
    assert.equal(eaushadhiNativePrepApproved(applied, B, { status: st, committed: h("f"), working: h("f"), previous: st === "A" ? null : h("3") }, pins), false, st);
  }
  // the one approved migration cannot be admitted as a modification either
  assert.equal(eaushadhiNativePrepApproved(MIG, B, facts(MIG, { status: "M", previous: h("4") }), { [MIG]: { ...PINS[MIG], status: "M", previous: h("4") } }), false);
});
test("NP5 additional or look-alike paths fail (wildcards, traversal, config.toml, new Edge function, other functions)", () => {
  for (const extra of ["supabase/migrations/20261223210001_eaushadhi_extra.sql", `${MIG}.bak`, "supabase/tests/eaushadhi/../x.sql", "supabase/config.toml", "supabase/functions/eaushadhi-new-verify/index.ts",
    "supabase/functions/other/index.ts", "supabase/migrations/*_eaushadhi_*.sql", "supabase/tests/eaushadhi/*.sql", "supabase/tests/other/x.sql"]) {
    const v = eaushadhiNativePrepScopeViolations(B, [...ALL(), { path: extra, status: "A", committed: h("e"), working: h("e"), previous: null }], PINS, []);
    assert.equal(v.length, 1, extra);
  }
});
test("NP6 an Edge function is admitted only as a modification from its exact main blob; a new function or a different previous blob fails", () => {
  assert.equal(eaushadhiNativePrepApproved(EDGE, B, facts(EDGE), PINS), true);
  assert.equal(eaushadhiNativePrepApproved(EDGE, B, facts(EDGE, { previous: h("9") }), PINS), false);
  assert.equal(eaushadhiNativePrepApproved(EDGE, B, facts(EDGE, { status: "A", previous: null }), { [EDGE]: { ...PINS[EDGE], status: "A", previous: undefined } }), false);
  const other = "supabase/functions/eaushadhi-other-verify/index.ts";
  assert.equal(eaushadhiNativePrepApproved(other, B, { status: "M", committed: h("b"), working: h("b"), previous: h("1") }, { [other]: { status: "M", type: "EDGE_FUNCTION", blob: h("b"), previous: h("1") } }), false);
});
test("NP7 a modified server test is admitted only from its exact main blob; an added test must have no previous", () => {
  assert.equal(eaushadhiNativePrepApproved(T_MOD, B, facts(T_MOD, { previous: h("9") }), PINS), false);
  assert.equal(eaushadhiNativePrepApproved(T_NEW, B, facts(T_NEW, { previous: h("9") }), PINS), false);
});
test("NP8 deletions, renames, unused pins and untracked supabase files fail", () => {
  assert.equal(eaushadhiNativePrepScopeViolations(B, ALL().filter((e) => e.path !== T_NEW), PINS, []).length, 1);
  assert.equal(eaushadhiNativePrepScopeViolations(B, [...ALL().filter((e) => e.path !== T_MOD), facts(T_MOD, { status: "D" })], PINS, []).length, 1);
  assert.equal(eaushadhiNativePrepScopeViolations(B, ALL(), PINS, ["supabase/tests/eaushadhi/new.sql"]).length, 1);
});
test("NP9 existing lanes are unaffected: this branch is admitted by no other lane, and other lanes' branches by this one", () => {
  for (const p of Object.keys(PINS)) {
    assert.equal(eaushadhiServerApproved(p, B, h("a"), h("a"), "A", { [p]: { blob: h("a"), type: "NEW_MIGRATION" } }), false, "the PR #661 lane is inert here");
    assert.equal(eaushadhiClosureApproved(p, B, { status: "A", committed: h("a"), working: h("a"), previous: null }, { [p]: { blob: h("a"), status: "A" } }), false, "the PR #668 closure lane is inert here");
    assert.equal(eaushadhiNativePrepApproved(p, EAUSHADHI_SERVER_BRANCH, facts(p), PINS), false);
    assert.equal(eaushadhiNativePrepApproved(p, EAUSHADHI_CLOSURE_BRANCH, facts(p), PINS), false);
  }
});
test("NP10 the shipped pin block is exactly the committed supabase diff against main on this branch (every path, status, previous and final blob)", () => {
  const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).trim();
  const branch = process.env.GITHUB_HEAD_REF || git("branch", "--show-current");
  if (branch !== B) return;
  const live = git("diff", "--no-renames", "--name-status", "origin/main", "HEAD", "--", "supabase").split("\n").filter(Boolean).map((l) => l.split("\t"));
  assert.deepEqual(live.map(([, p]) => p).sort(), Object.keys(EAUSHADHI_NATIVE_PREP_PINS).sort(), "pin set differs from the live diff");
  for (const [st, p] of live) {
    const pin = EAUSHADHI_NATIVE_PREP_PINS[p];
    assert.equal(pin.status, st, p);
    assert.equal(pin.blob, git("rev-parse", `HEAD:${p}`), p);
    assert.equal(pin.previous ?? null, st === "A" ? null : git("rev-parse", `origin/main:${p}`), p);
    assert.ok(!p.includes("*"), p);
  }
});
