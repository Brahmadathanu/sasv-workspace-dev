// Periodic Management Reporting — the executive briefing.
// A compact, plain-language one-page summary: one small card per Executive Intelligence lens (Sales Performance, Production Performance, Finished Goods,
// Materials Inventory, Finance). Management Alerts are deliberately not part of it. Every figure carries its description and unit; nothing here is
// derived beyond what the server returned. The same briefing is the WhatsApp infographic and the opening page of the PDF.
import { KINDS, fmtInt, fmtQty, fmtPkg, fmtPct, fmtInstant, fmtDate, fmtDateShort, num } from "./periodic-reporting-contract.js?v=20261217-pr12";
import { esc } from "./periodic-reporting-charts.js?v=20261217-pr12";
import * as M from "./periodic-reporting-model.js?v=20261217-pr12";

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
  const terr = terrR ? M.topByCurrent(terrR.rows, 1)[0] : null;
  const prod = M.dataOf(doc, "sales_products") ? M.topByCurrent(M.rankRows(doc, "sales_products").rows, 1)[0] : null;
  if (terr) rows.push(row("Leading territory", `${terr.label} · ${inrWords(terr.current)}`));
  if (prod) rows.push(row("Leading product", `${prod.label} · ${inrWords(prod.current)}`));
  // Package counts and distinct purchasing customers are the server's whole-scope figures for the period (never a sum of the rows' customer counts).
  const tc = terrR?.totals?.cur;
  if (tc && (tc.billed != null || tc.actual != null)) rows.push(row("SKU units billed", tc.billed != null ? fmtPkg(tc.billed) : "not available", "", tc.actual != null ? `${fmtPkg(tc.actual)} actual SKU units` : ""));
  if (tc?.customers != null) rows.push(row("Purchasing customers", fmtInt(tc.customers)));
  return { id: "sales", title: "Sales Performance", marker: mk.sales, lead: { label: `Recorded sales value for the ${n}`, value: t?.current?.amount != null ? inrWords(t.current.amount) : "not available" }, rows, note: terrR ? M.territoryNote(terrR.rows, { short: true }) : "" };
}

// The canonical pipeline matrix as a table model (shared by the screen, the PDF and the infographic): status, distinct batches, RM-blocked, PM-blocked.
export function pipelineTable(mx) {
  const cell = (n, known, unk, state) => (state === "none" ? "—" : state === "partial" ? `${fmtInt(n)} of ${fmtInt(known)}` : fmtInt(n));
  const rows = mx.rows.map((r) => ({ label: r.label, cells: [fmtInt(r.batches), cell(r.rm, r.rmKnown, r.rmUnknown, r.rmState), cell(r.pm, r.pmKnown, r.pmUnknown, r.pmState)], warn: [false, r.rm > 0, r.pm > 0] }));
  // Totals cover the assessed active batches; "—" only when no batch was assessed at all (never a zero for unassessed evidence).
  const tot = { label: "All active batches", total: true, cells: [fmtInt(mx.total), mx.rmAssessed ? fmtInt(mx.rm) : "—", mx.pmAssessed ? fmtInt(mx.pm) : "—"], warn: [false, mx.rm > 0, mx.pm > 0] };
  return { head: ["Status", "Batches", "RM blocked", "PM blocked"], rows: [...rows, tot] };
}
// One concise statement of how much of the ACTIVE pipeline the queue gates cover.
export const coverageText = (mx) => {
  const n = mx.total, r = mx.rmAssessed, p = mx.pmAssessed;
  if (!r && !p) return "Material constraints are not assessed for any active batch.";
  if (r === n && p === n) return `Material constraints assessed for all ${fmtInt(n)} active batches.`;
  if (r === p) return `Material constraints assessed for ${fmtInt(r)} of ${fmtInt(n)} active batches.`;
  return `Raw-material constraints assessed for ${fmtInt(r)} and packing-material constraints for ${fmtInt(p)} of ${fmtInt(n)} active batches.`;
};
// The unique number of batches blocked by RM or PM (a batch blocked by both is counted once), against the assessed population where one population is stated.
export const uniqueBlockedText = (mx) => {
  if (!mx.rmAssessed || !mx.pmAssessed) return "";
  const e = mx.either;
  if (mx.rmAssessed === mx.pmAssessed) return `${fmtInt(e)} of ${fmtInt(mx.rmAssessed)} assessed ${mx.rmAssessed === 1 ? "batch is" : "batches are"} material-blocked.`;
  return `${fmtInt(e)} ${e === 1 ? "batch is" : "batches are"} material-blocked (RM or PM, counted once).`;
};
export const gateNote = (mx) => {
  const parts = [coverageText(mx)];
  if (mx.rmAssessed && mx.pmAssessed) parts.push(mx.both ? `${fmtInt(mx.both)} ${mx.both === 1 ? "batch is" : "batches are"} blocked by both RM and PM, so the two counts overlap; ${fmtInt(mx.either)} unique ${mx.either === 1 ? "batch is" : "batches are"} blocked.` : `${fmtInt(mx.either)} unique ${mx.either === 1 ? "batch is" : "batches are"} blocked by RM or PM.`);
  return parts.join(" ");
};
function productionCard(doc, mk) {
  const k = doc.kind, pw = M.productionView(doc), src = M.sourceDates(doc), mx = pw.matrix;
  if (!pw.activity && !mx) return { id: "production", title: "Production Performance", note: "Production figures are not available for this report." };
  const groups = [];
  if (mx) {
    // The matrix already carries every count and its total; only the unique-batch figure (which a column sum cannot give) is a row of its own.
    const r = [];
    if (mx.rmAssessed && mx.pmAssessed) r.push(row("Blocked by RM or PM (unique batches)", fmtInt(mx.either), mx.either ? "warn" : ""));
    groups.push({ title: "Current pipeline position", rows: r, table: pw.known ? pipelineTable(mx) : null, hint: pw.known ? gateNote(mx) : "The pipeline list is incomplete, so the position is not shown as a total." });
  } else groups.push({ title: "Current pipeline position", rows: [row("Batches in the pipeline", "not available")] });
  if (pw.activity) {
    const a = pw.activity, r = [row(`Bulk received during ${noun(k)}`, a.receipts.length ? a.receipts.map((x) => `${fmtQty(x.qty)} ${uom(x.uom)}`).join(" · ") : "none recorded")];
    if (a.filled != null) r.push(row("Units packed", fmtInt(a.filled)));
    if (a.transferred != null) r.push(row("Units transferred to finished goods", fmtInt(a.transferred)));
    groups.push({ title: `Activity during ${noun(k)}`, rows: r });
  }
  const rows = groups.flatMap((g) => g.rows);
  if (k !== "daily") { const p = M.planVm(doc); if (p.pct != null && p.applied != null) { const pr = row("Monthly plan batches with a recorded receipt", `${fmtInt(p.withReceipt)} of ${fmtInt(p.applied)} (${fmtPct(p.pct)})`); rows.push(pr); groups[groups.length - 1].rows.push(pr); } }
  return { id: "production", title: "Production Performance", marker: mk.production, lead: null, groups, rows, dates: src.pipeline.read ? [`Current pipeline position as read on ${dated(src.pipeline.read)}; it is not a closing position.`] : ["Current pipeline position at the time of reading; it is not a closing position."] };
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
    line("Production batches blocked", (c) => (c.blocker ? n(c.blocker.blocked) : "—"), (c) => (c.blocker?.blocked || 0) > 0),
    line("Physical shortage lines", (c) => (c.shortageLines === null ? "—" : c.shortageComplete || c.shortageLines > 0 ? fmtInt(c.shortageLines) : "—"), (c) => (c.shortageLines || 0) > 0),
  ];
  return { head: ["", ...cols.map((c) => c.short)], rows, cols };
}
export function priorityMaterialLine(p) {
  if (!p) return null;
  const n = (v) => `${fmtInt(v)} production batch${v === 1 ? "" : "es"}`;
  if (p.source === "blocker") return p.batches != null ? `${n(p.batches)} blocked` : "Blocks production batches";
  if (p.source === "constraint") return `${n(p.batches)} with a physical shortage${p.shortage != null && p.uom ? ` · short by ${fmtQty(p.shortage)} ${uom(p.uom)}` : ""}`;
  if (p.stock === 0 && p.monthly != null) return `Out of stock · Monthly consumption: ${fmtQty(p.monthly)} ${!p.uom || /^nos$/i.test(p.uom) ? "units" : uom(p.uom)}`;
  return [p.cover != null ? `${fmtQty(p.cover)} months of cover` : null, p.stock != null ? `${fmtQty(p.stock)}${p.uom ? ` ${uom(p.uom)}` : ""} in stock` : null, p.monthly != null ? `uses ${fmtQty(p.monthly)} a month` : null].filter(Boolean).join(" · ") || "Replenishment priority";
}
function materialsCard(doc, mk) {
  if (!M.sec(doc, "materials") && !M.sec(doc, "material_shortages")) return null;
  const m = M.dataOf(doc, "materials") ? M.inventoryVm(doc, "materials") : null, sh = M.shortageInsight(doc), src = M.sourceDates(doc), mc = M.materialsByCategory(doc);
  if (!m && !sh) return { id: "materials", title: "Materials Inventory", note: "Materials stock is not available for this report." };
  const groups = [];
  const act = [];
  if (sh) {
    act.push(row("Physical shortage lines", sh.lines === 0 && !sh.complete ? "not established" : fmtInt(sh.lines), sh.lines ? "warn" : "", sh.lines === 0 && !sh.complete ? "the shortage evidence is incomplete" : "material-by-batch lines"));
    if (sh.lines) act.push(row("Distinct materials short", fmtInt(sh.materials)), row("Distinct batches affected", fmtInt(sh.batches)));
  } else act.push(row("Physical shortages", "not available"));
  const prio = [];
  if (mc) for (const c of mc.cols.filter((x) => x.code !== "UNCLASSIFIED")) prio.push(row(`${c.short} priority material`, c.priority?.name || "not available", c.priority ? "warn" : "", c.priority ? priorityMaterialLine(c.priority) : c.code === "IND" ? "needs governed consumption and cover evidence" : c.shortageComplete ? "no physical shortage recorded" : "shortage evidence incomplete"));
  else if (sh?.top) prio.push(row("Most production-constraining material", sh.top.name, "warn", `${sh.top.kind === "PM" ? "packing" : "raw"} material · holds up ${fmtInt(sh.top.batches)} batch${sh.top.batches === 1 ? "" : "es"}`));
  groups.push({ title: "Stock by category", rows: [], table: mc ? materialsMatrix(mc) : null });
  groups.push({ title: "Priority materials", rows: prio, urgent: true });
  groups.push({ title: "Physical shortage evidence", rows: act });
  const pos = [];
  if (m?.scope?.rows != null) pos.push(row("Material lines recorded", fmtInt(m.scope.rows), "", "one line per stock item, including zero and negative"));
  const dates = [];
  if (m) {
    if (src.materials.asOf) dates.push(`Stock as at ${dated(src.materials.asOf)}.`);
    else if (src.materials.per.length) dates.push(`Stock dates differ by source: ${src.materials.per.map((x) => `${x.label} ${shortDated(x.date)}`).join(" · ")}.`);
    else if (src.materials.read) dates.push(`Read on ${dated(src.materials.read)}; the stock source records no as-at date.`);
  }
  if (sh && src.shortages.newest) dates.push(src.shortages.oldest && src.shortages.oldest !== src.shortages.newest ? `Shortage evidence refreshed ${shortDated(src.shortages.oldest)} to ${shortDated(src.shortages.newest)}.` : `Shortage evidence refreshed ${shortDated(src.shortages.newest)}.`);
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
  const mk = M.managementMarkers(doc);
  return [salesCard(doc, mk), productionCard(doc, mk), fgCard(doc, mk), materialsCard(doc, mk), financeCard(doc, mk)].filter(Boolean);
}

// A restrained marker: a small drawn shape (no font glyph, so it survives the image export) and a short plain phrase.
const markerHtml = (m, cls, short = false) => (m ? `<span class="${cls} mk-${m.tone}" title="${esc(m.text)}"><i class="mk-i" aria-hidden="true"></i><span>${esc(short && m.short ? m.short : m.text)}</span></span>` : "");
const rowHtml = (r, cls) => `<div class="${[r.tone ? `${cls}-${r.tone}` : "", String(r.value ?? "").length > 22 ? `${cls}-long` : ""].filter(Boolean).join(" ")}"><dt>${esc(r.label)}</dt><dd>${esc(r.value)}${r.sub || r.delta ? `<small>${esc([r.delta, r.sub].filter(Boolean).join(" · "))}</small>` : ""}</dd></div>`;
const tableHtml = (t, p) => (t ? `<table class="${p}-mx"><thead><tr>${t.head.map((h, i) => `<th${i ? ' class="n"' : ""}>${esc(h)}</th>`).join("")}</tr></thead><tbody>${t.rows.map((r) => `<tr${r.total ? ' class="t"' : ""}><th>${esc(r.label)}</th>${r.cells.map((c, i) => `<td class="n${r.warn?.[i] ? " w" : ""}">${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>` : "");
const groupsHtml = (c, p, drop = () => false) => (c.groups || []).filter((g) => g.table || g.rows.some((r) => !drop(r))).map((g) => `<section class="${p}-grp${g.urgent ? ` ${p}-grp-act` : ""}"><h3>${esc(g.title)}</h3>${tableHtml(g.table, p)}${g.rows.some((r) => !drop(r)) ? `<dl class="${p}-rows">${g.rows.filter((r) => !drop(r)).map((r) => rowHtml(r, p)).join("")}</dl>` : ""}${g.hint ? `<p class="${p}-hint">${esc(g.hint)}</p>` : ""}</section>`).join("");
const datesHtml = (c, cls) => (c.dates?.length ? `<p class="${cls}">${c.dates.map(esc).join(" ")}</p>` : "");

// Infographic models for the two redesigned cards (no tables): the active pipeline as a segmented bar with stage lines, and RM / PM / IND category bands.
const STAGE_TONE = { NOT_INITIATED: "grey", WIP: "amber", FG_BULK: "teal", BOTTLED: "blue", MIXED: "violet" };
export function pipelineInfo(mx) {
  const ind = (n, known, state) => (state === "none" ? { t: "—", unk: true } : state === "partial" ? { t: fmtInt(n), warn: n > 0, part: true } : { t: fmtInt(n), warn: n > 0 });
  return {
    total: fmtInt(mx.total), rm: mx.rmAssessed ? { t: fmtInt(mx.rm), warn: mx.rm > 0 } : { t: "—", unk: true }, pm: mx.pmAssessed ? { t: fmtInt(mx.pm), warn: mx.pm > 0 } : { t: "—", unk: true },
    stages: mx.rows.map((r) => ({ state: r.state, tone: STAGE_TONE[r.state] || "grey", label: r.label, n: r.batches, count: fmtInt(r.batches), rm: ind(r.rm, r.rmKnown, r.rmState), pm: ind(r.pm, r.pmKnown, r.pmState) })),
    date: mx.read ? fmtDate(mx.read) : "", unique: uniqueBlockedText(mx),
    coverage: coverageText(mx),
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
    const p = c.priority, none = c.code === "IND" ? "Evidence not available" : c.blocker ? "No blocking material identified" : "Blocker evidence not available";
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
    const rows = ["Leading territory", "Leading product"].map(g).filter(Boolean);
    if (rows.length) blocks.push({ type: "rows", rows });
    const pk = g("SKU units billed"), cu = g("Purchasing customers"), c2 = [pk && cell("SKU units billed", pk.value), pk?.sub && cell("Actual SKU units", String(pk.sub).replace(/ actual SKU units$/, "")), cu && cell("Purchasing customers", cu.value)].filter(Boolean);
    if (c2.length) blocks.push({ type: "cells", items: c2 });
    out.push({ id: "sales", title: sc.title, lead: sc.lead, blocks, note: sc.note, dates: [] });
  }
  // Production: the canonical pipeline matrix, then the period activity
  const pw = M.productionView(doc);
  if (pw.known || pw.activity) {
    const blocks = [];
    if (pw.known) blocks.push({ type: "pipeline", ...pipelineInfo(pw.matrix) });
    if (pw.activity) {
      const a = pw.activity, c2 = [];
      blocks.push({ type: "cap", text: `During ${noun(k)}` });
      blocks.push({ type: "rows", rows: [row("Bulk received", a.receipts.length ? a.receipts.map((x) => `${fmtQty(x.qty)} ${uom(x.uom)}`).join(" · ") : "none recorded")] });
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
    const pos = fc.groups[1]?.rows?.find((r) => r.label === "SKUs with stock");
    out.push({ id: "fg", title: fc.title, lead: fc.lead && { label: "Stock value", value: fc.lead.value }, extra: pos ? { label: "SKUs with stock", value: pos.value } : null, blocks, dates: fc.dates });
  } else if (fc) out.push({ id: "fg", title: fc.title, note: fc.note, blocks: [], dates: [] });
  // Materials: RM / PM / IND matrix and one priority material per category
  const mcard = card("materials"), mc = M.materialsByCategory(doc);
  if (mcard?.groups) {
    const blocks = [], sh = M.shortageInsight(doc);
    if (mc) blocks.push({ type: "cats", items: categoryBands(mc) });
    else if (sh) blocks.push({ type: "cells", items: [cell("Shortage lines", sh.lines === 0 && !sh.complete ? "not established" : fmtInt(sh.lines), sh.lines ? "warn" : "")] });
    const sd = M.sourceDates(doc).materials, dates = sd.asOf ? [`Stock as at ${dated(sd.asOf)}.`] : sd.per.length ? ["Stock dates differ by source."] : sd.read ? [`Read on ${dated(sd.read)}.`] : [];
    out.push({ id: "materials", title: mcard.title, lead: mcard.lead, blocks, dates });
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
    return `<div class="pb-pipe"><div class="pb-pipe-h"><p><span>Active batches${b.date ? ` at ${esc(b.date)}` : ""}</span><b>${esc(b.total)}</b></p><p class="pb-pipe-agg">${chip("RM blocked", b.rm)}${chip("PM blocked", b.pm)}</p></div>`
      + `<div class="pb-seg" role="img" aria-label="Active batches by stage">${b.stages.map((x) => `<i class="pb-t-${x.tone}" style="width:${w(x.n)}%"></i>`).join("")}</div>`
      + `<ul class="pb-stages">${b.stages.map((x) => `<li><i class="pb-t-${x.tone}"></i><span class="pb-sn">${esc(x.label)}</span><b>${esc(x.count)}</b>${chip("RM", x.rm)}${chip("PM", x.pm)}</li>`).join("")}</ul><p class="pb-cov">${b.unique ? `<strong>${esc(b.unique)}</strong> ` : ""}${esc(b.coverage)}</p></div>`;
  }
  if (b.type === "cats") return `<div class="pb-cats">${b.items.map((x) => `<div class="pb-cat pb-cat-${x.code.toLowerCase()}"><p class="pb-cat-h"><i>${esc(x.tag)}</i><span>${esc(x.label)}</span><b>${esc(x.value)}</b></p><p class="pb-cat-s">${x.stats.map((t) => `<span${t.warn ? ' class="pb-w"' : ""}>${esc(t.t)}</span>`).join("")}</p><p class="pb-cat-p">${x.name ? `<b>${esc(x.name)}</b>` : ""}<span${x.warn ? ' class="pb-w"' : ""}>${esc(x.metric)}</span></p></div>`).join("")}</div>`;
  if (b.type === "prio") return `<div class="pb-prios">${b.items.map((x) => `<div class="pb-prio">${x.tag ? `<i>${esc(x.tag)}</i>` : ""}<span>${esc(x.label)}</span>${x.name ? `<b>${esc(x.name)}</b>` : ""}<em>${esc(x.line)}</em></div>`).join("")}</div>`;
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

// The on-screen dashboard: a compact key-figures strip (the executive-summary pattern of the Overview), then one filled card per lens holding its rows and,
// folded inside the card, its supporting visuals (details[id] is that lens's pre-built markup).
export function dashboardHtml(doc, details = {}, extra = "") {
  const cards = briefingCards(doc), by = Object.fromEntries(cards.map((c) => [c.id, c]));
  const tiles = [];
  const AREA = { sales: "Sales", production: "Production", fg: "Finished goods", materials: "Materials" };
  for (const id of ["sales", "production", "fg", "materials"]) if (by[id]?.lead) tiles.push({ id, label: by[id].lead.label, value: by[id].lead.value, area: AREA[id] });
  for (const r of by.finance?.rows || []) tiles.push({ id: "finance", label: r.label, value: r.value, area: "Finance" });
  const cell = (t) => `<li class="ps-cell ps-t-${t.id}"><span class="ps-tag">${esc(t.area)}</span><span class="ps-tn">${esc(t.label)}</span><strong class="ps-tv">${esc(t.value)}</strong></li>`;
  const sum = tiles.length ? `<section class="ps-sum" aria-label="Key figures"><h3 class="ps-sum-t">Key figures</h3><ul class="ps-cells">${tiles.map(cell).join("")}</ul></section>` : "";
  const dropLead = (r) => /^Leading (territory|product)$/.test(r.label);
  const card = (c) => {
    if (!c) return "";
    const more = details[c.id] ? `<button type="button" class="ps-more" data-act="detail" data-d="${c.id}">Details<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>` : "";
    const body = c.groups ? groupsHtml(c, "ps") : c.rows?.length ? `<dl class="ps-rows">${c.rows.filter((r) => !dropLead(r)).map((r) => rowHtml(r, "ps")).join("")}</dl>` : "";
    const lead = c.actionFirst && c.lead ? `<dl class="ps-rows ps-lead"><div><dt>${esc(c.lead.label)}</dt><dd>${esc(c.lead.value)}</dd></div></dl>` : "";
    return `<section class="ps-card ps-c-${c.id}"><header class="ps-ch"><h2><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[c.id]}</svg>${esc(c.title)}</h2>${markerHtml(c.marker, "ps-mk")}${more}</header><div class="ps-cb">${c.actionFirst ? `${body}${lead}` : body}${c.note ? `<p class="ps-note">${esc(c.note)}</p>` : ""}${datesHtml(c, "ps-asof")}</div></section>`;
  };
  return `${sum}<div class="ps-cards">${["sales", "production", "finance", "fg", "materials"].map((id) => card(by[id])).join("")}${extra}</div>`;
}

// The briefing as one self-contained block.
export function briefingHtml(doc, { header = true, footer = true, cls = "" } = {}) {
  const cards = infographicCards(doc), by = Object.fromEntries(cards.map((c) => [c.id, c]));
  const head = header ? `<header class="pb-head"><span class="pb-org">${esc(ORG_NAME)}</span><h1>${esc(KINDS[doc.kind].title)}</h1><p>${esc(briefingDate(doc))}</p></header>` : "";
    const foot = footer ? `<footer class="pb-foot">Prepared ${esc(fmtInstant(doc.generated_at))}</footer>` : "";
  return `<div class="pr-card pr-brief ${cls}" data-card="infographic">${head}${["sales", "production", "fg", "materials", "finance"].map((id) => (by[id] ? cardHtml(by[id]) : "")).join("")}${foot}</div>`;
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
    const terr = M.dataOf(doc, "sales_territory") ? M.topByCurrent(M.rankRows(doc, "sales_territory").rows, 1)[0] : null;
    const prod = M.dataOf(doc, "sales_products") ? M.topByCurrent(M.rankRows(doc, "sales_products").rows, 1)[0] : null;
    if (terr) s += ` ${terr.label} was the leading territory (${inrWords(terr.current)}${terr.share != null ? `, ${fmtPct(terr.share)} of the total` : ""}).`;
    if (M.dataOf(doc, "sales_territory")) { const tn = M.territoryNote(M.rankRows(doc, "sales_territory").rows); if (tn) s += ` ${tn}`; }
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
      if (mx.rmAssessed && mx.pmAssessed) s += ` ${coverageText(mx)} On the Production Execution Queue gates, ${fmtInt(mx.rm)} batch${mx.rm === 1 ? " is" : "es are"} blocked by raw material and ${fmtInt(mx.pm)} by packing material (${uniqueBlockedText(mx).replace(/\.$/, "")}; ${fmtInt(mx.both)} blocked by both).`;
      else s += " The RM and PM gate status is not recorded for the active batches in this document, so blocked batches are not stated.";
    }
    if (pw.activity) {
      const b = [pw.activity.receipts.length ? `${pw.activity.receipts.map((r) => `${fmtQty(r.qty)} ${uom(r.uom)}`).join(", ")} of bulk was received` : "no bulk receipt was recorded"];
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
  const m = M.dataOf(doc, "materials") ? M.inventoryVm(doc, "materials") : null, sh = M.shortageInsight(doc);
  if (m || sh) {
    let s = m ? `Materials stock is valued at ${inrWords(m.scope?.known_value)} at known rates; the stock report records ${fmtInt(m.scope?.rows)} material lines.` : "";
    const mc = M.materialsByCategory(doc);
    if (mc) { const cl = mc.cols.filter((c) => c.value !== null && c.code !== "UNCLASSIFIED"); if (cl.length) s += ` By category: ${cl.map((c) => `${c.label.toLowerCase()} ${inrWords(c.value)}`).join(", ")}.`; }
    const be = M.blockerEvidence(doc);
    if (be) for (const kind of ["RM", "PM"]) {
      const c = be.cats[kind], w = kind === "RM" ? "raw-material" : "packing-material";
      if (!c || c.blocked === null) { s += ` ${kind === "RM" ? "Raw" : "Packing"}-material blocker evidence is not assessed.`; continue; }
      if (c.items[0]) s += ` On the full Production Execution Queue assessment, which is a different population from the active pipeline, the ${kind === "RM" ? "raw" : "packing"} material blocking the most batches is ${c.items[0].name} (${fmtInt(c.items[0].batches)}).`;
    }
    if (sh) {
      s += ` Separately, ${fmtInt(sh.lines)} material-by-batch lines carry a physical shortage in the book assessments, covering ${fmtInt(sh.materials)} distinct materials and ${fmtInt(sh.batches)} distinct batches${sh.complete ? "" : " (the line evidence is incomplete, so other shortages cannot be ruled out)"}; this is not the same measure as a queue blocker.`;
      if (!be) { if (sh.topRM) s += ` The raw material with a physical shortage on the most batches is ${sh.topRM.name} (${fmtInt(sh.topRM.batches)}).`; if (sh.topPM) s += ` The packing material with a physical shortage on the most batches is ${sh.topPM.name} (${fmtInt(sh.topPM.batches)}).`; }
    }
    out.materials = s.trim();
  }
  const fin = M.dataOf(doc, "finance") ? M.financeVm(doc) : null;
  if (fin?.groups?.length) out.finance = fin.groups.slice(0, 2).map((g) => `${/receiv|debtor/i.test(g.label) ? "Debtors owe" : /payab|creditor/i.test(g.label) ? "The company owes creditors" : g.label + ":"} ${inrWords(g.total)} across ${fmtInt(g.parties)} parties; the oldest bill is ${fmtInt(g.oldest)} days old`).join(". ") + `. As at ${longDate(String(fin.asOf).slice(0, 10))}.`;
  return out;
}
