// Classification masters inside the Debtor KYC workspace. Only the operations the canonical server contract (ei_debtor_master_set) supports
// are offered: States/UTs change availability only; Districts, Areas, Godown-district coverage and Debtor types can be created and edited;
// Regions and Godowns are reference lists that the contract does not let anyone edit, and are labelled as such.
// Rendering follows rights.master ({view, edit}) and rights.audit; the server enforces every write.
import { esc, glyph, badge, stateBox, fieldInput, fieldSelect, reasonField, askDiscard } from "./debtor-kyc-ui.js?v=20261215-kyc10";
const REASON_MASTER = "Classification master maintenance";
import { debtorError } from "./ei-debtor-contract.js?kyc=4";
import { mountHistory, MASTER_AUDIT } from "./debtor-kyc-audit.js?v=20261215-kyc10";

const ROW_CAP = 150;
export const MASTER_KINDS = Object.freeze([
  { kind: "region", label: "Regions", list: "regions", editable: false, note: "Reference list. The canonical contract does not allow regions to be created or edited." },
  { kind: "godown", label: "Godowns", list: "godowns", editable: false, note: "Reference list. The canonical contract does not allow godowns to be created or edited." },
  { kind: "state", label: "States / UT", list: "states", editable: true, create: false, note: "The State / UT catalogue is fixed. Authorised users can change availability only; Kerala must stay active." },
  { kind: "district", label: "Districts", list: "districts", editable: true, create: true, note: "A district belongs to one Region and State / UT. Name and availability can be changed; the parents cannot." },
  { kind: "coverage", label: "Godown–district coverage", list: "coverage", editable: true, create: true, note: "Which godown serves which district. Only districts of the godown’s Region can be linked." },
  { kind: "area", label: "Areas", list: "areas", editable: true, create: true, note: "An area belongs to one district. Name and availability can be changed." },
  { kind: "type", label: "Debtor types", list: "types", editable: true, create: true, note: "The code is permanent; name, definition and availability can be changed." },
]);
const byKind = Object.fromEntries(MASTER_KINDS.map((k) => [k.kind, k]));

export function mountMasters(host, ctx) {
  const { read, rights, getLookups, reloadLookups, onChange, toast } = ctx;
  const canEdit = !!rights.master?.edit, canAudit = !!rights.audit?.view;
  let kind = ctx.initialKind && byKind[ctx.initialKind] ? ctx.initialKind : "district";
  let query = "", status = "all", parentFilter = "", selected = null, mode = "idle", cap = ROW_CAP, historyOn = false, history = null, gone = false, snap = "", drawerOpen = false;
  const L = () => getLookups() || {};
  const name = (list, id, field) => (L()[list] || []).find((row) => String(row.id) === String(id))?.[field] ?? (id == null ? "—" : `#${id}`);
  const rowsOf = () => L()[byKind[kind].list] || [];
  const keyOf = (row) => kind === "coverage" ? `${row.godown_id}:${row.district_id}` : String(row.id);
  const active = (row) => row.is_active !== false;

  // Columns per kind: [header, text(row)]
  const COLUMNS = {
    region: [["Code", (r) => r.code], ["Region", (r) => r.name]],
    godown: [["Godown", (r) => r.name], ["Region", (r) => name("regions", r.region_id, "name")]],
    state: [["State / UT", (r) => r.state_name], ["Kind", (r) => r.state_kind === "UNION_TERRITORY" ? "Union Territory" : "State"], ["Region", (r) => name("regions", r.region_id, "name")]],
    district: [["District", (r) => r.district_name], ["State / UT", (r) => r.state_name || name("states", r.state_id, "state_name")], ["Region", (r) => name("regions", r.region_id, "name")]],
    coverage: [["Godown", (r) => name("godowns", r.godown_id, "name")], ["District", (r) => name("districts", r.district_id, "district_name")]],
    area: [["Area", (r) => r.area_name], ["District", (r) => name("districts", r.district_id, "district_name")]],
    type: [["Code", (r) => r.code], ["Name", (r) => r.name], ["Definition", (r) => r.definition || ""]],
  };
  const parentOptions = () => ({
    district: [["state_id", "All States / UTs", (L().states || []).map((s) => [s.id, s.state_name])]],
    area: [["district_id", "All districts", (L().districts || []).map((d) => [d.id, d.district_name])]],
    coverage: [["godown_id", "All godowns", (L().godowns || []).map((g) => [g.id, g.name])]],
    state: [["region_id", "All regions", (L().regions || []).map((r) => [r.id, r.name])]],
    godown: [["region_id", "All regions", (L().regions || []).map((r) => [r.id, r.name])]],
  })[kind];

  const visibleRows = () => {
    const def = byKind[kind], q = query.trim().toLowerCase(), cols = COLUMNS[kind];
    const pf = parentOptions()?.[0];
    return rowsOf().filter((row) => (!def.editable || status === "all" || (status === "active") === active(row))
      && (!pf || !parentFilter || String(row[pf[0]]) === String(parentFilter))
      && (!q || cols.some(([, get]) => String(get(row) ?? "").toLowerCase().includes(q))));
  };

  function renderShell() {
    host.innerHTML = `<div class="kyc-masters" data-view="${mode === "idle" ? "list" : "panel"}">
      <nav class="kyc-mnav" aria-label="Classification masters"><span class="kyc-subpick"><select name="mkind" aria-label="Master list">${MASTER_KINDS.map((k) => `<option value="${k.kind}" ${k.kind === kind ? "selected" : ""}>${esc(k.label)}</option>`).join("")}</select>${glyph("chevron", 16)}</span>${MASTER_KINDS.map((k) => `<button type="button" data-kind="${k.kind}" aria-current="${k.kind === kind}">${esc(k.label)}${k.editable ? "" : `<i class="kyc-ro" title="Reference only">${glyph("lock", 12)}</i>`}</button>`).join("")}</nav>
      <section class="kyc-mlist" aria-label="${esc(byKind[kind].label)}"><div data-mhead></div><div class="kyc-tablewrap" data-mtable></div></section>
      <aside class="kyc-mpanel" aria-label="Master record" data-mpanel></aside></div>`;
    renderList(); renderPanel();
  }

  function renderList() {
    const def = byKind[kind], pf = parentOptions()?.[0];
    const rows = visibleRows();
    const head = host.querySelector("[data-mhead]");
    const nActive = (pf && parentFilter ? 1 : 0) + (def.editable && status !== "all" ? 1 : 0);
    const fld = (name, label, options, value) => `<label class="kyc-fld">${esc(label)}<select name="${name}">${options.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(value) ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`;
    const hasFilters = !!pf || def.editable;
    head.innerHTML = `<div class="kyc-mbar kyc-toolbar">
      ${hasFilters ? `<div class="kyc-filters"><button type="button" class="kyc-ctl kyc-ctl-sq kyc-filter-btn" data-mdrawer aria-haspopup="dialog" aria-expanded="${drawerOpen}" aria-label="Filters" title="Filters">${glyph("filter")}<b class="kyc-count" ${nActive ? "" : "hidden"}>${nActive}</b></button>
        <aside class="kyc-drawer" role="dialog" aria-label="${esc(def.label)} filters" ${drawerOpen ? "" : "hidden"}><header class="kyc-drawer-head"><span class="kyc-drawer-title">Filters</span><button type="button" class="kyc-ctl kyc-ctl-sq kyc-ctl-close" data-mdrawer-close aria-label="Close filters" title="Close">${glyph("close", 14)}</button></header>
          <div class="kyc-drawer-body">${pf ? `<section class="kyc-fsec"><div class="kyc-ftitle">Belongs to</div><div class="kyc-fs">${fld("mparent", pf[1].replace(/^All /, "").replace(/^./, (c) => c.toUpperCase()), [["", pf[1]], ...pf[2]], parentFilter)}</div></section>` : ""}
          ${def.editable ? `<section class="kyc-fsec"><div class="kyc-ftitle">Availability</div><div class="kyc-fs">${fld("mstatus", "Availability", [["all", "All"], ["active", "Active"], ["inactive", "Inactive"]], status)}</div></section>` : ""}</div>
          <footer class="kyc-drawer-foot"><button type="button" class="kyc-ctl" data-mreset>Reset</button><span class="kyc-meta">${rows.length} of ${rowsOf().length}</span><button type="button" class="kyc-ctl kyc-primary" data-mdrawer-close>Done</button></footer></aside></div>` : ""}
      <div class="kyc-search"><span class="kyc-search-ico" aria-hidden="true">${glyph("search", 14)}</span><input type="search" name="mq" aria-label="Search ${esc(def.label)}" placeholder="Search ${esc(def.label.toLowerCase())}" value="${esc(query)}" autocomplete="off">
        <span class="kyc-search-end"><span class="kyc-meta" role="status" aria-live="polite">${rows.length} of ${rowsOf().length}</span></span></div>
      ${canEdit && def.create ? `<button type="button" class="kyc-ctl kyc-ctl-new" data-add title="Add ${esc(def.label.replace(/s$/, "").replace("–", "-").toLowerCase())}">${glyph("plus", 14)}<span class="kyc-ctl-text">Add ${esc(def.label.replace(/s$/, "").replace("–", "-").toLowerCase())}</span></button>` : ""}</div>
      <p class="kyc-note">${glyph(def.editable ? "tag" : "lock", 13)}<span>${esc(def.note)}${canEdit || !def.editable ? "" : " You can view these records; changing them needs the Classification masters permission."}</span></p>`;
    const cols = COLUMNS[kind];
    const shown = rows.slice(0, cap);
    host.querySelector("[data-mtable]").innerHTML = rows.length ? `<table class="kyc-table kyc-mtable"><thead><tr>${cols.map(([h]) => `<th scope="col">${esc(h)}</th>`).join("")}${def.editable ? '<th scope="col">Availability</th>' : ""}</tr></thead>
      <tbody>${shown.map((row) => `<tr tabindex="0" data-key="${esc(keyOf(row))}" class="${selected && keyOf(selected) === keyOf(row) && mode !== "create" ? "is-selected" : ""}">${cols.map(([h, get], i) => `<td data-label="${esc(h)}" ${i === 0 ? 'class="kyc-strong"' : ""}>${esc(get(row) ?? "—")}</td>`).join("")}${def.editable ? `<td>${badge(active(row) ? "Active" : "Inactive", active(row) ? "ok" : "neutral")}</td>` : ""}</tr>`).join("")}</tbody></table>
      ${rows.length > shown.length ? `<div class="kyc-more"><button type="button" class="kyc-btn" data-more>Show more (${rows.length - shown.length} remaining)</button></div>` : ""}` : stateBox(rowsOf().length ? "No records match these filters." : "No records.");
  }

  function parentFacts(row) {
    const facts = { state: [["Region", name("regions", row.region_id, "name")]], district: [["Region", name("regions", row.region_id, "name")], ["State / UT", row.state_name || name("states", row.state_id, "state_name")]],
      area: [["District", name("districts", row.district_id, "district_name")]], coverage: [["Godown", name("godowns", row.godown_id, "name")], ["District", name("districts", row.district_id, "district_name")]], type: [] }[kind] || [];
    return facts.length ? `<dl class="kyc-facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>` : "";
  }

  function renderPanel() {
    const panel = host.querySelector("[data-mpanel]");
    history?.dispose(); history = null;
    const def = byKind[kind];
    if (mode === "idle" || !selected && mode !== "create") {
      panel.innerHTML = `<div class="kyc-empty"><div class="kyc-empty-card"><h2>${def.editable ? "Select a record" : "Reference list"}</h2><p>${esc(def.editable ? (canEdit ? "Choose a record to edit it, or add a new one." : "Choose a record to see its details.") : def.note)}</p></div></div>`;
      return;
    }
    const creating = mode === "create";
    const row = creating ? {} : selected;
    const readOnly = !canEdit || !def.editable;
    const kerala = kind === "state" && row.state_name === "Kerala";
    let fields = "";
    if (creating) {
      if (kind === "district") fields += fieldSelect("region_id", "Region", (L().regions || []).map((r) => [r.id, r.name]), "", { req: true, placeholder: "Select…" }) + fieldSelect("state_id", "State / UT", [], "", { req: true, placeholder: "Select region first", attrs: "disabled" }) + fieldInput("district_name", "District name", "", { req: true });
      if (kind === "area") fields += fieldSelect("district_id", "District", (L().districts || []).filter(active).map((d) => [d.id, `${d.district_name} (${d.state_name || name("states", d.state_id, "state_name")})`]), "", { req: true, placeholder: "Select…" }) + fieldInput("area_name", "Area name", "", { req: true });
      if (kind === "coverage") fields += fieldSelect("godown_id", "Godown", (L().godowns || []).map((g) => [g.id, g.name]), "", { req: true, placeholder: "Select…" }) + fieldSelect("district_id", "District", [], "", { req: true, placeholder: "Select godown first", attrs: "disabled" });
      if (kind === "type") fields += fieldInput("code", "Code", "", { req: true, attrs: 'pattern="[A-Z][A-Z0-9_]*" placeholder="e.g. DEALER"', hint: "Upper case letters, digits and underscore; cannot be changed later." }) + fieldInput("name", "Name", "", { req: true }) + fieldInput("definition", "Definition", "", { req: true, cls: "kyc-w2" });
    } else {
      fields += parentFacts(row);
      const ro = readOnly ? "readonly" : "";
      if (kind === "district") fields += fieldInput("district_name", "District name", row.district_name, { req: true, attrs: ro });
      if (kind === "area") fields += fieldInput("area_name", "Area name", row.area_name, { req: true, attrs: ro });
      if (kind === "type") fields += fieldInput("code", "Code", row.code, { attrs: "readonly" }) + fieldInput("name", "Name", row.name, { req: true, attrs: ro }) + fieldInput("definition", "Definition", row.definition, { req: true, attrs: ro, cls: "kyc-w2" });
      if (kind === "state") fields += `<dl class="kyc-facts"><div><dt>State / UT</dt><dd>${esc(row.state_name)}</dd></div><div><dt>Kind</dt><dd>${row.state_kind === "UNION_TERRITORY" ? "Union Territory" : "State"}</dd></div></dl>`;
    }
    const title = creating ? `New ${def.label.replace(/s$/, "").toLowerCase()}` : COLUMNS[kind][0][1](row);
    panel.innerHTML = `<header class="kyc-dh kyc-mhead"><button type="button" class="kyc-btn kyc-icon kyc-back" data-close aria-label="Back to the list" title="Back (Esc)">${glyph("left")}<span class="kyc-lbl">${esc(def.label)}</span></button><div class="kyc-dh-main"><h2>${esc(title)}</h2><p>${esc(def.label)}${creating ? " · new record" : ` · revision ${esc(row.revision ?? 0)}`}</p></div>
        ${canAudit && !creating ? `<button type="button" class="kyc-btn" data-history aria-pressed="${historyOn}">${glyph("history", 14)}<span class="kyc-lbl">History</span></button>` : ""}</header>
      <div class="kyc-pbody"><form class="kyc-bform kyc-pform" novalidate>
        <section class="kyc-sec kyc-required" aria-label="Record"><header><h3>${creating ? "New record" : "Record"}</h3><span class="kyc-tag">${esc(def.label)}</span>${readOnly ? '<span class="kyc-tag">View only</span>' : ""}</header>
          <div class="kyc-grid2">${fields}
          ${def.editable ? fieldSelect("is_active", "Availability", kerala ? [["true", "Active"]] : [["true", "Active"], ["false", "Inactive"]], active(row) ? "true" : "false", { placeholder: false, attrs: readOnly || kerala ? "disabled" : "" }) : ""}</div>
          ${kerala ? '<p class="kyc-hint">Kerala must stay active.</p>' : ""}</section>
        ${readOnly ? `<p class="kyc-hint">${def.editable ? "View only. Changing masters needs the Classification masters permission." : esc(def.note)}</p>` : `<section class="kyc-sec" id="kycSecSave" aria-label="Reason and save"><header><h3>Reason &amp; save</h3><span class="kyc-tag">Audited</span></header>
          <div class="kyc-grid2">${reasonField(REASON_MASTER)}</div><p class="kyc-err" data-form-err role="alert"></p>
          <div class="kyc-buttons"><button type="button" class="kyc-btn" data-close>Cancel</button><button type="submit" class="kyc-btn kyc-primary">${creating ? "Create record" : "Save changes"}</button></div></section>`}
        <section class="kyc-sec" data-hwrap ${historyOn && !creating ? "" : "hidden"} aria-label="Master history"><header><h3>History</h3><span class="kyc-tag">Audit trail</span></header><div data-history-host class="kyc-phistory"></div></section>
      </form></div>`;
    snap = formSnap(panel);
    if (creating) wireCascades(panel);
    if (historyOn && !creating) showHistory(panel);
    snap = formSnap(panel);
    if (!creating) { panel.tabIndex = -1; panel.focus({ preventScroll: true }); }
  }
  // Unsaved input: everything except the reason (which starts from a template).
  const formSnap = (panel) => { const f = panel.querySelector("form"); return f ? JSON.stringify([...new FormData(f)].filter(([k]) => k !== "reason")) : ""; };
  const isDirty = () => { const panel = host.querySelector("[data-mpanel]"); return mode !== "idle" && !!panel?.querySelector("form") && formSnap(panel) !== snap; };
  async function requestClose() {
    if (isDirty() && !(await askDiscard(host, "The changes to this record have not been saved."))) return;
    selected = null; mode = "idle"; renderList(); renderPanel(); host.querySelector(".kyc-masters").dataset.view = "list";
  }

  function showHistory(panel) {
    const hostEl = panel.querySelector("[data-history-host]");
    history?.dispose();
    panel.querySelector("[data-hwrap]").hidden = false;
    history = mountHistory(hostEl, { read, entities: [[MASTER_AUDIT[kind], "Changes"]], id: kind === "coverage" ? selected.district_id : selected.id, lookups: L(), title: "Master history" });
  }

  function wireCascades(panel) {
    const form = panel.querySelector("form"); if (!form) return;
    const set = (select, options, placeholder) => { select.replaceChildren(new Option(placeholder, ""), ...options.map(([v, l]) => new Option(l, v))); select.disabled = !options.length; };
    if (kind === "district") form.elements.region_id.onchange = (e) => set(form.elements.state_id, (L().states || []).filter((s) => active(s) && String(s.region_id) === e.target.value).map((s) => [s.id, s.state_name]), e.target.value ? "Select…" : "Select region first");
    if (kind === "coverage") form.elements.godown_id.onchange = (e) => {
      const region = (L().godowns || []).find((g) => String(g.id) === e.target.value)?.region_id;
      set(form.elements.district_id, (L().districts || []).filter((d) => active(d) && d.region_id === region).map((d) => [d.id, d.district_name]), e.target.value ? "Select…" : "Select godown first");
    };
  }

  async function submit(form) {
    const err = form.querySelector("[data-form-err]"), v = Object.fromEntries(new FormData(form));
    const fail = (m) => { err.textContent = m; err.scrollIntoView({ block: "nearest" }); };
    err.textContent = "";
    if (!String(v.reason || "").trim()) return fail("Enter a reason (recorded in the audit history).");
    const creating = mode === "create", row = creating ? null : selected;
    const data = { is_active: kind === "state" && row?.state_name === "Kerala" ? true : v.is_active !== "false" };
    const text = (key) => String(v[key] ?? "").trim();
    for (const key of { district: ["district_name"], area: ["area_name"], type: creating ? ["code", "name", "definition"] : ["name", "definition"] }[kind] || []) {
      if (!text(key)) return fail("Complete every required field.");
      if (key === "code" && !/^[A-Z][A-Z0-9_]*$/.test(text(key))) return fail("The code must start with a capital letter and use capitals, digits and underscore only.");
      data[key] = text(key);
    }
    if (creating && kind === "district") {
      if (!v.region_id || !v.state_id) return fail("Select the Region and State / UT.");
      data.region_id = Number(v.region_id); data.state_id = Number(v.state_id);
      if ((L().states || []).find((s) => s.id === data.state_id)?.region_id !== data.region_id) return fail("Choose a State / UT that belongs to the selected Region.");
    }
    if (creating && kind === "area") { if (!v.district_id) return fail("Select the district."); data.district_id = Number(v.district_id); }
    if (creating && kind === "coverage" && (!v.godown_id || !v.district_id)) return fail("Select the godown and district.");
    const buttons = [...form.querySelectorAll("button")]; buttons.forEach((b) => { b.disabled = true; });
    try {
      await read("ei_debtor_master_set", { p_kind: kind, p_id: kind === "coverage" ? (row?.district_id ?? Number(v.district_id)) : (row?.id ?? null), p_godown_id: kind === "coverage" ? (row?.godown_id ?? Number(v.godown_id)) : null, p_revision: row?.revision ?? 0, p_data: data, p_reason: text("reason") });
    } catch (error) {
      buttons.forEach((b) => { b.disabled = false; });
      if (gone) return;
      err.textContent = debtorError(error);
      if (String(error?.code) === "40001") {
        err.insertAdjacentHTML("beforeend", ' <button type="button" class="kyc-btn" data-reload>Reload current version</button>');
        err.querySelector("[data-reload]").onclick = async () => { await reloadLookups(); if (gone) return; const fresh = rowsOf().find((r) => selected && keyOf(r) === keyOf(selected)); selected = fresh || null; mode = fresh ? "edit" : "idle"; renderList(); renderPanel(); };
      } else if (String(error?.code) === "42501" || Number(error?.status) === 403) ctx.onDenied?.();
      return;
    }
    onChange?.({ kind });
    toast?.(creating ? "Master record created." : "Master record saved.");
    const keep = selected ? keyOf(selected) : null;
    await reloadLookups();
    if (gone) return;
    selected = !creating && keep ? rowsOf().find((r) => keyOf(r) === keep) || null : null; mode = selected ? "edit" : "idle";
    renderShell();
  }

  host.addEventListener("click", onClick); host.addEventListener("input", onInput); host.addEventListener("change", onChange_); host.addEventListener("submit", onSubmit); host.addEventListener("keydown", onKey);
  function onClick(event) {
    const t = event.target;
    const k = t.closest("[data-kind]"); if (k) { kind = k.dataset.kind; selected = null; mode = "idle"; query = ""; status = "all"; parentFilter = ""; cap = ROW_CAP; historyOn = false; drawerOpen = false; renderShell(); return; }
    if (t.closest("[data-add]")) { selected = null; mode = "create"; historyOn = false; renderList(); renderPanel(); host.querySelector(".kyc-masters").dataset.view = "panel"; host.querySelector("[data-mpanel] input, [data-mpanel] select")?.focus(); return; }
    if (t.closest("[data-mdrawer]")) { drawerOpen = !drawerOpen; renderList(); host.querySelector(drawerOpen ? ".kyc-drawer select" : "[data-mdrawer]")?.focus(); return; }
    if (t.closest("[data-mdrawer-close]")) { drawerOpen = false; renderList(); host.querySelector("[data-mdrawer]")?.focus(); return; }
    if (t.closest("[data-mreset]")) { status = "all"; parentFilter = ""; cap = ROW_CAP; renderList(); host.querySelector(".kyc-drawer select")?.focus(); return; }
    if (drawerOpen && !t.closest(".kyc-filters")) { drawerOpen = false; renderList(); }
    if (t.closest("[data-more]")) { cap += ROW_CAP; renderList(); return; }
    if (t.closest("[data-close]")) { requestClose(); return; }
    if (t.closest("[data-history]")) { historyOn = !historyOn; t.closest("[data-history]").setAttribute("aria-pressed", String(historyOn)); const panel = host.querySelector("[data-mpanel]"); if (historyOn) showHistory(panel); else { history?.dispose(); history = null; panel.querySelector("[data-hwrap]").hidden = true; } return; }
    const tr = t.closest("tr[data-key]"); if (tr) select(tr.dataset.key);
  }
  function select(key) {
    const row = rowsOf().find((r) => keyOf(r) === key); if (!row) return;
    const def = byKind[kind];
    selected = row; mode = def.editable ? "edit" : "view"; if (!def.editable) { mode = "idle"; selected = null; return; }
    renderList(); renderPanel(); host.querySelector(".kyc-masters").dataset.view = "panel";
  }
  function onInput(event) { if (event.target.name === "mq") { query = event.target.value; clearTimeout(onInput.t); onInput.t = setTimeout(() => { if (gone) return; const pos = event.target.selectionStart; renderList(); const input = host.querySelector("[name=mq]"); input?.focus(); try { input?.setSelectionRange(pos, pos); } catch { /* ignore */ } }, 160); } }
  function onChange_(event) {
    const t = event.target;
    if (t.name === "mkind") { kind = t.value; selected = null; mode = "idle"; query = ""; status = "all"; parentFilter = ""; cap = ROW_CAP; historyOn = false; drawerOpen = false; renderShell(); host.querySelector("[name=mkind]")?.focus(); }
    else if (t.name === "mstatus") { status = t.value; cap = ROW_CAP; renderList(); host.querySelector("[name=mstatus]")?.focus(); }
    else if (t.name === "mparent") { parentFilter = t.value; cap = ROW_CAP; renderList(); host.querySelector("[name=mparent]")?.focus(); }
  }
  function onSubmit(event) { if (event.target.matches(".kyc-pform")) { event.preventDefault(); submit(event.target); } }
  function onKey(event) { if (event.key === "Escape" && drawerOpen && mode === "idle") { event.preventDefault(); event.stopPropagation(); drawerOpen = false; renderList(); host.querySelector("[data-mdrawer]")?.focus(); return; } if (event.key === "Escape" && mode !== "idle" && !event.defaultPrevented) { event.preventDefault(); event.stopPropagation(); requestClose(); return; } const tr = event.target.closest?.("tr[data-key]"); if (tr && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); select(tr.dataset.key); } if (tr && (event.key === "ArrowDown" || event.key === "ArrowUp")) { event.preventDefault(); (event.key === "ArrowDown" ? tr.nextElementSibling : tr.previousElementSibling)?.focus(); } }

  // Esc must work even when focus was left on the page behind the modal (e.g. after a row click or a closed popup)
  const onDocKey = (event) => { if (event.key === "Escape" && !event.defaultPrevented && mode !== "idle" && host.isConnected && !host.contains(event.target) && !host.querySelector(".kyc-guard")) { event.preventDefault(); requestClose(); } };
  document.addEventListener("keydown", onDocKey);
  renderShell();
  return {
    refresh() { renderShell(); },
    dispose() { gone = true; document.removeEventListener("keydown", onDocKey); history?.dispose(); host.removeEventListener("click", onClick); host.removeEventListener("input", onInput); host.removeEventListener("change", onChange_); host.removeEventListener("submit", onSubmit); host.removeEventListener("keydown", onKey); host.replaceChildren(); },
  };
}
