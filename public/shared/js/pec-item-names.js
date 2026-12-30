// public/shared/js/pec-item-names.js
//
// Procurement Execution Console: one item-name view ("Name", "Name (Alias)", "Alias") for every
// lens, dialog and export. Same source and wording as Stock & Purchase Explorer.
//
//  - The alias is display text only: never a key, a sort value or part of a save.
//  - A list never waits for aliases. html() queues unknown ids, one lookup follows, and only the
//    names already on screen are repainted. A failed lookup leaves the plain names.
//  - name + alias are ONE element, so they wrap as a single text in cells and phone cards.
import { fetchTallyAliases, TALLY_ALIAS_LABEL } from "./tally-alias.js?v=20261212-alias";

export const NAME_MODES = Object.freeze([["name", "Name"], ["name_alias", "Name (Alias)"], ["alias", "Alias"]]);
export const DEFAULT_NAME_MODE = "name_alias";
export const NAME_MODE_KEY = "pec.itemNameMode";

const LOOKUP_DELAY_MS = 30;
const ENSURE_TIMEOUT_MS = 8000;
const isMode = (m) => NAME_MODES.some(([v]) => v === m);

// The information icon used by Stock & Purchase Explorer and Executive Intelligence.
const INFO_ICON = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>';

export function createItemNames({ moduleId, esc, transientZ = () => 1000 }) {
  const known = new Map(); // id -> [alias text]; only ids that have an alias
  const queued = new Set();
  const listeners = new Set();
  let timer = 0;
  let mode = readMode();

  function readMode() {
    try {
      const v = window.localStorage.getItem(NAME_MODE_KEY);
      return isMode(v) ? v : DEFAULT_NAME_MODE;
    } catch {
      return DEFAULT_NAME_MODE;
    }
  }

  const itemId = (id) => {
    const n = id == null || id === "" ? NaN : Number(id);
    return Number.isFinite(n) ? n : null;
  };
  const aliasesOf = (id) => known.get(itemId(id)) || [];

  // Alias view falls back to the name (muted) so that no row is unidentifiable.
  function parts(id, name) {
    const alias = aliasesOf(id).join(" / ");
    if (mode === "alias") return alias ? { primary: alias, suffix: "", fallback: false } : { primary: name, suffix: "", fallback: true };
    return { primary: name, suffix: mode === "name_alias" ? alias : "", fallback: false };
  }

  function text(id, name) {
    const p = parts(id, String(name ?? ""));
    return p.suffix ? `${p.primary} (${p.suffix})` : p.primary;
  }

  function innerHtml(id, name) {
    const p = parts(id, name);
    const label = `<span class="pec-item-name-text${p.fallback ? " pec-item-name-fallback" : ""}">${esc(p.primary)}${p.suffix ? ` <span class="pec-item-alias">(${esc(p.suffix)})</span>` : ""}</span>`;
    // Only when it adds something the visible name does not already say.
    const info = mode !== "name_alias" && aliasesOf(id).length
      ? `<button type="button" class="pec-item-info-btn" aria-expanded="false" aria-label="${esc(`${mode === "name" ? "Tally alias" : "Item name"} for ${text(id, name)}`)}">${INFO_ICON}</button>`
      : "";
    return label + info;
  }

  function html(id, name) {
    const canonical = String(name ?? "");
    if (!canonical) return "";
    const key = itemId(id);
    if (key === null) return esc(canonical);
    if (!known.has(key)) queueLookup(key);
    return `<span class="pec-item-name" data-item-id="${key}" data-item-name="${esc(canonical)}">${innerHtml(key, canonical)}</span>`;
  }

  function paint(el, id, name) {
    if (el) el.innerHTML = html(id, name);
  }

  function relabel(root = document, onlyIds = null) {
    root.querySelectorAll(".pec-item-name").forEach((el) => {
      const id = Number(el.dataset.itemId);
      if (onlyIds && !onlyIds.has(id)) return;
      el.innerHTML = innerHtml(id, el.dataset.itemName);
    });
  }

  // ── lookups ────────────────────────────────────────────────────────────────────────
  function queueLookup(id) {
    queued.add(id);
    if (timer) return;
    timer = setTimeout(() => {
      timer = 0;
      const ids = [...queued];
      queued.clear();
      void resolve(ids);
    }, LOOKUP_DELAY_MS);
  }

  async function resolve(ids) {
    const found = await fetchTallyAliases(moduleId, ids); // batched, cached, never rejects
    const learned = new Set();
    for (const [id, aliases] of found) {
      if (known.has(id)) continue;
      known.set(id, aliases.map((a) => a.text));
      learned.add(id);
    }
    if (learned.size) relabel(document, learned);
  }

  /**
   * Resolves once the aliases of these items are known (or the lookup failed or took too long).
   * Never rejects. Returns true when an alias arrived that was unknown when the call was made.
   */
  async function ensure(ids) {
    const unknown = [...new Set((ids || []).map(itemId))].filter((id) => id !== null && !known.has(id));
    if (!unknown.length) return false;
    let limit = 0;
    await Promise.race([
      resolve(unknown).catch(() => {}),
      new Promise((r) => { limit = setTimeout(r, ENSURE_TIMEOUT_MS); }),
    ]);
    clearTimeout(limit);
    return unknown.some((id) => known.has(id));
  }

  // ── view setting ───────────────────────────────────────────────────────────────────
  function setMode(next) {
    if (!isMode(next) || next === mode) return;
    mode = next;
    try { window.localStorage.setItem(NAME_MODE_KEY, next); } catch { /* remembered for this visit only */ }
    hideInfo();
    relabel();
    listeners.forEach((fn) => fn(mode));
  }

  // ── info overlay: one element on <body>, outside every scrolling container ─────────
  const pop = { el: null, btn: null, pinned: false, hideTimer: 0, observer: null };

  function placeInfo() {
    const { el, btn } = pop;
    if (!el || !btn) return;
    if (!btn.isConnected || !btn.getClientRects().length) { hideInfo(); return; }
    const vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight, gap = 6, edge = 8;
    const r = btn.getBoundingClientRect();
    // scrolled out of its table or dialog: close rather than float over unrelated content
    for (let p = btn.parentElement; p; p = p.parentElement) {
      if (getComputedStyle(p).overflowY === "visible") continue;
      const box = p.getBoundingClientRect();
      if (r.bottom < box.top || r.top > box.bottom) { hideInfo(); return; }
    }
    if (r.bottom < 0 || r.top > vh) { hideInfo(); return; }
    el.style.zIndex = String(transientZ(btn));
    el.style.maxWidth = `${Math.min(320, vw - 2 * edge)}px`;
    el.style.maxHeight = "";
    const below = vh - r.bottom - gap - edge, above = r.top - gap - edge;
    const under = el.offsetHeight <= below || below >= above;
    if (el.offsetHeight > (under ? below : above)) el.style.maxHeight = `${Math.max(80, under ? below : above)}px`;
    el.style.top = `${Math.round(Math.max(edge, under ? r.bottom + gap : r.top - gap - el.offsetHeight))}px`;
    el.style.left = `${Math.round(Math.min(Math.max(edge, r.left + r.width / 2 - el.offsetWidth / 2), Math.max(edge, vw - el.offsetWidth - edge)))}px`;
  }

  function showInfo(btn, pinned) {
    const host = btn.closest(".pec-item-name");
    if (!host) return;
    clearTimeout(pop.hideTimer);
    if (pop.btn && pop.btn !== btn) hideInfo();
    if (!pop.el) {
      pop.el = document.createElement("div");
      pop.el.id = "pecItemInfo";
      pop.el.className = "pec-item-info";
      pop.el.setAttribute("role", "tooltip");
      document.body.appendChild(pop.el);
    }
    const aliases = aliasesOf(host.dataset.itemId);
    pop.el.innerHTML = mode === "alias"
      ? `<span class="pec-item-info-k">Item name</span><span>${esc(host.dataset.itemName)}</span>`
      : `<span class="pec-item-info-k">${esc(TALLY_ALIAS_LABEL)}</span><ul>${aliases.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>`;
    pop.el.hidden = false;
    pop.btn = btn;
    pop.pinned = pinned;
    btn.setAttribute("aria-expanded", "true");
    btn.setAttribute("aria-describedby", pop.el.id);
    placeInfo();
    if (!pop.observer) {
      // a list redraw or a closed dialog takes the button away: take the overlay with it
      pop.observer = new MutationObserver(() => { if (pop.btn && !pop.btn.isConnected) hideInfo(); });
      pop.observer.observe(document.body, { childList: true, subtree: true });
    }
  }

  function hideInfo() {
    clearTimeout(pop.hideTimer);
    pop.observer?.disconnect();
    pop.observer = null;
    if (pop.btn) { pop.btn.setAttribute("aria-expanded", "false"); pop.btn.removeAttribute("aria-describedby"); }
    if (pop.el) pop.el.hidden = true;
    pop.btn = null;
    pop.pinned = false;
  }

  const hideSoon = () => {
    clearTimeout(pop.hideTimer);
    pop.hideTimer = setTimeout(() => { if (!pop.pinned && pop.btn !== document.activeElement) hideInfo(); }, 120);
  };

  /** Wire the info buttons once. Rows are clickable, so their clicks are taken in the capture phase. */
  function install() {
    const btnOf = (e) => (e.target instanceof Element ? e.target.closest(".pec-item-info-btn") : null);
    const inPop = (e) => e.target instanceof Element && !!e.target.closest("#pecItemInfo");
    const isTouch = (e) => e.pointerType && e.pointerType !== "mouse";
    document.addEventListener("click", (e) => {
      const btn = btnOf(e);
      if (!btn) { if (pop.btn && !inPop(e)) hideInfo(); return; }
      e.preventDefault();
      e.stopPropagation(); // never open the row underneath
      if (pop.btn === btn && pop.pinned) hideInfo(); else showInfo(btn, true);
    }, true);
    document.addEventListener("pointerover", (e) => {
      if (isTouch(e)) return;
      const btn = btnOf(e);
      if (btn) { if (pop.btn === btn) clearTimeout(pop.hideTimer); else if (!pop.pinned) showInfo(btn, false); }
      else if (inPop(e)) clearTimeout(pop.hideTimer);
    });
    document.addEventListener("pointerout", (e) => { if (!isTouch(e) && pop.btn && (btnOf(e) || inPop(e))) hideSoon(); });
    document.addEventListener("focusin", (e) => {
      const btn = btnOf(e);
      if (btn && btn !== pop.btn && btn.matches(":focus-visible")) showInfo(btn, false);
      else if (!btn && pop.btn && !inPop(e)) hideInfo();
    });
    document.addEventListener("focusout", (e) => { if (btnOf(e)) hideSoon(); });
    window.addEventListener("scroll", placeInfo, true);
    window.addEventListener("resize", placeInfo);
  }

  return {
    mode: () => mode,
    modeLabel: () => NAME_MODES.find(([v]) => v === mode)[1],
    setMode,
    onChange(fn) { listeners.add(fn); },
    text,
    html,
    paint,
    aliasText: (id) => aliasesOf(id).join(" "),
    ensure,
    relabel,
    install,
    /** For the dialog stack: Escape closes the open overlay first, then the dialog. */
    openInfo: () => (pop.btn ? { owner: pop.btn.closest(".modal-backdrop"), close: hideInfo } : null),
  };
}
