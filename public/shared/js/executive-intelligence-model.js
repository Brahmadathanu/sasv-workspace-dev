// Executive Intelligence (module key executive-mis-dashboard): pure, DOM-free presentation model.
// Everything here is deterministic and unit-testable in Node with fixtures. It performs NO server calls and NO monetary
// arithmetic beyond bar-width ratios; every rupee figure is shown exactly as the server supplied it. Missing is never zero.

export const LENSES = Object.freeze([
  { id: "overview", label: "Overview", short: "Overview" },
  { id: "finance", label: "Finance", short: "Finance" },
  { id: "sales", label: "Sales Performance", short: "Sales" },
  { id: "inventory", label: "Materials Inventory", short: "Materials" },
  { id: "finished-goods", label: "Finished Goods", short: "Finished Goods" },
  { id: "production", label: "Production Performance", short: "Production" },
  { id: "alerts", label: "Management Alerts", short: "Alerts" },
  { id: "periodic", label: "Periodic Reporting", short: "Reporting" },
]);
export const DEFAULT_LENS = "overview";

// Unknown/forged hash values fall back to the default; a lens is never invented from user input.
export function lensFromHash(hash) {
  const id = String(hash || "").replace(/^#/, "").trim().toLowerCase().split("?")[0].split("/")[0];
  return LENSES.some((l) => l.id === id) ? id : DEFAULT_LENS;
}

export const hasValue = (v) => v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v));
const num = (v) => (hasValue(v) ? Number(v) : null);

// ---------------------------------------------------------------------------------------------------------------------
// Materials Inventory (R1 pinned contract; see docs/executive-mis-g7-server/R1_ACCEPTANCE.md)
// ---------------------------------------------------------------------------------------------------------------------
export const INVENTORY_CANONICAL_FILTERS = Object.freeze([
  { value: "all", label: "All materials" },
  { value: "RM", label: "Raw Material" },
  { value: "PM", label: "Packing Material" },
  { value: "IND", label: "Indirect Materials & Utilities" },
]);
export const INVENTORY_CATEGORY_LABELS = Object.freeze({
  RM: "Raw Material",
  PM: "Packing Material",
  IND: "Indirect Materials & Utilities",
});
// Every canonical field the R1 candidate appends to v_mis_inventory_tab_summary.
export const CANONICAL_INVENTORY_FIELDS = Object.freeze([
  "canonical_rm_known_value", "canonical_rm_item_count", "canonical_rm_valuation_gap_count",
  "canonical_pm_known_value", "canonical_pm_item_count", "canonical_pm_valuation_gap_count",
  "canonical_ind_known_value", "canonical_ind_item_count", "canonical_ind_valuation_gap_count",
  "inventory_known_value", "unclassified_known_value", "unclassified_item_count", "valuation_gap_item_count",
  "zero_quantity_item_count", "duplicate_item_row_count", "missing_item_id_count", "canonical_inventory_scope_note",
]);

// Canonical contract is "available" only when the appended fields are present AND at least one source-row count is a
// real number. Before install the keys are absent; after forward recovery they are typed NULL. Both => unavailable,
// never zero, and never a fallback to the legacy consumables/fuel split.
export function inventoryCanonicalAvailable(s) {
  if (!s || typeof s !== "object") return false;
  if (!CANONICAL_INVENTORY_FIELDS.every((k) => k in s)) return false;
  return ["canonical_rm_item_count", "canonical_pm_item_count", "canonical_ind_item_count", "unclassified_item_count"].some((k) => hasValue(s[k]));
}

export function analyzeInventorySummary(s) {
  if (!s) return { state: "missing" };
  if (!inventoryCanonicalAvailable(s)) return { state: "unavailable" };
  const groups = ["RM", "PM", "IND"].map((code) => {
    const k = code.toLowerCase();
    const count = num(s[`canonical_${k}_item_count`]);
    const gaps = num(s[`canonical_${k}_valuation_gap_count`]);
    const known = num(s[`canonical_${k}_known_value`]);
    return {
      code, label: INVENTORY_CATEGORY_LABELS[code], count, gaps, known,
      // NULL known value is "not certified zero": no items => "No items", items but nothing valued => unavailable.
      valueState: known !== null ? "value" : count === 0 ? "none" : "unavailable",
    };
  });
  // Diagnostic counts fail closed: a missing/NULL count is "unknown", never an implied zero, and withdraws certification.
  const unclassifiedCount = num(s.unclassified_item_count);
  const dup = num(s.duplicate_item_row_count);
  const missingId = num(s.missing_item_id_count);
  const gapTotal = num(s.valuation_gap_item_count);
  const zeroQty = num(s.zero_quantity_item_count);
  const diagnosticsComplete = [unclassifiedCount, dup, missingId, gapTotal].every((v) => v !== null);
  const groupCountsKnown = groups.every((g) => g.count !== null);
  const totalRows = diagnosticsComplete && groupCountsKnown ? groups.reduce((a, g) => a + g.count, 0) + unclassifiedCount : null;
  const identityClean = dup === 0 && missingId === 0;
  const certified = diagnosticsComplete && groupCountsKnown && unclassifiedCount === 0 && identityClean && gapTotal === 0;
  return {
    state: "ok",
    groups,
    knownValue: num(s.inventory_known_value),
    unclassified: { count: unclassifiedCount, value: num(s.unclassified_known_value) },
    gapTotal, zeroQty, dup, missingId, totalRows, diagnosticsComplete,
    valuedRows: totalRows !== null ? Math.max(0, totalRows - gapTotal) : null,
    // Source rows are item counts only when identity is proven clean.
    rowWord: identityClean ? "items" : "source rows",
    certified,
    scopeNote: s.canonical_inventory_scope_note || "",
    // Mixed-basis or non-positive values cannot be shown as proportions of one total.
    composition: barSeries(
      groups.filter((g) => g.known !== null).map((g) => ({ label: g.label, value: g.known })),
      { minRows: 2 },
    ),
  };
}

// One wording for the canonical Materials Inventory lens AND the Overview, so the two can never disagree.
export function inventoryCoverage(a, fmt) {
  if (!a || a.state !== "ok") return { headline: "Unavailable", detail: "Canonical valuation is not available.", certified: false };
  const reasons = [
    a.gapTotal > 0 && `${fmt.integer(a.gapTotal)} ${a.rowWord} lack a usable valuation`,
    a.unclassified.count > 0 && `${fmt.integer(a.unclassified.count)} unclassified`,
    a.dup > 0 && `${fmt.integer(a.dup)} duplicate item rows`,
    a.missingId > 0 && `${fmt.integer(a.missingId)} rows without an item id`,
  ].filter(Boolean);
  if (!a.diagnosticsComplete) {
    return { headline: a.knownValue !== null ? "Known value" : "Unavailable", detail: "Coverage unavailable: the server did not supply every diagnostic count, so this is not a certified total.", certified: false, reasons };
  }
  return {
    headline: a.certified ? "Stock value" : "Known stock value",
    detail: `${fmt.integer(a.valuedRows)} of ${fmt.integer(a.totalRows)} ${a.rowWord} valued${a.zeroQty ? ` \u00b7 ${fmt.integer(a.zeroQty)} with zero quantity (valid zero)` : ""}${reasons.length ? ` \u00b7 ${reasons.join(" \u00b7 ")}` : ""}`,
    certified: a.certified,
    reasons,
  };
}

// A filter value is only sent if it belongs to the pinned set. Unavailable canonical contract => only "all".
export function sanitizeInventoryFilter(value, canonicalAvailable) {
  if (value === "all") return "all";
  if (canonicalAvailable === false) return "all";
  return INVENTORY_CANONICAL_FILTERS.some((f) => f.value === value) ? value : "all";
}

// ---------------------------------------------------------------------------------------------------------------------
// Charts: only real, same-unit, non-negative current-position series. Anything else returns null (table/value fallback).
// ---------------------------------------------------------------------------------------------------------------------
export function barSeries(items, { minRows = 2 } = {}) {
  const rows = (items || []).filter((i) => i && hasValue(i.value)).map((i) => ({ label: i.label, value: Number(i.value) }));
  if (rows.length < minRows || rows.some((r) => r.value < 0)) return null;
  const max = Math.max(...rows.map((r) => r.value));
  if (!(max > 0)) return null;
  // A zero is drawn as exactly zero width; any positive value keeps a visible minimum sliver.
  return { max, rows: rows.map((r) => ({ ...r, pct: r.value === 0 ? 0 : Math.max(2, Math.round((r.value / max) * 100)) })) };
}

// Signed Tally balances: magnitudes are compared, the signed figure is still the one displayed.
export function financeBars(row) {
  if (!row || !hasValue(row.receivables_sundry_debtors) || !hasValue(row.payables_sundry_creditors)) return null;
  const series = barSeries([
    { label: "Receivables - Sundry Debtors", value: Math.abs(Number(row.receivables_sundry_debtors)), signed: row.receivables_sundry_debtors },
    { label: "Payables - Sundry Creditors", value: Math.abs(Number(row.payables_sundry_creditors)), signed: row.payables_sundry_creditors },
  ]);
  if (!series) return null;
  series.rows[0].signed = Number(row.receivables_sundry_debtors);
  series.rows[1].signed = Number(row.payables_sundry_creditors);
  return series;
}

// Distinct pipeline stages (batches). The active total also includes Not Initiated batches, which the server does not
// supply separately, so it is deliberately not derived here.
export function pipelineBars(p) {
  if (!p) return null;
  return barSeries([
    { label: "Work in Process", value: p.work_in_process_batch_count },
    { label: "Finished Goods Bulk", value: p.finished_goods_bulk_batch_count },
    { label: "Bottled Stock", value: p.bottled_stock_batch_count },
  ], { minRows: 3 });
}

// ---------------------------------------------------------------------------------------------------------------------
// Overview narrative: facts supplied by the server only. No targets, trends, achievement or month-on-month claims.
// ---------------------------------------------------------------------------------------------------------------------
export function overviewNarrative(row, pipeline, fmt, inventory = null) {
  const out = [];
  if (row) {
    if (hasValue(row.net_sundry_position)) {
      const n = Number(row.net_sundry_position);
      out.push({
        lens: "finance",
        text: `Net sundry position is ${fmt.currency(n)}: ${n < 0 ? "payables exceed receivables" : n > 0 ? "receivables exceed payables" : "receivables and payables are level"}${row.financial_position_date ? ` (position ${fmt.date(row.financial_position_date)})` : ""}.`,
      });
    }
    if (hasValue(row.sales_value_month_to_date)) {
      out.push({
        lens: "sales",
        text: `Month-to-date sales are ${fmt.currency(row.sales_value_month_to_date)}${row.sales_position_date ? ` up to ${fmt.date(row.sales_position_date)}` : ""}.`,
      });
    }
    // Manufacturing stock comes ONLY from the canonical valuation (same figure and certification as the Materials lens);
    // the legacy snapshot figure is never narrated.
    const parts = [];
    if (inventory && inventory.state === "ok" && inventory.knownValue !== null) parts.push(`materials ${inventory.certified ? "" : "known value "}${fmt.currency(inventory.knownValue)}${inventory.certified ? "" : " (not a certified total)"}`);
    if (hasValue(row.fg_inventory_value_overall)) parts.push(`finished goods ${fmt.currency(row.fg_inventory_value_overall)}`);
    if (parts.length) out.push({ lens: "inventory", text: `Stock on hand: ${parts.join("; ")}${row.report_generated_date ? ` (report ${fmt.date(row.report_generated_date)})` : ""}.` });
  }
  if (pipeline && pipeline.status === "ok" && pipeline.data) {
    const d = pipeline.data;
    if (hasValue(d.work_in_process_batch_count)) {
      const w = Number(d.work_in_process_batch_count);
      const o = hasValue(d.overdue_work_in_process_batch_count) ? Number(d.overdue_work_in_process_batch_count) : null;
      out.push({
        lens: "production",
        text: `${fmt.integer(w)} batch${w === 1 ? "" : "es"} in Work in Process now${o === null ? "" : o > 0 ? `, ${fmt.integer(o)} beyond the expected production window` : ", none beyond the expected production window"} (live).`,
      });
    }
  } else if (pipeline && pipeline.status === "error") {
    out.push({ lens: "production", text: "Live production counts are unavailable right now." });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Management Alerts (R4 initial catalogue, review-only). source = { status, data?, message? } from ei_management_alerts.
// No source => explicit unavailable, never a false zero or manufactured urgency. No acknowledgement/mutation affordance exists.
// Historical NOT_VERIFIED evidence signatures are never turned into urgent alerts here.
// ---------------------------------------------------------------------------------------------------------------------
export const ALERT_STATE_LABELS = Object.freeze({ REVIEW: "Needs review", CLEAR: "No findings", UNAVAILABLE: "Unavailable" });
// Management Alerts (R8): one normaliser for the canonical ei_management_alerts() row. Every field the server owns is carried through unchanged
// (title, kind, area, rank, unit, summary, implication, next step, scope, denominator, comparison, exposure, entities, condition, deep link,
// publication); nothing is classified, worded, ranked or valued here. A missing field stays null, never zero or an empty claim.
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const txt = (v) => (v !== null && v !== undefined && String(v).trim() !== "" ? String(v) : "");
const DELIVERY_STATES = ["PUBLISHED", "MISSING", "STALE", "REFRESH_FAILED"];
// evidence_detail (deployed contract): the server's manager-readable explanation, reason codes, optional dates and counts. Carried as supplied.
function canonicalEvidenceDetail(v) {
  if (!isObj(v)) return null;
  const counts = Object.fromEntries(Object.entries(v).filter(([k, x]) => !["reason_codes", "explanation", "expected_next_refresh_at"].includes(k) && typeof x === "number" && Number.isFinite(x)));
  return { explanation: txt(v.explanation), reasonCodes: Array.isArray(v.reason_codes) ? v.reason_codes.map(String) : [], expectedNextRefreshAt: v.expected_next_refresh_at ?? null, counts };
}
function canonicalAlertItem(r, findings, state) {
  const unit = isObj(r.unit) ? { singular: txt(r.unit.singular), plural: txt(r.unit.plural) } : null;
  const refresh = isObj(r.assessment_refresh) ? r.assessment_refresh : null;
  const delivery = refresh ? (DELIVERY_STATES.includes(refresh.state) ? refresh.state : "UNKNOWN") : null; // null = a legacy row with no publication block
  const cmp = isObj(r.comparison) ? r.comparison : null;
  const cmpNum = cmp ? Object.fromEntries(["current_value", "previous_value", "absolute_change", "percentage_change", "threshold_percentage", "threshold_absolute"].map((k) => [k, num(cmp[k])])) : null;
  return {
    key: String(r.key ?? ""), label: String(r.label ?? ""), title: txt(r.title) || String(r.label ?? ""),
    kind: txt(r.kind), area: txt(r.area), rank: num(r.rank), unit,
    summary: txt(r.summary), implication: txt(r.implication), nextStep: txt(r.next_step), findingsNote: txt(r.findings_note),
    evidenceDate: r.evidence_date ?? null, findings, state, severity: String(r.severity ?? "REVIEW_ONLY"),
    condition: txt(r.condition), presentationMode: txt(r.presentation_mode), evidenceDetail: canonicalEvidenceDetail(r.evidence_detail), scope: isObj(r.scope) ? r.scope : null,
    denominator: num(r.denominator), comparison: cmp ? { ...cmpNum, currency: txt(cmp.currency) } : null,
    exposureAmount: num(r.exposure_amount), exposureBasis: isObj(r.exposure_basis) ? r.exposure_basis : null,
    entities: Array.isArray(r.affected_entities) ? r.affected_entities.filter(isObj).slice(0, 5) : [],
    metrics: isObj(r.metrics) ? r.metrics : null,
    evidenceBasis: r.evidence_basis ? String(r.evidence_basis) : "", deepLink: isObj(r.deep_link) ? r.deep_link : null,
    delivery, refresh: refresh ? { scheduledFor: refresh.scheduled_for ?? null, lastAttemptAt: refresh.last_attempt_at ?? null, lastAttemptStatus: txt(refresh.last_attempt_status), computedAt: refresh.computed_at ?? null, publishedAt: refresh.published_at ?? null, validUntil: refresh.valid_until ?? null } : null,
  };
}
export function alertsViewModel(source) {
  const unavailable = { state: "unavailable", title: "Management Alerts are not connected yet", body: "No governed alert source is available on this server yet, so no alert counts are shown. The absence of figures here does not mean there is nothing to review." };
  if (source == null || source.status === "unavailable" || source.status === "idle") return unavailable;
  if (source.status === "loading") return { state: "loading", title: "Loading alerts", body: "" };
  if (source.status === "denied") return { state: "denied", title: "Alerts are not available to your account", body: "Management Alerts require the Management Alerts permission." };
  if (source.status === "expired") return { state: "expired", title: "Your session has expired", body: "Sign in again, then retry." };
  if (source.status === "error") return { state: "error", title: "Alerts could not be loaded", body: String(source.message || "") };
  const d = source.data;
  const rows = d && Array.isArray(d.rows) ? d.rows : null;
  if (!rows) return { ...unavailable, body: "The alert source returned an unrecognised response. " + unavailable.body };
  const partial = d.coverage === "PARTIAL_CATALOGUE";
  const items = rows.map((r) => {
    const findings = hasValue(r.findings) ? Number(r.findings) : null;
    // A missing count can never read as clear, whatever state label the row carries.
    const state = findings === null ? "UNAVAILABLE" : r.state === "REVIEW" || r.state === "CLEAR" ? r.state : "UNAVAILABLE";
    return canonicalAlertItem(r, findings, state);
  });
  return { state: items.length ? "ok" : "empty", title: items.length ? "" : "No alerts reported by the source", body: "", partial, catalogue: String(d.catalogue || ""), servedAt: d.served_at ?? null, generatedAt: d.generated_at ?? null, items };
}

// ---------------------------------------------------------------------------------------------------------------------
// Sales Performance: label the two average denominators distinctly (summary: sales days in month; product: that
// product's own observed sales days). Null stays null.
// ---------------------------------------------------------------------------------------------------------------------
export function analyzeSalesSummary(s) {
  if (!s) return { state: "missing" };
  if (!s.report_date && !s.month_upto_date) return { state: "unavailable" };
  return {
    state: "ok",
    latestDate: s.report_date || s.month_upto_date,
    monthStart: s.month_start || null,
    uptoDate: s.month_upto_date || s.report_date,
    latest: { value: num(s.latest_day_sales_value), units: num(s.latest_day_sales_units), billed: num(s.latest_day_billed_units) },
    mtd: { value: num(s.month_to_date_sales_value), units: num(s.month_to_date_sales_units), billed: num(s.month_to_date_billed_units) },
    days: num(s.sales_days_available_in_month),
    avgPerDay: num(s.average_daily_sales_value),
    products: num(s.products_sold_month_to_date),
    skus: num(s.skus_sold_month_to_date),
  };
}

// A page request beyond the last page returns no rows (and no total). Reset to page 1 once rather than show "No items".
export function shouldResetPage(rowsLength, currentPage) {
  return rowsLength === 0 && currentPage > 1;
}

// ---------------------------------------------------------------------------------------------------------------------
// Sales analytics contracts (ei_*). Field names are the SQL result keys; nothing is computed or inferred in the browser.
// ---------------------------------------------------------------------------------------------------------------------
// Error classes: 42883 / PGRST202 / 404 = the function is not installed on this server (honest "not available yet").
export function classifyApiError(error) {
  const code = String((error && (error.code || error.status)) || "");
  const msg = String((error && error.message) || "");
  if (code === "42883" || code === "PGRST202" || code === "404" || /could not find the function|does not exist/i.test(msg)) return "unavailable";
  if (code === "42501" || code === "403" || /denied|permission required/i.test(msg)) return "denied";
  if (code === "401" || code === "PGRST301" || /jwt|not authenticated|authentication required/i.test(msg)) return "expired";
  if (code === "22023") return "invalid";
  if (code === "57014" || /statement timeout|canceling statement|timed out|timeout/i.test(msg)) return "timeout";
  return "error";
}

// Capability discovery: only an explicit {sales:true} grants the Sales lens; anything else fails closed.
export function salesAccessFromResponse(data, error) {
  if (error) return { state: classifyApiError(error) === "unavailable" ? "unavailable" : "denied", executive: false, sales: false };
  if (!data || typeof data !== "object" || Array.isArray(data) || data.sales !== true) return { state: "denied", executive: false, sales: false };
  return { state: data.executive === true ? "executive" : "sales-only", executive: data.executive === true, sales: true };
}

export const HISTORY_GROUPS = Object.freeze([
  ["month", "Month"], ["region", "Region"], ["godown", "Godown"], ["product", "Product"], ["sku", "SKU"], ["category", "Category"],
  ["subcategory", "Subcategory"], ["group", "Group"], ["subgroup", "Subgroup"], ["region_month", "Region by month"], ["godown_month", "Godown by month"],
  ["product_month", "Product by month"], ["sku_month", "SKU by month"], ["category_month", "Category by month"], ["subcategory_month", "Subcategory by month"],
  ["group_month", "Group by month"], ["subgroup_month", "Subgroup by month"],
].map(([value, label]) => ({ value, label })));
export const HISTORY_SORTS = Object.freeze([{ value: "value_desc", label: "Highest value" }, { value: "value_asc", label: "Lowest value" }, { value: "key", label: "Name / month" }]);
export const isMonthGrouping = (g) => g === "month" || String(g).endsWith("_month");

export const COVERAGE_LABELS = Object.freeze({
  NO_RECORDED_ROWS: "No recorded rows", MISSING_MEASURES: "Missing measures", OBSERVED_NOT_CERTIFIED: "Recorded rows",
  MISSING_OR_AMBIGUOUS_MEASURES: "Missing or ambiguous measures", NO_MAPPED_DATA: "No mapped data",
  NO_RAW_ROWS_NOT_CERTIFIED: "No raw rows", NO_MAPPED_ROWS: "No mapped rows", MAPPING_COUNT_MISMATCH: "Raw and mapped counts differ", MISSING_AMOUNTS: "Missing amounts",
});
export const ELIGIBILITY_LABELS = Object.freeze({
  CURRENT_ELIGIBLE: "Listed now", INACTIVE_CURRENT_MASTER: "Inactive now", NOT_CURRENTLY_LISTED: "Not listed now", ELIGIBILITY_UNKNOWN: "Unknown",
});
export const ACTIVITY_LABELS = Object.freeze({
  NO_RECORDED_SALES_COVERAGE_UNCERTIFIED: "No sales recorded for selected period",
  MISSING_MEASURES: "Missing measures", BILLED_SALES_OFFSET_BY_RETURNS: "Sales offset by returns", ZERO_NET_BILLED_OTHER_ACTIVITY: "Zero net billed, other activity",
  NET_RETURNS: "Net returns", NET_POSITIVE_BILLED: "Net positive",
});
export const label = (map, key) => map[key] || (key ? String(key).replace(/_/g, " ").toLowerCase() : "Unknown");

// Pivot ONE returned page of a *_month grouping into a grid. A cell that the page did not return stays undefined (rendered as
// "not returned"), never as zero, and months are only those present on the page.
export function pivotMonthGrid(rows) {
  const months = [...new Set((rows || []).map((r) => r.month).filter(Boolean))].sort();
  const byKey = new Map();
  for (const r of rows || []) {
    const k = `${r.dimension_id ?? ""}\u0000${r.dimension_name ?? ""}`;
    if (!byKey.has(k)) byKey.set(k, { id: r.dimension_id, name: r.dimension_name, cells: {} });
    if (r.month) byKey.get(k).cells[r.month] = r;
  }
  return { months, rows: [...byKey.values()] };
}

// Bounded export of the rows already returned: neutralise spreadsheet formula injection and quote safely.
export function csvCell(v) {
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  let t = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}
export function buildPageCsv(columns, rows, scopeLine) {
  const lines = [];
  if (scopeLine) lines.push(csvCell(scopeLine));
  lines.push(columns.map((c) => csvCell(c.label)).join(","));
  for (const r of rows) lines.push(columns.map((c) => csvCell(c.get(r))).join(","));
  return lines.join("\r\n") + "\r\n";
}

// ---------------------------------------------------------------------------------------------------------------------
// Product hierarchy filters (installed contracts: p_category, p_subcategory, p_group_id, p_subgroup). `p_group` on history is the
// GROUPING choice, never a hierarchy id. Dimensions from ei_sales_dimensions carry parent ids:
//   categories [{id,name}] · subcategories [{id,category_id,name}] · groups [{id,subcategory_id,name}] · subgroups [{id,group_id,name}]
// ---------------------------------------------------------------------------------------------------------------------
export const HIERARCHY_LEVELS = Object.freeze([
  { key: "category", dims: "categories", parent: null, arg: "p_category", label: "Category", all: "All categories" },
  { key: "subcategory", dims: "subcategories", parent: ["category", "category_id"], arg: "p_subcategory", label: "Subcategory", all: "All subcategories" },
  { key: "group", dims: "groups", parent: ["subcategory", "subcategory_id"], arg: "p_group_id", label: "Group", all: "All groups" },
  { key: "subgroup", dims: "subgroups", parent: ["group", "group_id"], arg: "p_subgroup", label: "Subgroup", all: "All subgroups" },
]);
export const emptyHierarchy = () => ({ category: "", subcategory: "", group: "", subgroup: "" });
const same = (a, b) => String(a) === String(b);

// Options for one level, limited to the selected parent when there is one.
export function hierarchyOptions(dims, sel, key) {
  const lvl = HIERARCHY_LEVELS.find((l) => l.key === key);
  const rows = dims && Array.isArray(dims[lvl.dims]) ? dims[lvl.dims] : [];
  if (!lvl.parent || !sel[lvl.parent[0]]) return rows;
  return rows.filter((r) => same(r[lvl.parent[1]], sel[lvl.parent[0]]));
}

// Clears every selection that is no longer valid: choosing a level clears everything below it, and a stale choice whose parent
// no longer matches (or that the server no longer lists) is dropped. Returns a new object plus the cleared level keys.
export function reconcileHierarchy(dims, sel, changedKey = null) {
  const next = { ...emptyHierarchy(), ...sel };
  const cleared = [];
  const start = changedKey ? HIERARCHY_LEVELS.findIndex((l) => l.key === changedKey) + 1 : 0;
  HIERARCHY_LEVELS.forEach((l, i) => {
    if (!next[l.key]) return;
    const parentChanged = changedKey && i >= start;
    const listed = hierarchyOptions(dims, next, l.key).some((r) => same(r.id, next[l.key]));
    if (parentChanged || (dims && !listed)) { next[l.key] = ""; cleared.push(l.key); }
  });
  return { sel: next, cleared };
}

const idOrNull = (v) => (v === "" || v == null || !Number.isFinite(Number(v)) ? null : Math.trunc(Number(v)));
// RPC arguments for the hierarchy; an empty level is null (never 0, never an empty string).
export function hierarchyArgs(sel) {
  const out = {};
  for (const l of HIERARCHY_LEVELS) out[l.arg] = idOrNull(sel && sel[l.key]);
  return out;
}
export const hierarchyActive = (sel) => HIERARCHY_LEVELS.filter((l) => sel && sel[l.key]).length;

// Human scope line for disclosures (export header, filter summary): names from the server dimensions, ids as fallback.
export function hierarchyLabels(dims, sel) {
  return HIERARCHY_LEVELS.filter((l) => sel && sel[l.key]).map((l) => {
    const row = (dims && Array.isArray(dims[l.dims]) ? dims[l.dims] : []).find((r) => same(r.id, sel[l.key]));
    return `${l.label}: ${row && row.name ? row.name : `#${sel[l.key]}`}`;
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Bounded export: ONE returned page only. The scope line states exactly what is and is not in the file.
// ---------------------------------------------------------------------------------------------------------------------
export function exportScopeLine({ title, rowsOnPage, page, size, total, anchor, filters = [], note = "" }) {
  const t = total === null || total === undefined || total === "" || !Number.isFinite(Number(total)) ? null : Number(total);
  const hasMore = t === null ? null : page * size < t;
  return [
    `Executive Intelligence ${title}`,
    `PAGE ONLY: ${rowsOnPage} row${rowsOnPage === 1 ? "" : "s"} from page ${page} (page size ${size}); not the whole dataset`,
    t === null ? "total rows unknown" : `${t} rows match the filters`,
    hasMore === null ? "has_more unknown" : `has_more=${hasMore}`,
    anchor ? `anchor ${anchor}` : "",
    filters.length ? `filters: ${filters.join("; ")}` : "filters: none",
    note,
    "import coverage not independently verified",
  ].filter(Boolean).join(" | ");
}

// ---------------------------------------------------------------------------------------------------------------------
// Actual sales refresh intelligence (ei_sales_refresh_status). The pinned pg_cron job's LATEST run is reported as-is. A succeeded
// run proves a run finished, never that the import was complete; no completeness is inferred from any field here.
// ---------------------------------------------------------------------------------------------------------------------
export const REFRESH_JOB_LABELS = Object.freeze({
  succeeded: "Last run succeeded", failed: "Last run failed", running: "Running now", starting: "Starting", connecting: "Connecting", sending: "Sending",
  DISABLED: "Refresh job disabled", NO_RECORDED_RUN: "No recorded run", UNAVAILABLE_JOB_IDENTITY: "Refresh job not found",
});
export function refreshJobModel(d) {
  if (!d || typeof d !== "object") return { state: "missing" };
  const job = d.refresh_job && typeof d.refresh_job === "object" ? d.refresh_job : null;
  const raw = String(d.refresh_job_status ?? (job && job.status) ?? "");
  // Pre-job contracts reported a placeholder; anything unrecognised is shown as unavailable, never as success.
  if (!raw || raw === "UNAVAILABLE_TO_THIS_CONTRACT") return { state: "unavailable", label: "Refresh job status unavailable" };
  const known = Object.prototype.hasOwnProperty.call(REFRESH_JOB_LABELS, raw);
  const tone = raw === "succeeded" ? "ok" : raw === "failed" || raw === "DISABLED" || raw === "UNAVAILABLE_JOB_IDENTITY" ? "bad" : "warn";
  return {
    state: known ? "known" : "unrecognised",
    status: raw,
    label: known ? REFRESH_JOB_LABELS[raw] : `Unrecognised status: ${raw}`,
    tone: known ? tone : "warn",
    active: job && typeof job.active === "boolean" ? job.active : null,
    startedAt: (job && job.last_started_at) || null,
    finishedAt: (job && job.last_finished_at) || null,
  };
}
// Daily vs monthly freshness from the server's own timestamps. Direction only; no "up to date" claim.
export function refreshFreshnessModel(d) {
  if (!d || typeof d !== "object") return { state: "missing" };
  const t = (v) => { const n = v ? Date.parse(v) : NaN; return Number.isFinite(n) ? n : null; };
  const m = t(d.monthly_source_max_inserted_at);
  const dl = t(d.daily_source_max_inserted_at);
  let order = "unknown";
  if (m !== null && dl !== null) order = dl > m ? "daily_newer" : dl < m ? "monthly_newer" : "same";
  const diff = hasValue(d.amount_difference) ? Number(d.amount_difference) : null;
  return { state: "ok", order, difference: diff, differenceZero: diff === 0, monthlyMonth: d.monthly_latest_month || null, dailyLast: d.daily_last_date_in_month || null };
}

// ---------------------------------------------------------------------------------------------------------------------
// Facility sales classification (ei_facility_sales_scope). Facility total is every recorded voucher row (including rows whose godown
// is unresolved); product analytics needs a resolved SKU AND godown. They are DIFFERENT measures and are never presented as equal.
// ---------------------------------------------------------------------------------------------------------------------
export const FACILITY_SCOPE_LABELS = Object.freeze({
  SASV_CANONICAL_PRODUCT: "SASV canonical product", SASV_SAMPLE: "SASV sample", SASV_HISTORICAL_PACK: "SASV historical pack",
  OTHER_MANUFACTURING_UNIT: "Other manufacturing unit", OTHER_MERCHANDISE: "Other merchandise", RAW_MATERIAL: "Raw material",
  PACKING_MATERIAL: "Packing material", EXCLUDE_PRODUCT_ANALYTICS: "Excluded from product analytics", UNCLASSIFIED: "Unclassified (needs review)",
  CLASSIFICATION_CONFLICT: "Classification conflict (needs review)", SKU_MAPPING_UNRESOLVED: "SKU mapping unresolved",
});
const REVIEW_SCOPES = Object.freeze(["UNCLASSIFIED", "CLASSIFICATION_CONFLICT"]);
const PRODUCT_ANALYTICS_SCOPES = Object.freeze(["SASV_CANONICAL_PRODUCT"]);
export function facilityModel(d) {
  if (!d || typeof d !== "object") return { state: "missing" };
  if (d.coverage === "NO_RAW_DATA") return { state: "no-data" };
  const rowsIn = Array.isArray(d.rows) ? d.rows : null;
  if (!rowsIn) return { state: "unrecognised" };
  const rows = rowsIn.map((r) => ({
    scope: String(r.scope ?? ""), label: FACILITY_SCOPE_LABELS[r.scope] || (r.scope ? String(r.scope).replace(/_/g, " ").toLowerCase() : "Unknown"),
    recorded: num(r.recorded_rows), missing: num(r.missing_amount_rows), reported: num(r.source_reported_amount), billed: num(r.billed_value), unresolvedGodown: num(r.godown_unresolved_rows),
    review: REVIEW_SCOPES.includes(r.scope), inProductAnalytics: PRODUCT_ANALYTICS_SCOPES.includes(r.scope),
  }));
  const f = d.facility && typeof d.facility === "object" ? d.facility : null;
  // Review counts are the server's per-scope row counts for the two review scopes, shown as given; a missing count stays unknown.
  const review = rows.filter((r) => r.review);
  return {
    state: "ok", anchor: d.anchor || null, startDate: d.start_date || null, latestRawDate: d.latest_raw_date || null,
    facility: f && { recorded: num(f.recorded_rows), missing: num(f.missing_amount_rows), reported: num(f.source_reported_amount), billed: num(f.billed_value), unresolvedGodown: num(f.godown_unresolved_rows) },
    rows, review: review.map((r) => ({ scope: r.scope, label: r.label, recorded: r.recorded })),
    reviewRowCount: review.length ? review.reduce((a, r) => (a === null || r.recorded === null ? null : a + r.recorded), 0) : 0,
    scopeNote: d.scope_note || "", ownership: d.ownership_classification || "", importCompleteness: d.import_completeness || "NOT_CERTIFIED",
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Consolidated data freshness (header indicator). Pure: the caller supplies what was ALREADY loaded; nothing is requested for it.
// Three kinds are kept apart: snapshot generation (server materialised view), client load time (when this page last read live
// data) and source refresh timestamps (sales monthly/daily sources and the refresh job). No staleness threshold is invented and
// no completeness is inferred: states are only loading, ok, error or unknown.
// input: { executive, summary:{status,at,message}, pipeline:{status,asOf}, sales:{loadedAt,status,refresh:{status,data}} }
// ---------------------------------------------------------------------------------------------------------------------
export function freshnessModel({ executive = false, productionSource = executive, summary = {}, pipeline = {}, sales = {} } = {}) {
  const rows = [];
  const add = (kind, key, label, value, state = "ok") => rows.push({ kind, key, label, value: value ?? null, state });
  const bad = (st) => st === "error" || st === "denied" || st === "expired" || st === "unavailable" || st === "invalid";
  let loading = false, error = false, anyTime = false;
  if (executive) {
    if (summary.status === "loading" || summary.status === "idle") loading = true;
    if (summary.status === "error") error = true;
    if (summary.at) anyTime = true;
    add("snapshot", "snapshot", "Executive summary snapshot generated", summary.at || null, summary.at ? "ok" : summary.status === "error" ? "error" : summary.status === "loading" || summary.status === "idle" ? "loading" : "unknown");
    if (pipeline.status === "loading" || pipeline.status === "idle") loading = true;
    if (pipeline.status === "error") error = true;
    if (pipeline.asOf) anyTime = true;
    add("client", "pipeline", "Production counts loaded (live read)", pipeline.asOf || null, pipeline.asOf ? "ok" : pipeline.status === "error" ? "error" : "loading");
  } else if (productionSource) {
    // Partial access: only the authorised production read is reported; the combined snapshot is not.
    if (pipeline.status === "error") error = true;
    if (pipeline.asOf) anyTime = true;
    add("client", "pipeline", "Production counts loaded (live read)", pipeline.asOf || null, pipeline.asOf ? "ok" : pipeline.status === "error" ? "error" : "loading");
  }
  if (sales.loadedAt) { anyTime = true; add("client", "sales", "Sales data loaded (live read)", sales.loadedAt, "ok"); }
  else if (sales.status === "loading") loading = true;
  else if (sales.status && bad(sales.status)) { error = true; add("client", "sales", "Sales data loaded (live read)", null, "error"); }
  const rf = sales.refresh && sales.refresh.status === "ok" ? sales.refresh.data : null;
  if (rf) {
    const job = refreshJobModel(rf);
    add("source", "sales-monthly", "Sales monthly source last loaded", rf.monthly_source_max_inserted_at || null, rf.monthly_source_max_inserted_at ? "ok" : "unknown");
    add("source", "sales-daily", "Sales daily source last loaded", rf.daily_source_max_inserted_at || null, rf.daily_source_max_inserted_at ? "ok" : "unknown");
    if (job.state === "known") add("source", "sales-job", `Monthly refresh job: ${job.label}`, job.finishedAt || job.startedAt || null, job.tone === "bad" ? "error" : "ok");
    if (rf.monthly_source_max_inserted_at || rf.daily_source_max_inserted_at) anyTime = true;
  } else {
    add("source", "sales-source", "Sales source refresh timestamps", null, sales.refresh && bad(sales.refresh.status) ? "error" : "unknown");
  }
  // The headline is the snapshot generation time (executive) or the sales load time (sales-only). While that is still loading the state
  // is "loading" even if another read has already finished; the other read then only serves as a fallback time.
  const headlineAt = executive ? summary.at || null : sales.loadedAt || (productionSource ? pipeline.asOf || null : null);
  const fallbackAt = headlineAt || (executive ? pipeline.asOf || null : null);
  const state = error ? "error" : loading && !headlineAt ? "loading" : anyTime ? "ok" : "unknown";
  return { state, headlineAt, fallbackAt, rows, groups: ["snapshot", "client", "source"].map((k) => ({ kind: k, rows: rows.filter((r) => r.kind === k) })).filter((g) => g.rows.length) };
}
export const FRESHNESS_GROUP_LABELS = Object.freeze({ snapshot: "Snapshot generation", client: "Loaded by this page", source: "Source refresh" });

// Activity (exceptions): a short badge label plus the explanatory note, so a long sentence never sits in a single table cell.
export const ACTIVITY_SHORT = Object.freeze({
  NO_RECORDED_SALES_COVERAGE_UNCERTIFIED: { label: "No sales recorded", note: "No sales recorded for selected period; import coverage is not independently verified" },
});
export function activityParts(key, fullLabels) {
  const short = ACTIVITY_SHORT[key];
  if (short) return short;
  return { label: (fullLabels && fullLabels[key]) || (key ? String(key).replace(/_/g, " ").toLowerCase() : "Unknown"), note: "" };
}

// ---------------------------------------------------------------------------------------------------------------------
// R5 visual intelligence (pure, no I/O). Every visual is built only from fields the loaded contracts already return. A value that
// is missing stays missing (never drawn as zero), a mixed-sign or incomplete series is never charted, and page-only series say so.
// ---------------------------------------------------------------------------------------------------------------------
// Like barSeries but a missing value is kept as a labelled gap row; negatives or fewer than two rows (or no value) => null.
export function barSeriesLoose(items) {
  const rows = (items || []).filter(Boolean).map((i) => ({ label: i.label, value: hasValue(i.value) ? Number(i.value) : null, missing: i.missing || "Not available" }));
  const vals = rows.filter((r) => r.value !== null).map((r) => r.value);
  if (rows.length < 2 || !vals.length || vals.some((v) => v < 0)) return null;
  const max = Math.max(...vals);
  if (!(max > 0)) return null;
  return { max, rows: rows.map((r) => (r.value === null ? { ...r, pct: null } : { ...r, pct: r.value === 0 ? 0 : Math.max(2, Math.round((r.value / max) * 100)) })) };
}

const PERIOD_NAMES = Object.freeze({ CURRENT: "Current", PREVIOUS_MONTH: "Previous month", PREVIOUS_YEAR: "Previous year" });
// Matched-period sales value (server comparison periods). A period without a usable value is a gap, not zero.
export function comparisonBars(d) {
  const periods = d && Array.isArray(d.periods) ? d.periods : [];
  return barSeriesLoose(periods.map((p) => ({
    label: PERIOD_NAMES[p.label] || String(p.label || "Period"), value: p.sales_value,
    missing: p.coverage === "NO_RECORDED_ROWS" ? "No recorded rows" : "Not available",
  })));
}

// Average per complete month for each trailing window the server could value; an unvalued window is a gap.
export function windowBars(d) {
  const wins = d && Array.isArray(d.windows) ? d.windows : [];
  return barSeriesLoose(wins.map((w) => ({
    label: `Last ${w.n} months`, value: w.average_monthly_sales,
    missing: Number(w.observed_months) < Number(w.n) ? "Unavailable: months missing" : "Unavailable: ambiguous amounts",
  })));
}

// Complete chronological month series from the history contract with group = month. Valid only when every month came back in
// one response (total <= rows, first page, no search); otherwise { reason } and the caller shows no chart.
// The Overview line chart needs two months to draw a line (default). The History ledger is a list, so it passes { minMonths: 1, allowEmpty: true }: one returned
// month, or months that all lack a usable value, are still honest rows; nothing is added for them.
export function monthlyTrend(d, { group, search = "", page = 1, minMonths = 2, allowEmpty = false } = {}) {
  if (group !== "month") return { reason: "group" };
  if (!d || !Array.isArray(d.rows)) return { reason: "data" };
  if (search || page !== 1 || Number(d.total) > d.rows.length) return { reason: "partial" };
  const byMonth = new Map();
  for (const r of d.rows) {
    const k = String(r.month || "").slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(k) || byMonth.has(k)) return { reason: "data" };
    byMonth.set(k, r);
  }
  if (byMonth.size < minMonths || !byMonth.size) return { reason: "short" };
  const keys = [...byMonth.keys()].sort();
  const start = String(d.start_date || `${keys[0]}-01`).slice(0, 7);
  const anchorKey = String(d.anchor || "").slice(0, 7) || keys[keys.length - 1];
  const first = start < keys[0] ? start : keys[0], last = anchorKey > keys[keys.length - 1] ? anchorKey : keys[keys.length - 1];
  const months = [];
  for (let [y, m] = first.split("-").map(Number); `${y}-${String(m).padStart(2, "0")}` <= last; m === 12 ? (y++, (m = 1)) : m++) {
    const key = `${y}-${String(m).padStart(2, "0")}`;
    const r = byMonth.get(key);
    const ok = r && hasValue(r.sales_value);
    months.push({ key, state: !r ? "missing" : ok ? "ok" : "unavailable", value: ok ? Number(r.sales_value) : null, reported: r && hasValue(r.source_reported_amount) ? Number(r.source_reported_amount) : null, partial: key === anchorKey && key === last, coverage: r ? r.coverage || "" : "" });
  }
  const vals = months.filter((x) => x.value !== null).map((x) => x.value);
  if (!vals.length && !allowEmpty) return { reason: "empty" };
  return { months, hi: Math.max(0, ...vals), lo: Math.min(0, ...vals), anchor: d.anchor || null };
}

// Top rows of ONE response page, labelled page-only by the caller. Returns null with fewer than two valued rows or any negative.
export function rankedPageBars(rows, { limit = 8 } = {}) {
  const all = Array.isArray(rows) ? rows : [];
  const valued = all.filter((r) => hasValue(r.sales_value)).sort((a, b) => Number(b.sales_value) - Number(a.sales_value));
  const series = barSeries(valued.slice(0, limit).map((r) => ({ label: r.dimension_name || "Unmapped", value: r.sales_value })));
  return series ? { series, pageRows: all.length, shown: Math.min(limit, valued.length), unavailable: all.length - valued.length } : null;
}

// Facility billed value by classification scope (the installed reconciliation rows). No billed value => gap, never zero.
export function facilityBars(m) {
  if (!m || m.state !== "ok") return null;
  return barSeriesLoose(m.rows.map((r) => ({ label: r.label, value: r.billed, missing: r.missing ? "Unavailable: rows missing an amount" : "Not reported" })));
}

// ---- Data Health (R8): pure helpers over the installed coverage, refresh, attribution and facility contracts ----------------------------------------
// Nothing here scores or certifies: a day with no reported difference is never "complete", a succeeded job is never "correct", and an exactly-zero
// residual only means that measure reconciled for that scope.
export const HEALTH_VIEWS = Object.freeze([
  { id: "coverage", label: "Daily coverage", short: "Coverage", tip: "Recent daily data states, raw against mapped rows" },
  { id: "refresh", label: "Freshness", short: "Freshness", tip: "Source load times and the monthly refresh job" },
  { id: "attribution", label: "Attribution", short: "Attribution", tip: "Customer attribution coverage and reconciliation" },
  { id: "facility", label: "Facility scope", short: "Facility", tip: "Every voucher row, classified once" },
]);
export const HEALTH_VIEW_IDS = HEALTH_VIEWS.map((v) => v.id);
// Server coverage state -> the reading shown: flag (colour), kind (filter) and whether it is a problem the server reported.
export const COVERAGE_KIND = Object.freeze({
  MAPPING_COUNT_MISMATCH: { flag: "bad", kind: "mismatch" }, NO_MAPPED_ROWS: { flag: "bad", kind: "nomapped" }, MISSING_AMOUNTS: { flag: "warn", kind: "missing" },
  NO_RAW_ROWS_NOT_CERTIFIED: { flag: "none", kind: "noraw" },
});
export const COVERAGE_FILTERS = Object.freeze([
  { value: "", label: "All returned days" }, { value: "flagged", label: "Flagged by the server" }, { value: "mismatch", label: "Raw and mapped counts differ" },
  { value: "nomapped", label: "No mapped rows" }, { value: "missing", label: "Missing amounts" }, { value: "noraw", label: "No raw rows" }, { value: "recorded", label: "No difference reported" },
]);
const dayKey = (v) => String(v ?? "").slice(0, 10);
export function coverageDay(r) {
  const k = COVERAGE_KIND[r?.state] || null;
  const raw = hasValue(r?.raw_rows) ? Number(r.raw_rows) : null, mapped = hasValue(r?.mapped_rows) ? Number(r.mapped_rows) : null;
  return { ...r, date: dayKey(r?.transaction_date), flag: k ? k.flag : "", kind: k ? k.kind : "recorded", flagged: !!k && k.flag !== "none", rawMinusMapped: raw !== null && mapped !== null ? raw - mapped : null };
}
// The returned window as a calendar run: every date between the first and last returned day, dates the server did not return are "gap" (no
// observation), never zero and never success. Beyond 120 days the gaps are not drawn (the register still lists every returned day).
export function coverageCalendar(days) {
  const rows = (Array.isArray(days) ? days : []).map(coverageDay).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date)).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const counts = { returned: rows.length, flagged: rows.filter((d) => d.flagged).length, mismatch: 0, nomapped: 0, missing: 0, noraw: 0, recorded: 0, gaps: 0 };
  for (const d of rows) counts[d.kind]++;
  if (!rows.length) return { cells: [], counts, rows };
  const t = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
  const span = Math.round((t(rows[rows.length - 1].date) - t(rows[0].date)) / 864e5) + 1;
  const by = new Map(rows.map((d) => [d.date, d]));
  const cells = [];
  if (span > 120) rows.forEach((d) => cells.push({ type: "day", date: d.date, day: d }));
  else for (let i = 0; i < span; i++) { const iso = new Date(t(rows[0].date) + i * 864e5).toISOString().slice(0, 10); const d = by.get(iso); if (d) cells.push({ type: "day", date: iso, day: d }); else { cells.push({ type: "gap", date: iso }); counts.gaps++; } }
  return { cells, counts, rows };
}
export function coverageFilter(days, { kind = "", search = "" } = {}) {
  const q = String(search || "").trim().toLowerCase();
  const m = (d) => (!kind || (kind === "flagged" ? d.flagged : d.kind === kind));
  const text = (d) => [d.date, d.transaction_date, d.latest_job_status, d.state].filter(Boolean).join(" ").toLowerCase();
  return (Array.isArray(days) ? days : []).map(coverageDay).filter((d) => m(d) && (!q || text(d).includes(q) || fmtDayWords(d.date).includes(q))).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}
const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const fmtDayWords = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${Number(iso.slice(8))} ${MON[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)} ${iso.slice(8)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}` : "");
// Refresh chronology: the server's own timestamps placed on one time axis. Order only; no cause, SLA or "up to date" claim. A timestamp the server
// did not give is listed as unavailable, never placed.
export function refreshChronology(d) {
  if (!d || typeof d !== "object") return { state: "missing", events: [], unavailable: [] };
  const job = d.refresh_job && typeof d.refresh_job === "object" ? d.refresh_job : {};
  const spec = [["monthly", "Monthly source loaded", d.monthly_source_max_inserted_at], ["daily", "Daily source loaded", d.daily_source_max_inserted_at], ["jobStart", "Refresh job started", job.last_started_at], ["jobEnd", "Refresh job finished", job.last_finished_at]];
  const ev = [], un = [];
  for (const [key, label, v] of spec) { const n = v ? Date.parse(v) : NaN; if (Number.isFinite(n)) ev.push({ key, label, at: v, ms: n }); else un.push({ key, label }); }
  ev.sort((a, b) => a.ms - b.ms || (a.key < b.key ? -1 : 1));
  const lo = ev.length ? ev[0].ms : 0, hi = ev.length ? ev[ev.length - 1].ms : 0;
  return { state: "ok", events: ev.map((e) => ({ ...e, pct: hi > lo ? ((e.ms - lo) / (hi - lo)) * 100 : 50 })), unavailable: un, spanMs: hi - lo };
}
// Job reading as separate chips: the last run, and whether the schedule is active. Running, succeeded, failed, unavailable and inactive stay apart.
export function refreshStateChips(job) {
  if (!job || job.state === "missing" || job.state === "unavailable") return [{ key: "unavailable", label: "Status unavailable", tone: "na" }];
  const run = job.status === "succeeded" ? { key: "succeeded", tone: "ok" } : job.status === "failed" ? { key: "failed", tone: "bad" } : ["running", "starting", "connecting", "sending"].includes(job.status) ? { key: "running", tone: "info" } : { key: "other", tone: "warn" };
  const out = [{ ...run, label: job.label }];
  if (job.active === false || job.status === "DISABLED") out.push({ key: "inactive", label: "Schedule inactive", tone: "warn" });
  else if (job.active === true) out.push({ key: "active", label: "Schedule active", tone: "plain" });
  return out;
}
// Reconciliation: the five coverage ratios and the four residuals, each in its own state. Undefined (null) is never zero or 100.
export function reconciliationModel(p) {
  if (!p || typeof p !== "object") return null;
  const cov = p.coverage_pct && typeof p.coverage_pct === "object" ? p.coverage_pct : {};
  const at = p.attribution && typeof p.attribution === "object" ? p.attribution : {};
  const ratios = Object.keys(COVERAGE_PCT_LABELS).map((k) => ({ key: k, label: COVERAGE_PCT_LABELS[k], pct: hasValue(cov[k]) ? Number(cov[k]) : null }));
  const abs = { absolute_sales_attributed: at.attributed_absolute, absolute_sales_mapped: at.mapped_absolute, absolute_sales_classified: at.classified_absolute };
  ratios.forEach((r) => { r.abs = hasValue(abs[r.key]) ? Number(abs[r.key]) : null; });
  const rs = p.residual && typeof p.residual === "object" ? p.residual : {};
  const residuals = Object.keys(RESIDUAL_LABELS).map((k) => ({ key: k, label: RESIDUAL_LABELS[k], state: residualState(rs[k]), value: hasValue(rs[k]) ? Number(rs[k]) : null }));
  return { ratios, residuals, nonzero: residuals.filter((r) => r.state === "residual").length, unknown: residuals.filter((r) => r.state === "unknown").length };
}
// Facility rows as one disjoint segmented bar (each voucher row is classified once, so the scopes add up). The independent unresolved-godown
// count is never added to it.
export function facilitySegments(m) {
  if (!m || m.state !== "ok") return null;
  return segmentSeries(m.rows.filter((r) => r.recorded !== null && r.recorded > 0).map((r) => ({ key: r.scope, label: r.label, value: r.recorded })));
}

// A subset drawn inside its parent: only when both are real counts and subset <= total (so it can never read as additive).
export function subsetShare(total, subset) {
  if (!hasValue(total) || !hasValue(subset)) return null;
  const t = Number(total), s = Number(subset);
  return t > 0 && s >= 0 && s <= t ? { total: t, subset: s, pct: Math.round((s / t) * 100) } : null;
}

// Disjoint counts as one stacked bar. Every segment keeps its own text; zero-width segments are omitted from the bar only.
export function segmentSeries(items) {
  const rows = (items || []).filter((i) => i && hasValue(i.value)).map((i) => ({ key: i.key, label: i.label, value: Number(i.value) }));
  if (rows.length < 2 || rows.some((r) => r.value < 0)) return null;
  const total = rows.reduce((a, r) => a + r.value, 0);
  return total > 0 ? { total, rows: rows.map((r) => ({ ...r, pct: (r.value / total) * 100 })) } : null;
}

// Management alerts: counts of checks per state. UNAVAILABLE is its own segment and never merges into CLEAR.
export function alertSegments(items) {
  const list = Array.isArray(items) ? items : [];
  const n = (s) => list.filter((a) => a.state === s).length;
  return list.length ? segmentSeries([{ key: "REVIEW", label: "Needs review", value: n("REVIEW") }, { key: "CLEAR", label: "No findings", value: n("CLEAR") }, { key: "UNAVAILABLE", label: "Unavailable", value: n("UNAVAILABLE") }]) : null;
}

// Finished-goods months-of-stock statuses (disjoint server statuses). The remainder is SKUs minus the listed statuses.
export function fgStatusSegments(s) {
  if (!s || !["sku_count", "zero_stock_sku_count", "below_1_month_cover_count", "above_6_month_cover_count"].every((k) => hasValue(s[k]))) return null;
  const listed = Number(s.zero_stock_sku_count) + Number(s.below_1_month_cover_count) + Number(s.above_6_month_cover_count);
  const rest = Number(s.sku_count) - listed;
  if (rest < 0) return null;
  return segmentSeries([{ key: "ZERO", label: "Zero stock", value: s.zero_stock_sku_count }, { key: "LOW", label: "Below 1 month", value: s.below_1_month_cover_count }, { key: "HIGH", label: "Above 6 months", value: s.above_6_month_cover_count }, { key: "OTHER", label: "Other statuses", value: rest }]);
}

// Overview: known manufacturing-inventory value vs finished-goods value. Different valuation bases; never summed.
export function materialFgBars(row, materialsKnownValue) {
  if (!row) return null;
  // Materials come from the canonical inventory summary (known value), never the legacy snapshot field.
  return barSeriesLoose([{ label: "Materials (canonical known value)", value: materialsKnownValue, missing: "Unavailable" }, { label: "Finished goods", value: row.fg_inventory_value_overall, missing: "Unavailable" }]);
}

// ---------------------------------------------------------------------------------------------------------------------
// R5 maturity: incremental (infinite-scroll) retrieval, record cards and loaded-scope export. Pure helpers; no I/O.
// ---------------------------------------------------------------------------------------------------------------------
// Append a chunk by true row identity. A row whose key is already held is dropped; a chunk that adds nothing is terminal
// (this is what stops a server that repeats a page from looping the scroll sentinel).
export function mergeRows(existing, incoming, keyOf) {
  const seen = new Set(existing.map(keyOf));
  const fresh = [];
  for (const r of incoming || []) { const k = keyOf(r); if (!seen.has(k)) { seen.add(k); fresh.push(r); } }
  return { rows: existing.concat(fresh), added: fresh.length };
}
// Terminal when everything the server reported is held, the chunk was short, or nothing new arrived.
export function listIsDone({ held, total, chunk, size, added }) {
  return added === 0 || chunk < size || (hasValue(total) && held >= Number(total));
}
// Export scope for exactly the rows loaded so far; never claims the whole dataset.
export function exportLoadedScopeLine({ title, rowsLoaded, total, anchor, filters = [], note = "" }) {
  const t = total === null || total === undefined || total === "" || !Number.isFinite(Number(total)) ? null : Number(total);
  return [
    `Executive Intelligence ${title}`,
    `LOADED ROWS ONLY: ${rowsLoaded} row${rowsLoaded === 1 ? "" : "s"} loaded so far by scrolling; not the whole dataset unless every row was loaded`,
    t === null ? "total rows unknown" : `${t} rows match the filters`,
    t === null ? "has_more unknown" : `has_more=${rowsLoaded < t}`,
    anchor ? `anchor ${anchor}` : "",
    filters.length ? `filters: ${filters.join("; ")}` : "filters: none",
    note,
    "import coverage not independently verified",
  ].filter(Boolean).join(" | ");
}
// Compact record card from a rendered record: spec items are header labels (or column indexes). Every field is also returned so the
// detail view can show the complete record.
export function recordCardModel(labels, texts, spec) {
  const at = (s) => (typeof s === "number" ? s : labels.indexOf(s));
  const val = (s) => { const i = at(s); return i >= 0 && i < texts.length ? texts[i] : null; };
  const present = (v) => v !== null && v !== "" && v !== "-";
  return {
    title: val(spec.title) || "Record",
    sub: (spec.sub || []).map(val).filter(present),
    measure: at(spec.measure) >= 0 ? { label: labels[at(spec.measure)], value: val(spec.measure) } : null,
    chips: (spec.chips || []).filter((s) => at(s) >= 0).map((s) => ({ label: labels[at(s)], value: val(s) })),
    status: spec.status && present(val(spec.status)) ? val(spec.status) : "",
    fields: labels.map((l, i) => ({ label: l, value: texts[i] ?? "" })),
  };
}
// Relative magnitude for an inline data bar (0..100, null when not drawable). Negatives and missing values are never drawn as bars.
export function inlineBarPct(value, max) {
  return hasValue(value) && Number(value) >= 0 && Number(max) > 0 ? (Number(value) === 0 ? 0 : Math.max(2, Math.round((Number(value) / Number(max)) * 100))) : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Finance ageing (R8.17): pure rules shared by the settings dialog, the bill dialog and the parity fixtures. They mirror the server rule in
// docs/executive-intelligence-r2/FINANCE_AGEING_SERVER_SPEC.md and the installed get_mis_finance_ageing_* contracts.
// ---------------------------------------------------------------------------------------------------------------------
export const AGE_MAX_BOUNDS = 5;
export const ageLabels = (bounds) => bounds.map((v, i) => `${i ? bounds[i - 1] + 1 : 0}–${v}`).concat([`Over ${bounds[bounds.length - 1]}`]);
export function parseAgeBounds(text) {
  const parts = String(text || "").split(/[\s,;]+/).filter(Boolean);
  if (!parts.length || parts.length > AGE_MAX_BOUNDS) return { error: `Enter 1 to ${AGE_MAX_BOUNDS} day limits, for example 30, 60, 90.` };
  const nums = parts.map(Number);
  if (nums.some((n) => !Number.isInteger(n) || n < 1 || n > 3650)) return { error: "Day limits must be whole numbers from 1 to 3650." };
  for (let i = 1; i < nums.length; i++) if (nums[i] <= nums[i - 1]) return { error: "Day limits must increase from left to right." };
  return { bounds: nums };
}
export function parseAgeInt(text) {
  const t = String(text ?? "").trim();
  if (t === "") return { value: null };
  const n = Number(t);
  return Number.isInteger(n) && n >= 0 && n <= 36500 ? { value: n } : { error: "Age limits must be whole numbers of days, zero or more." };
}
const AGE_MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
// D-Mon-YY / D-Mon-YYYY (English month abbreviations; two-digit years are 2000+). An impossible calendar date (31-Feb-26) is NOT a date.
export function parseBillDate(text) {
  const m = /^\s*(\d{1,2})-([A-Za-z]{3})-(\d{2}|\d{4})\s*$/.exec(String(text || ""));
  if (!m || !(m[2].toLowerCase() in AGE_MONTHS)) return null;
  const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const mo = AGE_MONTHS[m[2].toLowerCase()], day = Number(m[1]);
  const d = new Date(Date.UTC(y, mo, day));
  return d.getUTCFullYear() === y && d.getUTCMonth() === mo && d.getUTCDate() === day ? d.getTime() : null;
}
export function billAge(text, asOfISO) {
  const d = parseBillDate(text);
  const a = Date.parse(asOfISO);
  return d === null || !Number.isFinite(a) ? null : Math.round((a - d) / 86400000);
}
// Band 0 holds age <= first limit (including bills dated after the as-of date); the last band holds everything older than the last limit.
export const ageBandIndex = (age, bounds) => { if (age === null) return -1; const i = bounds.findIndex((b) => age <= b); return i < 0 ? bounds.length : i; };
// A line without a bill reference, or an explicit on-account marker, has no bill to age: it is undated.
export const isUnreferencedBill = (ref) => { const t = String(ref ?? "").trim(); return t === "" || /^on[\s-]*account\b/i.test(t); };
// Ages one party's bills exactly as the server does: undated bills (bad/missing date, no reference or on-account) survive any age range;
// dated bills outside [min, max] (inclusive) are dropped; the surviving signed amounts are oriented by the sign of their NET (a net of zero keeps
// the sign as is), independently per party; oriented amounts are banded. Individual bills are never forced to absolute values.
export function ageBillsForParty(bills, { asOf, bounds, min = null, max = null }) {
  const aged = (bills || []).map((b) => {
    const amount = Number(b.outstanding_amount_tally_value);
    const age = isUnreferencedBill(b.bill_ref) ? null : billAge(b.bill_date_text, asOf);
    return { ...b, amount: Number.isFinite(amount) ? amount : 0, age };
  });
  const kept = aged.filter((b) => b.age === null || ((min === null || b.age >= min) && (max === null || b.age <= max)));
  const net = kept.reduce((a, b) => a + b.amount, 0);
  const orient = net < 0 ? -1 : 1;
  const bands = bounds.concat([0]).map(() => ({ amount: 0, count: 0 }));
  const undated = { amount: 0, count: 0 };
  const rows = kept.map((b) => {
    const oriented = b.amount * orient;
    const band = b.age === null ? -1 : ageBandIndex(b.age, bounds);
    if (band < 0) { undated.amount += oriented; undated.count += 1; } else { bands[band].amount += oriented; bands[band].count += 1; }
    return { ...b, oriented, band };
  });
  rows.sort((x, y) => (y.age ?? -Infinity) - (x.age ?? -Infinity));
  return { net, orient, bands, undated, rows };
}

// ---------------------------------------------------------------------------------------------------------------------
// Sales Performance R8 information architecture (pure, DOM-free; covered by sales-performance-r8.test.mjs).
// Six views in two groups. Every view maps onto an installed ei_sales_* contract; nothing here adds a request or a permission.
// ---------------------------------------------------------------------------------------------------------------------
export const SALES_VIEWS = Object.freeze([
  { id: "summary", label: "Summary", group: "Analyse", purpose: "Month to date, comparisons, trailing months" },
  { id: "products", label: "Products", group: "Analyse", purpose: "Product ranking, filters and complete export" },
  { id: "history", label: "History", group: "Analyse", purpose: "Monthly series and groupings" },
  { id: "territory", label: "Territory", group: "Analyse", purpose: "Assigned and selling geography, growth, contribution" },
  { id: "exceptions", label: "Exceptions", group: "Review", purpose: "SKUs needing attention" },
  { id: "health", label: "Data Health", group: "Review", purpose: "Attribution, coverage, refresh, reconciliation" },
]);
export const DEFAULT_SALES_VIEW = "summary";
// Pre-R8 routes keep working: the six legacy sub-views map onto their new homes (facility and coverage open their Data Health section).
export const SALES_VIEW_ALIASES = Object.freeze({ overview: "summary", mtd: "products", facility: "health", coverage: "health", "data-health": "health" });
export const HEALTH_SECTIONS = Object.freeze(["attribution", "refresh", "coverage", "facility"]);
export function salesRoute(hash) {
  const parts = String(hash || "").replace(/^#/, "").split("?")[0].trim().toLowerCase().split("/").filter(Boolean);
  if (parts[0] !== "sales") return null;
  const raw = parts[1] || "";
  const view = SALES_VIEWS.some((v) => v.id === raw) ? raw : SALES_VIEW_ALIASES[raw] || null;
  const legacySection = raw === "facility" || raw === "coverage" ? raw : null;
  const named = HEALTH_SECTIONS.includes(parts[2]) ? parts[2] : null;
  return { view, section: view === "health" ? legacySection || named : null };
}
export const salesHash = (view, section = null) => `#sales/${view}${section ? `/${section}` : ""}`;
export const salesViewList = (isExecutive = true) => SALES_VIEWS.filter((v) => !v.executiveOnly || isExecutive);

// Which filters each view's installed contract can honour. A filter that is set but not honoured is DISCLOSED on the view; it is never
// simulated in the browser. (ei_sales_comparison/window/history take anchor, region, godown, product, sku, active-only and the four
// hierarchy ids; ei_sales_exceptions has no active-only or item; coverage/facility take only an anchor; the product page takes none.)
export const SALES_FILTER_FIELDS = Object.freeze({ anchor: "As-of date", region: "Region", godown: "Godown", hier: "Product hierarchy", active: "Active SKUs only", item: "Product or SKU", assigned: "Assigned classification", exc: "Eligibility or activity" });
const ALL_FILTERS = ["anchor", "region", "godown", "hier", "active", "item"];
export const SALES_FILTER_SUPPORT = Object.freeze({
  summary: ["anchor"], products: ["anchor", "region", "godown", "hier", "active"], history: ALL_FILTERS, territory: [...ALL_FILTERS, "assigned"],
  exceptions: ["anchor", "region", "godown", "hier", "exc"], health: ["anchor"],
});
export function salesFilterDisclosure(view, active) {
  const ok = SALES_FILTER_SUPPORT[view] || [];
  return Object.keys(SALES_FILTER_FIELDS).filter((k) => active && active[k] && !ok.includes(k)).map((k) => SALES_FILTER_FIELDS[k]);
}

// Analytical grouping is separate from presentation layout. p_group is derived in exactly one place.
export const HISTORY_DIMENSIONS = Object.freeze([
  ["month", "All sales"], ["category", "Category"], ["subcategory", "Subcategory"], ["group", "Group"], ["subgroup", "Subgroup"], ["product", "Product"], ["sku", "SKU"],
].map(([value, label]) => ({ value, label })));
export const TERRITORY_DIMENSIONS = Object.freeze([["region", "Region"], ["godown", "Selling godown"]].map(([value, label]) => ({ value, label })));
export const HISTORY_LAYOUTS = Object.freeze([["ranked", "Ranked totals"], ["monthly", "By month, list"], ["grid", "By month, grid"]].map(([value, label]) => ({ value, label })));
export const layoutsFor = (dim) => (dim === "month" ? ["chart"] : HISTORY_LAYOUTS.map((l) => l.value));
export const normalizeLayout = (dim, layout) => (dim === "month" ? "chart" : HISTORY_LAYOUTS.some((l) => l.value === layout) ? layout : "ranked");
export function historyGroupArg(dim, layout) {
  if (dim === "month") return "month";
  return normalizeLayout(dim, layout) === "ranked" ? dim : `${dim}_month`;
}

// ---- monetary axis for the History line chart ------------------------------------------------------------------------
// Round tick values over [lo, hi]. Handles a constant or single value, negatives and very large magnitudes.
export function niceScale(lo, hi, target = 4) {
  let a = Number(lo), b = Number(hi);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  if (a > b) [a, b] = [b, a];
  if (!(b - a > 0)) { const pad = Math.abs(b) * 0.1 || 1; a -= pad; b += pad; }
  const rough = (b - a) / Math.max(1, target);
  const mag = 10 ** Math.floor(Math.log10(rough));
  const n = rough / mag;
  const step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
  const min = Math.floor(a / step + 1e-9) * step, max = Math.ceil(b / step - 1e-9) * step;
  const ticks = [];
  for (let v = min, i = 0; v <= max + step / 2 && i < 12; v += step, i++) ticks.push(Number(v.toPrecision(12)));
  return { min: ticks[0], max: ticks[ticks.length - 1], step, ticks };
}
// Axis tick text in lakh/crore (the module's INR convention); full precision stays in tooltips, summary tiles and the text list.
export function formatAxisINR(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return "";
  const sign = n < 0 ? "\u2212" : "";
  const a = Math.abs(n);
  const trim = (x) => String(Number(x.toFixed(2)));
  if (a >= 1e7) return `${sign}\u20B9${trim(a / 1e7)} Cr`;
  if (a >= 1e5) return `${sign}\u20B9${trim(a / 1e5)} L`;
  if (a >= 1e3) return `${sign}\u20B9${trim(a / 1e3)} K`;
  return `${sign}\u20B9${trim(a)}`;
}
// Chart geometry independent of the DOM: scale, baseline disclosure, label thinning, runs of valued months.
export function lineChartModel(trend, { width = 600, minLabelPx = 30 } = {}) {
  if (!trend || !Array.isArray(trend.months) || !trend.months.length) return null;
  const vals = trend.months.filter((m) => m.state === "ok").map((m) => m.value);
  if (!vals.length) return null;
  const lo = Math.min(...vals), hi = Math.max(...vals);
  // Zero joins the domain when it is a natural neighbour (all non-negative and the low is under 40% of the high) or the series crosses zero.
  const includeZero = lo < 0 || hi < 0 || (lo >= 0 && lo <= hi * 0.4);
  const scale = niceScale(includeZero ? Math.min(0, lo) : lo, includeZero ? Math.max(0, hi) : hi, 4);
  const n = trend.months.length;
  const labelStep = Math.max(1, Math.ceil(minLabelPx / Math.max(1, width / n)));
  const runs = [];
  let cur = [];
  trend.months.forEach((m, i) => { if (m.state === "ok") cur.push(i); else { if (cur.length) runs.push(cur); cur = []; } });
  if (cur.length) runs.push(cur);
  return { scale, baselineNonZero: scale.min > 0, labelStep, runs, single: vals.length === 1, valued: vals.length, gaps: n - vals.length };
}

// ---------------------------------------------------------------------------------------------------------------------
// Territory (ei_sales_territory) and the complete-export contracts. Pure rules only: the server calculates every measure, growth,
// contribution and coverage figure; nothing here aggregates, resolves identities or fills a missing value.
// ---------------------------------------------------------------------------------------------------------------------
export const TERRITORY_GROUPS = Object.freeze([
  ["region", "Assigned region", "assigned"], ["assigned_godown", "Assigned godown", "assigned"], ["state", "State / UT", "assigned"], ["district", "District", "assigned"],
  ["area", "Area", "assigned"], ["debtor_type", "Debtor type", "assigned"], ["selling_region", "Selling region", "selling"], ["selling_godown", "Selling godown", "selling"],
  ["category", "Category", "product"], ["subcategory", "Subcategory", "product"], ["group", "Group", "product"], ["subgroup", "Subgroup", "product"],
  ["product", "Product", "product"], ["sku", "SKU", "product"], ["month", "Month (current period)", "time"],
].map(([value, label, kind]) => ({ value, label, kind })));
export const TERRITORY_PERIODS = Object.freeze([["mtd", "Month to date"], ["ytd", "Year to date"], ["rolling_12", "Rolling 12 months"], ["custom", "Custom dates"]].map(([value, label]) => ({ value, label })));
export const PRODUCT_SORTS = Object.freeze([{ value: "value_desc", label: "Highest value" }, { value: "value_asc", label: "Lowest value" }, { value: "name", label: "Name" }]);
// Classification groupings (server-resolved by canonical ids): ei_sales_territory returns category/subcategory/group/subgroup ids and names plus
// classification_path on each such row. The browser only reads these; it never rebuilds a hierarchy from lookup lists or matches names.
export const CLASS_GROUPS = Object.freeze(["category", "subcategory", "group", "subgroup"]);
export const isClassGroup = (g) => CLASS_GROUPS.includes(g);
export const classPath = (r) => (r && typeof r.classification_path === "string" ? r.classification_path.trim() : "");
// Display parts of a row label: the parents (muted prefix, ends with its separator) and the row's own name. When the server path does not end with the
// label, or there is no path, no prefix is shown and the existing label stands: the hierarchy is unavailable, never guessed.
export function classLabelParts(r) {
  const label = r && r.label !== null && r.label !== undefined ? String(r.label) : "";
  const path = classPath(r);
  if (!path || !label || path === label || !path.endsWith(label)) return { prefix: "", name: label, path: path || "" };
  return { prefix: path.slice(0, path.length - label.length), name: label, path };
}
export const CLASS_EXPORT_COLUMNS = Object.freeze([["Classification path", "classification_path"], ["Category", "category_name"], ["Subcategory", "subcategory_name"], ["Group", "group_name"], ["Subgroup", "subgroup_name"]]);
export const territoryGroupKind = (g) => (TERRITORY_GROUPS.find((x) => x.value === g) || {}).kind || "";
// Assigned-classification filter keys, in cascade order. A change clears only what depends on it (as the Debtor classification contract).
export const ASSIGNED_KEYS = Object.freeze(["region", "assigned_godown", "state", "district", "area", "debtor_type"]);
const ASSIGNED_DEPENDENTS = { region: ["assigned_godown", "state", "district", "area"], assigned_godown: ["district", "area"], state: ["district", "area"], district: ["area"] };
export const emptyAssigned = () => Object.fromEntries(ASSIGNED_KEYS.map((k) => [k, ""]));
const sameId = (a, b) => String(a) === String(b);
// Options per level from the canonical lookups of ei_sales_territory (regions, godowns[region_id], states[region_id], districts[state_id],
// areas[district_id], debtor_types, godown_districts[godown_id, district_id]). District needs a State and is narrowed by the Godown's
// coverage edges when one is chosen; Area needs a District. Debtor Type is independent.
export function assignedOptions(dims, sel, key) {
  const d = dims || {};
  const list = (n) => (Array.isArray(d[n]) ? d[n] : []);
  if (key === "region") return list("regions");
  if (key === "debtor_type") return list("debtor_types");
  if (key === "assigned_godown") return list("godowns").filter((g) => !sel.region || sameId(g.region_id, sel.region));
  if (key === "state") return list("states").filter((r) => !sel.region || sameId(r.region_id, sel.region));
  if (key === "district") {
    if (!sel.state) return [];
    const covered = sel.assigned_godown ? new Set(list("godown_districts").filter((e) => sameId(e.godown_id, sel.assigned_godown)).map((e) => String(e.district_id))) : null;
    return list("districts").filter((r) => sameId(r.state_id, sel.state) && (!covered || covered.has(String(r.id))));
  }
  if (key === "area") return sel.district ? list("areas").filter((r) => sameId(r.district_id, sel.district)) : [];
  return [];
}
export const ASSIGNED_LABELS = Object.freeze({ region: "Assigned region", assigned_godown: "Assigned godown", state: "State / UT", district: "District", area: "Area", debtor_type: "Debtor type" });
export function reconcileAssigned(dims, sel, changedKey = null) {
  const next = { ...emptyAssigned(), ...sel };
  const cleared = [];
  if (changedKey) for (const k of ASSIGNED_DEPENDENTS[changedKey] || []) if (next[k]) { next[k] = ""; cleared.push(k); }
  if (dims) for (const k of ASSIGNED_KEYS) if (next[k] && !assignedOptions(dims, next, k).some((r) => sameId(r.id, next[k]))) { next[k] = ""; cleared.push(k); }
  return { sel: next, cleared };
}
const posInt = (v) => { const n = Number(v); return v !== "" && v != null && Number.isInteger(n) && n > 0 ? n : null; };
// p_filters: only keys with a positive integer id; unused keys are omitted. active_only is sent only when set.
export function territoryFilters({ assigned = {}, sellingRegion = "", sellingGodown = "", hier = {}, product = "", sku = "", activeOnly = false } = {}) {
  const f = {};
  const put = (k, v) => { const n = posInt(v); if (n !== null) f[k] = n; };
  ASSIGNED_KEYS.forEach((k) => put(k, assigned[k]));
  put("selling_region", sellingRegion); put("selling_godown", sellingGodown);
  for (const l of HIERARCHY_LEVELS) put(l.key, hier[l.key]);
  put("product", product); put("sku", sku);
  if (activeOnly) f.active_only = true;
  return f;
}
// Request arguments for one ei_sales_territory call; returns null when a custom window is incomplete (nothing is requested).
export function territoryArgs({ group = "region", period = "mtd", from = "", to = "", anchor = "", filters = {}, sort = "value_desc", search = "", limit = 50, offset = 0, exportAll = false, dimensions = false } = {}) {
  const custom = period === "custom";
  if (custom && (!from || !to || from > to)) return null;
  const a = { p_group: group, p_period: period, p_filters: filters, p_sort: sort, p_limit: limit, p_offset: offset, p_export: !!exportAll, p_include_dimensions: !!dimensions };
  if (custom) { a.p_from = from; a.p_to = to; } else if (anchor) a.p_to = anchor;
  if (search) a.p_search = search;
  return a;
}
export const ATTRIBUTION_STATUS_LABELS = Object.freeze({
  ATTRIBUTION_UNAVAILABLE: "Attribution unavailable", IDENTITY_MISSING: "Customer identity missing", IDENTITY_UNMAPPED: "Customer not mapped", ALIAS_INACTIVE: "Alias inactive",
  CLASSIFICATION_MISSING: "Classification missing", CLASSIFICATION_INVALID: "Classification invalid", KYC_INCOMPLETE: "KYC incomplete", CLASSIFIED: "Classified",
});
export const ATTRIBUTION_STATUS_ORDER = Object.freeze(["CLASSIFIED", "KYC_INCOMPLETE", "CLASSIFICATION_MISSING", "CLASSIFICATION_INVALID", "IDENTITY_UNMAPPED", "ALIAS_INACTIVE", "IDENTITY_MISSING", "ATTRIBUTION_UNAVAILABLE"]);
export const COVERAGE_PCT_LABELS = Object.freeze({
  parents_attributed: "Sales rows attributed to a customer", source_ledgers_mapped: "Source ledgers mapped to a customer", absolute_sales_attributed: "Absolute sales attributed",
  absolute_sales_mapped: "Absolute sales mapped to a customer", absolute_sales_classified: "Absolute sales classified",
});
export const RESIDUAL_LABELS = Object.freeze({ sales_value: "Sales value", actual_packages: "Actual packages", billed_packages: "Billed packages", absolute_sales_value: "Absolute sales value" });
// A residual is exactly zero (reconciled), non-zero (shown signed, never hidden) or null (unknown, never read as zero).
export const residualState = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? "unknown" : Number(v) === 0 ? "reconciled" : "residual");
export const EXPORT_CAP = 20000;
// Context line for a complete (server-side) export. LIMIT_EXCEEDED yields no rows and is reported, never silently truncated.
export function exportCompleteScopeLine({ title, rows, total, exportScope, anchor, period = "", group = "", sort = "", filters = [], note = "" }) {
  return [
    `Executive Intelligence ${title}`,
    `COMPLETE FILTERED EXPORT: ${rows} row${rows === 1 ? "" : "s"}${total === null || total === undefined ? "" : ` of ${total} matching`}; scope ${exportScope || "ALL_FILTERED"}; row cap ${EXPORT_CAP}`,
    anchor ? `anchor ${anchor}` : "", period ? `period ${period}` : "", group ? `group ${group}` : "", sort ? `order ${sort}` : "",
    filters.length ? `filters: ${filters.join("; ")}` : "filters: none", note, "import coverage not independently verified",
  ].filter(Boolean).join(" | ");
}

// ---------------------------------------------------------------------------------------------------------------------
// Sales Intelligence analytics (pure, DOM-free; covered by sales-intelligence-analytics.test.mjs).
// Presentation rules over server results only: ranking by a returned measure, thresholds, labelling. The server calculates every value,
// growth, contribution and coverage figure; nothing here aggregates financial values, resolves identities or fills a missing observation.
// A missing observation is excluded and counted; it is never read as zero. Every ordering is deterministic (value, then label, then key).
// ---------------------------------------------------------------------------------------------------------------------
export const LB_DIMENSIONS = Object.freeze([["product", "Product"], ["category", "Category"], ["subcategory", "Subcategory"], ["group", "Group"], ["subgroup", "Subgroup"], ["selling_region", "Selling region"], ["selling_godown", "Selling godown"]].map(([value, label]) => ({ value, label })));
export const LB_PERIODS = Object.freeze([["mtd", "Month to date"], ["ytd", "Year to date"], ["rolling_12", "Rolling 12 months"]].map(([value, label]) => ({ value, label })));
export const LB_SIZES = Object.freeze([5, 10, 20, 50]);
// metric: how a row is read. `server` marks the one metric the server ranks (p_sort); the others rank only over the full ALL_FILTERED set.
export const LB_METRICS = Object.freeze([
  { value: "value", label: "Sales value", kind: "money", server: true, read: (r) => numOrNull(r?.current?.sales_value), basis: "current" },
  { value: "growth_pre", label: "Growth vs preceding period", kind: "pct", read: (r) => numOrNull(r?.preceding_growth_pct), basis: "preceding" },
  { value: "growth_ya", label: "Growth vs year ago", kind: "pct", read: (r) => numOrNull(r?.year_ago_growth_pct), basis: "year_ago" },
  { value: "delta_pre", label: "Change vs preceding period", kind: "money", read: (r) => numOrNull(r?.preceding_delta), basis: "preceding" },
  { value: "delta_ya", label: "Change vs year ago", kind: "money", read: (r) => numOrNull(r?.year_ago_delta), basis: "year_ago" },
  { value: "contribution", label: "Contribution to eligible sales", kind: "pct", read: (r) => numOrNull(r?.contribution_pct), basis: "current" },
]);
function numOrNull(v) { return hasValue(v) ? Number(v) : null; }
export const lbMetric = (v) => LB_METRICS.find((m) => m.value === v) || LB_METRICS[0];
export const lbIsServerRanked = (metric) => !!lbMetric(metric).server;
// A set is complete only when the server says it returned every matching group (ALL_FILTERED, within the cap) and the rows match the total.
export function isCompleteSet(d) {
  if (!d || !Array.isArray(d.rows)) return false;
  return d.export_scope === "ALL_FILTERED" && d.has_more !== true && (!hasValue(d.total) || d.rows.length === Number(d.total));
}
export const isLimitExceeded = (d) => !!d && d.export_scope === "LIMIT_EXCEEDED";
const cmpText = (a, b) => (a < b ? -1 : a > b ? 1 : 0); // code-unit order: deterministic, locale independent
const rowText = (r) => String(r?.label ?? "");
const rowKey = (r) => String(r?.key ?? "");
// Top/Bottom N by one metric. Rows without an observation for the metric, and the unresolved (null key) group, are excluded and counted.
export function rankRows(rows, metric, { direction = "top", n = 10 } = {}) {
  const m = lbMetric(metric);
  const list = Array.isArray(rows) ? rows : [];
  const unresolved = list.filter((r) => r && (r.key === null || r.key === undefined)).length;
  const named = list.filter((r) => r && r.key !== null && r.key !== undefined);
  const valued = named.map((r) => ({ r, v: m.read(r) })).filter((x) => x.v !== null);
  const sign = direction === "bottom" ? 1 : -1;
  valued.sort((a, b) => sign * (a.v - b.v) || cmpText(rowText(a.r), rowText(b.r)) || cmpText(rowKey(a.r), rowKey(b.r)));
  const size = Math.max(1, Math.trunc(Number(n)) || 10);
  return { ranked: valued.slice(0, size).map((x, i) => ({ rank: i + 1, value: x.v, row: x.r })), eligible: valued.length, excluded: named.length - valued.length, unresolved, rows: list.length };
}
// Concentration: share of the eligible scope held by the K largest groups by signed current value. Valid only over a complete set whose top K
// all carry the server's contribution; otherwise null (undefined denominator or incomplete set), never an estimate.
export function concentration(rows, { k = 5, complete = true } = {}) {
  if (!complete) return null;
  const named = (Array.isArray(rows) ? rows : []).filter((r) => r && r.key !== null && r.key !== undefined && hasValue(r.current?.sales_value));
  named.sort((a, b) => Number(b.current.sales_value) - Number(a.current.sales_value) || cmpText(rowText(a), rowText(b)) || cmpText(rowKey(a), rowKey(b)));
  const top = named.slice(0, k);
  if (!top.length || top.some((r) => !hasValue(r.contribution_pct))) return null;
  return { k: top.length, pct: top.reduce((s, r) => s + Number(r.contribution_pct), 0), names: top.map((r) => r.label) };
}
// Growth/contribution quadrant with explicit thresholds. Missing growth (no positive baseline) or missing contribution is excluded and explained.
export const QUADRANT_DEFAULTS = Object.freeze({ growthPct: 0, sharePct: 2 });
export const QUADRANT_CELLS = Object.freeze([
  { key: "lead", label: "Larger share, growing", note: "At or above both thresholds" },
  { key: "slow", label: "Larger share, not growing", note: "Share at or above its threshold; growth below its threshold" },
  { key: "emerging", label: "Smaller share, growing", note: "Growth at or above its threshold; share below its threshold" },
  { key: "watch", label: "Smaller share, not growing", note: "Below both thresholds" },
]);
export function quadrantModel(rows, { basis = "year_ago", growthPct = QUADRANT_DEFAULTS.growthPct, sharePct = QUADRANT_DEFAULTS.sharePct } = {}) {
  const g = basis === "preceding" ? "preceding_growth_pct" : "year_ago_growth_pct";
  const cells = { lead: [], slow: [], emerging: [], watch: [] };
  const excluded = { noGrowth: 0, noContribution: 0, unresolved: 0 };
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r) continue;
    if (r.key === null || r.key === undefined) { excluded.unresolved++; continue; }
    if (!hasValue(r[g])) { excluded.noGrowth++; continue; }
    if (!hasValue(r.contribution_pct)) { excluded.noContribution++; continue; }
    const big = Number(r.contribution_pct) >= sharePct, up = Number(r[g]) >= growthPct;
    cells[big ? (up ? "lead" : "slow") : up ? "emerging" : "watch"].push(r);
  }
  for (const k of Object.keys(cells)) cells[k].sort((a, b) => Number(b.contribution_pct) - Number(a.contribution_pct) || cmpText(rowText(a), rowText(b)) || cmpText(rowKey(a), rowKey(b)));
  const placed = Object.values(cells).reduce((s, c) => s + c.length, 0);
  return { cells, excluded, placed, basis, growthPct, sharePct };
}
// Parse a threshold typed by a person: finite, within bounds, else the fallback (never NaN into a request or a rule).
export function parseThreshold(v, fallback, { min = 0, max = 1e9 } = {}) {
  const n = Number(String(v ?? "").trim());
  return String(v ?? "").trim() !== "" && Number.isFinite(n) && n >= min && n <= max ? n : fallback;
}

// ---- hierarchy drill-through: filling the ancestors so the compound filter is a valid chain for the server ----------------------------
export function hierarchyChain(dims, level, id) {
  const sel = { category: "", subcategory: "", group: "", subgroup: "" };
  let lvl = HIERARCHY_LEVELS.findIndex((l) => l.key === level);
  if (lvl < 0 || id === null || id === undefined || id === "") return null;
  sel[level] = String(id);
  while (lvl > 0) {
    const l = HIERARCHY_LEVELS[lvl];
    const row = (dims && Array.isArray(dims[l.dims]) ? dims[l.dims] : []).find((r) => String(r.id) === sel[l.key]);
    if (!row || !hasValue(row[l.parent[1]])) return null; // parent unknown: a partial chain would be rejected by the server
    sel[l.parent[0]] = String(row[l.parent[1]]);
    lvl--;
  }
  return sel;
}
// Where a leaderboard row leads. Selling geography and hierarchy rows open Products (their register understands those filters);
// a product opens Territory ranked by region for that product.
export function leaderboardDrill(dimension, row, dims) {
  if (!row || row.key === null || row.key === undefined) return null;
  if (dimension === "product") return { view: "territory", product: String(row.key), group: "region" };
  if (dimension === "selling_region") return { view: "products", region: String(row.key) };
  if (dimension === "selling_godown") return { view: "products", godown: String(row.key) };
  const chain = hierarchyChain(dims, dimension, row.key);
  return chain ? { view: "products", hier: chain } : null;
}

// ---- Sales review indicators (the one derivation used by Sales Exceptions and Management Alerts) ----------------------------------
// Initial analytical review defaults: implementation proposals, NOT approved business targets.
export const REVIEW_DEFAULTS = Object.freeze({ declinePct: 20, declineMinAbs: 10000 });
export const REVIEW_PERIOD = "mtd";
export const REVIEW_PRIORITY = Object.freeze({ decline: "Higher", returns: "Standard", attribution: "Standard", nosales: "Lower" });
// source = { status: idle|loading|ok|denied|unavailable|timeout|error|invalid|expired, data?, message? }
const bad = (s) => !!s && !["idle", "loading", "ok"].includes(s.status);
const pending = (s) => !s || s.status === "idle" || s.status === "loading";
const periodCur = (d) => (Array.isArray(d?.periods) ? d.periods.find((p) => p.key === "CURRENT") : null) || null;
const evidenceOf = (d) => ({ anchor: d?.anchor || null, from: periodCur(d)?.from || null, to: periodCur(d)?.to || null });
const unavailable = (base, why) => ({ ...base, state: "unavailable", count: null, why });
const shell = (id, label, link) => ({ id, label, priority: REVIEW_PRIORITY[id], link, count: null, state: "loading", why: "", items: [], threshold: "", basis: "", evidence: { anchor: null, from: null, to: null }, unit: "" });
export function declineCandidates(d, thr = REVIEW_DEFAULTS) {
  const rows = Array.isArray(d?.rows) ? d.rows : [];
  const hits = rows.filter((r) => r && r.key !== null && r.key !== undefined && hasValue(r.year_ago_growth_pct) && hasValue(r.year_ago_delta)
    && Number(r.year_ago_growth_pct) <= -Math.abs(thr.declinePct) && Number(r.year_ago_delta) <= -Math.abs(thr.declineMinAbs));
  hits.sort((a, b) => Number(a.year_ago_delta) - Number(b.year_ago_delta) || cmpText(rowText(a), rowText(b)) || cmpText(rowKey(a), rowKey(b)));
  const notAssessed = rows.filter((r) => r && r.key !== null && r.key !== undefined && !(hasValue(r.year_ago_growth_pct) && hasValue(r.year_ago_delta))).length;
  return { hits, notAssessed };
}
// ---- Exceptions investigation workspace: pure helpers (R8) ------------------------------------------------------------------------------
// Categories are independent checks with their own units; nothing here adds product counts, SKU counts, partitions and money together.
export const EXC_CATEGORIES = Object.freeze([
  { id: "decline", label: "Material decline", unit: "products" },
  { id: "returns", label: "Net returns", unit: "SKUs" },
  { id: "nosales", label: "No recorded sales", unit: "SKUs" },
  { id: "attribution", label: "Customer attribution", unit: "partitions" },
  { id: "register", label: "SKU register", unit: "SKUs" },
]);
export const EXC_CATEGORY_IDS = EXC_CATEGORIES.map((c) => c.id);
// The server filters a SKU register is asked for by each category. Only the register lets a person choose eligibility and activity.
export function excRegisterFilters(cat, user = {}) {
  if (cat === "returns") return { eligibility: "", activity: "NET_RETURNS" };
  if (cat === "nosales") return { eligibility: "CURRENT_ELIGIBLE", activity: "NO_RECORDED_SALES_COVERAGE_UNCERTIFIED" };
  return { eligibility: user.eligibility || "", activity: user.activity || "" };
}
// A deep link (Management Alerts, Overview, Summary) opens the matching category; any other eligibility/activity combination opens the register.
export function excCategoryFromParams(p = {}) {
  if (p.review && EXC_CATEGORY_IDS.includes(p.review)) return { cat: p.review, eligibility: "", activity: "" };
  if (p.activity === "NET_RETURNS" && !p.eligibility) return { cat: "returns", eligibility: "", activity: "" };
  if (p.activity === "NO_RECORDED_SALES_COVERAGE_UNCERTIFIED" && p.eligibility === "CURRENT_ELIGIBLE") return { cat: "nosales", eligibility: "", activity: "" };
  if (p.eligibility || p.activity) return { cat: "register", eligibility: p.eligibility || "", activity: p.activity || "" };
  return null;
}
export const DECLINE_SORTS = Object.freeze([
  { value: "delta", label: "Largest decline (amount)" }, { value: "pct", label: "Largest decline (%)" }, { value: "name", label: "Product name" },
]);
const decNum = (r, k) => Number(r[k]);
const curSales = (r) => (r?.current && hasValue(r.current.sales_value) ? Number(r.current.sales_value) : null);
const baseSales = (r) => (r?.year_ago && hasValue(r.year_ago.sales_value) ? Number(r.year_ago.sales_value) : null);
// The decline register over ONE verified complete product set. Every row is either assessed (valid growth AND change) or listed with the reason it
// could not be assessed; none is read as zero. Order is deterministic: the chosen measure, then name, then key (code-unit order).
export function declineRegister(d, thr = REVIEW_DEFAULTS, { sort = "delta", search = "" } = {}) {
  const all = Array.isArray(d?.rows) ? d.rows : [];
  const resolved = all.filter((r) => r && r.key !== null && r.key !== undefined);
  const unresolved = all.length - resolved.length;
  const notAssessed = [];
  for (const r of resolved) {
    const g = hasValue(r.year_ago_growth_pct), dl = hasValue(r.year_ago_delta);
    if (g && dl) continue;
    notAssessed.push({ row: r, reason: !g && !dl ? "No positive year-ago baseline and no comparable change" : !g ? "No positive year-ago baseline (growth is not defined)" : "Change against year ago is not available" });
  }
  const { hits } = declineCandidates(d, thr);
  const q = String(search || "").trim().toLowerCase();
  const match = (r) => !q || rowText(r).toLowerCase().includes(q) || rowKey(r).toLowerCase().includes(q);
  const rows = hits.filter(match).map((r) => ({ row: r, key: r.key, label: r.label, current: curSales(r), baseline: baseSales(r), delta: decNum(r, "year_ago_delta"), pct: decNum(r, "year_ago_growth_pct") }));
  const by = { delta: (a, b) => a.delta - b.delta, pct: (a, b) => a.pct - b.pct, name: () => 0 }[sort] || ((a, b) => a.delta - b.delta);
  rows.sort((a, b) => by(a, b) || cmpText(rowText(a.row), rowText(b.row)) || cmpText(rowKey(a.row), rowKey(b.row)));
  const impact = hits.reduce((s2, r) => s2 + Number(r.year_ago_delta), 0); // monetary change of the matching products only (same unit)
  return { rows, matched: hits.length, shown: rows.length, assessed: resolved.length - notAssessed.length, notAssessed, unresolved, impact: hits.length ? impact : null };
}
// Customer attribution: kinds of unresolved partition. Identity = who the customer is; mapping = ledger-to-customer link; KYC = classification.
export const ATTRIBUTION_KIND = Object.freeze({
  IDENTITY_MISSING: "identity", ATTRIBUTION_UNAVAILABLE: "identity", IDENTITY_UNMAPPED: "mapping", ALIAS_INACTIVE: "mapping",
  KYC_INCOMPLETE: "kyc", CLASSIFICATION_MISSING: "kyc", CLASSIFICATION_INVALID: "kyc",
});
export const ATTRIBUTION_KIND_LABELS = Object.freeze({ identity: "Customer identity", mapping: "Customer mapping", kyc: "KYC classification", other: "Other" });
// Coverage figures are the server's percentages and absolute amounts, shown as they are. A missing figure is undefined, never 0 or 100.
export function attributionModel(d) {
  const cur = periodCur(d);
  if (!cur) return null;
  const c = cur.coverage_pct && typeof cur.coverage_pct === "object" ? cur.coverage_pct : {};
  const at = cur.attribution && typeof cur.attribution === "object" ? cur.attribution : {};
  const sc = cur.scope && typeof cur.scope === "object" ? cur.scope : {};
  const st = cur.scope_statuses && typeof cur.scope_statuses === "object" ? cur.scope_statuses : {};
  const num = (v) => (hasValue(v) ? Number(v) : null);
  const meters = [
    { key: "attributed", label: "Attributed to a customer", pct: num(c.absolute_sales_attributed), abs: num(at.attributed_absolute) },
    { key: "mapped", label: "Mapped to a customer record", pct: num(c.absolute_sales_mapped), abs: num(at.mapped_absolute) },
    { key: "classified", label: "Classified by current KYC", pct: num(c.absolute_sales_classified), abs: num(at.classified_absolute) },
  ];
  const rows = (Array.isArray(d.rows) ? d.rows : []).filter((r) => r && r.key !== "CLASSIFIED").map((r) => {
    const m = st[r.key] && typeof st[r.key] === "object" ? st[r.key] : {};
    return { key: r.key, kind: ATTRIBUTION_KIND[r.key] || "other", sales: num(r.current?.sales_value), absolute: num(r.current?.absolute_sales_value), share: num(r.contribution_pct), entries: num(m.customer_entries), mapped: num(m.mapped_customers), packages: num(m.billed_packages ?? r.current?.billed_packages) };
  });
  rows.sort((a, b) => (b.absolute ?? -1) - (a.absolute ?? -1) || cmpText(String(a.key), String(b.key)));
  return { period: cur, meters, rows, scopeSales: num(sc.sales_value), scopeAbsolute: num(sc.absolute_sales_value), classifiedPct: meters[2].pct, defined: meters[2].pct !== null };
}
export function salesReviewIndicators({ decline, returns, nosales, attribution, thr = REVIEW_DEFAULTS } = {}) {
  const out = [];
  // 1. Material decline (products, matched year-ago dates). Needs the complete ranking set; a partial set can never be an all-clear.
  {
    const it = shell("decline", "Material decline vs year ago (products)", "#sales/exceptions?review=decline");
    it.threshold = `Decline of at least ${thr.declinePct}% against a positive matched year-ago baseline and a signed decrease of at least INR ${Number(thr.declineMinAbs).toLocaleString("en-IN")}`;
    it.basis = "Month to date against the same dates one year earlier, by product. Server growth and change; client thresholds only";
    it.unit = "products";
    if (pending(decline)) out.push(it);
    else if (bad(decline)) out.push(unavailable(it, decline.message || decline.status));
    else if (decline.data?.coverage === "NO_MAPPED_DATA") out.push(unavailable(it, "No mapped sales data is available."));
    else {
      it.evidence = evidenceOf(decline.data);
      if (isLimitExceeded(decline.data)) { out.push(unavailable(it, "The product set is larger than the server export limit, so decline could not be assessed. Narrow the scope in Sales Exceptions.")); }
      else {
        const { hits, notAssessed } = declineCandidates(decline.data, thr);
        it.items = hits;
        it.notAssessed = notAssessed;
        if (!isCompleteSet(decline.data)) { it.state = "partial"; it.count = hits.length; it.why = "The full product set was not returned, so this is not an all-clear."; }
        else { it.count = hits.length; it.state = hits.length ? "finding" : "clear"; }
        out.push(it);
      }
    }
  }
  // 2. Net returns (SKU activity as classified by the server)
  {
    const it = shell("returns", "SKUs with net returns", "#sales/exceptions?activity=NET_RETURNS");
    it.threshold = "Server activity state NET_RETURNS";
    it.basis = "Month to date, SKU level, as classified by the server";
    it.unit = "SKUs";
    if (pending(returns)) out.push(it);
    else if (bad(returns)) out.push(unavailable(it, returns.message || returns.status));
    else if (returns.data?.coverage === "NO_MAPPED_DATA" || !hasValue(returns.data?.total)) out.push(unavailable(it, "No mapped sales data is available."));
    else { it.evidence = evidenceOf(returns.data); it.count = Number(returns.data.total); it.state = it.count ? "finding" : "clear"; out.push(it); }
  }
  // 3. Current-eligible SKUs with no recorded sales (coverage is uncertified: never asserted as zero demand)
  {
    const it = shell("nosales", "Active SKUs with no recorded sales", "#sales/exceptions?eligibility=CURRENT_ELIGIBLE&activity=NO_RECORDED_SALES_COVERAGE_UNCERTIFIED");
    it.threshold = "Current-eligible SKU with no recorded sales rows in the period";
    it.basis = "Month to date, SKU level. Import coverage is not certified, so this does not show zero demand";
    it.unit = "SKUs";
    if (pending(nosales)) out.push(it);
    else if (bad(nosales)) out.push(unavailable(it, nosales.message || nosales.status));
    else if (nosales.data?.coverage === "NO_MAPPED_DATA" || !hasValue(nosales.data?.total)) out.push(unavailable(it, "No mapped sales data is available."));
    else { it.evidence = evidenceOf(nosales.data); it.count = Number(nosales.data.total); it.state = it.count ? "finding" : "clear"; out.push(it); }
  }
  // 4. Attribution / classification gap (server coverage). A percentage, not a count; no severity escalation.
  {
    const it = shell("attribution", "Attribution and classification gap", "#sales/exceptions?review=attribution");
    it.threshold = "Server coverage below 100% of absolute sales classified";
    it.basis = "Month to date, current valid active KYC. Unresolved sales stay in scope";
    it.unit = "partitions";
    if (pending(attribution)) out.push(it);
    else if (bad(attribution)) out.push(unavailable(it, attribution.message || attribution.status));
    else {
      const cur = periodCur(attribution.data);
      const c = cur?.coverage_pct || {};
      it.evidence = evidenceOf(attribution.data);
      if (attribution.data?.coverage === "NO_MAPPED_DATA" || !cur) out.push(unavailable(it, "No mapped sales data is available."));
      else if (!hasValue(c.absolute_sales_classified)) out.push(unavailable(it, "Classification coverage is undefined for this period (no denominator)."));
      else {
        const st = cur.scope_statuses && typeof cur.scope_statuses === "object" ? cur.scope_statuses : {};
        it.items = Object.keys(st).filter((k) => k !== "CLASSIFIED");
        it.count = it.items.length;
        it.classifiedPct = Number(c.absolute_sales_classified);
        it.attributedPct = hasValue(c.absolute_sales_attributed) ? Number(c.absolute_sales_attributed) : null;
        it.state = it.classifiedPct < 100 ? "finding" : "clear";
        out.push(it);
      }
    }
  }
  return out;
}
export function reviewSummary(items) {
  const n = (s) => items.filter((i) => i.state === s).length;
  return { checks: items.length, finding: n("finding"), clear: n("clear"), partial: n("partial"), unavailable: n("unavailable"), loading: n("loading") };
}
export const REVIEW_STATE_LABELS = Object.freeze({ finding: "For review", clear: "No findings", partial: "Partial", unavailable: "Unavailable", loading: "Loading" });

// ---- Overview insight (leading product / group, meaningful growth and decline) --------------------------------------------------------
// leaders: territory rows already sorted by the server (value_desc). complete: the same ALL_FILTERED product set used by the review.
export function salesInsights({ products, groups, thr = REVIEW_DEFAULTS } = {}) {
  const out = [];
  const lead = (d, noun) => {
    const r = Array.isArray(d?.rows) ? d.rows.find((x) => x && x.key !== null && x.key !== undefined && hasValue(x.current?.sales_value)) : null;
    return r ? { kind: "lead", noun, label: r.label, value: Number(r.current.sales_value), share: hasValue(r.contribution_pct) ? Number(r.contribution_pct) : null } : null;
  };
  const lp = lead(products, "product"), lg = lead(groups, "group");
  if (lp) out.push(lp);
  if (lg) out.push(lg);
  if (products && isCompleteSet(products)) {
    const up = rankRows(products.rows.filter((r) => r && hasValue(r.year_ago_growth_pct)), "delta_ya", { direction: "top", n: 1 }).ranked[0]; // growth needs a positive baseline
    const { hits } = declineCandidates(products, thr);
    if (up && up.value > 0 && hasValue(up.row.year_ago_growth_pct)) out.push({ kind: "growth", noun: "product", label: up.row.label, delta: up.value, pct: Number(up.row.year_ago_growth_pct) });
    if (hits[0]) out.push({ kind: "decline", noun: "product", label: hits[0].label, delta: Number(hits[0].year_ago_delta), pct: Number(hits[0].year_ago_growth_pct), count: hits.length });
  }
  return out;
}

// ---- deep links ------------------------------------------------------------------------------------------------------------------
// #sales/<view>[/section]?key=value&... Only whitelisted keys with validated values are honoured; anything else is ignored.
export function parseSalesParams(hash) {
  const q = String(hash || "").split("?")[1] || "";
  const p = {};
  for (const [k, v] of new URLSearchParams(q)) {
    if (k === "activity" && /^[A-Z_]{3,60}$/.test(v)) p.activity = v;
    else if (k === "eligibility" && /^[A-Z_]{3,60}$/.test(v)) p.eligibility = v;
    else if (k === "review" && EXC_CATEGORY_IDS.includes(v)) p.review = v;
    else if (k === "group" && TERRITORY_GROUPS.some((g) => g.value === v)) p.group = v;
    else if (k === "lb" && LB_DIMENSIONS.some((g) => g.value === v)) p.lb = v;
    else if (k === "metric" && LB_METRICS.some((g) => g.value === v)) p.metric = v;
    else if (k === "period" && LB_PERIODS.some((g) => g.value === v)) p.period = v;
  }
  return p;
}
export const salesLinkHash = (view, params = {}) => {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== "" && v != null)).toString();
  return `#sales/${view}${q ? `?${q}` : ""}`;
};

// ---- Territory drill-through: ancestors are filled from the canonical lookups so the compound filter is always a valid chain -----------
const dimRow = (dims, name, id) => (dims && Array.isArray(dims[name]) ? dims[name] : []).find((r) => String(r.id) === String(id)) || null;
export function assignedChain(dims, key, id) {
  const sel = emptyAssigned();
  sel[key] = String(id);
  if (key === "area") { const a = dimRow(dims, "areas", id); if (!a) return null; sel.district = String(a.district_id); }
  if (key === "district" || key === "area") { const dist = dimRow(dims, "districts", sel.district || id); if (!dist) return null; sel.district = String(dist.id); sel.state = String(dist.state_id); }
  if (key === "state" || sel.state) { const s = dimRow(dims, "states", sel.state || id); if (!s) return null; sel.state = String(s.id); sel.region = String(s.region_id); }
  if (key === "assigned_godown") { const g = dimRow(dims, "godowns", id); if (!g) return null; sel.region = String(g.region_id); }
  return sel;
}
// Where a Territory row leads: a geography row ranks products inside it; a product or hierarchy row ranks regions for it. Null when the row
// cannot be drilled (month, unresolved) or the lookups are not loaded (never a partial, rejectable chain).
export function territoryDrill(group, row, dims, hierDims) {
  if (!row || row.key === null || row.key === undefined || group === "month") return null;
  const key = String(row.key);
  if (["region", "assigned_godown", "state", "district", "area", "debtor_type"].includes(group)) {
    if (group === "debtor_type") return { assigned: { ...emptyAssigned(), debtor_type: key }, nextGroup: "product" };
    if (group === "region") return { assigned: { ...emptyAssigned(), region: key }, nextGroup: "product" };
    const chain = assignedChain(dims, group, key);
    return chain ? { assigned: chain, nextGroup: "product" } : null;
  }
  if (group === "selling_region") return { region: key, godown: "", nextGroup: "product" };
  if (group === "selling_godown") { const g = dimRow(hierDims, "godowns", key); return { region: g ? String(g.region_id) : "", godown: key, nextGroup: "product" }; }
  if (group === "product") return { product: key, sku: "", nextGroup: "region" };
  if (group === "sku") return { sku: key, product: "", nextGroup: "region" };
  const chain = hierarchyChain(hierDims, group, key);
  return chain ? { hier: chain, nextGroup: "region" } : null;
}

// ---- History: trend review and bounded multi-series comparison -----------------------------------------------------------------------
// trend = monthlyTrend() output. Observations only (extremes and the latest closed month's standing); no forecast, no seasonality claim.
export function trendReview(trend) {
  if (!trend || !Array.isArray(trend.months)) return null;
  const closed = trend.months.filter((m) => m.state === "ok" && !m.partial);
  const missing = trend.months.filter((m) => m.state !== "ok").length;
  const base = { closed: closed.length, months: trend.months.length, missing, partialAnchor: trend.months.some((m) => m.partial), seasonality: "none" };
  if (closed.length < 2) return { ...base, usable: false };
  const byVal = [...closed].sort((a, b) => b.value - a.value || cmpText(a.key, b.key));
  const latest = closed[closed.length - 1];
  return { ...base, usable: true, highest: byVal[0], lowest: byVal[byVal.length - 1], latest, latestRank: byVal.findIndex((m) => m.key === latest.key) + 1 };
}
// History month list (R8): every calendar month of the series with an honest status and, where analytically valid, the month-on-month change.
// A change exists only between two COMPLETE months that both carry a server value; a partial anchor month, a gap or an unavailable month never
// produces one (it would compare unlike spans or invent a value). The percentage needs a positive earlier month.
export function historyMonthRows(trend) {
  const ms = trend && Array.isArray(trend.months) ? trend.months : [];
  return ms.map((m, i) => {
    const prev = i > 0 ? ms[i - 1] : null;
    const status = m.state === "missing" ? "missing" : m.state === "unavailable" ? "unavailable" : m.partial ? "partial" : "complete";
    let mom = null, momNote = "";
    if (status === "complete") {
      if (!prev) momNote = "First month shown";
      else if (prev.state === "ok" && !prev.partial) mom = { delta: m.value - prev.value, pct: prev.value > 0 ? ((m.value - prev.value) / prev.value) * 100 : null, prevKey: prev.key };
      else momNote = prev.state === "missing" ? "No earlier month recorded" : prev.state === "unavailable" ? "Earlier month unavailable" : "Earlier month partial";
    } else if (status === "partial") momNote = "Partial month, not compared";
    return { ...m, status, mom, momNote };
  });
}
// Headline figures for the History strip. Averages and extremes use complete valued months only; counts disclose what was left out.
export function historyKpiStats(trend) {
  const rows = historyMonthRows(trend);
  const done = rows.filter((r) => r.status === "complete");
  if (!done.length) return null;
  const latest = done[done.length - 1];
  const hi = done.reduce((a, r) => (r.value > a.value ? r : a), done[0]);
  const lo = done.reduce((a, r) => (r.value < a.value ? r : a), done[0]);
  const sum = done.reduce((a, r) => a + r.value, 0);
  return { latest, hi, lo, average: sum / done.length, completeCount: done.length, left: rows.filter((r) => r.status === "missing" || r.status === "unavailable").length, partial: rows.find((r) => r.status === "partial") || null };
}
export const SEASONALITY_MIN_MONTHS = 24;
export const seasonalityNote = (months) => (months >= SEASONALITY_MIN_MONTHS ? "" : `This view holds ${months} month${months === 1 ? "" : "s"}; a seasonal pattern needs at least ${SEASONALITY_MIN_MONTHS} comparable months, so none is implied. Months with gaps or a partial anchor month are not compared as complete.`);
// rows: ei_sales_history rows grouped by <dimension>_month. Picks at most `max` dimensions by their value in the latest month present in the
// loaded rows (a presentation choice, disclosed by the caller); points keep null for a month with no usable value (a gap, never zero).
// Calendar months from the start month to the anchor month, inclusive ("YYYY-MM" keys).
export function monthKeysBetween(startIso, anchorIso) {
  const a = String(startIso || "").slice(0, 7), b = String(anchorIso || "").slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(a) || !/^\d{4}-\d{2}$/.test(b) || a > b) return [];
  const out = [];
  for (let [y, m] = a.split("-").map(Number); `${y}-${String(m).padStart(2, "0")}` <= b; m === 12 ? (y++, (m = 1)) : m++) out.push(`${y}-${String(m).padStart(2, "0")}`);
  return out;
}
// With a partial page (total > rows loaded) and a `window`, a group is drawn only if every window month is on the page with a value: a month missing from a
// partial page may simply not be loaded yet, so it can never be read as a gap or a zero. Returns { unavailable } when fewer than two groups qualify.
export function comparisonSeries(rows, { max = 5, total = null, window: win = null } = {}) {
  const list = (Array.isArray(rows) ? rows : []).filter((r) => r && r.dimension_id !== null && r.dimension_id !== undefined && /^\d{4}-\d{2}/.test(String(r.month || "")));
  if (!list.length) return null;
  const months = [...new Set(list.map((r) => String(r.month).slice(0, 7)))].sort();
  const dims = new Map();
  for (const r of list) {
    const id = String(r.dimension_id);
    if (!dims.has(id)) dims.set(id, { id, name: r.dimension_name || id, points: {} });
    dims.get(id).points[String(r.month).slice(0, 7)] = hasValue(r.sales_value) ? Number(r.sales_value) : null;
  }
  const partialPage = total !== null && Number(total) > list.length;
  if (partialPage && win && win.length >= 2) {
    const full = [...dims.values()].filter((d) => win.every((m) => d.points[m] !== null && d.points[m] !== undefined));
    if (full.length < 2) return { unavailable: true, loaded: dims.size, window: win.length };
    const ranked = full.sort((a, b) => b.points[win[win.length - 1]] - a.points[win[win.length - 1]] || cmpText(a.name, b.name) || cmpText(a.id, b.id));
    return { months: win, series: ranked.slice(0, max), dimensionsLoaded: dims.size, eligible: full.length, rowsLoaded: list.length, partial: true, latest: win[win.length - 1] };
  }
  if (dims.size < 2 || months.length < 2) return null;
  const latest = months[months.length - 1];
  const ranked = [...dims.values()].sort((a, b) => (b.points[latest] ?? -Infinity) - (a.points[latest] ?? -Infinity) || cmpText(a.name, b.name) || cmpText(a.id, b.id));
  return { months, series: ranked.slice(0, max), dimensionsLoaded: dims.size, rowsLoaded: list.length, partial: total !== null && Number(total) > list.length, latest };
}

// ---------------------------------------------------------------------------------------------------------------------
// R8 shell and Products (presentation rules over ei_sales_territory results; the browser never invents a financial value).
// ---------------------------------------------------------------------------------------------------------------------
// Primary lens navigation icons: names from the shared ui-icons registry (24-unit stroke grammar).
export const LENS_ICONS = Object.freeze({ overview: "layout-grid", finance: "calculator", sales: "chart", inventory: "package", "finished-goods": "layers", production: "factory", alerts: "alert-triangle", periodic: "document" });

export const PRD_MODES = Object.freeze([{ value: "sales", label: "Sales", purpose: "What was sold" }, { value: "growth", label: "Growth", purpose: "Change against an earlier period" }, { value: "portfolio", label: "Portfolio", purpose: "Who carries the sales" }]);
export const PRD_GROUPS = Object.freeze([{ value: "product", label: "Product", plural: "products" }, { value: "sku", label: "SKU", plural: "SKUs" }]);
export const PRD_CMP = Object.freeze([{ value: "year_ago", label: "Last year" }, { value: "preceding", label: "Previous period" }]);
// Server sorts exist for value only (ei_sales_territory: value_desc, value_asc, key). Every other order needs the complete filtered set.
export const PRD_SORTS = Object.freeze([
  { value: "value_desc", label: "Highest value", complete: false }, { value: "value_asc", label: "Lowest value", complete: false },
  { value: "name", label: "Name", complete: true },
  { value: "gain_desc", label: "Largest gain", complete: true, growth: true }, { value: "gain_asc", label: "Largest decline", complete: true, growth: true },
  { value: "growth_desc", label: "Highest growth %", complete: true, growth: true },
  { value: "growth_asc", label: "Lowest growth %", complete: true, growth: true },
]);
export const prdSortsFor = (mode) => PRD_SORTS.filter((s) => mode === "growth" || !s.growth);
export const prdSortNeedsComplete = (sort) => !!PRD_SORTS.find((s) => s.value === sort)?.complete;
export const prdSortServer = (sort) => (sort === "value_asc" ? "value_asc" : "value_desc");
export const prdCmpField = (cmp) => (cmp === "preceding" ? { m: "preceding", g: "preceding_growth_pct", d: "preceding_delta", name: "the previous period", short: "Previous period" } : { m: "year_ago", g: "year_ago_growth_pct", d: "year_ago_delta", name: "last year", short: "Last year" });
export const PRD_STATUS_LABELS = Object.freeze({ growing: "Growing", declining: "Declining", nochange: "No change", notcomparable: "Not comparable", comparison_only: "No sales this period", unavailable: "Not recorded" });
// Direction is drawn only for rows with a comparable growth figure; every other status has no direction (never inferred from a delta alone).
export const PRD_STATUS_DIRECTION = Object.freeze({ growing: "up", declining: "down", nochange: "flat" });
const curOf = (r) => (r && r.current && typeof r.current === "object" ? r.current : null);
// One row's growth status. Comparison-only groups (no current observation) are never read as zero sales.
export function prdStatus(row, cmp) {
  const f = prdCmpField(cmp);
  const c = curOf(row);
  if (!c) return "comparison_only";
  if (!hasValue(c.sales_value)) return "unavailable";
  const b = row[f.m] && typeof row[f.m] === "object" ? row[f.m] : null;
  if (!b || !hasValue(row[f.g])) return "notcomparable";
  const g = Number(row[f.g]);
  return g > 0 ? "growing" : g < 0 ? "declining" : "nochange";
}
const isResolved = (r) => r && r.key !== null && r.key !== undefined;
// Monetary ranking over the complete set (one rule for the Largest gain KPI and the Insights lists): resolved rows with a recorded current value and a
// finite server delta, never comparison-only rows. Growth % does not matter here. Largest change first; ties by label then key, so the order is stable.
export function prdRankings(rows, cmp) {
  const f = prdCmpField(cmp);
  const ok = (Array.isArray(rows) ? rows : []).filter((r) => isResolved(r) && prdStatus(r, cmp) !== "comparison_only" && hasValue(r[f.d]) && Number.isFinite(Number(r[f.d])));
  const tie = (a, b) => cmpText(rowText(a), rowText(b)) || cmpText(rowKey(a), rowKey(b));
  return {
    gains: ok.filter((r) => Number(r[f.d]) > 0).sort((a, b) => Number(b[f.d]) - Number(a[f.d]) || tie(a, b)),
    declines: ok.filter((r) => Number(r[f.d]) < 0).sort((a, b) => Number(a[f.d]) - Number(b[f.d]) || tie(a, b)),
  };
}
// Counts and extremes over the COMPLETE filtered set (caller verifies isCompleteSet). Unresolved rows are counted apart, never ranked.
export function prdCompleteStats(rows, cmp, { growthPct = QUADRANT_DEFAULTS.growthPct, sharePct = QUADRANT_DEFAULTS.sharePct } = {}) {
  const f = prdCmpField(cmp);
  const st = { growing: 0, declining: 0, nochange: 0, notcomparable: 0, comparison_only: 0, unavailable: 0 };
  let active = 0, unresolved = 0;
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!isResolved(r)) { unresolved++; continue; }
    const s = prdStatus(r, cmp);
    st[s]++;
    if (curOf(r)) active++;
  }
  const { gains, declines } = prdRankings(rows, cmp);
  return { statuses: st, active, unresolved, gain: gains[0] || null, decline: declines[0] || null, gains, declines, quad: prdMatrix(rows, cmp, { growthPct, sharePct }), total: Array.isArray(rows) ? rows.length : 0 };
}
export const PRD_GROUP_CELLS = Object.freeze([
  { key: "lead", label: "Core, growing" }, { key: "slow", label: "Core, declining" },
  { key: "emerging", label: "Small, growing" }, { key: "watch", label: "Small, declining" },
]);
export function prdRowGroup(row, cmp, { growthPct = QUADRANT_DEFAULTS.growthPct, sharePct = QUADRANT_DEFAULTS.sharePct } = {}) {
  if (!isResolved(row)) return null;
  const g = row[prdCmpField(cmp).g];
  if (!curOf(row) || !hasValue(g) || !hasValue(row.contribution_pct)) return null;
  const big = Number(row.contribution_pct) >= sharePct, up = Number(g) >= growthPct;
  return big ? (up ? "lead" : "slow") : up ? "emerging" : "watch";
}
// Mutually exclusive 2x2 placement over the COMPLETE set, same eligibility as the register's Group column (prdRowGroup). Every row lands in exactly one
// place: a matrix cell or one exclusion (checked in this order), so placed + excluded always equals the number of rows. Thresholds are viewing settings.
export function prdMatrix(rows, cmp, { growthPct = QUADRANT_DEFAULTS.growthPct, sharePct = QUADRANT_DEFAULTS.sharePct } = {}) {
  const f = prdCmpField(cmp);
  const cells = { lead: [], slow: [], emerging: [], watch: [] };
  const excluded = { unresolved: 0, noCurrent: 0, noGrowth: 0, noContribution: 0 };
  let total = 0;
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r) continue;
    total++;
    if (!isResolved(r)) { excluded.unresolved++; continue; }
    if (!curOf(r)) { excluded.noCurrent++; continue; }
    if (!hasValue(r[f.g])) { excluded.noGrowth++; continue; }
    if (!hasValue(r.contribution_pct) || !Number.isFinite(Number(r.contribution_pct))) { excluded.noContribution++; continue; }
    cells[prdRowGroup(r, cmp, { growthPct, sharePct })].push(r);
  }
  for (const k of Object.keys(cells)) cells[k].sort((a, b) => Number(b.contribution_pct) - Number(a.contribution_pct) || cmpText(rowText(a), rowText(b)) || cmpText(rowKey(a), rowKey(b)));
  const placed = Object.values(cells).reduce((n, c) => n + c.length, 0);
  return { cells, excluded, placed, total, growthPct, sharePct };
}

// ---- Territory performance against the whole scope (viewing rule, not a target) ---------------------------------------------------------
// A row that grew at least as fast as the whole scope (and did not shrink) is ahead of it; one that grew more slowly is behind it; one that shrank is declining.
// No comparable growth, no current sales or no recorded value gives no verdict ("nc"); a row without a group key is "unresolved" and is never rated.
// Scope-relative classification requires a finite server growth benchmark. Own negative growth is independently classified as declining; zero is non-declining.
export const TERR_PERF = Object.freeze([
  { key: "ahead", label: "Ahead of scope" }, { key: "behind", label: "Behind scope" }, { key: "declining", label: "Declining" }, { key: "nc", label: "Not comparable" },
]);
export function terrPerfKey(row, cmp, scopeGrowth) {
  if (!row || row.key === null || row.key === undefined) return "unresolved";
  const s = prdStatus(row, cmp);
  if (s === "comparison_only" || s === "unavailable" || s === "notcomparable") return "nc";
  const g = Number(row[prdCmpField(cmp).g]);
  if (g < 0) return "declining";
  if (!hasValue(scopeGrowth) || !Number.isFinite(Number(scopeGrowth))) return "nc";
  return g >= Math.max(0, Number(scopeGrowth)) ? "ahead" : "behind";
}
export function terrPerfCounts(rows, cmp, scopeGrowth) {
  const out = { ahead: 0, behind: 0, declining: 0, nc: 0, unresolved: 0, total: 0 };
  for (const r of Array.isArray(rows) ? rows : []) { if (!r) continue; out.total++; out[terrPerfKey(r, cmp, scopeGrowth)]++; }
  return out;
}

// ---- Finance balance direction (presentation only) ----------------------------------------------------------------------------------
// Direction comes ONLY from the canonical group and the raw signed Tally balance (positive = credit-side for creditors as the production contract
// reports it: creditor +x is payable, debtor -x is receivable). Never from the absolute amount, a bucket value, a selected group total or a filter.
// Explicit accepted labels (exact match after trimming/lower-casing; never a substring test): the production party-summary view returns the long
// forms and both the normal and ageing party RPCs read that same column; the short forms are the underlying ledger group names.
const FIN_GROUPS = Object.freeze({ "payables — sundry creditors": "creditor", "sundry creditors": "creditor", "receivables — sundry debtors": "debtor", "sundry debtors": "debtor" });
export const FIN_DIRECTIONS = Object.freeze({
  pay: { key: "pay", label: "To pay", short: "To pay", tone: "pay", icon: "out", note: "Payable: the party is owed this amount." },
  receive: { key: "receive", label: "To receive", short: "To receive", tone: "receive", icon: "in", note: "Receivable: the party owes this amount." },
  excess_paid: { key: "excess_paid", label: "Excess paid / advance", short: "Excess paid", tone: "reverse", icon: "swap", note: "Reverse ledger balance on a creditor. It can reflect an advance or a credit adjustment; it is not a verified excess payment or a refund due." },
  excess_received: { key: "excess_received", label: "Excess received / advance", short: "Excess received", tone: "reverse", icon: "swap", note: "Reverse ledger balance on a debtor. It can reflect an advance or a credit adjustment; it is not a verified excess receipt or a refund due." },
  settled: { key: "settled", label: "Settled / zero balance", short: "Settled", tone: "neutral", icon: "zero", note: "Net balance is zero for the scope shown; it does not prove every transaction is settled." },
  unavailable: { key: "unavailable", label: "Direction unavailable", short: "Unavailable", tone: "neutral", icon: "none", note: "The group or the signed balance is missing, so no direction is shown." },
});
export function finSignedValue(v) {
  if (v === null || v === undefined || typeof v === "boolean") return null;
  if (typeof v === "string") { if (v.trim() === "" || !/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(v.trim())) return null; v = Number(v.trim()); }
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
export function finBalanceDirection(group, signed) {
  const g = FIN_GROUPS[String(group ?? "").trim().replace(/\s+/g, " ").toLowerCase()];
  const n = finSignedValue(signed);
  if (!g || n === null) return FIN_DIRECTIONS.unavailable;
  if (n === 0) return FIN_DIRECTIONS.settled;
  if (g === "creditor") return n > 0 ? FIN_DIRECTIONS.pay : FIN_DIRECTIONS.excess_paid;
  return n < 0 ? FIN_DIRECTIONS.receive : FIN_DIRECTIONS.excess_received;
}
// Top N products by value from a pre-search, value-descending request. Unresolved and comparison-only rows are skipped; fewer than N valid
// rows report the actual number; a missing contribution makes the share unavailable (never zero).
export function prdTopShare(rows, n = 5) {
  const valid = (Array.isArray(rows) ? rows : []).filter((r) => isResolved(r) && curOf(r) && hasValue(curOf(r).sales_value));
  const take = valid.slice(0, n);
  if (!take.length) return { state: "none", count: 0, share: null, rows: [] };
  if (take.some((r) => !hasValue(r.contribution_pct))) return { state: "unavailable", count: take.length, share: null, rows: take };
  return { state: "ok", count: take.length, share: take.reduce((s, r) => s + Number(r.contribution_pct), 0), rows: take };
}
// Concentration: the fewest products that together carry `target`% of sales, over the COMPLETE set (caller verifies isCompleteSet). Only resolved products
// with a positive current sales value are counted; a missing share makes the figure unavailable (never zero or guessed). "notreached" when the shares of
// those products do not add up to the target (for example returns or unresolved rows account for the rest).
export function prdConcentration(rows, target = 80) {
  const pos = (Array.isArray(rows) ? rows : []).filter((r) => isResolved(r) && curOf(r) && hasValue(curOf(r).sales_value) && Number(curOf(r).sales_value) > 0);
  if (!pos.length) return { state: "none", count: 0, total: 0, share: null, target };
  if (pos.some((r) => !hasValue(r.contribution_pct))) return { state: "unavailable", count: 0, total: pos.length, share: null, target };
  pos.sort((a, b) => Number(curOf(b).sales_value) - Number(curOf(a).sales_value) || cmpText(rowText(a), rowText(b)) || cmpText(rowKey(a), rowKey(b)));
  let sum = 0;
  for (let i = 0; i < pos.length; i++) { sum += Number(pos[i].contribution_pct); if (sum >= target) return { state: "ok", count: i + 1, total: pos.length, share: sum, target }; }
  return { state: "notreached", count: pos.length, total: pos.length, share: sum, target };
}
// Running total of the server's signed contribution over resolved rows in loaded value-descending order. Null (not shown) when any needed
// contribution is missing. Callers show it only for the unsearched highest-value order.
export function prdRunningTotals(rows) {
  const out = [];
  let sum = 0;
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!isResolved(r) || !curOf(r)) { out.push(null); continue; }
    if (!hasValue(r.contribution_pct)) return null;
    sum += Number(r.contribution_pct);
    out.push(sum);
  }
  return out;
}
// Client order over the complete set, for the orders the server cannot sort. Missing values last; unresolved always last; ties by label then key.
export function prdSortComplete(rows, sort, cmp) {
  const f = prdCmpField(cmp);
  const val = { name: (r) => rowText(r), gain_desc: (r) => (curOf(r) && hasValue(r[f.d]) ? Number(r[f.d]) : null), gain_asc: (r) => (curOf(r) && hasValue(r[f.d]) ? Number(r[f.d]) : null), growth_desc: (r) => (curOf(r) && hasValue(r[f.g]) ? Number(r[f.g]) : null), growth_asc: (r) => (curOf(r) && hasValue(r[f.g]) ? Number(r[f.g]) : null) }[sort];
  if (!val) return Array.isArray(rows) ? rows.slice() : [];
  const dir = sort === "gain_asc" || sort === "growth_asc" || sort === "name" ? 1 : -1;
  return (Array.isArray(rows) ? rows.slice() : []).sort((a, b) => {
    const ua = !isResolved(a), ub = !isResolved(b);
    if (ua !== ub) return ua ? 1 : -1;
    const x = val(a), y = val(b);
    if (x === null || y === null) { if (x !== y) return x === null ? 1 : -1; } else if (x !== y) return (x < y ? -1 : 1) * dir;
    return cmpText(rowText(a), rowText(b)) || cmpText(rowKey(a), rowKey(b));
  });
}

// ---- presentation helpers (display only; never used for values, sorting or export) -------------------------------------------------------
// A formatted figure keeps its text exactly; only the fractional part may be drawn smaller by the page (`.ei-frac`).
export const NUM_TEXT_RE = /^[\s−\-+▲▼]*(?:₹\s?)?[−\-]?\d[\d,]*(?:\.\d+)?(?:\s?%)?(?:\s?[A-Za-z]{1,6}\.?)?$/;
export const DATE_TEXT_RE = /^(?:\d{1,2} [A-Z][a-z]{2} \d{4}|\d{4}-\d{2}(?:-\d{2})?|\d{1,2}-\d{1,2}-\d{4}|[A-Z][a-z]{2} \d{4})$/;
export function fractionHtml(escaped) { return String(escaped).replace(/(\d)(\.\d+)/g, '$1<span class="ei-frac">$2</span>'); }
export function cellKind(text) {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!t) return "empty";
  if (NUM_TEXT_RE.test(t)) return "num";
  if (DATE_TEXT_RE.test(t)) return "date";
  return "text";
}
// Column alignment from the kinds of its cells: numeric measures right, dates centre, everything else (names, descriptions, classifications) left.
// Unavailable-data words ("Not recorded") in a numeric column do not change its alignment.
export function columnAlign(kinds) {
  const k = kinds.filter((x) => x !== "empty");
  if (!k.length) return "text";
  const share = (t) => k.filter((x) => x === t).length / k.length;
  if (share("num") >= 0.6) return "num";
  if (share("date") >= 0.6) return "date";
  return "text";
}

// Semantic column alignment. The header (the column definition) decides, never the current rows: a numeric column stays right-aligned when every
// value is "Not recorded", and a descriptor such as a pack, code or SKU id stays left-aligned however much its text resembles a number.
// Order of authority: the renderer's explicit `num` class, then this registry, then (only for columns neither names) the first column as a name,
// and finally content inference (`columnAlign`) as a fallback for genuinely unclassified columns.
export const COL_TEXT_RE = /^(sku|sku id|id|code|pack|item|name|product|party|group|category|subcategory|subgroup|classification|description|source|scope|partition|window|period|dates?|coverage|eligibility(?: now)?|activity(?: this month)?|check|ledger|region|godown|territory|dimension|assigned .+|selling .+)$/i;
export const COL_CTR_RE = /^(status|state|severity|month|evidence date|as of|date)$/i;
export const COL_NUM_RE = /(value|amount|balance|outstanding|bills|stock|quantity|rate|forecast|\bmos\b|packages|units|customers|entries|contribution|growth|change|share|rows|days|findings|\basp\b|vs preceding|vs year ago|last year|previous period|running total|preceding|year-ago|net billed|oldest)/i;
export function columnSemantic(label) {
  const t = String(label ?? "").replace(/\s+/g, " ").trim();
  if (!t) return null;
  if (COL_CTR_RE.test(t)) return "ctr";
  if (COL_TEXT_RE.test(t)) return "text";
  if (COL_NUM_RE.test(t)) return "num";
  return null;
}

// =====================================================================================================================
// R8 Materials Inventory and Finished Goods analytical lenses (current stock positions, never period flows).
// Pure functions only. Missing values stay missing (never zero); a share or cumulative figure needs a verified denominator;
// nothing here is derived from a partly loaded page except labelled per-row presentation.
// =====================================================================================================================
export const STOCK_MODES = Object.freeze({
  inventory: Object.freeze([
    { value: "stock", label: "Stock", purpose: "Every material with its quantity, rate and value" },
    { value: "analysis", label: "Analysis", purpose: "Where the stock value sits: categories and the largest items" },
    { value: "exceptions", label: "Exceptions", purpose: "Quantity, valuation and classification points to review" },
  ]),
  fg: Object.freeze([
    { value: "stock", label: "Stock", purpose: "Every SKU with stock, forecast, cover and value" },
    { value: "coverage", label: "Coverage", purpose: "How many SKUs sit in each months-of-stock status" },
    { value: "distribution", label: "Distribution", purpose: "Stock, forecast and cover by location" },
  ]),
});
export const stockModeOf = (lens, value) => (STOCK_MODES[lens] || []).find((m) => m.value === value) || (STOCK_MODES[lens] || [])[0] || null;

// ---- Materials -----------------------------------------------------------------------------------------------------
// Row-level flags from the row's OWN fields. Zero quantity is an observation, never proof of a shortage or of physical absence.
export const INV_FLAGS = Object.freeze({
  negative: { key: "negative", label: "Negative quantity", tone: "danger", note: "The source quantity is below zero. Review the stock movements; the value is signed." },
  no_quantity: { key: "no_quantity", label: "Quantity missing", tone: "warn", note: "The source returned no quantity, so no value can be shown." },
  no_rate: { key: "no_rate", label: "No usable rate", tone: "warn", note: "Stock is held but the average rate is missing or not positive, so the value is unavailable (not zero)." },
  unclassified: { key: "unclassified", label: "Unclassified", tone: "warn", note: "The item has no canonical category." },
  zero: { key: "zero", label: "Zero quantity", tone: "info", note: "The source shows zero quantity. This is an observation, not proof of a shortage or of physical absence." },
  ok: { key: "ok", label: "Valued", tone: "ok", note: "Quantity and a positive rate are both recorded." },
});
export function inventoryRowFlags(row) {
  const flags = [];
  if (!row) return flags;
  const q = hasValue(row.qty_value) ? Number(row.qty_value) : null;
  const r = hasValue(row.avg_rate_value) ? Number(row.avg_rate_value) : null;
  if (q === null) flags.push(INV_FLAGS.no_quantity);
  else if (q < 0) flags.push(INV_FLAGS.negative);
  if (q !== null && q !== 0 && (r === null || r <= 0)) flags.push(INV_FLAGS.no_rate);
  if (!row.category_code && !String(row.category_label || "").trim()) flags.push(INV_FLAGS.unclassified);
  if (q === 0) flags.push(INV_FLAGS.zero);
  if (!flags.length) flags.push(INV_FLAGS.ok);
  return flags;
}
export const inventoryRowStatus = (row) => inventoryRowFlags(row)[0] || INV_FLAGS.ok;

// Largest items by value with share and cumulative share of the KNOWN signed total. Rows must be the server's exact top-N in
// value order (the caller guarantees it). A share needs a positive finite denominator; non-positive or missing values are excluded
// and counted, never treated as zero. Cumulative share stops being meaningful once an excluded row sits between ranked rows.
export function inventoryTopShare(rows, knownTotal) {
  const list = Array.isArray(rows) ? rows : [];
  const total = hasValue(knownTotal) ? Number(knownTotal) : null;
  const ranked = list.filter((r) => hasValue(r.stock_value) && Number(r.stock_value) > 0);
  const excluded = list.length - ranked.length;
  if (!ranked.length) return { state: "none", rows: [], excluded, total };
  if (total === null || !(total > 0)) return { state: "no-denominator", rows: ranked.map((r) => ({ ...r, share: null, cumulative: null })), excluded, total };
  let run = 0;
  const out = ranked.map((r) => { const v = Number(r.stock_value); run += v; return { ...r, value: v, share: (v / total) * 100, cumulative: (run / total) * 100 }; });
  return { state: "ok", rows: out, excluded, total, topShare: out[out.length - 1].cumulative, valueSum: run };
}

// Category breakdown with signed shares. Shares are only produced when every group value is known and non-negative and the total is positive.
export function categoryShares(groups) {
  const g = (groups || []).filter((x) => x && hasValue(x.known));
  const total = g.reduce((a, x) => a + Number(x.known), 0);
  const ok = g.length > 0 && g.length === (groups || []).filter((x) => x && x.count !== 0).length && g.every((x) => Number(x.known) >= 0) && total > 0;
  return { total: g.length ? total : null, rows: (groups || []).map((x) => ({ ...x, share: ok && hasValue(x.known) ? (Number(x.known) / total) * 100 : null })), shareState: ok ? "ok" : "unavailable" };
}

// ---- Finished goods ------------------------------------------------------------------------------------------------
// Installed server statuses (mos_status of get_mis_finished_goods_sku_page). NORMAL there also holds non-zero stock whose cover is unknown.
export const FG_SERVER_STATUS = Object.freeze({
  ZERO_STOCK: { label: "Zero stock", tone: "danger" }, BELOW_1_MONTH: { label: "Below 1 month", tone: "warn" },
  ONE_TO_THREE_MONTHS: { label: "1 to 3 months", tone: "info" }, NORMAL: { label: "Normal", tone: "ok" }, ABOVE_6_MONTHS: { label: "Above 6 months", tone: "high" },
});
// Corrected, mutually exclusive cover statuses (candidate contract: cover_status). Boundaries follow the installed rule: 1 and 3 belong to "1 to 3", 6 to "3 to 6".
export const FG_COVER = Object.freeze([
  { key: "NEGATIVE_STOCK", label: "Negative stock", tone: "danger", filter: "negative_stock" },
  { key: "ZERO_STOCK", label: "Zero stock", tone: "danger", filter: "zero_stock" },
  { key: "BELOW_1_MONTH", label: "Below 1 month", tone: "warn", filter: "below_1_month" },
  { key: "ONE_TO_THREE_MONTHS", label: "1 to 3 months", tone: "info", filter: "one_to_three_months" },
  { key: "THREE_TO_SIX_MONTHS", label: "3 to 6 months", tone: "ok", filter: "three_to_six_months" },
  { key: "ABOVE_6_MONTHS", label: "Above 6 months", tone: "high", filter: "above_6_months" },
  { key: "COVER_UNAVAILABLE", label: "Cover not available", tone: "muted", filter: "cover_unavailable" },
]);
export const fgCoverOf = (key) => FG_COVER.find((c) => c.key === key) || null;

// Row presentation of a status: the server value is shown as returned. When the installed server says NORMAL for stock without a
// cover figure the label says so explicitly (a visible annotation, not a silent reclassification).
export function fgRowStatus(row) {
  if (!row) return { key: "", label: "Not available", tone: "muted", note: "" };
  if (row.cover_status) {
    const c = fgCoverOf(row.cover_status);
    if (!c) return { key: String(row.cover_status), label: String(row.cover_status), tone: "muted", note: "" };
    const stock = hasValue(row.stock_overall) ? Number(row.stock_overall) : null;
    const fc = hasValue(row.forecast_overall) ? Number(row.forecast_overall) : null;
    if (c.key === "COVER_UNAVAILABLE") {
      // The server folds four different situations into one status; the row's own fields say which one applies.
      if (stock === null) return { key: c.key, label: "Stock unavailable", tone: "muted", note: "The stock for at least one location is not available from an accepted, reconciled source, so no total or cover is calculated. It is not zero." };
      // Known traded stock has no manufacturing forecast or cover by design; the label says so (a real commercial forecast is never suppressed: this branch is reached only without one).
      if (fc === null && row.is_traded_product === true) return { key: c.key, label: "Cover not available — traded stock", tone: "muted", note: "Manufacturing cover is not applicable to traded stock. The stock is held and valued commercially; no forecast or cover is inferred." };
      if (fc === null) return { key: c.key, label: "Forecast unavailable", tone: "muted", note: "No forecast is available for at least one location, so the forecast total and months of stock are not calculated. A missing forecast is not zero demand." };
      if (fc <= 0) return { key: c.key, label: "Zero forecast", tone: "muted", note: "The forecast is explicitly zero, so months of stock cannot be calculated (division by zero demand). This is not a shortage or a surplus." };
      return { key: c.key, label: c.label, tone: c.tone, note: "Months of stock could not be calculated from the stock and forecast supplied." };
    }
    if (c.key === "ZERO_STOCK") {
      const why = fc === null ? "No forecast is available, so there is no demand evidence." : fc <= 0 ? "The forecast is zero, so there is no demand evidence." : "Forecast demand exists for this SKU.";
      return { key: c.key, label: c.label, tone: c.tone, note: `Confirmed zero stock in every location. ${why} Zero stock alone is not a confirmed shortage.` };
    }
    return { key: c.key, label: c.label, tone: c.tone, note: "" };
  }
  const s = FG_SERVER_STATUS[row.mos_status];
  if (!s) return { key: "", label: row.mos_status ? String(row.mos_status) : "Not available", tone: "muted", note: "" };
  if (row.mos_status === "NORMAL" && !hasValue(row.mos_overall)) return { key: "NORMAL", label: "Normal · no cover figure", tone: "muted", note: "The installed status is NORMAL, but the source records no months-of-stock figure for this SKU, so the cover is unknown." };
  return { key: row.mos_status, label: s.label, tone: s.tone, note: "" };
}

// One location cell of the distribution heatmap, from that location's own stock, forecast and months of stock. A zero MOS is
// not automatically zero stock, and stock without a cover figure is "no cover figure", never a number.
export function locationCover(stock, forecast, mos) {
  const s = hasValue(stock) ? Number(stock) : null;
  const f = hasValue(forecast) ? Number(forecast) : null;
  const m = hasValue(mos) ? Number(mos) : null;
  if (s === null) return { key: "unreported", label: "Stock unavailable", tone: "muted", band: "x", stock: null, mos: m, forecast: f };
  if (s < 0) return { key: "negative", label: "Negative stock", tone: "danger", band: "neg", stock: s, mos: m, forecast: f };
  if (s === 0) return { key: "none", label: "Zero stock", tone: "muted", band: "none", stock: 0, mos: m, forecast: f };
  if (m === null) {
    if (f === null) return { key: "noforecast", label: "Forecast unavailable", tone: "muted", band: "nocover", stock: s, mos: null, forecast: null };
    if (f <= 0) return { key: "zeroforecast", label: "Zero forecast", tone: "muted", band: "nocover", stock: s, mos: null, forecast: f };
    return { key: "nocover", label: "Cover unavailable", tone: "muted", band: "nocover", stock: s, mos: null, forecast: f };
  }
  const band = m < 1 ? "b1" : m <= 3 ? "b2" : m <= 6 ? "b3" : "b4";
  const label = { b1: "Below 1 month", b2: "1 to 3 months", b3: "3 to 6 months", b4: "Above 6 months" }[band];
  return { key: band, label, tone: { b1: "warn", b2: "info", b3: "ok", b4: "high" }[band], band, stock: s, mos: m, forecast: f };
}
// True when the cell's label is a text state rather than a months-of-stock number.
export const locationCoverIsNumeric = (c) => !!c && c.mos !== null && ["b1", "b2", "b3", "b4"].includes(c.band);
export const FG_LOCATIONS = Object.freeze([
  { key: "ik", label: "IK", name: "IK stock", note: "IK as reported by the stock source; KKD is reported separately, so IK is not all of Kerala." },
  { key: "kkd", label: "KKD", name: "KKD stock", note: "KKD as reported by the stock source, separate from IK." },
  { key: "ok", label: "OK", name: "OK stock", note: "OK as reported by the stock source." },
]);

// Location comparison from a complete scope summary. Shares of stock value need every location known and non-negative.
export function fgLocationTotals(s) {
  if (!s) return null;
  const rows = FG_LOCATIONS.map((l) => ({ ...l, units: hasValue(s[`stock_units_${l.key}`]) ? Number(s[`stock_units_${l.key}`]) : null, value: hasValue(s[`stock_value_${l.key}`]) ? Number(s[`stock_value_${l.key}`]) : null, forecast: hasValue(s[`forecast_units_${l.key}`]) ? Number(s[`forecast_units_${l.key}`]) : null }));
  const known = rows.every((r) => r.value !== null && r.value >= 0);
  const sum = known ? rows.reduce((a, r) => a + r.value, 0) : null;
  const overall = hasValue(s.stock_value_overall) ? Number(s.stock_value_overall) : null;
  // The locations must add up to the reported overall (to the paisa) before shares are drawn.
  const reconciles = known && overall !== null && Math.abs(sum - overall) < 0.5;
  return { rows: rows.map((r) => ({ ...r, share: reconciles && sum > 0 && r.value !== null ? (r.value / sum) * 100 : null })), overall, reconciles, max: known ? Math.max(0, ...rows.map((r) => r.value)) : null };
}

// ---- Observation completeness ----------------------------------------------------------------------------------------
// Counts of locations (per SKU) with no stock or no forecast observation in the scope. A missing observation is never zero.
export function fgDataGaps(scope) {
  const st = scope && hasValue(scope.missing_stock_cells) ? Number(scope.missing_stock_cells) : null;
  const fc = scope && hasValue(scope.missing_forecast_cells) ? Number(scope.missing_forecast_cells) : null;
  const reported = st !== null && fc !== null;
  return { stockCells: st, forecastCells: fc, reported, complete: reported && st === 0 && fc === 0, stockComplete: st === 0, forecastComplete: fc === 0 };
}
// Which locations lack a stock or a forecast observation on a row (for exports and detail text).
export function fgRowAvailability(row) {
  const out = { stock: [], forecast: [] };
  for (const l of FG_LOCATIONS) {
    if (!hasValue(row?.[`stock_${l.key}`])) out.stock.push(l.label);
    if (!hasValue(row?.[`forecast_${l.key}`])) out.forecast.push(l.label);
  }
  return out;
}
const round2 = (v) => Math.round(v * 100) / 100;
// Whole-business reconciliation of reported godown stock (server evidence object, independent of any search or filter).
// A component is its value, or zero only when the server counted no rows for it; otherwise it is unavailable. A difference is
// calculated only from complete evidence: all three godowns accepted and reconciled and every component and the total known.
export const FG_RECON_PARTS = Object.freeze([
  { key: "active", label: "Manufactured active stock + held traded stock", note: "The commercial finished goods position: stock of active manufactured SASV SKUs plus stock held for traded products, whether or not their SKUs are commercially active. Traded stock is bought-in goods and has no manufacturing cover.", tone: "active" },
  { key: "inactive", label: "Inactive manufactured residual stock", note: "Stock still held against manufactured SKUs that are no longer active. Outside active coverage.", tone: "inactive" },
  { key: "other", label: "Other manufacturing unit stock", note: "Products of other manufacturing units. They are not SASV products, have no SASV SKU, and are not part of SASV demand coverage.", tone: "other" },
  { key: "unclassified", label: "Unclassified stock", note: "Stock lines that could not be assigned to a godown, an SASV SKU or another manufacturing unit.", tone: "unclassified" },
]);
export function fgReconciliation(evidence, activeValue, byOrigin) {
  if (!evidence || typeof evidence !== "object") return { state: "unavailable", parts: [], total: null, difference: null };
  const n = (v) => (hasValue(v) ? Number(v) : null);
  const part = (value, rows) => (n(value) !== null ? n(value) : hasValue(rows) && Number(rows) === 0 ? 0 : null);
  const cov = evidence.coverage || {};
  const godowns = [["HO_IK", "IK"], ["KKD", "KKD"], ["HO_OK", "OK"]];
  const unaccepted = godowns.filter(([k]) => cov[k] !== true).map(([, l]) => l);
  const values = {
    active: n(activeValue),
    inactive: part(evidence.inactive_value, evidence.inactive_rows),
    other: part(evidence.other_unit_value, evidence.other_unit_rows),
    unclassified: part(evidence.unclassified_value, evidence.unclassified_rows),
  };
  const rows = { inactive: n(evidence.inactive_rows), other: n(evidence.other_unit_rows), unclassified: n(evidence.unclassified_rows) };
  const parts = FG_RECON_PARTS.map((p) => ({ ...p, value: values[p.key], rows: rows[p.key] ?? null }));
  const total = n(evidence.raw_value);
  const missing = parts.filter((p) => p.value === null).map((p) => p.label);
  const calculable = unaccepted.length === 0 && total !== null && missing.length === 0;
  const sum = calculable ? parts.reduce((a, p) => a + p.value, 0) : null;
  const difference = calculable ? round2(total - sum) : null;
  const reconciled = calculable && Math.abs(difference) < 0.5;
  const reasons = [];
  if (unaccepted.length) reasons.push(`stock for ${unaccepted.join(", ")} is not an accepted and reconciled source`);
  if (total === null) reasons.push("the total reported godown stock is not available");
  if (missing.length) reasons.push(`${missing.join(", ").toLowerCase()} ${missing.length === 1 ? "is" : "are"} not available`);
  const stackable = reconciled && total > 0 && parts.every((p) => p.value >= 0);
  // Origin split of the commercial line (server: stock_value_by_origin) and its cross-check with the evidence's traded stock.
  const bo = byOrigin && typeof byOrigin === "object" ? byOrigin : null;
  const origin = { manufactured: bo && n(bo.manufactured) !== null ? n(bo.manufactured) : null, traded: bo && n(bo.traded) !== null ? n(bo.traded) : null, evidenceTraded: n(evidence.traded_value) };
  const originConsistent = origin.traded !== null && origin.evidenceTraded !== null ? Math.abs(origin.traded - origin.evidenceTraded) < 0.5 : null;
  const originSumsToActive = origin.manufactured !== null && origin.traded !== null && values.active !== null ? Math.abs(origin.manufactured + origin.traded - values.active) < 0.5 : null;
  return { state: reconciled ? "reconciled" : calculable ? "difference" : "incomplete", parts, total, sum, difference, reconciled, calculable, reasons, stackable, unaccepted, asOf: evidence.as_of || null, origin, originConsistent, originSumsToActive };
}

// Per-source snapshot dates of the materials stock (rm, plm, consumable, fuel). Never collapsed into an invented common date.
export const INV_SOURCE_LABELS = Object.freeze({ rm: "Raw Material", plm: "Packing Material", consumable: "Consumables", fuel: "Fuel" });
export function inventorySourceDates(sd) {
  if (!sd || typeof sd !== "object") return { state: "unreported", entries: [] };
  const entries = Object.keys(INV_SOURCE_LABELS).map((k) => ({ key: k, label: INV_SOURCE_LABELS[k], date: sd[k] ? String(sd[k]).slice(0, 10) : null }));
  const known = entries.filter((e) => e.date);
  if (!known.length) return { state: "unreported", entries };
  const dates = known.map((e) => e.date).sort();
  const distinct = [...new Set(dates)];
  const missing = entries.filter((e) => !e.date);
  const common = !missing.length && distinct.length === 1 ? distinct[0] : null;
  return { state: common ? "common" : "differs", common, entries, missing, earliest: dates[0], latest: dates[dates.length - 1] };
}

// ---- Exports -------------------------------------------------------------------------------------------------------
// Context lines first (scope, mode, filters, sort, source time), then a header and native numeric values. Safe against formula injection.
export function buildContextCsv(lines, columns, rows) {
  const out = (lines || []).filter(Boolean).map((l) => csvCell(l));
  out.push(columns.map((c) => csvCell(c.label)).join(","));
  for (const r of rows) out.push(columns.map((c) => csvCell(c.get(r))).join(","));
  return out.join("\r\n") + "\r\n";
}
const nz = (v) => (hasValue(v) ? Number(v) : "");
export const INV_EXPORT_COLUMNS = Object.freeze([
  { label: "Code", get: (r) => r.code ?? "" }, { label: "Item", get: (r) => r.item_name ?? "" }, { label: "Category", get: (r) => r.category_label ?? "" },
  { label: "Subcategory", get: (r) => r.subcategory_label ?? "" }, { label: "Group", get: (r) => r.group_label ?? "" }, { label: "Subgroup", get: (r) => r.subgroup_label ?? "" },
  { label: "Source", get: (r) => r.source_label ?? "" }, { label: "Quantity", get: (r) => nz(r.qty_value) }, { label: "Unit", get: (r) => r.uom ?? "" },
  { label: "Average rate (INR)", get: (r) => nz(r.avg_rate_value) }, { label: "Stock value (INR)", get: (r) => nz(r.stock_value) }, { label: "Status", get: (r) => inventoryRowFlags(r).map((f) => f.label).join("; ") },
]);
// Materials export columns; the per-source snapshot date is resolved from the analytics source_dates (blank = not reported).
export const invExportColumns = (sourceDates) => Object.freeze([...INV_EXPORT_COLUMNS, { label: "Stock snapshot date", get: (r) => (sourceDates && r.source_kind && sourceDates[r.source_kind] ? String(sourceDates[r.source_kind]).slice(0, 10) : "") }]);
export const FG_EXPORT_COLUMNS = Object.freeze([
  { label: "SKU id", get: (r) => r.sku_id ?? "" }, { label: "Product id", get: (r) => r.product_id ?? "" }, { label: "Item", get: (r) => r.item ?? "" },
  { label: "Pack size", get: (r) => nz(r.pack_size) }, { label: "Unit", get: (r) => r.uom ?? "" }, { label: "Classification", get: (r) => r.classification ?? "" },
  ...["ik", "kkd", "ok", "overall"].flatMap((k) => [
    { label: `Stock ${k.toUpperCase()}`, get: (r) => nz(r[`stock_${k}`]) }, { label: `Forecast ${k.toUpperCase()}`, get: (r) => nz(r[`forecast_${k}`]) },
    { label: `Months of stock ${k.toUpperCase()}`, get: (r) => nz(r[`mos_${k}`]) }, { label: `Stock value ${k.toUpperCase()} (INR)`, get: (r) => nz(r[`stock_value_${k}`]) },
  ]),
  { label: "Origin", get: (r) => (r.is_traded_product === true ? "Traded" : r.is_traded_product === false ? "Manufactured" : "") },
  { label: "Cover status", get: (r) => fgRowStatus(r).label },
  { label: "Stock unavailable in", get: (r) => fgRowAvailability(r).stock.join("; ") }, { label: "Forecast unavailable in", get: (r) => fgRowAvailability(r).forecast.join("; ") },
  { label: "Same IK and OK MRP", get: (r) => (r.shade_flag === true ? "Yes" : r.shade_flag === false ? "No" : "") },
]);
// An export is accepted only when the server says it holds the complete filtered scope and the row count matches the stated total.
export function exportIsComplete(rows, total, scope) {
  return Array.isArray(rows) && rows.length > 0 && scope === "ALL_FILTERED" && hasValue(total) && rows.length === Number(total);
}

// Chunked complete-scope export (the API caps a response at about 1,000 rows, so a large scope is read in bounded pages). The pages
// are accepted only if they form ONE consistent, complete set: the same stated total on every page, full pages except the last,
// unique identities and a row count equal to that total. Anything else is a failure and no file is produced.
export function verifyExportPages(pages, { total, pageSize, key }) {
  const fail = (reason) => ({ ok: false, reason, rows: [] });
  if (!Array.isArray(pages) || !pages.length) return fail("No rows were returned.");
  const stated = new Set(pages.map((p) => (p[0] ? Number(p[0].total_rows) : NaN)));
  if (stated.size !== 1) return fail("The matching row count changed while the export was being read.");
  const t = [...stated][0];
  if (!Number.isFinite(t) || (hasValue(total) && Number(total) !== t)) return fail("The matching row count changed while the export was being read.");
  for (let i = 0; i < pages.length - 1; i++) if (pages[i].length !== pageSize) return fail("A page of the export was short, so the set may be incomplete.");
  const rows = pages.flat();
  if (rows.length !== t) return fail(`The export returned ${rows.length} of ${t} matching rows.`);
  const seen = new Set();
  for (const r of rows) { const k = key(r); if (seen.has(k)) return fail("A row appeared twice across pages, so the set is not consistent."); seen.add(k); }
  return { ok: true, reason: "", rows, total: t };
}
