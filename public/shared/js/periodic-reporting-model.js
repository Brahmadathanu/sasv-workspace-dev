// Periodic Management Reporting — presentation model (pure, DOM-free).
// Arranges server section payloads for display. It never derives a business figure: no growth, no totals across incompatible units,
// no completion, no plan attainment. Counts are counts of rows the server returned; quantities stay in their own unit.
import { hasPayload, num, statusInfo } from "./periodic-reporting-contract.js?v=20261217-pr4";
import { summaryModel, groupBatches, pipelineRow, skuRowModel, exceptionModel, pipelineStateLabel, evidenceLabel, measureLabel, humanise, productLabel } from "./ei-production-model.js?ei-r8=24";

export const sec = (doc, key) => (doc?.sections && doc.sections[key]) || null;
export const dataOf = (doc, key) => { const s = sec(doc, key); return hasPayload(s) ? s.data : null; };
const arr = (v) => (Array.isArray(v) ? v : []);
const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);

// ---- sales ---------------------------------------------------------------------------------------------------------------------------
export function salesTriple(doc, key) {
  const d = dataOf(doc, key);
  if (!obj(d)) return null;
  const one = (o) => (obj(o) ? { amount: num(o.observed_mapped_amount), status: o.status || "", from: o.from || null, to: o.to || null, watermark: o.source_watermark || null } : null);
  return { current: one(d.current), previous: one(d.previous), prior: one(d.prior_year), hasPrevious: "previous" in d };
}
export function salesDaily(doc) {
  const d = dataOf(doc, "sales_daily");
  return arr(d?.rows).map((r) => ({ from: r.from || null, to: r.to || null, amount: num(r.observed_mapped_amount), status: r.status || "", watermark: r.source_watermark || null }));
}
// Ranked territory/product/SKU rows exactly as the server returns them (server comparison and contribution fields).
export function rankRows(doc, key) {
  const s = sec(doc, key);
  const d = hasPayload(s) ? s.data : null;
  if (!obj(d)) return { state: s?.status || "MISSING", rows: [], total: null, complete: false, basis: null };
  const rows = arr(d.rows).map((r) => ({
    key: r.key, label: r.label || (r.key === null || r.key === undefined ? "Unmapped / unresolved" : String(r.key)),
    current: num(r.current?.sales_value), preceding: num(r.preceding?.sales_value), yearAgo: num(r.year_ago?.sales_value),
    share: num(r.contribution_pct), gPre: num(r.preceding_growth_pct), gYa: num(r.year_ago_growth_pct), dPre: num(r.preceding_delta), dYa: num(r.year_ago_delta),
    aspBilled: num(r.asp_billed_package), aspActual: num(r.asp_actual_package),
  }));
  const total = num(d.total);
  return { state: s.status, rows, total, complete: d.has_more !== true && (total === null || rows.length >= total), basis: { comparison: d.comparison_basis ?? null, contribution: d.contribution_basis ?? null, completeness: d.import_completeness ?? null, classification: d.classification_basis ?? null } };
}
// The unmapped bucket ("Unresolved or missing") ranks first while territory mapping is incomplete; it is shown as it is, with a note.
export const UNMAPPED_TERRITORY_NOTE = "Most sales are not yet mapped to a territory because the Debtor KYC updates are still in progress, so the leading territory shows as unresolved.";
export const isUnmapped = (r) => !!r && (r.key === null || r.key === undefined || /^unresolved|missing/i.test(String(r.label || "")));
export const topByCurrent = (rows, n) => rows.filter((r) => r.current !== null).sort((a, b) => b.current - a.current).slice(0, n);

// ---- production ----------------------------------------------------------------------------------------------------------------------
export const prodSummary = (doc, key) => { const d = dataOf(doc, key); return obj(d) ? summaryModel(d) : null; };
export function prodDaily(doc) {
  const d = dataOf(doc, "production_daily");
  return arr(d?.rows).map((r) => (obj(r) ? { asOf: r.as_of_date || r.period_from || null, summary: summaryModel(r) } : null)).filter(Boolean);
}
export function manufacturingBatches(doc) {
  const s = sec(doc, "manufacturing");
  const d = hasPayload(s) ? s.data : null;
  if (!obj(d)) return { state: s?.status || "MISSING", batches: [], rows: 0, total: null, complete: false };
  const rows = arr(d.rows);
  return { state: s.status, batches: groupBatches(rows), rows: rows.length, total: num(d.total_rows), complete: d.has_more !== true && rows.length >= (num(d.total_rows) ?? 0), cost: d.cost_reference || null };
}
export function skuOps(doc, key) {
  const s = sec(doc, key);
  const d = hasPayload(s) ? s.data : null;
  if (!obj(d)) return { state: s?.status || "MISSING", rows: [], total: null, complete: false };
  const rows = arr(d.rows);
  return { state: s.status, rows: key === "production_exceptions" ? rows.map(exceptionModel) : rows.map(skuRowModel), total: num(d.total_rows), complete: d.has_more !== true && rows.length >= (num(d.total_rows) ?? 0) };
}
// SKU lines grouped by product and measure; packs of different measures are never added.
export function fillingByProduct(rows) {
  const m = new Map();
  for (const r of rows) {
    const k = String(r.product ?? r.productName);
    const p = m.get(k) || { product: r.productName, productId: r.product, filling: 0, transfer: 0, lines: 0, skus: new Set() };
    if (r.measure === "FILLING" && r.packs !== null) p.filling += r.packs;
    else if (r.measure === "FG_TRANSFER" && r.packs !== null) p.transfer += r.packs;
    p.lines++; p.skus.add(r.sku);
    m.set(k, p);
  }
  return [...m.values()].map((p) => ({ ...p, skus: p.skus.size }));
}

export const PIPELINE_ORDER = Object.freeze(["NOT_INITIATED", "WIP", "FG_BULK", "BOTTLED", "MIXED", "TRANSFERRED_ONLY"]);
export const PIPELINE_STYLE = Object.freeze({ NOT_INITIATED: "grey", WIP: "amber", FG_BULK: "teal", BOTTLED: "blue", MIXED: "violet", TRANSFERRED_ONLY: "green" });
export function pipelineVm(doc) {
  const s = sec(doc, "pipeline");
  const d = hasPayload(s) ? s.data : null;
  if (!obj(d)) return { state: s?.status || "MISSING", rows: [], counts: [], complete: false, total: null };
  const rows = arr(d.rows).map(pipelineRow);
  const total = num(d.total_rows);
  const complete = d.has_more !== true && (total === null || rows.length >= total);
  const counts = new Map();
  for (const r of rows) counts.set(r.state, (counts.get(r.state) || 0) + 1);
  const order = [...PIPELINE_ORDER, ...[...counts.keys()].filter((k) => !PIPELINE_ORDER.includes(k))];
  const raw = arr(d.rows);
  const pastDue = raw.filter((r) => r.primary_state === "WIP" && Number(r.past_due_days) > 0);
  return {
    state: s.status, rows, total, complete, counts: order.filter((k) => counts.has(k)).map((k) => ({ state: k, label: pipelineStateLabel(k), n: counts.get(k) })),
    pastDue: pastDue.map((r) => ({ product: r.product_name, batch: r.batch_number, days: Number(r.past_due_days), due: r.wip_due_date || null, started: r.wip_started_on || null })).sort((a, b) => b.days - a.days),
    wipCount: counts.get("WIP") || 0, raw,
  };
}
export function planVm(doc) {
  const s = sec(doc, "plan_attainment");
  const d = hasPayload(s) ? s.data : null;
  if (!obj(d)) return { state: s?.status || "MISSING" };
  const rows = arr(d.rows);
  const warn = rows.filter((r) => r.chronology_status && r.chronology_status !== "VALID" && r.chronology_status !== "UNMAPPED").length || rows.filter((r) => r.ambiguous_link).length;
  const unmapped = rows.filter((r) => r.chronology_status === "UNMAPPED").length;
  return { state: s.status, month: d.month, through: d.through, applied: num(d.applied_batches), linked: num(d.linked), withReceipt: num(d.with_receipt), pct: num(d.observed_receipt_pct), rows, warnings: warn, unmapped, reason: s.reason };
}

// ---- constraints ---------------------------------------------------------------------------------------------------------------------
export const ASSESSMENTS = Object.freeze([
  ["PHYSICAL_SHORTAGE", "Physical shortage", "rust"], ["STOCK_GAP_RECEIVING_UNKNOWN", "Stock gap · receiving unknown", "amber"], ["RECEIVING_BACKED", "Receiving-backed", "blue"],
  ["ISSUE_PENDING_STOCK_AVAILABLE", "Issue pending · stock available", "teal"], ["RESERVATION_OR_EVIDENCE_REVIEW", "Reservation / evidence review", "violet"], ["REVIEW", "Other review", "grey"],
]);
export function constraintsVm(doc) {
  const s = sec(doc, "material_shortages");
  const d = hasPayload(s) ? s.data : null;
  if (!obj(d)) return { state: s?.status || "MISSING", rows: [] };
  const rows = arr(d.rows);
  const matrix = {};
  for (const [a] of ASSESSMENTS) matrix[a] = { RM: 0, PM: 0 };
  const other = {};
  for (const r of rows) {
    const a = r.assessment, k = r.kind === "PM" ? "PM" : "RM";
    if (matrix[a]) matrix[a][k]++; else { other[a] = other[a] || { RM: 0, PM: 0 }; other[a][k]++; }
  }
  const products = (a) => new Set(rows.filter((r) => r.assessment === a).map((r) => r.product_id ?? r.product_name)).size;
  return { state: s.status, rows, matrix, other, products, oldest: d.oldest_refresh || null, newest: d.newest_refresh || null, total: num(d.total_rows) ?? rows.length, complete: d.has_more !== true };
}

// Past-due work-in-process batches that also carry a recorded physical shortage of a raw (RM) or packing (PM) material line.
// A batch is identified by product and batch number; only recorded shortage lines of the server's manufacturing-constraints section count.
export function dueShortage(doc) {
  const pv = pipelineVm(doc), cv = constraintsVm(doc);
  if (!pv.rows?.length || !pv.complete || !cv.rows?.length || !pv.pastDue.length) return null;
  const key = (p, b) => `${String(p ?? "").trim().toLowerCase()}|${String(b ?? "").trim().toLowerCase()}`;
  const due = new Map(pv.pastDue.map((x) => [key(x.product, x.batch), x]));
  const rm = new Set(), pm = new Set();
  for (const r of cv.rows) { if (r.assessment !== "PHYSICAL_SHORTAGE") continue; const k = key(r.product_name, r.batch_number); if (!due.has(k)) continue; (r.kind === "PM" ? pm : rm).add(k); }
  const either = new Set([...rm, ...pm]);
  return { pastDue: pv.pastDue.length, rm: rm.size, pm: pm.size, either: either.size, batches: [...either].map((k) => ({ ...due.get(k), rm: rm.has(k), pm: pm.has(k) })).sort((a, b) => b.days - a.days) };
}

// ---- position ------------------------------------------------------------------------------------------------------------------------
export function financeVm(doc) {
  const d = dataOf(doc, "finance");
  if (!obj(d)) return null;
  return { asOf: d.as_of || null, basis: d.basis || null, bounds: arr(d.bounds).map(Number), groups: arr(d.groups).map((g) => ({ key: g.group, label: g.label || humanise(g.group), buckets: arr(g.bucket_amounts).map(num), counts: arr(g.bucket_bill_counts).map(num), total: num(g.total_amount), bills: num(g.bill_count), parties: num(g.party_count), oldest: num(g.oldest_age_days), avg: num(g.weighted_avg_age_days), undated: num(g.undated_amount), undatedBills: num(g.undated_bill_count) })) };
}
export const bandLabels = (bounds) => { const b = bounds || []; return [...b.map((x, i) => `${i === 0 ? 0 : b[i - 1] + 1}–${x}`), `Over ${b[b.length - 1]}`]; };
export function inventoryVm(doc, key) {
  const d = dataOf(doc, key);
  if (!obj(d)) return null;
  return { asOf: d.as_of || null, reportDate: d.report_date || null, scope: obj(d.scope), categories: arr(d.by_category), sub: arr(d.by_subcategory), statuses: d.statuses ?? null, sourceDates: d.source_dates ?? null, limitations: d.source_limitations ?? null, whole: d.whole_business_stock_evidence ?? null, top: d.top ?? null };
}
export function procurementVm(doc) {
  const s = sec(doc, "procurement");
  const d = hasPayload(s) ? s.data : null;
  if (!obj(d)) return { state: s?.status || "MISSING", rows: [] };
  const rows = arr(d.rows).map((r) => ({ kind: r.source_kind || "", id: r.inv_stock_item_id, name: r.name || "", last: r.last_voucher || null, amount: num(r.observed_inr) }));
  return { state: s.status, rows, total: num(d.observed_inr), last: d.last_voucher || null, count: num(d.total_rows) ?? rows.length, complete: d.has_more !== true };
}
export function kycVm(doc) {
  const d = dataOf(doc, "kyc");
  return obj(d) ? d : null;
}
export function valueRefVm(doc) {
  const d = dataOf(doc, "production_value");
  return obj(d) ? d : null;
}
export function placeholders(doc) {
  return ["collections", "payments", "profitability"].filter((k) => sec(doc, k)).map((k) => ({ key: k, status: sec(doc, k).status, reason: sec(doc, k).reason || null }));
}

// ---- evidence register (every section's qualification, kept in printed copies) -------------------------------------------------------
export function evidenceRegister(doc, labels) {
  return Object.entries(doc?.sections || {}).map(([key, s]) => ({
    key, label: labels?.[key] || key, status: s.status, tone: statusInfo(s.status).tone, reason: s.reason || null, scope: s.scope || null, source: s.source || null,
    from: s.from || null, to: s.to || null, retrieved: s.retrieved_at || null, rows: Array.isArray(s.data?.rows) ? s.data.rows.length : null,
  }));
}
export { evidenceLabel, measureLabel, pipelineStateLabel, humanise, productLabel };
