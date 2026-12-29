/**
 * The portal entry cards: one look for Product Details, Composition and QC Register, on the Overview and on their tabs.
 * They are built like the other Overview cards (same title bar and tick rows) on a tinted fill.
 * In the desktop app a card says what it is waiting for and keeps its buttons greyed until then; in the web app it is shown
 * locked. Pure: it only builds markup. The server and the desktop worker still decide what is allowed.
 */
const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const LOCKED_HINT = "Available only in the SASV desktop app (Windows).";

const svg = (body) => `<svg class="ea-icon" viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const ICONS = {
  search: svg('<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14"/>'),
  upload: svg('<path d="M8 10.500V2.500M4.800 5.500 8 2.300l3.200 3.200M2.500 10.500v3h11v-3"/>'),
  resume: svg('<path d="M4.500 3 12.500 8l-8 5z"/>'),
  check: svg('<path d="M3 8.400l3.200 3.200L13 4.800"/>'),
  clear: svg('<path d="M3.200 7.200A5 5 0 1 1 4 11"/><path d="M3 3.600v3.800h3.800"/>'),
  save: svg('<path d="M3 2.500h8l2.500 2.500v8.500H3z"/><path d="M5.500 2.800v3.400h4.600V2.800M5.300 13.200V9.400h5.4v3.800"/>'),
  open: svg('<path d="M3 8h10M9 4l4 4-4 4"/>'),
  lock: svg('<rect x="3" y="7" width="10" height="7" rx="1.500"/><path d="M5.500 7V5a2.500 2.500 0 0 1 5 0v2"/>'),
};

/** `enabled: false` also sets data-force-disabled, so the page's permission pass cannot switch the button back on. */
export function portalButton({ id = "", icon, label, enabled = false, primary = false, data = "", editAction = true }) {
  const off = enabled ? "" : ' disabled aria-disabled="true" data-force-disabled="true"';
  // a tooltip only where the words are hidden (narrow screens show the icon alone)
  const tip = typeof window !== "undefined" && window.matchMedia?.("(max-width: 640px)").matches ? ` title="${esc(label)}"` : "";
  return `<button type="button"${id ? ` id="${id}"` : ""} class="icon-btn with-label ea-btn ${primary ? "primary ea-btn--primary" : "ea-btn--secondary"} ea-pcard-btn"${editAction ? ' data-edit-action="true"' : ""}${data ? ` ${data}` : ""}${off}${tip} aria-label="${esc(label)}">${ICONS[icon] || ""}<span class="ea-pcard-btn-label">${esc(label)}</span></button>`;
}

/** A requirement line, drawn like the rows of the other Overview cards (itemRow in the programme workspace; kept here so this file stays self-contained). */
export const portalRow = (ok, label, state = ok ? "Done" : "To do") => {
  const kind = ok ? "ok" : "warn";
  const mark = ok ? '<path d="M4.5 8.3l2.3 2.3 4.7-5"/>' : '<path d="M5.2 5.2l5.6 5.6M10.8 5.2l-5.6 5.6"/>';
  return `<li class="eap-chk" data-state="${kind}"><svg class="eap-box eap-box--${kind}" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><rect x=".75" y=".75" width="14.5" height="14.5" rx="3.5"/>${mark}</svg><span class="eap-visually-hidden">${ok ? "In place: " : "Outstanding: "}</span><span class="eap-chk-main">${esc(label)}</span><span class="eap-chk-state">${esc(state)}</span></li>`;
};

const PILLS = { next: "Next step", waiting: "Waiting", done: "Done", notneeded: "Not needed" };

/** `openTab` adds the same "Open" link the other cards carry. */
export function portalCard({ id = "", title, state = "waiting", cls = "", rows = "", body = "", actions = "", locked = false, openTab = "" }) {
  const tone = locked ? "locked" : state;
  const pill = locked ? `${ICONS.lock}<span>Desktop app only</span>` : esc(PILLS[state] || state);
  const open = openTab ? `<button type="button" class="eap-link" data-open-tab="${esc(openTab)}">Open<span aria-hidden="true"> \u203a</span></button>` : "";
  return `<section class="ea-pcard eap-group eap-lane ${cls}"${id ? ` id="${id}"` : ""} data-state="${tone}"${locked ? ` title="${esc(LOCKED_HINT)}"` : ""} aria-label="${esc(title)}">
    <header class="ea-pcard-head eap-group-head"><h3 class="ea-pcard-title eap-group-title">${esc(title)}</h3><span class="ea-pcard-pill" data-tone="${tone}">${pill}</span>${open}</header>
    <div class="ea-pcard-body eap-lane-body">${rows ? `<ul class="ea-pcard-rows eap-chklist">${rows}</ul>` : ""}${body}${actions ? `<div class="ea-pcard-actions">${actions}</div>` : ""}</div>
  </section>`;
}

/** The web app's card: what it is for and why it is greyed. */
export const lockedCard = ({ id = "", title, text, cls = "", button = "Check portal" }) => portalCard({ id, title, cls, locked: true,
  actions: portalButton({ icon: "search", label: button }),
  body: `<p class="ea-pcard-text">${esc(text)} ${esc(LOCKED_HINT)}</p>` });

export const note = (text, attrs = "") => (text ? `<p class="ea-pcard-text"${attrs ? ` ${attrs}` : ""}>${esc(text)}</p>` : "");

/** Server codes read as a sentence. */
export const plainCode = (code) => {
  const text = String(code || "").replace(/_/g, " ").trim().toLowerCase();
  return text ? text[0].toUpperCase() + text.slice(1) : "";
};

/** What the portal check's codes mean, each as something a person can do about it. */
const BLOCKERS = {
  WORKER_NOT_READY: "Connect the portal browser and sign in.",
  WORKER_STATE: "Connect the portal browser and sign in.",
  WRONG_ORIGIN: "Bring the portal window back to the government portal.",
  WRONG_PATH: "Open the Add Product page in the portal window.",
  PAGE_STATE: "Open the Add Product page in the portal window.",
  PAGE_PROBE_FAILED: "The portal page could not be read. Reload it in the portal window.",
  NOT_ADD_MODE: "The portal window is editing an existing product. Open a fresh Add Product page.",
  STALE_EDIT_STATE: "The portal page still holds an earlier product. Open a fresh Add Product page.",
  SAVEDATA_UNAVAILABLE: "The portal page has not finished loading. Reload it in the portal window.",
  SEARCH_INCOMPLETE: "The app could not check whether the portal already has this product.",
  DUPLICATE_SEARCH: "The app could not check whether the portal already has this product.",
  DUPLICATE_SEARCH_FAILED: "The app could not check whether the portal already has this product.",
  EXACT_ONE: "The portal already has a product with this name.",
  MULTIPLE: "The portal has more than one product with this name.",
  FIELD_GOVERNANCE_INCOMPLETE: "Some product details are not approved yet.",
  REVIEW_STATUS: "The product is not approved yet.",
  APPROVED_COPY: "The approved product copy could not be read.",
  CONTENT: "The product's saved details could not be read.",
  CLASSIFICATION: "The product's classification is missing.",
  PERMISSION_OPTIONS: "The portal's list of permissions could not be read. Reload the page in the portal window.",
  ENTRY_DISABLED: "Product Details entry is switched off in this app.",
};
/** follows from another blocker, so saying it too only adds noise */
const FOLLOWS = { SEARCH_INCOMPLETE: "WRONG_PATH", DUPLICATE_SEARCH: "WRONG_PATH", PAGE_STATE: "WRONG_PATH", CONTENT_HASH_MISSING: "CONTENT", CONTENT_HASH: "CONTENT" };

export function explainBlockers(codes) {
  const keys = (codes || []).map((code) => String((typeof code === "string" ? code : code?.code || code?.reason) || "Blocked").toUpperCase());
  const shown = keys.filter((key) => !(FOLLOWS[key] && keys.includes(FOLLOWS[key])));
  return [...new Set(shown.map((key) => BLOCKERS[key] || `${plainCode(key)}.`))];
}

export const noteList = (title, lines, attrs = "") => lines.length
  ? `<div class="ea-pcard-note"${attrs ? ` ${attrs}` : ""}><strong>${esc(title)}</strong><ul class="ea-pcard-todo">${lines.map((line) => `<li>${esc(line)}</li>`).join("")}</ul></div>`
  : "";

/**
 * Enters several Composition lines one after another, each exactly as its own "Enter" button would.
 * It stops at the first save that is not verified, the first comparison that does not show the line on the portal,
 * or when asked to; nothing is retried.
 *
 * first: the comparison the person confirmed. startLine(id) and compare() are the single-line calls.
 * Returns { entered: [ids], total, preview, reason: "" | "asked" | "changed" | "blocked" | "save" | "check" | "error", failedId, message }.
 */
export async function enterCompositionLines({ first, startLine, compare, stillHere = () => true, stopAsked = () => false, onStep = () => {} }) {
  const ids = (first?.missingSourceLineIds || []).map(Number);
  const out = { entered: [], total: ids.length, preview: first, reason: "", failedId: null, message: "" };
  const stop = (reason, id, message = "") => Object.assign(out, { reason, failedId: id, message });
  for (const id of ids) {
    if (stopAsked()) return stop("asked", id);
    if (!stillHere()) return stop("changed", id);
    const eligible = (out.preview?.executionEligibleSourceLineIds || []).map(Number);
    if (out.preview?.entryEligible !== true || !eligible.includes(id)) return stop("blocked", id);
    onStep(id, out);
    try {
      const result = await startLine(id);
      if (result?.ok !== true) {
        stop("save", id, result?.message || "");
        out.result = result;
        out.preview = await compare();
        return out;
      }
      out.result = result;
      out.preview = await compare();
    } catch (error) {
      return stop("error", id, String(error?.message || error || ""));
    }
    const matched = (out.preview?.matchedSourceLineIds || []).map(Number);
    if (out.preview?.ok !== true || !matched.includes(id)) return stop("check", id, out.preview?.message || "");
    out.entered.push(id);
    onStep(id, out);
  }
  return out;
}
