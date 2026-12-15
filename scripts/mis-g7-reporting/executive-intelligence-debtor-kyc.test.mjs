import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import vm from "node:vm";
import { createRequire } from "node:module";
import { openDashboard, startServer, calls, setHandler } from "../mis-c1/mis-harness.mjs";
import { debtorFixture } from "../mis-c1/ei-debtor-fixture.mjs";

const require = createRequire(import.meta.url);
const sources = new URL("../../public/shared/js/", import.meta.url);
const readSource = (file) => fs.readFileSync(new URL(file, sources), "utf8");
const contract = await import("data:text/javascript;base64," + Buffer.from(readSource("ei-debtor-contract.js")).toString("base64"));
const browserDisabled = process.env.MIS_C1_SKIP_BROWSER === "1";
const playwright = browserDisabled ? null : (() => { try { return require("playwright"); } catch { return null; } })();
const widths = [320, 375, 390, 414, 430, 768, 1440];

test("classification paths and roles use independent, exact named arguments", () => {
  const { classificationArgs, changeClassification, roleAccess } = contract;
  assert.deepEqual(classificationArgs({ partition: "all" }), {});
  assert.deepEqual(classificationArgs({ partition: "classified", region_id: "1", type_id: "4" }), { p_partition: "classified", p_region_id: 1, p_type_id: 4 });
  assert.deepEqual(classificationArgs({ partition: "unclassified", region_id: "1" }), { p_partition: "unclassified" });
  const full = { region_id: "1", godown_id: "2", state_id: "7", district_id: "3", area_id: "4", type_id: "5" };
  assert.deepEqual(changeClassification(full, "godown_id", "6"), { ...full, godown_id: "6", district_id: null, area_id: null });
  assert.deepEqual(changeClassification(full, "state_id", "8"), { ...full, state_id: "8", district_id: null, area_id: null });
  assert.deepEqual(changeClassification(full, "region_id", "9"), { region_id: "9", godown_id: null, state_id: null, district_id: null, area_id: null, type_id: "5" });
  assert.deepEqual(classificationArgs({ partition: "all", region_id: "2", state_id: "28" }), { p_region_id: 2, p_state_id: 28 });
  const lookups = { regions: [{ id: 1, code: "IK" }, { id: 2, code: "OK" }], states: [{ id: 5, region_id: 1, state_name: "Kerala", is_active: true }, { id: 6, region_id: 2, is_active: true }] };
  assert.equal(contract.changeClassification({}, "region_id", "1", lookups, true).state_id, 5);
  assert.equal(contract.changeClassification({ state_id: 5 }, "region_id", "2", lookups, true).state_id, null);
  assert.deepEqual(contract.classificationOptions({ ...lookups, districts: [{ id: 1, region_id: 2, state_id: 6, is_active: true }, { id: 2, region_id: 2, state_id: 9, is_active: true }], coverage: [{ godown_id: 3, district_id: 1, is_active: true }, { godown_id: 3, district_id: 2, is_active: true }] }, "district_id", { region_id: "2", godown_id: "3", state_id: "6" }).map((row) => row.id), [1]);
  const roles = [{ target: "role:ei-debtor-commercial", can_view: false, can_edit: true }];
  assert.deepEqual(roleAccess(roles, "role:ei-debtor-commercial"), { view: true, edit: true });
  assert.deepEqual(roleAccess(roles, "role:ei-debtor-kyc"), { view: false, edit: false });
});

test("bill export restarts mixed snapshots and rejects duplicate IDs", async () => {
  const offsets = [];
  const bill = (bill_id, report_date) => ({ bill_id, report_date });
  const scope = { p_partition: "unclassified", p_group_filter: "receivables" };
  const sent = { ...scope, p_export: true }; // every dedicated export page asks for the Export right
  const result = await contract.collectBillPages(async (name, args) => {
    assert.equal(name, "get_mis_finance_bill_page");
    const { p_offset, p_limit, ...rest } = args;
    assert.equal(p_limit, 500);
    assert.deepEqual(rest, sent);
    offsets.push(p_offset);
    const report = offsets.length === 1 ? "2026-11-27" : "2026-11-28";
    return { rows: [bill(p_offset + 1, report)], total_rows: 2, groups: [{ bill_count: 2 }] };
  }, scope);
  assert.deepEqual(offsets, [0, 1, 0, 1]);
  assert.equal(result.date, "2026-11-28");
  assert.deepEqual(result.rows.map((row) => row.bill_id), [1, 2]);
  await assert.rejects(contract.collectBillPages(async () => ({
    rows: [bill(1, "2026-11-28"), bill(1, "2026-11-28")], total_rows: 2, groups: [],
  }), scope), /snapshot changed/);
});

test("PWA serves new exact asset versions with old cache present", async () => {
  const page = "/shared/executive-mis-dashboard.html";
  const assets = ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-prodalerts-15&stock=20261211&kyc=20261215e", "/shared/js/executive-intelligence-model.js?ei-r8=23", "/shared/js/ei-capabilities.js?ei-r8=2",
    "/shared/js/ei-debtor-contract.js?kyc=4", "/shared/js/ei-debtor-workspace.js?kyc=11", "/shared/js/debtor-kyc-workbench.js?v=20261215-kyc11", "/shared/js/debtor-kyc-access.js?v=20261215-kyc11", "/shared/js/debtor-kyc-model.js?v=20261215-kyc11", "/shared/js/debtor-kyc-masters.js?v=20261215-kyc11", "/shared/js/debtor-kyc-commercial.js?v=20261215-kyc11", "/shared/js/debtor-kyc-audit.js?v=20261215-kyc11", "/shared/js/debtor-kyc-ui.js?v=20261215-kyc11", "/shared/js/debtor-kyc-identity.js?v=20261215-kyc11", "/shared/js/debtor-kyc-overview.js?v=20261215-kyc11", "/shared/js/debtor-kyc-overview-model.js?v=20261215-kyc11"];
  const kyc6 = ["workbench", "access", "model", "masters", "commercial", "audit", "ui", "identity"].map((m) => [`/shared/js/debtor-kyc-${m}.js?v=20261214-kyc6`, { value: "kyc6 release (v6.7.0)" }]);
  const kyc7 = ["workbench", "overview", "overview-model"].map((m) => [`/shared/js/debtor-kyc-${m}.js?v=20261215-kyc7`, { value: "kyc7 preview" }]);
  const kyc8 = ["workbench", "overview", "overview-model", "ui", "model"].map((m) => [`/shared/js/debtor-kyc-${m}.js?v=20261215-kyc8`, { value: "kyc8 preview" }]);
  const kyc9 = ["workbench", "overview", "overview-model", "ui", "model"].map((m) => [`/shared/js/debtor-kyc-${m}.js?v=20261215-kyc9`, { value: "kyc9 preview" }]);
  const kyc10 = ["workbench", "overview", "overview-model", "ui", "model"].map((m) => [`/shared/js/debtor-kyc-${m}.js?v=20261215-kyc10`, { value: "kyc10 preview" }]);
  const cache = new Map([...kyc6, ...kyc7, ...kyc8, ...kyc9, ...kyc10, ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-prodalerts-15&stock=20261211&kyc=20261214b", { value: "kyc6 release (v6.7.0)" }], ["/shared/js/ei-capabilities.js?ei-r8=1", { value: "previous release" }], ["/shared/js/debtor-kyc-workbench.js?v=20261212-kyc3", { value: "PR #609 previous preview" }], ["/shared/js/debtor-kyc-access.js?v=20261212-kyc3", { value: "PR #609 previous preview" }], ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-prodalerts-15&stock=20261211&kyc=20261212c", { value: "PR #609 previous preview" }], [["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-prodalerts-15&stock=20261211&kyc=20261212", { value: "PR #609 first preview" }], ["/shared/js/debtor-kyc-workbench.js?v=20261212-kyc", { value: "PR #609 first preview" }], ["/shared/js/debtor-kyc-model.js?v=20261212-kyc", { value: "PR #609 first preview" }], ["/shared/js/debtor-kyc-access.js?v=20261212-kyc", { value: "PR #609 first preview" }], "/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-prodalerts-15&stock=20261211", { value: "previous production release" }], ["/shared/js/ei-debtor-workspace.js?kyc=9", { value: "previous production release" }], ["/shared/js/ei-debtor-workspace.js?kyc=10", { value: "PR #609 previous preview" }], ["/shared/js/debtor-kyc-workbench.js?v=20261212-kyc2", { value: "PR #609 previous preview" }], ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-prodalerts-15", { value: "prior production alerts release" }], ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-stock-2", { value: "prior stock preview" }], ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-shell-11", { value: "previous preview" }], ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-shell-10", { value: "previous release" }], ["/shared/js/executive-intelligence-model.js?ei-r8=17", { value: "previous release" }], ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-shell-9", { value: "previous preview" }], ["/shared/js/executive-intelligence-model.js?ei-r8=16", { value: "previous preview" }], ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-shell-8", { value: "previous release" }], ["/shared/js/executive-intelligence-model.js?ei-r8=15", { value: "previous release" }], ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-shell-7", { value: "previous preview" }], ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-shell-6", { value: "previous release" }], ["/shared/js/executive-intelligence-model.js?ei-r8=14", { value: "previous release" }], ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-shell-5", { value: "previous release" }], ["/shared/js/executive-intelligence-model.js?ei-r8=13", { value: "previous release" }], ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-shell-4", { value: "previous preview" }], ["/shared/js/executive-intelligence-model.js?ei-r8=12", { value: "previous preview" }], ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-shell-1", { value: "previous release" }], ["/shared/js/executive-intelligence-model.js?ei-r8=9", { value: "previous release" }], ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-shell-2", { value: "previous release" }], ["/shared/js/executive-intelligence-model.js?ei-r8=10", { value: "previous release" }], ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-kyc-7", { value: "previous preview" }],
    ["/shared/js/ei-debtor-workspace.js?kyc=3", { value: "previous preview" }],
    ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-kyc-2", { value: "prior modal preview" }],
    ["/shared/js/ei-debtor-workspace.js?kyc=2", { value: "prior modal preview" }],["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-kyc-1", { value: "prior preview" }],
    ["/shared/js/ei-debtor-workspace.js?kyc=1", { value: "prior preview" }],["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-n1-20261127", { value: "old" }],
    ["/shared/js/executive-intelligence-model.js?ei-r8=2", { value: "old" }]]);
  const fetches = [];
  let onFetch;
  const response = (value) => ({ ok: true, value, clone() { return response(value); } });
  vm.runInNewContext(fs.readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8"), {
    self: { addEventListener(name, fn) { if (name === "fetch") onFetch = fn; } },
    location: { origin: "https://fixture.invalid" }, URL,
    fetch: async (r) => { fetches.push(r.key); return response(r.key); },
    caches: { match: async (r) => cache.get(r.key), open: async () => ({ put: async (r, data) => cache.set(r.key, data) }) },
  });
  const get = (key, mode) => new Promise((resolve) => onFetch({
    request: { url: "https://fixture.invalid" + key, method: "GET", key, mode, headers: new Map() },
    respondWith: (value) => resolve(value),
  }));
  const html = fs.readFileSync(new URL("../../public" + page, import.meta.url), "utf8");
  assert.ok(html.includes(assets[0].split("/").at(-1).replaceAll("&", "&amp;")));
  for (const asset of assets.slice(1)) assert.ok((readSource("executive-mis-dashboard.js") + readSource("debtor-kyc-workbench.js") + readSource("debtor-kyc-commercial.js") + readSource("debtor-kyc-masters.js") + readSource("debtor-kyc-overview.js")).includes(asset.split("/").at(-1)));
  assert.equal((await get(page, "navigate")).value, page);
  for (const asset of assets) {
    assert.equal((await get(asset)).value, asset);
    assert.equal((await get(asset)).value, asset);
  }
  assert.deepEqual(fetches, [page, ...assets]);
  // Upgrade from kyc6: the populated kyc6 entries stay untouched in the old cache and are never returned for a kyc11 request.
  for (const [key, entry] of kyc6) assert.equal(entry.value, "kyc6 release (v6.7.0)", key);
  for (const [key, entry] of kyc7) assert.equal(entry.value, "kyc7 preview", key);
  for (const [key, entry] of kyc8) assert.equal(entry.value, "kyc8 preview", key);
  for (const [key, entry] of kyc9) assert.equal(entry.value, "kyc9 preview", key);
  for (const [key, entry] of kyc10) assert.equal(entry.value, "kyc10 preview", key);
  for (const asset of assets.filter((a) => /kyc11|kyc=20261215e/.test(a))) { assert.notEqual(cache.get(asset).value, "kyc6 release (v6.7.0)", asset); assert.notEqual(cache.get(asset).value, "kyc7 preview", asset); assert.notEqual(cache.get(asset).value, "kyc8 preview", asset); assert.notEqual(cache.get(asset).value, "kyc9 preview", asset); assert.notEqual(cache.get(asset).value, "kyc10 preview", asset); }
});

function fixtureInit(mode) {
  return new Function("(" + debtorFixture.toString() + ")(" + JSON.stringify(mode) + ")");
}
const last = async (page, name) => (await calls(page, name)).at(-1)?.args;
const command = (page, name) => page.getByRole("button", { name, exact: true });
const visibleDialog = (page) => page.locator("dialog[open]").last();
const fillReason = (page, value = "Fixture validation") => visibleDialog(page).getByLabel("Reason", { exact: true }).fill(value);
const profile = (page) => command(page, "Fixture Debtor 1").first().click();

async function checkDrawerType(drawer) {
  const type = await drawer.evaluate((el) => {
    const size = (selector) => {
      const element = el.querySelector(selector);
      return element ? parseFloat(getComputedStyle(element).fontSize) : null;
    };
    return { heading: size(".ei-drawer-title"), label: size(".ei-field"), select: size("select"), option: size("option"), action: size(".ei-ctl") };
  });
  assert.ok(type.heading >= type.select);
  assert.ok(type.label <= type.select);
  assert.ok(type.select <= 14);
  assert.ok(type.option <= 14);
  if (type.action !== null) assert.ok(type.action <= 14);
}

const kycTab = (page, name) => page.getByRole("tab", { name, exact: true });

for (const engine of ["chromium", "webkit"]) {
  test(`${engine}: Finance modal parity, nested layers, drawers and preserved lens at 320–1440px`, { skip: !playwright }, async () => {
    const srv = await startServer();
    let browser;
    try {
      browser = await playwright[engine].launch();
      for (const width of widths) {
        const { page, context } = await openDashboard(browser, srv.base, { width, init: fixtureInit("editor") });
        try {
          page.setDefaultTimeout(10000);
          const capture = async (name) => {
            const out = process.env.EI_KYC_SCREENSHOTS;
            if (!out || ![320, 390, 768, 1440].includes(width)) return;
            fs.mkdirSync(out, { recursive: true });
            await page.screenshot({ path: `${out}/${engine}-${width}-${name}.png` });
          };
          const controls = await page.locator("#financeExportBtn").evaluate((button) => {
            const age = document.querySelector("#financeAgeBtn");
            const bounds = button.getBoundingClientRect();
            const label = button.querySelector("span");
            const toolbar = button.closest("#financeToolbar");
            return {
              sameToolbar: age.parentElement === button.parentElement,
              sameHeight: age.getBoundingClientRect().height === bounds.height,
              sameLine: age.getBoundingClientRect().top === bounds.top,
              labelClipped: getComputedStyle(label).position === "absolute",
              hasIcon: !!button.querySelector('svg[aria-hidden="true"]'),
              name: button.getAttribute("aria-label"),
              title: button.title,
              fits: bounds.right <= toolbar.getBoundingClientRect().right - parseFloat(getComputedStyle(toolbar).paddingRight) + 1,
            };
          });
          assert.deepEqual(controls, { sameToolbar: true, sameHeight: true, sameLine: true, labelClipped: width <= 640, hasIcon: true, name: "Export bills", title: "Export bills", fits: true });
          const header = await page.locator("#openDebtorKyc").evaluate((button) => {
            const refresh = document.querySelector("#refreshBtn");
            const label = button.querySelector(".ei-kyc-label");
            return { visible: !button.hidden && button.getBoundingClientRect().width > 0, beforeRefresh: button.nextElementSibling === refresh, inHeader: !!button.closest(".header-actions"), icon: !!button.querySelector('svg[aria-hidden="true"]'), name: button.getAttribute("aria-label"), title: button.title, labelClipped: getComputedStyle(label).position === "absolute", sameHeight: button.getBoundingClientRect().height === refresh.getBoundingClientRect().height, filled: getComputedStyle(button).backgroundColor !== getComputedStyle(refresh).backgroundColor, onFinance: !!document.querySelector("#financeToolbar #openDebtorKyc") };
          });
          assert.deepEqual(header, { visible: true, beforeRefresh: true, inHeader: true, icon: true, name: "Debtor KYC", title: "Debtor KYC", labelClipped: width <= 640, sameHeight: true, filled: true, onFinance: false });
          assert.equal(await page.locator("#financeFilterDrawer").getByRole("button", { name: /export/i }).count(), 0);
          await page.locator("#financeAgeBtn").click();
          await page.getByRole("dialog", { name: "Ageing analysis" }).waitFor();
          await capture("01-finance-ageing");
          await page.keyboard.press("Escape");
          await page.locator("#financeFilterBtn").click();
          await page.locator("#financeClassFields select").first().waitFor();
          await checkDrawerType(page.locator("#financeFilterDrawer"));
          await page.locator('input[name="financeFilter"][value="receivables"]').check();
          const finance = page.locator("#financeSearch");
          await finance.fill("Fixture");
          await page.waitForFunction(() => window.__mis.calls.some((c) => c.name === "get_mis_finance_party_page" && c.args.p_search === "Fixture"));
          await page.locator("#financePartyTableWrap tbody tr, #financePartyTableWrap .ei-rc").first().waitFor();
          await capture("02-finance");
          const trigger = page.locator("#openDebtorKyc");
          const before = await trigger.evaluate((button) => {
            const panel = document.querySelector("#tabPanel");
            const list = document.querySelector("#financePartyTableWrap");
            window.financeContent = panel.firstElementChild;
            const scroll = matchMedia("(max-width: 640px)").matches ? panel : list;
            scroll.scrollTop = 80;
            button.focus({ preventScroll: true });
            location.hash = "#finance/debtor-tools"; // the classification-master / commercial / alias / audit workspace keeps its own route
            return scroll.scrollTop;
          });
          const wb = page.locator("dialog.kyc-dialog");
          await wb.locator(".kyc-wb").waitFor();
          assert.equal(await page.evaluate(() => document.querySelector("#tabPanel").firstElementChild === window.financeContent), true);
          await capture("03-debtor-workbench");
          const fits = await page.evaluate(() => {
            const d = document.querySelector("dialog.kyc-dialog");
            return document.documentElement.scrollWidth <= innerWidth && d.getBoundingClientRect().width <= innerWidth && d.scrollWidth <= d.clientWidth + 1;
          });
          assert.ok(fits, `${engine} at ${width}px fits without horizontal overflow`);
          await wb.locator(".kyc-dialog-close").click();
          await page.locator("dialog.kyc-dialog").waitFor({ state: "detached" });
          assert.equal(await finance.inputValue(), "Fixture");
          assert.equal(await page.evaluate(() => document.activeElement.id), "openDebtorKyc");
          const after = await page.evaluate(() => {
            const panel = document.querySelector("#tabPanel");
            const scroll = matchMedia("(max-width: 640px)").matches ? panel : document.querySelector("#financePartyTableWrap");
            return { top: scroll.scrollTop, same: panel.firstElementChild === window.financeContent, locked: getComputedStyle(document.querySelector("#tabPanel")).overflowY === "hidden" };
          });
          assert.deepEqual(after, { top: before, same: true, locked: false });
        } finally { await context.close(); }
      }
    } finally { await browser?.close(); srv.server.close(); }
  });
}

async function scenario(t, mode, lens = "finance", width, engine = "chromium") {
  const server = await startServer();
  let browser;
  t.after(async () => { await browser?.close(); server.server.close(); });
  browser = await playwright[engine].launch();
  const instance = await openDashboard(browser, server.base, { lens, width, init: fixtureInit(mode), permission: mode === "unauthorized" ? "denied" : "granted" });
  instance.page.setDefaultTimeout(8000);
  return instance;
}

test("classified Finance retains company groups, handles negative subtotal and exports all canonical bill pages", { skip: !playwright }, async (t) => {
  const { page } = await scenario(t, "editor");
  assert.deepEqual(await last(page, "get_mis_finance_party_page"), { p_group_filter: "payables", p_search: "", p_limit: 25, p_offset: 0 });
  await page.locator("#financeFilterBtn").click();
  await page.locator('input[name="financeFilter"][value="receivables"]').check();
  await page.locator("#financeClassFields").getByLabel("Region", { exact: true }).selectOption("1");
  await page.getByText("Filtered receivables", { exact: true }).waitFor();
  assert.match(await page.locator("#financeAgeing").innerText(), /-₹30/);
  const args = await last(page, "get_mis_finance_party_page");
  assert.equal(args.p_group_filter, "receivables");
  assert.equal(args.p_region_id, 1);
  await page.locator("#financeAgeBtn").click();
  await page.locator(".fin-age-dialog").getByRole("button", { name: /apply/i }).click();
  await page.locator("#financeAgeing .fin-age-group[data-group=filtered]").waitFor();
  assert.equal(await page.locator("#financeAgeing .fin-age-group").count(), 3);
  await page.locator("#financePartyTableWrap tbody tr").first().click();
  await page.locator("#financeBillTotals").getByText(/502 bills/).waitFor();
  await page.locator("#financeModalContent tbody").getByText("No usable date").first().waitFor();
  await page.locator("#financeBillMore").scrollIntoViewIfNeeded();
  await page.waitForFunction(() => window.__mis.calls.some((call) => call.name === "get_mis_finance_bill_page" && call.args.p_offset === 100));
  const download = page.waitForEvent("download");
  await page.locator("#financeBillExport").click();
  const file = await (await download).path();
  const csv = fs.readFileSync(file, "utf8");
  assert.match(csv, /Company oriented,Party oriented/);
  assert.match(csv, /Fixture 501/);
  assert.match(csv, /On account[^\r\n]*,30,-30,-30/);
  assert.equal((await calls(page, "get_mis_finance_bill_page")).some(({ args }) => args.p_offset === 500 && args.p_limit === 500), true);
  assert.doesNotMatch(csv, /contact_person|verification_status|actor_user_id/);
});

test("Admin Console discovers both registry roles and submits canonical view and use grants", { skip: !playwright }, async () => {
  const srv = await startServer();
  let browser;
  try {
    browser = await playwright.chromium.launch();
    const page = await browser.newPage();
    await page.route("**/*", (route) => route.request().url().startsWith(srv.base + "/") ? route.continue() : route.abort());
    const targets = [
      { key: "role:ei-debtor-kyc", kind: "role", label: "Executive Intelligence — Debtor KYC", is_assignable: true },
      { key: "role:ei-debtor-commercial", kind: "role", label: "Executive Intelligence — Debtor commercial terms", is_assignable: true },
    ];
    await page.addInitScript((rows) => {
      const ok = (data) => ({ data, error: null });
      window.adminGrants = [];
      window.adminTargetReads = [];
      window.supabase = {
        auth: { getSession: async () => ok({ session: { user: { id: "fixture-admin", email: "admin@example.invalid" } } }) },
        from: (table) => {
          const request = {
            select: () => request,
            eq: (column, value) => { window.adminTargetReads.push({ table, column, value }); return request; },
            order: () => request,
            limit: () => request,
            then: (resolve) => resolve(ok(table === "permission_targets" ? rows : [])),
          };
          return request;
        },
        rpc: async (name, args) => {
          if (name === "get_user_permissions") return ok([{ target: "module:admin-console", can_view: true, can_edit: true }]);
          if (name === "set_user_access_by_email_key") window.adminGrants.push(args);
          return ok([]);
        },
      };
    }, targets);
    await page.goto(srv.base + "/utilities-hub/admin.html");
    await page.getByRole("tab", { name: "User Access" }).click();
    const grant = page.locator("#grant-utility");
    const selectedRoles = await grant.locator('optgroup[label="Roles"] option').evaluateAll((options) => options.map((opt) => [opt.value, opt.textContent]));
    assert.deepEqual(selectedRoles, targets.map(({ key, label }) => [key, label]));
    const lookupRoles = await page.locator('#target-lookup-select optgroup[label="Roles (Capability Grants)"] option').evaluateAll((options) => options.map((opt) => opt.value));
    assert.deepEqual(lookupRoles, targets.map(({ key }) => key));
    assert.deepEqual(await page.evaluate(() => window.adminTargetReads.find(({ table }) => table === "permission_targets")),
      { table: "permission_targets", column: "is_assignable", value: true });
    const expected = [];
    for (const { key } of targets) {
      for (const p_level of ["view", "use"]) {
        await page.locator("#grant-email").fill("fixture@example.invalid");
        await grant.selectOption(key);
        await page.locator("#grant-level").selectOption(p_level);
        await page.locator("#grantBtn").click();
        expected.push({ p_email: "fixture@example.invalid", p_utility_key: key, p_level });
        await page.waitForFunction((count) => window.adminGrants.length === count, expected.length);
      }
    }
    assert.deepEqual(await page.evaluate(() => window.adminGrants), expected);
  } finally {
    await browser?.close();
    srv.server.close();
  }
});

const classField = (page, label) => visibleDialog(page).getByLabel(label, { exact: true });
const optionValues = (locator) => locator.locator("option").evaluateAll((items) => items.map((item) => item.value).filter(Boolean));

for (const engine of ["chromium", "webkit"]) {
  test(`${engine}: State is filterable and carried through Finance ageing, drill-down and export`, { skip: !playwright }, async (t) => {
    const { page } = await scenario(t, "editor", "finance", undefined, engine);
    await page.locator("#financeFilterBtn").click();
    await page.locator('input[name="financeFilter"][value="receivables"]').check();
    const host = page.locator("#financeClassFields");
    await host.getByLabel("Region", { exact: true }).selectOption("2");
    await host.getByLabel("Godown", { exact: true }).selectOption("11");
    await host.getByLabel("State / UT", { exact: true }).selectOption("28");
    await page.keyboard.press("Escape");
    await page.getByText("Filtered receivables", { exact: true }).waitFor();
    const summary = await last(page, "get_mis_finance_ageing_summary");
    assert.equal(summary.p_state_id, 28);
    const party = await last(page, "get_mis_finance_party_page");
    assert.deepEqual([party.p_region_id, party.p_godown_id, party.p_state_id], [2, 11, 28]);
    await page.locator("#financePartyTableWrap tbody tr").first().click();
    await page.locator("#financeBillTotals").getByText(/502 bills/).waitFor();
    assert.equal((await last(page, "get_mis_finance_bill_page")).p_state_id, 28);
    const download = page.waitForEvent("download");
    await page.locator("#financeBillExport").click();
    await download;
    assert.equal((await calls(page, "get_mis_finance_bill_page")).filter(({ args }) => args.p_limit === 500).every(({ args }) => args.p_state_id === 28 && args.p_region_id === 2), true);
  });

}

for (const engine of ["chromium", "webkit"]) {
}

for (const engine of ["chromium", "webkit"]) {
  test(`${engine}: header Debtor KYC opens over any lens and restores state; permissions hide it`, { skip: !playwright }, async (t) => {
    const { page } = await scenario(t, "editor", "sales", 390, engine);
    const trigger = page.locator("#openDebtorKyc");
    await trigger.waitFor();
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Debtor KYC", exact: true });
    await dialog.locator(".kyc-wb").waitFor(); // the shared full-viewport workbench; it lands on the Overview, so the register is one section away
    assert.equal(await dialog.locator(".kyc-wb").getAttribute("data-section"), "overview");
    await dialog.locator("[data-section-select]").selectOption("register"); // 390px: the rail is a selection field
    await dialog.locator(".kyc-row").first().waitFor();
    assert.equal(new URL(page.url()).hash, "#sales/summary");
    await page.keyboard.press("Escape");
    await page.locator("dialog.kyc-dialog").waitFor({ state: "detached" });
    assert.equal(new URL(page.url()).hash, "#sales/summary");
    assert.equal(await page.evaluate(() => document.activeElement.id), "openDebtorKyc");
    const denied = await scenario(t, "unauthorized", "finance", 1440, engine);
    assert.equal(await denied.page.locator("#openDebtorKyc").isVisible(), false);
  });

  test(`${engine}: Export beside Ageing keeps filters, ageing, classification and bill scope`, { skip: !playwright }, async (t) => {
    const { page } = await scenario(t, "editor", "finance", 1440, engine);
    await page.locator("#financeFilterBtn").click();
    await page.locator('input[name="financeFilter"][value="receivables"]').check();
    const host = page.locator("#financeClassFields");
    await host.getByLabel("Region", { exact: true }).selectOption("2");
    await host.getByLabel("Godown", { exact: true }).selectOption("11");
    await host.getByLabel("State / UT", { exact: true }).selectOption("28");
    await page.keyboard.press("Escape");
    await page.getByText("Filtered receivables", { exact: true }).waitFor();
    const download = page.waitForEvent("download");
    await page.locator("#financeExportBtn").click();
    const csv = fs.readFileSync(await (await download).path(), "utf8");
    assert.match(csv, /Fixture 501/);
    await page.locator("#financeExportStatus").getByText("Export ready.").waitFor();
    const pages = (await calls(page, "get_mis_finance_bill_page")).filter(({ args }) => args.p_limit === 500);
    assert.equal(pages.length > 0 && pages.every(({ args }) => args.p_state_id === 28 && args.p_region_id === 2 && args.p_godown_id === 11 && args.p_group_filter === "receivables"), true);
    assert.match(csv, /Region Fixture offset region/);
  });
}

test("every Debtor KYC module and stylesheet reference carries the one current cache-busting version (no stale import survives a release)", () => {
  const html = fs.readFileSync(new URL("../../public/shared/debtor-kyc.html", import.meta.url), "utf8");
  const current = /debtor-kyc\.js\?v=([0-9]{8}-kyc[0-9]+)/.exec(html)?.[1];
  assert.ok(current, "the standalone page names its version");
  const files = ["debtor-kyc.js", "debtor-kyc-workbench.js", "debtor-kyc-masters.js", "debtor-kyc-commercial.js", "debtor-kyc-identity.js", "debtor-kyc-audit.js", "debtor-kyc-ui.js", "debtor-kyc-model.js", "debtor-kyc-access.js"];
  for (const file of files) {
    const versions = [...readSource(file).matchAll(/(?:debtor-kyc[a-z-]*\.js)\?v=([0-9]{8}-kyc[0-9]+)/g)].map((m) => m[1]);
    assert.deepEqual([...new Set(versions)].filter((v) => v !== current), [], `${file} imports only ${current}`);
  }
  assert.equal(/sasv-debtor-kyc-workbench\.css\?v=([0-9]{8}-kyc[0-9]+)/.exec(html)?.[1], current, "the stylesheet carries the same version");
});
