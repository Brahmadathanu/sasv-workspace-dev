// Debtor KYC workbench: the ONE client implementation behind the standalone module (debtor-kyc.html) and the Executive Intelligence
// shortcut. Master-detail register + profile editor over the canonical RPCs only:
//   ei_debtor_register_page (16-argument), ei_debtor_profile, ei_debtor_save, ei_debtor_lookups.
// It never requests an EI dataset. Rendering follows `rights` ({view, edit, lifecycle, balance}); the server enforces every action.
import { CLASS_DIMENSIONS, classificationOptions, changeClassification, fixedState, withFixedState, debtorError } from "./ei-debtor-contract.js?kyc=4";
import { normalizeField, fieldFromServerError } from "./ei-debtor-fields.js?kyc=1";
import { noRights } from "./debtor-kyc-access.js?v=20261212-kyc2";
import {
  PAGE_SIZE, MANDATORY_FIELDS, OPTIONAL_FIELDS, FIELD_LABEL, GEO_KEYS, LIFECYCLES, VERIFICATIONS, STORAGE_KEY, defaultState, registerArgs, activeQuick, applyQuick,
  advancedCount, hasFilters, setGeo, toggleMissing, geoValue, geoOptions, serializeView, parseView, summaryModel, fmtInt, rowModel, verificationLabel, geoLine,
  formFromProfile, classFromProfile, missingMandatory, buildSave, reconcile, statusLine, neighbour, sortsFor, classChanged,
} from "./debtor-kyc-model.js?v=20261212-kyc2";

const esc = (value) => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const ICON = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', filter: '<path d="M3 5h18l-7 8v6l-4 2v-8z"/>', close: '<path d="M6 6l12 12M18 6 6 18"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>', left: '<path d="m15 18-6-6 6-6"/>', right: '<path d="m9 18 6-6-6-6"/>',
  home: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/>', check: '<path d="m5 12 5 5L20 7"/>', keys: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10"/>',
  tools: '<path d="M14 7a4 4 0 0 0 5 5l-9 9a2.1 2.1 0 0 1-3-3l9-9a4 4 0 0 0-2-2z"/>', alert: '<path d="M12 4 2 20h20z"/><path d="M12 10v5M12 18h.01"/>',
};
const glyph = (name, size = 16) => `<svg class="kyc-ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;
const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const OPTIONAL_PROFILE = [
  ["business_name", "Business name", "ei-w2"], ["contact_person", "Contact person", ""], ["phone", "Phone", "", 'type="tel" inputmode="tel" data-validate'],
  ["alternate_phone", "Alternate phone", "", 'type="tel" inputmode="tel" data-validate'], ["email", "Email", "", 'type="email" inputmode="email" autocapitalize="off" spellcheck="false" data-validate'],
  ["address_line_1", "Address line 1", "ei-w2"], ["address_line_2", "Address line 2", "ei-w2"], ["locality", "Locality", ""],
  ["postal_code", "PIN code", "", 'inputmode="numeric" maxlength="12" data-validate'], ["state_name", "State (postal)", "", 'list="kyc-state-names"'], ["country_name", "Country", ""],
  ["gstin", "GSTIN", "ei-w2", 'autocapitalize="characters" spellcheck="false" maxlength="24" data-validate'],
];
const SHORTCUTS = [["Ctrl S", "Save"], ["Ctrl Enter", "Save & Next"], ["Alt N / Alt P", "Next / previous debtor"], ["Enter", "Next field"], ["/", "Search"], ["Esc", "Close panel"]];

export function mountDebtorKycWorkbench(host, options) {
  const { read, mode = "page", onHome, onTools, onDenied, onChange, storage = window.sessionStorage } = options;
  let rights = { ...noRights(), ...options.rights };
  let lookups = null, lookupsError = false;
  let saved = parseView(storage.getItem(STORAGE_KEY) || "");
  if (mode === "embedded" && options.initial) saved = { ...saved, state: { ...saved.state, ...options.initial } };
  let state = saved.state;
  let rows = [], total = 0, summary = null, filtered = null, listStatus = "idle", listError = "", seq = 0, drawerOpen = false;
  let selectedId = null, detail = { status: "idle" }, detailSeq = 0, guardNext = null, disposed = false;
  let reason = storage.getItem(STORAGE_KEY + ".reason") || "";
  const off = [];
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; };

  host.classList.add("kyc-wb");
  host.dataset.mode = mode;
  host.dataset.pane = "list";
  host.innerHTML = `
    <header class="kyc-top">
      <div class="kyc-top-title"><h1>Debtor KYC</h1><p>Complete and maintain debtor classification and profiles</p></div>
      <div class="kyc-top-actions">
        ${onTools ? `<button type="button" class="kyc-btn" data-act="tools">${glyph("tools")}<span class="kyc-lbl">Masters &amp; terms</span></button>` : ""}
        <details class="kyc-keys"><summary class="kyc-btn kyc-icon" aria-label="Keyboard shortcuts" title="Keyboard shortcuts">${glyph("keys")}</summary>
          <dl>${SHORTCUTS.map(([k, d]) => `<dt><kbd>${esc(k)}</kbd></dt><dd>${esc(d)}</dd>`).join("")}</dl></details>
        <button type="button" class="kyc-btn kyc-icon" data-act="refresh" aria-label="Refresh register" title="Refresh register">${glyph("refresh")}</button>
        ${onHome ? `<button type="button" class="kyc-btn" data-act="home" aria-label="Home" title="Home">${glyph("home")}<span class="kyc-lbl">HOME</span></button>` : ""}
      </div>
    </header>
    <section class="kyc-summary" aria-label="Completion summary" data-summary></section>
    <div class="kyc-body">
      <aside class="kyc-list-pane" aria-label="Debtor register">
        <div class="kyc-list-tools">
          <div class="kyc-search"><span aria-hidden="true">${glyph("search", 15)}</span>
            <input type="search" name="search" aria-label="Search debtors" placeholder="Search name or ledger  ( / )" autocomplete="off" value="${esc(state.search)}">
            <button type="button" class="kyc-clear" data-act="clear-search" aria-label="Clear search" hidden>${glyph("close", 13)}</button></div>
          <button type="button" class="kyc-btn kyc-filter-btn" data-act="drawer" aria-expanded="false" aria-controls="kycDrawer">${glyph("filter")}<span class="kyc-lbl">Filters</span><b class="kyc-count" data-adv-count hidden></b></button>
        </div>
        <div class="kyc-list-sub"><label class="kyc-sort">Sort <select name="sort" aria-label="Sort register"></select></label><span class="kyc-meta" data-meta role="status" aria-live="polite"></span></div>
        <div class="kyc-chips" data-active-filters></div>
        <div class="kyc-list-scroll" data-scroll><ul class="kyc-list" role="listbox" aria-label="Debtors" data-list></ul><div class="kyc-more" data-more></div></div>
      </aside>
      <main class="kyc-detail-pane" data-detail aria-live="off"></main>
    </div>
    <div class="kyc-scrim" data-act="drawer-close" hidden></div>
    <aside class="kyc-drawer" id="kycDrawer" role="dialog" aria-label="Register filters" hidden data-drawer></aside>
    <div class="kyc-toast" role="status" aria-live="polite" data-toast></div>`;
  const $ = (selector) => host.querySelector(selector);
  const els = { summary: $("[data-summary]"), list: $("[data-list]"), more: $("[data-more]"), meta: $("[data-meta]"), scroll: $("[data-scroll]"), detail: $("[data-detail]"), drawer: $("[data-drawer]"), toast: $("[data-toast]"), search: $("[name=search]"), sort: $("[name=sort]"), chips: $("[data-active-filters]") };

  const persist = () => { try { storage.setItem(STORAGE_KEY, serializeView(state, selectedId, rows.length)); } catch { /* storage unavailable */ } };
  const toast = (message, tone = "ok") => { els.toast.textContent = message; els.toast.dataset.tone = tone; els.toast.classList.add("show"); later(() => els.toast.classList.remove("show"), 3800); };
  const denied = async (error) => {
    if (String(error?.code) !== "42501" && Number(error?.status) !== 403) return false;
    const next = await onDenied?.();
    if (next) setRights(next);
    return true;
  };

  // ---------------------------------------------------------------- register ---------------------------------------------
  async function fetchPage(offset, limit = PAGE_SIZE) { return read("ei_debtor_register_page", registerArgs(state, { limit, offset, rights })); }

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
    const geo = geoLine(raw, lookups);
    const pips = MANDATORY_FIELDS.map(([selector, label]) => `<i class="${m.mandatoryMissing.includes(selector) ? "" : "on"}" title="${esc(label)}${m.mandatoryMissing.includes(selector) ? " missing" : ""}"></i>`).join("");
    const balance = rights.balance && m.balance != null ? `<span class="kyc-bal" title="Outstanding balance">${esc(inr.format(Math.abs(m.balance)))}</span>` : "";
    return `<li role="option" aria-selected="${m.id != null && m.id === selectedId}" data-i="${index}" ${m.id != null ? `data-id="${m.id}"` : ""} class="kyc-row ${m.id === selectedId ? "is-selected" : ""} ${m.openable ? "" : "is-static"}" tabindex="${m.openable ? 0 : -1}">
      <div class="kyc-row-top"><span class="kyc-name">${esc(m.name)}</span><span class="kyc-badge tone-${m.tone}">${esc(m.label)}</span></div>
      <div class="kyc-row-sub">${m.ledger ? `<span class="kyc-ledger">Ledger: ${esc(m.ledger)}</span>` : ""}<span class="kyc-geo">${esc(geo || (m.lifecycle === "UNMAPPED" ? "Not registered as a debtor identity" : "No geography yet"))}</span></div>
      <div class="kyc-row-meta"><span class="kyc-pips" aria-label="${6 - m.mandatoryCount} of 6 mandatory fields set">${pips}</span>
        ${m.mandatoryCount ? `<span class="kyc-miss">${m.mandatoryCount} mandatory missing</span>` : m.valid ? '<span class="kyc-ok">Classification valid</span>' : ""}
        ${m.verification !== "NONE" ? `<span class="kyc-ver ${m.verified ? "is-ok" : m.review ? "is-warn" : ""}">${esc(verificationLabel(m.verification))}</span>` : ""}${balance}</div></li>`;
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
    const f = filtered;
    els.meta.textContent = listStatus === "loading" && !rows.length ? "Loading…" : `${fmtInt(rows.length)} of ${fmtInt(total)}${hasFilters(state) ? " match" : ""}`;
    if (f && hasFilters(state)) els.meta.title = `In this filter: ${fmtInt(f.classification_valid)} classification valid · ${fmtInt(f.classification_incomplete)} incomplete · ${fmtInt(f.draft)} drafts · ${fmtInt(f.no_profile)} without profile`;
    else els.meta.removeAttribute("title");
    $("[data-act=clear-search]").hidden = !els.search.value;
    const count = advancedCount(state);
    const badge = $("[data-adv-count]"); badge.hidden = !count; badge.textContent = count;
    const sorts = sortsFor(rights);
    els.sort.innerHTML = sorts.map(([k, l]) => `<option value="${k}" ${k === (rights.balance || !state.sort.startsWith("balance") ? state.sort : "name_asc") ? "selected" : ""}>${esc(l)}</option>`).join("");
    const foot = $("[data-drawer-total]"); if (foot) foot.textContent = listStatus === "loading" ? "Updating…" : `${fmtInt(total)} ${total === 1 ? "debtor" : "debtors"}`;
  }
  function renderSummary() {
    const model = summaryModel(summary, rights);
    const quick = activeQuick(state);
    els.summary.innerHTML = `<div class="kyc-progress" role="group" aria-label="Active and verified progress">
        <div class="kyc-progress-head"><span class="kyc-progress-num">${summary ? fmtInt(model.verified) : "—"}<small> / ${summary ? fmtInt(model.registered) : "—"}</small></span><span class="kyc-progress-pct">${summary ? model.pct.toFixed(1) + "%" : ""}</span></div>
        <div class="kyc-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${model.pct}" aria-label="Debtors active and verified"><i style="width:${Math.min(100, model.pct)}%"></i></div>
        <span class="kyc-progress-cap">Active &amp; verified of registered debtors${model.attention ? ` · <b class="kyc-warn-text">${fmtInt(model.attention)} active with invalid classification</b>` : ""}</span></div>
      <div class="kyc-quick" role="group" aria-label="Quick filters">${model.chips.map((c) => `<button type="button" class="kyc-q ${c.tone ? "tone-" + c.tone : ""} ${quick === c.id ? "is-on" : ""}" data-quick="${c.id}" aria-pressed="${quick === c.id}"><b>${c.count == null ? "—" : fmtInt(c.count)}</b><span>${esc(c.label)}</span></button>`).join("")}${summary && rights.balance && Number(summary.unmapped) ? `<button type="button" class="kyc-q ${state.lifecycle === "UNMAPPED" ? "is-on" : ""}" data-lifecycle="UNMAPPED" aria-pressed="${state.lifecycle === "UNMAPPED"}"><b>${fmtInt(summary.unmapped)}</b><span>Unmapped ledgers</span></button>` : ""}</div>`;
  }
  function renderActiveFilters() {
    const chips = [];
    for (const key of GEO_KEYS) { const v = geoValue(state, key); if (v && v !== "unassigned") chips.push([`geo:${key}`, `${CLASS_DIMENSIONS.find(([k]) => k === key)[1]}: ${optionLabel(key, v)}`]); }
    for (const m of state.missing) chips.push([`miss:${m}`, `${FIELD_LABEL[m]} not filled`]);
    if (state.partition !== "all") chips.push(["partition", state.partition === "classified" ? "Effective status: active" : "Effective status: not active"]);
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
    loadList();
    persist();
  }

  // ---------------------------------------------------------------- filter drawer ---------------------------------------
  const sel = (name, label, options, value, extra = "") => `<label class="kyc-fld">${esc(label)}<select name="${name}" ${extra}>${options.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(value) ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`;
  function renderDrawer(soft = false) {
    if (!lookups) { els.drawer.innerHTML = '<div class="kyc-state">Loading classification lists…</div>'; return; }
    const geo = CLASS_DIMENSIONS.map(([key, label]) => sel(`geo:${key}`, label, [["", "Any"], ["unassigned", "Unassigned (not filled)"], ...geoOptions(lookups, key, state)], geoValue(state, key))).join("");
    const check = (key, label) => `<label class="kyc-check"><input type="checkbox" data-missing="${key}" ${state.missing.includes(key) ? "checked" : ""}> ${esc(label)}</label>`;
    const html = `<header class="kyc-drawer-head"><h2>Filters</h2><button type="button" class="kyc-btn kyc-icon" data-act="drawer-close" aria-label="Close filters">${glyph("close")}</button></header>
      <div class="kyc-drawer-body">
        <section><h3>Status</h3><div class="kyc-grid2">
          ${sel("lifecycle", "Lifecycle", LIFECYCLES, state.lifecycle)}${sel("verification", "Verification", VERIFICATIONS, state.verification)}
          ${sel("completeness", "Classification", [["all", "All"], ["complete", "Valid hierarchy"], ["incomplete", "Incomplete / invalid"]], state.completeness)}
          ${sel("partition", "Effective status", [["all", "All"], ["classified", "Active (valid)"], ["unclassified", "Not active"]], state.partition)}</div>
          <p class="kyc-hint">Completion % counts fields present. Only “valid hierarchy” means the classification can activate.</p></section>
        <section><h3>Geography &amp; type</h3><div class="kyc-grid2">${geo}</div>
          <p class="kyc-hint">Works for drafts and partly classified debtors. “Unassigned” finds debtors with that field empty.</p></section>
        <section><h3>Not filled</h3>
          <div class="kyc-checks"><p class="kyc-sub">Mandatory</p>${MANDATORY_FIELDS.map(([k, l]) => check(k, l)).join("")}<p class="kyc-sub">Optional</p>${OPTIONAL_FIELDS.map(([k, l]) => check(k, l)).join("")}</div>
          <div class="kyc-mode" ${state.missing.length > 1 ? "" : "hidden"}><span>Match</span>
            <label><input type="radio" name="missingMode" value="any" ${state.missingMode === "any" ? "checked" : ""}> Any selected field</label>
            <label><input type="radio" name="missingMode" value="all" ${state.missingMode === "all" ? "checked" : ""}> All selected fields</label></div></section>
      </div>
      <footer class="kyc-drawer-foot"><button type="button" class="kyc-btn" data-act="clear-all">Clear filters</button><span class="kyc-meta" data-drawer-total></span><button type="button" class="kyc-btn kyc-primary" data-act="drawer-close">Done</button></footer>`;
    if (soft && els.drawer.contains(document.activeElement) && els.drawer.querySelector(".kyc-drawer-body")) {
      // Keep focus: refresh only controls whose value changed elsewhere (cascades), never the control being used.
      const active = document.activeElement;
      const fresh = document.createElement("div"); fresh.innerHTML = html;
      els.drawer.querySelectorAll("select").forEach((s) => { const n = fresh.querySelector(`select[name="${s.name}"]`); if (n && s !== active) { s.innerHTML = n.innerHTML; } });
      els.drawer.querySelectorAll("[data-missing]").forEach((c) => { c.checked = state.missing.includes(c.dataset.missing); });
      els.drawer.querySelector(".kyc-mode").hidden = state.missing.length < 2;
      els.drawer.querySelectorAll("[name=missingMode]").forEach((r) => { r.checked = r.value === state.missingMode; });
      return;
    }
    els.drawer.innerHTML = html;
    renderMeta();
  }
  function setDrawer(open) {
    drawerOpen = open;
    els.drawer.hidden = !open; $(".kyc-scrim").hidden = !open;
    $("[data-act=drawer]").setAttribute("aria-expanded", String(open));
    host.classList.toggle("drawer-open", open);
    if (open) { renderDrawer(); renderMeta(); els.drawer.querySelector("select, button")?.focus(); }
    else $("[data-act=drawer]").focus({ preventScroll: true });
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

  function guard(proceed) {
    if (!isDirty()) { proceed(); return; }
    guardNext = proceed;
    const bar = els.detail.querySelector("[data-guard]");
    if (bar) { bar.hidden = false; bar.querySelector("button").focus(); }
  }

  async function openDebtor(id, { fromList = false } = {}) {
    if (!rights.view || id == null) return;
    selectedId = id;
    host.dataset.pane = "detail";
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
    const row = rowModel(d.row || { debtor_id: d.id, ledger_name: d.data.identity?.ledger_name, display_name: d.values.business_name || d.data.identity?.ledger_name });
    const status = statusLine(d.data);
    const idx = rows.findIndex((r) => r.debtor_id === d.id);
    const prev = neighbour(rows, d.id, -1), next = neighbour(rows, d.id, 1);
    const ledger = d.data.identity?.ledger_name;
    const bal = rights.balance && d.row?.signed_amount != null ? `<span class="kyc-chip-info">Outstanding ${esc(inr.format(Math.abs(d.row.signed_amount)))}${d.row.bill_count != null ? ` · ${esc(d.row.bill_count)} bills` : ""}</span>` : "";
    return `<header class="kyc-dh">
      <button type="button" class="kyc-btn kyc-icon kyc-back" data-act="back" aria-label="Back to register">${glyph("left")}</button>
      <div class="kyc-dh-main"><h2>${esc(d.values.business_name || ledger || row.name)}</h2>
        <p>${ledger && ledger !== d.values.business_name ? `Ledger: ${esc(ledger)} · ` : ""}ID ${esc(d.id)} · revision ${esc(d.data.revision ?? 0)}</p>
        <div class="kyc-dh-badges"><span class="kyc-badge tone-${status.tone}">${esc(status.label)}</span>
          <span class="kyc-badge tone-${d.data.classification_valid ? "ok" : "warn"}">${d.data.classification_valid ? "Classification valid" : "Classification incomplete"}</span>
          <span class="kyc-badge tone-${(d.data.profile?.verification_status || "NONE") === "VERIFIED" ? "ok" : "neutral"}">${esc(verificationLabel(d.data.profile?.verification_status || "NONE"))}</span>
          ${rights.edit ? "" : '<span class="kyc-badge tone-neutral">View only</span>'}<span class="kyc-dirty" data-dirty hidden>Unsaved changes</span>${bal}</div></div>
      <nav class="kyc-dnav" aria-label="Debtor navigation"><span class="kyc-pos">${idx >= 0 ? `${idx + 1} of ${fmtInt(total)}` : ""}</span>
        <button type="button" class="kyc-btn kyc-icon" data-act="prev" aria-label="Previous debtor (Alt P)" title="Previous (Alt P)" ${prev == null ? "disabled" : ""}>${glyph("left")}</button>
        <button type="button" class="kyc-btn kyc-icon" data-act="next" aria-label="Next debtor (Alt N)" title="Next (Alt N)" ${next == null && rows.length >= total ? "disabled" : ""}>${glyph("right")}</button></nav></header>`;
  }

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
      <select name="cls:${key}" aria-label="${esc(label)}" ${!rights.edit || locked || (!choices.length && !gone) ? "disabled" : ""} ${locked ? 'title="Kerala is fixed for IK"' : ""}>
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
    if (d.status === "loading") { els.detail.innerHTML = '<div class="kyc-state" role="status"><span class="kyc-spin"></span> Loading profile…</div>'; return; }
    if (d.status === "error") { els.detail.innerHTML = `<div class="kyc-state is-error" role="alert">${esc(d.message)} <button type="button" class="kyc-btn" data-act="retry-detail">Retry</button></div>`; return; }
    const { data } = d;
    const editable = rights.edit;
    const ro = editable ? "" : "readonly";
    const status = data.status || "DRAFT";
    const active = status === "ACTIVE";
    const canInactivate = editable && rights.lifecycle && active && !!data.profile;
    const missing = missingMandatory(d.classValues);
    const stateNames = (lookups?.states || []).filter((r) => r.is_active !== false).map((r) => r.state_name);
    const field = ([key, label, span, attrs = ""]) => `<label class="kyc-fld ${span}">${esc(label)}<input name="${key}" value="${esc(d.values[key] ?? "")}" ${attrs} ${ro} autocomplete="off"><small class="kyc-err" data-err="${key}" role="alert">${esc(d.errors?.[key] || "")}</small></label>`;
    const filled = OPTIONAL_PROFILE.filter(([k]) => String(d.values[k] ?? "").trim()).length;
    const verification = ["UNVERIFIED", "VERIFIED", "REVIEW"].map((k) => [k, verificationLabel(k)]);
    const canActivate = editable && rights.lifecycle && !active;
    els.detail.innerHTML = `${detailHeader(d)}
      <div class="kyc-guard" data-guard hidden role="alert"><span>You have unsaved changes.</span><button type="button" class="kyc-btn kyc-primary" data-act="guard-save">Save &amp; continue</button><button type="button" class="kyc-btn" data-act="guard-discard">Discard</button><button type="button" class="kyc-btn" data-act="guard-stay">Keep editing</button></div>
      ${d.conflict ? conflictHtml(d.conflict) : ""}${d.notice ? `<div class="kyc-banner" role="status">${esc(d.notice)}</div>` : ""}
      <form class="kyc-form" novalidate>
        <section class="kyc-sec kyc-required" aria-label="Mandatory classification">
          <header><h3>Classification</h3><span class="kyc-tag is-req">Mandatory</span><span class="kyc-ready ${missing.length ? "is-warn" : "is-ok"}" data-ready>${missing.length ? `${6 - missing.length} of 6 set · missing ${esc(missing.map((m) => m.label).join(", "))}` : "All 6 set"}</span></header>
          <div class="kyc-cls kyc-grid3" data-cls>${CLASS_DIMENSIONS.map(classSelect).join("")}</div>
          <p class="kyc-hint">Region → Godown → State → District → Area, plus Debtor type. IK fixes Kerala. A debtor can be saved as a draft with any of these empty; activation needs all six and a valid hierarchy.</p></section>
        <section class="kyc-sec" aria-label="Profile details"><header><h3>Profile details</h3><span class="kyc-tag">Optional</span><span class="kyc-ready" data-filled>${filled} of ${OPTIONAL_PROFILE.length} filled</span></header>
          <div class="kyc-grid3">${OPTIONAL_PROFILE.map(field).join("")}</div><datalist id="kyc-state-names">${stateNames.map((n) => `<option value="${esc(n)}"></option>`).join("")}</datalist>
          <label class="kyc-fld kyc-notes">Notes<textarea name="notes" rows="2" ${ro}>${esc(d.values.notes ?? "")}</textarea></label>
          <p class="kyc-hint">Empty stays empty (NULL); nothing is filled in for you. Emptying a stored value and saving clears it.</p></section>
        <section class="kyc-sec" aria-label="Verification"><header><h3>Verification</h3><span class="kyc-tag">Supervisor</span></header>
          <div class="kyc-grid3"><label class="kyc-fld">Verification status<select name="verification_status" ${editable && rights.lifecycle ? "" : "disabled"}>${verification.map(([k, l]) => `<option value="${k}" ${k === d.values.verification_status ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label></div>
          ${editable && !rights.lifecycle ? '<p class="kyc-hint">Verification and activation need the separate lifecycle permission.</p>' : ""}</section>
      </form>
      ${editable ? `<footer class="kyc-actions"><label class="kyc-reason">Reason for change <span class="kyc-req">required · audit</span><input name="reason" list="kyc-reasons" value="${esc(reason)}" maxlength="2000" placeholder="e.g. Marketing KYC completion" autocomplete="off"></label>
        <datalist id="kyc-reasons"><option value="Marketing KYC completion"></option><option value="Classification corrected"></option><option value="KYC details updated"></option></datalist>
        <p class="kyc-err kyc-form-err" data-form-err role="alert"></p>
        <div class="kyc-buttons"><button type="button" class="kyc-btn" data-act="save" title="Ctrl S">${!data.profile ? "Create draft" : active ? "Save changes" : status === "INACTIVE" ? "Save" : "Save draft"}</button>
          <button type="button" class="kyc-btn ${canActivate ? "" : "kyc-primary"}" data-act="save-next" title="Ctrl Enter">Save &amp; Next</button>
          ${canInactivate ? `<button type="button" class="kyc-btn kyc-danger" data-act="inactivate" title="Mark this debtor inactive (supervisor, audited)">Inactivate…</button>` : ""}
          ${canActivate ? `<button type="button" class="kyc-btn kyc-primary" data-act="activate-next" ${missing.length ? `disabled title="Complete all six mandatory fields first"` : ""}>${status === "INACTIVE" ? "Reactivate" : "Activate"} &amp; Next</button>` : ""}</div></footer>` : ""}`;
    syncDirty();
  }

  function conflictHtml(c) {
    const names = c.conflicts.map((k) => FIELD_LABEL[k] || CLASS_DIMENSIONS.find(([key]) => key === k)?.[1] || k.replace(/_/g, " "));
    return `<div class="kyc-conflict" role="alert"><b>This profile changed since you opened it.</b>
      <p>${c.theirChanges} field${c.theirChanges === 1 ? " was" : "s were"} changed by someone else${names.length ? `; your edits differ on: ${esc(names.join(", "))}` : "; none of your edits overlap"}. Nothing was overwritten.</p>
      <div class="kyc-conflict-actions"><button type="button" class="kyc-btn" data-act="conflict-mine">Keep my edits on the latest version</button><button type="button" class="kyc-btn" data-act="conflict-theirs">Reload latest, discard mine</button></div></div>`;
  }

  function syncDirty() {
    const flag = els.detail.querySelector("[data-dirty]"); if (flag) flag.hidden = !isDirty();
    const filledEl = els.detail.querySelector("[data-filled]");
    if (filledEl && detail.status === "ready") filledEl.textContent = `${OPTIONAL_PROFILE.filter(([k]) => String(readValues()[k] ?? "").trim()).length} of ${OPTIONAL_PROFILE.length} filled`;
  }
  function syncClass() {
    const root = els.detail.querySelector("[data-cls]"); if (!root) return;
    const tmp = document.createElement("div"); tmp.innerHTML = CLASS_DIMENSIONS.map(classSelect).join("");
    const fresh = [...tmp.children];
    [...root.children].forEach((label, i) => {
      const select = label.querySelector("select"), next = fresh[i].querySelector("select");
      select.replaceChildren(...next.children); select.value = next.value; select.disabled = next.disabled; label.className = fresh[i].className;
    });
    const missing = missingMandatory(detail.classValues);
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
    const values = readValues();
    detail.values = values;
    const reasonInput = els.detail.querySelector("[name=reason]");
    reason = (reasonInput?.value || "").trim();
    const built = buildSave({ data: { ...detail.data, identity: detail.data.identity || { id: detail.id } }, values, initialValues: detail.initialValues, classValues: detail.classValues, initialClass: detail.initialClass, action, reason, canLifecycle: rights.lifecycle, stateNames: stateNamesList() });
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
        read("ei_debtor_register_page", { p_search: row?.ledger_name || "", p_limit: 50, p_offset: 0, p_sort: "name_asc" }),
        read("ei_debtor_register_page", registerArgs(state, { limit: 1, offset: 0, rights })),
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

  // ---------------------------------------------------------------- rights ----------------------------------------------
  function setRights(next) {
    const before = JSON.stringify(rights);
    rights = { ...noRights(), ...next };
    if (JSON.stringify(rights) === before) return;
    if (!rights.view) { rows = []; summary = null; detail = { status: "idle" }; selectedId = null; renderAll(); host.classList.add("is-denied"); els.detail.innerHTML = '<div class="kyc-state is-error" role="alert">Your access to Debtor KYC was removed. Nothing is shown.</div>'; els.list.innerHTML = ""; return; }
    host.classList.remove("is-denied");
    if (!rights.balance && state.sort.startsWith("balance")) state = { ...state, sort: "name_asc" };
    renderAll();
    if (detail.status === "ready") { detail.values = readValues(); renderDetail(); }
    loadList();
  }
  function renderAll() { renderSummary(); renderMeta(); renderActiveFilters(); renderRows(true); renderDetail(); }

  // ---------------------------------------------------------------- events ----------------------------------------------
  const on = (target, type, fn, opts) => { target.addEventListener(type, fn, opts); off.push(() => target.removeEventListener(type, fn, opts)); };
  let searchTimer;
  on(els.search, "input", () => { $("[data-act=clear-search]").hidden = !els.search.value; clearTimeout(searchTimer); searchTimer = later(() => { if (els.search.value.trim() !== state.search.trim()) changeState({ ...state, search: els.search.value.trim() }); }, 280); });
  on(els.sort, "change", () => changeState({ ...state, sort: els.sort.value }));

  on(host, "click", (event) => {
    const t = event.target;
    const row = t.closest(".kyc-row");
    if (row && row.dataset.id) { const id = Number(row.dataset.id); if (id !== selectedId) guard(() => openDebtor(id, { fromList: true })); else host.dataset.pane = "detail"; return; }
    const quick = t.closest("[data-quick]");
    if (quick) { guard(() => changeState(applyQuick(state, quick.dataset.quick))); return; }
    const life = t.closest("[data-lifecycle]");
    if (life) { changeState({ ...state, lifecycle: life.dataset.lifecycle, verification: "all", completeness: "all" }); return; }
    const remove = t.closest("[data-remove]");
    if (remove) { removeFilter(remove.dataset.remove); return; }
    const act = t.closest("[data-act]")?.dataset.act;
    if (!act) return;
    switch (act) {
      case "refresh": guard(() => { loadList({ keepCount: rows.length }); if (selectedId && detail.status === "ready" && !isDirty()) openDebtor(selectedId); }); break;
      case "home": onHome?.(); break;
      case "tools": onTools?.(); break;
      case "drawer": setDrawer(!drawerOpen); break;
      case "drawer-close": setDrawer(false); break;
      case "clear-search": els.search.value = ""; els.search.focus(); changeState({ ...state, search: "" }); break;
      case "clear-all": changeState({ ...defaultState(), sort: state.sort }, { drawer: true }); els.search.value = ""; break;
      case "more": loadMore(); break;
      case "retry-list": loadList(); break;
      case "retry-detail": if (selectedId != null) openDebtor(selectedId); break;
      case "back": guard(() => { host.dataset.pane = "list"; }); break;
      case "prev": guard(goPrev); break;
      case "next": guard(() => goNext()); break;
      case "save": save("SAVE"); break;
      case "save-next": save("SAVE", "next"); break;
      case "activate-next": save("ACTIVATE", "next"); break;
      case "inactivate": inactivate(); break;
      case "guard-save": { const proceed = guardNext; save("SAVE", () => { guardNext = null; proceed?.(); }); break; }
      case "guard-discard": { const proceed = guardNext; guardNext = null; detail.values = { ...detail.initialValues }; detail.classValues = { ...detail.initialClass }; proceed?.(); break; }
      case "guard-stay": guardNext = null; els.detail.querySelector("[data-guard]").hidden = true; break;
      case "conflict-mine": resolveConflict(true); break;
      case "conflict-theirs": resolveConflict(false); break;
      default: break;
    }
  });
  function removeFilter(id) {
    if (id === "partition") return changeState({ ...state, partition: "all" });
    if (id === "custom") return changeState({ ...state, lifecycle: "all", verification: "all", completeness: "all" });
    if (id.startsWith("geo:")) return changeState(setGeo(state, id.slice(4), ""));
    if (id.startsWith("miss:")) return changeState(toggleMissing(state, id.slice(5), false));
  }

  on(host, "change", (event) => {
    const t = event.target;
    if (drawerOpen && els.drawer.contains(t)) {
      if (t.name?.startsWith("geo:")) return changeState(setGeo(state, t.name.slice(4), t.value), { drawer: true });
      if (t.dataset.missing) return changeState(toggleMissing(state, t.dataset.missing, t.checked), { drawer: true });
      if (t.name === "missingMode") return changeState({ ...state, missingMode: t.value }, { drawer: true });
      if (["lifecycle", "verification", "completeness", "partition"].includes(t.name)) return changeState({ ...state, [t.name]: t.value }, { drawer: true });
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
  on(host, "keydown", (event) => {
    const t = event.target;
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.key.toLowerCase() === "s") { event.preventDefault(); save("SAVE"); return; }
    if (mod && event.key === "Enter") { event.preventDefault(); save("SAVE", "next"); return; }
    if (event.altKey && !mod && event.key.toLowerCase() === "n") { event.preventDefault(); guard(() => goNext()); return; }
    if (event.altKey && !mod && event.key.toLowerCase() === "p") { event.preventDefault(); guard(goPrev); return; }
    if (event.key === "/" && !/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) { event.preventDefault(); els.search.focus(); return; }
    if (event.key === "Escape") {
      if (drawerOpen) { event.stopPropagation(); setDrawer(false); } else if (host.dataset.pane === "detail" && matchMedia("(max-width: 1099px)").matches) { event.stopPropagation(); guard(() => { host.dataset.pane = "list"; }); }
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
  on(window, "beforeunload", (event) => { if (isDirty()) { event.preventDefault(); event.returnValue = ""; } });

  // ---------------------------------------------------------------- boot -----------------------------------------------
  async function boot() {
    renderSummary(); renderMeta(); renderDetail(); renderMore();
    if (!rights.view) { host.classList.add("is-denied"); return; }
    try { lookups = await read("ei_debtor_lookups"); }
    catch (error) { lookupsError = true; if (await denied(error)) return; toast(debtorError(error), "error"); }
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
      disposed = true; void disposed; seq++; detailSeq++;
      off.forEach((fn) => fn()); timers.forEach(clearTimeout); clearTimeout(searchTimer);
      host.replaceChildren(); host.classList.remove("kyc-wb", "drawer-open", "is-denied");
    },
  };
}
