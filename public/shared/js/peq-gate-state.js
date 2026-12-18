// Production Execution Queue — gate state helpers (pure, DOM-free).
// The queue snapshot can say, for each gate, that it is KNOWN BLOCKED, KNOWN CLEAR, or UNDER EVIDENCE REVIEW (RM_EVIDENCE_REVIEW / PM_EVIDENCE_REVIEW, or a null gate
// boolean). Evidence review is none of "blocked", "ready" or "shortage": it means the queue could not assess the batch from current records. The queue lane is a
// scheduling lane and is never read alone as a physical shortage status; known planning constraints are separated from evidence reviews by the gates themselves.
// Older servers return only RM_BLOCKED / RM_OK / RM_RECEIVING and PM_BLOCKED / PM_OK with boolean flags; they read exactly as before.
const up = (v) => String(v ?? "").toUpperCase();
const NA_STAGES = ["FG_BULK", "BOTTLED"];

/** "na" (FG bulk / bottled: RM is not an execution gate) | "ok" | "receiving" | "blocked" | "review". Conflicting or missing evidence is "review". */
export function rmGateState(row) {
  if (NA_STAGES.includes(up(row?.primary_state))) return "na";
  const gate = up(row?.rm_gate_status), ok = row?.is_rm_ok_for_stage;
  const byGate = gate === "RM_BLOCKED" ? "blocked" : gate === "RM_RECEIVING" ? "receiving" : gate === "RM_OK" ? "ok" : null;
  if (gate === "RM_EVIDENCE_REVIEW") return "review";
  if (byGate) {
    // A boolean that contradicts the gate status is not trusted either way.
    if (typeof ok === "boolean" && ((byGate === "blocked") === ok)) return "review";
    return byGate;
  }
  if (ok === true) return "ok";
  if (ok === false) return "blocked";
  return "review";
}
/** "ok" | "blocked" | "review". */
export function pmGateState(row) {
  const gate = up(row?.pm_gate_status), blocked = row?.is_pm_blocked;
  const byGate = gate === "PM_BLOCKED" ? "blocked" : gate === "PM_OK" || gate === "OK" ? "ok" : null;
  if (gate === "PM_EVIDENCE_REVIEW") return "review";
  if (byGate) {
    if (typeof blocked === "boolean" && ((byGate === "blocked") !== blocked)) return "review";
    return byGate;
  }
  if (blocked === true) return "blocked";
  if (blocked === false) return "ok";
  return "review";
}
export const isPmOk = (row) => pmGateState(row) === "ok";
export const isPmBlocked = (row) => pmGateState(row) === "blocked";
export const isPmReview = (row) => pmGateState(row) === "review";
export const isRmReview = (row) => rmGateState(row) === "review";
export const isRmBlocked = (row) => rmGateState(row) === "blocked";
/** RM does not stop execution: clear, receiving-backed awaiting processing, or not an execution gate at this stage. */
export const isRmClearForExecution = (row) => ["ok", "receiving"].includes(rmGateState(row));
export const isEvidenceReview = (row) => isRmReview(row) || isPmReview(row);
export const isFastConversion = (row) => NA_STAGES.includes(up(row?.primary_state));
const lane = (row) => Number(row?.queue_lane);
/** Ready to execute: the server's lane 1 AND both gates known clear (never a batch whose evidence is under review). */
export const isReadyToExecute = (row) => lane(row) === 1 && isPmOk(row) && ["ok", "receiving", "na"].includes(rmGateState(row));
/** Known PM planning constraint in the PM lane (lane 2). */
export const isPmBlockedLane = (row) => lane(row) === 2 && isPmBlocked(row);
/** Known RM planning constraint in the RM lane (lane 3). */
export const isRmBlockedLane = (row) => lane(row) === 3 && isRmBlocked(row);
export const isRmReceiving = (row) => rmGateState(row) === "receiving" || (up(row?.rm_gate_status) === "RM_RECEIVING") || (row?.rm_supply_tier !== null && row?.rm_supply_tier !== undefined && Number(row.rm_supply_tier) === 1 && rmGateState(row) !== "review");

export const EVIDENCE_REVIEW_TEXT = "Evidence review";
export const EVIDENCE_REVIEW_HINT = "The queue could not assess this gate from current records. It is neither cleared nor blocked, and it is not a confirmed shortage.";

export function rmDisplay(row) {
  switch (rmGateState(row)) {
    case "na": return { text: "N/A", cls: "rm-na" };
    case "receiving": return { text: "RM Receiving", cls: "rm-receiving" };
    case "ok": return { text: "RM OK", cls: "rm-ok" };
    case "blocked": return { text: "RM Blocked", cls: "rm-block" };
    default: return { text: EVIDENCE_REVIEW_TEXT, cls: "rm-review" };
  }
}
export function pmDisplay(row) {
  switch (pmGateState(row)) {
    case "ok": return { text: "PM OK", cls: "pm-ok" };
    case "blocked": return { text: "PM Blocked", cls: "pm-block" };
    default: return { text: EVIDENCE_REVIEW_TEXT, cls: "pm-review" };
  }
}
/** The lane badge: lanes 2 and 3 are scheduling lanes; a lane is named a constraint only when the gate behind it is KNOWN blocked. */
export function laneLabel(row) {
  const l = lane(row);
  if (l === 1) return isReadyToExecute(row) ? { text: "Ready", type: "ok" } : { text: EVIDENCE_REVIEW_TEXT, type: "warn" };
  if (l === 2) return isPmBlocked(row) ? { text: "PM Blocked", type: "warn" } : { text: EVIDENCE_REVIEW_TEXT, type: "warn" };
  if (l === 3) return isRmBlocked(row) ? { text: "RM Blocked", type: "block" } : isRmReview(row) ? { text: EVIDENCE_REVIEW_TEXT, type: "warn" } : { text: "RM Blocked", type: "block" };
  return { text: `Lane ${l || "?"}`, type: "na" };
}
/** The lane marker class of a table row (colour only). */
export function laneClass(row) {
  const l = lane(row);
  if (l === 1) return isReadyToExecute(row) ? "lane-ready" : "lane-review";
  if (l === 2) return isPmBlocked(row) ? "lane-pm-block" : "lane-review";
  if (l === 3) return isRmBlocked(row) ? "lane-rm-block" : isRmReview(row) ? "lane-review" : "lane-rm-block";
  return "";
}
/** What to do next, from the gates: known blocked first (raw material before packing), then evidence review, then clear. No issue completion is inferred. */
export function recommendedAction(row) {
  const fg = isFastConversion(row), rm = rmGateState(row), pm = pmGateState(row);
  if (!fg && rm === "blocked") return { text: "Resolve raw material blocker first. Refer to the RM Status tab.", cls: "action-warn" };
  if (pm === "blocked") return { text: "Resolve packing material blocker first. Refer to the PM Status tab.", cls: "action-warn" };
  if (!fg && rm === "review") return { text: "Raw-material evidence is under review. Confirm the material records before scheduling; this is not a confirmed shortage.", cls: "action-warn" };
  if (pm === "review") return { text: "Packing-material evidence is under review. Confirm the material records before scheduling; this is not a confirmed shortage.", cls: "action-warn" };
  if (fg) return { text: "Prioritize this batch for fast conversion into finished supply.", cls: "action-ok" };
  return { text: "Both gates are clear. Proceed with production execution for this batch.", cls: "action-ok" };
}
/** The execution-logic sentence of the detail panel. */
export function executionLogic(row) {
  const fg = isFastConversion(row), rm = fg ? "na" : rmGateState(row), pm = pmGateState(row);
  const out = [];
  if (pm === "blocked") out.push("Packing material not sufficient after higher-priority reservation.");
  if (rm === "blocked") out.push("Raw material not sufficient after higher-priority reservation.");
  if (pm === "review") out.push("Packing-material evidence is under review: the gate is neither cleared nor blocked.");
  if (rm === "review") out.push("Raw-material evidence is under review: the gate is neither cleared nor blocked.");
  return { text: out.length ? out.join(" ") : "Reservation-aware execution gates are clear.", hasBlocker: pm === "blocked" || rm === "blocked", hasReview: pm === "review" || rm === "review" };
}
/** Counts for the summary strip (the lens predicates, so the strip and the lenses always agree). Evidence review counts batches of either gate. */
export function laneCounts(queue) {
  const q = Array.isArray(queue) ? queue : [];
  return { total: q.length, ready: q.filter(isReadyToExecute).length, pmBlocked: q.filter(isPmBlockedLane).length, rmBlocked: q.filter(isRmBlockedLane).length, review: q.filter(isEvidenceReview).length, receiving: q.filter((r) => up(r?.rm_gate_status) === "RM_RECEIVING").length, fast: q.filter(isFastConversion).length };
}
/** The batches a lens shows. */
export function lensMatches(lens, row) {
  switch (lens) {
    case "ready": return isReadyToExecute(row);
    case "fast_conversion": return isFastConversion(row);
    case "pm_blocked": return isPmBlockedLane(row);
    case "rm_blocked": return isRmBlockedLane(row);
    case "evidence_review": return isEvidenceReview(row);
    case "rm_receiving": return up(row?.rm_gate_status) === "RM_RECEIVING" || (Number(row?.rm_supply_tier) === 1 && rmGateState(row) !== "review");
    default: return true;
  }
}
// Status classes of the line-level snapshot tables. BLOCKING_SHORTAGE / RM_SHORTAGE are allocation evidence labels, not a physical shortage.
export const LINE_CLASS_LABEL = Object.freeze({
  BLOCKING_SHORTAGE: "Allocation shortfall", RECEIVING_BACKED: "Receiving Backed", UNASSIGNED_ISSUE: "Issue Allocation", OPTIONAL_RM: "Optional", JIT_NON_BLOCKING: "JIT", SUFFICIENT_STOCK_REQUIRED: "Sufficient Stock",
  RM_STOCK_EVIDENCE_REVIEW: "Evidence review", PM_EVIDENCE_REVIEW: "Evidence review", NOT_IN_QUEUE_RESERVATION: "Not in queue reservation",
  LABEL_OR_OVERRIDE_BLOCKING: "Label / override", SUFFICIENT_MANDATORY: "Sufficient", OPTIONAL_PM: "Optional",
});
export const lineClassLabel = (v) => LINE_CLASS_LABEL[up(v)] || String(v || "-").replace(/_/g, " ");
/** A quantity from the snapshot: null / undefined / non-numeric is unknown ("—"), never zero. */
export function knownQty(v) {
  if (v === null || v === undefined || v === "" || typeof v === "boolean") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
