#!/usr/bin/env node
// Generates the exact e-Aushadhi server-lane blob pins (scripts/wp10-g2-safeguards/ei-approved-delta.mjs, EAUSHADHI_SERVER_PINS block)
// from the committed supabase/ diff against origin/main. Run it only after implementation and tests are frozen and committed:
//   node scripts/eaushadhi-server-pins.mjs          # rewrite the block in place
//   node scripts/eaushadhi-server-pins.mjs --check  # exit 1 if the block is not exactly what would be generated
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const target = path.join(root, "scripts/wp10-g2-safeguards/ei-approved-delta.mjs");
const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8" });
const NEW_MIGRATIONS = new Set([
  "supabase/migrations/20261220143000_eaushadhi_server_final_projection.sql",
  "supabase/migrations/20261220143100_eaushadhi_anon_rpc_execute_hardening.sql",
]);

const FOUNDATION = new Set([
  "supabase/migrations/20260901144223_create_regulatory_foundation.sql",
  "supabase/migrations/20260901150723_add_immutable_source_capture_and_relational_resolution.sql",
]);
const CONFIG = "supabase/config.toml";
const EDGE_FUNCTION = "supabase/functions/eaushadhi-support-doc-verify/index.ts";

const rows = git("diff", "--no-renames", "--name-status", "origin/main", "HEAD", "--", "supabase").split("\n").filter(Boolean).map((l) => l.split("\t"));
const pins = {};
for (const [status, p] of rows) {
  if (status !== "A" && !(status === "M" && p === CONFIG)) throw new Error(`refusing to pin ${p}: change status ${status} (only added files may be pinned)`);
  const type = p === CONFIG ? "CONFIG_ENTRY" : p.startsWith("supabase/tests/eaushadhi/") ? "SERVER_TEST" : NEW_MIGRATIONS.has(p) ? "NEW_MIGRATION" : p === EDGE_FUNCTION ? "EDGE_FUNCTION" : FOUNDATION.has(p) ? "HISTORICAL_REGISTRATION" : /^supabase\/migrations\/\d{14}_(eaushadhi|wp07)_/.test(p) ? "HISTORICAL_REGISTRATION" : null;
  if (!type) throw new Error(`path outside the approved e-Aushadhi scope: ${p}`);
  pins[p] = { blob: git("rev-parse", `HEAD:${p}`).trim(), type };
}
const sorted = Object.keys(pins).sort();
const body = `export const EAUSHADHI_SERVER_PINS = Object.freeze({\n${sorted.map((p) => `  ${JSON.stringify(p)}: { blob: ${JSON.stringify(pins[p].blob)}, type: ${JSON.stringify(pins[p].type)} }`).join(",\n")}\n});`;
const BEGIN = "// EAUSHADHI_SERVER_PINS_BEGIN", END = "// EAUSHADHI_SERVER_PINS_END";
const src = fs.readFileSync(target, "utf8");
const i = src.indexOf(BEGIN), j = src.indexOf(END);
if (i < 0 || j < i) throw new Error("pin markers not found");
const next = `${src.slice(0, i + BEGIN.length)}\n${body}\n${src.slice(j)}`;
if (process.argv.includes("--check")) {
  if (next !== src) { console.error("EAUSHADHI_SERVER_PINS is stale: re-run node scripts/eaushadhi-server-pins.mjs"); process.exit(1); }
  console.log(`pins current: ${sorted.length} paths`);
} else {
  fs.writeFileSync(target, next);
  console.log(`wrote ${sorted.length} pins`);
}
