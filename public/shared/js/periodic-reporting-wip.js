// Monthly Consolidated WIP Statement — formal Finance presentation, spreadsheet export and PDF.
// The 13-cell rows, totals and every number come from the server document as exact decimal tokens. This module formats and lays out;
// it performs no rate lookup, no ABS adjustment, no conversion and no summation. Export is refused unless the section is CERTIFIED.
import { tokenOf, fmtToken, fmtDate, fmtInstant, statusInfo, reasonLabel, periodLabel, isoWeekday } from "./periodic-reporting-contract.js?v=20261218-pr13";
import { esc, chip } from "./periodic-reporting-charts.js?v=20261218-pr13";
import { PdfDoc, textWidth, fitText } from "./periodic-reporting-pdf.js?v=20261218-pr13";

export const GROUPS = Object.freeze([
  { title: "Without Packing", sub: "Bulk plus converted bottled stock", cols: [3, 4, 5] },
  { title: "Processing Final Stage", sub: "No RM issue pending", cols: [6, 7, 8] },
  { title: "Work in Process", sub: "RM pending", cols: [9, 10, 11] },
]);
const NUMERIC_DP = { 3: 3, 4: 2, 5: 2, 6: 3, 7: 2, 8: 2, 9: 3, 10: 2, 11: 2, 12: 2 };

export function wipModel(doc) {
  const s = doc?.sections?.wip;
  const d = s?.data;
  const certified = s?.status === "CERTIFIED";
  const rows = Array.isArray(d?.rows) ? d.rows : [];
  const bad = rows.filter((r) => !Array.isArray(r) || r.length !== 13);
  return {
    status: s?.status || "MISSING", reason: s?.reason || null, certified, hasData: rows.length > 0 && bad.length === 0, malformed: bad.length, rows,
    totals: Array.isArray(d?.totals) ? d.totals : null, observed: Array.isArray(d?.observed_subtotals) ? d.observed_subtotals : null,
    cutoff: d?.cutoff || null, revision: d?.revision || null,
    control: d ? { items: tokenOf(d.items), matched: tokenOf(d.matched), review: Array.isArray(d.review_items) ? d.review_items : [], missingRates: tokenOf(d.missing_rates), missingDeductions: tokenOf(d.missing_deductions), unitConflicts: tokenOf(d.unit_conflicts), repeated: tokenOf(d.repeated_keys), firstRateDelta: tokenOf(d.first_rate_delta), absEffect: tokenOf(d.abs_effect), excludedSiddha: tokenOf(d.excluded_siddha), qualified: d.qualified === true } : null,
  };
}
const cellText = (v, i) => (i === 0 ? tokenOf(v) : i <= 2 ? String(v ?? "") : v === null || v === undefined ? "—" : fmtToken(tokenOf(v), NUMERIC_DP[i] ?? 2));

// ---- blocked / diagnostic states -----------------------------------------------------------------------------------------------------
export function wipGateHtml(sec, { live = true } = {}) {
  const info = statusInfo(sec?.status || "UNAVAILABLE");
  const why = sec?.status === "WITHHELD" ? "Your permissions do not include the WIP statement." : reasonLabel(sec?.reason) || "No approved cutoff evidence.";
  return `<section class="pw-gate" role="status"><div class="pw-gate-ic" aria-hidden="true">⛔</div><div><h2>The WIP Statement cannot be issued yet</h2><p>${chip(info.label, info.tone)} <b>${esc(why)}</b></p><p>The server issues this statement only for a month with an approved, reconciled close and Finance approval. The client cannot override that gate and shows no figures that are not certified. The Daily, Weekly and Monthly reports are independent of this statement.</p>${live ? `<p class="pr-fine">Checked just now against the live server. Nothing has been generated or recorded.</p>` : ""}</div></section>`;
}

// ---- formal statement HTML -----------------------------------------------------------------------------------------------------------
export function wipHtml(doc, { diagnostic = false } = {}) {
  const w = wipModel(doc);
  const end = doc.to;
  const head = `<header class="pw-head"><div class="pw-org">SASV · Production</div><h1>Monthly Consolidated WIP Statement</h1><p class="pw-asat">Statement for the month of <b>${esc(periodLabel("wip", end))}</b> · closing position at <b>${esc(fmtDate(end))}</b>${w.cutoff ? ` · cutoff ${esc(fmtInstant(w.cutoff))}` : ""}</p><dl class="pw-meta"><div><dt>Report</dt><dd>${esc(doc.report_id || "")}</dd></div><div><dt>Revision</dt><dd>${esc(w.revision || "—")}</dd></div><div><dt>Status</dt><dd>${chip(statusInfo(w.status).label, statusInfo(w.status).tone)}</dd></div><div><dt>Units</dt><dd>Values in INR · rates in INR per reported UOM</dd></div></dl></header>`;
  const banner = diagnostic || !w.certified ? `<p class="pw-banner" role="alert">${diagnostic ? "DIAGNOSTIC VIEW — NOT CERTIFIED. Not for issue, bank or Finance use." : "NOT CERTIFIED."}</p>` : "";
  const thead = `<thead><tr><th rowspan="2" class="pw-sn">SN</th><th rowspan="2" class="pw-item">Item</th><th rowspan="2" class="pw-uom">UOM</th>${GROUPS.map((g) => `<th colspan="3" class="pw-grp"><b>${esc(g.title)}</b><small>${esc(g.sub)}</small></th>`).join("")}<th rowspan="2" class="pw-tot">Total Value</th></tr><tr>${GROUPS.map(() => `<th class="n">Quantity</th><th class="n">Rate</th><th class="n">Value</th>`).join("")}</tr></thead>`;
  const body = w.rows.map((r) => `<tr>${r.map((v, i) => `<td class="${i === 1 ? "pw-item" : i === 2 ? "pw-uom" : i === 0 ? "pw-sn" : "n"}${i >= 3 && /^-?0(\.0+)?$/.test(tokenOf(v) || "") ? " z" : ""}">${esc(cellText(v, i))}</td>`).join("")}</tr>`).join("");
  const t = w.totals;
  const tv = (i) => (t && t[i] !== null && t[i] !== undefined ? esc(fmtToken(tokenOf(t[i]), 2)) : "—");
  const tfoot = `<tfoot><tr class="pw-total"><td colspan="3">Total</td><td></td><td></td><td class="n">${tv(0)}</td><td></td><td></td><td class="n">${tv(1)}</td><td></td><td></td><td class="n">${tv(2)}</td><td class="n">${tv(3)}</td></tr></tfoot>`;
  const c = w.control;
  const foot = `<footer class="pw-foot"><p>${esc(String(w.rows.length))} items · rates and values as supplied by the certified close · display is rounded (quantity 3 decimals, rate and value 2); the spreadsheet carries the exact figures.</p>${c ? `<p class="pr-fine">Control: ${esc(c.matched)} of ${esc(c.items)} items matched the reference; ${esc(String(c.review.length))} review items; missing rates ${esc(c.missingRates)}; missing deductions ${esc(c.missingDeductions)}; unit conflicts ${esc(c.unitConflicts)}; repeated keys ${esc(c.repeated)}; excluded Siddha lines ${esc(c.excludedSiddha)}.</p>` : ""}</footer>`;
  return `<article class="pw-doc${w.certified && !diagnostic ? "" : " pw-diag"}" data-report="${esc(doc.report_id || "")}">${head}${banner}<div class="pw-tablewrap"><table class="pw-tbl">${thead}<tbody>${body}</tbody>${tfoot}</table></div>${foot}</article>`;
}

// ---- WhatsApp infographic: the certified totals only, exactly as the server supplied them (no arithmetic here) -----------------------------------
export function wipSummaryHtml(doc, foot = "") {
  const w = wipModel(doc), t = w.totals, c = w.control;
  const tv = (i) => (t && t[i] !== null && t[i] !== undefined ? esc(fmtToken(tokenOf(t[i]), 2)) : "—");
  const tiles = GROUPS.map((g, i) => `<li><span>${esc(g.title)}</span><b>₹ ${tv(i)}</b><small>${esc(g.sub)}</small></li>`).join("");
  const st = statusInfo(w.status);
  return `<div class="pr-card pr-infographic pr-ig-wip" data-card="infographic"><header class="pr-mast"><span class="pr-mast-kick">Finance · monthly</span><h1>Consolidated WIP Statement</h1><div class="pr-mast-period">${esc(periodLabel("wip", doc.to))}<span> · closing position at ${esc(fmtDate(doc.to))}</span></div><div class="pr-mast-chips">${chip(st.label, st.tone)}<span class="pr-mast-id">${esc(doc.report_id || "")}</span></div></header><section class="pr-ig-sec"><p class="pr-ig-lead">Total value of work in process</p><p class="pr-ig-big">₹ ${tv(3)}</p><ul class="pr-ig-tiles">${tiles}</ul><p class="pr-fine">${esc(String(w.rows.length))} items${c ? ` · ${esc(c.matched)} of ${esc(c.items)} matched the reference · ${esc(String(c.review.length))} for review` : ""}. The formal statement, with every item, rate and value, is in the PDF.</p></section>${foot}</div>`;
}

// ---- XLSX (office open xml) ---------------------------------------------------------------------------------------------------------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (u8) => { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function zipStore(files) {
  const enc = new TextEncoder(); const parts = []; const central = []; let off = 0;
  const u16 = (n) => [n & 255, (n >> 8) & 255], u32 = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
  for (const [name, content] of files) {
    const nb = enc.encode(name), data = typeof content === "string" ? enc.encode(content) : content, crc = crc32(data);
    const lh = Uint8Array.from([0x50, 0x4b, 3, 4, ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(nb.length), ...u16(0)]);
    parts.push(lh, nb, data);
    central.push(Uint8Array.from([0x50, 0x4b, 1, 2, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(nb.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), nb);
    off += lh.length + nb.length + data.length;
  }
  const cdStart = off; let cdLen = 0; for (const c of central) { parts.push(c); cdLen += c.length; }
  parts.push(Uint8Array.from([0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...u16(files.length), ...u16(files.length), ...u32(cdLen), ...u32(cdStart), 0, 0]));
  const total = parts.reduce((a, p) => a + p.length, 0); const out = new Uint8Array(total); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
const xe = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
const COLL = (i) => String.fromCharCode(65 + i);

export function wipXlsx(doc) {
  const w = wipModel(doc);
  if (!w.certified || !w.hasData) throw new Error("The WIP statement is not CERTIFIED; no spreadsheet is produced.");
  const n = w.rows.length;
  const rowsXml = [];
  const s = (ref, text, style = 0) => `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xe(text)}</t></is></c>`;
  const v = (ref, token, style) => (token === null || token === undefined ? `<c r="${ref}" s="${style}"/>` : `<c r="${ref}" s="${style}"><v>${xe(tokenOf(token))}</v></c>`);
  rowsXml.push(`<row r="1" ht="24" customHeight="1">${s("A1", "SASV · Monthly Consolidated WIP Statement", 1)}</row>`);
  rowsXml.push(`<row r="2">${s("A2", `Month: ${periodLabel("wip", doc.to)} · closing position ${fmtDate(doc.to)} · cutoff ${w.cutoff || "—"} · revision ${w.revision || "—"} · ${doc.report_id}`, 2)}</row>`);
  rowsXml.push(`<row r="3">${s("A3", "Values in INR; rates in INR per reported UOM. Exact figures as supplied by the certified server close.", 2)}</row>`);
  // header rows 5 and 6
  const gh = GROUPS.map((g, gi) => s(`${COLL(3 + gi * 3)}5`, `${g.title} (${g.sub})`, 3) + s(`${COLL(4 + gi * 3)}5`, "", 3) + s(`${COLL(5 + gi * 3)}5`, "", 3)).join("");
  rowsXml.push(`<row r="5" ht="30" customHeight="1">${s("A5", "SN", 3)}${s("B5", "Item", 3)}${s("C5", "UOM", 3)}${gh}${s("M5", "Total Value", 3)}</row>`);
  rowsXml.push(`<row r="6">${s("A6", "", 3)}${s("B6", "", 3)}${s("C6", "", 3)}${[0, 1, 2].map((gi) => s(`${COLL(3 + gi * 3)}6`, "Quantity", 3) + s(`${COLL(4 + gi * 3)}6`, "Rate", 3) + s(`${COLL(5 + gi * 3)}6`, "Value", 3)).join("")}${s("M6", "", 3)}</row>`);
  const style = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
  w.rows.forEach((r, i) => {
    const rn = 7 + i;
    const cells = r.map((c, ci) => (ci === 1 || ci === 2 ? s(`${COLL(ci)}${rn}`, c, ci === 1 ? 4 : 5) : v(`${COLL(ci)}${rn}`, c, ci === 0 ? 6 : [3, 6, 9].includes(ci) ? 7 : [4, 7, 10].includes(ci) ? 8 : 9)));
    rowsXml.push(`<row r="${rn}">${cells.join("")}</row>`);
  });
  const tr = 7 + n;
  const T = (i) => (w.totals && w.totals[i] !== null && w.totals[i] !== undefined ? tokenOf(w.totals[i]) : null);
  rowsXml.push(`<row r="${tr}">${s(`A${tr}`, "Total", 10)}${s(`B${tr}`, "", 10)}${s(`C${tr}`, "", 10)}${["D", "E", "F", "G", "H", "I", "J", "K", "L"].map((c) => (c === "F" ? v(`F${tr}`, T(0), 11) : c === "I" ? v(`I${tr}`, T(1), 11) : c === "L" ? v(`L${tr}`, T(2), 11) : s(`${c}${tr}`, "", 10))).join("")}${v(`M${tr}`, T(3), 11)}</row>`);
  const merges = [`A5:A6`, `B5:B6`, `C5:C6`, `D5:F5`, `G5:I5`, `J5:L5`, `M5:M6`];
  const widths = [6, 34, 7, 12, 11, 14, 12, 11, 14, 12, 11, 14, 16];
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="6" topLeftCell="A7" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((x, i) => `<col min="${i + 1}" max="${i + 1}" width="${x}" customWidth="1"/>`).join("")}</cols><sheetData>${rowsXml.join("")}</sheetData><mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells><pageMargins left="0.4" right="0.4" top="0.7" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/><headerFooter><oddHeader>&amp;L&amp;"Arial,Bold"SASV Monthly Consolidated WIP Statement&amp;R${xe(doc.report_id)}</oddHeader><oddFooter>&amp;LValues in INR&amp;CPage &amp;P of &amp;N&amp;R${xe(w.revision || "")}</oddFooter></headerFooter></worksheet>`;
  const c = w.control;
  const ctl = [["Report", doc.report_id], ["Month", periodLabel("wip", doc.to)], ["Cutoff", w.cutoff || ""], ["Revision", w.revision || ""], ["Status", w.status], ["Generated", doc.generated_at || ""], ["Items", c?.items], ["Matched", c?.matched], ["Review items", String(c?.review.length ?? "")], ["Missing rates", c?.missingRates], ["Missing deductions", c?.missingDeductions], ["Unit conflicts", c?.unitConflicts], ["Repeated keys", c?.repeated], ["First-rate delta", c?.firstRateDelta], ["ABS effect", c?.absEffect], ["Excluded Siddha lines", c?.excludedSiddha]];
  const sheet2 = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="1" width="26" customWidth="1"/><col min="2" max="2" width="60" customWidth="1"/></cols><sheetData>${ctl.map((r, i) => `<row r="${i + 1}">${s(`A${i + 1}`, r[0], 3)}${s(`B${i + 1}`, r[1] ?? "", 4)}</row>`).join("")}</sheetData></worksheet>`;
  const numFmts = `<numFmts count="3"><numFmt numFmtId="164" formatCode="#,##0.000"/><numFmt numFmtId="165" formatCode="#,##0.00"/><numFmt numFmtId="166" formatCode="#,##0.00;[Red]-#,##0.00"/></numFmts>`;
  const font = (b, sz, col) => `<font>${b ? "<b/>" : ""}<sz val="${sz}"/><color rgb="${col}"/><name val="Arial"/></font>`;
  const fills = `<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF14263B"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEFEAE0"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE6F0EC"/></patternFill></fill></fills>`;
  const borders = `<borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFB9B2A3"/></left><right style="thin"><color rgb="FFB9B2A3"/></right><top style="thin"><color rgb="FFB9B2A3"/></top><bottom style="thin"><color rgb="FFB9B2A3"/></bottom><diagonal/></border><border><left style="thin"><color rgb="FF14263B"/></left><right style="thin"><color rgb="FF14263B"/></right><top style="medium"><color rgb="FF14263B"/></top><bottom style="medium"><color rgb="FF14263B"/></bottom><diagonal/></border></borders>`;
  const xf = (num, font_, fill, border, h = "left") => `<xf numFmtId="${num}" fontId="${font_}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${h}" vertical="center" wrapText="1"/></xf>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${numFmts}<fonts count="4">${font(0, 10, "FF14263B")}${font(1, 14, "FF14263B")}${font(0, 9, "FF55606E")}${font(1, 10, "FF14263B")}</fonts>${fills}${borders}<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="12">${xf(0, 0, 0, 0)}${xf(0, 1, 0, 0)}${xf(0, 2, 0, 0)}${xf(0, 3, 3, 1, "center")}${xf(0, 0, 0, 1)}${xf(0, 0, 0, 1, "center")}${xf(1, 0, 0, 1, "center")}${xf(164, 0, 0, 1, "right")}${xf(165, 0, 0, 1, "right")}${xf(165, 0, 0, 1, "right")}${xf(0, 3, 4, 2)}${xf(166, 3, 4, 2, "right")}</cellXfs></styleSheet>`;
  const files = [
    ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="WIP Statement" sheetId="1" r:id="rId1"/><sheet name="Control" sheetId="2" r:id="rId2"/></sheets><definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">'WIP Statement'!$5:$6</definedName></definedNames></workbook>`],
    ["xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", styles], ["xl/worksheets/sheet1.xml", sheet], ["xl/worksheets/sheet2.xml", sheet2],
  ];
  return zipStore(files);
}

// ---- PDF (landscape A4, vector text, repeated header, page numbers) --------------------------------------------------------------------
export function wipPdf(doc) {
  const w = wipModel(doc);
  if (!w.certified || !w.hasData) throw new Error("The WIP statement is not CERTIFIED; no PDF is produced.");
  const pdf = new PdfDoc({ title: `SASV Monthly Consolidated WIP Statement ${doc.report_id}`, subject: doc.report_id });
  const PW = 841.89, PH = 595.28, M = 28;
  const colW = [24, 150, 30, 52, 44, 62, 52, 44, 62, 52, 44, 62, 78];
  const scale = (PW - 2 * M) / colW.reduce((a, b) => a + b, 0);
  const cw = colW.map((x) => x * scale);
  const xs = cw.reduce((acc, x, i) => (acc.push((acc[i] ?? M) + x), acc), [M]).slice(0, -1);
  xs.unshift(M); xs.length = 13;
  const x0 = (i) => M + cw.slice(0, i).reduce((a, b) => a + b, 0);
  const rowH = 14.2, headTop = 74, headH = 36;
  const perPage = Math.floor((PH - headTop - headH - 40) / rowH);
  const pages = Math.max(1, Math.ceil(w.rows.length / perPage));
  const ink = "#14263b";
  const drawHead = (pg, n) => {
    pg.text(M, 34, "SASV · Production", { size: 8, bold: true, color: "#1d5c4d" });
    pg.text(M, 52, "Monthly Consolidated WIP Statement", { size: 15, bold: true, color: ink });
    pg.text(M, 65, `Month: ${periodLabel("wip", doc.to)} · closing position ${fmtDate(doc.to)} · revision ${w.revision || "-"} · values in INR, rates in INR per reported UOM`, { size: 7.5, color: "#55606e" });
    pg.text(PW - M, 34, doc.report_id, { size: 8, align: "right", color: "#55606e" });
    pg.text(PW - M, 52, `${statusInfo(w.status).label}`, { size: 9, bold: true, align: "right", color: "#1d5c4d" });
    // header block
    pg.rect(M, headTop, PW - 2 * M, headH, { fill: "#14263b" });
    const hd = (i, j, t, sub) => { const wid = x0(j + 1) - x0(i); pg.text(x0(i) + wid / 2, headTop + (sub ? 11 : 20), t, { size: 7.5, bold: true, color: "#ffffff", align: "center", maxW: wid - 3 }); if (sub) pg.text(x0(i) + wid / 2, headTop + 20, sub, { size: 6, color: "#cfd8e2", align: "center", maxW: wid - 3 }); };
    hd(0, 0, "SN"); hd(1, 1, "Item"); hd(2, 2, "UOM");
    GROUPS.forEach((g, gi) => { const a = 3 + gi * 3; hd(a, a + 2, g.title, g.sub); pg.line(x0(a), headTop + 24, x0(a + 3), headTop + 24, { color: "#7a8a9c", lw: 0.4 }); ["Quantity", "Rate", "Value"].forEach((t, k) => pg.text(x0(a + k) + cw[a + k] - 3, headTop + 33, t, { size: 6.8, bold: true, color: "#ffffff", align: "right" })); });
    hd(12, 12, "Total Value");
    pg.line(M, PH - 30, PW - M, PH - 30, { color: "#b9b2a3", lw: 0.4 });
    pg.text(M, PH - 19, `${w.status === "CERTIFIED" ? "Certified statement" : "Not certified"} · generated ${fmtInstant(doc.generated_at)}`, { size: 7, color: "#55606e" });
    pg.text(PW - M, PH - 19, `Page ${n} of ${pages}`, { size: 7.5, bold: true, align: "right", color: ink });
  };
  for (let p = 0; p < pages; p++) {
    const pg = pdf.addPage(PW, PH);
    drawHead(pg, p + 1);
    const slice = w.rows.slice(p * perPage, (p + 1) * perPage);
    slice.forEach((r, i) => {
      const y = headTop + headH + i * rowH;
      if (i % 2) pg.rect(M, y, PW - 2 * M, rowH, { fill: "#f6f3ec" });
      r.forEach((v, ci) => {
        const t = cellText(v, ci);
        if (ci === 0) pg.text(x0(0) + cw[0] / 2, y + 9.8, t, { size: 7, align: "center" });
        else if (ci === 1) pg.text(x0(1) + 3, y + 9.8, t, { size: 7.2, maxW: cw[1] - 6 });
        else if (ci === 2) pg.text(x0(2) + cw[2] / 2, y + 9.8, t, { size: 7, align: "center" });
        else pg.text(x0(ci) + cw[ci] - 3, y + 9.8, t, { size: 7, align: "right", color: /^-?0(\.0+)?$/.test(tokenOf(v) || "") ? "#9aa3ad" : "#000000", bold: ci === 12 });
      });
    });
    pg.line(M, headTop + headH + slice.length * rowH, PW - M, headTop + headH + slice.length * rowH, { color: "#14263b", lw: 0.6 });
    if (p === pages - 1) {
      const y = headTop + headH + slice.length * rowH + 2;
      pg.rect(M, y, PW - 2 * M, 16, { fill: "#e6f0ec" });
      pg.text(M + 4, y + 11, "Total", { size: 8.5, bold: true });
      [[5, 0], [8, 1], [11, 2], [12, 3]].forEach(([ci, ti]) => pg.text(x0(ci) + cw[ci] - 3, y + 11, w.totals?.[ti] === null || w.totals?.[ti] === undefined ? "-" : fmtToken(tokenOf(w.totals[ti]), 2), { size: 8.5, bold: true, align: "right" }));
      pg.text(M, y + 30, "Display is rounded (quantity 3 decimals; rate and value 2). The spreadsheet carries the exact figures. Rates are INR per reported UOM. No rate, conversion or adjustment is applied by the client.", { size: 6.8, color: "#55606e" });
    }
  }
  return pdf.toBytes();
}
export { fitText, textWidth, isoWeekday };
