// Every local file the Executive Intelligence page loads, directly or through another module, must start an EI workflow.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

function references(file) {
  const text = read(file);
  let found = [];
  if (file.endsWith(".html")) found = [...text.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)=["']([^"']+)["']/g)];
  if (/\.(html|m?js)$/.test(file)) found = found.concat([...text.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+)["'](\.{1,2}\/[^"']+)["']/gm)]);
  if (file.endsWith(".css")) found = [...text.matchAll(/url\(\s*["']?([^"')]+)|@import\s+["']([^"']+)/g)];
  return found
    .map((m) => (m[1] ?? m[2]).split(/[?#]/)[0])
    .filter((ref) => ref && !/^([a-z]+:|\/\/)/i.test(ref))
    .map((ref) => path.posix.normalize(ref.startsWith("/") ? "public" + ref : path.posix.join(path.posix.dirname(file), ref)))
    .filter((f) => fs.existsSync(path.join(root, f)) && fs.statSync(path.join(root, f)).isFile());
}

function closure(entry) {
  const seen = new Set();
  const stack = [entry];
  while (stack.length) {
    const file = stack.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    stack.push(...references(file));
  }
  return [...seen].sort();
}

function pullRequestPaths(workflow) {
  const block = read(workflow).replace(/\r\n/g, "\n").split(/^  pull_request:\n/m)[1];
  assert.ok(block, workflow + " has a pull_request trigger");
  const lines = block.split(/^    paths:\n/m)[1].split("\n");
  const paths = [];
  for (const line of lines) {
    const match = /^      - ['"]?([^'"]+?)['"]?\s*$/.exec(line);
    if (!match) break;
    paths.push(match[1]);
  }
  return paths;
}

const globToRegExp = (glob) => new RegExp("^" + glob.split("**").map((part) => part.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*")).join(".*") + "$");

const WORKFLOWS = ["ei-client-regression", "ei-periodic-client", "ei-shared-dependency"].map((n) => `.github/workflows/${n}.yml`);

test("every file the EI page loads is watched by an EI workflow", () => {
  const watched = WORKFLOWS.flatMap(pullRequestPaths).map(globToRegExp);
  const files = closure("public/shared/executive-mis-dashboard.html");
  assert.ok(files.length > 30, "the dependency walk found the page's modules (" + files.length + ")");
  assert.ok(files.includes("public/shared/js/inventory-preview-session.js"), "transitive imports are followed");
  assert.deepEqual(files.filter((f) => !watched.some((re) => re.test(f))), [], "add these to an EI workflow's paths");
});
