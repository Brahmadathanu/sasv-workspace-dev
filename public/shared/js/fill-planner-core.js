/***************************************************************************
 * fill-planner-core.js — DOM-free logic for the Fill Planner client.
 *
 * The server (public.calc_fill_plan, policy coverage-20261215) is the ONLY
 * allocation engine. This module never allocates, scores or deducts bulk.
 * It only:
 *   - validates and normalises the operator's request,
 *   - validates the shape of the structured server response,
 *   - groups/summarises SERVER values for display (exact decimal strings),
 *   - renders plan and workings text from the same response.
 ***************************************************************************/

export const MODULE_TARGET = "module:fill-planner";
export const POLICY_ID = "coverage-20261215";
export const REVIEW_MOS = 12; // reporting threshold only; never an allocation limit
export const REGIONS = Object.freeze({
  IK: "Inside Kerala",
  OK: "Outside Kerala",
});
export const LIMITS = Object.freeze({
  urgentLines: 128,
  exclusions: 64,
  units: 2147483647,
  maxBulk: "1000000000000000000", // 10^18
  maxFraction: 32,
  jsonBytes: 32 * 1024,
});

/* ───────────── exact decimal helpers (no floating-point sums) ───────────── */

function expandExponent(text) {
  const m = /^(-?)(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(text);
  if (!m) return text;
  const [, sign, ip, fp = "", ex] = m;
  const shift = Number(ex);
  const digits = ip + fp;
  let point = ip.length + shift;
  let out;
  if (point <= 0) out = "0." + "0".repeat(-point) + digits;
  else if (point >= digits.length) out = digits + "0".repeat(point - digits.length);
  else out = digits.slice(0, point) + "." + digits.slice(point);
  return sign + out;
}

/** number | numeric string -> canonical plain decimal string, or null. */
export function toDecimal(value) {
  if (value === null || value === undefined || value === "") return null;
  let s;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    s = String(value);
  } else if (typeof value === "string") {
    s = value.trim();
  } else return null;
  s = expandExponent(s);
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  let [ip, fp = ""] = s.replace(/^-/, "").split(".");
  ip = ip.replace(/^0+(?=\d)/, "");
  fp = fp.replace(/0+$/, "");
  const neg = s.startsWith("-") && (/[1-9]/.test(ip) || fp !== "");
  return (neg ? "-" : "") + ip + (fp ? "." + fp : "");
}

function scaled(dec, scale) {
  const neg = dec.startsWith("-");
  const [ip, fp = ""] = dec.replace(/^-/, "").split(".");
  const big = BigInt(ip + fp.padEnd(scale, "0"));
  return neg ? -big : big;
}
function fracLen(dec) {
  const i = dec.indexOf(".");
  return i < 0 ? 0 : dec.length - i - 1;
}
function unscale(big, scale) {
  const neg = big < 0n;
  let s = (neg ? -big : big).toString().padStart(scale + 1, "0");
  const ip = s.slice(0, s.length - scale);
  const fp = scale ? s.slice(s.length - scale).replace(/0+$/, "") : "";
  return (neg && (/[1-9]/.test(ip) || fp) ? "-" : "") + ip + (fp ? "." + fp : "");
}
export function addDecimal(a, b) {
  const x = toDecimal(a);
  const y = toDecimal(b);
  if (x === null || y === null) return null;
  const scale = Math.max(fracLen(x), fracLen(y));
  return unscale(scaled(x, scale) + scaled(y, scale), scale);
}
export function compareDecimal(a, b) {
  const x = toDecimal(a);
  const y = toDecimal(b);
  if (x === null || y === null) return NaN;
  const scale = Math.max(fracLen(x), fracLen(y));
  const d = scaled(x, scale) - scaled(y, scale);
  return d === 0n ? 0 : d < 0n ? -1 : 1;
}
export function sumDecimals(list) {
  let acc = "0";
  for (const v of list) {
    acc = addDecimal(acc, v);
    if (acc === null) return null;
  }
  return acc;
}

/* ───────────── text safety ───────────── */

/** Strip control/bidi characters and cap length; callers still render via textContent. */
export function safeText(value, max = 500) {
  const s = String(value ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F‎‏‪-‮⁦-⁩]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

/* ───────────── request validation ───────────── */

/** Bulk is kept as a string end to end. Returns { ok, value, error }. */
export function parseBulk(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return { ok: false, error: "Enter the available bulk quantity." };
  if (!/^\d+(\.\d+)?$/.test(s))
    return { ok: false, error: "Bulk must be a positive number (digits and one decimal point only)." };
  const dec = toDecimal(s);
  if (compareDecimal(dec, "0") <= 0)
    return { ok: false, error: "Bulk must be greater than zero." };
  if (fracLen(dec) > LIMITS.maxFraction)
    return { ok: false, error: `Bulk allows at most ${LIMITS.maxFraction} decimal places.` };
  if (compareDecimal(dec, LIMITS.maxBulk) > 0)
    return { ok: false, error: "Bulk is larger than the supported maximum." };
  return { ok: true, value: dec };
}

/** Whole-pack quantity. Returns { ok, value (integer), error }. */
export function parseUnits(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return { ok: false, error: "Enter a pack quantity." };
  if (!/^\d+$/.test(s))
    return { ok: false, error: "Quantity must be a whole number of packs." };
  const n = Number(s);
  if (!Number.isSafeInteger(n) || n < 1)
    return { ok: false, error: "Quantity must be at least 1." };
  if (n > LIMITS.units)
    return { ok: false, error: `Quantity cannot exceed ${LIMITS.units}.` };
  return { ok: true, value: n };
}

/**
 * Validate and normalise the whole request.
 * input: { productId, bulk, urgentLines:[{skuId,region,units}], excluded:[skuId] }
 * Duplicate SKU-region lines are consolidated transparently and reported in `merged`.
 * Returns { ok, errors:[{field,message,line?}], request, merged:[string] }.
 */
export function buildRequest({ productId, bulk, urgentLines = [], excluded = [] }) {
  const errors = [];
  const pid = Number(productId);
  if (!Number.isSafeInteger(pid) || pid < 1)
    errors.push({ field: "product", message: "Choose a product." });

  const b = parseBulk(bulk);
  if (!b.ok) errors.push({ field: "bulk", message: b.error });

  const exclSet = new Set();
  for (const id of excluded) {
    const n = Number(id);
    if (Number.isSafeInteger(n) && n > 0) exclSet.add(n);
  }
  if (exclSet.size > LIMITS.exclusions)
    errors.push({ field: "exclusions", message: `At most ${LIMITS.exclusions} SKUs can be excluded.` });

  const merged = [];
  const byPair = new Map();
  urgentLines.forEach((ln, i) => {
    const blank = !ln || (!ln.skuId && !String(ln.units ?? "").trim());
    if (blank) return; // an untouched blank line is simply ignored
    const lineNo = i + 1;
    const who = ln.name || `Urgent line ${lineNo}`; // the matrix passes e.g. "450 mL IK"
    const skuId = Number(ln.skuId);
    if (!Number.isSafeInteger(skuId) || skuId < 1) {
      errors.push({ field: "urgent", line: i, message: `${who}: choose a pack size.` });
      return;
    }
    if (ln.region !== "IK" && ln.region !== "OK") {
      errors.push({ field: "urgent", line: i, message: `${who}: choose IK or OK.` });
      return;
    }
    const u = parseUnits(ln.units);
    if (!u.ok) {
      errors.push({ field: "urgent", line: i, message: `${who}: ${u.error}` });
      return;
    }
    if (exclSet.has(skuId)) {
      errors.push({
        field: "urgent",
        line: i,
        message: `${who}: this pack size is also excluded. Remove the exclusion or the urgent order.`,
      });
      return;
    }
    const key = `${skuId}|${ln.region}`;
    const prev = byPair.get(key);
    if (prev) {
      prev.units += u.value;
      prev.lines.push(lineNo);
      if (prev.units > LIMITS.units)
        errors.push({
          field: "urgent",
          line: i,
          message: `Urgent lines ${prev.lines.join(" + ")} for the same pack size and region add up to more than ${LIMITS.units}.`,
        });
    } else {
      byPair.set(key, { sku_id: skuId, region_code: ln.region, units: u.value, lines: [lineNo] });
    }
  });
  const urgent = [];
  for (const o of byPair.values()) {
    if (o.lines.length > 1)
      merged.push(`Lines ${o.lines.join(" + ")} (same pack size and region) combined into ${o.units} packs.`);
    urgent.push({ sku_id: o.sku_id, region_code: o.region_code, units: o.units });
  }
  if (urgent.length > LIMITS.urgentLines)
    errors.push({ field: "urgent", message: `At most ${LIMITS.urgentLines} urgent lines are allowed.` });

  const request = {
    p_product_id: pid,
    p_bulk_base_qty: b.ok ? b.value : null,
    p_urgent: urgent,
    p_excluded: [...exclSet].sort((x, y) => x - y),
  };
  if (!errors.length) {
    const bytes = new TextEncoder().encode(JSON.stringify(request)).length;
    if (bytes > LIMITS.jsonBytes)
      errors.push({ field: "urgent", message: "The request is too large. Reduce urgent lines or exclusions." });
  }
  return { ok: errors.length === 0, errors, request, merged };
}

/* ───────────── RPC error classification ───────────── */

export function classifyRpcError(err) {
  const code = String(err?.code ?? err?.status ?? "");
  const msg = safeText(err?.message ?? err ?? "", 300);
  if (err?.name === "AbortError" || /timed? ?out|aborted/i.test(msg) || err?.fillPlannerTimeout)
    return { kind: "timeout", message: "The calculation timed out. Nothing was calculated. Try again." };
  if (code === "42501" || code === "401" || code === "403" || /permission denied|not authori[sz]ed|access denied/i.test(msg))
    return { kind: "denied", message: "You do not have access to Fill Planner." };
  if (code === "PGRST301" || /jwt|token.*expired|session.*(expired|missing)|not authenticated/i.test(msg))
    return { kind: "session", message: "Your session has expired. Sign in again to continue." };
  if (code === "22023")
    return { kind: "invalid", message: msg || "The server rejected this request." };
  if (code === "PGRST202" || code === "42883" || code === "404")
    return { kind: "contract", message: "The planner service is not available in the expected form. Contact support." };
  if (/failed to fetch|network|load failed|fetch/i.test(msg))
    return { kind: "transport", message: "Could not reach the server. Nothing was calculated. Check the connection and try again." };
  return { kind: "server", message: msg ? `Calculation failed: ${msg}` : "Calculation failed. Nothing was calculated." };
}

/* ───────────── response model ───────────── */

export class PlanShapeError extends Error {}

const NUM_ROW = [
  "stock", "raw", "effective", "delta", "avg12", "nz12", "guarded_raw", "demand",
  "urgent", "auto", "total_units",
];
const DEC_ROW = ["urgent_base_qty", "auto_base_qty", "used_base_qty", "pack"];
const DEC_TOP = ["available_bulk", "urgent_bulk", "auto_bulk", "used_bulk", "residual_bulk"];

const numOrNull = (v) => (v === null || v === undefined || v === "" ? null : Number(v));

/** Validate the server object and return a display model. Throws PlanShapeError. */
export function buildPlan(data, expectedProductId) {
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw new PlanShapeError("The server returned an unexpected response (not a structured plan).");
  if (!Array.isArray(data.rows)) throw new PlanShapeError("The server response has no allocation rows.");
  if (expectedProductId !== undefined && Number(data.product_id) !== Number(expectedProductId))
    throw new PlanShapeError("The server response belongs to a different product.");
  const totals = {};
  for (const k of DEC_TOP) {
    const d = toDecimal(data[k]);
    if (d === null) throw new PlanShapeError(`The server response is missing ${k}.`);
    totals[k] = d;
  }
  const rows = data.rows.map((r, i) => {
    if (!r || typeof r !== "object") throw new PlanShapeError(`Row ${i + 1} is malformed.`);
    if (r.region_code !== "IK" && r.region_code !== "OK")
      throw new PlanShapeError(`Row ${i + 1} has an unknown region.`);
    const out = {
      sku_id: Number(r.sku_id),
      pack_size: r.pack_size,
      uom: safeText(r.uom, 20),
      region_code: r.region_code,
      stock_date: r.stock_date ? safeText(r.stock_date, 10) : null,
      excluded: r.excluded === true,
      forecast_missing: r.forecast_missing === true,
      reason: safeText(r.reason, 40),
      cap_mos: numOrNull(r.cap_mos),
      limit: numOrNull(r.limit),
      pre_mos: numOrNull(r.pre_mos),
      post_mos: numOrNull(r.post_mos),
    };
    if (!Number.isSafeInteger(out.sku_id)) throw new PlanShapeError(`Row ${i + 1} has no SKU.`);
    for (const k of NUM_ROW) {
      const n = Number(r[k]);
      if (r[k] === null || r[k] === undefined || !Number.isFinite(n))
        throw new PlanShapeError(`Row ${i + 1} is missing ${k}.`);
      out[k] = n;
    }
    for (const k of ["urgent", "auto", "total_units"]) {
      if (!Number.isInteger(out[k]) || out[k] < 0) throw new PlanShapeError(`Row ${i + 1} has a non-whole ${k}.`);
    }
    for (const k of DEC_ROW) {
      const d = toDecimal(r[k]);
      if (d === null) throw new PlanShapeError(`Row ${i + 1} is missing ${k}.`);
      out[k] = d;
    }
    out.label = `${r.pack_size} ${out.uom}`.trim();
    return out;
  });

  // Group by SKU, preserving the server's order. Sums use exact decimals.
  const skuOrder = [];
  const bySku = new Map();
  for (const r of rows) {
    if (!bySku.has(r.sku_id)) {
      bySku.set(r.sku_id, { sku_id: r.sku_id, label: r.label, excluded: r.excluded, rows: [] });
      skuOrder.push(r.sku_id);
    }
    bySku.get(r.sku_id).rows.push(r);
  }
  const subtotal = (list) => ({
    urgent: list.reduce((a, r) => a + r.urgent, 0),
    auto: list.reduce((a, r) => a + r.auto, 0),
    total: list.reduce((a, r) => a + r.total_units, 0),
    base: sumDecimals(list.map((r) => r.used_base_qty)),
    urgentBase: sumDecimals(list.map((r) => r.urgent_base_qty)),
    autoBase: sumDecimals(list.map((r) => r.auto_base_qty)),
  });
  const skus = skuOrder.map((id) => {
    const s = bySku.get(id);
    return { ...s, subtotal: subtotal(s.rows) };
  });
  const regions = ["IK", "OK"]
    .map((code) => ({ code, name: REGIONS[code], rows: rows.filter((r) => r.region_code === code) }))
    .filter((g) => g.rows.length)
    .map((g) => ({ ...g, subtotal: subtotal(g.rows) }));

  // Cross-checks against the server's own totals. Mismatch is surfaced, never "fixed".
  const checks = [];
  const urgentPlusAuto = addDecimal(totals.urgent_bulk, totals.auto_bulk);
  if (compareDecimal(urgentPlusAuto, totals.used_bulk) !== 0)
    checks.push("Urgent plus automatic bulk does not equal bulk used.");
  if (compareDecimal(addDecimal(totals.used_bulk, totals.residual_bulk), totals.available_bulk) !== 0)
    checks.push("Bulk used plus residual does not equal available bulk.");
  const rowsUsed = sumDecimals(rows.map((r) => r.used_base_qty));
  if (compareDecimal(rowsUsed, totals.used_bulk) !== 0)
    checks.push("The sum of row quantities does not equal bulk used.");

  return {
    policy: safeText(data.policy, 60),
    calculatedAt: data.calculated_at ? safeText(data.calculated_at, 40) : "",
    forecastMonth: data.forecast_month ? safeText(data.forecast_month, 10) : "",
    productId: Number(data.product_id),
    item: safeText(data.item, 200),
    uomBase: safeText(data.uom_base, 20),
    conversion: data.conversion_to_base === undefined ? null : toDecimal(data.conversion_to_base),
    totals,
    status: safeText(data.status, 30),
    residualReason: safeText(data.residual_reason, 30),
    targetMos: numOrNull(data.target_mos),
    serverWarnings: (Array.isArray(data.warnings) ? data.warnings : []).map((w) => safeText(w, 400)).filter(Boolean),
    rows,
    skus,
    regions,
    overall: subtotal(rows),
    checks,
    stockDates: [...new Set(rows.map((r) => r.stock_date).filter(Boolean))].sort(),
  };
}

/* ───────────── labels ───────────── */

export const STATUS_LABEL = Object.freeze({
  automatic: "Automatic filling",
  mixed: "Urgent orders + automatic filling",
  urgent_only: "Urgent orders only",
  unallocated: "Nothing allocated",
});
export const RESIDUAL_LABEL = Object.freeze({
  none: "No residual reason (bulk fully allocated within pack limits)",
  no_skus: "No eligible SKUs for this product",
  all_excluded: "Every SKU was excluded, so no automatic filling was possible",
  no_demand: "No eligible SKU has demand to replenish",
  limits_reached: "All eligible SKUs reached their coverage or unit limits",
  pack_does_not_fit: "The remaining bulk is smaller than any eligible pack",
});
export const ROW_REASON_LABEL = Object.freeze({
  excluded: "Excluded by operator",
  no_demand: "No demand",
  coverage_cap: "Stopped at slow-mover coverage cap",
  unit_limit: "Stopped at unit limit",
  balanced: "Balanced with other SKUs",
  bulk_exhausted: "Remaining bulk used up",
  pack_does_not_fit: "Next pack does not fit remaining bulk",
});
export const label = (map, key) => map[key] || (key ? `${key}` : "—");

export function rowStatus(r) {
  if (r.excluded) return "Excluded";
  if (r.urgent > 0 && r.auto > 0) return "Urgent + auto";
  if (r.urgent > 0) return "Urgent";
  if (r.auto > 0) return "Auto";
  return label(ROW_REASON_LABEL, r.reason);
}

/* ───────────── warnings ───────────── */

/**
 * Classify review notes. Server warning strings are shown verbatim (safe text);
 * additional categories are derived from SERVER row values for display only and
 * never alter an allocation. 12 months is a reporting threshold, not a cap.
 */
export function classifyWarnings(plan) {
  const out = [];
  const add = (kind, severity, title, items) => {
    if (items.length) out.push({ kind, severity, title, items });
  };
  const nm = (r) => `${r.label} ${r.region_code}`;
  const f1 = (n) => (Number.isFinite(n) ? n.toFixed(1) : "—");

  const residualLabel = label(RESIDUAL_LABEL, plan.residualReason);
  if (compareDecimal(plan.totals.residual_bulk, "0") > 0) {
    add("residual", "warn", "Unallocated residual bulk", [
      `${plan.totals.residual_bulk} ${plan.uomBase} of bulk is left over. ${residualLabel}.`,
    ]);
  }
  add("existing-excess", "review", `Existing excessive stock (already above ${REVIEW_MOS} months before filling)`,
    plan.rows.filter((r) => r.pre_mos !== null && r.pre_mos > REVIEW_MOS && r.auto === 0)
      .map((r) => `${nm(r)}: ${f1(r.pre_mos)} months, no automatic units added.`));
  add("increased-excess", "review", "Increased stock coverage on already-excessive SKUs",
    plan.rows.filter((r) => r.pre_mos !== null && r.pre_mos > REVIEW_MOS && r.auto > 0)
      .map((r) => `${nm(r)}: ${f1(r.pre_mos)} → ${f1(r.post_mos)} months (+${r.auto} packs).`));
  add("new-excess", "review", `Newly excessive projected coverage (above ${REVIEW_MOS} months after filling)`,
    plan.rows.filter((r) => r.post_mos !== null && r.post_mos > REVIEW_MOS && (r.pre_mos === null || r.pre_mos <= REVIEW_MOS) && r.auto > 0)
      .map((r) => `${nm(r)}: ${r.pre_mos === null ? "—" : f1(r.pre_mos)} → ${f1(r.post_mos)} months. Review before filling; this is not a limit.`));
  add("missing-forecast", "warn", "Missing forecast data",
    plan.rows.filter((r) => r.forecast_missing).map((r) => `${nm(r)}: no forecast supplied; demand ${r.demand}.`));
  add("missing-stock", "warn", "Missing stock snapshot",
    plan.rows.filter((r) => !r.stock_date).map((r) => `${nm(r)}: no snapshot date; stock taken as ${r.stock}.`));
  add("slow-mover", "info", "Slow-mover coverage restrictions applied",
    plan.rows.filter((r) => r.reason === "coverage_cap").map((r) => `${nm(r)}: capped at ${r.cap_mos === null ? "its cap" : f1(r.cap_mos) + " months"}.`));
  add("server", "info", "Notes from the server", plan.serverWarnings);
  add("integrity", "error", "Totals do not reconcile — do not rely on this plan", plan.checks);
  return out;
}

/* ───────────── presentation helpers ───────────── */

/** First day of the month the server plans for (same rule as the server: the next month after the 25th). */
export function forecastMonth(now = new Date()) {
  const y = now.getFullYear();
  const m = now.getMonth() + (now.getDate() > 25 ? 1 : 0);
  const d = new Date(y, m, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

/** Pre-calculation months of stock: stock ÷ governed forecast; null when there is no forecast. Display only. */
export function coverOf(stock, forecast) {
  const f = Number(forecast);
  const s = Number(stock);
  return Number.isFinite(f) && f > 0 && Number.isFinite(s) ? s / f : null;
}

export const fmtMos = (v) => (v === null || v === undefined || !Number.isFinite(v) ? "—" : v.toFixed(2));
export const fmtInt = (n) => (Number.isFinite(n) ? String(n) : "—");
export const fmtUnits = (n) => fmtInt(n);

const pad = (s, w, right) => (right ? String(s).padStart(w) : String(s).padEnd(w));
function table(headers, rows, rightCols = []) {
  const w = headers.map((h, i) => Math.max(String(h).length, ...rows.map((r) => String(r[i]).length)));
  const line = (cells) => cells.map((c, i) => pad(c, w[i], rightCols.includes(i))).join("  ").trimEnd();
  return [line(headers), line(w.map((n) => "-".repeat(n))), ...rows.map(line)];
}

const requestEcho = (plan, req) => {
  const urgent = (req?.p_urgent || []).map((o) => {
    const s = plan.skus.find((x) => x.sku_id === o.sku_id);
    return `${s ? s.label : "SKU " + o.sku_id} × ${o.units} packs → ${o.region_code}`;
  });
  const excl = (req?.p_excluded || []).map((id) => {
    const s = plan.skus.find((x) => x.sku_id === id);
    return s ? s.label : `SKU ${id}`;
  });
  return { urgent, excl };
};

/* ───────────── compact SKU-wise view (screen and clipboard share it) ───────────── */

/** One line per pack size: IK, OK and total packs, plus urgent/automatic split and bulk. */
export function compactPlan(plan) {
  const line = (s) => {
    const ik = s.rows.find((r) => r.region_code === "IK");
    const ok = s.rows.find((r) => r.region_code === "OK");
    return {
      sku_id: s.sku_id,
      label: s.label,
      excluded: s.excluded,
      ik: ik ? ik.total_units : null,
      ok: ok ? ok.total_units : null,
      total: s.subtotal.total,
      urgent: s.subtotal.urgent,
      auto: s.subtotal.auto,
      base: s.subtotal.base,
      review: s.rows.some((r) => r.post_mos !== null && r.post_mos > REVIEW_MOS),
    };
  };
  const regionTotal = (code) => plan.regions.find((g) => g.code === code)?.subtotal.total ?? null;
  return {
    lines: plan.skus.map(line),
    hasUrgent: plan.overall.urgent > 0,
    totals: {
      ik: regionTotal("IK"),
      ok: regionTotal("OK"),
      total: plan.overall.total,
      urgent: plan.overall.urgent,
      auto: plan.overall.auto,
      base: plan.overall.base,
    },
  };
}

/** Notes that change the operator's decision stay on the page; background notes live in the detail drawer. */
export const isDecisionNote = (g) => g.severity !== "info";

/* ───────────── copy: consolidated plan ───────────── */

export function planText(plan, req) {
  const { urgent, excl } = requestEcho(plan, req);
  const u = plan.uomBase;
  const t = plan.totals;
  const c = compactPlan(plan);
  const L = [];
  L.push(`FILL PLAN — ${plan.item}`);
  L.push(`Calculated: ${plan.calculatedAt || "—"}   Forecast month: ${plan.forecastMonth || "—"}`);
  L.push(`Result: ${label(STATUS_LABEL, plan.status)}`);
  L.push("");
  L.push("BULK");
  L.push(`  Available bulk:        ${t.available_bulk} ${u}`);
  if (c.hasUrgent) L.push(`  Urgent orders:         ${t.urgent_bulk} ${u}`);
  if (c.hasUrgent) L.push(`  Automatic filling:     ${t.auto_bulk} ${u}`);
  L.push(`  Total bulk utilised:   ${t.used_bulk} ${u}`);
  L.push(`  Remaining bulk:        ${t.residual_bulk} ${u}`);
  if (compareDecimal(t.residual_bulk, "0") > 0) L.push(`  Residual reason:       ${label(RESIDUAL_LABEL, plan.residualReason)}`);
  L.push("");
  if (urgent.length) L.push("URGENT ORDERS", ...urgent.map((s) => `  ${s}`), "");
  if (excl.length) L.push(`EXCLUDED PACK SIZES (both regions): ${excl.join(", ")}`, "");
  const dash = (n) => (n === null ? "—" : n);
  const headers = ["Pack", "IK", "OK", "Total", ...(c.hasUrgent ? ["Urgent", "Auto"] : []), `Bulk (${u})`];
  const rowOf = (l) => [l.label + (l.excluded ? " (excluded)" : ""), dash(l.ik), dash(l.ok), l.total, ...(c.hasUrgent ? [l.urgent, l.auto] : []), l.base];
  const right = headers.map((_, i) => i).slice(1);
  L.push("FILL QUANTITIES (packs)");
  L.push(
    ...table(headers, [...c.lines.map(rowOf), ["All pack sizes", dash(c.totals.ik), dash(c.totals.ok), c.totals.total, ...(c.hasUrgent ? [c.totals.urgent, c.totals.auto] : []), c.totals.base]], right).map((x) => `  ${x}`),
  );
  const w = classifyWarnings(plan).filter((x) => x.items.length);
  if (w.length) {
    L.push("", "REVIEW NOTES");
    for (const g of w) {
      L.push(`  ${g.title}`);
      g.items.forEach((i) => L.push(`    - ${i}`));
    }
  }
  return L.join("\n");
}

/* ───────────── workings ───────────── */

/** Returns [{ id, title, lines }]. The screen and the clipboard both render THIS array. */
export function workingsSections(plan, req) {
  const u = plan.uomBase;
  const t = plan.totals;
  const { urgent, excl } = requestEcho(plan, req);
  const S = [];
  const sec = (id, title, lines) => S.push({ id, title, lines });

  sec("inputs", "1. What was calculated", [
    `Product: ${plan.item} (product ${plan.productId}), base unit ${u}.`,
    `Planning policy: ${plan.policy || "—"}. Calculated ${plan.calculatedAt || "—"}.`,
    `Forecast month used: ${plan.forecastMonth || "—"} (the server uses next month from day 26).`,
    `Available bulk: ${t.available_bulk} ${u}.`,
    `Urgent orders: ${urgent.length ? urgent.join("; ") : "none"}.`,
    `Excluded pack sizes (both regions, this calculation only): ${excl.length ? excl.join(", ") : "none"}.`,
    `Stock snapshot date${plan.stockDates.length === 1 ? "" : "s"}: ${plan.stockDates.length ? plan.stockDates.join(", ") : "none supplied"}.`,
  ]);

  const stockLines = [];
  for (const s of plan.skus) {
    for (const r of s.rows) {
      stockLines.push(`${r.label} ${r.region_code}: opening stock ${r.stock} packs (${r.stock_date ? "snapshot " + r.stock_date : "no snapshot; taken as 0"}); ${r.pack} ${u} per pack.`);
    }
  }
  sec("stock", "2. Opening stock by pack size and region", [
    "Stock is free regional stock before filling. IK and OK are separate: stock in one region never covers the other. A negative balance is a deficit.",
    ...stockLines,
  ]);

  const dem = [
    "Monthly demand per pack size and region comes from the statistical forecast, plus governed forecast adjustments, with safeguards against one-off spikes.",
    "Statistical forecast (baseline) + governed adjustment = effective forecast. Safeguards: the baseline is protected against one-off spikes (capped at six times the twelve-month average when that average is at least 0.2, with an 80% history floor). The whole governed adjustment is then added and the result is never below zero.",
  ];
  for (const s of plan.skus) {
    for (const r of s.rows) {
      dem.push(
        `${r.label} ${r.region_code}: baseline ${r.raw}${r.forecast_missing ? " (forecast missing)" : ""}; adjustment ${r.delta >= 0 ? "+" : ""}${r.delta} → effective ${r.effective}; 12-month average ${r.avg12} (${r.nz12} positive month${r.nz12 === 1 ? "" : "s"}); protected baseline ${r.guarded_raw}; demand used ${r.demand} packs/month.`,
      );
    }
  }
  sec("demand", "3. Effective monthly demand", dem);

  const mos = [
    "Current MOS (months of stock) = opening stock ÷ monthly demand. It uses free stock only.",
    "Urgent orders are committed demand. They use bulk but do not increase freely available stock, so they are not counted as coverage when MOS is calculated.",
  ];
  for (const s of plan.skus) {
    for (const r of s.rows) {
      mos.push(`${r.label} ${r.region_code}: ${r.stock} ÷ ${r.demand} → current MOS ${fmtMos(r.pre_mos)}${r.pre_mos === null ? " (no demand)" : ""}.`);
    }
  }
  sec("mos", "4. Current months of stock (MOS)", mos);

  const urgentRows = plan.rows.filter((r) => r.urgent > 0);
  sec("urgent", "5. Urgent commitments and exclusions", [
    urgentRows.length
      ? "Urgent orders were reserved first, before any automatic filling:"
      : "No urgent orders were reserved.",
    ...urgentRows.map((r) => `${r.label} ${r.region_code}: ${r.urgent} packs × ${r.pack} ${u} = ${r.urgent_base_qty} ${u}.`),
    `Urgent bulk reserved: ${t.urgent_bulk} ${u}.`,
    excl.length
      ? `Excluded pack sizes received no automatic units: ${excl.join(", ")}. Their share was left for other eligible pack sizes.`
      : "No pack size was excluded.",
  ]);

  const auto = [
    "Automatic filling uses the bulk left after urgent orders, in this order:",
    "  a. Shortage first: each feasible pair with no free stock (nonpositive stock) and demand receives one pack, highest demand first, then cheaper pack, SKU and region.",
    "  b. Dynamic stock-coverage balancing: the lowest coverage is raised together, using whole packs, until bulk or the limits run out.",
    "  c. Whole packs only: a pack is added only if it fits the remaining bulk. A cap is never rounded up.",
    "  d. Slow-mover safeguards: rarely sold lines stop at 3 months of cover; slow, large packs stop at 2.5 months. Normal lines have no ceiling.",
    plan.targetMos === null
      ? "Balancing level: no balancing pass was needed."
      : `First balancing level: ${fmtMos(plan.targetMos)} months of cover after shortages were seeded. Later feasible lines can end above it.`,
  ];
  sec("rules", "6. How automatic filling decides", auto);

  const fin = [];
  for (const s of plan.skus) {
    for (const r of s.rows) {
      const cap = r.cap_mos === null ? "no cap" : `cap ${fmtMos(r.cap_mos)} months`;
      fin.push(
        `${r.label} ${r.region_code}: urgent ${r.urgent} + automatic ${r.auto} = ${r.total_units} packs (${r.used_base_qty} ${u}); MOS ${fmtMos(r.pre_mos)} → ${fmtMos(r.post_mos)}; ${cap}, unit limit ${r.limit === null ? "none" : r.limit}. ${label(ROW_REASON_LABEL, r.reason)}.`,
      );
    }
  }
  sec("final", "7. Final allocation by pack size and region", fin);

  sec("recon", "8. Reconciliation and residual bulk", [
    `Available ${t.available_bulk} ${u} = urgent ${t.urgent_bulk} + automatic ${t.auto_bulk} + remaining ${t.residual_bulk}.`,
    `Total bulk utilised: ${t.used_bulk} ${u}. Remaining bulk: ${t.residual_bulk} ${u}.`,
    compareDecimal(t.residual_bulk, "0") > 0
      ? `Why bulk remains: ${label(RESIDUAL_LABEL, plan.residualReason)}.`
      : "No bulk remains.",
    "Bulk is never overspent and is never forced into stock that does not need it. Twelve months of cover is a review flag only; it does not limit or move any allocation.",
    ...plan.checks.map((c) => `CHECK FAILED: ${c}`),
  ]);
  return S;
}

export function workingsText(sections, plan) {
  const head = plan ? [`CALCULATION WORKINGS — ${plan.item}`, ""] : [];
  return [...head, ...sections.flatMap((s) => [s.title.toUpperCase(), ...s.lines.map((l) => `  ${l}`), ""])].join("\n").trimEnd();
}
