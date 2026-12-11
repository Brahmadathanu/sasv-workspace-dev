// Synthetic Production Performance and Management Alerts responses for the Executive Intelligence browser harness and the fixture preview.
// SYNTHETIC: invented products, batches and figures; the SHAPES are the SQL result keys of ei_production_performance (five modes) and
// ei_management_alerts() as installed by migration 20261208161725. Nothing here is production data or production acceptance.
// The function is stringified into the page, so it must stay self-contained (no imports, no closures over module scope).
//   URL/options: scale=large (2,590 pipeline rows), cost=none (no approved costing reference), alerts=nokyc|nosales|financeonly|states|legacy|unavailable|clear|unknownstatus,
//   fail=<mode> (that mode returns a server error), partial=1 (reconciliation statuses PARTIAL/RECONCILED variants), plans=none.
export function productionFixture(mode = "editor", opts = {}) {
  const mis = window.__mis;
  mis.handlers ??= {};
  const qp = new URLSearchParams(window.location.search);
  const optv = (k, d) => opts[k] || qp.get(k) || d;
  const large = optv("scale", "") === "large", cost = optv("cost", "yes"), alertsMode = optv("alerts", "all"), failMode = optv("fail", ""), reconMode = optv("recon", "partial");
  const ok = (data) => ({ data, error: null });
  const fail = (code, message) => ({ data: null, error: { code, message } });
  const today = "2026-12-08";
  const ref = cost === "none" ? null : { run_id: 143, period_start: "2026-10-01", valuation_date: "2026-10-22", approved_at: "2026-10-30T08:10:00+05:30" };
  const PRODUCTS = [[11, "Ashwagandha Churna"], [12, "Triphala Kashayam"], [13, "Chyavanaprasam"], [14, "Dhanwantharam Thailam"], [15, "Kumkumadi Thailam"], [16, "Brahmi Ghritam"], [17, "Amrutharishtam"], [18, "Jeerakarishtam"]];
  const UOM = (pid) => ({ 11: "Kg", 12: "L", 13: "Kg", 14: "L", 15: "L", 16: "Kg", 17: "L", 18: "L" }[pid]);
  // Canonical classification (synthetic). Product 18 has no sub-group, so "Unclassified" exists at the lowest level.
  const CLS = {
    11: [1, "Classical Medicines", 10, "Churnam", 100, "Powders", 1000, "Herbal powders"], 12: [1, "Classical Medicines", 11, "Kashayam", 110, "Decoctions", 1100, "Single-herb decoctions"],
    13: [1, "Classical Medicines", 12, "Lehyam", 120, "Confections", 1200, "Rasayana confections"], 14: [2, "Medicated Oils", 20, "Thailam", 200, "Body oils", 2000, "Vata oils"],
    15: [2, "Medicated Oils", 20, "Thailam", 201, "Face oils", 2001, "Kumkumadi oils"], 16: [1, "Classical Medicines", 13, "Ghritam", 130, "Medicated ghee", 1300, "Brain tonics"],
    17: [1, "Classical Medicines", 14, "Asava and Arishta", 140, "Fermented", 1400, "Arishta"], 18: [1, "Classical Medicines", 14, "Asava and Arishta", 140, "Fermented", null, null],
  };
  const clsOf = (pid) => { const c = CLS[pid]; return c ? { category_id: c[0], category_name: c[1], sub_category_id: c[2], sub_category_name: c[3], group_id: c[4], group_name: c[5], sub_group_id: c[6], sub_group_name: c[7] } : { category_id: null, category_name: null, sub_category_id: null, sub_category_name: null, group_id: null, group_name: null, sub_group_id: null, sub_group_name: null }; };
  const PACKS = [[100, "ml"], [200, "ml"], [500, "ml"], [1, "L"], [100, "g"], [250, "g"], [500, "g"], [1, "Kg"], [60, "ml"], [450, "ml"], [225, "g"], [5, "L"]];
  const nameOf = (pid) => (PRODUCTS.find((p) => p[0] === pid) || [])[1] || null;
  const dayOf = (i) => `2026-12-${String(1 + (i % 7)).padStart(2, "0")}`;

  // ---- manufacturing: 20 batches, three with two receipt rows (batch measures repeat on each row) ----------------------------
  const receipts = [];
  for (let b = 0; b < 20; b++) {
    const [pid] = PRODUCTS[b % 8];
    const size = 200 + b * 25, loss = 4 + (b % 5), std = size * (1 - loss / 100);
    const rec = [Math.round(std * (0.9 + (b % 4) * 0.06) * 100) / 100];
    if (b % 7 === 3) rec.splice(0, 1, Math.round(rec[0] * 0.6 * 100) / 100, Math.round(rec[0] * 0.5 * 100) / 100);
    const cum = rec.reduce((a, x) => a + x, 0);
    rec.forEach((q, k) => receipts.push({
      row_key: `["dwl:${1000 + b * 2 + k}",${pid},"B${2600 + b}","${UOM(pid)}"]`, product_id: pid, batch_number: `B${2600 + b}`, source_id: 1000 + b * 2 + k, uom: UOM(pid), receipt_date: dayOf(b + k), evidence_date: dayOf(b + k),
      net_qty: q, bmr_id: b === 13 ? null : 9000 + b, evidence_state: b === 13 ? "MISSING_BMR" : "RECORDED", recorded_qty: q, receipt_reference_value: b % 6 === 5 || b === 13 ? null : Math.round(q * 61.5 * 100) / 100,
      current_corrected_batch_size: b === 13 ? null : size, bmr_uom: b === 13 ? null : UOM(pid), lifecycle_status: "COMPLETED", cumulative_recorded_qty: b === 13 ? null : Math.round(cum * 100) / 100, corrected_batch_size: b === 13 ? null : size,
      batch_plan_batch_id: b < 12 ? 500 + b : null, plan_header_id: b < 12 ? 34 : null, planned_batch_size: b < 12 ? size : null, plan_status: b < 12 ? "DRAFT" : null, plan_status_observed_at: b < 12 ? "2026-12-03T10:00:00Z" : null,
      process_loss_pct: b === 13 || b % 9 === 8 ? null : loss, bmr_linked_at: null,
      standard_finished_qty: b === 13 || b % 9 === 8 ? null : Math.round(std * 100) / 100, planned_standard_finished_qty: null,
      actual_manufacturing_yield_pct: b === 13 || b % 9 === 8 ? null : Math.round((cum / std) * 1000) / 10, yield_basis: "CUMULATIVE_QUALIFIED_RECEIPTS_AS_OF", completion_status: "NOT_CERTIFIED", planned_standard_basis: "CURRENT_MAPPING_WITH_APPLICABLE_BOM",
    }));
  }
  // ---- filling & packing -----------------------------------------------------------------------------------------------------
  const skuRows = [];
  for (let i = 0; i < 40; i++) {
    const [pid] = PRODUCTS[i % 8];
    const measure = i % 5 === 4 ? "FG_TRANSFER" : i % 11 === 10 ? "OTHER" : "FILLING";
    const state = i === 7 ? "MISSING_CLASSIFICATION" : i === 19 ? "INVALID_COUNT" : "RECORDED";
    skuRows.push({
      row_key: `sku:${300 + i}:${900 + i}`, event_id: 300 + i, work_log_id: 80 + i, event_sku_id: 900 + i, sku_id: 40 + (i % 12), product_id: pid, batch_number: `B${2600 + (i % 20)}`, operational_date: dayOf(i), event_type: measure === "FG_TRANSFER" ? "Transfer to FG" : "Filling",
      measure: state === "MISSING_CLASSIFICATION" ? "UNCLASSIFIED" : measure, packs: state === "INVALID_COUNT" ? 0 : 120 + i * 17, evidence_state: state, manufacturing_coverage: measure === "FILLING" && state === "RECORDED" ? (i % 9 === 3 ? "BULK_RECEIPT_UNVERIFIED" : "BULK_RECEIPT_OBSERVED") : null,
    });
  }
  // ---- pipeline ----------------------------------------------------------------------------------------------------------------
  const N = large ? 2590 : 130;
  const STATES = ["WIP", "FG_BULK", "BOTTLED", "MIXED", "TRANSFERRED", "NOT_INITIATED"];
  const issue = (kind, i) => (i % 5 === 0 ? { basis: "GROSS_RECORDED_ISSUE_REFERENCE", currency: "INR", status: "UNAVAILABLE", value: null, observed_count: 0, qualified_count: 0, issue_codes: ["NO_OBSERVED_ISSUE_EVIDENCE"] }
    : { basis: "GROSS_RECORDED_ISSUE_REFERENCE", currency: "INR", as_of_date: today, status: "PARTIAL", value: 4200 + i * 13 + (kind === "PM" ? 900 : 0), observed_count: 9, qualified_count: 6 + (i % 3), latest_voucher_date: "2026-12-04", issue_codes: ["NET_ISSUE_RECONCILIATION_UNVERIFIED", "ISSUE_ALLOCATION_UNVERIFIED"] });
  const pipe = [];
  for (let i = 0; i < N; i++) {
    const [pid, pname] = PRODUCTS[i % 8], st = STATES[i % 6], uom = UOM(pid);
    const bulk = st === "FG_BULK" || st === "MIXED" ? Math.round((40 + i * 0.7) * 100) / 100 : 0;
    const bottledUnits = st === "BOTTLED" || st === "MIXED" ? 60 + i : 0;
    pipe.push({
      row_key: `pipeline:[${pid},"B${2000 + i}"]`, product_id: pid, product_name: pname, batch_number: `B${2000 + i}`, bmr_id: i % 13 === 12 ? null : 7000 + i, primary_state: st, state_sources: st === "MIXED" ? ["FG_BULK", "BOTTLED"] : [st],
      base_uom_code: uom, fg_bulk_on_hand_base_qty: bulk || null, bottled_on_hand_units: bottledUnits || null, bottled_on_hand_base_qty: bottledUnits ? bottledUnits * 0.5 : null,
      wip_started_on: st === "WIP" ? "2026-11-20" : null, wip_due_date: st === "WIP" ? "2026-12-02" : null, last_fg_bulk_updated: bulk ? "2026-12-05" : null, last_transfer_date: st === "TRANSFERRED" ? "2026-11-28" : null,
      corrected_batch_size: i % 13 === 12 ? null : 250, bmr_uom: i % 13 === 12 ? null : uom,
      material_issue_reference: { scope: "CURRENT_BATCH", as_of_date: today, cost_reference: ref, RM: issue("RM", i), PM: issue("PM", i + 1) },
      packed_stock_reference: bottledUnits ? { basis: "APPROVED_SKU_PRIME_COST", value: i % 4 === 1 ? null : bottledUnits * 48.25, observed_count: 2, qualified_count: i % 4 === 1 ? 0 : i % 4 === 2 ? 1 : 2, status: i % 4 === 1 ? "UNAVAILABLE" : i % 4 === 2 ? "PARTIAL" : "OBSERVED_LINES_VALUED" } : { basis: "APPROVED_SKU_PRIME_COST", value: null, observed_count: 0, qualified_count: 0, status: "UNAVAILABLE" },
      remaining_bulk_reference_value: bulk && i % 7 !== 3 ? Math.round(bulk * 58.4 * 100) / 100 : null,
    });
  }
  const decorate = (r) => {
    const pid = r.product_id, [size, uom] = r.sku_id ? PACKS[(r.sku_id - 40) % 12] : [null, null];
    return Object.assign(r, { product_name: nameOf(pid) }, clsOf(pid), { sku_pack_size: r.sku_id ? size : null, sku_pack_uom: r.sku_id ? uom : null, sku_name: r.sku_id && nameOf(pid) ? `${nameOf(pid)} ${size} ${uom}` : null });
  };
  receipts.forEach(decorate); skuRows.forEach(decorate); pipe.forEach(decorate);
  const FILTER_KEYS = ["category_id", "sub_category_id", "group_id", "sub_group_id"];
  const badScope = (a) => {
    const f = a.p_filters ?? {};
    if (typeof f !== "object" || Array.isArray(f) || String(a.p_search ?? "").trim().length > 200) return true;
    return Object.entries(f).some(([k, v]) => !FILTER_KEYS.includes(k) || !Number.isInteger(v) || v < 0);
  };
  const matchProduct = (pid, a) => {
    const q = String(a.p_search ?? "").trim().toLowerCase(), f = a.p_filters ?? {}, c = clsOf(pid), nm = (nameOf(pid) || "").toLowerCase();
    return (!q || nm.includes(q)) && FILTER_KEYS.every((k) => !(k in f) || (c[k] ?? 0) === f[k]);
  };
  const isScoped = (a) => !!(a.p_product_id || String(a.p_search ?? "").trim() || Object.keys(a.p_filters ?? {}).length);
  const scoped = (rows, a) => rows.filter((r) => (!a.p_product_id || Number(r.product_id) === Number(a.p_product_id)) && matchProduct(r.product_id, a));
  const inRange = (d, a) => !d || (d >= a.p_from && d <= a.p_to);
  const stat = (v) => (reconMode === "partial" ? v : "RECONCILED");
  const envelope = (a, rows, extra = {}) => {
    const total = rows.length, off = a.p_export ? 0 : a.p_offset || 0, lim = a.p_limit || 50;
    const cap = total > 20000;
    return { mode: a.p_mode, period_from: a.p_mode === "pipeline" ? null : a.p_from, as_of_date: a.p_mode === "pipeline" ? today : a.p_to, product_id: a.p_product_id ?? null, search: String(a.p_search ?? "").trim() || null, filters: a.p_filters ?? {}, currency: "INR", cost_reference: ref, coverage: "OBSERVED_SOURCE_EVIDENCE", plan_achievement_pct: null,
      total_rows: total, has_more: !a.p_export && total > off + lim, export_scope: !a.p_export ? "CURRENT_PAGE_ONLY" : cap ? "LIMIT_EXCEEDED" : "ALL_FILTERED",
      rows: a.p_export ? (cap ? [] : rows) : rows.slice(off, off + lim), ...extra };
  };
  mis.handlers.ei_production_performance = (a) => {
    if (failMode && failMode === a.p_mode) return fail("XX000", "synthetic server failure");
    if (badScope(a)) return fail("22023", "Invalid production product scope");
    if (a.p_mode === "pipeline" && (a.p_from || a.p_to)) return fail("22023", "Invalid production scope");
    if (a.p_mode !== "pipeline" && a.p_from > a.p_to) return fail("22023", "Invalid production scope");
    const m = a.p_mode;
    if (m === "manufacturing") return ok(envelope(a, scoped(receipts, a).filter((r) => inRange(r.receipt_date, a))));
    if (m === "filling-packing") return ok(envelope(a, scoped(skuRows, a).filter((r) => inRange(r.operational_date, a))));
    if (m === "pipeline") return ok(envelope(a, scoped(pipe, a)));
    if (m === "exceptions") {
      const rec = scoped(receipts, a).filter((r) => r.evidence_state !== "RECORDED").map((r) => ({ ...r, row_key: `receipt:${r.row_key}` }));
      const sku = scoped(skuRows, a).filter((r) => r.evidence_state !== "RECORDED" || r.manufacturing_coverage === "BULK_RECEIPT_UNVERIFIED");
      return ok(envelope(a, [...rec, ...sku], { observed_receipt_groups: receipts.length, observed_sku_rows: skuRows.length }));
    }
    const rc = scoped(receipts, a).filter((r) => inRange(r.receipt_date, a));
    const by = {};
    rc.forEach((r) => { by[r.uom] = by[r.uom] || { uom: r.uom, recorded_qty: 0, receipt_count: 0, ids: new Set() }; by[r.uom].recorded_qty += r.recorded_qty; by[r.uom].receipt_count += 1; if (r.bmr_id) by[r.uom].ids.add(r.bmr_id); });
    const valued = rc.filter((r) => r.receipt_reference_value !== null);
    const sumPacks = (measure) => scoped(skuRows, a).filter((r) => r.measure === measure && r.evidence_state === "RECORDED").reduce((x, r) => x + r.packs, 0);
    return ok(envelope(a, [], {
      receipt_quantities: Object.values(by).map((u) => ({ uom: u.uom, recorded_qty: Math.round(u.recorded_qty * 100) / 100, receipt_count: u.receipt_count, identified_batch_count: u.ids.size })), identified_batch_count: new Set(rc.filter((r) => r.bmr_id).map((r) => r.bmr_id)).size,
      sku_operations: [{ measure: "FG_TRANSFER", recorded_packs: sumPacks("FG_TRANSFER"), sku_line_count: scoped(skuRows, a).filter((r) => r.measure === "FG_TRANSFER" && r.evidence_state === "RECORDED").length }, { measure: "FILLING", recorded_packs: sumPacks("FILLING"), sku_line_count: scoped(skuRows, a).filter((r) => r.measure === "FILLING" && r.evidence_state === "RECORDED").length }],
      plans: optv("plans", "") === "none" ? [] : [{ id: 33, plan_month: "2026-11-01", window_from: "2026-11-01", window_to: "2026-11-30", status_observed_at: "2026-12-02T09:00:00Z", current_status: "RETROSPECTIVELY_APPLIED", status_as_of: a.p_to >= "2026-12-02" ? "APPLIED" : "UNVERIFIED_AS_OF" }, { id: 34, plan_month: "2026-12-01", window_from: "2026-12-01", window_to: "2026-12-31", status_observed_at: "2026-12-03T10:00:00Z", current_status: "DRAFT", status_as_of: "DRAFT" }],
      receipt_reference_value: valued.length && ref ? Math.round(valued.reduce((x, r) => x + r.receipt_reference_value, 0) * 100) / 100 : null, receipt_reference_valued_count: ref ? valued.length : 0, receipt_reference_observed_count: rc.length,
      receipt_reference_basis: "APPROVED_BULK_REFERENCE_RM_STORES_PM_EXCLUDED", receipt_reference_status: !ref || !valued.length ? "UNAVAILABLE" : stat(valued.length < rc.length ? "PARTIAL" : "OBSERVED_LINES_VALUED"),
      tally_transfer: isScoped(a) ? { snapshot: null, book_amount: null, line_count: null, amount_line_count: null, reconciliation_status: "UNAVAILABLE", scope_reason: "ALL_PRODUCT_BOOK_SNAPSHOT_NOT_ATTRIBUTABLE" } : { snapshot: "2026-12-08", book_amount: 1615383.46, line_count: 61, amount_line_count: 61, reconciliation_status: "NOT_CHECKED_BY_BOOK_TOTAL" }, observed_receipt_groups: rc.length, observed_sku_rows: skuRows.length }));
  };
  // ---- product lookup: canonical product master and classification hierarchy -----------------------------------------------------
  mis.handlers.ei_production_product_lookup = (a) => {
    if (failMode === "lookup") return fail("XX000", "synthetic lookup failure");
    if (badScope({ p_search: a.p_search, p_filters: a.p_filters })) return fail("22023", "Invalid production product scope");
    const limit = a.p_limit ?? 50, off = a.p_offset ?? 0;
    const rows = PRODUCTS.map(([pid, name]) => ({ product_id: pid, product_name: name, product_status: "Active", ...clsOf(pid) })).filter((p) => matchProduct(p.product_id, a)).sort((x, y) => x.product_name.localeCompare(y.product_name));
    const seen = new Set(), hierarchy = [];
    PRODUCTS.forEach(([pid]) => { const c = clsOf(pid), k = FILTER_KEYS.map((x) => c[x]).join("/"); if (!seen.has(k)) { seen.add(k); hierarchy.push(c); } });
    return ok({ search: String(a.p_search ?? "").trim() || null, filters: a.p_filters ?? {}, total_rows: rows.length, rows: rows.slice(off, off + limit), hierarchy });
  };
  // ---- Management Alerts ---------------------------------------------------------------------------------------------------------
  mis.handlers.ei_management_alerts = () => {
    if (alertsMode === "unavailable") return fail("PGRST202", "Could not find the function public.ei_management_alerts");
    // Canonical contract (migration 20261211034319): kind, area, rank, unit, title, summary, scope, comparison, denominator, entities, condition,
    // deep_link and a per-row assessment_refresh. Synthetic values only.
    const clear = alertsMode === "clear", states = alertsMode === "states", gap = alertsMode === "evidence";
    const U = (s, p) => ({ singular: s, plural: p });
    const pub = { state: "PUBLISHED", scheduled_for: "2026-12-11T09:45:00Z", last_attempt_at: "2026-12-11T09:45:05Z", last_attempt_status: "SUCCEEDED", computed_at: "2026-12-11T09:45:04Z", published_at: "2026-12-11T09:45:05Z", valid_until: "2026-12-11T13:45:00Z" };
    const gone = (st) => ({ state: st, scheduled_for: "2026-12-11T05:00:00Z", last_attempt_at: "2026-12-11T09:40:00Z", last_attempt_status: st === "REFRESH_FAILED" ? "FAILED" : st === "STALE" ? "SUCCEEDED" : null, computed_at: st === "MISSING" ? null : "2026-12-10T08:00:00Z", published_at: st === "MISSING" ? null : "2026-12-10T08:00:01Z", valid_until: st === "MISSING" ? null : "2026-12-10T16:00:00Z" });
    const mk = (key, area, kind, title, rank, unit, findings, extra = {}, date = "2026-12-10") => {
      const f = clear && findings !== null ? 0 : findings;
      const lost = (states && extra.__lost) || null;
      const { __lost, static: stat, ...rest } = extra;
      const base = { key, label: title, title, kind, area, rank, unit, severity: "REVIEW_ONLY", presentation_mode: rest.presentation_mode ?? (kind === "DATA_INTEGRITY" ? "INTEGRITY_COUNT" : "AFFECTED_POPULATION"), summary: `Synthetic summary for ${title}.` };
      // An unpublished row keeps its static metadata (summary, scope period/grain/basis, condition, mode) and withholds everything dynamic.
      if (lost) return { ...base, ...(rest.condition ? { condition: rest.condition } : {}), scope: stat || {}, findings: null, state: "UNAVAILABLE", evidence_date: lost === "MISSING" ? null : date, assessment_refresh: gone(lost) };
      return { ...base, findings: f, state: f === null ? "UNAVAILABLE" : f > 0 ? "REVIEW" : "CLEAR", evidence_date: date, summary: `Synthetic summary for ${title}.`, implication: `Synthetic implication for ${title}.`, next_step: `Review ${title} in the originating view.`, scope: { assessment_basis: "SYNTHETIC", assessment_date: "2026-12-11", source_evidence_date: date, entity_scope: area, completeness: f === null ? "UNAVAILABLE" : "OBSERVED" }, assessment_refresh: pub, ...rest };
    };
    const cmpFor = (cur, prev, thrPct, thrAbs) => ({ current_value: cur, previous_value: prev, absolute_change: cur - prev, percentage_change: Math.round(10000 * (cur - prev) / prev) / 100, threshold_percentage: thrPct, threshold_absolute: thrAbs, currency: "INR" });
    const ents = (n, cur, prev, grain = "PRODUCT") => Array.from({ length: n }, (_, i) => ({ entity_id: 101 + i, entity_type: grain, ...(grain === "PRODUCT_GROUP" ? { entity_name: `Herbal / Oils / Group ${i % 2 ? "B" : "A"}`, classification_path: ["Herbal", "Oils", `Group ${i % 2 ? "B" : "A"}`] } : i === 2 && grain === "PRODUCT" ? {} : { entity_name: `${grain === "REGION" ? "Region" : grain === "SELLING_GODOWN" ? "Godown" : grain === "OVERALL" ? "SASV" : "Product"} ${101 + i}` }), current_value: cur - i * 1000, previous_value: prev - i * 800, absolute_change: cur - prev - i * 200, percentage_change: -12.5 - i }));
    const GRAIN = { overall_decline: "OVERALL", regional_decline: "REGION", selling_godown_decline: "SELLING_GODOWN", product_group_decline: "PRODUCT_GROUP", product_decline: "PRODUCT", product_growth: "PRODUCT" };
    const sales = (period, rule, label, rank, unit, findings0, dir, cmp, n, lost) => { const findings = gap ? null : findings0; return mk(`sales.${rule}.${period.toLowerCase()}`, "SALES", "BUSINESS", `${label} · ${period}`, rank + (period === "FYTD" ? 10 : 0), unit, findings, {
      condition: dir > 0 ? "OPPORTUNITY" : "ADVERSE", __lost: lost, presentation_mode: rule === "overall_decline" ? "OVERALL_FINANCIAL_COMPARISON" : "AFFECTED_POPULATION",
      static: { period, assessment_basis: "MATCHED_ELAPSED_PRIOR_YEAR_NET_BILLED_INR", entity_scope: GRAIN[rule] },
      ...(gap ? { evidence_detail: { reason_codes: ["FULL_PERIOD_COMPARISON_INPUT_UNAVAILABLE", "UNCERTIFIED_ZERO_ACTIVITY"], uncertified_days: 3, explanation: "A completed load returned no Sales observations. Zero eligible Sales has not been verified." } } : {}),
      scope: { assessment_basis: "MATCHED_ELAPSED_PRIOR_YEAR_NET_BILLED_INR", assessment_date: "2026-12-11", period, period_start: period === "MTD" ? "2026-12-01" : "2026-04-01", period_end: "2026-12-10", comparison_start: period === "MTD" ? "2025-12-01" : "2025-04-01", comparison_end: "2025-12-10", entity_scope: GRAIN[rule], source_evidence_date: "2026-12-10", completeness: gap ? "DAILY_MAPPING_OR_OBSERVATION_GAP" : "RECONCILED_OBSERVED_SCOPE" },
      comparison: findings === null ? null : cmp, denominator: findings === null ? null : rule === "overall_decline" ? 1 : 24 + n, affected_entities: findings ? ents(Math.min(n, 5), cmp.current_value, cmp.previous_value, GRAIN[rule]) : [], metrics: { additivity: "NON_ADDITIVE_ACROSS_GRAINS_AND_PERIODS" },
      deep_link: { lens: "sales", panel: "exceptions" },
    }, "2026-12-10"); };
    const row = (key, ...a) => mk(key, ...a);
    const FGS = (c) => ({ assessment_basis: "GODOWN_STOCK_PACKS_DIVIDED_BY_MONTHLY_FORECAST_PACKS", assessment_date: "2026-12-11", entity_scope: "SKU_GODOWN", godown_codes: ["HO_IK", "KKD", "HO_OK"], source_evidence_date: "2026-12-11", completeness: c });
    const FGST = { entity_scope: "SKU_GODOWN", assessment_basis: "GODOWN_STOCK_PACKS_DIVIDED_BY_MONTHLY_FORECAST_PACKS" };
    const GODS = [{ godown_code: "HO_IK", forecast_positions: 516, stock_positions: 482, unobserved_positions: 34, explicit_zero_positions: 0, low_positions: 113, excess_positions: 156 }, { godown_code: "KKD", forecast_positions: 500, stock_positions: 446, unobserved_positions: 54, explicit_zero_positions: 0, low_positions: 61, excess_positions: 70 }, { godown_code: "HO_OK", forecast_positions: 510, stock_positions: 269, unobserved_positions: 241, explicit_zero_positions: 0, low_positions: 56, excess_positions: 55 }];
    const FGX = { evidence_detail: { reason_codes: ["PARTIAL_MATCHED_STOCK_EVIDENCE"], unobserved_positions: 329, explanation: "Some positive-demand positions have no valid explicit stock observation. Their stock quantity is unknown." } };
    const exposure = (v) => ({ exposure_amount: v, exposure_basis: { currency: "INR", basis: "COMPANY_POLARITY_NET_OF_IN_BAND_CREDITS" } });
    const all = [
      mk("production.overdue_wip", "PRODUCTION", "BUSINESS", "Overdue work in process", 10, U("WIP batch", "WIP batches"), 82, { deep_link: { lens: "production", panel: "pipeline" }, scope: { assessment_basis: "DUE_DATE_BEFORE_ASSESSMENT_DATE", assessment_date: "2026-12-11", source_evidence_date: "2026-12-11", entity_scope: "WIP_BATCHES", completeness: "OBSERVED" } }, "2026-12-11"),
      mk("sales.net_returns", "SALES", "BUSINESS", "SKUs with net recorded returns", 20, U("SKU", "SKUs"), 6, { evidence_basis: "RECORDED_NET_PACKAGE_COUNTS", deep_link: { lens: "sales", panel: "exceptions", activity: "NET_RETURNS" } }, "2026-11-24"),
      mk("production.evidence_gaps", "PRODUCTION", "DATA_INTEGRITY", "Production records requiring evidence review", 30, U("finding", "findings"), 5, { evidence_basis: "OBSERVED_PRODUCTION_RECORDS", findings_note: "Receipt groups and SKU event rows; not a count of distinct batches.", deep_link: { lens: "production", panel: "exceptions" } }),
      mk("fg.missing_log", "FINISHED_GOODS", "DATA_INTEGRITY", "FG transfer groups missing production log", 40, U("transfer group", "transfer groups"), 3, { denominator: 41 }),
      mk("fg.transfer_breakdown_mismatch", "FINISHED_GOODS", "DATA_INTEGRITY", "FG transfer groups with different pack breakdowns", 50, U("transfer group", "transfer groups"), null),
      mk("inventory.valuation_gap", "MATERIALS", "DATA_INTEGRITY", "Inventory valuation gaps", 60, U("inventory item", "inventory items"), 12, { deep_link: { lens: "inventory", panel: "exceptions" } }),
      mk("inventory.unclassified", "MATERIALS", "DATA_INTEGRITY", "Unclassified inventory", 70, U("inventory item", "inventory items"), 4, { deep_link: { lens: "inventory", panel: "exceptions" } }),
      mk("inventory.duplicate_identity", "MATERIALS", "DATA_INTEGRITY", "Duplicate inventory identities", 80, U("report row", "report rows"), 0, { deep_link: { lens: "inventory", panel: "exceptions" } }),
      mk("inventory.missing_identity", "MATERIALS", "DATA_INTEGRITY", "Missing inventory identities", 90, U("report row", "report rows"), 0, { deep_link: { lens: "inventory", panel: "exceptions" } }),
      mk("finance.debtor_kyc_incomplete", "FINANCE", "DATA_INTEGRITY", "Outstanding debtors without active KYC", 100, U("debtor", "debtors"), 328, { ...exposure(8421000.5), deep_link: alertsMode === "nokycdrill" ? null : { lens: "finance", panel: "debtor-kyc", partition: "unclassified" } }, "2026-12-08"),
      mk("sales.missing_measures", "SALES", "DATA_INTEGRITY", "SKUs with missing recorded sales measures", 110, U("SKU", "SKUs"), 2, { deep_link: { lens: "sales", panel: "exceptions", activity: "MISSING_MEASURES" } }),
      mk("sales.attribution_gaps", "SALES", "DATA_INTEGRITY", "Sales attribution and classification gaps", 120, U("status partition", "status partitions"), 3, { findings_note: "Counts distinct status partitions, not customers.", deep_link: { lens: "sales", panel: "exceptions", filters: { review: "attribution" } } }),
      sales("MTD", "overall_decline", "Overall sales decline", 201, U("organization", "organizations"), 1, -1, cmpFor(9200000, 11400000, 10, 100000), 1, states ? null : null),
      sales("MTD", "regional_decline", "Regional sales decline", 202, U("region", "regions"), 2, -1, cmpFor(3100000, 4300000, 10, 100000), 4),
      sales("MTD", "selling_godown_decline", "Selling-godown sales decline", 203, U("selling godown", "selling godowns"), 1, -1, cmpFor(2100000, 2600000, 10, 100000), 5),
      sales("MTD", "product_group_decline", "Product-group sales decline", 204, U("product group", "product groups"), 0, -1, cmpFor(5000000, 5100000, 10, 100000), 8),
      sales("MTD", "product_decline", "Product sales decline", 205, U("product", "products"), 7, -1, cmpFor(1800000, 2900000, 10, 50000), 40),
      sales("MTD", "product_growth", "Product sales growth opportunity", 206, U("product", "products"), 4, 1, cmpFor(2400000, 1500000, 10, 50000), 40),
      sales("FYTD", "overall_decline", "Overall sales decline", 201, U("organization", "organizations"), 0, -1, cmpFor(88000000, 86000000, 10, 100000), 1, states ? "MISSING" : null),
      sales("FYTD", "regional_decline", "Regional sales decline", 202, U("region", "regions"), 3, -1, cmpFor(31000000, 36000000, 10, 100000), 4, states ? "MISSING" : null),
      sales("FYTD", "selling_godown_decline", "Selling-godown sales decline", 203, U("selling godown", "selling godowns"), 0, -1, cmpFor(21000000, 21500000, 10, 100000), 5, states ? "MISSING" : null),
      sales("FYTD", "product_group_decline", "Product-group sales decline", 204, U("product group", "product groups"), 2, -1, cmpFor(50000000, 56000000, 10, 100000), 8, states ? "MISSING" : null),
      sales("FYTD", "product_decline", "Product sales decline", 205, U("product", "products"), 11, -1, cmpFor(18000000, 24000000, 10, 50000), 40, states ? "MISSING" : null),
      sales("FYTD", "product_growth", "Product sales growth opportunity", 206, U("product", "products"), 6, 1, cmpFor(24000000, 17000000, 10, 50000), 40, states ? "MISSING" : null),
      mk("sales.comparison_input_gaps", "SALES", "DATA_INTEGRITY", "Sales comparison evidence gaps", 230, U("assessment day", "assessment days"), 1, { denominator: 20 }),
      mk("sales.projection_reconciliation", "SALES", "DATA_INTEGRITY", "Sales daily and monthly projection variance", 240, U("projection comparison", "projection comparisons"), gap ? null : 0, gap ? { evidence_detail: { reason_codes: ["AWAITING_POST_SOURCE_PROJECTION_REFRESH"], expected_next_refresh_at: "2026-12-12T03:15:00Z", explanation: "The latest daily Sales load arrived after the last eligible monthly refresh. Comparison awaits the next scheduled refresh." } } : {}),
      mk("finance.aged_90", "FINANCE", "BUSINESS", "Long-aged receivables", 250, U("bill", "bills"), 2377, { presentation_mode: "EXPOSURE", ...exposure(9196295.78), metrics: { additivity: "OVERLAPPING_AGE_BANDS_AND_DEBTOR_EXPOSURE" }, scope: { assessment_basis: "LATEST_SNAPSHOT_BILL_DATE", assessment_date: "2026-12-11", source_evidence_date: "2026-12-08", entity_scope: "SUNDRY_DEBTORS", completeness: "OBSERVED_SNAPSHOT" } }, "2026-12-08"),
      mk("finance.aged_180", "FINANCE", "BUSINESS", "Very long-aged receivables", 251, U("bill", "bills"), 1976, { presentation_mode: "EXPOSURE", ...exposure(7144103.78), __lost: states ? "STALE" : null, metrics: { additivity: "OVERLAPPING_AGE_BANDS_AND_DEBTOR_EXPOSURE" } }, "2026-12-08"),
      mk("finance.significant_aged_debtors", "FINANCE", "BUSINESS", "Debtors with significant long-aged exposure", 252, U("identified debtor", "identified debtors"), 32, { presentation_mode: "EXPOSURE", ...exposure(6400000), metrics: { additivity: "SUBSET_OF_LONG_AGED_EXPOSURE" }, affected_entities: [{ debtor_id: 5501, entity_type: "DEBTOR", entity_name: "Sree Traders", exposure: 812000.5, bill_count: 4 }, { debtor_id: 5502, entity_type: "DEBTOR", exposure: 640000, bill_count: 2 }] }, "2026-12-08"),
      mk("fg.zero_demand_stock", "FINISHED_GOODS", "BUSINESS", "Active demand with explicitly recorded zero stock", 260, U("SKU and godown pair", "SKU and godown pairs"), null, { __lost: null, static: FGST, scope: FGS("PARTIAL_MATCHED_STOCK_EVIDENCE"), metrics: { godowns: GODS }, ...FGX }),
      mk("fg.low_demand_cover", "FINISHED_GOODS", "BUSINESS", "Finished goods below one month of cover", 261, U("SKU and godown pair", "SKU and godown pairs"), 230, { denominator: 1197, __lost: states ? "REFRESH_FAILED" : null, static: FGST, scope: FGS("PARTIAL_MATCHED_STOCK_EVIDENCE"), metrics: { godowns: GODS } }),
      mk("fg.excess_demand_cover", "FINISHED_GOODS", "BUSINESS", "Finished goods above six months of cover", 262, U("SKU and godown pair", "SKU and godown pairs"), 281, { denominator: 1197, scope: FGS("PARTIAL_MATCHED_STOCK_EVIDENCE"), metrics: { godowns: GODS } }),
      mk("fg.unobserved_demand_stock", "FINISHED_GOODS", "DATA_INTEGRITY", "Demand positions without usable stock evidence", 263, U("SKU and godown pair", "SKU and godown pairs"), 329, { denominator: 1526, scope: FGS("PARTIAL_MATCHED_STOCK_EVIDENCE"), metrics: { godowns: GODS } }),
    ];
    let rows = all;
    if (alertsMode === "nokyc") rows = rows.filter((r) => r.key !== "finance.debtor_kyc_incomplete");
    if (alertsMode === "nosales") rows = rows.filter((r) => r.area !== "SALES");
    if (alertsMode === "financeonly") rows = rows.filter((r) => r.area === "FINANCE");
    if (alertsMode === "legacy") rows = rows.filter((r) => r.rank <= 120).map((r) => ({ key: r.key, label: r.label, evidence_date: r.evidence_date, findings: r.findings, state: r.state, severity: r.severity, ...(r.deep_link ? { deep_link: r.deep_link } : {}), ...(r.exposure_amount !== undefined ? { exposure_amount: r.exposure_amount } : {}) }));
    if (alertsMode === "unknownstatus") rows = [...rows, { key: "future.check", label: "A future server check", title: "A future server check", kind: "FUTURE_KIND", area: "WAREHOUSE", rank: 999, unit: U("widget", "widgets"), findings: 2, state: "SOMETHING_NEW", severity: "REVIEW_ONLY", evidence_date: "2026-12-10", assessment_refresh: pub, deep_link: { lens: "warehouse", panel: "x" } }];
    rows = rows.slice().sort((x, y) => ((x.rank ?? 0) >= 200) - ((y.rank ?? 0) >= 200) || (x.key < y.key ? -1 : 1));
    const assessed = rows.filter((r) => r.state !== "UNAVAILABLE").length;
    return ok({ catalogue: "EXECUTIVE_REVIEW", coverage: "PARTIAL_CATALOGUE", partial_reason: "CATALOGUE_EXPANSION_IN_PROGRESS", served_at: "2026-12-11T10:02:11Z", generated_at: "2026-12-11T09:45:04Z", expected_checks: rows.length, checks_assessed: assessed, unavailable_checks: rows.length - assessed, rows });
  };
}
