// public/shared/js/pec-recent-entries.js
//
// Recent entries for a free-text field, kept on this device only (localStorage) under a key that
// carries the signed-in user. Values are saved by the caller, after the export succeeded.
// Storage problems never reach the caller; values are never logged.

export const RECENT_LIMIT = 6;
const MAX_LENGTH = 120;
const LIST_MAX_HEIGHT = 240; // px: the six entries and the "clear" row

export function readRecent(key) {
  try {
    const list = JSON.parse(window.localStorage.getItem(key) || "[]");
    return Array.isArray(list) ? list.filter((v) => typeof v === "string" && v.trim()).slice(0, RECENT_LIMIT) : [];
  } catch {
    return [];
  }
}

function writeRecent(key, list) {
  try {
    if (list.length) window.localStorage.setItem(key, JSON.stringify(list));
    else window.localStorage.removeItem(key);
  } catch { /* storage unavailable: nothing is remembered */ }
}

export function rememberRecent(key, value) {
  const v = String(value ?? "").trim().slice(0, MAX_LENGTH);
  if (!v) return;
  const same = (x) => x.toLocaleLowerCase() === v.toLocaleLowerCase();
  writeRecent(key, [v, ...readRecent(key).filter((x) => !same(x))].slice(0, RECENT_LIMIT));
}

/** Combobox behaviour for one input + <ul role="listbox">. `getKey` is read on every use. */
export function wireRecentEntries(input, list, getKey) {
  if (!input || !list) return;
  let active = -1;
  const isOpen = () => list.classList.contains("show");
  const options = () => [...list.children];

  function close() {
    list.classList.remove("show", "opens-up");
    list.innerHTML = "";
    list.style.bottom = "";
    list.style.maxHeight = "";
    active = -1;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  }

  function setActive(i) {
    const els = options();
    active = Math.max(0, Math.min(i, els.length - 1));
    els.forEach((el, n) => el.setAttribute("aria-selected", String(n === active)));
    input.setAttribute("aria-activedescendant", els[active].id);
    els[active].scrollIntoView({ block: "nearest" });
  }

  function choose(el) {
    if (el.dataset.clear) writeRecent(getKey(), []);
    else input.value = el.textContent;
    close();
  }

  function addOption(label, clear) {
    const li = document.createElement("li");
    li.id = `${list.id}-${list.children.length}`;
    li.setAttribute("role", "option");
    li.setAttribute("aria-selected", "false");
    li.textContent = label;
    if (clear) { li.dataset.clear = "1"; li.className = "pec-recent-clear"; }
    li.addEventListener("mousedown", (e) => { e.preventDefault(); choose(li); }); // keeps focus in the field
    list.appendChild(li);
  }

  function open() {
    if (input.disabled || input.readOnly) return;
    const q = input.value.trim().toLocaleLowerCase();
    const matches = readRecent(getKey()).filter((v) => {
      const t = v.toLocaleLowerCase();
      return t.includes(q) && t !== q;
    });
    close();
    if (!matches.length) return;
    matches.forEach((v) => addOption(v, false));
    addOption("Clear recent entries", true);
    list.classList.add("show");
    input.setAttribute("aria-expanded", "true");
    // The dialog body scrolls, so a list below the last field could be cut off: open upwards then.
    const area = (input.closest(".modal-body") || document.documentElement).getBoundingClientRect();
    const r = input.getBoundingClientRect();
    const below = Math.min(area.bottom, window.innerHeight) - r.bottom;
    const above = r.top - Math.max(area.top, 0);
    const up = list.offsetHeight > below && above > below;
    list.classList.toggle("opens-up", up);
    list.style.maxHeight = `${Math.max(100, Math.floor(up ? above : below) - 6)}px`;
    if (list.offsetHeight > LIST_MAX_HEIGHT) list.style.maxHeight = `${LIST_MAX_HEIGHT}px`;
    list.style.bottom = up ? `${list.offsetParent.getBoundingClientRect().bottom - r.top + 2}px` : "";
  }

  input.addEventListener("focus", open);
  input.addEventListener("click", () => { if (!isOpen()) open(); });
  input.addEventListener("input", open);
  input.addEventListener("blur", close);
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!isOpen()) open();
      if (!isOpen()) return;
      e.preventDefault();
      const down = e.key === "ArrowDown";
      setActive(active < 0 ? (down ? 0 : options().length - 1) : active + (down ? 1 : -1));
    } else if (e.key === "Enter" && isOpen() && active >= 0) {
      e.preventDefault();
      choose(options()[active]);
    } else if (e.key === "Escape" && isOpen()) {
      e.preventDefault();
      e.stopPropagation(); // closes the list only; the next Escape closes the dialog
      close();
    }
  });
}
