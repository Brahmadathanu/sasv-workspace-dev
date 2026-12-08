import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { plannerPreview, monthsOfStock } from './contracts.mjs';

const server = spawn(process.execPath, [new URL('./server.mjs', import.meta.url).pathname], {
  env: { ...process.env, INVENTORY_PREVIEW_PORT: '0' },
});
try {
  const port = await new Promise((resolve, reject) => {
    server.once('exit', code => reject(new Error(`Fixture server stopped with code ${code}`)));
    server.once('error', reject);
    server.stdout.once('data', data => resolve(data.toString().trim()));
  });
  const base = `http://127.0.0.1:${port}`;
  assert.equal((await fetch(base + '/')).status, 200);
  assert.equal((await fetch(base + '/fixtures')).status, 401);
  async function authenticate(code) {
    const response = await fetch(base + '/session', {
      method: 'POST', redirect: 'manual', body: new URLSearchParams({code}),
    });
    assert.equal(response.status, 303);
    return response.headers.get('set-cookie').split(';')[0];
  }
  assert.equal((await fetch(base + '/fixtures', {
    headers: {cookie: await authenticate('fixture-denied')},
  })).status, 403);
  const authorized = await fetch(base + '/fixtures', {
    headers: {cookie: await authenticate('fixture-reader')},
  });
  assert.equal(authorized.status, 200);
  assert.equal(authorized.headers.get('cache-control'), 'no-store');
  assert.equal((await authorized.json()).length, 4);

  const row = { usage_12m: 24, gross_coverage: 8, recommended_qty: 5, mrp_net_qty: 4, method: 'hybrid' };
  for (const surface of ['ccf', 'jit', 's4', 's5']) {
    assert.equal(plannerPreview(surface, row, {status: 'VALID', quantity: 24}).usage_12m, 24);
    assert.equal(plannerPreview(surface, {...row, usage_12m: 0}, {
      status: 'VERIFIED_ZERO', quantity: 0,
    }).consumption_status, 'VERIFIED_ZERO');
    for (const state of ['UNRESOLVED_IDENTITIES', 'INCOMPLETE_HISTORICAL_WINDOW']) {
      const guarded = plannerPreview(surface, row, {status: state, quantity: null});
      assert.equal(guarded.usage_12m, null);
      assert.equal(guarded.mrp_net_qty, 4);
      if (['s4', 's5'].includes(surface)) assert.equal(guarded.recommended_qty, null);
      if (surface === 'ccf') assert.equal(guarded.gross_coverage, null);
    }
    assert.equal(plannerPreview(surface, row, {status: 'VALID', quantity: 12}).consumption_status,
      'SHADOW_INPUT_MISMATCH');
  }
  assert.equal(plannerPreview('s5', {...row, method: 'plan'}, {
    status: 'INCOMPLETE_HISTORICAL_WINDOW', quantity: null,
  }).recommended_qty, 5);
  assert.equal(monthsOfStock(36, {status: 'VALID', quantity: 12}).quantity, 3);
  assert.equal(monthsOfStock(36, {status: 'VERIFIED_ZERO', quantity: 0}).quantity, null);
  console.log('Passed: HTTP role fixtures, four status-aware planner projections, MOS, and no-store data responses');
} finally {
  server.kill();
}
