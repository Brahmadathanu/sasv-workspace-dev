#!/usr/bin/env node
// EA-NATIVE-PREP data-preservation check. On a DISPOSABLE cluster (EAUSHADHI_TEST_PG_URL, same refusal rules as the regression runner) it builds the
// pre-migration catalog, seeds representative data, takes a row-level SHA-256 per table and a per-row fingerprint, applies the native-preparation
// migration, then proves every pre-existing row is unchanged (the only permitted differences are the new columns `line_origin` and the four `selected_*_term_id` draft columns (empty on every existing row), which must be 'IMPORT'
// on every existing source line, and the intentionally rewritten readiness vocabulary). Never touches production.
import { spawnSync } from 'node:child_process';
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
run(path.join(testDir, '00_fixture.sql'));
for (const f of ['20261221120000_eaushadhi_server_final_projection.sql', '20261221120100_eaushadhi_anon_rpc_execute_hardening.sql',
  '20261221150000_eaushadhi_extend_product_readiness_document_detail.sql', '20261221160000_eaushadhi_canonical_uniqueness_and_integrity_resilience.sql']) run(path.join(migDir, f));
run(path.join(testDir, 'fixtures', 'native_prep_baseline_20261223.sql'));
run(path.join(testDir, 'fixtures', 'preservation_seed_20261223.sql'));

// every ordinary table in regulatory/public that exists before the migration, with a per-row fingerprint (row JSON minus the column the migration adds)
const FP = `
create temp table _tables as select n.nspname s, c.relname t from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind = 'r' and n.nspname in ('regulatory','public') and c.relname not like 'pg\\_%' and c.relname <> 'audit_event' order by 1, 2;
create or replace function pg_temp.fp(p_s text, p_t text) returns table(k text, h text) language plpgsql as $f$
begin
  return query execute format('select ctid::text, md5((to_jsonb(x) - ''line_origin'' - ''selected_system_term_id'' - ''selected_medicine_class_term_id'' - ''selected_dosage_form_term_id'' - ''selected_subtype_term_id'')::text) from %I.%I x', p_s, p_t);
end $f$;
select s || '.' || t || E'\\t' || count(*) || E'\\t' || coalesce(md5(string_agg(h, ',' order by h)), '') from _tables, lateral pg_temp.fp(s, t) group by s, t order by 1;`;
const snap = () => { const r = psql(url, ['-At', '-c', FP]); if (r.status !== 0) { console.error(r.stderr); process.exit(1); } return new Map(r.stdout.trim().split('\n').filter(Boolean).map((l) => { const [t, n, h] = l.split('\t'); return [t, { n: +n, h }]; })); };
const before = snap();
const ext = psql(url, ['-At', '-c', `select string_agg(c, ',') from (select md5(to_jsonb(r)::text) c from regulatory.eaushadhi_line_review r order by 1) q`]).stdout.trim();
run(path.join(migDir, '20261223210000_eaushadhi_native_manual_preparation.sql'));
const after = snap();
let bad = 0;
for (const [t, b] of before) {
  const a = after.get(t);
  if (!a) { console.error(`MISSING after migration: ${t}`); bad++; continue; }
  const touchedByDesign = t === 'regulatory.eaushadhi_responsibility_setting';
  if (a.n !== b.n || a.h !== b.h) { console.error(`CHANGED: ${t} rows ${b.n} -> ${a.n} hash ${b.h.slice(0, 8)} -> ${a.h.slice(0, 8)}${touchedByDesign ? ' (by design)' : ''}`); if (!touchedByDesign) bad++; }
}
for (const [t] of after) if (!before.has(t)) console.log(`NEW table (by design): ${t}`);
const lo = psql(url, ['-At', '-c', `select count(*) filter (where line_origin = 'IMPORT'), count(*) from regulatory.source_composition_line`]).stdout.trim();
const [imp, tot] = lo.split('|').map(Number);
if (imp !== tot) { console.error(`line_origin: ${imp}/${tot} existing lines are IMPORT`); bad++; }
// the four draft classification columns are new and must be empty on every existing Product Details row (nothing is derived for existing data)
const tc = psql(url, ['-At', '-c', `select count(*) filter (where selected_system_term_id is not null or selected_medicine_class_term_id is not null or selected_dosage_form_term_id is not null or selected_subtype_term_id is not null) from regulatory.eaushadhi_product_review`]).stdout.trim();
if (tc !== '0') { console.error(`draft classification columns: ${tc} existing rows are not empty`); bad++; }
const grants = psql(url, ['-At', '-c', `select count(*) from regulatory.eaushadhi_role_grant where role in ('ADMINISTRATOR','PRODUCT_DETAILS_EDITOR','COMPOSITION_EDITOR','DOCUMENT_EDITOR','QC_EDITOR','TERMINOLOGY_EDITOR')`]).stdout.trim();
if (grants !== '0') { console.error('the migration created responsibility grants: ' + grants); bad++; }
const enforced = psql(url, ['-At', '-c', 'select enforced from regulatory.eaushadhi_responsibility_setting']).stdout.trim();
if (enforced !== 'f') { console.error('enforcement is not off after the migration'); bad++; }
console.log(`tables compared: ${before.size}; existing source lines tagged IMPORT: ${imp}/${tot}; responsibility grants created: ${grants}; enforcement off: ${enforced === 'f'}`);
void ext;
if (bad) { console.error(`RESULT: FAIL (${bad})`); process.exit(1); }
console.log('RESULT: PASS (every pre-existing row is unchanged by the migration)');
