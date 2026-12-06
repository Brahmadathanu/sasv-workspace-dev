import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const server = spawn(process.execPath, [new URL('./server.mjs', import.meta.url).pathname], {
  env: { ...process.env, INVENTORY_PREVIEW_PORT: '0' },
});
const port = await new Promise((resolve, reject) => {
  server.once('exit', code => reject(new Error(`Fixture server stopped with code ${code}`)));
  server.once('error', reject);
  server.stdout.once('data', data => resolve(data.toString().trim()));
});
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox', '--disable-crashpad-for-testing', '--disable-crash-reporter', '--no-proxy-server'] });
  const context = await browser.newContext();
  const page = await context.newPage();
  const url = `http://127.0.0.1:${port}`;
  await page.goto(url);
  await page.getByText('Sign in to load fixture data').waitFor();
  await page.getByLabel('Fixture access code').fill('fixture-denied');
  await page.getByRole('button', {name: 'Sign in'}).click();
  await page.getByText('Reader role required').waitFor();
  await page.getByLabel('Fixture access code').fill('fixture-reader');
  await page.getByRole('button', {name: 'Sign in'}).click();
  await page.getByText('Fixture reader verified').waitFor();
  for (const surface of ['explorer', 'ccf', 'jit', 's4', 's5']) {
    await page.locator('#surface').selectOption(surface);
    const texts = await page.locator('tbody tr').allTextContents();
    assert.match(texts[0], /Positive demandVALID24/);
    assert.match(texts[1], /Verified zeroVERIFIED_ZERO0Unavailable/);
    assert.match(texts[2], /WithheldUNRESOLVED_IDENTITIESUnavailableUnavailable/);
    assert.match(texts[3], /IncompleteINCOMPLETE_HISTORICAL_WINDOWUnavailableUnavailable/);
    if (['ccf', 's4', 's5'].includes(surface)) assert.match(texts[2], /UnavailableUnavailableUnavailable$/);
  }
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await context.setOffline(true);
  await page.reload();
  await page.getByText('Offline: protected data unavailable').waitFor();
  assert.equal(await page.locator('tbody tr').count(), 0);
  console.log('Passed: anonymous/denied/reader, four planner surfaces, Explorer and offline cache boundaries');
} finally {
  await browser?.close();
  server.kill();
}
