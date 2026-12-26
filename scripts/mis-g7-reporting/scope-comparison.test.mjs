// The package-scope tests (executive-intelligence-live, executive-intelligence-r5) return early when git cannot make their
// comparison. This test makes the same comparisons and fails, so an EI run cannot pass with the scope unchecked.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const CHECKPOINT = "ee49e3301ec5138f39cf925c64613df7ae12007c"; // the default both scope tests fall back to

const comparisons = [
  ["protected files (live)", (env) => [`${env.EI_PROTECTED_BASE || CHECKPOINT}...HEAD`]],
  ["shared components (R5)", (env) => [env.EI_R5_BASE || CHECKPOINT, "HEAD"]],
];

for (const [name, range] of comparisons) {
  test(`scope comparison can be made: ${name}`, () => {
    try {
      execFileSync("git", ["diff", "--name-only", ...range(process.env), "--"], { cwd: root, stdio: ["ignore", "ignore", "pipe"] });
    } catch (error) {
      assert.fail(`git cannot compare ${range(process.env).join(" ")}, so the package scope is unchecked: ${String(error.stderr || error.message).trim()}`);
    }
  });
}
