// Data Health workspace (R8): model rules and browser behaviour. Synthetic in-page Supabase only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  coverageCalendar, coverageFilter, coverageDay, refreshChronology, refreshStateChips, reconciliationModel, facilitySegments, facilityModel, refreshJobModel, HEALTH_VIEW_IDS, salesRoute,
} from "../../public/shared/js/executive-intelligence-model.js";
import { launchBrowser, openDashboard, startServer, calls } from "../mis-c1/mis-harness.mjs";

const day = (d, raw, mapped, state, extra = {}) => ({ transaction_date: d, raw_rows: raw, mapped_rows: mapped, distinct_source_keys: raw, missing_amount_rows: 0, latest_job_status: "SUCCEEDED", latest_job_finished_at: `${d}T20:00:00Z`, state, ...extra });

test("coverage calendar: missing dates are gaps (no observation), flags come from the server state, a clean day is not complete", () => {
  const days = [day("2026-11-10", 10, 10, "OBSERVED_NOT_CERTIFIED"), day("2026-11-13", 9, 9, "MISSING_AMOUNTS"), day("2026-11-14", 5, 0, "NO_MAPPED_ROWS"), day("2026-11-15", 7, 6, "MAPPING_COUNT_MISMATCH"), day("2026-11-16", 0, 0, "NO_RAW_ROWS_NOT_CERTIFIED")];
  const c = coverageCalendar(days);
  assert.deepEqual(c.cells.map((x) => [x.date.slice(8), x.type]), [["10", "day"], ["11", "gap"], ["12", "gap"], ["13", "day"], ["14", "day"], ["15", "day"], ["16", "day"]]);
  assert.equal(c.counts.gaps, 2); assert.equal(c.counts.returned, 5); assert.equal(c.counts.flagged, 3, "mismatch, no mapped rows and missing amounts are flagged; no raw rows is not a flag");
  assert.deepEqual([c.counts.mismatch, c.counts.nomapped, c.counts.missing, c.counts.noraw, c.counts.recorded], [1, 1, 1, 1, 1]);
  const d = coverageDay(days[3]);
  assert.equal(d.rawMinusMapped, 1); assert.equal(coverageDay(day("2026-11-20", null, 4, "OBSERVED_NOT_CERTIFIED")).rawMinusMapped, null, "a missing count is not zero");
  const far = coverageCalendar([day("2026-01-01", 1, 1, "OBSERVED_NOT_CERTIFIED"), day("2026-11-01", 1, 1, "OBSERVED_NOT_CERTIFIED")]);
  assert.equal(far.cells.length, 2, "beyond 120 days gaps are not drawn; every returned day stays");
  assert.deepEqual(coverageCalendar([]).cells, []);
});

test("coverage filter and search: newest first, by server reading, by date text", () => {
  const days = [day("2026-11-10", 10, 10, "OBSERVED_NOT_CERTIFIED"), day("2026-11-13", 9, 9, "MISSING_AMOUNTS"), day("2026-11-15", 7, 6, "MAPPING_COUNT_MISMATCH")];
  assert.deepEqual(coverageFilter(days).map((d) => d.date), ["2026-11-15", "2026-11-13", "2026-11-10"]);
  assert.deepEqual(coverageFilter(days, { kind: "flagged" }).map((d) => d.date), ["2026-11-15", "2026-11-13"]);
  assert.deepEqual(coverageFilter(days, { kind: "recorded" }).map((d) => d.date), ["2026-11-10"]);
  assert.deepEqual(coverageFilter(days, { search: "13 nov" }).map((d) => d.date), ["2026-11-13"]);
  assert.deepEqual(coverageFilter(days, { search: "2026-11-15" }).map((d) => d.date), ["2026-11-15"]);
  assert.deepEqual(coverageFilter(days, { kind: "mismatch", search: "10" }), []);
});

test("refresh states: running, succeeded, failed, unavailable and inactive stay apart; chronology is order only", () => {
  const mk = (status, active) => refreshJobModel({ refresh_job_status: status, refresh_job: { status, active, last_started_at: "2026-11-25T21:45:00Z", last_finished_at: "2026-11-25T21:45:30Z" } });
  assert.deepEqual(refreshStateChips(mk("succeeded", true)).map((c) => c.key), ["succeeded", "active"]);
  assert.deepEqual(refreshStateChips(mk("failed", true)).map((c) => c.key), ["failed", "active"]);
  assert.deepEqual(refreshStateChips(mk("running", true)).map((c) => c.key), ["running", "active"]);
  assert.deepEqual(refreshStateChips(mk("succeeded", false)).map((c) => c.key), ["succeeded", "inactive"], "a succeeded run on an inactive schedule shows both");
  assert.deepEqual(refreshStateChips(mk("DISABLED", null)).map((c) => c.key), ["other", "inactive"]);
  assert.deepEqual(refreshStateChips(refreshJobModel({ refresh_job_status: "UNAVAILABLE_TO_THIS_CONTRACT" })).map((c) => c.key), ["unavailable"]);
  assert.equal(mk("succeeded", true).tone, "ok");
  const ch = refreshChronology({ monthly_source_max_inserted_at: "2026-11-24T01:00:00Z", daily_source_max_inserted_at: "2026-11-24T20:00:00Z", refresh_job: { last_started_at: "2026-11-25T21:45:00Z", last_finished_at: null } });
  assert.deepEqual(ch.events.map((e) => e.key), ["monthly", "daily", "jobStart"]); assert.equal(ch.events[0].pct, 0); assert.equal(ch.events[2].pct, 100);
  assert.deepEqual(ch.unavailable.map((e) => e.key), ["jobEnd"], "a timestamp the server did not give is listed as unavailable, never placed");
  assert.equal(refreshChronology({}).events.length, 0); assert.equal(refreshChronology(null).state, "missing");
});

test("reconciliation: five ratios keep their own state; zero, nonzero and unknown residuals are different", () => {
  const p = { coverage_pct: { parents_attributed: 100, source_ledgers_mapped: 98, absolute_sales_attributed: 100, absolute_sales_mapped: null, absolute_sales_classified: 0 }, attribution: { attributed_absolute: 50, classified_absolute: 0 }, residual: { sales_value: 0, actual_packages: 3, billed_packages: null, absolute_sales_value: "" } };
  const m = reconciliationModel(p);
  assert.equal(m.ratios.length, 5);
  const r = (k) => m.ratios.find((x) => x.key === k);
  assert.equal(r("absolute_sales_mapped").pct, null, "no denominator is undefined, not 0 or 100"); assert.equal(r("absolute_sales_classified").pct, 0); assert.equal(r("absolute_sales_attributed").abs, 50);
  assert.deepEqual(m.residuals.map((x) => [x.key, x.state]), [["sales_value", "reconciled"], ["actual_packages", "residual"], ["billed_packages", "unknown"], ["absolute_sales_value", "unknown"]]);
  assert.equal(m.nonzero, 1); assert.equal(m.unknown, 2); assert.equal(reconciliationModel(null), null);
});

test("facility segments: disjoint scopes only; unresolved godown is never added; unlike totals are not compared", () => {
  const fm = facilityModel({ anchor: "2026-11-25", start_date: "2026-11-01", facility: { recorded_rows: 100, billed_value: 500, godown_unresolved_rows: 20 }, rows: [{ scope: "SASV_CANONICAL_PRODUCT", recorded_rows: 90, godown_unresolved_rows: 18, billed_value: 450 }, { scope: "UNCLASSIFIED", recorded_rows: 10, godown_unresolved_rows: 2, billed_value: null, missing_amount_rows: 1 }] });
  const s = facilitySegments(fm);
  assert.equal(s.total, 100); assert.deepEqual(s.rows.map((x) => x.key), ["SASV_CANONICAL_PRODUCT", "UNCLASSIFIED"]);
  assert.equal(facilitySegments({ state: "no-data" }), null); assert.equal(facilitySegments(facilityModel({ rows: [{ scope: "A", recorded_rows: 5 }] })), null, "one segment is not a mix");
  const js = fs.readFileSync(new URL("../../public/shared/js/executive-mis-dashboard.js", import.meta.url), "utf8");
  const block = js.slice(js.indexOf("// ---- Data Health (R8)"), js.indexOf("// ---- History line chart (R8)"));
  assert.doesNotMatch(block, /healthScore|overallHealth|isHealthy/);
  assert.doesNotMatch(block, /sku_sales_total|facility.billed - |billed - product/i, "no derived gap between facility and product totals");
  assert.deepEqual(HEALTH_VIEW_IDS, ["coverage", "refresh", "attribution", "facility"]);
  assert.equal(salesRoute("#sales/health/refresh").section, "refresh"); assert.equal(salesRoute("#sales/facility").section, "facility");
});

// ------------------------------------------------------------------------------------------------ browser
const skip = process.env.MIS_C1_SKIP_BROWSER === "1";
const chromium = skip ? null : launchBrowser();
const srv = chromium ? await startServer() : null;
const browser = chromium ? await chromium.launch() : null;
const SK = skip || !browser ? "browser unavailable" : false;
test.after(async () => { await browser?.close(); srv?.server.close(); });
const open = (o = {}) => openDashboard(browser, srv.base, { lens: "sales", noWait: true, ...o });
const norm = (t) => t.replace(/\s+/g, " ").trim();
async function toHealth(page, view = "coverage") {
  await page.waitForSelector("#salesSumDash .sd-sum");
  if (await page.evaluate(() => matchMedia("(max-width: 700px)").matches)) { await page.click("#salesNavBtn"); await page.click('[data-sales-opt="health"]'); } else await page.click('[data-sales-view="health"]');
  await page.waitForSelector("#hlTabs [data-hl-view]");
  if (view !== "coverage") await page.click(`[data-hl-view="${view}"]`);
}

test("Daily coverage: figures, calendar with gaps, filters, search, day dialog and export scope", { skip: SK }, async () => {
  const { page } = await open({ width: 1440, height: 900 });
  await toHealth(page);
  await page.waitForSelector("#salesCov tbody tr");
  const k = norm(await page.textContent("#hlKpis"));
  assert.match(k, /Data through ?24 Nov 2026/); assert.match(k, /Latest raw voucher day ?25 Nov 2026/); assert.match(k, /10 raw · 10 mapped/); assert.match(k, /Flagged days ?3 ?of 11 returned days/);
  assert.equal(await page.$$eval(".hl-day.is-gap", (r) => r.length), 4, "dates the server did not return are drawn as no observation");
  assert.match(await page.getAttribute('.hl-day.is-gap', "aria-label"), /no observation returned/);
  assert.match(norm(await page.textContent(".hl-scope")), /returned days only/); assert.match(await page.getAttribute(".hl-calbox", "title"), /not completeness/); assert.equal(await page.$(".hl-k"), null, "no legend above the table: the State column carries colour and text");
  assert.equal(await page.$$eval("#salesCov tbody tr", (r) => r.length), 11);
  assert.deepEqual(await page.$$eval("#salesCov th", (h) => h.map((x) => x.textContent.trim())), ["Date", "Raw rows", "Mapped rows", "Source keys", "Missing amounts", "Last ETL job", "Job finished", "State"]);
  // filter from the legend, count in the search box, filtered export discloses its scope; the all-rows export is unchanged
  await page.click("#salesFilterToggle"); await page.selectOption("#hlCovState", "mismatch"); await page.click("#salesFilterDone");
  await page.waitForFunction(() => document.querySelectorAll("#salesCov tbody tr").length === 1);
  assert.equal(await page.$$eval(".hl-day.is-dim", (r) => r.length), 14, "days outside the filter are dimmed, nothing is outlined");
  assert.equal(await page.$$eval("[data-sales-export]", (r) => r.length), 1, "one export button, which always respects the filter");
  assert.match(norm(await page.textContent("#hlRowCount")), /1 of 11/);
  const [dlF] = await Promise.all([page.waitForEvent("download"), page.click("#salesExportBtn")]);
  const f = fs.readFileSync(await dlF.path(), "utf8");
  assert.match(f, /FILTERED: 1 of the 11 returned days/); assert.match(f, /Show: Raw and mapped counts differ/);
  await page.click("#salesFilterToggle"); await page.selectOption("#hlCovState", ""); await page.click("#salesFilterDone");
  await page.waitForFunction(() => document.querySelectorAll("#salesCov tbody tr").length === 11);
  const [dlA] = await Promise.all([page.waitForEvent("download"), page.click("#salesExportBtn")]);
  const a = fs.readFileSync(await dlA.path(), "utf8");
  assert.match(a, /LOADED ROWS ONLY: 11 rows/); assert.doesNotMatch(a, /FILTERED/, "cleared filter: every returned day");
  await page.fill("#salesCovSearch", "17 nov");
  await page.waitForFunction(() => document.querySelectorAll("#salesCov tbody tr").length === 1);
  const [dlS] = await Promise.all([page.waitForEvent("download"), page.click("#salesExportBtn")]);
  { const csv = fs.readFileSync(await dlS.path(), "utf8"); assert.match(csv, /FILTERED: 1 of the 11 returned days/, "search is respected too"); assert.match(csv, /Search: 17 nov/); }
  await page.fill("#salesCovSearch", "");
  await page.waitForFunction(() => document.querySelectorAll("#salesCov tbody tr").length === 11);
  // day dialog from the calendar
  await page.click('[data-hl-day="2026-11-24"]');
  const d = norm(await page.textContent("#eiRecOverlay"));
  assert.match(d, /Raw and mapped counts differ/); assert.match(d, /Raw minus mapped rows ?2/); assert.match(d, /does not show the day is complete|differ for this day/);
  await page.click("#eiRecOverlay [data-rec-close]");
  await page.click('#salesCov tbody tr:has-text("17 Nov 2026")');
  assert.match(norm(await page.textContent("#eiRecOverlay")), /No mapped rows|none are mapped/);
});

test("Freshness: states are separate, chronology is order only, amounts keep their sign, an older aggregate is not called defective", { skip: SK }, async () => {
  const { page } = await open({ width: 1440, height: 900 });
  await toHealth(page, "refresh");
  await page.waitForSelector("#salesRefresh .ei-dl");
  const k = norm(await page.textContent("#hlKpis"));
  assert.match(k, /Refresh job ?Last run succeeded ?schedule active/); assert.match(k, /Daily minus monthly ?-₹2\.00/);
  assert.match(norm(await page.textContent("#hlHead")), /Monthly source loaded.*Daily source loaded.*Refresh job started.*Refresh job finished/);
  const t = norm(await page.textContent("#salesRefresh"));
  for (const x of ["Monthly refresh job", "Last started", "Last finished", "Latest monthly aggregate month", "Monthly source last loaded", "Daily source last loaded", "Load order", "Last daily date in that month", "Monthly reported amount", "Daily reported amount", "Difference \\(daily minus monthly\\)"]) assert.match(t, new RegExp(x), x);
  assert.doesNotMatch(await page.textContent("#hl"), /defect|stale|out of date|overdue|healthy/i);
  assert.equal(await page.$(".ei-badge-clear"), null, "no all-clear badge");
});

test("Freshness states: failed, running, inactive and unavailable are shown as themselves, never as success", { skip: SK }, async () => {
  for (const [status, active, re, cls] of [["failed", true, /Last run failed/, "hl-bad"], ["running", true, /Running now/, "hl-info"], ["succeeded", false, /Schedule inactive/, "hl-warn"]]) {
    const { page, context } = await open({ width: 1440, height: 900, init: () => { const h = (window.__mis.handlers = window.__mis.handlers || {}); } });
    await page.evaluate(([st, ac]) => { window.__mis.handlers.ei_sales_refresh_status = () => ({ data: { monthly_latest_month: "2026-10-01", monthly_source_max_inserted_at: "2026-11-24T01:00:00Z", daily_source_max_inserted_at: "2026-11-24T20:00:00Z", daily_last_date_in_month: "2026-10-31", monthly_reported_amount: 100, daily_reported_amount: 100, amount_difference: 0, refresh_job_status: st, refresh_job: { status: st, active: ac, last_started_at: "2026-11-25T21:45:00Z", last_finished_at: st === "running" ? null : "2026-11-25T21:45:30Z" } }, error: null }); }, [status, active]);
    await toHealth(page, "refresh");
    await page.waitForFunction((r) => new RegExp(r).test(document.getElementById("hlHead")?.textContent || ""), re.source);
    assert.ok(await page.$(`#hlHead .${cls}`), cls);
    if (status !== "succeeded") assert.equal(await page.$("#hlHead .hl-ok"), null, "never shown as success");
    if (status === "running") assert.match(norm(await page.textContent("#hlKpis")), /Still running/);
    await context.close();
  }
  const { page } = await open({ width: 1440, height: 900 });
  await page.evaluate(() => { window.__mis.handlers.ei_sales_refresh_status = () => ({ data: { refresh_job_status: "UNAVAILABLE_TO_THIS_CONTRACT", monthly_reported_amount: null, daily_reported_amount: null, amount_difference: null }, error: null }); });
  await toHealth(page, "refresh");
  await page.waitForFunction(() => /Status unavailable\. No success is inferred/.test(document.getElementById("salesRefresh")?.textContent || ""));
  assert.match(norm(await page.textContent("#hlKpis")), /Daily minus monthly ?Not available/);
  assert.match(norm(await page.textContent("#salesRefresh")), /Load order ?Load order cannot be determined/);
});

test("Attribution: five ratios, residual states, partitions, period change, scope dialog, link to Exceptions", { skip: SK }, async () => {
  const { page } = await open({ width: 1440, height: 900 });
  await toHealth(page, "attribution");
  await page.waitForSelector("#salesAttr tbody tr");
  const k = norm(await page.textContent("#hlKpis"));
  for (const x of [/Classified ?33\.15%/, /Mapped ?99\.9%/, /Attributed ?100%/, /Sales rows attributed ?100%/, /Ledgers mapped ?98%/]) assert.match(k, x);
  assert.match(norm(await page.textContent("#hlHead")), /Reconciliation residual 0 on all 4 measures, for those measures only/);
  await page.click('[data-hl-panel="recon"]'); assert.equal(await page.$$eval("#eiRecOverlay .hl-res.hl-reconciled", (r) => r.length), 4, "exactly zero residuals are reconciled for that measure only");
  assert.match(norm(await page.textContent("#eiRecOverlay")), /reconciled for this measure and scope/); await page.click("#eiRecOverlay [data-rec-close]");
  assert.deepEqual(await page.$$eval("#salesAttr tbody tr", (r) => r.map((x) => x.cells[0].textContent.trim())), ["Classified", "KYC incomplete", "Classification missing", "Customer not mapped"]);
  assert.ok(await page.$('#hlActs a.prd-panel-btn[href="#sales/exceptions?review=attribution"]')); assert.ok(await page.$('#hlActs [data-hl-panel="scope"]')); assert.match(norm(await page.textContent("#hlPurpose")), /traced to a customer and classified/);
  await page.click('[data-hl-panel="scope"]');
  assert.match(norm(await page.textContent("#eiRecOverlay")), /Eligible scope.*Customer entries/); await page.click("#eiRecOverlay [data-rec-close]");
  await page.click("#salesAttr tbody tr:nth-child(2)");
  assert.match(norm(await page.textContent("#eiRecOverlay")), /not added across partitions/);
  await page.click("#eiRecOverlay [data-rec-close]");
  const before = (await calls(page, "ei_sales_territory")).filter((c) => c.args.p_group === "status").length;
  await page.selectOption("#salesAttrPeriod", "ytd");
  await page.waitForFunction((n) => window.__mis.calls.filter((c) => c.name === "ei_sales_territory" && c.args.p_group === "status").length > n, before);
});

test("Attribution with unknown and nonzero residuals and an undefined denominator: shown as they are, never zero", { skip: SK }, async () => {
  const { page } = await open({ width: 1440, height: 900, init: () => { const h = (window.__mis.handlers = window.__mis.handlers || {}); h.ei_sales_territory = (a) => { const r = window.__mis.fixtures.ei_sales_territory(a); if (a.p_group === "status") for (const p of r.data.periods) { p.coverage_pct = { ...p.coverage_pct, absolute_sales_classified: null }; p.residual = { sales_value: 0, absolute_sales_value: 125.5, actual_packages: null, billed_packages: 0 }; } return r; }; } });
  await toHealth(page, "attribution");
  await page.waitForSelector("#hlHead .hl-recon");
  assert.match(norm(await page.textContent("#hlKpis")), /Classified ?Undefined/);
  assert.match(norm(await page.textContent("#hlHead")), /2 of 4 measures need attention/);
  await page.click('[data-hl-panel="recon"]');
  assert.equal(await page.$$eval("#eiRecOverlay .hl-res.hl-residual", (r) => r.length), 1); assert.equal(await page.$$eval("#eiRecOverlay .hl-res.hl-unknown", (r) => r.length), 1); assert.equal(await page.$$eval("#eiRecOverlay .hl-res.hl-reconciled", (r) => r.length), 2);
  assert.match(norm(await page.textContent("#hlHead")), /unknown, not zero/); assert.match(norm(await page.textContent("#hlHead")), /residual ₹125.50/);
});

test("Facility: lazy, months control, scope mix, overlap and scope limits stated, all measures in the dialog", { skip: SK }, async () => {
  const { page } = await open({ width: 1440, height: 900 });
  await toHealth(page);
  await page.waitForSelector("#salesCov tbody tr");
  assert.equal((await calls(page, "ei_facility_sales_scope")).length, 0, "facility is not requested until its view is opened");
  await page.click('[data-hl-view="facility"]');
  await page.waitForSelector("#salesFac tbody tr");
  assert.equal((await calls(page, "ei_facility_sales_scope")).length, 1);
  const k = norm(await page.textContent("#hlKpis"));
  assert.match(k, /Facility rows ?1,000/); assert.match(k, /Facility billed value ?₹50,00,000\.00/); assert.match(k, /Unresolved godown rows ?20 ?independent diagnostic/); assert.match(k, /Needs classification review ?20/);
  assert.ok(await page.$(".hl-fseg"), "scope mix of voucher rows"); assert.equal(await page.$$eval("#salesFac tr.ei-review-row", (r) => r.length), 2);
  assert.match(norm(await page.textContent("#salesFac")), /different scopes and are not compared/);
  assert.doesNotMatch(await page.textContent("#hl"), /difference between|gap of|unexplained/i);
  await page.click("#salesFac tbody tr:nth-child(2)");
  const d = norm(await page.textContent("#eiRecOverlay"));
  for (const x of ["Voucher rows", "Rows missing an amount", "Billed value", "Source-reported amount", "Rows with unresolved godown", "independent diagnostic"]) assert.match(d, new RegExp(x));
  await page.click("#eiRecOverlay [data-rec-close]");
  await page.selectOption("#salesFacMonths", "3");
  await page.waitForFunction(() => window.__mis.calls.filter((c) => c.name === "ei_facility_sales_scope").at(-1).args.p_months === 3);
});

test("independent failures, deep links, stale responses and keyboard model", { skip: SK }, async () => {
  const { page } = await open({ width: 1440, height: 900, init: () => { const h = (window.__mis.handlers = window.__mis.handlers || {}); h.ei_sales_refresh_status = () => ({ data: null, error: { code: "57014", message: "timeout" } }); } });
  await toHealth(page);
  await page.waitForSelector("#salesCov tbody tr");
  assert.match(norm(await page.textContent("#hlKpis")), /Data through ?24 Nov 2026/, "coverage loads although refresh failed");
  await page.click('[data-hl-view="refresh"]');
  await page.waitForSelector("#salesRefresh .ei-state, #salesRefresh [data-sales-retry]");
  assert.ok(await page.$('#salesRefresh [data-sales-retry="refresh"]'), "the failed check is independently retryable");
  assert.match(norm(await page.textContent("#hlKpis")), /Unavailable/);
  await page.focus("#hlTab-refresh");
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(() => document.querySelector("#hlTab-attribution")?.getAttribute("aria-selected") === "true" && document.activeElement.id === "hlTab-attribution");
  await page.keyboard.press("End");
  await page.waitForFunction(() => document.querySelector("#hlTab-facility")?.getAttribute("aria-selected") === "true");
  await page.evaluate(() => { location.hash = "#sales/health/refresh"; });
  await page.waitForFunction(() => document.querySelector("#hlTab-refresh")?.getAttribute("aria-selected") === "true");
  await page.evaluate(() => { location.hash = "#sales/coverage"; });
  await page.waitForFunction(() => document.querySelector("#hlTab-coverage")?.getAttribute("aria-selected") === "true");
});

test("search and export stay in place and are disabled outside Daily coverage; cards at 390px and a table again at 1440px", { skip: SK }, async () => {
  const { page } = await open({ width: 1440, height: 900 });
  await toHealth(page);
  await page.waitForSelector("#salesCov tbody tr");
  assert.equal(await page.isDisabled("#salesCovSearch"), false);
  await page.click('[data-hl-view="attribution"]');
  assert.equal(await page.isDisabled("#salesCovSearch"), true); assert.equal(await page.isDisabled("#salesExportBtn"), true); assert.equal(await page.isDisabled("#salesFilterToggle"), true);
  await page.click('[data-hl-view="coverage"]');
  assert.equal(await page.isDisabled("#salesCovSearch"), false);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForSelector("#salesCov .ei-rc-btn");
  assert.equal(await page.$("#salesCov table"), null);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForSelector("#salesCov table tbody tr");
  assert.equal(await page.$("#salesCov .ei-rc-btn"), null);
});

test("layouts: no horizontal overflow in any Data Health view at 1440, 768, 390 and 320, and a short window; tabs stay on one line", { skip: SK }, async () => {
  for (const [width, height] of [[1440, 900], [768, 1024], [390, 844], [320, 640], [1280, 520]]) {
    const { page, context } = await open({ width, height });
    await toHealth(page);
    for (const v of HEALTH_VIEW_IDS) {
      await page.evaluate((id) => document.querySelector(`[data-hl-view="${id}"]`).click(), v);
      await page.waitForFunction((id) => document.querySelector(`#hlTab-${id}`)?.getAttribute("aria-selected") === "true" && !/Loading/.test(document.querySelector("#hlBody")?.textContent || ""), v);
      assert.ok((await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0, `${v} @${width}x${height}`);
    }
    const tops = await page.$$eval("#hlTabs .exc-tab", (t) => new Set(t.map((x) => Math.round(x.getBoundingClientRect().top))).size);
    assert.equal(tops, 1, `tabs on one line @${width}`);
    await context.close();
  }
});
