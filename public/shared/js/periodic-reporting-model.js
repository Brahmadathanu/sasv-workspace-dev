// Periodic Management Reporting — presentation model (pure, DOM-free).
// Arranges server section payloads for display. It never derives a business figure: no growth, no totals across incompatible units,
// no completion, no plan attainment. Counts are counts of rows the server returned; quantities stay in their own unit.
import { hasPayload, num, statusInfo } from "./periodic-reporting-contract.js?v=20261217-pr7";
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
// One period's measure object of an ei_sales_territory row or total: value, billed and actual package counts and distinct purchasing customers.
// A missing observation stays null (never zero); a signed value keeps its sign. Package counts are counts of packs, not weight or volume.
const measure = (o) => (obj(o) ? { sales: num(o.sales_value), billed: num(o.billed_packages), actual: num(o.actual_packages), customers: num(o.purchasing_customers) } : null);
// Ranked territory/product/SKU rows exactly as the server returns them (server comparison and contribution fields), now with the package measures of
// CURRENT, PRECEDING and YEAR_AGO, and the server's own whole-scope totals (periods[].selection / .scope) that the rows must add up to.
// Distinct purchasing customers are never summed: a row's count is that row's, and the overall count is the server's.
export function rankRows(doc, key) {
  const s = sec(doc, key);
  const d = hasPayload(s) ? s.data : null;
  if (!obj(d)) return { state: s?.status || "MISSING", rows: [], total: null, complete: false, basis: null, totals: null };
  const rows = arr(d.rows).map((r) => ({
    key: r.key, label: r.label || (r.key === null || r.key === undefined ? "Unmapped / unresolved" : String(r.key)),
    current: num(r.current?.sales_value), preceding: num(r.preceding?.sales_value), yearAgo: num(r.year_ago?.sales_value),
    share: num(r.contribution_pct), gPre: num(r.preceding_growth_pct), gYa: num(r.year_ago_growth_pct), dPre: num(r.preceding_delta), dYa: num(r.year_ago_delta),
    aspBilled: num(r.asp_billed_package), aspActual: num(r.asp_actual_package),
    pk: { cur: measure(r.current), pre: measure(r.preceding), ya: measure(r.year_ago) },
  }));
  const total = num(d.total);
  const per = (k) => arr(d.periods).find((p) => p?.key === k);
  const tot = (k) => { const p = per(k); if (!p) return null; const sel = measure(p.selection), sc = measure(p.scope); return sel || sc ? { sales: sel?.sales ?? sc?.sales ?? null, billed: sel?.billed ?? sc?.billed ?? null, actual: sel?.actual ?? sc?.actual ?? null, customers: sel?.customers ?? null, from: p.from || null, to: p.to || null } : null; };
  return { state: s.status, rows, total, complete: d.has_more !== true && (total === null || rows.length >= total), basis: { comparison: d.comparison_basis ?? null, contribution: d.contribution_basis ?? null, completeness: d.import_completeness ?? null, classification: d.classification_basis ?? null }, totals: { cur: tot("CURRENT"), pre: tot("PRECEDING"), ya: tot("YEAR_AGO") } };
}
// Package reconciliation of one ranking against the server's whole-scope total of the same report scope. Additive counts only; every row needs an observation.
const milli = (v) => Math.round(Number(v) * 1000);
export function packageSum(rank, period, field) {
  const t = rank?.totals?.[period]?.[field];
  if (!rank?.rows?.length || !rank.complete) return { state: "incomplete", reason: "the ranking is not complete" };
  if (t === null || t === undefined) return { state: "no-total", reason: "the server returned no total for this scope" };
  // A row whose whole period measure is absent (no sales of that group in that period) adds nothing; a measure present with an empty field is a missing observation.
  const vals = rank.rows.map((r) => r.pk?.[period]).filter((m) => m !== null && m !== undefined).map((m) => m[field]);
  if (vals.some((v) => v === null || v === undefined)) return { state: "gap", reason: "a row has no observation", total: t };
  const sum = vals.reduce((a, v) => a + milli(v), 0) / 1000;
  return { state: "ok", sum, total: t, diff: milli(sum) - milli(t) };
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
    pastDue: pastDue.map((r) => ({ productId: r.product_id ?? null, product: r.product_name, batch: r.batch_number, days: Number(r.past_due_days), due: r.wip_due_date || null, started: r.wip_started_on || null })).sort((a, b) => b.days - a.days),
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
  return { state: s.status, rows, matrix, other, products, oldest: d.oldest_refresh || null, newest: d.newest_refresh || null, total: num(d.total_rows) ?? rows.length, complete: d.has_more !== true && rows.length >= (num(d.total_rows) ?? 0) && rows.every((r) => r.assessment && String(r.batch_number ?? "").trim() !== "" && String(r.material ?? "").trim() !== "") };
}

// ---- batches, shortages ---------------------------------------------------------------------------------------------------------------
// A batch is identified by CANONICAL product id plus batch number. The trimmed, lower-cased product name plus batch number is used only as a controlled
// fallback when an id is missing on one side, and only when that fallback names exactly one canonical batch in the pipeline. Two different canonical ids are
// never matched because their names agree, products that merely share a display name stay distinct, and a renamed product keeps one identity through its id.
const norm = (v) => String(v ?? "").trim().toLowerCase();
const hasId = (v) => v !== null && v !== undefined && v !== "";
const batchKey = (productId, name, batch) => (hasId(productId) ? `id:${productId}|${norm(batch)}` : `n:${norm(name)}|${norm(batch)}`);
// Resolves any (product id, name, batch) to the canonical key of the pipeline batch it denotes, using the pipeline's own rows as the identity index.
// A reference that cannot be tied to exactly one pipeline batch keeps its own key (and is counted in `ambiguous` when the fallback was contested).
export function batchResolver(pv) {
  const ids = new Set(), byName = new Map();
  for (const r of pv?.raw || []) {
    const k = batchKey(r.product_id, r.product_name, r.batch_number);
    if (hasId(r.product_id)) ids.add(k);
    const nk = `n:${norm(r.product_name)}|${norm(r.batch_number)}`;
    if (!byName.has(nk)) byName.set(nk, new Set());
    byName.get(nk).add(k);
  }
  const state = { ambiguous: 0 };
  const key = (productId, name, batch) => {
    const own = batchKey(productId, name, batch), nk = `n:${norm(name)}|${norm(batch)}`, cand = byName.get(nk);
    if (hasId(productId)) {
      if (ids.has(own)) return own;
      const idless = cand ? [...cand].filter((c) => c.startsWith("n:")) : [];
      return idless.length === 1 ? idless[0] : own;
    }
    if (!cand || cand.size === 0) return own;
    if (cand.size === 1) return [...cand][0];
    state.ambiguous++;
    return own;
  };
  return { key, state };
}
// Past-due work-in-process batches (a subset of the batches in process) that also carry a recorded physical shortage of a raw (RM) or packing (PM)
// material line. The RM and PM groups may overlap (a batch short of both is in both), so they are never added: `either` is the distinct count.
export function dueShortage(doc) {
  const pv = pipelineVm(doc), cv = constraintsVm(doc);
  if (!pv.rows?.length || !pv.complete || !cv.rows?.length || !pv.pastDue.length) return null;
  const res = batchResolver(pv), due = new Map();
  for (const x of pv.pastDue) due.set(res.key(x.productId, x.product, x.batch), x);
  const rm = new Set(), pm = new Set();
  for (const r of cv.rows) {
    if (r.assessment !== "PHYSICAL_SHORTAGE") continue;
    const k = res.key(r.product_id, r.product_name, r.batch_number);
    if (!due.has(k)) continue;
    (r.kind === "PM" ? pm : rm).add(k);
  }
  const either = new Set([...rm, ...pm]);
  return { pastDue: pv.pastDue.length, rm: rm.size, pm: pm.size, either: either.size, complete: cv.complete, batches: [...either].map((k) => ({ ...due.get(k), rm: rm.has(k), pm: pm.has(k) })).sort((a, b) => b.days - a.days), ambiguous: res.state.ambiguous };
}
// Canonical keys of the PHYSICAL_SHORTAGE lines of a document, in the order of the rows given (the PDF proof counts these from the annexure rows).
export function shortageLineKeys(doc, rows) {
  const res = batchResolver(pipelineVm(doc));
  return (rows || constraintsVm(doc).rows).map((r) => res.key(r.product_id, r.product_name, r.batch_number));
}
// What physically constrains manufacturing, from the section's recorded PHYSICAL_SHORTAGE lines only. Counts of lines, distinct materials and distinct
// batches are kept apart (a material is short on many lines; a batch can be short of many materials). Materials are never added across units.
// Ranking: batches past due that the material holds up (when the pipeline can say), then all affected batches, then lines, then name and id (code-unit order).
export function shortageInsight(doc) {
  const cv = constraintsVm(doc);
  if (!cv.rows || !cv.matrix) return null;
  const pv = pipelineVm(doc);
  const dueKnown = !!(pv.rows?.length && pv.complete);
  const res = batchResolver(pv), due = new Set();
  if (dueKnown) for (const x of pv.pastDue) due.add(res.key(x.productId, x.product, x.batch));
  const lines = cv.rows.filter((r) => r.assessment === "PHYSICAL_SHORTAGE");
  const batches = new Map(), mats = new Map();
  for (const r of lines) {
    const bk = res.key(r.product_id, r.product_name, r.batch_number);
    const isDue = dueKnown && due.has(bk);
    batches.set(bk, isDue || batches.get(bk) === true);
    const mk = r.material_id !== null && r.material_id !== undefined ? `id:${r.material_id}` : `n:${norm(r.material)}|${norm(r.uom)}|${r.kind === "PM" ? "PM" : "RM"}`;
    const m = mats.get(mk) || { key: mk, id: r.material_id ?? null, name: r.material || "Unnamed material", kind: r.kind === "PM" ? "PM" : "RM", uoms: new Set(), lines: 0, batches: new Set(), dueBatches: new Set(), shortage: 0, shortageKnown: true };
    m.lines++; m.uoms.add(r.uom || ""); m.batches.add(bk); if (isDue) m.dueBatches.add(bk);
    const q = num(r.shortage); if (q === null) m.shortageKnown = false; else m.shortage += q;
    mats.set(mk, m);
  }
  const ranked = [...mats.values()].map((m) => ({ ...m, batches: m.batches.size, dueBatches: dueKnown ? m.dueBatches.size : null, uom: m.uoms.size === 1 ? [...m.uoms][0] : null, shortage: m.shortageKnown && m.uoms.size === 1 ? m.shortage : null }))
    .sort((a, b) => (dueKnown ? b.dueBatches - a.dueBatches : 0) || b.batches - a.batches || b.lines - a.lines || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) || String(a.id ?? a.key).localeCompare(String(b.id ?? b.key)));
  return { complete: cv.complete, ambiguous: res.state.ambiguous, lines: lines.length, materials: mats.size, batches: batches.size, dueBatches: dueKnown ? [...batches.values()].filter(Boolean).length : null, dueKnown, top: ranked[0] || null, ranked, rm: lines.filter((r) => r.kind !== "PM").length, pm: lines.filter((r) => r.kind === "PM").length };
}

// ---- production position and activity -------------------------------------------------------------------------------------------------
// Two logically distinct groups: the CURRENT position (batches as the pipeline reads now; past due is a subset of in process) and the ACTIVITY recorded
// during the selected day, week or month (bulk received, packages filled and transferred). Nothing in one group is a share of the other.
export function productionView(doc) {
  const k = doc.kind, ps = prodSummary(doc, "production_summary"), pv = pipelineVm(doc), ds = dueShortage(doc);
  const known = !!(pv.rows?.length && pv.complete);
  const inProcess = known ? (pv.counts.find((c) => c.state === "WIP")?.n || 0) : null;
  return {
    known, inProcess, pastDue: known ? pv.pastDue.length : null, pastDueList: known ? pv.pastDue : [], shortage: known && pv.pastDue.length ? ds : null, shortageKnown: known && !!(constraintsVm(doc).rows?.length),
    activity: ps ? { receipts: ps.receipts, filled: ps.filling?.packs ?? null, transferred: ps.transfer?.packs ?? null } : null, noun: { daily: "the day", weekly: "the week", monthly: "the month" }[k],
  };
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
  return { asOf: d.as_of || null, reportDate: d.report_date || null, scope: obj(d.scope), categories: arr(d.by_category), sub: arr(d.by_subcategory), statuses: d.statuses ?? null, sourceDates: obj(d.source_dates), limitations: d.source_limitations ?? null, whole: d.whole_business_stock_evidence ?? null, top: d.top ?? null };
}

// ---- finished goods: seven mutually exclusive coverage statuses, and named-SKU evidence ---------------------------------------------------------
// get_mis_finished_goods_scope_analytics returns `statuses` as an ARRAY of { key, skus, stock_value }, every SKU in exactly one status. A response in any
// other shape yields no coverage at all (never a guessed zero).
export const FG_STATUSES = Object.freeze([
  ["NEGATIVE_STOCK", "Negative stock", "rust"], ["ZERO_STOCK", "Zero stock", "rust"], ["BELOW_1_MONTH", "Under 1 month of cover", "amber"], ["ONE_TO_THREE_MONTHS", "1 to 3 months of cover", "teal"],
  ["THREE_TO_SIX_MONTHS", "3 to 6 months of cover", "green"], ["ABOVE_6_MONTHS", "Over 6 months of cover", "blue"], ["COVER_UNAVAILABLE", "Cover not available", "grey"],
]);
export function fgCoverage(doc) {
  const f = dataOf(doc, "finished_goods") ? inventoryVm(doc, "finished_goods") : null;
  const list = f && Array.isArray(f.statuses) ? f.statuses.filter(obj) : null;
  if (!list) return null;
  const by = new Map(list.map((x) => [x.key, x]));
  const rows = FG_STATUSES.map(([key, label, tone]) => { const x = by.get(key); return { key, label, tone, skus: x ? num(x.skus) : null, value: x ? num(x.stock_value) : null }; });
  const extra = list.filter((x) => !FG_STATUSES.some(([k]) => k === x.key)).map((x) => ({ key: x.key, label: humanise(String(x.key || "")), tone: "grey", skus: num(x.skus), value: num(x.stock_value) }));
  const all = [...rows, ...extra];
  const get = (k) => all.find((r) => r.key === k)?.skus ?? null;
  const known = all.every((r) => r.skus !== null);
  const sum = known ? all.reduce((a, r) => a + r.skus, 0) : null;
  const valueKnown = all.every((r) => r.skus === 0 || r.value !== null);
  return { rows: all, complete: known && by.size >= FG_STATUSES.length, zero: get("ZERO_STOCK"), negative: get("NEGATIVE_STOCK"), below1: get("BELOW_1_MONTH"), unavailable: get("COVER_UNAVAILABLE"), sum, valueSum: known && valueKnown ? all.reduce((a, r) => a + Math.round((r.value || 0) * 100), 0) / 100 : null };
}
// Named SKU evidence comes only from the governed FG alert rows already in the document (zero_demand_stock: positive forecast and explicitly recorded zero
// stock; low_demand_cover: positive stock under one month of forecast), via their server-listed affected entities, which are SKU-and-godown positions.
// The deployed alert catalogue returns counts and no entities for these rules, so `critical` stays null until the server lists them (see the server
// dependency in PERIODIC_REPORTING_ON_DEMAND.md). When entities are listed, a stock-out with demonstrated demand outranks everything else, and the item is
// called "most critical" only when the server itself ranked it (a numeric rank); otherwise it is one listed example, chosen deterministically.
const pick1 = (o, keys) => { for (const k of keys) if (o[k] !== undefined && o[k] !== null && o[k] !== "") return o[k]; return null; };
const fgAlertRow = (doc, rule) => { const d = dataOf(doc, "alerts"); return arr(d?.rows).find((r) => new RegExp(`(^|[._])${rule}$`).test(String(r.key || ""))) || null; };
function fgEntity(e, rule) {
  const o = obj(e) ? e : {};
  const name = pick1(o, ["sku_name", "name", "label", "item", "product_name", "entity_name"]);
  return { name: name === null ? null : String(name), rule, stock: num(pick1(o, ["stock_packs", "stock", "stock_qty", "available"])), demand: num(pick1(o, ["monthly_packs", "monthly_forecast", "forecast", "demand"])), cover: num(pick1(o, ["months_of_cover", "cover_months", "mos"])), location: pick1(o, ["godown_name", "godown", "godown_code", "location"]), rank: num(pick1(o, ["rank", "criticality_rank"])), id: pick1(o, ["sku_id", "entity_id", "id"]) };
}
export function fgCritical(doc) {
  const zr = fgAlertRow(doc, "zero_demand_stock"), lr = fgAlertRow(doc, "low_demand_cover");
  const head = (r) => (r ? { findings: num(r.findings), denominator: num(r.denominator), evidenceDate: r.evidence_date || null, state: r.state || null } : null);
  const ents = [...arr(zr?.affected_entities).map((e) => fgEntity(e, "zero_demand_stock")), ...arr(lr?.affected_entities).map((e) => fgEntity(e, "low_demand_cover"))].filter((e) => e.name);
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const order = (a, b) => (a.rule === b.rule ? 0 : a.rule === "zero_demand_stock" ? -1 : 1) || ((a.rank ?? Infinity) - (b.rank ?? Infinity) || 0) || ((b.demand ?? -Infinity) - (a.demand ?? -Infinity) || 0) || cmp(a.name, b.name) || cmp(String(a.id ?? ""), String(b.id ?? ""));
  ents.sort(order);
  const top = ents[0] || null;
  return { zeroDemand: head(zr), lowCover: head(lr), entities: ents, critical: top, ranked: !!(top && top.rank !== null && ents.filter((e) => e.rule === top.rule).every((e) => e.rank !== null) && fgCoverage(doc)?.complete && head(top.rule === "zero_demand_stock" ? zr : lr)?.findings !== null), assessed: !!(zr || lr) };
}

// ---- source dates ----------------------------------------------------------------------------------------------------------------------
// Dates come from the source evidence the server returned, never from the day the report was generated. Where inventory sources carry different dates no
// common cut-off is invented: each source keeps its own date.
const ymd = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const SOURCE_KIND = { rm: "Raw materials", plm: "Packing materials", consumable: "Consumables", fuel: "Fuel", RM: "Raw materials", PM: "Packing materials", IND: "Indirect materials" };
export function sourceDates(doc) {
  const fg = dataOf(doc, "finished_goods") ? inventoryVm(doc, "finished_goods") : null, mat = dataOf(doc, "materials") ? inventoryVm(doc, "materials") : null, fin = dataOf(doc, "finance") ? financeVm(doc) : null;
  const pipe = sec(doc, "pipeline"), cons = dataOf(doc, "material_shortages") ? constraintsVm(doc) : null;
  const per = Object.entries(mat?.sourceDates || {}).map(([k, v]) => ({ key: k, label: SOURCE_KIND[k] || humanise(k), date: ymd(v) })).filter((x) => x.date);
  const distinct = new Set(per.map((x) => x.date));
  return {
    finance: ymd(fin?.asOf),
    fg: { asOf: ymd(fg?.asOf), read: ymd(fg?.reportDate) },
    materials: { asOf: ymd(mat?.asOf), read: ymd(mat?.reportDate), per, differ: distinct.size > 1 },
    pipeline: { read: ymd(pipe?.retrieved_at) },
    shortages: { oldest: ymd(cons?.oldest), newest: ymd(cons?.newest) },
  };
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

// ---- management markers ----------------------------------------------------------------------------------------------------------------
// One restrained marker per lens, driven only by evidence the document actually carries. Missing, withheld or partial evidence is "unknown" (grey, "not
// assessed"), never a positive condition. tone: up | down | level | ok | watch | urgent | dated | unknown.
const wordsCmp = (a, b) => (a === null || a === undefined || b === null || b === undefined ? null : Number(a) > Number(b) ? "up" : Number(a) < Number(b) ? "down" : "level");
export function managementMarkers(doc) {
  const k = doc.kind, out = {};
  // Sales: direction against the previous period and the same period last year (a comparison of two returned amounts, not a new figure).
  const t = dataOf(doc, "sales") ? salesTriple(doc, "sales") : null;
  const prevW = { daily: "previous day", weekly: "previous week", monthly: "previous month" }[k], yearW = "last year";
  const dp = wordsCmp(t?.current?.amount, t?.previous?.amount), dy = wordsCmp(t?.current?.amount, t?.prior?.amount);
  const W = { up: "above", down: "below", level: "level with" };
  const phrase = (d, w) => (d ? `${W[d]} ${w}` : null);
  const parts = [phrase(dp, prevW), phrase(dy, yearW)].filter(Boolean).join(" · ");
  out.sales = dp || dy ? { tone: dp || dy, text: parts.charAt(0).toUpperCase() + parts.slice(1) } : { tone: "unknown", text: "No comparison available" };
  // Production: overdue position of the batches in process.
  const pvw = productionView(doc);
  out.production = !pvw.known ? { tone: "unknown", text: "Overdue position not assessed", short: "Not assessed" } : pvw.pastDue > 0 ? { tone: "urgent", text: `${pvw.pastDue} past due`, short: "Overdue batches" } : { tone: "ok", text: "None past due", short: "None past due" };
  // Finished goods: stock-outs with demonstrated demand are the most urgent; zero or low cover without demand evidence is a watch item.
  const cov = fgCoverage(doc), crit = fgCritical(doc);
  const zd = crit.zeroDemand?.findings;
  // Absence is asserted only from complete evidence: partial evidence can name what it observed but never proves that nothing else is wrong.
  const obs = cov ? [cov.zero > 0 ? `${cov.zero} with no stock` : null, cov.below1 > 0 ? `${cov.below1} under 1 month` : null].filter(Boolean).join(", ") : "";
  out.fg = !cov ? { tone: "unknown", text: "Stock cover not assessed", short: "Not assessed" }
    : zd > 0 ? { tone: "urgent", text: `${zd} stock-out${zd === 1 ? "" : "s"} with demand`, short: "Stock-outs with demand" }
    : cov.zero > 0 || cov.below1 > 0 || cov.negative > 0 ? { tone: "watch", text: obs || "Negative stock recorded", short: "Low or zero stock" }
    : !cov.complete || cov.unavailable > 0 ? { tone: "unknown", text: cov.complete ? `Cover not available for ${cov.unavailable} SKU${cov.unavailable === 1 ? "" : "s"}` : "Stock cover not fully assessed", short: "Not fully assessed" }
    : { tone: "ok", text: "No stock-outs or low cover", short: "No stock-outs or low cover" };
  // Materials: physical shortage lines; urgent when a batch already past due is held up.
  const sh = shortageInsight(doc), part = sh && !sh.complete ? " (partial evidence)" : "";
  out.materials = !sh ? { tone: "unknown", text: "Shortages not assessed", short: "Not assessed" }
    : sh.lines === 0 ? (sh.complete ? { tone: "ok", text: "No physical shortage lines", short: "No shortage lines" } : { tone: "unknown", text: "Shortage evidence incomplete", short: "Evidence incomplete" })
    : sh.dueBatches > 0 ? { tone: "urgent", text: `${sh.lines} shortage line${sh.lines === 1 ? "" : "s"}, ${sh.dueBatches} past-due batch${sh.dueBatches === 1 ? "" : "es"} held up${part}`, short: "Past-due batches held up" }
    : { tone: "watch", text: `${sh.lines} physical shortage line${sh.lines === 1 ? "" : "s"}${part}`, short: sh.complete ? "Shortages observed" : "Shortages observed (partial)" };
  // Finance: the position date of the authorised source. Before the report date it is flagged, because the figures then lag the period.
  const fd = sourceDates(doc).finance;
  out.finance = fd ? { tone: fd < doc.to ? "watch" : "dated", text: fd < doc.to ? "Position date precedes the report date" : "Position date current", short: fd < doc.to ? "Position date earlier" : "Position date current" } : { tone: "unknown", text: "Position date not available", short: "Date not available" };
  return out;
}
