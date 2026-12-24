// Periodic Management Reporting — annexures: the complete detail behind the executive pages.
// Each annexure is { id, title, note, cols:[{h, n?}], rows:[[text...]], count }. Rendering is chunked on screen and complete in print/PDF.
import { fmtInt, fmtQty, fmtPkg, fmtInr, fmtInrFull, fmtPct, fmtDate, fmtDateShort, fmtInstant, SECTION_LABELS, statusInfo, reasonLabel, scopeLabel, hasPayload } from "./periodic-reporting-contract.js?v=20261224-pr29";
import * as M from "./periodic-reporting-model.js?v=20261224-pr29";
import * as E from "./periodic-reporting-evidence.js?v=20261224-pr29";
import { esc } from "./periodic-reporting-charts.js?v=20261224-pr29";
import { yieldText, exceptionReason, evidenceLabel, measureLabel, pipelineStateLabel } from "./ei-production-model.js?ei-r8=24";
import { alertsViewModel } from "./executive-intelligence-model.js?ei-r8=24";
import { alertsPresentation } from "./ei-alerts-model.js?ei-r8=24";

const g = (v) => (v === null || v === undefined ? "" : fmtPct(v));
const gateCell = (raw, w) => { const g = M.gateOf(raw || {}); const v = w === "rm" ? [g.rmKnown, g.rm] : [g.pmKnown, g.pm]; return v[0] ? (v[1] ? "Flagged" : "No flag") : (w === "rm" ? g.rmReview : g.pmReview) ? "Evidence review" : "—"; };
const commencementText = (r, cut) => { const c = typeof r.commenced_on === "string" ? r.commenced_on.slice(0, 10) : null; if (r.chronology_status === "UNMAPPED") return "Not mapped"; if (!c) return "No evidence"; return cut && c > String(cut).slice(0, 10) ? `After cutoff, ${fmtDate(c)}` : `Commenced ${fmtDate(c)}`; };
const A = (id, title, note, cols, rows) => ({ id, title, note, cols, rows, count: rows.length });

// Rupee amounts to the paisa, signed: a negative change keeps its minus sign (the table header carries the unit).
const amt = (v) => (v === null || v === undefined || Number.isNaN(Number(v)) ? "—" : `${Number(v) < 0 ? "−" : ""}${Math.abs(Number(v)).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const SINGULAR = { territories: "Territory", products: "Product", skus: "SKU" };
// Quantities are package COUNTS (packs), signed as the server returns them; null is "no observation" and is never shown as zero.
const pq = (v) => (v === null || v === undefined ? "—" : fmtPkg(v));
const asp = (v) => (v === null || v === undefined ? "—" : amt(v));
const RANK_COLS = [
  { h: "" }, { h: "Current (₹)", n: 1 }, { h: "Preceding (₹)", n: 1 }, { h: "Year ago (₹)", n: 1 }, { h: "Share", n: 1 }, { h: "Change vs preceding (₹)", n: 1 }, { h: "Growth vs preceding", n: 1 }, { h: "Change vs year ago (₹)", n: 1 }, { h: "Growth vs year ago", n: 1 },
  { h: "SKU units billed, current", n: 1 }, { h: "SKU units billed, preceding", n: 1 }, { h: "SKU units billed, year ago", n: 1 }, { h: "Actual SKU units, current", n: 1 }, { h: "Actual SKU units, preceding", n: 1 }, { h: "Actual SKU units, year ago", n: 1 },
  { h: "Per SKU unit billed, current (₹)", n: 1 }, { h: "Per actual SKU unit, current (₹)", n: 1 }, { h: "Purchasing customers, current", n: 1 },
];
// The PDF prints a wide annexure as two coordinated tables that repeat the identifier column, never at a smaller font.
const RANK_SPLIT = [{ title: "Sales value, comparison and growth", cols: [0, 1, 2, 3, 4, 5, 6, 7, 8] }, { title: "SKU unit counts, price per SKU unit and purchasing customers", cols: [0, 9, 10, 11, 12, 13, 14, 15, 16, 17] }];
function rankAnnex(doc, key, id, title, noun) {
  const r = M.rankRows(doc, key);
  if (!r.rows.length) return null;
  const a = A(id, title, `${fmtInt(r.total ?? r.rows.length)} ${noun}. Amounts are observed mapped billed amounts in INR; contribution and growth are the server's figures. Billed and actual SKU units are counts of packs (net, signed), not weight or volume. Per-package prices are the server's. Purchasing customers is that row's own distinct count for the current period and is never added across rows. “—” means no observation, never zero.`,
    RANK_COLS.map((c, i) => (i === 0 ? { h: SINGULAR[noun.toLowerCase()] || noun.replace(/s$/, "").replace(/^./, (x) => x.toUpperCase()) } : c)),
    [...r.rows].sort((a, b) => (b.current ?? -Infinity) - (a.current ?? -Infinity)).map((x) => [x.label, amt(x.current), amt(x.preceding), amt(x.yearAgo), g(x.share) || "—", amt(x.dPre), g(x.gPre) || "—", amt(x.dYa), g(x.gYa) || "—",
      pq(x.pk.cur?.billed), pq(x.pk.pre?.billed), pq(x.pk.ya?.billed), pq(x.pk.cur?.actual), pq(x.pk.pre?.actual), pq(x.pk.ya?.actual), asp(x.aspBilled), asp(x.aspActual), x.pk.cur?.customers == null ? "—" : fmtInt(x.pk.cur.customers)]));
  a.split = RANK_SPLIT;
  return a;
}

export function buildAnnexures(doc) {
  const out = [];
  const push = (a) => { if (a) out.push(a); };
  push(rankAnnex(doc, "sales_territory", "annex-territory", "Sales by territory", "territories"));
  push(rankAnnex(doc, "sales_products", "annex-products", "Sales by product", "products"));
  push(rankAnnex(doc, "sales_skus", "annex-skus", "Sales by SKU", "SKUs"));

  const mb = M.manufacturingBatches(doc);
  if (mb.batches.length) {
    push(A("annex-batches", "Manufacturing — product and batch detail", "One row per batch. Declared size, standard finished output and cumulative recorded output are batch measures read once; net yield is the server's cumulative qualified receipts over corrected standard output. A receipt does not certify completion.",
      [{ h: "Product" }, { h: "Batch" }, { h: "Declared size", n: 1 }, { h: "Standard output", n: 1 }, { h: "Recorded output", n: 1 }, { h: "Unit" }, { h: "Net yield", n: 1 }, { h: "Receipts", n: 1 }, { h: "Latest receipt" }, { h: "Evidence" }],
      mb.batches.map((b) => [b.productName || "Unresolved product", b.batchNumber || "—", fmtQty(b.correctedSize), fmtQty(b.standardFinished), fmtQty(b.cumulative), b.uom, yieldText(b).text, fmtInt(b.receipts.length), fmtDate(b.receipts.map((r) => r.date).filter(Boolean).sort().pop()), b.states.map(evidenceLabel).join(", ") || "—"])));
  }
  const fill = M.skuOps(doc, "filling_packing");
  if (fill.rows.length) {
    push(A("annex-filling", "Filling, packing and FG transfers — SKU records", "Recorded SKU operations in units. Filling and FG transfer are separate measures.",
      [{ h: "Date" }, { h: "Product" }, { h: "SKU" }, { h: "Batch" }, { h: "Measure" }, { h: "Units packed", n: 1 }, { h: "Evidence" }, { h: "Bulk coverage" }],
      [...fill.rows].sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.productName).localeCompare(String(b.productName))).map((r) => [fmtDateShort(r.date), r.productName, r.skuName, r.batch || "—", measureLabel(r.measure), fmtInt(r.packs), evidenceLabel(r.state), r.coverage ? r.coverage.replace(/_/g, " ").toLowerCase() : "—"])));
  }
  const ex = M.skuOps(doc, "production_exceptions");
  if (ex.rows.length) push(A("annex-exceptions", "Production exceptions", "Records whose evidence needs review. Not performance figures.", [{ h: "Date" }, { h: "Kind" }, { h: "Product" }, { h: "SKU" }, { h: "Batch" }, { h: "Quantity", n: 1 }, { h: "Reason" }], ex.rows.map((r) => [fmtDateShort(r.date), r.kind === "receipt" ? "Receipt" : "SKU operation", r.productName, r.skuName || "—", r.batch || "—", r.qty === null ? "—" : `${fmtQty(r.qty)} ${r.uom}`, exceptionReason(r)])));

  const pl = M.planVm(doc);
  if (pl.rows?.length) push(A("annex-plan", "Approved plan — applied batches, commencement and receipt", `Plan month ${fmtDate(pl.month)} through ${fmtDate(pl.through)}. Observed receipt counts a uniquely linked batch with a positive recorded receipt on or after mapping; it is not completion.`,
    [{ h: "Product" }, { h: "Planned size", n: 1 }, { h: "Unit" }, { h: "Mapped batch" }, { h: "Linked at" }, { h: "Commencement" }, { h: "Chronology" }, { h: "First receipt" }, { h: "Link" }],
    pl.rows.map((r) => [r.product_name, fmtQty(r.batch_size), r.mapped_uom || "—", r.mapped_bn || "Not mapped", r.bmr_linked_at ? fmtInstant(r.bmr_linked_at) : "—", commencementText(r, pl.commencement?.cutoff || pl.through), String(r.chronology_status || "—").replace(/_/g, " ").toLowerCase(), r.first_receipt ? fmtDate(r.first_receipt) : "—", r.ambiguous_link ? "Ambiguous" : r.bmr_id ? "Unique" : "—"])));

  const pv = M.pipelineVm(doc);
  if (pv.rows.length) push(A("annex-pipeline", "Production pipeline — every batch", "State as at the generation date; transferred-only rows are the historical record, outside the active pipeline. The RM and PM columns are Production Execution Queue allocation flags where the document carries them (“No flag” is not “ready”; “Evidence review” means the queue could not assess the batch). They are a scheduling diagnostic, not a physical shortage or a stoppage. Bulk and bottled quantities are in the product's base unit; they are not totalled across products.",
    [{ h: "State" }, { h: "Product" }, { h: "Batch" }, { h: "Batch size", n: 1 }, { h: "Bulk on hand", n: 1 }, { h: "Bottled units", n: 1 }, { h: "WIP started" }, { h: "WIP due" }, { h: "RM queue flag" }, { h: "PM queue flag" }, { h: "Last transfer" }],
    pv.rows.map((r, i) => [pipelineStateLabel(r.state), r.product, r.batch || "—", r.size === null ? "—" : `${fmtQty(r.size)} ${r.sizeUom}`, r.bulkQty === null ? "—" : `${fmtQty(r.bulkQty)} ${r.uom}`, r.bottledUnits === null ? "—" : fmtInt(r.bottledUnits), r.wipStarted ? fmtDate(r.wipStarted) : "—", r.wipDue ? fmtDate(r.wipDue) : "—", gateCell(pv.raw[i], "rm"), gateCell(pv.raw[i], "pm"), r.lastTransfer ? fmtDate(r.lastTransfer) : "—"])));

  const ev = E.independentEvidence(doc);
  if (ev.status === "OK") {
    const st = E.statusRows(ev);
    push(A("annex-evidence-status", "Material planning evidence — status counts by stage", `Independent stage-aware planning evidence for the current active batches. ${E.evidenceDates(ev)} Counts are the server's own; each batch appears once in the raw-material status list and once in the packing-material list. ${E.DISCLAIMER}`,
      [{ h: "Stage" }, { h: "Material" }, { h: "Planning status" }, { h: "Reading" }, { h: "Batches", n: 1 }],
      st.map((r) => [r.stage, r.kind, r.status, r.reading, fmtInt(r.n)])));
    const mb = E.missingBasisRows(ev, doc);
    if (mb) push(A("annex-evidence-missing", "Material planning evidence — batches with a requirement exception", "Each batch has a requirement exception: a recorded raw-material or packing-material requirement is missing or needs review. An exception is a record issue to resolve: it is not a stock shortage, and not-applicable is never assumed for an absent SKU or route.",
      [{ h: "Product" }, { h: "Batch" }, { h: "Stage" }, { h: "Basis missing" }, { h: "Raw-material evidence" }, { h: "Packing evidence" }, { h: "What to do" }],
      mb.map((r) => [r.product, r.batch, r.stage, r.kinds, r.rmEvidence, r.pmEvidence, r.action])));
    const all = E.evidenceRowsAll(ev, doc);
    if (all) push(A("annex-evidence-rows", "Material planning evidence — every active batch", "One row per active product and batch, in the order the server returned. Present only in the complete report.",
      [{ h: "Product" }, { h: "Batch" }, { h: "Stage" }, { h: "Raw-material status" }, { h: "Packing-material status" }, { h: "Raw-material evidence" }, { h: "Packing evidence" }, { h: "Recipe lines", n: 1 }, { h: "Outstanding", n: 1 }, { h: "Packing lines", n: 1 }],
      all.map((r) => [r.product, r.batch, r.stage, r.rm, r.pm, r.rmEvidence, r.pmEvidence, r.lines[0][1], r.lines[1][1], r.lines[2][1]])));
  }
  const cv = M.constraintsVm(doc);
  if (cv.rows?.length) { const sortedCv = [...cv.rows].sort((a, b) => M.ASSESSMENTS.findIndex((x) => x[0] === a.assessment) - M.ASSESSMENTS.findIndex((x) => x[0] === b.assessment)); const acv = A("annex-constraints", "Material constraint lines — dated book and reservation evidence", "Line evidence from dated book and queue-reservation records, not a physical count. Quantities are in each material's own unit and are never summed across materials, lines or competing reservations. \"Uncovered after reservation\" is a per-material figure; a blank dash is unavailable, not zero. Lines marked \"earlier server basis\" come from an earlier assessment and are not interpreted.",
    [{ h: "Assessment" }, { h: "Kind" }, { h: "Product" }, { h: "Batch" }, { h: "Material" }, { h: "Unit" }, { h: "Required", n: 1 }, { h: "Ready", n: 1 }, { h: "Receiving", n: 1 }, { h: "Available", n: 1 }, { h: "Uncovered after reservation", n: 1 }],
    sortedCv.map((r) => [(M.ASSESSMENTS.find((x) => x[0] === r.assessment) || [, String(r.assessment)])[1], r.kind, r.product_name, r.batch_number, r.material, r.uom, fmtQty(r.required), fmtQty(r.ready), r.receiving === null || r.receiving === undefined ? "—" : fmtQty(r.receiving), fmtQty(r.available), r.shortage === null || r.shortage === undefined ? "—" : fmtQty(r.shortage)])); acv.rowKeys = M.constraintLineKeys(doc, sortedCv); push(acv); }

  const be = M.blockerEvidence(doc);
  if (be?.rows?.length) push(A("annex-blockers", "Queue allocation flags by material — queue trace", `Current-month Production Execution Queue allocation flags matched by product id, batch number and stage${be.traceComplete ? "" : "; the trace is incomplete, so rows may be missing"}. One row per flagged material line. Reasons overlap and no quantity is derived from these records. This is a planning and scheduling diagnostic, separate from the material evidence and the constraint lines; it is not a physical shortage.`,
    [{ h: "Kind" }, { h: "Product" }, { h: "Batch" }, { h: "Stage" }, { h: "Material" }, { h: "Unit" }, { h: "Reason" }],
    be.rows.map((r) => [r.kind === "PM" ? "PM" : "RM", String(r.product_name || (r.product_id !== null && r.product_id !== undefined ? `Product ${r.product_id}` : "—")), r.batch_number || "—", pipelineStateLabel(r.primary_state), r.material || "Unnamed material", r.uom || "—", M.blockerClassLabel(r.blocker_class)])));

  const pr = M.procurementVm(doc);
  if (pr.rows.length) push(A("annex-procurement", "Purchases — observed vouchers by item", "Observed purchase vouchers dated within the period.", [{ h: "Kind" }, { h: "Item" }, { h: "Last voucher" }, { h: "Observed (₹)", n: 1 }], pr.rows.map((r) => [r.kind, r.name, fmtDate(r.last), r.amount === null ? "—" : amt(r.amount)])));

  const al = M.sec(doc, "alerts");
  if (hasPayload(al)) {
    const vm = alertsViewModel({ status: "ok", data: al.data });
    if (vm.state === "ok") { const p = alertsPresentation(vm); push(A("annex-alerts", "Management alerts — all assessments", "Published assessments in the server's rank order. Informational only.", [{ h: "Rank", n: 1 }, { h: "Area" }, { h: "Assessment" }, { h: "Result" }, { h: "Status" }, { h: "Evidence date" }], p.items.map((i) => [i.rank === null ? "—" : fmtInt(i.rank), i.areaLabel, i.title, `${i.figure.text}${i.denominator ? ` of ${fmtInt(i.denominator)}` : ""}`, i.status, i.evidenceDate ? fmtDate(i.evidenceDate) : "—"]))); }
  }
  return out;
}

// Rows are also appended on demand as the on-screen table is scrolled; data-l carries each cell's column name for the narrow card layout.
export function annexRowsHtml(a, from = 0, to = Infinity) {
  return a.rows.slice(from, to).map((r) => `<tr data-act="row">${r.map((c, i) => `<td${a.cols[i]?.n ? ' class="n"' : ""} data-l="${esc(a.cols[i]?.h || "")}">${esc(c)}</td>`).join("")}</tr>`).join("");
}
export function annexTableHtml(a, limit = Infinity) {
  return `<div class="pr-tablewrap"><table class="pr-tbl pr-annex-tbl" data-annex="${esc(a.id)}"><thead><tr>${a.cols.map((c) => `<th${c.n ? ' class="n"' : ""}>${esc(c.h)}</th>`).join("")}</tr></thead><tbody>${annexRowsHtml(a, 0, limit)}</tbody></table></div>`;
}
// The contents page groups the annexures by the report area they support.
const GROUPS = [["Sales Performance", /^annex-(territory|products|skus)$/], ["Production Performance", /^annex-(batches|filling|exceptions|plan|pipeline)$/], ["Materials Inventory", /^annex-(evidence-status|evidence-missing|evidence-rows|constraints|blockers)$/], ["Finance", /^annex-procurement$/], ["Management Alerts", /^annex-alerts$/]];
export const annexGroup = (id) => GROUPS.find(([, re]) => re.test(id))?.[0] || "Other";
export function annexSectionHtml(a, limit = 200) {
  const more = a.rows.length > limit;
  return `<section class="pr-annex" id="${esc(a.id)}"><header><h3>${esc(a.title)}</h3><span class="pr-annex-n">${esc(fmtInt(a.count))} rows</span></header><p class="pr-note">${esc(a.note)}</p>${annexTableHtml(a, limit)}${more ? `<button type="button" class="pr-btn pr-btn-ghost pr-annex-more" data-annex-more="${esc(a.id)}">Show all ${esc(fmtInt(a.count))} rows (showing ${esc(fmtInt(limit))})</button>` : ""}</section>`;
}
export const annexIndexHtml = (list) => (list.length ? `<ol class="pr-annex-index">${list.map((a, i) => `<li><a href="#${esc(a.id)}">Annexure ${String.fromCharCode(65 + i)} · ${esc(a.title)}</a><span>${esc(fmtInt(a.count))}</span></li>`).join("")}</ol>` : "");
