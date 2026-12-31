// Sales by district, measured and checked on an isolated PostgreSQL with synthetic sales at production-like volume (about 780,000 sales facts, 240 districts).  Never a linked database.
// The readers under test are the repository's own definitions of public.ei_sales_territory (month-state reader and exact reader); the helper is taken from the migration itself.
// Usage: EI_SALES_BENCHMARK=1 node scripts/periodic-reporting/management-indicators-sales-cost.mjs   (about 75 seconds; needs PostgreSQL 16 or 17 binaries)
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { spawnSync } from "node:child_process"; import { fileURLToPath, pathToFileURL } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."), at = path.join(root, "supabase/tests/mis_g7/ei_r8_sales_performance_pg.test.mjs");
const base = fs.readFileSync(at, "utf8").replace(/\r\n/g, "\n"), cut = base.indexOf("\ntest('attribution reconciles");
const mig = fs.readFileSync(path.join(root, "supabase/migrations/20261231090000_periodic_management_indicators.sql"), "utf8").replace(/\r\n/g, "\n");
const helper = mig.slice(mig.indexOf("CREATE FUNCTION periodic_private.sales_districts_v1"), mig.indexOf("REVOKE ALL ON FUNCTION periodic_private.sales_districts_v1"));
if (cut < 0 || !helper) throw new Error("anchors");
const body = `
test('districts: exact and within the cost limit', async () => {
  query(correction); query(read('./sales_performance/volume.sql'));
  query(\`INSERT INTO public.ei_debtor_district SELECT i,1+i%2,true,'Synthetic District '||i FROM generate_series(3,240) i;
    UPDATE app_private.ei_debtor_classification_effective SET district_id=1+debtor_id%240 WHERE debtor_id>=100\`);
  query(stage); backfill(60); query('ANALYZE app_private.ei_sales_fact; ANALYZE app_private.ei_sales_label'); query(monthStage);
  query('GRANT SELECT ON app_private.ei_sales_sku_keys, app_private.ei_sales_godown_keys, app_private.ei_sales_scope_periods TO authenticated,service_role');
  monthBackfill(); query('ANALYZE app_private.ei_sales_month_cell; ANALYZE app_private.ei_sales_month_party');
  installLiveOracle(); query(monthActivate); query(monthHistory); query(currentDispatcher);
  query('CREATE SCHEMA periodic_private; GRANT USAGE ON SCHEMA periodic_private TO authenticated;\\n' + ${JSON.stringify(helper)});
  assert.equal(query("select md5(prosrc) from pg_proc where oid='app_private.ei_sales_territory_fast'::regproc"), '034c52c551a68b861cc0f999e53b9470', 'the production month-state reader');
  assert.equal(query("select md5(prosrc) from pg_proc where oid='app_private.ei_sales_territory_legacy'::regproc"), '866d4d7ad11d5d76ae0a1312c153216c', 'the production exact reader');
  const session = "SET work_mem='3500kB'; SET temp_file_limit='512MB'; SET jit=off; SET random_page_cost=1.1; SET effective_cache_size='768MB'; SET max_parallel_workers_per_gather=1;" + authenticated.replace("'8s'", "'60s'");
  const med = (v) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
  for (const [kind, f, t] of [['daily', '2026-11-19', '2026-11-19'], ['weekly', '2026-11-13', '2026-11-19'], ['monthly', '2026-11-01', '2026-11-30']]) {
    const args = "p_from=>date '" + f + "',p_to=>date '" + t + "',p_period=>'custom',p_limit=>200", run = async (sql) => { const ms = []; let out; for (let i = 0; i < 5; i++) { const r = await pg.psqlAsync(db, session + sql); assert.equal(r.status, 0, r.err); ms.push(r.ms); out = r.out; } return [med(ms), JSON.parse(out)]; };
    const [empty] = await run("SELECT '1'::jsonb"), [region] = await run(sales(args + ",p_group=>'region',p_export=>true")), [added, d] = await run("SELECT periodic_private.sales_districts_v1(date '" + f + "',date '" + t + "')"), [, exact] = await run(sales(args + ",p_group=>'district',p_export=>true"));
    const mapped = exact.rows.filter((r) => r.key !== null && r.current?.sales_value != null), without = exact.rows.filter((r) => r.key === null).reduce((a, r) => a + (r.current?.sales_value ?? 0), 0), sum = (rs) => rs.reduce((a, r) => a + r.current.sales_value, 0);
    assert.deepEqual(d.rows.map((r) => [r.key, r.label, r.sales_value]), mapped.slice(0, 10).map((r) => [r.key, r.label, r.current.sales_value]), kind + ': the same districts, order and values as the exact reader');
    const scope = exact.periods.find((p) => p.key === 'CURRENT').scope.sales_value; assert.equal(d.scope_value, scope);
    if (d.complete) { assert.ok(Math.abs(d.without_district_value - without) < 0.005); assert.equal(d.districts, mapped.length); assert.ok(Math.abs(sum(mapped) + without - scope) < 0.01, 'reconciles to the period sales'); } else assert.equal(d.without_district_value, null);
    console.log('SALES_DISTRICTS_COST', kind, JSON.stringify({ region_section_read_ms: region - empty, added_by_districts_ms: added - empty, districts: d.districts, complete: d.complete }));
    assert.ok(added - empty < 1000, kind + ': the added read stays under one second');
  }
  console.log('SALES_DISTRICTS_PASS');
});
`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ei-districts-")), file = path.join(dir, "run.test.mjs");
fs.writeFileSync(file, base.slice(0, cut).replaceAll("import.meta.url", JSON.stringify(pathToFileURL(at).href)).replace("'./pg_harness.mjs'", JSON.stringify(pathToFileURL(path.join(path.dirname(at), "pg_harness.mjs")).href)) + body);
const r = spawnSync(process.execPath, ["--test", "--test-reporter=tap", file], { encoding: "utf8", env: { ...process.env, EI_SALES_BENCHMARK: "1" }, maxBuffer: 1 << 26 });
fs.rmSync(dir, { recursive: true, force: true });
console.log(r.stdout.split("\n").filter((l) => /SALES_DISTRICTS|^not ok|error:|failureType|Error|PostgreSQL|^# (pass|fail)/.test(l)).join("\n")); process.exit(r.status ?? 1);
