import { supabase } from "./supabaseClient.js";

const inventoryMode = new URLSearchParams(window.location.search).get("inventoryPreview");

// Explicit read-only canonical preview (?inventoryPreview=canonical): writers are disabled where a module has them.
export const canonicalInventoryPreview = inventoryMode === "canonical";

// Production default (C1): canonical consumption and qualified-rate readers. "?inventoryPreview=legacy" is the client rollback switch.
export const canonicalConsumption = inventoryMode !== "legacy";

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
