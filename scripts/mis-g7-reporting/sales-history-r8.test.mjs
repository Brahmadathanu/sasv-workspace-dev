// Sales History refinement (R8): month-on-month validity and headline figures. Pure model tests; no browser, no network.
import test from "node:test";
import assert from "node:assert/strict";
import { historyMonthRows, historyKpiStats, monthlyTrend } from "../../public/shared/js/executive-intelligence-model.js";

const month = (key, value, extra = {}) => ({ key, state: value === null ? "unavailable" : "ok", value, reported: null, partial: false, coverage: "", ...extra });

test("month-on-month exists only between two complete months with recorded values", () => {
  const months = [month("2026-01", 100), month("2026-02", 150), { key: "2026-03", state: "missing", value: null, reported: null, partial: false, coverage: "" }, month("2026-04", 120), month("2026-05", 90), month("2026-06", 40, { partial: true })];
  const r = historyMonthRows({ months });
  assert.equal(r[0].mom, null); assert.equal(r[0].momNote, "First month shown");
  assert.deepEqual([r[1].mom.delta, r[1].mom.pct], [50, 50]);
  assert.equal(r[2].status, "missing"); assert.equal(r[2].mom, null);
  assert.equal(r[3].mom, null); assert.equal(r[3].momNote, "No earlier month recorded"); // earlier month is a gap, never read as zero
  assert.deepEqual([r[4].mom.delta, Math.round(r[4].mom.pct * 100) / 100], [-30, -25]);
  assert.equal(r[5].status, "partial"); assert.equal(r[5].mom, null); // partial month is never compared with a complete one
});

test("an unavailable earlier month blocks the change; a non-positive earlier month gives no percentage", () => {
  const r = historyMonthRows({ months: [month("2026-01", null), month("2026-02", 10), month("2026-03", -20), month("2026-04", 5)] });
  assert.equal(r[1].mom, null); assert.equal(r[1].momNote, "Earlier month unavailable");
  assert.equal(r[2].mom.delta, -30); assert.equal(r[2].mom.pct, -300);
  assert.equal(r[3].mom.delta, 25); assert.equal(r[3].mom.pct, null);
});

test("headline figures use complete valued months only and disclose what was left out", () => {
  const months = [month("2026-01", 100), month("2026-02", 300), month("2026-03", null), month("2026-04", 200), month("2026-05", 50, { partial: true })];
  const k = historyKpiStats({ months });
  assert.equal(k.completeCount, 3); assert.equal(k.average, 200); assert.equal(k.hi.key, "2026-02"); assert.equal(k.lo.key, "2026-01");
  assert.equal(k.latest.key, "2026-04"); assert.equal(k.left, 1); assert.equal(k.partial.key, "2026-05");
  assert.equal(historyKpiStats({ months: [month("2026-01", 1, { partial: true }), month("2026-02", null)] }), null);
});

test("monthlyTrend + historyMonthRows keep the anchor month partial and fill calendar gaps", () => {
  const rows = [["2026-01", 10], ["2026-02", 20], ["2026-04", 30]].map(([m, v]) => ({ month: `${m}-01`, sales_value: v }));
  const t = monthlyTrend({ rows, total: 3, anchor: "2026-04-10", start_date: "2026-01-01" }, { group: "month" });
  const r = historyMonthRows(t);
  assert.deepEqual(r.map((x) => x.status), ["complete", "complete", "missing", "partial"]);
  assert.equal(r[1].mom.delta, 10);
});

test("comparison chart on a partial page draws only groups with every month loaded", async () => {
  const { comparisonSeries, monthKeysBetween } = await import("../../public/shared/js/executive-intelligence-model.js");
  const win = monthKeysBetween("2026-01-01", "2026-12-05");
  assert.equal(win.length, 12); assert.equal(win[0], "2026-01"); assert.equal(win[11], "2026-12");
  assert.deepEqual(monthKeysBetween("2026-05-01", "2026-03-01"), []);
  const rows = [];
  for (const id of ["a", "b"]) for (const k of win) rows.push({ dimension_id: id, dimension_name: id, month: `${k}-01`, sales_value: id === "a" ? 9 : 5 });
  rows.push({ dimension_id: "c", dimension_name: "c", month: "2026-03-01", sales_value: 100 });
  const r = comparisonSeries(rows, { max: 5, total: 999, window: win });
  assert.equal(r.eligible, 2); assert.equal(r.dimensionsLoaded, 3); assert.deepEqual(r.series.map((x) => x.id), ["a", "b"]);
  assert.equal(comparisonSeries(rows.slice(0, 12).concat(rows.slice(24)), { total: 999, window: win }).unavailable, true); // only one complete group
  assert.equal(comparisonSeries(rows, { max: 5, total: rows.length, window: win }).eligible, undefined); // a complete page keeps real gaps
});
