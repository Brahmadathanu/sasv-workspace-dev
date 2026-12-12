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
  const assets = ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-prodalerts-15&stock=20261211&kyc=20261212b", "/shared/js/executive-intelligence-model.js?ei-r8=23",
    "/shared/js/ei-debtor-contract.js?kyc=4", "/shared/js/ei-debtor-workspace.js?kyc=10", "/shared/js/debtor-kyc-workbench.js?v=20261212-kyc2", "/shared/js/debtor-kyc-access.js?v=20261212-kyc2", "/shared/js/debtor-kyc-model.js?v=20261212-kyc2"];
  const cache = new Map([[["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-prodalerts-15&stock=20261211&kyc=20261212", { value: "PR #609 first preview" }], ["/shared/js/debtor-kyc-workbench.js?v=20261212-kyc", { value: "PR #609 first preview" }], ["/shared/js/debtor-kyc-model.js?v=20261212-kyc", { value: "PR #609 first preview" }], ["/shared/js/debtor-kyc-access.js?v=20261212-kyc", { value: "PR #609 first preview" }], "/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-prodalerts-15&stock=20261211", { value: "previous production release" }], ["/shared/js/ei-debtor-workspace.js?kyc=9", { value: "previous production release" }], ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-prodalerts-15", { value: "prior production alerts release" }], ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-stock-2", { value: "prior stock preview" }], ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-shell-11", { value: "previous preview" }], ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-shell-10", { value: "previous release" }], ["/shared/js/executive-intelligence-model.js?ei-r8=17", { value: "previous release" }], ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-shell-9", { value: "previous preview" }], ["/shared/js/executive-intelligence-model.js?ei-r8=16", { value: "previous preview" }], ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-shell-8", { value: "previous release" }], ["/shared/js/executive-intelligence-model.js?ei-r8=15", { value: "previous release" }], ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-shell-7", { value: "previous preview" }], ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-shell-6", { value: "previous release" }], ["/shared/js/executive-intelligence-model.js?ei-r8=14", { value: "previous release" }], ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-shell-5", { value: "previous release" }], ["/shared/js/executive-intelligence-model.js?ei-r8=13", { value: "previous release" }], ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-shell-4", { value: "previous preview" }], ["/shared/js/executive-intelligence-model.js?ei-r8=12", { value: "previous preview" }], ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-shell-1", { value: "previous release" }], ["/shared/js/executive-intelligence-model.js?ei-r8=9", { value: "previous release" }], ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-shell-2", { value: "previous release" }], ["/shared/js/executive-intelligence-model.js?ei-r8=10", { value: "previous release" }], ["/shared/js/executive-mis-dashboard.js?mis-c1=ei-r8-kyc-7", { value: "previous preview" }],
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
  for (const asset of assets.slice(1)) assert.ok((readSource("executive-mis-dashboard.js") + readSource("debtor-kyc-workbench.js")).includes(asset.split("/").at(-1)));
  assert.equal((await get(page, "navigate")).value, page);
  for (const asset of assets) {
    assert.equal((await get(asset)).value, asset);
    assert.equal((await get(asset)).value, asset);
  }
  assert.deepEqual(fetches, [page, ...assets]);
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
          const modal = page.getByRole("dialog", { name: "Debtor KYC", exact: true });
          await modal.locator("tbody tr").first().waitFor();
          assert.equal(await page.evaluate(() => document.querySelector("#tabPanel").firstElementChild === window.financeContent), true);
          assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("#tabPanel")).overflowY === "hidden"), true);
          await capture("03-debtor-register");
          if (width === 320 || width === 1440) {
            const register = modal.locator("#debtorPanel");
            await register.evaluate((el) => { el.scrollTop = el.scrollHeight; });
            await page.waitForFunction(() => window.__mis.calls.some((call) => call.name === "ei_debtor_register_page" && call.args.p_offset === 50));
            await modal.locator("tbody tr").nth(50).waitFor();
            if (width === 320) {
              const colors = await modal.locator("tbody").evaluate((body) =>
                [0, 1, 49, 50, 51].map((index) => getComputedStyle(body.rows[index]).backgroundColor));
              assert.notEqual(colors[0], colors[1]);
              assert.deepEqual(colors.slice(2), [colors[1], colors[0], colors[1]]);
            }
            await register.evaluate((el) => { el.scrollTop = 0; });
            await modal.getByRole("button", { name: "Close", exact: true }).focus();
            await page.keyboard.press("Shift+Tab");
            assert.equal(await modal.evaluate((el) => el.contains(document.activeElement)), true);
          }
          const filter = modal.getByRole("button", { name: "Filters", exact: true });
          await filter.click();
          const drawer = modal.getByRole("dialog", { name: "Debtor register filters" });
          await drawer.getByLabel("Scope").selectOption("outstanding");
          await drawer.getByLabel("Status").selectOption("DRAFT");
          await checkDrawerType(drawer);
          await capture("04-debtor-filters");
          await page.keyboard.press("Escape");
          await drawer.waitFor({ state: "hidden" });
          assert.equal(await filter.evaluate((el) => document.activeElement === el), true);
          await modal.getByText("Ordered by outstanding balance, highest first.", { exact: false }).waitFor();
          assert.equal(await modal.getByRole("button", { name: "Sort register" }).count(), 0);
          const firstRow = modal.locator("tbody tr.ei-kyc-profile-row").first();
          const checkBox = firstRow.getByRole("checkbox");
          await checkBox.check();
          assert.equal(await page.locator("dialog[open]").count(), 1);
          await checkBox.uncheck();
          await firstRow.locator("td").last().click();
          await visibleDialog(page).getByText("Missing KYC profile", { exact: true }).waitFor();
          await capture("05-debtor-profile");
          await visibleDialog(page).getByRole("button", { name: "Add alias" }).click();
          assert.equal(await page.locator("dialog[open]").count(), 3);
          await page.keyboard.press("Escape");
          await page.waitForFunction(() => document.querySelectorAll("dialog[open]").length === 2);
          await page.getByRole("dialog", { name: "Add ledger alias", exact: true, includeHidden: true }).waitFor({ state: "detached" });
          assert.equal(await visibleDialog(page).getByRole("button", { name: "Add alias" }).evaluate((el) => el === document.activeElement), true);
          const fits = await page.evaluate(() => {
            const dialogs = [...document.querySelectorAll("dialog[open]")];
            return document.documentElement.scrollWidth <= innerWidth && dialogs.every((dialog) =>
              dialog.getBoundingClientRect().width <= innerWidth && dialog.scrollWidth <= dialog.clientWidth + 1 &&
              dialog.querySelector(".ei-kyc-dialog-body").scrollWidth <= dialog.querySelector(".ei-kyc-dialog-body").clientWidth + 1);
          });
          assert.ok(fits, `${engine} at ${width}px fits without horizontal overflow`);
          await page.keyboard.press("Escape");
          await page.waitForFunction(() => document.querySelectorAll(".ei-kyc-dialog:not(.ei-kyc-workspace)").length === 0);
          await kycTab(page, "Debtor Register").focus();
          await page.keyboard.press("ArrowRight");
          assert.equal(await kycTab(page, "Classification Masters").getAttribute("aria-selected"), "true");
          await capture("06-classification-masters");
          await page.keyboard.press("ArrowRight");
          assert.equal(await kycTab(page, "Commercial Policies").getAttribute("aria-selected"), "true");
          await capture("07-commercial-policies");
          await page.keyboard.press("Escape");
          await page.locator(".ei-kyc-workspace").waitFor({ state: "detached" });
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

test("Alerts link opens unclassified workspace and KYC/commercial roles stay independent", { skip: !playwright }, async (t) => {
  // R8: an Executive Intelligence reader without Debtor KYC sees the alert as plain text (the server returns no deep link) and no header control.
  const plain = await scenario(t, "executive", "alerts");
  await plain.page.locator("#alTab-integrity").click();
  await plain.page.getByText("Outstanding debtors without active KYC", { exact: true }).first().waitFor();
  assert.equal(await plain.page.getByRole("link", { name: "Open Debtor KYC" }).count(), 0);
  assert.equal(await plain.page.locator("#openDebtorKyc").isHidden(), true);
  const { page } = await scenario(t, "kyc-viewer", "alerts");
  await page.locator("#alTab-integrity").click();
  await page.locator('tr[data-alert="finance.debtor_kyc_incomplete"]').click(); // a row opens its details; the action is in the dialog
  await page.getByRole("button", { name: "Open Debtor KYC" }).click();
  await page.locator("dialog.kyc-dialog").getByText("Fixture Unmapped").waitFor(); // the shared workbench, filtered to debtors that are not active
  assert.deepEqual(await last(page, "ei_debtor_register_page"), { p_search: "", p_limit: 50, p_offset: 0, p_sort: "name_asc", p_partition: "unclassified" });
  await page.locator('dialog.kyc-dialog [data-act="tools"]').click(); // master view is its own right, granted here with KYC view
  assert.equal(await kycTab(page, "Classification Masters").count(), 1, "master view is its own right, granted here with KYC view");
  assert.equal(await kycTab(page, "Commercial Policies").count(), 0);
  assert.equal(await calls(page, "ei_debtor_profile").then((value) => value.length), 0);
  assert.equal(await page.locator("#tabPanel .ei-alerts").count(), 1);
  await page.keyboard.press("Escape");
  await page.locator(".ei-kyc-workspace").waitFor({ state: "detached" });
  await page.keyboard.press("Escape");
  await page.locator("dialog.kyc-dialog").waitFor({ state: "detached" });
  const narrow = await scenario(t, "kyc-viewer", "alerts", 390);
  await narrow.page.locator("#alTab-integrity").click(); // on phones each check is a tappable card that opens the same details dialog
  await narrow.page.locator(".ei-rc-btn").first().click();
  await narrow.page.getByRole("button", { name: "Open Debtor KYC" }).click();
  await narrow.page.locator("dialog.kyc-dialog").getByText("Fixture Unmapped").waitFor();
  const direct = await scenario(t, "kyc-viewer", "finance/debtor-kyc?partition=unclassified");
  await direct.page.locator("dialog.kyc-dialog").getByText("Fixture Unmapped").waitFor();
  assert.equal(await direct.page.locator("#tabPanel .ei-lens-finance").count(), 1);
  await direct.page.keyboard.press("Escape");
  await direct.page.locator("dialog.kyc-dialog").waitFor({ state: "detached" });
  assert.equal(new URL(direct.page.url()).hash, "#finance");
  for (const [role, masters, commercial] of [["kyc-viewer", true, false], ["kyc-editor", true, false], ["kyc-edit-only", true, false], ["commercial-viewer", false, true], ["commercial-editor", false, true], ["commercial-edit-only", false, true], ["unauthorized", false, false]]) {
    const instance = await scenario(t, role, "finance/debtor-tools");
    if (role === "unauthorized") {
      await instance.page.locator("#statusArea").getByText(/permission/).waitFor();
      assert.equal(await calls(instance.page, "ei_debtor_lookups").then((value) => value.length), 0);
      continue;
    }
    await instance.page.getByRole("heading", { name: "Debtor KYC" }).waitFor();
    assert.equal(!!await kycTab(instance.page, "Classification Masters").count(), masters);
    assert.equal(!!await kycTab(instance.page, "Commercial Policies").count(), commercial);
    if (masters) {
      await profile(instance.page);
      await visibleDialog(instance.page).getByLabel("Business name").waitFor();
      assert.equal(await visibleDialog(instance.page).getByLabel("Business name").isEditable(), !role.endsWith("viewer"));
      assert.equal(await visibleDialog(instance.page).getByLabel("Region", { exact: true }).isEnabled(), !role.endsWith("viewer"));
      assert.equal(await visibleDialog(instance.page).getByRole("button", { name: "Save draft" }).count(), role.endsWith("viewer") ? 0 : 1);
    } else {
      await kycTab(instance.page, "Commercial Policies").click();
      await instance.page.getByLabel("Debtor type").selectOption("40");
      await instance.page.getByLabel("Region").selectOption("1");
      await instance.page.getByText("No matching records").waitFor();
      assert.equal(await command(instance.page, "Add default").count(), role.endsWith("viewer") ? 0 : 1);
    }
  }
});

test("KYC lifecycle, stale revisions, alias conflicts, bulk preview, audits and master writes", { skip: !playwright }, async (t) => {
  const { page } = await scenario(t, "editor", "finance/debtor-tools");
  await profile(page);
  let modal = visibleDialog(page);
  const sections = { "Business and contact": ["Business name", "Contact person", "Phone", "Alternate phone", "Email"], Address: ["Address line 1", "Address line 2", "Postal code", "Locality", "State", "Country"], "GSTIN and verification": ["GSTIN", "Verification status"], Classification: ["Region", "Godown", "State / UT", "District", "Area", "Debtor type"] };
  for (const [group, labels] of Object.entries(sections)) {
    for (const label of labels) assert.equal(await modal.getByRole("group", { name: group, exact: true }).getByLabel(label, { exact: true }).count(), 1, `${group}: ${label}`);
  }
  await modal.getByRole("group", { name: "Debtor identity" }).waitFor();
  for (const label of ["Notes", "Reason"]) assert.equal(await modal.getByLabel(label, { exact: true }).count(), 1, label);
  await modal.getByLabel("Business name").fill("Synthetic contact");
  await modal.getByLabel("Notes").fill("Fixture notes");
  await fillReason(page);
  await modal.getByRole("button", { name: "Save draft" }).click();
  await page.getByText("Profile saved.").waitFor();
  assert.equal((await last(page, "ei_debtor_save")).p_profile.notes, "Fixture notes");
  await profile(page);
  await visibleDialog(page).getByText("Draft", { exact: true }).waitFor();
  modal = visibleDialog(page);
  await modal.getByLabel("Business name").fill("");
  await modal.getByLabel("Notes").fill("");
  await fillReason(page);
  await modal.getByRole("button", { name: "Activate", exact: true }).click();
  await modal.getByText(/violate a classification/).waitFor();
  for (const [field, id] of [["Region", "1"], ["Godown", "10"], ["District", "20"], ["Area", "30"], ["Debtor type", "40"]]) {
    await modal.getByLabel(field, { exact: true }).selectOption(id);
  }
  await modal.getByRole("button", { name: "Activate", exact: true }).click();
  await page.getByText("Debtor activated.").waitFor();
  const activated = (await last(page, "ei_debtor_save")).p_profile;
  assert.equal(activated.verification_status, "UNVERIFIED");
  assert.ok(Object.entries(activated).every(([key, value]) => key === "verification_status" || value === null));
  await profile(page);
  await visibleDialog(page).getByRole("button", { name: "Inactivate debtor" }).click();
  await fillReason(page);
  await visibleDialog(page).getByRole("button", { name: "Confirm inactivation" }).click();
  await page.getByText("Debtor inactivated.").waitFor();
  assert.equal((await last(page, "ei_debtor_save")).p_class, null);
  await profile(page);
  await fillReason(page);
  await visibleDialog(page).getByRole("button", { name: "Reactivate" }).click();
  await page.getByText("Debtor activated.").waitFor();
  await profile(page);
  await visibleDialog(page).getByRole("button", { name: "KYC profile history" }).click();
  await visibleDialog(page).getByText("Synthetic contact").waitFor({ state: "attached" });
  assert.equal(await page.evaluate(() => Object.values(localStorage).join("").includes("Synthetic contact") || Object.values(sessionStorage).join("").includes("Synthetic contact")), false);
  await page.keyboard.press("Escape");
  await visibleDialog(page).getByRole("button", { name: "Add alias" }).click();
  await visibleDialog(page).getByLabel("Observed ledger name").fill("Fixture Alias");
  await fillReason(page);
  await visibleDialog(page).getByRole("button", { name: "Confirm", exact: true }).click();
  await visibleDialog(page).getByRole("button", { name: "Inactivate alias" }).click();
  await fillReason(page);
  await visibleDialog(page).getByRole("button", { name: "Confirm", exact: true }).click();
  await visibleDialog(page).getByRole("button", { name: "Reactivate alias" }).waitFor();
  assert.equal((await last(page, "ei_debtor_alias_set")).p_revision, 1);
  await visibleDialog(page).getByRole("button", { name: "Add alias" }).click();
  await visibleDialog(page).getByLabel("Observed ledger name").fill("Fixture Alias");
  await fillReason(page);
  await visibleDialog(page).getByRole("button", { name: "Confirm", exact: true }).click();
  await visibleDialog(page).getByText(/already assigned/).waitFor();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.getByRole("checkbox", { name: "Select Fixture Debtor 1", exact: true }).check();
  await command(page, "Bulk classification").click();
  await visibleDialog(page).getByLabel("Lifecycle action").selectOption("SAVE");
  for (const [field, id] of [["Region", "1"], ["Godown", "10"], ["District", "20"], ["Area", "30"], ["Debtor type", "40"]]) {
    await visibleDialog(page).getByLabel(field, { exact: true }).selectOption(id);
  }
  await fillReason(page);
  await visibleDialog(page).getByRole("button", { name: "Preview", exact: true }).click();
  await visibleDialog(page).getByText("Fixture Debtor 1 · Active").waitFor();
  const savesBefore = (await calls(page, "ei_debtor_save")).length;
  await visibleDialog(page).getByRole("button", { name: "Confirm bulk classification" }).click();
  await visibleDialog(page).getByText("Fixture Debtor 1 · Saved").waitFor();
  assert.equal((await calls(page, "ei_debtor_save")).length, savesBefore + 1);
  await page.keyboard.press("Escape");
  await kycTab(page, "Classification Masters").click();
  await page.getByLabel("Master", { exact: true }).selectOption("type");
  await command(page, "Edit").click();
  await visibleDialog(page).getByLabel("Status").selectOption("false");
  await fillReason(page);
  await visibleDialog(page).getByRole("button", { name: "Save", exact: true }).click();
  await page.getByText("Master record saved.").waitFor();
  assert.deepEqual((await last(page, "ei_debtor_master_set")).p_data, { definition: "Synthetic class", is_active: false, name: "Fixture dealer" });
  await kycTab(page, "Debtor Register").click();
  await profile(page);
  await setHandler(page, "ei_debtor_save", () => ({ data: null, error: { code: "40001" } }));
  await fillReason(page);
  await visibleDialog(page).getByRole("button", { name: "Save changes" }).click();
  await visibleDialog(page).getByRole("button", { name: "Reload current version" }).click();
  await visibleDialog(page).getByRole("button", { name: "Save changes" }).waitFor();
  assert.equal((await last(page, "ei_debtor_profile")).p_id, 1);
});

test("commercial defaults, independent inheritance, explicit zero and dated withdrawal", { skip: !playwright }, async (t) => {
  const { page } = await scenario(t, "commercial-editor", "finance/debtor-tools");
  await kycTab(page, "Commercial Policies").click();
  await page.getByLabel("Debtor type", { exact: true }).selectOption("40");
  await page.getByLabel("Region", { exact: true }).selectOption("1");
  await command(page, "Add default").click();
  const modal = visibleDialog(page);
  await modal.getByLabel("Effective from").fill("2026-01-01");
  await modal.getByLabel("Discount (%)", { exact: true }).fill("5");
  await modal.getByRole("button", { name: "Select scheme" }).click();
  await visibleDialog(page).getByRole("button", { name: "No Scheme" }).click();
  await fillReason(page);
  await modal.getByRole("button", { name: "Save policy" }).click();
  await page.getByText("Policy saved.").waitFor();
  await command(page, "Choose debtor").click();
  await visibleDialog(page).getByRole("button", { name: "Fixture Debtor 1", exact: true }).first().click();
  await page.getByLabel("Effective on").fill("2026-11-28");
  await page.getByText("5% · Type–region default").waitFor();
  await command(page, "Add override").click();
  await modal.getByLabel("Effective from").fill("2026-02-01");
  await modal.getByLabel("Discount (%)", { exact: true }).fill("0");
  await fillReason(page);
  await modal.getByRole("button", { name: "Save policy" }).click();
  await page.getByText("0% · Debtor override").waitFor();
  await page.getByText("No Scheme · Type–region default").waitFor();
  assert.equal((await last(page, "ei_debtor_terms_set")).p_discount, 0);
  assert.equal((await last(page, "ei_debtor_terms_set")).p_scheme, null);
  await command(page, "Withdraw override").click();
  await modal.getByLabel("Withdrawal date").fill("2026-05-01");
  await fillReason(page);
  await modal.getByRole("button", { name: "Confirm withdrawal" }).click();
  await page.getByText("5% · Type–region default").waitFor();
  await page.getByText("2026-02-01 → 2026-05-01").waitFor();
});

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
  test(`${engine}: State cascade, IK Kerala, OK State-only drafts, invalid hierarchy and audit`, { skip: !playwright }, async (t) => {
    const { page } = await scenario(t, "editor", "finance/debtor-tools", 390, engine);
    await profile(page);
    await classField(page, "Region").selectOption("1");
    assert.equal(await classField(page, "State / UT").inputValue(), "1");
    assert.equal(await classField(page, "State / UT").isDisabled(), true);
    await classField(page, "Godown").selectOption("10");
    assert.deepEqual(await optionValues(classField(page, "District")), ["20"]);
    await classField(page, "Region").selectOption("2");
    assert.equal(await classField(page, "State / UT").isEnabled(), true);
    assert.equal(await classField(page, "State / UT").inputValue(), "");
    assert.equal(await classField(page, "Godown").inputValue(), "");
    assert.deepEqual(await optionValues(classField(page, "State / UT")), ["28", "29"]);
    assert.equal(await classField(page, "District").isDisabled(), true);
    await classField(page, "Godown").selectOption("11");
    await classField(page, "State / UT").selectOption("28");
    assert.deepEqual(await optionValues(classField(page, "District")), ["21"]);
    await classField(page, "District").selectOption("21");
    await classField(page, "Area").selectOption("31");
    await classField(page, "State / UT").selectOption("29");
    assert.equal(await classField(page, "District").inputValue(), "");
    assert.equal(await classField(page, "Area").inputValue(), "");
    assert.equal(await classField(page, "Godown").inputValue(), "11", "godown is independent of State");
    await fillReason(page);
    await visibleDialog(page).getByRole("button", { name: "Save draft" }).click();
    await page.getByText("Profile saved.").waitFor();
    assert.deepEqual((await last(page, "ei_debtor_save")).p_class, { region_id: 2, godown_id: 11, state_id: 29, district_id: null, area_id: null, type_id: null });
    await profile(page);
    assert.equal(await classField(page, "State / UT").inputValue(), "29");
    await fillReason(page);
    await visibleDialog(page).getByRole("button", { name: "Activate", exact: true }).click();
    await visibleDialog(page).getByText(/violate a classification/).waitFor();
    await classField(page, "State / UT").selectOption("28");
    await classField(page, "District").selectOption("21");
    await classField(page, "Area").selectOption("31");
    await classField(page, "Debtor type").selectOption("40");
    await setHandler(page, "ei_debtor_save", () => ({ data: null, error: { code: "23514" } }));
    await visibleDialog(page).getByRole("button", { name: "Activate", exact: true }).click();
    await visibleDialog(page).getByText(/Region, Godown, State, District and Area hierarchy/).waitFor();
    assert.deepEqual((await last(page, "ei_debtor_save")).p_class, { region_id: 2, godown_id: 11, state_id: 28, district_id: 21, area_id: 31, type_id: 40 });
  });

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

  test(`${engine}: Debtor KYC drawer filters State and applies global server sorting across pages`, { skip: !playwright }, async (t) => {
    const { page } = await scenario(t, "editor", "finance/debtor-tools", 1440, engine);
    const modal = page.getByRole("dialog", { name: "Debtor KYC", exact: true });
    await modal.locator("tbody tr").first().waitFor();
    assert.deepEqual((await calls(page, "ei_debtor_register_page"))[0].args, { p_search: "", p_limit: 50, p_offset: 0 });
    const register = modal.locator("#debtorPanel");
    const names = () => modal.locator("tbody tr .ei-kyc-name, tbody tr .ei-kyc-party").evaluateAll((items) => items.map((item) => item.textContent.trim()));
    const rows = async () => modal.locator("tbody tr").count();
    await register.evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await modal.locator("tbody tr").nth(50).waitFor();
    await modal.getByRole("button", { name: "Filters", exact: true }).click();
    const drawer = modal.getByRole("dialog", { name: "Debtor register filters" });
    await drawer.getByLabel("Sort by").selectOption("name_desc");
    await page.waitForFunction(() => window.__mis.calls.some((c) => c.name === "ei_debtor_register_page" && c.args.p_sort === "name_desc" && c.args.p_offset === 0));
    assert.equal(await rows(), 50, "paging restarts and earlier rows are discarded");
    assert.match((await names())[0], /^Fixture Unmapped/);
    assert.match((await names())[1], /Fixture Debtor 9$/);
    await register.evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await modal.locator("tbody tr").nth(50).waitFor();
    const sorted = (await calls(page, "ei_debtor_register_page")).filter(({ args }) => args.p_sort === "name_desc");
    assert.deepEqual(sorted.map(({ args }) => args.p_offset), [0, 50]);
    assert.equal(sorted.every(({ args }) => args.p_search === "" && args.p_limit === 50), true);
    await drawer.getByLabel("Sort by").selectOption("balance_desc");
    await page.waitForFunction(() => window.__mis.calls.some((c) => c.name === "ei_debtor_register_page" && c.args.p_sort === "balance_desc"));
    await modal.locator("tbody tr").first().getByText("Fixture Debtor 1", { exact: true }).waitFor();
    await drawer.getByLabel("Sort by").selectOption("balance_asc");
    await page.waitForFunction(() => window.__mis.calls.some((c) => c.name === "ei_debtor_register_page" && c.args.p_sort === "balance_asc"));
    await modal.locator("tbody tr").first().getByText("Fixture Debtor 55", { exact: true }).waitFor();
    await drawer.getByLabel("Scope").selectOption("outstanding");
    await page.waitForFunction(() => window.__mis.calls.some((c) => c.name === "get_mis_finance_party_page" && c.args.p_sort === "balance_asc" && c.args.p_group_filter === "receivables"));
    await page.waitForFunction(() => document.querySelector("#debtorPanel tbody tr")?.textContent.includes("Fixture Unmapped"));
    await drawer.getByLabel("Sort by").selectOption("balance_desc");
    await modal.locator("tbody tr").first().getByText("Fixture Debtor 1", { exact: true }).waitFor();
    await drawer.getByLabel("Region", { exact: true }).selectOption("2");
    await drawer.getByLabel("Godown", { exact: true }).selectOption("11");
    await drawer.getByLabel("State / UT", { exact: true }).selectOption("28");
    await page.waitForFunction(() => window.__mis.calls.some((c) => c.name === "get_mis_finance_party_page" && c.args.p_state_id === 28));
    const filtered = await last(page, "get_mis_finance_party_page");
    assert.deepEqual([filtered.p_region_id, filtered.p_godown_id, filtered.p_state_id, filtered.p_sort], [2, 11, 28, "balance_desc"]);
    await page.waitForFunction(() => document.querySelectorAll("#debtorPanel tbody tr").length === 7);
    assert.equal(await modal.locator("tbody tr .ei-kyc-c-state").first().innerText(), "Fixture OK state");
    await drawer.getByLabel("Classification", { exact: true }).selectOption("unclassified");
    await page.waitForFunction(() => window.__mis.calls.some((c) => c.name === "get_mis_finance_party_page" && c.args.p_partition === "unclassified" && !("p_state_id" in c.args)));
  });

  test(`${engine}: State master toggles under revision, Kerala is protected and historical labels remain`, { skip: !playwright }, async (t) => {
    const { page } = await scenario(t, "editor", "finance/debtor-tools", 1440, engine);
    await kycTab(page, "Classification Masters").click();
    await page.getByLabel("Master", { exact: true }).selectOption("state");
    assert.equal(await command(page, "Add record").count(), 0);
    const kerala = page.locator("tbody tr", { hasText: "Kerala" });
    await kerala.getByRole("button", { name: "Edit" }).click();
    assert.deepEqual(await optionValues(visibleDialog(page).getByLabel("Status")), ["true"]);
    await page.keyboard.press("Escape");
    await page.locator("tbody tr", { hasText: "Fixture OK state" }).getByRole("button", { name: "Edit" }).click();
    await visibleDialog(page).getByLabel("Status").selectOption("false");
    await fillReason(page, "Retire state");
    await visibleDialog(page).getByRole("button", { name: "Save", exact: true }).click();
    await page.getByText("Master record saved.").waitFor();
    assert.deepEqual((await last(page, "ei_debtor_master_set")), { p_kind: "state", p_id: 28, p_godown_id: null, p_revision: 1, p_data: { is_active: false }, p_reason: "Retire state" });
    await page.locator("tbody tr", { hasText: "Fixture OK state" }).getByRole("button", { name: "Audit history" }).click();
    await visibleDialog(page).getByText(/Retire state/).waitFor({ state: "attached" });
    assert.equal((await last(page, "ei_debtor_audit_page")).p_entity, "ei_debtor_state");
    await page.keyboard.press("Escape");
    await setHandler(page, "ei_debtor_master_set", () => ({ data: null, error: { code: "23514" } }));
    await page.locator("tbody tr", { hasText: "Fixture OK territory" }).getByRole("button", { name: "Edit" }).click();
    await visibleDialog(page).getByLabel("Status").selectOption("false");
    await fillReason(page);
    await visibleDialog(page).getByRole("button", { name: "Save", exact: true }).click();
    await visibleDialog(page).locator("[data-form-error]").getByText(/Kerala cannot be deactivated/).waitFor();
    await page.keyboard.press("Escape");
    await kycTab(page, "Debtor Register").click();
    await command(page, "Fixture Debtor 14").first().click();
    await visibleDialog(page).getByLabel("State / UT", { exact: true }).waitFor();
    assert.match(await visibleDialog(page).getByLabel("State / UT", { exact: true }).locator("option:checked").innerText(), /Fixture OK state \(unavailable\)/);
  });
}

for (const engine of ["chromium", "webkit"]) {
  test(`${engine}: dropdowns keep the chosen control, never re-focus it, and Add record follows the icon convention`, { skip: !playwright }, async (t) => {
    for (const width of [390, 1440]) {
      const { page } = await scenario(t, "editor", "finance/debtor-tools", width, engine);
      // Programmatic focus() on a <select> reopens the native picker on WebKit and mobile Chromium; record every call.
      await page.evaluate(() => {
        window.selectFocus = [];
        const original = HTMLElement.prototype.focus;
        HTMLElement.prototype.focus = function (...args) { if (this.tagName === "SELECT") window.selectFocus.push(this.name); return original.apply(this, args); };
      });
      const choose = async (locator, value) => {
        const handle = await locator.elementHandle();
        await handle.evaluate((el) => { el.__survivor = "yes"; });
        await locator.focus();
        await locator.selectOption(value);
        const state = await handle.evaluate((el) => ({ connected: el.isConnected, survivor: el.__survivor, active: document.activeElement === el }));
        assert.deepEqual(state, { connected: true, survivor: "yes", active: true }, `${width}px ${engine}: ${await handle.evaluate((el) => el.name)} stays mounted and focused`);
      };
      await profile(page);
      await choose(classField(page, "Region"), "2");
      await choose(classField(page, "Godown"), "11");
      await choose(classField(page, "State / UT"), "28");
      await choose(classField(page, "District"), "21");
      assert.equal(await classField(page, "Area").isEnabled(), true, "downstream options still update");
      await choose(classField(page, "State / UT"), "29");
      assert.equal(await classField(page, "District").inputValue(), "", "downstream reset still applies");
      await page.keyboard.press("Escape");
      await page.getByRole("checkbox", { name: "Select Fixture Debtor 2", exact: true }).check();
      await command(page, "Bulk classification").click();
      await choose(visibleDialog(page).getByLabel("Region", { exact: true }), "1");
      assert.equal(await visibleDialog(page).getByLabel("State / UT", { exact: true }).inputValue(), "1");
      await page.keyboard.press("Escape");
      await kycTab(page, "Classification Masters").click();
      const add = page.getByRole("button", { name: "Add record", exact: true });
      const label = await add.evaluate((el) => ({ svg: !!el.querySelector("svg"), title: el.title, name: el.getAttribute("aria-label"), textShown: getComputedStyle(el.querySelector(".ei-ctl-text")).display !== "none", sameRow: el.parentElement.classList.contains("ei-kyc-toolbar") }));
      assert.deepEqual(label, { svg: true, title: "Add record", name: "Add record", textShown: width > 640, sameRow: true });
      await choose(page.getByLabel("Master", { exact: true }), "area");
      assert.equal(await add.count(), 1, "Add record follows the area master");
      await choose(page.getByLabel("Master", { exact: true }), "state");
      assert.equal(await page.getByRole("button", { name: "Add record", exact: true }).count(), 0);
      assert.deepEqual(await page.evaluate(() => window.selectFocus), [], "no programmatic select focus after a choice");
    }
  });
}

for (const engine of ["chromium", "webkit"]) {
  test(`${engine}: header Debtor KYC opens over any lens and restores state; permissions hide it`, { skip: !playwright }, async (t) => {
    const { page } = await scenario(t, "editor", "sales", 390, engine);
    const trigger = page.locator("#openDebtorKyc");
    await trigger.waitFor();
    await trigger.click();
    await page.getByRole("dialog", { name: "Debtor KYC", exact: true }).locator(".kyc-row").first().waitFor(); // the shared full-viewport workbench
    assert.equal(new URL(page.url()).hash, "#sales/summary");
    await page.keyboard.press("Escape");
    await page.locator("dialog.kyc-dialog").waitFor({ state: "detached" });
    assert.equal(new URL(page.url()).hash, "#sales/summary");
    assert.equal(await page.evaluate(() => document.activeElement.id), "openDebtorKyc");
    const denied = await scenario(t, "unauthorized", "finance", 1440, engine);
    assert.equal(await denied.page.locator("#openDebtorKyc").isVisible(), false);
  });

  test(`${engine}: register rows carry no amounts; the profile shows the financial summary for every scope`, { skip: !playwright }, async (t) => {
    const { page } = await scenario(t, "editor", "finance/debtor-tools", 390, engine);
    const modal = page.getByRole("dialog", { name: "Debtor KYC", exact: true });
    await modal.locator("tbody tr").first().waitFor();
    const text = await modal.locator("tbody").innerText();
    assert.doesNotMatch(text, /₹|Bills|Signed outstanding/);
    assert.equal(await modal.locator("th").filter({ hasText: /Bills|Signed/ }).count(), 0);
    await command(page, "Fixture Debtor 10").first().click();
    const summary = visibleDialog(page).getByLabel("Financial summary");
    assert.match(await summary.innerText(), /Signed outstanding\s*-₹110\.00/);
    assert.match(await summary.innerText(), /Bills\s*1/);
    assert.equal((await calls(page, "ei_debtor_profile")).every(({ args }) => Object.keys(args).join() === "p_id"), true);
    await page.keyboard.press("Escape");
    await modal.getByRole("button", { name: "Filters", exact: true }).click();
    const drawer = modal.getByRole("dialog", { name: "Debtor register filters" });
    await drawer.getByLabel("Sort by").selectOption("balance_asc");
    await page.waitForFunction(() => window.__mis.calls.some((c) => c.name === "ei_debtor_register_page" && c.args.p_sort === "balance_asc"));
    await page.keyboard.press("Escape");
    await command(page, "Fixture Debtor 55").first().waitFor();
    await command(page, "Fixture Debtor 55").first().click();
    assert.match(await visibleDialog(page).getByLabel("Financial summary").innerText(), /Signed outstanding\s*₹0\.00[\s\S]*None outstanding/);
    await page.keyboard.press("Escape");
    await modal.getByRole("button", { name: "Filters", exact: true }).click();
    await drawer.getByLabel("Scope").selectOption("outstanding");
    await drawer.getByLabel("Sort by").selectOption("balance_desc");
    await page.keyboard.press("Escape");
    await modal.locator("tbody tr", { hasText: "Fixture Debtor 1" }).first().waitFor();
    await command(page, "Fixture Debtor 1").first().click();
    assert.match(await visibleDialog(page).getByLabel("Financial summary").innerText(), /-₹300\.00/);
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
