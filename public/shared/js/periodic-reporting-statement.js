// Periodic Reporting — Manufacturing Inventory Statement (departmental).
// Production prepares this statement for Finance review; Finance consolidates, reconciles, approves and submits it onward. Nothing here is a bank document and
// Finance approval is not a prerequisite for preparing it. One combined table (stage, product, detail, UOM, quantity, rate, value), a clean A4 PDF and a CSV.
//
// The server is the only source of every figure. This module formats and lays out: it never looks up a rate, converts a unit, sums a value or invents a missing
// quantity, rate or value. A missing figure stays blank ("—" on screen, an empty cell in the CSV); a total is shown only when the server supplied it for a complete statement.
// Two payload shapes are accepted from sections.wip.data of ei_periodic_report_document_v1:
//   BANK_MANUFACTURING_CLOSE_V1                    the existing server close (qualified; every figure present). Its bank-issue fields are the server's own safeguard and stay there.
//   DEPARTMENTAL_MANUFACTURING_STATEMENT_V1        the departmental statement requested under server PR #638 (see PERIODIC_REPORTING_DEPARTMENTAL_STATEMENT_CONTRACT_20261218.md):
//                                                  historical-cutoff rows, figures may be null with a reason, no bank total and no bank-issue right.
import { tokenOf, fmtToken, fmtDate, fmtInstant, periodLabel } from "./periodic-reporting-contract.js?v=20261219-pr17";
import { esc } from "./periodic-reporting-charts.js?v=20261219-pr17";
import { PdfDoc } from "./periodic-reporting-pdf.js?v=20261219-pr17";

export const BANK_CONTRACT = "BANK_MANUFACTURING_CLOSE_V1";
export const DEPT_CONTRACT = "DEPARTMENTAL_MANUFACTURING_STATEMENT_V1";
export const STAGES = Object.freeze([["WIP", "Work in process"], ["FG_BULK", "Finished bulk"], ["BOTTLED", "Bottled stock"]]);
export const STAGE_TOKENS = Object.freeze(STAGES.map((s) => s[0]));
export const stageLabel = (t) => (STAGES.find((s) => s[0] === t) || [, String(t || "Unknown stage").replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase())])[1];
export const SUBSTAGE_LABEL = Object.freeze({ RM_COMPLETE: "Raw material complete", RM_PENDING: "Raw material pending", BULK: "Bulk", PACKED: "Packed" });
export const DEFAULT_STAGES = Object.freeze([...STAGE_TOKENS]);
/** Display precision. The source figures are never altered: the CSV carries them exactly as the server sent them. */
export const DP = Object.freeze({ qty: 3, rate: 4, value: 2 });

/** The seven non-empty combinations in canonical order (the server's own order is WIP, FG_BULK, BOTTLED). */
export function stageCombinations() {
  const out = [];
  for (let m = 1; m < 8; m++) out.push(STAGE_TOKENS.filter((_, i) => m & (1 << i)));
  return out;
}
/** A selection in canonical order, or null when it is empty, contains an unknown token or repeats one. Callers never send anything else. */
export function normalizeStages(list) {
  if (!Array.isArray(list) || !list.length) return null;
  if (list.some((x) => !STAGE_TOKENS.includes(x)) || new Set(list).size !== list.length) return null;
  return STAGE_TOKENS.filter((t) => list.includes(t));
}
export const scopeText = (selected) => {
  const s = normalizeStages(selected); if (!s) return "No stage selected";
  const out = STAGE_TOKENS.filter((t) => !s.includes(t));
  return `${s.map(stageLabel).join(", ")}${out.length ? ` only (excluded: ${out.map(stageLabel).join(", ")})` : " (all stages)"}`;
};

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
const tok = (v) => (v === null || v === undefined || v === "" ? null : tokenOf(v));
const isTok = (v) => { const t = tok(v); return t !== null && /^-?\d+(\.\d+)?$/.test(t); };
const present = (v) => v !== null && v !== undefined && v !== "";
const shown = (v, dp) => (isTok(v) ? fmtToken(tok(v), dp) : "—");
export const money = (v) => shown(v, DP.value);
export const qty = (v) => shown(v, DP.qty);
export const rate = (v) => shown(v, DP.rate);
const text = (v) => (v === null || v === undefined || v === "" ? "—" : String(v));
const basisText = (v) => (present(v) ? String(v).replace(/_/g, " ").toLowerCase() : "—");
const RATE_FIELDS = ["quantity", "rate", "value_exact"];
export const CLASS_LABEL = Object.freeze({ ESTABLISHED: "Established", PROVISIONAL: "Provisional", UNAVAILABLE: "Unavailable", STANDARD_COST_ESTIMATE: "Estimate" });
const isProv = (r) => r.valuation_class === "PROVISIONAL";
const rowKey = (r) => (present(r.row_key) ? String(r.row_key) : present(r.component_key) ? String(r.component_key) : [r.stage, r.product_id ?? "", r.sku_id ?? "", r.batch_number ?? "", r.substage ?? "", r.uom ?? ""].join("|"));

// ---- the statement, validated ---------------------------------------------------------------------------------------------------------------
/** { state: "OK" | "NOT_AVAILABLE" | "INVALID", why, data, selected, excluded, rows, totals, complete }. OK only for an internally consistent statement for EXACTLY the requested stages. */
export function statementOf(doc, requested) {
  const want = normalizeStages(requested);
  const s = doc?.sections?.wip, d = obj(s?.data);
  if (!want) return { state: "INVALID", why: "No valid stage selection was supplied." };
  if (!d) return { state: "NOT_AVAILABLE", why: "The server returned no manufacturing statement for this month." };
  const bank = d.contract === BANK_CONTRACT, dept = d.contract === DEPT_CONTRACT;
  if (!bank && !dept) return { state: "INVALID", why: "The server did not return a recognised manufacturing statement." };
  if (bank && (d.qualified !== true || d.bank_issue_allowed !== true)) return { state: "NOT_AVAILABLE", why: "The server has not released this statement." };
  if (dept && (d.bank_issue_allowed !== false || present(d.bank_total) || present(d.bank_total_exact))) return { state: "INVALID", why: "The departmental statement carried a bank total or an issue right it must not have, so it is not shown." };
  if (!Array.isArray(d.selected_stages) || !Array.isArray(d.excluded_stages)) return { state: "INVALID", why: "The statement did not say which stages it covers." };
  if ([...d.selected_stages, ...d.excluded_stages].some((x) => !STAGE_TOKENS.includes(x))) return { state: "INVALID", why: "The statement named a stage this report does not recognise." };
  if (new Set(d.selected_stages).size !== d.selected_stages.length || new Set(d.excluded_stages).size !== d.excluded_stages.length) return { state: "INVALID", why: "The statement repeated a stage." };
  const sel = normalizeStages(d.selected_stages), exc = STAGE_TOKENS.filter((t) => d.excluded_stages.includes(t));
  if (!sel || sel.join() !== want.join() || d.selected_stages.join() !== sel.join()) return { state: "INVALID", why: "The statement does not cover exactly the stages that were requested." };
  if (exc.join() !== STAGE_TOKENS.filter((t) => !sel.includes(t)).join() || exc.length !== d.excluded_stages.length) return { state: "INVALID", why: "The excluded stages do not match the selection." };
  if (!present(d.period_end) || !present(d.cutoff)) return { state: "INVALID", why: "The statement did not state its closing date and cutoff." };
  if (!Array.isArray(d.rows) || d.rows.some((r) => !obj(r))) return { state: "INVALID", why: "The statement rows were not supplied." };
  const rows = d.rows, seen = new Set();
  for (const r of rows) {
    if (!sel.includes(r.stage)) return { state: "INVALID", why: "A statement row is outside the selected stages." };
    if (!present(r.product_id) && !present(r.product_name)) return { state: "INVALID", why: "A statement row has no product identity." };
    const k = rowKey(r); if (seen.has(k)) return { state: "INVALID", why: "The statement repeated a line, so it was not used." };
    seen.add(k);
    for (const f of [...RATE_FIELDS, "pending_rm_value", "value_provisional"]) if (present(r[f]) && !isTok(r[f])) return { state: "INVALID", why: `A statement row carried a ${f.replace(/_/g, " ")} that is not an exact number.` };
    if (bank && RATE_FIELDS.some((f) => !isTok(r[f]))) return { state: "INVALID", why: "A line of the approved close has no exact quantity, rate or value." };
    if (dept && present(r.estimated_value) && !isTok(r.estimated_value)) return { state: "INVALID", why: "A line carried a standard-cost estimate that is not an exact number." };
    if (dept && r.value_basis === "STANDARD_COST_ESTIMATE" && present(r.value_exact)) return { state: "INVALID", why: "A standard-cost estimate was presented as an evidenced value." };
    if (dept && present(r.estimated_value) && r.value_basis !== "STANDARD_COST_ESTIMATE") return { state: "INVALID", why: "An estimate was not labelled as a standard-cost estimate." };
    if (dept && present(r.value_provisional) && (!isProv(r) || present(r.value_exact) || !isTok(r.quantity) || !isTok(r.rate))) return { state: "INVALID", why: "A provisional value was presented without the quantity and rate it rests on, or alongside an established value." };
    if (dept && isProv(r) && !isTok(r.value_provisional)) return { state: "INVALID", why: "A provisional line carried no exact provisional value." };
    if (dept && present(r.valuation_class) && !Object.keys(CLASS_LABEL).includes(r.valuation_class)) return { state: "INVALID", why: "A line carried a valuation class this report does not recognise." };
    if (dept && ((present(r.value_exact) && (!isTok(r.quantity) || !isTok(r.rate))) )) return { state: "INVALID", why: "A line carries a value without the quantity and rate it rests on." };
  }
  const ss = obj(d.stage_status), notices = [];
  if (dept && ss) {
    for (const t of sel) {
      const e = obj(ss[t]);
      if (!e || !["AVAILABLE", "NOT_ESTABLISHED"].includes(e.status)) return { state: "INVALID", why: "The statement did not say whether each stage could be established." };
      if (e.status === "AVAILABLE") {
        const stageRows = rows.filter((r) => r.stage === t), allValued = stageRows.every((r) => isTok(r.value_exact));
        if (e.complete === true && (!allValued || Number(e.excluded_exception_keys || 0) > 0 || e.value_basis === "STANDARD_COST_ESTIMATE" && stageRows.length)) return { state: "INVALID", why: "A stage is called complete although it has unvalued, estimated or excluded lines." };
        if (present(d.stage_totals?.[t]) && e.complete !== true) return { state: "INVALID", why: "A stage total was supplied for a stage that is not complete." };
        if (Number(e.excluded_exception_keys || 0) > 0) notices.push({ stage: t, reason: "EXCLUDED_EXCEPTION_KEYS", keys: Number(e.excluded_exception_keys), note: true });
        if (e.value_basis === "STANDARD_COST_ESTIMATE" && stageRows.length) notices.push({ stage: t, reason: "STANDARD_COST_ESTIMATE", estimate: true });
        if (d.totals_complete === true && e.complete !== true) return { state: "INVALID", why: "The statement claims complete totals although a stage is not complete." };
      }
      if (e.status === "NOT_ESTABLISHED") {
        if (rows.some((r) => r.stage === t)) return { state: "INVALID", why: "A stage that is not established still carried lines." };
        if (d.totals_complete === true) return { state: "INVALID", why: "The statement claims complete totals although a stage is not established." };
        notices.push({ stage: t, reason: present(e.reason) ? String(e.reason) : "NOT_ESTABLISHED" });
      }
    }
  }
  const vt = dept ? obj(d.valuation_totals) : null;
  if (vt) {
    for (const f of ["established_total", "provisional_total", "established_and_provisional_total"]) if (present(vt[f]) && !isTok(vt[f])) return { state: "INVALID", why: "A valuation subtotal was not an exact number." };
    if (present(vt.established_and_provisional_total) && (Number(vt.unavailable_lines || 0) > 0 || Number(vt.excluded_exception_keys || 0) > 0 || vt.stage_unavailable === true)) return { state: "INVALID", why: "A combined total was supplied although lines are unavailable or excluded." };
    if (vt.wip_estimate_included === true) return { state: "INVALID", why: "A work-in-process estimate was included in a valuation total." };
  }
  const totals = obj(d.stage_totals) || {};
  if (Object.keys(totals).some((k) => !sel.includes(k)) || Object.values(totals).some((v) => present(v) && !isTok(v))) return { state: "INVALID", why: "The stage totals do not match the selected stages." };
  let complete, grand = null;
  if (bank) {
    if (!sel.every((t) => isTok(totals[t])) || !isTok(d.bank_total_exact) || !isTok(d.bank_total)) return { state: "INVALID", why: "The stage totals or the total were not supplied exactly." };
    complete = true; grand = d.bank_total;
  } else {
    if (typeof d.totals_complete !== "boolean") return { state: "INVALID", why: "The statement did not say whether its totals are complete." };
    const unvalued = rows.filter((r) => !isTok(r.value_exact)).length;
    if (d.totals_complete && unvalued) return { state: "INVALID", why: "The statement claims complete totals although some lines have no value." };
    if (d.totals_complete && (!sel.every((t) => isTok(totals[t])) || !isTok(d.statement_total))) return { state: "INVALID", why: "The statement claims complete totals but did not supply them." };
    complete = d.totals_complete; grand = complete ? d.statement_total : null;
  }
  const order = (r) => sel.indexOf(r.stage);
  const sorted = rows.map((r, i) => [r, i]).sort((a, b) => order(a[0]) - order(b[0]) || a[1] - b[1]).map((x) => x[0]); // stage in canonical order, the server's order within a stage
  return { state: "OK", notices, footer: dept && present(obj(d.valuation)?.footer) ? String(d.valuation.footer) : "", data: d, selected: sel, excluded: exc, rows: sorted, totals, complete, grand, contract: d.contract, vt, classes: classCounts(rows), unvalued: rows.filter((r) => !isTok(r.value_exact)).length };
}

const classCounts = (rows) => rows.reduce((a, r) => { if (r.stage !== "WIP" && present(r.valuation_class)) a[r.valuation_class] = (a[r.valuation_class] || 0) + 1; return a; }, {});
// ---- the combined table, one model for the screen, the PDF and the CSV ---------------------------------------------------------------------------
export const detailOf = (r) => [r.sku_name ? `SKU ${r.sku_name}` : null, r.batch_number ? `Batch ${r.batch_number}` : null, r.substage ? SUBSTAGE_LABEL[r.substage] || String(r.substage).replace(/_/g, " ").toLowerCase() : null].filter(Boolean).join(" · ");
const productOf = (r) => r.product_name || (r.product_id != null ? `Product ${r.product_id}` : "Product not identified");
/** The displayed cells of every line, exactly as the screen and the PDF print them. */
export function tableModel(st) {
  return st.rows.map((r) => ({ stage: stageLabel(r.stage), product: productOf(r), detail: detailOf(r) || "—", uom: text(r.uom), qty: qty(r.quantity), rate: rate(r.rate), value: isProv(r) ? `prov. ${money(r.value_provisional)}` : !isTok(r.value_exact) && isTok(r.estimated_value) ? `est. ${money(r.estimated_value)}` : money(r.value_exact), cls: CLASS_LABEL[r.valuation_class] || "", basis: basisText(r.rate_basis), note: isProv(r) ? "Provisional: reviewed rate warnings, not accepted" : !isTok(r.value_exact) ? (isTok(r.estimated_value) ? "Standard-cost estimate, not an evidenced value" : reasonText(r)) : "" }));
}
const reasonText = (r) => (present(r.valuation_reason) ? String(r.valuation_reason).replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase()) : present(r.unvalued_reason) ? String(r.unvalued_reason).replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase()) : !isTok(r.quantity) ? "Quantity not available" : !isTok(r.rate) ? "No rate available" : "Value not available");
export const totalsRows = (st) => {
  const out = [], est = obj(st.data?.estimate_totals) || {};
  for (const t of st.selected) if (isTok(st.totals[t])) out.push([`${stageLabel(t)} ${st.complete ? "total" : "total (this stage only)"}`, money(st.totals[t])]);
  if (st.complete) out.push(["Statement total", money(st.grand)]);
  const vt = st.vt;
  if (vt && !st.complete) {
    for (const t of st.selected) { const e = obj(st.data?.stage_status?.[t]); if (e && t !== "WIP" && isTok(e.established_subtotal)) out.push([`${stageLabel(t)} established subtotal`, money(e.established_subtotal)]), Number(e.provisional_lines || 0) ? out.push([`${stageLabel(t)} provisional subtotal (separate)`, `prov. ${money(e.provisional_subtotal)}`]) : 0; }
    if (isTok(vt.established_total) && st.selected.some((t) => t !== "WIP")) out.push(["Established total, stages shown", money(vt.established_total)]);
    if (isTok(vt.provisional_total) && Number(st.classes.PROVISIONAL || 0) > 0) out.push(["Provisional total (separate, not established)", `prov. ${money(vt.provisional_total)}`]);
    if (isTok(vt.established_and_provisional_total)) out.push(["Established plus provisional", money(vt.established_and_provisional_total)]);
  }
  for (const t of st.selected) if (isTok(est[t])) out.push([`${stageLabel(t)} standard-cost estimate (not in any total)`, `est. ${money(est[t])}`]);
  return out;
};
export const ROUNDING_NOTE = `Quantities are shown to ${DP.qty} decimals, rates to ${DP.rate} and values to ${DP.value}, rounded for display. The CSV carries the source figures unrounded. A dash means the figure is not available; it is not zero.`;
const classLine = (st) => { const c = st.classes || {}, n = (k) => Number(c[k] || 0); return (n("ESTABLISHED") + n("PROVISIONAL") + n("UNAVAILABLE")) ? `${n("ESTABLISHED")} established, ${n("PROVISIONAL")} provisional, ${n("UNAVAILABLE")} unavailable` : ""; };
const whyNoTotal = (st) => [st.unvalued ? `${st.unvalued} line${st.unvalued === 1 ? " has" : "s have"} no value yet` : "", (st.notices || []).filter((n) => !n.note && !n.estimate).length ? `${st.notices.filter((n) => !n.note && !n.estimate).length} stage${st.notices.filter((n) => !n.note && !n.estimate).length === 1 ? " is" : "s are"} not established` : "", (st.notices || []).some((n) => n.estimate) ? "work in process is only a standard-cost estimate" : "", (st.notices || []).some((n) => n.note) ? "some stock keys are excluded as exceptions" : ""].filter(Boolean).join(" and ") || "the statement is incomplete";
export const noticeLines = (st) => (st.notices || []).map((n) => n.estimate ? `${stageLabel(n.stage)} is shown at standard batch cost (full batch quantity at the raw-material rate). It is an estimate, not an evidenced inventory value, because pending or unissued ingredients are not known; it is excluded from every total.`
  : n.note ? `${stageLabel(n.stage)}: ${n.keys} stock key${n.keys === 1 ? " is" : "s are"} excluded as unresolved exceptions (negative recorded balance), so this stage is not a complete stock position and has no total.`
  : `${stageLabel(n.stage)} is not established for this month-end (${String(n.reason).replace(/_/g, " ").toLowerCase()}). It is not zero and is left out of the table.`);
export const CAVEAT = "Departmental statement prepared for Finance review. Finance consolidates, reconciles and approves it.";

export function statementHtml(doc, requested) {
  const st = statementOf(doc, requested);
  if (st.state !== "OK") return unavailableHtml(st);
  const d = st.data, m = tableModel(st), mult = st.selected.length > 1;
  const head = `<header class="pw-head"><div class="pw-org">SASV · Production</div><h1>Manufacturing Inventory Statement</h1><p class="pw-asat">Month of <b>${esc(periodLabel("wip", d.period_end))}</b> · position at <b>${esc(fmtDate(d.period_end))}</b></p><p class="pw-scope"><b>Stages:</b> ${esc(scopeText(st.selected))}</p></header>`;
  const body = m.length ? m.map((r) => `<tr><td>${esc(r.stage)}</td><td class="pw-item">${esc(r.product)}</td><td>${esc(r.detail)}</td><td class="pw-uom">${esc(r.uom)}</td><td class="n">${esc(r.qty)}</td><td class="n">${esc(r.rate)}</td><td class="n">${esc(r.value)}${r.note ? `<small class="pw-why"> ${esc(r.note)}</small>` : ""}</td></tr>`).join("") : `<tr><td colspan="7">No inventory lines were returned for the selected stages. That is the server's answer for this month, not a value of zero.</td></tr>`;
  const table = `<section class="pw-stage"><div class="pw-tablewrap"><table class="pw-tbl pw-stmt" data-statement="1"><thead><tr><th>Stage</th><th class="pw-item">Product</th><th>Detail</th><th class="pw-uom">UOM</th><th class="n">Quantity</th><th class="n">Rate</th><th class="n">Value</th></tr></thead><tbody>${body}</tbody></table></div></section>`;
  const tr = totalsRows(st);
  const totals = tr.length ? `<section class="pw-totals"><table class="pw-tbl"><tbody>${tr.map(([k, v], i) => `<tr${k === "Statement total" && mult ? ' class="pw-total"' : ""}><td>${esc(k)}</td><td class="n">₹ ${esc(v)}</td></tr>`).join("")}</tbody></table></section>` : "";
  const noTotal = st.complete === false ? `<p class="pr-note" role="status" data-no-total="1">No statement total is shown: ${whyNoTotal(st)}. Any figure above covers only the stage named. Nothing is estimated on this device.</p>` : "";
  return `<article class="pw-doc" data-report="${esc(doc.report_id || "")}" data-statement-root="1">${head}${noticeLines(st).map((t) => `<p class="pr-note" role="status" data-stage-notice="1">${esc(t)}</p>`).join("")}${table}${totals}${noTotal}${classLine(st) ? `<p class="pr-note" role="status" data-valuation-classes="1">Valuation: ${esc(classLine(st))}. Established lines use accepted costing rates; provisional lines use the run's complete cost with reviewed rate warnings and are subtotalled separately; unavailable lines have no value. The work-in-process estimate is never part of a total.</p>` : ""}<footer class="pw-foot"><p>${esc(ROUNDING_NOTE)}</p>${st.footer ? `<p data-valuation-basis="1">${esc(st.footer)}</p>` : ""}<p>${esc(CAVEAT)} Cutoff ${esc(fmtInstant(d.cutoff))}${present(d.source_revision) ? ` · source revision ${esc(String(d.source_revision))}` : ""}.</p></footer></article>`;
}
export function unavailableHtml(st, { denied = false } = {}) {
  const why = denied ? "Your permissions do not include the manufacturing statement." : st?.why || "The statement is not available.";
  return `<section class="pw-gate" role="status"><div class="pw-gate-ic" aria-hidden="true">⛔</div><div><h2>${denied ? "Not permitted" : "The statement is not available"}</h2><p><b>${esc(why)}</b></p><p>Nothing is estimated on this device: every quantity, rate and value comes from the server.</p></div></section>`;
}
/** The message for a refusal of the call: 55000 = the server has no statement source for the month, 42501 = no permission. */
export function refusalMessage(code, stages = null) {
  if (code === "55000" && Array.isArray(stages) && stages.length === 1 && stages[0] === "WIP") return "The server cannot issue a WIP-only statement for this month: it requires an approved, reconciled close, and none is recorded. Other stage selections and the other reports are not affected; nothing is estimated here.";
  if (code === "55000") return "The server has no manufacturing inventory statement for this month yet.";
  if (code === "42501") return "You do not have permission for the manufacturing statement.";
  return null;
}

// ---- CSV: the combined table, source figures unrounded and native numeric ----------------------------------------------------------------------
export const CSV_HEADER = Object.freeze(["Stage", "Product ID", "Product", "SKU ID", "SKU", "Batch", "Sub-stage", "UOM", "Quantity", "Rate", "Rate basis", "Value", "Value basis", "Standard-cost estimate", "Valuation class", "Valuation reason", "Provisional value"]);
const csvText = (v) => { if (v === null || v === undefined || v === "") return ""; let s = String(v).replace(/\r?\n/g, " "); if (/^[=+@\t]/.test(s) || /^-(?!\d)/.test(s)) s = `'${s}`; return /[",\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csvNum = (v) => (isTok(v) ? tok(v) : "");
export function csvRows(st) {
  return st.rows.map((r) => [stageLabel(r.stage), r.product_id ?? "", r.product_name ?? "", r.sku_id ?? "", r.sku_name ?? "", r.batch_number ?? "", r.substage ? SUBSTAGE_LABEL[r.substage] || r.substage : "", r.uom ?? "", csvNum(r.quantity), csvNum(r.rate), r.rate_basis ?? "", csvNum(r.value_exact), r.value_basis ? String(r.value_basis).replace(/_/g, " ").toLowerCase() : "evidenced inventory", csvNum(r.estimated_value), CLASS_LABEL[r.valuation_class] || "", r.valuation_reason ?? "", csvNum(r.value_provisional)]);
}
export function statementCsv(doc, requested) {
  const st = statementOf(doc, requested);
  if (st.state !== "OK") throw new Error("The statement is not available; no CSV is produced.");
  const numeric = new Set([1, 3, 8, 9, 11, 13, 16]);
  const lines = [CSV_HEADER.map(csvText).join(","), ...csvRows(st).map((row) => row.map((c, i) => (numeric.has(i) && /^-?\d+(\.\d+)?$/.test(String(c)) ? String(c) : csvText(c))).join(","))];
  const notes = [...noticeLines(st), ...(st.footer ? [st.footer] : []), ...(classLine(st) ? [`Valuation: ${classLine(st)}.`] : []), ...(st.complete === false ? [`No statement total is shown: ${whyNoTotal(st)}. Any figure above covers only the stage named.`] : [])];
  if (notes.length) lines.push("", ...notes.map((n) => [csvText("Note"), csvText(n)].join(",")));
  const body = `\uFEFF${lines.join("\r\n")}\r\n`;
  return new TextEncoder().encode(body);
}
export const fileStem = (doc, requested) => { const st = statementOf(doc, requested), sel = st.selected || normalizeStages(requested) || []; return `SASV-Manufacturing-Inventory-${String(doc?.to || "").slice(0, 7)}-${sel.join("-")}`; };

// ---- PDF (A4 landscape, vector text, one table, repeating header, page numbers) ----------------------------------------------------------------
export function statementPdf(doc, requested) {
  const st = statementOf(doc, requested);
  if (st.state !== "OK") throw new Error("The statement is not available; no PDF is produced.");
  const d = st.data, m = tableModel(st), tr = totalsRows(st);
  const pdf = new PdfDoc({ title: `SASV Manufacturing Inventory Statement ${d.period_end}`, subject: `Manufacturing inventory ${d.period_end}` });
  const PW = 841.89, PH = 595.28, M = 28, ink = "#14263b", rowH = 13.4;
  const colW = [78, 190, 190, 32, 80, 80, 92], sc = (PW - 2 * M) / colW.reduce((a, b) => a + b, 0), cw = colW.map((x) => x * sc);
  const x0 = (i) => M + cw.slice(0, i).reduce((a, b) => a + b, 0);
  const lines = m.map((r) => ({ t: "row", r }));
  if (!lines.length) lines.push({ t: "empty" });
  tr.forEach(([k, v], i) => lines.push({ t: k === "Statement total" ? "grand" : "sub", k, v, first: i === 0 }));
  const top = 84, usable = PH - top - 58, perPage = Math.floor(usable / rowH);
  const pages = []; for (let i = 0; i < lines.length; i += perPage) pages.push(lines.slice(i, i + perPage));
  const total = Math.max(1, pages.length);
  const left = [0, 1, 2, 3];
  const header = (pg, n) => {
    pg.text(M, 32, "SASV · Production", { size: 8, bold: true, color: "#1d5c4d" });
    pg.text(M, 50, "Manufacturing Inventory Statement", { size: 15, bold: true, color: ink });
    pg.text(M, 62, `Month of ${periodLabel("wip", d.period_end)} · position at ${fmtDate(d.period_end)} · values in INR`, { size: 7.5, color: "#55606e" });
    pg.text(M, 72, `Stages: ${scopeText(st.selected)}`, { size: 7.5, bold: true, color: ink, maxW: PW - 2 * M });
    pg.rect(M, top - 2, PW - 2 * M, 14, { fill: ink });
    ["Stage", "Product", "Detail", "UOM", "Quantity", "Rate", "Value"].forEach((h, i) => pg.text(left.includes(i) ? x0(i) + 3 : x0(i) + cw[i] - 3, top + 8, h, { size: 7.2, bold: true, color: "#ffffff", align: left.includes(i) ? "left" : "right" }));
    pg.line(M, PH - 36, PW - M, PH - 36, { color: "#b9b2a3", lw: 0.4 });
    pg.text(M, PH - 26, CAVEAT, { size: 6.6, color: "#55606e", maxW: PW - 2 * M - 80 });
    pg.text(M, PH - 17, `Cutoff ${fmtInstant(d.cutoff)}${present(d.source_revision) ? ` · source revision ${String(d.source_revision)}` : ""} · generated ${fmtInstant(new Date().toISOString())}`, { size: 6.2, color: "#55606e", maxW: PW - 2 * M - 80 });
    pg.text(PW - M, PH - 17, `Page ${n} of ${total}`, { size: 7.5, bold: true, align: "right", color: ink });
  };
  pages.forEach((slice, pi) => {
    const pg = pdf.addPage(PW, PH); header(pg, pi + 1);
    slice.forEach((ln, i) => {
      const y = top + 14 + i * rowH, ty = y + 9.4;
      if (ln.t === "row") { const r = ln.r; if (i % 2) pg.rect(M, y, PW - 2 * M, rowH, { fill: "#f6f3ec" });
        pg.text(x0(0) + 3, ty, r.stage, { size: 7, maxW: cw[0] - 6 }); pg.text(x0(1) + 3, ty, r.product, { size: 7, bold: true, maxW: cw[1] - 6 }); pg.text(x0(2) + 3, ty, r.detail, { size: 7, maxW: cw[2] - 6 });
        pg.text(x0(3) + 3, ty, r.uom, { size: 7 }); pg.text(x0(4) + cw[4] - 3, ty, r.qty, { size: 7, align: "right" }); pg.text(x0(5) + cw[5] - 3, ty, r.rate, { size: 7, align: "right" }); pg.text(x0(6) + cw[6] - 3, ty, r.value, { size: 7, align: "right" }); }
      else if (ln.t === "empty") pg.text(M + 3, ty, "No inventory lines were returned for the selected stages.", { size: 7.6 });
      else if (ln.t === "sub") { if (ln.first) pg.line(M, y, PW - M, y, { color: ink, lw: 0.5 }); pg.text(x0(4) + cw[4] - 3, ty, ln.k, { size: 7.4, bold: true, align: "right" }); pg.text(x0(6) + cw[6] - 3, ty, ln.v, { size: 7.4, bold: true, align: "right" }); }
      else if (ln.t === "grand") { pg.rect(x0(4), y, PW - M - x0(4), rowH + 2, { fill: ink }); pg.text(x0(4) + cw[4] - 3, ty + 1, ln.k, { size: 8, bold: true, color: "#ffffff", align: "right" }); pg.text(x0(6) + cw[6] - 3, ty + 1, ln.v, { size: 8.2, bold: true, color: "#ffffff", align: "right" }); }
    });
    if (pi === pages.length - 1) {
      const extra = [...noticeLines(st), ...(st.footer ? [st.footer] : []), ...(classLine(st) ? [`Valuation: ${classLine(st)}.`] : [])];
      const used = Math.min(top + 14 + slice.length * rowH + 14, PH - 46 - 9 * (extra.length + (st.complete === false ? 1 : 0)));
      pg.text(M, Math.min(PH - 46, used), ROUNDING_NOTE, { size: 6.4, color: "#55606e", maxW: PW - 2 * M });
      extra.forEach((t, i) => pg.text(M, Math.min(PH - 46, used) + 18 + i * 8, t, { size: 6.4, color: "#55606e", maxW: PW - 2 * M }));
      if (st.complete === false) pg.text(M, Math.min(PH - 46, used) + 9, `No statement total is shown: ${whyNoTotal(st)}. Any figure above covers only the stage named.`, { size: 6.4, bold: true, color: "#55606e", maxW: PW - 2 * M });
    }
  });
  return pdf.toBytes();
}
