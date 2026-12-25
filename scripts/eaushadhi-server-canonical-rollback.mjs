#!/usr/bin/env node
// EA-CANON Stage 1 PRE-DATA ROLLBACK: generator and rehearsal. DISPOSABLE cluster only (EAUSHADHI_TEST_PG_URL, same refusal rules as the regression runner).
//   node scripts/eaushadhi-server-canonical-rollback.mjs            rehearse (and, on PostgreSQL 17, verify the committed script equals the regenerated one)
//   node scripts/eaushadhi-server-canonical-rollback.mjs --write    regenerate docs/eaushadhi/canonical-documents-rollback/rollback_stage1_pre_data_only.sql
// The pre-image is the production-faithful state (fixture + the production bodies of every replaced function, whose md5 values are asserted equal to the values
// measured on production) WITH a supabase_migrations ledger, so the migration's strict production drift guard is exercised too.
// Rehearsal: (1) pre-image fingerprints; (2) forward migration + ledger row; (3) rollback; (4) catalog, grants, row fingerprints and ledger equal the pre-image
// EXACTLY; (5) re-application succeeds and yields the same catalog as the first application; (6) the rollback REFUSES, changing nothing, once each kind of
// canonical record exists (new preparation, designation change, new report reservation, new approved-copy reservation, verified approved copy), when a later
// migration is in the ledger, and when the migration is not applied.
import { spawnSync } from 'node:child_process';
import { randomBytes, createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyTarget, CATALOG_MARKER_SQL, isDisposableCatalog, DB_NAME_RE } from './eaushadhi-server-runner-safety.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const testDir = path.join(root, 'supabase', 'tests', 'eaushadhi');
const migDir = path.join(root, 'supabase', 'migrations');
const MIG = '20261226100000_eaushadhi_canonical_documents_stage1.sql';
const VER = '20261226100000';
const outFile = path.join(root, 'docs', 'eaushadhi', 'canonical-documents-rollback', 'rollback_stage1_pre_data_only.sql');
const write = process.argv.includes('--write');
const adminUrl = process.env.EAUSHADHI_TEST_PG_URL;
const refuse = (m) => { console.error('REFUSED: ' + m); process.exit(2); };
{ const t = classifyTarget(adminUrl, process.env); if (!t.ok) refuse(t.reason); }
const psql = (url, args) => spawnSync('psql', [url, '-X', '-v', 'ON_ERROR_STOP=1', '-q', ...args], { encoding: 'utf8', cwd: testDir, maxBuffer: 256 * 1024 * 1024 });
const id = psql(adminUrl, ['-At', '-c', CATALOG_MARKER_SQL]);
if (id.status !== 0 || !isDisposableCatalog(id.stdout)) refuse('target is not a plain disposable cluster');
const m = adminUrl.match(/^([a-z]+:\/\/[^/?]*)(\/[^?]*)?(\?.*)?$/i);
const major = Number((psql(adminUrl, ['-At', '-c', 'show server_version_num']).stdout || '0').trim().slice(0, 2));
const dbs = [];
process.on('exit', () => { if (!process.env.EAUSHADHI_KEEP_DB) for (const d of dbs) psql(adminUrl, ['-c', `drop database if exists ${d} with (force)`]); });
const mk = () => {
  const db = 'eaushadhi_reg_' + randomBytes(4).toString('hex');
  if (!DB_NAME_RE.test(db)) refuse('unexpected database name');
  if (psql(adminUrl, ['-c', `create database ${db}`]).status !== 0) refuse('cannot create database');
  dbs.push(db);
  return `${m[1]}/${db}${m[3] || ''}`;
};
let bad = 0;
const fail = (s) => { console.error('FAIL: ' + s); bad++; };
const ok = (s) => console.log('ok   ' + s);
const run = (url, file) => { const r = psql(url, ['-v', `conn=${url}`, '-f', file]); if (r.status !== 0) { console.error((r.stderr || '') + (r.stdout || '')); process.exit(1); } };
const tryRun = (url, file) => psql(url, ['-v', `conn=${url}`, '-f', file]);
const q = (url, sql) => { const r = psql(url, ['-At', '-c', sql]); if (r.status !== 0) { console.error(r.stderr); process.exit(1); } return r.stdout.trim(); };
const sqlFile = (text) => { const f = path.join(os.tmpdir(), 'ea_rb_' + randomBytes(5).toString('hex') + '.sql'); fs.writeFileSync(f, text); return f; };

// ---- fingerprints ----------------------------------------------------------------------------------------------------------------------
const CATALOG_FP = `
select 'function|' || p.oid::regprocedure::text || '|' || md5(p.prosrc || '|' || coalesce(p.proconfig::text, '') || '|' || p.prosecdef::text || '|' || p.provolatile::text || '|' || pg_get_function_arguments(p.oid) || '|' || pg_get_function_result(p.oid))
       || '|acl:' || coalesce((select string_agg(a.grantee::regrole::text || ':' || a.privilege_type, ',' order by a.grantee::regrole::text) from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee <> p.proowner), '')
  from pg_proc p where p.pronamespace in ('public'::regnamespace, 'regulatory'::regnamespace) and p.prokind = 'f'
union all
select 'table|' || c.oid::regclass::text || '|' || md5(
   coalesce((select string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || ' ' || a.attnotnull::text || ' ' || coalesce(pg_get_expr(d.adbin, d.adrelid), ''), ',' order by a.attname)
               from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped), '') || '|' ||
   coalesce((select string_agg(k.conname || ' ' || pg_get_constraintdef(k.oid), ',' order by k.conname) from pg_constraint k where k.conrelid = c.oid and k.contype <> 'n'), '') || '|' ||
   coalesce((select string_agg(pg_get_indexdef(i.indexrelid), ',' order by pg_get_indexdef(i.indexrelid)) from pg_index i where i.indrelid = c.oid), '') || '|' ||
   coalesce((select string_agg(pg_get_triggerdef(t.oid), ',' order by t.tgname) from pg_trigger t where t.tgrelid = c.oid and not t.tgisinternal), '') || '|' ||
   coalesce((select string_agg(pol.policyname || ' ' || pol.cmd || ' ' || coalesce(pol.qual, '') || ' ' || coalesce(pol.with_check, '') || ' ' || pol.roles::text, ',' order by pol.policyname) from pg_policies pol where pol.schemaname = n.nspname and pol.tablename = c.relname), '') || '|' ||
   c.relrowsecurity::text || '|' || coalesce((select string_agg(a.grantee::regrole::text || ':' || a.privilege_type, ',' order by a.grantee::regrole::text, a.privilege_type) from aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a where a.grantee <> c.relowner), ''))
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public', 'regulatory') and c.relkind in ('r', 'p')
union all
select 'view|' || c.oid::regclass::text || '|' || md5(pg_get_viewdef(c.oid) || '|' || coalesce((select string_agg(a.grantee::regrole::text || ':' || a.privilege_type, ',' order by a.grantee::regrole::text, a.privilege_type) from aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a where a.grantee <> c.relowner), ''))
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public', 'regulatory') and c.relkind in ('v', 'm')
order by 1;`;
const ROWS_FP = `
create temp table _tables as select n.nspname s, c.relname t from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind = 'r' and n.nspname in ('regulatory','public') and c.relname not like 'pg\\_%' and c.relname <> 'audit_event' order by 1, 2;
create or replace function pg_temp.fp(p_s text, p_t text) returns table(h text) language plpgsql as $f$
begin return query execute format('select md5(to_jsonb(x)::text) from %I.%I x', p_s, p_t); end $f$;
select s || '.' || t || E'\\t' || count(*) || E'\\t' || coalesce(md5(string_agg(h, ',' order by h)), '') from _tables, lateral pg_temp.fp(s, t) group by s, t order by 1;`;
const STORAGE_FP = `select md5(coalesce(string_agg(to_jsonb(o)::text, ',' order by name), '')) from storage.objects o`;
const LEDGER_FP = `select count(*) || ':' || coalesce(md5(string_agg(version || coalesce(name, ''), ',' order by version)), '') from supabase_migrations.schema_migrations`;
const snapshot = (url) => ({ catalog: q(url, CATALOG_FP), rows: q(url, ROWS_FP), storage: q(url, STORAGE_FP), ledger: q(url, LEDGER_FP) });
const diffLines = (a, b) => { const A = new Set(a.split('\n')), B = new Set(b.split('\n')); return [...[...A].filter((x) => !B.has(x)).map((x) => '- ' + x.slice(0, 150)), ...[...B].filter((x) => !A.has(x)).map((x) => '+ ' + x.slice(0, 150))]; };
const same = (name, a, b) => { if (a === b) ok(name); else { fail(name); for (const l of diffLines(a, b).slice(0, 12)) console.error('    ' + l); } };

// ---- build the production-faithful pre-image with a ledger ---------------------------------------------------------------------------------
const build = () => {
  const url = mk();
  run(url, path.join(testDir, '00_fixture.sql'));
  for (const f of ['20261221120000_eaushadhi_server_final_projection.sql', '20261221120100_eaushadhi_anon_rpc_execute_hardening.sql',
    '20261221150000_eaushadhi_extend_product_readiness_document_detail.sql', '20261221160000_eaushadhi_canonical_uniqueness_and_integrity_resilience.sql']) run(url, path.join(migDir, f));
  run(url, path.join(testDir, 'fixtures', 'native_prep_baseline_20261223.sql'));
  run(url, path.join(migDir, '20261223210000_eaushadhi_native_manual_preparation.sql'));
  run(url, path.join(testDir, 'fixtures', 'canonical_documents_prod_objects_20261225.sql'));
  run(url, path.join(testDir, 'fixtures', 'canonical_documents_prod_bodies_20261225.sql'));
  run(url, path.join(testDir, 'fixtures', 'canonical_preservation_seed_20261225.sql'));
  q(url, `create schema supabase_migrations; create table supabase_migrations.schema_migrations(version text primary key, statements text[], name text, created_by text, idempotency_key text);
    insert into supabase_migrations.schema_migrations(version, name) values ('20261221120000','server_final_projection'),('20261221120100','anon_rpc_execute_hardening'),('20261221150000','extend_product_readiness'),
      ('20261221160000','canonical_uniqueness'),('20261223210000','native_manual_preparation'),('20261224100000','ind_final_planning_correction_641'),('20261224150000','periodic_pipeline_gate_alias_fix_641'),('20261225100000','material_readiness_content_aware_641'),('20261225110000','material_requirement_quantities_641'),('20261225120000','periodic_report_payload_compaction_641')`);
  return url;
};
// The forward step is the PRODUCTION apply script itself (ledger row and postconditions inside the migration transaction).
const APPLY = path.join(root, 'scripts', 'eaushadhi-sql', 'canonical-documents-atomic-apply.sql');
const apply = (url, extra = []) => psql(url, ['-X', '-v', 'ON_ERROR_STOP=1', '-v', `conn=${url}`, '-v', `mig_file=${path.join(migDir, MIG).replaceAll('\\', '/')}`, ...extra, '-f', APPLY]);
const forward = (url) => {
  const r = apply(url);
  if (r.status !== 0) { console.error((r.stderr || '') + (r.stdout || '')); process.exit(1); }
};

// ---- generator ---------------------------------------------------------------------------------------------------------------------------------
const FUNCS = `select p.oid::regprocedure::text as sig, pg_get_function_identity_arguments(p.oid) as idargs, p.pronamespace::regnamespace::text as ns, p.proname,
       md5(p.prosrc || '|' || coalesce(p.proconfig::text, '') || '|' || p.prosecdef::text || '|' || p.provolatile::text || '|' || pg_get_function_arguments(p.oid) || '|' || pg_get_function_result(p.oid)) as body_md5,
       md5(p.prosrc) as src_md5, coalesce(p.proacl::text, '') as acl_text,
       coalesce((select string_agg(a.grantee::regrole::text, ',' order by a.grantee::regrole::text) from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee <> p.proowner and a.privilege_type = 'EXECUTE'), '') as grantees,
       pg_get_functiondef(p.oid) as def
  from pg_proc p where p.pronamespace in ('public'::regnamespace, 'regulatory'::regnamespace) and p.prokind = 'f' order by 1`;
const funcs = (url) => {
  const out = q(url, `select jsonb_agg(to_jsonb(f)) from (${FUNCS}) f`);
  // code-point order, independent of the server's collation (the hosted PostgreSQL containers use a different locale from the local ones)
  return new Map(JSON.parse(out).sort((a, b) => (a.sig < b.sig ? -1 : a.sig > b.sig ? 1 : 0)).map((f) => [f.sig, f]));
};
const gen = (pre, post, oldDefs) => {
  const restore = [], drop = [];
  const PAIRS = ['eaushadhi_qc_preparation_review', 'eaushadhi_qc_readiness', 'eaushadhi_qc_prep_projection'];
  const isStudy = (f) => PAIRS.some((b) => f.proname === b + '_study_v1');
  for (const [sig, f] of post) if (!pre.has(sig) && !isStudy(f)) drop.push(f);
  for (const [sig, f] of pre) { const p = post.get(sig); if (!p || p.body_md5 !== f.body_md5 || p.acl_text !== f.acl_text) restore.push(f); }
  const lines = [];
  lines.push(`-- E-Aushadhi canonical documents STAGE 1: PRE-DATA-STATE rollback (generated by scripts/eaushadhi-server-canonical-rollback.mjs --write; do not edit by hand).`);
  lines.push(`-- Restores the production pre-image of every object migration ${VER} replaced or altered, drops every object it added, deletes the migration's own backfill rows and its ledger row,`);
  lines.push(`-- and REFUSES to run once any canonical record exists beyond that backfill (see the ROLLBACK BOUNDARY in docs/eaushadhi/CANONICAL_DOCUMENTS_STAGE1_RECEIPT_20261225.md).`);
  lines.push(`-- Single transaction. Restore the previous Edge verifier source AFTER this script succeeds (receipt section 5). After the boundary use roll-forward, never this script.`);
  lines.push(`begin;`, `set local lock_timeout = '10s';`, `set local statement_timeout = '5min';`);
  lines.push(`do $guard$
declare v_t0 timestamptz; v_n bigint; v_m bigint;
begin
  if to_regclass('regulatory.eaushadhi_qc_entry_head') is null then
    raise exception 'ROLLBACK_REFUSED: the Stage 1 migration is not applied' using errcode = '55000'; end if;
  lock table regulatory.eaushadhi_qc_preparation, regulatory.eaushadhi_qc_report_reservation, regulatory.eaushadhi_qc_report_event, regulatory.eaushadhi_qc_study_identity,
    regulatory.eaushadhi_qc_entry_designation_log, regulatory.eaushadhi_qc_entry_head, regulatory.eaushadhi_product_study_counter, regulatory.document_asset in share row exclusive mode;
  -- the migration's own backfill happened in ONE transaction: every backfilled row carries the same timestamp
  select min(allocated_at) into v_t0 from regulatory.eaushadhi_qc_study_identity;
  if exists (select 1 from regulatory.eaushadhi_qc_study_identity where allocated_at <> v_t0) then
    raise exception 'ROLLBACK_REFUSED: a study identity was allocated after the migration (a new preparation exists); roll forward instead' using errcode = '55000'; end if;
  select count(*) into v_n from regulatory.eaushadhi_qc_preparation; select count(*) into v_m from regulatory.eaushadhi_qc_study_identity;
  if v_n <> v_m or exists (select 1 from regulatory.eaushadhi_qc_preparation where v_t0 is not null and created_at >= v_t0) then
    raise exception 'ROLLBACK_REFUSED: preparations exist that the migration did not backfill; roll forward instead' using errcode = '55000'; end if;
  if exists (select 1 from regulatory.eaushadhi_qc_entry_designation_log where designation_seq <> 1 or designated_at <> v_t0
             or reason <> 'Initial designation of the existing preparation by the canonical-documents migration')
     or exists (select 1 from regulatory.eaushadhi_qc_entry_head where designation_seq <> 1) then
    raise exception 'ROLLBACK_REFUSED: the designation has been changed after the migration; roll forward instead' using errcode = '55000'; end if;
  if exists (select 1 from regulatory.eaushadhi_product_study_counter c where c.last_study_no <> (select count(*) from regulatory.eaushadhi_qc_study_identity i where i.product_id = c.product_id)) then
    raise exception 'ROLLBACK_REFUSED: a study number was allocated after the migration; roll forward instead' using errcode = '55000'; end if;
  if exists (select 1 from regulatory.eaushadhi_qc_report_reservation where document_kind = 'STABILITY_REPORT' and naming_epoch <> 1) then
    raise exception 'ROLLBACK_REFUSED: a stability-report reservation under the new naming exists; roll forward instead' using errcode = '55000'; end if;
  if exists (select 1 from regulatory.eaushadhi_qc_report_reservation r where r.document_kind = 'APPROVED_PRODUCT_COPY'
              and (r.status <> 'REGISTERED' or r.integrity_status <> 'UNVERIFIED_BYTES' or r.verified_sha256 is not null or r.bytes_checked_at is not null or r.reserved_at <> r.registered_at
                   or r.reserved_at >= v_t0
                   or (select count(*) from regulatory.eaushadhi_qc_report_event e where e.reservation_id = r.reservation_id) <> 1
                   or exists (select 1 from regulatory.eaushadhi_qc_report_event e where e.reservation_id = r.reservation_id and (e.event_type <> 'REGISTERED' or e.event_payload->>'source' is distinct from 'canonical-documents-stage1-backfill')))) then
    raise exception 'ROLLBACK_REFUSED: an approved-copy reservation exists beyond the migration backfill or has been verified; roll forward instead' using errcode = '55000'; end if;
  if exists (select 1 from regulatory.document_asset a join regulatory.eaushadhi_qc_report_reservation r on r.document_asset_id = a.id
              where r.document_kind = 'APPROVED_PRODUCT_COPY' and a.generation_status <> 'SOURCE') then
    raise exception 'ROLLBACK_REFUSED: an approved copy has been verified; roll forward instead' using errcode = '55000'; end if;
  if to_regclass('supabase_migrations.schema_migrations') is not null then
    execute 'select count(*) from supabase_migrations.schema_migrations where version > ''${VER}''' into v_n;
    if v_n > 0 then raise exception 'ROLLBACK_REFUSED: later migrations are registered in the ledger; roll forward instead' using errcode = '55000'; end if;
    execute 'select count(*) from supabase_migrations.schema_migrations where version = ''${VER}''' into v_n;
    if v_n <> 1 then raise exception 'ROLLBACK_REFUSED: the ledger does not carry exactly one row for ${VER}' using errcode = '55000'; end if;
  end if;
end $guard$;`);
  lines.push(`-- 1. triggers on existing tables`, `drop trigger if exists eaushadhi_document_asset_evidence_guard on regulatory.document_asset;`, `drop trigger if exists eaushadhi_qc_report_reservation_epoch_guard on regulatory.eaushadhi_qc_report_reservation;`, `drop trigger if exists eaushadhi_canonical_freeze_worker_run_guard on regulatory.eaushadhi_worker_run;`, `drop trigger if exists eaushadhi_canonical_freeze_composition_run_guard on regulatory.eaushadhi_composition_run;`);
  lines.push(`-- 2. the migration's own approved-copy backfill rows (events first), then restore the vocabulary and constraints from the pre-image`);
  lines.push(`delete from regulatory.eaushadhi_qc_report_event where reservation_id in (select reservation_id from regulatory.eaushadhi_qc_report_reservation where document_kind = 'APPROVED_PRODUCT_COPY');`);
  lines.push(`delete from regulatory.eaushadhi_qc_report_reservation where document_kind = 'APPROVED_PRODUCT_COPY';`);
  lines.push(`alter table regulatory.document_asset drop constraint document_asset_type_check;`);
  lines.push(`update regulatory.document_asset set document_type = 'QC_TEST_REPORT' where document_type = 'STABILITY_REPORT';`);
  lines.push(`alter table regulatory.document_asset add constraint document_asset_type_check ${oldDefs.type};`);
  lines.push(`alter table regulatory.product_document drop constraint product_document_purpose_check;`, `alter table regulatory.product_document add constraint product_document_purpose_check ${oldDefs.purpose};`);
  lines.push(`alter table regulatory.eaushadhi_qc_evidence_binding drop constraint eaushadhi_qc_evidence_binding_verified_size_bytes_check;`);
  lines.push(`alter table regulatory.eaushadhi_qc_evidence_binding add constraint eaushadhi_qc_evidence_binding_verified_size_bytes_check ${oldDefs.size};`);
  lines.push(`drop index regulatory.qc_doc_approved_copy_version_uk;`);
  for (const c of ['eaushadhi_qc_report_reservation_expected_file_name_check', 'eaushadhi_qc_report_reservation_kind_shape_check', 'eaushadhi_qc_report_reservation_naming_epoch_check', 'eaushadhi_qc_report_reservation_document_kind_check'])
    lines.push(`alter table regulatory.eaushadhi_qc_report_reservation drop constraint ${c};`);
  lines.push(`alter table regulatory.eaushadhi_qc_report_reservation drop column document_kind, drop column naming_epoch;`);
  lines.push(`alter table regulatory.eaushadhi_qc_report_reservation alter column preparation_id set not null, alter column preparation_row_version set not null;`);
  lines.push(`alter table regulatory.eaushadhi_qc_report_reservation add constraint eaushadhi_qc_report_reservation_expected_file_name_check ${oldDefs.fname};`);
  lines.push(`-- 3. the added tables (their triggers, policies and constraints go with them), then the added unique constraint on the preparation`);
  for (const t of ['eaushadhi_qc_entry_head', 'eaushadhi_qc_entry_designation_log', 'eaushadhi_qc_study_identity', 'eaushadhi_product_study_counter', 'eaushadhi_canonical_freeze']) lines.push(`drop table regulatory.${t};`);
  lines.push(`alter table regulatory.eaushadhi_qc_preparation drop constraint eaushadhi_qc_preparation_id_product_uk;`);
  // the readiness view reads the one canonical N/A determination after the migration. It is restored FIRST, pointing at the (still renamed) original readiness function,
  // so the dispatcher can then be dropped and the original renamed back; once renamed back the view text equals the pre-image exactly.
  const vname = 'regulatory.eaushadhi_qc_readiness_v1(';
  if (oldDefs.view.split(vname).length !== 2) throw new Error('pre-image view does not call the readiness function exactly once');
  lines.push(`-- 3b. the programme readiness view returns to its production definition (bound to the original readiness function, which is renamed back in step 4)`);
  // the migration dropped the support-document functions and the view's support columns: the dropped functions return FIRST (the old view calls one of them), then the view is
  // dropped and recreated (a view cannot regain columns in the middle), its one row-typed dependent function being dropped and restored with the other replaced functions below
  const missing = restore.filter((f) => !post.has(f.sig)); const missingSigs = new Set(missing.map((f) => f.sig));
  lines.push(`set local check_function_bodies = off;`);
  for (const f of missing) {
    lines.push(f.def.trim().replace(/;?\s*$/, ';'), `revoke all on function ${f.ns}.${f.proname}(${f.idargs}) from public, anon, authenticated, service_role;`);
    for (const g of f.grantees.split(',').filter(Boolean)) lines.push(`grant execute on function ${f.ns}.${f.proname}(${f.idargs}) to ${g === '-' ? 'public' : g};`);
  }
  lines.push(`drop function regulatory.eaushadhi_readiness_json_v1(regulatory.v_eaushadhi_server_readiness_v1);`, `drop view regulatory.v_eaushadhi_server_readiness_v1;`);
  lines.push(`create view regulatory.v_eaushadhi_server_readiness_v1 as\n${oldDefs.view.trim().replace(vname, 'regulatory.eaushadhi_qc_readiness_study_v1(').replace(/;?\s*$/, ';')}`);
  lines.push(`revoke all on regulatory.v_eaushadhi_server_readiness_v1 from public, anon, authenticated;`, `grant all on regulatory.v_eaushadhi_server_readiness_v1 to postgres;`, `grant select, insert, update, delete on regulatory.v_eaushadhi_server_readiness_v1 to service_role;`);
  lines.push(`-- 4. functions the migration added. The three renamed originals are renamed BACK (not dropped and recreated): the readiness view holds a dependency on the renamed function by identity.`);
  for (const b of PAIRS) { const o = pre.get([...pre.keys()].find((k) => pre.get(k).proname === b + '_v1')); lines.push(`drop function ${o.ns}.${o.proname}(${o.idargs});`, `alter function ${o.ns}.${b}_study_v1(${o.idargs}) rename to ${o.proname};`); }
  for (const f of drop) lines.push(`drop function ${f.ns}.${f.proname}(${f.idargs});`);
  lines.push(`-- 5. functions the migration replaced or re-granted: pre-image body and ACL`);
  lines.push(`set local check_function_bodies = off;`);
  for (const f of restore) {
    lines.push(f.def.trim().replace(/;?\s*$/, ';'));
    lines.push(`revoke all on function ${f.ns}.${f.proname}(${f.idargs}) from public, anon, authenticated, service_role;`);
    for (const g of f.grantees.split(',').filter(Boolean)) lines.push(`grant execute on function ${f.ns}.${f.proname}(${f.idargs}) to ${g === '-' ? 'public' : g};`);
  }
  lines.push(`-- 6. ledger`);
  lines.push(`do $led$ begin if to_regclass('supabase_migrations.schema_migrations') is not null then delete from supabase_migrations.schema_migrations where version = '${VER}'; end if; end $led$;`);
  lines.push(`-- 7. post-conditions: every restored function equals the pre-image, nothing added remains`);
  lines.push(`do $post$ declare r record; begin`);
  lines.push(`  for r in select * from (values ${restore.map((f) => `('${f.ns}', '${f.proname}', '${f.idargs.replace(/'/g, "''")}', '${f.src_md5}')`).join(',\n    ')}) t(ns, fn, idargs, src_md5) loop`);
  lines.push(`    if not exists (select 1 from pg_proc p where p.pronamespace = r.ns::regnamespace and p.proname = r.fn and pg_get_function_identity_arguments(p.oid) = r.idargs and md5(p.prosrc) = r.src_md5) then`);
  lines.push(`      raise exception 'ROLLBACK_POSTCONDITION: % % does not equal the pre-image', r.ns, r.fn; end if; end loop;`);
  lines.push(`  if to_regclass('regulatory.eaushadhi_qc_entry_head') is not null or exists (select 1 from information_schema.columns where table_schema = 'regulatory' and table_name = 'eaushadhi_qc_report_reservation' and column_name in ('document_kind','naming_epoch')) then`);
  lines.push(`    raise exception 'ROLLBACK_POSTCONDITION: Stage 1 objects remain'; end if;`);
  lines.push(`  if exists (select 1 from regulatory.document_asset where document_type = 'STABILITY_REPORT') then raise exception 'ROLLBACK_POSTCONDITION: relabelled assets remain'; end if;`);
  lines.push(`end $post$;`);
  lines.push(`commit;`);
  return lines.join('\n') + '\n';
};

// ---- main ----------------------------------------------------------------------------------------------------------------------------------------
const pre = build();
const preSnap = snapshot(pre);
const preFuncs = funcs(pre);
const oldDefs = {
  type: q(pre, `select pg_get_constraintdef(oid) from pg_constraint where conname = 'document_asset_type_check'`),
  purpose: q(pre, `select pg_get_constraintdef(oid) from pg_constraint where conname = 'product_document_purpose_check'`),
  size: q(pre, `select pg_get_constraintdef(oid) from pg_constraint where conname = 'eaushadhi_qc_evidence_binding_verified_size_bytes_check'`),
  fname: q(pre, `select pg_get_constraintdef(oid) from pg_constraint where conname = 'eaushadhi_qc_report_reservation_expected_file_name_check'`),
  view: q(pre, `select pg_get_viewdef('regulatory.v_eaushadhi_server_readiness_v1'::regclass)`).replace(/\r\n/g, '\n'),
};
{ // the apply script refuses before any change: a moved ledger tip, and (after the first success below) a second apply
  const before = q(pre, LEDGER_FP);
  const r = apply(pre, ['-v', 'expected_tip=20261224150000']);
  if (r.status !== 0 && (r.stderr || '').includes('ATOMIC_APPLY_REFUSED: ledger tip') && q(pre, LEDGER_FP) === before && q(pre, `select to_regclass('regulatory.eaushadhi_canonical_freeze') is null`) === 't') ok('apply refused on a moved ledger tip, nothing changed'); else fail('apply did not refuse a moved ledger tip');
}
{ // a failing migration leaves neither the objects nor the ledger row
  const broken = sqlFile(fs.readFileSync(path.join(migDir, MIG), 'utf8') + '\nselect 1/0;\n');
  const before = q(pre, LEDGER_FP);
  const r = apply(pre, ['-v', `mig_file=${broken.replaceAll('\\', '/')}`]);
  if (r.status !== 0 && (r.stderr || '').includes('division by zero') && q(pre, LEDGER_FP) === before && q(pre, `select to_regclass('regulatory.eaushadhi_canonical_freeze') is null`) === 't') ok('a failing migration rolls back atomically with its ledger row'); else fail('a failing migration was not atomic');
}
forward(pre);
{ const r = apply(pre, ['-v', 'expected_tip=20261226100000']); if (r.status !== 0 && (r.stderr || '').includes('already registered')) ok('a second apply is refused'); else fail('a second apply was not refused'); }
const post1 = snapshot(pre);
const postFuncs = funcs(pre);
if (post1.catalog === preSnap.catalog) fail('forward migration changed nothing');
else ok('forward migration (strict production drift guard active) applied and registered; catalog differs from the pre-image');
const generated = gen(preFuncs, postFuncs, oldDefs);
if (write) { fs.mkdirSync(path.dirname(outFile), { recursive: true }); fs.writeFileSync(outFile, generated); console.log(`wrote ${path.relative(root, outFile)} (${generated.length} bytes, sha256 ${createHash('sha256').update(generated).digest('hex')})`); }
if (!fs.existsSync(outFile)) { console.error('rollback script missing: run with --write'); process.exit(1); }
const committed = fs.readFileSync(outFile, 'utf8');
if (major === 17) { if (committed.replace(/\r\n/g, '\n') === generated) ok('committed rollback script equals the regenerated script (PostgreSQL 17 deparse)'); else { fail('committed rollback script differs from the regenerated script; run --write'); const a = committed.replace(/\r\n/g, '\n').split('\n'), b = generated.split('\n'); const k = a.findIndex((l, i) => l !== b[i]); console.error(`    first difference at line ${k + 1}:\n    committed: ${JSON.stringify((a[k] || "").slice(0, 200))}\n    generated: ${JSON.stringify((b[k] || "").slice(0, 200))}`); } }
else console.log(`note: script/regeneration equality is checked on PostgreSQL 17 only (this server is ${major}); the committed script is executed below`);
const rb = (url) => tryRun(url, outFile);

// refusal scenarios, each in a transaction that is never committed (the rollback script's refusal aborts it)
const refusal = (name, setupSql, expect) => {
  const before = snapshot(pre);
  // the scenarios create records the freeze would refuse (that is proven in suite 24); the freeze row is thawed inside the never-committed transaction only
  const thaw = `set local session_replication_role = replica;\nupdate regulatory.eaushadhi_canonical_freeze set frozen = false, lifted_at = now(), lifted_note = 'rehearsal scenario set-up only';\nset local session_replication_role = origin;`;
  const r = tryRun(pre, sqlFile(`begin;\n${thaw}\n${setupSql}\nselect test.logout();\n\\i ${outFile.replace(/\\/g, '/')}\n`));
  const msg = (r.stderr || '') + (r.stdout || '');
  if (r.status !== 0 && msg.includes(expect)) ok(`refused: ${name}`); else fail(`NOT refused as expected (${name}): ${msg.slice(0, 300)}`);
  same(`refusal left no trace: ${name}`, JSON.stringify(snapshot(pre)), JSON.stringify(before));
};
const editor = `select test.login(test.u('editor'));`;
refusal('a new preparation exists', `insert into regulatory.controlled_term(domain_code, code, label) values ('QC_PROTOCOL','NOT_APPLICABLE','Not applicable') on conflict do nothing;\nselect id as tid from regulatory.controlled_term where domain_code='QC_PROTOCOL' and code='NOT_APPLICABLE' \\gset\n${editor}\nselect public.rpc_eaushadhi_qc_preparation_save_v1(null, 301, 'NEW', 0, jsonb_build_object('testing_protocol_term_id', :tid));`, 'a new preparation exists');
refusal('the designation was changed', `select preparation_id as pid from regulatory.eaushadhi_qc_study_identity where product_id = 301 and study_no = 2 \\gset\n${editor}\nselect public.rpc_eaushadhi_qc_designate_entry_preparation_v1(301, :'pid', 1, 'supersession after the migration');`, 'the designation has been changed');
refusal('a new report reservation exists', `select preparation_id as pid, row_version as rv from regulatory.eaushadhi_qc_preparation where product_id = 262 \\gset\n${editor}\nselect public.rpc_eaushadhi_qc_report_reserve_v1(262, :'pid', :rv);`, 'a stability-report reservation under the new naming');
refusal('a new approved-copy reservation exists', `${editor}\nselect public.rpc_eaushadhi_approved_copy_reserve_v1(301, 0);`, 'beyond the migration backfill');
refusal('an approved copy has been verified', `select regulatory.eaushadhi_qc_report_record_byte_check_v1((select reservation_id from regulatory.eaushadhi_qc_report_reservation where document_kind = 'APPROVED_PRODUCT_COPY' limit 1), test.u('editor'),
  (select o.id from storage.objects o join regulatory.document_asset a on a.storage_path = o.name where a.storage_path like 'approved-product-copy/262/%'), 'v-approved', (select content_sha256 from regulatory.document_asset where storage_path like 'approved-product-copy/262/%'), 904982, true);`, 'has been verified');
refusal('a later migration is in the ledger', `insert into supabase_migrations.schema_migrations(version, name) values ('20261227090000', 'someone_elses_later_migration');`, 'later migrations are registered');

// rollback proper
const r1 = rb(pre);
if (r1.status !== 0) { fail('rollback failed: ' + (r1.stderr || '').slice(0, 600)); }
else {
  ok('rollback executed');
  const back = snapshot(pre);
  same('catalog (functions + ACLs, tables, constraints, indexes, triggers, policies, views) equals the pre-image exactly', back.catalog, preSnap.catalog);
  same('every row of every table equals the pre-image exactly (document_type restored, backfill removed)', back.rows, preSnap.rows);
  same('storage objects untouched', back.storage, preSnap.storage);
  same('migration ledger equals the pre-image (only the Stage 1 row removed)', back.ledger, preSnap.ledger);
  const again = rb(pre);
  if (again.status !== 0 && /not applied/.test(again.stderr || '')) ok('a second rollback is refused (migration not applied)'); else fail('second rollback was not refused');
  // re-application
  forward(pre);
  const post2 = snapshot(pre);
  same('re-application yields the same catalog as the first application', post2.catalog, post1.catalog);
  same('re-application leaves the same ledger as the first application', post2.ledger, post1.ledger);
  if (post2.rows.split('\n').length !== post1.rows.split('\n').length) fail('row-set shape differs after re-application');
  const chk = q(pre, `select (select count(*) from regulatory.eaushadhi_qc_entry_head) || ':' || (select count(*) from regulatory.eaushadhi_qc_report_reservation where document_kind = 'APPROVED_PRODUCT_COPY') || ':' || (regulatory.eaushadhi_qc_evidence_recheck_v1((select preparation_id from regulatory.eaushadhi_qc_preparation where product_id = 262 limit 1))->>'valid')`);
  if (chk === '2:1:true') ok('after re-application: backfill present and 262 evidence still verifies'); else fail('re-application state unexpected: ' + chk);
  // rollback once more from the re-applied state, proving repeatability
  const r2 = rb(pre);
  if (r2.status === 0) same('second rollback also restores the pre-image exactly', snapshot(pre).catalog + snapshot(pre).rows, preSnap.catalog + preSnap.rows); else fail('second rollback failed: ' + (r2.stderr || '').slice(0, 400));
}

if (bad) { console.error(`RESULT: FAIL (${bad})`); process.exit(1); }
console.log(`RESULT: PASS (PostgreSQL ${major}: forward, rollback, exact pre-image restoration, re-application, boundary refusals)`);
