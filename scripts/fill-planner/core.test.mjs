import test from "node:test";
import assert from "node:assert/strict";
import {
  toDecimal, addDecimal, compareDecimal, sumDecimals, parseBulk, parseUnits, buildRequest, classifyRpcError,
  buildPlan, PlanShapeError, classifyWarnings, planText, workingsSections, workingsText, safeText, rowStatus, forecastMonth, coverOf, isDecisionNote } from "../../public/shared/js/fill-planner-core.js";
import { PLAN_240, PLAN_480, EXPECT, makeResponse, SKUS_247 } from "./fixtures.mjs";

test("decimal helpers are exact where doubles are not", () => {
  assert.equal(addDecimal("0.1", "0.2"), "0.3");
  assert.equal(addDecimal("239.967", "0.033"), "240");
  assert.equal(addDecimal("1e-7", "0"), "0.0000001");
  assert.equal(toDecimal(1e21), "1000000000000000000000");
  assert.equal(toDecimal("007.500"), "7.5");
  assert.equal(toDecimal("abc"), null);
  assert.equal(toDecimal(NaN), null);
  assert.equal(compareDecimal("0.30", "0.3"), 0);
  assert.equal(compareDecimal("10", "9.99999999999999999999"), 1);
  assert.equal(sumDecimals(["0.091", "126.126", "113.75"]), "239.967");
  assert.equal(addDecimal("-1.5", "1.5"), "0");
});

test("parseBulk validates and keeps the exact string", () => {
  assert.deepEqual(parseBulk("240"), { ok: true, value: "240" });
  assert.equal(parseBulk(" 0.0001 ").value, "0.0001");
  assert.equal(parseBulk("1000000000000000000").ok, true);
  for (const bad of ["", "0", "0.0", "-5", "1e3", "abc", "1,5", "1000000000000000001", "1." + "1".repeat(33)])
    assert.equal(parseBulk(bad).ok, false, bad);
});

test("parseUnits accepts whole packs only", () => {
  assert.equal(parseUnits("5").value, 5);
  assert.equal(parseUnits("2147483647").ok, true);
  for (const bad of ["", "0", "-1", "1.5", "2147483648", "1e2", "abc"]) assert.equal(parseUnits(bad).ok, false, bad);
});

test("buildRequest always sends all four named args and empty arrays", () => {
  const r = buildRequest({ productId: "247", bulk: "240", urgentLines: [], excluded: [] });
  assert.equal(r.ok, true);
  assert.deepEqual(r.request, { p_product_id: 247, p_bulk_base_qty: "240", p_urgent: [], p_excluded: [] });
});

test("buildRequest consolidates duplicate SKU-region lines transparently", () => {
  const r = buildRequest({
    productId: 247, bulk: "240",
    urgentLines: [
      { skuId: "299", region: "OK", units: "1" },
      { skuId: "299", region: "OK", units: "2" },
      { skuId: "299", region: "IK", units: "1" },
      { skuId: "", region: "", units: "" },
    ],
    excluded: [296, 296],
  });
  assert.equal(r.ok, true);
  assert.deepEqual(r.request.p_urgent, [{ sku_id: 299, region_code: "OK", units: 3 }, { sku_id: 299, region_code: "IK", units: 1 }]);
  assert.deepEqual(r.request.p_excluded, [296]);
  assert.equal(r.merged.length, 1);
  assert.match(r.merged[0], /1 \+ 2/);
});

test("buildRequest rejects invalid and conflicting input", () => {
  const e = (o) => buildRequest({ productId: 247, bulk: "240", urgentLines: [], excluded: [], ...o });
  assert.equal(e({ productId: "" }).ok, false);
  assert.equal(e({ bulk: "0" }).errors[0].field, "bulk");
  assert.equal(e({ urgentLines: [{ skuId: "299", region: "XX", units: "1" }] }).ok, false);
  assert.equal(e({ urgentLines: [{ skuId: "299", region: "OK", units: "1.5" }] }).ok, false);
  assert.equal(e({ urgentLines: [{ skuId: "299", region: "OK", units: "0" }] }).ok, false);
  assert.equal(e({ urgentLines: [{ skuId: "", region: "OK", units: "2" }] }).ok, false);
  const c = e({ urgentLines: [{ skuId: "299", region: "OK", units: "1" }], excluded: [299] });
  assert.equal(c.ok, false);
  assert.match(c.errors[0].message, /excluded/);
  assert.equal(e({ urgentLines: [{ skuId: "299", region: "OK", units: "2147483647" }, { skuId: "299", region: "OK", units: "1" }] }).ok, false);
  const many = Array.from({ length: 129 }, (_, i) => ({ skuId: String(i + 1), region: "IK", units: "1" }));
  assert.equal(e({ urgentLines: many }).ok, false);
  assert.equal(e({ excluded: Array.from({ length: 65 }, (_, i) => i + 1) }).ok, false);
});

test("RPC errors are classified and never become empty plans", () => {
  assert.equal(classifyRpcError({ code: "42501", message: "permission denied" }).kind, "denied");
  assert.equal(classifyRpcError({ code: "22023", message: "Urgent exceeds bulk" }).kind, "invalid");
  assert.equal(classifyRpcError({ code: "PGRST301", message: "JWT expired" }).kind, "session");
  assert.equal(classifyRpcError({ message: "JWT expired" }).kind, "session");
  assert.equal(classifyRpcError({ message: "TypeError: Failed to fetch" }).kind, "transport");
  assert.equal(classifyRpcError({ name: "AbortError", message: "aborted" }).kind, "timeout");
  assert.equal(classifyRpcError({ fillPlannerTimeout: true, message: "timed out" }).kind, "timeout");
  assert.equal(classifyRpcError({ code: "PGRST202", message: "not found" }).kind, "contract");
  assert.equal(classifyRpcError({ code: "XX000", message: "boom" }).kind, "server");
});

test("buildPlan rejects malformed and legacy responses", () => {
  for (const bad of [null, undefined, [], [{ sku_id: 1 }], "x", { rows: "no" }, { rows: [] }])
    assert.throws(() => buildPlan(bad, 247), PlanShapeError);
  assert.throws(() => buildPlan(PLAN_240(), 999), /different product/);
  const noRegion = PLAN_240();
  noRegion.rows[0].region_code = "ZZ";
  assert.throws(() => buildPlan(noRegion, 247), PlanShapeError);
  const frac = PLAN_240();
  frac.rows[0].auto = 1.5;
  assert.throws(() => buildPlan(frac, 247), PlanShapeError);
});

for (const [bulk, mk] of [["240", PLAN_240], ["480", PLAN_480]]) {
  test(`Sahacharadi ${bulk} kg pinned baseline renders server quantities exactly`, () => {
    const plan = buildPlan(mk(), 247);
    const ex = EXPECT[bulk];
    assert.equal(plan.totals.used_bulk, ex.used);
    assert.equal(plan.totals.residual_bulk, ex.residual);
    assert.deepEqual(plan.checks, []);
    for (const s of plan.skus) {
      const [ik, ok] = ex.units[s.sku_id];
      assert.equal(s.rows.find((r) => r.region_code === "IK").total_units, ik, `${s.label} IK`);
      assert.equal(s.rows.find((r) => r.region_code === "OK").total_units, ok, `${s.label} OK`);
    }
    assert.equal(plan.skus.length, 4);
    assert.equal(plan.overall.base, ex.used);
    assert.equal(plan.regions.length, 2);
    const text = planText(plan, { p_urgent: [], p_excluded: [] });
    for (const s of plan.skus) {
      const [ik, ok] = ex.units[s.sku_id];
      if (ik > 0) assert.ok(text.includes(`${s.label} x ${ik} Nos`), `${s.label} IK in copy`);
      if (ok > 0) assert.ok(text.includes(`${s.label} x ${ok} Nos`), `${s.label} OK in copy`);
    }
  });
}

test("urgent-only, mixed and excluded plans keep every row visible and agree with totals", () => {
  const urgentOnly = makeResponse({ bulk: "4.55", alloc: { 299: { OK: [1, 0] } }, residualReason: "no_demand" });
  const p = buildPlan(urgentOnly, 247);
  assert.equal(p.status, "urgent_only");
  assert.equal(p.rows.length, 8);
  assert.equal(p.totals.residual_bulk, "0");
  assert.deepEqual(p.checks, []);
  assert.equal(rowStatus(p.rows.find((r) => r.sku_id === 299 && r.region_code === "OK")), "Urgent");

  const mixed = makeResponse({ bulk: "240", excluded: [296], alloc: { 299: { OK: [1, 8] }, 297: { IK: [0, 214], OK: [0, 94] } } });
  const m = buildPlan(mixed, 247);
  assert.equal(m.status, "mixed");
  assert.equal(rowStatus(m.rows.find((r) => r.sku_id === 296)), "Excluded");
  assert.equal(m.skus.find((s) => s.sku_id === 296).excluded, true);

  const allEx = makeResponse({ bulk: "240", excluded: SKUS_247.map((s) => s.id), alloc: {}, status: "unallocated", residualReason: "all_excluded" });
  const a = buildPlan(allEx, 247);
  assert.equal(a.totals.residual_bulk, "240");
  const warn = classifyWarnings(a);
  assert.equal(warn[0].kind, "residual");
  assert.match(warn[0].items[0], /240 kg.*Every SKU was excluded/);
});

test("warnings distinguish existing, increased and newly excessive cover plus data gaps", () => {
  const r = makeResponse({ bulk: "240", alloc: { 295: { IK: [0, 5], OK: [0, 4] }, 296: { OK: [0, 10] } }, warnings: ["Server says hello <b>x</b>"] });
  const rows = r.rows;
  const set = (sku, rc, patch) => Object.assign(rows.find((x) => x.sku_id === sku && x.region_code === rc), patch);
  set(295, "IK", { pre_mos: 14, post_mos: 15 }); // existing > 12, auto added -> increased
  set(296, "OK", { pre_mos: 8, post_mos: 13.5 }); // newly excessive
  set(296, "IK", { pre_mos: 20, post_mos: 20 }); // existing, none added
  set(297, "IK", { forecast_missing: true });
  set(297, "OK", { stock_date: null });
  set(299, "IK", { reason: "coverage_cap", cap_mos: 3 });
  const kinds = Object.fromEntries(classifyWarnings(buildPlan(r, 247)).map((g) => [g.kind, g]));
  for (const k of ["existing-excess", "increased-excess", "new-excess", "missing-forecast", "missing-stock", "slow-mover", "server", "residual"])
    assert.ok(kinds[k], k);
  assert.equal(kinds["server"].items[0], "Server says hello <b>x</b>"); // carried as plain text only
  assert.match(kinds["new-excess"].items[0], /not a limit/);
});

test("plan text and workings derive from the same response and agree with the displayed rows", () => {
  const plan = buildPlan(PLAN_240(), 247);
  const req = { p_urgent: [{ sku_id: 299, region_code: "OK", units: 1 }], p_excluded: [296] };
  const sections = workingsSections(plan, req);
  const text = workingsText(sections, plan);
  const ids = sections.map((s) => s.id);
  assert.deepEqual(ids.slice(0, 2), ["inputs", "rules"]);
  assert.equal(ids.at(-1), "bulk");
  assert.equal(ids.length, 2 + plan.rows.length + 1); // one block per pack size and region
  assert.match(text, /^# CALCULATION WORKINGS - /);
  assert.match(text, /forecast_month = 2027-01-01/);
  assert.match(text, /residual_bulk = available_bulk - used_bulk = 240 - 239\.967 = 0\.033 kg/);
  assert.match(text, /excluded = 200 mL/);
  for (const r of plan.rows.filter((x) => !x.excluded)) {
    const needle = `total = urgent + auto = ${r.urgent} + ${r.auto} = ${r.total_units} packs`;
    assert.ok(text.includes(needle), needle);
    assert.ok(text.includes(`bulk = total * pack = ${r.total_units} * ${r.pack} = ${r.used_base_qty} kg`), r.label);
  }
  // every line is `name = value` or `name = expression = value` so a script can split it
  for (const s of sections) for (const l of s.lines) assert.ok(/^[A-Za-z_0-9]+ = /.test(l), l);
  assert.doesNotMatch(text, /benefit|-1e9|1e9|score/i);
});

test("page notes leave out the residual and missing-snapshot boxes (chip and workings carry them)", () => {
  const plan = buildPlan(PLAN_240(), 247);
  const kinds = classifyWarnings(plan).filter(isDecisionNote).map((g) => g.kind);
  assert.ok(!kinds.includes("residual") && !kinds.includes("missing-stock") && !kinds.includes("server"));
});

test("planText is the simple floor format: date, product, bulk, packs per region", () => {
  const plan = buildPlan(PLAN_240(), 247);
  const text = planText(plan);
  const L = text.split("\n");
  assert.match(L[0], /^Date: \d{1,2}\/\d{1,2}\/\d{4}, \d{1,2}:\d{2}:\d{2} [AP]M$/);
  assert.equal(L[1], "Product: Sahacharadi Thailam");
  assert.equal(L[2], "Bulk: 240 kg");
  assert.equal(L[3], "");
  assert.equal(L[4], "FILL PLAN FOR REMAINING BULK");
  assert.equal(L[5], "Region IK:");
  assert.ok(L.includes("Region OK:"));
  assert.ok(L.some((l) => /^.+ x \d+ Nos$/.test(l)));
  assert.doesNotMatch(text, /Total|Residual|Utilised|MOS|Excluded/i);
  assert.ok(!L.includes("URGENT ORDERS")); // only when there are urgent orders
});

test("planText lists urgent orders separately, skips zero lines and says None for an empty region", () => {
  const plan = buildPlan(makeResponse({ bulk: "240", alloc: { 299: { OK: [2, 4] } } }), 247);
  const text = planText(plan);
  assert.match(text, /URGENT ORDERS\nRegion IK:\nNone\n\nRegion OK:\n5000 mL x 2 Nos\n/);
  assert.match(text, /FILL PLAN FOR REMAINING BULK\nRegion IK:\nNone\n\nRegion OK:\n5000 mL x 4 Nos$/);
});

test("safeText strips control and bidi characters and caps length", () => {
  assert.equal(safeText("a\u0000b‮c\n d"), "abc d");
  assert.equal(safeText("x".repeat(600), 10).length, 10);
  assert.equal(safeText(null), "");
});

test("forecastMonth follows the server rule (next month after the 25th)", () => {
  assert.equal(forecastMonth(new Date(2026, 11, 16)), "2026-12-01");
  assert.equal(forecastMonth(new Date(2026, 11, 25)), "2026-12-01");
  assert.equal(forecastMonth(new Date(2026, 11, 26)), "2027-01-01");
  assert.equal(forecastMonth(new Date(2026, 0, 1)), "2026-01-01");
});

test("coverOf is stock over governed forecast and null without forecast", () => {
  assert.equal(coverOf(100, 50), 2);
  assert.equal(coverOf(0, 54), 0);
  assert.equal(coverOf(100, 0), null);
  assert.equal(coverOf(100, undefined), null);
  assert.equal(coverOf("x", 5), null);
});

test("buildRequest names the matrix cell in urgent messages", () => {
  const r = buildRequest({ productId: 1, bulk: "5", urgentLines: [{ skuId: 9, region: "OK", units: "1.5", name: "450 mL OK" }] });
  assert.equal(r.ok, false);
  assert.match(r.errors[0].message, /^450 mL OK: /);
});
