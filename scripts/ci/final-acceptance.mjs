// Waits for every check that applies to a pull request's changes on its exact head commit and records the result
// as the commit status "final-acceptance". A missing, skipped, cancelled, failed or still-running check never passes.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { applies, pullRequestTrigger } from "./workflow-paths.mjs";

export const SELF = ".github/workflows/final-acceptance.yml";
export const CONTEXT = "final-acceptance";

// headFiles/baseFiles: Map(path -> workflow text). A workflow must still exist on the head to be required;
// its filter on either side is enough, so a pull request cannot drop a check by narrowing the filter.
export function requiredWorkflows(headFiles, baseFiles, changedFiles, baseBranch) {
  const required = [];
  for (const [path, text] of headFiles) {
    if (path === SELF) continue;
    const triggers = [text, baseFiles.get(path)].filter((t) => t !== undefined).map(pullRequestTrigger);
    if (triggers.some((t) => applies(t, changedFiles, baseBranch))) required.push(path);
  }
  return required.sort();
}

export function evaluate(required, runs) {
  const result = { passed: [], waiting: [], failed: [] };
  for (const path of required) {
    const latest = runs
      .filter((r) => r.path.split("@")[0] === path && r.conclusion !== "skipped")
      .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id)
      .at(-1);
    if (!latest || latest.status !== "completed" || latest.conclusion === "cancelled") result.waiting.push(path);
    else if (latest.conclusion === "success") result.passed.push(path);
    else result.failed.push(path);
  }
  return result;
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
const api = (...args) => JSON.parse(execFileSync("gh", ["api", ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));

function pages(path, pick = (body) => body) {
  const all = [];
  for (let page = 1; ; page++) {
    const items = pick(api(`${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`));
    all.push(...items);
    if (items.length < 100) return all;
  }
}

function workflowsAt(ref) {
  const paths = git("ls-tree", "--name-only", ref, ".github/workflows/").split("\n").filter((p) => /\.ya?ml$/.test(p));
  return new Map(paths.map((p) => [p, git("show", `${ref}:${p}`)]));
}

async function main() {
  const { REPO, PR, HEAD_SHA, BASE_REF, RUN_URL } = process.env;
  for (const [name, value] of Object.entries({ REPO, PR, HEAD_SHA, BASE_REF })) if (!value) throw new Error(name + " is required");
  const status = (state, description) =>
    api(`repos/${REPO}/statuses/${HEAD_SHA}`, "-f", "state=" + state, "-f", "context=" + CONTEXT, "-f", "description=" + description.slice(0, 140), "-f", "target_url=" + (RUN_URL || ""));
  status("pending", "Waiting for the checks that apply to this change");
  try {
    const pull = api(`repos/${REPO}/pulls/${PR}`);
    const files = pages(`repos/${REPO}/pulls/${PR}/files`);
    if (pull.head.sha !== HEAD_SHA) throw new Error("the pull request head has moved");
    if (files.length !== pull.changed_files) throw new Error(`only ${files.length} of ${pull.changed_files} changed files could be listed`);
    const changed = files.flatMap((f) => [f.filename, f.previous_filename].filter(Boolean));
    const required = requiredWorkflows(workflowsAt("HEAD^2"), workflowsAt("HEAD^1"), changed, BASE_REF);
    console.log("Required on " + HEAD_SHA + ":\n  " + (required.join("\n  ") || "(none)"));
    const deadline = Date.now() + Number(process.env.WAIT_MINUTES || 85) * 60000;
    for (;;) {
      const runs = pages(`repos/${REPO}/actions/runs?head_sha=${HEAD_SHA}&event=pull_request`, (body) => body.workflow_runs);
      const result = evaluate(required, runs);
      if (result.failed.length) throw new Error("failed: " + result.failed.map((p) => p.split("/").pop()).join(", "));
      if (!result.waiting.length) return status("success", `All ${required.length} applicable checks passed on this commit`);
      if (Date.now() > deadline) throw new Error("not run or not finished: " + result.waiting.map((p) => p.split("/").pop()).join(", "));
      await new Promise((resolve) => setTimeout(resolve, 45000));
    }
  } catch (error) {
    status("failure", error.message);
    throw error;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
