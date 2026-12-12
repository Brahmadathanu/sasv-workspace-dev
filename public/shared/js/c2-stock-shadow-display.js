// C2 stock/MOS display semantics. Wired ONLY behind the opt-in flag ?inventoryStock=c2 (see c2-stock-preview.js); no default reader uses it.
// Input row = one row of public.v_inv_c2_stock_mos_shadow. A withheld quantity is never shown as zero, a negative book
// stock is a distinct condition, and MOS is shown only when the server says AVAILABLE.
const WITHHELD_LABEL = {
  WITHHELD_NOT_CERTIFIED: "Not certified",
  WITHHELD_CERTIFICATION_STALE: "Certification outdated",
  WITHHELD_EXTRACTION_GAP: "Tally extraction gap",
  WITHHELD_STALE_EXTRACTION: "Tally data not current",
  WITHHELD_UNRESOLVED_MOVEMENT: "Unresolved movement",
};
const MOS_LABEL = {
  UNAVAILABLE_STOCK_UNCERTIFIED: "Unavailable: stock not certified",
  UNAVAILABLE_NEGATIVE_STOCK: "Unavailable: negative book stock",
  UNAVAILABLE_RATE_UNQUALIFIED: "Unavailable: consumption rate not qualified",
  NO_DEMAND_VERIFIED_ZERO: "No demand (verified zero consumption)",
};

export function describeC2Stock(row) {
  if (!row || typeof row !== "object") return { kind: "unavailable", text: "Unavailable", qty: null, mos: null, mosText: "Unavailable" };
  const status = String(row.stock_status || "");
  const hasQty = row.stock_qty !== null && row.stock_qty !== undefined && row.stock_qty !== "";
  const qty = hasQty ? Number(row.stock_qty) : null;
  let kind, text;
  if (status === "VERIFIED_BOOK_STOCK" && Number.isFinite(qty) && qty > 0) { kind = "verified"; text = String(qty); }
  else if (status === "VERIFIED_ZERO_STOCK" && qty === 0) { kind = "verified_zero"; text = "0"; }
  else if (status === "NEGATIVE_BOOK_STOCK" && Number.isFinite(qty) && qty < 0) { kind = "negative"; text = `${qty} (negative book stock)`; }
  else { kind = "withheld"; text = WITHHELD_LABEL[status] || "Withheld"; }
  const mosOk = row.mos_status === "AVAILABLE" && (kind === "verified" || kind === "verified_zero") && Number.isFinite(Number(row.mos_months));
  const mos = mosOk ? Number(row.mos_months) : null;
  const mosText = mosOk ? mos.toFixed(1) : MOS_LABEL[row.mos_status] || "Unavailable";
  return { kind, text, qty: kind === "withheld" ? null : qty, mos, mosText };
}
