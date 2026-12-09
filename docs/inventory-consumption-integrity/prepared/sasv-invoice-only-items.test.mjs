// Isolated scope test for WAREHOUSE_INVOICE_ONLY_ITEMS_PREPARED.sql (PGlite; minimal stand-in tables).
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const { PGlite } = await import(process.env.SASV_TEST_PGLITE_MODULE || '@electric-sql/pglite');
const db = new PGlite();
await db.exec(`
create table inv_movement_line(id bigserial primary key, company text, voucher_guid text, line_key text, voucher_date date, line_hash text,
  voucher_type text, movement_class text, direction text, norm_status text, qty_norm_signed numeric, inv_stock_item_id bigint, uom_norm_id bigint,
  tracking_no text, godown text);
create table inv_warehouse_receipt_invoice_group(id bigint generated always as identity primary key, company text, inv_stock_item_id bigint, uom_id bigint, basis text, evidence text);
create table inv_warehouse_receipt_invoice_member(group_id bigint, company text, voucher_guid text, line_key text, voucher_date date, line_hash text, line_role text, primary key(company,voucher_guid,line_key));
create view v_inv_warehouse_receipt_invoice_group_state as
  select id, case when basis='invoice_only' then 'INVOICE_ONLY' else 'OTHER' end reconciliation_status, null::numeric physical_correction_qty
  from inv_warehouse_receipt_invoice_group;
create view v_inv_movement_stock_posting as
  select l.company, l.voucher_guid, l.line_key,
         case when g.basis='invoice_only' then l.qty_norm_signed end physical_qty,
         case when g.basis='invoice_only' then 'INVOICE_ONLY' else 'INVOICE_RELATIONSHIP_REVIEW' end stock_status
  from inv_movement_line l
  left join inv_warehouse_receipt_invoice_member m using (company, voucher_guid, line_key)
  left join inv_warehouse_receipt_invoice_group g on g.id=m.group_id;
`);
// L(guid, item, overrides): one purchase line by default, dated 2026-01-01, godown 'G', unit 9
const L = (g, item, o = {}) => `('${o.co ?? 'C'}','${g}','1','${o.d ?? '2026-01-01'}','h${g}','${o.vt ?? 'Credit Purchase'}','${o.mc ?? 'purchase'}','${o.dir ?? 'IN'}','${o.ns ?? 'OK'}',${o.q ?? 5},${o.item ?? item},${o.uom === null ? 'null' : (o.uom ?? 9)},${o.trk ? `'${o.trk}'` : 'null'},${o.gd === null ? 'null' : `'${o.gd ?? 'G'}'`})`;
const rows = [
  L('a1', 1), L('a2', 1),                                              // item 1: eligible (two lines)
  L('b1', 2, { trk: 'T1' }),                                           // item 2: tracked line -> excluded
  L('b2', 3), L('b3', 3, { trk: 'T2' }),                               // item 3: untracked line excluded too (unresolved tracking relationship on the item)
  L('c1', 4, { d: '2026-01-01' }),                                     // item 4: invoice before the first receipt note -> eligible
  L('c2', 4, { d: '2026-03-01' }),                                     //          invoice after the first receipt note -> excluded (period-specific)
  L('r4', 4, { vt: 'Receipt Note - WH', mc: 'receipt_note', d: '2026-02-01' }),
  L('d1', 5, { ns: 'ITEM_UNMAPPED' }), L('d2', 5),                     // item 5: unresolved line excluded, resolved line eligible (per line)
  L('e1', 6, { uom: null }),                                           // no normalised unit -> excluded
  L('f1', 7, { gd: null }),                                            // no godown -> excluded
  L('g1', 8, { q: -5, dir: 'OUT' }),                                   // wrong sign/direction -> excluded
  L('h1', 9, { mc: 'purchase_return', q: -5, dir: 'OUT' }),            // not a purchase -> never grouped
  L('i1', 10, { co: 'D', d: '2026-01-01' }),                           // item 10: eligible in company D ...
  L('r10', 10, { vt: 'Receipt Note - WH', mc: 'receipt_note', co: 'C', d: '2025-12-01' }), // ... but a receipt note earlier in ANOTHER company still counts
];
await db.exec(`insert into inv_movement_line(company,voucher_guid,line_key,voucher_date,line_hash,voucher_type,movement_class,direction,norm_status,qty_norm_signed,inv_stock_item_id,uom_norm_id,tracking_no,godown) values\n ${rows.join(',\n ')};
 insert into inv_warehouse_receipt_invoice_group(company,inv_stock_item_id,uom_id,basis,evidence) values ('C',11,9,'invoice_only','pre-existing');
 insert into inv_movement_line(company,voucher_guid,line_key,voucher_date,line_hash,voucher_type,movement_class,direction,norm_status,qty_norm_signed,inv_stock_item_id,uom_norm_id,godown)
   values ('C','h11','1','2026-01-01','hh11','Credit Purchase','purchase','IN','OK',5,11,9,'G');
 insert into inv_warehouse_receipt_invoice_member values (1,'C','h11','1','2026-01-01','hh11','invoice');`);
const sql = readFileSync(new URL('./WAREHOUSE_INVOICE_ONLY_ITEMS_PREPARED.sql', import.meta.url), 'utf8');
await db.exec(sql);
const q = async s => (await db.query(s)).rows;
const members = await q(`select m.voucher_guid g from inv_warehouse_receipt_invoice_member m join inv_warehouse_receipt_invoice_group g on g.id=m.group_id where g.evidence like 'INVOICE_ONLY_BOOK_RULE%' order by 1`);
assert.deepEqual(members.map(r => r.g), ['a1', 'a2', 'c1', 'd2']);
assert.equal((await q(`select count(*)::int n from inv_warehouse_receipt_invoice_group where evidence='pre-existing'`))[0].n, 1);
await db.exec(sql); // idempotent
assert.equal((await q(`select count(*)::int n from inv_warehouse_receipt_invoice_member`))[0].n, 5);
console.log('SASV invoice-only book rule: all assertions passed');
await db.close();
