// Isolated test for supabase/migrations/20261209142000_inv_structure_completeness_journal_admission.sql (PGlite, disposable).
// Run: SASV_TEST_PGLITE_MODULE=file:///.../pglite/dist/index.js node docs/inventory-consumption-integrity/prepared/sasv-structure-journal-admission.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const { PGlite } = await import(process.env.SASV_TEST_PGLITE_MODULE || '@electric-sql/pglite');
const db = new PGlite();
const here = new URL('.', import.meta.url);
const g1 = readFileSync(new URL('../../../supabase/migrations/20261209140000_inv_stock_posting_admission.sql', here), 'utf8');
const g4 = readFileSync(new URL('../../../supabase/migrations/20261209142000_inv_structure_completeness_journal_admission.sql', here), 'utf8');

await db.exec(`
create role service_role; create role anon; create role authenticated;
create schema app_private;
create table inv_stock_item(id bigint primary key, name text);
create table inv_item_class(stock_item_id bigint primary key, subcategory_code text);
create view v_inv_stock_item_with_class as select * from inv_item_class;
create table inv_movement_line(
  id bigserial primary key, company text, voucher_guid text, line_key text, voucher_date date,
  voucher_type text, voucher_shape text, direction text, tally_item_name text, inv_stock_item_id bigint,
  godown text, uom_norm_id bigint, norm_status text, qty_norm_signed numeric, movement_class text,
  in_stock_equation boolean, classification_status text, parse_flags text[] default '{}');
create table wr_state(company text, voucher_guid text, line_key text, physical_line_qty numeric,
  financial_purchase_qty numeric, source_financial_amount numeric, reconciliation_status text);
create view v_inv_warehouse_receipt_invoice_line_state as select * from wr_state;
create table ret_proj(id bigint, return_status text, physical_return_qty numeric);
create view v_inv_movement_return_projection as select * from ret_proj;
create table wr_group(company text, inv_stock_item_id bigint, correction_effective_date date, id bigint,
  uom_id bigint, physical_correction_qty numeric, reconciliation_status text);
create view v_inv_warehouse_receipt_invoice_group_state as select * from wr_group;
create table inv_movement_receipt(company text, vreg_date date, action text, outcome text, created_at timestamptz default now(),
  parser_version text, vouchers_with_inventory int);
create function app_private.inv_integrity_exceptions() returns table(rule text, severity text, detail jsonb)
  language plpgsql as $$ begin return; end $$;
`);
await db.exec(g1);
await db.exec(`
insert into inv_stock_item values (1,'Fire Wood'),(2,'Other');
insert into inv_item_class values (1,'rm_direct'),(2,'rm_direct');
insert into inv_movement_line (company,voucher_guid,line_key,voucher_date,voucher_type,voucher_shape,direction,tally_item_name,
  inv_stock_item_id,uom_norm_id,norm_status,qty_norm_signed,movement_class,in_stock_equation,classification_status,parse_flags) values
 ('C','j1','1','2026-06-08','Journal','IN_ONLY','IN','fw',1,9,'OK',10000,'unclassified',false,'UNCLASSIFIED','{LEDGER_ALLOCATION_STOCK}'),  -- admitted
 ('C','j2','1','2026-06-08','Journal','BOTH','IN','fw',1,9,'OK',19610,'unclassified',false,'UNCLASSIFIED','{LEDGER_ALLOCATION_STOCK}'),   -- admitted
 ('C','j2','2','2026-06-08','Journal','BOTH','OUT','fw',1,9,'OK',-190,'unclassified',false,'UNCLASSIFIED','{LEDGER_ALLOCATION_STOCK}'),   -- admitted (net correction)
 ('C','j3','1','2026-06-08','Journal','OUT_ONLY','OUT','fw',1,9,'OK',-50,'unclassified',false,'UNCLASSIFIED','{LEDGER_ALLOCATION_STOCK}'), -- lone OUT stays held
 ('C','j4','1','2026-06-08','Journal','IN_ONLY','IN','fw',1,9,'OK',70,'unclassified',false,'UNCLASSIFIED','{}'),                             -- no ledger-allocation structure: held
 ('C','j5','1','2026-06-08','Journal','IN_ONLY','IN','fw',null,9,'ITEM_UNMAPPED',null,'unclassified',false,'UNCLASSIFIED','{LEDGER_ALLOCATION_STOCK}'), -- unmapped: held
 ('C','j6','1','2026-06-08','Journal','IN_ONLY','IN','fw',1,9,'UOM_REVIEW',5,'unclassified',false,'UNCLASSIFIED','{LEDGER_ALLOCATION_STOCK}'),    -- unresolved unit: held
 ('C','j7','1','2026-06-08','Journal','IN_ONLY','IN','fw',1,9,'OK',-5,'unclassified',false,'UNCLASSIFIED','{LEDGER_ALLOCATION_STOCK}'),       -- sign conflict: held
 ('C','c1','1','2026-06-08','Credit Purchase','IN_ONLY','IN','fw',1,9,'OK',900,'purchase',true,'CLASSIFIED','{}'),                          -- classified path untouched
 ('C','r1','1','2026-06-08','Stock Journal : RMS','IN_ONLY','IN','fw',1,9,'OK',7,'unclassified',false,'UNCLASSIFIED','{}');               -- G1 policy still works
`);
const snap = async () => (await db.query(`select voucher_guid g, line_key k, physical_qty::text q, stock_status s, physical_withheld w
  from v_inv_movement_stock_posting where voucher_guid is not null order by voucher_guid, line_key`)).rows
  .reduce((m, r) => (m[r.g + '.' + r.k] = r, m), {});
const colsq = async () => (await db.query(`select column_name,data_type from information_schema.columns where table_name='v_inv_movement_stock_posting' order by ordinal_position`)).rows;
const before = await snap(); const colsBefore = await colsq();
const n0 = (await db.query(`select count(*)::int n from v_inv_movement_stock_posting`)).rows[0].n;
await db.exec(g4);
const after = await snap();
assert.deepEqual(await colsq(), colsBefore, '13-column contract unchanged');
assert.equal((await db.query(`select count(*)::int n from v_inv_movement_stock_posting`)).rows[0].n, n0, 'no duplicate rows');
for (const [k, q] of [['j1.1','10000'],['j2.1','19610'],['j2.2','-190']]) {
  assert.equal(after[k].q, q); assert.equal(after[k].s, 'STOCK_POSTED_JOURNAL_BOOK'); assert.equal(after[k].w, false);
}
for (const k of ['j3.1','j4.1','j5.1','j6.1','j7.1','c1.1','r1.1']) assert.deepEqual(after[k], before[k], k + ' must not change');
assert.equal(after['r1.1'].s, 'STOCK_POSTED_CONSUMPTION_HOLD'); assert.equal(after['c1.1'].s, 'CLASSIFIED');
assert.equal(Object.keys(after).filter(k => JSON.stringify(after[k]) !== JSON.stringify(before[k])).length, 3, 'exactly the three Journal lines change');
// demand layer: no sign, class or equation flag was written
assert.equal((await db.query(`select count(*)::int n from inv_movement_line where voucher_type='Journal' and (movement_class<>'unclassified' or in_stock_equation)`)).rows[0].n, 0);
// idempotent re-apply and switch-off
await db.exec(g4);
assert.deepEqual(await snap(), after);
await db.exec(`update inv_stock_posting_admission_policy set active=false where policy_code like 'JOURNAL_LEDGER_STOCK_%'`);
assert.deepEqual(await snap(), before);
await db.exec(`update inv_stock_posting_admission_policy set active=true where policy_code like 'JOURNAL_LEDGER_STOCK_%'`);

// ---- structure RPC ----
const rpc = (s) => db.query(`select public.record_inv_movement_structure('C','2026-06-08','r1','inv-movement-v1.2',$1::jsonb) r`, [JSON.stringify(s)]);
await rpc({inventory_bearing_vouchers:3,supported_allocations:3,duplicate_representations:1,unsupported_allocations:2,unsupported_vouchers:1,
  exceptions:[{voucher_guid:'g9',voucher_type:'Credit Purchase',voucher_number:'9',ancestry:'ALLLEDGERENTRIES.LIST/INVENTORYALLOCATIONS.LIST',allocations:2}]});
assert.equal((await db.query(`select count(*)::int n from inv_movement_structure_exception`)).rows[0].n, 1);
await rpc({inventory_bearing_vouchers:3,supported_allocations:3,duplicate_representations:1,unsupported_allocations:2,unsupported_vouchers:1,
  exceptions:[{voucher_guid:'g9',voucher_type:'Credit Purchase',voucher_number:'9',ancestry:'ALLLEDGERENTRIES.LIST/INVENTORYALLOCATIONS.LIST',allocations:2}]});
assert.equal((await db.query(`select count(*)::int n from inv_movement_structure_exception`)).rows[0].n, 1, 'rerun is idempotent');
assert.equal((await db.query(`select count(*)::int n from inv_movement_structure_day`)).rows[0].n, 1);
await rpc({inventory_bearing_vouchers:3,supported_allocations:5,duplicate_representations:1,unsupported_allocations:0,unsupported_vouchers:0,exceptions:[]});
assert.equal((await db.query(`select count(*)::int n from inv_movement_structure_exception`)).rows[0].n, 0, 'a later clean run clears the exception');
await assert.rejects(db.query(`select public.record_inv_movement_structure(null,'2026-06-08','r','v',$1::jsonb)`, ['{}']), /required/);
assert.equal((await db.query(`select has_table_privilege('authenticated','inv_movement_structure_exception','select') a, has_function_privilege('authenticated','public.record_inv_movement_structure(text,date,text,text,jsonb)','execute') b, has_function_privilege('service_role','public.record_inv_movement_structure(text,date,text,text,jsonb)','execute') c`)).rows[0].a, false);
{ const r = (await db.query(`select has_function_privilege('authenticated','public.record_inv_movement_structure(text,date,text,text,jsonb)','execute') b, has_function_privilege('service_role','public.record_inv_movement_structure(text,date,text,text,jsonb)','execute') c`)).rows[0]; assert.equal(r.b, false); assert.equal(r.c, true); }

// ---- new integrity rules (queries extracted verbatim from the migration; the host function needs production objects) ----
const body = g4.match(/-- 7 unsupported inventory structure[\s\S]*?(?=end \$\$;)/)[0];
const queries = [...body.matchAll(/return query\s+([\s\S]*?);/g)].map(m => m[1]);
assert.equal(queries.length, 2);
await rpc({inventory_bearing_vouchers:1,supported_allocations:0,duplicate_representations:0,unsupported_allocations:2,unsupported_vouchers:1,
  exceptions:[{voucher_guid:'g9',voucher_type:'Credit Purchase',voucher_number:'9',ancestry:'ALLLEDGERENTRIES.LIST/INVENTORYALLOCATIONS.LIST',allocations:2}]});
{ const r = (await db.query(`select * from (${queries[0]}) t(rule,severity,detail)`)).rows; assert.equal(r.length, 1); assert.equal(r[0].rule, 'UNSUPPORTED_INVENTORY_STRUCTURE'); assert.equal(r[0].detail.allocations, 2); assert.equal(r[0].detail.company, 'C'); }
await db.exec(`insert into inv_movement_receipt values ('C','2026-06-09','upsert','SUCCESS',now(),'inv-movement-v1.2',4),
  ('C','2026-06-10','upsert','SUCCESS',now(),'inv-movement-v1.1',4), ('C','2026-06-11','upsert','SUCCESS',now(),'inv-movement-v1.2',0),
  ('C','2026-06-08','upsert','SUCCESS',now(),'inv-movement-v1.2',4)`);
{ const r = (await db.query(`select * from (${queries[1]}) t(rule,severity,detail)`)).rows; assert.equal(r.length, 1, 'only the v1.2 inventory-bearing day without a structure record'); assert.equal(String(r[0].detail.date).slice(0,10), '2026-06-09'); }
console.log('SASV structure completeness + Journal admission: all assertions passed');
await db.close();
