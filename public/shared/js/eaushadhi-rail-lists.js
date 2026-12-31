// The "Diseases & Actions" and "Product List" left-rail tabs, laid out like Reference Books.
import { esc, pill } from "./eaushadhi-programme-dom.js";
import { exactKey, loadActionList, loadGroupList, looseKey, openActionDialog, openDiseaseDialog, openGroupDialog, saveErrorText } from "./eaushadhi-disease-map.js";

const $ = (id) => document.getElementById(id);
const cells = (n, text) => `<tr><td colspan="${n}" class="empty-state">${esc(text)}</td></tr>`;

const VIEWS = {
  diseases: {
    label: "Diseases",
    noun: "disease or condition",
    head: ["No.", "Disease / condition", "Meaning", "Specific action", "Body system / group", "Portal heading"],
    search: "Search disease or action",
    filters: ["system", "action"],
  },
  actions: {
    label: "Actions",
    noun: "action",
    head: ["No.", "Specific action", "Body system", "Condition group", "Portal heading", "Diseases"],
    search: "Search action",
    filters: ["system"],
  },
  groups: {
    label: "Groups",
    noun: "condition group",
    head: ["No.", "Condition group", "Body system", "Actions"],
    search: "Search group or body system",
    filters: ["system"],
  },
  medicines: {
    label: "Find medicines",
    head: ["No.", "Medicine", "Matches"],
    search: "Search medicine",
    filters: ["system", "group", "disease"],
  },
};

const NO_FILTERS = Object.freeze({ system: "", action: "", group: "", disease: "" });
const FILTER_LABELS = { system: "Body system", action: "Action", group: "Condition group", disease: "Disease" };

export function createDiseaseTab({ client, loadMap, headingOptions, canEdit, onChanged }) {
  const state = { view: "diseases", rows: [], actions: [], groups: [], medicines: null, search: "", ...NO_FILTERS, loading: false, error: "", run: 0 };
  let wired = false;

  const has = (text) => !state.search || looseKey(text).includes(looseKey(state.search));
  const unique = (list) => [...new Set(list.filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const editable = () => canEdit() && (state.view === "diseases" || state.view === "actions");
  const name = (value) => (editable()
    ? `<button type="button" class="eap-product-link"><span class="eap-product-name">${esc(value)}</span></button>`
    : `<span class="eap-product-name">${esc(value)}</span>`);
  const passes = (e) => (!state.system || e.system === state.system) && (state.action !== "none" || e.tone === "warning");

  function entries() {
    if (state.view === "diseases") {
      return state.rows.map((r) => ({ key: r.id, system: r.system, tone: r.action ? "neutral" : "warning",
        text: `${r.name} ${r.meaning} ${r.action} ${r.group} ${r.system} ${r.heading}`,
        cells: [name(r.name), esc(r.meaning || "-"), r.action ? esc(r.action) : pill("No action", "warn"),
          esc(r.action ? `${r.system} / ${r.group}` : "-"), esc(r.heading || "-")] }));
    }
    if (state.view === "actions") {
      return state.actions.map((a) => ({ key: a.action_id, system: a.system_name, tone: "neutral",
        text: `${a.action_name} ${a.group_name} ${a.system_name} ${a.portal_heading}`,
        cells: [name(a.action_name), esc(a.system_name), esc(a.group_name), esc(a.portal_heading || "-"), esc(a.diseases)] }));
    }
    if (state.view === "groups") {
      return state.groups.map((g) => ({ key: g.group_id, system: g.system_name, tone: "neutral",
        text: `${g.group_name} ${g.system_name}`,
        cells: [name(g.group_name), esc(g.system_name), esc(state.actions.filter((a) => String(a.group_id) === String(g.group_id)).length)] }));
    }
    return (state.medicines || []).map((m) => ({ key: m.product_id, system: state.system, tone: "neutral",
      text: `${m.product_name} ${m.matched_diseases}`, cells: [name(m.product_name), esc(m.matched_diseases)] }));
  }

  /** [value, label] pairs for one filter. */
  function choices(key) {
    if (key === "system") return unique(state.groups.map((g) => g.system_name)).map((s) => [s, s]);
    if (key === "action") return [["none", "No action"]];
    const inSystem = (value) => !state.system || value === state.system;
    if (key === "group") return state.groups.filter((g) => inSystem(g.system_name)).map((g) => [String(g.group_id), g.group_name]);
    const group = state.groups.find((g) => String(g.group_id) === state.group)?.group_name;
    return state.rows.filter((r) => inSystem(r.system) && (!group || r.group === group)).map((r) => [String(r.id), r.name]);
  }

  function paintFilters() {
    const keys = VIEWS[state.view].filters;
    for (const field of $("diseaseMapFilterMenu").querySelectorAll("[data-map-filter]")) {
      const key = field.dataset.mapFilter;
      field.closest("label").hidden = !keys.includes(key);
      if (!keys.includes(key)) continue;
      field.replaceChildren(new Option("Any", ""), ...choices(key).map(([v, l]) => new Option(l, v)));
      field.value = state[key];
    }
    const chips = keys.filter((k) => state[k]).map((k) => [k, `${FILTER_LABELS[k]}: ${choices(k).find(([v]) => v === state[k])?.[1] || state[k]}`]);
    const count = $("diseaseMapFilterCount");
    count.textContent = String(chips.length);
    count.hidden = !chips.length;
    $("diseaseMapChips").innerHTML = chips.map(([key, label]) => `<button type="button" class="eap-chip" data-map-chip="${key}" aria-label="Remove filter: ${esc(label)}">${esc(label)} <span aria-hidden="true">\u2715</span></button>`).join("")
      + (chips.length ? '<button type="button" class="eap-link" data-map-chip="">Clear all</button>' : "");
  }

  const chosen = () => VIEWS[state.view].filters.some((k) => state[k]);
  const canAdd = () => canEdit() && state.view !== "medicines" && state.search.trim() && !state.loading && !state.error;

  function emptyRow(columns) {
    if (state.loading) return cells(columns, "Loading...");
    if (state.view === "medicines" && !chosen()) {
      return `<tr><td colspan="${columns}" class="empty-state">Choose what to look for. <button type="button" class="eap-link" data-open-filters>Open filters</button></td></tr>`;
    }
    if (!canAdd()) return cells(columns, state.error || "Nothing matches.");
    const typed = state.search.trim();
    return `<tr><td colspan="${columns}" class="empty-state">No match for "${esc(typed)}". <button type="button" class="eap-btn ea-add-new" data-add-new>Add "${esc(typed)}" as a new ${esc(VIEWS[state.view].noun)}</button></td></tr>`;
  }

  function render() {
    const view = VIEWS[state.view];
    const all = entries();
    const rows = all.filter((e) => has(e.text) && (state.view === "medicines" || passes(e)));
    const count = $("diseaseMapCount");
    count.textContent = state.loading ? "Loading..." : state.error || `${rows.length} of ${all.length}`;
    count.classList.toggle("is-failed", Boolean(state.error));
    $("diseaseMapSearch").placeholder = view.search;
    $("diseaseMapHead").innerHTML = `<tr>${view.head.map((h, i) => `<th scope="col"${i ? "" : ' class="eap-col-id"'}>${h}</th>`).join("")}</tr>`;
    for (const tab of $("diseaseMapViews").querySelectorAll("[data-view]")) tab.setAttribute("aria-selected", String(tab.dataset.view === state.view));
    $("diseaseMapViewSelect").value = state.view;
    $("diseaseMapRows").closest("table").classList.toggle("is-readonly", !editable());
    paintFilters();
    $("diseaseMapRows").innerHTML = rows.length ? rows.map((e, index) => `<tr class="eap-row" data-key="${esc(e.key)}" data-tone="${e.tone}">
        <td class="eap-col-id" data-label="No."><span class="eap-id">${index + 1}</span></td>
        <th scope="row" data-label="Product">${e.cells[0]}</th>
        ${e.cells.slice(1).map((cell, i) => `<td data-label="${esc(view.head[i + 2])}"${cell === "-" ? " data-empty" : ""}>${cell}</td>`).join("")}
      </tr>`).join("") : emptyRow(view.head.length);
  }

  async function load() {
    state.loading = true;
    state.error = "";
    render();
    try {
      state.rows = await loadMap({ force: true });
      state.actions = await loadActionList(client);
      state.groups = await loadGroupList(client, state.actions);
    } catch (error) {
      console.error("[eaushadhi] disease mapping unavailable", error);
      state.error = "The list could not be loaded.";
    }
    state.loading = false;
    render();
  }

  async function search() {
    const run = ++state.run;
    state.medicines = null;
    state.error = "";
    state.loading = chosen();
    render();
    if (!chosen()) return;
    const system = state.groups.find((g) => g.system_name === state.system)?.system_id;
    const { data, error } = await client.rpc("rpc_eaushadhi_medicines_by_classification", {
      p_system_id: system ?? null,
      p_group_id: state.group ? Number(state.group) : null,
      p_indication_id: state.disease ? Number(state.disease) : null,
    });
    if (run !== state.run) return;
    state.loading = false;
    if (error) {
      console.error("[eaushadhi] medicine search failed", error);
      state.error = "The search did not work.";
    }
    state.medicines = data || [];
    render();
  }

  async function saved(result) {
    if (!result) return;
    state.search = $("diseaseMapSearch").value = "";
    onChanged?.();
    await load();
  }

  async function edit(key, typed = "") {
    if (!canEdit()) return;
    if (state.view === "diseases") {
      const row = key == null ? null : state.rows.find((r) => String(r.id) === key);
      await saved(await openDiseaseDialog({ client, row, name: typed, actions: state.actions }));
    } else if (state.view === "actions") {
      const row = key == null ? null : state.actions.find((a) => String(a.action_id) === key);
      let headings;
      try {
        headings = await headingOptions();
      } catch (error) {
        console.error("[eaushadhi] portal headings unavailable", error);
        state.error = "The portal headings could not be loaded.";
        return render();
      }
      await saved(await openActionDialog({ client, row, name: typed, groups: state.groups, headings }));
    } else if (state.view === "groups" && key == null) {
      await saved(await openGroupDialog({ client, name: typed, systems: unique(state.groups.map((g) => g.system_name)) }));
    }
  }

  function setView(view) {
    if (!VIEWS[view] || view === state.view) return;
    Object.assign(state, NO_FILTERS, { view, search: "", medicines: null, error: "", loading: false });
    state.run += 1;
    $("diseaseMapSearch").value = "";
    closeFilters();
    render();
  }

  function setFilter(key, value) {
    state[key] = value;
    if (state.view !== "medicines") return render();
    if (key === "system") state.group = state.disease = "";
    if (key === "group") state.disease = "";
    return void search();
  }

  function clearFilters(key) {
    for (const name_ of key ? [key] : VIEWS[state.view].filters) state[name_] = "";
    if (state.view === "medicines") void search();
    else render();
  }

  function closeFilters({ restoreFocus = false } = {}) {
    $("diseaseMapFilterMenu").hidden = true;
    $("diseaseMapFilterBtn").setAttribute("aria-expanded", "false");
    if (restoreFocus) $("diseaseMapFilterBtn").focus();
  }

  function openFilters() {
    const panel = $("diseaseMapFilterMenu");
    panel.hidden = false;
    panel.classList.toggle("is-sheet", window.matchMedia("(max-width: 640px)").matches);
    $("diseaseMapFilterBtn").setAttribute("aria-expanded", "true");
    panel.querySelector("label:not([hidden]) select")?.focus({ preventScroll: true });
  }

  function wire() {
    if (wired) return;
    wired = true;
    $("diseaseMapViews").addEventListener("click", (event) => setView(event.target.closest("[data-view]")?.dataset.view));
    $("diseaseMapViewSelect").addEventListener("change", (event) => setView(event.target.value));
    $("diseaseMapSearch").addEventListener("input", (event) => { state.search = event.target.value; render(); });
    $("diseaseMapSearch").addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      const add = $("diseaseMapRows").querySelector("[data-add-new]");
      if (add) add.click();
    });
    $("diseaseMapFilterBtn").addEventListener("click", () => ($("diseaseMapFilterMenu").hidden ? openFilters() : closeFilters()));
    $("diseaseMapFilterMenu").addEventListener("change", (event) => {
      const field = event.target.closest("[data-map-filter]");
      if (field) setFilter(field.dataset.mapFilter, field.value);
    });
    $("diseaseMapFilterMenu").addEventListener("click", (event) => {
      if (event.target.closest("[data-map-filter-close]")) closeFilters({ restoreFocus: true });
      if (event.target.closest("[data-map-filter-clear]")) clearFilters("");
    });
    $("diseaseMapChips").addEventListener("click", (event) => {
      const chip = event.target.closest("[data-map-chip]");
      if (chip) clearFilters(chip.dataset.mapChip);
    });
    document.addEventListener("click", (event) => {
      if ($("diseaseMapFilterMenu").hidden || event.target.closest?.(".ea-map-filter, [data-open-filters]")) return;
      closeFilters();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !$("diseaseMapFilterMenu").hidden) {
        event.preventDefault();
        closeFilters({ restoreFocus: true });
      }
    });
    $("diseaseMapRows").addEventListener("click", (event) => {
      if (event.target.closest("[data-open-filters]")) return openFilters();
      if (event.target.closest("[data-add-new]")) return void edit(null, state.search.trim());
      const row = event.target.closest("[data-key]");
      if (row && editable()) void edit(row.dataset.key);
      return undefined;
    });
  }

  return { open: async () => { wire(); await load(); $("diseaseMapSearch").focus(); } };
}

export function createProductListTab({ client, canEdit, confirm, notify, onAdded }) {
  const state = { rows: [], search: "", loading: false, error: "" };
  let wired = false;

  function render() {
    const needle = exactKey(state.search);
    $("productListRows").closest("table").classList.toggle("is-readonly", !canEdit());
    const rows = state.rows.filter((row) => !needle || exactKey(`${row.product_name} ${row.group_name || ""}`).includes(needle));
    const count = $("productListCount");
    count.textContent = state.loading ? "Loading..." : state.error ? "" : `${rows.length} of ${state.rows.length}`;
    $("productListRows").innerHTML = rows.length ? rows.map((row, index) => `<tr class="eap-row" data-product="${esc(row.product_id)}">
        <td class="eap-col-id" data-label="No."><span class="eap-id">${index + 1}</span></td>
        <th scope="row" data-label="Product">${canEdit() ? `<button type="button" class="eap-product-link" aria-label="Add ${esc(row.product_name)} to the e-Aushadhi list"><span class="eap-product-name">${esc(row.product_name)}</span></button>` : `<span class="eap-product-name">${esc(row.product_name)}</span>`}</th>
        <td data-label="Sub-category">${esc(row.subcategory_name || "-")}</td>
        <td data-label="Group">${esc(row.group_name || "-")}</td>
      </tr>`).join("") : cells(4, state.loading ? "Loading..." : state.error || (state.rows.length ? "No products match." : "Every Classical and Proprietary product is already in the list."));
  }

  async function load() {
    state.loading = true;
    state.error = "";
    render();
    const { data, error } = await client.rpc("rpc_eaushadhi_product_list_candidates");
    state.loading = false;
    if (error) {
      console.error("[eaushadhi] product list unavailable", error);
      state.error = /could not find the function/i.test(error.message || "") ? "This list needs a database update that has not been applied yet." : "The list could not be loaded.";
    }
    state.rows = data || [];
    render();
  }

  async function add(row) {
    if (!(await confirm(`Add ${row.product_name} to the e-Aushadhi list?`))) return;
    const { error } = await client.rpc("rpc_eaushadhi_product_list_add", { p_product_id: row.product_id });
    if (error) return notify(saveErrorText(error), "error");
    notify(`${row.product_name} added.`, "success");
    onAdded?.();
    await load();
  }

  function wire() {
    if (wired) return;
    wired = true;
    $("productListSearch").addEventListener("input", (event) => { state.search = event.target.value; render(); });
    $("productListRows").addEventListener("click", (event) => {
      const id = event.target.closest("[data-product]")?.dataset.product;
      const row = state.rows.find((r) => String(r.product_id) === id);
      if (row && canEdit()) void add(row);
    });
  }

  return { open: async () => { wire(); await load(); $("productListSearch").focus(); } };
}
