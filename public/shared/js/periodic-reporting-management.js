// Periodic Management Reporting — the one management reading of a report (issue #641). The screen, the infographic and the PDF all render this model, so a
// measure cannot differ between them. Pure and DOM-free. It only arranges and words what the server supplied: it never calculates a shortage, a coverage
// class, an uncovered quantity or a rank. Absent or unusable material evidence gives "not assessed", never a zero and never the old table.
import { num, fmtInt, fmtQty, fmtPct, fmtDate, fmtDateShort } from "./periodic-reporting-contract.js?v=20261229-pr38";
import * as M from "./periodic-reporting-model.js?v=20261229-pr38";
import { sourceFreshness, freshnessNotes, interimStatus, priorityView } from "./periodic-reporting-evidence.js?v=20261229-pr38";

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
const arr = (v) => (Array.isArray(v) ? v : []);
const has = (v) => v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v));
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthName = (s) => (s ? MONTHS[+String(s).slice(5, 7) - 1] : "");
const sum = (a, b) => (has(a) && has(b) ? Number(a) + Number(b) : null);

/** ₹1.44 cr, ₹63.29 lakh, ₹12,345. */
export function money(v) {
  if (!has(v)) return "not available";
  const x = Number(v), a = Math.abs(x), s = x < 0 ? "−" : "";
  const f = (n) => n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  if (a < 100000) return `${s}₹${a.toLocaleString("en-IN", { maximumFractionDigits: a < 1000 ? 2 : 0 })}`;
  return a < 10000000 ? `${s}₹${f(a / 100000)} lakh` : `${s}₹${f(a / 10000000)} cr`;
}
/** One precision for a whole row, so that it adds up: whole numbers for Nos and for rows holding 1,000 or more, one decimal otherwise. */
export function rowFormat(uom, values) {
  const whole = /^nos$/i.test(String(uom || "")) || values.some((v) => has(v) && Math.abs(Number(v)) >= 1000);
  return (v) => (has(v) ? Number(v).toLocaleString("en-IN", { maximumFractionDigits: whole ? 0 : 1 }) : "—");
}
const withUnit = (t, uom) => (t === "—" || !uom ? t : `${t} ${uom}`);
const batchWord = (n) => `${fmtInt(n)} ${n === 1 ? "batch" : "batches"}`;
const materialWord = (n) => `${fmtInt(n)} ${n === 1 ? "material" : "materials"}`;

export const COVERAGE_LABEL = Object.freeze({ FULL: "Fully covered by approved indents", PART: "Partly covered by approved indents", NONE: "Without approved indents", NOT_ASSESSED: "Coverage not assessed" });
// A withheld block carries no reason, so the views it needs are named here (the server's own rule for the section). Access is never widened to fill a reading.
export const MATERIAL_ACCESS = "It needs view access to the Materials and Production dashboards, the Production Execution Queue and the MRP Material Board.";
/** Short cause words for the one-line count; they add up to the count and match the groups in Records to complete. */
const UNASSESSED_SHORT = { STOCK_ITEM_NOT_LINKED: "not linked to Tally", STOCK_ITEM_NOT_IN_LOAD: "not in the latest stock load", NEGATIVE_STOCK: "negative stock", UNIT_MISMATCH: "unit differs", GENERATION_MISMATCH: "different refresh runs", ISSUE_REVIEW: "issues to review", NO_USABLE_STOCK: "cause not identified" };
export const UNASSESSED = Object.freeze({
  STOCK_ITEM_NOT_LINKED: ["Not linked to any Tally stock item", "Link the material to its Tally item, or confirm how its stock is meant to be recorded."],
  STOCK_ITEM_NOT_IN_LOAD: ["Linked, but absent from the latest stock load", "Check the Tally item name, and whether the item is still used."],
  NEGATIVE_STOCK: ["Recorded stock is negative", "Correct the stock entry in Tally."],
  UNIT_MISMATCH: ["Units differ between records", "Make the unit the same in the material and stock records."],
  GENERATION_MISMATCH: ["Records come from different refresh runs", "Check again after the next refresh."],
  ISSUE_REVIEW: ["Issue records need review", "Reconcile the material issues."],
  NO_USABLE_STOCK: ["No usable stock record; cause not identified", "Review the stock record."],
});
const cause = (code) => UNASSESSED[code] || UNASSESSED.NO_USABLE_STOCK;
/** Unassessed materials grouped by cause, each with what to correct. Never counted as shortages. */
export function unassessedGroups(list) {
  const by = new Map();
  for (const x of arr(list).filter(obj)) {
    const code = UNASSESSED[x.reason] ? x.reason : "NO_USABLE_STOCK", g = by.get(code) || { code, cause: cause(code)[0], action: cause(code)[1], materials: [] };
    g.materials.push({ name: String(x.name || "Name not recorded"), kind: x.kind, batches: num(x.batches) });
    by.set(code, g);
  }

  return Object.keys(UNASSESSED).map((c) => by.get(c)).filter(Boolean);
}

const shortRow = (x) => {
  const uom = x.uom ? String(x.uom) : "", f = rowFormat(uom, [x.short_qty, x.outstanding_indent_qty, x.uncovered_qty, x.stock_qty]);
  return { rank: num(x.impact_rank), kind: x.kind, name: String(x.name || "Name not recorded"), uom, batches: num(x.batches_short), inProcess: num(x.batches_in_process_short),
    ownNeed: num(x.batches_own_need_exceeds_stock), competing: num(x.batches_competing), coverage: x.coverage || null, coverageLabel: COVERAGE_LABEL[x.coverage] || "", reason: x.reason ? cause(x.reason)[0] : "",
    short: withUnit(f(x.short_qty), uom), stock: withUnit(f(x.stock_qty), uom), indent: f(x.outstanding_indent_qty), uncovered: withUnit(f(x.uncovered_qty), uom), receivingOnly: x.receiving_only === true };
};
const byRank = (a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || a.name.localeCompare(b.name);
const stockDates = (g) => {
  const rm = g?.rm_stock_as_of, pm = g?.pm_stock_as_of;
  return rm && pm && rm !== pm ? `stock: raw ${fmtDateShort(rm)}, packing ${fmtDateShort(pm)}` : rm || pm ? `stock ${fmtDateShort(rm || pm)}` : "stock date not recorded";
};

/** Materials: state "D" (no usable assessment) or "ASSESSED"; access "FULL" (procurement view) or "RESTRICTED". */
export function materialsView(doc) {
  const out = readMaterials(doc), stale = interimStatus(doc), pv = priorityView(doc, 0);
  // A material assessment that is not current marks the report interim and says why, whichever contract raised it; a refused block is said so, never dropped silently.
  if (stale.interim) { out.interim = true; out.interimText = [out.interimText, `${stale.label}. ${stale.reason}`].filter(Boolean).join(" "); }
  out.notAssessedText = out.notAssessedCount ? `${fmtInt(out.notAssessedCount)} not assessed, not counted as short: ${out.notAssessed.map((g) => `${fmtInt(g.materials.length)} ${UNASSESSED_SHORT[g.code]}`).join(", ")}` : "";
  out.notices = pv?.invalid || [];
  return out;
}
/** The stock value at known rates with its RM, PM and IND parts, exactly as the server valued them. A part without a value is said so, never shown as zero; the parts are checked against the total before rounding. */
function stockValueView(value, cats) {
  const total = num(value.scope?.known_value), cols = (cats?.cols || []).filter((c) => c.code !== "UNCLASSIFIED" || (c.rows || 0) > 0);
  const classes = cols.map((c) => ({ code: c.code, label: c.short, value: money(c.value), amount: c.value }));
  const all = cols.length > 0 && total !== null && cols.every((c) => c.value !== null), diff = all ? cols.reduce((a, c) => a + c.value, 0) - total : null, noRate = cols.reduce((a, c) => a + (c.noRate || 0), 0);
  const note = [!classes.length ? "The split by RM, PM and IND was not supplied." : !all ? "One or more parts have no value, so the split is incomplete." : Math.abs(diff) >= 0.5 ? `The parts differ from the total by ${money(Math.abs(diff))}.` : "Rounded; the parts add up to the total before rounding.",
    noRate ? `${fmtInt(noRate)} ${noRate === 1 ? "item has" : "items have"} no usable rate and ${noRate === 1 ? "is" : "are"} not valued.` : ""].filter(Boolean).join(" ");
  // gap: what the short surfaces must still say when the parts do not make up the total; unvalued: lines outside the value
  const gap = !classes.length ? "Split by RM, PM and IND not supplied." : !all ? "Split incomplete: a part has no value." : Math.abs(diff) >= 0.5 ? `Parts differ from the total by ${money(Math.abs(diff))}.` : "";
  return { total: money(total), gap, unvalued: noRate, classes, split: classes.map((c) => `${c.label} ${c.value}`).join(" · "), note, reconciled: all && Math.abs(diff) < 0.5 };
}
function readMaterials(doc) {
  const value = M.dataOf(doc, "materials") ? M.inventoryVm(doc, "materials") : null, cats = M.materialsByCategory(doc);
  const stockValue = value ? stockValueView(value, cats) : null;
  const base = { stockValue, stockWhy: stockValue ? "" : M.sectionWhy(doc, "materials", "Materials stock values"), stale: freshnessNotes(sourceFreshness(doc)), interim: false, interimText: "", notAssessed: [], notAssessedCount: 0 };
  const ms = M.sec(doc, "material_shortages"), mp = obj(obj(ms?.data)?.material_priority_v1), supply = obj(mp?.supply);
  const gen = obj(supply?.generation);
  const unusable = (why) => ({ ...base, state: "D", headline: "Material shortages could not be assessed.", why,
    lastAssessed: gen?.assessed_at ? `Last completed assessment: ${fmtDate(String(gen.assessed_at).slice(0, 10))}.` : "", dateLabel: gen ? stockDates(gen) : "" });
  if (ms?.status === "WITHHELD") return { ...unusable(`The material assessment is outside the access used for this report. ${MATERIAL_ACCESS}`), access: "WITHHELD", headline: "Material shortages are not shown for this access." };
  if (ms && M.sectionState(doc, "material_shortages") === "FAILED") return unusable("The material assessment could not be read. Generate the report again.");
  if (!supply) return unusable("The server did not supply a material assessment for this report.");
  if (!["CURRENT", "INTERIM"].includes(supply.state) || !gen || !Array.isArray(mp.kinds)) return unusable("Shortages are not shown because the stock and batch records do not belong together.");

  const qs = M.sec(doc, "material_quantities"), sp = obj(obj(qs?.data)?.supply_position);
  // The restricted breakdown is used only when it describes the same published assessment as the report.
  const sameRun = !!sp && obj(sp.generation)?.id === gen.id, full = sameRun && ["CURRENT", "INTERIM"].includes(sp.state) && Array.isArray(sp.items);
  const interim = supply.state === "INTERIM" || (full && sp.state === "INTERIM");
  const month = String(gen.queue_month || ""), reportMonthDiffers = interim && !gen.newer_stock_loaded && month;
  const out = { ...base, state: "ASSESSED", interim, access: full ? "FULL" : "RESTRICTED", dateLabel: interim ? `assessed on ${stockDates(gen).replace(/^stock:? /, "")} stock` : stockDates(gen),
    interimText: !interim ? "" : reportMonthDiffers ? `Interim. Assessed for ${monthName(month)}; the new month is not yet assessed.` : "Interim. Newer stock is loaded and is not yet included. Generate the report again after the next refresh.",
    note: "" };
  if (!full) out.note = !qs ? "Indent coverage is being read." : qs.status === "WITHHELD" ? "" : sp && !sameRun ? "The assessment changed while this report was prepared, so indent coverage is not shown. Generate the report again." : "Indent coverage and quantities could not be read, so they are not shown.";

  out.notAssessed = unassessedGroups(full ? sp.not_assessed : supply.not_assessed);
  out.notAssessedCount = out.notAssessed.reduce((a, g) => a + g.materials.length, 0);
  const shortRm = num(supply.short?.RM), shortPm = num(supply.short?.PM);
  out.short = { total: sum(shortRm, shortPm), rm: shortRm, pm: shortPm };

  if (full) {
    out.rows = sp.items.filter(obj).map(shortRow).sort(byRank);
    out.listComplete = true;
    const s = sp.summary || {}, both = (k) => sum(s.RM?.[k], s.PM?.[k]);
    out.coverage = [["FULL", both("full"), "fully covered"], ["PART", both("part"), "partly covered"], ["NONE", both("none"), "without approved indents"], ["NOT_ASSESSED", both("coverage_not_assessed"), "coverage not assessed"]]
      .map(([code, n, label]) => ({ code, n, label })).filter((x) => x.n > 0 || x.code !== "NOT_ASSESSED");
    out.byClass = ["RM", "PM"].map((k) => ({ kind: k, ...(obj(s[k]) || {}) }));
    out.notFull = out.rows.filter((r) => r.coverage === "PART" || r.coverage === "NONE");
    out.receivingOnly = both("receiving_only") || 0;
    const fi = obj(sp.further_indent);
    out.further = !fi || fi.state === "UNAVAILABLE" ? { available: false, note: "Further indent needs could not be read from the procurement planner." }
      : { available: true, month: monthName(fi.planning_month), rm: num(fi.counts?.RM), pm: num(fi.counts?.PM), provisional: num(fi.provisional) || 0, notAssessed: num(fi.not_assessed) || 0,
          items: arr(fi.items).filter(obj).map((x) => ({ kind: x.kind, name: String(x.name), qty: withUnit(rowFormat(x.uom, [x.qty])(x.qty), x.uom), provisional: x.requirement_state === "PROVISIONAL" })) };
    if (out.further.available) {
      // the further-indent quantity of the leading material, when the planner lists it: a lookup, never a calculation
      const lead = out.rows.map((r) => out.further.items.find((i) => i.kind === r.kind && i.name === r.name)).find(Boolean);
      out.further.leading = lead || null;
    }
    const v = obj(sp.outstanding_indent_value);
    out.indentValue = v ? { known: `${money(v.known_value_inr)}${num(v.lines_without_value) ? " or more" : ""}`, older: money(v.older_than_180_days_inr), olderValue: num(v.older_than_180_days_inr),
      lines: num(v.lines), withoutValue: num(v.lines_without_value), byClass: Object.entries(obj(v.by_kind) || {}).map(([k, x]) => ({ kind: k, value: money(x) })) } : null;
  } else {
    const rows = mp.kinds.filter(obj).flatMap((k) => arr(k.items).filter(obj).map((x) => ({ rank: num(x.impact_rank), kind: k.kind, name: String(x.material || "Name not recorded"), batches: num(x.batches_short), inProcess: num(x.batches_in_process_short) })));
    out.rows = rows.sort(byRank);
    out.listComplete = mp.kinds.every((k) => num(k.items_included) === num(k.ranked_items));
  }

  const total = out.short.total;
  out.headline = total === 0 ? "No materials are short for batches in the queue." : `${materialWord(total)} ${total === 1 ? "is" : "are"} short for batches in the queue`;
  if (full && total > 0 && out.notFull.length === 0 && !(out.coverage.find((x) => x.code === "NOT_ASSESSED")?.n > 0)) out.allCovered = "Approved indents fully cover every shortage. These materials are still short.";
  return out;
}

// ---- the other areas -----------------------------------------------------------------------------------------------------------------------------
const PERIOD = { daily: ["Previous day", "Same day last year"], weekly: ["Previous week", "Same week last year"], monthly: ["Previous month", "Same month last year"] };
const NOUN = { daily: "day", weekly: "week", monthly: "month" };
const periodName = (doc) => (doc.kind === "monthly" ? monthName(doc.to) : doc.kind === "weekly" ? "This week" : fmtDateShort(doc.to));
const change = (cur, base) => { const p = M.pctChange(cur, base); return p === null ? null : { p, text: M.fmtChange(p), phrase: `${fmtPct(Math.abs(p))} ${p < 0 ? "below" : "above"}` }; };

function salesView(doc) {
  const t = M.dataOf(doc, "sales") ? M.salesTriple(doc, "sales") : null;
  if (!t) return { available: false, note: M.sectionWhy(doc, "sales", "Sales figures") };
  const k = doc.kind, cur = t.current?.amount ?? null, prev = t.previous?.amount ?? null, prior = t.prior?.amount ?? null;
  const max = Math.max(...[cur, prev, prior].filter(has).map(Number), 0);
  const reads = [t.current, t.previous, t.prior].map((x) => M.salesReading(doc, x));
  const bar = (label, amount, r) => ({ label, value: r.value && !has(amount) ? r.value : money(amount), share: has(amount) && max > 0 ? Math.max(0, Number(amount)) / max : 0, available: has(amount) });
  const cum = M.dataOf(doc, k === "monthly" ? "sales_fytd" : "sales_mtd") ? M.salesTriple(doc, k === "monthly" ? "sales_fytd" : "sales_mtd") : null;
  const terr = M.dataOf(doc, "sales_territory") ? M.rankRows(doc, "sales_territory") : null, tl = terr ? M.territoryLeaders(terr.rows) : null;
  const prod = M.dataOf(doc, "sales_products") ? M.topByCurrent(M.rankRows(doc, "sales_products").rows, 1)[0] : null;
  // periods with nothing on record and nothing that confirms it are named once, together; their values already read "Not confirmed" or, for last year, "No sales data available"
  const open = [t.current, t.previous, t.prior].map((x, i) => (["UNCONFIRMED", "HISTORICAL"].includes(reads[i].state) ? (x.from === x.to || !x.from ? "" : `${fmtDateShort(x.from)} to `) + (i === 2 ? fmtDate(x.to) : fmtDateShort(x.to)) : "")).filter(Boolean);
  const so = M.salesObservation(doc), dPrev = change(cur, prev), dPrior = change(cur, prior);
  return {
    available: true, value: has(cur) ? money(cur) : reads[0].value, reading: reads[0].state, bars: [bar(periodName(doc), cur, reads[0]), bar(PERIOD[k][0], prev, reads[1]), bar(PERIOD[k][1], prior, reads[2])],
    // why a figure or a comparison is missing: the selected period first, then the comparisons; nothing when every figure is there
    // notes explain in full (details and PDF); briefs are the one-line wording for the summary and the infographic
    notes: [reads[0].note, has(prev) ? "" : reads[1].note, has(prior) ? "" : reads[2].note].filter(Boolean),
    briefs: [reads[0].brief, has(prev) ? "" : reads[1].brief, has(prior) ? "" : reads[2].brief, open.length ? `No sales records or confirmed import for ${open.join(" or ")}.` : ""].filter(Boolean), sourced: reads.map((r) => M.SALES_EVIDENCE[r.evidence]),
    against: [dPrev ? "" : has(prev) ? `previous ${NOUN[k]} ${money(prev)}` : t.previous ? `previous ${NOUN[k]}: ${reads[1].short}` : "", dPrior ? "" : has(prior) ? `last year ${money(prior)}` : t.prior ? `last year: ${reads[2].short}` : ""], previous: dPrev, lastYear: dPrior,
    toDate: cum?.current?.amount != null ? { label: k === "monthly" ? "Year to date" : "Month to date", value: money(cum.current.amount), change: change(cum.current.amount, cum.prior?.amount) } : null,
    territory: tl?.lead ? { label: tl.lead.label, value: money(tl.lead.current) } : null,
    unassigned: tl?.unassigned ? { value: money(tl.unassigned.value), share: tl.unassigned.share != null ? fmtPct(tl.unassigned.share) : "" } : null,
    product: prod ? { label: prod.label, value: money(prod.current) } : null,
    customers: terr?.totals?.cur?.customers ?? null,
    evidence: so && !so.complete ? `Sales evidence ${so.through ? `through ${fmtDate(so.through)} · ` : ""}${so.observed} of ${so.total} days observed` : "",
  };
}
function productionViewModel(doc) {
  const pw = M.productionView(doc), mx = pw.matrix, a = pw.activity;
  const pl = doc.kind !== "daily" ? M.planVm(doc) : null, pc = pl ? M.planCounts(pl) : null;
  const span = doc.kind === "daily" ? fmtDate(doc.to) : pw.noun, packed = M.activityReading(a, "filled"), moved = M.activityReading(a, "transferred");
  return {
    available: !!(pw.known || a), note: M.sectionWhy(doc, "production_summary", "Production figures"), activityWhy: a ? "" : M.sectionWhy(doc, "production_summary", "Production activity figures"),
    active: pw.known ? { total: mx.total, read: mx.read ? fmtDateShort(mx.read) : "", stages: mx.rows.map((r) => ({ state: r.state, label: r.label, n: r.batches })) } : null,
    packed: packed.text, packedKnown: packed.known, transferred: moved.text, transferredKnown: moved.known, notes: [M.activityNote(a, span)].filter(Boolean), brief: M.activityNote(a, span, true),
    received: a ? (a.receipts.length ? a.receipts.map((x) => `${fmtQty(x.qty)} ${x.uom}`).join(" · ") : M.noReceipts(a)) : "not available",
    plan: pc && has(pc.applied) && has(pc.commenced) ? { month: monthName(pl.month), applied: Number(pc.applied), commenced: Number(pc.commenced), withReceipt: pc.withReceipt, cutoff: pc.cutoff ? fmtDateShort(pc.cutoff) : "" } : null,
  };
}
function fgViewModel(doc) {
  const f = M.dataOf(doc, "finished_goods") ? M.inventoryVm(doc, "finished_goods") : null;
  if (!f) return { available: false, note: M.sectionWhy(doc, "finished_goods", "Finished-goods stock figures") };
  const s = f.scope || {}, cov = M.fgCoverage(doc), hc = M.fgHighCover(doc), cr = M.fgCritical(doc), d = M.sourceDates(doc).fg;
  return { available: true, value: money(s.stock_value?.overall), skus: num(s.skus), zero: cov?.zero ?? null, below1: cov?.below1 ?? null, negative: cov?.negative ?? null,
    high: hc ? { skus: hc.skus, value: hc.value !== null ? money(hc.value) : "" } : null, critical: cr.critical ? cr.critical.name : null, asOf: d.asOf ? fmtDateShort(d.asOf) : "" };
}
function financeViewModel(doc) {
  const f = M.dataOf(doc, "finance") ? M.financeVm(doc) : null;
  if (!f?.groups?.length) return { available: false, note: M.sectionWhy(doc, "finance", "Outstanding balances") };
  const aged = M.finAged90(f);
  const groups = f.groups.slice(0, 2).map((g) => {
    const a = aged.find((x) => x.key === g.key), kind = /receiv|debtor/i.test(g.label) ? "Receivables" : /payab|creditor/i.test(g.label) ? "Payables" : g.label;
    const shown = !!a && a.share !== null, credit = a?.recentCredit ? money(a.recentCredit) : "";
    // The percentage always names its denominator. The net balance is the server's; a recent net credit inside it is said beside it, never removed from it.
    return { kind, total: money(g.total), over: a && a.over !== null ? money(a.over) : null, share: shown ? fmtPct(a.share) : null, shareText: shown ? `${fmtPct(a.share)} of net` : null, overShare: shown ? a.share / 100 : null, credit,
      note: credit && shown ? `The net balance is after ${credit} of recent payments or advances not yet matched to bills, so the older share reads higher.` : "" };
  });
  const d = M.sourceDates(doc).finance;
  return { available: true, groups, asOf: d ? fmtDateShort(d) : "" };
}

function headlines(doc, v) {
  const k = doc.kind, na = (label) => ({ label, value: "Not available", sub: "", missing: true });
  const s = v.sales, p = v.production, m = v.materials, g = v.fg, f = v.finance, out = [];
  const sLabel = k === "monthly" ? `Sales in ${monthName(doc.to)}` : k === "weekly" ? "Sales in the week" : `Sales on ${fmtDateShort(doc.to)}`;
  if (s.available) {
    const bits = [s.previous ? `${s.previous.phrase} the previous ${NOUN[k]}` : s.against[0], s.lastYear ? `${s.lastYear.phrase} last year` : s.against[1]].filter(Boolean);
    const sub = bits.join(s.previous && s.lastYear ? " and " : "; ") || "No comparison is available";
    out.push({ id: "sales", label: sLabel, value: s.value, sub: s.reading === "PART_DAY" ? `not a full ${NOUN[k]} yet` : sub.charAt(0).toUpperCase() + sub.slice(1) });
  } else out.push({ id: "sales", ...na(sLabel) });
  if (p.plan) out.push({ id: "production", label: `${p.plan.month} plan`, value: `${fmtInt(p.plan.commenced)} of ${batchWord(p.plan.applied)}`, sub: `commenced${p.plan.cutoff ? ` by ${p.plan.cutoff}` : ""}${has(p.plan.withReceipt) ? `; ${fmtInt(p.plan.withReceipt)} have a recorded receipt` : ""}` });
  else if (p.active) out.push({ id: "production", label: "Production", value: `${fmtInt(p.active.total)} active batches`, sub: p.packedKnown ? `${p.packed} packed` : `packing: ${p.packed}` });
  else out.push({ id: "production", ...na("Production") });
  if (m.access === "WITHHELD") out.push({ id: "materials", label: "Materials", value: "Access restricted", sub: "shortages are not shown", missing: true });
  else if (m.state === "D") out.push({ id: "materials", label: "Materials", value: "Not assessed", sub: "shortages could not be assessed", missing: true });
  else if (m.access === "FULL" && m.short.total > 0) out.push({ id: "materials", label: "Materials", value: `${fmtInt(m.notFull.length)} not fully covered`, sub: `by approved indents, of ${materialWord(m.short.total)} short for the queue` });
  else out.push({ id: "materials", label: "Materials", value: `${materialWord(m.short.total)} short`, sub: "for batches in the queue" });
  if (g.available && has(g.zero) && has(g.below1)) out.push({ id: "fg", label: "Finished goods", value: `${fmtInt(g.zero + g.below1)} SKUs low or out`, sub: `${fmtInt(g.zero)} out of stock, ${fmtInt(g.below1)} under one month` });
  else out.push({ id: "fg", ...na("Finished goods") });
  const aged = f.available ? [...f.groups].sort((a) => (a.kind === "Payables" ? -1 : 1)).filter((x) => x.over !== null) : [];
  if (aged.length) out.push({ id: "finance", label: "Balances older than 90 days", value: `${aged[0].over} ${aged[0].kind === "Payables" ? "payable" : "receivable"}`, sub: aged[1] ? `and ${aged[1].over} ${aged[1].kind === "Payables" ? "payable" : "receivable"}` : "" });
  else out.push({ id: "finance", ...na("Balances older than 90 days") });
  if (m.interim && out[2]) out[2].sub = `interim · ${out[2].sub}`;
  return out;
}

/** The whole management reading of a daily, weekly or monthly document. */
export function managementView(doc) {
  const v = { kind: doc.kind, sales: salesView(doc), production: productionViewModel(doc), materials: materialsView(doc), fg: fgViewModel(doc), finance: financeViewModel(doc) };
  v.headlines = headlines(doc, v);
  return v;
}
