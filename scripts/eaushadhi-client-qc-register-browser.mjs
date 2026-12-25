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
  for (const [name, w, h] of [["desktop", 1280, 900], ["tablet", 768, 1024], ["phone", 390, 800]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const errors = []; page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(`${base}/__harness?class=CLASSICAL`);
    await page.waitForFunction(() => window.__ready && document.querySelector("#qcRegister, .qcr"), null, { timeout: 8000 });
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    ok(/No study has been entered/.test(await page.textContent("#tab-qc")), `${name}: empty product starts with a plain empty state`);
    // new study: choose N/A (offered because the product is Classical)
    await page.click('[data-qcr="add-study"]').catch(() => {});
    const sel = page.locator('[data-qcr-field="testing_protocol_term_id"]');
    ok((await sel.locator("option").allTextContents()).includes("N/A"), `${name}: N/A is offered for a Classical product`);
    await sel.selectOption("9");
    ok(/Stability report not required/.test(await page.textContent("#tab-qc")), `${name}: N/A shows 'Stability report not required'`);
    ok((await page.locator('[data-qcr-field="study_start_date"]').count()) === 0 && (await page.locator('[data-qcr-field="batches"]').count()) === 0, `${name}: study fields are hidden for N/A`);
    await page.click('[data-qcr="save"]');
    await page.waitForFunction(() => /Study 1/.test(document.getElementById("tab-qc").textContent));
    ok(await page.evaluate(() => JSON.stringify(window.__server.preps[0].draft_payload)) === '{"testing_protocol_term_id":"9"}', `${name}: only the protocol is saved for N/A`);
    ok(/Used for portal entry/.test(await page.textContent("#tab-qc")), `${name}: the first study is shown as the portal-entry study`);
    await page.click('[data-qcr="verify-open"]'); await page.check("[data-qcr-attest]"); await page.click('[data-qcr="verify"]');
    await page.waitForFunction(() => /Verified/.test(document.getElementById("tab-qc").textContent));
    ok(await page.evaluate(() => window.__server.preps[0].preparation_status) === "VERIFIED", `${name}: N/A study verifies without a report`);
    await page.click('[data-qcr="reopen-open"]'); await page.fill("[data-qcr-reason]", "Classification re-checked"); await page.click('[data-qcr="reopen"]');
    await page.waitForFunction(() => window.__server.preps[0].preparation_status === "REVIEW_REQUIRED");
    ok(true, `${name}: reopen works`);
    // add a genuine study, then designate it
    await page.click('[data-qcr="add-study"]'); await page.locator('[data-qcr-field="testing_protocol_term_id"]').selectOption("1");
    ok((await page.locator('[data-qcr-field="batches"]').count()) === 1, `${name}: a genuine protocol shows study fields`);
    await page.click('[data-qcr="save"]');
    await page.waitForFunction(() => document.querySelectorAll(".qcr-study").length === 2);
    await page.click('.qcr-study:nth-child(2) [data-qcr="select"]');
    ok(await page.locator('[data-qcr="designate-open"]').count() === 1, `${name}: a non-designated study offers 'Use this study for portal entry'`);
    await page.click('[data-qcr="designate-open"]');
    ok(await page.locator('[data-qcr="designate"]').isDisabled(), `${name}: designation needs an operator-written reason (button disabled while empty)`);
    await page.fill("[data-qcr-designate-reason]", "too short");
    ok(await page.locator('[data-qcr="designate"]').isDisabled(), `${name}: a reason under 10 characters is not enough`);
    await page.fill("[data-qcr-designate-reason]", "Second study matches the portal-entry report");
    await page.click('[data-qcr="designate"]');
    await page.waitForFunction(() => window.__server.state().head === "p2");
    ok(await page.evaluate(() => window.__server.log.filter((l) => l[0] === "rpc_eaushadhi_qc_designate_entry_preparation_v1").pop()[1].p_reason) === "Second study matches the portal-entry report", `${name}: the operator's own reason is what is recorded`);
    ok(/Used for portal entry/.test(await page.textContent(".qcr-study:nth-child(2)")), `${name}: designation moves to the chosen study`);
    // unsaved changes are protected when moving to another study or adding one
    await page.click('.qcr-study:nth-child(1) [data-qcr="select"]');
    await page.click('.qcr-study:nth-child(2) [data-qcr="select"]');
    await page.fill('[data-qcr-field="shelf_life_months"]', "36");
    await page.evaluate(() => { window.__discardAnswer = false; window.__discards = 0; });
    await page.click('.qcr-study:nth-child(1) [data-qcr="select"]');
    ok(await page.evaluate(() => window.__discards) === 1 && await page.inputValue('[data-qcr-field="shelf_life_months"]') === "36", `${name}: choosing another study with unsaved changes asks first and Keep editing keeps them`);
    await page.click('[data-qcr="add-study"]');
    ok(await page.evaluate(() => window.__discards) === 2 && await page.inputValue('[data-qcr-field="shelf_life_months"]') === "36", `${name}: adding a study with unsaved changes asks first`);
    ok(await page.evaluate(() => window.__ui.hasUnsaved()), `${name}: the screen reports unsaved changes (used for product switching and leaving the page)`);
    await page.evaluate(() => { window.__discardAnswer = true; });
    await page.click('.qcr-study:nth-child(1) [data-qcr="select"]');
    ok(!(await page.evaluate(() => window.__ui.hasUnsaved())), `${name}: Discard moves on and clears the unsaved state`);
    // laboratory lookup: failed is not the same as empty
    await page.click('.qcr-study:nth-child(2) [data-qcr="select"]');
    ok((await page.locator('[data-qcr-field="portal_laboratory_candidate"] option').allTextContents()).includes("Test Laboratory"), `${name}: laboratories load from the server`);
    await page.evaluate(() => { window.__server.cfg.labsFail = true; return window.__ui.reload(); });
    await page.waitForFunction(() => /could not be loaded/.test(document.getElementById("tab-qc").textContent));
    ok(await page.locator('[data-qcr="reload-labs"]').count() === 1, `${name}: a failed laboratory lookup says so and offers Try again`);
    await page.evaluate(() => { window.__server.cfg.labsFail = false; });
    await page.click('[data-qcr="reload-labs"]');
    await page.waitForFunction(() => !/could not be loaded/.test(document.getElementById("tab-qc").textContent));
    ok(await page.locator('[data-qcr="reload-labs"]').count() === 0, `${name}: Try again recovers the list`);
    await page.evaluate(() => { window.__server.cfg.labsEmpty = true; return window.__ui.reload(); });
    await page.waitForFunction(() => /No laboratories are set up/.test(document.getElementById("tab-qc").textContent));
    ok(!/could not be loaded/.test(await page.textContent("#tab-qc")), `${name}: a genuinely empty list is described differently from a failure`);
    await page.evaluate(() => { window.__server.cfg.labsEmpty = false; return window.__ui.reload(); });
    // the report is REFERENCED here, never collected: its server state is shown, and the only action is to open the Documents tab
    await page.evaluate(() => { Object.assign(window.__server.cfg, { reportState: "REGISTERED_UNVERIFIED", canCheck: true }); return window.__ui.reload(); });
    await page.waitForSelector('[data-testid="qcr-report-reference"]');
    ok(await page.locator('[data-qcr="choose-report"], [data-qcr="check-report"], [data-qcr-file], input[type=file]').count() === 0, `${name}: the QC Register has no report upload or check control`);
    ok(/uploaded, not yet checked|not checked/i.test(await page.textContent('[data-testid="qcr-report-reference"]')), `${name}: the register shows the report state the server reports`);
    await page.click('[data-qcr="open-documents"]');
    ok(await page.evaluate(() => (window.__openedDocs || []).length === 1 && window.__openedDocs[0] === 301), `${name}: Open Documents hands over to the Documents tab for this product`);
    await page.evaluate(() => { window.__server.cfg.reportState = "BYTES_MISMATCH"; return window.__ui.reload(); });
    await page.waitForFunction(() => /check failed/i.test(document.querySelector('[data-testid="qcr-report-reference"]')?.textContent || ""));
    ok(true, `${name}: a failed byte check is shown as a failure on the register (state re-read from the server)`);
    // cutover pause: one calm banner, no actions the server would refuse
    await page.evaluate(() => { Object.assign(window.__server.cfg, { frozen: true, reportState: "REGISTERED_UNVERIFIED", canCheck: false }); return window.__ui.reload(); });
    await page.waitForFunction(() => /paused for a few minutes/.test(document.getElementById("tab-qc").textContent));
    const paused = await page.evaluate(() => ["save", "verify-open", "reopen-open", "add-study", "designate-open"].filter((n) => document.querySelector(`[data-qcr="${n}"]`)));
    ok(paused.length === 0, `${name}: while changes are paused no editing, checking or designation actions are offered (${paused.join(",") || "none"})`);
    await page.evaluate(() => { Object.assign(window.__server.cfg, { frozen: false, reportState: null }); return window.__ui.reload(); });
    await page.waitForFunction(() => !/paused for a few minutes/.test(document.getElementById("tab-qc").textContent));
    // switching the genuine study to N/A with details requires an acknowledgement
    const txt = await page.textContent("#tab-qc");
    ok(!/row_version|SQLSTATE|[0-9a-f]{8}-[0-9a-f]{4}-/.test(txt), `${name}: no technical identifiers on screen`);
    ok((await overflow()) <= 1, `${name}: no horizontal overflow (${await overflow()}px)`);
    if (shots) await page.screenshot({ path: path.join(shots, `qc-register-${name}.png`), fullPage: true });
    ok(errors.length === 0, `${name}: no script errors${errors.length ? " " + errors[0] : ""}`);
    await page.close();
  }
  // Proprietary negative control
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(`${base}/__harness?class=PROPRIETARY`); await page.waitForFunction(() => window.__ready && document.querySelector(".qcr"));
  await page.click('[data-qcr="add-study"]').catch(() => {});
  ok(!(await page.locator('[data-qcr-field="testing_protocol_term_id"] option').allTextContents()).includes("N/A"), "Proprietary product: N/A is not offered");
  ok(/always need a stability study/.test(await page.textContent("#tab-qc")), "Proprietary product: the screen says a study and report are required");
  await page.close();
} finally { await browser.close(); srv.close(); }
console.log(failed ? `\n${failed} browser assertion(s) failed` : "\neaushadhi-client-qc-register-browser: all assertions passed");
process.exit(failed ? 1 : 0);
