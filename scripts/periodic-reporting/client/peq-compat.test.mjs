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

const CLEAR = { rm_gate_status: "RM_OK", is_rm_ok_for_stage: true, pm_gate_status: "PM_OK", is_pm_blocked: false };
const RM_REV = { rm_gate_status: "RM_EVIDENCE_REVIEW", is_rm_ok_for_stage: null }, PM_REV = { pm_gate_status: "PM_EVIDENCE_REVIEW", is_pm_blocked: null };
const RM_BLK = { rm_gate_status: "RM_BLOCKED", is_rm_ok_for_stage: false }, PM_BLK = { pm_gate_status: "PM_BLOCKED", is_pm_blocked: true };
const shown = (r) => `${G.laneLabel(r).text}|${G.laneClass(r)}|${G.recommendedAction(r).text}|${G.executionLogic(r).text}`;

test("a batch under evidence review is never Ready, RM Blocked or PM Blocked, whatever its lane or which gate is under review", () => {
  for (const lane of [1, 2, 3]) {
    for (const gates of [RM_REV, PM_REV, { ...RM_REV, ...PM_REV }]) {
      const r = row({ queue_lane: lane, ...gates });
      assert.equal(G.isReadyToExecute(r), false, `lane ${lane} not ready`);
      assert.equal(G.isEvidenceReview(r), true);
      assert.equal(G.isPmBlockedLane(r), false); assert.equal(G.isRmBlockedLane(r), false);
      assert.equal(G.laneLabel(r).text, "Evidence review", `lane ${lane} ${JSON.stringify(gates)}`);
      assert.equal(G.laneClass(r), "lane-review");
      assert.doesNotMatch(shown(r), /Ready|RM Blocked|PM Blocked|Resolve raw material blocker|Resolve packing material blocker|gates are clear/);
    }
  }
  // the reviewed case: lane 3 with the RM gate KNOWN CLEAR and only PM under review must not invent an RM block
  const r = row({ queue_lane: 3, ...PM_REV });
  assert.equal(G.rmGateState(r), "ok"); assert.equal(G.laneLabel(r).text, "Evidence review"); assert.equal(G.laneClass(r), "lane-review");
  assert.match(G.recommendedAction(r).text, /Packing-material evidence is under review.*not a confirmed shortage/);
  assert.match(G.recommendedAction(row({ ...RM_REV })).text, /not a confirmed shortage/);
});

test("contradictory lane and gate fixtures, all lanes: the displayed state follows the validated gates, never the lane alone", () => {
  // lane 2 or 3 although both gates are clear: neither blocked nor ready, and never "all clear"
  for (const lane of [2, 3]) {
    const r = row({ queue_lane: lane, ...CLEAR });
    assert.equal(G.laneAgrees(r), false); assert.equal(G.laneLabel(r).text, "Evidence review"); assert.equal(G.isEvidenceReview(r), true);
    assert.doesNotMatch(G.recommendedAction(r).text, /Both gates are clear/); assert.doesNotMatch(G.executionLogic(r).text, /gates are clear/);
    assert.equal(G.executionLogic(r).hasReview, true); assert.equal(G.isPmBlockedLane(r), false); assert.equal(G.isRmBlockedLane(r), false);
  }
  // lane 1 although a gate is known blocked: the known block is shown, not Ready
  assert.equal(G.laneLabel(row({ queue_lane: 1, ...RM_BLK })).text, "RM Blocked");
  assert.equal(G.laneLabel(row({ queue_lane: 1, ...PM_BLK })).text, "PM Blocked");
  assert.equal(G.isReadyToExecute(row({ queue_lane: 1, ...PM_BLK })), false);
  // lane 2 with an RM block only, lane 3 with a PM block only: the known gate is named
  assert.equal(G.laneLabel(row({ queue_lane: 2, ...RM_BLK })).text, "RM Blocked");
  assert.equal(G.laneLabel(row({ queue_lane: 3, ...PM_BLK })).text, "PM Blocked");
  // both blocked: the lane picks which known block heads the badge, as before
  assert.equal(G.laneLabel(row({ queue_lane: 2, ...RM_BLK, ...PM_BLK })).text, "PM Blocked");
  assert.equal(G.laneLabel(row({ queue_lane: 3, ...RM_BLK, ...PM_BLK })).text, "RM Blocked");
  // a gate that contradicts its own boolean is unknown, so even lane 3 with RM_BLOCKED and a true boolean is not "RM Blocked"
  const bad = row({ queue_lane: 3, rm_gate_status: "RM_BLOCKED", is_rm_ok_for_stage: true });
  assert.equal(G.laneLabel(bad).text, "Evidence review"); assert.doesNotMatch(G.recommendedAction(bad).text, /Both gates are clear|Resolve raw material blocker/);
  // an unknown lane is shown as a lane, with no state claimed
  assert.equal(G.laneLabel(row({ queue_lane: 7, ...CLEAR })).text, "Lane 7"); assert.equal(G.laneLabel(row({ queue_lane: null, ...CLEAR })).text, "Lane ?");
  // FG bulk and bottled: RM is not a gate; lane 3 with a clear PM gate is still a contradiction, not an RM block
  assert.equal(G.laneLabel(row({ primary_state: "BOTTLED", queue_lane: 3, rm_gate_status: null, is_rm_ok_for_stage: null })).text, "Evidence review");
  // old consistent payloads read exactly as before
  assert.deepEqual([G.laneLabel(row({})).text, G.laneLabel(row({ queue_lane: 2, ...PM_BLK })).text, G.laneLabel(row({ queue_lane: 3, ...RM_BLK })).text], ["Ready", "PM Blocked", "RM Blocked"]);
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

// ---- Additive server evidence contract (GATE_EVIDENCE_V1): legacy columns stay as installed clients read them; updated clients overlay the evidence columns. ----
const ev = (o) => row({ evidence_contract: "GATE_EVIDENCE_V1", rm_evidence_state: "CLEAR", pm_evidence_state: "CLEAR", evidence_lane: 1, ...o });
test("PEQ evidence contract: a row without the contract is returned unchanged (older server, or pre-cutover)", () => {
  const r = row({}); assert.equal(G.applyEvidenceContract(r), r);
  const legacy = row({ rm_gate_status: "RM_OK", is_rm_ok_for_stage: true, evidence_contract: null }); assert.equal(G.applyEvidenceContract(legacy), legacy);
});
test("PEQ evidence contract: legacy columns say ready/blocked while the evidence says REVIEW => updated client shows Evidence review, never ready or blocked", () => {
  const r = G.applyEvidenceContract(ev({ rm_evidence_state: "REVIEW", pm_evidence_state: "REVIEW", evidence_lane: 3 }));
  assert.equal(G.rmGateState(r), "review"); assert.equal(G.pmGateState(r), "review");
  assert.equal(G.rmDisplay(r).text, "Evidence review"); assert.equal(G.pmDisplay(r).text, "Evidence review");
  assert.equal(G.isReadyToExecute(r), false); assert.equal(G.isRmBlocked(r), false); assert.equal(G.isPmBlocked(r), false);
  assert.equal(G.laneAgrees(r), false, "lane 3 without a known RM block is a conflict, not a block");
});
test("PEQ evidence contract: every evidence state maps to one display state and a consistent lane", () => {
  const map = [["CLEAR", "CLEAR", 1, "ok", "ok"], ["BLOCKED", "CLEAR", 3, "blocked", "ok"], ["CLEAR", "BLOCKED", 2, "ok", "blocked"], ["RECEIVING", "CLEAR", 1, "receiving", "ok"], ["NA", "CLEAR", 1, "na", "ok"]];
  for (const [rm, pm, lane, wantRm, wantPm] of map) {
    const r = G.applyEvidenceContract(ev({ primary_state: rm === "NA" ? "FG_BULK" : "WIP", rm_evidence_state: rm, pm_evidence_state: pm, evidence_lane: lane, rm_gate_status: "RM_OK", is_rm_ok_for_stage: true, queue_lane: 1 }));
    assert.equal(G.rmGateState(r), wantRm, rm); assert.equal(G.pmGateState(r), wantPm, pm); assert.equal(Number(r.queue_lane), lane); assert.equal(G.laneAgrees(r), true, `${rm}/${pm}`);
  }
});
test("PEQ evidence contract: a malformed evidence row fails closed to Evidence review", () => {
  for (const bad of [{ rm_evidence_state: "WHATEVER" }, { pm_evidence_state: null }, { evidence_lane: 9 }, { evidence_lane: null }]) {
    const r = G.applyEvidenceContract(ev(bad)); assert.equal(G.rmGateState(r), "review"); assert.equal(G.pmGateState(r), "review"); assert.equal(G.isReadyToExecute(r), false);
  }
});
test("PEQ loader asks for the evidence columns first and falls back to the legacy columns when they do not exist yet", async () => {
  const fs = await import("node:fs"); const src = fs.readFileSync(new URL("../../../public/shared/js/production-execution-queue.js", import.meta.url), "utf8");
  assert.match(src, /EVIDENCE_COLS = ",evidence_contract,rm_evidence_state,pm_evidence_state,evidence_lane"/);
  assert.match(src, /let \{ data, error \} = await run\(cols \+ EVIDENCE_COLS\);\s*if \(error\) \(\{ data, error \} = await run\(cols\)\);/);
  assert.match(src, /enrichRowWithClassification\(applyEvidenceContract\(r\)\)/);
});
