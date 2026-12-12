// Static regression for the C1 corrective package: neutral unavailable-MOS policy, fingerprint v2 contract, integrity rules, manifest/guard parity.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { REVIEWED_INVENTORY_CANONICAL_MIGRATION_PINS as PINS } from "./lib/pec-protected-path-guard.mjs";

const read = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
let n = 0; const ok = (name, fn) => { fn(); console.log("PASS:", name); n++; };
const M = "supabase/migrations/";
const prio = read(`${M}20261208111900_inv_indent_priority_neutral_unavailable_mos.sql`);
const fp = read(`${M}20261208111825_inv_scope_fingerprint_dependency_specific.sql`);
const alerts = read(`${M}20261208111917_inv_integrity_alert_rules.sql`);

ok("neutral MOS: unavailable demand or stock scores exactly 50 in view and generation function", () => {
  assert.match(prio, /\) THEN 50'/); assert.match(prio, /WHEN \(mos\.mos_months IS NULL\) THEN 50/);
  assert.ok(prio.includes("then 50\\n           when x.mos_months<=0.5 then 100"));
  assert.doesNotMatch(prio.split("do $$")[1], /then 70\b[^']*'\)/, "no 70 in replacement text");
});
ok("neutral MOS: missing stock record is never read as zero stock (rule keys on missing_stock_record)", () => {
  assert.match(prio, /COALESCE\(mos\.missing_stock_record, true\)/); assert.match(prio, /coalesce\(x\.missing_stock_record,true\)/);
});
ok("neutral MOS: mos_status exposes AVAILABLE / UNAVAILABLE_DEMAND / UNAVAILABLE_STOCK; replacements assert their anchors", () => {
  for (const s of ["AVAILABLE", "UNAVAILABLE_DEMAND", "UNAVAILABLE_STOCK"]) assert.ok(prio.includes(s), s);
  assert.equal((prio.match(/raise exception '[^']*anchor/g) || []).length, 4);
});
ok("neutral MOS: only the priority view and generation function are rewritten", () => {
  assert.deepEqual([...prio.matchAll(/create or replace view ([\w.]+)/g)].map((m) => m[1]), ["public.v_proc_indent_priority_system"]);
  assert.ok(!/inv_consumption_rate|jit_mrp|mrp_/i.test(prio.replace(/--.*$/gm, "")), "no planner or rate objects touched");
});
ok("client: unavailable MOS renders neutral, not zero or danger; flags treat null as non-risk", () => {
  const js = read("public/shared/js/procurement-execution-console.js");
  const display = read("public/shared/js/operational-stock.js");
  assert.match(js, /setPillVariant\(qs\("detailMos"\), "pill-neutral"\)/);
  assert.match(display, /mosText: available \? mosFormat\.format\(months\) : "unavailable"/);
  assert.match(js, /row\.mos_months \?\? 999/);
});
ok("fingerprint v2: dependency-specific, versioned, v1 preserved, audited, parity-checked", () => {
  for (const s of ["inv_movement_scope_master_hash_v1", "fingerprint_version", "inv_movement_demand_scope_fingerprint_audit", "v2 fingerprint parity failed", "UNRELATED_ITEMS_CREATED_AFTER_REVIEW", "LEFT_STALE_RELEVANT_ITEM_CREATED_AFTER_REVIEW"]) assert.ok(fp.includes(s), s);
  assert.ok(!/\b(update|delete)\b[^;]*public\.inv_movement_line\b/i.test(fp), "no quantity line is touched");
});
ok("integrity rules: six rules, service-role only, recorded through cron 75", () => {
  for (const r of ["UNRECOVERED_EXTRACTION_FAILURE", "MISSING_REPORTING_COVERAGE", "STALE_DEMAND_DISPOSITIONS", "OVERDUE_PROJECTION_PUBLICATION", "PROJECTION_REFRESH_FAILED", "REPORTING_FRESHNESS_FAILURE"]) assert.ok(alerts.includes(`'${r}'`), r);
  assert.match(alerts, /revoke all on public\.v_inv_integrity_exceptions from public, anon, authenticated/);
  assert.match(alerts, /cron\.alter_job\(75/);
});
ok("pins: 64 migrations, manifest equals guard, versions equal registered filenames", () => {
  const man = JSON.parse(fs.readFileSync("docs/inventory-consumption-integrity/prepared/PEC_GUARD_MIGRATION_PIN_MANIFEST.json", "utf8"));
  assert.equal(man.count, 64); assert.equal(Object.keys(PINS).length, 64);
  for (const [f, h] of Object.entries(man.pins)) {
    assert.equal(PINS[f].sha256, h, f);
    assert.equal(createHash("sha256").update(read(f)).digest("hex"), h, `content ${f}`);
  }
});
console.log(`inv-c1-corrective-package: ${n}/${n} PASS`);
