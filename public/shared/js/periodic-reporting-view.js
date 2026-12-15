// Periodic Management Reporting — management report composition (daily, weekly, monthly).
// Builds HTML strings from a document of sections (live preview or frozen). One composition feeds three outputs:
// the screen/A4 report, the portrait share cards and the annexures. It displays server figures; it derives none.
import { KINDS, SECTION_LABELS, CHAPTERS, hasPayload, statusInfo, reasonLabel, scopeLabel, fmtDate, fmtDateShort, fmtInstant, fmtInt, fmtQty, fmtPct, fmtInr, fmtInrFull, fmtDec, periodLabel, num, NO_PAYLOAD, fiscalLabel } from "./periodic-reporting-contract.js?v=20261217-pr3";
import { esc, chip, compare3, rankBars, stackBar, ring, columns, bullet, heat, TONES, MOTIF } from "./periodic-reporting-charts.js?v=20261217-pr3";
import * as M from "./periodic-reporting-model.js?v=20261217-pr3";
import { yieldText, pipelineTotals, exceptionReason, humanise, pipelineStateLabel, evidenceLabel, measureLabel } from "./ei-production-model.js?ei-r8=23";
import { alertsViewModel } from "./executive-intelligence-model.js?ei-r8=23";
import { alertsPresentation, STATUS_TEXT } from "./ei-alerts-model.js?ei-r8=23";

const TOP = { sales: 8, products: 8, skus: 8, batches: 10, filling: 10 };

// ---- panel scaffolding -------------------------------------------------------------------------------------------------------------
function qualLine(doc, keys) {
  const items = keys.map((k) => ({ k, s: M.sec(doc, k) })).filter((x) => x.s);
  if (!items.length) return "";
  return `<footer class="pr-qual">${items.map(({ k, s }) => {
    const info = statusInfo(s.status);
    const dates = s.from || s.to ? (s.from === s.to ? fmtDate(s.to) : `${fmtDateShort(s.from)} – ${fmtDate(s.to)}`) : "";
    return `<span class="pr-q"><span class="pr-chip pr-t-${info.tone}">${esc(info.label)}</span><span class="pr-q-t">${esc(SECTION_LABELS[k] || k)}${s.scope ? ` · ${esc(scopeLabel(s.scope))}` : ""}${dates ? ` · ${esc(dates)}` : ""}${s.reason && s.status !== "COMING_SOON" ? ` · ${esc(reasonLabel(s.reason))}` : ""}</span></span>`;
  }).join("")}</footer>`;
}
// Replacement body for a section that has no payload. `null` = the panel has real content.
export function stateBody(doc, key, ctx) {
  const s = M.sec(doc, key);
  if (!s) return ctx?.loading?.has(key) ? `<div class="pr-skel" aria-busy="true"><i></i><i></i><i></i></div>` : ctx?.live ? `<p class="pr-state pr-state-idle">Not loaded yet.</p>` : `<p class="pr-state pr-state-idle">Not included in this document.</p>`;
  if (s.status === "COMING_SOON") return `<p class="pr-state pr-state-soon"><span class="pr-soon-dot"></span>Coming soon</p>`;
  if (s.status === "WITHHELD") return `<p class="pr-state pr-state-withheld">Withheld · restricted by permissions</p>`;
  if (s.status === "UNAVAILABLE") return `<p class="pr-state pr-state-unavail"><b>Unavailable.</b> ${esc(reasonLabel(s.reason) || "The source cannot provide qualified information.")}${s.source ? ` <span class="pr-src">Source: ${esc(s.source)}</span>` : ""}</p>`;
  if (s.status === "NOT_APPLICABLE") return `<p class="pr-state pr-state-na">Not applicable to this report.</p>`;
  if (!hasPayload(s)) return `<p class="pr-state pr-state-unavail"><b>Unavailable.</b> No evidence was returned.</p>`;
  return null;
}
const partialNote = (doc, key, ctx) => { const s = M.sec(doc, key); return ctx?.live && s?.data?.has_more === true ? `<p class="pr-note pr-note-warn">Preview shows the first ${fmtInt(s.data.rows?.length)} of ${fmtInt(s.data.total_rows ?? s.data.total)} rows. Totals and counts below cover the rows loaded only. The frozen document is complete.</p>` : ""; };

function panel(id, title, body, { keys = [], doc, wide = false, kicker = "", note = "", tone = "" } = {}) {
  return `<section class="pr-panel${wide ? " pr-wide" : ""}${tone ? ` pr-panel-${tone}` : ""}" data-panel="${esc(id)}"><header class="pr-ph">${kicker ? `<span class="pr-pk">${esc(kicker)}</span>` : ""}<h3>${esc(title)}</h3></header><div class="pr-pb">${body}</div>${note ? `<p class="pr-note">${note}</p>` : ""}${qualLine(doc, keys)}</section>`;
}
// Whole-panel gate: when the primary section has no payload, the panel shows only its state.
function gated(doc, ctx, id, title, primary, keys, build, opts = {}) {
  const st = stateBody(doc, primary, ctx);
  if (M.sec(doc, primary)?.status === "NOT_APPLICABLE") return "";
  return panel(id, title, st ?? build(), { keys, doc, ...opts });
}

// ---- KPI tiles ----------------------------------------------------------------------------------------------------------------------
const tile = ({ label, value, unit = "", sub = "", tone = "green", extra = "", state = "" }) => `<article class="pr-kpi pr-kpi-${tone}"><span class="pr-kpi-l">${esc(label)}</span><span class="pr-kpi-v">${value}${unit ? `<small>${esc(unit)}</small>` : ""}</span>${sub ? `<span class="pr-kpi-s">${sub}</span>` : ""}${extra}${state ? `<span class="pr-kpi-st">${state}</span>` : ""}</article>`;
const na = (txt = "n/a") => `<em class="pr-na">${esc(txt)}</em>`;

function kpis(doc, ctx) {
  const out = [];
  const st = M.salesTriple(doc, "sales");
  const ss = M.sec(doc, "sales");
  if (st?.current) {
    out.push(tile({ label: "Sales · observed mapped", value: st.current.amount === null ? na("unavailable") : esc(fmtInr(st.current.amount)), tone: "green",
      sub: `${st.previous ? `Prev ${esc(fmtInr(st.previous.amount))}` : ""}${st.prior ? ` · Yr-ago ${esc(fmtInr(st.prior.amount))}` : ""}`, state: `<span class="pr-chip pr-t-partial">Growth not certified</span>` }));
  } else out.push(tile({ label: "Sales · observed mapped", value: na(statusInfo(ss?.status || "UNAVAILABLE").label.toLowerCase()), tone: "grey" }));
  const ps = M.prodSummary(doc, "production_summary");
  if (ps) {
    out.push(tile({ label: "Bulk received into stock", value: ps.receipts.length ? "" : na("none recorded"), tone: "teal",
      extra: ps.receipts.length ? `<ul class="pr-kpi-uoms">${ps.receipts.map((r) => `<li><b>${esc(fmtQty(r.qty))}</b> ${esc(r.uom)}<span>${fmtInt(r.batches)} batches</span></li>`).join("")}</ul>` : "", sub: ps.receipts.length ? "Recorded receipts · units never added" : "" }));
    out.push(tile({ label: "Filling & FG transfers", value: ps.filling ? esc(fmtInt(ps.filling.packs)) : na(), unit: ps.filling ? "packs filled" : "", tone: "blue", sub: ps.transfer ? `<b>${esc(fmtInt(ps.transfer.packs))}</b> packs transferred to FG` : "" }));
  } else out.push(tile({ label: "Production", value: na(statusInfo(M.sec(doc, "production_summary")?.status || "UNAVAILABLE").label.toLowerCase()), tone: "grey" }));
  const pl = M.planVm(doc);
  if (pl.pct !== undefined && pl.applied !== undefined) {
    out.push(tile({ label: "Approved plan · observed receipt", value: pl.pct === null ? na() : esc(fmtPct(pl.pct)), tone: "amber", sub: pl.applied !== null ? `${esc(fmtInt(pl.withReceipt))} of ${esc(fmtInt(pl.applied))} applied batches` : "", state: `<span class="pr-chip pr-t-partial">Receipt ≠ completion</span>` }));
  } else out.push(tile({ label: "Approved plan · observed receipt", value: na(statusInfo(pl.state).label.toLowerCase()), tone: "grey" }));
  const pv = M.pipelineVm(doc);
  if (pv.rows.length) {
    const c = Object.fromEntries(pv.counts.map((x) => [x.state, x.n]));
    out.push(tile({ label: "Work in process", value: pv.complete ? esc(fmtInt(c.WIP || 0)) : na("partial"), unit: pv.complete ? "batches" : "", tone: "amber", sub: pv.complete ? `<b>${esc(fmtInt(pv.pastDue.length))}</b> past due · ${esc(fmtInt(c.NOT_INITIATED || 0))} not initiated` : "Preview rows only" }));
  }
  const cv = M.constraintsVm(doc);
  if (cv.matrix) {
    const ph = cv.matrix.PHYSICAL_SHORTAGE, ip = cv.matrix.ISSUE_PENDING_STOCK_AVAILABLE;
    out.push(tile({ label: "Manufacturing constraints", value: esc(fmtInt(ph.RM + ph.PM)), unit: "physical-shortage lines", tone: "rust", sub: `<b>${esc(fmtInt(ip.RM + ip.PM))}</b> lines: issue pending, stock available` }));
  }
  return `<div class="pr-kpis">${out.join("")}</div>`;
}

// ---- masthead ------------------------------------------------------------------------------------------------------------------------
export function masthead(doc, ctx = {}) {
  const k = KINDS[doc.kind] || KINDS.daily;
  const frozen = doc.generation_state === "FROZEN";
  const pub = doc.publication_state === "PUBLISHED";
  return `<header class="pr-mast"><div class="pr-mast-art">${MOTIF}</div>
    <div class="pr-mast-top"><span class="pr-brand">SASV <i></i> PRODUCTION</span><span class="pr-mast-kick">${esc(k.cadence)} performance publication</span></div>
    <h1>${esc(k.title)}</h1>
    <div class="pr-mast-period">${esc(periodLabel(doc.kind, doc.to))}</div>
    <div class="pr-mast-sub">${doc.kind === "daily" ? `${esc(["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][new Date(doc.to + "T00:00:00Z").getUTCDay()])} · ${esc(fiscalLabel(doc.to))}` : `${esc(fiscalLabel(doc.to))} · ${esc(fmtDate(doc.from))} to ${esc(fmtDate(doc.to))}`}</div>
    <div class="pr-mast-chips">${frozen ? chip("Frozen snapshot", "certified") : chip("Live preview · not issued", "partial")}${frozen ? (pub ? chip(`Published ${fmtInstant(doc.published_at)}`, "certified") : chip("Draft · unpublished", "provisional")) : ""}<span class="pr-mast-id">${esc(doc.report_id || "")}</span></div>
    <div class="pr-mast-for">Issued by Production for Management · Finance · Marketing · Production · Materials</div></header>`;
}

// ---- Sales ---------------------------------------------------------------------------------------------------------------------------
function salesHeadline(doc, ctx) {
  const k = doc.kind;
  return gated(doc, ctx, "sales-headline", "Sales — observed mapped amounts", "sales", ["sales", k === "monthly" ? "sales_fytd" : "sales_mtd"], () => {
    const t = M.salesTriple(doc, "sales");
    const lab = k === "daily" ? ["The day", "Previous day", "Same day last year"] : k === "weekly" ? ["The week", "Previous week", "Same week last year"] : ["The month", "Previous month", "Same month last year"];
    let b = `<div class="pr-two"><div><span class="pr-sub">${esc(periodLabel(k, doc.to))}</span>${compare3([t.current?.amount ?? null, t.previous?.amount ?? null, t.prior?.amount ?? null], (v) => fmtInr(v), { labels: lab })}</div>`;
    const secKey = k === "monthly" ? "sales_fytd" : "sales_mtd";
    const t2 = M.salesTriple(doc, secKey);
    const sb = stateBody(doc, secKey, ctx);
    if (t2 && !sb) {
      const lab2 = k === "monthly" ? [fiscalLabel(doc.to) + " to date", "", `${fiscalLabel(`${+doc.to.slice(0, 4) - 1}${doc.to.slice(4)}`)} same period`] : ["Month to date", "Previous month, same days", "Last year, same month"];
      b += `<div><span class="pr-sub">${k === "monthly" ? "Financial year to date" : "Month to date"}</span>${k === "monthly" ? compare3([t2.current?.amount ?? null, t2.prior?.amount ?? null], (v) => fmtInr(v), { labels: [lab2[0], lab2[2]] }) : compare3([t2.current?.amount ?? null, t2.previous?.amount ?? null, t2.prior?.amount ?? null], (v) => fmtInr(v), { labels: lab2 })}</div>`;
    } else if (sb) b += `<div>${sb}</div>`;
    b += `</div>`;
    return b + `<p class="pr-note">Observed mapped billed amounts. Growth is not certified and is not calculated here.</p>`;
  }, { wide: true, kicker: "Sales" });
}
function salesDaily(doc, ctx) {
  if (doc.kind !== "weekly") return "";
  return gated(doc, ctx, "sales-daily", "Sales by day of the week", "sales_daily", ["sales_daily"], () => {
    const rows = M.salesDaily(doc);
    const days = rows.map((r) => ({ label: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][(new Date(`${r.from}T00:00:00Z`).getUTCDay() + 6) % 7], value: r.amount, hl: false }));
    return columns(days, { fmt: (v) => fmtInr(v) , tone: "green" }) + `<p class="pr-note">Observed mapped amounts; a day without observation is hollow, not zero.</p>`;
  }, { kicker: "Sales" });
}
function rankPanel(doc, ctx, id, title, key, noun, n, wide) {
  return gated(doc, ctx, id, title, key, [key], () => {
    const r = M.rankRows(doc, key);
    if (!r.rows.length) return `<p class="pr-state pr-state-unavail">No rows returned for this period.</p>`;
    const top = M.topByCurrent(r.rows, n);
    const g = (x) => (x.gYa !== null ? `<span class="pr-gchip ${x.gYa >= 0 ? "up" : "down"}">${x.gYa >= 0 ? "▲" : "▼"} ${esc(fmtPct(Math.abs(x.gYa)))} vs yr-ago</span>` : x.gPre !== null ? `<span class="pr-gchip ${x.gPre >= 0 ? "up" : "down"}">${x.gPre >= 0 ? "▲" : "▼"} ${esc(fmtPct(Math.abs(x.gPre)))} vs prev</span>` : "");
    return partialNote(doc, key, ctx) + rankBars(top.map((x) => ({ label: x.label, value: x.current, text: `${fmtInr(x.current)}${x.share !== null ? ` · ${fmtPct(x.share)}` : ""}`, chips: g(x) })), { tone: key === "sales_territory" ? "green" : key === "sales_products" ? "teal" : "blue" })
      + `<p class="pr-note">Top ${top.length} of ${fmtInt(r.total ?? r.rows.length)} ${esc(noun)} by observed sales. Shares and growth are the server's figures; the complete list is in the annexure.</p>`;
  }, { wide, kicker: "Sales" });
}

// ---- Production ----------------------------------------------------------------------------------------------------------------------
function prodReceipts(doc, ctx) {
  const k = doc.kind;
  return gated(doc, ctx, "prod-receipts", "Bulk manufacturing receipts by unit", "production_summary", ["production_summary", "production_previous", ...(k === "monthly" ? ["production_prior_year"] : [])], () => {
    const cur = M.prodSummary(doc, "production_summary"), prev = M.prodSummary(doc, "production_previous"), py = M.prodSummary(doc, "production_prior_year");
    const uoms = [...new Set([cur, prev, py].filter(Boolean).flatMap((s) => s.receipts.map((r) => r.uom)))];
    if (!uoms.length) return `<p class="pr-state pr-state-unavail">No bulk receipts recorded in this period.</p>`;
    const q = (s, u) => { const r = s?.receipts.find((x) => x.uom === u); return r ? r.qty : s ? null : null; };
    const lab = k === "daily" ? ["Day", "Previous day", "Yr-ago"] : k === "weekly" ? ["Week", "Previous week", "Yr-ago"] : ["Month", "Previous month", "Same month LY"];
    return `<div class="pr-uom-grid">${uoms.map((u) => `<div class="pr-uom"><span class="pr-uom-h"><b>${esc(u)}</b><small>${fmtInt(cur?.receipts.find((r) => r.uom === u)?.batches)} batches · ${fmtInt(cur?.receipts.find((r) => r.uom === u)?.count)} receipts</small></span>${compare3(k === "monthly" ? [q(cur, u), q(prev, u), q(py, u)] : [q(cur, u), q(prev, u)], (v) => `${fmtQty(v)} ${u}`, { labels: k === "monthly" ? lab : lab.slice(0, 2) })}</div>`).join("")}</div><p class="pr-note">Recorded bulk receipts. A receipt does not certify completion. Kg, L and Nos are never added together.</p>`;
  }, { wide: true, kicker: "Production" });
}
function prodOps(doc, ctx) {
  return gated(doc, ctx, "prod-ops", "Filling and finished-goods transfers", "production_summary", ["production_summary", "filling_packing"], () => {
    const cur = M.prodSummary(doc, "production_summary"), prev = M.prodSummary(doc, "production_previous");
    const f = [cur?.filling?.packs ?? null, prev?.filling?.packs ?? null], t = [cur?.transfer?.packs ?? null, prev?.transfer?.packs ?? null];
    const lab = doc.kind === "daily" ? ["Day", "Previous day"] : doc.kind === "weekly" ? ["Week", "Previous week"] : ["Month", "Previous month"];
    return `<div class="pr-two"><div><span class="pr-sub">Filled packs · ${esc(cur?.filling ? fmtInt(cur.filling.lines) + " SKU lines" : "")}</span>${compare3(f, (v) => `${fmtInt(v)} packs`, { labels: lab })}</div><div><span class="pr-sub">Packs transferred to FG · ${esc(cur?.transfer ? fmtInt(cur.transfer.lines) + " SKU lines" : "")}</span>${compare3(t, (v) => `${fmtInt(v)} packs`, { labels: lab })}</div></div><p class="pr-note">Recorded SKU operations in packs. Filling and FG transfer are different measures and are not combined.</p>`;
  }, { wide: true, kicker: "Production" });
}
function prodDaily(doc, ctx) {
  if (doc.kind !== "weekly") return "";
  return gated(doc, ctx, "prod-daily", "Day-by-day production record", "production_daily", ["production_daily"], () => {
    const rows = M.prodDaily(doc);
    const lab = (i) => ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][i] || "";
    const pk = (r, m) => r.summary?.[m]?.packs ?? null;
    return `<span class="pr-sub">Packs filled</span>${columns(rows.map((r, i) => ({ label: lab(i), value: pk(r, "filling") })), { fmt: fmtInt, tone: "blue" })}<span class="pr-sub">Packs transferred to FG</span>${columns(rows.map((r, i) => ({ label: lab(i), value: pk(r, "transfer") })), { fmt: fmtInt, tone: "teal" })}`;
  }, { wide: true, kicker: "Production" });
}
function prodFytd(doc, ctx) {
  if (doc.kind !== "monthly") return "";
  return gated(doc, ctx, "prod-fytd", "Financial year to date", "production_fytd", ["production_fytd", "production_prior_fytd"], () => {
    const a = M.prodSummary(doc, "production_fytd"), b = M.prodSummary(doc, "production_prior_fytd");
    const uoms = [...new Set([a, b].filter(Boolean).flatMap((s) => s.receipts.map((r) => r.uom)))];
    const q = (s, u) => s?.receipts.find((x) => x.uom === u)?.qty ?? null;
    return `<div class="pr-uom-grid">${uoms.map((u) => `<div class="pr-uom"><span class="pr-uom-h"><b>${esc(u)}</b></span>${compare3([q(a, u), q(b, u)], (v) => `${fmtQty(v)} ${u}`, { labels: [fiscalLabel(doc.to), "Prior FY, same period"] })}</div>`).join("")}</div><div class="pr-two pr-mt"><div><span class="pr-sub">Packs filled</span>${compare3([a?.filling?.packs ?? null, b?.filling?.packs ?? null], (v) => fmtInt(v), { labels: [fiscalLabel(doc.to), "Prior FY"] })}</div><div><span class="pr-sub">Packs to FG</span>${compare3([a?.transfer?.packs ?? null, b?.transfer?.packs ?? null], (v) => fmtInt(v), { labels: [fiscalLabel(doc.to), "Prior FY"] })}</div></div>`;
  }, { wide: true, kicker: "Production" });
}
function batchPanel(doc, ctx) {
  return gated(doc, ctx, "batches", "Manufacturing by product and batch", "manufacturing", ["manufacturing"], () => {
    const mb = M.manufacturingBatches(doc);
    if (!mb.batches.length) return `<p class="pr-state pr-state-unavail">No manufacturing receipts in this period.</p>`;
    const top = [...mb.batches].sort((a, b) => (b.cumulative ?? -1) - (a.cumulative ?? -1)).slice(0, TOP.batches);
    return partialNote(doc, "manufacturing", ctx) + `<div class="pr-tablewrap"><table class="pr-tbl pr-tbl-batches"><thead><tr><th>Product · batch</th><th class="n">Std output</th><th class="n">Recorded</th><th>Net yield</th></tr></thead><tbody>${top.map((b) => { const y = yieldText(b); return `<tr><td><b>${esc(b.productName || "Unresolved product")}</b><small>Batch ${esc(b.batchNumber || "—")} · ${esc(fmtQty(b.correctedSize))} ${esc(b.uom)} declared</small></td><td class="n">${esc(fmtQty(b.standardFinished))} <small>${esc(b.uom)}</small></td><td class="n"><b>${esc(fmtQty(b.cumulative))}</b> <small>${esc(b.uom)}</small></td><td>${bullet(b.yieldPct)}<span class="pr-y">${esc(y.text)}</span></td></tr>`; }).join("")}</tbody></table></div><p class="pr-note">${fmtInt(mb.batches.length)} batches with recorded receipts; ten largest by cumulative recorded output shown. Yield is the server's cumulative qualified receipts over corrected standard output. A receipt is not proof of completion.</p>`;
  }, { wide: true, kicker: "Batch level" });
}
function fillingPanel(doc, ctx) {
  return gated(doc, ctx, "filling", "Filling and packing by product", "filling_packing", ["filling_packing"], () => {
    const so = M.skuOps(doc, "filling_packing");
    if (!so.rows.length) return `<p class="pr-state pr-state-unavail">No filling or FG transfer records in this period.</p>`;
    const byP = M.fillingByProduct(so.rows).sort((a, b) => b.filling - a.filling).slice(0, TOP.filling);
    const max = Math.max(...byP.map((p) => Math.max(p.filling, p.transfer)), 1);
    return partialNote(doc, "filling_packing", ctx) + `<ul class="pr-dual">${byP.map((p) => `<li><span class="pr-dual-n"><b>${esc(p.product || "Unresolved")}</b><small>${fmtInt(p.skus)} SKU${p.skus === 1 ? "" : "s"}</small></span><span class="pr-dual-b"><i class="f" style="width:${((p.filling / max) * 100).toFixed(1)}%"></i><em>${esc(fmtInt(p.filling))}</em></span><span class="pr-dual-b"><i class="t" style="width:${((p.transfer / max) * 100).toFixed(1)}%"></i><em>${esc(fmtInt(p.transfer))}</em></span></li>`).join("")}</ul><div class="pr-key"><span><i class="f"></i>Packs filled</span><span><i class="t"></i>Packs to FG</span></div><p class="pr-note">Top ${byP.length} products by packs filled; ${fmtInt(so.rows.length)} SKU-level records are listed in the annexure.</p>`;
  }, { wide: true, kicker: "SKU level" });
}
function exceptionsPanel(doc, ctx) {
  return gated(doc, ctx, "exceptions", "Records needing review", "production_exceptions", ["production_exceptions"], () => {
    const so = M.skuOps(doc, "production_exceptions");
    if (!so.rows.length) return `<p class="pr-state pr-state-ok">No exception records in this period.</p>`;
    const m = new Map(); for (const r of so.rows) { const k = exceptionReason(r); m.set(k, (m.get(k) || 0) + 1); }
    const segs = [...m].sort((a, b) => b[1] - a[1]).map(([l, n], i) => ({ label: l, value: n, text: fmtInt(n), tone: ["rust", "amber", "violet", "blue", "grey"][i % 5] }));
    return `<div class="pr-big"><b>${esc(fmtInt(so.total ?? so.rows.length))}</b> records</div>${stackBar(segs)}<p class="pr-note">Evidence exceptions as classified by the server. They are not performance figures.</p>`;
  }, { kicker: "Evidence" });
}
function valuePanel(doc, ctx) {
  if (doc.kind !== "monthly") return "";
  return gated(doc, ctx, "value", "Production value reference", "production_value", ["production_value"], () => {
    const d = M.valueRefVm(doc);
    const t = (l, v, s = "") => `<li><span>${esc(l)}</span><b>${v}</b>${s ? `<small>${esc(s)}</small>` : ""}</li>`;
    return `<ul class="pr-facts">${t("Receipt reference value (covered)", esc(fmtInr(d.receipt_reference_covered_value)), `${fmtInt(d.receipt_event_count)} receipts · ${fmtInt(d.receipt_unvalued_count)} unvalued`)}${t("Completed reference value", d.completed_reference_value === null || d.completed_reference_value === undefined ? na("not available") : esc(fmtInr(d.completed_reference_value)))}${t("Plan value", d.plan_status ? esc(humanise(d.plan_status)) : na(), `${fmtInt(d.planned_product_count)} planned products`)}${t("Transfer reconciliation", esc(humanise(d.transfer_reconciliation_status)))}</ul><p class="pr-note">A covered cost reference, never realised profit.</p>`;
  }, { kicker: "Production" });
}

// ---- Plan and pipeline ----------------------------------------------------------------------------------------------------------------
function planPanel(doc, ctx) {
  return gated(doc, ctx, "plan", "Approved monthly production plan", "plan_attainment", ["plan_attainment", "production_summary"], () => {
    const p = M.planVm(doc), ps = M.prodSummary(doc, "production_summary");
    const plans = ps?.plans?.length ? ps.plans.map((x) => `<span class="pr-chip pr-t-${/APPLIED/.test(x.current) ? "certified" : "provisional"}">Plan ${esc(x.month ? fmtDate(x.month).slice(2) : "")} · ${esc(humanise(x.current))}</span>`).join(" ") : "";
    return `<div class="pr-plan"><div class="pr-plan-ring">${ring(p.pct, { label: p.pct === null ? "" : fmtPct(p.pct), sub: "receipt observed" })}</div><ul class="pr-facts pr-facts-tight"><li><span>Applied plan batches</span><b>${esc(fmtInt(p.applied))}</b></li><li><span>Linked to a BMR</span><b>${esc(fmtInt(p.linked))}</b></li><li><span>With qualifying receipt</span><b>${esc(fmtInt(p.withReceipt))}</b></li><li><span>Chronology warnings</span><b>${esc(fmtInt(p.warnings + (p.rows.filter((r) => r.ambiguous_link).length)))}</b></li></ul></div>${plans ? `<div class="pr-chips">${plans}</div>` : ""}<p class="pr-note">Observed receipt percentage = applied batches with a positive recorded receipt on or after mapping, through ${esc(fmtDate(p.through))}. ${ps?.planAchievement === null || ps?.planAchievement === undefined ? "Plan attainment against a frozen comparable target is not yet available." : `Server plan attainment: ${esc(fmtPct(ps.planAchievement))}.`} A receipt is not completion.</p>`;
  }, { kicker: "Plan" });
}
const STATE_TONE = { NOT_INITIATED: "grey", WIP: "amber", FG_BULK: "teal", BOTTLED: "blue", MIXED: "violet", TRANSFERRED_ONLY: "green" };
function pipelinePanel(doc, ctx) {
  return gated(doc, ctx, "pipeline", "Production pipeline — where every batch stands now", "pipeline", ["pipeline"], () => {
    const pv = M.pipelineVm(doc);
    if (!pv.rows.length) return `<p class="pr-state pr-state-unavail">No pipeline rows.</p>`;
    const segs = pv.counts.map((c) => ({ label: c.label, value: c.n, text: fmtInt(c.n), tone: STATE_TONE[c.state] || "grey" }));
    const tot = pipelineTotals(pv.rows, pv.total);
    const stock = [...tot.bulk.map((b) => `<li><span>Bulk in FG-bulk stock</span><b>${esc(fmtQty(b.qty))} ${esc(b.uom)}</b></li>`), ...tot.bottled.map((b) => `<li><span>Bottled stock (base qty)</span><b>${esc(fmtQty(b.qty))} ${esc(b.uom)}</b></li>`)].join("");
    return partialNote(doc, "pipeline", ctx) + `<div class="pr-big"><b>${esc(fmtInt(pv.total ?? pv.rows.length))}</b> batches tracked${pv.complete ? "" : ` <small>(preview rows: ${esc(fmtInt(pv.rows.length))})</small>`}</div>${stackBar(segs)}${stock ? `<ul class="pr-facts pr-facts-tight">${stock}</ul>` : ""}<p class="pr-note">One row per product and batch; a mixed batch is one row. Transferred-only batches have finished-goods transfers recorded and no bulk or bottled stock remaining.</p>`;
  }, { wide: true, kicker: "Pipeline" });
}
function pastDuePanel(doc, ctx) {
  return gated(doc, ctx, "pastdue", "Work in process past its due date", "pipeline", ["pipeline"], () => {
    const pv = M.pipelineVm(doc);
    if (!pv.pastDue.length) return `<p class="pr-state pr-state-ok">No work-in-process batch with a due date has passed it.</p>`;
    const top = pv.pastDue.slice(0, 8);
    return rankBars(top.map((x) => ({ label: `${x.product} · ${x.batch}`, value: x.days, text: `${x.days} d`, sub: x.due ? `due ${fmtDate(x.due)}` : "", tone: x.days > 30 ? "rust" : "amber" })), { tone: "amber" }) + `<p class="pr-note">${esc(fmtInt(pv.pastDue.length))} of ${esc(fmtInt(pv.wipCount))} WIP batches are past a recorded due date (IST days). Longest first; all rows in the annexure.</p>`;
  }, { kicker: "Pipeline" });
}

// ---- Constraints ----------------------------------------------------------------------------------------------------------------------
function constraintsPanel(doc, ctx) {
  return gated(doc, ctx, "constraints", "What is holding manufacturing back", "material_shortages", ["material_shortages"], () => {
    const c = M.constraintsVm(doc);
    if (!c.rows.length) return `<p class="pr-state pr-state-ok">No qualified material constraint lines.</p>`;
    const mx = Math.max(...Object.values(c.matrix).flatMap((v) => [v.RM, v.PM]), 1);
    const head = `<thead><tr><th>Assessment</th><th class="n">RM lines</th><th class="n">PM lines</th><th class="n">Products</th></tr></thead>`;
    const body = M.ASSESSMENTS.map(([k, l, tone]) => `<tr class="pr-as-${tone}"><th scope="row"><i style="background:${TONES[tone]}"></i>${esc(l)}</th><td class="n" style="${heat(c.matrix[k].RM, mx, tone)}">${esc(fmtInt(c.matrix[k].RM))}</td><td class="n" style="${heat(c.matrix[k].PM, mx, tone)}">${esc(fmtInt(c.matrix[k].PM))}</td><td class="n">${esc(fmtInt(c.products(k)))}</td></tr>`).join("");
    const phys = c.rows.filter((r) => r.assessment === "PHYSICAL_SHORTAGE").sort((a, b) => Number(b.shortage) - Number(a.shortage)).slice(0, 6);
    return partialNote(doc, "material_shortages", ctx) + `<table class="pr-tbl pr-matrix">${head}<tbody>${body}</tbody></table>${phys.length ? `<span class="pr-sub">Largest physical shortages (own units)</span><ul class="pr-short">${phys.map((r) => `<li><span><b>${esc(r.material)}</b> <small>${esc(r.kind)}</small><em>${esc(r.product_name)} · batch ${esc(r.batch_number)}</em></span><span class="pr-short-q">short <b>${esc(fmtQty(r.shortage))}</b> ${esc(r.uom)}<small>need ${esc(fmtQty(r.required))} · have ${esc(fmtQty(r.ready))}</small></span></li>`).join("")}</ul>` : ""}<p class="pr-note">Counts are of material lines. Line quantities are never summed across materials. “Issue pending · stock available” means stock exists but has not been issued — not a shortage. Snapshots refreshed ${esc(fmtInstant(c.oldest))}${c.newest && c.newest !== c.oldest ? ` to ${esc(fmtInstant(c.newest))}` : ""}.</p>`;
  }, { wide: true, kicker: "Constraints" });
}

// ---- Position ------------------------------------------------------------------------------------------------------------------------
const BANDS = ["#2f8a73", "#8cb88a", "#d9b24a", "#d58a14", "#b3412a", "#7d2a1b"];
function financePanel(doc, ctx) {
  return gated(doc, ctx, "finance", "Finance position — ageing of outstanding", "finance", ["finance"], () => {
    const f = M.financeVm(doc);
    if (!f?.groups.length) return `<p class="pr-state pr-state-unavail">No ageing groups.</p>`;
    const labs = M.bandLabels(f.bounds);
    return f.groups.map((g) => {
      const segs = g.buckets.map((v, i) => ({ label: `${labs[i]} days`, value: v > 0 ? v : 0, text: v === null ? "n/a" : fmtInr(v), tone: BANDS[i] || "#888" }));
      if (g.undated) segs.push({ label: "Undated", value: g.undated > 0 ? g.undated : 0, text: fmtInr(g.undated), tone: "#9aa3ad" });
      return `<div class="pr-fin"><div class="pr-fin-h"><b>${esc(g.label)}</b><span>${esc(fmtInr(g.total))}</span></div>${stackBar(segs)}<p class="pr-fin-m">${esc(fmtInt(g.parties))} parties · ${esc(fmtInt(g.bills))} bills · oldest ${esc(fmtInt(g.oldest))} d · weighted age ${esc(fmtDec(g.avg, 0))} d</p></div>`;
    }).join("") + `<p class="pr-note">Signed net outstanding by bill-date age at ${esc(fmtDate(f.asOf))}. Age is measured against the latest outstanding snapshot.</p>`;
  }, { wide: true, kicker: "Finance" });
}
function materialsPanel(doc, ctx) {
  return gated(doc, ctx, "materials", "Materials stock", "materials", ["materials"], () => {
    const m = M.inventoryVm(doc, "materials"), s = m.scope || {};
    const cats = (m.categories || []).filter((c) => c.known_value !== null && c.known_value !== undefined);
    return `<div class="pr-big"><b>${esc(fmtInr(s.known_value))}</b> known stock value</div><ul class="pr-facts pr-facts-tight"><li><span>Stock lines</span><b>${esc(fmtInt(s.rows))}</b></li><li><span>Valued</span><b>${esc(fmtInt(s.valued_rows))}</b></li><li><span>Without usable rate</span><b>${esc(fmtInt(s.no_usable_rate))}</b></li></ul>${cats.length ? stackBar(cats.map((c, i) => ({ label: c.label || c.code, value: Number(c.known_value) > 0 ? Number(c.known_value) : 0, text: fmtInr(c.known_value), tone: ["green", "blue", "amber", "violet"][i % 4] }))) : ""}<p class="pr-note">Position at ${esc(fmtDate(m.reportDate || m.asOf))}${m.sourceDates ? " — individual source dates are held in the evidence register" : ""}.</p>`;
  }, { kicker: "Materials" });
}
function fgPanel(doc, ctx) {
  return gated(doc, ctx, "fg", "Finished-goods stock", "finished_goods", ["finished_goods"], () => {
    const f = M.inventoryVm(doc, "finished_goods"), s = f.scope || {}, sv = s.stock_value || {}, st = f.statuses || {};
    const rest = s.skus !== undefined && st.zero_stock_sku_count !== undefined ? s.skus - (st.zero_stock_sku_count + st.below_1_month_cover_count + st.above_6_month_cover_count) : null;
    return `<div class="pr-big"><b>${esc(fmtInr(sv.overall))}</b> stock value</div><ul class="pr-facts pr-facts-tight"><li><span>SKUs</span><b>${esc(fmtInt(s.skus))}</b></li><li><span>With stock</span><b>${esc(fmtInt(s.skus_with_stock))}</b></li><li><span>Units in stock</span><b>${esc(fmtInt(s.stock_units?.overall))}</b></li></ul>${f.statuses ? stackBar([{ label: "Zero stock", value: st.zero_stock_sku_count, text: fmtInt(st.zero_stock_sku_count), tone: "rust" }, { label: "Below 1 month cover", value: st.below_1_month_cover_count, text: fmtInt(st.below_1_month_cover_count), tone: "amber" }, { label: "Above 6 months cover", value: st.above_6_month_cover_count, text: fmtInt(st.above_6_month_cover_count), tone: "blue" }, ...(rest !== null && rest > 0 ? [{ label: "Other statuses", value: rest, text: fmtInt(rest), tone: "grey" }] : [])]) : ""}<p class="pr-note">Position at ${esc(fmtDate(f.reportDate || f.asOf))}.</p>`;
  }, { kicker: "Finished goods" });
}
function procurementPanel(doc, ctx) {
  return gated(doc, ctx, "procurement", "Purchases in the period", "procurement", ["procurement"], () => {
    const p = M.procurementVm(doc);
    if (!p.rows.length) return `<p class="pr-state pr-state-unavail">No observed purchase vouchers.</p>`;
    const top = [...p.rows].filter((r) => r.amount !== null).sort((a, b) => b.amount - a.amount).slice(0, 6);
    return partialNote(doc, "procurement", ctx) + `<div class="pr-big"><b>${esc(fmtInr(p.total))}</b> observed purchases</div>${rankBars(top.map((r) => ({ label: r.name, value: r.amount, text: fmtInr(r.amount), sub: `${r.kind} · last voucher ${fmtDateShort(r.last)}` })), { tone: "gold" })}<p class="pr-note">${esc(fmtInt(p.count))} items with observed vouchers. Observed vouchers only.</p>`;
  }, { kicker: "Procurement" });
}
function kycPanel(doc, ctx) {
  if (doc.kind !== "monthly") return "";
  return gated(doc, ctx, "kyc", "Debtor KYC overview", "kyc", ["kyc"], () => {
    const d = M.kycVm(doc), s = d.summary || d.counts || {};
    const entries = Object.entries(s).filter(([, v]) => typeof v === "number" || (v !== null && v !== "" && !Number.isNaN(Number(v))));
    if (!entries.length) return `<p class="pr-state pr-state-unavail">Aggregate counts are not present in this response.</p>`;
    const order = ["registered", "active", "active_verified", "pending", "draft", "inactive", "missing_profile"];
    entries.sort((a, b) => (order.indexOf(a[0]) + 100) % 100 - (order.indexOf(b[0]) + 100) % 100);
    return `<ul class="pr-chipgrid">${entries.slice(0, 8).map(([k, v]) => `<li><b>${esc(fmtInt(v))}</b><span>${esc(humanise(k))}</span></li>`).join("")}</ul><p class="pr-note">Aggregate overview; registered is the population denominator. Commercial dimensions are not summed.</p>`;
  }, { kicker: "Debtors" });
}
function soonPanel(doc) {
  const items = M.placeholders(doc);
  if (!items.length) return "";
  const lab = { collections: "Collections", payments: "Payments", profitability: "Realised profitability" };
  return `<section class="pr-panel pr-wide pr-soon" data-panel="soon"><header class="pr-ph"><span class="pr-pk">Planned integrations</span><h3>Finance indicators</h3></header><ul class="pr-soon-list">${items.map((i) => `<li class="pr-soon-${i.status === "COMING_SOON" ? "soon" : "other"}"><b>${esc(lab[i.key])}</b>${i.status === "COMING_SOON" ? `<span class="pr-chip pr-t-soon">Coming soon</span>` : `<span class="pr-chip pr-t-${statusInfo(i.status).tone}">${esc(statusInfo(i.status).label)}</span>`}</li>`).join("")}</ul>${qualLine(doc, items.map((i) => i.key))}</section>`;
}
function alertsPanel(doc, ctx) {
  return gated(doc, ctx, "alerts", "Management alerts", "alerts", ["alerts"], () => {
    const vm = alertsViewModel({ status: "ok", data: M.sec(doc, "alerts").data });
    if (vm.state !== "ok") return `<p class="pr-state pr-state-unavail">${esc(vm.title || "No alerts reported")}</p>`;
    const pr = alertsPresentation(vm);
    const s = pr.summary;
    const top = pr.items.filter((i) => i.group === "attention").slice(0, 6);
    return `<ul class="pr-chipgrid pr-chipgrid-4"><li class="rust"><b>${esc(fmtInt(s.attention))}</b><span>Needs attention</span></li><li class="teal"><b>${esc(fmtInt(s.opportunity))}</b><span>Opportunities</span></li><li class="green"><b>${esc(fmtInt(s.clear))}</b><span>No findings</span></li><li class="grey"><b>${esc(fmtInt(s.unavailable))}</b><span>Evidence unavailable</span></li></ul>${top.length ? `<ol class="pr-alerts">${top.map((i) => `<li><b>${esc(i.title)}</b><span>${esc(i.areaLabel)}</span><em>${esc(i.figure.text)}${i.denominator ? ` of ${esc(fmtInt(i.denominator))}` : ""}</em></li>`).join("")}</ol>` : ""}<p class="pr-note">${vm.partial ? "Partial catalogue: some checks are unavailable and are not clear results. " : ""}Published assessments only, in the server's rank order. Informational; no action is assigned here.</p>`;
  }, { wide: true, kicker: "Alerts" });
}
function qualityPanel(doc, ctx) {
  const keys = ["sales_coverage", "sales_refresh", "sales_comparison"].filter((k) => M.sec(doc, k));
  if (!keys.length) return "";
  const body = keys.map((k) => { const s = M.sec(doc, k); const sb = stateBody(doc, k, ctx); return `<li><b>${esc(SECTION_LABELS[k])}</b>${sb ? sb : `<span>${s.status !== "PROVISIONAL" ? chip(statusInfo(s.status).label, statusInfo(s.status).tone) : ""} ${esc(describeQuality(k, s.data))}</span>`}</li>`; }).join("");
  return panel("sales-quality", "How complete is the sales evidence?", `<ul class="pr-qlist">${body}</ul>`, { doc, keys, kicker: "Data quality" });
}
function describeQuality(k, d) {
  if (!d) return "";
  if (k === "sales_coverage") return `Latest mapped sales date ${fmtDate(d.latest_mapped_date)}${d.latest_raw_date ? ` · latest raw ${fmtDate(d.latest_raw_date)}` : ""} · import ${humanise(d.import_completeness || "unknown").toLowerCase()}.`;
  if (k === "sales_refresh") return `Refresh job ${humanise(d.refresh_job_status || "unknown").toLowerCase()} · coverage ${humanise(d.coverage || "unknown").toLowerCase()}.`;
  if (k === "sales_comparison") return `Comparison anchor ${fmtDate(d.anchor)}; mapped basis, not certified growth.`;
  return "";
}

// ---- evidence register ---------------------------------------------------------------------------------------------------------------
export function evidenceTable(doc) {
  const rows = M.evidenceRegister(doc, SECTION_LABELS);
  return `<div class="pr-tablewrap"><table class="pr-tbl pr-tbl-ev"><thead><tr><th>Section</th><th>Status</th><th>Scope</th><th>Period / date</th><th>Source</th><th>Retrieved</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.label)}</td><td>${chip(statusInfo(r.status).label, r.tone)}</td><td>${esc(scopeLabel(r.scope))}</td><td>${r.from || r.to ? esc(r.from === r.to ? fmtDate(r.to) : `${fmtDate(r.from)} – ${fmtDate(r.to)}`) : "Latest"}</td><td>${esc(r.source || "—")}${r.reason ? `<small>${esc(reasonLabel(r.reason))}</small>` : ""}</td><td>${esc(fmtInstant(r.retrieved))}</td></tr>`).join("")}</tbody></table></div>`;
}

// ---- composition ---------------------------------------------------------------------------------------------------------------------
// Returns { masthead, kpis, chapters:[{id,title,standfirst,panels:[html]}], cards:[{id,title,html}] }
export function composeManagement(doc, ctx = {}) {
  const k = doc.kind;
  const P = {
    salesHeadline: salesHeadline(doc, ctx), salesDaily: salesDaily(doc, ctx), territory: rankPanel(doc, ctx, "territory", "Territory", "sales_territory", "territories", 8, false),
    products: rankPanel(doc, ctx, "products", "Products", "sales_products", "products", TOP.products, false), skus: rankPanel(doc, ctx, "skus", "SKUs", "sales_skus", "SKUs", TOP.skus, false), quality: qualityPanel(doc, ctx),
    receipts: prodReceipts(doc, ctx), ops: prodOps(doc, ctx), prodDaily: prodDaily(doc, ctx), fytd: prodFytd(doc, ctx), batches: batchPanel(doc, ctx), filling: fillingPanel(doc, ctx), exceptions: exceptionsPanel(doc, ctx), value: valuePanel(doc, ctx),
    plan: planPanel(doc, ctx), pipeline: pipelinePanel(doc, ctx), pastDue: pastDuePanel(doc, ctx), constraints: constraintsPanel(doc, ctx),
    finance: financePanel(doc, ctx), materials: materialsPanel(doc, ctx), fg: fgPanel(doc, ctx), procurement: procurementPanel(doc, ctx), kyc: kycPanel(doc, ctx), soon: soonPanel(doc), alerts: alertsPanel(doc, ctx),
  };
  const chapters = [
    { id: "sales", n: "01", title: "Sales", stand: "Observed mapped billed amounts, ranked by territory, product and SKU.", panels: [P.salesHeadline, P.salesDaily, P.territory, P.products, P.skus, P.quality] },
    { id: "production", n: "02", title: "Production", stand: "Recorded bulk receipts, filling and finished-goods transfers, by product, batch and SKU.", panels: [P.receipts, P.ops, P.prodDaily, P.fytd, P.batches, P.filling, P.exceptions, P.value] },
    { id: "plan", n: "03", title: "Plan and pipeline", stand: "The approved monthly plan and where every batch stands today.", panels: [P.plan, P.pipeline, P.pastDue] },
    { id: "constraints", n: "04", title: "Manufacturing constraints", stand: "Qualified material evidence behind work that has not moved.", panels: [P.constraints] },
    { id: "position", n: "05", title: "Finance, materials and stock", stand: "Latest positions with their evidence dates.", panels: [P.finance, P.materials, P.fg, P.procurement, P.kyc, P.soon] },
    { id: "alerts", n: "06", title: "Management alerts", stand: "Published assessments in the server's rank order.", panels: [P.alerts] },
  ].map((c) => ({ ...c, panels: c.panels.filter(Boolean) })).filter((c) => c.panels.length);
  const cardGroups = [
    ["sales", "Sales", [P.salesHeadline, P.salesDaily, P.territory, P.products]],
    ["output", "Production output", [P.receipts, P.ops, P.prodDaily, P.fytd]],
    ["batches", "Batches and SKUs", [P.batches, P.filling, P.exceptions]],
    ["pipeline", "Plan and pipeline", [P.plan, P.pipeline, P.pastDue]],
    ["constraints", "Constraints", [P.constraints]],
    ["position", "Finance and stock", [P.finance, P.materials, P.fg, P.procurement, P.kyc]],
    ["close", "Alerts and evidence", [P.alerts, P.soon, P.quality]],
  ];
  const cards = cardGroups.map(([id, title, ps]) => ({ id, title, panels: ps.filter(Boolean) })).filter((c) => c.panels.length);
  return { masthead: masthead(doc, ctx), kpis: kpis(doc, ctx), chapters, cards };
}

export function screenHtml(doc, ctx = {}) {
  const v = composeManagement(doc, ctx);
  return `<article class="pr-doc pr-kind-${esc(doc.kind)}" data-report="${esc(doc.report_id || "")}">${v.masthead}${v.kpis}${v.chapters.map((c) => `<section class="pr-chapter" data-chapter="${esc(c.id)}"><header class="pr-chh"><span class="pr-chn">${esc(c.n)}</span><div><h2>${esc(c.title)}</h2><p>${esc(c.stand)}</p></div></header><div class="pr-grid">${c.panels.join("")}</div></section>`).join("")}<section class="pr-chapter pr-evidence" data-chapter="evidence"><header class="pr-chh"><span class="pr-chn">07</span><div><h2>Evidence and qualifications</h2><p>Every section's status, scope, period, source and retrieval time. Labels are kept in all printed and shared copies.</p></div></header>${evidenceTable(doc)}<p class="pr-fine">Collections, payments and realised profitability are planned integrations and appear as “Coming soon” when the server reports them so. Observed figures are not completion, certified growth or realised profit.</p></section></article>`;
}

// Portrait share cards (540 css px wide, exported at 2× = 1080 px).
export function cardsHtml(doc, ctx = {}) {
  const v = composeManagement(doc, ctx);
  const k = KINDS[doc.kind];
  const total = v.cards.length + 1;
  const foot = (n) => `<footer class="pr-cardfoot"><span>SASV Production · ${esc(k.short)} · ${esc(periodLabel(doc.kind, doc.to))}</span><span>${esc(doc.report_id)} · ${n}/${total}</span></footer>`;
  const mini = (title) => `<header class="pr-minimast"><span class="pr-brand">SASV <i></i> PRODUCTION</span><b>${esc(k.title)}</b><span>${esc(periodLabel(doc.kind, doc.to))}</span><h2>${esc(title)}</h2></header>`;
  const cover = { id: "cover", title: "Overview", html: `<div class="pr-card" data-card="cover">${v.masthead}${v.kpis}<p class="pr-fine pr-card-fine">Observed, mapped and recorded figures with their qualifications. Growth is not certified; receipts are not completion.</p>${foot(1)}</div>` };
  const rest = v.cards.map((c, i) => ({ id: c.id, title: c.title, html: `<div class="pr-card" data-card="${esc(c.id)}">${mini(c.title)}<div class="pr-cardbody">${c.panels.join("")}</div>${foot(i + 2)}</div>` }));
  return [cover, ...rest];
}
