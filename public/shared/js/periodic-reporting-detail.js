// Periodic Management Reporting — the "More detail" overlay of each on-screen card.
// Compact ERP tables and plain figures only (no charts, no tiles). Every number is a server figure; nothing is derived beyond shares the server returned.
import { KINDS, fmtInt, fmtQty, fmtPct, fmtDate, fmtDateShort, periodLabel } from "./periodic-reporting-contract.js?v=20261217-pr4";
import { esc } from "./periodic-reporting-charts.js?v=20261217-pr4";
import * as M from "./periodic-reporting-model.js?v=20261217-pr4";
import { inrWords, STAGE_LABEL } from "./periodic-reporting-brief.js?v=20261217-pr4";
import { alertsViewModel } from "./executive-intelligence-model.js?ei-r8=24";
import { alertsPresentation, STATUS_TEXT } from "./ei-alerts-model.js?ei-r8=24";

const uom = (u) => ({ Kg: "kg", L: "litres", Nos: "nos" }[u] || u);
const money = (v) => (v === null || v === undefined ? "n/a" : inrWords(v));
// A table: head cells ["Label", {h:"Amount", n:1}], body rows of cell strings (already escaped).
const table = (cols, rows, cap = "") => `<div class="ps-tw">${cap ? `<h3>${esc(cap)}</h3>` : ""}<table class="ps-tb"><thead><tr>${cols.map((c) => `<th${c.n ? ' class="n"' : ""}>${esc(c.h ?? c)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td${cols[i]?.n ? ' class="n"' : ""}>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
const kv = (rows, cap = "") => `<div class="ps-tw">${cap ? `<h3>${esc(cap)}</h3>` : ""}<dl class="ps-kv">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join("")}</dl></div>`;
const note = (t) => `<p class="ps-fn">${esc(t)}</p>`;

function sales(doc) {
  const k = doc.kind, out = [];
  const t = M.salesTriple(doc, "sales");
  const labs = { daily: ["The day", "Previous day", "Same day last year"], weekly: ["The week", "Previous week", "Same week last year"], monthly: ["The month", "Previous month", "Same month last year"] }[k];
  if (t) out.push(kv([[labs[0], esc(money(t.current?.amount))], [labs[1], esc(money(t.previous?.amount))], [labs[2], esc(money(t.prior?.amount))]], "Comparison"));
  const cumKey = k === "monthly" ? "sales_fytd" : "sales_mtd";
  const t2 = M.dataOf(doc, cumKey) ? M.salesTriple(doc, cumKey) : null;
  if (t2) out.push(kv([[k === "monthly" ? "Financial year to date" : "Month to date", esc(money(t2.current?.amount))], ["Same period last year", esc(money(t2.prior?.amount))]], "Cumulative"));
  const wide = [];
  const terr = M.dataOf(doc, "sales_territory") ? M.topByCurrent(M.rankRows(doc, "sales_territory").rows, 8) : [];
  const prod = M.dataOf(doc, "sales_products") ? M.topByCurrent(M.rankRows(doc, "sales_products").rows, 8) : [];
  if (terr.length) wide.push(table(["Territory", { h: "Sales value", n: 1 }, { h: "Share", n: 1 }], terr.map((x) => [esc(x.label), esc(money(x.current)), x.share != null ? esc(fmtPct(x.share)) : "—"]), "By territory"));
  if (prod.length) wide.push(table(["Product", { h: "Sales value", n: 1 }, { h: "Share", n: 1 }], prod.map((x) => [esc(x.label), esc(money(x.current)), x.share != null ? esc(fmtPct(x.share)) : "—"]), "By product"));
  if (k === "weekly" && M.dataOf(doc, "sales_daily")) {
    const r = M.salesDaily(doc);
    wide.push(table(["Day", { h: "Sales value", n: 1 }], r.map((x) => [esc(fmtDate(x.from)), esc(money(x.amount))]), "By day"));
  }
  return { title: "Sales Performance", sub: "Observed, mapped billed amounts", body: out.join("") + (wide.length ? `<div class="ps-two">${wide.join("")}</div>` : ""), fine: "Sales are observed, mapped billed amounts; comparisons are as reported by the source and are not a certified measure." };
}

function production(doc) {
  const k = doc.kind, noun = { daily: "the day", weekly: "the week", monthly: "the month" }[k], out = [];
  const ps = M.prodSummary(doc, "production_summary"), pv = M.pipelineVm(doc), p = M.planVm(doc);
  if (ps) out.push(kv([[`Bulk received in ${noun}`, ps.receipts.length ? ps.receipts.map((r) => `${esc(fmtQty(r.qty))} ${esc(uom(r.uom))}`).join(" · ") : "none recorded"], ["Packs filled", esc(fmtInt(ps.filling?.packs))], ["Packs transferred to finished goods", esc(fmtInt(ps.transfer?.packs))]], "Output"));
  const wide = [];
  if (pv.rows?.length) {
    const c = pv.counts.filter((x) => x.n > 0);
    wide.push(table(["Where the batch stands now", { h: "Batches", n: 1 }], c.map((x) => [esc(STAGE_LABEL[x.state] || x.label), esc(fmtInt(x.n))]), "Batches by stage"));
    if (pv.pastDue.length) wide.push(kv([["Batches in process past their due date", esc(fmtInt(pv.pastDue.length))], ...(M.dueShortage(doc) ? [["Of which short of raw material", esc(fmtInt(M.dueShortage(doc).rm))], ["Of which short of packing material", esc(fmtInt(M.dueShortage(doc).pm))]] : []), ["Oldest", `${esc(pv.pastDue[0].product)} · ${esc(pv.pastDue[0].batch)}, ${esc(fmtInt(pv.pastDue[0].days ?? pv.pastDue[0].d))} days`]], "Past due"));
  }
  if (k !== "daily" && p.pct !== undefined && p.applied !== undefined) wide.push(kv([["Plan batches", esc(fmtInt(p.applied))], ["With a recorded receipt", `${esc(fmtInt(p.withReceipt))}${p.pct != null ? ` (${esc(fmtPct(p.pct))})` : ""}`], ...(p.through ? [["Read through", esc(fmtDateShort(p.through))]] : [])], "Monthly plan"));
  const fy = k === "monthly" ? M.prodSummary(doc, "production_fytd") : null;
  if (fy) wide.push(kv([["Bulk received", fy.receipts.length ? fy.receipts.map((r) => `${esc(fmtQty(r.qty))} ${esc(uom(r.uom))}`).join(" · ") : "none recorded"], ["Packs filled", esc(fmtInt(fy.filling?.packs))], ["Packs transferred to finished goods", esc(fmtInt(fy.transfer?.packs))]], "Financial year to date"));
  return { title: "Production Performance", sub: "Recorded receipts, filling and transfers; batches as read now", body: out.join("") + (wide.length ? `<div class="ps-two">${wide.join("")}</div>` : ""), fine: "A recorded receipt is not evidence that a batch is complete." };
}

function fg(doc) {
  const f = M.dataOf(doc, "finished_goods") ? M.inventoryVm(doc, "finished_goods") : null;
  if (!f) return { title: "Finished Goods", sub: "", body: "" };
  const s = f.scope || {}, st = f.statuses || {};
  const rest = s.skus !== undefined && st.zero_stock_sku_count !== undefined ? s.skus - (st.zero_stock_sku_count + st.below_1_month_cover_count + st.above_6_month_cover_count) : null;
  const rows = [["Items in stock", `${esc(fmtInt(s.skus_with_stock))} of ${esc(fmtInt(s.skus))}`], ["Stock value", esc(money(s.stock_value?.overall))]];
  const cover = f.statuses ? table(["Stock cover", { h: "Items", n: 1 }], [["No stock", fmtInt(st.zero_stock_sku_count)], ["Under 1 month of cover", fmtInt(st.below_1_month_cover_count)], ["Over 6 months of cover", fmtInt(st.above_6_month_cover_count)], ...(rest > 0 ? [["Other", fmtInt(rest)]] : [])].map((r) => [esc(r[0]), esc(r[1])]), "Items by stock cover") : "";
  return { title: "Finished Goods", sub: `Position at ${fmtDate(f.reportDate || f.asOf)}`, body: `<div class="ps-two">${kv(rows, "Position")}${cover}</div>`, fine: "" };
}

function materials(doc) {
  const out = [];
  const m = M.dataOf(doc, "materials") ? M.inventoryVm(doc, "materials") : null;
  if (m) {
    const s = m.scope || {}, cats = (m.categories || []).filter((c) => Number(c.known_value) > 0);
    out.push(`<div class="ps-two">${kv([["Stock value at known rates", esc(money(s.known_value))], ["Material lines in stock", esc(fmtInt(s.rows))], ["Lines without a usable rate", esc(fmtInt(s.no_usable_rate))]], "Position")}${cats.length ? table(["Material class", { h: "Stock value", n: 1 }], cats.map((c) => [esc(c.label || c.code), esc(money(c.known_value))]), "By class") : ""}</div>`);
  }
  if (M.dataOf(doc, "material_shortages")) {
    const c = M.constraintsVm(doc);
    if (c.matrix) {
      const rows = M.ASSESSMENTS.map(([k, l]) => [l, c.matrix[k].RM, c.matrix[k].PM]).filter((r) => r[1] + r[2] > 0);
      const phys = c.rows.filter((r) => r.assessment === "PHYSICAL_SHORTAGE").sort((a, b) => Number(b.shortage) - Number(a.shortage)).slice(0, 5);
      out.push(`<div class="ps-two">${rows.length ? table(["What holds manufacturing back", { h: "Raw material lines", n: 1 }, { h: "Packing material lines", n: 1 }], rows.map((r) => [esc(r[0]), esc(fmtInt(r[1])), esc(fmtInt(r[2]))]), "Manufacturing constraints") : `<p class="ps-fn">No qualified material constraint lines.</p>`}${phys.length ? table(["Largest physical shortages"], phys.map((r) => [esc(r.material)]), "Largest physical shortages") : ""}</div>`);
    }
  }
  return { title: "Materials Inventory", sub: "Latest position and what holds manufacturing back", body: out.join(""), fine: "Quantities are in each material's own units (in the annexure); they are never added across materials." };
}

function finance(doc) {
  const out = [];
  const f = M.dataOf(doc, "finance") ? M.financeVm(doc) : null;
  if (f?.groups?.length) {
    const labs = M.bandLabels(f.bounds);
    const cols = ["Days outstanding", ...f.groups.slice(0, 3).map((g) => ({ h: g.label, n: 1 }))];
    const rows = labs.map((l, i) => [esc(`${l} days`), ...f.groups.slice(0, 3).map((g) => esc(g.buckets[i] === null || g.buckets[i] === undefined ? "n/a" : money(g.buckets[i])))]);
    rows.push([`<b>Total</b>`, ...f.groups.slice(0, 3).map((g) => `<b>${esc(money(g.total))}</b>`)]);
    rows.push(["Parties", ...f.groups.slice(0, 3).map((g) => esc(fmtInt(g.parties)))]);
    rows.push(["Oldest balance, days", ...f.groups.slice(0, 3).map((g) => esc(fmtInt(g.oldest)))]);
    out.push(table(cols, rows, `Outstanding by bill-date age, at ${fmtDate(f.asOf)}`));
  }
  const proc = M.dataOf(doc, "procurement") ? M.procurementVm(doc) : null;
  const side = [];
  if (proc?.rows?.length) side.push(kv([["Observed purchase vouchers", esc(money(proc.total))], ["Parties", esc(fmtInt(proc.rows.length))]], "Purchases in the period"));
  if (doc.kind === "monthly" && M.dataOf(doc, "kyc")) {
    const d = M.kycVm(doc), s = d.summary || d.counts || {};
    const e = Object.entries(s).filter(([, v]) => v !== null && v !== "" && !Number.isNaN(Number(v))).slice(0, 6);
    if (e.length) side.push(kv(e.map(([k2, v]) => [k2.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()), esc(fmtInt(v))]), "Debtor KYC"));
  }
  const soon = M.placeholders(doc);
  if (soon.length) side.push(kv(soon.map((i) => [{ collections: "Collections", payments: "Payments", profitability: "Realised profitability" }[i.key] || i.key, "Coming soon"]), "Planned"));
  if (side.length) out.push(`<div class="ps-two">${side.join("")}</div>`);
  return { title: "Finance", sub: "Outstanding position, purchases and planned integrations", body: out.join(""), fine: "" };
}

function alerts(doc) {
  const s = M.sec(doc, "alerts");
  const vm = s ? alertsViewModel({ status: "ok", data: s.data }) : null;
  if (!vm || vm.state !== "ok") return { title: "Management Alerts", sub: "", body: "" };
  const p = alertsPresentation(vm);
  const rows = p.items.map((i) => [i.rank === null ? "—" : esc(fmtInt(i.rank)), esc(i.areaLabel), esc(i.title), `${esc(i.figure.text)}${i.denominator && /d/.test(i.figure.text) ? ` of ${esc(fmtInt(i.denominator))}` : ""}`, esc(STATUS_TEXT[i.status]?.label || i.status || "")]);
  return { title: "Management Alerts", sub: "Every published assessment, in the server's rank order", body: table([{ h: "Rank", n: 1 }, "Area", "Assessment", { h: "Result", n: 1 }, "Status"], rows), fine: "Informational only." };
}

const BUILD = { sales, production, fg, materials, finance, alerts };
export const DETAIL_IDS = Object.keys(BUILD);
export function detailHtml(doc, id) {
  const b = BUILD[id]?.(doc);
  if (!b || !b.body) return "";
  return `<div class="ps-ov" data-act="ov-close"><section class="ps-dlg" role="dialog" aria-modal="true" aria-label="${esc(b.title)} detail" tabindex="-1"><header class="ps-dh"><div><h2>${esc(b.title)}</h2><p>${esc(KINDS[doc.kind]?.short || "")} · ${esc(periodLabel(doc.kind, doc.to))}${b.sub ? ` · ${esc(b.sub)}` : ""}</p></div><button type="button" class="pr-btn pr-ic" data-act="ov-close" data-ov-x="1" aria-label="Close" title="Close"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg><span class="pr-bl">Close</span></button></header><div class="ps-db">${b.body}${b.fine ? note(b.fine) : ""}</div></section></div>`;
}
