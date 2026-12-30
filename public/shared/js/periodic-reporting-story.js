// Periodic Management Reporting — the report as a short story of the functional areas.
// One summary per Executive Intelligence area (Sales Performance, Production Performance, Finished Goods, Materials Inventory, Finance, Alerts),
// each led by its headline figure and ONE distinctive visual (comparison dots, tile mosaic, flow, rings, donuts, heat tiles). Server figures only.
import { statusInfo, fmtDate, fmtDateShort, fmtInt, fmtQty, fmtPct, periodLabel, fiscalLabel } from "./periodic-reporting-contract.js?v=20261230-pr40";
import { esc, dumbbell, flow, ring, TONES } from "./periodic-reporting-charts.js?v=20261230-pr40";
import * as M from "./periodic-reporting-model.js?v=20261230-pr40";
import * as E from "./periodic-reporting-evidence.js?v=20261230-pr40";
import { humanise } from "./ei-production-model.js?ei-r8=24";
import { STAGE_LABEL, narrative, inrWords } from "./periodic-reporting-brief.js?v=20261230-pr40";
import { alertsViewModel } from "./executive-intelligence-model.js?ei-r8=24";
import { matrixModel, numericCol } from "./periodic-reporting-matrix.js?v=20261230-pr40";
import { alertsPresentation } from "./ei-alerts-model.js?ei-r8=24";

const T = (t) => TONES[t] || t;
/** Compact applied / commenced / received plan counts. A count that is not known reads as a dash, never zero. */
export function planCountsHtml(p) {
  const pc = M.planCounts(p), cnt = (v) => (v === null || v === undefined ? "—" : esc(fmtInt(v)));
  return pc ? `<ul class="pr-plan-counts" data-plan-counts="1"><li><b>${cnt(pc.applied)}</b><span>applied</span></li><li><b>${cnt(pc.commenced)}</b><span>commenced${pc.cutoff ? ` by ${esc(fmtDateShort(pc.cutoff))}` : ""}</span></li><li><b>${cnt(pc.withReceipt)}</b><span>with a receipt</span></li></ul>` : "";
}
/** Material requirement exceptions (no recorded requirement basis) and stock-record exceptions (a raw material whose book record needs correcting) side by side; both are record issues, not shortages. */
export function exceptionPair(ev, doc) {
  if (!ev || ev.status !== "OK") return "";
  const rp = E.rmPriority(doc), n = (v) => (v === null || v === undefined ? "—" : esc(fmtInt(v)));
  return `<ul class="pr-excpair" data-exception-pair="1"><li class="${ev.missingEither ? "pr-exc-on" : ""}"><b>${n(ev.missingEither)}</b><span>material requirement exceptions</span></li><li class="${rp?.established && rp.exceptionBatches ? "pr-exc-on" : ""}"><b>${rp?.established ? n(rp.exceptionBatches) : "—"}</b><span>stock-record exceptions</span></li></ul>`;
}
const na = (txt = "n/a") => `<em class="pr-na">${esc(txt)}</em>`;
const ICON = {
  sales: `<path d="M4 19V9m6 10V5m6 14v-7m5 7H3"/>`,
  production: `<path d="M3 20h18M5 20V9l5 3V9l5 3V5h4v15"/>`,
  fg: `<path d="M3 8l9-5 9 5v8l-9 5-9-5V8zm0 0l9 5 9-5m-9 5v8"/>`,
  materials: `<path d="M7 3h10l2 5H5l2-5zm-2 5v11a1 1 0 001 1h12a1 1 0 001-1V8m-9 4h4"/>`,
  finance: `<path d="M4 7h16v11H4zm0 4h16M8 15h3"/>`,
  alerts: `<path d="M12 4l9 16H3L12 4zm0 6v4m0 3v.5"/>`,
};
const head = (id, title, sub) => `<header class="pr-st-h"><span class="pr-st-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[id]}</svg></span><div><h2>${esc(title)}</h2>${sub ? `<p>${esc(sub)}</p>` : ""}</div></header>`;

// A section only draws when the server returned evidence; otherwise it shows what the server said, in one line.
function stateLine(doc, key, ctx, label) {
  const s = M.sec(doc, key);
  if (!s) return `<p class="pr-state pr-state-idle">${esc(label)}: ${ctx?.loading?.has(key) ? "loading…" : "not included in this document."}</p>`;
  if (s.status === "COMING_SOON") return `<p class="pr-state pr-state-soon"><span class="pr-soon-dot"></span>${esc(label)}: not yet available</p>`;
  if (s.status === "WITHHELD") return `<p class="pr-state pr-state-withheld">${esc(label)}: withheld by permissions</p>`;
  if (s.status === "NOT_APPLICABLE") return "";
  if (s.status === "UNAVAILABLE" || !M.dataOf(doc, key)) return `<p class="pr-state pr-state-unavail"><b>${esc(label)} unavailable.</b> ${esc(statusInfo(s.status).label)}</p>`;
  return null;
}
const need = (doc, ctx, keys, label) => { for (const k of keys) { const r = stateLine(doc, k, ctx, label); if (r !== null) return r; } return null; };
const area = (id, title, sub, body) => (body ? `<section class="pr-st pr-st-${id}" data-chapter="${id}">${head(id, title, sub)}<div class="pr-st-b">${body}</div></section>` : "");

// ---- visual primitives ---------------------------------------------------------------------------------------------------------------
// Donut from additive server counts or amounts.
function donut(segs, { centre = "", sub = "", size = 112 } = {}) {
  const r = 40, c = 2 * Math.PI * r, live = segs.filter((s) => s.value > 0), tot = live.reduce((a, s) => a + s.value, 0);
  let off = 0;
  const arcs = tot > 0 ? live.map((s) => { const len = (s.value / tot) * c, a = `<circle cx="50" cy="50" r="${r}" fill="none" stroke="${T(s.tone)}" stroke-width="14" stroke-dasharray="${Math.max(len - 1.2, 0.5).toFixed(2)} ${(c - len + 1.2).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 50 50)"/>`; off += len; return a; }).join("") : "";
  return `<svg class="pr-donut" viewBox="0 0 100 100" width="${size}" height="${size}" role="img" aria-label="${esc(segs.map((s) => `${s.label} ${s.text ?? s.value}`).join(", "))}"><circle cx="50" cy="50" r="${r}" fill="none" stroke="#e6ecec" stroke-width="14"/>${arcs}<text x="50" y="${sub ? 49 : 54}" text-anchor="middle" class="pr-donut-v">${esc(centre)}</text>${sub ? `<text x="50" y="62" text-anchor="middle" class="pr-donut-s">${esc(sub)}</text>` : ""}</svg>`;
}
const key = (segs) => `<ul class="pr-key">${segs.map((s) => `<li><i style="background:${T(s.tone)}"></i><span>${esc(s.label)}</span><b>${esc(s.text ?? s.value)}</b></li>`).join("")}</ul>`;
// Proportional tile mosaic: each tile's area follows its server amount.
function mosaic(rows, tone) {
  const tot = rows.reduce((a, r) => a + (r.value > 0 ? r.value : 0), 0) || 1;
  return `<ul class="pr-mosaic">${rows.map((r, i) => `<li style="flex:${Math.max(r.value / tot * 100, 9).toFixed(1)} 1 ${Math.max(r.value / tot * 100, 9).toFixed(1)}%;--t:${T(r.tone || tone)};--a:${(0.95 - i * 0.1).toFixed(2)}"><b>${esc(r.label)}</b><span>${esc(r.text)}</span>${r.sub ? `<small>${esc(r.sub)}</small>` : ""}</li>`).join("")}</ul>`;
}
const stat = (label, value, sub = "", tone = "green") => `<div class="pr-stat pr-stat-${tone}"><span>${esc(label)}</span><b>${value}</b>${sub ? `<small>${sub}</small>` : ""}</div>`;
const periodWord = (k) => ({ daily: "day", weekly: "week", monthly: "month" })[k] || "period";

// ---- areas ---------------------------------------------------------------------------------------------------------------------------
function sales(doc, ctx, compact) {
  const k = doc.kind;
  const bad = need(doc, ctx, ["sales"], "Sales");
  if (bad !== null) return area("sales", "Sales Performance", "", bad);
  const t = M.salesTriple(doc, "sales");
  const labs = k === "daily" ? ["Yesterday", "Previous day", "Same day last year"] : k === "weekly" ? ["This week", "Previous week", "Same week last year"] : ["This month", "Previous month", "Same month last year"];
  const dots = t?.current?.amount != null ? dumbbell([{ label: labs[0], value: t.current.amount, tone: "green" }, { label: labs[1], value: t.previous?.amount ?? null, tone: "grey" }, { label: labs[2], value: t.prior?.amount ?? null, tone: "gold" }], { fmt: inrWords }) : "";
  const hero = `<div class="pr-hero-n"><span>${esc(periodLabel(k, doc.to))}</span><b>${t?.current?.amount != null ? esc(inrWords(t.current.amount)) : na(M.salesReading(doc, t?.current).value || "unavailable")}</b></div>`;
  const secKey = k === "monthly" ? "sales_fytd" : "sales_mtd";
  const t2 = M.dataOf(doc, secKey) ? M.salesTriple(doc, secKey) : null;
  const cum = t2?.current?.amount != null ? stat(k === "monthly" ? `${fiscalLabel(doc.to)} to date` : "Month to date", esc(inrWords(t2.current.amount)), t2.prior?.amount != null ? `Last year ${esc(inrWords(t2.prior.amount))}` : "", "teal") : "";
  const terr = M.dataOf(doc, "sales_territory") ? M.topByCurrent(M.rankRows(doc, "sales_territory").rows, compact ? 4 : 6) : [];
  const prod = M.dataOf(doc, "sales_products") ? M.topByCurrent(M.rankRows(doc, "sales_products").rows, 3) : [];
  const terrHtml = terr.length ? `<div class="pr-st-sub"><h4>Where it sold</h4>${mosaic(terr.map((x) => ({ label: x.label, value: x.current, text: inrWords(x.current), sub: x.share != null ? fmtPct(x.share) : "" })), "green")}</div>` : "";
  const prodHtml = prod.length ? `<div class="pr-st-sub"><h4>What sold</h4><ol class="pr-podium">${prod.map((x, i) => `<li><i>${i + 1}</i><b>${esc(x.label)}</b><span>${esc(inrWords(x.current))}${x.share != null ? ` · ${esc(fmtPct(x.share))}` : ""}</span></li>`).join("")}</ol></div>` : "";
  let days = "";
  if (k === "weekly" && !compact && M.dataOf(doc, "sales_daily")) {
    const r = M.salesDaily(doc), mx = Math.max(...r.map((x) => (x.amount > 0 ? x.amount : 0)), 1);
    days = `<div class="pr-st-sub"><h4>Through the week</h4><ol class="pr-bubbles">${r.map((x) => { const d = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][(new Date(`${x.from}T00:00:00Z`).getUTCDay() + 6) % 7]; const s = x.amount > 0 ? 18 + (x.amount / mx) * 34 : 10; return `<li><i style="width:${s.toFixed(0)}px;height:${s.toFixed(0)}px"></i><span>${d}</span><small>${x.amount == null ? "n/a" : esc(inrWords(x.amount))}</small></li>`; }).join("")}</ol></div>`;
  }
  return area("sales", "Sales Performance", "Observed, mapped billed amounts", `<div class="pr-lead">${hero}${cum}</div>${dots}<div class="pr-cols">${terrHtml}${compact ? "" : prodHtml}</div>${days}${unmappedHtml(doc)}`);
}

function production(doc, ctx, compact) {
  const bad = need(doc, ctx, ["production_summary"], "Production");
  if (bad !== null) return area("production", "Production Performance", "", bad);
  const ps = M.prodSummary(doc, "production_summary"), pv = M.pipelineVm(doc), p = M.planVm(doc);
  const nodes = [], act = M.productionView(doc).activity;
  if (ps) {
    nodes.push({ label: "Bulk received", tone: "teal", value: ps.receipts.length ? `<ul class="pr-flow-uoms">${ps.receipts.map((r) => `<li><b>${esc(fmtQty(r.qty))}</b> ${esc(r.uom)}</li>`).join("")}</ul>` : na(M.noReceipts(ps)) });
    nodes.push({ label: "Packed", tone: "blue", value: ps.filling?.packs == null ? na(M.activityReading(act, "filled").text) : `<b>${esc(fmtInt(ps.filling.packs))}</b>`, sub: "units" });
    nodes.push({ label: "To finished goods", tone: "green", value: ps.transfer?.packs == null ? na(M.activityReading(act, "transferred").text) : `<b>${esc(fmtInt(ps.transfer.packs))}</b>`, sub: "units" });
  }
  const flowHtml = nodes.length ? `<div class="pr-st-sub"><h4>Activity during the ${esc(periodWord(doc.kind))}</h4>${flow(nodes)}</div>` : "";
  let pipe = "";
  if (pv.rows?.length) {
    const ev = E.independentEvidence(doc), qd = E.queueDiagnostic(doc);
    const c = pv.counts.filter((x) => x.n > 0 && x.state !== "TRANSFERRED_ONLY");
    pipe = `<div class="pr-st-sub"><h4>Current position: where every active batch stands now</h4><ol class="pr-stages">${c.map((x) => `<li style="--t:${T(M.PIPELINE_STYLE[x.state] || "grey")}"><b>${esc(fmtInt(x.n))}</b><span>${esc(STAGE_LABEL[x.state] || x.label)}</span></li>`).join("")}</ol>${exceptionPair(ev, doc)}${ev.status === "OK" ? `<p class="pr-callout ${ev.missingEither ? "pr-callout-amber" : "pr-callout-ok"}">${esc(E.evidenceHeadline(ev))}</p><p class="pr-fine">${esc(E.evidenceDates(ev))} ${esc(E.DISCLAIMER)}</p>` : `<p class="pr-note">${esc(E.evidenceUnavailable(ev))}</p>`}${qd ? `<p class="pr-fine">${esc(E.queueSentence(qd))}</p>` : ""}</div>`;
  }
  let plan = "";
  const planCounts = planCountsHtml(p);
  if (doc.kind !== "daily" && p.pct !== undefined && p.applied !== undefined && !compact) {
    plan = `<div class="pr-st-sub pr-planbox"><h4>Monthly plan</h4><div class="pr-plan-row">${ring(p.pct, { size: 104, label: p.pct === null ? "" : fmtPct(p.pct), sub: "receipt seen" })}<p><b>${esc(fmtInt(p.withReceipt))}</b> of <b>${esc(fmtInt(p.applied))}</b> applied plan batches have a recorded receipt${p.through ? ` through ${esc(fmtDateShort(p.through))}` : ""}.</p></div>${planCounts}</div>`;
  } else if (doc.kind !== "daily" && p.pct !== undefined && compact) {
    plan = `<div class="pr-st-sub pr-planbox"><h4>Monthly plan</h4><div class="pr-plan-row">${ring(p.pct, { size: 92, label: p.pct === null ? "" : fmtPct(p.pct), sub: "receipt seen" })}<p><b>${esc(fmtInt(p.withReceipt))}</b> of <b>${esc(fmtInt(p.applied))}</b> plan batches received.</p></div>${planCounts}</div>`;
  }
  const fy = doc.kind === "monthly" && !compact ? M.prodSummary(doc, "production_fytd") : null;
  const fyHtml = fy ? `<p class="pr-fyline">${esc(fiscalLabel(doc.to))} to date: ${fy.receipts.map((r) => `<b>${esc(fmtQty(r.qty))}</b> ${esc(r.uom)}`).join(" · ") || "no bulk receipts"} · <b>${esc(fmtInt(fy.filling?.packs))}</b> units packed · <b>${esc(fmtInt(fy.transfer?.packs))}</b> units to finished goods</p>` : "";
  return area("production", "Production Performance", "Recorded receipts, filling and transfers; pipeline as read now", `${flowHtml}<div class="pr-cols">${pipe}${plan}</div>${fyHtml}`);
}

function finishedGoods(doc, ctx) {
  if (!M.sec(doc, "finished_goods")) return "";
  const bad = need(doc, ctx, ["finished_goods"], "Finished goods");
  if (bad !== null) return area("fg", "Finished Goods", "", bad);
  const f = M.inventoryVm(doc, "finished_goods"), s = f.scope || {}, sv = s.stock_value || {}, cov = M.fgCoverage(doc), cr = M.fgCritical(doc), sd = M.sourceDates(doc).fg;
  const segs = cov ? cov.rows.filter((r) => r.skus).map((r) => ({ label: r.label, value: r.skus, text: fmtInt(r.skus), tone: r.tone })) : [];
  const act = cov ? `<ul class="pr-badges"><li style="--t:${T("rust")}"><b>${esc(fmtInt(cov.zero))}</b><span>SKUs with zero stock</span></li><li style="--t:${T("amber")}"><b>${esc(fmtInt(cov.below1))}</b><span>SKUs under one month of cover</span></li>${cr.zeroDemand?.findings != null ? `<li style="--t:${T("rust")}"><b>${esc(fmtInt(cr.zeroDemand.findings))}</b><span>zero-stock positions with demand</span></li>` : ""}</ul>` : "";
  const crit = cr.critical ? `<p class="pr-callout pr-callout-rust"><b>${esc(cr.critical.name)}</b> is a critical stock item needing attention${cr.critical.location ? ` (${esc(String(cr.critical.location).replace(/_/g, " "))})` : ""}${cr.critical.stock != null ? `; ${esc(fmtQty(cr.critical.stock))} packs in stock` : ""}${cr.critical.demand != null ? `, demand ${esc(fmtQty(cr.critical.demand))} packs a month` : ""}.</p>` : "";
  const when = sd.asOf ? `Stock as at ${fmtDate(sd.asOf)}` : sd.read ? `Read on ${fmtDate(sd.read)}; the stock source records no as-at date` : "";
  return area("fg", "Finished Goods", when, `${act}${crit}<div class="pr-lead"><div class="pr-hero-n"><span>Stock value</span><b>${esc(inrWords(sv.overall))}</b></div>${stat("SKUs with stock", esc(fmtInt(s.skus_with_stock)), `of ${esc(fmtInt(s.skus))} SKUs`, "teal")}${((fo) => (fo ? stat("Held traded stock", esc(fo.traded !== null ? inrWords(fo.traded) : "not available"), "included · no manufacturing cover", "blue") : ""))(M.fgOrigin(doc))}</div>${segs.length ? `<div class="pr-donutrow">${donut(segs, { centre: fmtInt(s.skus), sub: "SKUs" })}${key(segs)}</div>` : ""}`);
}

const matrixTable = (m) => `<div class="ps-tw pr-mtx-wrap"><table class="ps-tb pr-mtx" data-matrix="${esc(m.kind)}"><thead><tr>${m.cols.map((c) => `<th${numericCol(c) ? ' class="n"' : ""}>${esc(c)}</th>`).join("")}</tr></thead><tbody>${m.rows.map((r) => `<tr${r.provisional ? ' class="pr-mtx-prov"' : ""}>${r.cells.map((c, i) => `<td${numericCol(m.cols[i]) ? ' class="n"' : ""} data-l="${esc(m.cols[i])}">${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div><p class="pr-fine">${esc(m.basis)}${m.note ? " " + esc(m.note) : ""}</p>`;
/** Material priorities, requirement exceptions and stale sources (server contracts of 20 Dec 2026). Recorded book stock only: never a verified physical shortage. */
export function priorityHtml(doc, compact) {
  const v = E.priorityView(doc, compact ? 3 : 8); if (!v) return "";
  const mm = compact ? null : Object.fromEntries((matrixModel(v)?.kinds || []).map((m) => [m.kind, m]));
  const kinds = v.kinds.map((k) => `<div class="pr-prio" data-priority-kind="${k.kind}"><h5>${esc(k.name)}</h5><p class="pr-callout ${k.actionable ? "pr-callout-amber" : "pr-callout-ok"}"><b>${esc(fmtInt(k.actionable))}</b> of ${esc(fmtInt(k.assessed))} batches assessed need attention: ${esc(fmtInt(k.deficit))} with a recorded stock deficit, ${esc(fmtInt(k.competing))} competing for the same stock.</p>${k.items.length ? (mm?.[k.kind] ? matrixTable(mm[k.kind]) : `<ol class="pr-prio-items">${k.items.map((i) => `<li><b>${esc(i.name)}</b>${i.uom ? ` <span>(${esc(i.uom)})</span>` : ""}<small>${esc(i.line)}</small></li>`).join("")}</ol>`) + (k.complete ? "" : `<p class="pr-fine">Top ${esc(fmtInt(k.shown))} of ${esc(fmtInt(k.ranked))} materials; the full list is in the annexure.</p>`) : ""}</div>`).join("");
  const ind = v.indView ? `<div class="pr-prio" data-priority-kind="IND"><h5>Indirect Materials &amp; Utilities (IND)</h5><p class="pr-callout ${v.indView.ranked ? "pr-callout-amber" : "pr-callout-ok"}">${esc(v.indView.headline)}</p>${v.indView.items.length ? (mm?.IND ? matrixTable(mm.IND) : `<ol class="pr-prio-items">${v.indView.items.map((i) => `<li><b>${esc(i.name)}</b>${i.provisional ? ` <span class="pr-chip pr-t-provisional">Early indication</span>` : ""}<small>${esc(i.line)}</small></li>`).join("")}</ol>`) + (v.indView.complete ? "" : `<p class="pr-fine">Top ${esc(fmtInt(v.indView.shown))} of ${esc(fmtInt(v.indView.ranked))} items; the full list is in the annexure.</p>`) : ""}${v.indView.note ? `<p class="pr-fine" data-ind-basis="1">${esc(v.indView.note)}</p>` : ""}</div>` : "";
  const exc = v.exc ? `<div class="pr-st-sub" data-requirement-exceptions="1"><h4>Batches whose records need action</h4><ul class="pr-excpair"><li class="${v.exc.recipe ? "pr-exc-on" : ""}"><b>${esc(fmtInt(v.exc.recipe))}</b><span>with no recorded recipe</span></li><li class="${v.exc.pack ? "pr-exc-on" : ""}"><b>${esc(fmtInt(v.exc.pack))}</b><span>with no packing-material basis</span></li></ul><ul class="pr-actions">${[...v.exc.pm.filter((c) => c.n && c.actionNeeded).map((c) => ["Packing", c]), ...v.exc.rm.filter((c) => c.actionNeeded).map((c) => ["Raw material", c])].slice(0, compact ? 5 : 12).map(([kind, c]) => `<li><b>${esc(fmtInt(c.n))}</b> <span>${esc(kind)}: ${esc(c.label)}</span><small>${esc(c.action)}</small></li>`).join("")}</ul><p class="pr-fine">Counts are distinct active batches (${esc(fmtInt(v.exc.evidence))} assessed). A batch can appear under both raw and packing material.</p></div>` : "";
  const note = [...v.invalid.map((t) => `<p class="pr-note">${esc(t)}</p>`), v.ind ? `<p class="pr-note" data-ind-priority="1">Indirect Materials &amp; Utilities: ${esc(v.indHead || "Priority data unavailable")}. ${esc(v.ind)}</p>` : "", ...v.freshness.map((t) => `<p class="pr-note pr-stale" data-stale-source="1">${esc(t)}</p>`)].join("");
  return `<div class="pr-st-sub" data-material-priority="1"><h4>Material priorities</h4>${kinds || ind ? `<div class="pr-cols">${kinds}${ind}</div><p class="pr-fine">${esc(v.wording)} Batches are counted once; a batch short of several materials appears under each.</p>` : ""}</div>${exc}${note}`;
}
/** Raw sales rows that do not reach the mapped figures: the value is disclosed, never hidden. */
export function unmappedHtml(doc) {
  const so = M.salesObservation(doc), obs = so && !so.complete ? `<p class="pr-callout pr-callout-amber" data-sales-observation="1">${esc(so.text)}</p>` : "";
  const ru = M.rawUnmapped(doc); if (!ru || !ru.unmapped) return obs;
  return obs + `<p class="pr-callout pr-callout-amber" data-unmapped-sales="1"><b>${esc(inrWords(ru.value))}</b> of sales (${esc(fmtInt(ru.unmapped))} of ${esc(fmtInt(ru.rows))} raw rows${ru.share != null ? `, ${esc(fmtPct(ru.share))} of raw sales value` : ""}) is not in the mapped figures above because the item or location is not yet matched.${ru.top.length ? ` Largest: ${esc(ru.top.slice(0, 2).map((x) => x.item).join(", "))}.` : ""}</p>`;
}
/** The share-image form: one callout and one fine-print line, the same figures as the full section. */
export function priorityCompact(doc) {
  const v = E.priorityView(doc, 0); if (!v) return "";
  const k = Object.fromEntries(v.kinds.map((x) => [x.kind, x]));
  const head = k.RM && k.PM ? `<p class="pr-callout ${k.RM.actionable || k.PM.actionable ? "pr-callout-amber" : "pr-callout-ok"}" data-priority-compact="1"><b>${esc(fmtInt(k.RM.actionable))}</b> of ${esc(fmtInt(k.RM.assessed))} raw-material and <b>${esc(fmtInt(k.PM.actionable))}</b> of ${esc(fmtInt(k.PM.assessed))} packing-material batches need attention. Recorded in book stock; not a verified physical shortage.</p>` : "";
  const fine = [v.exc ? `${fmtInt(v.exc.recipe)} batches have no recorded recipe and ${fmtInt(v.exc.pack)} no packing-material basis.` : "", v.ind ? `Indirect Materials & Utilities: ${v.indHead || "Priority data unavailable"}.` : "", v.indView ? `Indirect Materials & Utilities: ${fmtInt(v.indView.ranked)} of ${fmtInt(v.indView.assessed)} need supply${v.indView.provisional ? " (early indication)" : ""}.` : "", ...v.invalid, ...v.freshness].filter(Boolean);
  return `${head}${fine.length ? `<p class="pr-fine pr-stale">${esc(fine.join(" "))}</p>` : ""}`;
}
function materials(doc, ctx, compact) {
  if (!M.sec(doc, "materials") && !M.sec(doc, "material_shortages")) return "";
  const bad = need(doc, ctx, ["materials"], "Materials");
  if (bad !== null && !M.dataOf(doc, "material_shortages")) return area("materials", "Materials Inventory", "", bad);
  let top = "";
  if (bad === null) {
    const m = M.inventoryVm(doc, "materials"), s = m.scope || {};
    const cats = (m.categories || []).filter((c) => Number(c.known_value) > 0);
    const segs = cats.map((c, i) => ({ label: c.label || c.code, value: Number(c.known_value), text: inrWords(c.known_value), tone: ["green", "blue", "amber", "violet"][i % 4] }));
    top = `<div class="pr-lead"><div class="pr-hero-n"><span>Known stock value</span><b>${esc(inrWords(s.known_value))}</b></div>${stat("Material lines recorded", esc(fmtInt(s.rows)), `${esc(fmtInt(s.no_usable_rate))} without a usable rate`, "teal")}</div>${segs.length ? `<div class="pr-donutrow">${donut(segs, { centre: fmtInt(s.rows), sub: "lines recorded" })}${key(segs)}</div>` : ""}`;
  }
  let cons = "";
  if (M.dataOf(doc, "material_shortages")) {
    const c = M.constraintsVm(doc);
    if (c.matrix) {
      const tiles = M.ASSESSMENTS.map(([k, l, tone]) => ({ l, tone, n: c.matrix[k].RM + c.matrix[k].PM, rm: c.matrix[k].RM, pm: c.matrix[k].PM })).filter((x) => x.n > 0);
      const sh = M.deficitInsight(doc), phys = sh && sh.readable ? sh.ranked.slice(0, compact ? 3 : 5) : [];
      cons = `<div class="pr-st-sub"><h4>Dated book and reservation evidence</h4>${sh && !sh.readable ? `<p class="pr-note">These lines come from an earlier server basis and are not summarised.</p>` : tiles.length ? `<ul class="pr-heat">${tiles.map((x) => `<li style="--t:${T(x.tone)}"><b>${esc(fmtInt(x.n))}</b><span>${esc(x.l)}</span><small>${esc(fmtInt(x.rm))} RM · ${esc(fmtInt(x.pm))} PM</small></li>`).join("")}</ul>` : `<p class="pr-note">No material constraint lines were returned.</p>`}${phys.length ? `<ul class="pr-chips-row">${phys.map((r) => `<li>${esc(r.name)} · ${esc(fmtInt(r.batches))} batch${r.batches === 1 ? "" : "es"}</li>`).join("")}</ul><p class="pr-fine">Book-stock deficits ranked by the batches each material appears on; ${esc(fmtInt(sh.lines))} lines, ${esc(fmtInt(sh.materials))} materials, ${esc(fmtInt(sh.batches))} batches. This is book evidence, not a physical count. Quantities stay in each material's own unit (annexure).</p>` : ""}</div>`;
    }
  }
  const be = M.blockerEvidence(doc);
  if (be) {
    const part = ["RM", "PM"].map((k) => {
      const c = be.cats[k]; if (!c) return "";
      if (c.blocked === null) return `<p class="pr-note">${k === "RM" ? "Raw" : "Packing"}-material queue flags: not assessed.</p>`;
      return `<p class="pr-callout ${c.blocked ? "pr-callout-amber" : "pr-callout-ok"}"><b>${esc(fmtInt(c.blocked))}</b> queue batch${c.blocked === 1 ? " carries" : "es carry"} a ${k === "RM" ? "raw" : "packing"}-material allocation flag${c.unexplained ? `; ${esc(fmtInt(c.unexplained))} without a resolved reason` : ""}.</p>${c.items.length ? `<ul class="pr-chips-row">${c.items.slice(0, compact ? 3 : 5).map((r) => `<li>${esc(r.name)} · ${esc(fmtInt(r.batches))} batch${r.batches === 1 ? "" : "es"}</li>`).join("")}</ul>` : ""}`;
    }).join("");
    cons = `<div class="pr-st-sub"><h4>Queue allocation flags</h4>${part}<p class="pr-fine">Queue flags are a planning and scheduling diagnostic: distinct batches, ranked by the batches each material is named on. Reasons overlap and are not added. A flag is not a physical shortage and not a stoppage.</p></div>${cons}`;
  }
  return area("materials", "Materials Inventory", "Latest position, the evidence behind work that has not moved, and purchases", `${top}${cons}${priorityHtml(doc, compact)}${materialProcurement(doc)}`);
}

function finance(doc, ctx, compact) {
  const bad = need(doc, ctx, ["finance"], "Finance");
  const soon = M.placeholders(doc);
  const soonHtml = soon.length ? `<ul class="pr-soonrow">${soon.map((i) => `<li><span>${esc({ collections: "Collections", payments: "Payments", profitability: "Realised profitability" }[i.key] || i.key)}</span><em>${i.status === "COMING_SOON" ? "Coming soon" : esc(statusInfo(i.status).label)}</em></li>`).join("")}</ul>` : "";
  let body = "";
  if (bad !== null) body = bad;
  else {
    const f = M.financeVm(doc);
    if (f?.groups.length) {
      const labs = M.bandLabels(f.bounds), BANDS = ["#2f8a73", "#8cb88a", "#d9b24a", "#d58a14", "#b3412a", "#7d2a1b"];
      body = `<div class="pr-agerow">${f.groups.slice(0, compact ? 2 : 4).map((g) => {
        const segs = g.buckets.map((v, i) => ({ label: `${labs[i]} d`, value: v > 0 ? v : 0, text: v === null ? "n/a" : inrWords(v), tone: BANDS[i] || "#888" }));
        return `<div class="pr-age"><span class="pr-age-l">${esc(g.label)}</span>${donut(segs, { centre: inrWords(g.total), size: 104 })}<small>${esc(fmtInt(g.parties))} parties · oldest ${esc(fmtInt(g.oldest))} d</small></div>`;
      }).join("")}</div><p class="pr-fine">Outstanding by bill-date age at ${esc(fmtDate(f.asOf))}. Bands: ${esc(labs.join(" · "))} days.</p>`;
    } else body = `<p class="pr-state pr-state-unavail">No ageing groups.</p>`;
  }
  const proc = M.dataOf(doc, "procurement") ? M.procurementVm(doc) : null;
  const procHtml = proc?.rows?.length ? `<div class="pr-st-sub"><h4>Purchases in the period</h4>${stat("Observed purchase vouchers", esc(inrWords(proc.total)), `${esc(fmtInt(proc.rows.length))} parties`, "gold")}</div>` : "";
  let kyc = "";
  if (doc.kind === "monthly" && M.dataOf(doc, "kyc") && !compact) {
    const d = M.kycVm(doc), s = d.summary || d.counts || {};
    const e = Object.entries(s).filter(([, v]) => v !== null && v !== "" && !Number.isNaN(Number(v))).slice(0, 4);
    if (e.length) kyc = `<div class="pr-st-sub"><h4>Debtor KYC</h4><ul class="pr-chipgrid">${e.map(([k2, v]) => `<li><b>${esc(fmtInt(v))}</b><span>${esc(humanise(k2))}</span></li>`).join("")}</ul></div>`;
  }
  if (!body && !soonHtml) return "";
  return area("finance", "Finance", "Outstanding position and debtor KYC", `${body}${kyc}${soonHtml}`);
}

function alerts(doc, ctx, compact) {
  const bad = need(doc, ctx, ["alerts"], "Alerts");
  if (bad !== null) return M.sec(doc, "alerts") ? area("alerts", "Management Alerts", "", bad) : "";
  const vm = alertsViewModel({ status: "ok", data: M.sec(doc, "alerts").data });
  if (vm.state !== "ok") return area("alerts", "Management Alerts", "", `<p class="pr-state pr-state-unavail">${esc(vm.title || "No alerts reported")}</p>`);
  const pr = alertsPresentation(vm), s = pr.summary, top = pr.items.filter((i) => i.group === "attention").slice(0, compact ? 3 : 5);
  const badges = [["rust", s.attention, "Need attention"], ["teal", s.opportunity, "Opportunities"], ["green", s.clear, "No findings"], ["grey", s.unavailable, "Not assessable"]];
  return area("alerts", "Management Alerts", "Position read at generation time; published assessments only", `<ul class="pr-badges">${badges.map(([t, n, l]) => `<li style="--t:${T(t)}"><b>${esc(fmtInt(n))}</b><span>${esc(l)}</span></li>`).join("")}</ul>${top.length ? `<ol class="pr-alerts pr-alerts-lite">${top.map((i) => `<li><b>${esc(i.title)}</b><span>${esc(i.areaLabel)}</span><em>${esc(i.figure.text)}${i.denominator ? ` of ${esc(fmtInt(i.denominator))}` : ""}</em></li>`).join("")}</ol>` : ""}`);
}

// ---- headline strip ------------------------------------------------------------------------------------------------------------------
function headlines(doc, ctx) {
  const t = M.salesTriple(doc, "sales"), ps = M.prodSummary(doc, "production_summary"), pv = M.pipelineVm(doc), p = M.planVm(doc);
  const al = M.sec(doc, "alerts") && !stateLine(doc, "alerts", ctx, "Alerts") ? alertsPresentation(alertsViewModel({ status: "ok", data: M.sec(doc, "alerts").data })) : null;
  const tiles = [];
  tiles.push(`<li class="pr-h-sales"><span>Sales</span><b>${t?.current?.amount != null ? esc(inrWords(t.current.amount)) : na()}</b></li>`);
  if (ps) tiles.push(`<li class="pr-h-prod"><span>Filled / to FG</span><b>${esc(fmtInt(ps.filling?.packs))}<small> / ${esc(fmtInt(ps.transfer?.packs))}</small></b></li>`);
  if (doc.kind !== "daily" && p.pct != null) tiles.push(`<li class="pr-h-plan"><span>Plan receipt</span><b>${esc(fmtPct(p.pct))}</b></li>`);
  else if (pv.rows?.length) tiles.push(`<li class="pr-h-plan"><span>WIP</span><b>${pv.complete ? esc(fmtInt(pv.counts.find((x) => x.state === "WIP")?.n || 0)) : na("partial")}</b></li>`);
  if (al) tiles.push(`<li class="pr-h-alert"><span>Need attention</span><b>${esc(fmtInt(al.summary.attention))}</b></li>`);
  return `<ul class="pr-heads">${tiles.join("")}</ul>`;
}

// Compact "position" grid for the share image: one small tile per remaining functional area.
function posture(doc, ctx) {
  const tiles = [];
  const fg = M.dataOf(doc, "finished_goods") ? M.inventoryVm(doc, "finished_goods") : null;
  if (fg) {
    const s = fg.scope || {}, cov = M.fgCoverage(doc);
    const segs = cov ? cov.rows.filter((r) => r.skus).map((r) => ({ label: r.label, value: r.skus, text: fmtInt(r.skus), tone: r.tone })) : [];
    tiles.push(`<li class="pr-pos pr-pos-fg"><h4>Finished Goods</h4><b>${esc(inrWords(s.stock_value?.overall))}</b><small>stock value · ${esc(fmtInt(s.skus_with_stock))} of ${esc(fmtInt(s.skus))} SKUs in stock</small>${segs.length ? donut(segs, { centre: fmtInt(cov.zero), sub: "zero stock", size: 84 }) : ""}</li>`);
  }
  const mt = M.dataOf(doc, "materials") ? M.inventoryVm(doc, "materials") : null, sh = M.deficitInsight(doc);
  if (mt || sh) {
    tiles.push(`<li class="pr-pos pr-pos-mat"><h4>Materials Inventory</h4><b>${mt ? esc(inrWords(mt.scope?.known_value)) : na()}</b><small>known stock value</small>${sh && sh.readable ? `<p class="pr-callout ${sh.lines ? "pr-callout-amber" : ""}"><b>${esc(sh.lines === 0 && !sh.complete ? "—" : fmtInt(sh.lines))}</b> ${sh.complete ? "book-stock deficit lines" : sh.lines ? "book-stock deficit lines observed (evidence incomplete)" : "deficit lines not established (evidence incomplete)"}</p>` : ""}${priorityCompact(doc)}</li>`);
  }
  const fin = M.dataOf(doc, "finance") ? M.financeVm(doc) : null;
  if (fin?.groups.length) tiles.push(`<li class="pr-pos pr-pos-fin"><h4>Finance</h4>${fin.groups.slice(0, 2).map((g) => `<div class="pr-pos-row"><span>${esc(g.label)}</span><b>${esc(inrWords(g.total))}</b></div>`).join("")}<small>outstanding as at ${esc(fmtDate(fin.asOf))}</small></li>`);
  const al = M.sec(doc, "alerts") && !stateLine(doc, "alerts", ctx, "Alerts") ? alertsViewModel({ status: "ok", data: M.sec(doc, "alerts").data }) : null;
  if (al?.state === "ok") { const pr = alertsPresentation(al); tiles.push(`<li class="pr-pos pr-pos-alert"><h4>Management Alerts</h4><b>${esc(fmtInt(pr.summary.attention))}</b><small>need attention · ${esc(fmtInt(pr.summary.opportunity))} opportunities</small><ul>${pr.items.filter((i) => i.group === "attention").slice(0, 2).map((i) => `<li>${esc(i.title)}</li>`).join("")}</ul></li>`); }
  return tiles.length ? `<ul class="pr-posture">${tiles.join("")}</ul>` : "";
}

const NARR_KEY = { sales: "sales", production: "production", fg: "fg", materials: "materials", finance: "finance" };
export function story(doc, ctx = {}, { compact = false, narrate = false } = {}) {
  if (narrate) {
    const n = narrative(doc), v = story(doc, ctx, {});
    return { ...v, areas: v.areas.map((a) => { const id = /pr-st-([a-z]+)/.exec(a)?.[1], t = n[NARR_KEY[id]]; return t ? a.replace('<div class="pr-st-b">', `<div class="pr-st-b"><p class="pd-narr">${esc(t)}</p>`) : a; }) };
  }
  if (compact) return { headlines: headlines(doc, ctx), areas: [sales(doc, ctx, true), production(doc, ctx, true), posture(doc, ctx)].filter(Boolean) };
  return { headlines: headlines(doc, ctx), areas: [sales(doc, ctx, compact), production(doc, ctx, compact), finishedGoods(doc, ctx), materials(doc, ctx, compact), finance(doc, ctx, compact), alerts(doc, ctx, compact)].filter(Boolean) };
}

function materialProcurement(doc) {
  const proc = M.dataOf(doc, "procurement") ? M.procurementVm(doc) : null;
  return proc?.rows?.length ? `<div class="pr-st-sub"><h4>Purchases in the period</h4>${stat("Observed purchase vouchers", esc(inrWords(proc.total)), `${esc(fmtInt(proc.rows.length))} parties`, "gold")}</div>` : "";
}
