// Periodic Management Reporting — the executive briefing.
// A compact, plain-language one-page summary: one small card per Executive Intelligence lens (Sales Performance, Production Performance, Finished Goods,
// Materials Inventory, Finance). Management Alerts are deliberately not part of it. Every figure carries its description and unit; nothing here is
// derived beyond what the server returned. The same briefing is the WhatsApp infographic and the opening page of the PDF.
import { KINDS, fmtInt, fmtQty, fmtPkg, fmtPct, fmtInstant, fmtDate, fmtDateShort, num } from "./periodic-reporting-contract.js?v=20261226-pr34";
import { esc } from "./periodic-reporting-charts.js?v=20261226-pr34";
import * as M from "./periodic-reporting-model.js?v=20261226-pr34";
import * as E from "./periodic-reporting-evidence.js?v=20261226-pr34";
import { footerText } from "./periodic-reporting-footer.js?v=20261226-pr34";
import { matrixModel } from "./periodic-reporting-matrix.js?v=20261226-pr34";
import { readinessNote } from "./periodic-reporting-readiness.js?v=20261226-pr34";
import { managementView } from "./periodic-reporting-management.js?v=20261226-pr34";

export const ORG_NAME = "Santhigiri Ayurveda Siddha Vaidyasala";
const hasV = (v) => v !== null && v !== undefined && v !== "" && !Number.isNaN(Number(v));

// Money in words management reads aloud: ₹6.96 lakh, ₹7.62 crore, ₹12,345.
export function inrWords(v) {
  if (!hasV(v)) return "not available";
  const x = Number(v), a = Math.abs(x), s = x < 0 ? "−" : "";
  const f = (n) => n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  if (a < 100000) return `${s}₹${a.toLocaleString("en-IN", { maximumFractionDigits: a < 1000 ? 2 : 0 })}`;
  if (a < 10000000) return `${s}₹${f(a / 100000)} lakh`;
  return `${s}₹${f(a / 10000000)} crore`;
}
const UOM = { Kg: "kg", KG: "kg", L: "litres", Nos: "nos", NOS: "nos", g: "g", ml: "ml" };
const uom = (u) => UOM[u] || u;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const longDate = (s) => `${+s.slice(8, 10)} ${MONTHS_LONG[+s.slice(5, 7) - 1]} ${s.slice(0, 4)}`;
export function briefingDate(doc) {
  if (doc.kind === "daily") return `${WEEKDAYS[new Date(`${doc.to}T00:00:00Z`).getUTCDay()]}, ${longDate(doc.to)}`;
  if (doc.kind === "weekly") return `Week ${+doc.from.slice(8, 10)} ${MONTHS_LONG[+doc.from.slice(5, 7) - 1]} to ${longDate(doc.to)}`;
  return `${MONTHS_LONG[+doc.to.slice(5, 7) - 1]} ${doc.to.slice(0, 4)}`;
}
// Management-friendly stage names. They state what the record says, and never imply that a batch is complete.
export const STAGE_LABEL = Object.freeze({
  NOT_INITIATED: "Not yet started", WIP: "In process", FG_BULK: "Bulk held in stock", BOTTLED: "Bottled stock held", MIXED: "More than one stage", TRANSFERRED_ONLY: "Transfer to finished goods recorded",
});

const ICON = {
  sales: `<path d="M4 19V9m6 10V5m6 14v-7m5 7H3"/>`, production: `<path d="M3 20h18M5 20V9l5 3V9l5 3V5h4v15"/>`, fg: `<path d="M3 8l9-5 9 5v8l-9 5-9-5V8zm0 0l9 5 9-5m-9 5v8"/>`,
  materials: `<path d="M7 3h10l2 5H5l2-5zm-2 5v11a1 1 0 001 1h12a1 1 0 001-1V8m-9 4h4"/>`, finance: `<path d="M4 7h16v11H4zm0 4h16M8 15h3"/>`,
};
const row = (label, value, tone = "", sub = "") => ({ label, value, tone, ...(sub ? { sub } : {}) });
const dated = (d) => (d ? longDate(String(d).slice(0, 10)) : "");
const shortDated = (d) => fmtDate(d);
const noun = (k) => ({ daily: "the day", weekly: "the week", monthly: "the month" }[k]);

function salesCard(doc, mk) {
  const k = doc.kind, n = { daily: "day", weekly: "week", monthly: "month" }[k];
  const s = M.sec(doc, "sales");
  if (!s || !M.dataOf(doc, "sales")) return { id: "sales", title: "Sales Performance", note: "Sales figures are not available for this report." };
  const t = M.salesTriple(doc, "sales");
  const rows = [];
  const prev = { daily: "Previous day", weekly: "Previous week", monthly: "Previous month" }[k], yr = { daily: "Same day last year", weekly: "Same week last year", monthly: "Same month last year" }[k];
  const chg = (a, b) => M.fmtChange(M.pctChange(a, b));
  const withDelta = (r, d) => (d ? { ...r, delta: d } : r);
  if (t?.previous?.amount != null) rows.push(withDelta(row(prev, inrWords(t.previous.amount)), chg(t.current?.amount, t.previous.amount)));
  if (t?.prior?.amount != null) rows.push(withDelta(row(yr, inrWords(t.prior.amount)), chg(t.current?.amount, t.prior.amount)));
  const cumKey = k === "monthly" ? "sales_fytd" : "sales_mtd";
  const t2 = M.dataOf(doc, cumKey) ? M.salesTriple(doc, cumKey) : null;
  if (t2?.current?.amount != null) { const d = chg(t2.current.amount, t2.prior?.amount); rows.push(withDelta(row(k === "monthly" ? "Financial year to date" : "Month to date", inrWords(t2.current.amount)), d ? `${d} vs last year` : "")); }
  const terrR = M.dataOf(doc, "sales_territory") ? M.rankRows(doc, "sales_territory") : null;
  const tl = terrR ? M.territoryLeaders(terrR.rows) : null, terr = tl?.lead || null;
  const prod = M.dataOf(doc, "sales_products") ? M.topByCurrent(M.rankRows(doc, "sales_products").rows, 1)[0] : null;
  if (terr) rows.push(row("Leading assigned territory", `${terr.label} · ${inrWords(terr.current)}`));
  if (tl?.unassigned) rows.push(row("Not assigned to a territory", `${inrWords(tl.unassigned.value)}${tl.unassigned.share != null ? ` · ${fmtPct(tl.unassigned.share)}` : ""}`, "warn"));
  if (prod) rows.push(row("Leading product", `${prod.label} · ${inrWords(prod.current)}`));
  { const so = M.salesObservation(doc); if (so && !so.complete) rows.push(row("Sales evidence", so.through ? `through ${fmtDate(so.through)} · ${so.observed} of ${so.total} days observed` : `${so.observed} of ${so.total} days observed`, "warn", so.text)); }
  { const ru = M.rawUnmapped(doc); if (ru && ru.unmapped) rows.push(row("Sales not mapped to a product", `${inrWords(ru.value)}${ru.share != null ? ` · ${fmtPct(ru.share)} of raw sales` : ""}`, "warn", `${fmtInt(ru.unmapped)} of ${fmtInt(ru.rows)} raw rows are not in the mapped figures: the item or location is not yet matched`)); }
  // Package counts and distinct purchasing customers are the server's whole-scope figures for the period (never a sum of the rows' customer counts).
  const tc = terrR?.totals?.cur;
  if (tc && (tc.billed != null || tc.actual != null)) rows.push(row("SKU units billed", tc.billed != null ? fmtPkg(tc.billed) : "not available", "", tc.actual != null ? `${fmtPkg(tc.actual)} actual SKU units` : ""));
  if (tc?.customers != null) rows.push(row("Purchasing customers", fmtInt(tc.customers)));
  return { id: "sales", title: "Sales Performance", marker: mk.sales, lead: { label: `Recorded sales value for the ${n}`, value: t?.current?.amount != null ? inrWords(t.current.amount) : "not available" }, rows, note: terrR && !tl?.unassigned ? M.territoryNote(terrR.rows, { short: true }) : "" }; // the unassigned share is already a row: never print it twice
}

// The canonical pipeline position as a table model (shared by the screen, the PDF and the infographic): status, distinct batches and, from the independent
// stage-aware evidence, the batches with no recorded requirement basis. Queue flags are a separate diagnostic and are not a column here.
export function pipelineTable(mx, ev) {
  const gap = ev?.status === "OK" ? new Map(ev.stages.map((x) => [x.state, x.missingEither])) : null;
  const rows = mx.rows.map((r) => ({ label: r.label, cells: gap ? [fmtInt(r.batches), gap.has(r.state) ? fmtInt(gap.get(r.state)) : "—"] : [fmtInt(r.batches)], warn: gap ? [false, (gap.get(r.state) || 0) > 0] : [false] }));
  const tot = { label: "All active batches", total: true, cells: gap ? [fmtInt(mx.total), fmtInt(ev.missingEither)] : [fmtInt(mx.total)], warn: gap ? [false, ev.missingEither > 0] : [false] };
  return { head: gap ? ["Status", "Batches", "Requirement exceptions"] : ["Status", "Batches"], rows: [...rows, tot] };
}
// One concise statement of what the independent evidence says about the active pipeline, or why it says nothing.
export const gateNote = (mx, ev) => (ev?.status === "OK" ? E.evidenceHeadline(ev) : E.evidenceUnavailable(ev));
function productionCard(doc, mk) {
  const k = doc.kind, pw = M.productionView(doc), src = M.sourceDates(doc), mx = pw.matrix;
  if (!pw.activity && !mx) return { id: "production", title: "Production Performance", note: "Production figures are not available for this report." };
  const groups = [];
  if (mx) {
    // The matrix already carries every count and its total; only the unique-batch figure (which a column sum cannot give) is a row of its own.
    const ev = E.independentEvidence(doc);
    groups.push({ title: "Current pipeline position", rows: [], table: pw.known ? pipelineTable(mx, ev) : null, hint: pw.known ? gateNote(mx, ev) : "The pipeline list is incomplete, so the position is not shown as a total." });
  } else groups.push({ title: "Current pipeline position", rows: [row("Batches in the pipeline", "not available")] });
  if (pw.activity) {
    const a = pw.activity, r = [row(`Bulk received during ${noun(k)}`, a.receipts.length ? a.receipts.map((x) => `${fmtQty(x.qty)} ${uom(x.uom)}`).join(" · ") : M.noReceipts(a))];
    if (a.filled != null) r.push(row("Units packed", fmtInt(a.filled))); else if (a.state === "UNAVAILABLE") r.push(row("Units packed", "not available yet"));
    if (a.transferred != null) r.push(row("Units transferred to finished goods", fmtInt(a.transferred))); else if (a.state === "UNAVAILABLE") r.push(row("Units transferred to finished goods", "not available yet"));
    groups.push({ title: `Activity during ${noun(k)}`, rows: r });
  }
  if (k !== "daily") {
    const p = M.planVm(doc), pc = M.planCounts(p), n = (v) => (v === null || v === undefined ? "—" : fmtInt(v));
    if (pc && p.pct != null) groups.push({ title: `Monthly plan${p.month ? ` · ${fmtDate(p.month).replace(/^1 /, "")}` : ""}`, rows: [row("Applied plan batches", n(pc.applied)), row(pc.cutoff ? `Commenced by ${fmtDate(pc.cutoff)}` : "Commenced", n(pc.commenced), "", "commencement log; not completion"), row("With a recorded receipt", `${n(pc.withReceipt)} of ${n(pc.applied)} (${fmtPct(p.pct)})`, "", "a receipt is not completion")] });
  }
  const rows = groups.flatMap((g) => g.rows);
  return { id: "production", title: "Production Performance", marker: mk.production, lead: null, groups, rows, dates: [...(src.pipeline.read ? [`Current pipeline position as read on ${dated(src.pipeline.read)}; it is not a closing position.`] : ["Current pipeline position at the time of reading; it is not a closing position."]), ...(E.independentEvidence(doc).status === "OK" ? [E.evidenceDates(E.independentEvidence(doc))] : [])] };
}

function fgCard(doc, mk) {
  if (!M.sec(doc, "finished_goods")) return null;
  const f = M.dataOf(doc, "finished_goods") ? M.inventoryVm(doc, "finished_goods") : null;
  if (!f) return { id: "fg", title: "Finished Goods", note: "Finished-goods stock is not available for this report." };
  const s = f.scope || {}, cov = M.fgCoverage(doc), cr = M.fgCritical(doc), src = M.sourceDates(doc);
  const act = [];
  if (cov) {
    if (cov.zero != null) act.push(row("SKUs with zero stock", fmtInt(cov.zero), cov.zero ? "warn" : ""));
    if (cov.below1 != null) act.push(row("SKUs under one month of stock cover", fmtInt(cov.below1), cov.below1 ? "warn" : "", "stock above zero"));
    if (cov.negative) act.push(row("SKUs with negative stock", fmtInt(cov.negative), "warn"));
  } else act.push(row("Stock cover", "not available"));
  // A stock-out with demonstrated demand is more actionable than a zero-stock SKU without demand evidence.
  const zd = cr.zeroDemand;
  if (zd && zd.findings != null) act.push(row("Zero-stock positions with recorded demand", fmtInt(zd.findings), zd.findings ? "warn" : "", zd.denominator != null ? `of ${fmtInt(zd.denominator)} assessed SKU-and-godown positions` : "SKU-and-godown positions"));
  const c = cr.critical;
  if (c) act.push(row("Critical stock item", c.name, "warn", criticalLine(c)));
  const pos = [], hc = doc.kind !== "daily" ? M.fgHighCover(doc) : null;
  if (hc) pos.push(row("Stock cover over 6 months", `${fmtInt(hc.skus)} SKUs${hc.skuShare !== null ? ` (${fmtPct(hc.skuShare)})` : ""}`, "", hc.value !== null ? `${inrWords(hc.value)}${hc.valueShare !== null ? ` · ${fmtPct(hc.valueShare)} of stock value` : ""}. High cover is not obsolete stock.` : "High cover is not obsolete stock."));
  if (s.skus_with_stock != null && s.skus != null) pos.push(row("SKUs with stock", `${fmtInt(s.skus_with_stock)} of ${fmtInt(s.skus)}`));
  { const fo = M.fgOrigin(doc); if (fo) pos.push(row("Held traded stock", fo.traded !== null ? inrWords(fo.traded) : "not available", "", `${fo.skus !== null ? `${fmtInt(fo.skus)} traded SKU${fo.skus === 1 ? "" : "s"} · ` : ""}included in the stock value${fo.manufactured !== null ? `; manufactured ${inrWords(fo.manufactured)}` : ""}. No manufacturing cover applies.`)); }
  const dates = src.fg.asOf ? [`Stock as at ${dated(src.fg.asOf)}.`] : src.fg.read ? [`Read on ${dated(src.fg.read)}; the stock source records no as-at date.`] : [];
  return { id: "fg", title: "Finished Goods", marker: mk.fg, actionFirst: true, lead: { label: "Stock value", value: inrWords(s.stock_value?.overall) }, groups: [{ title: "Priority items", rows: act, urgent: true }, { title: "Stock position", rows: pos }], rows: [...act, ...pos], dates };
}
// The supporting line of a critical stock item: status or cover, quantity, demand and godown, from the governed named evidence only.
export function coverStatus(c) {
  // Cover is stated in days below one month: a rounded 0.00 months must never read as a stock-out when units are in stock.
  const days = c.stock > 0 && c.demand > 0 ? (c.stock / c.demand) * 30 : c.stock > 0 && c.cover != null ? c.cover * 30 : null;
  return c.stock === 0 ? "Out of stock"
    : days !== null && days < 1 ? "Less than 1 day of cover"
    : days !== null && days < 30 ? `${fmtInt(Math.round(days))} ${Math.round(days) === 1 ? "day" : "days"} of cover`
    : c.cover != null ? `${fmtQty(c.cover)} months of cover` : c.stock != null ? `${fmtPkg(c.stock)} units in stock` : "Low stock cover";
}
export function criticalLine(c) {
  const where = c.location ? String(c.location).replace(/_/g, " ") : null;
  return [coverStatus(c), c.stock != null && c.stock !== 0 ? `${fmtPkg(c.stock)} available` : null, c.demand != null ? `demand ${fmtPkg(c.demand)} a month` : null, where].filter(Boolean).join(" · ");
}

// Category matrix (RM, PM, IND and, only when it holds rows, Unclassified): rows are the measures the document supports; "—" is "not available", never zero.
export function materialsMatrix(mc) {
  const cols = mc.cols.filter((c) => c.code !== "UNCLASSIFIED" || (c.rows || 0) > 0);
  const n = (v) => (v === null || v === undefined ? "—" : fmtInt(v));
  const line = (label, f, warn) => ({ label, cells: cols.map((c) => f(c)), warn: cols.map((c) => !!warn && warn(c)) });
  const rows = [
    line("Stock value", (c) => (c.value === null ? "—" : inrWords(c.value))),
    line("Items in stock", (c) => n(c.inStock)),
    line("Items out of stock", (c) => n(c.zero), (c) => (c.zero || 0) > 0),
    line("Negative stock", (c) => n(c.negative), (c) => (c.negative || 0) > 0),
    line("Missing quantity", (c) => n(c.missing), (c) => (c.missing || 0) > 0),
  ];
  return { head: ["", ...cols.map((c) => c.short)], rows, cols };
}
export function priorityMaterialLine(p) {
  if (!p) return null;
  const n = (v, w) => `${fmtInt(v)} ${w} batch${v === 1 ? "" : "es"}`;
  // The queue ranking counts batches whose queue allocation flag names the material: a planning flag, not a physical shortage.
  if (p.stock === 0 && p.monthly != null) return `Out of stock · Monthly consumption: ${fmtQty(p.monthly)} ${!p.uom || /^nos$/i.test(p.uom) ? "units" : uom(p.uom)}`;
  return [p.cover != null ? `${fmtQty(p.cover)} months of cover` : null, p.stock != null ? `${fmtQty(p.stock)}${p.uom ? ` ${uom(p.uom)}` : ""} in stock` : null, p.monthly != null ? `uses ${fmtQty(p.monthly)} a month` : null].filter(Boolean).join(" · ") || "Replenishment priority";
}
function materialsCard(doc, mk) {
  if (!M.sec(doc, "materials") && !M.sec(doc, "material_shortages")) return null;
  const m = M.dataOf(doc, "materials") ? M.inventoryVm(doc, "materials") : null, sh = M.deficitInsight(doc), src = M.sourceDates(doc), mc = M.materialsByCategory(doc);
  if (!m && !sh) return { id: "materials", title: "Materials Inventory", note: "Materials stock is not available for this report." };
  const groups = [];
  const act = [];
  const ev0 = E.independentEvidence(doc);
  if (ev0.status === "OK") { const dd = ev0.rm.find((x) => x.code === "DIRECT_GROSS_BOOK_DEFICIT")?.n || 0; act.push(row("Batches with recorded raw-material quantity below requirement", fmtInt(dd), dd ? "warn" : "", "independent evidence, assessed per batch; dated book evidence, not a physical count")); 
    // Both record-exception counts side by side, so neither reads as the whole story: a requirement exception is a batch whose requirement evidence needs review; a stock-record exception is a raw-material book record to correct.
    const rp0 = E.rmPriority(doc);
    act.push(row("Batches with a material requirement exception", fmtInt(ev0.missingEither), ev0.missingEither ? "warn" : "", "requirement evidence to review; listed with corrective actions in the annexure"));
    act.push(row("Batches with a stock-record exception", rp0?.established ? fmtInt(rp0.exceptionBatches) : "not established", rp0?.established && rp0.exceptionBatches ? "warn" : "", "a raw-material book record to correct; not a measured shortage")); }
  else act.push(ev0.status === "STALE" && ev0.readiness ? row("Material evidence", ev0.readiness.short.toLowerCase(), "warn", E.evidenceUnavailable(ev0) || "") : row("Material evidence", "not available", "", E.evidenceUnavailable(ev0) || ""));
  { const pv = E.priorityView(doc, 3);
    if (pv) {
      for (const k of pv.kinds) act.push(row(`${k.name}: batches needing attention`, `${fmtInt(k.actionable)} of ${fmtInt(k.assessed)}`, k.actionable ? "warn" : "", `${fmtInt(k.deficit)} recorded deficit, ${fmtInt(k.competing)} competing for the same stock; recorded in book stock, not a verified physical shortage`));
      if (pv.exc) { act.push(row("Batches with no recorded recipe", fmtInt(pv.exc.recipe), pv.exc.recipe ? "warn" : "", "corrective action: record the recipe")); act.push(row("Batches with no packing-material basis", fmtInt(pv.exc.pack), pv.exc.pack ? "warn" : "", "corrective action: record the packing requirement and route")); }
      if (pv.ind) act.push(row("Indirect materials priority", pv.indHead || "Priority data unavailable", "", pv.ind));
      if (pv.indView) act.push(row("Indirect materials needing supply", `${fmtInt(pv.indView.ranked)} of ${fmtInt(pv.indView.assessed)}`, pv.indView.ranked ? "warn" : "", pv.indView.note || "after stock and open indents"));
      for (const t of pv.invalid) act.push(/^Requirement exception causes/.test(t) ? row("Requirement exception causes", ev0.status === "STALE" && ev0.readiness ? "waiting for assessment" : "not available", "", t) : row("Material priorities", "not shown", "", t));
    } }
  const prio = [];
  { const pv1 = E.priorityView(doc, 1);
    if (mc) for (const c of mc.cols.filter((x) => x.code === "IND" || x.code === "RM" || x.code === "PM")) {
      const top = c.code === "IND" ? pv1?.indView?.items[0] : pv1?.kinds.find((k) => k.kind === c.code)?.items[0];
      if (top) prio.push(row(`${c.short} priority material`, top.name, "warn", c.code === "IND" ? `${top.line}${top.provisional ? "; not a purchase recommendation" : ""}` : `${top.line}; recorded in book stock, not a verified physical shortage`));
      else if (c.code === "IND" && pv1) prio.push(row(`${c.short} priority material`, pv1.indHead || "Priority data unavailable", "", "no requirement basis exists for consumables and fuel, so none is ranked"));
      else prio.push(row(`${c.short} priority material`, c.priority?.name || (c.code === "IND" ? "not available" : "not established"), c.priority ? "warn" : "", c.priority ? priorityMaterialLine(c.priority) : c.code === "IND" ? "needs governed consumption and cover evidence" : "material evidence is assessed per batch, so no per-material ranking is made"));
    } }
  groups.push({ title: "Stock by category", rows: [], table: mc ? materialsMatrix(mc) : null });
  groups.push({ title: "Priority materials", rows: prio, urgent: true });
  groups.push({ title: "Dated book-stock evidence", rows: act });
  const pos = [];
  if (m?.scope?.rows != null) pos.push(row("Material lines recorded", fmtInt(m.scope.rows), "", "one line per stock item, including zero and negative"));
  const dates = [];
  for (const t of E.freshnessNotes(E.sourceFreshness(doc))) dates.push(t);
  if (m) {
    if (src.materials.asOf) dates.push(`Stock as at ${dated(src.materials.asOf)}.`);
    else if (src.materials.per.length) dates.push(`Stock as at ${src.materials.per.map((x) => `${x.label} ${shortDated(x.date)}`).join(" · ")}.`);
    else if (src.materials.read) dates.push(`Read on ${dated(src.materials.read)}; the stock source records no as-at date.`);
  }
  if (sh?.readable && src.shortages.newest) dates.push(src.shortages.oldest && src.shortages.oldest !== src.shortages.newest ? `Book-stock evidence refreshed ${shortDated(src.shortages.oldest)} to ${shortDated(src.shortages.newest)}.` : `Book-stock evidence refreshed ${shortDated(src.shortages.newest)}.`);
  return { id: "materials", title: "Materials Inventory", marker: mk.materials, actionFirst: true, lead: m ? { label: "Stock value at known rates", value: inrWords(m.scope?.known_value) } : null, groups: [...groups, { title: "Stock position", rows: pos }], rows: [...act, ...prio, ...pos], dates };
}

function financeCard(doc, mk) {
  if (!M.sec(doc, "finance")) return null;
  const f = M.dataOf(doc, "finance") ? M.financeVm(doc) : null;
  if (!f?.groups?.length) return { id: "finance", title: "Finance", note: "Outstanding balances are not available for this report." };
  const rows = f.groups.slice(0, 2).map((g) => row(/receiv|debtor/i.test(g.label) ? "Receivable from debtors" : /payab|creditor/i.test(g.label) ? "Payable to creditors" : g.label, inrWords(g.total)));
  if (doc.kind !== "daily") for (const a of M.finAged90(f)) if (a.over !== null) rows.push({ ...row(`${/receiv|debtor/i.test(a.label) ? "Receivable" : /payab|creditor/i.test(a.label) ? "Payable" : a.label} over 90 days`, inrWords(a.over)), ...(a.share !== null ? { delta: `${fmtPct(a.share)} of the balance` } : {}) });
  const soon = M.placeholders(doc), fd = M.sourceDates(doc).finance;
  return { id: "finance", title: "Finance", marker: mk.finance, rows, note: soon.length ? "Collections, payments and realised profitability: coming soon." : "", dates: fd ? [`As at ${dated(fd)}.`] : [] };
}

export function briefingCards(doc) {
  const mk = { ...M.managementMarkers(doc), ...E.evidenceMarkers(doc) };
  return [salesCard(doc, mk), productionCard(doc, mk), fgCard(doc, mk), materialsCard(doc, mk), financeCard(doc, mk)].filter(Boolean);
}

// A restrained marker: a small drawn shape (no font glyph, so it survives the image export) and a short plain phrase.
const markerHtml = (m, cls, short = false) => (m ? `<span class="${cls} mk-${m.tone}" title="${esc(m.text)}"><i class="mk-i" aria-hidden="true"></i><span>${esc(short && m.short ? m.short : m.text)}</span></span>` : "");
const rowHtml = (r, cls) => `<div class="${[r.tone ? `${cls}-${r.tone}` : "", String(r.value ?? "").length > 22 ? `${cls}-long` : ""].filter(Boolean).join(" ")}"><dt>${esc(r.label)}</dt><dd>${esc(r.value)}${r.sub || r.delta ? `<small>${esc([r.delta, r.sub].filter(Boolean).join(" · "))}</small>` : ""}</dd></div>`;
const tableHtml = (t, p) => (t ? `<table class="${p}-mx"><thead><tr>${t.head.map((h, i) => `<th${i ? ' class="n"' : ""}>${esc(h)}</th>`).join("")}</tr></thead><tbody>${t.rows.map((r) => `<tr${r.total ? ' class="t"' : ""}><th>${esc(r.label)}</th>${r.cells.map((c, i) => `<td class="n${r.warn?.[i] ? " w" : ""}">${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>` : "");
const groupsHtml = (c, p, drop = () => false) => (c.groups || []).filter((g) => g.table || g.rows.some((r) => !drop(r))).map((g) => `<section class="${p}-grp${g.urgent ? ` ${p}-grp-act` : ""}"><h3>${esc(g.title)}</h3>${tableHtml(g.table, p)}${g.rows.some((r) => !drop(r)) ? `<dl class="${p}-rows">${g.rows.filter((r) => !drop(r)).map((r) => rowHtml(r, p)).join("")}</dl>` : ""}${g.hint ? `<p class="${p}-hint">${esc(g.hint)}</p>` : ""}</section>`).join("");
// The production card keeps its basis and reading dates one tap away, so the figures stay together.
const aboutHtml = (inner) => (inner ? `<details class="ps-about"><summary>Basis and reading dates</summary>${inner}</details>` : "");
const datesHtml = (c, cls) => (c.dates?.length ? `<p class="${cls}">${c.dates.map(esc).join(" ")}</p>` : "");

// Infographic models for the two redesigned cards (no tables): the active pipeline as a segmented bar with stage lines, and RM / PM / IND category bands.
const STAGE_TONE = M.PIPELINE_STYLE;
export function pipelineInfo(mx, ev) {
  const ok = ev?.status === "OK", gap = ok ? new Map(ev.stages.map((x) => [x.state, x.missingEither])) : null;
  const q = null;
  return {
    total: fmtInt(mx.total), gap: ok ? { t: fmtInt(ev.missingEither), warn: ev.missingEither > 0 } : { t: "—", unk: true },
    stages: mx.rows.map((r) => ({ state: r.state, tone: STAGE_TONE[r.state] || "stNot", label: r.label, n: r.batches, count: fmtInt(r.batches), gap: gap && gap.has(r.state) ? { t: fmtInt(gap.get(r.state)), warn: gap.get(r.state) > 0 } : { t: "—", unk: true } })),
    date: mx.read ? fmtDate(mx.read) : "", headline: gateNote(mx, ev), q,
  };
}
export function categoryBands(mc) {
  return mc.cols.filter((c) => c.code !== "UNCLASSIFIED" || (c.rows || 0) > 0).map((c) => {
    const stats = [];
    if (c.inStock !== null) stats.push({ t: `${fmtInt(c.inStock)} in stock` });
    if (c.zero !== null) stats.push({ t: `${fmtInt(c.zero)} out of stock`, warn: c.zero > 0 });
    if (c.negative) stats.push({ t: `${fmtInt(c.negative)} negative stock`, warn: true });
    if (c.missing) stats.push({ t: `${fmtInt(c.missing)} without quantity`, warn: true });
    if (!stats.length) stats.push({ t: c.rows !== null ? `${fmtInt(c.rows)} items` : "Stock counts not available" });
    const p = c.priority, none = c.code === "IND" ? "Evidence not available" : "";
    return { code: c.code, tag: c.short, label: c.label, value: c.value === null ? "—" : inrWords(c.value), stats, name: p ? p.name : null, metric: p ? priorityMaterialLine(p) : none, warn: !!p && p.source !== "inventory" ? true : !!p };
  });
}

// ---- The infographic: a concise executive selection drawn from the same canonical model (the screen and the PDF keep every supporting figure) --------------
// No card-level pills: a warning colour is applied to the single metric that needs attention. Blocks: cells (aligned figures), rows, matrix (aligned columns),
// prio (priority items) and cap (a small caption).
const cell = (l, v, tone = "", d = "") => ({ l, v, tone, ...(d ? { d } : {}) });
export function infographicCards(doc) {
  const k = doc.kind, n = { daily: "day", weekly: "week", monthly: "month" }[k], out = [], all = briefingCards(doc), card = (id) => all.find((c) => c.id === id);
  // Sales (accepted layout)
  const sc = card("sales");
  if (sc) {
    const g = (l) => sc.rows.find((r) => r.label === l);
    const prev = g({ daily: "Previous day", weekly: "Previous week", monthly: "Previous month" }[k]), yr = g({ daily: "Same day last year", weekly: "Same week last year", monthly: "Same month last year" }[k]), cum = g(k === "monthly" ? "Financial year to date" : "Month to date");
    const blocks = [], c1 = [prev && cell({ daily: "Previous day", weekly: "Previous week", monthly: "Previous month" }[k], prev.value, "", prev.delta), yr && cell({ daily: "Same day last year", weekly: "Same week last year", monthly: "Same month last year" }[k], yr.value, "", yr.delta), cum && cell(k === "monthly" ? "Year to date" : "Month to date", cum.value, "", cum.delta)].filter(Boolean);
    if (c1.length) blocks.push({ type: "cells", items: c1 });
    const rows = ["Sales evidence", "Leading assigned territory", "Not assigned to a territory", "Leading product", "Sales not mapped to a product"].map(g).filter(Boolean);
    if (rows.length) blocks.push({ type: "rows", rows });
    const pk = g("SKU units billed"), cu = g("Purchasing customers"), c2 = [pk && cell("SKU units billed", pk.value), pk?.sub && cell("Actual SKU units", String(pk.sub).replace(/ actual SKU units$/, "")), cu && cell("Purchasing customers", cu.value)].filter(Boolean);
    if (c2.length) blocks.push({ type: "cells", items: c2 });
    out.push({ id: "sales", title: sc.title, lead: sc.lead, blocks, note: sc.note, dates: [] });
  }
  // Production: the canonical pipeline matrix, then the period activity
  const pw = M.productionView(doc);
  if (pw.known || pw.activity) {
    const blocks = [];
    const ev = E.independentEvidence(doc);
    if (pw.known) blocks.push({ type: "pipeline", ...pipelineInfo(pw.matrix, ev) });
    if (ev.status === "OK") blocks.push({ type: "cap", text: E.evidenceDates(ev) });
    if (pw.activity) {
      const a = pw.activity, c2 = [];
      blocks.push({ type: "cap", text: `During ${noun(k)}` });
      blocks.push({ type: "rows", rows: [row("Bulk received", a.receipts.length ? a.receipts.map((x) => `${fmtQty(x.qty)} ${uom(x.uom)}`).join(" · ") : M.noReceipts(a))] });
      if (a.filled != null) c2.push(cell("Units packed", fmtInt(a.filled)));
      if (a.transferred != null) c2.push(cell("Units transferred to finished goods", fmtInt(a.transferred)));
      if (c2.length) blocks.push({ type: "cells", items: c2 });
    }
    out.push({ id: "production", title: "Production Performance", blocks, dates: [] });
  }
  // Finished goods: essential indicators and the critical stock item
  const fc = card("fg");
  if (fc?.groups) {
    const cov = M.fgCoverage(doc), cr = M.fgCritical(doc), blocks = [], items = [];
    if (cov) { if (cov.zero != null) items.push(cell("Zero stock", fmtInt(cov.zero), cov.zero ? "warn" : "")); if (cov.below1 != null) items.push(cell("Stock cover under 1 month", fmtInt(cov.below1), cov.below1 ? "warn" : "")); if (cov.negative) items.push(cell("Negative", fmtInt(cov.negative), "warn")); }
    if (cr.zeroDemand?.findings != null) items.push(cell("Stock-outs with demand", fmtInt(cr.zeroDemand.findings), cr.zeroDemand.findings ? "warn" : ""));
    const hc = k !== "daily" ? M.fgHighCover(doc) : null;
    if (items.length) blocks.push({ type: "cells", items });
    if (cr.critical) blocks.push({ type: "prio", items: [{ label: "Critical stock item", name: cr.critical.name, line: criticalLine(cr.critical) }] });
    if (hc) blocks.push({ type: "rows", rows: [row("Stock cover over 6 months", `${fmtInt(hc.skus)} SKUs${hc.valueShare !== null ? ` · ${fmtPct(hc.valueShare)} of stock value` : ""}`)] });
    { const ht = fc.groups[1]?.rows?.find((r) => r.label === "Held traded stock"); if (ht) blocks.push({ type: "rows", rows: [ht] }); }
    const pos = fc.groups[1]?.rows?.find((r) => r.label === "SKUs with stock");
    out.push({ id: "fg", title: fc.title, lead: fc.lead && { label: "Stock value", value: fc.lead.value }, extra: pos ? { label: "SKUs with stock", value: pos.value } : null, blocks, dates: fc.dates });
  } else if (fc) out.push({ id: "fg", title: fc.title, note: fc.note, blocks: [], dates: [] });
  // Materials: RM / PM / IND matrix and one priority material per category
  const mcard = card("materials"), mc = M.materialsByCategory(doc);
  if (mcard?.groups) {
    const blocks = [];
    if (mc) blocks.push({ type: "cats", items: categoryBands(mc) });
    { const mm = matrixModel(E.priorityView(doc, 3));
      if (mm) blocks.push({ type: "mtx", items: mm.kinds.filter((x) => x.rows.length).map((x) => ({ tag: x.tag, name: x.name, complete: x.complete, ranked: x.ranked, rows: x.rows.slice(0, 3).map((r) => ({ rank: r.rank, name: r.name, line: r.compact, prov: r.provisional })) })) });
      const evq = E.independentEvidence(doc); if (evq.status === "STALE") blocks.push({ type: "cap", text: readinessNote(evq.readiness) });
    }
    { const pr = ["Raw materials: batches needing attention", "Packing materials: batches needing attention", "Batches with no recorded recipe", "Batches with no packing-material basis", ...(matrixModel(E.priorityView(doc, 3))?.kinds.some((x) => x.kind === "IND") ? [] : ["Indirect materials priority"])].map((l) => mcard.rows.find((r) => r.label === l)).filter(Boolean);
      if (pr.length) { blocks.push({ type: "rows", rows: pr }); if (pr.some((r) => /needing attention/.test(r.label))) blocks.push({ type: "cap", text: "Recorded in book stock; not a verified physical shortage." }); } }
    const sd = M.sourceDates(doc).materials, dates = sd.asOf ? [`Stock as at ${dated(sd.asOf)}.`] : sd.per.length ? [`Stock as at ${sd.per.map((x) => `${x.label} ${shortDated(x.date)}`).join(" · ")}.`] : sd.read ? [`Read on ${dated(sd.read)}.`] : [];
    out.push({ id: "materials", title: mcard.title, lead: mcard.lead, blocks, dates: [...dates, ...E.freshnessNotes(E.sourceFreshness(doc))] });
  } else if (mcard) out.push({ id: "materials", title: mcard.title, note: mcard.note, blocks: [], dates: [] });
  // Finance
  const nc = card("finance");
  if (nc) out.push({ id: "finance", title: nc.title, blocks: nc.rows?.length ? [{ type: "cells", items: nc.rows.slice(0, 2).map((r) => cell(r.label, r.value)) }, ...(nc.rows.length > 2 ? [{ type: "cells", items: nc.rows.slice(2).map((r) => cell(r.label, r.value, "", r.delta)) }] : [])] : [], note: nc.note, dates: nc.dates });
  return out;
}
const blockHtml = (b) => {
  if (b.type === "cells") return `<ul class="pb-cells">${b.items.map((c) => `<li${c.tone ? ` class="pb-cell-${c.tone}"` : ""}><span>${esc(c.l)}</span><b>${esc(c.v)}</b>${c.d ? `<small>${esc(c.d)}</small>` : ""}</li>`).join("")}</ul>`;
  if (b.type === "rows") return `<dl class="pb-rows">${b.rows.map((r) => rowHtml({ ...r, sub: "" }, "pb")).join("")}</dl>`;
  if (b.type === "matrix") return tableHtml(b, "pb");
  if (b.type === "pipeline") {
    const tot = b.stages.reduce((a, x) => a + x.n, 0) || 1, w = (n) => Math.max(1.2, (n / tot) * 100).toFixed(2);
    const chip = (lab, v) => `<span class="pb-ind${v.warn ? " pb-w" : ""}${v.unk ? " pb-u" : ""}${v.part ? " pb-p" : ""}"><small>${lab}</small>${esc(v.t)}</span>`;
    return `<div class="pb-pipe"><div class="pb-pipe-h"><p><span>Active batches${b.date ? ` at ${esc(b.date)}` : ""}</span><b>${esc(b.total)}</b></p><p class="pb-pipe-agg">${chip("Requirement exceptions", b.gap)}</p></div>`
      + `<div class="pb-seg" role="img" aria-label="Active batches by stage">${b.stages.map((x) => `<i class="pb-t-${x.tone}" style="width:${w(x.n)}%"></i>`).join("")}</div>`
      + `<ul class="pb-stages">${b.stages.map((x) => `<li><i class="pb-t-${x.tone}"></i><span class="pb-sn">${esc(x.label)}</span><b>${esc(x.count)}</b>${chip("Exceptions", x.gap)}</li>`).join("")}</ul><p class="pb-cov">${esc(b.headline)}</p></div>`;
  }
  if (b.type === "cats") return `<div class="pb-cats">${b.items.map((x) => `<div class="pb-cat pb-cat-${x.code.toLowerCase()}"><p class="pb-cat-h"><i>${esc(x.tag)}</i><span>${esc(x.label)}</span><b>${esc(x.value)}</b></p><p class="pb-cat-s">${x.stats.map((t) => `<span${t.warn ? ' class="pb-w"' : ""}>${esc(t.t)}</span>`).join("")}</p><p class="pb-cat-p">${x.name ? `<b>${esc(x.name)}</b>` : ""}<span${x.warn ? ' class="pb-w"' : ""}>${esc(x.metric)}</span></p></div>`).join("")}</div>`;
  if (b.type === "prio") return `<div class="pb-prios">${b.items.map((x) => `<div class="pb-prio">${x.tag ? `<i>${esc(x.tag)}</i>` : ""}<span>${esc(x.label)}</span>${x.name ? `<b>${esc(x.name)}</b>` : ""}<em>${esc(x.line)}</em></div>`).join("")}</div>`;
  if (b.type === "mtx") return `<div class="pb-mtx">${b.items.map((x) => `<div class="pb-mtx-k"><p class="pb-mtx-h"><i>${esc(x.tag)}</i><span>${esc(x.name)}</span></p><ol>${x.rows.map((r) => `<li><b>${esc(r.rank)}. ${esc(r.name)}</b><small>${esc(r.line)}</small></li>`).join("")}</ol>${x.complete ? "" : `<p class="pb-mtx-m">Top ${x.rows.length} of ${esc(x.ranked)}</p>`}</div>`).join("")}</div>`;
  if (b.type === "cap") return `<p class="pb-cap">${esc(b.text)}</p>`;
  return "";
};
export const cardHtml = (c) => {
  const lead = c.lead ? `<p class="pb-lead"><span>${esc(c.lead.label)}</span><b>${esc(c.lead.value)}</b></p>` : "";
  const extra = c.extra ? `<p class="pb-lead pb-lead2"><span>${esc(c.extra.label)}</span><b>${esc(c.extra.value)}</b></p>` : "";
  const blocks = (c.blocks || []).map(blockHtml).join("");
  const head = `<header class="pb-ch"><h2><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[c.id]}</svg>${esc(c.title)}</h2>${c.lead && ["materials", "fg"].includes(c.id) ? `<p class="pb-lead pb-lead-h"><span>${esc(c.lead.label)}</span><b>${esc(c.lead.value)}</b></p>` : ""}</header>`;
  const lead2 = ["materials", "fg"].includes(c.id) ? "" : lead;
  return `<section class="pb-card pb-${c.id}">${head}${lead2}${blocks}${extra}${c.note ? `<p class="pb-note">${esc(c.note)}</p>` : ""}${datesHtml(c, "pb-asof")}</section>`;
};

// ---- The on-screen report (issue #641): a headline band, four area cards and the Materials card, all drawn from the one management view. --------------------
const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const detailBtn = (id, label = "Details") => `<button type="button" class="ps-more" data-act="detail" data-d="${id}">${esc(label)}${svg(`<path d="M9 6l6 6-6 6"/>`)}</button>`;
const mgPair = (label, value, warn = false) => (value === null || value === undefined || value === "" ? "" : `<div${warn ? ' class="mg-warn"' : ""}><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`);
const mgList = (inner) => (inner ? `<dl class="mg-rows">${inner}</dl>` : "");
const mgCard = (id, title, asOf, more, body) => `<section class="ps-card ps-c-${id}"><header class="ps-ch"><h2>${svg(ICON[id])}${esc(title)}</h2>${asOf ? `<span class="mg-asof">${esc(asOf)}</span>` : ""}${more}</header><div class="ps-cb">${body}</div></section>`;
const mgNote = (t) => (t ? `<p class="ps-note">${esc(t)}</p>` : "");
const pct = (x) => `${(Math.max(0, Math.min(1, x)) * 100).toFixed(2)}%`;

function mgSales(s, more) {
  if (!s.available) return mgCard("sales", "Sales", "", more, mgNote(s.note));
  const bars = `<ul class="mg-bars">${s.bars.map((b, i) => `<li><span>${esc(b.label)}</span><i><u${i ? ' class="mg-past"' : ""} style="width:${pct(b.share)}"></u></i><b>${esc(b.value)}</b></li>`).join("")}</ul>`;
  return mgCard("sales", "Sales", "", more, bars + mgList(
    mgPair(s.toDate?.label, s.toDate ? `${s.toDate.value}${s.toDate.change ? `, ${s.toDate.change.text}` : ""}` : "")
    + mgPair(s.territory?.label, s.territory?.value)
    + mgPair("No territory assigned", s.unassigned ? `${s.unassigned.value}${s.unassigned.share ? `, ${s.unassigned.share}` : ""}` : "", true)
    + mgPair("Leading product", s.product ? `${s.product.label}, ${s.product.value}` : "")) + mgNote(s.evidence));
}
function mgProduction(p, more) {
  if (!p.available) return mgCard("production", "Production", "", more, mgNote("Production figures are not available for this report."));
  const a = p.active, tot = a?.stages.reduce((x, y) => x + y.n, 0) || 1;
  const stages = a ? `<p class="mg-line">${esc(fmtInt(a.total))} active batches${a.read ? ` at ${esc(a.read)}` : ""}</p><div class="mg-seg" role="img" aria-label="Active batches by stage">${a.stages.map((x) => `<i class="pb-t-${M.PIPELINE_STYLE[x.state] || "stNot"}" style="width:${pct(x.n / tot)}"></i>`).join("")}</div>`
    + `<ul class="mg-legend">${a.stages.map((x) => `<li><i class="pb-t-${M.PIPELINE_STYLE[x.state] || "stNot"}"></i>${esc(fmtInt(x.n))} ${esc(x.label.toLowerCase())}</li>`).join("")}</ul>` : mgNote("The active pipeline is not available.");
  return mgCard("production", "Production", "", more, stages + mgList(mgPair("Packed", p.packed) + mgPair("To finished goods", p.transferred)));
}
function mgFg(g, more) {
  if (!g.available) return mgCard("fg", "Finished goods", "", more, mgNote(g.note));
  const n = (v) => (v === null ? "not available" : `${fmtInt(v)} SKUs`);
  return mgCard("fg", "Finished goods", g.asOf, more, `<p class="mg-big">${esc(g.value)}</p>` + mgList(
    mgPair("Out of stock", g.zero !== null && g.skus !== null ? `${fmtInt(g.zero)} of ${fmtInt(g.skus)} SKUs` : n(g.zero), g.zero > 0)
    + mgPair("Under 1 month", n(g.below1), g.below1 > 0)
    + mgPair("Negative stock", g.negative ? n(g.negative) : "", true)
    + mgPair("Over 6 months", g.high ? `${fmtInt(g.high.skus)} SKUs${g.high.value ? `, ${g.high.value}` : ""}` : "")
    + mgPair("Critical item", g.critical)));
}
function mgFinance(f, more) {
  if (!f.available) return mgCard("finance", "Finance", "", more, mgNote(f.note));
  const body = f.groups.map((g) => `<div class="mg-fin"><p><span>${esc(g.kind)}</span><b>${esc(g.total)}</b></p>${g.overShare !== null ? `<div class="mg-seg mg-age" role="img" aria-label="${esc(`${g.share} older than 90 days`)}"><i style="width:${pct(1 - g.overShare)}"></i><i class="mg-old" style="width:${pct(g.overShare)}"></i></div>` : ""}<small>${esc(g.over !== null ? `${g.over}${g.share ? ` (${g.share})` : ""} older than 90 days` : "Age of the balance is not available")}</small></div>`).join("");
  return mgCard("finance", "Finance", f.asOf, more, body);
}
const mgTable = (caption, head, rows) => `<table class="mg-tbl"><thead><tr><th>${esc(caption)}</th>${head.map((h) => `<th class="n">${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table>`;
function mgMaterials(m, more, extra) {
  const head = (inner) => `<section class="ps-card ps-c-materials mg-mat"><header class="ps-ch"><h2>${svg(ICON.materials)}Materials</h2>${m.dateLabel ? `<span class="mg-asof">${esc(m.dateLabel)}</span>` : ""}${more}</header><div class="ps-cb">${inner}${extra}</div></section>`;
  const value = m.stockValue ? `<div class="mg-block"><h3>Materials stock value: ${esc(m.stockValue.total)}</h3>${m.stockValue.classes.length ? `<p class="mg-fine">${esc(m.stockValue.classes.map((c) => `${c.label} ${c.value}`).join(" · "))}</p>` : ""}</div>` : `<div class="mg-block"><h3>Materials stock value: not available</h3></div>`;
  if (m.state === "D") return head(`${m.interimText ? `<p class="mg-interim">${esc(m.interimText)}</p>` : ""}<h3 class="mg-q">${esc(m.headline)}</h3><p class="mg-fine">${esc([m.lastAssessed, m.why].filter(Boolean).join(" "))}</p>${m.stale.map((t) => `<p class="mg-fine">${esc(t)}</p>`).join("")}${value}`);
  const interim = (m.notices.map((t) => `<p class="mg-fine">${esc(t)}</p>`).join("")) + (m.interimText ? `<p class="mg-interim" role="note">${esc(m.interimText)}</p>` : "") + m.stale.map((t) => `<p class="mg-fine mg-stale">${esc(t)}</p>`).join("");
  const notAssessed = m.notAssessedCount ? `${fmtInt(m.notAssessedCount)} more not assessed: no usable stock record` : "";
  if (m.access !== "FULL") {
    const top = m.rows.slice(0, 6);
    return head(`<div class="mg-wide">${interim}<h3 class="mg-q">${esc(m.headline)}${m.short.total ? `: ${esc(fmtInt(m.short.rm))} raw, ${esc(fmtInt(m.short.pm))} packing` : ""}</h3>`
      + (top.length ? mgTable("Most batches short", ["Batches"], top.map((r) => `<tr><th>${esc(r.name)}<span class="mg-sub">${esc(fmtInt(r.batches))} batches</span></th><td class="n">${esc(fmtInt(r.batches))}</td></tr>`)) : "")
      + `<p class="mg-links">${m.short.total ? detailBtn("materials", `All ${fmtInt(m.short.total)} short`) : ""}${notAssessed ? `<span>${esc(notAssessed)}</span>` : ""}</p>${mgNote(m.note)}${value}</div>`);
  }
  const total = m.short.total || 0, cls = { FULL: "mg-full", PART: "mg-part", NONE: "mg-none", NOT_ASSESSED: "mg-na" };
  const bar = total ? `<div class="mg-seg mg-cov" role="img" aria-label="${esc(m.coverage.map((c) => `${c.n} ${c.label}`).join(", "))}">${m.coverage.filter((c) => c.n > 0).map((c) => `<i class="${cls[c.code]}" style="width:${pct(c.n / total)}"></i>`).join("")}</div><ul class="mg-legend">${m.coverage.map((c) => `<li><i class="${cls[c.code]}"></i>${esc(fmtInt(c.n))} ${esc(c.label)}</li>`).join("")}</ul>` : "";
  const top = m.notFull.slice(0, 6);
  const table = top.length ? mgTable("Not fully covered by approved indents", ["Batches", "Short by", "Outstanding indents", "Not covered"], top.map((r) => `<tr><th>${esc(r.name)}<span class="mg-sub">${esc(fmtInt(r.batches))} batches · ${esc(r.uncovered)} not covered</span></th><td class="n">${esc(fmtInt(r.batches))}</td><td class="n">${esc(r.short)}</td><td class="n">${esc(r.indent)}</td><td class="n"><b>${esc(r.uncovered)}</b></td></tr>`)) : mgNote(m.allCovered);
  const left = `<div class="mg-left">${interim}<h3 class="mg-q">${esc(m.headline)}</h3>${total ? `<p class="mg-fine">Do approved indents cover the shortage? Approval does not confirm ordering or receipt.</p>` : ""}${bar}${table}<p class="mg-links">${m.notFull.length ? detailBtn("materials", `All ${fmtInt(m.notFull.length)} not fully covered`) : ""}${total ? detailBtn("materials", `All ${fmtInt(total)} short`) : ""}${notAssessed ? `<span>${esc(notAssessed)}</span>` : ""}</p></div>`;
  const v = m.indentValue, fu = m.further;
  const right = `<div class="mg-right">${v ? `<div class="mg-block"><h3>Outstanding indent value</h3><p class="mg-big">${esc(v.known)}</p><p class="mg-fine">Approved, not recorded as received.${v.olderValue ? ` ${esc(v.older)} was approved over 180 days ago.` : ""}${v.withoutValue ? ` ${esc(fmtInt(v.withoutValue))} of ${esc(fmtInt(v.lines))} lines have no value yet.` : ""}</p></div>` : ""}`
    + (fu ? (fu.available ? `<div class="mg-block"><h3>Further indents needed for ${esc(fu.month)}</h3><p class="mg-fine">Whole month’s plan, separate from the queue above.${fu.provisional ? " Includes provisional requirements." : ""}</p>${mgList(mgPair("Packing materials", `${fmtInt(fu.pm)} items`) + mgPair("Raw materials", `${fmtInt(fu.rm)} items`) + mgPair(fu.leading ? `Most batches: ${fu.leading.name}` : "", fu.leading?.qty))}</div>` : `<div class="mg-block"><h3>Further indents</h3><p class="mg-fine">${esc(fu.note)}</p></div>`) : "") + value + `</div>`;
  return head(`<div class="mg-grid">${left}${right}</div>`);
}
export function dashboardHtml(doc, details = {}, extra = "", matExtra = "") {
  const v = managementView(doc), more = (id) => (details[id] ? detailBtn(id) : "");
  const band = `<section class="mg-band" aria-label="What needs attention">${v.headlines.map((h) => `<div class="mg-h mg-h-${h.id}"><span>${esc(h.label)}</span><b>${esc(h.value)}</b><small>${esc(h.sub)}</small></div>`).join("")}</section>`;
  const scopes = `<ul class="ps-scopes" aria-label="Dates of the figures">${E.reportScopes(doc).map(([l, x]) => `<li><span>${esc(l)}</span><b>${esc(x)}</b></li>`).join("")}</ul>`;
  return `${band}${scopes}<div class="ps-cards mg-cards">${mgSales(v.sales, more("sales"))}${mgProduction(v.production, more("production"))}${mgFg(v.fg, more("fg"))}${mgFinance(v.finance, more("finance"))}${mgMaterials(v.materials, more("materials"), matExtra)}${extra}</div>`;
}

// The shared image (issue #641): the same management view as the screen, cut to what a phone reader needs. No stock tables by class, indent schedules or indent value.
const igBox = (id, title, asOf, body) => `<section class="ig-box ig-${id}"><header><h2>${esc(title)}</h2>${asOf ? `<span>${esc(asOf)}</span>` : ""}</header>${body}</section>`;
const igRow = (label, value, warn = false) => (value === null || value === undefined || value === "" ? "" : `<p class="ig-r${warn ? " ig-warn" : ""}"><span>${esc(label)}</span><b>${esc(value)}</b></p>`);
const igText = (t) => (t ? `<p class="ig-t">${esc(t)}</p>` : "");
const igChange = (c, against) => (c ? `<p class="ig-t"><b class="${c.p < 0 ? "ig-down" : "ig-up"}">${c.p < 0 ? "▼" : "▲"} ${esc(fmtPct(Math.abs(c.p)))}</b> on ${esc(against)}</p>` : "");
function igSales(doc, s) {
  if (!s.available) return igBox("sales", "Sales", "", igText(s.note));
  const prev = { daily: "the previous day", weekly: "the previous week", monthly: "the previous month" }[doc.kind];
  return igBox("sales", "Sales", "", `<div class="ig-split"><div><p class="ig-big">${esc(s.value)}</p>${igChange(s.previous, prev)}${igChange(s.lastYear, "last year")}</div>`
    + `<ul class="mg-bars">${s.bars.map((b, i) => `<li><span>${esc(b.label)}</span><i><u${i ? ' class="mg-past"' : ""} style="width:${pct(b.share)}"></u></i><b>${esc(b.value)}</b></li>`).join("")}</ul></div>`
    + igRow(s.toDate?.label, s.toDate ? `${s.toDate.value}${s.toDate.change ? `, ${s.toDate.change.text}` : ""}` : "")
    + igRow("Not assigned to a territory", s.unassigned ? `${s.unassigned.value}${s.unassigned.share ? `, ${s.unassigned.share}` : ""}` : "", true)
    + (doc.kind === "daily" && s.customers !== null ? igRow("Purchasing customers", fmtInt(s.customers)) : "") + igText(s.evidence));
}
function igProduction(doc, p) {
  if (!p.available) return igBox("production", "Production", "", igText("Production figures are not available for this report."));
  const a = p.active, tot = a?.stages.reduce((x, y) => x + y.n, 0) || 1;
  const n = (state) => a?.stages.find((x) => x.state === state)?.n || 0, later = a ? a.total - n("NOT_INITIATED") - n("WIP") : 0;
  const figures = [p.plan ? `<div><p class="ig-big">${esc(fmtInt(p.plan.commenced))} of ${esc(fmtInt(p.plan.applied))}</p><p class="ig-t">planned batches commenced${p.plan.cutoff ? ` by ${esc(p.plan.cutoff)}` : ""}</p></div>` : "",
    p.transferred !== "not available" ? `<div><p class="ig-big">${esc(p.transferred.replace(/ packs$/, ""))}</p><p class="ig-t">packs to finished goods</p></div>` : `<div><p class="ig-t"><b>Packs to finished goods: not available.</b> This is not a confirmed zero.</p></div>`].join("");
  return igBox("production", "Production", a?.read ? `batches ${a.read}` : "", `<div class="ig-split">${figures}</div>` + (a ? `<div class="mg-seg">${a.stages.map((x) => `<i class="pb-t-${M.PIPELINE_STYLE[x.state] || "stNot"}" style="width:${pct(x.n / tot)}"></i>`).join("")}</div>`
    + `<p class="ig-stages"><span><b>${esc(fmtInt(a.total))}</b> active now:</span><span>${esc(fmtInt(n("NOT_INITIATED")))} not started</span><span>${esc(fmtInt(n("WIP")))} in process</span><span>${esc(fmtInt(later))} bulk or packed</span></p>` : igText("The active pipeline is not available.")));
}
function igMaterials(doc, m) {
  const value = igRow("Materials stock value", m.stockValue ? m.stockValue.total : "not available");
  if (m.state === "D") return igBox("materials", "Materials", m.dateLabel, `${m.interimText ? `<p class="mg-interim">${esc(m.interimText)}</p>` : ""}<p class="ig-h">${esc(m.headline)}</p>${igText([m.lastAssessed, m.why].filter(Boolean).join(" "))}${value}${m.stale.map(igText).join("")}`);
  const total = m.short.total, full = m.access === "FULL", cls = { FULL: "mg-full", PART: "mg-part", NONE: "mg-none", NOT_ASSESSED: "mg-na" }, short = { FULL: "fully", PART: "partly", NONE: "no approved indent", NOT_ASSESSED: "not assessed" };
  const head = `${m.interimText ? `<p class="mg-interim">${esc(m.interimText)}</p>` : ""}<div class="ig-count"><b>${esc(fmtInt(total))}</b><p>${total === 1 ? "material" : "materials"} short for the batch queue${full ? "." : `: ${esc(fmtInt(m.short.rm))} raw, ${esc(fmtInt(m.short.pm))} packing`}${full && total ? "<br>Are they covered by approved indents?" : ""}</p></div>`;
  const bar = full && total ? `<div class="mg-seg mg-cov">${m.coverage.filter((c) => c.n > 0).map((c) => `<i class="${cls[c.code]}" style="width:${pct(c.n / total)}"></i>`).join("")}</div><ul class="mg-legend ig-legend">${m.coverage.map((c) => `<li><i class="${cls[c.code]}"></i>${esc(fmtInt(c.n))} ${short[c.code]}</li>`).join("")}</ul>` : "";
  const list = (full ? m.notFull : m.rows).slice(0, doc.kind === "daily" ? 3 : 5);
  const table = list.length ? `<table class="mg-tbl ig-tbl"><thead><tr><th>${full ? "Not fully covered by indents" : "Most batches short"}</th><th class="n">Batches</th>${full ? '<th class="n">Not covered</th>' : ""}</tr></thead><tbody>${list.map((r) => `<tr><th>${esc(r.name)}</th><td class="n">${esc(fmtInt(r.batches))}</td>${full ? `<td class="n">${esc(r.uncovered)}</td>` : ""}</tr>`).join("")}</tbody></table>` : igText(m.allCovered);
  return igBox("materials", "Materials", m.dateLabel, head + bar + table + (m.notAssessedCount ? igRow("Not assessed: no usable stock record", `${fmtInt(m.notAssessedCount)} ${m.notAssessedCount === 1 ? "material" : "materials"}`) : "") + value + m.stale.map(igText).join(""));
}
function igFg(g) {
  if (!g.available) return igBox("fg", "Finished goods", "", igText(g.note));
  const sk = (v) => (v === null ? "not available" : `${fmtInt(v)} SKUs`);
  return igBox("fg", "Finished goods", g.asOf, `<p class="ig-big">${esc(g.value)}</p>` + igRow("Out of stock", sk(g.zero), g.zero > 0) + igRow("Under 1 month", sk(g.below1), g.below1 > 0) + igRow("Over 6 months", g.high ? g.high.value || sk(g.high.skus) : ""));
}
function igFinance(f) {
  if (!f.available) return igBox("finance", "Finance", "", igText(f.note));
  return igBox("finance", "Finance", f.asOf, f.groups.map((g) => `<div class="ig-fin">${igRow(g.kind, g.total)}${igRow("older than 90 days", g.share || "not available", !!g.share)}</div>`).join(""));
}
// The briefing as one self-contained block.
export function briefingHtml(doc, { header = true, footer = true, cls = "", exportedAt = null } = {}) {
  const v = managementView(doc);
  const head = header ? `<header class="ig-head ig-head-${esc(doc.kind)}"><span>${esc(ORG_NAME)}</span><h1>${esc(KINDS[doc.kind].title)}</h1><p>${esc(briefingDate(doc))}</p></header>` : "";
  // An exported image carries the export time only; the on-screen briefing keeps the report's own preparation time.
  const foot = footer ? `<footer class="pb-foot">${exportedAt ? esc(footerText(exportedAt)) : `Prepared ${esc(fmtInstant(doc.generated_at))}`}</footer>` : "";
  const note = v.materials.state === "ASSESSED" ? `<p class="ig-note">${v.materials.access === "FULL" ? "Indent approval does not confirm ordering or receipt." : "Shortages are by recorded stock, not a physical count."}</p>` : "";
  return `<div class="pr-card pr-brief pb-ig ig641 ${cls}" data-card="infographic">${head}${igSales(doc, v.sales)}${igProduction(doc, v.production)}${igMaterials(doc, v.materials)}<div class="ig-two">${igFg(v.fg)}${igFinance(v.finance)}</div>${note}${foot}</div>`;
}

// ---- Narrative for the PDF dossier: plain sentences built only from the figures the server returned ------------------------------------
const rel = (a, b) => (Number(a) > Number(b) ? "higher than" : Number(a) < Number(b) ? "lower than" : "level with");
const pc = (a, b) => { const x = M.fmtChange(M.pctChange(a, b)); return x ? `, ${x}` : ""; };
const periodWord = { daily: "the day", weekly: "the week", monthly: "the month" };
const prevWord = { daily: "the previous day", weekly: "the previous week", monthly: "the previous month" };
const yearWord = { daily: "the same day last year", weekly: "the same week last year", monthly: "the same month last year" };
export function narrative(doc) {
  const k = doc.kind, out = {};
  const t = M.dataOf(doc, "sales") ? M.salesTriple(doc, "sales") : null;
  if (t?.current?.amount != null) {
    const bits = [`Recorded sales for ${briefingDate(doc)} were ${inrWords(t.current.amount)}`];
    const cmps = [];
    if (t.previous?.amount != null) cmps.push(`${rel(t.current.amount, t.previous.amount)} ${prevWord[k]} (${inrWords(t.previous.amount)}${pc(t.current.amount, t.previous.amount)})`);
    if (t.prior?.amount != null) cmps.push(`${rel(t.current.amount, t.prior.amount)} ${yearWord[k]} (${inrWords(t.prior.amount)}${pc(t.current.amount, t.prior.amount)})`);
    let s = bits[0] + (cmps.length ? `, ${cmps.join(" and ")}` : "") + ".";
    const ck = k === "monthly" ? "sales_fytd" : "sales_mtd", t2 = M.dataOf(doc, ck) ? M.salesTriple(doc, ck) : null;
    if (t2?.current?.amount != null) s += ` ${k === "monthly" ? "The financial year to date stands at" : "The month to date stands at"} ${inrWords(t2.current.amount)}${t2.prior?.amount != null ? `, against ${inrWords(t2.prior.amount)} a year earlier${pc(t2.current.amount, t2.prior.amount)}` : ""}.`;
    const terr = M.dataOf(doc, "sales_territory") ? M.territoryLeaders(M.rankRows(doc, "sales_territory").rows).lead : null;
    const prod = M.dataOf(doc, "sales_products") ? M.topByCurrent(M.rankRows(doc, "sales_products").rows, 1)[0] : null;
    if (terr) s += ` ${terr.label} was the leading assigned territory (${inrWords(terr.current)}${terr.share != null ? `, ${fmtPct(terr.share)} of the total` : ""}).`;
    if (M.dataOf(doc, "sales_territory")) { const tn = M.territoryNote(M.rankRows(doc, "sales_territory").rows, { short: true }); if (tn) s += ` ${tn}`; }
    if (prod) s += ` The leading product was ${prod.label} (${inrWords(prod.current)}).`;
    const tc = M.dataOf(doc, "sales_territory") ? M.rankRows(doc, "sales_territory").totals?.cur : null;
    if (tc && (tc.billed != null || tc.actual != null)) s += ` The period carried ${tc.billed != null ? `${fmtPkg(tc.billed)} SKU units billed` : "no billed SKU-unit count"}${tc.actual != null ? ` and ${fmtPkg(tc.actual)} actual SKU units` : ""} (counts of SKU units sold, not the number of distinct SKUs, and not weight or volume)${tc.customers != null ? `, bought by ${fmtInt(tc.customers)} distinct purchasing customers` : ""}.`;
    out.sales = s + " Sales are observed, mapped billed amounts.";
  }
  const pw = M.productionView(doc), p = M.planVm(doc);
  if (pw.activity || pw.known) {
    let s = "";
    if (pw.known) {
      const mx = pw.matrix;
      s += `The active pipeline holds ${fmtInt(mx.total)} batch${mx.total === 1 ? "" : "es"}: ${mx.rows.map((r) => `${fmtInt(r.batches)} ${r.label.toLowerCase()}`).join(", ")}${M.sourceDates(doc).pipeline.read ? `, as read on ${fmtDate(M.sourceDates(doc).pipeline.read)}` : ""}. This is the current position, not a closing position.`;
      const ev = E.independentEvidence(doc);
      s += ev.status === "OK" ? ` Independent planning evidence for these batches: ${E.evidenceHeadline(ev)} ${E.evidenceDates(ev)}` : ` ${E.evidenceUnavailable(ev)}`;
    }
    if (pw.activity) {
      const b = [pw.activity.receipts.length ? `${pw.activity.receipts.map((r) => `${fmtQty(r.qty)} ${uom(r.uom)}`).join(", ")} of bulk was received` : pw.activity.state === "UNAVAILABLE" ? `bulk receipt, packing and transfer activity is ${M.notYet(pw.activity)}; this is not a confirmed zero` : "no bulk receipt was recorded"];
      if (pw.activity.filled != null) b.push(`${fmtInt(pw.activity.filled)} units were packed`);
      if (pw.activity.transferred != null) b.push(`${fmtInt(pw.activity.transferred)} units were transferred to finished goods`);
      s += ` Recorded during ${periodWord[k]}, separately from that position: ${b.join(", ")}.`;
    }
    if (k !== "daily" && p.pct != null && p.applied != null) s += ` Of ${fmtInt(p.applied)} batches in the approved monthly plan, ${fmtInt(p.withReceipt)} (${fmtPct(p.pct)}) have a recorded receipt; a receipt does not by itself show a batch is complete.`;
    else s += " A recorded receipt does not by itself show a batch is complete.";
    out.production = s.trim();
  }
  const f = M.dataOf(doc, "finished_goods") ? M.inventoryVm(doc, "finished_goods") : null;
  if (f) {
    const sc = f.scope || {}, cov = M.fgCoverage(doc), cr = M.fgCritical(doc), sd = M.sourceDates(doc).fg;
    let s = `Finished-goods stock is valued at ${inrWords(sc.stock_value?.overall)}${sc.skus != null ? `; ${fmtInt(sc.skus_with_stock)} of ${fmtInt(sc.skus)} SKUs are in stock` : ""}`;
    if (cov) s += `. ${fmtInt(cov.zero)} SKUs have no stock and ${fmtInt(cov.below1)} have stock covering less than one month`;
    if (cr.zeroDemand?.findings != null) s += `; ${fmtInt(cr.zeroDemand.findings)} zero-stock SKU-and-godown positions have recorded demand`;
    s += ".";
    if (cr.critical) s += ` A critical stock item needing attention is ${cr.critical.name} (${criticalLine(cr.critical)}).`;
    s += sd.asOf ? ` Stock as at ${fmtDate(sd.asOf)}.` : "";
    out.fg = s;
  }
  const m = M.dataOf(doc, "materials") ? M.inventoryVm(doc, "materials") : null, sh = M.deficitInsight(doc);
  if (m || sh) {
    let s = m ? `Materials stock is valued at ${inrWords(m.scope?.known_value)} at known rates; the stock report records ${fmtInt(m.scope?.rows)} material lines.` : "";
    const mc = M.materialsByCategory(doc);
    if (mc) { const cl = mc.cols.filter((c) => c.value !== null && c.code !== "UNCLASSIFIED"); if (cl.length) s += ` By category: ${cl.map((c) => `${c.label.toLowerCase()} ${inrWords(c.value)}`).join(", ")}.`; }
    const ev = E.independentEvidence(doc);
    if (ev.status === "OK") { const dd = ev.rm.find((x) => x.code === "DIRECT_GROSS_BOOK_DEFICIT")?.n || 0; s += ` Independent planning evidence, assessed per batch: ${E.deficitPhrase(ev)}; ${E.contendPhrase(ev)}${ev.missingEither ? `, and ${fmtInt(ev.missingEither)} batch${ev.missingEither === 1 ? " has" : "es have"} a material requirement exception (listed with corrective actions in the annexure)` : ""}. This is dated book evidence, not a physical count.`; }
    out.materials = s.trim();
  }
  const fin = M.dataOf(doc, "finance") ? M.financeVm(doc) : null;
  if (fin?.groups?.length) out.finance = fin.groups.slice(0, 2).map((g) => `${/receiv|debtor/i.test(g.label) ? "Debtors owe" : /payab|creditor/i.test(g.label) ? "The company owes creditors" : g.label + ":"} ${inrWords(g.total)} across ${fmtInt(g.parties)} parties; the oldest bill is ${fmtInt(g.oldest)} days old`).join(". ") + `. As at ${longDate(String(fin.asOf).slice(0, 10))}.`;
  return out;
}
