#!/usr/bin/env node
// Runner for scripts/ind-canonical-641/r3-deploy-verify.sql (#641 R3).  It only fills the two input tokens and refuses anything that is not a plain phase name or a baseline line.
//   node r3-verify-run.mjs --phase post2                       -> prints the ready-to-run SQL (for an SQL API)
//   node r3-verify-run.mjs --phase post3 --baseline "2026-12-24|108|<fp md5>|<pipeline md5>|<material_shortages md5>|<pipeline marker>|<material_shortages marker>" --exec   -> runs it through psql (PG* environment) and exits 0 only on R3_VERIFY_ALL_OK
// The baseline is the `baseline` column printed by the pre3 run.  Exit code 0 means the LAST row said exactly R3_VERIFY_ALL_OK; every other outcome (error, missing row, other text) is non-zero.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PHASES = ["pre1", "post1", "pre2", "post2", "pre3", "post3"];
export const VERIFY_FILE = path.join(HERE, "r3-deploy-verify.sql");

export function renderVerifier(text, phase, baseline = "") {
  if (!PHASES.includes(phase)) throw new Error(`unknown phase ${JSON.stringify(phase)}`);
  if (baseline !== "" && !/^\d{4}-\d{2}-\d{2}\|\d+(\|[0-9a-f]{32}){5}$/.test(baseline)) throw new Error("the baseline is not in the expected format");
  if (!text.includes("'@@PHASE@@'") || !text.includes("'@@BASELINE@@'")) throw new Error("the verifier does not contain both input tokens");
  return text.replace("'@@PHASE@@'", () => `'${phase}'`).replace("'@@BASELINE@@'", () => `'${baseline}'`);
}

// parse psql -A -t output (tab separated); the final row is the verdict row: phase, verdict, ...
export function lastVerdict(stdout) {
  const lines = String(stdout).split(/\r?\n/).filter((l) => l.trim() !== "");
  if (!lines.length) return null;
  const f = lines[lines.length - 1].split("\t");
  return { phase: f[0], verdict: f[1], line: lines[lines.length - 1] };
}

export function runVerifierSql(sql, env = process.env) {
  const r = spawnSync("psql", ["-X", "-q", "-A", "-t", "-F", "\t", "-v", "ON_ERROR_STOP=1", "-d", env.PGDATABASE || "postgres"], { input: sql, encoding: "utf8", env, maxBuffer: 256 * 1024 * 1024 });
  return { status: r.status, stdout: r.stdout || "", stderr: r.stderr || "", verdict: lastVerdict(r.stdout || "") };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), get = (n) => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : undefined; };
  const sql = renderVerifier(fs.readFileSync(VERIFY_FILE, "utf8").replace(/\r/g, ""), get("--phase"), get("--baseline") || "");
  if (!a.includes("--exec")) { process.stdout.write(sql); process.exit(0); }
  const r = runVerifierSql(sql);
  process.stdout.write(r.stdout); if (r.stderr) process.stderr.write(r.stderr);
  const ok = r.status === 0 && r.verdict && r.verdict.verdict === "R3_VERIFY_ALL_OK";
  console.log(ok ? "R3_VERIFY_ALL_OK" : "R3_VERIFY_FAILED (runner)");
  process.exit(ok ? 0 : 1);
}
