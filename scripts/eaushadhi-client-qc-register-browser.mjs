/**
 * Real-browser test of the QC Register screen against the shared MOCK server (scripts/fixtures/qc-register-fake-server.mjs).
 * Needs playwright-core and a Chromium-family browser (Edge or Chrome); set PLAYWRIGHT_MODULE / BROWSER_EXE to override.
 * It checks behaviour and layout (desktop, tablet, phone). It does not touch Supabase or production.
 */
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { createRequire } from "node:module"; import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const exe = process.env.BROWSER_EXE || ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p) => fs.existsSync(p));
const shots = process.env.SHOT_DIR;
const types = { ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".png": "image/png" };
const harness = (klass) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/public/shared/css/style.css"><link rel="stylesheet" href="/public/shared/css/sasv-primitives.css"><link rel="stylesheet" href="/public/shared/css/sasv-module-rail.css"><link rel="stylesheet" href="/public/shared/css/sasv-eaushadhi-review.css"></head>
<body class="sasv-module sasv-module--app sasv-eaushadhi-review ea-mode-programme" data-theme="system"><main style="padding:12px"><div id="tab-qc" class="tab-panel"></div></main>
<script type="module">
import { fakeServer } from "/scripts/fixtures/qc-register-fake-server.mjs";
import { createQcRegisterApi } from "/public/shared/js/eaushadhi-qc-register.js";
import { createQcRegisterUi } from "/public/shared/js/eaushadhi-qc-register-ui.js";
const server = fakeServer({ klass: "${klass}" }); window.__server = server;
window.__invoked = []; window.__verifyBody = { ok: true, integrity_status: "VERIFIED_BYTES", reasons: [] }; window.__toasts = []; window.__discards = 0; window.__discardAnswer = true;
const api = createQcRegisterApi({ rpc: server.rpc, invokeFunction: async (n, b) => { window.__invoked.push([n, b]); return { data: window.__verifyBody }; }, storage: {}, sha256: async () => "" });
window.__ui = createQcRegisterUi({ api, host: () => document.getElementById("tab-qc"), canWrite: () => true, toast: (m, k) => window.__toasts.push([m, k]), onOpenDocuments: (pid) => { window.__openedDocs = (window.__openedDocs || []).concat([pid]); }, confirmDiscard: async () => { window.__discards += 1; return window.__discardAnswer; } });
window.__ui.mount(301); window.__ready = true;
</script></body></html>`;
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/__harness") { res.writeHead(200, { "content-type": "text/html" }); res.end(harness(u.searchParams.get("class") || "CLASSICAL")); return; }
  const f = path.join(root, decodeURIComponent(u.pathname));
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" }); res.end(fs.readFileSync(f));
}).listen(0, "127.0.0.1");
await new Promise((r) => srv.once("listening", r));
const base = `http://127.0.0.1:${srv.address().port}`;
let failed = 0; const ok = (c, m) => { console.log(`${c ? "OK  " : "FAIL"} ${m}`); if (!c) failed += 1; };
const browser = await chromium.launch({ executablePath: exe, headless: true });
try {
  const sel = '[data-qcr-field="testing_protocol_term_id"]';
  const field = (k) => `[data-qcr-field="${k}"]`;
  for (const [name, w, h] of [["desktop", 1280, 900], ["tablet", 768, 1024], ["phone", 390, 800]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const errors = []; page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(`${base}/__harness?class=CLASSICAL`);
    await page.waitForFunction(() => window.__ready && document.querySelector("#qcRegister"), null, { timeout: 8000 });
    const text = () => page.textContent("#tab-qc");
    const saves = () => page.evaluate(() => window.__server.log.filter((l) => l[0] === "rpc_eaushadhi_qc_preparation_save_v1").map((l) => l[1].p_payload));
    const waitSaves = (n) => page.waitForFunction((x) => window.__server.log.filter((l) => l[0] === "rpc_eaushadhi_qc_preparation_save_v1").length >= x && document.querySelector("[data-qcr-save-state]")?.textContent === "Saved", n, { timeout: 8000 });
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    ok(await page.inputValue(sel) === "9" && (await saves()).length === 0, `${name}: Classical starts on N/A and opening the tab writes nothing`);
    ok(!/No study has been entered|New study|Add another study/.test(await text()), `${name}: no empty-state or new-study wording`);
    ok(!(await page.locator(`${sel} option`).allTextContents()).some((t) => /Accelerated/.test(t)), `${name}: accelerated protocols are not offered for Classical`);
    ok(await page.locator(field("study_start_date")).isDisabled() && await page.locator(field("batches")).isDisabled(), `${name}: fields are all shown, greyed for N/A`);
    await page.click('[data-qcr="save"]');
    await page.waitForSelector('[data-qcr="verify-open"]');
    ok(JSON.stringify((await saves())[0]) === '{"testing_protocol_term_id":"9"}', `${name}: only the protocol is saved for N/A`);
    ok(await page.locator('[data-qcr="save"]').count() === 0, `${name}: after the first save there is no Save button`);
    await page.click('[data-qcr="verify-open"]'); await page.check("[data-qcr-attest]"); await page.click('[data-qcr="verify"]');
    await page.waitForSelector('[data-qcr="reopen-open"]');
    ok(await page.locator(sel).isDisabled(), `${name}: an approved study is locked`);
    await page.click('[data-qcr="reopen-open"]');
    ok((await page.inputValue("[data-qcr-reason]")).length >= 10, `${name}: the reopening reason is filled in`);
    ok(await page.locator('[data-qcr="reopen"]').isDisabled(), `${name}: reopening needs the typed word`);
    await page.fill("[data-qcr-word]", "reopen");
    ok(await page.locator('[data-qcr="reopen"]').isDisabled(), `${name}: the word must be exactly REOPEN`);
    await page.fill("[data-qcr-word]", "REOPEN"); await page.click('[data-qcr="reopen"]');
    await page.waitForFunction(() => window.__server.preps[0].preparation_status === "REVIEW_REQUIRED" && document.querySelector('[data-qcr="verify-open"]'));
    ok(await page.evaluate(() => window.__server.log.filter((l) => l[0] === "rpc_eaushadhi_qc_preparation_reopen_v1").pop()[1].p_confirm) === "REOPEN", `${name}: the typed word is sent to the server`);
    // the usual study: cross-sectional, defaults filled, then saved by itself
    await page.selectOption(sel, "CROSS_SECTIONAL");
    await waitSaves(2);
    let last = (await saves()).pop();
    ok(last.testing_protocol_term_id === "4" && /Cross Sectional Approach/.test(last.other_testing_protocol_text), `${name}: cross-sectional is saved as Others with its wording`);
    ok(last.shelf_life_months === "36" && last.quality_control_mode === "OUT" && /NEW UDAYA/.test(last.portal_laboratory_candidate) && last.source_report_approval_no === "09/48/2015", `${name}: defaults are filled`);
    ok(!last.batches && !last.study_start_date && !last.report_date, `${name}: batches and dates are never guessed`);
    ok(await page.locator('[data-qcr="verify-open"]').isDisabled() && /Still needed before approval.*Batch numbers/.test(await text()), `${name}: Approve waits for the missing fields, which are listed`);
    await page.fill(field("batches"), "3369,4896"); await page.locator(field("batches")).press("Tab");
    await waitSaves(3);
    last = (await saves()).pop();
    ok(last.batches.length === 2, `${name}: a change saves by itself`);
    await page.fill(field("study_start_date"), "2021-10-01");
    await page.locator(field("study_end_date")).focus();
    await waitSaves(4);
    ok(await page.evaluate(() => document.activeElement?.dataset?.qcrField) === "study_end_date", `${name}: saving does not take the person out of the field`);
    await page.fill(field("study_end_date"), "2025-01-04"); await page.fill(field("report_date"), "2025-01-04"); await page.locator(field("batches")).focus();
    await waitSaves(5);
    await page.evaluate(() => { window.__server.preps[0].report = { state: "VERIFIED_BYTES" }; return window.__ui.reload(); });
    await page.waitForFunction(() => /not yet part of the saved study/.test(document.getElementById("tab-qc").textContent));
    ok(await page.locator('[data-qcr="verify-open"]').isDisabled(), `${name}: a report checked after the last save asks for a save first`);
    await page.click('[data-qcr="save"]');
    await page.waitForFunction(() => document.querySelector('[data-qcr="verify-open"]') && !document.querySelector('[data-qcr="verify-open"]').disabled);
    ok(true, `${name}: with everything filled in, Approve is offered`);
    // laboratory lookup failure is said, not hidden
    await page.evaluate(() => { window.__server.cfg.labsFail = true; return window.__ui.reload(); });
    await page.waitForFunction(() => /could not be loaded/.test(document.getElementById("tab-qc").textContent));
    await page.evaluate(() => { window.__server.cfg.labsFail = false; });
    await page.click('[data-qcr="reload-labs"]');
    await page.waitForFunction(() => !/could not be loaded/.test(document.getElementById("tab-qc").textContent));
    ok(true, `${name}: Try again recovers the laboratory list`);
    // the report is referenced here, never collected
    await page.evaluate(() => { Object.assign(window.__server.cfg, { reportState: "REGISTERED_UNVERIFIED" }); return window.__ui.reload(); });
    await page.waitForFunction(() => /not checked/i.test(document.querySelector('[data-testid="qcr-report-reference"]').textContent));
    ok(await page.locator('#tab-qc input[type=file]').count() === 0, `${name}: the QC Register has no upload control`);
    await page.click('[data-qcr="open-documents"]');
    ok(await page.evaluate(() => (window.__openedDocs || []).length === 1), `${name}: Open Documents hands over to the Documents tab`);
    await page.evaluate(() => { Object.assign(window.__server.cfg, { frozen: true }); return window.__ui.reload(); });
    await page.waitForFunction(() => /paused for a few minutes/.test(document.getElementById("tab-qc").textContent));
    ok(await page.locator('[data-qcr="save"], [data-qcr="verify-open"], [data-qcr="reopen-open"]').count() === 0, `${name}: paused means no actions`);
    await page.evaluate(() => { Object.assign(window.__server.cfg, { frozen: false, reportState: null }); return window.__ui.reload(); });
    ok(!/row_version|SQLSTATE|[0-9a-f]{8}-[0-9a-f]{4}-/.test(await text()), `${name}: no technical identifiers on screen`);
    ok((await overflow()) <= 1, `${name}: no horizontal overflow (${await overflow()}px)`);
    ok(await page.evaluate(() => [...document.querySelectorAll('#tab-qc *')].every((e) => e.getBoundingClientRect().right <= document.documentElement.clientWidth + 1)), `${name}: nothing sticks out past the right edge`);
    if (shots) await page.screenshot({ path: path.join(shots, `qc-register-${name}.png`), fullPage: true });
    ok(errors.length === 0, `${name}: no script errors${errors.length ? " " + errors[0] : ""}`);
    await page.close();
  }
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(`${base}/__harness?class=PROPRIETARY`); await page.waitForFunction(() => window.__ready && document.querySelector("#qcRegister"));
  ok(await page.inputValue(sel) === "CROSS_SECTIONAL", "Proprietary product: starts on the cross-sectional study");
  ok(!(await page.locator(`${sel} option`).allTextContents()).includes("N/A"), "Proprietary product: N/A is not offered");
  ok(await page.evaluate(() => window.__server.preps.length) === 0, "Proprietary product: opening the tab writes nothing");
  await page.close();
} finally { await browser.close(); srv.close(); }
console.log(failed ? `\n${failed} browser assertion(s) failed` : "\neaushadhi-client-qc-register-browser: all assertions passed");
process.exit(failed ? 1 : 0);
