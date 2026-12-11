// Regression guard: migration 20261211095115 (R45) injects a guard into public.inv_movement_resolve_line so that
// evidenced stock adjustments with an unresolved unit stay withheld. Any later migration that redefines the whole
// function must keep that guard, otherwise the Journal recovery silently regresses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = new URL('../supabase/migrations/', import.meta.url);
const R45 = '20261211095115';
const redefines = /create\s+(or\s+replace\s+)?function\s+(public\.)?inv_movement_resolve_line\s*\(/i;

const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();

test('R45 migration exists and installs the resolver guard', () => {
  const f = files.find((n) => n.startsWith(R45));
  assert.ok(f, 'R45 migration file missing');
  const sql = readFileSync(join(dir.pathname.replace(/^\/([A-Za-z]:)/, '$1'), f), 'utf8');
  assert.match(sql, /-- R45: keep evidenced stock adjustments with unresolved UOM withheld\./);
});

test('migrations after R45 that redefine inv_movement_resolve_line keep the R45 guard', () => {
  const offenders = [];
  for (const f of files.filter((n) => n.slice(0, 14) > R45)) {
    const sql = readFileSync(join(dir.pathname.replace(/^\/([A-Za-z]:)/, '$1'), f), 'utf8');
    if (redefines.test(sql) && !sql.includes('-- R45: keep evidenced stock adjustments with unresolved UOM withheld.')) offenders.push(f);
  }
  assert.deepEqual(offenders, [], `resolver redefined without the R45 guard: ${offenders.join(', ')}`);
});
