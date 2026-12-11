// Management Alerts presentation model (R8, canonical). Pure: it reads the rows alertsViewModel() normalised from the canonical
// ei_management_alerts() response and only arranges them for display. It never requests data and never classifies, words, ranks, values,
// thresholds or re-derives a finding: the kind, area, title, unit, explanation, comparison, exposure, denominator, entities, deep link and
// publication all come from the server row. What lives here is display plumbing only: area display names for the server's area codes, the
// wording of the two status concepts, ordering by the server rank, and counting rows (counts of assessments, never of affected records).
//
// Two independent status concepts are kept apart on every item:
//   state    = the business assessment (REVIEW / CLEAR / UNAVAILABLE)
//   delivery = the publication of that assessment (PUBLISHED / MISSING / STALE / REFRESH_FAILED)
// `status` is only the manager-facing reading of the pair (see STATUS_TEXT); neither source value is changed or merged.

export const ALERT_KINDS = Object.freeze([["business", "Business alerts"], ["integrity", "Data integrity"]]);
const KIND_OF = Object.freeze({ BUSINESS: "business", DATA_INTEGRITY: "integrity" });
// A kind the server adds later is shown in its own neutral partition rather than forced into one of the two.
export const alertKindOf = (raw) => KIND_OF[String(raw || "").toUpperCase()] || "other";
export const alertKindLabel = (id) => (ALERT_KINDS.find(([k]) => k === id) || [id, "Other checks"])[1];

const humanise = (s) => String(s || "").toLowerCase().replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
// Display names for the server's area codes. A code not listed is humanised from the code itself, so a new area still appears.
const AREA_LABELS = Object.freeze({ SALES: "Sales", FINANCE: "Finance", FINISHED_GOODS: "Finished goods", MATERIALS: "Materials", PRODUCTION: "Production" });
export const alertAreaId = (raw) => (String(raw || "").trim() ? String(raw).trim().toLowerCase() : "other");
export const alertAreaLabel = (raw) => { const k = String(raw || "").trim().toUpperCase(); return k ? AREA_LABELS[k] || humanise(k) : "Other checks"; };
// The lens a canonical area opens its originating view in (navigation only; the destination applies its own permissions).
export const ALERT_AREA_LENS = Object.freeze({ sales: "sales", finance: "finance", finished_goods: "finished-goods", materials: "inventory", production: "production" });

// ---- status wording ---------------------------------------------------------------------------------------------------------------
export const STATUS_TEXT = Object.freeze({
  attention: { label: "Needs attention", tone: "review", note: "The assessment found items that management should look at." },
  opportunity: { label: "Opportunity", tone: "opportunity", note: "A qualifying positive movement. It is for review only; no action is taken here." },
  clear: { label: "No findings", tone: "clear", note: "Nothing was found within the scope and evidence this check covers. It is not an all-clear for the business." },
  source: { label: "Evidence insufficient", tone: "unavailable", note: "The assessment was published, but the source evidence was not sufficient to assess it. This is not a clear result." },
  awaiting: { label: "Awaiting publication", tone: "unavailable", note: "The first authorised assessment has not been published yet. Nothing is known about this check." },
  stale: { label: "Update required", tone: "unavailable", note: "The last published assessment has expired. Its findings are withheld until it is updated." },
  failed: { label: "Update unsuccessful", tone: "unavailable", note: "The latest attempt to update this assessment did not succeed. Its findings are withheld." },
});
export const STATUS_GROUPS = Object.freeze([
  ["attention", "Needs attention"], ["opportunity", "Opportunities"], ["clear", "No findings"], ["unavailable", "Unavailable"],
]);
export const REASON_GROUPS = Object.freeze([["source", "Evidence insufficient"], ["awaiting", "Awaiting publication"], ["stale", "Update required"], ["failed", "Update unsuccessful"]]);
const DELIVERY_STATUS = Object.freeze({ MISSING: "awaiting", STALE: "stale", REFRESH_FAILED: "failed" });
export function alertStatusOf(it) {
  if (it.delivery && it.delivery !== "PUBLISHED") return DELIVERY_STATUS[it.delivery] || "source"; // an unrecognised delivery state is never read as a finding
  if (it.state === "REVIEW") return it.condition === "OPPORTUNITY" ? "opportunity" : "attention";
  if (it.state === "CLEAR") return "clear";
  return "source";
}
// attention | opportunity | clear | unavailable (the four counts a manager reads first).
export const alertGroupOf = (status) => (["attention", "opportunity", "clear"].includes(status) ? status : "unavailable");

// ---- figures ----------------------------------------------------------------------------------------------------------------------
// "82 WIP batches", "1 SKU". A null count is never a number; with no server unit the neutral word "findings" is used.
export function alertFigure(it) {
  if (it.findings === null || it.state === "UNAVAILABLE" || (it.delivery && it.delivery !== "PUBLISHED")) return { text: "Not available", n: null, unit: "" }; // an unavailable assessment shows no count, whatever the row carries
  const u = it.unit ? (it.findings === 1 ? it.unit.singular : it.unit.plural) : "";
  const unit = u || (it.findings === 1 ? "finding" : "findings");
  return { text: `${it.findings.toLocaleString("en-IN")} ${unit}`, n: it.findings, unit };
}
// "of 1,197" (the eligible observed population) only where the server supplies one.
export const alertDenominator = (it) => (it.denominator !== null && it.denominator !== undefined && it.findings !== null ? it.denominator : null);

// ---- ordering and presentation ---------------------------------------------------------------------------------------------------
const rankOf = (it) => (it.rank === null || it.rank === undefined ? Number.MAX_SAFE_INTEGER : it.rank);
export const compareByRank = (a, b) => (rankOf(a) - rankOf(b)) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

// A period comparison family (for example Sales MTD and FYTD) is grouped by the server's own scope.period, which every row carries (published or not).
// There is no key-suffix inference: a row without a server period belongs to no period family.
export const alertPeriodOf = (it) => (it.scope && typeof it.scope.period === "string" ? it.scope.period.toUpperCase() : "");

// vm = alertsViewModel(...) with state "ok" or "empty". drillOf(item) is the permission-checked destination (or null).
export function alertsPresentation(vm, drillOf = () => null) {
  const items = (vm.items || []).map((it) => {
    const status = alertStatusOf(it);
    const kind = alertKindOf(it.kind);
    return {
      ...it, kind, kindLabel: alertKindLabel(kind), area: alertAreaId(it.area), areaLabel: alertAreaLabel(it.area),
      status, group: alertGroupOf(status), figure: alertFigure(it), period: alertPeriodOf(it), drill: drillOf(it) || null,
    };
  }).sort(compareByRank);
  return { items, summary: alertsSummary(items) };
}

const emptyCounts = () => ({ total: 0, attention: 0, opportunity: 0, clear: 0, unavailable: 0, source: 0, awaiting: 0, stale: 0, failed: 0 });
export function alertCounts(items) {
  const c = emptyCounts();
  for (const x of items) { c.total++; c[x.group]++; if (x.group === "unavailable") c[x.status]++; }
  return c;
}
// Counts of assessments (rows), never of affected entities, and never added across kinds into a single score.
export function alertsSummary(items) {
  const byKind = {};
  for (const [id] of ALERT_KINDS) byKind[id] = alertCounts(items.filter((x) => x.kind === id));
  byKind.other = alertCounts(items.filter((x) => x.kind === "other"));
  const areas = new Set(items.filter((x) => x.group === "attention").map((x) => x.area));
  const dates = items.map((x) => x.evidenceDate).filter(Boolean).sort();
  return { ...alertCounts(items), byKind, attentionAreas: areas.size, latestEvidence: dates.length ? dates[dates.length - 1] : null };
}

// Overview: the assessments that need attention, in the server's own rank order (never by count or value). Opportunities are listed apart.
export const topAttention = (items, n = 4) => items.filter((x) => x.group === "attention").sort(compareByRank).slice(0, n);

// Sales-style period selection. periods are the distinct server periods (in first-rank order) when at least two exist; rows of a period
// family outside the selected period are folded away, every other row is untouched.
export function alertPeriods(items) {
  const seen = [];
  for (const x of items) if (x.period && !seen.includes(x.period)) seen.push(x.period);
  return seen.length > 1 ? seen : [];
}
export function applyPeriod(items, period) {
  const periods = alertPeriods(items);
  if (!periods.length) return items;
  const pick = periods.includes(period) ? period : periods[0];
  return items.filter((x) => !x.period || x.period === pick);
}

// Filters: statuses = attention | opportunity | clear | unavailable (group); reasons = source | awaiting | stale | failed; areas = area ids.
export function filterAlerts(items, { statuses = [], reasons = [], areas = [] } = {}) {
  return items.filter((x) => (!statuses.length || statuses.includes(x.group)) && (!reasons.length || reasons.includes(x.status)) && (!areas.length || areas.includes(x.area)));
}
export function alertAreas(items) {
  const m = new Map();
  for (const x of items) if (!m.has(x.area)) m.set(x.area, { id: x.area, label: x.areaLabel, n: 0 });
  for (const x of items) m.get(x.area).n++;
  return [...m.values()];
}
