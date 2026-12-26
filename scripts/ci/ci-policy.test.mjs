import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { applies, matches, pullRequestTrigger } from "./workflow-paths.mjs";
import { SELF, evaluate, requiredWorkflows } from "./final-acceptance.mjs";
import { releaseRefusal } from "./release-acceptance.mjs";
import { chooseBase } from "./pec-guard-base.mjs";

const dir = new URL("../../.github/workflows/", import.meta.url);
const workflow = (paths) => `on:\n  pull_request:\n    paths:\n${paths.map((p) => `      - '${p}'\n`).join("")}jobs:\n`;

test("every workflow in the repository can be read", () => {
  for (const name of fs.readdirSync(dir)) assert.doesNotThrow(() => pullRequestTrigger(fs.readFileSync(new URL(name, dir), "utf8")), name);
});

test("path filters: stars, negation, and unsupported syntax fails closed", () => {
  assert.ok(matches(["a/**"], "a/b/c.js"));
  assert.ok(!matches(["a/*"], "a/b/c.js"));
  assert.ok(matches(["**/x.js"], "x.js"));
  assert.ok(!matches(["s/**", "!s/client/**"], "s/client/t.mjs"));
  assert.throws(() => matches(["a?.js"], "a.js"));
  assert.throws(() => pullRequestTrigger("on:\n  pull_request:\n    paths-ignore:\n      - x\n"));
  assert.throws(() => pullRequestTrigger("on: [pull_request]\n"));
  assert.ok(applies(pullRequestTrigger("on:\n  pull_request:\njobs:\n"), ["anything"], "main"));
});

test("required checks: shared dependency changes count; narrowing a filter does not drop a check", () => {
  const head = new Map([["w/a.yml", workflow(["public/shared/js/platform.js"])], ["w/b.yml", workflow(["docs/**"])], [SELF, "on:\n  pull_request:\n"]]);
  const base = new Map([["w/b.yml", workflow(["public/**"])], ["w/gone.yml", workflow(["public/**"])]]);
  assert.deepEqual(requiredWorkflows(head, base, ["public/shared/js/platform.js"], "main"), ["w/a.yml", "w/b.yml"]);
});

test("only a completed successful run on the head counts", () => {
  const run = (conclusion, extra = {}) => ({ id: 1, path: "w/a.yml", status: "completed", conclusion, created_at: "2026-01-01T00:00:00Z", ...extra });
  const of = (runs) => evaluate(["w/a.yml"], runs);
  assert.deepEqual(of([run("success")]).passed, ["w/a.yml"]);
  for (const runs of [[], [run("skipped")], [run("cancelled")], [run(null, { status: "in_progress" })]]) assert.deepEqual(of(runs).waiting, ["w/a.yml"]);
  for (const bad of ["failure", "timed_out", "startup_failure", "action_required", "neutral", "stale"]) assert.deepEqual(of([run(bad)]).failed, ["w/a.yml"], bad);
  const later = { id: 2, created_at: "2026-01-02T00:00:00Z" };
  assert.deepEqual(of([run("success"), run("failure", later)]).failed, ["w/a.yml"], "a newer failure wins");
  assert.deepEqual(of([run("success"), run("skipped", later)]).passed, ["w/a.yml"], "a draft skip does not erase a pass");
});

test("release is refused unless the exact content passed final acceptance", () => {
  const pull = { number: 7, merge_commit_sha: "m", merged_at: "t", base: { ref: "main" }, head: { sha: "h" } };
  const ok = { context: "final-acceptance", state: "success", creator: { login: "github-actions[bot]" } };
  const check = (over = {}) => releaseRefusal({ sha: "m", pulls: [pull], tree: () => "same", statuses: () => [ok], ...over });
  assert.equal(check(), null);
  assert.match(check({ pulls: [] }), /no merged pull request/);
  assert.match(check({ tree: (c) => c }), /content differs/);
  assert.match(check({ statuses: () => [] }), /no final-acceptance/);
  assert.match(check({ statuses: () => [{ ...ok, state: "pending" }, ok] }), /is pending/);
  assert.match(check({ statuses: () => [{ ...ok, creator: { login: "someone" } }] }), /not recorded by the workflow/);
});

test("guard base is never the commit itself and never missing", () => {
  const revs = { HEAD: "head", "HEAD^1": "parent", old: "old" };
  const git = (cmd, ...args) => { if (cmd === "merge-base") return "fork\n"; const rev = args.at(-1).replace("^{commit}", ""); if (!revs[rev]) throw new Error("bad revision"); return revs[rev] + "\n"; };
  const choose = (o) => chooseBase({ git, mergedHead: () => "feature", sha: "head", refName: "main", headRef: "feature", baseRef: "main", ...o });
  assert.deepEqual(choose({ event: "pull_request" }), { base: "parent", head: "feature", branch: "main" });
  assert.equal(choose({ event: "push", before: "old" }).base, "old");
  assert.equal(choose({ event: "push", before: "old", mergedHead: () => undefined }).head, "main", "a direct push gets no branch exception");
  assert.equal(choose({ event: "workflow_dispatch" }).base, "parent");
  assert.equal(choose({ event: "workflow_dispatch", refName: "topic" }).base, "fork");
  for (const before of [undefined, "0000", "missing"]) assert.throws(() => choose({ event: "push", before }));
  assert.throws(() => choose({ event: "push", before: "HEAD" }), /with itself/);
  assert.throws(() => choose({ event: "schedule" }), /unsupported/);
});

test("parallel runner runs everything and fails if anything fails", () => {
  const runner = fileURLToPath(new URL("./run-parallel.mjs", import.meta.url));
  const run = (input) => spawnSync(process.execPath, [runner, "--jobs", "3"], { input, encoding: "utf8" });
  assert.equal(run("true\ntrue\n").status, 0);
  const mixed = run("false\necho reached\nfalse | cat\n");
  assert.equal(mixed.status, 1);
  assert.match(mixed.stdout, /1 of 3 passed/);
  assert.equal(run("\n").status, 2, "an empty list is an error, not a pass");
});

test("the release workflow and the gate are wired to these checks", () => {
  assert.match(fs.readFileSync(new URL("publish-sasv-release.yml", dir), "utf8"), /node scripts\/ci\/release-acceptance\.mjs/);
  assert.match(fs.readFileSync(new URL("final-acceptance.yml", dir), "utf8"), /statuses: write/);
});

// A workflow that skips drafts must skip every job on drafts. Otherwise its draft run ends "success" with work
// not done, and the gate could read that as a pass before the ready-for-review run appears.
test("in draft-gated workflows every job follows the draft rule", () => {
  for (const name of fs.readdirSync(dir)) {
    const text = fs.readFileSync(new URL(name, dir), "utf8").replace(/\r\n/g, "\n");
    if (!text.includes("ready_for_review") || name === "final-acceptance.yml") continue;
    const jobs = text.slice(text.indexOf("\njobs:\n") + 7).split(/^(?=  [\w-]+:\n)/m).filter((j) => /^  [\w-]+:\n/.test(j));
    assert.ok(jobs.length, name);
    for (const job of jobs) assert.match(job, /^    if: .*github\.event\.pull_request\.draft.*full-checks/m, `${name}: ${job.split("\n")[0].trim()}`);
  }
});
