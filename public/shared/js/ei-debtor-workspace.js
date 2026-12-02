import { normalizeProfile, normalizeField, fieldFromServerError } from "./ei-debtor-fields.js?kyc=1";
import { CLASS_DIMENSIONS, SORTS, classificationArgs, classificationOptions, changeClassification, fixedState, withFixedState, debtorError } from "./ei-debtor-contract.js?kyc=3";

// The profile has exactly two address lines (there is no third line), plus locality, PIN, state, country and the contact fields.
const PROFILE = {
  business_name: "Business name", contact_person: "Contact person", phone: "Phone", alternate_phone: "Alternate phone",
  email: "Email", address_line_1: "Address line 1", address_line_2: "Address line 2", locality: "Locality",
  postal_code: "Postal code", state_name: "State", country_name: "Country", gstin: "GSTIN", notes: "Notes",
};
const MASTER = {
  state: { label: "States / Union Territories", list: "states", fields: {} },
  district: { label: "Districts", list: "districts", fields: { district_name: "District name" } },
  coverage: { label: "Godown–district coverage", list: "coverage", fields: {} },
  area: { label: "Areas", list: "areas", fields: { area_name: "Area name" } },
  type: { label: "Debtor types", list: "types", fields: { code: "Code", name: "Name", definition: "Definition" } },
};
const DEBTOR_AUDIT = { ei_debtor: "Identity", ei_debtor_alias: "Aliases", ei_debtor_classification: "Classification", ei_debtor_kyc: "KYC profile" };
const MASTER_AUDIT = { state: "ei_debtor_state", district: "ei_debtor_district", coverage: "ei_debtor_godown_district", area: "ei_debtor_area", type: "ei_debtor_type" };
const STATUSES = ["ACTIVE", "DRAFT", "INACTIVE", "INVALID", "UNMAPPED"];
const statusLabel = (status) => STATUSES.includes(status) || ["UNVERIFIED", "VERIFIED", "REVIEW"].includes(status) ? status[0] + status.slice(1).toLowerCase() : "—";
const registerStatus = (status) => ({ DRAFT: "Missing / draft KYC", INVALID: "Invalid classification", UNMAPPED: "Unmapped ledger" })[status] || statusLabel(status);
const numberOrNull = (value) => value === "" || value == null ? null : Number(value);
const today = () => {
  const parts = new Intl.DateTimeFormat("en", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  return ["year", "month", "day"].map((key) => parts.find((part) => part.type === key).value).join("-");
};

/*
 * Update a container's fields in place. Rebuilding the <select> the user just changed (and calling focus() on its replacement) makes
 * WebKit and mobile Chromium reopen the picker straight after a choice. Selects and inputs are therefore diffed rather than recreated:
 * they keep their node and focus, and only options, value and disabled state change. Buttons and anything structurally different are
 * replaced so no stale handler survives.
 */
const REPLACED = new Set(["BUTTON", "A", "DETAILS", "SUMMARY", "TABLE", "FORM"]);
function syncAttributes(from, to) {
  for (const { name } of [...from.attributes]) if (!to.hasAttribute(name)) from.removeAttribute(name);
  for (const { name, value } of [...to.attributes]) if (from.getAttribute(name) !== value && !(name === "value" && from.tagName !== "OPTION")) from.setAttribute(name, value);
}
function morph(current, next) {
  if (current.nodeType !== next.nodeType || current.nodeName !== next.nodeName || REPLACED.has(next.nodeName)) { current.replaceWith(next); return; }
  if (current.nodeType === Node.TEXT_NODE) { if (current.data !== next.data) current.data = next.data; return; }
  syncAttributes(current, next);
  if (current.tagName === "SELECT") {
    const value = next.value;
    current.replaceChildren(...next.children);
    current.value = value;
    return;
  }
  if (current.tagName === "INPUT" || current.tagName === "TEXTAREA") return;
  morphChildren(current, next);
}
function morphChildren(current, next) {
  const from = [...current.childNodes];
  const to = [...next.childNodes];
  to.forEach((node, index) => { if (from[index]) morph(from[index], node); else current.append(node); });
  from.slice(to.length).forEach((node) => node.remove());
}
export function swapFields(container, html) {
  const template = document.createElement("template");
  template.innerHTML = html;
  morphChildren(container, template.content);
}

export function classificationFields(esc, lookups, values, { disabled = false, keepInactive = false, lockState = false } = {}) {
  const kerala = lockState ? fixedState(lookups, values) : null;
  return CLASS_DIMENSIONS.map(([key, label, list, name]) => {
    const choices = classificationOptions(lookups, key, values);
    const locked = key === "state_id" && !!kerala;
    const current = values[key];
    const missing = keepInactive && current && !choices.some((row) => String(row.id) === String(current));
    const old = missing && lookups?.[list]?.find((row) => String(row.id) === String(current));
    return `<label class="ei-field">${label}<select name="${key}" aria-label="${esc(label)}" ${disabled || locked || (!choices.length && !missing) ? "disabled" : ""} ${locked ? 'title="Kerala is fixed for IK"' : ""}>
      <option value="">${keepInactive ? "Not set" : "Any"}</option>
      ${missing ? `<option value="${esc(current)}" selected>${esc(old?.[name] || current)} (unavailable)</option>` : ""}
      ${choices.map((row) => `<option value="${esc(row.id)}" ${String(row.id) === String(current) ? "selected" : ""}>${esc(row[name])}</option>`).join("")}
      </select></label>`;
  }).join("");
}

export function mountDebtorWorkspace(host, { read, rights, partition, esc, money: money_, onChange, openDialog, glyph, trapTab }) {
  // Each right is separate and none implies another: profile, lifecycle/verification, master, identity/aliases, audit, commercial.
  const { kyc, commercial, master, identity, audit: auditRight, lifecycle: canLifecycle, balance } = rights;
  let lookups, cleanup = () => {};
  let view = kyc.view ? "register" : master.view ? "masters" : "commercial";
  let registerMode = kyc.view && !(partition === "unclassified" && balance) ? "history" : "outstanding";
  let filters = { partition };
  let search = "";
  let lifecycle = "";
  let sort = ""; // "" keeps each scope's server default; a chosen value is sent on every page request
  let masterKind = "district";
  let selected = new Map();
  let termsScope = { p_debtor: null, p_type: null, p_region: null };
  let termsDate = today();
  let debtorName = "";
  let formSequence = 0;
  const childDialogs = new Set();

  const button = (label, extra = "") => `<button type="button" class="ei-ctl" ${extra}>${esc(label)}</button>`;
  // Same responsive convention as the Ageing and Debtor KYC controls: icon with label on desktop, icon only on phones (.ei-ctl-text), name and tooltip always present.
  const iconButton = (icon, label, extra = "") => `<button type="button" class="ei-ctl" aria-label="${esc(label)}" title="${esc(label)}" ${extra}>${glyph(icon, 16)}<span class="ei-ctl-text">${esc(label)}</span></button>`;
  const input = (key, label, value = "", attrs = "", cls = "") => {
    const validated = /data-validate/.test(attrs);
    return `<label class="ei-field ${cls}">${/\brequired\b/.test(attrs) ? `<span class="ei-req">${label}</span>` : label}<input name="${key}" value="${esc(value ?? "")}" ${validated ? `aria-label="${esc(label)}" aria-describedby="err-${key}"` : ""} ${attrs}>${validated ? `<small class="ei-field-error" id="err-${key}" data-error-for="${key}" role="alert"></small>` : ""}</label>`;
  };
  const select = (key, label, options, current = "", placeholder = "Select…", disabled = false, cls = "") => `<label class="ei-field ${cls}">${label}<select name="${key}" aria-label="${esc(label)}" ${disabled ? "disabled" : ""}>${placeholder ? `<option value="">${placeholder}</option>` : ""}${options.map(([value, text]) => `<option value="${esc(value)}" ${String(value) === String(current) ? "selected" : ""}>${esc(text)}</option>`).join("")}</select></label>`;
  const choices = (key, name, all = false) => (lookups?.[key] || []).filter((row) => all || row.is_active !== false).map((row) => [row.id, row[name] + (row.is_active === false ? " (inactive)" : "")]);
  const nameFor = (key, id, name) => lookups?.[key]?.find((row) => String(row.id) === String(id))?.[name] ?? id ?? "—";
  const classNames = (record) => CLASS_DIMENSIONS.map(([key, , list, name]) => record[key] && nameFor(list, record[key], name)).filter(Boolean).join(" · ");
  const section = () => host.querySelector(".ei-kyc-content");
  const contentScroll = (element) => element.closest(".ei-kyc-dialog-body, .ei-kyc-content");
  const badge = (label, review = false) => `<span class="ei-badge ei-badge-${review ? "review" : "clear"}">${esc(label)}</span>`;
  const loading = '<span class="table-loading-spinner" aria-hidden="true"></span> Loading…';
  const state = (message, kind = "empty") => `<div role="${kind === "error" ? "alert" : "status"}" class="ei-state ${kind === "empty" ? "ei-state-unavailable" : kind}">${message}</div>`;
  const searchBox = (label, value = "") => `<div class="finance-search-wrap ei-searchbox">
    <span class="ei-search-icon" aria-hidden="true">${glyph("search", 14)}</span>
    <input name="search" type="text" aria-label="${esc(label)}" placeholder="${esc(label)}" value="${esc(value)}" autocomplete="off">
    <button type="button" class="input-clear-btn" aria-label="Clear search" title="Clear search" ${value ? "" : "hidden"}>${glyph("close", 14)}</button>
  </div>`;

  function bindSearch(box, update) {
    const input = box.querySelector("input");
    const clear = box.querySelector("button");
    let timer;
    const dispose = () => clearTimeout(timer);
    input.oninput = () => {
      dispose();
      clear.hidden = !input.value;
      timer = setTimeout(() => { if (input.isConnected) update(input.value.trim()); }, 250);
    };
    clear.onclick = () => {
      dispose();
      input.value = "";
      clear.hidden = true;
      input.focus();
      update("");
    };
    return dispose;
  }
  const setStatus = (message) => { const el = host.querySelector(".ei-kyc-notice"); if (el) el.textContent = message; };
  const reason = () => input("reason", "Reason", "", 'required maxlength=2000 placeholder="Recorded in audit history"', "ei-span-2");
  const sec = (title, inner, { tag = "", note = "", cls = "", aria = title } = {}) => `<section class="ei-kyc-sec ${cls}" ${aria ? `role="group" aria-label="${esc(aria)}"` : ""}><header class="ei-kyc-sec-head"><h4 class="ei-kyc-sec-title">${esc(title)}</h4>${tag ? `<span class="ei-kyc-tag ${tag === "Required" ? "is-required" : ""}">${tag}</span>` : ""}</header>${note ? `<p class="ei-note ei-kyc-sec-note">${note}</p>` : ""}${inner}</section>`;
  const classKeys = CLASS_DIMENSIONS.map(([key]) => key);
  // State is omitted when empty: the server derives it for IK and districts, and treats omission as "no State intent" in an unbound OK draft.
  const classPayload = (values) => Object.fromEntries(classKeys.map((key) => [key, numberOrNull(values[key])]).filter(([key, value]) => key !== "state_id" || value !== null));
  const classChanged = (event, next, update, fix = true) => {
    if (!classKeys.includes(event.target.name)) return;
    const key = event.target.name;
    update(changeClassification(next, key, event.target.value, lookups, fix));
  };

  function dialog(title) {
    const modal = openDialog(title, { onClose: () => childDialogs.delete(modal.el) });
    childDialogs.add(modal.el);
    return modal;
  }

  function loadInto(body, load, render) {
    const run = async () => {
      if (body.closest("dialog")?.classList.contains("ei-kyc-workspace") === false) body.nextElementSibling?.remove();
      body.innerHTML = state(loading, "loading");
      try {
        const data = await load();
        if (body.isConnected) render(data);
      } catch (error) {
        if (!body.isConnected) return;
        body.innerHTML = state(esc(debtorError(error)) + ' <button type="button" class="mis-retry-btn">Retry</button>', "error");
        body.querySelector("button").onclick = run;
      }
    };
    run();
    return run;
  }

  function paged(body, load, render, { filter = () => true, onPage = () => {} } = {}) {
    let offset = 0, total = Infinity, busy = false, shown = 0;
    body.innerHTML = '<div data-results></div><div data-more role="status"></div>';
    const results = body.firstElementChild;
    const more = body.lastElementChild;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) next(); }, { root: contentScroll(body), rootMargin: "0px 0px 64px" });
    let stopped = false;
    observer.observe(more);
    const next = async () => {
      if (stopped || busy || offset >= total || !more.isConnected) return;
      busy = true;
      more.innerHTML = state(loading, "loading");
      let failed = false;
      try {
        const data = await load(offset);
        if (stopped || !more.isConnected) return;
        const { rows } = data;
        total = Number(data.total_rows);
        offset = rows.length ? offset + rows.length : total;
        const visible = rows.filter(filter);
        shown += visible.length;
        onPage(data);
        render(results, visible);
        more.innerHTML = offset >= total && !shown ? state("No matching records") : "";
      } catch (error) {
        if (stopped || !more.isConnected) return;
        failed = true;
        more.innerHTML = state(esc(debtorError(error)) + ' <button type="button" class="mis-retry-btn">Retry</button>', "error");
        more.querySelector("button").onclick = next;
      } finally {
        busy = false;
        if (stopped || !more.isConnected || offset >= total) observer.disconnect();
        else if (!failed) { observer.unobserve(more); observer.observe(more); }
      }
    };
    next();
    return () => { stopped = true; observer.disconnect(); };
  }

  function form(body, fields, actions, submit, reload) {
    body.nextElementSibling?.remove();
    const formId = `debtor-form-${++formSequence}`;
    body.innerHTML = `<form id="${formId}" class="ei-kyc-form" novalidate>${fields}<div class="ei-state error" role="alert" data-form-error></div></form>`;
    const actionsHtml = actions.map(([key, label, variant], index) => `<button class="ei-ctl ${(variant ?? (index === actions.length - 1 ? "primary" : "")) === "primary" ? "ei-primary" : ""}" type="submit" form="${formId}" value="${key}">${label}</button>`).join("");
    body.insertAdjacentHTML("afterend", `<footer class="fin-age-footer ei-kyc-footer"><div class="ei-kyc-footer-aux"></div><div class="fin-age-footer-main">${actionsHtml}</div></footer>`);
    const el = body.firstElementChild;
    el.onsubmit = async (event) => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(el));
      const errorHost = el.querySelector("[data-form-error]");
      if ("reason" in values && !values.reason.trim()) {
        errorHost.textContent = "Enter a reason.";
        errorHost.scrollIntoView({ block: "nearest" });
        return;
      }
      const controls = [...body.nextElementSibling.querySelectorAll('button[type="submit"]')];
      controls.forEach((control) => { control.disabled = true; });
      errorHost.textContent = "";
      try { await submit(values, event.submitter?.value); }
      catch (error) {
        errorHost.textContent = error?.client || debtorError(error);
        if (error?.code === "40001" && reload) {
          errorHost.insertAdjacentHTML("beforeend", " " + button("Reload current version"));
          errorHost.lastElementChild.onclick = reload;
        }
      } finally {
        if (errorHost.textContent) errorHost.scrollIntoView({ block: "nearest" });
        controls.forEach((control) => { control.disabled = false; });
      }
    };
    return el;
  }

  // Completed classifications resolve State through the audited district; drafts saved before a district carry draft_state_id.
  function auditState(row) {
    const record = row.new_record || row.old_record;
    if (row.entity_name !== "ei_debtor_classification" || !record) return "";
    const stateId = record.state_id ?? record.draft_state_id ?? lookups?.districts?.find((item) => String(item.id) === String(record.district_id))?.state_id;
    return stateId ? `<dt>State / UT</dt><dd>${esc(nameFor("states", stateId, "state_name"))}</dd>` : "";
  }

  function audit(entity, id, title = "Audit history") {
    const { el, body } = dialog(title);
    const stop = paged(body, (offset) => read("ei_debtor_audit_page", { p_entity: entity, p_id: id, p_limit: 50, p_offset: offset }), (results, rows) => {
      results.insertAdjacentHTML("beforeend", rows.map((row) => `<details class="finance-modal-note fin-about ei-kyc-card"><summary>${esc(row.event_at)} · ${esc(row.operation)} · ${esc(row.reason)}</summary><dl><dt>Actor</dt><dd>${esc(row.actor_user_id)}</dd>${auditState(row)}<dt>Previous</dt><dd><pre>${esc(JSON.stringify(row.old_record, null, 2))}</pre></dd><dt>Current</dt><dd><pre>${esc(JSON.stringify(row.new_record, null, 2))}</pre></dd></dl></details>`).join(""));
    });
    el.addEventListener("close", stop, { once: true });
  }

  function changed(message) {
    if (!host.isConnected) return;
    onChange();
    selected.clear();
    renderView();
    setStatus(message);
  }

  function openProfile(id, label, financial) {
    const { el, body } = dialog(label);
    const reload = loadInto(body, () => read("ei_debtor_profile", { p_id: id }), (data) => {
      if (!data) { body.textContent = "Debtor profile unavailable."; return; }
      const profile = data.profile || {};
      let values = withFixedState(lookups, { ...data.classification });
      const initial = { ...values };
      const aliasHtml = (identity.view ? data.aliases || [] : []).map((alias, index) => `<li class="ei-kyc-alias"><span class="ei-kyc-alias-name">${esc(alias.source_name)}</span>${badge(alias.is_primary ? "Primary" : alias.is_active ? "Active" : "Inactive", !alias.is_primary && !alias.is_active)}${identity.edit && !alias.is_primary ? button(alias.is_active ? "Inactivate alias" : "Reactivate alias", `data-alias="${index}"`) : ""}</li>`).join("");
      const lifecycleLabel = data.status === "DRAFT"
        ? data.profile ? "Draft" : "Missing KYC profile"
        : statusLabel(data.status);
      const classificationLabel = data.classification_valid ? "Complete"
        : data.status === "ACTIVE" ? "Invalid classification" : "Incomplete classification";
      // Read-only, taken from the register row the profile was opened from (same amount semantics as the register); never stored with the profile.
      // Only with the Finance-backed balance right and a value the server actually returned: a denied or missing total is never shown as zero.
      const hasBalance = balance && financial && financial.signed_amount != null;
      const bills = Number(financial?.bill_count);
      const money = hasBalance ? `<dl class="ei-kyc-facts ei-kyc-money" aria-label="Financial summary"><div><dt>Signed outstanding</dt><dd>${esc(money_(financial.signed_amount))}</dd></div><div><dt>Bills</dt><dd>${financial.bill_count == null ? "Unavailable" : bills ? esc(bills) : "None outstanding"}</dd></div></dl>` : "";
      const state = sec("Debtor identity and status", `<div class="ei-context ei-kyc-profile-state">${badge(lifecycleLabel, data.status === "DRAFT")}
        ${badge(classificationLabel, !data.classification_valid)}${badge("Verification: " + statusLabel(profile.verification_status || "UNVERIFIED"), (profile.verification_status || "UNVERIFIED") !== "VERIFIED")}${kyc.edit ? "" : badge("View only")}</div>
        <p class="ei-note ei-kyc-sec-note">Lifecycle, classification completeness and verification are separate. Active does not mean the contact details have been independently verified.</p>
        <dl class="ei-kyc-facts"><div><dt>Debtor ID</dt><dd>${esc(id)}</dd></div><div><dt>Revision</dt><dd>${esc(data.revision ?? "—")}</dd></div></dl>${money}`, { cls: "ei-kyc-identity", aria: "Debtor identity" });
      const audits = !auditRight.view ? "" : Object.entries(DEBTOR_AUDIT).filter(([key]) => identity.view || !["ei_debtor", "ei_debtor_alias"].includes(key)).map(([key, label]) => button(label + " history", `data-audit="${key}"`)).join("");
      const verification = ["UNVERIFIED", "VERIFIED", "REVIEW"].map((key) => [key, statusLabel(key)]);
      const attributes = {
        email: 'type=email inputmode=email autocomplete=off autocapitalize=off spellcheck=false data-validate', phone: "type=tel inputmode=tel data-validate", alternate_phone: "type=tel inputmode=tel data-validate",
        postal_code: 'inputmode=numeric autocomplete=postal-code maxlength=12 data-validate', gstin: 'autocapitalize=characters spellcheck=false maxlength=24 data-validate',
        state_name: 'list="ei-state-names"', 
      };
      const stateNames = (lookups?.states || []).filter((row) => row.is_active !== false).map((row) => row.state_name);
      const ro = kyc.edit ? "" : "readonly";
      const field = (key, span = "") => input(key, PROFILE[key], profile[key], `${attributes[key] || ""} ${ro}`, span);
      const fields = `${state}
        ${sec("Classification", `<div class="ei-kyc-grid ei-kyc-cls" data-class>${classificationFields(esc, lookups, values, { keepInactive: true, disabled: !kyc.edit, lockState: true })}</div>`, { tag: "Required", note: "Region, Godown, State, District and Area are required to activate. IK selects Kerala automatically; an OK draft may keep a State only.", cls: "ei-kyc-required" })}
        ${sec("Business and contact", `<div class="ei-kyc-grid">${field("business_name", "ei-span-2")}${field("contact_person", "ei-span-2")}${field("phone")}${field("alternate_phone")}${field("email", "ei-span-2")}</div>`, { tag: "Optional" })}
        ${sec("Address", `<div class="ei-kyc-grid">${field("address_line_1", "ei-span-2")}${field("address_line_2", "ei-span-2")}${field("locality")}${field("postal_code")}${field("state_name")}${field("country_name")}</div><datalist id="ei-state-names">${stateNames.map((name) => `<option value="${esc(name)}"></option>`).join("")}</datalist>`, { tag: "Optional" })}
        ${sec("GSTIN and verification", `<div class="ei-kyc-grid">${field("gstin", "ei-span-2")}${select("verification_status", "Verification status", verification, profile.verification_status || "UNVERIFIED", "", !kyc.edit || !canLifecycle, "ei-span-2")}</div>${kyc.edit && !canLifecycle ? '<p class="ei-note">Changing the verification status needs the lifecycle and verification permission.</p>' : ""}`, { tag: "Optional" })}
        ${sec(kyc.edit ? "Notes and change reason" : "Notes", `<div class="ei-kyc-grid"><label class="ei-field ei-kyc-notes ei-span-all">Notes<textarea name="notes" rows="2" ${ro}>${esc(profile.notes || "")}</textarea></label>${kyc.edit ? reason() : ""}</div>`, { tag: kyc.edit ? "" : "Optional", aria: "" })}`;
      const showFieldError = (formEl, key, message) => {
        const slot = formEl?.querySelector(`[data-error-for="${key}"]`);
        const control = formEl?.elements?.[key];
        if (slot) slot.textContent = message || "";
        if (control) control.setAttribute("aria-invalid", message ? "true" : "false");
      };
      let formEl;
      const save = async (payload, action) => {
        const { profile: p_profile, errors } = normalizeProfile(payload, { stateNames });
        // Show the normalised value (spaces and hyphens stripped, GSTIN upper case, ...) and every problem at once; edits are never lost.
        for (const key of Object.keys(p_profile)) {
          const control = formEl?.elements?.[key];
          if (control && !errors[key] && key !== "notes") control.value = p_profile[key] ?? "";
          showFieldError(formEl, key, errors[key]);
        }
        const bad = Object.keys(errors);
        if (bad.length) {
          formEl.elements[bad[0]]?.focus?.();
          throw { client: `Check ${bad.length === 1 ? "the highlighted field" : bad.length + " highlighted fields"} and save again. Nothing was saved.` };
        }
        const p_class = classPayload(values);
        const classPatch = classKeys.some((key) => numberOrNull(initial[key]) !== p_class[key]) ? p_class : null;
        // A user without the lifecycle right sends the unchanged verification value, which the server allows on an ordinary save.
        p_profile.verification_status = payload.verification_status ?? profile.verification_status ?? "UNVERIFIED";
        try {
          await read("ei_debtor_save", { p_id: id, p_revision: data.revision, p_class: classPatch, p_profile, p_action: action, p_reason: payload.reason.trim() });
        } catch (error) {
          // The server stays authoritative: a refusal that names a structured field is shown on that field.
          const key = ["22023", "23514"].includes(error?.code) ? fieldFromServerError(error) : "";
          if (key && formEl?.elements?.[key]) {
            showFieldError(formEl, key, normalizeField(key, "x").error || "The server rejected this value.");
            formEl.elements[key].focus();
            throw { client: "The server rejected a field value. Correct the highlighted field and save again. Nothing was saved." };
          }
          throw error;
        }
        el.close();
        changed(action === "ACTIVATE" ? "Debtor activated." : "Profile saved.");
      };
      if (kyc.edit) {
        const active = data.status === "ACTIVE";
        const actions = [["SAVE", data.status === "DRAFT" ? "Save draft" : "Save changes", active || !canLifecycle ? "primary" : ""]];
        if (!active && canLifecycle) actions.push(["ACTIVATE", data.status === "INACTIVE" ? "Reactivate" : "Activate", "primary"]);
        formEl = form(body, fields, actions, save, reload);
        formEl.addEventListener("focusout", (event) => {
          const key = event.target?.name;
          if (!event.target?.matches?.("[data-validate]")) return;
          const result = normalizeField(key, event.target.value, { stateNames });
          showFieldError(formEl, key, result.error);
          if (!result.error && key !== "business_name") event.target.value = result.value ?? "";
        });
        if (active && canLifecycle) body.nextElementSibling.querySelector(".ei-kyc-footer-aux")
          .insertAdjacentHTML("afterbegin", button("Inactivate debtor", "data-inactivate").replace('class="ei-ctl"', 'class="ei-ctl ei-danger"'));
      } else body.innerHTML = `<div class="ei-kyc-form">${fields}</div>`;
      body.insertAdjacentHTML("beforeend", `<div class="ei-kyc-form ei-kyc-after">${identity.view ? sec("Ledger aliases", `<ul class="ei-kyc-list">${aliasHtml}</ul>${identity.edit ? `<div class="ei-kyc-actions">${button("Add alias", "data-add-alias")}</div>` : ""}`) : ""}${audits ? sec("History", `<div class="ei-kyc-actions">${audits}</div>`) : ""}</div>`);
      const classHost = body.querySelector("[data-class]");
      classHost.onchange = (event) => classChanged(event, values, (next) => {
        values = next;
        swapFields(classHost, classificationFields(esc, lookups, values, { keepInactive: true, lockState: true }));
      });
      body.querySelectorAll("[data-audit]").forEach((item) => { item.onclick = () => audit(item.dataset.audit, id); });
      const alias = (existing) => {
        const modal = dialog(existing ? "Change alias status" : "Add ledger alias");
        form(modal.body, `<div class="ei-kyc-grid">${input("party", "Observed ledger name", existing?.source_name, existing ? "readonly" : "required", "ei-span-2")}${reason()}</div>`, [["save", "Confirm"]], async (payload) => {
          await read("ei_debtor_alias_set", { p_id: id, p_party: payload.party.trim(), p_active: existing ? !existing.is_active : true, p_revision: existing?.revision ?? 0, p_reason: payload.reason.trim() });
          modal.el.close();
          changed("Ledger alias updated.");
          reload();
        }, () => { modal.el.close(); reload(); });
      };
      body.querySelectorAll("[data-alias]").forEach((item) => { item.onclick = () => alias(data.aliases[Number(item.dataset.alias)]); });
      const add = body.querySelector("[data-add-alias]");
      if (add) add.onclick = () => alias();
      const inactivate = el.querySelector("[data-inactivate]");
      if (inactivate) inactivate.onclick = () => {
        const modal = dialog("Inactivate debtor");
        form(modal.body, '<p class="ei-kyc-lead">Inactivate this debtor. The reason is recorded in the audit history.</p><div class="ei-kyc-grid">' + reason() + "</div>", [["save", "Confirm inactivation"]], async (payload) => {
          await read("ei_debtor_save", { p_id: id, p_revision: data.revision, p_class: null, p_profile: null, p_action: "INACTIVATE", p_reason: payload.reason.trim() });
          modal.el.close(); el.close(); changed("Debtor inactivated.");
        }, () => { modal.el.close(); reload(); });
      };
    });
  }

  function register(row) {
    const { el, body } = dialog("Register debtor");
    form(body, `<div class="ei-kyc-grid">${input("party", "Observed ledger name", row.ledger_name, "readonly", "ei-span-2")}${reason()}</div>`, [["register", "Register"]], async (payload) => {
      const id = await read("ei_debtor_register", { p_party: row.ledger_name, p_reason: payload.reason.trim() });
      el.close(); changed("Debtor registered."); openProfile(id, row.ledger_name, row);
    });
  }

  function bulk() {
    const entries = [...selected.values()];
    const { body } = dialog("Bulk classification");
    let assignment = {};
    let action = canLifecycle ? "ACTIVATE" : "SAVE";
    const setup = form(body, `<p class="ei-kyc-lead"><strong>${entries.length}</strong> ${entries.length === 1 ? "debtor" : "debtors"} selected.</p>
      ${sec("Classification to apply", `<div class="ei-kyc-grid ei-kyc-cls" data-class>${classificationFields(esc, lookups, assignment, { lockState: true })}</div>`, { tag: "Required", note: "Activation needs Region, Godown, State, District, Area and Debtor type. IK selects Kerala automatically.", cls: "ei-kyc-required" })}
      ${sec("Lifecycle and reason", `<div class="ei-kyc-grid">${select("action", "Lifecycle action", (canLifecycle ? [["ACTIVATE", "Activate"], ["SAVE", "Save classification"]] : [["SAVE", "Save classification"]]), action, "", false, "ei-span-2")}${reason()}</div>`)}`, [["preview", "Preview"]], async (payload) => {
      action = payload.action;
      const p_class = classPayload(assignment);
      if (action === "ACTIVATE" && classKeys.some((key) => p_class[key] === null)) {
        setup.querySelector("[data-form-error]").textContent = "Select all six classification fields to activate."; return;
      }
      const profiles = await Promise.allSettled(entries.map((row) => read("ei_debtor_profile", { p_id: row.debtor_id })));
      const scope = CLASS_DIMENSIONS.map(([key, title, list, name]) => `<div><dt>${title}</dt><dd>${esc(nameFor(list, p_class[key], name))}</dd></div>`).join("");
      const targets = entries.map((row, index) => {
        const result = profiles[index];
        return `<li>${esc(row.ledger_name)} · ${result.status === "fulfilled" && result.value ? statusLabel(result.value.status) : "Unavailable"}</li>`;
      }).join("");
      form(body, `<p class="ei-kyc-lead">${action === "ACTIVATE" ? "Activate" : "Save classification for"} the selected debtors.</p>
        ${sec("Classification to apply", `<dl class="ei-kyc-facts ei-kyc-facts-cls">${scope}</dl>`, { cls: "ei-kyc-required" })}
        ${sec(`Selected debtors (${entries.length})`, `<ul class="ei-kyc-list">${targets}</ul>`)}
        ${sec("Reason", `<p class="ei-kyc-reason">${esc(payload.reason)}</p>`)}`, [["confirm", "Confirm bulk classification"]], async () => {
        const results = [];
        for (const [index, row] of entries.entries()) {
          const profile = profiles[index];
          try {
            if (profile.status !== "fulfilled" || !profile.value) throw profile.reason;
            await read("ei_debtor_save", { p_id: row.debtor_id, p_revision: profile.value.revision, p_class, p_profile: null, p_action: action === "ACTIVATE" && profile.value.status === "ACTIVE" ? "SAVE" : action, p_reason: payload.reason.trim() });
            results.push([row.ledger_name, "Saved"]);
          } catch (error) { results.push([row.ledger_name, debtorError(error)]); }
        }
        body.nextElementSibling?.remove();
        body.innerHTML = `<div class="ei-kyc-form">${sec("Result", `<ul class="ei-kyc-list">${results.map(([name, message]) => `<li class="${message === "Saved" ? "" : "is-failed"}">${esc(name)} · ${esc(message)}</li>`).join("")}</ul>`)}</div>`;
        changed("Bulk classification finished.");
      });
    });
    const classHost = setup.querySelector("[data-class]");
    classHost.onchange = (event) => classChanged(event, assignment, (next) => {
      assignment = next; swapFields(classHost, classificationFields(esc, lookups, assignment, { lockState: true }));
    });
  }

  function recordTable(container, columns) {
    if (!container.querySelector("table")) {
      container.insertAdjacentHTML("beforeend", `<table class="finance-table ei-kyc-table"><thead><tr>${columns.map((label) => `<th scope="col">${label}</th>`).join("")}</tr></thead><tbody></tbody></table>`);
    }
    return container.querySelector("tbody");
  }

  function orderNote(outstanding) {
    const key = sort || (outstanding ? "balance_desc" : "name_asc");
    if (key.startsWith("balance")) return `Ordered by outstanding balance, ${key === "balance_desc" ? "highest" : "lowest"} first.`;
    return key === "name_desc" ? "Ordered by debtor name, Z–A." : "Ordered by debtor name.";
  }

  function registerFilters() {
    return `<div class="ei-kyc-grid">
      ${kyc.view && balance ? select("registerMode", "Scope", [["history", "Current and historical"], ["outstanding", "Current outstanding"]], registerMode, "") : ""}
      ${select("sort", "Sort by", SORTS.filter(([key]) => balance || !key.startsWith("balance")), sort || (registerMode === "outstanding" ? "balance_desc" : "name_asc"), "")}
      ${select("partition", "Classification", [["all", "All"], ["classified", "Classified"], ["unclassified", "Unclassified"]], filters.partition, "")}
      ${select("lifecycle", "Status", STATUSES.map((value) => [value, registerStatus(value)]), lifecycle, "All statuses")}
      ${classificationFields(esc, lookups, filters, { disabled: filters.partition === "unclassified" })}
    </div>`;
  }

  function renderRegister() {
    const panel = section();
    const toolbar = host.querySelector("[data-register-tools]");
    toolbar.hidden = false;
    toolbar.innerHTML = `<div class="ei-filters">
      <button type="button" class="finance-filter-btn" aria-label="Filters" title="Filters" aria-expanded="false" aria-controls="debtorFilterDrawer">${glyph("filter")}</button>
      <div id="debtorFilterDrawer" class="finance-filter-drawer" role="dialog" aria-label="Debtor register filters">
        <div class="ei-drawer-head"><span class="ei-drawer-title">Filters</span>
          <button class="ei-drawer-close" type="button" aria-label="Close filters">${glyph("close")}</button></div>
        <div data-fields>${registerFilters()}</div>
      </div>
    </div>
    ${searchBox("Search debtors", search)}
    ${kyc.edit ? button("Bulk classification", "data-bulk disabled") : ""}`;
    const filterDrawer = toolbar.querySelector("#debtorFilterDrawer");
    const searchInput = toolbar.querySelector("[name=search]");
    const bulkButton = toolbar.querySelector("[data-bulk]");
    const syncSelection = () => {
      if (bulkButton) bulkButton.disabled = !selected.size;
    };
    const draw = () => {
      cleanup();
      panel.scrollTop = 0;
      const outstanding = registerMode === "outstanding";
      const load = async (offset) => {
        const order = sort ? { p_sort: sort } : {};
        if (!outstanding) return read("ei_debtor_register_page", { p_search: search, p_limit: 50, p_offset: offset, ...order, ...classificationArgs(filters) });
        const rows = await read("get_mis_finance_party_page", { p_search: search, p_group_filter: "receivables", p_limit: 50, p_offset: offset, ...order, ...classificationArgs(filters) });
        return { total_rows: rows[0]?.total_rows ?? offset, rows: rows.map((row) => ({ ...row, ledger_name: row.party_name, signed_amount: row.signed_outstanding_tally_value })) };
      };
      const hint = `<p class="ei-note ei-kyc-register-note">${orderNote(outstanding)}
        ${kyc.view ? "Select a debtor to open their KYC profile." : "KYC profile details require the Debtor KYC role."}</p>`;
      cleanup = paged(panel, load, (container, rows) => {
        if (!rows.length) return;
        if (!container.firstElementChild) container.innerHTML = '<table class="finance-table ei-kyc-table ei-kyc-register"><thead><tr><th scope="col">Debtor</th><th scope="col" class="ei-kyc-h-state">State / UT</th><th scope="col">Status</th></tr></thead><tbody></tbody></table>';
        const table = container.querySelector("tbody");
        for (const row of rows) {
          const tr = document.createElement("tr");
          // The canonical display name is shown exactly as returned (never re-cased); the ledger name stays visible when it differs.
          const shown = row.display_name || row.ledger_name;
          const name = esc(shown);
          const ledgerNote = row.display_name && row.display_name !== row.ledger_name ? `<small class="ei-cell-sub ei-kyc-ledger">Ledger: ${esc(row.ledger_name)}</small>` : "";
          const classification = classNames(row);
          const stateLabel = row.state_name || (row.state_id ? nameFor("states", row.state_id, "state_name") : "");
          const canOpen = kyc.view && row.debtor_id;
          const open = canOpen ? `<button type="button" class="ei-text-link" data-profile aria-haspopup="dialog" title="Open KYC profile"><span class="ei-kyc-name">${name}</span>${glyph("chevron-right", 14)}</button>`
            : kyc.edit ? `${name} ${button("Register", "data-register")}` : name;
          tr.innerHTML = `<td class="ei-kyc-c-party"><div class="ei-kyc-party">${kyc.edit && row.debtor_id ? `<input type="checkbox" aria-label="Select ${name}" ${selected.has(row.debtor_id) ? "checked" : ""}>` : ""}${open}</div>${ledgerNote}${classification ? `<small class="ei-cell-sub ei-kyc-meta">${esc(classification)}</small>` : ""}</td>
            <td class="ei-kyc-c-state">${esc(stateLabel || "—")}</td>
            <td class="ei-kyc-c-status">${badge(registerStatus(row.kyc_status), ["DRAFT", "INVALID", "UNMAPPED"].includes(row.kyc_status))}</td>`;
          const check = tr.querySelector("input");
          if (check) check.onchange = () => { if (check.checked) selected.set(row.debtor_id, row); else selected.delete(row.debtor_id); syncSelection(); };
          const profile = tr.querySelector("[data-profile]");
          if (profile) {
            tr.classList.add("ei-kyc-profile-row");
            tr.onclick = (event) => {
              if (event.target.closest("button, input, label, a") && !profile.contains(event.target)) return;
              profile.focus({ preventScroll: true });
              openProfile(row.debtor_id, shown, row);
            };
          }
          const add = tr.querySelector("[data-register]");
          if (add) add.onclick = () => register(row);
          table.append(tr);
        }
      }, { filter: (row) => !lifecycle || row.kyc_status === lifecycle });
      panel.insertAdjacentHTML("afterbegin", hint);
    };
    bindSearch(searchInput.parentElement, (value) => {
      search = value;
      draw();
    });
    const trigger = toolbar.querySelector(".finance-filter-btn");
    const closeDrawer = (focus = false) => {
      filterDrawer.classList.remove("open");
      toolbar.classList.remove("ei-kyc-tools-open");
      trigger.setAttribute("aria-expanded", "false");
      if (focus) trigger.focus({ preventScroll: true });
    };
    trigger.onclick = () => {
      if (filterDrawer.classList.contains("open")) return closeDrawer();
      filterDrawer.classList.add("open");
      toolbar.classList.add("ei-kyc-tools-open");
      trigger.setAttribute("aria-expanded", "true");
      const phone = matchMedia("(max-width: 640px)").matches;
      filterDrawer.setAttribute("aria-modal", String(phone));
      filterDrawer.style.setProperty("--debtor-drawer-room", `${Math.max(80, innerHeight - trigger.getBoundingClientRect().bottom - 18)}px`);
      filterDrawer.querySelector(phone ? "button" : "select:not([disabled])")?.focus({ preventScroll: true });
    };
    filterDrawer.querySelector("button").onclick = () => closeDrawer(true);
    filterDrawer.onkeydown = (event) => {
      if (event.key !== "Tab" || !matchMedia("(max-width: 640px)").matches) return;
      event.stopPropagation();
      trapTab(filterDrawer, event);
    };
    const root = host.closest("dialog");
    root.onclick = (event) => {
      if (toolbar.contains(event.target) && event.target.closest(".ei-filters")) return;
      closeDrawer();
    };
    root.onkeydown = (event) => {
      if (event.key !== "Escape" || !toolbar.classList.contains("ei-kyc-tools-open")) return;
      event.preventDefault();
      closeDrawer(true);
    };
    filterDrawer.onchange = (event) => {
      const { name, value } = event.target;
      if (name === "registerMode") registerMode = value;
      else if (name === "lifecycle") lifecycle = value;
      else if (name === "partition") filters = value === "unclassified" ? { partition: value } : { ...filters, partition: value };
      else if (name === "sort") sort = value;
      else filters = changeClassification(filters, name, value, lookups, false);
      search = searchInput.value.trim();
      swapFields(filterDrawer.querySelector("[data-fields]"), registerFilters());
      markFilters();
      draw();
    };
    const markFilters = () => filterDrawer.parentElement.firstElementChild.classList.toggle("finance-filter-btn--active",
      Boolean(lifecycle || sort || Object.keys(classificationArgs(filters)).length || (kyc.view && registerMode === "outstanding")));
    markFilters();
    if (bulkButton) bulkButton.onclick = bulk;
    syncSelection();
    draw();
  }

  function masterEditor(kind, row) {
    const { el, body } = dialog(row ? "Edit master record" : "Add master record");
    const definition = MASTER[kind];
    const active = !row || row.is_active;
    const parents = kind === "district" ? [["region_id", "Region", "regions", "name"], ["state_id", "State / UT", "states", "state_name"]] : kind === "area" ? [["district_id", "District", "districts", "district_name"]] : kind === "coverage" ? [["godown_id", "Godown", "godowns", "name"], ["district_id", "District", "districts", "district_name"]] : [];
    const stateChoices = (lookups.states || []).filter((item) => item.is_active !== false || (row && row.state_id === item.id)).map((item) => [item.id, `${item.state_name} (${nameFor("regions", item.region_id, "name")})`]);
    const kerala = kind === "state" && row?.state_name === "Kerala";
    const stateFacts = kind === "state" ? `<div class="ei-field ei-span-2">State / UT<span class="ei-kyc-static">${esc(row.state_name)} · ${row.state_kind === "UNION_TERRITORY" ? "Union Territory" : "State"} · ${esc(nameFor("regions", row.region_id, "name"))}</span></div>` : "";
    const fields = stateFacts + parents.map(([key, label, list, name]) => select(key, label, key === "state_id" ? stateChoices : choices(list, name, !!row), row?.[key], "Select…", !!row)).join("") +
      Object.entries(definition.fields).map(([key, label]) => input(key, label, row?.[key], row && key === "code" ? "readonly" : key === "code" ? 'required pattern="[A-Z][A-Z0-9_]*"' : "required")).join("");
    const edit = form(body, `${sec("Master record", `<div class="ei-kyc-grid">${fields}${select("is_active", "Status", kerala ? [["true", "Active"]] : [["true", "Active"], ["false", "Inactive"]], active, "")}</div>`, { note: kind === "state" ? "The State and Union Territory catalogue is fixed. Only availability can change; deactivating one can make existing debtor classifications invalid. Kerala cannot be deactivated." : "Inactivating a master can make existing debtor classifications invalid." })}${sec("Change reason", `<div class="ei-kyc-grid">${reason()}</div>`)}`, [["save", "Save"]], async (payload) => {
      if (parents.some(([key]) => !row && !payload[key])) { edit.querySelector("[data-form-error]").textContent = "Select the required parent values."; return; }
      const p_data = { is_active: payload.is_active === "true" };
      for (const key of Object.keys(definition.fields)) if (!row || key !== "code") p_data[key] = payload[key].trim();
      if (!row && kind === "district") {
        p_data.region_id = Number(payload.region_id);
        p_data.state_id = Number(payload.state_id);
        if (lookups.states.find((item) => item.id === p_data.state_id)?.region_id !== p_data.region_id) { edit.querySelector("[data-form-error]").textContent = "Choose a State / UT that belongs to the selected Region."; return; }
      }
      if (!row && kind === "area") p_data.district_id = Number(payload.district_id);
      await read("ei_debtor_master_set", { p_kind: kind, p_id: kind === "coverage" ? row?.district_id ?? Number(payload.district_id) : row?.id ?? null, p_godown_id: kind === "coverage" ? row?.godown_id ?? Number(payload.godown_id) : null, p_revision: row?.revision ?? 0, p_data, p_reason: payload.reason.trim() });
      el.close();
      onChange();
      refreshLookups("Master record saved.");
    }, () => { el.close(); refreshLookups("Master records reloaded. Reopen the record to reconcile your edits."); });
    if (!row && kind === "coverage") {
      const godown = edit.elements.godown_id;
      const district = edit.elements.district_id;
      const cascade = () => {
        const region = lookups.godowns.find((item) => String(item.id) === godown.value)?.region_id;
        district.replaceChildren(new Option("Select…", ""), ...(lookups.districts || [])
          .filter((item) => item.is_active && item.region_id === region)
          .map((item) => new Option(item.district_name, item.id)));
        district.disabled = !region;
      };
      godown.onchange = cascade;
      cascade();
    }
  }

  function renderMasters() {
    const panel = section();
    const definition = MASTER[masterKind];
    const rows = lookups[definition.list] || [];
    // No visible "Master" caption: the compact selector keeps its accessible name through aria-label.
    swapFields(panel, `<div class="ei-toolbar ei-kyc-toolbar ei-master-bar"><select name="master" class="ei-master-select" aria-label="Master">${Object.entries(MASTER).map(([kind, item]) => `<option value="${kind}" ${kind === masterKind ? "selected" : ""}>${esc(item.label)}</option>`).join("")}</select>
      ${master.edit && masterKind !== "state" ? iconButton("plus", "Add record", "data-add") : ""}</div><div data-masters></div>`);
    panel.querySelector("select").onchange = (event) => { masterKind = event.target.value; renderView(); };
    const add = panel.querySelector("[data-add]");
    if (add) add.onclick = () => masterEditor(masterKind);
    const list = panel.querySelector("[data-masters]");
    if (masterKind === "state") list.insertAdjacentHTML("beforeend", '<p class="ei-note">The catalogue is fixed. Authorized users can change availability only.</p>');
    if (masterKind === "district") list.insertAdjacentHTML("beforeend", `<p class="ei-note">Regions: ${esc(choices("regions", "name", true).map(([, label]) => label).join(", "))}</p>`);
    if (masterKind === "coverage") list.insertAdjacentHTML("beforeend", `<p class="ei-note">Godowns: ${esc(choices("godowns", "name", true).map(([, label]) => label).join(", "))}</p>`);
    const table = rows.length ? recordTable(list, ["Record", "Status", "Actions"]) : null;
    for (const row of rows) {
      const title = masterKind === "coverage" ? `${nameFor("godowns", row.godown_id, "name")} · ${nameFor("districts", row.district_id, "district_name")}` : row.state_name && masterKind === "state" ? row.state_name : row.district_name || row.area_name || row.name;
      const detail = masterKind === "state" ? `${row.state_kind === "UNION_TERRITORY" ? "Union Territory" : "State"} · ${nameFor("regions", row.region_id, "name")}` : masterKind === "district" ? `${row.state_name} · ${nameFor("regions", row.region_id, "name")}` : masterKind === "area" ? nameFor("districts", row.district_id, "district_name") : masterKind === "type" ? `${row.code} · ${row.definition}` : "";
      const record = table.insertRow();
      record.innerHTML = `<td><strong>${esc(title)}</strong>${detail ? `<span class="ei-note">${esc(detail)}</span>` : ""}</td>
        <td>${badge(row.is_active ? "Active" : "Inactive")}</td>
        <td class="ei-kyc-wide-cell"><div class="ei-kyc-actions">${master.edit ? button("Edit", "data-edit") : ""}${auditRight.view ? button("Audit history", "data-audit") : ""}</div></td>`;
      const edit = record.querySelector("[data-edit]");
      if (edit) edit.onclick = () => masterEditor(masterKind, row);
      const masterAudit = record.querySelector("[data-audit]");
      if (masterAudit) masterAudit.onclick = () => audit(MASTER_AUDIT[masterKind], row.id ?? row.district_id);
    }
    if (!rows.length) list.insertAdjacentHTML("beforeend", state("No master records."));
  }

  function picker(title, request, label, choose) {
    const { el, body } = dialog(title);
    body.innerHTML = `${searchBox("Search")}<div data-picker></div>`;
    const results = body.lastElementChild;
    const search = body.querySelector("input");
    let stop = () => {};
    const draw = () => {
      stop();
      stop = paged(results, (offset) => request(search.value.trim(), offset), (container, rows) => {
        for (const row of rows) {
          if (!label(row)) continue;
          const item = document.createElement("div");
          item.className = "ei-kyc-picker-item";
          item.innerHTML = `<button type="button" class="ei-text-link">${esc(label(row))}</button>`;
          item.firstElementChild.onclick = () => { el.close(); choose(row); };
          container.append(item);
        }
      });
    };
    const disposeSearch = bindSearch(search.parentElement, draw);
    el.addEventListener("close", () => { stop(); disposeSearch(); }, { once: true });
    draw();
  }

  function termsEditor(scope, revision, withdraw, reload) {
    const { el, body } = dialog(withdraw ? "Withdraw debtor override" : "Add commercial policy");
    let scheme = null;
    const fields = withdraw ? sec("Withdrawal", `<div class="ei-kyc-grid">${input("date", "Withdrawal date", today(), "type=date required", "ei-span-2")}</div>`) :
      sec("Commercial terms", `<div class="ei-kyc-grid">${input("date", "Effective from", today(), "type=date required")}${input("discount", "Discount (%)", "", 'type=number min=0 max=100 step=any placeholder="Inherit"')}
        <div class="ei-kyc-scheme ei-span-2"><span class="ei-kyc-scheme-label">Scheme</span><span data-scheme-name class="ei-kyc-scheme-name">Scheme inherits</span><span class="ei-kyc-actions">${button("Select scheme", "data-scheme")}${button("Clear scheme", "data-clear-scheme")}</span></div></div>`);
    const edit = form(body, fields + sec("Change reason", `<div class="ei-kyc-grid">${reason()}</div>`), [["save", withdraw ? "Confirm withdrawal" : "Save policy"]], async (payload) => {
      const discount = numberOrNull(payload.discount);
      if (!withdraw && discount === null && !scheme) { edit.querySelector("[data-form-error]").textContent = "Enter a discount, select a scheme, or supply both."; return; }
      if (withdraw) await read("ei_debtor_terms_withdraw", { p_debtor: scope.p_debtor, p_revision: revision, p_to: payload.date, p_reason: payload.reason.trim() });
      else await read("ei_debtor_terms_set", { ...scope, p_revision: revision, p_discount: discount, p_scheme: scheme, p_from: payload.date, p_reason: payload.reason.trim() });
      el.close();
      changed(withdraw ? "Override withdrawn." : "Policy saved.");
    }, () => { el.close(); reload(); });
    if (withdraw) return;
    const schemeName = edit.querySelector("[data-scheme-name]");
    edit.querySelector("[data-scheme]").onclick = () => picker("Choose scheme", (search, offset) => read("ei_debtor_scheme_page", { p_search: search, p_limit: 50, p_offset: offset }), (row) => row.scheme_name, (row) => { scheme = row.id; schemeName.textContent = row.scheme_name; });
    edit.querySelector("[data-clear-scheme]").onclick = () => { scheme = null; schemeName.textContent = "Scheme inherits"; };
  }

  function renderTerms() {
    const panel = section();
    swapFields(panel, `<div class="ei-toolbar ei-kyc-toolbar">${select("type", "Debtor type", choices("types", "name", true), termsScope.p_type)}
      ${select("region", "Region", choices("regions", "name", true), termsScope.p_region)}
      ${kyc.view || rights.finance ? button(debtorName || "Choose debtor", "data-debtor") : ""}
      ${!kyc.view && !debtorName ? button("Open by debtor ID", "data-debtor-id") : ""}
      ${debtorName ? button("Clear debtor", "data-clear") + input("date", "Effective on", termsDate, "type=date required") : ""}</div><div data-effective></div><div data-policy-actions class="ei-kyc-actions"></div><div data-history></div>`);
    const selectScope = () => {
      debtorName = "";
      termsScope = { p_debtor: null, p_type: numberOrNull(panel.querySelector("[name=type]").value), p_region: numberOrNull(panel.querySelector("[name=region]").value) };
      renderView();
    };
    panel.querySelectorAll("select").forEach((control) => { control.onchange = selectScope; });
    const selectDebtor = (id, label) => {
      debtorName = label;
      termsScope = { p_debtor: id, p_type: null, p_region: null };
      renderView();
    };
    const idButton = panel.querySelector("[data-debtor-id]");
    if (idButton) idButton.onclick = () => {
      const { el, body } = dialog("Open commercial history by debtor ID");
      const lookup = form(body, `<div class="ei-kyc-grid">${input("id", "Debtor ID", "", 'inputmode=numeric required pattern="[1-9][0-9]*"', "ei-span-2")}</div>`, [["open", "Open"]], async ({ id }) => {
        const data = await read("ei_debtor_terms_get", { p_id: id, p_date: termsDate });
        if (!data) { lookup.querySelector("[data-form-error]").textContent = "No debtor was found with that ID."; return; }
        el.close();
        selectDebtor(id, "Debtor #" + id);
      });
    };
    const chooseDebtor = panel.querySelector("[data-debtor]");
    if (chooseDebtor) chooseDebtor.onclick = () => picker("Choose debtor for override", async (search, offset) => {
      if (kyc.view) return read("ei_debtor_register_page", { p_search: search, p_limit: 50, p_offset: offset });
      const rows = await read("get_mis_finance_party_page", { p_group_filter: "receivables", p_search: search, p_limit: 50, p_offset: offset });
      return { rows: rows.map((row) => ({ ...row, ledger_name: row.party_name })), total_rows: rows[0]?.total_rows ?? offset };
    }, (row) => row.debtor_id && row.ledger_name, (row) => selectDebtor(row.debtor_id, row.ledger_name));
    const clear = panel.querySelector("[data-clear]");
    if (clear) clear.onclick = selectScope;
    const scope = { ...termsScope };
    if (!scope.p_debtor && (!scope.p_type || !scope.p_region)) {
      panel.querySelector("[data-history]").textContent = "Choose a debtor for overrides or a type and region for defaults.";
      return;
    }
    if (scope.p_debtor) {
      const effective = panel.querySelector("[data-effective]");
      const refreshEffective = () => {
        const child = document.createElement("div");
        effective.replaceChildren(child);
        loadInto(child, () => read("ei_debtor_terms_get", { p_id: scope.p_debtor, p_date: termsDate }), (data) => {
          if (!data) { child.textContent = "No debtor policy found."; return; }
          const source = { OVERRIDE: "Debtor override", TYPE: "Type–region default", UNCONFIGURED: "Unconfigured" };
          child.innerHTML = `<dl class="ei-dl ei-kyc-effective"><div class="ei-dl-row"><dt>Effective discount</dt><dd>${data.discount_percent == null ? "—" : esc(data.discount_percent) + "%"} · ${esc(source[data.discount_source])}</dd></div><div class="ei-dl-row"><dt>Effective scheme</dt><dd>${esc(data.scheme_name ?? "—")} · ${esc(source[data.scheme_source])}${data.scheme_active === false ? " · Inactive" : ""}</dd></div><div class="ei-dl-row"><dt>Classification</dt><dd>${esc(nameFor("types", data.type_id, "name"))} · ${esc(nameFor("regions", data.region_id, "name"))}</dd></div></dl>`;
        });
      };
      panel.querySelector("[name=date]").onchange = (event) => { if (event.target.value) { termsDate = event.target.value; refreshEffective(); } };
      refreshEffective();
    }
    const actions = panel.querySelector("[data-policy-actions]");
    const history = panel.querySelector("[data-history]");
    cleanup = paged(history, (offset) => read("ei_debtor_terms_history", { ...scope, p_limit: 50, p_offset: offset }), (results, rows) => {
      if (!rows.length) return;
      const table = recordTable(results, ["Effective dates", "Discount", "Scheme", "Actions"]);
      for (const row of rows) {
        const record = table.insertRow();
        record.innerHTML = `<td class="ei-kyc-wide-cell"><strong>${esc(row.effective_from)} → ${esc(row.effective_to ?? "Open")}</strong><span class="ei-note">${esc(row.reason)}</span></td>
          <td data-label="Discount">${row.discount_percent == null ? "Inherits" : esc(row.discount_percent) + "%"}</td>
          <td data-label="Scheme">${row.scheme_id == null ? "Inherits" : esc(row.scheme_id)}</td>
          <td class="ei-kyc-wide-cell">${auditRight.view ? button("Audit history") : ""}</td>`;
        const commercialAudit = record.querySelector("button");
        if (commercialAudit) commercialAudit.onclick = () => audit(scope.p_debtor ? "ei_debtor_terms_override" : "ei_debtor_type_terms", scope.p_debtor ?? row.id);
      }
    }, { onPage: (data) => {
      if (!commercial.edit || actions.hasChildNodes()) return;
      if (!scope.p_debtor && lookups.types.find((item) => item.id === scope.p_type)?.is_active === false) return;
      actions.innerHTML = button(scope.p_debtor ? "Add override" : "Add default", "data-new") +
        (scope.p_debtor && data.rows.some((row) => !row.effective_to) ? button("Withdraw override", "data-withdraw") : "");
      actions.querySelector("[data-new]").onclick = () => termsEditor(scope, data.revision, false, renderView);
      const withdraw = actions.querySelector("[data-withdraw]");
      if (withdraw) withdraw.onclick = () => termsEditor(scope, data.revision, true, renderView);
    } });
  }

  function renderView() {
    cleanup();
    cleanup = () => {};
    const tools = host.querySelector("[data-register-tools]");
    tools.hidden = true;
    tools.replaceChildren();
    tools.classList.remove("ei-kyc-tools-open");
    const root = host.closest("dialog");
    root.onclick = null;
    root.onkeydown = null;
    section().scrollTop = 0;
    host.querySelectorAll("[data-view]").forEach((item) => {
      const active = item.dataset.view === view;
      item.classList.toggle("active", active);
      item.setAttribute("aria-selected", String(active));
      item.tabIndex = active ? 0 : -1;
      if (active) section().setAttribute("aria-labelledby", item.id);
    });
    if (view === "masters") renderMasters();
    else if (view === "commercial") renderTerms();
    else renderRegister();
  }

  function refreshLookups(message = "") {
    cleanup();
    loadInto(section(), () => read("ei_debtor_lookups"), (data) => {
      lookups = data;
      renderView();
      setStatus(message);
    });
  }

  const tab = (key, label) => `<button type="button" class="ei-subtab" id="debtor-tab-${key}" data-view="${key}" role="tab" aria-selected="${key === view}" aria-controls="debtorPanel" tabindex="${key === view ? 0 : -1}">${label}</button>`;
  host.innerHTML = `<div class="ei-subnav" role="tablist" aria-label="Debtor KYC sections">
    ${kyc.view ? tab("register", "Debtor Register") : ""}
    ${master.view ? tab("masters", "Classification Masters") : ""}
    ${commercial.view ? tab("commercial", "Commercial Policies") : ""}
    </div>
    <div class="finance-toolbar ei-toolbar" data-register-tools hidden></div>
    <div class="ei-state ei-kyc-notice" role="status"></div>
    <div id="debtorPanel" role="tabpanel" class="ei-kyc-content"></div>`;
  const tabs = [...host.querySelectorAll("[data-view]")];
  for (const item of tabs) item.onclick = () => {
    view = item.dataset.view;
    setStatus("");
    if (lookups) renderView();
  };
  host.querySelector("[role=tablist]").onkeydown = (event) => {
    const index = tabs.indexOf(event.target);
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    const next = step ? tabs[(index + step + tabs.length) % tabs.length] : event.key === "Home" ? tabs[0] : event.key === "End" ? tabs.at(-1) : null;
    if (index < 0 || !next) return;
    event.preventDefault();
    next.click();
    next.focus();
  };
  refreshLookups();
  return () => {
    cleanup();
    for (const child of childDialogs) {
      child.close();
      child.remove();
    }
  };
}
