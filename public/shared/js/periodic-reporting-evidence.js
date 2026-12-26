// Periodic Management Reporting — independent stage-aware material evidence (INDEPENDENT_STAGE_MATERIAL_EVIDENCE_V1) and the queue diagnostic.
// Pure and DOM-free. Everything here READS the server's canonical counts; nothing is recalculated. The evidence is dated book and planning evidence for
// the CURRENT active batches: it never states a physical shortage, a work stoppage, a ready batch or a readiness percentage. physical_shortage_count,
// work_stoppage_count and ready_batch_count are deliberately null on the server and are never shown as zero. A missing, withheld, old or conflicting
// contract fails closed: the report says the evidence is not available and prints no readiness reading from legacy flags.
import { hasPayload, num, fmtInt, fmtQty, fmtDate, fmtInstant } from "./periodic-reporting-contract.js?v=20261226-pr36";
import { sec, pipelineVm, PIPELINE_ORDER, deficitInsight, LEGACY_ASSESSMENTS } from "./periodic-reporting-model.js?v=20261226-pr36";
import { readinessOf, readinessNote } from "./periodic-reporting-readiness.js?v=20261226-pr36";

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
const arr = (v) => (Array.isArray(v) ? v : []);
const ymd = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const int = (v) => { const n = num(v); return n !== null && Number.isInteger(n) && n >= 0 ? n : null; };

export const EVIDENCE_CONTRACT = "INDEPENDENT_STAGE_MATERIAL_EVIDENCE_V1";
export const QUEUE_CONTRACT = "PIPELINE_QUEUE_READINESS_V1";
export const STAGES = Object.freeze(PIPELINE_ORDER.filter((s) => s !== "TRANSFERRED_ONLY"));
export const STAGE_LABEL = Object.freeze({ NOT_INITIATED: "Not initiated", WIP: "Work in process", FG_BULK: "Finished bulk", BOTTLED: "Bottled stock", MIXED: "Mixed stages" });
const STAGE_ADJ = Object.freeze({ NOT_INITIATED: "not-initiated", WIP: "work-in-process", FG_BULK: "finished-bulk", BOTTLED: "bottled", MIXED: "mixed-stage" });
export const stageLabel = (s) => STAGE_LABEL[s] || String(s || "Unknown stage").replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());

// ---- exhaustive status wording -----------------------------------------------------------------------------------------------------------
// Every status the server's planning and evidence layers can return (perf candidate and stage evidence candidate), in plain management language.
// v = verb (conjugated for one or many), rest = the predicate, short = a table label, group = how it is read:
//   deficit   a dated book-stock deficit on a mandatory item (book discrepancy, not a physical count)
//   contend   shared gross demand against the same book stock (competition between batches, not a shortage)
//   review    records to reconcile or resolve before the position can be read
//   basis     the mandatory requirement basis is missing
//   context   a stage fact that is not a requirement or a problem
//   neutral   no gross deficit observed in book evidence (not allocated, not readiness)
export const RM_STATUS = Object.freeze({
  DIRECT_GROSS_BOOK_DEFICIT: { group: "deficit", short: "Recorded quantity below requirement", v: "have", rest: "recorded raw-material quantity below the gross requirement on at least one mandatory raw material (book record, not a physical count)" },
  START_POPULATION_GROSS_CONTENTION: { group: "contend", short: "Competing demand", v: "compete", rest: "for the same book stock as other batches that may start (competing demand, not a shortage of their own)" },
  NO_GROSS_DEFICIT_OBSERVED_NOT_ALLOCATED: { group: "neutral", short: "No gross deficit observed", v: "show", rest: "no gross book deficit; stock is not allocated to the batch, so this is not a readiness reading" },
  BOOK_EVIDENCE_EXCEPTION: { group: "review", short: "Stock record exception", v: "have", rest: "a stock-record exception on a mandatory raw material: the book record has to be resolved before the batch can be read. It is not evidence of a physical shortage, and the batch is not cleared" },
  INTERNAL_SEMI_ROUTE_REVIEW: { group: "review", short: "Semi-finished route", v: "use", rest: "an internal semi-finished route that needs review" },
  GROSS_ISSUE_RECONCILIATION_REQUIRED: { group: "review", short: "Issues to reconcile", v: "have", rest: "raw-material issues recorded that need reconciling" },
  ISSUE_OR_UOM_REVIEW: { group: "review", short: "Issue or unit review", v: "have", rest: "issue or unit-of-measure records to review" },
  NO_MANDATORY_STOCK_LINE_EVIDENCE: { group: "basis", short: "No mandatory stock line", v: "have", rest: "no mandatory stock-held raw-material line recorded" },
  IDENTITY_REVIEW: { group: "review", short: "Batch identity", v: "have", rest: "a batch identity to review" },
  WHOLE_BOM_BASIS_MISSING: { group: "basis", short: "No recipe basis", v: "have", rest: "no mandatory raw-material basis recorded" },
  WHOLE_BOM_ISSUE_RECONCILIATION: { group: "review", short: "Issues to reconcile", v: "have", rest: "issue records to reconcile against the recipe" },
  WHOLE_BOM_OUTSTANDING_OPERATION_UNCONFIRMED: { group: "context", short: "Recipe balance outstanding", v: "have", rest: "whole-recipe balances outstanding; the current operation is not confirmed, so this is not a need for material now" },
  NO_RECORDED_BOM_OUTSTANDING_OPERATION_UNCONFIRMED: { group: "context", short: "No recipe balance recorded", v: "have", rest: "no outstanding recipe line recorded; the current operation is not confirmed" },
  PRIOR_STAGE_RM_NOT_CURRENT_READINESS_EVIDENCE: { group: "context", short: "Earlier-stage material", v: "are", rest: "past the raw-material stage; earlier requirements are not current needs" },
});
export const PM_STATUS = Object.freeze({
  PM_PLAN_MISSING_OR_NO_FILLABLE_UNITS: { group: "basis", short: "No packing plan", v: "have", rest: "no packing-material plan, or no fillable unit" },
  LATER_STAGE_ESTIMATED_PM: { group: "context", short: "Later-stage estimate", v: "carry", rest: "packing material estimated for a later stage (a planning estimate, not a current requirement)" },
  RESIDUAL_BULK_ESTIMATED_PM: { group: "context", short: "Residual-bulk estimate", v: "carry", rest: "packing material estimated from the residual bulk (a planning estimate)" },
  BOTTLED_SECONDARY_GROSS_PM: { group: "context", short: "Secondary packing, gross", v: "show", rest: "secondary packing material gross; this is not a verified current operation" },
  CURRENT_PACKING_COMMITMENT_UNCONFIRMED: { group: "review", short: "Packing commitment", v: "are", rest: "packing; the packing commitment is not confirmed" },
});
// Row-level evidence statuses (full export and the missing-basis list): the cause, and what has to be done. None of them is a stock shortage.
export const EVIDENCE_STATUS = Object.freeze({
  IDENTITY_EXCEPTION: ["Batch identity exception", "Resolve the batch record so one active record matches the pipeline."],
  ACTIVITY_IDENTITY_EXCEPTION: ["Activity cannot be tied to the batch", "Map the logged activity to a single activity kind."],
  RM_PRIOR_STAGE_EVIDENCE_REQUIRED: ["Earlier raw-material stage to confirm", "Confirm the earlier raw-material evidence; it is not re-required as a current need."],
  ROUTINE_STORAGE_PENDING_RM_NOT_ESTABLISHED: ["Routine intermediate storage", "None: intermediate storage can be normal while the batch waits for a production slot; it is not a shortage."],
  CURRENT_OPERATION_PENDING_RM_NOT_ESTABLISHED: ["Current operation; raw material not established", "Confirm which raw materials the current operation still needs."],
  HISTORICAL_RM_CURRENT_APPLICABILITY_NOT_ESTABLISHED: ["Earlier raw material, applicability not established", "None for raw material: past-stage requirements are not re-required."],
  STAGE_EVIDENCE_EXCEPTION: ["Stage evidence exception", "Review the stage record for this batch."],
  CURRENT_PACKING_SKU_MASTER_GAP: ["Packing in progress, no active SKU", "Record the active SKU, or document a bulk or internal-use route. Not-applicable is not assumed."],
  PACKAGED_HOLDING_STOCK_RECONCILIATION_REQUIRED: ["Packaged holding to reconcile", "Reconcile the packaged holding stock."],
  PM_REQUIREMENT_MASTER_GAP: ["No packing-material requirement on the active SKU", "Record the packing-material requirement for the active SKU."],
  CURRENT_PACKING_RESIDUAL_COMMITMENT_REQUIRED: ["Packing; residual commitment needed", "Record the residual packing commitment."],
  PACKING_ROUTE_NOT_ESTABLISHED: ["No packing route", "Record the active SKU or a documented bulk or internal-use route. Not-applicable is not assumed."],
  BULK_BELOW_SMALLEST_ACTIVE_PACK: ["Bulk below the smallest active pack", "Decide the disposition of the residual bulk. It is not a stock shortage."],
  PACKAGING_COMPLETION_NOT_ESTABLISHED: ["Packaging completion not established", "Confirm packaging completion."],
  RESIDUAL_PACK_COMMITMENT_REQUIRED: ["Residual pack commitment needed", "Record the residual pack commitment."],
  LATER_PACK_REQUIREMENT_NOT_ESTABLISHED: ["Later pack requirement not established", "Record the later packing requirement."],
  ...Object.fromEntries(Object.entries(RM_STATUS).map(([k, m]) => [k, [m.short, ""]])),
});
const evStatus = (c) => EVIDENCE_STATUS[c] || [String(c || "Not stated").replace(/_/g, " ").toLowerCase().replace(/^./, (x) => x.toUpperCase()), ""];
const CONJ = { have: "has", are: "is", use: "uses", compete: "competes", show: "shows", carry: "carries" };
const pred = (m, n) => `${n === 1 ? CONJ[m.v] || m.v : m.v} ${m.rest}`;
const batches = (n) => `${fmtInt(n)} ${n === 1 ? "batch" : "batches"}`;
/** "not-initiated " when every batch with this raw-material status is in the not-initiated stage (the start population), otherwise nothing: never assumed. */
const startWord = (ev, code) => { const tot = ev.rm.find((x) => x.code === code)?.n || 0, ni = ev.stages.find((x) => x.state === "NOT_INITIATED")?.rm.find((x) => x.code === code)?.n || 0; return tot > 0 && tot === ni ? "not-initiated " : ""; };
export const deficitPhrase = (ev) => { const n = ev.rm.find((x) => x.code === "DIRECT_GROSS_BOOK_DEFICIT")?.n || 0; return `${fmtInt(n)} ${startWord(ev, "DIRECT_GROSS_BOOK_DEFICIT")}batch${n === 1 ? "" : "es"} with recorded raw-material quantity below the gross requirement`; };
export const contendPhrase = (ev) => { const n = ev.rm.find((x) => x.code === "START_POPULATION_GROSS_CONTENTION")?.n || 0; return `${fmtInt(n)} ${startWord(ev, "START_POPULATION_GROSS_CONTENTION")}batch${n === 1 ? "" : "es"} with competing demand for the same book stock`; };
export const unknownStatus = (kind, code) => ({ group: "review", short: String(code || "Status not stated").replace(/_/g, " ").toLowerCase().replace(/^./, (x) => x.toUpperCase()), v: "carry", rest: `a status this report does not recognise (${code}); it is shown as received` , unmapped: true, kind });
const rmMeta = (c) => RM_STATUS[c] || unknownStatus("RM", c);
const pmMeta = (c) => PM_STATUS[c] || unknownStatus("PM", c);

// ---- the contract, validated ---------------------------------------------------------------------------------------------------------------
const group = (list, key, known) => { const m = new Map(), seen = new Set(); for (const r of arr(list).filter(obj)) { const s = String(r.primary_state ?? ""), n = int(r.batches), code = String(r[key] ?? ""); if (!s || n === null || !code) return { error: "A stage or status count was malformed." }; if (!STAGES.includes(s)) return { error: `The server returned a stage this report does not recognise (${s}).` }; if (!known[code]) return { error: `The server returned a status this report does not recognise (${code}).` }; if (seen.has(`${s}|${code}`)) return { error: `The status ${code} was counted twice for the ${stageLabel(s).toLowerCase()} stage.` }; seen.add(`${s}|${code}`); const a = m.get(s) || []; a.push({ code, n }); m.set(s, a); } return { map: m }; };
const keyOf = (r) => `${r.product_id ?? ""}|${String(r.batch_number ?? "").trim().toLowerCase()}`;
/** A list of batch keys is valid only when every row names a product, a batch and a known stage and no key repeats. */
const keyedList = (list, label) => { const seen = new Set(); for (const r of list) { if (r.product_id === null || r.product_id === undefined || r.product_id === "" || !String(r.batch_number ?? "").trim()) return `${label} contained a row without a product and batch.`; if (!STAGES.includes(String(r.primary_state ?? ""))) return `${label} contained a row with a stage this report does not recognise.`; const k = keyOf(r); if (seen.has(k)) return `${label} named the same batch twice.`; seen.add(k); } return null; };
/** The independent stage-aware evidence of a document, or the precise reason there is none. status: OK | EMPTY | CONFLICT | LEGACY | WITHHELD | UNAVAILABLE | NOT_IN_REPORT. */
export function independentEvidence(doc) {
  const s = sec(doc, "material_shortages");
  if (!s) return { status: "NOT_IN_REPORT" };
  if (s.status === "WITHHELD") return { status: "WITHHELD", reason: s.reason || null };
  const d = hasPayload(s) ? s.data : null;
  if (!obj(d)) return { status: "UNAVAILABLE", sectionStatus: s.status || null, reason: s.reason || null };
  const e = d.independent_material_evidence;
  if (e === undefined || e === null) return { status: "LEGACY" }; // an older server: no independent evidence, nothing is reconstructed
  if (!obj(e) || e.contract !== EVIDENCE_CONTRACT) return { status: "LEGACY", invalid: true };
  const conflict = (why, extra = {}) => ({ status: "CONFLICT", state: String(e.state || "UNSTATED"), why, observedAt: e.observed_at || null, active: int(e.active_batches), evidenceRows: int(e.evidence_rows), evidenceKeys: int(e.evidence_keys), mismatched: int(e.mismatched_rows), invalid: int(e.invalid_rows), unsupported: int(e.unsupported_claim_rows), ...extra });
  // Stale, failed or not-yet-assessed serving states: the earlier assessment is never shown as current, and no reading is inferred.
  if (typeof e.state === "string" && (e.state === "NOT_ESTABLISHED" || e.state.startsWith("STALE_"))) {
    const fr = obj(e.freshness) ? e.freshness : {};
    // One reading of the server's status for every surface (headline, detail, PDF, infographic): what is happening, whether to wait, and who must act.
    const rd = readinessOf({ ...fr, freshness_state: fr.freshness_state || e.state }), why = [rd.headline, rd.detail, rd.action].filter(Boolean).join(" ");
    return { status: "STALE", state: e.state, why, readiness: rd, observedAt: fr.calculated_at || e.observed_at || null };
  }
  if (e.state !== "PLANNING_EVIDENCE_ONLY" || e.identity_reconciled !== true) return conflict("The source batch identities or evidence did not reconcile on the server, so no readiness reading is shown.");
  // Deliberately null claims: a value here would be an unsupported claim, and it is refused rather than displayed.
  if (["physical_shortage_count", "work_stoppage_count", "ready_batch_count"].some((k) => e[k] !== null && e[k] !== undefined)) return conflict("The server supplied a physical-shortage, stoppage or ready-batch count that this evidence cannot support. It was not used.");
  const active = int(e.active_batches), rows = int(e.evidence_rows), keys = int(e.evidence_keys);
  if (active === null || rows !== active || keys !== active || int(e.invalid_rows) !== 0 || int(e.mismatched_rows) !== 0 || int(e.unsupported_claim_rows) !== 0) return conflict("The evidence counts do not agree with the active pipeline.");
  const rmG = group(e.rm_status_counts, "status", RM_STATUS), pmG = group(e.pm_status_counts, "status", PM_STATUS);
  if (!Array.isArray(e.stages) || !Array.isArray(e.rm_status_counts) || !Array.isArray(e.pm_status_counts)) return conflict("The stage counts were not supplied in the agreed shape.");
  if (rmG.error || pmG.error) return conflict(rmG.error || pmG.error);
  const rmBy = rmG.map, pmBy = pmG.map, seenStages = new Set();
  const stages = [];
  for (const st of arr(e.stages).filter(obj)) {
    const state = String(st.primary_state ?? ""), n = int(st.batches), mr = int(st.missing_rm_basis), mp = int(st.missing_pm_basis), mb = int(st.missing_both_basis), me = int(st.missing_either_basis);
    const rm = rmBy.get(state) || [], pm = pmBy.get(state) || [];
    if (!STAGES.includes(state)) return conflict(`The server returned a stage this report does not recognise (${state || "blank"}).`);
    if (seenStages.has(state)) return conflict(`The ${stageLabel(state).toLowerCase()} stage was counted twice.`);
    seenStages.add(state);
    if (!state || [n, mr, mp, mb, me].includes(null) || rm.reduce((a, x) => a + x.n, 0) !== n || pm.reduce((a, x) => a + x.n, 0) !== n || me !== mr + mp - mb) return conflict(`The ${stageLabel(state).toLowerCase()} stage counts do not agree.`);
    stages.push({ state, label: stageLabel(state), batches: n, missingRm: mr, missingPm: mp, missingBoth: mb, missingEither: me, rm: rm.slice().sort((a, b) => a.code < b.code ? -1 : 1), pm: pm.slice().sort((a, b) => a.code < b.code ? -1 : 1) });
  }
  if (stages.reduce((a, x) => a + x.batches, 0) !== active || [...rmBy.keys(), ...pmBy.keys()].some((k) => !stages.some((x) => x.state === k))) return conflict("The stage counts do not add up to the active batches.");
  const order = (a, b) => { const i = STAGES.indexOf(a.state), j = STAGES.indexOf(b.state); return (i < 0 ? 99 : i) - (j < 0 ? 99 : j) || (a.state < b.state ? -1 : 1); };
  stages.sort(order);
  const totalBy = (key) => { const m = new Map(); for (const st of stages) for (const r of st[key]) m.set(r.code, (m.get(r.code) || 0) + r.n); return [...m].map(([code, n]) => ({ code, n })).sort((a, b) => b.n - a.n || (a.code < b.code ? -1 : 1)); };
  const sum = (f) => stages.reduce((a, x) => a + x[f], 0);
  // The list of batches without a basis and the optional complete export are reconciled to the stage counts; any disagreement fails the whole evidence closed.
  if (!Array.isArray(e.missing_basis)) return conflict("The missing-basis list was not supplied, so the missing-basis counts cannot be reconciled.");
  const miss = e.missing_basis.filter(obj);
  if (miss.length !== e.missing_basis.length) return conflict("The missing-basis list contained a malformed entry.");
  if (miss.length !== sum("missingEither")) return conflict(`The missing-basis list has ${miss.length} batch${miss.length === 1 ? "" : "es"} but the stage counts say ${sum("missingEither")}.`);
  const missKeyErr = keyedList(miss, "The missing-basis list"); if (missKeyErr) return conflict(missKeyErr);
  for (const st of stages) if (miss.filter((r) => r.primary_state === st.state).length !== st.missingEither) return conflict(`The missing-basis list does not match the ${st.label.toLowerCase()} stage count.`);
  let exportRows = null;
  if (e.rows_included === true) {
    if (!Array.isArray(e.rows)) return conflict("The complete evidence export was announced but not supplied.");
    const rows = e.rows.filter(obj);
    if (rows.length !== e.rows.length || rows.length !== active) return conflict(`The complete evidence export has ${e.rows.length} rows for ${active} active batches.`);
    const rk = keyedList(rows, "The complete evidence export"); if (rk) return conflict(rk);
    for (const st of stages) if (rows.filter((r) => r.primary_state === st.state).length !== st.batches) return conflict(`The complete evidence export does not match the ${st.label.toLowerCase()} stage count.`);
    const have = new Set(rows.map(keyOf)); if (miss.some((r) => !have.has(keyOf(r)))) return conflict("A batch in the missing-basis list is not in the complete evidence export.");
    exportRows = rows;
  } else if (e.rows !== null && e.rows !== undefined) return conflict("Evidence rows were supplied without the complete-export flag, so they were not used.");
  const base = { status: active === 0 ? "EMPTY" : "OK", observedAt: e.observed_at || null, observed: ymd(e.observed_at), rmBook: ymd(e.rm_book_as_of), pmBook: ymd(e.pm_book_as_of), active, stages, rm: totalBy("rm"), pm: totalBy("pm"),
    missingRm: sum("missingRm"), missingPm: sum("missingPm"), missingBoth: sum("missingBoth"), missingEither: sum("missingEither"), missing: miss, missingMismatch: false, rows: exportRows, rowsIncluded: !!exportRows, preview: e.rows_included !== true };
  return base;
}
/** A product name for a batch of the evidence, from the pipeline rows of the same document (the evidence rows carry product ids). */
function nameIndex(doc) {
  const m = new Map();
  for (const r of pipelineVm(doc).raw || []) if (r && r.product_id !== null && r.product_id !== undefined) m.set(`${r.product_id}|${String(r.batch_number ?? "").trim().toLowerCase()}`, r.product_name || null);
  return (id, batch) => m.get(`${id}|${String(batch ?? "").trim().toLowerCase()}`) || null;
}
const dated = (d) => (d ? fmtDate(d) : "date not recorded");

// ---- what to say --------------------------------------------------------------------------------------------------------------------------
export const RM_PRIORITY_CAUSE = Object.freeze({
  STOCK_RECORD_EXCEPTION_NEGATIVE_BOOK_QUANTITY: "Stock record shows a negative balance",
  STOCK_RECORD_EXCEPTION_NO_STOCK_ROW: "No stock record for the item",
  STOCK_RECORD_EXCEPTION_DUPLICATE_ROWS: "More than one stock record for the item",
  STOCK_RECORD_EXCEPTION_NO_QUANTITY: "Stock record has no quantity",
  RECORDED_QUANTITY_BELOW_REQUIREMENT: "Recorded stock below a batch requirement",
  COMPETING_DEMAND: "Demand from several batches exceeds recorded stock",
  INTERNAL_SEMI_ROUTE: "Made in-house (semi-process route)",
  ISSUE_OR_UNIT_DISCREPANCY: "Issue or unit discrepancy" });
/** Raw-material priority from the server's reconciled book evidence of not-initiated batches. Null unless the server states it ESTABLISHED and its batch count reconciles. */
export function rmPriority(doc) {
  const s = sec(doc, "material_shortages"), d = hasPayload(s) ? s.data : null, p = d && typeof d === "object" ? d.rm_material_priority : null;
  if (!p || typeof p !== "object" || p.contract !== "RM_MATERIAL_PRIORITY_V1") return null;
  if (p.state !== "ESTABLISHED" || p.reconciliation?.reconciles !== true || !Array.isArray(p.items)) return { established: false, state: String(p.state || "NOT_ESTABLISHED") };
  const items = p.items.filter((x) => x && typeof x === "object" && x.name).map((x) => ({ rank: num(x.rank), name: String(x.name), uom: x.uom ? String(x.uom) : "", cause: String(x.cause || ""), label: RM_PRIORITY_CAUSE[x.cause] || String(x.cause || "").replace(/_/g, " ").toLowerCase(), batches: num(x.batches), book: x.book_quantity, exception: String(x.cause || "").startsWith("STOCK_RECORD_EXCEPTION") }));
  const summary = (Array.isArray(p.cause_summary) ? p.cause_summary : []).filter((x) => x && typeof x === "object").map((x) => ({ cause: String(x.cause || ""), label: RM_PRIORITY_CAUSE[x.cause] || String(x.cause || "").replace(/_/g, " ").toLowerCase(), items: num(x.items), batches: num(x.batches_with_item) }));
  return { established: true, items, summary, exceptionBatches: num(p.reconciliation.stock_record_exception_batches_derived), assessed: num(p.batches_assessed), exceptions: items.filter((x) => x.exception), limitation: p.limitation ? String(p.limitation) : "", packing: p.packing_material?.state === "NOT_ESTABLISHED" ? String(p.packing_material.reason || "") : "" };
}
export const DISCLAIMER = "This is dated book and planning evidence for the current active batches. It does not show a physical shortage, a work stoppage or that a batch is ready, and no percentage of ready or blocked production is stated.";
export function evidenceDates(ev) {
  if (!ev || (ev.status !== "OK" && ev.status !== "EMPTY")) return "";
  const parts = [ev.observed ? `Read on ${fmtDate(ev.observed)}` : "Read date not recorded"];
  parts.push(ev.rmBook && ev.pmBook && ev.rmBook === ev.pmBook ? `raw- and packing-material book stock as at ${fmtDate(ev.rmBook)}` : `raw-material book stock as at ${dated(ev.rmBook)}, packing-material book stock as at ${dated(ev.pmBook)}`);
  return `${parts.join("; ")}. This is the current position, whatever period was selected.`;
}
/** Why there is no reading, in one sentence (null when there is one). */
export function evidenceUnavailable(ev) {
  if (!ev) return "Independent stage-aware material evidence is not available for this report.";
  if (ev.status === "OK") return null;
  if (ev.status === "EMPTY") return "The server reports no active batches, so there is no material evidence to read. This is not the same as unavailable evidence.";
  if (ev.status === "WITHHELD") return "Material evidence is withheld for your access. It needs production and materials rights and the Production Execution Queue and material-board permissions; nothing is reconstructed from other tabs.";
  if (ev.status === "CONFLICT" || ev.status === "STALE") return ev.why;
  if (ev.status === "LEGACY") return "The server did not supply independent stage-aware material evidence (it is running an earlier version). No material readiness reading is shown, and none is inferred from queue flags or stock lines.";
  if (ev.status === "NOT_IN_REPORT") return "The material evidence section is not part of this report.";
  return "The material evidence could not be read for this report.";
}
const stageParts = (st, key, meta) => st[key].map((r) => ({ m: meta(r.code), n: r.n, code: r.code }));
/** Sentences for the narrative, the PDF and the detail view: one per stage and material kind, each naming its cause. */
export function evidenceStatements(ev, doc = null) {
  if (!ev || (ev.status !== "OK" && ev.status !== "EMPTY")) return [];
  if (ev.status === "EMPTY") return [{ tone: "note", text: evidenceUnavailable(ev) }];
  const out = [];
  out.push({ tone: "note", text: `Independent planning evidence covers ${batches(ev.active)} in the active pipeline (${ev.stages.map((s) => `${fmtInt(s.batches)} ${STAGE_ADJ[s.state] || s.label.toLowerCase()}`).join(", ")}). ${evidenceDates(ev)}` });
  for (const [key, label, meta] of [["rm", "Raw material", rmMeta], ["pm", "Packing material", pmMeta]]) {
    for (const st of ev.stages) {
      const parts = stageParts(st, key, meta).sort((a, b) => ({ deficit: 0, contend: 1, basis: 2, review: 3, context: 4, neutral: 5 }[a.m.group] - { deficit: 0, contend: 1, basis: 2, review: 3, context: 4, neutral: 5 }[b.m.group]) || b.n - a.n || (a.code < b.code ? -1 : 1));
      if (!parts.length) continue;
      const tone = parts.some((p) => p.m.group === "deficit") ? "deficit" : parts.some((p) => ["contend", "basis", "review"].includes(p.m.group)) ? "review" : "note";
      out.push({ tone, kind: key, stage: st.state, text: `${label}, ${st.label.toLowerCase()} (${batches(st.batches)}): ${parts.map((p) => `${batches(p.n)} ${pred(p.m, p.n)}`).join("; ")}.` });
    }
  }
  { const note = requirementExceptionNote(ev, doc); if (note) out.push({ tone: ev.missingEither || /^Requirement exceptions/.test(note) ? "review" : "note", text: note }); }
  out.push({ tone: "note", text: DISCLAIMER });
  return out;
}
/** The one sentence on material requirement exceptions, shared by every surface. With the deployed requirement-exception contract it states the distinct causes and never claims a blanket "no recorded
 *  requirement basis"; for an older server it keeps the earlier reading. Empty when there is nothing to say. */
export function requirementExceptionNote(ev, doc) {
  const x = doc ? requirementExceptionsV1(doc) : null;
  if (x?.established) {
    const causes = [x.recipe ? `${fmtInt(x.recipe)} with no recorded recipe` : "", x.pack ? `${fmtInt(x.pack)} with no packing-material basis${x.both ? ` (${fmtInt(x.both)} with neither)` : ""}` : ""].filter(Boolean);
    return `Requirement exceptions have distinct causes${causes.length ? `: ${causes.join(" and ")}` : ""}. The other readings (a later packing stage, residual bulk, not applicable) are listed by cause in the requirement exceptions, each with its own action and some needing none yet. They are record or planning exceptions, not stock shortages.`;
  }
  if (ev.missingEither) return `${batches(ev.missingEither)} ${ev.missingEither === 1 ? "has" : "have"} a material requirement exception (raw material ${fmtInt(ev.missingRm)}, packing material ${fmtInt(ev.missingPm)}, both ${fmtInt(ev.missingBoth)}); a batch with both is counted once. The breakdown by cause is not available for this report. These are record exceptions to review, not stock shortages.`;
  return "Every active batch has a recorded mandatory requirement basis for both raw and packing material.";
}
/** One short line for the cards: the two headline planning observations, never a readiness reading. */
export function evidenceHeadline(ev) {
  if (!ev || ev.status !== "OK") return evidenceUnavailable(ev);
  const find = (list, code) => list.find((x) => x.code === code)?.n || 0;
  const d = find(ev.rm, "DIRECT_GROSS_BOOK_DEFICIT"), c = find(ev.rm, "START_POPULATION_GROSS_CONTENTION");
  const bits = [];
  if (d) bits.push(deficitPhrase(ev));
  if (c) bits.push(contendPhrase(ev));
  if (ev.missingEither) bits.push(`${batches(ev.missingEither)} with a material requirement exception`);
  return bits.length ? `${bits.join(" · ")} of ${fmtInt(ev.active)} active. Based on recorded stock and the recorded requirement of each batch, not a physical count.` : `No gross book deficit, shared-stock contention or missing basis observed among ${fmtInt(ev.active)} active batches, on recorded stock and the recorded requirement of each batch (not a physical count).`;
}
/** Stage table: rows by stage, columns batches, direct gross deficit, shared contention, basis gaps (either). Counts are the server's, never summed across statuses here. */
export function evidenceTable(ev) {
  if (!ev || ev.status !== "OK") return null;
  const cnt = (st, key, code) => st[key].find((r) => r.code === code)?.n || 0;
  const rows = ev.stages.map((st) => ({ label: st.label, cells: [fmtInt(st.batches), st.state === "NOT_INITIATED" || cnt(st, "rm", "DIRECT_GROSS_BOOK_DEFICIT") ? fmtInt(cnt(st, "rm", "DIRECT_GROSS_BOOK_DEFICIT")) : "—", st.state === "NOT_INITIATED" || cnt(st, "rm", "START_POPULATION_GROSS_CONTENTION") ? fmtInt(cnt(st, "rm", "START_POPULATION_GROSS_CONTENTION")) : "—", fmtInt(st.missingEither)], warn: [false, cnt(st, "rm", "DIRECT_GROSS_BOOK_DEFICIT") > 0, cnt(st, "rm", "START_POPULATION_GROSS_CONTENTION") > 0, st.missingEither > 0] }));
  const tot = { label: "All active batches", total: true, cells: [fmtInt(ev.active), fmtInt(ev.rm.find((r) => r.code === "DIRECT_GROSS_BOOK_DEFICIT")?.n || 0), fmtInt(ev.rm.find((r) => r.code === "START_POPULATION_GROSS_CONTENTION")?.n || 0), fmtInt(ev.missingEither)], warn: [false, false, false, ev.missingEither > 0] };
  return { head: ["Stage", "Batches", "Quantity below requirement", "Competing demand", "Requirement exceptions"], rows: [...rows, tot] };
}
/** The full status table of the detail view and the PDF: stage, material kind, status, batches. */
export function statusRows(ev) {
  if (!ev || ev.status !== "OK") return [];
  const out = [];
  for (const [key, kind, meta] of [["rm", "Raw material", rmMeta], ["pm", "Packing material", pmMeta]]) for (const st of ev.stages) for (const r of st[key]) { const m = meta(r.code); out.push({ stage: st.label, kind, status: m.short, reading: `${m.rest.charAt(0).toUpperCase()}${m.rest.slice(1)}`, group: m.group, n: r.n, code: r.code, unmapped: !!m.unmapped }); }
  return out;
}
/** The batches without a requirement basis, with product, stage, what the evidence says and what to do. Never assumes not-applicable. */
export function missingBasisRows(ev, doc) {
  if (!ev || ev.status !== "OK" || !ev.missing) return null;
  const name = nameIndex(doc);
  return ev.missing.map((r) => {
    const rmGap = r.missing_rm_basis === true || int(r.mandatory_bom_lines) === 0 || r.mandatory_bom_lines === null || r.mandatory_bom_lines === undefined, pmGap = r.missing_pm_basis === true || int(r.pm_mandatory_lines) === 0 || r.pm_mandatory_lines === null || r.pm_mandatory_lines === undefined;
    const rmE = r.rm_evidence_status ? evStatus(r.rm_evidence_status) : null, pmE = r.pm_evidence_status ? evStatus(r.pm_evidence_status) : null;
    const acts = [];
    if (rmGap) acts.push(`Raw material: record the mandatory recipe basis (no recipe line is on file)${rmE?.[1] ? `. ${rmE[1]}` : ""}`.replace(/\.\.$/, "."));
    if (pmGap) acts.push(`Packing material: ${pmE?.[1] || "record the packing-material requirement or the documented packing route"}`);
    const pid = r.product_id ?? null;
    return { product: name(pid, r.batch_number) || (pid !== null ? `Product ${pid}` : "Product not identified"), productId: pid, batch: String(r.batch_number ?? "—"), stage: stageLabel(r.primary_state), state: r.primary_state, kinds: [rmGap ? "RM" : null, pmGap ? "PM" : null].filter(Boolean).join(" + ") || "—", rmEvidence: rmE ? rmE[0] : "—", pmEvidence: pmE ? pmE[0] : "—", action: acts.join(" ") };
  });
}
/** The batch-level material requirement exceptions: product, batch, stage, the exact recorded reason and the corrective action. Never assumes not-applicable.
 *  Each row also carries a category so the summary and the annexure agree: a missing recipe record, a missing packing record or route, or a residual bulk
 *  disposition (bulk below the smallest active pack, which is a disposition decision and not a missing record). When the recipe record is missing but the
 *  source classes the batch otherwise (for example routine intermediate storage), both facts are shown; neither is hidden. */
export const EXCEPTION_CATEGORY = Object.freeze({ RECIPE: "Recipe record missing", PACKING: "Packing requirement or route not recorded", RESIDUAL: "Residual bulk awaiting disposition" });
export function requirementExceptions(ev, doc) {
  const rows = missingBasisRows(ev, doc);
  if (!rows) return null;
  return rows.map((r, i) => {
    const m = ev.missing[i] || {}, parts = [], acts = [];
    const rmE = m.rm_evidence_status ? evStatus(m.rm_evidence_status) : null, pmE = m.pm_evidence_status ? evStatus(m.pm_evidence_status) : null;
    const residualOnly = !r.kinds.includes("RM") && m.pm_evidence_status === "BULK_BELOW_SMALLEST_ACTIVE_PACK";
    if (r.kinds.includes("RM")) {
      // The matrix counts a missing recipe line; the source may also class the batch (for example routine intermediate storage). Both are stated.
      parts.push(`Raw material: no mandatory recipe line is recorded${rmE && rmE[0] ? `; source status: ${rmE[0]}` : ""}`);
      acts.push(rmE?.[1] && !/^None/i.test(rmE[1]) ? `Raw material: ${rmE[1]}` : "Raw material: record the mandatory recipe basis, or document the route. Not-applicable is not assumed.");
    }
    if (r.kinds.includes("PM")) { parts.push(`Packing material: ${pmE ? pmE[0] : "no mandatory packing-material requirement is recorded"}`); acts.push(`Packing material: ${pmE?.[1] || "record the packing-material requirement or the documented packing route. Not-applicable is not assumed."}`); }
    const category = residualOnly ? EXCEPTION_CATEGORY.RESIDUAL : r.kinds.includes("RM") ? EXCEPTION_CATEGORY.RECIPE : EXCEPTION_CATEGORY.PACKING;
    return { product: r.product, batch: r.batch, stage: r.stage, category, reason: parts.join("; ") || "Requirement basis not recorded", action: acts.join(" ") };
  });
}
/** One sentence that describes the exception list by category, from the same rows the annexure prints (so the summary and the annexure always agree). */
export function exceptionSummary(list) {
  const n = list.length, by = (c) => list.filter((r) => r.category === c).length;
  const bits = [[EXCEPTION_CATEGORY.RECIPE, "with no mandatory recipe line recorded"], [EXCEPTION_CATEGORY.PACKING, "with no packing-material requirement or route recorded"], [EXCEPTION_CATEGORY.RESIDUAL, "holding residual bulk below the smallest active pack, awaiting a disposition decision"]].map(([c, t]) => (by(c) ? `${fmtInt(by(c))} ${t}` : "")).filter(Boolean);
  return `${fmtInt(n)} active batch${n === 1 ? "" : "es"} ${n === 1 ? "has" : "have"} a material requirement exception: ${bits.join("; ")}.`;
}
/** Every active evidence key with its statuses (the complete export view; null for a preview, which carries counts and the missing-basis list only). */
export function evidenceRowsAll(ev, doc) {
  if (!ev || ev.status !== "OK" || !ev.rows) return null;
  const name = nameIndex(doc);
  return ev.rows.map((r) => ({ product: name(r.product_id, r.batch_number) || (r.product_id != null ? `Product ${r.product_id}` : "Product not identified"), productId: r.product_id ?? null, batch: String(r.batch_number ?? "—"), stage: stageLabel(r.primary_state), state: r.primary_state, rm: rmMeta(r.rm_planning_status).short, pm: pmMeta(r.pm_planning_status).short, rmEvidence: r.rm_evidence_status ? evStatus(r.rm_evidence_status)[0] : "—", pmEvidence: r.pm_evidence_status ? evStatus(r.pm_evidence_status)[0] : "—", rmCode: r.rm_planning_status, pmCode: r.pm_planning_status, key: `${r.product_id}|${r.batch_number}`,
    lines: [["Mandatory recipe lines", r.mandatory_bom_lines], ["Recipe lines outstanding", r.recorded_bom_outstanding_lines], ["Packing-material lines", r.pm_mandatory_lines]].map(([l, v]) => [l, v === null || v === undefined ? "—" : fmtInt(v)]) }));
}

// ---- queue diagnostic (a scheduling observation, never a stoppage or a readiness reading) ----------------------------------------------------
export const QUEUE_REASON = Object.freeze({
  MATCHED_QUEUE_GATES: "matched to the queue", MISSING_PIPELINE_KEY: "pipeline key missing", DUPLICATE_PIPELINE_KEY: "duplicate pipeline key", DUPLICATE_QUEUE_KEY: "duplicate queue key",
  STAGE_MISMATCH: "queue stage differs from the pipeline", GATE_NOT_AVAILABLE: "queue gate not available", ABSENT_QUANTITY_UNKNOWN: "no usable quantity", ABSENT_NONPOSITIVE_CANDIDATE_QTY: "quantity not positive",
  ABSENT_NO_MONTH_DEMAND_INPUT: "no current-month demand input", ABSENT_OTHER_OR_SNAPSHOT_LAG: "not in the queue; cause not determined",
});
export function queueDiagnostic(doc) {
  const s = sec(doc, "pipeline"), d = hasPayload(s) ? s.data : null, q = d && obj(d.active_queue_coverage) ? d.active_queue_coverage : null;
  if (!q || q.contract !== QUEUE_CONTRACT) return null;
  const active = int(q.active_pipeline_rows), matched = int(q.matched_queue_rows), un = int(q.unmatched_rows);
  const ok = active !== null && matched !== null && un !== null && matched + un === active;
  const rows = arr(q.coverage_rows).filter(obj).map((r) => ({ state: String(r.primary_state ?? ""), coverage: String(r.coverage ?? ""), batches: int(r.batches), rm: int(r.rm_gate_flagged), pm: int(r.pm_gate_flagged), either: int(r.either_gate_flagged), both: int(r.both_gate_flagged), none: int(r.no_queue_gate_flag) }));
  const reasons = new Map(); for (const r of rows) if (r.coverage !== "MATCHED_QUEUE_GATES" && r.batches !== null) reasons.set(r.coverage, (reasons.get(r.coverage) || 0) + r.batches);
  const reasonList = [...reasons].map(([code, n]) => ({ code, n, label: QUEUE_REASON[code] || String(code).replace(/_/g, " ").toLowerCase() })).sort((a, b) => b.n - a.n || (a.code < b.code ? -1 : 1));
  const reasonSum = reasonList.reduce((a, x) => a + x.n, 0);
  return { ok: ok && reasonSum === un, active, matched, unmatched: un, rm: int(q.rm_gate_flagged), pm: int(q.pm_gate_flagged), either: int(q.either_gate_flagged), both: int(q.both_gate_flagged), none: int(q.no_queue_gate_flag), observed: ymd(q.pipeline_observed_at), month: ymd(q.queue_month), oldest: ymd(q.oldest_queue_refresh), newest: ymd(q.newest_queue_refresh), rows, reasons: reasonList };
}
/** The queue-flag sentence. "Flagged" is a queue allocation flag; nothing here says that work has stopped. */
export function queueSentence(q) {
  if (!q) return "Queue allocation coverage was not supplied by the server; no queue reading is shown.";
  if (!q.ok) return "The queue coverage counts did not reconcile, so no queue reading is shown.";
  const f = q.either === null ? "" : `${fmtInt(q.either)} of ${fmtInt(q.matched)} queue-matched batches carry a raw- or packing-material allocation flag (${fmtInt(q.rm)} raw, ${fmtInt(q.pm)} packing, ${fmtInt(q.both)} both; ${fmtInt(q.none)} none).`;
  return `${f} ${fmtInt(q.unmatched)} of ${fmtInt(q.active)} active batches are not matched to the queue${q.reasons.length ? `: ${q.reasons.map((r) => `${fmtInt(r.n)} ${r.label}`).join(", ")}` : ""}. Queue flags are a scheduling diagnostic; no flag does not mean ready, and a flag does not mean work has stopped.`.trim();
}

// ---- material constraint lines: see deficitInsight in the model (BOOK_STOCK_DEFICIT only; the earlier server's PHYSICAL_SHORTAGE lines are legacy book inferences and are not counted) ----
export { deficitInsight, LEGACY_ASSESSMENTS };

// ---- markers (restrained; never a positive readiness reading) --------------------------------------------------------------------------------
export function evidenceMarkers(doc) {
  const ev = independentEvidence(doc), out = {};
  out.production = ev.status === "OK" ? (ev.missingEither ? { tone: "watch", text: `${batches(ev.missingEither)} with a material requirement exception`, short: "Requirement exceptions" } : { tone: "dated", text: "Planning evidence only", short: "Planning evidence" })
    : ev.status === "STALE" && ev.readiness ? { tone: "unknown", text: ev.readiness.headline, short: ev.readiness.short } : { tone: "unknown", text: "Material evidence not available", short: "Not available" };
  const di = ev.status === "OK" ? deficitInsight(doc) : null;
  out.materials = !di || !di.readable ? (ev.status === "STALE" && ev.readiness ? { tone: "unknown", text: ev.readiness.headline, short: ev.readiness.short } : { tone: "unknown", text: "Material evidence not available", short: "Not available" })
    : di.lines ? { tone: "watch", text: `${di.lines} book-stock deficit line${di.lines === 1 ? "" : "s"} (dated book evidence)`, short: "Book-stock deficits" } : { tone: "dated", text: "Dated book evidence only", short: "Book evidence" };
  return out;
}
export { fmtInstant };

// ---- final server package (deployed 20 Dec 2026): distinct-batch material priority, requirement exceptions, source freshness ----------------------------
// All three are read from the server's own counts. A block that is internally inconsistent is refused whole ({ invalid }), never partly shown, and nothing is derived from legacy flags.
export const PRIORITY_CONTRACT = "MATERIAL_PRIORITY_V1";
/** Whether the report as a whole is an INTERIM report: its material evidence is not current, so the material statements rest on an earlier assessment. One reading for the screen, the PDF and the infographic;
 *  a report whose assessments are current (or that makes no material statement) is not marked. */
export function interimStatus(doc) {
  const ev = independentEvidence(doc);
  if (ev.status !== "STALE") return { interim: false, label: "", reason: "" };
  return { interim: true, label: "Interim material position: material evidence not current", reason: readinessNote(ev.readiness) || "Material evidence is not current." };
}
/** The three time scopes of a management report, kept apart: activity in the selected period, the position as it stands, and the procurement planning month. */
export function reportScopes(doc) {
  const q = quantitySection(doc), month = q?.month ? `${MONTHS[+q.month.slice(5, 7) - 1]} ${q.month.slice(0, 4)}` : "";
  const period = doc.kind === "monthly" ? `${MONTHS[+doc.to.slice(5, 7) - 1]} ${doc.to.slice(0, 4)}` : doc.kind === "weekly" ? `${fmtDate(doc.from)} to ${fmtDate(doc.to)}` : fmtDate(doc.to);
  return [["Sales and production activity", period], ["Stock, production and finance position", doc.generated_at ? `as read ${fmtInstant(doc.generated_at)}` : "latest read"], ...(month ? [["Procurement quantities", `${month} plan`]] : [])];
}
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** Requirement quantities (R3): the on-demand section "material_quantities", read once per report. Every block is the procurement planner's own reading for one material (gross requirement,
 *  stock, mrp net, outstanding indents, net after indents, MOQ) with an explicit state; the queue basis is a separate measure and is never added to or netted against it. A quantity the server
 *  did not supply is null (shown as a dash), never zero. */
export const QUANTITIES_CONTRACT = "MATERIAL_REQUIREMENT_QUANTITIES_V1";
export const QTY_STATES = Object.freeze({
  ESTABLISHED: "", PROVISIONAL: "provisional: purchase rounding is under review",
  REVIEW_REQUIRED: "requirement under review: the stock or mapping record needs attention, so only the gross requirement is shown",
  NOT_IN_PROCUREMENT_PLAN: "not in the procurement plan (made in-house or bought just in time)",
  UNIT_MISMATCH: "the queue unit differs from the plan unit, so no quantity is shown",
});
/** One material's block -> { state, gate, uom, gross, stock, mrp, open, net, moq, queue } or null when the block is absent or inconsistent (refused whole, never partly shown). */
export function parseQuantities(q) {
  const x = obj(q);
  if (!x || !Object.hasOwn(QTY_STATES, x.state)) return null;
  const out = { state: x.state, gate: x.gate ? String(x.gate) : "", uom: x.uom ? String(x.uom) : "", gross: null, stock: null, mrp: null, open: null, net: null, moq: null, queue: null };
  if (x.state === "NOT_IN_PROCUREMENT_PLAN" || x.state === "UNIT_MISMATCH") return out;
  const gross = num(x.gross_required_qty);
  if (gross === null || gross < 0) return null;
  out.gross = gross;
  if (x.state === "REVIEW_REQUIRED") return out;
  const stock = num(x.stock_qty), mrp = num(x.mrp_net_qty), open = num(x.outstanding_indent_qty), net = num(x.net_requirement_qty), moq = num(x.moq_qty);
  if (net === null || net < 0 || (open !== null && open < 0) || (mrp !== null && mrp < 0)) return null;
  Object.assign(out, { stock, mrp, open, net, moq });
  if (obj(x.queue_basis)) out.queue = { required: num(x.queue_basis.required_from_stock_qty), uncovered: num(x.queue_basis.uncovered_qty) };
  return out;
}
/** The section as a whole: { state, note, month, stockAsOf, basis, counts, items } or null when the server (or the read) supplied none. */
export function quantitySection(doc) {
  const s = sec(doc, "material_quantities");
  if (!s) return null;
  if (s.status === "WITHHELD") return { state: "WITHHELD", note: "Requirement quantities are shown only to readers with procurement access.", items: null };
  const d = hasPayload(s) ? obj(s.data) : null;
  if (s.source_changed) return { state: "UNAVAILABLE", note: "The material evidence was refreshed while this report was being prepared, so the requirement quantities were not combined with it. Generate the report again.", items: null };
  if (s.client_error || !d) return { state: "UNAVAILABLE", note: "Requirement quantities could not be read just now, so none are shown. A dash is never a zero.", items: null };
  if (d.contract !== QUANTITIES_CONTRACT) return { state: "UNAVAILABLE", note: "The requirement quantities were not in the expected form, so none are shown.", items: null };
  if (d.state === "UNAVAILABLE") return { state: "UNAVAILABLE", note: "The procurement plan could not be read just now, so no requirement quantity is shown. A dash is never a zero.", items: null };
  const items = obj(d.items) || {};
  return { state: String(d.state || ""), note: "", month: ymd(d.planning_month), stockAsOf: ymd(d.stock_as_of), basis: d.basis ? String(d.basis) : "", counts: obj(d.counts) || {}, items };
}
export const EXCEPTIONS_CONTRACT = "REQUIREMENT_EXCEPTIONS_V1";
export const PRIORITY_CLASS = Object.freeze({ RECORDED_STOCK_DEFICIT: "Recorded stock deficit", COMPETING_DEMAND: "Competing demand", RECEIVING_BACKED: "Receiving backed", ISSUE_PENDING_STOCK_AVAILABLE: "Issue pending, stock available", EVIDENCE_REVIEW: "Evidence review" });
export const RECORD_CLASS = Object.freeze({ NEGATIVE_STOCK_RECORD: "Negative stock record", MISSING_STOCK_RECORD: "No stock record", DUPLICATE_STOCK_RECORD: "More than one stock record", MISSING_STOCK_QUANTITY: "Stock record has no quantity", ISSUE_DISCREPANCY: "Issue or unit discrepancy", RECORDED_STOCK_DEFICIT: "Recorded stock below requirement", COMPETING_DEMAND: "Competing demand", INTERNAL_SEMI_ROUTE: "Made in-house (semi-process route)", EVIDENCE_REVIEW: "Evidence review" });
// The readiness check behind `records` covers only raw-material batches not yet started, and its classes are not all record defects (issue #641).
// defects = a record needs correcting; other = a shortage, shared demand or another reading that is not a defect.  When the supply position is assessed (`m`),
// a material it already lists as short or as not assessed for the same reason is not repeated: `repeated` counts those, so nothing is silently dropped.
const RECORD_DEFECTS = new Set(["NEGATIVE_STOCK_RECORD", "MISSING_STOCK_RECORD", "DUPLICATE_STOCK_RECORD", "MISSING_STOCK_QUANTITY", "ISSUE_DISCREPANCY"]);
const SHORTAGE_CLASSES = new Set(["RECORDED_STOCK_DEFICIT", "COMPETING_DEMAND"]);
const SAME_CAUSE = { NEGATIVE_STOCK_RECORD: ["NEGATIVE_STOCK"], MISSING_STOCK_RECORD: ["STOCK_ITEM_NOT_LINKED", "STOCK_ITEM_NOT_IN_LOAD"] };
export function splitRecords(records, m = null) {
  const assessed = m?.state === "ASSESSED";
  const short = new Set(assessed ? (m.rows || []).filter((r) => r.kind === "RM").map((r) => r.name) : []);
  const unassessed = new Map();
  if (assessed) for (const g of m.notAssessed || []) for (const x of g.materials) if (x.kind === "RM") unassessed.set(x.name, g.code);
  const out = { defects: [], other: [], repeated: 0 };
  for (const r of records || []) {
    if (SHORTAGE_CLASSES.has(r.klass) ? short.has(r.name) || unassessed.has(r.name) : SAME_CAUSE[r.klass]?.includes(unassessed.get(r.name))) out.repeated += 1;
    else (RECORD_DEFECTS.has(r.klass) ? out.defects : out.other).push(r);
  }
  return out;
}
export const PM_CATEGORY = Object.freeze({ MISSING_PACKING_REQUIREMENT: "No packing requirement recorded", MISSING_PACKING_ROUTE: "No packing route recorded", RESIDUAL_BULK_DISPOSITION: "Residual bulk below the smallest pack: disposition decision", IMMEDIATE_PACKING_COMMITMENT_REQUIRED: "Packing commitment required now", RESIDUAL_BULK_PACK_COMMITMENT_REQUIRED: "Residual bulk: pack commitment required", LATER_STAGE_PACKING: "Packing is a later stage", OTHER_EVIDENCE_EXCEPTION: "Other evidence exception" });
export const RM_CATEGORY = Object.freeze({ RECORDED_STOCK_DEFICIT: "Recorded stock deficit", COMPETING_DEMAND: "Competing demand", STOCK_RECORD_EXCEPTION: "Stock-record exception", ISSUE_DISCREPANCY: "Issue or unit discrepancy", INTERNAL_SEMI_ROUTE: "Made in-house (semi-process route)", MISSING_STOCK_LINE_EVIDENCE: "No stock line evidence", NO_DEFICIT_OBSERVED: "No deficit observed", PRIOR_STAGE_EVIDENCE_REQUIRED: "Prior-stage evidence required", HISTORICAL_RM_NOT_APPLICABLE_TO_CURRENT_STAGE: "Raw material no longer applies at this stage", CURRENT_OPERATION_RM_NOT_ESTABLISHED: "Current operation: raw material not established", ROUTINE_STORAGE_RM_NOT_ESTABLISHED: "Routine storage: raw material not established", OTHER_EVIDENCE_EXCEPTION: "Other evidence exception" });
const label = (map, code) => map[code] || String(code || "Not stated").replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());
const countMap = (o, map) => Object.entries(obj(o) || {}).map(([code, n]) => ({ code, label: label(map, code), n: int(n) })).filter((x) => x.n !== null).sort((a, b) => b.n - a.n || a.code.localeCompare(b.code));
const priorityData = (doc) => { const s = sec(doc, "material_shortages"), d = hasPayload(s) ? s.data : null; return obj(d) ? d : null; };

/** Distinct-batch material priority (RM and PM). null when the server did not supply the contract (older server); { invalid } when it is inconsistent. Never a physical shortage. */
export function materialPriority(doc) {
  const d = priorityData(doc), p = d ? obj(d.material_priority_v1) : null, qs = quantitySection(doc);
  if (!p) return null;
  if (p.contract !== PRIORITY_CONTRACT || !Array.isArray(p.kinds)) return { invalid: "The material priority block was not in the expected form, so it is not shown." };
  const kinds = {};
  for (const k of p.kinds) {
    if (!obj(k) || !["RM", "PM"].includes(k.kind) || kinds[k.kind]) return { invalid: "The material priority block repeated or misnamed a material kind, so it is not shown." };
    const assessed = int(k.assessed_batches), actionable = int(k.actionable_batches), sum = int(k.sum_of_item_batches), ranked = int(k.ranked_items), included = int(k.items_included);
    if ([assessed, actionable, sum, ranked, included].some((x) => x === null) || actionable > assessed || sum < actionable || !Array.isArray(k.items) || k.items.length !== included || included > ranked) return { invalid: "The material priority counts do not reconcile, so the block is not shown." };
    const items = k.items.map((x) => obj(x) ? { rank: int(x.rank), name: String(x.material || ""), uom: x.uom ? String(x.uom) : "", deficit: int(x.deficit_batches), competing: int(x.competing_demand_batches), affected: int(x.affected_batches), lines: int(x.requirement_lines), q: qs?.items ? parseQuantities(qs.items[k.kind]?.[String(x.material_id)]) : null } : null);
    if (items.some((x) => !x || x.rank === null || !x.name || x.affected === null || x.deficit === null || x.competing === null || x.affected < x.deficit || x.affected < x.competing)) return { invalid: "A ranked material in the priority block is malformed, so the block is not shown." };
    kinds[k.kind] = { assessed, actionable, sum, ranked, included, complete: included === ranked, items, classes: countMap(k.distinct_batches_by_class, PRIORITY_CLASS), queue: countMap(k.actionable_batches_by_queue_state, {}) };
  }
  if (!kinds.RM || !kinds.PM) return { invalid: "The material priority block lacked a material kind, so it is not shown." };
  const rec = obj(p.rm_stock_record_exceptions), records = rec && Array.isArray(rec.items) ? rec.items.filter(obj).map((x) => ({ name: String(x.name || ""), uom: x.uom ? String(x.uom) : "", batches: int(x.batches), klass: String(x.record_class || ""), label: label(RECORD_CLASS, x.record_class) })) : [];
  const ind = (Array.isArray(p.unsupported_distinctions) ? p.unsupported_distinctions : []).find((x) => obj(x) && x.distinction === "IND_PRIORITY");
  return { invalid: null, rm: kinds.RM, pm: kinds.PM, records, recordsState: rec ? String(rec.state || "NOT_ESTABLISHED") : "NOT_ESTABLISHED", indEstablished: ind ? ind.state === "ESTABLISHED" : false,
    indReason: ind?.reason ? String(ind.reason) : "", physicalVerified: p.physical_shortage_verified === true, wording: "Recorded in book stock; not a verified physical shortage." };
}

/** Requirement exceptions: distinct active batches from the existing per-batch evidence. The category totals of each kind must equal the evidence batch count. */
export function requirementExceptionsV1(doc) {
  const d = priorityData(doc), e = d ? obj(obj(d.material_priority_v1)?.requirement_exceptions) : null;
  if (!e) return null;
  if (e.contract !== EXCEPTIONS_CONTRACT) return { invalid: "The requirement exceptions block was not in the expected form, so it is not shown." };
  // The deployed readiness serving labels a current assessment PLANNING_EVIDENCE_ONLY (planning evidence, never a physical count): it is read when the server also marks it current.
  const planning = e.state === "PLANNING_EVIDENCE_ONLY" && e.evidence_current === true && e.identity_reconciled !== false;
  if (!planning && e.state !== "ESTABLISHED" && e.state !== "OK" && e.state !== "AVAILABLE") return { invalid: null, established: false, state: String(e.state || "NOT_ESTABLISHED") };
  const evidence = int(e.evidence_batches), active = int(e.active_batches), recipe = int(e.missing_recipe_batches), pack = int(e.missing_packing_material_basis_batches), both = int(e.missing_recipe_and_packing_basis_batches);
  const pm = countMap(e.pm_batches_by_category, PM_CATEGORY), rm = countMap(e.rm_batches_by_category, RM_CATEGORY), add = (l) => l.reduce((a, x) => a + x.n, 0);
  if ([evidence, active, recipe, pack, both].some((x) => x === null) || evidence > active || add(pm) !== evidence || add(rm) !== evidence || both > Math.min(recipe, pack)) return { invalid: "The requirement exception counts do not reconcile, so they are not shown." };
  return { invalid: null, established: true, observedAt: e.observed_at || null, evidence, active, recipe, pack, both, pm, rm, note: e.note ? String(e.note) : "",
    pmStage: obj(e.pm_batches_by_stage_and_source_status) || {}, rmStage: obj(e.rm_batches_by_stage_and_source_status) || {}, physicalVerified: e.physical_shortage_verified === true };
}

/** Each stock source with its own date and a stale marker, from sections.materials.data.source_freshness. null for an older server. */
export function sourceFreshness(doc) {
  const s = sec(doc, "materials"), d = hasPayload(s) ? s.data : null, f = obj(d) ? obj(d.source_freshness) : null;
  if (!f || !Array.isArray(f.sources)) return null;
  const KIND = { rm: "Raw material", plm: "Packing material", pm: "Packing material", consumable: "Consumables", fuel: "Fuel" };
  const sources = f.sources.filter(obj).map((x) => { const k = String(x.source_kind || ""); return { kind: k, label: KIND[k.toLowerCase()] || k.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) || "Source", at: ymd(x.source_as_at), age: int(x.age_days), state: ["CURRENT", "STALE", "MISSING"].includes(x.state) ? x.state : "MISSING" }; });
  return { asOf: ymd(f.as_of), staleAfter: int(f.stale_after_days), sources, stale: sources.filter((x) => x.state === "STALE"), missing: sources.filter((x) => x.state === "MISSING") };
}
/** One sentence per stale or missing source, for every surface. */
export const freshnessNotes = (fr) => (fr ? [...fr.stale.map((x) => `${x.label} stock is stale: last recorded ${x.at ? fmtDate(x.at) : "on an unrecorded date"}${x.age ? ` (${x.age} days old)` : ""}.`), ...fr.missing.map((x) => `${x.label} stock has no recorded date.`)] : []);
// ---- indirect materials (consumables and fuel): the server's own ranking, deployed 24 Dec 2026 (IND_REQUIREMENT_PRIORITY_V1) ----------------------------------
// Read as supplied: the server ranks, nets stock and open indents and states the basis of each item. Nothing is recalculated here. A block that does not reconcile is refused whole.
export const IND_PRIORITY_CONTRACT = "IND_REQUIREMENT_PRIORITY_V1";
const IND_STATES = Object.freeze(["NOT_ESTABLISHED", "ESTABLISHED", "PROVISIONAL", "MIXED"]);
export function indRequirementPriority(doc) {
  const d = priorityData(doc), p = d ? obj(d.ind_requirement_priority) : null;
  if (!p) return null;
  if (p.contract !== IND_PRIORITY_CONTRACT || !IND_STATES.includes(p.state)) return { invalid: "The indirect-material priority was not in the expected form, so it is not shown." };
  if (p.state === "NOT_ESTABLISHED") return { invalid: null, established: false, reason: p.reason ? String(p.reason) : "" };
  const assessed = int(p.assessed_items), ranked = int(p.ranked_items), prov = int(p.provisional_items), provRanked = int(p.provisional_ranked_items);
  const bad = (t) => ({ invalid: `The indirect-material priority ${t}, so it is not shown.` });
  if ([assessed, ranked, prov, provRanked].some((x) => x === null) || !Array.isArray(p.items)) return bad("was incomplete");
  if (ranked > assessed || prov > assessed || provRanked > prov || provRanked > ranked || p.items.length > ranked) return bad("did not reconcile");
  if ((p.state === "ESTABLISHED" && prov !== 0) || (p.state === "PROVISIONAL" && prov !== assessed) || (p.state === "MIXED" && !(prov > 0 && prov < assessed))) return bad("did not agree with its own state");
  const items = [];
  for (const x of p.items) {
    const rank = obj(x) ? int(x.rank) : null, net = obj(x) ? num(x.net_requirement_qty) : null;
    if (!obj(x) || rank === null || !x.name || !["ESTABLISHED", "PROVISIONAL"].includes(x.evidence_state) || (net === null && x.procurement_restricted !== true)) return bad("had a malformed item");
    items.push({ restricted: x.procurement_restricted === true, rank, name: String(x.name), uom: x.uom ? String(x.uom) : "", provisional: x.evidence_state === "PROVISIONAL", net, gross: num(x.demand_qty), stock: num(x.stock_qty), open: num(x.outstanding_indent_qty), stockAsOf: ymd(x.stock_as_of), basis: x.basis_text ? String(x.basis_text) : "" });
  }
  if (items.filter((i) => i.provisional).length > provRanked) return bad("did not reconcile");
  return { invalid: null, established: true, state: p.state, assessed, ranked, provisional: prov, partial: p.partial_coverage === true, items };
}
/** The management reading of the ranking: one headline, one honest note about early indications, and one line per item. */
export function indView(ip, nItems) {
  const n = (c, one, many) => `${fmtInt(c)} ${c === 1 ? one : many}`;
  const headline = ip.assessed === 0 ? "No indirect material could be assessed this month." : ip.ranked === 0 ? `None of the ${n(ip.assessed, "assessed item", "assessed items")} needs further supply after stock and open indents.`
    : `${fmtInt(ip.ranked)} of ${n(ip.assessed, "assessed item", "assessed items")} still ${ip.ranked === 1 ? "needs" : "need"} supply after stock and open indents.`;
  const early = ip.provisional === 0 ? "" : ip.provisional === ip.assessed ? "These readings rest on fewer than 12 months of recorded use, so they are early indications, not purchase recommendations."
    : `${n(ip.provisional, "reading rests", "readings rest")} on fewer than 12 months of recorded use and ${ip.provisional === 1 ? "is an early indication" : "are early indications"}, not purchase recommendations.`;
  const partial = ip.partial ? "Some items are not ranked because their records need review." : "";
  const items = ip.items.slice(0, nItems).map((i) => ({ rank: i.rank, name: i.name, uom: i.uom, restricted: i.restricted, provisional: i.provisional, net: i.net, gross: i.gross, stock: i.stock, open: i.open, stockAsOf: i.stockAsOf, basis: i.basis,
    line: `${i.restricted ? "" : `${fmtQty(i.net)}${i.uom ? ` ${i.uom}` : ""} still needed · `}${i.stock === null ? "stock not recorded" : `${fmtQty(i.stock)} in stock`}${i.open ? ` · ${fmtQty(i.open)} on open indents` : ""}${i.basis ? ` · ${i.basis.replace(/^Based on/, "based on")}` : ""}${i.provisional ? " · early indication" : ""}` }));
  return { state: ip.state, headline, early, partial, assessed: ip.assessed, ranked: ip.ranked, provisional: ip.provisional, items, shown: items.length, complete: ip.items.length <= nItems && ip.items.length === ip.ranked, note: [early, partial].filter(Boolean).join(" ") };
}
export const PM_ACTION = Object.freeze({ MISSING_PACKING_REQUIREMENT: "Record the packing requirement", MISSING_PACKING_ROUTE: "Record the packing route", RESIDUAL_BULK_DISPOSITION: "Decide whether to pack, blend or dispose of the residual bulk", IMMEDIATE_PACKING_COMMITMENT_REQUIRED: "Commit packing material for packing now", RESIDUAL_BULK_PACK_COMMITMENT_REQUIRED: "Commit a pack size for the residual bulk", LATER_STAGE_PACKING: "No action yet: packing comes at a later stage", OTHER_EVIDENCE_EXCEPTION: "Review the batch evidence" });
export const RM_ACTION = Object.freeze({ STOCK_RECORD_EXCEPTION: "Correct the stock record", RECORDED_STOCK_DEFICIT: "Arrange supply, or confirm the physical stock", COMPETING_DEMAND: "Decide the batch order, or arrange supply", ISSUE_DISCREPANCY: "Reconcile the issue or unit", INTERNAL_SEMI_ROUTE: "Check the in-house semi-process batch", MISSING_STOCK_LINE_EVIDENCE: "Add the missing stock line", NO_DEFICIT_OBSERVED: "No action: no deficit recorded", PRIOR_STAGE_EVIDENCE_REQUIRED: "Complete the earlier-stage evidence", HISTORICAL_RM_NOT_APPLICABLE_TO_CURRENT_STAGE: "No action: raw material no longer applies at this stage", CURRENT_OPERATION_RM_NOT_ESTABLISHED: "No action: operation in progress", ROUTINE_STORAGE_RM_NOT_ESTABLISHED: "No action: routine storage", OTHER_EVIDENCE_EXCEPTION: "Review the batch evidence" });
/** One semantic reading of the material priorities, requirement exceptions and source freshness, shared by the screen, the PDF and the PNG so the three never differ. null when the server supplied none of it. */
export function priorityView(doc, nItems = 5) {
  const p = materialPriority(doc), x = requirementExceptionsV1(doc), fr = sourceFreshness(doc);
  if (!p && !x && !fr) return null;
  const out = { invalid: [], quantities: quantitySection(doc), kinds: [], ind: null, records: [], exc: null, freshness: freshnessNotes(fr), freshnessRows: fr?.sources || [], wording: "Recorded in book stock; not a verified physical shortage." };
  if (p?.invalid) out.invalid.push(p.invalid);
  else if (p) {
    for (const [k, name] of [["rm", "Raw materials"], ["pm", "Packing materials"]]) {
      const b = p[k], n = (c) => b.classes.find((y) => y.code === c)?.n || 0;
      out.kinds.push({ kind: k.toUpperCase(), name, assessed: b.assessed, actionable: b.actionable, deficit: n("RECORDED_STOCK_DEFICIT"), competing: n("COMPETING_DEMAND"), review: n("EVIDENCE_REVIEW"), ranked: b.ranked, shown: Math.min(nItems, b.items.length), complete: b.complete && b.items.length <= nItems,
        toProcure: b.items.filter((i) => i.q && i.q.net !== null && i.q.net > 0).map((i) => ({ rank: i.rank, name: i.name, uom: i.uom, affected: i.affected, open: i.q.open, net: i.q.net, provisional: i.q.state === "PROVISIONAL" })),
        items: b.items.slice(0, nItems).map((i) => ({ rank: i.rank, name: i.name, uom: i.uom, deficit: i.deficit, competing: i.competing, affected: i.affected, q: i.q, line: `${fmtInt(i.affected)} batch${i.affected === 1 ? "" : "es"} affected: ${fmtInt(i.deficit)} with a recorded deficit, ${fmtInt(i.competing)} competing for the same stock` })) });
    }
    out.records = p.records.filter((r) => r.name);
    // The head states the genuine source state only: a stale or missing consumables/fuel stock source (an update is pending), or otherwise just that the priority data is unavailable. RM/PM methodology is never applied.
    const indSrc = (fr?.sources || []).filter((s) => ["consumable", "fuel"].includes(String(s.kind).toLowerCase()));
    out.indHead = p.indEstablished ? "" : indSrc.some((s) => s.state === "STALE" || s.state === "MISSING") ? "Consumables stock update pending" : "Priority data unavailable";
    out.ind = p.indEstablished ? null : (p.indReason || "Indirect materials (consumables and fuel) have no requirement basis in the evidence, so no priority is established for them.");
  }
  { const ip = indRequirementPriority(doc);
    if (ip?.invalid) out.invalid.push(ip.invalid);
    else if (ip?.established) { out.indView = indView(ip, nItems); out.ind = null; out.indHead = ""; } }
  if (x?.invalid) out.invalid.push(x.invalid);
  else if (x?.established) out.exc = { active: x.active, evidence: x.evidence, recipe: x.recipe, pack: x.pack, both: x.both, observedAt: x.observedAt, pm: x.pm.map((c) => ({ ...c, action: PM_ACTION[c.code] || "Review the batch evidence", actionNeeded: !/^(LATER_STAGE_PACKING)$/.test(c.code) })), rm: x.rm.filter((c) => c.n > 0).map((c) => ({ ...c, action: RM_ACTION[c.code] || "Review the batch evidence", actionNeeded: !/^(NO_DEFICIT_OBSERVED|HISTORICAL_RM_NOT_APPLICABLE_TO_CURRENT_STAGE|CURRENT_OPERATION_RM_NOT_ESTABLISHED|ROUTINE_STORAGE_RM_NOT_ESTABLISHED)$/.test(c.code) })), note: x.note };
  else if (x && !x.established) { const ev = independentEvidence(doc); out.invalid.push(ev.status === "STALE" ? `Requirement exception causes are waiting for the material assessment. ${ev.why}` : `Requirement exception causes are not available (${x.state.replace(/_/g, " ").toLowerCase()}) from the material-priority assessment. Where the independent evidence names batches, their causes and corrective actions are listed with them.`); }
  return out;
}
