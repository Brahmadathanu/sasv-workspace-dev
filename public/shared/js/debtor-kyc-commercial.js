// Commercial terms (discount and scheme policies) inside the Debtor KYC workspace, over the existing canonical ei_debtor_terms_* and
// ei_debtor_scheme_page contracts. Two scopes: a type-and-region default, or one debtor's override. Rendering follows rights.commercial
// ({view, edit}) and rights.audit; nothing is requested without the right and the server enforces every write.
import { esc, glyph, badge, stateBox, fieldInput, reasonField, toIst, askDiscard } from "./debtor-kyc-ui.js?v=20261215-kyc11";
import { debtorError } from "./ei-debtor-contract.js?kyc=4";
import { mountHistory } from "./debtor-kyc-audit.js?v=20261215-kyc11";

const PAGE = 25;
const SOURCE = { OVERRIDE: "Debtor override", TYPE: "Type–region default", UNCONFIGURED: "Not configured" };
const REASON_TERMS = "Commercial terms update", REASON_WITHDRAW = "Debtor override withdrawn";
const num = (v) => v === "" || v == null ? null : Number(v);

export function mountCommercial(host, ctx) {
  const { read, rights, getLookups, toast, onChange } = ctx;
  const canEdit = !!rights.commercial?.edit, canAudit = !!rights.audit?.view;
  let scopeKind = ctx.initialDebtor ? "debtor" : "type";
  let type = null, region = null, debtor = ctx.initialDebtor || null; // debtor = { id, label }
  let asOf = toIst(), editor = null, historyRow = null, rows = [], total = 0, revision = 0, status = "idle", gone = false, seq = 0, scheme = null, historyView = null, query = "", drawerOpen = false, snap = "";
  const L = () => getLookups() || {};
  const types = () => (L().types || []);
  const regions = () => (L().regions || []);

  host.innerHTML = `<div class="kyc-commercial kyc-masters" data-view="list"><nav class="kyc-mnav kyc-subnav" aria-label="Policy scope" data-nav></nav>
    <section class="kyc-mlist" aria-label="Commercial policies"><div data-mhead></div><div class="kyc-tablewrap" data-main></div></section>
    <aside class="kyc-mpanel" aria-label="Policy editor" data-mpanel></aside></div>`;
  const $ = (s) => host.querySelector(s);
  const KINDS = [["type", "Type default"], ["debtor", "Debtor override"]];

  const scopeArgs = () => ({ p_debtor: scopeKind === "debtor" ? debtor?.id ?? null : null, p_type: scopeKind === "type" ? type : null, p_region: scopeKind === "type" ? region : null });
  const hasScope = () => scopeKind === "debtor" ? !!debtor : !!(type && region);
  const typeName = () => types().find((t) => t.id === type)?.name || "Type";
  const regionName = () => regions().find((r) => r.id === region)?.name || "Region";

  function renderNav() {
    $("[data-nav]").innerHTML = `<span class="kyc-subpick"><select name="cscope" aria-label="Policy scope">${KINDS.map(([k, l]) => `<option value="${k}" ${k === scopeKind ? "selected" : ""}>${l}</option>`).join("")}</select>${glyph("chevron", 16)}</span>${KINDS.map(([k, l]) => `<button type="button" data-scope-kind="${k}" aria-current="${k === scopeKind}">${l}</button>`).join("")}`;
  }

  // keep the caret/focus in whichever toolbar control is in use across a re-render
  function keepFocus(fn) {
    const a = document.activeElement, name = host.contains(a) && a?.name && !a.closest("[data-mpanel]") ? a.name : "", pos = a?.selectionStart;
    fn();
    if (name) { const el = host.querySelector(`[data-mhead] [name="${name}"]`); if (el) { el.focus(); if (pos != null && el.setSelectionRange) try { el.setSelectionRange(pos, pos); } catch {} } }
  }
  const finding = () => scopeKind === "debtor" && !debtor;
  function renderHead() {
    const head = $("[data-mhead]"), open = rows.some((r) => !r.effective_to);
    const typeInactive = scopeKind === "type" && types().find((t) => t.id === type)?.is_active === false;
    const nActive = scopeKind === "type" ? (type ? 1 : 0) + (region ? 1 : 0) : (debtor ? 1 : 0);
    const shown = filtered().length;
    const drawer = scopeKind === "type"
      ? `<section class="kyc-fsec"><div class="kyc-ftitle">Policy scope</div><div class="kyc-fs">
          <label class="kyc-fld">Debtor type<select name="ctype"><option value="">Select…</option>${types().map((t) => `<option value="${t.id}" ${t.id === type ? "selected" : ""}>${esc(t.name)}${t.is_active === false ? " (inactive)" : ""}</option>`).join("")}</select></label>
          <label class="kyc-fld">Region<select name="cregion"><option value="">Select…</option>${regions().map((r) => `<option value="${r.id}" ${r.id === region ? "selected" : ""}>${esc(r.name)}</option>`).join("")}</select></label>
          <p class="kyc-hint">The default applies to every debtor of this type in this region unless the debtor has an override.</p></div></section>`
      : debtor ? `<section class="kyc-fsec"><div class="kyc-ftitle">Debtor</div><div class="kyc-fs"><div class="kyc-picked"><b>${esc(debtor.label)}</b><span>ID ${esc(debtor.id)}</span><button type="button" class="kyc-ctl" data-clear-debtor>Change debtor</button></div>
          <label class="kyc-fld">Effective on<input type="date" name="casof" value="${esc(asOf)}"></label></div></section>`
      : "";
    head.innerHTML = `<div class="kyc-mbar kyc-toolbar">
      ${finding() ? "" : `<div class="kyc-filters"><button type="button" class="kyc-ctl kyc-ctl-sq kyc-filter-btn" data-cdrawer aria-haspopup="dialog" aria-expanded="${drawerOpen}" aria-label="Filters" title="Filters">${glyph("filter")}<b class="kyc-count" ${nActive ? "" : "hidden"}>${nActive}</b></button>
        <aside class="kyc-drawer" role="dialog" aria-label="Policy scope" ${drawerOpen ? "" : "hidden"}><header class="kyc-drawer-head"><span class="kyc-drawer-title">${scopeKind === "type" ? "Policy scope" : "Debtor"}</span><button type="button" class="kyc-ctl kyc-ctl-sq kyc-ctl-close" data-cdrawer-close aria-label="Close filters" title="Close">${glyph("close", 14)}</button></header>
          <div class="kyc-drawer-body">${drawer}</div>
          <footer class="kyc-drawer-foot"><button type="button" class="kyc-ctl" data-creset>Reset</button><span></span><button type="button" class="kyc-ctl kyc-primary" data-cdrawer-close>Done</button></footer></aside></div>`}
      <div class="kyc-search"><span class="kyc-search-ico" aria-hidden="true">${glyph("search", 14)}</span>
        ${finding() ? `<input type="search" name="cq" aria-label="Find a debtor" placeholder="Find a debtor by name or ID" autocomplete="off" value="${esc(pickQuery)}">`
          : `<input type="search" name="cfilter" aria-label="Search policies" placeholder="Search policy reason or scheme" autocomplete="off" value="${esc(query)}">`}
        <span class="kyc-search-end">${hasScope() && status === "ready" ? `<span class="kyc-meta" role="status" aria-live="polite">${shown} of ${total}</span>` : ""}</span></div>
      ${canEdit && hasScope() && status === "ready" && !typeInactive ? `<button type="button" class="kyc-ctl kyc-ctl-new" data-new title="${scopeKind === "debtor" ? "Add override" : "Add default"}">${glyph("plus", 14)}<span class="kyc-ctl-text">${scopeKind === "debtor" ? "Add override" : "Add default"}</span></button>` : ""}
      ${canEdit && hasScope() && status === "ready" && scopeKind === "debtor" && open ? '<button type="button" class="kyc-ctl" data-withdraw title="Withdraw override">Withdraw override</button>' : ""}</div>
      <p class="kyc-note">${glyph("tag", 13)}<span>${scopeKind === "type"
        ? (hasScope() ? `Default for <b>${esc(typeName())}</b> debtors in <b>${esc(regionName())}</b>. It applies unless the debtor has an override.` : "Open the filters to choose a debtor type and region.")
        : (debtor ? `Debtor override for <b>${esc(debtor.label)}</b> · ID ${esc(debtor.id)}. Use the filters to change the debtor or the effective date.` : "Type a debtor name or a debtor ID in the search field.")}</span></p>`;
  }
  const filtered = () => { const q = query.trim().toLowerCase(); return rows.map((r, i) => ({ r, i })).filter(({ r }) => !q || [r.reason, r.scheme_name, r.effective_from, r.effective_to, r.discount_percent].join(" ").toLowerCase().includes(q)); };
  let pickQuery = "";

  // ---- debtor finder: the non-financial ei_debtor_commercial_lookup (Commercial Terms view only; no KYC register, no Finance data).
  let pickSeq = 0;
  async function findDebtors(query) {
    const picker = $("[data-picker]"); if (!picker) return;
    const mine = ++pickSeq;
    const text = String(query || "").trim();
    const isId = /^[1-9][0-9]*$/.test(text);
    if (text.length < 2 && !isId) { picker.innerHTML = '<p class="kyc-hint">Type at least two letters of the debtor name, or a debtor ID.</p>'; return; }
    picker.innerHTML = stateBox("Searching…", "loading");
    try {
      const [data, byId] = await Promise.all([
        text.length >= 2 ? read("ei_debtor_commercial_lookup", { p_search: text, p_limit: 25 }) : [],
        isId ? read("ei_debtor_terms_get", { p_id: Number(text), p_date: asOf }).catch(() => null) : null,
      ]);
      let list = (Array.isArray(data) ? data : []).map((r) => ({ id: r.debtor_id, label: r.display_name }));
      // a number is also tried as a debtor ID: the matching debtor is offered first
      if (byId && !list.some((r) => String(r.id) === text)) list = [{ id: Number(text), label: `Debtor #${text}` }, ...list];
      else if (byId) list = [list.find((r) => String(r.id) === text), ...list.filter((r) => String(r.id) !== text)];
      if (gone || mine !== pickSeq) return;
      picker.innerHTML = list.length ? `<ul class="kyc-picklist">${list.map((r) => `<li><button type="button" data-pick="${esc(r.id)}" data-label="${esc(r.label)}">${esc(r.label)} <small>#${esc(r.id)}</small></button></li>`).join("")}</ul>` : '<p class="kyc-hint">No matching debtors.</p>';
    } catch (error) { if (!gone && mine === pickSeq) picker.innerHTML = stateBox(esc(debtorError(error)), "error"); if (String(error?.code) === "42501") ctx.onDenied?.(); }
  }

  async function loadHistory(reset = true) {
    if (!hasScope()) { status = "idle"; renderMain(); return; }
    const mine = ++seq;
    if (reset) { rows = []; total = 0; status = "loading"; renderMain(); }
    try {
      const data = await read("ei_debtor_terms_history", { ...scopeArgs(), p_limit: PAGE, p_offset: reset ? 0 : rows.length });
      if (gone || mine !== seq) return;
      rows = reset ? data.rows || [] : rows.concat(data.rows || []); total = Number(data.total_rows) || 0; revision = data.revision ?? 0; status = "ready";
    } catch (error) { if (gone || mine !== seq) return; status = "error"; ctx.errorText = debtorError(error); if (String(error?.code) === "42501") ctx.onDenied?.(); }
    renderMain();
  }

  let effective = { status: "idle" };
  async function loadEffective() {
    if (scopeKind !== "debtor" || !debtor) { effective = { status: "idle" }; return; }
    effective = { status: "loading" }; const mine = seq;
    try { const data = await read("ei_debtor_terms_get", { p_id: debtor.id, p_date: asOf }); if (gone) return; effective = data ? { status: "ready", data } : { status: "empty" }; }
    catch (error) { if (gone) return; effective = { status: "error", message: debtorError(error) }; }
    void mine; renderEffective();
  }
  function renderEffective() {
    const el = $("[data-effective]"); if (!el) return;
    if (effective.status === "loading") el.innerHTML = stateBox("Loading effective terms…", "loading");
    else if (effective.status === "error") el.innerHTML = stateBox(esc(effective.message), "error");
    else if (effective.status === "empty") el.innerHTML = stateBox("No policy found for this debtor.");
    else if (effective.status === "ready") { const d = effective.data; el.innerHTML = `<dl class="kyc-facts kyc-effective"><div><dt>Effective discount on ${esc(asOf)}</dt><dd><b>${d.discount_percent == null ? "—" : esc(d.discount_percent) + "%"}</b> ${badge(SOURCE[d.discount_source] || "—", d.discount_source === "UNCONFIGURED" ? "neutral" : "ok")}</dd></div><div><dt>Scheme</dt><dd><b>${esc(d.scheme_name || "—")}</b> ${badge(SOURCE[d.scheme_source] || "—", d.scheme_source === "UNCONFIGURED" ? "neutral" : "ok")}</dd></div></dl>`; }
    else el.innerHTML = "";
  }

  function renderMain() { keepFocus(() => { renderHead(); renderBody(); }); }
  function renderBody() {
    const main = $("[data-main]"); historyView?.dispose(); historyView = null;
    if (!hasScope()) {
      main.innerHTML = scopeKind === "debtor" ? '<div data-picker class="kyc-cpick"></div>' : `<div class="kyc-empty"><div class="kyc-empty-card"><h2>Commercial policies</h2><p>Choose a debtor type and region to see or change its default discount and scheme.</p></div></div>`;
      if (finding()) findDebtors(pickQuery);
      return;
    }
    const list = filtered();
    main.innerHTML = `${scopeKind === "debtor" ? "<div data-effective></div>" : ""}${status === "loading" ? stateBox("Loading policy history…", "loading") : status === "error" ? stateBox(`${esc(ctx.errorText)} <button type="button" class="kyc-btn" data-retry>Retry</button>`, "error")
        : !rows.length ? stateBox("No policies have been recorded for this scope.") : !list.length ? stateBox("No policies match this search.") : `<table class="kyc-table kyc-mtable"><thead><tr><th scope="col">Effective</th><th scope="col">Discount</th><th scope="col">Scheme</th><th scope="col">Reason</th>${canAudit ? '<th scope="col"><span class="kyc-sr">History</span></th>' : ""}</tr></thead>
          <tbody>${list.map(({ r, i }) => `<tr><td data-label="Effective" class="kyc-strong">${esc(r.effective_from)} → ${esc(r.effective_to ?? "open")}</td><td data-label="Discount">${r.discount_percent == null ? "Inherits" : esc(r.discount_percent) + "%"}</td><td data-label="Scheme">${r.scheme_id == null ? "Inherits" : esc(r.scheme_name || r.scheme_id)}</td><td data-label="Reason" class="kyc-wrap">${esc(r.reason || "")}</td>${canAudit ? `<td><button type="button" class="kyc-btn" data-audit="${i}">${glyph("history", 13)}<span class="kyc-lbl">History</span></button></td>` : ""}</tr>
          ${historyRow === i ? `<tr class="kyc-subrow"><td colspan="5"><div data-row-history></div></td></tr>` : ""}`).join("")}</tbody></table>
          ${rows.length < total ? `<div class="kyc-more"><button type="button" class="kyc-btn" data-more>Load more (${total - rows.length} remaining)</button></div>` : ""}`}`;
    renderEffective();
    if (historyRow != null && rows[historyRow]) {
      historyView = mountHistory($("[data-row-history]"), { read, entities: [[scopeKind === "debtor" ? "ei_debtor_terms_override" : "ei_debtor_type_terms", "Changes"]], id: scopeKind === "debtor" ? debtor.id : rows[historyRow].id, lookups: L(), title: "Policy history" });
    }
  }

  // ---- the policy editor is a full-page modal, like the debtor profile and the master record
  const formSnap = () => { const f = $("[data-pform]"); return f ? JSON.stringify([...new FormData(f)].filter(([k]) => k !== "reason").concat([["scheme", scheme?.id ?? null]])) : ""; };
  const isDirty = () => !!editor && formSnap() !== snap;
  function renderPanel() {
    const panel = $("[data-mpanel]"), root = $(".kyc-commercial");
    if (!editor) { panel.innerHTML = ""; root.dataset.view = "list"; return; }
    const withdraw = editor === "withdraw";
    const title = withdraw ? "Withdraw debtor override" : scopeKind === "debtor" ? "New debtor override" : "New type default";
    const sub = scopeKind === "debtor" ? `${debtor.label} · ID ${debtor.id}` : `${typeName()} · ${regionName()}`;
    panel.innerHTML = `<header class="kyc-dh kyc-mhead"><button type="button" class="kyc-btn kyc-icon kyc-back" data-close aria-label="Back to the policies" title="Back (Esc)">${glyph("left")}<span class="kyc-lbl">Policies</span></button><div class="kyc-dh-main"><h2>${esc(title)}</h2><p>${esc(sub)}</p></div></header>
      <div class="kyc-pbody"><form class="kyc-bform kyc-pform kyc-editor" data-pform novalidate>
        <section class="kyc-sec kyc-required" aria-label="Policy"><header><h3>${withdraw ? "Withdrawal" : "Policy"}</h3><span class="kyc-tag">${scopeKind === "debtor" ? "Debtor override" : "Type default"}</span></header>
          <div class="kyc-grid2">${withdraw ? fieldInput("date", "Withdrawal date", toIst(), { req: true, attrs: 'type="date"' }) : `${fieldInput("date", "Effective from", toIst(), { req: true, attrs: 'type="date"' })}
            ${fieldInput("discount", "Discount (%)", "", { attrs: 'type="number" min="0" max="100" step="any" placeholder="Inherit"' })}
            <div class="kyc-fld kyc-w2"><span class="kyc-fld-l">Scheme</span><span class="kyc-inline" data-scheme-line></span></div>`}</div>
          <div data-scheme-picker hidden></div></section>
        <section class="kyc-sec" id="kycSecSave" aria-label="Reason and save"><header><h3>Reason &amp; save</h3><span class="kyc-tag">Audited</span></header>
          <div class="kyc-grid2">${reasonField(withdraw ? REASON_WITHDRAW : REASON_TERMS)}</div><p class="kyc-err" data-form-err role="alert"></p>
          <div class="kyc-buttons"><button type="button" class="kyc-btn" data-cancel>Cancel</button><button type="submit" class="kyc-btn kyc-primary">${withdraw ? "Confirm withdrawal" : "Save policy"}</button></div></section>
      </form></div>`;
    syncScheme(); snap = formSnap();
    root.dataset.view = "panel";
    panel.querySelector("input")?.focus();
  }
  function syncScheme() {
    const line = $("[data-scheme-line]"); if (!line) return;
    line.innerHTML = `<b data-scheme-name>${esc(scheme?.scheme_name || "Inherits")}</b><button type="button" class="kyc-btn" data-scheme>Choose…</button>${scheme ? '<button type="button" class="kyc-btn" data-scheme-clear>Clear</button>' : ""}`;
  }
  async function requestClose() {
    if (!editor) return;
    if (isDirty() && !(await askDiscard(host, "The policy has not been saved."))) return;
    editor = null; scheme = null; renderPanel();
  }

  let schemeSeq = 0;
  async function searchSchemes(query) {
    const box = $("[data-scheme-picker]"); if (!box) return;
    const mine = ++schemeSeq; box.hidden = false;
    box.innerHTML = `<div class="kyc-search"><span aria-hidden="true">${glyph("search", 14)}</span><input type="search" name="sq" aria-label="Search schemes" placeholder="Search schemes" value="${esc(query)}" autocomplete="off"></div><div data-scheme-results class="kyc-picker">${stateBox("Loading…", "loading")}</div>`;
    box.querySelector("[name=sq]").focus();
    await fetchSchemes(query, mine);
  }
  async function fetchSchemes(query, mine = ++schemeSeq) {
    const results = $("[data-scheme-results]"); if (!results) return;
    try {
      const d = await read("ei_debtor_scheme_page", { p_search: query, p_limit: 30, p_offset: 0 });
      if (gone || mine !== schemeSeq) return;
      const list = (d.rows || []).filter((r) => r.scheme_name);
      results.innerHTML = list.length ? `<ul class="kyc-picklist">${list.map((r) => `<li><button type="button" data-scheme-pick="${esc(r.id)}" data-name="${esc(r.scheme_name)}">${esc(r.scheme_name)}</button></li>`).join("")}</ul>` : '<p class="kyc-hint">No matching schemes.</p>';
    } catch (error) { if (!gone) results.innerHTML = stateBox(esc(debtorError(error)), "error"); }
  }

  async function submit(form) {
    const err = form.querySelector("[data-form-err]"), v = Object.fromEntries(new FormData(form)), withdraw = editor === "withdraw";
    const fail = (m) => { err.textContent = m; };
    err.textContent = "";
    if (!String(v.reason || "").trim()) return fail("Enter a reason (recorded in the audit history).");
    if (!v.date) return fail("Choose a date.");
    const discount = num(v.discount);
    if (!withdraw && discount === null && !scheme) return fail("Enter a discount, choose a scheme, or provide both.");
    if (discount !== null && (discount < 0 || discount > 100)) return fail("The discount must be between 0 and 100.");
    const buttons = [...form.querySelectorAll("button")]; buttons.forEach((b) => { b.disabled = true; });
    try {
      if (withdraw) await read("ei_debtor_terms_withdraw", { p_debtor: debtor.id, p_revision: revision, p_to: v.date, p_reason: v.reason.trim() });
      else await read("ei_debtor_terms_set", { ...scopeArgs(), p_revision: revision, p_discount: discount, p_scheme: scheme?.id ?? null, p_from: v.date, p_reason: v.reason.trim() });
    } catch (error) {
      buttons.forEach((b) => { b.disabled = false; });
      err.textContent = debtorError(error);
      if (String(error?.code) === "40001") { err.insertAdjacentHTML("beforeend", ' <button type="button" class="kyc-btn" data-reload>Reload current version</button>'); err.querySelector("[data-reload]").onclick = () => { editor = null; scheme = null; renderPanel(); refresh(); }; }
      else if (String(error?.code) === "42501") ctx.onDenied?.();
      return;
    }
    editor = null; scheme = null; historyRow = null; renderPanel();
    onChange?.({ kind: "terms" }); toast?.(withdraw ? "Override withdrawn." : "Policy saved.");
    await refresh();
  }
  const refresh = async () => { await Promise.all([loadHistory(true), loadEffective()]); };

  const select = (kindName) => { scopeKind = kindName; editor = null; historyRow = null; query = ""; pickQuery = ""; drawerOpen = false; renderNav(); renderPanel(); rows = []; total = 0; status = "idle"; renderMain(); loadHistory(true); loadEffective(); };
  host.addEventListener("click", onClick); host.addEventListener("change", onChange_); host.addEventListener("input", onInput); host.addEventListener("submit", onSubmit); host.addEventListener("keydown", onKey);
  const closeDrawer = (focusBtn = true) => { drawerOpen = false; renderMain(); if (focusBtn) $("[data-cdrawer]")?.focus(); };
  function onClick(event) {
    const t = event.target;
    const sk = t.closest("[data-scope-kind]"); if (sk) { if (sk.dataset.scopeKind !== scopeKind) select(sk.dataset.scopeKind); return; }
    if (t.closest("[data-cdrawer]")) { drawerOpen = !drawerOpen; renderMain(); $(drawerOpen ? ".kyc-drawer select, .kyc-drawer input" : "[data-cdrawer]")?.focus(); return; }
    if (t.closest("[data-cdrawer-close]")) { closeDrawer(); return; }
    if (t.closest("[data-creset]")) { type = null; region = null; if (scopeKind === "debtor") { debtor = null; } rows = []; total = 0; status = "idle"; editor = null; renderMain(); loadHistory(true); return; }
    if (drawerOpen && !t.closest(".kyc-filters")) { drawerOpen = false; renderMain(); }
    const pick = t.closest("[data-pick]"); if (pick) { debtor = { id: Number(pick.dataset.pick), label: pick.dataset.label }; pickQuery = ""; query = ""; renderMain(); refresh(); return; }
    if (t.closest("[data-clear-debtor]")) { debtor = null; editor = null; drawerOpen = false; rows = []; total = 0; status = "idle"; renderMain(); return; }
    if (t.closest("[data-close]") || t.closest("[data-cancel]")) { requestClose(); return; }
    if (t.closest("[data-new]")) { editor = "new"; scheme = null; renderPanel(); return; }
    if (t.closest("[data-withdraw]")) { editor = "withdraw"; renderPanel(); return; }
    if (t.closest("[data-scheme]")) { searchSchemes(""); return; }
    if (t.closest("[data-scheme-clear]")) { scheme = null; syncScheme(); return; }
    const sp = t.closest("[data-scheme-pick]"); if (sp) { scheme = { id: Number(sp.dataset.schemePick), scheme_name: sp.dataset.name }; syncScheme(); $("[data-scheme-picker]").hidden = true; return; }
    const au = t.closest("[data-audit]"); if (au) { const i = Number(au.dataset.audit); historyRow = historyRow === i ? null : i; renderBody(); return; }
    if (t.closest("[data-more]")) { loadHistory(false); return; }
    if (t.closest("[data-retry]")) { loadHistory(true); }
  }
  function onChange_(event) {
    const t = event.target;
    if (t.name === "cscope") { if (t.value !== scopeKind) select(t.value); return; }
    if (t.name === "ctype") { type = num(t.value); editor = null; historyRow = null; status = hasScope() ? "loading" : "idle"; renderMain(); loadHistory(true); }
    else if (t.name === "cregion") { region = num(t.value); editor = null; historyRow = null; status = hasScope() ? "loading" : "idle"; renderMain(); loadHistory(true); }
    else if (t.name === "casof" && t.value) { asOf = t.value; loadEffective(); }
  }
  function onInput(event) {
    const t = event.target;
    if (t.name === "cq") { pickQuery = t.value; clearTimeout(onInput.a); onInput.a = setTimeout(() => findDebtors(t.value.trim()), 250); }
    else if (t.name === "cfilter") { query = t.value; renderBody(); const m = $("[data-mhead] .kyc-search-end .kyc-meta"); if (m) m.textContent = `${filtered().length} of ${total}`; }
    else if (t.name === "sq") { clearTimeout(onInput.b); onInput.b = setTimeout(() => fetchSchemes(t.value.trim()), 250); }
  }
  function onKey(event) {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    if (editor) { event.preventDefault(); event.stopPropagation(); requestClose(); }
    else if (drawerOpen) { event.preventDefault(); event.stopPropagation(); closeDrawer(); }
  }
  // Esc must also work when focus was left on the page behind the modal
  const onDocKey = (event) => { if (event.key === "Escape" && !event.defaultPrevented && editor && host.isConnected && !host.contains(event.target) && !host.querySelector(".kyc-guard")) { event.preventDefault(); requestClose(); } };
  document.addEventListener("keydown", onDocKey);
  async function onSubmit(event) {
    if (event.target.matches("[data-pform]")) { event.preventDefault(); submit(event.target); }
  }

  renderNav(); renderMain(); renderPanel();
  if (debtor) refresh();
  return {
    refresh() { renderNav(); renderMain(); },
    dispose() { gone = true; historyView?.dispose(); document.removeEventListener("keydown", onDocKey); host.removeEventListener("click", onClick); host.removeEventListener("change", onChange_); host.removeEventListener("input", onInput); host.removeEventListener("submit", onSubmit); host.removeEventListener("keydown", onKey); host.replaceChildren(); },
  };
}
