// Periodic Management Reporting — the executive briefing.
// A compact, plain-language one-page summary: one small card per Executive Intelligence lens (Sales Performance, Production Performance, Finished Goods,
// Materials Inventory, Finance). Management Alerts are deliberately not part of it. Every figure carries its description and unit; nothing here is
// derived beyond what the server returned. The same briefing is the WhatsApp infographic and the opening page of the PDF.
import { KINDS, fmtInt, fmtQty, fmtPkg, fmtPct, fmtInstant, fmtDate } from "./periodic-reporting-contract.js?v=20261230-pr39";
import { esc } from "./periodic-reporting-charts.js?v=20261230-pr39";
import * as M from "./periodic-reporting-model.js?v=20261230-pr39";
import * as E from "./periodic-reporting-evidence.js?v=20261230-pr39";
import { footerText } from "./periodic-reporting-footer.js?v=20261230-pr39";
import { managementView, money } from "./periodic-reporting-management.js?v=20261230-pr39";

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
export const STAGE_LABEL = Object.freeze({ ...M.STAGE_NAME, TRANSFERRED_ONLY: "Transfer to finished goods recorded" });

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
  return { id: "sales", title: "Sales Performance", marker: mk.sales, lead: { label: `Recorded sales value for the ${n}`, value: t?.current?.amount != null ? inrWords(t.current.amount) : M.salesReading(doc, t?.current).value.toLowerCase() }, rows, note: terrR && !tl?.unassigned ? M.territoryNote(terrR.rows, { short: true }) : "" }; // the unassigned share is already a row: never print it twice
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
    if (a.filled != null) r.push(row("Units packed", fmtInt(a.filled))); else if (a.state) r.push(row("Units packed", M.activityReading(a, "filled").text));
    if (a.transferred != null) r.push(row("Units transferred to finished goods", fmtInt(a.transferred))); else if (a.state) r.push(row("Units transferred to finished goods", M.activityReading(a, "transferred").text));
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
  if (doc.kind !== "daily") for (const a of M.finAged90(f)) if (a.over !== null) rows.push({ ...row(`${/receiv|debtor/i.test(a.label) ? "Receivable" : /payab|creditor/i.test(a.label) ? "Payable" : a.label} over 90 days`, inrWords(a.over)), ...(a.share !== null ? { delta: `${fmtPct(a.share)} of the ${a.recentCredit ? "net " : ""}balance` } : {}) });
  const soon = M.placeholders(doc), fd = M.sourceDates(doc).finance;
  return { id: "finance", title: "Finance", marker: mk.finance, rows, note: soon.length ? "Collections, payments and realised profitability: coming soon." : "", dates: fd ? [`As at ${dated(fd)}.`] : [] };
}

export function briefingCards(doc) {
  const mk = { ...M.managementMarkers(doc), ...E.evidenceMarkers(doc) };
  return [salesCard(doc, mk), productionCard(doc, mk), fgCard(doc, mk), materialsCard(doc, mk), financeCard(doc, mk)].filter(Boolean);
}

const STAGE_TONE = M.PIPELINE_STYLE;
// ---- The five management cards (screen and infographic): one set of cards drawn from the one management view. `ig` is the shared image: same figures, fewer rows. ----------------
const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const detailBtn = (id, label = "Details") => `<button type="button" class="ps-more" data-act="detail" data-d="${id}">${esc(label)}${svg(`<path d="M9 6l6 6-6 6"/>`)}</button>`;
const pct = (x) => `${(Math.max(0, Math.min(1, x)) * 100).toFixed(2)}%`;
const TITLE = { sales: "Sales", production: "Production", materials: "Materials", fg: "Finished Goods", finance: "Finance Position" };
/** One card: title, headline figure with its unit, source date (or state) and, on screen, the way to the detail. */
const miCard = (id, { big = "", unit = "", asOf = "", more = "" }, body) => `<section class="mi-card mi-${id}"><header><h2>${esc(TITLE[id])}</h2>${big !== "" ? `<p class="mi-hl"><b>${esc(big)}</b>${unit ? `<span>${esc(unit)}</span>` : ""}</p>` : ""}${asOf ? `<span class="mi-asof">${esc(asOf)}</span>` : ""}${more}</header>${body}</section>`;
const miRow = (label, value, sub = "", cls = "") => (value === null || value === undefined || value === "" ? "" : `<div class="mi-kv${cls ? ` ${cls}` : ""}"><span>${esc(label)}</span><b>${esc(value)}${sub ? ` <em>${esc(sub)}</em>` : ""}</b></div>`);
const miNote = (t, cls = "") => (t ? `<p class="mi-n${cls ? ` ${cls}` : ""}">${esc(t)}</p>` : "");
const miBars = (rows, head = 1) => `<ul class="mi-bars">${rows.map((b, i) => `<li${b.available === false ? ' class="mi-nobar"' : ""}><span>${esc(b.label)}</span><i><u${i >= head ? ' class="mi-past"' : ""} style="width:${pct(b.share)}"></u></i><b>${esc(b.value)}</b></li>`).join("")}</ul>`;
const miStages = (stages, tot) => `<div class="mi-stk" role="img" aria-label="${esc(`Active batches by stage: ${stages.map((x) => `${fmtInt(x.n)} ${x.label}`).join(", ")}`)}">${stages.map((x) => `<i class="pb-t-${STAGE_TONE[x.state] || "stNot"}" style="width:${pct(x.n / tot)}"></i>`).join("")}</div>`
  + `<ul class="mi-lg">${stages.map((x) => `<li><i class="pb-t-${STAGE_TONE[x.state] || "stNot"}"></i><b>${esc(fmtInt(x.n))}</b> ${esc(x.label)}</li>`).join("")}</ul>`;
const skus = (n) => `${fmtInt(n)} ${n === 1 ? "SKU" : "SKUs"}`, batches = (n) => `${fmtInt(n)} ${n === 1 ? "batch" : "batches"}`;

function salesCardMi(doc, s, { more }) {
  if (!s.available) return miCard("sales", { more }, miNote(s.note));
  const against = { daily: "on the previous day", weekly: "on the previous week", monthly: "on the previous month" }[doc.kind];
  const delta = (c, t) => (c ? `<p><b>${c.p < 0 ? "▼" : c.p > 0 ? "▲" : ""} ${esc(fmtPct(Math.abs(c.p)))}</b> ${esc(t)}</p>` : "");
  const moves = delta(s.previous, against) + delta(s.lastYear, "on last year");
  const cum = s.toDate ? miRow(s.toDate.label, s.toDate.value, s.toDate.change ? `${s.toDate.change.text} on last year` : "") : "", cust = s.customers !== null ? miRow("Purchasing customers", fmtInt(s.customers)) : "";
  const of = (x) => [x.value, x.share].filter(Boolean).join(", "), u = s.unmapped;
  return miCard("sales", { big: s.value, asOf: s.reading === "OBSERVED" || s.reading === "ZERO" ? "" : "Provisional", more },
    `<div class="mi-top${moves ? "" : " mi-solo"}">${moves ? `<div>${moves}</div>` : ""}${miBars(s.bars)}</div>`
    + (s.product ? miRow("Leading product", s.product.label, of(s.product)) : "") + (s.territory ? miRow(s.territory.title, s.territory.label, of(s.territory)) : "") + miNote(s.held)
    + (u ? miRow("Unmapped sales", of(u), "", "mi-warn") + miNote(u.causes.length ? u.causes.map((c) => c.text).join(" · ") : u.why, "mi-cause") : "")
    + (cum && cust ? `<div class="mi-pair">${cum}${cust}</div>` : cum + cust) + miNote(s.briefs.join(" ")) + miNote(s.evidence));
}
function productionCardMi(p, { more, ig }) {
  if (!p.available) return miCard("production", { more }, miNote(p.note));
  const a = p.active, tot = a?.stages.reduce((x, y) => x + y.n, 0) || 1, n = p.transferredSkus;
  return miCard("production", { big: a ? fmtInt(a.total) : "", unit: a ? (a.total === 1 ? "active batch" : "active batches") : "", asOf: a?.read ? `at ${a.read}` : "", more },
    (a ? miStages(a.stages, tot) : miNote("The active pipeline is not available."))
    + miRow("Transferred to FG stores", n !== null && n > 0 ? `${p.transferred} across ${skus(n)}` : p.transferred) + miRow("Bottled or packed", p.packed)
    + (p.plan ? miRow(`${p.plan.month} plan${p.plan.cutoff ? `, to ${p.plan.cutoff}` : ""}`, `${fmtInt(p.plan.commenced)} of ${fmtInt(p.plan.applied)} commenced`, p.plan.withReceipt !== null && p.plan.withReceipt !== undefined ? `${fmtInt(p.plan.withReceipt)} with receipt` : "") : "")
    + (ig ? miNote(p.brief) : p.notes.map((t) => miNote(t)).join("")) + miNote(p.activityWhy));
}
const miShare = (x) => (x === null ? "" : fmtPct(x * 100));
function shortagesIg(m, n) {
  return `<div class="mi-two">${m.critical.map((c) => `<div><p class="mi-ch"><b>${c.kind} critical shortages</b><span>${c.short ? `<b class="mi-red">${esc(fmtInt(c.short))}</b> short` : "none"}</span></p>${c.rows.slice(0, n).map((r) => `<p class="mi-it"><span>${esc(r.name)}</span>${r.short ? `<b>${esc(r.short)}</b>` : ""}</p><p class="mi-s">${esc(shortFor(r))}</p>`).join("")}</div>`).join("")}</div>`;
}
const shortFor = (r) => `${batches(r.batches)}${r.inProcess ? `, ${fmtInt(r.inProcess)} in production` : ", none in production yet"}`;
function shortagesTable(m, n) {
  const full = m.access === "FULL";
  return `<table class="mi-tbl"><thead><tr><th>Critical shortages</th><th class="n">Batches</th><th class="n">In production</th>${full ? '<th class="n">Short by</th>' : ""}<th class="mi-why">Cause</th></tr></thead><tbody>${m.critical.map((c) => `<tr class="mi-gh"><th>${esc(c.label)}</th><td colspan="${full ? 4 : 3}">${c.short ? `<b class="mi-red">${esc(fmtInt(c.short))} short</b>${c.inProduction !== null ? `, ${esc(fmtInt(c.inProduction))} in ongoing production` : ""}` : "none short"}</td></tr>`
    + c.rows.slice(0, n).map((r) => `<tr><th>${esc(r.name)}</th><td class="n">${esc(fmtInt(r.batches))}</td><td class="n">${esc(fmtInt(r.inProcess))}</td>${full ? `<td class="n">${esc(r.short)}</td>` : ""}<td class="mi-why">${esc(r.cause)}</td></tr>`).join("")).join("")}</tbody></table>`;
}
function materialsCardMi(m, { ig, more, extra = "", rows = 2 }) {
  const sv = m.stockValue, top = { big: sv ? sv.total : "", unit: sv ? (ig ? "stock value" : "stock value at known rates") : "", asOf: m.dateLabel, more };
  const value = sv ? (sv.classes.length ? `<div class="mi-split">${sv.classes.map((c) => `<div><span>${esc(ig ? { RM: "Raw materials", PM: "Packing materials", IND: "Consumables" }[c.code] || c.label : c.name)}</span><b>${esc(c.value)}</b><small>${esc(miShare(c.share))}</small>${c.share !== null ? `<i><u style="width:${pct(c.share)}"></u></i>` : ""}</div>`).join("")}</div>` : "") + miNote(sv.gap) : miNote(m.stockWhy);
  const state = `${m.interimText ? `<p class="mi-interim" role="note">${esc(m.interimText)}</p>` : ""}`, stale = m.stale.map((t) => miNote(t)).join("");
  if (m.state === "D") return miCard("materials", top, `${value}${state}<p class="mi-h">${esc(m.headline)}</p>${miNote([m.lastAssessed, m.why].filter(Boolean).join(" "))}${stale}${extra}`);
  const none = m.short.total === 0, ind = m.indirect ? miRow("Consumables", m.indirect.name, m.indirect.text, "mi-warn") : "";
  const list = none ? miNote(m.headline) : ig ? shortagesIg(m, rows) : shortagesTable(m, 4);
  const basis = none ? "" : ig ? "Largest impact first: batches already in production, then all batches short." : "Every recorded shortage is counted. Largest impact first: batches already in production, then all batches short. Below need: stock is under one batch’s own need. Shared: other batches claim the same stock.";
  const open = m.notAssessedCount ? (ig ? `${fmtInt(m.notAssessedCount)} not assessed, not counted as short.` : `${m.notAssessedText}.`) : "", rate = sv?.unvalued ? `${fmtInt(sv.unvalued)} ${sv.unvalued === 1 ? "item" : "items"} without a rate, not valued.` : "";
  // the image runs its short notes together; the screen gives each its own line
  const notes = ig ? miNote([basis, open, rate, m.note, ...m.stale].filter(Boolean).join(" ")) : miNote(basis) + miNote(open) + miNote(rate) + miNote(m.note) + stale + m.notices.map((t) => miNote(t)).join("");
  return miCard("materials", top, value + state + list + ind + notes + (ig || none || !m.short.total ? "" : `<p class="mi-links">${more ? detailBtn("materials", `All ${fmtInt(m.short.total)} shortages`) : ""}</p>`) + extra);
}
function fgCardMi(g, { more, ig }) {
  if (!g.available) return miCard("fg", { more }, miNote(g.note));
  const d = g.godowns, c = d?.counted;
  const body = d ? `<table class="mi-tbl mi-gd"><thead><tr><th>Godown</th><th class="n">Value</th><th class="n mi-sh">Share</th>${c ? '<th class="n">Out of stock</th><th class="n">Low</th>' : ""}</tr></thead><tbody>${d.rows.map((r) => `<tr><th>${esc(r.name)}</th><td class="n"><b>${esc(r.value)}</b></td><td class="n mi-sh">${esc(miShare(r.share))}</td>${c ? `<td class="n${r.out > 0 ? " mi-red" : ""}">${esc(fmtInt(r.out))}</td><td class="n${r.low > 0 ? " mi-amb" : ""}">${esc(fmtInt(r.low))}</td>` : ""}</tr>`).join("")}</tbody></table>` + miNote(d.gap) + miNote([ig && c ? "SKUs with forecast demand there. Low: under a month of cover, not out of stock." : d.basis, d.extra].filter(Boolean).join(" ")) : miNote("The value by godown is not available.");
  return miCard("fg", { big: g.value, unit: "stock value", asOf: g.asOf ? `stock ${g.asOf}` : "", more }, body);
}
function financeCardMi(f, { more }) {
  if (!f.available) return miCard("finance", { more }, miNote(f.note));
  const p = f.position, max = Math.max(p.payables ?? 0, p.receivables ?? 0), line = (label, v) => ({ label, value: v === null ? "not available" : `${money(v)}${v < 0 ? " (net credit)" : ""}`, share: v > 0 && max > 0 ? v / max : 0, available: v !== null });
  return miCard("finance", { asOf: f.asOf ? `at ${f.asOf}` : "", more }, `<div class="mi-fin">${miBars([line("Payables, net", p.payables), line("Receivables, net", p.receivables)], 2)}<div class="mi-cov">${p.coverage ? `<p><b>${esc(p.coverage)}</b> receivables to payables</p>` : ""}${miNote(p.text)}${miNote(p.why)}</div></div>`);
}
const cardsHtml = (doc, v, o = {}) => { const more = (id) => (o.details?.[id] ? detailBtn(id) : ""), a = (id) => ({ ...o, more: more(id) });
  return salesCardMi(doc, v.sales, a("sales")) + productionCardMi(v.production, a("production")) + materialsCardMi(v.materials, a("materials")) + fgCardMi(v.fg, a("fg")) + financeCardMi(v.finance, a("finance")); };

/** The on-screen report. */
export function dashboardHtml(doc, details = {}, matExtra = "") {
  const scopes = `<ul class="ps-scopes" aria-label="Dates of the figures">${E.reportScopes(doc).map(([l, x]) => `<li><span>${esc(l)}</span><b>${esc(x)}</b></li>`).join("")}</ul>`;
  return `${scopes}<div class="mi-cards mi-screen">${cardsHtml(doc, managementView(doc), { details, extra: matExtra })}</div>`;
}
/** The week once: "14–20 December 2026"; across two months, both are named. */
const igDate = (doc) => { const d = briefingDate(doc), w = doc.kind === "weekly" && d.match(/^Week (\d+) (\w+) to (\d+) (\w+) (\d+)$/); return !w ? d : w[2] === w[4] ? `${w[1]}–${w[3]} ${w[4]} ${w[5]}` : `${w[1]} ${w[2]} to ${w[3]} ${w[4]} ${w[5]}`; };
/** The shared image as one self-contained block. */
export function briefingHtml(doc, { header = true, footer = true, cls = "", exportedAt = null } = {}) {
  const v = managementView(doc);
  const head = header ? `<header class="ig-head ig-head-${esc(doc.kind)}"><span>${esc(ORG_NAME)}</span><h1>${esc(KINDS[doc.kind].title)}</h1><p>${esc(igDate(doc))}</p></header>` : "";
  // An exported image carries the export time only; the on-screen briefing keeps the report's own preparation time.
  const foot = footer ? `<footer class="pb-foot">${exportedAt ? esc(footerText(exportedAt)) : `Prepared ${esc(fmtInstant(doc.generated_at))}`}</footer>` : "";
  const note = v.materials.state === "ASSESSED" ? `<p class="ig-note">Shortages are by recorded stock.</p>` : "";
  return `<div class="pr-card pr-brief mi-ig ${cls}" data-card="infographic">${head}<div class="mi-cards">${cardsHtml(doc, v, { ig: true })}</div>${note || foot ? `<div class="ig-end">${note}${foot}</div>` : ""}</div>`;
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
      s += `The active pipeline holds ${fmtInt(mx.total)} batch${mx.total === 1 ? "" : "es"}: ${mx.rows.map((r) => `${fmtInt(r.batches)} ${r.label}`).join(", ")}${M.sourceDates(doc).pipeline.read ? `, as read on ${fmtDate(M.sourceDates(doc).pipeline.read)}` : ""}. This is the current position, not a closing position.`;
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
