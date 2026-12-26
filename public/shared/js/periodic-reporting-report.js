// Periodic Management Reporting — the A4 management report (PDF).
// A concise, designed management report built entirely as vector graphics and text: headline tiles, charts, short narratives and selected schedules.
// It is not an extract: exhaustive evidence stays in the on-screen report. The only arithmetic here is adding or counting rows already in the document,
// used for an internal reconciliation that is reported as a short note (and any difference), never as pages of assertions.
import { PdfDoc, textWidth, fitText } from "./periodic-reporting-pdf.js?v=20261225-pr33";
import * as M from "./periodic-reporting-model.js?v=20261225-pr33";
import * as E from "./periodic-reporting-evidence.js?v=20261225-pr33";
import { footerText } from "./periodic-reporting-footer.js?v=20261225-pr33";
import { KINDS, fmtDate, fmtDateShort, fmtInstant, fmtInt, fmtQty, fmtPkg, fmtPct, fmtInrFull, periodLabel } from "./periodic-reporting-contract.js?v=20261225-pr33";
import { matrixModel, pdfWidths, numericCol } from "./periodic-reporting-matrix.js?v=20261225-pr33";
import { briefingCards, briefingDate, longDate, ORG_NAME, narrative, inrWords, pipelineTable, materialsMatrix, priorityMaterialLine, criticalLine } from "./periodic-reporting-brief.js?v=20261225-pr33";

const PW = 595.28, PH = 841.89, ML = 36, W = PW - 2 * ML, TOP = 62, BOT = PH - 48;
const INK = "#1b2428", MUTE = "#5d6b70", RULE = "#b9c4c7", HAIR = "#dde4e6", HEAD = "#eceff0", ZEBRA = "#f6f8f8", ACC = "#0f5f54";
const LETTER = (i) => String.fromCharCode(65 + i);
const uom = (u) => ({ Kg: "kg", L: "litres", Nos: "nos" }[u] || u || "");
// Money is compared in whole paise (integers), never with a tolerance: one paisa of difference is a difference.
const paise = (v) => Math.round(Number(v) * 100);
const rs = (v) => (v === null || v === undefined || Number.isNaN(Number(v)) ? "n/a" : fmtInrFull(v));

function wrap(str, w, size, bold = false) {
  const words = String(str ?? "").split(/\s+/).filter(Boolean);
  if (!words.length) return [""];
  const lines = []; let cur = "";
  for (const wd of words) {
    const t = cur ? `${cur} ${wd}` : wd;
    if (textWidth(t, size, bold) <= w || !cur) cur = t; else { lines.push(cur); cur = wd; }
  }
  lines.push(cur);
  return lines.map((l) => (textWidth(l, size, bold) > w ? fitText(l, size, w, bold) : l));
}

class Flow {
  constructor(meta) { this.pdf = new PdfDoc(meta); this.pages = []; this.y = TOP; this.outline = []; this.newPage(); }
  newPage() { const pg = this.pdf.addPage(PW, PH); this.pages.push(pg); this.pg = pg; this.y = TOP; return pg; }
  pageNo() { return this.pages.length; }
  // A sub-heading is only drawn when the content under it is placed, so it can never be left alone at the foot of a page.
  need(h) {
    if (this.y + h > BOT) { this.newPage(); if (this.pend) { this.pend.y = this.y; this.y += 15; } }
    if (this.pend) { this.pg.text(ML, this.pend.y + 9, this.pend.title, { size: 8.6, bold: true, color: INK }); this.pend = null; }
  }
  gap(h) { this.y += h; }
  h1(num, title, { page = false, min = 120 } = {}) {
    if (page && this.y > TOP + 1) this.newPage(); else this.need(min);
    this.outline.push({ num, title, page: this.pageNo(), level: 1 });
    this.pg.text(ML, this.y + 12, num ? `${num}  ${title}` : title, { size: 12.5, bold: true, color: ACC });
    this.pg.line(ML, this.y + 18, ML + W, this.y + 18, { color: ACC, lw: 0.9 });
    this.y += 28;
  }
  h2(title, { keep = 40 } = {}) { this.need(keep); this.pend = { title, y: this.y }; this.y += 15; }
  p(text, { size = 7.8, color = MUTE, gapAfter = 6, bold = false } = {}) {
    const lines = wrap(text, W, size, bold), lh = size + 2.4;
    this.need(Math.min(lines.length, 3) * lh + 2);
    for (const ln of lines) { this.need(lh); this.pg.text(ML, this.y + size, ln, { size, color, bold }); this.y += lh; }
    this.y += gapAfter;
  }
  // A table in the Executive Intelligence design: soft header row, hairline rows, figures right-aligned; the header repeats on every page.
  table({ cols, rows, size = 7.3, zebra = true, maxLines = 6, widths = null, keep = null, total = null }) {
    const pad = 3.6, lh = size + 2.6;
    const sample = rows.slice(0, 300);
    const longest = (t) => Math.max(0, ...String(t ?? "").split(/\s+/).map((x) => textWidth(x, size + 0.2, true)));
    const raw = widths || cols.map((c, i) => Math.min(170, Math.max(longest(c.h) + 2 * pad, ...sample.map((r) => Math.min(170, textWidth(String(r[i] ?? ""), size) + 2 * pad)))));
    const sum = raw.reduce((a, b) => a + b, 0), w = raw.map((x) => (x * W) / sum);
    const xs = w.reduce((a, x) => (a.push(a[a.length - 1] + x), a), [ML]);
    const cap = (lines) => (lines.length > maxLines ? [...lines.slice(0, maxLines - 1), fitText(lines.slice(maxLines - 1).join(" "), size, 9999)] : lines);
    const headLines = cols.map((c, i) => wrap(c.h, w[i] - 2 * pad, size + 0.2, true).slice(0, 3));
    const headH = Math.max(...headLines.map((l) => l.length)) * lh + 2 * pad - 1;
    const body = rows.map((r) => { const cells = r.map((c, i) => cap(wrap(c, w[i] - 2 * pad, size, !!r.b))); return { r, cells, h: Math.max(...cells.map((l) => l.length), 1) * lh + 2 * pad - 1 }; });
    if (total) body.push((() => { const r = Object.assign([...total], { b: true }); const cells = r.map((c, i) => cap(wrap(c, w[i] - 2 * pad, size, true))); return { r, cells, h: Math.max(...cells.map((l) => l.length), 1) * lh + 2 * pad - 1, total: true }; })());
    const head = () => {
      this.pg.rect(ML, this.y, W, headH, { fill: HEAD });
      cols.forEach((c, i) => headLines[i].forEach((ln, k) => this.pg.text(c.n ? xs[i + 1] - pad : xs[i] + pad, this.y + pad + size * 0.8 + k * lh, ln, { size: size + 0.2, bold: true, color: "#3d4f52", align: c.n ? "right" : "left" })));
      this.pg.line(ML, this.y + headH, ML + W, this.y + headH, { color: RULE, lw: 0.6 });
      this.y += headH;
    };
    const first = body.slice(0, keep ?? (body.length <= 10 ? body.length : 3)).reduce((a, b) => a + b.h, 0);
    this.need(headH + first + 2); head();
    body.forEach((row, k) => {
      if (this.y + row.h > BOT) { this.newPage(); head(); }
      if (row.total) this.pg.rect(ML, this.y, W, row.h, { fill: HEAD }); else if (zebra && k % 2) this.pg.rect(ML, this.y, W, row.h, { fill: ZEBRA });
      row.cells.forEach((lines, i) => lines.forEach((ln, j) => this.pg.text(cols[i]?.n ? xs[i + 1] - pad : xs[i] + pad, this.y + pad + size * 0.75 + j * lh, ln, { size, bold: !!row.r.b, color: INK, align: cols[i]?.n ? "right" : "left" })));
      this.y += row.h;
      this.pg.line(ML, this.y, ML + W, this.y, { color: HAIR, lw: 0.4 });
    });
    this.y += 8;
  }
}


// ---- compact vector graphics -------------------------------------------------------------------------------------------------------------
const PAL = ["#0f5f54", "#3f8f83", "#8cc3b9", "#c9a227", "#c0583f", "#7a8a8f", "#2f6f9f", "#a7b6ba"];
Flow.prototype.bullet = function (text, { size = 8.4, color = INK } = {}) {
  const lines = wrap(text, W - 12, size), lh = size + 3;
  this.need(Math.min(lines.length, 2) * lh + 2);
  this.pg.rect(ML + 2, this.y + size * 0.42, 2.4, 2.4, { fill: ACC });
  for (const ln of lines) { this.need(lh); this.pg.text(ML + 11, this.y + size, ln, { size, color }); this.y += lh; }
  this.y += 1.5;
};
// A row of KPI tiles: soft tinted tile, small caption, one figure and an optional line beneath it.
Flow.prototype.tiles = function (items, { perRow = 3, h = 46 } = {}) {
  const list = items.filter(Boolean); if (!list.length) return;
  for (let i = 0; i < list.length; i += perRow) {
    const row = list.slice(i, i + perRow), gap = 7, w = (W - gap * (perRow - 1)) / perRow;
    this.need(h + 6);
    row.forEach((t, j) => {
      const x = ML + j * (w + gap);
      this.pg.rect(x, this.y, w, h, { fill: t.warn ? "#fbf3e4" : "#eef5f3" });
      this.pg.rect(x, this.y, 2.2, h, { fill: t.warn ? "#c9a227" : ACC });
      this.pg.text(x + 9, this.y + 12, t.label, { size: 7.2, color: MUTE, maxW: w - 14 });
      this.pg.text(x + 9, this.y + 30, t.value, { size: 14, bold: true, color: INK, maxW: w - 14 });
      if (t.sub) this.pg.text(x + 9, this.y + 41, t.sub, { size: 6.9, color: MUTE, maxW: w - 14 });
    });
    this.y += h + 7;
  }
};
// Horizontal bars: label, bar proportional to the value, figure at the right. Values are the document's; the bar is only their visual length.
Flow.prototype.bars = function (rows, { labelW = 150, color = ACC, h = 15, max: fixedMax = null } = {}) {
  const list = rows.filter((r) => r.value !== null && r.value !== undefined && !Number.isNaN(Number(r.value)));
  if (!list.length) return;
  const max = fixedMax ?? Math.max(...list.map((r) => Math.abs(r.value)), 1e-9), tw = fixedMax ? 60 : 112, bw = W - labelW - tw - 8;
  this.need(list.length * h + 4);
  list.forEach((r) => {
    this.pg.text(ML, this.y + 10, r.label, { size: 7.9, color: INK, maxW: labelW - 8 });
    this.pg.rect(ML + labelW, this.y + 3, bw, 8, { fill: ZEBRA });
    const w = Math.min(bw, Math.max(r.value > 0 ? 1.2 : 0, (Math.abs(r.value) / max) * bw));
    if (w > 0) this.pg.rect(ML + labelW, this.y + 3, w, 8, { fill: r.color || color });
    this.pg.text(ML + W, this.y + 10, r.text, { size: 7.9, color: INK, align: "right" });
    this.y += h;
  });
  this.y += 5;
};
// One stacked bar with a legend of its segments.
Flow.prototype.stack = function (segs) {
  const list = segs.filter((s) => s.n > 0), tot = list.reduce((a, s) => a + s.n, 0);
  if (!tot) return;
  this.need(40);
  let x = ML;
  list.forEach((s, i) => { const w = (s.n / tot) * W; this.pg.rect(x, this.y, Math.max(w - (i < list.length - 1 ? 1 : 0), 0.8), 13, { fill: s.color || PAL[i % PAL.length] }); x += w; });
  this.y += 20;
  let lx = ML;
  for (const [i, s] of list.entries()) {
    const t = `${s.label}  ${fmtInt(s.n)}`, tw = textWidth(t, 7.2) + 20;
    if (lx + tw > ML + W) { lx = ML; this.y += 11; this.need(12); }
    this.pg.rect(lx, this.y + 1, 6, 6, { fill: s.color || PAL[i % PAL.length] });
    this.pg.text(lx + 10, this.y + 7, t, { size: 7.2, color: INK });
    lx += tw + 6;
  }
  this.y += 16;
};
Flow.prototype.note = function (text) { this.p(text, { size: 7.4, color: MUTE, gapAfter: 5 }); };

// The territory chart is drawn on one common 0-100% scale: each bar is that territory's share of the period's sales value, so bars are comparable at a glance
// and are never stretched to fill the width. (The amounts are in the schedule beneath.)
export const SHARE_SCALE = Object.freeze({ min: 0, max: 100 });
export const territoryShareBars = (rows, n) => M.topByCurrent(rows, n).filter((x) => x.share !== null && x.share !== undefined).map((x) => ({ label: x.label, value: x.share, color: M.isUnmapped(x) ? "#a7b6ba" : ACC, text: fmtPct(x.share) }));
// One informative line per area, from the same figures the sections carry (not generic markers).
function glance(doc) {
  const out = [], noun = { daily: "day", weekly: "week", monthly: "month" }[doc.kind], ch = (a, b) => M.fmtChange(M.pctChange(a, b));
  const t = M.dataOf(doc, "sales") ? M.salesTriple(doc, "sales") : null;
  if (t?.current?.amount != null) {
    const bits = [];
    const p = ch(t.current.amount, t.previous?.amount), y = ch(t.current.amount, t.prior?.amount);
    if (p) bits.push(`${p} on the previous ${noun}`); if (y) bits.push(`${y} on the same ${noun} last year`);
    const ck = doc.kind === "monthly" ? "sales_fytd" : "sales_mtd", t2 = M.dataOf(doc, ck) ? M.salesTriple(doc, ck) : null, c2 = t2 ? ch(t2.current?.amount, t2.prior?.amount) : "";
    if (c2) bits.push(`${doc.kind === "monthly" ? "year to date" : "month to date"} ${c2} on last year`);
    out.push(["Sales", `${inrWords(t.current.amount)}${bits.length ? `; ${bits.join("; ")}` : ""}.`]);
  }
  const pw = M.productionView(doc), mx = pw.matrix && pw.known ? pw.matrix : null;
  if (mx) { const ev = E.independentEvidence(doc); const rp = E.rmPriority(doc), ex = rp?.established && rp.exceptionBatches ? ` ${fmtInt(rp.exceptionBatches)} not-initiated batches have a stock-record exception on a raw material (${rp.exceptions.slice(0, 3).map((x) => x.name).join(", ")}${rp.exceptions.length > 3 ? " and others" : ""}); these are record issues to correct, not measured shortages.` : ""; out.push(["Production", `${fmtInt(mx.total)} active batches. ${ev.status === "OK" ? E.evidenceHeadline(ev) : E.evidenceUnavailable(ev)}${ex}`]); }
  const fgv = M.dataOf(doc, "finished_goods") ? M.inventoryVm(doc, "finished_goods") : null, cov = fgv ? M.fgCoverage(doc) : null;
  if (fgv) { const bits = []; if (cov?.zero != null) bits.push(`${fmtInt(cov.zero)} SKUs with zero stock`); if (cov?.below1 != null) bits.push(`${fmtInt(cov.below1)} with cover under 1 month`); out.push(["Finished goods", `stock value ${inrWords(fgv.scope?.stock_value?.overall)}${bits.length ? `; ${bits.join(", ")}` : ""}.`]); }
  const mat = M.dataOf(doc, "materials") ? M.inventoryVm(doc, "materials") : null;
  if (mat) { const ev = E.independentEvidence(doc), dd = ev.status === "OK" ? ev.rm.find((x) => x.code === "DIRECT_GROSS_BOOK_DEFICIT")?.n || 0 : null; out.push(["Materials", `stock value ${inrWords(mat.scope?.known_value)}${dd !== null ? `; ${E.deficitPhrase(ev)}; ${E.contendPhrase(ev)}; ${fmtInt(ev.missingEither)} with a material requirement exception` : ""}.`]); }
  const fin = M.dataOf(doc, "finance") ? M.financeVm(doc) : null;
  if (fin?.groups?.length) {
    const bits = fin.groups.slice(0, 2).map((g) => `${/receiv|debtor/i.test(g.label) ? "receivables" : /payab|creditor/i.test(g.label) ? "payables" : g.label} ${inrWords(g.total)}`);
    const ag = doc.kind !== "daily" ? M.finAged90(fin).filter((a) => a.over !== null && a.share !== null).map((a) => `${fmtPct(a.share)} of ${/receiv|debtor/i.test(a.label) ? "receivables" : "payables"}`) : [];
    out.push(["Finance", `${bits.join(", ")}${fin.asOf ? ` as at ${fmtDate(fin.asOf)}` : ""}${ag.length ? `; over 90 days: ${ag.join(", ")}` : ""}.`]);
  }
  return out;
}
// ---- the reconciliation, kept as an internal control: every figure is re-computed from the document's own rows -------------------------------------
function reconcile(doc, annexures) {
  const checks = [], ref = () => "supporting rows", noun = { daily: "day", weekly: "week", monthly: "month" }[doc.kind];
  const t = M.salesTriple(doc, "sales"), ps = M.prodSummary(doc, "production_summary"), pv = M.pipelineVm(doc), cv = M.constraintsVm(doc), pw = M.productionView(doc), sh = M.deficitInsight(doc), be = M.blockerEvidence(doc), mc = M.materialsByCategory(doc), ev = E.independentEvidence(doc);
  const fg = M.dataOf(doc, "finished_goods") ? M.inventoryVm(doc, "finished_goods") : null, s = fg?.scope || {}, cov = fg ? M.fgCoverage(doc) : null;
  if (t) {
    const cur = t.current?.amount;
    for (const [key, label, id] of [["sales_territory", "territories", "annex-territory"], ["sales_products", "products", "annex-products"], ["sales_skus", "SKUs", "annex-skus"]]) {
      const r = M.rankRows(doc, key);
      if (cur == null || !r.rows.length || !r.complete) continue;
      const totalPaise = r.rows.reduce((a, x) => a + paise(x.current || 0), 0), total = totalPaise / 100;
      checks.push({ area: "Sales", figure: `Sales this ${noun}`, reported: rs(cur), basis: `Sum of all ${label} (${ref(id)})`, value: rs(total), diff: totalPaise - paise(cur), money: true });
      // additive SKU unit counts against the server's authoritative total of the same scope, where every row has an observation
      for (const [per, perLabel] of [["cur", `this ${noun}`], ["pre", `previous ${noun}`], ["ya", `same ${noun} last year`]]) for (const [fld, fldLabel] of [["billed", "SKU units billed"], ["actual", "Actual SKU units"]]) {
        const c = M.packageSum(r, per, fld);
        if (c.state === "ok") checks.push({ area: "Sales", figure: `${fldLabel}, ${perLabel}`, reported: fmtPkg(c.total), basis: `Sum of all ${label} (${ref(id)})`, value: fmtPkg(c.sum), diff: c.diff / 1000 });
        else if (c.state === "gap") checks.push({ area: "Sales", figure: `${fldLabel}, ${perLabel}`, reported: fmtPkg(c.total), basis: `Sum of all ${label} (${ref(id)})`, value: "—", skip: "Not compared: a row has no observation" });
      }
    }
  }
  // proofs for production
  if (ps && ps.filling?.packs != null) { const r = M.skuOps(doc, "filling_packing"); if (r.rows.length && r.complete) checks.push({ area: "Production", figure: "Units packed", reported: fmtInt(ps.filling.packs), basis: `Sum of FILLING lines (${ref("annex-filling")})`, value: fmtInt(r.rows.filter((x) => x.measure === "FILLING").reduce((a, x) => a + (x.packs || 0), 0)), diff: r.rows.filter((x) => x.measure === "FILLING").reduce((a, x) => a + (x.packs || 0), 0) - ps.filling.packs }); }
  if (ps && ps.transfer?.packs != null) { const r = M.skuOps(doc, "filling_packing"); if (r.rows.length && r.complete) { const v = r.rows.filter((x) => x.measure === "FG_TRANSFER").reduce((a, x) => a + (x.packs || 0), 0); checks.push({ area: "Production", figure: "Units transferred to finished goods", reported: fmtInt(ps.transfer.packs), basis: `Sum of FG transfer lines (${ref("annex-filling")})`, value: fmtInt(v), diff: v - ps.transfer.packs }); } }
  if (pv.rows?.length && pv.complete) {
    const wip = pv.counts.find((c) => c.state === "WIP")?.n || 0;
    checks.push({ area: "Production", figure: "Batches currently in process", reported: fmtInt(wip), basis: `Rows in state In process (${ref("annex-pipeline")})`, value: fmtInt(pv.rows.filter((x) => x.state === "WIP").length), diff: pv.rows.filter((x) => x.state === "WIP").length - wip });
    const mx = pw.matrix;
    if (mx) {
      const br = M.batchResolver(pv), seen = new Map();
      for (const x of pv.raw) { const k = br.key(x.product_id, x.product_name, x.batch_number); if (!seen.has(k)) seen.set(k, x); }
      const act = [...seen.values()].filter((x) => x.primary_state !== "TRANSFERRED_ONLY"), tot = act.length;
      checks.push({ area: "Production", figure: "Distinct active batches in the pipeline", reported: fmtInt(mx.total), basis: `Distinct product and batch number pairs outside the transferred-only history (${ref("annex-pipeline")})`, value: fmtInt(tot), diff: tot - mx.total });
      checks.push({ area: "Production", figure: "Historical transferred-only positions", reported: fmtInt(mx.historyTotal), basis: `Distinct transferred-only product and batch pairs (${ref("annex-pipeline")})`, value: fmtInt(seen.size - tot), diff: seen.size - tot - mx.historyTotal });
      if (mx.rmAssessed) { const n = act.filter((x) => M.gateOf(x).rm).length; checks.push({ area: "Production", figure: "Active batches with a raw-material queue flag", reported: fmtInt(mx.rm), basis: `Distinct active batches whose raw-material queue flag is set (${ref("annex-pipeline")})`, value: fmtInt(n), diff: n - mx.rm }); }
      if (mx.pmAssessed) { const n = act.filter((x) => M.gateOf(x).pm).length; checks.push({ area: "Production", figure: "Active batches with a packing-material queue flag", reported: fmtInt(mx.pm), basis: `Distinct active batches whose packing-material queue flag is set (${ref("annex-pipeline")})`, value: fmtInt(n), diff: n - mx.pm }); }
      if (mx.rmAssessed && mx.pmAssessed) { const n = act.filter((x) => M.gateOf(x).rm || M.gateOf(x).pm).length; checks.push({ area: "Production", figure: "Active batches with an RM or PM queue flag (unique)", reported: fmtInt(mx.either), basis: `Distinct batches flagged by either gate; a batch flagged by both is counted once (${ref("annex-pipeline")})`, value: fmtInt(n), diff: n - mx.either }); }
    }
  }
  if (fg && cov) {
      if (s.skus != null && cov.sum !== null) checks.push({ area: "Finished goods", figure: "SKUs in the seven cover statuses", reported: fmtInt(s.skus), basis: "Sum of the seven mutually exclusive statuses", value: fmtInt(cov.sum), diff: cov.sum - s.skus });
      if (s.stock_value?.overall != null && cov.valueSum !== null) checks.push(moneyCheck({ area: "Finished goods", figure: "Stock value across the seven statuses", reported: s.stock_value.overall, basis: "Sum of the stock value of each status", display: cov.valueSum, exact: cov.valueExact, lines: cov.rows.length }));
  }
  if (be) {
      const an = annexures.find((a) => a.id === "annex-blockers");
      if (an && be.traceComplete) for (const k of ["RM", "PM"]) {
        const c = be.cats[k]; if (!c || c.lines === null) continue;
        const rr = be.rows.filter((r) => (r.kind === "PM" ? "PM" : "RM") === k), keys = new Set(rr.map((r) => `${r.product_id}|${r.batch_number}`));
        checks.push({ area: "Materials", figure: `${k} queue flag lines`, reported: fmtInt(c.lines), basis: `Trace rows of kind ${k} (${ref("annex-blockers")})`, value: fmtInt(rr.length), diff: rr.length - c.lines });
        if (c.explained !== null) checks.push({ area: "Materials", figure: `${k} queue batches with a named material`, reported: fmtInt(c.explained), basis: `Distinct product and batch pairs among ${k} trace rows (${ref("annex-blockers")})`, value: fmtInt(keys.size), diff: keys.size - c.explained });
        for (const x of c.items.slice(0, 3)) { if (x.id === null || x.batches === null) continue; const n = new Set(rr.filter((r) => r.material_id === x.id).map((r) => `${r.product_id}|${r.batch_number}`)).size; checks.push({ area: "Materials", figure: `${k} queue batches flagged on ${x.name}`, reported: fmtInt(x.batches), basis: `Distinct batches in trace rows for this material (${ref("annex-blockers")})`, value: fmtInt(n), diff: n - x.batches }); }
      }
  }
  if (mc) {
      if (mc.valueSum !== null && mc.value !== null) checks.push(moneyCheck({ area: "Materials", figure: "Stock value across categories", reported: mc.value, basis: "Sum of the stock value of RM, PM, IND and unclassified", display: mc.valueSum, exact: mc.valueExact, lines: mc.cols.filter((c) => c.value !== null).length }));
  }
    if (ev.status === "OK") {
      if (pw.matrix) checks.push({ area: "Production", figure: "Active batches in the independent material evidence", reported: fmtInt(ev.active), basis: `Distinct active batches of the pipeline (${ref("annex-pipeline")})`, value: fmtInt(pw.matrix.total), diff: pw.matrix.total - ev.active });
      const stages = ev.stages.reduce((a, x) => a + x.batches, 0);
      checks.push({ area: "Production", figure: "Batches across the evidence stages", reported: fmtInt(ev.active), basis: `Sum of the stage counts (${ref("annex-evidence-status")})`, value: fmtInt(stages), diff: stages - ev.active });
      const am = annexures.find((a) => a.id === "annex-evidence-missing");
      if (am) checks.push({ area: "Production", figure: "Batches with a requirement exception", reported: fmtInt(ev.missingEither), basis: `Rows of the missing-basis list (${ref("annex-evidence-missing")})`, value: fmtInt(am.rows.length), diff: am.rows.length - ev.missingEither });
      const ar = annexures.find((a) => a.id === "annex-evidence-rows");
      if (ar) checks.push({ area: "Production", figure: "Every active batch in the evidence rows", reported: fmtInt(ev.active), basis: `Rows of the every-batch evidence list (${ref("annex-evidence-rows")})`, value: fmtInt(ar.rows.length), diff: ar.rows.length - ev.active });
    }
    if (cv.matrix && cv.complete && sh?.readable) {
      const n = cv.matrix.BOOK_STOCK_DEFICIT.RM + cv.matrix.BOOK_STOCK_DEFICIT.PM, c = cv.rows.filter((r) => r.assessment === "BOOK_STOCK_DEFICIT").length;
      checks.push({ area: "Materials", figure: "Book-stock deficit lines", reported: fmtInt(n), basis: `Rows assessed Book-stock deficit (${ref("annex-constraints")})`, value: fmtInt(c), diff: c - n });
      const an = annexures.find((a) => a.id === "annex-constraints");
      if (an && sh) { const ai = an.cols.findIndex((x) => x.h === "Assessment"); const set = new Set((an.rowKeys || []).filter((k, i) => an.rows[i][ai] === "Book-stock deficit")); checks.push({ area: "Materials", figure: "Distinct batches with a book-stock deficit", reported: fmtInt(sh.batches), basis: `Distinct canonical batch (product id and batch number) among deficit rows (${ref("annex-constraints")})`, value: fmtInt(set.size), diff: set.size - sh.batches }); }
    }
  return checks;
}
// A money check is compared in whole paise. When the unrounded figures agree exactly (to well under half a paisa) and the only difference is the paisa-rounding of
// the displayed lines, that is demonstrated display rounding, stated as such; any difference beyond what rounding the lines can produce is a real difference.
function moneyCheck({ area, figure, reported, basis, display, exact, lines }) {
  const rep = paise(reported), shown = paise(display), diff = shown - rep;
  const out = { area, figure, reported: rs(reported), basis, value: rs(display), diff, money: true };
  if (diff !== 0 && exact !== null && exact !== undefined && Math.abs(exact - Number(reported)) < 0.0005 && Math.abs(diff) <= Math.ceil(lines / 2)) out.rounding = { paise: diff, lines };
  return out;
}
const isAgreed = (c) => !c.skip && (c.money ? c.diff === 0 || !!c.rounding : Math.abs(c.diff) < 1e-6);
const checkResult = (c) => (c.skip ? c.skip : c.rounding ? `Agrees (display rounding of ${fmtInt(c.rounding.lines)} lines to the paisa; ${fmtInrFull(Math.abs(c.rounding.paise) / 100)} ${c.rounding.paise > 0 ? "above" : "below"})` : isAgreed(c) ? "Agrees" : `Differs by ${c.money ? fmtInrFull(Math.abs(c.diff) / 100) : fmtPkg(Math.abs(c.diff))}`);

const TOPN = { daily: 6, weekly: 8, monthly: 10 };

export function buildReportPdf({ doc, annexures = [], onStep, exporter = null }) {
  const kd = KINDS[doc.kind], period = periodLabel(doc.kind, doc.to), n = TOPN[doc.kind] || 8;
  const noun = { daily: "day", weekly: "week", monthly: "month" }[doc.kind], pnoun = `the ${noun}`;
  const f = new Flow({ title: `${kd.title} · ${period}`, subject: `${ORG_NAME} · ${kd.title} · ${period}` });
  const nar = narrative(doc), cards = briefingCards(doc), sd = M.sourceDates(doc);
  onStep?.("Writing the report");

  // ---- page 1: title and executive summary ------------------------------------------------------------------------------------------------
  f.pg.text(ML, f.y + 8, ORG_NAME, { size: 9, color: ACC });
  f.pg.text(ML, f.y + 32, kd.title, { size: 21, bold: true, color: INK });
  f.pg.text(ML, f.y + 49, briefingDate(doc), { size: 10.5, color: MUTE });
  f.pg.line(ML, f.y + 59, ML + W, f.y + 59, { color: ACC, lw: 1.2 });
  f.pg.text(ML, f.y + 72, `Prepared ${fmtInstant(doc.generated_at)}, read from the live sources for this period.`, { size: 7.6, color: MUTE });
  f.y += 82;
  for (const [l, v] of E.reportScopes(doc)) { f.pg.text(ML, f.y, `${l}:`, { size: 7.8, color: MUTE }); f.pg.text(ML + 150, f.y, v, { size: 7.8, color: INK, maxW: W - 150 }); f.y += 11; }
  { const al = E.assessmentLine(doc); if (al) { f.pg.text(ML, f.y, al, { size: 7.8, color: MUTE, maxW: W }); f.y += 11; } }
  f.y += 4;

  const sT = M.dataOf(doc, "sales") ? M.salesTriple(doc, "sales") : null, mxAll = M.productionView(doc), mx = mxAll.matrix && mxAll.known ? mxAll.matrix : null;
  const fgv = M.dataOf(doc, "finished_goods") ? M.inventoryVm(doc, "finished_goods") : null, matv = M.dataOf(doc, "materials") ? M.inventoryVm(doc, "materials") : null;
  const fin = M.dataOf(doc, "finance") ? M.financeVm(doc) : null, grp = (key) => fin?.groups?.find((g) => g.key === key || new RegExp(key, "i").test(g.label || ""));
  const pay = grp("payable"), rec = grp("receivable");
  f.h2("Headline figures", { keep: 120 });
  f.tiles([
    sT?.current?.amount != null && { label: `Sales for ${pnoun}`, value: inrWords(sT.current.amount), sub: "observed, mapped billed amounts" },
    mx && { label: "Active batches in production", value: fmtInt(mx.total), sub: (() => { const ev = E.independentEvidence(doc); return ev.status === "OK" ? (ev.missingEither ? `${fmtInt(ev.missingEither)} with a material requirement exception` : "planning evidence only") : ev.status === "STALE" && ev.readiness ? `material evidence: ${ev.readiness.short.toLowerCase()}` : "material evidence not available"; })(), warn: E.independentEvidence(doc).status === "OK" && E.independentEvidence(doc).missingEither > 0 },
    fgv?.scope?.stock_value?.overall != null && { label: "Finished goods stock value", value: inrWords(fgv.scope.stock_value.overall), sub: fgv.scope.skus != null ? `${fmtInt(fgv.scope.skus)} SKUs` : "" },
    matv?.scope?.known_value != null && { label: "Materials stock value", value: inrWords(matv.scope.known_value), sub: "at known rates" },
    pay && { label: "Payables outstanding", value: inrWords(pay.total), sub: fin.asOf ? `as at ${fmtDate(fin.asOf)}` : "" },
    rec && { label: "Receivables outstanding", value: inrWords(rec.total), sub: fin.asOf ? `as at ${fmtDate(fin.asOf)}` : "" },
  ]);
  const pts = glance(doc);
  if (pts.length) {
    f.h2("Position at a glance", { keep: 80 });
    for (const [t, x] of pts) f.bullet(`${t}: ${x}`);
    f.gap(4);
  }

  // Technical evidence tables: they follow the batch list in Annexure A; without an annexure they stay with their section.
  const evA = E.independentEvidence(doc), excA = E.priorityView(doc, 1)?.exc, annexed = !!(evA.status === "OK" && E.requirementExceptions(evA, doc)?.length);
  const statusTables = (ev) => {
    const st = E.statusRows(ev), stages = [...new Set(st.map((r) => r.stage))], w = Math.floor(300 / Math.max(1, stages.length));
    for (const kind of [...new Set(st.map((r) => r.kind))]) {
      const mine = st.filter((r) => r.kind === kind), names = [...new Set(mine.map((r) => r.status))];
      const sum = (status, stage) => mine.filter((r) => r.status === status && r.stage === stage).reduce((x, r) => x + r.n, 0);
      f.table({ cols: [{ h: `${kind}: planning status` }, ...stages.map((h) => ({ h, n: 1 }))], rows: names.map((n) => [n, ...stages.map((g) => (sum(n, g) ? fmtInt(sum(n, g)) : "—"))]), widths: [490 - w * stages.length, ...stages.map(() => w)], size: 7.6, maxLines: 2 });
    }
  };
  const readingTables = (exc) => {
    f.table({ cols: [{ h: "Packing material reading" }, { h: "Batches", n: 1 }, { h: "Action" }], rows: exc.pm.filter((c) => c.n).map((c) => [c.label, fmtInt(c.n), c.action]), widths: [210, 50, 230], size: 7.6, maxLines: 3 });
    f.table({ cols: [{ h: "Raw material reading" }, { h: "Batches", n: 1 }, { h: "Action" }], rows: exc.rm.map((c) => [c.label, fmtInt(c.n), c.action]), widths: [210, 50, 230], size: 7.6, maxLines: 3 });
  };

  // ---- 1. sales ---------------------------------------------------------------------------------------------------------------------
  f.h1("1", "Sales Performance");
  if (!sT) f.p("Sales figures are not available for this report.");
  else {
    const sNotice = M.salesNotice(doc, { fmt: fmtDate });
    if (sNotice) f.p(sNotice, { size: 8.4, color: INK, bold: true, gapAfter: 6 });
    if (nar.sales) f.p(nar.sales, { size: 8.4, color: INK, gapAfter: 6 });
    const span = (o) => (o?.from && o?.to ? (o.from === o.to ? fmtDate(o.to) : `${fmtDate(o.from)} to ${fmtDate(o.to)}`) : "—");
    const terrR = M.dataOf(doc, "sales_territory") ? M.rankRows(doc, "sales_territory") : null, tot = terrR?.totals;
    f.tiles([
      { label: `Sales value, ${pnoun}`, value: sT.current?.amount != null ? rs(sT.current.amount) : M.salesAvailability(doc)?.reason === "NO_TRANSACTIONS_RECORDED" ? "No transactions recorded" : "Not yet available" },
      tot?.cur?.billed != null && { label: "SKU units billed", value: fmtPkg(tot.cur.billed), sub: tot.pre?.billed != null ? `previous ${noun}: ${fmtPkg(tot.pre.billed)}` : "" },
      tot?.cur?.actual != null && { label: "Actual SKU units", value: fmtPkg(tot.cur.actual), sub: tot.pre?.actual != null ? `previous ${noun}: ${fmtPkg(tot.pre.actual)}` : "" },
      tot?.cur?.customers != null && { label: "Purchasing customers", value: fmtInt(tot.cur.customers), sub: "distinct, whole scope" },
    ], { perRow: 4 });
    // Changes use the unrounded authoritative amounts; a zero, negative or unavailable comparison base gives no percentage rather than a misleading one.
    const ch = (cur, base) => M.fmtChange(M.pctChange(cur, base)) || "n/a";
    const cur0 = sT.current?.amount;
    const rows = [[`This ${noun}`, span(sT.current), rs(cur0), ""], [`Previous ${noun}`, span(sT.previous), rs(sT.previous?.amount), ch(cur0, sT.previous?.amount)], [`Same ${noun} last year`, span(sT.prior), rs(sT.prior?.amount), ch(cur0, sT.prior?.amount)]];
    const cumKey = doc.kind === "monthly" ? "sales_fytd" : "sales_mtd", t2 = M.dataOf(doc, cumKey) ? M.salesTriple(doc, cumKey) : null;
    if (t2) rows.push([doc.kind === "monthly" ? "Financial year to date" : "Month to date", span(t2.current), rs(t2.current?.amount), ""], [`Same period last year`, span(t2.prior), rs(t2.prior?.amount), ch(t2.current?.amount, t2.prior?.amount)]);
    f.h2("Sales compared");
    f.table({ cols: [{ h: "Measure" }, { h: "Period" }, { h: "Amount", n: 1 }, { h: "Change", n: 1 }], rows, widths: [140, 200, 100, 60], size: 8 });
    f.note("Change is this period's amount against the comparison amount shown on its row, from the unrounded figures; it is not shown where the comparison amount is zero, negative or unavailable.");
    const daily = doc.kind === "weekly" ? M.salesDaily(doc) : [];
    if (daily.length) {
      f.h2("Sales by day (all seven calendar days)");
      f.bars(daily.filter((x) => x.reading === "AMOUNT").map((x) => ({ label: fmtDate(x.from), value: x.amount, text: rs(x.amount) })), { labelW: 90 });
      if (daily.some((x) => x.reading !== "AMOUNT")) f.table({ cols: [{ h: "Day" }, { h: "Sales value", n: 1 }], rows: daily.map((x) => [fmtDate(x.from), x.reading === "AMOUNT" ? rs(x.amount) : x.text]), widths: [200, 200], size: 7.8 });
      if (daily.some((x) => x.reading === "NO_TRANSACTIONS")) f.note("A day marked no transactions recorded is covered by the sales source and holds no sales rows; it is not shown as a zero and it is not an unavailable source.");
      if (daily.some((x) => x.reading === "UNAVAILABLE")) f.note("A day marked unavailable is not yet reached by the sales source.");
    }
    if (terrR?.rows?.length) {
      const top = M.topByCurrent(terrR.rows, Math.min(n, 6));
      const rsn = M.unassignedReasons(doc), note = M.territoryNote(terrR.rows, rsn.length ? { short: true } : { money: rs }); // the reasons are in the table below: never stated twice if (note) f.note(note);
      if (rsn.length) {
        const NAMES = { CLASSIFICATION_MISSING: "Debtor classification missing (draft debtor)", KYC_INCOMPLETE: "Debtor KYC incomplete", IDENTITY_UNMAPPED: "Customer identity not mapped to a debtor" };
        f.h2("Sales not assigned to a territory, by reason");
        f.table({ cols: [{ h: "Reason" }, { h: "Sales value", n: 1 }, { h: "Debtors / ledgers", n: 1 }], rows: rsn.map((r) => [NAMES[r.status] || r.reason || r.status, rs(r.value), r.ledgers === null ? "—" : fmtInt(r.ledgers)]), total: ["All unassigned", rs(rsn.reduce((a, r) => a + (r.value || 0), 0)), ""], widths: [270, 120, 100], size: 7.8, maxLines: 3 });
      }
    }
    const cvs = doc.kind === "monthly" ? M.salesCoverageSummary(doc) : null, cvd = doc.kind !== "monthly" ? M.salesCoverageDays(doc) : null;
    if (cvs?.observedDays) { f.h2("Sales source coverage for the month (raw against mapped rows)"); f.table({ cols: [{ h: "Reading" }, { h: "Value", n: 1 }], rows: [["Days with raw and mapped counts", fmtInt(cvs.observedDays)], ["Raw rows", fmtInt(cvs.raw)], ["Mapped rows", fmtInt(cvs.mapped)], ["Days where mapped differs from raw", fmtInt(cvs.differingDays)]], widths: [300, 120], size: 7.8 }); }
    { const so = M.salesObservation(doc); if (so && !so.complete) f.note(so.text); }
    { const ru = M.rawUnmapped(doc); if (ru && ru.unmapped) { f.h2(`Raw sales rows that are not mapped, and their value${ru.from && ru.to ? ` (${fmtDate(ru.from)}${ru.from === ru.to ? "" : ` to ${fmtDate(ru.to)}`})` : ""}`); f.table({ cols: [{ h: "Cause" }, { h: "Raw rows", n: 1 }, { h: "Sales value", n: 1 }], rows: ru.causes.map((c) => [c.label, c.rows === null ? "—" : fmtInt(c.rows), c.value === null ? "—" : rs(c.value)]), total: ["Not mapped", fmtInt(ru.unmapped), rs(ru.value)], widths: [270, 70, 100], size: 7.8, maxLines: 2 }); f.note(`${fmtInt(ru.unmapped)} of ${fmtInt(ru.rows)} raw rows (${rs(ru.value)}${ru.share != null ? `, ${fmtPct(ru.share)} of raw sales value` : ""}) are not in the mapped figures above${ru.top.length ? `; the largest are ${ru.top.slice(0, 3).map((x) => `${x.item} (${rs(x.value)})`).join(", ")}` : ""}. They are items with no SKU alias; adding an alias is a master-data decision, so they are reported here and not added to the sales totals.`); } }
    if (cvd?.rows.length) {
      f.h2("Sales source coverage for the period (raw against mapped rows)");
      f.table({ cols: [{ h: "Date" }, { h: "Raw rows", n: 1 }, { h: "Mapped rows", n: 1 }, { h: "Reading" }], rows: cvd.rows.map((r) => [fmtDate(r.date), r.raw === null ? "—" : fmtInt(r.raw), r.mapped === null ? "—" : fmtInt(r.mapped), r.reading]), widths: [110, 70, 80, 230], size: 7.6, maxLines: 2 });
      if (cvd.differing) f.note("Where mapped rows are fewer than raw rows, the sales figures cover the mapped rows only. This source does not state why the remaining raw rows are not mapped.");
    }
    const sched = [["sales_territory", "territories", "Territory"], ["sales_products", "products", "Product"], ["sales_skus", "SKUs", "SKU"]];
    for (const [key, label, head] of sched) {
      if (!M.dataOf(doc, key)) continue;
      const r = M.rankRows(doc, key), listRows = key === "sales_territory" ? r.rows.filter((x) => !M.isUnmapped(x)) : r.rows; if (!listRows.length) continue;
      const top = M.topByCurrent(listRows, n), q = (x, fld) => fmtPkg(x.pk.cur?.[fld] ?? null), mv = (x) => (x.gPre == null ? "—" : `${x.gPre > 0 ? "+" : ""}${fmtPct(x.gPre)}`);
      f.h2(`Leading ${label} by sales value — selected ${top.length} of ${fmtInt(key === "sales_territory" ? listRows.length : r.total ?? r.rows.length)}${key === "sales_territory" ? " assigned territories" : ""}`);
      f.table({ cols: [{ h: head }, { h: "Sales value", n: 1 }, { h: "Share", n: 1 }, { h: "SKU units billed", n: 1 }, { h: "Actual SKU units", n: 1 }, { h: `vs previous ${noun}`, n: 1 }],
        rows: top.map((x) => [x.label, rs(x.current), x.share == null ? "—" : fmtPct(x.share), q(x, "billed"), q(x, "actual"), mv(x)]), widths: [150, 85, 42, 70, 70, 63], size: 7.8, maxLines: 2 });
    }
    // significant movements among the products reported, against the previous period
    if (M.dataOf(doc, "sales_products")) {
      const pr = M.rankRows(doc, "sales_products").rows.filter((x) => x.dPre != null && x.dPre !== 0), up = [...pr].filter((x) => x.dPre > 0).sort((a, b) => b.dPre - a.dPre).slice(0, 3), dn = [...pr].filter((x) => x.dPre < 0).sort((a, b) => a.dPre - b.dPre).slice(0, 3);
      if (up.length || dn.length) {
        f.h2(`Significant movements against the previous ${noun} (products reported)`);
        const sg = (x) => `${x.dPre > 0 ? "+" : "−"}${rs(Math.abs(x.dPre))}`;
        f.table({ cols: [{ h: "Largest increases" }, { h: "Change", n: 1 }, { h: "Largest decreases" }, { h: "Change", n: 1 }],
          rows: Array.from({ length: Math.max(up.length, dn.length) }, (_, i) => [up[i]?.label || "", up[i] ? sg(up[i]) : "", dn[i]?.label || "", dn[i] ? sg(dn[i]) : ""]), widths: [150, 90, 150, 90], size: 7.8, maxLines: 2 });
      }
    }
    f.note("SKU units billed are the packs invoiced; actual SKU units are the packs supplied, and the two can differ. Both are counts of packs, not weight or volume. Distinct purchasing customers are the server's count for the whole scope and are not added across rows. Schedules show the leading entries only; the complete lists remain in the report on screen.");
  }

  // ---- 2. production ----------------------------------------------------------------------------------------------------------------
  f.h1("2", "Production Performance");
  const ps = M.prodSummary(doc, "production_summary"), plan = M.planVm(doc), be = M.blockerEvidence(doc);
  if (!ps && !mx) f.p("Production figures are not available for this report.");
  if (mx) {
    const ev = E.independentEvidence(doc), T = pipelineTable(mx, ev), ok = ev.status === "OK";
    f.h2(`Current active pipeline position${sd.pipeline.read ? ` — as read on ${fmtDate(sd.pipeline.read)}` : ""}`);
    f.stack(mx.rows.map((r) => ({ label: r.label, n: r.batches, color: M.STAGE_HEX[r.state] })));
    f.table({ cols: [{ h: "Status" }, { h: "Batches", n: 1 }, ...(ok ? [{ h: "Requirement exceptions", n: 1 }] : [])], rows: T.rows.filter((r) => !r.total).map((r) => [r.label, ...r.cells]), total: ["All active batches", ...T.rows[T.rows.length - 1].cells], widths: ok ? [260, 100, 130] : [330, 160], size: 8 });
    f.h2("Material planning evidence — current position");
    if (ok) {
      if (annexed) f.p("Batches by stage and planning status are tabulated in the requirement annexure.", { size: 8, color: INK, gapAfter: 3 }); else statusTables(ev);
      f.note(`${E.evidenceHeadline(ev)} ${E.evidenceDates(ev)} ${E.DISCLAIMER}`);
      { const ne = E.requirementExceptionNote(ev, doc); if (ev.missingEither || /^Requirement exceptions/.test(ne)) f.note(`${ne}${/^Requirement exceptions/.test(ne) ? "" : " Each batch, its exact reason and the corrective action are listed in the annexure at the end of this report."}`); }
    } else f.note(E.evidenceUnavailable(ev));
  }
  if (ps) {
    f.h2(`Activity recorded during ${pnoun} (separate from the pipeline position)`);
    const rows = [[`Bulk received`, ps.receipts.length ? ps.receipts.map((r) => `${fmtQty(r.qty)} ${uom(r.uom)}`).join(" · ") : M.noReceipts(ps)]];
    if (ps.filling?.packs != null) rows.push(["Units packed", fmtInt(ps.filling.packs)]); else if (ps.activityState === "UNAVAILABLE") rows.push(["Units packed", "not available yet"]);
    if (ps.transfer?.packs != null) rows.push(["Units transferred to finished goods", fmtInt(ps.transfer.packs)]); else if (ps.activityState === "UNAVAILABLE") rows.push(["Units transferred to finished goods", "not available yet"]);
    f.table({ cols: [{ h: "Measure" }, { h: "Recorded", n: 1 }], rows, widths: [330, 160], size: 8 });
    f.note("Packing and transfers to finished goods are recorded independently: units transferred in the period are not necessarily units packed in the same period.");
  }
  if (doc.kind !== "daily" && plan.applied != null) {
    f.h2("Plan performance");
    const cm = plan.commencement, nz = (v) => (v === null || v === undefined ? "—" : fmtInt(v));
    const bd = M.planBreakdown(plan), pcn = M.planCounts(plan);
    if (pcn) f.tiles([{ label: "Applied plan batches", value: fmtInt(pcn.applied), sub: plan.month ? `plan month ${fmtDate(plan.month)}` : "" }, { label: pcn.cutoff ? `Commenced by ${fmtDate(pcn.cutoff)}` : "Commenced", value: nz(pcn.commenced), sub: "commencement log" }, { label: "With a recorded receipt", value: nz(pcn.withReceipt), sub: pcn.applied ? `of ${fmtInt(pcn.applied)} applied` : "" }]);
    f.table({ keep: 99, cols: [{ h: "Measure" }, { h: "Value", n: 1 }], rows: [["Plan month", plan.month ? fmtDate(plan.month) : "—"], ["Applied batches", fmtInt(plan.applied)], ["Uniquely linked to a batch", fmtInt(plan.linked)],
      ...(bd?.rows.length ? [[`Every applied batch, by commencement (cutoff ${fmtDate(bd.cutoff)})`, bd.exact ? `${fmtInt(bd.sum)} of ${fmtInt(plan.applied)}` : `${fmtInt(bd.sum)} of ${fmtInt(plan.applied)}: does not add up`], ...bd.rows.map((r) => [`  ${r.label}`, fmtInt(r.n)]), ...(bd.sub.valid + bd.sub.conflict + bd.sub.same ? [["  of those commenced by the cutoff: chronology valid", fmtInt(bd.sub.valid)], ["  of those commenced by the cutoff: chronology conflict", fmtInt(bd.sub.conflict)], ["  of those commenced by the cutoff: same day, to review", fmtInt(bd.sub.same)]] : [])] : cm ? [[`Commenced by ${fmtDate(cm.cutoff)} (commencement log)`, nz(cm.byCutoff)], ["No commencement evidence", nz(cm.none)]] : []),
      ["Receipts recorded (batches with a positive receipt)", `${fmtInt(plan.withReceipt)} (${fmtPct(plan.pct)})`]], widths: [330, 160], size: 8 });
    f.note(`${cm?.note || "A recorded receipt is not proof that a batch is complete."} Commencement, chronology and receipts are separate readings; none is a completion or an attainment percentage.`);
  }

  // ---- 3. finished goods -----------------------------------------------------------------------------------------------------------
  f.h1("3", "Finished Goods");
  if (!fgv) f.p("Finished-goods stock is not available for this report.");
  else {
    const s = fgv.scope || {}, cov = M.fgCoverage(doc), cr = M.fgCritical(doc), fd = sd.fg;
    f.tiles([
      s.stock_value?.overall != null && { label: fd.asOf ? `Stock value as at ${fmtDate(fd.asOf)}` : "Stock value", value: rs(s.stock_value.overall) },
      s.skus != null && { label: "SKUs with stock", value: s.skus_with_stock != null ? `${fmtInt(s.skus_with_stock)} of ${fmtInt(s.skus)}` : fmtInt(s.skus) },
      cov?.below1 != null && { label: "Stock cover under 1 month", value: fmtInt(cov.below1), warn: cov.below1 > 0, sub: "distinct SKUs, stock above zero" },
    ]);
    { const fo = M.fgOrigin(doc); if (fo) { f.tiles([{ label: "Held traded stock (included in the value)", value: fo.traded !== null ? rs(fo.traded) : "not available", sub: `${fo.skus !== null ? `${fmtInt(fo.skus)} traded SKUs` : "traded SKUs"}${fo.manufactured !== null ? ` · manufactured ${rs(fo.manufactured)}` : ""}` }]); f.note("Traded stock is bought-in goods held for resale. It is part of the stock value and has no manufacturing cover."); } }
    const hc = M.fgHighCover(doc);
    if (hc) f.tiles([{ label: "Stock cover over 6 months", value: `${fmtInt(hc.skus)} SKUs`, sub: hc.skuShare !== null ? `${fmtPct(hc.skuShare)} of ${fmtInt(hc.totalSkus)} SKUs` : "" }, hc.value !== null && { label: "Stock value at that cover", value: inrWords(hc.value), sub: hc.valueShare !== null ? `${fmtPct(hc.valueShare)} of stock value` : "" }].filter(Boolean), { perRow: 3 });
    if (hc) f.note("High stock cover describes how long current stock would last at recorded demand. It is not a finding that the stock is obsolete or unusable.");
    if (cov) {
      f.h2("Distinct SKUs by stock cover (each SKU is in exactly one status)");
      f.bars(cov.rows.filter((r) => r.skus !== null).map((r, i) => ({ label: r.label, value: r.skus, color: { rust: "#c0583f", amber: "#c9a227", green: ACC, blue: "#2f6f9f" }[r.tone] || "#7a8a8f", text: `${fmtInt(r.skus)} SKUs${r.value != null && r.skus ? `  ·  ${rs(r.value)}` : ""}` })), { labelW: 180 });
    }
    if (cr.entities?.length) {
      f.h2(`Critical SKU–godown positions — selected ${Math.min(5, cr.entities.length)} from the governed alerts${cr.ranked ? ", in priority order" : ""}`);
      f.table({ cols: [{ h: "SKU" }, { h: "Position" }], rows: cr.entities.slice(0, 5).map((e) => [e.name, criticalLine(e)]), widths: [200, 290], size: 7.8, maxLines: 2 });
    } else f.note(cr.assessed ? "No named SKU is listed: the governed finished-goods alerts return counts but no listed items." : "Named SKU evidence is not part of this report for your access.");
    f.note("The stock-cover statuses count distinct SKUs. The critical positions and alert counts below are SKU and godown combinations from the governed finished-goods alerts, a different scope, so the two are not added or compared.");
    const cnt = [];
    if (cr.zeroDemand?.findings != null) cnt.push(`${fmtInt(cr.zeroDemand.findings)}${cr.zeroDemand.denominator != null ? ` of ${fmtInt(cr.zeroDemand.denominator)}` : ""} zero-stock SKU–godown combinations have recorded demand`);
    if (cr.lowCover?.findings != null) cnt.push(`${fmtInt(cr.lowCover.findings)} SKU–godown combinations under one month of cover have recorded demand`);
    if (cnt.length) f.note(`${cnt.join("; ")}.`);
  }

  // ---- 4. materials ----------------------------------------------------------------------------------------------------------------
  f.h1("4", "Materials Inventory");
  const mc = M.materialsByCategory(doc), sh = M.deficitInsight(doc);
  if (!mc && !matv && !sh && !be) f.p("Materials stock is not available for this report.");
  else {
    if (matv) f.p(`Materials stock is valued at ${inrWords(matv.scope?.known_value)} at known rates across ${fmtInt(matv.scope?.rows)} material lines.`, { size: 8.4, color: INK, gapAfter: 6 });
    if (mc) {
      const T = materialsMatrix(mc), ms = sd.materials;
      f.h2(`Stock by category${ms.asOf ? ` — as at ${fmtDate(ms.asOf)}` : ms.per.length ? " — each source keeps its own date" : ms.read ? ` — read on ${fmtDate(ms.read)}; the stock sources record no as-at date` : ""}`);
      f.table({ cols: [{ h: "Measure" }, ...T.cols.map((c) => ({ h: c.short, n: 1 }))], rows: T.rows.filter((r) => !/^(Production batches blocked|Queue batches flagged)/.test(r.label) && r.cells.some((c) => c !== "—")).map((r) => [r.label, ...r.cells]), widths: [190, ...T.cols.map(() => 80)], size: 8 });
      if (!ms.asOf && ms.per.length) f.note(`Stock dates by source: ${ms.per.map((x) => `${x.label} ${fmtDate(x.date)}`).join("; ")}.`);
      f.note("A dash means the document does not carry that figure for the category; it is never shown as zero.");
      const pr = mc.cols.filter((c) => c.code !== "UNCLASSIFIED" && c.priority);
      if (pr.length) { f.h2("Priority material by category"); f.table({ cols: [{ h: "Category" }, { h: "Priority material" }, { h: "Basis" }], rows: pr.map((c) => [c.short, c.priority.name, priorityMaterialLine(c.priority)]), widths: [60, 220, 210], size: 7.8, maxLines: 3 }); }
    }
    {
      const ev = E.independentEvidence(doc);
      f.h2("Material planning evidence — assessed per batch");
      if (ev.status === "OK") {
        const cnt = (key, code) => ev[key].find((x) => x.code === code)?.n || 0;
        f.p(`${fmtInt(ev.active)} active batches assessed; ${fmtInt(cnt("rm", "DIRECT_GROSS_BOOK_DEFICIT"))} with a recorded raw-material quantity below the gross requirement; ${fmtInt(cnt("rm", "START_POPULATION_GROSS_CONTENTION"))} with competing demand for the same book stock; ${fmtInt(ev.missingEither)} with a material requirement exception (listed in the annexure).`, { size: 8.4, color: INK, gapAfter: 4 });
        f.note(`${E.evidenceDates(ev)} Recorded book and planning evidence, not a physical count.`);
      } else f.note(E.evidenceUnavailable(ev));
      { const pv = E.priorityView(doc, 8);
        if (pv) {
          f.h2("Material priorities — recorded book stock, not a verified physical shortage");
          { const al = E.assessmentLine(doc); if (al) f.note(al); }
          for (const t of pv.invalid) f.note(t);
          if (pv.kinds.length) {
            f.table({ cols: [{ h: "Reading (distinct batches)" }, ...pv.kinds.map((k) => ({ h: k.name, n: 1 }))], rows: [["Batches assessed", ...pv.kinds.map((k) => fmtInt(k.assessed))], ["Batches needing attention", ...pv.kinds.map((k) => fmtInt(k.actionable))], ["With a recorded stock deficit", ...pv.kinds.map((k) => fmtInt(k.deficit))], ["Competing for the same stock", ...pv.kinds.map((k) => fmtInt(k.competing))], ["Evidence to review", ...pv.kinds.map((k) => fmtInt(k.review))]], widths: [230, 130, 130], size: 8 });
            const said = new Set();
            for (const m of (matrixModel(pv)?.kinds || []).filter((x) => x.kind !== "IND")) if (m.rows.length) { f.h2(`${m.name}: priority materials${m.complete ? "" : ` (top ${fmtInt(m.shown)} of ${fmtInt(m.ranked)})`}`); f.table({ cols: m.cols.map((c, ci) => ({ h: c, n: ci === 0 || numericCol(c) ? 1 : 0 })), rows: m.rows.map((r) => r.cells), widths: pdfWidths(m.cols), size: m.cols.length > 6 ? 7.2 : 7.8, maxLines: 2 }); if (!said.has(m.basis)) { said.add(m.basis); f.note(m.basis); } if (m.note) f.note(m.note); }
            const buy = pv.kinds.flatMap((k) => (k.toProcure || []).map((i) => [i.name, k.kind, i.uom || "—", fmtInt(i.affected), fmtQty(i.open), fmtQty(i.net)]));
            if (buy.length) { f.h2("Materials needing additional procurement"); f.table({ cols: [{ h: "Material" }, { h: "Type" }, { h: "Unit" }, { h: "Batches", n: 1 }, { h: "On open indents", n: 1 }, { h: "To procure", n: 1 }], rows: buy, widths: [210, 40, 40, 50, 80, 70], size: 7.6, maxLines: 2 }); f.note("Every priority material with a quantity still to procure, including those ranked below the leading rows. Open indents are not stock received."); }
            f.note("A batch short of several materials is counted once in the batch totals and appears under each material, so the material rows do not add up to the batch totals.");
          }
          if (pv.indView) { const iv = pv.indView, m = (matrixModel(pv)?.kinds || []).find((x) => x.kind === "IND"); f.h2(`Indirect materials (consumables and fuel): priority${iv.complete ? "" : ` (top ${fmtInt(iv.shown)} of ${fmtInt(iv.ranked)})`}`); f.note(`${iv.headline}${iv.note ? ` ${iv.note}` : ""}`);
            if (m?.rows.length) { f.table({ cols: m.cols.map((c, ci) => ({ h: c, n: ci === 0 || numericCol(c) ? 1 : 0 })), rows: m.rows.map((r) => r.cells), widths: pdfWidths(m.cols), size: 7.2, maxLines: 2 }); f.note(m.basis); } }
          if (pv.records.length) { f.h2("Stock records to correct before the material can be judged"); f.table({ cols: [{ h: "Raw material" }, { h: "Unit" }, { h: "Batches", n: 1 }, { h: "Stock-record issue" }], rows: pv.records.slice(0, 10).map((r) => [r.name, r.uom || "—", r.batches === null ? "—" : fmtInt(r.batches), r.label]), widths: [210, 50, 60, 170], size: 7.8, maxLines: 2 }); }
          if (pv.ind) f.note(`Indirect materials: ${pv.indHead}. ${pv.ind}`);
          if (pv.exc) {
            f.h2(`Requirement exceptions — ${fmtInt(pv.exc.evidence)} active batches assessed`);
            f.note(`${fmtInt(pv.exc.recipe)} batches have no recorded recipe and ${fmtInt(pv.exc.pack)} have no packing-material basis (${fmtInt(pv.exc.both)} have neither). Each batch is counted once per table.`);
            if (annexed) f.note("The count of batches by packing-material and raw-material reading, with the action for each, is in the requirement annexure."); else readingTables(pv.exc);
          }
          for (const t of pv.freshness) f.note(t);
        } }
      const rp = E.rmPriority(doc), pmPriorityShown = !!E.priorityView(doc, 1)?.kinds.some((k) => k.kind === "PM");
      if (rp?.established && rp.items.length) {
        f.h2("Raw-material priorities — not-initiated batches");
        f.table({ cols: [{ h: "Raw material" }, { h: "Reading" }, { h: "Batches", n: 1 }, { h: "Recorded stock", n: 1 }], rows: rp.items.slice(0, 12).map((x) => [x.name, x.label, x.batches === null ? "—" : fmtInt(x.batches), x.book === null || x.book === undefined ? "—" : `${fmtQty(x.book)} ${x.uom}`]), widths: [150, 200, 50, 90], size: 7.6, maxLines: 2 });
        f.note(`${rp.limitation} Stock-record exceptions are record issues to correct before the item can be judged.${pmPriorityShown ? "" : " Packing-material priority is not established from the available evidence."}`);
      }
    }
    const proc = M.procurementVm(doc);
    if (proc?.rows?.length) {
      const top = [...proc.rows].filter((x) => x.amount != null).sort((a, b) => b.amount - a.amount).slice(0, 5);
      f.h2(`Significant procurement in the period — selected ${top.length} of ${fmtInt(proc.count)} items`);
      f.table({ cols: [{ h: "Item" }, { h: "Last voucher" }, { h: "Observed amount", n: 1 }], rows: top.map((x) => [x.name, x.last ? fmtDate(x.last) : "—", rs(x.amount)]), widths: [270, 110, 110], size: 7.8, maxLines: 2 });
      if (proc.total != null) f.note(`Observed purchase vouchers in the period total ${rs(proc.total)}.`);
    }
  }

  // ---- 5. finance -------------------------------------------------------------------------------------------------------------------
  f.h1("5", "Finance");
  if (!fin?.groups?.length) f.p("Outstanding balances are not available for this report.");
  else {
    f.tiles(fin.groups.map((g) => ({ label: `${g.label} outstanding`, value: rs(g.total), sub: g.bills != null ? `${fmtInt(g.bills)} bills${g.parties != null ? ` · ${fmtInt(g.parties)} parties` : ""}` : "" })), { perRow: Math.min(3, fin.groups.length) });
    const aged = doc.kind !== "daily" ? M.finAged90(fin).filter((a) => a.over !== null) : [];
    if (aged.length) {
      f.tiles(aged.map((a) => ({ label: `${/receiv|debtor/i.test(a.label) ? "Receivables" : /payab|creditor/i.test(a.label) ? "Payables" : a.label} over 90 days`, value: rs(a.over), sub: a.share !== null ? `${fmtPct(a.share)} of the outstanding balance` : "", warn: a.over > 0 })), { perRow: Math.min(3, aged.length) });
      f.note("Aged from the original bill date. Balances with no usable bill date are not aged and are not included. This is a statement of exposure by age, not a payment or collection recommendation.");
    }
    const bl = M.bandLabels(fin.bounds);
    if (fin.groups.every((g) => g.buckets?.length === bl.length)) { f.h2("Ageing of outstanding balances (days)"); f.table({ cols: [{ h: "Age band" }, ...fin.groups.map((g) => ({ h: g.label, n: 1 }))], rows: bl.map((b, i) => [b, ...fin.groups.map((g) => rs(g.buckets[i]))]), widths: [150, ...fin.groups.map(() => 170)], size: 8 }); }
    f.note(`As at ${longDate(String(fin.asOf).slice(0, 10))}.`);
  }

  // ---- reporting basis ----------------------------------------------------------------------------------------------------------------
  const checks = reconcile(doc, annexures), bad = checks.filter((c) => !c.skip && !isAgreed(c)), skipped = checks.filter((c) => c.skip);
  // A basis note that would occupy a page of its own before the annexure closes the document instead.
  const basisLast = annexed && f.y + 125 > BOT;
  const basis = () => {
  f.h1("", "Reporting basis", { min: 70 });
  const dates = [];
  if (sd.pipeline.read) dates.push(`production pipeline read ${fmtDate(sd.pipeline.read)}`);
  if (sd.fg.asOf || sd.fg.read) dates.push(`finished-goods stock ${sd.fg.asOf ? `as at ${fmtDate(sd.fg.asOf)}` : `read ${fmtDate(sd.fg.read)}`}`);
  if (sd.materials.asOf) dates.push(`materials stock as at ${fmtDate(sd.materials.asOf)}`); else if (sd.materials.per.length) dates.push(`materials stock ${sd.materials.per.map((x) => `${x.label.toLowerCase()} ${fmtDate(x.date)}`).join(", ")}`); else if (sd.materials.read) dates.push(`materials stock read ${fmtDate(sd.materials.read)}`);
  if (sd.finance) dates.push(`outstanding balances as at ${fmtDate(sd.finance)}`);
  f.p(`Sales and the production activity (bulk received, units packed and transferred) are for ${period}. Production, stock and outstanding figures are current positions, each as of its own source date${dates.length ? `: ${dates.join("; ")}` : ""}. Sales are observed, mapped billed amounts. Schedules marked "selected" show leading entries, not the complete population. This is a management summary of internal records, not an audit; it does not certify the ledgers.`, { size: 7.8, color: MUTE });
  if (checks.length) {
    f.p(`Internal reconciliation: ${fmtInt(checks.length - bad.length - skipped.length)} of ${fmtInt(checks.length)} reported figures were re-computed from the underlying rows and agree${skipped.length ? `; ${fmtInt(skipped.length)} could not be compared because the rows are incomplete` : ""}${bad.length ? `; ${fmtInt(bad.length)} differ, listed below` : ""}.`, { size: 7.8, color: bad.length ? INK : MUTE, bold: bad.length > 0 });
    if (bad.length) f.table({ cols: [{ h: "Figure" }, { h: "Reported", n: 1 }, { h: "Re-computed", n: 1 }, { h: "Result" }], rows: bad.map((c) => [`${c.area}: ${c.figure}`, c.reported, c.value, checkResult(c)]), widths: [250, 80, 80, 80], size: 7.6, maxLines: 3 });
  }

  };
  if (!basisLast) basis();
  const mainPages = f.pages.length;
  // ---- Annexure A: the batch-level material requirement exceptions (one row per batch; the header repeats on every page; no cell is clipped) -----------
  {
    const ev = E.independentEvidence(doc), ex = ev.status === "OK" ? E.requirementExceptions(ev, doc) : null;
    if (ex?.length) {
      f.h1("A", "Annexure A — Batch-level material requirement exceptions", { page: true });
      f.p(`${E.exceptionSummary(ex)} Each batch is listed once with the recorded reason and the corrective action. These are record exceptions, not stock shortages, and not-applicable is never assumed. ${E.evidenceDates(ev)}`, { size: 8, color: INK, gapAfter: 6 });
      f.table({ cols: [{ h: "Product" }, { h: "Batch" }, { h: "Stage" }, { h: "Reason" }, { h: "Corrective action" }], rows: ex.map((r) => [r.product, r.batch, r.stage, r.reason, r.action]), widths: [105, 55, 62, 140, 170], size: 7.3, maxLines: 24, zebra: true });
      f.h2(`Current active batches by stage and planning status`, { keep: 120 });
      statusTables(ev);
      if (excA) { f.h2(`Count of the ${fmtInt(excA.evidence)} assessed active batches by reading, with the action for each`, { keep: 120 }); readingTables(excA); }
    }
  }

  if (basisLast) basis();

  // ---- header and footer on every page ----------------------------------------------------------------------------------------------------
  const total = f.pages.length;
  const interim = E.interimStatus(doc);
  f.pages.forEach((pg, i) => {
    if (interim.interim) pg.text(ML, 17, interim.label.toUpperCase(), { size: 7.4, color: "#8a3a1d", maxW: W });
    pg.text(ML, 28, `${ORG_NAME} · ${kd.title}`, { size: 7.4, color: ACC });
    pg.text(ML + W, 28, period, { size: 7.4, color: MUTE, align: "right" });
    pg.line(ML, 35, ML + W, 35, { color: RULE, lw: 0.5 });
    pg.line(ML, PH - 38, ML + W, PH - 38, { color: RULE, lw: 0.5 });
    pg.text(ML, PH - 26, footerText(exporter), { size: 7, color: MUTE, maxW: W - 90 });
    pg.text(ML + W, PH - 26, `Page ${i + 1} of ${total}`, { size: 7.6, color: INK, align: "right" });
  });
  const bytes = f.pdf.toBytes();
  // Page accounting for callers and tests: the report proper, and the exceptions annexure that follows it.
  bytes.meta = { pages: total, mainPages, annexurePages: total - mainPages };
  return bytes;
}
