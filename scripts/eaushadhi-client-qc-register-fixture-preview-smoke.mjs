/**
 * Builds the fixture preview (Documents tab report card + QC Register, the real client modules) and drives it in a real browser: the whole operator workflow,
 * every fixture product, report states, designation, pause state, read-only role, no network requests of any kind.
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
const PDF = { name: "stability report from lab.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7\nfixture body\n%%EOF") };
try {
  for (const [name, w, h] of [["desktop", 1280, 900], ["phone", 390, 800]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const errors = [], requests = []; page.on("pageerror", (e) => errors.push(String(e))); page.on("request", (r) => { if (!r.url().startsWith("file:") && !r.url().startsWith("data:")) requests.push(r.url()); });
    await page.goto(pathToFileURL(file).href);
    const card = '[data-testid="stability-card"]';
    const cardState = () => page.getAttribute(card, "data-state");
    const waitCard = (s) => page.waitForFunction((x) => document.querySelector('[data-testid="stability-card"]')?.dataset.state === x, s, { timeout: 8000 });
    const docsText = () => page.textContent("#panelDocs");
    const regText = () => page.textContent("#tab-qc");
    const goDocs = async () => { await page.click("#fxTabDocs"); await page.waitForSelector(card); };
    const goQc = async () => { await page.click("#fxTabQc"); await page.waitForSelector("#qcRegister"); };
    const pick = async (id) => { await page.selectOption("#fxProduct", String(id)); await page.waitForFunction((n) => document.getElementById("fxHeading").textContent.includes(`Product ${n}`) && document.querySelector('[data-testid="stability-card"]')?.dataset.mode === "canonical", id); await page.waitForTimeout(100); };
    await page.waitForSelector(card);
    await pick(901);
    // the Documents tab is where the report is collected; the register only references it
    ok(await cardState() === "NOT_REQUIRED" && /not required/i.test(await docsText()) && (await page.locator("#btnChooseReport").count()) === 0, `${name}: Classical N/A: Documents shows no report requirement and no upload`);
    await goQc(); ok(/Used for portal entry/.test(await regText()) && /Not applicable/.test(await regText()), `${name}: Classical fixture shows a verified N/A study used for portal entry`);
    ok(await page.locator('#tab-qc input[type=file], #tab-qc [data-qcr="choose-report"], #tab-qc [data-qcr="check-report"]').count() === 0, `${name}: the QC Register has no report upload or check control`);
    await goDocs();
    // two studies: one selector, the report belongs to the chosen study
    await pick(902);
    ok(await page.locator("#fldReportStudy").count() === 1, `${name}: several studies offer exactly one study selector`);
    await page.selectOption("#fldReportStudy", "s902-2"); await waitCard("VERIFIED");
    ok(/Uploaded and checked/.test(await docsText()), `${name}: the checked report of the second study is shown`);
    await goQc(); ok(/Report checked/.test(await regText()) && (await page.locator(".qcr-study").count()) === 2, `${name}: the register shows the same checked report`);
    await goDocs();
    // an uploaded, unchecked report: check it from the Documents tab; the register follows
    await pick(903); ok(await cardState() === "UNCHECKED" && (await page.locator("#btnCheckReport").count()) === 1, `${name}: Proprietary: unchecked report offers Check file on the Documents tab`);
    await goQc(); ok(/Report uploaded, not checked/.test(await regText()) && (await page.locator('[data-qcr="check-report"]').count()) === 0, `${name}: the register shows the state but offers no check`);
    await page.click('[data-qcr="open-documents"]'); await page.waitForSelector(card);
    ok(await page.locator("#panelDocs").isVisible(), `${name}: Open Documents leads to the report card`);
    await page.selectOption("#fxCheck", "fail"); await page.click("#btnCheckReport"); await waitCard("FAILED");
    ok(/File check failed/.test(await docsText()), `${name}: a failing file check is shown as a failed check`);
    await goQc(); ok(/Report check failed/.test(await regText()), `${name}: the register shows the failed check from the same server state`);
    await goDocs();
    ok(await page.locator("#btnChooseReport").isEnabled() && /Replace report/.test(await page.textContent("#btnChooseReport")), `${name}: a failed report can be replaced`);
    await page.setInputFiles("#fldReportFile", PDF); await page.waitForSelector("#btnUploadReport");
    ok(/Selected stability report from lab\.pdf/.test(await docsText()), `${name}: the chosen file is shown before it is uploaded`);
    await page.selectOption("#fxCheck", "pass"); await page.click("#btnUploadReport"); await waitCard("VERIFIED");
    ok(/Uploaded and checked/.test(await docsText()), `${name}: replacement is uploaded and checked in one step`);
    // unfinished, failed and missing report states, designation
    await pick(904); await goQc();
    ok(/Report check failed/.test(await regText()) && /Report upload not finished/.test(await regText()) && /Report missing/.test(await regText()), `${name}: failed, unfinished and missing report states`);
    await page.click('.qcr-study:nth-child(3) [data-qcr="select"]'); await page.click('[data-qcr="designate-open"]'); await page.fill("[data-qcr-designate-reason]", "Fixture designation reason"); await page.click('[data-qcr="designate"]');
    await page.waitForFunction(() => /Used for portal entry/.test(document.querySelectorAll(".qcr-study")[2].textContent));
    ok(true, `${name}: designation with a reason moves the portal-entry study`);
    await goDocs(); await waitCard("MISSING");
    ok(/Study 3/.test(await docsText()), `${name}: the Documents card follows the designation to the new portal-entry study`);
    // pause: no action in either tab
    await page.check("#fxPause"); await page.waitForFunction(() => /paused for a few minutes/.test(document.getElementById("panelDocs").textContent));
    ok(await page.locator("#stabilityReportHost button:not([disabled])").count() === 0, `${name}: cutover pause removes every Documents action`);
    await goQc(); await page.waitForFunction(() => /paused for a few minutes/.test(document.getElementById("tab-qc").textContent));
    ok(await page.locator("[data-qcr=save], [data-qcr=verify-open], [data-qcr=add-study], [data-qcr=designate-open], [data-qcr=check-report]").count() === 0, `${name}: cutover pause removes every register action`);
    if (shots) await page.screenshot({ path: path.join(shots, `fixture-preview-pause-${name}.png`), fullPage: true });
    await page.uncheck("#fxPause");
    // read-only viewer
    await page.selectOption("#fxRole", "read"); await goDocs(); await pick(903);
    ok(await page.locator("#stabilityReportHost button:not([disabled])").filter({ hasNotText: /Open/ }).count() === 0, `${name}: a read-only viewer can change nothing`);
    await page.selectOption("#fxRole", "edit");
    // the complete workflow on an empty Proprietary product: study first, then the report, in either tab
    await pick(905);
    ok(await cardState() === "NO_STUDY" && /QC Register/.test(await docsText()), `${name}: Proprietary without a study sends the operator to the QC Register`);
    await page.click("#btnReportOpenQc"); await page.waitForSelector("#qcRegister");
    ok(/No study has been entered/.test(await regText()), `${name}: empty Proprietary product`);
    await page.click('[data-qcr="add-study"]').catch(() => {});
    ok(!(await page.locator('[data-qcr-field="testing_protocol_term_id"] option').allTextContents()).includes("N/A"), `${name}: N/A is not offered for Proprietary`);
    await page.selectOption('[data-qcr-field="testing_protocol_term_id"]', "1"); await page.click('[data-qcr="save"]');
    await page.waitForFunction(() => document.querySelectorAll(".qcr-study").length === 1);
    ok(/Report missing/.test(await regText()), `${name}: the register shows the report as missing and offers only the Documents hand-over`);
    await page.click('[data-qcr="open-documents"]'); await waitCard("MISSING");
    ok(await page.locator("#fldReportStudy").count() === 0, `${name}: one study needs no selector or designation step`);
    await page.setInputFiles("#fldReportFile", PDF); await page.click("#btnUploadReport"); await waitCard("VERIFIED");
    await goQc(); ok(/Report checked/.test(await regText()), `${name}: after the upload the register shows the checked report`);
    ok(!/row_version|SQLSTATE|[0-9a-f]{8}-[0-9a-f]{4}-|stability report from lab|EAUSHADHI_P/.test(await regText() + await docsText()), `${name}: no file name, path, id or revision number is shown to the operator`);
    ok(requests.length === 0, `${name}: no network request left the page (${requests.length})`);
    ok(await page.evaluate(async () => { try { await fetch("https://example.invalid/"); return false; } catch { return true; } }), `${name}: fetch is refused inside the preview`);
    for (const t of ["docs", "qc"]) { await (t === "docs" ? goDocs() : goQc()); ok((await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 1, `${name}: no horizontal overflow on ${t}`); if (shots) await page.screenshot({ path: path.join(shots, `fixture-preview-${t}-${name}.png`), fullPage: true }); }
    ok(errors.length === 0, `${name}: no script errors${errors[0] ? " " + errors[0] : ""}`);
    await page.close();
  }
} finally { await browser.close(); }
console.log(failed ? `\n${failed} assertion(s) failed` : "\neaushadhi-client-qc-register-fixture-preview-smoke: all assertions passed");
process.exit(failed ? 1 : 0);
