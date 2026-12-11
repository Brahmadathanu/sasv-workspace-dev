import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../../../../public/shared/js/supabaseClient.js', import.meta.url), 'utf8');
const key = app.match(/const SUPABASE_ANON_KEY\s*=\s*(["'])([^"']+)\1/)?.[2];
assert.ok(key, 'The app publishable key is required');
assert.equal(JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role, 'anon');
const response = await fetch('https://qhmoqtxpeasamtlxaoak.supabase.co/rest/v1/ei_alerts_status?select=actor&limit=0', {
  headers: { apikey: key, 'Accept-Profile': 'app_private' },
  redirect: 'error',
  signal: AbortSignal.timeout(10000)
});
const result = await response.json();
assert.equal(response.status, 406);
assert.equal(result.code, 'PGRST106');
process.stdout.write('Production Data API rejects the private schema before relation lookup.\n');
