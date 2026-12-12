import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const mod = read("public/shared/js/c2-stock-preview.js");
const explorer = read("public/shared/js/stock-purchase-explorer.js");
const pec = read("public/shared/js/procurement-execution-console.js");
const operational = read("public/shared/js/operational-stock.js");
const mig = read("supabase/migrations/20261211210000_inv_c2_preview_access.sql");

test("flag is opt-in only (?inventoryStock=c2) and fails closed", () => {
  assert.match(mod, /get\("inventoryStock"\) === "c2"/);
  assert.match(mod, /if \(!c2StockPreview\) return null;/);
  assert.match(mod, /data\.enabled === false\) return null/);
});
test("ordinary readers keep the reported source and use the operational contract", () => {
  assert.match(explorer, /inv_explorer_stock_snapshot_alias/, "Stock Snapshot reads the canonical alias RPC (stock-view shape retained)");
  assert.match(pec, /from\("v_stock_current_by_item"\)/);
  assert.match(explorer, /fetchOperationalStock\("stock-purchase-explorer"/);
  assert.match(pec, /fetchOperationalStock\("procurement-execution-console"/);
  assert.match(operational, /supabase\.rpc\("inv_operational_stock"/);
  assert.doesNotMatch(explorer + pec, /c2StockPreview|C2 preview/);
  assert.doesNotMatch(explorer + pec, /inv_c2_certified_closing|v_inv_c2_stock_mos_shadow/, "clients use the permissioned RPC only");
});
test("C2 values are labelled company-wide and never used for the godown receiving views", () => {
  assert.match(mod, /company-wide/);
  const rm = explorer.slice(explorer.indexOf("function rmReceivingRowHtml"), explorer.indexOf("function rmReceivingRowHtml") + 900);
  assert.doesNotMatch(rm, /operationalStock|fetchOperationalStock/);
});
test("RPC requires both permissions, has a kill switch and is closed to anon", () => {
  assert.match(mig, /require_permission\('module:' \|\| p_module, false\)/);
  assert.match(mig, /require_permission\('module:inventory-c2-preview', false\)/);
  assert.match(mig, /inv_c2_preview_control/);
  assert.match(mig, /REVOKE ALL ON FUNCTION public\.inv_c2_stock_mos_preview\(text, bigint\[\]\) FROM PUBLIC, anon;/);
});
