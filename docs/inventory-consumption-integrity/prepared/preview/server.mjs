import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const urls = new Map([
  ['/', ['index.html', 'text/html']], ['/app.mjs', ['app.mjs', 'text/javascript']],
  ['/contracts.mjs', ['contracts.mjs', 'text/javascript']], ['/sw.js', ['sw.js', 'text/javascript']],
  ['/approval-c-consumption-summary.mjs', ['../approval-c-consumption-summary.mjs', 'text/javascript']],
]);
const dates = ['2026-10-01', '2026-11-01'];
const row = (month, status, qty) => ({
  month_start_date: month, month_valid: ['VALID', 'VERIFIED_ZERO'].includes(status),
  month_status: status, total_consumed_qty: qty,
});
const fixtures = [
  ['Positive demand', dates.map(d => row(d, 'VALID', 12)), 24],
  ['Verified zero', dates.map(d => row(d, 'VERIFIED_ZERO', 0)), 0],
  ['Withheld', [row(dates[0], 'VALID', 12), row(dates[1], 'UNRESOLVED_IDENTITIES', null)], 0],
  ['Incomplete', [row(dates[0], 'VALID', 12)], 12],
].map(([name, rows, legacyQty]) => ({name, rows, dates, stock: 36,
  plan: { usage_12m: legacyQty, recommended_qty: 6, illustrative_ccf_floor: 6,
    mrp_net_qty: 5, method: 'hybrid' }}));

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'POST' && url.pathname === '/session') {
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 256) { res.writeHead(413).end(); return; }
    }
    const code = new URLSearchParams(body).get('code');
    if (!['fixture-reader', 'fixture-denied'].includes(code)) { res.writeHead(403).end(); return; }
    res.writeHead(303, { Location: '/', 'Set-Cookie': `fixture_role=${code}; HttpOnly; SameSite=Strict; Path=/` }).end();
    return;
  }
  if (url.pathname === '/fixtures') {
    const role = req.headers.cookie?.split('; ').find(c => c.startsWith('fixture_role='))?.split('=')[1];
    if (role !== 'fixture-reader') { res.writeHead(role ? 403 : 401).end(); return; }
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(fixtures));
    return;
  }
  const asset = urls.get(url.pathname);
  if (!asset) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'Content-Type': asset[1] }).end(await readFile(new URL(asset[0], import.meta.url)));
}).listen(Number(process.env.INVENTORY_PREVIEW_PORT || 3031), '127.0.0.1', function () {
  process.stdout.write(String(this.address().port) + '\n');
});
