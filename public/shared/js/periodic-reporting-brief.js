// Periodic Management Reporting — the executive briefing.
// A compact, plain-language one-page summary: one small card per Executive Intelligence lens (Sales Performance, Production Performance, Finished Goods,
// Materials Inventory, Finance). Management Alerts are deliberately not part of it. Every figure carries its description and unit; nothing here is
// derived beyond what the server returned. The same briefing is the WhatsApp infographic and the opening page of the PDF.
import { KINDS, fmtInt, fmtQty, fmtPkg, fmtPct, fmtInstant, fmtDate, fmtDateShort, num } from "./periodic-reporting-contract.js?v=20261217-pr7";
import { esc } from "./periodic-reporting-charts.js?v=20261217-pr7";
import * as M from "./periodic-reporting-model.js?v=20261217-pr7";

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
  if (t?.previous?.amount != null) rows.push(row(prev, inrWords(t.previous.amount)));
  if (t?.prior?.amount != null) rows.push(row(yr, inrWords(t.prior.amount)));
  const cumKey = k === "monthly" ? "sales_fytd" : "sales_mtd";
  const t2 = M.dataOf(doc, cumKey) ? M.salesTriple(doc, cumKey) : null;
  if (t2?.current?.amount != null) rows.push(row(k === "monthly" ? "Financial year to date" : "Month to date", inrWords(t2.current.amount)));
  const terrR = M.dataOf(doc, "sales_territory") ? M.rankRows(doc, "sales_territory") : null;
  const terr = terrR ? M.topByCurrent(terrR.rows, 1)[0] : null;
  const prod = M.dataOf(doc, "sales_products") ? M.topByCurrent(M.rankRows(doc, "sales_products").rows, 1)[0] : null;
  if (terr) rows.push(row("Leading territory", `${terr.label} · ${inrWords(terr.current)}`));
  if (prod) rows.push(row("Leading product", `${prod.label} · ${inrWords(prod.current)}`));
  // Package counts and distinct purchasing customers are the server's whole-scope figures for the period (never a sum of the rows' customer counts).
  const tc = terrR?.totals?.cur;
  if (tc && (tc.billed != null || tc.actual != null)) rows.push(row("Packages billed", tc.billed != null ? fmtPkg(tc.billed) : "not available", "", tc.actual != null ? `${fmtPkg(tc.actual)} actual packages` : ""));
  if (tc?.customers != null) rows.push(row("Purchasing customers", fmtInt(tc.customers)));
  return { id: "sales", title: "Sales Performance", marker: mk.sales, lead: { label: `Recorded sales value for the ${n}`, value: t?.current?.amount != null ? inrWords(t.current.amount) : "not available" }, rows, note: M.isUnmapped(terr) ? M.UNMAPPED_TERRITORY_NOTE : "" };
}

function productionCard(doc, mk) {
  const k = doc.kind, pw = M.productionView(doc), src = M.sourceDates(doc);
  if (!pw.activity && !pw.known) return { id: "production", title: "Production Performance", note: "Production figures are not available for this report." };
  const groups = [];
  let lead = null;
  // 1. The current production position: batches as the pipeline reads now. Past due is a SUBSET of the batches in process.
  if (pw.known) {
    lead = { label: "Batches currently in process", value: fmtInt(pw.inProcess) };
    const r = [row("Past due", `${fmtInt(pw.pastDue)} of ${fmtInt(pw.inProcess)}`, pw.pastDue ? "warn" : "")];
    let hint = "";
    if (pw.pastDue > 0) {
      if (pw.shortage) {
        r.push(row("Past due with RM shortage", fmtInt(pw.shortage.rm), pw.shortage.rm ? "warn" : ""), row("Past due with PM shortage", fmtInt(pw.shortage.pm), pw.shortage.pm ? "warn" : ""));
        if (pw.shortage.either < pw.shortage.rm + pw.shortage.pm) hint = `${fmtInt(pw.shortage.rm + pw.shortage.pm - pw.shortage.either)} past-due ${pw.shortage.rm + pw.shortage.pm - pw.shortage.either === 1 ? "batch is" : "batches are"} short of both, so the two groups overlap.`;
      } else r.push(row("Past due, with a material shortage", "not assessed"));
    }
    groups.push({ title: "Current production position", rows: r, hint });
  } else groups.push({ title: "Current production position", rows: [row("Batches in process", "not available")] });
  // 2. The activity recorded during the selected day, week or month.
  if (pw.activity) {
    const a = pw.activity, r = [row(`Bulk received during ${noun(k)}`, a.receipts.length ? a.receipts.map((x) => `${fmtQty(x.qty)} ${uom(x.uom)}`).join(" · ") : "none recorded")];
    if (a.filled != null) r.push(row("Packages filled", fmtInt(a.filled)));
    if (a.transferred != null) r.push(row("Packages transferred to finished goods", fmtInt(a.transferred)));
    groups.push({ title: `Activity during ${noun(k)}`, rows: r });
  }
  const rows = groups.flatMap((g) => g.rows);
  if (k !== "daily") { const p = M.planVm(doc); if (p.pct != null && p.applied != null) { const pr = row("Monthly plan batches with a recorded receipt", `${fmtInt(p.withReceipt)} of ${fmtInt(p.applied)} (${fmtPct(p.pct)})`); rows.push(pr); groups[groups.length - 1].rows.push(pr); } }
  return { id: "production", title: "Production Performance", marker: mk.production, lead, groups, rows, dates: src.pipeline.read ? [`Current position read on ${dated(src.pipeline.read)}.`] : [] };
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
  if (c) act.push(row(cr.ranked ? "Most critical item" : c.rule === "zero_demand_stock" ? "Stock-out with recorded demand (example)" : "Low-cover item (example)", c.name, "warn", [c.stock != null ? `${fmtPkg(c.stock)} packs in stock` : null, c.demand != null ? `demand ${fmtPkg(c.demand)} packs a month` : null, c.cover != null ? `${fmtQty(c.cover)} months of cover` : null, c.location ? String(c.location).replace(/_/g, " ") : null].filter(Boolean).join(" · ")));
  const pos = [];
  if (s.skus_with_stock != null && s.skus != null) pos.push(row("SKUs with stock", `${fmtInt(s.skus_with_stock)} of ${fmtInt(s.skus)}`));
  const dates = src.fg.asOf ? [`Stock as at ${dated(src.fg.asOf)}.`] : src.fg.read ? [`Read on ${dated(src.fg.read)}; the stock source records no as-at date.`] : [];
  return { id: "fg", title: "Finished Goods", marker: mk.fg, actionFirst: true, lead: { label: "Stock value", value: inrWords(s.stock_value?.overall) }, groups: [{ title: "Priority items", rows: act, urgent: true }, { title: "Stock position", rows: pos }], rows: [...act, ...pos], dates };
}

function materialsCard(doc, mk) {
  if (!M.sec(doc, "materials") && !M.sec(doc, "material_shortages")) return null;
  const m = M.dataOf(doc, "materials") ? M.inventoryVm(doc, "materials") : null, sh = M.shortageInsight(doc), src = M.sourceDates(doc);
  if (!m && !sh) return { id: "materials", title: "Materials Inventory", note: "Materials stock is not available for this report." };
  const act = [];
  if (sh) {
    act.push(row("Physical shortage lines", sh.lines === 0 && !sh.complete ? "not established" : fmtInt(sh.lines), sh.lines ? "warn" : "", sh.lines === 0 && !sh.complete ? "the shortage evidence is incomplete" : "material-by-batch lines"));
    if (sh.lines) {
      act.push(row("Distinct materials short", fmtInt(sh.materials)));
      if (sh.top) act.push(row("Most production-constraining material", sh.top.name, "warn", `${sh.top.kind === "PM" ? "packing" : "raw"} material · holds up ${fmtInt(sh.top.batches)} batch${sh.top.batches === 1 ? "" : "es"}${sh.dueKnown ? `, ${fmtInt(sh.top.dueBatches)} past due` : ""}`));
      act.push(row("Distinct batches affected", fmtInt(sh.batches), "", sh.dueKnown ? `${fmtInt(sh.dueBatches)} of them past due` : ""));
    }
  } else act.push(row("Physical shortages", "not available"));
  const pos = [];
  if (m?.scope?.rows != null) pos.push(row("Material lines recorded", fmtInt(m.scope.rows), "", "all rows of the stock report, including zero and negative"));
  const dates = [];
  if (m) {
    if (src.materials.asOf) dates.push(`Stock as at ${dated(src.materials.asOf)}.`);
    else if (src.materials.per.length) dates.push(`Stock dates differ by source: ${src.materials.per.map((x) => `${x.label} ${shortDated(x.date)}`).join(" · ")}.`);
    else if (src.materials.read) dates.push(`Read on ${dated(src.materials.read)}; the stock source records no as-at date.`);
  }
  if (sh && src.shortages.newest) dates.push(src.shortages.oldest && src.shortages.oldest !== src.shortages.newest ? `Shortage evidence refreshed ${shortDated(src.shortages.oldest)} to ${shortDated(src.shortages.newest)}.` : `Shortage evidence refreshed ${shortDated(src.shortages.newest)}.`);
  return { id: "materials", title: "Materials Inventory", marker: mk.materials, actionFirst: true, lead: m ? { label: "Stock value at known rates", value: inrWords(m.scope?.known_value) } : null, groups: [{ title: "Priority items", rows: act, urgent: true }, { title: "Stock position", rows: pos }], rows: [...act, ...pos], dates };
}

function financeCard(doc, mk) {
  if (!M.sec(doc, "finance")) return null;
  const f = M.dataOf(doc, "finance") ? M.financeVm(doc) : null;
  if (!f?.groups?.length) return { id: "finance", title: "Finance", note: "Outstanding balances are not available for this report." };
  const rows = f.groups.slice(0, 2).map((g) => row(/receiv|debtor/i.test(g.label) ? "Receivable from debtors" : /payab|creditor/i.test(g.label) ? "Payable to creditors" : g.label, inrWords(g.total)));
  const soon = M.placeholders(doc), fd = M.sourceDates(doc).finance;
  return { id: "finance", title: "Finance", marker: mk.finance, rows, note: soon.length ? "Collections, payments and realised profitability: coming soon." : "", dates: fd ? [`As at ${dated(fd)}.`] : [] };
}

export function briefingCards(doc) {
  const mk = M.managementMarkers(doc);
  return [salesCard(doc, mk), productionCard(doc, mk), fgCard(doc, mk), materialsCard(doc, mk), financeCard(doc, mk)].filter(Boolean);
}

// A restrained marker: a small drawn shape (no font glyph, so it survives the image export) and a short plain phrase.
const markerHtml = (m, cls, short = false) => (m ? `<span class="${cls} mk-${m.tone}" title="${esc(m.text)}"><i class="mk-i" aria-hidden="true"></i><span>${esc(short && m.short ? m.short : m.text)}</span></span>` : "");
const rowHtml = (r, cls) => `<div class="${[r.tone ? `${cls}-${r.tone}` : "", String(r.value ?? "").length > 22 ? `${cls}-long` : ""].filter(Boolean).join(" ")}"><dt>${esc(r.label)}</dt><dd>${esc(r.value)}${r.sub ? `<small>${esc(r.sub)}</small>` : ""}</dd></div>`;
const groupsHtml = (c, p, drop = () => false) => (c.groups || []).filter((g) => g.rows.some((r) => !drop(r))).map((g) => `<section class="${p}-grp${g.urgent ? ` ${p}-grp-act` : ""}"><h3>${esc(g.title)}</h3><dl class="${p}-rows">${g.rows.filter((r) => !drop(r)).map((r) => rowHtml(r, p)).join("")}</dl>${g.hint ? `<p class="${p}-hint">${esc(g.hint)}</p>` : ""}</section>`).join("");
const datesHtml = (c, cls) => (c.dates?.length ? `<p class="${cls}">${c.dates.map(esc).join(" ")}</p>` : "");

// ---- The infographic: a concise executive selection drawn from the same canonical model (the screen and the PDF keep every supporting figure) --------------
// Blocks: cells (a compact horizontal row of figures), rows (label and value), prio (a priority item with its operational significance), cap (a small caption).
const cell = (l, v, tone = "") => ({ l, v, tone });
function igPriorityFg(cr) {
  const c = cr.critical;
  if (!c) return null;
  const where = c.location ? String(c.location).replace(/_/g, " ") : null;
  const status = c.stock === 0 || (c.rule === "zero_demand_stock" && (c.stock === null || c.stock === 0)) ? "Out of stock" : c.cover != null ? `${fmtQty(c.cover)} months of cover` : c.stock != null ? `${fmtPkg(c.stock)} packages in stock` : "Low cover";
  const extra = c.stock !== 0 && c.cover != null && c.stock != null ? `${fmtPkg(c.stock)} in stock` : null;
  return { label: cr.ranked ? "Priority SKU" : "Listed SKU", name: c.name, line: [status, where, extra].filter(Boolean).join(" · ") };
}
export function infographicCards(doc) {
  const mk = M.managementMarkers(doc), k = doc.kind, n = { daily: "day", weekly: "week", monthly: "month" }[k], out = [];
  // Sales
  const sc = briefingCards(doc).find((c) => c.id === "sales");
  if (sc) {
    const g = (l) => sc.rows.find((r) => r.label === l);
    const lbl = { daily: ["Previous day", "Last year"], weekly: ["Previous week", "Last year"], monthly: ["Previous month", "Last year"] }[k];
    const prev = g({ daily: "Previous day", weekly: "Previous week", monthly: "Previous month" }[k]), yr = g({ daily: "Same day last year", weekly: "Same week last year", monthly: "Same month last year" }[k]), cum = g(k === "monthly" ? "Financial year to date" : "Month to date");
    const blocks = [], c1 = [prev && cell(lbl[0], prev.value), yr && cell(lbl[1], yr.value), cum && cell(k === "monthly" ? "Year to date" : "Month to date", cum.value)].filter(Boolean);
    if (c1.length) blocks.push({ type: "cells", items: c1 });
    const rows = ["Leading territory", "Leading product"].map(g).filter(Boolean);
    if (rows.length) blocks.push({ type: "rows", rows });
    const pk = g("Packages billed"), cu = g("Purchasing customers"), c2 = [pk && cell("Packages billed", pk.value), cu && cell("Purchasing customers", cu.value)].filter(Boolean);
    if (c2.length) blocks.push({ type: "cells", items: c2 });
    out.push({ id: "sales", title: sc.title, marker: mk.sales, lead: sc.lead, blocks, note: sc.note, dates: [] });
  }
  // Production
  const pw = M.productionView(doc);
  if (pw.known || pw.activity) {
    const blocks = [];
    if (pw.known) {
      const c1 = [cell("Past due", `${fmtInt(pw.pastDue)} of ${fmtInt(pw.inProcess)}`, pw.pastDue ? "warn" : "")];
      if (pw.pastDue > 0 && pw.shortage) c1.push(cell("Past due with RM shortage", fmtInt(pw.shortage.rm), pw.shortage.rm ? "warn" : ""), cell("Past due with PM shortage", fmtInt(pw.shortage.pm), pw.shortage.pm ? "warn" : ""));
      blocks.push({ type: "cells", items: c1 });
    }
    if (pw.activity) {
      const a = pw.activity, c2 = [];
      blocks.push({ type: "cap", text: `During ${noun(k)}` });
      blocks.push({ type: "rows", rows: [row("Bulk received", a.receipts.length ? a.receipts.map((x) => `${fmtQty(x.qty)} ${uom(x.uom)}`).join(" · ") : "none recorded")] });
      if (a.filled != null) c2.push(cell("Packages filled", fmtInt(a.filled)));
      if (a.transferred != null) c2.push(cell("Transferred to finished goods", fmtInt(a.transferred)));
      if (c2.length) blocks.push({ type: "cells", items: c2 });
    }
    out.push({ id: "production", title: "Production Performance", marker: mk.production, lead: pw.known ? { label: "Batches in process", value: fmtInt(pw.inProcess) } : null, blocks, dates: [] });
  }
  // Finished goods
  const fc = briefingCards(doc).find((c) => c.id === "fg");
  if (fc?.groups) {
    const cov = M.fgCoverage(doc), cr = M.fgCritical(doc), blocks = [];
    const pr = igPriorityFg(cr);
    if (pr) blocks.push({ type: "prio", ...pr });
    const items = [];
    if (cov) { if (cov.zero != null) items.push(cell("Zero stock", fmtInt(cov.zero), cov.zero ? "warn" : "")); if (cov.below1 != null) items.push(cell("Under 1 month", fmtInt(cov.below1), cov.below1 ? "warn" : "")); if (cov.negative) items.push(cell("Negative", fmtInt(cov.negative), "warn")); }
    if (cr.zeroDemand?.findings != null) items.push(cell("Stock-outs with demand", fmtInt(cr.zeroDemand.findings), cr.zeroDemand.findings ? "warn" : ""));
    if (items.length) blocks.push({ type: "cells", items });
    const pos = fc.groups[1]?.rows?.[0];
    if (pos) blocks.push({ type: "rows", rows: [row("SKUs with stock", pos.value)] });
    out.push({ id: "fg", title: fc.title, marker: mk.fg, lead: fc.lead && { label: "Stock value", value: fc.lead.value }, blocks, dates: fc.dates });
  } else if (fc) out.push({ id: "fg", title: fc.title, note: fc.note, blocks: [], dates: [] });
  // Materials
  const mc = briefingCards(doc).find((c) => c.id === "materials"), sh = M.shortageInsight(doc);
  if (mc?.groups) {
    const blocks = [];
    if (sh?.top && sh.lines) blocks.push({ type: "prio", label: "Priority material", name: sh.top.name, line: `${fmtInt(sh.top.batches)} batch${sh.top.batches === 1 ? "" : "es"} affected${sh.dueKnown ? ` · ${fmtInt(sh.top.dueBatches)} overdue` : ""}` });
    if (sh) {
      const items = [cell("Shortage lines", sh.lines === 0 && !sh.complete ? "not established" : sh.lines > 0 && !sh.complete ? `${fmtInt(sh.lines)} observed` : fmtInt(sh.lines), sh.lines ? "warn" : "")];
      if (sh.lines) items.push(cell("Materials short", fmtInt(sh.materials)), cell("Batches affected", fmtInt(sh.batches)));
      blocks.push({ type: "cells", items });
    }
    const sd = M.sourceDates(doc).materials, dates = sd.asOf ? [`Stock as at ${dated(sd.asOf)}.`] : sd.per.length ? ["Stock dates differ by source."] : sd.read ? [`Read on ${dated(sd.read)}.`] : [];
    out.push({ id: "materials", title: mc.title, marker: mk.materials, lead: mc.lead, blocks, dates });
  } else if (mc) out.push({ id: "materials", title: mc.title, note: mc.note, blocks: [], dates: [] });
  // Finance
  const nc = briefingCards(doc).find((c) => c.id === "finance");
  if (nc) out.push({ id: "finance", title: nc.title, marker: mk.finance, blocks: nc.rows?.length ? [{ type: "cells", items: nc.rows.map((r) => cell(r.label, r.value)) }] : [], note: nc.note, dates: nc.dates });
  return out;
}
const blockHtml = (b) => {
  if (b.type === "cells") return `<ul class="pb-cells">${b.items.map((c) => `<li${c.tone ? ` class="pb-cell-${c.tone}"` : ""}><span>${esc(c.l)}</span><b>${esc(c.v)}</b></li>`).join("")}</ul>`;
  if (b.type === "rows") return `<dl class="pb-rows">${b.rows.map((r) => rowHtml({ ...r, sub: "" }, "pb")).join("")}</dl>`;
  if (b.type === "prio") return `<div class="pb-prio"><span>${esc(b.label)}</span><b>${esc(b.name)}</b><em>${esc(b.line)}</em></div>`;
  if (b.type === "cap") return `<p class="pb-cap">${esc(b.text)}</p>`;
  return "";
};
export const cardHtml = (c) => {
  const lead = c.lead ? `<p class="pb-lead"><span>${esc(c.lead.label)}</span><b>${esc(c.lead.value)}</b></p>` : "";
  const blocks = (c.blocks || []).map(blockHtml).join("");
  const bottom = ["fg", "materials"].includes(c.id);
  return `<section class="pb-card pb-${c.id}"><header class="pb-ch"><h2><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[c.id]}</svg>${esc(c.title)}</h2>${markerHtml(c.marker, "pb-mk", true)}</header>${bottom ? `${blocks}${lead}` : `${lead}${blocks}`}${c.note ? `<p class="pb-note">${esc(c.note)}</p>` : ""}${datesHtml(c, "pb-asof")}</section>`;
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
  const pair = [by.fg, by.materials].filter(Boolean);
  const foot = footer ? `<footer class="pb-foot">Prepared ${esc(fmtInstant(doc.generated_at))}</footer>` : "";
  return `<div class="pr-card pr-brief ${cls}" data-card="infographic">${head}${by.sales ? cardHtml(by.sales) : ""}${by.production ? cardHtml(by.production) : ""}${pair.length ? `<div class="pb-pair">${pair.map(cardHtml).join("")}</div>` : ""}${by.finance ? cardHtml(by.finance) : ""}${foot}</div>`;
}

// ---- Narrative for the PDF dossier: plain sentences built only from the figures the server returned ------------------------------------
const rel = (a, b) => (Number(a) > Number(b) ? "higher than" : Number(a) < Number(b) ? "lower than" : "level with");
const periodWord = { daily: "the day", weekly: "the week", monthly: "the month" };
const prevWord = { daily: "the previous day", weekly: "the previous week", monthly: "the previous month" };
const yearWord = { daily: "the same day last year", weekly: "the same week last year", monthly: "the same month last year" };
export function narrative(doc) {
  const k = doc.kind, out = {};
  const t = M.dataOf(doc, "sales") ? M.salesTriple(doc, "sales") : null;
  if (t?.current?.amount != null) {
    const bits = [`Recorded sales for ${briefingDate(doc)} were ${inrWords(t.current.amount)}`];
    const cmps = [];
    if (t.previous?.amount != null) cmps.push(`${rel(t.current.amount, t.previous.amount)} ${prevWord[k]} (${inrWords(t.previous.amount)})`);
    if (t.prior?.amount != null) cmps.push(`${rel(t.current.amount, t.prior.amount)} ${yearWord[k]} (${inrWords(t.prior.amount)})`);
    let s = bits[0] + (cmps.length ? `, ${cmps.join(" and ")}` : "") + ".";
    const ck = k === "monthly" ? "sales_fytd" : "sales_mtd", t2 = M.dataOf(doc, ck) ? M.salesTriple(doc, ck) : null;
    if (t2?.current?.amount != null) s += ` ${k === "monthly" ? "The financial year to date stands at" : "The month to date stands at"} ${inrWords(t2.current.amount)}${t2.prior?.amount != null ? `, against ${inrWords(t2.prior.amount)} a year earlier` : ""}.`;
    const terr = M.dataOf(doc, "sales_territory") ? M.topByCurrent(M.rankRows(doc, "sales_territory").rows, 1)[0] : null;
    const prod = M.dataOf(doc, "sales_products") ? M.topByCurrent(M.rankRows(doc, "sales_products").rows, 1)[0] : null;
    if (terr) s += ` ${terr.label} was the leading territory (${inrWords(terr.current)}${terr.share != null ? `, ${fmtPct(terr.share)} of the total` : ""}).`;
    if (prod) s += ` The leading product was ${prod.label} (${inrWords(prod.current)}).`;
    const tc = M.dataOf(doc, "sales_territory") ? M.rankRows(doc, "sales_territory").totals?.cur : null;
    if (tc && (tc.billed != null || tc.actual != null)) s += ` The period carried ${tc.billed != null ? `${fmtPkg(tc.billed)} billed packages` : "no billed package count"}${tc.actual != null ? ` and ${fmtPkg(tc.actual)} actual packages` : ""} (counts of packs, not weight or volume)${tc.customers != null ? `, bought by ${fmtInt(tc.customers)} purchasing customers` : ""}.`;
    out.sales = s + " Sales are observed, mapped billed amounts.";
  }
  const pw = M.productionView(doc), p = M.planVm(doc);
  if (pw.activity || pw.known) {
    let s = "";
    if (pw.known) {
      s += `${fmtInt(pw.inProcess)} ${pw.inProcess === 1 ? "batch is" : "batches are"} currently in process${pw.pastDue ? `; ${fmtInt(pw.pastDue)} of them ${pw.pastDue === 1 ? "is" : "are"} past ${pw.pastDue === 1 ? "its" : "their"} due date` : ", none past their due date"}.`;
      if (pw.pastDue && pw.shortage) s += ` Of the past-due batches, ${fmtInt(pw.shortage.rm)} ${pw.shortage.rm === 1 ? "has" : "have"} a recorded raw-material shortage and ${fmtInt(pw.shortage.pm)} a recorded packing-material shortage (${fmtInt(pw.shortage.either)} with either); a batch short of both is in both counts.`;
    }
    if (pw.activity) {
      const b = [pw.activity.receipts.length ? `${pw.activity.receipts.map((r) => `${fmtQty(r.qty)} ${uom(r.uom)}`).join(", ")} of bulk was received` : "no bulk receipt was recorded"];
      if (pw.activity.filled != null) b.push(`${fmtInt(pw.activity.filled)} packages were filled`);
      if (pw.activity.transferred != null) b.push(`${fmtInt(pw.activity.transferred)} packages were transferred to finished goods`);
      s += ` During ${periodWord[k]}, ${b.join(", ")}.`;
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
    if (cr.critical) s += ` ${cr.ranked ? "The most critical item is" : "One listed stock-out with recorded demand is"} ${cr.critical.name}${cr.critical.location ? ` (${String(cr.critical.location).replace(/_/g, " ")})` : ""}.`;
    s += sd.asOf ? ` Stock as at ${fmtDate(sd.asOf)}.` : "";
    out.fg = s;
  }
  const m = M.dataOf(doc, "materials") ? M.inventoryVm(doc, "materials") : null, sh = M.shortageInsight(doc);
  if (m || sh) {
    let s = m ? `Materials stock is valued at ${inrWords(m.scope?.known_value)} at known rates; the stock report records ${fmtInt(m.scope?.rows)} material lines.` : "";
    if (sh) {
      s += ` ${fmtInt(sh.lines)} material-by-batch lines are physically short, covering ${fmtInt(sh.materials)} distinct materials and ${fmtInt(sh.batches)} distinct batches${sh.dueKnown ? `, ${fmtInt(sh.dueBatches)} of them past due` : ""}.`;
      if (sh.top) s += ` The material holding up the most batches is ${sh.top.name} (${fmtInt(sh.top.batches)}${sh.dueKnown ? `, ${fmtInt(sh.top.dueBatches)} past due` : ""}).`;
    }
    out.materials = s.trim();
  }
  const fin = M.dataOf(doc, "finance") ? M.financeVm(doc) : null;
  if (fin?.groups?.length) out.finance = fin.groups.slice(0, 2).map((g) => `${/receiv|debtor/i.test(g.label) ? "Debtors owe" : /payab|creditor/i.test(g.label) ? "The company owes creditors" : g.label + ":"} ${inrWords(g.total)} across ${fmtInt(g.parties)} parties; the oldest bill is ${fmtInt(g.oldest)} days old`).join(". ") + `. As at ${longDate(String(fin.asOf).slice(0, 10))}.`;
  return out;
}
