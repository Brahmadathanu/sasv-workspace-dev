/**
 * The Documents rail tab: the portal files of every licensed product, in two tabs (classical headings, proprietary products),
 * each with its own search and filter drawer, in the Licensed Products table style (cards on narrow screens). A row opens a
 * window (full page on narrow screens) with the classification, the file actions and, for a heading, its products.
 * Every upload goes through the same actions as the product window, so there is one upload path.
 * Dependency-injected (no Supabase import): the grouping helpers and markup are testable offline.
 */
import { docInfo } from "./eaushadhi-documents-ui.js";
import { pill } from "./eaushadhi-programme-dom.js";
import { iconHtml } from "./ui-icons.js";

export const DOCUMENT_REGISTER_RPC = "rpc_eaushadhi_document_register_v1";

const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const STATES = Object.freeze({
  VERIFIED_BYTES: ["success", "Uploaded"],
  REGISTERED_UNVERIFIED: ["warning", "Not checked"],
  BYTES_MISMATCH: ["danger", "Check failed"],
  MISSING: ["warning", "Missing"],
  NOT_REQUIRED: ["neutral", "Not needed"],
});
const chip = (state) => {
  const [tone, label] = STATES[state] || ["neutral", "Unknown"];
  return pill(label, tone);
};

const isClassical = (it) => it.product_class === "CLASSICAL";

/** One row per system + group heading (the heading above the table in the licence booklet). */
export function classicalGroups(items) {
  const map = new Map();
  for (const it of items) {
    if (!isClassical(it)) continue;
    const system = it.system || "Not recorded";
    const group = it.group_name || "No group recorded";
    const key = `${system}|${group}`;
    if (!map.has(key)) map.set(key, { key, system, group, products: [], uploaded: 0 });
    const g = map.get(key);
    g.products.push(it);
    if (it.approved_state === "VERIFIED_BYTES") g.uploaded += 1;
  }
  return [...map.values()].sort((a, b) => a.system.localeCompare(b.system) || a.group.localeCompare(b.group));
}

export function matches(it, term) {
  const t = String(term || "").trim().toLowerCase();
  return !t || String(it.product_id) === t || [it.product_name, it.group_name, it.category_name, it.subcategory_name].some((v) => String(v || "").toLowerCase().includes(t));
}

const svg = (body) => `<svg class="ea-doc-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
const ICONS = {
  open: svg('<path d="M5 12h14M13 6l6 6-6 6"/>'),
  upload: svg('<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>'),
  replace: svg('<path d="M20 11a8 8 0 0 0-14-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4l2-2M20 20v-5h-5"/>'),
  view: svg('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>'),
  check: svg('<polyline points="20 6 9 17 4 12"/>'),
  link: svg('<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/>'),
};
const INFO = "Every product needs a product copy: a classical heading shares one, uploaded on its row. Proprietary products have their own, plus a stability report. Approved or submitted products keep the file they have.";

const openButton = (it) => `<button type="button" class="eap-btn eap-btn--secondary eap-btn--sm ea-docs-btn" data-open-product="${esc(it.product_id)}" data-open-tab="evidence" title="Open product" aria-label="Open documents of ${esc(it.product_name)}">${ICONS.open}</button>`;

const hasCopy = (it) => it.approved_state === "VERIFIED_BYTES";
const hasReport = (it) => it.report_state === "VERIFIED_BYTES" || it.report_state === "NOT_REQUIRED";
export const incomplete = (it) => !hasCopy(it) || !hasReport(it);

/**
 * One heading's standing and what can be done from its row. `shared` is false until the server reports headings; then the row
 * offers exactly the actions that can work: upload/replace (some product is open), check, view, use heading copy.
 */
export function headingStatus(g) {
  const shared = g.products.some((it) => it.shared_heading);
  const open = g.products.filter((it) => !it.copy_locked);
  const latest = g.products.find((it) => it.heading_latest_state)?.heading_latest_state || null;
  const holder = g.products.find((it) => it.has_heading_latest);
  const waiting = g.products.filter((it) => it.heading_has_copy && !it.has_heading_latest && !it.copy_locked).length;
  const done = g.uploaded === g.products.length;
  let kind = done ? "uploaded" : g.uploaded ? "partly" : "missing";
  if (shared && latest === "REGISTERED_UNVERIFIED") kind = "unchecked";
  if (shared && latest === "BYTES_MISMATCH") kind = "failed";
  const [tone, label] = { uploaded: ["success", "Uploaded"], partly: ["warning", "Partly uploaded"], missing: ["warning", "Missing"], unchecked: ["warning", "Not checked"], failed: ["danger", "Check failed"] }[kind];
  return {
    shared, kind, tone, label, waiting,
    heading: g.products[0]?.shared_heading || "",
    anchor: open[0]?.product_id ?? null,
    viewFrom: holder?.product_id ?? null,
    canCheck: shared && latest === "REGISTERED_UNVERIFIED" && open.length > 0,
    canUpload: shared && open.length > 0,
    hasFile: Boolean(holder) || g.products.some((it) => it.heading_has_copy),
  };
}

const actionButton = (act, icon, label, data) => `<button type="button" class="eap-btn eap-btn--secondary eap-btn--sm ea-docs-btn" data-docreg-act="${act}" ${data} title="${esc(label)}" aria-label="${esc(label)}">${ICONS[icon]}<span class="ea-docs-btn-label">${esc(label)}</span></button>`;

function headingActions(s, { canWrite, busy }) {
  if (!s.shared) return "";
  const off = busy ? " disabled" : "";
  const out = [];
  if (s.viewFrom !== null) out.push(actionButton("view", "view", "View", `data-product="${esc(s.viewFrom)}"`));
  if (canWrite && s.canCheck) out.push(actionButton("check", "check", "Check file", `data-product="${esc(s.anchor)}"${off}`));
  if (canWrite && s.waiting) out.push(actionButton("apply", "link", `Use heading copy (${s.waiting})`, `data-heading="${esc(s.heading)}"${off}`));
  if (canWrite && s.canUpload) out.push(actionButton("upload", s.hasFile ? "replace" : "upload", s.hasFile ? "Replace copy" : "Upload copy", `data-product="${esc(s.anchor)}"${off}`));
  return out.join("");
}

/** The actions that can work on one of a proprietary product's own files. */
function fileActions(it, kind, { canWrite, busy }) {
  const state = kind === "copy" ? it.approved_state : it.report_state;
  if (state === "NOT_REQUIRED") return "";
  const data = `data-product="${esc(it.product_id)}"`;
  const off = busy ? " disabled" : "";
  const has = state !== "MISSING";
  const out = [];
  if (has) out.push(actionButton(`${kind}-view`, "view", "View", data));
  if (canWrite && state === "REGISTERED_UNVERIFIED") out.push(actionButton(`${kind}-check`, "check", "Check file", data + off));
  if (canWrite) out.push(actionButton(`${kind}-upload`, has ? "replace" : "upload", has ? "Replace" : "Upload", data + off));
  return out.join("");
}

/** An approved product may still hold the copy from before the heading's file was replaced. */
const copyChip = (it) => (it.shared_heading && it.heading_has_copy && !it.has_heading_latest && it.approved_state === "VERIFIED_BYTES"
  ? pill("Earlier copy", "neutral") : chip(it.approved_state));

const TABLE_NAMES = { classical: "Classical headings", proprietary: "Proprietary products", members: "Products under this group" };
const table = (name, head, rows) => `<div class="eap-table-scroll eap-table-scroll--list"><table class="eap-table eap-table--products ea-docs-table ea-docs-table--${name}" aria-label="${TABLE_NAMES[name]}"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;

const inView = (it, view) => isClassical(it) === (view === "classical");
export const emptyFilters = () => ({ copy: "", report: "", category: "", subcategory: "", group: "" });
const CLASS_FIELDS = [["category", "category_name", "Category"], ["subcategory", "subcategory_name", "Sub-category"], ["group", "group_name", "Product Group"]];
const classMatches = (it, filters) => CLASS_FIELDS.every(([key, field]) => !filters[key] || String(it[field] ?? "").trim() === filters[key]);

const STATUS_OF = { missing: "MISSING", uploaded: "VERIFIED_BYTES", unchecked: "REGISTERED_UNVERIFIED", failed: "BYTES_MISMATCH", not_needed: "NOT_REQUIRED" };
const fileMatches = (state, want) => !want || (want === "incomplete" ? state !== "VERIFIED_BYTES" && state !== "NOT_REQUIRED" : state === STATUS_OF[want]);

/** What a tab lists after its search and filters: classical headings (with the products shown inside) or proprietary products. */
export function listRows(items, view, search = "", filters = emptyFilters()) {
  const own = items.filter((it) => inView(it, view));
  if (view !== "classical") {
    const rows = own.filter((it) => matches(it, search) && fileMatches(it.approved_state, filters.copy) && fileMatches(it.report_state, filters.report) && classMatches(it, filters));
    return { rows, total: own.length };
  }
  const all = classicalGroups(own);
  const rows = [];
  for (const g of all) {
    const status = headingStatus(g);
    if (!g.products.some((it) => classMatches(it, filters))) continue;
    if (filters.copy && !(filters.copy === "incomplete" ? status.kind !== "uploaded" : status.kind === filters.copy)) continue;
    const products = g.products.filter((it) => matches(it, search));
    if (products.length) rows.push({ g, status, products });
  }
  return { rows, total: all.length };
}

/** Category and Sub-category as Licensed Products shows them; a heading whose products differ names each value. */
const classText = (rows, field) => esc([...new Set(rows.map((r) => String(r?.[field] ?? "").trim()).filter(Boolean))].join(", ") || "\u2014");
const nameButton = (key, text) => `<button type="button" class="ea-docs-name" data-docreg-open="${esc(key)}" aria-haspopup="dialog"><span class="eap-product-name">${esc(text)}</span></button>`;
const fact = (label, value) => `<td class="ea-docs-fact" data-label="${label}">${value}</td>`;

function classicalRow({ g, status }) {
  return `<tr class="eap-row" data-tone="${status.tone}" data-docreg-open="${esc(g.key)}">
    <th scope="row" data-label="Product">${nameButton(g.key, g.group)}</th>
    ${fact("Category", classText(g.products, "category_name"))}${fact("Sub-category", classText(g.products, "subcategory_name"))}${fact("With copy", `${g.uploaded} of ${g.products.length}`)}
    <td class="ea-docs-status" data-label="Approved copy">${pill(status.label, status.tone)}</td>
  </tr>`;
}

function proprietaryRow(it) {
  return `<tr class="eap-row" data-tone="${incomplete(it) ? "warning" : "success"}" data-docreg-open="${esc(it.product_id)}">
    <td class="eap-col-id" data-label="ID"><span class="eap-id">${esc(it.product_id)}</span></td>
    <th scope="row" data-label="Product">${nameButton(it.product_id, it.product_name)}</th>
    ${fact("Product Group", esc(it.group_name || "\u2014"))}${fact("Category", classText([it], "category_name"))}${fact("Sub-category", classText([it], "subcategory_name"))}
    <td class="ea-docs-file" data-label="Product Copy">${chip(it.approved_state)}</td>
    <td class="ea-docs-file" data-label="Stability Report">${chip(it.report_state)}</td>
  </tr>`;
}

export function registerListHtml(items, { view = "classical", search = "", filters = emptyFilters() } = {}) {
  const { rows } = listRows(items, view, search, filters);
  if (!rows.length) {
    const other = view === "classical" ? "proprietary" : "classical";
    const there = search.trim() ? listRows(items, other, search).rows.length : 0;
    const link = there ? ` <button type="button" class="eap-btn eap-btn--secondary eap-btn--sm" data-docreg-view="${other}">${there} in ${other === "classical" ? "Classical" : "Proprietary"}</button>` : "";
    return `<div class="eap-empty"><p>Nothing matches here.${link}</p></div>`;
  }
  if (view === "classical") {
    return table("classical", `<th scope="col">Product Group</th><th scope="col">Category</th><th scope="col">Sub-category</th><th scope="col">With copy</th><th scope="col">Approved copy</th>`, rows.map(classicalRow).join(""));
  }
  return table("proprietary", `<th scope="col" class="eap-col-id">ID</th><th scope="col">Product</th><th scope="col">Product Group</th><th scope="col">Category</th><th scope="col">Sub-category</th><th scope="col">Product Copy</th><th scope="col">Stability Report</th>`, rows.map(proprietaryRow).join(""));
}

const detailStrip = (parts) => `<p class="ea-docs-strip">${parts.map((part) => `<span>${part}</span>`).join("")}</p>`;
const fileBlock = (title, status, actions, note = "") => `<section class="ea-docs-block"><div class="ea-docs-block-head"><h4>${title}</h4>${status}<span class="ea-docs-actions">${actions}</span></div>${note ? `<p class="eap-muted">${note}</p>` : ""}</section>`;

/** The window of one row: `key` is a heading key (classical) or a product ID. Null when the row no longer exists. */
export function detailHtml(items, { view = "classical", key, canWrite = false, busy = false } = {}) {
  let title; let strip; let body;
  if (view === "classical") {
    const g = classicalGroups(items).find((x) => x.key === key);
    if (!g) return null;
    const status = headingStatus(g);
    const kept = g.products.filter((it) => it.copy_locked).length;
    const count = `${g.products.length} product${g.products.length === 1 ? "" : "s"}`;
    title = g.group;
    const note = status.shared ? `One file serves ${count}.${status.kind === "unchecked" ? " They receive it once it passes the file check." : ""}${kept ? ` ${kept} approved or submitted keep the file they have.` : ""}` : "";
    strip = detailStrip([classText(g.products, "category_name"), classText(g.products, "subcategory_name"), `With copy ${g.uploaded}/${g.products.length}`]);
    body = fileBlock("Approved copy", pill(status.label, status.tone), headingActions(status, { canWrite, busy }), note)
      + table("members", `<th scope="col" class="eap-col-id">ID</th><th scope="col">Product</th><th scope="col">Approved copy</th><th scope="col" class="ea-docs-end"><span class="eap-sr-only">Open</span></th>`,
        g.products.map((it) => `<tr class="eap-row" data-tone="${(STATES[it.approved_state] || ["neutral"])[0]}">
          <td class="eap-col-id" data-label="ID"><span class="eap-id">${esc(it.product_id)}</span></td>
          <th scope="row" data-label="Product"><span class="eap-product-name">${esc(it.product_name)}</span></th>
          <td class="ea-docs-status">${copyChip(it)}</td>
          <td class="ea-docs-end">${openButton(it)}</td>
        </tr>`).join(""));
  } else {
    const it = items.find((x) => String(x.product_id) === String(key) && !isClassical(x));
    if (!it) return null;
    title = it.product_name;
    strip = detailStrip([`#${esc(it.product_id)}`, classText([it], "category_name"), classText([it], "subcategory_name"), esc(it.group_name || "\u2014")]);
    body = fileBlock("Product Copy", copyChip(it), fileActions(it, "copy", { canWrite, busy }))
      + fileBlock("Stability Report", chip(it.report_state), fileActions(it, "report", { canWrite, busy }))
      + `<div class="ea-docs-foot"><button type="button" class="eap-btn eap-btn--secondary eap-btn--sm" data-open-product="${esc(it.product_id)}" data-open-tab="evidence">${ICONS.open} Open product</button></div>`;
  }
  return `<div class="ea-docs-window" role="dialog" aria-modal="true" aria-labelledby="eaDocRegWindowTitle">
    <header class="ea-docs-window-head"><div class="ea-docs-window-title"><h3 id="eaDocRegWindowTitle">${esc(title)}</h3>${strip}</div><button type="button" class="eap-icon-btn" data-docreg-window-close aria-label="Close" title="Close">\u2715</button></header>
    <div class="ea-docs-window-body">${body}</div>
  </div>`;
}

const TABS = [["classical", "Classical headings"], ["proprietary", "Proprietary products"]];
const COPY_OPTIONS = {
  classical: [["incomplete", "Anything missing"], ["missing", "Missing"], ["partly", "Partly uploaded"], ["uploaded", "Uploaded"], ["unchecked", "Not checked"], ["failed", "Check failed"]],
  proprietary: [["incomplete", "Anything missing"], ["missing", "Missing"], ["uploaded", "Uploaded"], ["unchecked", "Not checked"], ["failed", "Check failed"]],
};
const REPORT_OPTIONS = [...COPY_OPTIONS.proprietary, ["not_needed", "Not needed"]];
const FILTER_LABELS = { copy: "Copy", report: "Report", ...Object.fromEntries(CLASS_FIELDS.map(([key, , label]) => [key, label])) };

export function createDocumentRegisterUi({ rpc, actions = null, classify = null }) {
  const tabState = () => ({ search: "", filters: emptyFilters() });
  const S = { status: "idle", busy: false, items: [], view: "classical", tabs: { classical: tabState(), proprietary: tabState() }, key: null, panel: false, request: 0 };
  let root = null;
  const $ = (id) => root?.querySelector(`#${id}`);
  const tab = () => S.tabs[S.view];
  const optionText = (key, value) => (key === "copy" || key === "report" ? REPORT_OPTIONS.concat(COPY_OPTIONS.classical).find(([v]) => v === value)?.[1] : value);

  function paintList() {
    const list = $("eaDocRegList");
    if (!list) return;
    const ready = S.status === "ready";
    const scroll = list.querySelector(".eap-table-scroll")?.scrollTop || 0;
    if (ready) list.innerHTML = registerListHtml(S.items, { view: S.view, ...tab() });
    else if (S.status === "missing") list.innerHTML = `<div class="eap-empty"><p>This list needs a database addition that has not been applied yet.</p></div>`;
    else if (S.status === "error") list.innerHTML = `<div class="eap-empty"><p>The list could not be loaded. <button type="button" class="eap-btn eap-btn--secondary eap-btn--sm" data-docreg-reload>Try again</button></p></div>`;
    else list.innerHTML = `<div class="eap-empty"><p class="eap-muted" role="status">Loading documents\u2026</p></div>`;
    const table_ = list.querySelector(".eap-table-scroll");
    if (table_ && scroll) table_.scrollTop = scroll;
    const found = ready ? listRows(S.items, S.view, tab().search, tab().filters) : null;
    $("eaDocRegCount").textContent = found ? `${found.rows.length} of ${found.total}` : "";
    const active = Object.entries(tab().filters).filter(([, v]) => v);
    const badge = $("eaDocRegFilterCount");
    badge.hidden = !active.length;
    badge.textContent = String(active.length);
    $("eaDocRegChips").innerHTML = active.map(([k, v]) => `<button type="button" class="eap-chip" data-docreg-clear="${k}" aria-label="Remove filter: ${esc(FILTER_LABELS[k])}">${esc(FILTER_LABELS[k])}: ${esc(optionText(k, v))} <span aria-hidden="true">\u2715</span></button>`).join("");
    paintWindow();
  }

  /** The open row's window follows the list: it is redrawn after every reload and action, keeping its scroll and focus. */
  function paintWindow() {
    const layer = $("eaDocRegWindow");
    if (!layer || S.key === null || S.status !== "ready") return;
    const html = detailHtml(S.items, { view: S.view, key: S.key, busy: S.busy, canWrite: actions?.canWrite() === true });
    if (!html) { closeWindow(); return; }
    const scroll = layer.querySelector(".ea-docs-window-body")?.scrollTop || 0;
    const focused = layer.contains(document.activeElement) ? document.activeElement.dataset.docregAct : null;
    layer.innerHTML = html;
    layer.hidden = false;
    layer.querySelector(".ea-docs-window-body").scrollTop = scroll;
    if (focused !== null && !S.busy) (layer.querySelector(`[data-docreg-act="${focused}"]`) || layer.querySelector("[data-docreg-window-close]"))?.focus({ preventScroll: true });
  }

  /** Escape and Tab while a row's window is open. A confirm window on top of it handles its own keys. */
  function onWindowKey(event) {
    const layer = $("eaDocRegWindow");
    if (S.key === null || !layer?.isConnected) return;
    if (document.activeElement !== document.body && !layer.contains(document.activeElement)) return;
    if (event.key === "Escape") { event.stopPropagation(); closeWindow(); return; }
    if (event.key !== "Tab") return;
    const stops = [...layer.querySelectorAll("button:not([disabled])")];
    if (!stops.length) return;
    const edge = event.shiftKey ? stops[0] : stops[stops.length - 1];
    if (document.activeElement === edge || document.activeElement === document.body) { event.preventDefault(); (event.shiftKey ? stops[stops.length - 1] : stops[0]).focus(); }
  }

  function openWindow(key) {
    closePanel(false);
    S.key = key;
    document.addEventListener("keydown", onWindowKey);
    paintWindow();
    $("eaDocRegWindow").querySelector("[data-docreg-window-close]")?.focus({ preventScroll: true });
  }

  function closeWindow(restore = true) {
    const layer = $("eaDocRegWindow");
    const key = S.key;
    S.key = null;
    document.removeEventListener("keydown", onWindowKey);
    if (!layer) return;
    layer.hidden = true;
    layer.innerHTML = "";
    if (restore && key !== null) [...root.querySelectorAll("button[data-docreg-open]")].find((b) => b.dataset.docregOpen === String(key))?.focus({ preventScroll: true });
  }

  /** The tab's own controls: which tab is on, its search text, and the drawer closed. */
  function paintTabs() {
    for (const b of root.querySelectorAll("[role=tab]")) {
      const on = b.dataset.docregView === S.view;
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on ? 0 : -1;
    }
    $("eaDocRegTab").value = S.view;
    $("eaDocRegSearch").value = tab().search;
    $("eaDocRegSearch").placeholder = S.view === "classical" ? "Search group or product" : "Search name or ID";
    closePanel(false);
    closeWindow(false);
    paintList();
  }

  function panelHtml() {
    const f = tab().filters;
    const own = S.items.filter((it) => inView(it, S.view));
    const values = (key) => [...new Set(own.map((it) => String(it[key] ?? "").trim()).filter(Boolean))].sort().map((v) => [v, v]);
    const sel = (key, label, options) => `<label class="eap-field"><span>${esc(label)}</span><select class="eap-control" data-docreg-filter="${key}"><option value="">Any</option>${options.map(([v, t]) => `<option value="${esc(v)}"${f[key] === v ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
    const files = S.view === "classical" ? sel("copy", "Approved copy", COPY_OPTIONS.classical) : sel("copy", "Product Copy", COPY_OPTIONS.proprietary) + sel("report", "Stability Report", REPORT_OPTIONS);
    const product = CLASS_FIELDS.map(([key, field, label]) => sel(key, label, values(field))).join("");
    return `<div class="eap-filter-inner"><div class="eap-filter-head"><span class="eap-filter-title" id="eaDocRegFilterTitle">Filters</span><button type="button" class="eap-icon-btn" data-docreg-close aria-label="Close filters" title="Close">\u2715</button></div>
      <div class="eap-fsec"><div class="eap-fsec-title">Files</div><div class="eap-fgrid">${files}</div></div>
      <div class="eap-fsec"><div class="eap-fsec-title">Product</div><div class="eap-fgrid">${product}</div></div>
      <div class="eap-filter-foot"><button type="button" class="eap-btn eap-btn--quiet" data-docreg-clear="all">Clear all</button></div></div>`;
  }

  function openPanel() {
    const panel = $("eaDocRegFilters");
    panel.innerHTML = panelHtml();
    panel.hidden = false;
    panel.classList.toggle("is-sheet", window.matchMedia("(max-width: 640px)").matches);
    S.panel = true;
    $("eaDocRegFilterBtn").setAttribute("aria-expanded", "true");
    panel.querySelector("select")?.focus({ preventScroll: true });
  }

  function closePanel(restore = true) {
    const panel = $("eaDocRegFilters");
    if (!panel || panel.hidden) return;
    panel.hidden = true;
    S.panel = false;
    $("eaDocRegFilterBtn").setAttribute("aria-expanded", "false");
    if (restore) $("eaDocRegFilterBtn").focus({ preventScroll: true });
  }

  async function load() {
    const request = ++S.request;
    if (S.status !== "ready") S.status = "loading";
    paintList();
    // the list still shows without the classification if that read fails
    const [{ data, error }, rows] = await Promise.all([rpc(DOCUMENT_REGISTER_RPC), Promise.resolve(classify?.()).catch(() => null)]);
    if (request !== S.request) return;
    if (error) S.status = /PGRST202|42883|could not find the function/i.test(`${error.code} ${error.message}`) ? "missing" : "error";
    else {
      const byId = new Map((rows || []).map((r) => [Number(r.product_id), r]));
      S.items = (Array.isArray(data?.items) ? data.items : []).map((it) => {
        const r = byId.get(Number(it.product_id));
        return r ? { ...it, category_name: r.category_name, subcategory_name: r.subcategory_name } : it;
      });
      S.status = "ready";
    }
    paintList();
  }

  /** Run one document action, then read the list again. */
  async function act(run) {
    S.busy = true;
    paintList();
    const last = document.activeElement?.dataset?.docregAct;
    try { await run(); } finally {
      S.busy = false;
      await load();
      // the button that started this was redrawn: put the keyboard back in the window
      const layer = $("eaDocRegWindow");
      if (S.key !== null && layer && !layer.contains(document.activeElement)) (layer.querySelector(`[data-docreg-act="${last}"]`) || layer.querySelector("[data-docreg-window-close]"))?.focus({ preventScroll: true });
    }
  }

  function pickFile(run) {
    const input = $("eaDocRegFile");
    input.value = "";
    input.onchange = () => { const file = input.files?.[0]; if (file) void act(() => run(file)); };
    input.click();
  }

  function runAction(b) {
    if (!actions || S.busy) return;
    const kind = b.dataset.docregAct;
    const productId = Number(b.dataset.product);
    const name = S.items.find((it) => it.product_id === productId)?.product_name || `Product ${productId}`;
    if (kind === "view" || kind === "copy-view") void actions.view(productId);
    else if (kind === "report-view") void actions.viewReport(productId);
    else if (kind === "check" || kind === "copy-check") void act(() => actions.check(productId));
    else if (kind === "report-check") void act(() => actions.checkReport(productId));
    else if (kind === "apply") void act(() => actions.apply(b.dataset.heading));
    else if (kind === "upload") pickFile((file) => actions.upload(productId, file));
    else if (kind === "copy-upload") pickFile((file) => actions.uploadOwn(productId, file, name));
    else if (kind === "report-upload") pickFile((file) => actions.uploadReport(productId, file, name));
  }

  function onClick(event) {
    const b = event.target.closest("button");
    // a click outside the open drawer closes it
    if (S.panel && !event.target.closest("#eaDocRegFilters") && b?.id !== "eaDocRegFilterBtn") closePanel(false);
    if (event.target.id === "eaDocRegWindow") { closeWindow(); return; }
    // the whole row (card) opens its window; the name in it is the keyboard way in
    const opener = event.target.closest("[data-docreg-open]");
    if (opener) { openWindow(opener.dataset.docregOpen); return; }
    if (!b) return;
    if (b.dataset.openProduct) setTimeout(() => closeWindow(false), 0); // the page opens the product; close once it has seen the click
    else if (b.hasAttribute("data-docreg-window-close")) closeWindow();
    else if (b.dataset.docregAct) runAction(b);
    else if (b.dataset.docregView) { S.view = b.dataset.docregView; paintTabs(); }
    else if (b.id === "eaDocRegFilterBtn") { if (S.panel) closePanel(); else openPanel(); }
    else if (b.hasAttribute("data-docreg-close")) closePanel();
    else if (b.dataset.docregClear) {
      const key = b.dataset.docregClear;
      tab().filters = key === "all" ? emptyFilters() : { ...tab().filters, [key]: "" };
      if (S.panel) $("eaDocRegFilters").innerHTML = panelHtml();
      paintList();
    } else if (b.hasAttribute("data-docreg-reload")) void load();
  }

  function onChange(event) {
    const t = event.target;
    if (t.id === "eaDocRegTab") { S.view = t.value; paintTabs(); }
    else if (t.dataset.docregFilter) { tab().filters = { ...tab().filters, [t.dataset.docregFilter]: t.value }; paintList(); }
  }

  function onKeydown(event) {
    if (event.key === "Escape" && S.panel) { event.stopPropagation(); closePanel(); return; }
    if (event.target.getAttribute?.("role") === "tab" && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      S.view = S.view === "classical" ? "proprietary" : "classical";
      paintTabs();
      root.querySelector('[role=tab][aria-selected="true"]').focus();
    }
  }

  return {
    /** Draw the tab inside `container` and read the current list. */
    mount(container) {
      container.innerHTML = `<div class="eap-view eap-view--list ea-docs" data-view="documents">
        <h2 id="eapViewTitle" class="visually-hidden">Documents</h2>
        <div class="ea-docs-tabs" role="tablist" aria-label="Which products">${TABS.map(([v, label]) => `<button type="button" role="tab" data-docreg-view="${v}" aria-controls="eaDocRegList">${label}</button>`).join("")}</div>
        <select id="eaDocRegTab" class="sasv-control ea-docs-tabselect" aria-label="Which products">${TABS.map(([v, label]) => `<option value="${v}">${label}</option>`).join("")}</select>
        <div class="eap-toolbar" role="search">
          <button type="button" class="eap-filter-btn" id="eaDocRegFilterBtn" aria-haspopup="dialog" aria-expanded="false" aria-controls="eaDocRegFilters" aria-label="Filters" title="Filters">${iconHtml("filter", 16)}<span class="eap-count" id="eaDocRegFilterCount" hidden></span></button>
          <div class="eap-search">${iconHtml("search", 16)}<input id="eaDocRegSearch" type="search" inputmode="search" autocomplete="off" aria-label="Search" /><span id="eaDocRegCount" class="eap-searchcount" role="status" aria-live="polite"></span></div>
          ${docInfo("Documents", INFO)}
          <div id="eaDocRegFilters" class="eap-filter-panel" role="dialog" aria-labelledby="eaDocRegFilterTitle" tabindex="-1" hidden></div>
        </div>
        <div id="eaDocRegChips" class="eap-chips" aria-label="Active filters"></div>
        <div class="eap-list-card"><div class="eap-list-body" id="eaDocRegList" role="tabpanel"></div></div>
        <div id="eaDocRegWindow" class="ea-docs-layer" hidden></div>
        <input id="eaDocRegFile" type="file" accept="application/pdf,.pdf" hidden />
      </div>`;
      root = container.querySelector(".ea-docs");
      root.addEventListener("click", onClick);
      root.addEventListener("change", onChange);
      root.addEventListener("keydown", onKeydown);
      const search = $("eaDocRegSearch");
      search.addEventListener("input", () => { tab().search = search.value; paintList(); });
      paintTabs();
      return load();
    },
    refresh: () => load(),
    reset() { closeWindow(false); S.status = "idle"; S.items = []; S.tabs = { classical: tabState(), proprietary: tabState() }; S.request += 1; },
  };
}
