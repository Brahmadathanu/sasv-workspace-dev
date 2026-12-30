/**
 * Item-name view (Name / Name (Alias) / Alias), recent requisition entries and Buying List number
 * alignment, in a real browser against synthetic fixtures (scripts/lib/pec-ui-harness.mjs).
 * No network, no Supabase, no production data.
 * Optional: PEC_SHOTS_DIR=<dir> also writes screenshots.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startHarness } from "./lib/pec-ui-harness.mjs";

const SHOTS = process.env.PEC_SHOTS_DIR || "";
const DESK = { width: 1366, height: 800 };

const ALIASES = { 11: ["ALIAS-11"], 12: ["PART 12 A", "PART 12 B"], 14: ["<img src=x onerror=window.__xss=1>"], 101: ["LINE-101"], 701: ["GLOVE-701"] };

function mock({ aliases, failAlias }) {
  globalThis.__aliasCalls = [];
  const row = (id, name, rate_status, rate_value, total_amount) => ({
    vendor_bucket_type: "VENDOR", vendor_bucket_key: "5", vendor_bucket_name: "Vendor A", vendor_id: 5, vendor_name: "Vendor A",
    stock_item_id: id, stock_item_name: name, uom_id: 1, uom_code: "Kg", material_class_id: 1, material_class_code: "RM",
    total_qty_to_buy: 10, rate_status, rate_value, total_amount, assignment_status: "assigned",
    indent_breakdown: [{ indent_id: 101, indent_number: "IND-26-101", indent_line_sort_no: 1, qty_to_buy: 10, uom_code: "Kg" }],
  });
  const vwl = [
    row(11, "Alpha Root", "with_rate", 125, 1250),
    row(12, "Beta Bark with a long descriptive name that needs to wrap on a phone", "rate_pending", null, null),
    row(13, "Gamma Leaf", "mixed_rate", null, 900),
    row(14, "Delta <b>Seed</b>", "not_applicable", null, null),
  ];
  const line = (n, id, name) => ({ indent_line_id: n, indent_id: 101, indent_line_sort_no: n, stock_item_id: id, stock_item_name: name, uom_id: 1, uom_code: "Kg", material_class_code: "RM", requested_qty: 5, allocated_qty: 0, remaining_qty: 5 });
  const paged = (rows, p) => ({ data: rows.slice(p.p_offset, p.p_offset + p.p_limit).map((r) => ({ row_data: r, total_count: rows.length })), error: null });
  const ok = (data) => ({ data, error: null });
  globalThis.__paRpc = async (name, p) => {
    if (name === "inv_tally_master_alias_lookup") {
      globalThis.__aliasCalls.push(p);
      if (failAlias) return { data: null, error: { message: "fixture alias failure" } };
      return ok(p.p_item_ids.flatMap((id) => (aliases[id] || []).map((alias_text) => ({ stock_item_id: id, alias_text }))));
    }
    if (name === "proc_pec_item_ids_by_alias") {
      (globalThis.__aliasSearches ||= []).push(p);
      return globalThis.__aliasSearchFails ? { data: null, error: { message: "fixture: not available" } } : ok([701, 702]);
    }
    if (name === "proc_vendorwise_buylist_operational_paged") return paged(vwl, p);
    if (name === "proc_vendorwise_buylist_operational_options") return ok([]);
    if (name === "proc_procurement_action_queue_paged") return ok([{ total_count: 1, row_data: { indent_line_id: 1, indent_id: 101, indent_number: "IND-26-101", stock_item_id: 11, stock_item_name: "Alpha Root", remaining_qty: 5, priority_band_final: "P1", priority_score_system: 80, material_class_code: "RM", uom_code: "Kg" } }]);
    if (name === "proc_pec_indent_lines") return ok([line(1, 11, "Alpha Root"), line(2, 12, "Beta Bark"), line(3, 13, "Gamma Leaf")]);
    if (name === "proc_pec_purchase_alloc_summary") return ok([{}]);
    if (name === "proc_pec_purchase_alloc_material_paged") {
      return ok(p.p_offset > 0 ? [] : [{ total_count: 1, material_class_id: 1, material_class_code: "RM", stock_item_id: 11, stock_item_name: "Alpha Root", uom_id: 1, uom_code: "Kg", purchase_fact_count: 1, gross_qty: 5, effective_qty: 5, allocated_qty: 5, matching_allocated_qty: 5, unallocated_qty: 0, accepted_qty: 0, net_unallocated_qty: 0 }]
        .map((r) => ({ ...r, row_data: r })));
    }
    if (name === "proc_pec_purchase_alloc_trail_paged") {
      return ok(p.p_offset > 0 ? [] : [{ total_count: 1, row_data: { purchase_fact_id: 1, voucher_date: "2026-12-01", vendor_key: "vendor:5", vendor_id: 5, supplier_name: "Vendor A", material_class_id: 1, material_class_code: "RM", stock_item_id: 11, stock_item_name: "Alpha Root", uom_id: 1, uom_code: "Kg", gross_qty: 5, effective_qty: 5, receipt_allocated_qty: 5, unallocated_qty: 0, accepted_qty: 0, net_unallocated_qty: 0, indent_id: 101, indent_number: "IND-26-101", indent_line_id: 1, indent_line_sort_no: 1, approved_date: "2026-11-01", requested_qty: 5, allocated_qty: 5, opening_balance: 5, period_new_demand_qty: 0, period_allocated_qty: 5, closing_balance: 0, current_balance: 0, row_kind: "allocation" } }]);
    }
    return undefined;
  };
  // Enough of jsPDF for the requisition export to run to the end (or to fail on demand).
  const doc = new Proxy({}, { get: (t, k) => {
    if (k === "internal") return { pageSize: { getWidth: () => 297, getHeight: () => 210 }, getNumberOfPages: () => 1, getCurrentPageInfo: () => ({ pageNumber: 1 }), scaleFactor: 1 };
    if (k === "lastAutoTable" || k === "previousAutoTable") return { finalY: 60 };
    if (k === "splitTextToSize") return (s) => [String(s)];
    if (k === "getTextWidth" || k === "getFontSize") return () => 8;
    if (k === "text") return (t) => { (globalThis.__pdfText ||= []).push([t].flat().join(" ")); return doc; };
    if (k === "autoTable") return (o) => { globalThis.__pdfTable = o.body; };
    if (k === "save") return (n) => { if (globalThis.__pdfFail) throw new Error("fixture save failure"); (globalThis.__pdfSaved ||= []).push(n); };
    return () => doc;
  } });
  globalThis.jspdf = { jsPDF: function () { return doc; } };
}

let h;
before(async () => { h = await startHarness(); });
after(async () => { await h.close(); });

const open = (vp, { failAlias = false, scenario = {} } = {}) =>
  h.open({ role: "edit", indentDate: true, ...scenario }, vp, { init: { fn: mock, arg: { aliases: ALIASES, failAlias } } });
async function lens(page, vp, tab) {
  if (vp.width <= 520) await page.selectOption("#procTabSelect", tab);
  else await page.click(`.tabs .tab-btn[data-tab="${tab}"]`);
  await page.waitForTimeout(500);
}
const names = (page, sel) => page.$$eval(`${sel} .pec-item-name-text`, (els) => els.map((e) => e.textContent));
async function setView(page, btn, mode) {
  await page.click(btn);
  await page.click(`#pecNameViewDrawer [data-pec-name-mode="${mode}"]`);
  await page.click("#pecNameViewDrawer .pec-filter-done-btn");
}
async function csv(page, menuBtn, item) {
  await page.click(menuBtn);
  const [d] = await Promise.all([page.waitForEvent("download"), page.click(item)]);
  return fs.readFileSync(await d.path(), "utf8");
}
// Room between the open list and the visible dialog body (negative = cut off), and overlap with its field.
const recentFit = (page, id) => page.evaluate((field) => {
  const l = document.getElementById(`${field}Recent`).getBoundingClientRect();
  const b = document.querySelector("#exportIndentModalBackdrop .modal-body").getBoundingClientRect();
  const i = document.getElementById(field).getBoundingClientRect();
  return { height: l.height, top: l.top - Math.max(0, b.top), bottom: Math.min(innerHeight, b.bottom) - l.bottom, overlap: Math.min(l.bottom, i.bottom) - Math.max(l.top, i.top) };
}, id);
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };

test("Buying List: default view, escaping, number alignment, info button, view change, exports", async () => {
  const { ctx, page, errors } = await open(DESK);
  await lens(page, DESK, "vendor-buylist");
  assert.deepEqual(await names(page, "#vwlTbody"), [
    "Alpha Root (ALIAS-11)",
    "Beta Bark with a long descriptive name that needs to wrap on a phone (PART 12 A / PART 12 B)",
    "Gamma Leaf",
    `Delta <b>Seed</b> (${ALIASES[14][0]})`,
  ]);
  assert.equal(await page.evaluate(() => window.__xss), undefined, "alias markup is never executed");

  // C: the visible content of every Rate and Amount cell ends at the same x
  const edges = await page.$$eval("#vwlTbody tr", (trs) => trs.map((tr) => [4, 5].map((i) => {
    const r = document.createRange(); r.selectNodeContents(tr.children[i]);
    const pill = tr.children[i].querySelector(".pill");
    return Math.round((pill || r).getBoundingClientRect().right);
  })));
  for (const col of [0, 1]) for (const e of edges) assert.ok(Math.abs(e[col] - edges[0][col]) <= 1, `column ${col} right edges ${edges.map((x) => x[col])}`);
  await shot(page, "vwl-1366");

  const reads = () => page.evaluate(() => window.__pecAllRpcCalls.length);
  const before = await reads();
  const calls = await page.evaluate(() => window.__aliasCalls.length);
  await page.click("#vwlNameBtn");
  assert.equal(await page.evaluate(() => document.activeElement.dataset.pecNameMode), "name_alias", "focus starts on the current view");
  await shot(page, "vwl-panel-1366");
  await page.click('#pecNameViewDrawer [data-pec-name-mode="name"]');
  assert.equal((await names(page, "#vwlTbody"))[0], "Alpha Root");
  assert.equal(await page.getAttribute("#vwlNameBtn", "aria-label"), "Item names: showing Name");
  await page.keyboard.press("Escape");
  assert.equal(await page.$eval("#pecNameViewDrawer", (d) => d.classList.contains("open")), false);
  assert.equal(await reads(), before, "a view change reloads nothing");
  assert.equal(await page.evaluate(() => window.__aliasCalls.length), calls, "and asks for no alias again");

  // info button: opens its overlay, not the row; also from the keyboard; Escape closes it
  await page.click("#vwlTbody tr:first-child .pec-item-info-btn");
  assert.match(await page.textContent("#pecItemInfo"), /ALIAS-11/);
  assert.equal(await page.$eval("#vwlBreakdownModalBackdrop", (b) => b.classList.contains("show")), false);
  await page.keyboard.press("Escape");
  assert.equal(await page.isVisible("#pecItemInfo"), false);
  await page.focus("#vwlTbody tr:first-child .pec-item-info-btn");
  await page.keyboard.press("Enter");
  assert.equal(await page.isVisible("#pecItemInfo"), true);
  assert.equal(await page.$eval("#vwlBreakdownModalBackdrop", (b) => b.classList.contains("show")), false);
  await page.keyboard.press("Escape");

  await setView(page, "#vwlNameBtn", "alias");
  assert.deepEqual((await names(page, "#vwlTbody")).slice(0, 3), ["ALIAS-11", "PART 12 A / PART 12 B", "Gamma Leaf"]);
  assert.equal(await page.$$eval("#vwlTbody .pec-item-name-fallback", (e) => e.length), 1);
  await shot(page, "vwl-alias-1366");
  const out = await csv(page, "#vwlExportBtn", "#vwlExportCsv");
  assert.match(out, /ALIAS-11/);
  assert.doesNotMatch(out, /Alpha Root/);
  assert.match(out, /Gamma Leaf/);

  // the view is remembered, and is the same in every lens
  await page.reload();
  await page.waitForSelector("#mainPanel:not([hidden])");
  await lens(page, DESK, "action");
  assert.deepEqual(await names(page, "#tab-action tbody"), ["ALIAS-11"]);
  assert.equal(await page.$eval("#aqNameBtn", (b) => b.classList.contains("pec-filter-btn--active")), true);
  await page.click("#aqNameBtn");
  await page.click("#pecNameViewReset");
  assert.deepEqual(await names(page, "#tab-action tbody"), ["Alpha Root (ALIAS-11)"]);
  await page.keyboard.press("Escape");
  await page.click("#tab-action tbody tr");
  await page.waitForTimeout(300);
  assert.match(await page.textContent("#detailModalTitle"), /IND-26-101 — Alpha Root \(ALIAS-11\)/);
  assert.match(await page.textContent("#detailSummary"), /ItemAlpha Root \(ALIAS-11\)/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("Indent dialog: names, alias search, CSV, layered Escape, recent entries", async () => {
  const { ctx, page, errors } = await open(DESK);
  await h.openIndentModal(page, DESK);
  assert.deepEqual(await names(page, "#iLinesTbody"), ["Alpha Root (ALIAS-11)", "Beta Bark (PART 12 A / PART 12 B)", "Gamma Leaf"]);
  await shot(page, "indent-1366");
  await page.fill("#iLineSearch", "part 12 b");
  await page.waitForTimeout(500);
  assert.deepEqual(await names(page, "#iLinesTbody"), ["Beta Bark (PART 12 A / PART 12 B)"]);
  await page.fill("#iLineSearch", "");
  await page.waitForTimeout(500);
  const out = await csv(page, "#btnIExportMenu", "#btnIExportDropdownCsv");
  assert.match(out, /Alpha Root \(ALIAS-11\)/);
  assert.match(out.split("\n")[0], /SN.*Category.*Material Description.*Brand \/ Part No/);

  await setView(page, "#iLineNameBtn", "name");
  await page.click("#iLinesTbody .pec-item-info-btn");
  const z = await page.evaluate(() => [Number(document.getElementById("pecItemInfo").style.zIndex), Number(document.getElementById("indentViewModalBackdrop").style.zIndex)]);
  assert.ok(z[0] > z[1], "overlay is above its dialog");
  await page.keyboard.press("Escape");
  assert.equal(await page.isVisible("#pecItemInfo"), false);
  assert.equal(await page.isVisible("#indentViewModalBackdrop.show"), true, "Escape closed the overlay only");

  // B: recent entries
  const openExport = async () => { await page.click("#btnIExportMenu"); await page.click("#btnIExportDropdownPdf"); await page.waitForSelector("#exportIndentModalBackdrop.show"); await page.waitForTimeout(150); };
  const doExport = async (by, contact) => {
    await openExport();
    await page.fill("#expRequestedBy", by); await page.fill("#expContactDetails", contact);
    await page.click("#btnExpExportPdf"); await page.waitForTimeout(250);
  };
  const recent = () => page.$$eval("#expRequestedByRecent li", (l) => l.map((x) => x.textContent));
  await openExport();
  await page.click("#expRequestedBy");
  assert.deepEqual(await recent(), [], "nothing is offered before the first export");
  await page.click("#btnExpCancel");
  await page.evaluate(() => { window.__pdfFail = true; });
  await doExport("Failed Person", "0");
  assert.equal(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("pec.recent")).length), 0, "a failed export saves nothing");
  await page.evaluate(() => { window.__pdfFail = false; });
  await page.click("#btnExpCancel");
  for (const p of ["P1", "P2", "P3", "P4", "P5", "P6", "P7", "p3", "  "]) await doExport(p, `c ${p}`);
  assert.equal(await page.evaluate(() => window.__pdfSaved.length), 9);
  await openExport();
  assert.equal(await page.inputValue("#expRequestedBy"), "", "fields still open empty");
  await page.click("#expRequestedBy");
  assert.deepEqual(await recent(), ["p3", "P7", "P6", "P5", "P4", "P2", "Clear recent entries"]);
  const fit = await recentFit(page, "expRequestedBy");
  assert.ok(fit.height >= 100 && fit.top >= -1 && fit.bottom >= -1 && fit.overlap <= 1, `recent list is fully visible ${JSON.stringify(fit)}`);
  await shot(page, "recent-1366");
  await page.keyboard.type("7");
  assert.deepEqual(await recent(), ["P7", "Clear recent entries"]);
  await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter");
  assert.equal(await page.inputValue("#expRequestedBy"), "P7");
  await page.fill("#expRequestedBy", "");
  assert.equal((await recent()).length, 7);
  await page.keyboard.press("Escape");
  assert.deepEqual(await recent(), []);
  assert.equal(await page.isVisible("#exportIndentModalBackdrop.show"), true, "Escape closed the list only");
  await page.click("#expRequestedBy");
  await page.click("#expRequestedByRecent .pec-recent-clear");
  assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("pec.recent"))), ["pec.recent.contactDetails.fixture-user"], "cleared for that field only, stored per user");
  await page.keyboard.press("Escape");
  assert.equal(await page.isVisible("#exportIndentModalBackdrop.show"), false);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("PR dialog: names, alias search; an added line saves the same values", async () => {
  const { ctx, page, errors } = await open(DESK, { scenario: { ccfDraft: true } });
  await lens(page, DESK, "pr");
  await page.click("#tab-pr tbody tr");
  await page.waitForSelector("#prViewModalBackdrop.show");
  await page.waitForTimeout(500);
  assert.deepEqual(await names(page, "#prLinesTbody"), ["Synthetic Line Item (LINE-101)"]);
  await shot(page, "pr-1366");
  await page.fill("#prLineSearch", "line-101");
  await page.waitForTimeout(500);
  assert.equal((await names(page, "#prLinesTbody")).length, 1);
  await page.fill("#prLineSearch", "");
  await page.evaluate(() => document.getElementById("btnPrAddLine")?.click());
  await page.waitForSelector("#prAddLineModalBackdrop.show");
  await page.fill("#prAddLineItemSearch", "glo");
  await page.waitForSelector("#prAddLineItemResults li");
  assert.match(await page.textContent("#prAddLineItemResults li"), /IND-701 — Synthetic IND Gloves \(GLOVE-701\)/);
  // the picker also asks for alias matches, and quotes text that would otherwise be filter syntax
  assert.deepEqual(await page.evaluate(() => window.__orFilters.at(-1)), 'name.ilike."%glo%",code.ilike."%glo%",stock_item_id.in.(701,702)');
  await page.evaluate(() => { window.__aliasSearchFails = true; });
  await page.fill("#prAddLineItemSearch", 'a "b" (c), d');
  await page.waitForFunction(() => window.__aliasSearches.at(-1).p_q === 'a "b" (c), d');
  await page.waitForTimeout(200);
  assert.deepEqual(await page.evaluate(() => window.__orFilters.at(-1)), 'name.ilike."%a \\"b\\" (c), d%",code.ilike."%a \\"b\\" (c), d%"', "a failed alias search leaves the name and code search");
  assert.equal(await page.$$eval("#prAddLineItemResults li", (l) => l.length), 2);
  await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter");
  assert.equal(await page.inputValue("#prAddLineItemSearch"), "IND-701 — Synthetic IND Gloves (GLOVE-701)");
  assert.equal(await page.$eval("#prAddLineModalBackdrop", (b) => b.dataset.stockItemId), "701");
  await page.fill("#prAddLineQty", "3");
  await page.fill("#prAddLineReason", "Needed for the synthetic fixture");
  await page.click("#btnPrAddLineSave");
  await page.waitForTimeout(400);
  const saved = await page.evaluate(() => window.__addLineCalls);
  assert.equal(saved.length, 1);
  assert.doesNotMatch(JSON.stringify(saved), /GLOVE|Gloves/, "no display text in the save");
  assert.ok(Object.values(saved[0]).includes(701), "saved by item id");
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("Purchase Allocations: material rows, drill title and CSV follow the view", async () => {
  const { ctx, page, errors } = await open(DESK);
  await lens(page, DESK, "purchase-allocations");
  await page.click('#paModeSeg [data-pa-mode="material"]');
  await page.waitForTimeout(400);
  assert.deepEqual(await names(page, "#paMaterialTbody"), ["Alpha Root (ALIAS-11)"]);
  assert.match(await csv(page, "#btnPaExportMenu", "#btnPaExportCsv"), /Alpha Root \(ALIAS-11\)/);
  await page.click("#paMaterialTbody tr");
  assert.equal(await page.textContent("#paDrillTitle"), "Alpha Root (ALIAS-11) · Kg");
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("A failed alias lookup leaves names and lists working", async () => {
  const { ctx, page, errors } = await open(DESK, { failAlias: true });
  await lens(page, DESK, "vendor-buylist");
  assert.equal((await names(page, "#vwlTbody"))[0], "Alpha Root");
  assert.match(await csv(page, "#vwlExportBtn", "#vwlExportCsv"), /Alpha Root/);
  await setView(page, "#vwlNameBtn", "alias");
  assert.equal((await names(page, "#vwlTbody"))[0], "Alpha Root");
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("Narrow screens: no sideways scroll, one-line toolbar, name and alias are one text", async () => {
  for (const width of [320, 360, 390, 768]) {
    const vp = { width, height: width === 360 ? 640 : 844 };
    const { ctx, page, errors } = await open(vp);
    for (const [tab, btn] of [["vendor-buylist", "#vwlNameBtn"], ["action", "#aqNameBtn"], ["excess", "#eNameBtn"], ["purchase-allocations", "#paNameBtn"]]) {
      await lens(page, vp, tab);
      const m = await page.evaluate((sel) => {
        const b = document.querySelector(sel).getBoundingClientRect();
        const f = document.querySelector(sel).parentElement.querySelector(".pec-filter-btn").getBoundingClientRect();
        const s = document.querySelector(sel).parentElement.querySelector(".pec-search-input").getBoundingClientRect();
        return { over: document.documentElement.scrollWidth - innerWidth, dy: Math.abs((b.top + b.height / 2) - (f.top + f.height / 2)), sy: Math.abs((b.top + b.height / 2) - (s.top + s.height / 2)), w: b.width, fw: f.width, search: s.width };
      }, btn);
      assert.ok(m.over <= 0, `${width} ${tab}: page scrolls sideways by ${m.over}`);
      assert.ok(m.dy <= 2 && m.sy <= 3, `${width} ${tab}: toolbar on one line ${JSON.stringify(m)}`);
      assert.equal(m.w, m.fw, `${width} ${tab}: same icon-only size as Filters`);
      assert.ok(m.search >= 100, `${width} ${tab}: search field still usable (${m.search})`);
    }
    if (width <= 390) {
      await lens(page, vp, "vendor-buylist");
      const one = await page.$$eval("#vwlTbody .pec-item-name", (els) => els.map((e) => e.children.length));
      assert.ok(one.every((n) => n === 1));
      await shot(page, `vwl-${width}`);
      await page.click("#vwlNameBtn");
      assert.equal(await page.$eval("#pecNameViewDrawer", (d) => d.classList.contains("is-sheet")), true);
      await shot(page, `panel-${width}`);
      await page.click('#pecNameViewDrawer [data-pec-name-mode="name"]');
      await page.click("#pecNameViewDrawer .pec-filter-done-btn");
      await shot(page, `vwl-name-${width}`);
    }
    if (width === 360) {
      await page.evaluate(() => { for (const f of ["requestedBy", "contactDetails"]) localStorage.setItem(`pec.recent.${f}.fixture-user`, JSON.stringify(["One", "Two", "Three", "Four", "Five", "Six"])); });
      await h.openIndentModal(page, vp);
      await page.evaluate(() => document.getElementById("btnIExportDropdownPdf").click());
      await page.waitForTimeout(200);
      await page.click("#expContactDetails");
      const fit = await recentFit(page, "expContactDetails");
      await shot(page, "recent-360");
      assert.ok(fit.top >= -1 && fit.bottom >= -1, `recent list is not cut off ${JSON.stringify(fit)}`);
      assert.ok(fit.overlap <= 1, "and does not cover its field");
    }
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});

test("Every export carries the name view chosen on screen; the horizon reads as months", async () => {
  await Promise.all([["name", "Alpha Root", "Synthetic Line Item"], ["name_alias", "Alpha Root (ALIAS-11)", "Synthetic Line Item (LINE-101)"], ["alias", "ALIAS-11", "LINE-101"]].map(async ([mode, item, prItem]) => {
    const { ctx, page, errors } = await open(DESK, { scenario: { ccfDraft: true } });
    await page.evaluate((m) => localStorage.setItem("pec.itemNameMode", m), mode);
    await page.reload();
    await page.waitForSelector("#mainPanel:not([hidden])");
    // whole cells, so that "Alpha Root" does not pass for "Alpha Root (ALIAS-11)"
    const has = (what, text, want) => assert.ok(text.split(/[\t\n\r,<>]/).map((c) => c.replace(/^"|"$/g, "")).includes(want), `${mode} ${what}: ${want}\n${text.slice(0, 600)}`);
    const pdfItems = () => page.evaluate(() => window.__pdfTable.map((row) => row.map((c) => (typeof c === "object" ? c.content : c))).flat());
    const click = (id) => page.evaluate((x) => document.getElementById(x).click(), id);

    await lens(page, DESK, "vendor-buylist");
    has("Buying List CSV", await csv(page, "#vwlExportBtn", "#vwlExportCsv"), item);
    has("Buying List TSV", await csv(page, "#vwlExportBtn", "#vwlExportTsv"), item);
    await click("vwlExportPdf");
    await page.waitForFunction(() => window.__pdfSaved?.length === 1);
    assert.ok((await pdfItems()).includes(item), `${mode} Buying List PDF`);

    await lens(page, DESK, "pr");
    assert.equal(await page.textContent("#prTbody tr td:nth-child(4)"), "Nov 2026 - Dec 2026");
    await page.click("#tab-pr tbody tr");
    await page.waitForSelector("#prLinesTbody tr .pec-item-name");
    assert.match(await page.textContent("#prDetailMeta"), /Horizon: Nov 2026 - Dec 2026/);
    has("PR CSV", await csv(page, "#btnPrExportMenu", "#btnPrExportCsv"), prItem);
    await click("btnPrExportPdf");
    await page.waitForFunction(() => window.__pdfSaved?.length === 2);
    assert.ok((await pdfItems()).includes(prItem), `${mode} PR PDF`);
    assert.match(await page.evaluate(() => window.__pdfText.join("\n")), /Horizon: Nov 2026 - Dec 2026/);
    await page.keyboard.press("Escape");

    await lens(page, DESK, "purchase-allocations");
    await page.click('#paModeSeg [data-pa-mode="indent"]');
    await page.waitForTimeout(300);
    has("Allocations by indent CSV", await csv(page, "#btnPaExportMenu", "#btnPaExportCsv"), item);
    await page.click('#paModeSeg [data-pa-mode="material"]');
    await page.waitForTimeout(300);
    has("Allocations by material CSV", await csv(page, "#btnPaExportMenu", "#btnPaExportCsv"), item);
    await click("btnPaPrint");
    await page.waitForSelector("iframe[srcdoc]", { state: "attached" });
    has("Allocations statement", await page.getAttribute("iframe[srcdoc]", "srcdoc"), item);

    await h.openIndentModal(page, DESK);
    has("Indent CSV", await csv(page, "#btnIExportMenu", "#btnIExportDropdownCsv"), item);
    has("Indent TSV", await csv(page, "#btnIExportMenu", "#btnIExportDropdownTsv"), item);
    await click("btnIExportDropdownPdf");
    await page.waitForSelector("#exportIndentModalBackdrop.show");
    await page.click("#btnExpExportPdf");
    await page.waitForFunction(() => window.__pdfSaved?.length === 3);
    assert.ok((await pdfItems()).includes(item), `${mode} Indent PDF`);
    assert.deepEqual(errors, []);
    await ctx.close();
  }));
});

test("Table data is never grey, and phone cards keep one compact size", async () => {
  await Promise.all([DESK, { width: 390, height: 844 }].map(async (vp) => {
    const { ctx, page } = await open(vp, { scenario: { ccfDraft: true } });
    const phone = vp.width < 640;
    assert.equal(await page.$eval("body", (b) => getComputedStyle(b).webkitTextSizeAdjust || getComputedStyle(b).textSizeAdjust), "100%", "no automatic enlarging");
    const check = async (tbody) => {
      const cells = await page.$$eval(`${tbody} td:not([colspan])`, (tds) => {
        const muted = document.createElement("i"); muted.style.color = "var(--sasv-text-muted)"; document.body.append(muted);
        const grey = getComputedStyle(muted).color; muted.remove();
        return tds.flatMap((td) => [td, ...td.querySelectorAll("*")]).filter((e) => e.getClientRects().length && !e.closest("button, svg") && [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim())).map((e) => {
          let opacity = 1; for (let p = e; p && p.tagName !== "TR"; p = p.parentElement) opacity *= Number(getComputedStyle(p).opacity);
          return { text: e.textContent.trim().slice(0, 30), grey: getComputedStyle(e).color === grey || opacity < 1, size: parseFloat(getComputedStyle(e).fontSize), title: !!e.closest('[data-role="title"]') };
        });
      });
      assert.ok(cells.length, `${tbody} has rows`);
      assert.deepEqual(cells.filter((c) => c.grey), [], `${tbody} at ${vp.width}`);
      if (phone) assert.deepEqual(cells.filter((c) => c.size > (c.title ? 13 : 12)), [], `${tbody} sizes at ${vp.width}`);
    };
    await lens(page, vp, "pr"); await check("#prTbody"); await shot(page, `grey-pr-${vp.width}`);
    await lens(page, vp, "indents"); await check("#iTbody"); await shot(page, `grey-indents-${vp.width}`);
    await lens(page, vp, "action"); await check("#aqTbody"); await shot(page, `grey-action-${vp.width}`);
    await lens(page, vp, "vendor-buylist"); await check("#vwlTbody"); await shot(page, `grey-vwl-${vp.width}`);
    await lens(page, vp, "purchase-allocations"); await page.click('#paModeSeg [data-pa-mode="material"]'); await page.waitForTimeout(300);
    await check("#paMaterialTbody"); await shot(page, `grey-pa-${vp.width}`);
    await lens(page, vp, "pr"); await page.click("#tab-pr tbody tr"); await page.waitForSelector("#prLinesTbody tr .pec-item-name");
    await check("#prLinesTbody"); await shot(page, `grey-prlines-${vp.width}`); await page.keyboard.press("Escape");
    await h.openIndentModal(page, vp); await check("#iLinesTbody"); await shot(page, `grey-ilines-${vp.width}`);
    await ctx.close();
  }));
});
