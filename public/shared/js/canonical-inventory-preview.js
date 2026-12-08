import { supabase } from "./supabaseClient.js";

export const canonicalInventoryPreview =
  new URLSearchParams(window.location.search).get("inventoryPreview") === "canonical";

const quantityFormat = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 });

export async function renderCanonicalRates(target, module, itemId, signal) {
  if (!target) return;
  target.textContent = "Loading canonical consumption and MOS…";
  const request = supabase.rpc("inv_material_rates_canonical_preview", {
    p_module: module,
    p_item: itemId,
  });
  const { data, error } = await (signal ? request.abortSignal(signal) : request);
  if (signal?.aborted) return;
  if (error || !data) {
    target.textContent = error ? "Canonical consumption and MOS unavailable." : "No canonical material rates.";
    return;
  }

  const values = [3, 6, 12].map((months) => {
    const value = data[`avg_${months}m`];
    const status = data[`status_${months}m`];
    return `${months} months: ${value == null ? "Unavailable" : quantityFormat.format(value)} (${status})`;
  });
  target.textContent = `Average monthly consumption (${data.uom || "UOM unavailable"}, through ${data.anchor_month}): ${values.join(" · ")}. MOS unavailable · physical stock unverified.`;
}
