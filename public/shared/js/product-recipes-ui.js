// Product Recipes: small pieces shared by the recipe and ingredient pages.
import { supabase } from "./supabaseClient.js";
import { showToast } from "./toast.js";
import { iconHtml } from "./ui-icons.js";
import { STATUS, fold, regulationText, regulationTone } from "./product-recipes-core.js";

export const $ = (id) => document.getElementById(id);
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export async function rpc(fn, args) {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data;
}
export const problemText = (error) => (/fetch|network/i.test(error?.message || "") ? "No connection. Check the internet and try again." : error?.message || "Something went wrong. Try again.");
export const fail = (error) => { console.error("[product-recipes]", error); showToast(problemText(error), { type: "error", duration: 6000, multiline: true }); };

// ---- small pieces -------------------------------------------------------------------------------------------------
export const pill = (status) => `<span class="pr-pill pr-pill--${STATUS[status].tone}"><i aria-hidden="true"></i>${STATUS[status].label}</span>`;
export const regulationPills = (regulations) => regulations.filter((r) => r.in_force).map((r) => `<span class="pr-pill pr-pill--${regulationTone(r)}" title="${esc([r.regulation, r.category].filter(Boolean).join(": "))}"><i aria-hidden="true"></i>${esc(regulationText(r))}</span>`).join(" ");
/** What a page shows when it holds nothing yet, with the button that starts it. */
export const emptyState = (icon, title, text, action = "") => `<div class="pr-nothing">${iconHtml(icon, 28)}<b>${esc(title)}</b>${text ? `<span>${esc(text)}</span>` : ""}${action}</div>`;
export const button = (action, icon, label, { primary = false, iconOnly = false, disabled = false, title = label, danger = false, data = {} } = {}) =>
  `<button type="button" class="pr-btn${primary ? " pr-btn--primary" : ""}${iconOnly ? " pr-btn--icon" : ""}${danger ? " pr-btn--danger" : ""}" data-act="${action}"${Object.entries(data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join("")} title="${esc(title)}" aria-label="${esc(label)}"${disabled ? " disabled" : ""}>${iconHtml(icon, 16)}${iconOnly ? "" : `<span>${esc(label)}</span>`}</button>`;
export const info = (text) => `<details class="pr-tip"><summary aria-label="Explain" title="Explain">${iconHtml("info", 16)}</summary><p popover="manual">${esc(text)}</p></details>`;
export const options = (values, current) => values.map((v) => {
  const [value, label] = Array.isArray(v) ? v : [v, v];
  return `<option value="${esc(value)}"${String(value) === String(current ?? "") ? " selected" : ""}>${esc(label)}</option>`;
}).join("");
/** A label ending in "*" is a field that must be filled: the star is shown in red. */
export const labelHtml = (label) => (label.endsWith("*") ? `${esc(label.slice(0, -1).trim())}<b class="pr-must" title="Must be filled">*</b>` : esc(label));
export const field = (label, control, className = "") => `<label class="pr-field ${className}"><span>${labelHtml(label)}</span>${control}</label>`;
export const dateText = (iso) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

/** A modal window. body is HTML; ready(dialog) wires it. Resolves with dialog.returnValue. */
export function openDialog({ title, body, foot, wide = false, ready }) {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = `pr-dialog${wide ? " pr-dialog--wide" : ""}`;
    dialog.setAttribute("aria-labelledby", "prDialogTitle");
    dialog.innerHTML = `<form method="dialog"><header><h2 id="prDialogTitle">${esc(title)}</h2><button type="submit" value="" class="pr-btn pr-btn--icon" formnovalidate aria-label="Close" title="Close">${iconHtml("close", 16)}</button></header>
      <div class="pr-dialog-body">${body}</div>${foot ? `<footer><span class="pr-note" role="status"></span>${foot}</footer>` : ""}</form>`;
    dialog.addEventListener("close", () => { dialog.remove(); resolve(dialog.returnValue); }, { once: true });
    // Enter in a text box must not press the Close button, which is the form's first one.
    dialog.addEventListener("keydown", (event) => { if (event.key === "Enter" && event.target.matches("input")) event.preventDefault(); });
    // Escape closes, unless something was typed here: then only Cancel or Close does.
    const typed = () => [...dialog.querySelectorAll("input, textarea")].map((el) => el.value).join("\n");
    let before = "";
    dialog.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || event.defaultPrevented || typed() === before) return;
      event.preventDefault();
      dialog.querySelector("footer .pr-note").textContent = "You have typed something here. Press Cancel to leave it.";
    });
    document.body.append(dialog);
    ready?.(dialog);
    dialog.showModal();
    before = typed();
  });
}
/** The drop-down of a narrow screen, as in the other modules: a bar with the current place, opening the list from the bottom. */
export const placeButton = (kind, [, icon, label], tone = "") => `<button type="button" class="sasv-rail-select-btn ${tone}" data-places="${kind}" aria-haspopup="dialog" aria-label="${esc(label)}. Change section">${icon ? iconHtml(icon, 18) : ""}<span class="sasv-rail-select-name">${esc(label)}</span>${iconHtml("chevron-down", 16)}</button>`;
export function choosePlace(places, current, onPick) {
  const sheet = document.createElement("dialog");
  sheet.className = "sasv-rail-sheet pr-sheet-nav";
  sheet.setAttribute("aria-label", "Go to");
  sheet.innerHTML = `<div class="sasv-rail-sheet-head"><strong>Go to</strong><button type="button" class="pr-btn pr-btn--icon" aria-label="Close" title="Close">${iconHtml("close", 16)}</button></div>
    <div class="sasv-rail-sheet-list">${places.map(([id, icon, label]) => `<button type="button" data-place="${esc(id)}"${id === current ? ' aria-current="page" autofocus' : ""}>${icon ? iconHtml(icon, 18) : ""}<span>${esc(label)}</span></button>`).join("")}</div>`;
  sheet.addEventListener("close", () => sheet.remove(), { once: true });
  sheet.addEventListener("click", (event) => {
    const place = event.target.closest("[data-place]");
    if (place || event.target === sheet || event.target.closest(".pr-btn")) { event.stopPropagation(); sheet.close(); }
    if (place) onPick(place.dataset.place);
  });
  document.body.append(sheet);
  sheet.showModal();
}
/** Tabs on a wide screen, the same places as a drop-down on a narrow one. tabs: [[id, label]]; base: the address before the tab. */
export const tabsHtml = (name, tabs, current, base) => `<nav class="pr-tabs" aria-label="${name}">${tabs.map(([id, label]) => `<a href="${base}/${id}"${id === current ? ' aria-current="page"' : ""}>${label}</a>`).join("")}</nav>
  <div class="sasv-rail-select pr-tab-select" data-base="${base}">${placeButton("tabs", ["", "", tabs.find(([id]) => id === current)[1]], "pr-tab-btn")}</div>`;
/** A button that closes its window and gives value back. */
export const submitButton = (value, icon, label, className = "", disabled = false) => `<button type="submit" value="${value}" class="pr-btn ${className}" title="${esc(label)}" aria-label="${esc(label)}"${disabled ? " disabled" : ""}>${iconHtml(icon, 16)}<span>${esc(label)}</span></button>`;
export const dialogFoot = (label, { icon = "check", disabled = false, danger = false } = {}) =>
  submitButton("", "close", "Cancel") + submitButton("yes", icon, label, `${danger ? "pr-btn--danger" : "pr-btn--primary"}`, disabled);

/** Call before painting box anew; the result puts the keyboard back on the button it was on, or the nearest one left. */
export function heldButton(box) {
  const el = document.activeElement;
  if (!box.contains(el) || !el.dataset.act) return () => {};
  const { act, ...rest } = el.dataset;
  return () => {
    if (box.contains(document.activeElement) && document.activeElement !== box) return;
    const alike = [...box.querySelectorAll(`[data-act="${act}"]:enabled`)];
    (alike.find((b) => Object.entries(rest).every(([k, v]) => b.dataset[k] === v)) || alike.at(-1) || box.querySelector(".pr-btn:enabled, .pr-input:enabled"))?.focus({ preventScroll: true });
  };
}

/** An explanation opens above everything, under its icon (or over it near the bottom), and never leaves the screen. */
export function watchTips() {
  const place = () => {
    const note = document.querySelector(".pr-tip p:popover-open");
    if (!note) return;
    const icon = note.parentElement.getBoundingClientRect();
    const { width, height } = note.getBoundingClientRect();
    const below = icon.bottom + 4 + height <= window.innerHeight - 8;
    note.style.left = `${Math.max(8, Math.min(icon.left, window.innerWidth - width - 8))}px`;
    note.style.top = `${Math.max(8, below ? icon.bottom + 4 : icon.top - height - 4)}px`;
  };
  document.addEventListener("toggle", ({ target: tip }) => {
    if (!tip.matches?.(".pr-tip")) return;
    tip.querySelector("p").togglePopover(tip.open);
    place();
  }, true);
  window.addEventListener("scroll", place, true);
  window.addEventListener("resize", place);
}

/** Arrow keys inside a row or column of places: [the box, its items, which arrows, whether moving also opens]. */
const ARROWS = [
  [".pr-tabs", "a", ["ArrowLeft", "ArrowRight"], true],
  [".sasv-rail", ".sasv-rail-item", ["ArrowUp", "ArrowDown"], true],
  [".pr-sheet-nav", "[data-place]", ["ArrowUp", "ArrowDown"]],
  ["#prChips", "button", ["ArrowLeft", "ArrowRight"]],
  ["#prRows", "th a, th .pr-link", ["ArrowUp", "ArrowDown"]],
];
export function watchArrows() {
  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const search = $("prSearch");
    if (event.key === "ArrowDown" && search && event.target === search) { event.preventDefault(); $("prRows").querySelector("th a, th .pr-link")?.focus(); return; }
    for (const [box, item, [back, on], opens] of ARROWS) {
      const items = event.target.matches(item) && event.target.closest(box) ? [...event.target.closest(box).querySelectorAll(item)] : [];
      const at = items.indexOf(event.target);
      const to = at < 0 ? null : { [back]: at - 1, [on]: at + 1, Home: 0, End: items.length - 1 }[event.key];
      if (to == null) continue;
      event.preventDefault();
      if (to < 0 && box === "#prRows" && search) { search.focus(); return; }
      if (!items[to]) return;
      items[to].focus();
      if (opens) items[to].click();
      return;
    }
  });
}

/** Type-to-search list under a text box. find(query) gives [{ label, hint, value, current }], now or later; onPick gets the value, or null when emptied.
 *  required: emptying the box brings the last choice back. The result sets the shown text when the choice changes from elsewhere. */
let comboSeq = 0;
export function combo(input, find, onPick, { required = false } = {}) {
  const list = document.createElement("ul");
  list.className = "pr-combo";
  list.id = `prCombo${(comboSeq += 1)}`;
  list.setAttribute("role", "listbox");
  list.setAttribute("popover", "manual"); // above everything, so no card or window cuts it off
  list.hidden = true;
  input.after(list);
  input.classList.add("pr-pick");
  for (const [k, v] of Object.entries({ role: "combobox", autocomplete: "off", "aria-autocomplete": "list", "aria-expanded": "false", "aria-controls": list.id })) input.setAttribute(k, v);
  let committed = input.value;
  let found = [];
  let at = -1;
  let asked = 0;
  const follow = (event) => { if (event.target === window || !list.contains(event.target)) place(); }; // the page moved, or a phone keyboard opened
  const close = () => {
    asked += 1;
    if (!list.hidden && list.isConnected) list.hidePopover?.();
    list.hidden = true;
    at = -1;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    window.removeEventListener("scroll", follow, true);
    window.removeEventListener("resize", follow);
  };
  const place = () => {
    const box = input.getBoundingClientRect();
    const below = window.innerHeight - box.bottom - 8;
    const up = below < 180 && box.top > below;
    const width = Math.min(Math.max(box.width, 200), window.innerWidth - 16);
    Object.assign(list.style, {
      width: `${width}px`, left: `${Math.max(8, Math.min(box.left, window.innerWidth - width - 8))}px`, maxHeight: `${Math.min(280, up ? box.top - 8 : below)}px`,
      top: up ? "auto" : `${box.bottom + 2}px`, bottom: up ? `${window.innerHeight - box.top + 2}px` : "auto",
    });
  };
  const mark = (next) => {
    at = next;
    [...list.children].forEach((li, i) => li.setAttribute("aria-selected", String(i === at)));
    if (at >= 0) { input.setAttribute("aria-activedescendant", `${list.id}-${at}`); list.children[at]?.scrollIntoView({ block: "nearest" }); }
  };
  const show = (rows, query, none = "No match") => {
    found = rows.slice(0, 300);
    list.innerHTML = found.length
      ? found.map((o, i) => `<li role="option" id="${list.id}-${i}" data-i="${i}"${o.current ? ' class="current"' : ""}>${esc(o.label)}${o.hint ? `<small>${esc(o.hint)}</small>` : ""}</li>`).join("")
      : `<li class="pr-combo-none">${none}</li>`;
    if (list.hidden) {
      list.hidden = false;
      list.showPopover?.();
      window.addEventListener("scroll", follow, true);
      window.addEventListener("resize", follow);
    }
    place();
    input.setAttribute("aria-expanded", "true");
    mark(query ? (found.length ? 0 : -1) : found.findIndex((o) => o.current));
  };
  const open = (query) => {
    const mine = (asked += 1);
    const result = find(query);
    if (!result.then) { show(result, query); return; }
    show([], query, "Searching...");
    result.then((rows) => { if (mine === asked && document.activeElement === input) show(rows, query); }, (error) => { if (mine === asked) { close(); fail(error); } });
  };
  const pick = (option) => { committed = option ? option.label : ""; input.value = committed; close(); onPick(option ? option.value : null); };
  input.addEventListener("focus", () => input.select());
  input.addEventListener("click", () => { if (list.hidden) open(""); });
  input.addEventListener("input", () => open(input.value));
  input.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (list.hidden) open(""); else if (found.length) mark((at + (event.key === "ArrowDown" ? 1 : -1) + found.length) % found.length);
    } else if (event.key === "Enter" && !list.hidden && found[at]) { event.preventDefault(); pick(found[at]);
    } else if (event.key === "Escape" && !list.hidden) { event.preventDefault(); event.stopPropagation(); input.value = committed; close(); }
  });
  list.addEventListener("pointerdown", (event) => {
    if (event.target.closest("[data-i]")) event.preventDefault(); // the box keeps the focus
  });
  list.addEventListener("click", (event) => {
    event.preventDefault(); // inside a label, a click would open the list again
    event.stopPropagation();
    const li = event.target.closest("[data-i]");
    if (li) pick(found[Number(li.dataset.i)]);
  });
  input.addEventListener("blur", () => {
    const typed = fold(input.value.trim());
    const exact = !list.hidden && typed !== fold(committed) && found.find((o) => !o.isNew && fold(o.label) === typed);
    close();
    if (exact) pick(exact); else if (!typed && committed && !required) pick(null); else input.value = committed;
  });
  return (text) => { committed = text; input.value = text; };
}

/** Turns a list box into a type-to-select box. The list box stays underneath, holds the value and sends the usual event. */
function makeTypeable(select) {
  const input = document.createElement("input");
  input.className = select.className;
  input.disabled = select.disabled;
  input.setAttribute("aria-label", select.getAttribute("aria-label") || (select.closest("label")?.querySelector("span")?.textContent || "").replace(/\*$/, ""));
  const blank = () => [...select.options].find((o) => !o.value);
  const wrap = document.createElement("span");
  wrap.className = "pr-combo-wrap";
  select.before(wrap);
  wrap.append(input, select);
  select.classList.add("pr-select-under");
  select.tabIndex = -1;
  select.setAttribute("aria-hidden", "true");
  const choose = (value) => { if (select.value === value) { show(); return; } select.value = value; select.dispatchEvent(new Event("input", { bubbles: true })); };
  const find = (query) => {
    const q = fold(query.trim());
    return [...select.options].map((o) => ({ value: o.value, label: o.label === "-" ? "None" : o.label, current: o.selected })).filter((o) => fold(o.label).includes(q))
      .sort((a, b) => (q ? fold(b.label).startsWith(q) - fold(a.label).startsWith(q) : 0));
  };
  const setText = combo(input, find, (value) => choose(value ?? ""), { required: !blank() });
  // A plain "-" is shown as an empty box; "Whole ingredient", "Any" and the like are shown as they are.
  const show = () => { const o = select.selectedOptions[0]; const text = o?.label ?? ""; const empty = !o?.value; input.placeholder = empty && text !== "-" ? text : "Type or choose"; setText(empty ? "" : text); };
  show();
  select.addEventListener("input", show);
  select.addEventListener("focus", () => input.focus());
  new MutationObserver(show).observe(select, { childList: true });
  if (document.activeElement === select) input.focus();
}
/** Every list box of this page, also those painted later, becomes type-to-select before it is seen. */
export function watchSelects() {
  const all = () => document.querySelectorAll("select.pr-input:not(.pr-select-under)").forEach(makeTypeable);
  all();
  new MutationObserver(all).observe(document.body, { childList: true, subtree: true });
}
export const tableHead = (head) => `<thead><tr>${head.map(([label, className]) => `<th scope="col"${className ? ` class="${className}"` : ""}>${label}</th>`).join("")}</tr></thead>`;
