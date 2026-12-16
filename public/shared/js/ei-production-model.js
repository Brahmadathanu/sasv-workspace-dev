// Executive Intelligence R8: Production Performance and Management Alerts. Pure, DOM-free presentation model.
// Canonical source: ei_production_performance (five modes) and ei_management_alerts(). Nothing here calls a server, derives a rupee
// figure or invents a percentage. A missing observation is "unavailable", never zero. Contract: PRODUCTION_ALERTS_R8_SERVER_HANDOVER.md.
import { buildContextCsv, hasValue } from "./executive-intelligence-model.js?ei-r8=24";

export const PP_RPC = "ei_production_performance";
export const PP_LOOKUP_RPC = "ei_production_product_lookup";
export const PP_PAGE_SIZE = 50;
export const PP_EXPORT_CAP = 20000;

export const PP_MODES = Object.freeze([
  { id: "summary", label: "Summary", group: "Analyse", purpose: "Receipts, filling, transfers and approved plan status for the period" },
  { id: "manufacturing", label: "Manufacturing", group: "Analyse", purpose: "Batches with corrected size, standard yield and recorded output" },
  { id: "filling-packing", label: "Filling & Packing", group: "Analyse", purpose: "Filling and finished-goods transfer records by SKU" },
  { id: "pipeline", label: "Pipeline", group: "Analyse", purpose: "Where each batch stands now, independent of the period" },
  { id: "exceptions", label: "Exceptions", group: "Review", purpose: "Records whose evidence needs review" },
]);
export const PP_DEFAULT_MODE = "summary";
const MODE_IDS = PP_MODES.map((m) => m.id);
export const ppModeOf = (id) => PP_MODES.find((m) => m.id === id) || PP_MODES[0];

// ---- route: #production[/mode][?product=<id>] ------------------------------------------------------------------------------------------
export function ppRoute(hash) {
  const [path, query = ""] = String(hash || "").replace(/^#/, "").trim().toLowerCase().split("?");
  const parts = path.split("/").filter(Boolean);
  if (parts[0] !== "production") return null;
  const mode = MODE_IDS.includes(parts[1]) ? parts[1] : null;
  const product = /^\d{1,12}$/.test(new URLSearchParams(query).get("product") || "") ? new URLSearchParams(query).get("product") : "";
  return { mode, product };
}
export const ppHash = (mode) => `#production/${MODE_IDS.includes(mode) ? mode : PP_DEFAULT_MODE}`;

// ---- period ----------------------------------------------------------------------------------------------------------------------------
const pad = (n) => String(n).padStart(2, "0");
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
export const isIsoDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) && !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime());
export const PP_PERIODS = Object.freeze([
  { value: "month", label: "This month" }, { value: "last-month", label: "Last month" }, { value: "last-90", label: "Last 90 days" }, { value: "custom", label: "Custom" },
]);
// `today` is the IST calendar date (YYYY-MM-DD). The server rejects a cutoff after today and a start after the cutoff.
export function ppPeriodRange(period, today) {
  const [y, m] = today.split("-").map(Number);
  if (period === "last-month") { const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1; return { from: iso(py, pm, 1), to: iso(py, pm, new Date(Date.UTC(py, pm, 0)).getUTCDate()) }; }
  if (period === "last-90") { const d = new Date(`${today}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 89); return { from: d.toISOString().slice(0, 10), to: today }; }
  return { from: iso(y, m, 1), to: today };
}
export function ppScopeError({ from, to, today }) {
  if (!isIsoDate(from) || !isIsoDate(to)) return "Choose a valid start and end date.";
  if (from > to) return "The start date is after the end date.";
  if (to > today) return "The end date cannot be after today.";
  return "";
}
// ---- product scope: name search, classification filters, internal product navigation ---------------------------------------------------
// Canonical server contract (ei_production_performance p_search / p_filters, ei_production_product_lookup): the filters are classification
// ids, an omitted key means All and numeric 0 means Unclassified at that level. Nothing is filtered on the client.
export const PP_LEVELS = Object.freeze([
  { key: "category_id", nameKey: "category_name", label: "Category", all: "All categories", parent: null },
  { key: "sub_category_id", nameKey: "sub_category_name", label: "Sub-category", all: "All sub-categories", parent: "category_id" },
  { key: "group_id", nameKey: "group_name", label: "Group", all: "All groups", parent: "sub_category_id" },
  { key: "sub_group_id", nameKey: "sub_group_name", label: "Sub-group", all: "All sub-groups", parent: "group_id" },
]);
export const PP_SEARCH_MAX = 200;
export const PP_SEARCH_DEBOUNCE = 300;
export const ppNoFilters = () => Object.fromEntries(PP_LEVELS.map((l) => [l.key, ""]));
export const ppSearchText = (v) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, PP_SEARCH_MAX);
const idText = (v) => (v === null || v === undefined || v === "" ? "" : String(Math.trunc(Number(v))));
// Applied classification filters as the server expects them: numbers, only the levels that are set ("0" stays 0 = Unclassified).
export function ppFilterArgs(filters) {
  const out = {};
  for (const l of PP_LEVELS) { const v = filters ? idText(filters[l.key]) : ""; if (v !== "" && /^\d+$/.test(v)) out[l.key] = Number(v); }
  return out;
}
export const ppFilterCount = (filters) => Object.keys(ppFilterArgs(filters)).length;
export const ppIsScoped = (s) => !!(s && (s.product || ppSearchText(s.search) || ppFilterCount(s.filters)));
// The server key for a scope. Pipeline is a current position: it ignores the period entirely.
export function ppScopeKey(mode, s) {
  const scope = `${s.product || ""}|${ppSearchText(s.search).toLowerCase()}|${JSON.stringify(ppFilterArgs(s.filters))}`;
  return mode === "pipeline" ? `pipeline|${scope}` : `${s.from}|${s.to}|${scope}`;
}
export function ppArgs(mode, s, { offset = 0, limit = PP_PAGE_SIZE, exportAll = false } = {}) {
  const a = { p_mode: mode, p_limit: limit, p_offset: exportAll ? 0 : offset, p_export: !!exportAll };
  if (mode !== "pipeline") { a.p_from = s.from; a.p_to = s.to; }
  if (s.product) a.p_product_id = Number(s.product);
  const q = ppSearchText(s.search); if (q) a.p_search = q;
  const f = ppFilterArgs(s.filters); if (Object.keys(f).length) a.p_filters = f;
  return a;
}
export const ppLookupArgs = () => ({ p_limit: 1 }); // only the classification hierarchy is read; product search itself is server-side on the main RPC

// Distinct canonical classification paths (a null id is an unclassified level). Rows are kept in server order.
export function ppHierarchy(rows) {
  const seen = new Set(), out = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || typeof r !== "object") continue;
    const p = Object.fromEntries(PP_LEVELS.flatMap((l) => [[l.key, idText(r[l.key]) === "" ? "0" : idText(r[l.key])], [l.nameKey, r[l.nameKey] ?? null]]));
    const k = PP_LEVELS.map((l) => p[l.key]).join("/");
    if (!seen.has(k)) { seen.add(k); out.push(p); }
  }
  return out;
}
// Options of one level, limited by every chosen ancestor; unclassified ("0") is a real, labelled choice listed last.
export function ppLevelOptions(hier, sel, key) {
  const at = PP_LEVELS.findIndex((l) => l.key === key);
  const ancestors = PP_LEVELS.slice(0, at).filter((l) => sel && idText(sel[l.key]) !== "");
  const seen = new Map();
  for (const p of Array.isArray(hier) ? hier : []) {
    if (!ancestors.every((l) => p[l.key] === idText(sel[l.key]))) continue;
    if (!seen.has(p[key])) seen.set(p[key], p[PP_LEVELS[at].nameKey]);
  }
  return [...seen].map(([id, name]) => ({ id, name: id === "0" ? "Unclassified" : name || `Unnamed ${PP_LEVELS[at].label.toLowerCase()}` }))
    .sort((a, b) => (a.id === "0") - (b.id === "0") || a.name.localeCompare(b.name, "en", { sensitivity: "base" }) || Number(a.id) - Number(b.id));
}
// Choosing a level keeps every compatible selection and clears only the lower levels the new choice no longer contains.
export function ppCascade(hier, sel, key, value) {
  const next = { ...ppNoFilters(), ...sel, [key]: idText(value) };
  const cleared = [];
  PP_LEVELS.slice(PP_LEVELS.findIndex((l) => l.key === key) + 1).forEach((l) => {
    if (next[l.key] === "") return;
    if (!ppLevelOptions(hier, next, l.key).some((o) => o.id === next[l.key])) { next[l.key] = ""; cleared.push(l.label); }
  });
  return { sel: next, cleared };
}
export const ppLevelName = (hier, sel, key) => (ppLevelOptions(hier, { ...ppNoFilters(), ...Object.fromEntries(PP_LEVELS.slice(0, PP_LEVELS.findIndex((l) => l.key === key)).map((l) => [l.key, sel[l.key]])) }, key).find((o) => o.id === idText(sel[key])) || {}).name || "";
// Product and SKU display: the canonical names. Only a genuinely missing name is shown as unresolved, with its id so it can be traced.
export const productLabel = (id, name) => (name ? name : idText(id) !== "" ? `Unresolved product (ID ${idText(id)})` : "Product not reported");
export const packText = (size, uom) => (size === null || size === undefined || size === "" ? "" : `${Number(size)} ${uom || ""}`.trim());
export const skuLabel = (id, name, size, uom) => (name ? name : idText(id) !== "" ? `Unresolved SKU (ID ${idText(id)})${packText(size, uom) ? ` · ${packText(size, uom)}` : ""}` : "No SKU");
export const BOOK_SCOPE_REASONS = Object.freeze({ ALL_PRODUCT_BOOK_SNAPSHOT_NOT_ATTRIBUTABLE: "The Tally book snapshot covers all products and cannot be split by product, search or classification." });

// ---- labels (dynamic: an unknown server value is shown humanised, never dropped or mapped onto a known one) ----------------------------
export const humanise = (v) => String(v ?? "").replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());
// Reconciliation and coverage statuses. The server drives them: new statuses appear without a client change.
const RECON = {
  RECONCILED: { label: "Reconciled", tone: "ok" },
  PARTIAL: { label: "Partially reconciled", tone: "caution", qualifier: "covered subtotal" },
  UNAVAILABLE: { label: "Reconciliation pending", tone: "muted", pending: true },
  NOT_APPLICABLE: { label: "Not applicable", tone: "muted" },
  OBSERVED_LINES_VALUED: { label: "Every observed line valued", tone: "ok" },
  NOT_CHECKED_BY_BOOK_TOTAL: { label: "Not checked against the book total", tone: "muted" },
};
export function reconStatus(status) {
  const s = String(status || "").toUpperCase();
  if (!s) return { key: "", label: "Not reported", tone: "muted", known: false };
  return RECON[s] ? { key: s, known: true, ...RECON[s] } : { key: s, label: humanise(s), tone: "caution", known: false };
}
export const ISSUE_CODE_LABELS = Object.freeze({
  NET_ISSUE_RECONCILIATION_UNVERIFIED: "Returns and reversals are not yet reconciled against issues",
  ISSUE_ALLOCATION_UNVERIFIED: "Allocation of the issue to this batch is not verified",
  ISSUE_IDENTITY_UNVERIFIED: "Batch or product identity of the issue is not verified",
  ISSUE_UOM_OR_ITEM_UNVERIFIED: "Item or unit of the issue is not verified",
  APPROVED_RATE_UNAVAILABLE: "No single approved rate for the item",
  NO_OBSERVED_ISSUE_EVIDENCE: "No issue records observed for this batch",
});
export const issueCodeLabel = (c) => ISSUE_CODE_LABELS[c] || humanise(c);
export const EVIDENCE_LABELS = Object.freeze({
  RECORDED: "Recorded", REVERSED: "Reversed", MISSING_DATE: "Date missing", REVIEW_LINEAGE: "Receipt lineage to review", AMBIGUOUS_BMR: "More than one batch record matches",
  MISSING_BMR: "No batch record matches", UOM_MISMATCH: "Unit differs from the batch record", MISSING_SKU_LINE: "No SKU line recorded", MISSING_SKU: "SKU not found",
  MISSING_CLASSIFICATION: "Event type not classified", INVALID_COUNT: "Pack count missing or not positive", MISSING_SKU_EVENT: "Breakdown text without a packaging event",
  REVIEW_SKU_CORRECTION: "Corrected pack count to review",
});
export const evidenceLabel = (s) => EVIDENCE_LABELS[s] || humanise(s);
export const MEASURE_LABELS = Object.freeze({ FILLING: "Filling", FG_TRANSFER: "FG transfer", OTHER: "Other operation", UNCLASSIFIED: "Unclassified" });
export const measureLabel = (m) => MEASURE_LABELS[m] || humanise(m);
export const PP_COVERAGE_LABELS = Object.freeze({ BULK_RECEIPT_OBSERVED: "Bulk receipt observed", BULK_RECEIPT_UNVERIFIED: "Bulk receipt not verified" });
export const PIPELINE_STATE_LABELS = Object.freeze({
  NOT_INITIATED: "Not initiated", WIP: "Work in process", WORK_IN_PROCESS: "Work in process", FG_BULK: "FG bulk", BULK: "FG bulk", BOTTLED: "Bottled stock", MIXED: "Mixed stages", TRANSFERRED: "Transferred only", TRANSFERRED_ONLY: "Transferred only",
});
export const pipelineStateLabel = (s) => PIPELINE_STATE_LABELS[String(s || "").toUpperCase()] || humanise(s) || "Not reported";
export const PLAN_STATUS_LABELS = Object.freeze({ APPLIED: "Applied", DRAFT: "Draft", RETROSPECTIVELY_APPLIED: "Applied retrospectively", UNVERIFIED_AS_OF: "Status at the end date not verified" });
export const planStatusLabel = (s) => PLAN_STATUS_LABELS[String(s || "").toUpperCase()] || humanise(s) || "Not reported";

// ---- measurements ---------------------------------------------------------------------------------------------------------------------
// A qualified gross-issue / packed-stock / reference object: { status, value, observed_count, qualified_count, issue_codes }.
// Missing evidence is "unavailable"; a covered subtotal is "partial" and carries its coverage. Zero is only ever a supplied zero.
export function qualifiedMeasure(m) {
  if (!m || typeof m !== "object") return { state: "unavailable", amount: null, observed: null, qualified: null, codes: [], status: reconStatus("") };
  const st = reconStatus(m.status);
  const amount = hasValue(m.value) ? Number(m.value) : null;
  const observed = hasValue(m.observed_count) ? Number(m.observed_count) : null;
  const qualified = hasValue(m.qualified_count) ? Number(m.qualified_count) : null;
  const codes = Array.isArray(m.issue_codes) ? m.issue_codes.map(String) : [];
  const covered = amount !== null && qualified !== null && observed !== null && qualified < observed;
  const state = amount === null ? "unavailable" : st.key === "PARTIAL" || covered ? "partial" : "value";
  return { state, amount, observed, qualified, codes, status: st, latest: m.latest_voucher_date || null };
}
// "12 of 20 lines valued" for a covered subtotal.
export const coverageText = (q, noun = "lines") => (q.observed === null ? "" : q.qualified === null ? `${q.observed} ${noun} observed` : `${q.qualified} of ${q.observed} ${noun} valued`);

export function costReference(ref) {
  if (!ref || typeof ref !== "object" || !ref.run_id) return { available: false };
  return { available: true, runId: ref.run_id, periodStart: ref.period_start || null, valuationDate: ref.valuation_date || null, approvedAt: ref.approved_at || null };
}

// ---- Summary -------------------------------------------------------------------------------------------------------------------------
export function summaryModel(d) {
  if (!d || typeof d !== "object") return null;
  const tally = d.tally_transfer && typeof d.tally_transfer === "object" ? d.tally_transfer : null;
  const refValue = hasValue(d.receipt_reference_value) ? Number(d.receipt_reference_value) : null;
  return {
    asOf: d.as_of_date || null, from: d.period_from || null, cost: costReference(d.cost_reference),
    // Quantities stay in their own unit: Kg, L and Nos are never added together.
    receipts: (Array.isArray(d.receipt_quantities) ? d.receipt_quantities : []).map((r) => ({ uom: r.uom || "", qty: hasValue(r.recorded_qty) ? Number(r.recorded_qty) : null, count: hasValue(r.receipt_count) ? Number(r.receipt_count) : null, batches: hasValue(r.identified_batch_count) ? Number(r.identified_batch_count) : null })),
    identifiedBatches: hasValue(d.identified_batch_count) ? Number(d.identified_batch_count) : null,
    filling: skuOperation(d.sku_operations, "FILLING"), transfer: skuOperation(d.sku_operations, "FG_TRANSFER"),
    plans: (Array.isArray(d.plans) ? d.plans : []).map((p) => ({ id: p.id, month: p.plan_month || null, from: p.window_from || null, to: p.window_to || null, current: p.current_status || "", asOf: p.status_as_of || "", observedAt: p.status_observed_at || null })),
    reference: { amount: refValue, valued: hasValue(d.receipt_reference_valued_count) ? Number(d.receipt_reference_valued_count) : null, observed: hasValue(d.receipt_reference_observed_count) ? Number(d.receipt_reference_observed_count) : null, status: reconStatus(d.receipt_reference_status), basis: d.receipt_reference_basis || "" },
    tally: tally ? { scopeReason: tally.scope_reason || "", snapshot: tally.snapshot || null, amount: hasValue(tally.book_amount) ? Number(tally.book_amount) : null, lines: hasValue(tally.line_count) ? Number(tally.line_count) : null, amountLines: hasValue(tally.amount_line_count) ? Number(tally.amount_line_count) : null, status: reconStatus(tally.reconciliation_status) } : null,
    receiptGroups: hasValue(d.observed_receipt_groups) ? Number(d.observed_receipt_groups) : null, skuRows: hasValue(d.observed_sku_rows) ? Number(d.observed_sku_rows) : null,
    planAchievement: hasValue(d.plan_achievement_pct) ? Number(d.plan_achievement_pct) : null, // null until the server supplies a comparable frozen target; never computed here
  };
}
function skuOperation(list, measure) {
  const r = (Array.isArray(list) ? list : []).find((x) => x.measure === measure);
  return r ? { packs: hasValue(r.recorded_packs) ? Number(r.recorded_packs) : null, lines: hasValue(r.sku_line_count) ? Number(r.sku_line_count) : null } : null;
}

// ---- Manufacturing: one display batch per BMR ---------------------------------------------------------------------------------------
// Cumulative output, corrected batch size, standard yield and yield efficiency are BATCH measures repeated on every receipt row of the batch.
// They are read once per batch and never summed across receipt rows. Only the per-receipt recorded quantity is added (in its own unit).
export function groupBatches(rows) {
  const map = new Map();
  for (const r of Array.isArray(rows) ? rows : []) {
    const key = r.bmr_id !== null && r.bmr_id !== undefined ? `bmr:${r.bmr_id}` : `row:${r.row_key}`;
    let b = map.get(key);
    if (!b) {
      b = {
        key, bmrId: r.bmr_id ?? null, productId: r.product_id ?? null, productName: r.product_name || "", batchNumber: r.batch_number || "", uom: r.bmr_uom || r.uom || "",
        correctedSize: num(r.corrected_batch_size), currentSize: num(r.current_corrected_batch_size), standardFinished: num(r.standard_finished_qty), lossPct: num(r.process_loss_pct),
        cumulative: num(r.cumulative_recorded_qty), yieldPct: num(r.actual_manufacturing_yield_pct), planned: num(r.planned_batch_size), plannedStandard: num(r.planned_standard_finished_qty),
        planStatus: r.plan_status || "", lifecycle: r.lifecycle_status || "", completion: r.completion_status || "", receipts: [], states: new Set(), refValue: null, refQualified: 0, refObserved: 0, recorded: null, consistent: true,
      };
      map.set(key, b);
    } else {
      // The batch fields must agree across receipt rows; a disagreement is surfaced, never averaged or summed.
      for (const [k, v] of [["correctedSize", num(r.corrected_batch_size)], ["cumulative", num(r.cumulative_recorded_qty)], ["yieldPct", num(r.actual_manufacturing_yield_pct)], ["standardFinished", num(r.standard_finished_qty)]]) {
        if (b[k] === null && v !== null) b[k] = v; else if (v !== null && b[k] !== v) b.consistent = false;
      }
    }
    b.states.add(r.evidence_state || "");
    const q = num(r.recorded_qty);
    if (q !== null) b.recorded = (b.recorded ?? 0) + q;
    b.refObserved += 1;
    const rv = num(r.receipt_reference_value);
    if (rv !== null) { b.refValue = (b.refValue ?? 0) + rv; b.refQualified += 1; }
    b.receipts.push({ rowKey: r.row_key, date: r.receipt_date || null, evidenceDate: r.evidence_date || null, qty: q, uom: r.uom || "", state: r.evidence_state || "", refValue: rv, sourceId: r.source_id ?? null });
  }
  return [...map.values()].map((b) => ({ ...b, states: [...b.states].filter(Boolean), receipts: b.receipts.sort((x, y) => String(x.date || x.evidenceDate || "").localeCompare(String(y.date || y.evidenceDate || ""))) }));
}
const num = (v) => (hasValue(v) ? Number(v) : null);
// The yield figure is the server's cumulative qualified-receipts yield; it can exceed 100% and is shown as returned, to one decimal.
export function yieldText(b) {
  if (b.yieldPct === null) return { text: "Unavailable", why: b.standardFinished === null ? "No applicable standard yield or corrected batch size" : "Cumulative output could not be qualified for every receipt" };
  return { text: `${Math.round(b.yieldPct * 10) / 10}%`, why: b.yieldPct > 100 ? "Above the standard finished yield" : "" };
}

// ---- Filling & Packing and Exceptions ----------------------------------------------------------------------------------------------------
export function skuRowModel(r) {
  return {
    key: r.row_key, date: r.operational_date || null, product: r.product_id ?? null, productName: r.product_name || "", sku: r.sku_id ?? null, skuName: r.sku_name || "", packSize: num(r.sku_pack_size), packUom: r.sku_pack_uom || "", batch: r.batch_number || "", packs: num(r.packs), measure: r.measure || "", event: r.event_type || "",
    state: r.evidence_state || "", coverage: r.manufacturing_coverage || "", eventId: r.event_id ?? null, workLog: r.work_log_id ?? null,
  };
}
export function exceptionModel(r) {
  const key = String(r.row_key || "");
  const kind = key.startsWith("receipt:") ? "receipt" : "sku";
  return kind === "receipt"
    ? { key, kind, date: r.receipt_date || r.evidence_date || null, product: r.product_id ?? null, productName: r.product_name || "", batch: r.batch_number || "", qty: num(r.recorded_qty ?? r.net_qty), uom: r.uom || "", state: r.evidence_state || "", bmr: r.bmr_id ?? null, coverage: "" }
    : { key, kind, date: r.operational_date || null, product: r.product_id ?? null, productName: r.product_name || "", sku: r.sku_id ?? null, skuName: r.sku_name || "", packSize: num(r.sku_pack_size), packUom: r.sku_pack_uom || "", batch: r.batch_number || "", qty: num(r.packs), uom: "packs", state: r.evidence_state || "", bmr: null, coverage: r.manufacturing_coverage || "", measure: r.measure || "" };
}
// Why an exception row is listed: the evidence state, or a filling record without verified bulk evidence.
export const exceptionReason = (e) => (e.coverage === "BULK_RECEIPT_UNVERIFIED" && (e.state === "RECORDED" || e.state === "REVERSED") ? PP_COVERAGE_LABELS.BULK_RECEIPT_UNVERIFIED : evidenceLabel(e.state));

// ---- Pipeline ------------------------------------------------------------------------------------------------------------------------
// One row per canonical product and batch (a mixed batch is ONE row), so counting rows never double-counts stock. Totals below are over the
// rows supplied and carry the loaded/total counts; bulk and bottled measures stay in their own units and valuations stay in their own kinds.
export function pipelineRow(r) {
  const bulk = num(r.fg_bulk_on_hand_base_qty), bottled = num(r.bottled_on_hand_base_qty);
  return {
    key: r.row_key, productId: r.product_id ?? null, product: r.product_name || "", batch: r.batch_number || "", bmrId: r.bmr_id ?? null, state: r.primary_state || "", sources: Array.isArray(r.state_sources) ? r.state_sources.map(String) : [],
    uom: r.base_uom_code || "", bulkQty: bulk, bottledUnits: num(r.bottled_on_hand_units), bottledQty: bottled, bulkValue: num(r.remaining_bulk_reference_value),
    packed: qualifiedMeasure(r.packed_stock_reference), rm: qualifiedMeasure(r.material_issue_reference?.RM), pm: qualifiedMeasure(r.material_issue_reference?.PM),
    issueCost: costReference(r.material_issue_reference?.cost_reference), size: num(r.corrected_batch_size), sizeUom: r.bmr_uom || "",
    wipStarted: r.wip_started_on || null, wipDue: r.wip_due_date || null, lastBulk: r.last_fg_bulk_updated || null, lastTransfer: r.last_transfer_date || null,
  };
}
export function pipelineTotals(rows, total) {
  const states = new Map(), bulkByUom = new Map(), bottledByUom = new Map();
  let bulkValue = null, bulkValued = 0, bulkObserved = 0, packedValue = null, packedValued = 0, packedObserved = 0;
  for (const r of rows) {
    states.set(r.state, (states.get(r.state) || 0) + 1);
    if (r.bulkQty !== null) { bulkByUom.set(r.uom, (bulkByUom.get(r.uom) || 0) + r.bulkQty); }
    if (r.bottledQty !== null) { bottledByUom.set(r.uom, (bottledByUom.get(r.uom) || 0) + r.bottledQty); }
    if (r.bulkQty !== null && r.bulkQty > 0) { bulkObserved += 1; if (r.bulkValue !== null) { bulkValue = (bulkValue ?? 0) + r.bulkValue; bulkValued += 1; } }
    if (r.packed.observed) { packedObserved += r.packed.observed; packedValued += r.packed.qualified || 0; if (r.packed.amount !== null) packedValue = (packedValue ?? 0) + r.packed.amount; }
  }
  const sum = (m) => [...m].filter(([, v]) => v !== 0).map(([uom, qty]) => ({ uom, qty }));
  return {
    loaded: rows.length, total: hasValue(total) ? Number(total) : null, complete: hasValue(total) && rows.length >= Number(total),
    states: [...states].map(([state, count]) => ({ state, count })).sort((a, b) => b.count - a.count),
    bulk: sum(bulkByUom), bottled: sum(bottledByUom),
    bulkValue: { amount: bulkValue, valued: bulkValued, observed: bulkObserved }, packedValue: { amount: packedValue, valued: packedValued, observed: packedObserved },
  };
}

// ---- Export -------------------------------------------------------------------------------------------------------------------------
// Complete only when the server says ALL_FILTERED and every row of the filtered set came back. LIMIT_EXCEEDED carries no rows.
export function exportState(d) {
  if (!d || typeof d !== "object") return { ok: false, reason: "The server returned no export." };
  if (d.export_scope === "LIMIT_EXCEEDED") return { ok: false, reason: `The filtered set has more than ${PP_EXPORT_CAP.toLocaleString("en-IN")} rows. Narrow the period or product and export again.` };
  const rows = Array.isArray(d.rows) ? d.rows : [];
  if (d.export_scope !== "ALL_FILTERED" || rows.length !== Number(d.total_rows)) return { ok: false, reason: "The export did not return the complete filtered set, so no file was produced." };
  return { ok: true, rows };
}
const dash = (v) => (v === null || v === undefined ? "" : v);
const fx = (v) => (hasValue(v) ? Number(v) : "");
const issueCols = (kind, get) => [
  { label: `${kind} issue value (INR)`, get: (r) => fx(get(r).value) }, { label: `${kind} issue status`, get: (r) => reconStatus(get(r).status).label },
  { label: `${kind} lines valued`, get: (r) => dash(get(r).qualified_count) }, { label: `${kind} lines observed`, get: (r) => dash(get(r).observed_count) },
];
const nz = (o) => o || {};
const prodCols = () => [
  { label: "Product", get: (r) => r.product_name ?? "" }, { label: "Product id", get: (r) => dash(r.product_id) }, { label: "Category", get: (r) => r.category_name ?? "" },
  { label: "Sub-category", get: (r) => r.sub_category_name ?? "" }, { label: "Group", get: (r) => r.group_name ?? "" }, { label: "Sub-group", get: (r) => r.sub_group_name ?? "" },
];
const skuCols = () => [{ label: "SKU", get: (r) => r.sku_name ?? "" }, { label: "Pack size", get: (r) => fx(r.sku_pack_size) }, { label: "Pack unit", get: (r) => r.sku_pack_uom ?? "" }, { label: "SKU id", get: (r) => dash(r.sku_id) }];
export const PP_EXPORT_COLUMNS = Object.freeze({
  manufacturing: [
    { label: "Receipt row", get: (r) => r.row_key }, ...prodCols(), { label: "Batch", get: (r) => r.batch_number ?? "" }, { label: "BMR id", get: (r) => dash(r.bmr_id) },
    { label: "Receipt date", get: (r) => dash(r.receipt_date) }, { label: "Evidence date", get: (r) => dash(r.evidence_date) }, { label: "Recorded quantity", get: (r) => fx(r.recorded_qty) }, { label: "Unit", get: (r) => r.uom ?? "" },
    { label: "Evidence", get: (r) => evidenceLabel(r.evidence_state) }, { label: "Receipt reference value (INR)", get: (r) => fx(r.receipt_reference_value) },
    { label: "Corrected batch size", get: (r) => fx(r.corrected_batch_size) }, { label: "Batch unit", get: (r) => r.bmr_uom ?? "" }, { label: "Process loss %", get: (r) => fx(r.process_loss_pct) },
    { label: "Standard finished yield", get: (r) => fx(r.standard_finished_qty) }, { label: "Cumulative recorded output (batch)", get: (r) => fx(r.cumulative_recorded_qty) },
    { label: "Yield efficiency %", get: (r) => fx(r.actual_manufacturing_yield_pct) }, { label: "Plan status", get: (r) => (r.plan_status ? planStatusLabel(r.plan_status) : "") }, { label: "Completion", get: (r) => (r.completion_status === "NOT_CERTIFIED" ? "Not certified" : humanise(r.completion_status)) },
  ],
  "filling-packing": [
    { label: "Row", get: (r) => r.row_key }, { label: "Date", get: (r) => dash(r.operational_date) }, ...prodCols(), ...skuCols(),
    { label: "Batch", get: (r) => r.batch_number ?? "" }, { label: "Measure", get: (r) => measureLabel(r.measure) }, { label: "Event type", get: (r) => r.event_type ?? "" }, { label: "Packs", get: (r) => fx(r.packs) },
    { label: "Evidence", get: (r) => evidenceLabel(r.evidence_state) }, { label: "Bulk evidence", get: (r) => (r.manufacturing_coverage ? PP_COVERAGE_LABELS[r.manufacturing_coverage] || humanise(r.manufacturing_coverage) : "") },
  ],
  pipeline: [
    ...prodCols(), { label: "Batch", get: (r) => r.batch_number ?? "" }, { label: "BMR id", get: (r) => dash(r.bmr_id) },
    { label: "Stage", get: (r) => pipelineStateLabel(r.primary_state) }, { label: "Stage sources", get: (r) => (Array.isArray(r.state_sources) ? r.state_sources.map(pipelineStateLabel).join("; ") : "") }, { label: "Unit", get: (r) => r.base_uom_code ?? "" },
    { label: "FG bulk on hand", get: (r) => fx(r.fg_bulk_on_hand_base_qty) }, { label: "Bottled on hand (units)", get: (r) => fx(r.bottled_on_hand_units) }, { label: "Bottled on hand (base quantity)", get: (r) => fx(r.bottled_on_hand_base_qty) },
    { label: "Bulk reference value (INR)", get: (r) => fx(r.remaining_bulk_reference_value) },
    { label: "Packed stock reference (INR)", get: (r) => fx(nz(r.packed_stock_reference).value) }, { label: "Packed stock status", get: (r) => reconStatus(nz(r.packed_stock_reference).status).label },
    { label: "Packed lines valued", get: (r) => dash(nz(r.packed_stock_reference).qualified_count) }, { label: "Packed lines observed", get: (r) => dash(nz(r.packed_stock_reference).observed_count) },
    ...issueCols("RM", (r) => nz(nz(r.material_issue_reference).RM)), ...issueCols("PM", (r) => nz(nz(r.material_issue_reference).PM)),
    { label: "Corrected batch size", get: (r) => fx(r.corrected_batch_size) }, { label: "Batch unit", get: (r) => r.bmr_uom ?? "" },
    { label: "WIP started", get: (r) => dash(r.wip_started_on) }, { label: "WIP due", get: (r) => dash(r.wip_due_date) }, { label: "Last bulk update", get: (r) => dash(r.last_fg_bulk_updated) }, { label: "Last transfer", get: (r) => dash(r.last_transfer_date) },
  ],
  exceptions: [
    { label: "Row", get: (r) => r.row_key }, { label: "Date", get: (r) => dash(r.receipt_date ?? r.evidence_date ?? r.operational_date) }, ...prodCols(), { label: "SKU", get: (r) => r.sku_name ?? "" }, { label: "Batch", get: (r) => r.batch_number ?? "" },
    { label: "Quantity", get: (r) => fx(r.recorded_qty ?? r.net_qty ?? r.packs) }, { label: "Unit", get: (r) => r.uom ?? (r.packs !== undefined ? "packs" : "") }, { label: "Evidence", get: (r) => evidenceLabel(r.evidence_state) },
    { label: "Bulk evidence", get: (r) => (r.manufacturing_coverage ? PP_COVERAGE_LABELS[r.manufacturing_coverage] || humanise(r.manufacturing_coverage) : "") },
  ],
});
export function ppExportCsv(mode, d, rows, { scopeLines = [] } = {}) {
  const cost = costReference(d.cost_reference);
  const lines = [`Production Performance: ${ppModeOf(mode).label}`, ...scopeLines, d.as_of_date ? `Reported to ${d.as_of_date}` : "",
    cost.available && mode === "pipeline" ? `Approved costing reference: run ${cost.runId}, valuation date ${cost.valuationDate || "not reported"}` : cost.available && mode === "manufacturing" ? `Approved costing reference: run ${cost.runId}, valuation date ${cost.valuationDate || "not reported"}` : "",
    `Rows: ${rows.length}`, "Blank means the server reported no value. A blank is not zero."];
  return buildContextCsv(lines, PP_EXPORT_COLUMNS[mode] || PP_EXPORT_COLUMNS.exceptions, rows);
}

// ---- Management Alerts: drill-downs ---------------------------------------------------------------------------------------------------
// The server's typed deep_link is mapped onto supported client destinations only. A destination the client does not know, or one the
// account may not open, yields no link (never a guessed one). `canLens(id)` / `canKyc()` carry the client capability checks.
export const ALERT_DRILLS = Object.freeze({
  production: { exceptions: { lens: "production", hash: "#production/exceptions", label: "Open Production exceptions" }, pipeline: { lens: "production", hash: "#production/pipeline", label: "Open the Production pipeline" } },
  inventory: { exceptions: { lens: "inventory", mode: "exceptions", label: "Open Materials exceptions" } },
  sales: { exceptions: { lens: "sales", label: "Open Sales exceptions" } },
});
const SALES_ACTIVITIES = new Set(["NET_RETURNS", "MISSING_MEASURES"]); // the Sales exceptions activities the route honours
export function alertDrill(deepLink, { canLens = () => false, canKyc = () => false } = {}) {
  if (!deepLink || typeof deepLink !== "object") return null;
  const { lens, panel } = deepLink;
  if (lens === "finance" && panel === "debtor-kyc" && deepLink.partition === "unclassified") return canKyc() ? { kind: "kyc", label: "Open Debtor KYC" } : null;
  const dest = ALERT_DRILLS[lens]?.[panel];
  if (!dest || !canLens(dest.lens)) return null;
  if (lens === "sales") {
    if (deepLink.filters && deepLink.filters.review === "attribution") return { kind: "sales", label: "Open customer attribution", hash: "#sales/exceptions?review=attribution" };
    return SALES_ACTIVITIES.has(deepLink.activity) ? { kind: "sales", label: dest.label, hash: "#sales/exceptions?activity=" + deepLink.activity } : null;
  }
  return dest.hash ? { kind: "hash", label: dest.label, hash: dest.hash } : { kind: "stock", label: dest.label, lens: dest.lens, mode: dest.mode };
}
export const ALERT_BASIS_LABELS = Object.freeze({ OBSERVED_PRODUCTION_RECORDS: "Observed production records", RECORDED_NET_PACKAGE_COUNTS: "Recorded net package counts" });
export const ALERT_STATE_TEXT = Object.freeze({
  REVIEW: { label: "Needs review", tone: "review" },
  CLEAR: { label: "No findings", tone: "clear", note: "Nothing found by this check in the scope it checked" },
  UNAVAILABLE: { label: "Unavailable", tone: "unavailable", note: "The evidence needed for this check is not available; this is not a clear result" },
});
