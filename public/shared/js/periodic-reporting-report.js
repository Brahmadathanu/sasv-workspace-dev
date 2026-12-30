// Periodic Management Reporting — the A4 management report (PDF).
// A concise, designed management report built entirely as vector graphics and text: headline tiles, charts, short narratives and selected schedules.
// It is not an extract: exhaustive evidence stays in the on-screen report. The only arithmetic here is adding or counting rows already in the document,
// used for an internal reconciliation that is reported as a short note (and any difference), never as pages of assertions.
import { PdfDoc, textWidth, fitText } from "./periodic-reporting-pdf.js?v=20261230-pr42";
import * as M from "./periodic-reporting-model.js?v=20261230-pr42";
import * as E from "./periodic-reporting-evidence.js?v=20261230-pr42";
import { managementView, money, COVERAGE_LABEL, SHORTAGE_BASIS, QUANTITY_BASIS, INDIRECT_BASIS, PACKED_LABEL, ACTIVITY_BASIS, FG_SHORTAGE_BASIS, FG_NO_PRIORITY } from "./periodic-reporting-management.js?v=20261230-pr42";
import { footerText } from "./periodic-reporting-footer.js?v=20261230-pr42";
import { KINDS, fmtDate, fmtInstant, fmtInt, fmtQty, fmtPkg, fmtPct, fmtInrFull, periodLabel } from "./periodic-reporting-contract.js?v=20261230-pr42";
import { briefingDate, ORG_NAME, inrWords } from "./periodic-reporting-brief.js?v=20261230-pr42";

const PW = 595.28, PH = 841.89, ML = 36, W = PW - 2 * ML, TOP = 62, BOT = PH - 48;
const INK = "#1b2428", MUTE = "#5d6b70", RULE = "#b9c4c7", HAIR = "#dde4e6", HEAD = "#eceff0", ZEBRA = "#f6f8f8", ACC = "#0f5f54";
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
  h1(num, title, { page = false, min = 120, color = ACC } = {}) {
    if (page && this.y > TOP + 1) this.newPage(); else this.need(min);
    this.outline.push({ num, title, page: this.pageNo(), level: 1 });
    this.pg.text(ML, this.y + 12, num ? `${num}  ${title}` : title, { size: 12.5, bold: true, color });
    this.pg.line(ML, this.y + 18, ML + W, this.y + 18, { color, lw: 0.9 });
    this.y += 28;
  }
  h2(title, { keep = 40 } = {}) { this.need(keep); this.pend = { title, y: this.y }; this.y += 15; }
  p(text, { size = 7.8, color = MUTE, gapAfter = 6, bold = false } = {}) {
    const lines = wrap(text, bold ? W * 0.95 : W, size, bold), lh = size + 2.4; // bold widths are estimated short, so leave a margin
    this.need(Math.min(lines.length, 3) * lh + 2);
    for (const ln of lines) { this.need(lh); this.pg.text(ML, this.y + size, ln, { size, color, bold }); this.y += lh; }
    this.y += gapAfter;
  }
  // A table in the Executive Intelligence design: soft header row, hairline rows, figures right-aligned; the header repeats on every page.
  table({ cols, rows, size = 7.3, zebra = true, maxLines = 6, widths = null, keep = null, total = null, swatch = null }) {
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
      const sw = swatch?.[k];
      if (sw) this.pg.rect(xs[0] + pad, this.y + pad + 0.5, 6, 6, { fill: sw });
      row.cells.forEach((lines, i) => lines.forEach((ln, j) => this.pg.text(cols[i]?.n ? xs[i + 1] - pad : xs[i] + pad + (sw && i === 0 ? 11 : 0), this.y + pad + size * 0.75 + j * lh, ln, { size, bold: !!row.r.b, color: INK, align: cols[i]?.n ? "right" : "left" })));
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
// The five areas in one strip, each in its own light fill (the fills of the screen and the infographic; all are near white in black and white).
export const AREA = Object.freeze({ sales: ["#e9f2fb", "#1d4f7c", "#2f6da3"], production: ["#e6f4ef", "#0f5f54", "#2a897d"], materials: ["#fdf3e0", "#7a4a0a", "#b98a45"], fg: ["#f0ecf9", "#553f8c", "#7a62b3"], finance: ["#e9edf1", "#37474f", "#5d727d"] });
/** The materials classes: one amber scale, dark to light, so the parts also read in black and white. The same values are in the stylesheet. */
export const VALUE_TONE = Object.freeze({ RM: "#85540f", PM: "#c08d42", IND: "#e2c48f", UNCLASSIFIED: "#a7b6ba" });
export const FG_TONE = Object.freeze({ HO_IK: "#553f8c", HO_OK: "#8c76c2", KKD: "#c6b9e4" });
Flow.prototype.strip = function (items) {
  const gap = 5, w = (W - gap * (items.length - 1)) / items.length, subs = items.map((t) => wrap(t.sub, w - 14, 6.9).slice(0, 3)), h = 38 + 8.6 * Math.max(1, ...subs.map((l) => l.length));
  this.need(h + 6);
  items.forEach((t, j) => {
    const x = ML + j * (w + gap), [fill, ink] = AREA[t.id];
    this.pg.rect(x, this.y, w, h, { fill });
    this.pg.text(x + 7, this.y + 12, t.label, { size: 7.2, color: ink, maxW: w - 12 });
    this.pg.text(x + 7, this.y + 28, t.value, { size: 13, bold: true, color: INK, maxW: w - 12 });
    subs[j].forEach((l, i) => this.pg.text(x + 7, this.y + 39 + i * 8.6, l, { size: 6.9, color: MUTE, maxW: w - 12 }));
  });
  this.y += h + 9;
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
// The parts of one total as a single bar; the table beneath names each part beside its colour.
Flow.prototype.valueBar = function (segs) {
  this.need(20);
  let x = ML;
  for (const s of segs) { const w = s.n * W; if (w > 0) this.pg.rect(x, this.y, Math.max(w - 1, 0.8), 9, { fill: s.color }); x += w; }
  this.y += 14;
};
Flow.prototype.note = function (text) { this.p(text, { size: 7.4, color: MUTE, gapAfter: 5 }); };

// The territory chart is drawn on one common 0-100% scale: each bar is that territory's share of the period's sales value, so bars are comparable at a glance
// and are never stretched to fill the width. (The amounts are in the schedule beneath.)
export const SHARE_SCALE = Object.freeze({ min: 0, max: 100 });
export const territoryShareBars = (rows, n) => M.topByCurrent(rows, n).filter((x) => x.share !== null && x.share !== undefined).map((x) => ({ label: x.label, value: x.share, color: M.isUnmapped(x) ? "#a7b6ba" : "#2f6da3", text: fmtPct(x.share) }));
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
  if (ps && ps.filling?.packs != null) { const r = M.skuOps(doc, "filling_packing"); if (r.rows.length && r.complete) checks.push({ area: "Production", figure: "Packs with bottling/packing completed", reported: fmtInt(ps.filling.packs), basis: `Sum of FILLING lines (${ref("annex-filling")})`, value: fmtInt(r.rows.filter((x) => x.measure === "FILLING").reduce((a, x) => a + (x.packs || 0), 0)), diff: r.rows.filter((x) => x.measure === "FILLING").reduce((a, x) => a + (x.packs || 0), 0) - ps.filling.packs }); }
  if (ps && ps.transfer?.packs != null) { const r = M.skuOps(doc, "filling_packing"); if (r.rows.length && r.complete) { const v = r.rows.filter((x) => x.measure === "FG_TRANSFER").reduce((a, x) => a + (x.packs || 0), 0); checks.push({ area: "Production", figure: "Units transferred to finished goods", reported: fmtInt(ps.transfer.packs), basis: `Sum of FG transfer lines (${ref("annex-filling")})`, value: fmtInt(v), diff: v - ps.transfer.packs }); } }
  if (pv.rows?.length && pv.complete) {
    const wip = pv.counts.find((c) => c.state === "WIP")?.n || 0;
    checks.push({ area: "Production", figure: "Batches currently in WIP", reported: fmtInt(wip), basis: `Rows in state WIP (${ref("annex-pipeline")})`, value: fmtInt(pv.rows.filter((x) => x.state === "WIP").length), diff: pv.rows.filter((x) => x.state === "WIP").length - wip });
    const mx = pw.matrix;
    if (mx) {
      const br = M.batchResolver(pv), seen = new Map();
      for (const x of pv.raw) { const k = br.key(x.product_id, x.product_name, x.batch_number); if (!seen.has(k)) seen.set(k, x); }
      const act = [...seen.values()].filter((x) => x.primary_state !== "TRANSFERRED_ONLY"), tot = act.length;
      checks.push({ area: "Production", figure: "Distinct active batches in the pipeline", reported: fmtInt(mx.total), basis: `Distinct product and batch number pairs outside the transferred-only history (${ref("annex-pipeline")})`, value: fmtInt(tot), diff: tot - mx.total });
      checks.push({ area: "Production", figure: "Historical transferred-only positions", reported: fmtInt(mx.historyTotal), basis: `Distinct transferred-only product and batch pairs (${ref("annex-pipeline")})`, value: fmtInt(seen.size - tot), diff: seen.size - tot - mx.historyTotal });
      if (mx.rmAssessed) { const n = act.filter((x) => M.gateOf(x).rm).length; checks.push({ area: "Production", figure: "Active batches with an RM queue flag", reported: fmtInt(mx.rm), basis: `Distinct active batches whose RM queue flag is set (${ref("annex-pipeline")})`, value: fmtInt(n), diff: n - mx.rm }); }
      if (mx.pmAssessed) { const n = act.filter((x) => M.gateOf(x).pm).length; checks.push({ area: "Production", figure: "Active batches with a PM queue flag", reported: fmtInt(mx.pm), basis: `Distinct active batches whose PM queue flag is set (${ref("annex-pipeline")})`, value: fmtInt(n), diff: n - mx.pm }); }
      if (mx.rmAssessed && mx.pmAssessed) { const n = act.filter((x) => M.gateOf(x).rm || M.gateOf(x).pm).length; checks.push({ area: "Production", figure: "Active batches with an RM or PM queue flag (unique)", reported: fmtInt(mx.either), basis: `Distinct batches flagged by either gate; a batch flagged by both is counted once (${ref("annex-pipeline")})`, value: fmtInt(n), diff: n - mx.either }); }
    }
  }
  if (fg && cov) {
      if (s.skus != null && cov.sum !== null) checks.push({ area: "Finished goods", figure: "SKUs in the seven cover statuses", reported: fmtInt(s.skus), basis: "Sum of the seven mutually exclusive statuses", value: fmtInt(cov.sum), diff: cov.sum - s.skus });
      if (s.stock_value?.overall != null && cov.valueSum !== null) checks.push(moneyCheck({ area: "Finished goods", figure: "Stock value across the seven statuses", reported: s.stock_value.overall, basis: "Sum of the stock value of each status", display: cov.valueSum, exact: cov.valueExact, lines: cov.rows.length }));
  }
  { const gd = M.fgGodowns(doc); if (gd?.sum != null) checks.push(moneyCheck({ area: "Finished goods", figure: "Stock value across the godowns", reported: gd.total, basis: "Sum of the stock value of each godown", display: Math.round(gd.sum * 100) / 100, exact: gd.sum, lines: gd.rows.length })); }
  for (const [n, measure, figure, lines] of [[M.transferSkus(doc), "FG_TRANSFER", "Distinct SKUs transferred to finished goods", "FG transfer"], [M.filledSkus(doc), "FILLING", "Distinct SKUs with bottling/packing completed", "FILLING"]]) if (n !== null) { const v = new Set(M.skuOps(doc, "filling_packing").rows.filter((x) => x.measure === measure && x.packs).map((x) => x.sku)).size; checks.push({ area: "Production", figure, reported: fmtInt(n), basis: `Distinct SKUs among ${lines} lines (${ref("annex-filling")})`, value: fmtInt(v), diff: v - n }); }
  if (pw.known && pw.matrix) { const v = pw.matrix.rows.reduce((a, x) => a + x.batches, 0); checks.push({ area: "Production", figure: "Active batches across the stages", reported: fmtInt(pw.total), basis: "Sum of the stage counts", value: fmtInt(v), diff: v - pw.total }); }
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

// The management PDF (issue #641): a summary page, the areas flowing one after another, then three annexures. Every figure comes from the management view or the same model the
// screen reads, so a measure cannot differ between formats. Page plan: daily 3 main pages, weekly 4, monthly 5.
const matClass = (x) => (x.kind === "PM" ? "PM" : "RM");

// When the areas run past the page plan by a little, the pages are set closer and the lists that Annexures A and B carry in full are shortened. No figure, note or annexure is dropped.
const MAIN_PAGES = { daily: 3, weekly: 4, monthly: 5 };
export function buildReportPdf(args) {
  args.onStep?.("Writing the report");
  const loose = compose(args, false);
  if (loose.meta.mainPages <= MAIN_PAGES[args.doc.kind]) return loose;
  const tight = compose(args, true);
  return tight.meta.mainPages < loose.meta.mainPages ? tight : loose;
}
function compose({ doc, annexures = [], exportedAt = null }, tight) {
  const kd = KINDS[doc.kind], period = periodLabel(doc.kind, doc.to), n = TOPN[doc.kind] || 8;
  const noun = { daily: "day", weekly: "week", monthly: "month" }[doc.kind], pnoun = `the ${noun}`;
  const f = new Flow({ title: `${kd.title} · ${period}`, subject: `${ORG_NAME} · ${kd.title} · ${period}` });
  const v = managementView(doc), sd = M.sourceDates(doc), m = v.materials, p = v.production, g = v.fg, fin = v.finance;
  const full = m.state === "ASSESSED" && m.access === "FULL";

  // ---- page 1: the five areas in one strip, then each area in order ----------------------------------------------------------------------------
  f.pg.text(ML, f.y + 8, ORG_NAME, { size: 9, color: ACC });
  f.pg.text(ML, f.y + 32, kd.title, { size: 21, bold: true, color: INK });
  f.pg.text(ML, f.y + 49, briefingDate(doc), { size: 10.5, color: MUTE });
  f.pg.line(ML, f.y + 59, ML + W, f.y + 59, { color: ACC, lw: 1.2 });
  f.pg.text(ML, f.y + 72, `Prepared ${fmtInstant(doc.generated_at)}, read from the live sources for this period.`, { size: 7.6, color: MUTE });
  f.y += 84;
  f.strip(v.headlines);
  if (m.interimText) f.note(m.interimText);
  const h1 = (num, title, id, min) => f.h1(num, title, { min, color: AREA[id][1] });

  // ---- sales ------------------------------------------------------------------------------------------------------------------------------
  h1("1", "Sales Performance", "sales", 120);
  salesSection(f, doc, v, tight ? 4 : n);
  // ---- production ---------------------------------------------------------------------------------------------------------------------------
  f.gap(tight ? 2 : 8);
  h1("2", doc.kind === "daily" ? "Production Performance" : "Production and plan", "production", 150);
  productionSection(f, doc, v, pnoun);
  // ---- materials ----------------------------------------------------------------------------------------------------------------------------
  f.gap(tight ? 2 : 8);
  h1("3", full ? "Materials and procurement" : "Materials", "materials", 150);
  materialsSection(f, doc, m, doc.kind !== "monthly", tight);
  if (doc.kind === "monthly") procurementSection(f, doc);
  // ---- finished goods and finance -----------------------------------------------------------------------------------------------------------
  f.gap(tight ? 2 : 8);
  h1("4", "Finished Goods", "fg", 130);
  finishedSection(f, doc, v);
  f.gap(tight ? 2 : 8);
  h1("5", "Finance Position", "finance", 110);
  financeSection(f, doc, fin);
  const mainPages = f.pages.length;

  annexureA(f, m);
  annexureB(f, doc, noun);
  annexureC(f, doc, m);

  // ---- reporting basis ----------------------------------------------------------------------------------------------------------------
  const checks = reconcile(doc, annexures), bad = checks.filter((c) => !c.skip && !isAgreed(c)), skipped = checks.filter((c) => c.skip);
  f.h1("", "Reporting basis", { min: 90 });
  const dates = [];
  if (sd.pipeline.read) dates.push(`production pipeline read ${fmtDate(sd.pipeline.read)}`);
  if (sd.fg.asOf || sd.fg.read) dates.push(`finished-goods stock ${sd.fg.asOf ? `as at ${fmtDate(sd.fg.asOf)}` : `read ${fmtDate(sd.fg.read)}`}`);
  if (sd.materials.asOf) dates.push(`materials stock as at ${fmtDate(sd.materials.asOf)}`); else if (sd.materials.per.length) dates.push(`materials stock ${sd.materials.per.map((x) => `${x.label} ${fmtDate(x.date)}`).join(", ")}`);
  if (sd.finance) dates.push(`outstanding balances as at ${fmtDate(sd.finance)}`);
  f.p(`Sales and the production activity (bulk received, bottling/packing completed and transfers) are for ${period}. Production, stock and outstanding figures are current positions, each as of its own source date${dates.length ? `: ${dates.join("; ")}` : ""}. "Short" means by recorded stock; no physical count is claimed. A batch needing several materials is counted under each, so counts are not added. This reconciliation is an internal consistency check of the report, not an audit; it does not certify the ledgers.`);
  for (const t of E.freshnessNotes(E.sourceFreshness(doc))) f.note(t);
  for (const t of m.notices) f.note(t);
  if (checks.length) {
    f.p(`Internal reconciliation: ${fmtInt(checks.length - bad.length - skipped.length)} of ${fmtInt(checks.length)} reported figures were re-computed from the underlying rows and agree${skipped.length ? `; ${fmtInt(skipped.length)} could not be compared because the rows are incomplete` : ""}${bad.length ? `; ${fmtInt(bad.length)} differ, listed below` : ""}.`, bad.length ? { color: INK, bold: true } : {});
    if (bad.length) f.table({ cols: [{ h: "Figure" }, { h: "Reported", n: 1 }, { h: "Re-computed", n: 1 }, { h: "Result" }], rows: bad.map((c) => [`${c.area}: ${c.figure}`, c.reported, c.value, checkResult(c)]), widths: [190, 90, 90, 130], size: 7.4 });
  }

  // ---- header and footer on every page ----------------------------------------------------------------------------------------------------
  const total = f.pages.length;
  const interim = E.interimStatus(doc), banner = interim.interim ? interim.label : m.interim ? "Interim material position" : "";
  f.pages.forEach((pg, i) => {
    if (banner) pg.text(ML, 17, banner.toUpperCase(), { size: 7.4, color: "#8a3a1d", maxW: W });
    pg.text(ML, 28, `${ORG_NAME} · ${kd.title}`, { size: 7.4, color: ACC });
    pg.text(ML + W, 28, period, { size: 7.4, color: MUTE, align: "right" });
    pg.line(ML, 35, ML + W, 35, { color: RULE, lw: 0.5 });
    pg.line(ML, PH - 38, ML + W, PH - 38, { color: RULE, lw: 0.5 });
    pg.text(ML, PH - 26, footerText(exportedAt), { size: 7, color: MUTE, maxW: W - 90 });
    pg.text(ML + W, PH - 26, `Page ${i + 1} of ${total}`, { size: 7.6, color: INK, align: "right" });
  });
  const bytes = f.pdf.toBytes();
  // Page accounting for callers and tests: the report proper, and the annexures that follow it.
  bytes.meta = { pages: total, mainPages, annexurePages: total - mainPages };
  return bytes;
}

function salesBars(f, doc) {
  const s = managementView(doc).sales, t = M.salesTriple(doc, "sales");
  const amounts = [t.current?.amount, t.previous?.amount, t.prior?.amount];
  f.bars(s.bars.map((b, i) => ({ label: b.label, value: amounts[i] ?? null, text: b.value, color: i ? "#a9c4dc" : AREA.sales[2] })), { labelW: 150 });
  // a comparison without a figure has no bar, so it is said in words rather than left out
  const said = s.bars.filter((b, i) => amounts[i] == null).map((b) => `${b.label}: ${b.value.charAt(0).toLowerCase()}${b.value.slice(1)}`);
  if (said.length) f.note(`${said.join(". ")}.`);
}

function salesSection(f, doc, v, n) {
  const s = v.sales;
  if (!s.available) { f.p(s.note); return; }
  salesBars(f, doc);
  const notice = M.salesNotice(doc, { fmt: fmtDate });
  if (s.notes.length) for (const t of s.notes) f.p(t, { size: 8.4, color: INK, gapAfter: 3 });
  else if (notice) f.p(notice, { size: 8.4, color: INK, bold: true });
  if (s.evidence) f.note(s.evidence);
  const t = M.salesTriple(doc, "sales"), cur = t.current?.amount;
  const said = (x) => M.salesReading(doc, x).value || "not available", cmp = (label, x, i) => [label, x?.amount != null ? rs(x.amount) : said(x), x?.amount != null && cur != null ? M.fmtChange(M.pctChange(cur, x.amount)) || "not shown" : "—", s.sourced[i]];
  f.table({ cols: [{ h: "Measure" }, { h: "Amount", n: 1 }, { h: "This period against it", n: 1 }, { h: "Source evidence", n: 1 }], rows: [["This period", cur != null ? rs(cur) : said(t.current), "", s.sourced[0]], cmp(s.bars[1].label, t.previous, 1), cmp(s.bars[2].label, t.prior, 2),
    ...(s.toDate ? [[s.toDate.label, s.toDate.value, s.toDate.change ? `${s.toDate.change.text} on last year` : "—", "—"]] : [])], widths: [130, 110, 130, 140], size: 8.4 });
  const daily = doc.kind === "weekly" ? M.salesDaily(doc) : [];
  if (daily.length) {
    f.h2("Sales by day (all seven calendar days)");
    f.table({ keep: 99, cols: [{ h: "Day" }, { h: "Sales value", n: 1 }], rows: daily.map((x) => [fmtDate(x.from), x.reading === "AMOUNT" ? rs(x.amount) : x.text]), widths: [200, 200], size: 7.8 });
  }
  const terr = M.dataOf(doc, "sales_territory") ? M.rankRows(doc, "sales_territory") : null;
  if (s.held) f.p(s.held, { size: 8.4, color: INK });
  if (s.product) f.p(`Leading product: ${s.product.label}, ${s.product.value}${s.product.share ? ` (${s.product.share})` : ""}. Sales are observed, mapped billed amounts.`, { size: 8.4, color: INK, gapAfter: 3 });
  if (s.territory) f.p(`${s.territory.title}: ${s.territory.label}, ${s.territory.value}${s.territory.share ? ` (${s.territory.share})` : ""}.`, { size: 8.4, color: INK, gapAfter: 3 });
  if (s.unmapped) f.p(`Unmapped sales: ${s.unmapped.value}${s.unmapped.share ? ` (${s.unmapped.share})` : ""}${s.unmapped.causes.length ? `: ${s.unmapped.causes.map((c) => c.text).join(", ")}` : `; ${s.unmapped.why}`}. They are not counted as a territory.`, { size: 8.4, color: INK });
  if (s.territories.length) { f.h2(`Leading ${s.basis === "district" ? "districts" : "regions"} by share of sales`, { keep: 90 }); f.bars(territoryShareBars(s.territories, Math.min(n, doc.kind === "daily" ? 4 : 6)), { max: SHARE_SCALE.max }); }
  const rsn = M.unassignedReasons(doc);
  if (rsn.length) {
    const NAMES = { CLASSIFICATION_MISSING: "Debtor classification missing (draft debtor)", KYC_INCOMPLETE: "Debtor KYC incomplete", IDENTITY_UNMAPPED: "Customer identity not mapped to a debtor" };
    f.table({ cols: [{ h: "Why sales have no territory" }, { h: "Sales value", n: 1 }, { h: "Debtors / ledgers", n: 1 }], rows: rsn.map((r) => [NAMES[r.status] || r.reason || r.status, rs(r.value), r.ledgers === null ? "—" : fmtInt(r.ledgers)]), widths: [270, 120, 100], size: 7.8, maxLines: 3 });
  }
  const tc = terr?.totals?.cur;
  if (tc && (tc.billed != null || tc.customers != null)) f.tiles([tc.billed != null && { label: "SKU units billed", value: fmtPkg(tc.billed), sub: tc.actual != null ? `${fmtPkg(tc.actual)} actual SKU units` : "" }, tc.customers != null && { label: "Purchasing customers", value: fmtInt(tc.customers) }]);
}

function productionSection(f, doc, v, pnoun) {
  const p = v.production;
  if (!p.available) { f.p(p.note); return; }
  if (p.active) {
    f.p(`${fmtInt(p.active.total)} active ${p.active.total === 1 ? "batch" : "batches"}${p.active.read ? `, position at ${p.active.read}` : ""}.`, { size: 10, color: INK, bold: true });
    f.h2(`Active batches by stage${p.active.read ? ` — as read ${p.active.read}` : ""}`, { keep: 60 });
    f.stack(p.active.stages.map((x) => ({ label: x.label, n: x.n, color: M.STAGE_HEX[x.state] })));
  } else f.p("The active pipeline is not available.");
  f.h2(`Activity recorded during ${pnoun}`, { keep: 70 });
  f.table({ keep: 99, cols: [{ h: "Activity" }, { h: "Recorded", n: 1 }], rows: [[PACKED_LABEL, p.packedLine], ["Transferred to FG stores", p.transferredLine], ["Bulk received", p.received]], widths: [250, 250], size: 8, maxLines: 3 });
  f.note(ACTIVITY_BASIS);
  for (const t of [...p.notes, p.activityWhy]) if (t) f.note(t);
  if (p.plan) { f.h2(`${p.plan.month} plan`, { keep: 60 }); f.table({ keep: 99, cols: [{ h: "Applied batches", n: 1 }, { h: p.plan.cutoff ? `Commenced by ${p.plan.cutoff}` : "Commenced", n: 1 }, { h: "With a recorded receipt", n: 1 }], rows: [[fmtInt(p.plan.applied), fmtInt(p.plan.commenced), p.plan.withReceipt == null ? "not available" : fmtInt(p.plan.withReceipt)]], widths: [150, 150, 150], size: 8 }); f.note("Commenced is from the commencement log. A recorded receipt is not completion."); }
}

// compact: daily and weekly show fewer rows; Annexure A always holds every shortage.
function materialsSection(f, doc, m, compact, tight = false) {
  const top = compact ? (tight ? 3 : 4) : 6, sv = m.stockValue, cnt = (x) => (x === null || x === undefined ? "—" : fmtInt(x));
  if (sv) {
    f.p(`${sv.total} of materials stock, valued at known rates.`, { size: 10, color: INK, bold: true });
    if (sv.classes.length && sv.classes.every((c) => c.share !== null)) f.valueBar(sv.classes.map((c) => ({ n: c.share, color: VALUE_TONE[c.code] })));
    if (sv.classes.length) f.table({ keep: 99, cols: [{ h: "Class" }, { h: "Stock value", n: 1 }, { h: "Share", n: 1 }], swatch: sv.classes.map((c) => VALUE_TONE[c.code]), rows: sv.classes.map((c) => [c.name, c.value, c.share === null ? "—" : fmtPct(c.share * 100)]), widths: [240, 130, 90], size: 8 });
    f.note(sv.note);
  } else f.p(m.stockWhy);
  if (m.interimText) f.p(m.interimText, { size: 8.6, color: "#8a3a1d", bold: true });
  if (m.state === "D") { f.p(m.headline, { size: 10, color: INK, bold: true }); f.p([m.lastAssessed, m.why].filter(Boolean).join(" ")); }
  else {
    f.p(`${m.headline}${m.dateLabel ? ` (${m.dateLabel})` : ""}${/\.$/.test(m.headline) && !m.dateLabel ? "" : "."}`, { size: 10, color: INK, bold: true });
    if (m.short.total) {
      f.note(m.access === "FULL" ? `${SHORTAGE_BASIS} ${QUANTITY_BASIS}` : SHORTAGE_BASIS);
      f.table({ keep: 99, cols: [{ h: "RM and PM shortages" }, { h: "Materials short", n: 1 }, { h: "In ongoing production", n: 1 }, { h: "Stock below a batch’s need", n: 1 }, { h: "Only shared demand", n: 1 }], rows: m.critical.map((c) => [`${c.label} (${c.kind})`, cnt(c.short), cnt(c.inProduction), cnt(c.belowNeed), cnt(c.sharedOnly)]), widths: [125, 75, 95, 125, 95], size: 7.8 });
      const full = m.access === "FULL";
      for (const c of m.critical) if (c.rows.length) {
        f.h2(`Priority ${c.kind} Shortages: ${fmtInt(c.short)} ${c.kind} short in total${c.short > top ? ` (first ${top} shown; all in Annexure A)` : ""}`, { keep: 80 });
        f.table({ cols: [{ h: "Material" }, { h: "Batches affected", n: 1 }, { h: "In production", n: 1 }, ...(full ? [{ h: "Short quantity", n: 1 }] : []), { h: "Cause", n: 1 }], rows: c.rows.slice(0, top).map((r) => [r.name, cnt(r.batches), cnt(r.inProcess), ...(full ? [r.short] : []), r.cause || "—"]), widths: full ? [190, 75, 70, 90, 80] : [260, 80, 80, 85], size: 8 });
      }
    }
    if (m.note) f.note(m.note);
    if (m.notAssessedCount) f.p(`${m.notAssessedText} See Annexures A and C.`, { size: 8.4, color: INK });
    if (m.access === "FULL" && m.short.total) {
      f.h2("Cover by approved indents", { keep: 80 });
      f.table({ keep: 99, cols: [{ h: "Cover" }, { h: "RM", n: 1 }, { h: "PM", n: 1 }, { h: "Total", n: 1 }],
        rows: m.coverage.map((c) => { const key = { FULL: "full", PART: "part", NONE: "none", NOT_ASSESSED: "coverage_not_assessed" }[c.code]; return [COVERAGE_LABEL[c.code], fmtInt(m.byClass[0][key]), fmtInt(m.byClass[1][key]), fmtInt(c.n)]; }),
        total: ["Materials short", fmtInt(m.short.rm), fmtInt(m.short.pm), fmtInt(m.short.total)], widths: [240, 80, 80, 80], size: 7.8 });
      const x = m.indentValue, fu = m.further;
      f.p(["A covered material is still short: indent approval does not confirm ordering or receipt.", x ? `Outstanding indent value ${x.known}: approved indents not recorded as received.${x.olderValue ? ` ${x.older} was approved over 180 days ago.` : ""}${x.withoutValue ? ` ${fmtInt(x.withoutValue)} of ${fmtInt(x.lines)} lines have no value yet.` : ""}` : "",
        !fu ? "" : !fu.available ? fu.note : `Further indents needed for ${fu.month} (whole month’s plan, separate from the queue): ${fmtInt(fu.rm)} RM and ${fmtInt(fu.pm)} PM items.${fu.provisional ? " Includes provisional requirements." : ""}`].filter(Boolean).join(" "), { size: 8, color: INK });
    }
  }
  if (!compact) for (const t of m.stale) f.p(t, { size: 8, color: "#8a3a1d" });
  if (m.indirect) f.p(`IND shortages after stock and open indents: ${fmtInt(m.indirect.count)}. First: ${m.indirect.name}${m.indirect.qty ? `, ${m.indirect.qty}` : ""}.`, { size: 8.4, color: INK });
  f.note(INDIRECT_BASIS);
  indirectSection(f, doc, compact);
}

// Indirect materials keep their requirement readings and qualifications on the materials page: the server's own ranking, never recalculated.
function indirectSection(f, doc, compact) {
  const pv = E.priorityView(doc, compact ? 3 : 5);
  if (!pv) return;
  const iv = pv.indView;
  if (iv) {
    f.h2(`Indirect Materials & Utilities (IND)${iv.complete ? "" : ` — top ${fmtInt(iv.shown)} of ${fmtInt(iv.ranked)}`}`, { keep: 70 });
    f.note(`${iv.headline}${iv.note ? ` ${iv.note}` : ""}${compact && iv.items.length ? ` Leading: ${iv.items.map((i) => (i.restricted ? i.name : `${i.name} ${fmtQty(i.net)} ${i.uom}`)).join("; ")}.` : ""}`);
    if (iv.items.length && !compact && iv.items.some((i) => i.restricted)) f.table({ cols: [{ h: "Item" }, { h: "In stock", n: 1 }, { h: "Basis" }], rows: iv.items.map((i) => [i.name, i.stock === null ? "—" : `${fmtQty(i.stock)}${i.uom ? ` ${i.uom}` : ""}`, i.provisional ? "Early indication" : "Established"]), widths: [280, 110, 110], size: 7.6, maxLines: 2 });
    else if (iv.items.length && !compact) f.table({ cols: [{ h: "Item" }, { h: "Still needed", n: 1 }, { h: "In stock", n: 1 }, { h: "Outstanding indents", n: 1 }, { h: "Basis" }], rows: iv.items.map((i) => [i.name, `${fmtQty(i.net)}${i.uom ? ` ${i.uom}` : ""}`, i.stock === null ? "—" : fmtQty(i.stock), i.open === null ? "—" : fmtQty(i.open), i.provisional ? "Early indication" : "Established"]), widths: [190, 80, 60, 90, 80], size: 7.6, maxLines: 2 });
  } else if (pv.ind) f.note(`Indirect Materials & Utilities: ${pv.indHead}. ${pv.ind}`);
}

function procurementSection(f, doc) {
  const proc = M.procurementVm(doc);
  if (!proc?.rows?.length) return;
  const top = proc.rows.filter((x) => x.amount != null).sort((a, b) => b.amount - a.amount).slice(0, 2);
  f.h2(`Significant procurement in the period — selected ${top.length} of ${fmtInt(proc.count)} items`, { keep: 80 });
  if (proc.total != null) f.p(`Observed purchase vouchers in the period total ${rs(proc.total)}.`, { size: 8, color: INK, gapAfter: 3 });
  f.table({ cols: [{ h: "Item" }, { h: "Last voucher" }, { h: "Observed amount", n: 1 }], rows: top.map((x) => [x.name, x.last ? fmtDate(x.last) : "—", rs(x.amount)]), widths: [270, 110, 110], size: 7.8, maxLines: 2 });
}

function finishedSection(f, doc, v) {
  const compact = doc.kind !== "monthly";
  const g = v.fg;
  if (!g.available) { f.p(g.note); return; }
  f.p(`Stock value ${g.value}${g.asOf ? ` as at ${g.asOf}` : ""}.`, { size: 9, color: INK });
  const gd = g.godowns, p = g.priority, shown = compact ? 5 : 8;
  if (gd) {
    const tone = gd.rows.map((r) => FG_TONE[r.code] || "#a7b6ba"), bar = gd.rows.every((r) => r.share !== null);
    if (bar) f.valueBar(gd.rows.map((r, i) => ({ n: r.share, color: tone[i] })));
    f.table({ keep: 99, cols: [{ h: "Godown" }, { h: "Stock value", n: 1 }, { h: "Share", n: 1 }], swatch: bar ? tone : null, rows: gd.rows.map((r) => [r.name, r.value, r.share === null ? "—" : fmtPct(r.share * 100)]), widths: [260, 130, 90], size: 8 });
    if (gd.gap) f.note(gd.gap);
  }
  if (!p) f.note(FG_NO_PRIORITY);
  else {
    f.h2(`Priority SKU Shortages: ${fmtInt(p.out)} SKUs out of stock, ${fmtInt(p.low)} low`, { keep: 90 });
    if (p.rows.length) f.table({ cols: [{ h: "SKU" }, { h: "Market" }, { h: "In stock", n: 1 }, { h: "Monthly demand", n: 1 }, { h: "MOS", n: 1 }, { h: "Short of one month", n: 1 }], rows: p.rows.slice(0, shown).map((r) => [r.name, r.market || "All", r.stockText, r.demandText, r.mosText, r.gapText]), widths: [185, 75, 55, 80, 45, 90], size: 7.8, maxLines: 2 });
    f.note([p.rows.length ? `In packs, largest shortfall first.${p.positions > shown ? ` The first ${Math.min(shown, p.rows.length)} of ${fmtInt(p.positions)} are shown; one SKU can be short in both markets.` : ""}` : "", p.apart, FG_SHORTAGE_BASIS].filter(Boolean).join(" "));
  }
  const cov = M.fgCoverage(doc);
  if (cov && compact) { if (!p) f.p(`All godowns together: ${fmtInt(g.zero)} SKUs with no stock, ${fmtInt(g.below1)} SKUs under one month of cover.${g.negative ? ` Negative stock: ${fmtInt(g.negative)} SKUs.` : ""}`, { size: 8.4, color: INK }); }
  else if (cov) { f.h2("Stock cover, all godowns together, with or without demand", { keep: 110 }); f.bars(cov.rows.filter((r) => r.skus !== null).map((r) => ({ label: r.label, value: r.skus, text: `${fmtInt(r.skus)} SKUs`, color: r.tone === "grey" ? "#a7b6ba" : AREA.fg[2] })), { labelW: 170 }); }
  if (g.high) f.p(`Stock cover over 6 months: ${fmtInt(g.high.skus)} SKUs${g.high.value ? `, ${g.high.value}` : ""}. It is not a finding that the stock is obsolete or unusable. These readings count distinct SKUs, not SKU–godown combinations.`, { size: 8.4, color: INK });
  const fo = M.fgOrigin(doc);
  if (fo && fo.traded !== null) f.p(`Held traded stock ${inrWords(fo.traded)}, included in the stock value. No manufacturing cover applies.`, { size: 8.4, color: INK });
}

function financeSection(f, doc, fin) {
  if (!fin.available) { f.p(fin.note); return; }
  const po = fin.position;
  f.table({ keep: 99, cols: [{ h: "Net payables", n: 1 }, { h: "Net receivables", n: 1 }, { h: "Receivables to payables", n: 1 }, { h: "Difference", n: 1 }], rows: [[money(po.payables), money(po.receivables), po.coverage ?? "not shown", po.text || "not available"]], widths: [100, 110, 120, 180], size: 8.4 });
  f.note(`${po.why ? `${po.why} ` : ""}This compares two recorded balances. It does not measure cash or the ability to pay.`);
  f.table({ keep: 99, cols: [{ h: "Balance" }, { h: "Net balance", n: 1 }, { h: "Older than 90 days", n: 1 }, { h: "As % of net balance", n: 1 }], rows: fin.groups.map((x) => [x.kind, x.total, x.over ?? "not available", x.share ?? "—"]), widths: [170, 110, 120, 90], size: 8 });
  for (const x of fin.groups) if (x.note) f.note(`${x.kind}: ${x.note}`);
  const fv = M.financeVm(doc), bl = fv?.bounds?.length ? M.bandLabels(fv.bounds) : [];
  if (doc.kind === "monthly" && bl.length && fv.groups.every((x) => x.buckets?.length === bl.length)) {
    f.h2("Ageing of outstanding balances (days from the bill date)", { keep: 90 });
    f.table({ keep: 99, cols: [{ h: "Age in days" }, ...fv.groups.map((x) => ({ h: x.label, n: 1 }))], rows: bl.map((b, i) => [b, ...fv.groups.map((x) => (x.buckets[i] === null ? "—" : rs(x.buckets[i])))]), size: 7.8 });
  }
  f.note(`${fin.asOf ? `Balances as at ${fin.asOf}. ` : ""}Age is measured from the bill date; the bill date is not a payment due date. This is a statement of exposure by age, not a payment or collection recommendation.`);
}

// ---- Annexure A: every shortage in the shared order, with its cause and, for a reader with procurement access, its quantities and indent cover; then the materials not assessed. ----
function annexureA(f, m) {
  if (m.state === "D" || (!m.rows.length && !m.notAssessedCount)) return;
  f.h1("A", "Annexure A — RM and PM shortages: every material short for the batch queue", { page: true });
  const cnt = (x) => (x === null || x === undefined ? "—" : fmtInt(x));
  if (m.rows.length) f.note(m.access === "FULL" ? `${SHORTAGE_BASIS} ${QUANTITY_BASIS}` : SHORTAGE_BASIS);
  if (!m.listComplete) f.note("The server supplied part of the list only, so the lists below are not complete.");
  for (const c of m.critical) if (c.rows.length) {
    f.h2(`${c.label} (${c.kind}): ${fmtInt(c.short)} short, in priority order`, { keep: 70 });
    if (m.access === "FULL") f.table({ cols: [{ h: "Material" }, { h: "Batches", n: 1 }, { h: "In production", n: 1 }, { h: "Below need / shared", n: 1 }, { h: "Short quantity", n: 1 }, { h: "In stock", n: 1 }, { h: "Approved indents", n: 1 }, { h: "Not covered by indents", n: 1 }, { h: "Indent cover" }],
      rows: c.rows.map((r) => [r.name, cnt(r.batches), cnt(r.inProcess), `${cnt(r.ownNeed)} / ${cnt(r.competing)}`, r.short, r.stock, r.indent, r.uncovered, r.coverage === "NOT_ASSESSED" ? `Not assessed: ${r.reason}` : { FULL: "Full", PART: "Part", NONE: "None" }[r.coverage] || "—"]), widths: [122, 40, 50, 52, 60, 52, 48, 58, 44], size: 7, maxLines: 4 });
    else f.table({ cols: [{ h: "Material" }, { h: "Batches short", n: 1 }, { h: "In production", n: 1 }, { h: "Below need / shared", n: 1 }, { h: "Cause" }], rows: c.rows.map((r) => [r.name, cnt(r.batches), cnt(r.inProcess), `${cnt(r.ownNeed)} / ${cnt(r.competing)}`, r.cause || "—"]), widths: [220, 70, 70, 80, 70], size: 7.6 });
  }
  if (m.notAssessedCount) {
    f.h2(`Materials not assessed: ${fmtInt(m.notAssessedCount)}`, { keep: 70 });
    f.table({ cols: [{ h: "Material" }, { h: "Class" }, { h: "Batches", n: 1 }, { h: "Cause" }], rows: m.notAssessed.flatMap((g) => g.materials.map((x) => [x.name, matClass(x), fmtInt(x.batches), g.cause])), widths: [190, 60, 50, 200], size: 7.6 });
  }
}

// ---- Annexure B: leading territories, products and SKUs, and sales source coverage ---------------------------------------------------------------
function annexureB(f, doc, noun) {
  const n = TOPN[doc.kind] || 8;
  const sched = [["sales_territory", "territories", "Territory"], ["sales_products", "products", "Product"], ["sales_skus", "SKUs", "SKU"]].filter(([key]) => M.dataOf(doc, key));
  if (!sched.length) return;
  f.gap(10);
  f.h1("B", "Annexure B — Leading territories, products and SKUs", { min: 160 });
  for (const [key, label, head] of sched) {
    const r = M.rankRows(doc, key), listRows = key === "sales_territory" ? r.rows.filter((x) => !M.isUnmapped(x)) : r.rows;
    if (!listRows.length) continue;
    const top = M.topByCurrent(listRows, n), q = (x, fld) => fmtPkg(x.pk.cur?.[fld] ?? null), mv = (g) => (g == null ? "—" : `${g > 0 ? "+" : ""}${fmtPct(g)}`);
    f.h2(`Leading ${label} by sales value — selected ${top.length} of ${fmtInt(key === "sales_territory" ? listRows.length : r.total ?? r.rows.length)}${key === "sales_territory" ? " assigned territories" : ""}`, { keep: 80 });
    f.table({ cols: [{ h: head }, { h: "Sales value", n: 1 }, { h: "Share", n: 1 }, { h: "SKU units billed", n: 1 }, { h: "Actual SKU units", n: 1 }, { h: `vs previous ${noun}`, n: 1 }, { h: "vs last year", n: 1 }],
      rows: top.map((x) => [x.label, rs(x.current), x.share == null ? "—" : fmtPct(x.share), q(x, "billed"), q(x, "actual"), mv(x.gPre), mv(x.gYa)]), widths: [134, 82, 40, 62, 62, 60, 50], size: 7.6, maxLines: 2 });
  }
  f.note("SKU units billed are the packs invoiced; actual SKU units are the packs supplied, and the two can differ. Both are counts of packs, not weight or volume. Distinct purchasing customers are the server's count for the whole scope and are not added across rows. Schedules show the leading entries only; the complete lists remain in the report on screen.");
  if (M.dataOf(doc, "sales_products")) {
    const pr = M.rankRows(doc, "sales_products").rows.filter((x) => x.dPre != null && x.dPre !== 0), up = pr.filter((x) => x.dPre > 0).sort((a, b) => b.dPre - a.dPre).slice(0, 3), dn = pr.filter((x) => x.dPre < 0).sort((a, b) => a.dPre - b.dPre).slice(0, 3);
    if (up.length || dn.length) {
      const sg = (x) => `${x.dPre > 0 ? "+" : "−"}${rs(Math.abs(x.dPre))}`;
      f.h2(`Significant movements against the previous ${noun} (products reported)`, { keep: 80 });
      f.table({ cols: [{ h: "Largest increases" }, { h: "Change", n: 1 }, { h: "Largest decreases" }, { h: "Change", n: 1 }], rows: Array.from({ length: Math.max(up.length, dn.length) }, (_, i) => [up[i]?.label ?? "", up[i] ? sg(up[i]) : "", dn[i]?.label ?? "", dn[i] ? sg(dn[i]) : ""]), widths: [160, 90, 160, 90], size: 7.6, maxLines: 2 });
    }
  }
  const cvs = doc.kind === "monthly" ? M.salesCoverageSummary(doc) : null, cvd = doc.kind !== "monthly" ? M.salesCoverageDays(doc) : null;
  if (cvs?.observedDays) { f.h2("Sales source coverage for the month (raw against mapped rows)", { keep: 80 }); f.table({ keep: 99, cols: [{ h: "Reading" }, { h: "Value", n: 1 }], rows: [["Days with raw and mapped counts", fmtInt(cvs.observedDays)], ["Raw rows", fmtInt(cvs.raw)], ["Mapped rows", fmtInt(cvs.mapped)], ["Days where mapped differs from raw", fmtInt(cvs.differingDays)]], widths: [300, 120], size: 7.8 }); }
  if (cvd?.rows.length) { f.h2("Sales source coverage for the period (raw against mapped rows)", { keep: 80 }); f.table({ cols: [{ h: "Date" }, { h: "Raw rows", n: 1 }, { h: "Mapped rows", n: 1 }, { h: "Reading" }], rows: cvd.rows.map((r) => [fmtDate(r.date), r.raw === null ? "—" : fmtInt(r.raw), r.mapped === null ? "—" : fmtInt(r.mapped), r.reading]), widths: [110, 70, 80, 230], size: 7.6, maxLines: 2 }); }
  const ru = M.rawUnmapped(doc);
  if (ru && ru.unmapped) { f.h2("Raw sales rows that are not mapped", { keep: 80 }); f.p(`${fmtInt(ru.unmapped)} of ${fmtInt(ru.rows)} raw rows are not mapped to a product or godown.`, { size: 8, color: INK }); f.table({ cols: [{ h: "Cause" }, { h: "Raw rows", n: 1 }, { h: "Sales value", n: 1 }], rows: ru.causes.map((c) => [c.label, c.rows === null ? "—" : fmtInt(c.rows), c.value === null ? "—" : rs(c.value)]), total: ["Not mapped", fmtInt(ru.unmapped), rs(ru.value)], widths: [270, 70, 100], size: 7.8, maxLines: 2 }); }
}

// ---- Annexure C: records to correct, grouped by cause and action, with the batch numbers under each group ------------------------------------------
function annexureC(f, doc, m) {
  const ev = E.independentEvidence(doc), ex = ev.status === "OK" ? E.requirementExceptions(ev, doc) || [] : [];
  const groups = m.notAssessed || [], rec = E.splitRecords(E.priorityView(doc, 1)?.records, m);
  if (!ex.length && !groups.length && !rec.defects.length && !rec.other.length && !rec.repeated) return;
  f.gap(10);
  f.h1("C", "Annexure C — Records to correct and other checks", { min: 160 });
  const recordTable = (rows, last) => f.table({ cols: [{ h: "Raw Material" }, { h: "Unit" }, { h: "Batches not yet started", n: 1 }, { h: last }], rows: rows.map((r) => [r.name, r.uom || "—", r.batches === null ? "—" : fmtInt(r.batches), r.label]), widths: [190, 40, 90, 180], size: 7.6, maxLines: 3 });
  for (const g of groups) {
    f.h2(`${g.cause} (${fmtInt(g.materials.length)}) — ${g.action}`, { keep: 60 });
    f.table({ cols: [{ h: "Material" }, { h: "Class" }, { h: "Batches affected", n: 1 }], rows: g.materials.map((x) => [x.name, matClass(x), fmtInt(x.batches)]), widths: [300, 100, 100], size: 7.6 });
  }
  if (rec.defects.length) { f.h2("Further raw-material stock records to correct (batches not yet started)", { keep: 60 }); recordTable(rec.defects, "Stock-record issue"); }
  if (rec.other.length) { f.h2("Other raw-material checks, not record defects (batches not yet started)", { keep: 60 }); recordTable(rec.other, "Reading"); }
  if (rec.repeated) f.note(`${fmtInt(rec.repeated)} raw-material ${rec.repeated === 1 ? "entry" : "entries"} of the batches-not-yet-started check ${rec.repeated === 1 ? "is" : "are"} not repeated here: the same materials appear above or in section 3 and Annexure A, which count the whole batch queue.`);
  if (ex.length) {
    f.h2("Material requirement exceptions (all active batches)", { keep: 60 });
    f.p(`${E.exceptionSummary(ex)} These are record exceptions, not shortages, and not-applicable is never assumed.`, { size: 8, color: INK });
    const by = new Map();
    for (const r of ex) { const k = `${r.reason}\u0000${r.action}`; by.set(k, [...(by.get(k) || []), r]); }
    for (const list of [...by.values()].sort((a, b) => b.length - a.length)) {
      f.p(`${list[0].reason} (${fmtInt(list.length)} ${list.length === 1 ? "batch" : "batches"}). ${list[0].action}`, { size: 8, color: INK, bold: true, gapAfter: 2 });
      const products = new Map();
      for (const r of list) products.set(r.product, [...(products.get(r.product) || []), r.batch]);
      f.table({ cols: [{ h: "Product" }, { h: "Batch numbers" }], rows: [...products].map(([name, b]) => [name, b.join(", ")]), widths: [190, 310], size: 7.4, maxLines: 40 });
    }
  }
}

