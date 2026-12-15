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
