/**
 * PROPOSAL ONLY. This file is NOT imported by the WP10 G2 safeguard and does not change any guard.
 * It is the exact permit the owner would add beside the other lane permits (scripts/wp10-g2-safeguards/ei-approved-delta.mjs,
 * same facts-based convention as the e-Aushadhi closure lane) and the manifest generator for it. Nothing here authorises
 * anything until the owner approves the exact manifest.
 *
 *   node scripts/eaushadhi-client-s4-pin-proposal.mjs              prints the manifest for the current HEAD as JSON
 *   node scripts/eaushadhi-client-s4-pin-proposal.mjs --markdown   prints the table used in the pin request document
 *   node scripts/eaushadhi-client-s4-pin-proposal.mjs --pins       prints the pin object (path -> blob/status/previous)
 *
 * A path is admitted only when ALL hold: this exact branch; the exact path is pinned (no wildcard, no prefix); it is not a
 * protected path (never admitted, even if someone pins it); the Git status is exactly the pinned A or M (never D, R, C, T, U);
 * the committed blob equals the pinned blob and the working-tree blob equals it too (no dirty exemption); and the BASE blob
 * is verified: an added file must be absent on the base, a modified file must come from exactly the recorded previous blob.
 * Evaluated as a whole: every changed path must be pinned, every pin must be used, and nothing may be untracked.
 */
import { execFileSync } from "node:child_process";

export const EAUSHADHI_CLIENT_BRANCH = "claude/modest-gauss-nickgp";

/** Never admitted by this lane, whatever a pin says. */
export const PROTECTED_NEVER_PERMITTED = Object.freeze(["public/sw.js", "main.js", "preload.js", "index.html", "package.json", "package-lock.json"]);
const protectedPath = (p) => PROTECTED_NEVER_PERMITTED.includes(p) || p.startsWith("electron/") || p.startsWith("supabase/") || p.includes("..");

const BLOB_RE = /^[0-9a-f]{40}$/;
// The only locations this client work may touch: the review page, its stylesheet and the programme / review scripts.
const CLIENT_PATH_RE = /^public\/shared\/(?:e-aushadhi-review-control\.html|css\/sasv-eaushadhi-review\.css|js\/eaushadhi-(?:programme|review)-[a-z-]+\.js)$/;
const WILDCARD_RE = /[*?[\]{}]/;

/**
 * @param {string} path
 * @param {string} branch
 * @param {{status:string, committed:string, working:string, previous:(string|null)}} facts
 *        status: git name-status letter; committed: blob at HEAD; working: blob of the working-tree file;
 *        previous: blob at the base (origin/main), null when the path does not exist there
 * @param {Record<string,{blob:string,status:'A'|'M',previous?:string}>} pins
 */
export function eaushadhiClientApproved(path, branch, facts, pins) {
  if (branch !== EAUSHADHI_CLIENT_BRANCH) return false;
  if (protectedPath(path) || WILDCARD_RE.test(path) || !CLIENT_PATH_RE.test(path)) return false;
  if (!Object.hasOwn(pins, path)) return false;
  const pin = pins[path];
  if (!pin || (pin.status !== "A" && pin.status !== "M")) return false;
  if (!BLOB_RE.test(String(pin.blob)) || !BLOB_RE.test(String(facts.committed)) || !BLOB_RE.test(String(facts.working))) return false;
  if (facts.status !== pin.status) return false;
  if (facts.committed !== pin.blob || facts.working !== pin.blob) return false;
  if (pin.status === "A") return facts.previous == null && pin.previous == null;
  return BLOB_RE.test(String(pin.previous)) && facts.previous === pin.previous;
}

/** Whole-branch evaluation. Returns violations (empty = admitted). */
export function eaushadhiClientScopeViolations(branch, entries, pins, untracked = []) {
  const out = [];
  for (const k of Object.keys(pins)) if (WILDCARD_RE.test(k)) out.push(`wildcard pin is not admitted: ${k}`);
  for (const e of entries) {
    if (!["A", "M"].includes(e.status)) out.push(`${e.path}: change status ${e.status} is not admitted (no deletion, rename, copy or type change)`);
    else if (!eaushadhiClientApproved(e.path, branch, e, pins)) out.push(`unexpected changed client file: ${e.path}`);
  }
  const seen = new Set(entries.map((e) => e.path));
  for (const p of Object.keys(pins)) if (!seen.has(p)) out.push(`pinned path not changed: ${p}`);
  for (const u of untracked) out.push(`${u}: untracked client path is not admitted`);
  return out;
}

const git = (...a) => execFileSync("git", a, { encoding: "utf8" }).trim();
const tryGit = (...a) => {
  try {
    return git(...a);
  } catch {
    return null;
  }
};
const SCOPE = ["public", "index.html", "main.js", "preload.js", "electron"];

/** Facts for every path S4 watches, read from git: status vs the base, base blob, committed blob and working-tree blob. */
export function currentManifest(base = "origin/main") {
  const rows = git("diff", "--no-renames", "--name-status", base, "HEAD", "--", ...SCOPE).split("\n").filter(Boolean);
  return rows.map((line) => {
    const [status, path] = line.split("\t");
    const previous = status === "A" ? null : tryGit("rev-parse", `${base}:${path}`);
    const committed = tryGit("rev-parse", `HEAD:${path}`) ?? "ABSENT";
    // hash-object applies the same clean filters as `git add`, so this is the blob the working file would commit as
    const working = tryGit("hash-object", "--", path) ?? "ABSENT";
    return { path, status, previous, committed, working };
  });
}
export const untrackedClientPaths = () => git("ls-files", "--others", "--exclude-standard", "--", ...SCOPE).split("\n").filter(Boolean);

export function pinsFromManifest(manifest) {
  return Object.fromEntries(manifest.map((r) => [r.path, { blob: r.committed, status: r.status, ...(r.status === "M" ? { previous: r.previous } : {}) }]));
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, "/")}` || process.argv[1]?.endsWith("eaushadhi-client-s4-pin-proposal.mjs")) {
  const m = currentManifest();
  if (process.argv.includes("--markdown")) {
    console.log("| Path | Status | Previous blob (origin/main) | Final blob (HEAD = working tree) |\n|---|---|---|---|");
    for (const r of m) console.log(`| \`${r.path}\` | ${r.status} | ${r.previous ? `\`${r.previous}\`` : "-"} | \`${r.committed}\`${r.working === r.committed ? "" : " (WORKING TREE DIFFERS: " + r.working + ")"} |`);
  } else if (process.argv.includes("--pins")) {
    console.log(JSON.stringify(pinsFromManifest(m), null, 2));
  } else {
    console.log(JSON.stringify({ branch: EAUSHADHI_CLIENT_BRANCH, head: git("rev-parse", "HEAD"), base: git("rev-parse", "origin/main"), files: m, untracked: untrackedClientPaths(), violations: eaushadhiClientScopeViolations(git("branch", "--show-current"), m, pinsFromManifest(m), untrackedClientPaths()) }, null, 2));
  }
}
