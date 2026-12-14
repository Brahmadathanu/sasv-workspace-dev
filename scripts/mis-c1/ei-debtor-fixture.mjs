// Synthetic browser RPC responses. No connection, production records or credentials.
export function debtorFixture(mode = "editor") {
  const mis = window.__mis;
  mis.handlers ??= {};
  const ok = (data) => ({ data, error: null });
  const fail = (code) => ({ data: null, error: { code } });
  const access = (role) => mode === "editor" || mode === "viewer" || mode.startsWith(role);
  const edit = (role) => mode === "editor" || mode === role + "-editor" || mode === role + "-edit-only";
  const protect = (role, write, run) => (args) => (write ? edit(role) : access(role)) ? run(args) : fail("42501");
  const lookups = {
    regions: [{ id: 1, code: "IK", name: "Fixture region" }, { id: 2, code: "OK", name: "Fixture offset region" }],
    godowns: [{ id: 10, name: "Fixture godown", region_id: 1 }, { id: 11, name: "Offset godown", region_id: 2 }],
    states: [
      { id: 1, region_id: 1, state_name: "Kerala", state_kind: "STATE", is_active: true, revision: 1 },
      { id: 28, region_id: 2, state_name: "Fixture OK state", state_kind: "STATE", is_active: true, revision: 1 },
      { id: 29, region_id: 2, state_name: "Fixture OK territory", state_kind: "UNION_TERRITORY", is_active: true, revision: 1 },
    ],
    districts: [
      { id: 20, district_name: "Fixture district", state_id: 1, state_name: "Kerala", region_id: 1, revision: 1, is_active: true },
      { id: 21, district_name: "Offset district", state_id: 28, state_name: "Fixture OK state", region_id: 2, revision: 1, is_active: true },
    ],
    coverage: [{ godown_id: 10, district_id: 20, revision: 1, is_active: true }, { godown_id: 11, district_id: 21, revision: 1, is_active: true }],
    areas: [{ id: 30, district_id: 20, area_name: "Fixture area", revision: 1, is_active: true }, { id: 31, district_id: 21, area_name: "Offset area", revision: 1, is_active: true }],
    types: [{ id: 40, code: "DEALER", name: "Fixture dealer", definition: "Synthetic class", revision: 1, is_active: true }],
  };
  const stateOf = (id) => lookups.states.find((row) => row.id === id);
  const complete = { region_id: 1, godown_id: 10, state_id: 1, state_name: "Kerala", district_id: 20, area_id: 30, type_id: 40 };
  const offset = { region_id: 2, godown_id: 11, state_id: 28, state_name: "Fixture OK state", district_id: 21, area_id: 31, type_id: 40 };
  const classKeys = ["region_id", "godown_id", "state_id", "district_id", "area_id", "type_id"];
  // Server rules: IK derives Kerala, a district derives its State, and a supplied State must match exactly.
  const resolve = (input) => {
    const c = { region_id: null, godown_id: null, state_id: null, district_id: null, area_id: null, type_id: null, ...input };
    const district = lookups.districts.find((row) => row.id === c.district_id);
    const region = lookups.regions.find((row) => row.id === c.region_id);
    const derived = district ? district.state_id : region?.code === "IK" ? lookups.states.find((row) => row.region_id === region.id)?.id : undefined;
    if (derived !== undefined) {
      if (input.state_id === null && "state_id" in input) return null;
      if (input.state_id != null && input.state_id !== derived) return null;
      c.state_id = derived;
    }
    const state = stateOf(c.state_id);
    if (c.state_id && (!state || state.is_active === false || state.region_id !== c.region_id)) return null;
    const godown = lookups.godowns.find((row) => row.id === c.godown_id);
    if (c.godown_id && godown?.region_id !== c.region_id) return null;
    if (c.district_id && (!c.godown_id || !district.is_active || district.region_id !== c.region_id ||
      !lookups.coverage.some((link) => link.is_active && link.godown_id === c.godown_id && link.district_id === c.district_id))) return null;
    const area = lookups.areas.find((row) => row.id === c.area_id);
    if (c.area_id && (area?.district_id !== c.district_id || !area.is_active)) return null;
    c.state_name = state?.state_name ?? null;
    return c;
  };
  const effective = (c) => !!c && classKeys.every((key) => c[key]) && !!resolve(c);
  const profiles = new Map();
  const masterKeys = { state: "states", district: "districts", coverage: "coverage", area: "areas", type: "types" };
  const get = (id) => {
    if (!profiles.has(id)) profiles.set(id, { identity: { id }, classification: id === 1 ? null : id % 7 === 0 ? offset : complete, classification_valid: id !== 1, profile: null, revision: 0, status: id === 1 ? "DRAFT" : "ACTIVE", aliases: [{ source_name: "Fixture Debtor " + id, is_primary: true, is_active: true, revision: 1 }] });
    return profiles.get(id);
  };
  const audit = [];
  const event = (entity_name, entity_id, reason, new_record) => audit.unshift({ entity_name, entity_id, reason, new_record, old_record: null, event_at: "2026-11-28T09:00:00Z", operation: "UPSERT", actor_user_id: "fixture" });
  const paginate = (rows, { p_offset = 0, p_limit = 50 }) => ({ rows: rows.slice(p_offset, p_offset + p_limit), total_rows: rows.length });
  const search = (value, pattern) => value.toLowerCase().includes((pattern || "").toLowerCase());
  const amountOf = (id) => id === 1 ? -300 : id < 55 ? -(100 + (id * 37) % 90) : 0;
  const normalized = (row) => row.ledger_name.toLowerCase();
  const debtorRows = () => Array.from({ length: 63 }, (_, index) => {
    const id = index + 1;
    const record = get(id);
    const c = record.classification || {};
    return { debtor_id: id, ledger_name: "Fixture Debtor " + id, signed_amount: amountOf(id), bill_count: id < 55 ? 1 : 0,
      kyc_status: record.status === "ACTIVE" && !record.classification_valid ? "INVALID" : record.status,
      region_id: c.region_id ?? null, godown_id: c.godown_id ?? null, district_id: c.district_id ?? null, area_id: c.area_id ?? null,
      type_id: c.type_id ?? null, state_id: c.state_id ?? null, state_name: c.state_name ?? null };
  }).concat({ debtor_id: null, ledger_name: "Fixture Unmapped", signed_amount: -50, bill_count: 1, kyc_status: "UNMAPPED" });
  // Same contract as the RPCs: dimensions and "classified" need effective ACTIVE rows; "unclassified" conflicts with dimensions.
  const dims = ["p_region_id", "p_godown_id", "p_state_id", "p_district_id", "p_area_id", "p_type_id"];
  const scoped = (rows, a) => {
    const given = dims.filter((key) => a[key] != null);
    if (a.p_partition === "unclassified" && given.length) return null;
    return rows.filter((r) => {
      if (a.p_partition === "unclassified") return r.kyc_status !== "ACTIVE";
      if (given.length || a.p_partition === "classified") return r.kyc_status === "ACTIVE" && given.every((key) => r[key.slice(2)] === a[key]);
      return true;
    });
  };
  const ordered = (rows, sort) => {
    const magnitude = (r) => Math.abs(r.signed_amount);
    const byName = (x, y) => normalized(x) < normalized(y) ? -1 : normalized(x) > normalized(y) ? 1 : (x.debtor_id ?? 1e9) - (y.debtor_id ?? 1e9);
    const sorts = { name_asc: byName, name_desc: (x, y) => -byName(x, y), balance_asc: (x, y) => magnitude(x) - magnitude(y) || byName(x, y),
      balance_desc: (x, y) => magnitude(y) - magnitude(x) || byName(x, y), default: (x, y) => magnitude(y) - magnitude(x) || byName(x, y) };
    return [...rows].sort(sorts[sort ?? "default"]);
  };
  const policies = new Map();
  const key = (a) => a.p_debtor ? "debtor:" + a.p_debtor : a.p_type + ":" + a.p_region;
  const historyFor = (key) => policies.get(key) || { rows: [], revision: 0 };
  const matched = (items, date) => items.rows.find((row) => row.effective_from <= date && (!row.effective_to || row.effective_to > date));
  const schemes = [{ id: 1, scheme_name: "No Scheme" }, { id: 2, scheme_name: "Fixture scheme" }];
  Object.assign(mis.handlers, {
    // Permission contract (ei_capabilities). Fixture modes map onto the same shape the server returns; ?caps= / mis.caps overrides.
    ei_capabilities: () => {
      if (mis.capsError) return fail(mis.capsError.code || "XX000");
      if (mis.caps) return ok(typeof mis.caps === "string" ? mis.capsPreset(mis.caps) : mis.caps);
      if (mis.permission !== "granted") return ok(mis.capsPreset("none"));
      const kycView = access("kyc");
      const commercialView = access("commercial");
      const kycEdit = edit("kyc");
      const base = mis.capsPreset("full");
      return ok(mis.capsBuild({
        entry: [true, false],
        lenses: Object.fromEntries(Object.keys(base.lenses).map((key) => [key, [true, false]])),
        specialized: { kyc: [kycView, kycEdit], commercial: [commercialView, edit("commercial")], lifecycle: [kycView, kycEdit], master: [kycView, kycEdit], identity: [kycView, kycEdit], audit: [kycView || commercialView, false], export: [true, false] },
        controls: { finance_export: true, debtor_lifecycle: kycEdit, debtor_balance: true },
      }));
    },
    ei_debtor_lookups: () => ok(lookups),
    get_mis_finance_party_page: (args) => {
      const payables = [{ party_name: "Fixture Creditor", mis_group_name: "Sundry Creditors", bill_count: 1, signed_outstanding_tally_value: 400, outstanding_amount_mis_value: 400 }];
      if (args.p_sort && !["default", "name_asc", "name_desc", "balance_asc", "balance_desc"].includes(args.p_sort)) return fail("22023");
      const eligible = scoped(debtorRows().filter((r) => r.bill_count), args);
      if (!eligible) return fail("22023");
      const receivables = ordered(eligible, args.p_sort)
        .map((r) => ({ ...r, party_name: r.ledger_name, mis_group_name: "Sundry Debtors", outstanding_amount_mis_value: Math.abs(r.signed_amount), signed_outstanding_tally_value: r.signed_amount }));
      const rows = (args.p_group_filter === "all" ? [...payables, ...receivables] : args.p_group_filter === "receivables" ? receivables : payables)
        .filter((r) => search(r.party_name, args.p_search));
      return ok(paginate(rows, args).rows.map((row) => ({ ...row, total_rows: rows.length })));
    },
    get_mis_finance_ageing_summary: (args) => {
      const bounds = args.p_bounds || [30, 60, 90];
      const group = (group, label, value) => ({ group, label, total_amount: value, bucket_amounts: bounds.map(() => 0).concat(value), bucket_bill_counts: bounds.map(() => 0).concat(1), undated_bill_count: 1, undated_amount: 0, bill_count: 2 });
      const groups = [group("payables", "Payables — Sundry Creditors", 400), group("receivables", "Receivables — Sundry Debtors", 120)];
      return ok({ bounds, as_of: args.p_as_of || "2026-11-28", groups, filtered_receivables: dims.some((key) => args[key] != null) || args.p_partition ? group("receivables", "Receivables — Sundry Debtors", -30) : undefined });
    },
    // Canonical classification analytics contract (read-only). Groups the receivable ledgers by CURRENT ACTIVE classification.
    ei_finance_classification_breakdown: (args) => {
      const dimension = args.p_dimension ?? "region";
      if (!["region", "godown", "state", "district", "area", "type"].includes(dimension)) return fail("22023");
      const bounds = args.p_bounds || [30, 60, 90];
      const eligible = scoped(debtorRows().filter((r) => r.bill_count && search(r.ledger_name, args.p_search)), args);
      if (!eligible) return fail("22023");
      const nameOf = { region: (id) => lookups.regions.find((r) => r.id === id)?.name, godown: (id) => lookups.godowns.find((r) => r.id === id)?.name,
        state: (id) => stateOf(id)?.state_name, district: (id) => lookups.districts.find((r) => r.id === id)?.district_name,
        area: (id) => lookups.areas.find((r) => r.id === id)?.area_name, type: (id) => lookups.types.find((r) => r.id === id)?.name }[dimension];
      const buckets = new Map();
      for (const r of eligible) {
        const id = r.kyc_status === "ACTIVE" ? r[dimension + "_id"] ?? null : null;
        buckets.set(id, [...(buckets.get(id) || []), r]);
      }
      const oriented = (r) => -r.signed_amount;
      const sum = (rows, f) => rows.reduce((a, r) => a + f(r), 0);
      const total = sum(eligible, oriented);
      const groups = [...buckets].map(([id, rows]) => {
        const signed = sum(rows, oriented);
        const bucket_amounts = bounds.map(() => 0).concat(sum(rows, (r) => Math.abs(r.signed_amount)));
        return { group_id: id, group_label: id === null ? "Unclassified" : nameOf(id) ?? "Group " + id, bill_count: sum(rows, (r) => r.bill_count), ledger_count: rows.length,
          debtor_count: new Set(rows.map((r) => r.debtor_id ?? "x" + r.ledger_name)).size, signed_amount: signed, outstanding: sum(rows, (r) => Math.abs(r.signed_amount)),
          oldest_age: 3, weighted_age: 3, undated_amount: 0, undated_count: 0, share_percent: total > 0 ? (signed / total) * 100 : null,
          bucket_amounts, bucket_bill_counts: bounds.map(() => 0).concat(sum(rows, (r) => r.bill_count)) };
      });
      const classified = eligible.filter((r) => r.kyc_status === "ACTIVE");
      return ok({ dimension, classification_basis: "current_active", report_date: "2026-11-28", age_as_of: args.p_as_of || "2026-11-28", age_basis: "bill_date", bounds,
        totals: { outstanding: sum(eligible, (r) => Math.abs(r.signed_amount)), signed_amount: total, bill_count: sum(eligible, (r) => r.bill_count), ledger_count: eligible.length,
          debtor_count: new Set(eligible.map((r) => r.debtor_id ?? "x" + r.ledger_name)).size, classified_ledger_count: classified.length, unclassified_ledger_count: eligible.length - classified.length,
          classified_amount: sum(classified, oriented), unclassified_amount: total - sum(classified, oriented) }, groups });
    },
    get_mis_finance_bill_page: (args) => {
      const rows = Array.from({ length: 502 }, (_, i) => ({
        bill_id: i + 1, report_date: "2026-11-28", party_name: args.p_party || "Fixture Debtor 1", mis_group_name: "Sundry Debtors",
        bill_ref: i ? "Fixture " + i : "On account", bill_date_text: i ? "25-Nov-26" : null,
        outstanding_amount_tally_value: i ? -1 : 30, party_amount: i ? 1 : -30, company_amount: i ? 1 : -30,
        age_days: i ? 3 : null, bucket_no: i ? 0 : null,
      }));
      return ok({ ...paginate(rows, args), groups: [{ group_name: "Sundry Debtors", bill_count: 502, party_amount: 471, company_amount: 471 }] });
    },
    ei_management_alerts: () => ok({ coverage: "PARTIAL_CATALOGUE", rows: [{
      key: "finance.debtor_kyc_incomplete", label: "Outstanding debtors without active KYC", title: "Outstanding debtors without active KYC", kind: "DATA_INTEGRITY", area: "FINANCE", rank: 100, unit: { singular: "debtor", plural: "debtors" }, state: "REVIEW", assessment_refresh: { state: "PUBLISHED" },
      findings: 2, evidence_date: "2026-11-28", exposure_amount: 170,
      deep_link: { lens: "finance", panel: "debtor-kyc", partition: "unclassified" },
    }] }),
    ei_debtor_register_page: protect("kyc", false, (a) => {
      if (a.p_sort && !["name_asc", "name_desc", "balance_asc", "balance_desc"].includes(a.p_sort)) return fail("22023");
      const eligible = scoped(debtorRows().filter((r) => search(r.ledger_name, a.p_search)), a);
      return eligible ? ok(paginate(ordered(eligible, a.p_sort ?? "name_asc"), a)) : fail("22023");
    }),
    // The non-financial KYC register: same identities and filters, never a balance, bill or unmapped row.
    ei_debtor_kyc_register_page: protect("kyc", false, (a) => {
      if (a.p_sort && !["name_asc", "name_desc"].includes(a.p_sort)) return fail("22023");
      const eligible = scoped(debtorRows().filter((r) => r.debtor_id != null && search(r.ledger_name, a.p_search)), a);
      if (!eligible) return fail("22023");
      const page = paginate(ordered(eligible, a.p_sort ?? "name_asc"), a);
      const strip = (r) => Object.fromEntries(Object.entries(r).filter(([k]) => !/balance|bill|amount/i.test(k)));
      return ok({ ...page, rows: page.rows.map(strip), permissions: { ...(page.permissions || {}), finance: false } });
    }),
    ei_debtor_profile: protect("kyc", false, (a) => ok(get(a.p_id))),
    ei_debtor_register: protect("kyc", true, (a) => { event("ei_debtor", 64, a.p_reason, a.p_party); return ok(64); }),
    ei_debtor_save: protect("kyc", true, (a) => {
      const current = get(a.p_id);
      if (a.p_revision !== current.revision) return fail("40001");
      const status = { SAVE: current.status, ACTIVATE: "ACTIVE", INACTIVATE: "INACTIVE" }[a.p_action];
      let classification = current.classification;
      if (a.p_class) {
        classification = resolve(a.p_class);
        if (!classification) return fail("23514");
      }
      const valid = effective(classification);
      if (status === "ACTIVE" && !valid) return fail("23514");
      const next = { ...current, status, classification, classification_valid: valid, profile: a.p_profile || current.profile, revision: current.revision + 1 };
      profiles.set(a.p_id, next);
      event("ei_debtor_kyc", a.p_id, a.p_reason, a.p_profile);
      return ok(next);
    }),
    ei_debtor_alias_set: protect("kyc", true, (a) => {
      const aliases = get(a.p_id).aliases;
      const index = aliases.findIndex((alias) => alias.source_name === a.p_party);
      if (index !== -1 && !a.p_revision) return fail("23505");
      if (index !== -1 && aliases[index].revision !== a.p_revision) return fail("40001");
      const row = { source_name: a.p_party, revision: a.p_revision + 1, is_active: a.p_active };
      if (index === -1) aliases.push(row);
      else aliases[index] = row;
      event("ei_debtor_alias", a.p_id, a.p_reason, row);
      return ok(row);
    }),
    ei_debtor_master_set: protect("kyc", true, (a) => {
      const rows = lookups[masterKeys[a.p_kind]];
      const index = rows.findIndex((row) => a.p_kind === "coverage" ? row.district_id === a.p_id && row.godown_id === a.p_godown_id : row.id === a.p_id);
      const previous = rows[index];
      if (a.p_kind === "state") {
        if (!previous || Object.keys(a.p_data).join() !== "is_active") return fail("22023");
        if (previous.revision !== a.p_revision) return fail("40001");
        if (previous.state_name === "Kerala" && !a.p_data.is_active) return fail("23514");
        rows[index] = { ...previous, is_active: a.p_data.is_active, revision: previous.revision + 1 };
        event("ei_debtor_state", a.p_id, a.p_reason, rows[index]);
        return ok(rows[index]);
      }
      if ((previous?.revision ?? 0) !== a.p_revision) return fail("40001");
      const updated = { id: rows.length + 100, ...previous, ...a.p_data, revision: a.p_revision + 1 };
      if (a.p_kind === "district" && !previous) {
        const state = stateOf(a.p_data.state_id);
        if (!state || state.region_id !== a.p_data.region_id || !state.is_active) return fail("23514");
        updated.state_name = state.state_name;
      }
      if (a.p_kind === "coverage") Object.assign(updated, { district_id: a.p_id, godown_id: a.p_godown_id });
      if (index >= 0) rows[index] = updated;
      else rows.push(updated);
      return ok(updated);
    }),
    ei_debtor_audit_page: (a) => (a.p_entity.startsWith("ei_debtor_terms") || a.p_entity === "ei_debtor_type_terms" ? access("commercial") : access("kyc")) ?
      ok(paginate(audit.filter((row) => row.entity_name === a.p_entity && row.entity_id === a.p_id), a)) : fail("42501"),
    ei_debtor_scheme_page: protect("commercial", false, (a) => ok(paginate(schemes.filter((r) => search(r.scheme_name, a.p_search)), a))),
    ei_debtor_terms_history: protect("commercial", false, (a) => {
      const history = historyFor(key(a));
      return ok({ ...paginate(history.rows, a), revision: history.revision });
    }),
    ei_debtor_terms_get: protect("commercial", false, (a) => {
      const override = matched(historyFor("debtor:" + a.p_id), a.p_date);
      const fallback = matched(historyFor("40:1"), a.p_date);
      const scheme = override?.scheme_id ?? fallback?.scheme_id;
      const source = (field) => override?.[field] != null ? "OVERRIDE" : fallback?.[field] != null ? "TYPE" : "UNCONFIGURED";
      return ok({ discount_percent: override?.discount_percent ?? fallback?.discount_percent, discount_source: source("discount_percent"), scheme_source: source("scheme_id"), scheme_name: schemes.find((row) => row.id === scheme)?.scheme_name, region_id: 1, type_id: 40 });
    }),
    ei_debtor_terms_set: protect("commercial", true, (a) => {
      const history = historyFor(key(a));
      if (a.p_revision !== history.revision) return fail("40001");
      const prior = history.rows[0];
      if (prior && a.p_from <= prior.effective_from) return fail("23P01");
      if (prior && !prior.effective_to) prior.effective_to = a.p_from;
      const row = { id: history.revision + 1, discount_percent: a.p_discount, scheme_id: a.p_scheme, effective_from: a.p_from, effective_to: null, reason: a.p_reason };
      history.rows.unshift(row);
      history.revision++;
      policies.set(key(a), history);
      event(a.p_debtor ? "ei_debtor_terms_override" : "ei_debtor_type_terms", a.p_debtor ?? row.id, a.p_reason, row);
      return ok(row);
    }),
    ei_debtor_terms_withdraw: protect("commercial", true, (a) => {
      const history = historyFor(key(a));
      if (a.p_revision !== history.revision) return fail("40001");
      history.rows[0].effective_to = a.p_to;
      history.revision++;
      return ok(history.rows[0]);
    }),
  });
}
