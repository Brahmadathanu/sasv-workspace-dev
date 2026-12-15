// Synthetic Debtor KYC workbench contract (browser-side). Mimics the DEPLOYED non-financial ei_debtor_kyc_register_page (and the legacy EI
// ei_debtor_register_page), ei_debtor_profile, ei_debtor_save (incl. REOPEN and verified-profile protection), ei_debtor_create,
// ei_debtor_commercial_lookup, ei_debtor_kyc_export, the Tally master queue and ei_capabilities. No connection, no production records or credentials.
// Choose the account with ?caps=<preset>: marketing | supervisor | viewonly | finance | ei-full | none | error.
export function kycWorkbenchFixture() {
  const mis = window.__mis;
  mis.handlers ??= {};
  const ok = (data) => ({ data, error: null });
  const fail = (code, message = "") => ({ data: null, error: { code, message } });
  const caps = new URLSearchParams(window.location.search).get("caps") || "marketing";
  const P = {
    marketing: { view: 1, edit: 1, lifecycle: 0, balance: 0 }, supervisor: { view: 1, edit: 1, lifecycle: 1, balance: 0 }, viewonly: { view: 1, edit: 0, lifecycle: 0, balance: 0 },
    finance: { view: 1, edit: 1, lifecycle: 1, balance: 1 }, "ei-full": { view: 1, edit: 1, lifecycle: 1, balance: 1, ei: 1 }, none: { view: 0, edit: 0, lifecycle: 0, balance: 0 },
    // Specialist rights are 0 (none), 1 (view) or 2 (edit). A standalone user holds them with module:debtor-kyc and never with EI entry.
    admin: { view: 1, edit: 1, lifecycle: 1, balance: 0, master: 2, commercial: 2, identity: 2, audit: 1, amendment: 2, kyc_export: 1 },
    mastersview: { view: 1, edit: 1, lifecycle: 0, balance: 0, master: 1, audit: 1 }, specialist: { view: 1, edit: 1, lifecycle: 0, balance: 0, commercial: 2 },
    // amendment / kyc_export: 0 none, 1 view (export needs view), 2 edit.
    amender: { view: 1, edit: 1, lifecycle: 0, amendment: 2 }, supervisor2: { view: 1, edit: 1, lifecycle: 1, amendment: 0 }, exporter: { view: 1, edit: 0, kyc_export: 1 },
    creator: { view: 1, edit: 1, identity: 2 }, identityview: { view: 1, edit: 1, identity: 1 }, commercialonly: { view: 0, edit: 0, commercial: 2 },
    "finance-kyc": { view: 1, edit: 1, lifecycle: 1, balance: 1, ei: 1, finance: 1, identity: 2, amendment: 2, kyc_export: 1, commercial: 2 },
    "ei-tools": { view: 1, edit: 1, lifecycle: 1, balance: 1, ei: 1, master: 2, commercial: 2, identity: 2, audit: 1 },
  };
  const grant = () => ({ ...(P[caps] || P.none), ...(window.__kycGrant || {}) });
  const flag = (view, edit) => ({ view: !!view, edit: !!edit });
  const sp = (level) => flag(level >= 1, level >= 2);
  const lenses = (on, fin) => Object.fromEntries(["overview", "materials", "finished_goods", "production", "sales", "finance", "alerts"].map((k) => [k, flag(k === "finance" ? fin ?? on : on, false)]));
  mis.handlers.ei_capabilities = () => {
    if (caps === "error") return fail("XX000");
    const g = grant();
    return ok({ entry: flag(g.ei, g.ei), scope: "all", lenses: lenses(g.ei, g.finance ?? g.ei), allowed_source_sections: g.finance ? ["finance"] : [],
      specialized: { kyc: flag(g.view, g.edit), commercial: sp(g.commercial), lifecycle: flag(g.lifecycle, g.lifecycle), master: sp(g.master), identity: sp(g.identity), audit: sp(g.audit), export: flag(0, 0), amendment: sp(g.amendment), kyc_export: flag(g.kyc_export, 0) },
      controls: { finance_export: false, debtor_lifecycle: !!g.lifecycle && !!g.edit, debtor_balance: !!g.balance }, alert_handling_supported: false });
  };

  const lookups = {
    regions: [{ id: 1, code: "IK", name: "Inside Kerala" }, { id: 2, code: "OK", name: "Outside Kerala" }],
    godowns: [{ id: 1, name: "Kochi godown", region_id: 1 }, { id: 3, name: "Kozhikode godown", region_id: 1 }, { id: 2, name: "Coimbatore godown", region_id: 2 }],
    states: [{ id: 1, region_id: 1, state_name: "Kerala", is_active: true }, { id: 2, region_id: 2, state_name: "Tamil Nadu", is_active: true }, { id: 3, region_id: 2, state_name: "Karnataka", is_active: true }],
    districts: [], coverage: [], areas: [], types: [
      { id: 1, code: "DEALER", name: "Dealer", is_active: true }, { id: 2, code: "RETAIL", name: "Retail pharmacy", is_active: true },
      { id: 3, code: "HOSP", name: "Hospital", is_active: true }, { id: 4, code: "INST", name: "Institution", is_active: true },
      { id: 5, code: "AGENCY", name: "Agency", is_active: true }, { id: 6, code: "STAR_AGENCY", name: "Star Agency", is_active: true }, { id: 7, code: "STALL", name: "Stall", is_active: false }],
  };
  const D = [["Thiruvananthapuram", 1, 1], ["Kollam", 1, 1], ["Pathanamthitta", 1, 1], ["Alappuzha", 1, 1], ["Kottayam", 1, 1], ["Idukki", 1, 1], ["Ernakulam", 1, 1],
    ["Thrissur", 1, 3], ["Palakkad", 1, 3], ["Malappuram", 1, 3], ["Kozhikode", 1, 3], ["Wayanad", 1, 3], ["Kannur", 1, 3], ["Kasaragod", 1, 3], ["Coimbatore", 2, 2], ["Chennai", 2, 2], ["Bengaluru Urban", 3, 2]];
  D.forEach(([name, state, godown], i) => {
    const id = 100 + i, region = state === 1 ? 1 : 2;
    lookups.districts.push({ id, district_name: name, state_id: state, region_id: region, is_active: true });
    lookups.coverage.push({ godown_id: godown, district_id: id, is_active: true });
    for (const a of ["Town centre", "Market road", "Bus stand", "Hospital junction"]) lookups.areas.push({ id: id * 10 + lookups.areas.length % 7, district_id: id, area_name: `${name} – ${a}`, is_active: true });
  });
  lookups.states.forEach((x) => { x.revision = 1; x.state_kind = "STATE"; }); lookups.districts.forEach((x) => { x.revision = 1; x.state_name = lookups.states.find((st) => st.id === x.state_id).state_name; });
  lookups.coverage.forEach((x) => { x.revision = 1; }); lookups.types.forEach((x) => { x.revision = 1; x.definition = `${x.name} accounts`; });
  let areaSeq = 1; lookups.areas.forEach((a) => { a.id = 1000 + areaSeq++; a.revision = 1; });
  const district = (id) => lookups.districts.find((d) => d.id === id);

  
  const W1 = ["Sree", "Sri", "New", "Royal", "City", "Arya", "Amrutha", "Ayur", "Nandi", "Lakshmi", "Malabar", "Kerala", "Vaidya", "Santhi", "Global", "Sanjeevani", "Dhanwanthari", "Green", "Holy", "Annapoorna"];
  const W2 = ["Medicals", "Agencies", "Pharmacy", "Distributors", "Traders", "Ayurvedic Stores", "Enterprises", "Health Care", "Drug House", "Ayurveda Centre"];
  const W3 = ["Kochi", "Aluva", "Thrissur", "Kollam", "Kannur", "Palakkad", "Tirur", "Vadakara", "Pala", "Kattappana", "Chennai", "Coimbatore", "Mysuru", "Salem", "Nagercoil"];
  const effective = (c) => {
    if (!c || !["region_id", "godown_id", "state_id", "district_id", "area_id", "type_id"].every((k) => c[k])) return false;
    const d = district(c.district_id), area = lookups.areas.find((a) => a.id === c.area_id), st = lookups.states.find((s) => s.id === c.state_id), g = lookups.godowns.find((x) => x.id === c.godown_id);
    return !!d && !!area && !!st && !!g && d.state_id === c.state_id && area.district_id === c.district_id && st.region_id === c.region_id && g.region_id === c.region_id
      && lookups.coverage.some((l) => l.godown_id === c.godown_id && l.district_id === c.district_id);
  };
  const full = (districtId, typeId, i) => {
    const d = district(districtId), areas = lookups.areas.filter((a) => a.district_id === districtId);
    return { region_id: d.region_id, godown_id: lookups.coverage.find((l) => l.district_id === districtId).godown_id, state_id: d.state_id, district_id: districtId, area_id: areas[i % areas.length].id, type_id: typeId };
  };
  const blank = { region_id: null, godown_id: null, state_id: null, district_id: null, area_id: null, type_id: null };
  const DEBTORS = [];
  for (let id = 1; id <= 420; id++) {
    const name = `${W1[(id * 7) % W1.length]} ${W2[(id * 3) % W2.length]}, ${W3[(id * 7) % W3.length]} ${id}`;
    const bucket = id % 20; // 0 no profile, 1-2 draft partial, 3 draft empty class, 4 review draft complete, 5 inactive, 6 invalid active, else active verified
    const di = 100 + ((id * 5) % D.length), type = 1 + (id % 4);
    const rec = { id, ledger_name: name, canonical_name: null, identity_source: "TALLY", amend: false, revision: 0, profile: null, lifecycle: null, verification: null, classification: { ...blank }, updated_at: new Date(Date.now() - ((id * 53) % 400) * 864e5).toISOString() };
    if (bucket === 0) { /* no profile */ }
    else {
      rec.profile = { business_name: id % 3 ? name.split(",")[0] : null, contact_person: id % 5 === 0 ? "Manager" : null, phone: id % 4 ? "98" + String(10000000 + id * 137).slice(0, 8) : null, alternate_phone: null, email: id % 6 === 0 ? `shop${id}@example.test` : null, address_line_1: id % 7 ? `${id}/A Main Road` : null, address_line_2: null, locality: null, postal_code: id % 4 ? String(670000 + (id % 90)) : null, state_name: null, country_name: "India", gstin: null, notes: null };
      rec.revision = 1 + (id % 3); rec.lifecycle = "ACTIVE"; rec.verification = "VERIFIED"; rec.classification = full(di, type, id);
      if (bucket === 1 || bucket === 2) { rec.lifecycle = "DRAFT"; rec.verification = "UNVERIFIED"; rec.classification = bucket === 1 ? { ...full(di, type, id), area_id: null, type_id: null } : { region_id: 2, godown_id: 2, state_id: null, district_id: null, area_id: null, type_id: null }; }
      if (bucket === 3) { rec.lifecycle = "DRAFT"; rec.verification = "UNVERIFIED"; rec.classification = { ...blank }; }
      if (bucket === 4) { rec.lifecycle = "DRAFT"; rec.verification = "REVIEW"; rec.classification = full(di, type, id); }
      if (bucket === 5) { rec.lifecycle = "INACTIVE"; rec.verification = "UNVERIFIED"; rec.classification = full(di, type, id); }
      if (bucket === 6) { rec.lifecycle = "ACTIVE"; rec.verification = "VERIFIED"; rec.classification = { ...full(di, type, id), area_id: lookups.areas.find((a) => a.district_id !== di).id }; }
      if (bucket === 7) { rec.verification = "REVIEW"; rec.amend = true; }
      if (bucket >= 8 && id % 13 === 0) rec.classification.type_id = 5;
      if (bucket >= 8 && id % 17 === 0) rec.classification.type_id = 6;
    }
    DEBTORS.push(rec);
  }
  const UNMAPPED = [["Fixture Unmapped Ledger A", -52000, 3], ["Fixture Unmapped Ledger B", -9100, 1], ["Fixture Unmapped Ledger C", -400, 1]];
  const balanceOf = (id) => id % 3 === 0 ? -(((id * 977) % 90000) + 1000) : null;

  const MAND = [["region", "region_id"], ["godown", "godown_id"], ["state", "state_id"], ["district", "district_id"], ["area", "area_id"], ["debtor_type", "type_id"]];
  const OPT = [["business_name", "business_name"], ["contact_person", "contact_person"], ["phone", "phone"], ["alternate_phone", "alternate_phone"], ["email", "email"], ["address", "address_line_1"], ["postal_code", "postal_code"], ["gstin", "gstin"]];
  const nm = (r) => r.ledger_name ?? r.canonical_name;
  const view = (r, finance = false) => {
    const valid = effective(r.classification);
    const lifecycle = r.profile ? r.lifecycle : "NO_PROFILE";
    const kycStatus = r.profile ? (r.lifecycle === "ACTIVE" ? (valid ? "ACTIVE" : "INVALID") : r.lifecycle) : "DRAFT";
    const mm = MAND.filter(([, k]) => r.classification[k] == null).map(([s]) => s);
    const mo = OPT.filter(([, k]) => !String(r.profile?.[k] ?? "").trim()).map(([s]) => s);
    const fin = finance && grant().balance, bal = fin ? (balanceOf(r.id) ?? 0) : null;
    const st = lookups.states.find((s) => s.id === r.classification.state_id);
    return { debtor_id: r.id, ledger_name: r.ledger_name, canonical_name: r.canonical_name, party_key: nm(r).toLowerCase(), ...(fin ? { report_date: "2026-12-12", bill_count: bal ? 2 : 0, signed_amount: bal } : {}), kyc_status: kycStatus, ...r.classification, state_name: st?.state_name ?? null,
      display_name: r.profile?.business_name?.trim() || nm(r), lifecycle_status: lifecycle, verification_status: r.profile ? r.verification : "NONE", has_profile: !!r.profile, classification_valid: valid, updated_at: r.updated_at,
      missing_mandatory: mm, missing_optional: mo, missing_fields: mm.concat(mo), missing_mandatory_count: mm.length, missing_optional_count: mo.length, classification_completion_pct: Math.round((6 - mm.length) * 10000 / 6) / 100 };
  };
  const unmappedRows = () => !grant().balance ? [] : UNMAPPED.map(([name, amount, bills]) => ({ debtor_id: null, ledger_name: name, party_key: name.toLowerCase(), report_date: "2026-12-12", bill_count: bills, signed_amount: amount, kyc_status: "UNMAPPED",
    region_id: null, godown_id: null, district_id: null, area_id: null, type_id: null, state_id: null, state_name: null, display_name: name, lifecycle_status: "UNMAPPED", verification_status: "NONE", has_profile: false, classification_valid: false, updated_at: null,
    missing_mandatory: MAND.map(([s]) => s), missing_optional: OPT.map(([s]) => s), missing_fields: [...MAND, ...OPT].map(([s]) => s), missing_mandatory_count: 6, missing_optional_count: 8, classification_completion_pct: 0 }));

  const LIFE = ["all", "ACTIVE", "DRAFT", "INACTIVE", "NO_PROFILE", "UNMAPPED", "PENDING"], VERI = ["all", "VERIFIED", "UNVERIFIED", "REVIEW", "NONE"];
  const SORTS = ["name_asc", "name_desc", "balance_asc", "balance_desc", "completeness_asc", "completeness_desc", "updated_asc", "updated_desc"];
  mis.kycRegisterCalls = []; mis.legacyRegisterCalls = [];
  const registerLogic = (a, kyc) => {
    const g = grant();
    if (!g.view) return fail("42501", "permission denied");
    const lim = a.p_limit ?? 50, off = a.p_offset ?? 0;
    if (lim < 1 || lim > 200 || off < 0) return fail("22023");
    const sort = a.p_sort ?? "name_asc", partition = a.p_partition ?? "all", lifecycle = a.p_lifecycle ?? "all", verification = a.p_verification ?? "all", completeness = a.p_completeness ?? "all";
    const mf = a.p_missing_fields ?? [], mode = a.p_missing_mode ?? "any";
    if (!SORTS.includes(sort) || !["all", "classified", "unclassified"].includes(partition) || !LIFE.includes(lifecycle) || !VERI.includes(verification) || !["all", "complete", "incomplete"].includes(completeness) || !["any", "all"].includes(mode)) return fail("22023");
    if (kyc && (sort.startsWith("balance") || lifecycle === "UNMAPPED")) return fail("22023", "not available in Debtor KYC");
    if (!g.balance && sort.startsWith("balance")) return fail("42501", "Finance permission required for balance sorting");
    if (mf.some((f) => ![...MAND, ...OPT].some(([s]) => s === f))) return fail("22023");
    const all = DEBTORS.map((r) => view(r, !kyc)).concat(kyc ? [] : unmappedRows());
    const q = (a.p_search || "").trim().toLowerCase();
    const scoped = all.filter((e) =>
      (!q || (e.ledger_name || e.canonical_name).toLowerCase().includes(q) || e.display_name.toLowerCase().includes(q))
      && (a.p_region_id == null || e.region_id === a.p_region_id) && (a.p_godown_id == null || e.godown_id === a.p_godown_id) && (a.p_state_id == null || e.state_id === a.p_state_id)
      && (a.p_district_id == null || e.district_id === a.p_district_id) && (a.p_area_id == null || e.area_id === a.p_area_id) && (a.p_type_id == null || e.type_id === a.p_type_id)
      && (partition === "all" || (partition === "classified" ? e.kyc_status === "ACTIVE" : e.kyc_status !== "ACTIVE"))
      && (lifecycle === "all" || e.lifecycle_status === lifecycle || (lifecycle === "PENDING" && e.debtor_id != null && (e.kyc_status !== "ACTIVE" || e.verification_status !== "VERIFIED") && e.lifecycle_status !== "INACTIVE"))
      && (verification === "all" || e.verification_status === verification)
      && (completeness === "all" || (completeness === "complete" ? e.classification_valid : !e.classification_valid))
      && (!mf.length || (mode === "any" ? mf.some((f) => e.missing_fields.includes(f)) : mf.every((f) => e.missing_fields.includes(f)))));
    const cmp = { name_asc: () => 0, name_desc: (x, y) => x.party_key < y.party_key ? 1 : x.party_key > y.party_key ? -1 : 0, balance_asc: (x, y) => Math.abs(x.signed_amount ?? 0) - Math.abs(y.signed_amount ?? 0), balance_desc: (x, y) => Math.abs(y.signed_amount ?? 0) - Math.abs(x.signed_amount ?? 0),
      completeness_asc: (x, y) => x.classification_completion_pct - y.classification_completion_pct, completeness_desc: (x, y) => y.classification_completion_pct - x.classification_completion_pct,
      updated_asc: (x, y) => (x.updated_at ? +new Date(x.updated_at) : Infinity) - (y.updated_at ? +new Date(y.updated_at) : Infinity), updated_desc: (x, y) => (y.updated_at ? +new Date(y.updated_at) : -Infinity) - (x.updated_at ? +new Date(x.updated_at) : -Infinity) };
    const ordered = [...scoped].sort((x, y) => cmp[sort](x, y) || (x.party_key < y.party_key ? -1 : x.party_key > y.party_key ? 1 : 0) || (x.debtor_id ?? 1e9) - (y.debtor_id ?? 1e9));
    const n = (f) => all.filter(f).length;
    const summary = { registered: n((e) => e.debtor_id != null), active_verified: n((e) => e.lifecycle_status === "ACTIVE" && e.classification_valid && e.verification_status === "VERIFIED"),
      pending: n((e) => e.debtor_id != null && e.lifecycle_status !== "INACTIVE" && (e.kyc_status !== "ACTIVE" || e.verification_status !== "VERIFIED")), draft: n((e) => e.lifecycle_status === "DRAFT"), review: n((e) => e.verification_status === "REVIEW"),
      no_profile: n((e) => e.lifecycle_status === "NO_PROFILE"), inactive: n((e) => e.lifecycle_status === "INACTIVE"), invalid_active: n((e) => e.lifecycle_status === "ACTIVE" && !e.classification_valid),
      incomplete_classification: n((e) => !e.classification_valid && e.debtor_id != null), unmapped: n((e) => e.lifecycle_status === "UNMAPPED") };
    const c = (f) => scoped.filter(f).length;
    return ok({ total_rows: scoped.length, rows: ordered.slice(off, off + lim), summary,
      filtered_summary: { total: scoped.length, classification_valid: c((e) => e.classification_valid), classification_incomplete: c((e) => !e.classification_valid), draft: c((e) => e.lifecycle_status === "DRAFT"), no_profile: c((e) => e.lifecycle_status === "NO_PROFILE") },
      permissions: { finance: kyc ? false : !!g.balance, edit: !!g.edit, lifecycle: !!(g.edit && g.lifecycle) } });
  };
  // ---- ei_debtor_kyc_overview (contract_version 1): aggregates the same fixture debtors with the deployed definitions. `window.__kovMode` selects
  // a failure or empty variant: error | missing (42883) | denied (42501) | empty | version | slow:<ms>. Count of calls is kept in mis.overviewCalls.
  mis.overviewCalls = 0;
  mis.handlers.ei_debtor_kyc_overview = () => {
    mis.overviewCalls++;
    const mode = String(window.__kovMode || "");
    if (!grant().view) return fail("42501", "permission denied");
    if (mode === "error") return fail("XX000", "overview failed");
    if (mode === "missing") return fail("42883", "function does not exist");
    if (mode === "denied") return fail("42501", "permission denied");
    if (mode === "version") return ok({ contract_version: 2, as_of: new Date().toISOString(), summary: {}, groups: {}, mandatory: [], optional: [] });
    const rows = mode === "empty" ? [] : DEBTORS.map((r) => ({ r, v: view(r) }));
    const typeCode = (id) => lookups.types.find((t) => t.id === id)?.code;
    const cnt = (list, f) => list.filter(f).length;
    const act = ({ v }) => v.lifecycle_status === "ACTIVE";
    const pend = ({ v }) => v.lifecycle_status !== "INACTIVE" && (v.kyc_status !== "ACTIVE" || v.verification_status !== "VERIFIED");
    const av = ({ v }) => v.lifecycle_status === "ACTIVE" && v.classification_valid && v.verification_status === "VERIFIED";
    const profiles = rows.filter(({ r }) => r.profile);
    const summary = {
      registered: rows.length, active: cnt(rows, act), draft: cnt(rows, ({ v }) => v.lifecycle_status === "DRAFT"), inactive: cnt(rows, ({ v }) => v.lifecycle_status === "INACTIVE"), no_profile: cnt(rows, ({ v }) => v.lifecycle_status === "NO_PROFILE"),
      profiles: profiles.length, verified: cnt(profiles, ({ v }) => v.verification_status === "VERIFIED"), unverified: cnt(profiles, ({ v }) => v.verification_status === "UNVERIFIED"), review: cnt(profiles, ({ v }) => v.verification_status === "REVIEW"),
      active_verified: cnt(rows, av), pending: cnt(rows, pend), classification_valid: cnt(rows, ({ v }) => v.classification_valid), classification_incomplete: cnt(rows, ({ v }) => !v.classification_valid),
      all_fields_populated: cnt(rows, ({ v }) => v.missing_mandatory.length === 0), mandatory_missing: cnt(rows, ({ v }) => v.missing_mandatory.length > 0), invalid_populated: cnt(rows, ({ v }) => v.missing_mandatory.length === 0 && !v.classification_valid),
      invalid_active: cnt(rows, ({ v }) => v.lifecycle_status === "ACTIVE" && !v.classification_valid), active_not_verified: cnt(rows, ({ v }) => v.lifecycle_status === "ACTIVE" && v.verification_status !== "VERIFIED"),
      open_amendments: cnt(rows, ({ r }) => !!r.profile && !!r.amend && r.verification !== "VERIFIED"), unassigned_type: cnt(rows, ({ r }) => r.classification.type_id == null),
      unassigned_geography: cnt(rows, ({ r }) => ["region_id", "godown_id", "state_id", "district_id", "area_id"].some((k) => r.classification[k] == null)),
      active_agencies: cnt(rows, (x) => act(x) && typeCode(x.r.classification.type_id) === "AGENCY"), active_star_agencies: cnt(rows, (x) => act(x) && typeCode(x.r.classification.type_id) === "STAR_AGENCY"),
    };
    summary.active_agency_network = summary.active_agencies + summary.active_star_agencies;
    const group = (key, list, idOf, nameOf, codeOf, parentOf, activeOf) => {
      const make = (id, name, code, parent, masterActive, members) => ({ id, name, code, parent_id: parent, master_active: masterActive, registered: members.length, active: cnt(members, act), active_verified: cnt(members, av), pending: cnt(members, pend),
        active_agencies: cnt(members, (x) => act(x) && typeCode(x.r.classification.type_id) === "AGENCY"), active_star_agencies: cnt(members, (x) => act(x) && typeCode(x.r.classification.type_id) === "STAR_AGENCY"),
        active_agency_network: cnt(members, (x) => act(x) && ["AGENCY", "STAR_AGENCY"].includes(typeCode(x.r.classification.type_id))),
        represented_districts: new Set(members.map((x) => x.r.classification.district_id).filter((v) => v != null)).size, represented_areas: new Set(members.map((x) => x.r.classification.area_id).filter((v) => v != null)).size });
      const out = list.map((m) => make(m.id, nameOf(m), codeOf(m), parentOf(m), activeOf(m), rows.filter((x) => x.r.classification[key] === m.id)));
      const nul = rows.filter((x) => x.r.classification[key] == null);
      if (nul.length) out.push(make(null, "Unassigned", null, null, null, nul));
      return out;
    };
    const L = lookups;
    const groups = {
      region: group("region_id", L.regions, (m) => m.id, (m) => m.name, (m) => m.code, () => null, () => true),
      godown: group("godown_id", L.godowns, (m) => m.id, (m) => m.name, () => null, (m) => m.region_id, () => true),
      state: group("state_id", L.states, (m) => m.id, (m) => m.state_name, () => null, (m) => m.region_id, (m) => m.is_active !== false),
      district: group("district_id", L.districts, (m) => m.id, (m) => m.district_name, () => null, (m) => m.state_id, (m) => m.is_active !== false),
      area: group("area_id", L.areas, (m) => m.id, (m) => m.area_name, () => null, (m) => m.district_id, (m) => m.is_active !== false),
      debtor_type: group("type_id", L.types, (m) => m.id, (m) => m.name, (m) => m.code, () => null, (m) => m.is_active !== false),
    };
    const mand = MAND.map(([field, key]) => { const missing = cnt(rows, ({ r }) => r.classification[key] == null); return { field, denominator: rows.length, recorded: rows.length - missing, missing, register_missing: missing }; });
    const opt = OPT.map(([field, key]) => { const have = cnt(profiles, ({ r }) => String(r.profile?.[key] ?? "").trim() !== ""); return { field, denominator: profiles.length, recorded: have, missing: profiles.length - have, register_missing: rows.length - have }; });
    const payload = { contract_version: 1, as_of: new Date().toISOString(), summary, groups, mandatory: mand, optional: opt };
    if (typeof window.__kovMutate === "function") window.__kovMutate(payload); // test hook: corrupt or skew a faithful payload
    const slow = /^slow:(\d+)$/.exec(mode);
    return slow ? new Promise((resolve) => setTimeout(() => resolve(ok(payload)), Number(slow[1]))) : ok(payload);
  };
  mis.handlers.ei_debtor_register_page = (a) => { mis.legacyRegisterCalls.push(a); return registerLogic(a, false); };
  mis.handlers.ei_debtor_kyc_register_page = (a) => { mis.kycRegisterCalls.push(a); return registerLogic(a, true); };
  mis.handlers.ei_debtor_lookups = () => grant().view ? ok(lookups) : fail("42501");
  mis.handlers.ei_debtor_profile = (a) => {
    if (!grant().view) return fail("42501");
    const r = DEBTORS.find((d) => d.id === a.p_id); if (!r) return ok(null);
    const valid = effective(r.classification), st = lookups.states.find((s) => s.id === r.classification.state_id);
    return ok({ identity: { id: r.id, ledger_name: r.ledger_name, canonical_name: r.canonical_name, identity_source: r.identity_source }, classification: { ...r.classification, state_name: st?.state_name ?? null },
      profile: r.profile ? { ...r.profile, verification_status: r.verification, lifecycle_status: r.lifecycle, amendment_open: !!r.amend && r.verification !== "VERIFIED" } : null,
      revision: r.revision, status: r.lifecycle || "DRAFT", classification_valid: valid, aliases: grant().identity ? aliasesOf(r) : null });
  };
  mis.saves = [];
  mis.handlers.ei_debtor_save = (a) => {
    const g = grant(); mis.saves.push(JSON.parse(JSON.stringify(a)));
    if (!g.edit) return fail("42501", "permission denied");
    const r = DEBTORS.find((d) => d.id === a.p_id); if (!r) return fail("22023");
    if (!String(a.p_reason || "").trim()) return fail("22023", "reason");
    if (a.p_revision !== r.revision) return fail("40001");
    if (!["SAVE", "ACTIVATE", "INACTIVATE", "REOPEN"].includes(a.p_action)) return fail("22023");
    if (a.p_action === "INACTIVATE" && ((r.lifecycle || "DRAFT") !== "ACTIVE" || a.p_class || a.p_profile)) return fail("22023", "Invalid lifecycle transition");
    if (["ACTIVATE", "INACTIVATE"].includes(a.p_action) && !g.lifecycle) return fail("42501", "lifecycle permission required");
    // Verified-profile protection (mirrors app_private.ei_debtor_save).
    const reopen = a.p_action === "REOPEN", wasVerified = r.verification === "VERIFIED", open = !!r.amend && !wasVerified;
    const material = !!a.p_class || Object.keys(a.p_profile || {}).some((k) => k !== "verification_status");
    let verification = r.verification, amend = r.amend;
    if (reopen && (!wasVerified || a.p_class || a.p_profile)) return fail("22023", "REOPEN requires a verified profile and no field changes");
    if (reopen || ((wasVerified || open) && material)) {
      if (!(g.amendment >= 2)) return fail("42501", "amendment permission required");
      if (a.p_profile && "verification_status" in a.p_profile) return fail("22023", "Verify in a separate operation");
      verification = "REVIEW"; amend = true;
    } else if ((wasVerified || open) && a.p_profile && "verification_status" in a.p_profile && a.p_profile.verification_status !== "VERIFIED") return fail("42501", "Use REOPEN");
    else if (a.p_profile && "verification_status" in a.p_profile && a.p_profile.verification_status !== r.verification && !g.lifecycle) return fail("42501", "lifecycle permission required");
    const next = a.p_class ? { ...blank, ...a.p_class } : r.classification;
    if (a.p_class) { const d = district(next.district_id); if (d && !next.state_id) next.state_id = d.state_id; if (next.region_id === 1 && !next.state_id) next.state_id = 1; }
    if (a.p_action === "ACTIVATE" && !effective(next)) return fail("23514");
    if (a.p_profile?.postal_code && !/^[1-9][0-9]{5}$/.test(a.p_profile.postal_code)) return fail("22023", "postal_code");
    r.classification = next;
    r.profile = { ...(r.profile || { country_name: "India" }), ...Object.fromEntries(Object.entries(a.p_profile || {}).filter(([k]) => k !== "verification_status")) };
    if (a.p_profile?.verification_status === "VERIFIED" && !reopen && !material) { verification = "VERIFIED"; amend = false; }
    r.verification = verification || "UNVERIFIED"; r.amend = amend;
    r.lifecycle = a.p_action === "ACTIVATE" ? "ACTIVE" : a.p_action === "INACTIVATE" ? "INACTIVE" : r.lifecycle || "DRAFT";
    r.revision += 1; r.updated_at = new Date().toISOString();
    log("ei_debtor_kyc", r.id, a.p_reason, null, { ...r.profile, lifecycle_status: r.lifecycle, verification_status: r.verification, amendment_open: !!r.amend, revision: r.revision });
    if (a.p_class) log("ei_debtor_classification", r.id, a.p_reason, null, { ...next });
    return ok({ debtor_id: r.id, revision: r.revision, status: r.lifecycle, verification_status: r.verification, amendment_open: !!r.amend && r.verification !== "VERIFIED", classification_valid: effective(next) });
  };

  // ---- independent creation, commercial lookup, CSV export, Tally master queue (all non-financial) ----
  mis.createCalls = []; mis.lookupCalls = []; mis.exportCalls = []; mis.tallyCalls = [];
  mis.handlers.ei_debtor_create = (a) => {
    mis.createCalls.push(JSON.parse(JSON.stringify(a)));
    if (!grant().edit || (grant().identity || 0) < 2) return fail("42501", "permission denied");
    const name = String(a.p_name || "").trim(), key = name.toLowerCase();
    if (!name || !String(a.p_reason || "").trim()) return fail("22023");
    const hits = DEBTORS.filter((d) => [d.ledger_name, d.canonical_name, d.profile?.business_name].some((x) => x && x.trim().toLowerCase() === key));
    if (hits.length) return ok({ status: "duplicate", candidates: hits.map((d) => ({ debtor_id: d.id, display_name: d.profile?.business_name?.trim() || nm(d) })) });
    const id = DEBTORS.length + 1;
    DEBTORS.push({ id, ledger_name: null, canonical_name: name, identity_source: "APPLICATION", amend: false, revision: 1, profile: { country_name: "India" }, lifecycle: "DRAFT", verification: "UNVERIFIED", classification: { ...blank }, updated_at: new Date().toISOString() });
    log("ei_debtor", id, a.p_reason, null, { canonical_name: name, identity_source: "APPLICATION" });
    return ok({ status: "created", debtor_id: id, revision: 1 });
  };
  mis.handlers.ei_debtor_commercial_lookup = (a) => {
    mis.lookupCalls.push(JSON.parse(JSON.stringify(a)));
    if (!can("commercial", 1)) return fail("42501", "permission denied");
    const q = String(a.p_search || "").trim().toLowerCase(), lim = a.p_limit ?? 25;
    if (q.length < 2 || q.length > 200 || lim < 1 || lim > 50) return fail("22023");
    return ok(DEBTORS.filter((d) => nm(d).toLowerCase().includes(q) || (d.profile?.business_name || "").toLowerCase().includes(q) || String(d.id) === q)
      .sort((x, y) => nm(x).localeCompare(nm(y)) || x.id - y.id).slice(0, lim).map((d) => ({ debtor_id: d.id, display_name: d.profile?.business_name?.trim() || nm(d) })));
  };
  const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  mis.handlers.ei_debtor_kyc_export = (a) => {
    mis.exportCalls.push(JSON.parse(JSON.stringify(a)));
    if (!grant().view || !(grant().kyc_export >= 1)) return fail("42501", "permission denied");
    if ("p_limit" in a || "p_offset" in a) return fail("22023");
    const out = []; let off = 0;
    for (;;) { const r = registerLogic({ ...a, p_limit: 200, p_offset: off }, true); if (r.error) return r; out.push(...r.data.rows); off += 200; if (off >= r.data.total_rows) break; }
    if (out.length > (window.__kycExportLimit ?? 10000)) return fail("54000", "Export is limited");
    const head = ["Debtor ID", "Debtor name", "Region", "Godown", "State", "District", "Area", "Debtor type", "Lifecycle", "Verification", "Classification valid", "Contact person", "Phone", "Alternate phone", "Email", "Address", "Postal code", "GSTIN", "Missing fields", "Last updated (UTC)"];
    const nameOf = (list, id, f) => lookups[list].find((x) => x.id === id)?.[f];
    const lines = [head, ...out.map((e) => { const r = DEBTORS.find((d) => d.id === e.debtor_id), pr = r.profile || {};
      return [e.debtor_id, e.display_name, nameOf("regions", e.region_id, "name"), nameOf("godowns", e.godown_id, "name"), e.state_name, nameOf("districts", e.district_id, "district_name"), nameOf("areas", e.area_id, "area_name"), nameOf("types", e.type_id, "name"),
        e.lifecycle_status, e.verification_status, e.classification_valid, pr.contact_person, pr.phone, pr.alternate_phone, pr.email, pr.address_line_1, pr.postal_code, pr.gstin, e.missing_fields.join(";"), e.updated_at]; })];
    return ok({ row_count: out.length, csv: "\ufeff" + lines.map((l) => l.map(csvCell).join(",")).join("\r\n") + "\r\n" });
  };
  const TALLY = [];
  const seedTally = () => {
    TALLY.length = 0;
    const known = DEBTORS[11];
    TALLY.push({ company_key: "CO1", ledger_key: "GUID-A", ledger_name: "Fixture Tally Ledger A", revision: 1, debtor_id: null, candidates: [{ debtor_id: known.id, display_name: known.profile?.business_name?.trim() || nm(known) }] },
      { company_key: "CO1", ledger_key: "GUID-B", ledger_name: "Fixture Tally Ledger B", revision: 1, debtor_id: null, candidates: [] });
  };
  seedTally();
  mis.handlers.ei_debtor_tally_master_pending = (a) => {
    mis.tallyCalls.push({ name: "pending", ...JSON.parse(JSON.stringify(a)) });
    if (!grant().view || (grant().identity || 0) < 1) return fail("42501", "permission denied");
    const q = String(a.p_search || "").trim().toLowerCase(), list = TALLY.filter((x) => !q || x.ledger_name.toLowerCase().includes(q));
    return ok(JSON.parse(JSON.stringify({ total_rows: list.length, rows: list.slice(a.p_offset ?? 0, (a.p_offset ?? 0) + (a.p_limit ?? 50)) })));
  };
  mis.handlers.ei_debtor_tally_master_reconcile = (a) => {
    mis.tallyCalls.push({ name: "reconcile", ...JSON.parse(JSON.stringify(a)) });
    if (!grant().edit || (grant().identity || 0) < 2) return fail("42501", "permission denied");
    if (!String(a.p_reason || "").trim()) return fail("22023");
    const i = TALLY.findIndex((x) => x.company_key === a.p_company_key && x.ledger_key === a.p_ledger_key); if (i < 0) return fail("22023", "Unknown ledger");
    const row = TALLY[i]; if (row.revision !== a.p_revision) return fail("40001");
    if (a.p_debtor_id == null) {
      if (row.candidates.length) return fail("23505", "Existing debtor candidate requires reconciliation");
      const id = DEBTORS.length + 1;
      DEBTORS.push({ id, ledger_name: row.ledger_name, canonical_name: row.ledger_name, identity_source: "TALLY", amend: false, revision: 1, profile: { country_name: "India" }, lifecycle: "DRAFT", verification: "UNVERIFIED", classification: { ...blank }, updated_at: new Date().toISOString() });
      TALLY.splice(i, 1); return ok({ debtor_id: id, revision: 1 });
    }
    const d = DEBTORS.find((x) => x.id === a.p_debtor_id); if (!d) return fail("22023");
    const list = aliasStore.get(d.id) || []; list.push({ source_name: row.ledger_name, is_primary: false, is_active: true, revision: 1 }); aliasStore.set(d.id, list);
    TALLY.splice(i, 1); log("ei_debtor_alias", d.id, a.p_reason, null, { source_name: row.ledger_name }); return ok({ debtor_id: d.id, revision: d.revision });
  };

  // ---- specialist contracts (masters, commercial terms, identity, audit): same shapes and refusals as the canonical RPCs ----
  const aliasStore = new Map(); const auditLog = []; const log = (entity_name, entity_id, reason, old_record, new_record) => auditLog.unshift({ entity_name, entity_id, reason, old_record, new_record, event_at: new Date().toISOString(), operation: "UPSERT", actor_user_id: "fixture-user" });
  const aliasesOf = (r) => [...(r.ledger_name ? [{ source_name: r.ledger_name, is_primary: true, is_active: true, revision: 1 }] : []), ...(aliasStore.get(r.id) || [])];
  const can = (key, level) => (grant()[key] || 0) >= level;
  const page = (rowsAll, a) => ({ total_rows: rowsAll.length, rows: rowsAll.slice(a.p_offset ?? 0, (a.p_offset ?? 0) + (a.p_limit ?? 50)) });
  mis.masterCalls = []; mis.termsCalls = []; mis.aliasCalls = []; mis.registerCalls = [];
  const KEYS = { state: "states", district: "districts", area: "areas", type: "types", coverage: "coverage" };
  mis.handlers.ei_debtor_master_set = (a) => {
    mis.masterCalls.push(JSON.parse(JSON.stringify(a)));
    if (!can("master", 2) || !grant().edit) return fail("42501", "permission denied");
    const rowsOf = lookups[KEYS[a.p_kind]]; if (!rowsOf) return fail("22023");
    if (!String(a.p_reason || "").trim()) return fail("22023", "reason");
    const idx = rowsOf.findIndex((x) => a.p_kind === "coverage" ? x.district_id === a.p_id && x.godown_id === a.p_godown_id : x.id === a.p_id);
    const prev = rowsOf[idx];
    if ((prev?.revision ?? 0) !== a.p_revision) return fail("40001");
    if (a.p_kind === "state") {
      if (!prev || Object.keys(a.p_data).join() !== "is_active") return fail("22023");
      if (prev.state_name === "Kerala" && !a.p_data.is_active) return fail("23514");
    }
    if (a.p_kind === "type" && !prev && rowsOf.some((x) => x.code === a.p_data.code)) return fail("23505");
    const next = { ...prev, ...a.p_data, revision: (prev?.revision ?? 0) + 1 };
    if (!prev) {
      if (a.p_kind === "coverage") { Object.assign(next, { district_id: a.p_id, godown_id: a.p_godown_id }); if (rowsOf.some((x) => x.district_id === a.p_id && x.godown_id === a.p_godown_id)) return fail("23505"); }
      else next.id = 5000 + rowsOf.length;
      if (a.p_kind === "district") { const st = lookups.states.find((x) => x.id === a.p_data.state_id); if (!st || st.region_id !== a.p_data.region_id) return fail("23514"); next.state_name = st.state_name; }
    }
    if (idx >= 0) rowsOf[idx] = next; else rowsOf.push(next);
    log({ state: "ei_debtor_state", district: "ei_debtor_district", area: "ei_debtor_area", type: "ei_debtor_type", coverage: "ei_debtor_godown_district" }[a.p_kind], a.p_kind === "coverage" ? a.p_id : next.id, a.p_reason, prev || null, next);
    return ok(next);
  };
  mis.handlers.ei_debtor_audit_page = (a) => {
    const terms = a.p_entity.startsWith("ei_debtor_terms") || a.p_entity === "ei_debtor_type_terms";
    if (!(terms ? can("commercial", 1) : can("audit", 1)) || (["ei_debtor", "ei_debtor_alias"].includes(a.p_entity) && !can("identity", 1))) return fail("42501", "permission denied");
    return ok(page(auditLog.filter((x) => x.entity_name === a.p_entity && x.entity_id === a.p_id), a));
  };
  const SCHEMES = [{ id: 1, scheme_name: "Festival 2+1" }, { id: 2, scheme_name: "Hospital bulk" }, { id: 3, scheme_name: "Retail launch" }];
  const policies = new Map();
  const pkey = (a) => a.p_debtor ? `d:${a.p_debtor}` : `t:${a.p_type}:${a.p_region}`;
  const hist = (k) => { if (!policies.has(k)) policies.set(k, { rows: [], revision: 0 }); return policies.get(k); };
  mis.handlers.ei_debtor_scheme_page = (a) => !can("commercial", 1) ? fail("42501") : ok(page(SCHEMES.filter((x) => x.scheme_name.toLowerCase().includes((a.p_search || "").toLowerCase())), a));
  mis.handlers.ei_debtor_terms_history = (a) => { if (!can("commercial", 1)) return fail("42501"); const h = hist(pkey(a)); return ok({ ...page(h.rows, a), revision: h.revision }); };
  mis.handlers.ei_debtor_terms_get = (a) => {
    if (!can("commercial", 1)) return fail("42501"); if (!DEBTORS.some((d) => d.id === a.p_id)) return ok(null);
    const o = hist(`d:${a.p_id}`).rows.find((x) => x.effective_from <= a.p_date && (!x.effective_to || a.p_date < x.effective_to));
    return ok({ discount_percent: o?.discount_percent ?? null, discount_source: o?.discount_percent != null ? "OVERRIDE" : "UNCONFIGURED", scheme_source: o?.scheme_id != null ? "OVERRIDE" : "UNCONFIGURED", scheme_name: SCHEMES.find((x) => x.id === o?.scheme_id)?.scheme_name ?? null, region_id: 1, type_id: 1 });
  };
  mis.handlers.ei_debtor_terms_set = (a) => {
    mis.termsCalls.push(JSON.parse(JSON.stringify(a)));
    if (!can("commercial", 2)) return fail("42501"); const h = hist(pkey(a));
    if (a.p_revision !== h.revision) return fail("40001");
    const prior = h.rows[0]; if (prior && a.p_from <= prior.effective_from) return fail("23P01");
    if (prior && !prior.effective_to) prior.effective_to = a.p_from;
    const row = { id: h.revision + 1, discount_percent: a.p_discount, scheme_id: a.p_scheme, scheme_name: SCHEMES.find((x) => x.id === a.p_scheme)?.scheme_name, effective_from: a.p_from, effective_to: null, reason: a.p_reason };
    h.rows.unshift(row); h.revision++; log(a.p_debtor ? "ei_debtor_terms_override" : "ei_debtor_type_terms", a.p_debtor ?? row.id, a.p_reason, null, row); return ok(row);
  };
  mis.handlers.ei_debtor_terms_withdraw = (a) => {
    mis.termsCalls.push(JSON.parse(JSON.stringify(a)));
    if (!can("commercial", 2)) return fail("42501"); const h = hist(`d:${a.p_debtor}`); if (a.p_revision !== h.revision) return fail("40001");
    h.rows[0].effective_to = a.p_to; h.revision++; return ok(h.rows[0]);
  };
  mis.handlers.ei_debtor_alias_set = (a) => {
    mis.aliasCalls.push(JSON.parse(JSON.stringify(a)));
    if (!grant().edit || !can("identity", 2)) return fail("42501");
    if (!a.p_revision) return fail("42501", "EI Finance view required for new aliases");
    const list = aliasStore.get(a.p_id) || []; const i = list.findIndex((x) => x.source_name === a.p_party);
    if (i !== -1 && !a.p_revision) return fail("23505"); if (i !== -1 && list[i].revision !== a.p_revision) return fail("40001");
    const row = { source_name: a.p_party, is_primary: false, is_active: a.p_active, revision: (a.p_revision || 0) + 1 };
    if (i === -1) list.push(row); else list[i] = row; aliasStore.set(a.p_id, list); log("ei_debtor_alias", a.p_id, a.p_reason, null, row); return ok(row);
  };
  mis.handlers.ei_debtor_register = (a) => {
    mis.registerCalls.push(JSON.parse(JSON.stringify(a)));
    if (!grant().edit) return fail("42501"); if (!UNMAPPED.some(([n]) => n === a.p_party)) return fail("22023", "Unknown Tally debtor ledger");
    const id = DEBTORS.length + 1; DEBTORS.push({ id, ledger_name: a.p_party, revision: 0, profile: null, lifecycle: null, verification: null, classification: { ...blank }, updated_at: new Date().toISOString() });
    UNMAPPED.splice(UNMAPPED.findIndex(([n]) => n === a.p_party), 1); log("ei_debtor", id, a.p_reason, null, { ledger_name: a.p_party }); return ok(id);
  };
  // Test hook: another user saves the same debtor.
  window.__kyc = { concurrent: (id, patch) => { const r = DEBTORS.find((d) => d.id === id); r.profile = { ...(r.profile || {}), ...patch }; r.revision += 1; }, data: DEBTORS, grant: (g) => { window.__kycGrant = g; }, tallyReset: seedTally, tallyClear: () => { TALLY.length = 0; }, tallyConcurrent: (key) => { const x = TALLY.find((t) => t.ledger_key === key); if (x) x.revision += 1; } };
}
