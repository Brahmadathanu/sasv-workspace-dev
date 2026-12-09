// Isolated test for supabase/migrations/20261209140000_inv_stock_posting_admission.sql (PGlite, disposable, no production access).
// Run: SASV_TEST_PGLITE_MODULE=file:///.../pglite/dist/index.js node docs/inventory-consumption-integrity/prepared/sasv-stock-posting-admission.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const { PGlite } = await import(process.env.SASV_TEST_PGLITE_MODULE || '@electric-sql/pglite');
const db = new PGlite();
const here = new URL('.', import.meta.url);
const prepared = readFileSync(new URL('../../../supabase/migrations/20261209140000_inv_stock_posting_admission.sql', here), 'utf8');

await db.exec(`
create role service_role; create role anon; create role authenticated;
create table inv_stock_item(id bigint primary key, name text);
create table inv_item_class(stock_item_id bigint primary key, subcategory_code text, active boolean);
create view v_inv_stock_item_with_class as select * from inv_item_class;
create table inv_movement_line(
  id bigserial primary key, company text, voucher_guid text, line_key text, voucher_date date,
  voucher_type text, voucher_shape text, direction text, tally_item_name text, inv_stock_item_id bigint,
  godown text, uom_norm_id bigint, norm_status text, qty_norm_signed numeric, movement_class text,
  in_stock_equation boolean, classification_status text);
create table wr_state(company text, voucher_guid text, line_key text, physical_line_qty numeric,
  financial_purchase_qty numeric, source_financial_amount numeric, reconciliation_status text);
create view v_inv_warehouse_receipt_invoice_line_state as select * from wr_state;
create table ret_proj(id bigint, return_status text, physical_return_qty numeric);
create view v_inv_movement_return_projection as select * from ret_proj;
create table wr_group(company text, inv_stock_item_id bigint, correction_effective_date date, id bigint,
  uom_id bigint, physical_correction_qty numeric, reconciliation_status text);
create view v_inv_warehouse_receipt_invoice_group_state as select * from wr_group;
`);

// Previous definition, verbatim from the live catalogue (2026-12-09).
await db.exec(`
create view v_inv_movement_stock_posting with (security_invoker=true) as
select l.company,l.inv_stock_item_id,l.tally_item_name,l.godown,l.voucher_date,l.voucher_guid,l.line_key,l.uom_norm_id,
 case when w.voucher_guid is not null then w.physical_line_qty
      when r.return_status='VERIFIED_RETURN' then r.physical_return_qty
      when l.norm_status='OK' and l.in_stock_equation then l.qty_norm_signed end physical_qty,
 w.financial_purchase_qty,w.source_financial_amount,
 case when w.voucher_guid is not null then w.reconciliation_status
      when r.id is not null then r.return_status
      when l.in_stock_equation and l.norm_status<>'OK' then 'UOM_REVIEW'
      when l.classification_status='UNCLASSIFIED' then 'CLASSIFICATION_REVIEW' else 'CLASSIFIED' end stock_status,
 case when w.voucher_guid is not null then w.physical_line_qty is null
      when r.id is not null then r.return_status<>'VERIFIED_RETURN'
      else (l.in_stock_equation and l.norm_status<>'OK') or l.classification_status='UNCLASSIFIED' end physical_withheld
from inv_movement_line l
left join v_inv_warehouse_receipt_invoice_line_state w on (w.company,w.voucher_guid,w.line_key)=(l.company,l.voucher_guid,l.line_key)
left join v_inv_movement_return_projection r on r.id=l.id
union all
select g.company,g.inv_stock_item_id,i.name,null,g.correction_effective_date,null,'warehouse-correction:'||g.id,g.uom_id,
 g.physical_correction_qty,null,null,'DATED_CORRECTION',false
from v_inv_warehouse_receipt_invoice_group_state g join inv_stock_item i on i.id=g.inv_stock_item_id
where g.reconciliation_status='DATED_CORRECTION';
`);

await db.exec(`revoke all on v_inv_movement_stock_posting from public,anon,authenticated; grant select on v_inv_movement_stock_posting to service_role;`);
await db.exec(`
insert into inv_stock_item values (1,'RM direct'),(2,'Semi A'),(3,'Semi inactive'),(4,'PM');
insert into inv_item_class values (1,'rm_direct',true),(2,'semifinished_goods',true),(3,'semifinished_goods',false),(4,'pm',true);
insert into inv_movement_line (company,voucher_guid,line_key,voucher_date,voucher_type,voucher_shape,direction,tally_item_name,
  inv_stock_item_id,uom_norm_id,norm_status,qty_norm_signed,movement_class,in_stock_equation,classification_status) values
 ('C','v1','1','2026-01-01','Stock Journal : RMS','IN_ONLY','IN','a',1,9,'OK', 10,'unclassified',false,'UNCLASSIFIED'), -- P1 in
 ('C','v2','1','2026-01-01','Stock Journal : RMS','OUT_ONLY','OUT','a',1,9,'OK',-4,'unclassified',false,'UNCLASSIFIED'), -- P1 out
 ('C','v3','1','2026-01-01','Stock Journal : RMS','IN_ONLY','IN','a',1,9,'ITEM_UNMAPPED',null,'unclassified',false,'UNCLASSIFIED'), -- unmapped stays held
 ('C','v4','1','2026-01-01','Stock Journal : RMS','IN_ONLY','IN','a',1,9,'UOM_REVIEW',5,'unclassified',false,'UNCLASSIFIED'), -- uom not resolved
 ('C','v5','1','2026-01-01','Stock Journal : RMS','BOTH','IN','a',1,9,'OK',7,'material_conversion',true,'CLASSIFIED'), -- conversion untouched
 ('C','v6','1','2026-01-01','Stock Journal : RMS','IN_ONLY','IN','a',1,9,'OK',3,'adjustment_positive',true,'CLASSIFIED'), -- adjustment untouched
 ('C','v7','1','2026-01-01','Stock Journal : RMS','BOTH','IN','a',1,9,'OK',6,'unclassified',false,'UNCLASSIFIED'), -- two-sided unclassified stays held
 ('C','v8','1','2026-01-01','RM - Issue','BOTH','IN','s',2,9,'OK',50,'production_stub',false,'CLASSIFIED'), -- P2 admitted
 ('C','v9','1','2026-01-01','RM - Issue','BOTH','IN','s',3,9,'OK',50,'production_stub',false,'CLASSIFIED'), -- deactivated semi master: historical receipt stays admitted
 ('C','v10','1','2026-01-01','RM - Issue','BOTH','IN','s',4,9,'OK',50,'production_stub',false,'CLASSIFIED'), -- non-semi stub: not admitted
 ('C','v11','1','2026-01-01','RM - Issue','BOTH','OUT','r',1,9,'OK',-20,'consumption_production',true,'CLASSIFIED'), -- consumption untouched
 ('C','v12','1','2026-01-01','RM - Issue','BOTH','IN','s',2,9,'OK',-5,'production_stub',false,'CLASSIFIED'), -- non-positive stub not admitted
 ('C','v13','1','2026-01-01','Stock Journal : RMS','IN_ONLY','IN','a',1,9,'OK',8,'unclassified',false,'UNCLASSIFIED'), -- linked-return verified: branch wins
 ('C','v14','1','2026-01-01','Stock Journal : RMS','IN_ONLY','IN','a',1,9,'OK',-2,'unclassified',false,'UNCLASSIFIED'), -- IN with negative quantity: sign inconsistent, withheld
 ('C','v15','1','2026-01-01','Stock Journal : RMS','OUT_ONLY','OUT','a',1,9,'OK',2,'unclassified',false,'UNCLASSIFIED'), -- OUT with positive quantity: withheld
 ('C','v16','1','2026-01-01','Stock Journal : RMS','IN_ONLY','IN','a',1,9,'OK',11,'unclassified',false,'UNCLASSIFIED'); -- warehouse pair: branch wins
insert into wr_state values ('C','v16','1',0,11,100,'SETTLED_RECEIPT');
insert into ret_proj values ((select id from inv_movement_line where voucher_guid='v13'),'VERIFIED_RETURN',8);
`);

const snapshot = async () => (await db.query(`select voucher_guid g, physical_qty::text q, stock_status s, physical_withheld w
  from v_inv_movement_stock_posting where voucher_guid is not null order by voucher_guid`)).rows
  .reduce((m, r) => (m[r.g] = r, m), {});
const cols = async () => (await db.query(`select column_name,data_type,ordinal_position from information_schema.columns where table_name='v_inv_movement_stock_posting' order by ordinal_position`)).rows;
const meta = async () => (await db.query(`select coalesce(relacl::text,'') acl, coalesce(reloptions::text,'') opts from pg_class where relname='v_inv_movement_stock_posting'`)).rows[0];
const rowCount = async () => (await db.query(`select count(*)::int n from v_inv_movement_stock_posting`)).rows[0].n;
const before = await snapshot(); const colsBefore = await cols(); const metaBefore = await meta(); const nBefore = await rowCount();
await db.exec(prepared);
const after = await snapshot();
assert.deepEqual(await cols(), colsBefore, 'column names, types and order are unchanged');
assert.equal((await cols()).length, 13);
assert.equal(await rowCount(), nBefore, 'no duplicate or dropped posting rows');
{ const m = await meta(); assert.equal(m.opts, metaBefore.opts, 'security_invoker unchanged'); assert.equal(m.acl, metaBefore.acl, 'view privileges unchanged'); }
assert.equal((await db.query(`select has_table_privilege('authenticated','v_inv_movement_stock_posting','select') a, has_table_privilege('anon','v_inv_movement_stock_posting','select') b`)).rows[0].a, false);
assert.equal((await db.query(`select has_table_privilege('authenticated','inv_stock_posting_admission_policy','select') a`)).rows[0].a, false);
assert.equal((await db.query(`select relrowsecurity r from pg_class where relname='inv_stock_posting_admission_policy'`)).rows[0].r, true);

// Admitted: stock posted, consumption hold retained.
for (const [g, q] of [['v1','10'],['v2','-4']]) {
  assert.equal(after[g].q, q); assert.equal(after[g].s, 'STOCK_POSTED_CONSUMPTION_HOLD'); assert.equal(after[g].w, false);
}
assert.equal(after.v8.q, '50'); assert.equal(after.v8.s, 'PRODUCTION_RECEIPT'); assert.equal(after.v8.w, false);
assert.equal(after.v9.q, '50'); assert.equal(after.v9.s, 'PRODUCTION_RECEIPT'); // deactivated master keeps its historical receipt
// Not admitted: still withheld/unchanged.
for (const g of ['v3','v4','v7','v10','v12','v14','v15']) assert.deepEqual(after[g], before[g], g + ' must not change');
// Existing branches win and are untouched.
for (const g of ['v5','v6','v11','v13','v16']) assert.deepEqual(after[g], before[g], g + ' must not change');
assert.equal(after.v13.s, 'VERIFIED_RETURN'); assert.equal(after.v16.s, 'SETTLED_RECEIPT'); assert.equal(after.v16.q, '0');
// Classification (consumption layer) is never written.
const cls = (await db.query(`select count(*)::int n from inv_movement_line where classification_status='UNCLASSIFIED' and movement_class='unclassified'`)).rows[0].n;
assert.equal(cls, 9);
// Exact set of changed lines.
const changed = Object.keys(after).filter(g => JSON.stringify(after[g]) !== JSON.stringify(before[g])).sort();
assert.deepEqual(changed, ['v1','v2','v8','v9']);
// Overlapping policies cannot duplicate canonical rows: add a wildcard policy that also matches v1/v2/v8.
await db.exec(`insert into inv_stock_posting_admission_policy(policy_code,voucher_type,voucher_shape,direction,movement_class,item_subcategory_code,posted_status,note)
  values ('Z_OVERLAP_RMS_IN','Stock Journal : RMS',null,'IN','unclassified',null,'OTHER','overlap probe'),
         ('Z_OVERLAP_STUB','RM - Issue',null,'IN','production_stub',null,'OTHER','overlap probe')`);
assert.equal(await rowCount(), nBefore, 'overlapping policies must not duplicate rows');
{ const s = await snapshot();
  for (const g of ['v1','v2','v8','v9']) assert.deepEqual(s[g], after[g], g + ': lowest policy_code wins deterministically');
  assert.equal(s.v10.s, 'OTHER', 'a broader active policy is the only way a wider scope is admitted'); }
await assert.rejects(db.exec(`insert into inv_stock_posting_admission_policy(policy_code,voucher_type,voucher_shape,direction,movement_class,item_subcategory_code,posted_status,note)
  values ('DUP_KEY','Stock Journal : RMS','IN_ONLY','IN','unclassified',null,'X','identical active key')`), /duplicate key|unique/i);
await db.exec(`delete from inv_stock_posting_admission_policy where policy_code like 'Z_OVERLAP%'`);
// Consumption layer untouched: the line table has no writes and keeps its signs (columns are not part of the view).
// Idempotent re-apply.
await db.exec(prepared);
assert.deepEqual(await snapshot(), after);
// Policy switch-off restores the previous result.
await db.exec(`update inv_stock_posting_admission_policy set active=false`);
assert.deepEqual(await snapshot(), before);
console.log('SASV stock posting admission: all assertions passed');
await db.close();
