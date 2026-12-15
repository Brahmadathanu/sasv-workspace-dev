// Small DOM-string helpers shared by every section of the Debtor KYC workspace (register, masters, commercial terms, audit).
// No data access and no permission logic lives here.
export const esc = (value) => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const ICON = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', filter: '<path d="M3 5h18l-7 8v6l-4 2v-8z"/>', close: '<path d="M6 6l12 12M18 6 6 18"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>', refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>', left: '<path d="m15 18-6-6 6-6"/>', right: '<path d="m9 18 6-6-6-6"/>',
  home: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/>', check: '<path d="m5 12 5 5L20 7"/>', keys: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>', lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  alert: '<path d="M12 4 2 20h20z"/><path d="M12 10v5M12 18h.01"/>', users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>', tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1"/>', list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>', chevron: '<path d="m6 9 6 6 6-6"/>',
  download: '<path d="M12 4v11"/><path d="m7 11 5 5 5-5"/><path d="M5 20h14"/>', select: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  sortkey: '<path d="M4 7h10M4 12h7M4 17h4"/><path d="m16 15 3 3 3-3"/><path d="M19 6v12"/>', sortdesc: '<path d="M7 4v16"/><path d="m3 16 4 4 4-4"/><path d="M14 6h7M14 12h5M14 18h3"/>', sortasc: '<path d="M7 20V4"/><path d="m3 8 4-4 4 4"/><path d="M14 6h3M14 12h5M14 18h7"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>', edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  overview: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
};
export const glyph = (name, size = 16) => `<svg class="kyc-ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name] || ""}</svg>`;

export const badge = (label, tone = "neutral") => `<span class="kyc-badge tone-${tone}">${esc(label)}</span>`;
export const stateBox = (message, kind = "") => `<div class="kyc-state ${kind ? "is-" + kind : ""}" role="${kind === "error" ? "alert" : "status"}">${kind === "loading" ? '<span class="kyc-spin"></span> ' : ""}${message}</div>`;
export const when = (iso) => { const d = new Date(iso); return Number.isNaN(+d) ? String(iso ?? "") : d.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }); };
export const toIst = () => {
  const parts = new Intl.DateTimeFormat("en", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  return ["year", "month", "day"].map((key) => parts.find((part) => part.type === key).value).join("-");
};

// Form controls. Every control has a visible label and a stable name; `req` marks mandatory input.
export const fieldInput = (name, label, value = "", { req = false, attrs = "", cls = "", hint = "" } = {}) =>
  `<label class="kyc-fld ${cls}"><span class="kyc-fld-l">${esc(label)}${req ? "<em>required</em>" : ""}</span><input name="${name}" value="${esc(value)}" ${req ? "required" : ""} ${attrs} autocomplete="off">${hint ? `<small class="kyc-hint">${esc(hint)}</small>` : ""}</label>`;
export const fieldSelect = (name, label, options, value = "", { req = false, attrs = "", cls = "", placeholder = "" } = {}) =>
  `<label class="kyc-fld ${cls}"><span class="kyc-fld-l">${esc(label)}${req ? "<em>required</em>" : ""}</span><select name="${name}" ${attrs}>${placeholder !== null && placeholder !== undefined && placeholder !== false ? `<option value="">${esc(placeholder)}</option>` : ""}${options.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(value) ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`;
export const reasonField = (value = "") => `<label class="kyc-fld kyc-w2 kyc-reason-fld"><span class="kyc-fld-l">Reason for change<em>required · audit</em></span><input name="reason" value="${esc(value)}" maxlength="2000" placeholder="Recorded in the audit history" autocomplete="off"></label>`;

// A discard prompt that returns a Promise<boolean> (true = discard). Used wherever typed input could be lost.
export function askDiscard(root, message, { title = "Discard what you entered?", confirm = "Discard", keep = "Keep editing" } = {}) {
  return new Promise((resolve) => {
    const el = document.createElement("div");
    el.className = "kyc-guard"; el.setAttribute("role", "alertdialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", title);
    el.innerHTML = `<div class="kyc-guard-card"><i class="kyc-guard-ico">${glyph("alert", 20)}</i><b>${esc(title)}</b><span>${esc(message)}</span><div class="kyc-guard-btns"><button type="button" class="kyc-btn kyc-danger-solid" data-g="yes">${esc(confirm)}</button><button type="button" class="kyc-btn" data-g="no">${esc(keep)}</button></div></div>`;
    const prev = document.activeElement;
    const done = (v) => {
      el.remove(); resolve(v);
      // keep Esc working afterwards: focus goes back into the modal that asked
      const back = prev && prev.isConnected && prev !== document.body ? prev : root.querySelector(".kyc-detail-pane:not([hidden]), [data-mpanel]");
      if (back) { if (!back.matches("input, select, textarea, button, a, [tabindex]")) back.tabIndex = -1; back.focus({ preventScroll: true }); }
    };
    el.addEventListener("click", (e) => { const b = e.target.closest("[data-g]"); if (b) done(b.dataset.g === "yes"); else if (e.target === el) done(false); });
    el.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); done(false); } });
    root.appendChild(el); el.querySelector("[data-g=no]").focus();
  });
}
