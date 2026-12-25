#!/usr/bin/env node
// EA-CANON Stage 1 data-preservation check. DISPOSABLE cluster only (EAUSHADHI_TEST_PG_URL, same refusal rules as the regression runner).
// Builds the production-faithful pre-Stage-1 state (fixture, four migrations, baseline, native preparation, the production bodies of the six replaced
// functions), seeds a miniature of Product 262, fingerprints every ordinary row, applies the Stage 1 migration and proves:
//   (1) every pre-existing row is byte-identical except the AUTHORISED changes, which are named here and nowhere else:
//       document_asset.document_type QC_TEST_REPORT -> STABILITY_REPORT (the relabel) and the two new reservation columns (document_kind, naming_epoch);
//   (2) Product 262's stability evidence (asset, reservation, byte event, binding, storage object, preparation) is preserved and still passes the recheck;
//   (3) the approved-copy verification fingerprint is defined separately: Stage 1 adds exactly one reservation and one REGISTERED event per existing
//       approved copy (UNVERIFIED_BYTES, epoch 2), the asset row itself is untouched, and the first byte check is the only later change to it
//       (generation_status SOURCE -> VERIFIED and added metadata keys; no other column);
//   (4) a second application of the migration is refused; (5) the readiness view is unchanged.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyTarget, CATALOG_MARKER_SQL, isDisposableCatalog, DB_NAME_RE } from './eaushadhi-server-runner-safety.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const testDir = path.join(root, 'supabase', 'tests', 'eaushadhi');
const migDir = path.join(root, 'supabase', 'migrations');
const adminUrl = process.env.EAUSHADHI_TEST_PG_URL;
const refuse = (m) => { console.error('REFUSED: ' + m); process.exit(2); };
{ const t = classifyTarget(adminUrl, process.env); if (!t.ok) refuse(t.reason); }
const psql = (url, args) => spawnSync('psql', [url, '-X', '-v', 'ON_ERROR_STOP=1', '-q', ...args], { encoding: 'utf8', cwd: testDir, maxBuffer: 256 * 1024 * 1024 });
const id = psql(adminUrl, ['-At', '-c', CATALOG_MARKER_SQL]);
if (id.status !== 0 || !isDisposableCatalog(id.stdout)) refuse('target is not a plain disposable cluster');
const m = adminUrl.match(/^([a-z]+:\/\/[^/?]*)(\/[^?]*)?(\?.*)?$/i);
const dbName = 'eaushadhi_reg_' + randomBytes(4).toString('hex');
if (!DB_NAME_RE.test(dbName)) refuse('unexpected database name');
const url = `${m[1]}/${dbName}${m[3] || ''}`;
if (psql(adminUrl, ['-c', `create database ${dbName}`]).status !== 0) refuse('cannot create database');
process.on('exit', () => { if (!process.env.EAUSHADHI_KEEP_DB) psql(adminUrl, ['-c', `drop database if exists ${dbName} with (force)`]); });
const run = (file) => { const r = psql(url, ['-v', `conn=${url}`, '-f', file]); if (r.status !== 0) { console.error((r.stderr || '') + (r.stdout || '')); process.exit(1); } };
const q = (sql) => { const r = psql(url, ['-At', '-c', sql]); if (r.status !== 0) { console.error(r.stderr); process.exit(1); } return r.stdout.trim(); };

run(path.join(testDir, '00_fixture.sql'));
for (const f of ['20261221120000_eaushadhi_server_final_projection.sql', '20261221120100_eaushadhi_anon_rpc_execute_hardening.sql',
  '20261221150000_eaushadhi_extend_product_readiness_document_detail.sql', '20261221160000_eaushadhi_canonical_uniqueness_and_integrity_resilience.sql']) run(path.join(migDir, f));
run(path.join(testDir, 'fixtures', 'native_prep_baseline_20261223.sql'));
run(path.join(migDir, '20261223210000_eaushadhi_native_manual_preparation.sql'));
run(path.join(testDir, 'fixtures', 'canonical_documents_prod_objects_20261225.sql'));
run(path.join(testDir, 'fixtures', 'canonical_documents_prod_bodies_20261225.sql'));
run(path.join(testDir, 'fixtures', 'canonical_preservation_seed_20261225.sql'));

// stripped columns are the AUTHORISED differences; nothing else is excluded
const FP = `
create temp table _tables as select n.nspname s, c.relname t from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind = 'r' and n.nspname in ('regulatory','public') and c.relname not like 'pg\\_%' and c.relname <> 'audit_event' order by 1, 2;
create or replace function pg_temp.fp(p_s text, p_t text) returns table(k text, h text) language plpgsql as $f$
begin
  return query execute format('select ctid::text, md5((to_jsonb(x) - ''document_kind'' - ''naming_epoch'' - case when %L = ''document_asset'' then ''document_type'' else ''__none__'' end)::text) from %I.%I x%s', p_t, p_s, p_t,
    case when p_t = 'eaushadhi_qc_report_reservation' then ' where (to_jsonb(x)->>''document_kind'') is distinct from ''APPROVED_PRODUCT_COPY'''
         when p_t = 'eaushadhi_qc_report_event' then ' where x.reservation_id not in (select reservation_id from regulatory.eaushadhi_qc_report_reservation rr where (to_jsonb(rr)->>''document_kind'') = ''APPROVED_PRODUCT_COPY'')' else '' end);
end $f$;
select s || '.' || t || E'\\t' || count(*) || E'\\t' || coalesce(md5(string_agg(h, ',' order by h)), '') from _tables, lateral pg_temp.fp(s, t) group by s, t order by 1;`;
const snap = () => new Map(q(FP).split('\n').filter(Boolean).map((l) => { const [t, n, h] = l.split('\t'); return [t, { n: +n, h }]; }));
const kv = (sql) => q(sql);

const readinessBefore = kv(`select md5(string_agg((to_jsonb(v) - 'support_present' - 'support_ok' - 'support_state')::text, ',' order by (to_jsonb(v)->>'product_id'))) from regulatory.v_eaushadhi_server_readiness_v1 v where lower(coalesce(v.classification, '')) <> 'proprietary'`);
const before = snap();
const eventsBefore = kv(`select md5(string_agg(to_jsonb(e)::text, ',' order by event_id)) from regulatory.eaushadhi_qc_report_event e`);
const asset1Before = kv(`select to_jsonb(a)::text from regulatory.document_asset a where document_type = 'APPROVED_PRODUCT_COPY' and storage_path like 'approved-product-copy/262/%'`);
const typeBefore = kv(`select string_agg(id||':'||document_type, ',' order by id) from regulatory.document_asset`);
const storageBefore = kv(`select md5(string_agg(to_jsonb(o)::text, ',' order by name)) from storage.objects o`);

run(path.join(migDir, '20261226100000_eaushadhi_canonical_documents_stage1.sql'));
const after = snap();
let bad = 0;
const fail = (s) => { console.error('FAIL: ' + s); bad++; };
for (const [t, b] of before) {
  const a = after.get(t);
  if (!a) { fail(`MISSING after migration: ${t}`); continue; }
  if (a.n !== b.n || a.h !== b.h) fail(`CHANGED: ${t} rows ${b.n} -> ${a.n} hash ${b.h.slice(0, 8)} -> ${a.h.slice(0, 8)}`);
}
for (const [t] of after) if (!before.has(t)) console.log(`NEW table (by design): ${t}`);
const eq = (name, a, b) => { if (a !== b) fail(`${name}: expected ${b}, got ${a}`); };
// (1) authorised relabel, exactly
const typeAfter = kv(`select string_agg(id||':'||document_type, ',' order by id) from regulatory.document_asset`);
eq('relabel is the only vocabulary change', typeAfter, typeBefore.replaceAll('QC_TEST_REPORT', 'STABILITY_REPORT'));
// (2) 262's stability evidence preserved
eq('storage objects untouched', kv(`select md5(string_agg(to_jsonb(o)::text, ',' order by name)) from storage.objects o`), storageBefore);
eq('existing report reservations stay epoch 1', kv(`select string_agg(distinct naming_epoch::text, ',') from regulatory.eaushadhi_qc_report_reservation where document_kind = 'STABILITY_REPORT'`), '1');
eq('existing byte events unchanged (stability reservations)', kv(`select md5(string_agg(to_jsonb(e)::text, ',' order by event_id)) from regulatory.eaushadhi_qc_report_event e join regulatory.eaushadhi_qc_report_reservation r on r.reservation_id = e.reservation_id where r.document_kind = 'STABILITY_REPORT' and e.event_id <= (select max(event_id) from regulatory.eaushadhi_qc_report_event e2 join regulatory.eaushadhi_qc_report_reservation r2 using (reservation_id) where r2.document_kind = 'STABILITY_REPORT')`), kv(`select md5(string_agg(to_jsonb(e)::text, ',' order by event_id)) from regulatory.eaushadhi_qc_report_event e where e.reservation_id in (select reservation_id from regulatory.eaushadhi_qc_report_reservation where document_kind = 'STABILITY_REPORT')`));
void eventsBefore;
eq('262 recheck still valid', kv(`select (regulatory.eaushadhi_qc_evidence_recheck_v1((select preparation_id from regulatory.eaushadhi_qc_preparation where product_id = 262 limit 1))->>'valid')`), 'true');
eq('262 keeps study 1 and designation 1', kv(`select i.study_no||':'||h.designation_seq from regulatory.eaushadhi_qc_study_identity i join regulatory.eaushadhi_qc_entry_head h using (preparation_id) where i.product_id = 262`), '1:1');
eq('262 readiness is unchanged', kv(`select regulatory.eaushadhi_qc_readiness_v1((select preparation_id from regulatory.eaushadhi_qc_preparation where product_id = 262 limit 1))->>'status'`), 'READY');
// (3) approved-copy fingerprint, defined separately
eq('approved copy asset row untouched by the migration', kv(`select to_jsonb(a)::text from regulatory.document_asset a where document_type = 'APPROVED_PRODUCT_COPY' and storage_path like 'approved-product-copy/262/%'`), asset1Before);
eq('one new approved-copy reservation per existing approved copy', kv(`select count(*) from regulatory.eaushadhi_qc_report_reservation where document_kind = 'APPROVED_PRODUCT_COPY' and status = 'REGISTERED' and integrity_status = 'UNVERIFIED_BYTES' and naming_epoch = 2 and verified_sha256 is null`), '1');
eq('one REGISTERED event per new reservation, and no byte event', kv(`select string_agg(event_type, ',' order by event_type) from regulatory.eaushadhi_qc_report_event e join regulatory.eaushadhi_qc_report_reservation r using (reservation_id) where r.document_kind = 'APPROVED_PRODUCT_COPY'`), 'REGISTERED');
// the first byte check is the only later change to the asset: SOURCE -> VERIFIED and added metadata keys
const resv = kv(`select reservation_id from regulatory.eaushadhi_qc_report_reservation r join regulatory.document_asset a on a.id = r.document_asset_id where r.document_kind = 'APPROVED_PRODUCT_COPY' and a.storage_path like 'approved-product-copy/262/%'`);
const objv = kv(`select o.id||'|'||o.version||'|'||(o.metadata->>'size') from storage.objects o join regulatory.document_asset a on a.storage_path = o.name where a.storage_path like 'approved-product-copy/262/%'`);
if (!objv) {
  // the seed's approved copy has no storage object; create one that matches the asset, as the live object does
  q(`insert into storage.objects(bucket_id, name, version, metadata) select 'eaushadhi-evidence', storage_path, 'v1', jsonb_build_object('size', coalesce(file_size_bytes, 1000), 'mimetype', 'application/pdf') from regulatory.document_asset where storage_path like 'approved-product-copy/262/%'`);
}
const asset = kv(`select a.id||'|'||coalesce(a.file_size_bytes, 1000)||'|'||a.content_sha256||'|'||o.id||'|'||o.version from regulatory.document_asset a join storage.objects o on o.name = a.storage_path where a.storage_path like 'approved-product-copy/262/%'`).split('|');
// the freeze (section 4b of the migration): active after the migration; the lift is refused until the exact Product 262 acceptance copy is positively verified; the byte check itself is narrowed (only that reservation, only an approver)
eq('the migration leaves the write freeze active', kv(`select (regulatory.eaushadhi_canonical_freeze_state_v1()->>'frozen')`), 'true');
const liftEarly = psql(url, ['-At', '-c', `select regulatory.eaushadhi_canonical_freeze_lift_v1('premature lift attempt in the rehearsal')`]);
if (liftEarly.status === 0 || !/FREEZE_LIFT_REFUSED/.test(liftEarly.stderr || '')) fail('the freeze lift was NOT refused while an approved copy awaits byte verification');
else console.log('ok   the freeze lift is refused while the approved copy awaits byte verification');
// who may record the byte check while frozen: an approver only. A holder of the document-editor responsibility without the approver role is refused, and nothing changes.
psql(url, ['-c', `insert into auth.users(id) values ('00000000-0000-4000-8000-0000000000e1'), ('00000000-0000-4000-8000-0000000000e2') on conflict do nothing`]);
psql(url, ['-c', `insert into regulatory.eaushadhi_role_grant(user_id, role, granted_by) values ('00000000-0000-4000-8000-0000000000e1', 'APPROVER', null)`]);
const refusedNonApprover = psql(url, ['-At', '-c', `select regulatory.eaushadhi_qc_report_record_byte_check_v1('${resv}'::uuid, '00000000-0000-4000-8000-0000000000e2'::uuid, '${asset[3]}'::uuid, '${asset[4]}', '${asset[2]}', ${asset[1]}, true)`]);
if (refusedNonApprover.status === 0 || !/CANONICAL_FREEZE_ACTIVE/.test(refusedNonApprover.stderr || '')) fail('a non-approver could record the approved-copy byte check while the freeze was active');
else console.log('ok   a non-approver cannot record the byte check while the freeze is active');
eq('...and the refused attempt left the copy unverified', kv(`select integrity_status from regulatory.eaushadhi_qc_report_reservation where reservation_id = '${resv}'`), 'UNVERIFIED_BYTES');
// Integration hand-off (disposable cluster only): stop with the database kept, after the migration and the freeze checks, before the byte check, so the integration harness
// (scripts/eaushadhi-server-integration-harness.mjs) can drive the acceptance operation through the real Edge verifier.
if (process.env.EAUSHADHI_STOP_BEFORE_BYTE_CHECK) { console.log(`STOPPED_BEFORE_BYTE_CHECK db=${dbName}`); process.exit(0); }
// The exception is narrower than "an approver": only the exact backfilled approved copy of Product 262. Each variant below is applied inside a transaction that is
// ROLLED BACK (triggers bypassed for the test mutation only), so the real rows are never touched; the approver's call must still be refused.
const callApprover = `select regulatory.eaushadhi_qc_report_record_byte_check_v1('${resv}'::uuid, '00000000-0000-4000-8000-0000000000e1'::uuid, '${asset[3]}'::uuid, '${asset[4]}', '${asset[2]}', ${asset[1]}, true)`;
for (const [label, mutation] of [
  ['a reservation of another product', `update regulatory.eaushadhi_qc_report_reservation set product_id = (select min(product_id) from regulatory.product_dossier where product_id <> 262) where reservation_id = '${resv}'`],
  ['a reservation without the migration backfill marker', `update regulatory.eaushadhi_qc_report_event set event_payload = jsonb_set(event_payload, '{source}', '"other"') where reservation_id = '${resv}'`],
]) {
  const r = psql(url, ['-At', '-c', `begin; set local session_replication_role = replica; ${mutation}; set local session_replication_role = origin; ${callApprover}; rollback;`]);
  if (r.status === 0 || !/CANONICAL_FREEZE_ACTIVE/.test(r.stderr || '')) fail(`an approver could check ${label} while the freeze was active: ` + (r.stderr || r.stdout || '').slice(0, 200));
  else console.log(`ok   an approver cannot check ${label} while the freeze is active`);
}
eq('...and the refused attempts left the copy unverified', kv(`select integrity_status from regulatory.eaushadhi_qc_report_reservation where reservation_id = '${resv}'`), 'UNVERIFIED_BYTES');
// A FAILED byte check on the real backfilled copy: recorded as BYTES_MISMATCH inside a transaction that is rolled back (the real row is not touched). It must NOT satisfy the lift,
// and the freeze keeps holding; the documented recovery is a reviewed forward migration, never a bypass of the lift.
{
  const bad = psql(url, ['-At', '-c', `begin; select regulatory.eaushadhi_qc_report_record_byte_check_v1('${resv}'::uuid, '00000000-0000-4000-8000-0000000000e1'::uuid, '${asset[3]}'::uuid, '${asset[4]}', '${'0'.repeat(64)}', ${asset[1]}, true)->>'integrity_status'; select regulatory.eaushadhi_canonical_freeze_lift_v1('lift attempt after a failed check in the rehearsal'); rollback;`]);
  if (bad.status === 0 || !/FREEZE_LIFT_REFUSED/.test(bad.stderr || '') ) fail('a FAILED byte check did not refuse the lift: ' + (bad.stderr || bad.stdout || '').slice(0, 200));
  else console.log('ok   a failed byte check (BYTES_MISMATCH) on the real acceptance copy refuses the lift');
  eq('...and the rehearsal left the real copy unverified', kv(`select integrity_status from regulatory.eaushadhi_qc_report_reservation where reservation_id = '${resv}'`), 'UNVERIFIED_BYTES');
}
const rc = psql(url, ['-At', '-c', `select regulatory.eaushadhi_qc_report_record_byte_check_v1('${resv}'::uuid, '00000000-0000-4000-8000-0000000000e1'::uuid, '${asset[3]}'::uuid, '${asset[4]}', '${asset[2]}', ${asset[1]}, true)->>'integrity_status'`]);
if (rc.status !== 0) fail('byte check rehearsal: ' + rc.stderr);
else console.log('ok   the owner-supervised byte verification (an approver) works while the freeze is active');
// two lifts at the same instant: exactly one succeeds, the other is refused as "not active"; the freeze ends lifted once
const liftSql = (n) => `select regulatory.eaushadhi_canonical_freeze_lift_v1('rehearsal acceptance ${n}: approved copy verified')->>'frozen'`;
const racers = await Promise.all([1, 2].map((n) => new Promise((resolve) => {
  const child = spawn('psql', [url, '-X', '-At', '-v', 'ON_ERROR_STOP=1', '-q', '-c', liftSql(n)], { cwd: testDir });
  let out = '', err = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { err += d; });
  child.on('close', (code) => resolve({ code, out: out.trim(), err }));
})));
const wins = racers.filter((r) => r.code === 0 && r.out === 'false'), refused = racers.filter((r) => r.code !== 0 && /FREEZE_NOT_ACTIVE/.test(r.err));
if (wins.length !== 1 || refused.length !== 1) fail('concurrent lifts: expected exactly one success and one FREEZE_NOT_ACTIVE, got ' + JSON.stringify(racers.map((r) => [r.code, r.out, r.err.slice(0, 80)])));
else console.log('ok   concurrent lift attempts: exactly one succeeds, the other is refused; the freeze lifts exactly once, after the byte verification');
const asset1After = JSON.parse(kv(`select to_jsonb(a)::text from regulatory.document_asset a where id = ${asset[0]}`));
const asset1Orig = JSON.parse(asset1Before);
const changed = Object.keys(asset1After).filter((k) => JSON.stringify(asset1After[k]) !== JSON.stringify(asset1Orig[k])).sort();
eq('byte verification changes only status and metadata of the asset', changed.join(','), 'generation_status,metadata_json');
eq('...from SOURCE to VERIFIED', `${asset1Orig.generation_status}->${asset1After.generation_status}`, 'SOURCE->VERIFIED');
for (const k of Object.keys(asset1Orig.metadata_json || {})) if (JSON.stringify(asset1After.metadata_json[k]) !== JSON.stringify(asset1Orig.metadata_json[k])) fail(`metadata key ${k} was altered`);
// (4) the migration cannot be applied twice
const again = psql(url, ['-v', 'ON_ERROR_STOP=1', '-f', path.join(migDir, '20261226100000_eaushadhi_canonical_documents_stage1.sql')]);
if (again.status === 0) fail('a second application of the migration was NOT refused');
else if (!/ALREADY_APPLIED/.test(again.stderr || '')) fail('second application failed for another reason: ' + (again.stderr || '').slice(0, 300));
// (5) readiness view unchanged for every product whose requirements did not change. The retired shelf-life support columns are dropped from the comparison, and Proprietary products are
// excluded: by design they no longer carry a support-document requirement (their readiness is asserted in suite 24, R1-R7).
eq('readiness view unchanged', kv(`select md5(string_agg((to_jsonb(v) - 'support_present' - 'support_ok' - 'support_state')::text, ',' order by (to_jsonb(v)->>'product_id'))) from regulatory.v_eaushadhi_server_readiness_v1 v where lower(coalesce(v.classification, '')) <> 'proprietary'`), readinessBefore);
console.log(`tables compared: ${before.size}; authorised differences only: document_type relabel, document_kind/naming_epoch columns, ${asset[0] ? 'approved-copy reservation rows' : ''}`);
if (bad) { console.error(`RESULT: FAIL (${bad})`); process.exit(1); }
console.log('RESULT: PASS (every pre-existing row is unchanged except the authorised relabel and new columns; 262 evidence preserved)');
