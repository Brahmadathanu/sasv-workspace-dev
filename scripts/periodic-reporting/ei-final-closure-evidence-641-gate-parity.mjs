#!/usr/bin/env node
// Parity of periodic_private.peq_gate_state_v1 (the management report) with the production queue client's gate reading, over every combination.
// Needs psql and a disposable local PostgreSQL (PGHOST/PGPORT/PGUSER). It creates a new, uniquely named database and leaves it there.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { applyEvidenceContract, rmGateState, pmGateState } from "../../public/shared/js/peq-gate-state.js";

const host = process.env.PGHOST || "/var/run/postgresql";
if (!(host.startsWith("/") || ["localhost", "127.0.0.1", "::1"].includes(host))) throw new Error(`REFUSED: non-local PGHOST ${host}`);
const migration = readFileSync(new URL("../../supabase/migrations/20261222190036_ei_final_closure_evidence_correction_641.sql", import.meta.url), "utf8");
const fn = /CREATE FUNCTION periodic_private\.peq_gate_state_v1[\s\S]*?END \$f\$;/.exec(migration)[0];
const db = `ei_final_closure_fixture_parity_${Date.now()}`;
const psql = (database, sql) => execFileSync("psql", ["-X", "-d", database, "-v", "ON_ERROR_STOP=1", "-qAt"], { input: sql, encoding: "utf8", maxBuffer: 1 << 28 });

const rows = [];
const bools = [true, false, null];
for (const stage of ["WIP", "NOT_INITIATED", "MIXED", "FG_BULK", "BOTTLED", null]) {
  // legacy shape (no contract)
  for (const rg of [null, "RM_OK", "RM_BLOCKED", "RM_RECEIVING", "RM_EVIDENCE_REVIEW", "rm_blocked", "OTHER"])
    for (const ok of bools) rows.push({ primary_state: stage, rm_gate_status: rg, is_rm_ok_for_stage: ok, pm_gate_status: "PM_OK", is_pm_blocked: false });
  for (const pg of [null, "PM_OK", "OK", "PM_BLOCKED", "PM_EVIDENCE_REVIEW", "OTHER"])
    for (const bl of bools) rows.push({ primary_state: stage, rm_gate_status: "RM_OK", is_rm_ok_for_stage: true, pm_gate_status: pg, is_pm_blocked: bl });
  // evidence contract
  for (const re of ["BLOCKED", "REVIEW", "RECEIVING", "CLEAR", "NA", null, "BAD"])
    for (const pe of ["BLOCKED", "REVIEW", "CLEAR", null])
      for (const lane of [1, 2, 3, null])
        rows.push({ primary_state: stage, rm_gate_status: "RM_BLOCKED", is_rm_ok_for_stage: false, pm_gate_status: "PM_BLOCKED", is_pm_blocked: true,
          evidence_contract: "GATE_EVIDENCE_V1", rm_evidence_state: re, pm_evidence_state: pe, evidence_lane: lane, queue_lane: 1 });
}

psql("postgres", `CREATE DATABASE ${db};`);
const out = psql(db, `CREATE SCHEMA periodic_private;\n${fn}\nSELECT periodic_private.peq_gate_state_v1(j) FROM jsonb_array_elements($j$${JSON.stringify(rows)}$j$::jsonb) WITH ORDINALITY t(j,i) ORDER BY i;`)
  .trim().split("\n").map((l) => JSON.parse(l));
if (out.length !== rows.length) throw new Error(`row count ${out.length} != ${rows.length}`);
const bad = [];
rows.forEach((row, i) => {
  const eff = applyEvidenceContract(row), want = { rm: rmGateState(eff), pm: pmGateState(eff) };
  if (out[i].rm_gate_state !== want.rm || out[i].pm_gate_state !== want.pm) bad.push({ row, sql: out[i], js: want });
});
if (bad.length) { console.error(JSON.stringify(bad.slice(0, 5), null, 1)); throw new Error(`${bad.length} of ${rows.length} combinations differ`); }
console.log(`EI_EVIDENCE_641_GATE_PARITY_PASS combinations=${rows.length}`);
