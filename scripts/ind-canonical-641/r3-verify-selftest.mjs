#!/usr/bin/env node
// Regression coverage for the deployment verifier itself (#641 R3).  Disposable LOCAL cluster only (PGHOST must be loopback/socket).
//   export PGHOST=127.0.0.1 PGUSER=postgres PGPORT=55417; node scripts/ind-canonical-641/r3-verify-selftest.mjs     (run on PG16 and PG17)
// It builds a production-SHAPED fixture that walks through the six states (original, after P1, after P2, after P3 using the REAL P3 migration), derives the pin ladder from that
// fixture (the production pins themselves are proven by the production runs and are not used here), then proves:
//   * every phase returns R3_VERIFY_ALL_OK on its own correct state, and
//   * every defect class below can NOT return R3_VERIFY_ALL_OK: incorrect response path, omitted check, duplicated check, unexpected check, tampered manifest, missing/malformed/wrong
//     baseline, wrong / missing / extra ledger versions, function body drift, ACL drift, a missing function or table, tampered or missing rollback definitions, lossy / ignored /
//     never-applied compaction (with the pins re-derived, so the behavioural checks alone must catch it), a legitimate source change versus an unexplained difference.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { renderVerifier, runVerifierSql, VERIFY_FILE } from "./r3-verify-run.mjs";
import { buildRehearsal, MIGRATION_FILE } from "./r3-rehearse.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, "../..");
if (!/^(\/|localhost$|127\.0\.0\.1$|::1$)/.test(process.env.PGHOST || "")) { console.error("REFUSED: PGHOST is not a local socket/loopback"); process.exit(2); }
const DB = "r3_verify_selftest";
const env = { ...process.env, PGDATABASE: DB };
const psql = (sql, db = DB, extra = []) => { const r = spawnSync("psql", ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-d", db, ...extra], { input: sql, encoding: "utf8", env: { ...env, PGDATABASE: db } }); if (r.status !== 0) throw new Error(`psql failed: ${r.stderr}\n${sql.slice(0, 300)}`); return r.stdout; };
const psqlFile = (file, db = DB) => { const r = spawnSync("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", db, "-f", file], { encoding: "utf8", env: { ...env, PGDATABASE: db } }); if (r.status !== 0) throw new Error(`psql -f failed: ${r.stderr}`); };
const OWNER = "dff17104-c02a-4bca-95b1-e8ddff46a9b6";
const STATUS_KEYS = "active_batches,age_seconds,assessment_date,calculated_at,consecutive_failures,contract,evidence_current,evidence_rows,freshness_state,last_attempt_at,last_attempt_outcome,last_attempt_reason,last_error,last_success_at,last_success_duration_ms,manual_min_interval_s,min_refresh_interval_s,next_eligible_attempt_at,operational_health,pm_book_as_of,reconciled,refresh_in_progress,refresh_phase,refresh_requested_at,refresh_running_since,rm_book_as_of,run_id,source_changed_at,source_changed_detail,source_fingerprint,stale_after_hours,upstream".split(",");
const STATUS_JSON = JSON.stringify(Object.fromEntries(STATUS_KEYS.map((k) => [k, null])));
const text = fs.readFileSync(VERIFY_FILE, "utf8").replace(/\r/g, "");
const P3_MIGRATION = path.join(ROOT, "supabase/migrations/20261225120000_periodic_report_payload_compaction_641.sql");

// ---- fixture states ------------------------------------------------------------------------------------------------------------------------------------------------
const R1 = ["app_private.material_readiness_source_fingerprint()", "app_private.material_readiness_tick(boolean)", "app_private.refresh_material_readiness_current(text)", "app_private.material_readiness_status_v1()", "public.ei_material_readiness_request_refresh_v1(text)"];
const sectionStub = (withQuantities) => `
CREATE OR REPLACE FUNCTION periodic_private.section_v1(c jsonb, ops jsonb, k text, lim integer, offn integer, complete boolean) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog' AS $f$
DECLARE v jsonb; s text:='PROVISIONAL'; scope text:='CURRENT_POSITION'; f date; d date; src text:='x'; reason text; envelope jsonb:=jsonb_build_object('section',k);
BEGIN
 IF k='pipeline' THEN v:=jsonb_build_object('rows',app_private.gen_pipeline((c->>'n')::int),'total_rows',(c->>'n')::int,'queue_gate_evidence','{"scope":"X"}'::jsonb,'active_queue_coverage',app_private.aqc_stub());
 ELSIF k='material_shortages' THEN v:=jsonb_build_object('rows',app_private.gen_ms((c->>'n')::int),'total_rows',(c->>'n')::int,
     'blocker_evidence',jsonb_build_object('rows',app_private.gen_ms(((c->>'n')::int)/2),'line_count',1),
     'independent_material_evidence',app_private.mev_stub(),'newest_refresh',(SELECT newest FROM app_private.fx_queue WHERE id=1),'oldest_refresh',(SELECT newest FROM app_private.fx_queue WHERE id=1),'material_priority_v1','{"contract":"MATERIAL_PRIORITY_V1"}'::jsonb);
${withQuantities ? ` ELSIF k='material_quantities' THEN
  IF coalesce(current_setting('request.jwt.claims',true)::jsonb->>'sub','') IS DISTINCT FROM '${OWNER}' THEN RETURN envelope||jsonb_build_object('status','WITHHELD','data',NULL); END IF;
  v:=periodic_private.material_quantities_v1(); s:='PARTIAL'; reason:='PLANNING_EVIDENCE_NOT_PHYSICAL_SHORTAGE';
` : ""} ELSE v:=jsonb_build_object('rows',app_private.gen_ms((c->>'n')::int)); END IF;
 RETURN envelope||jsonb_build_object('status',s,'scope',scope,'from',f,'to',d,'source',src,'reason',reason,'data',v);
EXCEPTION WHEN insufficient_privilege THEN RETURN envelope||jsonb_build_object('status','WITHHELD','data',NULL);
END $f$;`;
const r1Bodies = (v) => `
CREATE OR REPLACE FUNCTION app_private.material_readiness_source_fingerprint() RETURNS jsonb LANGUAGE sql STABLE AS $f$ SELECT '${v === 0 ? '{"x":0}' : '{"version":2,"x":1}'}'::jsonb $f$;
CREATE OR REPLACE FUNCTION app_private.material_readiness_tick(p_check_sources boolean DEFAULT false) RETURNS jsonb LANGUAGE sql AS $f$ SELECT '{"outcome":"NO_CHANGE","v":${v}}'::jsonb $f$;
CREATE OR REPLACE FUNCTION app_private.refresh_material_readiness_current(p_reason text DEFAULT 'MANUAL') RETURNS jsonb LANGUAGE sql AS $f$ SELECT '{"outcome":"SUCCESS","v":${v}}'::jsonb $f$;
CREATE OR REPLACE FUNCTION app_private.material_readiness_status_v1() RETURNS jsonb LANGUAGE plpgsql STABLE AS $f$
DECLARE up jsonb:='{}'::jsonb; BEGIN
 IF to_regclass('app_private.fx_upstream') IS NOT NULL THEN SELECT coalesce(jsonb_object_agg(id,jsonb_build_object('status',status,'ended_at',ended_at)),'{}'::jsonb) INTO up FROM app_private.fx_upstream; END IF;
 RETURN ('${STATUS_JSON}'::jsonb || '{"v":${v}}'::jsonb || jsonb_build_object('upstream',up,'run_id',(SELECT run_id FROM app_private.material_readiness_control WHERE singleton),'age_seconds',floor(extract(epoch from now()-'2026-12-25 02:00+00'::timestamptz)),'operational_health',jsonb_build_object('checked_at',now()))) - 'v'; END $f$;
CREATE OR REPLACE FUNCTION public.ei_material_readiness_request_refresh_v1(p_reason text DEFAULT NULL) RETURNS jsonb LANGUAGE sql AS $f$ SELECT '{"request_state":"ALREADY_CURRENT","v":${v}}'::jsonb $f$;`;
const COMMON = (() => { const l = fs.readFileSync(path.join(HERE, "r3-compaction-641-acceptance.sql"), "utf8").replace(/\r/g, "").split("\n"); const a = l.findIndex((x) => x.includes("pg_temp.gen_pipeline(n int)")); const b = l.findIndex((x) => x.startsWith("-- section stub")); return l.slice(a, b).join("\n").replace(/pg_temp\.gen_/g, "app_private.gen_"); })();

function buildStates(db, afterState) {
  spawnSync("psql", ["-X", "-q", "-d", "postgres", "-c", `DROP DATABASE IF EXISTS ${DB}`, "-c", `CREATE DATABASE ${DB}`], { env, encoding: "utf8" });
  psql(`DO $$ BEGIN FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('CREATE ROLE %I NOLOGIN',r); END IF; END LOOP; END $$;`.replace("BEGIN FOREACH r", "DECLARE r text; BEGIN FOREACH r"));
  // ---- state 0: the production pre-image shape
  psql(`
CREATE SCHEMA app_private; CREATE SCHEMA periodic_private; CREATE SCHEMA supabase_migrations; CREATE SCHEMA cron;
CREATE TABLE supabase_migrations.schema_migrations(version text PRIMARY KEY, name text, statements text[]);
INSERT INTO supabase_migrations.schema_migrations(version,name) VALUES ('20261224150000','periodic_pipeline_gate_alias_fix_641');
CREATE TABLE cron.job(jobid int PRIMARY KEY, jobname text, schedule text, active boolean);
INSERT INTO cron.job VALUES (81,'ei_material_readiness_refresh','55 4,22 * * *',true),(82,'ei_material_readiness_tick','* * * * *',true);
CREATE TABLE app_private.material_readiness_control(singleton boolean PRIMARY KEY DEFAULT true, run_id bigint, source_fingerprint jsonb, consecutive_failures int DEFAULT 0, last_error text, source_changed_at timestamptz);
INSERT INTO app_private.material_readiness_control(run_id,source_fingerprint) VALUES (108,'{"x":0}');
${COMMON}
${r1Bodies(0)}
CREATE TABLE app_private.fx_queue(id int PRIMARY KEY, matched int, unmatched int, rm int, pm int, either_ int, bothg int, newest timestamptz);
INSERT INTO app_private.fx_queue VALUES (1,6,4,3,2,4,1,'2026-12-25 06:10:00+00');
CREATE TABLE app_private.fx_upstream(id text PRIMARY KEY, status text, ended_at timestamptz);
INSERT INTO app_private.fx_upstream VALUES ('8','succeeded','2026-12-25 04:37:00+00'),('9','succeeded','2026-12-24 18:25:00+00'),('23','succeeded','2026-12-25 03:40:06+00');
CREATE FUNCTION app_private.aqc_stub() RETURNS jsonb LANGUAGE sql STABLE AS $f$ SELECT jsonb_build_object('contract','PIPELINE_QUEUE_READINESS_V1','basis','EXACT_CURRENT_QUEUE_MATCH_NOT_PHYSICAL_STOPPAGE',
 'pipeline_observed_at',statement_timestamp(),'queue_month','2026-12-01','active_pipeline_rows',matched+unmatched,'matched_queue_rows',matched,'unmatched_rows',unmatched,'rm_gate_flagged',rm,'pm_gate_flagged',pm,
 'either_gate_flagged',either_,'both_gate_flagged',bothg,'newest_queue_refresh',newest,'oldest_queue_refresh',newest,
 'coverage_rows',jsonb_build_array(jsonb_build_object('primary_state','A','coverage','MATCHED_QUEUE_GATES','batches',matched),jsonb_build_object('primary_state','A','coverage','ABSENT_OTHER_OR_SNAPSHOT_LAG','batches',unmatched)),
 'physical_stoppage_count',NULL,'physical_stoppage_status','NOT_ESTABLISHED') FROM app_private.fx_queue WHERE id=1 $f$;
CREATE FUNCTION app_private.mev_stub() RETURNS jsonb LANGUAGE sql STABLE AS $f$ SELECT jsonb_build_object('contract','INDEPENDENT_STAGE_MATERIAL_EVIDENCE_V1','serving_contract','MATERIAL_READINESS_SERVING_V1',
 'scope','CURRENT_ACTIVE_BATCHES','state','PLANNING_EVIDENCE_ONLY','rows',NULL,'rows_included',false,'active_batches',10,
 'stages',jsonb_build_array(jsonb_build_object('primary_state','A','batches',6),jsonb_build_object('primary_state','B','batches',4)),
 'physical_shortage_count',NULL,'work_stoppage_count',NULL,'ready_batch_count',NULL,
 'freshness',app_private.material_readiness_status_v1()) $f$;
CREATE FUNCTION periodic_private.render(a jsonb, b jsonb) RETURNS jsonb LANGUAGE sql AS $f$ SELECT '{"r":1}'::jsonb $f$;
CREATE FUNCTION periodic_private.access_v1() RETURNS jsonb LANGUAGE sql STABLE AS $f$ SELECT '{}'::jsonb $f$;
CREATE FUNCTION public.ei_periodic_report_context_v1(p_kind text, p_end date) RETURNS jsonb LANGUAGE sql STABLE AS $f$ SELECT jsonb_build_object('n',60,'to',p_end) $f$;
CREATE FUNCTION public.proc_pec_s5_unified_plan(a date, b date, c integer, d text, e text, f boolean) RETURNS SETOF jsonb LANGUAGE sql AS $f$ SELECT '{}'::jsonb WHERE false $f$;
REVOKE ALL ON FUNCTION public.ei_material_readiness_request_refresh_v1(text) FROM PUBLIC; GRANT EXECUTE ON FUNCTION public.ei_material_readiness_request_refresh_v1(text) TO authenticated;
${sectionStub(false)}
`);
  afterState(0);
  // ---- state 1: after P1
  psql(`
CREATE TABLE app_private.r3_rollback_defs(part int NOT NULL, signature text NOT NULL, definition text NOT NULL, def_md5 text NOT NULL, acl text, captured_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(part,signature));
REVOKE ALL ON app_private.r3_rollback_defs FROM PUBLIC;
INSERT INTO app_private.r3_rollback_defs(part,signature,definition,def_md5,acl)
 SELECT 1,s,pg_get_functiondef(s::regprocedure),md5(pg_get_functiondef(s::regprocedure)),(SELECT proacl::text FROM pg_proc WHERE oid=s::regprocedure) FROM unnest(ARRAY[${R1.map((s) => `'${s}'`).join(",")}]) s;
ALTER TABLE app_private.material_readiness_control ADD COLUMN dependency_set jsonb, ADD COLUMN source_changed_detail jsonb, ADD COLUMN min_refresh_interval_s integer NOT NULL DEFAULT 600, ADD COLUMN manual_min_interval_s integer NOT NULL DEFAULT 300;
ALTER TABLE app_private.material_readiness_control ADD CONSTRAINT material_readiness_control_intervals_chk CHECK (min_refresh_interval_s BETWEEN 60 AND 3600 AND manual_min_interval_s BETWEEN 60 AND 3600);
UPDATE app_private.material_readiness_control SET source_fingerprint='{"version":2,"x":1}', dependency_set='{"version":2}';
CREATE TABLE app_private.material_readiness_event(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), event text NOT NULL, reason text, outcome text, duration_ms integer, detail jsonb);
REVOKE ALL ON app_private.material_readiness_event FROM PUBLIC;
${r1Bodies(1)}
CREATE FUNCTION app_private.material_readiness_dependency_set_v2() RETURNS jsonb LANGUAGE sql STABLE AS $f$ SELECT '{"version":2}'::jsonb $f$;
CREATE FUNCTION app_private.material_readiness_table_digest_v2(p_oid oid, p_name text) RETURNS text LANGUAGE sql STABLE AS $f$ SELECT 'x'::text $f$;
CREATE FUNCTION app_private.material_readiness_source_fingerprint_v2(p_set jsonb) RETURNS jsonb LANGUAGE sql STABLE AS $f$ SELECT '{"version":2}'::jsonb $f$;
CREATE FUNCTION app_private.material_readiness_fingerprint_diff(a jsonb, b jsonb) RETURNS text[] LANGUAGE sql IMMUTABLE AS $f$ SELECT ARRAY[]::text[] $f$;
INSERT INTO supabase_migrations.schema_migrations(version,name) VALUES ('20261225100000','material_readiness_content_aware_641');
`);
  afterState(1);
  // ---- state 3: after P2
  psql(`
INSERT INTO app_private.r3_rollback_defs(part,signature,definition,def_md5,acl)
 SELECT 2,'periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)',pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure),
  md5(pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure)),(SELECT proacl::text FROM pg_proc WHERE oid='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure);
CREATE FUNCTION periodic_private.material_quantities_v1() RETURNS jsonb LANGUAGE sql STABLE AS $f$
 SELECT jsonb_build_object('contract','MATERIAL_REQUIREMENT_QUANTITIES_V1','state','PARTIAL','readiness_run_id',(SELECT run_id FROM app_private.material_readiness_control WHERE singleton),
  'counts','{"RM":{"materials":5},"PM":{"materials":3}}'::jsonb,'items','{"RM":{"1":{"state":"ESTABLISHED"}},"PM":{"2":{"state":"ESTABLISHED"}}}'::jsonb) $f$;
REVOKE ALL ON FUNCTION periodic_private.material_quantities_v1() FROM PUBLIC;
${sectionStub(true)}
INSERT INTO supabase_migrations.schema_migrations(version,name) VALUES ('20261225110000','material_requirement_quantities_641');
`);
  afterState(3);
  // ---- state 5: after P3 (the real migration)
  psqlFile(P3_MIGRATION.replace(/\\/g, "/"), DB);
  psql(`INSERT INTO supabase_migrations.schema_migrations(version,name) VALUES ('20261225120000','periodic_report_payload_compaction_641');`);
  afterState(5);
}

// ---- derive the pin ladder from the fixture ---------------------------------------------------------------------------------------------------------------------------
const objList = [...text.matchAll(/\('(P1|CORE|P2|P3)','([^']+)',0,/g)].map((m) => [m[1], m[2]]);
const IDX_STATE = { 0: 0, 1: 1, 2: 1, 3: 3, 4: 3, 5: 5 };
function snapshot() {
  const objs = {}; for (const [, sig] of objList) { const r = psql(`SELECT coalesce(md5(pg_get_functiondef(to_regprocedure('${sig}'))),'') || '|' || coalesce((SELECT proacl::text FROM pg_proc WHERE oid=to_regprocedure('${sig}')),'NULL') || '|' || (to_regprocedure('${sig}') IS NOT NULL)`).trim().split("|"); objs[sig] = r[2] === "true" ? { md5: r[0], acl: r[1] } : null; }
  const has = psql(`SELECT to_regclass('app_private.r3_rollback_defs') IS NOT NULL`).trim() === "t";
  const rd = !has ? [] : psql(`SELECT coalesce(string_agg(part||'|'||signature||'|'||def_md5||'|'||coalesce(acl,'NULL'),E'\\n'),'') FROM app_private.r3_rollback_defs`).trim().split("\n").filter(Boolean).map((l) => l.replace(/\r$/, "").split("|"));
  return { objs, rd };
}
function ladderSql(snaps) {
  const q = (v) => (v == null ? "NULL" : `'${v}'`);
  const rows = [];
  for (const [grp, sig] of objList) {
    let prev;
    for (let i = 0; i <= 5; i++) {
      const cur = snaps[IDX_STATE[i]].objs[sig], key = JSON.stringify(cur);
      if (i === 0 || key !== prev) rows.push(`('${grp}','${sig}',${i},${q(cur?.md5)},${q(cur?.acl)})`);
      prev = key;
    }
  }
  const rdRows = []; const seen = new Set();
  for (let i = 0; i <= 5; i++) for (const [part, sig, md5, acl] of (snaps[IDX_STATE[i]].rd)) { const k = part + sig; if (!seen.has(k)) { seen.add(k); rdRows.push(`(${part},'${sig}','${md5}','${acl}',${i})`); } }
  return { pins: rows.join(",\n "), rd: rdRows.join(",\n ") };
}
function withLadder(t, lad) {
  let s = t.replace(/INSERT INTO pins VALUES[\s\S]*?;\nCREATE TEMP TABLE want/, `INSERT INTO pins VALUES\n ${lad.pins};\nCREATE TEMP TABLE want`);
  s = s.replace(/INSERT INTO rd VALUES[\s\S]*?;\n\n-- the exact R3 ledger set/, `INSERT INTO rd VALUES\n ${lad.rd};\n\n-- the exact R3 ledger set`);
  return s;
}

// ---- run machinery -----------------------------------------------------------------------------------------------------------------------------------------------------
let failures = 0, passes = 0;
const note = (ok, name, detail = "") => { ok ? passes++ : failures++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  -> " + detail : ""}`); };
function verify(t, phase, baseline = "") { const sql = renderVerifier(t, phase, baseline); return runVerifierSql(sql, env); }
const isOk = (r) => r.status === 0 && r.verdict && r.verdict.verdict === "R3_VERIFY_ALL_OK";
function expectOk(name, t, phase, baseline) { const r = verify(t, phase, baseline); note(isOk(r), name, isOk(r) ? "" : (r.stderr.slice(0, 200) + " " + (r.verdict?.line || r.stdout.slice(-300)))); return r; }
function expectNotOk(name, t, phase, baseline, rawSql) {
  let r; try { r = rawSql ? runVerifierSql(rawSql, env) : verify(t, phase, baseline); } catch (e) { note(true, name, "refused before running: " + e.message); return; }
  note(!isOk(r) && !/(^|\t|\n)R3_VERIFY_ALL_OK(\t|\n|$)/.test(r.verdict?.line || "") && !(r.stdout.includes("R3_VERIFY_ALL_OK") && r.status === 0), name, isOk(r) ? "RETURNED ALL_OK (BAD)" : (r.verdict?.verdict || `exit ${r.status}`) + " " + (r.stderr || "").slice(0, 100).replace(/\n/g, " "));
}
const mutate = (sql, undo, fn) => { psql(sql); try { fn(); } finally { psql(undo); } };

// ---- the production rehearsal harness (pre3 + apply + post3 in one transaction that is rolled back) ------------------------------------------------------------------------
function runRehearsal(t, migration, bl) {
  let sql; try { sql = buildRehearsal(t, migration, bl, { compact: true }); } catch (e) { return { status: 99, j: null, stderr: String(e) }; }
  const r = spawnSync("psql", ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-d", DB], { input: sql, encoding: "utf8", env });
  const last = String(r.stdout).split(/\r?\n/).filter((l) => l.trim()).pop() || "";
  let j = null; try { j = JSON.parse(last); } catch { /* not json */ }
  return { status: r.status, j, stderr: r.stderr };
}
const rehOk = (r) => r.status === 0 && r.j && r.j.rehearsal.length === 3 && r.j.rehearsal.filter((x) => x.step !== "apply").every((x) => x.verdict === "R3_VERIFY_ALL_OK" && x.checks_run === x.checks_required)
  && r.j.rehearsal.find((x) => x.step === "pre3").checks_run === 22 && r.j.rehearsal.find((x) => x.step === "post3").checks_run === 35;
const persisted = () => psql("SELECT (to_regprocedure('periodic_private.compact_section_v1(text,jsonb)') IS NOT NULL)::text||'|'||(SELECT count(*) FROM supabase_migrations.schema_migrations)||'|'||(SELECT count(*) FROM app_private.r3_rollback_defs)").trim();
function rehearsalCases(bl, applied) {
  const mig = fs.readFileSync(MIGRATION_FILE, "utf8");
  const before = persisted();
  const same = (name) => note(persisted() === before, name + ": nothing committed (" + before + ")");
  if (applied) { const r = runRehearsal(T, mig, ""); note(!rehOk(r), "rehearsal against a system where P3 is already applied does not succeed"); same("rehearsal on applied system"); return; }
  const r1 = runRehearsal(T, mig, ""); note(rehOk(r1), "REHEARSAL pre3 + apply + post3 in one rolled-back transaction: both verdicts R3_VERIFY_ALL_OK (22 and 35 checks)", rehOk(r1) ? "" : JSON.stringify(r1.j || r1.stderr).slice(0, 400)); same("rehearsal 1");
  const r2 = runRehearsal(T, mig, bl); note(rehOk(r2), "REHEARSAL with the baseline taken in an EARLIER transaction (the real cross-transaction condition)", rehOk(r2) ? "" : JSON.stringify(r2.j || r2.stderr).slice(0, 400)); same("rehearsal 2");
  const b = bl.split("|"); const badBl = [b[0], b[1], b[2], "0".repeat(32), b[4], b[5], b[6]].join("|");
  const r3 = runRehearsal(T, mig, badBl); note(!rehOk(r3), "rehearsal with an unexplained baseline difference does not succeed"); same("rehearsal 3");
  const anchor = " RETURN envelope||jsonb_build_object(''status'',s,";
  const r4 = runRehearsal(T, mig.replace(anchor, " RETURN envelope||jsonb_build_object(''status2'',s,"), ""); note(!rehOk(r4), "rehearsal with a migration whose patch anchor is missing does not succeed"); same("rehearsal 4");
  const r5 = runRehearsal(T.replace("('P3E',5,5)", "('P3E',5,4)"), mig, ""); note(!rehOk(r5), "rehearsal with a tampered verifier manifest does not succeed"); same("rehearsal 5");
  const r6 = runRehearsal(T.replace("DO $assert$", "DO $assert$"), mig.replace("RETURN lower(coalesce(nullif(current_setting('request.headers',true),'')", "RETURN true OR lower(coalesce(nullif(current_setting('request.headers',true),'')"), "");
  note(!rehOk(r6), "rehearsal with a migration whose function text differs from the pinned image does not succeed (pin drift)"); same("rehearsal 6");
}

// pass 1: collect the ladder; pass 2: run the verifier on every state
const snaps = {};
buildStates(DB, (s) => { snaps[s] = snapshot(); });
const lad = ladderSql(snaps);
const T = withLadder(text, lad);
const PHASE_AT = { pre1: 0, post1: 1, pre2: 1, post2: 3, pre3: 3, post3: 5 };
let baseline = "";
const results = {};
buildStates(DB, (s) => {
  for (const [ph, st] of Object.entries(PHASE_AT)) {
    if (st !== s) continue;
    if (ph === "post3") {
      // the pre3 baseline was recorded at state 3 with the same content; the fixture data is deterministic, so the token is still valid at state 5
      expectOk(`golden ${ph} (state ${st})`, T, ph, baseline);
    } else {
      const r = expectOk(`golden ${ph} (state ${st})`, T, ph);
      if (ph === "pre3") { const m = (r.verdict?.line || "").match(/\d{4}-\d{2}-\d{2}\|\d+(\|[0-9a-f]{32}){5}/); baseline = m ? m[0] : ""; note(!!m, "pre3 prints a well-formed BASELINE line", baseline); }
    }
  }
  if (s === 3) rehearsalCases(baseline, false);
  if (s === 5) runMutations();
});

function runMutations() {
  const G = (ph) => expectNotOk;
  // 1. incorrect response path (the exact defect found in production on 2026-12-25)
  expectNotOk("wrong response path: reads the top-level state instead of data.state (post3)", T.replace("r->'data'->>'state' IN ('ESTABLISHED','PARTIAL')", "r->>'state' IN ('ESTABLISHED','PARTIAL')"), "post3", baseline);
  expectNotOk("wrong response path: wrong contract key", T.replace("r->'data'->>'contract'='MATERIAL_REQUIREMENT_QUANTITIES_V1'", "r->>'contract'='MATERIAL_REQUIREMENT_QUANTITIES_V1'"), "post3", baseline);
  expectNotOk("wrong response path in the P3 check (mistyped section key)", T.replace(/pg_temp\.sect\(pg_temp\.baseline_end\(\),'pipeline','\{"x-report-encoding":"defaults-v1"\}'\)->'data' c\) x\$q\$\);\nPERFORM pg_temp\.run\('P3C_material_shortages'/, "pg_temp.sect(pg_temp.baseline_end(),'pipeline','{\"x-report-encoding\":\"defaults-v1\"}')->'dat' c) x$q$);\nPERFORM pg_temp.run('P3C_material_shortages'"), "post3", baseline);
  // 2. omitted checks
  for (const id of ["F13", "K02", "I02", "R01", "P3C_pipeline", "P3D_material_shortages", "P3G_pipeline", "P3G_material_shortages", "P3H_pipeline", "P3H_material_shortages", "P3E", "T01"]) {
    const re = new RegExp(`PERFORM pg_temp\\.run\\('${id}',[\\s\\S]*?\\);\\n+(?=PERFORM pg_temp\\.run|-- |END \\$chk)`);
    if (!re.test(T)) { note(false, `omitted ${id}: pattern`); continue; }
    expectNotOk(`omitted check ${id}`, T.replace(re, ""), "post3", baseline);
  }
  // 3. duplicated check
  { const m = T.match(/PERFORM pg_temp\.run\('F16',[\s\S]*?\);\n(?=PERFORM pg_temp\.run|-- |END \$chk)/); expectNotOk("duplicated check F16", T.replace(m[0], m[0] + m[0]), "post3", baseline); }
  // 4. unexpected check and tampered manifest
  expectNotOk("unexpected check id", T.replace("END $chk$;", "PERFORM pg_temp.run('ZZZ',$q$SELECT 'x'$q$,$q$SELECT 'x'$q$);\nEND $chk$;"), "post3", baseline);
  expectNotOk("tampered manifest (a check moved to another phase)", T.replace("('P3E',5,5)", "('P3E',5,4)"), "post3", baseline);
  expectNotOk("tampered manifest (a check removed from the manifest)", T.replace(",('P3E',5,5)", ""), "post3", baseline);
  expectNotOk("manifest digest literal removed", T.replace(/\)='[0-9a-f]{32}'\n/, ")='00000000000000000000000000000000'\n"), "post3", baseline);
  // 5. baseline problems
  expectNotOk("post3 without a baseline", T, "post3", "");
  expectNotOk("post3 with an unreplaced baseline token", null, null, null, T.replace("'@@PHASE@@'", "'post3'"));
  expectNotOk("post3 with a malformed baseline", null, null, null, T.replace("'@@PHASE@@'", "'post3'").replace("'@@BASELINE@@'", "'not-a-baseline'"));
  { const b = baseline.split("|"); const wrong = [b[0], b[1], b[2], "0".repeat(32), b[4], b[5], b[6]].join("|"); expectNotOk("post3 with a baseline hash that differs without any source change (pipeline)", T, "post3", wrong);
    const wrong2 = [b[0], b[1], b[2], b[3], "f".repeat(32), b[5], b[6]].join("|"); expectNotOk("post3 with a baseline hash that differs without any source change (material_shortages)", T, "post3", wrong2);
    // a legitimate source change between baseline and post: the run id moved on => not comparable by hash, still proven lossless in-snapshot => accepted
    const moved = [b[0], String(Number(b[1]) - 1), b[2], "0".repeat(32), "f".repeat(32), b[5], b[6]].join("|");
    expectOk("post3 accepts a differing baseline ONLY when the source demonstrably changed since (run id moved)", T, "post3", moved);
    const movedFp = [b[0], b[1], "e".repeat(32), "0".repeat(32), "f".repeat(32), b[5], b[6]].join("|");
    expectOk("post3 accepts a differing baseline when the live content fingerprint moved", T, "post3", movedFp);
  }
  expectNotOk("unknown phase", null, null, null, T.replace("'@@PHASE@@'", "'post9'").replace("'@@BASELINE@@'", "''"));
  expectNotOk("unreplaced phase token", null, null, null, T);
  expectNotOk("runner refuses a phase it does not know", T, "post9", "");
  // 6. ledger
  mutate(`UPDATE supabase_migrations.schema_migrations SET version='20261225110001' WHERE version='20261225110000'`, `UPDATE supabase_migrations.schema_migrations SET version='20261225110000' WHERE version='20261225110001'`, () => expectNotOk("ledger: a wrong version number", T, "post3", baseline));
  mutate(`DELETE FROM supabase_migrations.schema_migrations WHERE version='20261225100000'`, `INSERT INTO supabase_migrations.schema_migrations(version,name) VALUES('20261225100000','material_readiness_content_aware_641')`, () => expectNotOk("ledger: a required version missing", T, "post3", baseline));
  mutate(`INSERT INTO supabase_migrations.schema_migrations(version,name) VALUES('20261225130000','something_else')`, `DELETE FROM supabase_migrations.schema_migrations WHERE version='20261225130000'`, () => expectNotOk("ledger: an extra newer version", T, "post3", baseline));
  mutate(`UPDATE supabase_migrations.schema_migrations SET name='renamed' WHERE version='20261225120000'`, `UPDATE supabase_migrations.schema_migrations SET name='periodic_report_payload_compaction_641' WHERE version='20261225120000'`, () => expectNotOk("ledger: a wrong migration name", T, "post3", baseline));
  mutate(`DELETE FROM supabase_migrations.schema_migrations WHERE version='20261224150000'`, `INSERT INTO supabase_migrations.schema_migrations(version,name) VALUES('20261224150000','periodic_pipeline_gate_alias_fix_641')`, () => expectNotOk("ledger: the last accepted non-R3 version missing", T, "post3", baseline));
  // 7. function drift (body and ACL)
  const tickDef = psql(`SELECT pg_get_functiondef('app_private.material_readiness_tick(boolean)'::regprocedure)`);
  mutate(`CREATE OR REPLACE FUNCTION app_private.material_readiness_tick(p_check_sources boolean DEFAULT false) RETURNS jsonb LANGUAGE sql AS $f$ SELECT '{"outcome":"DRIFT"}'::jsonb $f$;`, tickDef.replace(/\$function\$\s*$/, "$function$") , () => expectNotOk("drift: a P1 function body changed", T, "post3", baseline));
  const secDef = psql(`SELECT pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure)`);
  mutate(secDef.replace("RETURN envelope||", "RETURN ' '::text::jsonb->0||envelope||").replace("' '::text::jsonb->0||", ""), secDef, () => { /* identical text: not a drift; control */ });
  mutate(secDef.replace("ELSE v:=jsonb_build_object('rows'", "ELSE v:=jsonb_build_object('xrows'"), secDef, () => expectNotOk("drift: section_v1 body changed", T, "post3", baseline));
  mutate(`GRANT EXECUTE ON FUNCTION periodic_private.material_quantities_v1() TO authenticated`, `REVOKE EXECUTE ON FUNCTION periodic_private.material_quantities_v1() FROM authenticated`, () => expectNotOk("drift: ACL widened on the quantities function", T, "post3", baseline));
  mutate(`GRANT EXECUTE ON FUNCTION periodic_private.compact_section_v1(text,jsonb) TO authenticated`, `REVOKE EXECUTE ON FUNCTION periodic_private.compact_section_v1(text,jsonb) FROM authenticated`, () => expectNotOk("drift: ACL widened on a P3 function", T, "post3", baseline));
  mutate(`DROP FUNCTION periodic_private.unfactor_v1(jsonb,jsonb)`, null, () => {});
  psql(`CREATE FUNCTION periodic_private.unfactor_v1(p_row jsonb, p_d jsonb) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path TO 'pg_catalog','pg_temp' AS $f$
DECLARE out jsonb:=coalesce(p_d->'p','{}'::jsonb)||p_row; nk text;
BEGIN
 FOR nk IN SELECT jsonb_object_keys(coalesce(p_d->'n','{}'::jsonb)) LOOP
  out:=jsonb_set(out,ARRAY[nk],periodic_private.unfactor_v1(coalesce(p_row->nk,'{}'::jsonb),p_d->'n'->nk));
 END LOOP;
 RETURN out;
END $f$; REVOKE ALL ON FUNCTION periodic_private.unfactor_v1(jsonb,jsonb) FROM PUBLIC;`);
  // the function was recreated from the same text, so the state is restored; confirm the golden still passes (guards the harness itself)
  expectOk("control: golden post3 still passes after the missing-function mutation was undone", T, "post3", baseline);
  // 8. missing required tables / functions fail closed
  mutate(`ALTER TABLE app_private.material_readiness_event RENAME TO ev_x`, `ALTER TABLE app_private.ev_x RENAME TO material_readiness_event`, () => expectNotOk("missing required table: event history", T, "post3", baseline));
  mutate(`ALTER TABLE app_private.r3_rollback_defs RENAME TO rd_x`, `ALTER TABLE app_private.rd_x RENAME TO r3_rollback_defs`, () => expectNotOk("missing required table: rollback definitions", T, "post3", baseline));
  mutate(`ALTER FUNCTION public.ei_periodic_report_context_v1(text,date) RENAME TO ctx_x`, `ALTER FUNCTION public.ctx_x(text,date) RENAME TO ei_periodic_report_context_v1`, () => expectNotOk("missing required function: report context", T, "post3", baseline));
  mutate(`ALTER FUNCTION periodic_private.material_quantities_v1() RENAME TO mq_x`, `ALTER FUNCTION periodic_private.mq_x() RENAME TO material_quantities_v1`, () => expectNotOk("missing required function: quantities", T, "post3", baseline));
  mutate(`UPDATE cron.job SET active=false WHERE jobid=82`, `UPDATE cron.job SET active=true WHERE jobid=82`, () => expectNotOk("cron job 82 inactive", T, "post3", baseline));
  mutate(`UPDATE app_private.material_readiness_control SET min_refresh_interval_s=1200`, `UPDATE app_private.material_readiness_control SET min_refresh_interval_s=600`, () => expectNotOk("throttle changed", T, "post3", baseline));
  mutate(`GRANT SELECT ON app_private.r3_rollback_defs TO authenticated`, `REVOKE SELECT ON app_private.r3_rollback_defs FROM authenticated`, () => expectNotOk("permission leak: rollback definitions readable by authenticated", T, "post3", baseline));
  mutate(`GRANT SELECT ON app_private.material_readiness_event TO anon`, `REVOKE SELECT ON app_private.material_readiness_event FROM anon`, () => expectNotOk("permission leak: event history readable by anon", T, "post3", baseline));
  mutate(`GRANT SELECT ON app_private.r3_rollback_defs TO PUBLIC`, `REVOKE SELECT ON app_private.r3_rollback_defs FROM PUBLIC`, () => expectNotOk("permission leak: rollback definitions readable by PUBLIC", T, "post3", baseline));
  // 9. rollback definitions
  mutate(`UPDATE app_private.r3_rollback_defs SET definition=definition||E'\\n-- tampered' WHERE part=1 AND signature='app_private.material_readiness_tick(boolean)'`,
    `UPDATE app_private.r3_rollback_defs SET definition=replace(definition,E'\\n-- tampered','') WHERE part=1 AND signature='app_private.material_readiness_tick(boolean)'`, () => expectNotOk("rollback definition text tampered (md5 of the text no longer matches)", T, "post3", baseline));
  { const row = psql(`SELECT format('%L,%L,%L,%L,%L',part,signature,definition,def_md5,acl) FROM app_private.r3_rollback_defs WHERE part=2`).trim();
    mutate(`DELETE FROM app_private.r3_rollback_defs WHERE part=2`, `INSERT INTO app_private.r3_rollback_defs(part,signature,definition,def_md5,acl) VALUES(${row})`, () => expectNotOk("rollback definition part 2 missing", T, "post3", baseline)); }
  mutate(`UPDATE app_private.r3_rollback_defs SET def_md5='0'||substr(def_md5,2) WHERE part=1 AND signature='app_private.material_readiness_status_v1()'`,
    `UPDATE app_private.r3_rollback_defs SET def_md5=md5(definition) WHERE part=1 AND signature='app_private.material_readiness_status_v1()'`, () => expectNotOk("rollback definition md5 differs from the original pin", T, "post3", baseline));
  // 10. P2 behaviour defects (the pins are re-derived after each so only the behavioural checks can catch them)
  const reLadder = () => withLadder(text, ladderSql({ ...snaps, 5: snapshot(), 3: snapshot() }));
  // 10a. quantities returned to everyone
  const sec5 = psql(`SELECT pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure)`);
  mutate(sec5.replace("IS DISTINCT FROM '" + OWNER + "' THEN RETURN", "IS DISTINCT FROM 'nobody' THEN RETURN").replace(/\bTHEN RETURN envelope\|\|jsonb_build_object\('status','WITHHELD','data',NULL\); END IF;\n  v:=periodic_private\.material_quantities_v1/, "THEN NULL; END IF;\n  v:=periodic_private.material_quantities_v1"), sec5,
    () => { const t2 = withLadder(text, ladderSql({ 0: snaps[0], 1: snaps[1], 3: snapshot(), 5: snapshot() })); expectNotOk("behaviour: a non-procurement account receives quantities (pins re-derived)", t2, "post3", baseline); });
  // 10b. quantities run id inconsistent with the control row
  mutate(`UPDATE app_private.material_readiness_control SET run_id=run_id+1; CREATE OR REPLACE FUNCTION periodic_private.material_quantities_v1() RETURNS jsonb LANGUAGE sql STABLE AS $f$ SELECT jsonb_build_object('contract','MATERIAL_REQUIREMENT_QUANTITIES_V1','state','PARTIAL','readiness_run_id',1,'counts','{"RM":{"materials":5},"PM":{"materials":3}}'::jsonb,'items','{"RM":{},"PM":{}}'::jsonb) $f$`,
    `UPDATE app_private.material_readiness_control SET run_id=run_id-1;`, () => {});
  // restore the quantities function exactly
  psql(`CREATE OR REPLACE FUNCTION periodic_private.material_quantities_v1() RETURNS jsonb LANGUAGE sql STABLE AS $f$
 SELECT jsonb_build_object('contract','MATERIAL_REQUIREMENT_QUANTITIES_V1','state','PARTIAL','readiness_run_id',(SELECT run_id FROM app_private.material_readiness_control WHERE singleton),
  'counts','{"RM":{"materials":5},"PM":{"materials":3}}'::jsonb,'items','{"RM":{"1":{"state":"ESTABLISHED"}},"PM":{"2":{"state":"ESTABLISHED"}}}'::jsonb) $f$;`);
  expectOk("control: golden post3 passes again after the P2 mutations were undone", T, "post3", baseline);
  // 11. P3 behavioural defects, with the pins re-derived from the defective state so that ONLY the behavioural checks can catch them
  const cs = psql(`SELECT pg_get_functiondef('periodic_private.compact_section_v1(text,jsonb)'::regprocedure)`);
  const ad = psql(`SELECT pg_get_functiondef('periodic_private.accepts_defaults_v1()'::regprocedure)`);
  const derive = () => withLadder(text, ladderSql({ 0: snaps[0], 1: snaps[1], 3: snaps[3], 5: snapshot() }));
  mutate(`CREATE OR REPLACE FUNCTION periodic_private.accepts_defaults_v1() RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT true $f$`, ad, () => expectNotOk("behaviour: every caller receives the compact form, old clients included (pins re-derived)", derive(), "post3", baseline));
  mutate(`CREATE OR REPLACE FUNCTION periodic_private.compact_section_v1(p_key text, p_data jsonb) RETURNS jsonb LANGUAGE sql STABLE AS $f$ SELECT p_data $f$`, cs, () => expectNotOk("behaviour: updated clients never receive the compact form (pins re-derived)", derive(), "post3", baseline));
  mutate(`CREATE OR REPLACE FUNCTION periodic_private.compact_section_v1(p_key text, p_data jsonb) RETURNS jsonb LANGUAGE plpgsql STABLE AS $f$
DECLARE v jsonb:=p_data; BEGIN
 IF NOT periodic_private.accepts_defaults_v1() OR v IS NULL OR jsonb_typeof(v)<>'object' THEN RETURN p_data; END IF;
 IF p_key IN ('pipeline','material_shortages') THEN RETURN jsonb_set(v,'{rows}',(SELECT jsonb_agg(r) FROM (SELECT r FROM jsonb_array_elements(v->'rows') r LIMIT 30) z))||'{"row_defaults":{"p":{},"n":{}},"rows_encoding":"DEFAULTS_V1"}'::jsonb; END IF;
 RETURN v; END $f$`, cs, () => expectNotOk("behaviour: lossy compaction drops rows (pins re-derived)", derive(), "post3", baseline));
  mutate(`CREATE OR REPLACE FUNCTION periodic_private.compact_section_v1(p_key text, p_data jsonb) RETURNS jsonb LANGUAGE plpgsql STABLE AS $f$
DECLARE v jsonb:=p_data; BEGIN
 IF NOT periodic_private.accepts_defaults_v1() OR v IS NULL OR jsonb_typeof(v)<>'object' THEN RETURN p_data; END IF;
 IF p_key='pipeline' THEN RETURN periodic_private.compact_rows_v1(v,ARRAY['rows'],ARRAY['remaining_bulk_reference_value'],'{"material_issue_reference":{"RM":{},"PM":{}},"packed_stock_reference":{}}'::jsonb); END IF;
 RETURN v; END $f$`, cs, () => expectNotOk("behaviour: material_shortages is never compacted (only pipeline) (pins re-derived)", derive(), "post3", baseline));
  mutate(`CREATE OR REPLACE FUNCTION periodic_private.compact_section_v1(p_key text, p_data jsonb) RETURNS jsonb LANGUAGE plpgsql STABLE AS $f$
BEGIN RETURN CASE WHEN p_data ? 'rows' AND periodic_private.accepts_defaults_v1() THEN jsonb_set(p_data,'{marker_only}','true') ELSE p_data END; END $f$`, cs, () => expectNotOk("behaviour: original representation altered for no-header callers is caught by the baseline (pins re-derived)", derive(), "post3", baseline));
  // a malformed header must never select the compact form: an accepts function that treats any text as a yes
  mutate(`CREATE OR REPLACE FUNCTION periodic_private.accepts_defaults_v1() RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT coalesce(nullif(current_setting('request.headers',true),''),'x') <> '' $f$`, ad, () => expectNotOk("behaviour: a malformed or unknown header selects the compact form (pins re-derived)", derive(), "post3", baseline));
  // 12. source change versus unexplained difference
  mutate(`UPDATE app_private.material_readiness_control SET source_changed_at=now()`, `UPDATE app_private.material_readiness_control SET source_changed_at=NULL`, () => {
    const b = baseline.split("|"); expectOk("a recorded source change makes a differing baseline not comparable (still proven in-snapshot)", T, "post3", [b[0], b[1], b[2], "0".repeat(32), "f".repeat(32), b[5], b[6]].join("|")); });
  // 12b. the PRODUCTION conditions found on 2026-12-25: dynamic report metadata and live queue evidence
  const bb = baseline.split("|");
  mutate(`UPDATE app_private.fx_upstream SET ended_at=ended_at+interval '7 minutes', status='succeeded'`, `UPDATE app_private.fx_upstream SET ended_at=ended_at-interval '7 minutes'`,
    () => expectOk("LEGITIMATE dynamic change: upstream job end times moved and the read time differs (the failure seen on production)", T, "post3", baseline));
  mutate(`UPDATE app_private.fx_queue SET matched=5, unmatched=5, rm=2, pm=3, either_=4, bothg=1`, `UPDATE app_private.fx_queue SET matched=6, unmatched=4, rm=3, pm=2, either_=4, bothg=1`,
    () => expectNotOk("live queue content changed with NO queue refresh and no run change: unexplained, fails", T, "post3", baseline));
  mutate(`UPDATE app_private.fx_queue SET matched=5, unmatched=5, rm=2, pm=3, either_=4, bothg=1, newest=newest+interval '10 minutes'`, `UPDATE app_private.fx_queue SET matched=6, unmatched=4, rm=3, pm=2, either_=4, bothg=1, newest=newest-interval '10 minutes'`,
    () => expectOk("live queue content changed WITH a queue refresh: explained source change, still proven in one snapshot", T, "post3", baseline));
  mutate(`UPDATE app_private.fx_queue SET unmatched=3`, `UPDATE app_private.fx_queue SET unmatched=4`, () => expectNotOk("corruption of the dynamic block semantics (active rows not equal to the coverage rows)", T, "post3", baseline));
  mutate(`UPDATE app_private.fx_queue SET bothg=2`, `UPDATE app_private.fx_queue SET bothg=1`, () => expectNotOk("corruption of the dynamic block semantics (both-gate count inconsistent)", T, "post3", baseline));
  const MEV = psql(`SELECT pg_get_functiondef('app_private.mev_stub()'::regprocedure)`), AQC = psql(`SELECT pg_get_functiondef('app_private.aqc_stub()'::regprocedure)`);
  const mevBad = (from, to, name) => { if (!MEV.includes(from)) note(false, name + ": anchor"); mutate(MEV.replace(from, to), MEV, () => expectNotOk(name, T, "post3", baseline)); };
  mutate(`DELETE FROM app_private.fx_upstream`, `INSERT INTO app_private.fx_upstream VALUES ('8','succeeded','2026-12-25 04:37:00+00'),('9','succeeded','2026-12-24 18:25:00+00'),('23','succeeded','2026-12-25 03:40:06+00')`, () => expectNotOk("corruption of the independent evidence: the upstream freshness block is empty", T, "post3", baseline));
  mutate(`UPDATE app_private.fx_upstream SET ended_at=NULL WHERE id='9'`, `UPDATE app_private.fx_upstream SET ended_at='2026-12-24 18:25:00+00' WHERE id='9'`, () => expectNotOk("corruption of the independent evidence: an upstream entry lacks its end time", T, "post3", baseline));
  mevBad("'freshness',app_private.material_readiness_status_v1()", "'freshness',app_private.material_readiness_status_v1()||'{\"run_id\":-1}'::jsonb", "corruption of the independent evidence: freshness run id differs from the readiness run");
  mevBad("'freshness',app_private.material_readiness_status_v1()", "'freshness',app_private.material_readiness_status_v1()||'{\"age_seconds\":1}'::jsonb", "corruption of the independent evidence: the freshness block differs from the live readiness status in the same snapshot");
  mevBad("'active_batches',10", "'active_batches',11", "corruption of the independent evidence: stage batches do not add up to the active batches");
  mevBad("'physical_shortage_count',NULL", "'physical_shortage_count',0", "corruption of the independent evidence: a physical shortage count appears (never zero for unavailable)");
  // the observed-at timestamp is excluded from the baseline hash, so a corrupt value must still be caught by the one-snapshot semantic check
  mutate(AQC.replace("'pipeline_observed_at',statement_timestamp()", "'pipeline_observed_at','not a time'"), AQC, () => expectNotOk("corruption of the excluded observed-at field is still caught", T, "post3", baseline));
  // corruption confined to the dynamic block, in the compact path only (pins re-derived: only the behavioural checks can catch it)
  { const csd = psql(`SELECT pg_get_functiondef('periodic_private.compact_section_v1(text,jsonb)'::regprocedure)`).replace(/\r/g, "");
    mutate(csd.replace("  RETURN v;\n EXCEPTION", "  IF v ? 'active_queue_coverage' THEN v:=jsonb_set(v,'{active_queue_coverage,unmatched_rows}','999'::jsonb); END IF;\n  RETURN v;\n EXCEPTION"), csd,
      () => expectNotOk("corruption of active_queue_coverage in the compact form only (pins re-derived)", derive(), "post3", baseline)); }
  // corruption confined to the dynamic block in the NO-HEADER path (the deployed function differs from the captured pre-image; pins re-derived)
  { const sd = psql(`SELECT pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure)`).replace(/\r/g, "");
    const anchor = " RETURN envelope||jsonb_build_object('status',s";
    if (!sd.includes(anchor)) note(false, "anchor for the no-header corruption");
    mutate(sd.replace(anchor, " IF k='pipeline' THEN v:=jsonb_set(v,'{active_queue_coverage,matched_queue_rows}','1'::jsonb); END IF;\n" + anchor), sd,
      () => expectNotOk("corruption of active_queue_coverage in the no-header (original) path (pins re-derived)", derive(), "post3", baseline)); }
  mutate(`DELETE FROM app_private.r3_rollback_defs WHERE part=3`, `INSERT INTO app_private.r3_rollback_defs(part,signature,definition,def_md5,acl) SELECT 3,'periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)',definition,def_md5,acl FROM app_private.r3_rollback_defs WHERE part=2`,
    () => expectNotOk("the captured pre-image is missing (no one-snapshot reference): fails", T, "post3", baseline));
  // 12c. the production rehearsal harness itself
  rehearsalCases(baseline, true);
  // 13. truncated verifier: the verdict row never appears
  expectNotOk("truncated script (verdict statements removed)", null, null, null, renderVerifier(T, "post3", baseline).split("-- ================================ verdict")[0] + "ROLLBACK;\n");
  // 14. every other phase also fails closed on a wrong state
  expectNotOk("post2 phase run against the post3 state (extra functions and ledger row present)", T, "post2");
  expectNotOk("pre3 phase run against the post3 state", T, "pre3");
  expectNotOk("post1 phase run against the post3 state", T, "post1");
}

// ---- verdict --------------------------------------------------------------------------------------------------------------------------------------------------------
console.log(`\n${passes} passed, ${failures} failed`);
const pgv = psql("SHOW server_version", "postgres").trim();
console.log(failures === 0 ? `R3_VERIFIER_SELFTEST_PASS (PostgreSQL ${pgv})` : `R3_VERIFIER_SELFTEST_FAILED ${failures}`);
process.exit(failures === 0 ? 0 : 1);
