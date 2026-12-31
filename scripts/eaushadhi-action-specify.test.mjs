// Offline checks of the wording typed into the portal's actions box in place of "Other". No browser, no network.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { actionsToEnter, otherWordings, withActionSpecify } = require("../electron/eaushadhi-worker/action-specify.js");

const records = [
  { disease: "Kāsa", action_id: 1, portal_heading: "Other", portal_specify: "Sample wording B" },
  { disease: "Jwara", action_id: 2, portal_heading: "Other", portal_specify: "Sample wording A" },
  { disease: "Śūla", action_id: 3, portal_heading: "Pain", portal_specify: null },
];

test("distinct wordings of the diseases that lead to Other", () => {
  assert.deepEqual(otherWordings("Kasa, Jwara; Śūla, unknown", records), ["Sample wording A", "Sample wording B"]);
});

test("nothing is read or added without Other", async () => {
  const content = { actions: [{ portal_option_value: "Pain" }] };
  assert.equal(await withActionSpecify(content, () => assert.fail("no read expected")), content);
});

test("Other adds the wording", async () => {
  const content = { actions: [{ portal_option_value: "Other" }], details: { diseases_conditions: "Jwara" } };
  assert.deepEqual((await withActionSpecify(content, async () => records)).action_specify, ["Sample wording A"]);
});

test("the wording is entered in place of Other", () => {
  const content = { actions: [{ portal_option_value: "Pain" }, { portal_option_value: "Other" }], action_specify: ["Sample wording A"] };
  assert.deepEqual(actionsToEnter(["Pain", "Other"], content), { expected: ["Pain", "Sample wording A"], typed: ["Sample wording A"], unusable: false });
  assert.equal(actionsToEnter(["Other"], { ...content, action_specify: ["a, b"] }).unusable, true);
  assert.equal(actionsToEnter(["Other"], { ...content, action_specify: [] }).unusable, true);
});
