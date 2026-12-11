import { supabase } from "./supabaseClient.js";

const quantityFormat = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 });
const mosFormat = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });

export async function fetchOperationalStock(module, itemIds, signal) {
  const ids = [...new Set(itemIds.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))];
  const result = new Map();
  const batches = [];
  for (let offset = 0; offset < ids.length; offset += 500) batches.push(ids.slice(offset, offset + 500));
  await Promise.all(batches.map(async (batch) => {
    try {
      const request = supabase.rpc("inv_operational_stock", { p_module: module, p_item_ids: batch });
      const { data, error } = await (signal ? request.abortSignal(signal) : request);
      if (error || !data?.enabled || data.scope !== "COMPANY" || !Array.isArray(data.rows)) return;
      for (const row of data.rows) result.set(Number(row.stock_item_id), row);
    } catch {
      // The reported quantity remains available independently of certification.
    }
  }));
  return result;
}

function numberOrNull(value) {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function describeOperationalStock(row, reportedQty) {
  const certified = numberOrNull(row?.stock_qty);
  const verified = (row?.stock_status === "VERIFIED_BOOK_STOCK" && certified > 0)
    || (row?.stock_status === "VERIFIED_ZERO_STOCK" && certified === 0);
  const certifiedNegative = row?.stock_status === "NEGATIVE_BOOK_STOCK" && certified < 0;
  const qty = verified || certifiedNegative ? certified : numberOrNull(reportedQty);
  const months = numberOrNull(row?.mos_months);
  const available = verified && row.mos_status === "AVAILABLE" && months != null && months >= 0;
  const status = verified ? "Verified" : certifiedNegative ? "Negative stock" :
    qty == null ? "Stock unavailable" : qty < 0 ? "Negative stock · unverified" : "Unverified";
  return {
    qty,
    kind: qty < 0 ? "negative" : verified ? "verified" : "unverified",
    qtyText: qty == null ? "—" : quantityFormat.format(qty),
    status,
    mosText: available ? mosFormat.format(months) : "unavailable",
  };
}

export function operationalStockHtml(row, reportedQty) {
  const stock = describeOperationalStock(row, reportedQty);
  return `<span data-stock-status="${stock.kind}">${stock.qtyText} <small>${stock.status}</small></span><br><small>MOS ${stock.mosText}</small>`;
}

export async function renderOperationalStock(target, module, itemId) {
  target.textContent = "Loading company-wide stock…";
  const stock = await fetchOperationalStock(module, [itemId]);
  if (!target.isConnected) return;
  const row = stock.get(Number(itemId));
  let reported;
  if (describeOperationalStock(row).qty == null) {
    try {
      const { data } = await supabase.from("v_stock_current_by_item")
        .select("qty_on_hand,source_kind").eq("inv_stock_item_id", itemId);
      reported = ["rm", "plm", "consumables"].map((kind) =>
        data?.find((entry) => entry.source_kind === kind)?.qty_on_hand
      ).find((qty) => qty != null) ?? data?.[0]?.qty_on_hand;
    } catch {
      // An unavailable reported quantity stays unknown.
    }
  }
  if (target.isConnected) target.innerHTML = "Company-wide stock: " + operationalStockHtml(row, reported);
}
