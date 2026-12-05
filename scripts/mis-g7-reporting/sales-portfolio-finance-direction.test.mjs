// R8 Portfolio refinement + Finance balance direction. Synthetic in-page Supabase only (no live names or amounts).
// Optional evidence: EI_PF_SHOTS=<dir> writes representative screenshots.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { launchBrowser, openDashboard, startServer, calls, setHandler } from "../mis-c1/mis-harness.mjs";
import { finBalanceDirection, finSignedValue, prdMatrix, prdCompleteStats, prdRowGroup, prdConcentration } from "../../public/shared/js/executive-intelligence-model.js";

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

test("model: concentration is the fewest positive-sales products reaching the target share, never guessed", () => {
  const mk = (k, v, c) => ({ key: k, label: `P${k}`, current: { sales_value: v }, contribution_pct: c });
  const rows = [mk("1", 100, 10), mk("2", 600, 60), mk("3", 250, 25), mk("4", 50, 5), mk("5", -10, -1), mk(null, 5, 1)];
  assert.deepEqual({ ...prdConcentration(rows, 80), }, { state: "ok", count: 2, total: 4, share: 85, target: 80 }, "60 + 25 reaches 80 with two of four selling products; unresolved and negative rows are not counted");
  assert.equal(prdConcentration(rows, 101).state, "notreached");
  assert.equal(prdConcentration([mk("1", 10, null)], 80).state, "unavailable", "a missing share makes it unavailable, not zero");
  assert.equal(prdConcentration([], 80).state, "none");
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
  await page.waitForFunction(() => /Core growing/.test(document.querySelector("#prdKpis")?.textContent || "") && /Ashwagandha/.test(document.querySelector("#prdKpis")?.textContent || ""));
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
  assert.deepEqual(k.grp, [["lead", "Core, growing 3", true], ["watch", "Small, declining 2", true]]);
  const reg = await page.evaluate(() => {
    const rows = [...document.querySelectorAll("#prdReg tbody tr")].map((tr) => ({ n: tr.cells[0].textContent, share: tr.querySelector(".prd-share")?.textContent.trim(), bar: !!tr.querySelector(".prd-share-track"), neg: !!tr.querySelector(".prd-share.is-neg"), grp: tr.querySelector("[data-prd-grp]")?.dataset.prdGrp || "", g: tr.cells[tr.cells.length - 2].textContent.trim(), run: tr.cells.length }));
    return { rows, heads: [...document.querySelectorAll("#prdReg thead th")].map((t) => t.textContent.trim()), gt: [...document.querySelectorAll("#prdReg thead th")].find((t) => t.textContent === "Growth")?.title };
  });
  assert.deepEqual(reg.heads.slice(0, 4), ["Product", "Sales value", "Share of sales", "Growth"], "no running total when a share is missing");
  const by = (n) => reg.rows.find((r) => r.n.startsWith(n));
  assert.ok(by("Returns Negative").neg && !by("Returns Negative").bar, "negative share: signed, red, never a bar");
  assert.ok(!by("Theta Over").bar, "over 100 never drawn");
  assert.ok(by("Alpha").bar, "0..100 share draws a bar");
  assert.equal(by("Returns Negative").grp, "watch");
  const z = await page.evaluate(() => { const tr = [...document.querySelectorAll("#prdReg tbody tr")].find((r) => r.cells[0].textContent.startsWith("Iota")); const gi = (n) => [...document.querySelectorAll("#prdReg tbody tr")].find((r) => r.cells[0].textContent.startsWith(n)).querySelector("[data-prd-grp] svg"); return { w: tr.querySelector(".prd-share-track > i").style.width, flat: !!tr.querySelector("[data-prd-grp] .prd-dir-flat"), up: !!gi("Delta").classList.contains("prd-dir-flat"), growing: gi("Beta").classList.contains("prd-dir-up"), down: gi("Gamma").classList.contains("prd-dir-down") }; });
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
      const ic = await page.$$eval("#prdReg .ei-rc", (cs) => cs.map((c) => [c.querySelector(".ei-rc-title")?.textContent, !!c.querySelector(".ei-rc-status svg.prd-dir"), c.querySelector(".ei-rc-status")?.textContent.trim()]));
      const by = (n) => ic.find((c) => c[0].startsWith(n));
      assert.ok(by("Alpha")[1], "Portfolio direction icon survives card conversion, inside the group pill");
      assert.ok(by("Iota")[1]);
      assert.match(by("Alpha")[2], /^(Core|Small), /, "the group is a pill with its name");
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
  const oneLine = await page.$$eval("#financePartyTableWrap tbody tr", (trs) => trs.map((tr) => { const a = tr.querySelector(".fin-amt"), v = tr.querySelector(".fin-amt-v"), d = tr.querySelector(".fin-dir"); return a.getBoundingClientRect().height <= Math.max(v.getBoundingClientRect().height, d.getBoundingClientRect().height) + 1 && d.getBoundingClientRect().right <= v.getBoundingClientRect().left + 1; }));
  assert.ok(oneLine.length && oneLine.every(Boolean), "direction shares the amount line (to its left) and adds no row height");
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
  const cg = await page.$$eval("#financePartyTableWrap .ei-rc", (c) => c.map((e) => ({ h: Math.round(e.getBoundingClientRect().height), inMeasure: !!e.querySelector(".ei-rc-measure [data-fin-dir]"), ownRow: !!e.querySelector(".ei-rc-dir") })));
  assert.ok(cg.every((c) => c.inMeasure && !c.ownRow), "direction sits under the amount, not on its own row");
  assert.equal(new Set(cg.map((c) => c.h)).size, 1, `every card has the same height, got ${cg.map((c) => c.h)}`);
  const ph = await page.evaluate(() => { const i = document.querySelector("#financeSearch"); return [getComputedStyle(i).fontSize, getComputedStyle(i, "::placeholder").fontSize]; });
  assert.ok(parseFloat(ph[1]) < parseFloat(ph[0]) || ph[1] === ph[0] && parseFloat(ph[1]) <= 13, "placeholder is not larger than needed on phones");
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

// ---------------------------------------------------------------- Products navigation regression (selector collision with the contribution bar)
const VIEWPORTS = [["desktop", 1440, 900], ["tablet", 820, 1100], ["mobile", 390, 844]];
for (const [name, width, height] of VIEWPORTS) {
  test(`Products ${name}: Sales / Growth / Portfolio selectors are visible, unclipped, hit-testable and switch the view`, { skip: SK }, async () => {
    const { page, context, consoleErrors } = await open({ width, height });
    await setHandler(page, "ei_sales_territory", handler(ROWS));
    await page.waitForSelector("#detailTabs .pill", { state: "attached" });
    await page.evaluate(() => { location.hash = "#sales/products"; });
    await page.waitForSelector("#prdModes [data-prd-mode]");
    const geo = await page.evaluate(() => {
      const bar = document.querySelector(".prd-bar"), seg = document.getElementById("prdModes"), cs = getComputedStyle(bar);
      const vw = document.documentElement.clientWidth;
      const tabs = [...seg.querySelectorAll("[data-prd-mode]")].map((b) => {
        const r = b.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { mode: b.dataset.prdMode, w: r.width, h: r.height, l: r.left, r: r.right, t: r.top, b: r.bottom, hit: hit === b || b.contains(hit), vis: getComputedStyle(b).visibility !== "hidden" && getComputedStyle(b).display !== "none" };
      });
      const br = bar.getBoundingClientRect();
      return { vw, maxWidth: cs.maxWidth, height: cs.height, overflow: cs.overflow, clipH: bar.scrollHeight > bar.clientHeight + 1, clipW: bar.scrollWidth > bar.clientWidth + 1, barH: br.height, barR: br.right, tabs, onlyNav: !bar.querySelector(".prd-share-track") };
    });
    assert.equal(geo.maxWidth, "none", "toolbar must not inherit the contribution-bar max-width");
    assert.notEqual(geo.overflow, "hidden", "toolbar must not clip");
    assert.ok(geo.barH >= 28, `toolbar has real height, got ${geo.barH}`);
    assert.ok(!geo.clipH && !geo.clipW, "no scroll-extent clipping in the toolbar");
    assert.deepEqual(geo.tabs.map((t) => t.mode), ["sales", "growth", "portfolio"]);
    for (const t of geo.tabs) {
      assert.ok(t.vis && t.w >= 40 && t.h >= 24, `${t.mode} has real size (${t.w}x${t.h})`);
      assert.ok(t.l >= 0 && t.r <= geo.vw + 0.5 && t.b <= geo.barH + geo.tabs[0].t + 1, `${t.mode} inside viewport and toolbar bounds`);
      assert.ok(t.hit, `${t.mode} receives pointer events at its centre`);
    }
    assert.ok(await noHScroll(page), "no horizontal page scroll");
    await shot(page, `09-products-selectors-${name}`);
    for (const mode of ["growth", "portfolio", "sales"]) {
      await page.click(`#prdModes [data-prd-mode="${mode}"]`);
      await page.waitForFunction((md) => document.querySelector(`#prdModes [data-prd-mode="${md}"]`)?.getAttribute("aria-selected") === "true" && document.querySelectorAll('#prdModes [aria-selected="true"]').length === 1, mode);
      const after = await page.evaluate(() => ({ panel: !!document.getElementById("prdPanel")?.textContent.trim(), tabsVisible: [...document.querySelectorAll("#prdModes [data-prd-mode]")].every((b) => b.getBoundingClientRect().height >= 24), barH: document.querySelector(".prd-bar").getBoundingClientRect().height }));
      assert.ok(after.panel && after.tabsVisible && after.barH >= 28, `${mode}: panel rendered, selectors still visible`);
    }
    await page.click('#prdModes [data-prd-mode="portfolio"]');
    await page.waitForSelector("#prdReg tbody tr, #prdReg .ei-rc");
    const still = await page.evaluate(() => ({ trackH: getComputedStyle(document.querySelector(".prd-share-track") || document.body).height, tabsH: document.querySelector('#prdModes [data-prd-mode="sales"]').getBoundingClientRect().height }));
    assert.ok(still.tabsH >= 24, "selectors remain visible once contribution bars are rendered");
    assert.deepEqual(consoleErrors.filter((e) => !/favicon/.test(e)), []);
    await context.close();
  });
}

test("Phone: search placeholders are not enlarged to the 16px typed-text size (every Sales view)", { skip: SK }, async () => {
  const { page, context } = await open({ width: 390, height: 844 });
  await setHandler(page, "ei_sales_territory", handler(ROWS));
  await page.waitForSelector("#detailTabs .pill", { state: "attached" });
  for (const view of ["products", "territory", "history", "exceptions"]) {
    await page.evaluate((v) => { location.hash = `#sales/${v}`; }, view);
    await page.waitForSelector(`#sales${view[0].toUpperCase()}${view.slice(1, 4)}Search, #salesPrdSearch, #salesTerrSearch, #salesHistSearch, #salesExcSearch`, { state: "attached" });
    const f = await page.evaluate(() => [...document.querySelectorAll("input[placeholder]")].filter((i) => i.getBoundingClientRect().width).map((i) => [i.id, parseFloat(getComputedStyle(i).fontSize), parseFloat(getComputedStyle(i, "::placeholder").fontSize)]));
    assert.ok(f.length, `${view}: a search field is rendered`);
    for (const [id, typed, hint] of f) { assert.equal(typed, 16, `${id} keeps 16px typed text (no iOS zoom)`); assert.ok(hint <= 13, `${id} placeholder is ${hint}px`); }
  }
  await context.close();
});

test("Phone: Growth status and Portfolio group are drawer filters; pills sit at the right of the cards", { skip: SK }, async () => {
  const { page, context, consoleErrors } = await open({ width: 390, height: 844 });
  await setHandler(page, "ei_sales_territory", handler(ROWS));
  await page.waitForSelector("#detailTabs .pill", { state: "attached" });
  await page.evaluate(() => { location.hash = "#sales/products"; });
  await page.waitForSelector("#prdModes [data-prd-mode]");
  const cards = () => page.$$eval("#prdReg .ei-rc", (c) => c.map((e) => e.querySelector(".ei-rc-title")?.textContent.trim()));
  const openDrawer = async () => { await page.click("#salesFilterToggle"); await page.waitForSelector("#salesFilterFields", { state: "visible" }); };
  const pillRight = () => page.$$eval("#prdReg .ei-rc", (c) => c.every((e) => { const p = e.querySelector(".ei-rc-status"); if (!p) return true; const b = e.querySelector(".ei-rc-btn").getBoundingClientRect(), r = p.getBoundingClientRect(); return b.right - r.right < 44 && r.left > b.left + b.width / 2 - 40; }));
  // Growth: Status filter
  await page.click('#prdModes [data-prd-mode="growth"]');
  await page.waitForSelector("#prdReg .ei-rc .ei-rc-status");
  const all = (await cards()).length;
  assert.ok(await pillRight(), "growth status pills are right-aligned");
  await openDrawer();
  assert.equal(await page.$("#prdFGroup"), null, "Group filter is not offered in Growth");
  await page.selectOption("#prdFStatus", "declining");

  await page.waitForFunction((n) => document.querySelectorAll("#prdReg .ei-rc").length < n && [...document.querySelectorAll("#prdReg .ei-rc .ei-rc-status")].every((e) => /Declining/.test(e.textContent)), all);
  assert.match(await page.textContent("#salesScope"), /Status: Declining/, "an applied chip is shown");
  await page.click("#salesFilterDone");
  // Portfolio: Group filter (status filter does not leak across modes)
  await page.click('#prdModes [data-prd-mode="portfolio"]');
  await page.waitForSelector("#prdReg .ei-rc");
  assert.ok(!/Status: Declining/.test(await page.textContent("#salesScope")), "growth status is not applied in Portfolio");
  assert.ok(await page.$$eval("#prdReg .ei-rc .ei-rc-status", (e) => e.length > 0 && e.some((x) => /Core|Small/.test(x.textContent))), "group is a pill in Portfolio cards");
  assert.ok(await pillRight(), "group pills are right-aligned");
  await openDrawer();
  assert.equal(await page.$("#prdFStatus"), null, "Status filter is not offered in Portfolio");
  await page.selectOption("#prdFGroup", "lead");
  await page.waitForFunction(() => { const p = [...document.querySelectorAll("#prdReg .ei-rc .ei-rc-status")]; return p.length > 0 && p.every((e) => /Core, growing/.test(e.textContent)); });
  assert.match(await page.textContent("#salesScope"), /Group: Core, growing/);
  assert.ok(!/Cumulative share/.test(await page.textContent("#prdReg")), "cumulative share is not shown for a filtered list");
  await page.click("#salesFilterDone"); await shot(page, "10-phone-portfolio-group-filter"); await page.click("#salesFilterToggle");
  await page.click("#salesFilterReset");
  await page.waitForFunction(() => document.querySelectorAll("#prdReg .ei-rc").length > 3 && !/Group: /.test(document.querySelector("#salesScope")?.textContent || ""));
  assert.ok(await noHScroll(page));
  assert.deepEqual(consoleErrors.filter((e) => !/favicon/.test(e)), []);
  await context.close();
});

test("Territory: Trend filter works on the complete set, shows a chip, follows Compare with, and resets", { skip: SK }, async () => {
  const { page, context, consoleErrors } = await open({ width: 1280, height: 900 });
  await setHandler(page, "ei_sales_territory", handler(ROWS));
  await page.waitForSelector("#detailTabs .pill", { state: "attached" });
  await page.evaluate(() => { location.hash = "#sales/territory"; });
  await page.waitForSelector("#salesTerrResults tbody tr");
  const names = () => page.$$eval("#salesTerrResults tbody tr", (t) => t.map((r) => r.cells[0].textContent.trim()));
  const all = (await names()).length;
  await page.click("#salesFilterToggle");
  await page.selectOption("#terrFTrend", "declining");
  await page.waitForFunction((n) => { const r = document.querySelectorAll("#salesTerrResults tbody tr").length; return r > 0 && r < n; }, all);
  const shown = await names();
  assert.ok(shown.length >= 2 && shown.every((x) => /Declining|Negative|Gamma|Alpha/.test(x)), `only declining rows: ${shown}`);
  assert.match(await page.textContent("#salesScope"), /Trend: Declining vs year ago/);
  const calls1 = (await calls(page, "ei_sales_territory")).filter((c) => c.args.p_group === "region" || c.args.p_group === "godown");
  assert.ok(calls1.some((c) => c.args.p_export === true), "complete set requested for the filter");
  await page.click("#salesFilterReset");
  await page.waitForFunction((n) => document.querySelectorAll("#salesTerrResults tbody tr").length === n && !/Trend:/.test(document.querySelector("#salesScope")?.textContent || ""), all);
  assert.deepEqual(consoleErrors.filter((e) => !/favicon/.test(e)), []);
  await context.close();
});
