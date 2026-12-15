// Client contract/API tests against the in-repo mock of the six server RPCs (synthetic fixtures only).
// Run: node --test scripts/periodic-reporting/client/client.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createMock } from "./mock-server.mjs";
import { createReportApi } from "../../../public/shared/js/periodic-reporting-api.js";
import * as C from "../../../public/shared/js/periodic-reporting-contract.js";
import { winAnsi } from "../../../public/shared/js/periodic-reporting-pdf.js";

const mk = (o) => { const m = createMock(o); return { m, api: createReportApi({ getToken: async () => "t", transport: m.transport }) }; };

test("period rules: ends are valid and archive limit enforced", () => {
  assert.equal(typeof C.defaultEnd, "function");
  const d = C.defaultEnd("daily"); assert.match(d, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(C.periodProblem("monthly", "2026-11-29")); assert.ok(!C.periodProblem("monthly", "2026-11-30"));
});

test("lossless decimals keep exact tokens", () => {
  const v = C.parseLossless('{"a":45.186848771929824,"b":[37104397.448750615]}');
  assert.equal(String(v.a), "45.186848771929824");
  assert.equal(String(v.b[0]), "37104397.448750615");
});

test("pdf text is single-byte safe; ₹ and ▲▼ are kept for vector drawing, dashes map to cp1252", () => {
  assert.equal(winAnsi("₹5 · x"), "₹5 · x");
  assert.equal(winAnsi("a — b"), "a \x97 b");
  assert.ok(/^[\x20-\xff\u20b9\u25b2\u25bc]*$/.test(winAnsi("₹ — ▲ 日本")));
});

test("monthly generate then frozen retrieval is complete and repeatable", async () => {
  const { api } = mk({ wipState: "certified" });
  const g = await api.generate("monthly", "2026-11-30");
  const a = await api.retrieveFrozen(g.snapshot);
  const b = await api.retrieveFrozen(g.snapshot);
  assert.equal(a.meta.fingerprint, b.meta.fingerprint);
  assert.equal(a.doc.sections.pipeline.data.rows.length, 2683);
  assert.equal(a.doc.sections.material_shortages.data.rows.length, 6582);
});

test("WIP generation refused (55000) without approved close, and never retried", async () => {
  const { m, api } = mk({ wipState: "none" });
  await assert.rejects(() => api.generate("wip", "2026-11-30"), (e) => e.code === "55000" || /WIP/i.test(e.title || e.message));
  assert.equal(m.st.calls.filter((c) => c.name === "ei_periodic_generate_v1").length, 1);
});

test("WIP exact numeric tokens survive frozen retrieval", async () => {
  const { api } = mk({ wipState: "certified" });
  const g = await api.generate("wip", "2026-11-30");
  const r = await api.retrieveFrozen(g.snapshot);
  assert.equal(String(r.doc.sections.wip.data.totals[3]), "37104397.448750615");
});

test("concurrent generation is single-flight", async () => {
  const { m, api } = mk({ generateDelayMs: 50 });
  const p1 = api.generate("daily", C.defaultEnd("daily"));
  await assert.rejects(() => api.generate("daily", C.defaultEnd("daily")));
  await p1;
  assert.equal(m.st.calls.filter((c) => c.name === "ei_periodic_generate_v1").length, 1);
});
