// Periodic Management Reporting — the executive briefing.
// A compact, plain-language one-page summary: one small card per Executive Intelligence lens (Sales Performance, Production Performance, Finished Goods,
// Materials Inventory, Finance). Management Alerts are deliberately not part of it. Every figure carries its description and unit; nothing here is
// derived beyond what the server returned. The same briefing is the WhatsApp infographic and the opening page of the PDF.
import { KINDS, fmtInt, fmtQty, fmtPct, fmtInstant, fmtDate, fmtDateShort, num } from "./periodic-reporting-contract.js?v=20261217-pr4";
import { esc } from "./periodic-reporting-charts.js?v=20261217-pr4";
import * as M from "./periodic-reporting-model.js?v=20261217-pr4";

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
const longDate = (s) => `${+s.slice(8, 10)} ${MONTHS_LONG[+s.slice(5, 7) - 1]} ${s.slice(0, 4)}`;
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
const row = (label, value, tone = "") => ({ label, value, tone });
const gap = (txt) => ({ gap: txt });

function salesCard(doc) {
  const k = doc.kind, noun = { daily: "day", weekly: "week", monthly: "month" }[k];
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
  const terr = M.dataOf(doc, "sales_territory") ? M.topByCurrent(M.rankRows(doc, "sales_territory").rows, 1)[0] : null;
  const prod = M.dataOf(doc, "sales_products") ? M.topByCurrent(M.rankRows(doc, "sales_products").rows, 1)[0] : null;
  if (terr) rows.push(row("Leading territory", `${terr.label} · ${inrWords(terr.current)}`));
  if (prod) rows.push(row("Leading product", `${prod.label} · ${inrWords(prod.current)}`));
  return { id: "sales", title: "Sales Performance", lead: { label: `Recorded sales value for the ${noun}`, value: t?.current?.amount != null ? inrWords(t.current.amount) : "not available" }, rows, note: M.isUnmapped(terr) ? M.UNMAPPED_TERRITORY_NOTE : "" };
}

function productionCard(doc) {
  const k = doc.kind, noun = { daily: "the day", weekly: "the week", monthly: "the month" }[k];
  const ps = M.prodSummary(doc, "production_summary"), pv = M.pipelineVm(doc), p = M.planVm(doc);
  if (!ps && !pv.rows?.length) return { id: "production", title: "Production Performance", note: "Production figures are not available for this report." };
  const rows = [];
  if (ps) {
    if (ps.receipts.length) rows.push(row(`Bulk received in ${noun}`, ps.receipts.map((r) => `${fmtQty(r.qty)} ${uom(r.uom)}`).join(" · ")));
    else rows.push(row(`Bulk received in ${noun}`, "none recorded"));
    if (ps.filling?.packs != null) rows.push(row("Packs filled", fmtInt(ps.filling.packs)));
    if (ps.transfer?.packs != null) rows.push(row("Packs transferred to finished goods", fmtInt(ps.transfer.packs)));
  }
  let lead = null;
  if (pv.rows?.length && pv.complete) {
    const inProc = pv.counts.find((c) => c.state === "WIP")?.n || 0;
    lead = { label: "Batches in process now", value: fmtInt(inProc) };
    if (pv.pastDue.length) rows.push(row("Of which past their due date", fmtInt(pv.pastDue.length), "warn"));
    const ds = M.dueShortage(doc);
    if (ds) { rows.push(row("Past due, short of raw material", fmtInt(ds.rm), ds.rm ? "warn" : "")); rows.push(row("Past due, short of packing material", fmtInt(ds.pm), ds.pm ? "warn" : "")); }
  }
  if (k !== "daily" && p.pct != null && p.applied != null) rows.push(row("Monthly plan batches with a recorded receipt", `${fmtInt(p.withReceipt)} of ${fmtInt(p.applied)} (${fmtPct(p.pct)})`));
  return { id: "production", title: "Production Performance", lead, rows };
}

function fgCard(doc) {
  if (!M.sec(doc, "finished_goods")) return null;
  const f = M.dataOf(doc, "finished_goods") ? M.inventoryVm(doc, "finished_goods") : null;
  if (!f) return { id: "fg", title: "Finished Goods", note: "Finished-goods stock is not available for this report." };
  const s = f.scope || {}, st = f.statuses || {};
  const rows = [];
  if (s.skus_with_stock != null && s.skus != null) rows.push(row("Items in stock", `${fmtInt(s.skus_with_stock)} of ${fmtInt(s.skus)}`));
  if (st.zero_stock_sku_count != null) rows.push(row("Items with no stock", fmtInt(st.zero_stock_sku_count), st.zero_stock_sku_count ? "warn" : ""));
  return { id: "fg", title: "Finished Goods", lead: { label: "Stock value", value: inrWords(s.stock_value?.overall) }, rows, asOf: f.reportDate || f.asOf };
}

function materialsCard(doc) {
  if (!M.sec(doc, "materials") && !M.sec(doc, "material_shortages")) return null;
  const m = M.dataOf(doc, "materials") ? M.inventoryVm(doc, "materials") : null, c = M.dataOf(doc, "material_shortages") ? M.constraintsVm(doc) : null;
  if (!m && !c?.matrix) return { id: "materials", title: "Materials Inventory", note: "Materials stock is not available for this report." };
  const rows = [];
  if (m?.scope?.rows != null) rows.push(row("Material lines in stock", fmtInt(m.scope.rows)));
  if (c?.matrix) { const n = c.matrix.PHYSICAL_SHORTAGE.RM + c.matrix.PHYSICAL_SHORTAGE.PM; rows.push(row("Lines short of physical stock", fmtInt(n), n ? "warn" : "")); }
  return { id: "materials", title: "Materials Inventory", lead: m ? { label: "Stock value at known rates", value: inrWords(m.scope?.known_value) } : null, rows, asOf: m?.reportDate || m?.asOf };
}

function financeCard(doc) {
  if (!M.sec(doc, "finance")) return null;
  const f = M.dataOf(doc, "finance") ? M.financeVm(doc) : null;
  if (!f?.groups?.length) return { id: "finance", title: "Finance", note: "Outstanding balances are not available for this report." };
  const rows = f.groups.slice(0, 2).map((g) => row(/receiv|debtor/i.test(g.label) ? "Receivable from debtors" : /payab|creditor/i.test(g.label) ? "Payable to creditors" : g.label, inrWords(g.total)));
  const soon = M.placeholders(doc);
  return { id: "finance", title: "Finance", rows, note: soon.length ? "Collections, payments and realised profitability: coming soon." : "", asOf: f.asOf };
}

export function briefingCards(doc) {
  return [salesCard(doc), productionCard(doc), fgCard(doc), materialsCard(doc), financeCard(doc)].filter(Boolean);
}

export const cardHtml = (c) => `<section class="pb-card pb-${c.id}"><h2><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[c.id]}</svg>${esc(c.title)}</h2>${c.lead ? `<p class="pb-lead"><span>${esc(c.lead.label)}</span><b>${esc(c.lead.value)}</b></p>` : ""}${c.rows?.length ? `<dl class="pb-rows">${c.rows.map((r) => `<div class="${r.tone ? `pb-${r.tone}` : ""}"><dt>${esc(r.label)}</dt><dd>${esc(r.value)}</dd></div>`).join("")}</dl>` : ""}${c.note ? `<p class="pb-note">${esc(c.note)}</p>` : ""}${c.asOf ? `<p class="pb-asof">As at ${esc(longDate(String(c.asOf).slice(0, 10)))}</p>` : ""}</section>`;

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
  const card = (c) => {
    if (!c) return "";
    const more = details[c.id] ? `<button type="button" class="ps-more" data-act="detail" data-d="${c.id}">Details<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>` : "";
    const note = c.note && !(c.id === "finance" && c.rows?.length) ? c.note : (c.id === "finance" ? c.note : "");
    return `<section class="ps-card ps-c-${c.id}"><header class="ps-ch"><h2><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[c.id]}</svg>${esc(c.title)}</h2>${more}</header><div class="ps-cb">${c.rows?.length ? `<dl class="ps-rows">${c.rows.filter((r) => !/^Leading (territory|product)$/.test(r.label)).map((r) => `<div class="${r.tone ? `ps-${r.tone}` : ""}"><dt>${esc(r.label)}</dt><dd>${esc(r.value)}</dd></div>`).join("")}</dl>` : ""}${note ? `<p class="ps-note">${esc(note)}</p>` : ""}</div></section>`;
  };
  return `${sum}<div class="ps-cards">${["sales", "production", "finance", "fg", "materials"].map((id) => card(by[id])).join("")}${extra}</div>`;
}

// The briefing as one self-contained block.
export function briefingHtml(doc, { header = true, footer = true, cls = "" } = {}) {
  const cards = briefingCards(doc), by = Object.fromEntries(cards.map((c) => [c.id, c]));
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
    out.sales = s + " Sales are observed, mapped billed amounts.";
  }
  const ps = M.prodSummary(doc, "production_summary"), pv = M.pipelineVm(doc), p = M.planVm(doc);
  if (ps || pv.rows?.length) {
    const b = [];
    if (ps) {
      b.push(ps.receipts.length ? `${ps.receipts.map((r) => `${fmtQty(r.qty)} ${uom(r.uom)}`).join(", ")} of bulk was received` : "no bulk receipt was recorded");
      if (ps.filling?.packs != null) b.push(`${fmtInt(ps.filling.packs)} packs were filled`);
      if (ps.transfer?.packs != null) b.push(`${fmtInt(ps.transfer.packs)} packs were transferred to finished goods`);
    }
    let s = b.length ? `In ${periodWord[k]}, ${b.join(", ")}.` : "";
    if (pv.rows?.length && pv.complete) { const n = pv.counts.find((c) => c.state === "WIP")?.n || 0; s += ` ${fmtInt(n)} batches are in process now${pv.pastDue.length ? `; ${fmtInt(pv.pastDue.length)} of them are past their due date` : ", none past their due date"}.`; }
    if (k !== "daily" && p.pct != null && p.applied != null) s += ` Of ${fmtInt(p.applied)} batches in the approved monthly plan, ${fmtInt(p.withReceipt)} (${fmtPct(p.pct)}) have a recorded receipt; a receipt does not by itself show a batch is complete.`;
    out.production = s.trim();
  }
  const f = M.dataOf(doc, "finished_goods") ? M.inventoryVm(doc, "finished_goods") : null;
  if (f) { const sc = f.scope || {}, st = f.statuses || {}; out.fg = `Finished-goods stock is valued at ${inrWords(sc.stock_value?.overall)}${sc.skus != null ? `; ${fmtInt(sc.skus_with_stock)} of ${fmtInt(sc.skus)} items are in stock` : ""}${st.zero_stock_sku_count != null ? `, and ${fmtInt(st.zero_stock_sku_count)} items have no stock` : ""}.`; }
  const m = M.dataOf(doc, "materials") ? M.inventoryVm(doc, "materials") : null, c = M.dataOf(doc, "material_shortages") ? M.constraintsVm(doc) : null;
  if (m || c?.matrix) {
    let s = m ? `Materials stock is valued at ${inrWords(m.scope?.known_value)} at known rates across ${fmtInt(m.scope?.rows)} lines.` : "";
    if (c?.matrix) { const n = c.matrix.PHYSICAL_SHORTAGE.RM + c.matrix.PHYSICAL_SHORTAGE.PM; s += ` ${fmtInt(n)} material lines are short of physical stock.`; }
    out.materials = s.trim();
  }
  const fin = M.dataOf(doc, "finance") ? M.financeVm(doc) : null;
  if (fin?.groups?.length) out.finance = fin.groups.slice(0, 2).map((g) => `${/receiv|debtor/i.test(g.label) ? "Debtors owe" : /payab|creditor/i.test(g.label) ? "The company owes creditors" : g.label + ":"} ${inrWords(g.total)} across ${fmtInt(g.parties)} parties; the oldest bill is ${fmtInt(g.oldest)} days old`).join(". ") + `, as at ${fmtDate(fin.asOf)}.`;
  return out;
}
