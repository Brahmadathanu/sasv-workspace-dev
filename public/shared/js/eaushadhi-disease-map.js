// Disease / condition -> one specific action -> condition group -> body system, and action -> one portal heading.
// What Product Details fills from, and the pop-ups that edit it. Reads and writes go through database functions only.
import { searchableSelect, suggestInput } from "./eaushadhi-details-enhance.js";

export const splitTerms = (text) => String(text || "").split(/[,;\n]+/).map((t) => t.trim()).filter(Boolean);
export const exactKey = (text) => String(text || "").trim().toLowerCase();
export const looseKey = (text) => exactKey(String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, ""));

async function call(client, fn, args) {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw error;
  return data || [];
}

/** Pure: one row per disease as the screens use it. `checked` means it can fill a product. */
export function buildDiseaseRows(records = []) {
  return records
    .filter((r) => String(r.disease || "").trim())
    .map((r) => ({
      id: r.indication_id,
      name: String(r.disease).trim(),
      meaning: String(r.meaning || "").trim(),
      actionId: r.action_id ?? null,
      action: r.action_name || "",
      group: r.group_name || "",
      system: r.system_name || "",
      heading: r.portal_heading || "",
      specify: r.portal_specify || "",
      checked: Boolean(r.action_id && r.portal_heading),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function loadDiseaseMap(client) {
  return buildDiseaseRows(await call(client, "rpc_eaushadhi_disease_classification"));
}

export function loadActionList(client) {
  return call(client, "rpc_eaushadhi_action_list");
}

/** Condition groups with their body system. Until the group list function exists, only groups already in use show. */
export async function loadGroupList(client, actions = []) {
  const { data, error } = await client.rpc("rpc_eaushadhi_group_list");
  if (!error && data) return data;
  if (error && !isMissingFunction(error)) throw error;
  const groups = new Map();
  for (const a of actions) {
    groups.set(String(a.group_id), { group_id: a.group_id, group_name: a.group_name, system_id: a.system_id, system_name: a.system_name });
  }
  return [...groups.values()].sort((a, b) => a.system_name.localeCompare(b.system_name) || a.group_name.localeCompare(b.group_name));
}

/** Pure: the portal headings the chosen diseases lead to, disease by disease, and the diseases with no action. */
export function deriveActions(diseasesText, rows) {
  const exact = new Map();
  const loose = new Map();
  for (const row of rows || []) {
    for (const [map, key] of [[exact, exactKey(row.name)], [loose, looseKey(row.name)]]) {
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(row);
    }
  }
  const actions = new Set();
  const specify = new Set();
  const unmapped = [];
  const details = [];
  for (const term of splitTerms(diseasesText)) {
    const found = exact.get(exactKey(term)) || loose.get(looseKey(term)) || [];
    const row = found.find((r) => r.checked);
    if (!row) {
      unmapped.push(term);
      details.push({ term, action: "", heading: "" });
      continue;
    }
    actions.add(row.heading);
    if (row.specify) specify.add(row.specify);
    details.push({ term, action: row.action, heading: row.heading });
  }
  const sorted = (set) => [...set].sort((a, b) => a.localeCompare(b));
  return { actions: sorted(actions), specify: sorted(specify), unmapped, details };
}

const isMissingFunction = (error) => error?.code === "PGRST202" || /could not find the function/i.test(error?.message || "");

export function saveErrorText(error) {
  if (isMissingFunction(error)) return "Saving needs a database update that has not been applied yet.";
  return error?.message || "Could not be saved.";
}

const node = (tag, className, text) => {
  const out = document.createElement(tag);
  if (className) out.className = className;
  if (text != null) out.textContent = text;
  return out;
};

let fieldSeq = 0;
function field(body, label, control) {
  const wrap = node("div", "form-field ea-entry-field");
  control.id = `eaEntry${(fieldSeq += 1)}`;
  const caption = node("label", "", label);
  caption.htmlFor = control.id;
  wrap.append(caption, control);
  body.append(wrap);
  return control;
}

function textInput(value = "", placeholder = "") {
  const input = node("input", "sasv-control");
  input.type = "text";
  input.value = value;
  input.placeholder = placeholder;
  input.autocomplete = "off";
  return input;
}

/** A single type-to-search box that only accepts a value from the list. options: [value, label, hint?] */
function choiceField(body, label, options, value = "") {
  const select = node("select", "sasv-control");
  select.append(new Option("", ""));
  for (const [optionValue, text, hint] of options) {
    const option = new Option(text, String(optionValue));
    if (hint) option.dataset.hint = hint;
    select.append(option);
  }
  select.value = String(value ?? "");
  field(body, label, select);
  searchableSelect(select);
  return select;
}

/** The values that follow from a choice, shown read-only. */
function summary(body) {
  const list = node("dl", "ea-entry-summary");
  body.append(list);
  return (rows) => list.replaceChildren(...rows.flatMap(([term, value]) => [node("dt", "", term), node("dd", "", value || "-")]));
}

/**
 * The pop-up shell. build(body) adds the fields and returns submit(), which returns either
 * { problem } or { fn, args, result }. Resolves with result once saved, or null if cancelled.
 */
function openForm({ client, title, saveLabel, build }) {
  return new Promise((resolve) => {
    const dialog = node("dialog", "ea-entry-modal ea-disease-modal");
    const form = node("form", "ea-entry-card");
    form.method = "dialog";
    form.noValidate = true;
    const head = node("header", "ea-entry-head");
    const heading = node("h2", "", title);
    heading.id = "diseaseDialogTitle";
    dialog.setAttribute("aria-labelledby", heading.id);
    const close = node("button", "eap-icon-btn", "\u2715");
    close.type = "button";
    close.title = "Close";
    close.setAttribute("aria-label", "Close");
    head.append(heading, close);
    const body = node("div", "ea-entry-body");
    const problem = node("p", "ea-fact ea-fact--warn ea-disease-problem");
    problem.setAttribute("role", "alert");
    const foot = node("footer", "ea-entry-foot");
    const cancel = node("button", "icon-btn with-label ea-btn", "Cancel");
    cancel.type = "button";
    const save = node("button", "icon-btn with-label primary ea-btn ea-btn--primary", saveLabel);
    save.type = "submit";
    foot.append(problem, cancel, save);
    form.append(head, body, foot);
    dialog.append(form);
    const submit = build(body);

    let saved = null;
    close.addEventListener("click", () => dialog.close());
    cancel.addEventListener("click", () => dialog.close());
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const next = submit();
      problem.textContent = next.problem || "";
      if (next.problem) return;
      save.disabled = true;
      const { error } = await client.rpc(next.fn, next.args);
      save.disabled = false;
      if (error) {
        problem.textContent = saveErrorText(error);
        return;
      }
      saved = next.result;
      dialog.close();
    });
    dialog.addEventListener("close", () => {
      dialog.remove();
      resolve(saved);
    }, { once: true });
    document.body.append(dialog);
    dialog.showModal();
    body.querySelector("input")?.focus();
  });
}

/** Add or change one disease: only the action is chosen. Resolves with the saved name. */
export function openDiseaseDialog({ client, row = null, name = "", actions = [] }) {
  return openForm({
    client,
    title: row ? "Edit disease / condition" : "Add disease / condition",
    saveLabel: row ? "Save" : "Add",
    build(body) {
      const nameInput = field(body, "Name", textInput(row?.name || name));
      const meaningInput = field(body, "Meaning in English", textInput(row?.meaning));
      const action = choiceField(body, "Specific action",
        actions.map((a) => [a.action_id, a.action_name, `${a.system_name} / ${a.group_name}`]), row?.actionId);
      const show = summary(body);
      const paint = () => {
        const a = actions.find((x) => String(x.action_id) === action.value);
        show([["Condition group", a?.group_name], ["Body system", a?.system_name], ["Portal heading", a?.portal_heading]]);
      };
      action.addEventListener("change", paint);
      paint();
      return () => {
        const typed = nameInput.value.trim();
        const problem = !typed ? "Type a name." : /[,;]/.test(typed) ? "A name cannot contain a comma or semicolon." : !action.value ? "Choose an action." : "";
        if (problem) return { problem };
        return {
          fn: "rpc_eaushadhi_disease_map_save",
          args: { p_indication_id: row?.id ?? null, p_name: typed, p_meaning: meaningInput.value.trim(), p_action_id: Number(action.value) },
          result: typed,
        };
      };
    },
  });
}

/** Add or change one specific action: its condition group and portal heading. */
export function openActionDialog({ client, row = null, name = "", groups = [], headings = [] }) {
  return openForm({
    client,
    title: row ? "Edit action" : "Add action",
    saveLabel: row ? "Save" : "Add",
    build(body) {
      const nameInput = field(body, "Name", textInput(row?.action_name || name));
      const group = choiceField(body, "Condition group", groups.map((g) => [g.group_id, g.group_name, g.system_name]), row?.group_id);
      const show = summary(body);
      const paint = () => show([["Body system", groups.find((x) => String(x.group_id) === group.value)?.system_name]]);
      group.addEventListener("change", paint);
      paint();
      const heading = choiceField(body, "Portal heading", headings.map((h) => [h.term_id, h.label]), row?.portal_term_id);
      return () => {
        const typed = nameInput.value.trim();
        const problem = !typed ? "Type a name." : !group.value ? "Choose a condition group." : !heading.value ? "Choose a portal heading." : "";
        if (problem) return { problem };
        return {
          fn: "rpc_eaushadhi_action_save",
          args: { p_action_id: row?.action_id ?? null, p_name: typed, p_group_id: Number(group.value), p_portal_term_id: Number(heading.value) },
          result: typed,
        };
      };
    },
  });
}

/** Add a condition group under an existing or new body system. */
export function openGroupDialog({ client, name = "", systems = [] }) {
  return openForm({
    client,
    title: "Add condition group",
    saveLabel: "Add",
    build(body) {
      const group = field(body, "Condition group", textInput(name));
      const system = field(body, "Body system", textInput());
      suggestInput(system, systems);
      system.placeholder = "Choose one, or type a new name";
      return () => {
        if (!system.value.trim() || !group.value.trim()) return { problem: "Give both a condition group and a body system." };
        return {
          fn: "rpc_eaushadhi_condition_group_add",
          args: { p_system_name: system.value.trim(), p_group_name: group.value.trim() },
          result: group.value.trim(),
        };
      };
    },
  });
}
