const { PGlite } = await import(process.env.SASV_TEST_PGLITE_MODULE || '@electric-sql/pglite');
import { readFileSync } from 'node:fs';
const db = new PGlite();
const file = p => readFileSync(p,'utf8');
const base = file('scripts/pec-jit-route-pg-fixture.sql');
const dates = (await db.query(`SELECT (date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date)::text m0,
 (date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')+interval '1 month')::date::text m1,
 (date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')+interval '2 month')::date::text m2,
 (date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')+interval '3 month')::date::text m3,
 (now() AT TIME ZONE 'Asia/Kolkata')::date::text today`)).rows[0];
let sql = base.split('-- Baseline:')[0]
 .replace(/^\\set.*$/m,'')
 .replace(/SELECT \(date_trunc\('month'[\s\S]*?\\gset/,'')
 .replace(/:'(\w+)'/g,(_,k)=>"'"+dates[k]+"'")
 .replace(/^\\!.*$/m,'')
 .replace(/^\\i (.*)$/gm,(_,p)=>p.startsWith('/tmp/')
   ? file('supabase/migrations/20261112114000_pec_uom_and_internal_pr_guard.sql')
     .split('-- create_pr_from_mrp_plan_pec_internal')[1].split('-- proc_pr_rebuild_from_mrp_pec_internal')[0].replace(/^[^\n]*/,'')
   : file(p));
for (const pathname of [
 'supabase/migrations/20261122163830_pec_jit_mrp_route_plan_and_generator.sql',
 'supabase/migrations/20261122174517_pec_jit_plan_indent_balance_once_timeout_fix.sql',

]) sql+='\n'+file(pathname);
const delta = file('supabase/migrations/20261112133000_pec_manual_pr_internal_item_guards.sql');
sql+='\n'+delta.slice(delta.indexOf('CREATE OR REPLACE FUNCTION public.proc_pr_set_manual_delta_pec_internal'),delta.lastIndexOf('COMMIT;'));
if (process.env.SASV_TEST_LIVE_CATALOG) {
  // Replay only the approved read-only catalog export into this disposable database.
  for (const name of ['create_pr_from_mrp_plan_pec_internal', 'proc_pr_set_manual_delta_pec_internal', 'proc_pec_jit_mrp_plan']) {
    sql+='\n'+file(process.env.SASV_TEST_LIVE_CATALOG+'/'+name+'.sql').trimEnd()+';\n';
  }
}
const [setup, checks] = file('docs/inventory-consumption-integrity/prepared/SASV_JIT_CANONICAL_ISOLATED_TEST.sql').split('do $test$');
sql+='\n'+setup+'\n'+file('docs/inventory-consumption-integrity/prepared/SASV_JIT_CANONICAL_ISOLATED.sql')+'\ndo $test$'+checks;
sql+='\n'+file('docs/inventory-consumption-integrity/prepared/SASV_S4_CCF_CANONICAL_ISOLATED.sql');
sql+='\n'+file('docs/inventory-consumption-integrity/prepared/SASV_S4_CCF_CANONICAL_ISOLATED_TEST.sql');
sql+='\n'+file('docs/inventory-consumption-integrity/prepared/SASV_S5_CANONICAL_ISOLATED.sql');
sql+='\n'+file('docs/inventory-consumption-integrity/prepared/SASV_S5_CANONICAL_ISOLATED_TEST.sql');
try {
 const version = (await db.query('show server_version')).rows[0].server_version;
 await db.exec(sql);
 process.stdout.write('PostgreSQL '+version+' disposable fixture\n');
 process.stdout.write('Isolated canonical JIT, S4, CCF and S5 plan and writer assertions passed\n');
} catch (e) { console.error(e.message,e.where); process.exitCode=1; }
finally { await db.close(); }
