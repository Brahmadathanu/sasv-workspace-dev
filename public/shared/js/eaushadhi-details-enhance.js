/**
 * Product Details presentation layer: quick buttons, type-to-search lists, multi-select pills, button icons and reasons,
 * portal text counter, optional notes and narrow-screen folding. It only decorates what the page has rendered: every
 * value is still read from, and every change still raised on, the original controls.
 */

export const PORTAL_DISEASES_MAX = 100;

export const STANDARD_WORDING = Object.freeze({
  fldClassNotes: "Classification checked against the licensed product record and the portal's lists.",
  fldReviewNotes: "Internal check: title, diseases and declarations verified before approval.",
  fldPortalRemarks: "Product details submitted as per the approved product copy.",
});

/** Composition titles already in use on licensed products, offered so the same basis is always worded the same way. */
export const COMPOSITION_TITLES = Object.freeze([
  "For 10 mL", "For 10 g", "For 2 g", "For 7 g", "For 1 Pill", "For a Tablet", "Each 10 mL is processed out of:",
  ...[250, 275, 290, 301, 320, 335, 400, 401, 420, 450].map((mg) => `For a Capsule of ${mg} mg`),
]);

const NARROW = "(max-width: 760px)";
const opened = new Set(); // cards the user unfolded, and notes the user opened, for the current product
let activeProduct = null;
let actionQuery = "";
let outsideWired = false;

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
};

function forgetIfOtherProduct(productId) {
  if (productId === activeProduct) return;
  activeProduct = productId;
  opened.clear();
  actionQuery = "";
}

const fire = (node) => {
  node.dispatchEvent(new Event("input", { bubbles: true }));
  node.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
};

// ---- drop-down list shared by every type-to-search box ---------------------------------------------------------
let listSeq = 0;
function dropdown(input, { items, onPick, emptyText = "No match" }) {
  const list = el("ul", "ea-combo-list");
  list.id = `eaList${(listSeq += 1)}`;
  list.setAttribute("role", "listbox");
  list.hidden = true;
  for (const [name, value] of [["role", "combobox"], ["aria-autocomplete", "list"], ["aria-expanded", "false"], ["aria-controls", list.id]]) {
    input.setAttribute(name, value);
  }
  input.autocomplete = "off";
  input.spellcheck = false;
  let active = -1;
  // The list floats above the page (top layer), so it never adds a second scroll bar to a dialog or card.
  list.setAttribute("popover", "manual");
  list.tabIndex = -1;
  const place = () => {
    const box = input.getBoundingClientRect();
    const below = window.innerHeight - box.bottom - 12;
    const above = box.top - 12;
    const up = below < 200 && above > below;
    Object.assign(list.style, {
      position: "fixed", inset: "auto", margin: "0",
      left: `${box.left}px`, width: `${box.width}px`,
      top: up ? "auto" : `${box.bottom + 4}px`,
      bottom: up ? `${window.innerHeight - box.top + 4}px` : "auto",
      maxHeight: `${Math.max(120, Math.min(280, up ? above : below))}px`,
    });
  };
  const follow = () => { if (!input.isConnected) return close(); place(); return undefined; };
  const close = () => {
    window.removeEventListener("scroll", follow, true);
    window.removeEventListener("resize", follow);
    if (list.isConnected && list.matches?.("[popover]") && list.hidePopover) {
      try { list.hidePopover(); } catch { /* already closed */ }
    }
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  };
  const highlight = (index) => {
    const rows = [...list.querySelectorAll("[role='option']")];
    if (!rows.length) return;
    active = (index + rows.length) % rows.length;
    rows.forEach((row, i) => row.classList.toggle("is-active", i === active));
    input.setAttribute("aria-activedescendant", rows[active].id);
    rows[active].scrollIntoView({ block: "nearest" });
  };
  const open = (query) => {
    if (input.disabled || input.readOnly) return;
    const needle = query.trim().toLowerCase();
    const matches = items(needle).slice(0, 80);
    list.replaceChildren(...matches.map((item, i) => {
      const row = el("li", "ea-combo-option", item.label);
      row.id = `${list.id}-${i}`;
      row.dataset.value = item.value;
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", String(Boolean(item.selected)));
      if (item.hint) row.append(el("span", "ea-combo-hint", item.hint));
      return row;
    }));
    if (!matches.length) list.append(el("li", "ea-combo-empty", emptyText));
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
    if (list.isConnected && list.showPopover) {
      try { list.showPopover(); } catch { /* already open */ }
      place();
      window.addEventListener("scroll", follow, true);
      window.addEventListener("resize", follow);
    }
    active = -1;
    if (needle) highlight(0);
  };
  const pick = (value) => { close(); onPick(value); };
  input.addEventListener("focus", () => open(""));
  input.addEventListener("click", () => { if (list.hidden) open(""); });
  input.addEventListener("blur", close);
  input.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (list.hidden) open("");
      highlight(active + (event.key === "ArrowDown" ? 1 : -1));
    } else if (event.key === "Enter" && !list.hidden) {
      event.preventDefault();
      const row = list.querySelectorAll("[role='option']")[active];
      if (row) pick(row.dataset.value);
    } else if (event.key === "Escape" && !list.hidden) {
      event.preventDefault();
      event.stopPropagation(); // closes the list only, not the product window
      close();
    }
  });
  list.addEventListener("mousedown", (event) => event.preventDefault()); // keep focus in the box
  list.addEventListener("click", (event) => {
    const row = event.target.closest("[data-value]");
    if (row) pick(row.dataset.value);
  });
  return { list, open, close };
}

// typing without diacritics finds names that carry them (abhayaristam finds Abhayāriṣṭam)
// only the Latin dots and length marks are dropped: Indian-script vowel signs change the word and are kept
const plain = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const matching = (options, needle) => options.filter((o) => plain(o.label).includes(plain(needle)) || plain(o.hint).includes(plain(needle)) || plain(o.search).includes(plain(needle)));

function comboInput(id) {
  const input = el("input", "sasv-control ea-combo-input");
  input.type = "text";
  input.id = id;
  return input;
}

/** The original control stays in the page as the source of truth; only the search box in front of it is seen. */
function standIn(source, input) {
  source.classList.add("ea-combo-source");
  source.tabIndex = -1;
  source.setAttribute("aria-hidden", "true");
  const label = source.closest(".form-field")?.querySelector(`label[for="${source.id}"]`);
  if (label) label.htmlFor = input.id;
}

// ---- type-to-search over a native <select> ---------------------------------------------------------------------
export function searchableSelect(select) {
  if (select.dataset.enhanced === "true" || !select.id) return;
  select.dataset.enhanced = "true";
  const wrap = el("div", "ea-combo");
  const input = comboInput(`${select.id}Search`);
  const sync = () => {
    input.value = select.value ? select.options[select.selectedIndex]?.textContent.trim() || "" : "";
    input.disabled = select.disabled;
    input.placeholder = select.disabled ? "Not available yet" : "Type to search";
  };
  const { list, open } = dropdown(input, {
    items: (needle) => matching(
      [...select.options].filter((o) => o.value !== "" && !o.disabled)
        .map((o) => ({ value: o.value, label: o.textContent.trim(), selected: o.value === select.value })),
      needle,
    ),
    onPick: (value) => {
      if (select.value === value) return sync();
      select.value = value;
      sync();
      select.dispatchEvent(new Event("change", { bubbles: true }));
      return undefined;
    },
  });
  select.after(wrap);
  wrap.append(input, list);
  standIn(select, input);
  // typing in the search box must not reach the form's own save handlers
  input.addEventListener("input", (event) => { event.stopPropagation(); open(input.value); });
  input.addEventListener("change", (event) => event.stopPropagation());
  input.addEventListener("focus", () => input.select());
  input.addEventListener("blur", sync);
  new MutationObserver(sync).observe(select, { attributes: true, attributeFilter: ["disabled"] });
  sync();
}

// ---- free text with suggested wording (composition title) ------------------------------------------------------
export function suggestInput(input, values, onChoose) {
  if (!input || input.dataset.enhanced === "true") return;
  input.dataset.enhanced = "true";
  let picking = false;
  const wrap = el("div", "ea-combo");
  // a value is a plain string, or { label, hint, search } where search holds other names that should find it
  const entry = (v, i) => (typeof v === "string"
    ? { value: String(i), label: v, selected: v === input.value }
    : { value: String(i), label: v.label, hint: v.hint, search: v.search });
  const { list, open, close } = dropdown(input, {
    items: (needle) => {
      const found = matching(values.map(entry), needle);
      const starts = (o) => plain(o.label).startsWith(plain(needle));
      return needle ? [...found.filter(starts), ...found.filter((o) => !starts(o))] : found;
    },
    emptyText: "Not in the list: your own wording is kept",
    onPick: (index) => {
      const picked = values[Number(index)];
      input.value = typeof picked === "string" ? picked : picked.label;
      onChoose?.(picked);
      picking = true; fire(input); picking = false;
    },
  });
  input.after(wrap);
  wrap.append(input, list);
  input.classList.add("ea-combo-input");
  input.placeholder = input.disabled ? "" : "Type or pick a title";
  input.addEventListener("input", () => { if (!picking && document.activeElement === input) open(input.value); });
  return { close };
}

// ---- removable pill ---------------------------------------------------------------------------------------------
function pill(name, disabled, remove) {
  const tag = el("button", "ea-tag", name);
  tag.type = "button";
  tag.disabled = disabled;
  tag.setAttribute("aria-label", `Remove ${name}`);
  if (!disabled) tag.append(el("span", "ea-tag-x", "\u00d7"));
  tag.addEventListener("click", (event) => { event.stopPropagation(); remove(); });
  return tag;
}

// ---- pills over a comma-separated text box (diseases and conditions) -------------------------------------------
const splitTerms = (text) => String(text || "").split(/[,;\n]+/).map((t) => t.trim()).filter(Boolean);

function termPills(box, terms) {
  if (!box || box.dataset.enhanced === "true") return;
  box.dataset.enhanced = "true";
  const tags = el("div", "ea-tags");
  const wrap = el("div", "ea-combo");
  const input = comboInput(`${box.id}Search`);
  const frozen = () => box.disabled || box.readOnly;
  let render = () => {};
  const write = (next) => {
    box.value = next.join(", ");
    fire(box);
    render();
  };
  const { list, open } = dropdown(input, {
    items: (needle) => {
      const chosen = new Set(splitTerms(box.value).map((t) => t.toLowerCase()));
      const found = matching(terms.filter((t) => !chosen.has(t.label.toLowerCase())), needle);
      const typed = input.value.trim();
      if (typed && !chosen.has(typed.toLowerCase()) && !terms.some((t) => t.label.toLowerCase() === needle)) {
        found.push({ value: typed, label: `Add \u201c${typed}\u201d` });
      }
      return found;
    },
    onPick: (value) => { input.value = ""; write([...splitTerms(box.value), value]); },
    emptyText: terms.length ? "No match" : "Type the condition, then choose Add",
  });
  render = () => {
    const current = splitTerms(box.value);
    tags.replaceChildren(...current.map((term, i) => pill(term, frozen(), () => write(current.filter((_, j) => j !== i)))));
    input.disabled = frozen();
    input.placeholder = frozen() ? "Locked" : "Type to find a disease or condition";
  };
  input.addEventListener("input", (event) => { event.stopPropagation(); open(input.value); });
  input.addEventListener("change", (event) => event.stopPropagation());
  box.after(tags, wrap);
  wrap.append(input, list);
  standIn(box, input);
  new MutationObserver(render).observe(box, { attributes: true, attributeFilter: ["disabled", "readonly"] });
  render();
}

function portalCounter(host) {
  const box = host.querySelector("#fldPortalDiseases");
  if (!box || box.dataset.counter === "true") return;
  box.dataset.counter = "true";
  const counter = el("span", "ea-counter");
  const sync = () => {
    const length = box.value.trim().length;
    counter.textContent = `${length} / ${PORTAL_DISEASES_MAX} characters`;
    counter.classList.toggle("is-over", length > PORTAL_DISEASES_MAX);
  };
  box.after(counter);
  box.addEventListener("input", sync);
  sync();
}

// ---- portal text: built from the Diseases text, saved only by its own buttons -------------------------------
/** The portal takes plain letters and at most 100 characters: accents are dropped and only whole entries are kept. */
export function toPortalText(text) {
  const entries = String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .split(/[,;\n]+/).map((t) => t.replace(/[^A-Za-z0-9 :/@.'-]/g, "").trim()).filter(Boolean);
  let out = "";
  let omitted = 0;
  for (const entry of entries) {
    const next = out ? `${out}, ${entry}` : entry;
    if (next.length <= PORTAL_DISEASES_MAX && !omitted) out = next;
    else omitted += 1;
  }
  return { text: out, omitted };
}

function portalText(details) {
  const source = details.querySelector("#fldDiseases");
  const box = details.querySelector("#fldPortalDiseases");
  if (!box || box.dataset.linked === "true") return;
  box.dataset.linked = "true";
  const note = el("span", "ea-fact ea-fact--warn");
  box.after(note);
  const sync = () => {
    const { omitted } = toPortalText(source?.value);
    note.textContent = omitted ? `${omitted} left out to fit ${PORTAL_DISEASES_MAX} characters` : "";
    note.hidden = !omitted;
  };
  let auto = toPortalText(source?.value).text;
  const fill = () => {
    const next = toPortalText(source.value).text;
    if (!box.readOnly && !box.disabled && (!box.value.trim() || box.value === auto) && box.value !== next) {
      box.value = next;
      box.dispatchEvent(new Event("input", { bubbles: true }));
    }
    auto = next;
    sync();
  };
  if (source) {
    source.addEventListener("input", fill);
    if (!box.value.trim() && source.value.trim()) fill();
  }
  sync();
}

export function portalChip(chip, label) {
  if (!chip.querySelector(".ea-chip-prefix")) chip.replaceChildren(el("span", "ea-chip-prefix", "Portal text: "), label);
}

// ---- action buttons: an icon, and the reason on hover or tap instead of a line of text -------------------------
const ICONS = {
  approve: '<path d="M3 8.4l3.2 3.2L13 4.8"/>',
  reopen: '<path d="M3.2 7.2A5 5 0 1 1 4 11"/><path d="M3 3.6v3.8h3.8"/>',
  accept: '<path d="M1.8 8.6l2.8 2.8 5.2-5.6"/><path d="M8.2 11.2l.3.2 5.6-6"/>',
  save: '<path d="M3 2.5h8l2.5 2.5v8.5H3z"/><path d="M5.5 2.8v3.4h4.6V2.8M5.3 13.2V9.4h5.4v3.8"/>',
};
const iconFor = (id) => (id === "btnVerifyPortalDiseases" ? "accept" : /^btnSave/.test(id) ? "save" : /^btnReopen/.test(id) ? "reopen" : "approve");

function actionButtons(host, notify) {
  for (const button of host.querySelectorAll(".ux6-section-actions .action-row button")) {
    if (button.dataset.enhanced === "true") continue;
    button.dataset.enhanced = "true";
    const name = { btnVerifyPortalDiseases: "Approve" }[button.id] || button.textContent.trim();
    // the reason is on the button itself; no second line is added under it
    button.dataset.reasonElsewhere = "true";
    for (const line of button.parentElement.querySelectorAll(".why-disabled")) line.remove();
    button.textContent = "";
    button.insertAdjacentHTML("afterbegin", `<svg class="ea-btn-icon" viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICONS[iconFor(button.id)]}</svg>`);
    button.append(el("span", "ea-btn-text", name));
    button.setAttribute("aria-label", name);
    const holder = el("span", "ea-btn-wrap");
    button.before(holder);
    holder.append(button);
    const saver = button.closest(".section-card")?.querySelector("[id^='stageSaver-']");
    const sync = () => {
      const saved = saver && !saver.hidden ? saver.textContent.trim() : "";
      const reason = button.title || "";
      holder.title = [button.disabled ? reason : name, saved].filter(Boolean).join("\n");
      holder.dataset.reason = button.disabled ? [reason, saved].filter(Boolean).join(" ") : "";
    };
    const watch = new MutationObserver(sync);
    watch.observe(button, { attributes: true, attributeFilter: ["disabled", "title"] });
    if (saver) watch.observe(saver, { attributes: true, childList: true });
    holder.addEventListener("click", () => {
      if (button.disabled && holder.dataset.reason) notify(holder.dataset.reason);
    });
    sync();
  }
}

// ---- quick buttons and narrow-screen folding -------------------------------------------------------------------
function cardElements(details, actions) {
  const cards = [...details.querySelectorAll(".section-card")].filter((card) => !actions?.contains(card));
  const action = actions?.querySelector(".section-card");
  // page order: the pharmacological action card sits after the product description
  if (action) cards.splice(3, 0, action);
  return cards;
}

export function refreshQuickButtons({ details, actions, states = [] }) {
  if (!details?.classList?.contains("ea-enhanced")) return;
  details.querySelector(":scope > .ea-steps-bar")?.remove();
  const cards = cardElements(details, actions);
  if (!cards.length) return;
  const bar = el("nav", "ea-steps-bar");
  bar.setAttribute("aria-label", "Product Details cards");
  const narrow = window.matchMedia(NARROW).matches;
  const next = states.findIndex((s) => s.state !== "done");
  cards.forEach((card, index) => {
    const title = card.querySelector(".section-title")?.textContent.trim() || `Card ${index + 1}`;
    const state = states[index]?.state || "todo";
    const done = state === "done";
    const jump = el("button", `ea-step-pill is-${state}${index === next ? " is-next" : ""}`);
    jump.type = "button";
    jump.append(el("span", "ea-step-mark", done ? "\u2713" : String(index + 1)), el("span", "ea-step-label", title));
    jump.title = `${title}: ${states[index]?.label || "To do"}`;
    jump.setAttribute("aria-label", jump.title);
    jump.addEventListener("click", (event) => {
      event.stopPropagation();
      card.scrollIntoView({ block: "start", behavior: "smooth" });
    });
    bar.append(jump);
    const fold = () => card.classList.toggle("is-folded", narrow && done && !opened.has(title));
    card.querySelector(".ea-fold-btn")?.remove();
    fold();
    if (!narrow || !done) return;
    const toggle = el("button", "ea-fold-btn", opened.has(title) ? "Hide" : "Show");
    toggle.type = "button";
    toggle.addEventListener("click", (event) => {
      event.stopPropagation();
      if (opened.has(title)) opened.delete(title);
      else opened.add(title);
      toggle.textContent = opened.has(title) ? "Hide" : "Show";
      fold();
    });
    card.querySelector(".section-title")?.after(toggle);
  });
  details.prepend(bar);
}

export function enhanceProductDetails({ details, actions, productId, states = [], terms = [], notify = () => {} }) {
  if (!details?.querySelector || typeof document === "undefined") return;
  forgetIfOtherProduct(productId);
  details.classList.add("ea-enhanced");
  details.querySelectorAll("select").forEach(searchableSelect);
  suggestInput(details.querySelector("#fldTitle"), COMPOSITION_TITLES);
  termPills(details.querySelector("#fldDiseases"), terms);
  portalCounter(details);
  actionButtons(details, notify);
  portalText(details);
  // the chip in Product description speaks for the portal text only; say so where there is room
  const chip = details.querySelector("#portalDiseasesCard")?.closest(".section-card")?.querySelector(".section-title-row .status-chip");
  if (chip) portalChip(chip, chip.textContent.trim());
  refreshQuickButtons({ details, actions, states });
}

// ---- pharmacological action: a multi-select list with removable pills ------------------------------------------
export function enhancePharmActions({ actions, productId, notify = () => {} }) {
  if (!actions?.querySelector || typeof document === "undefined") return;
  forgetIfOtherProduct(productId);
  actions.classList.add("ea-enhanced");
  actionButtons(actions, notify);
  const listHost = actions.querySelector(".action-vocab-list");
  if (!listHost) return;
  const items = [...listHost.querySelectorAll(".action-vocab-item")];
  const chosen = items.map((item) => item.querySelector("input")).filter((box) => box.checked);
  const tags = el("div", "ea-tags");
  if (!chosen.length) tags.append(el("span", "ea-fact ea-fact--warn", "None selected"));
  for (const box of chosen) tags.append(pill(box.dataset.actionVocabToggle, box.disabled, () => box.click()));
  actions.querySelector(".ea-tags")?.remove();

  let picker = actions.querySelector(".ea-picker");
  if (!picker) {
    picker = el("div", "ea-picker");
    const search = comboInput("fldActionSearch");
    search.classList.add("ea-action-search");
    search.autocomplete = "off";
    search.setAttribute("role", "combobox");
    search.setAttribute("aria-label", "Search pharmacological actions");
    search.setAttribute("aria-expanded", "false");
    search.value = actionQuery;
    listHost.before(picker);
    picker.append(search, listHost);
    listHost.hidden = true;
    const show = (on) => {
      listHost.hidden = !on;
      search.setAttribute("aria-expanded", String(on));
      picker.classList.toggle("is-open", on);
    };
    search.addEventListener("focus", () => show(true));
    search.addEventListener("click", () => show(true));
    search.addEventListener("input", (event) => {
      event.stopPropagation();
      actionQuery = search.value;
      show(true);
      filterActions(listHost, actionQuery);
    });
    search.addEventListener("change", (event) => event.stopPropagation());
    picker.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || listHost.hidden) return;
      event.preventDefault();
      event.stopPropagation();
      search.focus();
      show(false);
    });
    if (!outsideWired) {
      outsideWired = true;
      document.addEventListener("pointerdown", (event) => closePickers(event.target), true);
      document.addEventListener("focusin", (event) => closePickers(event.target), true);
    }
  }
  picker.before(tags);
  const search = picker.querySelector("input");
  search.disabled = items.length > 0 && items.every((item) => item.querySelector("input").disabled);
  search.placeholder = search.disabled ? "Locked" : `Select from ${items.length} actions, or type to search`;
  filterActions(listHost, actionQuery);
}

function filterActions(listHost, query) {
  const needle = query.trim().toLowerCase();
  for (const item of listHost.querySelectorAll(".action-vocab-item")) item.hidden = !item.textContent.toLowerCase().includes(needle);
}

function closePickers(target) {
  for (const picker of document.querySelectorAll(".ea-picker.is-open")) {
    if (picker.contains(target)) continue;
    picker.classList.remove("is-open");
    picker.querySelector(".action-vocab-list").hidden = true;
    picker.querySelector("input").setAttribute("aria-expanded", "false");
  }
}

// ---- hover messages: the browser's own tooltip can run past the window edge, so the page draws them itself ----
export function installHoverHints(doc = document) {
  const view = doc.defaultView;
  let anchor = null;
  let bubble = null;
  const hide = () => {
    bubble?.remove();
    bubble = null;
    // put the text back unless the page has since written a newer one
    if (anchor && !anchor.getAttribute("title")) anchor.setAttribute("title", anchor.dataset.hint || "");
    if (anchor) delete anchor.dataset.hint;
    anchor = null;
  };
  const show = (target) => {
    const next = target?.closest?.("[title]") || (anchor?.contains(target) ? anchor : null);
    if (next === anchor) return;
    hide();
    const text = next?.getAttribute("title")?.trim();
    if (!text || next.tagName === "IFRAME") return;
    anchor = next;
    anchor.dataset.hint = text;
    anchor.removeAttribute("title");
    bubble = doc.createElement("div");
    bubble.className = "ea-hover-hint";
    bubble.setAttribute("role", "tooltip");
    bubble.textContent = text;
    doc.body.append(bubble);
    const r = anchor.getBoundingClientRect();
    const { width, height } = bubble.getBoundingClientRect();
    const edge = 8;
    const room = doc.documentElement.clientWidth;
    bubble.style.left = `${Math.max(edge, Math.min(r.left + r.width / 2 - width / 2, room - width - edge))}px`;
    const below = r.bottom + 6;
    bubble.style.top = `${below + height > view.innerHeight - edge ? Math.max(edge, r.top - height - 6) : below}px`;
  };
  doc.addEventListener("pointerover", (e) => { if (e.pointerType !== "touch") show(e.target); });
  doc.addEventListener("pointerout", (e) => { if (anchor && !anchor.contains(e.relatedTarget)) hide(); });
  doc.addEventListener("focusin", (e) => { if (e.target.matches?.(":focus-visible")) show(e.target); });
  doc.addEventListener("focusout", hide);
  doc.addEventListener("pointerdown", hide, true);
  doc.addEventListener("keydown", (e) => { if (e.key === "Escape") hide(); }, true);
  doc.addEventListener("scroll", hide, true);
}
