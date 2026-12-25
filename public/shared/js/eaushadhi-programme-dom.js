/**
 * DOM helpers shared by the e-Aushadhi programme views: escaping, badges, one layer stack (Escape closes only the
 * topmost layer) and accessible modal dialogs (title, initial focus, Tab trap, Escape, focus restore, inert background,
 * aria-busy while a mutation is in flight so a second submit is impossible).
 */

export function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Tone is always accompanied by a visible text label (never colour alone). */
export function badge(label, tone = "neutral", { title = "" } = {}) {
  const t = ["success", "info", "warning", "danger", "neutral"].includes(tone) ? tone : "neutral";
  const mark = { success: "\u2713", info: "\u25CF", warning: "!", danger: "\u2715", neutral: "\u2013" }[t];
  return `<span class="eap-badge eap-badge--${t}"${title ? ` title="${esc(title)}"` : ""}><span class="eap-badge-mark" aria-hidden="true">${mark}</span><span class="eap-badge-text">${esc(label)}</span></span>`;
}

/** Register chip: a tinted pill led by a status dot (no glyph marks). The label is always visible text, never colour alone. */
export function pill(label, tone = "neutral", { title = "" } = {}) {
  const t = ["success", "info", "warning", "danger", "neutral"].includes(tone) ? tone : "neutral";
  return `<span class="eap-pill eap-pill--${t}"${title ? ` title="${esc(title)}"` : ""}><i class="eap-pill-dot" aria-hidden="true"></i><span class="eap-pill-text">${esc(label)}</span></span>`;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function focusables(root) {
  return [...root.querySelectorAll(FOCUSABLE)].filter((el) => !el.hidden && el.offsetParent !== null);
}

/* ---------------------------------- layer stack ---------------------------------- */
const layers = [];

export function pushLayer(layer) {
  layers.push(layer);
  return layer;
}
export function removeLayer(layer) {
  const i = layers.indexOf(layer);
  if (i >= 0) layers.splice(i, 1);
}
export function topLayer() {
  return layers[layers.length - 1] || null;
}
export function layerDepth() {
  return layers.length;
}

let escapeWired = false;
export function wireLayerKeys() {
  if (escapeWired) return;
  escapeWired = true;
  document.addEventListener(
    "keydown",
    (event) => {
      const top = topLayer();
      if (!top) return;
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        event.stopPropagation(); // legacy handlers must not also close something underneath
        top.close({ restoreFocus: true, reason: "escape" });
        return;
      }
      if (event.key === "Tab" && top.trap && top.el) {
        const items = focusables(top.el);
        if (!items.length) {
          event.preventDefault();
          top.el.focus();
          return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement;
        if (event.shiftKey && (active === first || !top.el.contains(active))) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && (active === last || !top.el.contains(active))) {
          event.preventDefault();
          first.focus();
        }
      }
    },
    true,
  );
}

/* ---------------------------------- background inert ---------------------------------- */
let inertCount = 0;
const INERT_IDS = ["eaShell", "eaPageHeader"];
export function setBackgroundInert(on) {
  inertCount = Math.max(0, inertCount + (on ? 1 : -1));
  const inert = inertCount > 0;
  for (const id of INERT_IDS) {
    const el = document.getElementById(id);
    if (el) el.inert = inert;
  }
  document.documentElement.classList.toggle("eap-scroll-lock", inert);
}

/* ---------------------------------- dialogs ---------------------------------- */

/**
 * Open an accessible modal dialog.
 * @param {{title:string, bodyHtml:string, actions?:Array<{id:string,label:string,variant?:string,primary?:boolean,disabled?:boolean,onClick?:(ctx)=>any}>, size?:string, returnFocus?:HTMLElement|null, describedBy?:string, onOpen?:(ctx)=>void, onClose?:(info)=>void, initialFocus?:string}} spec
 */
export function openDialog(spec) {
  wireLayerKeys();
  const host = document.createElement("div");
  host.className = "eap-dialog-backdrop";
  const titleId = `eapDlgTitle${Math.random().toString(36).slice(2, 8)}`;
  const bodyId = `${titleId}Body`;
  const actions = spec.actions || [];
  host.innerHTML = `<div class="eap-dialog eap-dialog--${esc(spec.size || "md")}" role="dialog" aria-modal="true" aria-labelledby="${titleId}" aria-describedby="${spec.describedBy || bodyId}" tabindex="-1">
    <div class="eap-dialog-head"><h2 id="${titleId}" class="eap-dialog-title">${esc(spec.title)}</h2><button type="button" class="eap-icon-btn" data-dlg-close aria-label="Close dialog">\u2715</button></div>
    <div id="${bodyId}" class="eap-dialog-body">${spec.bodyHtml}</div>
    ${actions.length ? `<div class="eap-dialog-foot">${actions.map((a) => `<button type="button" class="eap-btn eap-btn--${a.primary ? "primary" : esc(a.variant || "secondary")}" data-dlg-action="${esc(a.id)}"${a.disabled ? " disabled" : ""}>${esc(a.label)}</button>`).join("")}</div>` : ""}
  </div>`;
  document.body.append(host);
  const dialog = host.firstElementChild;
  const returnFocus = spec.returnFocus === undefined ? document.activeElement : spec.returnFocus;
  let closed = false;
  const ctx = {
    el: dialog,
    host,
    body: dialog.querySelector(".eap-dialog-body"),
    q: (sel) => dialog.querySelector(sel),
    action: (id) => dialog.querySelector(`[data-dlg-action="${id}"]`),
    setBusy(on) {
      dialog.setAttribute("aria-busy", on ? "true" : "false");
      dialog.classList.toggle("is-busy", !!on);
      for (const b of dialog.querySelectorAll("[data-dlg-action], [data-dlg-close]")) {
        if (on) {
          b.dataset.wasDisabled = b.disabled ? "1" : "0";
          b.disabled = true;
        } else if (b.dataset.wasDisabled !== undefined) {
          b.disabled = b.dataset.wasDisabled === "1";
          delete b.dataset.wasDisabled;
        }
      }
    },
    close(opts = {}) {
      if (closed) return;
      if (dialog.getAttribute("aria-busy") === "true" && opts.reason !== "force") return; // never abandon a mutation mid-flight
      closed = true;
      removeLayer(layer);
      host.remove();
      setBackgroundInert(false);
      if (opts.restoreFocus !== false && returnFocus && typeof returnFocus.focus === "function" && document.contains(returnFocus)) returnFocus.focus({ preventScroll: true });
      if (spec.onClose) spec.onClose({ reason: opts.reason || "close" });
    },
  };
  const layer = pushLayer({ el: dialog, trap: true, close: (o) => ctx.close(o) });
  setBackgroundInert(true);
  host.addEventListener("mousedown", (event) => {
    if (event.target === host) ctx.close({ restoreFocus: true, reason: "backdrop" });
  });
  dialog.addEventListener("click", async (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    if (target.closest("[data-dlg-close]")) {
      ctx.close({ restoreFocus: true, reason: "close-button" });
      return;
    }
    const btn = target.closest("[data-dlg-action]");
    if (!btn || btn.disabled) return;
    const def = actions.find((a) => a.id === btn.dataset.dlgAction);
    if (def?.onClick) await def.onClick(ctx, btn);
  });
  const initial = spec.initialFocus ? dialog.querySelector(spec.initialFocus) : null;
  (initial || dialog.querySelector("[data-autofocus]") || dialog).focus({ preventScroll: true });
  if (spec.onOpen) spec.onOpen(ctx);
  return ctx;
}

/** Simple confirm dialog resolving true/false. Never used for harmless read actions. */
export function confirmDialog({ title, bodyHtml, confirmLabel = "Confirm", cancelLabel = "Cancel", danger = false, returnFocus }) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (v) => {
      if (!settled) {
        settled = true;
        resolve(v);
      }
    };
    openDialog({
      title,
      bodyHtml,
      returnFocus,
      actions: [
        { id: "cancel", label: cancelLabel, onClick: (c) => { done(false); c.close({ restoreFocus: true }); } },
        { id: "ok", label: confirmLabel, primary: !danger, variant: danger ? "danger" : "secondary", onClick: (c) => { done(true); c.close({ restoreFocus: true }); } },
      ],
      onClose: () => done(false),
    });
  });
}

export function liveRegion() {
  let el = document.getElementById("eapLive");
  if (!el) {
    el = document.createElement("div");
    el.id = "eapLive";
    el.className = "eap-sr-only";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    document.body.append(el);
  }
  return el;
}

export function announce(message) {
  const el = liveRegion();
  el.textContent = "";
  setTimeout(() => {
    el.textContent = message;
  }, 30);
}

export function skeletonRows(n = 6, cols = 5) {
  return Array.from({ length: n }, () => `<tr class="eap-skel-row" aria-hidden="true">${Array.from({ length: cols }, () => '<td><span class="eap-skel"></span></td>').join("")}</tr>`).join("");
}
