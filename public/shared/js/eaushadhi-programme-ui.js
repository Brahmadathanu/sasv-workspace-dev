/**
 * e-Aushadhi programme shell: primary navigation (EI R8 rail / icon rail + drawer / phone sheet), Overview, Licensed
 * Products (server paging, filters, explicit-selection bulk preparation), Review lanes, Outstanding Requirements,
 * Activity, the quick product status dialog, and the workspace integration (server status, documents, history).
 *
 * Everything shown is read from the deployed server projection through eaushadhi-programme-api.js. No completion
 * predicate, hash or percentage is recomputed here, and no portal action is initiated from this file.
 */
import { supabase } from "./supabaseClient.js";
import { iconHtml } from "./ui-icons.js";
import {
  OVERALL_STATUSES,
  STALE,
  createLatestRunner,
  createProgrammeApi,
  issueReference,
} from "./eaushadhi-programme-api.js";
import * as M from "./eaushadhi-programme-model.js";
import { announce, badge, pill, esc, layerDepth, openDialog, pushLayer, removeLayer, skeletonRows, wireLayerKeys } from "./eaushadhi-programme-dom.js";
import * as W from "./eaushadhi-programme-workspace.js";
import { emptyWorklistStatus, readServerStatusMap, rowAuthority, rowNote } from "./eaushadhi-programme-worklist.js";
import { onReviewWrite } from "./eaushadhi-review-api.js";
import { docInfo } from "./eaushadhi-documents-ui.js";
import { createDocumentRegisterUi } from "./eaushadhi-documents-register.js";

export const NAV_ITEMS = Object.freeze([
  { id: "overview", label: "Overview", icon: "chart", kind: "programme" },
  { id: "products", label: "Licensed Products", icon: "package", kind: "programme" },
  { id: "documents", label: "Documents", icon: "document", kind: "programme" },
  { id: "terminology", label: "Reference Books", short: "Books", icon: "layers", kind: "terminology" },
  { id: "diseases", label: "Diseases & Actions", short: "Diseases", icon: "flask", kind: "rail-list", surface: "disease-map" },
  { id: "productlist", label: "Product List", icon: "database", kind: "rail-list", surface: "product-list" },
  { id: "portal", label: "Portal Worklist", icon: "factory", kind: "worklist", parent: "products" },
  { id: "outstanding", label: "Outstanding Requirements", short: "Outstanding", icon: "alert-triangle", kind: "programme", parent: "products", tab: "By requirement" },
  { id: "activity", label: "Activity", icon: "activity", kind: "programme" },
]);

/** The left rail lists top-level sections only. Review and By requirement are views of Licensed Products (shown as tabs there);
 *  the retired legacy Portal Worklist has no rail entry. */
const RAIL_ITEMS = Object.freeze(NAV_ITEMS.filter((n) => !n.parent));

const LIST_PAGE_SIZE = 50; // rows fetched per scroll step (the server allows up to 200)
const SEARCH_DEBOUNCE_MS = 300;

function makeApi() {
  return createProgrammeApi({
    rpc: (name, args, opts) => {
      const q = args === undefined ? supabase.rpc(name) : supabase.rpc(name, args);
      return opts?.signal && typeof q.abortSignal === "function" ? q.abortSignal(opts.signal) : q;
    },
  });
}

/**
 * @param {object} host callbacks into the legacy page (eaushadhi-review-control.js)
 */
export function createProgrammeUi(host) {
  const $ = (id) => document.getElementById(id);
  const api = host.api || makeApi();
  const documentRegister = createDocumentRegisterUi({ rpc: (name) => supabase.rpc(name), actions: host.sharedCopy || null, classify: host.classificationRows });
  const summaryRunner = createLatestRunner();
  const listRunner = createLatestRunner();
  const readinessRunner = createLatestRunner();
  const statusRunner = createLatestRunner();
  const worklistRunner = createLatestRunner();

  const S = {
    view: "overview",
    origin: null,
    summary: { status: "idle", data: null, error: null },
    list: { filters: M.emptyFilters(), draft: null, pageSize: LIST_PAGE_SIZE, more: "idle", restoreLimit: null, status: "idle", data: null, error: null, scroll: 0, focusId: null, mode: "products" },
    reviewLane: "verification",
    outstanding: { category: "", text: "" },
    activity: { status: "idle", items: [], total: 0, people: [], error: null, more: "idle", filters: { search: "", kind: "", person: "", from: "", to: "" } },
    serverStatus: new Map(),
    ws: { productId: null, status: "idle", data: null, error: null },
    wl: emptyWorklistStatus(),
    staleLane: { status: "idle", error: null },
    sessionUser: null,
    gen: 0,
    dirty: new Set(),
    refreshTimer: null,
    navOpen: "",
    navTrigger: null,
    filtersOpen: false,
    filterTrigger: null,
    searchTimer: null,
    started: false,
  };

  /* ---------------------------------- helpers ---------------------------------- */
  const roles = () => host.getRoles?.() || null;
  const canEdit = () => host.canEdit?.() === true;
  const portalAvailable = () => host.workerAvailable?.() === true;
  const currentUserId = () => roles()?.user_id ?? null;

  /* ---- asynchronous operation identity ----
   * Every server round trip that can change what is on screen captures who started it, which session generation it
   * belongs to and which workspace instance it was started from. A late answer for anything else is dropped (the fact is
   * still recorded against the product it belongs to, never against whatever is open now). */
  let wsToken = 0;
  function beginOp(kind) {
    return { kind, gen: S.gen, userId: currentUserId(), productId: S.ws.productId, token: S.ws.token };
  }
  function sameSession(op) {
    // A request begun before the roles loaded (userId null) belongs to whoever then becomes the signed-in user of this page.
    return op.gen === S.gen && (op.userId == null || op.userId === currentUserId());
  }
  function sameWorkspace(op) {
    return sameSession(op) && op.token === S.ws.token && op.productId === S.ws.productId;
  }

  /** A different person on the same page must never inherit the previous person's server data or half-finished work. */
  function syncSession() {
    const now = currentUserId();
    if (S.sessionUser && now && S.sessionUser !== now) clearOnSignOut();
    if (now) S.sessionUser = now;
  }

  async function describeError(err, operation) {
    const cls = await api.classifyError(err);
    const copy = M.describeErrorClass(cls.class);
    return { ...copy, class: cls.class, retryable: cls.retryable, source: cls.source, reference: cls.class === "UNCLASSIFIED" ? issueReference(operation) : null, raw: String(err?.original?.message || err?.message || "") };
  }

  function errorBlockHtml(info, retryAction, extra = "") {
    return `<div class="eap-error" role="alert"><p class="eap-error-title">${esc(info.title)}</p><p>${esc(info.action)}</p>
      ${info.reference ? `<p class="eap-muted">Reference: <code class="eap-code">${esc(info.reference)}</code></p>` : ""}
      <div class="eap-actions">${retryAction ? `<button type="button" class="eap-btn eap-btn--secondary" data-eap-act="${esc(retryAction)}">Try again</button>` : ""}</div>
      <details class="eap-tech"><summary>Technical details</summary><pre class="eap-pre" tabindex="0">${esc(`${info.class}${info.retryable ? " (retryable)" : ""}\n${info.raw}`)}</pre></details>${extra}</div>`;
  }

  function loadingHtml(text) {
    return `<div class="eap-loading" role="status" aria-live="polite"><span class="eap-spinner" aria-hidden="true"></span>${esc(text)}</div>`;
  }

  const view = () => $("programmeView");

  /* ---------------------------------- navigation ---------------------------------- */
  function activeNavId() {
    if (host.isProductMode?.()) return S.origin?.view || "portal";
    if (host.currentSurface?.() === "reference-dictionary") return "terminology";
    if (host.currentSurface?.() === "queue") return "portal";
    const listTab = NAV_ITEMS.find((n) => n.surface && n.surface === host.currentSurface?.());
    if (listTab) return listTab.id;
    return S.view;
  }

  function renderNav() {
    const curId = activeNavId();
    const cur = NAV_ITEMS.find((n) => n.id === curId)?.parent || curId;
    const rail = $("eaRailList");
    if (rail) {
      rail.innerHTML = RAIL_ITEMS.map(
        (n) => `<button type="button" class="sasv-rail-item eap-rail-item${n.id === cur ? " active" : ""}" role="tab" id="eaNav-${n.id}" data-nav="${n.id}" aria-selected="${n.id === cur}" aria-controls="eaMain" tabindex="${n.id === cur ? 0 : -1}"${n.id === cur ? ' aria-current="page"' : ""} aria-label="${esc(n.label)}" title="${esc(n.label)}">${iconHtml(n.icon, 20)}<span class="sasv-rail-lb eap-rail-label">${esc(n.short || n.label)}</span></button>`,
      ).join("");
    }
    const current = RAIL_ITEMS.find((n) => n.id === cur) || RAIL_ITEMS[0];
    const selBtn = $("eaNavSelBtn");
    if (selBtn) {
      selBtn.innerHTML = `${iconHtml(current.icon, 18)}<span class="sasv-rail-select-name eap-sel-name">${esc(current.label)}</span>${iconHtml("chevron-down", 16)}`;
      selBtn.setAttribute("aria-label", `Section: ${current.label}, ${RAIL_ITEMS.indexOf(current) + 1} of ${RAIL_ITEMS.length}. Change section`);
    }
    const sheet = $("eaNavSheetList");
    if (sheet) {
      sheet.innerHTML = RAIL_ITEMS.map((n) => `<li role="option" id="eaOpt-${n.id}" data-nav="${n.id}" aria-selected="${n.id === cur}" tabindex="-1">${iconHtml(n.icon, 18)}<span>${esc(n.label)}</span></li>`).join("");
    }
    const toggle = $("eaRailToggle");
    if (toggle && !toggle.firstChild) toggle.innerHTML = '<svg class="sasv-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>';
  }

  function setNavOpen(kind, open, { restoreFocus = true } = {}) {
    const rail = $("eaRail");
    const sheet = $("eaNavSheet");
    const scrim = $(kind === "tabs" ? "eapTabScrim" : "eaNavScrim");
    if (!open && !S.navOpen) return;
    if (open && S.navOpen && S.navOpen !== kind) setNavOpen(S.navOpen, false, { restoreFocus: false });
    const drawer = kind === "drawer";
    if (open) {
      S.navOpen = kind;
      S.navTrigger = document.activeElement;
    } else S.navOpen = "";
    if (drawer) {
      rail?.classList.toggle("is-open", !!open);
      $("eaRailToggle")?.setAttribute("aria-expanded", String(!!open));
      $("eaRailToggle")?.setAttribute("aria-label", open ? "Hide section names" : "Show section names");
    } else {
      const panel = kind === "tabs" ? $("eapTabSheet") : sheet;
      if (panel) panel.hidden = !open;
      $(kind === "tabs" ? "eapTabBtn" : "eaNavSelBtn")?.setAttribute("aria-expanded", String(!!open));
    }
    if (scrim) scrim.hidden = !open;
    if (open) {
      const list = $(kind === "tabs" ? "eapTabSheetList" : "eaNavSheetList");
      const el = drawer ? rail?.querySelector(".eap-rail-item.active, .eap-rail-item") : list?.querySelector('[aria-selected="true"], [role="option"]');
      el?.focus?.({ preventScroll: true });
      if (!drawer && el) list.querySelectorAll("[role=option]").forEach((o) => o.setAttribute("tabindex", o === el ? "0" : "-1"));
    } else if (restoreFocus) {
      const back = drawer ? $("eaRailToggle") : $(kind === "tabs" ? "eapTabBtn" : "eaNavSelBtn");
      (back && back.offsetParent !== null ? back : S.navTrigger)?.focus?.({ preventScroll: true });
    }
  }

  const navLayer = { el: null, trap: true, close: (o) => setNavOpen(S.navOpen, false, o) };
  function syncNavLayer() {
    removeLayer(navLayer);
    if (S.navOpen) {
      navLayer.el = S.navOpen === "drawer" ? $("eaRail") : $(S.navOpen === "tabs" ? "eapTabSheet" : "eaNavSheet");
      pushLayer(navLayer);
    }
  }

  async function navigate(id, opts = {}) {
    if (id === "review") id = "products"; // the Needs review lanes are filters of Licensed Products
    const item = NAV_ITEMS.find((n) => n.id === id);
    if (!item) return;
    if (S.navOpen) setNavOpen(S.navOpen, false, { restoreFocus: false });
    syncNavLayer();
    if (host.isProductMode?.()) {
      const left = await host.leaveProduct();
      if (!left) return;
    }
    S.origin = null;
    host.setBackLabel?.("");
    if (item.kind === "terminology") {
      await host.openTerminology();
      renderNav();
      return;
    }
    if (item.kind === "rail-list") {
      await host.openRailList(item.surface);
      renderNav();
      return;
    }
    if (item.kind === "worklist") {
      host.showPortalWorklist();
      renderNav();
      return; // showing the worklist asks onWorklistShown() to read the server status
    }
    S.view = id;
    host.showSurface("programme");
    if (opts.filters) S.list.filters = { ...M.emptyFilters(), ...opts.filters };
    if (opts.resetFilters) S.list.filters = M.emptyFilters();
    renderNav();
    writeHash();
    await renderView({ focus: opts.focus !== false });
  }

  function writeHash() {
    try {
      const h = S.view === "outstanding" && S.outstanding.category ? `#outstanding` : `#${S.view}`;
      if (window.location.hash !== h) history.replaceState(null, "", h);
    } catch {
      /* convenience only */
    }
  }

  /* ---------------------------------- views ---------------------------------- */
  async function renderView({ focus = false } = {}) {
    const host_ = view();
    if (!host_) return;
    if (S.view === "overview") renderOverviewShell();
    else if (S.view === "products") renderListShell();
    else if (S.view === "outstanding") renderOutstandingShell();
    else if (S.view === "activity") renderActivityShell();
    else if (S.view === "documents") void documentRegister.mount(host_);
    if (focus) {
      const h = host_.querySelector("h2");
      if (h) {
        h.setAttribute("tabindex", "-1");
        h.focus({ preventScroll: true });
      }
    }
    if (S.view === "overview") await loadSummary();
    else if (S.view === "products" || S.view === "review") {
      if (!S.summary.data && S.summary.status !== "loading") void loadSummary({ quiet: true });
      await loadList();
    } else if (S.view === "outstanding") {
      if (!S.summary.data) await loadSummary();
      else paintOutstanding();
    } else if (S.view === "activity") await loadActivity();
  }

  /* ---- summary ---- */
  async function loadSummary({ quiet = false } = {}) {
    syncSession();
    const op = beginOp("summary");
    S.summary = { ...S.summary, status: "loading", error: null };
    if (!quiet) paintSummaryViews();
    try {
      const out = await summaryRunner.run((signal) => api.fetchSummary({ signal }));
      if (out === STALE || !sameSession(op)) return;
      S.summary = { status: "ready", data: out, error: null };
    } catch (err) {
      const info = await describeError(err, "summary");
      if (!sameSession(op)) return;
      S.summary = { status: "error", data: S.summary.data, error: info, dirty: true };
    }
    paintSummaryViews();
  }

  /** Retained figures are never shown as current: when the latest read failed or a change is pending, say so. */
  function summaryStaleHtml(extraRetry = "refresh-summary") {
    const sm = S.summary;
    if (!sm.data || !(sm.status === "error" || sm.dirty)) return "";
    return `<p class="eap-inline-msg eap-inline-msg--warning" role="status"><strong>Not refreshed.</strong> ${sm.status === "error" ? "The latest read failed. " : "A change was just made. "}These figures are from ${esc(M.formatIst(sm.data.asOf))} and may be out of date. <button type="button" class="eap-btn eap-btn--secondary eap-btn--sm" data-eap-act="${esc(extraRetry)}">Refresh</button></p>`;
  }

  function paintSummaryViews() {
    if (S.view === "overview") paintOverview();
    else if (S.view === "outstanding") paintOutstanding();
    else if (S.view === "products" || S.view === "review") {
      paintFilterOptions();
      if (S.view === "review" && S.reviewLane === "stale") paintStaleLane();
    }
  }

  function renderOverviewShell() {
    view().innerHTML = `<div class="eap-view" data-view="overview">
      <div class="eap-view-head eap-view-head--sr"><h2 id="eapViewTitle" class="visually-hidden">Programme overview</h2></div>
      <div id="eapOverviewBody" aria-live="polite" aria-busy="true">${loadingHtml("Loading the programme overview\u2026")}</div></div>`;
  }

  function drill(label, filters, count) {
    return `<button type="button" class="eap-link" data-eap-drill='${esc(JSON.stringify(filters))}' aria-label="${esc(`${label}: ${count} products. Show these products`)}">${esc(label)}</button>`;
  }

  function paintOverview() {
    const body = $("eapOverviewBody");
    if (!body || S.view !== "overview") return;
    const { status, data, error } = S.summary;
    body.setAttribute("aria-busy", status === "loading" ? "true" : "false");
    if (status === "loading" && !data) {
      body.innerHTML = loadingHtml("Loading the programme overview\u2026");
      return;
    }
    if (!data) {
      body.innerHTML = error ? errorBlockHtml(error, "refresh-summary") : "";
      return;
    }
    const c = data.counts;
    const total = c.total_licensed_products;
    const order = ["COMPLETE", "PORTAL_ENTRY_PENDING", "PENDING_APPROVAL", "PENDING_VERIFICATION", "MISSING_DATA", "EXECUTION_BLOCKED", "IDENTITY_CONFLICT"];
    const segs = order.map((k) => ({ k, n: data.partition[k], info: M.describeOverallStatus(k) }));
    const pct = (k) => M.formatPercent(data.percentages[k]);
    const topBlockers = data.blockerBreakdown.slice(0, 5);
    const unknown = data.unknownFields.length ? `<p class="eap-inline-msg eap-inline-msg--warning" role="status">The server sent fields this page does not display (${esc(data.unknownFields.join(", "))}). They were ignored.</p>` : "";
    const num = (k) => data.partition[k] || 0;
    const attention = num("EXECUTION_BLOCKED") + num("IDENTITY_CONFLICT");
    const attentionStatus = num("EXECUTION_BLOCKED") > 0 ? "EXECUTION_BLOCKED" : "IDENTITY_CONFLICT";
    const attentionCap = [num("EXECUTION_BLOCKED") > 0 ? `${num("EXECUTION_BLOCKED")} portal outcome to reconcile` : "", num("IDENTITY_CONFLICT") > 0 ? `${num("IDENTITY_CONFLICT")} identity to resolve` : ""].filter(Boolean).join(" \u00b7 ") || "Nothing needs attention";
    const insight = ({ tone, icon, tag, figure, cap, filters }) => `<li class="eap-ins eap-ins--${tone}"><span class="eap-ins-chip" aria-hidden="true">${iconHtml(icon, 18)}</span><span class="eap-ins-tag">${esc(tag)}</span>
        ${filters ? `<button type="button" class="eap-ins-link" data-eap-drill='${esc(JSON.stringify(filters))}' aria-label="${esc(`${tag}: ${figure}. ${cap}. Show these products`)}">` : `<span class="eap-ins-link">`}<span class="eap-ins-line"><strong class="eap-ins-figure">${esc(figure)}</strong><span class="eap-ins-cap">${esc(cap)}</span></span>${filters ? "</button>" : "</span>"}</li>`;
    const summary = [
      insight({ tone: "info", icon: "package", tag: "Licensed products", figure: String(total), cap: "in the programme", filters: {} }),
      insight({ tone: "success", icon: "check", tag: "Completed on portal", figure: String(c.fully_complete_count), cap: `of ${total}`, filters: c.fully_complete_count > 0 ? { readiness: "COMPLETE" } : null }),
      insight({ tone: "accent", icon: "factory", tag: "Ready for portal entry", figure: String(num("PORTAL_ENTRY_PENDING")), cap: "approved, not yet entered", filters: num("PORTAL_ENTRY_PENDING") > 0 ? M.partitionDrilldown("PORTAL_ENTRY_PENDING") : null }),
      insight({ tone: attention > 0 ? "danger" : "muted", icon: "alert-triangle", tag: "Needs attention", figure: String(attention), cap: attentionCap, filters: attention > 0 ? M.partitionDrilldown(attentionStatus) : null }),
    ].join("");
    const statuses = [["MISSING_DATA", "Information missing"], ["PENDING_VERIFICATION", "Awaiting verification"], ["PENDING_APPROVAL", "Awaiting approval"], ["PORTAL_ENTRY_PENDING", "Ready for portal entry"], ["EXECUTION_BLOCKED", "Portal outcome to reconcile"], ["IDENTITY_CONFLICT", "Identity to resolve"], ["COMPLETE", "Completed on portal"]];
    const tileTone = (k) => M.describeOverallStatus(k).tone;
    const statusCards = statuses.map(([k, label]) => {
      const n = num(k);
      const inner = `<span class="eap-k-label">${esc(label)}</span><span class="eap-k-value">${esc(n)}</span>`;
      return n > 0
        ? `<button type="button" class="eap-k" data-tone="${tileTone(k)}" data-eap-drill='${esc(JSON.stringify(M.partitionDrilldown(k)))}' aria-label="${esc(`${label}: ${n} products. Show these products`)}">${inner}</button>`
        : `<div class="eap-k" data-tone="${tileTone(k)}" aria-label="${esc(`${label}: 0 products`)}" role="group">${inner}</div>`;
    }).join("");
    const stageRows = [["Product Details", data.stagePortalReady.product_details, c.product_details_verified_count, M.SUMMARY_DRILLDOWNS.product_details_verified_count],
      ["Composition", data.stagePortalReady.composition, c.composition_verified_count, M.SUMMARY_DRILLDOWNS.composition_verified_count],
      ["QC Register", data.stagePortalReady.qc_register, c.qc_register_verified_count, M.SUMMARY_DRILLDOWNS.qc_register_verified_count]];
    const group = (id, title, asof, link, inner) => `<section class="eap-group" aria-labelledby="${id}"><header class="eap-group-head"><h3 class="eap-group-title" id="${id}">${esc(title)}</h3>${asof ? `<span class="eap-asof">${esc(asof)}</span>` : ""}${link || ""}</header>${inner}</section>`;
    body.innerHTML = `${summaryStaleHtml()}${error ? errorBlockHtml(error, "refresh-summary", "") : ""}${unknown}
      <ul class="eap-insights eap-insights--bare" aria-label="Programme summary">${summary}</ul>
      ${group("eapPartT", "Where every licensed product stands", `${total} products, each counted once`, "", `<div class="eap-kgrid">${statusCards}</div>`)}
      <div class="eap-panels">
      ${group("eapProgT", "Progress by portal step", "overlapping counts", "", `<ul class="eap-group-list">${stageRows.map(([l, ready, done, f]) => `<li class="eap-rowitem"><span class="eap-rowitem-main">${esc(l)}<span class="eap-rowitem-sub">Ready for entry ${esc(ready)}</span></span><span class="eap-rowitem-value">${done > 0 ? drill(`${done} verified`, f, done) : "0 verified"}</span></li>`).join("")}</ul>
        <p class="eap-group-foot">Source data complete ${esc(c.source_complete_count)} \u00b7 Verified ${esc(c.verification_complete_count)} \u00b7 Approved ${esc(c.approval_complete_count)}</p>`)}
      ${group("eapTopT", "Biggest outstanding requirements", "products affected", topBlockers.length ? `<button type="button" class="eap-link" data-nav="outstanding">All requirements<span aria-hidden="true"> \u203a</span></button>` : "", topBlockers.length ? `<ul class="eap-group-list">${topBlockers.map((b) => { const d = M.describeBlocker(b); return `<li class="eap-rowitem"><span class="eap-rowitem-main">${drill(d.label, M.blockerDrilldown(b.code), b.products)}<span class="eap-rowitem-sub">${esc(d.categoryLabel)}</span></span><strong class="eap-rowitem-value">${esc(b.products)}</strong></li>`; }).join("")}</ul>` : `<p class="eap-group-foot">Nothing is outstanding.</p>`)}
      </div>`;
  }

  /* ---- product list (Licensed Products / Review) ---- */
  function laneDefs() {
    return [
      { id: "verification", label: "Awaiting verification", filters: { readiness: "PENDING_VERIFICATION" }, help: "Data is in place. A reviewer must verify it." },
      { id: "approval", label: "Awaiting approval", filters: { readiness: "PENDING_APPROVAL" }, help: "Verified data needs an approver who did not save it." },
      { id: "stale", label: "Changed since approval", filters: null, help: "Content changed after it was approved. It must be re-verified." },
    ];
  }

  function renderListShell() {
    const L = S.list;
    L.mode = "products";
    view().innerHTML = `<div class="eap-view eap-view--list" data-view="products">
      <h2 id="eapViewTitle" class="visually-hidden">Licensed products</h2>
      <div class="eap-toolbar" role="search">
        <button type="button" class="eap-filter-btn" id="eapFilterBtn" aria-haspopup="dialog" aria-expanded="false" aria-controls="eapFilterPanel" aria-label="Filters" title="Filters" data-eap-act="open-filters">${iconHtml("filter", 16)}<span class="eap-count" id="eapFilterCount" hidden></span></button>
        <div class="eap-search"><label class="eap-sr-only" for="eapSearch">Search by product name or ID</label>${iconHtml("search", 16)}<input id="eapSearch" type="search" inputmode="search" autocomplete="off" placeholder="Search name or ID" value="${esc(L.filters.search)}" /><button type="button" class="eap-icon-btn" id="eapSearchClear" aria-label="Clear search" ${L.filters.search ? "" : "hidden"}>\u2715</button><span id="eapRowCount" class="eap-searchcount" role="status" aria-live="polite"></span></div>
        <div class="eap-toolbar-actions" id="eapToolbarActions"></div>
        <div id="eapFilterPanel" class="eap-filter-panel" role="dialog" aria-labelledby="eapFilterTitle" aria-modal="false" tabindex="-1" hidden></div></div>
      <div id="eapChips" class="eap-chips" aria-label="Active filters"></div>
      <div class="eap-list-card" id="eapListWrap"><div class="eap-list-body" id="eapListBody"></div></div>
      </div>`;
    paintToolbarActions();
    paintChips();
    paintFilterOptions();
  }

  function paintToolbarActions() {
    const host_ = $("eapToolbarActions");
    if (!host_) return;
    const L = S.list;
    host_.innerHTML = canEdit() ? "" : `<span class="eap-muted eap-viewer-note">View-only access</span>`;
  }

  function paintChips() {
    const chips = M.describeFilters(S.list.filters);
    const el = $("eapChips");
    const n = M.activeFilterCount(S.list.filters);
    const count = $("eapFilterCount");
    if (count) {
      count.hidden = n === 0;
      count.textContent = String(n);
    }
    $("eapFilterBtn")?.setAttribute("aria-label", n ? `Filters, ${n} active` : "Filters");
    if (!el) return;
    el.innerHTML = chips.filter((c) => c.key !== "search").map((c) => `<button type="button" class="eap-chip" data-eap-clear-filter="${esc(c.key)}" aria-label="Remove filter: ${esc(c.label)}">${esc(c.label)} <span aria-hidden="true">\u2715</span></button>`).join("") + (chips.length ? `<button type="button" class="eap-link" data-eap-act="reset-filters">Clear all</button>` : "");
  }

  function paintFilterOptions() {
    if (!$("eapFilterPanel") || $("eapFilterPanel").hidden) return;
    paintFilterPanel();
  }

  function optionsFromSummary() {
    const d = S.summary.data;
    if (!d) return { systems: [], classes: [], blockers: [] };
    const systems = [...new Set(d.classificationBreakdown.map((r) => r.system_of_medicine))].sort();
    const classes = [...new Set(d.classificationBreakdown.map((r) => r.classification))].sort();
    return { systems, classes, blockers: d.blockerBreakdown };
  }

  function paintFilterPanel() {
    const panel = $("eapFilterPanel");
    if (!panel) return;
    const f = S.list.filters;
    const o = optionsFromSummary();
    const sel = (id, label, opts, val) => `<label class="eap-field"><span>${esc(label)}</span><select id="${id}" class="eap-control"><option value="">Any</option>${opts.map(([v, t]) => `<option value="${esc(v)}"${String(val) === String(v) ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
    const status = [...OVERALL_STATUSES.map((k) => [k, M.describeOverallStatus(k).label]), ["PORTAL_READY", "Ready for portal entry (all steps)"]];
    const stageOpts = [["PRODUCT_DETAILS", "Product Details"], ["COMPOSITION", "Composition"], ["QC_REGISTER", "QC Register"]];
    const blockerField = o.blockers.length
      ? sel("eapFBlocker", "Outstanding requirement", o.blockers.map((b) => [b.code, `${M.describeBlocker(b).label} (${b.products})`]), f.blocker)
      : `<label class="eap-field"><span>Outstanding requirement (code)</span><input id="eapFBlocker" class="eap-control" value="${esc(f.blocker)}" autocomplete="off" /></label>`;
    panel.innerHTML = `<div class="eap-filter-inner"><div class="eap-filter-head"><span class="eap-filter-title" id="eapFilterTitle">Filters</span><button type="button" class="eap-icon-btn" data-eap-act="close-filters" aria-label="Close filters" title="Close">\u2715</button></div>
      <div class="eap-fsec"><div class="eap-fsec-title">Progress</div><div class="eap-fgrid">${sel("eapFStatus", "Status", status, f.readiness)}${blockerField}</div></div>
      <div class="eap-fsec"><div class="eap-fsec-title">Portal step</div><div class="eap-fgrid">${sel("eapFStage", "Step", stageOpts, f.portalStage)}${sel("eapFStageState", "State of that step", [["VERIFIED", "Verified on portal"], ["NOT_VERIFIED", "Not verified"]], f.portalStageState)}</div></div>
      <div class="eap-fsec"><div class="eap-fsec-title">Product</div><div class="eap-fgrid">${sel("eapFSystem", "System of medicine", o.systems.map((x) => [x, x]), f.system)}${sel("eapFClass", "Class", o.classes.map((x) => [x, x]), f.classification)}<label class="eap-field"><span>Product ID</span><input id="eapFProductId" class="eap-control" inputmode="numeric" pattern="[0-9]*" value="${esc(f.productId)}" autocomplete="off" /></label></div></div>
      <div class="eap-filter-foot"><button type="button" class="eap-btn eap-btn--quiet" data-eap-act="reset-filters-panel">Clear all</button></div></div>`;
  }

  const filterLayer = { el: null, trap: false, close: (o) => closeFilters(o) };
  function isPhone() {
    return window.matchMedia("(max-width: 640px)").matches;
  }

  function openFilters() {
    const panel = $("eapFilterPanel");
    if (!panel) return;
    S.list.draft = null;
    S.filterTrigger = document.activeElement;
    paintFilterPanel();
    panel.hidden = false;
    S.filtersOpen = true;
    $("eapFilterBtn")?.setAttribute("aria-expanded", "true");
    const phone = isPhone();
    panel.setAttribute("aria-modal", phone ? "true" : "false");
    panel.classList.toggle("is-sheet", phone);
    filterLayer.el = panel;
    filterLayer.trap = phone;
    pushLayer(filterLayer);
    if (phone) setBackgroundInertExcept(panel, true);
    (panel.querySelector("select, input") || panel).focus({ preventScroll: true });
  }

  let sheetInert = false;
  function setBackgroundInertExcept(panel, on) {
    // The filter sheet lives inside #programmeView, so inert the shell around it rather than the shell itself.
    const nodes = [$("eaPageHeader"), $("eaRail"), $("eaNavSel")];
    nodes.forEach((n) => n && (n.inert = on));
    const view_ = view();
    if (view_) [...view_.querySelectorAll(".eap-view > *")].forEach((n) => { if (n !== panel && !n.contains(panel)) n.inert = on; });
    document.documentElement.classList.toggle("eap-scroll-lock", on);
    sheetInert = on;
  }

  function closeFilters({ restoreFocus = true } = {}) {
    const panel = $("eapFilterPanel");
    if (!panel || panel.hidden) return;
    panel.hidden = true;
    S.filtersOpen = false;
    S.list.draft = null;
    removeLayer(filterLayer);
    $("eapFilterBtn")?.setAttribute("aria-expanded", "false");
    if (sheetInert) setBackgroundInertExcept(panel, false);
    if (restoreFocus) (S.filterTrigger && document.contains(S.filterTrigger) ? S.filterTrigger : $("eapFilterBtn"))?.focus({ preventScroll: true });
  }

  function readFilterPanel() {
    const v = (id) => ($(id) ? String($(id).value || "").trim() : "");
    const d = { ...(S.list.draft || S.list.filters) };
    d.readiness = v("eapFStatus");
    d.portalStage = v("eapFStage");
    d.portalStageState = d.portalStage ? v("eapFStageState") : "";
    d.system = v("eapFSystem");
    d.classification = v("eapFClass");
    d.blocker = v("eapFBlocker");
    d.productId = v("eapFProductId");
    return d;
  }

  function applyFilters(next) {
    S.list.filters = { ...M.emptyFilters(), ...next, search: S.list.filters.search };
    resetPaging();
    closeFilters();
    paintChips();
    void loadList();
  }

  /** Filters in the drawer apply as soon as they change; the drawer stays open. */
  function applyFiltersLive() {
    S.list.filters = { ...M.emptyFilters(), ...readFilterPanel(), search: S.list.filters.search };
    resetPaging();
    paintChips();
    void loadList();
  }

  function resetPaging() {
    S.list.data = null;
    S.list.more = "idle";
    S.list.scroll = 0;
  }

  async function loadList() {
    const L = S.list;
    syncSession();
    const op = beginOp("inventory");
    L.status = "loading";
    L.more = "idle";
    L.error = null;
    paintList();
    const limit = Math.min(200, L.restoreLimit || L.pageSize);
    L.restoreLimit = null;
    try {
      const out = await listRunner.run((signal) => api.fetchInventory(L.filters, { limit, afterProductId: null }, { signal }));
      if (out === STALE || !sameSession(op)) return;
      L.data = out;
      L.status = "ready";
      for (const it of out.items) S.serverStatus.set(it.product_id, { overall: it.overall_status, next: it.next_required_action, asOf: out.asOf });
    } catch (err) {
      const info = await describeError(err, "inventory");
      if (!sameSession(op)) return;
      L.status = "error";
      L.error = info;
    }
    paintList();
    if (L.restoreFocus != null) {
      const el = $("eapListBody")?.querySelector(`[data-open-product="${L.restoreFocus}"]`);
      if (el) el.focus({ preventScroll: true });
      L.restoreFocus = null;
    }
    announce(L.status === "ready" ? `${L.data.total} products match` : "The product list could not be loaded");
    requestAnimationFrame(maybeLoadMore);
  }

  /** Infinite scroll: fetch the next step when the table is scrolled near its end. */
  function maybeLoadMore() {
    if (S.view === "activity") {
      const box = $("eapListScroll");
      if (box && S.activity.more === "idle" && box.scrollHeight - box.scrollTop - box.clientHeight <= 240) void loadActivity({ more: true });
      return;
    }
    const L = S.list;
    if (S.view !== "products" || L.status !== "ready" || L.more === "loading" || !L.data || L.data.nextCursor == null) return;
    const sc = $("eapListScroll");
    if (!sc || sc.scrollHeight - sc.scrollTop - sc.clientHeight > 240) return;
    void loadMore();
  }

  async function loadMore() {
    const L = S.list;
    const cursor = L.data?.nextCursor;
    if (cursor == null || L.more === "loading") return;
    L.more = "loading";
    paintMore();
    const op = beginOp("inventory");
    try {
      const out = await listRunner.run((signal) => api.fetchInventory(L.filters, { limit: L.pageSize, afterProductId: cursor }, { signal }));
      if (out === STALE || !sameSession(op) || !L.data) return;
      const seen = new Set(L.data.items.map((i) => i.product_id));
      const fresh = out.items.filter((i) => !seen.has(i.product_id));
      for (const it of out.items) S.serverStatus.set(it.product_id, { overall: it.overall_status, next: it.next_required_action, asOf: out.asOf });
      L.data = { ...out, items: [...L.data.items, ...fresh], returned: L.data.items.length + fresh.length };
      L.more = "idle";
      const tbody = $("eapListScroll")?.querySelector("tbody");
      if (tbody) tbody.insertAdjacentHTML("beforeend", fresh.map((it) => productRowHtml(it)).join(""));
      paintMore();
      requestAnimationFrame(maybeLoadMore);
    } catch (err) {
      if (!sameSession(op)) return;
      L.more = "error";
      paintMore();
    }
  }

  function paintMore() {
    const el = $("eapListMore");
    if (!el) return;
    const L = S.list;
    el.innerHTML = L.more === "loading" ? "Loading more\u2026" : L.more === "error" ? `Could not load more products. <button type="button" class="eap-link" data-eap-act="retry-more">Try again</button>` : "";
  }

  function paintList() {
    const L = S.list;
    const body = $("eapListBody");
    if (!body) return;
    $("eapListWrap")?.setAttribute("aria-busy", L.status === "loading" ? "true" : "false");
    if (L.status === "loading" && !L.data) {
      body.innerHTML = `<div class="eap-table-scroll eap-table-scroll--list"><table class="eap-table"><tbody>${skeletonRows(8, 7)}</tbody></table></div>`;
      return;
    }
    if (L.status === "error") {
      body.innerHTML = errorBlockHtml(L.error, "retry-list");
      return;
    }
    const data = L.data;
    if (!data) return;
    paintRowCount();
    if (!data.items.length) {
      body.innerHTML = `<div class="eap-empty"><p>No products match.</p><p class="eap-muted">Try removing a filter or searching by a different name or ID.</p>${M.activeFilterCount(L.filters) || L.filters.search ? `<button type="button" class="eap-btn eap-btn--secondary" data-eap-act="reset-filters">Clear filters and search</button>` : ""}</div>`;
      return;
    }
    const prevScroll = $("eapListScroll")?.scrollTop || 0;
    const rows = data.items.map((it) => productRowHtml(it)).join("");
    body.innerHTML = `<div class="eap-table-scroll eap-table-scroll--list" id="eapListScroll"><table class="eap-table eap-table--stack eap-table--products" aria-label="Licensed products">
      <thead><tr><th scope="col" class="eap-col-id">ID</th><th scope="col">Product</th><th scope="col">Status</th><th scope="col">Product Details</th><th scope="col">Composition</th><th scope="col">QC Register</th><th scope="col">Documents</th></tr></thead>
      <tbody>${rows}</tbody></table>${data.unknownFields.length ? `<p class="eap-muted eap-note">The server sent extra fields that are not shown (${esc(data.unknownFields.join(", "))}).</p>` : ""}<div class="eap-list-more" id="eapListMore" role="status" aria-live="polite"></div></div>`;
    if (prevScroll) $("eapListScroll").scrollTop = prevScroll;
    paintMore();
    if (L.focusId) {
      $("eapListBody")?.querySelector(`[data-open-product="${L.focusId}"]`)?.focus({ preventScroll: true });
      L.focusId = null;
    }
  }

  /** "25 of 931" inside the search field, like the EI registers: rows loaded of rows that match. */
  function paintRowCount() {
    const el = $("eapRowCount");
    if (!el) return;
    const d = S.list.data;
    el.textContent = d ? `${d.items.length} of ${d.total}` : "";
    if (d) el.title = `${d.items.length} products loaded of ${d.total} that match. More load as you scroll.`;
  }

  function stageChip(stage) {
    const s = M.describeStage(stage);
    if (!s) return "";
    const tone = s.portalVerified ? "success" : s.approval.code === "STALE" ? "warning" : s.approval.code === "APPROVED" ? "info" : "neutral";
    const label = s.portalVerified ? "Verified on portal" : s.approval.code === "APPROVED" ? "Approved" : s.approval.label;
    return pill(label, tone);
  }

  function productRowHtml(it) {
    const overall = M.describeOverallStatus(it.overall_status);
    const doc = W.documentsStateOf(it);
    const docChip = doc.supportRequired ? pill(doc.support.label === "Verified" ? "Documents verified" : doc.support.label, doc.support.tone) : pill(doc.approved.label, doc.approved.tone);
    const name = it.canonical_product_name || `Product ${it.product_id}`;
    return `<tr class="eap-row" data-product="${it.product_id}" data-tone="${esc(overall.tone)}">
      <td class="eap-col-id" data-label="ID"><span class="eap-id">${esc(it.product_id)}</span></td>
      <th scope="row" data-label="Product"><button type="button" class="eap-product-link" data-open-product="${it.product_id}"><span class="eap-product-name">${esc(name)}</span></button></th>
      <td data-label="Status">${pill(overall.label, overall.tone, { title: overall.help })}</td>
      <td data-label="Product Details">${stageChip(it.product_details)}</td>
      <td data-label="Composition">${stageChip(it.composition)}</td>
      <td data-label="QC Register">${stageChip(it.qc_register)}</td>
      <td data-label="Documents">${docChip}</td>
    </tr>`;
  }

  /* ---- quick status dialog ---- */
  async function openStatusDialog(productId, trigger) {
    const ctx = openDialog({
      title: "Product status",
      size: "lg",
      returnFocus: trigger || null,
      bodyHtml: loadingHtml("Loading the product status\u2026"),
      actions: [{ id: "close", label: "Close", onClick: (c) => c.close({ restoreFocus: true }) }],
    });
    try {
      const item = await statusRunner.run((signal) => api.fetchReadiness(productId, { signal }));
      if (item === STALE) return;
      S.serverStatus.set(item.product_id, { overall: item.overall_status, next: item.next_required_action, asOf: item.asOf });
      ctx.q(".eap-dialog-title").textContent = item.canonical_product_name || `Product ${item.product_id}`;
      const next = M.describeNextAction(item.next_required_action, item);
      ctx.body.innerHTML = `${W.statusSummaryHtml(item, { roles: roles(), portalAvailable: portalAvailable() })}
        <h4>Outstanding</h4>${W.blockersHtml(item)}<h4>Portal stages</h4>${W.stageMatrixHtml(item, { portalAvailable: portalAvailable() })}`;
      const foot = ctx.el.querySelector(".eap-dialog-foot");
      foot.innerHTML = `<button type="button" class="eap-btn eap-btn--secondary" data-dlg-action="close">Close</button>
        <button type="button" class="eap-btn eap-btn--primary" data-dlg-action="open">Open product${next.tab && next.tab !== "overview" ? ` \u2013 ${esc(next.label)}` : ""}</button>`;
      foot.querySelector('[data-dlg-action="close"]').addEventListener("click", () => ctx.close({ restoreFocus: true }));
      foot.querySelector('[data-dlg-action="open"]').addEventListener("click", () => {
        ctx.close({ restoreFocus: false });
        void openProductFromUi(productId, { tab: next.tab, trigger });
      });
    } catch (err) {
      const info = await describeError(err, "readiness");
      ctx.body.innerHTML = errorBlockHtml(info, "", "");
    }
  }

  /* ---- open product ---- */
  async function openProductFromUi(productId, { tab = null, trigger = null } = {}) {
    const wrap = $("eapListScroll");
    S.origin = { view: S.view, scroll: wrap ? wrap.scrollTop : 0, focusId: productId, loaded: S.list.data?.items?.length || 0 };
    host.setBackLabel?.(S.view === "outstanding" ? "Back to requirements" : S.view === "documents" ? "Back to documents" : "Back to licensed products");
    await host.openProduct(productId, trigger);
    if (!host.isProductMode?.() || Number(host.selectedProductId?.()) !== Number(productId)) {
      S.origin = null;
      host.setBackLabel?.("");
      await openStatusDialog(productId, trigger);
      return;
    }
    if (tab) host.selectTab(tab);
    renderNav();
  }

  /** Called by the legacy page after the product workspace closed with a programme origin. */
  async function restoreOrigin() {
    const origin = S.origin;
    S.origin = null;
    host.setBackLabel?.("");
    if (!origin) return false;
    S.view = origin.view;
    host.showSurface("programme");
    renderNav();
    renderListShellIfNeeded(origin);
    return true;
  }

  function renderListShellIfNeeded(origin) {
    if (origin.view === "products") {
      renderListShell();
      S.list.restoreLimit = origin.loaded || null;
      S.list.focusId = origin.focusId;
      S.list.restoreFocus = origin.focusId;
      paintList();
      requestAnimationFrame(() => {
        const wrap = $("eapListScroll");
        if (wrap) wrap.scrollTop = origin.scroll || 0;
        $("eapListBody")?.querySelector(`[data-open-product="${origin.focusId}"]`)?.focus({ preventScroll: true });
      });
      void loadList();
    } else void renderView({ focus: true });
  }

  /* ---- outstanding ---- */
  function renderOutstandingShell() {
    const cats = Object.keys(M.BLOCKER_CATEGORY_COPY);
    view().innerHTML = `<div class="eap-view" data-view="outstanding">
      <div class="eap-view-head"><div><h2 id="eapViewTitle" class="visually-hidden">Outstanding requirements</h2><p class="eap-muted">Every requirement that is stopping products from being complete, with what to do about it. A product can have several, so counts overlap.</p></div></div>
      <button type="button" class="eap-link eap-back" data-nav="products"><span aria-hidden="true">\u2039</span> Licensed products</button>
      <div class="eap-toolbar"><label class="eap-field eap-inline"><span>Area</span><select id="eapOutCat" class="eap-control"><option value="">All areas</option>${cats.map((c) => `<option value="${c}"${S.outstanding.category === c ? " selected" : ""}>${esc(M.BLOCKER_CATEGORY_COPY[c].label)}</option>`).join("")}</select></label>
        <div class="eap-search"><label class="eap-sr-only" for="eapOutSearch">Search requirements</label>${iconHtml("search", 16)}<input id="eapOutSearch" type="search" placeholder="Search requirements" value="${esc(S.outstanding.text)}" autocomplete="off" /></div></div>
      <div id="eapOutBody" aria-live="polite">${loadingHtml("Loading requirements\u2026")}</div></div>`;
  }

  function paintOutstanding() {
    const body = $("eapOutBody");
    if (!body || S.view !== "outstanding") return;
    const { status, data, error } = S.summary;
    if (!data) {
      body.innerHTML = status === "loading" ? loadingHtml("Loading requirements\u2026") : error ? errorBlockHtml(error, "refresh-summary") : "";
      return;
    }
    const text = S.outstanding.text.trim().toLowerCase();
    const rows = data.blockerBreakdown
      .map((b) => ({ ...b, d: M.describeBlocker(b) }))
      .filter((r) => (!S.outstanding.category || r.category === S.outstanding.category) && (!text || `${r.d.label} ${r.d.action} ${r.code}`.toLowerCase().includes(text)));
    if (!rows.length) {
      body.innerHTML = `<div class="eap-empty"><p><strong>${data.blockerBreakdown.length ? "No requirements match." : "Nothing is outstanding."}</strong></p></div>`;
      return;
    }
    body.innerHTML = `${summaryStaleHtml()}<p class="eap-muted" role="status">${rows.length} ${rows.length === 1 ? "requirement" : "requirements"}</p>
      <div class="eap-table-scroll"><table class="eap-table eap-table--stack"><thead><tr><th scope="col">Area</th><th scope="col">Requirement</th><th scope="col">What to do</th><th scope="col" class="eap-r">Products</th><th scope="col"><span class="eap-sr-only">Action</span></th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td data-label="Area">${badge(r.d.categoryLabel, r.d.tone)}</td><th scope="row" data-label="Requirement">${esc(r.d.label)}<code class="eap-code">${esc(r.category)}:${esc(r.code)}</code></th><td data-label="What to do">${esc(r.d.action)}</td><td class="eap-r" data-label="Products"><strong>${esc(r.products)}</strong></td><td><button type="button" class="eap-btn eap-btn--secondary eap-btn--sm" data-eap-drill='${esc(JSON.stringify(M.blockerDrilldown(r.code)))}'>View products</button></td></tr>`).join("")}</tbody></table></div>`;
  }

  /* ---- activity ---- */
  const ACTIVITY_PAGE = 50;
  const ACTIVITY_INFO = "Changes made by people, from the permanent change record. Repeated saves of the same thing within 10 minutes show as one line. Changes the system makes by itself are left out.";
  const ACTIVITY_KINDS = [["details", "Product Details"], ["classification", "Classification"], ["composition", "Composition"], ["qc", "QC Register"], ["documents", "Documents"], ["approval", "Product approval"], ["portal", "Portal entry"], ["lists", "Reference and portal lists"]];
  const activityRunner = createLatestRunner();
  const emptyActivityFilters = () => ({ search: "", kind: "", person: "", from: "", to: "" });
  const activityLayer = { el: null, trap: false, close: (o) => closeActivityFilters(o) };

  function renderActivityShell() {
    const f = S.activity.filters;
    view().innerHTML = `<div class="eap-view eap-view--list" data-view="activity">
      <h2 id="eapViewTitle" class="visually-hidden">Activity</h2>
      <div class="eap-toolbar" role="search">
        <button type="button" class="eap-filter-btn" id="eapActFilterBtn" aria-haspopup="dialog" aria-expanded="false" aria-controls="eapActFilterPanel" aria-label="Filters" title="Filters" data-eap-act="open-activity-filters">${iconHtml("filter", 16)}<span class="eap-count" id="eapActFilterCount" hidden></span></button>
        <div class="eap-search"><label class="eap-sr-only" for="eapActSearch">Search by product name or ID</label>${iconHtml("search", 16)}<input id="eapActSearch" type="search" inputmode="search" autocomplete="off" placeholder="Search product" value="${esc(f.search)}" /><span id="eapActCount" class="eap-searchcount" role="status" aria-live="polite"></span></div>
        ${docInfo("Activity", ACTIVITY_INFO)}
        <div id="eapActFilterPanel" class="eap-filter-panel" role="dialog" aria-labelledby="eapActFilterTitle" aria-modal="false" tabindex="-1" hidden></div></div>
      <div id="eapActChips" class="eap-chips" aria-label="Active filters"></div>
      <div class="eap-list-card"><div class="eap-list-body" id="eapActivityBody"></div></div></div>`;
    paintActivityChips();
  }

  function activityChips() {
    const f = S.activity.filters;
    const person = S.activity.people.find((p) => p.id === f.person);
    return [["kind", ACTIVITY_KINDS.find(([k]) => k === f.kind)?.[1]], ["person", f.person && (person?.name || "One person")], ["from", f.from && `From ${f.from}`], ["to", f.to && `To ${f.to}`]].filter(([, label]) => label);
  }

  function paintActivityChips() {
    const chips = activityChips();
    const count = $("eapActFilterCount");
    if (count) { count.hidden = !chips.length; count.textContent = String(chips.length); }
    $("eapActFilterBtn")?.setAttribute("aria-label", chips.length ? `Filters, ${chips.length} active` : "Filters");
    const el = $("eapActChips");
    if (el) el.innerHTML = chips.map(([key, label]) => `<button type="button" class="eap-chip" data-eap-clear-activity="${key}" aria-label="Remove filter: ${esc(label)}">${esc(label)} <span aria-hidden="true">\u2715</span></button>`).join("") + (chips.length ? `<button type="button" class="eap-link" data-eap-act="reset-activity-filters">Clear all</button>` : "");
  }

  function paintActivityFilterPanel() {
    const panel = $("eapActFilterPanel");
    if (!panel) return;
    const f = S.activity.filters;
    const sel = (key, label, opts) => `<label class="eap-field"><span>${label}</span><select id="eapAct_${key}" data-activity-filter="${key}" class="eap-control"><option value="">Any</option>${opts.map(([v, t]) => `<option value="${esc(v)}"${f[key] === v ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
    const date = (key, label) => `<label class="eap-field"><span>${label}</span><input type="date" id="eapAct_${key}" data-activity-filter="${key}" class="eap-control" value="${esc(f[key])}" /></label>`;
    panel.innerHTML = `<div class="eap-filter-inner"><div class="eap-filter-head"><span class="eap-filter-title" id="eapActFilterTitle">Filters</span><button type="button" class="eap-icon-btn" data-eap-act="close-activity-filters" aria-label="Close filters" title="Close">\u2715</button></div>
      <div class="eap-fsec"><div class="eap-fsec-title">Change</div><div class="eap-fgrid">${sel("kind", "Type of change", ACTIVITY_KINDS)}${sel("person", "Person", S.activity.people.map((p) => [p.id, p.name]))}</div></div>
      <div class="eap-fsec"><div class="eap-fsec-title">Date</div><div class="eap-fgrid">${date("from", "From")}${date("to", "To")}</div></div>
      <div class="eap-filter-foot"><button type="button" class="eap-btn eap-btn--quiet" data-eap-act="reset-activity-filters">Clear all</button></div></div>`;
  }

  function openActivityFilters() {
    const panel = $("eapActFilterPanel");
    if (!panel) return;
    S.activity.trigger = document.activeElement;
    paintActivityFilterPanel();
    panel.hidden = false;
    $("eapActFilterBtn")?.setAttribute("aria-expanded", "true");
    const phone = isPhone();
    panel.setAttribute("aria-modal", phone ? "true" : "false");
    panel.classList.toggle("is-sheet", phone);
    activityLayer.el = panel;
    activityLayer.trap = phone;
    pushLayer(activityLayer);
    if (phone) setBackgroundInertExcept(panel, true);
    (panel.querySelector("select, input") || panel).focus({ preventScroll: true });
  }

  function closeActivityFilters({ restoreFocus = true } = {}) {
    const panel = $("eapActFilterPanel");
    if (!panel || panel.hidden) return;
    panel.hidden = true;
    removeLayer(activityLayer);
    $("eapActFilterBtn")?.setAttribute("aria-expanded", "false");
    if (sheetInert) setBackgroundInertExcept(panel, false);
    if (restoreFocus) $("eapActFilterBtn")?.focus({ preventScroll: true });
  }

  function setActivityFilter(key, value) {
    S.activity.filters = { ...S.activity.filters, [key]: value };
    paintActivityChips();
    void loadActivity();
  }

  function resetActivityFilters() {
    S.activity.filters = { ...emptyActivityFilters(), search: S.activity.filters.search };
    paintActivityChips();
    if ($("eapActFilterPanel") && !$("eapActFilterPanel").hidden) paintActivityFilterPanel();
    void loadActivity();
  }

  async function loadActivity({ more = false } = {}) {
    const A = S.activity;
    if (more && (A.more === "loading" || A.status !== "ready" || A.items.length >= A.total)) return;
    const body = $("eapActivityBody");
    if (more) A.more = "loading";
    else {
      A.status = "loading";
      A.more = "idle";
      if (body && !A.items.length) body.innerHTML = loadingHtml("Loading activity\u2026");
    }
    paintActivityMore();
    const f = A.filters;
    try {
      const out = await activityRunner.run(() => host.fetchRecentActivity({ ...f, limit: ACTIVITY_PAGE, offset: more ? A.items.length : 0 }));
      if (out === STALE) return;
      const fresh = Array.isArray(out?.items) ? out.items : [];
      A.items = more ? [...A.items, ...fresh] : fresh;
      A.total = Number(out?.total) || A.items.length;
      A.people = Array.isArray(out?.people) ? out.people : [];
      A.status = "ready";
      A.more = "idle";
      if (more) {
        $("eapListScroll")?.querySelector("tbody")?.insertAdjacentHTML("beforeend", fresh.map(activityRowHtml).join(""));
        paintActivityCount();
        paintActivityMore();
        requestAnimationFrame(maybeLoadMore);
        return;
      }
    } catch (err) {
      if (more) { A.more = "error"; paintActivityMore(); return; }
      A.status = "error";
      A.error = await describeError(err, "activity");
    }
    paintActivity();
  }

  function activityRowHtml(it) {
    const open = it.product_id != null;
    return `<tr class="eap-row"${open ? ` data-product="${esc(it.product_id)}"` : ""}><td class="eap-col-when" data-label="When">${esc(M.formatIst(it.at))}</td><th scope="row" data-label="Product">${open ? `<button type="button" class="eap-product-link" data-open-product="${esc(it.product_id)}">${esc(it.product_name || `Product ${it.product_id}`)}</button>` : `<span class="eap-muted">Not about one product</span>`}</th><td data-label="What happened">${esc(it.what)}</td><td data-label="By">${esc(it.person)}</td></tr>`;
  }

  function paintActivityCount() {
    const el = $("eapActCount");
    const A = S.activity;
    if (el) el.textContent = A.status === "ready" ? `${A.items.length} of ${A.total}` : "";
  }

  function paintActivityMore() {
    const el = $("eapActMore");
    if (!el) return;
    el.innerHTML = S.activity.more === "loading" ? "Loading more\u2026" : S.activity.more === "error" ? `Could not load more. <button type="button" class="eap-link" data-eap-act="retry-activity-more">Try again</button>` : "";
  }

  function paintActivity() {
    const A = S.activity;
    const body = $("eapActivityBody");
    if (!body || S.view !== "activity") return;
    paintActivityCount();
    paintActivityChips();
    if (A.status === "error") { body.innerHTML = errorBlockHtml(A.error, "refresh-activity"); return; }
    if (!A.items.length) {
      body.innerHTML = `<div class="eap-empty"><p><strong>No activity found.</strong></p>${activityChips().length || A.filters.search ? `<p class="eap-muted">Try removing a filter or searching for another product.</p>` : ""}</div>`;
      return;
    }
    body.innerHTML = `<div class="eap-table-scroll eap-table-scroll--list" id="eapListScroll"><table class="eap-table eap-table--stack eap-table--products eap-table--activity" aria-label="Activity">
      <thead><tr><th scope="col" class="eap-col-when">When</th><th scope="col">Product</th><th scope="col">What happened</th><th scope="col">By</th></tr></thead>
      <tbody>${A.items.map(activityRowHtml).join("")}</tbody></table><div class="eap-list-more" id="eapActMore" role="status" aria-live="polite"></div></div>`;
    paintActivityMore();
    requestAnimationFrame(maybeLoadMore);
  }

  /* ---------------------------------- portal worklist: the server answer is part of every row ---------------------------------- */
  async function loadWorklistStatus() {
    syncSession();
    const op = beginOp("worklist-status");
    const prev = S.wl;
    S.wl = { ...prev, status: "loading", error: null };
    annotateWorklist();
    try {
      const out = await worklistRunner.run((signal) => readServerStatusMap(api, { signal }));
      if (out === STALE || !sameSession(op)) return;
      S.wl = { status: "ready", byId: out.byId, asOf: out.asOf, total: out.total, truncated: out.truncated, error: null, dirty: false, userId: op.userId, readAt: new Date().toISOString() };
      for (const [id, r] of out.byId) S.serverStatus.set(id, { overall: r.overall, next: r.next, asOf: r.asOf });
    } catch (err) {
      if (!sameSession(op)) return;
      const info = await describeError(err, "worklist-status");
      S.wl = { ...prev, status: "error", error: info };
    }
    annotateWorklist();
  }

  function ensureWorklistChrome() {
    const body = $("worklistBody");
    if (!body) return false;
    const table = body.closest("table");
    const headRow = table?.querySelector("thead tr");
    if (headRow && !headRow.querySelector("#eapWlTh")) headRow.insertAdjacentHTML("beforeend", '<th scope="col" id="eapWlTh">Programme status</th>');
    const wrap = $("worklistTableWrap");
    if (wrap && !$("eapWlNote")) wrap.insertAdjacentHTML("beforebegin", '<div id="eapWlNote" class="eap-wl-note" role="region" aria-label="About the status shown here"></div>');
    return true;
  }

  function worklistNoteHtml() {
    const w = S.wl;
    const lead = "The older review checklist is shown for reference. <strong>Programme status</strong> is the server\u2019s answer and is the only thing that says whether a product is complete.";
    let state;
    if (w.status === "loading" && w.byId.size === 0) state = `${loadingHtml("Reading the server status\u2026")}`;
    else if (w.status === "error") state = `<p class="eap-inline-msg eap-inline-msg--warning" role="alert"><strong>Server status ${w.byId.size ? "could not be refreshed" : "is unavailable"}.</strong> ${w.byId.size ? `Rows show what was read at ${esc(M.formatIst(w.asOf))} and are marked as not refreshed.` : "No row can be shown as complete until it is read."} <button type="button" class="eap-btn eap-btn--secondary eap-btn--sm" data-eap-act="refresh-worklist-status">Try again</button></p>`;
    else if (w.truncated) state = `<p class="eap-inline-msg eap-inline-msg--warning" role="status">Only the first ${esc(w.byId.size)} of ${esc(w.total)} products were read. Other rows say so. <button type="button" class="eap-btn eap-btn--secondary eap-btn--sm" data-eap-act="refresh-worklist-status">Read again</button></p>`;
    else if (w.status === "ready") state = `<p class="eap-muted" role="status">Server status as of ${esc(M.formatIst(w.asOf))}${w.dirty ? " \u2013 a change was just made; refreshing\u2026" : ""}. <button type="button" class="eap-link" data-eap-act="refresh-worklist-status">Refresh</button></p>`;
    else state = "";
    return `<p>${lead}</p>${state}`;
  }

  function annotateWorklist() {
    const body = $("worklistBody");
    if (!body) return;
    ensureWorklistChrome();
    // The legacy "Done" queue means done on the older review checklist, not complete in the programme; the tab says so.
    const doneTab = $("worklistTabs")?.querySelector('[data-worklist-queue="DONE"]');
    const doneText = doneTab?.firstChild;
    if (doneText && doneText.nodeType === 3 && /^\s*Done\b/.test(doneText.data)) {
      doneText.data = doneText.data.replace(/^(\s*)Done\b/, "$1Review done");
      doneTab.title = "Done on the older review checklist. Programme status, shown for each product, says whether it is complete.";
    }
    const note = $("eapWlNote");
    if (note) {
      const html = worklistNoteHtml();
      if (note.dataset.sig !== html) {
        note.innerHTML = html;
        note.dataset.sig = html;
      }
      note.setAttribute("aria-busy", S.wl.status === "loading" ? "true" : "false");
    }
    for (const tr of body.querySelectorAll("tr[data-product-id]")) {
      const id = Number(tr.dataset.productId);
      const legacyDone = host.getWorklistRow?.(id)?.queue === "DONE";
      const a = rowAuthority({ productId: id, wl: S.wl, legacyDone });
      tr.querySelector(".eap-server-flag")?.remove();
      let cell = tr.querySelector("td.eap-wl-cell");
      if (!cell) {
        cell = document.createElement("td");
        cell.className = "eap-wl-cell";
        tr.appendChild(cell);
      }
      const note_ = rowNote(a, { productId: id });
      const sig = `${a.state}|${a.overall}|${a.label}|${a.legacyConflict}|${note_}`;
      if (cell.dataset.sig !== sig) {
        cell.dataset.sig = sig;
        cell.innerHTML = `${badge(a.label, a.tone, { title: a.detail })}${note_ ? `<span class="eap-wl-sub">${esc(note_)}</span>` : ""}`;
      }
      tr.classList.toggle("eap-legacy-conflict", a.legacyConflict);
      if (a.legacyConflict) tr.title = note_;
      tr.dataset.serverState = a.complete ? "complete" : a.state === "ready" ? String(a.overall || "").toLowerCase() : a.state;
      const dots = tr.querySelector(".worklist-dots");
      if (dots) dots.setAttribute("data-legacy", "older review checklist");
    }
  }

  /* ---------------------------------- refresh after a successful write ----------------------------------
   * Every successful write (the existing editing, verification, approval, reopening and terminology actions, plus this
   * page's own prepare / register / verify) marks what it can affect as dirty. One debounced flush then re-reads only what
   * is on screen; the other surfaces re-read when they are next shown. Until then retained data is marked "not refreshed". */
  const REFRESH_DEBOUNCE_MS = 400;
  const ALL_SCOPES = ["workspace", "summary", "inventory", "worklist", "outstanding", "activity", "stale"];

  function invalidate({ productId = null, scopes = ALL_SCOPES } = {}) {
    for (const sc of scopes) S.dirty.add(sc);
    if (S.summary.data && !S.summary.dirty) S.summary = { ...S.summary, dirty: true };
    if (scopes.includes("workspace") && S.ws.productId && (productId == null || Number(productId) === S.ws.productId)) {
      S.ws.dirty = true;
      if (S.ws.data) paintWorkspace();
    }
    if (scopes.includes("worklist") && S.wl.byId.size && !S.wl.dirty) {
      S.wl = { ...S.wl, dirty: true };
      annotateWorklist();
    }
    clearTimeout(S.refreshTimer);
    S.refreshTimer = setTimeout(() => void flushRefresh(), REFRESH_DEBOUNCE_MS);
  }

  async function flushRefresh({ now = false } = {}) {
    clearTimeout(S.refreshTimer);
    if (!S.dirty.size) return;
    syncSession();
    const want = new Set(S.dirty);
    S.dirty.clear();
    const jobs = [];
    const productOpen = host.isProductMode?.() === true;
    const surface = host.currentSurface?.();
    if (want.has("workspace") && productOpen && S.ws.productId) jobs.push(loadWorkspaceReadiness());
    if (!productOpen) {
      if (surface === "programme") {
        if (S.view === "overview" || S.view === "outstanding") jobs.push(loadSummary({ quiet: true }));
        else if (S.view === "products" || S.view === "review") {
          if (want.has("summary") || want.has("stale")) jobs.push(loadSummary({ quiet: true }));
          if (S.view === "review" && S.reviewLane === "stale") jobs.push(loadStaleLane());
          else if (want.has("inventory")) jobs.push(loadList());
        } else if (S.view === "activity") jobs.push(loadActivity());
        else if (S.view === "documents") jobs.push(documentRegister.refresh());
      } else if (surface === "queue" && want.has("worklist")) {
        jobs.push(loadWorklistStatus());
      }
    }
    if (want.has("worklist") && !now) host.refreshAfterWrite?.(); // the legacy worklist rows themselves (queues, next step)
    await Promise.allSettled(jobs);
  }

  /** Entry point for the existing legacy write actions (see onReviewWrite in eaushadhi-review-api.js). */
  function onLegacyWrite(evt) {
    const pid = evt?.productId ?? (host.isProductMode?.() ? S.ws.productId : null);
    invalidate({ productId: pid, scopes: ALL_SCOPES });
  }

  /** The legacy page showed its worklist again (for example Back from a product). Read the server answer for its rows. */
  function onWorklistShown() {
    annotateWorklist();
    void loadWorklistStatus();
  }

  /* ---------------------------------- workspace integration ---------------------------------- */
  function resetWorkspace() {
    S.ws = { productId: null, token: ++wsToken, status: "idle", data: null, error: null, dirty: false };
    readinessRunner.cancel();
  }

  async function onProductOpened(productId) {
    syncSession();
    if (S.ws.productId !== Number(productId)) resetWorkspace();
    S.ws.productId = Number(productId);
    await loadWorkspaceReadiness();
  }

  function onProductClosed() {
    resetWorkspace();
    paintWorkspace();
  }

  async function loadWorkspaceReadiness() {
    syncSession(); // first: a different signed-in user clears the workspace, and only then is the product to read decided
    const id = S.ws.productId;
    if (!id) return;
    const op = beginOp("workspace-readiness");
    S.ws.status = "loading";
    S.ws.error = null;
    paintWorkspace();
    try {
      const out = await readinessRunner.run((signal) => api.fetchReadiness(id, { signal }));
      if (out === STALE || !sameWorkspace(op)) return;
      S.ws.data = out;
      S.ws.status = "ready";
      S.ws.dirty = false;
      S.serverStatus.set(out.product_id, { overall: out.overall_status, next: out.next_required_action, asOf: out.asOf });
    } catch (err) {
      if (!sameWorkspace(op)) return;
      const info = await describeError(err, "readiness");
      if (!sameWorkspace(op)) return; // the product, the session or the workspace changed while the error was being classified
      S.ws.status = "error";
      S.ws.error = info;
    }
    // A request that was waiting for an answer is judged again against every new read, so a stale verdict can never be acted on.
    paintWorkspace();
  }

  function paintWorkspace() {
    const { status, data, error } = S.ws;
    const id = S.ws.productId;
    const tools = { roles: roles(), portalAvailable: portalAvailable() };
    const stat = $("eapWsStatus");
    if (stat) {
      stat.setAttribute("aria-busy", status === "loading" ? "true" : "false");
      if (status === "loading" && !data) stat.innerHTML = loadingHtml("Loading the server status\u2026");
      else if (!data) stat.innerHTML = error ? errorBlockHtml(error, "retry-workspace") : "";
      else stat.innerHTML = `${error ? `<p class="eap-inline-msg eap-inline-msg--warning" role="status">The latest read failed. What is shown below is from ${esc(M.formatIst(data.asOf))} and may be out of date. Actions that depend on it are switched off until it is refreshed.</p>` : ""}${error ? errorBlockHtml(error, "retry-workspace") : ""}${W.statusSummaryHtml(data, { ...tools, changes: host.getChanges?.() || null })}${W.boardHtml(data, { ...tools, detailsCards: host.getDetailsCards?.() || null, compositionCards: host.getCompositionCards?.() || null, qcCards: host.getQcCards?.() || null, changes: host.getChanges?.() || null, copyState: host.getCopyState?.() || null, qcEntryNotNeeded: host.isQcEntryNotNeeded?.() === true })}`;
    }
    if (id) {
      const set = (el, html) => { const e = $(el); if (e) e.innerHTML = html; };
      const o = data ? M.describeOverallStatus(data.overall_status) : null;
      const v = W.productStripValues(data);
      set("eapStripId", v.id ? `ID ${esc(v.id)}` : "");
      set("eapStripClass", esc(host.getLicensedClassification?.() || ""));
      set("eapStripIdentity", v.identity ? pill(v.identity, v.identityTone) : "");
      host.onWorkspacePainted?.();
      set("eapStripStatus", `<span id="eapHeaderStatus" class="eap-header-status">${o ? badge(o.label, o.tone, { title: o.help }) : status === "error" ? badge("Server status unavailable", "neutral") : badge("Checking server status\u2026", "neutral")}</span>`);
    }
  }

  /* ---------------------------------- events ---------------------------------- */
  function onClick(event) {
    const t = event.target instanceof Element ? event.target : null;
    if (!t) return;
    const nav = t.closest("[data-nav]");
    if (nav && (nav.closest("#eaRail") || nav.closest("#eaNavSheet") || nav.closest("#programmeView"))) {
      event.preventDefault();
      void navigate(nav.dataset.nav);
      return;
    }
    const clearAct = t.closest("[data-eap-clear-activity]");
    if (clearAct) { setActivityFilter(clearAct.dataset.eapClearActivity, ""); return; }
    const open = t.closest("[data-open-product]");
    if (open && (open.closest("#programmeView") || open.closest("#eapActivityBody"))) {
      event.preventDefault();
      void openProductFromUi(Number(open.dataset.openProduct), { tab: open.dataset.openTab || null, trigger: open });
      return;
    }
    const rowEl = t.closest("#eapListBody tr.eap-row[data-product], #eapActivityBody tr.eap-row[data-product]");
    if (rowEl && !t.closest("a, button, input, select, textarea, label, summary")) {
      void openProductFromUi(Number(rowEl.dataset.product), { trigger: rowEl.querySelector("[data-open-product]") });
      return;
    }
    const st = t.closest("[data-eap-status]");
    if (st) {
      void openStatusDialog(Number(st.dataset.eapStatus), st);
      return;
    }
    const dr = t.closest("[data-eap-drill]");
    if (dr) {
      let f = {};
      try { f = JSON.parse(dr.dataset.eapDrill); } catch { f = {}; }
      S.reviewLane = "verification";
      void navigate("products", { filters: f, resetFilters: false });
      return;
    }
    const cf = t.closest("[data-eap-clear-filter]");
    if (cf) {
      const key = cf.dataset.eapClearFilter;
      const f = { ...S.list.filters, [key]: "" };
      if (key === "portalStage") f.portalStageState = "";
      applyFilters(f);
      return;
    }
    const act = t.closest("[data-eap-act]");
    if (act) {
      handleAct(act.dataset.eapAct, act);
      return;
    }
    const lane = t.closest("[data-lane]");
    if (lane) {
      S.reviewLane = lane.dataset.lane;
      resetPaging();
      renderListShell("review");
      if (S.reviewLane === "stale") void loadStaleLane();
      else void loadList();
      $("eapLane-" + S.reviewLane)?.focus();
      return;
    }
    const infoBtn = t.closest("[data-eap-info]");
    if (infoBtn) {
      toggleInfo(infoBtn);
      return;
    }
    closeInfo();
    const tabBtn = t.closest("[data-eap-open-tab]");
    if (tabBtn) {
      host.selectTab(tabBtn.dataset.eapOpenTab === "documents" ? "evidence" : tabBtn.dataset.eapOpenTab); // the workspace names its documents tab "evidence"
      return;
    }
    if (t.closest("#eapSearchClear")) {
      const input = $("eapSearch");
      if (input) input.value = "";
      setSearch("");
      input?.focus();
    }
  }

  function paintStaleLane() {
    const note = $("eapStaleLane");
    if (!note || S.view !== "review" || S.reviewLane !== "stale") return;
    note.hidden = false;
    const sm = S.summary;
    $("eapListBody").innerHTML = "";
    if ($("eapCountLine")) $("eapCountLine").textContent = "";

    if (!sm.data && (sm.status === "loading" || sm.status === "idle")) {
      note.innerHTML = loadingHtml("Reading what changed since approval\u2026");
      return;
    }
    if (!sm.data) {
      // A failed read says nothing about how many products changed. It must never look like zero.
      note.innerHTML = `${errorBlockHtml(sm.error || { title: "The summary could not be read", action: "Try again.", class: "UNCLASSIFIED", raw: "" }, "retry-stale")}<p class="eap-muted">This is not the same as \u201cnothing has changed\u201d. The count is unknown until the server answers.</p>`;
      return;
    }
    const codes = (sm.data.blockerBreakdown || []).filter((b) => b.category === "STALE");
    const staleNote = sm.status === "error" || sm.dirty ? `<p class="eap-inline-msg eap-inline-msg--warning" role="status">The latest read failed. This is from ${esc(M.formatIst(sm.data.asOf))} and may be out of date. <button type="button" class="eap-btn eap-btn--secondary eap-btn--sm" data-eap-act="retry-stale">Try again</button></p>` : "";
    note.innerHTML = `${staleNote}${codes.length
      ? `<p class="eap-muted">Choose what changed:</p><div class="eap-chips">${codes.map((b) => `<button type="button" class="eap-chip eap-chip--action" data-eap-drill='${esc(JSON.stringify(M.blockerDrilldown(b.code)))}'>${esc(M.describeBlocker(b).label)} (${esc(b.products)})</button>`).join("")}</div>`
      : `<p class="eap-muted">No product has changed since approval.</p>`}`;
  }

  async function loadStaleLane() {
    if (!$("eapListBody")) return;
    syncSession();
    paintStaleLane();
    if (S.summary.status !== "loading") await loadSummary({ quiet: true });
    paintStaleLane();
  }

  function handleAct(name, el) {
    if (name === "refresh-summary") void loadSummary();
    else if (name === "refresh-list" || name === "retry-list") void loadList();
    else if (name === "refresh-activity") void loadActivity();
    else if (name === "open-activity-filters") ($("eapActFilterPanel")?.hidden ? openActivityFilters() : closeActivityFilters());
    else if (name === "close-activity-filters") closeActivityFilters();
    else if (name === "reset-activity-filters") resetActivityFilters();
    else if (name === "retry-activity-more") { S.activity.more = "idle"; void loadActivity({ more: true }); }
    else if (name === "retry-workspace") void loadWorkspaceReadiness();
    else if (name === "retry-stale") void loadStaleLane();
    else if (name === "refresh-worklist-status") void loadWorklistStatus();
    else if (name === "open-filters") (S.filtersOpen ? closeFilters() : openFilters());
    else if (name === "close-filters") closeFilters();
    else if (name === "apply-filters") applyFilters(readFilterPanel());
    else if (name === "retry-more") { S.list.more = "idle"; void loadMore(); }
    else if (name === "reset-filters-panel") {
      S.list.filters = { ...M.emptyFilters(), search: S.list.filters.search };
      resetPaging();
      paintChips();
      paintFilterPanel();
      void loadList();
    } else if (name === "reset-filters") {
      S.list.filters = M.emptyFilters();
      const s = $("eapSearch");
      if (s) s.value = "";
      closeFilters({ restoreFocus: false });
      resetPaging();
      paintChips();
      $("eapSearchClear")?.setAttribute("hidden", "");
      void loadList();
    }
  }

  function setSearch(value) {
    clearTimeout(S.searchTimer);
    S.list.filters = { ...S.list.filters, search: value.trim() };
    $("eapSearchClear")?.toggleAttribute("hidden", !value);
    resetPaging();
    paintChips();
    void loadList();
  }

  function onInput(event) {
    const t = event.target;
    if (!(t instanceof Element)) return;
    if (t.id === "eapSearch") {
      clearTimeout(S.searchTimer);
      const v = t.value;
      $("eapSearchClear")?.toggleAttribute("hidden", !v);
      S.searchTimer = setTimeout(() => setSearch(v), SEARCH_DEBOUNCE_MS);
    } else if (t.id === "eapActSearch") {
      clearTimeout(S.searchTimer);
      const q = t.value.trim();
      S.searchTimer = setTimeout(() => setActivityFilter("search", q), SEARCH_DEBOUNCE_MS);
    } else if (t.id === "eapOutSearch") {
      S.outstanding.text = t.value;
      paintOutstanding();
    }
  }

  function onChange(event) {
    const t = event.target;
    if (!(t instanceof Element)) return;
    if (t.closest("#eapFilterPanel") && t.matches("select, input")) {
      const id = t.id;
      applyFiltersLive();
      paintFilterPanel();
      $(id)?.focus({ preventScroll: true });
    } else if (t.matches("[data-activity-filter]")) {
      setActivityFilter(t.dataset.activityFilter, t.value);
    } else if (t.id === "eapOutCat") {
      S.outstanding.category = t.value;
      paintOutstanding();
    }
  }

  function onKeydown(event) {
    const t = event.target instanceof Element ? event.target : null;
    if (!t) return;
    if (t.closest("#eaRail") && ["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
      const tabs = [...$("eaRailList").querySelectorAll(".eap-rail-item")];
      const i = tabs.indexOf(document.activeElement);
      if (i < 0) return;
      event.preventDefault();
      const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (i + (event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
      tabs.forEach((x, k) => x.setAttribute("tabindex", k === next ? "0" : "-1"));
      tabs[next].focus();
      return;
    }
    const openList = S.navOpen === "sheet" && t.closest("#eaNavSheet") ? $("eaNavSheetList") : S.navOpen === "tabs" && t.closest("#eapTabSheet") ? $("eapTabSheetList") : null;
    if (openList) {
      const opts = [...openList.querySelectorAll("[role=option]")];
      const i = opts.indexOf(document.activeElement);
      const go = (n) => { opts.forEach((o, k) => o.setAttribute("tabindex", k === n ? "0" : "-1")); opts[n]?.focus(); };
      if (event.key === "ArrowDown") { event.preventDefault(); go(i < 0 ? 0 : (i + 1) % opts.length); }
      else if (event.key === "ArrowUp") { event.preventDefault(); go(i <= 0 ? opts.length - 1 : i - 1); }
      else if (event.key === "Home") { event.preventDefault(); go(0); }
      else if (event.key === "End") { event.preventDefault(); go(opts.length - 1); }
      else if ((event.key === "Enter" || event.key === " ") && i >= 0) { event.preventDefault(); if (opts[i].dataset.tabpick) opts[i].click(); else void navigate(opts[i].dataset.nav); }
      return;
    }
    if (t.matches("[data-lane]") && (event.key === "ArrowRight" || event.key === "ArrowLeft")) {
      const tabs = [...document.querySelectorAll("[data-lane]")];
      const i = tabs.indexOf(t);
      const n = (i + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
      tabs.forEach((x, k) => x.setAttribute("tabindex", k === n ? "0" : "-1"));
      tabs[n].focus();
      event.preventDefault();
      return;
    }
    if (event.key === "Enter" && t.id === "eapSearch") {
      clearTimeout(S.searchTimer);
      setSearch(t.value);
    }
    if (event.key === "/" && !/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && ($("eapSearch") && $("eapSearch").offsetParent !== null) && !document.querySelector(".eap-dialog")) {
      event.preventDefault();
      $("eapSearch").focus();
    }
  }

  function onFocusAway(event) {
    if (!S.filtersOpen || isPhone()) return;
    const panel = $("eapFilterPanel");
    const target = event.relatedTarget;
    if (!panel || !target || panel.contains(target) || target === $("eapFilterBtn")) return;
    // A desktop popover closes when focus moves outside it, without stealing focus back.
    closeFilters({ restoreFocus: false });
    closeActivityFilters({ restoreFocus: false });
  }

  function onDocumentClick(event) {
    if (isPhone()) return;
    const t = event.target instanceof Element ? event.target : null;
    // a control that was just repainted is no longer in the page, so it says nothing about where the click was
    if (t && t.isConnected && !t.closest("#eapActFilterPanel") && !t.closest("#eapActFilterBtn")) closeActivityFilters({ restoreFocus: false });
    if (!S.filtersOpen) return;
    if (t && !t.closest("#eapFilterPanel") && !t.closest("#eapFilterBtn")) closeFilters({ restoreFocus: false });
  }

  /* ---------------------------------- worklist banner (legacy panel) ---------------------------------- */
  /* ---- row details popover (the small "i" next to a checklist row) ---- */
  let infoPop = null;
  let infoBtnEl = null;
  function closeInfo() {
    if (!infoPop) return;
    infoPop.remove();
    infoPop = null;
    if (infoBtnEl) infoBtnEl.setAttribute("aria-expanded", "false");
    infoBtnEl = null;
  }
  function toggleInfo(btn) {
    const same = infoBtnEl === btn;
    closeInfo();
    if (same) return;
    const d = btn.dataset;
    const pop = document.createElement("div");
    pop.className = "eap-info-pop";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", d.infoTitle || "Details");
    pop.innerHTML = `<div class="eap-info-pop-title">${esc(d.infoTitle || "")}</div>${d.infoArea ? `<div class="eap-info-pop-area">${esc(d.infoArea)}</div>` : ""}<p>${esc(d.infoAction || "No further detail.")}</p>${d.infoCode ? `<div class="eap-info-pop-code">${esc(d.infoCode)}</div>` : ""}`;
    document.body.appendChild(pop);
    const r = btn.getBoundingClientRect();
    const w = pop.offsetWidth;
    pop.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w))}px`;
    const below = r.bottom + 6;
    pop.style.top = `${below + pop.offsetHeight > window.innerHeight - 8 ? Math.max(8, r.top - pop.offsetHeight - 6) : below}px`;
    btn.setAttribute("aria-expanded", "true");
    infoPop = pop;
    infoBtnEl = btn;
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && infoPop) {
      e.stopImmediatePropagation();
      e.preventDefault();
      const b = infoBtnEl;
      closeInfo();
      b?.focus();
    }
  }, true);
  window.addEventListener("scroll", closeInfo, true);
  // the explanation closes when attention moves away from it
  document.addEventListener("pointerdown", (e) => {
    if (infoPop && !infoPop.contains(e.target) && !infoBtnEl?.contains(e.target)) closeInfo();
  }, true);
  document.addEventListener("focusin", (e) => {
    if (infoPop && !infoPop.contains(e.target) && !infoBtnEl?.contains(e.target)) closeInfo();
  }, true);

  function wireShell() {
    wireLayerKeys();
    // The product workspace is a full-page modal: Escape closes it through the same guarded button as the close control (unsaved changes still ask first).
    let escHintWasOpen = false; // the composition helper closes itself on Escape; that press must not also close the product
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") escHintWasOpen = !!document.querySelector("#workspacePanel .is-open, #workspacePanel [aria-expanded='true']"); }, true);
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || e.defaultPrevented || escHintWasOpen || !document.body.classList.contains("ea-mode-product") || layerDepth() > 0) return;
      const t = e.target instanceof Element ? e.target : null;
      if (t && t.closest("input, textarea, select, [contenteditable='true']")) return;
      if (document.querySelector(".sasv-modal-backdrop:not([hidden]), #workspacePanel [aria-expanded='true']")) return;
      document.getElementById("backToQueueBtn")?.click();
    });
    $("eaShell")?.addEventListener("click", onClick);
    // narrow screens: the workflow tabs become the same pick-from-a-sheet menu as the module sections; it drives the same tab buttons
    const tabBar = $("workspaceTabs");
    const tabBtn = $("eapTabBtn");
    if (tabBar && tabBtn) {
      const tabName = (b) => (b.querySelector("span:not(.step-no):not(.composition-info-icon)")?.textContent || b.childNodes[0].textContent).trim();
      const paintTabMenu = () => {
        const tabs = [...tabBar.querySelectorAll("[data-tab]")];
        const current = tabs.find((b) => b.getAttribute("aria-selected") === "true") || tabs[0];
        tabBtn.innerHTML = `<span class="sasv-rail-select-name">${esc(tabName(current))}</span>${iconHtml("chevron-down", 16)}`;
        tabBtn.setAttribute("aria-label", `Section: ${tabName(current)}. Change section`);
        $("eapTabSheetList").innerHTML = tabs.map((b) => `<li role="option" data-tabpick="${b.dataset.tab}" aria-selected="${b === current}" tabindex="-1"><span>${esc(tabName(b))}</span></li>`).join("");
      };
      paintTabMenu();
      new MutationObserver(paintTabMenu).observe(tabBar, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-selected"] });
      const openTabs = (open) => { setNavOpen("tabs", open); syncNavLayer(); };
      tabBtn.addEventListener("click", () => openTabs(S.navOpen !== "tabs"));
      $("eapTabSheetClose").addEventListener("click", () => openTabs(false));
      $("eapTabScrim").addEventListener("click", () => openTabs(false));
      $("eapTabSheetList").addEventListener("click", (e) => {
        const pick = e.target.closest("[data-tabpick]");
        if (!pick) return;
        openTabs(false);
        $(`wf-tab-${pick.dataset.tabpick}`)?.click();
      });
    }
    document.addEventListener("click", onDocumentClick, true);
    document.addEventListener("scroll", (e) => { if (e.target instanceof Element && e.target.id === "eapListScroll") maybeLoadMore(); }, true);
    document.addEventListener("input", onInput);
    document.addEventListener("change", onChange);
    document.addEventListener("keydown", onKeydown);
    document.addEventListener("focusout", onFocusAway);
    $("eaRailToggle")?.addEventListener("click", () => { setNavOpen("drawer", S.navOpen !== "drawer"); syncNavLayer(); });
    $("eaNavSelBtn")?.addEventListener("click", () => { setNavOpen("sheet", S.navOpen !== "sheet"); syncNavLayer(); });
    $("eaNavSheetClose")?.addEventListener("click", () => { setNavOpen("sheet", false); syncNavLayer(); });
    $("eaNavScrim")?.addEventListener("click", () => { setNavOpen(S.navOpen, false); syncNavLayer(); });
    window.addEventListener("resize", () => { if (S.navOpen) { setNavOpen(S.navOpen, false, { restoreFocus: false }); syncNavLayer(); } if (S.filtersOpen) closeFilters({ restoreFocus: false }); closeActivityFilters({ restoreFocus: false }); });
    window.addEventListener("hashchange", () => {
      const id = window.location.hash.replace(/^#/, "");
      if (NAV_ITEMS.some((n) => n.id === id && n.kind === "programme") && id !== S.view && !host.isProductMode?.()) void navigate(id);
    });
    window.addEventListener("pagehide", () => resetSensitive());
  }

  function resetSensitive() {
  }

  /** Logout / account switch: drop every in-memory server result, selection, file and idempotency key. */
  function clearOnSignOut() {
    S.gen += 1; // every request started before this moment is now for someone else and will be dropped
    clearTimeout(S.refreshTimer);
    summaryRunner.cancel();
    listRunner.cancel();
    readinessRunner.cancel();
    statusRunner.cancel();
    worklistRunner.cancel();
    S.summary = { status: "idle", data: null, error: null };
    S.list.data = null;
    S.list.status = "idle";
    S.list.more = "idle";
    S.activity = { status: "idle", items: [], total: 0, people: [], error: null, more: "idle", filters: emptyActivityFilters() };
    documentRegister.reset();
    S.staleLane = { status: "idle", error: null };
    S.serverStatus.clear();
    S.wl = emptyWorklistStatus();
    S.dirty.clear();
    S.sessionUser = currentUserId();
    resetWorkspace();
    paintWorkspace();
    annotateWorklist();
  }

  async function start() {
    if (S.started) return;
    S.started = true;
    wireShell();
    renderNav();
    onReviewWrite((event) => onLegacyWrite(event)); // every successful existing write re-reads what it can affect
    const wl = $("worklistBody");
    if (wl && typeof MutationObserver === "function") new MutationObserver(() => annotateWorklist()).observe(wl, { childList: true });
    const wt = $("worklistTabs");
    if (wt && typeof MutationObserver === "function") new MutationObserver(() => annotateWorklist()).observe(wt, { childList: true });
    const hash = window.location.hash.replace(/^#/, "");
    const first = NAV_ITEMS.find((n) => n.id === hash && n.kind === "programme");
    try {
      // Registered before the first read so a sign-out during it is never missed.
      supabase.auth.onAuthStateChange((evt) => {
        if (evt === "SIGNED_OUT" || evt === "USER_UPDATED") clearOnSignOut();
      });
    } catch {
      /* auth listener is a privacy convenience; a failure must not break the page */
    }
    await navigate(first ? first.id : "overview", { focus: false });
  }

  return {
    start,
    navigate,
    renderNav,
    paintWorkspace,
    workspaceItem: () => (S.ws.data && Number(S.ws.productId) === Number(host.selectedProductId?.()) ? S.ws.data : null),
    onProductOpened,
    onProductClosed,
    refreshWorkspace: loadWorkspaceReadiness,
    refreshSummary: () => loadSummary({ quiet: true }),
    restoreOrigin,
    hasOrigin: () => Boolean(S.origin),
    annotateWorklist,
    onLegacyWrite,
    onWorklistShown,
    invalidate,
    flushRefresh,
    clearOnSignOut,
    state: S,
    _api: api,
  };
}
