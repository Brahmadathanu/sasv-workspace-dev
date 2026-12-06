// Exceptions investigation workspace (R8): model rules (decline register, category routing, attribution) and browser behaviour. Synthetic in-page Supabase only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  declineRegister, declineCandidates, excRegisterFilters, excCategoryFromParams, attributionModel, parseSalesParams, salesReviewIndicators, REVIEW_DEFAULTS,
} from "../../public/shared/js/executive-intelligence-model.js";
import { launchBrowser, openDashboard, startServer, calls } from "../mis-c1/mis-harness.mjs";

const m = (v) => (v === null ? null : { sales_value: v });
const row = (key, label, cur, ya, g, d = ya === null || cur === null ? null : cur - ya) => ({ key, label, current: m(cur), year_ago: m(ya), contribution_pct: 1, year_ago_delta: d, year_ago_growth_pct: g });
const complete = (rows) => ({ export_scope: "ALL_FILTERED", has_more: false, total: rows.length, rows });

test("decline register: both thresholds, signed deterministic order, every candidate, and the reason a product is not assessed", () => {
  const d = complete([
    row(1, "Beta", 600, 1000, -40, -400), row(2, "Alpha", 600, 1000, -40, -400), row(3, "Big", 9000, 20000, -55, -11000), row(4, "SmallPct", 95000, 100000, -5, -5000),
    row(5, "TinyAbs", 50, 100, -50, -50), row(6, "NoBase", 500, null, null, null), row(7, "NoDelta", 500, 900, -44, null), row(8, "Flat", 10, 10, 0, 0), row(null, "Unresolved", 5, 5, null, null),
  ]);
  const g = declineRegister(d, { declinePct: 20, declineMinAbs: 300 });
  assert.deepEqual(g.rows.map((x) => x.label), ["Big", "Alpha", "Beta"], "largest signed decrease first; ties by name then key");
  assert.equal(g.matched, 3); assert.equal(g.assessed, 6); assert.equal(g.unresolved, 1);
  assert.deepEqual(g.notAssessed.map((n) => n.row.label), ["NoBase", "NoDelta"], "missing growth OR change is not assessed, never read as zero");
  assert.equal(g.impact, -11800);
  assert.equal(declineRegister(d, { declinePct: 20, declineMinAbs: 300 }, { sort: "pct" }).rows[0].label, "Big");
  assert.deepEqual(declineRegister(d, { declinePct: 20, declineMinAbs: 300 }, { search: "alp" }).rows.map((x) => x.label), ["Alpha"]);
  assert.equal(declineRegister(d, { declinePct: 99, declineMinAbs: 300 }).impact, null, "no match has no impact figure");
  assert.equal(declineCandidates(d, REVIEW_DEFAULTS).notAssessed, 2, "the shared Alerts count uses the same not-assessed rule");
  const many = complete(Array.from({ length: 40 }, (_, i) => row(100 + i, `P${String(i).padStart(2, "0")}`, 100, 20000, -99, -19900 - i)));
  assert.equal(declineRegister(many).rows.length, 40, "all matching candidates, not the first ten");
});

test("category routing: deep links open their category, any other state combination opens the register, SKU filters follow the category", () => {
  assert.deepEqual(excCategoryFromParams({ activity: "NET_RETURNS" }), { cat: "returns", eligibility: "", activity: "" });
  assert.deepEqual(excCategoryFromParams({ eligibility: "CURRENT_ELIGIBLE", activity: "NO_RECORDED_SALES_COVERAGE_UNCERTIFIED" }), { cat: "nosales", eligibility: "", activity: "" });
  assert.deepEqual(excCategoryFromParams({ review: "attribution" }), { cat: "attribution", eligibility: "", activity: "" });
  assert.deepEqual(excCategoryFromParams({ review: "decline" }), { cat: "decline", eligibility: "", activity: "" });
  assert.deepEqual(excCategoryFromParams({ eligibility: "INACTIVE_CURRENT_MASTER", activity: "NET_RETURNS" }), { cat: "register", eligibility: "INACTIVE_CURRENT_MASTER", activity: "NET_RETURNS" });
  assert.equal(excCategoryFromParams({}), null);
  assert.equal(parseSalesParams("#sales/exceptions?review=bogus").review, undefined);
  assert.equal(parseSalesParams("#sales/exceptions?review=register").review, "register");
  assert.deepEqual(excRegisterFilters("returns", { eligibility: "X", activity: "Y" }), { eligibility: "", activity: "NET_RETURNS" });
  assert.deepEqual(excRegisterFilters("nosales"), { eligibility: "CURRENT_ELIGIBLE", activity: "NO_RECORDED_SALES_COVERAGE_UNCERTIFIED" });
  assert.deepEqual(excRegisterFilters("register", { eligibility: "A", activity: "B" }), { eligibility: "A", activity: "B" });
  const it = salesReviewIndicators({ attribution: { status: "ok", data: { rows: [], periods: [{ key: "CURRENT", from: "2026-11-01", to: "2026-11-25", coverage_pct: { absolute_sales_classified: 80 }, scope_statuses: { KYC_INCOMPLETE: {} } }] } } }).find((i) => i.id === "attribution");
  assert.equal(it.link, "#sales/exceptions?review=attribution");
});

test("attribution model: server percentages and amounts as they are, kinds distinguished, undefined is not zero or complete", () => {
  const d = { rows: [
    { key: "CLASSIFIED", current: { sales_value: 70, absolute_sales_value: 70 }, contribution_pct: 70 },
    { key: "KYC_INCOMPLETE", current: { sales_value: 20, absolute_sales_value: 25 }, contribution_pct: 20 },
    { key: "IDENTITY_UNMAPPED", current: { sales_value: -5, absolute_sales_value: 5 }, contribution_pct: -5 },
    { key: "IDENTITY_MISSING", current: { sales_value: 5, absolute_sales_value: 6 }, contribution_pct: 5 },
  ], periods: [{ key: "CURRENT", coverage_pct: { absolute_sales_attributed: 100, absolute_sales_mapped: 90, absolute_sales_classified: null }, attribution: { attributed_absolute: 106, mapped_absolute: 96 }, scope: { sales_value: 90, absolute_sales_value: 106 },
    scope_statuses: { KYC_INCOMPLETE: { customer_entries: 4, mapped_customers: 3, billed_packages: 9 } } }] };
  const a = attributionModel(d);
  assert.deepEqual(a.rows.map((r) => [r.key, r.kind]), [["KYC_INCOMPLETE", "kyc"], ["IDENTITY_MISSING", "identity"], ["IDENTITY_UNMAPPED", "mapping"]], "ordered by absolute value; CLASSIFIED is not an exception");
  assert.equal(a.rows[0].entries, 4); assert.equal(a.rows[2].sales, -5, "signed value kept");
  assert.equal(a.defined, false, "no denominator for classification is undefined, not zero"); assert.equal(a.meters[2].pct, null);
  assert.equal(a.scopeAbsolute, 106); assert.equal(attributionModel({ rows: [], periods: [] }), null);
});

test("static: Exceptions presents units correctly and adds no persistent workflow", () => {
  const js = fs.readFileSync(new URL("../../public/shared/js/executive-mis-dashboard.js", import.meta.url), "utf8");
  const a = js.indexOf("// ---- Exceptions (R8)");
  const block = js.slice(a, js.indexOf("// ---- Data Health (R8)"));
  assert.match(block, /Net billed packages \(a count of packs, not an amount in rupees\)/);
  assert.doesNotMatch(block, /localStorage|sessionStorage|acknowledg|assign to|\.insert\(|\.update\(|\.upsert\(/i, "no case management, acknowledgement or write action");
  assert.doesNotMatch(block, /overallCount|severityScore|totalExceptions/);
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
const ready = (page) => page.waitForFunction(() => document.querySelectorAll("#excTiles [data-exc-cat]").length === 5 && !/…/.test(document.querySelector("#excTiles").textContent));
async function toExceptions(page) {
  await page.waitForSelector("#salesSumDash .sd-sum");
  if (await page.evaluate(() => matchMedia("(max-width: 700px)").matches)) { await page.click("#salesNavBtn"); await page.click('[data-sales-opt="exceptions"]'); } else await page.click('[data-sales-view="exceptions"]');
  await ready(page);
}

test("decline register: every matching product is reachable (not ten), sorted, exported in the same order with the thresholds", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await toExceptions(page);
  const total = Number((await page.textContent("#excKpis .sd-stat-v")).trim());
  assert.ok(total > 10, "the fixture has more than ten candidates");
  await page.waitForFunction(async (n) => { const r = document.querySelector("#salesExcResults"); r.scrollTop = r.scrollHeight; await new Promise((x) => setTimeout(x, 100)); return document.querySelectorAll("#salesExcResults tbody tr").length === n; }, total, { polling: 200 });
  const deltas = await page.$$eval("#salesExcResults tbody tr", (r) => r.map((x) => x.cells[3].textContent.replace(/[^\d.-]/g, "")).map(Number));
  assert.deepEqual(deltas, [...deltas].sort((a, b) => a - b), "largest decline first");
  assert.match(norm(await page.textContent("#excKpis")), new RegExp(`Products flagged ?${total} ?of \\d+ assessed`));
  assert.match(norm(await page.textContent("#excKpis")), /Not assessed ?[0-9]+/);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#salesExportBtn")]);
  const csv = fs.readFileSync(await dl.path(), "utf8");
  assert.match(csv, new RegExp(`COMPLETE FILTERED EXPORT: ${total} rows of ${total} matching`));
  assert.match(csv, /Decline of at least 20% and INR 10000 \(initial analytical defaults\)/); assert.match(csv, /order Largest decline \(amount\)/);
  const lines = csv.split(/\r?\n/).filter(Boolean);
  assert.equal(lines.length, total + 2, "scope line, header and every matching product");
  await page.selectOption("#excDSort", "name");
  await page.waitForFunction(() => { const n = [...document.querySelectorAll("#salesExcResults tbody tr")].map((r) => r.cells[0].querySelector(".exc-name").textContent.trim()); return n.length > 1 && n[0] <= n[1] && !/Item 2$/.test(n[0]); });
});

test("decline register: a row opens an accessible dialog with both thresholds met and routes to Territory, History and Products", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await toExceptions(page);
  await page.click("#salesExcResults tbody tr.prd-row");
  const t = norm(await page.textContent("#eiRecOverlay"));
  assert.match(t, /Same dates last year/); assert.match(t, /Threshold met at least 20% and/); assert.match(t, /does not indicate a cause, a stock-out or a recommendation/);
  assert.equal(await page.getAttribute("#eiRecOverlay .ei-rec-dialog", "role"), "dialog");
  await page.click('#eiRecOverlay [data-exc-go^="hist"]');
  await page.waitForFunction(() => location.hash.startsWith("#sales/history"));
  assert.match(norm(await page.textContent("#salesScope")), /Product: Item/);
  await page.evaluate(() => { location.hash = "#sales/exceptions"; });
  await ready(page);
  await page.click("#salesExcResults tbody tr.prd-row"); await page.click('#eiRecOverlay [data-exc-go^="prod"]');
  await page.waitForFunction(() => location.hash.startsWith("#sales/products"));
  assert.ok((await calls(page, "ei_sales_territory")).some((c) => c.args.p_group === "sku" && c.args.p_filters && c.args.p_filters.product), "Products requests the SKUs of the chosen product");
});

test("Net returns and No recorded sales: server-filtered registers with correct units, meaning and no inferred cause", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await toExceptions(page);
  await page.click('[data-exc-cat="returns"]');
  await page.waitForSelector("#salesExcResults tbody tr");
  assert.match(norm(await page.textContent("#salesExcResults thead")), /Net billed packages/);
  assert.equal(await page.$$eval("#salesExcResults tbody tr", (r) => r.length), 4);
  assert.ok((await page.textContent("#salesExcResults tbody tr .exc-neg")).includes("-6"), "negative net billed packages keep their sign and are not formatted as money");
  assert.doesNotMatch(await page.textContent("#salesExcResults tbody"), /₹/);
  await page.click("#salesExcResults tbody tr");
  assert.match(norm(await page.textContent("#eiRecOverlay")), /does not establish a cause, a product defect or customer dissatisfaction/);
  assert.match(norm(await page.textContent("#eiRecOverlay")), /count of packs, not an amount in rupees/);
  await page.click("#eiRecOverlay [data-rec-close]");
  await page.fill("#salesExcSearch", "Triphala");
  await page.waitForFunction(() => document.querySelectorAll("#salesExcResults tbody tr").length === 1);
  assert.match(norm(await page.textContent("#excRowCount")), /1 of 1/);
  await page.fill("#salesExcSearch", "");
  await page.click('[data-exc-cat="nosales"]');
  await page.waitForFunction(() => document.querySelectorAll("#salesExcResults tbody tr").length === 7);
  assert.match(norm(await page.textContent("#excHead")), /not a verified zero/);
  await page.click("#salesExcResults tbody tr");
  const d = norm(await page.textContent("#eiRecOverlay"));
  assert.match(d, /not a verified zero/); assert.match(d, /does not show a stock-out, zero demand or a reason to stop selling/); assert.match(d, /No rows recorded/);
  assert.ok(await page.$('#eiRecOverlay [data-exc-go^="cov"]'), "data coverage route is offered for no-recorded rows");
  await page.click("#eiRecOverlay [data-rec-close]");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#salesExportBtn")]);
  const csv = fs.readFileSync(await dl.path(), "utf8");
  assert.match(csv, /COMPLETE FILTERED EXPORT: 7 rows.*Check: No recorded sales; Eligibility: Listed now; Activity: No sales recorded for selected period/);
  assert.match(csv, /Net billed packages \(a count of packs, not rupees\)/);
});

test("category change and scope change reject stale responses; tablist keyboard model", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await toExceptions(page);
  await page.focus("#excTab-decline");
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(() => document.querySelector("#excTab-returns")?.getAttribute("aria-selected") === "true" && document.activeElement.id === "excTab-returns");
  await page.keyboard.press("End");
  await page.waitForFunction(() => document.querySelector("#excTab-register")?.getAttribute("aria-selected") === "true");
  assert.equal(await page.getAttribute("#excTab-decline", "tabindex"), "-1");
  // a slow register answer for the category left behind must not paint into the new one
  await page.evaluate(() => { const h = window.__mis.handlers; h.ei_sales_exceptions = (a) => (a.p_limit > 1 && a.p_activity === "NET_RETURNS" ? new Promise((r) => setTimeout(() => r({ data: { anchor: "2026-11-24", start_date: "2026-11-01", total: 1, limit: 50, offset: 0, has_more: false, export_scope: "CURRENT_PAGE", eligibility_counts: {}, activity_counts: {}, rows: [{ sku_id: 99, product_id: 9, product_name: "STALE", pack_size: 1, uom: "L", is_active: true, eligibility: "CURRENT_ELIGIBLE", activity_state: "NET_RETURNS", recorded_rows: 1, net_billed: -1, positive_rows: 0, return_rows: 1, missing_rows: 0 }] }, error: null }), 600)) : window.__mis.fixtures.ei_sales_exceptions(a)); });
  await page.click('[data-exc-cat="returns"]'); await page.click('[data-exc-cat="decline"]');
  await page.waitForTimeout(900);
  assert.doesNotMatch(await page.textContent("#salesExcResults"), /STALE/);
  assert.equal(await page.getAttribute("#excTab-decline", "aria-selected"), "true");
});

test("attribution: coverage meters, unresolved partitions by kind, row dialog, supported navigation only", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await toExceptions(page);
  await page.click('[data-exc-cat="attribution"]');
  await page.waitForSelector("#excKpis .exc-mini");
  const cov = norm(await page.textContent("#excKpis"));
  assert.match(cov, /Attributed.*100%/); assert.match(cov, /Mapped.*99.9%/); assert.match(cov, /Classified.*33.15%/);
  assert.equal(await page.$$eval("#excKpis .exc-mini", (r) => r.length), 3);
  assert.match(norm(await page.textContent("#salesExcResults .exc-scope")), /Unresolved sales stay inside these totals/);
  const rows = await page.$$eval("#salesExcResults tbody tr", (r) => r.map((x) => x.cells[0].innerText.replace(/\s+/g, " ").trim()));
  assert.deepEqual(rows, ["KYC incomplete KYC classification", "Classification missing KYC classification", "Customer not mapped Customer mapping"]);
  assert.ok(await page.$('#salesExcResults a[href="#sales/health/attribution"]'), "Data Health attribution link");
  assert.ok(await page.$('#salesExcResults a[data-act="open-kyc"]'), "KYC link for an authorised account");
  assert.equal(await page.isDisabled("#salesExcSearch"), true, "the search stays in place but is disabled on the attribution check"); assert.equal(await page.isDisabled("#salesExportBtn"), true);
  await page.click("#salesExcResults tbody tr:nth-child(3)");
  const d = norm(await page.textContent("#eiRecOverlay"));
  assert.match(d, /Customer mapping/); assert.match(d, /not individual debtors/); assert.doesNotMatch(d, /Debtor KYC: incomplete/, "a mapping problem does not link to KYC");
});

test("attribution without a denominator is undefined, never zero or complete; view-only accounts get no KYC link", { skip: SK }, async () => {
  const { page } = await open({ width: 1440, init: () => { const h = (window.__mis.handlers = window.__mis.handlers || {}); h.ei_sales_territory = (a) => { const r = window.__mis.fixtures.ei_sales_territory(a); if (a.p_group === "status") for (const p of r.data.periods) { p.coverage_pct = { absolute_sales_attributed: null, absolute_sales_mapped: null, absolute_sales_classified: null }; } return r; }; } });
  await toExceptions(page);
  assert.match(await page.getAttribute("#excTab-attribution", "aria-label"), /unavailable/, "undefined coverage is unavailable");
  assert.doesNotMatch(await page.getAttribute("#excTab-attribution", "aria-label"), /no findings/i);
});

test("layouts: no horizontal overflow in any category at 1440, 768, 390 and 320, and a short window", { skip: SK }, async () => {
  for (const [width, height] of [[1440, 900], [768, 1024], [390, 844], [320, 640], [1280, 520]]) {
    const { page, context } = await open({ width, height });
    await toExceptions(page);
    for (const c of ["decline", "returns", "nosales", "attribution", "register"]) {
      await page.evaluate((id) => document.querySelector(`[data-exc-cat="${id}"]`).click(), c);
      await page.waitForFunction((id) => document.querySelector(`#excTab-${id}`)?.getAttribute("aria-selected") === "true" && !/Loading/.test(document.querySelector("#salesExcResults")?.textContent || ""), c);
      assert.ok((await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0, `${c} @${width}x${height}`);
    }
    await context.close();
  }
});

test("view tabs are plain (no counts), the search stays visible and re-enables, and a breakpoint change turns cards back into a table", { skip: SK }, async () => {
  const { page } = await open({ width: 1440, height: 900 });
  await toExceptions(page);
  assert.equal(await page.$$eval("#excTiles [data-exc-cat] .exc-n", (r) => r.length), 0, "counts live in the figures, not the tabs");
  await page.click('[data-exc-cat="attribution"]');
  await page.waitForSelector("#excKpis .exc-mini");
  assert.equal(await page.isDisabled("#salesExcSearch"), true);
  await page.click('[data-exc-cat="returns"]');
  await page.waitForSelector("#salesExcResults tbody tr");
  assert.equal(await page.isDisabled("#salesExcSearch"), false, "search is available again");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForSelector("#salesExcResults .ei-rc-btn");
  assert.equal(await page.$("#salesExcResults table"), null);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForSelector("#salesExcResults table tbody tr");
  assert.equal(await page.$("#salesExcResults .ei-rc-btn"), null, "wide screens never keep the phone cards");
});

// Independent integration safeguards: unavailable evidence and incomplete export are not clear findings.
test("SKU export and decline headline reject unavailable or incomplete data", () => {
  const js = fs.readFileSync(new URL("../../public/shared/js/executive-mis-dashboard.js", import.meta.url), "utf8");
  assert.ok(js.includes('r.data.coverage !== "NO_MAPPED_DATA" && isCompleteSet(r.data) ? declineRegister'));
  assert.ok(js.includes('exc.status === "ok" && exc.data.coverage !== "NO_MAPPED_DATA"'));
  assert.ok(js.includes('(kind === "prd" || kind === "exc") && data.export_scope !== "LIMIT_EXCEEDED" && !isCompleteSet(data)'));
  assert.ok(js.includes('kind === "exc" && data.coverage === "NO_MAPPED_DATA"'));
  assert.ok(js.includes('cov.data?.coverage !== "NO_MAPPED_DATA" && Array.isArray(cov.data?.days) && cov.data.days.length'));
});
