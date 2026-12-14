import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { startServer, SUPABASE_STUB } from "../mis-c1/mis-harness.mjs";
import { kycWorkbenchFixture } from "../mis-c1/ei-debtor-kyc-workbench-fixture.mjs";
import { debtorFixture } from "../mis-c1/ei-debtor-fixture.mjs";
import { stockFixture } from "../mis-c1/ei-stock-fixture.mjs";
import { productionFixture } from "../mis-c1/ei-production-fixture.mjs";
import * as model from "../../public/shared/js/debtor-kyc-model.js";
import * as access from "../../public/shared/js/debtor-kyc-access.js";

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const playwright = process.env.MIS_C1_SKIP_BROWSER === "1" ? null : (() => { try { return require("playwright"); } catch { return null; } })();
const evidenceDir = process.env.KYC_EVIDENCE ? path.join(root, "docs/executive-intelligence-r2/debtor-kyc/workbench-evidence") : null;
if (evidenceDir) fs.mkdirSync(evidenceDir, { recursive: true });

// ---------------------------------------------------------------- pure contract ---------------------------------------------------------
test("access: standalone KYC rights come only from specialized.kyc and controls; EI entry is irrelevant and nothing is invented", () => {
  const flag = (view, edit) => ({ view, edit });
  const payload = (kyc, controls = {}, entry = false) => ({ entry: flag(entry, false), specialized: { kyc }, controls });
  const R = (rights) => ({ ...access.noRights(), ...rights });
  assert.deepEqual(access.kycRightsFromCapabilities(payload(flag(true, true))), R({ view: true, edit: true }));
  assert.deepEqual(access.kycRightsFromCapabilities(payload(flag(true, true), { debtor_lifecycle: true })), R({ view: true, edit: true, lifecycle: true }));
  assert.deepEqual(access.kycRightsFromCapabilities(payload(flag(true, false), { debtor_lifecycle: true, debtor_balance: true })), R({ view: true, edit: false, lifecycle: false }), "a Finance balance control never reaches the non-financial KYC rights");
  assert.deepEqual(access.kycRightsFromCapabilities(payload(flag(false, true), { debtor_lifecycle: true })), access.noRights());
  assert.deepEqual(access.kycRightsFromCapabilities(payload(flag("true", true))), access.noRights(), "only strict true grants");
  for (const bad of [null, undefined, [], "x", {}, { specialized: [] }, { specialized: { kyc: null } }]) assert.deepEqual(access.kycRightsFromCapabilities(bad), access.noRights());
  assert.equal(access.kycAccessFromResponse(payload(flag(true, false)), null).status, "ok");
  assert.equal(access.kycAccessFromResponse(payload(flag(false, false)), null).status, "denied");
  assert.equal(access.kycAccessFromResponse(null, { code: "42501" }).status, "denied");
  assert.equal(access.kycAccessFromResponse(null, { code: "PGRST202" }).status, "unavailable");
  assert.equal(access.kycAccessFromResponse(null, { code: "XX000" }).status, "error");
  assert.deepEqual(access.kycRightsFromWorkspace({ kyc: { view: true, edit: true }, lifecycle: true, balance: true }), R({ view: true, edit: true, lifecycle: true }));
  // Specialist rights are separate and none implies another; a standalone grant never invents one; edit needs view; strict true only.
  const wide = (specialized, controls = {}) => ({ entry: flag(false, false), specialized: { kyc: flag(true, true), ...specialized }, controls });
  assert.deepEqual(access.kycRightsFromCapabilities(wide({ master: flag(true, true) })).master, { view: true, edit: true });
  assert.deepEqual(access.kycRightsFromCapabilities(wide({ master: flag(true, true) })).commercial, { view: false, edit: false }, "masters do not imply commercial terms");
  assert.deepEqual(access.kycRightsFromCapabilities(wide({ commercial: flag(false, true), identity: flag("true", true), audit: flag(true, false) })), R({ view: true, edit: true, audit: { view: true, edit: false } }), "edit without view and non-strict flags grant nothing");
  assert.equal("finance" in access.kycRightsFromCapabilities(wide({})), false, "the non-financial rights have no Finance lens at all");
  assert.deepEqual(access.kycRightsFromWorkspace({ kyc: { view: false }, master: { view: true, edit: true }, commercial: { view: true } }).master, { view: true, edit: true }, "an EI master-only user keeps masters");
  assert.equal(access.hasAnyRight(access.kycRightsFromWorkspace({ kyc: { view: false }, master: { view: true, edit: false } })), true);
  assert.equal(access.hasAnyRight(access.noRights()), false);
  assert.equal(access.kycAccessFromResponse(wide({ kyc: flag(false, false), master: flag(true, false) }), null).status, "ok", "a master-only grant can open the workspace");
  assert.deepEqual(access.kycRightsFromWorkspace({ kyc: { view: false, edit: true }, lifecycle: true, balance: true }), access.noRights(), "edit without view grants nothing");
  assert.equal(access.KYC_MODULE_TARGET, "module:debtor-kyc");
});

test("model: filters map to the canonical 16-argument register call", () => {
  const base = model.defaultState();
  assert.deepEqual(model.registerArgs(base), { p_search: "", p_limit: 50, p_offset: 0, p_sort: "name_asc" });
  const active = model.applyQuick(base, "active_verified");
  assert.deepEqual(model.registerArgs(active, { offset: 100 }), { p_search: "", p_limit: 50, p_offset: 100, p_sort: "name_asc", p_lifecycle: "ACTIVE", p_verification: "VERIFIED", p_completeness: "complete" });
  assert.equal(model.activeQuick(active), "active_verified");
  for (const q of model.QUICK_FILTERS) assert.equal(model.activeQuick(model.applyQuick(base, q.id)), q.id);
  assert.equal(model.activeQuick({ ...base, lifecycle: "ACTIVE" }), null, "a custom combination matches no chip");
  let state = model.setGeo(base, "region_id", "2", {});
  state = model.setGeo(state, "district_id", "unassigned", {});
  state = model.setGeo(state, "area_id", "unassigned", {});
  state = model.toggleMissing(state, "gstin", true);
  const args = model.registerArgs({ ...state, missingMode: "all", search: " Sree ", partition: "unclassified" });
  assert.deepEqual(args, { p_search: "Sree", p_limit: 50, p_offset: 0, p_sort: "name_asc", p_region_id: 2, p_partition: "unclassified", p_missing_fields: ["district", "area", "gstin"], p_missing_mode: "all" });
  assert.equal(model.geoValue(state, "district_id"), "unassigned");
  const cleared = model.setGeo(state, "district_id", "104", {});
  assert.deepEqual(cleared.missing, ["area", "gstin"], "choosing a value replaces Unassigned");
  assert.equal(model.setGeo({ ...base, geo: { ...base.geo, region_id: 1, godown_id: 3, district_id: 9, area_id: 8 } }, "region_id", "2", {}).district_id, undefined);
  assert.deepEqual(model.setGeo({ ...base, geo: { ...base.geo, region_id: 1, godown_id: 3, district_id: 9, area_id: 8 } }, "region_id", "2", {}).geo, { region_id: 2, godown_id: null, state_id: null, district_id: null, area_id: null, type_id: null });
  // The module is strictly non-financial: a stale or tampered state can never send a balance sort or the Finance-derived UNMAPPED scope.
  assert.equal(model.registerArgs({ ...base, sort: "balance_desc" }).p_sort, "name_asc");
  assert.ok(!model.sortsFor().some(([k]) => k.startsWith("balance")));
  assert.ok(!model.LIFECYCLES.some(([k]) => k === "UNMAPPED"));
  assert.deepEqual(model.exportArgs(active), { p_search: "", p_sort: "name_asc", p_lifecycle: "ACTIVE", p_verification: "VERIFIED", p_completeness: "complete" }, "the export carries the filters but never paging");
  assert.deepEqual(model.exportArgs(active, { entire: true }), {}, "the entire register is an empty argument object");
});

test("model: quick-filter counts come from the server summary and reconcile with the filters they send", () => {
  const summary = { registered: 1900, active_verified: 1505, pending: 395, draft: 353, review: 177, no_profile: 42, inactive: 0, invalid_active: 0, incomplete_classification: 300, unmapped: 3 };
  const m = model.summaryModel(summary, {});
  assert.deepEqual(m.chips.map((c) => [c.id, c.count]), [["all", 1900], ["active_verified", 1505], ["pending", 395], ["draft", 353], ["review", 177], ["incomplete", 300], ["no_profile", 42]]);
  assert.equal(m.pct, 79.2);
  assert.equal(model.summaryModel(null, {}).chips[0].count, null);
});

test("model: save payload preserves NULLs, sends only what changed and never invents values", () => {
  const data = { identity: { id: 9 }, revision: 4, profile: { business_name: "Old Name", phone: "9810019317", email: null, gstin: null, verification_status: "UNVERIFIED" }, status: "DRAFT" };
  const initialValues = model.formFromProfile(data);
  const klass = { region_id: 1, godown_id: 1, state_id: 1, district_id: null, area_id: null, type_id: null };
  const run = (change, classValues = klass, extra = {}) => model.buildSave({ data, values: { ...initialValues, ...change }, initialValues, classValues, initialClass: klass, action: "SAVE", reason: "  because  ", canLifecycle: false, ...extra });
  const none = run({});
  assert.equal(none.changed, false);
  assert.deepEqual(none.args, { p_id: 9, p_revision: 4, p_class: null, p_profile: null, p_action: "SAVE", p_reason: "because" });
  const edited = run({ email: " Shop@Example.COM ", postal_code: "682 001", contact_person: "   " });
  assert.deepEqual(edited.args.p_profile, { email: "Shop@example.com", postal_code: "682001" }, "blank optional fields stay absent (NULL), not sent as empty strings");
  assert.equal(edited.args.p_class, null);
  const cleared = run({ phone: "" });
  assert.deepEqual(cleared.cleared, ["phone"]);
  assert.deepEqual(cleared.args.p_profile, { phone: null }, "an intentionally emptied stored value is sent as JSON null");
  assert.equal(cleared.changed, true);
  const mixed = run({ phone: "  ", email: "new@example.com", contact_person: "Asha" });
  assert.deepEqual(mixed.args.p_profile, { phone: null, email: "new@example.com", contact_person: "Asha" }, "untouched fields stay omitted; cleared -> null; changed -> value");
  assert.ok(!("business_name" in mixed.args.p_profile) && !("gstin" in mixed.args.p_profile));
  const alreadyEmpty = run({ alternate_phone: "" });
  assert.equal(alreadyEmpty.args.p_profile, null, "a field that was empty and stays empty is never sent as null");
  assert.equal(alreadyEmpty.changed, false);
  assert.equal(run({ verification_status: "REVIEW" }, undefined, { canLifecycle: false }).args.p_profile, null, "verification is never cleared and needs the lifecycle right");
  const bad = run({ postal_code: "012", gstin: "BAD" });
  assert.deepEqual(Object.keys(bad.errors).sort(), ["gstin", "postal_code"]);
  const reclass = run({}, { ...klass, district_id: 104, state_id: 1 });
  assert.deepEqual(reclass.args.p_class, { region_id: 1, godown_id: 1, state_id: 1, district_id: 104, area_id: null, type_id: null }, "classification is a full replacement");
  const noState = run({}, { region_id: 2, godown_id: 2, state_id: null, district_id: null, area_id: null, type_id: null });
  assert.ok(!("state_id" in noState.args.p_class), "an empty State is omitted so the server derives it");
  assert.equal(run({ verification_status: "VERIFIED" }).args.p_profile, null, "verification is never part of a field save; it is a separate status-only action");
  assert.equal(run({ verification_status: "VERIFIED" }, klass, { canLifecycle: true }).args.p_profile, null);
});

test("model: stale-revision reconciliation names overlapping edits and keeps the person's values", () => {
  const initial = { business_name: "A", phone: "1111111", email: "", verification_status: "UNVERIFIED" };
  const base = { identity: { id: 1 }, revision: 2, profile: { business_name: "A", phone: "1111111" }, classification: { region_id: 1 }, status: "DRAFT" };
  const latest = { ...base, revision: 3, profile: { business_name: "A", phone: "2222222", email: "x@y.io" } };
  const result = model.reconcile({ initialValues: { ...model.formFromProfile(base) }, values: { ...model.formFromProfile(base), phone: "3333333", business_name: "Mine" }, initialClass: { region_id: 1 }, classValues: { region_id: 1 }, latest, lookups: {} });
  assert.deepEqual(result.conflicts, ["phone"]);
  assert.equal(result.revision, 3);
  assert.ok(result.theirChanges >= 2);
  void initial;
});

test("model: neighbours skip unmapped rows; view persistence is sanitised", () => {
  const rows = [{ debtor_id: 1 }, { debtor_id: null }, { debtor_id: 3 }];
  assert.equal(model.neighbour(rows, 1, 1), 3);
  assert.equal(model.neighbour(rows, 3, -1), 1);
  assert.equal(model.neighbour(rows, 3, 1), null);
  const round = model.parseView(model.serializeView({ ...model.defaultState(), search: "x", lifecycle: "DRAFT", missing: ["gstin", "nonsense"], geo: { ...model.defaultState().geo, district_id: 5 } }, 7, 120));
  assert.equal(round.state.search, "x"); assert.equal(round.state.lifecycle, "DRAFT"); assert.deepEqual(round.state.missing, ["gstin"]); assert.equal(round.state.geo.district_id, 5);
  assert.equal(round.selectedId, 7); assert.equal(round.loaded, 120);
  assert.deepEqual(model.parseView("{broken").state, model.defaultState());
  assert.equal(model.parseView(JSON.stringify({ state: { sort: "drop table", lifecycle: "x" } })).state.sort, "name_asc");
});

test("integration: one canonical implementation; no second module, RPC signature or EI data path", () => {
  const dashboard = read("public/shared/js/executive-mis-dashboard.js");
  assert.match(dashboard, /mountDebtorKycWorkbench\(el\.querySelector\("\.kyc-host"\)/, "EI shortcut mounts the shared workbench");
  assert.match(read("public/shared/js/debtor-kyc.js"), /mountDebtorKycWorkbench\(root/, "standalone page mounts the same workbench");
  const wb = read("public/shared/js/debtor-kyc-workbench.js");
  const rpcs = new Set([...wb.matchAll(/read\("([a-z_]+)"/g)].map((m) => m[1]));
  assert.deepEqual([...rpcs].sort(), ["ei_debtor_alias_set", "ei_debtor_kyc_export", "ei_debtor_kyc_register_page", "ei_debtor_lookups", "ei_debtor_profile", "ei_debtor_save"]);
  const identity = read("public/shared/js/debtor-kyc-identity.js");
  assert.deepEqual([...new Set([...identity.matchAll(/read\("([a-z_]+)"/g)].map((m) => m[1]))].sort(), ["ei_debtor_create", "ei_debtor_kyc_register_page", "ei_debtor_tally_master_pending", "ei_debtor_tally_master_reconcile"]);
  // Strictly non-financial: no Finance-gated RPC, amount, balance or ageing vocabulary anywhere in the workbench modules.
  for (const f of ["workbench", "model", "masters", "commercial", "audit", "identity", "access", "ui"]) {
    const src = read(`public/shared/js/debtor-kyc-${f}.js`).replace(/^\s*\/\/.*$/gm, ""); // code only; comments may name what is excluded
    assert.doesNotMatch(src, /ei_debtor_register_page|read\("ei_debtor_register"|ei_debtor_unmapped|get_mis_|balance_desc|outstanding_amount|ageing/i, `${f} requests or renders no Finance data`);
  }
  const sections = { masters: ["ei_debtor_master_set"], commercial: ["ei_debtor_commercial_lookup", "ei_debtor_scheme_page", "ei_debtor_terms_get", "ei_debtor_terms_history", "ei_debtor_terms_set", "ei_debtor_terms_withdraw"], audit: ["ei_debtor_audit_page"] };
  for (const [name, expected] of Object.entries(sections)) {
    const source = read(`public/shared/js/debtor-kyc-${name}.js`);
    assert.deepEqual([...new Set([...source.matchAll(/read\("([a-z_]+)"/g)].map((m) => m[1]))].sort(), expected, `${name} uses only its canonical contracts`);
    assert.doesNotMatch(source, /get_mis_|ei_sales|ei_management_alerts|v_mis_|executive-mis-dashboard/, `${name} requests no Executive Intelligence data`);
  }
  assert.equal(fs.existsSync(path.join(root, "public/shared/js/ei-debtor-workspace.js")) && /mountDebtorWorkspace/.test(read("public/shared/js/ei-debtor-workspace.js")), false, "the legacy parallel workspace is gone");
  assert.doesNotMatch(read("public/shared/js/executive-mis-dashboard.js"), /mountDebtorWorkspace|openKycTools/, "EI has no second tools implementation");
  const page = read("public/shared/js/debtor-kyc.js");
  assert.deepEqual([...new Set([...page.matchAll(/rpc\("([a-z_]+)"/g)].map((m) => m[1]))], ["ei_capabilities"]);
  assert.doesNotMatch(wb + page, /executive-mis-dashboard|ei_sales|get_mis_|v_mis_|ei_management_alerts/, "KYC-only accounts never request EI datasets");
  const migrations = fs.readdirSync(path.join(root, "supabase/migrations")).filter((f) => /^2026121[23][0-9]+_debtor_kyc/.test(f));
  assert.deepEqual(migrations.sort(), ["20261212150000_debtor_kyc_live_contract_snapshot.sql", "20261212151000_debtor_kyc_module_registration.sql", "20261213044532_debtor_kyc_server_final.sql"], "the client adds no migration; all three are inherited through main");
  const snapshot = read("supabase/migrations/20261212150000_debtor_kyc_live_contract_snapshot.sql");
  assert.equal((snapshot.match(/CREATE OR REPLACE FUNCTION public\.ei_debtor_register_page/g) || []).length, 1);
  assert.match(snapshot, /p_missing_fields text\[\] DEFAULT '\{\}'::text\[\], p_missing_mode text DEFAULT 'any'::text\)/);
  assert.deepEqual([...snapshot.matchAll(/DROP FUNCTION[^;]*;/gi)].map((m) => m[0].replace(/\s+/g, " ")), ["DROP FUNCTION IF EXISTS public.ei_debtor_register_page(text,integer,integer,text,integer,integer,bigint,bigint,bigint,text,bigint);"], "only the retired 11-argument register is dropped, without CASCADE");
  assert.match(snapshot, /REVOKE ALL ON FUNCTION public\.ei_debtor_register_page\([^)]*\) FROM PUBLIC, anon, service_role;/);
  assert.match(snapshot, /GRANT EXECUTE ON FUNCTION public\.ei_debtor_register_page\([^)]*\) TO authenticated;/);
  assert.match(snapshot, /NOTIFY pgrst, 'reload schema'/);
  assert.doesNotMatch(snapshot, /GRANT[^;]*ei_has_capability/i, "the authorisation function keeps its existing ACL");
  assert.doesNotMatch(snapshot, /user_permissions_canonical/i, "no user grants");
  const reg = read("supabase/migrations/20261212151000_debtor_kyc_module_registration.sql");
  assert.match(reg, /'debtor-kyc','module:debtor-kyc'/);
  assert.match(reg, /'debtor-kyc','pwa','public\/shared\/debtor-kyc\.html'/);
  assert.match(reg, /'debtor-kyc','electron','public\/shared\/debtor-kyc\.html'/);
  assert.doesNotMatch(reg, /INSERT INTO public\.user_permissions/i);
  // The protected service worker is deliberately untouched: assets are cache-busted by version query, the page HTML is network-first.
  assert.match(read("public/shared/debtor-kyc.html"), /debtor-kyc\.js\?v=[0-9a-z-]+/);
  assert.match(read("public/shared/debtor-kyc.html"), /sasv-debtor-kyc-workbench\.css\?v=[0-9a-z-]+/);
  assert.match(read("public/shared/executive-mis-dashboard.html"), /sasv-debtor-kyc-workbench\.css/);
});

// ---------------------------------------------------------------- browser ---------------------------------------------------------------
const kycFixture = { toString: () => `() => (${kycWorkbenchFixture})()` };
const eiFixture = { toString: () => `(m) => { (${debtorFixture})(m); (${stockFixture})(m); (${productionFixture})("editor", {}); (${kycWorkbenchFixture})(); }` };
async function withBrowser(run) {
  const browser = await playwright.chromium.launch();
  const { server, base } = await startServer({ port: 0, fixture: kycFixture });
  try { await run(browser, base); } finally { await browser.close(); server.close(); }
}
async function open(browser, base, caps, { width = 1440, height = 900, page: where = "/shared/debtor-kyc.html" } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, timezoneId: "UTC" });
  const page = await context.newPage();
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  await page.route("**/*", (route) => {
    const u = route.request().url();
    if (u.startsWith(base)) return route.continue();
    if (u.includes("esm.sh/@supabase/supabase-js")) return route.fulfill({ status: 200, contentType: "text/javascript", body: SUPABASE_STUB });
    return route.abort();
  });
  await page.goto(`${base}${where}?caps=${caps}`);
  return { context, page, errors };
}
const rpcCalls = (page, name) => page.evaluate((n) => window.__mis.calls.filter((c) => c.kind === "rpc" && (!n || c.name === n)).map((c) => ({ name: c.name, args: c.args })), name);
// The Overview is the landing section; the register tests move to Debtors first (the Overview itself is covered by debtor-kyc-overview.test.mjs).
const ready = async (page) => {
  await page.waitForSelector(".kyc-wb [data-section]:not([hidden])", { timeout: 8000 });
  if (await page.locator('[data-section="overview"]:not([hidden])').count()) { const tab = page.locator('[data-section-tab="register"]'); if (await tab.isVisible()) await tab.click(); else await page.locator("[data-section-select]").selectOption("register"); }
  return page.waitForSelector(".kyc-row", { timeout: 8000 });
};
// Quick views live in the filter drawer (EI list pattern): open it, pick the view, close it again.
const quick = async (page, id) => {
  if (await page.locator('[data-act="drawer"]').getAttribute("aria-expanded") !== "true") await page.locator('[data-act="drawer"]').click();
  await page.locator(`label[data-quick="${id}"]`).click();
  await page.locator('.kyc-drawer-foot [data-act="drawer-close"]').click();
};
const quickCount = (page, id) => page.locator(`[data-quick="${id}"] b`).evaluate((el) => el.textContent);
const quickOn = (page, id) => page.locator(`[data-quick="${id}"] input`).isChecked();
const meta = (page) => page.locator("[data-meta]").evaluate((el) => el.textContent);
// The profile is a full-page modal over the register: return to the register before using its controls.
const toRegister = async (page) => { if (await page.locator(".kyc-wb").getAttribute("data-pane") === "detail") { await page.locator('.kyc-detail-pane [data-act="back"]').first().click(); await page.waitForFunction(() => document.querySelector(".kyc-wb").dataset.pane === "list"); } };
const shot = async (page, name) => { if (evidenceDir) await page.screenshot({ path: path.join(evidenceDir, name + ".png") }); };
// Verified profiles are locked for ordinary editing, so edit-flow tests work on an unprotected draft.
const openDraft = async (page) => {
  await quick(page, "draft");
  await page.waitForFunction(() => /of 84/.test(document.querySelector("[data-meta]").textContent));
  const id = await page.locator(".kyc-row").first().getAttribute("data-id");
  await page.locator(`.kyc-row[data-id="${id}"]`).click(); await page.waitForSelector(".kyc-form");
  return id;
};
const openRowByName = async (page, id) => { await toRegister(page); await page.locator(`.kyc-row[data-id="${id}"]`).click(); await page.waitForSelector(".kyc-form"); };

test("standalone Marketing operator: view, classify, save draft, create profile; no lifecycle, no EI data", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "marketing");
    await ready(page);
    await shot(page, "01-register-desktop-1440");
    const names = new Set((await rpcCalls(page)).map((c) => c.name));
    assert.deepEqual([...names].sort(), ["ei_capabilities", "ei_debtor_kyc_overview", "ei_debtor_kyc_register_page", "ei_debtor_lookups"], "only the non-financial KYC contracts are requested");
    assert.equal(await page.locator(".kyc-bal").count(), 0, "no balance without the Finance-backed control");
    assert.equal(await quickCount(page, "draft"), "84");
    // Draft with an empty area and type: classify, save a draft, never activate.
    await quick(page, "draft");
    await page.waitForFunction(() => document.querySelector("[data-meta]").textContent.includes("of 84"));
    const first = await page.locator(".kyc-row").first().getAttribute("data-id");
    await openRowByName(page, first);
    await shot(page, "02-profile-draft-1440");
    assert.equal(await page.locator('[data-act="activate-next"]').count(), 0, "no activation without the lifecycle permission");
    assert.equal(await page.locator('[data-act="inactivate"]').count(), 0, "no inactivation without the lifecycle permission");
    assert.equal(await page.locator('[name="verification_status"]').count(), 0, "verification is a status display, never an editable field");
    await page.selectOption('select[name="cls:area_id"]', { index: 1 });
    await page.selectOption('select[name="cls:type_id"]', { index: 1 });
    await page.fill('[name="email"]', "Sales@Example.COM");
    assert.equal(await page.locator('.kyc-actions [name="reason"]').inputValue(), "Marketing KYC completion", "the reason starts from an editable template");
    await page.fill('[name="reason"]', "");
    await page.locator('[data-act="save"]').click();
    assert.match(await page.locator("[data-form-err]").innerText(), /Enter a reason/, "reason is required before anything is sent");
    await page.fill('[name="reason"]', "Marketing KYC completion");
    await page.fill('[name="reason"]', "Marketing KYC completion");
    await page.locator('[data-act="save"]').click();
    await page.waitForSelector(".kyc-toast.show");
    const save = await page.evaluate(() => window.__mis.saves.at(-1));
    assert.equal(save.p_action, "SAVE");
    assert.equal(save.p_reason, "Marketing KYC completion");
    assert.equal(save.p_profile.email, "Sales@example.com");
    assert.deepEqual(Object.keys(save.p_profile), ["email"], "unchanged and empty fields are not sent");
    assert.ok(save.p_class.area_id && save.p_class.type_id && save.p_class.region_id);
    // Row and counts refreshed from the server, not patched blindly.
    await page.waitForFunction((id) => /^\d+%$/.test(document.querySelector(`.kyc-row[data-id="${id}"] .kyc-pct`)?.textContent || ""), first);
    // Missing profile: create it for a known identity.
    await toRegister(page);
    await quick(page, "no_profile");
    await page.waitForFunction(() => document.querySelector("[data-meta]").textContent.includes("of 21"));
    const blank = await page.locator(".kyc-row").first().getAttribute("data-id");
    await openRowByName(page, blank);
    assert.match(await page.locator('[data-act="save"]').innerText(), /Create draft/);
    await page.fill('[name="business_name"]', "Fixture New Business");
    await page.fill('[name="reason"]', "Marketing KYC completion");
    await page.locator('[data-act="save"]').click();
    await page.waitForSelector(".kyc-toast.show");
    const created = await page.evaluate(() => window.__mis.saves.at(-1));
    assert.equal(created.p_revision, 0, "a missing profile starts at revision 0");
    assert.deepEqual(created.p_profile, { business_name: "Fixture New Business" });
    assert.equal(created.p_class, null);
    assert.deepEqual(errors, []);
  });
});

test("supervisor: Activate & Next needs all six mandatory fields and advances; Save & Next keeps filter position", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "supervisor");
    await ready(page);
    await quick(page, "review");
    await page.waitForFunction(() => document.querySelector("[data-meta]").textContent.includes("of 42"));
    // Review drafts in this fixture are complete: activate the first and land on the second.
    const ids = await page.locator(".kyc-row").evaluateAll((rows) => rows.filter((r) => /Draft/.test(r.innerText)).map((r) => Number(r.dataset.id)));
    await openRowByName(page, ids[0]);
    const activate = page.locator('[data-act="activate-next"]');
    assert.equal(await activate.count(), 1);
    // Incomplete: clear the area -> activation is blocked client-side and nothing is sent.
    await page.selectOption('select[name="cls:area_id"]', "");
    assert.equal(await activate.isDisabled(), true);
    await page.selectOption('select[name="cls:area_id"]', { index: 1 });
    assert.equal(await activate.isDisabled(), false);
    await page.fill('[name="reason"]', "Supervisor activation");
    await activate.click();
    const afterId = await page.evaluate((id) => { const rows = [...document.querySelectorAll(".kyc-row[data-id]")]; return Number(rows[rows.findIndex((r) => Number(r.dataset.id) === id) + 1].dataset.id); }, ids[0]);
    await page.waitForFunction((id) => document.querySelector(".kyc-dh-main p")?.innerText.includes(`ID ${id}`), afterId);
    const save = await page.evaluate(() => window.__mis.saves.at(-1));
    assert.equal(save.p_action, "ACTIVATE");
    assert.equal(await quickOn(page, "review"), true, "filter persists while moving between profiles");
    assert.match(await meta(page), /of 42/);
    await page.waitForFunction(() => /Active/.test(document.querySelector('.kyc-row .kyc-badge')?.textContent || ""));
    // Summary counts refreshed from the server (global, authorised scope).
    const verified = Number(await quickCount(page, "active_verified"));
    assert.ok(verified >= 252);
    // A standalone supervisor can inactivate without the legacy EI tools: audited, reason required, no pending edits, status-only call.
    await openRowByName(page, ids[0]);
    const inactivate = page.locator('[data-act="inactivate"]');
    assert.equal(await inactivate.count(), 1, "Inactivate is offered for an active debtor to the lifecycle supervisor");
    await page.fill('[name="locality"]', "Unsaved");
    await page.fill('[name="reason"]', "Closed trading");
    await inactivate.click();
    assert.match(await page.locator("[data-form-err]").innerText(), /Save or discard your edits first/);
    await page.fill('[name="locality"]', await page.evaluate((id) => window.__kyc.data.find((d) => d.id === id).profile?.locality ?? "", ids[0]));
    await page.fill('[name="reason"]', "");
    await inactivate.click();
    assert.match(await page.locator("[data-form-err]").innerText(), /Enter a reason/);
    page.once("dialog", (dialog) => dialog.accept());
    await page.fill('[name="reason"]', "Closed trading");
    await inactivate.click();
    await page.waitForSelector(".kyc-toast.show");
    const inactive = await page.evaluate(() => window.__mis.saves.at(-1));
    assert.deepEqual([inactive.p_action, inactive.p_class, inactive.p_profile, inactive.p_reason], ["INACTIVATE", null, null, "Closed trading"]);
    assert.equal(await page.evaluate((id) => window.__kyc.data.find((d) => d.id === id).lifecycle, ids[0]), "INACTIVE");
    assert.equal(await inactivate.count(), 0, "an inactive debtor offers Reactivate, not Inactivate");
    assert.match(await page.locator('[data-act="activate-next"]').innerText(), /Reactivate/);
    assert.deepEqual(errors, []);
  });
});

test("View Only: no save controls, read-only fields, still navigable", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page } = await open(browser, base, "viewonly");
    await ready(page);
    const id = await page.locator(".kyc-row").first().getAttribute("data-id");
    await openRowByName(page, id);
    assert.equal(await page.locator(".kyc-actions").count(), 0);
    assert.equal(await page.locator('[data-act="save"], [data-act="save-next"], [data-act="activate-next"]').count(), 0);
    assert.equal(await page.locator('select[name="cls:region_id"]').isDisabled(), true);
    assert.equal(await page.locator('[name="phone"]').getAttribute("readonly"), "");
    assert.match(await page.locator(".kyc-dh-badges").innerText(), /View only/);
    await page.keyboard.press("Control+s");
    assert.equal((await page.evaluate(() => window.__mis.saves.length)), 0);
    assert.equal(await page.locator('[data-act="next"]').isEnabled(), true);
  });
});

test("no access and failed capability read: closed, no register or lookup request", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    for (const caps of ["none", "error"]) {
      const { page } = await open(browser, base, caps);
      await page.waitForSelector(".kyc-denied");
      assert.deepEqual([...new Set((await rpcCalls(page)).map((c) => c.name))], ["ei_capabilities"]);
      assert.equal(await page.locator(".kyc-row").count(), 0);
    }
  });
});

test("filtration: quick-filter counts reconcile with server totals; geography, Unassigned and Any/All work for drafts; paging is server-side", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "marketing");
    await ready(page);
    const count = async (id) => Number(await quickCount(page, id));
    const total = async () => Number((await meta(page)).match(/of ([\d,]+)/)[1].replace(/,/g, ""));
    for (const id of ["all", "active_verified", "pending", "draft", "review", "incomplete", "no_profile"]) {
      await quick(page, id);
      await page.waitForFunction(() => !document.querySelector("[data-meta]").textContent.startsWith("Loading"), id);
      await page.waitForTimeout(80);
      assert.equal(await total(), await count(id), `chip ${id} reconciles with the filtered total`);
    }
    // Server-side paging: the first page is 50; more arrive from offset 50, not by filtering the loaded page.
    await quick(page, "all");
    await page.waitForFunction(() => document.querySelectorAll(".kyc-row").length === 50);
    await page.locator('[data-act="more"]').click();
    await page.waitForFunction(() => document.querySelectorAll(".kyc-row").length === 100);
    assert.ok((await rpcCalls(page, "ei_debtor_kyc_register_page")).some((c) => c.args.p_offset === 50 && c.args.p_limit === 50));
    // Advanced: Unassigned district AND not-filled GSTIN, any vs all; geography narrows drafts.
    await page.locator('[data-act="drawer"]').click();
    await page.selectOption('select[name="lifecycle"]', "DRAFT");
    await page.waitForFunction(() => /of 84/.test(document.querySelector("[data-meta]").textContent));
    await shot(page, "03-filter-drawer-1440");
    await page.selectOption('select[name="geo:region_id"]', "1");
    await page.waitForFunction(() => /of \d+/.test(document.querySelector("[data-meta]").textContent) && !/of 84/.test(document.querySelector("[data-meta]").textContent));
    const kerala = await total();
    assert.ok(kerala > 0 && kerala < 84, "region filter applies to partially classified drafts");
    await page.selectOption('select[name="geo:district_id"]', "unassigned");
    await page.waitForTimeout(150);
    const unassigned = await total();
    const args = (await rpcCalls(page, "ei_debtor_kyc_register_page")).at(-1).args;
    assert.deepEqual(args.p_missing_fields, ["district"]);
    assert.equal(args.p_missing_mode, "any");
    assert.equal(args.p_region_id, 1); assert.equal(args.p_lifecycle, "DRAFT");
    await page.check('[data-missing="gstin"]');
    await page.waitForTimeout(150);
    assert.equal(await total(), kerala, "ANY(district, gstin): GSTIN is empty for every fixture debtor, so every region draft matches");
    assert.ok(kerala >= unassigned);
    await page.check('[name="missingMode"][value="all"]');
    await page.waitForTimeout(150);
    const all = (await rpcCalls(page, "ei_debtor_kyc_register_page")).at(-1).args;
    assert.deepEqual(all.p_missing_fields, ["district", "gstin"]); assert.equal(all.p_missing_mode, "all");
    assert.ok(await total() <= unassigned);
    await page.locator('.kyc-drawer [data-act="clear-all"]').click();
    await page.waitForFunction(() => /of 420/.test(document.querySelector("[data-meta]").textContent));
    // Balance sorting is not offered without the Finance-backed control.
    assert.equal(await page.locator('input[name="sort"][value^="balance"]').count(), 0);
    assert.deepEqual(errors, []);
  });
});

test("Finance-authorised KYC user receives only non-financial KYC data: no balance, sort, unmapped scope or Finance request", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "finance-kyc");
    await ready(page);
    assert.equal(await page.locator(".kyc-bal").count(), 0, "register rows carry no amounts");
    assert.equal(await page.locator('input[name="sort"][value^="balance"]').count(), 0, "no balance sort for a Finance-authorised user either");
    assert.equal(await page.locator('[data-lifecycle="UNMAPPED"]').count(), 0, "no Finance-derived unmapped scope");
    assert.equal(await quickCount(page, "all"), "420", "only registered debtors are counted (no unmapped ledgers)");
    await openRowByName(page, await page.locator(".kyc-row[data-id]").first().getAttribute("data-id"));
    assert.equal(await page.locator(".kyc-chip-info").count(), 0, "no outstanding amount in the profile header");
    assert.doesNotMatch(await page.locator("body").innerText(), /Outstanding|Ageing|Balance|₹/);
    const names = [...(await callNames(page))];
    assert.deepEqual(names.filter((n) => /^get_mis_|^ei_debtor_register$|^ei_debtor_register_page$|ei_sales|unmapped/.test(n)), [], "no Finance-gated RPC was ever requested");
    assert.equal(await page.evaluate(() => window.__mis.legacyRegisterCalls.length), 0);
    assert.ok((await rpcCalls(page, "ei_debtor_kyc_register_page")).every((c) => !/balance|UNMAPPED/.test(JSON.stringify(c.args))));
    assert.deepEqual(errors, []);
  });
});

test("unsaved edits are protected; stale revisions never overwrite silently", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "marketing");
    await ready(page);
    await quick(page, "draft");
    await page.waitForFunction(() => /of 84/.test(document.querySelector("[data-meta]").textContent));
    const ids = await page.locator(".kyc-row").evaluateAll((rows) => rows.slice(0, 3).map((r) => Number(r.dataset.id)));
    await openRowByName(page, ids[0]);
    await page.fill('[name="locality"]', "Edited locality");
    assert.equal(await page.locator("[data-dirty]").isVisible(), true);
    await page.locator('.kyc-detail-pane [data-act="back"]').click();
    assert.equal(await page.locator("[data-guard]").isVisible(), true, "navigating away offers Save / Discard / Keep editing");
    assert.match(await page.locator(".kyc-dh-main p").innerText(), new RegExp(`ID ${ids[0]}`), "still on the edited debtor");
    await page.locator('[data-act="guard-stay"]').click();
    assert.equal(await page.locator('[name="locality"]').inputValue(), "Edited locality");
    // A colleague saves the same debtor first.
    await page.evaluate(([id]) => window.__kyc.concurrent(id, { phone: "9876543210" }), [ids[0]]);
    await page.fill('[name="reason"]', "Marketing KYC completion");
    await page.locator('[data-act="save"]').click();
    await page.waitForSelector(".kyc-conflict");
    await shot(page, "04-stale-revision-conflict");
    assert.match(await page.locator(".kyc-conflict").innerText(), /changed since you opened it/);
    const overwritten = await page.evaluate((id) => window.__kyc.data.find((d) => d.id === id).profile.locality, ids[0]);
    assert.notEqual(overwritten, "Edited locality", "nothing was overwritten");
    assert.equal(await page.locator('[name="locality"]').inputValue(), "Edited locality", "my edits are still on screen");
    await page.locator('[data-act="conflict-mine"]').click();
    await page.waitForSelector(".kyc-banner");
    await page.fill('[name="reason"]', "Marketing KYC completion");
    await page.locator('[data-act="save"]').click();
    await page.waitForSelector(".kyc-toast.show");
    const row = await page.evaluate((id) => window.__kyc.data.find((d) => d.id === id).profile, ids[0]);
    assert.equal(row.locality, "Edited locality"); assert.equal(row.phone, "9876543210", "the colleague's change is preserved");
    // Discard path.
    await openRowByName(page, ids[1]);
    await page.fill('[name="locality"]', "Throwaway");
    await page.locator('.kyc-detail-pane [data-act="back"]').click();
    await page.locator('[data-act="guard-discard"]').click();
    await page.waitForFunction(() => document.querySelector(".kyc-wb").dataset.pane === "list");
    await openRowByName(page, ids[2]);
    assert.equal(await page.locator('[name="locality"]').inputValue() !== "Throwaway", true, "discarded edit is gone");
    assert.deepEqual(errors, []);
  });
});

test("intentional clearing: emptied stored fields go as JSON null, untouched fields are omitted, and a concurrent edit is reconciled without loss", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "marketing");
    await ready(page);
    await quick(page, "draft");
    await page.waitForFunction(() => /of 84/.test(document.querySelector("[data-meta]").textContent));
    const candidates = await page.evaluate(() => {
      const visible = [...document.querySelectorAll(".kyc-row")].map((r) => Number(r.dataset.id));
      return visible.filter((id) => { const p = window.__kyc.data.find((d) => d.id === id)?.profile; return p && p.phone && p.email === undefined || p && p.phone && !p.email; }).slice(0, 2);
    });
    assert.equal(candidates.length, 2, "fixture has drafts with a stored phone and no email");
    const [a, b] = candidates;
    // 1. Clear one stored value; leave everything else alone.
    await openRowByName(page, a);
    assert.notEqual(await page.locator('[name="phone"]').inputValue(), "");
    await page.fill('[name="phone"]', "");
    await page.fill('[name="reason"]', "Remove wrong phone");
    await page.locator('[data-act="save"]').click();
    await page.waitForSelector(".kyc-toast.show");
    assert.match(await page.locator(".kyc-toast.show").innerText(), /1 value cleared/);
    const cleared = await page.evaluate(() => window.__mis.saves.at(-1));
    assert.deepEqual(cleared.p_profile, { phone: null }, "only the intentionally emptied field is sent, as JSON null");
    assert.equal(cleared.p_class, null);
    assert.equal(await page.evaluate((id) => window.__kyc.data.find((d) => d.id === id).profile.phone ?? null, a), null, "the server stored a genuine NULL");
    await page.waitForFunction((id) => document.querySelector(".kyc-dh-main p")?.innerText.includes(`ID ${id}`), a);
    assert.equal(await page.locator('[name="phone"]').inputValue(), "", "the reloaded profile shows the cleared field");
    // 2. A field that was empty and stays empty is never sent: saving a different edit omits it.
    await page.fill('[name="locality"]', "Only locality");
    await page.fill('[name="reason"]', "Locality only");
    await page.locator('[data-act="save"]').click();
    await page.waitForFunction(() => window.__mis.saves.length >= 2);
    assert.deepEqual(await page.evaluate(() => window.__mis.saves.at(-1).p_profile), { locality: "Only locality" });
    // 3. Stale revision: I clear the phone, a colleague edits the e-mail meanwhile; nothing is lost either way.
    await page.waitForSelector(".kyc-toast.show");
    await openRowByName(page, b);
    await page.fill('[name="phone"]', "");
    await page.evaluate((id) => window.__kyc.concurrent(id, { email: "colleague@example.com" }), b);
    await page.fill('[name="reason"]', "Remove wrong phone");
    await page.locator('[data-act="save"]').click();
    await page.waitForSelector(".kyc-conflict");
    assert.equal(await page.evaluate((id) => window.__kyc.data.find((d) => d.id === id).profile.phone !== null, b), true, "stale save changed nothing");
    await page.locator('[data-act="conflict-mine"]').click();
    await page.waitForSelector(".kyc-banner");
    assert.equal(await page.locator('[name="phone"]').inputValue(), "", "my clearing is kept");
    assert.equal(await page.locator('[name="email"]').inputValue(), "colleague@example.com", "the colleague's edit is adopted");
    await page.fill('[name="reason"]', "Remove wrong phone");
    const before = await page.evaluate(() => window.__mis.saves.length);
    await page.locator('[data-act="save"]').click();
    await page.waitForFunction((n) => window.__mis.saves.length > n, before);
    const retry = await page.evaluate(() => window.__mis.saves.at(-1));
    assert.deepEqual(retry.p_profile, { phone: null }, "the retry sends only my clearing; the colleague's e-mail is not re-sent or overwritten");
    const final = await page.evaluate((id) => window.__kyc.data.find((d) => d.id === id).profile, b);
    assert.equal(final.phone ?? null, null); assert.equal(final.email, "colleague@example.com");
    assert.deepEqual(errors, []);
  });
});

test("Esc closes the profile modal straight after a row is opened, and asks first when the form is dirty", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "supervisor"); await ready(page);
    await page.locator(".kyc-row").first().click(); await page.waitForSelector(".kyc-form");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.querySelector(".kyc-wb").dataset.pane === "list");
    for (let n = 0; n < 3; n++) { // reopening must not need a click inside the form first
      await page.locator(".kyc-row").nth(n).click(); await page.waitForSelector(".kyc-form");
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => document.querySelector(".kyc-wb").dataset.pane === "list");
    }
    await openDraft(page);
    await page.fill('[name="locality"]', "typed");
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("[data-guard]").isVisible(), true, "dirty form: a discard popup appears");
    assert.equal(await page.locator(".kyc-wb").getAttribute("data-pane"), "detail");
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("[data-guard]").isVisible(), false, "Esc on the popup returns to the form");
    await page.keyboard.press("Escape");
    await page.locator('[data-act="guard-stay"]').click();
    await page.locator('.kyc-detail-pane [data-act="next"]').click();
    assert.equal(await page.locator("[data-guard]").isVisible(), true, "next debtor also checks for unsaved edits");
    await page.locator('[data-act="guard-discard"]').click();
    await page.waitForFunction(() => !document.querySelector("[data-guard]:not([hidden])"));
    assert.deepEqual(errors, []);
  });
});

test("a revoked right is honoured: the server refuses, capabilities are re-read, controls disappear", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page } = await open(browser, base, "supervisor");
    await ready(page);
    await openDraft(page);
    await page.fill('[name="locality"]', "Will be refused");
    await page.fill('[name="reason"]', "Marketing KYC completion");
    await page.evaluate(() => window.__kyc.grant({ edit: 0, lifecycle: 0 }));
    await page.locator('[data-act="save"]').click();
    await page.waitForFunction(() => !document.querySelector('[data-act="save"]'));
    assert.equal(await page.locator('[data-act="activate-next"]').count(), 0);
    assert.match(await page.locator(".kyc-dh-badges").innerText(), /View only/);
    assert.equal(await page.locator('[name="locality"]').inputValue(), "Will be refused", "typed values are not thrown away");
    assert.ok((await rpcCalls(page, "ei_capabilities")).length >= 2, "capability contract re-read after the refusal");
    await page.evaluate(() => window.__kyc.grant({ view: 0, edit: 0, lifecycle: 0 }));
    await page.locator('[data-act="next"]').click();
    await page.locator('[data-act="guard-discard"]').click(); // the typed edit is still unsaved: moving on asks first
    await page.waitForTimeout(100);
    await page.waitForFunction(() => document.querySelector(".kyc-wb.is-denied") || document.querySelector(".kyc-state.is-error"), null, { timeout: 4000 });
  });
});

test("register position, search and filters survive navigation and re-entry", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page } = await open(browser, base, "marketing");
    await ready(page);
    await page.fill('[name="search"]', "Medicals");
    await page.waitForFunction(() => /match/.test(document.querySelector("[data-meta]").textContent));
    await quick(page, "pending");
    await page.waitForTimeout(150);
    const before = await meta(page);
    const ids = await page.locator(".kyc-row").evaluateAll((rows) => rows.map((r) => r.dataset.id));
    await openRowByName(page, ids[4]);
    await page.keyboard.press("Alt+n");
    await page.waitForFunction((id) => document.querySelector(".kyc-dh-main p")?.innerText.includes(`ID ${id}`), ids[5]);
    assert.equal(await meta(page), before, "list and totals untouched by moving between profiles");
    assert.equal(await page.locator('[name="search"]').inputValue(), "Medicals");
    await page.reload();
    await ready(page);
    assert.equal(await page.locator('[name="search"]').inputValue(), "Medicals", "restored in the same browser session");
    assert.equal(await quickOn(page, "pending"), true);
    assert.equal(await page.locator(`.kyc-row.is-selected`).getAttribute("data-id"), ids[5]);
  });
});

test("layouts: full-width register with the profile as a full-page modal at every width, no horizontal overflow", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    for (const [width, height, label] of [[1440, 900, "desktop-1440"], [1024, 768, "tablet-landscape-1024"], [768, 1024, "tablet-768"], [390, 844, "phone-390"], [320, 640, "phone-320"]]) {
      const { page, errors, context } = await open(browser, base, "supervisor", { width, height });
      await ready(page);
      const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok((await overflow()) <= 0, `${label}: register has no horizontal overflow`);
      await openDraft(page);
      await shot(page, `05-profile-${label}`);
      assert.ok((await overflow()) <= 0, `${label}: profile has no horizontal overflow`);
      assert.equal(await page.locator(".kyc-list-pane").isVisible(), false, `${label}: the register sits behind the profile modal`);
      assert.equal(await page.locator(".kyc-detail-pane").isVisible(), true);
      assert.equal(await page.locator('[data-act="save-next"]').isVisible(), true, `${label}: actions reachable`);
      {
        await page.locator('.kyc-detail-pane [data-act="back"]').click();
        assert.equal(await page.locator(".kyc-list-pane").isVisible(), true);
        await shot(page, `06-register-${label}`);
      }
      assert.deepEqual(errors, []);
      await context.close();
    }
  });
});

test("Executive Intelligence shortcut opens the SAME workbench full viewport; EI-authorised KYC users keep access", { skip: !playwright }, async () => {
  const browser = await playwright.chromium.launch();
  const { server, base } = await startServer({ port: 0, fixture: eiFixture });
  try {
    const { page, errors } = await open(browser, base, "ei-full", { page: "/shared/executive-mis-dashboard.html" });
    await page.waitForSelector("#openDebtorKyc:not([hidden])", { timeout: 10000 });
    await page.locator("#openDebtorKyc").click();
    await page.waitForSelector("dialog.kyc-dialog .kyc-wb [data-section]:not([hidden])"); await page.locator('dialog.kyc-dialog [data-section-tab="register"]').click(); await page.waitForSelector("dialog.kyc-dialog .kyc-row");
    const box = await page.locator("dialog.kyc-dialog").boundingBox();
    assert.deepEqual([box.width, box.height], [1440, 900], "full viewport");
    assert.equal(await page.locator("dialog.kyc-dialog .kyc-wb").count(), 1);
    assert.equal(await page.locator('[data-act="tools"]').count(), 0, "there is no separate tools entry any more");
    assert.deepEqual(await page.locator("[data-section-tab]").evaluateAll((e) => e.map((x) => x.dataset.sectionTab)), ["overview", "register"], "Overview before Debtors; no masters/commercial rights in this fixture");
    await shot(page, "07-ei-shortcut-full-viewport");
    await openDraft(page);
    assert.equal(await page.locator('[data-act="activate-next"], [data-act="save-next"]').count() >= 1, true);
    await page.fill('[name="locality"]', "x");
    page.once("dialog", (d) => d.dismiss());
    await page.locator(".kyc-dialog-close").click();
    assert.equal(await page.locator("dialog.kyc-dialog").count(), 1, "closing with unsaved edits asks first");
    page.once("dialog", (d) => d.accept());
    await page.locator(".kyc-dialog-close").click();
    await page.waitForFunction(() => !document.querySelector("dialog.kyc-dialog"));
    assert.deepEqual(errors.filter((e) => !/Failed to load resource/.test(e)), []);
  } finally { await browser.close(); server.close(); }
});

// ---------------------------------------------------------------- unified workspace: sections, masters, terms, identity, audit, bulk ----------
const callNames = async (page) => new Set((await rpcCalls(page)).map((c) => c.name));
const tabs = (page) => page.locator("[data-section-tab]").evaluateAll((els) => els.map((e) => e.dataset.sectionTab));
// Under 700px the rail is replaced by a dropdown selection field.
const gotoSection = async (page, key) => { if (await page.locator('[data-pane="detail"] [data-act="back"]:visible').count()) await page.locator('[data-pane="detail"] [data-act="back"]:visible').first().click(); const tab = page.locator(`[data-section-tab="${key}"]`); if (await tab.isVisible()) await tab.click(); else await page.locator("[data-section-select]").selectOption(key); await page.locator(`.kyc-section[data-section="${key}"]`).waitFor({ state: "visible" }); };
const masterRow = (page, text) => page.locator(".kyc-mlist tbody tr", { hasText: text }).first();
const kind = async (page, label) => { if (await page.locator(".kyc-masters[data-view=\"panel\"]").count()) { await page.locator(".kyc-mpanel .kyc-back").click(); const g = page.locator('.kyc-guard [data-g="yes"]'); if (await g.count()) await g.click(); } const tab = page.locator(".kyc-mnav button", { hasText: label }).first(); if (await tab.isVisible()) await tab.click(); else await page.selectOption('.kyc-mnav [name="mkind"]', { label }); await page.locator(".kyc-mnav button[aria-current=\"true\"]", { hasText: label }).waitFor({ state: "attached" }); };

test("sections follow the independent permissions; a Marketing account never fetches or shows specialist data", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const m = await open(browser, base, "marketing"); await ready(m.page);
    assert.deepEqual(await tabs(m.page), ["overview", "register"]);
    assert.equal(await m.page.locator("[data-sections]").isVisible(), true, "Overview and Debtors are two sections");
    await openRowByName(m.page, await m.page.locator(".kyc-row[data-id]").first().getAttribute("data-id"));
    assert.equal(await m.page.locator(".kyc-dtabs").count(), 0, "no identity or history tabs without those rights");
    assert.deepEqual([...await callNames(m.page)].sort(), ["ei_capabilities", "ei_debtor_kyc_overview", "ei_debtor_kyc_register_page", "ei_debtor_lookups", "ei_debtor_profile"]);
    const spec = await open(browser, base, "specialist"); await ready(spec.page);
    assert.deepEqual(await tabs(spec.page), ["overview", "register", "commercial"], "commercial terms alone: no masters, no history");
    assert.equal(await spec.page.locator("[data-sections]").isVisible(), true);
    assert.equal((await callNames(spec.page)).has("ei_debtor_master_set"), false);
    const view = await open(browser, base, "mastersview"); await ready(view.page);
    assert.deepEqual(await tabs(view.page), ["overview", "register", "masters"]);
    const admin = await open(browser, base, "admin"); await ready(admin.page);
    assert.deepEqual(await tabs(admin.page), ["overview", "register", "masters", "commercial", "identity"]);
    for (const { errors } of [m, spec, view, admin]) assert.deepEqual(errors, []);
  });
});

test("classification masters: only contract-supported operations; reasons, revisions, Kerala, duplicates and history", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "admin");
    await ready(page); await gotoSection(page, "masters");
    await page.locator(".kyc-mnav button").first().waitFor();
    assert.deepEqual(await page.locator(".kyc-mnav button").evaluateAll((b) => b.map((x) => x.firstChild.textContent.trim())), ["Regions", "Godowns", "States / UT", "Districts", "Godown–district coverage", "Areas", "Debtor types"]);
    // Regions and godowns are reference lists: nothing implies they can be edited.
    for (const label of ["Regions", "Godowns"]) {
      await kind(page, label);
      assert.equal(await page.locator("[data-add]").count(), 0, `${label}: no Add`);
      assert.equal(await page.locator("mpanel form, .kyc-mpanel form").count(), 0);
      await masterRow(page, "").click();
      assert.equal(await page.locator(".kyc-mpanel form").count(), 0, `${label}: a row opens no editor`);
      assert.match(await page.locator(".kyc-note").innerText(), /does not allow/);
      assert.equal(await page.locator(".kyc-table th", { hasText: "Availability" }).count(), 0);
    }
    // States / UT: availability only, no Add; Kerala must stay active.
    await kind(page, "States / UT");
    assert.equal(await page.locator("[data-add]").count(), 0);
    await masterRow(page, "Kerala").click();
    assert.deepEqual(await page.locator('.kyc-mpanel [name="is_active"] option').evaluateAll((o) => o.map((x) => x.value)), ["true"]);
    assert.equal(await page.locator('.kyc-mpanel [name="is_active"]').isDisabled(), true);
    await page.locator(".kyc-mpanel .kyc-buttons [data-close]").click();
    await masterRow(page, "Karnataka").click();
    await page.selectOption('.kyc-mpanel [name="is_active"]', "false");
    assert.equal(await page.locator('.kyc-mpanel [name="reason"]').inputValue(), "Classification master maintenance", "template reason, editable");
    await page.fill('.kyc-mpanel [name="reason"]', "");
    await page.locator('.kyc-mpanel button[type="submit"]').click();
    assert.match(await page.locator(".kyc-mpanel [data-form-err]").innerText(), /Enter a reason/);
    assert.equal(await page.evaluate(() => window.__mis.masterCalls.length), 0, "nothing is sent without a reason");
    await page.fill('.kyc-mpanel [name="reason"]', "Retire state");
    await page.locator('.kyc-mpanel button[type="submit"]').click();
    await page.waitForSelector(".kyc-toast.show");
    assert.deepEqual(await page.evaluate(() => window.__mis.masterCalls.at(-1)), { p_kind: "state", p_id: 3, p_godown_id: null, p_revision: 1, p_data: { is_active: false }, p_reason: "Retire state" });
    await masterRow(page, "Karnataka").locator("text=Inactive").waitFor();
    await page.locator(".kyc-mpanel [data-history]").click();
    await page.locator(".kyc-mpanel .kyc-event", { hasText: "Retire state" }).waitFor();
    assert.equal((await rpcCalls(page, "ei_debtor_audit_page")).at(-1).args.p_entity, "ei_debtor_state");
    // The re-read lookups drive the register classification too: an inactive State is no longer offered.
    // Districts: create under a Region/State chain; name and availability only afterwards.
    await kind(page, "Districts");
    await page.locator("[data-add]").click();
    await page.selectOption('.kyc-mpanel [name="region_id"]', "2");
    assert.deepEqual(await page.locator('.kyc-mpanel [name="state_id"] option').evaluateAll((o) => o.map((x) => x.value)), ["", "2"], "only active States of the chosen Region, Karnataka is inactive now");
    await page.selectOption('.kyc-mpanel [name="state_id"]', "2");
    await page.fill('.kyc-mpanel [name="district_name"]', "Salem");
    await page.fill('.kyc-mpanel [name="reason"]', "New district");
    await page.locator('.kyc-mpanel button[type="submit"]').click();
    await page.waitForSelector(".kyc-toast.show");
    assert.deepEqual(await page.evaluate(() => window.__mis.masterCalls.at(-1)), { p_kind: "district", p_id: null, p_godown_id: null, p_revision: 0, p_data: { is_active: true, district_name: "Salem", region_id: 2, state_id: 2 }, p_reason: "New district" });
    await masterRow(page, "Salem").click();
    assert.equal(await page.locator('.kyc-mpanel [name="district_name"]').inputValue(), "Salem");
    assert.equal(await page.locator('.kyc-mpanel select[name="region_id"]').count(), 0, "parents cannot be edited");
    // Coverage: only districts of the godown's region.
    await kind(page, "Godown–district coverage");
    await page.locator("[data-add]").click();
    await page.selectOption('.kyc-mpanel [name="godown_id"]', "2");
    assert.ok((await page.locator('.kyc-mpanel [name="district_id"] option').evaluateAll((o) => o.map((x) => x.textContent))).includes("Salem"));
    assert.equal((await page.locator('.kyc-mpanel [name="district_id"] option').evaluateAll((o) => o.map((x) => x.textContent))).includes("Kollam"), false, "Kerala districts are not offered for an outside-Kerala godown");
    await page.selectOption('.kyc-mpanel [name="district_id"]', { label: "Salem" });
    await page.fill('.kyc-mpanel [name="reason"]', "Coverage");
    await page.locator('.kyc-mpanel button[type="submit"]').click();
    await page.waitForSelector(".kyc-toast.show");
    const cov = await page.evaluate(() => window.__mis.masterCalls.at(-1));
    assert.deepEqual([cov.p_kind, cov.p_godown_id, cov.p_revision, cov.p_data], ["coverage", 2, 0, { is_active: true }]);
    // Types: code is permanent and unique; stale revision offers a reload.
    await kind(page, "Debtor types");
    await page.locator("[data-add]").click();
    await page.fill('.kyc-mpanel [name="code"]', "dealer");
    await page.fill('.kyc-mpanel [name="name"]', "Dup"); await page.fill('.kyc-mpanel [name="definition"]', "Dup"); await page.fill('.kyc-mpanel [name="reason"]', "Dup");
    await page.locator('.kyc-mpanel button[type="submit"]').click();
    assert.match(await page.locator(".kyc-mpanel [data-form-err]").innerText(), /capital letter/);
    await page.fill('.kyc-mpanel [name="code"]', "DEALER");
    await page.locator('.kyc-mpanel button[type="submit"]').click();
    await page.locator(".kyc-mpanel [data-form-err]", { hasText: "already assigned" }).waitFor();
    await page.locator(".kyc-mpanel .kyc-buttons [data-close]").click();
    await page.locator('.kyc-guard [data-g="yes"]').click(); // typed values: closing asks first
    await masterRow(page, "Hospital").click();
    assert.equal(await page.locator('.kyc-mpanel [name="code"]').getAttribute("readonly"), "");
    await page.evaluate(() => { window.__mis.handlers.ei_debtor_master_set = () => ({ data: null, error: { code: "40001" } }); });
    await page.fill('.kyc-mpanel [name="name"]', "Hospital group"); await page.fill('.kyc-mpanel [name="reason"]', "Rename");
    await page.locator('.kyc-mpanel button[type="submit"]').click();
    await page.locator(".kyc-mpanel [data-reload]").click();
    await page.locator('.kyc-mpanel [name="name"]').waitFor();
    assert.equal(await page.locator('.kyc-mpanel [name="name"]').inputValue(), "Hospital", "the current version replaces the stale edit");
    assert.deepEqual(errors, []);
  });
});

test("masters view-only: records and history are readable, nothing can be changed", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "mastersview");
    await ready(page); await gotoSection(page, "masters");
    await kind(page, "Debtor types");
    assert.equal(await page.locator("[data-add]").count(), 0, "no Add without master edit");
    await masterRow(page, "Dealer").click();
    assert.equal(await page.locator('.kyc-mpanel [name="name"]').getAttribute("readonly"), "");
    assert.equal(await page.locator('.kyc-mpanel [name="is_active"]').isDisabled(), true);
    assert.equal(await page.locator('.kyc-mpanel button[type="submit"]').count(), 0);
    assert.equal(await page.locator(".kyc-mpanel [data-history]").count(), 1, "audit view is its own right and is granted here");
    assert.deepEqual(await page.evaluate(() => window.__mis.masterCalls.length), 0);
    assert.deepEqual(errors, []);
  });
});

test("commercial terms: type default, debtor override with explicit zero, scheme choice, dated withdrawal, authorised history only", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "specialist");
    await ready(page); await gotoSection(page, "commercial");
    assert.equal(await page.locator("[data-new]").count(), 0, "no actions until a scope is chosen");
    await page.locator("[data-cdrawer]").click();
    await page.selectOption('[name="ctype"]', "1"); await page.selectOption('[name="cregion"]', "1");
    await page.locator('[data-cdrawer-close]').first().click();
    await page.locator("[data-new]").click();
    await page.fill('.kyc-editor [name="date"]', "2026-01-01"); await page.fill('.kyc-editor [name="discount"]', "5");
    await page.locator("[data-scheme]").click();
    await page.locator('[data-scheme-pick]', { hasText: "Festival 2+1" }).click();
    assert.equal(await page.locator('.kyc-editor [name="reason"]').inputValue(), "Commercial terms update", "template reason, editable");
    await page.fill('.kyc-editor [name="reason"]', "");
    await page.locator('.kyc-editor button[type="submit"]').click();
    assert.match(await page.locator(".kyc-editor [data-form-err]").innerText(), /Enter a reason/);
    await page.fill('.kyc-editor [name="reason"]', "Annual terms");
    await page.locator('.kyc-editor button[type="submit"]').click();
    await page.waitForSelector(".kyc-toast.show");
    assert.deepEqual(await page.evaluate(() => window.__mis.termsCalls.at(-1)), { p_debtor: null, p_type: 1, p_region: 1, p_revision: 0, p_discount: 5, p_scheme: 1, p_from: "2026-01-01", p_reason: "Annual terms" });
    await page.locator(".kyc-commercial tbody tr", { hasText: "5%" }).waitFor();
    assert.equal(await page.locator("[data-audit]").count(), 0, "policy history needs the audit right, which this account does not hold");
    assert.equal((await callNames(page)).has("ei_debtor_audit_page"), false);
    // Debtor override: find a debtor through the register, explicit zero, no scheme.
    await page.locator('[data-scope-kind="debtor"]').click();
    await page.fill('[name="cq"]', "Sree");
    await page.locator("[data-pick]").first().click();
    await page.locator("[data-effective] dd b").first().waitFor();
    await page.locator("[data-new]").click();
    await page.fill('.kyc-editor [name="date"]', "2026-02-01"); await page.fill('.kyc-editor [name="discount"]', "0"); await page.fill('.kyc-editor [name="reason"]', "Zero discount");
    await page.locator('.kyc-editor button[type="submit"]').click();
    await page.waitForSelector(".kyc-toast.show");
    const set = await page.evaluate(() => window.__mis.termsCalls.at(-1));
    assert.deepEqual([set.p_discount, set.p_scheme, set.p_type, set.p_region], [0, null, null, null], "explicit zero is a discount; no scheme inherits");
    assert.ok(set.p_debtor > 0);
    await page.locator("[data-cdrawer]").click();
    await page.fill('[name="casof"]', "2026-03-01");
    await page.locator('[data-cdrawer-close]').first().click();
    await page.locator("[data-effective]", { hasText: "0%" }).waitFor();
    await page.locator("[data-withdraw]").click();
    await page.fill('.kyc-editor [name="date"]', "2026-05-01"); await page.fill('.kyc-editor [name="reason"]', "End override");
    await page.locator('.kyc-editor button[type="submit"]').click();
    await page.locator(".kyc-commercial tbody tr", { hasText: "2026-02-01 → 2026-05-01" }).waitFor();
    assert.deepEqual((await page.evaluate(() => window.__mis.termsCalls.at(-1))), { p_debtor: set.p_debtor, p_revision: 1, p_to: "2026-05-01", p_reason: "End override" });
    // An account without the commercial right sees no section and no policy request.
    const m = await open(browser, base, "marketing"); await ready(m.page);
    assert.equal((await callNames(m.page)).has("ei_debtor_terms_history"), false);
    assert.deepEqual(errors, []);
  });
});

test("identity and history: aliases with reasons and revisions, authorised history per entity, no unauthorised request", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "admin");
    await ready(page);
    const id = await openDraft(page);
    assert.deepEqual(await page.locator(".kyc-dtabs button").evaluateAll((b) => b.map((x) => x.textContent)), ["Profile", "Aliases", "History"]);
    // A save is audited and shows in the profile history.
    await page.fill('[name="locality"]', "Audit locality"); await page.fill('[name="reason"]', "Locality update");
    await page.locator('[data-act="save"]').click(); await page.waitForSelector(".kyc-toast.show");
    await page.locator('[data-dtab="history"]').click();
    await page.locator(".kyc-seg [data-entity]").first().waitFor();
    assert.deepEqual(await page.locator(".kyc-seg [data-entity]").evaluateAll((b) => b.map((x) => x.textContent)), ["Identity", "Aliases", "Classification", "KYC profile"]);
    await page.locator('.kyc-seg [data-entity="ei_debtor_kyc"]').click();
    await page.locator(".kyc-event", { hasText: "Locality update" }).first().click();
    await page.locator(".kyc-diff td", { hasText: "Audit locality" }).first().waitFor();
    // Aliases.
    await page.locator('[data-dtab="identity"]').click();
    assert.equal(await page.locator(".kyc-aliases li").count(), 1, "the primary ledger alias");
    assert.equal(await page.locator(".kyc-aliases [data-alias-toggle]").count(), 0, "the primary alias cannot be changed");
    // Creating a NEW alias is Finance-gated on the server (revision 0), so the non-financial module offers none and never sends one.
    assert.equal(await page.locator("[data-alias-add]").count(), 0, "no Add alias in the non-financial module");
    assert.equal((await page.evaluate(() => window.__mis.aliasCalls)).length, 0);
    assert.match(await page.locator(".kyc-dpane, .kyc-detail-pane").first().innerText(), /Tally ledger|No Tally ledger linked|Ledger/i);
    // The person without identity/audit rights gets neither tab nor request.
    const m = await open(browser, base, "marketing"); await ready(m.page);
    await openDraft(m.page);
    const names = await callNames(m.page);
    assert.equal(names.has("ei_debtor_audit_page") || names.has("ei_debtor_alias_set"), false);
    assert.deepEqual(errors, []);
  });
});

test("bulk classification: select, one classification for many, review, per-debtor result; supervisor-only activation", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "marketing");
    await ready(page);
    await quick(page, "draft");
    await page.waitForFunction(() => /of 84/.test(document.querySelector("[data-meta]").textContent));
    await page.locator('[data-act="select-mode"]').click();
    const ids = await page.locator("input.kyc-pick").evaluateAll((a) => a.slice(0, 2).map((x) => Number(x.dataset.pick)));
    for (const id of ids) await page.locator(`input.kyc-pick[data-pick="${id}"]`).check();
    assert.match(await page.locator("[data-bulk-count]").innerText(), /2 selected/);
    await page.locator('[data-act="bulk"]').click();
    assert.equal(await page.locator('[name="action"] option').count(), 1, "Marketing can only save a classification, not activate");
    await page.selectOption('[data-bulk-cls] [name="cls:region_id"]', "1");
    assert.equal(await page.locator('[data-bulk-cls] [name="cls:state_id"]').inputValue(), "1", "IK fixes Kerala");
    await page.selectOption('[data-bulk-cls] [name="cls:godown_id"]', "1");
    await page.selectOption('[data-bulk-cls] [name="cls:district_id"]', "100");
    await page.selectOption('[data-bulk-cls] [name="cls:area_id"]', { index: 1 });
    await page.selectOption('[data-bulk-cls] [name="cls:type_id"]', "2");
    assert.equal(await page.locator('[data-bulk-form] [name="reason"]').inputValue(), "Bulk classification", "template reason, editable");
    await page.fill('[data-bulk-form] [name="reason"]', "");
    await page.locator('[data-bulk-form] button[type=submit]').click();
    assert.match(await page.locator("[data-form-err]").innerText(), /Enter a reason/);
    await page.fill('[data-bulk-form] [name="reason"]', "Bulk classification");
    await page.locator('[data-bulk-form] button[type=submit]').click();
    await page.locator("[data-bulk-confirm]").click();
    await page.locator("[data-bulk-done]").waitFor();
    assert.equal(await page.locator(".kyc-aliases li .kyc-badge", { hasText: "Saved" }).count(), 2);
    const saves = await page.evaluate(() => window.__mis.saves.filter((x) => x.p_reason === "Bulk classification"));
    assert.deepEqual(saves.map((x) => [x.p_id, x.p_action, x.p_profile]), ids.map((id) => [id, "SAVE", null]));
    assert.deepEqual(saves[0].p_class, { region_id: 1, godown_id: 1, state_id: 1, district_id: 100, area_id: saves[0].p_class.area_id, type_id: 2 });
    const s = await open(browser, base, "supervisor"); await ready(s.page);
    await quick(s.page, "draft"); await s.page.waitForFunction(() => /of 84/.test(document.querySelector("[data-meta]").textContent));
    await s.page.locator('[data-act="select-mode"]').click(); await s.page.locator("input.kyc-pick").first().check(); await s.page.locator('[data-act="bulk"]').click();
    assert.deepEqual(await s.page.locator('[name="action"] option').evaluateAll((o) => o.map((x) => x.value)), ["ACTIVATE", "SAVE"]);
    const v = await open(browser, base, "viewonly"); await ready(v.page);
    assert.equal(await v.page.locator('[data-act="select-mode"]').count(), 0, "view-only accounts cannot select for bulk changes");
    assert.deepEqual(errors, []);
  });
});

test("classification editor keeps controls mounted (no programmatic select focus), applies IK/State cascades, and unsaved edits survive a section change", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "admin");
    await ready(page);
    await quick(page, "draft");
    await page.waitForFunction(() => /of 84/.test(document.querySelector("[data-meta]").textContent));
    await openRowByName(page, await page.locator(".kyc-row[data-id]").first().getAttribute("data-id"));
    await page.evaluate(() => { window.selectFocus = []; const original = HTMLElement.prototype.focus; HTMLElement.prototype.focus = function (...a) { if (this.tagName === "SELECT") window.selectFocus.push(this.name); return original.apply(this, a); }; });
    const field = (key) => page.locator(`.kyc-cls [name="cls:${key}"]`);
    const survives = async (key, value) => {
      const handle = await field(key).elementHandle();
      await handle.evaluate((el) => { el.__survivor = 1; });
      await field(key).focus(); await field(key).selectOption(value);
      assert.deepEqual(await handle.evaluate((el) => ({ connected: el.isConnected, survivor: el.__survivor, active: document.activeElement === el })), { connected: true, survivor: 1, active: true }, `${key} stays mounted and focused`);
    };
    await page.evaluate(() => { window.selectFocus = []; });
    await survives("region_id", "2");
    assert.equal(await field("state_id").isEnabled(), true, "outside Kerala the State is chosen");
    assert.equal(await field("godown_id").inputValue(), "");
    await survives("godown_id", "2"); await survives("state_id", "2"); await survives("district_id", "114");
    await survives("state_id", "3");
    assert.equal(await field("district_id").inputValue(), "", "changing State resets District");
    assert.equal(await field("godown_id").inputValue(), "2", "Godown is independent of State");
    await survives("region_id", "1");
    assert.equal(await field("state_id").inputValue(), "1");
    assert.equal(await field("state_id").isDisabled(), true, "IK fixes Kerala");
    assert.deepEqual(await page.evaluate(() => window.selectFocus), [], "no programmatic select focus after a choice");
    // The profile is a full-page modal: it covers the rail, so leaving with unsaved edits goes through the guard, which keeps them on request.
    await page.fill('[name="locality"]', "Kept while away");
    assert.equal(await page.locator('[data-section-tab="masters"]').isVisible() && await page.locator('[data-section-tab="masters"]').evaluate((el) => { const r = el.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el || el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }), false, "the rail is covered while the profile modal is open");
    await page.locator('.kyc-detail-pane [data-act="back"]').click();
    assert.equal(await page.locator("[data-guard]").isVisible(), true, "leaving with unsaved edits asks first");
    await page.locator('[data-act="guard-stay"]').click();
    assert.equal(await page.locator('[name="locality"]').inputValue(), "Kept while away");
    assert.equal(await page.locator('[data-section-tab="register"].is-dirty').count(), 1, "the tab still flags the unsaved edit");
    assert.deepEqual(errors, []);
  });
});

test("responsive: masters and terms are usable at tablet and phone widths without page overflow", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    for (const [name, width, height] of [["tablet-768", 768, 1024], ["phone-390", 390, 844], ["phone-320", 320, 640], ["laptop-1280", 1280, 800]]) {
      const { page, errors } = await open(browser, base, "admin", { width, height });
      await ready(page);
      for (const key of ["masters", "commercial"]) {
        await gotoSection(page, key);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, `${name}: ${key} has no page-level horizontal overflow`);
      }
      await gotoSection(page, "masters"); await kind(page, "Debtor types");
      await masterRow(page, "Dealer").click();
      assert.equal(await page.locator(".kyc-mpanel form").isVisible(), true, `${name}: the editor is reachable`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
      if (evidenceDir) { await shot(page, `08-masters-${name}`); await page.locator(".kyc-mpanel .kyc-buttons [data-close]").click(); await gotoSection(page, "commercial"); await shot(page, `09-commercial-${name}`); }
      assert.deepEqual(errors, []);
    }
  });
});

// ---------------------------------------------------------------- final client integration: protection, creation, Tally, export ----------
const verifiedId = async (page) => {
  await quick(page, "active_verified");
  await page.waitForFunction(() => /of 1[0-9]{2}|of [0-9]{3,}/.test(document.querySelector("[data-meta]").textContent));
  return page.locator(".kyc-row").first().getAttribute("data-id");
};
const lastSave = (page) => page.evaluate(() => window.__mis.saves.at(-1));

test("verified profiles are locked for ordinary Marketing and supervisor editing, with an explanation and no editing path", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    for (const caps of ["marketing", "supervisor2"]) {
      const { page, errors } = await open(browser, base, caps); await ready(page);
      const id = await verifiedId(page);
      await openRowByName(page, id);
      await shot(page, `${caps === "marketing" ? "08" : "09"}-verified-locked-${caps}`);
      assert.match(await page.locator("[data-lock]").innerText(), /locked/i);
      assert.equal(await page.locator('[name="locality"]').isEditable(), false);
      assert.equal(await page.locator('[data-act="save"], [data-act="save-next"], [data-act="reopen"], [data-act="verify"]').count(), 0, "no save, reopen or verify for a user without the amendment right");
      assert.match(await page.locator(".kyc-dh-badges").innerText(), /Lifecycle: Active/);
      assert.match(await page.locator(".kyc-dh-badges").innerText(), /Verification: Verified/);
      assert.equal((await page.evaluate(() => window.__mis.saves)).length, 0);
      assert.deepEqual(errors, []);
    }
  });
});

test("amendment: reopen needs a reason and the amendment right, keeps ACTIVE, edits under REVIEW, then a separate lifecycle re-verification", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    // An amender (no lifecycle right) can reopen and amend but can never re-verify.
    const a = await open(browser, base, "amender"); await ready(a.page);
    const id = await verifiedId(a.page); await openRowByName(a.page, id);
    assert.equal(await a.page.locator('[data-act="reopen"]').count(), 1);
    assert.equal(await a.page.locator('[data-act="verify"]').count(), 0);
    await a.page.fill('[name="reason"]', "");
    await a.page.locator('[data-act="reopen"]').click();
    assert.match(await a.page.locator("[data-form-err]").innerText(), /Enter a reason/);
    assert.equal((await a.page.evaluate(() => window.__mis.saves)).length, 0, "nothing sent without a reason");
    await a.page.fill('[name="reason"]', "Customer changed premises");
    await a.page.locator('[data-act="reopen"]').click();
    await a.page.locator('[data-lock].is-open').waitFor();
    const reopen = await lastSave(a.page);
    assert.deepEqual([reopen.p_action, reopen.p_profile, reopen.p_class, reopen.p_reason], ["REOPEN", null, null, "Customer changed premises"]);
    assert.ok(Number.isInteger(reopen.p_revision) && reopen.p_revision >= 1, "the current revision is sent");
    assert.match(await a.page.locator(".kyc-dh-badges").innerText(), /Amendment open/);
    assert.match(await a.page.locator(".kyc-dh-badges").innerText(), /Lifecycle: Active/, "ACTIVE is preserved during amendment");
    assert.match(await a.page.locator(".kyc-dh-badges").innerText(), /Verification: Review/);
    await shot(a.page, "10-amendment-open");
    await a.page.fill('[name="locality"]', "New locality"); await a.page.fill('[name="reason"]', "Moved shop");
    await a.page.locator('[data-act="save"]').click(); await a.page.waitForSelector(".kyc-toast.show");
    const amend = await lastSave(a.page);
    assert.deepEqual([amend.p_action, Object.keys(amend.p_profile)], ["SAVE", ["locality"]], "the amendment is an ordinary field save, without a status change");
    assert.equal(await a.page.locator('[data-act="verify"]').count(), 0, "re-verification needs the lifecycle right");
    // A full-rights user re-verifies as a separate status-only save.
    const s = await open(browser, base, "admin"); await ready(s.page);
    const sid = await verifiedId(s.page); await openRowByName(s.page, sid);
    await s.page.fill('[name="reason"]', "Reopen"); await s.page.locator('[data-act="reopen"]').click(); await s.page.locator('[data-lock].is-open').waitFor();
    await s.page.fill('[name="reason"]', "Checked documents"); await s.page.locator('[data-act="verify"]').click();
    await s.page.waitForFunction(() => /Verification: Verified/.test(document.querySelector(".kyc-dh-badges").innerText));
    const verify = await lastSave(s.page);
    assert.deepEqual([verify.p_action, verify.p_profile, verify.p_class], ["SAVE", { verification_status: "VERIFIED" }, null], "status-only verification save");
    assert.doesNotMatch(await s.page.locator(".kyc-dh-badges").innerText(), /Amendment open/);
    for (const { errors } of [a, s]) assert.deepEqual(errors, []);
  });
});

test("amendment refusals: a revoked right (42501) refreshes rights; a stale revision (40001) reloads the latest profile", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "amender"); await ready(page);
    const id = await verifiedId(page); await openRowByName(page, id);
    await page.evaluate((i) => window.__kyc.concurrent(Number(i), { locality: "Elsewhere" }), id);
    await page.fill('[name="reason"]', "Reopen"); await page.locator('[data-act="reopen"]').click();
    await page.locator(".kyc-toast.show", { hasText: /changed since you opened/ }).waitFor();
    assert.equal(await page.locator('[name="locality"]').inputValue(), "Elsewhere", "the latest version was loaded");
    await page.evaluate(() => window.__kyc.grant({ amendment: 0 }));
    await page.fill('[name="reason"]', "Reopen again"); await page.locator('[data-act="reopen"]').click();
    await page.waitForFunction(() => !document.querySelector('[data-act="reopen"]'));
    assert.ok((await rpcCalls(page, "ei_capabilities")).length >= 2, "capabilities were re-read after the 42501 refusal");
    assert.match(await page.locator("[data-lock]").innerText(), /Verified profile — locked/);
    assert.deepEqual(errors.filter((e) => !/Failed to load resource/.test(e)), []);
  });
});

test("bulk classification never offers verified profiles and skips amendment-open ones at run time", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "admin"); await ready(page);
    await page.locator('[data-act="select-mode"]').click();
    assert.ok((await page.locator("span.kyc-pick.is-locked").count()) > 0, "verified rows show a lock instead of a checkbox");
    assert.equal(await page.locator('[data-act="bulk-all"]').isDisabled(), true, "select-all is disabled when every loaded row is verified");
    assert.equal(await page.locator("input.kyc-pick").count(), 0, "the first page is entirely verified: nothing is selectable");
    assert.match(await page.locator("[data-bulk-count]").innerText(), /Tick debtors/);
    // Amendment-open profiles (REVIEW with an open amendment) cannot be told apart in the list, so the profile decides when the batch runs.
    await page.locator('[data-act="select-mode"]').click();
    await quick(page, "review");
    await page.waitForFunction(() => /of 42/.test(document.querySelector("[data-meta]").textContent));
    await page.locator('[data-act="select-mode"]').click();
    await page.locator('[data-act="bulk-all"]').click();
    assert.match(await page.locator("[data-bulk-count]").innerText(), /^42 selected/);
    await page.locator('[data-act="bulk"]').click();
    await page.selectOption('[name="action"]', "SAVE");
    await page.selectOption('[data-bulk-cls] [name="cls:region_id"]', "1");
    await page.selectOption('[data-bulk-cls] [name="cls:godown_id"]', "1");
    await page.selectOption('[data-bulk-cls] [name="cls:district_id"]', "100");
    await page.selectOption('[data-bulk-cls] [name="cls:area_id"]', { index: 1 });
    await page.selectOption('[data-bulk-cls] [name="cls:type_id"]', "2");
    await page.fill('[data-bulk-form] [name="reason"]', "Bulk classification");
    await page.locator('[data-bulk-form] button[type=submit]').click();
    await page.locator("[data-bulk-confirm]").click();
    await page.locator("[data-bulk-done]").waitFor({ timeout: 15000 });
    assert.ok((await page.locator(".kyc-aliases li", { hasText: /protected/ }).count()) > 0, "amendment-open profiles are reported as skipped");
    const saves = await page.evaluate(() => window.__mis.saves.filter((x) => x.p_reason === "Bulk classification").map((x) => x.p_id));
    const amending = await page.evaluate((ids) => ids.filter((id) => window.__kyc.data.find((d) => d.id === id).amend), saves);
    assert.deepEqual(amending, [], "nothing under amendment was sent to the server");
    assert.ok(saves.length > 0);
    assert.deepEqual(errors.filter((e) => !/Failed to load resource/.test(e)), []);
  });
});

test("New debtor: searches existing identities, shows duplicate candidates, creates an unverified draft and needs no Tally ledger", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const m = await open(browser, base, "marketing"); await ready(m.page);
    assert.equal(await m.page.locator('[data-act="new-debtor"]').count(), 0, "creation needs Identity edit as well as KYC edit");
    const { page, errors } = await open(browser, base, "creator"); await ready(page);
    await page.locator('[data-act="new-debtor"]').click();
    await page.waitForSelector("[data-new-form]");
    const existing = await page.evaluate(() => window.__kyc.data[0].ledger_name);
    await page.fill('[name="name"]', existing);
    await page.locator("[data-matches] li").first().waitFor();
    await page.fill('[name="reason"]', "New customer");
    await page.locator("[data-create]").click();
    await page.locator("[data-duplicates] li").first().waitFor();
    assert.match(await page.locator("[data-duplicates]").innerText(), /already exists/);
    await shot(page, "11-new-debtor-duplicate");
    assert.equal((await page.evaluate(() => window.__mis.createCalls)).length, 1);
    assert.equal(await page.evaluate(() => window.__kyc.data.length), 420, "a duplicate creates nothing");
    await page.fill('[name="name"]', "  Brand New Traders  ");
    await page.locator("[data-create]").click();
    await page.waitForSelector(".kyc-form");
    const call = (await page.evaluate(() => window.__mis.createCalls)).at(-1);
    assert.deepEqual(call, { p_name: "Brand New Traders", p_reason: "New customer" });
    assert.match(await page.locator(".kyc-dh-main h2").innerText(), /Brand New Traders/);
    assert.match(await page.locator(".kyc-dh-badges").innerText(), /Draft/);
    assert.match(await page.locator(".kyc-dh-badges").innerText(), /Unverified/);
    await page.locator('[data-dtab="identity"]').click();
    assert.match(await page.locator(".kyc-dpane, .kyc-detail-pane").first().innerText(), /No Tally ledger linked/);
    assert.deepEqual(errors, []);
  });
});

test("Tally reconciliation: empty queue is explained, candidates link, exact matches block draft creation, collisions and stale rows are handled", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const v = await open(browser, base, "identityview"); await ready(v.page);
    await gotoSection(v.page, "identity");
    await v.page.locator("[data-tkey]").first().click();
    assert.equal(await v.page.locator("[data-link], [data-create]").count(), 0, "view-only identity users cannot reconcile");
    const { page, errors } = await open(browser, base, "admin"); await ready(page);
    await gotoSection(page, "identity");
    await page.waitForFunction(() => document.querySelectorAll("[data-tkey]").length === 2);
    await page.locator("[data-tkey]", { hasText: "Ledger A" }).click();
    await shot(page, "12-tally-queue");
    assert.equal(await page.locator("[data-create]").isDisabled(), true, "no new identity while a candidate exists");
    assert.equal(await page.locator('[name="reason"]').inputValue(), "Tally ledger reconciliation", "template reason, editable");
    await page.fill('[name="reason"]', "");
    await page.locator("[data-link]").first().click();
    assert.match(await page.locator("[data-tally-err]").innerText(), /Enter a reason/);
    // Stale: another office session changed the row.
    await page.evaluate(() => window.__kyc.tallyConcurrent("GUID-A"));
    await page.fill('[name="reason"]', "Same business"); await page.locator("[data-link]").first().click();
    await page.locator(".kyc-toast", { hasText: /changed while you were reviewing/ }).waitFor();
    await page.locator("[data-tkey]", { hasText: "Ledger A" }).click();
    await page.fill('[name="reason"]', "Same business"); await page.locator("[data-link]").first().click();
    await page.waitForFunction(() => document.querySelectorAll("[data-tkey]").length === 1);
    const linked = (await page.evaluate(() => window.__mis.tallyCalls)).filter((c) => c.name === "reconcile").at(-1);
    assert.deepEqual([linked.p_company_key, linked.p_ledger_key, linked.p_revision, linked.p_reason], ["CO1", "GUID-A", 2, "Same business"]);
    assert.ok(Number.isInteger(linked.p_debtor_id));
    // A ledger without candidates becomes a Tally-origin draft.
    await page.locator("[data-tkey]").click();
    await page.fill('[name="reason"]', "New Tally customer"); await page.locator("[data-create]").click();
    await page.waitForSelector(".kyc-form");
    const created = (await page.evaluate(() => window.__mis.tallyCalls)).filter((c) => c.name === "reconcile").at(-1);
    assert.equal(created.p_debtor_id, null);
    assert.match(await page.locator(".kyc-dh-main h2").innerText(), /Fixture Tally Ledger B/);
    await gotoSection(page, "identity");
    await page.locator("[data-tlist] .kyc-empty-card").waitFor();
    assert.match(await page.locator("[data-tlist]").innerText(), /feed has not been deployed/);
    assert.match(await page.locator("[data-tlist]").innerText(), /New debtor/);
    await shot(page, "13-tally-empty");
    // Collision (23505): the server refuses to create a second identity when a candidate appeared.
    await page.evaluate(() => window.__kyc.tallyReset());
    await page.locator('[name="tq"]').fill("Ledger B"); await page.locator('[name="tq"]').fill("");
    await page.locator("[data-tkey]", { hasText: "Ledger B" }).waitFor();
    await page.evaluate(() => { const x = window.__kyc.data; void x; });
    assert.deepEqual(errors, []);
  });
});

test("commercial lookup uses the non-financial lookup, works without KYC view and never touches the register", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "commercialonly");
    await page.locator('[data-section-tab="commercial"], .kyc-section[data-section="commercial"]').first().waitFor({ state: "attached", timeout: 8000 });
    await page.waitForFunction(() => document.querySelector('[data-section="commercial"]'));
    const names = [...(await callNames(page))];
    assert.deepEqual(names.filter((n) => /register|debtor_kyc|get_mis_/.test(n)), [], "no register or Finance request without KYC view");
    const box = page.locator('.kyc-section[data-section="commercial"] input[type=search]').first();
    if (await box.count()) {
      await box.fill("a");
      assert.equal((await page.evaluate(() => window.__mis.lookupCalls)).length, 0, "one character never searches");
      await box.fill("Traders");
      await page.waitForFunction(() => window.__mis.lookupCalls.length > 0);
      assert.deepEqual((await page.evaluate(() => window.__mis.lookupCalls)).at(-1), { p_search: "Traders", p_limit: 25 });
    }
    assert.deepEqual(errors.filter((e) => !/Failed to load resource/.test(e)), []);
  });
});

test("CSV export: whole and filtered requests, verbatim UTF-8 text/csv, filename with the date, row count, 54000 guidance, permission isolation", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const no = await open(browser, base, "marketing"); await ready(no.page);
    assert.equal(await no.page.locator('[data-act="export"]').count(), 0, "no export without the export right");
    const { page, errors } = await open(browser, base, "exporter"); await ready(page);
    const download = async () => {
      const [dl] = await Promise.all([page.waitForEvent("download"), page.locator('[data-act="export"]').click()]);
      const stream = await dl.createReadStream(); const chunks = []; for await (const c of stream) chunks.push(c);
      return { name: dl.suggestedFilename(), text: Buffer.concat(chunks).toString("utf8") };
    };
    await shot(page, "14-export-menu").catch(() => {});
    const whole = await download();
    assert.match(whole.name, /^debtor-kyc-register-\d{4}-\d{2}-\d{2}\.csv$/);
    assert.deepEqual((await page.evaluate(() => window.__mis.exportCalls)).at(-1), { p_search: "", p_sort: "name_asc" }, "the current (empty) filters are sent; paging never is");
    assert.ok(whole.text.startsWith("﻿\"Debtor ID\""), "the CSV is saved exactly as returned, including its byte-order mark");
    assert.equal(whole.text.trimEnd().split("\r\n").length, 421);
    await page.waitForSelector(".kyc-toast.show");
    assert.match(await page.locator(".kyc-toast").last().innerText(), /Exported 420 debtors/);
    // Filtered: filters are sent, paging never is, and the entire register stays one click away.
    await quick(page, "draft");
    await page.waitForFunction(() => /of 84/.test(document.querySelector("[data-meta]").textContent));
    const filtered = await download();
    assert.match(filtered.name, /^debtor-kyc-register-filtered-\d{4}-\d{2}-\d{2}\.csv$/);
    const sent = (await page.evaluate(() => window.__mis.exportCalls)).at(-1);
    assert.equal(sent.p_lifecycle, "DRAFT"); assert.ok(!("p_limit" in sent) && !("p_offset" in sent));
    assert.equal(filtered.text.trimEnd().split("\r\n").length, 85);
    // Too large (54000): guidance to narrow the filters; nothing is downloaded.
    await page.evaluate(() => { window.__kycExportLimit = 10; });
    await page.locator('[data-act="export"]').click();
    await page.locator(".kyc-toast", { hasText: /Narrow the filters/ }).waitFor();
    // No Finance request during any of it.
    assert.deepEqual([...(await callNames(page))].filter((n) => /^get_mis_|^ei_debtor_register|unmapped/.test(n)), []);
    assert.deepEqual(errors.filter((e) => !/Failed to load resource/.test(e)), []);
  });
});

test("Executive Intelligence shortcut uses the same non-financial register: no Finance debtor RPC, no balance, export and creation follow KYC rights", { skip: !playwright }, async () => {
  const browser = await playwright.chromium.launch();
  const { server, base } = await startServer({ port: 0, fixture: eiFixture });
  try {
    const { page, errors } = await open(browser, base, "finance-kyc", { page: "/shared/executive-mis-dashboard.html" });
    await page.waitForSelector("#openDebtorKyc:not([hidden])", { timeout: 10000 });
    await page.locator("#openDebtorKyc").click();
    await page.waitForSelector("dialog.kyc-dialog .kyc-wb [data-section]:not([hidden])"); await page.locator('dialog.kyc-dialog [data-section-tab="register"]').click(); await page.waitForSelector("dialog.kyc-dialog .kyc-row");
    assert.equal(await page.evaluate(() => window.__mis.legacyRegisterCalls.length), 0, "the Finance register is never called by the KYC shortcut");
    assert.ok((await page.evaluate(() => window.__mis.kycRegisterCalls.length)) > 0);
    assert.equal(await page.locator('input[name="sort"][value^="balance"]').count(), 0);
    assert.equal(await page.locator("dialog.kyc-dialog .kyc-bal").count(), 0);
    assert.equal(await page.locator('[data-act="export"]').count(), 1, "the export right is honoured inside Executive Intelligence");
    assert.equal(await page.locator('[data-act="new-debtor"]').count(), 1);
    assert.deepEqual(errors.filter((e) => !/Failed to load resource/.test(e)), []);
  } finally { await browser.close(); server.close(); }
});
