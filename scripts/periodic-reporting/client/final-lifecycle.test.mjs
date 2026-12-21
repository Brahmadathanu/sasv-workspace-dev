// Final client package: export footer, request lifecycle (busy / timeout / permission / network), single payload, shared stage palette. Run: node --test scripts/periodic-reporting/client/final-lifecycle.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { exportStamp, exporterFromUser, footerText, resolveExporter } from "../../../public/shared/js/periodic-reporting-footer.js";
import { classifyError } from "../../../public/shared/js/periodic-reporting-contract.js";
import * as M from "../../../public/shared/js/periodic-reporting-model.js";
import { startServer, launch, openApp } from "./harness.mjs";

const U = "00000000-0000-4000-8000-0000000000aa";
test("footer: IST export time, verified name, honest fallback, no hardcoded name", async () => {
  assert.equal(exportStamp(new Date("2026-12-21T09:05:00Z")), "21 Dec 2026, 02:35 PM IST");
  assert.equal(footerText({ name: "A B", at: new Date("2026-12-21T09:05:00Z") }), "Exported by: A B | 21 Dec 2026, 02:35 PM IST");
  assert.match(footerText({ name: null, at: new Date() }), /^Exported by: name not verified \| /);
  const mk = (staff, user) => ({ auth: { getUser: async () => ({ data: { user } }) }, from: () => { const q = { select: () => q, eq: () => q, maybeSingle: async () => staff }; return q; } });
  const u = { id: U, email: "x@y.z", user_metadata: { full_name: "Spoofable Name" } };
  assert.equal((await resolveExporter(mk({ data: { user_id: U, full_name: "Dr X" }, error: null }, u), U)).name, "Dr X", "the staff-master name for the verified account");
  assert.equal((await resolveExporter(mk({ data: null, error: null }, u), U)).name, "x@y.z", "verified e-mail when there is no staff record; editable metadata is never used");
  assert.equal((await resolveExporter(mk({ data: { user_id: "other", full_name: "Someone Else" }, error: null }, u), U)).name, "x@y.z", "a staff row of another account is ignored");
  assert.equal((await resolveExporter(mk({ data: null, error: { code: "42501" } }, u), U)).name, "x@y.z", "an unreadable staff view falls back safely");
  assert.equal((await resolveExporter(mk(null, { ...u, id: "other" }), U)).name, null, "a different signed-in account is never attributed");
  assert.equal((await resolveExporter(mk(null, null), U)).name, null);
  assert.equal(exporterFromUser(u, U).name, "x@y.z"); assert.equal(exporterFromUser({ id: "other", email: "a@b.c" }, U).name, null);
  assert.equal((await resolveExporter({ auth: { getUser: async () => { throw new Error("x"); } } }, U)).name, null, "never throws");
  for (const f of fs.readdirSync(new URL("../../../public/shared/js/", import.meta.url)).filter((x) => /^periodic-reporting/.test(x)))
    assert.doesNotMatch(fs.readFileSync(new URL(`../../../public/shared/js/${f}`, import.meta.url), "utf8"), /Exported by: [A-Z][a-z]+ [A-Z]/, `${f} hardcodes no exporter`);
});

test("error classes: busy, timeout, permission, network and raw database text", () => {
  const busy = classifyError({ status: 409, code: "PT409", message: "REPORT_GENERATION_BUSY" });
  assert.equal(busy.kind, "busy"); assert.equal(busy.message, "Another report is being generated. Please try again shortly."); assert.equal(busy.retryRead, true);
  const raw = classifyError({ status: 500, code: "XX000", message: "relation \"public.secret_tbl\" does not exist" });
  assert.doesNotMatch(`${raw.title} ${raw.message}`, /secret_tbl|relation|XX000/);
  assert.notEqual(classifyError({ status: 403, code: "42501", message: "denied" }).kind, "busy");
  assert.notEqual(classifyError({ code: "57014", message: "canceling statement due to statement timeout" }).kind, "busy");
});

test("one shared stage palette: distinct hues and distinct grey-scale lightness", () => {
  const lum = (h) => { const n = parseInt(h.slice(1), 16); return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255); };
  const order = ["PLANNED", "NOT_INITIATED", "WIP", "FG_BULK", "BOTTLED"], l = order.map((k) => lum(M.STAGE_HEX[k]));
  for (let i = 1; i < l.length; i++) assert.ok(l[i - 1] - l[i] >= 20, `${order[i]} differs in lightness from ${order[i - 1]}`);
  assert.equal(M.PIPELINE_STYLE.WIP, "stWip");
  const css = fs.readFileSync(new URL("../../../public/shared/periodic-reporting/sasv-periodic-reporting.css", import.meta.url), "utf8");
  for (const [k, t] of Object.entries(M.PIPELINE_STYLE)) assert.ok(css.toLowerCase().includes(`.pb-t-${t.toLowerCase()} { background: ${M.STAGE_HEX[k]}`), `the infographic uses ${k}'s palette colour`);
});

let server, base, browser;
test.before(async () => { ({ server, base } = await startServer()); browser = await launch(); });
test.after(async () => { await browser?.close(); server?.close(); });
const docCalls = (a) => a.mock.st.calls.filter((c) => c.name === "ei_periodic_report_document_v1");
const busy = { response: { status: 409, text: JSON.stringify({ code: "PT409", message: "REPORT_GENERATION_BUSY" }) } };

test("busy: friendly message, no automatic retry, selections kept, manual retry succeeds; no raw database text", { timeout: 120000 }, async () => {
  const app = await openApp(browser, base, { open: true });
  const p = app.page;
  app.mock.st.failDocument = busy;
  await p.click('[data-act="run"]');
  await p.waitForSelector(".pr-lens .pr-error, .pr-lens .pr-idle, .pr-lens .pr-notice");
  const t = await p.locator(".pr-lens").innerText();
  assert.match(t, /Another report is being generated\. Please try again shortly\./);
  assert.doesNotMatch(t, /PT409|REPORT_GENERATION_BUSY|postgres|sqlstate/i);
  await p.waitForTimeout(2500);
  assert.equal(docCalls(app).length, 1, "no polling and no automatic retry");
  app.mock.st.failDocument = null;
  await p.click('.pr-lens [data-act="run"]');
  await p.waitForSelector(".pr-lens .pr-doc");
  assert.equal(docCalls(app).length, 2, "only the manual retry reads again");
  await app.close();
});

test("a busy refusal keeps the previously valid report on screen", { timeout: 120000 }, async () => {
  const app = await openApp(browser, base, { open: true });
  const p = app.page;
  await p.click('[data-act="run"]'); await p.waitForSelector(".pr-lens .pr-doc");
  const before = await p.locator(".pr-lens .pr-doc").count();
  app.mock.st.failDocument = busy;
  await p.click('.pr-lens [data-act="run"]');
  await p.waitForSelector(".pr-lens .pr-notice, .pr-lens .pr-error", { timeout: 20000 }).catch(() => {});
  assert.equal(await p.locator(".pr-lens .pr-doc").count(), before, "the earlier valid report is not discarded");
  assert.match(await p.locator(".pr-lens").innerText(), /Another report is being generated/);
  await app.close();
});

test("double-click sends one request and exporting never re-fetches", { timeout: 180000 }, async () => {
  const app = await openApp(browser, base, { open: true, contextOptions: { acceptDownloads: true }, mockOptions: { documentDelayMs: 1500 } });
  const p = app.page;
  await p.locator('[data-act="run"]').dblclick({ force: true }).catch(() => {});
  await p.waitForSelector(".pr-lens .pr-doc", { timeout: 60000 });
  assert.equal(docCalls(app).length, 1, "a double click is one generation");
  const n = app.mock.st.calls.length;
  const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 120000 }), p.click('.pr-lens [data-act="pdf"]')]);
  assert.ok(await dl.path());
  assert.equal(app.mock.st.calls.length, n, "the export uses the displayed payload; the server is not read again");
  await app.close();
});

test("permission denial is not shown as busy or as a database error", { timeout: 60000 }, async () => {
  const app = await openApp(browser, base, { open: true });
  const p = app.page;
  app.mock.st.failDocument = { response: { status: 403, text: JSON.stringify({ code: "42501", message: "permission denied for function ei_periodic_report_document_v1" }) } };
  await p.click('[data-act="run"]');
  await p.waitForSelector(".pr-lens .pr-error, .pr-lens .pr-idle, .pr-lens .pr-denied");
  const t = await p.locator(".pr-lens").innerText();
  assert.doesNotMatch(t, /Another report is being generated|ei_periodic_report_document_v1|42501/);
  await app.close();
});
