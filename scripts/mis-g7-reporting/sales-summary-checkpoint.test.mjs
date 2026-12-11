// Sales Performance > Summary checkpoint (owner-accepted design): headline card, three-panel row, Movers and Review, grouped leaderboards, quiet
// failure behaviour with a manual Retry only, period naming, the shared 12-month History request, phone layout and accessibility.
// Synthetic in-page Supabase only; no live writes.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { launchBrowser, openDashboard, startServer, calls, setHandler } from "../mis-c1/mis-harness.mjs";

const read = (f) => fs.readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");

test("static: retired Summary controls, Overview Sales insights and their styles are gone; no automatic timeout retry remains", () => {
  const js = read("public/shared/js/executive-mis-dashboard.js");
  const html = read("public/shared/executive-mis-dashboard.html");
  for (const gone of ["overviewInsightsHtml", "ovInsightsPeek", "OVINS", "data-ov-insights", "sumPeriodOptsHtml", "summaryMatchedHtml", "summaryContribHtml", "windowTotalsHtml", "lbControlsHtml", "leaderboardHtml", "salesLbDim", "lbDrill"]) assert.ok(!js.includes(gone), `${gone} is removed`);
  for (const gone of [".sd-kpis", ".sd-bars", ".sd-cell", ".sd-k ", ".ei-ovins", ".ei-insights-list", ".sd-treemap", ".sd-donut"]) assert.ok(!html.includes(gone), `${gone} style is removed`);
  assert.doesNotMatch(js, /One quiet retry/, "no automatic retry after a statement timeout (57014)");
  assert.match(js, /data-sales-retry="\$\{slot\}"/, "the quiet manual Retry stays");
  assert.match(js, /function histMonthlyArgs\(/, "Overview and Summary build the 12-month history request in one place");
  assert.match(js, /await sxCached\("ei_sales_history", histMonthlyArgs\(\), \{ force \}\)/, "Overview reads the shared cached History request");
  assert.match(js, /sumh: \(\) => \["ei_sales_history", histMonthlyArgs\(SX\.anchor\)\]/);
});
test("static: Summary drawing code adds no browser-side financial aggregation", () => {
  const js = read("public/shared/js/executive-mis-dashboard.js");
  const sd = js.slice(js.indexOf("// Summary headline:"), js.indexOf("const sumPeriod") > 0 ? js.indexOf("const sumPeriod") : undefined);
  assert.doesNotMatch(sd, /\.reduce\([^)]*(sales_value|contribution_pct)/);
});

const skip = process.env.MIS_C1_SKIP_BROWSER === "1";
const chromium = skip ? null : launchBrowser();
const srv = chromium ? await startServer() : null;
const browser = chromium ? await chromium.launch() : null;
const SK = skip || !browser ? "browser unavailable" : false;
test.after(async () => { await browser?.close(); srv?.server.close(); });
const open = (o = {}) => openDashboard(browser, srv.base, { lens: "sales", noWait: true, ...o });
const norm = (t) => t.replace(/\s+/g, " ").trim();
const settled = (page) => page.waitForFunction(() => { const d = document.querySelector("#salesSumDash"); return d && !d.querySelector(".sd-skel") && d.querySelector('[aria-label="Review"] .sd-list, [aria-label="Review"] .sd-quiet'); }, null, { timeout: 30000 });
const terr = async (page) => (await calls(page, "ei_sales_territory")).map((c) => c.args);

test("Summary: one headline card, three panels in a row, Movers and Review; no funnel; As of chip is the date picker", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440 });
  await settled(page);
  assert.equal(await page.$$eval("#salesSumDash .sd-sum .sd-stat", (e) => e.length), 3);
  assert.match(norm(await page.textContent("#salesSumDash .sd-hero")), /^Sales, month to date₹[\d.,]+( Cr| L)?.*YoY.*MoM/);
  assert.equal(await page.$$eval("#salesSumDash .sd-hero .sd-pill", (e) => e.length), 2);
  const labels = await page.$$eval("#salesSumDash .sd-sum .sd-stat .sd-stat-l span", (e) => e.map((x) => x.textContent));
  assert.deepEqual(labels, ["Purchasing customers", "Top product", "Best growth, top 6"], "the growth card names its scope: it is not a whole-business ranking");
  assert.deepEqual(await page.$$eval("#salesSumDash .sd-panel-title", (e) => e.map((x) => x.textContent)), ["Matched-period comparison", "Product performance", "Territory performance", "Movers vs last year", "Review"]);
  assert.equal(await page.$("#salesFilterToggle"), null, "the filter funnel is not on Summary");
  assert.equal(await page.$$eval("#salesScope #salesAnchor", (e) => e.length), 1, "the As of chip is the date picker");
  assert.equal(await page.getAttribute("#salesAnchor", "max"), "2026-11-24");
  assert.equal(await page.$("#salesSumDash .ei-state.error"), null, "no technical warning in the body");
  assert.equal(await page.$("#salesSumDash .lc-svg"), null, "the 12-month line lives on Overview; History owns the month-by-month columns");
  const cmp = await page.$$eval("#salesSumDash .sdc-row", (rows) => rows.map((r) => ({ label: r.querySelector(".sdc-l").textContent, dates: r.querySelector(".sdc-d").textContent, value: r.querySelector(".sdc-v").textContent, bar: !!r.querySelector(".sdc-bar i"), change: r.querySelector(".sdc-c").textContent.replace(/\s+/g, " ") })));
  assert.deepEqual(cmp.map((r) => r.label), ["This month", "Same days last month", "Same days last year"]);
  assert.ok(cmp.every((r) => /\d{2} \w{3} \d{4} to \d{2} \w{3} \d{4}/.test(r.dates)), "each period states its exact dates");
  assert.deepEqual(cmp.map((r) => r.bar), [true, true, false], "a bar only for a recorded value");
  assert.match(cmp[1].change, /14\.61%.*₹/, "server percentage with the absolute change"); assert.match(cmp[2].value, /No recorded sales/); assert.match(cmp[2].change, /No recorded sales/, "an unrecorded period has no change and is never zero");
  assert.ok(await page.$("#salesSumDash .sdc-list ~ .sd-cap a[href='#sales/history']"), "links to History for the month-by-month view");
  assert.equal(await page.$$eval("#salesSumDash .sd-panel[aria-label='Product performance'] .sd-ribbon", (e) => e.length), 1);
  const names = await page.$$eval("#salesSumDash .sd-panel[aria-label='Product performance'] .sd-rk-n", (e) => e.map((x) => x.textContent));
  assert.ok(names.length >= 1 && names.length <= 7);
  await context.close();
});

test("Summary requests: light, sequential, existing contracts only, no export, no hidden-view traffic, unfiltered", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440 });
  await settled(page);
  const names = (await calls(page)).map((c) => c.name).filter((n) => /^ei_sales_/.test(n));
  assert.deepEqual(names, ["ei_sales_dimensions", "ei_sales_comparison", "ei_sales_territory", "ei_sales_territory", "ei_sales_territory", "ei_sales_exceptions"], "Summary no longer requests the 12-month history");
  assert.deepEqual((await terr(page)).map((a) => [a.p_group, a.p_period, a.p_limit, a.p_export, JSON.stringify(a.p_filters), a.p_sort]), [["product", "mtd", 7, false, "{}", "value_desc"], ["selling_region", "mtd", 7, false, "{}", "value_desc"], ["all", "mtd", 1, false, "{}", "value_desc"]]);
  assert.equal((await calls(page, "ei_sales_history")).length, 0, "the matched-period comparison reads the comparison contract; no history request");
  assert.deepEqual((await calls(page, "ei_sales_comparison"))[0].args, { p_anchor: null, p_region: null, p_godown: null, p_product: null, p_sku: null, p_active_only: false, p_category: null, p_subcategory: null, p_group_id: null, p_subgroup: null });
  assert.deepEqual((await calls(page, "ei_sales_exceptions")).map((c) => c.args.p_limit), [1]);
  assert.equal((await calls(page, "ei_sales_window_totals")).length, 0, "the trailing-window totals are not requested by Summary");
  await context.close();
});

test("Territory grouping: Sales location and Customer classification headings, customer wording, one request per change", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440 });
  await settled(page);
  assert.equal(await page.inputValue("#salesSumTDim"), "selling_region", "Selling region is the default");
  assert.deepEqual(await page.$$eval("#salesSumTDim optgroup", (g) => g.map((x) => [x.label, [...x.querySelectorAll("option")].map((o) => o.textContent)])), [
    ["Sales location", ["Selling region", "Selling godown"]],
    ["Customer classification", ["Customer region", "Customer godown", "State", "District", "Area", "Debtor Type"]],
  ]);
  assert.deepEqual(await page.$$eval("#salesSumPDim option", (o) => o.map((x) => x.textContent)), ["Category", "Subcategory", "Group", "Subgroup", "Product", "SKU"]);
  const n = (await terr(page)).length;
  await page.selectOption("#salesSumTDim", "region");
  await page.waitForFunction((k) => window.__mis.calls.filter((c) => c.name === "ei_sales_territory").length === k + 1, n);
  assert.equal((await terr(page)).at(-1).p_group, "region");
  await page.selectOption("#salesSumPDim", "category");
  await page.waitForFunction((k) => window.__mis.calls.filter((c) => c.name === "ei_sales_territory").length === k + 2, n);
  assert.equal((await terr(page)).at(-1).p_group, "category");
  assert.equal((await calls(page, "ei_sales_comparison")).length, 1, "a grouping change refetches only its own panel");
  await context.close();
});

test("Period: YTD and Rolling 12 months are kept; non-MTD KPIs name their period; a timeout is quiet, not retried, and retries only on request", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440 });
  await settled(page);
  assert.deepEqual(await page.$$eval("#salesSumPeriod option", (o) => o.map((x) => x.value)), ["mtd", "ytd", "rolling_12"]);
  assert.deepEqual(await page.$$eval("#salesSumDash .sd-sum .sd-stat .sd-stat-l span", (e) => e.map((x) => x.textContent)), ["Purchasing customers", "Top product", "Best growth, top 6"], "month to date adds no suffix");
  await setHandler(page, "ei_sales_territory", () => ({ data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } }));
  const n = (await terr(page)).length;
  await page.selectOption("#salesSumPeriod", "ytd");
  await page.waitForFunction((k) => window.__mis.calls.filter((c) => c.name === "ei_sales_territory").length >= k + 3, n);
  await page.waitForFunction(() => document.querySelectorAll("#salesSumDash .sd-quiet").length >= 3);
  await page.waitForTimeout(1500);
  assert.equal((await terr(page)).length, n + 3, "exactly one request per panel after the period change: no automatic retry on SQLSTATE 57014");
  assert.deepEqual((await terr(page)).slice(n).map((a) => [a.p_group, a.p_period]), [["product", "ytd"], ["selling_region", "ytd"], ["all", "ytd"]]);
  assert.deepEqual(await page.$$eval("#salesSumDash .sd-sum .sd-stat .sd-stat-l span", (e) => e.map((x) => x.textContent)), ["Purchasing customers · YTD", "Top product · YTD", "Best growth, top 6 · YTD"]);
  assert.match(norm(await page.textContent("#salesSumDash [aria-label='Product performance']")), /Detailed comparison unavailable here\. See Territory or History\./);
  assert.equal(await page.$("#salesSumDash .ei-state.error"), null);
  await page.evaluate(() => { delete window.__mis.handlers.ei_sales_territory; });
  await page.click('#salesSumDash [aria-label="Product performance"] [data-sales-retry="lb"]');
  await page.waitForFunction(() => document.querySelectorAll('#salesSumDash [aria-label="Product performance"] .sd-rk-row').length >= 1);
  assert.equal((await terr(page)).length, n + 4, "the manual Retry sends one request");
  assert.match(norm(await page.textContent("[aria-label='Movers vs last year']")), /· YTD$/);
  await page.selectOption("#salesSumPeriod", "rolling_12");
  await page.waitForFunction(() => /Rolling 12 mo/.test(document.querySelector("#salesSumDash .sd-sum")?.textContent || ""));
  await context.close();
});

test("History: Overview and Summary share one cached 12-month monthly request", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440, lens: "overview", noWait: false });
  await page.waitForFunction(() => window.__mis.calls.some((c) => c.name === "ei_sales_history"));
  await page.evaluate(() => [...document.querySelectorAll("[role=tab]")].find((b) => b.textContent.trim() === "Sales Performance").click());
  await settled(page);
  assert.equal((await calls(page, "ei_sales_history")).length, 1, "identical request, answered from the cache");
  await context.close();
});

for (const width of [390, 320]) {
  test(`phone ${width}px: Summary stacks without overflow; every control is named and large enough`, { skip: SK }, async () => {
    const { page, context } = await open({ width, height: 900 });
    await settled(page);
    const m = await page.evaluate(() => {
      const de = document.documentElement, dash = document.querySelector("#salesSumDash");
      const controls = [...document.querySelectorAll("#salesSumDash select, #salesScope select, #salesScope input")];
      const infos = [...document.querySelectorAll("#salesSumDash .kpi-info-btn")];
      return {
        overflow: de.scrollWidth - de.clientWidth, cols: getComputedStyle(dash.querySelector(".sd-row2")).gridTemplateColumns.split(" ").length,
        unnamed: controls.filter((c) => !(c.getAttribute("aria-label") || (c.labels && c.labels.length))).map((c) => c.id),
        infoUnnamed: infos.filter((b) => !b.getAttribute("aria-label")).length, infoSmall: infos.filter((b) => b.getBoundingClientRect().width < 24 || b.getBoundingClientRect().height < 24).length,
        smallControls: controls.filter((c) => c.getBoundingClientRect().height < 24).map((c) => c.id), nInfos: infos.length,
      };
    });
    assert.ok(m.overflow <= 0, "no horizontal overflow"); assert.equal(m.cols, 1, "panels stack in one column");
    assert.deepEqual(m.unnamed, [], "every select and date input has an accessible name"); assert.equal(m.infoUnnamed, 0); assert.ok(m.nInfos >= 8);
    assert.equal(m.infoSmall, 0, "info buttons are at least 24 x 24 px"); assert.deepEqual(m.smallControls, []);
    await context.close();
  });
}

test("accessibility: info popover opens by keyboard and closes with Escape; tiles and rows carry text, not colour alone", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440 });
  await settled(page);
  await page.focus("#salesSumDash .sd-hero .kpi-info-btn"); await page.keyboard.press("Enter");
  await page.waitForSelector(".kpi-popover[role=dialog]");
  assert.match(norm(await page.textContent(".kpi-popover")), /Explanation.*Source date.*Calculation/);
  await page.keyboard.press("Escape"); await page.waitForFunction(() => !document.querySelector(".kpi-popover"));
  assert.ok((await page.$$eval("#salesSumDash .sd-rk-row", (r) => r.every((x) => /\d/.test(x.textContent) && x.getAttribute("title")))), "every ranked row states its value and share in text");
  assert.equal(await page.getAttribute("#salesSumDash .sd-ribbon", "aria-hidden"), "true", "the ribbon repeats the list and is hidden from assistive technology");
  await context.close();
});
// Server-resolved classification trail (ei_sales_territory classification_path), shared by the page tests below.
const CLS_ROWS = [["11", "Ayurveda", "Proprietary", "Enna / Thailam / Kuzhambu / Keram", 700000], ["10", "Ayurveda", "Classical", "Enna / Thailam / Kuzhambu / Keram", 500000], ["12", "Siddha", "Proprietary", "Arishtam / Asavam / Shuktham", 300000]];
const clsFixture = () => (o) => {
  const orig = window.__mis.fixtures.ei_sales_territory;
  window.__mis.handlers.ei_sales_territory = (a) => {
    const r = orig(a);
    if (!["group", "subgroup", "subcategory", "category"].includes(a.p_group)) return r;
    const total = 1500000;
    r.data.rows = o.map(([id, cat, sub, grp, v]) => ({ ...r.data.rows[0], key: id, label: grp, current: { ...r.data.rows[0].current, sales_value: v }, contribution_pct: Math.round((v / total) * 1000) / 10,
      category_id: 1, category_name: cat, subcategory_id: Number(id) + 100, subcategory_name: sub, group_id: Number(id), group_name: grp, subgroup_id: null, subgroup_name: null, classification_path: `${cat} · ${sub} · ${grp}` }));
    r.data.total = o.length; r.data.has_more = false;
    return r;
  };
};
const installCls = (page, rows = CLS_ROWS) => page.evaluate(`(${clsFixture().toString()})(${JSON.stringify(rows)})`);

test("Summary > Product performance shows the server's classification trail; repeated group names stay distinguishable, rendering needs no dimension lists", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440 });
  await settled(page);
  await page.evaluate(() => { window.__mis.handlers.ei_sales_dimensions = () => ({ data: null, error: { code: "57014", message: "timeout" } }); });
  await installCls(page);
  await page.selectOption("#salesSumPDim", "group");
  await page.waitForFunction(() => [...document.querySelectorAll("#salesSumDash .sd-rk-n")].some((e) => /Enna/.test(e.textContent)));
  const rows = await page.$$eval("#salesSumDash .sd-rk-n", (e) => e.map((x) => x.textContent.replace(/\s+/g, " ").trim()));
  assert.deepEqual(rows.slice(0, 3), ["Ayurveda · Proprietary · Enna / Thailam / Kuzhambu / Keram", "Ayurveda · Classical · Enna / Thailam / Kuzhambu / Keram", "Siddha · Proprietary · Arishtam / Asavam / Shuktham"]);
  assert.equal(await page.$$eval("#salesSumDash .sd-rk-n .sd-path", (e) => e.length), 3, "the parents are a muted prefix; the row's own name is unchanged");
  assert.deepEqual(await page.$$eval("#salesSumDash .sd-rk-n .sd-path", (e) => e.map((x) => x.textContent)), ["Ayurveda · Proprietary · ", "Ayurveda · Classical · ", "Siddha · Proprietary · "]);
  assert.match(await page.getAttribute("#salesSumDash .sd-rk-row", "title"), /^Ayurveda · Proprietary · Enna .*: ₹7,00,000/, "the tooltip carries the full path and the unchanged value");
  assert.deepEqual(await page.$$eval("#salesSumDash .sd-rk-v", (e) => e.slice(0, 3).map((x) => x.firstChild.textContent)), ["₹7.00 L", "₹5.00 L", "₹3.00 L"], "numbers are exactly the server's");
  await page.selectOption("#salesSumPDim", "category");
  await page.waitForFunction(() => document.querySelectorAll("#salesSumDash .sd-rk-n .sd-path").length === 0 || document.querySelector("#salesSumDash .sd-rk-n"));
  await context.close();
});

test("Summary > Product performance: classification metadata unavailable keeps the plain label and invents no hierarchy", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440 });
  await settled(page);
  await page.evaluate(`(${((o) => { const orig = window.__mis.fixtures.ei_sales_territory; window.__mis.handlers.ei_sales_territory = (a) => { const r = orig(a); if (a.p_group === "group") r.data.rows = r.data.rows.slice(0, 2).map((x, i) => ({ ...x, key: String(10 + i), label: "Enna / Thailam / Kuzhambu / Keram" })); return r; }; }).toString()})()`);
  await page.selectOption("#salesSumPDim", "group");
  await page.waitForFunction(() => [...document.querySelectorAll("#salesSumDash .sd-rk-n")].some((e) => /Enna/.test(e.textContent)));
  assert.equal(await page.$$eval("#salesSumDash .sd-rk-n .sd-path", (e) => e.length), 0);
  assert.equal((await page.$$eval("#salesSumDash .sd-rk-n", (e) => e.map((x) => x.textContent.trim()))).filter((t) => t === "Enna / Thailam / Kuzhambu / Keram").length, 2);
  await context.close();
});

test("Territory: classification grouping shows the trail, keeps the row key for drill-downs, and the CSV carries path and names; phone wraps without overflow", { skip: SK }, async () => {
  const { page, context } = await open({ width: 1440 });
  await settled(page);
  await installCls(page);
  await page.evaluate(() => { location.hash = "#sales/territory"; });
  await page.waitForSelector("#terrNavBtn");
  await page.click("#terrNavBtn"); await page.click('[data-terr-level="group"]');
  await page.waitForFunction(() => [...document.querySelectorAll("#salesTerrResults tbody tr")].some((e) => /Enna/.test(e.textContent)));
  const names = await page.$$eval("#salesTerrResults tbody tr td:first-child .terr-name, #salesTerrResults tbody tr td:first-child", (e) => e.map((x) => x.textContent.replace(/\s+/g, " ").trim()));
  assert.ok(names.some((t) => t.startsWith("Ayurveda · Proprietary · Enna")) && names.some((t) => t.startsWith("Ayurveda · Classical · Enna")));
  assert.deepEqual(await page.$$eval("#salesTerrResults [data-terr-row]", (e) => e.length > 0), true);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#salesExportBtn")]);
  const csv = fs.readFileSync(await dl.path(), "utf8");
  assert.match(csv, /Group,Key,Classification path,Category,Subcategory,Group,Subgroup,Sales value/);
  assert.match(csv, /"?Enna \/ Thailam \/ Kuzhambu \/ Keram"?,11,"?Ayurveda · Proprietary · Enna \/ Thailam \/ Kuzhambu \/ Keram"?,Ayurveda,Proprietary,"?Enna \/ Thailam \/ Kuzhambu \/ Keram"?,,700000/);
  assert.match(csv, /,10,"?Ayurveda · Classical · Enna/, "the key (identity) is the server's id, not the label");
  await context.close();
  const ph = await open({ width: 375, height: 800 });
  await settled(ph.page);
  await installCls(ph.page);
  await ph.page.selectOption("#salesSumPDim", "group");
  await ph.page.waitForFunction(() => [...document.querySelectorAll("#salesSumDash .sd-rk-n")].some((e) => /Enna/.test(e.textContent)));
  assert.ok(await ph.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "no horizontal overflow with the long trail");
  await ph.context.close();
});

test("classLabelParts: prefix only when the server path ends with the label; otherwise the label stands", async () => {
  const { classLabelParts, isClassGroup } = await import("../../public/shared/js/executive-intelligence-model.js");
  assert.deepEqual(classLabelParts({ label: "Keram", classification_path: "A · B · Keram" }), { prefix: "A · B · ", name: "Keram", path: "A · B · Keram" });
  assert.equal(classLabelParts({ label: "Keram" }).prefix, "");
  assert.equal(classLabelParts({ label: "Other", classification_path: "A · B · Keram" }).prefix, "", "a path that does not end in the label is not stitched");
  assert.equal(classLabelParts({ label: "Keram", classification_path: "Keram" }).prefix, "");
  assert.deepEqual(["category", "group", "product", "sku"].map(isClassGroup), [true, true, false, false]);
});
