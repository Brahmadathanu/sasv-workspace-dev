import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const shared = new URL("../public/shared/js/", import.meta.url);
const ratesSource = readFileSync(new URL("canonical-inventory-preview.js", shared), "utf8")
  .replace(/^import .*;$/m, "")
  .replaceAll("export ", "");

test("MOS preview distinguishes a verified zero from withheld consumption and stock", async () => {
  const target = {};
  const context = vm.createContext({
    URLSearchParams,
    window: { location: { search: "?inventoryPreview=canonical" } },
    supabase: {
      async rpc(name, params) {
        assert.equal(name, "inv_material_rates_canonical_preview");
        assert.equal(params.p_module, "mrp-material-board");
        assert.equal(params.p_item, 283);
        return {
          data: {
            uom: "Kg", anchor_month: "2026-11-01",
            avg_3m: 0, status_3m: "VERIFIED_ZERO",
            avg_6m: null, status_6m: "UNRESOLVED_IDENTITIES",
            avg_12m: 3.4, status_12m: "VALID",
            mos_months: null, physical_stock_qty: null,
          },
        };
      },
    },
    target,
  });
  await vm.runInContext(
    ratesSource + '\nrenderCanonicalRates(target, "mrp-material-board", 283);',
    context,
  );
  assert.match(target.textContent, /3 months: 0 \(VERIFIED_ZERO\)/);
  assert.match(target.textContent, /6 months: Unavailable \(UNRESOLVED_IDENTITIES\)/);
  assert.match(target.textContent, /12 months: 3\.4 \(VALID\)/);
  assert.match(target.textContent, /MOS unavailable · physical stock unverified/);
});

test("Explorer canonical error returns through the canonical-default branch before legacy fallback", () => {
  const source = readFileSync(new URL("stock-purchase-explorer.js", shared), "utf8");
  const summary = source.slice(source.indexOf("async function loadConsumptionSummary("));
  assert.match(summary, /if \(canonicalConsumption\) \{\s*return loadCanonicalConsumption\(/);
  assert.ok(summary.indexOf("return loadCanonicalConsumption(") < summary.indexOf("return await fallbackLoadConsumptionSummary("));
});
