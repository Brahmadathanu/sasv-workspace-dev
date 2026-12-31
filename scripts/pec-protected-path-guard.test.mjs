#!/usr/bin/env node
// Mutation-sensitive PEC integration protected-file policy verification.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { rejectedProtectedPaths, INTEGRATION_PROTECTED_PATHS, REVIEWED_SERVER_MIGRATIONS, REVIEWED_WP08_G2_1_PINS, REVIEWED_WP11_V394_PINS, REVIEWED_PEC_V650_PINS, REVIEWED_PEC_V651_PINS, REVIEWED_INVENTORY_CANONICAL_SW_PINS, REVIEWED_FILL_PLANNER_SW_PINS, REVIEWED_INVENTORY_CANONICAL_MIGRATION_PINS, REVIEWED_SASV_RECEIPT_30_MIGRATION_PINS, REVIEWED_SASV_STOCK_POSTING_PINS, REVIEWED_EI_DEBTOR_KYC_TESTS, REVIEWED_EI_STATE_SORTING_FILES } from "./lib/pec-protected-path-guard.mjs";
import fs from "node:fs";
let passed = 0;
function test(name, changed, integration, expected) {
  assert.deepEqual(rejectedProtectedPaths(changed, integration), expected, name);
  console.log("PASS:", name);
  passed++;
}
const migrated = "supabase/migrations/20261112110000_pec_four_gram_material_bom_normalization.sql";
const sw = "public/sw.js";
const illicit = "supabase/migrations/20991231000000_unreviewed_prod_write.sql";
test("integration permits exact inherited G0 migration", [migrated], true, []);
test("integration permits exact reviewed SW change", [sw], true, []);
test("client descendant rejects edited inherited G0 migration", [migrated], false, [migrated]);
test("client descendant rejects edited inherited SW", [sw], false, [sw]);
test("client descendant rejects newly added unreviewed migration", [illicit], false, [illicit]);
test("integration branch rejects arbitrary new migration", [illicit], true, [illicit]);
test("main-based client branch rejects SW change", [sw], false, [sw]);
test("unrelated client sources allowed", ["public/shared/js/procurement-execution-console.js"], false, []);
test("new protected paths never masked by reviewed inherited paths",
 [migrated, sw, illicit], true, [illicit]);
assert.equal(INTEGRATION_PROTECTED_PATHS.size, 12, "exact 10 G0/G1 migrations + #374 Add Line migration + SW");

// --- R13: reviewed server-lane migration (#374) exception: exact path + head branch + content hash.
const addLine = "supabase/migrations/20261112220000_pec_r2_add_line_new_row_status_guard.sql";
const entry = REVIEWED_SERVER_MIGRATIONS[addLine];
assert.ok(entry, "reviewed entry exists");
const goodText = fs.readFileSync(addLine, "utf8");
const ctx = (over = {}) => ({ headBranch: entry.heads[0], readText: () => goodText, ...over });
const t2 = (name, changed, expected, c) => { assert.deepEqual(rejectedProtectedPaths(changed, false, c), expected, name); console.log("PASS:", name); passed++; };
t2("reviewed #374 migration allowed on its named head with exact content", [addLine], [], ctx());
t2("allowed on the dedicated integration head too", [addLine], [], ctx({ headBranch: entry.heads[1] }));
t2("same file rejected on a client descendant branch", [addLine], [addLine], ctx({ headBranch: "claude/pec-r12-resync-collision-ux-20261113" }));
t2("same file rejected when content differs by one byte", [addLine], [addLine], ctx({ readText: () => goodText + "\n-- x" }));
t2("same file rejected when unreadable", [addLine], [addLine], ctx({ readText: () => { throw new Error("nope"); } }));
t2("same file rejected without context (worktree / legacy callers)", [addLine], [addLine], null);
t2("CRLF checkout of identical content still matches", [addLine], [], ctx({ readText: () => goodText.replace(/\n/g, "\r\n") }));
t2("other migrations are NOT exempted by the #374 entry", [illicit, migrated, sw], [illicit, migrated, sw], ctx());
t2("renamed copy of the reviewed SQL is rejected", ["supabase/migrations/20261112220001_copy.sql"], ["supabase/migrations/20261112220001_copy.sql"], ctx());
t2("SW stays protected on the reviewed head", [sw, addLine], [sw], ctx());
const r10 = [
  "supabase/migrations/20261113170715_pec_safe_resync_collision_guard_lock_order.sql",
  "supabase/migrations/20261113172424_pec_safe_resync_collision_preview_ro.sql",
  "supabase/migrations/20261114013211_pec_indent_set_source_pr_lock_prelude.sql",
];
for (const migration of r10) {
  const pin = REVIEWED_SERVER_MIGRATIONS[migration];
  assert.ok(pin && /^[a-f0-9]{64}$/.test(pin.sha256), "R10 reviewed SHA256 pin exists");
  assert.deepEqual(pin.heads, ["integration/pec-erp-staging-20261112"], "R10 restricted to staging branch");
  const text = fs.readFileSync(migration, "utf8");
  const context = { headBranch: "integration/pec-erp-staging-20261112", readText: () => text };
  t2("R10 exact file accepted on integration branch: " + migration, [migration], [], context);
  t2("R10 changed content rejected: " + migration, [migration], [migration],
    { ...context, readText: () => text + "\\n-- malicious change" });
  t2("R10 wrong branch rejected: " + migration, [migration], [migration],
    { ...context, headBranch: "claude/pec-r12-resync-collision-ux-20261113" });
  t2("R10 no context rejected: " + migration, [migration], [migration], null);
  t2("R10 uncommitted content rejected: " + migration, [migration], [migration], null);
}
t2("R10 staging-only pins do not weaken SW or arbitrary SQL rejection",
  [...r10, sw, illicit], [sw, illicit],
  { headBranch: "integration/pec-erp-staging-20261112",
    readText: (p) => fs.readFileSync(p, "utf8") });
// R-2 approval-race correction (#412): proposed, pinned to its own branch and exact content.
const r2fix = "supabase/migrations/20261114135500_pec_indent_set_status_header_lock.sql";
{
  const pin = REVIEWED_SERVER_MIGRATIONS[r2fix];
  assert.ok(pin && /^[a-f0-9]{64}$/.test(pin.sha256), "R-2 reviewed SHA256 pin exists");
  assert.deepEqual(pin.heads, ["claude/pec-r2-approval-race-fix-20261114", "integration/pec-erp-staging-20261112"], "R-2 restricted to its own branch and the staging branch");
  const text = fs.readFileSync(r2fix, "utf8");
  const context = { headBranch: "claude/pec-r2-approval-race-fix-20261114", readText: () => text };
  t2("R-2 exact file accepted on its own branch", [r2fix], [], context);
  t2("R-2 changed content rejected", [r2fix], [r2fix], { ...context, readText: () => text + "\n-- malicious change" });
  t2("R-2 exact file accepted on the staging branch (integration after production approval)", [r2fix], [], { ...context, headBranch: "integration/pec-erp-staging-20261112" });
  t2("R-2 changed content rejected on the staging branch", [r2fix], [r2fix], { ...context, headBranch: "integration/pec-erp-staging-20261112", readText: () => text + "\n-- malicious change" });
  t2("R-2 rejected on another client branch", [r2fix], [r2fix], { ...context, headBranch: "claude/pec-r12-resync-collision-ux-20261113" });
  t2("R-2 rejected without context", [r2fix], [r2fix], null);
  t2("R-2 renamed copy rejected", ["supabase/migrations/20261114135501_copy.sql"], ["supabase/migrations/20261114135501_copy.sql"], context);
}
// Reviewed WP08 G2-1 exception for public/sw.js: exact content + the WP08 G2-1 branch only (mutation-negative).
{
  const pin = REVIEWED_WP08_G2_1_PINS[sw];
  const head = "claude/blissful-thompson-lv1ekb";
  assert.ok(pin && /^[a-f0-9]{64}$/.test(pin.sha256), "WP08 G2-1 sw.js SHA256 pin exists");
  assert.deepEqual(pin.heads, [head], "WP08 G2-1 sw.js exception restricted to its own branch");
  const live = fs.readFileSync(sw, "utf8");
  const lf = live.replace(/\r\n/g, "\n");
  const liveSha = createHash("sha256").update(lf).digest("hex");
  const ctx = (over = {}) => ({ headBranch: head, readText: () => live, ...over });
  const check = (name, changed, expected, c) => { assert.deepEqual(rejectedProtectedPaths(changed, false, c), expected, name); console.log("PASS:", name); passed++; };
  if (liveSha === pin.sha256) {
    assert.ok(lf.includes('const CACHE_NAME = "hub-cache-v393"'), "cache version unchanged");
    for (const m of ["costing-suite-recommended-ui-route", "costing-destination-access", "master-data-selection", "costing-suite-control-center", "master-data-platform|master-data-write-guard", "procurement-execution-console"]) assert.ok(lf.includes(m), `network-first rule present: ${m}`);
    check("WP08 G2-1 sw.js exact reviewed content accepted on its branch", [sw], [], ctx());
    check("WP08 G2-1 sw.js CRLF checkout accepted", [sw], [], ctx({ readText: () => lf.replace(/\n/g, "\r\n") }));
    check("WP08 G2-1 sw.js beside an unrelated migration: migration still rejected", [sw, illicit], [illicit], ctx());
  } else {
    console.log("NOTE: working-tree public/sw.js differs from the WP08 G2-1 pin; acceptance cases skipped (rejection cases below always run)");
  }
  check("WP08 G2-1 sw.js one extra character rejected", [sw], [sw], ctx({ readText: () => lf + "\n// x" }));
  check("WP08 G2-1 sw.js with a bumped cache version rejected", [sw], [sw], ctx({ readText: () => lf.replace("hub-cache-v393", "hub-cache-v394") }));
  check("WP08 G2-1 sw.js with a network-first rule removed rejected", [sw], [sw], ctx({ readText: () => lf.replace("master-data-selection", "master-data-selectio") }));
  check("WP08 G2-1 sw.js rejected on another branch", [sw], [sw], ctx({ headBranch: "claude/pec-r12-resync-collision-ux-20261113" }));
  check("WP08 G2-1 sw.js rejected on the staging branch", [sw], [sw], ctx({ headBranch: "integration/pec-erp-staging-20261112" }));
  check("WP08 G2-1 sw.js rejected without context", [sw], [sw], null);
  check("WP08 G2-1 pin never exempts a migration", [migrated, illicit], [migrated, illicit], ctx());
  check("WP08 G2-1 pin never exempts uncommitted/working-tree changes", [sw], [sw], undefined);
}
// Reviewed main-sync exception for public/sw.js: exact merged content + sync branch only.
{
  const pin = REVIEWED_SERVER_MIGRATIONS[sw];
  const syncHead = "claude/pec-staging-main-sync-20261114";
  assert.ok(pin && /^[a-f0-9]{64}$/.test(pin.sha256), "sw.js reviewed SHA256 pin exists");
  assert.deepEqual(pin.heads, [syncHead], "sw.js exception restricted to the sync branch only");
  const live = fs.readFileSync(sw, "utf8");
  const liveSha = createHash("sha256").update(live.replace(/\r\n/g, "\n")).digest("hex");
  if (liveSha === pin.sha256) {
    const ctx = (over = {}) => ({ headBranch: syncHead, readText: () => live, ...over });
    // content properties of the reviewed merge
    const lf = live.replace(/\r\n/g, "\n");
    assert.ok(lf.includes('const CACHE_NAME = "hub-cache-v393"'), "cache version unchanged");
    assert.ok(/procurement-execution-console\\\.js\$\/\.test\(url\.pathname\)/.test(lf) && /sasv-procurement-execution-console\\\.css\$\/\.test\(url\.pathname\)/.test(lf), "PEC network-first rules present");
    assert.ok(lf.includes("WP08 G2-0") && lf.includes("master-data-platform") && lf.includes("master-data-write-guard") && lf.includes("(?:shared-ui|sasv-bom)"), "main (WP08 G2-0) network-first rules present, including the write-guard module");
    assert.ok(!/<<<<<<<|>>>>>>>/.test(lf), "no conflict markers");
    t2("sw.js exact reviewed merge accepted on the sync branch", [sw], [], ctx());
    t2("sw.js CRLF checkout of the same content accepted", [sw], [], ctx({ readText: () => lf.replace(/\n/g, "\r\n") }));
    t2("sw.js one extra character rejected", [sw], [sw], ctx({ readText: () => lf + "\n// x" }));
    t2("sw.js with the PEC rules removed rejected", [sw], [sw], ctx({ readText: () => lf.replace("procurement-execution-console", "procurement-execution-consolX") }));
    t2("sw.js with the main WP08 rules removed rejected", [sw], [sw], ctx({ readText: () => lf.replace("master-data-platform", "master-data-platfor") }));
    t2("sw.js with a bumped cache version rejected", [sw], [sw], ctx({ readText: () => lf.replace("hub-cache-v393", "hub-cache-v394") }));
    t2("unrelated protected migration still rejected beside the sw.js exception", [sw, illicit, migrated], [illicit, migrated], ctx());
  } else {
    console.log("NOTE: working-tree public/sw.js differs from the reviewed merge pin; acceptance cases skipped (rejection cases below always run)");
  }
  const text = fs.readFileSync(sw, "utf8");
  t2("sw.js rejected on the staging branch itself via the sync pin (integration candidates use the separate inherited list)", [sw], [sw], { headBranch: "integration/pec-erp-staging-20261112", readText: () => text });
  t2("sw.js rejected on another client branch", [sw], [sw], { headBranch: "claude/pec-r12-resync-collision-ux-20261113", readText: () => text });
  t2("sw.js rejected on the R-2 branch", [sw], [sw], { headBranch: "claude/pec-r2-approval-race-fix-20261114", readText: () => text });
  t2("sw.js rejected without context", [sw], [sw], null);
  t2("sw.js rejected when unreadable", [sw], [sw], { headBranch: syncHead, readText: () => { throw new Error("nope"); } });
  t2("sw.js altered on the sync branch rejected", [sw], [sw], { headBranch: syncHead, readText: () => text + "\n// tampered" });
}
// WP11 v394 exception for public/sw.js (PR #467): exact content hash + its own branch only; negative mutations always run.
{
  const pin = REVIEWED_WP11_V394_PINS[sw];
  const head = "review/wp11-pm-bom-v394-minimal-20261117";
  assert.ok(pin && /^[a-f0-9]{64}$/.test(pin.sha256), "WP11 sw.js SHA256 pin exists");
  assert.deepEqual(pin.heads, [head], "WP11 sw.js exception restricted to its own branch");
  const live = fs.readFileSync(sw, "utf8");
  const lf = live.replace(/\r\n/g, "\n");
  const liveIsWp11 = createHash("sha256").update(lf).digest("hex") === pin.sha256;
  const ctx = (over = {}) => ({ headBranch: head, readText: () => live, ...over });
  const c = (name, changed, expected, context) => { assert.deepEqual(rejectedProtectedPaths(changed, false, context), expected, name); console.log("PASS:", name); passed++; };
  if (liveIsWp11) {
    assert.ok(lf.includes('const CACHE_NAME = "hub-cache-v394"'), "v394 cache line");
    c("WP11 sw.js exact content accepted on its branch", [sw], [], ctx());
    c("WP11 sw.js CRLF checkout accepted", [sw], [], ctx({ readText: () => lf.replace(/\n/g, "\r\n") }));
  } else {
    console.log("NOTE: working-tree public/sw.js is no longer the WP11 v394 file (superseded by the v6.5.0 pin); WP11 acceptance cases skipped, rejection cases below always run");
    c("WP11 pin rejects the current (v395) sw.js on the WP11 branch", [sw], [sw], ctx());
  }
  c("WP11 sw.js one extra character rejected", [sw], [sw], ctx({ readText: () => lf + "\n// x" }));
  c("WP11 sw.js with a network-first rule removed rejected", [sw], [sw], ctx({ readText: () => lf.replace("master-data-platform", "master-data-platfor") }));
  c("WP11 sw.js with another cache generation rejected", [sw], [sw], ctx({ readText: () => lf.replace("hub-cache-v394", "hub-cache-v395") }));
  c("WP11 sw.js previous v393 content rejected", [sw], [sw], ctx({ readText: () => lf.replace("hub-cache-v394", "hub-cache-v393") }));
  c("WP11 sw.js rejected on another branch", [sw], [sw], ctx({ headBranch: "claude/pec-r12-resync-collision-ux-20261113" }));
  c("WP11 sw.js rejected on the staging branch", [sw], [sw], ctx({ headBranch: "integration/pec-erp-staging-20261112" }));
  c("WP11 sw.js rejected without context", [sw], [sw], null);
  c("WP11 pin never exempts a migration", [migrated, illicit], [migrated, illicit], ctx());
  c("WP11 pin never exempts a migration beside sw.js", [sw, illicit, migrated], liveIsWp11 ? [illicit, migrated] : [sw, illicit, migrated], ctx());
  c("WP11 pin never exempts uncommitted/working-tree changes", [sw], [sw], undefined);
}
// PEC v6.5.0 release exception for public/sw.js: exact content hash + its own branch only; negative mutations always run.
{
  const pin = REVIEWED_PEC_V650_PINS[sw];
  const head = "claude/busy-brahmagupta-3vslus";
  assert.ok(pin && /^[a-f0-9]{64}$/.test(pin.sha256), "v6.5.0 sw.js SHA256 pin exists");
  assert.deepEqual(pin.heads, [head], "v6.5.0 sw.js exception restricted to its own branch");
  const live = fs.readFileSync(sw, "utf8");
  const lf = live.replace(/\r\n/g, "\n");
  const liveIsV650 = createHash("sha256").update(lf).digest("hex") === pin.sha256;
  assert.ok(lf.includes("pec-modal-stack") && lf.includes("pec-purchase-allocations"), "both PEC modules are network-first");
  if (!liveIsV650) console.log("NOTE: working-tree public/sw.js is no longer the v6.5.0 file (superseded by the v6.5.1 pin); v6.5.0 acceptance cases skipped, rejection cases always run");
  const ctx = (over = {}) => ({ headBranch: head, readText: () => live, ...over });
  const c = (name, changed, expected, context) => { assert.deepEqual(rejectedProtectedPaths(changed, false, context), expected, name); console.log("PASS:", name); passed++; };
  if (liveIsV650) {
    c("v6.5.0 sw.js exact content accepted on its branch", [sw], [], ctx());
    c("v6.5.0 sw.js CRLF checkout accepted", [sw], [], ctx({ readText: () => lf.replace(/\n/g, "\r\n") }));
  } else {
    c("v6.5.0 pin rejects the current (v396) sw.js on the v6.5.0 branch", [sw], [sw], ctx());
  }
  c("v6.5.0 sw.js one extra character rejected", [sw], [sw], ctx({ readText: () => lf + "\n// x" }));
  c("v6.5.0 sw.js with the modal-stack rule removed rejected", [sw], [sw], ctx({ readText: () => lf.replace("pec-modal-stack", "pec-modal-stac") }));
  c("v6.5.0 sw.js with the Purchase Allocations rule removed rejected", [sw], [sw], ctx({ readText: () => lf.replace("pec-purchase-allocations", "pec-purchase-allocation") }));
  c("v6.5.0 sw.js with another cache generation rejected", [sw], [sw], ctx({ readText: () => lf.replace("hub-cache-v395", "hub-cache-v397") }));
  c("v6.5.0 sw.js previous v394 content rejected", [sw], [sw], ctx({ readText: () => lf.replace("hub-cache-v395", "hub-cache-v394") }));
  c("v6.5.0 sw.js rejected on another branch", [sw], [sw], ctx({ headBranch: "claude/pec-r12-resync-collision-ux-20261113" }));
  c("v6.5.0 sw.js rejected on the staging branch", [sw], [sw], ctx({ headBranch: "integration/pec-erp-staging-20261112" }));
  c("v6.5.0 sw.js rejected without context", [sw], [sw], null);
  c("v6.5.0 sw.js rejected when unreadable", [sw], [sw], ctx({ readText: () => { throw new Error("nope"); } }));
  c("v6.5.0 pin never exempts a migration", [migrated, illicit], [migrated, illicit], ctx());
  c("v6.5.0 pin never exempts a migration beside sw.js", [sw, illicit, migrated], liveIsV650 ? [illicit, migrated] : [sw, illicit, migrated], ctx());
  c("v6.5.0 pin never exempts uncommitted/working-tree changes", [sw], [sw], undefined);
}
// PEC v6.5.1 release exception for public/sw.js: exact content hash + its own branch only; negative mutations always run.
{
  const pin = REVIEWED_PEC_V651_PINS[sw];
  const head = "claude/pec-mobile-usability-refinement-2he3l5";
  assert.ok(pin && /^[a-f0-9]{64}$/.test(pin.sha256), "v6.5.1 sw.js SHA256 pin exists");
  assert.deepEqual(pin.heads, [head], "v6.5.1 sw.js exception restricted to its own branch");
  const live = fs.readFileSync(sw, "utf8");
  const lf = live.replace(/\r\n/g, "\n");
  const liveIsV651 = createHash("sha256").update(lf).digest("hex") === pin.sha256;
  if (!liveIsV651) console.log("NOTE: working-tree public/sw.js is no longer the v6.5.1 file (superseded by the inventory canonical pin); v6.5.1 acceptance cases skipped, rejection cases always run");
  if (liveIsV651) assert.ok(lf.includes('const CACHE_NAME = "hub-cache-v396"'), "v396 cache line");
  assert.ok(lf.includes("pec-modal-stack") && lf.includes("pec-purchase-allocations"), "both new PEC modules are network-first");
  const ctx = (over = {}) => ({ headBranch: head, readText: () => live, ...over });
  const c = (name, changed, expected, context) => { assert.deepEqual(rejectedProtectedPaths(changed, false, context), expected, name); console.log("PASS:", name); passed++; };
  if (liveIsV651) {
    c("v6.5.1 sw.js exact content accepted on its branch", [sw], [], ctx());
    c("v6.5.1 sw.js CRLF checkout accepted", [sw], [], ctx({ readText: () => lf.replace(/\n/g, "\r\n") }));
  }
  c("v6.5.1 sw.js one extra character rejected", [sw], [sw], ctx({ readText: () => lf + "\n// x" }));
  c("v6.5.1 sw.js with the modal-stack rule removed rejected", [sw], [sw], ctx({ readText: () => lf.replace("pec-modal-stack", "pec-modal-stac") }));
  c("v6.5.1 sw.js with the Purchase Allocations rule removed rejected", [sw], [sw], ctx({ readText: () => lf.replace("pec-purchase-allocations", "pec-purchase-allocation") }));
  c("v6.5.1 sw.js with another cache generation rejected", [sw], [sw], ctx({ readText: () => lf.replace("hub-cache-v396", "hub-cache-v397") }));
  c("v6.5.1 sw.js previous v395 content rejected", [sw], [sw], ctx({ readText: () => lf.replace("hub-cache-v396", "hub-cache-v395") }));
  c("v6.5.1 sw.js rejected on another branch", [sw], [sw], ctx({ headBranch: "claude/pec-r12-resync-collision-ux-20261113" }));
  c("v6.5.1 sw.js rejected on the staging branch", [sw], [sw], ctx({ headBranch: "integration/pec-erp-staging-20261112" }));
  c("v6.5.1 sw.js rejected without context", [sw], [sw], null);
  c("v6.5.1 sw.js rejected when unreadable", [sw], [sw], ctx({ readText: () => { throw new Error("nope"); } }));
  c("v6.5.1 pin never exempts a migration", [migrated, illicit], [migrated, illicit], ctx());
  c("v6.5.1 pin never exempts a migration beside sw.js", [sw, illicit, migrated], liveIsV651 ? [illicit, migrated] : [sw, illicit, migrated], ctx());
  c("v6.5.1 pin never exempts uncommitted/working-tree changes", [sw], [sw], undefined);
}
// Inventory canonical preview (PR #573) release exception for public/sw.js: exact content hash + its own branch only; negative mutations always run.
{
  const pin = REVIEWED_INVENTORY_CANONICAL_SW_PINS[sw];
  const head = "feat/inventory-canonical-movement-etl";
  assert.ok(pin && /^[a-f0-9]{64}$/.test(pin.sha256), "inventory canonical sw.js SHA256 pin exists");
  assert.deepEqual(pin.heads, [head], "inventory canonical sw.js exception restricted to its own branch");
  const live = fs.readFileSync(sw, "utf8");
  const lf = live.replace(/\r\n/g, "\n");
  const liveIsInv = createHash("sha256").update(lf).digest("hex") === pin.sha256;
  if (liveIsInv) assert.ok(lf.includes('const CACHE_NAME = "hub-cache-v396"'), "cache name stays v396");
  const ctx = (over = {}) => ({ headBranch: head, readText: () => live, ...over });
  const c = (name, changed, expected, context) => { assert.deepEqual(rejectedProtectedPaths(changed, false, context), expected, name); console.log("PASS:", name); passed++; };
  if (liveIsInv) {
    assert.ok(lf.includes("supabaseClient|inventory-preview-session|stock-purchase-explorer|mrp-material-board|canonical-inventory-preview"), "five modules are network-first");
    c("inventory canonical sw.js exact content accepted on its branch", [sw], [], ctx());
    c("inventory canonical sw.js CRLF checkout accepted", [sw], [], ctx({ readText: () => lf.replace(/\n/g, "\r\n") }));
  } else {
    console.log("NOTE: working-tree public/sw.js is not the inventory canonical file; acceptance cases skipped, rejection cases always run");
  }
  c("inventory canonical sw.js one extra character rejected", [sw], [sw], ctx({ readText: () => lf + "\n// x" }));
  c("inventory canonical sw.js with a module removed rejected", [sw], [sw], ctx({ readText: () => lf.replace("canonical-inventory-preview", "canonical-inventory-previe") }));
  c("inventory canonical sw.js with another cache generation rejected", [sw], [sw], ctx({ readText: () => lf.replace("hub-cache-v396", "hub-cache-v397") }));
  c("inventory canonical sw.js rejected on another branch", [sw], [sw], ctx({ headBranch: "claude/pec-r12-resync-collision-ux-20261113" }));
  c("inventory canonical sw.js rejected on the staging branch", [sw], [sw], ctx({ headBranch: "integration/pec-erp-staging-20261112" }));
  c("inventory canonical sw.js rejected without context", [sw], [sw], null);
  c("inventory canonical sw.js rejected when unreadable", [sw], [sw], ctx({ readText: () => { throw new Error("nope"); } }));
  c("inventory canonical pin never exempts a migration beside sw.js", [sw, illicit, migrated], liveIsInv ? [illicit, migrated] : [sw, illicit, migrated], ctx());
}
// Fill Planner client modernisation release exception for public/sw.js (v397): exact content hash + its own branch only; negative mutations always run.
{
  const pin = REVIEWED_FILL_PLANNER_SW_PINS[sw];
  const head = "claude/fill-planner-client-modernisation";
  assert.ok(pin && /^[a-f0-9]{64}$/.test(pin.sha256), "Fill Planner sw.js SHA256 pin exists");
  assert.deepEqual(pin.heads, [head], "Fill Planner sw.js exception restricted to its own branch");
  const live = fs.readFileSync(sw, "utf8");
  const lf = live.replace(/\r\n/g, "\n");
  const liveIsFp = createHash("sha256").update(lf).digest("hex") === pin.sha256;
  if (!liveIsFp) console.log("NOTE: working-tree public/sw.js is no longer the Fill Planner file; acceptance cases skipped, rejection cases always run");
  if (liveIsFp) {
    assert.ok(lf.includes('const CACHE_NAME = "hub-cache-v397"'), "v397 cache line");
    assert.ok(lf.includes("fill-planner(?:-core)?") && lf.includes("sasv-fill-planner"), "Fill Planner assets are network-first");
  }
  const ctx = (over = {}) => ({ headBranch: head, readText: () => live, ...over });
  const c = (name, changed, expected, context) => { assert.deepEqual(rejectedProtectedPaths(changed, false, context), expected, name); console.log("PASS:", name); passed++; };
  if (liveIsFp) {
    c("Fill Planner sw.js exact content accepted on its branch", [sw], [], ctx());
    c("Fill Planner sw.js CRLF checkout accepted", [sw], [], ctx({ readText: () => lf.replace(/\n/g, "\r\n") }));
  }
  c("Fill Planner sw.js one extra character rejected", [sw], [sw], ctx({ readText: () => lf + "\n// x" }));
  c("Fill Planner sw.js with the stylesheet rule removed rejected", [sw], [sw], ctx({ readText: () => lf.replace("sasv-fill-planner", "sasv-fill-plannr") }));
  c("Fill Planner sw.js with another cache generation rejected", [sw], [sw], ctx({ readText: () => lf.replace("hub-cache-v397", "hub-cache-v398") }));
  c("Fill Planner sw.js previous v396 content rejected", [sw], [sw], ctx({ readText: () => lf.replace("hub-cache-v397", "hub-cache-v396") }));
  c("Fill Planner sw.js rejected on another branch", [sw], [sw], ctx({ headBranch: "claude/pec-r12-resync-collision-ux-20261113" }));
  c("Fill Planner sw.js rejected on the staging branch", [sw], [sw], ctx({ headBranch: "integration/pec-erp-staging-20261112" }));
  c("Fill Planner sw.js rejected without context", [sw], [sw], null);
  c("Fill Planner sw.js rejected when unreadable", [sw], [sw], ctx({ readText: () => { throw new Error("nope"); } }));
  c("Fill Planner pin never exempts a migration beside sw.js", [sw, illicit, migrated], liveIsFp ? [illicit, migrated] : [sw, illicit, migrated], ctx());
}
// Receipt 30 production registration is scoped to the three exact SQL files.
{
  const paths = Object.keys(REVIEWED_SASV_RECEIPT_30_MIGRATION_PINS);
  assert.equal(paths.length, 3);
  for (const f of paths) {
    const source = fs.readFileSync(f, "utf8");
    const ctx = { headBranch: "docs/post-c1-closure-evidence", readText: () => source };
    assert.deepEqual(rejectedProtectedPaths([f], false, ctx), []);
    assert.deepEqual(rejectedProtectedPaths([f], false, { ...ctx, readText: () => source + "\n-- mutation" }), [f]);
    assert.deepEqual(rejectedProtectedPaths([f], false, { ...ctx, headBranch: "main" }), [f]);
    assert.deepEqual(rejectedProtectedPaths([f], false), [f]);
    passed += 4;
  }
}

// Receipt 35 stock-posting admission: exact path, exact content, exactly two reviewed branches; nothing else.
{
  const paths = Object.keys(REVIEWED_SASV_STOCK_POSTING_PINS);
  assert.equal(paths.length, 19);
  for (const f of paths) {
    const source = fs.readFileSync(f, "utf8");
    for (const headBranch of ["docs/post-c1-closure-evidence", "claude/inv-final-closure"]) {
      const ctx = { headBranch, readText: () => source };
      assert.deepEqual(rejectedProtectedPaths([f], false, ctx), []);
      assert.deepEqual(rejectedProtectedPaths([f], false, { ...ctx, readText: () => source + " -- mutation" }), [f]);
      passed += 2;
    }
    const ctx = { headBranch: "docs/post-c1-closure-evidence", readText: () => source };
    assert.deepEqual(rejectedProtectedPaths([f], false, { ...ctx, headBranch: "main" }), [f]);
    assert.deepEqual(rejectedProtectedPaths([f], false), [f]);
    assert.deepEqual(rejectedProtectedPaths([f, "supabase/migrations/20261209140001_other.sql"], false, ctx), ["supabase/migrations/20261209140001_other.sql"]);
    passed += 3;
  }
}

// Inventory canonical migrations (PR #573): 64 exact path + exact content + exact branch pins. No wildcard; every mutation is rejected.
{
  const head = "feat/inventory-canonical-movement-etl";
  const pins = REVIEWED_INVENTORY_CANONICAL_MIGRATION_PINS;
  const paths = Object.keys(pins);
  assert.equal(paths.length, 64, "exactly 64 inventory canonical migration pins");
  assert.equal(new Set(paths).size, 64, "pins are unique");
  const must = ["20261208111825_inv_scope_fingerprint_dependency_specific", "20261208111900_inv_indent_priority_neutral_unavailable_mos", "20261208111917_inv_integrity_alert_rules", "20261205165747_inv_movement_canonical_contract_c2_v2"];
  for (const m of must) assert.ok(pins[`supabase/migrations/${m}.sql`], `pin present: ${m}`);
  const extra = "supabase/migrations/20261208999999_inv_unreviewed_extra.sql";
  const cz = (name, changed, expected, context) => { assert.deepEqual(rejectedProtectedPaths(changed, false, context), expected, name); console.log("PASS:", name); passed++; };
  for (const f of paths) {
    const pin = pins[f];
    assert.ok(/^[a-f0-9]{64}$/.test(pin.sha256), `sha256 shape ${f}`);
    assert.deepEqual(pin.heads, [head], `branch-bound ${f}`);
    assert.ok(/^supabase\/migrations\/\d{14}_[a-z0-9_]+\.sql$/.test(f), `exact migration path ${f}`);
    const text = fs.readFileSync(f, "utf8");
    assert.equal(createHash("sha256").update(text.replace(/\r\n/g, "\n")).digest("hex"), pin.sha256, `working tree matches pin ${f}`);
    const ctx = { headBranch: head, readText: () => text };
    assert.deepEqual(rejectedProtectedPaths([f], false, ctx), [], `exact accepted ${f}`);
    assert.deepEqual(rejectedProtectedPaths([f], false, { ...ctx, readText: () => text.replace(/\r?\n/g, "\r\n") }), [], `CRLF checkout accepted ${f}`);
    assert.deepEqual(rejectedProtectedPaths([f], false, { ...ctx, readText: () => text + "\n-- x" }), [f], `one extra line rejected ${f}`);
    assert.deepEqual(rejectedProtectedPaths([f], false, { ...ctx, readText: () => text.replace(/\r\n/g, "\n").replace(/[a-z]/, (c) => (c === "q" ? "r" : "q")) }), [f], `byte changed rejected ${f}`);
    assert.deepEqual(rejectedProtectedPaths([f], false, { ...ctx, headBranch: "claude/pec-r12-resync-collision-ux-20261113" }), [f], `other branch rejected ${f}`);
    assert.deepEqual(rejectedProtectedPaths([f], false, { ...ctx, headBranch: "integration/pec-erp-staging-20261112" }), [f], `staging rejected ${f}`);
    assert.deepEqual(rejectedProtectedPaths([f], false, null), [f], `no context rejected ${f}`);
    assert.deepEqual(rejectedProtectedPaths([f], false, { ...ctx, readText: () => { throw new Error("nope"); } }), [f], `unreadable rejected ${f}`);
    passed++;
  }
  const t1 = fs.readFileSync(paths[0], "utf8");
  const ok = { headBranch: head, readText: (p) => (pins[p] ? fs.readFileSync(p, "utf8") : t1) };
  const renamed = paths[0].replace("/2026", "/2027");
  cz("inventory migrations: a 65th unreviewed migration is rejected", [extra], [extra], ok);
  cz("inventory migrations: pinned set never exempts an unreviewed one beside it", [paths[0], extra], [extra], ok);
  cz("inventory migrations: a renamed (version-shifted) pinned file is rejected", [renamed], [renamed], ok);
  cz("inventory migrations: content of one pinned file under another path rejected", [paths[1]], [paths[1]], { headBranch: head, readText: () => t1 });
  cz("inventory migrations: pin never exempts public/sw.js", [sw], [sw], { headBranch: head, readText: () => "x" });
  cz("inventory migrations: working-tree (undefined ctx) changes rejected", [paths[0]], [paths[0]], undefined);
}
// #400 authenticated-DML correction: proposed, pinned to its own branch (and staging for later integration) and exact content.
const sec400 = "supabase/migrations/20261114160000_pec_revoke_authenticated_dml_policy_link_tables.sql";
{
  const pin = REVIEWED_SERVER_MIGRATIONS[sec400];
  assert.ok(pin && /^[a-f0-9]{64}$/.test(pin.sha256), "#400 reviewed SHA256 pin exists");
  assert.deepEqual(pin.heads, ["claude/pec-400-dml-hardening-20261114", "integration/pec-erp-staging-20261112"], "#400 restricted to its own branch and staging");
  const text = fs.readFileSync(sec400, "utf8");
  const context = { headBranch: "claude/pec-400-dml-hardening-20261114", readText: () => text };
  t2("#400 exact file accepted on its own branch", [sec400], [], context);
  t2("#400 changed content rejected", [sec400], [sec400], { ...context, readText: () => text + "\n-- malicious change" });
  t2("#400 rejected on another client branch", [sec400], [sec400], { ...context, headBranch: "claude/pec-r12-resync-collision-ux-20261113" });
  t2("#400 rejected without context", [sec400], [sec400], null);
}
// Owner-requested PEC S4: two registered production migrations, pinned to the
// dedicated review branch only. Even an additional newline or a different
// branch must fail protected-path authorization.
// Full S4 new plan, atomic generation, and draft reconciliation — exact applied blobs.
const s4horizonguard = [
 ["supabase/migrations/20261122084655_pec_s4_duplicate_pr_horizon_guard.sql",
  "0c29d28eb377b770d112fa69c14da7ca30265bf2d7859d64fbcd5cabe4832685"]
];
for(const [file,sha] of s4horizonguard){
 const content=fs.readFileSync(file,"utf8");
 assert.deepEqual(REVIEWED_SERVER_MIGRATIONS[file],{sha256:sha,heads:["feat/pec-s4-end-to-end-20261122"]});
 assert.equal(createHash("sha256").update(content.replace(/\r\n/g,"\n")).digest("hex"),sha);
 const ctx={headBranch:"feat/pec-s4-end-to-end-20261122",readText:()=>content};
 t2("S4 horizon lock exact accepted",[file],[],ctx);
 t2("S4 horizon lock changed rejected",[file],[file],{...ctx,readText:()=>content+"\n-- tamper"});
 t2("S4 horizon lock wrong branch rejected",[file],[file],{...ctx,headBranch:"main"});
}
const s4uomguard = [
  ["supabase/migrations/20261122084452_pec_s4_duplicate_uom_candidate_guard.sql",
    "bed758b746cfdfe675d85d9205f8c70d89269caf33c9e232eb6561fb34331eca"]
];
for(const [file,sha] of s4uomguard){
 const content=fs.readFileSync(file,"utf8");
 assert.deepEqual(REVIEWED_SERVER_MIGRATIONS[file],{sha256:sha,heads:["feat/pec-s4-end-to-end-20261122"]});
 assert.equal(createHash("sha256").update(content.replace(/\r\n/g,"\n")).digest("hex"),sha);
 const ctx={headBranch:"feat/pec-s4-end-to-end-20261122",readText:()=>content};
 t2("S4 UOM guard exact accepted",[file],[],ctx);
 t2("S4 UOM guard edited rejected",[file],[file],{...ctx,readText:()=>content+"\n-- alter"});
 t2("S4 UOM guard wrong branch rejected",[file],[file],{...ctx,headBranch:"main"});
}
const s4retired = [
  ["supabase/migrations/20261122083956_pec_s4_retire_old_ccf_writer.sql",
   "a19f196fb1230f92563779b223cc509214f704f2b22a0c999e903b100c891f33"]
];
for(const [file,sha] of s4retired){
 const content=fs.readFileSync(file,"utf8");
 assert.deepEqual(REVIEWED_SERVER_MIGRATIONS[file],{sha256:sha,heads:["feat/pec-s4-end-to-end-20261122"]});
 assert.equal(createHash("sha256").update(content.replace(/\r\n/g,"\n")).digest("hex"),sha);
 const ctx={headBranch:"feat/pec-s4-end-to-end-20261122",readText:()=>content};
 t2("S4 retired writer exact content accepted", [file],[],ctx);
 t2("S4 retired writer changed content rejected",[file],[file],{...ctx,readText:()=>content+"\n-- tamper"});
 t2("S4 retired writer other branch rejected",[file],[file],{...ctx,headBranch:"main"});
}
const s4compat = [
  ["supabase/migrations/20261122083237_pec_s4_legacy_electron_compatibility.sql","5aede676c2442410eedfa20ee4f9307f6aebd84f8bfd86223db544f36013ce2e"]
];
const s4e2e = [
  ["supabase/migrations/20261122082353_pec_s4_new_pr_hybrid_plan.sql", "2ef75c2953eea7e6d79b096c549f834acb15b71cae277ff8b2385ab3bea3301b"],
  ["supabase/migrations/20261122082532_pec_s4_hybrid_generator_evidence.sql", "7296a87c0e603c0c9919dcc95ef7a6e690380676c6c552e97b1964eee8f98d70"],
  ["supabase/migrations/20261122082653_pec_s4_reconcile_existing_draft.sql", "dea0c1e12ff1aa909997a0eaf9bfcbdd6f84b3c70e66d8dd5a635f7c3fa59b51"],
];
for (const [file,sha] of s4compat) {
 const pin=REVIEWED_SERVER_MIGRATIONS[file];
 assert.deepEqual(pin,{sha256:sha,heads:["feat/pec-s4-end-to-end-20261122"]});
 const content=fs.readFileSync(file,"utf8");
 assert.equal(createHash("sha256").update(content.replace(/\r\n/g,"\n")).digest("hex"),sha);
 const ctx={headBranch:"feat/pec-s4-end-to-end-20261122",readText:()=>content};
 t2("S4 legacy RPC exact guard accepted: "+file,[file],[],ctx);
 t2("S4 legacy RPC changed SQL rejected: "+file,[file],[file],{...ctx,readText:()=>content+"\n-- extra"});
 t2("S4 legacy RPC wrong branch rejected: "+file,[file],[file],{...ctx,headBranch:"main"});
 t2("S4 legacy RPC unrelated SQL rejected: "+file,[illicit],[illicit],ctx);
}
for (const [file,sha] of s4e2e) {
  assert.deepEqual(REVIEWED_SERVER_MIGRATIONS[file], {sha256:sha,heads:["feat/pec-s4-end-to-end-20261122"]});
  const content=fs.readFileSync(file,"utf8");
  assert.equal(createHash("sha256").update(content.replace(/\r\n/g,"\n")).digest("hex"),sha);
  const ctx={headBranch:"feat/pec-s4-end-to-end-20261122",readText:()=>content};
  t2("S4 E2E exact file accepted: "+file,[file],[],ctx);
  t2("S4 E2E altered file rejected: "+file,[file],[file],{...ctx,readText:()=>content+"\n-- unsafe"});
  t2("S4 E2E wrong branch rejected: "+file,[file],[file],{...ctx,headBranch:"main"});
  t2("S4 E2E no context rejected: "+file,[file],[file],null);
  t2("S4 E2E no unrelated SQL/SW exemption: "+file,[illicit,sw],[illicit,sw],ctx);
}
const s4 = [
  ["supabase/migrations/20261122075009_pec_s4_ccf_pr_preview_readonly.sql", "2aeee1b1c4e1749d59aef3b4f8ec29e16c315f5e9babb7c8853cea58d8c58823"],
  ["supabase/migrations/20261122075447_pec_s4_ccf_apply_draft_line_guarded.sql", "818a672522542a12d651847b3af34ca58457dd299ce43d681214df9811134f5a"],
];
for (const [file, expectedSha] of s4) {
  const pin = REVIEWED_SERVER_MIGRATIONS[file];
  assert.deepEqual(pin, { sha256: expectedSha, heads: ["feat/pec-s4-ccf-preview-20261122"] });
  const content = fs.readFileSync(file, "utf8");
  assert.equal(createHash("sha256").update(content.replace(/\r\n/g, "\n")).digest("hex"), expectedSha);
  const context = { headBranch: "feat/pec-s4-ccf-preview-20261122", readText: () => content };
  t2("S4 exact registered payload accepted only on reviewed branch: " + file, [file], [], context);
  t2("S4 modified payload rejected: " + file, [file], [file], { ...context, readText: () => content + "\n-- altered" });
  t2("S4 unrelated branch rejected: " + file, [file], [file], { ...context, headBranch: "main" });
  t2("S4 no context rejected: " + file, [file], [file], null);
  t2("S4 does not exempt arbitrary SQL/SW: " + file, [illicit, sw], [illicit, sw], context);
}
// Owner-approved WP10 Phase 1: exact applied payloads on one server lane, not a general SQL exception.
const wp10 = [
  ["supabase/migrations/20261116022440_wp10_g2_01_clock_and_batch_size_contract.sql", "0077b90fffbf9bd9c770ab55b85e81e8110d1c6c0a8a17135ba71bee4620dab3"],
  ["supabase/migrations/20261116022501_wp10_g2_02_essential_states_and_boundaries.sql", "ef4cd91f693c220a614db3f7640afb301126b47626cde93e792b393b27c74b31"],
  ["supabase/migrations/20261116022517_wp10_g2_03_operational_expiry_horizon_rpc.sql", "dea309c07d0ff6726b04d9ed4d56e190c6d2afda9628a06996df133e7dfb0ce5"],
  ["supabase/migrations/20261116022528_wp10_g2_06_subgroup_impact_preview.sql", "abb291fe26bce9ac2618eca5325b4cb82392a262d895585e87b9746cc8f9217f"],
];
for (const [file, expectedSha] of wp10) {
  const pin = REVIEWED_SERVER_MIGRATIONS[file];
  assert.deepEqual(pin, { sha256: expectedSha, heads: ["server/wp10-g2-read-only-phase1"] });
  const content = fs.readFileSync(file, "utf8");
  assert.equal(createHash("sha256").update(content.replace(/\r\n/g, "\n")).digest("hex"), expectedSha);
  const context = { headBranch: "server/wp10-g2-read-only-phase1", readText: () => content };
  t2("WP10 exact payload accepted only on its server lane: " + file, [file], [], context);
  t2("WP10 changed payload rejected: " + file, [file], [file], { ...context, readText: () => content + "\n-- changed" });
  t2("WP10 other branch rejected: " + file, [file], [file], { ...context, headBranch: "main" });
  t2("WP10 missing context rejected: " + file, [file], [file], null);
  t2("WP10 entry grants no unrelated SQL/SW exception: " + file, [illicit, sw], [illicit, sw], context);
}
// Issue #502: additive JIT MRP route migration, exact path + branch + LF SHA-256 only.
{
  const file = "supabase/migrations/20261122163830_pec_jit_mrp_route_plan_and_generator.sql";
  const content = fs.readFileSync(file, "utf8");
  const sha = createHash("sha256").update(content.replace(/\r\n/g, "\n")).digest("hex");
  assert.deepEqual(REVIEWED_SERVER_MIGRATIONS[file], { sha256: sha, heads: ["feat/pec-jit-route-server-20261122"] });
  const context = { headBranch: "feat/pec-jit-route-server-20261122", readText: () => content };
  t2("JIT route payload accepted only on its server branch", [file], [], context);
  t2("JIT route modified payload rejected", [file], [file], { ...context, readText: () => content + "\n-- altered" });
  t2("JIT route other branch rejected", [file], [file], { ...context, headBranch: "main" });
  t2("JIT route client descendant branch rejected", [file], [file], { ...context, headBranch: "feat/pec-jit-route-client-20261122" });
  t2("JIT route missing context rejected", [file], [file], null);
  t2("JIT route entry grants no unrelated SQL/SW exception", [illicit, sw], [illicit, sw], context);
}
// Issue #502: production-installed JIT indent-balance timeout repair is pinned to one exact file/branch/hash.
{
  const file = "supabase/migrations/20261122174517_pec_jit_plan_indent_balance_once_timeout_fix.sql";
  const content = fs.readFileSync(file, "utf8");
  const sha = createHash("sha256").update(content.replace(/\r\n/g, "\n")).digest("hex");
  assert.deepEqual(REVIEWED_SERVER_MIGRATIONS[file], { sha256: sha, heads: ["fix/pec-jit-plan-timeout-20261122"] });
  const context = { headBranch: "fix/pec-jit-plan-timeout-20261122", readText: () => content };
  t2("JIT timeout repair exact payload accepted on repair branch", [file], [], context);
  t2("JIT timeout repair changed bytes rejected", [file], [file], { ...context, readText: () => content + "\n-- tampered" });
  t2("JIT timeout repair on main rejected", [file], [file], { ...context, headBranch: "main" });
  t2("JIT timeout repair missing context rejected", [file], [file], null);
}
// PEC S5: one registered, exact SHA-pinned production migration, named branch only.
{
  const file = "supabase/migrations/20261122191542_pec_s5_unified_planning_ind_source_and_pr_reason.sql";
  const pin = REVIEWED_SERVER_MIGRATIONS[file];
  const content = fs.readFileSync(file, "utf8");
  const sha = createHash("sha256").update(content.replace(/\r\n/g, "\n")).digest("hex");
  assert.deepEqual(pin, {
    sha256: sha, heads: ["feat/pec-s5-unified-server-20261123"]
  });
  const context = { headBranch: "feat/pec-s5-unified-server-20261123", readText: () => content };
  t2("S5 registered migration exact content accepted only on its named branch", [file], [], context);
  t2("S5 one-byte mutation rejected", [file], [file],
    { ...context, readText: () => content + "\n-- changed" });
  t2("S5 migration on unrelated client branch rejected", [file], [file],
    { ...context, headBranch: "feat/pec-s5-client" });
  t2("S5 migration without committed context rejected", [file], [file], null);
}
// R8 registrations: exact branch + LF SHA-256, no dirty or unrelated exemption.
const eiR8 = [
  ["supabase/migrations/20261231100000_periodic_fg_priority_skus.sql", "1f2542b981fe1f76b12efb5aefcefed0f13fc64ade5b6f841ae21b5cdbd0ebfb", "claude/bold-albattani-jk5tnc"],
  ["supabase/migrations/20261231090000_periodic_management_indicators.sql", "698554cc07a7177eb01f7c9298bee49a34010e2e74435eadeb142498009d2e8c", "claude/bold-albattani-jk5tnc"],
  ["supabase/migrations/20261230085033_pec_search_by_tally_alias.sql", "747777cfa10dee8f47ea08baea7fd7eb72720ec4b9aac4b1299c752907c002e0", "claude/pec-name-display"],
  ["supabase/migrations/20261229150000_periodic_sales_import_evidence.sql", "6f50715c1a59ce397201287f7f3b963d347c90313a3fa24e51458a7ac2a9f17f", "claude/ei-periodic-reliability"],
  ["supabase/migrations/20261228175553_spe_server_sort_and_name_mode.sql", "f7e6b3a858db143c46a2b3801e4ebc7f14924e64372318ab0ee1ce1261755e67", "claude/trusting-ptolemy-ruo5w4"],
  ["supabase/migrations/20261208052044_ei_r8_materials_finished_goods_canonical_analytics.sql", "76aaa8525c211e58eef10d61756c20ac5b4677b3a69a4da147bd7feef448e661", "claude/sasv-inventory-finished-goods-r8-nlz6vn"],
  ["supabase/migrations/20261128084946_ei_r8_debtor_kyc_canonical.sql", "6d700fe90731f667a69f99fdfea1df664db9888afb48ec8dd944f085efc4af4a", "server/ei-debtor-kyc-foundation"],
  [
    "supabase/migrations/20261127144051_ei_r8_finance_ageing.sql",
    "00586d9900870b91662e65c8122bf486a67a0822e7fc01b575cc41ecbf38868f"
  ],
  [
    "supabase/migrations/20261127154330_ei_guarded_summary_refresh.sql",
    "ecf90871aaa3c15e06548525092f290193fe398b3f03dfb10250b5f442dcf427"
  ]
];
for (const [file, sha, headBranch = "fix/executive-intelligence-r8-shell"] of eiR8) {
  const content = fs.readFileSync(file, "utf8");
  assert.deepEqual(REVIEWED_SERVER_MIGRATIONS[file], {sha256:sha,heads:[headBranch]});
  assert.equal(createHash("sha256").update(content.replace(/\r\n/g,"\n")).digest("hex"),sha);
  const ctx = {headBranch, readText:()=>content};
  t2("R8 exact registered migration accepted: "+file,[file],[],ctx);
  t2("R8 CRLF checkout accepted: "+file,[file],[],{...ctx,readText:()=>content.replace(/\r\n/g,"\n").replace(/\n/g,"\r\n")});
  t2("R8 altered migration rejected: "+file,[file],[file],{...ctx,readText:()=>content+"\n-- changed"});
  t2("R8 wrong branch rejected: "+file,[file],[file],{...ctx,headBranch:"main"});
  t2("R8 dirty or missing context rejected: "+file,[file],[file],null);
  t2("R8 unrelated SQL/SW rejected: "+file,[illicit,sw],[illicit,sw],ctx);
  t2("R8 unreadable payload rejected: "+file,[file],[file],{...ctx,readText:()=>{throw new Error("missing");}});
}
assert.deepEqual(Object.keys(REVIEWED_SERVER_MIGRATIONS), [...eiR8.map(([file])=>file), "supabase/migrations/20261122191542_pec_s5_unified_planning_ind_source_and_pr_reason.sql", "supabase/migrations/20261122174517_pec_jit_plan_indent_balance_once_timeout_fix.sql", "supabase/migrations/20261122163830_pec_jit_mrp_route_plan_and_generator.sql", ...s4horizonguard.map(([file]) => file), ...s4uomguard.map(([file]) => file), ...s4retired.map(([file]) => file), ...s4compat.map(([file]) => file), ...s4e2e.map(([file]) => file), ...s4.map(([file]) => file), ...wp10.map(([file]) => file), addLine, sw, ...r10, r2fix, sec400], "exact R8 registrations and unchanged previous server/SW pins");

for (const [file, pin] of Object.entries(REVIEWED_EI_DEBTOR_KYC_TESTS)) {
  const content = fs.readFileSync(file, "utf8");
  assert.deepEqual(pin.heads, ["server/ei-debtor-kyc-foundation"]);
  if (Object.hasOwn(REVIEWED_EI_STATE_SORTING_FILES,file)) continue;
  assert.equal(createHash("sha256").update(content.replace(/\r\n/g,"\n")).digest("hex"), pin.sha256);
  const ctx = { headBranch: pin.heads[0], readText: () => content };
  t2("Debtor KYC exact committed fixture accepted: " + file, [file], [], ctx);
  t2("Debtor KYC changed fixture rejected: " + file, [file], [file], { ...ctx, readText: () => content + "\n" });
  t2("Debtor KYC fixture on another branch rejected: " + file, [file], [file], { ...ctx, headBranch: "main" });
  t2("Debtor KYC uncommitted fixture rejected: " + file, [file], [file], null);
}
for (const [file, pin] of Object.entries(REVIEWED_EI_STATE_SORTING_FILES)) {
  const content = fs.readFileSync(file, "utf8");
  assert.deepEqual(pin.heads, ["server/ei-r8-state-sorting"]);
  assert.equal(createHash("sha256").update(content.replace(/\r\n/g,"\n")).digest("hex"), pin.sha256);
  const ctx = { headBranch: pin.heads[0], readText: () => content };
  t2("State sorting accepts exact committed content: " + file,[file],[],ctx);
  t2("State sorting rejects changed content: " + file,[file],[file],{ ...ctx, readText: () => content + "\n" });
  t2("State sorting rejects another branch: " + file,[file],[file],{ ...ctx, headBranch: "server/ei-debtor-kyc-foundation" });
  t2("State sorting rejects an uncommitted path: " + file,[file],[file],null);
}
t2("Debtor KYC lane rejects unlisted fixtures and SW", ["supabase/tests/mis_g7/debtor_kyc/extra.sql",sw],
  ["supabase/tests/mis_g7/debtor_kyc/extra.sql",sw], { headBranch:"server/ei-debtor-kyc-foundation",readText:()=>"" });

// Costing retention registration is scoped to the draft PR's exact reviewed SQL.
for (const file of fs.readdirSync("supabase/migrations").filter((name) =>
  /^(20261126104006|20261126104022|20261126104029|20261126105630|20261126105646|20261126105703|20261201173901)_costing_retention_/.test(name)
)) {
  const path = "supabase/migrations/" + file;
  const sql = fs.readFileSync(path, "utf8");
  const ctx = { headBranch: "docs/costing-closure-storage-retention-handover-20261120", readText: () => sql };
  t2("Costing retention accepts pinned " + file, [path], [], ctx);
  t2("Costing retention rejects a byte change", [path], [path], { ...ctx, readText: () => sql + " " });
  t2("Costing retention rejects another branch", [path], [path], { ...ctx, headBranch: "main" });
  t2("Costing retention rejects working-tree changes", [path], [path], null);
}
console.log(`pec-protected-path-guard: ${passed}/${passed} PASS`);
