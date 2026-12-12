// Commercial terms (discount and scheme policies) inside the Debtor KYC workspace, over the existing canonical ei_debtor_terms_* and
// ei_debtor_scheme_page contracts. Two scopes: a type-and-region default, or one debtor's override. Rendering follows rights.commercial
// ({view, edit}) and rights.audit; nothing is requested without the right and the server enforces every write.
import { esc, glyph, badge, stateBox, fieldInput, reasonField, toIst } from "./debtor-kyc-ui.js?v=20261212-kyc3";
import { debtorError } from "./ei-debtor-contract.js?kyc=4";
import { mountHistory } from "./debtor-kyc-audit.js?v=20261212-kyc3";

const PAGE = 25;
const SOURCE = { OVERRIDE: "Debtor override", TYPE: "Type–region default", UNCONFIGURED: "Not configured" };
const num = (v) => v === "" || v == null ? null : Number(v);

export function mountCommercial(host, ctx) {
  const { read, rights, getLookups, toast, onChange } = ctx;
  const canEdit = !!rights.commercial?.edit, canAudit = !!rights.audit?.view;
  let scopeKind = ctx.initialDebtor ? "debtor" : "type";
  let type = null, region = null, debtor = ctx.initialDebtor || null; // debtor = { id, label }
  let asOf = toIst(), editor = null, historyRow = null, rows = [], total = 0, revision = 0, status = "idle", gone = false, seq = 0, scheme = null, historyView = null;
  const L = () => getLookups() || {};
  const types = () => (L().types || []);
  const regions = () => (L().regions || []);

  host.innerHTML = `<div class="kyc-commercial" data-view="scope"><aside class="kyc-cscope" aria-label="Policy scope" data-scope></aside><section class="kyc-cmain" data-main></section></div>`;
  const $ = (s) => host.querySelector(s);

  const scopeArgs = () => ({ p_debtor: scopeKind === "debtor" ? debtor?.id ?? null : null, p_type: scopeKind === "type" ? type : null, p_region: scopeKind === "type" ? region : null });
  const hasScope = () => scopeKind === "debtor" ? !!debtor : !!(type && region);

  function renderScope() {
    const scope = $("[data-scope]");
    scope.innerHTML = `<div class="kyc-seg" role="tablist" aria-label="Policy scope"><button type="button" role="tab" data-scope-kind="type" aria-selected="${scopeKind === "type"}">Type default</button><button type="button" role="tab" data-scope-kind="debtor" aria-selected="${scopeKind === "debtor"}">Debtor override</button></div>
      ${scopeKind === "type" ? `<div class="kyc-stack">
          <label class="kyc-fld"><span class="kyc-fld-l">Debtor type</span><select name="ctype"><option value="">Select…</option>${types().map((t) => `<option value="${t.id}" ${t.id === type ? "selected" : ""}>${esc(t.name)}${t.is_active === false ? " (inactive)" : ""}</option>`).join("")}</select></label>
          <label class="kyc-fld"><span class="kyc-fld-l">Region</span><select name="cregion"><option value="">Select…</option>${regions().map((r) => `<option value="${r.id}" ${r.id === region ? "selected" : ""}>${esc(r.name)}</option>`).join("")}</select></label>
          <p class="kyc-hint">The default applies to every debtor of this type in this region unless the debtor has an override.</p></div>`
        : `<div class="kyc-stack">${debtor ? `<div class="kyc-picked"><b>${esc(debtor.label)}</b><span>ID ${esc(debtor.id)}</span><button type="button" class="kyc-btn" data-clear-debtor>Change debtor</button></div>
            <label class="kyc-fld"><span class="kyc-fld-l">Effective on</span><input type="date" name="casof" value="${esc(asOf)}"></label>` : `<div class="kyc-search"><span aria-hidden="true">${glyph("search", 14)}</span><input type="search" name="cq" aria-label="Find a debtor" placeholder="Find a debtor by name" autocomplete="off"></div><div data-picker class="kyc-picker"></div>
            <form class="kyc-idform" data-idform><label class="kyc-fld"><span class="kyc-fld-l">Or open by debtor ID</span><span class="kyc-inline"><input name="cid" inputmode="numeric" pattern="[1-9][0-9]*" placeholder="Debtor ID"><button type="submit" class="kyc-btn">Open</button></span></label><small class="kyc-err" data-id-err role="alert"></small></form>`}</div>`}`;
  }

  // ---- debtor finder: the register (KYC view), a host-supplied finder (Executive Intelligence Finance lens) or a typed ID — never an unauthorised read.
  let pickSeq = 0;
  async function findDebtors(query) {
    const picker = $("[data-picker]"); if (!picker) return;
    const mine = ++pickSeq;
    if (!rights.view && !ctx.debtorFinder) { picker.innerHTML = '<p class="kyc-hint">Enter the debtor ID to open a debtor’s policies.</p>'; return; }
    picker.innerHTML = stateBox("Searching…", "loading");
    try {
      let list;
      if (rights.view) { const d = await read("ei_debtor_register_page", { p_search: query, p_limit: 20, p_offset: 0 }); list = (d.rows || []).filter((r) => r.debtor_id).map((r) => ({ id: r.debtor_id, label: r.display_name || r.ledger_name })); }
      else list = await ctx.debtorFinder(query); // supplied by the Executive Intelligence host for Finance-lens users; never requested here
      if (gone || mine !== pickSeq) return;
      picker.innerHTML = list.length ? `<ul class="kyc-picklist">${list.map((r) => `<li><button type="button" data-pick="${esc(r.id)}" data-label="${esc(r.label)}">${esc(r.label)}</button></li>`).join("")}</ul>` : '<p class="kyc-hint">No matching debtors.</p>';
    } catch (error) { if (!gone && mine === pickSeq) picker.innerHTML = stateBox(esc(debtorError(error)), "error"); }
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

  function renderMain() {
    const main = $("[data-main]"); historyView?.dispose(); historyView = null;
    if (!hasScope()) { main.innerHTML = `<div class="kyc-empty"><div class="kyc-empty-card"><h2>Commercial policies</h2><p>${scopeKind === "type" ? "Choose a debtor type and region to see or change its default discount and scheme." : "Find a debtor to see their effective terms and any override."}</p></div></div>`; return; }
    const title = scopeKind === "debtor" ? debtor.label : `${esc(types().find((t) => t.id === type)?.name || "Type")} · ${esc(regions().find((r) => r.id === region)?.name || "Region")}`;
    const open = rows.some((r) => !r.effective_to);
    const typeInactive = scopeKind === "type" && types().find((t) => t.id === type)?.is_active === false;
    main.innerHTML = `<header class="kyc-ph"><button type="button" class="kyc-btn kyc-icon kyc-back" data-back aria-label="Back to scope">${glyph("left")}</button><div><h2>${scopeKind === "debtor" ? esc(title) : title}</h2><p>${scopeKind === "debtor" ? "Debtor override" : "Type–region default"} · policy history</p></div>
        ${canEdit && status === "ready" && !typeInactive ? `<div class="kyc-ph-actions"><button type="button" class="kyc-btn kyc-primary" data-new>${glyph("plus", 14)}<span class="kyc-lbl">${scopeKind === "debtor" ? "Add override" : "Add default"}</span></button>${scopeKind === "debtor" && open ? '<button type="button" class="kyc-btn" data-withdraw>Withdraw override</button>' : ""}</div>` : ""}</header>
      <div data-effective></div><div data-editor>${editor ? editorHtml() : ""}</div>
      <div class="kyc-tablewrap">${status === "loading" ? stateBox("Loading policy history…", "loading") : status === "error" ? stateBox(`${esc(ctx.errorText)} <button type="button" class="kyc-btn" data-retry>Retry</button>`, "error")
        : !rows.length ? stateBox("No policies have been recorded for this scope.") : `<table class="kyc-table"><thead><tr><th scope="col">Effective</th><th scope="col">Discount</th><th scope="col">Scheme</th><th scope="col">Reason</th>${canAudit ? '<th scope="col"><span class="kyc-sr">History</span></th>' : ""}</tr></thead>
          <tbody>${rows.map((r, i) => `<tr><td class="kyc-strong">${esc(r.effective_from)} → ${esc(r.effective_to ?? "open")}</td><td>${r.discount_percent == null ? "Inherits" : esc(r.discount_percent) + "%"}</td><td>${r.scheme_id == null ? "Inherits" : esc(r.scheme_name || r.scheme_id)}</td><td class="kyc-wrap">${esc(r.reason || "")}</td>${canAudit ? `<td><button type="button" class="kyc-btn" data-audit="${i}">${glyph("history", 13)}<span class="kyc-lbl">History</span></button></td>` : ""}</tr>
          ${historyRow === i ? `<tr class="kyc-subrow"><td colspan="5"><div data-row-history></div></td></tr>` : ""}`).join("")}</tbody></table>
          ${rows.length < total ? `<div class="kyc-more"><button type="button" class="kyc-btn" data-more>Load more (${total - rows.length} remaining)</button></div>` : ""}`}</div>`;
    renderEffective();
    if (historyRow != null && rows[historyRow]) {
      historyView = mountHistory($("[data-row-history]"), { read, entities: [[scopeKind === "debtor" ? "ei_debtor_terms_override" : "ei_debtor_type_terms", "Changes"]], id: scopeKind === "debtor" ? debtor.id : rows[historyRow].id, lookups: L(), title: "Policy history" });
    }
  }

  function editorHtml() {
    const withdraw = editor === "withdraw";
    return `<form class="kyc-pform kyc-editor" data-pform novalidate><header><h3>${withdraw ? "Withdraw debtor override" : scopeKind === "debtor" ? "New debtor override" : "New type default"}</h3></header>
      <div class="kyc-grid3">${withdraw ? fieldInput("date", "Withdrawal date", toIst(), { req: true, attrs: 'type="date"' }) : `${fieldInput("date", "Effective from", toIst(), { req: true, attrs: 'type="date"' })}
        ${fieldInput("discount", "Discount (%)", "", { attrs: 'type="number" min="0" max="100" step="any" placeholder="Inherit"' })}
        <div class="kyc-fld"><span class="kyc-fld-l">Scheme</span><span class="kyc-inline"><b data-scheme-name>${esc(scheme?.scheme_name || "Inherits")}</b><button type="button" class="kyc-btn" data-scheme>Choose…</button>${scheme ? '<button type="button" class="kyc-btn" data-scheme-clear>Clear</button>' : ""}</span></div>`}
        ${reasonField()}</div><div data-scheme-picker hidden></div><p class="kyc-err" data-form-err role="alert"></p>
      <div class="kyc-buttons"><button type="submit" class="kyc-btn kyc-primary">${withdraw ? "Confirm withdrawal" : "Save policy"}</button><button type="button" class="kyc-btn" data-cancel>Cancel</button></div></form>`;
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
      if (String(error?.code) === "40001") { err.insertAdjacentHTML("beforeend", ' <button type="button" class="kyc-btn" data-reload>Reload current version</button>'); err.querySelector("[data-reload]").onclick = () => { editor = null; refresh(); }; }
      else if (String(error?.code) === "42501") ctx.onDenied?.();
      return;
    }
    editor = null; scheme = null; historyRow = null;
    onChange?.({ kind: "terms" }); toast?.(withdraw ? "Override withdrawn." : "Policy saved.");
    await refresh();
  }
  const refresh = async () => { await Promise.all([loadHistory(true), loadEffective()]); };

  const select = (kindName) => { scopeKind = kindName; editor = null; historyRow = null; renderScope(); loadHistory(true); loadEffective(); if (kindName === "debtor" && !debtor) findDebtors(""); };
  host.addEventListener("click", onClick); host.addEventListener("change", onChange_); host.addEventListener("input", onInput); host.addEventListener("submit", onSubmit);
  function onClick(event) {
    const t = event.target;
    const sk = t.closest("[data-scope-kind]"); if (sk) { if (sk.dataset.scopeKind !== scopeKind) select(sk.dataset.scopeKind); return; }
    const pick = t.closest("[data-pick]"); if (pick) { debtor = { id: Number(pick.dataset.pick), label: pick.dataset.label }; renderScope(); $(".kyc-commercial").dataset.view = "main"; refresh(); return; }
    if (t.closest("[data-clear-debtor]")) { debtor = null; editor = null; renderScope(); renderMain(); findDebtors(""); return; }
    if (t.closest("[data-back]")) { $(".kyc-commercial").dataset.view = "scope"; return; }
    if (t.closest("[data-new]")) { editor = "new"; scheme = null; renderMain(); $("[data-editor] input")?.focus(); return; }
    if (t.closest("[data-withdraw]")) { editor = "withdraw"; renderMain(); $("[data-editor] input")?.focus(); return; }
    if (t.closest("[data-cancel]")) { editor = null; scheme = null; renderMain(); return; }
    if (t.closest("[data-scheme]")) { searchSchemes(""); return; }
    if (t.closest("[data-scheme-clear]")) { scheme = null; const f = $("[data-pform]"); const keep = f ? Object.fromEntries(new FormData(f)) : {}; renderMain(); const nf = $("[data-pform]"); for (const [k, val] of Object.entries(keep)) if (nf?.elements[k]) nf.elements[k].value = val; return; }
    const sp = t.closest("[data-scheme-pick]"); if (sp) { scheme = { id: Number(sp.dataset.schemePick), scheme_name: sp.dataset.name }; $("[data-scheme-name]").textContent = scheme.scheme_name; $("[data-scheme-picker]").hidden = true; return; }
    const au = t.closest("[data-audit]"); if (au) { const i = Number(au.dataset.audit); historyRow = historyRow === i ? null : i; renderMain(); return; }
    if (t.closest("[data-more]")) { loadHistory(false); return; }
    if (t.closest("[data-retry]")) { loadHistory(true); }
  }
  function onChange_(event) {
    const t = event.target;
    if (t.name === "ctype") { type = num(t.value); editor = null; historyRow = null; loadHistory(true); if (hasScope()) $(".kyc-commercial").dataset.view = "main"; }
    else if (t.name === "cregion") { region = num(t.value); editor = null; historyRow = null; loadHistory(true); if (hasScope()) $(".kyc-commercial").dataset.view = "main"; }
    else if (t.name === "casof" && t.value) { asOf = t.value; loadEffective(); }
  }
  function onInput(event) {
    const t = event.target;
    if (t.name === "cq") { clearTimeout(onInput.a); onInput.a = setTimeout(() => findDebtors(t.value.trim()), 250); }
    else if (t.name === "sq") { clearTimeout(onInput.b); onInput.b = setTimeout(() => fetchSchemes(t.value.trim()), 250); }
  }
  async function onSubmit(event) {
    if (event.target.matches("[data-pform]")) { event.preventDefault(); submit(event.target); }
    else if (event.target.matches("[data-idform]")) {
      event.preventDefault();
      const err = $("[data-id-err]"), id = event.target.elements.cid.value.trim();
      err.textContent = "";
      if (!/^[1-9][0-9]*$/.test(id)) { err.textContent = "Enter a debtor ID (digits only)."; return; }
      try { const d = await read("ei_debtor_terms_get", { p_id: Number(id), p_date: asOf }); if (!d) { err.textContent = "No debtor was found with that ID."; return; } debtor = { id: Number(id), label: `Debtor #${id}` }; renderScope(); $(".kyc-commercial").dataset.view = "main"; refresh(); }
      catch (error) { err.textContent = debtorError(error); }
    }
  }

  renderScope(); renderMain();
  if (scopeKind === "debtor" && !debtor) findDebtors("");
  else if (debtor) refresh();
  return {
    refresh() { renderScope(); renderMain(); },
    dispose() { gone = true; historyView?.dispose(); host.removeEventListener("click", onClick); host.removeEventListener("change", onChange_); host.removeEventListener("input", onInput); host.removeEventListener("submit", onSubmit); host.replaceChildren(); },
  };
}
