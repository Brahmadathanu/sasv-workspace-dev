// R8 Portfolio refinement + Finance balance direction. Synthetic in-page Supabase only (no live names or amounts).
// Optional evidence: EI_PF_SHOTS=<dir> writes representative screenshots.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { launchBrowser, openDashboard, startServer, calls, setHandler } from "../mis-c1/mis-harness.mjs";
import { finBalanceDirection, finSignedValue, prdMatrix, prdCompleteStats, prdRowGroup } from "../../public/shared/js/executive-intelligence-model.js";

const skip = process.env.MIS_C1_SKIP_BROWSER === "1";
const chromium = skip ? null : launchBrowser();
const srv = chromium ? await startServer() : null;
const browser = chromium ? await chromium.launch() : null;
const SK = skip || !browser ? "browser unavailable" : false;
const SHOTS = process.env.EI_PF_SHOTS || "";
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
test.after(async () => { await browser?.close(); srv?.server.close(); });
const shot = async (page, name, o = {}) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, ...o }); };
const open = (o = {}) => openDashboard(browser, srv.base, { lens: "overview", noWait: true, ...o });
const noHScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

// ---------------------------------------------------------------- model
test("model: balance direction from canonical group and raw signed balance only", () => {
  const d = (g, v) => finBalanceDirection(g, v).key;
  const CR = "Payables — Sundry Creditors", DR = "Receivables — Sundry Debtors";
  assert.equal(d(CR, 100), "pay"); assert.equal(d(CR, -100), "excess_paid"); assert.equal(d(DR, -100), "receive"); assert.equal(d(DR, 100), "excess_received");
  assert.equal(d(DR, 0), "settled"); assert.equal(d(CR, null), "unavailable"); assert.equal(d("  payables  —  sundry creditors ", 1), "pay");
  for (const g of ["Payables", "Sundry", "Payables — Sundry Creditors (old)", "Receivables - Sundry Debtors", "Sundry Creditors Ltd"]) assert.equal(d(g, 5), "unavailable", `no substring inference: ${g}`);
  assert.equal(d("Sundry Creditors", 100), "pay", "short ledger-group form still accepted");
  assert.equal(d("Sundry Creditors", -100), "excess_paid");
  assert.equal(d("Sundry Debtors", -100), "receive");
  assert.equal(d("Sundry Debtors", 100), "excess_received");
  assert.equal(d("Sundry Debtors", 0), "settled");
  assert.equal(d("Sundry Creditors", "0.00"), "settled");
  assert.equal(d("Sundry Creditors", "-71750.5"), "excess_paid", "numeric string accepted");
  for (const bad of [null, undefined, "", "  ", "abc", NaN, Infinity, true, {}]) assert.equal(d("Sundry Creditors", bad), "unavailable", `signed ${String(bad)}`);
  for (const g of [null, "", "Other", "Creditors group", "Sundry Debtors Extra"]) assert.equal(d(g, 5), "unavailable", `group ${g}`);
  assert.equal(d(" sundry DEBTORS ", -1), "receive", "exact canonical group, trimmed and case-insensitive");
  assert.equal(finSignedValue("1e3"), 1000);
  assert.match(finBalanceDirection("Sundry Creditors", -1).note, /advance or a credit adjustment/);
});

const m = (v) => ({ sales_value: v, absolute_sales_value: Math.abs(v), actual_packages: 1, billed_packages: 1, purchasing_customers: null, mapped_customers: null, observed_days: 5 });
const LONG = "Ashwagandha Root Extract Standardised Classical Rasayana Formulation Premium Export Quality Blend 500 mg Capsules Jar of 120";
const row = (key, label, cur, prev, share, extra = {}) => ({ key, label, current: cur === null ? null : m(cur), preceding: prev === null ? null : m(prev), year_ago: prev === null ? null : m(prev), contribution_pct: share,
  preceding_delta: cur !== null && prev !== null ? cur - prev : null, year_ago_delta: cur !== null && prev !== null ? cur - prev : null,
  preceding_growth_pct: cur !== null && prev > 0 ? ((cur - prev) / prev) * 100 : null, year_ago_growth_pct: cur !== null && prev > 0 ? ((cur - prev) / prev) * 100 : null, ...extra });
const ROWS = [row("1", LONG, 5000, 1000, 40), row("2", "Alpha Large Declining", 3000, 4000, 25), row("3", "Beta Small Growing", 200, 100, 1.5), row("4", "Gamma Small Declining", 100, 200, 0.8),
  row("5", "Delta Steady Large", 900, 900, 2), row("6", "Returns Negative", -50, 100, -0.4), row("7", "Epsilon No Growth", 70, 0, 0.6), row("8", "Zeta Compared Only", null, 10, null),
  row(null, "Unresolved", 5, null, 0.1), row("9", "Eta Missing Share", 60, 50, null), row("10", "Theta Over", 10, 5, 140), row("11", "Iota Zero Share", 20, 20, 0)];

test("model: matrix is mutually exclusive, matches the register group and counts every row once", () => {
  const q = prdMatrix(ROWS, "year_ago");
  assert.equal(q.placed + Object.values(q.excluded).reduce((a, b) => a + b, 0), ROWS.length);
  assert.deepEqual(Object.fromEntries(Object.entries(q.cells).map(([k, v]) => [k, v.length])), { lead: 3, slow: 1, emerging: 2, watch: 2 });
  assert.deepEqual(q.excluded, { unresolved: 1, noCurrent: 1, noGrowth: 1, noContribution: 1 });
  for (const [k, rows] of Object.entries(q.cells)) for (const r of rows) assert.equal(prdRowGroup(r, "year_ago"), k, "same eligibility as the register Group column");
  assert.equal(prdCompleteStats(ROWS, "year_ago").quad.placed, q.placed);
  assert.equal(prdRowGroup(ROWS[5], "year_ago"), "watch", "a negative share is small and (growth) declining");
});

// ---------------------------------------------------------------- portfolio
const body = (a, rows) => {
  const all = a.p_group === "all";
  const m2 = (v) => ({ sales_value: v, absolute_sales_value: Math.abs(v), actual_packages: 1, billed_packages: 1, purchasing_customers: null, mapped_customers: null, observed_days: 5 });
  const list = all ? [{ key: "ALL", label: "All", current: m2(205), preceding: m2(200), year_ago: m2(200), asp_billed_package: 12.5, preceding_delta: 5, year_ago_delta: 5, preceding_growth_pct: 2.5, year_ago_growth_pct: 2.5 }] : a.p_limit === 6 ? rows.filter((r) => r.key && r.current).sort((x, y) => y.current.sales_value - x.current.sales_value).slice(0, 6) : rows;
  const per = (k, f, t) => ({ key: k, from: f, to: t, scope: {}, selection: {}, attribution: {}, coverage_pct: {}, scope_statuses: {}, statuses: {}, residual: {} });
  return { data: { anchor: "2026-11-25", group: a.p_group, total: list.length, has_more: false, export_scope: a.p_export ? "ALL_FILTERED" : "CURRENT_PAGE", rows: list,
    periods: [per("CURRENT", "2026-11-01", "2026-11-25"), per("PRECEDING", "2026-10-01", "2026-10-25"), per("YEAR_AGO", "2025-11-01", "2025-11-25")] }, error: null };
};
const handler = (rows) => ({ toString: () => `(a) => (${body})(a, ${JSON.stringify(rows)})` });
const toPortfolio = async (page) => {
  await setHandler(page, "ei_sales_territory", handler(ROWS));
  await page.waitForSelector("#detailTabs .pill", { state: "attached" });
  await page.evaluate(() => { location.hash = "#sales/products"; });
  await page.waitForSelector("#prdReg tbody tr, #prdReg .ei-rc");
  await page.click('[data-prd-mode="portfolio"]');
  await page.waitForFunction(() => /Larger share, growing or steady/.test(document.querySelector("#prdKpis")?.textContent || "") && /Ashwagandha/.test(document.querySelector("#prdKpis")?.textContent || ""));
};

test("Portfolio desktop: KPI chips with direction marks, contained long name, signed contribution, bars only 0..100, Insights 2x2", { skip: SK }, async () => {
  const { page, context, consoleErrors } = await open({ width: 1440, height: 900, deviceScaleFactor: SHOTS ? 2 : 1 });
  await toPortfolio(page);
  const k = await page.evaluate(() => {
    const cells = [...document.querySelectorAll("#prdKpis .sd-stat")];
    const lg = cells.find((c) => /Largest/.test(c.textContent));
    const n = lg.querySelector(".prd-kname");
    return { n: !!n, within: n.getBoundingClientRect().right <= lg.getBoundingClientRect().right + 1, clamp: getComputedStyle(n).webkitLineClamp, grp: [...document.querySelectorAll("#prdKpis [data-prd-grp]")].map((e) => [e.dataset.prdGrp, e.textContent.trim(), !!e.querySelector("svg.prd-dir")]) };
  });
  assert.ok(k.n && k.within && k.clamp === "3", "Growth name control reused and contained");
  assert.deepEqual(k.grp, [["lead", "Larger share, growing or steady 3", true], ["watch", "Smaller share, declining 2", true]]);
  const reg = await page.evaluate(() => {
    const rows = [...document.querySelectorAll("#prdReg tbody tr")].map((tr) => ({ n: tr.cells[0].textContent, share: tr.querySelector(".prd-share")?.textContent.trim(), bar: !!tr.querySelector(".prd-bar"), neg: !!tr.querySelector(".prd-share.is-neg"), grp: tr.querySelector("[data-prd-grp]")?.dataset.prdGrp || "", g: tr.cells[tr.cells.length - 2].textContent.trim(), run: tr.cells.length }));
    return { rows, heads: [...document.querySelectorAll("#prdReg thead th")].map((t) => t.textContent.trim()), gt: [...document.querySelectorAll("#prdReg thead th")].find((t) => t.textContent === "Growth")?.title };
  });
  assert.deepEqual(reg.heads.slice(0, 4), ["Product", "Sales value", "Contribution", "Growth"], "no running total when a share is missing");
  const by = (n) => reg.rows.find((r) => r.n.startsWith(n));
  assert.ok(by("Returns Negative").neg && !by("Returns Negative").bar, "negative share: signed, red, never a bar");
  assert.ok(!by("Theta Over").bar, "over 100 never drawn");
  assert.ok(by("Alpha").bar, "0..100 share draws a bar");
  assert.equal(by("Returns Negative").grp, "watch");
  const z = await page.evaluate(() => { const tr = [...document.querySelectorAll("#prdReg tbody tr")].find((r) => r.cells[0].textContent.startsWith("Iota")); const gi = (n) => [...document.querySelectorAll("#prdReg tbody tr")].find((r) => r.cells[0].textContent.startsWith(n)).querySelector("[data-prd-grp] svg"); return { w: tr.querySelector(".prd-bar > i").style.width, flat: !!tr.querySelector("[data-prd-grp] .prd-dir-flat"), up: !!gi("Delta").classList.contains("prd-dir-flat"), growing: gi("Beta").classList.contains("prd-dir-up"), down: gi("Gamma").classList.contains("prd-dir-down") }; });
  assert.equal(z.w, "0%", "a genuine zero share has no coloured bar width");
  assert.ok(z.flat && z.up && z.growing && z.down, "unchanged growth uses the flat mark in Group; growing up; declining down");
  assert.match(reg.gt, /Current .* against .*/, "comparison period reachable from the Growth header");
  assert.ok(await noHScroll(page));
  await shot(page, "01-desktop-portfolio");
  await page.click("#prdInsBtn");
  await page.waitForSelector("#eiRecHost .prd-mx");
  const mx = await page.evaluate(() => ({ cells: [...document.querySelectorAll("#eiRecHost .prd-mx-c")].map((c) => [c.dataset.prdGrp, c.querySelector("b").textContent]), text: document.querySelector("#eiRecHost").textContent.replace(/\s+/g, " "), list: [...document.querySelectorAll("#eiRecHost .prd-list .prd-li-name")].length }));
  assert.deepEqual(mx.cells, [["lead", "3"], ["emerging", "2"], ["slow", "1"], ["watch", "2"]]);
  assert.match(mx.text, /8 of 12/); assert.match(mx.text, /Unresolved[^\d]*1/); assert.match(mx.text, /No valid contribution[^\d]*1/);
  assert.match(mx.text, /Current .* against .*/); assert.match(mx.text, /not targets/); assert.match(mx.text, /Leading products/);
  assert.ok(mx.list >= 1 && mx.list <= 5);
  assert.ok((await calls(page, "ei_sales_territory")).every((c) => c.args.p_sort === undefined || ["value_desc", "value_asc"].includes(c.args.p_sort)), "no new ranking request shapes");
  await shot(page, "04-insights-matrix");
  await page.keyboard.press("Escape");
  assert.deepEqual(consoleErrors, []);
  await context.close();
});

for (const [name, w, h] of [["tablet", 834, 1112], ["phone", 390, 844], ["320", 320, 640], ["short", 1280, 640]]) {
  test(`Portfolio ${name}: no horizontal overflow, cards/table readable, Insights matrix fits`, { skip: SK }, async () => {
    const { page, context } = await open({ width: w, height: h, hasTouch: w < 900, deviceScaleFactor: SHOTS ? 2 : 1 });
    await toPortfolio(page);
    assert.ok(await noHScroll(page), "page does not scroll sideways");
    if (w <= 640) {
      assert.ok((await page.$$eval("#prdReg .ei-rc", (e) => e.length)) > 0, "phone cards");
      const ic = await page.$$eval("#prdReg .ei-rc", (cs) => cs.map((c) => [c.querySelector(".ei-rc-title")?.textContent, [...c.querySelectorAll(".ei-rc-chip")].filter((x) => /Growth|Group/.test(x.textContent)).map((x) => !!x.querySelector("svg.prd-dir"))]));
      const by = (n) => ic.find((c) => c[0].startsWith(n))[1];
      assert.ok(by("Alpha").includes(true), "Portfolio direction icon survives card conversion");
      assert.ok(by("Iota").includes(true));
      assert.equal(await page.$eval("#prdReg .ei-rc .ei-rc-chip svg.prd-dir", (e) => e.closest(".ei-rc-ic") !== null), true);
    }
    await shot(page, `02-${name}-portfolio`);
    await page.click("#prdInsBtn");
    await page.waitForSelector("#eiRecHost .prd-mx");
    const fit = await page.evaluate(() => { const d = document.querySelector("#eiRecHost .prd-mx"); const r = d.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && d.scrollWidth <= d.clientWidth + 1; });
    assert.ok(fit, "matrix fits the width");
    await shot(page, `03-${name}-insights`, { fullPage: false });
    await context.close();
  });
}

// ---------------------------------------------------------------- finance
const CRG = "Payables — Sundry Creditors", DRG = "Receivables — Sundry Debtors";
const FIN = [["Creditor A", CRG, 500, 500], ["Creditor B", CRG, 300, -300], ["Debtor C", DRG, 200, -200], ["Debtor D", DRG, 100, 100], ["Zero E", DRG, 0, 0], ["Unknown F", DRG, 50, null], ["Other G", "Misc", 10, 10]];
const finHandler = (age) => ({ toString: () => `(a) => { const rows = ${JSON.stringify(FIN)}.map(([p, g, o, s]) => ({ party_name: p, mis_group_name: g, bill_count: 2, outstanding_amount_mis_value: o, signed_outstanding_tally_value: s${age ? ", bucket_amounts: [o, 0, 0, 0], bucket_bill_counts: [2, 0, 0, 0], oldest_age_days: 10, weighted_avg_age_days: 8" : ""}, total_rows: ${FIN.length} })); return { data: rows, error: null }; }` });
const DIRS = ["pay", "excess_paid", "receive", "excess_received", "settled", "unavailable", "unavailable"];

test("Finance registers: direction beside magnitude, raw signed field and bill drill kept", { skip: SK }, async () => {
  const { page, context, consoleErrors } = await openDashboard(browser, srv.base, { width: 1280, height: 800, deviceScaleFactor: SHOTS ? 2 : 1 });
  await setHandler(page, "get_mis_finance_party_page", finHandler(false));
  await page.evaluate(() => document.querySelector("#financeSearch, [data-list='finance'] input[type=search]")?.dispatchEvent(new Event("input")));
  await page.evaluate(() => { location.hash = "#sales"; }); await page.evaluate(() => { location.hash = "#finance"; });
  await page.waitForFunction(() => document.querySelector('#financePartyTableWrap [data-fin-dir="pay"]'), null, { timeout: 8000 }).catch(async () => {
    await page.click('[data-tab="finance"]');
    await page.waitForSelector('#financePartyTableWrap [data-fin-dir="pay"]');
  });
  const dirs = await page.$$eval("#financePartyTableWrap tbody tr", (trs) => trs.map((tr) => [tr.querySelector("[data-fin-dir]")?.dataset.finDir, tr.querySelector(".fin-dir")?.textContent.trim(), tr.cells[4].textContent.trim(), !!tr.querySelector(".fin-dir svg")]));
  assert.deepEqual(dirs.map((d) => d[0]), DIRS);
  assert.deepEqual(dirs.slice(0, 5).map((d) => d[1]), ["To pay", "Excess paid", "To receive", "Excess received", "Settled"]);
  assert.ok(dirs.every((d) => d[3]), "every direction has an inline icon");
  assert.equal(await page.$$eval("#financePartyTableWrap thead th", (t) => t.map((x) => x.textContent).join("|")), "Party|Group|Bills|Outstanding|Signed Balance");
  assert.match(await page.textContent("#financePartyTableWrap tbody tr:nth-child(2) td:last-child"), /300/, "signed audit column keeps the raw value");
  await shot(page, "05-finance-register-desktop");
  await page.click("#financePartyTableWrap tbody tr:nth-child(2)");
  await page.waitForSelector("#financeModalSubtitle .fin-dir");
  const sub = (await page.textContent("#financeModalSubtitle")).replace(/\s+/g, " ");
  assert.match(sub, /Excess paid \/ advance/); assert.match(sub, /not necessarily a verified excess payment/);
  await shot(page, "08-finance-party-details");
  assert.deepEqual(consoleErrors, []);
  await context.close();
});

test("Finance aged register and mobile cards carry the same direction", { skip: SK }, async () => {
  const { page, context } = await openDashboard(browser, srv.base, { width: 390, height: 844, hasTouch: true, deviceScaleFactor: SHOTS ? 2 : 1 });
  await setHandler(page, "get_mis_finance_party_page", finHandler(false));
  await setHandler(page, "get_mis_finance_ageing_party_page", finHandler(true));
  await page.evaluate(() => { location.hash = "#sales"; }); await page.evaluate(() => { location.hash = "#finance"; });
  await page.waitForSelector('#financePartyTableWrap .ei-rc [data-fin-dir="pay"]');
  const cards = await page.$$eval("#financePartyTableWrap .ei-rc", (c) => c.map((e) => [e.querySelector("[data-fin-dir]")?.dataset.finDir, e.querySelector(".ei-rc-measure b")?.textContent.trim(), !!e.querySelector(".ei-rc-dir svg")]));
  assert.deepEqual(cards.map((c) => c[0]), DIRS);
  assert.ok(cards.every((c) => !/To pay|Excess|Settled|receive/i.test(c[1])), "measure keeps the amount only; direction is its own element");
  assert.ok(await noHScroll(page));
  await shot(page, "06-finance-mobile-cards");
  await page.click("#financeAgeBtn");
  await page.waitForSelector("#financeAgePanel, .fin-age-panel, [data-act='age-apply']", { timeout: 4000 }).catch(() => {});
  const apply = await page.$("[data-act='age-apply']");
  if (apply) await apply.click();
  await page.waitForFunction(() => /Oldest/.test(document.querySelector("#financePartyTableWrap")?.textContent || ""), null, { timeout: 8000 });
  await page.waitForSelector('#financePartyTableWrap .ei-rc [data-fin-dir="excess_paid"]');
  assert.deepEqual((await page.$$eval("#financePartyTableWrap .ei-rc", (c) => c.map((e) => e.querySelector("[data-fin-dir]")?.dataset.finDir))), DIRS);
  await shot(page, "07-finance-aged-mobile-cards");
  await context.close();
});
