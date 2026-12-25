#!/usr/bin/env node
// Runner-safety proof for scripts/eaushadhi-server-final-regression.mjs using isolated inputs only: the runner is executed with a FAKE `psql` first
// on PATH that records every invocation and never connects to anything. No real database, no production URL is ever contacted.
//   node --test scripts/eaushadhi-server-runner-safety.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, chmodSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyTarget, isDisposableCatalog, CATALOG_MARKER_SQL, CONFIRM_ENV, CONFIRM_VALUE, DB_NAME_RE } from './eaushadhi-server-runner-safety.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const runner = path.join(root, 'scripts', 'eaushadhi-server-final-regression.mjs');
const LOCAL = 'postgres://pgt@/postgres?host=/tmp/disposable-sock&port=1';

function fakePsql(dir) {
  const bin = path.join(dir, 'psql');
  writeFileSync(bin, `#!/usr/bin/env node
const fs = require('fs'); const a = process.argv.slice(2);
fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify(a) + '\\n');
if (a[0] === '--version') { console.log('psql (fake)'); process.exit(0); }
const c = a.indexOf('-c'); const sql = c >= 0 ? a[c + 1] : '';
if (/catalog marker|nspname/.test(sql)) { console.log(process.env.FAKE_MARKERS || '0'); process.exit(0); }
if (/^create database/i.test(sql)) process.exit(process.env.FAKE_CREATE_FAIL ? 1 : 0);
if (/^drop database/i.test(sql)) process.exit(0);
const f = a.indexOf('-f'); const file = f >= 0 ? a[f + 1] : '';
if (file) {
  if (process.env.FAKE_FAIL_FILE && file.endsWith(process.env.FAKE_FAIL_FILE)) { console.error('ASSERT_FAIL|forced failure'); process.exit(3); }
  for (let i = 0; i < 2; i++) console.error('ASSERT_PASS|ok ' + i);
}
process.exit(0);
`);
  chmodSync(bin, 0o755);
  return bin;
}
function run(env, extra = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'ea-runner-'));
  fakePsql(dir);
  const log = path.join(dir, 'calls.log');
  writeFileSync(log, '');
  const r = spawnSync(process.execPath, [runner], { cwd: root, encoding: 'utf8',
    env: { PATH: `${dir}:${process.env.PATH}`, FAKE_LOG: log, HOME: process.env.HOME, ...extra, ...env }, timeout: 120000 });
  const calls = readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  return { r, calls, connecting: calls.filter((c) => c[0] !== '--version') };
}

test('classifyTarget: absent, hosted/production and non-local targets are refused; local sockets and loopback pass', () => {
  assert.equal(classifyTarget(undefined).ok, false);
  assert.equal(classifyTarget('').ok, false);
  for (const bad of [
    'postgresql://postgres:x@db.qhmoqtxpeasamtlxaoak.supabase.co:5432/postgres',
    'postgres://postgres.qhmoqtxpeasamtlxaoak:x@aws-0-ap-south-1.pooler.supabase.com:6543/postgres',
    'postgres://u@some-instance.rds.amazonaws.com/postgres',
    'postgres://u@db.example.com:5432/postgres',
    'postgres://u@10.0.0.5:5432/postgres',
    'postgres://u@localhost/postgres?host=db.example.com',
    'mysql://u@localhost/x', 'not a url',
  ]) assert.equal(classifyTarget(bad, {}).ok, false, bad);
  for (const good of [LOCAL, 'postgres://u@localhost:5432/postgres', 'postgres://u@127.0.0.1/postgres', 'postgres://u@[::1]:5432/postgres', 'postgres://u@/postgres']) assert.equal(classifyTarget(good, {}).ok, true, good);
  // an explicit confirmation can open a non-local disposable cluster but never a hosted/production one
  assert.equal(classifyTarget('postgres://u@ci-db.internal:5432/postgres', { [CONFIRM_ENV]: CONFIRM_VALUE }).ok, true);
  assert.equal(classifyTarget('postgres://u@db.qhmoqtxpeasamtlxaoak.supabase.co/postgres', { [CONFIRM_ENV]: CONFIRM_VALUE }).ok, false);
  assert.equal(classifyTarget('postgres://u@ci-db.internal/postgres', { [CONFIRM_ENV]: 'yes' }).ok, false);
});
test('catalog marker: only a clean 0 identifies a disposable cluster; the SQL is a read-only select', () => {
  assert.equal(isDisposableCatalog('0\n'), true);
  for (const x of ['1', '', 'garbage', '0 1']) assert.equal(isDisposableCatalog(x), false, x);
  assert.match(CATALOG_MARKER_SQL, /^select /);
  assert.equal(/\b(insert|update|delete|drop|create|alter|truncate|grant)\b/i.test(CATALOG_MARKER_SQL), false);
  assert.match('eaushadhi_reg_0123abcd', DB_NAME_RE);
  for (const x of ['postgres', 'eaushadhi_reg_', 'eaushadhi_reg_0123ABCD', 'eaushadhi_reg_0123abcd; drop', 'qhmoqtxpeasamtlxaoak']) assert.doesNotMatch(x, DB_NAME_RE);
});
test('runner refuses an absent URL and never invokes a connecting command', () => {
  const { r, connecting } = run({});
  assert.equal(r.status, 2); assert.match(r.stderr, /REFUSED.*not set/); assert.deepEqual(connecting, []);
});
test('runner refuses production / hosted targets before connecting (no psql connection command is ever issued)', () => {
  for (const url of ['postgresql://postgres:x@db.qhmoqtxpeasamtlxaoak.supabase.co:5432/postgres', 'postgres://x@aws-0-ap-south-1.pooler.supabase.com:6543/postgres', 'postgres://u@db.example.com/postgres']) {
    const { r, connecting } = run({ EAUSHADHI_TEST_PG_URL: url });
    assert.equal(r.status, 2, url); assert.match(r.stderr, /REFUSED/); assert.deepEqual(connecting, [], url);
    assert.doesNotMatch(r.stdout + r.stderr, /creating disposable database/);
  }
});
test('runner refuses a cluster whose catalog carries Supabase markers and creates nothing', () => {
  const { r, calls } = run({ EAUSHADHI_TEST_PG_URL: LOCAL }, { FAKE_MARKERS: '1' });
  assert.equal(r.status, 2); assert.match(r.stderr, /not a disposable test cluster/);
  assert.equal(calls.some((c) => /create database/i.test(c.join(' '))), false);
  assert.equal(calls.some((c) => c.includes('-f')), false);
});
test('runner uses only its own randomly named database: creates exactly one, runs every suite in it, drops exactly that name', () => {
  const { r, calls } = run({ EAUSHADHI_TEST_PG_URL: LOCAL });
  assert.equal(r.status, 0, r.stderr + r.stdout); assert.match(r.stdout, /RESULT: PASS/);
  const creates = calls.filter((c) => /^create database/i.test(c[c.indexOf('-c') + 1] || ''));
  assert.equal(creates.length, 1);
  const name = creates[0][creates[0].indexOf('-c') + 1].replace(/^create database /i, '');
  assert.match(name, DB_NAME_RE);
  const drops = calls.filter((c) => /^drop database/i.test(c[c.indexOf('-c') + 1] || ''));
  assert.equal(drops.length, 1); assert.ok(drops[0][drops[0].indexOf('-c') + 1].includes(name));
  const fileCalls = calls.filter((c) => c.includes('-f'));
  assert.equal(fileCalls.length, 34, 'fixture + 4 candidate migrations + test baseline + native-preparation migration + 23 suites + canonical-documents prod-objects fixture + Stage 1 migration + suite 24 + suite 25');
  assert.ok(fileCalls.every((c) => c[0].includes(name)), 'every SQL file is executed against the throw-away database only');
  assert.ok(fileCalls.every((c) => !/qhmoq|supabase\.co/.test(c.join(' '))));
});
test('runner stops at the first assertion failure and returns a non-zero exit code', () => {
  const { r, calls } = run({ EAUSHADHI_TEST_PG_URL: LOCAL }, { FAKE_FAIL_FILE: '04_permissions_four_eyes_acceptance.sql' });
  assert.notEqual(r.status, 0); assert.match(r.stderr, /ASSERT_FAIL/); assert.match(r.stderr, /RESULT: FAIL/);
  const files = calls.filter((c) => c.includes('-f')).map((c) => path.basename(c[c.indexOf('-f') + 1]));
  assert.ok(files.includes('04_permissions_four_eyes_acceptance.sql'));
  assert.equal(files.includes('05_version_hash_audit_acceptance.sql'), false, 'nothing runs after a failure');
  assert.ok(calls.some((c) => /^drop database/i.test(c[c.indexOf('-c') + 1] || '')), 'the throw-away database is still dropped');
});
test('runner returns non-zero and creates nothing when the database cannot be created', () => {
  const { r, calls } = run({ EAUSHADHI_TEST_PG_URL: LOCAL }, { FAKE_CREATE_FAIL: '1' });
  assert.notEqual(r.status, 0);
  assert.equal(calls.some((c) => c.includes('-f')), false);
});
test('the runner source never names a production database, never runs a destructive statement outside its own database name, and has no default URL', () => {
  const src = readFileSync(runner, 'utf8');
  assert.equal(/process\.env\.EAUSHADHI_TEST_PG_URL\s*(\|\||\?\?)/.test(src), false, 'no default URL');
  const sql = [...src.matchAll(/`(?:create|drop) database[^`]*`/gi)].map((m) => m[0]);
  assert.ok(sql.every((x) => x.includes('${dbName}')), 'create/drop only target the generated name');
  assert.equal(existsSync(runner), true);
});
