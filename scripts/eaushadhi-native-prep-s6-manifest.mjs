#!/usr/bin/env node
// EA-NATIVE-PREP S6 manifest: every supabase/ path the branch changes against a base (default origin/main), with change status, the exact previous blob
// (for modifications) and the exact final blob (for every change), plus final size and SHA-256. Read-only (git only). Emits the data the independent
// safeguard review pins; it never edits any safeguard file.
//   node scripts/eaushadhi-native-prep-s6-manifest.mjs json      [--base origin/main] [--head HEAD]
//   node scripts/eaushadhi-native-prep-s6-manifest.mjs markdown  [--base origin/main] [--head HEAD]
//   node scripts/eaushadhi-native-prep-s6-manifest.mjs pins      [--base origin/main] [--head HEAD]   (the JS pin block for the proposed lane)
//   node scripts/eaushadhi-native-prep-s6-manifest.mjs check <manifest.json> [--base ...] [--head ...]  (exit 1 on any difference)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }).replace(/\r?\n$/, '');
const gitBuf = (...a) => execFileSync('git', a, { cwd: root, maxBuffer: 256 * 1024 * 1024 });
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const base = arg('--base', 'origin/main');
const head = arg('--head', 'HEAD');

const MIGRATION_RE = /^supabase\/migrations\/\d{14}_eaushadhi_[a-z0-9_]+\.sql$/;
const TEST_RE = /^supabase\/tests\/eaushadhi\/[A-Za-z0-9_./-]+$/;
const EDGE_RE = /^supabase\/functions\/eaushadhi-(qc-report|support-doc)-verify\/index\.ts$/;
export const classify = (p) => (MIGRATION_RE.test(p) ? 'NEW_MIGRATION' : TEST_RE.test(p) ? 'SERVER_TEST' : EDGE_RE.test(p) ? 'EDGE_FUNCTION' : 'UNCLASSIFIED');

export function buildManifest() {
  const baseSha = git('rev-parse', base);
  const headSha = git('rev-parse', head);
  const rows = git('diff', '--no-renames', '--name-status', base, head, '--', 'supabase').split('\n').filter(Boolean).map((l) => {
    const [status, p] = l.split('\t');
    const finalBlob = status === 'D' ? null : git('rev-parse', `${head}:${p}`);
    const previousBlob = status === 'A' ? null : git('rev-parse', `${base}:${p}`);
    const bytes = status === 'D' ? null : gitBuf('show', `${head}:${p}`);
    return {
      path: p, status, type: classify(p), previousBlob, finalBlob,
      size: bytes ? bytes.length : null, sha256: bytes ? createHash('sha256').update(bytes).digest('hex') : null,
    };
  }).sort((a, b) => (a.path < b.path ? -1 : 1));
  return { base, baseCommit: baseSha, head, headCommit: headSha, supabaseHeadTree: git('rev-parse', `${head}:supabase`), count: rows.length, entries: rows };
}

const cmd = process.argv[2];
if (process.argv[1] === fileURLToPath(import.meta.url) || process.argv[1].endsWith('eaushadhi-native-prep-s6-manifest.mjs')) {
  const m = buildManifest();
  if (cmd === 'json') console.log(JSON.stringify(m, null, 2));
  else if (cmd === 'markdown') {
    console.log(`| # | Status | Type | Path | Previous blob (main) | Final blob | Bytes |\n|---|---|---|---|---|---|---|`);
    m.entries.forEach((e, i) => console.log(`| ${i + 1} | ${e.status} | ${e.type} | \`${e.path}\` | ${e.previousBlob ? '`' + e.previousBlob + '`' : '-'} | \`${e.finalBlob}\` | ${e.size} |`));
  } else if (cmd === 'pins') {
    console.log('export const EAUSHADHI_NATIVE_PREP_PINS = Object.freeze({');
    m.entries.forEach((e, i) => console.log(`  ${JSON.stringify(e.path)}: { status: ${JSON.stringify(e.status)}, type: ${JSON.stringify(e.type)}, blob: ${JSON.stringify(e.finalBlob)}${e.previousBlob ? `, previous: ${JSON.stringify(e.previousBlob)}` : ''} }${i === m.entries.length - 1 ? '' : ','}`));
    console.log('});');
  } else if (cmd === 'check') {
    const want = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
    const a = JSON.stringify(want.entries);
    const b = JSON.stringify(m.entries);
    if (a !== b) { console.error('S6 manifest differs from the live branch diff'); process.exit(1); }
    console.log(`S6 manifest matches: ${m.count} paths`);
  } else { console.error('usage: json | markdown | pins | check <file>'); process.exit(2); }
}
