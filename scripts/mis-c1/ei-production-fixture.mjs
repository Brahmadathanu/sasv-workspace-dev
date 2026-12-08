// Synthetic Production Performance and Management Alerts responses for the Executive Intelligence browser harness and the fixture preview.
// SYNTHETIC: invented products, batches and figures; the SHAPES are the SQL result keys of ei_production_performance (five modes) and
// ei_management_alerts() as installed by migration 20261208161725. Nothing here is production data or production acceptance.
// The function is stringified into the page, so it must stay self-contained (no imports, no closures over module scope).
//   URL/options: scale=large (2,590 pipeline rows), cost=none (no approved costing reference), alerts=nokyc|nosales|unavailable|clear|unknownstatus,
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
  const scoped = (rows, a) => (a.p_product_id ? rows.filter((r) => Number(r.product_id) === Number(a.p_product_id)) : rows);
  const inRange = (d, a) => !d || (d >= a.p_from && d <= a.p_to);
  const stat = (v) => (reconMode === "partial" ? v : "RECONCILED");
  const envelope = (a, rows, extra = {}) => {
    const total = rows.length, off = a.p_export ? 0 : a.p_offset || 0, lim = a.p_limit || 50;
    const cap = total > 20000;
    return { mode: a.p_mode, period_from: a.p_mode === "pipeline" ? null : a.p_from, as_of_date: a.p_mode === "pipeline" ? today : a.p_to, product_id: a.p_product_id ?? null, currency: "INR", cost_reference: ref, coverage: "OBSERVED_SOURCE_EVIDENCE", plan_achievement_pct: null,
      total_rows: total, has_more: !a.p_export && total > off + lim, export_scope: !a.p_export ? "CURRENT_PAGE_ONLY" : cap ? "LIMIT_EXCEEDED" : "ALL_FILTERED",
      rows: a.p_export ? (cap ? [] : rows) : rows.slice(off, off + lim), ...extra };
  };
  mis.handlers.ei_production_performance = (a) => {
    if (failMode && failMode === a.p_mode) return fail("XX000", "synthetic server failure");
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
    const sumPacks = (measure) => skuRows.filter((r) => r.measure === measure && r.evidence_state === "RECORDED").reduce((x, r) => x + r.packs, 0);
    return ok(envelope(a, [], {
      receipt_quantities: Object.values(by).map((u) => ({ uom: u.uom, recorded_qty: Math.round(u.recorded_qty * 100) / 100, receipt_count: u.receipt_count, identified_batch_count: u.ids.size })), identified_batch_count: new Set(rc.filter((r) => r.bmr_id).map((r) => r.bmr_id)).size,
      sku_operations: [{ measure: "FG_TRANSFER", recorded_packs: sumPacks("FG_TRANSFER"), sku_line_count: skuRows.filter((r) => r.measure === "FG_TRANSFER" && r.evidence_state === "RECORDED").length }, { measure: "FILLING", recorded_packs: sumPacks("FILLING"), sku_line_count: skuRows.filter((r) => r.measure === "FILLING" && r.evidence_state === "RECORDED").length }],
      plans: optv("plans", "") === "none" ? [] : [{ id: 33, plan_month: "2026-11-01", window_from: "2026-11-01", window_to: "2026-11-30", status_observed_at: "2026-12-02T09:00:00Z", current_status: "RETROSPECTIVELY_APPLIED", status_as_of: a.p_to >= "2026-12-02" ? "APPLIED" : "UNVERIFIED_AS_OF" }, { id: 34, plan_month: "2026-12-01", window_from: "2026-12-01", window_to: "2026-12-31", status_observed_at: "2026-12-03T10:00:00Z", current_status: "DRAFT", status_as_of: "DRAFT" }],
      receipt_reference_value: valued.length && ref ? Math.round(valued.reduce((x, r) => x + r.receipt_reference_value, 0) * 100) / 100 : null, receipt_reference_valued_count: ref ? valued.length : 0, receipt_reference_observed_count: rc.length,
      receipt_reference_basis: "APPROVED_BULK_REFERENCE_RM_STORES_PM_EXCLUDED", receipt_reference_status: !ref || !valued.length ? "UNAVAILABLE" : stat(valued.length < rc.length ? "PARTIAL" : "OBSERVED_LINES_VALUED"),
      tally_transfer: { snapshot: "2026-12-08", book_amount: 1615383.46, line_count: 61, amount_line_count: 61, reconciliation_status: "NOT_CHECKED_BY_BOOK_TOTAL" }, observed_receipt_groups: rc.length, observed_sku_rows: skuRows.length }));
  };
  // ---- Management Alerts ---------------------------------------------------------------------------------------------------------
  mis.handlers.ei_management_alerts = () => {
    if (alertsMode === "unavailable") return fail("PGRST202", "Could not find the function public.ei_management_alerts");
    const row = (key, label, findings, date, extra = {}) => ({ key, label, evidence_date: date, findings, state: findings === null ? "UNAVAILABLE" : findings > 0 ? "REVIEW" : "CLEAR", severity: "REVIEW_ONLY", ...extra });
    const clear = alertsMode === "clear";
    const rows = [
      row("fg.missing_log", "FG transfer groups missing production log", clear ? 0 : 3, "2026-12-08"),
      row("fg.transfer_breakdown_mismatch", "FG transfer groups with different pack breakdowns", null, null),
      alertsMode === "nokyc" ? null : row("finance.debtor_kyc_incomplete", "Outstanding debtors without active KYC", clear ? 0 : 328, "2026-12-08", { exposure_amount: 8421000.5, deep_link: alertsMode === "nokycdrill" ? null : { lens: "finance", panel: "debtor-kyc", partition: "unclassified" } }),
      row("inventory.duplicate_identity", "Duplicate inventory identities", 0, "2026-12-08", { deep_link: { lens: "inventory", panel: "exceptions" } }),
      row("inventory.missing_identity", "Missing inventory identities", 0, "2026-12-08", { deep_link: { lens: "inventory", panel: "exceptions" } }),
      row("inventory.unclassified", "Unclassified inventory", clear ? 0 : 4, "2026-12-08", { deep_link: { lens: "inventory", panel: "exceptions" } }),
      row("inventory.valuation_gap", "Inventory valuation gaps", clear ? 0 : 12, "2026-12-08", { deep_link: { lens: "inventory", panel: "exceptions" } }),
      row("production.evidence_gaps", "Production records requiring evidence review", clear ? 0 : 5, "2026-12-08", { evidence_basis: "OBSERVED_PRODUCTION_RECORDS", deep_link: { lens: "production", panel: "exceptions" } }),
      row("production.overdue_wip", "Overdue work in process", clear ? 0 : 82, "2026-12-08", { deep_link: { lens: "production", panel: "pipeline" } }),
      alertsMode === "nosales" ? null : row("sales.net_returns", "SKUs with net recorded returns", clear ? 0 : 6, "2026-11-24", { evidence_basis: "RECORDED_NET_PACKAGE_COUNTS", deep_link: { lens: "sales", panel: "exceptions", activity: "NET_RETURNS" } }),
      alertsMode === "unknownstatus" ? row("future.check", "A future server check", 2, "2026-12-08", { state: "SOMETHING_NEW", deep_link: { lens: "warehouse", panel: "x" } }) : null,
    ].filter(Boolean).sort((x, y) => (x.key < y.key ? -1 : 1));
    return ok({ catalogue: "EXECUTIVE_REVIEW", coverage: "PARTIAL_CATALOGUE", rows });
  };
}
