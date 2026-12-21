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
import { tokenOf, fmtToken, fmtDate, fmtInstant, periodLabel } from "./periodic-reporting-contract.js?v=20261220-pr23";
import { esc } from "./periodic-reporting-charts.js?v=20261220-pr23";
import { PdfDoc, textWidth } from "./periodic-reporting-pdf.js?v=20261220-pr23";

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
    if (dept && r.incurred_material !== undefined && r.incurred_material !== null) { const w = incurredCheck(r); if (w) return { state: "INVALID", why: w }; }
  }
  const ss = obj(d.stage_status), notices = [];
  if (dept) {
    const v = obj(d.valuation);
    if (v) {
      if (!COSTING_BASIS.includes(v.basis)) return { state: "INVALID", why: "The statement did not state a recognised costing basis." };
      if (v.basis !== "NO_RATE_RUN" && !(Number.isInteger(Number(v.rate_run_id)) && Number(v.rate_run_id) > 0)) return { state: "INVALID", why: "The statement names a costing run without identifying it." };
    }
  }
  if (dept && ss) {
    for (const t of sel) {
      const e = obj(ss[t]);
      if (!e || !["AVAILABLE", "NOT_ESTABLISHED"].includes(e.status)) return { state: "INVALID", why: "The statement did not say whether each stage could be established." };
      if (e.status === "AVAILABLE") {
        const stageRows = rows.filter((r) => r.stage === t), allValued = stageRows.every((r) => isTok(r.value_exact));
        if (e.complete === true && (!allValued || Number(e.excluded_exception_keys || 0) > 0 || e.value_basis === "STANDARD_COST_ESTIMATE" && stageRows.length)) return { state: "INVALID", why: "A stage is called complete although it has unvalued, estimated or excluded lines." };
        if (present(d.stage_totals?.[t]) && e.complete !== true) return { state: "INVALID", why: "A stage total was supplied for a stage that is not complete." };
        if (e.position_availability === "PARTIAL") {
          if (t !== "WIP" || e.complete !== false || e.value_basis !== PARTIAL_BASIS || present(d.stage_totals?.[t])) return { state: "INVALID", why: "A partial position was presented as complete, or carried a stage total." };
          if (stageRows.some((r) => r.value_basis !== PARTIAL_BASIS || isTok(r.quantity) || isTok(r.rate) || isTok(r.value_exact) || isTok(r.estimated_value) || present(r.value_provisional))) return { state: "INVALID", why: "A partial work-in-process line carried a quantity or value that was not evidenced." };
          notices.push({ stage: t, reason: "PARTIAL_POSITION", partial: true, rows: stageRows.length, unresolved: Number(e.unresolved_identity_keys || 0) });
        } else if (stageRows.some((r) => r.value_basis === PARTIAL_BASIS)) return { state: "INVALID", why: "A partial work-in-process line was supplied for a stage that is not marked partial." };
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
  if (dept && sel.includes("WIP") && obj(ss?.WIP)?.status === "AVAILABLE" && obj(ss?.WIP)?.position_availability !== "PARTIAL") {
    const w = reviewOf(d, rows);
    if (w.invalid) return { state: "INVALID", why: w.invalid };
    notices.push({ stage: "WIP", info: true, reason: "OBSERVATION", observedAt: w.observedAt, affected: w.affected, reviewed: w.reviewed });
  }
  const vt = dept ? obj(d.valuation_totals) : null;
  if (vt) {
    for (const f of ["established_total", "provisional_total", "established_and_provisional_total"]) if (present(vt[f]) && !isTok(vt[f])) return { state: "INVALID", why: "A valuation subtotal was not an exact number." };
    if (present(vt.established_and_provisional_total) && (Number(vt.unavailable_lines || 0) > 0 || Number(vt.excluded_exception_keys || 0) > 0 || vt.stage_unavailable === true)) return { state: "INVALID", why: "A combined total was supplied although lines are unavailable or excluded." };
    if (vt.wip_estimate_included === true) return { state: "INVALID", why: "A work-in-process estimate was included in a valuation total." };
    const wi = obj(vt.wip_incurred_material);
    if (wi) {
      if (wi.in_statement_totals !== false) return { state: "INVALID", why: "Raw material issued to open work in process was counted in a statement total." };
      for (const f of ["valued_lower_bound", "partly_valued_lower_bound"]) if (present(wi[f]) && !isTok(wi[f])) return { state: "INVALID", why: "An issued-material subtotal was not an exact number." };
    }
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
  return { state: "OK", notices, footer: dept && present(obj(d.valuation)?.footer) ? String(d.valuation.footer) : "", data: d, selected: sel, excluded: exc, rows: sorted, totals, complete, grand, contract: d.contract, vt, classes: classCounts(rows), unvalued: rows.filter((r) => !isTok(r.value_exact)).length,
    partialWip: (notices || []).some((n) => n.partial), incurred: rows.filter((r) => r.stage === "WIP" && obj(r.incurred_material)) };
}
export const PARTIAL_BASIS = "HISTORICAL_OPEN_BATCH_LOWER_BOUND";
export const INCURRED_STATE = Object.freeze({ VALUED_LOWER_BOUND: "Issued, lower bound", PARTLY_VALUED_LOWER_BOUND: "Issued, some lines unvalued (lower bound)", NO_ISSUE_EVIDENCE: "No issue recorded before month-end", OUTPUT_ALREADY_RECORDED_NOT_SEPARABLE: "Output recorded; not separable" });
/** Raw material issued to an open WIP batch before the cutoff: provisional evidence, never inventory value and never part of a total. A reason when it is malformed. */
function incurredCheck(r) {
  const m = r.incurred_material;
  if (!obj(m) || !Object.keys(INCURRED_STATE).includes(m.state)) return "A work-in-process line carried issued-material evidence in a state this report does not recognise.";
  if (m.in_statement_totals !== false) return "Issued-material evidence was marked as part of a statement total.";
  if (present(m.value) && !isTok(m.value)) return "Issued-material evidence carried a value that is not an exact number.";
  if ((m.state === "NO_ISSUE_EVIDENCE" || m.state === "OUTPUT_ALREADY_RECORDED_NOT_SEPARABLE") && present(m.value)) return "Issued-material evidence carried a value although the server did not separate one.";
  if (present(m.value) && m.value_class !== "PROVISIONAL") return "Issued-material evidence was not labelled provisional.";
  return null;
}

export const COSTING_BASIS = Object.freeze(["APPROVED_RUN", "DRAFT_RUN", "NO_RATE_RUN"]);
/** The prospective WIP observation (not a replay of the cutoff) and the post-cutoff review. { invalid } on malformed or conflicting evidence. */
function reviewOf(d, rows) {
  const out = { observedAt: null, affected: 0, reviewed: false };
  if (present(d.capture_observed_at)) {
    const t = Date.parse(String(d.capture_observed_at)), c = Date.parse(String(d.cutoff));
    if (!Number.isFinite(t) || !/[zZ]|[+-]\d\d:?\d\d$/.test(String(d.capture_observed_at))) return { invalid: "The WIP observation time is not a valid timestamp." };
    if (Number.isFinite(c) && t < c) return { invalid: "The WIP observation is dated before the cutoff, which is not possible for a month-end observation." };
    out.observedAt = d.capture_observed_at;
  }
  const wipRows = rows.filter((r) => r.stage === "WIP"), flagged = wipRows.filter((r) => r.unvalued_reason === "POST_CUTOFF_ACTIVITY_REVIEW");
  const rv = d.capture_cutoff_review;
  if (rv === null || rv === undefined) { if (flagged.length) return { invalid: "Batches are under post-cutoff review but the review evidence was not supplied." }; return out; }
  if (!obj(rv) || rv.basis !== "OBSERVATION_NOT_HISTORICAL_REPLAY" || !Array.isArray(rv.affected_wip_keys)) return { invalid: "The post-cutoff review evidence is malformed, so work in process is not shown." };
  const keyOf = (p, b) => `${p}\u0001${b}`, ids = new Set();
  for (const k of rv.affected_wip_keys) {
    if (!obj(k) || !present(k.product_id) || !present(k.batch_number)) return { invalid: "The post-cutoff review lists a batch without a product and batch number." };
    const id = keyOf(k.product_id, k.batch_number); if (ids.has(id)) return { invalid: "The post-cutoff review repeats a batch." };
    ids.add(id);
    if (!wipRows.some((r) => keyOf(r.product_id, r.batch_number) === id)) return { invalid: "The post-cutoff review names a batch that is not in the statement." };
  }
  for (const r of wipRows) {
    const under = ids.has(keyOf(r.product_id, r.batch_number));
    if (under && (isTok(r.quantity) || isTok(r.rate) || isTok(r.estimated_value) || isTok(r.value_exact))) return { invalid: "A batch under post-cutoff review still carries a quantity or estimate, which conflicts with the review." };
    if (under !== (r.unvalued_reason === "POST_CUTOFF_ACTIVITY_REVIEW")) return { invalid: "The post-cutoff review and the batch lines disagree." };
  }
  return { ...out, affected: ids.size, reviewed: true };
}
const classCounts = (rows) => rows.reduce((a, r) => { if (r.stage !== "WIP" && present(r.valuation_class)) a[r.valuation_class] = (a[r.valuation_class] || 0) + 1; return a; }, {});
// ---- the combined table, one model for the screen, the PDF and the CSV ---------------------------------------------------------------------------
export const detailOf = (r) => [r.sku_name ? `SKU ${r.sku_name}` : null, r.batch_number ? `Batch ${r.batch_number}` : null, r.substage ? SUBSTAGE_LABEL[r.substage] || String(r.substage).replace(/_/g, " ").toLowerCase() : null].filter(Boolean).join(" · ");
const productOf = (r) => r.product_name || (r.product_id != null ? `Product ${r.product_id}` : "Product not identified");
/** Remarks in plain words for a line that is not an established, evidenced value. */
export const REMARK_TEXT = Object.freeze({ INTERNAL_SOURCE_REVIEW_REQUIRED: "No value: raw-material source under internal review", HISTORICAL_BALANCE_DISCREPANCY: "No value: recorded and dated balances differ (late entry)", BULK_COST_COMPONENT_INCOMPLETE: "No value: a bulk cost component is incomplete", NO_COSTING_SNAPSHOT_FOR_PRODUCT: "No value: no costing for this product", NO_SKU_COST_SNAPSHOT: "No value: no costing for this pack", RM_RATE_MISSING: "No value: a raw-material rate is missing", UOM_INCONSISTENT: "No value: the cost unit differs from the stock unit", BATCH_IDENTITY_NOT_ESTABLISHED: "No value: the batch is not identified", SKU_PACK_SIZE_OR_UOM_MISMATCH: "No value: the costed pack differs from the SKU master", SKU_ALLOCATION_REVIEW: "No value: pack cost allocation under review", SKU_MATERIAL_RATE_MISSING: "No value: a pack material rate is missing", SKU_COST_BLOCKED: "No value: the pack cost is blocked" });
/** Status is the valuation class of a line (never its stage). Withheld WIP lines read "Under review"; a bank-close line is Established. */
const isPartialRow = (r) => r.stage === "WIP" && r.value_basis === PARTIAL_BASIS;
const statusLabel = (r) => (isPartialRow(r) ? "Partial" : r.stage === "WIP" ? (r.unvalued_reason === "POST_CUTOFF_ACTIVITY_REVIEW" ? "Under review" : isTok(r.estimated_value) ? "Estimate" : "No value") : CLASS_LABEL[r.valuation_class] || (isTok(r.value_exact) ? "Established" : "No value"));
const SUBSTAGE_NOTE = Object.freeze({ RM_COMPLETE: "Raw material complete", RM_PENDING: "Raw material pending" });
const join = (...a) => a.filter(Boolean).join("; ");
const partialRemark = (r) => { const q = obj(r.reconstruction) || {};
  return join(`Open at month-end${present(q.commenced_on) ? ` since ${fmtDate(q.commenced_on)}` : ""}`, q.output_recorded_at_cutoff ? "output recorded" : q.bulk_recorded_at_cutoff ? "bulk also recorded" : "", q.conflicting_batch_sizes ? "batch sizes conflict" : ""); };
const baseRemark = (r) => (isPartialRow(r) ? partialRemark(r) : r.stage === "WIP" ? (isTok(r.estimated_value) ? "Standard-cost estimate; not an evidenced value" : r.unvalued_reason === "POST_CUTOFF_ACTIVITY_REVIEW" ? "Withheld: activity recorded after the cutoff; review required" : present(r.unvalued_reason) ? reasonText(r) : "") : isProv(r) ? "Provisional; see note 1" : r.valuation_class === "UNAVAILABLE" || (!isTok(r.value_exact) && r.valuation_class !== "ESTABLISHED") ? REMARK_TEXT[r.valuation_reason] || REMARK_TEXT[r.unvalued_reason] || `No value: ${reasonText(r).toLowerCase()}` : "");
const remarkOf = (r) => join(baseRemark(r), SUBSTAGE_NOTE[r.substage]);
const numCell = (v, dp) => (isTok(v) ? fmtToken(tok(v), dp) : "");
const valueTok = (r) => (isProv(r) ? r.value_provisional : isTok(r.value_exact) ? r.value_exact : isTok(r.estimated_value) ? r.estimated_value : null);
export const COLUMNS = Object.freeze(["No.", "Stage", "Product", "Batch No.", "Status", "Quantity", "UOM", "Rate (₹)", "Value (₹)", "Remarks"]);
const productWithPack = (r) => (r.stage === "BOTTLED" && present(r.sku_name) ? `${productOf(r)} — ${r.sku_name}` : productOf(r));
/** The displayed cells of every stock line (numeric cells hold numbers only, blank when unavailable), exactly as the screen and the PDF print them. */
export function tableModel(st) {
  return st.rows.map((r) => ({ token: r.stage, stage: stageLabel(r.stage), product: productWithPack(r), batch: present(r.batch_number) ? String(r.batch_number) : "", status: statusLabel(r),
    qty: numCell(r.quantity, DP.qty), uom: present(r.uom) ? String(r.uom) : "", rate: numCell(r.rate, DP.rate), value: numCell(valueTok(r), DP.value), remarks: remarkOf(r), cls: CLASS_LABEL[r.valuation_class] || "",
    raw: { qty: isTok(r.quantity) ? tok(r.quantity) : "", rate: isTok(r.rate) ? tok(r.rate) : "", value: isTok(valueTok(r)) ? tok(valueTok(r)) : "" } }));
}
/** The integrated statement: stock lines grouped by stage, each stage followed by its subtotal rows, then the grand total. Every figure is one the server supplied; nothing is added up here,
 *  and unlike units are never summed (subtotals are values only). Lettering follows the selected stages. */
export function statementLines(st) {
  const m = tableModel(st), sel = st.selected, L = Object.fromEntries(sel.map((t, i) => [t, String.fromCharCode(65 + i)])), out = [], est = obj(st.data?.estimate_totals) || {};
  const blank = { no: "", stage: "", product: "", batch: "", status: "", qty: "", uom: "", rate: "", value: "", remarks: "", raw: { qty: "", rate: "", value: "" } };
  const sub = (kind, label, v, remarks, token = "") => out.push({ t: kind, ...blank, token, product: label, value: numCell(v, DP.value), remarks, raw: { qty: "", rate: "", value: isTok(v) ? tok(v) : "" } });
  let no = 0;
  for (const t of sel) {
    const rows = m.filter((r) => r.token === t); rows.forEach((r) => out.push({ t: "line", ...r, no: ++no }));
    const e = obj(st.data?.stage_status?.[t]) || {}, name = `(${L[t]}) — ${stageLabel(t)}`;
    if (t === "WIP" && e.position_availability === "PARTIAL") { sub("sub", `Subtotal ${name}`, null, `Not established: ${rows.length} batch${rows.length === 1 ? "" : "es"} recorded open at month-end, no quantity or value. A partial position, not zero; not in any total`, t); continue; }
    if (t === "WIP") { if (isTok(st.totals[t])) sub("sub", `Subtotal ${name}`, st.totals[t], "", t); else if (isTok(est[t])) sub("sub", `Subtotal ${name}`, est[t], "Standard-cost estimate; not an evidenced value and not in any total", t); else sub("sub", `Subtotal ${name}`, null, e.status && e.status !== "AVAILABLE" ? "Not established for this month-end" : "No value available", t); continue; }
    if (e.status && e.status !== "AVAILABLE") { sub("sub", `Subtotal ${name}`, null, "Not established for this month-end", t); continue; }
    if (isTok(st.totals[t])) sub("sub", `Subtotal ${name}`, st.totals[t], "", t);
    else { const un = Number(e.unavailable_lines || 0); sub("sub", `Subtotal ${name}`, isTok(e.established_subtotal) ? e.established_subtotal : null, `Established lines only${un ? `; ${un} line${un === 1 ? " has" : "s have"} no value` : ""}${Number(e.excluded_exception_keys || 0) ? "; stock keys excluded as exceptions" : ""}`, t); }
    if (Number(e.provisional_lines || 0) > 0 && isTok(e.provisional_subtotal)) sub("prov", `Provisional subtotal ${name}`, e.provisional_subtotal, "Reported separately; not in the established subtotal", t);
  }
  const label = `Grand Total (${sel.map((t) => L[t]).join("+")})`;
  if (st.complete) sub("grand", label, st.grand, "");
  else {
    sub("grand", label, null, `Incomplete: no complete total is shown (${whyNoTotal(st)})`);
    const vt = st.vt;
    if (vt && isTok(vt.established_total) && sel.some((t) => t !== "WIP")) sub("avail", "Established amount available, stages shown", vt.established_total, "Not a complete total");
    if (vt && isTok(vt.provisional_total) && Number(st.classes?.PROVISIONAL || 0) > 0) sub("avail", "Provisional amount, separate", vt.provisional_total, "Not established; not in the established amount");
  }
  return out;
}
export const ANNEX_COLUMNS = Object.freeze(["No.", "Product", "Batch No.", "Evidence", "Issue lines", "Valued lines", "Issued material (₹)", "Remarks"]);
/** Annexure 1: raw material issued to the open WIP batches before the cutoff. Provisional, a lower bound, never inventory value and never in a total. Rows, then the server's own two subtotals. */
export function annexOf(st) {
  if (!st.partialWip || !(st.incurred || []).length) return null;
  const rows = st.incurred.map((r, i) => { const m = r.incurred_material, n = (v) => (present(v) && Number.isFinite(Number(v)) ? String(Number(v)) : "");
    return { no: String(i + 1), product: productOf(r), batch: present(r.batch_number) ? String(r.batch_number) : "", evidence: INCURRED_STATE[m.state], issue: n(m.issue_lines), valued: n(m.valued_lines), value: numCell(m.value, DP.value), raw: isTok(m.value) ? tok(m.value) : "",
      remarks: join(m.state === "PARTLY_VALUED_LOWER_BOUND" ? `${n(m.unvalued_lines)} issue line${Number(m.unvalued_lines) === 1 ? "" : "s"} have no rate` : "", Number(m.issue_lines_after_cutoff_excluded || 0) ? `${m.issue_lines_after_cutoff_excluded} issued after the cutoff, excluded` : "", Number(m.issue_lines_entered_after_cutoff_excluded || 0) ? `${m.issue_lines_entered_after_cutoff_excluded} entered after the cutoff, excluded` : "") }; });
  const w = obj(st.vt?.wip_incurred_material) || {}, subs = [];
  if (isTok(w.valued_lower_bound)) subs.push({ label: `Lower bound, ${Number(w.valued_rows || 0)} fully valued batch${Number(w.valued_rows) === 1 ? "" : "es"}`, value: numCell(w.valued_lower_bound, DP.value), raw: tok(w.valued_lower_bound) });
  if (isTok(w.partly_valued_lower_bound)) subs.push({ label: `Lower bound, ${Number(w.partly_valued_rows || 0)} partly valued batch${Number(w.partly_valued_rows) === 1 ? "" : "es"}`, value: numCell(w.partly_valued_lower_bound, DP.value), raw: tok(w.partly_valued_lower_bound) });
  const counts = [["no_issue_evidence_rows", "no issue recorded"], ["output_recorded_rows", "output already recorded (value withheld)"]].filter(([k]) => Number(w[k] || 0) > 0).map(([k, t]) => `${w[k]} ${t}`);
  return { title: "Annexure 1 — Raw material issued to work-in-process batches open at month-end (provisional lower bound)", rows, subs, note: `Provisional: valued at the costing run's raw-material rates, for issues recorded before the cutoff only. Packing material, conversion, overhead, returns and reversals are not evidenced, and cost already attributed to bulk or packed output is not separable. Not inventory value; not in the closing inventory valuation or any total. The two subtotals are separate and are not added together here.${counts.length ? ` Also: ${counts.join("; ")}.` : ""}` };
}
export const SHORT_REASON = Object.freeze({ INTERNAL_SOURCE_REVIEW_REQUIRED: "Internal review", HISTORICAL_BALANCE_DISCREPANCY: "Late balance", BULK_COST_COMPONENT_INCOMPLETE: "Cost gap", NO_COSTING_SNAPSHOT_FOR_PRODUCT: "No snapshot", RM_RATE_MISSING: "RM rate missing", NO_SKU_COST_SNAPSHOT: "No snapshot", UOM_INCONSISTENT: "Unit mismatch", BATCH_IDENTITY_NOT_ESTABLISHED: "Batch not identified" });
/** A short status for the table: nothing for an established line. */
export const statusOf = (r) => (r.stage === "WIP" ? "Estimate" : r.valuation_class === "PROVISIONAL" ? "Provisional" : r.valuation_class === "UNAVAILABLE" ? SHORT_REASON[r.valuation_reason] || "Unavailable" : "");
/** Plain-language count of the unavailable lines by their server reason, e.g. "5 internal review, 4 late balance". */
export const exceptionSummary = (st) => { const c = {}; for (const r of st.rows) if (r.stage !== "WIP" && r.valuation_class === "UNAVAILABLE") { const k0 = statusOf(r), k = /^RM /.test(k0) ? k0 : k0.toLowerCase(); c[k] = (c[k] || 0) + 1; } return Object.entries(c).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, n]) => `${n} ${k}`).join(", "); };
const unavailableCount = (st) => (st.vt && Number.isFinite(Number(st.vt.unavailable_lines)) ? Number(st.vt.unavailable_lines) : st.classes && Object.keys(st.classes).length ? Number(st.classes.UNAVAILABLE || 0) : st.unvalued);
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
const classLine = (st) => { const c = st.classes || {}, n = (k) => Number(c[k] || 0), w = st.partialWip ? st.rows.filter(isPartialRow).length : 0; return (n("ESTABLISHED") + n("PROVISIONAL") + n("UNAVAILABLE") + w) ? `${n("ESTABLISHED")} established, ${n("PROVISIONAL")} provisional, ${n("UNAVAILABLE")} unavailable${w ? `, ${w} work-in-process ${w === 1 ? "batch" : "batches"} partial (quantity and value not established)` : ""}` : ""; };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const whyNoTotal = (st) => { const ns = st.notices || [], partial = ns.find((n) => n.partial), est = ns.some((n) => n.estimate), exc = ns.some((n) => n.note), notEst = ns.filter((n) => !n.note && !n.estimate && !n.info && !n.partial).length, un = unavailableCount(st);
  return [un ? `${plural(un, "line has", "lines have")} no value yet` : "", notEst ? `${plural(notEst, "stage is", "stages are")} not established` : "", partial ? "work in process is a partial position, with quantity and value not established" : "", est ? "work in process is only a standard-cost estimate" : "", exc ? "some stock keys are excluded as exceptions" : ""].filter(Boolean).join(" and ") || "the statement is incomplete"; };
const PROV_NOTE = "Note 1 — Provisional: the rate carries warnings that were reviewed but not yet accepted. The value is shown for information, is subtotalled separately and is not part of any established subtotal or total.";
export const basisLine = (st) => { const v = obj(st.data?.valuation); if (!v) return ""; const on = fmtDate(st.data.period_end), id = present(v.rate_run_id) ? ` #${v.rate_run_id}` : "";
  return v.basis === "APPROVED_RUN" ? `Costing: approved run${id}, rates as at month-end ${on}` : v.basis === "DRAFT_RUN" ? `Costing: draft run${id}, rates as at month-end ${on} — not approved` : `Costing: no run for month-end ${on}; lines are not valued`; };
export const observationLine = (st) => { const n = (st.notices || []).find((x) => x.reason === "OBSERVATION"); if (!n) return "";
  return n.observedAt ? `Work in process observed ${fmtInstant(n.observedAt)} (after the ${fmtDate(st.data.period_end)} cutoff)` : "Work in process observation time was not supplied"; };
export const noticeLines = (st) => [...(st.notices || []).map((n) => n.partial ? `${stageLabel(n.stage)}: ${plural(n.rows, "batch", "batches")} recorded as open at month-end by dated work-log records. Quantity and value are not established, so this is not a complete work-in-process position; it is not zero and is not totalled, and it is never combined with the current work-in-process estimate.${(st.incurred || []).length ? " Raw material issued to these batches before month-end is shown separately in Annexure 1 as a provisional lower bound; it is not inventory value and is in no total." : ""}${n.unresolved ? ` ${plural(n.unresolved, "work-log batch key could", "work-log batch keys could")} not be identified and ${n.unresolved === 1 ? "is" : "are"} not listed.` : ""}` : n.reason === "OBSERVATION" ? `${stageLabel("WIP")} is a prospective month-end observation, not a replay of the cutoff. ${n.reviewed ? (n.affected ? `${n.affected} batch${n.affected === 1 ? " shows" : "es show"} work-log or stock activity recorded after the cutoff; ${n.affected === 1 ? "its" : "their"} estimate is withheld pending review. ` : "No post-cutoff activity was recorded against the observed batches, but absence of a marker does not prove a batch was unchanged. ") : "The post-cutoff review was not supplied, so batch membership at the cutoff is uncertain. "}No value is invented for a batch whose membership is uncertain.` : n.estimate ? `${stageLabel(n.stage)} is shown at standard batch cost (full batch quantity at the raw-material rate). It is an estimate, not an evidenced inventory value, because pending or unissued ingredients are not known; it is excluded from every total.`
  : n.note ? `${stageLabel(n.stage)}: ${n.keys} stock key${n.keys === 1 ? " is" : "s are"} excluded as unresolved exceptions (negative recorded balance), so this stage is not a complete stock position and has no total.`
  : `${stageLabel(n.stage)} is not established for this month-end (${String(n.reason).replace(/_/g, " ").toLowerCase()}). It is not zero and is left out of the table.`),
  ...((st.classes?.PROVISIONAL || 0) > 0 ? [PROV_NOTE] : [])];
export const CAVEAT = "Departmental statement prepared for Finance review. Finance consolidates, reconciles and approves it.";

export function statementHtml(doc, requested) {
  const st = statementOf(doc, requested);
  if (st.state !== "OK") return unavailableHtml(st);
  const d = st.data, lines = statementLines(st);
  const head = `<header class="pw-head"><div class="pw-org">SASV · Production</div><h1>Manufacturing Inventory Statement</h1><p class="pw-asat">Month of <b>${esc(periodLabel("wip", d.period_end))}</b> · position at <b>${esc(fmtDate(d.period_end))}</b></p><p class="pw-scope"><b>Stages:</b> ${esc(scopeText(st.selected))}</p>${basisLine(st) ? `<p class="pw-basis" data-costing-basis="1">${esc(basisLine(st))}</p>` : ""}${observationLine(st) ? `<p class="pw-basis" data-wip-observed="1">${esc(observationLine(st))}</p>` : ""}</header>`;
  const cls = (i) => (i === 0 || (i >= 5 && i !== 6 && i !== 9) ? ' class="n"' : "");
  const tr = (l) => { const cells = [l.t === "line" ? String(l.no) : "", l.t === "line" ? l.stage : "", l.product, l.batch, l.status, l.qty, l.uom, l.rate, l.value, l.remarks];
    return `<tr class="${l.t === "line" ? "" : `pw-sub pw-${l.t}`}">${cells.map((c, i) => `<td${cls(i)}${i === 2 ? ' class="pw-item"' : ""}>${i === 9 && c ? `<small class="pw-why">${esc(c)}</small>` : esc(c)}</td>`).join("")}</tr>`; };
  const body = (st.rows.length ? "" : `<tr><td colspan="10">No inventory lines were returned for the selected stages. That is the server's answer for this month, not a value of zero.</td></tr>`) + lines.map(tr).join("");
  const table = `<section class="pw-stage"><div class="pw-tablewrap"><table class="pw-tbl pw-stmt" data-statement="1"><thead><tr>${COLUMNS.map((h, i) => `<th${cls(i)}>${esc(h)}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table></div></section>`;
  const an = annexOf(st), ac = (i) => (i === 0 || i === 4 || i === 5 || i === 6 ? ' class="n"' : "");
  const annex = an ? `<section class="pw-stage" data-annex="1"><h2 class="pw-annex-h">${esc(an.title)}</h2><div class="pw-tablewrap"><table class="pw-tbl pw-stmt pw-annex" data-annexure="1"><thead><tr>${ANNEX_COLUMNS.map((h, i) => `<th${ac(i)}>${esc(h)}</th>`).join("")}</tr></thead><tbody>${an.rows.map((r) => `<tr>${[r.no, r.product, r.batch, r.evidence, r.issue, r.valued, r.value, r.remarks].map((c, i) => `<td${ac(i)}>${i === 7 && c ? `<small class="pw-why">${esc(c)}</small>` : esc(c)}</td>`).join("")}</tr>`).join("")}${an.subs.map((x) => `<tr class="pw-sub pw-sub"><td></td><td>${esc(x.label)}</td><td></td><td></td><td></td><td></td><td class="n">${esc(x.value)}</td><td></td></tr>`).join("")}</tbody></table></div><p class="pr-note" role="status" data-annex-note="1">${esc(an.note)}</p></section>` : "";
  const noTotal = st.complete === false ? `<p class="pr-note" role="status" data-no-total="1">No statement total is shown: ${whyNoTotal(st)}. Nothing is estimated on this device.</p>` : "";
  return `<article class="pw-doc" data-report="${esc(doc.report_id || "")}" data-statement-root="1">${head}${noticeLines(st).map((t) => `<p class="pr-note" role="status" data-stage-notice="1">${esc(t)}</p>`).join("")}${table}${noTotal}${annex}${classLine(st) ? `<p class="pr-note" role="status" data-valuation-classes="1">Valuation: ${esc(classLine(st))}. Provisional lines are subtotalled separately; unavailable lines have no value; the work-in-process estimate is never part of a total.</p>` : ""}<footer class="pw-foot"><p>${esc(ROUNDING_NOTE)}</p>${st.footer ? `<p data-valuation-basis="1">${esc(st.footer)}</p>` : ""}<p>${esc(CAVEAT)} Cutoff ${esc(fmtInstant(d.cutoff))}${present(d.source_revision) ? ` · source revision ${esc(String(d.source_revision))}` : ""}.</p></footer></article>`;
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

// ---- CSV: the same nine columns as the screen and the PDF, source figures unrounded and native numeric ---------------------------------------------
export const CSV_HEADER = COLUMNS;
const csvText = (v) => { if (v === null || v === undefined || v === "") return ""; let s = String(v).replace(/\r?\n/g, " "); if (/^[=+@\t]/.test(s) || /^-(?!\d)/.test(s)) s = `'${s}`; return /[",\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function csvRows(st) {
  return statementLines(st).map((l) => [l.t === "line" ? String(l.no) : "", l.t === "line" ? l.stage : l.t === "sub" || l.t === "prov" ? stageLabel(l.token) : "", l.product, l.batch, l.status, l.raw.qty, l.uom, l.raw.rate, l.raw.value, l.remarks]);
}
export function statementCsv(doc, requested) {
  const st = statementOf(doc, requested);
  if (st.state !== "OK") throw new Error("The statement is not available; no CSV is produced.");
  const numeric = new Set([5, 7, 8]);
  const lines = [CSV_HEADER.map(csvText).join(","), ...csvRows(st).map((row) => row.map((c, i) => (numeric.has(i) && /^-?\d+(\.\d+)?$/.test(String(c)) ? String(c) : csvText(c))).join(","))];
  const an = annexOf(st);
  if (an) { lines.push("", csvText(an.title), ANNEX_COLUMNS.map(csvText).join(","), ...an.rows.map((r) => [r.no, r.product, r.batch, r.evidence, r.issue, r.valued, r.raw, r.remarks].map((c, i) => (i === 6 && /^-?\d+(\.\d+)?$/.test(String(c)) ? String(c) : csvText(c))).join(",")), ...an.subs.map((x) => ["", x.label, "", "", "", "", x.raw, ""].map((c, i) => (i === 6 && c ? String(c) : csvText(c))).join(",")), [csvText("Note"), csvText(an.note)].join(",")); }
  const notes = [basisLine(st), observationLine(st), ...noticeLines(st), ...(st.footer ? [st.footer] : [])].filter(Boolean);
  if (notes.length) lines.push("", ...notes.map((n) => [csvText("Note"), csvText(n)].join(",")));
  const body = `\uFEFF${lines.join("\r\n")}\r\n`;
  return new TextEncoder().encode(body);
}
export const fileStem = (doc, requested) => { const st = statementOf(doc, requested), sel = st.selected || normalizeStages(requested) || []; return `SASV-Manufacturing-Inventory-${String(doc?.to || "").slice(0, 7)}-${sel.join("-")}`; };

// ---- PDF (A4 landscape, vector text, one integrated table, repeating header, continuous page numbers) --------------------------------------------
const wrap = (str, size, maxW, bold = false) => { const out = []; let cur = ""; for (let w of String(str).split(/\s+/).filter(Boolean)) { while (textWidth(w, size, bold) > maxW) { let k = w.length; while (k > 1 && textWidth(w.slice(0, k), size, bold) > maxW) k--; if (cur) { out.push(cur); cur = ""; } out.push(w.slice(0, k)); w = w.slice(k); } const t = cur ? `${cur} ${w}` : w; if (cur && textWidth(t, size, bold) > maxW) { out.push(cur); cur = w; } else cur = t; } if (cur) out.push(cur); return out.length ? out : [""]; };
export function statementPdf(doc, requested) {
  const st = statementOf(doc, requested);
  if (st.state !== "OK") throw new Error("The statement is not available; no PDF is produced.");
  const d = st.data, all = statementLines(st), c = st.classes || {}, n = (k) => Number(c[k] || 0);
  const pdf = new PdfDoc({ title: `SASV Manufacturing Inventory Statement ${d.period_end}`, subject: `Manufacturing inventory ${d.period_end}` });
  const PW = 841.89, PH = 595.28, M = 32, ink = "#14263b", fs = 6.8, lh = 8.0, pad = 2.4, W = PW - 2 * M;
  const colW = [20, 64, 158, 48, 56, 50, 26, 48, 64, 200], sc = W / colW.reduce((a, b) => a + b, 0), cw = colW.map((x) => x * sc);
  const x0 = (i) => M + cw.slice(0, i).reduce((a, b) => a + b, 0), rightCols = [0, 5, 7, 8], aW = [20, 170, 56, 150, 54, 54, 92, 196], asc = W / aW.reduce((a, b) => a + b, 0), aw = aW.map((x) => x * asc), ax = (i) => M + aw.slice(0, i).reduce((a, b) => a + b, 0), aRight = [0, 4, 5, 6], an = annexOf(st);
  const top = 116, bottom = PH - 44;
  const lines = st.rows.length ? all : [{ t: "empty" }, ...all];
  // Row heights from wrapped text (product, status, remarks, label): nothing is truncated.
  const items = lines.map((l) => { if (l.t === "empty") return { l, h: 12, cells: [] };
    const cells = [l.t === "line" ? String(l.no) : "", l.t === "line" ? l.stage : "", l.product, l.batch, l.status, l.qty, l.uom, l.rate, l.value, l.remarks];
    const bold = l.t !== "line", wrapped = cells.map((v, i) => (i === 2 || i === 4 || i === 9 || i === 1 || i === 3 ? wrap(v, fs, cw[i] - 6, bold && i === 2) : [v]));
    return { l, cells: wrapped, h: Math.max(...wrapped.map((w) => w.length)) * lh + pad * 2 - 1 }; });
  // Pagination: a subtotal / total group never starts a page without the line before it.
  // Each note is its own item so a long set of notes can break between notes, never mid-note; the first note travels with the last rows (never a page of its own).
  [...noticeLines(st), ...(st.footer ? [st.footer] : []), ROUNDING_NOTE].forEach((t, i) => { const w = wrap(t, 6.3, W); items.push({ l: { t: "notes", first: i === 0 }, lines: w, cells: [], h: w.length * 7.6 + (i === 0 ? 8 : 2) }); });
  if (an) {
    const aItem = (cells, kind, bold = false) => { const wr = cells.map((v, i) => (i === 1 || i === 3 || i === 7 ? wrap(v, fs, aw[i] - 6, bold && i === 1) : [v])); return { l: { t: kind }, annex: true, cells: wr, h: Math.max(...wr.map((w) => w.length)) * lh + pad * 2 - 1 }; };
    const tw = wrap(an.title, 7.6, W, true); items.push({ l: { t: "atitle" }, annex: true, lines: tw, cells: [], h: tw.length * 9.5 + 4 + 14 });
    an.rows.forEach((r) => items.push(aItem([r.no, r.product, r.batch, r.evidence, r.issue, r.valued, r.value, r.remarks], "arow")));
    an.subs.forEach((x) => items.push(aItem(["", x.label, "", "", "", "", x.value, ""], "asub", true)));
    wrap(an.note, 6.3, W).forEach((t, i, a) => items.push({ l: { t: "anote", first: i === 0 }, annex: true, lines: [t], cells: [], h: 7.6 + (i === 0 ? 6 : 0) }));
  }
  const pages = [[]]; let y = top + 1; const cap = bottom;
  const isTot = (it) => (it.annex ? it.l.t === "asub" || it.l.t === "anote" : true) && it.l.t !== "line" && it.l.t !== "empty" && !(it.l.t === "notes" && !it.l.first);
  items.forEach((it, i) => { if (it.breakBefore && pages[pages.length - 1].length) { pages.push([]); y = top + 1; } if (y + it.h > cap && pages[pages.length - 1].length) { const cur = pages[pages.length - 1]; const carry = []; if (cur.length > 1 && cur[cur.length - 1].l.t === "atitle") carry.unshift(cur.pop()); if (isTot(it)) { while (cur.length > 1 && isTot(cur[cur.length - 1])) carry.unshift(cur.pop()); if (cur.length > 1) carry.unshift(cur.pop()); } pages.push(carry); y = top + 1 + carry.reduce((a, x) => a + x.h, 0); } pages[pages.length - 1].push(it); y += it.h; });
  const total = pages.length;
  const header = (pg, nn, annexPage) => {
    pg.text(M, 32, "SASV · Production", { size: 8, bold: true, color: "#1d5c4d" });
    pg.text(M, 49, "Manufacturing Inventory Statement", { size: 15, bold: true, color: ink });
    pg.text(M, 61, `Month of ${periodLabel("wip", d.period_end)} · position at ${fmtDate(d.period_end)} · values in INR`, { size: 7.5, color: "#55606e" });
    pg.text(M, 71, `Stages: ${scopeText(st.selected)}`, { size: 7.5, bold: true, color: ink, maxW: W });
    const cnt = n("ESTABLISHED") + n("PROVISIONAL") + n("UNAVAILABLE"), cl = st.partialWip ? classLine(st) : cnt ? `${n("ESTABLISHED")} established · ${n("PROVISIONAL")} provisional · ${n("UNAVAILABLE")} unavailable` : "";
    if (cl) pg.text(M, 81, `${st.partialWip ? st.rows.length : cnt} ${st.partialWip ? "lines" : "stock lines"}: ${cl}`, { size: 7.3, bold: true, color: "#1d5c4d", maxW: W });
    let hy = cl ? 91 : 81; for (const t of [basisLine(st), observationLine(st)].filter(Boolean)) { pg.text(M, hy, t, { size: 7.1, color: ink, maxW: W }); hy += 9.5; }
    pg.rect(M, top - 12, W, 13, { fill: ink });
    if (annexPage) ANNEX_COLUMNS.forEach((h, i) => pg.text(aRight.includes(i) ? ax(i) + aw[i] - 3 : ax(i) + 3, top - 3, h, { size: 7, bold: true, color: "#ffffff", align: aRight.includes(i) ? "right" : "left" }));
    else COLUMNS.forEach((h, i) => pg.text(rightCols.includes(i) ? x0(i) + cw[i] - 3 : x0(i) + 3, top - 3, h, { size: 7, bold: true, color: "#ffffff", align: rightCols.includes(i) ? "right" : "left" }));
    pg.line(M, PH - 36, PW - M, PH - 36, { color: "#b9b2a3", lw: 0.4 });
    pg.text(M, PH - 26, CAVEAT, { size: 6.6, color: "#55606e", maxW: W - 90 });
    pg.text(M, PH - 17, `Cutoff ${fmtInstant(d.cutoff)}${present(d.source_revision) ? ` · source revision ${String(d.source_revision)}` : ""} · generated ${fmtInstant(new Date().toISOString())}`, { size: 6.2, color: "#55606e", maxW: W - 90 });
    pg.text(PW - M, PH - 17, `Page ${nn} of ${total}`, { size: 7.5, bold: true, align: "right", color: ink });
  };
  pages.forEach((slice, pi) => {
    const annexPage = !!slice[0]?.annex, pg = pdf.addPage(PW, PH); header(pg, pi + 1, annexPage);
    let yy = top + 1, zebra = 0;
    slice.forEach((it) => { const l = it.l, ty0 = yy + pad + 5.6;
      if (l.t === "atitle") { it.lines.forEach((t, k) => pg.text(M, yy + 9 + k * 9.5, t, { size: 7.6, bold: true, color: ink }));
        if (!annexPage) { const by = yy + it.lines.length * 9.5 + 4; pg.rect(M, by, W, 13, { fill: ink }); ANNEX_COLUMNS.forEach((h, i) => pg.text(aRight.includes(i) ? ax(i) + aw[i] - 3 : ax(i) + 3, by + 9, h, { size: 7, bold: true, color: "#ffffff", align: aRight.includes(i) ? "right" : "left" })); }
        yy += it.h - (annexPage ? 14 : 0); return; }
      if (l.t === "anote") { it.lines.forEach((t) => pg.text(M, yy + (l.first ? 6 : 0) + 6, t, { size: 6.3, color: "#55606e" })); yy += it.h; return; }
      if (l.t === "arow" || l.t === "asub") {
        if (l.t === "asub") { pg.rect(M, yy, W, it.h, { fill: "#ecefe9" }); pg.line(M, yy, PW - M, yy, { color: ink, lw: 0.4 }); } else if (zebra++ % 2) pg.rect(M, yy, W, it.h, { fill: "#f7f5ef" });
        it.cells.forEach((w, i) => w.forEach((txt, k) => { if (txt === "") return; pg.text(aRight.includes(i) ? ax(i) + aw[i] - 3 : ax(i) + 3, ty0 + k * lh, txt, { size: i === 7 ? fs - 0.3 : fs, bold: l.t === "asub" && (i === 1 || i === 6), align: aRight.includes(i) ? "right" : "left", color: i === 7 ? "#55606e" : ink }); }));
        yy += it.h; return; }
      if (l.t === "notes") { let ny = yy + (l.first ? 8 : 2) + 5; it.lines.forEach((t) => { pg.text(M, ny, t, { size: 6.3, color: "#55606e" }); ny += 7.6; }); yy += it.h; return; }
      if (l.t === "empty") { pg.text(M + 3, yy + 8, "No inventory lines were returned for the selected stages.", { size: 7.6 }); yy += it.h; return; }
      if (l.t === "line") { if (zebra++ % 2) pg.rect(M, yy, W, it.h, { fill: "#f7f5ef" }); }
      else { pg.rect(M, yy, W, it.h, { fill: l.t === "grand" ? "#dfe8e3" : l.t === "prov" ? "#f1ecdf" : "#ecefe9" }); pg.line(M, yy, PW - M, yy, { color: ink, lw: l.t === "grand" ? 0.8 : 0.4 }); zebra = 0; }
      it.cells.forEach((w, i) => w.forEach((txt, k) => { if (txt === "") return; const bold = l.t !== "line" && (i === 2 || i === 8) || l.t === "line" && i === 2;
        pg.text(rightCols.includes(i) ? x0(i) + cw[i] - 3 : x0(i) + 3, ty0 + k * lh, txt, { size: i === 9 ? fs - 0.3 : fs, bold, align: rightCols.includes(i) ? "right" : "left", color: i === 9 ? "#55606e" : ink }); }));
      yy += it.h; });
  });
  return pdf.toBytes();
}
