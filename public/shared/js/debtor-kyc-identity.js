// Debtor identity inside the Debtor KYC workspace, over the deployed non-financial contracts only:
//   mountNewDebtor     -> ei_debtor_kyc_register_page (search first) + ei_debtor_create (KYC edit + Identity edit)
//   mountTallyReconcile-> ei_debtor_tally_master_pending / ei_debtor_tally_master_reconcile (queue: KYC view + Identity view)
// No Tally ledger is ever mandatory, no artificial ledger name or alias is generated, nothing is merged automatically, and no Finance
// data is requested. The server owns every rule; this file only presents it and handles its refusals.
import { esc, glyph, badge, stateBox, reasonField, askDiscard } from "./debtor-kyc-ui.js?v=20261215-kyc10";
import { debtorError } from "./ei-debtor-contract.js?kyc=4";

const DUP = "A debtor with this name already exists. Open it instead of creating another identity.";

// ------------------------------------------------------------------ New debtor ----------------------------------------------------
// ctx: { read, toast, onOpen(id), onCreated(id), onCancel(), onDenied(), initialReason }
const MATCH_IDLE = '<div class="kyc-matchempty"><b>Type at least two letters</b><span>Matching debtors are listed here so you can open one instead of creating a duplicate.</span></div>';
export function mountNewDebtor(host, ctx) {
  const { read } = ctx;
  let gone = false, seq = 0, busy = false;
  host.innerHTML = `<header class="kyc-dh"><button type="button" class="kyc-btn kyc-icon kyc-back" data-act="back" aria-label="Back to register" title="Back to register (Esc)">${glyph("left")}<span class="kyc-lbl">Register</span></button>
      <div class="kyc-dh-main"><h2>New debtor</h2><p>Creates a permanent debtor ID and an unverified draft. No Tally ledger is needed.</p></div>
      <div class="kyc-dh-strip"><ol class="kyc-steps" aria-label="Debtor onboarding steps"><li class="is-current" aria-current="step"><i>1</i>Create the debtor</li><li><i>2</i>Classify and add details</li><li><i>3</i>Supervisor verifies</li></ol></div></header>
    <div class="kyc-pbody"><div class="kyc-newwrap">
    <form class="kyc-bform kyc-newdebtor" data-new-form novalidate>
      <section class="kyc-sec kyc-required" aria-label="Debtor identity"><header><h3>Identity</h3><span class="kyc-tag is-req">Required</span></header>
        <label class="kyc-fld"><span class="kyc-fld-l">Debtor name<em>required</em></span><input name="name" maxlength="200" autocomplete="off" aria-describedby="kycNewHint" placeholder="Business name as it should appear in the register"></label>
        <p class="kyc-hint" id="kycNewHint">Existing debtors matching the name appear on the right as you type. If it is the same business, open that debtor instead so no duplicate identity is created.</p></section>
      <section class="kyc-sec" id="kycSecSave" aria-label="Reason and create"><header><h3>Reason &amp; create</h3><span class="kyc-tag">Audited</span></header>
        ${reasonField(ctx.initialReason || "")}
        <p class="kyc-err" data-new-err role="alert"></p>
        <div data-duplicates></div>
        <div class="kyc-buttons kyc-newbtns"><button type="button" class="kyc-btn" data-new-cancel>Cancel</button><button type="submit" class="kyc-btn kyc-primary" data-create>Create debtor</button></div></section>
    </form>
    <section class="kyc-sec kyc-existing" aria-label="Existing debtors"><header><h3>Existing debtors</h3><span class="kyc-tag">Duplicate check</span></header>
      <div data-matches class="kyc-matches" aria-live="polite">${MATCH_IDLE}</div></section>
    </div></div>`;
  const $ = (s) => host.querySelector(s);
  const form = $("[data-new-form]");
  let timer;
  async function search(text) {
    const box = $("[data-matches]"), mine = ++seq;
    const q = text.trim();
    if (q.length < 2) { box.innerHTML = MATCH_IDLE; return; }
    box.innerHTML = stateBox("Checking existing debtors…", "loading");
    try {
      const data = await read("ei_debtor_kyc_register_page", { p_search: q, p_limit: 8, p_offset: 0, p_sort: "name_asc" });
      if (gone || mine !== seq) return;
      const rows = (data.rows || []).filter((r) => r.debtor_id != null);
      box.innerHTML = rows.length
        ? `<p class="kyc-sub">${data.total_rows > rows.length ? `${data.total_rows} existing debtors match — showing ${rows.length}` : "Existing debtors that match"}</p><ul class="kyc-picklist">${rows.map((r) => `<li><button type="button" data-open="${esc(r.debtor_id)}">${esc(r.display_name || r.canonical_name || r.ledger_name)} <small>#${esc(r.debtor_id)}</small></button></li>`).join("")}</ul>`
        : '<div class="kyc-matchempty is-ok"><b>No existing debtor matches</b><span>This name is new — you can create it.</span></div>';
    } catch (error) { if (!gone && mine === seq) box.innerHTML = stateBox(esc(debtorError(error)), "error"); }
  }
  function candidates(list) {
    $("[data-duplicates]").innerHTML = `<div class="kyc-conflict" role="alert"><b>${esc(DUP)}</b><ul class="kyc-picklist">${list.map((c) => `<li><button type="button" data-open="${esc(c.debtor_id)}">${esc(c.display_name)} <small>#${esc(c.debtor_id)}</small></button></li>`).join("")}</ul></div>`;
  }
  async function submit() {
    if (busy) return;
    const err = $("[data-new-err]"), name = form.elements.name.value.trim(), why = form.elements.reason.value.trim();
    err.textContent = ""; $("[data-duplicates]").innerHTML = "";
    if (!name) { err.textContent = "Enter the debtor name."; form.elements.name.focus(); return; }
    if (!why) { err.textContent = "Enter a reason (recorded in the audit history)."; form.elements.reason.focus(); return; }
    busy = true; $("[data-create]").disabled = true;
    try {
      const out = await read("ei_debtor_create", { p_name: name, p_reason: why });
      if (out?.status === "duplicate") { candidates(out.candidates || []); err.textContent = "Nothing was created."; return; }
      if (out?.status !== "created" || out.debtor_id == null) { err.textContent = "The server did not confirm the new debtor. Search the register before trying again."; return; }
      ctx.toast?.("Debtor created — complete the classification and KYC details.");
      ctx.onCreated?.(Number(out.debtor_id), why);
    } catch (error) {
      err.textContent = debtorError(error);
      if (String(error?.code) === "23505") err.textContent = "This name collides with an existing identity or reserved ledger alias. Open the existing debtor instead.";
      await ctx.onDenied?.(error);
    } finally { busy = false; if (!gone) $("[data-create]").disabled = false; }
  }
  const onClick = (e) => {
    const open = e.target.closest("[data-open]"); if (open) { ctx.onOpen?.(Number(open.dataset.open)); return; }
    if (e.target.closest("[data-new-cancel]")) requestClose();
  };
  const isDirty = () => !!form.elements.name.value.trim() || form.elements.reason.value.trim() !== String(ctx.initialReason || "").trim();
  async function requestClose() {
    if (busy) return;
    if (isDirty() && ctx.confirmDiscard && !(await ctx.confirmDiscard("The debtor has not been created. The name and reason you entered will be lost."))) return;
    ctx.onCancel?.();
  }
  const onInput = (e) => { if (e.target.name === "name") { clearTimeout(timer); timer = setTimeout(() => search(e.target.value), 250); } };
  const onSubmit = (e) => { e.preventDefault(); submit(); };
  host.addEventListener("click", onClick); form.addEventListener("input", onInput); form.addEventListener("submit", onSubmit);
  form.elements.name.focus();
  return { requestClose, isDirty, dispose() { gone = true; clearTimeout(timer); host.removeEventListener("click", onClick); } };
}

// ------------------------------------------------------------------ Tally master reconciliation -------------------------------------
// ctx: { read, rights, toast, onChange, onOpen(id), onDenied() }
const PAGE = 25;
const REASON_TALLY = "Tally ledger reconciliation";
export function mountTallyReconcile(host, ctx) {
  const { read, rights } = ctx;
  const canEdit = !!rights.edit && !!rights.identity?.edit;
  let rows = [], total = 0, query = "", status = "idle", selected = null, gone = false, seq = 0, errorText = "", found = null, findSeq = 0;
  host.innerHTML = `<div class="kyc-tally kyc-masters" data-tally-root data-view="list"><section class="kyc-mlist" aria-label="Tally ledgers awaiting review"><div data-mhead></div><div class="kyc-tablewrap kyc-tlist-body" data-tlist></div></section>
      <aside class="kyc-mpanel" data-tpanel aria-label="Ledger review"></aside></div>`;
  const $ = (s) => host.querySelector(s), root = () => $("[data-tally-root]");
  const keyOf = (r) => JSON.stringify([r.company_key, r.ledger_key]); // an attribute-safe composite key (a NUL would be rewritten by the HTML parser)

  function renderHead() {
    const head = $("[data-mhead]"), a = document.activeElement, keep = host.contains(a) && a.name === "tq", pos = a?.selectionStart;
    head.innerHTML = `<div class="kyc-mbar kyc-toolbar"><div class="kyc-search"><span class="kyc-search-ico" aria-hidden="true">${glyph("search", 14)}</span><input type="search" name="tq" aria-label="Search pending ledgers" placeholder="Search ledger name" autocomplete="off" value="${esc(query)}">
        <span class="kyc-search-end">${status === "ready" ? `<span class="kyc-meta" role="status" aria-live="polite">${rows.length} of ${total}</span>` : ""}</span></div></div>
      <p class="kyc-note">${glyph("link", 13)}<span>Ledgers discovered in Tally that are waiting to be linked to a debtor. Nothing is merged automatically; existing aliases and provenance are always kept.</span></p>`;
    if (keep) { const el = $('[name="tq"]'); el.focus(); try { el.setSelectionRange(pos, pos); } catch {} }
  }
  const statusBadge = (r) => r.debtor_id != null ? badge("Name changed", "warn") : r.candidates?.length ? badge(`${r.candidates.length} possible match${r.candidates.length === 1 ? "" : "es"}`, "ok") : badge("No match", "neutral");

  async function load(reset = true) {
    const mine = ++seq;
    if (reset) { rows = []; total = 0; status = "loading"; render(); }
    try {
      const data = await read("ei_debtor_tally_master_pending", { p_search: query, p_limit: PAGE, p_offset: reset ? 0 : rows.length });
      if (gone || mine !== seq) return;
      rows = reset ? data.rows || [] : rows.concat(data.rows || []); total = Number(data.total_rows) || 0; status = "ready"; errorText = "";
      if (selected && !rows.some((r) => keyOf(r) === selected)) { selected = null; root().dataset.view = "list"; }
    } catch (error) { if (gone || mine !== seq) return; status = "error"; errorText = debtorError(error); await ctx.onDenied?.(error); }
    render();
  }
  const current = () => rows.find((r) => keyOf(r) === selected) || null;

  function render() {
    renderHead();
    const list = $("[data-tlist]");
    if (status === "loading") list.innerHTML = stateBox("Loading ledgers…", "loading");
    else if (status === "error") list.innerHTML = stateBox(`${esc(errorText)} <button type="button" class="kyc-btn" data-tally-retry>Retry</button>`, "error");
    else if (!rows.length) list.innerHTML = `<div class="kyc-empty-card"><h3>${query ? "No ledger matches" : "No ledgers are waiting for review"}</h3>
        <p>${query ? "Try a different search." : "Newly discovered Tally ledgers appear here once the office Tally master feed is connected. That feed has not been deployed yet, so this queue can be empty."}</p>
        <p>You do not need it to add a debtor: use <b>New debtor</b> in the Debtors section to create an identity directly.</p></div>`;
    else list.innerHTML = `<table class="kyc-table kyc-mtable"><thead><tr><th scope="col">Ledger</th><th scope="col">Company</th><th scope="col">Review</th></tr></thead>
      <tbody>${rows.map((r) => `<tr tabindex="0" data-tkey="${esc(keyOf(r))}" class="${keyOf(r) === selected ? "is-selected" : ""}"><td data-label="Ledger" class="kyc-strong">${esc(r.ledger_name)}</td><td data-label="Company">${esc(r.company_key)}</td><td data-label="Review">${statusBadge(r)}${r.debtor_id != null ? ' <span class="kyc-dim">previously linked</span>' : ""}</td></tr>`).join("")}</tbody></table>
      ${rows.length < total ? `<div class="kyc-more"><button type="button" class="kyc-btn" data-tally-more>Load more (${total - rows.length} remaining)</button></div>` : `<div class="kyc-end">${total} ledger${total === 1 ? "" : "s"} awaiting review</div>`}`;
    renderPanel();
  }

  let snap = "";
  const formSnap = () => { const p = $("[data-tpanel]"); return p ? JSON.stringify([p.querySelector('[name="fq"]')?.value || "", p.querySelector('[name="reason"]')?.value || ""]) : ""; };
  const isDirty = () => !!selected && formSnap() !== snap;
  async function requestClose() {
    if (!selected) return;
    if (isDirty() && !(await askDiscard(host, "The search or reason you entered has not been used."))) return;
    selected = null; root().dataset.view = "list"; render();
  }

  function renderPanel() {
    const panel = $("[data-tpanel]"), r = current();
    if (!r) { panel.innerHTML = ""; return; }
    const cands = r.candidates || [];
    panel.innerHTML = `<header class="kyc-dh kyc-mhead"><button type="button" class="kyc-btn kyc-icon kyc-back" data-tally-back aria-label="Back to the ledger list" title="Back (Esc)">${glyph("left")}<span class="kyc-lbl">Ledgers</span></button>
        <div class="kyc-dh-main"><h2>${esc(r.ledger_name)}</h2><p>Tally ledger · company ${esc(r.company_key)} · revision ${esc(r.revision)}</p></div>${r.debtor_id != null ? badge("Name changed — review required", "warn") : badge("New ledger", "neutral")}</header>
      <div class="kyc-pbody"><div class="kyc-bform kyc-tallyform">
        ${r.debtor_id != null ? `<p class="kyc-lead">This ledger was linked to debtor #${esc(r.debtor_id)} before its name changed. Confirm the link again or choose another debtor; the previous alias is preserved. <button type="button" class="kyc-link" data-open="${esc(r.debtor_id)}">Open debtor</button></p>` : ""}
        <section class="kyc-sec kyc-required" aria-label="Possible existing debtors"><header><h3>Possible existing debtors</h3><span class="kyc-tag">${cands.length}</span></header>
          ${cands.length ? `<ul class="kyc-picklist kyc-tcands">${cands.map((c) => `<li><span>${esc(c.display_name)} <small>#${esc(c.debtor_id)}</small></span> <button type="button" class="kyc-link" data-open="${esc(c.debtor_id)}">Open</button>${canEdit ? ` <button type="button" class="kyc-btn" data-link="${esc(c.debtor_id)}">${glyph("link", 14)} Link here</button>` : ""}</li>`).join("")}</ul>` : '<p class="kyc-hint">No existing debtor matches this ledger.</p>'}</section>
        ${canEdit ? `<section class="kyc-sec" aria-label="Link to another debtor"><header><h3>Link to another debtor</h3><span class="kyc-tag">Optional</span></header>
          <div class="kyc-search"><span class="kyc-search-ico" aria-hidden="true">${glyph("search", 14)}</span><input type="search" name="fq" aria-label="Find a debtor" placeholder="Find a debtor by name" autocomplete="off"></div><div data-found class="kyc-picker"></div></section>
        <section class="kyc-sec" id="kycSecSave" aria-label="Reason and create"><header><h3>Reason &amp; create</h3><span class="kyc-tag">Audited</span></header>
          <form class="kyc-pform" data-tally-form novalidate><div class="kyc-grid2">${reasonField(REASON_TALLY)}</div>
          <p class="kyc-hint">${cands.length ? "Creating a new draft is blocked while an exact existing debtor is listed above — link to it, or open it to compare." : "No existing debtor matches. You can create a Tally-origin unverified draft for this ledger."}</p>
          <p class="kyc-err" data-tally-err role="alert"></p>
          <div class="kyc-buttons"><button type="button" class="kyc-btn" data-tally-back>Cancel</button><button type="button" class="kyc-btn kyc-primary" data-create ${cands.length ? "disabled" : ""}>Create Tally-origin draft</button></div></form></section>` : '<p class="kyc-hint">You can review this ledger. Linking or creating needs the Identity Management edit permission.</p>'}
      </div></div>`;
    found = null; snap = formSnap();
    root().dataset.view = "panel";
    panel.tabIndex = -1; panel.focus({ preventScroll: true });
  }

  async function act(debtorId) {
    const r = current(), err = $("[data-tally-err]"), why = host.querySelector('[name="reason"]')?.value.trim();
    if (!r || !err) return;
    err.textContent = "";
    if (!why) { err.textContent = "Enter a reason (recorded in the audit history)."; host.querySelector('[name="reason"]')?.focus(); return; }
    host.querySelectorAll("[data-tpanel] button").forEach((b) => { b.disabled = true; });
    try {
      const out = await read("ei_debtor_tally_master_reconcile", { p_company_key: r.company_key, p_ledger_key: r.ledger_key, p_revision: Number(r.revision), p_debtor_id: debtorId, p_reason: why });
      ctx.toast?.(debtorId == null ? "Tally-origin draft created." : "Ledger linked to the debtor.");
      ctx.onChange?.({ id: out?.debtor_id, action: "TALLY" });
      selected = null; root().dataset.view = "list"; await load(true);
      if (out?.debtor_id != null && debtorId == null) ctx.onOpen?.(Number(out.debtor_id));
    } catch (error) {
      const code = String(error?.code);
      if (code === "40001") { ctx.toast?.("This ledger changed while you were reviewing. The queue was reloaded.", "warn"); selected = null; root().dataset.view = "list"; await load(true); return; }
      const keepWhy = why; renderPanel();
      const e2 = $("[data-tally-err]"), rf = host.querySelector('[name="reason"]');
      if (rf) { rf.value = keepWhy; snap = formSnap(); }
      if (e2) e2.textContent = code === "23505" ? "Identity collision: this ledger name or key already belongs to another debtor or has several source IDs. Resolve it by linking to the existing debtor; nothing was changed." : debtorError(error);
      await ctx.onDenied?.(error);
    }
  }

  async function find(text) {
    const box = $("[data-found]"), mine = ++findSeq, q = text.trim();
    if (!box) return;
    if (q.length < 2) { box.innerHTML = ""; return; }
    box.innerHTML = stateBox("Searching…", "loading");
    try {
      const data = await read("ei_debtor_kyc_register_page", { p_search: q, p_limit: 8, p_offset: 0, p_sort: "name_asc" });
      if (gone || mine !== findSeq) return;
      const list = (data.rows || []).filter((x) => x.debtor_id != null);
      box.innerHTML = list.length ? `<ul class="kyc-picklist">${list.map((x) => `<li><span>${esc(x.display_name || x.canonical_name || x.ledger_name)} <small>#${esc(x.debtor_id)}</small></span> <button type="button" class="kyc-btn" data-link="${esc(x.debtor_id)}">${glyph("link", 14)} Link here</button></li>`).join("")}</ul>` : '<p class="kyc-hint">No matching debtors.</p>';
    } catch (error) { if (!gone && mine === findSeq) box.innerHTML = stateBox(esc(debtorError(error)), "error"); }
  }

  const choose = (key) => { selected = key; renderPanel(); host.querySelectorAll("[data-tkey]").forEach((tr) => tr.classList.toggle("is-selected", tr.dataset.tkey === key)); };
  const onClick = (e) => {
    const t = e.target;
    const pick = t.closest("[data-tkey]"); if (pick) { choose(pick.dataset.tkey); return; }
    if (t.closest("[data-tally-back]")) { requestClose(); return; }
    if (t.closest("[data-tally-more]")) { load(false); return; }
    if (t.closest("[data-tally-retry]")) { load(true); return; }
    const open = t.closest("[data-open]"); if (open) { ctx.onOpen?.(Number(open.dataset.open)); return; }
    const link = t.closest("[data-link]"); if (link) { act(Number(link.dataset.link)); return; }
    if (t.closest("[data-create]")) act(null);
  };
  let qt, ft;
  const onInput = (e) => {
    if (e.target.name === "tq") { clearTimeout(qt); qt = setTimeout(() => { query = e.target.value.trim(); selected = null; root().dataset.view = "list"; load(true); }, 280); }
    if (e.target.name === "fq") { clearTimeout(ft); ft = setTimeout(() => find(e.target.value), 250); }
  };
  const onKey = (e) => {
    if (e.key === "Escape" && selected && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); requestClose(); return; }
    const tr = e.target.closest?.("tr[data-tkey]");
    if (tr && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); choose(tr.dataset.tkey); }
    else if (tr && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); (e.key === "ArrowDown" ? tr.nextElementSibling : tr.previousElementSibling)?.focus(); }
  };
  const onDocKey = (e) => { if (e.key === "Escape" && !e.defaultPrevented && selected && host.isConnected && !host.contains(e.target) && !host.querySelector(".kyc-guard")) { e.preventDefault(); requestClose(); } };
  host.addEventListener("click", onClick); host.addEventListener("input", onInput); host.addEventListener("keydown", onKey); document.addEventListener("keydown", onDocKey);
  renderHead(); load(true);
  return { refresh: () => load(true), dispose() { gone = true; clearTimeout(qt); clearTimeout(ft); host.removeEventListener("click", onClick); host.removeEventListener("input", onInput); host.removeEventListener("keydown", onKey); document.removeEventListener("keydown", onDocKey); } };
}
