// Debtor KYC workbench model: filter state <-> canonical ei_debtor_register_page arguments, quick filters, summary, row view-model,
// save payload and stale-revision reconciliation. DOM-free and deterministic. The server stays authoritative for every rule.
import { CLASS_DIMENSIONS, withFixedState } from "./ei-debtor-contract.js?kyc=4";
import { PROFILE_FIELDS, normalizeProfile } from "./ei-debtor-fields.js?kyc=1";

export const PAGE_SIZE = 50;
export const GEO_KEYS = Object.freeze(["region_id", "godown_id", "state_id", "district_id", "area_id", "type_id"]);
// Mandatory classification (server selector names) and the optional profile fields the register can filter on.
export const MANDATORY_FIELDS = Object.freeze([
  ["region", "Region", "region_id"], ["godown", "Godown", "godown_id"], ["state", "State / UT", "state_id"],
  ["district", "District", "district_id"], ["area", "Area", "area_id"], ["debtor_type", "Debtor type", "type_id"],
]);
export const OPTIONAL_FIELDS = Object.freeze([
  ["business_name", "Business name"], ["contact_person", "Contact person"], ["phone", "Phone"], ["alternate_phone", "Alternate phone"],
  ["email", "Email"], ["address", "Address"], ["postal_code", "PIN code"], ["gstin", "GSTIN"],
]);
export const FIELD_LABEL = Object.freeze(Object.fromEntries([...MANDATORY_FIELDS, ...OPTIONAL_FIELDS].map(([key, label]) => [key, label])));
export const SORTS = Object.freeze([
  ["name_asc", "Name A–Z"], ["name_desc", "Name Z–A"], ["completeness_asc", "Least complete first"], ["completeness_desc", "Most complete first"],
  ["updated_desc", "Recently updated"], ["updated_asc", "Least recently updated"],
]);
export const sortsFor = () => SORTS; // strictly non-financial: there is no balance sort
export const LIFECYCLES = Object.freeze([["all", "All"], ["ACTIVE", "Active"], ["DRAFT", "Draft"], ["INACTIVE", "Inactive"], ["NO_PROFILE", "No profile"], ["PENDING", "Pending"]]);
export const VERIFICATIONS = Object.freeze([["all", "All"], ["VERIFIED", "Verified"], ["UNVERIFIED", "Unverified"], ["REVIEW", "Review"], ["NONE", "No profile"]]);

// Quick filters are presets of the three server filters; counts come from the server `summary` (global, authorised scope).
export const QUICK_FILTERS = Object.freeze([
  { id: "all", label: "All debtors", set: { lifecycle: "all", verification: "all", completeness: "all" }, count: (s) => n(s.registered) },
  { id: "active_verified", label: "Active verified", set: { lifecycle: "ACTIVE", verification: "VERIFIED", completeness: "complete" }, count: (s) => n(s.active_verified), tone: "ok" },
  { id: "pending", label: "Pending", set: { lifecycle: "PENDING", verification: "all", completeness: "all" }, count: (s) => n(s.pending), tone: "warn" },
  { id: "draft", label: "Drafts", set: { lifecycle: "DRAFT", verification: "all", completeness: "all" }, count: (s) => n(s.draft) },
  { id: "review", label: "Review", set: { lifecycle: "all", verification: "REVIEW", completeness: "all" }, count: (s) => n(s.review) },
    { id: "incomplete", label: "Incomplete classification", set: { lifecycle: "all", verification: "all", completeness: "incomplete" }, count: (s) => n(s.incomplete_classification), tone: "warn" },
  { id: "no_profile", label: "Missing profile", set: { lifecycle: "NO_PROFILE", verification: "all", completeness: "all" }, count: (s) => n(s.no_profile), tone: "warn" },
]);
const n = (value) => Number(value) || 0;

export function defaultState() {
  return {
    search: "", sort: "name_asc", lifecycle: "all", verification: "all", completeness: "all", partition: "all",
    geo: Object.fromEntries(GEO_KEYS.map((key) => [key, null])), missing: [], missingMode: "any",
  };
}

// The chip that describes the current lifecycle/verification/completeness (null for a custom combination).
export function activeQuick(state) {
  return QUICK_FILTERS.find((q) => q.set.lifecycle === state.lifecycle && q.set.verification === state.verification && q.set.completeness === state.completeness)?.id ?? null;
}
export const applyQuick = (state, id) => ({ ...state, ...(QUICK_FILTERS.find((q) => q.id === id)?.set || QUICK_FILTERS[0].set) });
// Everything the advanced drawer owns (the chips and the sort are shown elsewhere).
export function advancedCount(state) {
  return GEO_KEYS.filter((key) => state.geo[key]).length + state.missing.length + (state.partition !== "all" ? 1 : 0);
}
export const hasFilters = (state) => !!state.search || advancedCount(state) > 0 || activeQuick(state) !== "all";

// State -> the non-financial ei_debtor_kyc_register_page call (same 16 named arguments; no Finance input). Unset values are omitted so the server defaults apply.
export function registerArgs(state, { limit = PAGE_SIZE, offset = 0 } = {}) {
  const args = { p_search: state.search.trim(), p_limit: limit, p_offset: offset, p_sort: SORTS.some(([k]) => k === state.sort) ? state.sort : "name_asc" };
  for (const key of GEO_KEYS) if (state.geo[key]) args[`p_${key}`] = Number(state.geo[key]);
  if (state.partition !== "all") args.p_partition = state.partition;
  if (state.lifecycle !== "all") args.p_lifecycle = state.lifecycle;
  if (state.verification !== "all") args.p_verification = state.verification;
  if (state.completeness !== "all") args.p_completeness = state.completeness;
  if (state.missing.length) { args.p_missing_fields = [...state.missing]; args.p_missing_mode = state.missingMode === "all" ? "all" : "any"; }
  return args;
}

// The export call: the same filters, never pagination. `entire` ignores the current view and exports the whole register.
export function exportArgs(state, { entire = false } = {}) {
  if (entire) return {};
  const { p_limit, p_offset, ...rest } = registerArgs(state); void p_limit; void p_offset;
  return rest;
}

// A geography select can hold "Unassigned": the server's missing-field selector for that dimension. Selecting a value clears it.
export function setGeo(state, key, value) {
  const selector = MANDATORY_FIELDS.find(([, , field]) => field === key)?.[0];
  const geo = { ...state.geo };
  let missing = state.missing.filter((m) => m !== selector);
  if (value === "unassigned") { geo[key] = null; if (selector) missing = [...missing, selector]; }
  else geo[key] = value ? Number(value) : null;
  const clear = { region_id: ["godown_id", "state_id", "district_id", "area_id"], godown_id: ["district_id", "area_id"], state_id: ["district_id", "area_id"], district_id: ["area_id"] };
  for (const child of clear[key] || []) geo[child] = null;
  return { ...state, geo, missing };
}
export function toggleMissing(state, selector, on) {
  const rest = state.missing.filter((m) => m !== selector);
  return { ...state, missing: on ? [...rest, selector] : rest };
}
export const geoValue = (state, key) => {
  const selector = MANDATORY_FIELDS.find(([, , field]) => field === key)?.[0];
  return state.geo[key] ? String(state.geo[key]) : state.missing.includes(selector) ? "unassigned" : "";
};

// Options for a cascading geography filter. Parents narrow children; with a parent missing or unset the full active list is offered,
// because partially classified and draft debtors carry any subset of these values.
export function geoOptions(lookups, key, state) {
  const g = state.geo;
  const active = (rows) => (rows || []).filter((row) => row.is_active !== false);
  switch (key) {
    case "region_id": return active(lookups?.regions).map((r) => [r.id, r.name]);
    case "godown_id": return active(lookups?.godowns).filter((r) => !g.region_id || String(r.region_id) === String(g.region_id)).map((r) => [r.id, r.name]);
    case "state_id": return active(lookups?.states).filter((r) => !g.region_id || String(r.region_id) === String(g.region_id)).map((r) => [r.id, r.state_name]);
    case "district_id": {
      const covered = g.godown_id ? new Set((lookups?.coverage || []).filter((c) => c.is_active && String(c.godown_id) === String(g.godown_id)).map((c) => String(c.district_id))) : null;
      return active(lookups?.districts).filter((r) => (!g.state_id || String(r.state_id) === String(g.state_id)) && (!g.region_id || String(r.region_id) === String(g.region_id)) && (!covered || covered.has(String(r.id)))).map((r) => [r.id, r.district_name]);
    }
    case "area_id": return active(lookups?.areas).filter((r) => !g.district_id || String(r.district_id) === String(g.district_id)).map((r) => [r.id, r.area_name]);
    default: return active(lookups?.types).map((r) => [r.id, r.name]);
  }
}

// ---- persistence (one browser session; never contains debtor data) ---------------------------------------------------------
export const STORAGE_KEY = "sasv.debtor-kyc.workbench.v1";
export function serializeView(state, selectedId, loaded) { return JSON.stringify({ state, selectedId: selectedId ?? null, loaded: loaded || 0 }); }
export function parseView(text) {
  try {
    const raw = JSON.parse(text);
    const base = defaultState();
    const s = raw?.state || {};
    const pick = (value, allowed, fallback) => allowed.includes(value) ? value : fallback;
    const state = {
      ...base, search: typeof s.search === "string" ? s.search.slice(0, 120) : "",
      sort: pick(s.sort, SORTS.map(([k]) => k), base.sort), lifecycle: pick(s.lifecycle, LIFECYCLES.map(([k]) => k), "all"),
      verification: pick(s.verification, VERIFICATIONS.map(([k]) => k), "all"), completeness: pick(s.completeness, ["all", "complete", "incomplete"], "all"),
      partition: pick(s.partition, ["all", "classified", "unclassified"], "all"), missingMode: s.missingMode === "all" ? "all" : "any",
      missing: Array.isArray(s.missing) ? s.missing.filter((m) => m in FIELD_LABEL) : [],
      geo: Object.fromEntries(GEO_KEYS.map((key) => [key, Number.isInteger(Number(s.geo?.[key])) && Number(s.geo?.[key]) > 0 ? Number(s.geo[key]) : null])),
    };
    return { state, selectedId: Number.isInteger(raw?.selectedId) ? raw.selectedId : null, loaded: Math.min(Math.max(0, Number(raw?.loaded) || 0), 500) };
  } catch { return { state: defaultState(), selectedId: null, loaded: 0 }; }
}

// ---- summary ---------------------------------------------------------------------------------------------------------------
export function summaryModel(summary, rights) {
  const s = summary || {};
  const registered = n(s.registered);
  const verified = n(s.active_verified);
  return {
    registered, verified, pct: registered ? Math.round((verified / registered) * 1000) / 10 : 0,
    chips: QUICK_FILTERS.map((q) => ({ id: q.id, label: q.label, tone: q.tone || "", count: summary ? q.count(s, rights || {}) : null })),
    attention: n(s.invalid_active),
  };
}
export const fmtInt = (value) => new Intl.NumberFormat("en-IN").format(Number(value) || 0);

// ---- rows ------------------------------------------------------------------------------------------------------------------
export function rowModel(row) {
  const lifecycle = row.lifecycle_status || "NO_PROFILE";
  const mandatoryMissing = row.missing_mandatory || [];
  let label, tone;
  if (lifecycle === "NO_PROFILE") { label = "No profile"; tone = "warn"; }
  else if (lifecycle === "ACTIVE") { label = row.classification_valid ? "Active" : "Active · invalid"; tone = row.classification_valid ? "ok" : "danger"; }
  else if (lifecycle === "INACTIVE") { label = "Inactive"; tone = "neutral"; }
  else { label = "Draft"; tone = "warn"; }
  const verification = row.verification_status || "NONE";
  return {
    id: row.debtor_id ?? null, openable: row.debtor_id != null, name: row.display_name || row.canonical_name || row.ledger_name || "—",
    ledger: row.ledger_name && row.display_name && row.display_name !== row.ledger_name ? row.ledger_name : "",
    label, tone, lifecycle, verification, verified: verification === "VERIFIED", review: verification === "REVIEW",
    valid: !!row.classification_valid, pct: Number(row.classification_completion_pct) || 0,
    mandatoryMissing, optionalMissing: row.missing_optional || [], mandatoryCount: Number(row.missing_mandatory_count ?? mandatoryMissing.length) || 0,
    optionalCount: Number(row.missing_optional_count ?? (row.missing_optional || []).length) || 0,
    updatedAt: row.updated_at || null,
    // VERIFIED and REVIEW (an open amendment) records are protected: ordinary Marketing cannot change them.
    locked: verification === "VERIFIED", // the register row cannot tell a plain REVIEW draft from an open amendment; the profile decides at action time
  };
}
export const verificationLabel = (v) => ({ VERIFIED: "Verified", UNVERIFIED: "Unverified", REVIEW: "Review", NONE: "No profile" })[v] || "—";
// Register geography reads Region · State · Area (region by its short code; the full names stay in the profile and the filters).
const lookupName = (lookups, list, id, name) => (id != null ? (lookups?.[list] || []).find((r) => String(r.id) === String(id))?.[name] : null);
export const geoLine = (row, lookups) => {
  const region = (lookups?.regions || []).find((r) => String(r.id) === String(row.region_id));
  const parts = [region?.code || region?.name, row.state_name || lookupName(lookups, "states", row.state_id, "state_name"), lookupName(lookups, "areas", row.area_id, "area_name")].filter(Boolean);
  return parts.join(" · ");
};
export const geoTitle = (row, lookups) => [lookupName(lookups, "regions", row.region_id, "name"), row.state_name || lookupName(lookups, "states", row.state_id, "state_name"), lookupName(lookups, "districts", row.district_id, "district_name"), lookupName(lookups, "areas", row.area_id, "area_name")].filter(Boolean).join(" · ");
export const typeName = (row, lookups) => lookupName(lookups, "types", row.type_id, "name") || "";

// ---- profile form ----------------------------------------------------------------------------------------------------------
export const FORM_FIELDS = Object.freeze([...PROFILE_FIELDS]);
export function formFromProfile(data) {
  const p = data?.profile || {};
  const values = Object.fromEntries(FORM_FIELDS.map((key) => [key, p[key] ?? ""]));
  values.verification_status = p.verification_status || "UNVERIFIED";
  return values;
}
export function classFromProfile(data, lookups) { return withFixedState(lookups, { ...(data?.classification || {}) }); }
const classKeyList = CLASS_DIMENSIONS.map(([key]) => key);
const numberOrNull = (value) => value === "" || value == null ? null : Number(value);
export const classChanged = (initial, values) => classKeyList.some((key) => numberOrNull(initial?.[key]) !== numberOrNull(values?.[key]));

// The six mandatory classification selectors still empty (State is derived for IK by withFixedState before this is called).
export function missingMandatory(values) {
  return MANDATORY_FIELDS.filter(([, , key]) => !values[key]).map(([selector, label]) => ({ selector, label }));
}

// Build the canonical save call. p_class replaces the whole classification (sent only when it changed; State omitted when empty, as the
// server derives it). p_profile is a partial merge keyed by presence: an untouched field is omitted (the server keeps it), a changed
// value is sent normalised, and a stored value the person intentionally emptied is sent as JSON null (the server stores a genuine NULL).
// Nothing is ever filled in for the person, and a field that was empty and stays empty is never sent.
export function buildSave({ data, values, initialValues, classValues, initialClass, action, reason, stateNames = [] }) {
  const { profile: normal, errors } = normalizeProfile(values, { stateNames });
  const { profile: baseline } = normalizeProfile(initialValues, { stateNames });
  const p_profile = {};
  const cleared = [];
  for (const key of FORM_FIELDS) {
    if (normal[key] === baseline[key]) continue;
    if (normal[key] === null) { if (baseline[key] !== null) { cleared.push(key); p_profile[key] = null; } continue; }
    p_profile[key] = normal[key];
  }
  let p_class = null;
  if (classChanged(initialClass, classValues)) {
    p_class = Object.fromEntries(classKeyList.map((key) => [key, numberOrNull(classValues[key])]).filter(([key, value]) => key !== "state_id" || value !== null));
  }
  const changed = !!p_class || Object.keys(p_profile).length > 0;
  return {
    errors, cleared, changed, normalized: normal,
    args: { p_id: data.identity?.id ?? data.debtor_id, p_revision: Number(data.revision) || 0, p_class, p_profile: Object.keys(p_profile).length ? p_profile : null, p_action: action, p_reason: String(reason || "").trim() },
  };
}

// Stale revision: which of the person's edits touch fields that someone else changed since the form was loaded.
export function reconcile({ initialValues, values, initialClass, classValues, latest, lookups }) {
  const theirs = formFromProfile(latest);
  const theirClass = classFromProfile(latest, lookups);
  const conflicts = [];
  for (const key of [...FORM_FIELDS, "verification_status"]) {
    const mine = values[key] !== initialValues[key];
    const other = theirs[key] !== initialValues[key];
    if (mine && other && values[key] !== theirs[key]) conflicts.push(key);
  }
  for (const key of classKeyList) {
    const mine = numberOrNull(classValues[key]) !== numberOrNull(initialClass[key]);
    const other = numberOrNull(theirClass[key]) !== numberOrNull(initialClass[key]);
    if (mine && other && numberOrNull(classValues[key]) !== numberOrNull(theirClass[key])) conflicts.push(key);
  }
  const theirChanges = [...FORM_FIELDS, "verification_status"].filter((key) => theirs[key] !== initialValues[key]).length
    + classKeyList.filter((key) => numberOrNull(theirClass[key]) !== numberOrNull(initialClass[key])).length;
  return { conflicts, theirChanges, theirs, theirClass, revision: Number(latest?.revision) || 0, status: latest?.status };
}

// Lifecycle status only (Active / Draft / Inactive). Verification, classification validity and amendment state are separate facts.
export function statusLine(data) {
  const status = data?.status || "DRAFT";
  if (!data?.profile) return { label: "No profile yet", tone: "warn" };
  if (status === "ACTIVE") return { label: "Active", tone: "ok" };
  return { label: status === "INACTIVE" ? "Inactive" : "Draft", tone: status === "INACTIVE" ? "neutral" : "warn" };
}

// Verified-profile protection. VERIFIED is locked; REVIEW with amendment_open is an open amendment (locked to ordinary users).
// Only a user with the amendment right can reopen (REOPEN) and then edit; re-verification is a separate lifecycle operation.
export function protection(data, rights) {
  const p = data?.profile;
  const verified = p?.verification_status === "VERIFIED";
  const amending = !!p?.amendment_open && !verified;
  const review = p?.verification_status === "REVIEW";
  const protectedRecord = verified || amending;
  const canAmend = !!rights?.edit && !!rights?.amendment?.edit;
  return {
    protectedRecord, verified, amending, review, canAmend,
    editable: !!rights?.edit && (!protectedRecord || (canAmend && amending)),
    canReopen: canAmend && verified,
    canVerify: !!rights?.edit && !!rights?.lifecycle && !!p && !verified && p.verification_status !== undefined,
  };
}

// Next / previous openable debtor in the loaded register order.
export function neighbour(rows, id, step) {
  const index = rows.findIndex((row) => row.debtor_id === id);
  for (let i = index + step; i >= 0 && i < rows.length; i += step) if (rows[i].debtor_id != null) return rows[i].debtor_id;
  return null;
}
