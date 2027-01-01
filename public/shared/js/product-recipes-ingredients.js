// Product Recipes: the page of one ingredient, and the parts list. Nothing is stored until Save is pressed.
import { showToast } from "./toast.js";
import { iconHtml } from "./ui-icons.js";
import {
  ACTIVITIES, EFFECTS, HABITS, LONGEVITY, NAME_TYPES, SOURCES, blankIngredient, canBeMain, fold, hasScript, ingredientPayload, filterProducts, partUses, regulationsPayload, romanAfter, settleMains,
} from "./product-recipes-core.js";
import { $, button, combo, dialogFoot, emptyState, esc, fail, field, heldButton, info, openDialog, options, regulationPills, rpc, tabsHtml } from "./product-recipes-ui.js";

const TABS = [["names", "Names and parts"], ["stock", "Stock items"], ["regulations", "Regulations"]];
const PART_FIELDS = [["name", "Part*"], ["abbreviation", "Abbreviation"], ["malayalam_native", "Malayalam"], ["malayalam_roman", "Malayalam (Romanized)"]];
const today = () => new Date().toLocaleDateString("en-CA");

export function createIngredientPages({ S, main, go, setLookup, listed }) {
  let draft = null; // the open ingredient as edited here
  let stored = { ingredient: "", regulations: "" }; // what the database holds, as text to compare with
  let tab = "names";
  let saving = false;
  let historyOpen = false;

  const asText = (i) => ({ ingredient: JSON.stringify(ingredientPayload(i)), regulations: JSON.stringify(regulationsPayload(i)) });
  const unsaved = () => { if (!draft) return false; const now = asText(draft); return now.ingredient !== stored.ingredient || now.regulations !== stored.regulations; };
  const off = () => (S.canEdit ? "" : " disabled");
  const partName = (id) => S.lookup.partName.get(id) || "";
  const partOptions = (current, none) => options([["", none], ...S.lookup.parts.filter((p) => draft.part_ids.includes(p.id) || p.id === current).map((p) => [p.id, p.name])], current);
  const place = (list, at) => `data-list="${list}" data-at="${at}"`;

  function open(id, nextTab) {
    tab = TABS.some(([t]) => t === nextTab) ? nextTab : "names";
    if (!draft || String(draft.id ?? "new") !== id) {
      const known = id === "new" ? S.canEdit && blankIngredient() : S.lookup.byId.get(Number(id));
      if (!known) { showToast("That ingredient is not in the list.", "warning"); go("#ingredients"); return; }
      draft = structuredClone(known);
      stored = asText(draft);
      historyOpen = false;
      paint();
      main.scrollTop = 0;
      return;
    }
    paint();
  }

  async function canLeave(view, id) {
    if (!draft || (view === "ingredient" && id === String(draft.id ?? "new"))) return true;
    if (saving) return false;
    if (unsaved() && (await openDialog({ title: "Leave without saving?", body: "<p>Your changes to this ingredient are not saved.</p>", foot: dialogFoot("Leave", { danger: true }) })) !== "yes") return false;
    draft = null;
    return true;
  }

  /** The ingredients before and after this one, in the order of the list as it is filtered and sorted now. */
  function neighbours() {
    let rows = listed();
    if (!rows.some((i) => i.id === draft.id)) rows = S.lookup.ingredients;
    const at = rows.findIndex((i) => i.id === draft.id);
    return { at, total: rows.length, previous: rows[at - 1], next: rows[at + 1] };
  }
  const step = (way) => { const to = neighbours()[way]; if (to) go(`#ingredient/${to.id}/${tab}`); };
  const pager = () => {
    if (!draft.id) return "";
    const { at, total, previous, next } = neighbours();
    return `<div class="pr-pager">${button("previous-ingredient", "chevron-left", "Previous ingredient", { iconOnly: true, disabled: !previous })}<span>${at + 1} of ${total}</span>${button("next-ingredient", "chevron-right", "Next ingredient", { iconOnly: true, disabled: !next })}</div>`;
  };

  // ---- painting
  function paint() {
    const scroll = main.scrollTop;
    const id = draft.id ?? "new";
    const held = heldButton(main);
    main.className = "pr-main pr-main--page";
    main.innerHTML = `<div class="pr-head"><div class="pr-title"><div class="pr-title-name"><h2>${esc(draft.title || draft.name || "New ingredient")}</h2><div class="pr-strip"><span>${esc([draft.title !== draft.name && draft.name, draft.family].filter(Boolean).join(" \u203a "))}</span>${draft.id ? `<span>Used in ${draft.used_in} recipe${draft.used_in === 1 ? "" : "s"}</span>` : ""}${regulationPills(S.lookup.byId.get(draft.id)?.regulations || [])}</div></div>
        <span class="pr-save" id="prSave" role="status"></span><div class="pr-actions">${pager()}${S.canEdit ? button("save-ingredient", "check", "Save", { primary: true, title: "Save (Ctrl+S)" }) : ""}${button("close-ingredient", "close", "Close ingredient", { iconOnly: true })}</div></div>
      ${tabsHtml("Ingredient views", TABS, tab, `#ingredient/${id}`)}</div>
      <div id="prTab" class="pr-tab">${{ names: namesTab, stock: stockTab, regulations: regulationsTab }[tab]()}</div>`;
    if (tab === "stock" && S.canEdit) combo($("prStock"), findStock, addStock);
    if (tab === "names" && S.canEdit) combo($("prFamily"), findFamily, (family) => { draft.family = family; changed(); });
    if ($("prProduct") && S.canEdit) combo($("prProduct"), findProduct, (id) => { draft.product_id = id; changed(); });
    main.scrollTop = scroll;
    showState();
    held();
  }
  function showState() {
    const dirty = unsaved();
    if ($("prSave")) $("prSave").textContent = saving ? "Saving..." : dirty ? "Not saved yet" : "";
    const save = main.querySelector('[data-act="save-ingredient"]');
    if (save) save.disabled = saving || !dirty;
  }
  const changed = (repaint) => { if (repaint) paint(); else showState(); };
  const input = (key, label, className = "", extra = "") => field(label, `<input class="pr-input" data-ing="${key}" value="${esc(draft[key])}"${extra}${off()} />`, className);
  const select = (key, label, values) => field(label, `<select class="pr-input" data-ing="${key}"${off()}>${options([["", "-"], ...values.map((v) => [v, v])], draft[key])}</select>`, "w-pick");
  const head = (title, tip, action = "", note = "") => `<div class="pr-sec"><h3>${title}</h3>${tip ? info(tip) : ""}${note ? `<span class="pr-note">${note}</span>` : ""}${S.canEdit ? action : ""}</div>`;
  const remove = (list, at, label) => (S.canEdit ? `<button type="button" class="pr-btn pr-btn--icon pr-btn--danger" data-act="remove-row" ${place(list, at)} title="${label}" aria-label="${label}">${iconHtml("trash", 16)}</button>` : "");

  /** One small card for each language, so its names stand together and a new one is added in its place. */
  function nameGroup([type, label]) {
    const rows = draft.names.map((n, i) => [n, i]).filter(([n]) => n.type === type);
    if (!rows.length && !S.canEdit) return "";
    const script = hasScript(type);
    const cell = (key, control) => `<div class="pr-cell" data-label="${key}">${control}</div>`;
    const box = (i, key, name) => `<input class="pr-input" aria-label="${label} name ${name}" ${place("names", i)} data-key="${key}" value="${esc(draft.names[i][key])}"${off()} />`;
    return `<section class="pr-lang${rows.length ? "" : " pr-lang--empty"}" aria-label="${label} names"><div class="pr-sec"><h4>${label}</h4>${rows.length ? `<span class="pr-num">${rows.length}</span>` : '<span class="pr-note">No names yet</span>'}${S.canEdit ? `<button type="button" class="pr-btn pr-btn--icon" data-act="add-name" data-type="${type}" title="Add ${label} name" aria-label="Add ${label} name">${iconHtml("plus", 16)}</button>` : ""}</div>
      ${rows.length ? `<div class="pr-rows pr-rows--names${script ? " pr-rows--script" : ""}"><div class="pr-row pr-row--head" aria-hidden="true">${script ? "<span>In its own script</span>" : ""}<span>${script ? "In English letters" : "Name"}</span><span>For</span><span>Main</span><span></span></div>${rows.map(([n, i]) => `<div class="pr-row" role="group" aria-label="${label} name">
        ${script ? cell("In its own script", box(i, "native", "in its own script")) : ""}${cell(script ? "In English letters" : "Name", box(i, "roman", "in English letters"))}
        ${cell("For", `<select class="pr-input" aria-label="Part this name is for" ${place("names", i)} data-key="part_id"${off()}>${partOptions(n.part_id, "Whole ingredient")}</select>`)}
        ${cell("Main", canBeMain(n) ? `<label class="pr-main-name"><input type="checkbox" aria-label="Main name" ${place("names", i)} data-key="main"${n.main ? " checked" : ""}${off()} /><span>Main</span></label>` : "")}
        ${remove("names", i, "Remove name")}</div>`).join("")}</div>` : ""}</section>`;
  }

  function namesTab() {
    return `<div class="pr-pair"><section class="pr-card pr-block">${head("Ingredient", "Give at least one of the names marked *. Scientific name: of a plant or animal, such as Zingiber officinale. Chemical name: the IUPAC name of a mineral or chemical, such as Mercury (II) Oxide. Common name: the English name, such as Mercuric Oxide. Variety is only for telling apart two of the same name, such as white and red. Our own product: for a preparation made here that goes into other products.", "", "* any one of these names is enough")}
        <div class="pr-fit"><div class="pr-form">${input("scientific_name", "Scientific name*", "pr-italic w-name")}${input("chemical_name", "Chemical name (IUPAC)*", "w-name")}${input("common_name", "Common name*", "w-name")}${input("trade_name", "Trade name*", "w-name")}${input("variety", "Variety", "w-short")}
        <div class="pr-field w-pick"><label for="prFamily">Family</label><div class="pr-combo-wrap"><input class="pr-input" id="prFamily" placeholder="Type or choose" value="${esc(draft.family)}"${off()} /></div></div>${select("longevity", "Longevity", LONGEVITY)}${select("habit", "Habit", HABITS)}<div class="pr-field w-own"><label for="prProduct">Our own product</label><div class="pr-combo-wrap"><input class="pr-input" id="prProduct" placeholder="Only for a preparation made here" value="${esc(S.products.find((p) => p.product_id === draft.product_id)?.product_name)}"${off()} /></div></div>${input("notes", "Notes", "w-full")}</div></div></section>
      <section class="pr-card pr-block">${head("Parts", "Only these parts can be chosen in a recipe line of this ingredient. Choose one after the other; each is added below.")}
        ${S.canEdit ? `<select class="pr-input" data-add-part aria-label="Add part">${options([["", "Type to add a part"], ...S.lookup.parts.filter((p) => !draft.part_ids.includes(p.id)).map((p) => [p.id, p.name])], "")}</select>` : ""}
        <div class="pr-chips pr-chips--in">${draft.part_ids.map((id) => `<button type="button" class="pr-chip" data-act="remove-part" data-id="${id}" aria-label="Remove part: ${esc(partName(id))}"${off()}>${esc(partName(id))}${S.canEdit ? iconHtml("close", 12) : ""}</button>`).join("") || '<span class="pr-note">No parts yet.</span>'}</div></section></div>
      <section class="pr-card pr-block">${head("Other names", "Type a name in its own script and the English letters are filled by themselves; you can correct them, and your correction stays. A name may belong to one part only, such as mace or neem oil. Each language has one main name. Press Enter in a name to add the next one.")}
        <div class="pr-langs">${NAME_TYPES.map(nameGroup).join("")}</div></section>`;
  }

  function stockTab() {
    return `<section class="pr-card pr-block">${head("Stock items", "The items in stock that are this ingredient. A stock item can belong to one ingredient only. Plant, animal or mineral, and fresh or dried, are read from the stock classification.")}
      ${S.canEdit ? '<div class="pr-field pr-stock-add"><label for="prStock">Add a stock item</label><div class="pr-combo-wrap"><input class="pr-input" id="prStock" placeholder="Type at least 2 letters of its name or code" /></div></div>' : ""}
      ${draft.stock_items.length ? `<div class="pr-rows pr-rows--stock pr-rows--purified">${draft.stock_items.map((s, i) => `<div class="pr-row" role="group" aria-label="${esc(s.name)}"><div class="pr-cell"><b>${esc(s.name)}</b><small>${esc([s.code, s.stock_class, s.stock_group, s.active === false && "Inactive"].filter(Boolean).join(", "))}</small></div>
        <div class="pr-cell" data-label="Part"><select class="pr-input" aria-label="Part" ${place("stock_items", i)} data-key="part_id"${off()}>${partOptions(s.part_id, "No part")}</select></div><div class="pr-cell"><label class="pr-main-name"><input type="checkbox" ${place("stock_items", i)} data-key="is_purified"${s.is_purified ? " checked" : ""}${off()} /><span>Purified</span></label></div>${remove("stock_items", i, "Remove stock item")}</div>`).join("")}</div>` : emptyState("layers", "No stock items linked", S.canEdit ? "Type a name or code above to link the first one." : "")}</section>`;
  }
  const findProduct = (query) => filterProducts(S.products, { query }).map((p) => ({ value: p.product_id, label: p.product_name, hint: p.product_group, current: p.product_id === draft.product_id }));
  const findFamily = (query) => {
    const q = fold(query.trim());
    const rows = S.lookup.families.filter((f) => fold(f).includes(q)).sort((a, b) => (q ? fold(b).startsWith(q) - fold(a).startsWith(q) : 0)).map((f) => ({ value: f, label: f, current: f === draft.family }));
    return q && !rows.some((r) => fold(r.label) === q) ? [...rows, { value: query.trim(), label: query.trim(), hint: "Add as a new family", isNew: true }] : rows;
  };
  const findStock = async (query) => {
    if (query.trim().length < 2) return [];
    await new Promise((r) => { setTimeout(r, 250); });
    if ($("prStock")?.value !== query) return new Promise(() => {}); // typed on: a newer search is coming
    const rows = await rpc("rpc_ingredient_stock_item_search", { p_query: query });
    return rows.map((s) => ({ value: s, label: s.name, hint: s.linked_to ? `Already linked to ${s.linked_to}` : [s.code, s.stock_class, s.stock_group].filter(Boolean).join(", ") }));
  };
  function addStock(s) {
    if (!s) return;
    if (draft.stock_items.some((x) => x.stock_item_id === s.id)) showToast("That stock item is already here.", "warning");
    else if (s.linked_to) showToast(`${s.name} is already linked to ${s.linked_to}.`, "warning");
    else draft.stock_items.push({ stock_item_id: s.id, part_id: s.part_id, is_purified: /\bsudhi\b|\bpurified\b/i.test(s.name), code: s.code, name: s.name, stock_class: s.stock_class, stock_group: s.stock_group, active: true });
    changed(true);
  }

  function regulationsTab() {
    const box = (r, i, key, label, type = "text") => field(label, `<input class="pr-input" type="${type}" ${place("regulations", i)} data-key="${key}" value="${esc(r[key])}"${off()} />`, type === "date" ? "" : "w-long");
    const isPast = (r) => !!r.effective_to && r.effective_to < today();
    const rows = draft.regulations.map((r, i) => [r, i]);
    const current = rows.filter(([r]) => !isPast(r));
    const past = rows.filter(([r]) => isPast(r));
    const card = ([r, i]) => {
      const law = S.lookup.regulations.find((x) => x.id === r.regulation_id);
      const status = law?.kind === "Conservation status";
      const ended = isPast(r);
      return `<section class="pr-card pr-block${ended ? " pr-ended" : ""}" aria-label="${esc(law?.short_name || "New regulation")}"><div class="pr-sec"><h3>${esc(law?.name || "Choose the regulation")}</h3>${ended ? '<span class="pr-pill pr-pill--neutral"><i aria-hidden="true"></i>Ended</span>' : ""}${remove("regulations", i, "Remove regulation")}</div>
        <div class="pr-fit"><div class="pr-form pr-form--law">${field("Regulation*", `<select class="pr-input" ${place("regulations", i)} data-key="regulation_id"${off()}>${options([["", "-"], ...S.lookup.regulations.map((x) => [x.id, x.short_name])], r.regulation_id)}</select>`)}
        ${field("Category", `<select class="pr-input" ${place("regulations", i)} data-key="category_id"${off()}>${options([["", "-"], ...(law?.categories || []).map((c) => [c.id, c.name])], r.category_id)}</select>`)}
        ${field("For", `<select class="pr-input" ${place("regulations", i)} data-key="part_id"${off()}>${partOptions(r.part_id, "Whole ingredient")}</select>`)}
        ${box(r, i, "effective_from", "In force from", "date")}${box(r, i, "effective_to", "Ended on", "date")}${box(r, i, "checked_on", "Last checked on", "date")}${box(r, i, "reference", "Reference")}${box(r, i, "note", "Note")}</div></div>
        ${status ? "" : `<div class="pr-sec"><h3>Restrictions</h3>${S.canEdit ? button("add-restriction", "plus", "Add restriction", { data: { at: i } }) : ""}</div>
        ${r.restrictions.length ? `<div class="pr-rows pr-rows--limits">${r.restrictions.map((x, j) => {
          const needed = ["Quota", "Allowed with conditions"].includes(x.effect) ? "Condition or quota*" : "Condition or quota";
          const pickOne = (key, label, values) => `<div class="pr-cell" data-label="${label}"><select class="pr-input" aria-label="${label}" ${place("regulations", i)} data-sub="${j}" data-key="${key}"${off()}>${options(values.map((v) => [v, v]), x[key])}</select></div>`;
          return `<div class="pr-row" role="group" aria-label="Restriction ${j + 1}">${pickOne("activity", "Activity", ACTIVITIES)}${pickOne("source", "Material", SOURCES)}${pickOne("effect", "Rule", EFFECTS)}
            <div class="pr-cell" data-label="${needed}"><input class="pr-input" aria-label="Condition or quota" placeholder="${needed}" ${place("regulations", i)} data-sub="${j}" data-key="condition" value="${esc(x.condition)}"${off()} /></div>${remove("regulations", i, "Remove restriction").replace("data-at", `data-sub="${j}" data-at`)}</div>`;
        }).join("")}</div>` : '<p class="pr-note">No restrictions entered.</p>'}`}</section>`;
    };
    return `<div class="pr-sec pr-sec--top"><h3>Regulations</h3>${info("What regulates this ingredient, such as CITES or the Wild Life Act, and what that restricts. When a rule changes, give the old entry an end date and add a new one, so the history stays.")}${S.canEdit && draft.regulations.length ? button("add-regulation", "plus", "Add regulation") : ""}</div>
      ${current.map(card).join("")}${!draft.regulations.length ? `<div class="pr-card">${emptyState("document", "No regulations entered", "CITES, the Wild Life Act, conservation status and the like.", S.canEdit ? button("add-regulation", "plus", "Add regulation", { primary: true }) : "")}</div>` : current.length ? "" : '<p class="pr-note">Nothing in force now.</p>'}
      ${past.length ? `<details class="pr-history"${historyOpen ? " open" : ""}><summary>History (${past.length})</summary>${past.map(card).join("")}</details>` : ""}`;
  }

  // ---- changes
  function onInput(el) {
    if (!draft || !S.canEdit || saving) return;
    const { ing, list, at, sub, key } = el.dataset;
    if (ing) { draft[ing] = el.value; changed(); return; }
    if (el.matches("[data-add-part]")) { if (el.value) { draft.part_ids.push(Number(el.value)); changed(true); main.querySelector("[data-add-part]")?.focus(); } return; }
    if (!list) return;
    const row = sub === undefined ? draft[list][at] : draft[list][at].restrictions[sub];
    if (key === "native") {
      row.roman = romanAfter(row.roman, row.native, el.value);
      main.querySelector(`[data-list="names"][data-at="${at}"][data-key="roman"]`).value = row.roman;
    }
    row[key] = el.type === "checkbox" ? el.checked : key.endsWith("_id") ? Number(el.value) || null : el.value;
    if (key === "regulation_id") { row.category_id = null; if (S.lookup.regulations.find((x) => x.id === row.regulation_id)?.kind === "Conservation status") row.restrictions = []; }
    if (list === "names" && key !== "roman" && key !== "native") settleMains(draft.names, key === "main" && el.checked ? row : null);
    const repaint = key === "regulation_id" || key === "effect" || (list === "names" && key !== "roman" && key !== "native");
    changed(repaint);
    if (repaint) main.querySelector(`[data-list="${list}"][data-at="${at}"]${sub === undefined ? "" : `[data-sub="${sub}"]`}[data-key="${key}"]`)?.focus();
  }

  async function save() {
    if (saving || !unsaved()) return;
    if (![draft.scientific_name, draft.chemical_name, draft.common_name, draft.trade_name].some((n) => n?.trim())) { showToast("Give a scientific, chemical, common or trade name.", "warning"); return; }
    if (draft.regulations.some((r) => !r.regulation_id)) { showToast("Choose the regulation, or remove the empty one.", "warning"); return; }
    const now = asText(draft);
    const isNew = !draft.id;
    const typingIn = document.activeElement?.dataset.ing;
    saving = true;
    $("prTab").inert = true;
    showState();
    try {
      // Two steps: when the second is refused, the first is kept and only the regulations stay unsaved.
      if (now.ingredient !== stored.ingredient) keep(await rpc("rpc_ingredient_save", { p_id: draft.id, p_row_version: draft.row_version, p_ingredient: ingredientPayload(draft) }), draft.regulations);
      if (now.regulations !== stored.regulations) keep(await rpc("rpc_ingredient_regulations_save", { p_id: draft.id, p_row_version: draft.row_version, p_regulations: regulationsPayload(draft) }));
      showToast("Saved.", "success");
    } catch (error) { fail(error); }
    saving = false;
    if (isNew && draft.id) history.replaceState(null, "", `#ingredient/${draft.id}/${tab}`);
    paint();
    if (typingIn) main.querySelector(`input[data-ing="${typingIn}"]`)?.focus();
  }
  /** Enter in a name adds the next one of the same language. */
  function onEnter(el) {
    const name = el.dataset.list === "names" && el.matches(".pr-input") && draft?.names[el.dataset.at];
    if (!name || !(name.roman?.trim() || name.native?.trim())) return false;
    acts["add-name"]({ dataset: { type: name.type } });
    return true;
  }
  function keep(row, regulationsHere = null) {
    const families = row.family && !S.lookup.families.includes(row.family) ? [...S.lookup.families, row.family].sort() : S.lookup.families;
    setLookup({ ...S.lookup, families, ingredients: [...S.lookup.ingredients.filter((i) => i.id !== row.id), row] });
    draft = structuredClone(S.lookup.byId.get(row.id));
    stored = asText(draft);
    if (regulationsHere) draft.regulations = regulationsHere;
  }

  /** typed: what was entered when the database refused it, so nothing has to be typed again. */
  async function editPart(id, typed = null) {
    const part = S.lookup.parts.find((p) => p.id === id) || {};
    const values = Object.fromEntries(PART_FIELDS.map(([key]) => [key, (typed || part)[key] ?? ""]));
    const yes = await openDialog({
      title: id ? part.name : "New part",
      body: `<div class="pr-form">${PART_FIELDS.map(([key, label]) => field(label, `<input class="pr-input" name="${key}" value="${esc(values[key])}"${off()} />`)).join("")}</div>`,
      foot: S.canEdit ? dialogFoot("Save") : "",
      ready: (d) => d.addEventListener("input", ({ target }) => {
        if (target.name === "malayalam_native") d.querySelector('[name="malayalam_roman"]').value = values.malayalam_roman = romanAfter(values.malayalam_roman, values.malayalam_native, target.value).replace(/(?<=.)\p{L}/gu, (c) => c.toLowerCase());
        values[target.name] = target.value;
      }),
    });
    if (yes !== "yes") return;
    try {
      await rpc("rpc_officinal_part_save", { p_id: id ?? null, p_part: values });
      setLookup(await rpc("rpc_product_recipe_lookup"));
      showToast("Saved.", "success");
    } catch (error) { fail(error); await editPart(id, values); return; }
    if (location.hash === "#parts") go("#parts", id && `[data-part="${id}"]`);
  }

  const acts = {
    "new-ingredient": () => go("#ingredient/new"),
    "new-part": () => void editPart(null),
    "close-ingredient": () => go("#ingredients"),
    "save-ingredient": () => void save(),
    "previous-ingredient": () => step("previous"),
    "next-ingredient": () => step("next"),
    "add-name": (el) => { draft.names.push({ id: null, type: el.dataset.type, part_id: null, roman: "", native: "", main: false }); settleMains(draft.names); changed(true); main.querySelector(`[data-list="names"][data-at="${draft.names.length - 1}"]`)?.focus(); },
    "add-regulation": () => { draft.regulations.unshift({ id: null, regulation_id: null, category_id: null, part_id: null, restrictions: [] }); changed(true); main.querySelector('select[data-key="regulation_id"]')?.focus(); },
    "add-restriction": (el) => { draft.regulations[el.dataset.at].restrictions.push({ activity: "Export", source: "Any", effect: "Banned", condition: "" }); changed(true); main.querySelectorAll(`select[data-list="regulations"][data-at="${el.dataset.at}"][data-key="activity"]`).item(draft.regulations[el.dataset.at].restrictions.length - 1)?.focus(); },
    "remove-part": (el) => {
      const id = Number(el.dataset.id);
      const uses = partUses(draft, id);
      if (uses) { showToast(`${partName(id)} is still used here by ${uses}. Change those first.`, "warning"); return; }
      draft.part_ids = draft.part_ids.filter((p) => p !== id);
      changed(true);
    },
    "remove-row": (el) => {
      const { list, at, sub } = el.dataset;
      (sub === undefined ? draft[list] : draft[list][at].restrictions).splice(Number(sub ?? at), 1);
      if (list === "names") settleMains(draft.names);
      changed(true);
    },
  };
  main.addEventListener("toggle", (event) => { if (event.target.matches(".pr-history")) historyOpen = event.target.open; }, true);
  return { open, canLeave, unsaved, save, input: onInput, enter: onEnter, editPart, acts };
}
