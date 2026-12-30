// Issue #641: the shared management view model on synthetic documents that follow the P4 contract. Run: node --test scripts/periodic-reporting/client/ind-management-641.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { rankShortages, managementView, materialsView, rowFormat } from "../../../public/shared/js/periodic-reporting-management.js";
import { createReportApi } from "../../../public/shared/js/periodic-reporting-api.js";
import { createMock } from "./mock-server.mjs";
import { withSupply, SUPPLY_ROWS } from "./fixtures.mjs";
import { splitRecords } from "../../../public/shared/js/periodic-reporting-evidence.js";
import { buildReportPdf } from "../../../public/shared/js/periodic-reporting-report.js";
import { briefingHtml } from "../../../public/shared/js/periodic-reporting-brief.js";
import { fileStem } from "../../../public/shared/js/periodic-reporting-export.js";

async function get(kind = "monthly") {
  const m = createMock({ final: true, ind: true }), api = createReportApi({ getToken: async () => "t", transport: m.transport });
  const end = kind === "daily" ? "2026-12-23" : kind === "weekly" ? "2026-12-20" : "2026-11-30";
  return structuredClone((await api.document(kind, end)).doc);
}
const doc = await get();
const words = (v) => JSON.stringify(v);
const FORBIDDEN = /deficit|competing demand|book[- ]stock|still to procure|awaiting receipt|commitment|on order/i;

test("procurement reader: server rank and coverage are shown as supplied; not-fully-covered is the same order filtered", () => {
  const m = materialsView(withSupply(doc));
  assert.equal(m.state, "ASSESSED"); assert.equal(m.access, "FULL"); assert.equal(m.short.total, 5);
  assert.deepEqual(m.rows.map((r) => r.name).sort(), SUPPLY_ROWS.map((r) => r[1]).sort(), "the whole population");
  assert.deepEqual(m.rows.map((r) => r.name), rankShortages(m.rows).map((r) => r.name), "in the shared order");
  assert.deepEqual(m.notFull.map((r) => r.name).sort(), ["Synthetic cap 28", "Synthetic oil", "Synthetic root (D)"]); assert.deepEqual(m.notFull, m.rows.filter((r) => m.notFull.includes(r)));
  assert.equal(m.coverage.reduce((a, c) => a + c.n, 0), m.short.total, "the coverage classes add to the short count");
  assert.equal(m.rows[0].short, "1,20,000 Nos"); assert.equal(m.rows[0].uncovered, "1,15,000 Nos"); assert.equal(m.rows.find((r) => r.short.endsWith(".4 Kg")).short, "180.4 Kg");
  assert.equal(m.notAssessedCount, 2); assert.deepEqual(m.notAssessed.map((g) => g.code), ["STOCK_ITEM_NOT_LINKED", "NEGATIVE_STOCK"]);
  assert.equal(m.indentValue.known, "₹1.25 cr or more"); assert.equal(m.further.leading.qty, "90,000 Nos");
});

test("rounding: one precision per row", () => {
  assert.equal(rowFormat("Kg", [9748, 523.4])(523.4), "523");
  assert.equal(rowFormat("Kg", [230.94, 130.4])(230.94), "230.9");
  assert.equal(rowFormat("Nos", [12.4])(12.4), "12");
  assert.equal(rowFormat("Kg", [null])(null), "—");
});

test("reader without procurement access: same materials, batches and rank; no quantity, indent or value anywhere", () => {
  const m = materialsView(withSupply(doc, { access: "denied" })), full = materialsView(withSupply(doc));
  assert.equal(m.access, "RESTRICTED");
  assert.deepEqual(m.rows.map((r) => [r.name, r.batches]), full.rows.map((r) => [r.name, r.batches]));
  assert.doesNotMatch(words(m.rows), /short|uncovered|indent/); assert.equal(m.indentValue, undefined); assert.equal(m.further, undefined); assert.equal(m.coverage, undefined);
  assert.equal(m.notAssessedCount, 2); assert.equal(m.note, "");
});

test("states: interim, unavailable, older server, different run, coverage not assessed", () => {
  const interim = materialsView(withSupply(doc, { state: "INTERIM" }));
  assert.equal(interim.interim, true); assert.match(interim.interimText, /^Interim\. Newer stock/); assert.match(interim.dateLabel, /^assessed on /);
  const month = materialsView(withSupply(doc, { state: "INTERIM", newer: false }));
  assert.match(month.interimText, /Assessed for December/);
  const gone = materialsView(withSupply(doc, { state: "UNAVAILABLE" }));
  assert.equal(gone.state, "D"); assert.equal(gone.rows, undefined); assert.match(gone.lastAssessed, /25 Dec 2026/);
  assert.equal(materialsView(doc).state, "D", "without the P4 contract there is no fall-back to the old table");
  const other = materialsView(withSupply(doc, { generation: 8 }));
  assert.equal(other.access, "RESTRICTED"); assert.match(other.note, /changed while this report was prepared/);
  const nas = materialsView(withSupply(doc, { rows: [["RM", "Synthetic oil", "Kg", 3, 1, 10, 0, "NOT_ASSESSED"]] }));
  assert.equal(nas.coverage.find((c) => c.code === "NOT_ASSESSED").n, 1); assert.equal(nas.rows[0].uncovered, "—"); assert.equal(nas.notFull.length, 0); assert.equal(nas.allCovered, undefined);
});

test("states: no shortages, all covered, none covered", () => {
  assert.match(materialsView(withSupply(doc, { rows: [] })).headline, /^No materials are short/);
  assert.match(materialsView(withSupply(doc, { rows: [["PM", "Synthetic cap", "Nos", 2, 0, 10, 20, "FULL"]] })).allCovered, /still short/);
  assert.equal(materialsView(withSupply(doc, { rows: [["PM", "Synthetic cap", "Nos", 2, 0, 10, 0, "NONE"]] })).notFull.length, 1);
});

test("headlines: the five fixed subjects for every report kind; main wording is the approved one; a missing subject says so", async () => {
  for (const k of ["daily", "weekly", "monthly"]) {
    const v = managementView(withSupply(await get(k)));
    assert.deepEqual(v.headlines.map((h) => h.id), ["sales", "production", "materials", "fg", "finance"]);
    assert.match(v.headlines[2].value, /^₹/); assert.match(v.headlines[2].sub, /^short: \d+ raw, \d+ packing$/, "indent coverage is not a headline");
    assert.doesNotMatch(words([v.headlines, v.materials]), FORBIDDEN);
  }
  const d = withSupply(doc); delete d.sections.sales; delete d.sections.finance;
  const v = managementView(d);
  assert.equal(v.headlines[0].value, "Not available"); assert.equal(v.headlines[4].value, "Not available");
});

test("exports carry no exporter identity: PDF bytes and properties, file name, infographic markup; the footer is the date and time only", async () => {
  const exportedAt = new Date("2026-12-25T14:27:00Z"), who = { exporter: "someone@example.test", user: { email: "someone@example.test" } };
  for (const kind of ["daily", "weekly", "monthly"]) {
    const d = withSupply(await get(kind));
    const pdf = Buffer.from(buildReportPdf({ doc: d, exportedAt, ...who })).toString("latin1"), ig = briefingHtml(d, { exportedAt, ...who });
    for (const [name, x] of [["pdf", pdf], ["infographic", ig], ["file name", fileStem(d)]]) assert.doesNotMatch(x, /@|someone|Exported by|Downloaded by/i, `${kind} ${name}`);
    assert.match(pdf, /\/Author \(SASV Production\)/, "the author property is the organisation's product, never a person");
    assert.match(pdf, /Exported on 25 Dec 2026, 07:57 PM IST/); assert.match(ig, /Exported on 25 Dec 2026, 07:57 PM IST/);
    assert.match(fileStem(d), /^SASV-(daily|weekly|monthly)-\d{4}-\d{2}-\d{2}$/);
  }
});
test("a reader without procurement access gets no indent quantity or value in any export", async () => {
  for (const kind of ["daily", "weekly", "monthly"]) {
    const d = withSupply(await get(kind), { access: "denied" });
    const pdf = [...Buffer.from(buildReportPdf({ doc: d })).toString("latin1").matchAll(/\(((?:[^()\\]|\\.)*)\) Tj/g)].map((m) => m[1]).join(" ");
    for (const [name, x] of [["pdf", pdf], ["infographic", briefingHtml(d)]]) assert.doesNotMatch(x, /Outstanding indent|Not covered|Short by|Further indents|covered by approved/i, `${kind} ${name}`);
  }
});

test("a long shortage queue keeps the report within 3, 4 and 5 pages, and Annexure A carries every short material", async () => {
  const rows = Array.from({ length: 206 }, (_, i) => [i % 3 ? "RM" : "PM", `Queue material ${String(i + 1).padStart(3, "0")}`, "Kg", 60 - (i % 50), 0, 500 + i, i % 4 === 0 ? 0 : 900, i % 4 === 0 ? "NONE" : "FULL"]);
  for (const [kind, max] of [["daily", 3], ["weekly", 4], ["monthly", 5]]) {
    const b = buildReportPdf({ doc: withSupply(await get(kind), { rows }) }), t = Buffer.from(b).toString("latin1");
    assert.ok(b.meta.mainPages <= max, `${kind}: ${b.meta.mainPages} main pages`);
    for (const r of rows) assert.ok(t.includes(r[1]), `${kind}: ${r[1]} is listed`);
    assert.match(t, /Annexure A .* Critical shortages/);
  }
});

test("the raw-material record check never calls a shortage or shared demand a defective record, and repeats nothing already listed", () => {
  const records = [["Short oil", "COMPETING_DEMAND"], ["Short root", "RECORDED_STOCK_DEFICIT"], ["Other herb", "COMPETING_DEMAND"], ["Unlinked herb", "MISSING_STOCK_RECORD"], ["Twice recorded", "DUPLICATE_STOCK_RECORD"]].map(([name, klass]) => ({ name, klass }));
  const m = { state: "ASSESSED", rows: [{ kind: "RM", name: "Short oil" }, { kind: "RM", name: "Short root" }], notAssessed: [{ code: "STOCK_ITEM_NOT_LINKED", materials: [{ kind: "RM", name: "Unlinked herb" }] }] };
  const r = splitRecords(records, m);
  assert.deepEqual([r.defects.map((x) => x.name), r.other.map((x) => x.name), r.repeated], [["Twice recorded"], ["Other herb"], 3]);
  assert.deepEqual([splitRecords(records).defects.length, splitRecords(records).other.length], [2, 3], "without an assessed supply position nothing is left out");
});
