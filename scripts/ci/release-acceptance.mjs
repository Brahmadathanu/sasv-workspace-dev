// Refuses a release unless the commit's content is exactly what passed final acceptance on its pull request.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export function releaseRefusal({ sha, pulls, tree, statuses }) {
  const pull = pulls.find((p) => p.merge_commit_sha === sha && p.merged_at && p.base.ref === "main");
  if (!pull) return "no merged pull request produced this commit";
  if (tree(sha) !== tree(pull.head.sha)) return `content differs from the accepted head of #${pull.number}; merge with the branch up to date with main`;
  const newest = statuses(pull.head.sha).find((s) => s.context === "final-acceptance"); // newest first
  if (!newest) return `#${pull.number} has no final-acceptance result`;
  if (newest.state !== "success") return `final-acceptance on #${pull.number} is ${newest.state}`;
  if (newest.creator?.login !== "github-actions[bot]") return `final-acceptance on #${pull.number} was not recorded by the workflow`;
  return null;
}

const api = (path) => JSON.parse(execFileSync("gh", ["api", path], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { REPO, SHA } = process.env;
  if (!REPO || !SHA) throw new Error("REPO and SHA are required");
  const refusal = releaseRefusal({
    sha: SHA,
    pulls: api(`repos/${REPO}/commits/${SHA}/pulls`),
    tree: (commit) => api(`repos/${REPO}/git/commits/${commit}`).tree.sha,
    statuses: (commit) => api(`repos/${REPO}/commits/${commit}/statuses?per_page=100`),
  });
  if (refusal) { console.error("Release refused: " + refusal); process.exit(1); }
  console.log("Release commit matches an accepted pull request head.");
}
