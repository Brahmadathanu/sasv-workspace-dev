// Deterministic Fill Planner response fixtures shaped like public.calc_fill_plan (policy coverage-20261215).
// The numbers are PINNED expectations from docs/fill-planner/PRODUCTION_RELEASE_20261215.md for product 247 (Sahacharadi Thailam).
// They are test inputs for the client only — the client never recomputes an allocation from them.

export const PRODUCT_247 = { id: 247, item: "Sahacharadi Thailam", uom_base: "kg", conv: "0.91" };

// sku_id, label, pack (kg per pack, exact), IK stock/demand, OK stock/demand
export const SKUS_247 = [
  { id: 295, pack_size: 100, uom: "mL", pack: "0.091", IK: [1021, 99], OK: [175, 24] },
  { id: 296, pack_size: 200, uom: "mL", pack: "0.182", IK: [2268, 154], OK: [816, 63] },
  { id: 297, pack_size: 450, uom: "mL", pack: "0.4095", IK: [0, 57], OK: [0, 21] },
  { id: 299, pack_size: 5000, uom: "mL", pack: "4.55", IK: [0, 4], OK: [0, 2] },
];

// exact decimal multiply: integer units × decimal string
function mul(units, dec) {
  const [ip, fp = ""] = dec.split(".");
  const big = BigInt(units) * BigInt(ip + fp);
  const s = big.toString().padStart(fp.length + 1, "0");
  const i = s.slice(0, s.length - fp.length);
  const f = s.slice(s.length - fp.length).replace(/0+$/, "");
  return i + (f ? "." + f : "");
}
function add(a, b) {
  const sc = Math.max((a.split(".")[1] || "").length, (b.split(".")[1] || "").length);
  const g = (x) => BigInt(x.replace(".", "") + "0".repeat(sc - (x.split(".")[1] || "").length));
  const s = (g(a) + g(b)).toString().padStart(sc + 1, "0");
  const f = s.slice(s.length - sc).replace(/0+$/, "");
  return s.slice(0, s.length - sc) + (f ? "." + f : "");
}
function sub(a, b) {
  const sc = Math.max((a.split(".")[1] || "").length, (b.split(".")[1] || "").length);
  const g = (x) => BigInt(x.replace(".", "") + "0".repeat(sc - (x.split(".")[1] || "").length));
  const s = (g(a) - g(b)).toString().padStart(sc + 1, "0");
  const f = s.slice(s.length - sc).replace(/0+$/, "");
  return s.slice(0, s.length - sc) + (f ? "." + f : "");
}

/** alloc: { [skuId]: { IK:[urgent, auto], OK:[urgent, auto] } }   excluded: [skuIds] */
export function makeResponse({ bulk, alloc, excluded = [], status, residualReason, warnings = [], targetMos = 1.725806, skus = SKUS_247, item = PRODUCT_247.item, productId = PRODUCT_247.id, overrides = {} }) {
  const rows = [];
  let urgentBulk = "0";
  let autoBulk = "0";
  for (const s of skus) {
    for (const rc of ["IK", "OK"]) {
      const [stock, demand] = s[rc];
      const [urgent, auto] = (alloc[s.id] && alloc[s.id][rc]) || [0, 0];
      const isEx = excluded.includes(s.id);
      const ub = mul(urgent, s.pack);
      const ab = mul(auto, s.pack);
      urgentBulk = add(urgentBulk, ub);
      autoBulk = add(autoBulk, ab);
      rows.push({
        sku_id: s.id, pack_size: s.pack_size, uom: s.uom, pack: s.pack, region_id: rc === "IK" ? 1 : 2, region_code: rc,
        stock, stock_date: "2026-12-15", raw: demand, effective: demand, delta: 0, forecast_missing: false,
        avg12: demand, nz12: 12, guarded_raw: demand, demand,
        pre_mos: demand ? stock / demand : null, post_mos: demand ? stock / demand : null,
        excluded: isEx, cap_mos: null, limit: 1000000, urgent, auto, total_units: urgent + auto,
        urgent_base_qty: ub, auto_base_qty: ab, used_base_qty: add(ub, ab),
        reason: isEx ? "excluded" : auto > 0 ? "balanced" : demand === 0 ? "no_demand" : "pack_does_not_fit",
        ...(auto ? { post_mos: (stock + auto) / demand } : {}),
      });
    }
  }
  const used = add(urgentBulk, autoBulk);
  const body = {
    policy: "coverage-20261215", calculated_at: "2026-12-15T10:00:00Z", forecast_month: "2027-01-01",
    product_id: productId, item, uom_base: "kg", conversion_to_base: PRODUCT_247.conv,
    available_bulk: bulk, urgent_bulk: urgentBulk, auto_bulk: autoBulk, used_bulk: used, residual_bulk: sub(bulk, used),
    status: status || (urgentBulk !== "0" ? (autoBulk !== "0" ? "mixed" : "urgent_only") : autoBulk !== "0" ? "automatic" : "unallocated"),
    residual_reason: residualReason || "pack_does_not_fit",
    target_mos: targetMos, warnings, rows,
  };
  return { ...body, ...overrides };
}

export const PLAN_240 = () =>
  makeResponse({ bulk: "240", alloc: { 295: { OK: [0, 1] }, 297: { IK: [0, 214], OK: [0, 94] }, 299: { IK: [0, 16], OK: [0, 9] } } });
export const PLAN_480 = () =>
  makeResponse({ bulk: "480", targetMos: 3.556452, alloc: { 295: { OK: [0, 21] }, 297: { IK: [0, 441], OK: [0, 193] }, 299: { IK: [0, 33], OK: [0, 15] } } });
export const EXPECT = {
  240: { used: "239.967", residual: "0.033", units: { 295: [0, 1], 296: [0, 0], 297: [214, 94], 299: [16, 9] } },
  480: { used: "479.934", residual: "0.066", units: { 295: [0, 21], 296: [0, 0], 297: [441, 193], 299: [33, 15] } },
};
