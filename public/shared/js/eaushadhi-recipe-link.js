// How a product's recipe stands against what e-Aushadhi holds, and the "Portal wording" section of the left rail.
import { esc, pill } from "./eaushadhi-programme-dom.js";

const $ = (id) => document.getElementById(id);
const RECIPE_STATUS = { TO_CHECK: "To check", IN_REVIEW: "Sent for review", APPROVED: "Approved" };
const ATTENTION = new Set(["TO_APPROVE", "REVISING", "CHANGED", "KEPT"]);
const ON_PORTAL = new Set(["PORTAL_STARTED", "ON_PORTAL", "REOPENED", "SUBMITTED"]);
export const RECIPE_CHIP = { CHANGED: ["Recipe changed", "warn"], KEPT: ["Differs, kept", "neutral"], REVISING: ["Recipe being revised", "warn"] };

export const needsAttention = (info) => Boolean(info) && (ATTENTION.has(info.state) || info.portal_rows?.length > 0);

const count = (n, word) => `${n} ${n === 1 ? word : `${word}s`}`;

function headline(info) {
  if (info.state === "IN_STEP" && info.portal_rows?.length) return `${count(info.portal_rows.length, "row")} to correct on the portal`;
  if (info.state === "TO_APPROVE") return info.recipe_status ? "Recipe not yet approved" : "No recipe yet";
  if (info.state === "REVISING") return "Recipe is being revised";
  if (info.state === "KEPT") return "Differs from the recipe, kept as it is";
  if (info.state === "CHANGED") return info.classical ? "The book differs from the products master" : `The recipe differs in ${count(info.differences.length, "line")}`;
  return "Lines match the approved recipe";
}

function about(info) {
  if (info.state === "TO_APPROVE" && !info.recipe_status && !info.classical) return "Enter the recipe in Product Recipes and approve it; the lines come from there. No lines are shown until then.";
  if (info.state === "TO_APPROVE") return "The lines come from the recipe once it is approved in Product Recipes. No lines are shown until then.";
  if (info.state === "REVISING") return "The recipe was reopened. Approval and portal entry wait until it is approved again.";
  if (info.classical) return "The book on the product in the products master is not the one approved here.";
  return "Ingredients, parts, quantities and books are changed in Product Recipes. The choices for the government portal are made here.";
}

/** One slim line: where the composition stands, and the way to the recipe or to the differences. */
export function recipeStripHtml(info) {
  if (!info || (!info.owns && !needsAttention(info))) return "";
  const differs = info.state === "CHANGED" || info.state === "KEPT" || info.portal_rows?.length > 0;
  const text = about(info);
  return `<div class="ea-recipe-strip${needsAttention(info) ? " is-differs" : ""}"><span>${esc(headline(info))}</span>${info.recipe_status && !info.classical ? `<span class="ea-recipe-status">Recipe: ${esc(RECIPE_STATUS[info.recipe_status] || "")}</span>` : ""}<span class="ea-recipe-info" tabindex="0" role="note" title="${esc(text)}" aria-label="${esc(text)}">i</span><span class="ea-recipe-actions">${differs ? '<button type="button" class="icon-btn with-label ea-line-btn" data-recipe-changes>See changes</button>' : ""}${info.classical ? "" : `<a class="icon-btn with-label ea-line-btn" href="product-recipes.html#recipe/${Number(info.product_id)}">Open recipe</a>`}</span></div>`;
}

/** What has to happen on the portal for one difference. */
const portalStep = (kind) => (kind === "ADDED" ? "Add" : kind === "REMOVED" ? "Remove" : "Correct");

/** The main button of the differences window: take the recipe's values, reopen the product, or only close. */
export function changesAction(info) {
  if (!info.differences?.length && info.portal_rows?.length) return { key: "close", label: "Close" };
  if (info.can_take) return { key: "take", label: "Take from recipe" };
  if (info.stage === "APPROVED" || info.stage === "ON_PORTAL") return { key: "reopen", label: "Reopen product" };
  return { key: "close", label: "Close" };
}

export function reopenReason(info) {
  if (info.classical) return "The book on the product changed in the products master.";
  const day = String(info.approved_at || "").slice(0, 10).split("-").reverse().join("-");
  return `Product recipe changed${day ? ` and was approved on ${day}` : ""}.`;
}

export function changesHtml(info) {
  if (!info.differences.length && info.portal_rows?.length) {
    const list = info.portal_rows.map((d) => `<tr><td data-label="Ingredient">${esc(d.ingredient || "")}</td><td data-label="On the portal">${esc(d.now || "-")}</td><td data-label="Approved now">${esc(d.recipe || "-")}</td><td data-label="To do">${pill(portalStep(d.kind), "warn")}</td></tr>`).join("");
    return `<table class="eap-table eap-table--stack ea-recipe-diff" aria-label="Rows to correct on the portal"><thead><tr><th scope="col">Ingredient</th><th scope="col">On the portal</th><th scope="col">Approved now</th><th scope="col">To do</th></tr></thead><tbody>${list}</tbody></table><p class="muted-note">Correct these rows by hand on the portal, then press Finish changes.</p>`;
  }
  const onPortal = ON_PORTAL.has(info.stage);
  const rows = info.differences.map((d) => `<tr><td data-label="Ingredient">${esc(d.ingredient || "")}${d.part ? `, ${esc(d.part)}` : ""}</td><td data-label="In e-Aushadhi">${esc(d.now || "-")}</td><td data-label="${info.classical ? "Products master" : "In the recipe"}">${esc(d.recipe || "-")}</td>${onPortal ? `<td data-label="On the portal">${pill(portalStep(d.kind), "warn")}</td>` : ""}</tr>`).join("");
  const note = info.stage === "SUBMITTED" ? "Submitted on the portal. It stays locked until the authority refers it back."
    : info.stage === "PORTAL_STARTED" ? "Finish and verify the portal entry first, then reopen the product."
      : info.hold === "LINES_APPROVED" ? "Reopen the changed approved lines first, then take the recipe's values."
        : info.stage === "REOPENED" && onPortal ? "After approving here, correct these rows by hand on the portal, then press Finish changes." : "";
  const keep = info.can_keep ? `<div class="form-field ea-recipe-keep"><label for="eaRecipeKeepReason">Or keep the portal entry as it is. Reason</label><textarea id="eaRecipeKeepReason" class="sasv-control" rows="2"></textarea><button type="button" class="icon-btn with-label" data-recipe-keep>Keep as it is</button></div>` : "";
  return `<table class="eap-table eap-table--stack ea-recipe-diff" aria-label="Differences"><thead><tr><th scope="col">Ingredient</th><th scope="col">In e-Aushadhi</th><th scope="col">${info.classical ? "Products master" : "In the recipe"}</th>${onPortal ? '<th scope="col">On the portal</th>' : ""}</tr></thead><tbody>${rows}</tbody></table>${note ? `<p class="muted-note">${esc(note)}</p>` : ""}${info.state === "KEPT" ? `<p class="muted-note">Kept: ${esc(info.kept_reason || "")}</p>` : ""}${keep}`;
}

// ---- Portal wording ------------------------------------------------------------------------------------------------
const VIEWS = { parts: { head: ["No.", "Our part", "Portal word", "Products", "Action"], search: "Search part" }, books: { head: ["No.", "Our book", "Portal word", "Products", "Action"], search: "Search book" } };

export function wordingRows(data, view, search) {
  const has = (text) => !search || String(text || "").toLowerCase().includes(search.toLowerCase());
  return (data?.[view] || []).filter((r) => has(r.name) || has(r.portal_label));
}

const svg = (body) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
const ICONS = { save: svg('<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v5h7V3M8 21v-6h8v6"/>'), verify: svg('<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>') };
const iconButton = (icon, label, attrs) => `<button type="button" class="eap-icon-btn" title="${esc(label)}" aria-label="${esc(label)}" ${attrs}>${ICONS[icon]}</button>`;

export function wordingRowHtml(view, row, { canEdit, options, index = 0 }) {
  let word = "";
  let action = "";
  let tone = "ok";
  if (view === "books") {
    word = row.portal_label ? esc(row.portal_label) : `${pill("Not matched", "warn")} <span class="muted-note">Match it in Reference Books</span>`;
    if (!row.portal_label) tone = "warn";
  } else if (row.status === "VERIFIED") {
    word = esc(row.portal_label);
  } else if (row.status === "DRAFT") {
    tone = "neutral";
    word = `${esc(row.portal_label)} ${pill("To verify", "neutral")}`;
    const why = row.saved_by_me ? "You saved this match. Another approver verifies it." : "";
    if (canEdit) action = iconButton("verify", why || "Verify", `data-word-verify="${row.mapping_id}"${why ? " disabled" : ""}`);
  } else {
    tone = "warn";
    word = canEdit ? `<input class="sasv-control ea-word-input" list="eaPartOptions" data-word-input="${row.id}" placeholder="Type to choose" aria-label="Portal word for ${esc(row.name)}" autocomplete="off" />` : pill("Not matched", "warn");
    if (canEdit && options.length) action = iconButton("save", "Save", `data-word-save="${row.id}"`);
  }
  return `<tr class="eap-row" data-tone="${tone}"><td class="eap-col-id" data-label="No."><span class="eap-id">${index + 1}</span></td><th scope="row" data-label="${view === "parts" ? "Part" : "Book"}">${esc(row.name)}</th><td data-label="Portal word">${word}</td><td data-label="Products">${esc(row.products)}</td><td data-label="Action"${action ? "" : " data-empty"}>${action}</td></tr>`;
}

export function createPortalWordingTab({ client, canEdit, notify }) {
  const state = { view: "parts", data: null, search: "", loading: false, error: "" };
  let wired = false;

  function paint() {
    const view = VIEWS[state.view];
    $("portalWordingHead").innerHTML = view.head.map((h, i) => `<th scope="col"${i ? "" : ' class="eap-col-id"'}>${esc(h)}</th>`).join("");
    $("portalWordingSearch").placeholder = view.search;
    const rows = wordingRows(state.data, state.view, state.search);
    const options = state.data?.part_options || [];
    $("eaPartOptions").innerHTML = options.map((o) => `<option value="${esc(o.label)}"></option>`).join("");
    const message = state.loading ? "Loading\u2026" : state.error || (rows.length ? "" : "Nothing to show.");
    $("portalWordingRows").innerHTML = message ? `<tr><td colspan="5" class="empty-state">${esc(message)}</td></tr>` : rows.map((r, index) => wordingRowHtml(state.view, r, { canEdit: canEdit(), options, index })).join("");
    $("portalWordingCount").textContent = state.data ? `${rows.length} of ${state.data[state.view].length}` : "";
    $("portalWordingViewSelect").value = state.view;
    document.querySelectorAll("#portalWordingPanel [data-word-view]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.wordView === state.view)));
  }

  async function load() {
    state.loading = true;
    state.error = "";
    paint();
    const { data, error } = await client.rpc("rpc_eaushadhi_portal_wording_v1");
    state.loading = false;
    if (error) state.error = "Portal wording could not be loaded.";
    else state.data = data;
    paint();
  }

  async function write(rpc, args, done) {
    const { error } = await client.rpc(rpc, args);
    if (error) {
      notify(String(error.message || "").replace(/^[A-Z_]+: /, "") || "That could not be saved.", "error");
      return;
    }
    notify(done, "success");
    await load();
  }

  function wire() {
    if (wired) return;
    wired = true;
    const panel = $("portalWordingPanel");
    $("portalWordingViewSelect").addEventListener("change", (event) => { state.view = event.target.value; paint(); });
    $("portalWordingSearch").addEventListener("input", (event) => { state.search = event.target.value || ""; paint(); });
    panel.addEventListener("click", (event) => {
      const tab = event.target.closest("[data-word-view]");
      const save = event.target.closest("[data-word-save]");
      const verify = event.target.closest("[data-word-verify]");
      if (tab) {
        state.view = tab.dataset.wordView;
        paint();
      } else if (save) {
        const typed = panel.querySelector(`[data-word-input="${save.dataset.wordSave}"]`)?.value.trim().toLowerCase();
        const option = state.data.part_options.find((o) => o.label.toLowerCase() === typed);
        if (!option) notify("Choose a portal word from the list.", "info");
        else void write("rpc_eaushadhi_part_wording_save_v1", { p_part_id: Number(save.dataset.wordSave), p_portal_option_id: option.id }, "Saved for another approver to verify.");
      } else if (verify) {
        void write("rpc_eaushadhi_part_wording_verify_v1", { p_mapping_id: Number(verify.dataset.wordVerify) }, "Matched. Open lines were filled.");
      }
    });
  }

  return { open: async () => { wire(); await load(); } };
}
