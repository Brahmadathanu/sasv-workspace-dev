// Supply Overrides — what the page tells the user after Apply and Undo, and the one-request contract.
// Offline: no network, no Supabase, no data writes. Run: node --test scripts/supply-overrides-apply.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// The page's scripts are browser modules in a CommonJS package, so Node is given the text as a module.
const read = (file) => readFileSync(new URL(`../js/${file}`, import.meta.url), "utf8");
const {
  applySuccessMessage,
  describeFailure,
  firstPlannedMonth,
  readApplyResult,
  resolveUnknownOutcome,
  undoSuccessMessage,
} = await import(`data:text/javascript,${encodeURIComponent(read("supply-overrides-apply.js"))}`);
const source = read("supply-overrides.js");
const row = (i, u, d) => [{ inserted_count: i, updated_count: u, deactivated_count: d }];

test("the counts come from the row the server returns", () => {
  assert.deepEqual(readApplyResult(row(3, 4, 5)), { added: 3, updated: 4, removed: 5 });
  assert.deepEqual(readApplyResult(row(1, 0, 0)[0]), { added: 1, updated: 0, removed: 0 });
  assert.deepEqual(readApplyResult(null), { added: 0, updated: 0, removed: 0 });
});

test("success messages report what changed", () => {
  assert.equal(applySuccessMessage(row(3, 0, 1)), "Plan applied. Overrides: 3 added, 1 removed.");
  assert.match(applySuccessMessage(row(0, 0, 0)), /already matched the system/);
  assert.match(undoSuccessMessage(1), /^Undo complete\. 1 override removed; the plan is back to draft/);
  assert.match(undoSuccessMessage([7]), /7 overrides removed/);
  assert.match(undoSuccessMessage(0), /no overrides to remove/);
});

test("past months are mentioned only when the plan has them", () => {
  const today = new Date(2026, 11, 30);
  assert.equal(firstPlannedMonth(today), "2027-01-01");
  assert.equal(firstPlannedMonth(new Date(2026, 11, 25)), "2026-12-01");
  assert.match(applySuccessMessage(row(1, 0, 0), { firstPlanMonth: "2026-12-01", today }), /Past months .* left unchanged/);
  assert.doesNotMatch(applySuccessMessage(row(1, 0, 0), { firstPlanMonth: "2027-01-01", today }), /Past months/);
});

test("a refusal by the server says what happened, that nothing changed and what to do", () => {
  const cases = [
    [{ code: "57014", message: "canceling statement due to statement timeout" }, 500, /took too long.*Nothing was changed.*Try again/],
    [{ code: "55P03", message: "lock" }, 500, /Someone else.*Nothing was changed/],
    [{ code: "42501", message: "permission denied for table x" }, 403, /need Edit permission.*Nothing was changed/],
    [{ code: "PGRST301", message: "JWT expired" }, 401, /sign-in has expired/],
    [{ code: "22023", message: "This plan has no lines to apply." }, 400, /^This plan has no lines to apply\. Nothing was changed\.$/],
    [{ code: "P0002", message: "This plan no longer exists. Refresh the plan list." }, 400, /no longer exists/],
    [{ code: "23505", message: "duplicate key value violates unique constraint" }, 409, /quote error 23505/],
  ];
  for (const [error, status, expected] of cases) {
    const got = describeFailure(error, status);
    assert.equal(got.outcome, "unchanged", error.code);
    assert.match(got.message, expected);
  }
  const hinted = describeFailure({ code: "22023", message: "Bad.", hint: "Fix it. Nothing was applied." }, 400);
  assert.equal(hinted.message, "Bad. Fix it. Nothing was applied.");
});

test("technical text is never shown to the user", () => {
  for (const code of ["23505", "42501", "42P01", "57014"])
    assert.doesNotMatch(describeFailure({ code, message: "SECRET internals" }, 500).message, /SECRET/);
});

test("a lost answer is unknown, never reported as a plain failure", () => {
  for (const [error, status] of [
    [{ code: "", message: "TypeError: Failed to fetch" }, 0],
    [{ message: "<html>504 Gateway Time-out</html>" }, 504],
    [{ code: "20", message: "AbortError" }, 0],
    [{ code: "08006", message: "connection failure" }, 500],
    [{ code: "57P01", message: "terminating connection" }, 500],
    [new TypeError("Failed to fetch"), undefined],
  ])
    assert.equal(describeFailure(error, status).outcome, "unknown", error.message);
});

test("a lost answer is settled by the plan status read afterwards", () => {
  const draft = { status: "draft", updatedAt: "1" };
  const applied = { status: "applied", updatedAt: "1" };
  assert.equal(resolveUnknownOutcome("apply", draft, { status: "applied", updatedAt: "2" }).ok, true);
  assert.equal(resolveUnknownOutcome("apply", draft, draft).ok, false);
  assert.equal(resolveUnknownOutcome("apply", applied, applied).ok, false, "an older apply is not proof");
  assert.equal(resolveUnknownOutcome("apply", applied, { status: "applied", updatedAt: "2" }).ok, true);
  assert.equal(resolveUnknownOutcome("undo", applied, { status: "draft", updatedAt: "2" }).ok, true);
  assert.match(resolveUnknownOutcome("undo", applied, null).message, /could not be checked/);
});

test("the page sends one request per action and leaves the rest to the server", () => {
  assert.equal(source.match(/rpc\(\s*"apply_manual_plan_set"/g).length, 1);
  assert.equal(source.match(/rpc\(\s*"rollback_manual_plan_apply"/g).length, 1);
  assert.doesNotMatch(source, /apply_production_overrides/);
  assert.doesNotMatch(source, /update\(\{\s*status:/);
  assert.doesNotMatch(source, /Apply failed; see console/);
});
