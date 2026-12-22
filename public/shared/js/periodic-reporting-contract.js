// Periodic Management Reporting — client contract (DOM-free, deterministic, no network).
// Source of truth: docs/executive-intelligence-r2/PERIODIC_REPORTING_CLAUDE.md and migration 20261215174138.
// This file only encodes what the server defines: period rules, section inventory, status vocabulary, error classes,
// lossless decimal reading and frozen-paging validation. It performs no business calculation.

export const CONTRACT_VERSION = 1;
export const TZ = "Asia/Kolkata";
export const ARCHIVE_START = "2000-01-01";

export const KINDS = Object.freeze({
  daily: { id: "daily", title: "Daily Management Brief", short: "Daily Brief", cadence: "Daily", period: "day", management: true },
  weekly: { id: "weekly", title: "Weekly Management Review", short: "Weekly Review", cadence: "Weekly", period: "week", management: true },
  monthly: { id: "monthly", title: "Monthly Executive Performance Report", short: "Monthly Executive", cadence: "Monthly", period: "month", management: true },
  wip: { id: "wip", title: "Manufacturing Inventory Statement", short: "Manufacturing Statement", cadence: "Monthly", period: "month", management: false },
});
export const KIND_IDS = Object.freeze(Object.keys(KINDS));
export const isKind = (k) => Object.prototype.hasOwnProperty.call(KINDS, k);

// Typical server generation time (owner measurement, seconds). Shown as guidance text only — never as a progress percentage.
export const TYPICAL_GENERATION_SECONDS = Object.freeze({ daily: 4.8, weekly: 6.2, monthly: 11.5, wip: null });
export const SERVER_GENERATION_BUDGET_MS = 30000;
export const GENERATION_CLIENT_TIMEOUT_MS = 45000; // 30 s server budget + network overhead
export const READ_TIMEOUT_MS = 20000;

// ---- calendar helpers (pure date arithmetic on YYYY-MM-DD strings) -------------------------------------------------------------------
const pad = (n) => String(n).padStart(2, "0");
export const isIsoDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && toDays(s) !== null;
export function toDays(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const d = new Date(t);
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null;
  return Math.round(t / 86400000);
}
export const fromDays = (n) => { const d = new Date(n * 86400000); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
export const addDays = (s, n) => fromDays(toDays(s) + n);
export const isoWeekday = (s) => { const w = new Date(toDays(s) * 86400000).getUTCDay(); return w === 0 ? 7 : w; }; // Mon=1 … Sun=7
export const monthStart = (s) => `${s.slice(0, 7)}-01`;
export const monthEnd = (s) => { const y = +s.slice(0, 4), m = +s.slice(5, 7); return fromDays(Math.round(Date.UTC(y, m, 1) / 86400000) - 1); };
export const isMonthEnd = (s) => isIsoDate(s) && monthEnd(s) === s;
export const prevMonthEnd = (s) => addDays(monthStart(s), -1);

// "Today" in IST as YYYY-MM-DD, whatever the device time zone.
export function istToday(now = new Date()) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const g = (t) => p.find((x) => x.type === t).value;
  return `${g("year")}-${g("month")}-${g("day")}`;
}

// Latest completed period end for a kind: daily = yesterday IST; weekly = last completed Sunday; monthly/wip = last closed month end.
export function defaultEnd(kind, now = new Date()) {
  const today = istToday(now);
  if (kind === "daily") return addDays(today, -1);
  if (kind === "weekly") return addDays(today, -isoWeekday(today)); // Monday -> yesterday (Sunday); Sunday -> previous Sunday
  return prevMonthEnd(today);
}

// Is `end` a valid, closed period end for `kind` (the server rule). Returns "" when valid, otherwise a reason.
export function periodProblem(kind, end, now = new Date()) {
  if (!isKind(kind)) return "Unknown report type.";
  if (!isIsoDate(end)) return "Choose a valid date.";
  if (end < ARCHIVE_START) return "Periods start in the year 2000.";
  const latest = defaultEnd(kind, now);
  if (end > latest) return kind === "daily" ? "Today and future days are open periods." : kind === "weekly" ? "That week is not complete yet." : "That month is not closed yet.";
  if (kind === "weekly" && isoWeekday(end) !== 7) return "A week ends on Sunday.";
  if ((kind === "monthly" || kind === "wip") && !isMonthEnd(end)) return "A month ends on its last calendar day.";
  return "";
}

// The inclusive start of the period ending `end`.
export const periodStart = (kind, end) => (kind === "daily" ? end : kind === "weekly" ? addDays(end, -6) : monthStart(end));

// Most recent `n` selectable period ends, newest first.
export function recentEnds(kind, n = 12, now = new Date()) {
  const out = [];
  let e = defaultEnd(kind, now);
  for (let i = 0; i < n; i++) {
    out.push(e);
    e = kind === "daily" ? addDays(e, -1) : kind === "weekly" ? addDays(e, -7) : prevMonthEnd(e);
  }
  return out;
}
// Snap any date to the nearest valid period end at or before it (for the archive date picker).
export function snapEnd(kind, anyDate, now = new Date()) {
  if (!isIsoDate(anyDate)) return defaultEnd(kind, now);
  let e = anyDate;
  if (kind === "weekly") e = addDays(anyDate, -(isoWeekday(anyDate) % 7));
  if (kind === "monthly" || kind === "wip") e = monthEnd(anyDate) <= anyDate ? monthEnd(anyDate) : prevMonthEnd(anyDate);
  const latest = defaultEnd(kind, now);
  if (e > latest) e = latest;
  return e < ARCHIVE_START ? ARCHIVE_START : e;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const fmtDate = (s) => (isIsoDate(String(s || "").slice(0, 10)) ? `${+String(s).slice(8, 10)} ${MONTHS[+String(s).slice(5, 7) - 1]} ${String(s).slice(0, 4)}` : "—");
export const fmtDateShort = (s) => (isIsoDate(String(s || "").slice(0, 10)) ? `${+String(s).slice(8, 10)} ${MONTHS[+String(s).slice(5, 7) - 1]}` : "—");
export const fmtMonthLong = (s) => `${MONTHS_LONG[+s.slice(5, 7) - 1]} ${s.slice(0, 4)}`;
export function periodLabel(kind, end) {
  if (!isIsoDate(end)) return "";
  if (kind === "daily") return fmtDate(end);
  if (kind === "weekly") return `${fmtDateShort(addDays(end, -6))} – ${fmtDate(end)}`;
  return fmtMonthLong(end);
}
export function fmtInstant(s) {
  if (!s) return "—";
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return String(s);
  return new Intl.DateTimeFormat("en-IN", { timeZone: TZ, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(d) + " IST";
}
// Server fiscal year: starts 1 April. FY label such as "FY 2026-27".
export const fiscalLabel = (end) => { const y = +end.slice(0, 4), m = +end.slice(5, 7); const s = m >= 4 ? y : y - 1; return `FY ${s}-${String((s + 1) % 100).padStart(2, "0")}`; };
export const reportId = (kind, end) => `sasv:${kind}:${end}`;

// ---- section inventory (server) ----------------------------------------------------------------------------------------------------
const BASE = ["sales", "sales_mtd", "sales_territory", "sales_products", "sales_skus", "sales_coverage", "sales_refresh", "sales_comparison",
  "production_summary", "production_previous", "manufacturing", "filling_packing", "pipeline", "production_exceptions", "plan_attainment",
  "material_shortages", "finance", "collections", "payments", "materials", "finished_goods", "procurement", "alerts"];
export function sectionKeys(kind) {
  if (kind === "wip") return ["wip"];
  if (kind === "weekly") return [...BASE, "sales_daily", "production_daily"];
  if (kind === "monthly") return [...BASE, "sales_fytd", "production_prior_year", "production_fytd", "production_prior_fytd", "kyc", "production_value", "profitability"];
  return [...BASE];
}
// The three integrations the owner has designated as planned. A server COMING_SOON is honoured wherever it appears.
export const PLANNED_KEYS = Object.freeze(["collections", "payments", "profitability"]);

// Chapters group sections for on-demand loading and for composition. Order is the reading order.
export const CHAPTERS = Object.freeze([
  { id: "headline", title: "Headlines", sections: ["sales", "production_summary", "production_previous", "production_prior_year", "sales_daily", "production_daily"] },
  { id: "sales", title: "Sales", sections: ["sales_mtd", "sales_fytd", "sales_territory", "sales_products", "sales_skus", "sales_comparison", "sales_coverage", "sales_refresh"] },
  { id: "production", title: "Production", sections: ["production_fytd", "production_prior_fytd", "manufacturing", "filling_packing", "production_exceptions", "production_value"] },
  { id: "plan", title: "Plan and pipeline", sections: ["plan_attainment", "pipeline"] },
  { id: "constraints", title: "Manufacturing constraints", sections: ["material_shortages"] },
  { id: "position", title: "Finance, materials and stock", sections: ["finance", "materials", "finished_goods", "procurement", "kyc", "collections", "payments", "profitability"] },
  { id: "alerts", title: "Management alerts", sections: ["alerts"] },
]);
export const chapterOf = (key) => (CHAPTERS.find((c) => c.sections.includes(key)) || {}).id || "headline";
export const SECTION_LABELS = Object.freeze({
  sales: "Sales — period", sales_mtd: "Sales — month to date", sales_fytd: "Sales — financial year to date", sales_daily: "Sales — daily",
  sales_territory: "Sales — territory", sales_products: "Sales — products", sales_skus: "Sales — SKUs", sales_coverage: "Sales — coverage",
  sales_refresh: "Sales — refresh", sales_comparison: "Sales — comparison", production_summary: "Production — summary",
  production_previous: "Production — previous period", production_prior_year: "Production — prior year", production_fytd: "Production — FYTD",
  production_prior_fytd: "Production — prior FYTD", production_daily: "Production — daily", manufacturing: "Manufacturing", filling_packing: "Filling and packing",
  pipeline: "Pipeline", production_exceptions: "Production exceptions", plan_attainment: "Plan attainment", material_shortages: "Material constraints",
  finance: "Finance position", collections: "Collections", payments: "Payments", materials: "Materials", finished_goods: "Finished goods",
  procurement: "Procurement", alerts: "Management alerts", kyc: "Debtor KYC overview", production_value: "Production value reference",
  profitability: "Realized profitability", wip: "Consolidated WIP",
});

// ---- status vocabulary (server) ----------------------------------------------------------------------------------------------------
export const STATUS = Object.freeze({
  COMING_SOON: { label: "Coming soon", tone: "soon", note: "Planned integration." },
  UNAVAILABLE: { label: "Unavailable", tone: "unavailable", note: "The source cannot provide qualified information." },
  PROVISIONAL: { label: "Provisional", tone: "provisional", note: "Evidence exists and awaits final certification." },
  WITHHELD: { label: "Withheld", tone: "withheld", note: "Restricted by permissions." },
  CERTIFIED: { label: "Certified", tone: "certified", note: "Fully qualified under the applicable rules." },
  PARTIAL: { label: "Partial", tone: "partial", note: "Only the supported subset is shown." },
  NOT_APPLICABLE: { label: "Not applicable", tone: "na", note: "Does not apply to this report." },
});
// Unknown values are handled conservatively: never read as a finding or as certified.
export const statusInfo = (s) => STATUS[s] || { label: s ? String(s).replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase()) : "Unknown", tone: "unavailable", note: "Unrecognised qualification; treated conservatively." };
// States whose sections carry no usable payload for charts and figures.
export const NO_PAYLOAD = Object.freeze(["COMING_SOON", "UNAVAILABLE", "WITHHELD", "NOT_APPLICABLE"]);
export const hasPayload = (sec) => !!sec && !NO_PAYLOAD.includes(sec.status) && sec.data !== null && sec.data !== undefined;
export const REASON_LABELS = Object.freeze({
  SOURCE_INTEGRATION_PENDING: "Source integration pending", NO_CUTOFF_EVIDENCE: "No approved cutoff evidence", MAPPED_ONLY_NO_CERTIFIED_GROWTH: "Mapped observations only; growth is not certified",
  NOT_CERTIFIED: "Source import not certified", OBSERVED_VOUCHERS_ONLY: "Observed purchase vouchers only", LINE_EVIDENCE_NOT_ADDITIVE: "Line evidence; quantities are not additive across materials",
  OBSERVED_RECEIPT_NOT_COMPLETION: "Observed receipts are not proof of completion", PARTIAL_COVERAGE: "Partial valuation coverage", PARITY_OR_APPROVAL_REQUIRED: "Parity and Finance approval required",
  ANCHOR_NOT_AVAILABLE: "Comparison anchor not available", NO_EVIDENCE: "No evidence from the source",
  SALES_SOURCE_LAGS_REQUESTED_PERIOD: "Sales source ends before the period end; available days only", SALES_NOT_AVAILABLE_FOR_PERIOD: "Sales not yet available for this period",
  SALES_NOT_YET_AVAILABLE: "Sales not yet available for this period", NO_TRANSACTIONS_RECORDED: "No transactions recorded",
});
export const reasonLabel = (r) => (r ? REASON_LABELS[r] || String(r).replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase()) : "");
export const SCOPE_LABELS = Object.freeze({ PERIOD_FLOW: "Period flow", CURRENT_POSITION: "Current position", LATEST_POSITION: "Latest position", CLOSING_POSITION: "Closing position", ANCHOR_MTD: "Anchor month to date", ANCHOR_MONTH: "Anchor month", CURRENT_APPLIED_COHORT_MTD: "Applied plan cohort, month to date" });
export const scopeLabel = (s) => SCOPE_LABELS[s] || (s ? String(s).replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase()) : "");

// ---- errors ------------------------------------------------------------------------------------------------------------------------
// -> { kind, title, message, clearState, retryRead, unknownOutcome }
export function classifyError(err) {
  const code = String(err?.code ?? "");
  const status = Number(err?.status ?? 0);
  const msg = String(err?.message ?? "");
  // Raw database text is never shown to management users: a SQLSTATE-style code or a server-side failure gets plain wording; the original stays on the error for diagnostics only.
  const raw = code && /^[0-9A-Z]{5}$/.test(code) || status >= 500;
  const base = { kind: "unknown", title: "Request failed", message: raw ? "The report could not be prepared. Please try again shortly." : msg || "The request could not be completed.", clearState: false, retryRead: true, unknownOutcome: false, code };
  // The server runs one expensive report at a time. HTTP 409 REPORT_GENERATION_BUSY (SQLSTATE PT409) is a busy answer, never a failure and never a permission problem; the retry is manual.
  if (status === 409 || code === "PT409" || /REPORT_GENERATION_BUSY/.test(msg)) return { ...base, kind: "busy", title: "Another report is being generated", message: "Another report is being generated. Please try again shortly.", retryRead: true };
  if (code === "42501" || status === 401 || status === 403 || /permission denied|insufficient[_ ]privilege/i.test(msg)) {
    return { ...base, kind: "denied", title: "Not permitted", message: "Your account does not have permission for this report, or its rights changed. Nothing from it is retained.", clearState: true, retryRead: false };
  }
  if (code === "22023") return { ...base, kind: "invalid", title: "Check the period", message: "The server rejected the report type or period. Choose a closed period of the right kind.", retryRead: false };
  if (code === "55000") return { ...base, kind: "wip-gate", title: "No approved WIP close", message: "The WIP Statement cannot be issued: there is no approved, reconciled close for this month. The other reports are not affected.", retryRead: false };
  if (code === "54000") return { ...base, kind: "incomplete", title: "Incomplete source export", message: "A source export did not reconcile or was incomplete, so no incomplete report is produced.", retryRead: true };
  if (code === "57014" || status === 504 || status === 524 || status === 408 || err?.name === "TimeoutError" || err?.timedOut) {
    return { ...base, kind: "timeout", title: "The report took too long", message: "The report took too long to prepare and was stopped. Please try again in a few minutes.", unknownOutcome: true };
  }
  if (code === "42883" || code === "PGRST202" || status === 404) return { ...base, kind: "schema", title: "Reporting service unavailable", message: "The reporting functions were not found on this server (unknown schema).", retryRead: true };
  if (err?.name === "AbortError") return { ...base, kind: "aborted", title: "Cancelled", message: "The request was cancelled.", retryRead: true };
  if (err?.network || err instanceof TypeError || /failed to fetch|network|load failed/i.test(msg)) return { ...base, kind: "network", title: "Network problem", message: "The connection was interrupted before the report arrived. Check your connection and try again.", unknownOutcome: true };
  return base;
}

// ---- lossless JSON (WIP) -----------------------------------------------------------------------------------------------------------
// Parses JSON keeping EVERY number as its exact source token (a string). Used for the WIP document only; the formal statement is
// displayed and exported from these tokens and never passes through a binary floating-point number.
const NUMBER_TOKEN = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
export function parseLossless(text) {
  let i = 0;
  const n = text.length;
  const ws = () => { while (i < n && (text[i] === " " || text[i] === "\n" || text[i] === "\r" || text[i] === "\t")) i++; };
  const fail = (m) => { throw new SyntaxError(`Invalid JSON at ${i}: ${m}`); };
  function value() {
    ws();
    const c = text[i];
    if (c === "{") return object();
    if (c === "[") return array();
    if (c === '"') return string();
    if (c === "t" && text.startsWith("true", i)) { i += 4; return true; }
    if (c === "f" && text.startsWith("false", i)) { i += 5; return false; }
    if (c === "n" && text.startsWith("null", i)) { i += 4; return null; }
    return number();
  }
  function number() {
    NUMBER_TOKEN.lastIndex = i; // sticky: consumes the whole token at i, whatever its length (production tokens reach 120 characters)
    const m = NUMBER_TOKEN.exec(text);
    if (!m) fail("number expected");
    i += m[0].length;
    return new DecimalToken(m[0]);
  }
  function string() {
    const start = i; i++;
    while (i < n && text[i] !== '"') { if (text[i] === "\\") i++; i++; }
    if (i >= n) fail("unterminated string");
    i++;
    return JSON.parse(text.slice(start, i));
  }
  function array() {
    i++; const out = []; ws();
    if (text[i] === "]") { i++; return out; }
    for (;;) { out.push(value()); ws(); if (text[i] === ",") { i++; continue; } if (text[i] === "]") { i++; return out; } fail("array"); }
  }
  function object() {
    i++; const out = {}; ws();
    if (text[i] === "}") { i++; return out; }
    for (;;) { ws(); if (text[i] !== '"') fail("key"); const k = string(); ws(); if (text[i] !== ":") fail(":"); i++; out[k] = value(); ws(); if (text[i] === ",") { i++; continue; } if (text[i] === "}") { i++; return out; } fail("object"); }
  }
  const v = value(); ws();
  if (i < n) fail("trailing characters");
  return v;
}
// A number kept as its exact token. Never coerced silently: callers choose .token (exact) or Number(token) deliberately.
export class DecimalToken {
  constructor(token) { this.token = token; }
  toString() { return this.token; }
  toJSON() { return this.token; }
}
export const tokenOf = (v) => (v === null || v === undefined ? null : v instanceof DecimalToken ? v.token : typeof v === "number" ? String(v) : String(v));

// Exact decimal rounding of a token to `dp` places (half away from zero) using integer arithmetic. Returns a plain string.
export function roundToken(token, dp = 2) {
  if (token === null || token === undefined) return null;
  const t = String(token);
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(t);
  if (!m) return null;
  let [, sign, ip, fp = "", ex = "0"] = m;
  let e = parseInt(ex, 10);
  let digits = ip + fp;
  let point = ip.length + e;
  if (point < 0) { digits = "0".repeat(-point) + digits; point = 0; }
  if (point > digits.length) digits = digits + "0".repeat(point - digits.length);
  let whole = digits.slice(0, point) || "0";
  let frac = digits.slice(point);
  if (frac.length > dp) {
    const roundUp = frac.charCodeAt(dp) >= 53;
    frac = frac.slice(0, dp);
    if (roundUp) {
      const all = BigInt(whole + frac) + 1n;
      const s = all.toString().padStart(dp + 1, "0");
      whole = s.slice(0, s.length - dp) || "0"; frac = dp ? s.slice(-dp) : "";
    }
  } else frac = frac.padEnd(dp, "0");
  whole = whole.replace(/^0+(?=\d)/, "");
  const isZero = /^0*$/.test(whole + frac);
  return `${sign && !isZero ? "-" : ""}${whole}${dp ? "." + frac : ""}`;
}
// Indian digit grouping on an already-rounded plain decimal string.
export function groupIndian(plain) {
  if (plain === null) return "—";
  const m = /^(-?)(\d+)(\.\d+)?$/.exec(plain);
  if (!m) return plain;
  const [, s, w, f = ""] = m;
  const last3 = w.slice(-3), rest = w.slice(0, -3);
  return s + (rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," : "") + last3 + f;
}
export const fmtToken = (token, dp = 2) => groupIndian(roundToken(token, dp));

// ---- number formatting for management figures --------------------------------------------------------------------------------------
const hasV = (v) => v !== null && v !== undefined && v !== "" && !Number.isNaN(Number(v));
export const num = (v) => (hasV(v) ? Number(v) : null);
export function fmtInt(v) { return hasV(v) ? Math.round(Number(v)).toLocaleString("en-IN") : "—"; }
export function fmtDec(v, dp = 1) { return hasV(v) ? Number(v).toLocaleString("en-IN", { minimumFractionDigits: dp, maximumFractionDigits: dp }) : "—"; }
export function fmtQty(v) { if (!hasV(v)) return "—"; const x = Number(v); return x.toLocaleString("en-IN", { maximumFractionDigits: Math.abs(x) >= 1000 ? 0 : Math.abs(x) >= 100 ? 1 : 2 }); }
// Package counts are counts of packs, never weight or volume. Signed (a net return keeps its minus sign); null is "no observation" and is never shown as zero.
export function fmtPkg(v) { if (!hasV(v)) return "—"; const x = Number(v); return `${x < 0 ? "−" : ""}${Math.abs(x).toLocaleString("en-IN", { maximumFractionDigits: Number.isInteger(x) ? 0 : 2 })}`; }
export function fmtPct(v, dp = 1) { return hasV(v) ? `${Number(v).toLocaleString("en-IN", { minimumFractionDigits: dp, maximumFractionDigits: dp })}%` : "—"; }
// Compact Indian money: ₹1.23 Cr / ₹4.5 L / ₹12,345. Presentation only; the exact amount is always in the annexure.
export function fmtInr(v, { compact = true } = {}) {
  if (!hasV(v)) return "—";
  const x = Number(v), a = Math.abs(x), s = x < 0 ? "−" : "";
  if (!compact || a < 100000) return `${s}₹${a.toLocaleString("en-IN", { maximumFractionDigits: a < 1000 ? 2 : 0 })}`;
  if (a < 10000000) return `${s}₹${(a / 100000).toLocaleString("en-IN", { maximumFractionDigits: 2 })} L`;
  return `${s}₹${(a / 10000000).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Cr`;
}
export const fmtInrFull = (v) => (hasV(v) ? `${Number(v) < 0 ? "−" : ""}₹${Math.abs(Number(v)).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "—");

// ---- frozen paging validation -------------------------------------------------------------------------------------------------------
// Pages are accepted strictly in order. Only page_more controls continuation. When page_total is supplied the cumulative row count
// must equal it exactly once page_more is false; a mismatch rejects the export (never a silent truncation).
export function validatePagedRows(pages) {
  let rows = 0, total = null;
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    const r = p?.data?.rows;
    if (!Array.isArray(r)) return { ok: false, reason: "page without rows" };
    if (Number(p.offset) !== rows) return { ok: false, reason: `page ${i + 1} offset ${p.offset} does not follow ${rows} rows` };
    rows += r.length;
    if (p.page_total !== null && p.page_total !== undefined) { if (total !== null && total !== p.page_total) return { ok: false, reason: "page_total changed between pages" }; total = Number(p.page_total); }
    const last = i === pages.length - 1;
    if (p.page_more === true && last) return { ok: false, reason: "pages end while page_more is true" };
    if (p.page_more !== true && !last) return { ok: false, reason: "page_more false before the last page" };
    if (p.page_more === true && r.length === 0) return { ok: false, reason: "empty page with page_more true" };
  }
  if (total !== null && rows !== total) return { ok: false, reason: `received ${rows} rows but page_total is ${total}` };
  return { ok: true, rows, total };
}

// FNV-1a over canonical JSON text — a cheap fingerprint to show two frozen reads of the same snapshot are identical.
export function fingerprint(text) {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) { h1 = Math.imul(h1 ^ text.charCodeAt(i), 16777619) >>> 0; h2 = (Math.imul(h2 + text.charCodeAt(i), 2246822519) ^ (h2 >>> 13)) >>> 0; }
  return (h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0"));
}
export function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value === undefined ? null : value instanceof DecimalToken ? value.token : value);
  if (value instanceof DecimalToken) return value.token;
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
}

// Issuer capability gate for the explicit generate control: a line-for-line mirror of periodic_private.require_issuer (migration 20261215174138).
// The server refuses (insufficient_privilege) when ANY of these holds, and only these:
//   1. capabilities.entry.edit is not true;
//   2. capabilities.specialized.export.view is not true;
//   3. the Finance lens is viewable and controls.finance_export is not true;
//   4. the kind is not wip AND (the kind is monthly OR the Alerts lens is viewable) AND the Finance lens is viewable
//      AND Debtor KYC is viewable (specialized.kyc.view) AND specialized.kyc_export.view is not true.
// Daily and weekly reports therefore need Debtor KYC export only when the Alerts lens is viewable; the WIP statement never does.
// Each flag must be the boolean true, exactly as the server tests it (text 'true'). The server re-checks everything and stays authoritative.
export function issuerRights(caps, kind) {
  const t = (v) => v === true;
  const finance = t(caps?.lenses?.finance?.view);
  const problems = [];
  if (!t(caps?.entry?.edit)) problems.push("Executive Intelligence edit access");
  if (!t(caps?.specialized?.export?.view)) problems.push("Data export access");
  if (finance && !t(caps?.controls?.finance_export)) problems.push("Finance export access");
  if (kind !== "wip" && (kind === "monthly" || t(caps?.lenses?.alerts?.view)) && finance && t(caps?.specialized?.kyc?.view) && !t(caps?.specialized?.kyc_export?.view)) problems.push("Debtor KYC export access");
  return { canIssue: problems.length === 0, missing: problems };
}
