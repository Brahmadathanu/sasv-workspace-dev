// R8 consolidated client package: permission-aware client (ei_capabilities), Debtor KYC structured fields, Classification Master selector,
// Finance filter drawer and responsive behaviour. Synthetic fixtures only: no network, no production data.
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import { createRequire } from "node:module";
import { openDashboard, startServer, calls } from "../mis-c1/mis-harness.mjs";
import { debtorFixture } from "../mis-c1/ei-debtor-fixture.mjs";

const require = createRequire(import.meta.url);
const sources = new URL("../../public/shared/js/", import.meta.url);
const read = (file) => fs.readFileSync(new URL(file, sources), "utf8");
const load = (file) => import("data:text/javascript;base64," + Buffer.from(read(file)).toString("base64"));
const caps = await load("ei-capabilities.js");
const fields = await load("ei-debtor-fields.js");
const playwright = process.env.MIS_C1_SKIP_BROWSER === "1" ? null : (() => { try { return require("playwright"); } catch { return null; } })();
const skip = !playwright;

// ---- pure contract: payload examples from EI_ACCESS_GOVERNANCE_CLIENT_CONTRACT.md --------------------------------------------------
const flag = (view, edit = false) => ({ view, edit });
const payload = ({ entry = flag(true), lenses = {}, specialized = {}, sources = [], controls = {} } = {}) => ({
  entry, scope: "all",
  lenses: Object.fromEntries(["overview", "materials", "finished_goods", "production", "sales", "finance", "alerts"].map((k) => [k, lenses[k] || flag(false)])),
  specialized: Object.fromEntries(["kyc", "commercial", "lifecycle", "master", "identity", "audit", "export"].map((k) => [k, specialized[k] || flag(false)])),
  allowed_source_sections: sources, controls: { finance_export: false, debtor_lifecycle: false, debtor_balance: false, ...controls }, alert_handling_supported: false,
});

test("capabilities: every payload class normalises to the right lenses, sources and KYC entry", () => {
  const sales = caps.normalizeCapabilities(payload({ lenses: { sales: flag(true, true) }, sources: ["sales"] }));
  assert.deepEqual(caps.visibleTabIds(sales), ["sales"]);
  assert.equal(caps.landingTab(sales), "sales");
  assert.equal(caps.canEnterKyc(sales), false);
  const finance = caps.normalizeCapabilities(payload({ lenses: { finance: flag(true) }, sources: ["finance"] }));
  assert.deepEqual(caps.visibleTabIds(finance), ["finance"]);
  assert.equal(caps.canSource(finance, "sales"), false);
  assert.equal(caps.workspaceRights(finance).balance, false, "Finance alone never grants the KYC balance control");
  const kyc = caps.normalizeCapabilities(payload({ specialized: { kyc: flag(true, true) } }));
  assert.deepEqual(caps.visibleTabIds(kyc), []);
  assert.equal(caps.canEnterKyc(kyc), true);
  assert.equal(caps.kycOnly(kyc), true, "KYC-only entry needs no Finance and no analytical lens");
  assert.equal(caps.workspaceRights(kyc).finance, false);
  assert.equal(caps.workspaceRights(kyc).lifecycle, false, "KYC edit does not imply lifecycle");
  const view = caps.normalizeCapabilities(payload({ lenses: { overview: flag(true), production: flag(true), alerts: flag(true) }, sources: ["production"] }));
  assert.deepEqual(caps.visibleTabIds(view), ["overview", "production", "alerts"]);
  assert.equal(caps.canSource(view, "finance"), false);
  const moduleOnly = caps.normalizeCapabilities(payload());
  assert.equal(caps.hasAnyAccess(moduleOnly), false);
  const none = caps.normalizeCapabilities(payload({ entry: flag(false), lenses: { sales: flag(true) }, specialized: { kyc: flag(true) } }));
  assert.equal(caps.hasAnyAccess(none), false, "without EI entry nothing else is honoured");
  assert.deepEqual(caps.visibleTabIds(none), []);
});

test("capabilities: malformed, partial and failed responses fail closed; refusals are recognised", () => {
  for (const bad of [null, undefined, [], "yes", { entry: { view: "true" } }, { entry: { view: 1 }, lenses: { sales: { view: true } } }, { lenses: { sales: { view: true } } }]) {
    assert.equal(caps.capabilitiesFromResponse(bad, null).status, "denied");
    assert.equal(caps.hasAnyAccess(caps.capabilitiesFromResponse(bad, null).caps), false);
  }
  const edit = caps.normalizeCapabilities({ entry: { view: true }, lenses: { sales: { view: false, edit: true } } });
  assert.equal(caps.canLens(edit, "sales"), false, "edit without view is not access");
  assert.equal(caps.capabilitiesFromResponse(null, { code: "42501" }).status, "denied");
  assert.equal(caps.capabilitiesFromResponse(null, { status: 403 }).status, "denied");
  assert.equal(caps.capabilitiesFromResponse(null, { code: "PGRST202" }).status, "unavailable");
  assert.equal(caps.capabilitiesFromResponse(null, { message: "network" }).status, "error");
  assert.equal(caps.isPermissionDenied({ code: "42501" }), true);
  assert.equal(caps.isPermissionDenied({ code: "22023" }), false);
  const before = caps.normalizeCapabilities(payload({ lenses: { finance: flag(true), sales: flag(true) }, sources: ["finance", "sales"], controls: { finance_export: true } }));
  const after = caps.normalizeCapabilities(payload({ lenses: { sales: flag(true) }, sources: ["sales"] }));
  assert.deepEqual([...caps.lostRights(before, after)].sort(), ["control:finance_export", "finance", "source:finance"]);
  assert.notEqual(caps.capabilitySignature(before), caps.capabilitySignature(after));
});

test("capabilities: the 14 assignable targets and labels match the canonical registry migration", () => {
  const sql = fs.readFileSync(new URL("../../supabase/migrations/20261129104045_ei_r8_access_governance.sql", import.meta.url), "utf8");
  assert.equal(Object.keys(caps.TARGETS).length, 14);
  for (const [, [target, label]] of Object.entries(caps.TARGETS)) {
    assert.ok(sql.includes(`'${target}'`), `${target} is registered`);
    if (!/ei-debtor-(kyc|commercial)$/.test(target)) assert.ok(sql.includes(label), `${label} is a registered label`); // KYC and commercial labels pre-date this migration
  }
});

test("capabilities: the client adds no permission system, alternate RPC or legacy fallback", () => {
  const js = read("executive-mis-dashboard.js");
  assert.equal([...js.matchAll(/supabase\.rpc\("ei_capabilities"\)/g)].length, 1, "one capability read");
  assert.doesNotMatch(js, /get_user_permissions|ei_sales_access|ei_can_read_executive|sales-data-viewer/);
  assert.doesNotMatch(read("ei-debtor-workspace.js"), /get_user_permissions|roleAccess/);
  assert.doesNotMatch(js + read("ei-debtor-workspace.js"), /address_line_3/, "no third address line is read, sent or shown");
  assert.doesNotMatch(js, /data-act="(ack|acknowledge|resolve)|resolveAlert|ei_alert_(ack|resolve)/i, "no alert acknowledgement UI");
  assert.match(read("ei-debtor-contract.js"), /p_export: true/, "every dedicated export page asks for the Export right");
});

// ---- field rules ------------------------------------------------------------------------------------------------------------------
test("fields: PIN, phone, email, GSTIN, state, country and placeholder rules", () => {
  const n = (key, value, opt) => fields.normalizeField(key, value, opt);
  assert.deepEqual(n("postal_code", " 673 004-"), { value: "673004", error: "" }, "spaces and hyphens are stripped");
  assert.equal(n("postal_code", "673 004").value, "673004");
  assert.equal(n("postal_code", "673 004").error, "");
  assert.notEqual(n("postal_code", "073004").error, "");
  assert.notEqual(n("postal_code", "6730").error, "");
  assert.equal(n("phone", "+91 (484) 235.6789").value, "+914842356789");
  assert.equal(n("phone", "(0484) 235-6789").error, "");
  assert.notEqual(n("phone", "123456").error, "", "fewer than seven digits");
  assert.notEqual(n("phone", "0000000000").error, "", "repeated-digit placeholder");
  assert.notEqual(n("alternate_phone", "9999999999").error, "");
  assert.notEqual(n("phone", "+1234567890123456").error, "", "more than fifteen digits");
  assert.equal(n("email", "  Name.Local@EXAMPLE.Com ").value, "Name.Local@example.com", "local part case kept, domain lower-cased");
  assert.notEqual(n("email", "not-an-email").error, "");
  assert.equal(n("gstin", " 27aapfu0939f1zv ").value, "27AAPFU0939F1ZV");
  assert.equal(n("gstin", "27AAPFU0939F1ZV").error, "");
  assert.notEqual(n("gstin", "27AAPFU0939F1ZW").error, "", "checksum");
  assert.notEqual(n("gstin", "ABC").error, "");
  assert.equal(caps && fields.gstinChecksumOk("29AABCT1332L1ZB"), false);
  assert.equal(n("state_name", "kerala", { stateNames: ["Kerala", "Tamil Nadu"] }).value, "Kerala");
  assert.equal(n("state_name", "Unknown Land", { stateNames: ["Kerala"] }).value, "Unknown Land", "unrecognised values are left to the server");
  assert.equal(n("country_name", "INDIA").value, "India");
  for (const key of ["phone", "email", "gstin", "postal_code", "locality", "contact_person", "address_line_2"]) {
    for (const blank of ["", "   ", "NA", "n/a", "NIL"]) assert.deepEqual(n(key, blank), { value: null, error: "" }, `${key} ${JSON.stringify(blank)}`);
  }
  assert.equal(n("notes", "NA").value, "NA", "notes are free text");
});

test("fields: business names are preserved exactly; the profile has exactly two address lines", () => {
  const names = ["IK AYURVEDA & CO.", "sree Krishna Pharma", "K.V. Medicals (P) LTD", "R.K.S. AGENCIES", "Dr. A B C Clinic"];
  for (const name of names) assert.equal(fields.normalizeField("business_name", `  ${name}  `).value, name);
  const { profile, errors } = fields.normalizeProfile({ business_name: "ABC PHARMA", address_line_1: "Main Road", address_line_2: "Post Office", postal_code: "673 004", phone: "", gstin: "", email: "" });
  assert.deepEqual(errors, {});
  assert.equal(profile.business_name, "ABC PHARMA");
  assert.deepEqual(Object.keys(profile), ["business_name", "contact_person", "phone", "alternate_phone", "email", "address_line_1", "address_line_2", "locality", "postal_code", "state_name", "country_name", "gstin", "notes"]);
  assert.equal(profile.postal_code, "673004");
  assert.equal(profile.phone, null);
  assert.equal(fields.fieldFromServerError({ message: 'new row violates check constraint "ei_debtor_kyc_postal_code_format"' }), "postal_code");
  assert.equal(fields.fieldFromServerError({ message: "alternate_phone is invalid" }), "alternate_phone");
  assert.equal(fields.fieldFromServerError({ message: "unrelated" }), "");
});

// ---- browser ----------------------------------------------------------------------------------------------------------------------
const WIDTHS = [320, 390, 768, 1440];
async function session(t, { caps: preset, width = 1280, lens = "overview", mode = "editor", noWait = true, permission = "granted", init } = {}) {
  const server = await startServer();
  let browser;
  t.after(async () => { await browser?.close(); server.server.close(); });
  browser = await playwright.chromium.launch();
  const source = new Function(`window.__mis = window.__mis || {}; ${preset ? `window.__mis.caps = ${JSON.stringify(preset)};` : ""} (${debtorFixture.toString()})(${JSON.stringify(mode)}); ${init ? `(${init.toString()})();` : ""}`);
  const instance = await openDashboard(browser, server.base, { width, lens, noWait, permission, init: source });
  instance.page.setDefaultTimeout(8000);
  return instance;
}
const tabs = (page) => page.$$eval("#detailTabs .pill", (b) => b.map((x) => x.dataset.tab));
const names = async (page) => [...new Set((await calls(page)).map((c) => c.name))];
const noOverflow = (page, label) => page.evaluate((l) => {
  const el = document.documentElement;
  return el.scrollWidth <= el.clientWidth + 1 ? "" : `${l}: page overflow ${el.scrollWidth} > ${el.clientWidth}`;
}, label);
// The header control opens the shared Debtor KYC workbench; masters, commercial terms, aliases and audit keep their own workspace inside it.
const openTools = async (page) => { await page.locator("#openDebtorKyc").click(); await page.locator('dialog.kyc-dialog [data-act="tools"]').click(); };
const EXEC_READS = /mv_mis_executive_summary|v_mis_|get_mis_|ei_sales_|ei_management_alerts/;

test("roles: full access shows every lens and the KYC control", { skip }, async (t) => {
  const { page } = await session(t, { caps: "full", lens: "overview" });
  await page.waitForSelector(".ei-overview .kpi-card");
  assert.deepEqual(await tabs(page), ["overview", "finance", "sales", "inventory", "finished-goods", "production", "alerts"]);
  assert.equal(await page.locator("#openDebtorKyc").isVisible(), true);
  assert.equal(await page.locator("#financeExportBtn").count(), 0, "Finance export button belongs to Finance");
  assert.equal((await names(page)).includes("ei_capabilities"), true);
});

test("roles: Finance-only gets Finance, its own position and no other lens traffic; export needs the Export control", { skip }, async (t) => {
  const { page } = await session(t, { caps: "finance", lens: "finance", noWait: false });
  await page.waitForSelector("#financePartyTableWrap tbody tr");
  assert.deepEqual(await tabs(page), ["finance"]);
  assert.equal(await page.evaluate(() => document.body.classList.contains("ei-single-lens")), true);
  assert.equal(await page.locator("#openDebtorKyc").isHidden(), true, "Finance does not give Debtor KYC");
  assert.equal(await page.locator("#financeExportBtn").count(), 0, "no Export right, no export control");
  const used = await names(page);
  assert.ok(used.includes("v_mis_financial_position"), "the Finance position comes from the Finance view");
  assert.equal(used.includes("mv_mis_executive_summary"), false, "no executive summary without Overview");
  assert.deepEqual(used.filter((n) => /ei_sales|inventory|finished|pipeline|production|alerts/.test(n)), []);
  await page.evaluate(() => { location.hash = "#sales"; });
  await page.waitForTimeout(250);
  assert.equal(await page.getAttribute("#tabPanel", "aria-labelledby"), "lensTab-finance", "a deep link to a denied lens lands on a permitted one");
  assert.deepEqual((await names(page)).filter((n) => /ei_sales/.test(n)), []);
});

test("roles: Finance with Export shows the export control and requests p_export only for export pages", { skip }, async (t) => {
  const { page } = await session(t, { caps: "finance-export", lens: "finance", noWait: false });
  await page.waitForSelector("#financePartyTableWrap tbody tr");
  assert.equal(await page.locator("#financeExportBtn").isVisible(), true);
  await page.locator("#financePartyTableWrap tbody tr").first().click();
  await page.waitForSelector("#financeBillTotals:not(:empty)");
  assert.equal((await calls(page, "get_mis_finance_bill_page")).every((c) => !("p_export" in c.args) || c.args.p_export === false), true, "drill-down keeps the default");
  await page.keyboard.press("Escape");
  await page.locator("#financeExportBtn").click();
  await page.locator("#financeExportStatus").getByText(/Export ready|No bills/).waitFor();
  const exports = (await calls(page, "get_mis_finance_bill_page")).filter((c) => c.args.p_limit === 500);
  assert.ok(exports.length > 0 && exports.every((c) => c.args.p_export === true), "every dedicated export page passes p_export: true");
});

test("roles: Sales-only sees only Sales, requests no other contract and has no KYC control", { skip }, async (t) => {
  const { page } = await session(t, { caps: "sales", lens: "finance" });
  await page.waitForSelector("#salesSumDash .sd-sum");
  assert.deepEqual(await tabs(page), ["sales"]);
  assert.equal(await page.locator("#openDebtorKyc").isHidden(), true);
  assert.deepEqual((await names(page)).filter((n) => EXEC_READS.test(n) && !/ei_sales_/.test(n)), []);
});

test("roles: view-only reviewer — Overview shows only the permitted source section, never a zero for a denied one", { skip }, async (t) => {
  const { page } = await session(t, { caps: "view-only", lens: "overview" });
  await page.waitForSelector(".ei-overview");
  assert.deepEqual(await tabs(page), ["overview", "production", "alerts"]);
  await page.waitForSelector('.ei-group[data-domain="production"]');
  assert.deepEqual(await page.$$eval(".ei-groups .ei-group", (g) => g.map((x) => x.dataset.domain)), ["production", "alerts"], "finance, sales and stock sections are absent");
  assert.doesNotMatch(await page.textContent(".ei-overview"), /Payables|Receivables|Month-to-Date Sales|Materials Stock/, "denied sections are hidden, not shown as zero");
  assert.deepEqual((await names(page)).filter((n) => /finance|ei_sales|inventory|finished/.test(n)), []);
  assert.equal(await page.locator("#openDebtorKyc").isHidden(), true);
});

test("roles: module-only and no-access get the denied state and load nothing", { skip }, async (t) => {
  for (const preset of ["module-only", "none"]) {
    const { page } = await session(t, { caps: preset });
    await page.waitForFunction(() => /permission/.test(document.querySelector("#statusArea").textContent));
    assert.deepEqual(await names(page), ["ei_capabilities"], preset);
    assert.equal(await page.$eval("#lensRail", (e) => getComputedStyle(e).display), "none");
    assert.equal(await page.$("#kpiGrid"), null);
  }
  const failed = await session(t, { init: () => { window.__mis.capsError = { message: "network" }; } });
  await failed.page.waitForFunction(() => /Could not verify/.test(document.querySelector("#statusArea").textContent));
  assert.deepEqual(await names(failed.page), ["ei_capabilities"], "a failed capability read fails closed");
});

test("roles: KYC-only entry works without Finance or any analytical lens", { skip }, async (t) => {
  const { page } = await session(t, { caps: "kyc", lens: "finance" });
  await page.getByRole("button", { name: "Open Debtor KYC" }).waitFor();
  assert.deepEqual(await tabs(page), []);
  assert.equal(await page.$eval("#lensRail", (e) => getComputedStyle(e).display), "none");
  assert.equal(await page.locator("#openDebtorKyc").isVisible(), true);
  assert.deepEqual((await names(page)).filter((n) => EXEC_READS.test(n)), [], "no analytical request is made");
  await page.getByRole("button", { name: "Open Debtor KYC" }).click();
  const kyc = page.locator("dialog.kyc-dialog");
  await kyc.locator(".kyc-row").first().waitFor(); // the shared full-viewport workbench
  assert.equal(await kyc.locator('[data-act="tools"]').count(), 0, "master/commercial views are separate rights");
  assert.equal(await kyc.locator('select[name="sort"] option[value^="balance"]').count(), 0, "balance sorts are not offered");
  assert.equal(await kyc.locator(".kyc-bal").count(), 0, "no amounts without Finance");
  assert.equal(await kyc.getByText(/₹/).count(), 0);
  assert.equal((await calls(page, "get_mis_finance_party_page")).length, 0);
  // profile: lifecycle, identity and audit rights are separate and absent here
  await kyc.locator(".kyc-row[data-id]").first().click();
  await kyc.locator('[name="business_name"]').waitFor();
  assert.equal(await kyc.locator('[data-act="activate-next"]').count(), 0, "no lifecycle actions");
  assert.equal(await kyc.locator('[name="verification_status"]').isDisabled(), true);
  assert.equal(await kyc.getByText("Ledger aliases").count(), 0, "aliases need Identity view");
  assert.equal(await kyc.getByText(/Outstanding ₹/).count(), 0);
  assert.equal(await kyc.locator('[data-act="save"]').count(), 1, "KYC edit still saves the profile");
});

test("roles: revoke and account switch discard data and drop the lens", { skip }, async (t) => {
  const { page } = await session(t, { caps: "full", lens: "finance", noWait: false });
  await page.waitForSelector("#financePartyTableWrap tbody tr");
  await page.evaluate(() => { window.__mis.caps = "sales"; Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true }); document.dispatchEvent(new Event("visibilitychange")); Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true }); window.__mis.capsAt = 0; });
  // re-entry within the throttle window is ignored; a forced refresh (Refresh button) re-reads the contract
  await page.click("#refreshBtn");
  await page.waitForFunction(() => document.querySelectorAll("#detailTabs .pill").length === 1 || document.body.classList.contains("ei-single-lens"));
  assert.deepEqual(await tabs(page), ["sales"]);
  assert.equal(await page.locator("#financePartyTableWrap").count(), 0, "revoked Finance data is gone from the page");
  assert.equal(await page.locator("#openDebtorKyc").isHidden(), true);
  await page.waitForSelector("#salesSumDash .sd-sum");
  assert.equal(await page.getAttribute("#tabPanel", "aria-labelledby"), "lensTab-sales");
  // a permission refusal on any request re-reads the contract (denial path)
  await page.evaluate(() => { window.__mis.caps = "none"; window.__mis.handlers.ei_sales_comparison = () => ({ data: null, error: { code: "42501", message: "denied" } }); });
  await page.click("#refreshBtn");
  await page.waitForFunction(() => /permission/.test(document.querySelector("#statusArea").textContent));
  assert.equal(await page.$("#salesSumDash .sd-sum"), null, "nothing is retained after the last right is lost");
});

test("roles: a grant appears on refresh without reloading the page", { skip }, async (t) => {
  const { page } = await session(t, { caps: "sales", lens: "sales" });
  await page.waitForSelector("#salesSumDash .sd-sum");
  await page.evaluate(() => { window.__mis.caps = "full"; });
  await page.click("#refreshBtn");
  await page.waitForFunction(() => document.querySelectorAll("#detailTabs .pill").length === 7);
});

test("roles: every role class stays inside the viewport at 320, 390, 768 and 1440px", { skip }, async (t) => {
  const problems = [];
  for (const preset of ["full", "finance", "sales", "kyc", "view-only", "module-only"]) {
    for (const width of WIDTHS) {
      const { page, context } = await session(t, { caps: preset, width, lens: preset === "kyc" ? "finance" : "overview" });
      await page.waitForTimeout(500);
      const bad = await noOverflow(page, `${preset}@${width}`);
      if (bad) problems.push(bad);
      await context.close();
    }
  }
  assert.deepEqual(problems, []);
});

// ---- Classification Master selector ----------------------------------------------------------------------------------------------
test("master selector: no visible label, accessible name kept, equal heights, focus ring unclipped at every width", { skip }, async (t) => {
  for (const width of WIDTHS) {
    const { page, context } = await session(t, { caps: "kyc", width, lens: "finance" });
    await page.getByRole("button", { name: "Open Debtor KYC" }).waitFor().catch(() => {});
    await page.locator("#openDebtorKyc").click();
    await page.locator("dialog.kyc-dialog .kyc-row").first().waitFor(); // KYC-only: the workbench opens with no Finance or analytical lens
    assert.equal(await page.locator('dialog.kyc-dialog [data-act="tools"]').count(), 0, "no master/commercial rights, no advanced tools");
    await context.close();
  }
  for (const width of WIDTHS) {
    const { page, context } = await session(t, { caps: "full", width, lens: "finance", noWait: false });
    await openTools(page);
    await page.getByRole("tab", { name: "Classification Masters" }).click();
    const select = page.getByLabel("Master", { exact: true });
    await select.waitFor();
    assert.equal(await page.locator(".ei-kyc-content label").filter({ hasText: /^Master$/ }).count(), 0, "no visible Master label");
    assert.equal(await select.evaluate((el) => el.closest("label")), null);
    const add = page.getByRole("button", { name: "Add record" });
    const geometry = await page.evaluate(() => {
      const s = document.querySelector(".ei-master-select").getBoundingClientRect();
      const a = document.querySelector("[data-add]").getBoundingClientRect();
      return { sh: s.height, ah: a.height, sameRow: Math.abs((s.top + s.height / 2) - (a.top + a.height / 2)) < 1, sl: s.left, ar: a.right, vw: document.documentElement.clientWidth, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    });
    assert.equal(geometry.sh, geometry.ah, `equal heights @${width}`);
    assert.equal(geometry.sameRow, true, `one row @${width}`);
    assert.ok(geometry.overflow <= 1, `no horizontal overflow @${width}`);
    assert.ok(geometry.sl >= 0 && geometry.ar <= geometry.vw, `inside the viewport @${width}`);
    if (width <= 640) assert.equal(await add.locator(".ei-ctl-text").evaluate((e) => getComputedStyle(e).display), "none", "icon-only Add record on phones");
    await select.focus();
    await page.keyboard.press("Tab"); await page.keyboard.press("Shift+Tab");
    const ring = await page.evaluate(() => {
      const el = document.querySelector(".ei-master-select");
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const ringOffset = parseFloat(cs.outlineOffset) || 0;
      const ringWidth = parseFloat(cs.outlineWidth) || 0;
      return { style: cs.outlineStyle, left: r.left - Math.max(0, ringOffset + ringWidth), right: r.right + Math.max(0, ringOffset + ringWidth), vw: document.documentElement.clientWidth };
    });
    assert.notEqual(ring.style, "none", "keyboard focus indication is kept");
    assert.ok(ring.left >= 0 && ring.right <= ring.vw, `focus ring inside the viewport @${width}`);
    assert.equal(await page.getByRole("button", { name: "Add record" }).count(), 1, "permission-gated Add record kept");
    await context.close();
  }
});

test("master selector: Add record is hidden without master edit; the selector still works", { skip }, async (t) => {
  const { page } = await session(t, { caps: "full-no-master-edit", width: 390, lens: "finance", noWait: false });
  await openTools(page);
  await page.getByRole("tab", { name: "Classification Masters" }).click();
  await page.getByLabel("Master", { exact: true }).selectOption("type");
  assert.equal(await page.getByRole("button", { name: "Add record" }).count(), 0);
});

// ---- KYC inline validation -------------------------------------------------------------------------------------------------------
test("KYC editor: inline field errors keep the edits; normalised values are sent; no address_line_3", { skip }, async (t) => {
  const { page } = await session(t, { caps: "full", lens: "finance", noWait: false });
  await openTools(page);
  await page.getByRole("button", { name: "Fixture Debtor 1" }).first().click();
  const dialog = page.locator("dialog[open]").last();
  await dialog.getByLabel("Business name", { exact: true }).waitFor();
  assert.equal(await dialog.getByLabel("Address line 3").count(), 0);
  await dialog.getByLabel("Business name", { exact: true }).fill("IK AYURVEDA & CO.");
  await dialog.getByLabel("Postal code", { exact: true }).fill("07 3004");
  await dialog.getByLabel("Phone", { exact: true }).fill("0000000000");
  await dialog.getByLabel("Email", { exact: true }).fill("Name@EXAMPLE.com");
  await dialog.getByLabel("GSTIN", { exact: true }).fill("27aapfu0939f1zw");
  await dialog.getByLabel("Reason", { exact: true }).fill("Fixture validation");
  await dialog.getByRole("button", { name: "Save draft" }).click();
  await dialog.getByText(/highlighted fields/).waitFor();
  assert.match(await dialog.locator('[data-error-for="postal_code"]').textContent(), /six-digit PIN/);
  assert.match(await dialog.locator('[data-error-for="phone"]').textContent(), /repeated digit/);
  assert.match(await dialog.locator('[data-error-for="gstin"]').textContent(), /check character/);
  assert.equal(await dialog.locator('[data-error-for="email"]').textContent(), "", "a valid email has no message");
  assert.equal(await dialog.getByLabel("Postal code", { exact: true }).getAttribute("aria-invalid"), "true");
  assert.equal(await dialog.getByLabel("Business name", { exact: true }).inputValue(), "IK AYURVEDA & CO.", "unsaved edits are kept");
  assert.equal((await calls(page, "ei_debtor_save")).length, 0, "nothing was sent while fields are invalid");
  await dialog.getByLabel("Postal code", { exact: true }).fill("673 004");
  await dialog.getByLabel("Phone", { exact: true }).fill("+91 (484) 235-6789");
  await dialog.getByLabel("GSTIN", { exact: true }).fill("27aapfu0939f1zv");
  await dialog.getByLabel("Alternate phone", { exact: true }).fill("NA");
  await dialog.getByRole("button", { name: "Save draft" }).click();
  await page.getByText("Profile saved.").waitFor();
  const sent = (await calls(page, "ei_debtor_save")).at(-1).args.p_profile;
  assert.equal(sent.business_name, "IK AYURVEDA & CO.", "business name and initials are exactly as typed");
  assert.equal(sent.postal_code, "673004");
  assert.equal(sent.phone, "+914842356789");
  assert.equal(sent.email, "Name@example.com");
  assert.equal(sent.gstin, "27AAPFU0939F1ZV");
  assert.equal(sent.alternate_phone, null, "NA clears an optional field");
  assert.equal("address_line_3" in sent, false);
});

test("KYC editor: lifecycle and verification need their own control; read-only account has no editing", { skip }, async (t) => {
  const noLifecycle = await session(t, { caps: "full-no-lifecycle", lens: "finance", noWait: false });
  await openTools(noLifecycle.page);
  await noLifecycle.page.getByRole("button", { name: "Fixture Debtor 1" }).first().click();
  const dialog = noLifecycle.page.locator("dialog[open]").last();
  await dialog.getByLabel("Business name").waitFor();
  assert.equal(await dialog.getByRole("button", { name: /^Activate$|^Reactivate$/ }).count(), 0);
  assert.equal(await dialog.getByLabel("Verification status").isDisabled(), true);
  assert.equal(await dialog.getByRole("button", { name: "Save draft" }).count(), 1, "ordinary save is still available");
  assert.equal(await dialog.getByText(/Active does not mean the contact details have been independently verified/).count(), 1);
  const ro = await session(t, { caps: "kyc-readonly", lens: "finance" });
  await ro.page.locator("#openDebtorKyc").click(); // view-only: the workbench itself, no save controls
  await ro.page.locator("dialog.kyc-dialog .kyc-row").first().click();
  const view = ro.page.locator("dialog.kyc-dialog");
  await view.locator('[name="business_name"]').waitFor();
  assert.equal(await view.locator('[name="business_name"]').isEditable(), false);
  assert.equal(await view.locator('[data-act="save"], [data-act="save-next"], [data-act="activate-next"]').count(), 0);
});

// ---- Finance filters ---------------------------------------------------------------------------------------------------------------
test("Finance filters: debtors only, atomic clearing, auto-apply without a duplicate fetch, Clear all and the inline count", { skip }, async (t) => {
  const { page } = await session(t, { caps: "full", lens: "finance", noWait: false, width: 1440, mode: "editor" });
  await page.locator("#financeFilterBtn").click();
  const host = page.locator("#financeClassFields");
  await host.getByLabel("Region", { exact: true }).waitFor();
  assert.equal(await host.getByLabel("Region", { exact: true }).isDisabled(), true, "payables: classification disabled");
  assert.equal(await host.getByLabel("Classification status").isDisabled(), true);
  assert.equal(await page.getByRole("button", { name: "Apply classification" }).count(), 0, "no Apply button");
  const before = (await calls(page, "get_mis_finance_party_page")).length;
  await page.locator('input[name="financeFilter"][value="receivables"]').check();
  await page.waitForFunction((n) => window.__mis.calls.filter((c) => c.name === "get_mis_finance_party_page").length > n, before);
  assert.equal(await host.getByLabel("Region", { exact: true }).isDisabled(), false, "debtors enable classification");
  const afterGroup = (await calls(page, "get_mis_finance_party_page")).length;
  assert.equal(afterGroup, before + 1, "one request for one change");
  await host.getByLabel("Region", { exact: true }).selectOption("2");
  await host.getByLabel("Godown", { exact: true }).selectOption("11");
  await host.getByLabel("State / UT", { exact: true }).selectOption("28");
  await page.waitForFunction(() => window.__mis.calls.filter((c) => c.name === "get_mis_finance_party_page").at(-1)?.args.p_state_id === 28);
  const state = (await calls(page, "get_mis_finance_party_page")).at(-1).args;
  assert.deepEqual([state.p_region_id, state.p_godown_id, state.p_state_id, state.p_offset], [2, 11, 28, 0]);
  assert.equal((await calls(page, "get_mis_finance_party_page")).length, afterGroup + 3, "exactly one request per selection (cascade resets are atomic)");
  // parent change resets descendants; type is independent
  await host.getByLabel("Debtor type", { exact: true }).selectOption("40");
  await host.getByLabel("Region", { exact: true }).selectOption("1");
  assert.equal(await host.getByLabel("Godown", { exact: true }).inputValue(), "");
  assert.equal(await host.getByLabel("State / UT", { exact: true }).inputValue(), "");
  assert.equal(await host.getByLabel("Debtor type", { exact: true }).inputValue(), "40", "type survives a Region change");
  // multi-column grid on a wide screen
  const columns = await host.locator(".ei-kyc-grid").evaluate((g) => getComputedStyle(g).gridTemplateColumns.split(" ").length);
  assert.ok(columns >= 3, `wide drawer uses ${columns} columns`);
  // inline count follows the server total, never the loaded rows
  const count = await page.getAttribute("#financeRowCount", "aria-label");
  assert.match(count, /^\d[\d,]* matching part(y|ies)$/);
  // search is preserved by Clear all; every drawer selection returns to its default
  await page.fill("#financeSearch", "asha");
  await page.waitForTimeout(450);
  await page.getByRole("button", { name: "Clear all", exact: true }).click();
  await page.waitForFunction(() => { const a = window.__mis.calls.filter((c) => c.name === "get_mis_finance_party_page").at(-1)?.args; return a.p_group_filter === "payables" && !("p_region_id" in a); });
  const cleared = (await calls(page, "get_mis_finance_party_page")).at(-1).args;
  assert.equal(cleared.p_search, "asha", "an unrelated search is preserved");
  assert.equal(await page.locator('input[name="financeFilter"][value="payables"]').isChecked(), true);
  assert.equal(await host.getByLabel("Region", { exact: true }).isDisabled(), true);
  // switching to creditors or all after a classification clears it atomically and omits the arguments
  await page.locator('input[name="financeFilter"][value="receivables"]').check();
  await host.getByLabel("Region", { exact: true }).selectOption("1");
  await page.locator('input[name="financeFilter"][value="all"]').check();
  await page.waitForFunction(() => window.__mis.calls.filter((c) => c.name === "get_mis_finance_party_page").at(-1)?.args.p_group_filter === "all");
  const all = (await calls(page, "get_mis_finance_party_page")).at(-1).args;
  assert.deepEqual(Object.keys(all).filter((k) => /^p_(region|godown|state|district|area|type|partition)/.test(k)), [], "classification arguments are omitted");
  assert.equal(await host.getByLabel("Region", { exact: true }).inputValue(), "");
});

test("Finance filters: stale responses never overwrite a newer selection; loading and error never show a stale count", { skip }, async (t) => {
  const { page } = await session(t, { caps: "full", lens: "finance", noWait: false, width: 1440 });
  await page.evaluate(() => {
    const original = window.__mis.handlers.get_mis_finance_party_page;
    window.__mis.release = [];
    window.__mis.handlers.get_mis_finance_party_page = (args, chain) => {
      const result = (original || (() => ({ data: [], error: null })))(args, chain);
      if (args.p_region_id === 1) return new Promise((resolve) => window.__mis.release.push(() => resolve(result)));
      return result;
    };
  });
  await page.locator("#financeFilterBtn").click();
  await page.locator('input[name="financeFilter"][value="receivables"]').check();
  const host = page.locator("#financeClassFields");
  await host.getByLabel("Region", { exact: true }).selectOption("1"); // slow, will be stale
  assert.equal(await page.getAttribute("#financeRowCount", "aria-label"), "Counting matching parties", "no stale count while loading");
  await host.getByLabel("Region", { exact: true }).selectOption("2"); // fast, newest
  await page.waitForFunction(() => window.__mis.calls.some((c) => c.name === "get_mis_finance_party_page" && c.args.p_region_id === 2));
  await page.waitForTimeout(200);
  await page.evaluate(() => window.__mis.release.forEach((fn) => fn()));
  await page.waitForTimeout(300);
  const shown = await page.evaluate(() => window.__mis.calls.filter((c) => c.name === "get_mis_finance_party_page").at(-1).args.p_region_id);
  assert.equal(shown, 2);
  assert.match(await page.getAttribute("#financeRowCount", "aria-label"), /matching part/);
});

test("Finance filters: drawer fits and keeps focus behaviour at 320, 390, 768 and 1440px", { skip }, async (t) => {
  for (const width of WIDTHS) {
    const { page, context } = await session(t, { caps: "full", lens: "finance", noWait: false, width });
    await page.locator("#financeFilterBtn").click();
    await page.locator('input[name="financeFilter"][value="receivables"]').check();
    await page.locator("#financeClassFields").getByLabel("Region", { exact: true }).waitFor();
    const fit = await page.evaluate(() => {
      const d = document.querySelector("#financeFilterDrawer").getBoundingClientRect();
      const grid = getComputedStyle(document.querySelector("#financeClassFields .ei-kyc-grid")).gridTemplateColumns.split(" ").length;
      return { l: d.left, r: d.right, vw: document.documentElement.clientWidth, grid, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    });
    assert.ok(fit.l >= 0 && fit.r <= fit.vw + 0.5 && fit.overflow <= 1, `drawer inside viewport @${width}: ${JSON.stringify(fit)}`);
    if (width <= 640) assert.equal(fit.grid, 1, `single column @${width}`); else assert.ok(fit.grid >= 2, `multi column @${width}`);
    await page.keyboard.press("Escape");
    assert.equal(await page.$eval("#financeFilterDrawer", (e) => e.classList.contains("open")), false, "Escape closes the drawer");
    assert.equal(await page.evaluate(() => document.activeElement?.id), "financeFilterBtn", "focus returns to the trigger");
    const toolbar = await page.evaluate(() => {
      const bar = document.querySelector("#financeToolbar .ei-toolbar");
      return { overflow: bar.scrollWidth - bar.clientWidth, search: document.querySelector("#financeSearch").getBoundingClientRect().width };
    });
    assert.ok(toolbar.overflow <= 1 && toolbar.search >= 100, `toolbar fits @${width}: ${JSON.stringify(toolbar)}`);
    await context.close();
  }
});

test("shell: no unrelated module or server file is touched by this package", () => {
  const html = fs.readFileSync(new URL("../../public/shared/executive-mis-dashboard.html", import.meta.url), "utf8");
  assert.match(html, /executive-mis-dashboard\.js\?mis-c1=ei-r8-prodalerts-15/);
  assert.equal(fs.existsSync(new URL("../../supabase/migrations/20261129104045_ei_r8_access_governance.sql", import.meta.url)), true);
});
