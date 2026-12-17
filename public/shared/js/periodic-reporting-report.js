// Periodic Management Reporting — the A4 management report (PDF).
// A concise, designed management report built entirely as vector graphics and text: headline tiles, charts, short narratives and selected schedules.
// It is not an extract: exhaustive evidence stays in the on-screen report. The only arithmetic here is adding or counting rows already in the document,
// used for an internal reconciliation that is reported as a short note (and any difference), never as pages of assertions.
import { PdfDoc, textWidth, fitText } from "./periodic-reporting-pdf.js?v=20261217-pr10";
import * as M from "./periodic-reporting-model.js?v=20261217-pr10";
import { KINDS, fmtDate, fmtDateShort, fmtInstant, fmtInt, fmtQty, fmtPkg, fmtPct, fmtInrFull, periodLabel } from "./periodic-reporting-contract.js?v=20261217-pr10";
import { briefingCards, briefingDate, longDate, ORG_NAME, narrative, inrWords, pipelineTable, coverageText, materialsMatrix, priorityMaterialLine, criticalLine } from "./periodic-reporting-brief.js?v=20261217-pr10";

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
  h1(num, title, { page = false } = {}) {
    if (page && this.y > TOP + 1) this.newPage(); else this.need(46);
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
Flow.prototype.bars = function (rows, { labelW = 150, color = ACC, h = 15 } = {}) {
  const list = rows.filter((r) => r.value !== null && r.value !== undefined && !Number.isNaN(Number(r.value)));
  if (!list.length) return;
  const max = Math.max(...list.map((r) => Math.abs(r.value)), 1e-9), tw = 112, bw = W - labelW - tw - 8;
  this.need(list.length * h + 4);
  list.forEach((r) => {
    this.pg.text(ML, this.y + 10, r.label, { size: 7.9, color: INK, maxW: labelW - 8 });
    this.pg.rect(ML + labelW, this.y + 3, bw, 8, { fill: ZEBRA });
    const w = Math.max(r.value > 0 ? 1.2 : 0, (Math.abs(r.value) / max) * bw);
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
  list.forEach((s, i) => { const w = (s.n / tot) * W; this.pg.rect(x, this.y, Math.max(w - (i < list.length - 1 ? 1 : 0), 0.8), 13, { fill: PAL[i % PAL.length] }); x += w; });
  this.y += 20;
  let lx = ML;
  for (const [i, s] of list.entries()) {
    const t = `${s.label}  ${fmtInt(s.n)}`, tw = textWidth(t, 7.2) + 20;
    if (lx + tw > ML + W) { lx = ML; this.y += 11; this.need(12); }
    this.pg.rect(lx, this.y + 1, 6, 6, { fill: PAL[i % PAL.length] });
    this.pg.text(lx + 10, this.y + 7, t, { size: 7.2, color: INK });
    lx += tw + 6;
  }
  this.y += 16;
};
Flow.prototype.note = function (text) { this.p(text, { size: 7.4, color: MUTE, gapAfter: 5 }); };

// ---- the reconciliation, kept as an internal control: every figure is re-computed from the document's own rows -------------------------------------
function reconcile(doc, annexures) {
  const checks = [], ref = () => "supporting rows", noun = { daily: "day", weekly: "week", monthly: "month" }[doc.kind];
  const t = M.salesTriple(doc, "sales"), ps = M.prodSummary(doc, "production_summary"), pv = M.pipelineVm(doc), cv = M.constraintsVm(doc), pw = M.productionView(doc), sh = M.shortageInsight(doc), be = M.blockerEvidence(doc), mc = M.materialsByCategory(doc);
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
      if (mx.rmAssessed) { const n = act.filter((x) => M.gateOf(x).rm).length; checks.push({ area: "Production", figure: "RM-blocked active batches", reported: fmtInt(mx.rm), basis: `Distinct active batches whose raw-material gate is blocked (${ref("annex-pipeline")})`, value: fmtInt(n), diff: n - mx.rm }); }
      if (mx.pmAssessed) { const n = act.filter((x) => M.gateOf(x).pm).length; checks.push({ area: "Production", figure: "PM-blocked active batches", reported: fmtInt(mx.pm), basis: `Distinct active batches whose packing-material gate is blocked (${ref("annex-pipeline")})`, value: fmtInt(n), diff: n - mx.pm }); }
      if (mx.rmAssessed && mx.pmAssessed) { const n = act.filter((x) => M.gateOf(x).rm || M.gateOf(x).pm).length; checks.push({ area: "Production", figure: "Active batches blocked by RM or PM (unique)", reported: fmtInt(mx.either), basis: `Distinct batches blocked by either gate; a batch blocked by both is counted once (${ref("annex-pipeline")})`, value: fmtInt(n), diff: n - mx.either }); }
    }
  }
  if (fg && cov) {
      if (s.skus != null && cov.sum !== null) checks.push({ area: "Finished goods", figure: "SKUs in the seven cover statuses", reported: fmtInt(s.skus), basis: "Sum of the seven mutually exclusive statuses", value: fmtInt(cov.sum), diff: cov.sum - s.skus });
      if (s.stock_value?.overall != null && cov.valueSum !== null) checks.push({ area: "Finished goods", figure: "Stock value across the seven statuses", reported: rs(s.stock_value.overall), basis: "Sum of the stock value of each status", value: rs(cov.valueSum), diff: paise(cov.valueSum) - paise(s.stock_value.overall), money: true });
  }
  if (be) {
      const an = annexures.find((a) => a.id === "annex-blockers");
      if (an && be.traceComplete) for (const k of ["RM", "PM"]) {
        const c = be.cats[k]; if (!c || c.lines === null) continue;
        const rr = be.rows.filter((r) => (r.kind === "PM" ? "PM" : "RM") === k), keys = new Set(rr.map((r) => `${r.product_id}|${r.batch_number}`));
        checks.push({ area: "Materials", figure: `${k} blocker lines`, reported: fmtInt(c.lines), basis: `Trace rows of kind ${k} (${ref("annex-blockers")})`, value: fmtInt(rr.length), diff: rr.length - c.lines });
        if (c.explained !== null) checks.push({ area: "Materials", figure: `${k} batches with a named blocker`, reported: fmtInt(c.explained), basis: `Distinct product and batch pairs among ${k} trace rows (${ref("annex-blockers")})`, value: fmtInt(keys.size), diff: keys.size - c.explained });
        for (const x of c.items.slice(0, 3)) { if (x.id === null || x.batches === null) continue; const n = new Set(rr.filter((r) => r.material_id === x.id).map((r) => `${r.product_id}|${r.batch_number}`)).size; checks.push({ area: "Materials", figure: `${k} batches blocked by ${x.name}`, reported: fmtInt(x.batches), basis: `Distinct batches in trace rows for this material (${ref("annex-blockers")})`, value: fmtInt(n), diff: n - x.batches }); }
      }
  }
  if (mc) {
      if (mc.valueSum !== null && mc.value !== null) checks.push({ area: "Materials", figure: "Stock value across categories", reported: rs(mc.value), basis: "Sum of the stock value of RM, PM, IND and unclassified", value: rs(mc.valueSum), diff: paise(mc.valueSum) - paise(mc.value) });
  }
    if (cv.matrix && cv.complete) {
      const n = cv.matrix.PHYSICAL_SHORTAGE.RM + cv.matrix.PHYSICAL_SHORTAGE.PM, c = cv.rows.filter((r) => r.assessment === "PHYSICAL_SHORTAGE").length;
      checks.push({ area: "Materials", figure: "Physical shortage lines", reported: fmtInt(n), basis: `Rows assessed Physical shortage (${ref("annex-constraints")})`, value: fmtInt(c), diff: c - n });
      const an = annexures.find((a) => a.id === "annex-constraints");
      if (an && sh) { const ai = an.cols.findIndex((x) => x.h === "Assessment"), pi = an.cols.findIndex((x) => x.h === "Product"), bi = an.cols.findIndex((x) => x.h === "Batch"); const set = new Set((an.rowKeys || []).filter((k, i) => an.rows[i][ai] === "Physical shortage")); checks.push({ area: "Materials", figure: "Distinct batches with a physical shortage", reported: fmtInt(sh.batches), basis: `Distinct canonical batch (product id and batch number) among shortage rows (${ref("annex-constraints")})`, value: fmtInt(set.size), diff: set.size - sh.batches }); }
    }
  return checks;
}
const checkResult = (c) => (c.skip ? c.skip : (c.money ? c.diff === 0 : Math.abs(c.diff) < 1e-6) ? "Agrees" : `Differs by ${c.money ? fmtInrFull(Math.abs(c.diff) / 100) : fmtPkg(Math.abs(c.diff))}`);

const TOPN = { daily: 6, weekly: 8, monthly: 10 };

export function buildReportPdf({ doc, annexures = [], onStep }) {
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
  f.y += 86;

  const sT = M.dataOf(doc, "sales") ? M.salesTriple(doc, "sales") : null, mxAll = M.productionView(doc), mx = mxAll.matrix && mxAll.known ? mxAll.matrix : null;
  const fgv = M.dataOf(doc, "finished_goods") ? M.inventoryVm(doc, "finished_goods") : null, matv = M.dataOf(doc, "materials") ? M.inventoryVm(doc, "materials") : null;
  const fin = M.dataOf(doc, "finance") ? M.financeVm(doc) : null, grp = (key) => fin?.groups?.find((g) => g.key === key || new RegExp(key, "i").test(g.label || ""));
  const pay = grp("payable"), rec = grp("receivable");
  f.h2("Headline figures", { keep: 120 });
  f.tiles([
    sT?.current?.amount != null && { label: `Sales for ${pnoun}`, value: inrWords(sT.current.amount), sub: "observed, mapped billed amounts" },
    mx && { label: "Active batches in production", value: fmtInt(mx.total), sub: mx.rmAssessed && mx.pmAssessed ? `${fmtInt(mx.either)} blocked by RM or PM` : "material gates partly assessed", warn: mx.rmAssessed && mx.pmAssessed && mx.either > 0 },
    fgv?.scope?.stock_value?.overall != null && { label: "Finished goods stock value", value: inrWords(fgv.scope.stock_value.overall), sub: fgv.scope.skus != null ? `${fmtInt(fgv.scope.skus)} SKUs` : "" },
    matv?.scope?.known_value != null && { label: "Materials stock value", value: inrWords(matv.scope.known_value), sub: "at known rates" },
    pay && { label: "Payables outstanding", value: inrWords(pay.total), sub: fin.asOf ? `as at ${fmtDate(fin.asOf)}` : "" },
    rec && { label: "Receivables outstanding", value: inrWords(rec.total), sub: fin.asOf ? `as at ${fmtDate(fin.asOf)}` : "" },
  ]);
  const pts = cards.filter((c) => c.marker?.text).map((c) => [c.title, c.marker.text]);
  if (pts.length) {
    f.h2("Position at a glance", { keep: 80 });
    for (const [t, x] of pts) f.bullet(`${t}: ${x}`);
    f.gap(4);
  }
  // ---- 1. sales ---------------------------------------------------------------------------------------------------------------------
  f.h1("1", "Sales Performance");
  if (!sT) f.p("Sales figures are not available for this report.");
  else {
    if (nar.sales) f.p(nar.sales, { size: 8.4, color: INK, gapAfter: 6 });
    const span = (o) => (o?.from && o?.to ? (o.from === o.to ? fmtDate(o.to) : `${fmtDate(o.from)} to ${fmtDate(o.to)}`) : "—");
    const terrR = M.dataOf(doc, "sales_territory") ? M.rankRows(doc, "sales_territory") : null, tot = terrR?.totals;
    f.tiles([
      { label: `Sales value, ${pnoun}`, value: rs(sT.current?.amount) },
      tot?.cur?.billed != null && { label: "SKU units billed", value: fmtPkg(tot.cur.billed), sub: tot.pre?.billed != null ? `previous ${noun}: ${fmtPkg(tot.pre.billed)}` : "" },
      tot?.cur?.actual != null && { label: "Actual SKU units", value: fmtPkg(tot.cur.actual), sub: tot.pre?.actual != null ? `previous ${noun}: ${fmtPkg(tot.pre.actual)}` : "" },
      tot?.cur?.customers != null && { label: "Purchasing customers", value: fmtInt(tot.cur.customers), sub: "distinct, whole scope" },
    ], { perRow: 4 });
    const rows = [[`This ${noun}`, span(sT.current), rs(sT.current?.amount)], [`Previous ${noun}`, span(sT.previous), rs(sT.previous?.amount)], [`Same ${noun} last year`, span(sT.prior), rs(sT.prior?.amount)]];
    const cumKey = doc.kind === "monthly" ? "sales_fytd" : "sales_mtd", t2 = M.dataOf(doc, cumKey) ? M.salesTriple(doc, cumKey) : null;
    if (t2) rows.push([doc.kind === "monthly" ? "Financial year to date" : "Month to date", span(t2.current), rs(t2.current?.amount)], [`Same period last year`, span(t2.prior), rs(t2.prior?.amount)]);
    f.h2("Sales compared");
    f.table({ cols: [{ h: "Measure" }, { h: "Period" }, { h: "Amount", n: 1 }], rows, widths: [150, 230, 110], size: 8 });
    const daily = doc.kind === "weekly" ? M.salesDaily(doc) : [];
    if (daily.length) { f.h2("Sales by day"); f.bars(daily.map((x) => ({ label: fmtDate(x.from), value: x.amount, text: rs(x.amount) })), { labelW: 90 }); }
    if (terrR?.rows?.length) {
      const top = M.topByCurrent(terrR.rows, Math.min(n, 6));
      f.h2(`Sales by territory — share of ${pnoun}'s sales value`);
      f.bars(top.map((x) => ({ label: x.label, value: x.current, color: M.isUnmapped(x) ? "#a7b6ba" : ACC, text: `${rs(x.current)}${x.share != null ? `  ·  ${fmtPct(x.share)}` : ""}` })), { labelW: 140 });
      const note = M.territoryNote(terrR.rows); if (note) f.note(note);
    }
    const sched = [["sales_territory", "territories", "Territory"], ["sales_products", "products", "Product"], ["sales_skus", "SKUs", "SKU"]];
    for (const [key, label, head] of sched) {
      if (!M.dataOf(doc, key)) continue;
      const r = M.rankRows(doc, key); if (!r.rows.length) continue;
      const top = M.topByCurrent(r.rows, n), q = (x, fld) => fmtPkg(x.pk.cur?.[fld] ?? null), mv = (x) => (x.gPre == null ? "—" : `${x.gPre > 0 ? "+" : ""}${fmtPct(x.gPre)}`);
      f.h2(`Leading ${label} by sales value — selected ${top.length} of ${fmtInt(r.total ?? r.rows.length)}`);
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
    f.note("SKU units are counts of packs, not weight or volume. Distinct purchasing customers are the server's count for the whole scope and are not added across rows. Schedules show the leading entries only; the complete lists remain in the report on screen.");
  }

  // ---- 2. production ----------------------------------------------------------------------------------------------------------------
  f.h1("2", "Production Performance");
  const ps = M.prodSummary(doc, "production_summary"), plan = M.planVm(doc), be = M.blockerEvidence(doc);
  if (nar.production) f.p(nar.production, { size: 8.4, color: INK, gapAfter: 6 });
  if (!ps && !mx) f.p("Production figures are not available for this report.");
  if (mx) {
    const T = pipelineTable(mx), q = mx.queue;
    f.h2(`Active pipeline position${sd.pipeline.read ? ` — read on ${fmtDate(sd.pipeline.read)}` : ""}`);
    f.stack(mx.rows.map((r) => ({ label: r.label, n: r.batches })));
    f.table({ cols: [{ h: "Status" }, { h: "Batches", n: 1 }, { h: "RM blocked", n: 1 }, { h: "PM blocked", n: 1 }], rows: T.rows.filter((r) => !r.total).map((r) => [r.label, ...r.cells]), total: ["All active batches", ...T.rows[T.rows.length - 1].cells], widths: [230, 90, 85, 85], size: 8 });
    const full = mx.rmAssessed === mx.total && mx.pmAssessed === mx.total;
    f.h2("Material blockage across the active pipeline");
    f.tiles([
      { label: "RM-blocked", value: mx.rmAssessed ? fmtInt(mx.rm) : "—", sub: `of ${fmtInt(mx.rmAssessed)} assessed`, warn: mx.rm > 0 },
      { label: "PM-blocked", value: mx.pmAssessed ? fmtInt(mx.pm) : "—", sub: `of ${fmtInt(mx.pmAssessed)} assessed`, warn: mx.pm > 0 },
      { label: "Blocked by RM or PM (unique)", value: mx.rmAssessed && mx.pmAssessed ? fmtInt(mx.either) : "—", sub: mx.rmAssessed && mx.pmAssessed ? `${fmtInt(mx.both)} blocked by both` : "", warn: mx.either > 0 },
    ], { h: 46 });
    f.note(`${coverageText(mx)} A batch blocked by both gates is counted once in the unique figure${full ? "" : `; ${fmtInt(Math.max(0, mx.total - Math.min(mx.rmAssessed, mx.pmAssessed)))} active batch${mx.total - Math.min(mx.rmAssessed, mx.pmAssessed) === 1 ? "" : "es"} could not be matched to the queue and ${mx.total - Math.min(mx.rmAssessed, mx.pmAssessed) === 1 ? "is" : "are"} not assessed, which is not the same as not blocked`}.`);
    const bits = [];
    if (q?.newest) bits.push(`Queue gates were refreshed ${q.oldest && q.oldest !== q.newest ? `${fmtDate(q.oldest)} to ${fmtDate(q.newest)}` : fmtDate(q.newest)}${q.matched != null ? `, matching ${fmtInt(q.matched)} pipeline batches` : ""}`);
    if (mx.historyTotal) bits.push(`${fmtInt(mx.historyTotal)} transferred-only historical position${mx.historyTotal === 1 ? " is" : "s are"} outside the active pipeline and not counted above`);
    if (bits.length) f.note(`${bits.join(". ")}.`);
  }
  if (ps) {
    f.h2(`Activity recorded during ${pnoun} (separate from the pipeline position)`);
    const rows = [[`Bulk received`, ps.receipts.length ? ps.receipts.map((r) => `${fmtQty(r.qty)} ${uom(r.uom)}`).join(" · ") : "none recorded"]];
    if (ps.filling?.packs != null) rows.push(["Units packed", fmtInt(ps.filling.packs)]);
    if (ps.transfer?.packs != null) rows.push(["Units transferred to finished goods", fmtInt(ps.transfer.packs)]);
    f.table({ cols: [{ h: "Measure" }, { h: "Recorded", n: 1 }], rows, widths: [330, 160], size: 8 });
  }
  if (doc.kind !== "daily" && plan.applied != null) {
    f.h2("Plan performance");
    f.table({ cols: [{ h: "Measure" }, { h: "Value", n: 1 }], rows: [["Plan month", plan.month ? fmtDate(plan.month) : "—"], ["Applied batches", fmtInt(plan.applied)], ["Uniquely linked to a batch", fmtInt(plan.linked)], ["With a recorded receipt", `${fmtInt(plan.withReceipt)} (${fmtPct(plan.pct)})`]], widths: [330, 160], size: 8 });
    f.note("A recorded receipt is not proof that a batch is complete.");
  }

  // ---- 3. finished goods -----------------------------------------------------------------------------------------------------------
  f.h1("3", "Finished Goods");
  if (!fgv) f.p("Finished-goods stock is not available for this report.");
  else {
    const s = fgv.scope || {}, cov = M.fgCoverage(doc), cr = M.fgCritical(doc), fd = sd.fg;
    if (nar.fg) f.p(nar.fg, { size: 8.4, color: INK, gapAfter: 6 });
    f.tiles([
      s.stock_value?.overall != null && { label: fd.asOf ? `Stock value as at ${fmtDate(fd.asOf)}` : "Stock value", value: rs(s.stock_value.overall) },
      s.skus != null && { label: "SKUs with stock", value: s.skus_with_stock != null ? `${fmtInt(s.skus_with_stock)} of ${fmtInt(s.skus)}` : fmtInt(s.skus) },
      cov?.below1 != null && { label: "Stock cover under 1 month", value: fmtInt(cov.below1), warn: cov.below1 > 0, sub: "stock above zero" },
    ]);
    if (cov) {
      f.h2("SKUs by stock cover (each SKU is in exactly one status)");
      f.bars(cov.rows.filter((r) => r.skus !== null).map((r, i) => ({ label: r.label, value: r.skus, color: { rust: "#c0583f", amber: "#c9a227", green: ACC, blue: "#2f6f9f" }[r.tone] || "#7a8a8f", text: `${fmtInt(r.skus)} SKUs${r.value != null && r.skus ? `  ·  ${rs(r.value)}` : ""}` })), { labelW: 180 });
    }
    if (cr.entities?.length) {
      f.h2(`Critical positions — selected ${Math.min(5, cr.entities.length)} from the governed alerts${cr.ranked ? ", in priority order" : ""}`);
      f.table({ cols: [{ h: "SKU" }, { h: "Position" }], rows: cr.entities.slice(0, 5).map((e) => [e.name, criticalLine(e)]), widths: [200, 290], size: 7.8, maxLines: 2 });
    } else f.note(cr.assessed ? "No named SKU is listed: the governed finished-goods alerts return counts but no listed items." : "Named SKU evidence is not part of this report for your access.");
    const cnt = [];
    if (cr.zeroDemand?.findings != null) cnt.push(`${fmtInt(cr.zeroDemand.findings)}${cr.zeroDemand.denominator != null ? ` of ${fmtInt(cr.zeroDemand.denominator)}` : ""} zero-stock SKU and godown positions have recorded demand`);
    if (cr.lowCover?.findings != null) cnt.push(`${fmtInt(cr.lowCover.findings)} positions under one month of cover have recorded demand`);
    if (cnt.length) f.note(`${cnt.join("; ")}.`);
  }

  // ---- 4. materials ----------------------------------------------------------------------------------------------------------------
  f.h1("4", "Materials Inventory");
  const mc = M.materialsByCategory(doc), sh = M.shortageInsight(doc);
  if (!mc && !matv && !sh && !be) f.p("Materials stock is not available for this report.");
  else {
    if (nar.materials) f.p(nar.materials, { size: 8.4, color: INK, gapAfter: 6 });
    if (mc) {
      const T = materialsMatrix(mc), ms = sd.materials;
      f.h2(`Stock by category${ms.asOf ? ` — as at ${fmtDate(ms.asOf)}` : ms.read ? ` — read on ${fmtDate(ms.read)}` : ""}`);
      f.table({ cols: [{ h: "Measure" }, ...T.cols.map((c) => ({ h: c.short, n: 1 }))], rows: T.rows.map((r) => [r.label, ...r.cells]), widths: [190, ...T.cols.map(() => 80)], size: 8 });
      f.note("A dash means the document does not carry that figure for the category; it is never shown as zero.");
      const pr = mc.cols.filter((c) => c.code !== "UNCLASSIFIED" && c.priority);
      if (pr.length) { f.h2("Priority material by category"); f.table({ cols: [{ h: "Category" }, { h: "Priority material" }, { h: "Basis" }], rows: pr.map((c) => [c.short, c.priority.name, priorityMaterialLine(c.priority)]), widths: [60, 220, 210], size: 7.8, maxLines: 3 }); }
    }
    if (be) {
      const na = (v) => (v === null || v === undefined ? "not assessed" : fmtInt(v));
      f.h2(`Leading production blockers — queue gates${be.newest ? ` refreshed ${fmtDate(be.newest)}` : ""}${be.queueBatches != null ? `, ${fmtInt(be.queueBatches)} queue batches` : ""}`);
      for (const k of ["RM", "PM"]) {
        const c = be.cats[k]; if (!c) continue;
        const nm = k === "RM" ? "Raw materials" : "Packing materials";
        f.h2(`${nm}: ${na(c.blocked)} of ${na(c.assessed)} assessed queue batches are blocked${c.explained != null ? `; ${fmtInt(c.explained)} have a named material${c.unexplained ? ` and ${fmtInt(c.unexplained)} are unresolved` : ""}` : ""}.`);
        if (c.items.length) f.table({ cols: [{ h: `${nm} blocking the most batches — selected ${Math.min(n, c.items.length)} of ${na(c.namedMaterials)}` }, { h: "Batches", n: 1 }, { h: "Lines", n: 1 }], rows: c.items.slice(0, n).map((x) => [x.name, na(x.batches), na(x.lines)]), widths: [330, 80, 80], size: 7.8, maxLines: 2 });
      }
      f.note("These are queue blockers, not proof of a physical stock shortage; reasons overlap, and the queue snapshot has its own date and population, which can differ from the pipeline above. The figures are reported as they are and are not forced to agree.");
    }
    if (sh) {
      f.h2("Physical shortages recorded against manufacturing");
      f.table({ cols: [{ h: "Measure" }, { h: "Value", n: 1 }], rows: [["Physical shortage lines (material by batch)", sh.complete ? fmtInt(sh.lines) : `${fmtInt(sh.lines)} observed; evidence incomplete`], ["Distinct materials short", fmtInt(sh.materials)], ["Distinct batches affected", fmtInt(sh.batches)], ["Raw material · packing material lines", `${fmtInt(sh.rm)} · ${fmtInt(sh.pm)}`]], widths: [330, 160], size: 8 });
      if (sh.ranked?.length) f.table({ cols: [{ h: `Materials short on the most batches — selected ${Math.min(5, sh.ranked.length)} of ${fmtInt(sh.materials)}` }, { h: "Kind" }, { h: "Batches", n: 1 }], rows: sh.ranked.slice(0, 5).map((x) => [x.name, x.kind === "PM" ? "Packing" : "Raw", fmtInt(x.batches)]), widths: [330, 80, 80], size: 7.8, maxLines: 2 });
    }
  }

  // ---- 5. finance -------------------------------------------------------------------------------------------------------------------
  f.h1("5", "Finance");
  if (!fin?.groups?.length) f.p("Outstanding balances are not available for this report.");
  else {
    f.tiles(fin.groups.map((g) => ({ label: `${g.label} outstanding`, value: rs(g.total), sub: g.bills != null ? `${fmtInt(g.bills)} bills${g.parties != null ? ` · ${fmtInt(g.parties)} parties` : ""}` : "" })), { perRow: Math.min(3, fin.groups.length) });
    const bl = M.bandLabels(fin.bounds);
    if (fin.groups.every((g) => g.buckets?.length === bl.length)) { f.h2("Ageing of outstanding balances (days)"); f.table({ cols: [{ h: "Age band" }, ...fin.groups.map((g) => ({ h: g.label, n: 1 }))], rows: bl.map((b, i) => [b, ...fin.groups.map((g) => rs(g.buckets[i]))]), widths: [150, ...fin.groups.map(() => 170)], size: 8 }); }
    const proc = M.procurementVm(doc);
    if (proc?.rows?.length) {
      const top = [...proc.rows].filter((x) => x.amount != null).sort((a, b) => b.amount - a.amount).slice(0, 5);
      f.h2(`Significant procurement in the period — selected ${top.length} of ${fmtInt(proc.count)} items`);
      f.table({ cols: [{ h: "Item" }, { h: "Last voucher" }, { h: "Observed amount", n: 1 }], rows: top.map((x) => [x.name, x.last ? fmtDate(x.last) : "—", rs(x.amount)]), widths: [270, 110, 110], size: 7.8, maxLines: 2 });
      if (proc.total != null) f.note(`Observed purchase vouchers in the period total ${rs(proc.total)}.`);
    }
    f.note(`As at ${longDate(String(fin.asOf).slice(0, 10))}.`);
  }
  if (M.placeholders(doc).length) f.note("Collections, payments and realised profitability are coming soon and are not part of this report yet.");

  // ---- reporting basis ----------------------------------------------------------------------------------------------------------------
  const checks = reconcile(doc, annexures), bad = checks.filter((c) => !c.skip && !(c.money ? c.diff === 0 : Math.abs(c.diff) < 1e-6)), skipped = checks.filter((c) => c.skip);
  f.h1("", "Reporting basis");
  f.p(`All figures are read from the live Executive Intelligence sources for ${period} when the report is generated, and are the sources' own figures. Sales are observed, mapped billed amounts. Schedules marked "selected" show the leading entries only, not the complete population. This report is a management summary prepared from internal records; it is not an audit and does not certify the ledgers.`, { size: 7.8, color: MUTE });
  if (checks.length) {
    f.p(`Internal reconciliation: ${fmtInt(checks.length - bad.length - skipped.length)} of ${fmtInt(checks.length)} reported figures were re-computed from the underlying rows and agree${skipped.length ? `; ${fmtInt(skipped.length)} could not be compared because the rows are incomplete` : ""}${bad.length ? `; ${fmtInt(bad.length)} differ, listed below` : ""}.`, { size: 7.8, color: bad.length ? INK : MUTE, bold: bad.length > 0 });
    if (bad.length) f.table({ cols: [{ h: "Figure" }, { h: "Reported", n: 1 }, { h: "Re-computed", n: 1 }, { h: "Result" }], rows: bad.map((c) => [`${c.area}: ${c.figure}`, c.reported, c.value, checkResult(c)]), widths: [250, 80, 80, 80], size: 7.6, maxLines: 3 });
  }

  // ---- header and footer on every page ----------------------------------------------------------------------------------------------------
  const total = f.pages.length;
  f.pages.forEach((pg, i) => {
    pg.text(ML, 28, `${ORG_NAME} · ${kd.title}`, { size: 7.4, color: ACC });
    pg.text(ML + W, 28, period, { size: 7.4, color: MUTE, align: "right" });
    pg.line(ML, 35, ML + W, 35, { color: RULE, lw: 0.5 });
    pg.line(ML, PH - 38, ML + W, PH - 38, { color: RULE, lw: 0.5 });
    pg.text(ML, PH - 26, `Prepared ${fmtInstant(doc.generated_at)}`, { size: 7, color: MUTE, maxW: W - 90 });
    pg.text(ML + W, PH - 26, `Page ${i + 1} of ${total}`, { size: 7.6, color: INK, align: "right" });
  });
  return f.pdf.toBytes();
}
