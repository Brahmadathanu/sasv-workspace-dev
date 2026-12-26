// Every local file the PEC page loads, directly or through another module, must start the PEC workflow.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { matches, pullRequestTrigger } from "./workflow-paths.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (f) => fs.readFileSync(path.join(root, f), "utf8").replace(/\r\n/g, "\n");
const workflow = read(".github/workflows/pec-integrated-browser-acceptance.yml");

function references(file) {
  if (!/\.(html|m?js|css)$/.test(file)) return [];
  const text = read(file);
  const found = [];
  const take = (re) => { for (const m of text.matchAll(re)) found.push(m[1] ?? m[2]); };
  if (file.endsWith(".html")) take(/<(?:script|link)\b[^>]*?\b(?:src|href)=["']([^"']+)["']/g);
  if (file.endsWith(".css")) take(/url\(\s*["']?([^"')]+)|@import\s+["']([^"']+)/g);
  else take(/(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+)["'](\.{1,2}\/[^"']+)["']/gm);
  return found
    .map((ref) => ref.split(/[?#]/)[0])
    .filter((ref) => ref && !/^([a-z]+:|\/\/)/i.test(ref))
    .map((ref) => path.posix.normalize(ref.startsWith("/") ? "public" + ref : path.posix.join(path.posix.dirname(file), ref)))
    .filter((f) => fs.existsSync(path.join(root, f)) && fs.statSync(path.join(root, f)).isFile());
}

const seen = new Set();
const stack = ["public/shared/procurement-execution-console.html"];
while (stack.length) {
  const file = stack.pop();
  if (!seen.has(file)) { seen.add(file); stack.push(...references(file)); }
}

const pushPaths = () => workflow.split(/^  push:\n/m)[1].split(/^  workflow_dispatch:/m)[0]
  .split("\n").map((l) => /^      - (.+?)\s*$/.exec(l)?.[1]).filter(Boolean).map((v) => v.replace(/^(['"])(.*)\1$/, "$2"));

for (const [name, paths] of [["pull_request", pullRequestTrigger(workflow).paths], ["push", pushPaths()]]) {
  test(`every file the PEC page loads starts the PEC workflow on ${name}`, () => {
    assert.ok(seen.has("public/shared/js/inventory-preview-session.js"), "transitive imports are followed");
    assert.deepEqual([...seen].sort().filter((f) => !matches(paths, f)), [], "add these to the workflow's paths");
  });
  test(`a second copy of a PEC client file anywhere starts the workflow on ${name}`, () => {
    for (const copy of ["public/copy/procurement-execution-console.js", "electron/procurement-execution-console.html", "public/x/sasv-procurement-execution-console.css"])
      assert.ok(matches(paths, copy), copy);
  });
}
