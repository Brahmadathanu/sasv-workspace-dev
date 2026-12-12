// Root-cause guard for the seven CR-bearing reviewed migrations: .gitattributes must mark them -text so a commit can never
// re-normalise their bytes (which breaks the SHA-256 pins and fails integrated-pec).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
test("every committed migration containing CR is exempt from line-ending normalisation", () => {
  const files = execFileSync("git", ["ls-files", "supabase/migrations"], { encoding: "utf8" }).split(/\r?\n/).filter(Boolean);
  const offenders = [];
  let withCr = 0;
  for (const f of files) {
    const blob = execFileSync("git", ["cat-file", "blob", `:${f}`], { maxBuffer: 64 * 1024 * 1024 });
    if (!blob.includes(13)) continue;
    withCr++;
    const attr = execFileSync("git", ["check-attr", "text", "--", f], { encoding: "utf8" });
    if (!/: text: unset\s*$/.test(attr.trim())) offenders.push(f);
  }
  assert.equal(withCr, 7, "the CR-bearing reviewed migration set changed; review the pins and .gitattributes");
  assert.deepEqual(offenders, []);
});
test(".gitattributes keeps LF normalisation for all other migrations", () => {
  assert.match(fs.readFileSync(".gitattributes", "utf8"), /supabase\/migrations\/\*\.sql text eol=lf/);
});
