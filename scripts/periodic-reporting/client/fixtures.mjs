// Synthetic, production-SHAPED fixtures for the Periodic Management Reporting client. NOT real data.
// Row counts mirror the live reconciliation in PERIODIC_REPORTING_SERVER_EXECUTION.md (2,683 pipeline rows, 6,582 material lines,
// 584 SKUs, 104 manufacturing batches, 376 filling records, 70 exceptions, 81 plan batches) so paging and layout are exercised at scale.
// Names are generic product-family names; no customer, user or credential data appears here.

function prng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
const R = prng(20261215);
// New package/customer draws use their own stream so the original document values (and every figure asserted against them) stay exactly as before.
const R2 = prng(20261216);
const between2 = (a, b) => a + R2() * (b - a);
const pick = (a) => a[Math.floor(R() * a.length)];
const between = (a, b) => a + R() * (b - a);
const r2 = (x) => Math.round(x * 100) / 100;

const FORMS = ["Arishtam", "Asavam", "Kashayam", "Thailam", "Ghritam", "Churnam", "Gulika", "Lehyam", "Bhasmam", "Tablet", "Kuzhambu", "Rasayanam"];
const STEMS = ["Abhaya", "Ashoka", "Dasamoola", "Chyavana", "Triphala", "Kottamchukkadi", "Sudarsana", "Amrita", "Brahmi", "Ashwagandha", "Guduchi", "Haridra", "Jeeraka", "Karpooradi", "Lakshadi", "Mahanarayana", "Nimba", "Pathyadi", "Rasna", "Sarasvata", "Vilwadi", "Yashti", "Kumari", "Draksha", "Pippali", "Vasa", "Dhanwantara", "Balaguluchyadi", "Nalpamaradi", "Aragwadha"];
export const PRODUCTS = (() => { const out = []; let id = 100; for (const s of STEMS) for (const f of FORMS) { if (out.length >= 148) break; if (R() < 0.43) out.push({ id: id++, name: `${s} ${f}`, form: f }); } return out; })();
const UOM_OF = (f) => (["Thailam", "Arishtam", "Asavam", "Kashayam", "Kuzhambu"].includes(f) ? "L" : f === "Tablet" ? "Nos" : "Kg");
const REGIONS = ["Kerala — South", "Kerala — Central", "Kerala — North", "Tamil Nadu", "Karnataka", "Andhra & Telangana", "Rest of India", "Institutional & export"];
const MATERIALS_RM = ["Dasamoolam crude", "Sugar", "Jaggery", "Dhataki flowers", "Triphala dry", "Sesame oil", "Coconut oil", "Cow ghee", "Haritaki", "Amalaki", "Honey", "Guduchi stem", "Pippali", "Lodhra bark", "Musta", "Ashoka bark"];
const MATERIALS_PM = ["Bottle 200 ml", "Bottle 450 ml", "Cap 28 mm", "Label front", "Label back", "Carton 200 ml", "Carton 450 ml", "Shrink sleeve", "Jar 100 g", "Pouch 500 g", "Corrugated box 12s", "Tablet strip foil"];

const iso = (d) => d.toISOString().slice(0, 10);
const IST = (isoDate, hhmm = "11:44:55") => `${isoDate}T${hhmm}.688731+05:30`;

export function ctxFor(kind, end, gen = "2026-12-15T23:13:45.58466+05:30") {
  const e = new Date(end + "T00:00:00Z");
  const sub = (d, n) => iso(new Date(d.getTime() - n * 86400000));
  let from = end, prevFrom, prevTo, pyFrom, pyTo, mtd = end.slice(0, 7) + "-01";
  if (kind === "daily") { prevFrom = prevTo = sub(e, 1); pyFrom = pyTo = sub(e, 364); }
  else if (kind === "weekly") { from = sub(e, 6); prevFrom = sub(e, 13); prevTo = sub(e, 7); pyFrom = sub(e, 370); pyTo = sub(e, 364); }
  else { from = end.slice(0, 7) + "-01"; const pm = new Date(Date.UTC(+end.slice(0, 4), +end.slice(5, 7) - 2, 1)); prevFrom = iso(pm); prevTo = iso(new Date(Date.UTC(+end.slice(0, 4), +end.slice(5, 7) - 1, 0))); pyFrom = `${+end.slice(0, 4) - 1}${from.slice(4)}`; pyTo = `${+end.slice(0, 4) - 1}${end.slice(4)}`; }
  const y = +end.slice(0, 4), m = +end.slice(5, 7); const fy = m >= 4 ? y : y - 1;
  const next = iso(new Date(e.getTime() + 86400000));
  return {
    contract_version: 1, kind, report_id: `sasv:${kind}:${end}`, generated_at: gen, timezone: "Asia/Kolkata", from, to: end, start_inclusive: `${from}T00:00:00+05:30`, end_exclusive: `${next}T00:00:00+05:30`,
    previous_from: prevFrom, previous_to: prevTo, mtd_from: mtd, fy_from: `${fy}-04-01`, prior_year_from: pyFrom, prior_year_to: pyTo, prior_fy_from: `${fy - 1}-04-01`, prior_fy_to: pyTo, publication_state: "DRAFT",
  };
}

function money(base) { return r2(base * between(0.9, 1.1)); }
function salesSec(c, scale, status = "PROVISIONAL", { fytd = false, mtd = false } = {}) {
  const one = (from, to, amt, st = "PROVISIONAL") => ({ from, to, status: amt === null ? "UNAVAILABLE" : st, source_watermark: amt === null ? null : IST(c.to), observed_mapped_amount: amt });
  money(scale); // the original random draw is kept so later fixture values do not move
  const cur = r2(scale);
  const d = { current: one(fytd ? c.fy_from : mtd ? c.mtd_from : c.from, c.to, cur) };
  if (!fytd) d.previous = one(c.previous_from, c.previous_to, c.kind === "daily" && R() < 0 ? null : money(scale * 1.12));
  d.prior_year = one(fytd ? c.prior_fy_from : c.prior_year_from, fytd ? c.prior_fy_to : c.prior_year_to, money(scale * 0.95));
  return d;
}
const envelope = (c, key, extra) => ({ contract_version: 1, report_id: c.report_id, section: key, retrieved_at: "2026-12-15T23:13:45.58466+05:30", limit: null, offset: 0, status: "PROVISIONAL", scope: "PERIOD_FLOW", from: c.from, to: c.to, source: null, reason: null, data: null, ...extra });

// Deployed ei_sales_territory shape: each row carries CURRENT / PRECEDING / YEAR_AGO measure objects (sales_value, absolute_sales_value, actual_packages,
// billed_packages, purchasing_customers, ...; an absent period is null), and periods[] carries the server's own whole-scope totals (scope and selection).
// Every row sums EXACTLY to those totals (the first row absorbs the paisa residual), and distinct purchasing customers deliberately do NOT sum to the
// server's overall distinct count.
function groupRows(c, names, level, total) {
  const weights = names.map(() => R() ** 2.2 + 0.02);
  const sum = weights.reduce((a, b) => a + b, 0);
  const target = r2(total);
  const rows = names.map((n, i) => {
    const cur = r2((weights[i] / sum) * target);
    const pre = r2(cur * between(0.7, 1.3)), ya = R() < 0.1 ? null : r2(cur * between(0.65, 1.35));
    const aspB = r2(between(60, 900)), aspA = r2(between(60, 900));
    const meas = (v, k) => { const billed = Math.round(v / aspB), actual = billed + Math.round(between2(-4, 6)); return { sales_value: v, absolute_sales_value: v, billed_packages: billed, actual_packages: actual, purchasing_customers: Math.max(1, Math.round(billed / between2(3, 9))), mapped_customers: Math.max(1, Math.round(billed / 5)), source_ledgers: Math.max(1, Math.round(billed / 4)) }; };
    return {
      key: String(i + 1), label: n, current: meas(cur), preceding: meas(pre), year_ago: ya === null ? null : meas(ya),
      contribution_pct: r2((cur / target) * 100), preceding_delta: r2(cur - pre), year_ago_delta: ya === null ? null : r2(cur - ya), preceding_growth_pct: pre ? r2(((cur - pre) / pre) * 100) : null,
      year_ago_growth_pct: ya ? r2(((cur - ya) / ya) * 100) : null, asp_actual_package: aspA, asp_billed_package: aspB,
    };
  }).sort((a, b) => b.current.sales_value - a.current.sales_value);
  // exact additivity of the monetary amount across rows (to the paisa)
  const resid = Math.round(target * 100) - rows.reduce((a, r) => a + Math.round(r.current.sales_value * 100), 0);
  rows[0].current.sales_value = rows[0].current.absolute_sales_value = Math.round((rows[0].current.sales_value * 100 + resid)) / 100;
  // a net return keeps its sign: the smallest SKU row is a net return with negative package counts
  if (level === "sku") { const r = rows[rows.length - 1]; const was = r.current.sales_value; r.current = { ...r.current, sales_value: -1234.5, absolute_sales_value: 1234.5, billed_packages: -3, actual_packages: -3, purchasing_customers: 0 }; r.asp_billed_package = null; r.asp_actual_package = null; r.contribution_pct = null; rows[0].current.sales_value = Math.round((rows[0].current.sales_value + was + 1234.5) * 100) / 100; rows[0].current.absolute_sales_value = rows[0].current.sales_value; }
  const tot = (key, f) => rows.reduce((a, r) => a + (r[key]?.[f] ?? 0), 0);
  const per = (key, k, from, to) => { const m = { sales_value: r2(rows.reduce((a, r) => a + Math.round((r[key]?.sales_value ?? 0) * 100), 0) / 100), absolute_sales_value: null, actual_packages: tot(key, "actual_packages"), billed_packages: tot(key, "billed_packages") }; return { key: k, from, to, scope: { parent_rows: 1000, observed_days: 30, ...m }, selection: { ...m, purchasing_customers: Math.round(rows.reduce((a, r) => a + (r[key]?.purchasing_customers ?? 0), 0) * 0.62), mapped_customers: 400, source_ledgers: 500 } }; };
  return { rows, group: level, total: rows.length, anchor: c.to, period: "custom", has_more: false, export_scope: "ALL_FILTERED", comparison_basis: "CUSTOM_PERIODS", contribution_basis: "ELIGIBLE_SCOPE", import_completeness: "NOT_CERTIFIED", classification_basis: "CURRENT_VALID_ACTIVE_KYC",
    periods: [per("current", "CURRENT", c.from, c.to), per("preceding", "PRECEDING", c.previous_from, c.previous_to), per("year_ago", "YEAR_AGO", c.prior_year_from, c.prior_year_to)] };
}

function receiptsSummary(k, c, mode = "summary") {
  return {
    mode, rows: [], plans: [{ id: 41, plan_month: c.to.slice(0, 7) + "-01", window_from: c.to.slice(0, 7) + "-01", window_to: c.to, current_status: "APPLIED", status_as_of: c.to, status_observed_at: IST(c.to, "22:58:39") }],
    coverage: "OBSERVED_RECORDS", currency: "INR", has_more: false, as_of_date: c.to, total_rows: 0, period_from: c.from, export_scope: "ALL_FILTERED", cost_reference: { run_id: 88, period_start: c.from, valuation_date: c.to, approved_at: IST(c.to, "09:00:00") },
    receipt_quantities: [{ uom: "Kg", recorded_qty: r2(9123.41 * k), receipt_count: Math.round(97 * k), identified_batch_count: Math.round(72 * k) }, { uom: "L", recorded_qty: r2(6395.2 * k), receipt_count: Math.max(1, Math.round(5 * k)), identified_batch_count: Math.max(1, Math.round(4 * k)) }, { uom: "Nos", recorded_qty: Math.round(75000 * k), receipt_count: Math.max(1, Math.round(2 * k)), identified_batch_count: Math.max(1, Math.round(2 * k)) }],
    sku_operations: [{ measure: "FILLING", recorded_packs: Math.round(115578 * k), sku_line_count: Math.round(191 * k) + 1 }, { measure: "FG_TRANSFER", recorded_packs: Math.round(110170 * k), sku_line_count: Math.round(185 * k) + 1 }],
    identified_batch_count: Math.round(78 * k), observed_receipt_groups: Math.round(104 * k), observed_sku_rows: Math.round(376 * k), plan_achievement_pct: null,
    receipt_reference_basis: "BULK_RECEIPT_COVERED_REFERENCE", receipt_reference_value: r2(6234112.5 * k), receipt_reference_status: "PARTIAL_COVERAGE", receipt_reference_valued_count: Math.round(88 * k), receipt_reference_observed_count: Math.round(104 * k),
    tally_transfer: { scope_reason: "ALL_PRODUCT_BOOK_SNAPSHOT_NOT_ATTRIBUTABLE", snapshot: null, book_amount: null, line_count: Math.round(185 * k), amount_line_count: 0, reconciliation_status: "NOT_CHECKED_BY_BOOK_TOTAL" },
  };
}
const kFor = (kind) => ({ daily: 0.045, weekly: 0.24, monthly: 1 }[kind]);

function manufacturingRows(c) {
  const rows = []; let n = 0;
  for (const p of PRODUCTS.slice(0, 104)) {
    const uom = UOM_OF(p.form), size = uom === "Nos" ? 25000 : pick([200, 250, 400, 500, 800, 1000]);
    const std = r2(size * between(0.92, 0.99)), cum = r2(std * between(0.82, 1.08)), bn = `${pick(["A", "B", "C"])}${100 + (n % 80)}`;
    const receipts = R() < 0.25 ? 2 : 1;
    for (let i = 0; i < receipts; i++) {
      rows.push({ row_key: `receipt:${n}:${i}`, product_id: p.id, product_name: p.name, batch_number: bn, bmr_id: 5000 + n, bmr_uom: uom, uom, receipt_date: `${c.to.slice(0, 7)}-${String(1 + ((n + i * 5) % 28)).padStart(2, "0")}`, evidence_date: c.to, recorded_qty: r2(cum / receipts), net_qty: r2(cum / receipts), evidence_state: "RECORDED", corrected_batch_size: size, current_corrected_batch_size: size, standard_finished_qty: std, planned_batch_size: size, planned_standard_finished_qty: std, cumulative_recorded_qty: cum, actual_manufacturing_yield_pct: r2((cum / std) * 100), process_loss_pct: r2(between(1, 6)), plan_status: "APPLIED", lifecycle_status: "ACTIVE", completion_status: "NOT_CERTIFIED", receipt_reference_value: R() < 0.85 ? r2(cum * between(80, 320)) : null, category_name: "Classical", sub_category_name: p.form, group_name: p.form, source_id: 9000 + n });
    }
    n++;
  }
  return rows;
}
function skuRows(c, count, measureMix, ex = false) {
  const rows = [];
  for (let i = 0; i < count; i++) {
    const p = PRODUCTS[i % PRODUCTS.length], measure = measureMix === "mix" ? (i % 2 ? "FILLING" : "FG_TRANSFER") : "FILLING";
    const pack = pick([100, 200, 450, 500, 1000]);
    rows.push({ row_key: `${ex && i % 3 === 0 ? "receipt" : "sku"}:${i}`, event_id: 7000 + i, work_log_id: 12000 + i, event_type: measure, measure, product_id: p.id, product_name: p.name, sku_id: 3000 + i, sku_name: `${p.name} ${pack} ${UOM_OF(p.form) === "L" ? "ml" : "g"}`, sku_pack_size: pack, sku_pack_uom: UOM_OF(p.form) === "L" ? "mL" : "g", batch_number: `${pick(["A", "B", "C"])}${100 + (i % 80)}`, packs: Math.round(between(40, 2800)), operational_date: `${c.to.slice(0, 7)}-${String(1 + (i % 28)).padStart(2, "0")}`, evidence_state: ex ? pick(["RECORDED", "REVERSED", "UNVERIFIED"]) : "RECORDED", manufacturing_coverage: R() < 0.12 ? "BULK_RECEIPT_UNVERIFIED" : "BULK_RECEIPT_OBSERVED", recorded_qty: ex ? r2(between(10, 400)) : undefined, uom: UOM_OF(p.form) });
  }
  return rows;
}
// SYNTHETIC FIXTURE: the deployed pipeline rows do not yet carry the Production Execution Queue gate fields; they are added here (deterministically, from the row index, so the
// PRNG stream is untouched) to exercise the client model that will consume them once the server enhancement specified in the receipt is deployed.
function pipelineRows(c, gates = "full") {
  const mix = [["TRANSFERRED_ONLY", 2304], ["NOT_INITIATED", 197], ["WIP", 116], ["FG_BULK", 49], ["BOTTLED", 8], ["MIXED", 9]];
  const rows = []; let n = 0;
  for (const [state, count] of mix) for (let i = 0; i < count; i++, n++) {
    const p = PRODUCTS[n % PRODUCTS.length], uom = UOM_OF(p.form);
    const row = { row_key: `pipe:${n}`, product_id: p.id, product_name: p.name, batch_number: `${pick(["A", "B", "C", "D"])}${100 + (n % 150)}`, bmr_id: 5000 + (n % 4000), primary_state: state, state_sources: [state], base_uom_code: uom, bmr_uom: uom, corrected_batch_size: pick([200, 400, 500, 800]), sku_pack_uom: null };
    if (state === "WIP") { const due = iso(new Date(Date.UTC(2026, 10, 20) + Math.floor(R() * 40) * 86400000)); row.wip_started_on = iso(new Date(Date.UTC(2026, 10, 1) + Math.floor(R() * 30) * 86400000)); row.wip_due_date = due; row.material_issue_reference = { RM: { value: r2(between(5e3, 9e4)), status: "COMPLETE", observed_count: 6, qualified_count: 6 }, PM: { value: null, status: "UNAVAILABLE" } }; }
    if (state === "FG_BULK" || state === "MIXED") { row.fg_bulk_on_hand_base_qty = r2(between(20, 900)); row.remaining_bulk_reference_value = R() < 0.8 ? r2(between(1e4, 2e5)) : null; row.last_fg_bulk_updated = "2026-12-10"; }
    if (state === "BOTTLED" || state === "MIXED") { row.bottled_on_hand_units = Math.round(between(100, 4000)); row.bottled_on_hand_base_qty = r2(between(30, 600)); }
    if (state === "TRANSFERRED_ONLY") row.last_transfer_date = "2026-11-" + String(1 + (n % 28)).padStart(2, "0");
    // Live shape: the queue gates cover active batches only (transferred-only history is outside the queue). "full" = every active row; "live" = ~6% of active rows
    // unmatched (359 of 382 in production); "partial" = about a third of active rows unmatched; "all" = every row including history; "none" = no gate fields.
    const active = state !== "TRANSFERRED_ONLY", has = gates === "all" || (active && (gates === "full" || (gates === "live" && n % 17 !== 0) || (gates === "partial" && n % 3 !== 0)));
    if (has) {
      const rmB = ["WIP", "NOT_INITIATED", "MIXED"].includes(state) && n % 6 === 0, pmB = active && n % 5 === 0;
      Object.assign(row, { rm_gate_status: rmB ? "RM_BLOCKED" : "RM_OK", is_rm_ok_for_stage: !rmB, pm_gate_status: pmB ? "PM_BLOCKED" : "PM_OK", is_pm_blocked: pmB, gate_snapshot_refreshed_at: "2026-12-17T11:40:00+05:30" });
    }
    rows.push(row);
  }
  return rows;
}
function planRows(c) {
  const rows = []; let withReceipt = 0, linked = 0;
  for (let i = 0; i < 81; i++) {
    const p = PRODUCTS[(i * 3) % PRODUCTS.length];
    const mapped = i < 80, rec = mapped && i < 14; if (mapped) linked++; if (rec) withReceipt++;
    rows.push({ batch_id: 600 + i, header_id: 41, product_id: p.id, product_name: p.name, bmr_id: mapped ? 5000 + i : null, mapped_bn: mapped ? `A${100 + i}` : null, batch_size: pick([200, 400, 500]), mapped_uom: UOM_OF(p.form), bmr_linked_at: mapped ? "2026-11-02T10:00:00+05:30" : null, chronology_status: mapped ? (i === 9 ? "LINKED_AFTER_COMMENCEMENT" : "VALID") : "UNMAPPED", commenced_on: mapped ? "2026-11-03" : null, plan_observed_at: IST(c.to, "22:58:39"), first_receipt: rec ? "2026-11-" + String(5 + (i % 20)).padStart(2, "0") : null, ambiguous_link: i === 31 });
  }
  return { month: c.to.slice(0, 7) + "-01", through: c.to, applied_batches: 81, linked, with_receipt: withReceipt, observed_receipt_pct: r2((100 * withReceipt) / 81), rows };
}
function shortageRows() {
  const spec = [["ISSUE_PENDING_STOCK_AVAILABLE", 3634], ["RESERVATION_OR_EVIDENCE_REVIEW", 1447], ["REVIEW", 923], ["STOCK_GAP_RECEIVING_UNKNOWN", 461], ["PHYSICAL_SHORTAGE", 117]];
  const rows = []; let n = 0;
  for (const [a, count] of spec) for (let i = 0; i < count; i++, n++) {
    const kind = a === "PHYSICAL_SHORTAGE" ? (i < 40 ? "RM" : "PM") : a === "STOCK_GAP_RECEIVING_UNKNOWN" ? "RM" : (R() < 0.45 ? "PM" : "RM");
    const p = PRODUCTS[n % PRODUCTS.length], mats = kind === "RM" ? MATERIALS_RM : MATERIALS_PM, mat = mats[n % mats.length], req = r2(between(5, 600));
    const ready = a === "PHYSICAL_SHORTAGE" || a === "STOCK_GAP_RECEIVING_UNKNOWN" ? r2(req * between(0.1, 0.8)) : r2(req * between(1, 1.6));
    rows.push({ kind, product_id: p.id, product_name: p.name, batch_number: `${pick(["A", "B", "C"])}${100 + (n % 150)}`, top_sku_id: 3000 + (n % 500), primary_state: pick(["WIP", "NOT_INITIATED"]), material_id: 10 + (n % mats.length), material: mat, uom: kind === "RM" ? pick(["Kg", "L"]) : "Nos", required: req, ready, receiving: kind === "RM" && a !== "STOCK_GAP_RECEIVING_UNKNOWN" ? r2(between(0, 40)) : null, available: ready, shortage: a === "PHYSICAL_SHORTAGE" ? r2(req - ready) : 0, source_class: a === "PHYSICAL_SHORTAGE" ? "BLOCKING_SHORTAGE" : "SUFFICIENT_MANDATORY", refreshed_at: IST("2026-12-15", "10:00:00"), snapshot_refreshed_at: IST("2026-12-15", "09:58:00"), assessment: a });
  }
  return { rows, oldest_refresh: IST("2026-12-15", "09:58:00"), newest_refresh: IST("2026-12-15", "10:00:00") };
}
function financeData() {
  const g = (key, label, tot, scale) => { const b = [0.34, 0.27, 0.19, 0.12, 0.08].map((x) => r2(x * tot)); return { group: key, label, bucket_amounts: b.slice(0, 4), bucket_bill_counts: [120, 96, 61, 40], total_amount: r2(b.slice(0, 4).reduce((a, x) => a + x, 0) + tot * 0.08), bill_count: 330, party_count: Math.round(scale), oldest_age_days: 412, weighted_avg_age_days: 58.4, undated_amount: r2(tot * 0.08), undated_bill_count: 13 }; };
  return { as_of: "2026-12-15", basis: "bill_date", bounds: [30, 60, 90], groups: [g("payables", "Payables — Sundry Creditors", 21400000, 140), g("receivables", "Receivables — Sundry Debtors", 48600000, 310)] };
}
// SYNTHETIC FIXTURE: per-category in-stock / zero / negative / missing counts and governed priority items (notably IND) are NOT in the deployed contract yet; they are added only
// when `categoryEvidence` is requested, to exercise the client model against the enhancement specified in the receipt.
const decorateCategories = (extras, d) => {
  if (!extras) return d;
  const x = { RM: { in_stock_rows: 2000, zero_rows: 400, negative_rows: 2, missing_quantity_rows: 8 }, PM: { in_stock_rows: 1700, zero_rows: 150, negative_rows: 1, missing_quantity_rows: 9 }, IND: { in_stock_rows: 930, zero_rows: 30, negative_rows: 0, missing_quantity_rows: 1 } };
  d.by_category = d.by_category.map((c) => ({ ...c, ...x[c.code] }));
  d.by_category.find((c) => c.code === "IND").priority_items = [{ item_id: 9101, name: "Industrial LPG cylinder, 19 kg commercial", uom: "NOS", stock_qty: 6, monthly_consumption: 24, months_of_cover: 0.25, rank: 1, basis: "GOVERNED_CONSUMPTION_COVER" }];
  return d;
};
const materialsData = (same = false, extras = false) => decorateCategories(extras, { contract: "inventory_scope_analytics_v1", as_of: same ? "2026-12-14" : null, report_date: "2026-12-15", scope: { rows: 5231, valued_rows: 4890, known_value: 183400000, zero_quantity: 410, negative_quantity: 3, missing_quantity: 0, no_usable_rate: 341 }, by_category: [{ code: "RM", label: "Raw materials", rows: 2410, known_value: 91200000, no_usable_rate: 120 }, { code: "PM", label: "Packing materials", rows: 1860, known_value: 38400000, no_usable_rate: 190 }, { code: "IND", label: "Indirect materials", rows: 961, known_value: 53800000, no_usable_rate: 31 }], source_dates: same ? { rm: "2026-12-14", plm: "2026-12-14", consumable: "2026-12-14", fuel: "2026-12-14" } : { rm: "2026-12-14", plm: "2026-12-12", consumable: "2026-12-10", fuel: "2026-12-14" } });
// get_mis_finished_goods_scope_analytics as deployed: statuses is an ARRAY of { key, skus, stock_value } (all seven mutually exclusive cover statuses).
const FG_ROWS = [["NEGATIVE_STOCK", 2, -12000.5], ["ZERO_STOCK", 182, 0], ["BELOW_1_MONTH", 74, 9112345.25], ["ONE_TO_THREE_MONTHS", 120, 21700000], ["THREE_TO_SIX_MONTHS", 60, 18900000], ["ABOVE_6_MONTHS", 51, 14300000], ["COVER_UNAVAILABLE", 95, null]];
const fgData = () => { const known = FG_ROWS.reduce((a, r) => a + Math.round((r[2] ?? 0) * 100), 0); const last = (7620000000 - known) / 100; return { contract: "fg_scope_analytics_v1", as_of: "2026-12-14", report_date: "2026-12-15", scope: { skus: 584, skus_with_stock: 402, missing_stock_cells: 0, missing_forecast_cells: 12, stock_value: { overall: 76200000, ik: 41000000, kkd: 20200000, ok: 15000000 }, stock_units: { overall: 612000 }, forecast_units: { overall: null } }, statuses: FG_ROWS.map(([key, skus, v]) => ({ key, skus, stock_value: key === "COVER_UNAVAILABLE" ? last : v })), whole_business_stock_evidence: null, source_limitations: "Sparse stock omissions are zero only for accepted, reconciled godowns." }; };
function alertsData(namedSku = false) {
  const areas = ["SALES", "FINANCE", "FINISHED_GOODS", "MATERIALS", "PRODUCTION"];
  const rows = Array.from({ length: 22 }, (_, i) => ({ key: `chk_${i}`, label: `Check ${i}`, title: ["WIP batches past due", "SKUs with zero finished-goods stock", "Debtor balances over 90 days", "Materials without a usable rate", "Territories below preceding period", "Filling records without bulk evidence"][i % 6] + (i >= 6 ? ` (${i})` : ""), kind: i % 5 === 0 ? "DATA_INTEGRITY" : "BUSINESS", area: areas[i % 5], rank: i + 1, state: i % 7 === 3 ? "UNAVAILABLE" : i % 3 === 0 ? "CLEAR" : "REVIEW", findings: i % 7 === 3 ? null : i % 3 === 0 ? 0 : Math.round(between(1, 120)), unit: { singular: "item", plural: "items" }, severity: "REVIEW_ONLY", condition: "ATTENTION", evidence_date: "2026-12-15", denominator: 500, assessment_refresh: { state: "PUBLISHED" } }));
  // The deployed finished-goods rules return counts, a denominator and metrics for SKU-and-godown positions, and NO affected_entities.
  const fgRule = (key, title, rank, findings, denominator) => ({ key, label: title, title, kind: "BUSINESS", area: "FINISHED_GOODS", rank, state: findings > 0 ? "REVIEW" : "CLEAR", findings, unit: { singular: "SKU and godown pair", plural: "SKU and godown pairs" }, severity: "REVIEW_ONLY", condition: "ATTENTION", evidence_date: "2026-12-14", denominator, assessment_refresh: { state: "PUBLISHED" }, scope: { assessment_basis: "GODOWN_STOCK_PACKS_DIVIDED_BY_MONTHLY_FORECAST_PACKS", entity_scope: "SKU_GODOWN", completeness: "OBSERVED_MATCHED_STOCK_EVIDENCE" }, metrics: { positive_forecast_positions: denominator } });
  // SYNTHETIC FIXTURE in the shape deployed by migration 20261217041404 (affected_entities on the two FG rules); `rank` is present only when the demand population is fully assessed.
  const ent = (rank, ranked) => ({ entity_type: "SKU_GODOWN", sku_id: 4100 + rank, sku_name: rank === 1 ? "Kottamchukkadi Thailam Classical Preparation, 450 ml" : `Sample Tailam ${rank * 100} ml`, godown: "KKD_MAIN", godown_id: 3, stock_packs: rank === 1 ? 0 : 40 * rank, monthly_packs: 900 - rank * 50, months_of_cover: rank === 1 ? 0 : 0.3 * rank, evidence_date: "2026-12-14", observed_rank: rank, ...(ranked ? { rank } : {}) });
  rows.push(fgRule("fg.zero_demand_stock", "Active demand with explicitly recorded zero stock", 260, 17, 640), fgRule("fg.low_demand_cover", "Finished goods below one month of cover", 261, 31, 640));
  if (namedSku) { const ranked = namedSku === "ranked"; for (const r of rows) if (r.key === "fg.zero_demand_stock" || r.key === "fg.low_demand_cover") r.affected_entities = ranked ? [1, 2, 3].map((i) => ent(i, true)) : [ent(1, false)]; }
  return { rows, coverage: "PARTIAL_CATALOGUE", catalogue: "v1", served_at: IST("2026-12-15"), generated_at: IST("2026-12-15"), checks_assessed: 15, expected_checks: 29, unavailable_checks: 14 };
}
function procurementData(c) {
  const rows = Array.from({ length: 345 }, (_, i) => ({ source_kind: i % 3 ? "RM" : "PM", inv_stock_item_id: 800 + i, name: (i % 3 ? MATERIALS_RM : MATERIALS_PM)[i % 12] + ` #${i}`, last_voucher: `${c.to.slice(0, 7)}-${String(1 + (i % 28)).padStart(2, "0")}`, observed_inr: r2(between(2000, 90000)) }));
  return { rows, observed_inr: r2(rows.reduce((a, r) => a + r.observed_inr, 0)), last_voucher: `${c.to.slice(0, 7)}-28`, total_rows: rows.length, has_more: false };
}
const kycData = () => ({ source: "ei_debtor_kyc_overview", summary: { registered: 842, active: 701, active_verified: 598, pending: 64, draft: 22, inactive: 141, missing_profile: 18 }, groups: [] });
const valueData = (c) => ({ status: "PARTIAL_COVERAGE", report_month: c.from, as_of_date: c.to, plan_status: "UNAVAILABLE_PENDING_FROZEN_PLAN", comparability: "NOT_COMPARABLE", cost_reference_basis: "BULK_RECEIPT_COVERED_REFERENCE", receipt_value_status: "PARTIAL_COVERAGE", receipt_event_count: 104, receipt_unvalued_count: 16, completed_reference_value: null, receipt_reference_covered_value: 6234112.5, planned_product_count: 81, planned_unvalued_count: 81, transfer_reconciliation_status: "NOT_CHECKED_BY_BOOK_TOTAL", plan_achievement_pct: null });
function pageable(c, key, data, extra) { return envelope(c, key, { status: "PROVISIONAL", data, ...extra }); }


// Deterministic links between recorded PHYSICAL_SHORTAGE lines and batches in process (the first physical lines are rewritten, so row counts do not change):
// batch 0 is short of BOTH a raw and a packing material (RM/PM overlap), the long-named raw material holds up three batches.
export const LONG_MATERIAL = "Kottamchukkadi Thailam base: virgin cold-pressed coconut oil, food grade, bulk drum of 190 litres";
function linkShortages(rows, pipe) {
  const due = pipe.filter((r) => r.primary_state === "WIP").slice(0, 4);
  const phys = rows.filter((r) => r.assessment === "PHYSICAL_SHORTAGE");
  const set = (line, d, kind, id, material, uom) => Object.assign(line, { product_id: d.product_id, product_name: d.product_name, batch_number: d.batch_number, kind, material_id: id, material, uom, required: 100, ready: 40, available: 40, shortage: 60, primary_state: "WIP" });
  const plan = [[0, "RM", 7001, LONG_MATERIAL, "L"], [0, "PM", 7002, "Bottle 450 ml", "Nos"], [1, "RM", 7001, LONG_MATERIAL, "L"], [2, "PM", 7002, "Bottle 450 ml", "Nos"], [2, "RM", 7003, "Sugar", "Kg"], [3, "RM", 7001, LONG_MATERIAL, "L"]];
  plan.forEach(([i, kind, id, name, uom], k) => { if (due[i] && phys[k]) set(phys[k], due[i], kind, id, name, uom); });
}

// A full management document set: { sectionKey: envelope }.
// SYNTHETIC FIXTURE in the deployed shape of peq_material_blocker_evidence_v1 (migration 20261217072142), built from the fixture pipeline gates so the counts reconcile.
// mode: "full" (authorised export with trace rows) | "preview" (no trace rows, top 10 materials) | "partial" (one unresolved PM batch group) | false (absent).
const RM_MATS = [[9001, "Ginger, dried, premium grade", null], [9002, "Cow ghee", "Kg"], [9003, "Sesame oil, cold pressed", "L"], [9004, LONG_MATERIAL, "L"], [9005, "Jaggery", "Kg"]];
const PM_MATS = [[9101, "28 MM ROPP cap, gold", "Nos"], [9102, "Bottle 450 ml amber", "Nos"], [9103, "Carton, 12 pack", "Nos"], [9104, "Label, front, 450 ml", "Nos"]];
const CLASS_OF = { RM: ["RM_SHORTAGE", "UNASSIGNED_ISSUE", "RM_SHORTAGE"], PM: ["MANDATORY", "MANDATORY", "LABEL_OVERRIDE", "UNASSIGNED_ISSUE"] };
export function blockerEvidenceFixture(pipe, mode) {
  if (!mode) return null;
  const act = pipe.filter((r) => r.primary_state !== "TRANSFERRED_ONLY" && "is_pm_blocked" in r);
  const rows = [], cats = [];
  for (const kind of ["RM", "PM"]) {
    const mats = kind === "RM" ? RM_MATS : PM_MATS, blocked = act.filter((r) => (kind === "RM" ? r.is_rm_ok_for_stage === false : r.is_pm_blocked === true));
    let explained = 0, lines = 0; const by = new Map(), reason = new Map();
    blocked.forEach((r, i) => {
      if (mode === "partial" && kind === "PM" && i % 40 === 39) return; // unresolved: blocked gate without a named material
      explained++;
      const picks = i % 4 === 0 ? [0, 1] : [i % mats.length];
      for (const mi of picks) {
        const [id, name, uom] = mats[mi % mats.length], cls = CLASS_OF[kind][(i + mi) % CLASS_OF[kind].length];
        rows.push({ kind, product_id: r.product_id, batch_number: r.batch_number, primary_state: r.primary_state, material_id: id, material: name, uom, blocker_class: cls }); lines++;
        const m = by.get(id) || { id, name, uom, batches: new Set(), lines: 0, cls: {} }; m.batches.add(`${r.product_id}|${r.batch_number}`); m.lines++; (m.cls[cls] = m.cls[cls] || new Set()).add(`${r.product_id}|${r.batch_number}`); by.set(id, m);
        const rs = reason.get(cls) || { lines: 0, batches: new Set() }; rs.lines++; rs.batches.add(`${r.product_id}|${r.batch_number}`); reason.set(cls, rs);
      }
    });
    const items = [...by.values()].sort((a, b) => b.batches.size - a.batches.size || b.lines - a.lines || (a.name < b.name ? -1 : 1) || a.id - b.id).map((m, i) => ({ material_id: m.id, material: m.name, uom: m.uom, affected_batches: m.batches.size, blocker_lines: m.lines, shortage_class_batches: (m.cls.RM_SHORTAGE || new Set()).size, unassigned_issue_batches: (m.cls.UNASSIGNED_ISSUE || new Set()).size, mandatory_batches: (m.cls.MANDATORY || new Set()).size, label_override_batches: (m.cls.LABEL_OVERRIDE || new Set()).size, rank: i + 1, evidence_state: "OBSERVED_COMPLETE" }));
    cats.push({ kind, assessed_batches: act.length, gate_blocked_batches: blocked.length, explained_batches: explained, unexplained_batches: blocked.length - explained, blocker_lines: lines, named_materials: items.length, evidence_state: blocked.length === explained ? "OBSERVED_COMPLETE" : "PARTIAL", priority_items: items.slice(0, 10),
      reason_breakdown: [...reason.entries()].map(([cls, v]) => ({ blocker_class: cls, blocker_lines: v.lines, affected_batches: v.batches.size })) });
  }
  const out = { contract: "peq_material_blocker_evidence_v1", basis: "CURRENT_QUEUE_GATE_MATCHED_BLOCKERS", month_start: "2026-12-01", queue_batch_count: act.length, oldest_queue_refresh: "2026-12-17T11:40:00+05:30", newest_queue_refresh: "2026-12-17T11:40:00+05:30", line_count: rows.length, rows_included: mode === "preview" ? 0 : rows.length, categories: cats };
  if (mode !== "preview") out.rows = rows;
  return out;
}

// SYNTHETIC FIXTURE in the shape of INDEPENDENT_STAGE_MATERIAL_EVIDENCE_V1 (sections.material_shortages.data.independent_material_evidence) and PIPELINE_QUEUE_READINESS_V1
// (sections.pipeline.data.active_queue_coverage). Built from the distinct active pipeline keys so every reconciliation identity holds. Statuses cycle deterministically by stage.
// mode: "full" (rows[] present) | "preview" (rows null, summary and missing_basis kept) | "conflict" (identity_reconciled false) | "empty" (no active batches) | "mismatch" (rows != active) | false (absent: an older server).
const RM_BY_STAGE = {
  NOT_INITIATED: ["DIRECT_GROSS_BOOK_DEFICIT", "START_POPULATION_GROSS_CONTENTION", "NO_GROSS_DEFICIT_OBSERVED_NOT_ALLOCATED", "NO_GROSS_DEFICIT_OBSERVED_NOT_ALLOCATED", "BOOK_EVIDENCE_EXCEPTION", "NO_MANDATORY_STOCK_LINE_EVIDENCE"],
  WIP: ["WHOLE_BOM_OUTSTANDING_OPERATION_UNCONFIRMED", "NO_RECORDED_BOM_OUTSTANDING_OPERATION_UNCONFIRMED", "WHOLE_BOM_BASIS_MISSING", "WHOLE_BOM_ISSUE_RECONCILIATION"],
  MIXED: ["WHOLE_BOM_OUTSTANDING_OPERATION_UNCONFIRMED", "WHOLE_BOM_BASIS_MISSING"],
  FG_BULK: ["PRIOR_STAGE_RM_NOT_CURRENT_READINESS_EVIDENCE"], BOTTLED: ["PRIOR_STAGE_RM_NOT_CURRENT_READINESS_EVIDENCE"],
};
const PM_BY_STAGE = {
  NOT_INITIATED: ["CURRENT_PACKING_COMMITMENT_UNCONFIRMED", "PM_PLAN_MISSING_OR_NO_FILLABLE_UNITS", "LATER_STAGE_ESTIMATED_PM"],
  WIP: ["LATER_STAGE_ESTIMATED_PM", "CURRENT_PACKING_COMMITMENT_UNCONFIRMED"], MIXED: ["RESIDUAL_BULK_ESTIMATED_PM", "PM_PLAN_MISSING_OR_NO_FILLABLE_UNITS"],
  FG_BULK: ["RESIDUAL_BULK_ESTIMATED_PM", "PM_PLAN_MISSING_OR_NO_FILLABLE_UNITS", "CURRENT_PACKING_COMMITMENT_UNCONFIRMED"], BOTTLED: ["BOTTLED_SECONDARY_GROSS_PM", "RESIDUAL_BULK_ESTIMATED_PM"],
};
const RM_MISSING = new Set(["NO_MANDATORY_STOCK_LINE_EVIDENCE", "WHOLE_BOM_BASIS_MISSING"]), PM_MISSING = new Set(["PM_PLAN_MISSING_OR_NO_FILLABLE_UNITS"]);
export function activeKeys(pipe) {
  const seen = new Map();
  for (const r of pipe) if (r.primary_state !== "TRANSFERRED_ONLY") { const k = r.product_id + "|" + r.batch_number; if (!seen.has(k)) seen.set(k, r); }
  return [...seen.values()];
}
export function independentEvidenceFixture(pipe, mode = "full") {
  if (!mode) return undefined;
  const act = mode === "empty" ? [] : activeKeys(pipe), STG = ["NOT_INITIATED", "WIP", "FG_BULK", "BOTTLED", "MIXED"];
  const idx = new Map(), keyRows = [];
  act.forEach((r) => {
    const i = idx.get(r.primary_state) || 0; idx.set(r.primary_state, i + 1);
    const rmL = RM_BY_STAGE[r.primary_state] || RM_BY_STAGE.WIP, pmL = PM_BY_STAGE[r.primary_state] || PM_BY_STAGE.WIP, rm = rmL[i % rmL.length], pm = pmL[(i + (i % 7 === 0 ? 1 : 0)) % pmL.length];
    const mr = RM_MISSING.has(rm), mp = PM_MISSING.has(pm);
    keyRows.push({ product_id: r.product_id, batch_number: r.batch_number, primary_state: r.primary_state, rm_planning_status: rm, pm_planning_status: pm, rm_evidence_status: mr ? "RM_PRIOR_STAGE_EVIDENCE_REQUIRED" : null, pm_evidence_status: mp ? "PM_REQUIREMENT_MASTER_GAP" : null,
      missing_rm_basis: mr, missing_pm_basis: mp, mandatory_bom_lines: mr ? 0 : 4, recorded_bom_outstanding_lines: mr ? 0 : (i % 3), pm_mandatory_lines: mp ? 0 : 3 });
  });
  const stages = [], rmCounts = [], pmCounts = [];
  for (const st of STG) {
    const rows = keyRows.filter((r) => r.primary_state === st); if (!rows.length) continue;
    stages.push({ primary_state: st, batches: rows.length, missing_rm_basis: rows.filter((r) => r.missing_rm_basis).length, missing_pm_basis: rows.filter((r) => r.missing_pm_basis).length, missing_both_basis: rows.filter((r) => r.missing_rm_basis && r.missing_pm_basis).length, missing_either_basis: rows.filter((r) => r.missing_rm_basis || r.missing_pm_basis).length });
    for (const [list, key, out] of [[rows, "rm_planning_status", rmCounts], [rows, "pm_planning_status", pmCounts]]) { const m = new Map(); for (const r of list) m.set(r[key], (m.get(r[key]) || 0) + 1); for (const [status, batches] of [...m].sort((a, b) => (a[0] < b[0] ? -1 : 1))) out.push({ primary_state: st, status, batches }); }
  }
  const missing = keyRows.filter((r) => r.missing_rm_basis || r.missing_pm_basis);
  const e = { contract: "INDEPENDENT_STAGE_MATERIAL_EVIDENCE_V1", state: "PLANNING_EVIDENCE_ONLY", identity_reconciled: mode !== "conflict", observed_at: "2026-12-17T11:40:00+05:30", rm_book_as_of: "2026-12-17", pm_book_as_of: "2026-12-16",
    active_batches: keyRows.length, evidence_rows: mode === "mismatch" ? keyRows.length + 2 : keyRows.length, evidence_keys: keyRows.length, invalid_rows: 0, mismatched_rows: 0, unsupported_claim_rows: 0,
    physical_shortage_count: null, work_stoppage_count: null, ready_batch_count: null, stages, rm_status_counts: rmCounts, pm_status_counts: pmCounts, missing_basis: missing, rows_included: mode === "full" || mode === "conflict" || mode === "empty", rows: mode === "preview" ? null : keyRows };
  if (mode === "preview") e.rows_included = false;
  return e;
}
export function queueCoverageFixture(pipe) {
  const act = activeKeys(pipe), has = (r) => "is_pm_blocked" in r, rmF = (r) => r.is_rm_ok_for_stage === false, pmF = (r) => r.is_pm_blocked === true;
  const matched = act.filter(has), cov = new Map();
  for (const r of act) {
    const coverage = has(r) ? "MATCHED_QUEUE_GATES" : (r.primary_state === "NOT_INITIATED" ? "ABSENT_NO_MONTH_DEMAND_INPUT" : "ABSENT_OTHER_OR_SNAPSHOT_LAG"), k = r.primary_state + "|" + coverage;
    const c = cov.get(k) || { primary_state: r.primary_state, coverage, batches: 0, rm_gate_flagged: 0, pm_gate_flagged: 0, either_gate_flagged: 0, both_gate_flagged: 0, no_queue_gate_flag: 0 };
    c.batches++; if (has(r)) { if (rmF(r)) c.rm_gate_flagged++; if (pmF(r)) c.pm_gate_flagged++; if (rmF(r) || pmF(r)) c.either_gate_flagged++; if (rmF(r) && pmF(r)) c.both_gate_flagged++; if (!rmF(r) && !pmF(r)) c.no_queue_gate_flag++; }
    cov.set(k, c);
  }
  const n = (f) => matched.filter(f).length;
  return { contract: "PIPELINE_QUEUE_READINESS_V1", active_pipeline_rows: act.length, matched_queue_rows: matched.length, unmatched_rows: act.length - matched.length, rm_gate_flagged: n(rmF), pm_gate_flagged: n(pmF), either_gate_flagged: n((r) => rmF(r) || pmF(r)), both_gate_flagged: n((r) => rmF(r) && pmF(r)), no_queue_gate_flag: n((r) => !rmF(r) && !pmF(r)),
    pipeline_observed_at: "2026-12-17T11:40:00+05:30", queue_month: "2026-12-01", oldest_queue_refresh: "2026-12-17T11:40:00+05:30", newest_queue_refresh: "2026-12-17T11:40:00+05:30", physical_stoppage_count: null, physical_stoppage_status: "NOT_ESTABLISHED", coverage_rows: [...cov.values()] };
}
const NEW_ASSESSMENT = { PHYSICAL_SHORTAGE: "BOOK_STOCK_DEFICIT", RESERVATION_OR_EVIDENCE_REVIEW: "RESERVATION_CONSTRAINT", STOCK_GAP_RECEIVING_UNKNOWN: "RECEIVING_BACKED" };
export function buildSections(kind, end, { withheld = [], withoutCosting = false, gates = "full", categoryEvidence = false, namedSku = false, blockers = "full", contract = "new", evidence = "full", queue = true, final = false, ind = false, unassigned = false, activity = null } = {}) {
  const c = ctxFor(kind, end), k = kFor(kind), scale = { daily: 697234.34, weekly: 3372072.23, monthly: 14084965.1 }[kind];
  const S = {};
  const put = (key, extra) => { S[key] = extra; return S[key]; };
  put("sales", pageable(c, "sales", salesSec(c, scale), { source: "ei_sales_period_groups", reason: "MAPPED_ONLY_NO_CERTIFIED_GROWTH", status: "PARTIAL" }));
  put("sales_mtd", pageable(c, "sales_mtd", salesSec(c, kind === "daily" ? scale * 9 : scale, "PROVISIONAL", { mtd: true }), { source: "ei_sales_period_groups", reason: "MAPPED_ONLY_NO_CERTIFIED_GROWTH", status: "PARTIAL", from: c.mtd_from }));
  const territory = groupRows(c, REGIONS, "region", scale);
  if (unassigned) { const list = Array.isArray(territory) ? territory : territory.rows || territory.items; if (list?.[1]) { list[1].key = null; list[1].label = "Unresolved territory"; } }
  put("sales_territory", pageable(c, "sales_territory", territory, { source: "ei_sales_territory" }));
  put("sales_products", pageable(c, "sales_products", groupRows(c, PRODUCTS.slice(0, kind === "daily" ? 60 : 148).map((p) => p.name), "product", scale), { source: "ei_sales_territory" }));
  put("sales_skus", pageable(c, "sales_skus", groupRows(c, Array.from({ length: kind === "daily" ? 140 : 584 }, (_, i) => `${PRODUCTS[i % PRODUCTS.length].name} ${pick([100, 200, 450, 500])} ${i < 300 ? "ml" : "g"}`), "sku", scale), { source: "ei_sales_territory" }));
  put("sales_coverage", pageable(c, "sales_coverage", { anchor: c.to, latest_raw_date: c.to, latest_mapped_date: c.to, import_completeness: "NOT_CERTIFIED", days: [] }, { source: "ei_sales_coverage", scope: "ANCHOR_MONTH", from: c.mtd_from }));
  put("sales_refresh", pageable(c, "sales_refresh", { coverage: "NOT_CERTIFIED", refresh_job: "daily_sales", refresh_job_status: "SUCCEEDED", monthly_latest_month: c.mtd_from, daily_last_date_in_month: c.to }, { source: "ei_sales_refresh_status", scope: "LATEST_POSITION", status: "PARTIAL", reason: "NOT_CERTIFIED", from: null, to: null }));
  put("sales_comparison", pageable(c, "sales_comparison", { anchor: c.to, mom_pct: null, yoy_pct: null, comparison_basis: "ANCHOR_MTD", periods: [] }, { source: "ei_sales_comparison", scope: "ANCHOR_MTD", from: c.mtd_from }));
  const prod = (key, kk, from, to) => put(key, pageable(c, key, receiptsSummary(kk, { ...c, from: from || c.from, to: to || c.to }), { source: "ei_production_performance" }));
  prod("production_summary", k);
  prod("production_previous", k * 1.08, c.previous_from, c.previous_to);
  const man = manufacturingRows(c);
  put("manufacturing", pageable(c, "manufacturing", { mode: "manufacturing", rows: man, total_rows: man.length, has_more: false, period_from: c.from, export_scope: "ALL_FILTERED" }, { source: "ei_production_performance" }));
  const fill = skuRows(c, Math.round(376 * (kind === "daily" ? 0.12 : 1)), "mix");
  put("filling_packing", pageable(c, "filling_packing", { mode: "filling-packing", rows: fill, total_rows: fill.length, has_more: false, period_from: c.from, export_scope: "ALL_FILTERED" }, { source: "ei_production_performance" }));
  // the headline filled / transferred package counts are the sum of the recorded SKU lines, so the report's internal proof can agree exactly
  for (const op of S.production_summary.data.sku_operations) op.recorded_packs = fill.filter((r) => r.measure === op.measure).reduce((a, r) => a + Number(r.packs || 0), 0);
  const pipe = pipelineRows(c, gates);
  put("pipeline", pageable(c, "pipeline", { mode: "pipeline", rows: pipe, total_rows: pipe.length, has_more: false, period_from: null, export_scope: "ALL_FILTERED", ...(pipe.some((r) => "is_pm_blocked" in r) ? { queue_gate_evidence: { scope: "CURRENT_MONTH_QUEUE", month_start: "2026-12-01", matched_rows: pipe.filter((r) => "is_pm_blocked" in r).length, page_rows: pipe.length, oldest_refresh: "2026-12-17T11:40:00+05:30", newest_refresh: "2026-12-17T11:40:00+05:30" } } : {}) }, { source: "ei_production_performance", scope: "CURRENT_POSITION", from: null, to: null }));
  if (contract === "new" && queue && gates !== "none") S.pipeline.data.active_queue_coverage = queueCoverageFixture(pipe);
  const exc = skuRows(c, 70, "mix", true);
  put("production_exceptions", pageable(c, "production_exceptions", { mode: "exceptions", rows: exc, total_rows: exc.length, has_more: false, period_from: c.from, export_scope: "ALL_FILTERED" }, { source: "ei_production_performance" }));
  put("plan_attainment", pageable(c, "plan_attainment", planRows(c), { source: "v_batch_plan_batches_status+ei_production_receipts", scope: "CURRENT_APPLIED_COHORT_MTD", status: "PARTIAL", reason: "OBSERVED_RECEIPT_NOT_COMPLETION", from: c.mtd_from }));
  const sh = shortageRows();
  linkShortages(sh.rows, pipe);
  if (contract === "new") for (const r of sh.rows) if (NEW_ASSESSMENT[r.assessment]) r.assessment = NEW_ASSESSMENT[r.assessment];
  const be = blockerEvidenceFixture(pipe, gates === "none" ? false : blockers);
  put("material_shortages", pageable(c, "material_shortages", { ...sh, total_rows: sh.rows.length, has_more: false, ...(be ? { blocker_evidence: be } : {}), ...(contract === "new" && evidence ? { independent_material_evidence: independentEvidenceFixture(pipe, evidence) } : {}) }, { source: "priority_queue+rm_pm_status_snapshots", scope: "CURRENT_POSITION", status: "PARTIAL", reason: "LINE_EVIDENCE_NOT_ADDITIVE", from: null, to: null }));
  put("finance", pageable(c, "finance", financeData(), { source: "get_mis_finance_ageing_summary", scope: "LATEST_POSITION", from: null, to: null }));
  for (const p of ["collections", "payments"]) put(p, envelope(c, p, { status: "COMING_SOON", reason: "SOURCE_INTEGRATION_PENDING", data: null, source: null }));
  put("materials", pageable(c, "materials", materialsData(false, categoryEvidence), { source: "get_mis_inventory_scope_analytics", scope: "LATEST_POSITION", from: null, to: null }));
  put("finished_goods", pageable(c, "finished_goods", fgData(), { source: "get_mis_finished_goods_scope_analytics", scope: "LATEST_POSITION", from: null, to: null }));
  put("procurement", pageable(c, "procurement", procurementData(c), { source: "v_purchases_by_item", status: "PARTIAL", reason: "OBSERVED_VOUCHERS_ONLY" }));
  put("alerts", pageable(c, "alerts", alertsData(namedSku), { source: "ei_management_alerts", scope: "CURRENT_POSITION", status: "PARTIAL", from: null, to: null }));
  if (kind === "weekly") {
    const days = Array.from({ length: 7 }, (_, i) => { const d = iso(new Date(Date.parse(c.from) + i * 86400000)); return { from: d, to: d, status: "PROVISIONAL", source_watermark: IST(c.to), observed_mapped_amount: i === 6 ? 0 : r2(scale / 7 * between(0.5, 1.5)) }; });
    put("sales_daily", pageable(c, "sales_daily", { rows: days, total_rows: 7, has_more: false }, { source: "ei_sales_period_groups" }));
    put("production_daily", pageable(c, "production_daily", { rows: days.map((d, i) => receiptsSummary(0.034 * between(0.5, 1.5), { ...c, from: d.from, to: d.to })), total_rows: 7, has_more: false }, { source: "ei_production_performance" }));
  }
  if (kind === "monthly") {
    put("sales_fytd", pageable(c, "sales_fytd", salesSec(c, 134026364.33, "PROVISIONAL", { fytd: true }), { source: "ei_sales_period_groups", status: "PARTIAL", reason: "MAPPED_ONLY_NO_CERTIFIED_GROWTH", from: c.fy_from }));
    prod("production_prior_year", k * 0.93, c.prior_year_from, c.prior_year_to); prod("production_fytd", k * 7.6, c.fy_from); prod("production_prior_fytd", k * 7.1, c.prior_fy_from, c.prior_fy_to);
    put("kyc", pageable(c, "kyc", kycData(), { source: "ei_debtor_kyc_overview", scope: "CURRENT_POSITION", from: null, to: null }));
    if (withoutCosting) put("production_value", envelope(c, "production_value", { status: "WITHHELD", data: null }));
    else put("production_value", pageable(c, "production_value", valueData(c), { source: "get_mis_production_value_summary", status: "PARTIAL", reason: "PARTIAL_COVERAGE", from: c.mtd_from }));
    put("profitability", withoutCosting ? envelope(c, "profitability", { status: "WITHHELD", data: null }) : envelope(c, "profitability", { status: "COMING_SOON", reason: "SOURCE_INTEGRATION_PENDING", data: null }));
  }
  if (final) finalServer(S, kind, activity, ind ? c : null);
  for (const w of withheld) if (S[w]) S[w] = envelope(c, w, { status: "WITHHELD", data: null });
  return { c, S };
}

// The deployed final server contracts (20 Dec 2026): MATERIAL_PRIORITY_V1 with REQUIREMENT_EXCEPTIONS_V1, materials source_freshness and the production activity_state.
// Figures are the live read-back of 20 Dec 2026 (369 active batches; RM 295 assessed / 248 actionable; PM 350 / 265).
const kindBlock = (kind, assessed, actionable, sum, ranked, items, classes) => ({ kind, assessed_batches: assessed, actionable_batches: actionable, distinct_batches_by_class: classes, actionable_batches_by_queue_state: { NOT_INITIATED: Math.round(actionable * 0.8), WIP: actionable - Math.round(actionable * 0.8) }, ranked_items: ranked, items_included: items.length, items, sum_of_item_batches: sum, double_counting: false,
  overlap_note: "A batch that needs several short materials is counted once in actionable_batches and once under each material; the item batch counts therefore do not add up to actionable_batches." });
const mItem = (rank, material, uom, d, cdm, aff) => ({ rank, material_id: 900 + rank, material, uom, affected_batches: aff, deficit_batches: d, competing_demand_batches: cdm, requirement_lines: aff });
export function priorityV1Fixture() {
  return { contract: "MATERIAL_PRIORITY_V1", physical_shortage_verified: false, basis: "RECOMPUTED_FROM_THE_SAME_QUEUE_STAGE_RESERVATION_ROWS_AND_RM_STOCK_RECORDS_NOT_PHYSICAL_SHORTAGE",
    kinds: [kindBlock("RM", 295, 248, 1151, 127, [mItem(1, "Cow ghee", "Kg", 21, 3, 24), mItem(2, "Sesame oil", "L", 12, 6, 18), mItem(3, "Dried ginger", "Kg", 8, 5, 13)], { RECORDED_STOCK_DEFICIT: 120, COMPETING_DEMAND: 128, RECEIVING_BACKED: 9, ISSUE_PENDING_STOCK_AVAILABLE: 4, EVIDENCE_REVIEW: 34 }),
            kindBlock("PM", 350, 265, 612, 71, [mItem(1, "Amber bottle 200 ml", "Nos", 30, 4, 34), mItem(2, "Carton 450 g", "Nos", 11, 9, 20)], { RECORDED_STOCK_DEFICIT: 150, COMPETING_DEMAND: 115, EVIDENCE_REVIEW: 85 })],
    rm_stock_record_exceptions: { basis: "NOT_INITIATED_MANDATORY_STOCK_REQUIRED_RM_RECORDED_BOOK_STOCK", state: "ESTABLISHED", physical_shortage_verified: false, items: [{ rm_stock_item_id: 1, name: "Neem oil", uom: "L", batches: 6, record_class: "NEGATIVE_STOCK_RECORD", source_cause: "STOCK_RECORD_EXCEPTION_NEGATIVE_BOOK_QUANTITY", physical_shortage_verified: false }, { rm_stock_item_id: 2, name: "Turmeric", uom: "Kg", batches: 3, record_class: "MISSING_STOCK_RECORD", source_cause: "STOCK_RECORD_EXCEPTION_NO_STOCK_ROW", physical_shortage_verified: false }] },
    consistency: { annex_rows: 6029, item_batches_le_actionable_times_items: true, summary_and_annex_source: "SAME_ROWS" },
    unsupported_distinctions: [{ distinction: "IND_PRIORITY", state: "NOT_ESTABLISHED", reason: "Indirect materials (consumables and fuel) have stock records but no requirement basis, and the consumables stock source is stale; they are reported by the materials section and are not ranked here." }],
    requirement_exceptions: { contract: "REQUIREMENT_EXCEPTIONS_V1", state: "ESTABLISHED", basis: "EXISTING_PER_BATCH_MATERIAL_READINESS_EVIDENCE", physical_shortage_verified: false, observed_at: "2026-12-20T09:41:00+05:30", evidence_current: true, active_batches: 369, evidence_batches: 369,
      missing_recipe_batches: 2, missing_packing_material_basis_batches: 10, missing_recipe_and_packing_basis_batches: 2,
      pm_batches_by_category: { LATER_STAGE_PACKING: 290, RESIDUAL_BULK_PACK_COMMITMENT_REQUIRED: 48, IMMEDIATE_PACKING_COMMITMENT_REQUIRED: 12, MISSING_PACKING_ROUTE: 7, RESIDUAL_BULK_DISPOSITION: 2, MISSING_PACKING_REQUIREMENT: 1, OTHER_EVIDENCE_EXCEPTION: 9 },
      rm_batches_by_category: { STOCK_RECORD_EXCEPTION: 117, ROUTINE_STORAGE_RM_NOT_ESTABLISHED: 60, HISTORICAL_RM_NOT_APPLICABLE_TO_CURRENT_STAGE: 59, CURRENT_OPERATION_RM_NOT_ESTABLISHED: 42, RECORDED_STOCK_DEFICIT: 28, COMPETING_DEMAND: 28, PRIOR_STAGE_EVIDENCE_REQUIRED: 14, INTERNAL_SEMI_ROUTE: 12, NO_DEFICIT_OBSERVED: 6, ISSUE_DISCREPANCY: 2, MISSING_STOCK_LINE_EVIDENCE: 1, OTHER_EVIDENCE_EXCEPTION: 0 },
      pm_batches_by_stage_and_source_status: {}, rm_batches_by_stage_and_source_status: {}, note: "Counts are distinct active batches from the existing readiness evidence; recorded in book stock, not a physical shortage." } };
}
// The deployed IND contracts of 24 Dec 2026 (live read-back: 27 items assessed, all on 8 months of recorded use; 15 need supply). Shapes as returned by the server.
const indItem = (rank, name, uom, net, months) => ({ rank, name, uom, stock_qty: 0, basis_text: months ? `Based on ${months} months of recorded consumption` : "Based on 12 months of recorded consumption", demand_qty: net, cover_ratio: 0, source_kind: "consumable", stock_as_of: "2026-12-24", basis_months: months, demand_source: "historical_forecast", stock_item_id: 2600 + rank, evidence_state: months ? "PROVISIONAL" : "ESTABLISHED", recommended_qty: null, net_requirement_qty: net, outstanding_indent_qty: 0 });
export function indPriorityFixture(state = "PROVISIONAL") {
  const prov = state !== "ESTABLISHED";
  const items = [indItem(1, "Box Strap White 12 MM - 5 KG", "Nos", 6, prov ? 8 : 0), indItem(2, "Dish Wash Liquid", "L", 1.25, prov ? 8 : 0), indItem(3, "Engine Oil (SAE 20W-40)", "L", 0.625, prov ? 8 : 0)];
  if (state === "MIXED") items[2] = indItem(3, "Engine Oil (SAE 20W-40)", "L", 0.625, 0);
  return { contract: "IND_REQUIREMENT_PRIORITY_V1", category: "IND", basis: "PEC_S5_PLAN_PLUS_CONSUMPTION_NET_OF_STOCK_AND_OPEN_INDENT_NOT_PHYSICAL_SHORTAGE", planning_month: "2026-12-01", horizon_months: 1, physical_shortage_verified: false,
    state, evidence: state, reason: null, partial_coverage: false, assessed_items: 27, ranked_items: 15, provisional_items: state === "ESTABLISHED" ? 0 : state === "MIXED" ? 20 : 27, provisional_ranked_items: state === "ESTABLISHED" ? 0 : state === "MIXED" ? 9 : 15, items };
}
const dGroup = (code, kind, title, remedy, item_type, items, extra = {}) => ({ code, kind, title, remedy, item_type, item_count: items.length, items, navigation_module: null, responsibility: null, ...extra });
export function diagnosticsFixture({ fy = false, retired = false } = {}) {
  const groups = [
    dGroup("IND_CONSUMPTION_MONTHS_MISSING", "INGESTION", "Indirect-material consumption months not imported", "Export each closed month from Tally and import it after the month has ended.", "MONTH", ["2025-12", "2026-01", "2026-02", "2026-03"].map((m) => ({ key: "month:" + m, month: m })), { responsibility: "Tally sync agent operator" }),
    dGroup("IND_CONSUMPTION_EVIDENCE_CONFLICT", "DATA_QUALITY", "Indirect-material consumption records that cannot be used", "Correct the stock-name mapping or the unit of the item in Tally so that each month has one consistent record.", "STOCK_ITEM",
      [{ key: "stock:2811", stock_item_id: 2811, name: "Carbon Paper", conflicts: Array.from({ length: 8 }, (_, i) => ({ month: `2026-${String(i + 4).padStart(2, "0")}`, review: "UOM_MISMATCH", source_names: ["Carbon Paper"] })) }]),
    dGroup("IND_IND_DEMAND_SOURCE_REVIEW", "DATA_QUALITY", "Indirect materials without a complete plan or consumption history", "Enter the monthly plan, or complete the consumption import.", "STOCK_ITEM",
      [{ key: "stock:2664", stock_item_id: 2664, name: "Box Strap White 12 MM - 5 KG", uom: "Nos", history_observed_months: 8, stock_as_of: "2026-12-24", forecast_state: "PROVISIONAL", history_basis_months: 8, missing_months: ["2025-12", "2026-01", "2026-02", "2026-03"] }]),
  ];
  if (retired) groups.push(dGroup("IND_RETIRED_NAME_REAPPEARED", "INTEGRITY", "A retired Tally stock name appears in the current stock source", "Rename or remove the stock item in Tally, or reactivate the alias with an explicit approval; the item is withheld until then.", "STOCK_ITEM", [{ key: "stock:2663:1868", stock_item_id: 2663, name: "Copier Paper - A5 (80 GSM)", source_name: "A5 Paper Bundle", qty: 12 }]));
  if (fy) groups.push(dGroup("IND_FY_CLOSE_PENDING", "INGESTION", "Indirect-material consumption of the closed financial year is not complete", "The owner confirms that the SASV 2026-2027 company is open and reachable in Tally; then, in a controlled close, enqueue Mar 2027 with exactly that company name, 1 to 10 items per call.", "MONTH",
    [{ key: "fy-close:2027-03", month: "2027-03", company: "SASV 2026-2027", missing_items: 70, expected_items: 70, conflict_items: 0, active_jobs: 0, company_reachability: "UNVERIFIED" }], { responsibility: "Tally sync agent operator" }));
  return { contract: "EI_EXCEPTION_DIAGNOSTICS_V1", audience: "ON_SCREEN_ONLY", include_in_documents: false, batch_evidence_included: false, observed_at: "2026-12-24T19:25:00+05:30", group_count: groups.length, groups };
}
function finalServer(S, kind, activity, c) {
  if (c && S.material_shortages?.data) S.material_shortages.data.ind_requirement_priority = indPriorityFixture();
  if (c) S.exception_diagnostics = envelope(c, "exception_diagnostics", { status: "PARTIAL", scope: "CURRENT_POSITION", reason: "ON_SCREEN_DIAGNOSTICS_ONLY", source: "existing_material_queue_and_planning_evidence", from: null, to: null, data: diagnosticsFixture() });
  if (S.material_shortages?.data) S.material_shortages.data.material_priority_v1 = priorityV1Fixture();
  if (S.sales_coverage?.data) { const u = { contract: "SALES_RAW_UNMAPPED_V1", state: "ESTABLISHED", from: S.sales_coverage.data.anchor.slice(0, 7) + "-01", to: S.sales_coverage.data.anchor, raw_rows: 5400, unmapped_rows: 312, raw_value: 21500000, unmapped_value: 1830000, unmapped_value_share_pct: 8.5, causes: [{ cause: "SKU_ALIAS_MISSING", rows: 300, value: 1700000, items: 41 }, { cause: "GODOWN_ALIAS_MISSING", rows: 12, value: 130000, items: 3 }], top_items: [{ item: "Dhanwantharam Thailam 200 ml", cause: "SKU_ALIAS_MISSING", rows: 40, value: 410000 }, { item: "Ksheerabala 100 ml", cause: "SKU_ALIAS_MISSING", rows: 22, value: 190000 }] }; S.sales_coverage.data.report_period_raw_unmapped = u; S.sales_coverage.data.raw_unmapped = u; }
  if (S.materials?.data) S.materials.data.source_dates = { ...(S.materials.data.source_dates || {}), consumable: "2026-12-12" }; S.materials.data.source_freshness = { basis: "DAILY_SNAPSHOT_AGE_DAYS", stale_after_days: 1, as_of: "2026-12-20", sources: [{ source_kind: "consumable", source_as_at: "2026-12-12", age_days: 8, state: "STALE" }, { source_kind: "fuel", source_as_at: "2026-12-20", age_days: 0, state: "CURRENT" }, { source_kind: "plm", source_as_at: "2026-12-20", age_days: 0, state: "CURRENT" }, { source_kind: "rm", source_as_at: "2026-12-20", age_days: 0, state: "CURRENT" }] };
  if (activity) for (const key of ["production_summary", "manufacturing", "filling_packing", "production_exceptions"]) if (S[key]?.data) {
    const d = S[key].data;
    if (activity === "ESTABLISHED_ZERO" || activity === "UNAVAILABLE") { if (key === "production_summary") { d.receipt_quantities = []; d.sku_operations = []; d.observed_receipt_groups = 0; d.observed_sku_rows = 0; } else { d.rows = []; d.total_rows = 0; } }
    Object.assign(d, activity === "OBSERVED" ? { activity_state: "OBSERVED", activity_basis: "OBSERVED_SOURCE_ROWS" } : activity === "ESTABLISHED_ZERO" ? { activity_state: "ESTABLISHED_ZERO", activity_basis: "WORK_LOG_CURRENT_PAST_PERIOD_END_NO_ROWS_IN_PERIOD", activity_observed_rows: 0, source_latest_activity_date: "2026-12-20" } : { activity_state: "UNAVAILABLE", activity_basis: "WORK_LOG_NOT_CURRENT_PAST_PERIOD_END", activity_observed_rows: null, source_latest_activity_date: "2026-12-12" });
  }
}

// ---- WIP (exact decimal tokens kept as strings and emitted as bare JSON numbers) ----------------------------------------------------
export const T = (s) => ({ __t: String(s) });
export function wipData(certified) {
  const rows = []; let sums = [0, 0, 0, 0];
  const wipItems = PRODUCTS.slice(0, 139);
  wipItems.forEach((p, i) => {
    const uom = UOM_OF(p.form);
    const a = i % 3 !== 2 ? [r2(between(10, 3000)), between(20, 400), 0] : [0, 0, 0];
    a[2] = a[0] * a[1];
    const b = i % 4 === 0 ? [r2(between(10, 900)), between(20, 400), 0] : [0, 0, 0]; b[2] = b[0] * b[1];
    const c = i % 5 === 0 ? [r2(between(10, 700)), between(20, 400), 0] : [0, 0, 0]; c[2] = c[0] * c[1];
    const tot = a[2] + b[2] + c[2];
    sums[0] += a[2]; sums[1] += b[2]; sums[2] += c[2]; sums[3] += tot;
    const cell = (x) => T(String(x));
    rows.push([i + 1, p.name, uom, cell(a[0]), cell(a[1]), cell(a[2]), cell(b[0]), cell(b[1]), cell(b[2]), cell(c[0]), cell(c[1]), cell(c[2]), cell(tot)]);
  });
  rows[0][4] = T("45.186848771929824"); rows[0][5] = T("90373.69754385964"); rows[0][3] = T("2000");
  return { rows, review_items: certified ? [] : ["Sudhipathram Kashayam Tablet"], matched: certified ? 139 : 138, items: 139, totals: certified ? sums.map((x) => T(String(x))) : [T(String(sums[0])), T(String(sums[1])), T(String(sums[2])), null], observed_subtotals: sums.map((x) => T(String(x))), first_rate_delta: T("0"), abs_effect: T("190.1680745303"), repeated_keys: T("0"), unit_conflicts: T("0"), missing_deductions: T("0"), missing_rates: T(certified ? "0" : "1"), excluded_siddha: T("24"), qualified: certified, cutoff: "2026-12-01T00:00:00+05:30", revision: "SYNTHETIC-TEST-R1" };
}
export function wipDoc(end, state) {
  const c = ctxFor("wip", end);
  const env = { contract_version: 1, report_id: c.report_id, section: "wip", retrieved_at: "2026-12-15T23:13:45.58466+05:30", limit: null, offset: 0, scope: "CLOSING_POSITION", from: end, to: end, source: "wip_close" };
  if (state === "certified") return { c, S: { wip: { ...env, status: "CERTIFIED", reason: null, data: wipData(true) } } };
  if (state === "partial") return { c, S: { wip: { ...env, status: "PARTIAL", reason: "PARITY_OR_APPROVAL_REQUIRED", data: wipData(false) } } };
  return { c, S: { wip: { ...env, status: "UNAVAILABLE", reason: "NO_CUTOFF_EVIDENCE", source: "wip_close", data: null } } };
}

export function capsPreset(name = "issuer") {
  const L = (v, e = false) => ({ view: v, edit: e });
  const all = { overview: L(true), finance: L(true), sales: L(true), materials: L(true), finished_goods: L(true), production: L(true), alerts: L(true) };
  const base = { entry: L(true, true), scope: "all", lenses: all, specialized: { kyc: L(false), commercial: L(false), lifecycle: L(false), master: L(false), identity: L(false), audit: L(false), export: L(true), amendment: L(false), kyc_export: L(false) }, allowed_source_sections: ["finance", "finished_goods", "materials", "production", "sales"], controls: { finance_export: true, debtor_lifecycle: false, debtor_balance: false }, alert_handling_supported: false };
  if (name === "viewer") return { ...base, entry: L(true, false), specialized: { ...base.specialized, export: L(false) } };
  if (name === "denied") return { ...base, entry: L(false) };
  if (name === "kyc") return { ...base, specialized: { ...base.specialized, kyc: L(true), kyc_export: L(true) } };
  return base;
}

// ---- Manufacturing Inventory Statement fixtures (BANK_MANUFACTURING_CLOSE_V1 and MANUFACTURING_CURRENT_POSITION_TRIAL_V1) -----------------------------------
// SYNTHETIC. Decimals are exact tokens ({__t}) so the mock serves them as bare JSON numbers, as the server does.
const sc7 = (s) => { const [i, f = ""] = String(s).split("."); return BigInt(i + f.padEnd(7, "0").slice(0, 7)); };
const fromSc7 = (n) => { const neg = n < 0n; const a = (neg ? -n : n).toString().padStart(8, "0"); return `${neg ? "-" : ""}${a.slice(0, -7)}.${a.slice(-7)}`; };
const BANK_ROWS = [
  { component_key: "wip:1", stage: "WIP", substage: "RM_COMPLETE", product_id: 11, product_name: "Kottamchukkadi Thailam", bmr_id: 801, batch_number: "A101", sku_id: null, quantity: "120.125", uom: "L", rate: "85.3333333", rate_basis: "APPROVED_RATE_RUN", pending_rm_value: "0", value_exact: "10250.6666667" },
  { component_key: "wip:2", stage: "WIP", substage: "RM_PENDING", product_id: 12, product_name: "Dhanwantharam Kuzhambu", bmr_id: 802, batch_number: "B207", sku_id: null, quantity: "60.5", uom: "L", rate: "82.6446281", rate_basis: "APPROVED_RATE_RUN", pending_rm_value: "1200.5", value_exact: "5000.3333333" },
  { component_key: "bulk:1", stage: "FG_BULK", substage: "BULK", product_id: 11, product_name: "Kottamchukkadi Thailam", bmr_id: 803, batch_number: "A102", sku_id: null, quantity: "300.5", uom: "L", rate: "83.1884011", rate_basis: "APPROVED_RATE_RUN", pending_rm_value: "0", value_exact: "25000.1234567" },
  { component_key: "pack:1", stage: "BOTTLED", substage: "PACKED", product_id: 13, product_name: "Yashti Lehyam", bmr_id: 804, batch_number: "C310", sku_id: 3001, sku_name: "Yashti Lehyam 450 g", quantity: "480", uom: "NOS", rate: "120.4566999", rate_basis: "APPROVED_RATE_RUN", pending_rm_value: "0", value_exact: "57819.2160000" },
];
export function bankData(stages = ["WIP", "FG_BULK", "BOTTLED"], end = "2026-11-30") {
  const all = ["WIP", "FG_BULK", "BOTTLED"], sel = all.filter((s) => stages.includes(s));
  const rows = BANK_ROWS.filter((r) => sel.includes(r.stage)).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, ["quantity", "rate", "pending_rm_value", "value_exact"].includes(k) ? T(v) : v])));
  const totals = Object.fromEntries(sel.map((s) => [s, T(fromSc7(BANK_ROWS.filter((r) => r.stage === s).reduce((a, r) => a + sc7(r.value_exact), 0n)))]));
  const exact = sel.reduce((a, s) => a + sc7(totals[s].__t), 0n), r2 = (exact + 50000n) / 100000n, rounded = `${r2 / 100n}.${String(r2 % 100n).padStart(2, "0")}`;
  return { contract: "BANK_MANUFACTURING_CLOSE_V1", selection_valid: true, selected_stages: sel, excluded_stages: all.filter((s) => !sel.includes(s)), period_end: end, cutoff: "2026-12-01T00:00:00+05:30", source_revision: "rev-20261201-1", rate_run_id: 4412, qualified: true, bank_issue_allowed: true,
    scope_label: sel.length === 3 ? "COMPLETE_MANUFACTURING_INVENTORY" : "SELECTED_MANUFACTURING_STAGES_ONLY", rows, stage_totals: totals, bank_total_exact: T(fromSc7(exact)), bank_total: T(rounded),
    finance_approval_reference: "FIN-2026-11-APP", finance_approver_reference: "Finance Controller", approved_at: "2026-12-02T10:15:00+05:30", evidence_digest: "9f2c41d7a0b35e68" };
}
export function bankDoc(end, stages) {
  const c = ctxFor("wip", end);
  const env = { contract_version: 1, report_id: c.report_id, section: "wip", retrieved_at: "2026-12-15T23:13:45+05:30", limit: null, offset: 0, scope: "CLOSING_POSITION", from: end, to: end, source: "wip_close", status: "CERTIFIED", reason: null, data: bankData(stages, end) };
  return { c, S: { wip: env } };
}
// DEPARTMENTAL_MANUFACTURING_STATEMENT_V1: the statement the server is asked to supply under #638 (no Finance approval needed; no bank total or issue right).
// mode: "full" (every line valued, totals complete) | "partial" (one line has no rate: value null with a reason, totals withheld) | "empty" (no lines).
const DEPT_ROWS = [
  { row_key: "wip:801:RM_COMPLETE", stage: "WIP", substage: "RM_COMPLETE", product_id: 11, product_name: "Kottamchukkadi Thailam", batch_number: "A101", sku_id: null, quantity: "120.125", uom: "L", rate: "85.3333333", rate_basis: "APPROVED_RATE_RUN", value_exact: "10250.6666667" },
  { row_key: "wip:802:RM_PENDING", stage: "WIP", substage: "RM_PENDING", product_id: 12, product_name: "Dhanwantharam Kuzhambu", batch_number: "B207", sku_id: null, quantity: "60.5", uom: "L", rate: "82.6446281", rate_basis: "APPROVED_RATE_RUN", value_exact: "5000.3333333" },
  { row_key: "bulk:803", stage: "FG_BULK", substage: "BULK", product_id: 11, product_name: "Kottamchukkadi Thailam", batch_number: "A102", sku_id: null, quantity: "300.5", uom: "L", rate: "83.1884011", rate_basis: "APPROVED_RATE_RUN", value_exact: "25000.1234567" },
  { row_key: "pack:804:3001", stage: "BOTTLED", substage: "PACKED", product_id: 13, product_name: "Yashti Lehyam", batch_number: "C310", sku_id: 3001, sku_name: "Yashti Lehyam 450 g", quantity: "480", uom: "NOS", rate: "120.4566999", rate_basis: "APPROVED_RATE_RUN", value_exact: "57819.2160000" },
];
// "wippartial": the historical-month statement the deployed server returns when no month-end WIP capture exists (stage AVAILABLE / PARTIAL / not complete, no stage total, null quantity and value on every WIP line,
// issued-material evidence beside each line and in valuation_totals, never in a total). Batch "007" keeps its leading zeros.
// The deployed additive contract: BMR batch size (quantity and unit), the issued-cost rate per batch unit (value / batch size, unrounded) and explicit reasons.
// q: [batch quantity, unit] or { reason } when the batch size is not established; by: unvalued lines by reason; after: issue lines dated after the cutoff that were excluded.
const rate7 = (v, q) => fromSc7((sc7(v) * 10000000n) / sc7(q));
const INC = (state, issue, valued, value, q = ["100", "L"], by = {}, after = 0) => { const has = Array.isArray(q), rated = has && value !== null && state !== "OUTPUT_ALREADY_RECORDED_NOT_SEPARABLE" && issue > 0;
  return { basis: "RM_ISSUES_RECORDED_BEFORE_CUTOFF_AT_COSTING_RUN_RATE", in_statement_totals: false, state, issue_lines: issue, valued_lines: valued, unvalued_lines: issue - valued, value: value === null ? null : T(value), value_class: value === null ? null : "PROVISIONAL", rate_basis: "DRAFT_RUN:158", excludes: "Packing material, conversion, overhead, returns and reversals are not evidenced.", issue_lines_after_cutoff_excluded: after, issue_lines_entered_after_cutoff_excluded: 0,
    batch_quantity: has ? T(q[0]) : null, batch_uom: has ? q[1] : null, quantity_basis: has ? "BMR_BATCH_SIZE" : "NOT_ESTABLISHED", quantity_reason: has ? null : q.reason, rate_per_batch_unit: rated ? T(rate7(value, q[0])) : null, rate_unit_basis: "ISSUED_RM_COST_PER_BMR_UNIT",
    unvalued_reason: issue === 0 ? "NO_ISSUE_RECORDED_BEFORE_CUTOFF" : state === "OUTPUT_ALREADY_RECORDED_NOT_SEPARABLE" ? "OUTPUT_ALREADY_RECORDED_NOT_SEPARABLE" : valued === 0 ? "NO_ISSUE_LINE_HAS_AN_ELIGIBLE_RATE" : valued < issue ? "SOME_ISSUE_LINES_HAVE_NO_ELIGIBLE_RATE" : null,
    unvalued_lines_by_reason: { quantity_not_positive: 0, edited_after_cutoff_unverifiable: 0, no_resolved_rate: 0, issue_unit_differs_from_rate_unit: 0, ...by } }; };
const PWIP = (id, name, batch, inc, rec = {}) => ({ row_key: `WIP:${id}:${batch}`, stage: "WIP", value_basis: "HISTORICAL_OPEN_BATCH_LOWER_BOUND", substage: "OPEN_AT_CUTOFF", product_id: id, product_name: name, sku_id: null, sku_name: null, batch_number: batch, uom: null, quantity: null, rate: null, value_exact: null, estimated_value: null, position_basis: "RECONSTRUCTED", valuation_class: "UNAVAILABLE", unvalued_reason: "HISTORICAL_WIP_QUANTITY_NOT_EVIDENCED", reconstruction: { commenced_on: "2026-11-20", open_activities: ["Mixing"], work_log_rows: 3, bulk_recorded_at_cutoff: false, output_recorded_at_cutoff: false, conflicting_batch_sizes: false, ...rec }, incurred_material: inc, remarks: "Open at cutoff per dated work-log records; remaining quantity and value not evidenced." });
function partialize(d, sel) {
  const wip = [PWIP(11, "Kottamchukkadi Thailam", "007", INC("VALUED_LOWER_BOUND", 4, 4, "41426.7", ["120.125", "L"], {}, 2)), PWIP(12, "Dhanwantharam Kuzhambu", "B208", INC("PARTLY_VALUED_LOWER_BOUND", 3, 2, "2500.5", ["60.5", "L"], { no_resolved_rate: 1 })), PWIP(14, "Yashti Lehyam", "C310", INC("NO_ISSUE_EVIDENCE", 0, 0, null, ["250", "Kg"])), PWIP(15, "Mahanarayana Thailam", "D411", INC("OUTPUT_ALREADY_RECORDED_NOT_SEPARABLE", 5, 5, null, ["80", "L"]), { output_recorded_at_cutoff: true }), PWIP(16, "Ashwagandha Rasayanam", "E512", INC("PARTLY_VALUED_LOWER_BOUND", 2, 0, null, { reason: "BMR_PRODUCT_UOM_MISMATCH" }, { issue_unit_differs_from_rate_unit: 2 }))];
  const rest = d.rows.filter((r) => r.stage !== "WIP").map((r) => ({ ...r, valuation_class: "ESTABLISHED", position_basis: "RECONSTRUCTED" }));
  const rows = [...(sel.includes("WIP") ? wip : []), ...rest], est = rest.reduce((a, r) => a + sc7(r.value_exact.__t), 0n);
  const stage_status = { ...d.stage_status }, totals = { ...d.stage_totals };
  if (sel.includes("WIP")) { stage_status.WIP = { status: "AVAILABLE", reason: "HISTORICAL_WIP_LOWER_BOUND_ONLY_COMPLETENESS_NOT_ESTABLISHED", position_availability: "PARTIAL", detail_row_count: 5, lines: 5, unvalued_lines: 5, excluded_exception_keys: 0, complete: false, value_basis: "HISTORICAL_OPEN_BATCH_LOWER_BOUND", reconstruction_basis: "DAILY_WORK_LOG_RECORDED_BEFORE_CUTOFF", unresolved_identity_keys: 0, established_lines: 0, provisional_lines: 0, unavailable_lines: 5, established_subtotal: null, provisional_subtotal: null, subtotal_basis: "NOT_VALUED_HISTORICAL_LOWER_BOUND" }; totals.WIP = null; }
  const { capture_observed_at, capture_cutoff_review, ...keep } = d;
  return { ...keep, ...(sel.includes("WIP") ? { historical_wip_evidence: { basis: "DAILY_WORK_LOG_RECORDED_BEFORE_CUTOFF", position: "LOWER_BOUND_ONLY", incurred_material_summary: { batches: 5, issue_lines_after_cutoff_excluded: 2, batch_quantity_established: 4, batch_quantity_not_established: 1 } } } : {}), rows, stage_status, stage_totals: totals, totals_complete: !sel.includes("WIP"), statement_total: sel.includes("WIP") ? null : d.statement_total, evidenced_scope: { ...d.evidenced_scope, covers_all_selected: !sel.includes("WIP") }, estimate_totals: sel.includes("WIP") ? { WIP: null } : {},
    valuation_totals: { contract: "DEPARTMENTAL_VALUATION_CLASSES_V1", wip_position_availability: sel.includes("WIP") ? "PARTIAL" : null, ...(sel.includes("WIP") ? { wip_incurred_material: { basis: "RM_ISSUES_RECORDED_BEFORE_CUTOFF_AT_COSTING_RUN_RATE", in_statement_totals: false, value_class: "PROVISIONAL", rows: 5, no_issue_evidence_rows: 1, output_recorded_rows: 1, partly_valued_rows: 2, valued_rows: 1, valued_lower_bound: T("41426.7"), partly_valued_lower_bound: T("2500.5") } } : {}),
      established_total: T(fromSc7(est)), provisional_total: T("0"), unavailable_lines: 0, wip_partial_unavailable_lines: sel.includes("WIP") ? 5 : 0, unavailable_lines_all_stages: sel.includes("WIP") ? 5 : 0, detail_row_count: rows.length, excluded_exception_keys: 0, stage_unavailable: false,
      established_and_provisional_total: T(fromSc7(est)), total_state: sel.includes("WIP") ? "INCOMPLETE" : "COMPLETE_ESTABLISHED", wip_estimate_included: false } };
}
export function deptData(stages = ["WIP", "FG_BULK", "BOTTLED"], end = "2026-11-30", mode = "full") {
  const sel = ["WIP", "FG_BULK", "BOTTLED"].filter((s) => stages.includes(s));
  return mode === "wippartial" ? partialize(deptDataBase(stages, end, "full"), sel) : deptDataBase(stages, end, mode);
}
function deptDataBase(stages = ["WIP", "FG_BULK", "BOTTLED"], end = "2026-11-30", mode = "full") {
  const all = ["WIP", "FG_BULK", "BOTTLED"], sel = all.filter((s) => stages.includes(s));
  const noWip = mode === "nowip", review = mode === "wipreview", est = mode === "wipest" || review; // wipest: WIP is a standard-cost estimate, as the server returns it today
  const src = (mode === "empty" ? [] : DEPT_ROWS).map((r) => (mode === "partial" && r.row_key === "bulk:803" ? { ...r, rate: null, rate_basis: "NO_RATE_FOUND", value_exact: null, unvalued_reason: "NO_RATE_FOR_PRODUCT_AT_CUTOFF" } : r))
    .map((r) => (est && r.stage === "WIP" ? (review && r.batch_number === "B207" ? { ...r, quantity: null, rate: null, rate_basis: null, estimated_value: null, value_exact: null, value_basis: "STANDARD_COST_ESTIMATE", unvalued_reason: "POST_CUTOFF_ACTIVITY_REVIEW" } : { ...r, estimated_value: r.value_exact, value_exact: null, value_basis: "STANDARD_COST_ESTIMATE", unvalued_reason: "STANDARD_COST_ESTIMATE_ONLY_PENDING_MATERIAL_EVIDENCE_UNAVAILABLE" }) : r));
  const rows = src.filter((r) => sel.includes(r.stage) && !(noWip && r.stage === "WIP")).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, ["quantity", "rate", "value_exact", "estimated_value"].includes(k) && v !== null ? T(v) : v])));
  const stageOk = (t) => !(noWip && t === "WIP") && rows.filter((r) => r.stage === t).every((r) => r.value_exact !== null);
  const totals = Object.fromEntries(sel.map((t) => [t, stageOk(t) ? T(fromSc7(src.filter((r) => r.stage === t).reduce((a, r) => a + sc7(r.value_exact), 0n))) : null]));
  const complete = sel.every(stageOk);
  const exact = complete ? sel.reduce((a, t) => a + sc7(totals[t].__t), 0n) : 0n;
  const okStages = sel.filter(stageOk), partTotal = okStages.reduce((a, t) => a + sc7(totals[t].__t), 0n);
  return { contract: "DEPARTMENTAL_MANUFACTURING_STATEMENT_V1", selected_stages: sel, excluded_stages: all.filter((s) => !sel.includes(s)), period_end: end, cutoff: "2026-12-01T00:00:00+05:30", source_revision: "rev-20261201-1", bank_issue_allowed: false,
    ...(est && sel.includes("WIP") ? { capture_observed_at: "2026-12-01T00:03:12+05:30", capture_cutoff_review: { basis: "OBSERVATION_NOT_HISTORICAL_REPLAY", affected_wip_keys: review ? [{ product_id: 12, batch_number: "B207" }] : [], limitation: "Mutable work log stage membership cannot be reconstructed at midnight; recorded post-cutoff activity withholds affected estimates." } } : {}),
    rows, stage_status: Object.fromEntries(sel.map((t) => [t, noWip && t === "WIP" ? { status: "NOT_ESTABLISHED", reason: "NO_MONTH_END_CAPTURE" } : { status: "AVAILABLE", reason: null, complete: stageOk(t), value_basis: est && t === "WIP" ? "STANDARD_COST_ESTIMATE" : "EVIDENCED_INVENTORY", excluded_exception_keys: 0 }])),
    valuation: { rate_run_id: 158, basis: "DRAFT_RUN", footer: "Valued at the latest successful draft costing run for this month-end; not approved." + (est && sel.includes("WIP") ? " WIP is a standard batch cost estimate, not an evidenced inventory value; it is excluded from every total." : "") },
    stage_totals: totals, totals_complete: complete, statement_total: complete ? T(fromSc7(exact)) : null,
    evidenced_scope: { stages: okStages, total: okStages.length ? T(fromSc7(partTotal)) : null, covers_all_selected: complete },
    estimate_totals: est && sel.includes("WIP") ? { WIP: src.filter((r) => r.stage === "WIP").some((r) => r.estimated_value === null) ? null : T(fromSc7(src.filter((r) => r.stage === "WIP").reduce((a, r) => a + sc7(r.estimated_value), 0n))) } : {} };
}
export function deptDoc(end, stages, mode) {
  const c = ctxFor("wip", end);
  const env = { contract_version: 1, report_id: c.report_id, section: "wip", retrieved_at: "2026-12-15T23:13:45+05:30", limit: null, offset: 0, scope: "CLOSING_POSITION", from: end, to: end, source: "departmental_statement", status: "AVAILABLE", reason: null, data: deptData(stages, end, mode) };
  return { c, S: { wip: env } };
}

// SYNTHETIC P4 contract (issue #641): material_priority_v1.supply + material_quantities.supply_position. Invented names and figures.
// Each row: [kind, name, uom, batches short, in process, short qty, outstanding indents, coverage]
export const SUPPLY_ROWS = [
  ["PM", "Synthetic cap 28", "Nos", 90, 30, 120000, 5000, "PART"], ["PM", "Synthetic bottle 450", "Nos", 40, 12, 60000, 60000, "FULL"],
  ["RM", "Synthetic oil", "Kg", 30, 9, 4200, 4000, "PART"], ["RM", "Synthetic root (D)", "Kg", 22, 0, 180.4, 0, "NONE"], ["PM", "Synthetic bottle 100", "Nos", 18, 3, 900, 2000, "FULL"],
];
export function withSupply(doc, { state = "CURRENT", access = "full", rows = SUPPLY_ROWS, notAssessed = true, generation = 7, newer = state === "INTERIM" } = {}) {
  const d = structuredClone(doc), gen = { id: 7, assessed_at: "2026-12-25T08:30:00+05:30", queue_month: "2026-12-01", rm_stock_as_of: "2026-12-25", pm_stock_as_of: "2026-12-25", newer_stock_loaded: newer };
  const items = rows.map(([kind, name, uom, b, ip, short, ind, coverage, own = 0], i) => ({ kind, stock_item_id: i + 1, name, uom, impact_rank: i + 1, batches_short: b, batches_in_process_short: ip, batches_own_need_exceeds_stock: own, batches_competing: b - own,
    short_qty: short, stock_qty: 100, outstanding_indent_qty: coverage === "NOT_ASSESSED" ? null : ind, uncovered_qty: coverage === "NOT_ASSESSED" ? null : Math.max(short - ind, 0), coverage, reason: coverage === "NOT_ASSESSED" ? "GENERATION_MISMATCH" : null, receiving_only: false }));
  const not = notAssessed ? [{ kind: "RM", stock_item_id: 90, name: "Synthetic processed herb (Sudhi)", batches: 4, reason: "STOCK_ITEM_NOT_LINKED" }, { kind: "RM", stock_item_id: 91, name: "Synthetic gram (D)", batches: 1, reason: "NEGATIVE_STOCK" }] : [];
  const n = (k, f) => items.filter((x) => x.kind === k && f(x)).length, cls = (k) => ({ materials: n(k, () => true), short: n(k, () => true), full: n(k, (x) => x.coverage === "FULL"), part: n(k, (x) => x.coverage === "PART"), none: n(k, (x) => x.coverage === "NONE"), coverage_not_assessed: n(k, (x) => x.coverage === "NOT_ASSESSED"), shortage_not_assessed: not.filter((x) => x.kind === k).length, receiving_only: 0 });
  const sh = d.sections.material_shortages.data;
  sh.material_priority_v1 = { ...sh.material_priority_v1, supply: state === "UNAVAILABLE" ? { state, reason: "SETS_DO_NOT_MATCH_GENERATION", generation: gen } : { state, generation: gen, short: { RM: n("RM", () => true), PM: n("PM", () => true) }, not_assessed: not },
    kinds: ["RM", "PM"].map((kind) => { const list = items.filter((x) => x.kind === kind).map((x, i) => ({ material_id: x.stock_item_id, material: x.name, uom: x.uom, rank: i + 1, impact_rank: x.impact_rank, affected_batches: x.batches_short, deficit_batches: x.batches_own_need_exceeds_stock, competing_demand_batches: x.batches_competing, requirement_lines: x.batches_short, batches_short: x.batches_short, batches_in_process_short: x.batches_in_process_short }));
      return { kind, assessed_batches: 200, actionable_batches: list.length ? Math.max(...list.map((x) => x.batches_short)) : 0, distinct_batches_by_class: {}, actionable_batches_by_queue_state: {}, ranked_items: list.length, items_included: list.length, items: list, sum_of_item_batches: list.reduce((a, x) => a + x.batches_short, 0) }; }) };
  if (access === "full") d.sections.material_quantities = { section: "material_quantities", status: "AVAILABLE", data: { contract: "MATERIAL_REQUIREMENT_QUANTITIES_V1", state: "ESTABLISHED", planning_month: "2026-12-01", stock_as_of: "2026-12-25", counts: {}, items: {},
    supply_position: state === "UNAVAILABLE" ? { state, contract: "MATERIAL_SUPPLY_POSITION_V1", generation: gen } : { state, contract: "MATERIAL_SUPPLY_POSITION_V1", generation: { ...gen, id: generation }, summary: { RM: cls("RM"), PM: cls("PM") }, items, not_assessed: not,
      further_indent: { planning_month: "2026-12-01", counts: { RM: 3, PM: 2 }, provisional: 1, not_assessed: 0, items: [{ kind: "PM", stock_item_id: 1, name: "Synthetic cap 28", uom: "Nos", qty: 90000, requirement_state: "ESTABLISHED" }, { kind: "RM", stock_item_id: 3, name: "Synthetic oil", uom: "Kg", qty: 850.5, requirement_state: "PROVISIONAL" }] },
      outstanding_indent_value: { known_value_inr: 12500000, lines: 400, lines_without_value: 20, older_than_180_days_inr: 3000000, published_at: "2026-12-25T07:00:00+05:30", by_kind: { RM: 10000000, PM: 2500000 } } } } };
  else if (access === "denied") d.sections.material_quantities = { section: "material_quantities", status: "WITHHELD", data: null };
  else delete d.sections.material_quantities;
  if (access !== "full") for (const sec of Object.values(d.sections)) { // the server removes indent-derived indirect quantities without procurement access (P4)
    const p = sec?.data?.ind_requirement_priority;
    if (p?.items) p.items = p.items.map((i) => ({ ...i, outstanding_indent_qty: null, net_requirement_qty: null, recommended_qty: null, cover_ratio: null, procurement_restricted: true }));
  }
  return d;
}

// SYNTHETIC management indicators (migration 20261231090000): sales by district and finished goods by godown. Invented names and figures; the amounts add up to the document's own totals.
export const INDICATOR_ROWS = [
  ["PM", "Synthetic cap 28 mm", "Nos", 41, 11, 64000, 5000, "PART", 9], ["PM", "Synthetic carton 450 ml", "Nos", 26, 7, 18500, 18500, "FULL", 2], ["PM", "Synthetic label 200 ml", "Nos", 17, 5, 9200, 0, "NONE", 5], ["PM", "Synthetic bottle 100 ml", "Nos", 30, 0, 7400, 9000, "FULL", 0],
  ["RM", "Synthetic dried root A", "Kg", 24, 9, 420.5, 100, "PART", 9], ["RM", "Synthetic base oil B", "Kg", 19, 6, 310, 310, "FULL", 0], ["RM", "Synthetic resin C", "Kg", 12, 4, 36.2, 0, "NONE", 4], ["RM", "Synthetic seed D", "Kg", 28, 0, 95, 0, "NONE", 3], ["RM", "Synthetic salt E", "Kg", 3, 0, 4.5, 10, "FULL", 0],
];
export function withIndicators(doc, { districts = true, godowns = true, priority = true } = {}) {
  const d = structuredClone(doc), t = d.sections.sales_territory?.data, f = d.sections.finished_goods?.data;
  if (districts && t) {
    const total = t.periods.find((p) => p.key === "CURRENT").scope?.sales_value ?? t.periods.find((p) => p.key === "CURRENT").selection.sales_value, r2 = (x) => Math.round(x * 100) / 100;
    const un = t.rows.filter((r) => r.key === null).reduce((a, r) => a + (r.current?.sales_value || 0), 0), left = total - un;
    const parts = [0.55, 0.2, 0.15].map((x) => r2(left * x)); parts.push(r2(left - parts.reduce((a, x) => a + x, 0)));
    t.districts = { contract: "SALES_DISTRICTS_V1", from: d.from, to: d.to, complete: true, scope_value: total, without_district_value: r2(un), districts: 4,
      rows: ["Synthetic District One", "Synthetic District Two", "Synthetic District Three", "Synthetic District Four"].map((label, i) => ({ key: String(i + 1), label, sales_value: parts[i], contribution_pct: r2((parts[i] / total) * 100) })) };
  }
  if (t && !t.unassigned_reasons) {
    const un = t.rows.filter((r) => r.key === null).reduce((a, r) => a + (r.current?.sales_value || 0), 0), link = Math.round(un * 20) / 100;
    if (un) t.unassigned_reasons = [{ status: "KYC_INCOMPLETE", sales_value: Math.round((un - link) * 100) / 100, source_ledgers: 31 }, { status: "IDENTITY_UNMAPPED", sales_value: link, source_ledgers: 6 }];
  }
  if (godowns && f) {
    const v = f.scope.stock_value;
    f.by_godown = { contract: "FG_BY_GODOWN_V1", low_cover_months: 1, low_excludes_out_of_stock: true, demand_basis: "SKU_GODOWN_FORECAST", rows: [["HO_IK", "Synthetic Godown North", v.ik, 340, 21, 44, 0, 0], ["HO_OK", "Synthetic Godown South", v.ok, 290, 63, 38, 1, 2], ["KKD", "Synthetic Depot East", v.kkd, 260, 34, 29, 0, 0]]
      .map(([code, name, stock_value, applicable_skus, out_of_stock_skus, low_skus, negative_skus, not_assessed_skus]) => ({ code, name, stock_value, applicable_skus, out_of_stock_skus, low_skus, negative_skus, not_assessed_skus })) };
  }
  if (priority && f) {
    const row = ([item, pack_size, uom, market, stock, monthly_demand], i) => ({ rank: i + 1, sku_id: 9000 + i, item, pack_size, uom, market, state: stock ? "LOW" : "OUT_OF_STOCK", stock, monthly_demand, mos: Math.round((stock / monthly_demand) * 1000) / 1000 });
    f.priority_skus = { contract: "FG_PRIORITY_SKUS_V1", mos_basis: "STOCK_CHECKER", low_mos_below: 1, out_of_stock_skus: 18, no_stock_anywhere_skus: 6, low_skus: 27, negative_skus: 1, not_assessed_skus: 9, positions: 47,
      rows: [["Synthetic Rasayanam A", 100, "g", "KERALA", 410, 5200], ["Synthetic Thailam B", 200, "mL", "ALL", 0, 1450], ["Synthetic Choornam C", 50, "g", "OUTSIDE_KERALA", 0, 960], ["Synthetic Arishtam D", 450, "mL", "KERALA", 340, 1280], ["Synthetic Gulika E", 100, "Nos", "ALL", 95, 870],
        ["Synthetic Lepam F", 15, "g", "OUTSIDE_KERALA", 45, 640], ["Synthetic Keram G", 200, "mL", "KERALA", 0, 520], ["Synthetic Syrup H", 100, "mL", "ALL", 210, 700], ["Synthetic Kanji I", 500, "g", "ALL", 0, 310]].map(row) };
  }
  return d;
}
