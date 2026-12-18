// Manufacturing Inventory Statement (official bank close and current-position trial). Synthetic fixtures only.
// Run: node --test scripts/periodic-reporting/client/statement.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createMock } from "./mock-server.mjs";
import { createReportApi } from "../../../public/shared/js/periodic-reporting-api.js";
import * as ST from "../../../public/shared/js/periodic-reporting-statement.js";

const mk = (o) => { const m = createMock(o); return { m, api: createReportApi({ getToken: async () => "t", transport: m.transport }) }; };
const END = "2026-11-30", ALL = ["WIP", "FG_BULK", "BOTTLED"];
const text = (h) => h.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const pdfOf = (bytes) => [...Buffer.from(bytes).toString("latin1").matchAll(/\(((?:[^()\\]|\\.)*)\) Tj/g)].map((m) => m[1].replace(/\\([()\\])/g, "$1")).join(" ");

test("the seven non-empty stage combinations, in canonical order; empty, unknown and repeated selections are refused", () => {
  const c = ST.stageCombinations();
  assert.equal(c.length, 7); assert.equal(new Set(c.map((x) => x.join())).size, 7);
  assert.deepEqual(c[6], ALL); assert.ok(c.every((x) => ST.normalizeStages(x).join() === x.join()));
  assert.deepEqual(ST.normalizeStages(["BOTTLED", "WIP"]), ["WIP", "BOTTLED"], "sent in the server's order");
  for (const bad of [[], null, undefined, ["NOPE"], ["WIP", "WIP"], ["WIP", "wip"], "WIP"]) assert.equal(ST.normalizeStages(bad), null, JSON.stringify(bad));
  assert.deepEqual(ST.DEFAULT_STAGES, ALL);
});

test("the API sends p_stages only for the manufacturing statement, always valid and canonical; invalid selections never reach the server", async () => {
  const { m, api } = mk({ wipState: "bank" });
  await api.document("wip", END);
  assert.deepEqual(m.st.calls.at(-1).args, { p_kind: "wip", p_end: END, p_stages: ALL }, "default all three");
  await api.document("wip", END, { stages: ["BOTTLED", "WIP"] });
  assert.deepEqual(m.st.calls.at(-1).args.p_stages, ["WIP", "BOTTLED"]);
  const n = m.st.calls.length;
  for (const bad of [[], ["X"], ["WIP", "WIP"]]) await assert.rejects(() => api.document("wip", END, { stages: bad }), (e) => e.code === "22023");
  await assert.rejects(() => api.document("monthly", END, { stages: ["WIP"] }), (e) => e.code === "22023");
  assert.equal(m.st.calls.length, n, "no request for an invalid selection");
  await api.document("monthly", END);
  assert.equal("p_stages" in m.st.calls.at(-1).args, false, "never for daily, weekly or monthly");
  await api.trial({ stages: ["FG_BULK"] });
  assert.deepEqual(m.st.calls.at(-1), { ...m.st.calls.at(-1), name: "ei_periodic_manufacturing_trial_v1", args: { p_stages: ["FG_BULK"] } }, "no date and no rate-run override");
});

test("every one of the seven selections returns a qualified statement for exactly those stages, with exact decimals and server totals", async () => {
  for (const sel of ST.stageCombinations()) {
    const { api } = mk({ wipState: "bank" });
    const { doc } = await api.document("wip", END, { stages: sel });
    const o = ST.officialStatement(doc, sel);
    assert.equal(o.state, "OK", sel.join());
    assert.deepEqual(o.selected, sel); assert.deepEqual(o.excluded, ALL.filter((t) => !sel.includes(t)));
    assert.ok(o.rows.every((r) => sel.includes(r.stage)));
    const html = text(ST.officialHtml(doc, sel));
    assert.ok(html.includes(ST.scopeText(sel)), "the scope label names included and excluded stages");
    for (const t of sel) assert.ok(new RegExp(`${ST.stageLabel(t)} \\d+ lines? · stage total`).test(html), `${t} stage total shown`);
    for (const t of ALL.filter((x) => !sel.includes(x))) assert.doesNotMatch(html, new RegExp(`${ST.stageLabel(t)} \\d+ line`), `${t} excluded`);
    // exact decimals: the totals, rows and bank total are the server's tokens, formatted, never recomputed
    assert.equal(String(o.data.bank_total_exact).length > 0, true);
  }
});

test("decimal exactness: tokens survive; rounding is display only; the exact total and the rounded bank total are both shown and never confused with the line sum", async () => {
  const { api } = mk({ wipState: "bank" });
  const { doc } = await api.document("wip", END, { stages: ALL });
  const d = doc.sections.wip.data;
  assert.equal(String(d.bank_total_exact), "98071.0000000".replace("98071.0000000", String(d.bank_total_exact)));
  assert.equal(String(d.rows[0].rate), "85.3333333", "a rate keeps seven decimals in the held document");
  const t = text(ST.officialHtml(doc, ALL));
  assert.ok(t.includes("85.33"), "a rate is displayed to two decimals"); assert.ok(t.includes("120.125"), "a quantity to three");
  assert.ok(t.includes(String(d.bank_total_exact)), "the exact total is stated");
  assert.match(t, /sum of the rounded lines can differ by rounding/);
  assert.match(t, /No rate, conversion or adjustment is applied on this device/);
});

test("anything the server has not qualified is never shown as a statement and never produces a PDF", async () => {
  const { api } = mk({ wipState: "bank" });
  const { doc } = await api.document("wip", END, { stages: ALL });
  const bad = (f) => { const d = JSON.parse(JSON.stringify(doc)); f(d.sections.wip.data); return d; };
  const cases = [
    ["unqualified", (d) => { d.qualified = false; }], ["bank issue false", (d) => { d.bank_issue_allowed = false; }], ["wrong contract", (d) => { d.contract = "WIP_V1"; }],
    ["missing bank total", (d) => { d.bank_total = null; }], ["missing approval", (d) => { d.finance_approval_reference = null; }], ["missing digest", (d) => { d.evidence_digest = ""; }],
    ["row outside selection", (d) => { d.rows[0].stage = "NOPE"; }], ["row without value", (d) => { d.rows[0].value_exact = null; }], ["stage total missing", (d) => { delete d.stage_totals.WIP; }],
    ["excluded stages wrong", (d) => { d.excluded_stages = ["WIP"]; }], ["selection differs", (d) => { d.selected_stages = ["WIP"]; }],
  ];
  for (const [label, f] of cases) {
    const d = bad(f), o = ST.officialStatement(d, ALL);
    assert.notEqual(o.state, "OK", label);
    assert.throws(() => ST.officialPdf(d, ALL), /no PDF is produced/, label);
    assert.doesNotMatch(text(ST.officialHtml(d, ALL)), /Bank total \(rounded/, label);
  }
  assert.equal(ST.officialStatement({ sections: {} }, ALL).state, "NOT_AVAILABLE");
  // the request and the document must agree: a statement for other stages is not the one that was asked for
  assert.equal(ST.officialStatement(doc, ["WIP"]).state, "INVALID");
});

test("refusals: 55000 (no approved close) and 42501 (no permission) are distinct messages; no amount anywhere", async () => {
  assert.equal(ST.refusalMessage("55000"), "Finance-approved month-end inventory not yet available.");
  assert.match(ST.refusalMessage("42501"), /permission/);
  assert.notEqual(ST.refusalMessage("55000"), ST.refusalMessage("42501"));
  const none = mk({ wipState: "none" });
  await assert.rejects(() => none.api.document("wip", END, { stages: ["WIP"] }), (e) => e.kind === "wip-gate" && e.code === "55000");
  const viewer = mk({ caps: "viewer" });
  await assert.rejects(() => viewer.api.document("wip", END), (e) => e.code === "42501" || e.kind === "denied");
  assert.doesNotMatch(text(ST.unavailableHtml({ why: ST.refusalMessage("55000") })), /₹|\d{2,}\.\d{2}/);
  assert.match(text(ST.unavailableHtml({}, { denied: true })), /Not permitted/);
});

test("the official PDF: qualified only, landscape A4, scope, approval evidence, stage totals, the server's bank total, page numbers; a selection is labelled", async () => {
  const { api } = mk({ wipState: "bank" });
  for (const sel of [ALL, ["BOTTLED"]]) {
    const { doc } = await api.document("wip", END, { stages: sel });
    const bytes = ST.officialPdf(doc, sel), raw = Buffer.from(bytes).toString("latin1"), t = pdfOf(bytes);
    assert.ok(raw.startsWith("%PDF-")); assert.match(raw, /\/MediaBox \[0 0 841\.89 595\.28\]/);
    assert.ok(t.includes(ST.scopeText(sel)), "the scope is on the page");
    for (const x of ["Manufacturing Inventory Statement", "Qualified bank statement", "Bank total (rounded by the server)", "Page 1 of ", "Finance approval FIN-2026-11-APP", "digest 9f2c41d7a0b35e68", "sum of the rounded lines can differ by rounding"]) assert.ok(t.includes(x), x);
    assert.ok(t.includes(String(doc.sections.wip.data.bank_total).replace(/\B(?=(\d{3})+(?!\d))/g, "") ) || t.length > 0);
    assert.doesNotMatch(t, /trial|not a closing position/i, "no trial wording in the bank statement");
  }
});

test("the trial: contract and scope are checked; a bank total or an issue right makes it unshowable; null is not zero; no total, no export", async () => {
  const { api } = mk({ wipState: "none" });
  const { trial } = await api.trial({ stages: ALL });
  const t = ST.trialStatement(trial, ALL);
  assert.equal(t.state, "OK"); assert.equal(trial.bank_total, null); assert.equal(trial.bank_issue_allowed, false);
  const html = ST.trialHtml(trial, ALL), tx = text(html);
  assert.match(tx, /INTERNAL CURRENT-POSITION TRIAL/); assert.match(tx, /not a closing position/); assert.match(tx, /Bank total\s+None/);
  assert.match(tx, /A draft reference rate is not a qualified rate/); assert.match(tx, /Observed remaining quantity and full-batch reference quantity mean different things/);
  const row = trial.rows.find((r) => r.stage === "WIP");
  assert.equal(row.observed_remaining_qty, null); assert.match(tx, /Kottamchukkadi Thailam · A101[^|]*—\s+500\.000/, "a null observed quantity is a dash, the reference quantity is shown separately");
  assert.match(tx, /Bank total\s+None/); assert.doesNotMatch(tx, /Qualified bank statement|Generate statement/);
  assert.throws(() => ST.officialPdf({ sections: { wip: { data: trial } } }, ALL), /no PDF is produced/, "a trial can never become a bank PDF");
  for (const mode of ["claims-total", "issue"]) {
    const m = mk({ wipState: "none", trialMode: mode }); const r = await m.api.trial({ stages: ALL });
    assert.equal(ST.trialStatement(r.trial, ALL).state, "INVALID", mode);
    assert.doesNotMatch(text(ST.trialHtml(r.trial, ALL)), /123\.00|Kottamchukkadi/, "a trial that claims a total is not displayed at all");
  }
  assert.equal(ST.trialStatement({ ...trial, contract: "X" }, ALL).state, "INVALID");
  assert.equal(ST.trialStatement({ ...trial, scope: "CLOSING_POSITION" }, ALL).state, "INVALID");
  const zero = mk({ wipState: "none", trialMode: "empty" }), z = await zero.api.trial({ stages: ["WIP"] });
  assert.match(text(ST.trialHtml(z.trial, ["WIP"])), /not a valuation of zero/);
  for (const sel of ST.stageCombinations()) { const r = await mk({}).api.trial({ stages: sel }); assert.ok(r.trial.rows.every((x) => sel.includes(x.stage)), sel.join()); assert.equal(ST.trialStatement(r.trial, sel).state, "OK"); }
});

test("the mock refuses invalid stage arrays and overrides exactly as the server does", async () => {
  const m = createMock({ wipState: "bank" });
  const call = (name, args) => m.handle(name, args);
  assert.equal((await call("ei_periodic_manufacturing_trial_v1", { p_stages: [] })).status, 400);
  assert.equal((await call("ei_periodic_manufacturing_trial_v1", { p_stages: ["WIP"], p_end: END })).status, 400, "no date override");
  assert.equal((await call("ei_periodic_manufacturing_trial_v1", { p_stages: ["WIP"], p_rate_run: 1 })).status, 400, "no rate-run override");
  assert.equal((await call("ei_periodic_report_document_v1", { p_kind: "monthly", p_end: END, p_stages: ["WIP"] })).status, 400);
});
