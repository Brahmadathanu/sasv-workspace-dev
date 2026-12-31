// The management indicators and the one design of the screen, infographic and PDF: definitions, reconciliation, evidence states, old-server compatibility and layout. SYNTHETIC data only.
import test from "node:test";
import assert from "node:assert/strict";
import { createMock } from "./mock-server.mjs";
import { startServer, launch, openApp } from "./harness.mjs";
import { withSupply, withIndicators, indPriorityFixture, INDICATOR_ROWS as rows } from "./fixtures.mjs";
import * as M from "../../../public/shared/js/periodic-reporting-model.js";
import { managementView, rankShortages, financePosition, SHORTAGE_BASIS } from "../../../public/shared/js/periodic-reporting-management.js";
import { dashboardHtml, briefingHtml } from "../../../public/shared/js/periodic-reporting-brief.js";
import { detailHtml } from "../../../public/shared/js/periodic-reporting-detail.js";
import { buildReportPdf } from "../../../public/shared/js/periodic-reporting-report.js";
import { buildAnnexures } from "../../../public/shared/js/periodic-reporting-annex.js";

const KINDS = ["daily", "weekly", "monthly"], END = { daily: "2026-12-14", weekly: "2026-12-13", monthly: "2026-11-30" }, base = {};
for (const k of KINDS) base[k] = JSON.parse((await createMock({ final: true, ind: true, unassigned: true, namedSku: "ranked" }).handle("ei_periodic_report_document_v1", { p_kind: k, p_end: END[k] })).text);
const get = (kind = "daily", { supply = {}, change, ...ind } = {}) => { const d = withIndicators(withSupply(structuredClone(base[kind]), { rows, ...supply }), ind); change?.(d.sections, d); return d; };
const text = (h) => h.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/\s+/g, " ");
const pdfOf = (doc) => { const b = buildReportPdf({ doc, annexures: buildAnnexures(doc), exportedAt: new Date("2026-12-25T14:27:00Z") }); return Object.assign([...Buffer.from(b).toString("latin1").matchAll(/\(((?:[^()\\]|\\.)*)\) Tj/g)].map((m) => m[1].replace(/\\([()\\])/g, "$1")).join(" ").replace(/\s+/g, " ").split("\n"), { meta: b.meta }); };
const surfaces = (doc) => ({ screen: text(dashboardHtml(doc, { sales: 1, materials: 1 })), infographic: text(briefingHtml(doc)), pdf: pdfOf(doc)[0] });
const near = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) < e, `${a} against ${b}`);

test("priority shortages: the complete population in one deterministic order, ongoing production first, no cut-off, no quantity threshold", () => {
  const m = managementView(get()).materials, [rm, pm] = m.critical;
  assert.deepEqual([rm.short, pm.short, m.short.total], [5, 4, 9]); assert.equal(m.rows.length, 9, "nothing is left out");
  assert.deepEqual(rm.rows.map((r) => r.name), ["Synthetic dried root A", "Synthetic base oil B", "Synthetic resin C", "Synthetic seed D", "Synthetic salt E"]);
  assert.deepEqual(pm.rows.map((r) => r.inProcess), [11, 7, 5, 0], "batches in production lead; a material short only for batches not yet started keeps its place");
  const again = rankShortages([...m.rows].reverse()); assert.deepEqual(again.map((r) => r.name), m.rows.map((r) => r.name), "the order does not depend on the input order");
  assert.deepEqual([rm.inProduction, rm.belowNeed, rm.sharedOnly], [3, 3, 2]); assert.equal(rm.belowNeed + rm.sharedOnly, rm.short, "own shortage and shared demand partition the population");
  assert.deepEqual(rm.rows.map((r) => r.cause), ["Both", "Shared", "Both", "Both", "Shared"]);
  assert.match(SHORTAGE_BASIS, /No material is classified as critical, and no minimum quantity or cut-off is applied/);
  const a = { inProcess: 1, batches: 5, ownNeed: 0, lines: 2, rank: 9, name: "a" };
  for (const [k, v] of [["inProcess", 2], ["batches", 6], ["ownNeed", 1], ["lines", 3], ["rank", 1]]) assert.equal(rankShortages([a, { ...a, name: "b", [k]: v }])[0].name, "b", `${k} decides when the ones before it are equal`);
});

test("priority shortages: every supporting report states the meaning and the ranking; the annexure lists every material in the same order", () => {
  for (const kind of KINDS) {
    const doc = get(kind), pdf = pdfOf(doc)[0], detail = text(detailHtml(doc, "materials")), order = managementView(doc).materials.critical.flatMap((c) => c.rows.map((r) => r.name));
    for (const [n, t] of [["pdf", pdf], ["detail", detail]]) { assert.match(t, /ranked by batches short that are already in production/, `${kind} ${n}`); assert.match(t, /not assessed/); }
    const annex = pdf.slice(pdf.lastIndexOf("Annexure A")); let at = -1;
    for (const name of order) { const i = annex.indexOf(name, at + 1); assert.ok(i > at, `${kind}: ${name} in order`); at = i; assert.ok(detail.includes(name)); }
    const ig = text(briefingHtml(doc)); assert.match(ig, /Priority RM Shortages 5 RM short in total/); assert.match(ig, /Priority PM Shortages 4 PM short in total/); assert.ok(ig.indexOf("Priority RM") < ig.indexOf("Priority PM")); assert.match(ig, /2 materials require stock-record verification/); assert.match(detail, /Materials not assessed: 2/); assert.match(detail, /Not linked to any Tally stock item/);
  }
});

test("a reader without procurement access keeps the same order, batches and causes, and no quantity on any surface; withheld and unavailable evidence is said, never zero", () => {
  const doc = get("daily", { supply: { access: "denied" } }), full = managementView(get()).materials, m = managementView(doc).materials;
  assert.deepEqual(m.rows.map((r) => [r.name, r.batches, r.inProcess, r.cause]), full.rows.map((r) => [r.name, r.batches, r.inProcess, r.cause]));
  for (const [k, t] of Object.entries({ ...surfaces(doc), detail: text(detailHtml(doc, "materials")) })) assert.doesNotMatch(t, /Short quantity|420\.5|64,000|Outstanding indent value/, k);
  for (const change of [(S) => { S.material_shortages = { ...S.material_shortages, status: "WITHHELD", data: null }; }, (S) => { S.material_shortages = { ...S.material_shortages, status: "UNAVAILABLE", data: null }; }]) {
    const d = get("daily", { change }); for (const [k, t] of Object.entries(surfaces(d))) { assert.doesNotMatch(t, /No (RM|PM) short|0 (RM|PM) short/, k); assert.match(t, /not shown for this access|could not be assessed/, k); }
  }
  const interim = surfaces(get("daily", { supply: { state: "INTERIM" } })); for (const [k, t] of Object.entries(interim)) assert.match(t, /Interim\. Newer stock/, k);
});

test("IND: valued by its full name; a shortage only from an established requirement net of stock and indents, never from zero stock, low cover or a provisional reading; the limitation stays in the detail and the PDF", () => {
  const withPriority = (state, patch) => (S) => { const p = indPriorityFixture(state); patch?.(p); S.material_shortages.data.ind_requirement_priority = p; };
  for (const kind of KINDS) {
    const doc = get(kind), s = surfaces(doc), detail = text(detailHtml(doc, "materials")); assert.equal(managementView(doc).materials.indirect, null);
    assert.match(s.infographic, /Indirect Materials & Utilities \(IND\) ₹/); assert.doesNotMatch(s.infographic, /minimum stock|cannot be given|yet assessable|IND shortage/i);
    for (const t of [s.pdf, detail]) { assert.match(t, /No agreed minimum stock levels are recorded/); assert.match(t, /Zero stock, low cover or a provisional reading alone is not a shortage/); }
    // every provisional item in the fixture is at zero stock
    const prov = get(kind, { change: withPriority("PROVISIONAL") }); assert.equal(managementView(prov).materials.indirect, null);
    for (const t of [surfaces(prov).screen, surfaces(prov).infographic]) assert.doesNotMatch(t, /IND shortage|Box Strap/);
    const est = get(kind, { change: withPriority("ESTABLISHED") }), m = managementView(est).materials.indirect; assert.deepEqual([m.count, m.name, m.qty], [15, "Box Strap White 12 MM - 5 KG", "6 Nos"]);
    for (const [k, t] of Object.entries(surfaces(est))) assert.match(t, /IND shortages[^]*15[^]*Box Strap White/, k);
    const mixed = managementView(get(kind, { change: withPriority("MIXED") })).materials.indirect; assert.deepEqual([mixed.count, mixed.name], [6, "Engine Oil (SAE 20W-40)"], "provisional items ranked ahead are passed over and not counted");
    assert.equal(managementView(get(kind, { change: withPriority("ESTABLISHED", (p) => { for (const x of p.items) x.net_requirement_qty = 0; }) })).materials.indirect, null, "covered by stock and indents");
    assert.equal(managementView(get(kind, { change: withPriority("ESTABLISHED", (p) => { p.ranked_items = 40; }) })).materials.indirect, null, "a block that does not reconcile is refused");
  }
});

test("terms: RM, PM and IND by their approved names on nine outputs, the details and the annexures; no 'critical' material and no consumables wording", () => {
  for (const kind of KINDS) for (const doc of [get(kind), get(kind, { supply: { access: "denied" } }), structuredClone(base[kind])]) {
    const all = { ...surfaces(doc), detail: text(detailHtml(doc, "materials")), production: text(detailHtml(doc, "production")), annex: JSON.stringify(buildAnnexures(doc)) };
    for (const [k, t] of Object.entries(all)) { assert.deepEqual([...t.matchAll(/.{0,40}(consumables?\b|indirect[- ]materials?\b(?! & Utilities)|Bottled or packed|Units packed|critical (shortages?|materials?|RM|PM)).{0,20}/gi)].map((x) => x[0]), [], `${kind} ${k}`); assert.doesNotMatch(t, /indirect materials & utilities/, `${kind} ${k}: the approved name keeps its form`); }
  }
});

test("shortage quantity: every surface says it is the need beyond stock before indents; indent cover and the uncovered part stay in the detail and the annexure", () => {
  for (const kind of KINDS) {
    const doc = get(kind), s = surfaces(doc), detail = text(detailHtml(doc, "materials")), r = managementView(doc).materials.critical[0].rows[0];
    assert.equal(r.short, "420.5 Kg"); assert.match(s.infographic, /Priority RM Shortages 5 RM short in total Material Batches affected Short quantity Synthetic dried root A 24 420\.5 Kg/);
    for (const k of ["screen", "infographic"]) assert.match(s[k], /Short quantity: queue need beyond recorded stock, before indents/, `${kind} ${k}`);
    for (const t of [s.pdf, detail]) { assert.match(t, /It is not a purchase quantity/); assert.match(t, /Not covered by indents/); assert.match(t, /does not confirm an order or a receipt/); }
    assert.doesNotMatch(s.infographic, /indent cover|not covered|to be (bought|procured)|purchase/i);
  }
});

test("finished goods: the value, its split by godown, then named SKU shortages; no godown is given an out-of-stock count on any output", () => {
  for (const kind of KINDS) {
    const doc = get(kind), { godowns: g, priority: p } = managementView(doc).fg, src = M.dataOf(doc, "finished_goods"), all = surfaces(doc), detail = text(detailHtml(doc, "fg"));
    near(g.rows.reduce((a, r) => a + r.amount, 0), src.scope.stock_value.overall, 0.5); near(g.rows.reduce((a, r) => a + r.share, 0), 1, 1e-9);
    assert.deepEqual([p.out, p.low, p.rows.length], [18, 27, 9]); assert.deepEqual(p.rows.map((r) => r.name), src.priority_skus.rows.map((r) => `${r.item}, ${r.pack_size} ${r.uom === "Nos" ? "nos" : r.uom}`), "the server's order is kept");
    for (const [k, t] of Object.entries({ ...all, detail })) {
      assert.match(t, /Synthetic Godown North[^]*Synthetic Depot East[^]*Synthetic Rasayanam A, 100 g[^]*Synthetic Thailam B, 200 mL[^]*Synthetic Choornam C, 50 g/, k);
      assert.match(t, /18 (SKUs )?out of stock, 27 low/, k); assert.match(t, /Outside Kerala/, k); assert.match(t, /MOS/, k); assert.match(t, /0\.079/, k); assert.match(t, /as in Stock Checker/, k); assert.doesNotMatch(t, /Out-of-stock SKUs|Low-stock SKUs|Critical SKU|critical stock item|SKU.and.godown|KKD MAIN/i, k);
      for (const r of src.by_godown.rows) assert.doesNotMatch(t, new RegExp(`${r.name}[^A-Z]*\\b${r.out_of_stock_skus}\\b[^A-Z]*\\b${r.low_skus}\\b`), `${k}: no count beside a godown`);
    }
    for (const t of [all.pdf, detail]) { assert.match(t, /same MRP inside and outside Kerala is kept at one godown and moved when needed/); assert.match(t, /batches in production are not counted/); }
    const old = get(kind, { priority: false, godowns: false }); assert.equal(managementView(old).fg.priority, null);
    for (const [k, t] of Object.entries(surfaces(old))) { assert.match(t, /Head Office . Inside Kerala/, k); assert.match(t, /Named SKU shortages are not available in this report/, k); }
  }
  const off = managementView(get("daily", { change: (S) => { S.finished_goods.data.by_godown.rows[0].stock_value += 5000; } })).fg.godowns;
  assert.match(off.gap, /differ from the total/); assert.equal(off.rows[0].share, null, "no share of a total the parts do not make up");
  const zero = managementView(get("daily", { change: (S) => { S.finished_goods.data.by_godown.rows[2].stock_value = null; } })).fg.godowns; assert.equal(zero.rows[2].value, "not available"); assert.match(zero.gap, /no value/);
});
test("named SKU shortages that do not hold together are withheld whole; an empty list is said plainly", () => {
  const pr = (change) => managementView(get("daily", { change: (S) => change(S.finished_goods.data.priority_skus) })).fg.priority;
  for (const [why, c] of [["another contract", (p) => { p.contract = "X"; }], ["a missing count", (p) => { p.low_skus = null; }], ["more SKUs than positions", (p) => { p.positions = 3; }], ["positions without rows", (p) => { p.rows = []; }], ["an unknown market", (p) => { p.rows[0].market = "NORTH"; }],
    ["out of stock with stock", (p) => { p.rows[1].stock = 5; }], ["a shortage without demand", (p) => { p.rows[2].monthly_demand = 0; }], ["a month or more of stock", (p) => { p.rows[0].mos = 1; }], ["no MOS", (p) => { p.rows[0].mos = null; }], ["no name", (p) => { p.rows[0].item = ""; }]]) assert.equal(pr(c), null, why);
  const none = get("daily", { change: (S) => { Object.assign(S.finished_goods.data.priority_skus, { out_of_stock_skus: 0, no_stock_anywhere_skus: 0, low_skus: 0, negative_skus: 0, not_assessed_skus: 4, positions: 0, rows: [] }); } });
  assert.match(surfaces(none).screen, /No SKU short/); assert.match(surfaces(none).screen, /4 SKUs lack stock or forecast records and are not assessed/);
});

test("sales territory: the district leads when it covers the same sales; otherwise the region stands and is named as a region; unmapped sales are one figure with causes that add up", () => {
  for (const kind of KINDS) {
    const doc = get(kind), s = managementView(doc).sales, d = M.dataOf(doc, "sales_territory").districts;
    assert.equal(s.basis, "district"); assert.equal(s.territory.label, "Synthetic District One");
    near(s.territories.reduce((a, r) => a + r.current, 0) + s.unmapped.amount, d.scope_value, 0.05); near(s.unmapped.causes.reduce((a, c) => a + c.value, 0), s.unmapped.amount, 0.05);
    for (const [k, t] of Object.entries(surfaces(doc))) { assert.match(t, /Leading district/, k); assert.match(t, /incomplete debtor KYC/, k); assert.match(t, /not linked to a debtor/, k); assert.match(t, /Leading product/, k); }
    assert.equal((surfaces(doc).infographic.match(/Unmapped sales/g) || []).length, 1);
    for (const alt of [get(kind, { districts: false }), get(kind, { change: (S) => { S.sales_territory.data.districts.scope_value += 1; } })]) { assert.equal(managementView(alt).sales.basis, "region"); assert.match(surfaces(alt).infographic, /Leading region/); }
  }
  const none = get("daily", { change: (S) => { const t = S.sales_territory.data; for (const r of t.rows) if (r.key === null) r.current = { ...r.current, sales_value: 0 }; t.districts.without_district_value = 0; t.unassigned_reasons = []; } });
  assert.equal(managementView(none).sales.unmapped, null); for (const [k, t] of Object.entries(surfaces(none))) assert.doesNotMatch(t, /Unmapped sales:|Unmapped sales ₹/, k);
});

test("sales: 'leading' is qualified when the unmapped sales could change first place, and nothing is ranked while the period's sales are missing", () => {
  const close = get("daily", { change: (S) => { const d = S.sales_territory.data.districts; d.rows[1].sales_value = d.rows[0].sales_value - 1; } });
  assert.equal(managementView(close).sales.territory.title, "Leading district (mapped sales)");
  const missing = get("daily", { change: (S) => Object.assign(S.sales.data.current, { observed_mapped_amount: null, status: "UNAVAILABLE", unavailable_reason: "NO_TRANSACTIONS_RECORDED", source_watermark: null, availability: { state: "AVAILABLE_THROUGH_REQUEST", latest_mapped_date: "2026-12-14" } }) });
  const s = managementView(missing).sales; assert.equal(s.territory, null); assert.equal(s.product, null); assert.match(s.held, /not ranked/);
  for (const [k, t] of Object.entries(surfaces(missing))) assert.match(t, /not ranked, because sales for the day are not complete/, k);
});

test("production: active batches and stages first, then packs with bottling/packing completed, then packs transferred, each across distinct SKUs; an SKU count is withheld unless its lines add up", () => {
  for (const kind of KINDS) {
    const doc = get(kind), p = managementView(doc).production;
    assert.equal(p.active.stages.reduce((a, x) => a + x.n, 0), p.active.total);
    const lines = M.skuOps(doc, "filling_packing").rows.filter((r) => r.measure === "FG_TRANSFER" && r.packs); assert.equal(p.transferredSkus, new Set(lines.map((r) => r.sku)).size);
    const filled = M.skuOps(doc, "filling_packing").rows.filter((r) => r.measure === "FILLING" && r.packs); assert.equal(p.packedSkus, new Set(filled.map((r) => r.sku)).size); assert.ok(p.packedSkus > 0);
    for (const [k, x] of Object.entries(surfaces(doc))) assert.match(x, /Bottling\/packing completed [\d,]+ packs across \d+ SKUs/, k);
    const t = surfaces(doc).infographic, order = ["active batches", "Not Initiated", "Bottling/packing completed", "Transferred to FG stores"].map((x) => t.indexOf(x)); assert.deepEqual([...order].sort((a, b) => a - b), order); assert.ok(order[0] > 0);
    const short = get(kind, { change: (S) => { const r = S.filling_packing.data.rows, at = r.findIndex((x) => x.measure === "FG_TRANSFER"); r.splice(at, 1); S.filling_packing.data.total_rows -= 1; } });
    assert.equal(managementView(short).production.transferredSkus, null, "lines that do not add up to the packs give no SKU count"); assert.doesNotMatch(surfaces(short).infographic, /Transferred to FG stores [\d,]+ packs across/);
    const noFill = get(kind, { change: (S) => { const r = S.filling_packing.data.rows, at = r.findIndex((x) => x.measure === "FILLING"); r.splice(at, 1); S.filling_packing.data.total_rows -= 1; } }); assert.equal(managementView(noFill).production.packedSkus, null); assert.doesNotMatch(surfaces(noFill).infographic, /packing completed [\d,]+ packs across/);
    for (const k of ["screen", "pdf"]) assert.match(surfaces(doc)[k], /the two figures need not match/, k);
  }
});

test("finance position: exact ratio and difference, with zero, negative and missing balances; never described as liquidity or cash", () => {
  assert.deepEqual([financePosition(200, 150).coverage, financePosition(200, 150).text], ["75.0%", "Payables higher by ₹50"]);
  assert.match(financePosition(100, 250).text, /^Receivables higher by ₹150$/); assert.equal(financePosition(300, 300).text, "Receivables and payables are equal");
  near(parseFloat(financePosition(29999, 10000).coverage), 33.3, 0.051);
  for (const [p, r] of [[0, 100], [-5, 100], [100, -5]]) { const x = financePosition(p, r); assert.equal(x.coverage, null); assert.match(x.why, /No percentage/); assert.ok(x.text); }
  for (const [p, r] of [[null, 100], [100, null]]) { const x = financePosition(p, r); assert.equal(x.coverage, null); assert.equal(x.text, ""); assert.match(x.why, /not available/); }
  assert.equal(financePosition(100, 0).coverage, "0.0%");
  for (const kind of KINDS) for (const [k, t] of Object.entries(surfaces(get(kind)))) { assert.match(t, /receivables to payables/i, k); assert.doesNotMatch(t, /liquidity|solvenc|payment capacity|cash available/i, k); }
});

test("one reading on nine outputs: the same figures on the screen, the infographic and the PDF; the PDF checks its own figures and shows no difference", () => {
  const wrong = pdfOf(get("daily", { change: (S) => { S.finished_goods.data.by_godown.rows[0].stock_value += 5000; } }))[0]; assert.match(wrong, /Stock value across the godowns/, "a godown that does not add up is said in the reporting basis");
  for (const kind of KINDS) {
    const doc = get(kind), v = managementView(doc), s = surfaces(doc), noRupee = (x) => x.replace("₹", "");
    const figures = [v.sales.value, String(v.production.active.total), v.materials.stockValue.total, v.fg.value, v.finance.position.coverage, v.sales.territory.value, v.sales.product.label, v.sales.unmapped.share, ...v.fg.godowns.rows.map((r) => r.value), ...v.materials.stockValue.classes.map((c) => c.value)];
    for (const [k, t] of Object.entries(s)) for (const f of figures) assert.ok(noRupee(t).includes(noRupee(f)) || t.includes(noRupee(f)), `${kind} ${k}: ${f}`);
    assert.doesNotMatch(s.pdf, /Differs by/);
    assert.ok(pdfOf(doc).meta.mainPages <= { daily: 3, weekly: 4, monthly: 5 }[kind]);
  }
});

test("stage colours darken in order, so the stages read in black and white; no stage is red or amber", () => {
  const lum = (h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); return 0.299 * r + 0.587 * g + 0.114 * b; }, seq = ["PLANNED", "NOT_INITIATED", "WIP", "FG_BULK", "BOTTLED"].map((k) => lum(M.STAGE_HEX[k]));
  for (let i = 1; i < seq.length; i++) assert.ok(seq[i - 1] - seq[i] >= 20, `step ${i}`);
  for (const h of Object.values(M.STAGE_HEX)) { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); assert.ok(r <= Math.max(g, b), h); }
});

test("layout: long names and large figures stay inside the cards at every width, and the infographic keeps a bounded height; values and units never wrap, and shortage tables use the full width", { timeout: 120000 }, async () => {
  const { server, base: url } = await startServer(), browser = await launch(), app = await openApp(browser, url, { open: true, mockOptions: { final: true } });
  try {
    const long = (S) => { S.sales_territory.data.districts.rows[0].label = "Synthetic Thiruvananthapuram Metropolitan District"; S.finished_goods.data.by_godown.rows[0].name = "Synthetic Head Office Outside the State Godown"; };
    const longRows = rows.map((r, i) => (i % 3 ? r : [r[0], `${r[1]} classical preparation, extra long purified grade`, ...r.slice(2)]));
    const jobs = [...KINDS.map((k) => ["ig", 540, briefingHtml(get(k), { exportedAt: new Date("2026-12-25T14:27:00Z") }), k]), ["ig", 540, briefingHtml(get("monthly", { change: long, supply: { rows: longRows } })), "long"],
      ...[320, 375, 768, 1280].flatMap((w) => [["screen", w, dashboardHtml(get("monthly", { change: long, supply: { rows: longRows } }), { sales: 1, production: 1, materials: 1, fg: 1, finance: 1 }), `screen ${w}`], ["screen", w, dashboardHtml(get("daily", { supply: { access: "denied" } }), {}), `restricted ${w}`]])];
    for (const [mode, w, html, name] of jobs) {
      await app.page.setViewportSize({ width: Math.max(w, 320), height: 900 });
      const r = await app.page.evaluate(async ([mode, w, html]) => {
        const host = document.createElement("div"); host.className = mode === "ig" ? "pr-cardhost" : "pr-lens"; host.style.cssText = `position:absolute;left:0;top:0;width:${w}px;z-index:9;display:block`; host.innerHTML = mode === "ig" ? html : `<div class="pr-lens"><div class="pr-doc ps-screen" style="width:${w}px">${html}</div></div>`; document.body.append(host); await document.fonts.ready;
        const over = []; for (const card of host.querySelectorAll(".mi-card")) { const e = card.getBoundingClientRect(); for (const x of card.querySelectorAll("*")) { if (!x.childNodes.length || getComputedStyle(x).display === "none") continue; const g = document.createRange(); g.selectNodeContents(x); const b = g.getBoundingClientRect(); if (b.width && b.right > e.right + 0.5) over.push(`${card.className}: ${x.textContent.slice(0, 40)}`); } }
        const split = [...host.querySelectorAll(".mi-tbl td.n, .mi-bars b")].filter((x) => getComputedStyle(x).display !== "none" && /^₹/.test(x.textContent) && x.getClientRects().length && (() => { const g = document.createRange(); g.selectNodeContents(x); return new Set([...g.getClientRects()].map((q) => Math.round(q.top / 6))).size > 1; })()).map((x) => x.textContent), narrow = [...host.querySelectorAll(".mi-pr")].filter((x) => x.getBoundingClientRect().width < x.closest(".mi-card").getBoundingClientRect().width - 48).length;
        const out = { over, split, narrow, cards: host.querySelectorAll(".mi-card").length, h: host.firstElementChild.getBoundingClientRect().height }; host.remove(); return out; }, [mode, w, html]);
      assert.deepEqual(r.over, [], name); assert.deepEqual(r.split, [], name); assert.equal(r.narrow, 0, name); assert.equal(r.cards, 5, name);
      if (KINDS.includes(name)) assert.ok(r.h >= 1050 && r.h <= 1360, `${name}: ${r.h} css px`);
    }
  } finally { await app.close(); await browser.close(); server.close(); }
});
