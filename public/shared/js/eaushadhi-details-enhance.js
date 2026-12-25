/**
 * Product Details presentation layer: progress bar, type-to-search lists, pharmacological action search and tags,
 * standard wording, portal text counter and narrow-screen folding. It only decorates what the page has rendered:
 * every value is still read from, and every change still raised on, the original controls.
 */

export const PORTAL_DISEASES_MAX = 100;

export const STANDARD_WORDING = Object.freeze({
  fldClassNotes: "Classification checked against the licensed product record and the portal's lists.",
  fldReviewNotes: "Product details checked against the approved product copy.",
  fldPortalDiseasesReason: "Portal text adapted from the approved Diseases / Conditions to meet portal limits.",
  fldPortalRemarks: "Product details submitted as per the approved product copy.",
});

const NARROW = "(max-width: 760px)";
const opened = new Set(); // cards the user unfolded on a narrow screen
let activeProduct = null;
let actionQuery = "";

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
};

// ---- type-to-search over a native <select> --------------------------------------------------------------------
function searchableSelect(select) {
  if (select.dataset.enhanced === "true" || !select.id) return;
  select.dataset.enhanced = "true";
  const listId = `${select.id}List`;
  const wrap = el("div", "ea-combo");
  const input = el("input", "sasv-control ea-combo-input");
  const list = el("ul", "ea-combo-list");
  input.type = "text";
  input.id = `${select.id}Search`;
  input.autocomplete = "off";
  input.spellcheck = false;
  input.placeholder = "Type to search";
  for (const [name, value] of [["role", "combobox"], ["aria-autocomplete", "list"], ["aria-expanded", "false"], ["aria-controls", listId]]) {
    input.setAttribute(name, value);
  }
  list.id = listId;
  list.setAttribute("role", "listbox");
  list.hidden = true;
  select.after(wrap);
  wrap.append(input, list);
  select.classList.add("ea-combo-source");
  select.tabIndex = -1;
  select.setAttribute("aria-hidden", "true");
  const label = select.closest(".form-field")?.querySelector(`label[for="${select.id}"]`);
  if (label) label.htmlFor = input.id;

  let active = -1;
  const selectedText = () => (select.value ? select.options[select.selectedIndex]?.textContent.trim() || "" : "");
  const sync = () => {
    input.value = selectedText();
    input.disabled = select.disabled;
    input.placeholder = select.disabled ? "Not available yet" : "Type to search";
  };
  const close = () => {
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  };
  const highlight = (index) => {
    const items = [...list.querySelectorAll("[role='option']")];
    if (!items.length) return;
    active = (index + items.length) % items.length;
    items.forEach((item, i) => item.classList.toggle("is-active", i === active));
    input.setAttribute("aria-activedescendant", items[active].id);
    items[active].scrollIntoView({ block: "nearest" });
  };
  const open = (query) => {
    if (select.disabled) return;
    const needle = query.trim().toLowerCase();
    const matches = [...select.options].filter((o) => o.value !== "" && !o.disabled && o.textContent.toLowerCase().includes(needle));
    list.replaceChildren(...matches.map((option, i) => {
      const item = el("li", "ea-combo-option", option.textContent.trim());
      item.id = `${listId}-${i}`;
      item.dataset.value = option.value;
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", String(option.value === select.value));
      return item;
    }));
    if (!matches.length) list.append(el("li", "ea-combo-empty", needle ? "No match" : "No choices available"));
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
    active = -1;
    if (needle) highlight(0);
  };
  const choose = (value) => {
    close();
    if (select.value === value) return sync();
    select.value = value;
    sync();
    select.dispatchEvent(new Event("change", { bubbles: true }));
  };

  // typing in the search box must not reach the form's own save handlers
  input.addEventListener("input", (event) => { event.stopPropagation(); open(input.value); });
  input.addEventListener("change", (event) => event.stopPropagation());
  input.addEventListener("focus", () => { input.select(); open(""); });
  input.addEventListener("click", () => { if (list.hidden) open(""); });
  input.addEventListener("blur", () => { close(); sync(); });
  input.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (list.hidden) open("");
      highlight(active + (event.key === "ArrowDown" ? 1 : -1));
    } else if (event.key === "Enter" && !list.hidden) {
      event.preventDefault();
      const item = list.querySelectorAll("[role='option']")[active];
      if (item) choose(item.dataset.value);
    } else if (event.key === "Escape" && !list.hidden) {
      event.preventDefault();
      event.stopPropagation(); // closes the list only, not the product window
      close();
      sync();
    }
  });
  list.addEventListener("mousedown", (event) => event.preventDefault()); // keep focus in the box
  list.addEventListener("click", (event) => {
    const item = event.target.closest("[data-value]");
    if (item) choose(item.dataset.value);
  });
  new MutationObserver(sync).observe(select, { attributes: true, attributeFilter: ["disabled"] });
  sync();
}

// ---- standard wording: offered for empty, editable boxes; saved only once the user accepts it -----------------
function standardWording(host) {
  for (const [id, wording] of Object.entries(STANDARD_WORDING)) {
    const box = host.querySelector(`#${id}`);
    if (!box || box.dataset.wording === "true") continue;
    box.dataset.wording = "true";
    box.placeholder = wording;
    const button = el("button", "ea-wording-btn", "Use this wording");
    button.type = "button";
    const sync = () => { button.hidden = box.value.trim() !== "" || box.disabled || box.readOnly; };
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      box.value = wording;
      box.dispatchEvent(new Event("input", { bubbles: true }));
      box.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
      sync();
      box.focus();
    });
    box.after(button);
    box.addEventListener("input", sync);
    new MutationObserver(sync).observe(box, { attributes: true, attributeFilter: ["disabled", "readonly"] });
    sync();
  }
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

// ---- progress bar and narrow-screen folding --------------------------------------------------------------------
function cardList(details, actions) {
  const cards = [...details.querySelectorAll(".section-card")].filter((card) => !actions?.contains(card));
  const action = actions?.querySelector(".section-card");
  // page order: the pharmacological action card sits after the product description
  if (action) cards.splice(3, 0, action);
  return cards;
}

function isDone(card) {
  if (card.querySelector("#fldPortalRemarks")) {
    return Boolean(card.querySelector("#fldPortalRemarks").value.trim() && card.querySelector("#fldPortalShelfmonthRoute")?.value);
  }
  return card.classList.contains("is-verified") || Boolean(card.querySelector(".section-title-row .status-chip.success"));
}

function progressBar(details, actions) {
  details.querySelector(":scope > .ea-steps-bar")?.remove();
  const cards = cardList(details, actions);
  if (!cards.length) return;
  const bar = el("nav", "ea-steps-bar");
  bar.setAttribute("aria-label", "Product Details cards");
  const narrow = window.matchMedia(NARROW).matches;
  cards.forEach((card, index) => {
    const title = card.querySelector(".section-title")?.textContent.trim() || `Card ${index + 1}`;
    const done = isDone(card);
    const jump = el("button", `ea-step-pill${done ? " is-done" : ""}`);
    jump.type = "button";
    jump.append(el("span", "ea-step-mark", done ? "\u2713" : String(index + 1)), el("span", "", title));
    jump.setAttribute("aria-label", `${title}: ${done ? "done" : "pending"}`);
    const fold = () => card.classList.toggle("is-folded", narrow && done && !opened.has(title));
    jump.addEventListener("click", (event) => {
      event.stopPropagation();
      if (card.classList.contains("is-folded")) {
        opened.add(title);
        fold();
        card.querySelector(".ea-fold-btn")?.replaceChildren("Hide");
      }
      card.scrollIntoView({ block: "start", behavior: "smooth" });
    });
    bar.append(jump);
    card.classList.add("ea-card");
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

export function enhanceProductDetails({ details, actions, productId }) {
  if (!details?.querySelector || typeof document === "undefined") return;
  if (productId !== activeProduct) {
    activeProduct = productId;
    opened.clear();
    actionQuery = "";
  }
  details.querySelectorAll("select").forEach(searchableSelect);
  standardWording(details);
  portalCounter(details);
  progressBar(details, actions);
}

// ---- pharmacological action: search box and removable tags -----------------------------------------------------
export function enhancePharmActions({ actions, details, productId }) {
  if (!actions?.querySelector || typeof document === "undefined") return;
  if (productId !== activeProduct) actionQuery = "";
  const listHost = actions.querySelector(".action-vocab-list");
  if (listHost) {
    const items = [...listHost.querySelectorAll(".action-vocab-item")];
    const chosen = items.map((item) => item.querySelector("input")).filter((box) => box.checked);
    const tags = el("div", "ea-tags");
    if (!chosen.length) tags.append(el("span", "muted-note", "Nothing selected yet"));
    for (const box of chosen) {
      const name = box.dataset.actionVocabToggle;
      const tag = el("button", "ea-tag", name);
      tag.type = "button";
      tag.disabled = box.disabled;
      tag.setAttribute("aria-label", `Remove ${name}`);
      if (!box.disabled) tag.append(el("span", "ea-tag-x", "\u00d7"));
      tag.addEventListener("click", (event) => { event.stopPropagation(); box.click(); enhancePharmActions({ actions, details, productId }); });
      tags.append(tag);
    }
    actions.querySelector(".ea-tags")?.remove();
    listHost.before(tags);
    let search = actions.querySelector("#fldActionSearch");
    if (!search) {
      search = el("input", "sasv-control ea-action-search");
      search.id = "fldActionSearch";
      search.type = "search";
      search.placeholder = `Type to search ${items.length} actions`;
      search.setAttribute("aria-label", "Search pharmacological actions");
      search.value = actionQuery;
      search.addEventListener("input", (event) => {
        event.stopPropagation();
        actionQuery = search.value;
        filter();
      });
      search.addEventListener("change", (event) => event.stopPropagation());
      tags.after(search);
    }
    function filter() {
      const needle = actionQuery.trim().toLowerCase();
      for (const item of items) item.hidden = !item.textContent.toLowerCase().includes(needle);
    }
    filter();
  }
  progressBar(details, actions);
}
