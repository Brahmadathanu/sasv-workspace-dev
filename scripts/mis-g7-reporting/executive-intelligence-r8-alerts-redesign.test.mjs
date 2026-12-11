// Executive Intelligence R8: canonical Management Alerts client integration (live contract of 11 Dec 2026). Pure model tests always run; the
// browser tests run against the SYNTHETIC canonical fixture (scripts/mis-c1/ei-production-fixture.mjs, 33 assessments). Client behaviour only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { alertsViewModel } from "../../public/shared/js/executive-intelligence-model.js";
import { alertDrill } from "../../public/shared/js/ei-production-model.js";
import { ALERT_KINDS, STATUS_TEXT, alertKindOf, alertFigure, alertsPresentation, alertCounts, alertPeriods, applyPeriod, filterAlerts, topAttention, compareByRank } from "../../public/shared/js/ei-alerts-model.js";
import { launchBrowser, openDashboard, startServer, calls, setHandler } from "../mis-c1/mis-harness.mjs";
import { productionFixture } from "../mis-c1/ei-production-fixture.mjs";

const U = (s, p) => ({ singular: s, plural: p });
const PUB = { state: "PUBLISHED", scheduled_for: null, last_attempt_at: null, last_attempt_status: "SUCCEEDED", computed_at: "2026-12-11T09:00:00Z", published_at: "2026-12-11T09:00:01Z", valid_until: "2026-12-11T13:00:00Z" };
const crow = (key, findings, extra = {}) => ({ key, label: `Label ${key}`, title: `Title ${key}`, kind: "BUSINESS", area: "SALES", rank: 100, unit: U("thing", "things"), findings, state: findings === null ? "UNAVAILABLE" : findings > 0 ? "REVIEW" : "CLEAR", severity: "REVIEW_ONLY", evidence_date: "2026-12-10", assessment_refresh: PUB, ...extra });
const present = (rows, drill) => alertsPresentation(alertsViewModel({ status: "ok", data: { catalogue: "C", coverage: "PARTIAL_CATALOGUE", rows } }), drill);

// ------------------------------------------------------------------------------------------------ pure model
test("the canonical row is carried through unchanged: title, kind, area, rank, unit, wording, scope, comparison, exposure, denominator, entities, condition, deep link, publication", () => {
  const vm = alertsViewModel({ status: "ok", data: { served_at: "2026-12-11T10:00:00Z", generated_at: "2026-12-11T09:45:00Z", rows: [crow("sales.product_decline.mtd", 7, {
    summary: "S", implication: "I", next_step: "N", findings_note: "F", condition: "ADVERSE", denominator: 64, exposure_amount: 12.5, exposure_basis: { currency: "INR", basis: "B" },
    scope: { period: "MTD" }, comparison: { current_value: 10, previous_value: 20, absolute_change: -10, percentage_change: -50, threshold_percentage: 10, threshold_absolute: 5, currency: "INR" },
    affected_entities: Array.from({ length: 9 }, (_, i) => ({ entity_id: i })), deep_link: { lens: "sales", panel: "exceptions" } })] } });
  const it = vm.items[0];
  assert.equal(it.title, "Title sales.product_decline.mtd"); assert.equal(it.kind, "BUSINESS"); assert.equal(it.area, "SALES"); assert.equal(it.rank, 100);
  assert.deepEqual(it.unit, { singular: "thing", plural: "things" }); assert.equal(it.summary, "S"); assert.equal(it.nextStep, "N"); assert.equal(it.findingsNote, "F");
  assert.equal(it.denominator, 64); assert.equal(it.exposureAmount, 12.5); assert.equal(it.comparison.absolute_change, -10); assert.equal(it.comparison.currency, "INR");
  assert.equal(it.entities.length, 5, "at most five examples are carried, never implying the whole population");
  assert.equal(it.delivery, "PUBLISHED"); assert.equal(it.refresh.validUntil, "2026-12-11T13:00:00Z");
  assert.equal(vm.servedAt, "2026-12-11T10:00:00Z"); assert.equal(vm.generatedAt, "2026-12-11T09:45:00Z");
});

test("kind comes from the server (BUSINESS / DATA_INTEGRITY); a kind the client has never seen gets its own neutral partition, never one of the two", () => {
  assert.equal(alertKindOf("BUSINESS"), "business"); assert.equal(alertKindOf("DATA_INTEGRITY"), "integrity"); assert.equal(alertKindOf("FUTURE"), "other"); assert.equal(alertKindOf(""), "other");
  const p = present([crow("a.one", 1, { kind: "DATA_INTEGRITY" }), crow("b.two", 1), crow("c.three", 1, { kind: "FUTURE", area: "WAREHOUSE" })]);
  const by = Object.fromEntries(p.items.map((x) => [x.key, x]));
  assert.equal(by["a.one"].kind, "integrity"); assert.equal(by["b.two"].kind, "business"); assert.equal(by["c.three"].kind, "other");
  assert.equal(by["c.three"].areaLabel, "Warehouse", "an unknown area code is humanised, not hidden");
  assert.deepEqual(ALERT_KINDS.map((k) => k[0]), ["business", "integrity"]);
});

test("ordering is the server rank; a missing rank sorts last; nothing is ordered by raw counts or values", () => {
  const p = present([crow("z.last", 9, { rank: null }), crow("m.mid", 1000000, { rank: 30 }), crow("a.first", 1, { rank: 10 }), crow("b.tie", 5, { rank: 30 })]);
  assert.deepEqual(p.items.map((x) => x.key), ["a.first", "b.tie", "m.mid", "z.last"], "rank, then key for ties; the million-finding row does not jump the queue");
  assert.deepEqual(topAttention(p.items, 2).map((x) => x.key), ["a.first", "b.tie"]);
  assert.ok(compareByRank({ rank: 1, key: "b" }, { rank: 1, key: "a" }) > 0);
});

test("units come from the server; a missing unit is the neutral word findings; a null count is never a number and an unavailable row never shows one", () => {
  assert.equal(alertFigure({ findings: 82, state: "REVIEW", unit: U("WIP batch", "WIP batches") }).text, "82 WIP batches");
  assert.equal(alertFigure({ findings: 1, state: "REVIEW", unit: U("SKU and godown pair", "SKU and godown pairs") }).text, "1 SKU and godown pair");
  assert.equal(alertFigure({ findings: 0, state: "CLEAR", unit: U("bill", "bills") }).text, "0 bills", "zero is a real zero");
  assert.equal(alertFigure({ findings: 5, state: "REVIEW", unit: null }).text, "5 findings");
  assert.equal(alertFigure({ findings: 1234567, state: "REVIEW", unit: U("bill", "bills") }).text, "12,34,567 bills", "Indian grouping");
  assert.deepEqual(alertFigure({ findings: null, state: "UNAVAILABLE", unit: U("bill", "bills") }), { text: "Not available", n: null, unit: "" });
  assert.equal(alertFigure({ findings: 3, state: "UNAVAILABLE", unit: U("bill", "bills") }).n, null, "an unavailable row shows no count whatever it carries");
});

test("two independent status concepts: business state and publication; all four delivery states and a published source-unavailable row read honestly", () => {
  const st = (e) => present([crow("x.y", e.findings === undefined ? 3 : e.findings, e)]).items[0];
  assert.equal(st({}).status, "attention"); assert.equal(st({ findings: 0 }).status, "clear");
  assert.equal(st({ findings: null }).status, "source", "PUBLISHED + UNAVAILABLE = source evidence insufficient");
  assert.equal(st({ findings: null, assessment_refresh: { ...PUB, state: "MISSING" } }).status, "awaiting");
  assert.equal(st({ findings: null, assessment_refresh: { ...PUB, state: "STALE" } }).status, "stale");
  assert.equal(st({ findings: null, assessment_refresh: { ...PUB, state: "REFRESH_FAILED" } }).status, "failed");
  assert.equal(st({ findings: null, assessment_refresh: { ...PUB, state: "SOMETHING_NEW" } }).status, "source", "an unknown delivery state is never read as a finding or as clear");
  const m = st({ findings: null, assessment_refresh: { ...PUB, state: "STALE" } });
  assert.equal(m.state, "UNAVAILABLE"); assert.equal(m.delivery, "STALE", "neither source value is changed or merged");
  const slipped = st({ findings: 4, assessment_refresh: { ...PUB, state: "STALE" } });
  assert.equal(slipped.status, "stale"); assert.equal(slipped.figure.n, null, "withheld rows never show findings even if one slipped through");
  for (const k of ["attention", "opportunity", "clear", "source", "awaiting", "stale", "failed"]) assert.ok(STATUS_TEXT[k].label && STATUS_TEXT[k].note, k);
  assert.doesNotMatch(JSON.stringify(STATUS_TEXT), /\b(urgent|critical|severity)\b/i, "no invented severity");
});

test("an opportunity is a positive item for review, not a problem, and is counted apart from attention", () => {
  const p = present([crow("g.up", 4, { condition: "OPPORTUNITY" }), crow("d.down", 2, { condition: "ADVERSE" })]);
  assert.equal(p.items.find((x) => x.key === "g.up").status, "opportunity");
  assert.deepEqual([p.summary.attention, p.summary.opportunity], [1, 1]);
  assert.equal(present([crow("g.up", 0, { condition: "OPPORTUNITY" })]).items[0].status, "clear", "an opportunity with no findings is simply clear");
});

test("a legacy row (the original ten-check fields only) still renders: neutral kind and area, findings unit, state-based reading, no publication block invented", () => {
  const p = present([{ key: "fg.missing_log", label: "FG transfer groups missing production log", evidence_date: "2026-12-08", findings: 3, state: "REVIEW", severity: "REVIEW_ONLY" }]);
  const it = p.items[0];
  assert.equal(it.kind, "other"); assert.equal(it.areaLabel, "Other checks"); assert.equal(it.figure.text, "3 findings"); assert.equal(it.delivery, null); assert.equal(it.status, "attention");
  assert.equal(it.title, "FG transfer groups missing production log");
});

test("comparison periods: a family is grouped by the server period (also on an unpublished row) so twelve rows read as six; other rows are untouched", () => {
  const mk = (k, per, rank, extra) => crow(k, 1, { rank, scope: per ? { period: per } : null, ...extra });
  const items = present([mk("sales.a.mtd", "MTD", 201), mk("sales.a.fytd", "FYTD", 211), mk("sales.b.fytd", "FYTD", 212, { findings: null, state: "UNAVAILABLE", assessment_refresh: { ...PUB, state: "MISSING" } }), mk("sales.b.mtd", "MTD", 202), crow("fin.x", 1, { rank: 250 })]).items;
  assert.deepEqual(alertPeriods(items), ["MTD", "FYTD"]);
  assert.deepEqual(applyPeriod(items, "MTD").map((x) => x.key).sort(), ["fin.x", "sales.a.mtd", "sales.b.mtd"]);
  assert.deepEqual(applyPeriod(items, "FYTD").map((x) => x.key).sort(), ["fin.x", "sales.a.fytd", "sales.b.fytd"], "an unpublished FYTD row follows its period");
  assert.equal(applyPeriod(items, "bogus").length, 3, "an unknown period falls back to the first");
  assert.deepEqual(alertPeriods(present([crow("a", 1), crow("b", 1)]).items), [], "no period family, no period control");
});

test("counts are of assessments and are never added across kinds into a score; filters keep totals consistent", () => {
  const p = present([crow("a", 1), crow("b", 0), crow("c", null), crow("d", 2, { kind: "DATA_INTEGRITY" }), crow("e", 3, { condition: "OPPORTUNITY" })]);
  assert.equal(p.summary.total, 5); assert.equal(p.summary.attention, 2); assert.equal(p.summary.opportunity, 1); assert.equal(p.summary.clear, 1); assert.equal(p.summary.unavailable, 1);
  assert.equal(p.summary.attention + p.summary.opportunity + p.summary.clear + p.summary.unavailable, p.summary.total);
  assert.equal(p.summary.byKind.business.total, 4); assert.equal(p.summary.byKind.integrity.total, 1);
  assert.ok(!("score" in p.summary) && !("health" in p.summary), "no organisation-wide score");
  assert.equal(filterAlerts(p.items, { statuses: ["unavailable"] }).length, 1);
  assert.equal(filterAlerts(p.items, { reasons: ["source"] }).length, 1);
  assert.equal(filterAlerts(p.items, { areas: ["nonexistent"] }).length, 0);
  assert.equal(alertCounts(p.items).total, 5);
});

test("drills follow the server deep link through the permission-checked map: attribution, missing measures, returns, KYC authorisation; none is invented", () => {
  const all = { canLens: () => true, canKyc: () => true };
  assert.equal(alertDrill({ lens: "sales", panel: "exceptions", activity: "NET_RETURNS" }, all).hash, "#sales/exceptions?activity=NET_RETURNS");
  assert.equal(alertDrill({ lens: "sales", panel: "exceptions", activity: "MISSING_MEASURES" }, all).hash, "#sales/exceptions?activity=MISSING_MEASURES");
  assert.equal(alertDrill({ lens: "sales", panel: "exceptions", filters: { review: "attribution" } }, all).hash, "#sales/exceptions?review=attribution");
  assert.equal(alertDrill({ lens: "sales", panel: "exceptions", activity: "SOMETHING_ELSE" }, all), null, "an unknown Sales filter gets no action");
  assert.equal(alertDrill({ lens: "finance", panel: "debtor-kyc", partition: "unclassified" }, all).kind, "kyc");
  assert.equal(alertDrill({ lens: "finance", panel: "debtor-kyc", partition: "unclassified" }, { canLens: () => true, canKyc: () => false }), null, "KYC needs its own entitlement");
  assert.equal(alertDrill({ lens: "production", panel: "pipeline" }, { canLens: () => false }), null, "the destination lens must be permitted");
  assert.equal(alertDrill(null, all), null, "no deep link (the FG reconciliation checks), no action");
  assert.equal(alertDrill({ lens: "warehouse", panel: "x" }, all), null);
});

test("the client-owned classification, wording, area, severity, unit and Sales-prompt tables are retired", () => {
  const src = fs.readFileSync(new URL("../../public/shared/js/ei-alerts-model.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /ALERT_COPY|BUSINESS_KEYS|alertKind\b|AREA_BY_PREFIX|alertAreaOf|alertSeverity/, "no key table, prefix inference or invented severity");
  assert.doesNotMatch(src, /acknowledg|dismiss|snooze|suppress|mark(ed)? (as )?resolved|assign to/i, "review-only governance");
  const js = fs.readFileSync(new URL("../../public/shared/js/executive-mis-dashboard.js", import.meta.url), "utf8");
  assert.doesNotMatch(js, /ALERTS_SALES|loadAlertsSales|alSalesRow|alertAreaSummary|ALERT_COPY/);
  assert.match(js, /AL_MEMO\.src === ALERTS/, "the presentation is memoised per response, so a new session response is never mixed with an old one");
  assert.match(js, /ALERTS = \{ status: "idle", data: null, message: "", asOf: null \}; ALERTS_INFLIGHT = null;/, "alert rows are dropped when a lens right is lost (session isolation)");
});

// ------------------------------------------------------------------------------------------------ browser
const skip = process.env.MIS_C1_SKIP_BROWSER === "1";
const chromium = skip ? null : launchBrowser();
const srv = chromium ? await startServer() : null;
const browser = chromium ? await chromium.launch() : null;
const SK = skip || !browser ? "browser unavailable" : false;
test.after(async () => { await browser?.close(); srv?.server.close(); });
const open = (hash, { fx = {}, ...o } = {}) => openDashboard(browser, srv.base, { width: 1280, height: 900, lens: hash, noWait: true, init: `(${productionFixture})("editor", ${JSON.stringify(fx)});`, ...o });
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const norm = (s) => String(s).replace(/\s+/g, " ").trim();
const rows = (page) => page.$$eval(".ei-alerts tr[data-alert]", (c) => c.map((x) => ({ key: x.dataset.alert, title: x.querySelector(".al-title").textContent.trim(), state: x.dataset.state, status: x.dataset.status, delivery: x.dataset.delivery, area: x.cells[1].textContent.trim(), figure: x.querySelector(".al-figure").textContent.replace(/\s+/g, " ").trim(), badge: x.querySelector(".ei-badge").textContent.trim() })));
const goTab = async (page, id) => { await page.click(`[data-al-tab="${id}"]`); await page.waitForSelector(`#alTab-${id}[aria-selected="true"]`); };
const ready = (page) => page.waitForSelector(".ei-alerts .al-kpis");
const kpis = (page) => page.$$eval(".al-kpis .sd-stat", (e) => e.map((x) => [x.querySelector(".sd-stat-l span").textContent.trim(), x.querySelector(".sd-stat-v").textContent.trim()]));

test("full eligibility: 33 assessments, 20 Business and 13 Data integrity from the server kind; one canonical read", { skip: SK }, async () => {
  const { page, context } = await open("alerts", { width: 1440 });
  await ready(page);
  assert.deepEqual(await page.$$eval(".al-tabs [role=tab]", (b) => b.map((x) => x.innerText.trim())), ["Business alerts", "Data integrity"]);
  assert.deepEqual(await kpis(page), [["Need attention", "14"], ["Opportunities", "2"], ["Unavailable", "1"], ["No findings", "3"]]);
  assert.match(norm(await page.textContent(".al-kpis")), /of 20 assessments/);
  const biz = await rows(page);
  assert.equal(biz.length, 14, "twelve Sales comparison assessments read as six for the chosen period, plus the other business rows");
  await goTab(page, "integrity"); await ready(page);
  assert.deepEqual(await kpis(page), [["Need review", "9"], ["Unavailable", "1"], ["No findings", "3"], ["Areas to review", "5"]]);
  assert.equal((await rows(page)).length, 13); assert.match(norm(await page.textContent(".al-kpis")), /of 13 assessments/);
  assert.equal((await calls(page, "ei_management_alerts")).length, 1);
  assert.equal((await calls(page, "ei_management_alerts"))[0].args, null, "no arguments");
  await context.close();
});

test("the register shows server titles, units and rank order; no technical identifier, invented severity or heterogeneous total", { skip: SK }, async () => {
  const { page, context } = await open("alerts", { width: 1440 });
  await ready(page);
  const biz = await rows(page);
  assert.deepEqual(biz.slice(0, 3).map((x) => x.key), ["production.overdue_wip", "sales.net_returns", "sales.overall_decline.mtd"], "server rank order");
  const by = Object.fromEntries(biz.map((x) => [x.key, x]));
  assert.equal(by["production.overdue_wip"].figure, "82 WIP batches"); assert.equal(by["finance.aged_90"].figure, "2,377 bills");
  assert.equal(by["sales.overall_decline.mtd"].title, "Overall sales decline · MTD"); assert.equal(by["fg.zero_demand_stock"].figure, "Not available", "null is never a zero");
  assert.equal(by["fg.low_demand_cover"].figure, "230 of 1,197 SKU and godown pairs");
  assert.equal(by["sales.product_growth.mtd"].badge, "Opportunity");
  assert.equal(by["fg.zero_demand_stock"].badge, "Evidence insufficient");
  const t = norm(await page.evaluate(() => document.querySelector(".ei-alerts").innerText));
  assert.doesNotMatch(t, /\b(inventory|production|fg|finance|sales)\.[a-z_.]+\b|REVIEW_ONLY|OBSERVED_PRODUCTION_RECORDS|PARTIAL_CATALOGUE|ADVERSE|OPPORTUNITY\b/);
  assert.equal(await page.$$eval("[class*='al-pill-sev'], .al-sev-critical, .al-sev-high", (e) => e.length), 0);
  assert.equal(await page.$$eval(".ei-alerts .al-table button, .ei-alerts .al-table a", (e) => e.length), 0, "no action buttons in the table");
  assert.doesNotMatch(norm(await page.textContent(`tr[data-alert="finance.aged_90"]`)), /₹/, "the row carries no second line; money lives in the dialog");
  await context.close();
});

test("Sales MTD and FYTD are chosen by period, not twelve repeated cards; the other period's attention count stays visible; the choice survives filtering", { skip: SK }, async () => {
  const { page, context } = await open("alerts", { width: 1440 });
  await ready(page);
  assert.deepEqual(await page.$$eval("#alPeriod option", (o) => o.map((x) => x.textContent.trim())), ["Month to date", "Financial year to date"]);
  assert.equal(await page.$$eval('tr[data-alert$=".fytd"]', (e) => e.length), 0);
  assert.equal(await page.$$eval('tr[data-alert$=".mtd"]', (e) => e.length), 6);
  await page.selectOption("#alPeriod", "FYTD");
  await page.waitForSelector('tr[data-alert$=".fytd"]');
  assert.equal(await page.$$eval('tr[data-alert$=".mtd"]', (e) => e.length), 0);
  assert.equal(await page.$$eval('tr[data-alert$=".fytd"]', (e) => e.length), 6);
  assert.equal(await page.inputValue("#alPeriod"), "FYTD");
  await page.click("#alFilterToggle"); await page.check('[data-al-fa="sales"]');
  assert.equal(await page.$$eval('tr[data-alert$=".fytd"]', (e) => e.length), 6, "still the FYTD period");
  await context.close();
});

test("detail dialog: server wording, comparison with thresholds, bounded examples, Indian currency, overlap guidance, evidence disclosure and the permitted action", { skip: SK }, async () => {
  const { page, context } = await open("alerts", { width: 1440 });
  await ready(page);
  await page.click('tr[data-alert="sales.product_decline.mtd"]'); await page.waitForSelector("[data-alert-detail]");
  const d = norm(await page.innerText("[data-alert-detail]"));
  assert.match(d, /7 of 64 products assessed/); assert.match(d, /Same period last year.*₹29,00,000\.00/); assert.match(d, /Flagged when.*10% or more and ₹50,000\.00 or more/);
  assert.match(d, /Selected affected entities \(up to five; not the complete list\)/); assert.equal(await page.$$eval("[data-alert-detail] .sx-rv-list li", (e) => e.length), 5);
  assert.match(d, /Monetary effects overlap across entity levels and periods/);
  await page.click("[data-alert-detail] details.al-evid summary");
  assert.match(norm(await page.innerText("[data-alert-detail]")), /Assessment period \(Month to date\).*01 Dec 2026 to 10 Dec 2026.*Compared with.*Computed.*Published.*Valid until/);
  await page.keyboard.press("Escape"); await page.waitForSelector("[data-alert-detail]", { state: "hidden" });
  await page.click('tr[data-alert="finance.aged_90"]'); await page.waitForSelector("[data-alert-detail]");
  const f = norm(await page.innerText("[data-alert-detail]"));
  assert.match(f, /2,377 bills/); assert.match(f, /₹91,96,295\.78/); assert.match(f, /over-180-day bills are part of the over-90-day bills\. Do not add them/);
  assert.equal(await page.$$eval("[data-alert-detail] [data-alert-go]", (e) => e.length), 0, "no deep link, no action");
  await page.keyboard.press("Escape"); await page.waitForSelector("[data-alert-detail]", { state: "hidden" });
  await page.click('tr[data-alert="production.overdue_wip"]'); await page.waitForSelector("[data-alert-detail]");
  await page.click("[data-alert-detail] [data-alert-go]"); await page.waitForFunction(() => location.hash === "#production/pipeline");
  await context.close();
});

test("navigation follows the server deep link: Sales attribution opens the exceptions workspace; KYC needs its entitlement; FG reconciliation has none", { skip: SK }, async () => {
  const { page, context } = await open("alerts", { width: 1440 });
  await ready(page); await goTab(page, "integrity"); await ready(page);
  await page.click('tr[data-alert="sales.attribution_gaps"]'); await page.waitForSelector("[data-alert-detail]");
  assert.match(norm(await page.innerText("[data-alert-detail]")), /Counts distinct status partitions, not customers/);
  await page.click("[data-alert-detail] [data-alert-go]"); await page.waitForFunction(() => location.hash.startsWith("#sales/exceptions"));
  await context.close();
  const k = await open("alerts", { width: 1440 }); await ready(k.page); await goTab(k.page, "integrity"); await ready(k.page);
  await k.page.click('tr[data-alert="finance.debtor_kyc_incomplete"]'); await k.page.waitForSelector("[data-alert-detail]");
  assert.match(norm(await k.page.innerText("[data-alert-detail]")), /328 debtors.*Receivable exposure ₹84,21,000\.50/);
  assert.equal(await k.page.$$eval("[data-alert-detail] [data-alert-go]", (e) => e.length), 1, "KYC action present with the entitlement");
  await k.page.keyboard.press("Escape"); await k.page.waitForSelector("[data-alert-detail]", { state: "hidden" });
  await k.page.click('tr[data-alert="fg.missing_log"]'); await k.page.waitForSelector("[data-alert-detail]");
  assert.equal(await k.page.$$eval("[data-alert-detail] [data-alert-go]", (e) => e.length), 0, "FG reconciliation has no destination and none is invented");
  await k.context.close();
  const n = await open("alerts", { fx: { alerts: "nokycdrill" }, width: 1440 }); await ready(n.page); await goTab(n.page, "integrity"); await ready(n.page);
  await n.page.click('tr[data-alert="finance.debtor_kyc_incomplete"]'); await n.page.waitForSelector("[data-alert-detail]");
  assert.equal(await n.page.$$eval("[data-alert-detail] [data-alert-go]", (e) => e.length), 0);
  await n.context.close();
});

test("permission-filtered responses: only the rows sent are shown; counts follow; nothing is hardcoded to 33", { skip: SK }, async () => {
  const s = await open("alerts", { fx: { alerts: "nosales" }, width: 1440 }); await ready(s.page);
  assert.equal(await s.page.$$eval(".al-period", (e) => e.length), 0, "no Sales rows, no period control");
  assert.equal(await s.page.$$eval('[data-al-fa="sales"]', (e) => e.length), 0, "no Sales area in the filter drawer");
  assert.match(norm(await s.page.textContent(".al-kpis")), /of 7 assessments/);
  await s.context.close();
  const f = await open("alerts", { fx: { alerts: "financeonly" }, width: 1440 }); await ready(f.page);
  assert.deepEqual((await rows(f.page)).map((x) => x.key), ["finance.aged_90", "finance.aged_180", "finance.significant_aged_debtors"]);
  await goTab(f.page, "integrity"); await ready(f.page);
  assert.deepEqual((await rows(f.page)).map((x) => x.key), ["finance.debtor_kyc_incomplete"]);
  await f.context.close();
});

test("all four publication states read distinctly; a withheld row shows no figure and no value, and its evidence date is called previous evidence", { skip: SK }, async () => {
  const { page, context } = await open("alerts", { fx: { alerts: "states" }, width: 1440 });
  await ready(page);
  const by = Object.fromEntries((await rows(page)).map((x) => [x.key, x]));
  assert.equal(by["finance.aged_180"].badge, "Update required"); assert.equal(by["finance.aged_180"].figure, "Not available"); assert.equal(by["finance.aged_180"].delivery, "STALE");
  assert.equal(by["fg.low_demand_cover"].badge, "Update unsuccessful"); assert.equal(by["fg.low_demand_cover"].figure, "Not available");
  assert.equal(by["fg.zero_demand_stock"].badge, "Evidence insufficient"); assert.equal(by["fg.zero_demand_stock"].delivery, "PUBLISHED", "published, yet unavailable for want of evidence");
  await page.selectOption("#alPeriod", "FYTD");
  const fy = (await rows(page)).filter((x) => x.key.endsWith(".fytd"));
  assert.equal(fy.length, 6); assert.ok(fy.every((x) => x.badge === "Awaiting publication" && x.figure === "Not available"));
  await page.selectOption("#alPeriod", "MTD"); await page.click('tr[data-alert="finance.aged_180"]'); await page.waitForSelector("[data-alert-detail]");
  const d = norm(await page.innerText("[data-alert-detail]"));
  assert.doesNotMatch(d, /71,44,103|1,976/, "withheld financial values are never reconstructed");
  assert.match(d, /expired/i);
  await page.click("[data-alert-detail] details.al-evid summary");
  assert.match(norm(await page.innerText("[data-alert-detail]")), /Previous evidence date 08 Dec 2026/);
  await context.close();
});

test("filter drawer: status, why-unavailable and area filters combine, search narrows, the count follows, Escape returns focus, Clear resets", { skip: SK }, async () => {
  const { page, context } = await open("alerts", { fx: { alerts: "states" }, width: 1440 });
  await ready(page);
  await page.click("#alFilterToggle"); await page.waitForSelector("#alFilterFields", { state: "visible" });
  await page.check('[data-al-fs="unavailable"]');
  assert.deepEqual((await rows(page)).map((x) => x.key).sort(), ["fg.low_demand_cover", "fg.zero_demand_stock", "finance.aged_180"]);
  await page.check('[data-al-fr="stale"]');
  assert.deepEqual((await rows(page)).map((x) => x.key), ["finance.aged_180"]);
  assert.equal(await page.getAttribute("#alFilterToggle", "aria-label"), "Filters, 2 active");
  await page.keyboard.press("Escape"); await page.waitForSelector("#alFilterFields", { state: "hidden" });
  assert.equal(await page.evaluate(() => document.activeElement?.id), "alFilterToggle");
  assert.equal(await page.$eval("#alSearch", (i) => !!i.parentElement.querySelector("#alCount.ei-searchcount")), true, "the row count sits inside the search field");
  assert.equal(await page.$eval("#alCount", (e) => e.textContent.trim()), "1 of 14");
  await page.click("#alFilterToggle"); await page.click("#alFilterReset"); await page.click("#alFilterDone"); assert.equal((await rows(page)).length, 14);
  await page.fill("#alSearch", "Long-aged"); assert.deepEqual((await rows(page)).map((x) => x.key), ["finance.aged_90", "finance.aged_180", "finance.significant_aged_debtors"]);
  await page.fill("#alSearch", "zzzz"); assert.match(norm(await page.textContent("#alReg")), /No checks match the selected filters/);
  await context.close();
});

test("business-area buttons are not repeated above the table: the area filter lives in the drawer only; rows are airy and the status is a dot", { skip: SK }, async () => {
  const { page, context } = await open("alerts", { width: 1440 });
  await ready(page);
  assert.equal(await page.$$eval(".al-area, .al-areas, [data-al-area]", (e) => e.length), 0);
  await page.click("#alFilterToggle"); await page.check('[data-al-fa="finance"]');
  assert.deepEqual((await rows(page)).map((x) => x.area), ["Finance", "Finance", "Finance"]);
  await page.keyboard.press("Escape");
  const m = await page.$eval('tr[data-alert="finance.aged_90"]', (tr) => ({ h: tr.getBoundingClientRect().height, band: getComputedStyle(tr.cells[0]).boxShadow, dot: getComputedStyle(tr.querySelector(".al-dot")).borderRadius, dotBg: getComputedStyle(tr.querySelector(".al-dot")).backgroundColor }));
  assert.ok(m.h >= 44, "row height " + m.h); assert.equal(m.band, "none", "no coloured band"); assert.equal(m.dot, "50%"); assert.notEqual(m.dotBg, "rgba(0, 0, 0, 0)");
  await context.close();
});

test("tabs carry the Finished Goods tab-bar tint; the explanatory text sits behind a Basis button; a labelled select chooses the comparison period", { skip: SK }, async () => {
  const { page, context } = await open("alerts", { width: 1440 });
  await ready(page);
  const fg = await open("finished-goods", { width: 1440 });
  await fg.page.waitForSelector(".xs-tabs");
  const bg = (p, sel) => p.$eval(sel, (e) => getComputedStyle(e).backgroundColor);
  assert.equal(await bg(page, ".al-tabs"), await bg(fg.page, ".xs-tabs"), "same tab-bar background as Finished Goods");
  await fg.context.close();
  assert.equal(await page.$$eval(".al-intro, .ei-asof-row, details.ei-basis", (e) => e.length), 0, "no mute paragraphs");
  await page.click("[data-al-basis]"); await page.waitForSelector("#eiRecTitle");
  const d = norm(await page.evaluate(() => document.querySelector("#eiRecTitle").parentElement.parentElement.innerText));
  assert.match(d, /Basis and limits/); assert.match(d, /Review only/); assert.match(d, /partial catalogue/i);
  await page.keyboard.press("Escape");
  assert.match(norm(await page.textContent(".al-evchip")), /Evidence to 11 Dec 2026/);
  assert.equal(await page.$$eval(".al-ctls label.sx-ctl select#alPeriod", (e) => e.length), 1);
  await context.close();
});

test("keyboard: arrow keys move between the tabs; Enter on a row opens details and Escape returns focus to the row", { skip: SK }, async () => {
  const { page, context } = await open("alerts");
  await ready(page);
  await page.focus("#alTab-business"); await page.keyboard.press("ArrowRight");
  assert.equal(await page.getAttribute("#alTab-integrity", "aria-selected"), "true");
  await page.keyboard.press("Home"); assert.equal(await page.getAttribute("#alTab-business", "aria-selected"), "true");
  await page.focus('tr[data-alert="production.overdue_wip"]'); await page.keyboard.press("Enter"); await page.waitForSelector("[data-alert-detail]");
  await page.keyboard.press("Escape"); await page.waitForSelector("[data-alert-detail]", { state: "hidden" });
  assert.equal(await page.evaluate(() => document.activeElement?.dataset?.alert), "production.overdue_wip");
  await context.close();
});

test("Overview card: from the same response; ranked attention list; availability limits by reason; chips and rows open the lens filtered; one request", { skip: SK }, async () => {
  const sel = '.ei-group[data-domain="alerts"]';
  const { page, context } = await open("overview", { fx: { alerts: "states" } });
  await page.waitForSelector(`${sel} .al-prev-head`);
  assert.equal(norm(await page.textContent(`${sel} .al-prev-head`)), "18 of 33 assessments need attention");
  assert.deepEqual(await page.$$eval(`${sel} .al-qc`, (b) => b.map((x) => x.innerText.replace(/\s+/g, " ").trim())), ["Needs attention 18 ›", "Opportunities 1 ›", "Unavailable 10 ›", "No findings 4 ›"]);
  assert.equal(await page.$$eval(`${sel} .al-prev-note`, (e) => e.map((x) => x.textContent.trim()).join("")), "Evidence to 11 Dec 2026", "no alarming caveat sentence; the reason sits in the chip tooltip");
  assert.match(await page.getAttribute(`${sel} [data-al-card-state="unavailable"]`, "title"), /10 assessments could not be assessed/);
  assert.match(await page.getAttribute(`${sel} [data-al-card-state="unavailable"]`, "title"), /never counted as clear/);
  assert.equal(await page.$$eval(`${sel} svg.al-donut-svg`, (e) => e.length), 1);
  assert.deepEqual(await page.$$eval(`${sel} .al-prev-item`, (b) => b.map((x) => x.dataset.alCardItem)), ["production.overdue_wip", "sales.net_returns"], "the server's rank order, not counts or values");
  await page.click(`${sel} [data-al-card-state="unavailable"]`);
  await ready(page);
  assert.equal(await page.getAttribute("#alFilterToggle", "aria-label"), "Filters, 1 active");
  assert.ok((await rows(page)).every((x) => x.state === "UNAVAILABLE"));
  await page.click('[data-tab="overview"]'); await page.waitForSelector(`${sel} .al-prev-item`);
  await page.click(`${sel} [data-al-card-item="sales.net_returns"]`); await ready(page);
  const r = await rows(page);
  assert.ok(r.length >= 1 && r.every((x) => x.area === "Sales" && x.status === "attention"), "area and attention filters applied");
  assert.equal(await page.getAttribute("#alFilterToggle", "aria-label"), "Filters, 2 active");
  assert.equal((await calls(page, "ei_management_alerts")).length, 1, "one authorised request serves the card and the lens");
  await context.close();
});

test("Overview parity: the card equals the sum of the lens tabs, and a clear response never implies an all-clear", { skip: SK }, async () => {
  const sel = '.ei-group[data-domain="alerts"]';
  const { page, context } = await open("alerts", { width: 1440 });
  await ready(page);
  const a = await kpis(page); await goTab(page, "integrity"); await ready(page); const b = await kpis(page);
  const attn = Number(a[0][1]) + Number(b[0][1]);
  await page.click('[data-tab="overview"]'); await page.waitForSelector(`${sel} .al-prev-head`);
  assert.equal(norm(await page.textContent(`${sel} .al-prev-head`)), `${attn} of 33 assessments need attention`);
  assert.deepEqual(await page.$$eval(`${sel} .al-prev-grp`, (e) => e.map((x) => x.innerText.replace(/\s+/g, " ").trim())), ["Business alerts 14 of 20 ›", "Data integrity 9 of 13 ›"]);
  await context.close();
  const c = await open("overview", { fx: { alerts: "clear" } });
  await c.page.waitForSelector(`${sel} .al-prev-head`);
  const ct = norm(await c.page.textContent(sel));
  assert.match(ct, /0 of 33 assessments need attention/); assert.match(ct, /not an all-clear for the business/);
  await c.context.close();
});

test("Overview card states: unavailable, failure and denied are each shown as themselves and none reads as zero alerts", { skip: SK }, async () => {
  const sel = '.ei-group[data-domain="alerts"]';
  const u = await open("overview", { fx: { alerts: "unavailable" } });
  await u.page.waitForSelector(`${sel} .al-prev-unavailable`);
  assert.match(norm(await u.page.textContent(sel)), /No governed alert source is available yet/); assert.doesNotMatch(norm(await u.page.textContent(sel)), /No findings|\b0\b/);
  await u.context.close();
  const f = await open("overview");
  await f.page.waitForSelector(`${sel} .al-prev-head`);
  await setHandler(f.page, "ei_management_alerts", () => ({ data: null, error: { code: "503", message: "Service Unavailable" } }));
  await f.page.click("#refreshBtn");
  await f.page.waitForSelector(`${sel} .al-prev-error`);
  const ft = norm(await f.page.textContent(sel));
  assert.match(ft, /could not be loaded/); assert.doesNotMatch(ft, /No findings|assessments need attention/); assert.equal(await f.page.$$eval(`${sel} [data-mis-retry="alerts"]`, (e) => e.length), 1);
  await f.context.close();
});

test("the originating lenses carry no alert banner and make no alert request; the Overview card and the Alerts lens share one read", { skip: SK }, async () => {
  const { page, context } = await open("overview");
  await page.waitForSelector('.ei-group[data-domain="alerts"] .al-prev-head');
  for (const tab of ["sales", "finance", "finished-goods", "inventory", "production"]) {
    await page.click(`[data-tab="${tab}"]`); await page.waitForTimeout(400);
    assert.equal(await page.$$eval(".al-strip, [data-al-strip-host]", (e) => e.length), 0, tab);
  }
  await page.click('[data-tab="alerts"]'); await ready(page);
  assert.equal((await calls(page, "ei_management_alerts")).length, 1, "Overview and the lens: one read");
  await context.close();
});

test("Refresh View only retrieves the latest published assessment: one more read of the same function with no arguments, nothing else alert-related", { skip: SK }, async () => {
  const { page, context } = await open("alerts");
  await ready(page);
  const before = (await calls(page)).length;
  await page.click("#refreshBtn");
  await page.waitForFunction(() => window.__mis.calls.filter((c) => c.name === "ei_management_alerts").length === 2);
  const after = (await calls(page)).slice(before).filter((c) => /alert|dispatch|publish|compute/i.test(c.name));
  assert.deepEqual(after.map((c) => [c.name, c.args]), [["ei_management_alerts", null]]);
  await context.close();
});

test("a slow older response can never overwrite a newer one", { skip: SK }, async () => {
  const { page, context } = await open("alerts");
  await ready(page);
  await setHandler(page, "ei_management_alerts", () => {
    window.__n = (window.__n || 0) + 1;
    const r = (f) => ({ data: { catalogue: "EXECUTIVE_REVIEW", coverage: "PARTIAL_CATALOGUE", rows: [{ key: "production.overdue_wip", label: "x", title: "Overdue work in process", kind: "BUSINESS", area: "PRODUCTION", rank: 10, unit: { singular: "WIP batch", plural: "WIP batches" }, evidence_date: "2026-12-08", findings: f, state: "REVIEW", severity: "REVIEW_ONLY", assessment_refresh: { state: "PUBLISHED" } }] }, error: null });
    return window.__n === 1 ? new Promise((res) => setTimeout(() => res(r(11)), 900)) : r(22);
  });
  await page.click("#refreshBtn");
  await page.waitForTimeout(100);
  await page.click("#refreshBtn");
  await page.waitForFunction(() => /22 WIP batches/.test(document.querySelector(".ei-alerts")?.innerText || ""));
  await page.waitForTimeout(1200);
  const t = norm(await page.textContent(".ei-alerts"));
  assert.match(t, /22 WIP batches/); assert.doesNotMatch(t, /11 WIP batches/, "the late older answer was discarded");
  await context.close();
});

test("an unknown future check renders from its own server metadata in a neutral partition; an unrecognised state is not a clear result and shows no count", { skip: SK }, async () => {
  const { page, context } = await open("alerts", { fx: { alerts: "unknownstatus" } });
  await ready(page);
  assert.deepEqual(await page.$$eval(".al-tabs [role=tab]", (b) => b.map((x) => x.innerText.trim())), ["Business alerts", "Data integrity", "Other checks"]);
  await goTab(page, "other"); await ready(page);
  const r = await rows(page);
  assert.equal(r.length, 1); assert.equal(r[0].title, "A future server check"); assert.equal(r[0].area, "Warehouse"); assert.equal(r[0].figure, "Not available"); assert.equal(r[0].badge, "Evidence insufficient");
  await page.click('tr[data-alert="future.check"]'); await page.waitForSelector("[data-alert-detail]");
  assert.equal(await page.$$eval("[data-alert-detail] [data-alert-go], [data-alert-detail] a", (e) => e.length), 0, "an unsupported destination gets no action");
  await context.close();
});

test("legacy ten-check response: renders from the same code path with no kind, unit or publication block", { skip: SK }, async () => {
  const { page, context } = await open("alerts", { fx: { alerts: "legacy" } });
  await ready(page);
  const r = await rows(page);
  assert.equal(r.length, 12);
  assert.ok(r.every((x) => x.delivery === ""), "no publication state is invented");
  await context.close();
});

test("phone: the register becomes tappable cards that open the same dialog; tabs and the period switch stay usable", { skip: SK }, async () => {
  const { page, context } = await open("alerts", { width: 390, height: 800 });
  await ready(page);
  await page.waitForSelector(".ei-alerts .ei-rc");
  assert.equal(await page.$$eval(".ei-alerts .ei-rc", (c) => c.length), 14);
  assert.equal(await page.isVisible("#alPeriod"), true);
  await page.click(".ei-alerts .ei-rc-btn");
  await page.waitForSelector("[data-alert-detail]");
  await context.close();
});

test("desktop, tablet and phone: no horizontal overflow or clipping on either tab, in the lens and the Overview card", { skip: SK }, async () => {
  for (const width of [1440, 820, 390, 320]) {
    for (const tab of ["business", "integrity"]) {
      const { page, context } = await open("alerts", { width, height: 900 });
      await ready(page);
      if (tab === "integrity") { await goTab(page, "integrity"); await ready(page); }
      await page.waitForSelector(".ei-alerts tr[data-alert], .ei-alerts .ei-rc");
      assert.ok((await overflow(page)) <= 0, `overflow ${tab} @${width}`);
      const clipped = await page.$$eval(".ei-alerts .al-kpis, .ei-alerts .ei-rc, .ei-alerts .al-toolbar, .ei-alerts .al-areas", (b) => b.filter((x) => { const r = x.getBoundingClientRect(), p = x.closest(".al").getBoundingClientRect(); return r.right > p.right + 0.5 || r.left < p.left - 0.5; }).length);
      assert.equal(clipped, 0, `clipped ${tab} @${width}`);
      await context.close();
    }
    const o = await open("overview", { width, height: 900 });
    await o.page.waitForSelector('.ei-group[data-domain="alerts"] .al-prev-head');
    assert.ok((await overflow(o.page)) <= 0, `overview @${width}`);
    await o.context.close();
  }
});

// ------------------------------------------------------------------------------------------------ final deployed contract (evidence and metadata)
test("no client period or key classification: the server scope.period alone groups; no key-suffix inference remains", () => {
  const src = fs.readFileSync(new URL("../../public/shared/js/ei-alerts-model.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /mtd\|fytd|\\\.\(mtd/i, "no suffix regex");
  const p = present([crow("sales.x.mtd", 1), crow("sales.y.fytd", 1, { scope: { period: "fytd" } })]).items;
  assert.deepEqual(p.map((x) => x.period), ["", "FYTD"], "a row without a server period belongs to no period, whatever its key says");
});
test("presentation_mode, evidence_detail and the entity names are carried as supplied", () => {
  const it = alertsViewModel({ status: "ok", data: { rows: [crow("a.b", 1, { presentation_mode: "EXPOSURE", evidence_detail: { reason_codes: ["X_Y"], explanation: "Because.", expected_next_refresh_at: "2026-12-12T03:15:00Z", missing_days: 3, elapsed_month: { a: 1 } } })] } }).items[0];
  assert.equal(it.presentationMode, "EXPOSURE"); assert.equal(it.evidenceDetail.explanation, "Because."); assert.deepEqual(it.evidenceDetail.reasonCodes, ["X_Y"]);
  assert.equal(it.evidenceDetail.expectedNextRefreshAt, "2026-12-12T03:15:00Z"); assert.deepEqual(it.evidenceDetail.counts, { missing_days: 3 }, "only scalar counts; nested diagnostics stay out of the card");
  assert.equal(alertsViewModel({ status: "ok", data: { rows: [crow("a.c", 1)] } }).items[0].evidenceDetail, null);
});
test("overall comparison leads with the financial change; the qualified population of one stays in the details", { skip: SK }, async () => {
  const { page, context } = await open("alerts", { width: 1440 });
  await ready(page);
  const cell = norm(await page.textContent('tr[data-alert="sales.overall_decline.mtd"] td.al-figure'));
  assert.match(cell, /^-₹22,00,000\.00 \(-19\.3%\)$/); assert.doesNotMatch(cell, /organization|of 1\b/);
  await page.click('tr[data-alert="sales.overall_decline.mtd"]'); await page.waitForSelector("[data-alert-detail]");
  const d = norm(await page.innerText("[data-alert-detail]"));
  assert.match(d, /-₹22,00,000\.00 \(-19\.3%\) ₹92,00,000\.00 this period vs ₹1,14,00,000\.00 same period last year/); assert.doesNotMatch(d, /1 of 1 organizations/);
  assert.match(d, /Flagged when.*10% or more and ₹1,00,000\.00 or more/);
  await page.click("[data-alert-detail] details.al-evid summary");
  assert.match(norm(await page.innerText("[data-alert-detail]")), /Assessed population 1 organization/);
  await context.close();
});
test("named affected entities, omitted names, full classification paths and the bounded-sample wording", { skip: SK }, async () => {
  const { page, context } = await open("alerts", { width: 1440 });
  await ready(page);
  const open1 = async (k) => { await page.click(`tr[data-alert="${k}"]`); await page.waitForSelector("[data-alert-detail]"); const t = norm(await page.innerText("[data-alert-detail]")); await page.keyboard.press("Escape"); await page.waitForSelector("[data-alert-detail]", { state: "hidden" }); return t; };
  const prod = await open1("sales.product_decline.mtd");
  assert.match(prod, /Selected affected entities \(up to five; not the complete list\)/); assert.match(prod, /Product 101/); assert.match(prod, /Product 103/, "an omitted name keeps the id handling, no invented name");
  const reg = await open1("sales.regional_decline.mtd"); assert.match(reg, /Region 101/);
  await page.selectOption("#alPeriod", "FYTD");
  const grp = await open1("sales.product_group_decline.fytd"); assert.match(grp, /Herbal \/ Oils \/ Group A/); assert.match(grp, /Herbal \/ Oils \/ Group B/, "repeated group names are told apart by the full path");
  await page.selectOption("#alPeriod", "MTD");
  const fin = await open1("finance.significant_aged_debtors"); assert.match(fin, /Sree Traders/); assert.match(fin, /Debtor 5502/, "an unnamed debtor keeps its id");
  await context.close();
});
test("FG demand cover reads SKU and godown positions with the three godowns by name; no raw code or title-cased code", { skip: SK }, async () => {
  const { page, context } = await open("alerts", { width: 1440 });
  await ready(page);
  await page.click('tr[data-alert="fg.low_demand_cover"]'); await page.waitForSelector("[data-alert-detail]");
  await page.click("[data-alert-detail] details.al-evid summary");
  const d = norm(await page.innerText("[data-alert-detail]"));
  assert.match(d, /230 of 1,197 SKU and godown pairs assessed/); assert.match(d, /Population SKU and godown positions/); assert.match(d, /Godowns IK, KKD, OK/);
  assert.match(d, /By godown IK 516 with demand · 482 with stock evidence · 34 without · 113 low cover KKD 500/); assert.doesNotMatch(d, /HO_IK|HO_OK|Ho ik|Sku godown/i);
  await context.close();
});
test("source-unavailable explanations: the server's sentence, never 'zero'; projection refresh hint; a shared dependency is not repeated as a panel", { skip: SK }, async () => {
  const { page, context } = await open("alerts", { width: 1440, fx: { alerts: "evidence" } });
  await ready(page);
  const rs = await rows(page);
  assert.equal(rs.filter((r) => r.status === "source" && r.area === "Sales").length, 6, "six MTD Sales rows are evidence insufficient");
  assert.ok(rs.filter((r) => r.state === "UNAVAILABLE").every((r) => /Not available/.test(r.figure)), "never a zero");
  assert.equal(await page.$$eval(".ei-alerts .ei-state-unavailable, .ei-alerts .al-warn", (e) => e.length), 0, "no extra warning panel per unavailable assessment");
  await page.click('tr[data-alert="sales.overall_decline.mtd"]'); await page.waitForSelector("[data-alert-detail]");
  assert.match(norm(await page.innerText("[data-alert-detail]")), /A completed load returned no Sales observations\. Zero eligible Sales has not been verified\./);
  await page.click("[data-alert-detail] details.al-evid summary");
  const ev = norm(await page.innerText("[data-alert-detail]"));
  assert.match(ev, /Reasons Full period comparison input unavailable; Uncertified zero activity/); assert.match(ev, /Uncertified days 3/);
  await page.keyboard.press("Escape"); await page.waitForSelector("[data-alert-detail]", { state: "hidden" });
  await goTab(page, "integrity");
  await page.click('tr[data-alert="sales.projection_reconciliation"]'); await page.waitForSelector("[data-alert-detail]");
  await page.click("[data-alert-detail] details.al-evid summary");
  assert.match(norm(await page.innerText("[data-alert-detail]")), /awaits the next scheduled refresh.*Next scheduled refresh 12-Dec-2026/);
  await context.close();
});
test("every publication state keeps its row in the right MTD/FYTD family from the server period; nothing is hidden", { skip: SK }, async () => {
  const { page, context } = await open("alerts", { width: 1440, fx: { alerts: "states" } });
  await ready(page);
  await page.selectOption("#alPeriod", "FYTD");
  const rs = await rows(page);
  const fy = rs.filter((r) => /fytd$/.test(r.key));
  assert.equal(fy.length, 6, "all six FYTD rows are in the FYTD family although every one is MISSING");
  assert.ok(fy.every((r) => r.delivery === "MISSING" && /Not available/.test(r.figure)));
  await context.close();
});
test("narrow screens: one vertical scroller only (the page panel), never a second inside the table, in both tabs", { skip: SK }, async () => {
  for (const tab of ["business", "integrity"]) {
    const { page, context } = await open("alerts", { width: 375, height: 812 });
    await ready(page); if (tab === "integrity") await goTab(page, "integrity");
    await page.waitForSelector(".ei-alerts .ei-rc, .ei-alerts tr[data-alert]");
    const scrollers = await page.evaluate(() => [...document.querySelectorAll("*")].filter((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 2 && e.clientHeight > 0).map((e) => e.id || e.className));
    assert.ok(scrollers.length <= 1, `${tab}: scrollers ${JSON.stringify(scrollers)}`);
    await context.close();
  }
});
