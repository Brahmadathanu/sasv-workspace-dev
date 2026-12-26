// Chooses what the PEC protected-file guards compare against, for pull requests, pushes to main and manual runs.
// It never compares a commit with itself and fails if the base cannot be found.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

export function chooseBase({ event, refName, headRef, baseRef, before, sha, git, mergedHead }) {
  const resolve = (rev) => git("rev-parse", "--verify", rev + "^{commit}").trim();
  let base, head, branch = "main";
  if (event === "pull_request") {
    [base, head, branch] = [resolve("HEAD^1"), headRef, baseRef]; // the merge commit's first parent
  } else if (event === "push") {
    if (!before || /^0+$/.test(before)) throw new Error("push has no previous commit to compare with");
    [base, head] = [resolve(before), mergedHead(sha) || refName];
  } else if (event === "workflow_dispatch" && refName === "main") {
    [base, head] = [resolve("HEAD^1"), mergedHead(sha) || refName];
  } else if (event === "workflow_dispatch") {
    [base, head] = [git("merge-base", "refs/remotes/origin/main", "HEAD").trim(), refName];
  } else {
    throw new Error("unsupported event: " + event);
  }
  if (!base || !head || !branch) throw new Error("comparison base or branch is missing");
  if (base === resolve("HEAD")) throw new Error("refusing to compare a commit with itself");
  return { base, head, branch };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
  const env = process.env;
  const chosen = chooseBase({
    event: env.GITHUB_EVENT_NAME, refName: env.GITHUB_REF_NAME, headRef: env.GITHUB_HEAD_REF, baseRef: env.GITHUB_BASE_REF,
    before: env.BEFORE_SHA, sha: env.GITHUB_SHA, git,
    // The branch whose pull request produced this main commit, so its reviewed exceptions still apply. Direct pushes get none.
    mergedHead: (sha) => JSON.parse(execFileSync("gh", ["api", `repos/${env.GITHUB_REPOSITORY}/commits/${sha}/pulls`], { encoding: "utf8" }))
      .find((p) => p.merge_commit_sha === sha)?.head.ref,
  });
  git("update-ref", "refs/remotes/origin/" + chosen.branch, chosen.base);
  fs.appendFileSync(env.GITHUB_ENV, `PEC_GUARD_BASE_SHA=${chosen.base}\nPEC_GUARD_HEAD=${chosen.head}\n`);
  console.log(`PEC guards compare ${chosen.base} -> HEAD (branch ${chosen.head})`);
}
