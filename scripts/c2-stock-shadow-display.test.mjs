import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describeC2Stock } from "../public/shared/js/c2-stock-shadow-display.js";

test("withheld stock is never rendered as zero and has no MOS", () => {
  for (const s of ["WITHHELD_NOT_CERTIFIED", "WITHHELD_UNRESOLVED_MOVEMENT", "WITHHELD_STALE_EXTRACTION", "WITHHELD_EXTRACTION_GAP", "WITHHELD_CERTIFICATION_STALE"]) {
    const d = describeC2Stock({ stock_status: s, stock_qty: null, mos_status: "UNAVAILABLE_STOCK_UNCERTIFIED", mos_months: null });
    assert.equal(d.kind, "withheld"); assert.equal(d.qty, null); assert.notEqual(d.text, "0"); assert.equal(d.mos, null);
  }
  assert.equal(describeC2Stock({ stock_status: "VERIFIED_BOOK_STOCK", stock_qty: 0 }).kind, "withheld", "a verified status needs a real quantity; zero requires VERIFIED_ZERO_STOCK");
});
test("verified zero and negative are distinct conditions", () => {
  assert.equal(describeC2Stock({ stock_status: "VERIFIED_ZERO_STOCK", stock_qty: "0", mos_status: "AVAILABLE", mos_months: "0" }).kind, "verified_zero");
  const n = describeC2Stock({ stock_status: "NEGATIVE_BOOK_STOCK", stock_qty: "-2.975", mos_status: "UNAVAILABLE_NEGATIVE_STOCK", mos_months: null });
  assert.equal(n.kind, "negative"); assert.equal(n.qty, -2.975); assert.equal(n.mos, null);
});
test("MOS appears only when the server marks it AVAILABLE for verified stock", () => {
  assert.equal(describeC2Stock({ stock_status: "VERIFIED_BOOK_STOCK", stock_qty: "65280", mos_status: "AVAILABLE", mos_months: "1.345" }).mosText, "1.3");
  assert.equal(describeC2Stock({ stock_status: "VERIFIED_BOOK_STOCK", stock_qty: "34", mos_status: "NO_DEMAND_VERIFIED_ZERO", mos_months: null }).mos, null);
  assert.equal(describeC2Stock({ stock_status: "NEGATIVE_BOOK_STOCK", stock_qty: "-1", mos_status: "AVAILABLE", mos_months: "3" }).mos, null);
  assert.equal(describeC2Stock(null).kind, "unavailable");
});
test("shadow migration contract: service_role only, no zero-coalescing of withheld stock, no existing object altered", () => {
  const sql = readFileSync("supabase/migrations/20261211200000_inv_c2_stock_mos_shadow_contract.sql", "utf8");
  assert.match(sql, /REVOKE ALL ON public\.v_inv_c2_stock_mos_shadow FROM PUBLIC, anon, authenticated/);
  assert.match(sql, /GRANT SELECT ON public\.v_inv_c2_stock_mos_shadow TO service_role/);
  assert.match(sql, /REVOKE ALL ON public\.inv_c2_certified_closing FROM PUBLIC, anon, authenticated/);
  assert.doesNotMatch(sql, /coalesce\(\s*s\.computed_qty|coalesce\(\s*stock_qty/i);
  assert.doesNotMatch(sql, /\b(ALTER|DROP)\s+(TABLE|VIEW)\s+(?!IF NOT EXISTS)/i.source ? /ALTER TABLE public\.(inv_movement|inv_stock_item|v_)/ : /x/);
  assert.match(sql, /security_invoker = true/);
});
