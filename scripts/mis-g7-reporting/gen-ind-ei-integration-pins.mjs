// Rewrites the IND_EI_INTEGRATION_PINS block of scripts/wp10-g2-safeguards/ei-approved-delta.mjs: the exact Git blob of every client, test, workflow and migration file that the integration branch
// changes relative to origin/main (issue #641). Run from the repo root after the content is frozen: node scripts/wp10-g2-safeguards/gen-ind-ei-integration-pins.mjs
// Nothing is wildcarded and the guard machinery itself (scripts/wp10-g2-safeguards) is never pinned; it is reviewed as a diff. Files already identical to main need no pin.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
const git = (...a) => execFileSync("git", a, { encoding: "utf8" }).trim();
const OUT = "scripts/wp10-g2-safeguards/ei-approved-delta.mjs";
const rows = git("diff", "--name-status", "--no-renames", "origin/main", "HEAD").split("\n").filter(Boolean).map((l) => l.split("\t"));
const bucket = { client: {}, server: {}, ci: {} };
for (const [st, p] of rows) {
  if (st === "D" || p.startsWith("scripts/wp10-g2-safeguards/") || p === "scripts/mis-g7-reporting/gen-ind-ei-integration-pins.mjs" || p.startsWith("docs/") || p.startsWith("tools/")) continue;
  const blob = git("rev-parse", `HEAD:${p}`);
  if (p.startsWith("supabase/migrations/")) { if (st !== "A") throw new Error(`migration ${p} is ${st}: only additions can be pinned`); bucket.server[p] = blob; }
  else if (p.startsWith(".github/workflows/")) bucket.ci[p] = blob;
  else if (p.startsWith("public/") || p.startsWith("scripts/")) { if (p === "public/sw.js" || p === "public/shared/js/module-registry.js") throw new Error(`${p} is never pinned`); bucket.client[p] = blob; }
  else throw new Error(`unclassified changed path ${p}`);
}
const obj = (o) => `Object.freeze({\n${Object.keys(o).sort().map((k) => `  ${JSON.stringify(k)}: ${JSON.stringify(o[k])}`).join(",\n")}\n})`;
const block = `// IND_EI_INTEGRATION_PINS_BEGIN
export const IND_EI_INTEGRATION_BRANCH = "claude/ind-ei-integration-641";
export const IND_EI_INTEGRATION_CLIENT_BLOBS = ${obj(bucket.client)};
export const IND_EI_INTEGRATION_SERVER_BLOBS = ${obj(bucket.server)};
export const IND_EI_INTEGRATION_CI_BLOBS = ${obj(bucket.ci)};
// IND_EI_INTEGRATION_PINS_END`;
const cur = fs.readFileSync(OUT, "utf8");
const a = cur.indexOf("// IND_EI_INTEGRATION_PINS_BEGIN"), b = cur.indexOf("// IND_EI_INTEGRATION_PINS_END") + "// IND_EI_INTEGRATION_PINS_END".length;
if (a < 0 || b < a) throw new Error("pin block markers not found");
fs.writeFileSync(OUT, cur.slice(0, a) + block + cur.slice(b));
console.log(Object.fromEntries(Object.entries(bucket).map(([k, v]) => [k, Object.keys(v).length])));
