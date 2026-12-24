#!/usr/bin/env node
// EA-NATIVE-PREP rehearsal of the ATOMIC production apply (scripts/eaushadhi-sql/native-preparation-atomic-apply.sql) on DISPOSABLE PostgreSQL only
// (EAUSHADHI_TEST_PG_URL, same refusal rules as the regression runner). Builds the production-faithful PRE catalog plus a supabase_migrations ledger,
// then proves: success (migration + ledger row together), duplicate-version refusal, refusal on ledger-tip drift and on pre-image drift (nothing applied),
// rollback of BOTH on a failing migration, and rollback of the already-applied migration when the ledger registration itself fails.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyTarget, CATALOG_MARKER_SQL, isDisposableCatalog, DB_NAME_RE } from './eaushadhi-server-runner-safety.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const testDir = path.join(root, 'supabase', 'tests', 'eaushadhi');
const migDir = path.join(root, 'supabase', 'migrations');
const applySql = path.join(root, 'scripts', 'eaushadhi-sql', 'native-preparation-atomic-apply.sql');
const fpSql = path.join(root, 'scripts', 'eaushadhi-sql', 'native-preparation-image-fingerprint.sql');
const MIG = '20261223210000_eaushadhi_native_manual_preparation.sql';
const rollbackSql = path.join(root, 'docs', 'eaushadhi', 'native-preparation-rollback', 'rollback_to_pre_image_pre_data_only.sql');
const adminUrl = process.env.EAUSHADHI_TEST_PG_URL;
const refuse = (m) => { console.error('REFUSED: ' + m); process.exit(2); };
{ const t = classifyTarget(adminUrl, process.env); if (!t.ok) refuse(t.reason); }
const psql = (url, args) => spawnSync('psql', [url, '-X', '-q', ...args], { encoding: 'utf8', cwd: root, maxBuffer: 256 * 1024 * 1024 });
const id = psql(adminUrl, ['-At', '-c', CATALOG_MARKER_SQL]);
if (id.status !== 0 || !isDisposableCatalog(id.stdout)) refuse('target is not a plain disposable cluster');
const m = adminUrl.match(/^([a-z]+:\/\/[^/?]*)(\/[^?]*)?(\?.*)?$/i);
let bad = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' :: ' + detail}`); if (!ok) bad++; };
const sh = (url, sql) => (psql(url, ['-At', '-v', 'ON_ERROR_STOP=1', '-c', sql]).stdout || '').replace(/\r/g, '').trim();

const dbs = [];
process.on('exit', () => { if (!process.env.EAUSHADHI_KEEP_DB) for (const d of dbs) psql(adminUrl, ['-c', `drop database if exists ${d} with (force)`]); });
function build() {
  const db = 'eaushadhi_reg_' + randomBytes(4).toString('hex');
  if (!DB_NAME_RE.test(db)) refuse('unexpected database name');
  if (psql(adminUrl, ['-c', `create database ${db}`]).status !== 0) refuse('cannot create database');
  dbs.push(db);
  const url = `${m[1]}/${db}${m[3] || ''}`;
  const run = (f) => { const r = psql(url, ['-v', 'ON_ERROR_STOP=1', '-v', `conn=${url}`, '-f', f]); if (r.status !== 0) { console.error(r.stderr); process.exit(1); } };
  run(path.join(testDir, '00_fixture.sql'));
  for (const f of ['20261221120000_eaushadhi_server_final_projection.sql', '20261221120100_eaushadhi_anon_rpc_execute_hardening.sql',
    '20261221150000_eaushadhi_extend_product_readiness_document_detail.sql', '20261221160000_eaushadhi_canonical_uniqueness_and_integrity_resilience.sql']) run(path.join(migDir, f));
  run(path.join(testDir, 'fixtures', 'native_prep_baseline_20261223.sql'));
  // the production ledger shape (columns, primary key, unique idempotency key) with the four most recent entries
  const r = psql(url, ['-v', 'ON_ERROR_STOP=1', '-c', `create schema if not exists supabase_migrations;
    create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text, created_by text, idempotency_key text unique, rollback text[]);
    insert into supabase_migrations.schema_migrations(version, name) values ('20261221160000','x1'),('20261223120000','x2'),('20261223183000','x3'),('20261223193000','x4');`]);
  if (r.status !== 0) { console.error(r.stderr); process.exit(1); }
  return url;
}
// digests exactly as the production capture computes them
const inner = (() => { const b = fs.readFileSync(fpSql, 'utf8').split('\n').filter((l) => !l.startsWith('--')).join('\n'); return b.slice(b.indexOf('from (') + 6, b.lastIndexOf(') x')); })();
const digests = (url) => { const rows = sh(url, `select kind || '=' || md5(string_agg(obj || '|' || fp, E'\\n' order by obj)) from (${inner}) y group by kind`).split('\n'); const o = {}; for (const r of rows) { const [k, v] = r.split('='); o[k] = v; } return o; };
const apply = (url, d, extra = [], file = path.join(migDir, MIG)) => psql(url, ['-v', 'ON_ERROR_STOP=1', '-v', `mig_file=${file}`, '-v', `exp_function=${d.function}`, '-v', `exp_policy=${d.policy}`, '-v', `exp_table=${d.table}`,
  '-v', `exp_trigger=${d.trigger}`, '-v', `exp_view=${d.view}`, ...extra, '-f', applySql]);
const ledger = (url) => sh(url, `select count(*) || ':' || coalesce(max(version),'') from supabase_migrations.schema_migrations`);
const applied = (url) => sh(url, `select (to_regclass('regulatory.eaushadhi_responsibility_setting') is not null)::text || ',' || (to_regprocedure('public.rpc_eaushadhi_require_responsibility_v1(text)') is not null)::text`);

// 1 success
{
  const url = build(); const d = digests(url);
  check('pre-image has the five digest kinds', Object.keys(d).length === 5, JSON.stringify(d));
  const before = ledger(url);
  const r = apply(url, d);
  check('success: exit 0 and COMMITTED message', r.status === 0 && /COMMITTED/.test(r.stdout || ''), (r.stderr || '') + (r.stdout || ''));
  check('success: ledger has exactly one new row, tip is the migration', before === '4:20261223193000' && ledger(url) === '5:20261223210000', `${before} -> ${ledger(url)}`);
  check('success: migration objects exist', applied(url) === 'true,true', applied(url));
  check('success: ledger row carries version and name only', sh(url, `select version||'|'||name||'|'||coalesce(statements::text,'null')||'|'||coalesce(created_by,'null') from supabase_migrations.schema_migrations where version='20261223210000'`) === '20261223210000|eaushadhi_native_manual_preparation|null|null');
  check('success: responsibility enforcement is OFF', sh(url, `select regulatory.eaushadhi_responsibility_enforced_v1()::text`) === 'false');
  // 2 duplicate version
  const post = sh(url, `select md5(string_agg(version||coalesce(name,''), ',' order by version)) from supabase_migrations.schema_migrations`);
  const again = apply(url, d);
  check('duplicate-version: refused before any change', again.status !== 0 && /ATOMIC_APPLY_REFUSED: migration 20261223210000 is already registered/.test(again.stderr || ''), again.stderr);
  check('duplicate-version: ledger unchanged', ledger(url) === '5:20261223210000' && post === sh(url, `select md5(string_agg(version||coalesce(name,''), ',' order by version)) from supabase_migrations.schema_migrations`));
  // a plain duplicate insert is also refused by the ledger primary key
  const dup = psql(url, ['-v', 'ON_ERROR_STOP=1', '-c', `insert into supabase_migrations.schema_migrations(version,name) values ('20261223210000','dup')`]);
  check('duplicate-version: primary key refuses a second row', dup.status !== 0 && /duplicate key/.test(dup.stderr || ''));
}
// 3 tip drift and pre-image drift: nothing applied
{
  const url = build(); const d = digests(url);
  sh(url, `insert into supabase_migrations.schema_migrations(version,name) values ('20261223194500','later')`);
  const r = apply(url, d);
  check('ledger-tip drift: refused, nothing applied', r.status !== 0 && /ledger tip is 20261223194500/.test(r.stderr || '') && applied(url) === 'false,false', r.stderr);
  const url2 = build(); const d2 = digests(url2);
  const r2 = apply(url2, { ...d2, table: 'f'.repeat(32) });
  check('pre-image drift (wrong digest): refused, nothing applied', r2.status !== 0 && /pre-image drift in kind table/.test(r2.stderr || '') && applied(url2) === 'false,false' && ledger(url2) === '4:20261223193000', r2.stderr);
  const url3 = build(); const d3 = digests(url3);
  sh(url3, `alter table regulatory.eaushadhi_role_grant add column drift_probe int`);
  const r3 = apply(url3, d3);
  check('pre-image drift (real catalog change): refused, nothing applied', r3.status !== 0 && /pre-image drift in kind table/.test(r3.stderr || '') && applied(url3) === 'false,false', r3.stderr);
}
// 4 failing migration: both roll back
{
  const url = build(); const d = digests(url);
  const bad1 = path.join(os.tmpdir(), 'ea_bad_' + randomBytes(3).toString('hex') + '.sql');
  fs.writeFileSync(bad1, fs.readFileSync(path.join(migDir, MIG), 'utf8') + '\nselect 1/0;\n');
  const r = apply(url, d, [], bad1);
  check('failing migration: psql stops with an error', r.status !== 0 && /division by zero/.test(r.stderr || ''), r.stderr);
  check('failing migration: migration and ledger row both rolled back', applied(url) === 'false,false' && ledger(url) === '4:20261223193000', `${applied(url)} ${ledger(url)}`);
  check('failing migration: no COMMITTED message', !/COMMITTED/.test(r.stdout || ''));
  fs.unlinkSync(bad1);
}
// 5 ledger registration fails after the migration applied: the migration rolls back too
{
  const url = build(); const d = digests(url);
  sh(url, `create function public.ea_block_ledger() returns trigger language plpgsql as $$ begin raise exception 'ledger write refused (rehearsal)'; end $$`);
  sh(url, `create trigger ea_block_ledger before insert on supabase_migrations.schema_migrations for each row when (new.version = '20261223210000') execute function public.ea_block_ledger()`);
  const r = apply(url, d);
  check('ledger-registration failure: error surfaced', r.status !== 0 && /ledger write refused/.test(r.stderr || ''), r.stderr);
  check('ledger-registration failure: the already-applied migration is rolled back', applied(url) === 'false,false' && ledger(url) === '4:20261223193000', `${applied(url)} ${ledger(url)}`);
}
// 6 the historical ledger must be exactly unchanged: a write to any other ledger row during the transaction is refused and everything rolls back
{
  const url = build(); const d = digests(url);
  sh(url, `create function public.ea_touch_history() returns trigger language plpgsql as $$ begin update supabase_migrations.schema_migrations set name = 'tampered' where version = '20261223120000'; return new; end $$`);
  sh(url, `create trigger ea_touch_history after insert on supabase_migrations.schema_migrations for each row when (new.version = '20261223210000') execute function public.ea_touch_history()`);
  const r = apply(url, d);
  check('historical ledger tamper: refused by the postcondition', r.status !== 0 && /the historical ledger changed/.test(r.stderr || ''), r.stderr);
  check('historical ledger tamper: migration, new row and the tamper all rolled back', applied(url) === 'false,false' && ledger(url) === '4:20261223193000' && sh(url, `select name from supabase_migrations.schema_migrations where version='20261223120000'`) === 'x2');
}
// 7 rollback is atomic with the removal of the one ledger row, and returns the exact pre-image
{
  const url = build(); const d = digests(url);
  check('rollback case: apply succeeds', apply(url, d).status === 0);
  const hist = sh(url, `select md5(string_agg(version||coalesce(name,''), ',' order by version)) from supabase_migrations.schema_migrations where version <> '20261223210000'`);
  const rb = psql(url, ['-v', 'ON_ERROR_STOP=1', '-f', rollbackSql]);
  check('rollback: exit 0', rb.status === 0, rb.stderr);
  const dd = digests(url);
  check('rollback: every object kind digest equals the pre-image', JSON.stringify(dd) === JSON.stringify(d), JSON.stringify(dd));
  check('rollback: the one new ledger row is removed and nothing else', ledger(url) === '4:20261223193000' && hist === sh(url, `select md5(string_agg(version||coalesce(name,''), ',' order by version)) from supabase_migrations.schema_migrations`));
  // rollback must roll back the object changes too when the ledger deletion cannot happen
  const url2 = build(); const d2 = digests(url2);
  apply(url2, d2);
  sh(url2, `create function public.ea_keep() returns trigger language plpgsql as $$ begin return null; end $$`);
  sh(url2, `create trigger ea_keep before delete on supabase_migrations.schema_migrations for each row execute function public.ea_keep()`);
  const rb2 = psql(url2, ['-v', 'ON_ERROR_STOP=1', '-f', rollbackSql]);
  check('rollback: a ledger deletion that does not happen aborts the whole rollback', rb2.status !== 0 && /ROLLBACK_LEDGER/.test(rb2.stderr || '') && applied(url2) === 'true,true' && ledger(url2) === '5:20261223210000', `${rb2.stderr} ${applied(url2)} ${ledger(url2)}`);
}
if (bad) { console.error(`RESULT: FAIL (${bad})`); process.exit(1); }
console.log('RESULT: PASS (atomic apply: success, duplicate refusal, drift refusals and both rollback paths)');
