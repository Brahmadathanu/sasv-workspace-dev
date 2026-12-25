#!/usr/bin/env node
// Production REHEARSAL of the complete P3 sequence (#641 R3): pre3 verification, the P3 migration with its ledger row, and post3 verification, all inside ONE transaction that ends in ROLLBACK.
// Nothing is committed.  The verifier text is used unchanged: this harness only (1) removes the verifier's own BEGIN and ROLLBACK, (2) turns the verifier's final result row into a row of a
// transaction-local table, (3) drops the verifier's temporary objects between the two phases, (4) feeds the pre3 baseline to post3 (or uses a baseline taken earlier in ANOTHER transaction).
//   node r3-rehearse.mjs --out rehearsal.sql [--baseline "<line printed by an earlier pre3 run>"]        write the script (to be sent through an SQL API)
//   node r3-rehearse.mjs --exec [--baseline ...]                                                         run it through psql (PG* environment) and print the result
// The last result of the script is ONE JSON row: the verdict, counts, failed/missing/unexpected/duplicated ids of both phases, and the apply assertions.  Success needs both verdicts to be R3_VERIFY_ALL_OK.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { renderVerifier, VERIFY_FILE } from "./r3-verify-run.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const MIGRATION_FILE = path.join(HERE, "../../supabase/migrations/20261225120000_periodic_report_payload_compaction_641.sql");
const lf = (t) => t.replace(/\r/g, "");

// The verifier text is stored ONCE in a transaction-local table and executed twice (EXECUTE of the unchanged text with its two tokens replaced), so the script stays small enough to send.
function core(verifierText) {
  const t = lf(verifierText);
  const START = "BEGIN ISOLATION LEVEL REPEATABLE READ;\n";
  if (!t.includes(START) || !t.trimEnd().endsWith("ROLLBACK;") || !t.includes("-- @@FINAL@@\n")) throw new Error("the verifier does not have the expected frame");
  if (t.includes("$vrf$") || t.includes("$x$")) throw new Error("the verifier uses a reserved dollar-quote tag");
  let r = t.replace(START, "").trimEnd().replace(/ROLLBACK;$/, "");
  const [pre, fin] = r.split("-- @@FINAL@@\n");
  const select = fin.trim().replace(/;$/, "");
  const tables = [...pre.matchAll(/CREATE TEMP TABLE (\w+)/g)].map((m) => m[1]);
  const funcs = [...new Set([...pre.matchAll(/CREATE FUNCTION pg_temp\.(\w+)\(/g)].map((m) => m[1]))];
  return `${pre}INSERT INTO rehearsal(step,result) SELECT current_setting('rehearsal.step'), to_jsonb(q) FROM (${select}) q;\n` +
    `DROP TABLE ${tables.join(", ")};\n` + funcs.map((f) => `DROP FUNCTION pg_temp.${f};`).join("\n") + "\nDROP FUNCTION IF EXISTS pg_temp.section_orig_v1;\n";
}
function runStep(step, baselineExpr) {
  return `SELECT set_config('rehearsal.step','${step}',true);\nDO $x$ BEGIN EXECUTE replace(replace((SELECT sql FROM vsrc),'''@@PHASE@@''','''${step}'''),'''@@BASELINE@@''',quote_literal(coalesce(${baselineExpr},''))); END $x$;`;
}

export const compact = (sql) => sql.split("\n").filter((l) => l.trim() !== "" && !/^\s*--/.test(l)).join("\n") + "\n";
export function buildRehearsal(verifierText, migrationText, baseline = "", opts = {}) {
  if (baseline !== "" && !/^\d{4}-\d{2}-\d{2}\|\d+(\|[0-9a-f]{32}){5}$/.test(baseline)) throw new Error("the baseline is not in the expected format");
  const fromPre3 = "(SELECT result->>'baseline' FROM rehearsal WHERE step='pre3')";
  const post3Baseline = baseline ? `'${baseline}'::text` : fromPre3;
  const out = [
    "BEGIN ISOLATION LEVEL REPEATABLE READ;",
    "CREATE TEMP TABLE rehearsal(seq serial, step text, result jsonb) ON COMMIT DROP;",
    "CREATE TEMP TABLE vsrc(sql text) ON COMMIT DROP;",
    `INSERT INTO vsrc VALUES ($vrf$${core(verifierText)}$vrf$);`,
    ...(opts.postOnly ? [] : ["-- ===== step 1: pre3 =====", runStep("pre3", "NULL::text")]),
    "-- ===== step 2: apply P3 (migration text unchanged) and its ledger row, with assertions =====",
    lf(migrationText),
    "INSERT INTO supabase_migrations.schema_migrations(version,name) VALUES ('20261225120000','periodic_report_payload_compaction_641');",
    `DO $assert$ BEGIN
 IF (SELECT string_agg(version,',' ORDER BY version) FROM supabase_migrations.schema_migrations WHERE version>'20261224150000')<>'20261225100000,20261225110000,20261225120000' THEN RAISE EXCEPTION 'ledger R3 set wrong'; END IF;
 IF NOT EXISTS(SELECT 1 FROM app_private.r3_rollback_defs WHERE part=3) THEN RAISE EXCEPTION 'part 3 pre-image not captured'; END IF;
END $assert$;`,
    "INSERT INTO rehearsal(step,result) VALUES ('apply', jsonb_build_object('applied',true,'ledger_rows',(SELECT count(*) FROM supabase_migrations.schema_migrations),'rollback_defs',(SELECT count(*) FROM app_private.r3_rollback_defs)));",
    "-- ===== step 3: post3 =====",
    runStep("post3", post3Baseline),
    `SELECT jsonb_build_object('rehearsal', (SELECT jsonb_agg(jsonb_build_object('step',step,'verdict',result->>'verdict','checks_run',result->'checks_run','checks_required',result->'checks_required',
  'missing',result->'missing','unexpected',result->'unexpected','duplicated',result->'duplicated','failed',result->'failed','baseline',result->>'baseline','apply',CASE WHEN step='apply' THEN result END) ORDER BY seq) FROM rehearsal),
  'baseline_source', ${baseline ? "'earlier transaction'" : "'same transaction pre3'"},
  'ledger_rows_inside', (SELECT count(*) FROM supabase_migrations.schema_migrations)) AS rehearsal_result;`,
    "ROLLBACK;",
  ].join("\n") + "\n";
  return opts.compact ? compact(out) : out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), get = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  const sql = buildRehearsal(fs.readFileSync(VERIFY_FILE, "utf8"), fs.readFileSync(MIGRATION_FILE, "utf8"), get("--baseline") || "", { compact: a.includes("--compact"), postOnly: a.includes("--post-only") });
  if (get("--out")) fs.writeFileSync(get("--out"), sql);
  if (a.includes("--exec")) {
    const r = spawnSync("psql", ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1"], { input: sql, encoding: "utf8" });
    const out = String(r.stdout).split(/\r?\n/).filter((l) => l.trim()).pop() || "";
    console.log(out); if (r.stderr) console.error(r.stderr.slice(0, 500));
    let j; try { j = JSON.parse(out); } catch { process.exit(2); }
    const ok = r.status === 0 && j.rehearsal.filter((x) => x.step !== "apply").every((x) => x.verdict === "R3_VERIFY_ALL_OK") && j.rehearsal.length === (a.includes("--post-only") ? 2 : 3);
    process.exit(ok ? 0 : 1);
  } else if (!get("--out")) process.stdout.write(sql);
}
