// Executive Intelligence integration of Periodic Reporting (the eighth lens, full width), against the in-repo mock server.
// Chromium only (WebKit is not installable in every environment). Run: node --test scripts/periodic-reporting/client/integration.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { startServer, launch, openApp } from "./harness.mjs";

const root = new URL("../../../", import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), "utf8");
let server, base, browser;
test.before(async () => { ({ server, base } = await startServer()); browser = await launch(); });
test.after(async () => { await browser?.close(); server?.close(); });
const open = (o = {}) => openApp(browser, base, o);

test("not a standalone module: no page, no registration artefacts, no header button; Periodic Reporting is an EI lens", () => {
  assert.equal(fs.existsSync(new URL("public/shared/periodic-reporting.html", root)), false);
  assert.equal(fs.existsSync(new URL("docs/executive-intelligence-r2/PERIODIC_REPORTING_MODULE_REGISTRATION.sql", root)), false);
  const html = read("public/shared/executive-mis-dashboard.html");
  assert.equal((html.match(/id="openPeriodic"/g) || []).length, 0);
  assert.doesNotMatch(html, /ei-periodic-(launcher|drawer)/);
  assert.match(read("public/shared/js/executive-intelligence-model.js"), /id: "periodic", label: "Periodic Reporting"/);
  assert.doesNotMatch(read("public/shared/js/module-registry.js"), /periodic/i);
  assert.equal(fs.readdirSync(new URL("supabase/migrations/", root)).some((f) => /periodic_reporting.*regist|module_regist.*periodic/i.test(f)), false);
});

test("existing wiring is untouched: service worker, module registry and migrations unchanged", async () => {
  const { execFileSync } = await import("node:child_process");
  const { fileURLToPath } = await import("node:url");
  const diff = execFileSync("git", ["diff", "--name-only", "origin/main", "--", "public/sw.js", "public/shared/js/module-registry.js", "supabase/migrations"], { cwd: fileURLToPath(new URL(".", root)) }).toString().trim();
  assert.equal(diff, "");
});

test("issuer: Periodic Reporting is the eighth lens at full width; Generate Report makes one on-demand read and stores nothing; leaving the lens clears it", async () => {
  const app = await open({ open: true });
  const p = app.page;
  assert.equal(await p.locator("#detailTabs [data-tab]").count(), 8);
  assert.equal(await p.locator("#openPeriodic").count(), 0, "no header button");
  assert.equal(await p.locator(".pr-lens .xs-bar .sx-tab").first().textContent(), "Daily Brief", "the report tabs follow the Sales Performance pattern");
  assert.equal(await p.locator(".pr-lens .pr-doc").count(), 0, "nothing is shown before Generate Report");
  assert.equal(app.mock.st.calls.filter((c) => /^ei_periodic_/.test(c.name)).length, 0, "nothing is read before Generate Report");
  await p.click('[data-act="run"]');
  await p.waitForSelector(".pr-lens .pr-doc");
  await p.waitForSelector(".pr-lens .pr-gen", { state: "detached", timeout: 40000 });
  assert.deepEqual(app.mock.st.calls.filter((c) => /^ei_periodic_/.test(c.name)).map((c) => c.name), ["ei_periodic_report_document_v1"], "one complete non-persistent document read; no snapshot, page, section or publication call");
  assert.equal(app.mock.st.snapshots.size, 0);
  const w = await p.evaluate(() => ({ doc: document.querySelector(".pr-lens .pr-doc").getBoundingClientRect().width, card: document.querySelector(".ei-shell .detail-section").getBoundingClientRect().width }));
  assert.ok(w.doc > w.card * 0.9, `report uses the available width (${Math.round(w.doc)} of ${Math.round(w.card)})`);
  assert.equal(await p.locator("#detailTabs [data-tab]").first().isVisible(), true, "the lens rail stays available");
  await p.click("#lensTab-overview");
  await p.waitForSelector(".pr-lens", { state: "detached" });
  assert.equal(await p.evaluate(() => document.body.classList.contains("pr-ws-open")), false);
  await app.close();
});

test("no saved copies, archive, frozen or publication surface; no browser storage of report data; switching format does not read the report again", { timeout: 240000 }, async () => {
  const app = await open({ open: true, contextOptions: { acceptDownloads: true } });
  const p = app.page;
  await p.click('.pr-lens .xs-tabs [data-act="kind"][data-k="weekly"]');
  await p.click('[data-act="run"]');
  await p.waitForSelector(".pr-lens .pr-doc");
  await p.waitForSelector(".pr-lens .pr-gen", { state: "detached", timeout: 40000 });
  const text = await p.locator(".pr-lens .pr-bar, .pr-lens .pr-toolbar").allInnerTexts().then((t) => t.join(" ")); // the interface; report content carries source names
  assert.doesNotMatch(text, /saved cop|frozen|snapshot|archive|publication/i);
  assert.equal(await p.locator('.pr-lens [data-act="generate"], .pr-lens [data-act="publish"], .pr-lens [data-act="open"], .pr-lens .pr-open, .pr-lens .pr-more').count(), 0);
  assert.deepEqual(await p.locator(".pr-lens .pr-actions button").allTextContents(), ["Share infographic", "Download PDF"], "two prominent exports");
  await p.click('.pr-lens [data-act="share-image"]');
  await p.waitForSelector(".pr-dlg img", { timeout: 60000 });
  const img = await p.evaluate(() => { const i = document.querySelector(".pr-dlg img"); return [i.naturalWidth, i.naturalHeight]; });
  assert.equal(img[0], 1080, "one portrait image, 1080 px wide");
  assert.ok(img[1] > 1080 && img[1] < 4200, `a single concise infographic (${img[1]} px high)`);
  assert.equal(await p.locator(".pr-dlg a[download]").count(), 1, "image download fallback");
  await p.click('.pr-dlg [data-act="dlg-close"]');
  const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 120000 }), p.click('.pr-lens [data-act="pdf"]')]);
  assert.match(dl.suggestedFilename(), /^SASV-weekly-\d{4}-\d{2}-\d{2}\.pdf$/);
  const server = app.mock.st.calls.filter((c) => /^ei_periodic_/.test(c.name));
  assert.deepEqual(server.map((c) => c.name), ["ei_periodic_report_document_v1"], "the same in-memory document served the screen, the image and the PDF");
  const stored = await p.evaluate(async () => ({ local: Object.keys(localStorage).filter((k) => /periodic|report/i.test(k)), session: Object.keys(sessionStorage).filter((k) => /periodic|report/i.test(k)), idb: (indexedDB.databases ? (await indexedDB.databases()).map((d) => d.name).filter((n) => /periodic|report/i.test(n || "")) : []) }));
  assert.deepEqual(stored, { local: [], session: [], idb: [] }, "nothing about the report is persisted in the browser");
  await app.close();
});

test("changing the period or report discards the held document; a new Generate Report reads again", async () => {
  const app = await open({ open: true });
  const p = app.page;
  await p.click('[data-act="run"]'); await p.waitForSelector(".pr-lens .pr-doc");
  await p.fill("#prDate", "2026-12-10");
  await p.waitForSelector(".pr-lens .pr-idle");
  assert.equal(await p.locator('.pr-lens [data-act="share-image"]').isDisabled(), true, "exports wait for a new report");
  await p.click('[data-act="run"]'); await p.waitForSelector(".pr-lens .pr-doc");
  assert.equal(app.mock.st.calls.filter((c) => c.name === "ei_periodic_report_document_v1").length, 2);
  await app.close();
});

test("first press of Generate Report is enough: exports are enabled even when the lens opened before issuing rights were confirmed", async () => {
  const app = await open({ open: true, mockOptions: { eiCaps: "viewer" } });
  const p = app.page;
  await p.click('[data-act="run"]');
  await p.waitForSelector(".pr-lens .pr-doc");
  await p.waitForSelector(".pr-lens .pr-gen", { state: "detached", timeout: 40000 });
  assert.equal(await p.locator('.pr-lens [data-act="share-image"]').isDisabled(), false);
  assert.equal(await p.locator('.pr-lens [data-act="pdf"]').isDisabled(), false);
  assert.equal(app.mock.st.calls.filter((c) => c.name === "ei_periodic_report_document_v1").length, 1);
  await app.close();
});

test("one Sales-style date control per report; views sit inside the report; idle text is specific to each report", async () => {
  const app = await open({ open: true });
  const p = app.page;
  assert.equal(await p.locator("#prPeriod, #prArchive").count(), 0, "no second period drop-down");
  assert.equal(await p.locator("#prDate").getAttribute("type"), "date");
  assert.deepEqual(await p.locator(".pr-lens .xs-tabs [role=tab]").allTextContents(), ["Daily Brief", "Weekly Review", "Monthly Executive", "Manufacturing Statement"], "the tab bar holds the reports only");
  assert.match(await p.locator(".pr-idle-how").innerText(), /Pick the day/);
  await p.click('.pr-lens .xs-tabs [data-k="weekly"]');
  assert.match(await p.locator(".pr-idle-how").innerText(), /Monday to Sunday/);
  await p.click('.pr-lens .xs-tabs [data-k="monthly"]');
  assert.equal(await p.locator("#prDate").getAttribute("type"), "month");
  assert.equal(await p.locator(".pr-viewbar").count(), 0, "no views before a report exists");
  await p.click('[data-act="run"]'); await p.waitForSelector(".pr-lens .pr-doc");
  assert.deepEqual((await p.locator(".pr-viewbar .pr-views [role=tab]").allTextContents()).map((t) => t.replace(/\s*\(\d+\)/, "")), ["Report", "Annexures", "Source notes"]);
  await app.close();
});

const pickStages = async (p, stages) => {
  await p.waitForSelector(".pr-dlg .pr-stage-set");
  for (const t of ["WIP", "FG_BULK", "BOTTLED"]) await p.setChecked(`.pr-dlg input[value="${t}"]`, stages.includes(t));
};
test("Manufacturing statement: Generate opens the stage dialog (all three by default, at least one required, Esc and backdrop cancel without a read); no approved close shows the Finance message, no amount, no export", async () => {
  const app = await open({ open: true, mockOptions: { wipState: "none" } });
  const p = app.page, docCalls = () => app.mock.st.calls.filter((c) => c.name === "ei_periodic_report_document_v1");
  await p.click('.pr-lens .xs-tabs [data-act="kind"][data-k="wip"]');
  await p.click('[data-act="run"]');
  await p.waitForSelector(".pr-dlg .pr-stage-set");
  assert.deepEqual(await p.locator('.pr-dlg input[name="stage"]:checked').evaluateAll((n) => n.map((x) => x.value)), ["WIP", "FG_BULK", "BOTTLED"], "default: all three stages");
  assert.deepEqual(await p.locator(".pr-dlg .pr-stage-opt span").allTextContents(), ["Work in process", "Finished bulk", "Bottled stock"]);
  await pickStages(p, []);
  await p.click('.pr-dlg [data-act="stage-go"]');
  assert.equal(await p.locator(".pr-dlg .pr-stage-err").isVisible(), true, "at least one stage is required");
  assert.equal(docCalls().length, 0, "nothing is read for an empty selection");
  await p.keyboard.press("Escape");
  assert.equal(await p.locator(".pr-dlg").count(), 0, "Esc closes the dialog without a read");
  assert.equal(docCalls().length, 0);
  await p.click('[data-act="run"]'); await p.waitForSelector(".pr-dlg");
  await p.mouse.click(5, 5);
  assert.equal(await p.locator(".pr-dlg").count(), 0, "the backdrop closes the dialog");
  await p.click('[data-act="run"]'); await pickStages(p, ["FG_BULK", "BOTTLED"]);
  await p.click('.pr-dlg [data-act="stage-go"]');
  await p.waitForSelector(".pr-lens .pw-gate");
  assert.match(await p.locator(".pr-lens .pw-gate").innerText(), /Finance-approved month-end inventory not yet available/);
  assert.equal(await p.locator('.pr-lens [data-act="pdf"]').isDisabled(), true);
  assert.equal(await p.locator('.pr-lens [data-act="share-image"]').count(), 0, "no infographic for the statement");
  assert.equal(await p.locator('.pr-lens [data-act="wip-xlsx"]').count(), 0, "no spreadsheet");
  assert.doesNotMatch(await p.locator(".pr-lens").innerText(), /₹\s?\d/, "no amount is shown");
  assert.equal(app.mock.st.snapshots.size, 0);
  assert.equal(docCalls().length, 1, "one refused attempt, never retried"); assert.deepEqual(docCalls()[0].args.p_stages, ["FG_BULK", "BOTTLED"], "the selected stages are sent in canonical order");
  await app.close();
});

test("Manufacturing statement: a qualified close shows the exact statement for the selected stages with scope labels, exports a PDF only, and never the trial", { timeout: 240000 }, async () => {
  const app = await open({ open: true, mockOptions: { wipState: "bank" }, contextOptions: { acceptDownloads: true } });
  const p = app.page;
  await p.click('.pr-lens .xs-tabs [data-act="kind"][data-k="wip"]');
  await p.click('[data-act="run"]'); await pickStages(p, ["WIP", "BOTTLED"]);
  await p.click('.pr-dlg [data-act="stage-go"]');
  await p.waitForSelector(".pr-lens .pw-doc");
  const t = await p.locator(".pr-lens .pw-doc").innerText();
  assert.match(t, /Work in process, Bottled stock only · excluded: Finished bulk/);
  assert.match(t, /Yashti Lehyam 450 g/); assert.doesNotMatch(t, /Finished bulk\s+\d+ line/, "an excluded stage is not listed");
  assert.match(t, /Bank total \(rounded by the server\)/);
  assert.equal(await p.locator('.pr-lens [data-act="pdf"]').isDisabled(), false);
  assert.equal(await p.locator('.pr-lens [data-act="wip-xlsx"]').count(), 0);
  const [dl] = await Promise.all([p.waitForEvent("download"), p.click('.pr-lens [data-act="pdf"]')]);
  assert.match(dl.suggestedFilename(), /^SASV-Manufacturing-Statement-2026-11-30-WIP-BOTTLED\.pdf$/);
  await app.close();
});

test("Manufacturing statement: the current-position trial is separate, labelled internal, carries no bank total, no export, and respects the stage selection and denial", async () => {
  const app = await open({ open: true, mockOptions: { wipState: "none" } });
  const p = app.page, trialCalls = () => app.mock.st.calls.filter((c) => c.name === "ei_periodic_manufacturing_trial_v1");
  await p.click('.pr-lens .xs-tabs [data-act="kind"][data-k="wip"]');
  await p.click('[data-act="trial"]'); await pickStages(p, ["WIP", "FG_BULK"]);
  await p.click('.pr-dlg [data-act="stage-go"]');
  await p.waitForSelector(".pr-lens .pw-doc[data-trial]");
  const t = await p.locator(".pr-lens .pw-doc").innerText();
  assert.match(t, /INTERNAL CURRENT-POSITION TRIAL/); assert.match(t, /not a closing position/); assert.match(t, /Bank total\s*None/i);
  assert.doesNotMatch(t, /Yashti/, "an unselected stage is not shown");
  assert.equal(await p.locator('.pr-lens [data-act="pdf"]').isDisabled(), true, "the trial is never exported");
  assert.deepEqual(trialCalls().map((c) => c.args), [{ p_stages: ["WIP", "FG_BULK"] }], "no date and no rate-run override");
  assert.equal(app.mock.st.calls.filter((c) => c.name === "ei_periodic_report_document_v1").length, 0, "the trial never calls the official document");
  await app.close();
  const v = await open({ open: true, mockOptions: { caps: "viewer" } });
  await v.page.click('.pr-lens .xs-tabs [data-act="kind"][data-k="wip"]');
  await v.page.click('[data-act="trial"]'); await v.page.waitForSelector(".pr-dlg"); await v.page.click('.pr-dlg [data-act="stage-go"]');
  await v.page.waitForSelector(".pr-lens .pw-gate");
  assert.match(await v.page.locator(".pr-lens .pw-gate").innerText(), /do not have permission/i, "a permission refusal is distinct from an unavailable close");
  await v.close();
});

for (const preset of ["viewer", "denied"]) {
  test(`capability preset "${preset}" is honoured`, async () => {
    const app = await open({ mockOptions: { caps: preset } });
    await app.page.waitForTimeout(1500);
    const visible = (await app.page.locator("#lensTab-periodic").count()) > 0;
    if (preset === "viewer") {
      assert.equal(visible, true);
      await app.page.click("#lensTab-periodic"); await app.page.waitForSelector(".pr-lens .pr-bar");
      await app.page.click('[data-act="run"]'); await app.page.waitForSelector(".pr-lens .pr-doc");
      await app.page.waitForSelector(".pr-lens .pr-gen", { state: "detached", timeout: 40000 });
      assert.equal(await app.page.locator('[data-act="share-image"]').isDisabled(), true, "a preview grants no export");
      assert.equal(await app.page.locator('[data-act="pdf"]').isDisabled(), true);
      assert.match(await app.page.locator(".pr-lens").innerText(), /read-only preview/i);
      assert.equal(app.mock.st.calls.filter((c) => c.name === "ei_periodic_report_document_v1").length, 0, "the complete-document RPC needs issuing rights and is not called");
      assert.ok(app.mock.st.calls.some((c) => c.name === "ei_periodic_report_section_v1"), "the permission-restricted preview is read section by section");
    } else assert.equal(visible, false);
    await app.close();
  });
}

test("sign-out clears report content and ends the session view", async () => {
  const app = await open({ open: true });
  const p = app.page;
  await p.click('[data-act="run"]'); await p.waitForSelector(".pr-lens .pr-doc");
  await p.evaluate(() => window.__authListeners.forEach((cb) => cb("SIGNED_OUT")));
  await p.waitForSelector(".pr-lens .pr-denied");
  assert.equal(await p.locator(".pr-lens .pr-doc").count(), 0, "report content is cleared");
  await app.close();
});

test("a refused (42501) or incomplete document is never shown or exported", async () => {
  const app = await open({ open: true });
  const p = app.page;
  app.mock.st.failDocument = { response: { status: 403, text: JSON.stringify({ code: "42501", message: "denied" }) } };
  await p.click('[data-act="run"]');
  await p.waitForSelector(".pr-lens .pr-error, .pr-lens .pr-idle, .pr-lens .pr-denied");
  assert.equal(await p.locator(".pr-lens .pr-doc").count(), 0);
  assert.equal(await p.locator('.pr-lens [data-act="pdf"]').isDisabled(), true);
  await app.close();
  const app2 = await open({ open: true });
  const q = app2.page;
  app2.mock.st.failDocument = { response: { status: 200, text: JSON.stringify({ contract_version: 1, kind: "daily", report_id: "sasv:daily:2020-01-01", to: "2020-01-01", generation_state: "ON_DEMAND", sections: {} }) } };
  await q.click('[data-act="run"]');
  await q.waitForSelector(".pr-lens .pr-error");
  assert.match(await q.locator(".pr-lens .pr-error").innerText(), /did not match|incomplete/i);
  assert.equal(await q.locator(".pr-lens .pr-doc").count(), 0);
  await app2.close();
});

// ---- exports: the complete PDF; ₹ in PDFs; Safari fallback; no acceptance tooling; service worker ------------------------------
import { PdfDoc, winAnsi } from "../../../public/shared/js/periodic-reporting-pdf.js";
import { TOKEN_A, TOKEN_B } from "./harness.mjs";

const pdfFacts = (bytes) => { const t = Buffer.from(bytes).toString("latin1"); return { pages: (t.match(/\/Type \/Page /g) || []).length, images: (t.match(/\/Subtype \/Image/g) || []).length, annexText: /Annexure/.test(t), curves: (t.match(/ c /g) || []).length }; };

test("Download PDF is a concise vector A4 management report: summary, sections, reporting basis, page numbers, no images, no exhaustive annexures", { timeout: 280000 }, async () => {
  const app = await open({ open: true, contextOptions: { acceptDownloads: true } });
  const p = app.page;
  await p.click('[data-act="run"]');
  await p.waitForSelector(".pr-lens .pr-doc");
  await p.waitForSelector('.pr-lens [data-act="pdf"]:not([disabled])', { timeout: 60000 });
  const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 120000 }), p.click('.pr-lens [data-act="pdf"]')]);
  const bytes = fs.readFileSync(await dl.path());
  const f = pdfFacts(bytes);
  assert.equal(f.images, 0, "no raster image anywhere in the PDF");
  assert.ok(!f.annexText, "no annexure is printed");
  const raw = Buffer.from(bytes).toString("latin1");
  for (const h of ["Headline figures", "Sales Performance", "Production Performance", "Finished Goods", "Materials Inventory", "Finance", "Reporting basis"]) assert.ok(raw.includes(h), h);
  assert.ok(!/Proof of reported figures|Management Alerts|sasv:daily/.test(raw), "no proof chapter, alerts chapter or technical report id");
  assert.ok(f.pages >= 3 && f.pages <= 8, `a concise page count (${f.pages})`);
  assert.match(Buffer.from(bytes).toString("latin1"), /Page \d+ of \d+/, "page numbering");
  await app.close();
});

test("₹ is drawn as a real glyph in vector PDF text (never transliterated to INR or ?)", () => {
  assert.ok(winAnsi("₹1,000 – ▲ 5% “x”").includes("₹"));
  assert.ok(!/INR|\?/.test(winAnsi("₹1,000 – ▲ 5% “x”")));
  const d = new PdfDoc({ title: "t" }); d.addPage().text(40, 60, "Value ₹6,46,000.50", { size: 10 });
  const f = pdfFacts(d.toBytes()); assert.ok(f.curves >= 1, "vector rupee path present");
  const raw = Buffer.from(d.toBytes()).toString("latin1"); assert.ok(!raw.includes("INR"));
});

test("Safari-style rasterisation failure falls back to an on-device infographic view, never a broken or empty export", { timeout: 120000 }, async () => {
  const app = await open({ open: true, contextOptions: { acceptDownloads: true } });
  const p = app.page;
  await p.click('[data-act="run"]'); await p.waitForSelector(".pr-lens .pr-doc");
  await p.waitForSelector('.pr-lens [data-act="share-image"]:not([disabled])', { timeout: 60000 });
  await p.evaluate(() => { CanvasRenderingContext2D.prototype.drawImage = function () { /* blank, as WebKit can do */ }; });
  await p.click('.pr-lens [data-act="share-image"]');
  await p.waitForSelector(".pr-cardview .pr-card", { timeout: 60000 });
  assert.equal(await p.locator(".pr-cardview .pr-card").count(), 1, "the same single infographic");
  assert.equal(await p.locator(".pr-imgstrip").count(), 0);
  assert.match(await p.locator(".pr-dlg").innerText(), /screenshot/i);
  await app.close();
});

for (const [label, viewport, touch] of [["desktop", { width: 1280, height: 900 }, false], ["mobile", { width: 390, height: 780 }, true]]) {
  test(`infographic modal lifecycle (${label}, daily/weekly/monthly): backdrop and Escape dismiss, inside clicks do not, focus and scroll restored, no stale overlays`, { timeout: 300000 }, async () => {
    const app = await open({ open: true, contextOptions: { acceptDownloads: true, hasTouch: touch } });
    const p = app.page; await p.setViewportSize(viewport);
    const overlays = () => p.locator(".pr-dlg-wrap").count();
    const locked = () => p.evaluate(() => document.body.classList.contains("ei-sheet-open"));
    const backdrop = async () => { if (touch) await p.evaluate(() => { const w = document.querySelector(".pr-dlg-wrap"); const r = w.getBoundingClientRect(); const x = r.left + 3, y = r.top + 3; return [x, y]; }).then(([x, y]) => p.touchscreen.tap(x, y)); else await p.mouse.click(3, 3); };
    for (const kind of ["daily", "weekly", "monthly"]) {
      await p.locator(`.pr-lens .xs-tabs [data-act="kind"][data-k="${kind}"]`).dispatchEvent("click"); // the tab strip is collapsed on a phone
      await p.click('[data-act="run"]');
      await p.waitForSelector(".pr-lens .pr-doc");
      await p.waitForSelector('.pr-lens [data-act="share-image"]:not([disabled])', { timeout: 60000 });
      const before = await p.locator(".pr-lens .pr-doc").innerHTML();
      const open = async () => { await p.focus('.pr-lens [data-act="share-image"]'); await p.click('.pr-lens [data-act="share-image"]'); await p.waitForSelector(".pr-dlg img", { timeout: 60000 }); };
      await open();
      assert.equal(await overlays(), 1); assert.equal(await locked(), true, "page scroll locked while open");
      assert.equal(await p.locator('.pr-dlg a[download], .pr-dlg [data-act2="share"]').count() >= 1, true, "share/save preserved");
      // inside click (the image itself) does not dismiss; Escape still works with focus on the image
      await p.locator(".pr-dlg img").click(); assert.equal(await overlays(), 1, "a click inside never dismisses");
      await p.keyboard.press("Escape"); await p.waitForSelector(".pr-dlg-wrap", { state: "detached" });
      assert.equal(await locked(), false, "scrolling restored");
      assert.equal(await p.evaluate(() => document.activeElement?.getAttribute("data-act")), "share-image", "focus returns to the trigger");
      assert.equal(await p.locator(".pr-lens .pr-doc").innerHTML(), before, "the generated report is intact");
      // backdrop click or tap dismisses
      await open(); await backdrop(); await p.waitForSelector(".pr-dlg-wrap", { state: "detached" });
      assert.equal(await locked(), false);
      // Escape with focus outside the dialog still closes the topmost one
      await open(); await p.evaluate(() => document.activeElement?.blur()); await p.keyboard.press("Escape");
      await p.waitForSelector(".pr-dlg-wrap", { state: "detached" });
      // repeated open/close leaves no stale overlay and one Escape closes one dialog
      for (let i = 0; i < 3; i++) { await open(); assert.equal(await overlays(), 1); await p.keyboard.press("Escape"); await p.waitForSelector(".pr-dlg-wrap", { state: "detached" }); }
      assert.equal(await overlays(), 0); assert.equal(await locked(), false);
      assert.equal(await p.locator(".pr-lens .pr-doc").innerHTML(), before);
    }
    await app.close();
  });
}

test("dialog lifecycle is symmetrical: one Escape listener per open dialog, removed on close", () => {
  const src = read("public/shared/js/periodic-reporting.js");
  assert.equal((src.match(/document\.addEventListener\("keydown", dlgKey, true\)/g) || []).length, 1);
  assert.equal((src.match(/document\.removeEventListener\("keydown", dlgKey, true\)/g) || []).length, 1);
  assert.match(src, /classList\.add\("ei-sheet-open"\)/); assert.match(src, /classList\.remove\("ei-sheet-open"\)/);
  assert.match(src, /ev\.target === wrap/);
});

test("engineering acceptance tooling is not part of the client at all", async () => {
  assert.equal(fs.existsSync(new URL("public/shared/js/periodic-reporting-acceptance.js", root)), false);
  const app = await open({ open: true, query: "?periodic_acceptance=1" }); const p = app.page;
  await p.click('[data-act="run"]'); await p.waitForSelector(".pr-lens .pr-doc");
  assert.equal(await p.locator('[data-act="acceptance"]').count(), 0);
  await app.close();
});

test("every Periodic Reporting import and asset carries the one cache-busting release token", () => {
  const dir = new URL("public/shared/js/", root);
  const files = fs.readdirSync(dir).filter((f) => /^periodic-reporting.*\.js$/.test(f));
  for (const f of files) for (const m of fs.readFileSync(new URL(f, dir), "utf8").matchAll(/(?:from |import\()"\.\/((?:periodic-reporting[\w-]*|ei-periodic[\w-]*)\.js)([^"]*)"/g)) assert.equal(m[2], `?v=${TOKEN_A}`, `${f} → ${m[1]}`);
  const html = read("public/shared/executive-mis-dashboard.html");
  assert.ok(html.includes(`sasv-periodic-reporting.css?v=${TOKEN_A}`));
  assert.ok(read("public/shared/js/executive-mis-dashboard.js").includes(`periodic-reporting.js?v=${TOKEN_A}`), "the lens loader carries the release token");
});

test("installed-PWA behaviour with the real service worker: assets cached on use, next release fetched fresh, offline code still opens", { timeout: 150000 }, async () => {
  const app = await open({});
  const p = app.page;
  await p.evaluate(async () => { await navigator.serviceWorker.register("/sw-under-test.js", { scope: "/" }); await navigator.serviceWorker.ready; });
  await p.reload(); await p.waitForSelector("#lensTab-periodic");
  assert.equal(await p.evaluate(() => !!navigator.serviceWorker.controller), true, "page controlled by the real worker");
  await p.click("#lensTab-periodic"); await p.waitForSelector(".pr-lens .pr-bar"); await p.waitForTimeout(1500);
  const cached = () => p.evaluate(async () => { const out = []; for (const k of await caches.keys()) out.push(...(await (await caches.open(k)).keys()).map((r) => r.url.replace(location.origin, ""))); return out; });
  const a = await cached();
  for (const f of ["periodic-reporting.js", "periodic-reporting-contract.js", "periodic-reporting-export.js"]) assert.ok(a.some((u) => u.includes(`/${f}?v=${TOKEN_A}`)), `${f} cached`);
  assert.ok(a.some((u) => u.includes(`sasv-periodic-reporting.css?v=${TOKEN_A}`)));
  // Offline: the already-cached modules still open the workspace; report data then reports a clean, recoverable error.
  await p.click("#lensTab-overview"); await p.waitForSelector(".pr-lens", { state: "detached" });
  await app.page.context().setOffline(true);
  await p.click("#lensTab-periodic"); await p.waitForSelector(".pr-lens .pr-bar", { timeout: 20000 }); await p.click('[data-act="run"]');
  await p.waitForSelector(".pr-lens .pr-error, .pr-lens .pr-doc", { timeout: 20000 });
  await p.click("#lensTab-overview"); await p.waitForSelector(".pr-lens", { state: "detached" }).catch(() => {});
  await app.page.context().setOffline(false);
  // Next release: new token → new URLs → fetched from the network, never served from the old cache entries.
  server.release.on = true; const before = new Map(server.hits);
  await p.reload(); await p.waitForSelector("#lensTab-periodic");
  await p.click("#lensTab-periodic"); await p.waitForSelector(".pr-lens .pr-bar"); await p.waitForTimeout(1500);
  const fresh = [...server.hits.keys()].filter((k) => k.includes(`?v=${TOKEN_B}`) && /periodic/.test(k) && !before.has(k));
  assert.ok(fresh.some((k) => k.includes("periodic-reporting.js")), `new release fetched: ${fresh.join(", ")}`);
  server.release.on = false;
  await app.close();
});

test("screen: no title block; prepared time by the Generate button; key figures strip; details inside each card; source notes only as a view after the annexures", async () => {
  const app = await open({ open: true });
  const p = app.page;
  await p.click('[data-act="run"]'); await p.waitForSelector(".pr-doc.ps-screen");
  const t = await p.locator(".pr-reportview").innerText();
  assert.doesNotMatch(t, /Santhigiri|Daily Management Brief|Source notes|data status|sasv:/i);
  assert.match(await p.locator(".pr-tl .pr-prep").innerText(), /^Prepared /);
  assert.ok(await p.locator(".ps-sum .ps-cell").count() >= 5);
  assert.ok(await p.locator(".ps-card .ps-more").count() >= 4, "supporting detail sits inside the cards");
  assert.equal(await p.locator(".ps-more[open]").count(), 0, "details start closed");
  assert.equal(await p.locator(".ps-fold").count(), 0);
  await p.click('[data-act="view"][data-v="notes"]');
  assert.match(await p.locator(".pr-notesview").innerText(), /Not part of the report or its exports/);
  assert.equal(await p.locator(".pr-annexview").innerText().then((x) => /Evidence and qualification register/.test(x)), false, "the register is not an annexure");
  await app.close();
});

test("screen: views are tabs without counts; only the report scrolls; More detail opens an overlay without moving the layout; there is no standalone alerts card", async () => {
  const app = await open({ open: true, viewport: { width: 1280, height: 760 } });
  const p = app.page;
  await p.click('[data-act="run"]'); await p.waitForSelector(".pr-doc.ps-screen");
  assert.deepEqual(await p.locator(".pr-viewbar .pr-views [role=tab]").allTextContents(), ["Report", "Annexures", "Source notes"]);
  assert.equal(await p.locator(".pr-viewbar .pr-sel").count(), 0, "tabs, not a drop-down");
  const m = await p.evaluate(() => { const l = document.querySelector(".pr-lens"), s = document.querySelector(".pr-scroll"); return { lensFixed: l.scrollHeight <= l.clientHeight + 1, reportScrolls: s.scrollHeight > s.clientHeight }; });
  assert.ok(m.lensFixed, "the lens itself does not scroll"); assert.ok(m.reportScrolls, "the report scrolls");
  assert.equal(await p.locator(".ps-card.ps-c-alerts").count(), 0, "no standalone Management Alerts card");
  const before = await p.evaluate(() => document.querySelector(".ps-cards").getBoundingClientRect().height);
  await p.click('[data-act="detail"][data-d="sales"]');
  await p.waitForSelector(".ps-dlg");
  assert.equal(await p.evaluate(() => document.querySelector(".ps-cards").getBoundingClientRect().height), before, "opening detail moves nothing");
  assert.match(await p.locator(".ps-dlg").innerText(), /by territory/i);
  assert.equal(await p.locator(".ps-db svg, .ps-db .pr-donut, .ps-db .pr-heat").count(), 0, "no charts in the overlay");
  await p.keyboard.press("Escape");
  assert.equal(await p.locator(".ps-dlg").count(), 0);
  await app.close();
});

test("buttons carry an inline icon and keep an accessible name; views reuse the Products segment", async () => {
  const app = await open({ open: true });
  const p = app.page;
  await p.click('[data-act="run"]'); await p.waitForSelector(".pr-doc.ps-screen");
  for (const act of ["run", "share-image", "pdf"]) {
    const b = p.locator(`.pr-toolbar [data-act="${act}"]`);
    assert.equal(await b.locator("svg").count(), 1, `${act} has an icon`);
    assert.ok((await b.getAttribute("aria-label"))?.length > 3, `${act} keeps its name`);
  }
  assert.equal(await p.locator("#prViews.sx-seg.prd-seg").count(), 1, "same segment as Sales / Growth / Portfolio");
  await p.setViewportSize({ width: 390, height: 800 });
  assert.equal(await p.locator('.pr-toolbar [data-act="pdf"] .pr-bl').isVisible(), false, "icon only on a phone");
  await p.focus("#prView-report"); await p.keyboard.press("ArrowRight");
  assert.equal(await p.locator("#prView-annex").getAttribute("aria-selected"), "true");
  await app.close();
});
