// Owner-authorised (16 Dec 2026) bounded release-scope exception for the Fill Planner client release, modelled on inventory-release-scope.mjs.
// The standalone Executive Intelligence / reporting scope guards stay fully in force on every other branch. On the Fill Planner head branch
// ONLY, a changed path is set aside (not reported) when, and only when, it is one of these exactly reviewed items:
//   1. a Fill Planner client file, by the existing exact-blob pin (wp10-g2-safeguards/fill-planner-approved-delta.mjs);
//   2. public/sw.js, by the existing SHA-256 pin in the PEC protected-path guard (REVIEWED_FILL_PLANNER_SW_PINS);
//   3. a file in FILL_PLANNER_RELEASE_BLOBS (docs, evidence, module tests, guard registrations), by exact path AND exact committed blob;
//   4. a file in FILL_PLANNER_CACHE_SUBSTITUTION_FILES whose content equals the base content after replacing the cache generation
//      CACHE_FROM with CACHE_TO and nothing else.
// There is no directory-wide exemption. A path that is deleted, modified in the working tree, a different blob, unlisted, or whose
// substitution differs in any other byte is returned and therefore still fails the calling guard.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { FILL_PLANNER_CLIENT_BLOBS, FILL_PLANNER_CLIENT_BRANCH } from "../wp10-g2-safeguards/fill-planner-approved-delta.mjs";
import { REVIEWED_FILL_PLANNER_SW_PINS } from "../lib/pec-protected-path-guard.mjs";

export const CACHE_FROM = "hub-cache-v396";
export const CACHE_TO = "hub-cache-v397";

export const FILL_PLANNER_RELEASE_BLOBS = Object.freeze({
  "docs/fill-planner/CLIENT_PACKAGE_20261215.md": "f3456aa49d0c17e600e7acb964c2e3ae147e0118",
  "docs/fill-planner/WORKFLOW_PLAN_20261215.md": "54d27a48e8ce3167ff8e416c5d836a6d2745d2f3",
  "docs/fill-planner/evidence/access-denied-desktop.png": "e14e5b755ae16ece2af5cbc0005d9b46689aeaba",
  "docs/fill-planner/evidence/inputs-mobile.png": "8880bb3c76983dc616bbd72d014f63fe1dbd79bd",
  "docs/fill-planner/evidence/mask-desktop.png": "b5f080d8134daa31aff03cb0a738f83ed032fbae",
  "docs/fill-planner/evidence/plan-240-desktop.png": "5422eeed40ba02c42eecea5dd195030315663ff2",
  "docs/fill-planner/evidence/plan-240-mobile.png": "d9c4d04b9286c610cce081c211d6d7fbb4e74fae",
  "docs/fill-planner/evidence/plan-240-tablet.png": "a0eb4b53843d2c0e963c0c5bfd28878ebbbc55b8",
  "docs/fill-planner/evidence/plan-urgent-detail-desktop.png": "a1dee8707f6e234a975b71ba0dd30a00b14da84c",
  "docs/fill-planner/evidence/plan-urgent-excluded-desktop.png": "8652f28c10219b757498cab3e03905f102acc691",
  "docs/fill-planner/evidence/plan-urgent-mobile.png": "6ecaf9de0990f8f399a2e3aa21ffe17a00fb8fb0",
  "docs/fill-planner/evidence/prefs-open-mobile-360.png": "e11cfdf3f47888643782901db6559578c6577bc4",
  "docs/fill-planner/evidence/prefs-open-mobile-390.png": "16af7b76be47396fc22b754c04fb686cef09db3e",
  "docs/fill-planner/evidence/workings-480-desktop.png": "c6d300f791bcf8757a5d1b01eab6aaed32d53d44",
  "scripts/fill-planner/browser.test.mjs": "cea57ccde57774c8724d3b7cc758277b40c91af7",
  "scripts/fill-planner/core.test.mjs": "5b90da50c0a5a4c11deb49f91ceca3ca6ea0cb4a",
  "scripts/fill-planner/electron.test.mjs": "c6684405fd5aa9f075f14f33a71a355f21132789",
  "scripts/fill-planner/fixtures.mjs": "d65de97b39322cb81b7a088a67d30d687188394e",
  "scripts/fill-planner/harness.mjs": "ff907ffc94837014d39c32affe5fdf9297542118",
  "scripts/fill-planner/serve.mjs": "5b243778d76a90d281d16d264d0acee270c85dd3",
  "scripts/lib/pec-protected-path-guard.mjs": "6aa90cae8ef8c9f124aa215fc893434c7bb63581",
  "scripts/pec-protected-path-guard.test.mjs": "333faab0a3b5255c93e841c4467ed1a9d3ec2882",
  "scripts/wp10-g2-safeguards/fill-planner-approved-delta.mjs": "f7a34f851b0798e0bf16980191877cd299327cdf",
  "scripts/wp10-g2-safeguards/wp11-approved-delta.mjs": "5d0da44911b0cb8e4f742e9ca1e77fb5adf76163",
  "scripts/wp10-g2-safeguards/source.test.mjs": "6803aa2164c1fdac8f5a6267f27927bf8b6dc8a6",
  "scripts/mis-g7-reporting/debtor-kyc-overview.test.mjs": "17fcb78a3913ee09e79403b78c9137c112bdb76d",
  "scripts/mis-g7-reporting/static.test.mjs": "5b04225213facd03fe18e1ec46e8943350a01169"
});

export const FILL_PLANNER_CACHE_SUBSTITUTION_FILES = Object.freeze([
  "scripts/costing-acceptance/cache-bump-coupling.test.mjs",
  "scripts/costing-approval/lock-controller.test.mjs",
  "scripts/costing-ccc-uxf1/uxf1.test.mjs",
  "scripts/costing-cost-sheet/cost-sheet-terminology.test.mjs",
  "scripts/costing-dialogs/duplicate-sequence-confirm.test.mjs",
  "scripts/costing-review-worklist/review-worklist.test.mjs",
  "scripts/costing-sw-freshness/pricing-policy-sw.test.mjs",
  "scripts/costing-table-tools/table-tools-pkg3.test.mjs",
  "scripts/costing-table-tools/table-tools-pkg4.test.mjs",
  "scripts/costing-table-tools/table-tools.test.mjs",
  "scripts/costing-wp05-overnight/scheme-master-contract.test.mjs",
  "scripts/csr-comparison-verifier/client-contract.test.mjs",
  "scripts/csr-pwa-freshness/csr-pwa-freshness.test.mjs",
  "scripts/csr-scoped-rpc-client/read-path.test.mjs",
  "scripts/eaushadhi-qc-b5-d7-2-2-smoke.mjs",
  "scripts/eaushadhi-qc-b5-d7-3-smoke.mjs",
  "scripts/eaushadhi-qc-b5-d7-smoke.mjs",
  "scripts/eaushadhi-qc-preparation-workspace-smoke.mjs",
  "scripts/eaushadhi-ux1-worklist-smoke.mjs",
  "scripts/eaushadhi-ux3-phase-a-smoke.mjs",
  "scripts/eaushadhi-ux5-smoke.mjs",
  "scripts/eaushadhi-ux6-layout-smoke.mjs",
  "scripts/eaushadhi-ux61-card-colours-smoke.mjs",
  "scripts/eaushadhi-ux62-controls-smoke.mjs",
  "scripts/eaushadhi-ux7-composition-table-smoke.mjs",
  "scripts/fg-bit-ux-1/static.test.mjs",
  "scripts/fg-bit-ux-1/sw-freshness.test.mjs",
  "scripts/inv-c1-client-activation.test.mjs",
  "scripts/pec-pr-pdf-continuation-header-smoke.mjs",
  "scripts/pec-pwa-cache-freshness.test.mjs",
  "scripts/pec-wp01-indent-serial-smoke.mjs",
  "scripts/pm-bom-responsive/sw-update-lifecycle.test.mjs",
  "scripts/pricing-dashboard-summary-cardinality-smoke.mjs",
  "scripts/scheme-master-migration/scheme-master-migration.test.mjs",
  "scripts/wp04-readiness-client-contract-smoke.mjs",
  "scripts/wp05-scheme-audit-actor/scheme-audit-actor.test.mjs",
  "scripts/wp08-g2-0-shared-master-data/source.test.mjs",
  "scripts/wp08-g2-0-shared-master-data/sw-freshness-and-gate.test.mjs",
  "scripts/wp08-g2-1-navigation/source.test.mjs",
  "scripts/wp09-g2-launcher-presentation/source.test.mjs",
  "scripts/wp10-client-release-contract.test.mjs",
  "scripts/wp10-g2-safeguards/sw-delivery.test.mjs"
]);

/** True only when `head` is `base` with every `from` replaced by `to` (and the replacement actually happened). Pure; any generation pair works. */
export function isExactCacheSubstitution(base, head, from = CACHE_FROM, to = CACHE_TO) {
  if (typeof base !== "string" || typeof head !== "string" || !from || from === to || !base.includes(from)) return false;
  return base.split(from).join(to) === head;
}

const checkout = fileURLToPath(new URL("../../", import.meta.url));
const git = (...a) => execFileSync("git", a, { cwd: checkout, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const lf = (s) => s.replace(/\r\n/g, "\n");
const attempt = (fn, fallback = null) => { try { return fn(); } catch { return fallback; } };

/** Reads the repository through git (committed content only). Replaceable in tests. */
export function gitContext() {
  return {
    branch: () => process.env.GITHUB_HEAD_REF || git("branch", "--show-current").trim(),
    base: process.env.EI_PROTECTED_BASE || process.env.EI_R5_BASE || "origin/main",
    headBlob: (f) => attempt(() => git("rev-parse", `HEAD:${f}`).trim()),
    headText: (f) => attempt(() => lf(git("show", `HEAD:${f}`))),
    baseText: (base, f) => attempt(() => lf(git("show", `${base}:${f}`))),
    modifiedInWorkingTree: (f) => attempt(() => git("status", "--porcelain", "--untracked-files=no", "--", f).trim() !== "", true),
  };
}

/** Returns the subset of `paths` that is NOT covered by the Fill Planner release exception (the caller keeps asserting on that subset). */
export function fillPlannerScopePaths(paths, ctx = gitContext(), pins = { clientBlobs: FILL_PLANNER_CLIENT_BLOBS, releaseBlobs: FILL_PLANNER_RELEASE_BLOBS, cacheFiles: FILL_PLANNER_CACHE_SUBSTITUTION_FILES, swSha256: REVIEWED_FILL_PLANNER_SW_PINS["public/sw.js"].sha256 }) {
  if (ctx.branch() !== FILL_PLANNER_CLIENT_BRANCH) return paths;
  return paths.filter((f) => {
    if (!f || ctx.modifiedInWorkingTree(f)) return true;
    const exactBlob = pins.clientBlobs[f] ?? pins.releaseBlobs[f];
    if (exactBlob) return ctx.headBlob(f) !== exactBlob;
    if (f === "public/sw.js") return createHash("sha256").update(ctx.headText(f) ?? "").digest("hex") !== pins.swSha256;
    if (pins.cacheFiles.includes(f)) return !isExactCacheSubstitution(ctx.baseText(ctx.base, f), ctx.headText(f));
    return true;
  });
}
