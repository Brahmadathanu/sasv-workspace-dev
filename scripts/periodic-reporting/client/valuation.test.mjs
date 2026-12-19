// Issue 641 follow-up: valuation classes on the statement (screen, PDF, CSV), raw unmapped sales and RM priority readers. Synthetic fixtures only.
import test from "node:test";
import assert from "node:assert/strict";
import { createMock } from "./mock-server.mjs";
import { createReportApi } from "../../../public/shared/js/periodic-reporting-api.js";
import * as ST from "../../../public/shared/js/periodic-reporting-statement.js";
import * as M from "../../../public/shared/js/periodic-reporting-model.js";
import * as E from "../../../public/shared/js/periodic-reporting-evidence.js";

const END = "2026-11-30", SEL = ["FG_BULK", "BOTTLED"];
const get = async (wipState = "dept") => { const m = createMock({ wipState }); const api = createReportApi({ getToken: async () => "t", transport: m.transport }); return (await api.document("wip", END, { stages: ["WIP", "FG_BULK", "BOTTLED"] })).doc; };
const plain = (doc) => JSON.parse(JSON.stringify(doc, (k, v) => (v && v.token !== undefined ? v.token : v)));
const pdfOf = (bytes) => [...Buffer.from(bytes).toString("latin1").matchAll(/\(((?:[^()\\]|\\.)*)\) Tj/g)].map((m) => m[1].replace(/\\([()\\])/g, "$1")).join(" ");
const withClasses = async () => {
  const d = plain(await get()), x = d.sections.wip.data, rows = x.rows.filter((r) => r.stage !== "WIP");
  assert.ok(rows.length >= 2, "fixture has stock lines");
  const [a, b] = rows;
  Object.assign(a, { valuation_class: "PROVISIONAL", valuation_reason: "PROVISIONAL_RATE_WITH_REVIEWED_WARNINGS", value_exact: null, value_provisional: "12.50", quantity: "5", rate: "2.5", rate_basis: "DRAFT_RUN:180:PROVISIONAL", unvalued_reason: "PROVISIONAL_RATE_WITH_REVIEWED_WARNINGS" });
  Object.assign(b, { valuation_class: "UNAVAILABLE", valuation_reason: "RM_RATE_MISSING", value_exact: null, unvalued_reason: "NO_RATE_FOR_PRODUCT_AT_CUTOFF" });
  x.totals_complete = false; x.statement_total = null; x.stage_totals = {};
  for (const s of Object.values(x.stage_status)) if (s.status === "AVAILABLE") s.complete = false;
  x.valuation_totals = { contract: "DEPARTMENTAL_VALUATION_CLASSES_V1", established_total: "100.25", provisional_total: "12.50", unavailable_lines: 1, excluded_exception_keys: 0, stage_unavailable: false, established_and_provisional_total: null, total_state: "INCOMPLETE", wip_estimate_included: false };
  return d;
};
test("a provisional line is shown separately, never as an established value, and the incomplete total is explicit", async () => {
  const doc = await withClasses(), st = ST.statementOf(doc, ["WIP", "FG_BULK", "BOTTLED"]);
  assert.equal(st.state, "OK", st.why);
  const m = ST.tableModel(st);
  assert.ok(m.some((r) => r.cls === "Provisional" && /^prov\. 12\.50$/.test(r.value)));
  assert.ok(m.some((r) => r.cls === "Unavailable" && r.note === "Rm rate missing"));
  assert.equal(st.complete, false); assert.equal(st.grand, null);
  assert.ok(ST.totalsRows(st).some(([k]) => /Established total/.test(k)) && ST.totalsRows(st).some(([k, v]) => /Provisional total/.test(k) && /^prov\./.test(v)));
  assert.ok(!ST.totalsRows(st).some(([k]) => k === "Statement total" || /Established plus provisional/.test(k)), "no combined total while lines are unavailable");
  const html = ST.statementHtml(doc, ["WIP", "FG_BULK", "BOTTLED"]);
  assert.match(html, /data-valuation-classes="1"/); assert.match(html, /No statement total is shown/);
});
test("a provisional value must rest on quantity and rate and cannot sit beside an established value; combined total only when nothing is missing", async () => {
  const bad = async (fn) => { const d = await withClasses(); fn(d.sections.wip.data); return ST.statementOf(d, ["WIP", "FG_BULK", "BOTTLED"]); };
  assert.equal((await bad((x) => { x.rows.find((r) => r.valuation_class === "PROVISIONAL").rate = null; })).state, "INVALID");
  assert.equal((await bad((x) => { x.rows.find((r) => r.valuation_class === "PROVISIONAL").value_exact = "1"; })).state, "INVALID");
  assert.equal((await bad((x) => { x.rows.find((r) => r.valuation_class === "PROVISIONAL").value_provisional = "1.5x"; })).state, "INVALID");
  assert.equal((await bad((x) => { x.valuation_totals.established_and_provisional_total = "112.75"; })).state, "INVALID", "combined total while a line is unavailable");
  assert.equal((await bad((x) => { x.valuation_totals.wip_estimate_included = true; })).state, "INVALID");
  assert.equal((await bad((x) => { x.rows[0].valuation_class = "MADE_UP"; })).state, "INVALID");
});
test("CSV keeps every earlier column and adds class, reason and the exact provisional value; PDF states the classes", async () => {
  const doc = await withClasses(), ALL = ["WIP", "FG_BULK", "BOTTLED"];
  const csv = Buffer.from(ST.statementCsv(doc, ALL)).toString("utf8").replace(/^\uFEFF/, "").split("\r\n");
  assert.deepEqual(csv[0].split(",").slice(0, 14), ["Stage", "Product ID", "Product", "SKU ID", "SKU", "Batch", "Sub-stage", "UOM", "Quantity", "Rate", "Rate basis", "Value", "Value basis", "Standard-cost estimate"]);
  assert.deepEqual(csv[0].split(",").slice(14), ["Valuation class", "Valuation reason", "Provisional value"]);
  const prov = csv.map((l) => l.split(",")).find((c) => c[14] === "Provisional");
  assert.equal(prov[16], "12.50", "the provisional value is the server's exact token"); assert.equal(prov[11], "", "no established value");
  assert.match(pdfOf(ST.statementPdf(doc, ALL)), /1 provisional · 1 unavailable/);
});
test("raw unmapped sales: reconciled significance is read; an inconsistent block is refused", () => {
  const mk = (u) => ({ sections: { sales_coverage: { status: "AVAILABLE", data: { raw_unmapped: u } } } });
  const ok = { contract: "SALES_RAW_UNMAPPED_V1", raw_rows: 5579, raw_value: 8317576.21, unmapped_rows: 111, unmapped_value: 145097.18, unmapped_value_share_pct: 1.74, causes: [{ cause: "SKU_ALIAS_MISSING", rows: 111, value: 145097.18, items: 10 }], top_items: [{ item: "CHARMA MAHIMA 75 GM", cause: "SKU_ALIAS_MISSING", rows: 24, value: 44975.56 }] };
  const r = M.rawUnmapped(mk(ok));
  assert.equal(r.unmapped, 111); assert.equal(r.share, 1.74); assert.equal(r.causes[0].label, "No SKU alias for the item"); assert.equal(r.top[0].item, "CHARMA MAHIMA 75 GM");
  assert.equal(M.rawUnmapped(mk({ ...ok, unmapped_rows: 6000 })), null);
  assert.equal(M.rawUnmapped(mk({ ...ok, state: "NOT_ESTABLISHED" })), null);
  assert.equal(M.rawUnmapped(mk(undefined)), null);
});
test("RM priority is used only when the server says ESTABLISHED and its batch count reconciles", () => {
  const p = { contract: "RM_MATERIAL_PRIORITY_V1", state: "ESTABLISHED", reconciliation: { reconciles: true, stock_record_exception_batches_derived: 117, stock_record_exception_batches_in_evidence: 117 }, batches_assessed: 400,
    items: [{ rank: 1, name: "Cheru Vazhuthina Veru (D)", uom: "Kg", cause: "STOCK_RECORD_EXCEPTION_NEGATIVE_BOOK_QUANTITY", batches: 47, book_quantity: -5.702 }, { rank: 2, name: "Elakka", uom: "Kg", cause: "RECORDED_QUANTITY_BELOW_REQUIREMENT", batches: 9, book_quantity: 1 }],
    cause_summary: [{ cause: "COMPETING_DEMAND", items: 40, batches_with_item: 789 }], limitation: "Recorded book stock only.", packing_material: { state: "NOT_ESTABLISHED", reason: "none" } };
  const mk = (x) => ({ sections: { material_shortages: { status: "AVAILABLE", data: { rm_material_priority: x } } } });
  const r = E.rmPriority(mk(p));
  assert.equal(r.established, true); assert.equal(r.exceptionBatches, 117); assert.equal(r.exceptions.length, 1); assert.equal(r.items[0].label, "Stock record shows a negative balance");
  assert.equal(E.rmPriority(mk({ ...p, state: "NOT_RECONCILED" })).established, false);
  assert.equal(E.rmPriority(mk({ ...p, reconciliation: { reconciles: false } })).established, false);
  assert.equal(E.rmPriority(mk(undefined)), null);
});
// Issue 641 final acceptance errata: an actual-sized statement (61 stock lines: 18 established, 29 provisional, 14 unavailable).
const actualSized = async () => {
  const d = plain(await get()), x = d.sections.wip.data, bulk = x.rows.find((r) => r.stage === "FG_BULK"), btl = x.rows.find((r) => r.stage === "BOTTLED"), wip = x.rows.filter((r) => r.stage === "WIP");
  const UOMS = ["Kg", "L", "Nos"], rows = [];
  const mk = (t, i, o) => ({ ...t, row_key: `${t.stage}:${i}`, product_id: 100 + i, product_name: `Product ${String(i).padStart(2, "0")} with a realistically long name`, batch_number: `B${1000 + i}`, ...o });
  for (let i = 0; i < 18; i++) rows.push(mk(bulk, i, { uom: UOMS[i % 3], quantity: "10", rate: "2", value_exact: "20.00", valuation_class: "ESTABLISHED", valuation_reason: null, unvalued_reason: null }));
  for (let i = 18; i < 47; i++) { const b = i >= 42, t = b ? btl : bulk; rows.push(mk(t, i, { uom: b ? "PACK" : UOMS[i % 3], quantity: "4", rate: "3", value_exact: null, value_provisional: "12.00", valuation_class: "PROVISIONAL", valuation_reason: "PROVISIONAL_RATE_WITH_REVIEWED_WARNINGS", unvalued_reason: "PROVISIONAL_RATE_WITH_REVIEWED_WARNINGS", rate_basis: "DRAFT_RUN:158:PROVISIONAL" })); }
  const why = [...Array(5).fill("INTERNAL_SOURCE_REVIEW_REQUIRED"), ...Array(4).fill("HISTORICAL_BALANCE_DISCREPANCY"), ...Array(3).fill("BULK_COST_COMPONENT_INCOMPLETE"), "NO_COSTING_SNAPSHOT_FOR_PRODUCT", "RM_RATE_MISSING"];
  why.forEach((w, k) => { const i = 47 + k; rows.push(mk(bulk, i, { uom: UOMS[i % 3], quantity: "6", rate: null, value_exact: null, valuation_class: "UNAVAILABLE", valuation_reason: w, unvalued_reason: "NO_RATE_FOR_PRODUCT_AT_CUTOFF" })); });
  x.rows = [...wip, ...rows];
  x.totals_complete = false; x.statement_total = null; x.stage_totals = {};
  for (const s of Object.values(x.stage_status)) if (s.status === "AVAILABLE") s.complete = false;
  x.valuation_totals = { contract: "DEPARTMENTAL_VALUATION_CLASSES_V1", established_total: "1007080.27", provisional_total: "1355293.38", unavailable_lines: 14, excluded_exception_keys: 9, stage_unavailable: false, established_and_provisional_total: null, total_state: "INCOMPLETE", wip_estimate_included: false };
  return d;
};
test("actual-sized statement: unavailable count is 14 (not every unvalued line), every stock line has a unit, the PDF is compact and untruncated", async () => {
  const doc = await actualSized(), ALL = ["WIP", "FG_BULK", "BOTTLED"], st = ST.statementOf(doc, ALL);
  assert.equal(st.state, "OK", st.why);
  const csv = Buffer.from(ST.statementCsv(doc, ALL)).toString("utf8");
  assert.match(csv, /14 lines have no value yet/); assert.doesNotMatch(csv, /\b4[0-9] lines have no value/); assert.doesNotMatch(csv, /43 lines/);
  const rows = csv.replace(/^\uFEFF/, "").split("\r\n").slice(1, 1 + 2 + 61).map((l) => l.split(","));
  assert.ok(ST.tableModel(st).filter((r) => r.token !== "WIP").every((r) => r.uom && r.uom !== "—"), "no stock line is missing its unit");
  assert.equal(ST.exceptionSummary(st), "5 internal review, 4 late balance, 3 cost gap, 1 no snapshot, 1 RM rate missing");
  const bytes = ST.statementPdf(doc, ALL), text = pdfOf(bytes), pages = (Buffer.from(bytes).toString("latin1").match(/\/Type\s*\/Page\b/g) || []).length;
  assert.ok(pages <= 2, `no orphan third page (${pages})`);
  assert.match(text, /61 lines: 18 established · 29 provisional · 14 unavailable/);
  assert.match(text, /Totals . not a complete statement total/); assert.match(text, /No statement total is shown: 14 lines have no value yet/);
  assert.doesNotMatch(text, /\.\.\./, "no truncated cell or note");
  assert.doesNotMatch(text, /Bulk|Packed/, "no repeated Bulk/Packed detail");
  assert.match(text, /Pack size/);
  assert.ok(rows.length > 0);
});
test("infographic: the 117 stock-record exceptions are bound from the server's reconciled priority block, once", async () => {
  const { briefingCards } = await import("../../../public/shared/js/periodic-reporting-brief.js");
  const m = createMock({}), api = createReportApi({ getToken: async () => "t", transport: m.transport });
  const doc = (await api.document("daily", "2026-11-30")).doc;
  const p = { contract: "RM_MATERIAL_PRIORITY_V1", state: "ESTABLISHED", reconciliation: { reconciles: true, stock_record_exception_batches_derived: 117, stock_record_exception_batches_in_evidence: 117 }, batches_assessed: 400,
    items: [{ rank: 1, name: "Cheru Vazhuthina Veru (D)", uom: "Kg", cause: "STOCK_RECORD_EXCEPTION_NEGATIVE_BOOK_QUANTITY", batches: 47, book_quantity: -5.702 }], cause_summary: [], limitation: "Recorded book stock only.", packing_material: { state: "NOT_ESTABLISHED", reason: "none" } };
  doc.sections.material_shortages = { status: "AVAILABLE", data: { ...(doc.sections.material_shortages?.data || {}), rm_material_priority: p } };
  const card = briefingCards(doc).find((c) => c.id === "materials");
  const hits = card.groups.flatMap((g) => g.rows).filter((r) => /stock-record exception/.test(r.label));
  assert.equal(hits.length, 1); assert.equal(hits[0].value, "117");
});
