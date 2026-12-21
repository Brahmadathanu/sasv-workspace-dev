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
  createIdempotencyRegistry,
  createLatestRunner,
  createProgrammeApi,
  inspectSupportPdf,
  prepareFingerprint,
  registerFingerprint,
  supportDocumentStoragePath,
  issueReference,
} from "./eaushadhi-programme-api.js";
import * as M from "./eaushadhi-programme-model.js";
import { announce, badge, confirmDialog, esc, openDialog, pushLayer, removeLayer, setBackgroundInert, skeletonRows, wireLayerKeys } from "./eaushadhi-programme-dom.js";
import * as W from "./eaushadhi-programme-workspace.js";
import { uploadApprovedProductCopyObject } from "./eaushadhi-review-api.js";

export const NAV_ITEMS = Object.freeze([
  { id: "overview", label: "Overview", icon: "chart", kind: "programme" },
  { id: "products", label: "Licensed Products", icon: "package", kind: "programme" },
  { id: "terminology", label: "Terminology", icon: "layers", kind: "terminology" },
  { id: "review", label: "Review", icon: "shield-check", kind: "programme" },
  { id: "portal", label: "Portal Worklist", icon: "factory", kind: "worklist" },
  { id: "outstanding", label: "Outstanding Requirements", icon: "alert-triangle", kind: "programme" },
  { id: "activity", label: "Activity", icon: "activity", kind: "programme" },
]);

const PAGE_SIZES = [25, 50, 100];
const SEARCH_DEBOUNCE_MS = 300;

function makeApi() {
  const base = String(supabase.supabaseUrl || "").replace(/\/$/, "");
  return createProgrammeApi({
    rpc: (name, args, opts) => {
      const q = args === undefined ? supabase.rpc(name) : supabase.rpc(name, args);
      return opts?.signal && typeof q.abortSignal === "function" ? q.abortSignal(opts.signal) : q;
    },
    getAccessToken: async () => {
      const { data } = await supabase.auth.getSession();
      return data?.session?.access_token || null;
    },
    functionsBaseUrl: `${base}/functions/v1`,
    anonKey: String(supabase.supabaseKey || ""),
  });
}

/**
 * @param {object} host callbacks into the legacy page (eaushadhi-review-control.js)
 */
export function createProgrammeUi(host) {
  const $ = (id) => document.getElementById(id);
  const api = host.api || makeApi();
  const keys = createIdempotencyRegistry();
  const summaryRunner = createLatestRunner();
  const listRunner = createLatestRunner();
  const readinessRunner = createLatestRunner();
  const statusRunner = createLatestRunner();

  const S = {
    view: "overview",
    origin: null,
    summary: { status: "idle", data: null, error: null },
    list: { filters: M.emptyFilters(), draft: null, pageSize: 50, cursors: [null], page: 0, status: "idle", data: null, error: null, selected: new Map(), selectMode: false, scroll: 0, focusId: null, mode: "products" },
    reviewLane: "verification",
    outstanding: { category: "", text: "" },
    activity: { status: "idle", data: null, error: null },
    serverStatus: new Map(),
    ws: { productId: null, status: "idle", data: null, error: null, doc: { phase: "idle", reason: "", file: null, inspect: null, uploaded: false }, registered: null },
    busy: false,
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
    return S.view;
  }

  function renderNav() {
    const cur = activeNavId();
    const rail = $("eaRailList");
    if (rail) {
      rail.innerHTML = NAV_ITEMS.map(
        (n) => `<button type="button" class="eap-rail-item${n.id === cur ? " active" : ""}" role="tab" id="eaNav-${n.id}" data-nav="${n.id}" aria-selected="${n.id === cur}" aria-controls="eaMain" tabindex="${n.id === cur ? 0 : -1}"${n.id === cur ? ' aria-current="page"' : ""} aria-label="${esc(n.label)}" title="${esc(n.label)}">${iconHtml(n.icon, 20)}<span class="eap-rail-label">${esc(n.label)}</span></button>`,
      ).join("");
    }
    const current = NAV_ITEMS.find((n) => n.id === cur) || NAV_ITEMS[0];
    const selBtn = $("eaNavSelBtn");
    if (selBtn) {
      selBtn.innerHTML = `${iconHtml(current.icon, 18)}<span class="eap-sel-name">${esc(current.label)}</span>${iconHtml("chevron-down", 16)}`;
      selBtn.setAttribute("aria-label", `Section: ${current.label}, ${NAV_ITEMS.indexOf(current) + 1} of ${NAV_ITEMS.length}. Change section`);
    }
    const sheet = $("eaNavSheetList");
    if (sheet) {
      sheet.innerHTML = NAV_ITEMS.map((n) => `<li role="option" id="eaOpt-${n.id}" data-nav="${n.id}" aria-selected="${n.id === cur}" tabindex="-1">${iconHtml(n.icon, 18)}<span>${esc(n.label)}</span></li>`).join("");
    }
    const toggle = $("eaRailToggle");
    if (toggle && !toggle.firstChild) toggle.innerHTML = '<svg class="sasv-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>';
  }

  function setNavOpen(kind, open, { restoreFocus = true } = {}) {
    const rail = $("eaRail");
    const sheet = $("eaNavSheet");
    const scrim = $("eaNavScrim");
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
      if (sheet) sheet.hidden = !open;
      $("eaNavSelBtn")?.setAttribute("aria-expanded", String(!!open));
    }
    if (scrim) scrim.hidden = !open;
    if (open) {
      const el = drawer ? rail?.querySelector(".eap-rail-item.active, .eap-rail-item") : $("eaNavSheetList")?.querySelector('[aria-selected="true"], [role="option"]');
      el?.focus?.({ preventScroll: true });
      if (!drawer && el) $("eaNavSheetList").querySelectorAll("[role=option]").forEach((o) => o.setAttribute("tabindex", o === el ? "0" : "-1"));
    } else if (restoreFocus) {
      const back = drawer ? $("eaRailToggle") : $("eaNavSelBtn");
      (back && back.offsetParent !== null ? back : S.navTrigger)?.focus?.({ preventScroll: true });
    }
  }

  const navLayer = { el: null, trap: true, close: (o) => setNavOpen(S.navOpen, false, o) };
  function syncNavLayer() {
    removeLayer(navLayer);
    if (S.navOpen) {
      navLayer.el = S.navOpen === "drawer" ? $("eaRail") : $("eaNavSheet");
      pushLayer(navLayer);
    }
  }

  async function navigate(id, opts = {}) {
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
    if (item.kind === "worklist") {
      host.showPortalWorklist();
      renderNav();
      annotateWorklist();
      ensureBlockedStatuses();
      return;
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
    else if (S.view === "products" || S.view === "review") renderListShell(S.view);
    else if (S.view === "outstanding") renderOutstandingShell();
    else if (S.view === "activity") renderActivityShell();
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
    S.summary = { ...S.summary, status: "loading", error: null };
    if (!quiet) paintSummaryViews();
    try {
      const out = await summaryRunner.run((signal) => api.fetchSummary({ signal }));
      if (out === STALE) return;
      S.summary = { status: "ready", data: out, error: null };
    } catch (err) {
      S.summary = { status: "error", data: S.summary.data, error: await describeError(err, "summary") };
    }
    paintSummaryViews();
  }

  function paintSummaryViews() {
    if (S.view === "overview") paintOverview();
    else if (S.view === "outstanding") paintOutstanding();
    else if (S.view === "products" || S.view === "review") paintFilterOptions();
  }

  function renderOverviewShell() {
    view().innerHTML = `<div class="eap-view" data-view="overview">
      <div class="eap-view-head"><div><h2 id="eapViewTitle">Programme overview</h2><p class="eap-muted" id="eapOverviewAsOf"></p></div>
        <div class="eap-view-tools"><button type="button" class="eap-btn eap-btn--secondary" data-eap-act="refresh-summary">${iconHtml("refresh", 16)} Refresh</button></div></div>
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
    $("eapOverviewAsOf").textContent = `Server data as of ${M.formatIst(data.asOf)}`;
    const c = data.counts;
    const total = c.total_licensed_products;
    const order = ["COMPLETE", "PORTAL_ENTRY_PENDING", "PENDING_APPROVAL", "PENDING_VERIFICATION", "MISSING_DATA", "EXECUTION_BLOCKED", "IDENTITY_CONFLICT"];
    const segs = order.map((k) => ({ k, n: data.partition[k], info: M.describeOverallStatus(k) }));
    const bar = total > 0
      ? `<div class="eap-bar" role="img" aria-label="${esc(segs.filter((s) => s.n > 0).map((s) => `${s.info.label}: ${s.n}`).join(", ") || "No products")}">${segs.filter((s) => s.n > 0).map((s) => `<span class="eap-bar-seg eap-tone-${s.info.tone}" style="flex:${s.n} 1 0"></span>`).join("")}</div>`
      : `<p class="eap-muted">There are no licensed products to show.</p>`;
    const partitionRows = segs.map((s) => `<li><span class="eap-swatch eap-tone-${s.info.tone}" aria-hidden="true"></span><span class="eap-part-label">${s.n > 0 ? drill(s.info.label, M.partitionDrilldown(s.k), s.n) : esc(s.info.label)}</span><span class="eap-num">${esc(s.n)}</span></li>`).join("");
    const pct = (k) => M.formatPercent(data.percentages[k]);
    const card = (label, n, { filters, percent, hint } = {}) => `<div class="eap-stat">
        <span class="eap-stat-label">${filters ? drill(label, filters, n) : esc(label)}</span>
        <span class="eap-stat-value">${esc(n)}<span class="eap-stat-of"> of ${esc(total)}</span></span>
        ${percent ? `<span class="eap-stat-pct">${esc(percent)}</span>` : ""}${hint ? `<span class="eap-muted">${esc(hint)}</span>` : ""}</div>`;
    const topBlockers = data.blockerBreakdown.slice(0, 5);
    const unknown = data.unknownFields.length ? `<p class="eap-inline-msg eap-inline-msg--warning" role="status">The server sent fields this page does not display (${esc(data.unknownFields.join(", "))}). They were ignored.</p>` : "";
    body.innerHTML = `${error ? errorBlockHtml(error, "refresh-summary", "") : ""}${unknown}
      <section class="eap-card" aria-labelledby="eapPartT"><h3 id="eapPartT">Where every licensed product stands</h3>
        <p class="eap-muted">${esc(total)} licensed products. Each product is counted once.</p>${bar}<ul class="eap-partition">${partitionRows}</ul>
        ${c.fully_complete_count === 0 ? `<p class="eap-muted">No product is complete yet. A product is complete only when Product Details, Composition and QC Register are all verified on the portal, with nothing outstanding.</p>` : ""}</section>
      <section class="eap-card" aria-labelledby="eapProgT"><h3 id="eapProgT">Progress by step</h3>
        <p class="eap-muted">A product can count in several rows here, so these numbers must not be added together.</p>
        <div class="eap-stat-grid">
          ${card("Source data complete", c.source_complete_count, { percent: pct("source_complete") })}
          ${card("Verified by a reviewer", c.verification_complete_count, { percent: pct("verification_complete") })}
          ${card("Approved", c.approval_complete_count, { percent: pct("approval_complete") })}
          ${card("Ready for portal entry (all steps)", c.portal_ready_count, { filters: { readiness: "PORTAL_READY" } })}
          ${card("Product Details verified on portal", c.product_details_verified_count, { filters: M.SUMMARY_DRILLDOWNS.product_details_verified_count })}
          ${card("Composition verified on portal", c.composition_verified_count, { filters: M.SUMMARY_DRILLDOWNS.composition_verified_count })}
          ${card("QC Register verified on portal", c.qc_register_verified_count, { filters: M.SUMMARY_DRILLDOWNS.qc_register_verified_count })}
          ${card("Fully complete", c.fully_complete_count, { filters: { readiness: "COMPLETE" }, percent: pct("fully_complete") })}
        </div></section>
      <section class="eap-card" aria-labelledby="eapReadyT"><h3 id="eapReadyT">Data ready for portal entry, by stage</h3>
        <p class="eap-muted">Ready means the data is prepared and approved. It does not mean entry is authorised.</p>
        <ul class="eap-plain">${[["Product Details", data.stagePortalReady.product_details], ["Composition", data.stagePortalReady.composition], ["QC Register", data.stagePortalReady.qc_register]].map(([l, n]) => `<li><span>${esc(l)}</span><strong class="eap-num">${esc(n)}</strong></li>`).join("")}
        <li><span>Products with a portal run in progress</span><strong class="eap-num">${esc(c.active_run_product_count)}</strong></li></ul></section>
      <section class="eap-card" aria-labelledby="eapTopT"><h3 id="eapTopT">Biggest outstanding requirements</h3>
        <p class="eap-muted">Products can have several requirements, so counts overlap.</p>
        ${topBlockers.length ? `<ul class="eap-plain">${topBlockers.map((b) => { const d = M.describeBlocker(b); return `<li><span>${drill(d.label, M.blockerDrilldown(b.code), b.products)}<span class="eap-sub">${esc(d.categoryLabel)}</span></span><strong class="eap-num">${esc(b.products)}</strong></li>`; }).join("")}</ul>
        <button type="button" class="eap-btn eap-btn--secondary" data-nav="outstanding">See all requirements</button>` : `<p class="eap-muted">Nothing is outstanding.</p>`}</section>
      <section class="eap-card" aria-labelledby="eapClassT"><h3 id="eapClassT">By system and class</h3>
        <div class="eap-table-scroll"><table class="eap-table eap-table--stack"><thead><tr><th scope="col">System</th><th scope="col">Class</th><th scope="col" class="eap-r">Products</th><th scope="col" class="eap-r">Fully complete</th></tr></thead><tbody>${data.classificationBreakdown.map((r) => `<tr><td data-label="System">${esc(r.system_of_medicine)}</td><td data-label="Class">${esc(r.classification)}</td><td class="eap-r" data-label="Products">${esc(r.total)}</td><td class="eap-r" data-label="Fully complete">${esc(r.fully_complete)}</td></tr>`).join("")}</tbody></table></div></section>
      <p class="eap-muted eap-note">These figures are operational completion read from the server. Programme engineering milestones are tracked separately and are not shown here.</p>`;
  }

  /* ---- product list (Licensed Products / Review) ---- */
  function laneDefs() {
    return [
      { id: "verification", label: "Awaiting verification", filters: { readiness: "PENDING_VERIFICATION" }, help: "Data is in place. A reviewer must verify it." },
      { id: "approval", label: "Awaiting approval", filters: { readiness: "PENDING_APPROVAL" }, help: "Verified data needs an approver who did not save it." },
      { id: "stale", label: "Changed since approval", filters: null, help: "Content changed after it was approved. It must be re-verified." },
    ];
  }

  function renderListShell(which) {
    const L = S.list;
    L.mode = which;
    const isReview = which === "review";
    const lanes = laneDefs();
    const lane = lanes.find((l) => l.id === S.reviewLane) || lanes[0];
    if (isReview && lane.filters) L.filters = { ...M.emptyFilters(), search: L.filters.search, ...lane.filters };
    view().innerHTML = `<div class="eap-view" data-view="${which}">
      <div class="eap-view-head"><div><h2 id="eapViewTitle">${isReview ? "Review" : "Licensed products"}</h2>
        <p class="eap-muted" id="eapListSub">${isReview ? "Products that need a person to verify or approve something. Open one to go straight to the section." : "Every licensed product, with its status, three portal stages and next step."}</p></div>
        <div class="eap-view-tools"><button type="button" class="eap-btn eap-btn--secondary" data-eap-act="refresh-list">${iconHtml("refresh", 16)} Refresh</button></div></div>
      ${isReview ? `<div class="eap-tabs" role="tablist" aria-label="Review lane">${lanes.map((l) => `<button type="button" class="eap-tab${l.id === lane.id ? " active" : ""}" role="tab" id="eapLane-${l.id}" data-lane="${l.id}" aria-selected="${l.id === lane.id}" tabindex="${l.id === lane.id ? 0 : -1}">${esc(l.label)}</button>`).join("")}</div>
        <p class="eap-muted" id="eapLaneHelp">${esc(lane.help)}</p><div id="eapStaleLane" ${lane.id === "stale" ? "" : "hidden"}></div>` : ""}
      <div class="eap-toolbar" role="search">
        <button type="button" class="eap-btn eap-btn--secondary eap-filter-btn" id="eapFilterBtn" aria-haspopup="dialog" aria-expanded="false" aria-controls="eapFilterPanel" data-eap-act="open-filters">${iconHtml("filter", 16)}<span>Filters</span><span class="eap-count" id="eapFilterCount" hidden></span></button>
        <div class="eap-search"><label class="eap-sr-only" for="eapSearch">Search by product name or ID</label>${iconHtml("search", 16)}<input id="eapSearch" type="search" inputmode="search" autocomplete="off" placeholder="Search name or ID" value="${esc(L.filters.search)}" /><button type="button" class="eap-icon-btn" id="eapSearchClear" aria-label="Clear search" ${L.filters.search ? "" : "hidden"}>\u2715</button></div>
        <div class="eap-toolbar-actions" id="eapToolbarActions"></div>
        <div id="eapFilterPanel" class="eap-filter-panel" role="dialog" aria-labelledby="eapFilterTitle" aria-modal="false" tabindex="-1" hidden></div></div>
      <div id="eapChips" class="eap-chips" aria-label="Active filters"></div>
      <div id="eapSelectionBar" class="eap-selection" hidden></div>
      <p id="eapCountLine" class="eap-count-line" role="status" aria-live="polite"></p>
      <div class="eap-list-wrap" id="eapListWrap"><div id="eapListBody"></div></div>
      <nav class="eap-pager" id="eapPager" aria-label="Pages"></nav>
      </div>`;
    paintToolbarActions();
    paintChips();
    paintSelectionBar();
    paintFilterOptions();
  }

  function paintToolbarActions() {
    const host_ = $("eapToolbarActions");
    if (!host_) return;
    const L = S.list;
    if (!canEdit()) {
      host_.innerHTML = `<span class="eap-muted eap-viewer-note">View-only access</span>`;
      return;
    }
    host_.innerHTML = `<button type="button" class="eap-btn eap-btn--secondary" data-eap-act="toggle-select" aria-pressed="${L.selectMode}">${L.selectMode ? "Done selecting" : "Select products to prepare"}</button>`;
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
    const f = S.list.draft || S.list.filters;
    const o = optionsFromSummary();
    const sel = (id, label, opts, val) => `<label class="eap-field"><span>${esc(label)}</span><select id="${id}" class="eap-control"><option value="">Any</option>${opts.map(([v, t]) => `<option value="${esc(v)}"${String(val) === String(v) ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
    const status = [...OVERALL_STATUSES.map((k) => [k, M.describeOverallStatus(k).label]), ["PORTAL_READY", "Ready for portal entry (all steps)"]];
    const stageOpts = [["PRODUCT_DETAILS", "Product Details"], ["COMPOSITION", "Composition"], ["QC_REGISTER", "QC Register"]];
    panel.innerHTML = `<div class="eap-filter-inner"><div class="eap-filter-head"><h3 id="eapFilterTitle">Filters</h3><button type="button" class="eap-icon-btn eap-icon-btn--lg" data-eap-act="close-filters" aria-label="Close filters">\u2715</button></div>
      <div class="eap-filter-fields">
        ${sel("eapFStatus", "Status", status, f.readiness)}
        ${sel("eapFStage", "Portal stage", stageOpts, f.portalStage)}
        ${sel("eapFStageState", "Portal stage state", [["VERIFIED", "Verified on portal"], ["NOT_VERIFIED", "Not verified"]], f.portalStageState)}
        ${sel("eapFSystem", "System of medicine", o.systems.map((s) => [s, s]), f.system)}
        ${sel("eapFClass", "Class", o.classes.map((s) => [s, s]), f.classification)}
        ${o.blockers.length ? sel("eapFBlocker", "Outstanding requirement", o.blockers.map((b) => [b.code, `${M.describeBlocker(b).label} (${b.products})`]), f.blocker) : `<label class="eap-field"><span>Outstanding requirement (code)</span><input id="eapFBlocker" class="eap-control" value="${esc(f.blocker)}" autocomplete="off" /></label>`}
        <label class="eap-field"><span>Product ID</span><input id="eapFProductId" class="eap-control" inputmode="numeric" pattern="[0-9]*" value="${esc(f.productId)}" autocomplete="off" /></label>
      </div>
      <p class="eap-muted eap-note" id="eapFilterNote">${S.list.mode === "review" ? "In Review, the lane chosen above decides the status." : ""}</p>
      <div class="eap-filter-foot"><button type="button" class="eap-btn eap-btn--quiet" data-eap-act="reset-filters-panel">Reset</button><button type="button" class="eap-btn eap-btn--primary" data-eap-act="apply-filters">Done</button></div></div>`;
  }

  const filterLayer = { el: null, trap: false, close: (o) => closeFilters(o) };
  function isPhone() {
    return window.matchMedia("(max-width: 640px)").matches;
  }

  function openFilters() {
    const panel = $("eapFilterPanel");
    if (!panel) return;
    S.list.draft = { ...S.list.filters };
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
    d.readiness = S.list.mode === "review" && laneDefs().find((l) => l.id === S.reviewLane)?.filters ? d.readiness : v("eapFStatus");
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

  function resetPaging() {
    S.list.cursors = [null];
    S.list.page = 0;
    S.list.scroll = 0;
  }

  async function loadList() {
    const L = S.list;
    L.status = "loading";
    L.error = null;
    paintList();
    const cursor = L.cursors[L.page] ?? null;
    try {
      const out = await listRunner.run((signal) => api.fetchInventory(L.filters, { limit: L.pageSize, afterProductId: cursor }, { signal }));
      if (out === STALE) return;
      L.data = out;
      L.status = "ready";
      for (const it of out.items) S.serverStatus.set(it.product_id, { overall: it.overall_status, next: it.next_required_action, asOf: out.asOf });
      if (L.page + 1 < L.cursors.length) L.cursors.length = L.page + 1;
      if (out.nextCursor != null) L.cursors[L.page + 1] = out.nextCursor;
    } catch (err) {
      L.status = "error";
      L.error = await describeError(err, "inventory");
    }
    paintList();
    if (L.restoreFocus != null) {
      const el = $("eapListBody")?.querySelector(`[data-open-product="${L.restoreFocus}"]`);
      if (el) el.focus({ preventScroll: true });
      L.restoreFocus = null;
    }
    announce(L.status === "ready" ? `${L.data.total} products match` : "The product list could not be loaded");
  }

  function paintList() {
    const L = S.list;
    const body = $("eapListBody");
    if (!body) return;
    const count = $("eapCountLine");
    $("eapListWrap")?.setAttribute("aria-busy", L.status === "loading" ? "true" : "false");
    if (L.status === "loading" && !L.data) {
      body.innerHTML = `<table class="eap-table"><tbody>${skeletonRows(6, 5)}</tbody></table>`;
      if (count) count.textContent = "Loading\u2026";
      return;
    }
    if (L.status === "error") {
      body.innerHTML = errorBlockHtml(L.error, "retry-list");
      if (count) count.textContent = "";
      paintPager();
      return;
    }
    const data = L.data;
    if (!data) return;
    const start = L.page * L.pageSize;
    if (count) count.textContent = data.total === 0 ? "No products match these filters." : `Showing ${start + 1}\u2013${start + data.returned} of ${data.total} matching products as of ${M.formatIst(data.asOf)}`;
    if (!data.items.length) {
      body.innerHTML = `<div class="eap-empty"><p><strong>No products match.</strong></p><p class="eap-muted">Try removing a filter or searching by a different name or ID.</p>${M.activeFilterCount(L.filters) || L.filters.search ? `<button type="button" class="eap-btn eap-btn--secondary" data-eap-act="reset-filters">Clear filters and search</button>` : ""}</div>`;
      paintPager();
      return;
    }
    const sel = L.selectMode && canEdit();
    const rows = data.items.map((it) => productRowHtml(it, sel)).join("");
    body.innerHTML = `${L.status === "loading" ? '<div class="eap-loading eap-loading--inline" role="status">Updating\u2026</div>' : ""}<div class="eap-table-scroll eap-table-scroll--list" id="eapListScroll"><table class="eap-table eap-table--stack eap-table--products" aria-label="Licensed products">
      <thead><tr>${sel ? `<th scope="col" class="eap-check"><input type="checkbox" id="eapSelectPage" aria-label="Select all products on this page" ${data.items.every((i) => L.selected.has(i.product_id)) ? "checked" : ""}></th>` : ""}<th scope="col">Product</th><th scope="col">Status</th><th scope="col">Product Details</th><th scope="col">Composition</th><th scope="col">QC Register</th><th scope="col">Documents</th><th scope="col">Next step</th></tr></thead>
      <tbody>${rows}</tbody></table></div>${data.unknownFields.length ? `<p class="eap-muted eap-note">The server sent extra fields that are not shown (${esc(data.unknownFields.join(", "))}).</p>` : ""}`;
    paintSelectionBar();
    paintPager();
    if (L.focusId) {
      $("eapListBody")?.querySelector(`[data-open-product="${L.focusId}"]`)?.focus({ preventScroll: true });
      L.focusId = null;
    }
  }

  function stageChip(stage) {
    const s = M.describeStage(stage);
    if (!s) return "";
    const tone = s.portalVerified ? "success" : s.approval.code === "STALE" ? "warning" : s.approval.code === "APPROVED" ? "info" : "neutral";
    const label = s.portalVerified ? "Verified on portal" : s.approval.code === "APPROVED" ? "Approved" : s.approval.label;
    return `${badge(label, tone)}`;
  }

  function productRowHtml(it, selectMode) {
    const overall = M.describeOverallStatus(it.overall_status);
    const next = M.describeNextAction(it.next_required_action);
    const doc = W.documentsStateOf(it);
    const checked = S.list.selected.has(it.product_id);
    const docBadge = doc.isProprietary ? badge(doc.support.label === "Verified" ? "Documents verified" : doc.support.label, doc.support.tone) : badge(doc.approved.label, doc.approved.tone);
    return `<tr class="eap-row${checked ? " is-selected" : ""}" data-product="${it.product_id}">
      ${selectMode ? `<td class="eap-check" data-label="Select"><input type="checkbox" data-select-product="${it.product_id}" data-select-name="${esc(it.canonical_product_name)}" aria-label="Select ${esc(it.canonical_product_name)}" ${checked ? "checked" : ""}></td>` : ""}
      <th scope="row" data-label="Product"><button type="button" class="eap-product-link" data-open-product="${it.product_id}"><span class="eap-product-name">${esc(it.canonical_product_name || `Product ${it.product_id}`)}</span></button><span class="eap-sub">ID ${esc(it.product_id)} \u00b7 ${esc(it.system_of_medicine || "System not recorded")} \u00b7 ${esc(it.classification || "Class not recorded")}</span></th>
      <td data-label="Status">${badge(overall.label, overall.tone, { title: overall.help })}</td>
      <td data-label="Product Details">${stageChip(it.product_details)}</td>
      <td data-label="Composition">${stageChip(it.composition)}</td>
      <td data-label="QC Register">${stageChip(it.qc_register)}</td>
      <td data-label="Documents">${docBadge}</td>
      <td data-label="Next step"><span class="eap-next-cell">${esc(next.label)}</span>${it.blockers.length ? `<button type="button" class="eap-link eap-why" data-eap-status="${it.product_id}">${esc(it.blockers.length)} outstanding \u2013 why?</button>` : ""}${reviewSectionLink(it)}</td>
    </tr>`;
  }

  function reviewSectionLink(it) {
    if (S.list.mode !== "review") return "";
    const blocker = it.blockers.find((b) => /AWAITING|STALE|CHANGED/.test(b.code));
    if (!blocker) return "";
    const tab = /^PRODUCT_DETAILS/.test(blocker.code) ? "details" : /^COMPOSITION/.test(blocker.code) ? "composition" : /^QC/.test(blocker.code) ? "qc" : "overview";
    const names = { details: "Product Details", composition: "Composition", qc: "QC Register", overview: "Overview" };
    return `<button type="button" class="eap-btn eap-btn--primary eap-btn--sm" data-open-product="${it.product_id}" data-open-tab="${tab}">Open ${esc(names[tab])}</button>`;
  }

  function paintPager() {
    const L = S.list;
    const el = $("eapPager");
    if (!el) return;
    const d = L.data;
    if (!d || L.status === "error" || d.total <= L.pageSize) {
      el.innerHTML = d && d.total > 0 ? "" : "";
      if (d && d.total > 0) el.innerHTML = `<label class="eap-field eap-inline"><span>Per page</span><select id="eapPageSize" class="eap-control">${PAGE_SIZES.map((n) => `<option value="${n}"${n === L.pageSize ? " selected" : ""}>${n}</option>`).join("")}</select></label>`;
      return;
    }
    const pages = Math.max(1, Math.ceil(d.total / L.pageSize));
    const hasNext = L.cursors[L.page + 1] != null && (L.page + 1) * L.pageSize < d.total;
    el.innerHTML = `<button type="button" class="eap-btn eap-btn--secondary" data-eap-act="prev-page" ${L.page === 0 ? "disabled" : ""}>Previous</button>
      <span class="eap-muted" aria-live="polite">Page ${L.page + 1} of ${pages}</span>
      <button type="button" class="eap-btn eap-btn--secondary" data-eap-act="next-page" ${hasNext ? "" : "disabled"}>Next</button>
      <label class="eap-field eap-inline"><span>Per page</span><select id="eapPageSize" class="eap-control">${PAGE_SIZES.map((n) => `<option value="${n}"${n === L.pageSize ? " selected" : ""}>${n}</option>`).join("")}</select></label>`;
  }

  /* ---- selection + bulk preparation ---- */
  function paintSelectionBar() {
    const bar = $("eapSelectionBar");
    if (!bar) return;
    const L = S.list;
    if (!L.selectMode || !canEdit()) {
      bar.hidden = true;
      return;
    }
    const n = L.selected.size;
    bar.hidden = false;
    bar.innerHTML = `<span><strong>${n}</strong> ${n === 1 ? "product" : "products"} selected${n ? " (kept as you change pages)" : ""}. Only the products you tick are used.</span>
      <span class="eap-actions"><button type="button" class="eap-btn eap-btn--quiet" data-eap-act="clear-selection" ${n ? "" : "disabled"}>Clear selection</button>
      <button type="button" class="eap-btn eap-btn--primary" data-eap-act="open-prepare" ${n >= 1 && n <= 500 ? "" : "disabled"} aria-describedby="eapSelNeed">Prepare review rows\u2026</button></span>
      <span id="eapSelNeed" class="eap-disabled-reason">${n === 0 ? "Tick at least one product." : n > 500 ? "Select at most 500 products per request." : ""}</span>`;
  }

  function prepareDialog(ids, { returnFocus, names = [] } = {}) {
    const n = ids.length;
    const sample = names.slice(0, 6);
    openDialog({
      title: `Prepare review rows for ${n} ${n === 1 ? "product" : "products"}`,
      returnFocus,
      initialFocus: "#eapPrepReason",
      bodyHtml: `<p>This creates empty <strong>pending</strong> review rows for the ${n === 1 ? "product" : `<strong>${n}</strong> products`} you selected, so they can be reviewed. It does <strong>not</strong> verify, approve or enter anything, and it never changes a row that already exists.</p>
        ${sample.length ? `<p class="eap-muted">${esc(sample.join(", "))}${n > sample.length ? ` and ${n - sample.length} more` : ""}.</p>` : ""}
        <label class="eap-field"><span>Why are you preparing these? (at least 10 characters)</span><textarea id="eapPrepReason" rows="3" maxlength="500" data-autofocus></textarea></label>
        <p id="eapPrepNeed" class="eap-disabled-reason">Enter a reason of at least 10 characters.</p><div id="eapPrepOut" aria-live="polite"></div>`,
      actions: [
        { id: "cancel", label: "Cancel", onClick: (c) => c.close({ restoreFocus: true }) },
        {
          id: "go",
          label: `Prepare ${n} ${n === 1 ? "product" : "products"}`,
          primary: true,
          disabled: true,
          onClick: async (c) => {
            const reason = c.q("#eapPrepReason").value;
            const fingerprint = prepareFingerprint(ids, reason);
            const key = keys.keyFor(fingerprint);
            c.setBusy(true);
            c.q("#eapPrepOut").innerHTML = loadingHtml("Preparing\u2026 please wait.");
            try {
              const res = await api.prepareStageRows({ productIds: ids, reason, idempotencyKey: key });
              keys.release(fingerprint);
              for (const id of res.eligible) S.list.selected.delete(id);
              c.setBusy(false);
              showPrepareResult(c, res, ids.length);
              void loadSummary({ quiet: true });
              void loadList();
              host.refreshAfterWrite?.();
            } catch (err) {
              c.setBusy(false);
              const info = await describeError(err, "prepare");
              const unknown = !err?.sqlstate && err?.name === "ProgrammeRequestError";
              if (!unknown) keys.release(fingerprint);
              c.q("#eapPrepOut").innerHTML = errorBlockHtml(info, "", unknown ? `<p class="eap-muted">The outcome is unknown. Pressing the button again repeats exactly this request with the same key, so it cannot create duplicates.</p>` : "");
              if (info.refresh) void loadList();
            }
          },
        },
      ],
      onOpen: (c) => {
        const ta = c.q("#eapPrepReason");
        ta.addEventListener("input", () => {
          const ok = ta.value.trim().length >= 10;
          c.action("go").disabled = !ok;
          c.q("#eapPrepNeed").textContent = ok ? "" : "Enter a reason of at least 10 characters.";
        });
      },
    });
  }

  function showPrepareResult(c, res, requested) {
    const created = res.created;
    c.q(".eap-dialog-title").textContent = res.replayed ? "Already prepared (same request replayed)" : "Preparation finished";
    c.body.innerHTML = `${res.replayed ? `<p class="eap-inline-msg eap-inline-msg--info">This exact request was already applied earlier. Nothing new was created now.</p>` : ""}
      <ul class="eap-plain"><li><span>Products requested</span><strong class="eap-num">${esc(res.requested.length)}</strong></li>
      <li><span>Products prepared</span><strong class="eap-num">${esc(res.eligible.length)}</strong></li>
      <li><span>Products skipped</span><strong class="eap-num">${esc(res.skipped.length)}</strong></li></ul>
      <h4>New rows created</h4><ul class="eap-plain"><li><span>Workflow rows</span><strong class="eap-num">${esc(created.workflow)}</strong></li><li><span>Product Details review rows</span><strong class="eap-num">${esc(created.product_review)}</strong></li><li><span>Classification review rows</span><strong class="eap-num">${esc(created.classification_review)}</strong></li><li><span>Composition line review rows</span><strong class="eap-num">${esc(created.line_review)}</strong></li></ul>
      <p>${esc(res.preservedVerifiedRows)} already-verified rows were left untouched.</p>
      ${res.skipped.length ? `<h4>Skipped products</h4><div class="eap-table-scroll"><table class="eap-table"><thead><tr><th scope="col">Product ID</th><th scope="col">Reason</th></tr></thead><tbody>${res.skipped.map((s) => `<tr><td>${esc(s.product_id)}</td><td>${esc(M.describeSkipReason(s.reason))}</td></tr>`).join("")}</tbody></table></div>` : ""}
      <p class="eap-muted">Nothing was verified, approved or entered on the portal.</p>`;
    const foot = c.el.querySelector(".eap-dialog-foot");
    foot.innerHTML = `<button type="button" class="eap-btn eap-btn--primary" data-dlg-action="done">Close</button>`;
    foot.querySelector("button").addEventListener("click", () => c.close({ restoreFocus: true }));
    foot.querySelector("button").focus();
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
      const next = M.describeNextAction(item.next_required_action);
      ctx.body.innerHTML = `${W.statusSummaryHtml(item, { roles: roles(), portalAvailable: portalAvailable(), freshness: `As of ${M.formatIst(item.asOf)}` })}
        <h4>Outstanding</h4>${W.blockersHtml(item)}<h4>Portal stages</h4>${W.stageMatrixHtml(item, { portalAvailable: portalAvailable() })}${W.techDrawerHtml(item)}`;
      const foot = ctx.el.querySelector(".eap-dialog-foot");
      const prepare = item.next_required_action === "PREPARE_SOURCE_DATA" && canEdit();
      foot.innerHTML = `<button type="button" class="eap-btn eap-btn--secondary" data-dlg-action="close">Close</button>
        ${prepare ? `<button type="button" class="eap-btn eap-btn--secondary" data-dlg-action="prepare">Prepare review rows\u2026</button>` : ""}
        <button type="button" class="eap-btn eap-btn--primary" data-dlg-action="open">Open product${next.tab && next.tab !== "overview" ? ` \u2013 ${esc(next.label)}` : ""}</button>`;
      foot.querySelector('[data-dlg-action="close"]').addEventListener("click", () => ctx.close({ restoreFocus: true }));
      foot.querySelector('[data-dlg-action="open"]').addEventListener("click", () => {
        ctx.close({ restoreFocus: false });
        void openProductFromUi(productId, { tab: next.tab, trigger });
      });
      foot.querySelector('[data-dlg-action="prepare"]')?.addEventListener("click", () => {
        ctx.close({ restoreFocus: false });
        prepareDialog([productId], { returnFocus: trigger, names: [item.canonical_product_name] });
      });
      ctx.body.querySelector("[data-eap-copy-tech]")?.addEventListener("click", () => copyTech(item));
    } catch (err) {
      const info = await describeError(err, "readiness");
      ctx.body.innerHTML = errorBlockHtml(info, "", "");
    }
  }

  async function copyTech(item) {
    try {
      await navigator.clipboard.writeText(W.techDetailsText(item));
      host.toast?.("Technical details copied.", "success");
    } catch {
      host.toast?.("Could not copy. Select the text and copy it by hand.", "warning");
    }
  }

  /* ---- open product ---- */
  async function openProductFromUi(productId, { tab = null, trigger = null } = {}) {
    const wrap = $("eapListScroll");
    S.origin = { view: S.view, scroll: wrap ? wrap.scrollTop : 0, focusId: productId, page: S.list.page };
    host.setBackLabel?.(S.view === "review" ? "Back to review" : S.view === "outstanding" ? "Back to requirements" : "Back to licensed products");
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
    if (origin.view === "products" || origin.view === "review") {
      renderListShell(origin.view);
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
      <div class="eap-view-head"><div><h2 id="eapViewTitle">Outstanding requirements</h2><p class="eap-muted">Every requirement that is stopping products from being complete, with what to do about it. A product can have several, so counts overlap.</p></div>
        <div class="eap-view-tools"><button type="button" class="eap-btn eap-btn--secondary" data-eap-act="refresh-summary">${iconHtml("refresh", 16)} Refresh</button></div></div>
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
    body.innerHTML = `<p class="eap-muted" role="status">${rows.length} ${rows.length === 1 ? "requirement" : "requirements"} \u00b7 as of ${esc(M.formatIst(data.asOf))}</p>
      <div class="eap-table-scroll"><table class="eap-table eap-table--stack"><thead><tr><th scope="col">Area</th><th scope="col">Requirement</th><th scope="col">What to do</th><th scope="col" class="eap-r">Products</th><th scope="col"><span class="eap-sr-only">Action</span></th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td data-label="Area">${badge(r.d.categoryLabel, r.d.tone)}</td><th scope="row" data-label="Requirement">${esc(r.d.label)}<code class="eap-code">${esc(r.category)}:${esc(r.code)}</code></th><td data-label="What to do">${esc(r.d.action)}</td><td class="eap-r" data-label="Products"><strong>${esc(r.products)}</strong></td><td><button type="button" class="eap-btn eap-btn--secondary eap-btn--sm" data-eap-drill='${esc(JSON.stringify(M.blockerDrilldown(r.code)))}'>View products</button></td></tr>`).join("")}</tbody></table></div>`;
  }

  /* ---- activity ---- */
  function renderActivityShell() {
    view().innerHTML = `<div class="eap-view" data-view="activity">
      <div class="eap-view-head"><div><h2 id="eapViewTitle">Activity</h2><p class="eap-muted">Recent changes you are allowed to read. Read-only.</p></div>
        <div class="eap-view-tools"><button type="button" class="eap-btn eap-btn--secondary" data-eap-act="refresh-activity">${iconHtml("refresh", 16)} Refresh</button></div></div>
      <div id="eapActivityBody" aria-live="polite">${loadingHtml("Loading activity\u2026")}</div></div>`;
  }

  async function loadActivity() {
    S.activity.status = "loading";
    try {
      const rows = await host.fetchRecentActivity();
      S.activity = { status: "ready", data: rows, error: null, at: new Date().toISOString() };
    } catch (err) {
      S.activity = { status: "error", data: null, error: await describeError(err, "activity") };
    }
    const body = $("eapActivityBody");
    if (!body || S.view !== "activity") return;
    if (S.activity.status === "error") {
      body.innerHTML = errorBlockHtml(S.activity.error, "refresh-activity");
      return;
    }
    const rows = S.activity.data || [];
    body.innerHTML = `<p class="eap-inline-msg eap-inline-msg--info" role="note">A full history of every change is not available yet: the server has no read endpoint for the audit trail. This list shows products by when their review record last changed, from the existing worklist. Open a product and use its History tab for details. Audit records are never edited or removed.</p>
      <p class="eap-muted" role="status">Read at ${esc(M.formatIst(S.activity.at))}</p>
      ${rows.length ? `<div class="eap-table-scroll"><table class="eap-table eap-table--stack"><thead><tr><th scope="col">Product</th><th scope="col">Last updated (IST)</th><th scope="col">Server status</th><th scope="col"><span class="eap-sr-only">Open</span></th></tr></thead><tbody>${rows.slice(0, 50).map((r) => { const s = S.serverStatus.get(r.product_id); const o = s ? M.describeOverallStatus(s.overall) : null; return `<tr><th scope="row" data-label="Product"><span class="eap-product-name">${esc(r.product_name || `Product ${r.product_id}`)}</span><span class="eap-sub">ID ${esc(r.product_id)}</span></th><td data-label="Last updated">${esc(M.formatIst(r.updated_at))}</td><td data-label="Server status">${o ? badge(o.label, o.tone) : `<span class="eap-muted">Open to check</span>`}</td><td><button type="button" class="eap-btn eap-btn--secondary eap-btn--sm" data-open-product="${esc(r.product_id)}">Open</button></td></tr>`; }).join("")}</tbody></table></div>` : `<div class="eap-empty"><p><strong>No recent activity is available.</strong></p></div>`}`;
  }

  /* ---------------------------------- portal worklist overlay ---------------------------------- */
  async function ensureBlockedStatuses() {
    const d = S.summary.data;
    if (!d) await loadSummary({ quiet: true });
    const blocked = S.summary.data?.counts.blocked_count || 0;
    if (!blocked || blocked > 200) {
      annotateWorklist();
    } else try {
      const out = await api.fetchInventory({ readiness: "EXECUTION_BLOCKED" }, { limit: 200 });
      for (const it of out.items) S.serverStatus.set(it.product_id, { overall: it.overall_status, next: it.next_required_action, asOf: out.asOf });
      annotateWorklist();
    } catch {
      /* the overlay is advisory; the worklist itself is unchanged */
    }
    // The legacy worklist hard-codes Product 262 as DONE. Read its server status so that override is never the only word.
    const body = $("worklistBody");
    const row262 = body?.querySelector('tr[data-product-id="262"]');
    if (row262 && !S.serverStatus.has(262)) {
      try {
        const it = await api.fetchReadiness(262);
        S.serverStatus.set(262, { overall: it.overall_status, next: it.next_required_action, asOf: it.asOf });
        annotateWorklist();
      } catch {
        /* advisory only */
      }
    }
  }

  function annotateWorklist() {
    const body = $("worklistBody");
    if (!body) return;
    for (const tr of body.querySelectorAll("tr[data-product-id]")) {
      tr.querySelector(".eap-server-flag")?.remove();
      const s = S.serverStatus.get(Number(tr.dataset.productId));
      if (!s) continue;
      const o = M.describeOverallStatus(s.overall);
      if (s.overall === "COMPLETE") continue;
      const cell = tr.querySelector("td:nth-child(2), th:nth-child(2)") || tr.firstElementChild;
      if (cell && o.tone !== "neutral" && (s.overall === "EXECUTION_BLOCKED" || s.overall === "IDENTITY_CONFLICT" || tr.dataset.productId === "262")) {
        cell.insertAdjacentHTML("beforeend", `<span class="eap-server-flag">${badge(`Server: ${o.label}`, o.tone)}</span>`);
      }
    }
  }

  /* ---------------------------------- workspace integration ---------------------------------- */
  function resetWorkspace() {
    S.ws = { productId: null, status: "idle", data: null, error: null, doc: { phase: "idle", reason: "", file: null, inspect: null, uploaded: false }, registered: null };
    readinessRunner.cancel();
  }

  async function onProductOpened(productId) {
    if (S.ws.productId !== Number(productId)) resetWorkspace();
    S.ws.productId = Number(productId);
    await loadWorkspaceReadiness();
  }

  function onProductClosed() {
    resetWorkspace();
    paintWorkspace();
  }

  async function loadWorkspaceReadiness() {
    const id = S.ws.productId;
    if (!id) return;
    S.ws.status = "loading";
    S.ws.error = null;
    paintWorkspace();
    try {
      const out = await readinessRunner.run((signal) => api.fetchReadiness(id, { signal }));
      if (out === STALE || S.ws.productId !== id) return;
      S.ws.data = out;
      S.ws.status = "ready";
      S.serverStatus.set(out.product_id, { overall: out.overall_status, next: out.next_required_action, asOf: out.asOf });
    } catch (err) {
      if (S.ws.productId !== id) return;
      S.ws.status = "error";
      S.ws.error = await describeError(err, "readiness");
    }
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
      else stat.innerHTML = `${error ? errorBlockHtml(error, "retry-workspace") : ""}${W.statusSummaryHtml(data, { ...tools, freshness: `As of ${M.formatIst(data.asOf)}${status === "loading" ? " \u2013 refreshing\u2026" : ""}` })}
        <section class="eap-card"><h3>Outstanding for this product</h3>${W.blockersHtml(data)}</section>
        <section class="eap-card"><h3>Portal stages</h3>${W.stageMatrixHtml(data, tools)}</section>${W.techDrawerHtml(data)}`;
    }
    const docs = $("eapWsDocs");
    if (docs) {
      if (!data) docs.innerHTML = status === "loading" ? loadingHtml("Loading documents\u2026") : error ? errorBlockHtml(error, "retry-workspace") : "";
      else docs.innerHTML = W.documentsHtml(data, { roles: roles(), canEdit: canEdit(), registered: S.ws.registered, doc: S.ws.doc });
    }
    const hist = $("tab-history");
    if (hist && !hist.hidden) {
      hist.innerHTML = data ? `<div class="section-card">${W.historyHtml(data, { stageReview: host.getStageReview?.() || [] })}</div>` : status === "loading" ? loadingHtml("Loading history\u2026") : error ? errorBlockHtml(error, "retry-workspace") : "";
    }
    const badges = $("workspaceBadges");
    if (badges && id) {
      badges.querySelector("#eapHeaderStatus")?.remove();
      const o = data ? M.describeOverallStatus(data.overall_status) : null;
      const next = data ? M.describeNextAction(data.next_required_action) : null;
      badges.insertAdjacentHTML("afterbegin", `<span id="eapHeaderStatus" class="eap-header-status">${o ? badge(o.label, o.tone, { title: o.help }) : status === "error" ? badge("Server status unavailable", "neutral") : badge("Checking server status\u2026", "neutral")}${next ? `<span class="eap-header-next">Next: ${esc(next.label)}</span>` : ""}</span>`);
    }
  }

  /* ---- documents controller ---- */
  async function onFileChosen(file) {
    const doc = S.ws.doc;
    doc.file = file || null;
    doc.inspect = null;
    doc.message = "";
    doc.uploaded = false;
    doc.phase = "idle";
    paintWorkspace();
    if (!file) return;
    doc.inspect = await inspectSupportPdf(file);
    paintWorkspace();
  }

  function docRequest() {
    const doc = S.ws.doc;
    const id = S.ws.productId;
    const item = S.ws.data;
    return {
      productId: id,
      originalFileName: doc.file.name,
      mimeType: "application/pdf",
      fileSizeBytes: doc.file.size,
      contentSha256: doc.inspect.sha256,
      expectedCurrentAssetId: S.ws.registered?.assetId ?? null,
      reason: doc.reason,
      classification: item?.classification,
    };
  }

  async function registerFlow({ skipUpload = false, identifyOnly = false } = {}) {
    const doc = S.ws.doc;
    if (!doc.file || !doc.inspect?.ok || S.busy) return;
    S.busy = true;
    const fpInput = docRequest();
    const path = supportDocumentStoragePath(fpInput.productId, fpInput.originalFileName);
    const fingerprint = registerFingerprint(fpInput);
    try {
      if (!skipUpload && !identifyOnly) {
        doc.phase = "uploading";
        doc.message = "Uploading the file\u2026";
        doc.messageTone = "info";
        paintWorkspace();
        try {
          await uploadApprovedProductCopyObject(path, doc.file, "application/pdf"); // existing governed bucket call; upsert is false
          doc.uploaded = true;
        } catch (err) {
          const exists = /exist|duplicate|409/i.test(String(err?.message || "")) || err?.status === 409 || err?.statusCode === "409";
          doc.phase = "error";
          doc.uploaded = exists;
          doc.messageTone = "danger";
          doc.message = exists
            ? "A file with this name is already stored for this product, and it was not replaced. If it is your file from an earlier attempt, choose \u201cRegister the stored file\u201d. Otherwise rename your file and choose it again."
            : `The file could not be uploaded. Nothing was registered. ${err?.message ? "" : ""}Try again.`;
          return;
        }
      }
      doc.phase = "registering";
      doc.message = "Registering the file\u2026";
      doc.messageTone = "info";
      paintWorkspace();
      const key = keys.keyFor(fingerprint);
      const res = await api.registerSupportingDocument({ ...fpInput, storagePath: path, idempotencyKey: key });
      keys.release(fingerprint);
      S.ws.registered = { assetId: res.assetId, fileName: fpInput.originalFileName, status: res.resultingStatus };
      doc.phase = "registered";
      doc.messageTone = "success";
      doc.message = res.replayed
        ? "The server already had this exact file. No new version was created. You can now run the byte check."
        : "The file is registered. It is not counted as verified until you run the byte check below.";
      doc.file = null;
      doc.inspect = null;
      doc.uploaded = false;
      await loadWorkspaceReadiness();
      host.refreshAfterWrite?.();
    } catch (err) {
      doc.phase = "error";
      doc.messageTone = "danger";
      const info = await describeError(err, "register-support-document");
      const unknown = !err?.sqlstate && err?.name === "ProgrammeRequestError";
      if (!unknown) keys.release(fingerprint);
      doc.message = `${info.title}. ${info.action}${unknown ? " The outcome is unknown; trying again repeats the same request safely." : ""}${info.reference ? ` Reference: ${info.reference}.` : ""}`;
      if (info.class === "STALE_ROW_VERSION") {
        doc.message += " The current document was reloaded; check it before registering again.";
        S.ws.registered = null;
        await loadWorkspaceReadiness();
      }
    } finally {
      S.busy = false;
      paintWorkspace();
    }
  }

  async function verifyFlow(trigger) {
    const reg = S.ws.registered;
    if (!reg?.assetId || S.busy) return;
    const ok = await confirmDialog({
      title: "Run byte check?",
      returnFocus: trigger,
      confirmLabel: "Run byte check",
      bodyHtml: `<p>The server will download <strong>${esc(reg.fileName || "the registered file")}</strong>, confirm it is a PDF, and compare its size and fingerprint with what was registered.</p><p>The result is recorded permanently and attributed to you. It does not enter anything on the portal.</p>`,
    });
    if (!ok) return;
    S.busy = true;
    const doc = S.ws.doc;
    doc.phase = "verifying";
    doc.message = "Checking the stored file\u2026";
    doc.messageTone = "info";
    paintWorkspace();
    try {
      const out = await api.verifySupportingDocument({ productId: S.ws.productId, assetId: reg.assetId });
      const copy = M.describeVerifyOutcome(out);
      doc.phase = out.kind === "VERIFIED_BYTES" || out.kind === "ALREADY_CHECKED" ? "registered" : "error";
      doc.messageTone = copy.tone;
      doc.message = `${copy.title}. ${copy.message}`;
      if (out.refresh) await loadWorkspaceReadiness();
      if (out.kind === "NOT_CURRENT" || out.kind === "SUPPORT_DOCUMENT_INACTIVE") S.ws.registered = null;
      host.refreshAfterWrite?.();
    } finally {
      S.busy = false;
      paintWorkspace();
      announce(doc.message);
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
    const open = t.closest("[data-open-product]");
    if (open && (open.closest("#programmeView") || open.closest("#eapActivityBody"))) {
      event.preventDefault();
      void openProductFromUi(Number(open.dataset.openProduct), { tab: open.dataset.openTab || null, trigger: open });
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
    const tabBtn = t.closest("[data-eap-open-tab]");
    if (tabBtn) {
      host.selectTab(tabBtn.dataset.eapOpenTab);
      return;
    }
    const docBtn = t.closest("[data-eap-doc]");
    if (docBtn && !docBtn.disabled) {
      const k = docBtn.dataset.eapDoc;
      if (k === "register") void registerFlow();
      else if (k === "register-stored") void registerFlow({ skipUpload: true });
      else if (k === "identify") void registerFlow({ identifyOnly: true });
      else if (k === "verify") void verifyFlow(docBtn);
      return;
    }
    if (t.closest("[data-eap-copy-tech]") && S.ws.data && !t.closest(".eap-dialog")) {
      void copyTech(S.ws.data);
      return;
    }
    if (t.closest("#eapSearchClear")) {
      const input = $("eapSearch");
      if (input) input.value = "";
      setSearch("");
      input?.focus();
    }
  }

  async function loadStaleLane() {
    const host_ = $("eapListBody");
    const note = $("eapStaleLane");
    if (!host_) return;
    if (!S.summary.data) await loadSummary({ quiet: true });
    const codes = (S.summary.data?.blockerBreakdown || []).filter((b) => b.category === "STALE");
    if (note) {
      note.hidden = false;
      note.innerHTML = codes.length
        ? `<p class="eap-muted">Choose what changed:</p><div class="eap-chips">${codes.map((b) => `<button type="button" class="eap-chip eap-chip--action" data-eap-drill='${esc(JSON.stringify(M.blockerDrilldown(b.code)))}'>${esc(M.describeBlocker(b).label)} (${esc(b.products)})</button>`).join("")}</div>`
        : `<p class="eap-muted">No product has changed since approval.</p>`;
    }
    $("eapListBody").innerHTML = "";
    $("eapCountLine").textContent = "";
    $("eapPager").innerHTML = "";
  }

  function handleAct(name, el) {
    if (name === "refresh-summary") void loadSummary();
    else if (name === "refresh-list" || name === "retry-list") void loadList();
    else if (name === "refresh-activity") void loadActivity();
    else if (name === "retry-workspace") void loadWorkspaceReadiness();
    else if (name === "open-filters") (S.filtersOpen ? closeFilters() : openFilters());
    else if (name === "close-filters") closeFilters();
    else if (name === "apply-filters") applyFilters(readFilterPanel());
    else if (name === "reset-filters-panel") {
      S.list.draft = { ...M.emptyFilters(), search: S.list.filters.search, readiness: S.list.mode === "review" ? S.list.filters.readiness : "" };
      paintFilterPanel();
    } else if (name === "reset-filters") {
      const keep = S.list.mode === "review" ? laneDefs().find((l) => l.id === S.reviewLane)?.filters || {} : {};
      S.list.filters = { ...M.emptyFilters(), ...keep };
      const s = $("eapSearch");
      if (s) s.value = "";
      closeFilters({ restoreFocus: false });
      resetPaging();
      paintChips();
      $("eapSearchClear")?.setAttribute("hidden", "");
      void loadList();
    } else if (name === "prev-page") {
      if (S.list.page > 0) {
        S.list.page -= 1;
        void loadList();
      }
    } else if (name === "next-page") {
      if (S.list.cursors[S.list.page + 1] != null) {
        S.list.page += 1;
        void loadList();
      }
    } else if (name === "toggle-select") {
      S.list.selectMode = !S.list.selectMode;
      if (!S.list.selectMode) S.list.selected.clear();
      paintToolbarActions();
      paintList();
    } else if (name === "clear-selection") {
      S.list.selected.clear();
      paintSelectionBar();
      paintList();
    } else if (name === "open-prepare") {
      const ids = [...S.list.selected.keys()];
      prepareDialog(ids, { returnFocus: el, names: [...S.list.selected.values()] });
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
    } else if (t.id === "eapOutSearch") {
      S.outstanding.text = t.value;
      paintOutstanding();
    } else if (t.id === "eapSupportReason") {
      S.ws.doc.reason = t.value;
      const need = $("eapSupportNeed");
      const btn = document.querySelector('[data-eap-doc="register"]');
      const ok = S.ws.doc.file && S.ws.doc.inspect?.ok && t.value.trim().length >= 10;
      if (btn) btn.disabled = !ok;
      if (need) need.textContent = ok ? "" : !S.ws.doc.file ? "Choose a PDF first." : !S.ws.doc.inspect?.ok ? "The chosen file cannot be used." : "Enter a reason of at least 10 characters.";
    }
  }

  function onChange(event) {
    const t = event.target;
    if (!(t instanceof Element)) return;
    if (t.id === "eapPageSize") {
      S.list.pageSize = Number(t.value) || 50;
      resetPaging();
      void loadList();
    } else if (t.id === "eapOutCat") {
      S.outstanding.category = t.value;
      paintOutstanding();
    } else if (t.id === "eapSupportFile") {
      void onFileChosen(t.files?.[0] || null);
    } else if (t.matches("[data-select-product]")) {
      const id = Number(t.dataset.selectProduct);
      if (t.checked) S.list.selected.set(id, t.dataset.selectName || `Product ${id}`);
      else S.list.selected.delete(id);
      t.closest("tr")?.classList.toggle("is-selected", t.checked);
      paintSelectionBar();
      const all = $("eapSelectPage");
      if (all) all.checked = (S.list.data?.items || []).every((i) => S.list.selected.has(i.product_id));
    } else if (t.id === "eapSelectPage") {
      for (const it of S.list.data?.items || []) {
        if (t.checked) S.list.selected.set(it.product_id, it.canonical_product_name);
        else S.list.selected.delete(it.product_id);
      }
      paintList();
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
    if (S.navOpen === "sheet" && t.closest("#eaNavSheet")) {
      const opts = [...$("eaNavSheetList").querySelectorAll("[role=option]")];
      const i = opts.indexOf(document.activeElement);
      const go = (n) => { opts.forEach((o, k) => o.setAttribute("tabindex", k === n ? "0" : "-1")); opts[n]?.focus(); };
      if (event.key === "ArrowDown") { event.preventDefault(); go(i < 0 ? 0 : (i + 1) % opts.length); }
      else if (event.key === "ArrowUp") { event.preventDefault(); go(i <= 0 ? opts.length - 1 : i - 1); }
      else if (event.key === "Home") { event.preventDefault(); go(0); }
      else if (event.key === "End") { event.preventDefault(); go(opts.length - 1); }
      else if ((event.key === "Enter" || event.key === " ") && i >= 0) { event.preventDefault(); void navigate(opts[i].dataset.nav); }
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
  }

  function onDocumentClick(event) {
    if (!S.filtersOpen || isPhone()) return;
    const t = event.target instanceof Element ? event.target : null;
    if (t && !t.closest("#eapFilterPanel") && !t.closest("#eapFilterBtn")) closeFilters({ restoreFocus: false });
  }

  /* ---------------------------------- worklist banner (legacy panel) ---------------------------------- */
  function wireShell() {
    wireLayerKeys();
    $("eaShell")?.addEventListener("click", onClick);
    document.addEventListener("click", onDocumentClick, true);
    document.addEventListener("input", onInput);
    document.addEventListener("change", onChange);
    document.addEventListener("keydown", onKeydown);
    document.addEventListener("focusout", onFocusAway);
    $("eaRailToggle")?.addEventListener("click", () => { setNavOpen("drawer", S.navOpen !== "drawer"); syncNavLayer(); });
    $("eaNavSelBtn")?.addEventListener("click", () => { setNavOpen("sheet", S.navOpen !== "sheet"); syncNavLayer(); });
    $("eaNavSheetClose")?.addEventListener("click", () => { setNavOpen("sheet", false); syncNavLayer(); });
    $("eaNavScrim")?.addEventListener("click", () => { setNavOpen(S.navOpen, false); syncNavLayer(); });
    window.addEventListener("resize", () => { if (S.navOpen) { setNavOpen(S.navOpen, false, { restoreFocus: false }); syncNavLayer(); } if (S.filtersOpen) closeFilters({ restoreFocus: false }); });
    window.addEventListener("hashchange", () => {
      const id = window.location.hash.replace(/^#/, "");
      if (NAV_ITEMS.some((n) => n.id === id && n.kind === "programme") && id !== S.view && !host.isProductMode?.()) void navigate(id);
    });
    window.addEventListener("pagehide", () => resetSensitive());
  }

  function resetSensitive() {
    S.ws.doc = { phase: "idle", reason: "", file: null, inspect: null, uploaded: false };
    S.ws.registered = null;
    keys.clear();
  }

  /** Logout / account switch: drop every in-memory server result, selection, file and idempotency key. */
  function clearOnSignOut() {
    summaryRunner.cancel();
    listRunner.cancel();
    readinessRunner.cancel();
    statusRunner.cancel();
    S.summary = { status: "idle", data: null, error: null };
    S.list.data = null;
    S.list.selected.clear();
    S.serverStatus.clear();
    resetWorkspace();
    keys.clear();
  }

  async function start() {
    if (S.started) return;
    S.started = true;
    wireShell();
    renderNav();
    const wl = $("worklistBody");
    if (wl && typeof MutationObserver === "function") new MutationObserver(() => annotateWorklist()).observe(wl, { childList: true });
    const hash = window.location.hash.replace(/^#/, "");
    const first = NAV_ITEMS.find((n) => n.id === hash && n.kind === "programme");
    await navigate(first ? first.id : "overview", { focus: false });
    try {
      supabase.auth.onAuthStateChange((evt) => {
        if (evt === "SIGNED_OUT" || evt === "USER_UPDATED") clearOnSignOut();
      });
    } catch {
      /* auth listener is a privacy convenience; a failure must not break the page */
    }
  }

  return {
    start,
    navigate,
    renderNav,
    paintWorkspace,
    onProductOpened,
    onProductClosed,
    refreshWorkspace: loadWorkspaceReadiness,
    refreshSummary: () => loadSummary({ quiet: true }),
    restoreOrigin,
    hasOrigin: () => Boolean(S.origin),
    annotateWorklist,
    clearOnSignOut,
    state: S,
    _api: api,
  };
}
