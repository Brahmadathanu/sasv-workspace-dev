// Periodic Management Reporting: the material priority matrix (raw, packing and indirect materials), ONE model for the screen, the PDF and the infographic.
// It only arranges what the server supplied (priorityView): ranks, batch counts, cause distinctions and, where the server supplied them, requirement quantities
// (gross requirement, stock, eligible open indents, net requirement). Nothing is calculated, estimated or defaulted here: a quantity the server did not supply is
// a dash with a stated reason, never zero. Physical deficits and allocation conflicts (batch counts) are never presented as procurement requirements.
import { fmtInt, fmtQty, fmtDate } from "./periodic-reporting-contract.js?v=20261226-pr34";
import { QTY_STATES } from "./periodic-reporting-evidence.js?v=20261226-pr34";

const q = (v, uom) => (v === null || v === undefined ? "—" : `${fmtQty(v)}${uom ? ` ${uom}` : ""}`);
export const BASIS = Object.freeze({
  RM: "Batch counts: recorded book stock against batch requirements, in queue order (not a physical count). Quantities: the procurement plan for the month, net of stock and open indents.",
  PM: "Batch counts: recorded book stock against batch requirements, in queue order (not a physical count). Quantities: the procurement plan for the month, net of stock and open indents.",
  IND: "The monthly plan and recorded consumption, net of stock and open indents (not a physical shortage).",
});
const NO_QTY = "Requirement quantities for this material kind are not supplied by the server yet, so none are shown. A dash is never a zero.";

const MONTH = (d) => { try { return new Date(`${d}T00:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" }); } catch { return d; } };
/** One scope line for every surface: the planning month and stock date once, then what each unusual state means. */
function qtyNote(qs, items) {
  if (!qs || !qs.month) return "";
  const states = [...new Set(items.map((i) => i.q?.state).filter((x) => x && QTY_STATES[x]))];
  return `Quantities: procurement plan for ${MONTH(qs.month)}${qs.stockAsOf ? `, stock as of ${fmtDate(qs.stockAsOf)}` : ""}, normal plan. Net of stock and open indents, rounded to the minimum order quantity. Queue allocation deficits are a separate measure and are not added.${states.length ? ` ${states.map((x) => QTY_STATES[x].charAt(0).toUpperCase() + QTY_STATES[x].slice(1)).join(". ")}.` : ""}`;
}
/** pv = E.priorityView(doc, n). Returns { kinds: [...] } with one entry per material kind that has a reading, or null. */
export function matrixModel(pv) {
  if (!pv) return null;
  const kinds = [];
  for (const k of pv.kinds || []) {
    const hasQty = k.items.some((i) => i.q && i.q.gross !== null), qs = pv.quantities || null;
    kinds.push({ kind: k.kind, name: k.name, tag: k.kind, basis: BASIS[k.kind], hasQty, shown: k.shown, ranked: k.ranked, complete: k.complete,
      lead: `${fmtInt(k.actionable)} of ${fmtInt(k.assessed)} batches need attention: ${fmtInt(k.deficit)} with a recorded stock deficit, ${fmtInt(k.competing)} competing for the same stock.`,
      cols: hasQty ? ["#", "Material", "Unit", "Batches", "Deficit", "Competing", "Gross requirement", "In stock", "On open indents", "Still to procure"] : ["#", "Material", "Unit", "Batches", "Deficit", "Competing"],
      rows: k.items.map((i) => ({ rank: i.rank, name: i.name, uom: i.uom || "", provisional: i.q?.state === "PROVISIONAL",
        cells: [fmtInt(i.rank), i.q?.state === "PROVISIONAL" ? `${i.name} (provisional)` : i.name, i.uom || "mixed", fmtInt(i.affected), fmtInt(i.deficit), fmtInt(i.competing),
          ...(hasQty ? [q(i.q?.gross), q(i.q?.stock), q(i.q?.open), q(i.q?.net)] : [])],
        // the compact line: batch causes first, then the quantities if the server supplied them
        compact: `${fmtInt(i.affected)} batch${i.affected === 1 ? "" : "es"} · ${fmtInt(i.deficit)} deficit · ${fmtInt(i.competing)} competing${i.q?.net !== null && i.q?.net !== undefined ? `${i.q.open ? ` · ${fmtQty(i.q.open)}${i.uom ? ` ${i.uom}` : ""} on open indents` : ""} · ${fmtQty(i.q.net)}${i.uom ? ` ${i.uom}` : ""} still to procure${i.q.state === "PROVISIONAL" ? " (provisional)" : ""}` : i.q && QTY_STATES[i.q.state] ? ` · ${QTY_STATES[i.q.state]}` : ""}`,
        qty: i.q || null })),
      note: hasQty ? qtyNote(qs, k.items) : (qs?.note || NO_QTY) });
  }
  const iv = pv.indView;
  if (iv) kinds.push({ kind: "IND", name: "Indirect materials (consumables and fuel)", tag: "IND", basis: BASIS.IND, hasQty: true, shown: iv.shown, ranked: iv.ranked, complete: iv.complete,
    lead: iv.headline, cols: ["#", "Item", "Unit", "Gross requirement", "In stock", "On open indents", "Still needed", "Basis"],
    rows: iv.items.map((i) => ({ rank: i.rank, name: i.name, uom: i.uom || "", provisional: i.provisional,
      cells: [fmtInt(i.rank), i.provisional ? `${i.name} (early indication)` : i.name, i.uom || "—", q(i.gross), q(i.stock), q(i.open), q(i.net), i.basis ? i.basis.replace(/^Based on/, "Based on") : "—"],
      compact: `${i.net === null ? "" : `${fmtQty(i.net)}${i.uom ? ` ${i.uom}` : ""} needed · `}${i.stock === null ? "stock not recorded" : `${fmtQty(i.stock)} in stock`}${i.open ? ` · ${fmtQty(i.open)} on open indents` : ""}${i.provisional ? " · early indication" : ""}`,
      qty: { gross: i.gross, stock: i.stock, open: i.open, net: i.net } })),
    note: iv.note || "" });
  return kinds.length ? { kinds } : null;
}

/** Widths for the PDF tables (points, 490 usable). */
export const pdfWidths = (cols) => (cols.length === 10 ? [18, 120, 30, 36, 36, 46, 62, 42, 50, 50] : cols.length === 8 ? [18, 130, 32, 62, 52, 62, 58, 76] : [24, 220, 50, 60, 60, 66]);
export const numericCol = (name) => !["Material", "Item", "Unit", "Basis"].includes(name);
export { fmtDate };
