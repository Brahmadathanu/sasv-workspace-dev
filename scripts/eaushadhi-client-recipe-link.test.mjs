#!/usr/bin/env node
// The wording and choices of the recipe link screens. Pure functions only.
import assert from "node:assert/strict";
import { changesAction, changesHtml, needsAttention, recipeStripHtml, reopenReason, wordingRows, wordingRowHtml } from "../public/shared/js/eaushadhi-recipe-link.js";

const base = { product_id: 7, state: "CHANGED", owns: true, classical: false, recipe_status: "APPROVED", approved_at: "2026-12-31", stage: "ON_PORTAL", can_take: false, can_keep: true, hold: "PRODUCT_APPROVED", differences: [{ kind: "ADDED", ingredient: "<b>x</b>", part: null, now: null, recipe: "5 mg" }] };

assert.equal(recipeStripHtml(null), "");
assert.equal(recipeStripHtml({ state: "NO_RECIPE", owns: false }), "");
assert.match(recipeStripHtml({ ...base, state: "IN_STEP" }), /Lines match the approved recipe/);
assert.doesNotMatch(recipeStripHtml({ ...base, state: "IN_STEP" }), /data-recipe-changes/);
assert.match(recipeStripHtml(base), /data-recipe-changes/);
assert.doesNotMatch(recipeStripHtml({ ...base, classical: true, owns: false }), /Open recipe/);
assert.equal(needsAttention({ state: "REVISING" }), true);
assert.equal(needsAttention({ state: "IN_STEP" }), false);

assert.equal(changesAction(base).key, "reopen");
assert.equal(changesAction({ ...base, stage: "OPEN", can_take: true }).key, "take");
assert.equal(changesAction({ ...base, stage: "SUBMITTED" }).key, "close");
assert.equal(reopenReason(base), "Product recipe changed and was approved on 31-12-2026.");
assert.ok(reopenReason(base).length >= 10);

const html = changesHtml(base);
assert.match(html, /On the portal/);
assert.match(html, /&lt;b&gt;x&lt;\/b&gt;/);
assert.match(html, /data-recipe-keep/);
assert.doesNotMatch(changesHtml({ ...base, stage: "OPEN", can_keep: false }), /On the portal|data-recipe-keep/);

const after = { ...base, state: "IN_STEP", stage: "REOPENED", can_keep: false, differences: [], portal_rows: [{ kind: "REMOVED", ingredient: "x", now: "10 mL", recipe: null }] };
assert.equal(needsAttention(after), true);
assert.match(recipeStripHtml(after), /1 row to correct on the portal/);
assert.match(changesHtml(after), /Finish changes/);
assert.equal(changesAction(after).key, "close");

assert.match(recipeStripHtml({ ...base, state: "TO_APPROVE", recipe_status: null, differences: [] }), /No recipe yet/);

const data = { parts: [{ id: 1, name: "Pericarp", products: 2, status: "NONE" }, { id: 2, name: "Aril", products: 1, status: "DRAFT", mapping_id: 9, portal_label: "ARIL", saved_by_me: true }] };
assert.equal(wordingRows(data, "parts", "peri").length, 1);
assert.match(wordingRowHtml("parts", data.parts[0], { canEdit: true, options: [{}] }), /data-word-save="1"/);
assert.match(wordingRowHtml("parts", data.parts[1], { canEdit: true, options: [] }), /data-word-verify="9" disabled/);
assert.doesNotMatch(wordingRowHtml("parts", data.parts[0], { canEdit: false, options: [] }), /<input|<button/);

console.log("eaushadhi-client-recipe-link: all checks passed");
