// Offline checks of the per-product portal lifecycle wording and arguments. No browser, no network.
import test from "node:test";
import assert from "node:assert/strict";
import { PORTAL_ACTIONS, portalActionArgs, portalActionReady, portalBanner, portalBannerHtml, portalDialogHtml, portalStage } from "../public/shared/js/eaushadhi-portal-status.js";

test("stage follows the server status, falling back to the worklist row", () => {
  assert.equal(portalStage("NOT_STARTED", null), "open");
  assert.equal(portalStage(undefined, null), "open");
  assert.equal(portalStage("IN_PROGRESS", null), "started");
  assert.equal(portalStage("PORTAL_VERIFIED", { entry_status: "PORTAL_VERIFIED", update_required_at: null }), "verified");
  assert.equal(portalStage("PORTAL_VERIFIED", { entry_status: "PORTAL_VERIFIED", update_required_at: "2026-12-27T10:00:00Z" }), "update");
  assert.equal(portalStage("PORTAL_VERIFIED", { entry_status: "SUBMITTED" }), "submitted");
});

test("reopen and finish are offered on the Overview tab only", () => {
  const actions = (stage, extra) => portalBanner(stage, extra)?.actions ?? null;
  const on = (stage, extra = {}) => actions(stage, { tab: "overview", ...extra });
  assert.deepEqual(on("verified"), ["reopen", "submitted"]);
  assert.deepEqual(on("update"), ["reopen", "checked"]);
  assert.deepEqual(on("update", { reopened: true }), ["checked"]);
  assert.deepEqual(on("open", { approved: true }), ["reopen"]);
  assert.deepEqual(on("open", { reopened: true }), ["checked"]);
  assert.equal(on("open"), null);
  assert.deepEqual(on("submitted"), ["referback"]);
  assert.deepEqual(on("entered"), []);
  for (const tab of ["details", "composition", "qc", "evidence"]) {
    assert.deepEqual(actions("verified", { tab }), []);
    assert.deepEqual(actions("update", { tab, reopened: true }), []);
  }
  assert.doesNotMatch(portalBannerHtml(portalBanner("verified", { tab: "overview" }), { canWrite: false }), /data-portal-action/);
  assert.match(portalDialogHtml("checked", {}, "2026-12-27", { onPortal: false }), /Permission to enter/);
});

test("confirmation words and reasons are required, and only the right arguments are sent", () => {
  assert.equal(portalActionReady("reopen", { word: "REOPEN", reason: "short" }), false);
  assert.equal(portalActionReady("reopen", { word: "reopen", reason: "long enough reason" }), false);
  assert.equal(portalActionReady("reopen", { word: "REOPEN", reason: "long enough reason" }), true);
  assert.equal(portalActionReady("submitted", { word: "SUBMITTED", date: "" }), false);
  assert.deepEqual(portalActionArgs("checked", { productId: "262", rowVersion: 11, draft: { reason: " corrected the QC row ", word: "" } }),
    { p_product_id: 262, p_expected_row_version: 11, p_note: "corrected the QC row" });
  assert.deepEqual(portalActionArgs("submitted", { productId: 262, rowVersion: 12, draft: { word: "SUBMITTED", date: "2026-12-27" } }),
    { p_product_id: 262, p_expected_row_version: 12, p_submitted_on: "2026-12-27", p_confirm: "SUBMITTED" });
  for (const key of Object.keys(PORTAL_ACTIONS)) assert.match(portalDialogHtml(key, {}, "2026-12-27"), /Approver role/);
});

test("a reopened product says Unchanged only where the approval comes back by itself", async () => {
  const { readFile } = await import("node:fs/promises");
  const src = await readFile(new URL("../public/shared/js/eaushadhi-programme-workspace.js", import.meta.url), "utf8");
  const cut = (from, to) => src.slice(src.indexOf(from), src.indexOf(to));
  const rows = new Function("itemRow", "requirementRow", `${cut("const CHANGED_ROWS", "const CHANGED_LANES")}\n${cut("function cardRows", "function compositionRows").split("/**")[0]}\nreturn cardRows;`)((r) => r.state, () => "");
  const card = (title) => ({ title, state: "waiting", label: "To approve" });
  const one = (title, changes) => rows([card(title)], [], changes)[0];
  assert.equal(one("Approval", { qc_was_approved: true }), "Unchanged");
  assert.equal(one("Approval", { qc_was_approved: false }), "To approve");
  assert.equal(one("Approval", { qc_was_approved: true, files: true }), "To approve");
  assert.equal(one("Approval", { qc_was_approved: true, qc: true }), "Changed \u00b7 To approve");
  assert.equal(one("Regulatory purpose", {}), "Unchanged");
  assert.equal(one("Regulatory purpose", { description: true }), "To approve");
  assert.equal(one("Pharmacological action", { description: true }), "Unchanged");
});

test("Reopen is greyed out, with the reason, for a person who cannot reopen", () => {
  const banner = portalBanner("verified", { tab: "overview" });
  const blocked = portalBannerHtml(banner, { canWrite: true, reopenBlock: "REOPEN_SAME_PERSON" });
  assert.match(blocked, /data-portal-action="reopen" disabled/);
  assert.doesNotMatch(blocked, /data-portal-action="submitted" disabled/);
  assert.match(blocked, /another approver must reopen it/);
  assert.doesNotMatch(blocked, /press Reopen product/);
  assert.doesNotMatch(portalBannerHtml(banner, { canWrite: true }), /disabled/);
});
