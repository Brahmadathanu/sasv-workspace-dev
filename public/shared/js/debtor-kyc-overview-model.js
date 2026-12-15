// Debtor KYC Overview model: ei_debtor_kyc_overview() (contract_version 1) -> view model, plus the exact register drill-down mapping.
// DOM-free and deterministic. Strictly non-financial: the response is aggregate KYC counts only. No figure is hardcoded here; every number
// shown comes from the response. The server owns every definition (see OVERVIEW_SERVER_DELIVERY_AND_CLIENT_HANDOVER_20261214.md).
import { defaultState, MANDATORY_FIELDS, OPTIONAL_FIELDS } from "./debtor-kyc-model.js?v=20261215-kyc11";

export const OVERVIEW_RPC = "ei_debtor_kyc_overview";
export const CONTRACT_VERSION = 1;
export const DIMENSIONS = Object.freeze([
  // [group key, label, register geo key, register missing selector, parent group]
  ["region", "Region", "region_id", "region", null], ["state", "State", "state_id", "state", "region"], ["district", "District", "district_id", "district", "state"],
  ["area", "Area", "area_id", "area", "district"], ["godown", "Godown", "godown_id", "godown", "region"], ["debtor_type", "Debtor type", "type_id", "debtor_type", null],
]);
export const TERRITORY_LEVELS = Object.freeze(["region", "state", "district", "area"]);
const DIM = Object.freeze(Object.fromEntries(DIMENSIONS.map(([key, label, geo, missing, parent]) => [key, { key, label, geo, missing, parent }])));
export const dimension = (key) => DIM[key];

const SUMMARY_KEYS = ["registered", "active", "draft", "inactive", "no_profile", "profiles", "verified", "unverified", "review", "active_verified", "pending", "classification_valid",
  "classification_incomplete", "all_fields_populated", "mandatory_missing", "invalid_populated", "invalid_active", "active_not_verified", "open_amendments", "unassigned_type",
  "unassigned_geography", "active_agencies", "active_star_agencies", "active_agency_network"];
const GROUP_KEYS = ["region", "godown", "state", "district", "area", "debtor_type"];
const MANDATORY_ORDER = MANDATORY_FIELDS.map(([key]) => key);
const OPTIONAL_ORDER = OPTIONAL_FIELDS.map(([key]) => key);
const isObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
// A required count is a finite, non-negative integer (a JSON number or its exact decimal text). Anything else is malformed, never a zero.
const COUNT = Symbol("malformed");
const strictCount = (value) => {
  const v = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value) ? Number(value) : NaN;
  return Number.isSafeInteger(v) && v >= 0 ? v : COUNT;
};
// Display-side helper for values that are already validated (or purely presentational); never used to read the response.
const num = (value) => { const v = Number(value); return Number.isFinite(v) ? v : 0; };

export const fmtInt = (value) => new Intl.NumberFormat("en-IN").format(num(value));
// A percentage of a denominator. A zero (or missing) denominator is "no data", never an invented 0% or 100%.
export const ratio = (part, whole) => (num(whole) > 0 ? (num(part) / num(whole)) * 100 : null);
export const fmtPct = (value) => (value == null ? "—" : `${value.toFixed(1)}%`);
export const pctOf = (part, whole) => fmtPct(ratio(part, whole));

// as_of is the retrieval time of this statement snapshot (not a reporting date). Shown in Indian time like the rest of the workspace.
export function fmtAsOf(iso) {
  const d = new Date(iso);
  if (Number.isNaN(+d)) return "";
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(d) + " IST";
}

const GROUP_COUNTS = [["registered", "registered"], ["active", "active"], ["activeVerified", "active_verified"], ["pending", "pending"], ["activeAgencies", "active_agencies"],
  ["activeStarAgencies", "active_star_agencies"], ["activeAgencyNetwork", "active_agency_network"], ["districts", "represented_districts"], ["areas", "represented_areas"]];
// -> { ok: true, model } | { ok: false, reason, detail }. A malformed, incomplete or foreign-version payload is refused rather than rendered:
// a missing, null, non-numeric, negative or non-integral required count is never read as a real zero. Valid zeros and nullable metadata
// (id, code, parent_id, master_active) are preserved.
export function normalizeOverview(data) {
  const bad = (reason, detail = "") => ({ ok: false, reason, detail });
  if (!isObject(data)) return bad("empty");
  if (Number(data.contract_version) !== CONTRACT_VERSION) return bad("version");
  if (!isObject(data.summary) || !isObject(data.groups) || !Array.isArray(data.mandatory) || !Array.isArray(data.optional)) return bad("shape");
  const summary = {};
  for (const key of SUMMARY_KEYS) { const v = strictCount(data.summary[key]); if (v === COUNT) return bad("malformed", `summary.${key}`); summary[key] = v; }
  const groups = {};
  for (const key of GROUP_KEYS) {
    const list = data.groups[key];
    if (!Array.isArray(list)) return bad("shape", `groups.${key}`);
    groups[key] = [];
    for (const [index, g] of list.entries()) {
      if (!isObject(g)) return bad("malformed", `groups.${key}[${index}]`);
      if (g.id != null && !(Number.isSafeInteger(Number(g.id)) && typeof g.id !== "boolean" && g.id !== "")) return bad("malformed", `groups.${key}[${index}].id`);
      if (g.parent_id != null && !Number.isSafeInteger(Number(g.parent_id))) return bad("malformed", `groups.${key}[${index}].parent_id`);
      if (g.master_active != null && typeof g.master_active !== "boolean") return bad("malformed", `groups.${key}[${index}].master_active`);
      const row = {
        id: g.id == null ? null : Number(g.id), name: g.name == null || g.name === "" ? (g.id == null ? "Unassigned" : "Unnamed") : String(g.name), code: g.code == null ? null : String(g.code),
        parentId: g.parent_id == null ? null : Number(g.parent_id), masterActive: g.master_active == null ? null : g.master_active,
      };
      for (const [prop, field] of GROUP_COUNTS) { const v = strictCount(g[field]); if (v === COUNT) return bad("malformed", `groups.${key}[${index}].${field}`); row[prop] = v; }
      row.unassigned = row.id == null; row.unresolved = row.id != null && row.masterActive == null;
      groups[key].push(row);
    }
  }
  const cover = (list, order, label) => {
    const out = [];
    for (const field of order) {
      const c = list.find((item) => isObject(item) && item.field === field);
      if (!c) return bad("shape", `${label}.${field}`);
      const [denominator, recorded, missing, registerMissing] = ["denominator", "recorded", "missing", "register_missing"].map((k) => strictCount(c[k]));
      if ([denominator, recorded, missing, registerMissing].includes(COUNT)) return bad("malformed", `${label}.${field}`);
      if (recorded + missing !== denominator) return bad("malformed", `${label}.${field} (recorded + missing differs from the denominator)`);
      out.push({ field, denominator, recorded, missing, registerMissing });
    }
    return { ok: true, list: out };
  };
  const mandatory = cover(data.mandatory, MANDATORY_ORDER, "mandatory"); if (!mandatory.ok) return mandatory;
  const optional = cover(data.optional, OPTIONAL_ORDER, "optional"); if (!optional.ok) return optional;
  return { ok: true, model: { asOf: typeof data.as_of === "string" ? data.as_of : "", summary, groups, mandatory: mandatory.list, optional: optional.list } };
}

// ---- derived views ---------------------------------------------------------------------------------------------------------
export const isEmpty = (model) => model.summary.registered === 0;

// Agency and Star Agency rows come from the returned type rows by canonical code; no master id is ever assumed.
export function agencyTypes(model) {
  const find = (code) => model.groups.debtor_type.find((g) => g.id != null && g.code === code) || null;
  return { agency: find("AGENCY"), star: find("STAR_AGENCY") };
}

// Rows of one dimension for display: busiest first, the unassigned bucket last, unused masters separated (never dropped).
export function groupRows(model, key, { name = "" } = {}) {
  const all = model.groups[key] || [];
  const parents = new Map((model.groups[DIM[key].parent] || []).map((g) => [g.id, g.name]));
  const byName = (a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" });
  const sorted = [...all].sort((a, b) => (a.unassigned - b.unassigned) || b.registered - a.registered || byName(a, b));
  const term = name.trim().toLowerCase();
  const matches = term ? sorted.filter((g) => g.name.toLowerCase().includes(term) || (g.code || "").toLowerCase().includes(term)) : sorted;
  const used = matches.filter((g) => g.registered > 0), unused = matches.filter((g) => g.registered === 0);
  const labelled = (g) => ({ ...g, parentName: g.parentId != null ? parents.get(g.parentId) || "" : "" });
  return {
    used: used.map(labelled), unused: unused.map(labelled), total: all.length, maxRegistered: Math.max(0, ...all.map((g) => g.registered)),
    // Group counts are independent single-dimension partitions: each column sums to the summary figure (checked, never assumed).
    sums: sums(all),
  };
}
const sum = (list, key) => list.reduce((total, g) => total + g[key], 0);
// Totals are always calculated from the grouped rows themselves; the summary is only ever the thing they are compared against.
const sums = (all) => ({ registered: sum(all, "registered"), active: sum(all, "active"), activeVerified: sum(all, "activeVerified"), pending: sum(all, "pending"),
  activeAgencies: sum(all, "activeAgencies"), activeStarAgencies: sum(all, "activeStarAgencies"), activeAgencyNetwork: sum(all, "activeAgencyNetwork") });
const RECONCILED = [["registered", "Registered", "registered"], ["active", "Active", "active"], ["activeVerified", "Active verified", "active_verified"], ["pending", "Pending", "pending"],
  ["activeAgencies", "Agency", "active_agencies"], ["activeStarAgencies", "Star Agency", "active_star_agencies"], ["activeAgencyNetwork", "Agency network", "active_agency_network"]];
// Every additive column against its summary figure. `diffs` names each column whose grouped rows do not add up to the summary.
export function reconciliation(model, key) {
  const rows = sums(model.groups[key] || []);
  const diffs = RECONCILED.filter(([prop, , field]) => rows[prop] !== model.summary[field]).map(([prop, label, field]) => ({ prop, label, rows: rows[prop], summary: model.summary[field] }));
  return { ok: diffs.length === 0, diffs, rows };
}
export const reconciles = (model, key) => reconciliation(model, key).ok;

// Lifecycle (mutually exclusive, sums to registered) and verification (sums to profiles; identities without a profile are separate).
export function lifecycleParts(model) {
  const s = model.summary;
  return [["active", "Active", s.active, "ok"], ["draft", "Draft", s.draft, "warn"], ["inactive", "Inactive", s.inactive, "neutral"], ["no_profile", "No profile", s.no_profile, "danger"]];
}
export function verificationParts(model) {
  const s = model.summary;
  return [["verified", "Verified", s.verified, "ok"], ["unverified", "Unverified", s.unverified, "warn"], ["review", "Review", s.review, "info"], ["no_profile", "No profile", s.no_profile, "danger"]];
}

// Executive Summary: sentences composed only from returned counts (denominators spelled out). Nothing is invented for an empty register.
export function insights(model) {
  const s = model.summary;
  if (isEmpty(model)) return [];
  const out = [];
  out.push({ tone: "ok", text: `${fmtInt(s.active_verified)} of ${fmtInt(s.registered)} registered debtors (${pctOf(s.active_verified, s.registered)}) are active, verified and validly classified.` });
  if (s.pending) out.push({ tone: "warn", text: `${fmtInt(s.pending)} debtors (${pctOf(s.pending, s.registered)}) are pending KYC: not inactive, and not yet active and verified.` });
  if (s.classification_incomplete) out.push({ tone: "warn", text: `${fmtInt(s.classification_incomplete)} debtors do not have a valid mandatory classification.` });
  if (s.invalid_active) out.push({ tone: "danger", text: `${fmtInt(s.invalid_active)} active debtors have an invalid classification.` });
  if (s.active_agency_network) out.push({ tone: "info", text: `Active agency network: ${fmtInt(s.active_agency_network)} (${fmtInt(s.active_agencies)} Agency + ${fmtInt(s.active_star_agencies)} Star Agency).` });
  return out;
}

// Headline indicators. `of` names the denominator so a percentage is never ambiguous.
export function headline(model) {
  const s = model.summary;
  const item = (id, label, value, denominator, denominatorLabel, tone = "") => ({ id, label, value, pct: denominator == null ? null : ratio(value, denominator), of: denominatorLabel || "", tone });
  return [
    item("registered", "Registered", s.registered, null, "canonical identities, all lifecycles"),
    item("active", "Active", s.active, s.registered, "of registered", "ok"),
    item("active_verified", "Active verified", s.active_verified, s.registered, "of registered", "ok"),
    item("pending", "Pending", s.pending, s.registered, "of registered", s.pending ? "warn" : ""),
    item("verified", "Verified profiles", s.verified, s.profiles, "of profiles"),
    item("classification_valid", "Valid classification", s.classification_valid, s.registered, "of registered"),
  ];
}

// Attention checks. `metric` is a register drill-down id (exact) or null (informational only: the register cannot express it exactly).
// Overlapping counts are never combined into a unique total.
export const ATTENTION = Object.freeze([
  ["invalid_active", "Active with invalid classification", "danger", "invalid_active", "Raw ACTIVE status but the classification is no longer valid."],
  ["pending", "Pending KYC", "warn", "pending", "Not inactive, and not yet active and verified."],
  ["classification_incomplete", "Classification incomplete or invalid", "warn", "classification_incomplete", "Fails canonical classification validity (not just unfilled fields)."],
  ["draft", "Drafts", "warn", "draft", "Profiles still in draft."],
  ["no_profile", "Without a profile", "warn", "no_profile", "Registered identities with no KYC profile yet."],
  ["unverified", "Unverified profiles", "warn", "unverified", "Profiles not yet verified."],
  ["review", "Under review", "info", "review", "Verification status REVIEW. This is not an amendment count."],
  ["unassigned_type", "Debtor type not assigned", "warn", "unassigned_type", "No debtor type recorded."],
  ["unassigned_geography", "Geography not fully assigned", "warn", "unassigned_geography", "Any of region, godown, state, district or area is missing."],
  ["active_not_verified", "Active but not verified", "warn", null, "Spans several verification states, so the register has no single exact filter. See Unverified and Review."],
  ["open_amendments", "Open amendments", "info", null, "Profiles with an open amendment. The register cannot filter on this."],
  ["invalid_populated", "Mandatory value filled but invalid", "warn", null, "A value is recorded but fails validity. The register has no exact filter for this."],
]);
export function attention(model) {
  const items = ATTENTION.map(([id, label, tone, metric, hint]) => ({ id, label, tone, metric, hint, count: model.summary[id] ?? 0 }));
  return { open: items.filter((i) => i.count > 0), clear: items.filter((i) => i.count === 0) };
}

// ---- exact register drill-down ---------------------------------------------------------------------------------------------
// Every drill-down starts from defaultState() (no hidden accumulated filters); only the sort the person chose is kept.
const LIFE = {
  registered: {}, active: { lifecycle: "ACTIVE" }, active_verified: { lifecycle: "ACTIVE", verification: "VERIFIED", completeness: "complete" }, pending: { lifecycle: "PENDING" },
  draft: { lifecycle: "DRAFT" }, inactive: { lifecycle: "INACTIVE" }, no_profile: { lifecycle: "NO_PROFILE" }, verified: { verification: "VERIFIED" }, unverified: { verification: "UNVERIFIED" },
  review: { verification: "REVIEW" }, classification_valid: { completeness: "complete" }, classification_incomplete: { completeness: "incomplete" },
  invalid_active: { lifecycle: "ACTIVE", completeness: "incomplete" }, active_agencies: { lifecycle: "ACTIVE" }, active_star_agencies: { lifecycle: "ACTIVE" },
};
const MISSING = {
  mandatory_missing: MANDATORY_ORDER, unassigned_type: ["debtor_type"], unassigned_geography: ["region", "godown", "state", "district", "area"],
};
export const DRILL_METRICS = Object.freeze([...new Set([...Object.keys(LIFE), ...Object.keys(MISSING)])]);

// drill: { metric, dimension?, id? (group row id; null id = the unassigned bucket), field? (one coverage selector), typeId? (agency subtype) }
// -> a full register state, or null when the register cannot express it exactly (callers then keep the figure informational).
export function drillState(drill, sort = "name_asc") {
  const base = { ...defaultState(), sort };
  const geo = { ...base.geo };
  let missing = [], missingMode = "any";
  let patch = {};
  if (drill.field) {
    if (![...MANDATORY_ORDER, ...OPTIONAL_ORDER].includes(drill.field)) return null;
    missing = [drill.field];
  } else {
    if (drill.metric in LIFE) patch = LIFE[drill.metric]; else if (drill.metric in MISSING) missing = [...MISSING[drill.metric]]; else return null;
  }
  if (drill.dimension) {
    const d = DIM[drill.dimension];
    if (!d) return null;
    if (drill.id == null) { if (missing.length) return null; missing = [d.missing]; } // unassigned bucket = the dimension's missing selector (never combined with another missing set)
    else geo[d.geo] = Number(drill.id); // one geography key set directly: never through the cascading setGeo(), so no parent restriction is added silently
  }
  if (drill.typeId != null) { if (geo.type_id != null) return null; geo.type_id = Number(drill.typeId); }
  return { ...base, ...patch, geo, missing, missingMode };
}
// Does this register state describe the same filter? (used by tests to prove parity with the register's own arguments)
export const drillKey = (state) => JSON.stringify([state.lifecycle, state.verification, state.completeness, Object.entries(state.geo).filter(([, v]) => v != null), [...state.missing].sort(), state.missingMode]);
