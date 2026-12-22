/** Negative-test evidence for the PROPOSED S4 permit (synthetic pins and synthetic git facts only; no repository state is read). */
import test from "node:test";
import assert from "node:assert/strict";
import { EAUSHADHI_CLIENT_BRANCH as B, eaushadhiClientApproved as ok, eaushadhiClientScopeViolations as viol, pinsFromManifest } from "./eaushadhi-client-s4-pin-proposal.mjs";

const a = "a".repeat(40), b = "b".repeat(40), c = "c".repeat(40);
const P = "public/shared/js/eaushadhi-programme-ui.js";
const CSS = "public/shared/css/sasv-eaushadhi-review.css";
const pins = { [P]: { blob: a, status: "A" }, [CSS]: { blob: b, status: "M", previous: c } };
const fa = (over = {}) => ({ status: "A", committed: a, working: a, previous: null, ...over });
const fm = (over = {}) => ({ status: "M", committed: b, working: b, previous: c, ...over });
const ent = (path, f) => ({ path, ...f });

test("P1 the exact path, blob, status, previous blob and branch are admitted", () => {
  assert.equal(ok(P, B, fa(), pins), true);
  assert.equal(ok(CSS, B, fm(), pins), true);
  assert.deepEqual(viol(B, [ent(P, fa()), ent(CSS, fm())], pins), []);
});
test("P2 any other branch is refused", () => {
  for (const br of ["main", "docs/eaushadhi-consolidated-client-20261221", "claude/other", ""]) assert.equal(ok(P, br, fa(), pins), false, br);
});
test("P3 blob drift is refused (committed drift, working-tree drift, malformed blob)", () => {
  assert.equal(ok(P, B, fa({ committed: b }), pins), false);
  assert.equal(ok(P, B, fa({ working: b }), pins), false);
  assert.equal(ok(P, B, fa({ working: "DIRTY_CONTENT" }), pins), false);
  assert.equal(ok(P, B, fa({ committed: "x", working: "x" }), { [P]: { blob: "x", status: "A" } }), false);
});
test("P4 an unpinned or renamed path is refused; no wildcard exists", () => {
  assert.equal(ok("public/shared/js/eaushadhi-programme-ui.js.copy", B, fa(), pins), false);
  assert.equal(ok("public/shared/js/eaushadhi-programme-extra.js", B, fa(), pins), false);
  assert.equal(viol(B, [ent("public/shared/js/other.js", fa())], pins).length >= 1, true);
  const wild = { "public/shared/js/eaushadhi-programme-*.js": { blob: a, status: "A" } };
  assert.equal(ok(P, B, fa(), wild), false);
  assert.ok(viol(B, [], wild).some((v) => /wildcard/.test(v)));
});
test("P5 deletion, rename, copy, type change and a changed status are refused", () => {
  for (const status of ["D", "R", "C", "T", "U", "M"]) assert.equal(ok(P, B, fa({ status }), pins), false, status);
  for (const status of ["D", "R", "C", "T", "U"]) assert.ok(viol(B, [ent(P, fa({ status }))], pins).some((v) => /not admitted/.test(v)), status);
});
test("P6 protected paths can never be permitted, even if someone pins them", () => {
  for (const p of ["public/sw.js", "main.js", "preload.js", "index.html", "package.json", "package-lock.json", "electron/eaushadhi-worker/x.js", "supabase/migrations/x.sql", "supabase/config.toml", "supabase/functions/x/index.ts"]) {
    assert.equal(ok(p, B, fm(), { [p]: { blob: b, status: "M", previous: c } }), false, p);
    assert.equal(ok(p, B, fa({ committed: a, working: a }), { [p]: { blob: a, status: "A" } }), false, p);
  }
});
test("P7 a pin that no longer matches a changed file, or an extra changed file, is a violation", () => {
  assert.equal(viol(B, [ent(P, fa())], pins).some((v) => /pinned path not changed/.test(v)), true);
  assert.equal(viol(B, [ent(P, fa()), ent(CSS, fm()), ent("public/shared/js/stowaway.js", fa())], pins).length, 1);
});
test("P8 a modified file must come from exactly the recorded previous blob", () => {
  assert.equal(ok(CSS, B, fm({ previous: a }), pins), false, "base moved");
  assert.equal(ok(CSS, B, fm({ previous: null }), pins), false, "file absent on base but pinned as modified");
  assert.equal(ok(CSS, B, fm(), { [CSS]: { blob: b, status: "M" } }), false, "pin without a previous blob");
  assert.equal(ok(CSS, B, fm(), { [CSS]: { blob: b, status: "M", previous: "nope" } }), false, "malformed previous blob");
});
test("P9 an added file must be absent on the base", () => {
  assert.equal(ok(P, B, fa({ previous: c }), pins), false, "path exists on base but pinned as added");
  assert.equal(ok(P, B, fa(), { [P]: { blob: a, status: "A", previous: c } }), false, "added pin carrying a previous blob");
});
test("P10 an untracked or an unused-pin state is refused", () => {
  assert.ok(viol(B, [ent(P, fa()), ent(CSS, fm())], pins, ["public/shared/js/eaushadhi-programme-new.js"]).some((v) => /untracked/.test(v)));
  assert.ok(viol(B, [ent(CSS, fm())], pins).some((v) => /pinned path not changed: public\/shared\/js\/eaushadhi-programme-ui\.js/.test(v)));
});
test("P11 only the client page, its stylesheet and the programme/review scripts are ever eligible", () => {
  for (const p of ["public/shared/js/products.js", "public/shared/js/module-registry.js", "public/shared/manage-products.html", "public/shared/css/sasv-theme.css", "public/shared/js/eaushadhi-programme-ui.mjs", "public/shared/js/sub/eaushadhi-programme-ui.js"]) {
    assert.equal(ok(p, B, fa(), { [p]: { blob: a, status: "A" } }), false, p);
  }
});
test("P12 a wrong status in the pin itself is refused", () => {
  for (const status of ["D", "R", "X", undefined]) assert.equal(ok(P, B, fa({ status }), { [P]: { blob: a, status } }), false, String(status));
});
test("P13 the pin object is generated from the manifest facts, with the previous blob only for modified files", () => {
  const generated = pinsFromManifest([ent(P, fa()), ent(CSS, fm())]);
  assert.deepEqual(generated, pins);
  assert.deepEqual(viol(B, [ent(P, fa()), ent(CSS, fm())], generated), []);
});
