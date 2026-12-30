// Periodic Management Reporting — presentation model (pure, DOM-free).
// Arranges server section payloads for display. It never derives a business figure: no growth, no totals across incompatible units,
// no completion, no plan attainment. Counts are counts of rows the server returned; quantities stay in their own unit.
import { hasPayload, num, statusInfo, fmtInrFull, fmtInt, fmtDate, fmtDateShort, fmtInstant, MATERIAL_CLASS } from "./periodic-reporting-contract.js?v=20261230-pr40";
import { summaryModel, groupBatches, pipelineRow, skuRowModel, exceptionModel, pipelineStateLabel, evidenceLabel, measureLabel, humanise, productLabel } from "./ei-production-model.js?ei-r8=24";

export const sec = (doc, key) => (doc?.sections && doc.sections[key]) || null;
export const dataOf = (doc, key) => { const s = sec(doc, key); return hasPayload(s) ? s.data : null; };
const arr = (v) => (Array.isArray(v) ? v : []);
const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);

/** Why a section has no figures: "OK", "RESTRICTED" (the server withheld it for the reader's access), "FAILED" (it could not be read) or "MISSING". A failed read is never described as a permission. */
export function sectionState(doc, key) {
  const s = sec(doc, key);
  return !s ? "MISSING" : hasPayload(s) ? "OK" : s.status === "WITHHELD" ? "RESTRICTED" : "FAILED";
}
/** One sentence for an area without figures. subject is plural ("Sales figures"). */
export function sectionWhy(doc, key, subject) {
  const st = sectionState(doc, key);
  return st === "RESTRICTED" ? `${subject} are outside the access used for this report.` : st === "FAILED" ? `${subject} could not be read for this report. Generate the report again.` : `${subject} are not available for this report.`;
}

// ---- sales ---------------------------------------------------------------------------------------------------------------------------
// Optional server evidence (SALES_IMPORT_EVIDENCE_V2): the days whose latest sales import, for the company that owns the date, was accepted and read a source file
// that was itself validated and fetched after the day closed. Only this proves a day without sales, or that a figure is complete. An older server does not send it, and then no empty day is confirmed.
function importEvidence(o) {
  const e = obj(o?.import_evidence);
  if (!e || e.contract !== "SALES_IMPORT_EVIDENCE_V2" || !Array.isArray(e.confirmed_empty_dates)) return null;
  const days = num(e.days), confirmed = num(e.confirmed_days), busy = num(e.in_progress_days), failed = num(e.failed_days), unrecorded = num(e.no_record_days), span = daysOf(o.from, o.to), empty = e.confirmed_empty_dates.map(ymd);
  return [days, confirmed, busy, failed, unrecorded].includes(null) || !(days > 0) || days !== span.length || confirmed + busy + failed + unrecorded > days || empty.length > confirmed || new Set(empty).size !== empty.length || empty.some((x) => !span.includes(x)) ? null : { days, confirmed, busy, failed, unrecorded, empty };
}
export function salesTriple(doc, key) {
  const d = dataOf(doc, key);
  if (!obj(d)) return null;
  const one = (o, historical = false) => (obj(o) ? { historical, amount: num(o.observed_mapped_amount), status: o.status || "", from: o.from || null, to: o.to || null, watermark: o.source_watermark || null, reason: o.unavailable_reason || null, availability: obj(o.availability) ? o.availability.state || null : null, latest: ymd(o.availability?.latest_mapped_date), evidence: importEvidence(o) } : null);
  return { current: one(d.current), previous: one(d.previous), prior: one(d.prior_year, true), hasPrevious: "previous" in d };
}
// What the coverage section says about one day of the report's own month. It names the latest import job but neither its company nor whether its source was accepted, and the server marks an empty day
// NO_RAW_ROWS_NOT_CERTIFIED. So it can qualify a day that has rows, and never proves a day without sales.
const DAY_MS = 86400000, IST_OPEN = (day) => Date.parse(`${day}T00:00:00+05:30`);
export function salesDayEvidence(doc, day) {
  const x = arr(dataOf(doc, "sales_coverage")?.days).filter(obj).find((r) => ymd(r.transaction_date) === day);
  if (!x) return { state: "NO_EVIDENCE", at: null };
  const close = IST_OPEN(day) + DAY_MS, rows = num(x.raw_rows), st = String(x.latest_job_status || "").toLowerCase();
  const loaded = Date.parse(x.raw_inserted_at || "") || 0, fin = st === "done" ? Date.parse(x.latest_job_finished_at || "") || 0 : 0;
  const at = loaded ? new Date(loaded).toISOString() : null, busy = st === "queued" || st === "in_progress";
  if (rows > 0 && loaded >= close) return { state: busy ? "REIMPORTING" : st === "error" ? "LATER_FAILED" : fin >= close ? "COMPLETE" : "NO_EVIDENCE", at };
  if (busy) return { state: "IMPORTING", at: null };
  if (st === "error") return { state: "IMPORT_FAILED", at };
  if (rows > 0 && loaded) return { state: "BEFORE_CLOSE", at };
  if ((rows === 0 || (rows === null && x.state === "NO_RAW_ROWS_NOT_CERTIFIED")) && fin >= close) return { state: "EMPTY_NOT_CERTIFIED", at: null };
  return { state: "NO_EVIDENCE", at: null };
}
const daysOf = (from, to) => { const out = []; if (!ymd(from) || !ymd(to)) return out; for (let t = Date.parse(`${ymd(from)}T00:00:00Z`); t <= Date.parse(`${ymd(to)}T00:00:00Z`) && out.length < 32; t += DAY_MS) out.push(new Date(t).toISOString().slice(0, 10)); return out; };
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const spanText = (from, to) => (!ymd(from) || !ymd(to) ? "this period" : ymd(from) === ymd(to) ? `${WD[new Date(`${ymd(to)}T00:00:00Z`).getUTCDay()]} ${fmtDate(ymd(to))}` : `${fmtDate(ymd(from))} to ${fmtDate(ymd(to))}`);
const shortSpan = (from, to) => (ymd(from) === ymd(to) ? fmtDateShort(ymd(to)) : `${fmtDateShort(ymd(from))} to ${fmtDateShort(ymd(to))}`);
/** How far the source supports a period's sales. PROVISIONAL is the server's own status for sales whose completeness it does not certify. */
export const SALES_EVIDENCE = Object.freeze({ CONFIRMED: "Confirmed", NO_SALES: "Confirmed, no sales", PROCESSING: "Import in progress", FAILED: "Latest import failed", HISTORICAL: "Historical, not verified", PROVISIONAL: "Provisional", UNCONFIRMED: "No accepted import on record", NOT_YET: "Not yet available", NONE: "—" });
/**
 * One reading of a period's sales, for every surface: { state, value, short, note, brief, evidence }. value is null when an amount is shown; note is the full explanation (details and PDF),
 * brief the one line for the summary and the infographic ("" when the value already says it), evidence a key of SALES_EVIDENCE.
 * OBSERVED | ZERO (rows that net to nil) | PART_DAY (imported before the last day closed) | PARTIAL (the source stops inside the period) |
 * NONE (no sales, confirmed by the accepted import) | UNCONFIRMED (nothing on record and nothing confirms it) | HISTORICAL (the same, for last year's period) | FAILED | IMPORTING | NOT_YET | INCOMPLETE | MISSING.
 */
export function salesReading(doc, m) {
  const out = (state, value, short, note, brief, evidence) => ({ state, value, short, note, brief, evidence });
  if (!m) return out("MISSING", "Not available", "not available", "", "", "NONE");
  const span = spanText(m.from, m.to), days = daysOf(m.from, m.to), ev = m.evidence, seen = days.map((d) => salesDayEvidence(doc, d)), last = seen[seen.length - 1], on = shortSpan(m.from, m.to), lastOn = shortSpan(m.to, m.to), full = days.length > 1 ? "period" : "day";
  const busy = ev?.busy > 0 || seen.some((x) => x.state === "IMPORTING"), failed = ev?.failed > 0 || seen.some((x) => x.state === "IMPORT_FAILED" || x.state === "LATER_FAILED");
  if (m.amount !== null) {
    const none = new Set(ev?.empty || []), kept = busy ? "PROCESSING" : failed ? "FAILED" : ev && ev.confirmed === ev.days && !seen.some((x) => x.state === "BEFORE_CLOSE") ? "CONFIRMED" : m.historical ? "HISTORICAL" : "PROVISIONAL";
    if (m.availability === "SOURCE_LAGS_REQUEST" && !(m.latest && days.length < 32 && days.filter((d) => d > m.latest).every((d) => none.has(d)))) return out("PARTIAL", null, "", "", "", busy ? "PROCESSING" : failed ? "FAILED" : "PROVISIONAL");
    const part = (note, brief, evidence) => out("PART_DAY", null, "", note, brief, evidence);
    if (last?.state === "IMPORTING") return part(`Sales for ${spanText(m.to, m.to)} are still being imported, so this is not a full figure. Generate the report again when the import finishes.`, `Provisional: sales for ${lastOn} are still being imported.`, "PROCESSING");
    if (last?.state === "BEFORE_CLOSE") return part(`Sales for ${spanText(m.to, m.to)} were last imported at ${fmtInstant(last.at)}, before the day closed, so this is not a full ${full}. Generate the report again after the next sales import.`, `Provisional: sales for ${lastOn} were imported before the day closed.`, "PROVISIONAL");
    if (last?.state === "IMPORT_FAILED") return part(`The latest sales import for ${spanText(m.to, m.to)} failed, so this may not be a full figure. Generate the report again after the next sales import.`, `Provisional: the latest sales import for ${lastOn} failed.`, "FAILED");
    const again = seen.some((x) => x.state === "IMPORT_FAILED") ? `The latest sales import for part of ${span} failed, so this may not be a full figure.` : seen.some((x) => x.state === "LATER_FAILED") ? `A later sales import for ${days.length > 1 ? "part of " : ""}${span} failed. The figure is from the import before it.` : "";
    const said = again ? `Provisional: a later sales import for ${on} failed.` : "";
    return m.amount === 0 ? out("ZERO", null, "", `The sales recorded for ${span} net to zero.${again ? ` ${again}` : ""}`, said || `Sales for ${on} net to zero.`, kept) : out("OBSERVED", null, "", again, said, kept);
  }
  if (ev && ev.empty.length === ev.days && !busy && !failed && seen.every((x) => ["NO_EVIDENCE", "EMPTY_NOT_CERTIFIED"].includes(x.state))) return out("NONE", "No sales recorded", "no sales recorded", `No sales were recorded ${days.length > 1 ? "from" : "on"} ${span}; the accepted import confirms it.`, "", "NO_SALES");
  if (busy) return out("IMPORTING", "Import in progress", "import in progress", `Sales for ${span} are being imported. Generate the report again when the import finishes.`, "", "PROCESSING");
  if (failed) return out("FAILED", "Import failed", "import failed", `The latest sales import for ${span} failed. No sales are on record, and this is not treated as zero.`, "", "FAILED");
  if (m.reason === "SALES_NOT_YET_AVAILABLE" || ["NOT_AVAILABLE_FOR_PERIOD", "NO_SALES_DATA"].includes(m.availability)) return out("NOT_YET", "Not yet available", "not yet available", `Sales for ${span} are not yet available${m.latest ? `: the sales records run to ${fmtDate(m.latest)}` : ""}. This is not a zero.`, m.latest ? `Sales records run to ${fmtDateShort(m.latest)}.` : "", "NOT_YET");
  if (m.reason === "NO_TRANSACTIONS_RECORDED") return m.historical
    ? out("HISTORICAL", "No sales data available", "no sales data available", `No historical sales records or confirmed import are available for ${span}. This is not treated as zero sales.`, "", "HISTORICAL")
    : out("UNCONFIRMED", "Not confirmed", "not confirmed", `No sales are on record for ${span}, and no accepted import confirms it yet, so this is not treated as zero.`, "", "UNCONFIRMED");
  if (m.status === "PARTIAL") return out("INCOMPLETE", "Not fully valued", "not fully valued", `Some sales lines for ${span} have no usable amount, so no total is shown.`, "", "PROVISIONAL");
  return out("MISSING", "Not available", "not available", "", "", "NONE");
}
export function salesDaily(doc) {
  const d = dataOf(doc, "sales_daily");
  const rows = arr(d?.rows).map((r) => ({ from: r.from || null, to: r.to || null, amount: num(r.observed_mapped_amount), status: r.status || "", reason: r.unavailable_reason || null, state: obj(r.availability) ? r.availability.state || null : null, watermark: r.source_watermark || null, evidence: importEvidence(r), latest: ymd(r.availability?.latest_mapped_date) }));
  // A weekly report always lists its seven calendar days. A day with no amount is either "no transactions recorded" (the source covers the day and holds no
  // rows) or "unavailable" (the source does not yet reach the day); it is never shown as a zero.
  const start = typeof doc?.from === "string" ? doc.from.slice(0, 10) : null;
  const by = new Map(rows.map((r) => [r.from, r]));
  const days = start && /^\d{4}-\d{2}-\d{2}$/.test(start) ? Array.from({ length: 7 }, (_, i) => { const dt = new Date(`${start}T00:00:00Z`); dt.setUTCDate(dt.getUTCDate() + i); return dt.toISOString().slice(0, 10); }) : rows.map((r) => r.from);
  return days.map((day) => {
    const r = by.get(day) || { from: day, to: day, amount: null, status: "", reason: null, state: null, watermark: null };
    const reading = r.amount !== null && r.amount !== undefined ? "AMOUNT" : r.reason === "NO_TRANSACTIONS_RECORDED" ? "NO_TRANSACTIONS" : r.reason === "SALES_NOT_YET_AVAILABLE" || r.state === "NOT_AVAILABLE_FOR_PERIOD" || r.state === "NO_SALES_DATA" || r.state === "SOURCE_LAGS_REQUEST" ? "UNAVAILABLE" : by.has(day) ? "UNAVAILABLE" : "NOT_REPORTED";
    const said = reading === "AMOUNT" || reading === "NOT_REPORTED" ? null : salesReading(doc, { ...r, availability: r.state });
    return { ...r, reading: said?.state === "NONE" ? "NO_TRANSACTIONS" : reading, verified: said?.state === "NONE", text: said && said.state !== "MISSING" ? (said.state === "UNCONFIRMED" ? "No sales on record; not confirmed" : said.value) : reading === "UNAVAILABLE" ? "Unavailable" : reading === "NOT_REPORTED" ? "Not reported" : null };
  });
}
/** Raw and mapped sales rows for the days of the period, from the coverage section (the days carry their own state; nothing is inferred). */
export function salesCoverageDays(doc) {
  const d = dataOf(doc, "sales_coverage"), from = typeof doc?.from === "string" ? doc.from.slice(0, 10) : null, to = typeof doc?.to === "string" ? doc.to.slice(0, 10) : null;
  if (!obj(d) || !from || !to) return null;
  const by = new Map(arr(d.days).filter(obj).map((x) => [String(x.transaction_date || "").slice(0, 10), x]));
  const lag = new Set(arr(d.days_not_yet_available).map((x) => String(x).slice(0, 10)));
  const proven = new Set(importEvidence(dataOf(doc, "sales")?.current)?.empty || []);
  const rows = [];
  for (let t = new Date(`${from}T00:00:00Z`); t.toISOString().slice(0, 10) <= to; t.setUTCDate(t.getUTCDate() + 1)) {
    const day = t.toISOString().slice(0, 10), x = by.get(day), raw = x ? num(x.raw_rows) : null, mapped = x ? num(x.mapped_rows) : null;
    const reading = lag.has(day) ? "Not yet available from the source" : !x || (raw === null && mapped === null) ? (proven.has(day) ? "No sales recorded; accepted import" : "No rows recorded; not confirmed") : salesDayEvidence(doc, day).state === "BEFORE_CLOSE" ? "Imported before the day closed" : raw === null || mapped === null ? "Counts not stated" : raw === mapped ? "Raw and mapped rows agree" : mapped < raw ? `${raw - mapped} raw row${raw - mapped === 1 ? "" : "s"} not mapped` : "More mapped than raw rows";
    rows.push({ date: day, raw, mapped, differs: raw !== null && mapped !== null && raw !== mapped, reading });
  }
  return { rows, differing: rows.filter((r) => r.differs).length, latestMapped: d.latest_mapped_date || null, latestRaw: d.latest_raw_date || null };
}
/** How much of the report period the sales evidence covers. { complete: true } when every day is observed; otherwise the observed days, the last observed date and a plain sentence.
 *  An unobserved day is "not yet available", never a day of zero sales; a partially observed period is never described as complete. null when the coverage section is absent. */
export function salesObservation(doc) {
  const d = dataOf(doc, "sales_coverage"); if (!obj(d)) return null;
  const sy = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null), from = sy(doc?.from), to = sy(doc?.to), through = sy(d.latest_mapped_date);
  if (!from || !to) return null;
  const day = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 86400000, total = day(to) - day(from) + 1;
  // A day that an accepted import confirms as having no sales is observed, even when it is later than the last day with a sale.
  const none = new Set(importEvidence(dataOf(doc, "sales")?.current)?.empty || []), quiet = [...none].filter((x) => (!through || x > through) && x >= from && x <= to).length;
  const lag = arr(d.days_not_yet_available).map(sy).filter((x) => x && x >= from && x <= to && !none.has(x));
  const behind = through && through < to ? Math.max(0, day(to) - Math.max(day(through), day(from) - 1) - quiet) : 0, missing = Math.min(total, Math.max(new Set(lag).size, behind));
  if (!missing) return { complete: true, total, observed: total };
  const observed = total - missing, last = through && through >= from && through < to ? through : null;
  return { complete: false, total, observed, missing, through: last, text: `${last ? `Sales evidence is available only through ${fmtDateOf(last)}: ` : ""}${observed} of ${total} day${total === 1 ? "" : "s"} observed, so the sales figures are partial, not a full ${doc.kind === "daily" ? "day" : doc.kind === "weekly" ? "week" : "month"}. Days not yet available are not zero sales.` };
}
const fmtDateOf = (s) => new Date(`${s}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
/** Raw sales rows that never reach the mapped sales, with their financial significance, exactly as the server's sales_raw_unmapped states them. */
export function rawUnmapped(doc) {
  const d = dataOf(doc, "sales_coverage");
  // The management reports use the report period's own figure (report_period_raw_unmapped: the report context's from-date through the available date), never the month-to-date one.
  // Only a monthly report may fall back to raw_unmapped, because its period is the month; a null report-period field means there is no applicable period.
  const u = !obj(d) ? null : Object.hasOwn(d, "report_period_raw_unmapped") ? d.report_period_raw_unmapped : doc?.kind === "monthly" ? d.raw_unmapped : null;
  if (!obj(u) || u.contract !== "SALES_RAW_UNMAPPED_V1" || u.state === "NOT_ESTABLISHED") return null;
  const rows = num(u.raw_rows), un = num(u.unmapped_rows), val = num(u.unmapped_value), raw = num(u.raw_value), share = num(u.unmapped_value_share_pct);
  if ([rows, un, val, raw].includes(null) || un > rows) return null;
  const NAMES = { SKU_ALIAS_MISSING: "No SKU alias for the item", SKU_ALIAS_AMBIGUOUS: "Item alias matches more than one SKU", GODOWN_ALIAS_MISSING: "No godown alias for the location", GODOWN_ALIAS_AMBIGUOUS: "Location alias matches more than one godown" };
  return { from: u.from || null, to: u.to || null, rows, unmapped: un, value: val, rawValue: raw, share,
    causes: arr(u.causes).filter(obj).map((c) => ({ cause: String(c.cause || ""), label: NAMES[c.cause] || humanText(c.cause), rows: num(c.rows), value: num(c.value), items: num(c.items) })),
    top: arr(u.top_items).filter(obj).map((c) => ({ item: String(c.item || ""), label: NAMES[c.cause] || humanText(c.cause), rows: num(c.rows), value: num(c.value) })) };
}
const humanText = (v) => String(v || "").replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());
/** Raw against mapped rows summed over the period (for the monthly report, which shows a summary instead of a day table). */
export function salesCoverageSummary(doc) {
  const c = salesCoverageDays(doc); if (!c) return null;
  const ok = c.rows.filter((r) => r.raw !== null && r.mapped !== null);
  return { days: c.rows.length, observedDays: ok.length, raw: ok.reduce((a, r) => a + r.raw, 0), mapped: ok.reduce((a, r) => a + r.mapped, 0), differingDays: c.differing, latestMapped: c.latestMapped, latestRaw: c.latestRaw };
}
/** The sales period reading of the sales section: whether the source covers the whole period, only part of it or none of it. */
export function salesAvailability(doc) {
  const d = dataOf(doc, "sales"), c = obj(d?.current) ? d.current : null, a = obj(c?.availability) ? c.availability : null;
  if (!a) return null;
  return { state: a.state || null, latest: a.latest_mapped_date || null, through: a.source_through || null, from: a.requested_from || null, to: a.requested_to || null, reason: c.unavailable_reason || null };
}
/** One management sentence when the period's sales are unavailable, partial or recorded as no transactions; "" when the source covers the period. */
export function salesNotice(doc, { fmt = (x) => x } = {}) {
  const a = salesAvailability(doc);
  if (!a) return "";
  const at = (x) => (x ? fmt(x) : "");
  if (a.state === "NOT_AVAILABLE_FOR_PERIOD" || a.state === "NO_SALES_DATA") return a.latest ? `Sales for this period are not yet available: the sales source runs to ${at(a.latest)}. No figure is shown, and none is shown as zero.` : "Sales for this period are not yet available from the sales source. No figure is shown, and none is shown as zero.";
  if (a.state === "SOURCE_LAGS_REQUEST") return `The sales source runs to ${at(a.through || a.latest)}, before the end of the period. Sales cover the available days only and are not a full-period figure.`;
  if (a.reason === "NO_TRANSACTIONS_RECORDED") return "The sales source covers this period and records no sales transactions for it.";
  return "";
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
export const isUnmapped = (r) => !!r && (r.key === null || r.key === undefined || /^unresolved|missing/i.test(String(r.label || "")));
// Percentage change of an unrounded authoritative amount against a comparison base. Only a positive base gives a meaningful growth rate: a zero,
// negative or unavailable base (or an unavailable current amount) gives null and is never shown as a percentage.
export function pctChange(cur, base) {
  const c = typeof cur === "number" ? cur : cur === null || cur === undefined ? NaN : Number(cur), b = typeof base === "number" ? base : base === null || base === undefined ? NaN : Number(base);
  if (!Number.isFinite(c) || !Number.isFinite(b) || !(b > 0)) return null;
  return ((c - b) / b) * 100;
}
export function fmtChange(p) {
  if (p === null || p === undefined || !Number.isFinite(p)) return "";
  const r = Math.round(Math.abs(p) * 10) / 10;
  return r === 0 ? "0.0%" : `${p > 0 ? "+" : "−"}${r.toLocaleString("en-IN", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}
/** The server's reasons for sales not assigned to a territory (scope statuses), largest first. */
export function unassignedReasons(doc) {
  const d = dataOf(doc, "sales_territory");
  return arr(d?.unassigned_reasons).filter(obj).map((r) => ({ status: String(r.status || ""), value: num(r.sales_value), rows: num(r.parent_rows), ledgers: num(r.source_ledgers), reason: r.reason || null })).filter((r) => r.status).sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
}
const REASON_PHRASE = { CLASSIFICATION_MISSING: ["from {n} debtor{s} whose classification is missing (draft debtor{s})", "classification missing"], KYC_INCOMPLETE: ["with KYC incomplete", "KYC incomplete"], IDENTITY_UNMAPPED: ["whose customer identity is not mapped to a debtor", "identity not mapped"] };
// A note on sales not assigned to a territory: the proportion of the ranked rows and, when the server supplies them, the actual reasons (never a fixed sentence).
export function territoryNote(rows, { short = false, reasons = [], money = (v) => fmtInrFull(v) } = {}) {
  const list = (rows || []).filter((r) => r.current !== null && r.current !== undefined);
  const un = list.filter(isUnmapped);
  if (!un.length) return "";
  const total = list.reduce((a, r) => a + (r.current || 0), 0);
  const val = un.reduce((a, r) => a + (r.current || 0), 0);
  const share = un.every((r) => r.share !== null && r.share !== undefined) ? un.reduce((a, r) => a + r.share, 0) : total > 0 ? (val * 100) / total : null;
  if (share === null || !(share > 0)) return "";
  const pct = `${share.toLocaleString("en-IN", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
  if (short) return `${pct} of sales value is not assigned to a territory`;
  const parts = (reasons || []).filter((r) => r.value !== null && REASON_PHRASE[r.status]).map((r) => { const n = r.ledgers, t = REASON_PHRASE[r.status][0].replace("{n}", n === null ? "some" : String(n)).replace(/\{s\}/g, n === 1 ? "" : "s"); return `${money(r.value)} ${t}`; });
  const lead = share > 50 ? `Most sales (${pct}) are not assigned to a territory; the territory ranking shows assigned territories only.` : `${pct} of sales value is not assigned to a territory.`;
  return parts.length ? `${lead} Of this, ${parts.join("; ")}. Territories are not assigned automatically and KYC is not altered by this report.` : `${lead} The source did not state the reason.`;
}
export const topByCurrent = (rows, n) => rows.filter((r) => r.current !== null).sort((a, b) => b.current - a.current).slice(0, n);

// ---- production ----------------------------------------------------------------------------------------------------------------------
/** The server's own statement of whether a production section had activity: OBSERVED, ESTABLISHED_ZERO (source current, nothing recorded) or UNAVAILABLE (source not current past the period end). Never inferred here. */
export const ACTIVITY_STATES = Object.freeze(["OBSERVED", "ESTABLISHED_ZERO", "UNAVAILABLE"]);
export const activityStateOf = (d) => (obj(d) && ACTIVITY_STATES.includes(d.activity_state) ? d.activity_state : null);
/** Wording for "no bulk receipt" that keeps an established zero apart from an unavailable source. */
export const noReceipts = (x) => { const s = x?.activityState ?? x?.state; return s === "UNAVAILABLE" ? notYet(x) : s === "ESTABLISHED_ZERO" ? "none recorded; source current" : "none recorded"; };
/** Units packed ("filled") or units moved to finished goods ("transferred"): two separate records, never read for each other. { known, text } */
export function activityReading(a, field) {
  const v = a?.[field];
  if (a && v !== null && v !== undefined) return { known: true, text: `${fmtInt(v)} packs` };
  return { known: false, text: a?.state === "UNAVAILABLE" ? "not yet confirmed" : a?.state === "OBSERVED" ? "none recorded" : "not available" };
}
/** One sentence for whatever packing or finished-goods transfer entry is missing, both together when both are; "" when nothing needs saying. Never turns a missing entry into a zero. */
export function activityNote(a, period = "the period", short = false) {
  if (!a) return "";
  const gone = [["filled", "packing"], ["transferred", "FG transfer"]].filter(([f]) => a[f] === null || a[f] === undefined).map((x) => x[1]), what = gone.join(" or ");
  if (a.state === "ESTABLISHED_ZERO") return `No packing or FG transfer entries for ${period}; the work log has moved on to later dates.`;
  if (!gone.length) return "";
  if (a.state === "OBSERVED") return `Other production activity recorded; no ${what} entries for ${period}.`;
  if (a.state === "UNAVAILABLE" && short) return `No ${what} entries yet; ${a.latestActivity ? `the work log ends on ${fmtDate(a.latestActivity)}` : "the work log has no later entry"}.`;
  return a.state === "UNAVAILABLE" ? `No ${what} entries yet for ${period}. ${a.latestActivity ? `The work log ends on ${fmtDate(a.latestActivity)}` : "The work log has no later entry"}, so this is not a confirmed zero.` : "";
}
/** Nothing recorded and the work log has not moved past the period: neither activity nor a zero is established. */
export const notYet = (x) => `not yet confirmed${x?.latestActivity ? ` (work log recorded up to ${fmtDate(x.latestActivity)})` : ""}`;
export const prodSummary = (doc, key) => {
  const d = dataOf(doc, key); if (!obj(d)) return null;
  const m = summaryModel(d), st = activityStateOf(d); if (!m || !st) return m;
  if (st === "UNAVAILABLE") return { ...m, activityState: st, receipts: [], filling: null, transfer: null, latestActivity: d.source_latest_activity_date || null };
  if (st === "ESTABLISHED_ZERO") return { ...m, activityState: st, receipts: [], filling: m.filling ?? { packs: 0 }, transfer: m.transfer ?? { packs: 0 }, latestActivity: d.source_latest_activity_date || null };
  return { ...m, activityState: st };
};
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

export const PIPELINE_ORDER = Object.freeze(["NOT_INITIATED", "WIP", "FG_BULK", "BOTTLED", "MIXED", "TRANSFERRED_ONLY"]);
// One stage palette for the screen, the infographic and the PDF: one teal scale that darkens as a batch advances, so the order reads in colour and in black and white; mixed stages stand apart in violet.
// Amber and red are kept for adverse conditions and are never a stage.
export const STAGE_HEX = Object.freeze({ PLANNED: "#e2e8e9", NOT_INITIATED: "#c0cbcd", WIP: "#5fab9f", FG_BULK: "#24786d", BOTTLED: "#0c4f46", MIXED: "#7a62b3", TRANSFERRED_ONLY: "#147a6c" });
export const STAGE_TONE_KEY = Object.freeze({ PLANNED: "stPlan", NOT_INITIATED: "stNot", WIP: "stWip", FG_BULK: "stFg", BOTTLED: "stBot", MIXED: "stMix", TRANSFERRED_ONLY: "stTr" });
export const PIPELINE_STYLE = STAGE_TONE_KEY;
/** Distinct SKUs behind a period's packs, for one activity: counted from the recorded lines, and stated only when those lines are complete and add up to the reported packs. Otherwise null. */
function activitySkus(doc, field, measure) {
  const packs = prodSummary(doc, "production_summary")?.[field]?.packs ?? null, ops = skuOps(doc, "filling_packing");
  if (packs === null || !ops.complete) return null;
  const lines = ops.rows.filter((r) => r.measure === measure && r.packs !== null);
  if (!lines.length || lines.some((r) => r.sku === null) || Math.abs(lines.reduce((a, r) => a + r.packs, 0) - packs) > 1e-6) return null;
  return new Set(lines.filter((r) => r.packs !== 0).map((r) => String(r.sku))).size;
}
export const transferSkus = (doc) => activitySkus(doc, "transfer", "FG_TRANSFER");
/** Bottling and packing: the server records these lines only from work-log entries marked Done, dated by their completion date. */
export const filledSkus = (doc) => activitySkus(doc, "filling", "FILLING");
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
  return {
    state: s.status, rows, total, complete, counts: order.filter((k) => counts.has(k)).map((k) => ({ state: k, label: pipelineStateLabel(k), n: counts.get(k) })),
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
  // Commencement, chronology and receipts are separate readings: a receipt count is never completion, and commencement is only what the log shows by the cutoff.
  const c = obj(d.commencement) ? d.commencement : null;
  const commencement = c ? { cutoff: d.through || null, byCutoff: num(c.commenced_by_cutoff), valid: num(c.commenced_valid), conflict: num(c.chronology_conflict), sameDay: num(c.same_day_review), after: num(c.commenced_after_cutoff), none: num(c.no_commencement_evidence), notMapped: num(c.not_mapped), note: c.receipt_note || null } : null;
  return { state: s.status, month: d.month, through: d.through, applied: num(d.applied_batches), linked: num(d.linked), withReceipt: num(d.with_receipt), pct: num(d.observed_receipt_pct), rows, warnings: warn, unmapped, reason: s.reason, commencement };
}

// ---- constraints ---------------------------------------------------------------------------------------------------------------------
export const ASSESSMENTS = Object.freeze([
  ["BOOK_STOCK_DEFICIT", "Book-stock deficit", "rust"], ["RESERVATION_CONSTRAINT", "Shared-allocation constraint", "amber"], ["RECEIVING_BACKED", "Receiving-backed", "blue"],
  ["ISSUE_PENDING_STOCK_AVAILABLE", "Issue pending · stock available", "teal"], ["REVIEW", "Review", "grey"],
  ["PHYSICAL_SHORTAGE", "Book-stock gap (earlier server basis)", "grey"], ["STOCK_GAP_RECEIVING_UNKNOWN", "Stock gap · receiving unknown (earlier server basis)", "grey"], ["RESERVATION_OR_EVIDENCE_REVIEW", "Reservation / evidence review (earlier server basis)", "grey"],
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
// Canonical Production Execution Queue gates. A batch is RM-blocked when the queue says RM is not clear for its stage (is_rm_ok_for_stage === false, or
// rm_gate_status RM_BLOCKED) and PM-blocked when is_pm_blocked is true. The ei_periodic_report_document_v1 pipeline rows must carry these fields (server
// dependency, see the receipt); a row without any gate field is "not assessed", never "not blocked". Shortage lines are NOT blocked batches.
export const gateOf = (r) => {
  // A boolean gate is the server's own answer (is_rm_ok_for_stage false = flagged; is_pm_blocked true = flagged). Without it only an explicit gate status
  // counts. RM_EVIDENCE_REVIEW / PM_EVIDENCE_REVIEW and a null boolean mean the evidence is under review: neither flagged nor clear.
  const rs = String(r.rm_gate_status || "").toUpperCase(), ps = String(r.pm_gate_status || "").toUpperCase();
  const rmBool = typeof r.is_rm_ok_for_stage === "boolean", pmBool = typeof r.is_pm_blocked === "boolean";
  const rmKnown = rmBool || ["RM_BLOCKED", "RM_OK", "RM_RECEIVING"].includes(rs), pmKnown = pmBool || ["PM_BLOCKED", "PM_OK"].includes(ps);
  const rm = rmBool ? r.is_rm_ok_for_stage === false : rs === "RM_BLOCKED", pm = pmBool ? r.is_pm_blocked === true : ps === "PM_BLOCKED";
  return { rmKnown, pmKnown, rm: rmKnown ? rm : null, pm: pmKnown ? pm : null, rmReview: !rmKnown && (rs === "RM_EVIDENCE_REVIEW" || (rs !== "" && rs !== "N/A")), pmReview: !pmKnown && (ps === "PM_EVIDENCE_REVIEW" || ps !== "") };
};
// The complete canonical pipeline position: every state the server returns (the six known states first, then any other), with distinct batches (product id +
// batch number, one per row key) and the RM/PM-blocked batches of each. A batch with both blockers is in both columns, so the unique totals are kept apart.
// Management wording for the status column (the governed Executive Intelligence labels are left untouched).
const HISTORICAL_STATE = "TRANSFERRED_ONLY";
// One set of stage names for the daily, weekly and monthly reports, on every surface. FG Bulk and Bottled are separate stages and are never merged.
export const STAGE_NAME = Object.freeze({ PLANNED: "Planned", NOT_INITIATED: "Not Initiated", WIP: "WIP", FG_BULK: "FG Bulk", BOTTLED: "Bottled", MIXED: "Mixed Stages", TRANSFERRED_ONLY: "Transferred" });
export const stageName = (s) => STAGE_NAME[s] || pipelineStateLabel(s);
export function pipelineMatrix(doc) {
  const pv = pipelineVm(doc);
  if (!pv.rows?.length) return null;
  const res = batchResolver(pv), by = new Map(), seen = new Map();
  for (const r of pv.raw) {
    const state = r.primary_state || "UNKNOWN", key = res.key(r.product_id, r.product_name, r.batch_number), g = gateOf(r);
    if (seen.has(key)) continue; // one batch is one row; a repeated key is counted once
    seen.set(key, state);
    const e = by.get(state) || { state, label: stageName(state), batches: 0, rm: 0, pm: 0, either: 0, both: 0, rmKnown: 0, pmKnown: 0, rmUnknown: 0, pmUnknown: 0 };
    e.batches++;
    if (g.rmKnown) { e.rmKnown++; if (g.rm) e.rm++; } else e.rmUnknown++;
    if (g.pmKnown) { e.pmKnown++; if (g.pm) e.pm++; } else e.pmUnknown++;
    if (g.rm || g.pm) e.either++;
    if (g.rm && g.pm) e.both++;
    by.set(state, e);
  }
  // Transferred-only positions are a historical record (some date back to 2025), not part of the active pipeline: they are kept apart and never enter
  // the active total or the material-blockage denominators.
  const order = [...PIPELINE_ORDER.filter((k) => k !== HISTORICAL_STATE), ...[...by.keys()].filter((k) => !PIPELINE_ORDER.includes(k))];
  const fin = (e) => ({ ...e, rmState: e.rmUnknown ? (e.rmKnown ? "partial" : "none") : "full", pmState: e.pmUnknown ? (e.pmKnown ? "partial" : "none") : "full" });
  const rows = order.filter((k) => by.has(k)).map((k) => fin(by.get(k)));
  const history = by.has(HISTORICAL_STATE) ? fin(by.get(HISTORICAL_STATE)) : null;
  const sum = (f) => rows.reduce((a, r) => a + r[f], 0);
  const gate = (k) => (!rows.length ? "none" : rows.every((r) => r[k] === "full") ? "full" : rows.every((r) => r[k] === "none") ? "none" : "partial");
  const total = sum("batches");
  return { rows, history, historyTotal: history ? history.batches : 0, allTotal: seen.size, complete: pv.complete, total, rm: sum("rm"), pm: sum("pm"), either: sum("either"), both: sum("both"), rmAssessed: sum("rmKnown"), pmAssessed: sum("pmKnown"), rmGate: gate("rmState"), pmGate: gate("pmState"), read: ymd(sec(doc, "pipeline")?.retrieved_at), queue: queueEvidence(doc) };
}
// Aggregate queue evidence the server attaches to the pipeline section (matched rows and refresh times); absent means not stated.
function queueEvidence(doc) {
  const d = sec(doc, "pipeline")?.data?.queue_gate_evidence;
  return obj(d) ? { matched: num(d.matched_rows), oldest: ymd(d.oldest_refresh), newest: ymd(d.newest_refresh), monthStart: ymd(d.month_start) } : null;
}
// Book-stock deficit lines of the material constraint section (assessment BOOK_STOCK_DEFICIT: a dated book or plan discrepancy per material and batch).
// These are NOT physical shortages and not blocked batches. Lines, distinct materials and distinct batches are kept apart; a quantity is the server's own
// per-material uncovered figure, shown only for a single unit, never added across units or across competing reservations. Ranking: batches, lines, name.
// An earlier server's PHYSICAL_SHORTAGE lines are a legacy book inference: they are not counted, ranked or described (readable === false).
export const LEGACY_ASSESSMENTS = Object.freeze(["PHYSICAL_SHORTAGE", "STOCK_GAP_RECEIVING_UNKNOWN", "RESERVATION_OR_EVIDENCE_REVIEW"]);
export function deficitInsight(doc, rowsIn) {
  const cv = constraintsVm(doc);
  if (!rowsIn && (!cv.rows || !cv.matrix)) return null;
  const list = rowsIn || cv.rows;
  const legacy = list.filter((r) => LEGACY_ASSESSMENTS.includes(r.assessment)).length;
  const lines = list.filter((r) => r.assessment === "BOOK_STOCK_DEFICIT");
  const res = batchResolver(pipelineVm(doc)), batches = new Set(), mats = new Map();
  for (const r of lines) {
    const bk = res.key(r.product_id, r.product_name, r.batch_number); batches.add(bk);
    const kind = r.kind === "PM" ? "PM" : "RM", mk = r.material_id !== null && r.material_id !== undefined ? `id:${kind}:${r.material_id}` : `n:${norm(r.material)}|${norm(r.uom)}|${kind}`;
    const m = mats.get(mk) || { key: mk, id: r.material_id ?? null, name: r.material || "Unnamed material", kind, uoms: new Set(), lines: 0, batches: new Set(), uncovered: 0, uncoveredKnown: true };
    m.lines++; m.uoms.add(String(r.uom ?? "")); m.batches.add(bk);
    const q = r.shortage === null || r.shortage === undefined ? null : num(r.shortage); if (q === null || Number.isNaN(q)) m.uncoveredKnown = false; else m.uncovered += q;
    mats.set(mk, m);
  }
  const cmp = (x, y) => (x < y ? -1 : x > y ? 1 : 0);
  const ranked = [...mats.values()].map((m) => ({ ...m, batches: m.batches.size, uom: m.uoms.size === 1 ? [...m.uoms][0] || null : null, uncovered: m.uncoveredKnown && m.uoms.size === 1 ? m.uncovered : null }))
    .sort((x, y) => y.batches - x.batches || y.lines - x.lines || cmp(x.name, y.name) || String(x.id ?? x.key).localeCompare(String(y.id ?? y.key)));
  const kindBatches = (k) => new Set(lines.filter((r) => (r.kind === "PM" ? "PM" : "RM") === k).map((r) => res.key(r.product_id, r.product_name, r.batch_number))).size;
  return { complete: cv.complete, readable: legacy === 0, legacy, ambiguous: res.state.ambiguous, lines: lines.length, materials: mats.size, batches: batches.size, top: ranked[0] || null, ranked,
    topRM: ranked.find((m) => m.kind === "RM") || null, topPM: ranked.find((m) => m.kind === "PM") || null,
    rm: lines.filter((r) => r.kind !== "PM").length, pm: lines.filter((r) => r.kind === "PM").length, rmMaterials: ranked.filter((m) => m.kind === "RM").length, pmMaterials: ranked.filter((m) => m.kind === "PM").length,
    rmBatches: kindBatches("RM"), pmBatches: kindBatches("PM") };
}
// Canonical keys of the lines given (product id + batch number), in the order given (the PDF proof counts these from the annexure rows).
export function constraintLineKeys(doc, rows) {
  const res = batchResolver(pipelineVm(doc));
  return (rows || constraintsVm(doc).rows).map((r) => res.key(r.product_id, r.product_name, r.batch_number));
}

// ---- production position and activity -------------------------------------------------------------------------------------------------
// Two logically distinct groups: the CURRENT pipeline position (every batch as the canonical pipeline reads now, by status; not a historical closing position)
// and the ACTIVITY recorded during the selected day, week or month (bulk received, units packed and transferred). Nothing in one group is a share of the other.
export function productionView(doc) {
  const k = doc.kind, ps = prodSummary(doc, "production_summary"), mx = pipelineMatrix(doc);
  const known = !!(mx && mx.complete);
  return {
    known, matrix: mx, total: known ? mx.total : null, inProcess: known ? mx.rows.find((r) => r.state === "WIP")?.batches || 0 : null,
    activity: ps ? { receipts: ps.receipts, filled: ps.filling?.packs ?? null, transferred: ps.transfer?.packs ?? null, state: ps.activityState || null, latestActivity: ps.latestActivity || null } : null, noun: { daily: "the day", weekly: "the week", monthly: "the month" }[k],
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
  return { asOf: d.as_of || null, reportDate: d.report_date || null, scope: obj(d.scope), categories: Array.isArray(d.by_category) ? d.by_category.map((c) => (obj(c) && MATERIAL_CLASS[c.code] ? { ...c, label: MATERIAL_CLASS[c.code] } : c)) : null, sub: arr(d.by_subcategory), statuses: d.statuses ?? null, sourceDates: obj(d.source_dates), limitations: d.source_limitations ?? null, whole: d.whole_business_stock_evidence ?? null, top: d.top ?? null };
}

// ---- materials by category: RM, PM, IND and Unclassified ---------------------------------------------------------------------------------------------------
// get_mis_inventory_scope_analytics returns by_category = [{ code, label, rows, known_value, no_usable_rate }] for RM, PM, IND and UNCLASSIFIED. Further
// per-category evidence is read when the server supplies it (in_stock_rows, zero_rows, negative_rows, missing_quantity_rows and priority_items); until then
// those measures are null ("not available"), never zero. Rows are stock-report lines, not distinct materials.
export const MATERIAL_CATEGORIES = Object.freeze([["RM", "RM", "Raw Materials"], ["PM", "PM", "Packing Materials"], ["IND", "IND", "Indirect Materials & Utilities"], ["UNCLASSIFIED", "Unclassified", "Unclassified"]]);
// Canonical queue blocker evidence (peq_material_blocker_evidence_v1, section material_shortages): distinct batches whose RM or PM gate is actually blocked, with the
// materials that block them. Counts are distinct product + batch number; reasons overlap, so reason counts are never added. No quantity is ever derived from it.
// This is NOT the physical-shortage evidence (book assessments), which stays separate.
export function blockerEvidence(doc) {
  const sd = dataOf(doc, "material_shortages"), d = sd && obj(sd.blocker_evidence) ? sd.blocker_evidence : null;
  if (!d) return null;
  const cats = {};
  for (const c of arr(d.categories).filter(obj)) {
    const kind = c.kind === "PM" ? "PM" : c.kind === "RM" ? "RM" : null;
    if (!kind) continue;
    const items = arr(c.priority_items).filter(obj).map((x) => ({ id: x.material_id ?? null, name: x.material || "Unnamed material", uom: x.uom || null, batches: num(x.affected_batches), lines: num(x.blocker_lines), shortageClass: num(x.shortage_class_batches), unassigned: num(x.unassigned_issue_batches), mandatory: num(x.mandatory_batches), labelOverride: num(x.label_override_batches), rank: num(x.rank), state: x.evidence_state || null }));
    items.sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || (b.batches ?? 0) - (a.batches ?? 0) || (b.lines ?? 0) - (a.lines ?? 0) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    cats[kind] = { kind, assessed: num(c.assessed_batches), blocked: num(c.gate_blocked_batches), explained: num(c.explained_batches), unexplained: num(c.unexplained_batches), lines: num(c.blocker_lines), namedMaterials: num(c.named_materials), state: c.evidence_state || "UNASSESSED", items,
      reasons: arr(c.reason_breakdown).filter(obj).map((x) => ({ cls: String(x.blocker_class || ""), lines: num(x.blocker_lines), batches: num(x.affected_batches) })) };
  }
  const rows = Array.isArray(d.rows) ? d.rows.filter(obj) : null, lineCount = num(d.line_count);
  return { contract: d.contract || null, monthStart: ymd(d.month_start), queueBatches: num(d.queue_batch_count), oldest: ymd(d.oldest_queue_refresh), newest: ymd(d.newest_queue_refresh), lineCount, rowsIncluded: num(d.rows_included), rows, traceComplete: !!rows && lineCount !== null && rows.length === lineCount, cats };
}
export const BLOCKER_CLASS_LABEL = Object.freeze({ RM_SHORTAGE: "Shortage class", UNASSIGNED_ISSUE: "Issue not assigned", MANDATORY: "Mandatory item", LABEL_OVERRIDE: "Label override" });
export const blockerClassLabel = (c) => BLOCKER_CLASS_LABEL[c] || humanise(String(c || "Unspecified").toLowerCase());
export function materialsByCategory(doc) {
  const m = dataOf(doc, "materials") ? inventoryVm(doc, "materials") : null;
  if (!m || !Array.isArray(m.categories)) return null;
  const sh = deficitInsight(doc), be = blockerEvidence(doc), by = new Map(m.categories.filter(obj).map((c) => [String(c.code), c]));
  const opt = (c, k) => (c && c[k] !== undefined && c[k] !== null ? num(c[k]) : null);
  const cols = MATERIAL_CATEGORIES.map(([code, short, label]) => {
    const c = by.get(code);
    const items = Array.isArray(c?.priority_items) ? c.priority_items.filter(obj).map((x) => ({ id: x.item_id ?? x.id ?? null, name: x.name ?? x.item ?? null, uom: x.uom ?? null, stock: num(x.stock_qty ?? x.stock), monthly: num(x.monthly_consumption ?? x.consumption), cover: num(x.months_of_cover ?? x.cover), rank: num(x.rank), basis: x.basis ?? null })).filter((x) => x.name) : [];
    items.sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || (a.cover ?? Infinity) - (b.cover ?? Infinity) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    const kind = code === "RM" || code === "PM" ? code : null;
    const bc = kind && be ? be.cats[kind] || null : null, top = kind && !bc && sh?.readable ? (kind === "RM" ? sh?.topRM : sh?.topPM) || null : null;
    const bt = bc && bc.items[0] ? bc.items[0] : null;
    return { code, short, label, present: !!c, rows: opt(c, "rows"), value: opt(c, "known_value"), noRate: opt(c, "no_usable_rate"), inStock: opt(c, "in_stock_rows"), zero: opt(c, "zero_rows"), negative: opt(c, "negative_rows"), missing: opt(c, "missing_quantity_rows"),
      deficitLines: kind && sh && sh.readable ? (kind === "RM" ? sh.rm : sh.pm) : null, deficitMaterials: kind && sh && sh.readable ? (kind === "RM" ? sh.rmMaterials : sh.pmMaterials) : null, deficitBatches: kind && sh && sh.readable ? (kind === "RM" ? sh.rmBatches : sh.pmBatches) : null, deficitComplete: !!sh?.complete && !!sh?.readable,
      blocker: bc, priorityEvidence: c && obj(c.priority_evidence) ? { assessed: num(c.priority_evidence.assessed_items), lowCover: num(c.priority_evidence.low_cover_items), scope: num(c.priority_evidence.scope_items) } : null,
      // Only certified observed low-cover inventory evidence names a priority material. Queue allocation flags and queue-derived deficit lines are a different
      // population and are not independent shortage rankings: they stay in the technical evidence (blocker, deficit fields) and never become the priority.
      priority: items[0] ? { source: "inventory", ...items[0] } : null };
  });
  const scope = m.scope || {};
  const rowSum = cols.every((c) => c.rows !== null) ? cols.reduce((a, c) => a + c.rows, 0) : null;
  const valueKnown = cols.every((c) => c.rows === 0 || c.value !== null);
  const valueSum = valueKnown ? Math.round(cols.reduce((a, c) => a + Math.round((c.value || 0) * 100), 0)) / 100 : null, valueExact = valueKnown ? cols.reduce((a, c) => a + (c.value || 0), 0) : null;
  return { cols, rowSum, valueSum, valueExact, rows: num(scope.rows), value: num(scope.known_value), zero: num(scope.zero_quantity), negative: num(scope.negative_quantity), missing: num(scope.missing_quantity), noRate: num(scope.no_usable_rate), unclassified: num(scope.unclassified) };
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
  return { rows: all, complete: known && by.size >= FG_STATUSES.length, zero: get("ZERO_STOCK"), negative: get("NEGATIVE_STOCK"), below1: get("BELOW_1_MONTH"), unavailable: get("COVER_UNAVAILABLE"), sum, valueSum: known && valueKnown ? all.reduce((a, r) => a + Math.round((r.value || 0) * 100), 0) / 100 : null, valueExact: known && valueKnown ? all.reduce((a, r) => a + (r.value || 0), 0) : null };
}
// Finished goods by godown (FG_BY_GODOWN_V1): value, SKUs out of stock and SKUs low at each godown, against that godown's own forecast. Low excludes out of stock, so the two never overlap.
// A server without the block still states the value of each godown; the counts are then null ("not available"), never zero.
const FG_GODOWNS = [["HO_IK", "ik", "Head Office – Inside Kerala"], ["HO_OK", "ok", "Head Office – Outside Kerala"], ["KKD", "kkd", "Kozhikode Depot"]];
export function fgGodowns(doc) {
  const d = dataOf(doc, "finished_goods"), g = obj(d?.by_godown), sv = obj(d?.scope?.stock_value);
  if (!sv) return null;
  const known = g?.contract === "FG_BY_GODOWN_V1" && Array.isArray(g.rows) && g.rows.length > 0, n = (r, k) => (known ? num(r[k]) : null);
  const rows = known ? g.rows.filter(obj).map((r) => ({ code: String(r.code || ""), name: String(r.name || r.code || "Name not recorded"), value: num(r.stock_value), applicable: n(r, "applicable_skus"), out: n(r, "out_of_stock_skus"), low: n(r, "low_skus"), negative: n(r, "negative_skus"), missing: n(r, "not_assessed_skus") }))
    : FG_GODOWNS.filter(([, k]) => k in sv).map(([code, k, name]) => ({ code, name, value: num(sv[k]), applicable: null, out: null, low: null, negative: null, missing: null }));
  if (!rows.length) return null;
  const total = num(sv.overall), all = total !== null && rows.every((r) => r.value !== null), sum = all ? rows.reduce((a, r) => a + r.value, 0) : null;
  return { rows, total, sum, counted: known && rows.every((r) => r.out !== null && r.low !== null), reconciled: sum !== null && Math.abs(sum - total) < 0.5, lowMonths: known ? num(g.low_cover_months) ?? 1 : 1 };
}
/** Sales by the customer's district (SALES_DISTRICTS_V1), only when it covers the same sales as the territory ranking beside it; otherwise null and the region ranking stands. */
export function salesDistricts(doc) {
  const d = obj(dataOf(doc, "sales_territory")?.districts), whole = rankRows(doc, "sales_territory").totals?.cur?.sales ?? null, total = num(d?.scope_value);
  if (d?.contract !== "SALES_DISTRICTS_V1" || !Array.isArray(d.rows) || total === null || whole === null || Math.abs(total - whole) >= 0.005) return null;
  const rows = d.rows.filter(obj).map((r) => ({ key: r.key, label: String(r.label || "Name not recorded"), current: num(r.sales_value), share: num(r.contribution_pct) })).filter((r) => r.current !== null).sort((a, b) => b.current - a.current);
  return rows.length ? { rows, total, without: d.complete === true ? num(d.without_district_value) : null, count: d.complete === true ? num(d.districts) : null } : null;
}
// Origin split of the commercial finished-goods position, exactly as the scope analytics state it (stock_value_by_origin, skus_traded). Traded stock is
// bought-in goods held for resale: it is part of the commercial stock value and has no manufacturing cover. Absent fields are unavailable, never zero.
export function fgOrigin(doc) {
  const f = dataOf(doc, "finished_goods") ? inventoryVm(doc, "finished_goods") : null;
  const s = f && obj(f.scope) ? f.scope : null;
  if (!s) return null;
  const bo = obj(s.stock_value_by_origin) ? s.stock_value_by_origin : null;
  const traded = bo ? num(bo.traded) : null, manufactured = bo ? num(bo.manufactured) : null, skus = num(s.skus_traded);
  if (traded === null && skus === null) return null; // the server did not report an origin split
  if (skus === 0 && (traded === null || traded === 0)) return null; // nothing traded is held: nothing to add
  return { traded, manufactured, skus };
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

// Stock cover above six months, from the seven governed coverage statuses: distinct SKUs and the stock value they hold, with their share of all SKUs and of
// the overall stock value. It is a cover measure only: high cover is never evidence of obsolete or unusable stock. Null when the document does not carry it.
export function fgHighCover(doc) {
  const f = dataOf(doc, "finished_goods") ? inventoryVm(doc, "finished_goods") : null, cov = fgCoverage(doc);
  const r = cov?.rows.find((x) => x.key === "ABOVE_6_MONTHS");
  if (!f || !r || r.skus === null) return null;
  const s = f.scope || {}, totalSkus = num(s.skus) ?? cov.sum, totalValue = num(s.stock_value?.overall);
  const share = (a, b) => (a !== null && b !== null && b > 0 ? (a / b) * 100 : null);
  return { skus: r.skus, skuShare: share(r.skus, totalSkus), totalSkus, value: r.value, valueShare: r.value !== null ? share(r.value, totalValue) : null };
}
// Aged financial exposure from the canonical ageing bands: balances older than 90 days per outstanding group, and their share of that group's total.
// Only when 90 is one of the document's own band bounds; undated balances are not aged and are not included. Never a guess.
export function finAged90(fin) {
  if (!fin?.groups?.length || !Array.isArray(fin.bounds)) return [];
  const i = fin.bounds.indexOf(90);
  if (i < 0) return [];
  return fin.groups.map((g) => {
    if (!Array.isArray(g.buckets) || g.buckets.length !== fin.bounds.length + 1 || g.buckets.slice(i + 1).some((v) => v === null || v === undefined)) return { key: g.key, label: g.label, over: null, share: null, total: g.total };
    const over = g.buckets.slice(i + 1).reduce((a, v) => a + v, 0);
    // A younger band that is a net credit (payments or advances not set against bills) lowers the net total, so the share of older balances reads higher than the bills alone would.
    const credit = g.buckets.slice(0, i + 1).filter((v) => v < 0).reduce((a, v) => a + v, 0);
    return { key: g.key, label: g.label, over, total: g.total, share: g.total > 0 ? (over / g.total) * 100 : null, recentCredit: credit < 0 ? -credit : null };
  });
}
// ---- source dates ----------------------------------------------------------------------------------------------------------------------
// Dates come from the source evidence the server returned, never from the day the report was generated. Where inventory sources carry different dates no
// common cut-off is invented: each source keeps its own date.
const ymd = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const SOURCE_KIND = { rm: "Raw Materials", plm: "Packing Materials", consumable: "Indirect Materials & Utilities", fuel: "IND fuel", RM: "Raw Materials", PM: "Packing Materials", IND: "Indirect Materials & Utilities" };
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
// Planned integrations are no longer announced in shared reports: nothing here is shown to readers.
export function placeholders() {
  return [];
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
  // Production and Materials markers come from the independent stage-aware evidence (periodic-reporting-evidence.js evidenceMarkers); this model states no blocked or shortage reading.
  out.production = { tone: "unknown", text: "Material evidence not assessed", short: "Not assessed" };
  out.materials = out.production;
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
  // Finance: the position date of the authorised source. Before the report date it is flagged, because the figures then lag the period.
  const fd = sourceDates(doc).finance;
  out.finance = fd ? { tone: fd < doc.to ? "watch" : "dated", text: fd < doc.to ? "Position date precedes the report date" : "Position date current", short: fd < doc.to ? "Position date earlier" : "Position date current" } : { tone: "unknown", text: "Position date not available", short: "Date not available" };
  return out;
}

/** Ranking of the actual assigned territories only: the unassigned group is never the "leading territory". Returns the leader (or null) and the unassigned group, each with its value and share. */
export function territoryLeaders(rows) {
  const list = (rows || []).filter((r) => r.current !== null && r.current !== undefined);
  const assigned = list.filter((r) => !isUnmapped(r)), un = list.filter(isUnmapped);
  const lead = assigned.slice().sort((a, b) => b.current - a.current)[0] || null;
  const total = list.reduce((a, r) => a + (r.current || 0), 0);
  const value = un.reduce((a, r) => a + (r.current || 0), 0);
  const share = un.length && un.every((r) => r.share !== null && r.share !== undefined) ? un.reduce((a, r) => a + r.share, 0) : un.length && total > 0 ? (value * 100) / total : null;
  return { lead, unassigned: un.length && value !== 0 ? { value, share } : null };
}

/** Compact plan counts for the infographic: applied, commenced by the cutoff (the commencement log's own count, else the itemised rows) and with a recorded receipt. null = not known, never zero. */
export function planCounts(plan) {
  if (!plan || plan.applied === null || plan.applied === undefined) return null;
  const bd = planBreakdown(plan), fromRows = bd?.exact ? bd.rows.find((r) => r.label.startsWith("Commenced on or before"))?.n : undefined;
  const commenced = plan.commencement?.byCutoff ?? fromRows ?? null;
  return { applied: plan.applied, commenced, withReceipt: plan.withReceipt ?? null, cutoff: plan.commencement?.cutoff || plan.through || null };
}
/** A mutually exclusive account of every applied plan batch, built from the server's own rows (never inferred): not mapped to a batch; commencement logged by the
 *  cutoff; commencement logged after the cutoff; or no commencement evidence. Any batch that fits none of these is shown as "status as returned", so the lines
 *  always add up to the applied count or the shortfall is stated. Receipts are a separate reading and are not part of this account. */
export function planBreakdown(plan) {
  if (!plan || plan.applied === null || plan.applied === undefined) return null;
  const cut = plan.commencement?.cutoff || plan.through || null, rows = plan.rows || [];
  if (!cut || rows.length !== plan.applied) return { exact: false, total: plan.applied, rows: [], note: "The batch rows were not returned in full, so the batches are not itemised here." };
  const ymd = (v) => (typeof v === "string" ? v.slice(0, 10) : null);
  const b = { unmapped: 0, by: 0, after: 0, none: 0, other: 0 }, sub = { valid: 0, conflict: 0, same: 0, otherBy: 0 };
  for (const r of rows) {
    const c = ymd(r.commenced_on), st = r.chronology_status;
    if (st === "UNMAPPED") b.unmapped++;
    else if (c && c <= cut) { b.by++; if (st === "VALID") sub.valid++; else if (st === "CONFLICT") sub.conflict++; else if (st === "REVIEW_SAME_DAY") sub.same++; else sub.otherBy++; }
    else if (c && c > cut) b.after++;
    else if (st === "NO_COMMENCEMENT_EVIDENCE") b.none++;
    else b.other++;
  }
  const out = [["Commenced on or before the cutoff", b.by], ["Commenced after the cutoff", b.after], ["No commencement evidence", b.none], ["Not mapped to a batch", b.unmapped]];
  if (b.other) out.push(["Status as returned, not classified", b.other]);
  const sum = out.reduce((a, [, n]) => a + n, 0);
  return { exact: sum === plan.applied, total: plan.applied, sum, rows: out.map(([label, n]) => ({ label, n })), sub, cutoff: cut };
}
