// WP10 G2 source/safety checks: default-off flag, protected files untouched, no writers or new permission targets in the new client code,
// immutable proposal payloads outside supabase/, with only owner-applied receipt/hash/branch-pinned history copies; CRLF differences untouched.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadPhase1Inventory, sha256 } from "./phase1-applied-inventory.mjs";
import { BRANCH } from "./prepare-phase1-registration.mjs";
import { rejectedProtectedPaths, REVIEWED_MIS_G7_FILES } from "../lib/pec-protected-path-guard.mjs";
import { misG7ClientFileApproved, misG7PinnedFileApproved } from "./mis-g7-reporting-approved-delta.mjs";
import { swRegistrationClientApproved } from "./sw-registration-approved-delta.mjs";
import { fillPlannerClientApproved, FILL_PLANNER_CLIENT_BLOBS, FILL_PLANNER_CLIENT_BRANCH } from "./fill-planner-approved-delta.mjs";
import { pmBomDeltaApproved, normaliseApprovedSwDelta, WP11_PM_BOM_PATH } from "./wp11-approved-delta.mjs";

import { EI_R8_FINAL_CLIENT_BRANCH, EI_R8_FINAL_CLIENT_BLOBS, RUNTIME_RELIABILITY_BRANCH, RUNTIME_RELIABILITY_BLOBS } from "./ei-approved-delta.mjs";
import { EAUSHADHI_CLOSURE_BRANCH, EAUSHADHI_CLOSURE_PINS, eaushadhiClosureApproved, eaushadhiClosureScopeViolations } from "./ei-approved-delta.mjs";
import { EAUSHADHI_NATIVE_PREP_BRANCH, EAUSHADHI_NATIVE_PREP_PINS, eaushadhiNativePrepApproved, eaushadhiNativePrepScopeViolations } from "./eaushadhi-native-prep-lane.mjs";
import { EAUSHADHI_CLIENT_BRANCH, eaushadhiClientApproved, eaushadhiClientScopeViolations } from "../eaushadhi-client-s4-pin-proposal.mjs";
import { EAUSHADHI_SERVER_BRANCH, EAUSHADHI_SERVER_PINS, eaushadhiServerApproved, eaushadhiServerScopeViolations, eiServerApproved as eaLaneControlEiServerApproved, EI_BRANCH as eaLaneControlEiBranch, EI_SERVER_BLOBS as eaLaneControlEiServerBlobs } from "./ei-approved-delta.mjs";
import { eiRetirementDeletionApproved, EI_FINAL_RETIREMENT_BRANCH, EI_FINAL_RETIREMENT_DELETIONS, EI_FINAL_RETIREMENT_BLOBS, EI_ACCESS_GOVERNANCE_BRANCH, EI_ACCESS_GOVERNANCE_SERVER_BLOBS, eiClientApproved, eiRegistryApproved, EI_BRANCH, EI_CLIENT_BLOBS, EI_REGISTRY_BASE, EI_R5_BRANCH, EI_R5_CLIENT_BLOBS, EI_MATURITY_BRANCH, EI_MATURITY_CLIENT_BLOBS, eiServerApproved, EI_SERVER_BLOBS, EI_DEBTOR_KYC_BRANCH, EI_DEBTOR_KYC_SERVER_BLOBS, EI_DEBTOR_KYC_CLIENT_BRANCH, EI_DEBTOR_KYC_CLIENT_BLOBS, EI_KYC_PLACEMENT_BRANCH, EI_KYC_PLACEMENT_BLOBS, EI_KYC_OVERVIEW_CLIENT_BRANCH, EI_KYC_OVERVIEW_CLIENT_BLOBS, eiKycOverviewPins, eiPeriodicPins, EI_PERIODIC_CLIENT_BRANCH, EI_PERIODIC_CLIENT_BLOBS, EI_KYC_WORKBENCH_BRANCH } from "./ei-approved-delta.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8").replace(/\r\n/g, "\n");
const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8" });
const eiBranch = () => process.env.GITHUB_HEAD_REF || git("branch", "--show-current").trim();
const eiBlob = f => git("rev-parse", "HEAD:"+f).trim();
const eiWorkingBlob = f => { const committed = git("show", "HEAD:"+f).replace(/\r\n/g,"\n"); return read(f) === committed ? eiBlob(f) : "DIRTY_CONTENT"; };
const swRegApproved = f => { try { return swRegistrationClientApproved(f, eiBranch(), eiBlob(f), eiWorkingBlob(f)); } catch { return false; } };
const fpApproved = f => { try { return fillPlannerClientApproved(f, eiBranch(), eiBlob(f), eiWorkingBlob(f)); } catch { return false; } };
const eiApproved = f => { try { return eiClientApproved(f, eiBranch(), eiBlob(f), eiWorkingBlob(f)); } catch { return false; } };
const retirementDeletionApproved = f => { try { return eiRetirementDeletionApproved(f, eiBranch(), git("rev-parse", "origin/main:"+f).trim(), !!git("ls-tree", "HEAD", "--", f).trim(), fs.existsSync(path.join(root,f))); } catch { return false; } };
const core = read("public/shared/js/wp10-safeguards.js");
const ui = read("public/shared/js/wp10-safeguards-ui.js");
const products = read("public/shared/js/products.js");
const readiness = read("public/shared/js/costing-suite-readiness.js");

test("S1 flag is read-only, exact '1', never set by shipped code", () => {
  const code = (src) => src.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n"); // the operator how-to in a header comment is documentation, not code
  for (const [name, raw] of [["core", core], ["ui", ui], ["products", products], ["readiness", readiness]]) {
    const src = code(raw);
    assert.equal(/localStorage\??\.setItem\(\s*["']WP10_SAFEGUARDS_V1/.test(src), false, `${name} must never enable the flag`);
  }
  assert.match(products, /getItem\("WP10_SAFEGUARDS_V1"\) === "1"/);
  assert.match(readiness, /getItem\("WP10_SAFEGUARDS_V1"\) === "1"/);
});

test("S2 helper modules load only by dynamic import behind the flag (no static import)", () => {
  assert.equal(/^import .*wp10-safeguards/m.test(products), false);
  assert.equal(/^import .*wp10-safeguards/m.test(readiness), false);
  assert.match(products, /import\("\.\/wp10-safeguards\.js\?v=[0-9a-f]{10}"\)/);
  assert.match(readiness, /import\("\.\/wp10-safeguards-ui\.js\?v=[0-9a-f]{10}"\)/);
});

test("S3 new client modules call no writer and no table API; only the read-only horizon endpoint is named", () => {
  for (const src of [core, ui]) {
    assert.equal(/\.rpc\(\s*["']rpc_(create|update|set|build|refresh|rebuild)/.test(src), false);
    assert.equal(/\.from\(\s*["'`]|\.insert\(\s*[\[{]|\.upsert\(|\.update\(\s*\{|supabase\s*\./.test(src), false); // table API shapes only (Map.delete / Array.from are not table calls)
  }
  assert.match(core, /rpc_wp10_get_operational_expiry_horizon/);
});

// e-Aushadhi client lane (PR #665): exact branch, exact paths, exact committed blob == working-tree blob, base blob verified. PROPOSED; wired only after owner approval of the exact manifest.
const EAUSHADHI_CLIENT_PINS = Object.freeze({
  "public/shared/css/sasv-eaushadhi-review.css": {"blob":"4ae6a153ebfb719725aa09e7c8dc08cc29706922","status":"M","previous":"1c9b55350abe4accc2570af453fcda18511aab46"},
  "public/shared/e-aushadhi-review-control.html": {"blob":"2fc410e55343f3da62a075da90e17b688248763a","status":"M","previous":"ef68081191fa153bd5cf8429e1c0c52108598f75"},
  "public/shared/js/eaushadhi-programme-api.js": {"blob":"b87d591e4bfc0ebfc2807e4e02080194d586c5a7","status":"A"},
  "public/shared/js/eaushadhi-programme-dom.js": {"blob":"4060e224e82f7c974079959d7a4fb5daba7fdb4f","status":"A"},
  "public/shared/js/eaushadhi-programme-model.js": {"blob":"7dd09f5b17eaaa5b9afaa642d1418cd5c9d9ba8a","status":"A"},
  "public/shared/js/eaushadhi-programme-ui.js": {"blob":"4dbcddc90d7ea71e30191561ffb58e2f37881b51","status":"A"},
  "public/shared/js/eaushadhi-programme-worklist.js": {"blob":"9bf762fa691c3891839fc22d8d787b4e005d5dae","status":"A"},
  "public/shared/js/eaushadhi-programme-workspace.js": {"blob":"84275c32ea8f4c1d74da0adf0145f0e9054535db","status":"A"},
  "public/shared/js/eaushadhi-review-api.js": {"blob":"6d2ef4084192bbc2ed0b435cb528d5884dd399d9","status":"M","previous":"54d946b44ba2c4033c81c30a2fbb2d767c4029c5"},
  "public/shared/js/eaushadhi-review-control.js": {"blob":"13c8d5b0084d5624cd9a0afcaebc6e74c70a0bc3","status":"M","previous":"873e461eae6a4caa722c6a748f04e3f1c18a6240"},
  "public/shared/js/eaushadhi-review-helpers.js": {"blob":"0bce5eabc675911cf3ac3fa12d879ffbd878bd0a","status":"M","previous":"6e9807e4ba746623d1958331786985b30684e64a"},
  "public/shared/js/eaushadhi-review-worklist.js": {"blob":"561841ddfce50c9d73fc0d3f39e0971ef7f59aea","status":"M","previous":"1b1997c6547e02911f2f8a7df54c443d54e9ab24"},
});

test("S4 no new permission target, registry entry, launcher entry or route in the client package", () => {
  for (const src of [core, ui]) assert.equal(/module:[a-z-]+/.test(src), false);
  const changed = git("diff", "--name-only", "origin/main", "--", "public", "index.html", "main.js", "electron").split("\n").filter(Boolean);
  const allowed = new Set(["public/shared/js/products.js", "public/shared/js/costing-suite-readiness.js", "public/shared/js/wp10-safeguards.js", "public/shared/js/wp10-safeguards-ui.js", "public/sw.js",
    // WP10 PWA enablement: the four classification pages move to their canonical shared location (one source for Electron + PWA).
    ...["categories","subcategories","product-groups","subgroups"].flatMap(m => [`public/shared/manage-${m}.html`, `public/shared/js/${m}.js`]),
    "public/shared/js/classification-master-access.js", "public/shared/js/classification-html-escape.js", "public/shared/js/classification-master-shell.js", "public/shared/css/sasv-classification-masters.css"]);
  const untracked = git("ls-files", "--others", "--exclude-standard", "public").split("\n").filter(Boolean);
  // WP11 permit: the PM BOM page may differ from main ONLY by the exact reviewed, content-pinned CSS addition (see wp11-approved-delta.mjs).
  const pmBomDiff = git("diff", "-U0", "origin/main", "--", WP11_PM_BOM_PATH);
  assert.ok(pmBomDeltaApproved(pmBomDiff), `${WP11_PM_BOM_PATH} differs from main by more than the reviewed WP11 addition`);
  const misBranch = process.env.GITHUB_HEAD_REF || git("branch", "--show-current").trim();   // MIS G7 reporting-only reviewed delta: exact paths, this branch only
  // Cross-module runtime reliability (PR #635): exact paths AND exact committed blobs, that head branch only (no wildcard, no working-tree exemption).
  const runtimeReliabilityApproved = (f) => misBranch === RUNTIME_RELIABILITY_BRANCH && Object.hasOwn(RUNTIME_RELIABILITY_BLOBS, f) && changed.includes(f) && !untracked.includes(f) && git("rev-parse", "HEAD:" + f).trim() === RUNTIME_RELIABILITY_BLOBS[f];
  // e-Aushadhi client lane: evaluated as a whole so nothing else can ride along, and per file below.
  const eaClientFacts = (f) => { const st = git("diff", "--no-renames", "--name-status", "origin/main", "HEAD", "--", f).split("	")[0].trim(); let working = "ABSENT"; try { working = git("hash-object", "--", f).trim(); } catch { /* absent */ } let committed = "ABSENT"; try { committed = git("rev-parse", "HEAD:" + f).trim(); } catch { /* absent */ } return { status: st, committed, working, previous: st === "A" ? null : git("rev-parse", "origin/main:" + f).trim() }; };
  const eaClientBranch = misBranch === EAUSHADHI_CLIENT_BRANCH;
  if (eaClientBranch) assert.deepEqual(eaushadhiClientScopeViolations(misBranch, changed.map((f) => ({ path: f, ...eaClientFacts(f) })), EAUSHADHI_CLIENT_PINS, untracked), [], "e-Aushadhi client lane: every changed client path must be an exact pinned change");
  const eaClientApproved = (f) => eaClientBranch && changed.includes(f) && !untracked.includes(f) && eaushadhiClientApproved(f, misBranch, eaClientFacts(f), EAUSHADHI_CLIENT_PINS);
  for (const f of [...changed, ...untracked]) assert.ok(allowed.has(f) || eaClientApproved(f) || runtimeReliabilityApproved(f) || (changed.includes(f) && !untracked.includes(f) && (eiApproved(f) || retirementDeletionApproved(f))) || misG7ClientFileApproved(f, misBranch) || (changed.includes(f) && !untracked.includes(f) && swRegApproved(f)) || (changed.includes(f) && !untracked.includes(f) && fpApproved(f)) || (f === WP11_PM_BOM_PATH && changed.includes(f)), `unexpected changed client file: ${f}`);
});

test("S5 existing protected files remain byte-identical; SW differs only by approved classification network-first rule", () => {
  for (const f of ["public/shared/manage-products.html", "index.html", "public/shared/js/module-registry.js", "public/shared/js/hub-auth.js", "public/shared/js/master-data-write-guard.js"]) {
    if (!fs.existsSync(path.join(root, f))) continue;
    if (f === "public/shared/js/module-registry.js" && eiRegistryApproved(f, eiBranch(), eiBlob(f), eiWorkingBlob(f), git("rev-parse","origin/main:"+f).trim())) continue;
    if (f === "public/shared/manage-products.html" && eiApproved(f)) continue; // EI final closure #641: exact branch + exact committed and working blob only
    assert.equal(git("diff", "--stat", "origin/main", "--", f).trim(), "", `${f} must be unchanged`);
  }
  const existing=git("show", "origin/main:public/sw.js").replace(/\r\n/g,"\n");
  // WP11 permit: only line 2 (v393 -> v394 cache name + comment) may differ; it is mapped back before the byte-identity comparison.
  const current=normaliseApprovedSwDelta(read("public/sw.js"), existing);
  if (existing.includes("    // WP10: four classification masters")) {
    // The classification network-first rule is already merged into main: the whole SW (after the single approved WP11 line-2 delta)
    // must now be byte-identical to main.
    assert.equal(current, existing, "SW must be byte-identical to main apart from the approved WP11 cache line");
    return;
  }
  const start=current.indexOf("    // WP10: four classification masters");
  const end=current.indexOf("    /\\/shared\\/js\\/procurement-execution-console\\.js$/.test(url.pathname) ||",start);
  assert.ok(start>=0 && end>start,"expected bounded WP10-only network-first insertion");
  assert.equal(current.slice(0,start)+current.slice(end),existing,
    "outside classification freshness rule SW must remain byte-identical");
});

test("S6 proposal sources stay outside supabase/; only receipt/hash/branch-pinned Phase 1 history copies may be registered", () => {
  const supa = git("diff", "--name-only", "origin/main", "HEAD", "--", "supabase").split("\n").filter(Boolean);
  const inventory = new Map(loadPhase1Inventory().map(m => [m.path, m.sha256]));
  const branch = process.env.GITHUB_HEAD_REF || git("branch", "--show-current").trim();
  const readCommitted = f => git("show", `HEAD:${f}`);
  // e-Aushadhi server lane (PR #661): exact branch, exact added paths, exact blobs; evaluated as a whole so nothing else can ride along.
  const statusOf = new Map(git("diff", "--no-renames", "--name-status", "origin/main", "HEAD", "--", "supabase").split("\n").filter(Boolean).map((l) => { const [st, p] = l.split("\t"); return [p, st]; }));
  const safeBlob = (f) => { try { return eiBlob(f); } catch { return "ABSENT"; } };
  const safeWorking = (f) => { try { return eiWorkingBlob(f); } catch { return "ABSENT"; } };
  const eaBranch = branch === EAUSHADHI_SERVER_BRANCH;
  if (eaBranch) {
    const untrackedSupabase = git("ls-files", "--others", "--exclude-standard", "supabase").split("\n").filter(Boolean);
    assert.deepEqual(eaushadhiServerScopeViolations(branch, supa.map((f) => ({ path: f, status: statusOf.get(f), committedBlob: safeBlob(f), workingBlob: safeWorking(f) })), untrackedSupabase), [],
      "e-Aushadhi server lane: every supabase path must be an exact pinned added file");
  }
  const eaApproved = (f) => eaBranch && eaushadhiServerApproved(f, branch, safeBlob(f), safeWorking(f), statusOf.get(f));
  // e-Aushadhi support-document read closure lane (PR #668): exact branch, exact pinned paths and blobs, evaluated as a whole.
  const closureBranch = branch === EAUSHADHI_CLOSURE_BRANCH;
  const closureFacts = (f) => ({ status: statusOf.get(f), committed: safeBlob(f), working: safeWorking(f), previous: statusOf.get(f) === "A" ? null : git("rev-parse", `origin/main:${f}`).trim() });
  if (closureBranch) {
    const untrackedClosure = git("ls-files", "--others", "--exclude-standard", "supabase").split("\n").filter(Boolean);
    assert.deepEqual(eaushadhiClosureScopeViolations(branch, supa.map((f) => ({ path: f, ...closureFacts(f) })), EAUSHADHI_CLOSURE_PINS, untrackedClosure), [],
      "e-Aushadhi closure lane: every supabase path must be an exact pinned change");
  }
  const closureApproved = (f) => closureBranch && eaushadhiClosureApproved(f, branch, closureFacts(f), EAUSHADHI_CLOSURE_PINS);
  const nativePrepBranch = branch === EAUSHADHI_NATIVE_PREP_BRANCH;
  if (nativePrepBranch) {
    const untrackedNp = git("ls-files", "--others", "--exclude-standard", "supabase").split("\n").filter(Boolean);
    assert.deepEqual(eaushadhiNativePrepScopeViolations(branch, supa.map((f) => ({ path: f, ...closureFacts(f) })), EAUSHADHI_NATIVE_PREP_PINS, untrackedNp), [],
      "e-Aushadhi native preparation lane: every supabase path must be an exact pinned change");
  }
  const nativePrepApproved = (f) => nativePrepBranch && eaushadhiNativePrepApproved(f, branch, closureFacts(f), EAUSHADHI_NATIVE_PREP_PINS);
  for (const f of supa) {
    if (eaApproved(f) || closureApproved(f) || nativePrepApproved(f)) continue;
    if (eiServerApproved(f, branch, eiBlob(f), eiWorkingBlob(f))) continue;
    if (misG7PinnedFileApproved(f, readCommitted(f), branch, REVIEWED_MIS_G7_FILES)) continue;   // MIS G7: installed migration / isolated PG harness, content-pinned by SHA-256 on its own branch only
    assert.equal(branch, BRANCH, `new registration only on the owner-approved server lane: ${f}; committed=${eiBlob(f)}; working=${eiWorkingBlob(f)}`);
    assert.ok(inventory.has(f), `unapproved supabase path: ${f}`);
    assert.equal(sha256(readCommitted(f)), inventory.get(f), `applied payload changed: ${f}`);
  }
  assert.deepEqual(rejectedProtectedPaths(supa.filter(f=>!eaApproved(f)&&!closureApproved(f)&&!nativePrepApproved(f)&&!eiServerApproved(f,branch,eiBlob(f),eiWorkingBlob(f))), false, { headBranch: branch, readText: readCommitted }), []);
  assert.equal(fs.existsSync(path.join(root, "supabase/draft-proposals")), false);
  assert.ok(fs.existsSync(path.join(root, "docs/master-data-costing/WP10_G2_UNAPPLIED_SQL_PROPOSALS")));
  const added = git("diff", "--name-status", "origin/main", "--", "supabase/migrations").split("\n").filter((l) => /^A/.test(l));
  assert.ok(added.every(l => supa.includes(l.split(/\s+/)[1])), "no uncommitted migration registration");
  const untrackedMig = git("ls-files", "--others", "--exclude-standard", "supabase/migrations").trim();
  assert.equal(untrackedMig, "");
});

// e-Aushadhi server lane controls: synthetic pins and synthetic git facts only (no repository state is read).
const EA_PINS = Object.freeze({
  "supabase/migrations/20261221120000_eaushadhi_server_final_projection.sql": { blob: "a".repeat(40), type: "NEW_MIGRATION" },
  "supabase/migrations/20260902093158_eaushadhi_portal_review_and_readiness_layer_v2.sql": { blob: "b".repeat(40), type: "HISTORICAL_REGISTRATION" },
  "supabase/tests/eaushadhi/00_fixture.sql": { blob: "c".repeat(40), type: "SERVER_TEST" },
});
const eaEntry = (p, over = {}) => ({ path: p, status: "A", committedBlob: EA_PINS[p].blob, workingBlob: EA_PINS[p].blob, ...over });
const EA_ALL = () => Object.keys(EA_PINS).map((p) => eaEntry(p));
test("EA1 e-Aushadhi lane admits the exact branch with the exact added blobs and a clean working tree", () => {
  assert.deepEqual(eaushadhiServerScopeViolations(EAUSHADHI_SERVER_BRANCH, EA_ALL(), [], EA_PINS), []);
  for (const p of Object.keys(EA_PINS)) assert.equal(eaushadhiServerApproved(p, EAUSHADHI_SERVER_BRANCH, EA_PINS[p].blob, EA_PINS[p].blob, "A", EA_PINS), true);
});
test("EA2 the lane is inert on every other branch (wrong branch fails; the scope function does not widen other lanes)", () => {
  for (const b of ["main", "claude/other-eaushadhi", "claude/bold-wozniak-mmhuxw-2", "claude/bold-wozniak-mmhuxw/x", ""]) {
    for (const p of Object.keys(EA_PINS)) assert.equal(eaushadhiServerApproved(p, b, EA_PINS[p].blob, EA_PINS[p].blob, "A", EA_PINS), false, `${b}:${p}`);
  }
  assert.deepEqual(eaushadhiServerScopeViolations("main", EA_ALL(), ["supabase/x.sql"], EA_PINS), [], "other branches are governed by their own lanes, not by this one");
});
test("EA3 a changed blob fails (committed drift and drift of the working tree)", () => {
  const p = "supabase/migrations/20261221120000_eaushadhi_server_final_projection.sql";
  assert.equal(eaushadhiServerApproved(p, EAUSHADHI_SERVER_BRANCH, "d".repeat(40), "d".repeat(40), "A", EA_PINS), false);
  assert.equal(eaushadhiServerScopeViolations(EAUSHADHI_SERVER_BRANCH, [eaEntry(p, { committedBlob: "d".repeat(40), workingBlob: "d".repeat(40) })], [], EA_PINS).length, 1);
});
test("EA4 an additional unapproved supabase path fails, including look-alike paths and wildcards", () => {
  for (const extra of ["supabase/migrations/20261220143200_eaushadhi_extra.sql", "supabase/migrations/20261221120000_eaushadhi_server_final_projection.sql.bak", "supabase/tests/eaushadhi/99_extra.sql",
    "supabase/functions/eaushadhi-qc-report-verify/index.ts", "supabase/functions/other/index.ts", "supabase/config.production.toml", "supabase/migrations/20261221120000_other_module.sql", "supabase/migrations/*_eaushadhi_*.sql"]) {
    const v = eaushadhiServerScopeViolations(EAUSHADHI_SERVER_BRANCH, [...EA_ALL(), { path: extra, status: "A", committedBlob: "e".repeat(40), workingBlob: "e".repeat(40) }], [], EA_PINS);
    assert.equal(v.length, 1, extra);
    assert.match(v[0], /not in the exact approved/);
  }
});
test("EA10 supabase/config.toml: only the single pinned config entry is admitted, as a modification, at its exact blob", () => {
  const cfg = "supabase/config.toml";
  const pins = { ...EA_PINS, [cfg]: { blob: "9".repeat(40), type: "CONFIG_ENTRY" } };
  const ent = (o = {}) => ({ path: cfg, status: "M", committedBlob: "9".repeat(40), workingBlob: "9".repeat(40), ...o });
  assert.deepEqual(eaushadhiServerScopeViolations(EAUSHADHI_SERVER_BRANCH, [...EA_ALL(), ent()], [], pins), []);
  assert.equal(eaushadhiServerApproved(cfg, EAUSHADHI_SERVER_BRANCH, "9".repeat(40), "9".repeat(40), "M", pins), true);
  for (const bad of [{ status: "A" }, { status: "D" }, { status: "R" }, { committedBlob: "8".repeat(40) }, { workingBlob: "8".repeat(40) }]) assert.equal(eaushadhiServerScopeViolations(EAUSHADHI_SERVER_BRANCH, [ent(bad)], [], pins).length, 1, JSON.stringify(bad));
  // unpinned (as in EA_PINS) it is refused, as is a CONFIG_ENTRY pin on any other path, and no other path may be "M"
  assert.equal(eaushadhiServerScopeViolations(EAUSHADHI_SERVER_BRANCH, [ent()], [], EA_PINS).length, 1);
  assert.equal(eaushadhiServerApproved("supabase/tests/eaushadhi/00_fixture.sql", EAUSHADHI_SERVER_BRANCH, "c".repeat(40), "c".repeat(40), "M", EA_PINS), false);
  assert.equal(eaushadhiServerApproved("supabase/functions/x/index.ts", EAUSHADHI_SERVER_BRANCH, "a".repeat(40), "a".repeat(40), "M", { "supabase/functions/x/index.ts": { blob: "a".repeat(40), type: "CONFIG_ENTRY" } }), false);
  assert.equal(eaushadhiServerApproved(cfg, "main", "9".repeat(40), "9".repeat(40), "M", pins), false);
});
// EA11: the only approved supabase/config.toml content for the EA support-doc function is one [functions.eaushadhi-support-doc-verify] stanza with verify_jwt = true.
// Pure comparison of the base (origin/main) and head config text. Once main already carries the approved stanza, an unchanged config is correct; any other change is refused.
const EA_STANZA = "[functions.eaushadhi-support-doc-verify]";
const EA_BLOCK_RE = /\n?\[functions\.eaushadhi-support-doc-verify\]\n(?:(?!\[)[^\n]*(?:\n|$))*/g;
const eaNorm = (t) => t.replace(/\r\n/g, "\n").replace(/\s+$/g, "");
export function eaConfigViolations(baseToml, headToml) {
  const base = eaNorm(baseToml), head = eaNorm(headToml), out = [];
  const headHas = head.split("\n").filter((l) => l.trim() === EA_STANZA).length;
  if (headHas !== 1) out.push(`head must carry exactly one ${EA_STANZA} stanza (found ${headHas})`);
  else {
    const block = (head.match(EA_BLOCK_RE) || [""])[0].split("\n").map((l) => l.trim()).filter((l) => l && l !== EA_STANZA && !l.startsWith("#"));
    if (block.length !== 1 || block[0] !== "verify_jwt = true") out.push(`the stanza must contain exactly verify_jwt = true (found: ${block.join(" | ")})`);
  }
  const baseHas = base.split("\n").some((l) => l.trim() === EA_STANZA);
  if (baseHas) { if (head !== base) out.push("main already carries the approved stanza: config.toml must be unchanged"); }
  else if (headHas === 1 && eaNorm(head.replace(EA_BLOCK_RE, "\n")) !== base) out.push("config.toml must differ from main only by the one added stanza and remove nothing");
  return out;
}
test("EA11 the real config.toml on this branch is main's, or main's plus exactly the one approved [functions.eaushadhi-support-doc-verify] stanza with verify_jwt = true, and removes nothing", () => {
  if (git("branch", "--show-current").trim() !== EAUSHADHI_SERVER_BRANCH && !process.env.GITHUB_HEAD_REF) return;
  const show = (ref) => git("show", `${ref}:supabase/config.toml`);
  assert.deepEqual(eaConfigViolations(show("origin/main"), show("HEAD")), []);
});
test("EA11b regression evidence: accepted and refused config.toml changes (synthetic)", () => {
  const BASE = "project_id = \"x\"\n\n[functions.a]\nverify_jwt = false\n";
  const ST = "\n[functions.eaushadhi-support-doc-verify]\n# platform JWT verification stays on\nverify_jwt = true\n";
  // positive: stanza added to a base without it; unchanged config when main already has it (also with CRLF)
  assert.deepEqual(eaConfigViolations(BASE, BASE + ST), []);
  assert.deepEqual(eaConfigViolations(BASE + ST, BASE + ST), []);
  assert.deepEqual(eaConfigViolations((BASE + ST).replace(/\n/g, "\r\n"), BASE + ST), []);
  // negative: no stanza at all, wrong value, extra key, duplicate stanza
  assert.notEqual(eaConfigViolations(BASE, BASE).length, 0);
  assert.notEqual(eaConfigViolations(BASE, BASE + ST.replace("true", "false")).length, 0);
  assert.notEqual(eaConfigViolations(BASE, BASE + ST + "import_map = \"x\"\n").length, 0);
  assert.notEqual(eaConfigViolations(BASE + ST, BASE + ST + ST).length, 0);
  // negative: unauthorised additions, deletions and modifications beside the stanza
  assert.notEqual(eaConfigViolations(BASE, BASE + ST + "\n[functions.evil]\nverify_jwt = false\n").length, 0);
  assert.notEqual(eaConfigViolations(BASE + ST, BASE + ST + "\n[functions.evil]\nverify_jwt = false\n").length, 0);
  assert.notEqual(eaConfigViolations(BASE + ST, "project_id = \"x\"\n" + ST).length, 0, "deleting another stanza is refused");
  assert.notEqual(eaConfigViolations(BASE + ST, BASE.replace("false", "true") + ST).length, 0, "modifying another value is refused");
  assert.notEqual(eaConfigViolations(BASE + ST, BASE + ST.replace("true", "false")).length, 0, "weakening the approved value is refused");
  assert.notEqual(eaConfigViolations(BASE, BASE.replace("false", "true") + ST).length, 0, "a modification riding along with the addition is refused");
});
test("EA5 a dirty working-tree modification of a pinned file fails", () => {
  const p = "supabase/tests/eaushadhi/00_fixture.sql";
  assert.equal(eaushadhiServerApproved(p, EAUSHADHI_SERVER_BRANCH, EA_PINS[p].blob, "DIRTY_CONTENT", "A", EA_PINS), false);
  assert.equal(eaushadhiServerScopeViolations(EAUSHADHI_SERVER_BRANCH, [eaEntry(p, { workingBlob: "DIRTY_CONTENT" })], [], EA_PINS).length, 1);
});
test("EA6 an untracked unauthorised supabase file fails", () => {
  const v = eaushadhiServerScopeViolations(EAUSHADHI_SERVER_BRANCH, EA_ALL(), ["supabase/migrations/20261220150000_eaushadhi_untracked.sql"], EA_PINS);
  assert.equal(v.length, 1);
  assert.match(v[0], /untracked/);
});
test("EA7 modifying, deleting or renaming an existing applied migration fails, even if its path were pinned", () => {
  const applied = "supabase/migrations/20260902093158_eaushadhi_portal_review_and_readiness_layer_v2.sql";
  for (const status of ["M", "D", "R", "T", "C"]) {
    assert.equal(eaushadhiServerApproved(applied, EAUSHADHI_SERVER_BRANCH, EA_PINS[applied].blob, EA_PINS[applied].blob, status, EA_PINS), false, status);
    assert.equal(eaushadhiServerScopeViolations(EAUSHADHI_SERVER_BRANCH, [eaEntry(applied, { status })], [], EA_PINS).length, 1, status);
  }
  // an unpinned existing migration modified or deleted is likewise rejected
  for (const status of ["M", "D"]) assert.equal(eaushadhiServerScopeViolations(EAUSHADHI_SERVER_BRANCH, [{ path: "supabase/migrations/20260901144223_create_regulatory_foundation.sql", status, committedBlob: "f".repeat(40), workingBlob: "f".repeat(40) }], [], EA_PINS).length, 1);
  // a pin whose type does not match its path shape is never honoured
  assert.equal(eaushadhiServerApproved("supabase/migrations/20261221120000_ei_x.sql", EAUSHADHI_SERVER_BRANCH, "a".repeat(40), "a".repeat(40), "A", { "supabase/migrations/20261221120000_ei_x.sql": { blob: "a".repeat(40), type: "NEW_MIGRATION" } }), false);
  assert.equal(eaushadhiServerApproved("supabase/tests/eaushadhi/x.sql", EAUSHADHI_SERVER_BRANCH, "a".repeat(40), "a".repeat(40), "A", { "supabase/tests/eaushadhi/x.sql": { blob: "a".repeat(40), type: "BOGUS" } }), false);
});
test("EA8 existing approved lanes are unaffected: an EI server blob is still admitted on its branch and still refused by the e-Aushadhi lane", () => {
  const [p, blob] = Object.entries(eaLaneControlEiServerBlobs)[0];
  assert.equal(eaLaneControlEiServerApproved(p, eaLaneControlEiBranch, blob, blob), true);
  assert.equal(eaushadhiServerApproved(p, eaLaneControlEiBranch, blob, blob, "A", { [p]: { blob, type: "NEW_MIGRATION" } }), false, "the e-Aushadhi lane never admits on another lane's branch");
  assert.equal(eaLaneControlEiServerApproved("supabase/tests/eaushadhi/00_fixture.sql", EAUSHADHI_SERVER_BRANCH, "a".repeat(40), "a".repeat(40)), false, "the EI lanes never admit an e-Aushadhi path");
});
test("EA9 the shipped pin block is exactly the committed supabase diff on the e-Aushadhi branch (no wildcard, only added files, only the four approved change types)", () => {
  for (const [p, pin] of Object.entries(EAUSHADHI_SERVER_PINS)) {
    assert.match(p, /^supabase\/(migrations\/\d{14}_(eaushadhi|wp07)_[a-z0-9_]+\.sql|migrations\/(20260901144223_create_regulatory_foundation|20260901150723_add_immutable_source_capture_and_relational_resolution)\.sql|functions\/eaushadhi-support-doc-verify\/index\.ts|config\.toml|tests\/eaushadhi\/[A-Za-z0-9_./-]+)$/, p);
    assert.ok(!p.includes("*"), p);
    assert.match(pin.blob, /^[0-9a-f]{40}$/);
    assert.ok(["NEW_MIGRATION", "HISTORICAL_REGISTRATION", "SERVER_TEST", "EDGE_FUNCTION", "CONFIG_ENTRY"].includes(pin.type));
  }
});

test("S7 every dynamic string in the new UI goes through textContent/createTextNode or the escaper", () => {
  assert.equal(/\.innerHTML\s*=/.test(ui.replace(/panel\.replaceChildren/g, "")), false, "no innerHTML assignment in ui module");
  assert.equal(/insertAdjacentHTML|document\.write/.test(ui + core), false);
});

test("S8 Manage Products: pre-check never disables Confirm and never calls a writer itself", () => {
  const seg = products.slice(products.indexOf("async function toggleSkuActive"));
  const pre = seg.slice(0, seg.indexOf("const governance = await promptGovernance"));
  assert.equal(/governanceConfirm|disabled\s*=/.test(pre), false);
  assert.equal(/rpc_set_product_sku_active/.test(pre), false);
});

test("S9 merged products.js RPC surface is the exact reviewed call-site multiset (no wildcard or new writer)", () => {
  const rpcs = (t) => [...t.matchAll(/\.rpc\(\s*["'`]([^"'`]+)["'`]/g)].map((m) => m[1]).sort();
  const base = rpcs(git("show", "origin/main:public/shared/js/products.js"));
  const now = rpcs(products);
  assert.deepEqual(now, ["get_user_permissions", "rpc_create_product", "rpc_create_product_sku", "rpc_get_latest_governed_cost_period_start", "rpc_get_product_sku_readiness", "rpc_get_sku_activation_check", "rpc_set_product_sku_active", "rpc_update_product", "rpc_update_product", "rpc_update_product_sku", "rpc_wp10_preview_product_subgroup_impact"]);
  assert.ok(base.includes("rpc_get_sku_activation_check"));
  assert.equal(now.filter((n) => n === "rpc_wp10_preview_product_subgroup_impact").length, 1, "the preview endpoint is called from exactly one site");
  assert.deepEqual(base.filter((n) => !now.includes(n)), []);
  assert.equal((products.match(/\.from\(\s*["'`]/g) || []).length, (git("show", "origin/main:public/shared/js/products.js").match(/\.from\(\s*["'`]/g) || []).length);
});

test("S10 impact preview: exactly one literal read-only RPC call site; the existing writer call sites are unchanged; preview code never disables Confirm or calls a writer", () => {
  const baseProducts = git("show", "origin/main:public/shared/js/products.js");
  const count = (t, re) => (t.match(re) || []).length;
  assert.equal(count(products, /"rpc_update_product"/g), count(baseProducts, /"rpc_update_product"/g), "writer call sites unchanged");
  assert.equal(count(products, /supabase\.rpc\("rpc_wp10_preview_product_subgroup_impact"/g), 1, "exactly one literal call site (so the WP08 surface pins see the exact name)");
  assert.match(core, /export const PREVIEW_RPC = "rpc_wp10_preview_product_subgroup_impact";/);
  const seg = products.slice(products.indexOf("let attempt = null;"), products.indexOf("if (!governance) return;", products.indexOf("let attempt = null;")));
  assert.equal(/governanceConfirm|disabled\s*=|rpc_update_product|rpc_create_product/.test(seg), false);
  assert.match(seg, /wp10ProductAttemptValid\(attempt\)/);
});

test("S11 the offline CI gate requires the preview suites (PG fixture + Chromium + generator parity) and rejects skips, keeping every earlier suite", () => {
  const wf = fs.readFileSync(path.join(root, ".github/workflows/wp10-g2-offline-verification.yml"), "utf8");
  for (const suite of ["client-units", "sw-delivery", "source", "draft-sql-static", "horizon", "guards", "provenance", "preview"]) assert.match(wf, new RegExp(`\\b${suite}\\b`), suite);
  for (const f of ["browser-products.test.mjs", "browser-readiness.test.mjs", "browser-preview.test.mjs"]) assert.match(wf, new RegExp(f.replace(".", "\\.")));
  assert.match(wf, /gen-proposal-06\.mjs/);
  assert.match(wf, /grep -q '\^SKIPPED'/);
  assert.match(wf, /# \(fail\|skipped\|cancelled\)/);
});

test("EI owner-approved delta rejects unreviewed blobs, branches, paths and base drift", () => {
 const f="public/shared/js/module-registry.js", blob=EI_CLIENT_BLOBS[f];
 assert.ok(eiRegistryApproved(f,EI_BRANCH,blob,blob,EI_REGISTRY_BASE));
 assert.equal(eiRegistryApproved(f,EI_BRANCH,blob,blob,"other"),false);
 assert.equal(eiRegistryApproved(f,"other",blob,blob,EI_REGISTRY_BASE),false);
 assert.equal(eiClientApproved(f,EI_BRANCH,blob,"dirty"),false);
 assert.equal(eiClientApproved(f,EI_BRANCH,"other","other"),false);
 assert.equal(eiClientApproved("public/sw.js",EI_BRANCH,blob,blob),false);
});

test("R8 governance permits only the reviewed migration and its fixture on the draft branch", () => {
  for (const [file, blob] of Object.entries(EI_ACCESS_GOVERNANCE_SERVER_BLOBS)) {
    assert.equal(eiServerApproved(file, EI_ACCESS_GOVERNANCE_BRANCH, blob, blob), true);
    assert.equal(eiServerApproved(file, EI_ACCESS_GOVERNANCE_BRANCH, blob, "dirty"), false);
    assert.equal(eiServerApproved(file, EI_BRANCH, blob, blob), false);
    assert.equal(eiServerApproved(file + ".copy", EI_ACCESS_GOVERNANCE_BRANCH, blob, blob), false);
  }
  assert.equal(eiServerApproved("public/sw.js", EI_ACCESS_GOVERNANCE_BRANCH, "x", "x"), false);
});

test("EI registered migration and fixture permits reject drift and other branches",()=>{for(const [f,blob] of Object.entries(EI_SERVER_BLOBS)){assert.ok(eiServerApproved(f,EI_BRANCH,blob,blob));assert.equal(eiServerApproved(f,EI_BRANCH,blob,"dirty"),false);assert.equal(eiServerApproved(f,"other",blob,blob),false);}assert.equal(eiServerApproved("public/sw.js",EI_BRANCH,"x","x"),false);});

test("EI R5 exact page-local blob permits reject drift, old branch, and registry or server changes",()=>{for(const [f,blob] of Object.entries(EI_R5_CLIENT_BLOBS)){assert.ok(eiClientApproved(f,EI_R5_BRANCH,blob,blob));assert.equal(eiClientApproved(f,EI_R5_BRANCH,blob,"dirty"),false);assert.equal(eiClientApproved(f,EI_BRANCH,blob,blob),false);}assert.equal(eiClientApproved("public/shared/js/module-registry.js",EI_R5_BRANCH,EI_CLIENT_BLOBS["public/shared/js/module-registry.js"],EI_CLIENT_BLOBS["public/shared/js/module-registry.js"]),false);assert.equal(eiServerApproved(Object.keys(EI_SERVER_BLOBS)[0],EI_R5_BRANCH,Object.values(EI_SERVER_BLOBS)[0],Object.values(EI_SERVER_BLOBS)[0]),false);});

test("EI dashboard maturity permits only exact three client blobs on its own branch",()=>{for(const [f,blob] of Object.entries(EI_MATURITY_CLIENT_BLOBS)){assert.ok(eiClientApproved(f,EI_MATURITY_BRANCH,blob,blob));assert.equal(eiClientApproved(f,EI_MATURITY_BRANCH,blob,"dirty"),false);assert.equal(eiClientApproved(f,EI_R5_BRANCH,blob,blob),false);assert.equal(eiClientApproved(f,EI_MATURITY_BRANCH,EI_R5_CLIENT_BLOBS[f],EI_R5_CLIENT_BLOBS[f]),false);}assert.equal(eiClientApproved("public/sw.js",EI_MATURITY_BRANCH,"x","x"),false);assert.equal(eiRegistryApproved("public/shared/js/module-registry.js",EI_MATURITY_BRANCH,EI_CLIENT_BLOBS["public/shared/js/module-registry.js"],EI_CLIENT_BLOBS["public/shared/js/module-registry.js"],EI_REGISTRY_BASE),false);const f=Object.keys(EI_SERVER_BLOBS)[0];assert.equal(eiServerApproved(f,EI_MATURITY_BRANCH,EI_SERVER_BLOBS[f],EI_SERVER_BLOBS[f]),false);});

test("R8 Debtor KYC permits only the installed migration and exact regression files", () => {
  for (const [file, blob] of Object.entries(EI_DEBTOR_KYC_SERVER_BLOBS)) {
    assert.equal(eiServerApproved(file, EI_DEBTOR_KYC_BRANCH, blob, blob), true);
    assert.equal(eiServerApproved(file, EI_DEBTOR_KYC_BRANCH, blob, "dirty"), false);
    assert.equal(eiServerApproved(file, EI_BRANCH, blob, blob), false);
    assert.equal(eiServerApproved(file + ".copy", EI_DEBTOR_KYC_BRANCH, blob, blob), false);
  }
  assert.equal(eiServerApproved("public/sw.js", EI_DEBTOR_KYC_BRANCH, "x", "x"), false);
});


test("Debtor KYC placement refinement approves only its five exact client blobs on its own branch", () => {
  for (const [file, blob] of Object.entries(EI_KYC_PLACEMENT_BLOBS)) {
    assert.equal(eiClientApproved(file, EI_KYC_PLACEMENT_BRANCH, blob, blob), true);
    assert.equal(eiClientApproved(file, EI_KYC_PLACEMENT_BRANCH, blob, "dirty"), false);
    assert.equal(eiClientApproved(file, EI_DEBTOR_KYC_CLIENT_BRANCH, blob, blob), blob === EI_DEBTOR_KYC_CLIENT_BLOBS[file]);
  }
  assert.equal(eiClientApproved("public/sw.js", EI_KYC_PLACEMENT_BRANCH, "x", "x"), false);
});

test("Debtor KYC Overview client pins: exact client paths and content, this head branch only; nothing else is opened", () => {
  assert.ok(Object.keys(EI_KYC_OVERVIEW_CLIENT_BLOBS).length >= 13);
  for (const [file, blob] of Object.entries(EI_KYC_OVERVIEW_CLIENT_BLOBS)) {
    assert.match(file, /^public\/shared\/(css\/sasv-debtor-kyc-overview\.css|debtor-kyc\.html|executive-mis-dashboard\.html|js\/(debtor-kyc[a-z-]*|executive-mis-dashboard)\.js)$/, `${file} is an Overview client file`);
    assert.match(blob, /^[0-9a-f]{40}$/);
    assert.equal(eiClientApproved(file, EI_KYC_OVERVIEW_CLIENT_BRANCH, blob, blob), true);
    assert.equal(eiClientApproved(file, EI_KYC_OVERVIEW_CLIENT_BRANCH, blob, "dirty"), false, "uncommitted content is never approved");
    assert.equal(eiClientApproved(file, EI_KYC_OVERVIEW_CLIENT_BRANCH, "0".repeat(40), "0".repeat(40)), false, "any other content is refused");
    assert.equal(eiClientApproved(file + ".copy", EI_KYC_OVERVIEW_CLIENT_BRANCH, blob, blob), false, "any other path is refused");
    for (const other of [EI_KYC_WORKBENCH_BRANCH, EI_DEBTOR_KYC_CLIENT_BRANCH, EI_KYC_PLACEMENT_BRANCH, EI_BRANCH, "main", "other"]) assert.equal(eiClientApproved(file, other, blob, blob), false, `${other} cannot use the Overview pin`);
  }
  for (const forbidden of ["public/sw.js", "package.json", "main.js", "public/shared/js/module-registry.js", "public/shared/js/ei-capabilities.js", "supabase/migrations/20261214175407_debtor_kyc_management_overview.sql"]) {
    assert.equal(Object.hasOwn(EI_KYC_OVERVIEW_CLIENT_BLOBS, forbidden), false, `${forbidden} is not pinned`);
    assert.equal(eiClientApproved(forbidden, EI_KYC_OVERVIEW_CLIENT_BRANCH, "x", "x"), false);
    assert.equal(eiServerApproved(forbidden, EI_KYC_OVERVIEW_CLIENT_BRANCH, "x", "x"), false, "the client branch authorises no server path");
  }
  assert.deepEqual(eiPeriodicPins("main"), [], "the Periodic Reporting pins are empty on every other branch");
  assert.equal(eiPeriodicPins(EI_PERIODIC_CLIENT_BRANCH).length, Object.keys(EI_PERIODIC_CLIENT_BLOBS).length);
  assert.ok(Object.keys(EI_PERIODIC_CLIENT_BLOBS).every((p) => !/^(supabase|electron|\.github)\//.test(p) && p !== "public/sw.js"), "no server, Electron, workflow or service-worker path is ever pinned");
  assert.deepEqual(eiKycOverviewPins("main"), []);
  assert.equal(eiKycOverviewPins(EI_KYC_OVERVIEW_CLIENT_BRANCH).length, Object.keys(EI_KYC_OVERVIEW_CLIENT_BLOBS).length);
});

test("Debtor KYC client approves only the committed page-local blobs on its implementation branch", () => {
  for (const [file, blob] of Object.entries(EI_DEBTOR_KYC_CLIENT_BLOBS)) {
    assert.equal(eiClientApproved(file, EI_DEBTOR_KYC_CLIENT_BRANCH, blob, blob), true);
    assert.equal(eiClientApproved(file, EI_DEBTOR_KYC_CLIENT_BRANCH, blob, "dirty"), false);
    assert.equal(eiClientApproved(file, EI_DEBTOR_KYC_BRANCH, blob, blob), false);
  }
  assert.equal(eiClientApproved("public/sw.js", EI_DEBTOR_KYC_CLIENT_BRANCH, "x", "x"), false);
  assert.equal(eiRegistryApproved("public/shared/js/module-registry.js", EI_DEBTOR_KYC_CLIENT_BRANCH, "x", "x", EI_REGISTRY_BASE), false);
});


test("Final retirement permits only exact client blobs and original route deletions on its own branch", () => {
  for (const [f, blob] of Object.entries(EI_FINAL_RETIREMENT_BLOBS)) {
    assert.equal(eiClientApproved(f, EI_FINAL_RETIREMENT_BRANCH, blob, blob), true);
    assert.equal(eiClientApproved(f, EI_FINAL_RETIREMENT_BRANCH, blob, "dirty"), false);
    assert.equal(eiClientApproved(f, "other", blob, blob), false);
  }
  for (const [f, blob] of Object.entries(EI_FINAL_RETIREMENT_DELETIONS)) {
    assert.equal(eiRetirementDeletionApproved(f, EI_FINAL_RETIREMENT_BRANCH, blob, false, false), true);
    assert.equal(eiRetirementDeletionApproved(f, EI_FINAL_RETIREMENT_BRANCH, blob, true, false), false);
    assert.equal(eiRetirementDeletionApproved(f, EI_FINAL_RETIREMENT_BRANCH, blob, false, true), false);
    assert.equal(eiRetirementDeletionApproved(f, EI_FINAL_RETIREMENT_BRANCH, "other", false, false), false);
    assert.equal(eiRetirementDeletionApproved(f, "other", blob, false, false), false);
  }
});

test("R8 Alerts closure permits only the exact registered migration on its approved branch", () => {
  const migration = "supabase/migrations/20261211125141_ei_r8_management_alerts_evidence_metadata.sql";
  const branch = "codex/ei-r8-evidence-metadata";
  const blob = "188ac2f5d4b4b5e49533991905bc4813a9b48a43";
  assert.equal(eiServerApproved(migration, branch, blob, blob), true);
  assert.equal(eiServerApproved(migration, "main", blob, blob), false);
  assert.equal(eiServerApproved(migration + ".copy", branch, blob, blob), false);
  assert.equal(eiServerApproved(migration, branch, "drift", "drift"), false);
  assert.equal(eiServerApproved(migration, branch, blob, "drift"), false);
});

test("EI R8 final client permits only the exact accepted client blobs on its own branch", () => {
  for (const [f, blob] of Object.entries(EI_R8_FINAL_CLIENT_BLOBS)) {
    assert.equal(eiClientApproved(f, EI_R8_FINAL_CLIENT_BRANCH, blob, blob), true);
    assert.equal(eiClientApproved(f, "main", blob, blob), false);
    assert.equal(eiClientApproved(f, EI_R8_FINAL_CLIENT_BRANCH, "drift", "drift"), false);
    assert.equal(eiClientApproved(f, EI_R8_FINAL_CLIENT_BRANCH, blob, "dirty"), false);
  }
  assert.equal(eiClientApproved("public/sw.js", EI_R8_FINAL_CLIENT_BRANCH, "x", "x"), false);
  assert.equal(eiClientApproved("public/shared/js/module-registry.js", EI_R8_FINAL_CLIENT_BRANCH, "x", "x"), false);
});


test("KYC overview server permits only exact approved blobs on its own branch", async () => {
  const { EI_KYC_OVERVIEW_SERVER_BRANCH: branch, EI_KYC_OVERVIEW_SERVER_BLOBS: pins } = await import("./ei-approved-delta.mjs");
  assert.equal(Object.keys(pins).length, 2);
  for (const [file, blob] of Object.entries(pins)) {
    assert.equal(eiServerApproved(file, branch, blob, blob), true);
    assert.equal(eiServerApproved(file, branch, blob, "dirty"), false);
    assert.equal(eiServerApproved(file, branch, "drift", "drift"), false);
    assert.equal(eiServerApproved(file, "main", blob, blob), false);
    assert.equal(eiServerApproved(file + ".copy", branch, blob, blob), false);
  }
  assert.equal(eiServerApproved("public/sw.js", branch, "x", "x"), false);
});


test("PEC protected paths admit only the exact KYC overview server payload", async () => {
  const { EI_KYC_OVERVIEW_SERVER_BRANCH: branch, EI_KYC_OVERVIEW_SERVER_BLOBS: pins } = await import("./ei-approved-delta.mjs");
  const paths = Object.keys(pins);
  const ctx = { headBranch: branch, readText: f => read(f) };
  assert.deepEqual(rejectedProtectedPaths(paths, false, ctx), []);
  assert.deepEqual(rejectedProtectedPaths(paths, false, { ...ctx, headBranch: "main" }), paths);
  assert.deepEqual(rejectedProtectedPaths(paths, false, { ...ctx, readText: f => read(f) + "\\n-- drift" }), paths);
  assert.deepEqual(rejectedProtectedPaths(paths), paths);
  assert.deepEqual(rejectedProtectedPaths(["public/sw.js"], false, ctx), ["public/sw.js"]);
});

test("Fill Planner client pins permit exactly the four reviewed blobs on their own branch and reject drift, other branches and other paths", () => {
  const [file, blob] = Object.entries(FILL_PLANNER_CLIENT_BLOBS)[0];
  assert.equal(Object.keys(FILL_PLANNER_CLIENT_BLOBS).length, 4);
  assert.equal(fillPlannerClientApproved(file, FILL_PLANNER_CLIENT_BRANCH, blob, blob), true);
  assert.equal(fillPlannerClientApproved(file, FILL_PLANNER_CLIENT_BRANCH, "0".repeat(40), blob), false);
  assert.equal(fillPlannerClientApproved(file, FILL_PLANNER_CLIENT_BRANCH, blob, "DIRTY_CONTENT"), false);
  assert.equal(fillPlannerClientApproved(file, "claude/other-branch", blob, blob), false);
  assert.equal(fillPlannerClientApproved("public/shared/js/module-registry.js", FILL_PLANNER_CLIENT_BRANCH, blob, blob), false);
  assert.equal(fillPlannerClientApproved("public/sw.js", FILL_PLANNER_CLIENT_BRANCH, blob, blob), false);
});
import * as FC from "./ei-approved-delta.mjs";
// ------------------------------------------------------------------------------------------------ guard registration: negative regression

const { EI_FINAL_CLOSURE_BRANCH, EI_FINAL_CLOSURE_BLOBS, EI_FINAL_CLOSURE_SERVER_BLOBS, EI_FINAL_CLOSURE_CI_BLOBS, eiFinalClosurePins, eiClientApproved: fcClientApproved, eiServerApproved: fcServerApproved, eiFinalClosureMigrationApproved } = FC;
const [CP, CB] = Object.entries(EI_FINAL_CLOSURE_BLOBS)[0], [MP1, MB1] = Object.entries(EI_FINAL_CLOSURE_SERVER_BLOBS)[0], [MP2] = Object.entries(EI_FINAL_CLOSURE_SERVER_BLOBS)[1];
const WRONG = "0".repeat(40);
test("registry: exact path + branch + blob for client files; wrong hash, unapproved path, wrong branch or dirty working copy all fail", () => {
  assert.equal(fcClientApproved(CP, EI_FINAL_CLOSURE_BRANCH, CB, CB), true);
  assert.equal(fcClientApproved(CP, EI_FINAL_CLOSURE_BRANCH, WRONG, WRONG), false, "wrong committed blob");
  assert.equal(fcClientApproved(CP, EI_FINAL_CLOSURE_BRANCH, CB, WRONG), false, "dirty working copy");
  assert.equal(fcClientApproved("public/shared/js/not-approved.js", EI_FINAL_CLOSURE_BRANCH, CB, CB), false, "unapproved path");
  assert.equal(fcClientApproved(CP, "some/other-branch", CB, CB), false, "wrong branch");
  assert.equal(fcClientApproved("public/sw.js", EI_FINAL_CLOSURE_BRANCH, CB, CB), false, "service worker is never pinned");
  assert.equal(fcClientApproved("public/shared/js/module-registry.js", EI_FINAL_CLOSURE_BRANCH, CB, CB), false, "module registry is never pinned");
});
test("registry: the two migrations are approved only as exact added blobs on the exact branch", () => {
  assert.equal(eiFinalClosureMigrationApproved(MP1, EI_FINAL_CLOSURE_BRANCH, "A", MB1), true);
  for (const [p, b, br, st, why] of [[MP1, WRONG, EI_FINAL_CLOSURE_BRANCH, "A", "wrong blob"], [MP1, MB1, "other", "A", "wrong branch"], [MP1, MB1, EI_FINAL_CLOSURE_BRANCH, "M", "modification"], [MP1, MB1, EI_FINAL_CLOSURE_BRANCH, "D", "deletion"], ["supabase/migrations/20261220060311_ei_periodic_final_operational_641.sql", MB1, EI_FINAL_CLOSURE_BRANCH, "A", "applied CRLF migration"], ["supabase/migrations/29990101000000_other.sql", MB1, EI_FINAL_CLOSURE_BRANCH, "A", "unapproved path"]]) assert.equal(eiFinalClosureMigrationApproved(p, br, st, b), false, why);
  assert.equal(fcServerApproved(MP1, EI_FINAL_CLOSURE_BRANCH, MB1, MB1), true);
  assert.equal(fcServerApproved(MP1, "other", MB1, MB1), false); assert.equal(fcServerApproved(MP1, EI_FINAL_CLOSURE_BRANCH, WRONG, WRONG), false);
});
test("registry: other branches get no final-closure pins; the pin set is exactly 34 client/test + 2 migrations + 1 workflow", () => {
  assert.deepEqual(eiFinalClosurePins("main"), []); assert.deepEqual(eiFinalClosurePins("claude/fill-planner-client-modernisation"), []);
  assert.equal(Object.keys(EI_FINAL_CLOSURE_BLOBS).length, 34); assert.equal(Object.keys(EI_FINAL_CLOSURE_SERVER_BLOBS).length, 2); assert.equal(Object.keys(EI_FINAL_CLOSURE_CI_BLOBS).length, 1);
  assert.equal(eiFinalClosurePins(EI_FINAL_CLOSURE_BRANCH).length, 37);
});
test("PEC protected-path guard: the two migrations pass only on the exact branch with the exact content; edits, other branches and other SQL or the service worker are still rejected", () => {
  const files = Object.fromEntries([MP1, MP2].map((p) => [p, read(p)]));
  const ctx = (branch, over = {}) => ({ headBranch: branch, readText: (p) => over[p] ?? files[p] });
  assert.deepEqual(rejectedProtectedPaths([MP1, MP2], false, ctx(EI_FINAL_CLOSURE_BRANCH)), []);
  assert.deepEqual(rejectedProtectedPaths([MP1], false, ctx("other-branch")), [MP1], "wrong branch");
  assert.deepEqual(rejectedProtectedPaths([MP1], false, ctx(EI_FINAL_CLOSURE_BRANCH, { [MP1]: files[MP1] + "\n-- edit" })), [MP1], "edited content");
  assert.deepEqual(rejectedProtectedPaths(["supabase/migrations/29990101000000_other.sql"], false, ctx(EI_FINAL_CLOSURE_BRANCH)), ["supabase/migrations/29990101000000_other.sql"], "unapproved path");
  assert.deepEqual(rejectedProtectedPaths(["public/sw.js"], false, ctx(EI_FINAL_CLOSURE_BRANCH)), ["public/sw.js"], "service worker");
  assert.deepEqual(rejectedProtectedPaths([MP1], false), [MP1], "no context, no exemption (working-tree changes are never exempt)");
  });
test("workflow pin matches the reviewed server change: two candidate steps and the two migration triggers, nothing else", () => {
  const wf = read(".github/workflows/periodic-reporting.yml");
  assert.match(wf, /ei-final-closure-641-run\.sh/); assert.match(wf, /ei-final-closure-641-origin-run\.sh/);
  assert.match(wf, /20261222110046_ei_final_closure_traded_products_641\.sql/); assert.match(wf, /20261222153000_ei_final_closure_stock_origin_split_641\.sql/);
  assert.ok(fs.existsSync(path.join(root, "scripts/periodic-reporting/ei-final-closure-641-run.sh")) && fs.existsSync(path.join(root, "scripts/periodic-reporting/ei-final-closure-641-origin-run.sh")));
  assert.doesNotMatch(wf, /permissions:\s*\n\s*(contents|id-token|pull-requests): write/);
});
test("Periodic Reporting reliability (PR #726): exact blobs on its own branch only; one exact migration, no service worker, registry or wildcard", () => {
  const { EI_RELIABILITY_BRANCH: B, EI_RELIABILITY_BLOBS: P, EI_RELIABILITY_SERVER_BLOBS: S, EI_RELIABILITY_GUARD_BLOBS: G, EI_RELIABILITY_CI_BLOBS: C } = FC;
  assert.equal(Object.keys(P).length, 38); assert.deepEqual(Object.keys(C), [".github/workflows/periodic-reporting.yml"]);
  for (const [f, b] of Object.entries(P)) {
    assert.match(f, /^(public\/shared\/|scripts\/periodic-reporting\/)[A-Za-z0-9_./-]+$/); assert.match(b, /^[0-9a-f]{40}$/);
    assert.equal(fcClientApproved(f, B, b, b), true); assert.equal(fcClientApproved(f, B, WRONG, WRONG), false); assert.equal(fcClientApproved(f, B, b, WRONG), false); assert.equal(fcClientApproved(f, "other", WRONG, WRONG), false);
  }
  for (const f of ["public/sw.js", "public/shared/js/module-registry.js", "public/shared/js/not-approved.js"]) assert.equal(fcClientApproved(f, B, WRONG, WRONG), false);
  assert.equal([...Object.keys(P), ...Object.keys(C)].some((f) => f.startsWith("supabase/")), false);
  const sql = "supabase/migrations/20261229150000_periodic_sales_import_evidence.sql"; const blob = "1297147120a6b7f320274a8b035b76a13ab38d55", files = { [sql]: read(sql) };
  assert.deepEqual(S, { [sql]: blob }, "exactly one migration");
  assert.equal(sha256(files[sql]), "6f50715c1a59ce397201287f7f3b963d347c90313a3fa24e51458a7ac2a9f17f", "the owner-approved bytes");
  assert.deepEqual(Object.keys(G), ["scripts/lib/pec-protected-path-guard.mjs", "scripts/pec-protected-path-guard.test.mjs"]); for (const [f, b] of Object.entries(G)) { assert.match(b, /^[0-9a-f]{40}$/); assert.equal(fcClientApproved(f, B, b, b), false, "never a client pin"); }
  assert.equal(eiFinalClosurePins(B).length, 42); assert.deepEqual(eiFinalClosurePins("other"), []);
  assert.equal(eiFinalClosureMigrationApproved(sql, B, "A", blob), true); assert.equal(fcServerApproved(sql, B, blob, blob), true);
  for (const [p, br, st, b] of [[sql, B, "A", WRONG], [sql, "other", "A", blob], [sql, EI_FINAL_CLOSURE_BRANCH, "A", blob], [sql, B, "M", blob], [sql, B, "D", blob], [MP1, B, "A", MB1], ["supabase/migrations/29990101000000_other.sql", B, "A", blob]]) assert.equal(eiFinalClosureMigrationApproved(p, br, st, b), false, `${st} ${p} on ${br}`);
  assert.equal(fcServerApproved(sql, B, WRONG, WRONG), false); assert.equal(fcServerApproved(sql, B, blob, WRONG), false, "dirty working copy"); assert.equal(fcServerApproved(sql, "other", blob, blob), false); assert.equal(fcServerApproved(MP1, B, MB1, MB1), false);
  assert.equal(fs.existsSync(path.join(root, "scripts/periodic-reporting/prepared/20261229150000_periodic_sales_import_evidence.sql")), false, "one copy only");
  const ctx = (headBranch, over) => ({ headBranch, readText: (p) => over ?? files[p] });
  assert.deepEqual(rejectedProtectedPaths([sql], false, ctx(B)), []);
  assert.deepEqual(rejectedProtectedPaths([sql], false, ctx("other")), [sql]); assert.deepEqual(rejectedProtectedPaths([sql], false, ctx(B, files[sql] + "\n")), [sql]); assert.deepEqual(rejectedProtectedPaths([sql], false), [sql]);
});
test("Periodic Reporting management refinement (draft): exact blobs on its own branch only; two exact migrations, approved for development and testing, no service worker, registry or wildcard", () => {
  const { EI_MANAGEMENT_BRANCH: B, EI_MANAGEMENT_BLOBS: P, EI_MANAGEMENT_SERVER_BLOBS: S, EI_MANAGEMENT_GUARD_BLOBS: G, EI_MANAGEMENT_CI_BLOBS: C } = FC;
  assert.equal(Object.keys(P).length, 50); assert.deepEqual(Object.keys(C), [".github/workflows/periodic-reporting.yml"]);
  for (const [f, b] of Object.entries(P)) {
    assert.match(f, /^(public\/shared\/|scripts\/periodic-reporting\/)[A-Za-z0-9_./-]+$/); assert.match(b, /^[0-9a-f]{40}$/);
    assert.equal(fcClientApproved(f, B, b, b), true); assert.equal(fcClientApproved(f, B, WRONG, WRONG), false); assert.equal(fcClientApproved(f, B, b, WRONG), false); assert.equal(fcClientApproved(f, "other", b, b), false);
  }
  for (const f of ["public/sw.js", "public/shared/js/module-registry.js", "public/shared/js/not-approved.js"]) assert.equal(fcClientApproved(f, B, WRONG, WRONG), false);
  const sql = "supabase/migrations/20261231090000_periodic_management_indicators.sql", blob = "eef0531fdf8f98be22a5781ea56694ba43931ee7", sql2 = "supabase/migrations/20261231100000_periodic_fg_priority_skus.sql", blob2 = "d4a46bdf790589173184b6eb310d7ebff70aa2c1", files = { [sql]: read(sql), [sql2]: read(sql2) };
  assert.deepEqual(S, { [sql]: blob, [sql2]: blob2 }, "exactly two migrations"); assert.equal(sha256(files[sql2]), "1f2542b981fe1f76b12efb5aefcefed0f13fc64ade5b6f841ae21b5cdbd0ebfb", "the reviewed bytes"); assert.equal(eiFinalClosureMigrationApproved(sql2, B, "A", blob2), true); assert.equal(eiFinalClosureMigrationApproved(sql2, B, "A", blob), false); assert.deepEqual(rejectedProtectedPaths([sql2], false, { headBranch: B, readText: (p) => files[p] }), []); assert.deepEqual(rejectedProtectedPaths([sql2], false, { headBranch: "other", readText: (p) => files[p] }), [sql2]); assert.match(files[sql], /PROPOSED, NOT APPLIED/);
  assert.equal(sha256(files[sql]), "698554cc07a7177eb01f7c9298bee49a34010e2e74435eadeb142498009d2e8c", "the reviewed bytes");
  assert.deepEqual(Object.keys(G), ["scripts/lib/pec-protected-path-guard.mjs", "scripts/pec-protected-path-guard.test.mjs"]); for (const [f, b] of Object.entries(G)) { assert.match(b, /^[0-9a-f]{40}$/); assert.equal(fcClientApproved(f, B, b, b), false, "never a client pin"); }
  assert.equal(eiFinalClosurePins(B).length, 55);
  assert.equal(eiFinalClosureMigrationApproved(sql, B, "A", blob), true); assert.equal(fcServerApproved(sql, B, blob, blob), true);
  for (const [p, br, st, b] of [[sql, B, "A", WRONG], [sql, "other", "A", blob], [sql, FC.EI_RELIABILITY_BRANCH, "A", blob], [sql, B, "M", blob], [sql, B, "D", blob], [MP1, B, "A", MB1], ["supabase/migrations/29990101000000_other.sql", B, "A", blob]]) assert.equal(eiFinalClosureMigrationApproved(p, br, st, b), false, `${st} ${p} on ${br}`);
  assert.equal(fcServerApproved(sql, B, WRONG, WRONG), false); assert.equal(fcServerApproved(sql, B, blob, WRONG), false, "dirty working copy"); assert.equal(fcServerApproved(sql, "other", blob, blob), false); assert.equal(fcServerApproved(MP1, B, MB1, MB1), false);
  const ctx = (headBranch, over) => ({ headBranch, readText: (p) => over ?? files[p] });
  assert.deepEqual(rejectedProtectedPaths([sql], false, ctx(B)), []);
  assert.deepEqual(rejectedProtectedPaths([sql], false, ctx("other")), [sql]); assert.deepEqual(rejectedProtectedPaths([sql], false, ctx(B, files[sql] + "\n")), [sql]); assert.deepEqual(rejectedProtectedPaths([sql], false), [sql]);
});
