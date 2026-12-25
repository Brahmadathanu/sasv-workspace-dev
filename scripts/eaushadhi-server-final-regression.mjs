#!/usr/bin/env node
// EA-SERVER-FINAL regression gate.
//   node scripts/eaushadhi-server-final-regression.mjs
// Requires: the `psql` client and a DISPOSABLE PostgreSQL 14+ cluster whose admin URL is given in
// EAUSHADHI_TEST_PG_URL (for example postgres://postgres@localhost:5432/postgres). There is NO default: the runner
// refuses to run without it and refuses any URL that looks like the production Supabase project. For each run it
// creates a fresh database `eaushadhi_reg_<random>`, builds the fixture, applies the candidate migrations, runs the
// ten acceptance suites in order (stop on first failure) and drops the database (set EAUSHADHI_KEEP_DB=1 to keep it).
// Exit code is 0 only when every pre-gate and every suite assertion passed.
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyTarget, CATALOG_MARKER_SQL, isDisposableCatalog, DB_NAME_RE } from './eaushadhi-server-runner-safety.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const testDir = path.join(root, 'supabase', 'tests', 'eaushadhi');
const migDir = path.join(root, 'supabase', 'migrations');
const PROD_REF = 'qhmoqtxpeasamtlxaoak';
const SUITES = [
  '00_fixture.sql', '01_migration_acceptance.sql', '02_inventory_source_acceptance.sql',
  '03_preparation_validation_acceptance.sql', '04_permissions_four_eyes_acceptance.sql',
  '05_version_hash_audit_acceptance.sql', '06_qc_evidence_acceptance.sql', '07_portal_lifecycle_acceptance.sql',
  '08_completeness_acceptance.sql', '09_idempotency_concurrency_acceptance.sql', '10_scale_acceptance.sql', '11_closure_semantics_acceptance.sql', '12_support_doc_verifier_acceptance.sql', '13_production_authorization_compat.sql', '14_support_document_read.sql', '15_support_document_fail_closed.sql', '16_canonical_uniqueness_and_integrity_resilience.sql', '17_native_preparation_acceptance.sql', '18_responsibility_acceptance.sql', '19_backfill_acceptance.sql', '20_controlled_revision_acceptance.sql', '21_review_findings_acceptance.sql', '22_audit_corrections_acceptance.sql', '23_closure_review_corrections_acceptance.sql', '24_canonical_documents_stage1_acceptance.sql', '25_classical_na_programme_readiness.sql',
];
const CANDIDATE_MIGRATIONS = [
  '20261221120000_eaushadhi_server_final_projection.sql',
  '20261221120100_eaushadhi_anon_rpc_execute_hardening.sql',
  '20261221150000_eaushadhi_extend_product_readiness_document_detail.sql',
  '20261221160000_eaushadhi_canonical_uniqueness_and_integrity_resilience.sql',
];
const NATIVE_PREP_MIGRATIONS = [
  '20261223210000_eaushadhi_native_manual_preparation.sql',
];
const CANONICAL_STAGE1 = { fixture: 'canonical_documents_prod_objects_20261225.sql', migration: '20261226100000_eaushadhi_canonical_documents_stage1.sql' };
const ALLOWED = [
  // Independently approved S6 integration files only; no directory-wide exception.
  /^scripts\/wp10-g2-safeguards\/eaushadhi-native-prep-lane\.mjs$/,
  /^scripts\/wp10-g2-safeguards\/eaushadhi-native-prep-lane\.test\.mjs$/,
  /^scripts\/wp10-g2-safeguards\/source\.test\.mjs$/,
  /^supabase\/migrations\/[^/]*_eaushadhi_[^/]*\.sql$/, /^supabase\/migrations\/[^/]*_wp07_[^/]*\.sql$/,
  /^supabase\/functions\/eaushadhi-qc-report-verify\/index\.ts$/, /^supabase\/functions\/eaushadhi-support-doc-verify\/index\.ts$/, /* authorised DELETION: the shelf-life support document is retired (receipt section 0) */ /^supabase\/tests\/eaushadhi\//,
  /^supabase\/migrations\/20260901144223_create_regulatory_foundation\.sql$/,
  /^supabase\/migrations\/20260901150723_add_immutable_source_capture_and_relational_resolution\.sql$/,
  /^scripts\/eaushadhi-server-[^/]*\.mjs$/, /^scripts\/eaushadhi-native-prep-s6-manifest\.mjs$/, /^scripts\/eaushadhi-sql\//, /^docs\/eaushadhi\//,
  /^\.github\/workflows\/eaushadhi-server-regression-pg16-pg17\.yml$/,
];

let failures = 0, totalAsserts = 0;
const log = (...a) => console.log(...a);
const fail = (m) => { failures++; console.error('FAIL: ' + m); };

function refuse(msg) { console.error('REFUSED: ' + msg); process.exit(2); }
const adminUrl = process.env.EAUSHADHI_TEST_PG_URL;
// 1. classify the target BEFORE any process that could connect is spawned: absent, hosted/production and non-local targets are refused here
{ const t = classifyTarget(adminUrl, process.env); if (!t.ok) refuse(t.reason); }
const psqlVersion = spawnSync('psql', ['--version'], { encoding: 'utf8' });
if (psqlVersion.status !== 0) refuse('psql client not found on PATH.');

// string-based so socket-style URLs (postgres://user@/db?host=/dir) work as well as host URLs
function dbUrl(name) {
  const m = adminUrl.match(/^([a-z]+:\/\/[^/?]*)(\/[^?]*)?(\?.*)?$/i);
  if (!m) refuse('EAUSHADHI_TEST_PG_URL is not a postgres:// URL');
  return `${m[1]}/${name}${m[3] || ''}`;
}
function psql(url, args, opts = {}) {
  return spawnSync('psql', [url, '-X', '-v', 'ON_ERROR_STOP=1', '-q', ...args], { encoding: 'utf8', cwd: testDir, maxBuffer: 256 * 1024 * 1024, ...opts });
}

// ---- pre-gate 1: exact parity of reconciled historical SQL against the recorded live ledger -------------------
function parityGate() {
  const manifest = path.join(root, 'docs', 'eaushadhi', 'wp07', 'pr122-reconciliation', 'live-md5-manifest.tsv');
  if (!existsSync(manifest)) return fail('historical parity manifest missing: ' + manifest);
  const rows = readFileSync(manifest, 'utf8').trim().split('\n').slice(1).map((l) => l.split('\t'));
  let ok = 0;
  for (const [version, name, blob, bytes, repoMd5, md5] of rows) {
    const file = path.join(migDir, `${version}_${name}.sql`);
    if (!existsSync(file)) { fail(`historical migration missing from repo: ${version}_${name}`); continue; }
    const buf = readFileSync(file);
    const got = createHash('md5').update(buf).digest('hex');
    const gitBlob = createHash('sha1').update(Buffer.concat([Buffer.from(`blob ${buf.length}\0`), buf])).digest('hex');
    if (got !== md5 || repoMd5 !== md5) fail(`historical SQL parity mismatch ${version}: repo ${got} != live ${md5}`);
    else if (String(buf.length) !== bytes || gitBlob !== blob) fail(`historical SQL byte/blob mismatch ${version}: ${buf.length}/${gitBlob} != ${bytes}/${blob}`);
    else if (buf.includes(13)) fail(`historical SQL contains CR bytes ${version}`);
    else ok++;
  }
  log(`[pre-gate] historical SQL parity: ${ok}/${rows.length} files byte-identical (git blob, size, MD5, no CR) to the live ledger statement`);
}
// ---- pre-gate 2: only authorised paths changed on this branch ----------------------------------------------------
function pathGate() {
  const base = spawnSync('git', ['rev-parse', '--verify', 'origin/main'], { encoding: 'utf8', cwd: root });
  if (base.status !== 0) return log('[pre-gate] path allow-list: origin/main not available, skipped');
  const d = spawnSync('git', ['diff', '--name-only', 'origin/main', 'HEAD'], { encoding: 'utf8', cwd: root });
  const bad = d.stdout.split('\n').filter(Boolean).filter((f) => !ALLOWED.some((re) => re.test(f)));
  if (bad.length) fail('unauthorised file changes: ' + bad.join(', ')); else log('[pre-gate] path allow-list: all committed changes are inside authorised paths');
}
// ---- pre-gate 3: candidate migrations must be new files (applied migrations are never edited) ---------------------
function newFileGate() {
  const d = spawnSync('git', ['diff', '--name-status', 'origin/main', 'HEAD', '--', 'supabase/migrations'], { encoding: 'utf8', cwd: root });
  const edited = d.stdout.split('\n').filter((l) => /^[MDR]/.test(l));
  if (edited.length) fail('existing migration files were modified/deleted: ' + edited.join('; ')); else log('[pre-gate] no existing migration file was edited or deleted');
}

parityGate(); pathGate(); newFileGate();
if (failures) { console.error(`\nRESULT: FAIL (${failures} pre-gate failure(s))`); process.exit(1); }

// 2. positively identify a plain disposable cluster from its own catalog before creating anything (read-only query)
{ const id = psql(adminUrl, ['-At', '-c', CATALOG_MARKER_SQL]);
  if (id.status !== 0) refuse('cannot identify the target cluster: ' + (id.stderr || '').slice(0, 300));
  if (!isDisposableCatalog(id.stdout)) refuse('the target cluster carries Supabase / regulatory catalog markers; it is not a disposable test cluster.'); }
const dbName = 'eaushadhi_reg_' + randomBytes(4).toString('hex');
if (!DB_NAME_RE.test(dbName)) refuse('internal error: unexpected database name');
log(`[setup] creating disposable database ${dbName}`);
let r = psql(adminUrl, ['-c', `create database ${dbName}`]);
if (r.status !== 0) refuse('cannot create database: ' + r.stderr);
const url = dbUrl(dbName);
const cleanup = () => { if (!process.env.EAUSHADHI_KEEP_DB) psql(adminUrl, ['-c', `drop database if exists ${dbName} with (force)`]); };
process.on('exit', cleanup);

const results = [];
function runFile(label, file, extra = []) {
  const t0 = Date.now();
  const res = psql(url, ['-v', `conn=${url}`, '-f', file, ...extra]);
  const out = (res.stderr || '') + (res.stdout || '');
  const pass = (out.match(/ASSERT_PASS\|/g) || []).length;
  const timing = out.split('\n').filter((l) => /PERF\|/.test(l));
  totalAsserts += pass;
  const ok = res.status === 0;
  results.push({ label, pass, ok, ms: Date.now() - t0 });
  log(`${ok ? 'PASS' : 'FAIL'}  ${label}  assertions=${pass}  ${Date.now() - t0}ms`);
  for (const t of timing) log('      ' + t.replace(/^.*PERF\|/, 'perf: '));
  if (!ok) {
    const lines = out.split('\n').filter((l) => /ASSERT_FAIL\||ERROR|FATAL/.test(l)).slice(0, 12);
    console.error(lines.join('\n') || out.slice(-2000));
    failures++;
  }
  return ok;
}

let proceed = runFile('00_fixture.sql', path.join(testDir, '00_fixture.sql'));
for (const m of CANDIDATE_MIGRATIONS) { if (proceed) proceed = runFile('migration ' + m, path.join(migDir, m)); }
// EA-NATIVE-PREP: the baseline adds the legacy lineage tables and older production RPCs the reduced catalog omits (test infrastructure only),
// then the native-manual-preparation migration is applied on top of the four historical candidate migrations.
if (proceed) proceed = runFile('baseline fixtures/native_prep_baseline_20261223.sql', path.join(testDir, 'fixtures', 'native_prep_baseline_20261223.sql'));
for (const m of NATIVE_PREP_MIGRATIONS) { if (proceed) proceed = runFile('migration ' + m, path.join(migDir, m)); }
// EA-CANON Stage 1 is applied AFTER suites 01-23: those prove the historical ledger (replay, hashes, behaviour) on the pre-Stage-1 state, which is exactly what
// production holds before this migration. The two production-only objects the reduced catalog omits (test infrastructure, md5-asserted) and the canonical-documents
// migration are applied immediately before suite 24, which proves Stage 1 and re-proves the core evidence flow on the new code.
for (const s of SUITES.slice(1)) {
  if (!proceed) break;
  if (s.startsWith('24_')) {
    // suites 12/14/15 exercise the historical support-document mechanism and leave its rows behind. Production holds none (audited read-only 2026-12-25), and the migration's guard refuses
    // to retire the mechanism if any exist, so the runner restores production's state here (test infrastructure only; the guard's refusal itself is proved in suite 24).
    { const pr = psql(url, ['-c', "delete from regulatory.product_document where document_purpose = 'SUPPORTING_DOCUMENT'; delete from storage.objects where bucket_id = 'eaushadhi-evidence' and name like 'supporting-document/%';"]);
      if (pr.status !== 0) { fail('cannot restore the production support-document state: ' + (pr.stderr || '').slice(0, 300)); break; } }
    proceed = runFile('fixtures/' + CANONICAL_STAGE1.fixture, path.join(testDir, 'fixtures', CANONICAL_STAGE1.fixture));
    if (proceed) proceed = runFile('migration ' + CANONICAL_STAGE1.migration, path.join(migDir, CANONICAL_STAGE1.migration));
    if (!proceed) break;
  }
  proceed = runFile(s, path.join(testDir, s));
}

log('\n--- summary ---');
log(`suites executed: ${results.length}   assertions passed: ${totalAsserts}   failures: ${failures}`);
if (failures) { console.error('RESULT: FAIL'); process.exit(1); }
if (!SUITES.slice(1).every((s) => results.some((x) => x.label === s))) { console.error('RESULT: FAIL (not every suite ran)'); process.exit(1); }
log('RESULT: PASS');
