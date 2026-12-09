// Isolated test for 20261209141000_sasv_opening_evidence_supersession.sql and the updated opening-input SQL (PGlite, no production access).
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const { PGlite } = await import(process.env.SASV_TEST_PGLITE_MODULE || '@electric-sql/pglite');
const db = new PGlite();
const f = p => readFileSync(new URL(p, import.meta.url), 'utf8');
await db.exec(`
create role service_role; create role anon; create role authenticated;
create schema app_private;
create table inv_movement_company(company text primary key);
create table inv_stock_item(id bigint primary key, name text, default_uom_id bigint);
create table inv_stock_item_alias(tally_item_name text, source_system text, status text, inv_stock_item_id bigint);
create table inv_tally_uom_alias(tally_uom text, inv_uom_id bigint);
insert into inv_movement_company values ('SASV T');
insert into inv_stock_item values (1,'Menthol (Srilakshmi Perfumers)',10),(2,'Rose (Srilakshmi Perfumers)',11),(3,'Plain item',10);
insert into inv_tally_uom_alias values ('Kg.',10),('L',11);
`);
await db.exec(f('../../../supabase/migrations/20261208164712_sasv_opening_evidence.sql').replaceAll('public.inv_movement_company','inv_movement_company'));
const H = 'a'.repeat(64), M = 'b'.repeat(64);
await db.exec(`
insert into app_private.sasv_opening_evidence_source values ('${H}','${M}','s.xlsx','m.xlsx','SASV T','2026-04-01','2026-12-08','COMPANY');
insert into app_private.sasv_opening_evidence values
 ('${H}',11,'Menthol (Sri Lakshmi Perfumers)',null,null,0.25,null,'MISSING_OR_AMBIGUOUS_NAME'),
 ('${H}',12,'Rose (Sri Lakshmi Perfumers)',null,null,1,null,'MISSING_OR_AMBIGUOUS_NAME'),
 ('${H}',13,'Plain item',8,'Kg.',5,5,'OPENING_MATCH'),
 ('${H}',14,'Bottle FG 450 ML',null,null,90,null,'MISSING_OR_AMBIGUOUS_NAME'),
 ('${H}',15,'Menthol Srilakshmi Perfumers',null,null,0.25,null,'MISSING_OR_AMBIGUOUS_NAME');
`);
await db.exec(f('../../../supabase/migrations/20261209141000_sasv_opening_evidence_supersession.sql'));
const ins = (row, d, item, name, mrow, uom, op, basis='test basis') => db.exec(
  `insert into app_private.sasv_opening_evidence_supersession(summary_sha256,summary_row,disposition,inv_stock_item_id,master_name,master_row,source_uom,master_opening,basis)
   values ('${H}',${row},'${d}',${item},${name},${mrow},${uom},${op},'${basis}')`);
const status = async () => Object.fromEntries((await db.query(`select item_id, e.summary_row r, opening_status s from (${f('SASV_C2_BOOK_OPENING_INPUT.sql').replace(/^--.*$/gm,'').trim().replace(/;\s*$/,'')}) e`)).rows.map(r => [r.r, r.s]));
const before = await status();
assert.equal(before[11], 'SOURCE_NAME_REVIEW'); assert.equal(before[13], 'OPENING_EVIDENCE_READY');
// Rejections: wrong opening, wrong name, non-pending row, master unit, already-ok row.
await assert.rejects(ins(11,'NAME_CORRECTED',1,"'Menthol (Srilakshmi Perfumers)'",9,"'Kg.'",0.3), /opening/i);
await assert.rejects(ins(11,'NAME_CORRECTED',1,"'Other thing'",9,"'Kg.'",0.25), /Master name/);
await assert.rejects(ins(13,'NAME_CORRECTED',3,"'Plain item'",9,"'Kg.'",5), /MISSING_OR_AMBIGUOUS_NAME/);
await assert.rejects(ins(14,'OUTSIDE_RM_PM_IND_DOMAIN',1,'null','null','null','null'), /check/i);
await assert.rejects(ins(11,'NAME_CORRECTED',null,"'Menthol (Srilakshmi Perfumers)'",9,"'Kg.'",0.25), /check|null/i);
// Accepted: correction, unit conflict stays unresolved by NOT inserting, outside-domain disposition.
await ins(11,'NAME_CORRECTED',1,"'Menthol (Srilakshmi Perfumers)'",9,"'Kg.'",0.25);
await ins(14,'OUTSIDE_RM_PM_IND_DOMAIN','null','null','null','null','null','Only ITEM_UNMAPPED movement lines; no inventory item');
await assert.rejects(ins(11,'NAME_CORRECTED',1,"'Menthol (Srilakshmi Perfumers)'",9,"'Kg.'",0.25), /duplicate|unique/i);
await assert.rejects(ins(15,'NAME_CORRECTED',1,"'Menthol (Srilakshmi Perfumers)'",9,"'Kg.'",0.25), /duplicate|unique/i); // same item twice in one source
// Append-only.
await assert.rejects(db.exec(`update app_private.sasv_opening_evidence_supersession set basis='x'`), /append-only/);
await assert.rejects(db.exec(`delete from app_private.sasv_opening_evidence_supersession`), /append-only/);
await assert.rejects(db.exec(`update app_private.sasv_opening_evidence set status='OPENING_MATCH' where summary_row=11`), /append-only/);
// Effective view and consumer.
const after = await status();
assert.equal(after[11], 'OPENING_EVIDENCE_READY', 'corrected row becomes ready');
assert.equal(after[12], 'SOURCE_NAME_REVIEW', 'unit-conflict row stays held (no supersession written)');
assert.equal(after[13], 'OPENING_EVIDENCE_READY');
assert.equal(after[14], 'OUTSIDE_STOCK_DOMAIN');
assert.equal(after[15], 'SOURCE_NAME_REVIEW');
const base = (await db.query(`select status from app_private.sasv_opening_evidence where summary_row=11`)).rows[0].status;
assert.equal(base, 'MISSING_OR_AMBIGUOUS_NAME', 'immutable evidence row untouched');
assert.equal((await db.query(`select has_table_privilege('authenticated','app_private.sasv_opening_evidence_effective','select') a`)).rows[0].a, false);
assert.equal((await db.query(`select has_table_privilege('service_role','app_private.sasv_opening_evidence_effective','select') a`)).rows[0].a, true);
console.log('SASV opening-evidence supersession: all assertions passed');
await db.close();
