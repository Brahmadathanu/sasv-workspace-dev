/**
 * PROPOSAL ONLY. This file is NOT imported by the WP10 G2 safeguard and does not change any guard.
 * It is the exact permit the owner would add beside the existing e-Aushadhi server lane (scripts/wp10-g2-safeguards/ei-approved-delta.mjs)
 * for the support-document read closure branch, and the manifest generator for it. Nothing here authorises anything until the owner reviews
 * and copies it. The existing lane admits ADDED files only (plus one config entry); this closure also modifies two existing suites
 * (01 and 08), so it needs an explicit "M with exact previous blob and exact new blob" entry, never a wildcard.
 *
 *   node scripts/eaushadhi-server-closure-pin-proposal.mjs            manifest for the current HEAD as JSON
 *   node scripts/eaushadhi-server-closure-pin-proposal.mjs --markdown table used in the pin request
 */
import { execFileSync } from "node:child_process";

export const EAUSHADHI_CLOSURE_BRANCH = "feat/eaushadhi-support-doc-read-20261221";
const BLOB_RE = /^[0-9a-f]{40}$/;
const MIGRATION_RE = /^supabase\/migrations\/\d{14}_eaushadhi_[a-z0-9_]+\.sql$/;
const TEST_RE = /^supabase\/tests\/eaushadhi\/[A-Za-z0-9_./-]+$/;
/** never admitted, whatever the pins say */
const NEVER = (p) => p === "supabase/config.toml" || p.startsWith("supabase/functions/") || p.includes("..");

/**
 * @param {string} path @param {string} branch
 * @param {{committed:string, working:string, previous:string|null, status:string}} facts  git facts for the path
 * @param {Record<string,{blob:string,status:'A'|'M',previous?:string}>} pins
 */
export function eaushadhiClosureApproved(path, branch, facts, pins) {
  if (branch !== EAUSHADHI_CLOSURE_BRANCH || NEVER(path) || !Object.hasOwn(pins, path)) return false;
  const pin = pins[path];
  if (!BLOB_RE.test(pin.blob) || !BLOB_RE.test(String(facts.committed)) || !BLOB_RE.test(String(facts.working))) return false;
  if (facts.status !== pin.status) return false;
  if (facts.committed !== pin.blob || facts.working !== pin.blob) return false;
  if (pin.status === "A") return (MIGRATION_RE.test(path) || TEST_RE.test(path)) && facts.previous == null && pin.previous == null;
  // a modification is admitted only for an existing e-Aushadhi test file, from exactly the recorded previous blob
  return pin.status === "M" && TEST_RE.test(path) && BLOB_RE.test(String(pin.previous)) && facts.previous === pin.previous;
}

/** Whole-branch evaluation: every changed supabase/ path must be pinned, every pin must be used, nothing untracked. */
export function eaushadhiClosureScopeViolations(branch, entries, pins, untracked = []) {
  if (branch !== EAUSHADHI_CLOSURE_BRANCH) return [];
  const out = [];
  for (const e of entries) if (!eaushadhiClosureApproved(e.path, branch, e, pins)) out.push(`${e.path}: status ${e.status} / blob ${e.committed} is not the exact approved change`);
  const seen = new Set(entries.map((e) => e.path));
  for (const p of Object.keys(pins)) if (!seen.has(p)) out.push(`pinned path not changed: ${p}`);
  for (const u of untracked) out.push(`${u}: untracked supabase path is not admitted`);
  return out;
}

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
