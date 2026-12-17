// WP11 (PM BOM responsive fix, hub-cache-v394) narrow permits for the WP10 G2 scope guards (S4/S5).
// These are NOT blanket exceptions: each permit is an exact, content-pinned delta and every other change still fails.
import crypto from "node:crypto";

const lf = (s) => String(s).replace(/\r\n/g, "\n");
const sha256 = (s) => crypto.createHash("sha256").update(s, "utf8").digest("hex");

export const WP11_PM_BOM_PATH = "public/shared/manage-pm-bom.html";
/** SHA-256 of the LF-joined ADDED lines of the reviewed WP11 CSS block (pure additions, zero removed lines). */
export const WP11_PM_BOM_ADDED_SHA256 = "8c8239df2affd7498e60d16fc11fb567f83f4e60fd8f1d16f38458ea1a740c15";

/** diffU0: output of `git diff -U0 <base> -- public/shared/manage-pm-bom.html`. Empty diff (already on base) is approved. */
export function pmBomDeltaApproved(diffU0) {
  const lines = lf(diffU0).split("\n").filter(Boolean);
  if (!lines.length) return true;
  const body = lines.filter((l) => !/^(diff --git|index |--- |\+\+\+ |@@ )/.test(l));
  if (body.some((l) => !l.startsWith("+"))) return false; // any removed or context line => not the reviewed pure addition
  const added = body.map((l) => l.slice(1)).join("\n");
  return sha256(added) === WP11_PM_BOM_ADDED_SHA256;
}

const APPROVED_PREFIX = 'const CACHE_NAME = "hub-cache-v394"; // WP11 PM BOM header toolbar wraps at phone width (genuine 390px overflow fix); v393 was ';

// PEC v6.5.0 release (hub-cache-v395): the second, equally exact service-worker permit. Line 2 becomes the v395 line that embeds the
// v394 line's comment verbatim, and exactly these three adjacent lines are added (network-first rules for the two new PEC modules).
const PEC_V650_COMMENT = "PEC v6.5.0 Purchase Allocations lens + shared modal stack: both new PEC modules network-first so an installed PWA never pairs the console with a stale cached module (cache generation advanced to retire copies cached while they were cache-first)";
const PEC_V650_PREFIX = 'const CACHE_NAME = "hub-cache-v395"; // ' + PEC_V650_COMMENT + "; v394 was ";
const PEC_V650_BLOCK = [
  "    // PEC v6.5.0: modules imported by the console (modal stack; Purchase Allocations core + adapter + lens).",
  "    /\\/shared\\/js\\/pec-modal-stack\\.js$/.test(url.pathname) ||",
  "    /\\/shared\\/js\\/pec-purchase-allocations\\.js$/.test(url.pathname) ||",
];

// Fill Planner client modernisation (hub-cache-v397): the fourth exact service-worker permit. Line 2 advances v396 -> v397 with the comment verbatim,
// and exactly these four adjacent lines are added (network-first rules for the Fill Planner script, its logic module and stylesheet).
const FILL_PLANNER_BLOCK = [
  "    // Fill Planner: the page script, its pure-logic module and stylesheet must track the network-first HTML, so an installed PWA",
  "    // never pairs a new page with a stale cached copy.",
  "    /\\/shared\\/js\\/fill-planner(?:-core)?\\.js$/.test(url.pathname) ||",
  "    /\\/shared\\/css\\/sasv-fill-planner\\.css$/.test(url.pathname) ||",
];

/**
 * The only approved service-worker deltas are (a) WP11: line 2, the v393 release line becomes the v394 line that embeds the v393 comment
 * verbatim; (b) PEC v6.5.0: line 2, the v394 line becomes the v395 line that embeds the v394 comment verbatim, plus the exact three
 * added network-first lines. Returns `current` with that delta mapped back to the base, so the caller can assert byte-identity of
 * everything else (any route / network-first / permission drift survives normalisation and fails). If current already equals base,
 * returns it unchanged.
 */
// Cross-module runtime reliability (PR #635): ONE network-first rule group appended after the shared-ui/sasv-bom rule; CACHE_NAME and every other
// line unchanged. The four added lines are pinned verbatim; the rule they follow only gains a trailing " ||".
const RUNTIME_RELIABILITY_ANCHOR = "    /\\/shared\\/css\\/(?:shared-ui|sasv-bom)\\.css$/.test(url.pathname)";
const RUNTIME_RELIABILITY_BLOCK = ["    // Cross-module runtime reliability: the canonical HOME binder and every", "    // script changed to use it / to fix WIP Stock + Stock Checker initialisation. The page HTML is network-first,", "    // so these must be too (network-first bypasses any older cache-first copy: no CACHE_NAME advance needed).", "    /\\/shared\\/js\\/(?:sasv-home-nav|sasv-home-nav-early|external-reviewer-workflow-entry|wip-stock|wip-stock-reviewer-entry|view-logs-reviewer-entry|log-view|stock-checker|bmr-card-not-initiated|bottled-stock|fg-bulk-stock|production-execution-queue|manage-category-map|rm-seasonal-overlay)\\.js$/.test(url.pathname)"];
export function normaliseApprovedSwDelta(current, existing) {
  const cur = lf(current).split("\n"), base = lf(existing).split("\n");
  if (cur[1] === base[1]) {
    // Once the reliability block is already merged into the base, the Service Worker must simply equal the base (nothing to normalise).
    if (base.some((l, i) => l === RUNTIME_RELIABILITY_ANCHOR + " ||" && RUNTIME_RELIABILITY_BLOCK.every((b, k) => base[i + 1 + k] === b))) return cur.join("\n");
    const at = cur.findIndex((l, i) => l === RUNTIME_RELIABILITY_ANCHOR + " ||" && RUNTIME_RELIABILITY_BLOCK.every((b, k) => cur[i + 1 + k] === b));
    if (at < 0) return cur.join("\n");
    cur.splice(at + 1, RUNTIME_RELIABILITY_BLOCK.length);
    cur[at] = RUNTIME_RELIABILITY_ANCHOR;
    return cur.join("\n");
  }
  const m = /^const CACHE_NAME = "hub-cache-v393"; \/\/ (.*)$/.exec(base[1]);
  if (m && cur[1] === APPROVED_PREFIX + m[1]) { // WP11
    cur[1] = base[1];
    return cur.join("\n");
  }
  const v = /^const CACHE_NAME = "hub-cache-v394"; \/\/ (.*)$/.exec(base[1]);
  if (v && cur[1] === PEC_V650_PREFIX + v[1]) { // PEC v6.5.0
    const at = cur.findIndex((l, i) => i > 1 && l === PEC_V650_BLOCK[0] && cur[i + 1] === PEC_V650_BLOCK[1] && cur[i + 2] === PEC_V650_BLOCK[2]);
    if (at < 0) return cur.join("\n");
    cur.splice(at, 3);
    cur[1] = base[1];
    return cur.join("\n");
  }
  const w = /^const CACHE_NAME = "hub-cache-v395"; \/\/ (.*)$/.exec(base[1]);
  if (w && cur[1] === 'const CACHE_NAME = "hub-cache-v396"; // ' + w[1]) { // PEC v6.5.1: cache generation advance only, comment verbatim, no other line
    cur[1] = base[1];
    return cur.join("\n");
  }
  const f = /^const CACHE_NAME = "hub-cache-v396"; \/\/ (.*)$/.exec(base[1]);
  if (f && cur[1] === 'const CACHE_NAME = "hub-cache-v397"; // ' + f[1]) { // Fill Planner: cache generation advance (comment verbatim) + exactly these four added network-first lines
    const at = cur.findIndex((l, i) => i > 1 && l === FILL_PLANNER_BLOCK[0] && cur[i + 1] === FILL_PLANNER_BLOCK[1] && cur[i + 2] === FILL_PLANNER_BLOCK[2] && cur[i + 3] === FILL_PLANNER_BLOCK[3]);
    if (at < 0) return cur.join("\n");
    cur.splice(at, 4);
    cur[1] = base[1];
    return cur.join("\n");
  }
  return cur.join("\n"); // not an approved delta: leave as is (comparison will fail)
}
