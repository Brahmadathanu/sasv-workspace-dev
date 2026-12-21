/**
 * PROPOSAL ONLY. This file is NOT imported by the WP10 G2 safeguard and does not change any guard.
 * It is the exact permit the owner would add beside the other lane permits (scripts/wp10-g2-safeguards/*-approved-delta.mjs)
 * and the manifest generator for it. Nothing here authorises anything until the owner reviews and copies it.
 *
 *   node scripts/eaushadhi-client-s4-pin-proposal.mjs            prints the manifest for the current HEAD as JSON
 *   node scripts/eaushadhi-client-s4-pin-proposal.mjs --markdown prints the table used in the pin request document
 */
import { execFileSync } from "node:child_process";

export const EAUSHADHI_CLIENT_BRANCH = "claude/modest-gauss-nickgp";

/** Paths the S4 guard flags on this branch: everything under public/, plus index.html, main.js and electron/ against origin/main. */
export const PROTECTED_NEVER_PERMITTED = Object.freeze(["public/sw.js", "main.js", "preload.js", "index.html"]);

const BLOB_RE = /^[0-9a-f]{40}$/;

/**
 * Exact paths AND exact committed blobs, this branch only, committed blob must equal the working-tree blob (no dirty exemption),
 * never a wildcard, never a deletion or rename, never a protected path.
 * @param {string} path
 * @param {string} branch
 * @param {string} committedBlob
 * @param {string} workingBlob
 * @param {Record<string,{blob:string,status:'A'|'M'}>} pins
 * @param {'A'|'M'|'D'|'R'|string} status
 */
export function eaushadhiClientApproved(path, branch, committedBlob, workingBlob, pins, status) {
  if (branch !== EAUSHADHI_CLIENT_BRANCH) return false;
  if (PROTECTED_NEVER_PERMITTED.includes(path) || path.startsWith("electron/") || path.startsWith("supabase/")) return false;
  if (!Object.hasOwn(pins, path)) return false;
  const pin = pins[path];
  if (!BLOB_RE.test(pin.blob) || !BLOB_RE.test(String(committedBlob)) || !BLOB_RE.test(String(workingBlob))) return false;
  if (status !== pin.status) return false;
  return committedBlob === pin.blob && workingBlob === pin.blob;
}

/** Every changed path must be pinned and every pin must be used: an extra changed file or an unused pin is a violation. */
export function eaushadhiClientScopeViolations(branch, changed, pins) {
  const out = [];
  for (const c of changed) if (!eaushadhiClientApproved(c.path, branch, c.committedBlob, c.workingBlob, pins, c.status)) out.push(`unexpected changed client file: ${c.path}`);
  const seen = new Set(changed.map((c) => c.path));
  for (const p of Object.keys(pins)) if (!seen.has(p)) out.push(`pinned path not changed: ${p}`);
  return out;
}

const git = (...a) => execFileSync("git", a, { encoding: "utf8" }).trim();

export function currentManifest(base = "origin/main") {
  const rows = git("diff", "--name-status", base, "--", "public", "index.html", "main.js", "electron").split("\n").filter(Boolean);
  return rows.map((line) => {
    const [status, path] = line.split("\t");
    const previous = status === "A" ? null : git("rev-parse", `${base}:${path}`);
    const proposed = git("rev-parse", `HEAD:${path}`);
    return { path, status, previousBlob: previous, proposedBlob: proposed };
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const m = currentManifest();
  if (process.argv.includes("--markdown")) {
    console.log("| Path | Status | Previous blob (origin/main) | Proposed blob (HEAD) |\n|---|---|---|---|");
    for (const r of m) console.log(`| \`${r.path}\` | ${r.status} | ${r.previousBlob ? `\`${r.previousBlob}\`` : "-"} | \`${r.proposedBlob}\` |`);
  } else console.log(JSON.stringify({ branch: EAUSHADHI_CLIENT_BRANCH, head: git("rev-parse", "HEAD"), base: git("rev-parse", "origin/main"), files: m }, null, 2));
}
