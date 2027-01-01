// Product Recipes page. Every read and write goes through the rpc_product_recipe_* database functions.
import { supabase } from "./supabaseClient.js";
import { Platform } from "./platform.js";
import { mountModuleActionIcons } from "./sasv-module-chrome.js";
import { showToast } from "./toast.js";
import { iconHtml } from "./ui-icons.js";
import { $, button, choosePlace, combo, dateText, dialogFoot, esc, fail, emptyState, field, heldButton, info, labelHtml, openDialog, options, pill, placeButton, problemText, regulationPills, rpc, submitButton, tableHead, tabsHtml, watchArrows, watchSelects, watchTips } from "./product-recipes-ui.js";
import { createIngredientPages } from "./product-recipes-ingredients.js";
import {
  BASIS_UNITS, QS, STATUS, WORDINGS, basisText, copyLines, defaultBasis, describeChanges, disclosedParagraph, disclosedText, filterProducts, fold, formalName, indexIngredients,
  isProprietary, lineGaps, localName, namesFor, partText, quantityText, readQuantity, recipeGaps, regulationText, searchIngredients, sortRows, toPayload, withTitles,
} from "./product-recipes-core.js";

const TARGET = "module:product-recipes";
const SAVE_DELAY_MS = 900;
const main = $("prMain");

const S = {
  canEdit: false,
  products: [],
  lookup: null,
  list: "products", // the list on screen, see LISTS
  product: null, // the open product's row
  recipe: null, // the open recipe as edited here
  tab: "recipe",
  selected: null, // the line object open in the side panel
  unlocked: false, // an in-review recipe the user chose to change
  save: "idle", // idle | dirty | saving | failed
  listScroll: {},
  textAs: "list", // how the disclosed text is shown and copied: list | paragraph
};

const findIngredients = (query) => searchIngredients(S.lookup.ingredients, query).map((i) => ({ value: i.id, label: i.title, hint: [i.malayalam_name, formalName(i)].filter((n) => n && n !== i.title).join(", ") }));
const findBooks = (query) => S.lookup.books.filter((b) => fold(b.name).includes(fold(query))).map((b) => ({ value: b.id, label: b.name }));

// ---- saving -------------------------------------------------------------------------------------------------------
let saveTimer = 0;
let saving = null;

const editable = () => S.canEdit && S.recipe && (["NO_RECIPE", "TO_CHECK"].includes(S.recipe.status) || (S.recipe.status === "IN_REVIEW" && S.unlocked));
const badQuantity = () => S.recipe.lines.findIndex((l) => l.badQuantity);
const unsaved = () => ["dirty", "saving", "failed"].includes(S.save);

function setSave(state) {
  S.save = state;
  const el = $("prSave");
  if (el) el.textContent = { idle: "", dirty: "Not saved yet", saving: "Saving...", saved: "Saved", failed: "Not saved" }[state];
}

function changed() {
  setSave("dirty");
  paintLines();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void flush(), SAVE_DELAY_MS);
}

/** Saves what is waiting. Resolves true when everything on screen is stored. */
async function flush() {
  clearTimeout(saveTimer);
  while (saving) await saving;
  if (!S.recipe || S.save === "idle" || S.save === "saved") return true;
  const bad = badQuantity();
  if (bad >= 0) {
    setSave("failed");
    showToast(`Line ${bad + 1}: the quantity must be a number above 0.`, "warning");
    return false;
  }
  saving = saveOnce();
  const ok = await saving;
  saving = null;
  return ok && S.save === "dirty" ? flush() : ok;
}

async function saveOnce() {
  const recipe = S.recipe;
  const productId = S.product.product_id;
  const sent = [...recipe.lines];
  setSave("saving");
  try {
    recipe.row_version = await rpc("rpc_product_recipe_save", { p_product_id: productId, p_row_version: recipe.row_version, p_recipe: toPayload(recipe) });
    const stored = await rpc("rpc_product_recipe_get", { p_product_id: productId });
    if (stored.row_version !== recipe.row_version) throw new Error("Someone else changed this recipe. Reload it and try again.");
    sent.forEach((line, i) => { line.id = stored.lines[i].id; });
    Object.assign(recipe, { status: stored.status, history: titled(stored).history, sent_by_me: false, approved_by_me: false });
    syncRow();
    if (S.recipe !== recipe) return true;
    if (S.save === "saving") setSave("saved");
    paintHead();
    return true;
  } catch (error) {
    if (S.recipe === recipe) setSave("failed");
    fail(error);
    return false;
  }
}

const titled = (recipe) => {
  withTitles(recipe, S.lookup.byId);
  for (const h of recipe.history || []) withTitles(h.snapshot, S.lookup.byId);
  return recipe;
};

/** Keeps the product list in step with the open recipe. */
function syncRow() {
  const r = S.recipe;
  Object.assign(S.product, {
    status: r.status, ingredients: r.lines.length, updated_at: new Date().toISOString(),
    basis: `${r.basis_quantity} ${r.basis_unit}${r.basis_weight ? ` of ${r.basis_weight}` : ""}`,
  });
}

async function leaveRecipe() {
  if (!S.recipe || !unsaved() || (await flush())) return true;
  return (await openDialog({ title: "Leave without saving?", body: "<p>Your last changes are not saved.</p>", foot: dialogFoot("Leave", { danger: true }) })) === "yes";
}

// ---- navigation: the address keeps the place, so Back and Reload work -----------------------------------------------
const SECTIONS = [["products", "document", "Products"], ["ingredients", "flask", "Ingredients"], ["parts", "layers", "Parts"]];
let shownHash = "";

function paintNav(current) {
  $("prRailList").innerHTML = SECTIONS.map(([id, icon, label]) => `<button type="button" class="sasv-rail-item${id === current ? " active" : ""}" data-nav="${id}"${id === current ? ' aria-current="page"' : ""} title="${label}">${iconHtml(icon, 20)}<span class="sasv-rail-lb">${label}</span></button>`).join("");
  $("prNarrowNav").innerHTML = placeButton("sections", SECTIONS.find(([id]) => id === current));
}

async function route() {
  const hash = location.hash || "#products";
  const [, view, id, tab] = hash.match(/^#(\w+)(?:\/(\d+|new))?(?:\/(\w+))?/) || [];
  // A tab or a section chosen from the keyboard keeps the keyboard there, although it is painted anew.
  const held = [".pr-tabs", ".sasv-rail"].find((box) => document.activeElement?.closest(box));
  const sameProduct = view === "recipe" && S.product?.product_id === Number(id) && S.recipe;
  if (!(sameProduct || (await leaveRecipe())) || !(await pages.canLeave(view, id))) { history.replaceState(null, "", shownHash); return; }
  if (LISTS[shownHash.slice(1)]) S.listScroll[shownHash.slice(1)] = main.querySelector(".pr-scroll")?.scrollTop ?? 0;
  const from = shownHash;
  shownHash = hash;
  if (view === "recipe") {
    S.tab = ["text", "history"].includes(tab) ? tab : "recipe";
    paintNav("products");
    if (sameProduct) paintRecipe(); else await openRecipe(Number(id));
    holdPlace(held);
    return;
  }
  Object.assign(S, { product: null, recipe: null, selected: null, unlocked: false, save: "idle" });
  if (view === "ingredient") { paintNav("ingredients"); pages.open(id, tab); holdPlace(held); return; }
  const list = LISTS[view] ? view : "products";
  paintNav(list);
  paintList(list);
  main.querySelector(".pr-scroll").scrollTop = S.listScroll[list] ?? 0;
  // Coming back from a product or ingredient: the keyboard goes on from its row.
  const [, kind, was] = from.match(/^#(recipe|ingredient)\/(\d+)/) || [];
  const row = was && main.querySelector(`tr[data-go="#${kind}/${was}"] th a`);
  if (row) { row.focus({ preventScroll: true }); row.closest("tr").scrollIntoView({ block: "nearest" }); } else holdPlace(held, false);
}
/** After painting: back to the tab or section in use, else to the start of the opened page so that Tab begins there. */
function holdPlace(held, opened = true) {
  const place = held && document.querySelector(`${held} [aria-current]`);
  if (place) place.focus({ preventScroll: true });
  else if (opened && !main.contains(document.activeElement)) main.focus({ preventScroll: true });
}
/** to: a row of the list, which gets the keyboard. */
const go = (hash, to = null) => {
  if (location.hash !== hash) location.hash = hash;
  else void route().then(() => { if (to) main.querySelector(`${to} :is(a, .pr-link)`)?.focus(); });
};

// ---- the lists: one search box, filter panel, chips and table for all -------------------------------------------
const uniqueOf = (rows, key) => [...new Set(rows.map((r) => r[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b));
const same = (value) => [value, value];
/** From wide to narrow; choosing one empties the narrower ones. */
const LEVELS = [["category", "category"], ["subCategory", "sub_category"], ["group", "product_group"], ["subGroup", "sub_group"]];
const MISSING = { malayalam_name: "Malayalam name", sanskrit_name: "Sanskrit name", tamil_name: "Tamil name", common_name: "Common name", scientific_name: "Scientific name", family: "Family", part_ids: "Part" };
const partNames = (i) => i.part_ids.map((id) => S.lookup.partName.get(id)).filter(Boolean).join(", ");
const usesOfPart = (p) => S.lookup.ingredients.filter((i) => i.part_ids.includes(p.id)).length;
const isMissing = (value) => !value || value.length === 0;

const LISTS = {
  products: {
    label: "Products",
    search: "Search product",
    tip: "To check: the recipe is still being entered or checked. In review: waiting for a second person. Approved: locked.",
    none: "Nothing matches. A new product is first added in Products, under Product &amp; Reference Master; then it appears here.",
    chosen: { query: "", category: "", subCategory: "", group: "", subGroup: "", productStatus: "", status: "" },
    sections: [["Product", { category: "Category", subCategory: "Sub-category", group: "Group", subGroup: "Sub-group", productStatus: "Active or inactive" }], ["Recipe", { status: "Status" }]],
    choices: (key, f) => {
      const level = LEVELS.findIndex(([k]) => k === key);
      if (level >= 0) return uniqueOf(S.products.filter((r) => LEVELS.slice(0, level).every(([k, column]) => !f[k] || r[column] === f[k])), LEVELS[level][1]).map(same);
      if (key === "status") return Object.entries(STATUS).map(([k, v]) => [k, v.label]);
      return uniqueOf(S.products, "product_status").map(same);
    },
    head: [["No.", "c-no"], ["Product", "", (r) => r.product_name], ["Category", "", (r) => `${r.category} ${r.sub_category || ""}`], ["Group", "", (r) => `${r.product_group} ${r.sub_group || ""}`], ["Each"], ["Ingredients", "n", (r) => r.ingredients || null], ["Recipe", "", (r) => Object.keys(STATUS).indexOf(r.status)]],
    total: () => S.products.length,
    find: (f) => filterProducts(S.products, f),
    row: (r, i) => `<tr data-open="${r.product_id}" data-go="#recipe/${r.product_id}" data-tone="${STATUS[r.status].tone}"><td class="c-no">${i + 1}</td>
      <th scope="row" class="c-name"><a href="#recipe/${r.product_id}">${esc(r.product_name)}</a>${r.product_status === "Active" ? "" : " <small>Inactive</small>"}</th>
      <td class="c-line">${esc(r.category)} <small>${esc(r.sub_category)}</small></td><td class="c-line">${esc(r.product_group)}${r.sub_group && r.sub_group !== r.product_group ? ` <small>${esc(r.sub_group)}</small>` : ""}</td>
      <td class="c-line">${esc(r.basis || "")}</td><td class="n c-line"${r.ingredients ? ' data-unit="ingredients"' : ""}>${r.ingredients || ""}</td><td class="c-state">${pill(r.status)}</td></tr>`,
  },
  ingredients: {
    label: "Ingredients",
    search: "Search any name",
    tip: "Search by Malayalam, Sanskrit, Tamil, English or scientific name. Open an ingredient to change its names, parts, stock items and regulations.",
    add: ["new-ingredient", "New ingredient"],
    chosen: { query: "", part: "", regulation: "", missing: "" },
    sections: [["Ingredient", { part: "Part used", regulation: "Regulation", missing: "Missing" }]],
    choices: (key) => {
      if (key === "missing") return Object.entries(MISSING);
      if (key === "regulation") return S.lookup.regulations.map((r) => [r.id, r.short_name]);
      const used = new Set(S.lookup.ingredients.flatMap((i) => i.part_ids));
      return S.lookup.parts.filter((p) => used.has(p.id)).map((p) => [p.id, p.name]);
    },
    head: [["No.", "c-no"], ["Name", "", (i) => i.title], ["Malayalam", "", (i) => i.malayalam_name], ["Tamil", "", (i) => i.tamil_name], ["Scientific or common name", "", (i) => i.name], ["Parts", "", partNames], ["Regulations", "", (i) => i.regulations.filter((r) => r.in_force).map(regulationText).join(", ")], ["Used in", "n", (i) => i.used_in]],
    total: () => S.lookup.ingredients.length,
    find: (f) => searchIngredients(S.lookup.ingredients, f.query)
      .filter((i) => (!f.part || i.part_ids.includes(Number(f.part))) && (!f.regulation || i.regulations.some((r) => r.in_force && r.regulation_id === Number(f.regulation))) && (!f.missing || isMissing(i[f.missing]))),
    row: (i, n) => `<tr data-go="#ingredient/${i.id}" data-tone="neutral"><td class="c-no">${n + 1}</td><th scope="row" class="c-name"><a href="#ingredient/${i.id}">${esc(i.title)}</a></th><td class="c-line">${esc(i.malayalam_name)}</td><td class="c-line">${esc(i.tamil_name)}</td>
      <td class="c-line">${i.scientific_name ? `<i>${esc(i.name)}</i>` : esc(i.name)}${i.scientific_name && i.common_name ? `<small>${esc(i.common_name)}</small>` : ""}</td><td class="c-line">${esc(partNames(i))}</td>
      <td class="c-line">${regulationPills(i.regulations)}</td><td class="n c-line" data-unit="recipes">${i.used_in}</td></tr>`,
  },
  parts: {
    label: "Parts",
    search: "Search part",
    tip: "The parts an ingredient can have. The romanized Malayalam names were made by rule from the Malayalam script; please correct any that read wrongly. Their first letter becomes a capital when saved.",
    add: ["new-part", "New part"],
    chosen: { query: "" },
    sections: [],
    choices: () => [],
    head: [["No.", "c-no"], ["Part", "", (p) => p.name], ["Abbreviation", "", (p) => p.abbreviation], ["Malayalam", "", (p) => p.malayalam_native], ["Malayalam (Romanized)", "", (p) => p.malayalam_roman], ["Ingredients", "n", usesOfPart]],
    total: () => S.lookup.parts.length,
    find: (f) => S.lookup.parts.filter((p) => !f.query || Object.values(p).some((v) => fold(v).includes(fold(f.query)))),
    row: (p, n) => `<tr data-part="${p.id}" data-tone="neutral"><td class="c-no">${n + 1}</td><th scope="row" class="c-name"><button type="button" class="pr-link">${esc(p.name)}</button></th><td class="c-line">${esc(p.abbreviation)}</td><td class="c-line">${esc(p.malayalam_native)}</td><td class="c-line">${esc(p.malayalam_roman)}</td><td class="n c-line" data-unit="ingredients">${usesOfPart(p)}</td></tr>`,
  },
};

/** The rows on screen: filtered, then ordered by the heading that was clicked, if any. */
function rowsOf(list) {
  const rows = list.find(list.chosen);
  return list.sort ? sortRows(rows, list.head[list.sort.by][2], list.sort.down) : rows;
}

/** Headings are buttons: numbers start with the largest, and a third click brings the usual order back. */
const listHead = ({ head, sort }) => `<thead><tr>${head.map(([label, className, value], i) => {
  const way = sort?.by === i ? (sort.down ? "descending" : "ascending") : "";
  return `<th scope="col"${className ? ` class="${className}"` : ""}${way ? ` aria-sort="${way}"` : ""}>${value ? `<button type="button" class="pr-sort" data-sort="${i}" title="Sort by ${label.toLowerCase()}">${label}<i aria-hidden="true"></i></button>` : label}</th>`;
}).join("")}</tr></thead>`;

function sortBy(by) {
  const list = LISTS[S.list];
  const first = list.head[by][1] === "n";
  if (list.sort?.by !== by) list.sort = { by, down: first }; else if (list.sort.down === first) list.sort.down = !first; else list.sort = null;
  main.querySelector("thead").outerHTML = listHead(list);
  paintListRows();
  main.querySelector(`[data-sort="${by}"]`).focus({ preventScroll: true });
}

const clearAll = `<button type="button" class="pr-link-btn" data-chip="" title="Clear all filters" aria-label="Clear all filters">${iconHtml("refresh", 16)}<span>Clear all</span></button>`;

function paintList(name) {
  S.list = name;
  const list = LISTS[name];
  main.className = "pr-main pr-main--fill";
  main.innerHTML = `<h2 class="visually-hidden">${list.label}</h2>
    <div class="pr-bar" role="search">
      ${list.sections.length ? `<div class="pr-filter">
        <button type="button" class="pr-btn pr-btn--icon pr-filter-btn" data-act="filters" title="Filters" aria-label="Filters" aria-haspopup="dialog" aria-expanded="false" aria-controls="prFilters">${iconHtml("filter", 16)}<span class="pr-badge" id="prFilterCount" hidden></span></button>
        <div class="pr-filters" id="prFilters" role="dialog" aria-labelledby="prFilterTitle" hidden>
          <div class="pr-filters-head"><span id="prFilterTitle">Filters</span>${button("close-filters", "close", "Close filters", { iconOnly: true })}</div>
          ${list.sections.map(([title, keys]) => `<div class="pr-fsec"><div class="pr-fsec-title">${title}</div><div class="pr-fgrid">${Object.entries(keys).map(([key, label]) => field(label, `<select class="pr-input" data-filter="${key}"></select>`)).join("")}</div></div>`).join("")}
          <div class="pr-filters-foot">${clearAll}</div>
        </div>
      </div>` : ""}
      <div class="pr-search">${iconHtml("search", 16)}<input id="prSearch" type="search" autocomplete="off" placeholder="${list.search}" aria-label="${list.search}" value="${esc(list.chosen.query)}" />
        <button type="button" class="pr-clear" data-act="clear-search" aria-label="Clear search" title="Clear search" hidden>${iconHtml("close", 16)}</button><span class="pr-count" id="prCount" role="status"></span></div>
      ${list.add && S.canEdit ? button(list.add[0], "plus", list.add[1], { primary: true }) : ""}${info(list.tip)}
    </div>
    <div class="pr-chips" id="prChips" aria-label="Active filters"></div>
    <div class="pr-card pr-table-card pr-scroll"><table class="pr-table pr-table--cards" aria-label="${list.label}">${listHead(list)}<tbody id="prRows"></tbody></table></div>`;
  paintFilters();
  paintListRows();
}

function paintFilters() {
  const { sections, chosen, choices } = LISTS[S.list];
  const chips = [];
  for (const [key, label] of sections.flatMap(([, keys]) => Object.entries(keys))) {
    const values = choices(key, chosen);
    const box = main.querySelector(`[data-filter="${key}"]`);
    box.innerHTML = options([["", "Any"], ...values], chosen[key]);
    box.closest(".pr-field").hidden = !values.length;
    if (chosen[key]) chips.push([key, `${label}: ${values.find(([v]) => String(v) === chosen[key])?.[1]}`]);
  }
  if (!sections.length) return;
  $("prFilterCount").textContent = chips.length;
  $("prFilterCount").hidden = !chips.length;
  $("prChips").innerHTML = chips.length
    ? `${chips.map(([key, text]) => `<button type="button" class="pr-chip" data-chip="${key}" aria-label="Remove filter: ${esc(text)}">${esc(text)}${iconHtml("close", 12)}</button>`).join("")}${clearAll}`
    : "";
}

function paintListRows() {
  const list = LISTS[S.list];
  const rows = rowsOf(list);
  $("prCount").textContent = `${rows.length} of ${list.total()}`;
  main.querySelector(".pr-clear").hidden = !list.chosen.query;
  $("prRows").innerHTML = rows.map(list.row).join("") || `<tr><td colspan="${list.head.length}" class="pr-empty">${list.none || "Nothing matches."}</td></tr>`;
  main.querySelector(".pr-scroll").scrollTop = 0;
}

function setFilter(key, value) {
  const { chosen, sections } = LISTS[S.list];
  for (const k of key ? [key] : sections.flatMap(([, keys]) => Object.keys(keys))) chosen[k] = value;
  const level = LEVELS.findIndex(([k]) => k === key);
  if (level >= 0) for (const [k] of LEVELS.slice(level + 1)) chosen[k] = "";
  paintFilters();
  paintListRows();
}

function toggleFilters(open, { focus = true } = {}) {
  const panel = $("prFilters");
  if (!panel || panel.hidden === !open) return;
  panel.hidden = !open;
  const opener = main.querySelector('[data-act="filters"]');
  opener.setAttribute("aria-expanded", String(open));
  if (focus) (open ? panel.querySelector("select") : opener).focus({ preventScroll: true });
}

// ---- one recipe ---------------------------------------------------------------------------------------------------
async function openRecipe(productId) {
  S.product = S.products.find((p) => p.product_id === productId) || null;
  if (!S.product) { showToast("That product is not in the list.", "warning"); go("#products"); return; }
  main.className = "pr-main pr-main--page";
  main.innerHTML = '<p class="pr-note" role="status">Loading recipe...</p>';
  const product = S.product;
  try {
    const stored = await rpc("rpc_product_recipe_get", { p_product_id: productId });
    if (S.product !== product) return;
    S.recipe = stored ? titled(stored) : { status: "NO_RECIPE", row_version: null, ...defaultBasis(product), basis_weight: null, wording: WORDINGS[0], lines: [], history: [] };
    Object.assign(S, { selected: null, unlocked: false, save: "idle", context: null });
    paintRecipe();
    void loadContext(product);
  } catch (error) {
    if (S.product !== product) return;
    main.innerHTML = `<div class="pr-card pr-empty"><p>${esc(problemText(error))}</p>${button("reload", "refresh", "Try again")} ${button("back", "close", "Close recipe")}</div>`;
  }
}

const EAUSHADHI_STAGE = { APPROVED: "approved", PORTAL_STARTED: "being entered on the portal", ON_PORTAL: "on the portal", REOPENED: "reopened", SUBMITTED: "submitted" };

/** The product's book and where it stands in e-Aushadhi. The recipe works without either, so a failed read is left alone. */
async function loadContext(product) {
  try {
    const context = await rpc("rpc_product_recipe_context_v1", { p_product_id: product.product_id });
    if (S.product !== product || !context) return;
    S.context = context;
    paintHead();
    const book = $("prBook");
    if (book && context.product_book && !isProprietary(product)) book.placeholder = context.product_book;
  } catch (error) {
    console.warn("[product recipes] product context unavailable", error);
  }
}

/** What the person should know before reopening a recipe that e-Aushadhi already relies on. */
function reopenWarning() {
  const stage = EAUSHADHI_STAGE[S.context?.eaushadhi_stage];
  return stage && isProprietary(S.product) ? `<p class="pr-note">This product is ${stage} in e-Aushadhi. Nothing changes there by itself: after the recipe is approved again, any difference is shown there to be dealt with.</p>` : "";
}

function paintRecipe() {
  const tabs = [["recipe", "Recipe"], ["text", "Disclosed text"], ["history", "History"]];
  main.className = "pr-main pr-main--page pr-main--recipe";
  main.innerHTML = `<div class="pr-title" id="prHead"></div>
    ${tabsHtml("Recipe views", tabs, S.tab, `#recipe/${S.product.product_id}`)}
    <div class="pr-lock" id="prLock" hidden></div><div id="prTab" class="pr-tab"></div>`;
  paintHead();
  if (S.tab === "text") paintText(); else if (S.tab === "history") void paintHistory(); else paintEditor();
}

/** The name row, and the notice shown while a recipe is locked. */
function paintHead() {
  const r = S.recipe;
  const p = S.product;
  const review = r.status === "IN_REVIEW";
  const locked = r.status === "APPROVED" || (review && !S.unlocked);
  let actions = "";
  if (S.canEdit && r.status === "TO_CHECK") actions = button("send", "check", "Send for review", { primary: true });
  if (S.canEdit && review) actions = (S.unlocked ? "" : button("unlock", "edit", "Change")) + button("approve", "check", "Approve", { primary: true, disabled: r.sent_by_me });
  if (S.canEdit && r.status === "APPROVED") actions = button("reopen", "refresh", "Reopen", { disabled: r.approved_by_me });
  let notice = review ? "Waiting for approval." : "Approved.";
  if (S.canEdit && review && r.sent_by_me) notice = "You sent this recipe, so another person must approve it.";
  if (S.canEdit && !review && r.approved_by_me) notice = "You approved this recipe, so another person must reopen it.";
  $("prHead").innerHTML = `<div class="pr-title-name"><h2>${esc(p.product_name)}</h2><div class="pr-strip"><span>${esc([p.category, p.sub_category, p.product_group, p.sub_group !== p.product_group && p.sub_group].filter(Boolean).join(" \u203a "))}</span>${pill(r.status)}${EAUSHADHI_STAGE[S.context?.eaushadhi_stage] ? `<span>e-Aushadhi: ${EAUSHADHI_STAGE[S.context.eaushadhi_stage]}${S.context.eaushadhi_state === "CHANGED" ? ", recipe differs" : ""}</span>` : ""}</div></div>
    <span class="pr-save" id="prSave" role="status"></span><div class="pr-actions">${locked ? "" : actions}${button("back", "close", "Close recipe", { iconOnly: true })}</div>`;
  $("prLock").hidden = !locked;
  $("prLock").innerHTML = locked ? `<b>${review ? "In review" : "Locked"}</b><span>${notice}</span><div class="pr-actions">${actions}</div>` : "";
  setSave(S.save);
}

function paintEditor() {
  const r = S.recipe;
  const edit = editable();
  const units = [...new Set([...BASIS_UNITS, r.basis_unit])];
  $("prTab").innerHTML = `${edit ? `<div class="pr-card pr-basis">
      ${field("Each*", `<input class="pr-input" data-basis="basis_quantity" inputmode="decimal" value="${esc(r.basis_quantity)}" />`, "w-s")}
      ${field("Unit", `<select class="pr-input" data-basis="basis_unit">${options(units, r.basis_unit)}</select>`, "w-m")}
      ${field("Of weight", `<input class="pr-input" data-basis="basis_weight" placeholder="450 mg" value="${esc(r.basis_weight)}" />`, "w-m")}
      ${field("Wording", `<select class="pr-input" data-basis="wording">${options(WORDINGS, r.wording)}</select>`, "w-l")}
      <div class="pr-actions">${button("copy-from", "layers", "Copy from product")}${button("add", "plus", "Add ingredient", { primary: true })}${info("Changes save by themselves. Drag a line to change its order, or use the arrows in the side panel. Weight is only for a capsule, tablet or pill. Press Enter in the side panel to go to the next line.")}</div></div>`
    : `<p class="pr-basis-text">${esc(basisText(r))}</p>`}
    <div class="pr-split" id="prSplit"><div class="pr-card pr-table-card pr-scroll"><table class="pr-table pr-table--cards pr-lines" aria-label="Ingredients">${tableHead([["No.", "c-no"], ["Ingredient"], ["Scientific name"], ["Part used"], ["Quantity", "n"], ["Book"]])}<tbody id="prRows"></tbody></table></div><aside class="pr-card pr-side" id="prSide" hidden></aside></div>`;
  paintLines();
  paintSide();
}

function paintLines() {
  const body = $("prRows");
  if (!body || S.tab !== "recipe" || !S.recipe) return;
  const edit = editable();
  const proprietary = isProprietary(S.product);
  body.innerHTML = S.recipe.lines.map((l, i) => {
    const gaps = lineGaps(l, proprietary);
    return `<tr data-line="${i}"${l === S.selected ? ' class="selected"' : ""}${edit ? ' draggable="true"' : ""} data-tone="${gaps.length ? "warning" : "neutral"}"><td class="c-no">${i + 1}</td>
      <th scope="row" class="c-name"><button type="button" class="pr-link">${esc(l.title || "No ingredient chosen")}</button>${l.malayalam_name && l.malayalam_name !== l.title ? `<small>${esc(l.malayalam_name)}</small>` : ""}${gaps.length ? `<span class="pr-gap">Missing: ${esc(gaps.join(", "))}</span>` : ""}</th>
      <td class="c-line">${l.scientific_name ? `<i>${esc(l.scientific_name)}</i>` : esc(formalName(l))}</td><td class="c-line">${esc(partText(l))}</td><td class="n c-state">${esc(quantityText(l))}</td><td class="c-line">${esc([l.book, l.reference_page ? `p. ${l.reference_page}` : ""].filter(Boolean).join(", "))}</td></tr>`;
  }).join("") || `<tr><td colspan="6" class="pr-empty">${emptyState("flask", "No ingredients yet", edit ? "Add them one by one, or copy from another product." : "")}</td></tr>`;
}

function paintSide() {
  const side = $("prSide");
  if (!side) return;
  const l = S.selected;
  const at = S.recipe.lines.indexOf(l);
  const held = heldButton(side);
  side.hidden = !l;
  $("prSplit").classList.toggle("open", !!l);
  if (!l) return;
  const edit = editable();
  const off = edit ? "" : " disabled";
  // Only the parts listed for the ingredient can be stored; a part already on the line stays visible.
  const own = [...(S.lookup.byId.get(l.ingredient_id)?.part_ids || []), l.part_id];
  const partOptions = options([["", "-"], ...S.lookup.parts.filter((p) => own.includes(p.id)).map((p) => [p.id, p.name])], l.part_id);
  const sheet = l.source_text ? Object.values(l.source_text).filter((v) => v != null && typeof v !== "object" && String(v).trim()).join(", ") : "";
  side.innerHTML = `<div class="pr-side-head"><h3>Line ${at + 1} of ${S.recipe.lines.length}</h3>${edit ? button("remove", "trash", "Remove line", { iconOnly: true, danger: true }) : ""}${button("close-side", "close", "Close", { iconOnly: true })}</div>
    ${sheet ? `<p class="pr-sheet"><b>In the sheet</b> ${esc(sheet)}</p>` : ""}
    <div class="pr-field"><label for="prIngredient">${labelHtml("Ingredient*")}</label><div class="pr-combo-wrap"><input class="pr-input" id="prIngredient" placeholder="Type any name" value="${esc(l.title)}"${off} /></div></div>
    <p class="pr-sci" id="prSci"></p>
    ${field("Part used", `<select class="pr-input" data-line-field="part_id"${off}>${partOptions}</select>`)}
    <label class="pr-main-name"><input type="checkbox" data-line-field="is_purified"${l.is_purified ? " checked" : ""}${off} /><span>Purified (Śuddhi)</span></label>
    <div class="pr-two pr-rule">${field(l.is_qs ? "Quantity" : "Quantity*", `<input class="pr-input" data-line-field="quantity" inputmode="decimal" value="${esc(l.badQuantity ?? l.quantity)}"${l.is_qs ? " disabled" : off} />`)}
      ${field("Unit*", `<select class="pr-input" data-line-field="uom_id"${off}>${options([["", "-"], ...S.lookup.units.map((u) => [u.id, u.code]), ["qs", QS]], l.is_qs ? "qs" : l.uom_id)}</select>`)}</div>
    <div class="pr-field pr-rule"><label for="prBook">${labelHtml(isProprietary(S.product) ? "Book*" : "Book")}</label><div class="pr-combo-wrap"><input class="pr-input" id="prBook" value="${esc(l.book)}"${!isProprietary(S.product) && S.context?.product_book ? ` placeholder="${esc(S.context.product_book)}" title="The product's book in the products master"` : ""}${off} /></div></div>
    <div class="pr-two">${field("Chapter", `<input class="pr-input" data-line-field="reference_chapter" value="${esc(l.reference_chapter)}"${off} />`)}${field("Page", `<input class="pr-input" data-line-field="reference_page" value="${esc(l.reference_page)}"${off} />`)}</div>
    ${field("Note", `<input class="pr-input" data-line-field="note" value="${esc(l.note)}"${off} />`)}
    <div class="pr-side-foot">${button("prev", "chevron-left", "Previous line", { iconOnly: true, disabled: at === 0 })}${button("next", "chevron-right", "Next line", { iconOnly: true, disabled: at === S.recipe.lines.length - 1 })}<span></span>${edit ? button("up", "chevron-up", "Move line up", { iconOnly: true, disabled: at === 0 }) + button("down", "chevron-down", "Move line down", { iconOnly: true, disabled: at === S.recipe.lines.length - 1 }) + button("add", "plus", "Add next", { primary: true }) : ""}</div>`;
  $("prSci").textContent = formalName(l);
  held();
  if (!edit) return;
  combo($("prIngredient"), findIngredients, (id) => {
    const i = S.lookup.byId.get(id);
    const sameIngredient = l.ingredient_id === (i?.id ?? null);
    Object.assign(l, { ingredient_id: i?.id ?? null, name: i?.name || "", ...namesFor(i, l.part_id), scientific_name: i?.scientific_name || "" });
    if (!sameIngredient) l.is_purified = false;
    // A part belongs to its ingredient: fill it when there is only one, clear it when it no longer fits.
    if (i && !sameIngredient && !i.part_ids.includes(l.part_id)) setPart(l, i.part_ids.length === 1 ? i.part_ids[0] : null);
    changed();
    paintSide();
    side.querySelector('[data-line-field="part_id"]')?.focus();
  });
  combo($("prBook"), findBooks, (id) => {
    Object.assign(l, { publication_id: id, book: S.lookup.books.find((b) => b.id === id)?.name || "" });
    changed();
  });
}
/** Enter in the side panel: the next line, or a new one after the last. A line that is not ready keeps the place. */
function nextLine() {
  const l = S.selected;
  if (!l?.ingredient_id || l.badQuantity) return false;
  const after = S.recipe.lines[S.recipe.lines.indexOf(l) + 1];
  if (after) selectLine(after, true); else ACTS.add();
  return true;
}
const setPart = (line, id) => Object.assign(line, { part_id: id, part: S.lookup.partName.get(id) || "" }, line.ingredient_id ? namesFor(S.lookup.byId.get(line.ingredient_id), id) : {});

function selectLine(line, focus = false) {
  S.selected = line;
  paintLines();
  paintSide();
  if (focus) $("prIngredient")?.focus();
}

function closeSide() {
  const at = S.recipe.lines.indexOf(S.selected);
  selectLine(null);
  $("prRows").querySelector(`[data-line="${at}"] .pr-link`)?.focus({ preventScroll: true });
}

function editLineField(el) {
  const l = S.selected;
  const key = el.dataset.lineField;
  const value = el.value;
  if (key === "quantity") {
    const quantity = readQuantity(value);
    l.badQuantity = quantity === null ? value : undefined;
    el.setAttribute("aria-invalid", String(quantity === null));
    if (quantity !== null) l.quantity = quantity;
  } else if (key === "uom_id") {
    const qs = value === "qs";
    const wasQs = l.is_qs;
    Object.assign(l, { is_qs: qs, uom_id: qs || !value ? null : Number(value), unit: S.lookup.units.find((u) => String(u.id) === value)?.code || "" });
    if (qs) Object.assign(l, { quantity: null, badQuantity: undefined });
    if (qs !== wasQs) { paintSide(); $("prSide").querySelector('[data-line-field="uom_id"]').focus(); }
  } else if (key === "part_id") { setPart(l, value ? Number(value) : null); $("prIngredient").value = l.title; }
  else l[key] = key === "is_purified" ? el.checked : value;
  changed();
}

function editBasis(el) {
  const key = el.dataset.basis;
  if (key === "basis_quantity") {
    const quantity = readQuantity(el.value);
    el.setAttribute("aria-invalid", String(!quantity));
    if (!quantity) return;
    S.recipe.basis_quantity = quantity;
  } else S.recipe[key] = el.value;
  changed();
}

function move(from, to) {
  const { lines } = S.recipe;
  if (from === to || to < 0 || to >= lines.length) return;
  lines.splice(to, 0, ...lines.splice(from, 1));
  changed();
  paintSide();
}

// ---- disclosed text and history -------------------------------------------------------------------------------------
/** As it is copied: plain lines in three columns, not a working table. */
const textTable = (r) => `<p class="pr-basis-text">${esc(basisText(r))}</p><table class="pr-plain"><tbody>${r.lines.map((l) => `<tr><td>${esc(l.scientific_name || l.name)}${partText(l) ? ` (${esc(partText(l))})` : ""}</td><td>${esc(localName(l))}</td><td class="n">${esc(quantityText(l))}</td></tr>`).join("")}</tbody></table>`;

const paragraphText = (r) => disclosedParagraph(r, (l) => S.lookup.parts.find((p) => p.id === l.part_id)?.abbreviation);
const TEXT_AS = [["list", "List"], ["paragraph", "Paragraph"]];
function paintText() {
  const [basis, paragraph] = S.recipe.lines.length ? paragraphText(S.recipe).split("\n") : [];
  $("prTab").innerHTML = S.recipe.lines.length
    ? `<div class="pr-bar"><div class="pr-switch" role="radiogroup" aria-label="Format">${TEXT_AS.map(([id, label]) => `<label><input type="radio" name="prTextAs" data-text-as value="${id}"${id === S.textAs ? " checked" : ""} /><span>${label}</span></label>`).join("")}</div>${info("List: one line for each ingredient, which pastes into Word or Excel as columns. Paragraph: one running text with short part names, in which ingredients of the same quantity share one \"each\".")}<div class="pr-actions">${button("copy-text", "document", "Copy", { primary: true })}</div></div>
      <div class="pr-card pr-scroll pr-sheet-text">${S.textAs === "list" ? textTable(S.recipe) : `<p class="pr-basis-text">${esc(basis)}</p><p class="pr-paragraph">${esc(paragraph)}</p>`}</div>`
    : `<div class="pr-card">${emptyState("document", "Nothing to disclose yet", "The text appears here once the recipe has ingredients.")}</div>`;
}

const people = new Map();
async function personName(id) {
  if (!id) return "System";
  if (!people.has(id)) people.set(id, rpc("resolve_user_name", { p_uid: id }).then((n) => (typeof n === "string" && n ? n : "Unknown"), () => "Unknown"));
  return people.get(id);
}

const ACTIONS = { LOADED: "Loaded from the sheets", SAVED: "Saved", SENT: "Sent for review", APPROVED: "Approved", REOPENED: "Reopened" };
async function paintHistory() {
  const recipe = S.recipe;
  const entries = recipe.history || [];
  const by = await Promise.all(entries.map((h) => personName(h.by)));
  if (S.recipe !== recipe || S.tab !== "history") return;
  $("prTab").innerHTML = entries.length
    ? `<div class="pr-card pr-table-card pr-scroll"><table class="pr-table pr-table--cards" aria-label="History">${tableHead([["When"], ["What changed"], ["By"], ['<span class="visually-hidden">Open</span>']])}<tbody>${entries.map((h, i) => {
      const changes = describeChanges(entries[i + 1]?.snapshot, h.snapshot);
      return `<tr data-tone="neutral"><td class="c-line">${esc(dateText(h.at))}</td><td class="c-name">${ACTIONS[h.action] || esc(h.action)}${h.reason ? `: ${esc(h.reason)}` : ""}${changes.length ? `<ul>${changes.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>` : ""}</td><td class="c-line">${esc(by[i])}</td><td class="n c-state">${button(`see-${i}`, "eye", "See this recipe", { iconOnly: true })}</td></tr>`;
    }).join("")}</tbody></table></div>`
    : `<div class="pr-card">${emptyState("refresh", "Nothing recorded yet", "Every save, approval and reopening will be listed here.")}</div>`;
}

// ---- approval steps -------------------------------------------------------------------------------------------------
async function step(fn, args, message) {
  if (!(await flush())) return;
  const product = S.product;
  try {
    await rpc(fn, { p_product_id: product.product_id, p_row_version: S.recipe.row_version, ...args });
    showToast(message, "success");
  } catch (error) { fail(error); }
  if (S.product !== product) return;
  await openRecipe(product.product_id);
  if (S.recipe && S.recipe.status !== "NO_RECIPE") syncRow();
}

async function sendForReview() {
  const gaps = recipeGaps(S.recipe, isProprietary(S.product));
  if (gaps.length) {
    await openDialog({ title: "Complete these first", body: `<ul class="pr-gaps">${gaps.map((g) => `<li>${esc(g)}</li>`).join("")}</ul>`, foot: submitButton("", "check", "OK", "pr-btn--primary") });
    return;
  }
  await step("rpc_product_recipe_send", {}, "Sent for review. Another person can now approve it.");
}

async function approve() {
  const n = S.recipe.lines.length;
  const yes = await openDialog({ title: "Approve this recipe?", wide: true, body: `<p>${esc(S.product.product_name)}, ${n} ingredient${n === 1 ? "" : "s"}. It will be locked.</p>${textTable(S.recipe)}`, foot: dialogFoot("Approve") });
  if (yes === "yes") await step("rpc_product_recipe_approve", {}, "Recipe approved.");
}

async function reopen() {
  let reason = "";
  const yes = await openDialog({
    title: "Reopen this recipe?",
    body: `${reopenWarning()}${field("Reason*", '<textarea class="pr-input" id="prReason" rows="2">Correction needed in the approved recipe</textarea>')}${field("Type REOPEN to confirm*", '<input class="pr-input" id="prConfirm" autocomplete="off" />')}`,
    foot: dialogFoot("Reopen", { icon: "refresh", disabled: true }),
    ready: (d) => d.addEventListener("input", () => {
      reason = d.querySelector("#prReason").value.trim();
      d.querySelector('button[value="yes"]').disabled = reason.length < 10 || d.querySelector("#prConfirm").value !== "REOPEN";
    }),
  });
  if (yes === "yes") await step("rpc_product_recipe_reopen", { p_reason: reason, p_confirm: "REOPEN" }, "Recipe reopened.");
}

async function copyFrom() {
  let source = null;
  const choices = S.products.filter((p) => p.ingredients && p !== S.product);
  if (!choices.length) { showToast("No other product has a recipe yet."); return; }
  const yes = await openDialog({
    title: "Copy from product",
    body: `<div class="pr-field"><label for="prSource">${labelHtml("Product*")}</label><div class="pr-combo-wrap"><input class="pr-input" id="prSource" placeholder="Type a name" /></div></div><p class="pr-note">Its lines are added below the ones already here.</p>`,
    foot: dialogFoot("Copy", { icon: "layers", disabled: true }),
    ready: (d) => combo(d.querySelector("#prSource"), (q) => filterProducts(choices, { query: q }).map((p) => ({ value: p.product_id, label: p.product_name, hint: `${p.ingredients} ingredients` })), (id) => {
      source = id;
      d.querySelector('button[value="yes"]').disabled = !id;
    }),
  });
  if (yes !== "yes" || !source) return;
  const recipe = S.recipe;
  try {
    const from = await rpc("rpc_product_recipe_get", { p_product_id: source });
    if (S.recipe !== recipe) return;
    recipe.lines.push(...copyLines(titled(from).lines));
    changed();
    showToast(`${from.lines.length} lines copied.`, "success");
  } catch (error) { fail(error); }
}

async function removeLine() {
  const line = S.selected;
  const at = S.recipe.lines.indexOf(line);
  if (line.ingredient_id && (await openDialog({ title: "Remove this line?", body: `<p>${esc(line.title)} ${esc(quantityText(line))}</p>`, foot: dialogFoot("Remove", { icon: "trash", danger: true }) })) !== "yes") return;
  S.recipe.lines.splice(at, 1);
  changed();
  selectLine(null);
}

const ACTS = {
  filters: () => toggleFilters($("prFilters").hidden),
  "close-filters": () => toggleFilters(false),
  "clear-search": () => { LISTS[S.list].chosen.query = $("prSearch").value = ""; paintListRows(); $("prSearch").focus(); },
  back: () => go("#products"),
  reload: () => void openRecipe(S.product.product_id),
  add: () => {
    const line = { id: null, ingredient_id: null, part_id: null, quantity: null, is_qs: false, uom_id: S.recipe.lines.at(-1)?.uom_id ?? null, unit: S.recipe.lines.at(-1)?.unit ?? "" };
    S.recipe.lines.push(line);
    // An empty line is only stored once something is typed in it.
    selectLine(line, true);
  },
  remove: () => void removeLine(),
  "close-side": closeSide,
  prev: () => selectLine(S.recipe.lines[S.recipe.lines.indexOf(S.selected) - 1]),
  next: () => selectLine(S.recipe.lines[S.recipe.lines.indexOf(S.selected) + 1]),
  up: () => { const at = S.recipe.lines.indexOf(S.selected); move(at, at - 1); },
  down: () => { const at = S.recipe.lines.indexOf(S.selected); move(at, at + 1); },
  "copy-from": () => void copyFrom(),
  "copy-text": () => navigator.clipboard.writeText(S.textAs === "list" ? disclosedText(S.recipe) : paragraphText(S.recipe)).then(() => showToast("Copied. Paste it into Word or a label file.", "success"), () => showToast("Copying is not allowed here. Select the text and copy it.", "warning")),
  send: () => void sendForReview(),
  approve: () => void approve(),
  reopen: () => void reopen(),
  unlock: () => { S.unlocked = true; showToast("You can change it now. Any change takes it out of review."); if (S.tab === "recipe") paintRecipe(); else go(`#recipe/${S.product.product_id}`); },
};

/** Escape closes one thing at a time: an explanation, the filters, the side panel, then the page if nothing on it waits to be saved. */
function escape(event) {
  const tip = document.querySelector(".pr-tip[open]");
  if (tip) { tip.open = false; tip.querySelector("summary").focus(); }
  else if ($("prFilters") && !$("prFilters").hidden) toggleFilters(false);
  else if (S.recipe && S.selected) closeSide();
  else if (pages.unsaved() || (S.recipe && S.save === "failed")) showToast("There are changes that are not saved. Save them, or use the close button to leave without saving.", "warning");
  else if (S.product) go("#products");
  else if (shownHash.startsWith("#ingredient/")) go("#ingredients");
  else return;
  event.preventDefault();
}

// ---- events ---------------------------------------------------------------------------------------------------------
function wire() {
  document.addEventListener("click", (event) => {
    const tip = event.target.closest(".pr-tip");
    document.querySelectorAll(".pr-tip[open]").forEach((d) => { if (d !== tip) d.open = false; });
    const chip = event.target.closest("[data-chip]");
    if (chip) {
      const inPanel = chip.closest(".pr-filters");
      setFilter(chip.dataset.chip, "");
      if (!event.detail && !inPanel) ($("prChips").querySelector("button") || $("prSearch")).focus(); // pressed from the keyboard
      return;
    }
    if (!event.target.closest(".pr-filter")) toggleFilters(false, { focus: false });
    const heading = event.target.closest("[data-sort]");
    if (heading) { sortBy(Number(heading.dataset.sort)); return; }
    const places = event.target.closest("[data-places]");
    if (places?.dataset.places === "sections") { choosePlace(SECTIONS, $("prRail").querySelector(".active").dataset.nav, (id) => go(`#${id}`)); return; }
    if (places) {
      const links = [...main.querySelectorAll(".pr-tabs a")].map((a) => [a.hash, "", a.textContent]);
      choosePlace(links, main.querySelector(".pr-tabs [aria-current]").hash, go);
      return;
    }
    const nav = event.target.closest("[data-nav]");
    if (nav) { go(`#${nav.dataset.nav}`); return; }
    const act = event.target.closest("[data-act]")?.dataset.act;
    if (act?.startsWith("see-")) {
      const h = S.recipe.history[Number(act.slice(4))];
      void openDialog({ title: `${ACTIONS[h.action]}, ${dateText(h.at)}`, wide: true, body: textTable(h.snapshot) });
    } else if (act) (ACTS[act] || pages.acts[act])?.(event.target.closest("[data-act]"));
    else if (!event.target.closest("a")) {
      const row = event.target.closest("tr[data-go], tr[data-part], tr[data-line]");
      if (row?.dataset.go) go(row.dataset.go);
      else if (row?.dataset.part) void pages.editPart(Number(row.dataset.part));
      else if (row) selectLine(S.recipe.lines[Number(row.dataset.line)], !event.detail); // Enter on the name goes into the side panel
    }
  });
  main.addEventListener("input", (event) => {
    const el = event.target;
    if (el.id === "prSearch") { LISTS[S.list].chosen.query = el.value; paintListRows(); }
    else if (el.dataset.lineField) editLineField(el);
    else if (el.dataset.basis) editBasis(el);
    else if (el.dataset.filter) setFilter(el.dataset.filter, el.value);
    else if ("textAs" in el.dataset) { S.textAs = el.value; paintText(); main.querySelector("[data-text-as]:checked").focus(); }
    else pages.input(el);
  });
  main.addEventListener("focusout", (event) => { if (event.relatedTarget && event.target.closest(".pr-filter") && !event.relatedTarget.closest(".pr-filter")) toggleFilters(false, { focus: false }); });
  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !event.defaultPrevented && !document.querySelector("dialog[open]")) escape(event); });
  watchArrows();
  watchTips();
  document.addEventListener("keydown", (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "s") return;
    event.preventDefault(); // never the browser's own "save page"
    if (document.querySelector("dialog[open]")) return;
    if (S.recipe) void flush(); else if (S.canEdit) void pages.save();
  });
  main.addEventListener("keydown", (event) => {
    const el = event.target;
    if (event.key !== "Enter" || event.defaultPrevented || event.isComposing || !S.canEdit || !el.matches("input") || el.getAttribute("aria-expanded") === "true") return;
    if (el.closest(".pr-side") ? editable() && nextLine() : pages.enter(el)) event.preventDefault();
  });
  let dragFrom = -1;
  main.addEventListener("dragstart", (event) => { dragFrom = Number(event.target.closest?.("tr[data-line]")?.dataset.line ?? -1); });
  main.addEventListener("dragover", (event) => { if (dragFrom >= 0 && event.target.closest("tr[data-line]")) event.preventDefault(); });
  main.addEventListener("drop", (event) => {
    const row = event.target.closest("tr[data-line]");
    if (dragFrom < 0 || !row) return;
    event.preventDefault();
    move(dragFrom, Number(row.dataset.line));
    dragFrom = -1;
  });
  main.addEventListener("dragend", () => { dragFrom = -1; });
  $("homeBtn").addEventListener("click", async () => { if ((await leaveRecipe()) && (await pages.canLeave())) { S.save = "idle"; Platform.goHome(); } });
  window.addEventListener("hashchange", () => void route());
  window.addEventListener("beforeunload", (event) => { if ((S.recipe && unsaved()) || pages.unsaved()) event.preventDefault(); });
}

function stop(message) { main.innerHTML = `<div class="pr-card pr-empty" role="alert">${esc(message)}</div>`; }

/** Takes a fresh list from the database, or one with a changed ingredient or part. */
function setLookup(lookup) {
  const ingredients = indexIngredients(lookup.ingredients).sort((a, b) => a.title.localeCompare(b.title));
  S.lookup = { ...lookup, ingredients, byId: new Map(ingredients.map((i) => [i.id, i])), partName: new Map(lookup.parts.map((p) => [p.id, p.name])) };
}
const pages = createIngredientPages({ S, main, go, setLookup, listed: () => rowsOf(LISTS.ingredients) });

async function start() {
  mountModuleActionIcons({ home: $("homeBtn") });
  watchSelects();
  wire();
  const { data } = await supabase.auth.getSession();
  const userId = data?.session?.user?.id;
  if (!userId) { location.href = "/login.html"; return; }
  try {
    const hit = ((await rpc("get_user_permissions", { p_user_id: userId })) || []).find((row) => row.target === TARGET);
    if (hit?.can_view !== true) { stop("You do not have permission to open Product Recipes."); return; }
    S.canEdit = hit.can_edit === true;
    const [products, lookup] = await Promise.all([loadProducts(), rpc("rpc_product_recipe_lookup")]);
    S.products = products;
    setLookup(lookup);
  } catch (error) {
    console.error("[product-recipes]", error);
    stop(problemText(error));
    return;
  }
  await route();
}

/** The server gives at most 1,000 rows at a time. */
async function loadProducts() {
  const rows = [];
  for (;;) {
    const { data, error } = await supabase.rpc("rpc_product_recipe_list").range(rows.length, rows.length + 999);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}

void start();
