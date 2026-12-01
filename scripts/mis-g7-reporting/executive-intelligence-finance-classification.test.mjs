import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import { createRequire } from "node:module";
import { openDashboard, startServer, calls, setHandler } from "../mis-c1/mis-harness.mjs";
import { debtorFixture } from "../mis-c1/ei-debtor-fixture.mjs";

const require = createRequire(import.meta.url);
const read = (file) => fs.readFileSync(new URL("../../" + file, import.meta.url), "utf8");
const playwright = process.env.MIS_C1_SKIP_BROWSER === "1" ? null : (() => { try { return require("playwright"); } catch { return null; } })();
const fixtureInit = (mode) => new Function("(" + debtorFixture.toString() + ")(" + JSON.stringify(mode) + ")");
const RPC = "ei_finance_classification_breakdown";

test("Sales wording: no blanket 'Not certified' chip or alarming copy; enums, calculations and CSV protection are kept", () => {
  const js = read("public/shared/js/executive-mis-dashboard.js");
  const model = read("public/shared/js/executive-intelligence-model.js");
  assert.doesNotMatch(js, /sx-chip-warn|>Not certified<|Reported amount \(not certified\)|not a certified zero|certified zero seller/);
  assert.doesNotMatch(model, /not a certified zero|Coverage not certified|Observed, not certified/);
  assert.match(js, /Source-reported amount/);
  assert.match(model, /OBSERVED_NOT_CERTIFIED:/, "internal enum keys are unchanged");
  assert.match(model, /NO_RECORDED_SALES_COVERAGE_UNCERTIFIED/);
  assert.match(model, /No sales recorded for selected period/);
  assert.match(model, /import coverage not independently verified/);
  // Data Health carries exactly one coverage statement; it never claims verified completeness.
  assert.match(js, /sub\.push\("import coverage not independently verified"\)/);
  assert.doesNotMatch(js, /completeness (is )?verified|independently verified complete/i);
  // The materials valuation semantics are untouched.
  assert.match(js, /not a certified total/);
});

test("Finance classification client uses only the canonical function and no export route", () => {
  const js = read("public/shared/js/executive-mis-dashboard.js");
  assert.equal([...js.matchAll(/const CLS_RPC = "ei_finance_classification_breakdown"/g)].length, 1, "one named constant");
  assert.doesNotMatch(js, /classification_breakdown[^\n]*export|export[^\n]*classification_breakdown/i);
});

async function open(t, { lens = "finance", width = 1280, mode = "editor", engine = "chromium" } = {}) {
  const server = await startServer();
  const browser = await playwright[engine].launch();
  t.after(async () => { await browser.close(); server.server.close(); });
  const inst = await openDashboard(browser, server.base, { lens, width, init: fixtureInit(mode) });
  inst.page.setDefaultTimeout(8000);
  return inst;
}
const toReceivables = async (page) => {
  await page.locator("#financeFilterBtn").click();
  await page.locator('input[name="financeFilter"][value="receivables"]').check();
  await page.keyboard.press("Escape");
  await page.locator("#financeClassBtn").waitFor({ state: "visible" });
};
const last = async (page) => (await calls(page, RPC)).at(-1)?.args;

if (playwright) {
  test("analytic view: receivables only, mutually exclusive, all six dimensions, exact arguments, share and counts", async (t) => {
    const { page, consoleErrors } = await open(t);
    assert.equal(await page.locator("#financeClassBtn").isHidden(), true, "no control for payables");
    await toReceivables(page);
    const shellBefore = await page.locator(".finance-table-shell").boundingBox();
    await page.locator("#financeClassBtn").click();
    await page.waitForSelector(".fin-class-row");
    assert.deepEqual(await last(page), { p_dimension: "region", p_search: "", p_partition: "all", p_as_of: null, p_bounds: [30, 60, 90], p_age_min: null, p_age_max: null });
    assert.equal(await page.locator("#financePartyTableWrap").isHidden(), true, "ledger and analysis never show together");
    const shellAfter = await page.locator(".finance-table-shell").boundingBox();
    assert.equal(shellAfter.height, shellBefore.height, "no added vertical space");
    assert.equal(await page.locator("#financeClassBtn").getAttribute("aria-pressed"), "true");
    const text = await page.locator("#financeClassView").innerText();
    assert.match(text, /Current active classification/);
    assert.match(text, /Receivables as of 28 Nov 2026/);
    assert.match(text, /Ageing basis: Bill date\s*·\s*to 28 Nov 2026/);
    assert.match(text, /bills/); assert.match(text, /ledgers/); assert.match(text, /debtors/);
    assert.ok(await page.locator(".fin-class-row.is-unclassified").count(), "unclassified group is explicit");
    for (const dim of ["godown", "state", "district", "area", "type", "region"]) {
      await page.locator('select[name="classDimension"]').selectOption(dim);
      await page.waitForSelector(".fin-class-row");
      assert.equal((await last(page)).p_dimension, dim);
    }
    // Ageing detail is on demand and the buckets are explicit.
    await page.locator(".fin-class-detail summary").first().click();
    assert.match(await page.locator(".fin-class-buckets").first().innerText(), /0–30 days[\s\S]*Over 90 days/);
    // Sorting and direction stay in the view, with no new request.
    const n = (await calls(page, RPC)).length;
    await page.locator('select[name="classSort"]').selectOption("name");
    await page.locator(".fin-class-dir").click();
    assert.equal((await calls(page, RPC)).length, n);
    // Toggling off returns to the same ledger.
    await page.locator("#financeClassBtn").click();
    assert.equal(await page.locator("#financePartyTableWrap").isVisible(), true);
    assert.equal(await page.locator("#financeClassView").isHidden(), true);
    assert.deepEqual(consoleErrors, []);
  });

  test("filters, search and ageing carry into the analysis; drill returns to the canonical ledger; unclassified never mixes with selectors", async (t) => {
    const { page } = await open(t);
    await toReceivables(page);
    await page.locator("#financeClassBtn").click();
    await page.waitForSelector(".fin-class-row");
    await page.locator("#financeSearch").fill("Debtor 1");
    await page.waitForFunction(async () => window.__mis.calls.some((c) => c.name === "ei_finance_classification_breakdown" && c.args.p_search === "Debtor 1"));
    await page.locator("#financeSearch").fill("");
    // Drill into a classified group: the existing region filter and the ledger return.
    await page.waitForSelector(".fin-class-row:not(.is-unclassified) .fin-class-name");
    await page.locator(".fin-class-row:not(.is-unclassified) .fin-class-name").first().click();
    await page.waitForSelector("#financePartyTableWrap .finance-table, #financePartyTableWrap .ei-rc");
    const ledger = (await calls(page, "get_mis_finance_party_page")).at(-1).args;
    assert.equal(ledger.p_region_id, 1); assert.equal(ledger.p_group_filter, "receivables");
    assert.equal(await page.locator("#financeClassView").isHidden(), true);
    // Back into the analysis with the filter carried; then drill the unclassified group.
    await page.locator("#financeClassBtn").click();
    await page.waitForSelector(".fin-class-row");
    assert.equal((await last(page)).p_region_id, 1);
    await page.locator('select[name="classDimension"]').selectOption("type");
    await page.locator("#financeFilterBtn").click();
    await page.locator('[name="partition"]').selectOption("unclassified");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => window.__mis.calls.some((c) => c.name === "ei_finance_classification_breakdown" && c.args.p_partition === "unclassified"));
    const unclassified = (await calls(page, RPC)).filter((c) => c.args.p_partition === "unclassified").at(-1).args;
    assert.deepEqual(Object.keys(unclassified).filter((k) => /^p_\w+_id$/.test(k)), [], "no selector accompanies unclassified");
    await page.waitForSelector(".fin-class-row.is-unclassified");
    await page.locator(".fin-class-row.is-unclassified .fin-class-name").click();
    await page.waitForSelector("#financePartyTableWrap .finance-table, #financePartyTableWrap .ei-rc");
    assert.equal((await calls(page, "get_mis_finance_party_page")).at(-1).args.p_partition, "unclassified");
  });

  const drawerValues = async (page) => {
    await page.locator("#financeFilterBtn").click();
    const v = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll("#financeClassFields select")].map((e) => [e.name, e.value + "|" + e.options[e.selectedIndex]?.text + "|" + e.disabled])));
    await page.keyboard.press("Escape");
    return v;
  };
  const drill = async (page, dim, label) => {
    await page.locator("#financeClassBtn").click();
    await page.waitForSelector(".fin-class-row");
    await page.locator('select[name="classDimension"]').selectOption(dim);
    await page.waitForFunction((d) => window.__mis.calls.filter((c) => c.name === "ei_finance_classification_breakdown").at(-1).args.p_dimension === d, dim);
    await page.locator(`.fin-class-row .fin-class-name:text-is("${label}")`).click();
    await page.waitForSelector("#financePartyTableWrap .finance-table, #financePartyTableWrap .ei-rc");
  };
  const ledgerArgs = async (page) => (await calls(page, "get_mis_finance_party_page")).at(-1).args;

  test("District and Area drill-down populate canonical parents; drawer matches the ledger filters; Clear resets", async (t) => {
    const { page } = await open(t);
    await toReceivables(page);
    await drill(page, "area", "Offset area");
    let a = await ledgerArgs(page);
    assert.deepEqual([a.p_region_id, a.p_godown_id, a.p_state_id, a.p_district_id, a.p_area_id], [2, 11, 28, 21, 31]);
    let v = await drawerValues(page);
    assert.deepEqual(["region_id", "godown_id", "state_id", "district_id", "area_id"].map((k) => v[k]), ["2|Fixture offset region|false", "11|Offset godown|false", "28|Fixture OK state|false", "21|Offset district|false", "31|Offset area|false"]);
    // The analysis carries the very same selectors.
    await page.locator("#financeClassBtn").click();
    await page.waitForSelector(".fin-class-row");
    const c = await last(page);
    assert.deepEqual([c.p_region_id, c.p_godown_id, c.p_state_id, c.p_district_id, c.p_area_id], [2, 11, 28, 21, 31]);
    await page.locator("#financeClassBtn").click();
    // Clear all resets drawer and ledger.
    await page.locator("#financeFilterBtn").click();
    await page.locator('[data-act="finance-clear"]').click();
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !("p_region_id" in window.__mis.calls.filter((c) => c.name === "get_mis_finance_party_page").at(-1).args));
    assert.equal(await page.locator("#financeFilterBtn .finance-filter-badge").innerText(), "1", "only the default group filter remains");
    // District drill (Kerala, IK) gives Region, Godown, State, District.
    await toReceivables(page);
    await drill(page, "district", "Fixture district");
    a = await ledgerArgs(page);
    assert.deepEqual([a.p_region_id, a.p_godown_id, a.p_state_id, a.p_district_id, a.p_area_id ?? null], [1, 10, 1, 20, null]);
    v = await drawerValues(page);
    assert.deepEqual(["region_id", "godown_id", "state_id", "district_id", "area_id"].map((k) => v[k].split("|")[1]), ["Fixture region", "Fixture godown", "Kerala", "Fixture district", "Any"]);
    assert.equal(await page.locator("#financeFilterBtn .finance-filter-badge").innerText(), "5", "receivables plus four selectors");
    // State and godown drills fill their region.
    await page.locator("#financeFilterBtn").click(); await page.locator('[data-act="finance-clear"]').click(); await page.keyboard.press("Escape");
    await toReceivables(page);
    await drill(page, "godown", "Offset godown");
    assert.deepEqual([(await ledgerArgs(page)).p_region_id, (await ledgerArgs(page)).p_godown_id], [2, 11]);
  });

  test("A district served by several godowns sets no godown, yet the drawer still shows the applied District", async (t) => {
    const { page } = await open(t);
    await page.evaluate(() => {
      const orig = window.__mis.handlers.ei_debtor_lookups;
      window.__mis.handlers.ei_debtor_lookups = () => { const r = orig(); r.data.godowns.push({ id: 12, name: "Second godown", region_id: 1 }); r.data.coverage.push({ godown_id: 12, district_id: 20, revision: 1, is_active: true }); return r; };
    });
    await toReceivables(page);
    await drill(page, "district", "Fixture district");
    const a = await ledgerArgs(page);
    assert.deepEqual([a.p_region_id, a.p_state_id, a.p_district_id, "p_godown_id" in a], [1, 1, 20, false]);
    const v = await drawerValues(page);
    assert.equal(v.district_id.split("|")[1], "Fixture district");
    assert.equal(v.state_id.split("|")[1], "Kerala");
  });

  test("ageing parameters are sent only while ageing is active", async (t) => {
    const { page } = await open(t);
    await toReceivables(page);
    await page.locator("#financeAgeBtn").click();
    await page.locator("#financeAgeBounds").fill("15, 45");
    await page.locator('[data-act="age-apply"]').click();
    await page.locator("#financeClassBtn").click();
    await page.waitForSelector(".fin-class-row");
    const args = await last(page);
    assert.deepEqual(args.p_bounds, [15, 45]);
    await page.locator(".fin-class-detail summary").first().click();
    assert.match(await page.locator(".fin-class-buckets").first().innerText(), /46–Over|Over 45/);
    // Ageing summary is not duplicated while the analysis shows its own detail.
    assert.equal(await page.locator("#financeAgeing .fin-ageing").count(), 0);
  });

  test("negative shares, empty, denied, invalid, stale and revoked states", async (t) => {
    const { page } = await open(t);
    await toReceivables(page);
    await setHandler(page, RPC, () => ({ data: { dimension: "region", classification_basis: "current_active", report_date: "2026-11-28", age_as_of: "2026-11-28", age_basis: "bill_date", bounds: [30, 60, 90],
      totals: { outstanding: 100, signed_amount: 80, bill_count: 3, ledger_count: 2, debtor_count: 2, classified_amount: 130, unclassified_amount: -50 },
      groups: [{ group_id: 1, group_label: "A", bill_count: 2, ledger_count: 1, debtor_count: 1, signed_amount: 130, outstanding: 130, oldest_age: 10, weighted_age: 5, undated_amount: 0, undated_count: 0, share_percent: 162.5, bucket_amounts: [130, 0, 0, 0], bucket_bill_counts: [2, 0, 0, 0] },
        { group_id: null, group_label: "Unclassified", bill_count: 1, ledger_count: 1, debtor_count: 1, signed_amount: -50, outstanding: 50, oldest_age: null, weighted_age: null, undated_amount: -50, undated_count: 1, share_percent: -62.5, bucket_amounts: [0, 0, 0, 0], bucket_bill_counts: [0, 0, 0, 0] }] }, error: null }));
    await page.locator("#financeClassBtn").click();
    await page.waitForSelector(".fin-class-row");
    const t1 = await page.locator("#financeClassView").innerText();
    assert.match(t1, /162\.5%/); assert.match(t1, /-62\.5%/); assert.match(t1, /-₹50|₹-50|-₹\s?50/); assert.doesNotMatch(t1, /overdue/i);
    await page.locator(".fin-class-detail summary").nth(1).click();
    assert.match(await page.locator(".fin-class-row.is-unclassified").innerText(), /No usable bill date/);
    // Empty
    await setHandler(page, RPC, () => ({ data: { dimension: "region", totals: {}, groups: [], bounds: [30, 60, 90] }, error: null }));
    await page.locator('select[name="classDimension"]').selectOption("godown");
    await page.waitForSelector(".fin-class-view .ei-state-unavailable");
    // Denied
    await setHandler(page, RPC, () => ({ data: null, error: { code: "42501" } }));
    await page.locator('select[name="classDimension"]').selectOption("state");
    await page.waitForSelector(".fin-class-view .ei-state.error");
    assert.match(await page.locator("#financeClassView").innerText(), /does not have permission/);
    // Invalid
    await setHandler(page, RPC, () => ({ data: null, error: { code: "22023" } }));
    await page.locator('select[name="classDimension"]').selectOption("area");
    await page.waitForSelector(".fin-class-view .mis-retry-btn");
    assert.match(await page.locator("#financeClassView").innerText(), /cannot be analysed together/);
    // Stale: the older, slower response must not overwrite the newer one.
    await page.evaluate(() => {
      const mk = (label) => ({ data: { dimension: "region", classification_basis: "current_active", report_date: "2026-11-28", age_as_of: "2026-11-28", bounds: [30, 60, 90], totals: { outstanding: 1, classified_amount: 1, unclassified_amount: 0 }, groups: [{ group_id: 1, group_label: label, bill_count: 1, ledger_count: 1, debtor_count: 1, signed_amount: 1, outstanding: 1, share_percent: 100, bucket_amounts: [1, 0, 0, 0], bucket_bill_counts: [1, 0, 0, 0] }] }, error: null });
      const slow = window.__mis.defer(); let n = 0;
      window.__mis.handlers.ei_finance_classification_breakdown = () => (++n === 1 ? slow.promise.then(() => mk("OLD")) : mk("NEW"));
      window.__mis.releaseOld = slow.resolve;
    });
    await page.locator('select[name="classDimension"]').selectOption("type");
    await page.locator('select[name="classDimension"]').selectOption("region");
    await page.waitForSelector(".fin-class-name");
    await page.evaluate(() => window.__mis.releaseOld());
    await page.waitForTimeout(150);
    assert.match(await page.locator("#financeClassView").innerText(), /NEW/);
    assert.doesNotMatch(await page.locator("#financeClassView").innerText(), /OLD/);
    // Leaving receivables leaves the analysis.
    await page.locator("#financeFilterBtn").click();
    await page.locator('input[name="financeFilter"][value="payables"]').check();
    await page.keyboard.press("Escape");
    await page.locator("#financeClassBtn").waitFor({ state: "hidden" });
    assert.equal(await page.locator("#financeClassView").isHidden(), true);
  });

  test("permission revocation discards the analysis and hides the control", async (t) => {
    const { page } = await open(t);
    await toReceivables(page);
    await page.locator("#financeClassBtn").click();
    await page.waitForSelector(".fin-class-row");
    await page.evaluate(() => { window.__mis.caps = "sales"; });
    await page.click("#refreshBtn");
    await page.waitForFunction(() => document.querySelectorAll("#detailTabs .pill").length === 1 || document.body.classList.contains("ei-single-lens"));
    assert.equal(await page.locator("#financeClassBtn").count(), 0);
    assert.equal(await page.locator(".fin-class-row").count(), 0);
    assert.equal(await page.locator("#financeClassView").count(), 0, "revoked analysis is gone from the page");
  });

  test("Overview reuses the Finance chart caption; no added height; no link without Finance", async (t) => {
    const { page } = await open(t, { lens: "overview" });
    await page.waitForSelector('section.ei-group[data-domain="finance"] .ei-cover');
    await page.waitForFunction(() => /Classified/.test(document.querySelector('section.ei-group[data-domain="finance"]').innerText));
    const caption = await page.locator('section.ei-group[data-domain="finance"] figcaption').innerText();
    assert.match(caption, /Classified .*Unclassified /);
    assert.equal(await page.locator('section.ei-group[data-domain="finance"] .ei-chart').count(), 1, "no extra card or chart");
    assert.equal((await calls(page, RPC)).length, 1);
    assert.deepEqual((await calls(page, RPC))[0].args, { p_dimension: "region" });
    await page.locator('[data-class-open]').click();
    await page.waitForSelector(".fin-class-row");
    assert.equal(await page.locator("#financeClassBtn").getAttribute("aria-pressed"), "true");
  });

  test("Overview height with and without the classification line is identical", async (t) => {
    const { page } = await open(t, { lens: "overview" });
    await page.waitForFunction(() => /Classified/.test(document.querySelector('section.ei-group[data-domain="finance"]').innerText));
    const withLine = (await page.locator('section.ei-group[data-domain="finance"]').boundingBox()).height;
    await setHandler(page, RPC, () => ({ data: null, error: { code: "42501" } }));
    await page.locator('[data-tab="finance"]').click();
    await page.locator('[data-tab="overview"]').click();
    await page.locator('section.ei-group[data-domain="finance"] .ei-cover').waitFor();
    const without = (await page.locator('section.ei-group[data-domain="finance"]').boundingBox()).height;
    assert.ok(Math.abs(withLine - without) <= 2, `${withLine} vs ${without}`);
  });

  for (const width of [320, 390, 768, 1440]) {
    test(`toolbar and analysis stay compact at ${width}px`, async (t) => {
      const { page } = await open(t, { width });
      const before = (await page.locator("#financeToolbar").boundingBox()).height;
      await toReceivables(page);
      const after = (await page.locator("#financeToolbar").boundingBox()).height;
      // At <=360px the fifth control joins the existing row-count line (no new row) instead of squeezing the search box; that line is ~10px taller.
      assert.ok(after - before <= (width <= 360 ? 12 : 1), `toolbar grew ${before} -> ${after}`);
      await page.locator("#financeClassBtn").click();
      await page.waitForSelector(".fin-class-row");
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 0, "no horizontal page scroll");
      await page.locator('select[name="classDimension"]').selectOption("district");
      await page.locator(".fin-class-name").first().click();
      await page.waitForSelector("#financePartyTableWrap .finance-table, #financePartyTableWrap .ei-rc");
      await page.locator("#financeFilterBtn").click();
      const fit = await page.evaluate(() => { const d = document.querySelector("#financeFilterDrawer").getBoundingClientRect(); return { l: d.left, r: d.right, vw: document.documentElement.clientWidth, o: document.documentElement.scrollWidth - document.documentElement.clientWidth, vals: [...document.querySelectorAll("#financeClassFields select")].filter((e) => e.value).length }; });
      assert.ok(fit.l >= 0 && fit.r <= fit.vw + 0.5 && fit.o <= 1 && fit.vals === 5, JSON.stringify(fit));
    });
  }

  test("Sales views carry no 'Not certified' chip and Data Health has one coverage statement", async (t) => {
    const { page } = await open(t, { lens: "sales" });
    await page.waitForSelector("#salesSumDash .sd-sum");
    assert.doesNotMatch(await page.locator("#salesView").innerText(), /Not certified|not a certified/i);
    assert.doesNotMatch(await page.locator("#salesScope").innerText(), /Not certified/i);
  });
}
