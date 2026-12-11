import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { rejectedProtectedPaths } from "../lib/pec-protected-path-guard.mjs";

const checkout = fileURLToPath(new URL("../../", import.meta.url));
const inventoryBranch = "docs/post-c1-closure-evidence";
const inheritedInventory = "bc7ceff5ae46a2b822d78616ec935af36de4edbb";
const stockMigration = "supabase/migrations/20261211230000_inv_operational_stock.sql";
const stockPaths = new Set([
  ".github/workflows/sasv-inventory-readiness.yml",
  "public/shared/css/sasv-stock-purchase-explorer.css",
  "public/shared/js/canonical-inventory-preview.js",
  "public/shared/js/inventory-preview-session.js",
  "public/shared/js/mrp-material-board.js",
  "public/shared/js/operational-stock.js",
  "public/shared/js/procurement-execution-console.js",
  "public/shared/js/stock-purchase-explorer.js",
  "public/shared/mrp-material-board.html",
  "public/shared/procurement-execution-console.html",
  "public/shared/stock-purchase-explorer.html",
  "scripts/c2-preview-flag.test.mjs",
  "scripts/c2-serving-fixture.test.mjs",
  "scripts/c2-serving-fixture/operational-race-refresh.sql",
  "scripts/c2-serving-fixture/operational-race-setup.sql",
  "scripts/c2-serving-fixture/operational-setup.sql",
  "scripts/c2-serving-fixture/operational-tests.sql",
  "scripts/c2-serving-fixture/run.sh",
  "scripts/inv-c1-corrective-package.test.mjs",
  "scripts/inventory-consumer-preview.test.mjs",
  "scripts/lib/pec-protected-path-guard.mjs",
  "scripts/operational-stock-export.test.mjs",
  "scripts/pec-protected-path-guard.test.mjs",
  "scripts/spe-search-browser.mjs",
]);

// The standalone EI scope still applies on other branches. For the inventory
// release, accept inherited inventory files only at the exact pinned tree and
// permit its named stock clients and fixtures. Protected migration edits made
// by this release still have to pass the exact-content branch guard.
export function reportingScopePaths(paths) {
  if (process.env.GITHUB_HEAD_REF !== inventoryBranch) return paths;
  const delta = new Set(execFileSync("git", ["diff", "--name-only", inheritedInventory, "HEAD"], {
    cwd: checkout, encoding: "utf8",
  }).split("\n"));
  return paths.filter((path) => {
    if (!delta.has(path) || stockPaths.has(path) || path.startsWith("docs/inventory-consumption-integrity/")) {
      return false;
    }
    if (path === stockMigration) {
      return rejectedProtectedPaths([path], false, {
        headBranch: inventoryBranch,
        readText: (file) => readFileSync(new URL(file, new URL("../../", import.meta.url)), "utf8"),
      }).length > 0;
    }
    return true;
  });
}
