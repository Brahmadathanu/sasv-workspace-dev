// Runs the commands given on standard input (one per line), a few at a time. Every command runs; any failure fails the step.
import { spawn } from "node:child_process";
import fs from "node:fs";

const at = process.argv.indexOf("--jobs");
const jobs = at < 0 ? 4 : Number(process.argv[at + 1]);
const commands = fs.readFileSync(0, "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
if (!(jobs >= 1) || !commands.length) { console.error("run-parallel: needs --jobs >= 1 and at least one command"); process.exit(2); }

const results = [];
let next = 0;
async function worker() {
  while (next < commands.length) {
    const command = commands[next++];
    const started = Date.now();
    const { code, output } = await new Promise((resolve) => {
      const child = spawn("bash", ["-c", "set -euo pipefail; " + command], { stdio: ["ignore", "pipe", "pipe"] });
      const chunks = [];
      child.stdout.on("data", (d) => chunks.push(d));
      child.stderr.on("data", (d) => chunks.push(d));
      child.on("error", (error) => resolve({ code: 1, output: String(error) }));
      child.on("close", (status) => resolve({ code: status ?? 1, output: Buffer.concat(chunks).toString() }));
    });
    const seconds = Math.round((Date.now() - started) / 1000);
    console.log(`::group::${code ? "FAILED" : "ok"} ${seconds}s ${command}\n${output}\n::endgroup::`);
    results.push({ command, code, seconds });
  }
}
await Promise.all(Array.from({ length: jobs }, worker));
for (const r of results) console.log(`${r.code ? "FAIL" : "PASS"} ${String(r.seconds).padStart(4)}s  ${r.command}`);
const failed = results.filter((r) => r.code).length;
console.log(`${results.length - failed} of ${commands.length} passed`);
process.exit(failed || results.length !== commands.length ? 1 : 0);
