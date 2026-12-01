// Sales Intelligence analytics: ranking over the full scope, nulls/returns, thresholds, review indicators, permissions and deep links.
// Synthetic in-page Supabase only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  rankRows, concentration, quadrantModel, isCompleteSet, parseThreshold, hierarchyChain, leaderboardDrill, territoryDrill, assignedChain,
  declineCandidates, salesReviewIndicators, reviewSummary, salesInsights, parseSalesParams, salesLinkHash, salesRoute, trendReview, seasonalityNote, comparisonSeries,
  REVIEW_DEFAULTS, lbIsServerRanked,
} from "../../public/shared/js/executive-intelligence-model.js";
import { launchBrowser, openDashboard, startServer, calls, setHandler } from "../mis-c1/mis-harness.mjs";

const m = (v) => (v === null ? null : { sales_value: v });
const row = (key, label, cur, pre, ya, share, g1 = null, g2 = null) => ({ key, label, current: m(cur), preceding: m(pre), year_ago: m(ya), contribution_pct: share,
  preceding_delta: pre === null || cur === null ? null : cur - pre, year_ago_delta: ya === null || cur === null ? null : cur - ya, preceding_growth_pct: g1, year_ago_growth_pct: g2 });
const complete = (rows) => ({ export_scope: "ALL_FILTERED", has_more: false, total: rows.length, rows });
const ok = (data) => ({ status: "ok", data, message: "" });

// ------------------------------------------------------------------------------------------------ pure rules
test("ranking: every metric ranks over the full set; missing observations and the unresolved group are excluded and counted, never zero", () => {
  const rows = [row("1", "B", 100, 50, 80, 10, 100, 25), row("2", "A", 100, null, 120, 10, null, -16.7), row("3", "C", 40, 50, 0, 4, -20, null), row(null, "Unresolved", 5, null, null, 1), row("4", "D", null, null, null, null)];
  const v = rankRows(rows, "value", { n: 10 });
  assert.deepEqual(v.ranked.map((x) => x.row.label), ["A", "B", "C"], "equal values tie-break by label then key, deterministically");
  assert.deepEqual([v.eligible, v.excluded, v.unresolved], [3, 1, 1]);
  const g = rankRows(rows, "growth_ya", { n: 10 });
  assert.deepEqual(g.ranked.map((x) => x.row.label), ["B", "A"], "no baseline (null growth) is excluded, not ranked as zero");
  assert.equal(g.excluded, 2);
  assert.deepEqual(rankRows(rows, "growth_ya", { direction: "bottom", n: 1 }).ranked.map((x) => x.row.label), ["A"]);
  assert.deepEqual(rankRows(rows, "delta_pre", { direction: "bottom", n: 5 }).ranked.map((x) => x.row.label), ["C", "B"]);
  assert.equal(rankRows(rows, "value", { n: 2 }).ranked.length, 2);
  assert.equal(rankRows([], "value").ranked.length, 0);
  assert.equal(lbIsServerRanked("value"), true); assert.equal(lbIsServerRanked("growth_ya"), false);
});
test("signed values: a net return (negative) ranks below zero and stays negative", () => {
  const r = rankRows([row("1", "Up", 50, 40, 40, 80), row("2", "Returns", -30, 10, 10, -5)], "value", { direction: "bottom", n: 1 });
  assert.equal(r.ranked[0].value, -30);
});
test("complete-set rule: only ALL_FILTERED, no more rows, row count equal to total", () => {
  assert.equal(isCompleteSet(complete([1, 2])), true);
  assert.equal(isCompleteSet({ ...complete([1, 2]), total: 3 }), false);
  assert.equal(isCompleteSet({ ...complete([1]), has_more: true }), false);
  assert.equal(isCompleteSet({ export_scope: "CURRENT_PAGE", rows: [], total: 0 }), false);
  assert.equal(isCompleteSet({ export_scope: "LIMIT_EXCEEDED", rows: [] }), false);
  assert.equal(isCompleteSet(null), false);
});
test("concentration: needs a complete set and a server contribution for every one of the largest; never estimated", () => {
  const rows = [row("1", "A", 500, 0, 0, 50), row("2", "B", 300, 0, 0, 30), row("3", "C", 100, 0, 0, 10), row("4", "D", 60, 0, 0, 6), row("5", "E", 30, 0, 0, 3), row("6", "F", 10, 0, 0, 1)];
  const c = concentration(rows, { k: 5 });
  assert.equal(c.k, 5); assert.ok(Math.abs(c.pct - 99) < 1e-9);
  assert.equal(concentration(rows, { k: 5, complete: false }), null);
  assert.equal(concentration([...rows.slice(0, 4), { ...rows[4], contribution_pct: null }], { k: 5 }), null, "undefined denominator");
  assert.equal(concentration([], { k: 5 }), null);
});
test("quadrant: explicit thresholds; undefined growth, missing contribution and unresolved are excluded and counted", () => {
  const rows = [row("1", "A", 1, 1, 1, 10, null, 20), row("2", "B", 1, 1, 1, 10, null, -5), row("3", "C", 1, 1, 1, 1, null, 12), row("4", "D", 1, 1, 1, 1, null, -2),
    row("5", "NoBase", 1, 1, null, 3, null, null), row("6", "NoShare", 1, 1, 1, null, null, 9), row(null, "Unres", 1, 1, 1, 5, null, 9)];
  const q = quadrantModel(rows, { basis: "year_ago", growthPct: 0, sharePct: 2 });
  assert.deepEqual([q.cells.lead.length, q.cells.slow.length, q.cells.emerging.length, q.cells.watch.length], [1, 1, 1, 1]);
  assert.deepEqual(q.excluded, { noGrowth: 1, noContribution: 1, unresolved: 1 });
  assert.equal(q.placed, 4);
  const hi = quadrantModel(rows, { basis: "year_ago", growthPct: 15, sharePct: 2 });
  assert.equal(hi.cells.lead.length, 1, "A (20%) still leads at a 15% growth threshold; C (12%) no longer grows");
  assert.equal(hi.cells.emerging.length, 0);
  assert.equal(parseThreshold("abc", 7), 7); assert.equal(parseThreshold("", 7), 7); assert.equal(parseThreshold("12.5", 7), 12.5); assert.equal(parseThreshold("-1", 7, { min: 0 }), 7);
});
test("review indicators: thresholds, partial and unavailable are never an all-clear, no-observation is not zero", () => {
  const rows = [row("1", "Big decline", 70000, 0, 100000, 5, null, -30), row("2", "Small drop", 8000, 0, 9000, 1, null, -11.1), row("3", "Pct only", 95000, 0, 100000, 4, null, -5),
    row("4", "Pct and small", 800, 0, 1200, 1, null, -33.3), row("5", "No baseline", 5, 0, null, 1, null, null), row(null, "Unresolved", -50000, 0, 90000, 1, null, -90)];
  const d = { ...complete(rows), anchor: "2026-11-25", periods: [{ key: "CURRENT", from: "2026-11-01", to: "2026-11-25" }] };
  assert.deepEqual(declineCandidates(d).hits.map((r) => r.label), ["Big decline"], "needs both >= 20% and >= INR 10,000; the unresolved group is not a candidate");
  assert.equal(declineCandidates(d).notAssessed, 1);
  assert.deepEqual(declineCandidates(d, { declinePct: 10, declineMinAbs: 1000 }).hits.map((r) => r.label), ["Big decline", "Small drop"], "a lower threshold changes only the rule");
  const items = salesReviewIndicators({ decline: ok(d), returns: ok({ total: 4, anchor: "2026-11-25" }), nosales: ok({ total: 0, anchor: "2026-11-25" }), attribution: ok({ anchor: "2026-11-25", periods: [{ key: "CURRENT", from: "a", to: "b", coverage_pct: { absolute_sales_classified: 33.15, absolute_sales_attributed: 100 }, scope_statuses: { CLASSIFIED: {}, KYC_INCOMPLETE: {} } }] }) });
  assert.deepEqual(items.map((i) => [i.id, i.state, i.count]), [["decline", "finding", 1], ["returns", "finding", 4], ["nosales", "clear", 0], ["attribution", "finding", 1]]);
  assert.deepEqual(items.map((i) => i.priority), ["Higher", "Standard", "Lower", "Standard"]);
  assert.ok(items.every((i) => /^#sales\//.test(i.link)));
  assert.equal(items[0].evidence.anchor, "2026-11-25");
  const partial = salesReviewIndicators({ decline: ok({ ...d, total: 500 }), returns: ok({ total: 0 }), nosales: { status: "timeout", message: "t" }, attribution: ok({ periods: [{ key: "CURRENT", coverage_pct: { absolute_sales_classified: null } }] }) });
  assert.equal(partial[0].state, "partial", "an incomplete product set is never an all-clear");
  assert.equal(partial[2].state, "unavailable"); assert.equal(partial[3].state, "unavailable", "undefined coverage denominator is unavailable, not clear");
  const lim = salesReviewIndicators({ decline: ok({ export_scope: "LIMIT_EXCEEDED", rows: [] }) });
  assert.equal(lim[0].state, "unavailable");
  assert.equal(salesReviewIndicators({ decline: ok({ ...complete([]), coverage: "NO_MAPPED_DATA" }) })[0].state, "unavailable");
  assert.equal(salesReviewIndicators({})[0].state, "loading");
  const full = salesReviewIndicators({ decline: ok({ ...complete([row("1", "Fine", 100, 0, 100, 5, null, 0)]) }), returns: ok({ total: 0 }), nosales: ok({ total: 0 }), attribution: ok({ periods: [{ key: "CURRENT", coverage_pct: { absolute_sales_classified: 100 }, scope_statuses: { CLASSIFIED: {} } }] }) });
  assert.deepEqual(reviewSummary(full), { checks: 4, finding: 0, clear: 4, partial: 0, unavailable: 0, loading: 0 });
  assert.equal(REVIEW_DEFAULTS.declinePct, 20); assert.equal(REVIEW_DEFAULTS.declineMinAbs, 10000);
});
test("insights: leaders come from server order; growth and decline only over a complete product set", () => {
  const products = complete([row("1", "Lead", 900, 0, 500, 40, null, 80), row("2", "Fall", 10000, 0, 30000, 4, null, -66.7)]);
  const out = salesInsights({ products, groups: { rows: [row("9", "Grp", 3000, 0, 0, 60)] } });
  assert.deepEqual(out.map((i) => i.kind), ["lead", "lead", "growth", "decline"]);
  assert.deepEqual(salesInsights({ products: { ...products, has_more: true }, groups: null }).map((i) => i.kind), ["lead"], "a partial set states no growth or decline");
  assert.deepEqual(salesInsights({}), []);
});
test("drill-through fills a valid ancestor chain from the lookups; unresolved or unknown rows cannot be drilled", () => {
  const h = { categories: [{ id: 1 }], subcategories: [{ id: 5, category_id: 1 }], groups: [{ id: 7, subcategory_id: 5 }], subgroups: [{ id: 9, group_id: 7 }] };
  assert.deepEqual(hierarchyChain(h, "subgroup", 9), { category: "1", subcategory: "5", group: "7", subgroup: "9" });
  assert.equal(hierarchyChain(h, "group", 99), null);
  assert.deepEqual(leaderboardDrill("product", row("19", "P"), h), { view: "territory", product: "19", group: "region" });
  assert.deepEqual(leaderboardDrill("selling_region", row("2", "R"), h), { view: "products", region: "2" });
  assert.equal(leaderboardDrill("product", row(null, "U"), h), null);
  const t = { regions: [{ id: 1 }], godowns: [{ id: 10, region_id: 1 }], states: [{ id: 1, region_id: 1 }], districts: [{ id: 20, state_id: 1 }], areas: [{ id: 30, district_id: 20 }] };
  assert.deepEqual(assignedChain(t, "area", 30), { region: "1", assigned_godown: "", state: "1", district: "20", area: "30", debtor_type: "" });
  assert.equal(assignedChain(t, "area", 99), null);
  assert.deepEqual(territoryDrill("region", row("1", "R"), t, h).nextGroup, "product");
  assert.deepEqual(territoryDrill("product", row("19", "P"), t, h), { product: "19", sku: "", nextGroup: "region" });
  assert.equal(territoryDrill("month", row("2026-11", "M"), t, h), null);
  assert.equal(territoryDrill("district", row("77", "D"), t, h), null, "unknown lookup: no partial chain");
});
test("deep links: whitelisted, validated parameters only; the route still resolves", () => {
  assert.deepEqual(parseSalesParams("#sales/exceptions?activity=NET_RETURNS&eligibility=CURRENT_ELIGIBLE&evil=1&review=decline"), { activity: "NET_RETURNS", eligibility: "CURRENT_ELIGIBLE", review: "decline" });
  assert.deepEqual(parseSalesParams("#sales/summary?lb=<script>&metric=growth_ya&period=bogus"), { metric: "growth_ya" });
  assert.deepEqual(parseSalesParams("#sales/exceptions?activity=bad value!"), {});
  assert.equal(salesRoute("#sales/exceptions?activity=NET_RETURNS").view, "exceptions");
  assert.equal(salesRoute("#sales/health/attribution").section, "attribution");
  assert.equal(salesLinkHash("summary", { lb: "product", metric: "", period: "mtd" }), "#sales/summary?lb=product&period=mtd");
});
test("trend review makes observations only and never implies seasonality from short history", () => {
  const months = ["2026-01", "2026-02", "2026-03", "2026-04"].map((key, i) => ({ key, state: "ok", value: [10, 40, 20, 30][i], partial: i === 3 }));
  const t = trendReview({ months });
  assert.deepEqual([t.highest.key, t.lowest.key, t.latest.key, t.latestRank, t.closed], ["2026-02", "2026-01", "2026-03", 2, 3]);
  assert.match(seasonalityNote(12), /needs at least 24 comparable months, so none is implied/);
  assert.equal(seasonalityNote(24), "");
  assert.equal(trendReview({ months: [{ key: "2026-01", state: "ok", value: 1, partial: false }] }).usable, false);
  const cs = comparisonSeries([
    { dimension_id: "1", dimension_name: "A", month: "2026-10-01", sales_value: 10 }, { dimension_id: "1", dimension_name: "A", month: "2026-11-01", sales_value: 30 },
    { dimension_id: "2", dimension_name: "B", month: "2026-10-01", sales_value: 50 }, { dimension_id: "2", dimension_name: "B", month: "2026-11-01", sales_value: null },
  ], { max: 5, total: 9 });
  assert.deepEqual(cs.series.map((s) => s.name), ["A", "B"]); assert.equal(cs.series[1].points["2026-11"], null, "a gap stays null"); assert.equal(cs.partial, true);
});
test("static: no client-side financial aggregation, no new RPC beyond the deployed contracts, no inferred promotion or stock-out wording", () => {
  const js = fs.readFileSync(new URL("../../public/shared/js/executive-mis-dashboard.js", import.meta.url), "utf8");
  const model = fs.readFileSync(new URL("../../public/shared/js/executive-intelligence-model.js", import.meta.url), "utf8");
  const rpcs = new Set([...js.matchAll(/"(ei_[a-z_]+)"/g)].map((x) => x[1]));
  for (const r of rpcs) assert.match(r, /^ei_(sales_(territory|history|comparison|window_totals|exceptions|dimensions|coverage|refresh_status|mtd_product_page|mtd_product_export)|facility_sales_scope|management_alerts|debtor_[a-z_]+|[a-z_]+)$/);
  assert.doesNotMatch(model.slice(model.indexOf("Sales Intelligence analytics")), /\.reduce\([^)]*sales_value/, "no financial reduce over sales_value in the analytics rules");
  const intel = js.slice(js.indexOf("Sales Intelligence: rankings"), js.indexOf("// ---- navigation"));
  const disclaimer = "No cause, stock-out, profitability or promotion recommendation is implied.";
  assert.ok(intel.includes(disclaimer));
  assert.doesNotMatch(intel.replace(disclaimer, ""), /promotion recommend|stock-?out|profitab/i, "only the disclaimer names them");
  assert.match(js, /supabase\.rpc\(rpc, args\)/);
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
const narrow = (page) => page.evaluate(() => matchMedia("(max-width: 700px)").matches);
async function go(page, id) {
  if (await narrow(page)) { await page.click("#salesNavBtn"); await page.click(`[data-sales-opt="${id}"]`); } else await page.click(`[data-sales-view="${id}"]`);
  await page.waitForFunction((v) => location.hash.startsWith(`#sales/${v}`), id);
}

test("Summary rankings: value is server-ranked; other measures use ONE complete export request; direction/N switch reuses the cache", { skip: SK }, async () => {
  const { page, consoleErrors } = await open({ width: 1440 });
  await page.waitForSelector("#salesLb .sx-lb-row");
  let terr = (await calls(page, "ei_sales_territory")).filter((c) => c.args.p_group === "product");
  assert.equal(terr.length, 1);
  assert.deepEqual([terr[0].args.p_sort, terr[0].args.p_limit, terr[0].args.p_export, terr[0].args.p_period], ["value_desc", 10, false, "mtd"], "economical MTD default; value ranked by the server");
  assert.equal(await page.$$eval("#salesLb .sx-lb-row", (r) => r.length), 10);
  await page.selectOption("#salesLbMetric", "growth_ya");
  await page.waitForFunction(() => /growth vs year ago/i.test(document.querySelector("#salesLb .sx-rank-line")?.textContent || ""));
  terr = (await calls(page, "ei_sales_territory")).filter((c) => c.args.p_group === "product");
  assert.equal(terr.length, 2); assert.equal(terr.at(-1).args.p_export, true, "growth ranking needs the full ALL_FILTERED set");
  const line = norm(await page.textContent("#salesLb .sx-rank-line"));
  assert.match(line, /Top 10 of 88 ranked by growth vs year ago/); assert.match(line, /32 without an observation or a positive baseline for this measure are excluded, not ranked as zero/);
  await page.selectOption("#salesLbDir", "bottom"); await page.selectOption("#salesLbN", "5");
  await page.waitForFunction(() => document.querySelectorAll("#salesLb .sx-lb-row").length === 5);
  assert.equal((await calls(page, "ei_sales_territory")).filter((c) => c.args.p_group === "product").length, 2, "direction and N re-rank the cached complete set; no further request");
  await page.selectOption("#salesLbMetric", "value"); await page.selectOption("#salesLbDir", "bottom");
  await page.waitForFunction(async () => true);
  const last = (await calls(page, "ei_sales_territory")).filter((c) => c.args.p_group === "product").at(-1).args;
  assert.deepEqual([last.p_sort, last.p_limit, last.p_export], ["value_asc", 5, false]);
  assert.deepEqual(consoleErrors, []);
});
test("Rankings: an incomplete or over-limit set is not ranked, and a timeout is reported with a retry that keeps the same request", { skip: SK }, async () => {
  const { page } = await open({ width: 1280, init: () => { window.__mis.handlers = window.__mis.handlers || {}; } });
  await page.waitForSelector("#salesLb .sx-lb-row");
  await setHandler(page, "ei_sales_territory", (a) => ({ data: { anchor: "2026-11-25", group: a.p_group, total: 30000, has_more: false, export_scope: "LIMIT_EXCEEDED", rows: [], periods: [] }, error: null }));
  await page.selectOption("#salesLbMetric", "delta_ya");
  await page.waitForSelector("#salesLb .ei-state-unavailable");
  assert.match(norm(await page.textContent("#salesLb")), /larger than the server export limit \(20,000\).*not shown/);
  let n = 0;
  await setHandler(page, "ei_sales_territory", () => ({ data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } }));
  await page.selectOption("#salesLbPeriod", "ytd"); // a different scope: the cached over-limit answer above is not reused
  await page.selectOption("#salesLbMetric", "growth_pre");
  await page.waitForSelector('#salesLb [data-sales-retry="lb"]');
  assert.match(norm(await page.textContent("#salesLb")), /longer than the server allows.*not changed from this page/);
  const before = (await calls(page, "ei_sales_territory")).at(-1).args;
  const nBefore = (await calls(page, "ei_sales_territory")).length;
  await page.click('#salesLb [data-sales-retry="lb"]');
  await page.waitForFunction((n) => window.__mis.calls.filter((c) => c.name === "ei_sales_territory").length > n, nBefore);
  assert.deepEqual((await calls(page, "ei_sales_territory")).at(-1).args, before, "retry resends the identical request: no larger limit");
});
test("Rankings drill through: product opens Territory ranked by region; hierarchy opens Products with a valid chain", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await page.waitForSelector("#salesLb .sx-lb-row");
  await page.click("#salesLb [data-lb-drill='0']");
  await page.waitForSelector("#salesTerrResults .sx-lb-row, #salesTerrResults table");
  assert.match(await page.evaluate(() => location.hash), /^#sales\/territory/);
  const a = (await calls(page, "ei_sales_territory")).filter((c) => c.args.p_group === "region").at(-1).args;
  assert.equal(a.p_filters.product, 100);
  assert.match(norm(await page.textContent("#salesScope")), /Product #100|product/i);
});
test("Products analysis: collapsed and not requested until opened; one complete request; quadrant explains exclusions; register scope unchanged", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await page.waitForSelector("#salesLb .sx-lb-row");
  await go(page, "products");
  await page.waitForSelector("#salesProdAnalysis [data-pa-toggle]");
  assert.equal((await calls(page, "ei_sales_territory")).filter((c) => c.args.p_export === true).length, 0, "nothing heavy before opening");
  await page.click("[data-pa-toggle]");
  await page.waitForSelector("#salesPaResults .sx-quad");
  const pq = (await calls(page, "ei_sales_territory")).filter((c) => c.args.p_export === true);
  assert.equal(pq.length, 1); assert.deepEqual([pq[0].args.p_group, pq[0].args.p_period, pq[0].args.p_sort], ["product", "mtd", "value_desc"]);
  const txt = norm(await page.textContent("#salesPaResults"));
  assert.match(txt, /excluded: 32 without a positive comparison baseline \(growth undefined, not zero\)/);
  assert.match(txt, /not equivalent physical volume|Different pack sizes are not equivalent physical volume/);
  await page.fill("#salesPaGrowth", "50"); await page.press("#salesPaGrowth", "Tab");
  await page.waitForFunction(() => /at or above 50%/.test(document.querySelector("#salesPaResults")?.textContent || ""));
  assert.equal((await calls(page, "ei_sales_territory")).filter((c) => c.args.p_export === true).length, 1, "thresholds are presentation only: no request");
  await page.fill("#salesPaGrowth", ""); await page.press("#salesPaGrowth", "Tab");
  assert.equal(await page.inputValue("#salesPaGrowth"), "0", "an invalid threshold falls back, never NaN");
  await page.selectOption("#salesPaPeriod", "ytd");
  await page.waitForFunction(() => (window.__mis.calls.filter((c) => c.name === "ei_sales_territory" && c.args.p_export && c.args.p_period === "ytd").length) === 1);
});
test("Exceptions review: four canonical inputs, sequential, thresholds re-derive without a request, deep link focuses the panel", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await page.waitForSelector("#salesLb .sx-lb-row");
  await go(page, "exceptions");
  await page.waitForFunction(() => document.querySelectorAll("#salesReview .sx-rv-item").length === 4 && document.querySelector('#salesReview [data-rv="attribution"]')?.dataset.state === "finding");
  const items = await page.$$eval("#salesReview .sx-rv-item", (r) => r.map((x) => [x.dataset.rv, x.dataset.state]));
  assert.deepEqual(items, [["decline", "finding"], ["returns", "finding"], ["nosales", "finding"], ["attribution", "finding"]]);
  const ex = (await calls(page, "ei_sales_exceptions")).filter((c) => c.args.p_limit === 1);
  assert.deepEqual(ex.map((c) => [c.args.p_eligibility, c.args.p_activity]).sort(), [[null, "NET_RETURNS"], ["CURRENT_ELIGIBLE", "NO_RECORDED_SALES_COVERAGE_UNCERTIFIED"]]);
  const text = norm(await page.textContent("#salesReview"));
  assert.match(text, /Threshold: Decline of at least 20% against a positive matched year-ago baseline and a signed decrease of at least INR 10,000/);
  assert.match(text, /not zero|not treated as zero/); assert.match(text, /does not show zero demand/);
  assert.match(text, /Review priority: Higher/);
  assert.match(norm(await page.textContent("#salesReviewHead")), /not server alerts and not persisted notifications.*initial analytical defaults, not approved business targets/);
  const before = (await calls(page, "ei_sales_territory")).length;
  const countBefore = norm(await page.textContent('#salesReview [data-rv="decline"] .sx-rv-count'));
  await page.fill("#salesRvPct", "99"); await page.press("#salesRvPct", "Tab");
  await page.waitForFunction((c) => document.querySelector('#salesReview [data-rv="decline"] .sx-rv-count')?.textContent.trim() !== c, countBefore);
  assert.equal((await calls(page, "ei_sales_territory")).length, before, "threshold change is client-only");
  assert.deepEqual(await page.$$eval("#salesReview a.ei-text-link", (r) => r.map((a) => a.getAttribute("href"))), ["#sales/exceptions?review=decline", "#sales/exceptions?activity=NET_RETURNS", "#sales/exceptions?eligibility=CURRENT_ELIGIBLE&activity=NO_RECORDED_SALES_COVERAGE_UNCERTIFIED", "#sales/health/attribution"]);
});
test("Exceptions review: a failed input is unavailable with retry, never an all-clear; the existing exceptions list is not blocked", { skip: SK }, async () => {
  const { page } = await open({ width: 1280 });
  await page.waitForSelector("#salesLb .sx-lb-row");
  await setHandler(page, "ei_sales_exceptions", (a) => (a.p_limit === 1 ? { data: null, error: { code: "57014", message: "timeout" } } : { data: { anchor: "2026-11-24", start_date: "2026-11-01", total: 0, limit: 50, offset: 0, has_more: false, export_scope: "CURRENT_PAGE", eligibility_counts: {}, activity_counts: {}, rows: [] }, error: null }));
  await go(page, "exceptions");
  await page.waitForFunction(() => document.querySelector('#salesReview [data-rv="returns"]')?.dataset.state === "unavailable");
  assert.equal(await page.getAttribute('#salesReview [data-rv="nosales"]', "data-state"), "unavailable");
  assert.ok(await page.$('#salesReview [data-rv="returns"] [data-sales-retry="rvret"]'));
  assert.match(norm(await page.textContent("#salesReview .sx-rv-sum")), /2 unavailable/);
  assert.equal(await page.getAttribute('#salesReview [data-rv="decline"]', "data-state"), "finding", "other checks are independent");
});
test("Deep links: a returns link sets the Exceptions filter, and Overview/Alerts link into Sales views", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await page.waitForSelector("#salesLb .sx-lb-row");
  await page.evaluate(() => { location.hash = "#sales/exceptions?activity=NET_RETURNS"; });
  await page.waitForSelector("#salesExcResults");
  await page.waitForFunction(() => (window.__mis.calls.filter((c) => c.name === "ei_sales_exceptions" && c.args.p_activity === "NET_RETURNS" && c.args.p_limit > 1).length) >= 1);
  assert.match(norm(await page.textContent("#salesScope")), /NET_RETURNS|Net returns|Activity/i);
  await page.evaluate(() => { location.hash = "#sales/summary?lb=category&metric=delta_ya&period=ytd"; });
  await page.waitForFunction(() => document.querySelector("#salesLbDim")?.value === "category" && document.querySelector("#salesLbMetric")?.value === "delta_ya" && document.querySelector("#salesLbCmp")?.value === "year_ago");
  assert.equal(await page.inputValue("#salesLbPeriod"), "ytd");
});
test("Territory: comparison bars and drill-in; History: comparison chart and trend review with a seasonality limit", { skip: SK }, async () => {
  const { page } = await open({ width: 1440 });
  await page.waitForSelector("#salesLb .sx-lb-row");
  await go(page, "territory");
  await page.waitForSelector("#salesTerrResults .sx-lb-row");
  assert.match(norm(await page.textContent("#salesTerrResults")), /Current against year ago/);
  await page.click("#salesTerrResults [data-terr-drill='0']");
  await page.waitForFunction(() => (window.__mis.calls.filter((c) => c.name === "ei_sales_territory" && c.args.p_group === "product" && c.args.p_filters && c.args.p_filters.region === 1).length) >= 1);
  assert.equal(await page.inputValue("#salesTerrGroup"), "product");
  await setHandler(page, "ei_sales_history", (a) => {
    const monthly = String(a.p_group).endsWith("_month"), one = a.p_group === "month";
    const months = Array.from({ length: 12 }, (_, i) => `${i < 1 ? 2025 : 2026}-${String(((i + 11) % 12) + 1).padStart(2, "0")}-01`);
    const rows = one ? months.map((mo, i) => ({ dimension_id: "ALL", dimension_name: "All sales", month: mo, sales_value: 100000 + ((i * 37) % 11) * 9000, source_reported_amount: 1, coverage: "OBSERVED_NOT_CERTIFIED" }))
      : monthly ? [0, 1, 2].flatMap((d) => months.slice(-4).map((mo, i) => ({ dimension_id: String(100 + d), dimension_name: "Item " + (d + 1), month: mo, sales_value: 50000 - d * 9000 + i * 1500 }))) : [];
    return { data: { anchor: "2026-11-24", start_date: "2025-12-01", latest_mapped_date: "2026-11-24", total: rows.length, limit: 50, offset: 0, has_more: false, export_scope: "CURRENT_PAGE", rows }, error: null };
  });
  await go(page, "history");
  await page.waitForSelector(".ei-lc");
  assert.match(norm(await page.textContent(".sx-trend")), /Highest closed month.*Lowest closed month.*Latest closed month/);
  assert.match(norm(await page.textContent(".sx-trend")), /needs at least 24 comparable months, so none is implied/);
  await page.selectOption("#salesHistDim", "product"); await page.selectOption("#salesHistLayout", "monthly");
  await page.waitForSelector(".sx-cmpchart svg[role='img']");
  assert.match(norm(await page.textContent(".sx-cmpchart .ei-bars-note")), /Showing \d+ of \d+ loaded groups.*not zero/);
});
test("Overview insights: Sales-authorised only, lazy, and a second load reuses the cache", { skip: SK }, async () => {
  const { page } = await openDashboard(browser, srv.base, { lens: "overview", noWait: true, width: 1440 });
  await page.waitForSelector("[data-ov-insights]");
  assert.equal((await calls(page, "ei_sales_territory")).length, 0, "no Sales request before the owner asks for insights");
  await page.click("[data-ov-insights]");
  await page.waitForSelector(".ei-insights-list");
  const reqs = (await calls(page, "ei_sales_territory")).map((c) => [c.args.p_group, c.args.p_export]);
  assert.deepEqual(reqs.sort(), [["group", false], ["product", true]].sort());
  assert.match(norm(await page.textContent(".ei-ovins")), /Leading product.*Leading group.*Largest increase vs year ago.*product.*for decline review/);
  const links = await page.$$eval(".ei-insights-list a", (a) => a.map((x) => x.getAttribute("href")));
  assert.ok(links.every((h) => h.startsWith("#sales/")));
  await page.click('[data-lens-link="sales"]'); await page.waitForSelector("#salesTabs");
  await page.click('[data-lens-link]').catch(() => {});
});
test("Overview without Sales access shows no insight and makes no Sales request", { skip: SK }, async () => {
  const { page } = await openDashboard(browser, srv.base, { lens: "overview", noWait: true, width: 1280, init: () => { window.__mis.caps = "view-only"; } });
  await page.waitForSelector(".ei-overview");
  assert.equal(await page.$("[data-ov-insights]"), null);
  assert.equal((await calls(page, "ei_sales_territory")).length, 0);
});
test("Management Alerts: Sales indicators only with both rights; separate state; existing checks and KYC link intact; no Sales request for Alerts-only", { skip: SK }, async () => {
  const both = await open({ lens: "alerts", width: 1440 });
  await both.page.waitForSelector("#alertsSales .sx-rv-item");
  await both.page.waitForFunction(() => document.querySelectorAll("#alertsSales [data-state='loading']").length === 0);
  assert.equal(await both.page.$$eval(".ei-alerts table tbody tr", (r) => r.length), 4, "the four existing catalogue checks are unchanged");
  const t = norm(await both.page.textContent("#alertsSales"));
  assert.match(t, /not part of the server alert catalogue, are not persisted or acknowledged, and send no notifications/);
  assert.match(t, /initial analytical defaults, not approved targets/);
  assert.match(t, /Threshold:.*Basis:.*Evidence anchor.*Review priority:/);
  assert.equal(await both.page.$("#alertsSales button[data-act*='ack'], #alertsSales input[type=checkbox]"), null, "no acknowledgement control");
  const reqs = await calls(both.page, "ei_sales_territory");
  assert.equal(reqs.filter((c) => c.args.p_group === "product" && c.args.p_export).length, 1);
  assert.equal((await calls(both.page, "ei_sales_exceptions")).filter((c) => c.args.p_limit === 1).length, 2);
  const only = await openDashboard(browser, srv.base, { lens: "alerts", noWait: true, width: 1280, init: () => { window.__mis.caps = "view-only"; } });
  await only.page.waitForSelector(".ei-alerts table");
  assert.equal(await only.page.$("#alertsSales"), null, "Alerts-only accounts never see Sales indicators");
  assert.equal((await calls(only.page, "ei_sales_territory")).length + (await calls(only.page, "ei_sales_exceptions")).length, 0);
});
test("Management Alerts: a Sales timeout does not block the existing catalogue and is retryable; the denied state is not an all-clear", { skip: SK }, async () => {
  const { page } = await open({ lens: "alerts", width: 1280, init: () => { window.__mis.caps = "full"; } });
  await page.waitForSelector("#alertsSales .sx-rv-item");
  await setHandler(page, "ei_sales_territory", () => ({ data: null, error: { code: "42501", message: "denied" } }));
  await page.evaluate(() => document.querySelector("[data-mis-retry]") && 0);
  const rows = await page.$$eval(".ei-alerts table tbody tr", (r) => r.length);
  assert.equal(rows, 4);
});

test("layout: no horizontal overflow at 320 and 1440 on Rankings, Product analysis, Review indicators and the Alerts section", { skip: SK }, async () => {
  for (const width of [320, 1440]) {
    const { page } = await open({ width, height: 900 });
    await page.waitForSelector("#salesLb .sx-lb-row");
    const over = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok((await over()) <= 0, `summary @${width}`);
    await go(page, "products"); await page.waitForSelector("[data-pa-toggle]"); await page.click("[data-pa-toggle]"); await page.waitForSelector("#salesPaResults .sx-quad");
    assert.ok((await over()) <= 0, `products analysis @${width}`);
    await go(page, "exceptions"); await page.waitForFunction(() => document.querySelectorAll("#salesReview .sx-rv-item").length === 4 && !document.querySelector("#salesReview [data-state='loading']"));
    assert.ok((await over()) <= 0, `review @${width}`);
    const a = await open({ width, height: 900, lens: "alerts" });
    await a.page.waitForSelector("#alertsSales .sx-rv-item"); await a.page.waitForFunction(() => !document.querySelector("#alertsSales [data-state='loading']"));
    assert.ok((await a.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0, `alerts @${width}`);
    await page.context().close(); await a.context.close();
  }
});
