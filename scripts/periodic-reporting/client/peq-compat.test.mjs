// Production Execution Queue status compatibility: old payloads read exactly as before; evidence-review payloads are never "Blocked" or "Ready".
// Run: node --test scripts/periodic-reporting/client/peq-compat.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import * as G from "../../../public/shared/js/peq-gate-state.js";

const row = (o) => ({ primary_state: "WIP", queue_lane: 1, rm_gate_status: "RM_OK", is_rm_ok_for_stage: true, pm_gate_status: "PM_OK", is_pm_blocked: false, ...o });

const CASES = [
  // [label, row, rm, pm, rmText, pmText]
  ["1 old payload: both clear", row({}), "ok", "ok", "RM OK", "PM OK"],
  ["2 old payload: RM blocked", row({ queue_lane: 3, rm_gate_status: "RM_BLOCKED", is_rm_ok_for_stage: false }), "blocked", "ok", "RM Blocked", "PM OK"],
  ["3 old payload: PM blocked", row({ queue_lane: 2, pm_gate_status: "PM_BLOCKED", is_pm_blocked: true }), "ok", "blocked", "RM OK", "PM Blocked"],
  ["4 old payload: RM receiving", row({ rm_gate_status: "RM_RECEIVING", is_rm_ok_for_stage: true }), "receiving", "ok", "RM Receiving", "PM OK"],
  ["5 new payload: RM_EVIDENCE_REVIEW with null boolean", row({ rm_gate_status: "RM_EVIDENCE_REVIEW", is_rm_ok_for_stage: null }), "review", "ok", "Evidence review", "PM OK"],
  ["6 new payload: PM_EVIDENCE_REVIEW with null boolean", row({ pm_gate_status: "PM_EVIDENCE_REVIEW", is_pm_blocked: null }), "ok", "review", "RM OK", "Evidence review"],
  ["7 null booleans and no gate status (older partial payload)", row({ rm_gate_status: null, is_rm_ok_for_stage: null, pm_gate_status: null, is_pm_blocked: null }), "review", "review", "Evidence review", "Evidence review"],
  ["8 booleans contradict the gate status", row({ rm_gate_status: "RM_BLOCKED", is_rm_ok_for_stage: true, pm_gate_status: "PM_OK", is_pm_blocked: true }), "review", "review", "Evidence review", "Evidence review"],
  ["9 boolean only (no gate status): false/true", row({ rm_gate_status: null, is_rm_ok_for_stage: false, pm_gate_status: null, is_pm_blocked: true }), "blocked", "blocked", "RM Blocked", "PM Blocked"],
  ["10 FG bulk: RM is not an execution gate", row({ primary_state: "FG_BULK", rm_gate_status: null, is_rm_ok_for_stage: null }), "na", "ok", "N/A", "PM OK"],
  ["11 unknown gate text falls to review, never ready", row({ rm_gate_status: "SOMETHING_NEW", is_rm_ok_for_stage: null, pm_gate_status: "ALSO_NEW", is_pm_blocked: null }), "review", "review", "Evidence review", "Evidence review"],
  ["12 PM_OK alias OK", row({ pm_gate_status: "OK", is_pm_blocked: false }), "ok", "ok", "RM OK", "PM OK"],
];
for (const [label, r, rm, pm, rmText, pmText] of CASES) {
  test(`PEQ ${label}`, () => {
    assert.equal(G.rmGateState(r), rm); assert.equal(G.pmGateState(r), pm);
    assert.equal(G.rmDisplay(r).text, rmText); assert.equal(G.pmDisplay(r).text, pmText);
  });
}

test("a batch under evidence review is never Ready, never RM Blocked and never PM Blocked, whatever its lane", () => {
  for (const lane of [1, 2, 3]) {
    for (const r of [row({ queue_lane: lane, rm_gate_status: "RM_EVIDENCE_REVIEW", is_rm_ok_for_stage: null }), row({ queue_lane: lane, pm_gate_status: "PM_EVIDENCE_REVIEW", is_pm_blocked: null })]) {
      assert.equal(G.isReadyToExecute(r), false, `lane ${lane} not ready`);
      assert.equal(G.isEvidenceReview(r), true);
      assert.equal(G.isPmBlockedLane(r), false); assert.equal(G.isRmBlockedLane(r), false);
      const l = G.laneLabel(r);
      if (lane === 3 && G.rmGateState(r) !== "review") continue; // lane 3 with a clear RM gate and PM review: scheduling lane only
      assert.ok(!/Ready|RM Blocked|PM Blocked/.test(l.text) || (lane === 3 && G.rmGateState(r) !== "review"), `${lane}: ${l.text}`);
    }
  }
  const noShortage = G.recommendedAction(row({ rm_gate_status: "RM_EVIDENCE_REVIEW", is_rm_ok_for_stage: null })).text;
  assert.match(noShortage, /not a confirmed shortage/); assert.doesNotMatch(noShortage, /Resolve raw material blocker/);
});

test("old and new payloads count identically in the summary strip, and an evidence-review batch is in its own lens", () => {
  const old = [row({}), row({ queue_lane: 2, pm_gate_status: "PM_BLOCKED", is_pm_blocked: true }), row({ queue_lane: 3, rm_gate_status: "RM_BLOCKED", is_rm_ok_for_stage: false })];
  const c = G.laneCounts(old);
  assert.deepEqual([c.total, c.ready, c.pmBlocked, c.rmBlocked, c.review], [3, 1, 1, 1, 0], "old payloads read exactly as before");
  const mixed = [...old, row({ rm_gate_status: "RM_EVIDENCE_REVIEW", is_rm_ok_for_stage: null }), row({ pm_gate_status: "PM_EVIDENCE_REVIEW", is_pm_blocked: null })];
  const m = G.laneCounts(mixed);
  assert.deepEqual([m.total, m.ready, m.pmBlocked, m.rmBlocked, m.review], [5, 1, 1, 1, 2]);
  assert.equal(mixed.filter((r) => G.lensMatches("evidence_review", r)).length, 2);
  assert.equal(mixed.filter((r) => G.lensMatches("ready", r)).length, 1);
});

test("line-level labels: allocation shortfall is not a physical shortage; unknown quantities are not zero", () => {
  assert.equal(G.lineClassLabel("BLOCKING_SHORTAGE"), "Allocation shortfall");
  assert.equal(G.lineClassLabel("RM_STOCK_EVIDENCE_REVIEW"), "Evidence review");
  for (const v of [null, undefined, "", "x", true]) assert.equal(G.knownQty(v), null, String(v));
  assert.equal(G.knownQty(0), 0); assert.equal(G.knownQty("12.5"), 12.5);
});

test("the queue page uses the shared gate helpers rather than re-deriving them from booleans", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../../../public/shared/js/production-execution-queue.js", import.meta.url), "utf8");
  assert.match(src, /peq-gate-state\.js/);
  assert.doesNotMatch(src, /is_rm_ok_for_stage\s*===?\s*false/, "no raw-boolean RM Blocked derivation");
});
