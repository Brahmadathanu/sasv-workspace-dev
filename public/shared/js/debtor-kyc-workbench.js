// Debtor KYC workbench: the ONE client implementation behind the standalone module (debtor-kyc.html) and the Executive Intelligence
// shortcut. Master-detail register + profile editor over the canonical RPCs only:
//   ei_debtor_kyc_register_page (non-financial, 16 named arguments), ei_debtor_profile, ei_debtor_save (SAVE/ACTIVATE/INACTIVATE/REOPEN),
//   ei_debtor_create, ei_debtor_kyc_export, ei_debtor_lookups, plus the section modules (masters, commercial, Tally reconciliation).
// Debtor KYC is strictly NON-FINANCIAL: no balance, ageing, bill, Finance or sales figure is ever requested, even for a Finance user.
// Rendering follows `rights` ({view, edit, lifecycle, amendment, export, master, commercial, identity, audit}); the server enforces every action.
import { CLASS_DIMENSIONS, classificationOptions, changeClassification, fixedState, withFixedState, debtorError } from "./ei-debtor-contract.js?kyc=4";
import { normalizeField, fieldFromServerError } from "./ei-debtor-fields.js?kyc=1";
import { noRights, hasAnyRight } from "./debtor-kyc-access.js?v=20261215-kyc11";
import { esc, glyph, badge as uiBadge, stateBox, fieldInput, fieldSelect, reasonField, toIst, askDiscard as uiAskDiscard } from "./debtor-kyc-ui.js?v=20261215-kyc11";
import { mountHistory, DEBTOR_AUDIT } from "./debtor-kyc-audit.js?v=20261215-kyc11";
import { mountMasters } from "./debtor-kyc-masters.js?v=20261215-kyc11";
import { mountCommercial } from "./debtor-kyc-commercial.js?v=20261215-kyc11";
import { mountNewDebtor, mountTallyReconcile } from "./debtor-kyc-identity.js?v=20261215-kyc11";
import { mountOverview } from "./debtor-kyc-overview.js?v=20261215-kyc11";
import {
  PAGE_SIZE, QUICK_FILTERS, MANDATORY_FIELDS, OPTIONAL_FIELDS, FIELD_LABEL, GEO_KEYS, LIFECYCLES, VERIFICATIONS, STORAGE_KEY, defaultState, registerArgs, activeQuick, applyQuick,
  advancedCount, hasFilters, setGeo, toggleMissing, geoValue, geoOptions, serializeView, parseView, summaryModel, fmtInt, rowModel, verificationLabel, geoLine, geoTitle, typeName,
  formFromProfile, classFromProfile, missingMandatory, buildSave, reconcile, statusLine, neighbour, sortsFor, classChanged, protection, exportArgs,
} from "./debtor-kyc-model.js?v=20261215-kyc11";

const OPTIONAL_PROFILE = [
  ["business_name", "Business name", "ei-w2"], ["contact_person", "Contact person", ""], ["phone", "Phone", "", 'type="tel" inputmode="tel" data-validate'],
  ["alternate_phone", "Alternate phone", "", 'type="tel" inputmode="tel" data-validate'], ["email", "Email", "", 'type="email" inputmode="email" autocapitalize="off" spellcheck="false" data-validate'],
  ["address_line_1", "Address line 1", "ei-w2"], ["address_line_2", "Address line 2", "ei-w2"], ["locality", "Locality", ""],
  ["postal_code", "PIN code", "", 'inputmode="numeric" maxlength="12" data-validate'], ["state_name", "State (postal)", "", 'list="kyc-state-names"'], ["country_name", "Country", ""],
  ["gstin", "GSTIN", "ei-w2", 'autocapitalize="characters" spellcheck="false" maxlength="24" data-validate'],
];
// Editable template reasons, so audit wording stays consistent. They are only a starting value.
const REASON_PROFILE = "Marketing KYC completion", REASON_NEW = "New debtor onboarding", REASON_ALIAS = "Ledger alias maintenance", REASON_BULK = "Bulk classification";
const SHORTCUTS = [
  ["Register", [["/", "Focus the search box"], ["Esc", "Close the open panel or profile"], ["Alt+N", "Open the next debtor"], ["Alt+P", "Open the previous debtor"]]],
  ["Profile", [["Ctrl+S", "Save"], ["Ctrl+Enter", "Save and go to next"], ["Enter", "Move to the next field"]]],
];
const keycaps = (combo) => combo.split("+").map((k) => `<kbd>${esc(k)}</kbd>`).join('<span class="kyc-plus">+</span>');

export function mountDebtorKycWorkbench(host, options) {
  const { read, mode = "page", onHome, onDenied, storage = window.sessionStorage } = options;
  // Every successful change (debtor save, lifecycle, bulk, create, alias, master or commercial edit) also invalidates the Overview snapshot.
  const onChange = (info) => { overview?.invalidate(); options.onChange?.(info); };
  let rights = { ...noRights(), ...options.rights };
  let lookups = null, lookupsError = false;
  let saved = parseView(storage.getItem(STORAGE_KEY) || "");
  if (mode === "embedded" && options.initial) saved = { ...saved, state: { ...saved.state, ...options.initial } };
  let state = saved.state;
  let rows = [], total = 0, summary = null, filtered = null, listStatus = "idle", listError = "", seq = 0, drawerOpen = false, sortOpen = false, keysOpen = false, toolsOpen = false;
  let selectedId = null, detail = { status: "idle" }, detailSeq = 0, guardNext = null, disposed = false;
  let reason = storage.getItem(STORAGE_KEY + ".reason") || "";
  let detailTab = "profile", aliasDraft = null, selectMode = false, bulkSel = new Map(), bulk = null, newDebtor = null, exporting = false, tally = null;
  const off = [];
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; };

  host.classList.add("kyc-wb");
  host.dataset.mode = mode;
  host.dataset.pane = "list";
  const SECTIONS = [["overview", "Overview", "overview", () => rights.view], ["register", "Debtors", "users", () => rights.view], ["masters", "Classification masters", "layers", () => rights.master?.view], ["commercial", "Commercial terms", "tag", () => rights.commercial?.view], ["identity", "Tally ledgers", "link", () => rights.view && rights.identity?.view]];
  const RAIL_LABEL = { masters: "Masters" };
  const allowed = () => SECTIONS.filter(([, , , ok]) => ok());
  // Landing: an explicit initial section or a deep-linked register filter wins; otherwise KYC-view users land on the Overview (the first
  // section), and specialist-only users on their first allowed section. The register's own filter/selection state is restored unchanged.
  let section = options.initialSection || (options.initial ? "register" : "overview");
  if (!allowed().some(([key]) => key === section)) section = allowed()[0]?.[0] || "register";
  let masters = null, commercial = null, overview = null, lookupsVersion = 0;
  host.innerHTML = `
    <nav class="kyc-rail kyc-sections" role="tablist" aria-label="Debtor KYC sections" data-sections></nav>
    <header class="kyc-top">
      <div class="kyc-brand"><h1>Debtor KYC</h1><p class="kyc-tagline">Debtor identity, classification and verification</p></div>
      <div class="kyc-top-progress" data-progress></div>
      <div class="kyc-top-actions">
        <div class="kyc-keys"><button type="button" class="kyc-btn kyc-icon" data-act="keys" aria-haspopup="dialog" aria-expanded="false" aria-controls="kycKeys" aria-label="Keyboard shortcuts" title="Keyboard shortcuts">${glyph("keys")}</button>
          <div class="kyc-pop kyc-keys-pop" id="kycKeys" role="dialog" aria-label="Keyboard shortcuts" data-keys hidden>
            <div class="kyc-pop-head kyc-keys-head"><strong>Keyboard shortcuts</strong><button type="button" class="kyc-ctl kyc-ctl-sq kyc-ctl-close" data-act="keys-close" aria-label="Close shortcuts" title="Close">${glyph("close", 14)}</button></div>
            ${SHORTCUTS.map(([group, list]) => `<div class="kyc-ftitle">${esc(group)}</div><ul class="kyc-keylist">${list.map(([k, d]) => `<li><span>${esc(d)}</span><span class="kyc-keycaps">${keycaps(k)}</span></li>`).join("")}</ul>`).join("")}
          </div></div>
        ${onHome ? `<button type="button" class="sasv-home-btn" data-act="home" aria-label="Home" title="Home">${glyph("home")}<span class="kyc-lbl">HOME</span></button>` : ""}
      </div>
    </header>
    <div class="kyc-section" data-section="overview" hidden></div>
    <div class="kyc-section" data-section="register">
      <div class="kyc-body">
        <aside class="kyc-list-pane" aria-label="Debtor register">
          <div class="kyc-toolbar">
            <div class="kyc-filters">
              <button type="button" class="kyc-ctl kyc-ctl-sq kyc-filter-btn" data-act="drawer" aria-haspopup="dialog" aria-expanded="false" aria-controls="kycDrawer" aria-label="Filters" title="Filters">${glyph("filter")}<b class="kyc-count" data-adv-count hidden></b></button>
              <aside class="kyc-drawer" id="kycDrawer" role="dialog" aria-label="Register filters" hidden data-drawer></aside>
            </div>
            <div class="kyc-sorthost">
              <button type="button" class="kyc-ctl kyc-ctl-sort" data-act="sort-menu" data-sort-btn aria-haspopup="dialog" aria-expanded="false" aria-controls="kycSort"></button>
              <div class="kyc-pop kyc-sort-panel" id="kycSort" role="dialog" aria-label="Sort the register" data-sort-panel hidden></div>
            </div>
            <div class="kyc-search"><span class="kyc-search-ico" aria-hidden="true">${glyph("search", 14)}</span>
              <input type="search" name="search" aria-label="Search debtors" placeholder="Search debtor or ledger name" autocomplete="off" value="${esc(state.search)}">
              <span class="kyc-search-end"><button type="button" class="kyc-clear" data-act="clear-search" aria-label="Clear search" hidden>${glyph("close", 13)}</button>
              <span class="kyc-meta" data-meta role="status" aria-live="polite"></span></span></div>
            <div class="kyc-morehost" data-morehost>
            <button type="button" class="kyc-ctl kyc-ctl-sq kyc-ctl-more" data-act="tools-menu" aria-haspopup="dialog" aria-expanded="false" aria-controls="kycTools" aria-label="More actions" title="More actions">${glyph("more")}</button>
            <div class="kyc-tools" id="kycTools" role="dialog" aria-label="Register actions" data-tools>
            <div class="kyc-pop-head kyc-tools-head"><strong>Actions</strong><button type="button" class="kyc-ctl kyc-ctl-sq kyc-ctl-close" data-act="tools-close" aria-label="Close actions" title="Close">${glyph("close", 14)}</button></div>
            ${rights.edit ? `<button type="button" class="kyc-ctl kyc-ctl-select" data-act="select-mode" aria-pressed="false" title="Select several debtors to classify together">${glyph("select")}<span class="kyc-ctl-text">Select</span></button>` : ""}
            ${rights.edit && rights.identity?.edit ? `<button type="button" class="kyc-ctl kyc-ctl-new" data-act="new-debtor" aria-label="New debtor" title="New debtor">${glyph("plus")}<span class="kyc-ctl-text">New debtor</span></button>` : ""}
            ${rights.export ? `<div class="kyc-exphost"><button type="button" class="kyc-ctl kyc-ctl-export" data-act="export" title="Export the whole register as CSV">${glyph("download")}<span class="kyc-ctl-text">Export</span></button>
</div>` : ""}
            </div></div>
          </div>
          <p class="kyc-attn-note" data-attn hidden></p>
          <div class="kyc-bulkbar" data-bulkbar hidden><span class="kyc-bulk-text"><b data-bulk-count></b><small data-bulk-hint></small></span><button type="button" class="kyc-ctl kyc-primary" data-act="bulk">Classify…</button><button type="button" class="kyc-ctl" data-act="bulk-all" data-bulk-all></button><button type="button" class="kyc-ctl" data-act="bulk-clear">Clear</button></div>
          <div class="kyc-chips" data-active-filters></div>
          <div class="kyc-list-scroll" data-scroll>
            <div class="kyc-thead" data-thead role="presentation">
              <span class="kyc-th kyc-c-id" title="Debtor ID">ID</span>
              <button type="button" class="kyc-th kyc-th-sort kyc-c-name" data-sortcol="name" title="Sort by debtor name">Debtor</button>
              <span class="kyc-th kyc-c-geo" title="Region · State · Area">Region · State · Area</span><span class="kyc-th kyc-c-type">Debtor type</span>
              <button type="button" class="kyc-th kyc-th-sort kyc-c-comp" data-sortcol="completeness" title="Sort by completeness">Complete</button>
              <span class="kyc-th kyc-c-ver">Verification</span><span class="kyc-th kyc-c-status">Status</span>
            </div>
            <ul class="kyc-list" role="listbox" aria-label="Debtors" data-list></ul><div class="kyc-more" data-more></div></div>
        </aside>
        <main class="kyc-detail-pane" data-detail role="dialog" aria-label="Debtor profile" aria-live="off"></main>
      </div>
    </div>
    <div class="kyc-section" data-section="masters" hidden></div>
    <div class="kyc-section" data-section="commercial" hidden></div>
    <div class="kyc-section" data-section="identity" hidden></div>
    <div class="kyc-toast" role="status" aria-live="polite" data-toast></div>`;
  const $ = (selector) => host.querySelector(selector);
  const els = { list: $("[data-list]"), more: $("[data-more]"), meta: $("[data-meta]"), scroll: $("[data-scroll]"), detail: $("[data-detail]"), drawer: $("[data-drawer]"), toast: $("[data-toast]"), search: $("[name=search]"), chips: $("[data-active-filters]") };

  const persist = () => { try { storage.setItem(STORAGE_KEY, serializeView(state, selectedId, rows.length)); } catch { /* storage unavailable */ } };
  const toast = (message, tone = "ok") => { els.toast.textContent = message; els.toast.dataset.tone = tone; els.toast.classList.add("show"); later(() => els.toast.classList.remove("show"), 3800); };
  const denied = async (error) => {
    if (String(error?.code) !== "42501" && Number(error?.status) !== 403) return false;
    const next = await onDenied?.();
    if (next) setRights(next);
    return true;
  };

  // ---------------------------------------------------------------- register ---------------------------------------------
  async function fetchPage(offset, limit = PAGE_SIZE) { return read("ei_debtor_kyc_register_page", registerArgs(state, { limit, offset })); }

  async function loadList({ keepCount = 0 } = {}) {
    const mine = ++seq;
    listStatus = "loading"; listError = ""; rows = []; renderMeta(); renderRows(true);
    try {
      let data = await fetchPage(0, Math.min(PAGE_SIZE, 200));
      if (mine !== seq) return;
      rows = data.rows || []; total = Number(data.total_rows) || 0; summary = data.summary; filtered = data.filtered_summary;
      // Restore a previously loaded depth (same session) so register position survives re-entry.
      while (keepCount > rows.length && rows.length < total && mine === seq) {
        data = await fetchPage(rows.length);
        if (mine !== seq) return;
        if (!data.rows?.length) break;
        rows = rows.concat(data.rows);
      }
      listStatus = "ready";
    } catch (error) {
      if (mine !== seq) return;
      listStatus = "error"; listError = debtorError(error);
      if (await denied(error)) return;
    }
    renderSummary(); renderMeta(); renderRows(true); renderActiveFilters(); persist();
  }

  async function loadMore() {
    if (listStatus !== "ready" || rows.length >= total) return;
    const mine = seq;
    listStatus = "more"; renderMore();
    try {
      const data = await fetchPage(rows.length);
      if (mine !== seq) return;
      const fresh = data.rows || [];
      total = Number(data.total_rows) || total; summary = data.summary; filtered = data.filtered_summary;
      const start = rows.length;
      rows = rows.concat(fresh);
      listStatus = "ready";
      appendRows(fresh, start);
    } catch (error) {
      if (mine !== seq) return;
      listStatus = "ready"; toast(debtorError(error), "error");
      await denied(error);
    }
    renderMeta(); renderMore(); persist();
  }

  function rowHtml(raw, index) {
    const m = rowModel(raw);
    const geo = geoLine(raw, lookups), type = typeName(raw, lookups);
    const missLabels = MANDATORY_FIELDS.filter(([k]) => m.mandatoryMissing.includes(k)).map(([, label]) => label);
    const pctTitle = m.mandatoryCount ? `${6 - m.mandatoryCount} of 6 mandatory fields set · missing ${missLabels.join(", ")}` : "All 6 mandatory fields set";
    const pick = selectMode && m.openable ? (m.locked ? `<span class="kyc-pick is-locked" title="Protected record — verified or under amendment" aria-label="${esc(m.name)} is protected">${glyph("lock", 13)}</span>` : `<input type="checkbox" class="kyc-pick" data-pick="${m.id}" aria-label="Select ${esc(m.name)}" ${bulkSel.has(m.id) ? "checked" : ""}>`) : "";
    const ver = m.verification !== "NONE" ? `<span class="kyc-ver ${m.verified ? "is-ok" : m.review ? "is-warn" : ""}">${m.locked ? glyph("lock", 12) + " " : ""}${esc(verificationLabel(m.verification))}</span>` : '<span class="kyc-dim">—</span>';
    return `<li role="option" aria-selected="${m.id != null && m.id === selectedId}" data-i="${index}" data-id="${m.id}" class="kyc-row ${m.id === selectedId && !selectMode ? "is-selected" : ""} ${selectMode ? "has-pick" : ""} ${selectMode && bulkSel.has(m.id) ? "is-picked" : ""}" tabindex="0">${pick}
      <div class="kyc-cell kyc-c-id">${m.id != null ? esc(m.id) : "—"}</div>
      <div class="kyc-cell kyc-c-name"><span class="kyc-name">${esc(m.name)}</span>${m.ledger ? `<span class="kyc-ledger" title="Tally ledger">${esc(m.ledger)}</span>` : ""}</div>
      <div class="kyc-cell kyc-c-geo" title="${esc(geoTitle(raw, lookups))}">${geo ? esc(geo) : '<span class="kyc-dim">No geography yet</span>'}</div>
      <div class="kyc-cell kyc-c-type">${type ? esc(type) : '<span class="kyc-dim">—</span>'}</div>
      <div class="kyc-cell kyc-c-comp"><span class="kyc-pct ${m.pct >= 100 ? "is-ok" : "is-warn"}" title="${esc(pctTitle)}">${Math.round(m.pct)}%</span></div>
      <div class="kyc-cell kyc-c-ver">${ver}</div>
      <div class="kyc-cell kyc-c-status"><span class="kyc-badge tone-${m.tone}">${esc(m.label)}</span></div></li>`;
  }
  function renderRows(reset) {
    if (reset) els.list.innerHTML = rows.map(rowHtml).join("");
    renderMore();
    if (reset && selectedId) markSelected();
  }
  function appendRows(fresh, start) { els.list.insertAdjacentHTML("beforeend", fresh.map((r, i) => rowHtml(r, start + i)).join("")); }
  function markSelected() {
    els.list.querySelectorAll(".kyc-row").forEach((li) => { const on = li.dataset.id && Number(li.dataset.id) === selectedId; li.classList.toggle("is-selected", !!on); li.setAttribute("aria-selected", on ? "true" : "false"); });
  }
  function renderMore() {
    if (listStatus === "loading") els.more.innerHTML = '<div class="kyc-state" role="status"><span class="kyc-spin"></span> Loading debtors…</div>';
    else if (listStatus === "error") els.more.innerHTML = `<div class="kyc-state is-error" role="alert">${esc(listError)} <button type="button" class="kyc-btn" data-act="retry-list">Retry</button></div>`;
    else if (listStatus === "more") els.more.innerHTML = '<div class="kyc-state" role="status"><span class="kyc-spin"></span> Loading more…</div>';
    else if (!rows.length) els.more.innerHTML = `<div class="kyc-state">${hasFilters(state) ? "No debtors match these filters." : "No debtors to show."} ${hasFilters(state) ? '<button type="button" class="kyc-btn" data-act="clear-all">Clear filters</button>' : ""}</div>`;
    else if (rows.length < total) els.more.innerHTML = `<button type="button" class="kyc-btn kyc-load-more" data-act="more">Load more (${fmtInt(total - rows.length)} remaining)</button>`;
    else els.more.innerHTML = `<div class="kyc-end">End of register · ${fmtInt(total)} ${total === 1 ? "debtor" : "debtors"}</div>`;
  }
  function renderMeta() {
    queueMicrotask(() => syncExportButton());
    const f = filtered;
    els.meta.textContent = listStatus === "loading" && !rows.length ? "Loading…" : `${fmtInt(rows.length)} of ${fmtInt(total)}${hasFilters(state) ? " match" : ""}`;
    if (f && hasFilters(state)) els.meta.title = `In this filter: ${fmtInt(f.classification_valid)} classification valid · ${fmtInt(f.classification_incomplete)} incomplete · ${fmtInt(f.draft)} drafts · ${fmtInt(f.no_profile)} without profile`;
    else els.meta.removeAttribute("title");
    $("[data-act=clear-search]").hidden = !els.search.value;
    const count = advancedCount(state);
    const badge = $("[data-adv-count]"), filterCount = count + (activeQuick(state) === "all" ? 0 : 1);
    badge.hidden = !filterCount; badge.textContent = filterCount; $("[data-act=drawer]").classList.toggle("is-active", filterCount > 0);
    renderSort();
    const foot = $("[data-drawer-total]"); if (foot) foot.textContent = listStatus === "loading" ? "Updating…" : `${fmtInt(total)} ${total === 1 ? "debtor" : "debtors"}`;
  }
  function renderSummary() {
    const model = summaryModel(summary, rights);
    const prog = $("[data-progress]");
    if (prog) prog.innerHTML = rights.view ? `<div class="kyc-progress" role="group" aria-label="Active and verified progress" title="Active and verified of registered debtors${model.attention ? ` · ${fmtInt(model.attention)} active with invalid classification` : ""}">
        <span class="kyc-progress-num">${summary ? fmtInt(model.verified) : "—"}<small> / ${summary ? fmtInt(model.registered) : "—"} verified</small></span>
        <div class="kyc-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${model.pct}" aria-label="Debtors active and verified"><i style="width:${Math.min(100, model.pct)}%"></i></div>
        <span class="kyc-progress-pct">${summary ? model.pct.toFixed(1) + "%" : ""}</span></div>` : "";
    const note = $("[data-attn]");
    if (note) { note.hidden = !model.attention; note.innerHTML = model.attention ? `${glyph("alert", 13)} ${fmtInt(model.attention)} active with invalid classification` : ""; note.title = "Active debtors whose classification is no longer valid"; }
    renderDrawer(true);
  }

  // ---------------------------------------------------------------- sections (register · masters · commercial) -----------------
  function renderNav() {
    const nav = $("[data-sections]");
    const list = allowed();
    nav.hidden = list.length < 2;
    const current = list.find(([key]) => key === section) || list[0];
    const picker = `<span class="kyc-section-pick">${current ? glyph(current[2], 18) : ""}<select class="kyc-section-select" data-section-select aria-label="Debtor KYC section">${list.map(([key, label]) => `<option value="${key}" ${key === section ? "selected" : ""}>${esc(label)}</option>`).join("")}</select>${glyph("chevron", 16)}</span>`;
    nav.innerHTML = picker + list.map(([key, label, icon]) => `<button type="button" role="tab" class="kyc-sec-tab ${key === "register" && detail.status === "ready" && isDirty() ? "is-dirty" : ""}" data-section-tab="${key}" aria-selected="${key === section}" aria-label="${esc(label)}" title="${esc(label)}">${glyph(icon, 20)}<span class="kyc-rail-lb">${esc(RAIL_LABEL[key] || label)}</span></button>`).join("");
  }
  const sectionHost = (key) => host.querySelector(`[data-section="${key}"]`);
  const getLookups = () => lookups;
  async function reloadLookups() { lookups = await read("ei_debtor_lookups"); lookupsVersion++; renderActiveFilters(); if (drawerOpen) renderDrawer(); if (detail.status === "ready") { detail.values = readValues(); renderDetail(); } }
  function showSection(key) {
    if (!allowed().some(([k]) => k === key)) return;
    section = key;
    try { storage.setItem(STORAGE_KEY + ".section", key); } catch { /* ignore */ }
    for (const [k] of SECTIONS) sectionHost(k).hidden = k !== key;
    renderNav();
    host.dataset.section = key;
    if (key === "overview") {
      if (!overview) overview = mountOverview(sectionHost("overview"), { read, onDrill: drillTo, onDenied: () => denied({ code: "42501" }) });
      overview.show();
    } else overview?.hide();
    if (key === "masters" && !masters && lookups) masters = mountMasters(sectionHost("masters"), { read, rights, getLookups, reloadLookups, onChange, toast, onDenied: denied.bind(null, { code: "42501" }), initialKind: options.initialMaster });
    if (key === "commercial" && !commercial && lookups) commercial = mountCommercial(sectionHost("commercial"), { read, rights, getLookups, toast, onChange, onDenied: denied.bind(null, { code: "42501" }), initialDebtor: options.initialDebtor });
    if (key === "identity" && !tally) tally = mountTallyReconcile(sectionHost("identity"), { read, rights, toast, onChange, onDenied: () => denied({ code: "42501" }), onOpen: (id) => { showSection("register"); guard(() => openDebtor(id, { fromList: true })); } });
    if ((key === "masters" || key === "commercial") && !lookups) sectionHost(key).innerHTML = lookupsError ? stateBox(`Classification lists could not be loaded. <button type="button" class="kyc-btn" data-act="refresh">Retry</button>`, "error") : stateBox("Loading classification lists…", "loading");
  }
  // Overview -> Debtors: a complete register state built from defaultState() (exact mapping in debtor-kyc-overview-model.js); only the chosen sort
  // survives. A profile with unsaved edits, a bulk selection or a new-debtor form is never discarded: it stays open and the list simply filters.
  function drillTo(next) {
    const busy = detail.status === "bulk" || !!newDebtor || aliasIsDirty() || (detail.status === "ready" && isDirty());
    if (!busy) { historyView?.dispose(); historyView = null; selectedId = null; if (detail.status !== "idle") { detail = { status: "idle" }; renderDetail(); } markSelected(); host.dataset.pane = "list"; }
    els.search.value = "";
    showSection("register");
    changeState({ ...next, sort: state.sort }, { drawer: true });
    if (busy) toast("Filter applied. Your unsaved work is still open.", "warn");
  }
  function renderActiveFilters() {
    const chips = [];
    for (const key of GEO_KEYS) { const v = geoValue(state, key); if (v && v !== "unassigned") chips.push([`geo:${key}`, `${CLASS_DIMENSIONS.find(([k]) => k === key)[1]}: ${optionLabel(key, v)}`]); }
    for (const m of state.missing) chips.push([`miss:${m}`, `${FIELD_LABEL[m]} not filled`]);
    if (state.partition !== "all") chips.push(["partition", state.partition === "classified" ? "Effective status: active" : "Effective status: not active"]);
    const quickNow = activeQuick(state);
    if (quickNow && quickNow !== "all") chips.push(["quick", QUICK_FILTERS.find((q) => q.id === quickNow).label]);
    if (quickIsCustom()) chips.push(["custom", `${state.lifecycle !== "all" ? state.lifecycle.toLowerCase().replace("_", " ") : ""} ${state.verification !== "all" ? state.verification.toLowerCase() : ""} ${state.completeness !== "all" ? state.completeness : ""}`.trim()]);
    els.chips.innerHTML = chips.length ? chips.map(([id, label]) => `<span class="kyc-chip">${esc(label)}<button type="button" data-remove="${esc(id)}" aria-label="Remove filter ${esc(label)}">${glyph("close", 11)}</button></span>`).join("") + '<button type="button" class="kyc-link" data-act="clear-all">Clear all</button>' : "";
  }
  const quickIsCustom = () => activeQuick(state) === null;
  const optionLabel = (key, id) => geoOptions(lookups, key, { geo: Object.fromEntries(GEO_KEYS.map((k) => [k, null])) }).find(([v]) => String(v) === String(id))?.[1] ?? id;

  function changeState(next, { drawer = false } = {}) {
    state = next;
    renderSummary(); renderActiveFilters(); renderMeta();
    if (drawer) renderDrawer(true);
    els.scroll.scrollTop = 0;
    if (mode === "page" && matchMedia("(max-width: 640px)").matches && window.scrollY > els.scroll.getBoundingClientRect().top + window.scrollY) window.scrollTo({ top: Math.max(0, els.scroll.getBoundingClientRect().top + window.scrollY - 60) });
    loadList();
    persist();
  }

  // ---------------------------------------------------------------- filter drawer ---------------------------------------
  const sel = (name, label, options, value, extra = "") => `<label class="kyc-fld">${esc(label)}<select name="${name}" ${extra}>${options.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(value) ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`;
  function renderDrawer(soft = false) {
    const model = summaryModel(summary, rights), quick = activeQuick(state);
    const geo = lookups ? CLASS_DIMENSIONS.map(([key, label]) => sel(`geo:${key}`, label, [["", "Any"], ["unassigned", "Unassigned (not filled)"], ...geoOptions(lookups, key, state)], geoValue(state, key))).join("") : "";
    const check = (key, label) => `<label class="kyc-check"><input type="checkbox" data-missing="${key}" ${state.missing.includes(key) ? "checked" : ""}> ${esc(label)}</label>`;
    const html = `<header class="kyc-drawer-head"><span class="kyc-drawer-title">Filters</span><button type="button" class="kyc-ctl kyc-ctl-sq kyc-ctl-close" data-act="drawer-close" aria-label="Close filters" title="Close">${glyph("close", 14)}</button></header>
      <div class="kyc-drawer-body">
        <div class="kyc-ftitle">Show</div>
        <ul class="kyc-flist" role="radiogroup" aria-label="Quick view">${model.chips.map((c) => `<li><label data-quick="${c.id}" data-tone="${c.tone || ""}"><input type="radio" name="quick" value="${c.id}" ${quick === c.id ? "checked" : ""}><span>${esc(c.label)}</span><b>${c.count == null ? "—" : fmtInt(c.count)}</b></label></li>`).join("")}</ul>
        <section class="kyc-fsec"><div class="kyc-ftitle">Status detail</div><div class="kyc-fs"><div class="kyc-grid2">
          ${sel("lifecycle", "Lifecycle", LIFECYCLES, state.lifecycle)}${sel("verification", "Verification", VERIFICATIONS, state.verification)}
          ${sel("completeness", "Classification", [["all", "All"], ["complete", "Valid hierarchy"], ["incomplete", "Incomplete / invalid"]], state.completeness)}
          ${sel("partition", "Effective status", [["all", "All"], ["classified", "Active (valid)"], ["unclassified", "Not active"]], state.partition)}</div>
          <p class="kyc-hint">Completion % counts fields present. Only “valid hierarchy” means the classification can activate.</p></div></section>
        <section class="kyc-fsec"><div class="kyc-ftitle">Geography &amp; type</div><div class="kyc-fs">${lookups ? `<div class="kyc-grid2">${geo}</div>
          <p class="kyc-hint">Works for drafts and partly classified debtors. “Unassigned” finds debtors with that field empty.</p>` : '<p class="kyc-hint">Loading classification lists…</p>'}</div></section>
        <section class="kyc-fsec"><div class="kyc-ftitle">Not filled</div><div class="kyc-fs">
          <div class="kyc-checks"><p class="kyc-sub">Mandatory</p>${MANDATORY_FIELDS.map(([k, l]) => check(k, l)).join("")}<p class="kyc-sub">Optional</p>${OPTIONAL_FIELDS.map(([k, l]) => check(k, l)).join("")}</div>
          <div class="kyc-mode" ${state.missing.length > 1 ? "" : "hidden"}><span>Match</span>
            <label><input type="radio" name="missingMode" value="any" ${state.missingMode === "any" ? "checked" : ""}> Any selected field</label>
            <label><input type="radio" name="missingMode" value="all" ${state.missingMode === "all" ? "checked" : ""}> All selected fields</label></div></div></section>
      </div>
      <footer class="kyc-drawer-foot"><button type="button" class="kyc-ctl" data-act="clear-all">Reset</button><span class="kyc-meta" data-drawer-total></span><button type="button" class="kyc-ctl kyc-primary" data-act="drawer-close">Done</button></footer>`;
    if (soft && els.drawer.contains(document.activeElement) && els.drawer.querySelector(".kyc-drawer-body")) {
      // Keep focus: refresh only controls whose value changed elsewhere (cascades), never the control being used.
      const active = document.activeElement;
      const fresh = document.createElement("div"); fresh.innerHTML = html;
      els.drawer.querySelectorAll("select").forEach((s) => { const n = fresh.querySelector(`select[name="${s.name}"]`); if (n && s !== active) { s.innerHTML = n.innerHTML; } });
      els.drawer.querySelectorAll("[data-missing]").forEach((c) => { c.checked = state.missing.includes(c.dataset.missing); });
      els.drawer.querySelectorAll("input[name=quick]").forEach((r) => { r.checked = r.value === quick; });
      els.drawer.querySelectorAll("[data-quick] b").forEach((b) => { b.textContent = fresh.querySelector(`[data-quick="${b.parentElement.dataset.quick}"] b`)?.textContent ?? b.textContent; });
      els.drawer.querySelector(".kyc-mode").hidden = state.missing.length < 2;
      els.drawer.querySelectorAll("[name=missingMode]").forEach((r) => { r.checked = r.value === state.missingMode; });
      return;
    }
    els.drawer.innerHTML = html;
    renderMeta();
  }
  function closePops(except = "") {
    if (except !== "drawer" && drawerOpen) setDrawer(false, { focus: false });
    if (except !== "sort" && sortOpen) setSortMenu(false);
    if (except !== "keys" && keysOpen) setKeys(false);
    if (except !== "tools" && toolsOpen) setTools(false);
    if (except !== "export" && $("[data-export-menu]") && !$("[data-export-menu]").hidden) setExportMenu(false);
  }
  function setDrawer(open, { focus = true } = {}) {
    if (open) closePops("drawer");
    drawerOpen = open;
    els.drawer.hidden = !open;
    $("[data-act=drawer]").setAttribute("aria-expanded", String(open));
    host.classList.toggle("drawer-open", open);
    document.body.classList.toggle("kyc-sheet-lock", open && matchMedia("(max-width: 640px)").matches);
    if (open) { renderDrawer(); renderMeta(); els.drawer.querySelector("input:checked, select, input, button")?.focus(); }
    else if (focus) $("[data-act=drawer]").focus({ preventScroll: true });
  }
  function setKeys(open, { focus = false } = {}) {
    if (open) closePops("keys");
    keysOpen = open;
    $("[data-keys]").hidden = !open;
    $("[data-act=keys]").setAttribute("aria-expanded", String(open));
    if (open) $("[data-keys] [data-act=keys-close]")?.focus();
    else if (focus) $("[data-act=keys]").focus({ preventScroll: true });
  }
  function setTools(open, { focus = false } = {}) {
    if (open) closePops("tools");
    toolsOpen = open;
    $("[data-morehost]").classList.toggle("is-open", open);
    $("[data-act=tools-menu]").setAttribute("aria-expanded", String(open));
    document.body.classList.toggle("kyc-sheet-lock", open && matchMedia("(max-width: 640px)").matches);
    if (open) $("[data-tools] .kyc-ctl:not(.kyc-ctl-close)")?.focus();
    else if (focus) $("[data-act=tools-menu]").focus({ preventScroll: true });
  }
  const sortIcon = (key) => (key.startsWith("name_asc") ? "sortkey" : key.endsWith("_asc") ? "sortasc" : "sortdesc");
  function renderSort() {
    const all = sortsFor(), cur = all.find(([k]) => k === state.sort) || all[0];
    const btn = $("[data-sort-btn]");
    btn.innerHTML = `${glyph(sortIcon(cur[0]))}<span class="kyc-ctl-text">${esc(cur[1])}</span>`;
    btn.title = `Sort: ${cur[1]}`; btn.setAttribute("aria-label", `Sort, currently ${cur[1]}`);
    $("[data-sort-panel]").innerHTML = `<div class="kyc-pop-head"><strong>Sort</strong><button type="button" class="kyc-ctl kyc-ctl-sq kyc-ctl-close" data-act="sort-close" aria-label="Close sort" title="Close">${glyph("close", 14)}</button></div>
      <ul class="kyc-sort-list">${all.map(([k, l]) => `<li><label><input type="radio" name="sort" value="${k}" ${k === cur[0] ? "checked" : ""}>${glyph(sortIcon(k))}<span>${esc(l)}</span></label></li>`).join("")}</ul>`;
    const col = state.sort.startsWith("name_") ? "name" : state.sort.startsWith("completeness_") ? "completeness" : "", dir = state.sort.endsWith("_desc") ? "desc" : "asc";
    host.querySelectorAll("[data-sortcol]").forEach((b) => { b.dataset.dir = b.dataset.sortcol === col ? dir : ""; });
  }
  function setSortMenu(open, { focus = false } = {}) {
    if (open) closePops("sort");
    sortOpen = open;
    $("[data-sort-panel]").hidden = !open;
    $("[data-sort-btn]").setAttribute("aria-expanded", String(open));
    document.body.classList.toggle("kyc-sheet-lock", open && matchMedia("(max-width: 640px)").matches);
    if (open) $("[data-sort-panel]").querySelector("input:checked, input")?.focus();
    else if (focus) $("[data-sort-btn]").focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------- profile ---------------------------------------------
  function isDirty() {
    if (detail.status !== "ready") return false;
    const v = readValues();
    const fields = Object.keys(detail.initialValues).some((k) => String(v[k] ?? "") !== String(detail.initialValues[k] ?? ""));
    return fields || classChanged(detail.initialClass, detail.classValues);
  }
  function readValues() {
    const form = els.detail.querySelector("form");
    if (!form) return detail.values || {};
    const out = { ...detail.values };
    for (const el of form.elements) if (el.name && el.name !== "reason" && !el.name.startsWith("cls:")) out[el.name] = el.value;
    return out;
  }

  // A discard prompt for input that is not the profile form (new debtor, alias, bulk classification).
  const askDiscard = (message) => uiAskDiscard(host, message);
  const bulkIsDirty = () => detail.status === "bulk" && bulk?.step === "form" && [...els.detail.querySelectorAll("form select")].some((s) => s.value);
  const aliasIsDirty = () => !!aliasDraft && [...els.detail.querySelectorAll("[data-alias-form] input")].some((i) => !i.readOnly && i.value.trim());
  function leaveBulk() { bulk = null; detail = { status: "idle" }; setSelectMode(false); renderDetail(); host.dataset.pane = "list"; }
  async function closeModal() {
    if (newDebtor) { newDebtor.requestClose(); return; }
    if (detail.status === "bulk") { if (bulkIsDirty() && !(await askDiscard("The classification you chose for the selected debtors has not been reviewed."))) return; leaveBulk(); return; }
    if (aliasIsDirty() && !(await askDiscard("The alias you started typing will be lost."))) return;
    guard(() => { host.dataset.pane = "list"; els.list.querySelector(`.kyc-row[data-id="${selectedId}"]`)?.focus?.({ preventScroll: true }); });
  }
  // Keyboard focus belongs inside the open modal, so Esc and the shortcuts reach it even before a field is focused.
  function focusModal() { els.detail.tabIndex = -1; document.activeElement?.blur?.(); els.detail.focus({ preventScroll: true }); }
  function guard(proceed) {
    if (!isDirty()) { proceed(); return; }
    guardNext = proceed;
    const bar = els.detail.querySelector("[data-guard]");
    if (bar) { bar.hidden = false; bar.querySelector("button").focus(); }
  }

  async function openDebtor(id, { fromList = false, keepTab = false } = {}) {
    if (!rights.view || id == null) return;
    if (!keepTab) { detailTab = "profile"; aliasDraft = null; }
    historyView?.dispose(); historyView = null; bulk = null; newDebtor?.dispose(); newDebtor = null;
    selectedId = id;
    host.dataset.pane = "detail";
    focusModal();
    markSelected(); persist();
    const mine = ++detailSeq;
    detail = { status: "loading" };
    renderDetail();
    try {
      const data = await read("ei_debtor_profile", { p_id: id });
      if (mine !== detailSeq) return;
      if (!data) { detail = { status: "error", message: "Debtor profile unavailable." }; renderDetail(); return; }
      const classValues = classFromProfile(data, lookups);
      detail = { status: "ready", id, data, values: formFromProfile(data), initialValues: formFromProfile(data), classValues, initialClass: { ...classValues }, row: rows.find((r) => r.debtor_id === id) || null, errors: {}, notice: "" };
      renderDetail();
      if (fromList) els.detail.querySelector("[name=business_name], .kyc-cls select:not(:disabled)")?.focus?.({ preventScroll: true });
    } catch (error) {
      if (mine !== detailSeq) return;
      detail = { status: "error", message: debtorError(error) };
      renderDetail();
      await denied(error);
    }
  }

  function detailHeader(d) {
    const row = rowModel(d.row || { debtor_id: d.id, ledger_name: d.data.identity?.ledger_name, display_name: d.values.business_name || d.data.identity?.ledger_name || d.data.identity?.canonical_name });
    const status = statusLine(d.data);
    const idx = rows.findIndex((r) => r.debtor_id === d.id);
    const prev = neighbour(rows, d.id, -1), next = neighbour(rows, d.id, 1);
    const ledger = d.data.identity?.ledger_name;
    const prot = protection(d.data, rights);
    return `<header class="kyc-dh">
      <button type="button" class="kyc-btn kyc-icon kyc-back" data-act="back" aria-label="Back to register" title="Back to register (Esc)">${glyph("left")}<span class="kyc-lbl">Register</span></button>
      <div class="kyc-dh-main"><h2>${esc(d.values.business_name || ledger || d.data.identity?.canonical_name || row.name)}</h2>
        <p>${ledger && ledger !== d.values.business_name ? `Ledger: ${esc(ledger)} · ` : ""}ID ${esc(d.id)} · revision ${esc(d.data.revision ?? 0)}${d.data.identity?.identity_source ? ` · ${esc(d.data.identity.identity_source === "TALLY" ? "Tally origin" : "Application origin")}` : ""}</p></div>
      <nav class="kyc-dnav" aria-label="Debtor navigation"><span class="kyc-pos">${idx >= 0 ? `${idx + 1} of ${fmtInt(total)}` : ""}</span>
        <button type="button" class="kyc-btn kyc-icon" data-act="prev" aria-label="Previous debtor (Alt P)" title="Previous (Alt P)" ${prev == null ? "disabled" : ""}>${glyph("left")}</button>
        <button type="button" class="kyc-btn kyc-icon" data-act="next" aria-label="Next debtor (Alt N)" title="Next (Alt N)" ${next == null && rows.length >= total ? "disabled" : ""}>${glyph("right")}</button></nav>
      <div class="kyc-dh-strip">
        <div class="kyc-dh-badges" role="group" aria-label="Debtor state"><span class="kyc-badge tone-${status.tone}" title="Lifecycle status">Lifecycle: ${esc(status.label)}</span>
          <span class="kyc-badge tone-${(d.data.profile?.verification_status || "NONE") === "VERIFIED" ? "ok" : (d.data.profile?.verification_status === "REVIEW") ? "warn" : "neutral"}" title="Verification status">${prot.verified ? glyph("lock", 12) + " " : ""}Verification: ${esc(verificationLabel(d.data.profile?.verification_status || "NONE"))}</span>
          ${prot.amending ? '<span class="kyc-badge tone-warn" title="A verified profile was reopened for amendment and awaits re-verification">Amendment open</span>' : ""}
          <span class="kyc-badge tone-${d.data.classification_valid ? "ok" : "warn"}" title="Classification completeness">Classification: ${d.data.classification_valid ? "valid" : "incomplete"}</span>
          ${rights.edit ? "" : '<span class="kyc-badge tone-neutral">View only</span>'}<span class="kyc-dirty" data-dirty hidden>Unsaved changes</span></div>
        <div class="kyc-meters" aria-label="Completeness">${meterHtml(d)}</div></div></header>`;
  }

  const meterPart = (label, done, of, attr) => `<span class="kyc-meter ${done >= of ? "is-full" : ""}" ${attr}><span class="kyc-meter-l">${esc(label)} <b>${done}/${of}</b></span><span class="kyc-meter-bar"><i style="width:${of ? Math.round((done / of) * 100) : 0}%"></i></span></span>`;
  const meterHtml = (d) => meterPart("Classification", 6 - missingMandatory(d.classValues).length, 6, "data-meter-class") + meterPart("Profile", OPTIONAL_PROFILE.filter(([k]) => String(d.values[k] ?? "").trim()).length, OPTIONAL_PROFILE.length, "data-meter-prof");
  function classSelect([key, label, list, name]) {
    const v = detail.classValues;
    const choices = classificationOptions(lookups, key, v);
    const kerala = fixedState(lookups, v);
    const locked = key === "state_id" && !!kerala;
    const current = v[key];
    const gone = current && !choices.some((r) => String(r.id) === String(current));
    const old = gone && lookups?.[list]?.find((r) => String(r.id) === String(current));
    const ok = !!current;
    return `<label class="kyc-fld ${ok ? "is-set" : "is-missing"}"><span class="kyc-fld-l"><i class="kyc-dot" aria-hidden="true"></i>${esc(label)}<em>required</em></span>
      <select name="cls:${key}" aria-label="${esc(label)}" ${!protection(detail.data, rights).editable || locked || (!choices.length && !gone) ? "disabled" : ""} ${locked ? 'title="Kerala is fixed for IK"' : ""}>
        <option value="">Not set</option>${gone ? `<option value="${esc(current)}" selected>${esc(old?.[name] || current)} (unavailable)</option>` : ""}
        ${choices.map((r) => `<option value="${esc(r.id)}" ${String(r.id) === String(current) ? "selected" : ""}>${esc(r[name])}</option>`).join("")}</select></label>`;
  }

  function renderDetail() {
    const d = detail;
    if (d.status === "idle") {
      els.detail.innerHTML = `<div class="kyc-empty"><div class="kyc-empty-card"><h2>Select a debtor</h2><p>Choose a debtor from the register to complete the mandatory classification and optional profile details.</p>
        <ul><li>Use <kbd>Alt N</kbd> / <kbd>Alt P</kbd> to move through the register.</li><li><kbd>Ctrl Enter</kbd> saves and opens the next debtor.</li></ul></div></div>`;
      return;
    }
    if (d.status === "bulk") { els.detail.innerHTML = bulkHtml(); return; }
    if (d.status === "new") return; // mounted by mountNewDebtor
    if (d.status === "loading") { els.detail.innerHTML = '<div class="kyc-state" role="status"><span class="kyc-spin"></span> Loading profile…</div>'; return; }
    if (d.status === "error") { els.detail.innerHTML = `<div class="kyc-state is-error" role="alert">${esc(d.message)} <button type="button" class="kyc-btn" data-act="retry-detail">Retry</button></div>`; return; }
    const { data } = d;
    const prot = protection(data, rights);
    const editable = prot.editable;
    const ro = editable ? "" : "readonly";
    const status = data.status || "DRAFT";
    const active = status === "ACTIVE";
    const canInactivate = rights.edit && rights.lifecycle && active && !!data.profile;
    const missing = missingMandatory(d.classValues);
    const stateNames = (lookups?.states || []).filter((r) => r.is_active !== false).map((r) => r.state_name);
    const field = ([key, label, span, attrs = ""]) => `<label class="kyc-fld ${span}">${esc(label)}<input name="${key}" value="${esc(d.values[key] ?? "")}" ${attrs} ${ro} autocomplete="off"><small class="kyc-err" data-err="${key}" role="alert">${esc(d.errors?.[key] || "")}</small></label>`;
    const filled = OPTIONAL_PROFILE.filter(([k]) => String(d.values[k] ?? "").trim()).length;
    const canActivate = rights.edit && rights.lifecycle && !active;
    const guardHtml = `<div class="kyc-guard" data-guard hidden role="alertdialog" aria-modal="true" aria-label="Unsaved changes"><div class="kyc-guard-card"><i class="kyc-guard-ico">${glyph("alert", 20)}</i><b>Discard unsaved changes?</b><span>You have edited this debtor but not saved. Save first, discard the edits, or keep editing.</span><div class="kyc-guard-btns"><button type="button" class="kyc-btn kyc-primary" data-act="guard-save">Save &amp; continue</button><button type="button" class="kyc-btn kyc-danger-solid" data-act="guard-discard">Discard changes</button><button type="button" class="kyc-btn" data-act="guard-stay">Keep editing</button></div></div></div>`;
    const profileHtml = `      ${lockBanner(prot)}${d.conflict ? conflictHtml(d.conflict) : ""}${d.notice ? `<div class="kyc-banner" role="status">${esc(d.notice)}</div>` : ""}
      <div class="kyc-pbody">
      <form class="kyc-form ${editable ? "" : "is-readonly"}" novalidate>
        <section class="kyc-sec kyc-required" id="kycSecClass" aria-label="Mandatory classification">
          <header><h3>Classification</h3><span class="kyc-tag is-req">Mandatory</span><span class="kyc-ready ${missing.length ? "is-warn" : "is-ok"}" data-ready>${missing.length ? `${6 - missing.length} of 6 set · missing ${esc(missing.map((m) => m.label).join(", "))}` : "All 6 set"}</span></header>
          <div class="kyc-cls kyc-grid3" data-cls>${CLASS_DIMENSIONS.map(classSelect).join("")}</div>
          <p class="kyc-hint">Pick in order: Region → Godown → State → District → Area, then Debtor type. Drafts may leave any empty; activation needs all six.</p></section>
        <section class="kyc-sec" id="kycSecProfile" aria-label="Profile details"><header><h3>Profile details</h3><span class="kyc-tag">Optional</span><span class="kyc-ready" data-filled>${filled} of ${OPTIONAL_PROFILE.length} filled</span></header>
          <div class="kyc-grid3">${OPTIONAL_PROFILE.map(field).join("")}</div><datalist id="kyc-state-names">${stateNames.map((n) => `<option value="${esc(n)}"></option>`).join("")}</datalist>
          <label class="kyc-fld kyc-notes">Notes<textarea name="notes" rows="2" ${ro}>${esc(d.values.notes ?? "")}</textarea></label>
          <p class="kyc-hint">Empty stays empty (NULL); nothing is filled in for you. Emptying a stored value and saving clears it.</p></section>
        <section class="kyc-sec" id="kycSecVerify" aria-label="Verification"><header><h3>Verification</h3><span class="kyc-tag">${rights.lifecycle ? "Supervisor" : "Read only"}</span></header>
          <div class="kyc-grid3"><div class="kyc-fld"><span class="kyc-fld-l">Verification status</span><b class="kyc-static" data-verif>${prot.verified ? glyph("lock", 13) + " " : ""}${esc(verificationLabel(data.profile?.verification_status || "NONE"))}${prot.amending ? " · amendment open" : ""}</b></div></div>
          <p class="kyc-hint">Verification is its own supervisor operation (it needs the separate lifecycle permission) and is never changed together with other edits. It is separate from Active status and from classification completeness.</p></section>
      ${rights.edit ? `<footer class="kyc-actions kyc-sec" id="kycSecSave"><header><h3>Reason &amp; save</h3><span class="kyc-tag">Audited</span></header><label class="kyc-reason"><span>Reason for change (required, recorded in the audit history)</span><input name="reason" list="kyc-reasons" aria-label="Reason for change" value="${esc(reason || REASON_PROFILE)}" maxlength="2000" placeholder="Reason for change (required · audit) e.g. Marketing KYC completion" autocomplete="off"></label>
        <datalist id="kyc-reasons"><option value="Marketing KYC completion"></option><option value="Supervisor verification"></option><option value="Classification corrected"></option><option value="KYC details updated"></option></datalist>
        <p class="kyc-err kyc-form-err" data-form-err role="alert"></p>
        <div class="kyc-buttons">${editable ? `<button type="button" class="kyc-btn" data-act="save" title="Ctrl S">${!data.profile ? "Create draft" : active ? "Save changes" : status === "INACTIVE" ? "Save" : "Save draft"}</button>
          <button type="button" class="kyc-btn ${canActivate ? "" : "kyc-primary"}" data-act="save-next" title="Ctrl Enter">Save &amp; Next</button>` : ""}
          ${prot.canReopen ? `<button type="button" class="kyc-btn kyc-primary" data-act="reopen" title="Reopen this verified profile for amendment (audited)">${glyph("lock", 14)} Reopen for amendment…</button>` : ""}
          ${prot.canVerify ? `<button type="button" class="kyc-btn" data-act="verify" title="Verify this profile (status-only, supervisor)">${glyph("check", 14)} ${prot.amending ? "Re-verify" : "Mark verified"}</button>` : ""}
          ${canInactivate ? `<button type="button" class="kyc-btn kyc-danger" data-act="inactivate" title="Mark this debtor inactive (supervisor, audited)">Inactivate…</button>` : ""}
          ${canActivate ? `<button type="button" class="kyc-btn kyc-primary" data-act="activate-next" ${missing.length ? `disabled title="Complete all six mandatory fields first"` : ""}>${status === "INACTIVE" ? "Reactivate" : "Activate"} &amp; Next</button>` : ""}</div></footer>` : ""}
      </form></div>`;
    const tabBody = detailTab === "identity" ? identityHtml(d) : detailTab === "history" ? '<div class="kyc-pbody"><div class="kyc-bform"><section class="kyc-sec" aria-label="Debtor history"><header><h3>Debtor history</h3><span class="kyc-tag">Audit trail</span></header><div data-history-host></div></section></div></div>' : profileHtml;
    els.detail.innerHTML = `${detailHeader(d)}${detailTabs()}${guardHtml}${tabBody}`;
    if (detailTab === "history") showDetailHistory();
    syncDirty();
  }

  function lockBanner(prot) {
    if (!prot.protectedRecord) return "";
    const text = prot.verified
      ? (prot.canAmend ? "Verified profile — locked. Reopen it for amendment (with a reason) to make changes; a supervisor must verify it again afterwards."
        : "Verified profile — locked. Verified records cannot be changed by ordinary KYC editing. A user with the Verified Profile Amendment permission can reopen it.")
      : (prot.canAmend ? "Amendment open — you can edit this profile. ACTIVE status is kept while the classification stays valid; a lifecycle supervisor re-verifies it when you are done."
        : "Amendment in progress — locked. An authorised user has reopened this verified profile; it stays locked to ordinary editing until it is verified again.");
    return `<div class="kyc-lock ${prot.canAmend && !prot.verified ? "is-open" : ""}" role="note" data-lock>${glyph(prot.canAmend && !prot.verified ? "edit" : "lock", 16)}<span>${esc(text)}</span></div>`;
  }

  function conflictHtml(c) {
    const names = c.conflicts.map((k) => FIELD_LABEL[k] || CLASS_DIMENSIONS.find(([key]) => key === k)?.[1] || k.replace(/_/g, " "));
    return `<div class="kyc-conflict" role="alert"><b>This profile changed since you opened it.</b>
      <p>${c.theirChanges} field${c.theirChanges === 1 ? " was" : "s were"} changed by someone else${names.length ? `; your edits differ on: ${esc(names.join(", "))}` : "; none of your edits overlap"}. Nothing was overwritten.</p>
      <div class="kyc-conflict-actions"><button type="button" class="kyc-btn" data-act="conflict-mine">Keep my edits on the latest version</button><button type="button" class="kyc-btn" data-act="conflict-theirs">Reload latest, discard mine</button></div></div>`;
  }

  function syncDirty() {
    const dirty = isDirty();
    const flag = els.detail.querySelector("[data-dirty]"); if (flag) flag.hidden = !dirty;
    host.querySelector('[data-section-tab="register"]')?.classList.toggle("is-dirty", dirty);
    const filledEl = els.detail.querySelector("[data-filled]");
    if (filledEl && detail.status === "ready") filledEl.textContent = `${OPTIONAL_PROFILE.filter(([k]) => String(readValues()[k] ?? "").trim()).length} of ${OPTIONAL_PROFILE.length} filled`;
    if (detail.status === "ready") {
      const n = OPTIONAL_PROFILE.filter(([k]) => String(readValues()[k] ?? "").trim()).length;
      const mp = els.detail.querySelector("[data-meter-prof]");
      if (mp) { mp.querySelector("b").textContent = `${n}/${OPTIONAL_PROFILE.length}`; mp.querySelector("i").style.width = `${Math.round((n / OPTIONAL_PROFILE.length) * 100)}%`; mp.classList.toggle("is-full", n >= OPTIONAL_PROFILE.length); }
    }
  }
  function syncClass() {
    const root = els.detail.querySelector("[data-cls]"); if (!root) return;
    const tmp = document.createElement("div"); tmp.innerHTML = CLASS_DIMENSIONS.map(classSelect).join("");
    const fresh = [...tmp.children];
    [...root.children].forEach((label, i) => {
      const select = label.querySelector("select"), next = fresh[i].querySelector("select");
      const value = next.value; select.replaceChildren(...next.children); select.value = value; select.disabled = next.disabled; label.className = fresh[i].className;
    });
    const missing = missingMandatory(detail.classValues);
    const mc = els.detail.querySelector("[data-meter-class]");
    if (mc) { mc.querySelector("b").textContent = `${6 - missing.length}/6`; mc.querySelector("i").style.width = `${Math.round(((6 - missing.length) / 6) * 100)}%`; mc.classList.toggle("is-full", !missing.length); }
    const ready = els.detail.querySelector("[data-ready]");
    ready.className = `kyc-ready ${missing.length ? "is-warn" : "is-ok"}`;
    ready.textContent = missing.length ? `${6 - missing.length} of 6 set · missing ${missing.map((m) => m.label).join(", ")}` : "All 6 set";
    const act = els.detail.querySelector("[data-act=activate-next]"); if (act) { act.disabled = missing.length > 0; if (missing.length) act.title = "Complete all six mandatory fields first"; else act.removeAttribute("title"); }
  }

  const stateNamesList = () => (lookups?.states || []).filter((r) => r.is_active !== false).map((r) => r.state_name);
  function showErrors(errors) {
    detail.errors = errors;
    els.detail.querySelectorAll("[data-err]").forEach((s) => { s.textContent = errors[s.dataset.err] || ""; const c = els.detail.querySelector(`[name="${s.dataset.err}"]`); c?.setAttribute("aria-invalid", errors[s.dataset.err] ? "true" : "false"); });
  }
  const formError = (message) => { const el = els.detail.querySelector("[data-form-err]"); if (el) el.textContent = message || ""; if (message) el?.scrollIntoView({ block: "nearest" }); };
  const setBusy = (busy) => { detail.saving = busy; els.detail.querySelectorAll(".kyc-buttons button").forEach((b) => { if (busy) b.disabled = true; else b.disabled = b.dataset.act === "activate-next" && missingMandatory(detail.classValues).length > 0; }); };

  // action: SAVE | ACTIVATE; then: "stay" | "next" | function (guard continuation)
  async function save(action, then = "stay") {
    if (detail.status !== "ready" || !rights.edit || detail.saving) return false;
    if (action === "SAVE" && !protection(detail.data, rights).editable) { formError("This profile is locked. It cannot be edited."); return false; }
    const values = readValues();
    detail.values = values;
    const reasonInput = els.detail.querySelector("[name=reason]");
    reason = (reasonInput?.value || "").trim();
    const built = buildSave({ data: { ...detail.data, identity: detail.data.identity || { id: detail.id } }, values, initialValues: detail.initialValues, classValues: detail.classValues, initialClass: detail.initialClass, action, reason, stateNames: stateNamesList() });
    showErrors(built.errors); formError("");
    const bad = Object.keys(built.errors);
    if (bad.length) { els.detail.querySelector(`[name="${bad[0]}"]`)?.focus(); formError(`Check ${bad.length === 1 ? "the highlighted field" : bad.length + " highlighted fields"} and save again. Nothing was saved.`); return false; }
    if (action === "ACTIVATE") {
      const missing = missingMandatory(detail.classValues);
      if (missing.length) { formError(`Activation needs: ${missing.map((m) => m.label).join(", ")}.`); return false; }
    } else if (!built.changed && detail.data.profile) { formError("No changes to save."); if (then === "next") goNext(); return false; }
    if (!reason) { reasonInput?.focus(); reasonInput?.classList.add("is-invalid"); formError("Enter a reason (recorded in the audit history)."); return false; }
    try { storage.setItem(STORAGE_KEY + ".reason", reason); } catch { /* ignore */ }
    built.args.p_id = detail.id;
    setBusy(true);
    try {
      await read("ei_debtor_save", built.args);
    } catch (error) {
      setBusy(false);
      return handleSaveError(error);
    }
    setBusy(false);
    const name = detail.values.business_name || detail.data.identity?.ledger_name || "Debtor";
    onChange?.({ id: detail.id, action });
    toast(`${action === "ACTIVATE" ? "Activated" : "Saved"} · ${name}${built.cleared.length ? ` (${built.cleared.length} value${built.cleared.length === 1 ? "" : "s"} cleared)` : ""}`);
    const id = detail.id;
    refreshAfterSave(id);
    if (then === "next") { if (!(await goNext(true))) await openDebtor(id); }
    else if (typeof then === "function") then();
    else await openDebtor(id);
    return true;
  }

  // Supervisor-only status change (separate lifecycle permission). The server accepts INACTIVATE only on an ACTIVE debtor and only with
  // no classification or profile patch, so pending edits must be saved or discarded first; it is audited with the mandatory reason.
  async function inactivate() {
    if (detail.status !== "ready" || !rights.edit || !rights.lifecycle || detail.saving) return false;
    const reasonInput = els.detail.querySelector("[name=reason]");
    reason = (reasonInput?.value || "").trim();
    if (isDirty()) { formError("Save or discard your edits first. Inactivation changes the status only."); return false; }
    if (!reason) { reasonInput?.focus(); reasonInput?.classList.add("is-invalid"); formError("Enter a reason (recorded in the audit history)."); return false; }
    const name = detail.values.business_name || detail.data.identity?.ledger_name || "this debtor";
    if (!window.confirm(`Inactivate ${name}?
It leaves the active register until a supervisor reactivates it. Reason: ${reason}`)) return false;
    formError("");
    setBusy(true);
    try {
      await read("ei_debtor_save", { p_id: detail.id, p_revision: Number(detail.data.revision) || 0, p_class: null, p_profile: null, p_action: "INACTIVATE", p_reason: reason });
    } catch (error) { setBusy(false); return handleSaveError(error); }
    setBusy(false);
    onChange?.({ id: detail.id, action: "INACTIVATE" });
    toast(`Inactivated · ${name}`);
    const id = detail.id;
    refreshAfterSave(id);
    await openDebtor(id);
    return true;
  }

  // Status-only operations on a protected profile (no class or profile patch): REOPEN for an authorised amendment user, and a separate
  // verification request for a lifecycle supervisor. Each needs the current revision and an explicit reason; the server decides.
  async function statusOnly(kind) {
    const prot = protection(detail.data, rights);
    if (detail.status !== "ready" || detail.saving || !(kind === "REOPEN" ? prot.canReopen : prot.canVerify)) return false;
    const reasonInput = els.detail.querySelector("[name=reason]");
    reason = (reasonInput?.value || "").trim();
    if (isDirty()) { formError(kind === "REOPEN" ? "Save or discard your edits first. Reopening changes the status only." : "Save or discard your edits first. Verification is a separate, status-only operation."); return false; }
    if (!reason) { reasonInput?.focus(); reasonInput?.classList.add("is-invalid"); formError("Enter a reason (recorded in the audit history)."); return false; }
    formError(""); setBusy(true);
    const args = kind === "REOPEN"
      ? { p_id: detail.id, p_revision: Number(detail.data.revision) || 0, p_class: null, p_profile: null, p_action: "REOPEN", p_reason: reason }
      : { p_id: detail.id, p_revision: Number(detail.data.revision) || 0, p_class: null, p_profile: { verification_status: "VERIFIED" }, p_action: "SAVE", p_reason: reason };
    try { await read("ei_debtor_save", args); }
    catch (error) {
      setBusy(false);
      if (String(error?.code) === "40001") { toast("This profile changed since you opened it. The latest version was loaded — check it and try again.", "warn"); await openDebtor(detail.id, { keepTab: true }); return false; }
      if (await denied(error)) { formError("Your permission changed. The workbench has been updated."); return false; }
      formError(debtorError(error)); return false;
    }
    setBusy(false);
    onChange?.({ id: detail.id, action: kind });
    toast(kind === "REOPEN" ? "Reopened for amendment." : "Verified.");
    const id = detail.id; refreshAfterSave(id); await openDebtor(id, { keepTab: true });
    return true;
  }

  async function handleSaveError(error) {
    if (String(error?.code) === "40001") {
      try {
        const latest = await read("ei_debtor_profile", { p_id: detail.id });
        detail.conflict = reconcile({ initialValues: detail.initialValues, values: detail.values, initialClass: detail.initialClass, classValues: detail.classValues, latest, lookups });
        detail.latest = latest;
        const keep = { values: detail.values, classValues: detail.classValues };
        renderDetail(); // values live in detail; re-render keeps the person's edits visible
        void keep;
      } catch { formError("This record changed. Reload the current version and reconcile your edits."); }
      return false;
    }
    if (await denied(error)) { formError("Your permission changed. The workbench has been updated."); return false; }
    const key = ["22023", "23514"].includes(String(error?.code)) ? fieldFromServerError(error) : "";
    if (key && els.detail.querySelector(`[name="${key}"]`)) {
      showErrors({ ...detail.errors, [key]: normalizeField(key, "x").error || "The server rejected this value." });
      els.detail.querySelector(`[name="${key}"]`).focus();
      formError("The server rejected a field value. Correct the highlighted field and save again. Nothing was saved.");
    } else formError(debtorError(error));
    return false;
  }

  async function resolveConflict(keepMine) {
    const c = detail.conflict; if (!c) return;
    const latest = detail.latest;
    if (keepMine) {
      // Only the fields the person actually edited stay theirs; every untouched field adopts the latest saved value, so a colleague's
      // change to a field they never touched is never reverted by the next save.
      const theirValues = formFromProfile(latest), theirClass = classFromProfile(latest, lookups);
      const mineValues = Object.fromEntries(Object.keys(theirValues).map((k) => [k, detail.values[k] !== detail.initialValues[k] ? detail.values[k] : theirValues[k]]));
      const mineClass = { ...theirClass };
      for (const [key] of CLASS_DIMENSIONS) if (String(detail.classValues[key] ?? "") !== String(detail.initialClass[key] ?? "")) mineClass[key] = detail.classValues[key];
      detail = { ...detail, data: latest, initialValues: theirValues, initialClass: { ...theirClass }, values: mineValues, classValues: withFixedState(lookups, mineClass), conflict: null, latest: null, notice: "Latest version loaded. Your edits are kept on top of it and are still unsaved; review and save again." };
    } else {
      const v = formFromProfile(latest), cv = classFromProfile(latest, lookups);
      detail = { ...detail, data: latest, values: v, initialValues: v, classValues: cv, initialClass: { ...cv }, conflict: null, latest: null, notice: "Latest version loaded." };
    }
    renderDetail();
    refreshAfterSave(detail.id);
  }

  async function refreshAfterSave(id) {
    const row = rows.find((r) => r.debtor_id === id);
    try {
      const [one, head] = await Promise.all([
        read("ei_debtor_kyc_register_page", { p_search: row?.ledger_name || row?.display_name || "", p_limit: 50, p_offset: 0, p_sort: "name_asc" }),
        read("ei_debtor_kyc_register_page", registerArgs(state, { limit: 1, offset: 0 })),
      ]);
      summary = head.summary; filtered = head.filtered_summary; total = Number(head.total_rows) || 0;
      const fresh = (one.rows || []).find((r) => r.debtor_id === id);
      const index = rows.findIndex((r) => r.debtor_id === id);
      if (fresh && index >= 0) {
        rows[index] = fresh;
        const li = els.list.querySelector(`[data-id="${id}"]`);
        if (li) { li.outerHTML = rowHtml(fresh, index); markSelected(); }
      }
      if (detail.status === "ready" && detail.id === id) detail.row = rows[index] || detail.row;
      renderSummary(); renderMeta(); renderMore();
    } catch (error) { toast("Saved. The register could not be refreshed; use Refresh.", "warn"); await denied(error); }
  }

  async function goNext(afterSave = false) {
    let next = neighbour(rows, selectedId, 1);
    if (next == null && rows.length < total) { await loadMore(); next = neighbour(rows, selectedId, 1); }
    if (next == null) { if (!afterSave) toast("End of register", "warn"); else toast("That was the last debtor in this register.", "warn"); return false; }
    await openDebtor(next, { fromList: false });
    els.detail.querySelector(".kyc-cls select:not(:disabled), [name=business_name]")?.focus({ preventScroll: true });
    els.list.querySelector(`[data-id="${next}"]`)?.scrollIntoView({ block: "nearest" });
    return true;
  }
  async function goPrev() {
    const prev = neighbour(rows, selectedId, -1);
    if (prev == null) return;
    await openDebtor(prev);
    els.list.querySelector(`[data-id="${prev}"]`)?.scrollIntoView({ block: "nearest" });
  }

  // ---------------------------------------------------------------- detail tabs: profile · identity · history ---------------
  const detailTabList = () => [["profile", "Profile"], ...(rights.identity?.view ? [["identity", "Aliases"]] : []), ...(rights.audit?.view ? [["history", "History"]] : [])];
  function detailTabs() {
    const tabs = detailTabList();
    if (tabs.length < 2) return "";
    return `<div class="kyc-dtabs" role="tablist" aria-label="Debtor sections"><span class="kyc-subpick"><select data-dtab-select aria-label="Debtor section">${tabs.map(([key, label]) => `<option value="${key}" ${key === detailTab ? "selected" : ""}>${esc(label)}</option>`).join("")}</select>${glyph("chevron", 16)}</span>${tabs.map(([key, label]) => `<button type="button" role="tab" data-dtab="${key}" aria-selected="${key === detailTab}">${esc(label)}</button>`).join("")}</div>`;
  }
  function setDetailTab(tab) {
    if (detail.status !== "ready" || tab === detailTab || !detailTabList().some(([k]) => k === tab)) return;
    detail.values = readValues();
    detailTab = tab; aliasDraft = null;
    renderDetail();
  }
  let historyView = null;
  function showDetailHistory() {
    const hostEl = els.detail.querySelector("[data-history-host]"); if (!hostEl) return;
    historyView?.dispose();
    const entities = DEBTOR_AUDIT.filter(([key]) => rights.identity?.view || !["ei_debtor", "ei_debtor_alias"].includes(key));
    historyView = mountHistory(hostEl, { read, entities, id: detail.id, lookups, title: "Debtor history" });
  }
  function identityHtml(d) {
    const aliases = d.data.aliases || [];
    const canAlias = rights.edit && rights.identity?.edit;
    return `<div class="kyc-pbody"><div class="kyc-bform" aria-label="Ledger aliases">
      <section class="kyc-sec" aria-label="Ledger aliases"><header><h3>Ledger aliases</h3><span class="kyc-tag">${aliases.length} linked</span></header>
        <p class="kyc-hint">Ledger names linked to this debtor. Existing aliases can be deactivated or reactivated; new ledgers are linked through <b>Tally ledgers</b> review. A debtor created in the application has no ledger until one is linked.</p>
        ${aliases.length ? `<ul class="kyc-aliases">${aliases.map((a, i) => `<li><span class="kyc-alias-ico">${glyph("link", 14)}</span><span class="kyc-alias-name">${esc(a.source_name)}</span>${uiBadge(a.is_primary ? "Primary" : a.is_active ? "Active" : "Inactive", a.is_primary || a.is_active ? "ok" : "neutral")}${canAlias && !a.is_primary ? `<button type="button" class="kyc-btn" data-alias-toggle="${i}">${a.is_active ? "Inactivate" : "Reactivate"}</button>` : ""}</li>`).join("")}</ul>` : stateBox(d.data.identity?.ledger_name ? "No aliases recorded." : "No Tally ledger linked. No aliases recorded.")}
      </section>
      ${canAlias ? (aliasDraft ? `<section class="kyc-sec" id="kycSecSave" aria-label="Alias change"><header><h3>${aliasDraft.existing ? (aliasDraft.existing.is_active ? "Inactivate alias" : "Reactivate alias") : "Add ledger alias"}</h3><span class="kyc-tag">Audited</span></header>
        <form class="kyc-aform" data-alias-form novalidate><div class="kyc-grid2">${fieldInput("party", "Observed ledger name", aliasDraft.existing?.source_name || "", { req: !aliasDraft.existing, attrs: aliasDraft.existing ? "readonly" : "", cls: "kyc-w2" })}${reasonField(reason || REASON_ALIAS)}</div>
        <p class="kyc-err" data-alias-err role="alert"></p><div class="kyc-buttons"><button type="button" class="kyc-btn" data-alias-cancel>Cancel</button><button type="submit" class="kyc-btn kyc-primary">Confirm</button></div></form></section>` : "") : ""}
    </div></div>`;
  }
  async function submitAlias(form) {
    const err = els.detail.querySelector("[data-alias-err]"), v = Object.fromEntries(new FormData(form));
    err.textContent = "";
    if (!String(v.party || "").trim()) { err.textContent = "Enter the observed ledger name."; return; }
    if (!String(v.reason || "").trim()) { err.textContent = "Enter a reason (recorded in the audit history)."; return; }
    const existing = aliasDraft.existing, buttons = [...form.querySelectorAll("button")]; buttons.forEach((b) => { b.disabled = true; });
    try { await read("ei_debtor_alias_set", { p_id: detail.id, p_party: v.party.trim(), p_active: existing ? !existing.is_active : true, p_revision: existing?.revision ?? 0, p_reason: v.reason.trim() }); }
    catch (error) {
      buttons.forEach((b) => { b.disabled = false; });
      err.textContent = debtorError(error);
      if (String(error?.code) === "40001") { err.insertAdjacentHTML("beforeend", ' <button type="button" class="kyc-btn" data-alias-reload>Reload current version</button>'); err.querySelector("[data-alias-reload]").onclick = () => { aliasDraft = null; openDebtor(detail.id, { keepTab: true }); }; }
      else await denied(error);
      return;
    }
    toast("Ledger alias updated."); aliasDraft = null; onChange?.({ id: detail.id, action: "ALIAS" });
    await openDebtor(detail.id, { keepTab: true });
  }

  // ---------------------------------------------------------------- new debtor (independent canonical identity) -----------
  function openNewDebtor() {
    if (!(rights.edit && rights.identity?.edit)) return;
    guard(() => {
      historyView?.dispose(); historyView = null; selectedId = null; bulk = null; markSelected(); newDebtor?.dispose();
      detail = { status: "new" }; host.dataset.pane = "detail"; els.detail.innerHTML = "";
      newDebtor = mountNewDebtor(els.detail, {
        read, toast, initialReason: reason || REASON_NEW, confirmDiscard: askDiscard,
        onCancel: () => { newDebtor?.dispose(); newDebtor = null; detail = { status: "idle" }; renderDetail(); host.dataset.pane = "list"; },
        onOpen: (id) => { newDebtor?.dispose(); newDebtor = null; detail = { status: "idle" }; openDebtor(id, { fromList: true }); },
        onCreated: async (id, why) => {
          newDebtor?.dispose(); newDebtor = null; reason = why === REASON_NEW ? "" : why; onChange?.({ id, action: "CREATE" });
          detail = { status: "idle" };
          await loadList({ keepCount: rows.length });
          await openDebtor(id, { fromList: true });
        },
        onDenied: (error) => denied(error),
      });
    });
  }

  // ---------------------------------------------------------------- CSV export (KYC view + KYC export; no Finance permission) ----
  const stamp = () => toIst();
  function setExportMenu() { /* export is a single action now; kept so the popover bookkeeping stays uniform */ }
  function syncExportButton() {
    const btn = $("[data-act=export]"); if (!btn) return;
    btn.disabled = exporting; btn.setAttribute("aria-busy", String(exporting));
    btn.title = exporting ? "Preparing the export…" : hasFilters(state) ? `Export all ${fmtInt(total)} debtors matching the current filters as CSV` : `Export the whole register (${fmtInt(total)} debtors) as CSV`;
  }
  async function exportCsv(entire) {
    if (!rights.export || exporting) return;
    exporting = true; syncExportButton();
    toast("Preparing export…", "ok");
    try {
      const out = await read("ei_debtor_kyc_export", exportArgs(state, { entire }));
      const csv = out?.csv;
      if (typeof csv !== "string") throw Object.assign(new Error("The server returned no export."), { code: "XX000" });
      // Saved exactly as received: UTF-8 text, no re-serialisation and no change to the approved fields.
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = `debtor-kyc-${entire || !hasFilters(state) ? "register" : "register-filtered"}-${stamp()}.csv`;
      document.body.append(a); a.click(); a.remove(); later(() => URL.revokeObjectURL(url), 4000);
      const n = Number(out.row_count) || 0;
      toast(`Exported ${fmtInt(n)} ${n === 1 ? "debtor" : "debtors"} to CSV.`);
    } catch (error) {
      if (String(error?.code) === "54000") toast("Too many debtors to export at once (limit 10,000). Narrow the filters — for example by region, state, lifecycle or verification — and export again.", "error");
      else if (!(await denied(error))) toast(debtorError(error), "error");
    } finally { exporting = false; syncExportButton(); }
  }

  // ---------------------------------------------------------------- bulk classification (select mode) ------------------------
  const bulkCount = () => bulkSel.size;
  function renderBulkBar() {
    const bar = $("[data-bulkbar]"); if (!bar) return;
    bar.hidden = !selectMode;
    $("[data-bulk-count]").innerHTML = bulkCount() ? `${bulkCount()} selected` : '<span class="kyc-long">Tick debtors to classify</span><span class="kyc-short">Tick debtors</span>';
    const lockedLoaded = rows.filter((r) => r.debtor_id != null && rowModel(r).locked).length, pickable = rows.filter((r) => r.debtor_id != null && !rowModel(r).locked).length;
    $("[data-bulk-hint]").textContent = !rows.length ? "" : pickable ? `${fmtInt(pickable)} selectable${lockedLoaded ? ` · ${fmtInt(lockedLoaded)} verified (locked) cannot be selected` : ""}` : lockedLoaded ? "All loaded debtors are verified and locked. Try the Drafts view in Filters." : "";
    bar.querySelector("[data-act=bulk]").disabled = !bulkCount();
    const allBtn = bar.querySelector("[data-bulk-all]"); allBtn.innerHTML = `<span class="kyc-long">Select all</span><span class="kyc-short">All</span> (${fmtInt(pickable)})`; allBtn.disabled = !pickable;
    allBtn.title = `Tick every unlocked debtor in the list shown (${fmtInt(pickable)}); verified records stay unticked`;
    bar.querySelector("[data-act=bulk-clear]").disabled = !bulkCount();
    const toggle = $("[data-act=select-mode]"); if (toggle) { toggle.setAttribute("aria-pressed", String(selectMode)); toggle.classList.toggle("is-active", selectMode); toggle.querySelector(".kyc-ctl-text").textContent = selectMode ? "Done selecting" : "Select"; }
  }
  function setSelectMode(on) { selectMode = on && rights.edit; if (!selectMode) bulkSel.clear(); $("[data-thead]")?.classList.toggle("has-pick", selectMode); renderRows(true); renderBulkBar(); }
  function openBulk() {
    if (!bulkCount()) return;
    guard(() => {
      historyView?.dispose(); historyView = null; selectedId = null; markSelected();
      bulk = { step: "form", assignment: {}, action: rights.lifecycle ? "ACTIVATE" : "SAVE", reason: reason || REASON_BULK, profiles: [], results: [] };
      detail = { status: "bulk" }; host.dataset.pane = "detail"; renderDetail(); focusModal();
    });
  }
  const bulkClassHtml = (values) => CLASS_DIMENSIONS.map(([key, label, list, name]) => {
    const choices = classificationOptions(lookups, key, values), kerala = fixedState(lookups, values), locked = key === "state_id" && !!kerala;
    return `<label class="kyc-fld"><span class="kyc-fld-l">${esc(label)}<em>required to activate</em></span><select name="cls:${key}" ${locked || !choices.length ? "disabled" : ""}><option value="">Not set</option>${choices.map((r) => `<option value="${esc(r.id)}" ${String(r.id) === String(values[key]) ? "selected" : ""}>${esc(r[name])}</option>`).join("")}</select></label>`;
  }).join("");
  function bulkHtml() {
    const entries = [...bulkSel.values()], b = bulk;
    const head = (title, sub) => `<header class="kyc-dh"><button type="button" class="kyc-btn kyc-icon kyc-back" data-act="back" aria-label="Back to register" title="Back to register (Esc)">${glyph("left")}<span class="kyc-lbl">Register</span></button><div class="kyc-dh-main"><h2>${title}</h2><p>${sub || `${entries.length} ${entries.length === 1 ? "debtor" : "debtors"} selected`}</p></div></header>`;
    const chips = `<div class="kyc-chips">${entries.slice(0, 12).map((r) => `<span class="kyc-chip">${esc(r.display_name || r.ledger_name)}</span>`).join("")}${entries.length > 12 ? `<span class="kyc-chip is-more">+${entries.length - 12} more</span>` : ""}</div>`;
    if (b.step === "form") return `${head("Bulk classification")}<div class="kyc-pbody"><form class="kyc-bform kyc-bulk" data-bulk-form novalidate>
      <section class="kyc-sec" aria-label="Selected debtors"><header><h3>Selected debtors</h3><span class="kyc-tag">${entries.length}</span></header>${chips}</section>
      <section class="kyc-sec kyc-required" aria-label="Classification to apply"><header><h3>Classification to apply</h3><span class="kyc-tag is-req">Same for all</span></header><div class="kyc-grid3" data-bulk-cls>${bulkClassHtml(b.assignment)}</div>
        <p class="kyc-hint">Verified records and open amendments are never offered here — change those one at a time through an authorised amendment. Activation needs all six fields and a valid hierarchy; the server decides each debtor.</p></section>
      <section class="kyc-sec" id="kycSecSave" aria-label="Action and reason"><header><h3>Action &amp; reason</h3><span class="kyc-tag">Audited</span></header>
        <div class="kyc-grid2">${fieldSelect("action", "Lifecycle action", rights.lifecycle ? [["ACTIVATE", "Activate"], ["SAVE", "Save classification"]] : [["SAVE", "Save classification"]], b.action, { placeholder: false })}${reasonField(b.reason)}</div>
        <p class="kyc-err" data-form-err role="alert"></p>
        <div class="kyc-buttons"><button type="button" class="kyc-btn" data-bulk-cancel>Cancel</button><button type="submit" class="kyc-btn kyc-primary">Review</button></div></section></form></div>`;
    if (b.step === "review") return `${head("Confirm bulk classification")}<div class="kyc-pbody"><div class="kyc-bform">
      <section class="kyc-sec kyc-required" aria-label="Classification"><header><h3>${b.action === "ACTIVATE" ? "Activate with" : "Save classification"}</h3><span class="kyc-tag is-req">Review</span></header>
        <dl class="kyc-tiles">${CLASS_DIMENSIONS.map(([key, label, list, name]) => { const v = lookups?.[list]?.find((r) => String(r.id) === String(b.pclass[key]))?.[name]; return `<div class="kyc-tile ${v ? "" : "is-empty"}"><dt>${esc(label)}</dt><dd>${esc(v ?? "Not set")}</dd></div>`; }).join("")}</dl></section>
      <section class="kyc-sec" aria-label="Debtors"><header><h3>Debtors</h3><span class="kyc-tag">${entries.length}</span></header>
        <ul class="kyc-aliases">${entries.map((r, i) => `<li><span class="kyc-alias-name">${esc(r.display_name || r.ledger_name)}</span>${b.profiles[i]?.status === "fulfilled" && b.profiles[i].value ? uiBadge(statusLine(b.profiles[i].value).label, "neutral") : uiBadge("Unavailable", "warn")}</li>`).join("")}</ul></section>
      <section class="kyc-sec" id="kycSecSave" aria-label="Confirm"><header><h3>Confirm</h3><span class="kyc-tag">Audited</span></header>
        <p class="kyc-hint kyc-reasonline"><b>Reason:</b> ${esc(b.reason)}</p><div class="kyc-buttons"><button type="button" class="kyc-btn" data-bulk-back>Back</button><button type="button" class="kyc-btn kyc-primary" data-bulk-confirm>Confirm</button></div></section></div></div>`;
    const saved = b.results.filter(([, m]) => m === "Saved").length, skipped = b.results.filter(([, m]) => /^Skipped/.test(m)).length, failed = b.results.length - saved - skipped;
    return `${head("Bulk classification result", `${b.results.length} processed`)}<div class="kyc-pbody"><div class="kyc-bform">
      <section class="kyc-sec" aria-label="Outcome"><header><h3>Outcome</h3></header>
        <dl class="kyc-tiles"><div class="kyc-tile is-ok"><dt>Saved</dt><dd>${saved}</dd></div><div class="kyc-tile ${skipped ? "is-warn" : ""}"><dt>Skipped</dt><dd>${skipped}</dd></div><div class="kyc-tile ${failed ? "is-bad" : ""}"><dt>Failed</dt><dd>${failed}</dd></div></dl>
        <ul class="kyc-aliases">${b.results.map(([n, msg]) => `<li class="${msg === "Saved" ? "" : "is-failed"}"><span class="kyc-alias-name">${esc(n)}</span>${uiBadge(msg, msg === "Saved" ? "ok" : /^Skipped/.test(msg) ? "warn" : "danger")}</li>`).join("")}</ul>
        <div class="kyc-buttons"><button type="button" class="kyc-btn kyc-primary" data-bulk-done>Done</button></div></section></div></div>`;
  }
  const bulkPayload = (a) => Object.fromEntries(GEO_KEYS.map((k) => [k, a[k] ? Number(a[k]) : null]).filter(([k, v]) => k !== "state_id" || v !== null));
  async function bulkReview(form) {
    const err = form.querySelector("[data-form-err]"), v = Object.fromEntries(new FormData(form));
    bulk.action = v.action; bulk.reason = String(v.reason || "").trim(); err.textContent = "";
    if (!bulk.reason) { err.textContent = "Enter a reason (recorded in the audit history)."; return; }
    bulk.pclass = bulkPayload(bulk.assignment);
    if (bulk.action === "ACTIVATE" && GEO_KEYS.some((k) => bulk.pclass[k] == null)) { err.textContent = "Select all six classification fields to activate."; return; }
    if (bulk.action === "SAVE" && GEO_KEYS.every((k) => bulk.pclass[k] == null)) { err.textContent = "Choose at least one classification value."; return; }
    reason = bulk.reason;
    const entries = [...bulkSel.values()];
    els.detail.innerHTML = stateBox("Reading current profiles…", "loading");
    bulk.profiles = await Promise.allSettled(entries.map((r) => read("ei_debtor_profile", { p_id: r.debtor_id })));
    bulk.step = "review"; renderDetail();
  }
  async function bulkRun() {
    const entries = [...bulkSel.values()], b = bulk; b.results = [];
    els.detail.innerHTML = stateBox(`Saving ${entries.length} debtors…`, "loading");
    for (const [i, row] of entries.entries()) {
      const p = b.profiles[i], name = row.display_name || row.ledger_name;
      try {
        if (p.status !== "fulfilled" || !p.value) throw p.reason;
        if (p.value.profile?.verification_status === "VERIFIED" || p.value.profile?.amendment_open) { b.results.push([name, "Skipped — protected (verified or under amendment)"]); continue; }
        await read("ei_debtor_save", { p_id: row.debtor_id, p_revision: p.value.revision, p_class: b.pclass, p_profile: null, p_action: b.action === "ACTIVATE" && p.value.status === "ACTIVE" ? "SAVE" : b.action, p_reason: b.reason });
        b.results.push([name, "Saved"]);
      } catch (error) { b.results.push([name, debtorError(error)]); }
    }
    b.step = "result"; onChange?.({ action: "BULK" }); renderDetail();
    loadList({ keepCount: rows.length });
  }

  // ---------------------------------------------------------------- rights ----------------------------------------------
  function setRights(next) {
    const before = JSON.stringify(rights);
    rights = { ...noRights(), ...next };
    if (JSON.stringify(rights) === before) return;
    masters?.dispose(); masters = null; commercial?.dispose(); commercial = null; tally?.dispose(); tally = null; overview?.dispose(); overview = null;
    if (!hasAnyRight(rights)) {
      rows = []; summary = null; detail = { status: "idle" }; selectedId = null; renderNav(); renderAll(); host.classList.add("is-denied");
      els.detail.innerHTML = '<div class="kyc-state is-error" role="alert">Your access to Debtor KYC was removed. Nothing further is loaded.</div>'; return;
    }
    host.classList.remove("is-denied");
    if (!allowed().some(([k]) => k === section)) section = allowed()[0][0];
    renderNav(); showSection(section); renderAll();
    if (rights.view) { if (detail.status === "ready") { detail.values = readValues(); renderDetail(); } loadList(); }
  }
  function renderAll() { renderSummary(); renderMeta(); renderActiveFilters(); renderRows(true); renderDetail(); }

  // ---------------------------------------------------------------- events ----------------------------------------------
  const on = (target, type, fn, opts) => { target.addEventListener(type, fn, opts); off.push(() => target.removeEventListener(type, fn, opts)); };
  let searchTimer;
  on(els.search, "input", () => { $("[data-act=clear-search]").hidden = !els.search.value; clearTimeout(searchTimer); searchTimer = later(() => { if (els.search.value.trim() !== state.search.trim()) changeState({ ...state, search: els.search.value.trim() }); }, 280); });
  const closePopsOutside = (t) => {
    if (drawerOpen && !t.closest(".kyc-filters")) setDrawer(false, { focus: false });
    if (sortOpen && !t.closest(".kyc-sorthost")) setSortMenu(false);
    const em = $("[data-export-menu]"); if (em && !em.hidden && !t.closest(".kyc-exphost")) setExportMenu(false);
    if (keysOpen && !t.closest(".kyc-keys")) setKeys(false);
    if (toolsOpen && !t.closest("[data-morehost]")) setTools(false);
  };

  on(host, "click", (event) => {
    const t = event.target;
    const row = t.closest(".kyc-row");
    if (t.closest(".kyc-pick")) return;
    if (row && row.dataset.id && selectMode) {
      // While selecting, a row ticks or unticks; it never opens the profile.
      const pick = row.querySelector("input.kyc-pick");
      if (pick) pick.click(); else toast("Verified records are locked and cannot be selected.", "warn");
      return;
    }
    if (row && row.dataset.id) { const id = Number(row.dataset.id); if (id !== selectedId) guard(() => openDebtor(id, { fromList: true })); else host.dataset.pane = "detail"; return; }
    const tab = t.closest("[data-section-tab]");
    if (tab) { showSection(tab.dataset.sectionTab); return; } // unsaved profile edits stay in place while another section is open
    const aliasToggle = t.closest("[data-alias-toggle]");
    if (aliasToggle) { aliasDraft = { existing: detail.data.aliases[Number(aliasToggle.dataset.aliasToggle)] }; renderDetail(); els.detail.querySelector("[name=reason]")?.focus(); return; }
    if (t.closest("[data-alias-cancel]")) { (async () => { if (aliasIsDirty() && !(await askDiscard("The alias you started typing will be lost."))) return; aliasDraft = null; renderDetail(); })(); return; }
    if (t.closest("[data-bulk-cancel]")) { closeModal(); return; }
    if (t.closest("[data-bulk-done]")) { leaveBulk(); return; }
    if (t.closest("[data-bulk-back]")) { bulk.step = "form"; renderDetail(); return; }
    if (t.closest("[data-bulk-confirm]")) { bulkRun(); return; }
    const dtab = t.closest("[data-dtab]");
    if (dtab) { setDetailTab(dtab.dataset.dtab); return; }
    closePopsOutside(t);
    const sortCol = t.closest("[data-sortcol]");
    if (sortCol) { const c = sortCol.dataset.sortcol; changeState({ ...state, sort: state.sort === `${c}_asc` ? `${c}_desc` : `${c}_asc` }); return; }
    const life = t.closest("[data-lifecycle]");
    if (life) { changeState({ ...state, lifecycle: life.dataset.lifecycle, verification: "all", completeness: "all" }); return; }
    const remove = t.closest("[data-remove]");
    if (remove) { removeFilter(remove.dataset.remove); return; }
    const act = t.closest("[data-act]")?.dataset.act;
    if (!act) return;
    switch (act) {
      case "refresh":
        if (section === "masters" || section === "commercial") { reloadLookups().then(() => { lookupsError = false; if (masters || commercial) { masters?.refresh(); commercial?.refresh(); } else showSection(section); }).catch((e) => toast(debtorError(e), "error")); break; }
        guard(() => { loadList({ keepCount: rows.length }); if (selectedId && detail.status === "ready" && !isDirty()) openDebtor(selectedId); }); break;
      case "home": onHome?.(); break;
      case "drawer": setDrawer(!drawerOpen); break;
      case "sort-menu": setSortMenu(!sortOpen); break;
      case "keys": setKeys(!keysOpen); break;
      case "keys-close": setKeys(false, { focus: true }); break;
      case "tools-menu": setTools(!toolsOpen); break;
      case "tools-close": setTools(false, { focus: true }); break;
      case "sort-close": setSortMenu(false, { focus: true }); break;
      case "drawer-close": setDrawer(false); break;
      case "clear-search": els.search.value = ""; els.search.focus(); changeState({ ...state, search: "" }); break;
      case "clear-all": changeState({ ...defaultState(), sort: state.sort }, { drawer: true }); els.search.value = ""; break;
      case "more": loadMore(); break;
      case "retry-list": loadList(); break;
      case "retry-detail": if (selectedId != null) openDebtor(selectedId); break;
      case "back": closeModal(); break;
      case "prev": guard(goPrev); break;
      case "next": guard(() => goNext()); break;
      case "select-mode": setTools(false); setSelectMode(!selectMode); break;
      case "bulk": openBulk(); break;
      case "bulk-all": for (const r of rows) if (r.debtor_id != null && !rowModel(r).locked) bulkSel.set(r.debtor_id, r); renderRows(true); renderBulkBar(); break;
      case "bulk-clear": bulkSel.clear(); renderRows(true); renderBulkBar(); break;
      case "save": save("SAVE"); break;
      case "save-next": save("SAVE", "next"); break;
      case "activate-next": save("ACTIVATE", "next"); break;
      case "inactivate": inactivate(); break;
      case "reopen": statusOnly("REOPEN"); break;
      case "verify": statusOnly("VERIFY"); break;
      case "new-debtor": setTools(false); openNewDebtor(); break;
      case "export": exportCsv(false); break;
      case "guard-save": { const proceed = guardNext; save("SAVE", () => { guardNext = null; proceed?.(); }); break; }
      case "guard-discard": { const proceed = guardNext; guardNext = null; detail.values = { ...detail.initialValues }; detail.classValues = { ...detail.initialClass }; proceed?.(); if (detail.status === "ready") renderDetail(); break; }
      case "guard-stay": guardNext = null; els.detail.querySelector("[data-guard]").hidden = true; break;
      case "conflict-mine": resolveConflict(true); break;
      case "conflict-theirs": resolveConflict(false); break;
      default: break;
    }
  });
  function removeFilter(id) {
    if (id === "quick") return changeState(applyQuick(state, "all"));
    if (id === "partition") return changeState({ ...state, partition: "all" });
    if (id === "custom") return changeState({ ...state, lifecycle: "all", verification: "all", completeness: "all" });
    if (id.startsWith("geo:")) return changeState(setGeo(state, id.slice(4), ""));
    if (id.startsWith("miss:")) return changeState(toggleMissing(state, id.slice(5), false));
  }

  on(host, "change", (event) => {
    const t = event.target;
    if (t.matches?.("[data-section-select]")) { showSection(t.value); return; }
    if (t.matches?.("[data-dtab-select]")) { setDetailTab(t.value); return; }
    if (t.name === "sort" && t.closest("[data-sort-panel]")) { setSortMenu(false, { focus: true }); changeState({ ...state, sort: t.value }); return; }
    if (drawerOpen && els.drawer.contains(t)) {
      if (t.name === "quick") return changeState(applyQuick(state, t.value), { drawer: true });
      if (t.name?.startsWith("geo:")) return changeState(setGeo(state, t.name.slice(4), t.value), { drawer: true });
      if (t.dataset.missing) return changeState(toggleMissing(state, t.dataset.missing, t.checked), { drawer: true });
      if (t.name === "missingMode") return changeState({ ...state, missingMode: t.value }, { drawer: true });
      if (["lifecycle", "verification", "completeness", "partition"].includes(t.name)) return changeState({ ...state, [t.name]: t.value }, { drawer: true });
      return;
    }
    if (t.dataset?.pick) { const id = Number(t.dataset.pick); if (t.checked) bulkSel.set(id, rows.find((r) => r.debtor_id === id)); else bulkSel.delete(id); t.closest(".kyc-row")?.classList.toggle("is-picked", t.checked); renderBulkBar(); return; }
    if (detail.status === "bulk" && t.name?.startsWith("cls:")) {
      bulk.assignment = changeClassification(bulk.assignment, t.name.slice(4), t.value, lookups, true);
      const f = els.detail.querySelector("form"); bulk.action = f.elements.action.value; bulk.reason = f.elements.reason.value;
      const root = els.detail.querySelector("[data-bulk-cls]"); const tmp = document.createElement("div"); tmp.innerHTML = bulkClassHtml(bulk.assignment);
      [...root.children].forEach((label, i) => { const sel = label.querySelector("select"), nx = tmp.children[i].querySelector("select"); const value = nx.value; sel.replaceChildren(...nx.children); sel.value = value; sel.disabled = nx.disabled; });
      return;
    }
    if (detail.status !== "ready" || !els.detail.contains(t)) return;
    if (t.name?.startsWith("cls:")) {
      const key = t.name.slice(4);
      detail.classValues = changeClassification(detail.classValues, key, t.value, lookups, true);
      syncClass();
    }
    syncDirty();
  });
  on(host, "submit", (event) => {
    const f = event.target;
    if (f.matches("[data-alias-form]")) { event.preventDefault(); submitAlias(f); }
    else if (f.matches("[data-bulk-form]")) { event.preventDefault(); bulkReview(f); }
  });
  on(host, "input", (event) => {
    const t = event.target;
    if (detail.status !== "ready" || !els.detail.contains(t) || t.name === "reason") { if (t.name === "reason") t.classList.remove("is-invalid"); return; }
    syncDirty();
  });
  on(host, "focusout", (event) => {
    const t = event.target;
    if (!t.matches?.("[data-validate]") || detail.status !== "ready") return;
    const result = normalizeField(t.name, t.value, { stateNames: stateNamesList() });
    const slot = els.detail.querySelector(`[data-err="${t.name}"]`); if (slot) slot.textContent = result.error;
    t.setAttribute("aria-invalid", result.error ? "true" : "false");
    if (!result.error && t.value.trim() !== (result.value ?? "")) { t.value = result.value ?? ""; syncDirty(); }
  });
  on(document, "keydown", (event) => {
    if (event.key !== "Escape" || mode !== "page" || host.contains(event.target) || host.dataset.pane !== "detail" || section !== "register" || event.defaultPrevented) return;
    if (document.querySelector("dialog[open]")) return;
    event.preventDefault(); closeModal();
  });
  on(host, "keydown", (event) => {
    const t = event.target;
    const mod = event.ctrlKey || event.metaKey;
    if (section === "register" && detail.status === "ready" && detailTab === "profile" && mod && event.key.toLowerCase() === "s") { event.preventDefault(); save("SAVE"); return; }
    if (section === "register" && detail.status === "ready" && detailTab === "profile" && mod && event.key === "Enter") { event.preventDefault(); save("SAVE", "next"); return; }
    if (section !== "register") return;
    if (event.altKey && !mod && event.key.toLowerCase() === "n") { event.preventDefault(); guard(() => goNext()); return; }
    if (event.altKey && !mod && event.key.toLowerCase() === "p") { event.preventDefault(); guard(goPrev); return; }
    if (event.key === "/" && !/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) { event.preventDefault(); els.search.focus(); return; }
    if (event.key === "Escape") {
      const popup = els.detail.querySelector("[data-guard]:not([hidden])");
      if (popup) { event.stopPropagation(); guardNext = null; popup.hidden = true; (els.detail.querySelector("input:not([readonly]), select:not(:disabled)") || els.detail).focus({ preventScroll: true }); return; }
      if (keysOpen) { event.stopPropagation(); setKeys(false, { focus: true }); } else if (toolsOpen) { event.stopPropagation(); setTools(false, { focus: true }); } else if (sortOpen) { event.stopPropagation(); setSortMenu(false, { focus: true }); } else if (!$("[data-export-menu]")?.hidden && $("[data-export-menu]")) { event.stopPropagation(); setExportMenu(false); } else if (drawerOpen) { event.stopPropagation(); setDrawer(false); } else if (host.dataset.pane === "detail") { event.stopPropagation(); closeModal(); }
      return;
    }
    if (event.key === "Enter" && t.tagName === "INPUT" && t.closest(".kyc-form") && !event.shiftKey) {
      event.preventDefault();
      const fields = [...els.detail.querySelectorAll(".kyc-form input:not([type=hidden]):not([readonly]), .kyc-form select:not(:disabled), .kyc-form textarea:not([readonly])")];
      fields[fields.indexOf(t) + 1]?.focus();
      return;
    }
    const li = t.closest?.(".kyc-row");
    if (li) {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); li.click(); }
      else if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); const to = event.key === "ArrowDown" ? li.nextElementSibling : li.previousElementSibling; to?.focus(); if (!to && event.key === "ArrowDown") loadMore(); }
    }
  });
  const onScroll = () => { if (listStatus === "ready" && rows.length < total && els.scroll.scrollTop + els.scroll.clientHeight > els.scroll.scrollHeight - 160) loadMore(); };
  on(els.scroll, "scroll", onScroll, { passive: true });
  // phones: the page itself scrolls, so load more when the end of the document comes near
  const phonePage = matchMedia("(max-width: 640px)");
  const onPageScroll = () => { if (mode !== "page" || !phonePage.matches || listStatus !== "ready" || rows.length >= total || host.dataset.pane === "detail" || section !== "register") return; if (window.innerHeight + window.scrollY > document.documentElement.scrollHeight - 400) loadMore(); };
  on(window, "scroll", onPageScroll, { passive: true });
  on(window, "beforeunload", (event) => { if (isDirty()) { event.preventDefault(); event.returnValue = ""; } });

  // ---------------------------------------------------------------- boot -----------------------------------------------
  async function boot() {
    renderNav(); renderSummary(); renderMeta(); renderDetail(); renderMore();
    if (!hasAnyRight(rights)) { host.classList.add("is-denied"); return; }
    showSection(section);
    try { lookups = await read("ei_debtor_lookups"); }
    catch (error) { lookupsError = true; if (await denied(error)) return; toast(debtorError(error), "error"); }
    showSection(section);
    if (!rights.view) return;
    renderActiveFilters();
    await loadList({ keepCount: saved.loaded });
    if (saved.selectedId && rows.some((r) => r.debtor_id === saved.selectedId)) { await openDebtor(saved.selectedId); host.dataset.pane = "list"; els.list.querySelector(`[data-id="${saved.selectedId}"]`)?.scrollIntoView({ block: "center" }); }
  }
  const booting = boot();
  void lookupsError;

  return {
    ready: booting,
    setRights,
    open: (id) => guard(() => openDebtor(id)),
    hasUnsaved: () => isDirty(),
    getState: () => ({ state, rows, total, summary, selectedId, rights }),
    dispose() {
      disposed = true; void disposed; seq++; detailSeq++; overview?.dispose(); masters?.dispose(); commercial?.dispose(); tally?.dispose(); newDebtor?.dispose(); historyView?.dispose();
      off.forEach((fn) => fn()); timers.forEach(clearTimeout); clearTimeout(searchTimer);
      host.replaceChildren(); host.classList.remove("kyc-wb", "drawer-open", "is-denied");
    },
  };
}
