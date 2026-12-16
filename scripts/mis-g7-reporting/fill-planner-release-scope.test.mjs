// Verifies the bounded Fill Planner release-scope exception with synthetic inputs only (an injected context, no dependence on the live
// service-worker cache generation), so it stays valid after later cache generations. Plus structural checks on the committed manifests.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  CACHE_FROM, CACHE_TO, FILL_PLANNER_RELEASE_BLOBS, FILL_PLANNER_CACHE_SUBSTITUTION_FILES, isExactCacheSubstitution, fillPlannerScopePaths,
} from "./fill-planner-release-scope.mjs";
import { FILL_PLANNER_CLIENT_BLOBS, FILL_PLANNER_CLIENT_BRANCH } from "../wp10-g2-safeguards/fill-planner-approved-delta.mjs";

test("cache substitution is exact for any generation pair and nothing else", () => {
  for (const [from, to] of [[CACHE_FROM, CACHE_TO], ["hub-cache-v500", "hub-cache-v501"], ["hub-cache-v9", "hub-cache-v10"]]) {
    const base = `a "${from}" b\n// ${from} c\n`;
    assert.equal(isExactCacheSubstitution(base, base.split(from).join(to), from, to), true);
    assert.equal(isExactCacheSubstitution(base, base.split(from).join(to) + "x", from, to), false, "extra byte");
    assert.equal(isExactCacheSubstitution(base, base.replace(from, to), from, to), false, "only one occurrence replaced");
    assert.equal(isExactCacheSubstitution(base, base.split(from).join(to).replace("a ", "A "), from, to), false, "unrelated edit");
    assert.equal(isExactCacheSubstitution(base, base, from, to), false, "unchanged is not a substitution");
    assert.equal(isExactCacheSubstitution("no token", "no token", from, to), false);
    assert.equal(isExactCacheSubstitution(base, null, from, to), false);
  }
});

const CACHE_FILE = FILL_PLANNER_CACHE_SUBSTITUTION_FILES[0];
const [PINNED_DOC, PINNED_BLOB] = Object.entries(FILL_PLANNER_RELEASE_BLOBS)[0];
const [CLIENT_FILE, CLIENT_BLOB] = Object.entries(FILL_PLANNER_CLIENT_BLOBS)[0];
const SW_TEXT = "synthetic service worker\n";
const pins = {
  clientBlobs: { [CLIENT_FILE]: CLIENT_BLOB },
  releaseBlobs: { [PINNED_DOC]: PINNED_BLOB },
  cacheFiles: [CACHE_FILE],
  swSha256: createHash("sha256").update(SW_TEXT).digest("hex"),
};
const ctx = (over = {}) => ({
  branch: () => FILL_PLANNER_CLIENT_BRANCH,
  base: "base",
  headBlob: (f) => ({ [CLIENT_FILE]: CLIENT_BLOB, [PINNED_DOC]: PINNED_BLOB }[f] ?? null),
  headText: (f) => (f === "public/sw.js" ? SW_TEXT : f === CACHE_FILE ? `x "${CACHE_TO}" y` : null),
  baseText: (_b, f) => (f === CACHE_FILE ? `x "${CACHE_FROM}" y` : null),
  modifiedInWorkingTree: () => false,
  ...over,
});
const run = (paths, over) => fillPlannerScopePaths(paths, ctx(over), pins);

test("approved paths pass on the Fill Planner branch", () => {
  assert.deepEqual(run([CLIENT_FILE, PINNED_DOC, "public/sw.js", CACHE_FILE]), []);
});

test("every other branch gets the full list back (exception inactive)", () => {
  const all = [CLIENT_FILE, PINNED_DOC, "public/sw.js", CACHE_FILE];
  assert.deepEqual(run(all, { branch: () => "claude/other-branch" }), all);
  assert.deepEqual(run(all, { branch: () => "main" }), all);
});

test("unlisted, directory-neighbour and unrelated paths still fail", () => {
  const stray = ["docs/fill-planner/NEW_UNREVIEWED.md", "scripts/fill-planner/extra.test.mjs", "scripts/costing-acceptance/other.test.mjs", "supabase/migrations/1_x.sql", "electron/main.js", ".github/workflows/x.yml", "public/shared/js/other.js", "package.json", ""];
  assert.deepEqual(run(stray), stray);
});

test("modified content, a different blob, a deletion or an uncommitted edit fail", () => {
  assert.deepEqual(run([PINNED_DOC], { headBlob: () => "0".repeat(40) }), [PINNED_DOC]);
  assert.deepEqual(run([CLIENT_FILE], { headBlob: () => "0".repeat(40) }), [CLIENT_FILE]);
  assert.deepEqual(run([PINNED_DOC, CLIENT_FILE, CACHE_FILE, "public/sw.js"], { modifiedInWorkingTree: () => true }), [PINNED_DOC, CLIENT_FILE, CACHE_FILE, "public/sw.js"]);
  assert.deepEqual(run([PINNED_DOC], { headBlob: () => null }), [PINNED_DOC], "deleted at HEAD");
  assert.deepEqual(run([CACHE_FILE], { headText: () => null }), [CACHE_FILE], "deleted at HEAD");
  assert.deepEqual(run(["public/sw.js"], { headText: () => SW_TEXT + "// edit\n" }), ["public/sw.js"]);
  assert.deepEqual(run(["public/sw.js"], { headText: () => null }), ["public/sw.js"]);
});

test("a cache-pin file with any extra change, or no change, fails", () => {
  assert.deepEqual(run([CACHE_FILE], { headText: () => `x "${CACHE_TO}" y // extra` }), [CACHE_FILE]);
  assert.deepEqual(run([CACHE_FILE], { headText: () => `x "${CACHE_FROM}" y` }), [CACHE_FILE]);
  assert.deepEqual(run([CACHE_FILE], { baseText: () => null }), [CACHE_FILE], "added file");
});

test("manifests are exact-path, well-formed and free of directory-wide entries", () => {
  assert.equal(FILL_PLANNER_CACHE_SUBSTITUTION_FILES.length, 42);
  assert.equal(new Set(FILL_PLANNER_CACHE_SUBSTITUTION_FILES).size, 42);
  for (const f of [...FILL_PLANNER_CACHE_SUBSTITUTION_FILES, ...Object.keys(FILL_PLANNER_RELEASE_BLOBS)]) assert.ok(!f.includes("*") && !f.endsWith("/") && /\.[a-z]+$/.test(f), f);
  for (const b of Object.values(FILL_PLANNER_RELEASE_BLOBS)) assert.match(b, /^[0-9a-f]{40}$/);
  assert.ok(!FILL_PLANNER_CACHE_SUBSTITUTION_FILES.some((f) => f in FILL_PLANNER_RELEASE_BLOBS || f in FILL_PLANNER_CLIENT_BLOBS));
  assert.ok(![...FILL_PLANNER_CACHE_SUBSTITUTION_FILES, ...Object.keys(FILL_PLANNER_RELEASE_BLOBS)].some((f) => /^(supabase|electron|\.github)\//.test(f) || f === "package.json"));
});
