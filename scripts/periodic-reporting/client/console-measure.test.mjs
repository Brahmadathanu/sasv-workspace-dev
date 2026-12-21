// The owner's browser-console measurement helper: passive, records timings and busy refusals, stops on a 5xx, counts export requests, and reads the statement facts.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { startServer, launch, openApp } from "./harness.mjs";
import { novemberData } from "./november-benchmark.mjs";

const src = fs.readFileSync(new URL("../../../docs/executive-intelligence-r2/periodic-reporting-console-measure.js", import.meta.url), "utf8");
let server, base, browser;
test.before(async () => { ({ server, base } = await startServer()); browser = await launch(); });
test.after(async () => { await browser?.close(); server?.close(); });
const wire = (v) => JSON.stringify(v).replace(/\{"__t":"([^"]+)"\}/g, "$1");

test("records sequential runs and a busy second request, never calls the server itself, and export causes no request", { timeout: 120000 }, async () => {
  const app = await openApp(browser, base, { open: true, contextOptions: { acceptDownloads: true }, mockOptions: { documentDelayMs: 600 } });
  const p = app.page;
  const n0 = app.mock.st.calls.length;
  await p.evaluate(src);
  assert.equal(await p.evaluate(() => typeof window.PRM.table), "function");
  assert.equal(app.mock.st.calls.length, n0, "installing the helper makes no request");
  await p.click('[data-act="run"]'); await p.waitForSelector(".pr-lens .pr-doc");
  await p.waitForTimeout(400);
  let rows = await p.evaluate(() => PRM.rows());
  assert.equal(rows.length, 1); assert.equal(rows[0].status, 200); assert.equal(rows[0].plan, "D-F1"); assert.equal(rows[0].kind, "daily"); assert.ok(rows[0].ms >= 500 && rows[0].renderMs >= rows[0].ms - 5);
  await p.evaluate(() => PRM.mark());
  const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 60000 }), p.click('.pr-lens [data-act="pdf"]')]); await dl.path();
  assert.equal(await p.evaluate(() => PRM.exportCheck()), true);
  assert.match(await p.evaluate(() => PRM.footerNow()), /^\d{2} \w{3} \d{4}, \d{2}:\d{2} (AM|PM) IST$/);
  app.mock.st.failDocument = { response: { status: 409, text: JSON.stringify({ code: "PT409", message: "REPORT_GENERATION_BUSY" }) } };
  await p.evaluate(() => PRM.overlap("O1"));
  await p.click('.pr-lens [data-act="run"]'); await p.waitForTimeout(800);
  rows = await p.evaluate(() => PRM.rows());
  assert.equal(rows[1].busy, true); assert.equal(rows[1].status, 409); assert.equal(rows[1].plan, "O1-A");
  const csv = await p.evaluate(() => PRM.csv()); assert.match(csv, /^n,plan,rpc,kind/); assert.equal(csv.split("\n").length, 3);
  assert.equal(await p.evaluate(() => PRM.verdict().busyRefusals), 1);
  await app.close();
});

test("a server error stops the matrix: the Generate button is disabled and the stop is reported", { timeout: 60000 }, async () => {
  const app = await openApp(browser, base, { open: true });
  const p = app.page; await p.evaluate(src);
  app.mock.st.failDocument = { response: { status: 500, text: JSON.stringify({ code: "XX000", message: "internal" }) } };
  await p.click('[data-act="run"]'); await p.waitForTimeout(1000);
  assert.match(await p.evaluate(() => PRM.verdict().stopped), /HTTP 500/);
  assert.equal(await p.locator('[data-act="run"]').first().isDisabled(), true);
  await app.close();
});

test("statementFacts reads the displayed November statement: rows per stage, continuous serials, subtotals", { timeout: 120000 }, async () => {
  const app = await openApp(browser, base, { open: true, mockOptions: { wipState: "dept" } });
  const p = app.page; await p.evaluate(src);
  const d = novemberData();
  app.mock.st.failDocument = { response: { status: 200, text: wire({ contract_version: 1, report_id: "sasv:wip:2026-11-30", kind: "wip", to: "2026-11-30", generation_state: "ON_DEMAND", sections: { wip: { section: "wip", report_id: "sasv:wip:2026-11-30", status: "AVAILABLE", data: d } } }) } };
  await p.locator('.pr-lens .xs-tabs [data-act="kind"][data-k="wip"]').dispatchEvent("click");
  await p.waitForSelector(".pr-lens .pr-stage-set"); await p.click('[data-act="run"]'); await p.waitForSelector(".pr-lens .pw-doc");
  const f = await p.evaluate(() => PRM.statementFacts());
  assert.equal(f.detailRows, 149); assert.equal(f.serialsContinuous, true);
  assert.deepEqual(Object.values(f.byStage).map((s) => s.rows).sort((a, b) => a - b), [11, 50, 88]);
  assert.ok(f.subtotalRows.some((r) => r.join(" ").includes("4,14,267.26")), "the fully valued WIP subtotal");
  assert.ok(f.subtotalRows.some((r) => r.join(" ").includes("2,90,750.22")), "the partly valued WIP subtotal");
  await app.close();
});
