// Synthetic November 2026 reconciliation fixture, shaped exactly like the deployed statement (run 158) and tuned to the owner's benchmark counts and amounts.
// It is FIXTURE evidence: the row identities, names and per-row figures are generated; the aggregates (rows by stage, valuation classes, issue-evidence states, amounts) equal the deployed production reconciliation.
import { T, deptData } from "./fixtures.mjs";
import { parseLossless } from "../../../public/shared/js/periodic-reporting-contract.js";

const sc = (s) => { const [i, f = ""] = String(s).split("."); return BigInt(i + f.padEnd(4, "0").slice(0, 4)); };
const un = (n) => { const neg = n < 0n, a = (neg ? -n : n).toString().padStart(5, "0"); return `${neg ? "-" : ""}${a.slice(0, -4)}.${a.slice(-4)}`; };
let seed = 641;
const R = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
/** n positive amounts (4 dp) whose exact sum is `target` (a decimal string). */
export function split(n, target) {
  const t = sc(target), w = Array.from({ length: n }, () => 0.4 + R()), sw = w.reduce((a, b) => a + b, 0), out = [];
  let acc = 0n; for (let i = 0; i < n - 1; i++) { const v = BigInt(Math.max(1, Math.floor(Number(t) * (w[i] / sw)))); out.push(v); acc += v; }
  out.push(t - acc); return out.map(un);
}
const rate = (v, q) => un((sc(v) * 10000n) / sc(q)); // value / quantity, 4 dp here (the server sends it unrounded)
const NAMES = ["Kottamchukkadi", "Dhanwantharam", "Mahanarayana", "Yashti", "Ashwagandha", "Brahmi", "Chyavanaprasam", "Triphala", "Guggulu", "Balaswagandhadi", "Ksheerabala", "Lakshadi", "Nalpamaradi", "Pinda", "Sahacharadi", "Karpooradi", "Anu", "Narayana", "Murivenna", "Dhanwantharam 101"];
const FORMS = ["Thailam", "Kuzhambu", "Lehyam", "Choornam", "Kashayam", "Ghritam", "Arishtam", "Gulika"];
const UNITS = ["Kg", "Nos", "L"];
const name = (i) => `${NAMES[i % NAMES.length]} ${FORMS[(i * 3 + Math.floor(i / NAMES.length)) % FORMS.length]}`;

export const NOV = Object.freeze({ rows: 149, wip: 88, fg: 50, bottled: 11, established: "1007080.27", provisional: "1355293.38", unavailable: 14, excluded: 9, valuedRows: 25, valued: "414267.26", partlyRows: 18, partly: "290750.22", noIssue: 37, output: 8, postCutoff: 20, rates: 43, combined: "705017.48", uoms: { Kg: 62, Nos: 18, L: 8 } });

export function novemberData(stages = ["WIP", "FG_BULK", "BOTTLED"]) {
  seed = 641;
  const all = ["WIP", "FG_BULK", "BOTTLED"], sel = all.filter((s) => stages.includes(s));
  const base = deptData(sel, "2026-11-30", "wippartial");
  // ---- WIP: 88 reconstructed batches (62 Kg, 18 Nos, 8 L); 25 fully valued, 18 partly valued, 37 no issue evidence, 8 output already recorded; 20 post-cutoff issue lines excluded
  const states = [...Array(25).fill("V"), ...Array(18).fill("P"), ...Array(37).fill("N"), ...Array(8).fill("O")];
  const order = states.map((s, i) => [s, (i * 37) % 88]).sort((a, b) => a[1] - b[1]).map((x) => x[0]); // interleaved, deterministic
  const uoms = [...Array(62).fill("Kg"), ...Array(18).fill("Nos"), ...Array(8).fill("L")].map((u, i) => [u, (i * 53) % 88]).sort((a, b) => a[1] - b[1]).map((x) => x[0]);
  const vals = split(25, NOV.valued), pvals = split(18, NOV.partly);
  let vi = 0, pi = 0, after = 20;
  const wipRows = order.map((s, i) => {
    const q = String(uoms[i] === "Nos" ? 50 + (i % 9) * 25 : uoms[i] === "L" ? 40 + (i % 7) * 10 : 20 + (i % 11) * 15), uom = uoms[i];
    const state = { V: "VALUED_LOWER_BOUND", P: "PARTLY_VALUED_LOWER_BOUND", N: "NO_ISSUE_EVIDENCE", O: "OUTPUT_ALREADY_RECORDED_NOT_SEPARABLE" }[s];
    const issue = s === "N" ? 0 : 2 + (i % 4), valued = s === "V" || s === "O" ? issue : s === "P" ? issue - 1 : 0, value = s === "V" ? vals[vi++] : s === "P" ? pvals[pi++] : null;
    const ex = after > 0 && s !== "N" && i % 4 === 0 ? 1 : 0; after -= ex;
    return { row_key: `WIP:${100 + i}:N${String(i).padStart(3, "0")}`, stage: "WIP", value_basis: "HISTORICAL_OPEN_BATCH_LOWER_BOUND", substage: "OPEN_AT_CUTOFF", product_id: 100 + i, product_name: name(i), sku_id: null, sku_name: null, batch_number: `N${String(i).padStart(3, "0")}`, uom: null, quantity: null, rate: null, value_exact: null, estimated_value: null, position_basis: "RECONSTRUCTED", valuation_class: "UNAVAILABLE", unvalued_reason: "HISTORICAL_WIP_QUANTITY_NOT_EVIDENCED",
      reconstruction: { commenced_on: "2026-11-20", open_activities: ["Mixing"], work_log_rows: 3, bulk_recorded_at_cutoff: false, output_recorded_at_cutoff: s === "O", conflicting_batch_sizes: false },
      incurred_material: { basis: "RM_ISSUES_RECORDED_BEFORE_CUTOFF_AT_COSTING_RUN_RATE", in_statement_totals: false, state, issue_lines: issue, valued_lines: valued, unvalued_lines: issue - valued, value: value === null ? null : T(value), value_class: value === null ? null : "PROVISIONAL", rate_basis: "DRAFT_RUN:158", issue_lines_after_cutoff_excluded: ex, issue_lines_entered_after_cutoff_excluded: 0,
        batch_quantity: T(q), batch_uom: uom, quantity_basis: "BMR_BATCH_SIZE", quantity_reason: null, rate_per_batch_unit: value === null ? null : T(rate(value, q)), rate_unit_basis: "ISSUED_RM_COST_PER_BMR_UNIT",
        unvalued_reason: issue === 0 ? "NO_ISSUE_RECORDED_BEFORE_CUTOFF" : s === "O" ? "OUTPUT_ALREADY_RECORDED_NOT_SEPARABLE" : s === "P" ? "SOME_ISSUE_LINES_HAVE_NO_ELIGIBLE_RATE" : null,
        unvalued_lines_by_reason: { quantity_not_positive: 0, edited_after_cutoff_unverifiable: 0, no_resolved_rate: s === "P" ? (i % 2 ? 1 : 0) : 0, issue_unit_differs_from_rate_unit: s === "P" ? (i % 2 ? 0 : 1) : 0 } } };
  });
  if (after > 0) for (const r of wipRows) if (after > 0 && r.incurred_material.state !== "NO_ISSUE_EVIDENCE" && r.incurred_material.issue_lines_after_cutoff_excluded === 0) { r.incurred_material.issue_lines_after_cutoff_excluded = 1; after--; }
  // ---- FG bulk (50) and bottled (11): 18 established, 29 provisional, 14 unavailable; established and provisional amounts exact
  const kinds = [...Array(18).fill("E"), ...Array(29).fill("P"), ...Array(14).fill("U")].map((k, i) => [k, (i * 29) % 61]).sort((a, b) => a[1] - b[1]).map((x) => x[0]);
  const ev = split(18, NOV.established), pv = split(29, NOV.provisional);
  let ei = 0, qi = 0;
  const stock = kinds.map((k, i) => {
    const bottled = i % 61 >= 50, qn = bottled ? String(100 + i * 7) : String(150 + i * 11), id = 300 + i, value = k === "E" ? ev[ei++] : k === "P" ? pv[qi++] : null;
    return { row_key: `${bottled ? "bot" : "bulk"}:${id}`, stage: bottled ? "BOTTLED" : "FG_BULK", product_id: id, product_name: name(i + 3), sku_id: bottled ? 900 + i : null, sku_name: bottled ? `${name(i + 3)} ${[100, 200, 450][i % 3]} ml` : null, batch_number: `S${String(i).padStart(3, "0")}`, uom: bottled ? "Nos" : "L", quantity: T(qn), rate: value === null ? null : T(rate(value, qn)), rate_basis: "DRAFT_RUN:158",
      value_exact: k === "E" ? T(value) : null, value_provisional: k === "P" ? T(value) : null, estimated_value: null, valuation_class: k === "E" ? "ESTABLISHED" : k === "P" ? "PROVISIONAL" : "UNAVAILABLE", valuation_reason: k === "U" ? "RM_RATE_MISSING" : null, unvalued_reason: k === "U" ? "RM_RATE_MISSING" : null, position_basis: "RECONSTRUCTED" };
  });
  const rows = [...(sel.includes("WIP") ? wipRows : []), ...stock.filter((r) => sel.includes(r.stage))];
  const fg = stock.filter((r) => r.stage === "FG_BULK"), bt = stock.filter((r) => r.stage === "BOTTLED");
  const cnt = (rs, c) => rs.filter((r) => r.valuation_class === c).length, sumOf = (rs, f) => rs.reduce((a, r) => a + sc(r[f].__t), 0n);
  const stageStatus = { ...base.stage_status };
  if (sel.includes("WIP")) stageStatus.WIP = { ...stageStatus.WIP, detail_row_count: 88, lines: 88, unvalued_lines: 88, unavailable_lines: 88 };
  for (const [t, rs, ex] of [["FG_BULK", fg, 4], ["BOTTLED", bt, 5]]) if (sel.includes(t)) stageStatus[t] = { status: "AVAILABLE", reason: null, complete: false, value_basis: "EVIDENCED_INVENTORY", excluded_exception_keys: ex, lines: rs.length, established_lines: cnt(rs, "ESTABLISHED"), provisional_lines: cnt(rs, "PROVISIONAL"), unavailable_lines: cnt(rs, "UNAVAILABLE"), established_subtotal: T(un(sumOf(rs.filter((r) => r.valuation_class === "ESTABLISHED"), "value_exact"))), provisional_subtotal: T(un(sumOf(rs.filter((r) => r.valuation_class === "PROVISIONAL"), "value_provisional"))) };
  const stock2 = stock.filter((r) => sel.includes(r.stage));
  const estTotal = un(sumOf(stock2.filter((r) => r.valuation_class === "ESTABLISHED"), "value_exact")), provTotal = un(sumOf(stock2.filter((r) => r.valuation_class === "PROVISIONAL"), "value_provisional"));
  const stageTotals = Object.fromEntries(sel.map((t) => [t, null]));
  const exKeys = (sel.includes("FG_BULK") ? 4 : 0) + (sel.includes("BOTTLED") ? 5 : 0);
  const vt = { contract: "DEPARTMENTAL_VALUATION_CLASSES_V1", wip_position_availability: sel.includes("WIP") ? "PARTIAL" : null,
    ...(sel.includes("WIP") ? { wip_incurred_material: { basis: "RM_ISSUES_RECORDED_BEFORE_CUTOFF_AT_COSTING_RUN_RATE", in_statement_totals: false, value_class: "PROVISIONAL", rows: 88, no_issue_evidence_rows: 37, output_recorded_rows: 8, partly_valued_rows: 18, valued_rows: 25, valued_lower_bound: T(NOV.valued), partly_valued_lower_bound: T(NOV.partly) } } : {}),
    established_total: T(estTotal), provisional_total: T(provTotal), unavailable_lines: stock2.filter((r) => r.valuation_class === "UNAVAILABLE").length, wip_partial_unavailable_lines: sel.includes("WIP") ? 88 : 0, detail_row_count: rows.length, excluded_exception_keys: exKeys, stage_unavailable: false, established_and_provisional_total: null, total_state: "INCOMPLETE", wip_estimate_included: false };
  const { capture_observed_at, capture_cutoff_review, ...keep } = base;
  return { ...keep, rows, stage_status: stageStatus, stage_totals: stageTotals, totals_complete: false, statement_total: null, evidenced_scope: { stages: [], total: null, covers_all_selected: false }, estimate_totals: sel.includes("WIP") ? { WIP: null } : {}, valuation_totals: vt,
    historical_wip_evidence: { basis: "DAILY_WORK_LOG_RECORDED_BEFORE_CUTOFF", position: "LOWER_BOUND_ONLY", candidate_batches: 88, unresolved_identity_keys: 0, incurred_material_summary: { batches: 88, issue_lines_after_cutoff_excluded: 20, batch_quantity_established: 88, batch_quantity_not_established: 0 } } };
}
// The document as the client receives it: numbers stay exact tokens (parsed losslessly from the wire text, as the deployed transport does).
const wire = (v) => parseLossless(JSON.stringify(v).replace(/\{"__t":"([^"]+)"\}/g, "$1"));
export const novemberDoc = (stages) => wire({ contract_version: 1, report_id: "sasv:wip:2026-11-30", kind: "wip", to: "2026-11-30", generation_state: "ON_DEMAND", sections: { wip: { section: "wip", report_id: "sasv:wip:2026-11-30", status: "AVAILABLE", data: novemberData(stages) } } });
