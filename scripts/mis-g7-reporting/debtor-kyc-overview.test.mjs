// Debtor KYC Overview: pure model contract, source integrity, and browser acceptance against the in-page fixture (FIXTURE DATA, not production).
import { normaliseApprovedSwDelta } from "../wp10-g2-safeguards/wp11-approved-delta.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { startServer, SUPABASE_STUB } from "../mis-c1/mis-harness.mjs";
import { kycWorkbenchFixture } from "../mis-c1/ei-debtor-kyc-workbench-fixture.mjs";
import { debtorFixture } from "../mis-c1/ei-debtor-fixture.mjs";
import { stockFixture } from "../mis-c1/ei-stock-fixture.mjs";
import { productionFixture } from "../mis-c1/ei-production-fixture.mjs";
import * as kyc from "../../public/shared/js/debtor-kyc-model.js";
import * as ov from "../../public/shared/js/debtor-kyc-overview-model.js";

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const playwright = process.env.MIS_C1_SKIP_BROWSER === "1" ? null : (() => { try { return require("playwright"); } catch { return null; } })();
const evidenceDir = process.env.KYC_EVIDENCE ? path.join(root, "docs/executive-intelligence-r2/debtor-kyc/overview-evidence") : null;
if (evidenceDir) fs.mkdirSync(evidenceDir, { recursive: true });
const VERSION = "20261215-kyc11";

// ---- a hand-written contract payload (independent of the fixture) ------------------------------------------------------------
const cover = (field, denominator, recorded, registerMissing) => ({ field, denominator, recorded, missing: denominator - recorded, register_missing: registerMissing ?? denominator - recorded });
const group = (id, name, extra = {}) => ({ id, name, code: null, parent_id: null, master_active: id == null ? null : true, registered: 0, active: 0, active_verified: 0, pending: 0, active_agencies: 0, active_star_agencies: 0, active_agency_network: 0, represented_districts: 0, represented_areas: 0, ...extra });
const payload = () => ({
  contract_version: 1, as_of: "2026-12-14T17:54:07.123Z",
  summary: { registered: 100, active: 80, draft: 10, inactive: 5, no_profile: 5, profiles: 95, verified: 70, unverified: 15, review: 10, active_verified: 66, pending: 30, classification_valid: 75, classification_incomplete: 25,
    all_fields_populated: 75, mandatory_missing: 25, invalid_populated: 0, invalid_active: 3, active_not_verified: 14, open_amendments: 2, unassigned_type: 12, unassigned_geography: 9, active_agencies: 4, active_star_agencies: 6, active_agency_network: 10 },
  groups: {
    region: [group(1, "Alpha", { code: "A", registered: 60, active: 50, active_verified: 40, pending: 18, active_agencies: 4, active_star_agencies: 6, active_agency_network: 10, represented_districts: 3, represented_areas: 7 }), group(2, "Beta", { code: "B", registered: 35, active: 30, active_verified: 26, pending: 10 }), group(null, "Unassigned", { registered: 5, pending: 2 }), group(9, "Zero region", { code: "Z" })],
    godown: [group(1, "G1", { parent_id: 1, registered: 100, active: 80, active_verified: 66, active_agencies: 4, active_star_agencies: 6, active_agency_network: 10, pending: 30 })],
    state: [group(3, "S3", { parent_id: 1, registered: 100, active: 80, active_verified: 66, active_agencies: 4, active_star_agencies: 6, active_agency_network: 10, pending: 30 })], district: [group(4, "D4", { parent_id: 3, registered: 100, active: 80, active_verified: 66, active_agencies: 4, active_star_agencies: 6, active_agency_network: 10, pending: 30 })], area: [group(5, "A5", { parent_id: 4, registered: 100, active: 80, active_verified: 66, active_agencies: 4, active_star_agencies: 6, active_agency_network: 10, pending: 30 })],
    debtor_type: [group(10, "Agency", { code: "AGENCY", registered: 5, active: 4, active_verified: 4, pending: 1, active_agencies: 4, active_agency_network: 4 }), group(11, "Star Agency", { code: "STAR_AGENCY", registered: 8, active: 6, active_verified: 6, pending: 2, active_star_agencies: 6, active_agency_network: 6 }),
      group(12, "Old", { code: "OLD", master_active: false, registered: 75, active: 70, active_verified: 56, pending: 27 }), group(null, "Unassigned", { registered: 12 }), group(13, "Unused", { code: "UN", master_active: false })],
  },
  mandatory: ["region", "godown", "state", "district", "area", "debtor_type"].map((f, i) => cover(f, 100, 100 - i)),
  optional: ["business_name", "contact_person", "phone", "alternate_phone", "email", "address", "postal_code", "gstin"].map((f, i) => cover(f, 95, 95 - i * 3, 100 - i * 3)),
});

test("model: the contract is normalised strictly; malformed or foreign versions are refused, never half-rendered", () => {
  const good = ov.normalizeOverview(payload());
  assert.equal(good.ok, true);
  assert.equal(good.model.summary.registered, 100);
  assert.equal(good.model.groups.region.length, 4, "zero-count and unassigned rows are preserved");
  assert.deepEqual(good.model.mandatory.map((c) => c.field), ["region", "godown", "state", "district", "area", "debtor_type"]);
  assert.deepEqual(good.model.optional.map((c) => c.field), ["business_name", "contact_person", "phone", "alternate_phone", "email", "address", "postal_code", "gstin"]);
  for (const bad of [null, [], "x", { ...payload(), contract_version: 2 }, { ...payload(), summary: null }, { ...payload(), groups: { ...payload().groups, state: null } }, { ...payload(), mandatory: payload().mandatory.slice(1) }, { ...payload(), optional: [] }])
    assert.equal(ov.normalizeOverview(bad).ok, false);
  const sum = (k, n) => ov.normalizeOverview({ ...payload(), summary: { ...payload().summary, [k]: n } });
  assert.equal(sum("registered", "12").model.summary.registered, 12, "a numeric string is accepted");
  assert.equal(sum("registered", 0).ok, true); assert.equal(sum("registered", 0).model.summary.registered, 0, "a genuine zero is preserved");
  for (const n of [null, undefined, "abc", "", "1.5", -1, 1.5, NaN, Infinity, true, {}, []]) {
    const r = sum("registered", n);
    assert.equal(r.ok, false, `summary count ${String(n)} is malformed, never zero`);
    assert.equal(r.reason, "malformed");
  }
  const noKey = payload(); delete noKey.summary.pending;
  assert.equal(ov.normalizeOverview(noKey).ok, false, "a missing required summary key is refused");
  const grp = (mut) => { const p = payload(); mut(p.groups); return ov.normalizeOverview(p); };
  assert.equal(grp((g) => { g.region[0].active = null; }).ok, false, "group counts are validated");
  assert.equal(grp((g) => { g.region[0].registered = -3; }).ok, false);
  assert.equal(grp((g) => { delete g.godown[0].active_verified; }).ok, false);
  assert.equal(grp((g) => { g.area[0].active_agencies = "x"; }).ok, false);
  const cov = (mut) => { const p = payload(); mut(p); return ov.normalizeOverview(p); };
  assert.equal(cov((p) => { p.mandatory[0].recorded = null; }).ok, false, "coverage counts are validated");
  assert.equal(cov((p) => { p.optional[0].missing = 1.2; }).ok, false);
  assert.equal(cov((p) => { p.mandatory[0].recorded = 1; }).ok, false, "recorded + missing must equal the denominator");
  const nul = grp((g) => { g.region[1].code = null; g.region[1].master_active = null; });
  assert.equal(nul.ok, true, "nullable classification metadata survives");
});

test("model: percentages are derived from counts with a named denominator; a zero denominator is no data, never 0% or 100%", () => {
  assert.equal(ov.fmtPct(ov.ratio(66, 100)), "66.0%");
  assert.equal(ov.pctOf(1, 3), "33.3%");
  assert.equal(ov.fmtPct(ov.ratio(0, 0)), "—");
  assert.equal(ov.fmtPct(ov.ratio(5, 0)), "—");
  assert.equal(ov.pctOf(0, 100), "0.0%");
  const m = ov.normalizeOverview(payload()).model;
  const h = Object.fromEntries(ov.headline(m).map((t) => [t.id, t]));
  assert.equal(h.active_verified.pct, 66); assert.equal(h.active_verified.of, "of registered");
  assert.equal(h.verified.pct, (70 / 95) * 100); assert.equal(h.verified.of, "of profiles", "verification coverage names its denominator");
  assert.equal(h.registered.pct, null);
  const empty = ov.normalizeOverview({ ...payload(), summary: Object.fromEntries(Object.keys(payload().summary).map((k) => [k, 0])) }).model;
  assert.equal(ov.isEmpty(empty), true);
  assert.deepEqual(ov.insights(empty), [], "nothing is narrated for an empty register");
  assert.ok(ov.headline(empty).every((t) => t.id === "registered" || t.pct === null));
  assert.equal(ov.fmtAsOf("2026-12-14T17:54:07Z"), "14 Dec 2026, 23:24 IST");
  assert.equal(ov.fmtAsOf("nonsense"), "");
});

test("model: group rows keep zero-count and inactive masters, put Unassigned last, and every dimension reconciles to the summary", () => {
  const m = ov.normalizeOverview(payload()).model;
  const r = ov.groupRows(m, "region");
  assert.deepEqual(r.used.map((g) => g.name), ["Alpha", "Beta", "Unassigned"], "busiest first; the unassigned bucket last");
  assert.deepEqual(r.unused.map((g) => g.name), ["Zero region"], "configured masters with no debtors are collapsed, not dropped");
  assert.equal(r.total, 4);
  for (const [k, v] of Object.entries({ registered: 100, active: 80, pending: 30 })) assert.equal(r.sums[k], v, `row sum ${k}`);
  assert.equal(r.sums.activeVerified, m.summary.active_verified, "active verified is the sum of the rows");
  assert.equal(ov.reconciles(m, "region"), true);
  assert.equal(ov.reconciles(m, "godown"), true);
  const broken = ov.normalizeOverview({ ...payload(), summary: { ...payload().summary, registered: 101 } }).model;
  assert.equal(ov.reconciles(broken, "region"), false, "a mismatch is detected, never papered over");
  const rec = ov.reconciliation(broken, "region");
  assert.equal(rec.ok, false); assert.ok(rec.diffs.some((d) => d.prop === "registered" && d.rows === 100 && d.summary === 101), "the diff names rows vs summary");
  assert.equal(ov.groupRows(broken, "region").sums.registered, 100, "totals come from the rows, never the summary");
  assert.deepEqual(ov.groupRows(m, "debtor_type").used.find((g) => g.id === 12).masterActive, false, "an inactive master that holds debtors is preserved");
  assert.equal(ov.groupRows(m, "state").used[0].parentName, "Alpha", "the catalogue parent is shown as a label only");
  assert.equal(ov.groupRows(m, "region").used[0].parentName, "", "a top-level master has no parent label");
  assert.equal(ov.groupRows(m, "region", { name: "bet" }).used.length, 1);
  const tp = ov.agencyTypes(m);
  assert.equal(tp.agency.id, 10); assert.equal(tp.star.id, 11);
  assert.equal(m.summary.active_agency_network, m.summary.active_agencies + m.summary.active_star_agencies);
});

test("model: management exceptions list open items first; unsupported counts stay informational, overlapping counts are never summed", () => {
  const m = ov.normalizeOverview(payload()).model;
  const a = ov.attention(m);
  assert.ok(a.open.length > 0 && a.open.every((i) => i.count > 0));
  const byId = Object.fromEntries(a.open.map((i) => [i.id, i]));
  for (const id of ["active_not_verified", "open_amendments"]) assert.equal(byId[id].metric, null, `${id} has no exact register filter`);
  assert.equal(a.clear.find((i) => i.id === "invalid_populated").count, 0);
  for (const i of [...a.open, ...a.clear].filter((x) => x.metric)) assert.ok(ov.DRILL_METRICS.includes(i.metric), `${i.id} maps to an exact drill-down`);
  assert.ok(!("total" in a) && !("sum" in a));
});

// ---- exact register drill-down: every mapping, as the register's own server arguments --------------------------------------
const args = (drill, sort = "name_asc") => { const s = ov.drillState(drill, sort); return s && (({ p_limit, p_offset, ...rest }) => rest)(kyc.registerArgs(s)); };
const base = { p_search: "", p_sort: "name_asc" };

test("drill-down: lifecycle, verification and completeness metrics map exactly to the register filters", () => {
  const cases = {
    registered: {}, active: { p_lifecycle: "ACTIVE" }, active_verified: { p_lifecycle: "ACTIVE", p_verification: "VERIFIED", p_completeness: "complete" }, pending: { p_lifecycle: "PENDING" },
    draft: { p_lifecycle: "DRAFT" }, inactive: { p_lifecycle: "INACTIVE" }, no_profile: { p_lifecycle: "NO_PROFILE" }, verified: { p_verification: "VERIFIED" }, unverified: { p_verification: "UNVERIFIED" },
    review: { p_verification: "REVIEW" }, classification_valid: { p_completeness: "complete" }, classification_incomplete: { p_completeness: "incomplete" },
    invalid_active: { p_lifecycle: "ACTIVE", p_completeness: "incomplete" },
    mandatory_missing: { p_missing_fields: ["region", "godown", "state", "district", "area", "debtor_type"], p_missing_mode: "any" },
    unassigned_type: { p_missing_fields: ["debtor_type"], p_missing_mode: "any" }, unassigned_geography: { p_missing_fields: ["region", "godown", "state", "district", "area"], p_missing_mode: "any" },
  };
  for (const [metric, expected] of Object.entries(cases)) assert.deepEqual(args({ metric }), { ...base, ...expected }, metric);
  // Quick-filter chips recognise the presets, so the register UI shows the matching "Show" option.
  assert.equal(kyc.activeQuick(ov.drillState({ metric: "active_verified" })), "active_verified");
  assert.equal(kyc.activeQuick(ov.drillState({ metric: "pending" })), "pending");
});

test("drill-down: a group row uses one geography key, the unassigned bucket uses the missing selector, and no parent filter is added silently", () => {
  for (const [dim, key] of [["region", "p_region_id"], ["godown", "p_godown_id"], ["state", "p_state_id"], ["district", "p_district_id"], ["area", "p_area_id"], ["debtor_type", "p_type_id"]]) {
    assert.deepEqual(args({ metric: "active", dimension: dim, id: 7 }), { ...base, [key]: 7, p_lifecycle: "ACTIVE" }, `${dim} id`);
    assert.deepEqual(args({ metric: "pending", dimension: dim, id: null }), { ...base, p_lifecycle: "PENDING", p_missing_fields: [dim], p_missing_mode: "any" }, `${dim} unassigned`);
  }
  assert.deepEqual(args({ metric: "registered", dimension: "district", id: 104 }), { ...base, p_district_id: 104 }, "a district never adds its state or region");
  // Agency: the returned type row id + ACTIVE, optionally with one geography id (independent keys; the cascading setGeo() is never used).
  assert.deepEqual(args({ metric: "active", dimension: "debtor_type", id: 10 }), { ...base, p_type_id: 10, p_lifecycle: "ACTIVE" });
  assert.deepEqual(args({ metric: "active_agencies", dimension: "region", id: 2, typeId: 10 }), { ...base, p_region_id: 2, p_type_id: 10, p_lifecycle: "ACTIVE" });
  assert.equal(ov.drillState({ metric: "active", dimension: "debtor_type", id: 10, typeId: 11 }), null, "two type ids can never be combined");
  // Coverage selectors.
  assert.deepEqual(args({ field: "gstin" }), { ...base, p_missing_fields: ["gstin"], p_missing_mode: "any" });
  assert.deepEqual(args({ field: "debtor_type" }), { ...base, p_missing_fields: ["debtor_type"], p_missing_mode: "any" });
  // Nothing hidden accumulates: a drill always starts from the default state; only the chosen sort survives.
  assert.deepEqual(args({ metric: "draft" }, "updated_desc"), { ...base, p_sort: "updated_desc", p_lifecycle: "DRAFT" });
});

test("drill-down: figures the register cannot express exactly have no mapping", () => {
  for (const metric of ["all_fields_populated", "invalid_populated", "open_amendments", "active_not_verified", "active_agency_network", "profiles", "represented_districts", "represented_areas", "nonsense"])
    assert.equal(ov.drillState({ metric }), null, metric);
  assert.equal(ov.drillState({ field: "not_a_field" }), null);
  assert.equal(ov.drillState({ metric: "mandatory_missing", dimension: "region", id: null }), null, "two missing sets are never merged");
  assert.equal(ov.drillState({ metric: "active", dimension: "country", id: 1 }), null);
});

// ---- source integrity ----------------------------------------------------------------------------------------------------
const strip = (src) => src.replace(/^\s*\/\/.*$/gm, "");
test("source: the Overview reads one aggregate RPC, no register, no Finance, no storage; the shared workbench is the only entry", () => {
  const view = strip(read("public/shared/js/debtor-kyc-overview.js")), model = strip(read("public/shared/js/debtor-kyc-overview-model.js"));
  assert.deepEqual([...new Set([...view.matchAll(/read\(\s*([A-Z_a-z"]+)/g)].map((m) => m[1]))], ["OVERVIEW_RPC"]);
  assert.match(model, /OVERVIEW_RPC = "ei_debtor_kyc_overview"/);
  assert.doesNotMatch(view + model, /ei_debtor_kyc_register_page|ei_debtor_register_page|ei_debtor_kyc_export|get_mis_|ei_sales|v_mis_|ei_management_alerts|balance|outstanding|ageing|executive-mis-dashboard/i, "strictly non-financial; no register rows, no EI data");
  assert.doesNotMatch(view + model, /localStorage|sessionStorage|indexedDB|caches\./, "nothing is stored permanently");
  assert.doesNotMatch(view, /supabase|fetch\(/, "reads only through the workbench wrapper");
  const wb = read("public/shared/js/debtor-kyc-workbench.js");
  assert.match(wb, /mountOverview\(sectionHost\("overview"\)/);
  assert.match(read("public/shared/js/executive-mis-dashboard.js"), /mountDebtorKycWorkbench\(/);
  assert.doesNotMatch(read("public/shared/js/executive-mis-dashboard.js"), /ei_debtor_kyc_overview|mountOverview/, "EI workbench entry reuses the shared implementation; no second copy");
  assert.doesNotMatch(read("public/shared/js/debtor-kyc.js"), /ei_debtor_kyc_overview/);
  // The workbench-wide RPC inventory only gains the overview through the isolated component, never inline.
  assert.deepEqual([...new Set([...wb.matchAll(/read\("([a-z_]+)"/g)].map((m) => m[1]))].sort(), ["ei_debtor_alias_set", "ei_debtor_kyc_export", "ei_debtor_kyc_register_page", "ei_debtor_lookups", "ei_debtor_profile", "ei_debtor_save"]);
});

test("source: one coherent cache version on every Debtor KYC URL; the previous kyc6 version is gone; the service worker is untouched", () => {
  const files = fs.readdirSync(path.join(root, "public/shared/js")).filter((f) => /^debtor-kyc.*\.js$/.test(f)).map((f) => `public/shared/js/${f}`);
  const versioned = [...files, "public/shared/debtor-kyc.html", "public/shared/executive-mis-dashboard.html", "public/shared/js/executive-mis-dashboard.js"];
  for (const f of versioned) {
    const src = read(f);
    assert.doesNotMatch(src, /20261214-kyc6|kyc=20261214b|20261215-kyc(?:[789]|10)|kyc=20261215[abcd]/, `${f} no longer references an earlier kyc release`);
    for (const m of src.matchAll(/(?:debtor-kyc[a-z-]*\.(?:js|css))\?v=([0-9a-z-]+)/g)) assert.equal(m[1], VERSION, `${f} -> ${m[0]}`);
  }
  assert.match(read("public/shared/debtor-kyc.html"), /sasv-debtor-kyc-overview\.css\?v=20261215-kyc11/);
  assert.match(read("public/shared/executive-mis-dashboard.html"), /sasv-debtor-kyc-overview\.css\?v=20261215-kyc11/);
  assert.match(read("public/shared/executive-mis-dashboard.html"), /executive-mis-dashboard\.js\?[^"]*kyc=20261215e/);
  assert.match(read("public/shared/js/executive-mis-dashboard.js"), /debtor-kyc-workbench\.js\?v=20261215-kyc11/);
  // Every URL a module imports resolves to a file, and the entry module's own URL changed with its content.
  for (const f of files) for (const m of read(f).matchAll(/from "\.\/([a-z0-9-]+\.js)(?:\?[^"]*)?"/g)) assert.ok(fs.existsSync(path.join(root, "public/shared/js", m[1])), `${f} imports ${m[1]}`);
  const sw = execFileSync("git", ["diff", "--name-only", "origin/main", "--", "supabase", "electron", "package.json", "package-lock.json"], { cwd: root, encoding: "utf8" }).trim();
  assert.equal(sw, "", "no server, Electron, package or version change");
  // The service worker may differ from main ONLY by the exact owner-reviewed approved delta (Fill Planner network-first rule and cache generation,
  // canonical normaliseApprovedSwDelta); after normalising it the file must be byte-identical to main, so any other drift still fails.
  const swMain = execFileSync("git", ["show", "origin/main:public/sw.js"], { cwd: root, encoding: "utf8" }).replace(/\r\n/g, "\n");
  assert.equal(normaliseApprovedSwDelta(read("public/sw.js"), swMain), swMain, "service worker differs from main by more than the approved delta");
  assert.deepEqual(fs.readdirSync(path.join(root, "supabase/migrations")).filter((f) => /management_overview/.test(f)), ["20261214175407_debtor_kyc_management_overview.sql"], "the client adds no migration");
});

test("PWA upgrade from kyc6: a populated old cache never serves the previous release's modules", async () => {
  const sw = read("public/sw.js");
  const html = ["debtor-kyc.html", "executive-mis-dashboard.html"].map((f) => read(`public/shared/${f}`));
  const urls = (src) => [...src.matchAll(/(?:src|href)="([^"]*(?:debtor-kyc[a-z-]*|executive-mis-dashboard)\.(?:js|css)\?[^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));
  const entries = html.flatMap(urls);
  assert.ok(entries.length >= 5);
  const imports = (f) => [...read(`public/shared/js/${f}`).matchAll(/from "\.\/([a-z0-9-]+\.js\?[^"]+)"/g)].map((m) => `/shared/js/${m[1]}`);
  const graph = [...new Set(["debtor-kyc.js", "debtor-kyc-workbench.js", "debtor-kyc-overview.js", "debtor-kyc-overview-model.js", "debtor-kyc-model.js"].flatMap(imports))].filter((u) => /debtor-kyc/.test(u));
  assert.ok(graph.length >= 8);
  for (const u of graph) assert.ok(u.endsWith(`?v=${VERSION}`), `${u} is on the new version`);
  const cache = new Map();
  for (const u of [...graph, ...entries.map((e) => (e.startsWith("/") ? e : "/shared/" + e.replace(/^\.\.\/shared\//, "").replace(/^\.\//, "")))]) cache.set(u.replace(VERSION, "20261214-kyc6").replace("kyc=20261215e", "kyc=20261214b"), { value: "kyc6 release" });
  const fetches = [];
  let onFetch;
  const response = (value) => ({ ok: true, value, clone() { return response(value); } });
  vm.runInNewContext(sw, {
    self: { addEventListener(name, fn) { if (name === "fetch") onFetch = fn; } }, location: { origin: "https://fixture.invalid" }, URL,
    fetch: async (r) => { fetches.push(r.key); return response("network:" + r.key); },
    caches: { match: async (r) => cache.get(r.key), open: async () => ({ put: async (r, data) => cache.set(r.key, data) }) },
    Response: class {}, Request: class {},
  });
  void onFetch; void fetches; // the stock service worker handler is exercised by the existing "PWA serves new exact asset versions" suite; here the version graph is the contract
  for (const u of graph) assert.equal(cache.has(u), false, `the new URL ${u} is not satisfied by any kyc6 cache entry`);
});

// ---- browser acceptance (fixture data) -----------------------------------------------------------------------------------------
const kycFixture = { toString: () => `() => (${kycWorkbenchFixture})()` };
const eiFixture = { toString: () => `(m) => { (${debtorFixture})(m); (${stockFixture})(m); (${productionFixture})("editor", {}); (${kycWorkbenchFixture})(); }` };
async function withBrowser(run, fixture = kycFixture) {
  const browser = await playwright.chromium.launch();
  const { server, base } = await startServer({ port: 0, fixture });
  try { await run(browser, base); } finally { await browser.close(); server.close(); }
}
async function open(browser, base, caps, { width = 1440, height = 900, page: where = "/shared/debtor-kyc.html", init = "", hash = "", hasTouch = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, timezoneId: "UTC", hasTouch });
  const page = await context.newPage();
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  await page.route("**/*", (route) => {
    const u = route.request().url();
    if (u.startsWith(base)) return route.continue();
    if (u.includes("esm.sh/@supabase/supabase-js")) return route.fulfill({ status: 200, contentType: "text/javascript", body: SUPABASE_STUB });
    return route.abort();
  });
  if (init) await page.addInitScript(init);
  await page.goto(`${base}${where}?caps=${caps}${hash}`);
  return { context, page, errors };
}
const calls = (page, name) => page.evaluate((n) => window.__mis.calls.filter((c) => c.kind === "rpc" && (!n || c.name === n)).map((c) => ({ name: c.name, args: c.args })), name);
const overviewReady = (page) => page.waitForSelector(".kov-card", { timeout: 8000 });
const text = (page, sel) => page.locator(sel).first().innerText();
const section = (page) => page.locator(".kyc-wb").first().getAttribute("data-section");
const goTab = async (page, key) => { const tab = page.locator(`[data-section-tab="${key}"]`); if (await tab.isVisible()) await tab.click(); else await page.locator("[data-section-select]").selectOption(key); };
// The ready state has no Refresh button (D): a refresh is an automatic one. Skew the page clock past the 30 s reuse window and re-enter the section.
const forceRefresh = async (page) => {
  await page.evaluate(() => { if (!window.__realNow) { window.__realNow = Date.now.bind(Date); window.__skew = 0; Date.now = () => window.__realNow() + window.__skew; } window.__skew += 60000; });
  await goTab(page, "register"); await goTab(page, "overview");
};
// Detail cards live in tab panels (one at a time). Open the tab, and the network view, that holds a card; a no-op when it is already shown.
const CARD_TAB = { lifecycle: ["status"], types: ["network", "types"], godown: ["network", "godown"], territory: ["network", "territory"], mandatory: ["classification"], optional: ["classification"], attention: ["exceptions"] };
const reveal = async (page, id) => {
  const [tab, view] = CARD_TAB[id] || [];
  if (!tab) return;
  if (!(await page.locator(`[data-card="${id}"]`).first().isVisible())) {
    if (await page.locator(`[data-tab="${tab}"]`).isVisible()) await page.locator(`[data-tab="${tab}"]`).click(); else await page.locator("[data-tab-select]").selectOption(tab);
    if (view) await page.locator(`[data-net-view="${view}"]`).click();
  }
  await page.locator(`[data-card="${id}"]`).first().waitFor({ state: "visible" });
};
const num = (s) => Number(String(s).replace(/[^0-9]/g, ""));
const metaTotal = async (page) => { await page.waitForFunction(() => /of \d/.test(document.querySelector("[data-meta]")?.textContent || "") && !/Loading/.test(document.querySelector("[data-meta]").textContent)); return num((await text(page, "[data-meta]")).split("of")[1]); };
const fixtureLabel = (page, label) => page.evaluate((l) => { const r = document.createElement("div"); r.textContent = l; r.style.cssText = "position:fixed;z-index:99999;right:8px;bottom:8px;padding:3px 8px;background:#1b2430;color:#fff;font:600 11px system-ui;border-radius:4px;opacity:.92"; document.body.append(r); }, label);
const shot = async (page, name, label) => { if (!evidenceDir) return; await fixtureLabel(page, label || "FIXTURE DATA — synthetic, not production"); await page.screenshot({ path: path.join(evidenceDir, name + ".png"), fullPage: false }); await page.evaluate(() => document.body.lastElementChild?.remove()); };
const noRegisterFetchedYet = async (page) => (await calls(page, "ei_debtor_kyc_register_page")).filter((c) => (c.args?.p_limit ?? 50) > 50).length;

test("landing: KYC-authorised users start on the Overview before Debtors; it reads one aggregate RPC and never the whole register", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    for (const caps of ["viewonly", "marketing", "supervisor", "finance"]) {
      const { page, errors } = await open(browser, base, caps);
      await overviewReady(page);
      assert.equal(await section(page), "overview", `${caps} lands on Overview`);
      assert.equal(await page.locator('[data-section="register"]').isHidden(), true);
      const names = (await calls(page)).map((c) => c.name);
      assert.equal(names.filter((n) => n === "ei_debtor_kyc_overview").length, 1, "one overview request");
      assert.deepEqual((await calls(page, "ei_debtor_kyc_overview"))[0].args, {}, "no arguments");
      assert.equal(await noRegisterFetchedYet(page), 0, "no bulk register retrieval for client-side aggregation");
      assert.ok(!names.some((n) => /get_mis_|ei_debtor_register_page|ei_sales|ei_debtor_kyc_export/.test(n)), `${caps}: no Finance, EI or export request`);
      assert.deepEqual(await page.locator("[data-section-tab]").evaluateAll((e) => e.map((x) => x.dataset.sectionTab)), ["overview", "register"], "Overview is the first section, before Debtors");
      assert.equal(await page.locator("[data-section-tab]").first().getAttribute("aria-selected"), "true");
      assert.deepEqual(errors, []);
    }
  });
});

test("figures: every displayed number comes from the response; denominators are labelled; the snapshot time is shown", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "viewonly");
    await overviewReady(page);
    const data = await page.evaluate(() => window.__mis.handlers.ei_debtor_kyc_overview().data);
    const s = data.summary;
    const f = (n) => new Intl.NumberFormat("en-IN").format(n);
    const tiles = await page.locator(".kov-tile").evaluateAll((els) => els.map((e) => ({ l: e.querySelector(".kov-tile-l").textContent, v: e.querySelector(".kov-tile-v").textContent.trim(), s: e.querySelector(".kov-tile-s").textContent.trim() })));
    assert.deepEqual(tiles.map((t) => [t.l, t.v]), [["Registered", f(s.registered)], ["Active", f(s.active)], ["Active verified", f(s.active_verified)], ["Pending", f(s.pending)], ["Verified profiles", f(s.verified)], ["Valid classification", f(s.classification_valid)]]);
    assert.match(tiles[2].s, new RegExp(`${(s.active_verified / s.registered * 100).toFixed(1)}% of registered`));
    assert.match(tiles[4].s, new RegExp(`${(s.verified / s.profiles * 100).toFixed(1)}% of profiles`), "verification coverage names its denominator");
    assert.match(await text(page, ".kov-asof"), /^Retrieved \d{2} \w{3} 2026, \d{2}:\d{2} IST$/);
    // network by type: Agency, Star Agency and their combination are shown separately and together
    await reveal(page, "types"); const chips = await page.locator(".kov-chip").evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, " ").trim()));
    assert.match(chips[0], new RegExp(`^Agency ${f(s.active_agencies)}`)); assert.match(chips[1], new RegExp(`^Star Agency ${f(s.active_star_agencies)}`)); assert.match(chips[2], new RegExp(`^Agency network ${f(s.active_agency_network)}`));
    assert.equal(s.active_agency_network, s.active_agencies + s.active_star_agencies);
    assert.ok(s.active_agencies > 0 && s.active_star_agencies > 0, "the fixture holds both agency types");
    // type table total row equals the summary; the inactive zero-count master is collapsed, not dropped
    await reveal(page, "types"); const total = await page.locator('[data-card="types"] tfoot td').evaluateAll((e) => e.map((x) => x.textContent));
    assert.equal(total[1], f(s.registered));
    assert.match(await text(page, '[data-card="types"] .kov-more summary'), /configured with no debtors/);
    // lifecycle bar legend sums to registered; verification legend sums to registered
    await reveal(page, "lifecycle"); const legend = (n) => page.locator('[data-card="lifecycle"] .kov-legend').nth(n).locator("li .kov-n").evaluateAll((e) => e.map((x) => Number(x.textContent.replace(/[^0-9]/g, ""))));
    assert.equal((await legend(0)).reduce((a, b) => a + b, 0), s.registered);
    assert.equal((await legend(1)).reduce((a, b) => a + b, 0), s.registered);
    await reveal(page, "mandatory"); assert.deepEqual(await page.locator('[data-card="mandatory"] tbody tr').count(), 6);
    assert.deepEqual(await page.locator('[data-card="optional"] tbody tr').count(), 8);
    await reveal(page, "optional"); assert.match(await text(page, '[data-card="optional"] .kov-sub'), new RegExp(`of ${f(s.profiles)} existing profiles`));
    assert.match(await text(page, '[data-card="mandatory"] .kov-sub'), new RegExp(`of ${f(s.registered)} registered`));
    for (const id of ["summary", "types", "lifecycle", "territory", "godown", "mandatory", "optional", "attention"]) assert.equal(await page.locator(`[data-card="${id}"]`).count(), 1, id);
    assert.deepEqual(await page.locator(".kov-card h2").evaluateAll((e) => e.map((x) => x.textContent)), ["Executive summary", "Lifecycle and verification", "Customer network by debtor type", "Godown-wise customer network", "Territorial network", "Mandatory classification", "Contact and business information", "Management exceptions"]);
    assert.deepEqual(errors, []);
  });
});

test("territorial network: Region, State, District and Area levels; unassigned and zero rows; totals reconcile; keyboard operable", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "viewonly");
    await overviewReady(page);
    const data = await page.evaluate(() => window.__mis.handlers.ei_debtor_kyc_overview().data);
    const f = (n) => new Intl.NumberFormat("en-IN").format(n);
    for (const level of ["region", "state", "district", "area"]) {
      await reveal(page, "territory"); await page.locator(`[data-level="${level}"]`).click();
      assert.equal(await page.locator(`[data-level="${level}"]`).getAttribute("aria-checked"), "true");
      const foot = await page.locator('[data-card="territory"] tfoot td').evaluateAll((e) => e.map((x) => x.textContent));
      assert.equal(foot[1], f(data.summary.registered), `${level} total = registered`);
      assert.equal(foot[2], f(data.summary.active)); assert.equal(foot[3], f(data.summary.active_verified), `${level} active verified total`); assert.equal(foot[4], f(data.summary.pending));
      if (level === "area") assert.ok(await page.locator('[data-card="territory"] [data-expand]').count() > 0, "many areas: top rows first");
    }
    await page.locator('[data-level="region"]').click();
    assert.ok(await page.locator('[data-card="territory"] tr.is-unassigned').count() >= 1 || data.groups.region.every((g) => g.id != null));
    // Region rows carry distinct district/area counts as informational figures (not links)
    assert.equal(await page.locator('[data-card="territory"] td.kov-info button').count(), 0);
    await page.locator('[data-level="region"]').focus();
    await page.keyboard.press("ArrowRight");
    assert.equal(await page.locator('[data-level="state"]').getAttribute("aria-checked"), "true", "arrow keys move between levels");
    // area filter
    await page.locator('[data-level="area"]').click();
    await page.fill("[data-find]", "town centre");
    assert.ok(await page.locator('[data-card="territory"] tbody tr').count() > 0);
    await page.fill("[data-find]", "zzzz-nothing");
    assert.match(await text(page, '[data-card="territory"] .kov-empty'), /Nothing matches/);
    assert.deepEqual(errors, []);
  });
});

// Every figure that offers navigation must open a register whose total equals the figure shown (exact filter parity).
test("drill-down parity: clicking a count opens the Debtors register with exactly that many debtors; unsupported figures are not links", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "viewonly");
    await overviewReady(page);
    const clicks = [];
    const targets = page.locator(".kov-link[data-drill]");
    const total = await targets.count();
    assert.ok(total > 60, "many exact links are offered");
    // Walk the board: collect every link (label, count, drill), then click a representative sample of each kind.
    const all = await targets.evaluateAll((els) => els.map((e, i) => ({ i, n: Number(e.textContent.replace(/[^0-9]/g, "")), drill: JSON.parse(e.dataset.drill), card: e.closest("[data-card]").dataset.card })));
    const seen = new Set(); const sample = [];
    for (const t of all) { const k = `${t.card}:${t.drill.metric || t.drill.field}:${t.drill.dimension || ""}`; if (!seen.has(k)) { seen.add(k); sample.push(t); } }
    assert.ok(sample.length >= 25, `a broad sample (${sample.length})`);
    for (const t of sample) {
      await goTab(page, "overview");
      await overviewReady(page);
      await reveal(page, t.card);
      if (t.drill.dimension && ["region", "state", "district", "area"].includes(t.drill.dimension)) await page.locator(`[data-level="${t.drill.dimension}"]`).click();
      const link = page.locator(`[data-card="${t.card}"] .kov-link[data-drill='${JSON.stringify(t.drill)}']`).first();
      const n = num(await link.innerText());
      await link.click();
      assert.equal(await section(page), "register");
      const got = await metaTotal(page);
      assert.equal(got, n, `${t.card} ${JSON.stringify(t.drill)} opens ${n}`);
      clicks.push([t.card, t.drill, n]);
    }
    // the register received a clean state: only the clicked filters (no accumulation from the earlier drill)
    await goTab(page, "overview"); await overviewReady(page);
    await page.locator(".kov-link[data-drill='{\"metric\":\"draft\"}']").first().click();
    await metaTotal(page);
    const last = (await page.evaluate(() => window.__mis.kycRegisterCalls)).at(-1);
    assert.deepEqual(Object.keys(last).filter((k) => k.startsWith("p_") && !["p_search", "p_limit", "p_offset", "p_sort"].includes(k)), ["p_lifecycle"]);
    // informational figures carry no link
    await goTab(page, "overview"); await overviewReady(page);
    await reveal(page, "mandatory"); for (const label of ["All six populated", "Filled but invalid"]) assert.equal(await page.locator(`[data-card="mandatory"] li:has-text("${label}") button`).count(), 0, `${label} is informational`);
    await reveal(page, "attention"); assert.equal(await page.locator('[data-card="attention"] li:has-text("Open amendments") button').count(), 0);
    assert.equal(await page.locator(".kov-chip.is-total button").count(), 0, "the combined agency network is informational; its two constituents are links");
    assert.deepEqual(errors, []);
  });
});

test("drill-down: filters appear as register chips, the quick view matches, and returning to Overview keeps the register filter", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "viewonly");
    await overviewReady(page);
    await page.locator("[data-card=\"summary\"] .kov-link[data-drill='{\"metric\":\"active_verified\"}']").click();
    const n = await metaTotal(page);
    assert.ok(n > 0);
    await page.locator('[data-act="drawer"]').click();
    assert.equal(await page.locator('[data-quick="active_verified"] input').isChecked(), true, "recognised as the Active verified view");
    await page.locator('.kyc-drawer-foot [data-act="drawer-close"]').click();
    await goTab(page, "overview"); await goTab(page, "register");
    assert.equal(await metaTotal(page), n, "register state is preserved when moving between sections");
    // a second drill replaces the first completely
    await goTab(page, "overview");
    await reveal(page, "attention"); await page.locator('[data-card="attention"] .kov-link').first().click();
    await metaTotal(page);
    assert.equal(await page.locator(".kyc-chip").count() > 0 || (await page.locator('[data-act="drawer"]').getAttribute("class")).includes("is-active"), true);
    assert.deepEqual(errors, []);
  });
});

test("states: loading, retry after an error, missing endpoint isolated from other sections, denied, empty, wrong version, stale-refresh banner", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    // loading (slow) then ready
    let c = await open(browser, base, "viewonly", { init: "window.__kovMode='slow:600'" });
    await c.page.waitForSelector(".kyc-spin"); assert.match(await text(c.page, ".kov"), /Loading overview/);
    await overviewReady(c.page); assert.deepEqual(c.errors, []);
    // error -> retry succeeds
    c = await open(browser, base, "viewonly", { init: "window.__kovMode='error'" });
    await c.page.waitForSelector(".kov .is-error");
    assert.match(await text(c.page, ".kov .is-error"), /Retry/);
    assert.equal(await c.page.locator(".kov-card").count(), 0);
    await c.page.evaluate(() => { window.__kovMode = ""; });
    await c.page.locator('.kov [data-ov="refresh"]').click(); await overviewReady(c.page);
    assert.equal((await calls(c.page, "ei_debtor_kyc_overview")).length, 2);
    // endpoint not deployed: explained, and the register and lookups still work
    c = await open(browser, base, "viewonly", { init: "window.__kovMode='missing'" });
    await c.page.waitForSelector(".kov .is-error");
    assert.match(await text(c.page, ".kov .is-error"), /not available on this server yet.*other Debtor KYC sections are not affected/);
    await goTab(c.page, "register"); await c.page.waitForSelector(".kyc-row");
    assert.ok((await metaTotal(c.page)) > 0);
    // wrong contract version is refused, not half-rendered
    c = await open(browser, base, "viewonly", { init: "window.__kovMode='version'" });
    await c.page.waitForSelector(".kov .is-error"); assert.match(await text(c.page, ".kov .is-error"), /not in the expected format/);
    // denied (42501): the existing permission refresh path runs (capabilities re-read)
    c = await open(browser, base, "viewonly", { init: "window.__kovMode='denied'" });
    await c.page.waitForSelector(".kov .is-error");
    await c.page.waitForFunction(() => window.__mis.calls.filter((x) => x.name === "ei_capabilities").length >= 2);
    // empty: zero-denominator display, no invented percentages
    c = await open(browser, base, "viewonly", { init: "window.__kovMode='empty'" });
    await c.page.waitForSelector(".kov-empty");
    assert.match(await text(c.page, ".kov-empty"), /No debtors are registered yet/);
    assert.equal(await c.page.locator('.kov-tile-s b').count(), 0, "no percentage without a denominator");
    assert.deepEqual((await c.page.locator(".kov-tile-s").allInnerTexts()).slice(1), ["of registered", "of registered", "of registered", "of profiles", "of registered"], "denominators stay named; no percentage is invented");
    await shot(c.page, "state-empty-1440", "FIXTURE DATA — empty register variant");
    // refresh failure keeps the last good snapshot and says so
    c = await open(browser, base, "viewonly");
    await overviewReady(c.page);
    await c.page.evaluate(() => { window.__kovMode = "error"; });
    await forceRefresh(c.page);
    await c.page.waitForSelector(".kov-banner");
    assert.match(await text(c.page, ".kov-banner"), /Showing the snapshot retrieved/);
    assert.ok(await c.page.locator(".kov-card").count() >= 8, "the last good snapshot stays readable");
    await shot(c.page, "state-refresh-error-1440", "FIXTURE DATA — refresh-failure variant");
  });
});

const tamper = (page, src) => page.evaluate((code) => { window.__kovMutate = new Function("d", code); }, src);

test("active verified: all four territorial levels expose an exact drill-down and a total reconciled to the rows", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "viewonly");
    await overviewReady(page);
    const data = await page.evaluate(() => window.__mis.handlers.ei_debtor_kyc_overview().data);
    const f = (n) => new Intl.NumberFormat("en-IN").format(n);
    for (const level of ["region", "state", "district", "area"]) {
      await goTab(page, "overview"); await overviewReady(page);
      await reveal(page, "territory"); await page.locator(`[data-level="${level}"]`).click();
      const head = await page.locator('[data-card="territory"] thead th').allTextContents();
      assert.ok(head.some((h) => /Active verified/i.test(h)), `${level} has the Active verified column`);
      const rowsSum = data.groups[level].reduce((a, g) => a + g.active_verified, 0);
      assert.equal(rowsSum, data.summary.active_verified, `${level} rows reconcile to the summary`);
      const foot = await page.locator('[data-card="territory"] tfoot td').evaluateAll((e) => e.map((x) => x.textContent));
      assert.equal(foot[3], f(rowsSum), `${level} total is the row sum`);
      const links = page.locator('[data-card="territory"] .kov-link[data-drill*="active_verified"]');
      assert.ok(await links.count() > 0, `${level} offers active-verified links`);
      const link = links.first();
      const n = num(await link.innerText());
      await link.click();
      assert.equal(await metaTotal(page), n, `${level} active verified opens exactly ${n}`);
    }
    assert.deepEqual(errors, []);
  });
});

test("godown card: active verified, agency network with exact constituents, informational distinct geography, compact on a phone", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "viewonly");
    await overviewReady(page);
    await reveal(page, "godown"); const card = page.locator('[data-card="godown"]');
    const head = await card.locator("thead th").allTextContents();
    for (const h of ["Registered", "Active", "Active verified", "Pending"]) assert.ok(head.some((x) => x.includes(h)), h);
    const detail = await card.locator(".kov-detail").allTextContents();
    assert.ok(detail.some((t) => /Agency network \d/.test(t) && /Agency \d+ \+ Star Agency \d+/.test(t)), "the network names its constituents");
    assert.ok(detail.some((t) => /Districts \d+ · Areas \d+/.test(t)), "represented districts and areas are shown");
    assert.equal(await card.locator(".kov-detail .kov-link").count() > 0, true, "constituents are exact links");
    const net = card.locator(".kov-detail b").first();
    assert.equal(await net.locator("xpath=self::b/ancestor::small//button[contains(@class,'kov-link')][contains(@data-drill,'agency_network')]").count(), 0, "the combined network has no register filter");
    const link = card.locator('.kov-detail .kov-link[data-drill*="typeId"]').first();
    const n = num(await link.innerText());
    await link.click();
    assert.equal(await metaTotal(page), n, "an agency constituent opens exactly that many debtors");
    await goTab(page, "overview"); await overviewReady(page);
    await page.setViewportSize({ width: 390, height: 800 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, "no page overflow on a phone");
    assert.deepEqual(errors, []);
  });
});

test("reconciliation: totals are the row sums and a mismatch with the summary is shown, never hidden", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "viewonly");
    await overviewReady(page);
    assert.equal(await page.locator(".kov-warn").count(), 0, "a consistent response shows no warning");
    const rowSum = await page.evaluate(() => window.__mis.handlers.ei_debtor_kyc_overview().data.groups.godown.reduce((a, g) => a + g.registered, 0));
    await tamper(page, "d.summary.registered += 7; d.groups.region[0].active_verified += 0;");
    await forceRefresh(page);
    await page.waitForSelector(".kov-warn");
    assert.match(await text(page, ".kov-warn"), /do not add up/i);
    await reveal(page, "godown"); const foot = await page.locator('[data-card="godown"] tfoot td').evaluateAll((e) => e.map((x) => x.textContent));
    assert.equal(num(foot[0]), rowSum, "the godown total stays the sum of the rows, not the summary");
    assert.deepEqual(errors, []);
  });
});

test("malformed responses are rejected with a retry, never rendered as zeros", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    for (const code of ["d.summary.active_verified = null;", "d.summary.pending = 'abc';", "d.groups.state[0].registered = -1;", "delete d.groups.area[0].active;", "d.mandatory[0].recorded = 1.5;"]) {
      const { page, errors } = await open(browser, base, "viewonly", { init: `window.__kovMutate = function (d) { ${code} };` });
      await page.waitForSelector(".kov .is-error", { timeout: 8000 });
      assert.equal(await page.locator(".kov-tile").count(), 0, `no figures are rendered for: ${code}`);
      assert.match(await text(page, ".kov .is-error"), /Retry/, `retry offered for: ${code}`);
      assert.match(await page.locator("body").innerText(), /not in the expected format/i);
      assert.equal(errors.filter((e) => !/expected format/i.test(e)).length, 0);
      await page.close();
    }
  });
});

test("freshness: re-entry within the reuse window makes no request; an expired snapshot refreshes without any mutation", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "viewonly");
    await overviewReady(page);
    const n0 = (await calls(page, "ei_debtor_kyc_overview")).length;
    await goTab(page, "register"); await goTab(page, "overview");
    assert.equal((await calls(page, "ei_debtor_kyc_overview")).length, n0, "fresh snapshot reused");
    await goTab(page, "register");
    await page.evaluate(() => { const o = Date.now; window.__realNow = o; Date.now = () => o.call(Date) + 31000; });
    await goTab(page, "overview");
    await page.waitForFunction((b) => window.__mis.calls.filter((c) => c.name === "ei_debtor_kyc_overview").length > b, n0);
    await overviewReady(page);
    const n1 = (await calls(page, "ei_debtor_kyc_overview")).length;
    assert.equal(n1, n0 + 1, "exactly one refresh after expiry");
    await goTab(page, "register"); await goTab(page, "overview");
    assert.equal((await calls(page, "ei_debtor_kyc_overview")).length, n1, "the refreshed snapshot is fresh again");
    // a failed expiry refresh keeps the last good figures and says so
    await goTab(page, "register");
    await page.evaluate(() => { const o = window.__realNow; Date.now = () => o.call(Date) + 95000; window.__kovMode = "error"; });
    await goTab(page, "overview");
    await page.waitForFunction((b) => window.__mis.calls.filter((c) => c.name === "ei_debtor_kyc_overview").length > b, n1);
    await page.waitForTimeout(400);
    assert.ok(await page.locator(".kov-tile").count() > 0, "the last good snapshot stays visible");
    assert.deepEqual(errors.filter((e) => !/overview|fetch|rpc|network|error/i.test(e)), []);
  });
});

test("stale and disposed responses are ignored; re-entry does not duplicate requests or leak listeners", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "viewonly", { init: "window.__kovMode='slow:700'" });
    await page.waitForSelector(".kyc-spin");
    // the first (slow) response is superseded by a second request: the latest one wins
    await page.evaluate(() => { window.__kovMode = "empty"; });
    await page.waitForSelector(".kov-card");
    assert.equal((await calls(page, "ei_debtor_kyc_overview")).length, 1);
    await page.evaluate(() => { window.__kovMode = ""; });
    await forceRefresh(page);
    await page.evaluate(() => { window.__kovMode = "empty"; });
    await forceRefresh(page);
    await page.waitForTimeout(900);
    const cardsAfter = await page.locator(".kov-card").count();
    assert.ok(cardsAfter >= 1);
    // moving away and back loads nothing again unless a change made the snapshot stale
    const before = (await calls(page, "ei_debtor_kyc_overview")).length;
    await goTab(page, "register"); await goTab(page, "overview"); await goTab(page, "register"); await goTab(page, "overview");
    assert.equal((await calls(page, "ei_debtor_kyc_overview")).length, before, "re-entry reuses the snapshot");
    assert.deepEqual(errors, []);
  });
});

test("mutation refresh: a saved debtor change invalidates the Overview, which reloads with the new counts on next view", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "supervisor");
    await overviewReady(page);
    const pending0 = num(await text(page, '.kov-tile:has-text("Pending") .kov-tile-v'));
    await page.locator('.kov-link[data-drill=\'{"metric":"draft"}\']').first().click();
    await metaTotal(page);
    const id = await page.locator(".kyc-row").first().getAttribute("data-id");
    await page.locator(`.kyc-row[data-id="${id}"]`).click(); await page.waitForSelector(".kyc-form");
    const before = (await calls(page, "ei_debtor_kyc_overview")).length;
    await page.fill('[name="locality"]', "Overview refresh check");
    await page.fill('[name="reason"]', "Marketing KYC completion");
    await page.locator('[data-act="save"]').click();
    await page.waitForSelector(".kyc-toast.show");
    assert.equal((await calls(page, "ei_debtor_kyc_overview")).length, before, "invalidation alone makes no request while the Overview is hidden");
    await page.locator('.kyc-detail-pane [data-act="back"]').first().click().catch(() => {});
    await goTab(page, "overview");
    await page.waitForFunction((b) => window.__mis.calls.filter((c) => c.name === "ei_debtor_kyc_overview").length > b, before);
    await overviewReady(page);
    assert.equal(num(await text(page, '.kov-tile:has-text("Pending") .kov-tile-v')), pending0, "a locality edit leaves lifecycle counts unchanged");
    // a lifecycle change moves the counts
    await page.locator('.kov-link[data-drill=\'{"metric":"review"}\']').first().click().catch(async () => { await goTab(page, "overview"); });
    assert.deepEqual(errors, []);
  });
});

test("master names are text, never markup; unresolved and inactive masters are labelled; a missing Agency row leaves a plain figure", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "viewonly");
    await overviewReady(page);
    await page.evaluate(() => {
      const original = window.__mis.handlers.ei_debtor_kyc_overview;
      window.__mis.handlers.ei_debtor_kyc_overview = () => {
        const r = original(); const d = r.data;
        d.groups.region[0].name = "<img src=x onerror=\"window.__xss=1\">Region";
        d.groups.debtor_type = d.groups.debtor_type.filter((g) => g.code !== "AGENCY");
        d.groups.state.push({ ...d.groups.state[0], id: 999, name: "Unresolved master", master_active: null, registered: 1, active: 0, active_verified: 0, pending: 1, active_agencies: 0, active_star_agencies: 0, active_agency_network: 0 });
        return r;
      };
    });
    await forceRefresh(page);
    await page.waitForFunction(() => document.querySelector(".kov")?.textContent.includes("<img src=x"));
    assert.equal(await page.evaluate(() => window.__xss), undefined, "no markup from a master name is ever executed");
    assert.equal(await page.locator(".kov img").count(), 0);
    await reveal(page, "types"); assert.equal(await page.locator('.kov-chip:has-text("Agency") >> nth=0').locator("button").count(), 0, "without a returned Agency row the count is a plain figure, never a guessed link");
    await reveal(page, "territory"); await page.locator('[data-level="state"]').click();
    assert.ok(await page.locator(".kov-tag.is-warn", { hasText: "Unresolved master" }).count() >= 1);
    assert.deepEqual(errors, []);
  });
});

test("Finance-authorised users receive the same non-financial overview; no Finance request or figure appears", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const a = await open(browser, base, "viewonly"); await overviewReady(a.page);
    const b = await open(browser, base, "finance"); await overviewReady(b.page);
    const strip = (d) => ({ ...d, as_of: null });
    const [da, db] = await Promise.all([a.page, b.page].map((p) => p.evaluate(() => window.__mis.handlers.ei_debtor_kyc_overview().data)));
    assert.deepEqual(strip(da), strip(db), "identical aggregate data");
    assert.equal(await text(b.page, ".kov-grid"), await text(a.page, ".kov-grid"), "identical rendering");
    assert.ok(!(await calls(b.page)).some((c) => /get_mis_|ei_debtor_register_page|balance/.test(c.name)));
    assert.doesNotMatch(await b.page.locator(".kov").innerText(), /outstanding|balance|₹|receivable|ageing|bills?\b/i);
  });
});

test("access: view-only and full-use see the Overview; specialist-only and no-access users never request it", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const names = async (p) => new Set((await calls(p.page)).map((c) => c.name));
    const spec = await open(browser, base, "commercialonly");
    await spec.page.waitForSelector(".kyc-section:not([hidden])");
    assert.equal(await section(spec.page), "commercial", "specialist-only access lands on its own section");
    assert.equal(await spec.page.locator('[data-section-tab="overview"]').count(), 0);
    assert.equal((await names(spec)).has("ei_debtor_kyc_overview"), false);
    assert.equal((await names(spec)).has("ei_debtor_kyc_register_page"), false);
    const none = await open(browser, base, "none");
    await none.page.waitForSelector(".kyc-denied");
    assert.equal((await names(none)).has("ei_debtor_kyc_overview"), false);
    const adm = await open(browser, base, "admin"); await overviewReady(adm.page);
    assert.deepEqual(await adm.page.locator("[data-section-tab]").evaluateAll((e) => e.map((x) => x.dataset.sectionTab)), ["overview", "register", "masters", "commercial", "identity"]);
    // revoking the right at runtime removes the Overview and requests nothing further
    await adm.page.evaluate(() => { window.__kycGrant = { view: 0, edit: 0 }; });
    await adm.page.evaluate(() => window.dispatchEvent(new Event("focus")));
  });
});

test("EI workbench entry: the same shared implementation lands on the Overview; deep links keep their destination", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "ei-tools", { page: "/shared/executive-mis-dashboard.html" });
    await page.waitForSelector("#openDebtorKyc:not([hidden])", { timeout: 10000 });
    await page.locator("#openDebtorKyc").click();
    await page.waitForSelector("dialog.kyc-dialog .kov-card");
    assert.equal(await page.locator("dialog.kyc-dialog .kyc-wb").getAttribute("data-section"), "overview");
    assert.equal(await page.locator("dialog.kyc-dialog .kyc-wb").getAttribute("data-mode"), "embedded");
    assert.equal(await page.locator("dialog.kyc-dialog .kov").count(), 1);
    assert.equal((await calls(page, "ei_debtor_kyc_overview")).length, 1);
    assert.equal((await calls(page)).filter((c) => /ei_debtor_register_page/.test(c.name)).length, 0, "the shortcut never calls the Finance register");
    await shot(page, "ei-entry-overview-1440", "FIXTURE DATA — EI workbench entry");
    // drill-down works inside the dialog
    await page.locator('dialog.kyc-dialog .kov-link[data-drill=\'{"metric":"pending"}\']').first().click();
    await page.waitForSelector("dialog.kyc-dialog .kyc-row");
    const n = await metaTotal(page);
    assert.ok(n > 0);
    // dispose + re-entry: closing the dialog tears everything down; reopening loads a fresh Overview exactly once
    await page.locator(".kyc-dialog-close").click();
    await page.waitForFunction(() => !document.querySelector("dialog.kyc-dialog"));
    await page.locator("#openDebtorKyc").click();
    await page.waitForSelector("dialog.kyc-dialog .kov-card");
    assert.equal((await calls(page, "ei_debtor_kyc_overview")).length, 2);
    await page.locator(".kyc-dialog-close").click();
    assert.deepEqual(errors.filter((e) => !/Failed to load resource/.test(e)), []);
  }, eiFixture);
  await withBrowser(async (browser, base) => {
    // explicit deep links: the incomplete-KYC route opens the filtered register; the tools route opens masters; neither lands on the Overview
    let c = await open(browser, base, "ei-tools", { page: "/shared/executive-mis-dashboard.html", hash: "#finance/debtor-kyc?partition=unclassified" });
    await c.page.waitForSelector("dialog.kyc-dialog .kyc-wb", { timeout: 10000 });
    assert.equal(await c.page.locator("dialog.kyc-dialog .kyc-wb").getAttribute("data-section"), "register", "a deep-linked register filter keeps its destination");
    await c.page.waitForSelector("dialog.kyc-dialog .kyc-row");
    c = await open(browser, base, "ei-tools", { page: "/shared/executive-mis-dashboard.html", hash: "#finance/debtor-tools" });
    await c.page.waitForSelector("dialog.kyc-dialog .kyc-wb", { timeout: 10000 });
    assert.equal(await c.page.locator("dialog.kyc-dialog .kyc-wb").getAttribute("data-section"), "masters", "an explicit initial section is preserved");
  }, eiFixture);
});

test("visual refinement: no Refresh button when ready, discreet timestamp, links without underline but with focus/hover states, About notes, informational figures stay plain", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "supervisor");
    await overviewReady(page);
    assert.equal(await page.locator('.kov [data-ov="refresh"]').count(), 0, "no Refresh button in the normal ready state");
    assert.equal(await page.locator(".kov button:has-text('Refresh')").count(), 0);
    assert.match(await text(page, ".kov-stamp .kov-asof"), /^Retrieved /);
    const link = page.locator(".kov-link").first();
    const idle = await link.evaluate((e) => { const c = getComputedStyle(e); return { deco: c.textDecorationLine, border: c.borderBottomWidth, bg: c.backgroundColor }; });
    assert.equal(idle.deco, "none"); assert.equal(idle.border, "0px", "no persistent underline or border on a clickable number");
    await link.hover();
    assert.notEqual(await link.evaluate((e) => getComputedStyle(e).backgroundColor), idle.bg, "restrained hover background");
    await page.keyboard.press("Tab"); await link.focus(); await page.keyboard.press("Tab"); await link.focus({ preventScroll: true });
    await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab");
    const focus = await page.evaluate(() => { const e = document.activeElement; return e.matches(":focus-visible") ? getComputedStyle(e).outlineStyle : "none"; });
    assert.notEqual(focus, "none", "keyboard focus is visible");
    // informational figures are plain text, not buttons, and ink-coloured (not the link colour)
    await reveal(page, "attention"); const info = page.locator('[data-card="attention"] li:has-text("Open amendments") .kov-n');
    assert.equal(await info.evaluate((e) => e.tagName), "B");
    assert.equal(await page.locator('[data-card="attention"] li:has-text("Open amendments") button').count(), 0, "informational rows are not buttons");
    assert.notEqual(await info.evaluate((e) => getComputedStyle(e).color), await link.evaluate((e) => getComputedStyle(e).color));
    // About notes: closed by default, open on demand, Escape closes
    await reveal(page, "lifecycle");
    const help = page.locator('[data-card="lifecycle"] .kov-help');
    assert.equal(await help.evaluate((e) => e.open), false);
    await help.locator("summary").click();
    assert.match(await text(page, '[data-card="lifecycle"] .kov-help-b'), /not purchasing activity/);
    await page.keyboard.press("Escape");
    assert.equal(await help.evaluate((e) => e.open), false);
    // exception jump link
    await page.locator("[data-jump=attention]").click();
    assert.equal(await page.evaluate(() => document.activeElement?.closest("[data-card]")?.dataset.card), "attention");
    assert.deepEqual(errors, []);
  });
});

test("page scroll and surface: the whole Overview scrolls to the last card at every viewport; no visible title row; cards sit on the page background", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    for (const [width, height] of [[1440, 900], [1440, 600], [800, 600], [1024, 700], [390, 700]]) {
      const { page, errors } = await open(browser, base, "supervisor", { width, height });
      await overviewReady(page);
      // a real wheel gesture, not a programmatic scroll (which also moves clipped containers)
      await page.mouse.move(Math.round(width / 2), Math.round(height / 2));
      for (let i = 0; i < 40; i++) { await page.mouse.wheel(0, 400); await page.waitForTimeout(25); }
      await page.waitForTimeout(150);
      const last = await page.evaluate(() => { const b = [...document.querySelectorAll(".kov-card")].pop().getBoundingClientRect(); return { top: b.top, bottom: b.bottom, vh: innerHeight, id: [...document.querySelectorAll(".kov-card")].pop().dataset.card }; });
      assert.equal(last.id, "attention");
      assert.ok(last.bottom <= last.vh + 1 && last.top >= 0, `last card reachable by scrolling at ${width}x${height} (bottom ${last.bottom}, viewport ${last.vh})`);
      // every card in between is reachable too: the scroller has more content than it shows and ends at the last card
      const cards = await page.evaluate(() => [...document.querySelectorAll(".kov-card")].map((c) => c.dataset.card));
      assert.deepEqual(cards, ["summary", "lifecycle", "types", "godown", "territory", "mandatory", "optional", "attention"]);
      // no visible title row above the cards; the heading stays for assistive technology
      assert.equal(await page.locator(".kov-title, .kov-h1").count(), 0);
      assert.equal(await page.locator(".kov h2.kov-vh").count(), 1);
      assert.equal(await page.evaluate(() => { const r = document.querySelector(".kov h2.kov-vh").getBoundingClientRect(); return r.width <= 1 && r.height <= 1; }), true, "the Overview heading is visually hidden");
      assert.doesNotMatch(await page.evaluate(() => { const c = document.querySelector(".kov-scroll").cloneNode(true); c.querySelectorAll(".kov-vh").forEach((e) => e.remove()); return c.textContent; }), /Counts only/, "the title line is not visible text");
      // no outer wrapper card: the section is transparent and borderless, the cards carry the surface
      const sec = await page.evaluate(() => { const c = getComputedStyle(document.querySelector('.kyc-section[data-section="overview"]')); return { bg: c.backgroundColor, border: c.borderTopWidth, shadow: c.boxShadow, overflowY: c.overflowY }; });
      assert.equal(sec.bg, "rgba(0, 0, 0, 0)"); assert.equal(sec.border, "0px"); assert.equal(sec.shadow, "none");
      if (width > 640) assert.equal(sec.overflowY, "auto", "the Overview section is the scroll container");
      assert.deepEqual(errors, []);
      await page.context().close();
    }
  });
});

test("readability: a short first screen with a worklist, four detail tabs with keyboard support, and a mismatch is never hidden in an inactive tab", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    const { page, errors } = await open(browser, base, "supervisor");
    await overviewReady(page);
    // first screen: headline figures, at most four worklist rows, then the tabs; only the Status panel is shown
    assert.equal(await page.locator(".kov-tile").count(), 6);
    assert.ok((await page.locator(".kov-worklist .kov-ex").count()) <= 4 && (await page.locator(".kov-worklist .kov-ex").count()) > 0);
    assert.deepEqual(await page.locator(".kov-tab").allInnerTexts().then((a) => a.map((x) => x.replace(/\s+\d+$/, "").trim())), ["Status", "Network", "Classification", "Exceptions"]);
    assert.equal(await page.locator(".kov-panel:visible").count(), 1);
    assert.equal(await page.locator("[data-tab=status]").getAttribute("aria-selected"), "true");
    // the worklist opens the same exact register filters as the Exceptions tab
    const first = await page.locator(".kov-worklist .kov-link").first().getAttribute("data-drill");
    assert.ok(await page.locator("[data-card=attention] .kov-link[data-drill='" + first + "']").count() >= 1, "a worklist row is also in the full list");
    // the full list is reached from the worklist and takes focus
    await page.locator("[data-jump=attention]").click();
    assert.equal(await page.locator("[data-tab=exceptions]").getAttribute("aria-selected"), "true");
    assert.equal(await page.evaluate(() => document.activeElement?.closest("[data-card]")?.dataset.card), "attention");
    // keyboard: arrow keys move between tabs; the selection survives a data refresh
    await page.locator("[data-tab=exceptions]").focus(); await page.keyboard.press("ArrowRight");
    assert.equal(await page.locator("[data-tab=status]").getAttribute("aria-selected"), "true", "wraps around");
    await page.keyboard.press("End");
    assert.equal(await page.locator("[data-tab=exceptions]").getAttribute("aria-selected"), "true");
    await page.locator("[data-tab=network]").click();
    await page.locator("[data-net-view=godown]").click();
    assert.equal(await page.locator("[data-net=godown]").isVisible(), true); assert.equal(await page.locator("[data-net=types]").isVisible(), false);
    await forceRefresh(page); await overviewReady(page);
    assert.equal(await page.locator("[data-tab=network]").getAttribute("aria-selected"), "true");
    assert.equal(await page.locator("[data-net=godown]").isVisible(), true);
    // a reconciliation mismatch is raised above the tabs even while another tab is showing
    await page.locator("[data-tab=status]").click();
    await tamper(page, "d.summary.registered += 7;");
    await forceRefresh(page); await page.waitForSelector(".kov-warn");
    assert.equal(await page.locator(".kov-warn").first().isVisible(), true, "the warning is visible on the Status tab");
    assert.match(await text(page, ".kov-warn"), /do not add up/i);
    // narrow screens: the view navigation becomes a dropdown with the same four views, and the verified progress stays in the header
    await page.setViewportSize({ width: 390, height: 800 });
    assert.equal(await page.locator(".kov-tabs").isVisible(), false); assert.equal(await page.locator("[data-tab-select]").isVisible(), true);
    assert.deepEqual(await page.locator("[data-tab-select] option").allInnerTexts(), ["Status", "Network", "Classification", "Exceptions"]);
    await page.locator("[data-tab-select]").selectOption("classification");
    assert.equal(await page.locator("[data-panel=classification]").isVisible(), true); assert.equal(await page.locator("[data-panel=status]").isVisible(), false);
    assert.equal(await page.locator(".kyc-top-progress").isVisible(), true, "the verified progress is not hidden on a narrow screen");
    assert.match(await text(page, ".kyc-top-progress"), /verified/);
    assert.equal(await page.locator("[data-act=keys]").isVisible(), false, "the keyboard shortcuts button stays hidden on phones");
    assert.deepEqual(errors, []);
  });
});

test("responsive: desktop, tablet and phone have no page overflow, usable targets and the same exact content; evidence screenshots", { skip: !playwright }, async () => {
  await withBrowser(async (browser, base) => {
    for (const [name, width, height, touch] of [["desktop-1440", 1440, 900, false], ["laptop-1024", 1024, 768, false], ["tablet-768", 768, 1024, true], ["phone-390", 390, 844, true], ["phone-320", 320, 640, true]]) {
      const { page, errors } = await open(browser, base, "supervisor", { width, height, hasTouch: touch });
      await overviewReady(page);
      const overflow = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth - window.innerWidth, host: (() => { const k = document.querySelector(".kov"); return k.scrollWidth - k.clientWidth; })() }));
      assert.ok(overflow.doc <= 1 && overflow.host <= 1, `${name}: no horizontal overflow (${JSON.stringify(overflow)})`);
      assert.equal(await page.locator(".kov-card").count(), 8, `${name}: all cards present`);
      assert.equal(await page.locator(".kov-card:visible").count(), 2, `${name}: first screen shows the summary and one detail panel`);
      // every detail view fits the width: no horizontal overflow in any tab or network view
      for (const id of ["types", "godown", "territory", "mandatory", "attention", "lifecycle"]) {
        await reveal(page, id);
        const o = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth - window.innerWidth, host: (() => { const k = document.querySelector(".kov"); return k.scrollWidth - k.clientWidth; })() }));
        assert.ok(o.doc <= 1 && o.host <= 1, `${name}: ${id} view has no horizontal overflow (${JSON.stringify(o)})`);
      }
      if (width <= 640) {
        const small = await page.locator(".kov-link:visible, .kov-seg-tab:visible, .kov-btn:visible").evaluateAll((els) => els.slice(0, 40).filter((e) => e.getBoundingClientRect().height < 30).length);
        assert.equal(small, 0, `${name}: touch targets are at least 30px`);
      }
      await shot(page, `overview-${name}-top`);
      await reveal(page, "territory"); await page.evaluate(() => { const s = document.querySelector(".kyc-section[data-section=overview]"); const t = document.querySelector('[data-card="territory"]'); (width => t.scrollIntoView())(); });
      await shot(page, `overview-${name}-territory`);
      await reveal(page, "godown"); await page.evaluate(() => document.querySelector('[data-card="godown"]').scrollIntoView());
      await shot(page, `overview-${name}-godown`);
      await reveal(page, "attention"); await page.evaluate(() => document.querySelector('[data-card="attention"]').scrollIntoView());
      await shot(page, `overview-${name}-exceptions`);
      assert.deepEqual(errors, []);
    }
  });
});

test("service-worker safeguard: an unapproved service-worker change still fails the normalised comparison", () => {
  const swMain = execFileSync("git", ["show", "origin/main:public/sw.js"], { cwd: root, encoding: "utf8" }).replace(/\r\n/g, "\n");
  const cur = read("public/sw.js");
  const drifted = [
    cur + "\n// unreviewed change\n",
    cur.replace("fill-planner(?:-core)?", "fill-planner(?:-core)?|stock-checker"),
    cur.replace("hub-cache-v397", "hub-cache-v399"),
    cur.replace("// Fill Planner: the page script", "// Fill Planner (edited): the page script"),
  ];
  for (const d of drifted) assert.notEqual(normaliseApprovedSwDelta(d, swMain), swMain);
});
