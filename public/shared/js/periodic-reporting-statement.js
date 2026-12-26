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
import { tokenOf, fmtToken, fmtDate, fmtInstant, periodLabel } from "./periodic-reporting-contract.js?v=20261226-pr34";
import { esc } from "./periodic-reporting-charts.js?v=20261226-pr34";
import { PdfDoc, textWidth } from "./periodic-reporting-pdf.js?v=20261226-pr34";
import { footerText } from "./periodic-reporting-footer.js?v=20261226-pr34";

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
  const order = (r) => sel.indexOf(r.stage), coll = new Intl.Collator("en", { numeric: true, sensitivity: "base" }), nm = (r) => String(r.product_name ?? (r.product_id != null ? `Product ${r.product_id}` : "")), bt = (r) => String(r.batch_number ?? ""), sk = (r) => String(r.sku_name ?? "");
  const sorted = rows.map((r, i) => [r, i]).sort((a, b) => order(a[0]) - order(b[0]) || coll.compare(nm(a[0]), nm(b[0])) || coll.compare(bt(a[0]), bt(b[0])) || coll.compare(sk(a[0]), sk(b[0])) || a[1] - b[1]).map((x) => x[0]); // deterministic: stage in canonical order, then product, batch (natural order) and pack
  return { state: "OK", notices, footer: dept && present(obj(d.valuation)?.footer) ? String(d.valuation.footer) : "", data: d, selected: sel, excluded: exc, rows: sorted, totals, complete, grand, contract: d.contract, vt, classes: classCounts(rows), unvalued: rows.filter((r) => !isTok(r.value_exact)).length,
    partialWip: (notices || []).some((n) => n.partial), incurred: rows.filter((r) => r.stage === "WIP" && obj(r.incurred_material)) };
}
export const PARTIAL_BASIS = "HISTORICAL_OPEN_BATCH_LOWER_BOUND";
const INCURRED_KNOWN = Object.freeze(["VALUED_LOWER_BOUND", "PARTLY_VALUED_LOWER_BOUND", "NO_ISSUE_EVIDENCE", "OUTPUT_ALREADY_RECORDED_NOT_SEPARABLE"]);
const QTY_BASIS = Object.freeze(["BMR_BATCH_SIZE", "NOT_ESTABLISHED"]);
/** Display status of a WIP line's recorded raw-material issues (never an internal enum name, never a claim of full manufacturing cost). */
export const ISSUE_STATUS = Object.freeze({ ISSUED: "Issued cost", PARTIAL: "Partial cost", UNAVAILABLE: "Cost unavailable" });
const nz = (v) => present(v) && Number.isFinite(Number(v)) ? Number(v) : 0;
export function issueStatus(m) {
  if (m.state === "VALUED_LOWER_BOUND" && isTok(m.value)) return ISSUE_STATUS.ISSUED;
  if (m.state === "PARTLY_VALUED_LOWER_BOUND" && isTok(m.value) && nz(m.valued_lines) > 0) return ISSUE_STATUS.PARTIAL;
  return ISSUE_STATUS.UNAVAILABLE; // no issue evidence, output already recorded, or every eligible issue unvalued
}
const QTY_REASON = Object.freeze({ BMR_IDENTITY_NOT_ESTABLISHED: "batch record not identified", BMR_NOT_FOUND: "batch record not found", BMR_CREATED_AFTER_CUTOFF: "batch record created after month-end", BMR_RELINKED_AFTER_CUTOFF_UNRESOLVED: "batch record relinked after month-end", BMR_SIZE_NOT_POSITIVE: "batch size not recorded", PRODUCT_UOM_MISSING: "product unit not recorded", BMR_PRODUCT_UOM_MISMATCH: "batch and product units differ" });
const LINE_REASON = Object.freeze({ no_resolved_rate: "no rate", issue_unit_differs_from_rate_unit: "unit differs", quantity_not_positive: "no quantity", edited_after_cutoff_unverifiable: "edited after month-end" });
/** Raw material issued to an open WIP batch before the cutoff: provisional evidence, never inventory value and never part of a total. A reason when it is malformed. */
function incurredCheck(r) {
  const m = r.incurred_material;
  if (!obj(m) || !INCURRED_KNOWN.includes(m.state)) return "A work-in-process line carried issued-material evidence in a state this report does not recognise.";
  if (m.in_statement_totals !== false) return "Issued-material evidence was marked as part of a statement total.";
  if (present(m.value) && !isTok(m.value)) return "Issued-material evidence carried a value that is not an exact number.";
  if ((m.state === "NO_ISSUE_EVIDENCE" || m.state === "OUTPUT_ALREADY_RECORDED_NOT_SEPARABLE") && present(m.value)) return "Issued-material evidence carried a value although the server did not separate one.";
  if (present(m.value) && m.value_class !== "PROVISIONAL") return "Issued-material evidence was not labelled provisional.";
  if (present(m.quantity_basis) && !QTY_BASIS.includes(m.quantity_basis)) return "A work-in-process batch quantity carried a basis this report does not recognise.";
  if (present(m.batch_quantity) && (!isTok(m.batch_quantity) || Number(tok(m.batch_quantity)) <= 0 || m.quantity_basis !== "BMR_BATCH_SIZE" || !present(m.batch_uom))) return "A work-in-process batch quantity was supplied without a positive size, its unit or its basis.";
  if (m.quantity_basis === "BMR_BATCH_SIZE" && !isTok(m.batch_quantity)) return "A work-in-process batch size was announced but not supplied.";
  if (present(m.rate_per_batch_unit)) {
    if (!isTok(m.rate_per_batch_unit)) return "A work-in-process issued-cost rate is not an exact number.";
    if (!isTok(m.batch_quantity) || !isTok(m.value) || m.state === "NO_ISSUE_EVIDENCE" || m.state === "OUTPUT_ALREADY_RECORDED_NOT_SEPARABLE") return "A work-in-process issued-cost rate was supplied without the batch size and issued value it rests on.";
  }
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
const isPartialRow = (r) => r.stage === "WIP" && r.value_basis === PARTIAL_BASIS;
/** The recorded raw-material issue evidence shown inline on a reconstructed WIP line, or null (older server, or a captured line that carries its own figures). */
const issueOf = (r) => (isPartialRow(r) && obj(r.incurred_material) ? r.incurred_material : null);
/** Status is the valuation class of a line (never its stage). WIP lines read Issued cost / Partial cost / Cost unavailable from the recorded issues; withheld lines read "Under review". */
const statusLabel = (r) => { const m = issueOf(r); return m ? issueStatus(m) : isPartialRow(r) ? "Partial" : r.stage === "WIP" ? (r.unvalued_reason === "POST_CUTOFF_ACTIVITY_REVIEW" ? "Under review" : isTok(r.estimated_value) ? "Estimate" : "No value") : CLASS_LABEL[r.valuation_class] || (isTok(r.value_exact) ? "Established" : "No value"); };
const SUBSTAGE_NOTE = Object.freeze({ RM_COMPLETE: "Raw material complete", RM_PENDING: "Raw material pending" });
const join = (...a) => a.filter(Boolean).join("; ");
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const lineReasons = (m) => Object.entries(obj(m.unvalued_lines_by_reason) || {}).filter(([, n]) => nz(n) > 0).map(([k, n]) => `${n} ${LINE_REASON[k] || String(k).replace(/_/g, " ")}`).join(", ");
/** Why a WIP line has partial or no cost, and why a quantity is missing, in management language. */
function issueRemark(r, m) {
  const issues = nz(m.issue_lines), unv = nz(m.unvalued_lines), after = nz(m.issue_lines_after_cutoff_excluded), late = nz(m.issue_lines_entered_after_cutoff_excluded), st = issueStatus(m);
  const cost = m.state === "NO_ISSUE_EVIDENCE" ? "No raw-material issue recorded" : m.state === "OUTPUT_ALREADY_RECORDED_NOT_SEPARABLE" ? "Output already recorded; issued cost not separable"
    : st === ISSUE_STATUS.UNAVAILABLE ? `${plural(issues, "issue line", "issue lines")} recorded, none could be costed${lineReasons(m) ? ` (${lineReasons(m)})` : ""}`
    : st === ISSUE_STATUS.PARTIAL ? `${unv} of ${plural(issues, "issue line", "issue lines")} not costed${lineReasons(m) ? ` (${lineReasons(m)})` : ""}` : "";
  const qty = m.quantity_basis === "NOT_ESTABLISHED" ? `Batch size not established${present(m.quantity_reason) ? `: ${QTY_REASON[m.quantity_reason] || String(m.quantity_reason).replace(/_/g, " ").toLowerCase()}` : ""}` : "";
  return join(cost, qty, after ? `${plural(after, "later issue", "later issues")} excluded` : "", late ? `${plural(late, "late entry", "late entries")} excluded` : "");
}
const baseRemark = (r) => { const m = issueOf(r); return m ? issueRemark(r, m) : isPartialRow(r) ? "Open at month-end; quantity and value not established" : r.stage === "WIP" ? (isTok(r.estimated_value) ? "Standard-cost estimate; not an evidenced value" : r.unvalued_reason === "POST_CUTOFF_ACTIVITY_REVIEW" ? "Withheld: activity recorded after the cutoff; review required" : present(r.unvalued_reason) ? reasonText(r) : "") : isProv(r) ? "Provisional" : r.valuation_class === "UNAVAILABLE" || (!isTok(r.value_exact) && r.valuation_class !== "ESTABLISHED") ? REMARK_TEXT[r.valuation_reason] || REMARK_TEXT[r.unvalued_reason] || `No value: ${reasonText(r).toLowerCase()}` : ""; };
const remarkOf = (r) => join(baseRemark(r), SUBSTAGE_NOTE[r.substage]);
const numCell = (v, dp) => (isTok(v) ? fmtToken(tok(v), dp) : "");
const valueTok = (r) => { const m = issueOf(r); return m ? (isTok(m.value) ? m.value : null) : isProv(r) ? r.value_provisional : isTok(r.value_exact) ? r.value_exact : isTok(r.estimated_value) ? r.estimated_value : null; };
/** Quantity, unit and rate of a line: legacy fields for stock lines; for a reconstructed WIP line the BMR batch size and the issued-cost rate per batch unit (never a remaining stock quantity). */
const figuresOf = (r) => { const m = issueOf(r);
  if (!m) return { qty: r.quantity, uom: present(r.uom) ? String(r.uom) : "", rate: r.rate };
  const has = m.quantity_basis === "BMR_BATCH_SIZE" && isTok(m.batch_quantity);
  return { qty: has ? m.batch_quantity : null, uom: has ? String(m.batch_uom) : "", rate: has && isTok(m.rate_per_batch_unit) ? m.rate_per_batch_unit : null }; };
export const COLUMNS = Object.freeze(["No.", "Stage", "Product", "Batch No.", "Status", "Quantity", "UOM", "Rate (₹)", "Value (₹)", "Remarks"]);
const productWithPack = (r) => (r.stage === "BOTTLED" && present(r.sku_name) ? `${productOf(r)} — ${r.sku_name}` : productOf(r));
/** The displayed cells of every stock line (numeric cells hold numbers only, blank when unavailable), exactly as the screen and the PDF print them. */
export function tableModel(st) {
  return st.rows.map((r) => { const f = figuresOf(r), v = valueTok(r);
    return { token: r.stage, stage: stageLabel(r.stage), product: productWithPack(r), batch: present(r.batch_number) ? String(r.batch_number) : "", status: statusLabel(r),
      qty: numCell(f.qty, DP.qty), uom: f.uom, rate: numCell(f.rate, DP.rate), value: numCell(v, DP.value), remarks: remarkOf(r), cls: CLASS_LABEL[r.valuation_class] || "",
      raw: { qty: isTok(f.qty) ? tok(f.qty) : "", rate: isTok(f.rate) ? tok(f.rate) : "", value: isTok(v) ? tok(v) : "" } }; });
}
/** The integrated statement: stock lines grouped by stage, each stage followed by its subtotal rows, then the grand total. Every figure is one the server supplied; nothing is added up here,
 *  and unlike units are never summed (subtotals are values only). Lettering follows the selected stages. Recorded WIP issue cost has its own subtotals, never part of a stock total. */
export function statementLines(st) {
  const m = tableModel(st), sel = st.selected, L = Object.fromEntries(sel.map((t, i) => [t, String.fromCharCode(65 + i)])), out = [], est = obj(st.data?.estimate_totals) || {};
  const blank = { no: "", stage: "", product: "", batch: "", status: "", qty: "", uom: "", rate: "", value: "", remarks: "", raw: { qty: "", rate: "", value: "" } };
  const sub = (kind, label, v, remarks, token = "") => out.push({ t: kind, ...blank, token, product: label, value: numCell(v, DP.value), remarks, raw: { qty: "", rate: "", value: isTok(v) ? tok(v) : "" } });
  let no = 0;
  for (const t of sel) {
    const rows = m.filter((r) => r.token === t); rows.forEach((r) => out.push({ t: "line", ...r, no: ++no }));
    const e = obj(st.data?.stage_status?.[t]) || {}, name = `(${L[t]}) — ${stageLabel(t)}`;
    if (t === "WIP" && e.position_availability === "PARTIAL") {
      const w = obj(st.vt?.wip_incurred_material) || {}, nOf = (state) => (st.incurred || []).filter((r) => r.incurred_material.state === state && isTok(r.incurred_material.value) && (state !== "PARTLY_VALUED_LOWER_BOUND" || nz(r.incurred_material.valued_lines) > 0)).length; // batches shown under each subtotal, counted from the lines above it
      if ((st.incurred || []).length && (isTok(w.valued_lower_bound) || isTok(w.partly_valued_lower_bound))) {
        if (isTok(w.valued_lower_bound)) sub("isub", `Subtotal ${name}: fully valued issued cost (${plural(nOf("VALUED_LOWER_BOUND"), "batch", "batches")})`, w.valued_lower_bound, "Recorded issues only; not stock value; in no total", t);
        if (isTok(w.partly_valued_lower_bound)) sub("isub", `Subtotal ${name}: partly valued issued cost (${plural(nOf("PARTLY_VALUED_LOWER_BOUND"), "batch", "batches")})`, w.partly_valued_lower_bound, "Partial; some issue lines not costed; not stock value; in no total", t);
      } else sub("sub", `Subtotal ${name}`, null, `Not established: ${plural(rows.length, "batch", "batches")} recorded open at month-end, no quantity or value. A partial position, not zero; not in any total`, t);
      continue; }
    if (t === "WIP") { if (isTok(st.totals[t])) sub("sub", `Subtotal ${name}`, st.totals[t], "", t); else if (isTok(est[t])) sub("sub", `Subtotal ${name}`, est[t], "Standard-cost estimate; not an evidenced value and not in any total", t); else sub("sub", `Subtotal ${name}`, null, e.status && e.status !== "AVAILABLE" ? "Not established for this month-end" : "No value available", t); continue; }
    if (e.status && e.status !== "AVAILABLE") { sub("sub", `Subtotal ${name}`, null, "Not established for this month-end", t); continue; }
    if (isTok(st.totals[t])) sub("sub", `Subtotal ${name}`, st.totals[t], "", t);
    else { const un = Number(e.unavailable_lines || 0); sub("sub", `Subtotal ${name}`, isTok(e.established_subtotal) ? e.established_subtotal : null, `Established lines only${un ? `; ${plural(un, "line has", "lines have")} no value` : ""}${Number(e.excluded_exception_keys || 0) ? "; some stock excluded" : ""}`, t); }
    if (Number(e.provisional_lines || 0) > 0 && isTok(e.provisional_subtotal)) sub("prov", `Provisional subtotal ${name}`, e.provisional_subtotal, "Reported separately; not in the established subtotal", t);
  }
  if (st.complete) sub("grand", `Grand Total (${sel.map((t) => L[t]).join("+")})`, st.grand, "");
  else {
    // No blank "Grand Total" row: the reason there is no complete total is one note (noticeLines), the amounts that are established are the rows below.
    const vt = st.vt;
    if (vt && isTok(vt.established_total) && sel.some((t) => t !== "WIP")) sub("avail", "Established amount available, stages shown", vt.established_total, "Not a complete total");
    if (vt && isTok(vt.provisional_total) && Number(st.classes?.PROVISIONAL || 0) > 0) sub("avail", "Provisional amount, separate", vt.provisional_total, "Not established; not in the established amount");
  }
  return out;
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
export const ROUNDING_NOTE = `Quantities show ${DP.qty} decimals, rates ${DP.rate} and values ${DP.value}; the CSV carries the source figures unrounded. A blank figure is not available; it is not zero.`;
const classLine = (st) => { const c = st.classes || {}, n = (k) => Number(c[k] || 0), w = st.partialWip ? st.rows.filter(isPartialRow).length : 0; return (n("ESTABLISHED") + n("PROVISIONAL") + n("UNAVAILABLE") + w) ? `${n("ESTABLISHED")} established, ${n("PROVISIONAL")} provisional, ${n("UNAVAILABLE")} unavailable${w ? `, ${w} work-in-process ${w === 1 ? "batch" : "batches"} (recorded issues only)` : ""}` : ""; };
const whyNoTotal = (st) => { const ns = st.notices || [], partial = ns.find((n) => n.partial), est = ns.some((n) => n.estimate), exc = ns.some((n) => n.note), notEst = ns.filter((n) => !n.note && !n.estimate && !n.info && !n.partial).length, un = unavailableCount(st);
  return [un ? `${plural(un, "line has", "lines have")} no value yet` : "", notEst ? `${plural(notEst, "stage is", "stages are")} not established` : "", partial ? "work in process shows recorded issues only" : "", est ? "work in process is only a standard-cost estimate" : "", exc ? "some stock is excluded pending reconciliation" : ""].filter(Boolean).join(" and ") || "the statement is incomplete"; };
export const basisLine = (st) => { const v = obj(st.data?.valuation); if (!v) return ""; const on = fmtDate(st.data.period_end), id = present(v.rate_run_id) ? ` #${v.rate_run_id}` : "";
  return v.basis === "APPROVED_RUN" ? `Costing: approved run${id}, rates as at month-end ${on}` : v.basis === "DRAFT_RUN" ? `Costing: draft run${id}, rates as at month-end ${on} — not approved` : `Costing: no run for month-end ${on}; lines are not valued`; };
export const observationLine = (st) => { const n = (st.notices || []).find((x) => x.reason === "OBSERVATION"); if (!n) return "";
  return n.observedAt ? `Work in process observed ${fmtInstant(n.observedAt)} (after the ${fmtDate(st.data.period_end)} cutoff)` : "Work in process observation time was not supplied"; };
export const WIP_BASIS_NOTE = "WIP quantities are BMR batch sizes. Values reflect recorded raw-material issues, not remaining stock or full manufacturing cost.";
export const PROVISIONAL_NOTE = "Provisional rates await Finance approval. Unavailable figures are left blank.";
const STOCK_NAME = Object.freeze({ WIP: "work-in-process", FG_BULK: "finished bulk stock", BOTTLED: "bottled stock" });
/** A concise reading of the WIP issue evidence from the server's own counts (nothing recomputed from values). */
export const wipEvidenceLine = (st) => { if (!st.partialWip || !(st.incurred || []).length) return "";
  const c = { issued: 0, partial: 0, uncosted: 0, none: 0, output: 0 }; // batch counts by what each line itself shows (nothing is valued or summed)
  for (const r of st.incurred) { const m = r.incurred_material, k = issueStatus(m); if (k === ISSUE_STATUS.ISSUED) c.issued++; else if (k === ISSUE_STATUS.PARTIAL) c.partial++; else if (m.state === "NO_ISSUE_EVIDENCE") c.none++; else if (m.state === "OUTPUT_ALREADY_RECORDED_NOT_SEPARABLE") c.output++; else c.uncosted++; }
  const after = nz(obj(st.data?.historical_wip_evidence?.incurred_material_summary)?.issue_lines_after_cutoff_excluded);
  const parts = [[c.issued, "fully valued"], [c.partial, "partly valued"], [c.uncosted, "issued but not costed"], [c.none, "with no issue recorded"], [c.output, "with output already recorded"]].filter(([n]) => n > 0).map(([n, t]) => `${n} ${t}`);
  return `WIP batches: ${st.incurred.length} (${parts.join(", ")}).${after ? ` ${plural(after, "issue entry", "issue entries")} dated after month-end excluded.` : ""}`; };
/** The server's valuation footer. With the inline WIP contract its opening sentences (the costing run, already stated in the basis line, and "no WIP quantity or value is shown") are obsolete and contradict the table,
 *  so only the provisional-lines explanation is kept; for an older server the footer is shown whole. */
export const footerNotes = (st) => {
  if (!st.footer) return [];
  if (!(st.partialWip && (st.incurred || []).length > 0)) return [st.footer];
  const parts = String(st.footer).split(/(?<=\.)\s+(?=[A-Z])/), i = parts.findIndex((p) => /^Provisional lines\b/.test(p));
  return i < 0 ? [] : [parts.slice(i).join(" ")];
};
export const noticeLines = (st) => {
  const out = [], inline = st.partialWip && (st.incurred || []).length > 0;
  if (inline) out.push(WIP_BASIS_NOTE, wipEvidenceLine(st));
  if (!st.complete && whyNoTotal(st)) out.push(`No complete total is shown: ${whyNoTotal(st)}.`);
  if ((st.classes?.PROVISIONAL || 0) > 0 || inline) out.push(PROVISIONAL_NOTE);
  for (const n of st.notices || []) {
    if (n.partial) out.push(`${stageLabel(n.stage)} is rebuilt from dated work-log records for a month already closed, so it may be incomplete and is not a full month-end capture.${inline ? "" : " Quantity and value are not established; this is not zero and is in no total."}${n.unresolved ? ` ${plural(n.unresolved, "work-log batch key", "work-log batch keys")} could not be identified and ${n.unresolved === 1 ? "is" : "are"} not listed.` : ""}`);
    else if (n.reason === "OBSERVATION") out.push(`${stageLabel("WIP")} is a month-end observation, not a replay of the cutoff. ${n.reviewed ? (n.affected ? `${plural(n.affected, "batch shows", "batches show")} work-log or stock activity recorded after the cutoff; ${n.affected === 1 ? "its" : "their"} estimate is withheld pending review.` : "No post-cutoff activity was recorded against the observed batches, but absence of a marker does not prove a batch was unchanged.") : "The post-cutoff review was not supplied, so batch membership at the cutoff is uncertain."}`);
    else if (n.estimate) out.push(`${stageLabel(n.stage)} is a standard batch cost estimate, not an evidenced inventory value; it is in no total.`);
    else if (n.note) out.push(`${plural(n.keys, `${STOCK_NAME[n.stage] || "stock"} balance is`, `${STOCK_NAME[n.stage] || "stock"} balances are`)} excluded pending reconciliation, so ${stageLabel(n.stage).toLowerCase()} has no complete total.`);
    else out.push(`${stageLabel(n.stage)} is not established for this month-end (${String(n.reason).replace(/_/g, " ").toLowerCase()}). It is not zero and is left out of the table.`);
  }
  return out.filter(Boolean);
};

const rowClass = (l) => (l.t === "line" ? "" : `pw-sub pw-${l.t}`);
export function statementHtml(doc, requested, { exportedAt } = {}) {
  const st = statementOf(doc, requested);
  if (st.state !== "OK") return unavailableHtml(st);
  const d = st.data, lines = statementLines(st);
  const head = `<header class="pw-head"><div class="pw-org">SASV · Production</div><h1>Manufacturing Inventory Statement</h1><p class="pw-asat">Month of <b>${esc(periodLabel("wip", d.period_end))}</b> · position at <b>${esc(fmtDate(d.period_end))}</b></p><p class="pw-scope"><b>Stages:</b> ${esc(scopeText(st.selected))}</p>${basisLine(st) ? `<p class="pw-basis" data-costing-basis="1">${esc(basisLine(st))}</p>` : ""}${observationLine(st) ? `<p class="pw-basis" data-wip-observed="1">${esc(observationLine(st))}</p>` : ""}</header>`;
  const cls = (i) => (i === 0 || (i >= 5 && i !== 6 && i !== 9) ? ' class="n"' : i === 6 ? ' class="u"' : "");
  const tr = (l) => { const cells = [l.t === "line" ? String(l.no) : "", l.t === "line" ? l.stage : "", l.product, l.batch, l.status, l.qty, l.uom, l.rate, l.value, l.remarks];
    return `<tr class="${rowClass(l)}">${cells.map((c, i) => `<td${cls(i)}${i === 2 ? ' class="pw-item"' : ""}>${i === 9 && c ? `<small class="pw-why">${esc(c)}</small>` : esc(c)}</td>`).join("")}</tr>`; };
  const body = (st.rows.length ? "" : `<tr><td colspan="10">No inventory lines were returned for the selected stages. That is the server's answer for this month, not a value of zero.</td></tr>`) + lines.map(tr).join("");
  const table = `<section class="pw-stage"><div class="pw-tablewrap"><table class="pw-tbl pw-stmt" data-statement="1"><thead><tr>${COLUMNS.map((h, i) => `<th${cls(i)}>${esc(h)}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table></div></section>`;
  const notes = [...noticeLines(st), ...footerNotes(st), ROUNDING_NOTE];
  const counts = classLine(st) ? `<p class="pr-note" role="status" data-valuation-classes="1">Valuation: ${esc(classLine(st))}.</p>` : "";
  return `<article class="pw-doc" data-report="${esc(doc.report_id || "")}" data-statement-root="1">${head}${table}<div class="pw-notes">${counts}${notes.map((t) => `<p class="pr-note" role="status" data-stage-notice="1">${esc(t)}</p>`).join("")}</div>${exportedAt ? `<footer class="pw-foot"><p data-export-footer="1">${esc(footerText(exportedAt))}</p></footer>` : ""}</article>`;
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

// ---- CSV: the same ten columns as the screen and the PDF, source figures unrounded and native numeric ---------------------------------------------
export const CSV_HEADER = COLUMNS;
const csvText = (v) => { if (v === null || v === undefined || v === "") return ""; let s = String(v).replace(/\r?\n/g, " "); if (/^[=+@\t]/.test(s) || /^-(?!\d)/.test(s)) s = `'${s}`; return /[",\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function csvRows(st) {
  return statementLines(st).map((l) => [l.t === "line" ? String(l.no) : "", l.t === "line" ? l.stage : ["sub", "prov", "isub"].includes(l.t) ? stageLabel(l.token) : "", l.product, l.batch, l.status, l.raw.qty, l.uom, l.raw.rate, l.raw.value, l.remarks]);
}
export function statementCsv(doc, requested, { exportedAt } = {}) {
  const st = statementOf(doc, requested);
  if (st.state !== "OK") throw new Error("The statement is not available; no CSV is produced.");
  const numeric = new Set([5, 7, 8]);
  const lines = [CSV_HEADER.map(csvText).join(","), ...csvRows(st).map((row) => row.map((c, i) => (numeric.has(i) && /^-?\d+(\.\d+)?$/.test(String(c)) ? String(c) : csvText(c))).join(","))];
  const notes = [basisLine(st), observationLine(st), ...noticeLines(st), ...footerNotes(st), ...(exportedAt ? [footerText(exportedAt)] : [])].filter(Boolean);
  if (notes.length) lines.push("", ...notes.map((n) => [csvText("Note"), csvText(n)].join(",")));
  const body = `\uFEFF${lines.join("\r\n")}\r\n`;
  return new TextEncoder().encode(body);
}
export const fileStem = (doc, requested) => { const st = statementOf(doc, requested), sel = st.selected || normalizeStages(requested) || []; return `SASV-Manufacturing-Inventory-${String(doc?.to || "").slice(0, 7)}-${sel.join("-")}`; };

// ---- PDF (A4 landscape, vector text, one integrated table, repeating header, continuous page numbers) --------------------------------------------
const wrap = (str, size, maxW, bold = false) => { const out = []; let cur = ""; for (let w of String(str).split(/\s+/).filter(Boolean)) { while (textWidth(w, size, bold) > maxW) { let k = w.length; while (k > 1 && textWidth(w.slice(0, k), size, bold) > maxW) k--; if (cur) { out.push(cur); cur = ""; } out.push(w.slice(0, k)); w = w.slice(k); } const t = cur ? `${cur} ${w}` : w; if (cur && textWidth(t, size, bold) > maxW) { out.push(cur); cur = w; } else cur = t; } if (cur) out.push(cur); return out.length ? out : [""]; };
const SUBS = new Set(["sub", "prov", "isub", "grand", "avail"]);
export function statementPdf(doc, requested, { exportedAt } = {}) {
  const st = statementOf(doc, requested);
  if (st.state !== "OK") throw new Error("The statement is not available; no PDF is produced.");
  const d = st.data, all = statementLines(st), c = st.classes || {}, n = (k) => Number(c[k] || 0);
  const pdf = new PdfDoc({ title: `SASV Manufacturing Inventory Statement ${d.period_end}`, subject: `Manufacturing inventory ${d.period_end}` });
  const PW = 841.89, PH = 595.28, M = 28, ink = "#14263b", muted = "#55606e", fs = 7, lh = 8.4, pad = 3.2, W = PW - 2 * M;
  const colW = [18, 56, 150, 52, 56, 52, 24, 52, 66, 192], sc = W / colW.reduce((a, b) => a + b, 0), cw = colW.map((x) => x * sc);
  const x0 = (i) => M + cw.slice(0, i).reduce((a, b) => a + b, 0), rightCols = [0, 5, 7, 8];
  const top = 112, bottom = PH - 40;
  const lines = st.rows.length ? all : [{ t: "empty" }, ...all];
  // Row heights from wrapped text (product, batch, status, remarks, label): nothing is truncated. Cells are centred vertically in the row.
  const items = lines.map((l) => { if (l.t === "empty") return { l, h: 14, cells: [] };
    const cells = [l.t === "line" ? String(l.no) : "", l.t === "line" ? l.stage : "", l.product, l.batch, l.status, l.qty, l.uom, l.rate, l.value, l.remarks];
    const bold = SUBS.has(l.t), wrapped = cells.map((v, i) => (i === 2 || i === 4 || i === 9 || i === 1 || i === 3 ? wrap(v, i === 9 ? fs - 0.4 : fs, cw[i] - 7, bold && i === 2) : [v]));
    return { l, cells: wrapped, h: Math.max(...wrapped.map((w) => w.length)) * lh + pad * 2 }; });
  // Pagination: a subtotal / total group never starts a page without the detail line before it. Each note is its own item so a long set of notes can break between notes, never mid-note.
  const notes = [...noticeLines(st), ...footerNotes(st), ROUNDING_NOTE];
  notes.forEach((t, i) => { const w = wrap(t, 6.5, W); items.push({ l: { t: "notes", first: i === 0 }, lines: w, cells: [], h: w.length * 7.8 + (i === 0 ? 9 : 1.5) }); });
  const pages = [[]]; let y = top + 1; const cap = bottom;
  const isTot = (it) => it.l.t !== "line" && it.l.t !== "empty" && !(it.l.t === "notes" && !it.l.first);
  items.forEach((it) => { if (y + it.h > cap && pages[pages.length - 1].length) { const cur = pages[pages.length - 1]; const carry = []; if (isTot(it)) { while (cur.length > 1 && isTot(cur[cur.length - 1])) carry.unshift(cur.pop()); if (cur.length > 1) carry.unshift(cur.pop()); } pages.push(carry); y = top + 1 + carry.reduce((a, x) => a + x.h, 0); } pages[pages.length - 1].push(it); y += it.h; });
  const total = pages.length;
  const header = (pg, nn) => {
    pg.text(M, 30, "SASV · Production", { size: 8, bold: true, color: "#1d5c4d" });
    pg.text(M, 46, "Manufacturing Inventory Statement", { size: 14, bold: true, color: ink });
    pg.text(M, 58, `Month of ${periodLabel("wip", d.period_end)} · position at ${fmtDate(d.period_end)} · values in INR`, { size: 7.5, color: muted });
    pg.text(M, 68, `Stages: ${scopeText(st.selected)}`, { size: 7.5, color: ink, maxW: W });
    const cnt = n("ESTABLISHED") + n("PROVISIONAL") + n("UNAVAILABLE"), cl = st.partialWip ? classLine(st) : cnt ? `${n("ESTABLISHED")} established · ${n("PROVISIONAL")} provisional · ${n("UNAVAILABLE")} unavailable` : "";
    if (cl) pg.text(M, 78, `${st.partialWip ? st.rows.length : cnt} ${st.partialWip ? "lines" : "stock lines"}: ${cl}`, { size: 7.2, color: "#1d5c4d", maxW: W });
    let hy = cl ? 88 : 78; for (const t of [basisLine(st), observationLine(st)].filter(Boolean)) { pg.text(M, hy, t, { size: 7, color: ink, maxW: W }); hy += 9; }
    pg.rect(M, top - 13, W, 14, { fill: ink });
    COLUMNS.forEach((h, i) => pg.text(rightCols.includes(i) ? x0(i) + cw[i] - 3.5 : x0(i) + 3.5, top - 3.4, h, { size: 7, bold: true, color: "#ffffff", align: rightCols.includes(i) ? "right" : "left" }));
    pg.line(M, PH - 34, PW - M, PH - 34, { color: "#b9b2a3", lw: 0.4 });
    pg.text(M, PH - 22, footerText(exportedAt), { size: 7, color: muted, maxW: W - 90 });
    pg.text(PW - M, PH - 22, `Page ${nn} of ${total}`, { size: 7.5, align: "right", color: ink });
  };
  pages.forEach((slice, pi) => {
    const pg = pdf.addPage(PW, PH); header(pg, pi + 1);
    let yy = top + 1, zebra = 0;
    slice.forEach((it) => { const l = it.l;
      if (l.t === "notes") { let ny = yy + (l.first ? 9 : 1.5) + 5; it.lines.forEach((t) => { pg.text(M, ny, t, { size: 6.5, color: muted }); ny += 7.8; }); yy += it.h; return; }
      if (l.t === "empty") { pg.text(M + 3, yy + 9, "No inventory lines were returned for the selected stages.", { size: 7.6 }); yy += it.h; return; }
      if (l.t === "line") { if (zebra++ % 2) pg.rect(M, yy, W, it.h, { fill: "#f7f5ef" }); }
      else { pg.rect(M, yy, W, it.h, { fill: l.t === "grand" ? "#dfe8e3" : l.t === "prov" ? "#f1ecdf" : l.t === "isub" ? "#eef0f5" : "#ecefe9" }); pg.line(M, yy, PW - M, yy, { color: ink, lw: l.t === "grand" ? 0.8 : 0.4 }); zebra = 0; }
      const bold = SUBS.has(l.t);
      it.cells.forEach((w, i) => { const block = w.length * lh, base = yy + (it.h - block) / 2 + fs * 0.82; // vertical centring of the cell's text block
        w.forEach((txt, k) => { if (txt === "") return; const right = rightCols.includes(i);
          pg.text(right ? x0(i) + cw[i] - 3.5 : x0(i) + 3.5, base + k * lh, txt, { size: i === 9 ? fs - 0.4 : fs, bold: bold && (i === 2 || i === 8), align: right ? "right" : "left", color: i === 9 ? muted : ink }); }); });
      yy += it.h; });
  });
  return pdf.toBytes();
}
