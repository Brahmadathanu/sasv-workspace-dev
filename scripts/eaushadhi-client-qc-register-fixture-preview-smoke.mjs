/**
 * Builds the fixture preview and drives it in a real browser: every fixture product, report states, designation, pause state, no network requests of any kind.
 * Needs playwright-core and Edge/Chrome (PLAYWRIGHT_MODULE, BROWSER_EXE). SHOT_DIR optional.
 */
import { execFileSync } from "node:child_process"; import path from "node:path"; import { createRequire } from "node:module"; import { fileURLToPath, pathToFileURL } from "node:url"; import fs from "node:fs"; import os from "node:os";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const exe = process.env.BROWSER_EXE || ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome"].find((p) => fs.existsSync(p));
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "qcfx-")), "preview.html");
execFileSync(process.execPath, [path.join(root, "scripts/build-qc-register-fixture-preview.mjs"), file], { stdio: "pipe" });
const shots = process.env.SHOT_DIR; let failed = 0;
const ok = (c, m) => { console.log(`${c ? "OK  " : "FAIL"} ${m}`); if (!c) failed += 1; };
const browser = await chromium.launch({ executablePath: exe, headless: true });
try {
  for (const [name, w, h] of [["desktop", 1280, 900], ["phone", 390, 800]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const errors = [], requests = []; page.on("pageerror", (e) => errors.push(String(e))); page.on("request", (r) => { if (!r.url().startsWith("file:") && !r.url().startsWith("data:")) requests.push(r.url()); });
    await page.goto(pathToFileURL(file).href);
    await page.waitForSelector("#qcRegister");
    const text = () => page.textContent("#tab-qc");
    const pick = async (id) => { await page.selectOption("#fxProduct", String(id)); await page.waitForTimeout(150); await page.waitForSelector("#qcRegister"); };
    ok(/Used for portal entry/.test(await text()) && /Not applicable/.test(await text()), `${name}: Classical fixture shows a verified N/A study used for portal entry`);
    await pick(902); ok(/Report checked/.test(await text()) && (await page.locator(".qcr-study").count()) === 2, `${name}: Classical with a second, checked stability study`);
    await pick(903); ok(/Report uploaded, not checked/.test(await text()) && (await page.locator('[data-qcr="check-report"]').count()) === 1, `${name}: Proprietary: unchecked report offers Check file`);
    await page.selectOption("#fxCheck", "fail"); await page.click('[data-qcr="check-report"]');
    await page.waitForFunction(() => /Report check failed/.test(document.getElementById("tab-qc").textContent));
    ok(true, `${name}: a failing file check is shown as a failed check`);
    await pick(904); ok(/Report check failed/.test(await text()) && /Report upload not finished/.test(await text()) && /Report missing/.test(await text()), `${name}: failed, unfinished and missing report states`);
    await page.click('.qcr-study:nth-child(3) [data-qcr="select"]'); await page.click('[data-qcr="designate-open"]'); await page.fill("[data-qcr-designate-reason]", "Fixture designation reason"); await page.click('[data-qcr="designate"]');
    await page.waitForFunction(() => /Used for portal entry/.test(document.querySelectorAll(".qcr-study")[2].textContent));
    ok(true, `${name}: designation with a reason moves the portal-entry study`);
    await page.check("#fxPause"); await page.waitForFunction(() => /paused for a few minutes/.test(document.getElementById("tab-qc").textContent));
    ok(await page.locator("[data-qcr=save], [data-qcr=verify-open], [data-qcr=add-study], [data-qcr=designate-open], [data-qcr=check-report]").count() === 0, `${name}: cutover pause removes every action`);
    if (shots) await page.screenshot({ path: path.join(shots, `fixture-preview-pause-${name}.png`), fullPage: true });
    await page.uncheck("#fxPause");
    await pick(905); ok(/No study has been entered/.test(await text()), `${name}: empty Proprietary product`);
    await page.click('[data-qcr="add-study"]').catch(() => {}); await page.selectOption('[data-qcr-field="testing_protocol_term_id"]', "1");
    ok(!(await page.locator('[data-qcr-field="testing_protocol_term_id"] option').allTextContents()).includes("N/A"), `${name}: N/A is not offered for Proprietary`);
    ok(requests.length === 0, `${name}: no network request left the page (${requests.length})`);
    ok(await page.evaluate(async () => { try { await fetch("https://example.invalid/"); return false; } catch { return true; } }), `${name}: fetch is refused inside the preview`);
    ok((await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 1, `${name}: no horizontal overflow`);
    if (shots) await page.screenshot({ path: path.join(shots, `fixture-preview-${name}.png`), fullPage: true });
    ok(errors.length === 0, `${name}: no script errors${errors[0] ? " " + errors[0] : ""}`);
    await page.close();
  }
} finally { await browser.close(); }
console.log(failed ? `\n${failed} assertion(s) failed` : "\neaushadhi-client-qc-register-fixture-preview-smoke: all assertions passed");
process.exit(failed ? 1 : 0);
