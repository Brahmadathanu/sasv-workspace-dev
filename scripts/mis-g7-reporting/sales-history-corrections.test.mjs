// EI R8 History review corrections: one-month and sparse monthly responses, genuine-zero bars, authoritative scope total in Basis, MoM in the complete CSV,
// and the shared row dialog (History, Territory, Exceptions). Model rules always run; browser tests use the MIS-C1 in-page mock (synthetic data only).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { monthlyTrend, historyMonthRows, historyKpiStats } from "../../public/shared/js/executive-intelligence-model.js";
import { launchBrowser, openDashboard, startServer, calls, histView } from "../mis-c1/mis-harness.mjs";

const row = (month, value, extra = {}) => ({ dimension_id: "ALL", dimension_name: "All sales", month: `${month}-01`, sales_value: value, source_reported_amount: value, actual_packages: 10, billed_packages: 9, asp_billed_package: value === null ? null : value / 9, coverage: "OBSERVED_NOT_CERTIFIED", ...extra });
const resp = (rows, over = {}) => ({ anchor: "2026-11-24", start_date: "2026-11-01", total: rows.length, rows, ...over });

test("monthlyTrend: Overview keeps its two-month rule; the History ledger accepts one returned month and months without a usable value", () => {
  const one = resp([row("2026-11", 500)]);
  assert.deepEqual(monthlyTrend(one, { group: "month" }), { reason: "short" }, "Overview chart behaviour unchanged");
  const t = monthlyTrend(one, { group: "month", minMonths: 1, allowEmpty: true });
  assert.equal(t.months.length, 1); assert.equal(t.months[0].partial, true);
  const r = historyMonthRows(t); assert.equal(r[0].status, "partial"); assert.equal(r[0].mom, null);
  assert.equal(historyKpiStats(t), null, "a lone partial month has no complete-month statistics");
  const none = monthlyTrend(resp([row("2026-11", null)]), { group: "month", minMonths: 1, allowEmpty: true });
  assert.equal(none.months[0].state, "unavailable");
  assert.deepEqual(monthlyTrend(resp([row("2026-11", null)]), { group: "month" }), { reason: "short" });
  assert.deepEqual(monthlyTrend(resp([]), { group: "month", minMonths: 1, allowEmpty: true }), { reason: "short" }, "no rows is never turned into a series");
});
test("monthlyTrend: a sparse response keeps gaps as missing months, never zero, and compares only adjacent complete months", () => {
  const t = monthlyTrend(resp([row("2026-08", 100), row("2026-10", 150), row("2026-11", 90)], { start_date: "2026-08-01" }), { group: "month", minMonths: 1, allowEmpty: true });
  const r = historyMonthRows(t);
  assert.deepEqual(r.map((x) => x.status), ["complete", "missing", "complete", "partial"]);
  assert.equal(r[2].mom, null); assert.match(r[2].momNote, /No earlier month recorded/); assert.equal(r[1].value, null);
});
test("historyMonthRows: a genuine zero is a complete month with value 0, and the month after it has no percentage", () => {
  const r = historyMonthRows(monthlyTrend(resp([row("2026-08", 100), row("2026-09", 0), row("2026-10", 80), row("2026-11", 5)], { start_date: "2026-08-01" }), { group: "month", minMonths: 1 }));
  assert.equal(r[1].value, 0); assert.deepEqual([r[1].mom.delta, r[1].mom.pct], [-100, -100]);
  assert.equal(r[2].mom.delta, 80); assert.equal(r[2].mom.pct, null, "a zero base has no percentage");
});

const skip = process.env.MIS_C1_SKIP_BROWSER === "1";
const chromium = skip ? null : launchBrowser();
const srv = chromium ? await startServer() : null;
const browser = chromium ? await chromium.launch() : null;
const SK = skip || !browser ? "browser unavailable" : false;
test.after(async () => { await browser?.close(); srv?.server.close(); });
const open = (o = {}) => openDashboard(browser, srv.base, { lens: "sales", noWait: true, ...o });
const ready = async (page) => { await page.waitForSelector("#salesTabs", { state: "attached" }); await page.waitForSelector("#salesView", { state: "attached" }); await page.waitForFunction(() => !document.querySelector("#salesView .sx-skel"), null, { timeout: 8000 }).catch(() => {}); };
const go = async (page, id) => { await page.click(`[data-sales-view="${id}"]`); await page.waitForFunction((v) => location.hash === `#sales/${v}`, id); };
const setHist = (page, build) => page.evaluate((src) => { window.__mis.handlers.ei_sales_history = (0, eval)("(" + src + ")"); }, build.toString());
const SCOPE = { source_groups: 18, ambiguous_amount_groups: 2, sales_value: 125000, source_reported_amount: 126000, actual_packages: 1000, billed_packages: 900 };

test("History Monthly: a single-month selection renders one honest row (partial, no comparison) and keeps the scope total in Basis", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page); await go(page, "history"); await page.waitForSelector(".hx-ledger");
  await page.selectOption("#salesHistMonths", "1"); await page.waitForFunction(() => window.__mis.calls.at(-1).args.p_months === 1);
  await page.waitForFunction(() => document.querySelectorAll(".hx-ledger tbody tr").length === 1);
  const m = await page.evaluate(() => ({ text: document.querySelector(".hx-ledger tbody tr").textContent.replace(/\s+/g, " "), kpis: document.querySelectorAll(".hx-kpis .hx-st").length, overflow: document.documentElement.scrollWidth > innerWidth }));
  assert.match(m.text, /Nov 2026/); assert.match(m.text, /To 24 Nov 2026/); assert.match(m.text, /Partial month, not compared/); assert.equal(m.overflow, false);
  assert.ok(m.kpis >= 1, "the figures bar still renders");
  await page.click("[data-hist-basis]"); await page.waitForSelector("#eiRecOverlay:not([hidden]) .hx-basis-list");
  assert.match(await page.textContent("#eiRecOverlay"), /Scope total \(server\)/);
});
test("History Monthly: a sparse response shows the unreturned month as 'No observations', not zero", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page);
  await setHist(page, (a) => ({ data: { anchor: "2026-11-24", start_date: "2026-08-01", total: 3, limit: 50, offset: 0, has_more: false, scope_total: { source_groups: 3, ambiguous_amount_groups: 0, sales_value: 340, source_reported_amount: 340, actual_packages: 30, billed_packages: 27 }, rows: [["2026-08", 100], ["2026-10", 150], ["2026-11", 90]].map(([k, v]) => ({ dimension_id: "ALL", dimension_name: "All sales", month: k + "-01", sales_value: v, source_reported_amount: v, actual_packages: 10, billed_packages: 9, asp_billed_package: v / 9, coverage: "OBSERVED_NOT_CERTIFIED" })) }, error: null }));
  await go(page, "history"); await page.waitForSelector(".hx-ledger");
  const rows = await page.$$eval(".hx-ledger tbody tr", (r) => r.map((x) => x.textContent.replace(/\s+/g, " ")));
  assert.equal(rows.length, 4); const oct = rows.find((x) => /Sep 2026/.test(x)); assert.match(oct, /No observations/); assert.match(oct, /No sales recorded/); assert.doesNotMatch(oct, /₹0/);
  assert.match(rows.find((x) => /Oct 2026/.test(x)), /No earlier month recorded|Earlier month/);
});
test("a genuine zero has no coloured fill, in the History ledger and in the Summary comparison; non-zero values keep a visible sliver", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page);
  await setHist(page, () => ({ data: { anchor: "2026-11-24", start_date: "2026-08-01", total: 4, limit: 50, offset: 0, has_more: false, scope_total: { sales_value: 0, source_reported_amount: 0, source_groups: 4, ambiguous_amount_groups: 0, actual_packages: 40, billed_packages: 36 }, rows: [["2026-08", 1000000], ["2026-09", 0], ["2026-10", 1], ["2026-11", 5]].map(([k, v]) => ({ dimension_id: "ALL", dimension_name: "All sales", month: k + "-01", sales_value: v, source_reported_amount: v, actual_packages: 10, billed_packages: 9, asp_billed_package: v / 9, coverage: "OBSERVED_NOT_CERTIFIED" })) }, error: null }));
  await page.evaluate(() => { const per = (label, a, b, v) => ({ label, start_date: a, end_date: b, row_count: 10, observed_dates: 5, sales_value: v, actual_packages: 10, billed_packages: 9, positive_rows: 5, negative_rows: 0, asp_actual_package: 1, asp_billed_package: 1, coverage: "OBSERVED_NOT_CERTIFIED" }); window.__mis.handlers.ei_sales_comparison = () => ({ data: { anchor: "2026-11-24", latest_mapped_date: "2026-11-24", comparison_basis: "MATCHED_CALENDAR_DAY_CAPPED_AT_MONTH_END", periods: [per("CURRENT", "2026-11-01", "2026-11-24", 0), per("PREVIOUS_MONTH", "2026-10-01", "2026-10-24", 500000), per("PREVIOUS_YEAR", "2025-11-01", "2025-11-24", null)], mom_pct: -100, yoy_pct: null }, error: null }); });
  await page.click("#refreshBtn"); await page.waitForFunction(() => document.querySelector(".sdc-bar i")?.getBoundingClientRect().width === 0, null, { timeout: 8000 }).catch(() => {}); await page.waitForSelector(".sdc-row");
  const sum = await page.$$eval(".sdc-bar", (b) => b.map((x) => { const i = x.querySelector("i"); return i ? Math.round(i.getBoundingClientRect().width * 100) / 100 : null; }));
  assert.equal(sum[0], 0, "zero current period: no fill"); assert.ok(sum[1] > 0, "a positive period keeps its fill");
  await go(page, "history"); await page.waitForSelector(".hx-ledger");
  const w = await page.$$eval(".hx-ledger tbody tr", (r) => r.map((x) => [x.cells[0].textContent.trim().slice(0, 8), x.querySelector(".hx-bar i")?.getBoundingClientRect().width ?? null]));
  const by = Object.fromEntries(w.map(([k, v]) => [k.slice(0, 3), v]));
  assert.equal(by.Sep, 0, "Sep is a genuine zero: zero fill"); assert.ok(by.Oct > 0, "a tiny non-zero value still shows a sliver"); assert.ok(by.Aug > by.Oct);
});
test("Basis keeps the server scope total, source-reported amount and coverage in the Monthly view (never summed from rows)", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page); await go(page, "history"); await page.waitForSelector(".hx-ledger");
  const strip = await page.textContent(".hx-kpis");
  assert.doesNotMatch(strip, /1,25,000/, "the monthly strip carries month statistics");
  await page.click("[data-hist-basis]"); await page.waitForSelector("#eiRecOverlay:not([hidden]) .hx-basis-list");
  const t = (await page.textContent("#eiRecOverlay")).replace(/\s+/g, "");
  assert.match(t, /Salesvalue₹1,20,00,000.00/); assert.match(t, /Source-reportedamount₹1,29,05,000.00/); assert.match(t, /Netbilledpackages46,800/); assert.match(t, /Netactualpackages49,000/);
  assert.match(t, /Sourcegroups48/); assert.match(t, /Ambiguous-amountgroups2/); assert.match(t, /Includestheas-ofmonth/); assert.match(t, /neveraddedupfromtherowsshown/);
  await page.keyboard.press("Escape");
  for (const v of ["ranked", "grid"]) { await histView(page, v); await page.waitForTimeout(300); await page.click("[data-hist-basis]"); await page.waitForSelector("#eiRecOverlay:not([hidden]) .hx-basis-list"); assert.match(await page.textContent("#eiRecOverlay"), /Scope total \(server\)/); await page.keyboard.press("Escape"); }
});
test("History Monthly CSV: existing columns are kept; signed change and percentage come from the same helper; invalid comparisons are 'Not available', never zero", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page); await go(page, "history"); await page.waitForSelector(".hx-ledger");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#salesExportBtn")]);
  const csv = fs.readFileSync(await dl.path(), "utf8").replace(/\r\n/g, "\n");
  const lines = csv.split("\n"); const head = lines.findIndex((l) => /^Scope,Month,Sales value/.test(l)); assert.ok(head >= 0, "header present");
  const cols = lines[head].split(",");
  assert.deepEqual(cols.slice(0, 9), ["Scope", "Month", "Sales value", "Source-reported amount", "Net actual packages", "Net billed packages", "ASP per actual package", "ASP per billed package", "Coverage"]);
  assert.deepEqual(cols.slice(9), ["Change vs previous month", "Change vs previous month %"]);
  const by = Object.fromEntries(lines.slice(head + 1).filter(Boolean).map((l) => { const c = l.split(","); return [String(c[1]).slice(0, 7), c]; }));
  assert.deepEqual([by["2026-02"][9], Number(by["2026-02"][10]).toFixed(2)], ["70000", "6.73"], "Feb: 1,110,000 vs 1,040,000");
  assert.equal(by["2026-01"][9], "60000");
  for (const k of ["2026-03", "2026-04", "2026-05", "2026-06", "2026-11"]) if (by[k]) assert.deepEqual(by[k].slice(9), ["Not available", "Not available"], `${k} has no valid comparison`);
  assert.ok(by["2026-04"] === undefined || by["2026-04"][9] === "Not available");
  assert.equal(by["2026-12"], undefined);
  assert.ok(by["2025-12"] && by["2025-12"][9] === "Not available", "first month has no earlier month");
  assert.equal((await calls(page, "ei_sales_history")).at(-1).args.p_export, true);
});
test("History grouped CSV keeps its columns unchanged (no month-on-month columns outside Monthly)", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page); await go(page, "history"); await page.waitForSelector(".hx-ledger"); await histView(page, "ranked"); await page.waitForSelector("#salesHistDim");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#salesExportBtn")]);
  const csv = fs.readFileSync(await dl.path(), "utf8");
  assert.match(csv, /Name,Sales value,Source-reported amount/); assert.doesNotMatch(csv, /Change vs previous month/);
});
test("shared row dialog keeps every measure, action and drill in History, Territory and Exceptions", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await ready(page);
  const labels = (sel) => page.evaluate((q) => [...document.querySelector(q + " thead").querySelectorAll("th")].map((x) => x.textContent.trim()).filter(Boolean), sel);
  const dlg = async () => (await page.$$eval("#eiRecBody dt", (d) => d.map((x) => x.textContent.trim())));
  // History: Monthly row shows every ledger column; Ranking row shows the optional measures and its "View SKUs" action.
  await go(page, "history"); await page.waitForSelector(".hx-ledger tbody tr");
  const hl = await labels(".hx-ledger"); for (const k of ["Source-reported amount", "Net actual packages", "ASP per actual package"]) assert.ok(hl.includes(k), `Monthly preserves original measure ${k}`); await page.click(".hx-ledger tbody tr:nth-child(2)"); await page.waitForSelector("#eiRecOverlay:not([hidden])");
  for (const k of hl) assert.ok((await dlg()).includes(k), `History Monthly dialog has ${k}`); await page.keyboard.press("Escape");
  await histView(page, "ranked"); await page.waitForSelector("#salesHistDim"); await page.selectOption("#salesHistDim", "product"); await page.waitForSelector("#salesHistResults tbody tr.sx-row");
  const hr = await labels("#salesHistResults"); assert.ok(hr.includes("Source-reported amount") && hr.includes("Net actual packages"), "optional measures are table columns");
  await page.click("#salesHistResults tbody tr.sx-row"); await page.waitForSelector("#eiRecOverlay [data-hist-drill]");
  for (const k of hr) assert.ok((await dlg()).includes(k), `History Ranking dialog has ${k}`);
  await page.click("#eiRecOverlay [data-hist-drill]"); await page.waitForFunction(() => window.__mis.calls.at(-1).args.p_sku !== undefined || /sku/.test(String(window.__mis.calls.at(-1).args.p_group)));
  assert.equal(await page.$eval("#eiRecOverlay", (e) => e.hidden), true, "the dialog closes on the drill");
  // Territory
  await go(page, "territory"); await page.waitForSelector("#salesTerrResults tbody tr.prd-row");
  const tl = await labels("#salesTerrResults"); assert.ok(tl.length >= 9, "territory keeps its optional measure columns");
  await page.click("#salesTerrResults tbody tr.prd-row"); await page.waitForSelector("#eiRecOverlay:not([hidden])");
  for (const k of ["Sales value", "Share of sales", "Purchasing customers", "Billed packages", "Actual packages", "Absolute sales value", "Observed days", "Compared with"]) assert.ok((await page.textContent("#eiRecHost")).includes(k), `Territory dialog has ${k}`);
  const drill = await page.$("#eiRecOverlay [data-terr-drill]");
  if (drill) { const before = (await calls(page, "ei_sales_territory")).length; await drill.click(); await page.waitForFunction((n) => window.__mis.calls.filter((c) => c.name === "ei_sales_territory").length > n, before); }
  else await page.keyboard.press("Escape");
  // Exceptions
  await go(page, "exceptions"); await page.click('[data-exc-cat="register"]'); await page.waitForSelector("#salesExcResults tbody tr.prd-row");
  const el = await labels("#salesExcResults"); await page.click("#salesExcResults tbody tr.prd-row"); await page.waitForSelector("#eiRecOverlay:not([hidden])");
  const dtext = await page.textContent("#eiRecHost");
  for (const k of ["Net billed packages", "Sales rows", "Return rows", "Rows missing a measure", "Eligibility now"]) assert.ok(dtext.includes(k), `Exceptions dialog has ${k}`);
  assert.ok(el.includes("Net billed packages") && el.includes("Activity this month"));
  await page.keyboard.press("Escape");
});
