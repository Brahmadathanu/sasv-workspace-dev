/**
 * The Documents rail tab: which of the two portal files each licensed product still needs.
 * It only reads. A file is added on the product's own Documents tab, so there is one upload path.
 * Dependency-injected (no Supabase import): the grouping helpers and markup are testable offline.
 */
export const DOCUMENT_REGISTER_RPC = "rpc_eaushadhi_document_register_v1";

const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const STATES = Object.freeze({
  VERIFIED_BYTES: ["green", "Uploaded"],
  REGISTERED_UNVERIFIED: ["amber", "Not checked"],
  BYTES_MISMATCH: ["red", "Check failed"],
  MISSING: ["amber", "Missing"],
  NOT_REQUIRED: ["gray", "Not needed"],
});
const chip = (state) => {
  const [tone, label] = STATES[state] || ["gray", "Unknown"];
  return `<span class="status-chip ${tone}">${label}</span>`;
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
  return !t || String(it.product_id) === t || [it.product_name, it.group_name, it.system].some((v) => String(v || "").toLowerCase().includes(t));
}

const openButton = (it) => `<button type="button" class="eap-btn eap-btn--secondary eap-btn--sm" data-open-product="${esc(it.product_id)}" data-open-tab="evidence" aria-label="Open documents of ${esc(it.product_name)}">Open</button>`;

function productTable(rows, { report }) {
  return `<div class="eap-table-scroll"><table class="eap-table eap-table--stack ea-docreg-table"><thead><tr><th scope="col">Product</th><th scope="col">Approved copy</th>${report ? `<th scope="col">Stability report</th>` : ""}<th scope="col"><span class="eap-sr-only">Open</span></th></tr></thead><tbody>${rows
    .map((it) => `<tr><th scope="row" data-label="Product"><span class="eap-product-name">${esc(it.product_name)}</span><span class="eap-sub">ID ${esc(it.product_id)}${report && it.system ? ` \u00b7 ${esc(it.system)}` : ""}</span></th><td data-label="Approved copy">${chip(it.approved_state)}</td>${report ? `<td data-label="Stability report">${chip(it.report_state)}</td>` : ""}<td>${openButton(it)}</td></tr>`)
    .join("")}</tbody></table></div>`;
}

export function registerListHtml(items, { view = "classical", search = "", open = new Set() } = {}) {
  if (view === "proprietary") {
    const rows = items.filter((it) => !isClassical(it) && matches(it, search));
    return rows.length ? productTable(rows, { report: true }) : `<p class="eap-muted">No product matches.</p>`;
  }
  const groups = classicalGroups(items).filter((g) => g.products.some((it) => matches(it, search)));
  if (!groups.length) return `<p class="eap-muted">No heading matches.</p>`;
  return groups
    .map((g) => {
      const isOpen = open.has(g.key);
      const done = g.uploaded === g.products.length;
      return `<section class="ea-docreg-group">
        <button type="button" class="ea-docreg-head" data-docreg-group="${esc(g.key)}" aria-expanded="${isOpen}">
          <span class="ea-docreg-caret" aria-hidden="true">${isOpen ? "\u25be" : "\u25b8"}</span>
          <span class="ea-docreg-title">${esc(g.group)}<span class="eap-sub">${esc(g.system)} \u00b7 ${g.products.length} product${g.products.length === 1 ? "" : "s"}</span></span>
          <span class="status-chip ${done ? "green" : "amber"}">${done ? "Uploaded" : g.uploaded ? `${g.uploaded} of ${g.products.length} uploaded` : "Missing"}</span>
        </button>
        ${isOpen ? productTable(g.products.filter((it) => matches(it, search)), { report: false }) : ""}
      </section>`;
    })
    .join("");
}

export function createDocumentRegisterUi({ rpc }) {
  const S = { status: "idle", items: [], view: "classical", search: "", open: new Set(), request: 0 };
  let root = null;

  function paintList() {
    const list = root?.querySelector("#eaDocRegList");
    if (!list) return;
    if (S.status === "ready") list.innerHTML = registerListHtml(S.items, S);
    else if (S.status === "missing") list.innerHTML = `<p class="eap-muted">This list needs a database addition that has not been applied yet.</p>`;
    else if (S.status === "error") list.innerHTML = `<p class="eap-muted">The list could not be loaded. <button type="button" class="eap-btn eap-btn--secondary eap-btn--sm" data-docreg-reload>Try again</button></p>`;
    else list.innerHTML = `<p class="eap-muted" role="status">Loading documents\u2026</p>`;
    const count = (classical) => (S.status === "ready" ? ` (${classical ? classicalGroups(S.items).length : S.items.filter((it) => !isClassical(it)).length})` : "");
    for (const b of root.querySelectorAll("[data-docreg-view]")) {
      const classical = b.dataset.docregView === "classical";
      b.setAttribute("aria-pressed", String(b.dataset.docregView === S.view));
      b.textContent = `${classical ? "Classical headings" : "Proprietary products"}${count(classical)}`;
    }
  }

  async function load() {
    const request = ++S.request;
    if (S.status !== "ready") S.status = "loading";
    paintList();
    const { data, error } = await rpc(DOCUMENT_REGISTER_RPC);
    if (request !== S.request) return;
    if (error) S.status = /PGRST202|42883|could not find the function/i.test(`${error.code} ${error.message}`) ? "missing" : "error";
    else { S.items = Array.isArray(data?.items) ? data.items : []; S.status = "ready"; }
    paintList();
  }

  function onClick(event) {
    const b = event.target.closest("button");
    if (!b) return;
    if (b.dataset.docregView) { S.view = b.dataset.docregView; paintList(); }
    else if (b.dataset.docregGroup) {
      const key = b.dataset.docregGroup;
      if (!S.open.delete(key)) S.open.add(key);
      paintList();
      [...root.querySelectorAll("[data-docreg-group]")].find((el) => el.dataset.docregGroup === key)?.focus({ preventScroll: true });
    } else if (b.hasAttribute("data-docreg-reload")) void load();
  }

  return {
    /** Draw the tab inside `container` and read the current list. */
    mount(container) {
      container.innerHTML = `<div class="eap-view ea-docreg" data-view="documents">
        <h2 id="eapViewTitle" class="visually-hidden">Documents</h2>
        <div class="ea-docreg-bar">
          <div class="ea-docreg-switch" role="group" aria-label="Which products"><button type="button" class="eap-btn eap-btn--secondary eap-btn--sm" data-docreg-view="classical"></button><button type="button" class="eap-btn eap-btn--secondary eap-btn--sm" data-docreg-view="proprietary"></button></div>
          <input id="eaDocRegSearch" type="search" class="sasv-control" placeholder="Search name, ID or heading" aria-label="Search name, ID or heading" />
        </div>
        <div id="eaDocRegList" aria-live="polite"></div>
      </div>`;
      root = container.querySelector(".ea-docreg");
      root.addEventListener("click", onClick);
      const search = root.querySelector("#eaDocRegSearch");
      search.value = S.search;
      search.addEventListener("input", () => { S.search = search.value; paintList(); });
      return load();
    },
    refresh: () => load(),
    reset() { S.status = "idle"; S.items = []; S.open.clear(); S.search = ""; S.request += 1; },
  };
}
