// C2 stock/MOS controlled preview (opt-in only): ?inventoryStock=c2. Default readers are unchanged; without the flag this module does nothing.
// Certification is COMPANY-WIDE. It is shown beside, never instead of, the existing stock, and is never used for a godown-specific figure.
import { supabase } from "./supabaseClient.js";
import { describeC2Stock } from "./c2-stock-shadow-display.js";

export const c2StockPreview = new URLSearchParams(window.location.search).get("inventoryStock") === "c2";
export const C2_SCOPE_LABEL = "C2 preview (company-wide, certified)";

const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const qtyFmt = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 });

// Returns Map(stock_item_id -> row) or null when the preview is unavailable (flag off, no permission, switched off, error).
export async function fetchC2Stock(module, itemIds, signal) {
  if (!c2StockPreview) return null;
  const ids = [...new Set((itemIds || []).map(Number).filter(Number.isFinite))].slice(0, 500);
  if (!ids.length) return new Map();
  try {
    const request = supabase.rpc("inv_c2_stock_mos_preview", { p_module: module, p_item_ids: ids });
    const { data, error } = await (signal ? request.abortSignal(signal) : request);
    if (error || !data || data.enabled === false) return null;
    return new Map((data.rows || []).map((r) => [Number(r.stock_item_id), r]));
  } catch {
    return null;
  }
}

// Plain-text rendering used for screens, cards and exports. `row` may be undefined (item outside the map).
export function c2StockText(row) {
  const d = describeC2Stock(row);
  const qty = d.kind === "withheld" ? d.text : d.kind === "negative" ? `${qtyFmt.format(d.qty)} (negative book stock)` : qtyFmt.format(d.qty);
  return { kind: d.kind, qtyText: qty, mosText: d.mosText, text: `${qty} · MOS ${d.mosText}` };
}

export function c2StockCellHtml(row) {
  const t = c2StockText(row);
  return `<span data-c2-kind="${esc(t.kind)}" title="${esc(C2_SCOPE_LABEL)}">${esc(t.qtyText)}</span><br><small>MOS ${esc(t.mosText)}</small>`;
}
