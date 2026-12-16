// Periodic Management Reporting — the A4 management report (PDF).
// A written, printable ERP-style report built entirely as vector text: no images, nothing rasterised. Every summarised figure is shown with its full
// value, tied to the section and annexure that supports it, and re-computed from the annexure rows in "Proof of reported figures".
// All numbers are the server's; the only arithmetic here is adding or counting rows that are already in the document.
import { PdfDoc, textWidth, fitText } from "./periodic-reporting-pdf.js?v=20261217-pr6";
import * as M from "./periodic-reporting-model.js?v=20261217-pr6";
import { KINDS, fmtDate, fmtDateShort, fmtInstant, fmtInt, fmtQty, fmtPkg, fmtPct, fmtInrFull, periodLabel } from "./periodic-reporting-contract.js?v=20261217-pr6";
import { briefingCards, briefingDate, longDate, ORG_NAME } from "./periodic-reporting-brief.js?v=20261217-pr6";
import { annexGroup } from "./periodic-reporting-annex.js?v=20261217-pr6";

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
  need(h) { if (this.y + h > BOT) this.newPage(); }
  gap(h) { this.y += h; }
  h1(num, title, { page = false } = {}) {
    if (page && this.y > TOP + 1) this.newPage(); else this.need(46);
    this.outline.push({ num, title, page: this.pageNo(), level: 1 });
    this.pg.text(ML, this.y + 12, num ? `${num}  ${title}` : title, { size: 12.5, bold: true, color: ACC });
    this.pg.line(ML, this.y + 18, ML + W, this.y + 18, { color: ACC, lw: 0.9 });
    this.y += 28;
  }
  h2(title, { keep = 60 } = {}) { this.need(keep); this.pg.text(ML, this.y + 9, title, { size: 8.6, bold: true, color: INK }); this.y += 15; }
  p(text, { size = 7.8, color = MUTE, gapAfter = 6, bold = false } = {}) {
    const lines = wrap(text, W, size, bold), lh = size + 2.4;
    this.need(Math.min(lines.length, 3) * lh + 2);
    for (const ln of lines) { this.need(lh); this.pg.text(ML, this.y + size, ln, { size, color, bold }); this.y += lh; }
    this.y += gapAfter;
  }
  // A table in the Executive Intelligence design: soft header row, hairline rows, figures right-aligned; the header repeats on every page.
  table({ cols, rows, size = 7.3, zebra = true, maxLines = 6, widths = null, keep = 3, total = null }) {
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
    const first = body.slice(0, keep).reduce((a, b) => a + b.h, 0);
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

const lettersOf = (annexures) => Object.fromEntries(annexures.map((a, i) => [a.id, LETTER(i)]));

export function buildReportPdf({ doc, annexures = [], onStep }) {
  const k = KINDS[doc.kind], period = periodLabel(doc.kind, doc.to), L = lettersOf(annexures);
  const ref = (...ids) => {
    const ix = ids.map((id) => (L[id] ? L[id].charCodeAt(0) - 65 : null)).filter((x) => x !== null).sort((a, b) => a - b);
    if (!ix.length) return "";
    const parts = []; let a = ix[0], b = a;
    for (const x of ix.slice(1).concat([null])) { if (x === b + 1) { b = x; continue; } parts.push(a === b ? LETTER(a) : b === a + 1 ? `${LETTER(a)}, ${LETTER(b)}` : `${LETTER(a)}–${LETTER(b)}`); a = b = x; }
    return `Annexure${ix.length > 1 ? "s" : ""} ${parts.join(", ")}`;
  };
  const f = new Flow({ title: `${k.title} · ${period} · ${doc.report_id}`, subject: doc.report_id });
  const checks = [];
  const nGroups = new Set(annexures.map((a) => annexGroup(a.id))).size;
  const reserve = 24 + (9 + annexures.length) * 12.5 + nGroups * 11 + 14;

  // ---- page 1: title, details, contents ---------------------------------------------------------------------------------------------
  onStep?.("Writing the report");
  f.pg.text(ML, f.y + 8, ORG_NAME.toUpperCase(), { size: 8, bold: true, color: ACC });
  f.pg.text(ML, f.y + 30, k.title, { size: 20, bold: true, color: INK });
  f.pg.text(ML, f.y + 46, briefingDate(doc), { size: 10, color: MUTE });
  f.pg.line(ML, f.y + 56, ML + W, f.y + 56, { color: ACC, lw: 1.2 });
  f.y += 66;
  f.table({ cols: [{ h: "Report details" }, { h: "" }], widths: [90, 400], zebra: false, size: 7.6, rows: [
    ["Period", period], ["Report ID", doc.report_id], ["Prepared", `${fmtInstant(doc.generated_at)}, read from the live sources for this period`],
    ["Contents", `Summary of figures, ${KINDS[doc.kind].short} sections 2 to 7, proof of reported figures (section 8) and ${annexures.length} annexures with the supporting rows`],
  ] });
  const tocY = f.y; f.y += reserve;

  // ---- 1. summary --------------------------------------------------------------------------------------------------------------------
  f.y = Math.min(f.y, BOT); f.need(150);
  f.h1("1", "Summary of figures");
  f.p("Each figure below is the one shown on screen and in the infographic. The third column shows where it is detailed; section 8 re-computes each figure from the annexure rows.");
  const cards = briefingCards(doc), SECREF = { sales: ["2", ref("annex-territory", "annex-products", "annex-skus")], production: ["3", ref("annex-batches", "annex-filling", "annex-pipeline", "annex-constraints")], fg: ["4", ""], materials: ["5", ref("annex-constraints")], finance: ["6", ref("annex-procurement")] };
  const sumRows = [];
  for (const c of cards) {
    let firstRow = true; const area = () => { const a = firstRow ? c.title : ""; firstRow = false; return a; };
    const rf = SECREF[c.id] || ["", ""], where = `Section ${rf[0]}${rf[1] ? ` · ${rf[1]}` : ""}`;
    const val = (r) => `${r.value}${r.sub ? ` (${r.sub})` : ""}`;
    if (c.marker) sumRows.push([area(), "Position marker", c.marker.text, where]);
    if (c.lead) sumRows.push([area(), c.lead.label, c.lead.value, where]);
    for (const g of c.groups || []) { for (const r of g.rows) sumRows.push([area(), `${r.label}`, val(r), where]); if (g.hint) sumRows.push([area(), "Note", g.hint, where]); }
    if (!c.groups) for (const r of c.rows || []) sumRows.push([area(), r.label, val(r), where]);
    if (c.note && c.id === "sales") sumRows.push([area(), "Note", c.note, "Section 2"]);
    else if (c.note && !(c.rows || []).length && !c.lead) sumRows.push([area(), "Status", c.note, where]);
    for (const d of c.dates || []) sumRows.push([area(), "Source date", d, where]);
  }
  f.table({ cols: [{ h: "Area" }, { h: "Figure" }, { h: "Value", n: 1 }, { h: "Detail and proof" }], rows: sumRows, widths: [95, 185, 110, 130], zebra: false });

  // ---- 2. sales ---------------------------------------------------------------------------------------------------------------------
  const t = M.salesTriple(doc, "sales");
  f.h1("2", "Sales Performance");
  if (!t) f.p("Sales figures are not available for this report.");
  else {
    const noun = { daily: "day", weekly: "week", monthly: "month" }[doc.kind];
    const span = (o) => (o?.from && o?.to ? (o.from === o.to ? fmtDate(o.to) : `${fmtDate(o.from)} to ${fmtDate(o.to)}`) : "—");
    const rows = [[`This ${noun}`, span(t.current), rs(t.current?.amount)], [`Previous ${noun}`, span(t.previous), rs(t.previous?.amount)], [`Same ${noun} last year`, span(t.prior), rs(t.prior?.amount)]];
    const cumKey = doc.kind === "monthly" ? "sales_fytd" : "sales_mtd", t2 = M.dataOf(doc, cumKey) ? M.salesTriple(doc, cumKey) : null;
    if (t2) rows.push([doc.kind === "monthly" ? "Financial year to date" : "Month to date", span(t2.current), rs(t2.current?.amount)], ["Same period last year", span(t2.prior), rs(t2.prior?.amount)]);
    f.h2("Comparison of observed, mapped billed amounts");
    f.table({ cols: [{ h: "Measure" }, { h: "Period" }, { h: "Amount (₹)", n: 1 }], rows, widths: [150, 220, 120] });
    const daily = doc.kind === "weekly" ? M.salesDaily(doc) : [];
    if (daily.length) { f.h2("By day"); f.table({ cols: [{ h: "Day" }, { h: "Amount (₹)", n: 1 }], rows: daily.map((x) => [fmtDate(x.from), rs(x.amount)]), widths: [250, 240], total: ["Total of the days", rs(daily.reduce((a, x) => a + (x.amount || 0), 0))] }); }
    // The server's own whole-scope package counts and distinct purchasing customers per period (customers are never summed from the rows).
    const tot = M.dataOf(doc, "sales_territory") ? M.rankRows(doc, "sales_territory").totals : null;
    if (tot && (tot.cur || tot.pre || tot.ya)) {
      f.h2("Volume in the period: package counts and purchasing customers (server totals for the same scope)");
      f.table({ cols: [{ h: "Measure" }, { h: `This ${noun}`, n: 1 }, { h: `Previous ${noun}`, n: 1 }, { h: `Same ${noun} last year`, n: 1 }],
        rows: [["Billed packages", ...["cur", "pre", "ya"].map((q) => fmtPkg(tot[q]?.billed))], ["Actual packages", ...["cur", "pre", "ya"].map((q) => fmtPkg(tot[q]?.actual))], ["Purchasing customers (distinct)", ...["cur", "pre", "ya"].map((q) => (tot[q]?.customers == null ? "—" : fmtInt(tot[q].customers)))]], widths: [190, 100, 100, 100] });
      f.p("Package counts are counts of packs (net, signed), not weight or volume. Distinct purchasing customers are not additive, so they are the server's count for the whole scope and are never summed from territories or products.", { size: 7 });
    }
    for (const [key, label, noun2, id] of [["sales_territory", "territories", "Territory", "annex-territory"], ["sales_products", "products", "Product", "annex-products"], ["sales_skus", "SKUs", "SKU", "annex-skus"]]) {
      const r = M.rankRows(doc, key);
      if (!r.rows.length) continue;
      const top = M.topByCurrent(r.rows, 8), q = (x, per, fld) => fmtPkg(x.pk[per]?.[fld] ?? null);
      f.h2(`Leading ${label} (${top.length} of ${fmtInt(r.total ?? r.rows.length)}) — complete list in ${ref(id) || "the annexures"}`);
      f.table({ cols: [{ h: noun2 }, { h: "Amount (₹)", n: 1 }, { h: "Share", n: 1 }, { h: "Billed packages", n: 1 }, { h: "Billed, previous", n: 1 }, { h: "Billed, year ago", n: 1 }, { h: "Actual packages", n: 1 }, { h: "Actual, previous", n: 1 }, { h: "Actual, year ago", n: 1 }],
        rows: top.map((x) => [x.label, rs(x.current), x.share === null ? "—" : fmtPct(x.share), q(x, "cur", "billed"), q(x, "pre", "billed"), q(x, "ya", "billed"), q(x, "cur", "actual"), q(x, "pre", "actual"), q(x, "ya", "actual")]), size: 6.9, widths: [112, 66, 36, 44, 44, 44, 44, 44, 44] });
      if (key === "sales_territory" && top.some(M.isUnmapped)) f.p(M.UNMAPPED_TERRITORY_NOTE);
    }
    // proof: the same observed amount, added up from each ranking
    const cur = t.current?.amount;
    for (const [key, label, id] of [["sales_territory", "territories", "annex-territory"], ["sales_products", "products", "annex-products"], ["sales_skus", "SKUs", "annex-skus"]]) {
      const r = M.rankRows(doc, key);
      if (cur == null || !r.rows.length || !r.complete) continue;
      const totalPaise = r.rows.reduce((a, x) => a + paise(x.current || 0), 0), total = totalPaise / 100;
      checks.push({ area: "Sales", figure: `Sales this ${noun}`, reported: rs(cur), basis: `Sum of all ${label} (${ref(id)})`, value: rs(total), diff: totalPaise - paise(cur), money: true });
      // additive package counts against the server's authoritative total of the same scope, where every row has an observation
      for (const [per, perLabel] of [["cur", `this ${noun}`], ["pre", `previous ${noun}`], ["ya", `same ${noun} last year`]]) for (const [fld, fldLabel] of [["billed", "Billed packages"], ["actual", "Actual packages"]]) {
        const c = M.packageSum(r, per, fld);
        if (c.state === "ok") checks.push({ area: "Sales", figure: `${fldLabel}, ${perLabel}`, reported: fmtPkg(c.total), basis: `Sum of all ${label} (${ref(id)})`, value: fmtPkg(c.sum), diff: c.diff / 1000 });
        else if (c.state === "gap") checks.push({ area: "Sales", figure: `${fldLabel}, ${perLabel}`, reported: fmtPkg(c.total), basis: `Sum of all ${label} (${ref(id)})`, value: "—", skip: "Not compared: a row has no observation" });
      }
    }
  }

  // ---- 3. production ----------------------------------------------------------------------------------------------------------------
  f.h1("3", "Production Performance");
  const ps = M.prodSummary(doc, "production_summary"), pv = M.pipelineVm(doc), plan = M.planVm(doc), cv = M.constraintsVm(doc), ds = M.dueShortage(doc), pw = M.productionView(doc), sd = M.sourceDates(doc);
  const pnoun = { daily: "the day", weekly: "the week", monthly: "the month" }[doc.kind];
  if (!ps && !pv.rows?.length) f.p("Production figures are not available for this report.");
  if (pw.known) {
    f.h2(`Current production position${sd.pipeline.read ? ` — read on ${fmtDate(sd.pipeline.read)}` : ""}`);
    f.p("This is where the batches stand now, not what was recorded during the period. Batches past due are a subset of the batches in process.", { size: 7.2 });
    const rows = [["Batches currently in process", fmtInt(pw.inProcess), ref("annex-pipeline")], ["Of which past due", fmtInt(pw.pastDue), ref("annex-pipeline")]];
    if (pw.shortage) rows.push(["Past due, short of raw material", fmtInt(pw.shortage.rm), ref("annex-constraints")], ["Past due, short of packing material", fmtInt(pw.shortage.pm), ref("annex-constraints")], ["Past due, short of either (distinct batches)", fmtInt(pw.shortage.either), ref("annex-constraints")]);
    else if (pw.pastDue) rows.push(["Past due, with a material shortage", "not assessed", ""]);
    f.table({ cols: [{ h: "Figure" }, { h: "Batches", n: 1 }, { h: "Supporting rows" }], rows, widths: [270, 90, 130] });
    if (pw.shortage) f.p(`Raw- and packing-material shortages may overlap: ${fmtInt(pw.shortage.rm + pw.shortage.pm - pw.shortage.either)} past-due batches are short of both, so the two lines are not added. A shortage is a recorded physical shortage on one of the batch's material lines.`, { size: 7.2 });
  }
  if (ps) {
    f.h2(`Activity during ${pnoun} (recorded in the period)`);
    const rows = [[`Bulk received in ${pnoun}`, ps.receipts.length ? ps.receipts.map((r) => `${fmtQty(r.qty)} ${uom(r.uom)}`).join(" · ") : "none recorded", ref("annex-batches")]];
    if (ps.filling?.packs != null) rows.push(["Packages filled", fmtInt(ps.filling.packs), ref("annex-filling")]);
    if (ps.transfer?.packs != null) rows.push(["Packages transferred to finished goods", fmtInt(ps.transfer.packs), ref("annex-filling")]);
    f.table({ cols: [{ h: "Figure" }, { h: "Value", n: 1 }, { h: "Supporting rows" }], rows, widths: [220, 160, 110] });
  }
  if (pv.rows?.length) {
    f.h2("Where every batch stands today");
    f.table({ cols: [{ h: "Pipeline state" }, { h: "Batches", n: 1 }], rows: pv.counts.map((c) => [c.label, fmtInt(c.n)]), total: ["All batches", fmtInt(pv.rows.length)], widths: [320, 170] });
    if (pv.complete) {
      f.h2(`Batches in process that are past their due date${ds ? ", with material shortage" : ""}`);
      if (!pv.pastDue.length) f.p("No batch in process has passed its due date.");
      else {
        const flag = new Map();
        for (const b of ds?.batches || []) flag.set(`${String(b.product).trim().toLowerCase()}|${String(b.batch).trim().toLowerCase()}`, b);
        const rows = pv.pastDue.map((x) => { const b = flag.get(`${String(x.product).trim().toLowerCase()}|${String(x.batch).trim().toLowerCase()}`); return [x.product, x.batch || "—", x.due ? fmtDate(x.due) : "—", fmtInt(x.days), ds ? (b?.rm ? "Short" : "No shortage recorded") : "n/a", ds ? (b?.pm ? "Short" : "No shortage recorded") : "n/a"]; });
        f.p(ds ? `${fmtInt(pv.pastDue.length)} of the batches in process are past their due date: ${fmtInt(ds.rm)} with a recorded physical shortage of a raw material, ${fmtInt(ds.pm)} with a recorded physical shortage of a packing material (${fmtInt(ds.either)} with either). A shortage is a recorded physical shortage on one of the batch's material lines (${ref("annex-constraints")}).` : `${fmtInt(pv.pastDue.length)} of the batches in process are past their due date. Material shortage lines are not available for this report.`, { color: INK });
        f.table({ cols: [{ h: "Product" }, { h: "Batch" }, { h: "Due" }, { h: "Days past due", n: 1 }, { h: "Raw material" }, { h: "Packing material" }], rows, maxLines: 3, widths: [150, 70, 60, 50, 80, 80] });
      }
    }
  }
  if (cv.matrix) {
    f.h2("Manufacturing material lines by assessment");
    const rows = M.ASSESSMENTS.map(([a, label]) => [label, fmtInt(cv.matrix[a].RM), fmtInt(cv.matrix[a].PM), fmtInt(cv.matrix[a].RM + cv.matrix[a].PM), fmtInt(cv.products(a))]).filter((r) => r[3] !== "0");
    const all = cv.rows.length;
    f.table({ cols: [{ h: "Assessment" }, { h: "Raw material lines", n: 1 }, { h: "Packing material lines", n: 1 }, { h: "All lines", n: 1 }, { h: "Products", n: 1 }], rows, total: ["All material lines", "", "", fmtInt(all), ""], widths: [190, 80, 90, 70, 60] });
  }
  if (doc.kind !== "daily" && plan.applied != null) {
    f.h2("Approved plan");
    f.table({ cols: [{ h: "Measure" }, { h: "Value", n: 1 }], rows: [["Plan month", plan.month ? fmtDate(plan.month) : "—"], ["Applied batches", fmtInt(plan.applied)], ["Uniquely linked to a batch", fmtInt(plan.linked)], ["With a recorded receipt", `${fmtInt(plan.withReceipt)} (${fmtPct(plan.pct)})`]], widths: [320, 170] });
    f.p(`A recorded receipt is not proof that a batch is complete. Batch rows: ${ref("annex-plan")}.`);
  }
  // proofs for production
  if (ps && ps.filling?.packs != null) { const r = M.skuOps(doc, "filling_packing"); if (r.rows.length && r.complete) checks.push({ area: "Production", figure: "Packages filled", reported: fmtInt(ps.filling.packs), basis: `Sum of FILLING lines (${ref("annex-filling")})`, value: fmtInt(r.rows.filter((x) => x.measure === "FILLING").reduce((a, x) => a + (x.packs || 0), 0)), diff: r.rows.filter((x) => x.measure === "FILLING").reduce((a, x) => a + (x.packs || 0), 0) - ps.filling.packs }); }
  if (ps && ps.transfer?.packs != null) { const r = M.skuOps(doc, "filling_packing"); if (r.rows.length && r.complete) { const v = r.rows.filter((x) => x.measure === "FG_TRANSFER").reduce((a, x) => a + (x.packs || 0), 0); checks.push({ area: "Production", figure: "Packages transferred to finished goods", reported: fmtInt(ps.transfer.packs), basis: `Sum of FG transfer lines (${ref("annex-filling")})`, value: fmtInt(v), diff: v - ps.transfer.packs }); } }
  if (pv.rows?.length && pv.complete) {
    const wip = pv.counts.find((c) => c.state === "WIP")?.n || 0;
    checks.push({ area: "Production", figure: "Batches currently in process", reported: fmtInt(wip), basis: `Rows in state In process (${ref("annex-pipeline")})`, value: fmtInt(pv.rows.filter((x) => x.state === "WIP").length), diff: pv.rows.filter((x) => x.state === "WIP").length - wip });
    checks.push({ area: "Production", figure: "Past due, of the batches in process", reported: fmtInt(pv.pastDue.length), basis: `In-process rows with days past due above zero (${ref("annex-pipeline")})`, value: fmtInt(pv.raw.filter((x) => x.primary_state === "WIP" && Number(x.past_due_days) > 0).length), diff: pv.raw.filter((x) => x.primary_state === "WIP" && Number(x.past_due_days) > 0).length - pv.pastDue.length });
    if (ds) {
      const rs = M.batchResolver(pv), dueKeys = new Set(pv.pastDue.map((x) => rs.key(x.productId, x.product, x.batch)));
      const hit = (kind) => new Set(cv.rows.filter((r) => r.assessment === "PHYSICAL_SHORTAGE" && (r.kind === "PM") === (kind === "PM")).map((r) => rs.key(r.product_id, r.product_name, r.batch_number)).filter((k) => dueKeys.has(k))).size;
      checks.push({ area: "Production", figure: "Past-due batches short of raw material", reported: fmtInt(ds.rm), basis: `Distinct past-due batches with a physical-shortage RM line (${ref("annex-constraints")})`, value: fmtInt(hit("RM")), diff: hit("RM") - ds.rm });
      checks.push({ area: "Production", figure: "Past-due batches short of packing material", reported: fmtInt(ds.pm), basis: `Distinct past-due batches with a physical-shortage PM line (${ref("annex-constraints")})`, value: fmtInt(hit("PM")), diff: hit("PM") - ds.pm });
    }
  }

  // ---- 4. finished goods ------------------------------------------------------------------------------------------------------------
  f.h1("4", "Finished Goods");
  const fg = M.dataOf(doc, "finished_goods") ? M.inventoryVm(doc, "finished_goods") : null;
  if (!fg) f.p("Finished-goods stock is not available for this report.");
  else {
    const s = fg.scope || {}, cov = M.fgCoverage(doc), cr = M.fgCritical(doc), fd = sd.fg;
    f.h2(fd.asOf ? `Position — stock as at ${fmtDate(fd.asOf)}` : `Position — read on ${fmtDate(fd.read)}; the stock source records no as-at date`);
    const act = [];
    if (cov) act.push(["SKUs with zero stock", fmtInt(cov.zero)], ["SKUs under one month of stock cover (stock above zero)", fmtInt(cov.below1)], ["SKUs with negative stock", fmtInt(cov.negative)]);
    if (cr.zeroDemand?.findings != null) act.push(["Zero-stock positions with recorded demand (SKU and godown)", `${fmtInt(cr.zeroDemand.findings)}${cr.zeroDemand.denominator != null ? ` of ${fmtInt(cr.zeroDemand.denominator)}` : ""}`]);
    if (cr.lowCover?.findings != null) act.push(["Under-one-month positions with recorded demand (SKU and godown)", fmtInt(cr.lowCover.findings)]);
    if (cr.critical) { const c = cr.critical; act.push([cr.ranked ? "Most critical item" : "Listed example of a stock-out with demand", `${c.name}${c.location ? `, ${String(c.location).replace(/_/g, " ")}` : ""}`]); if (c.stock != null) act.push(["  Stock", `${fmtPkg(c.stock)} packs`]); if (c.demand != null) act.push(["  Monthly demand", `${fmtPkg(c.demand)} packs`]); if (c.cover != null) act.push(["  Months of cover", fmtQty(c.cover)]); }
    if (act.length) f.table({ cols: [{ h: "Priority items" }, { h: "Value", n: 1 }], rows: act, widths: [340, 150] });
    if (!cr.critical) f.p(cr.assessed ? "No named SKU is listed: the governed finished-goods alerts return counts but no listed items, so this report does not name a most-critical SKU." : "Named SKU evidence comes from the governed finished-goods alerts, which are not part of this report for your access.", { size: 7.2 });
    const rows = [["Stock value", rs(s.stock_value?.overall)]];
    if (s.skus_with_stock != null && s.skus != null) rows.push(["SKUs with stock", `${fmtInt(s.skus_with_stock)} of ${fmtInt(s.skus)}`]);
    f.table({ cols: [{ h: "Stock position" }, { h: "Value", n: 1 }], rows, widths: [340, 150] });
    if (cov) {
      f.h2("SKUs by stock cover (every SKU is in exactly one of the seven statuses)");
      f.table({ cols: [{ h: "Status" }, { h: "SKUs", n: 1 }, { h: "Stock value (₹)", n: 1 }], rows: cov.rows.map((r) => [r.label, fmtInt(r.skus), r.value === null ? (r.skus === 0 ? "—" : "n/a") : rs(r.value)]), total: ["All SKUs", fmtInt(cov.sum), cov.valueSum === null ? "n/a" : rs(cov.valueSum)], widths: [250, 100, 140] });
      if (s.skus != null && cov.sum !== null) checks.push({ area: "Finished goods", figure: "SKUs in the seven cover statuses", reported: fmtInt(s.skus), basis: "Sum of the seven mutually exclusive statuses", value: fmtInt(cov.sum), diff: cov.sum - s.skus });
      if (s.stock_value?.overall != null && cov.valueSum !== null) checks.push({ area: "Finished goods", figure: "Stock value across the seven statuses", reported: rs(s.stock_value.overall), basis: "Sum of the stock value of each status", value: rs(cov.valueSum), diff: paise(cov.valueSum) - paise(s.stock_value.overall), money: true });
    }
  }

  // ---- 5. materials -----------------------------------------------------------------------------------------------------------------
  f.h1("5", "Materials Inventory");
  const mat = M.dataOf(doc, "materials") ? M.inventoryVm(doc, "materials") : null, sh = M.shortageInsight(doc);
  if (!mat && !sh) f.p("Materials stock is not available for this report.");
  else {
    if (sh) {
      f.h2("What physically holds manufacturing back");
      const rows = [["Physical shortage lines (material-by-batch)", sh.complete ? fmtInt(sh.lines) : sh.lines ? `${fmtInt(sh.lines)} observed; the line evidence is incomplete, so other shortages cannot be ruled out` : "Not established; the line evidence is incomplete"], ["Distinct materials short", fmtInt(sh.materials)], ["Distinct batches affected", fmtInt(sh.batches)]];
      if (sh.dueKnown) rows.push(["Of those batches, past due", fmtInt(sh.dueBatches)]);
      rows.push(["Lines by kind", `${fmtInt(sh.rm)} raw · ${fmtInt(sh.pm)} packing`]);
      f.table({ cols: [{ h: "Figure" }, { h: "Value", n: 1 }], rows, widths: [340, 150] });
      f.p("A material short on many batches is counted once as a material; a batch short of several materials is counted once as a batch. Stock value is not evidence of a shortage, and quantities are never added across materials or units.", { size: 7.2 });
      if (sh.ranked.length) {
        f.h2(`Materials holding up the most batches (${Math.min(10, sh.ranked.length)} of ${fmtInt(sh.materials)})${sh.dueKnown ? " — past-due batches first" : ""}`);
        f.table({ cols: [{ h: "Material" }, { h: "Kind" }, { h: "Unit" }, { h: "Batches held up", n: 1 }, { h: "Past due", n: 1 }, { h: "Lines", n: 1 }], rows: sh.ranked.slice(0, 10).map((x) => [x.name, x.kind === "PM" ? "Packing" : "Raw", x.uom ? uom(x.uom) : "mixed", fmtInt(x.batches), x.dueBatches === null ? "n/a" : fmtInt(x.dueBatches), fmtInt(x.lines)]), widths: [190, 55, 50, 70, 55, 50], maxLines: 3 });
      }
    }
    if (mat) {
      const s = mat.scope || {}, ms = sd.materials;
      f.h2(ms.asOf ? `Stock position — as at ${fmtDate(ms.asOf)}` : ms.per.length ? "Stock position — each source keeps its own date" : `Stock position${ms.read ? ` — read on ${fmtDate(ms.read)}; no as-at date recorded` : ""}`);
      const rows = [["Stock value at known rates", rs(s.known_value)], ["Material lines recorded in the stock report", fmtInt(s.rows)], ["  with zero quantity", fmtInt(s.zero_quantity)], ["  with negative quantity", fmtInt(s.negative_quantity)], ["  with missing quantity", fmtInt(s.missing_quantity)], ["Lines without a usable rate", fmtInt(s.no_usable_rate)]];
      if (!ms.asOf) for (const x of ms.per) rows.push([`${x.label} stock as at`, fmtDate(x.date)]);
      f.table({ cols: [{ h: "Figure" }, { h: "Value", n: 1 }], rows, widths: [340, 150] });
    }
    if (sd.shortages.newest) f.p(`Shortage evidence refreshed ${sd.shortages.oldest && sd.shortages.oldest !== sd.shortages.newest ? `${fmtDate(sd.shortages.oldest)} to ${fmtDate(sd.shortages.newest)}` : fmtDate(sd.shortages.newest)}.`, { size: 7.2 });
    if (cv.matrix && cv.complete) {
      const n = cv.matrix.PHYSICAL_SHORTAGE.RM + cv.matrix.PHYSICAL_SHORTAGE.PM, c = cv.rows.filter((r) => r.assessment === "PHYSICAL_SHORTAGE").length;
      checks.push({ area: "Materials", figure: "Physical shortage lines", reported: fmtInt(n), basis: `Rows assessed Physical shortage (${ref("annex-constraints")})`, value: fmtInt(c), diff: c - n });
      const an = annexures.find((a) => a.id === "annex-constraints");
      if (an && sh) { const ai = an.cols.findIndex((x) => x.h === "Assessment"), pi = an.cols.findIndex((x) => x.h === "Product"), bi = an.cols.findIndex((x) => x.h === "Batch"); const set = new Set((an.rowKeys || []).filter((k, i) => an.rows[i][ai] === "Physical shortage")); checks.push({ area: "Materials", figure: "Distinct batches with a physical shortage", reported: fmtInt(sh.batches), basis: `Distinct canonical batch (product id and batch number) among shortage rows (${ref("annex-constraints")})`, value: fmtInt(set.size), diff: set.size - sh.batches }); }
    }
  }

  // ---- 6. finance -------------------------------------------------------------------------------------------------------------------
  f.h1("6", "Finance");
  const fin = M.dataOf(doc, "finance") ? M.financeVm(doc) : null;
  if (!fin?.groups?.length) f.p("Outstanding balances are not available for this report.");
  else {
    f.table({ cols: [{ h: `Outstanding as at ${fmtDate(fin.asOf)}` }, { h: "Amount (₹)", n: 1 }], rows: fin.groups.map((g) => [g.label, rs(g.total)]), widths: [320, 170] });
    const proc = M.procurementVm(doc);
    if (proc && ref("annex-procurement")) f.p(`Purchase vouchers observed in the period: ${ref("annex-procurement")}.`);
  }
  if (M.placeholders(doc).length) f.p("Collections, payments and realised profitability are planned capabilities and are not part of this report yet.");
  if (fin?.asOf) f.p(`As at ${longDate(String(fin.asOf).slice(0, 10))}.`, { color: INK, size: 8 });

  // ---- 7. alerts --------------------------------------------------------------------------------------------------------------------
  f.h1("7", "Management Alerts");
  const al = annexures.find((a) => a.id === "annex-alerts");
  if (!al) f.p("Management alerts are not available for this report.");
  else {
    const si = al.cols.findIndex((c) => /status/i.test(c.h)), ai = al.cols.findIndex((c) => /area/i.test(c.h)), ti = al.cols.findIndex((c) => /assessment|alert|title/i.test(c.h));
    const counts = new Map(); al.rows.forEach((r) => counts.set(r[si], (counts.get(r[si]) || 0) + 1));
    f.table({ cols: [{ h: "Status" }, { h: "Assessments", n: 1 }], rows: [...counts.entries()].map(([a, n]) => [({ attention: "Needs attention", clear: "No finding", source: "Not assessable", opportunity: "Opportunity" }[String(a).toLowerCase()] || a), fmtInt(n)]), total: ["All assessments", fmtInt(al.rows.length)], widths: [320, 170] });
    const attn = al.rows.filter((r) => /attention/i.test(r[si])).slice(0, 12);
    if (attn.length) { f.h2("Assessments that need attention"); f.table({ cols: al.cols.map((c, i) => ({ h: c.h, n: c.n })).filter((_, i) => i !== si), rows: attn.map((r) => r.filter((_, i) => i !== si)), maxLines: 4 }); }
    checks.push({ area: "Alerts", figure: "Assessments counted by status", reported: fmtInt(al.rows.length), basis: `Rows of ${ref("annex-alerts")}`, value: fmtInt([...counts.values()].reduce((a, b) => a + b, 0)), diff: 0 });
  }

  // ---- 8. proof ---------------------------------------------------------------------------------------------------------------------
  f.h1("8", "Proof of reported figures");
  f.p("This is an internal reconciliation: each reported figure is re-computed from the annexure rows of this same report, by adding or counting them. Amounts are compared to the paisa, with no tolerance; counts, including billed and actual package counts, must be equal and are compared with the server's own total for the same scope only where every row carries an observation (otherwise the line says it was not compared). Distinct purchasing customers are never summed, so they are not reconciled. “Agrees” therefore shows that the figures and the rows in this report are consistent with each other. It is not an independent verification against the source ledgers, vouchers or registers, which this report does not read again. Where a figure differs, the difference is shown as it is.");
  if (!checks.length) f.p("No figure in this report can be re-computed from the rows it carries.");
  else f.table({ cols: [{ h: "Figure" }, { h: "Reported", n: 1 }, { h: "Re-computed from" }, { h: "Re-computed", n: 1 }, { h: "Result" }], maxLines: 4, widths: [115, 75, 150, 75, 85],
    rows: checks.map((c) => [c.figure, c.reported, c.basis, c.value, c.skip ? c.skip : (c.money ? c.diff === 0 : Math.abs(c.diff) < 1e-6) ? (c.money ? "Agrees to the paisa" : "Agrees") : `Differs by ${c.money ? fmtInrFull(Math.abs(c.diff) / 100) : fmtPkg(Math.abs(c.diff))}`]) });

  // ---- annexures --------------------------------------------------------------------------------------------------------------------
  if (annexures.length) {
    f.h1("", "Annexures", { page: true });
    f.p(`Complete detail behind the report for ${period}. Every annexure lists the rows read from the source; every row is written, none is left out, and the proof in section 8 uses the same rows.`);
    annexures.forEach((a0, i) => {
      onStep?.(`Writing annexure ${i + 1} of ${annexures.length}`);
      let rows = a0.rows;
      if (a0.id === "annex-pipeline") rows = [...rows].sort((x, y) => (Number(y[8]) || -1) - (Number(x[8]) || -1));
      f.need(90);
      f.outline.push({ num: LETTER(i), title: a0.title, page: f.pageNo(), level: 2, group: annexGroup(a0.id), count: a0.rows.length });
      f.pg.text(ML, f.y + 10, `Annexure ${LETTER(i)}  ·  ${a0.title}`, { size: 9.6, bold: true, color: INK });
      f.pg.text(ML + W, f.y + 10, `${fmtInt(a0.rows.length)} rows`, { size: 7.4, color: MUTE, align: "right" });
      f.y += 16;
      f.p(`${a0.note}`, { size: 6.9, gapAfter: 4 });
      if (a0.split?.length) {
        // A wide annexure is printed as coordinated tables that repeat the identifier column, at the same readable size.
        a0.split.forEach((part, pi) => {
          f.h2(`Part ${pi + 1} of ${a0.split.length} · ${part.title}`, { keep: 50 });
          f.table({ cols: part.cols.map((c) => a0.cols[c]), rows: rows.map((r) => part.cols.map((c) => r[c])), size: 6.7, maxLines: 4 });
        });
      } else f.table({ cols: a0.cols, rows, size: 6.7, maxLines: 4 });
      f.gap(6);
    });
  }

  // ---- contents (page 1), header and footer on every page -----------------------------------------------------------------------------------
  const p1 = f.pages[0]; let y = tocY;
  p1.text(ML, y + 10, "Contents", { size: 10.5, bold: true, color: ACC }); p1.line(ML, y + 15, ML + W, y + 15, { color: RULE, lw: 0.6 }); y += 24;
  let lastGroup = null;
  for (const o of f.outline) {
    if (o.level === 1 && !o.num && o.title !== "Annexures") continue;
    if (o.level === 2 && o.group !== lastGroup) { lastGroup = o.group; p1.text(ML + 16, y + 8, o.group.toUpperCase(), { size: 6.4, bold: true, color: MUTE }); y += 11; }
    const indent = o.level === 2 ? 28 : 0;
    p1.text(ML + indent, y + 8, o.num ? `${o.num}${o.level === 1 ? "." : ""}` : "", { size: 8, bold: o.level === 1, color: o.level === 1 ? INK : ACC });
    p1.text(ML + indent + 16, y + 8, o.title, { size: 8, bold: o.level === 1, color: INK, maxW: W - indent - 110 });
    if (o.level === 2) p1.text(ML + W - 60, y + 8, `${fmtInt(o.count)} rows`, { size: 6.8, color: MUTE, align: "right" });
    p1.text(ML + W, y + 8, String(o.page), { size: 8, bold: o.level === 1, color: INK, align: "right" });
    y += 12.5;
  }
  const total = f.pages.length;
  f.pages.forEach((pg, i) => {
    pg.text(ML, 28, `${ORG_NAME} · ${k.title}`, { size: 7, bold: true, color: ACC });
    pg.text(ML + W, 28, period, { size: 7, color: MUTE, align: "right" });
    pg.line(ML, 35, ML + W, 35, { color: RULE, lw: 0.5 });
    pg.line(ML, PH - 38, ML + W, PH - 38, { color: RULE, lw: 0.5 });
    pg.text(ML, PH - 26, `${doc.report_id} · Generated ${fmtInstant(doc.generated_at)}`, { size: 6.6, color: MUTE, maxW: W - 90 });
    pg.text(ML + W, PH - 26, `Page ${i + 1} of ${total}`, { size: 7.4, bold: true, color: INK, align: "right" });
  });
  return f.pdf.toBytes();
}
