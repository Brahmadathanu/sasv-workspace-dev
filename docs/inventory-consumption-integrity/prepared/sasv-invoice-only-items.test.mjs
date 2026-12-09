// Isolated scope test for WAREHOUSE_INVOICE_ONLY_ITEMS_PREPARED.sql (PGlite; minimal stand-in tables).
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const { PGlite } = await import(process.env.SASV_TEST_PGLITE_MODULE || '@electric-sql/pglite');
const db = new PGlite();
await db.exec(`
create table inv_movement_line(id bigserial primary key, company text, voucher_guid text, line_key text, voucher_date date, line_hash text,
  voucher_type text, movement_class text, direction text, norm_status text, qty_norm_signed numeric, inv_stock_item_id bigint, uom_norm_id bigint, tracking_no text);
create table inv_warehouse_receipt_invoice_group(id bigint generated always as identity primary key, company text, inv_stock_item_id bigint, uom_id bigint, basis text, evidence text);
create table inv_warehouse_receipt_invoice_member(group_id bigint, company text, voucher_guid text, line_key text, voucher_date date, line_hash text, line_role text, primary key(company,voucher_guid,line_key));
`);
const L = (g, item, o = {}) => `('C','${g}','1','2026-01-01','h${g}','${o.vt ?? 'Credit Purchase'}','${o.mc ?? 'purchase'}','${o.dir ?? 'IN'}','${o.ns ?? 'OK'}',${o.q ?? 5},${item},${o.uom ?? 9},${o.trk ? `'${o.trk}'` : 'null'})`;
await db.exec(`insert into inv_movement_line(company,voucher_guid,line_key,voucher_date,line_hash,voucher_type,movement_class,direction,norm_status,qty_norm_signed,inv_stock_item_id,uom_norm_id,tracking_no) values
 ${[L('a1',1), L('a2',1),                                   // item 1: eligible, two lines
    L('b1',2,{trk:'T1'}),                                    // item 2: tracked -> excluded
    L('c1',3), L('r3',3,{vt:'Receipt Note - WH',mc:'receipt_note'}), // item 3: has a receipt note -> excluded
    L('d1',4), L('d2',4,{ns:'ITEM_UNMAPPED'}),               // item 4: one unresolved line -> excluded
    L('e1',5), L('e2',5,{uom:10}),                           // item 5: two units -> excluded
    L('f1',6,{q:-5,dir:'OUT',mc:'purchase_return'}), L('f2',6), // item 6: purchase + a return line (not purchase) -> eligible on its purchase line only
    L('g1',7), L('t7',7,{mc:'sales',trk:'X'})                // item 7: tracked elsewhere -> excluded
   ].join(',\n ')};
 insert into inv_warehouse_receipt_invoice_group(company,inv_stock_item_id,uom_id,basis,evidence) values ('C',8,9,'invoice_only','pre-existing');
 insert into inv_movement_line(company,voucher_guid,line_key,voucher_date,line_hash,voucher_type,movement_class,direction,norm_status,qty_norm_signed,inv_stock_item_id,uom_norm_id)
   values ('C','h8','1','2026-01-01','hh8','Credit Purchase','purchase','IN','OK',5,8,9);
 insert into inv_warehouse_receipt_invoice_member values (1,'C','h8','1','2026-01-01','hh8','invoice');`);
const sql = readFileSync(new URL('./WAREHOUSE_INVOICE_ONLY_ITEMS_PREPARED.sql', import.meta.url), 'utf8');
await db.exec(sql);
const groups = (await db.query(`select inv_stock_item_id i, count(m.*)::int n from inv_warehouse_receipt_invoice_group g left join inv_warehouse_receipt_invoice_member m on m.group_id=g.id where g.evidence like 'INVOICE_ONLY_ITEM_RULE%' group by 1 order by 1`)).rows;
assert.deepEqual(groups, [{ i: 1, n: 2 }, { i: 6, n: 1 }]);
assert.equal((await db.query(`select count(*)::int n from inv_warehouse_receipt_invoice_group where evidence='pre-existing'`)).rows[0].n, 1);
await db.exec(sql); // idempotent
assert.equal((await db.query(`select count(*)::int n from inv_warehouse_receipt_invoice_group where evidence like 'INVOICE_ONLY_ITEM_RULE%'`)).rows[0].n, 2);
assert.equal((await db.query(`select count(*)::int n from inv_warehouse_receipt_invoice_member`)).rows[0].n, 4);
console.log('SASV invoice-only item scope: all assertions passed');
await db.close();
