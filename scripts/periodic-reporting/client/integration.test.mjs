// Executive Intelligence integration of Periodic Reporting (drawer + full-screen workspace), against the in-repo mock server.
// Chromium only (WebKit is not installable in every environment). Run: node --test scripts/periodic-reporting/client/integration.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { startServer, launch, openApp } from "./harness.mjs";
import { canOpenPeriodic, canIssue } from "../../../public/shared/js/ei-periodic-drawer.js";
import { normalizeCapabilities, kycOnly } from "../../../public/shared/js/ei-capabilities.js";

const root = new URL("../../../", import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), "utf8");
let server, base, browser;
test.before(async () => { ({ server, base } = await startServer()); browser = await launch(); });
test.after(async () => { await browser?.close(); server?.close(); });
const open = (o = {}) => openApp(browser, base, o);

test("not a standalone module: no page, no registration artefacts, single trigger in the EI header", () => {
  assert.equal(fs.existsSync(new URL("public/shared/periodic-reporting.html", root)), false);
  assert.equal(fs.existsSync(new URL("docs/executive-intelligence-r2/PERIODIC_REPORTING_MODULE_REGISTRATION.sql", root)), false);
  const html = read("public/shared/executive-mis-dashboard.html");
  assert.equal((html.match(/id="openPeriodic"/g) || []).length, 1);
  assert.match(html, /ei-periodic-launcher\.js/);
  assert.doesNotMatch(read("public/shared/js/module-registry.js"), /periodic/i);
  assert.equal(fs.readdirSync(new URL("supabase/migrations/", root)).some((f) => /periodic_reporting.*regist|module_regist.*periodic/i.test(f)), false);
});

test("existing EI wiring is untouched: dashboard controller and service worker unchanged", async () => {
  const { execFileSync } = await import("node:child_process");
  const diff = execFileSync("git", ["diff", "--name-only", "origin/main", "--", "public/sw.js", "public/shared/js/executive-mis-dashboard.js", "public/shared/js/module-registry.js", "supabase/migrations"], { cwd: new URL(".", root).pathname }).toString().trim();
  assert.equal(diff, "");
});

test("issuer: header trigger opens the drawer; seven lenses intact; preview opens a workspace and closes cleanly", async () => {
  const app = await open({ open: true });
  const p = app.page;
  assert.equal(await p.locator("#detailTabs [data-tab]").count(), 7);
  assert.equal(await p.locator('.prd-kind').count(), 4);
  assert.equal(await p.locator('[data-prd="generate"]').isDisabled(), false);
  await p.click('[data-prd="preview"]');
  await p.waitForSelector(".pr-overlay .pr-doc");
  assert.equal(await p.locator("#openPeriodic").isVisible(), true);
  assert.ok((await p.locator("[data-pr-inert]").count()) > 0, "page behind the workspace is inert");
  await p.keyboard.press("Escape");
  await p.waitForSelector(".pr-overlay", { state: "detached" });
  assert.equal(await p.locator("[data-pr-inert]").count(), 0);
  assert.equal(await p.evaluate(() => document.activeElement?.id), "openPeriodic");
  assert.equal(await p.locator("#detailTabs [data-tab]").count(), 7);
  await app.close();
});

test("drawer generate: confirm → mask → frozen document; generation never auto-retried", async () => {
  const app = await open({ open: true, mockOptions: { generateDelayMs: 600 } });
  const p = app.page;
  await p.click('.prd-kind[data-k="weekly"]');
  await p.click('[data-prd="generate"]');
  await p.waitForSelector(".pr-overlay .pr-dlg-wrap button.pr-btn-primary");
  await p.click(".pr-overlay .pr-dlg-wrap button.pr-btn-primary");
  await p.waitForSelector(".pr-overlay #prMask:not([hidden])");
  await p.waitForSelector('.pr-overlay [data-act="mode"][data-m="frozen"][aria-selected="true"]', { timeout: 40000 });
  assert.equal(app.mock.st.calls.filter((c) => c.name === "ei_periodic_generate_v1").length, 1);
  await app.close();
});

test("WIP is gated: drawer-initiated generation is refused client-side without a certified close and creates nothing", async () => {
  const app = await open({ open: true, mockOptions: { wipState: "none" } });
  const p = app.page;
  await p.click('.prd-kind[data-k="wip"]');
  await p.click('[data-prd="generate"]');
  await p.waitForSelector(".pr-overlay .pw-gate, .pr-overlay .pr-notice");
  assert.equal(app.mock.st.calls.filter((c) => c.name === "ei_periodic_generate_v1").length, 0);
  await app.close();
});

for (const preset of ["viewer", "denied"]) {
  test(`capability preset "${preset}" is honoured`, async () => {
    const app = await open({ mockOptions: { caps: preset } });
    await app.page.waitForTimeout(1500);
    const visible = await app.page.locator("#openPeriodic").isVisible();
    if (preset === "viewer") { assert.equal(visible, true); await app.page.click("#openPeriodic"); await app.page.waitForSelector(".prd-panel"); assert.equal(await app.page.locator('[data-prd="generate"]').isDisabled(), true); }
    else assert.equal(visible, false);
    await app.close();
  });
}

test("sign-out closes the workspace and clears report content", async () => {
  const app = await open({ open: true });
  const p = app.page;
  await p.click('[data-prd="preview"]'); await p.waitForSelector(".pr-overlay .pr-doc");
  await p.evaluate(() => window.__authListeners.forEach((cb) => cb("SIGNED_OUT")));
  await p.waitForSelector(".pr-overlay", { state: "detached" });
  await app.close();
});

test("a Debtor-KYC-only person (no lens) is not offered the facility; an EI entrant is; issuing needs entry edit + export", () => {
  const L = (v, e = false) => ({ view: v, edit: e });
  const mk = (over) => normalizeCapabilities({ entry: L(true), scope: "all", lenses: {}, specialized: { kyc: L(true), commercial: L(false), lifecycle: L(false), master: L(false), identity: L(false), audit: L(false), export: L(false), amendment: L(false), kyc_export: L(false) }, sources: {}, ...over });
  assert.equal(canOpenPeriodic(mk({}), kycOnly), false);
  assert.equal(canOpenPeriodic(null, kycOnly), false);
  assert.equal(canIssue(mk({ entry: L(true, true), specialized: { export: L(true) } })), true);
  assert.equal(canIssue(mk({ entry: L(true, false), specialized: { export: L(true) } })), false);
});

// ---- exports: executive vs annexures vs complete; ₹ in PDFs; Safari fallback; acceptance gating; service worker ------------------------------
import { PdfDoc, winAnsi } from "../../../public/shared/js/periodic-reporting-pdf.js";
import { TOKEN_A, TOKEN_B } from "./harness.mjs";

const pdfFacts = (bytes) => { const t = Buffer.from(bytes).toString("latin1"); return { pages: (t.match(/\/Type \/Page /g) || []).length, images: (t.match(/\/Subtype \/Image/g) || []).length, annexText: /Annexure/.test(t), curves: (t.match(/ c /g) || []).length }; };
async function frozenDaily(app) {
  const p = app.page;
  await p.click('[data-prd="generate"]');
  await p.waitForSelector(".pr-overlay .pr-dlg-wrap button.pr-btn-primary");
  await p.click(".pr-overlay .pr-dlg-wrap button.pr-btn-primary");
  await p.waitForSelector('.pr-overlay [data-act="mode"][data-m="frozen"][aria-selected="true"]', { timeout: 60000 });
}
async function exportVia(p, act) {
  await p.click(".pr-overlay .pr-menu summary");
  const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 120000 }), p.click(`.pr-overlay [data-act="${act}"]`)]);
  const file = await dl.path(); return { name: dl.suggestedFilename(), bytes: fs.readFileSync(file) };
}

test("export menu separates executive report, annexures and complete document; the three PDFs differ as named", { timeout: 280000 }, async () => {
  const app = await open({ open: true, contextOptions: { acceptDownloads: true } });
  const p = app.page; await frozenDaily(app);
  await p.click(".pr-overlay .pr-menu summary");
  const labels = await p.locator(".pr-overlay .pr-menu-list [role=menuitem]").allTextContents();
  for (const l of ["Mobile images (WhatsApp)", "A4 PDF · executive report", "A4 PDF · annexures only", "A4 PDF · executive + annexures", "Print · executive report", "Print · annexures only", "Print · executive + annexures"]) assert.ok(labels.includes(l), l);
  await p.click(".pr-overlay .pr-menu summary"); // close the menu again
  const ex = await exportVia(p, "pdf-exec"), an = await exportVia(p, "pdf-annex"), all = await exportVia(p, "pdf-all");
  assert.match(ex.name, /-executive\.pdf$/); assert.match(an.name, /-annexures\.pdf$/); assert.match(all.name, /-complete\.pdf$/);
  const [fe, fa, fc] = [ex, an, all].map((x) => pdfFacts(x.bytes));
  assert.ok(fe.images > 0 && !fe.annexText, "executive: raster pages, no annexure tables");
  assert.ok(fa.images === 0 && fa.annexText, "annexures: vector tables only");
  assert.ok(fc.images === fe.images && fc.pages === fe.pages + fa.pages, `complete = executive + annexures (${fc.pages} vs ${fe.pages}+${fa.pages})`);
  await app.close();
});

test("₹ is drawn as a real glyph in vector PDF text (never transliterated to INR or ?)", () => {
  assert.ok(winAnsi("₹1,000 – ▲ 5% “x”").includes("₹"));
  assert.ok(!/INR|\?/.test(winAnsi("₹1,000 – ▲ 5% “x”")));
  const d = new PdfDoc({ title: "t" }); d.addPage().text(40, 60, "Value ₹6,46,000.50", { size: 10 });
  const f = pdfFacts(d.toBytes()); assert.ok(f.curves >= 1, "vector rupee path present");
  const raw = Buffer.from(d.toBytes()).toString("latin1"); assert.ok(!raw.includes("INR"));
});

test("Safari-style rasterisation failure falls back to on-device card view, never a broken or empty export", { timeout: 120000 }, async () => {
  const app = await open({ open: true, contextOptions: { acceptDownloads: true } });
  const p = app.page; await frozenDaily(app);
  await p.evaluate(() => { CanvasRenderingContext2D.prototype.drawImage = function () { /* blank, as WebKit can do */ }; });
  await p.click(".pr-overlay .pr-menu summary"); await p.click('.pr-overlay [data-act="cards"]');
  await p.waitForSelector(".pr-cardview .pr-card", { timeout: 60000 });
  assert.ok((await p.locator(".pr-cardview .pr-card").count()) >= 5);
  assert.equal(await p.locator(".pr-imgstrip").count(), 0);
  assert.match(await p.locator(".pr-dlg").innerText(), /screenshot/i);
  await app.close();
});

test("acceptance self-check is absent from the production interface; opt-in URL for issuers only", async () => {
  let app = await open({ open: true }); let p = app.page;
  await p.click('[data-prd="preview"]'); await p.waitForSelector(".pr-overlay .pr-doc");
  assert.equal(await p.locator('[data-act="acceptance"]').count(), 0);
  assert.equal(app.mock.st.calls.filter((c) => /acceptance/i.test(c.name)).length, 0);
  await app.close();
  app = await open({ open: true, query: "?periodic_acceptance=1" }); p = app.page;
  await p.click('[data-prd="preview"]'); await p.waitForSelector(".pr-overlay .pr-doc");
  assert.equal(await p.locator('[data-act="acceptance"]').count(), 1);
  await app.close();
  app = await open({ open: true, query: "?periodic_acceptance=1", mockOptions: { caps: "viewer" } }); p = app.page;
  await p.click('[data-prd="preview"]'); await p.waitForSelector(".pr-overlay .pr-doc");
  assert.equal(await p.locator('[data-act="acceptance"]').count(), 0, "viewers never get it");
  await app.close();
});

test("every Periodic Reporting import and asset carries the one cache-busting release token", () => {
  const dir = new URL("public/shared/js/", root);
  const files = fs.readdirSync(dir).filter((f) => /^(periodic-reporting.*|ei-periodic.*)\.js$/.test(f));
  for (const f of files) for (const m of fs.readFileSync(new URL(f, dir), "utf8").matchAll(/(?:from |import\()"\.\/((?:periodic-reporting[\w-]*|ei-periodic[\w-]*)\.js)([^"]*)"/g)) assert.equal(m[2], `?v=${TOKEN_A}`, `${f} → ${m[1]}`);
  const html = read("public/shared/executive-mis-dashboard.html");
  assert.ok(html.includes(`sasv-periodic-reporting.css?v=${TOKEN_A}`) && html.includes(`ei-periodic-launcher.js?v=${TOKEN_A}`));
});

test("installed-PWA behaviour with the real service worker: assets cached on use, next release fetched fresh, offline code still opens", { timeout: 150000 }, async () => {
  const app = await open({});
  const p = app.page;
  await p.evaluate(async () => { await navigator.serviceWorker.register("/sw-under-test.js", { scope: "/" }); await navigator.serviceWorker.ready; });
  await p.reload(); await p.waitForSelector("#openPeriodic:not([hidden])");
  assert.equal(await p.evaluate(() => !!navigator.serviceWorker.controller), true, "page controlled by the real worker");
  await p.click("#openPeriodic"); await p.waitForSelector(".prd-panel"); await p.waitForTimeout(1500);
  const cached = () => p.evaluate(async () => { const out = []; for (const k of await caches.keys()) out.push(...(await (await caches.open(k)).keys()).map((r) => r.url.replace(location.origin, ""))); return out; });
  const a = await cached();
  for (const f of ["ei-periodic-launcher.js", "ei-periodic-drawer.js", "periodic-reporting.js", "periodic-reporting-contract.js", "periodic-reporting-export.js"]) assert.ok(a.some((u) => u.includes(`/${f}?v=${TOKEN_A}`)), `${f} cached`);
  assert.ok(a.some((u) => u.includes(`sasv-periodic-reporting.css?v=${TOKEN_A}`)));
  // Offline: the already-cached modules still open the workspace; report data then reports a clean, recoverable error.
  await p.click('[data-prd="close"]');
  await app.page.context().setOffline(true);
  await p.click("#openPeriodic"); await p.waitForSelector(".prd-panel"); await p.click('[data-prd="preview"]');
  await p.waitForSelector(".pr-overlay", { timeout: 20000 });
  await p.keyboard.press("Escape"); await p.waitForSelector(".pr-overlay", { state: "detached" }).catch(() => {});
  await app.page.context().setOffline(false);
  // Next release: new token → new URLs → fetched from the network, never served from the old cache entries.
  server.release.on = true; const before = new Map(server.hits);
  await p.reload(); await p.waitForSelector("#openPeriodic:not([hidden])");
  await p.click("#openPeriodic"); await p.waitForSelector(".prd-panel"); await p.waitForTimeout(1500);
  const fresh = [...server.hits.keys()].filter((k) => k.includes(`?v=${TOKEN_B}`) && /periodic/.test(k) && !before.has(k));
  assert.ok(fresh.some((k) => k.includes("ei-periodic-launcher.js")) && fresh.some((k) => k.includes("ei-periodic-drawer.js")), `new release fetched: ${fresh.join(", ")}`);
  server.release.on = false;
  await app.close();
});
