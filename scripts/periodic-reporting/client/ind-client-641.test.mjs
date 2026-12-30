// IND final correction (#641): client acceptance of the two deployed server contracts on SYNTHETIC, live-shaped fixtures. Nothing here touches a hosted project.
//  - IND_REQUIREMENT_PRIORITY_V1 (material_shortages.data.ind_requirement_priority): the server's ranking, shown with its basis, identical on screen, infographic, PDF and detail.
//  - EI_EXCEPTION_DIAGNOSTICS_V1 (section exception_diagnostics): "Records to complete", on screen only.
// The client holds no calculation and no second source of truth: every number is the server's, and a block that does not reconcile is refused whole.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createMock } from "./mock-server.mjs";
import { indPriorityFixture, diagnosticsFixture } from "./fixtures.mjs";
import { createReportApi } from "../../../public/shared/js/periodic-reporting-api.js";
import * as E from "../../../public/shared/js/periodic-reporting-evidence.js";
import { story } from "../../../public/shared/js/periodic-reporting-story.js";
import { detailHtml } from "../../../public/shared/js/periodic-reporting-detail.js";
import { briefingHtml, briefingCards } from "../../../public/shared/js/periodic-reporting-brief.js";
import { buildReportPdf } from "../../../public/shared/js/periodic-reporting-report.js";
import { buildAnnexures } from "../../../public/shared/js/periodic-reporting-annex.js";
import { screenHtml, dossierHtml } from "../../../public/shared/js/periodic-reporting-view.js";
import { diagnosticsModel, diagnosticsHtml, diagnosticsDialogHtml, gapCount, itemLine, REVIEW_TEXT } from "../../../public/shared/js/periodic-reporting-diagnostics.js";

const root = new URL("../../../", import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), "utf8").replace(/\r\n/g, "\n");
const text = (h) => h.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ");
const pdfOf = (b) => [...Buffer.from(b).toString("latin1").matchAll(/\(((?:[^()\\]|\\.)*)\) Tj/g)].map((m) => m[1].replace(/\\([()\\])/g, "$1")).join(" ");
const plain = (doc) => JSON.parse(JSON.stringify(doc, (k, v) => (v && v.token !== undefined ? v.token : v)));
const exportedAt = new Date("2026-12-24T09:05:00Z");
async function get(kind = "monthly", opts = { final: true, ind: true }) {
  const m = createMock(opts); const api = createReportApi({ getToken: async () => "t", transport: m.transport });
  const end = kind === "daily" ? "2026-12-23" : kind === "weekly" ? "2026-12-20" : "2026-11-30";
  return plain((await api.document(kind, end)).doc);
}
const withInd = (doc, patch) => { const d = plain(doc); const p = d.sections.material_shortages.data.ind_requirement_priority; if (typeof patch === "function") patch(p); else Object.assign(p, patch); return d; };
const surfaces = async (doc) => {
  const s = story(doc, {}, {});
  return { screen: text(`${s.areas.join(" ")} ${detailHtml(doc, "materials")}`), info: text(briefingHtml(doc, { exportedAt })), pdf: pdfOf(buildReportPdf({ doc, annexures: buildAnnexures(doc), exportedAt })) };
};

test("priority model: the live-shaped block is read as supplied (state, counts, basis) and refused whole when it does not reconcile", async () => {
  const doc = await get();
  const ip = E.indRequirementPriority(doc);
  assert.equal(ip.established, true); assert.equal(ip.state, "PROVISIONAL"); assert.equal(ip.assessed, 27); assert.equal(ip.ranked, 15); assert.equal(ip.provisional, 27);
  assert.equal(ip.items[0].name, "Box Strap White 12 MM - 5 KG"); assert.equal(ip.items[0].basis, "Based on 8 months of recorded consumption");
  const v = E.priorityView(doc, 5).indView;
  assert.equal(v.headline, "15 of 27 assessed IND items still need supply after stock and open indents.");
  assert.match(v.note, /fewer than 12 months of recorded use, so they are early indications, not purchase recommendations/);
  assert.equal(E.priorityView(doc, 5).ind, null, "an established ranking replaces the 'priority data unavailable' note");
  assert.match(v.items[0].line, /^6 Nos still needed · 0 in stock · based on 8 months of recorded consumption · early indication$/);
  for (const [patch, why] of [[{ ranked_items: 40 }, "ranked above assessed"], [{ provisional_items: 3 }, "PROVISIONAL state with fewer provisional items"], [{ contract: "OTHER" }, "wrong contract"], [{ items: "x" }, "items not a list"], [{ state: "ESTABLISHED" }, "ESTABLISHED with provisional items"], [{ assessed_items: null }, "missing count"]]) {
    const out = E.priorityView(withInd(doc, patch), 5);
    assert.equal(out.indView, undefined, why); assert.ok(out.invalid.some((t) => /Indirect Materials & Utilities priority/.test(t)), why);
  }
  assert.equal(E.priorityView(withInd(doc, (p) => { p.items[1].evidence_state = "UNKNOWN"; }), 5).indView, undefined, "a malformed item refuses the block");
});

test("states: ESTABLISHED, MIXED, NOT_ESTABLISHED and an older server without the block", async () => {
  const doc = await get();
  const est = plain(doc); est.sections.material_shortages.data.ind_requirement_priority = indPriorityFixture("ESTABLISHED");
  const ve = E.priorityView(est, 5).indView; assert.equal(ve.note, ""); assert.equal(ve.items.some((i) => i.provisional), false);
  const mix = plain(doc); mix.sections.material_shortages.data.ind_requirement_priority = indPriorityFixture("MIXED");
  const vm = E.priorityView(mix, 5).indView; assert.match(vm.note, /^20 readings rest on fewer than 12 months/); assert.equal(vm.items[2].provisional, false);
  const none = withInd(doc, { state: "NOT_ESTABLISHED", reason: "Indirect-material priority is not available for this month.", items: [], assessed_items: null, ranked_items: null });
  const vn = E.priorityView(none, 5); assert.equal(vn.indView, undefined); assert.match(vn.ind, /not available|no requirement basis/);
  const old = plain(doc); delete old.sections.material_shortages.data.ind_requirement_priority;
  assert.equal(E.indRequirementPriority(old), null); assert.equal(E.priorityView(old, 5).indView, undefined);
});

test("one reading on every surface: screen, detail, infographic and PDF carry the same items, counts and early-indication wording", async () => {
  for (const kind of ["daily", "monthly"]) {
    const doc = await get(kind), s = await surfaces(doc);
    for (const [name, t] of Object.entries(s)) {
      // the infographic omits indirect-material requirements (issue 641 design, section 6.5); the screen Details and PDF materials page keep them
      if (name === "info") { assert.doesNotMatch(t, /Box Strap|IND items needing/, `${kind} ${name}`); continue; }
      assert.match(t, /Indirect Materials & Utilities/, `${kind} ${name}`);
      assert.match(t, /Box Strap White 12 MM - 5 KG/, `${kind} ${name}`);
    }
    assert.match(s.screen, /15 of 27 assessed IND items still need supply/); assert.match(s.screen, /Early indication/i); assert.match(s.screen, /not purchase recommendations/);
    const mat = briefingCards(doc).find((c) => c.id === "materials"), flat = mat.groups.flatMap((g) => g.rows);
    assert.ok(flat.some((r) => r.label === "IND items needing supply" && r.value === "15 of 27" && /not purchase recommendations/.test(r.note || r.detail || JSON.stringify(r))), "the briefing card carries the count and the caveat");
    assert.ok(flat.some((r) => r.label === "IND priority material" && r.value === "Box Strap White 12 MM - 5 KG" && /not a purchase recommendation/.test(JSON.stringify(r))));
    assert.match(s.pdf, /early indications, not purchase recommendations/);
    for (const [name, t] of Object.entries(s)) assert.doesNotMatch(t, /PROVISIONAL|IND_REQUIREMENT|net_requirement|cover_ratio|recommended_qty/, `no internal wording on ${name}`);
  }
});

test("no second source of truth: changing only the server's numbers changes every surface, and the client source holds no ranking arithmetic", async () => {
  const doc = await get("daily");
  const d2 = withInd(doc, (p) => { p.ranked_items = 2; p.items = p.items.slice(0, 2); p.provisional_ranked_items = 2; });
  const t = text(story(d2, {}, {}).areas.join(" "));
  assert.match(t, /2 of 27 assessed IND items still need supply/); assert.doesNotMatch(t, /Engine Oil/);
  const src = read("public/shared/js/periodic-reporting-evidence.js"), a = src.indexOf("export function indRequirementPriority"), b = src.indexOf("export const PM_ACTION");
  const code = src.slice(a, b);
  assert.doesNotMatch(code, /\.sort\(|\breduce\(|Math\.(max|min)/, "the ranking is never re-sorted or re-aggregated on the client");
  assert.doesNotMatch(code, /cover_ratio|recommended_qty/, "the client does not read the cover ratio or the rounded recommendation (the gross requirement is read as supplied)");
});

// ------------------------------------------------------------------------------------------------ Records to complete
const full = (o) => ({ status: "PARTIAL", reason: "ON_SCREEN_DIAGNOSTICS_ONLY", data: diagnosticsFixture(o) });
test("diagnostics model: groups in plain words, the indirect-material groups first, every number the server's", () => {
  const m = diagnosticsModel(full({ fy: true, retired: true }));
  assert.equal(m.state, "ok"); assert.equal(m.groups.length, 5);
  assert.deepEqual(m.groups.map((g) => g.indirect), [true, true, true, true, true]);
  const html = diagnosticsHtml(m), t = text(html);
  assert.match(t, /Not imported: Dec 2025, Jan 2026, Feb 2026, Mar 2026\./);
  assert.match(t, /Carbon Paper:?\s+8 months: the unit recorded in Tally differs from the item's unit\./);
  assert.match(t, /Mar 2027 for SASV 2026-2027:?\s+70 of 70 items are not recorded yet\. Access to that Tally company has not been confirmed\./);
  assert.match(t, /Copier Paper - A5 \(80 GSM\): the former Tally name "A5 Paper Bundle" is back in current stock \(12\); the item is held back/);
  assert.match(t, /Box Strap White 12 MM - 5 KG \(Nos\): 8 of 12 months of use recorded; missing 4 months/);
  assert.match(html, /pr-diag-fy/); assert.match(t, /What to do: The owner confirms/);
  assert.doesNotMatch(t, /UOM_MISMATCH|DUPLICATE_IDENTITY|ALIAS_OVERLAP|PARTIAL_ALIASES|EI_EXCEPTION|ON_SCREEN|\bIND_[A-Z_]+/, "no internal code is shown to management");
  assert.match(t, /Showing|Records to complete|not part of the report, the PDF or the share image/);
});
test("diagnostics model: the existing IND_IND_DEMAND_SOURCE_REVIEW code is kept as supplied (compatibility)", () => {
  const m = diagnosticsModel(full());
  assert.ok(m.groups.some((g) => g.code === "IND_IND_DEMAND_SOURCE_REVIEW" && g.indirect), "the doubled prefix is accepted unchanged");
  assert.ok(diagnosticsHtml(m).includes('data-diag-group="IND_IND_DEMAND_SOURCE_REVIEW"'));
  const m2 = diagnosticsModel({ status: "PARTIAL", data: { ...diagnosticsFixture(), groups: diagnosticsFixture().groups.map((g) => (g.code === "IND_IND_DEMAND_SOURCE_REVIEW" ? { ...g, code: "IND_DEMAND_SOURCE_REVIEW" } : g)) } });
  assert.ok(m2.groups.some((g) => g.code === "IND_DEMAND_SOURCE_REVIEW" && g.indirect), "a later single-prefix code reads the same");
});
test("diagnostics model: refusals, withheld and empty states never break the report", () => {
  assert.equal(diagnosticsModel(null).state, "unavailable");
  assert.equal(diagnosticsModel({ status: "WITHHELD", data: null }).state, "withheld");
  assert.equal(diagnosticsHtml(diagnosticsModel({ status: "WITHHELD", data: null })), "");
  assert.equal(diagnosticsModel({ status: "UNAVAILABLE", data: null }).state, "unavailable");
  const bad = (d) => diagnosticsModel({ status: "PARTIAL", data: d });
  assert.equal(bad({ groups: "x" }).state, "unavailable");
  assert.equal(bad({ ...diagnosticsFixture(), group_count: 99 }).state, "unavailable");
  assert.equal(bad({ ...diagnosticsFixture(), contract: "OTHER" }).state, "unavailable");
  assert.equal(bad({ groups: [{ code: "X", title: "t", items: [] }] }).state, "unavailable", "a group without its count");
  const none = bad({ contract: "EI_EXCEPTION_DIAGNOSTICS_V1", group_count: 0, groups: [] });
  assert.equal(none.state, "none"); assert.match(text(diagnosticsHtml(none)), /Nothing needs completing right now/);
  assert.match(diagnosticsHtml(null, { loading: true }), /aria-busy/);
  assert.match(text(diagnosticsHtml(null, { error: "The list could not be read." })), /Unavailable/);
  assert.equal(Object.keys(REVIEW_TEXT).length, 5);
  assert.match(itemLine({ code: "IND_CONSUMPTION_EVIDENCE_CONFLICT" }, { name: "X", conflicts: [{ review: "SOMETHING_NEW" }] }), /the record needs review/, "an unknown review kind gets a safe sentence, not a raw code");
});
test("on screen only: a compact button ends the Materials Inventory card; the list opens in a dialog; no document, infographic or PDF carries it", async () => {
  const doc = await get();
  const ctx = { live: false, loading: new Set(), diag: { state: "done", section: full({ fy: true }) } };
  const scr = screenHtml(doc, ctx);
  assert.match(scr, /id="prDiagBtn"[^>]*data-act="diag"|data-act="diag"[^>]*id="prDiagBtn"/); assert.match(scr, /pr-screen-only/);
  assert.doesNotMatch(scr, /data-panel="diag"/, "there is no separate card: every diagnostic group concerns materials or their planning records");
  const at = scr.indexOf('mi-materials'), nextCard = scr.indexOf('<section class="mi-card', at + 10), btn = scr.indexOf('id="prDiagBtn"');
  assert.ok(at > 0 && btn > at && (nextCard < 0 || btn < nextCard), "the button is inside the Materials Inventory card, at its end");
  assert.match(text(scr), /Records to complete/);
  assert.doesNotMatch(screenHtml(doc, { live: false, loading: new Set() }), /prDiagBtn/, "no diag state, no button");
  assert.equal(screenHtml(doc, { ...ctx, diag: { state: "done", section: { status: "WITHHELD", data: null } } }).includes("prDiagBtn"), false, "a reader without access sees no button");
  assert.match(diagnosticsDialogHtml(null, { loading: true }), /role="dialog"[^>]*aria-modal="true"[^>]*aria-labelledby="prDiagTitle"/);
  assert.match(diagnosticsDialogHtml(null, { loading: true }), /aria-busy/);
  assert.match(diagnosticsDialogHtml(null, { error: "The list could not be read." }), /The list could not be read/);
  const dlg = diagnosticsDialogHtml(diagnosticsModel(full({ fy: true })), {});
  assert.match(dlg, /data-act="ov-close"[^>]*data-ov="diag"/, "backdrop closes"); assert.match(dlg, /data-ov-x="1"[^>]*aria-label="Close"/, "top-right cross"); assert.match(dlg, /ps-ov-full/, "full-screen on narrow screens");
  assert.doesNotMatch(dossierHtml(doc, {}), /Records to complete|prDiagBtn/);
  const s = await surfaces(doc);
  for (const t of Object.values(s)) assert.doesNotMatch(t, /Records to complete|Not imported:|Access to that Tally company/);
});
test("temporary processing is told apart from genuine gaps", () => {
  const sec = { status: "AVAILABLE", data: { contract: "EI_EXCEPTION_DIAGNOSTICS_V1", group_count: 2, groups: [
    { code: "MATERIAL_EVIDENCE_UNAVAILABLE", kind: "INTEGRITY", title: "Material evidence is being refreshed", item_count: 1, items: [{}], remedy: "refresh" },
    { code: "RM_STOCK_RECORD", kind: "MASTER", title: "Stock records to correct", item_count: 1, items: [{ name: "Item A" }], remedy: "Correct the record." }] } };
  const m = diagnosticsModel(sec), h = diagnosticsHtml(m, {});
  assert.match(h, /Still being updated \(no action needed\)/); assert.match(h, /Wait for the update to finish/);
  assert.equal(gapCount(m), 1, "only the genuine gap is counted on the button");
  assert.doesNotMatch(text(h), /MATERIAL_EVIDENCE_UNAVAILABLE|RM_STOCK_RECORD/, "no internal code is shown");
});
test("one request, on request only: the controller reads the section once, when asked, and never for the manufacturing statement", () => {
  const src = read("public/shared/js/periodic-reporting.js");
  assert.equal((src.match(/api\.section\(kind, end, DIAGNOSTICS_SECTION/g) || []).length, 1, "a single read site");
  assert.match(src, /kind === "wip" \|\| S\.diag\?\.state === "loading"/, "no second read while one is in flight");
  assert.match(src, /a === "diag"/, "the read starts only from the reader's own action");
  assert.equal((src.match(/loadDiagnostics\(/g) || []).length, 2, "the definition and the one click handler; never called by generate");
  assert.match(src, /diag: S\.kind === "wip" \? null : S\.diag/);
  assert.match(src, /S\.docStages = null; S\.refusal = null; S\.diag = null;/, "a new report drops the previous list");
  assert.doesNotMatch(read("public/shared/js/periodic-reporting-export.js") + read("public/shared/js/periodic-reporting-report.js") + read("public/shared/js/periodic-reporting-annex.js"), /periodic-reporting-diagnostics|DIAGNOSTICS_SECTION|diagnosticsHtml/, "exports never import the panel");
});
test("module tokens: every periodic-reporting import carries the one release token", () => {
  const files = fs.readdirSync(new URL("public/shared/js/", root)).filter((f) => /^periodic-reporting.*\.js$/.test(f));
  const toks = new Set();
  for (const f of files) for (const m of read(`public/shared/js/${f}`).matchAll(/\?v=(\d{8}-pr\d+)/g)) toks.add(m[1]);
  assert.deepEqual([...toks], ["20261230-pr41"]);
});
