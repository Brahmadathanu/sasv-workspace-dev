#!/usr/bin/env node
// EA-NATIVE-PREP image verification and rollback round trip. On a DISPOSABLE cluster only (EAUSHADHI_TEST_PG_URL, same refusal rules as the regression runner):
//   1. builds the PRE image (reduced catalog + production baseline fixture) and the POST image (PRE + the native-preparation migration);
//   2. fingerprints both with scripts/eaushadhi-sql/native-preparation-image-fingerprint.sql and compares them with the committed manifest
//      docs/eaushadhi/native-preparation-rollback/image_manifest.tsv. The BASE lines (PRE/POST) are the PostgreSQL 17 values (production is 17.4);
//      lines tagged PRE@N / POST@N override single objects for another major version N whose catalog deparse differs (16 in CI, 19 for local authoring);
//   3. proves the committed pre-data-state rollback script returns the POST image to the exact PRE image fingerprints;
//   4. proves the rollback REFUSES to run once native data exists (enforcement on, a native composition line, a granted responsibility role).
// Never touches production. `--write-manifest` rewrites the manifest from the PRE/POST fingerprints (used only when preparing the receipt).
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyTarget, CATALOG_MARKER_SQL, isDisposableCatalog, DB_NAME_RE } from './eaushadhi-server-runner-safety.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const testDir = path.join(root, 'supabase', 'tests', 'eaushadhi');
const migDir = path.join(root, 'supabase', 'migrations');
const fpSql = path.join(root, 'scripts', 'eaushadhi-sql', 'native-preparation-image-fingerprint.sql');
const rollbackSql = path.join(root, 'docs', 'eaushadhi', 'native-preparation-rollback', 'rollback_to_pre_image_pre_data_only.sql');
const manifestPath = path.join(root, 'docs', 'eaushadhi', 'native-preparation-rollback', 'image_manifest.tsv');
const writeManifest = process.argv.includes('--write-manifest');
const adminUrl = process.env.EAUSHADHI_TEST_PG_URL;
const refuse = (m) => { console.error('REFUSED: ' + m); process.exit(2); };
{ const t = classifyTarget(adminUrl, process.env); if (!t.ok) refuse(t.reason); }
const psql = (url, args) => spawnSync('psql', [url, '-X', '-v', 'ON_ERROR_STOP=1', '-q', ...args], { encoding: 'utf8', cwd: testDir, maxBuffer: 256 * 1024 * 1024 });
const id = psql(adminUrl, ['-At', '-c', CATALOG_MARKER_SQL]);
if (id.status !== 0 || !isDisposableCatalog(id.stdout)) refuse('target is not a plain disposable cluster');
const m = adminUrl.match(/^([a-z]+:\/\/[^/?]*)(\/[^?]*)?(\?.*)?$/i);
const major = Number((psql(adminUrl, ['-At', '-c', 'show server_version_num']).stdout || '0').trim().slice(0, 2));
const mk = () => {
  const db = 'eaushadhi_reg_' + randomBytes(4).toString('hex');
  if (!DB_NAME_RE.test(db)) refuse('unexpected database name');
  if (psql(adminUrl, ['-c', `create database ${db}`]).status !== 0) refuse('cannot create database');
  process.on('exit', () => { if (!process.env.EAUSHADHI_KEEP_DB) psql(adminUrl, ['-c', `drop database if exists ${db} with (force)`]); });
  return `${m[1]}/${db}${m[3] || ''}`;
};
const run = (url, file) => { const r = psql(url, ['-v', `conn=${url}`, '-f', file]); if (r.status !== 0) { console.error((r.stderr || '') + (r.stdout || '')); process.exit(1); } };
const build = (withMigration) => {
  const url = mk();
  run(url, path.join(testDir, '00_fixture.sql'));
  for (const f of ['20261221120000_eaushadhi_server_final_projection.sql', '20261221120100_eaushadhi_anon_rpc_execute_hardening.sql',
    '20261221150000_eaushadhi_extend_product_readiness_document_detail.sql', '20261221160000_eaushadhi_canonical_uniqueness_and_integrity_resilience.sql']) run(url, path.join(migDir, f));
  run(url, path.join(testDir, 'fixtures', 'native_prep_baseline_20261223.sql'));
  if (withMigration) run(url, path.join(migDir, '20261223210000_eaushadhi_native_manual_preparation.sql'));
  return url;
};
const fingerprint = (url) => { const r = psql(url, ['-At', '-f', fpSql]); if (r.status !== 0) { console.error(r.stderr); process.exit(1); } return r.stdout.split('\n').map((l) => l.replace(/\r$/, '')).filter(Boolean); };
const keyOf = (line) => { const i = line.indexOf('|'); const j = line.lastIndexOf('|'); return line.slice(0, i) + '|' + line.slice(i + 1, j); };
const readManifest = () => {
  const out = { base: { PRE: new Map(), POST: new Map() }, over: {} };
  if (!fs.existsSync(manifestPath)) return out;
  for (const l of fs.readFileSync(manifestPath, 'utf8').split('\n').filter(Boolean)) {
    const t = l.indexOf('\t'); const tag = l.slice(0, t); const line = l.slice(t + 1);
    const [mode, ver] = tag.split('@');
    if (ver === undefined) out.base[mode].set(keyOf(line), line);
    else { out.over[ver] ??= { PRE: new Map(), POST: new Map() }; out.over[ver][mode].set(keyOf(line), line); }
  }
  return out;
};
const effective = (man, mode) => { const m = new Map(man.base[mode]); for (const [k, v] of (man.over[String(major)]?.[mode] ?? [])) m.set(k, v); return m; };
const comparable = (lines) => lines;

const preUrl = build(false);
const postUrl = build(true);
const pre = fingerprint(preUrl);
const post = fingerprint(postUrl);
console.log(`PostgreSQL ${major}: PRE image ${pre.length} objects, POST image ${post.length} objects`);
let bad = 0;
const fail = (msg) => { console.error('FAIL: ' + msg); bad++; };

if (writeManifest) {
  // major 17 (production) rewrites the BASE lines; any other major rewrites only its own PRE@N / POST@N overrides (objects whose line differs from the base)
  const man = readManifest();
  const existing = fs.existsSync(manifestPath) ? fs.readFileSync(manifestPath, 'utf8').split('\n').filter(Boolean) : [];
  let kept; const added = [];
  if (major === 17) {
    kept = existing.filter((l) => l.split('\t')[0].includes('@'));
    for (const [mode, got] of [['PRE', pre], ['POST', post]]) for (const l of got) added.push(`${mode}\t${l}`);
  } else {
    kept = existing.filter((l) => { const t = l.split('\t')[0]; return t !== `PRE@${major}` && t !== `POST@${major}`; });
    for (const [mode, got] of [['PRE', pre], ['POST', post]]) for (const l of got) if (man.base[mode].get(keyOf(l)) !== l) added.push(`${mode}@${major}\t${l}`);
  }
  const order = (l) => { const t = l.split('\t')[0]; return t.includes('@') ? 2 : t === 'PRE' ? 0 : 1; };
  fs.writeFileSync(manifestPath, [...kept, ...added].sort((x, y) => order(x) - order(y)).join('\n') + '\n');
  console.log(`manifest written for PostgreSQL ${major}: ${added.length} lines`);
} else {
  const man = readManifest();
  if (!man.base.PRE.size) { fail('image manifest is empty'); }
  const same = (name, got, want) => {
    const g = new Map(got.map((l) => [keyOf(l), l]));
    for (const [k, l] of want) if (g.get(k) !== l) { fail(`${name}: expected ${l}`); if (g.has(k)) console.error(`ACTUAL ${name}: ${g.get(k)}`); }
    for (const [k, l] of g) if (!want.has(k)) fail(`${name}: unexpected ${l}`);
  };
  same('PRE image vs committed manifest', pre, effective(man, 'PRE'));
  same('POST image vs committed manifest', post, effective(man, 'POST'));
}

// rollback round trip on the POST database
{
  const r = psql(postUrl, ['-f', rollbackSql]);
  if (r.status !== 0) { console.error(r.stderr); fail('rollback script failed to run on a pre-data POST image'); }
  const back = fingerprint(postUrl);
  const a = new Set(comparable(back)); const b = new Set(comparable(pre));
  for (const x of b) if (!a.has(x)) fail(`after rollback missing ${x}`);
  for (const x of a) if (!b.has(x)) fail(`after rollback unexpected ${x}`);
  if (!bad) console.log(`rollback round trip: ${back.length} objects identical to the PRE image`);
}

// rollback must refuse once native data exists (each condition on a fresh POST image)
for (const [name, sql] of [
  ['enforcement on', `update regulatory.eaushadhi_responsibility_setting set enforced = true`],
  ['responsibility role granted', `insert into regulatory.eaushadhi_role_grant(user_id, role, granted_by) values ('00000000-0000-4000-8000-0000000000a1', 'QC_EDITOR', '00000000-0000-4000-8000-0000000000a2')`],
  ['native composition line', `insert into regulatory.source_composition_line(source_import_id, source_row_no, matched_product_id, match_status, line_origin, source_product_name, raw_json) values (null, 1, null, 'DIRECT_ENTRY', 'MANUAL', 'x', '{}')`],
]) {
  const url = build(true);
  const seed = psql(url, ['-c', sql]);
  if (seed.status !== 0) { fail(`refusal check "${name}": cannot seed (${(seed.stderr || '').trim().split('\n')[0]})`); continue; }
  const r = psql(url, ['-f', rollbackSql]);
  if (r.status === 0 || !/ROLLBACK_REFUSED/.test(r.stderr || '')) fail(`refusal check "${name}": the rollback did not refuse`);
  else console.log(`rollback refuses (${name}): ok`);
}
if (bad) { console.error(`RESULT: FAIL (${bad})`); process.exit(1); }
console.log('RESULT: PASS (PRE/POST image fingerprints match the manifest; rollback restores the exact pre-image and refuses once native data exists)');
