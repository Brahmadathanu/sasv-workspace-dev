// Periodic Management Reporting — the "More detail" overlay of each on-screen card.
// Compact ERP tables and plain figures only (no charts, no tiles). Every number is a server figure; nothing is derived beyond shares the server returned.
import { KINDS, fmtInt, fmtQty, fmtPkg, fmtPct, fmtDate, fmtDateShort, periodLabel } from "./periodic-reporting-contract.js?v=20261230-pr40";
import { esc } from "./periodic-reporting-charts.js?v=20261230-pr40";
import * as M from "./periodic-reporting-model.js?v=20261230-pr40";
import * as E from "./periodic-reporting-evidence.js?v=20261230-pr40";
import { matrixModel, numericCol } from "./periodic-reporting-matrix.js?v=20261230-pr40";
import { materialsView, managementView, SHORTAGE_BASIS, QUANTITY_BASIS, INDIRECT_BASIS, COVERAGE_LABEL, PACKED_LABEL, ACTIVITY_BASIS } from "./periodic-reporting-management.js?v=20261230-pr40";
import { inrWords, longDate, pipelineTable, coverStatus, materialsMatrix, priorityMaterialLine } from "./periodic-reporting-brief.js?v=20261230-pr40";
import { alertsViewModel } from "./executive-intelligence-model.js?ei-r8=24";
import { alertsPresentation, STATUS_TEXT } from "./ei-alerts-model.js?ei-r8=24";

const uom = (u) => ({ Kg: "kg", L: "litres", Nos: "nos" }[u] || u);
const money = (v) => (v === null || v === undefined ? "n/a" : inrWords(v));
// A table: head cells ["Label", {h:"Amount", n:1}], body rows of cell strings (already escaped).
const table = (cols, rows, cap = "") => `<div class="ps-tw">${cap ? `<h3>${esc(cap)}</h3>` : ""}<table class="ps-tb"><thead><tr>${cols.map((c) => `<th${c.n ? ' class="n"' : ""}>${esc(c.h ?? c)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td${cols[i]?.n ? ' class="n"' : ""}>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
const kv = (rows, cap = "") => `<div class="ps-tw">${cap ? `<h3>${esc(cap)}</h3>` : ""}<dl class="ps-kv">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join("")}</dl></div>`;
const note = (t) => `<p class="ps-fn">${esc(t)}</p>`;

const pk = (v) => fmtPkg(v);
// Current-period package count with its two comparison counts folded under it (small), so a table stays legible.
const pkCell = (m) => `${esc(pk(m.cur))}${m.pre !== undefined || m.ya !== undefined ? `<small class="ps-sm">prev ${esc(pk(m.pre))} · yr ago ${esc(pk(m.ya))}</small>` : ""}`;
function rankTable(doc, key, head, cap, n = 8) {
  if (!M.dataOf(doc, key)) return "";
  const r = M.rankRows(doc, key), top = M.topByCurrent(r.rows, n);
  if (!top.length) return "";
  const cell = (x, f) => pkCell({ cur: x.pk.cur?.[f] ?? null, pre: x.pk.pre?.[f] ?? null, ya: x.pk.ya?.[f] ?? null });
  return table([head, { h: "Sales value", n: 1 }, { h: "Share", n: 1 }, { h: "SKU units billed", n: 1 }, { h: "Actual SKU units", n: 1 }, { h: "Per SKU unit billed", n: 1 }],
    top.map((x) => [esc(x.label), esc(money(x.current)), x.share != null ? esc(fmtPct(x.share)) : "—", cell(x, "billed"), cell(x, "actual"), x.aspBilled != null ? esc(inrWords(x.aspBilled)) : "—"]), `${cap} (${top.length} of ${fmtInt(r.total ?? r.rows.length)}; complete list in the annexure)`);
}

function sales(doc) {
  const k = doc.kind, out = [];
  const t = M.salesTriple(doc, "sales");
  const labs = { daily: ["The day", "Previous day", "Same day last year"], weekly: ["The week", "Previous week", "Same week last year"], monthly: ["The month", "Previous month", "Same month last year"] }[k];
  if (t) { const rd = [t.current, t.previous, t.prior].map((x) => [x, M.salesReading(doc, x)]); out.push(kv(rd.map(([x, r], i) => [labs[i], `${esc(x?.amount != null ? money(x.amount) : r.value || "Not available")}${r.evidence === "NONE" ? "" : ` <small>${esc(M.SALES_EVIDENCE[r.evidence])}</small>`}`]), "Comparison and source evidence")); for (const [x, r] of rd) if (r.note && (x === t.current || x?.amount == null)) out.push(note(r.note)); }
  { const so = M.salesObservation(doc); if (so && !so.complete) out.push(note(so.text)); }
  { const ru = M.rawUnmapped(doc); if (ru && ru.unmapped) out.push(kv([["Value not in the mapped figures", esc(money(ru.value))], ["Raw rows not mapped", `${esc(fmtInt(ru.unmapped))} of ${esc(fmtInt(ru.rows))}`], ...(ru.share != null ? [["Share of raw sales value", esc(fmtPct(ru.share))]] : []), ...ru.causes.map((c) => [c.label, `${esc(c.rows === null ? "—" : fmtInt(c.rows))} rows · ${esc(c.value === null ? "—" : money(c.value))}`])], "Sales not mapped (disclosed, never hidden)")); }
  const cumKey = k === "monthly" ? "sales_fytd" : "sales_mtd";
  const t2 = M.dataOf(doc, cumKey) ? M.salesTriple(doc, cumKey) : null;
  if (t2) out.push(kv([[k === "monthly" ? "Financial year to date" : "Month to date", esc(money(t2.current?.amount))], ["Same period last year", esc(money(t2.prior?.amount))]], "Cumulative"));
  // The server's own whole-scope package counts and distinct purchasing customers for each period (customers are never summed from the rows).
  const tot = M.dataOf(doc, "sales_territory") ? M.rankRows(doc, "sales_territory").totals : null;
  if (tot && (tot.cur || tot.pre || tot.ya)) out.push(table(["SKU units and customers", { h: labs[0], n: 1 }, { h: labs[1], n: 1 }, { h: labs[2], n: 1 }],
    [["SKU units billed", "billed"], ["Actual SKU units", "actual"]].map(([l, f]) => [esc(l), esc(pk(tot.cur?.[f])), esc(pk(tot.pre?.[f])), esc(pk(tot.ya?.[f]))]).concat([["Purchasing customers (distinct)", ...["cur", "pre", "ya"].map((p) => esc(fmtInt(tot[p]?.customers)))]]), "Volume in the period"));
  const ms = managementView(doc).sales, share = (x) => (x === null || x === undefined ? "—" : esc(fmtPct(x)));
  if (ms.held) out.push(note(ms.held));
  if (ms.basis === "district" && ms.territories.length) out.push(table(["District", { h: "Sales value", n: 1 }, { h: "Share", n: 1 }], ms.territories.map((r) => [esc(r.label), esc(money(r.current)), share(r.share)]), `By district (leading ${fmtInt(ms.territories.length)})`));
  if (ms.unmapped) out.push(kv([["All unmapped sales", esc([ms.unmapped.value, ms.unmapped.share].filter(Boolean).join(", "))], ...ms.unmapped.causes.map((c) => [c.label.charAt(0).toUpperCase() + c.label.slice(1), esc(money(c.value))])], "Unmapped sales by cause"), note("Unmapped sales are never counted as a territory. A territory is called leading without qualification only when its lead over the next one is larger than the unmapped sales."));
  const wide = [rankTable(doc, "sales_territory", ms.basis === "district" ? "Region" : "Territory", ms.basis === "district" ? "By region" : "By territory"), rankTable(doc, "sales_products", "Product", "By product"), rankTable(doc, "sales_skus", "SKU", "By SKU")].filter(Boolean);
  if (k === "weekly" && M.dataOf(doc, "sales_daily")) {
    const r = M.salesDaily(doc);
    wide.push(table(["Day", { h: "Sales value", n: 1 }], r.map((x) => [esc(fmtDate(x.from)), esc(x.amount != null ? money(x.amount) : x.text || "Not reported")]), "By day"));
  }
  return { title: "Sales Performance", sub: "Observed, mapped billed amounts", body: out.join("") + wide.join(""), fine: "Sales are observed, mapped billed amounts; comparisons are as reported by the source and are not a certified measure. Package counts are counts of packs, not weight or volume; “—” means no observation. Purchasing customers are distinct counts and are not additive across territories or products." };
}

// The independent stage-aware planning evidence (current position) and, separately, the queue allocation diagnostic.
function evidenceDetail(doc, ev, qd) {
  const parts = [];
  if (ev.status !== "OK") parts.push(note(E.evidenceUnavailable(ev)));
  else {
    const T = E.evidenceTable(ev);
    parts.push(table(T.head.map((h, i) => (i ? { h, n: 1 } : h)), T.rows.map((r) => [esc(r.label), ...r.cells.map((c) => esc(c))]), "Planning evidence by stage (current position)"));
    parts.push(E.evidenceStatements(ev, doc).map((x) => `<p class="ps-fine">${esc(x.text)}</p>`).join(""));
    const st = E.statusRows(ev);
    if (st.length) parts.push(table(["Stage", "Material", "Planning status", { h: "Batches", n: 1 }], st.map((r) => [esc(r.stage), esc(r.kind), esc(r.status), esc(fmtInt(r.n))]), "Every planning status by stage and material"));
    const mb = E.missingBasisRows(ev, doc);
    if (mb && mb.length) parts.push(table(["Product", "Batch", "Stage", "Basis missing", "What to do"], mb.map((r) => [esc(r.product), esc(r.batch), esc(r.stage), esc(r.kinds), esc(r.action)]), `Batches with no requirement basis (${fmtInt(mb.length)})`));
    
    if (ev.preview) parts.push(note("This preview shows the stage counts and the missing-basis batches. The complete evidence rows are in the full export."));
  }
  if (qd) parts.push(note(E.queueSentence(qd)));
  return parts.join("");
}
function production(doc) {
  const k = doc.kind, noun = { daily: "the day", weekly: "the week", monthly: "the month" }[k], out = [];
  const pw = M.productionView(doc), pv = M.pipelineVm(doc), p = M.planVm(doc), src = M.sourceDates(doc);
  if (pw.known && pw.matrix) {
    const T = pipelineTable(pw.matrix, E.independentEvidence(doc));
    out.push(table(T.head.map((h, i) => (i ? { h, n: 1 } : h)), T.rows.map((r) => [esc(r.label), ...r.cells.map((c) => esc(c))]), `Current pipeline position${src.pipeline.read ? `, read on ${fmtDate(src.pipeline.read)}` : ""}`));
    const hx = pw.matrix.history;
    if (hx) out.push(kv([["Historical transferred-only positions", esc(fmtInt(hx.batches))], ["Treatment", "Kept apart from the active pipeline; listed in Annexure H"]], "Historical record (not in the active pipeline)"));
  }
  if (M.sec(doc, "material_shortages") || M.sec(doc, "pipeline")) out.push(evidenceDetail(doc, E.independentEvidence(doc), E.queueDiagnostic(doc)));
  if (pw.activity) out.push(kv([["Bulk received", pw.activity.receipts.length ? pw.activity.receipts.map((r) => `${esc(fmtQty(r.qty))} ${esc(uom(r.uom))}`).join(" · ") : M.noReceipts(pw.activity)], [PACKED_LABEL, esc(managementView(doc).production.packedLine)], ["Transferred to FG stores", esc(managementView(doc).production.transferredLine)]], `Activity during ${noun}`));
  { const t = M.activityNote(pw.activity, noun); if (t) out.push(note(t)); if (pw.activity) out.push(note(ACTIVITY_BASIS)); }
  const wide = [];
  if (k !== "daily" && p.pct !== undefined && p.applied !== undefined) wide.push(kv([["Plan batches", esc(fmtInt(p.applied))], ["With a recorded receipt", `${esc(fmtInt(p.withReceipt))}${p.pct != null ? ` (${esc(fmtPct(p.pct))})` : ""}`], ...(p.through ? [["Read through", esc(fmtDateShort(p.through))]] : [])], "Monthly plan"));
  const fy = k === "monthly" ? M.prodSummary(doc, "production_fytd") : null;
  if (fy) wide.push(kv([["Bulk received", fy.receipts.length ? fy.receipts.map((r) => `${esc(fmtQty(r.qty))} ${esc(uom(r.uom))}`).join(" · ") : M.noReceipts(fy)], ["Bottling/packing completed, packs", esc(fmtInt(fy.filling?.packs))], ["Transferred to FG stores, packs", esc(fmtInt(fy.transfer?.packs))]], "Activity, financial year to date"));
  return { title: "Production Performance", sub: "Current batch position and recorded activity", body: out.join("") + (wide.length ? `<div class="ps-two">${wide.join("")}</div>` : ""), fine: "The current position is read when the report is generated; the activity figures are recorded during the selected period. A recorded receipt is not evidence that a batch is complete. Material planning evidence is not a physical shortage, stoppage or readiness reading." };
}

function fg(doc) {
  const f = M.dataOf(doc, "finished_goods") ? M.inventoryVm(doc, "finished_goods") : null;
  if (!f) return { title: "Finished Goods", sub: "", body: "" };
  const s = f.scope || {}, cov = M.fgCoverage(doc), cr = M.fgCritical(doc), sd = M.sourceDates(doc).fg;
  const dateRow = sd.asOf ? [["Stock as at", esc(fmtDate(sd.asOf))]] : sd.read ? [["Read on", `${esc(fmtDate(sd.read))} (the stock source records no as-at date)`]] : [];
  const rows = [["SKUs with stock", `${esc(fmtInt(s.skus_with_stock))} of ${esc(fmtInt(s.skus))}`], ["Stock value", esc(money(s.stock_value?.overall))], ...((fo) => (fo ? [["Held traded stock (included)", `${esc(fo.traded !== null ? money(fo.traded) : "not available")}${fo.skus !== null ? ` · ${esc(fmtInt(fo.skus))} SKUs` : ""}${fo.manufactured !== null ? ` · manufactured ${esc(money(fo.manufactured))}` : ""}`]] : []))(M.fgOrigin(doc)), ...dateRow];
  const act = [];
  if (cov) act.push(["SKUs with zero stock", esc(fmtInt(cov.zero))], ["SKUs under one month of cover (stock above zero)", esc(fmtInt(cov.below1))], ["SKUs with negative stock", esc(fmtInt(cov.negative))]);
  if (cr.zeroDemand?.findings != null) act.push(["Zero-stock positions with recorded demand", `${esc(fmtInt(cr.zeroDemand.findings))}${cr.zeroDemand.denominator != null ? ` of ${esc(fmtInt(cr.zeroDemand.denominator))} assessed SKU-and-godown positions` : ""}`]);
  if (cr.lowCover?.findings != null) act.push(["Under-one-month positions with recorded demand", esc(fmtInt(cr.lowCover.findings))]);
  const c = cr.critical;
  if (c) act.push(["Critical stock item", `${esc(c.name)}${c.location ? `, ${esc(String(c.location).replace(/_/g, " "))}` : ""}${c.stock != null ? `; ${esc(fmtPkg(c.stock))} packs in stock` : ""}${c.demand != null ? `; demand ${esc(fmtPkg(c.demand))} packs a month` : ""}; ${esc(coverStatus(c).toLowerCase().replace(/^out of stock$/, "out of stock"))}`]);
  const gd = managementView(doc).fg.godowns, cnt = (v) => esc(v === null ? "—" : fmtInt(v));
  const godowns = gd ? table(["Godown", { h: "Stock value", n: 1 }, ...(gd.counted ? [{ h: "SKUs with demand", n: 1 }, { h: "Out of stock", n: 1 }, { h: "Low", n: 1 }, { h: "Negative", n: 1 }, { h: "Not assessed", n: 1 }] : [])], gd.rows.map((r) => [esc(r.name), esc(r.value), ...(gd.counted ? [cnt(r.applicable), cnt(r.out), cnt(r.low), cnt(r.negative), cnt(r.missing)] : [])]), "By godown") + note([gd.basis, gd.gap, gd.counted ? "One SKU can be low in more than one godown, so the counts are not added across godowns." : ""].filter(Boolean).join(" ")) : "";
  const statusTbl = cov ? table(["Stock cover (every SKU in exactly one status)", { h: "SKUs", n: 1 }, { h: "Stock value", n: 1 }], cov.rows.map((r) => [esc(r.label), esc(fmtInt(r.skus)), esc(r.value === null ? (r.skus === 0 ? "—" : "n/a") : money(r.value))]).concat([[`<b>All SKUs</b>`, `<b>${esc(fmtInt(cov.sum))}</b>`, `<b>${esc(cov.valueSum === null ? "n/a" : money(cov.valueSum))}</b>`]]), "Items by stock cover") : "";
  const gap = c ? "" : note(cr.assessed ? "Named SKU evidence is not part of this report yet: the governed finished-goods alerts return counts but no listed items. A named most-critical SKU needs a server addition (see the on-demand reporting documentation)." : "Named SKU evidence comes from the governed finished-goods alerts, which are not part of this report for your access.");
  return { title: "Finished Goods", sub: sd.asOf ? `Stock as at ${fmtDate(sd.asOf)}` : "Latest stock position", body: `<div class="ps-two">${act.length ? kv(act, "Priority items") : ""}${kv(rows, "Position")}</div>${godowns}${statusTbl}${gap}`, fine: "A stock-out with recorded demand is more actionable than a zero-stock SKU without demand evidence. Positions are SKU-and-godown pairs; SKUs are counted once in exactly one cover status." };
}

function materials(doc) {
  const out = [];
  const m = M.dataOf(doc, "materials") ? M.inventoryVm(doc, "materials") : null, sh = M.deficitInsight(doc), src = M.sourceDates(doc).materials;
  if (sh && !sh.readable) out.push(note("The material constraint lines come from an earlier server basis (book-stock gaps inferred before the current evidence contract). They are listed in the annexure but are not counted, ranked or described as shortages."));
  if (sh && sh.readable) {
    const r = [["Book-stock deficit lines (material-by-batch)", esc(sh.complete ? fmtInt(sh.lines) : sh.lines ? `${fmtInt(sh.lines)} observed; the line evidence is incomplete` : "not established; the line evidence is incomplete")], ["Distinct materials with a deficit", esc(fmtInt(sh.materials))], ["Distinct batches affected", esc(fmtInt(sh.batches))]];
    r.push(["Lines by kind", `${esc(fmtInt(sh.rm))} RM · ${esc(fmtInt(sh.pm))} PM`]);
    const top = sh.ranked.slice(0, 8);
    out.push(`<div class="ps-two">${kv(r, "Dated book-stock evidence")}${top.length ? table(["Material", "Kind", "Unit", { h: "Batches", n: 1 }, { h: "Lines", n: 1 }, { h: "Uncovered after reservation", n: 1 }], top.map((x) => [esc(x.name), x.kind === "PM" ? "PM" : "RM", esc(x.uom ? uom(x.uom) : "mixed"), esc(fmtInt(x.batches)), esc(fmtInt(x.lines)), esc(x.uncovered !== null && x.uom ? `${fmtQty(x.uncovered)} ${uom(x.uom)}` : "not available")]), "Materials with a book-stock deficit on the most batches") : ""}</div>`);
  }
  const be = M.blockerEvidence(doc);
  if (be) {
    for (const kind of ["RM", "PM"]) {
      const c = be.cats[kind]; if (!c) continue;
      const nm = kind === "RM" ? "Raw Material" : "Packing Material";
      out.push(`<div class="ps-two">${kv([["Active batches assessed", esc(c.assessed === null ? "not assessed" : fmtInt(c.assessed))], ["Queue batches flagged", esc(c.blocked === null ? "not assessed" : fmtInt(c.blocked))], ["Explained by a named material", esc(c.explained === null ? "not assessed" : fmtInt(c.explained))], ["Without a resolved reason", esc(c.unexplained === null ? "not assessed" : fmtInt(c.unexplained))], ["Flag lines", esc(c.lines === null ? "not assessed" : fmtInt(c.lines))], ["Evidence", esc(String(c.state).replace(/_/g, " ").toLowerCase())]], `${nm} queue allocation flags`)}${c.items.length ? table(["Material", { h: "Queue batches flagged", n: 1 }, { h: "Lines", n: 1 }], c.items.slice(0, 10).map((x) => [esc(x.name), esc(fmtInt(x.batches)), esc(fmtInt(x.lines))]), `${nm}s named on the most flagged queue batches`) : ""}</div>`);
      if (c.reasons.length) out.push(table(["Flag reason", { h: "Batches", n: 1 }, { h: "Lines", n: 1 }], c.reasons.map((x) => [esc(M.blockerClassLabel(x.cls)), esc(x.batches === null ? "—" : fmtInt(x.batches)), esc(x.lines === null ? "—" : fmtInt(x.lines))]), `${nm} queue flags by reason`));
    }
    out.push(`<p class="ps-fine">Queue flags count distinct batches; a batch can have several reasons, so reasons overlap and are not added. No quantity is derived from flag records. A queue flag is a planning and allocation observation; it is not a confirmed physical stock shortage and not a work stoppage.</p>`);
  }
  { const pv = E.priorityView(doc, 10);
    if (pv) {
      for (const t of pv.invalid) out.push(note(t));
      for (const k of pv.kinds) {
        out.push(kv([["Batches assessed", esc(fmtInt(k.assessed))], ["Batches needing attention", esc(fmtInt(k.actionable))], ["With a recorded stock deficit", esc(fmtInt(k.deficit))], ["Competing for the same stock", esc(fmtInt(k.competing))], ["Evidence to review", esc(fmtInt(k.review))]], `${k.name}: batches (counted once each)`));
      }
      // the priority matrix: one model for the screen, the PDF and the infographic (quantities only where the server supplied them)
      for (const m of matrixModel(pv)?.kinds || []) {
        if (!m.rows.length) continue;
        out.push(table(m.cols.map((c) => (numericCol(c) ? { h: c, n: 1 } : c)), m.rows.map((r) => r.cells.map((c) => esc(c))), `${m.name}: priority materials${m.complete ? "" : ` (top ${fmtInt(m.shown)} of ${fmtInt(m.ranked)})`}`));
        out.push(note(m.kind === "IND" ? m.basis : `${m.basis}${m.note ? " " + m.note : ""}`));
      }
      if (pv.kinds.length) out.push(note(`${pv.wording} A batch short of several materials is counted once in the batch totals and appears under each material.`));
      if (pv.indView) out.push(note(`${pv.indView.headline}${pv.indView.note ? ` ${pv.indView.note}` : ""}`));
      const rec = E.splitRecords(pv.records), recTable = (rows, last, title) => table(["Raw material", "Unit", { h: "Batches", n: 1 }, last], rows.slice(0, 12).map((r) => [esc(r.name), esc(r.uom || "—"), esc(r.batches === null ? "—" : fmtInt(r.batches)), esc(r.label)]), title);
      if (rec.defects.length) out.push(recTable(rec.defects, "Stock-record issue", "Stock records to correct (raw materials, batches not yet started)"));
      if (rec.other.length) out.push(recTable(rec.other, "Reading", "Other raw-material checks, not record defects (batches not yet started)"));
      if (pv.ind) out.push(note(`Indirect Materials & Utilities: ${pv.indHead}. ${pv.ind}`));
      if (pv.exc) {
        out.push(kv([["Active batches assessed", esc(fmtInt(pv.exc.evidence))], ["No recorded recipe", esc(fmtInt(pv.exc.recipe))], ["No packing-material basis", esc(fmtInt(pv.exc.pack))], ["Both", esc(fmtInt(pv.exc.both))]], "Requirement exceptions (distinct batches)"));
        out.push(table(["Packing material reading", { h: "Batches", n: 1 }, "Action"], pv.exc.pm.filter((c) => c.n).map((c) => [esc(c.label), esc(fmtInt(c.n)), esc(c.action)]), "Packing material: what needs doing"));
        out.push(table(["Raw material reading", { h: "Batches", n: 1 }, "Action"], pv.exc.rm.map((c) => [esc(c.label), esc(fmtInt(c.n)), esc(c.action)]), "Raw material: what needs doing"));
      }
      for (const t of pv.freshness) out.push(note(t));
    } }
  const mc = M.dataOf(doc, "materials") || M.dataOf(doc, "material_shortages") ? M.materialsByCategory(doc) : null;
  if (mc) {
    const T = materialsMatrix(mc);
    out.push(table(T.head.map((h, i) => (i ? { h, n: 1 } : h)), T.rows.map((r) => [esc(r.label), ...r.cells.map((c) => esc(c))]), "Stock by category"));
    // zero stock or low cover alone is an observation, never a shortage
    const lc = materialsView(doc).lowCover;
    if (lc) out.push(note(`IND item with the lowest recorded cover: ${lc.name}, ${lc.stock === 0 ? "no recorded stock" : `${Number(lc.cover).toLocaleString("en-IN", { maximumFractionDigits: 1 })} months of cover`}. This is an observation on recorded use, not an established shortage: check whether the item is still used or has been replaced.`));
  }
  if (m) {
    const s = m.scope || {}, cats = (m.categories || []).filter((c) => Number(c.known_value) > 0);
    const dr = src.asOf ? [["Stock as at", esc(fmtDate(src.asOf))]] : src.per.length ? src.per.map((x) => [`${x.label} stock as at`, esc(fmtDate(x.date))]) : src.read ? [["Read on", `${esc(fmtDate(src.read))} (no as-at date recorded)`]] : [];
    out.push(`<div class="ps-two">${kv([["Stock value at known rates", esc(money(s.known_value))], ["Material lines recorded", esc(fmtInt(s.rows))], ["With zero quantity", esc(fmtInt(s.zero_quantity))], ["With negative quantity", esc(fmtInt(s.negative_quantity))], ["With missing quantity", esc(fmtInt(s.missing_quantity))], ["Without a usable rate", esc(fmtInt(s.no_usable_rate))], ...dr], "Stock position")}${cats.length ? table(["Material class", { h: "Stock value", n: 1 }], cats.map((c) => [esc(c.label || c.code), esc(money(c.known_value))]), "By class") : ""}</div>`);
  }
  if (M.dataOf(doc, "material_shortages")) {
    const c = M.constraintsVm(doc);
    if (c.matrix) {
      const rows = M.ASSESSMENTS.map(([k, l]) => [l, c.matrix[k].RM, c.matrix[k].PM]).filter((r) => r[1] + r[2] > 0);
      out.push(rows.length ? table(["Dated book and reservation assessment", { h: "Raw material lines", n: 1 }, { h: "Packing material lines", n: 1 }], rows.map((r) => [esc(r[0]), esc(fmtInt(r[1])), esc(fmtInt(r[2]))]), "Material constraint lines (dated book evidence)") : `<p class="ps-fn">No material constraint lines were returned.</p>`);
    }
  }
  return { title: "Materials Inventory", sub: "Stock position and the dated book evidence behind manufacturing", body: out.join(""), fine: "Stock value is not evidence of a shortage. Counts of deficit lines, distinct materials and distinct batches are different counts; a book-stock deficit is a dated book or plan discrepancy, not a physical count. Quantities stay in each material's own unit (annexure); they are never added across materials. The recorded line count includes zero and negative rows." };
}

function finance(doc) {
  const out = [];
  const f = M.dataOf(doc, "finance") ? M.financeVm(doc) : null;
  const pos = managementView(doc).finance.position;
  if (pos) out.push(kv([["Net payables", esc(money(pos.payables))], ["Net receivables", esc(money(pos.receivables))], ["Receivables to payables", esc(pos.coverage ?? "Not shown")], ["Difference", esc(pos.text || "Not available")]], "Position"), note(`${pos.why ? `${pos.why} ` : ""}This compares two recorded balances. It does not measure cash or the ability to pay.`));
  if (f?.groups?.length) {
    const labs = M.bandLabels(f.bounds);
    const cols = ["Days outstanding", ...f.groups.slice(0, 3).map((g) => ({ h: g.label, n: 1 }))];
    const rows = labs.map((l, i) => [esc(`${l} days`), ...f.groups.slice(0, 3).map((g) => esc(g.buckets[i] === null || g.buckets[i] === undefined ? "n/a" : money(g.buckets[i])))]);
    rows.push([`<b>Total</b>`, ...f.groups.slice(0, 3).map((g) => `<b>${esc(money(g.total))}</b>`)]);
    rows.push(["Parties", ...f.groups.slice(0, 3).map((g) => esc(fmtInt(g.parties)))]);
    rows.push(["Oldest balance, days", ...f.groups.slice(0, 3).map((g) => esc(fmtInt(g.oldest)))]);
    out.push(table(cols, rows, `Outstanding by bill-date age, at ${fmtDate(f.asOf)}`));
    for (const a of M.finAged90(f)) if (a.recentCredit) out.push(note(`${a.label}: payments or advances not set against bills leave a net credit of ${money(a.recentCredit)} in the last 90 days, which lowers the net total and raises the share of older balances.`));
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
  return { title: "Finance", sub: f?.asOf ? `As at ${longDate(String(f.asOf).slice(0, 10))}` : "Outstanding position, purchases and planned integrations", body: out.join(""), fine: "" };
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
// ---- shortages and their cover by approved indents (issue #641): the full list behind the Materials card, and the materials that could not be assessed. -----
export function unassessedHtml(groups) {
  return groups.length ? `<h3>Materials not assessed: ${esc(fmtInt(groups.reduce((a, g) => a + g.materials.length, 0)))}</h3><p class="ps-fn">The same materials the report counts as not assessed. They are not confirmed shortages.</p>${groups.map((g) => `<p class="ps-fn"><b>${esc(g.cause)} (${esc(fmtInt(g.materials.length))}).</b> ${esc(g.action)}</p>${table(["Material", "Class", { h: "Batches", n: 1 }], g.materials.map((m) => [esc(m.name), esc(m.kind === "PM" ? "PM" : "RM"), esc(fmtInt(m.batches))]))}`).join("")}` : "";
}
function supplyDetail(doc) {
  const m = materialsView(doc);
  if (m.state === "D") return note([m.headline, m.lastAssessed, m.why].filter(Boolean).join(" "));
  const head = `${m.interimText ? note(m.interimText) : ""}${m.note ? note(m.note) : ""}<h3>${esc(m.headline)}</h3>`, cls = (r) => (r.kind === "PM" ? "PM" : "RM");
  // the whole population by class and cause, then every material in the shared order; nothing is left out of it
  const n = (v) => esc(v === null ? "—" : fmtInt(v)), classes = note(INDIRECT_BASIS) + (m.short.total ? note(SHORTAGE_BASIS) + (m.access === "FULL" ? note(QUANTITY_BASIS) : "") + table(["RM and PM shortages", { h: "Short", n: 1 }, { h: "In ongoing production", n: 1 }, { h: "Stock below a batch’s need", n: 1 }, { h: "Only shared demand", n: 1 }], m.critical.map((c) => [esc(`${c.label} (${c.kind})`), n(c.short), n(c.inProduction), n(c.belowNeed), n(c.sharedOnly)])) : "");
  if (m.access !== "FULL") return head + classes + (m.rows.length ? table(["Material", "Class", { h: "Batches short", n: 1 }, { h: "In production", n: 1 }, "Cause"], m.rows.map((r) => [esc(r.name), cls(r), n(r.batches), n(r.inProcess), esc(r.cause)])) : "") + unassessedHtml(m.notAssessed);
  const v = m.indentValue, cover = m.short.total ? table(["Cover by approved indents", { h: "Materials", n: 1 }], m.coverage.map((c) => [esc(COVERAGE_LABEL[c.code]), n(c.n)])) + (v ? note(`Outstanding indent value ${v.known}: approved indents not recorded as received.${v.olderValue ? ` ${v.older} was approved over 180 days ago.` : ""}${v.withoutValue ? ` ${fmtInt(v.withoutValue)} of ${fmtInt(v.lines)} lines have no value yet.` : ""}`) : "") : "";
  return head + classes + cover + note("Indent approval does not confirm ordering or receipt. Batches short are split into those whose own need exceeds the recorded stock and those claimed by other batches too.")
    + (m.rows.length ? table(["Material", "Class", { h: "Batches", n: 1 }, { h: "In production", n: 1 }, { h: "Own need / shared", n: 1 }, { h: "Short quantity", n: 1 }, { h: "In stock", n: 1 }, { h: "Approved indents, not received", n: 1 }, { h: "Not covered by indents", n: 1 }, "Indent cover"],
        m.rows.map((r) => [esc(r.name), cls(r), esc(fmtInt(r.batches)), esc(fmtInt(r.inProcess)), esc(`${fmtInt(r.ownNeed)} / ${fmtInt(r.competing)}`), esc(r.short), esc(r.stock), esc(r.indent), esc(r.uncovered), esc(r.reason ? `${r.coverageLabel}: ${r.reason}` : r.coverageLabel)])) : "")
    + (m.further && !m.further.available ? note(m.further.note) : "") + (m.further?.available && m.further.items.length ? table(["Material", "Class", { h: "Further indent", n: 1 }, "Basis"], m.further.items.map((x) => [esc(x.name), cls(x), esc(x.qty), x.provisional ? "Provisional" : "Established"]), `Further indents needed for ${m.further.month}: whole month’s plan`) : "")
    + unassessedHtml(m.notAssessed);
}
export function detailHtml(doc, id) {
  const b = BUILD[id]?.(doc);
  if (!b || !b.body) return "";
  if (id === "materials" && (doc.kind !== "wip")) b.body = supplyDetail(doc) + b.body;
  return `<div class="ps-ov" data-act="ov-close"><section class="ps-dlg" role="dialog" aria-modal="true" aria-label="${esc(b.title)} detail" tabindex="-1"><header class="ps-dh"><div><h2>${esc(b.title)}</h2><p>${esc(KINDS[doc.kind]?.short || "")} · ${esc(periodLabel(doc.kind, doc.to))}${b.sub ? ` · ${esc(b.sub)}` : ""}</p></div><button type="button" class="pr-btn pr-ic" data-act="ov-close" data-ov-x="1" aria-label="Close" title="Close"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg><span class="pr-bl">Close</span></button></header><div class="ps-db">${b.body}${b.fine ? note(b.fine) : ""}</div></section></div>`;
}
