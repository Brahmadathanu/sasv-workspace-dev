/**
 * The permit itself now lives in scripts/wp10-g2-safeguards/ei-approved-delta.mjs (single authority); this file only re-exports it and generates the manifest.
 * Historical note of the proposal:
 * It is the exact permit the owner would add beside the existing e-Aushadhi server lane (scripts/wp10-g2-safeguards/ei-approved-delta.mjs)
 * for the support-document read closure branch, and the manifest generator for it. Nothing here authorises anything until the owner reviews
 * and copies it. The existing lane admits ADDED files only (plus one config entry); this closure also modifies two existing suites
 * (01 and 08), so it needs an explicit "M with exact previous blob and exact new blob" entry, never a wildcard.
 *
 *   node scripts/eaushadhi-server-closure-pin-proposal.mjs            manifest for the current HEAD as JSON
 *   node scripts/eaushadhi-server-closure-pin-proposal.mjs --markdown table used in the pin request
 */
import { execFileSync } from "node:child_process";

import { EAUSHADHI_CLOSURE_BRANCH, eaushadhiClosureApproved, eaushadhiClosureScopeViolations } from "./wp10-g2-safeguards/ei-approved-delta.mjs";
export { EAUSHADHI_CLOSURE_BRANCH, eaushadhiClosureApproved, eaushadhiClosureScopeViolations };

const git = (...a) => execFileSync("git", a, { encoding: "utf8" }).trim();
export function currentManifest(base = "origin/main") {
  return git("diff", "--no-renames", "--name-status", base, "HEAD", "--", "supabase").split("\n").filter(Boolean).map((line) => {
    const [status, path] = line.split("\t");
    return { path, status, previous: status === "A" ? null : git("rev-parse", `${base}:${path}`), committed: git("rev-parse", `HEAD:${path}`) };
  });
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const m = currentManifest();
  if (process.argv.includes("--markdown")) {
    console.log("| Path | Status | Previous blob (origin/main) | Proposed blob (HEAD) |\n|---|---|---|---|");
    for (const r of m) console.log(`| \`${r.path}\` | ${r.status} | ${r.previous ? `\`${r.previous}\`` : "-"} | \`${r.committed}\` |`);
  } else console.log(JSON.stringify({ branch: EAUSHADHI_CLOSURE_BRANCH, head: git("rev-parse", "HEAD"), base: git("rev-parse", "origin/main"), files: m }, null, 2));
}
