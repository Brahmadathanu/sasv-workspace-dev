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
import { announce, badge, confirmDialog, esc, openDialog, pushLayer, removeLayer, skeletonRows, wireLayerKeys } from "./eaushadhi-programme-dom.js";
import * as W from "./eaushadhi-programme-workspace.js";
import { emptyWorklistStatus, readServerStatusMap, rowAuthority, rowNote } from "./eaushadhi-programme-worklist.js";
import { onReviewWrite, uploadApprovedProductCopyObject } from "./eaushadhi-review-api.js";

export const NAV_ITEMS = Object.freeze([
  { id: "overview", label: "Overview", icon: "chart", kind: "programme" },
  { id: "products", label: "Licensed Products", icon: "package", kind: "programme" },
  { id: "terminology", label: "Terminology", icon: "layers", kind: "terminology" },
  { id: "review", label: "Review", icon: "shield-check", kind: "programme", parent: "products", tab: "Needs review" },
  { id: "portal", label: "Portal Worklist", icon: "factory", kind: "worklist", parent: "products" },
  { id: "outstanding", label: "Outstanding Requirements", short: "Outstanding", icon: "alert-triangle", kind: "programme", parent: "products", tab: "By requirement" },
  { id: "activity", label: "Activity", icon: "activity", kind: "programme" },
]);

/** The left rail lists top-level sections only. Review and By requirement are views of Licensed Products (shown as tabs there);
 *  the retired legacy Portal Worklist has no rail entry. */
const RAIL_ITEMS = Object.freeze(NAV_ITEMS.filter((n) => !n.parent));
const PRODUCT_VIEW_TABS = Object.freeze([{ id: "products", tab: "All products" }, ...NAV_ITEMS.filter((n) => n.parent === "products" && n.tab)]);

const PAGE_SIZES = [25, 50, 100];
const SEARCH_DEBOUNCE_MS = 300;

function makeApi() {
  const base = String(supabase.supabaseUrl || "").replace(/\/$/, "");
  return createProgrammeApi({
    rpc: (name, args, opts) => {
      const q = args === undefined ? supabase.rpc(name) : supabase.rpc(name, args);
      return opts?.signal && typeof q.abortSignal === "function" ? q.abortSignal(opts.signal) : q;
    },
    getAccessToken: async (expectedUserId = null) => {
      const { data } = await supabase.auth.getSession();
      const session = data?.session;
      if (!session?.access_token) return null;
      // A token that belongs to someone else than the actor who started the operation is never handed over.
      if (expectedUserId && session.user?.id !== expectedUserId) return null;
      return session.access_token;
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
  const worklistRunner = createLatestRunner();

  const S = {
    view: "overview",
    origin: null,
    summary: { status: "idle", data: null, error: null },
    list: { filters: M.emptyFilters(), draft: null, pageSize: 50, cursors: [null], page: 0, status: "idle", data: null, error: null, selected: new Map(), selectMode: false, scroll: 0, focusId: null, mode: "products" },
    reviewLane: "verification",
    outstanding: { category: "", text: "" },
    activity: { status: "idle", data: null, error: null },
    serverStatus: new Map(),
    ws: { productId: null, status: "idle", data: null, error: null, doc: { phase: "idle", reason: "", file: null, inspect: null, message: "", messageTone: "info", knownUploads: [], attempt: null } },
    wl: emptyWorklistStatus(),
    staleLane: { status: "idle", error: null },
    sessionUser: null,
    gen: 0,
    dirty: new Set(),
    refreshTimer: null,
    lock: null,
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

  /* One document or prepare operation at a time. The lock belongs to the lease that took it: the late finish of an operation that
   * was abandoned (sign-out, account switch) can neither unlock nor cancel the operation that is current now. */
  const isBusy = () => S.lock !== null;
  function acquireLock(op) {
    if (S.lock) return null;
    const lease = { op };
    S.lock = lease;
    return () => {
      if (S.lock === lease) S.lock = null;
    };
  }
  /** An idempotency key is released only by the session that owns it (the registry is emptied on sign-out). */
  const releaseKey = (op, fingerprint) => {
    if (sameSession(op)) keys.release(fingerprint);
  };

  /** A different person on the same page must never inherit the previous person's server data or half-finished work. */
  function syncSession() {
    const now = currentUserId();
    if (S.sessionUser && now && S.sessionUser !== now) clearOnSignOut();
    if (now) S.sessionUser = now;
  }

  /** The server enforces authorization; this only stops the client from starting a request it knows will be refused. */
  function requireEditor(what) {
    syncSession();
    if (canEdit() && currentUserId()) return true;
    const msg = `You have view-only access, so ${what} is not available.`;
    host.toast?.(msg, "warning");
    announce(msg);
    return false;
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
    if (S.view === "overview") { await loadSummary(); void loadBoard(); }
    else if (S.view === "products" || S.view === "review") {
      if (!S.summary.data && S.summary.status !== "loading") void loadSummary({ quiet: true });
      await loadList();
    } else if (S.view === "outstanding") {
      if (!S.summary.data) await loadSummary();
      else paintOutstanding();
    } else if (S.view === "activity") await loadActivity();
  }

  /* ---- overview board: a few example products per status (existing inventory read, no new endpoint) ---- */
  async function loadBoard() {
    const op = beginOp("board");
    S.board = { status: "loading", cols: S.board?.cols || {} };
    const kinds = ["MISSING_DATA", "PENDING_VERIFICATION", "PENDING_APPROVAL", "PORTAL_ENTRY_PENDING", "EXECUTION_BLOCKED", "IDENTITY_CONFLICT", "COMPLETE"];
    try {
      const wanted = kinds.filter((k) => (S.summary.data?.partition?.[k] || 0) > 0);
      const outs = await Promise.all(wanted.map((k) => api.fetchInventory({ ...M.emptyFilters(), readiness: k }, { limit: 3, afterProductId: null }, {})));
      if (!sameSession(op)) return;
      const cols = {};
      wanted.forEach((k, i) => { cols[k] = outs[i].items; });
      S.board = { status: "ready", cols };
    } catch {
      if (!sameSession(op)) return;
      S.board = { status: "error", cols: S.board?.cols || {} };
    }
    if (S.view === "overview") paintOverview();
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
    const bar = total > 0
      ? `<div class="eap-bar" role="img" aria-label="${esc(segs.filter((s) => s.n > 0).map((s) => `${s.info.label}: ${s.n}`).join(", ") || "No products")}">${segs.filter((s) => s.n > 0).map((s) => `<span class="eap-bar-seg eap-tone-${s.info.tone}" style="flex:${s.n} 1 0"></span>`).join("")}</div>`
      : `<p class="eap-muted">There are no licensed products to show.</p>`;
    const pct = (k) => M.formatPercent(data.percentages[k]);
    const topBlockers = data.blockerBreakdown.slice(0, 5);
    const unknown = data.unknownFields.length ? `<p class="eap-inline-msg eap-inline-msg--warning" role="status">The server sent fields this page does not display (${esc(data.unknownFields.join(", "))}). They were ignored.</p>` : "";
    const num = (k) => data.partition[k] || 0;
    const attention = num("EXECUTION_BLOCKED") + num("IDENTITY_CONFLICT");
    const attentionStatus = num("EXECUTION_BLOCKED") > 0 ? "EXECUTION_BLOCKED" : "IDENTITY_CONFLICT";
    const pctDone = total > 0 ? `${((c.fully_complete_count / total) * 100).toFixed(1)}%` : "0%";
    const chip = (icon) => `<span class="eap-ins-chip" aria-hidden="true">${iconHtml(icon, 18)}</span>`;
    const insight = ({ tone, icon, tag, figure, cap, meta, filters }) => `<li class="eap-ins eap-ins--${tone}">${chip(icon)}<span class="eap-ins-tag">${esc(tag)}</span>
        ${filters ? `<button type="button" class="eap-ins-link" data-eap-drill='${esc(JSON.stringify(filters))}' aria-label="${esc(`${tag}: ${figure}. ${cap}. Show these products`)}">` : `<span class="eap-ins-link">`}<strong class="eap-ins-figure">${esc(figure)}</strong><span class="eap-ins-cap">${esc(cap)}</span>${meta ? `<span class="eap-ins-meta">${esc(meta)}</span>` : ""}${filters ? "</button>" : "</span>"}</li>`;
    const summary = [
      insight({ tone: "info", icon: "package", tag: "Licensed products", figure: String(total), cap: "In the programme", filters: {} }),
      insight({ tone: "success", icon: "check", tag: "Completed on portal", figure: String(c.fully_complete_count), cap: `of ${total} \u00b7 ${pctDone}`, meta: "Product Details, Composition and QC Register all verified on the portal", filters: c.fully_complete_count > 0 ? { readiness: "COMPLETE" } : null }),
      insight({ tone: "accent", icon: "factory", tag: "Ready for portal entry", figure: String(num("PORTAL_ENTRY_PENDING")), cap: "Prepared and approved", meta: "Not yet entered on the portal", filters: num("PORTAL_ENTRY_PENDING") > 0 ? M.partitionDrilldown("PORTAL_ENTRY_PENDING") : null }),
      insight({ tone: attention > 0 ? "danger" : "muted", icon: "alert-triangle", tag: "Needs attention", figure: String(attention), cap: attention > 0 ? `${num("EXECUTION_BLOCKED")} portal outcome to reconcile \u00b7 ${num("IDENTITY_CONFLICT")} identity to resolve` : "Nothing needs attention", filters: attention > 0 ? M.partitionDrilldown(attentionStatus) : null }),
    ].join("");
    const cols = [
      ["MISSING_DATA", "Information missing", "Being prepared"],
      ["PENDING_VERIFICATION", "Awaiting verification", "A reviewer must verify"],
      ["PENDING_APPROVAL", "Awaiting approval", "A different approver"],
      ["PORTAL_ENTRY_PENDING", "Ready for portal entry", "Approved, not yet entered"],
      ["EXECUTION_BLOCKED", "Portal outcome to reconcile", "Compare with the portal"],
      ["IDENTITY_CONFLICT", "Identity to resolve", "Product identity unclear"],
      ["COMPLETE", "Completed on portal", "Verified on the portal"],
    ];
    S.board = S.board || { status: "idle", cols: {} };
    const kcard = (it) => { const nx = M.describeNextAction(it.next_required_action, it); return `<li><button type="button" class="eap-krow" data-open-product="${it.product_id}"><span class="eap-krow-title">${esc(it.canonical_product_name || `Product ${it.product_id}`)}</span><span class="eap-krow-basis">${esc(nx.label)}</span><span class="eap-krow-value">ID ${esc(it.product_id)}</span></button></li>`; };
    const board = cols.map(([k, label, help]) => {
      const n = num(k);
      const info = M.describeOverallStatus(k);
      const items = S.board.cols[k] || [];
      const share = total > 0 ? Math.max(n > 0 ? 2 : 0, Math.round((n / total) * 100)) : 0;
      const inner = n === 0 ? `<li class="eap-kempty">None</li>` : items.length ? items.map(kcard).join("") : `<li class="eap-kempty">${S.board.status === "error" ? "Could not load examples" : "Loading\u2026"}</li>`;
      return `<section class="eap-group" aria-label="${esc(`${label}: ${n}`)}"><header class="eap-group-head"><h4 class="eap-group-title"><span class="eap-swatch eap-tone-${info.tone}" aria-hidden="true"></span>${esc(label)}</h4><span class="eap-group-count">${esc(n)}</span></header>
        <div class="eap-group-meta"><span class="eap-asof">${esc(help)}</span>${n > items.length && n > 0 ? drill(`Show all ${n}`, M.partitionDrilldown(k), n) + '<span class="eap-link-arrow" aria-hidden="true"> \u203a</span>' : ""}</div>
        <span class="eap-dbar eap-tone-${info.tone}" role="img" aria-label="${esc(`${n} of ${total} products`)}"><span style="width:${share}%"></span></span>
        <ul class="eap-group-list">${inner}</ul></section>`;
    }).join("");
    const stageRows = [["Product Details", data.stagePortalReady.product_details, c.product_details_verified_count, M.SUMMARY_DRILLDOWNS.product_details_verified_count],
      ["Composition", data.stagePortalReady.composition, c.composition_verified_count, M.SUMMARY_DRILLDOWNS.composition_verified_count],
      ["QC Register", data.stagePortalReady.qc_register, c.qc_register_verified_count, M.SUMMARY_DRILLDOWNS.qc_register_verified_count]];
    body.innerHTML = `${summaryStaleHtml()}${error ? errorBlockHtml(error, "refresh-summary", "") : ""}${unknown}
      <section class="eap-exec" aria-labelledby="eapExecT"><h3 class="eap-exec-title" id="eapExecT">Programme summary</h3><ul class="eap-insights">${summary}</ul></section>
      <section class="eap-panel" aria-labelledby="eapPartT"><h3 class="eap-panel-title" id="eapPartT">Where every licensed product stands</h3>
        <p class="eap-muted eap-panel-note">${esc(total)} licensed products. Each product is in exactly one column. ${c.fully_complete_count === 0 ? "No product is complete yet: a product is complete only when Product Details, Composition and QC Register are all verified on the portal." : ""}</p>
        <div class="eap-board">${board}</div></section>
      <div class="eap-panels">
      <section class="eap-panel" aria-labelledby="eapProgT"><h3 class="eap-panel-title" id="eapProgT">Progress by portal step</h3>
        <p class="eap-muted eap-panel-note">A product can count in several rows here, so these numbers must not be added together.</p>
        <div class="eap-table-scroll"><table class="eap-table eap-table--stack"><thead><tr><th scope="col">Portal step</th><th scope="col" class="eap-r">Ready for portal entry</th><th scope="col" class="eap-r">Verified on the portal</th></tr></thead><tbody>${stageRows.map(([l, ready, done, f]) => `<tr><td data-label="Portal step">${esc(l)}</td><td class="eap-r" data-label="Ready for portal entry">${esc(ready)}</td><td class="eap-r" data-label="Verified on the portal">${done > 0 ? drill(String(done), f, done) : esc(done)}</td></tr>`).join("")}</tbody></table></div>
        <ul class="eap-plain"><li><span>Source data complete</span><strong class="eap-num">${esc(c.source_complete_count)} <span class="eap-muted">${esc(pct("source_complete"))}</span></strong></li>
          <li><span>Verified by a reviewer</span><strong class="eap-num">${esc(c.verification_complete_count)} <span class="eap-muted">${esc(pct("verification_complete"))}</span></strong></li>
          <li><span>Approved</span><strong class="eap-num">${esc(c.approval_complete_count)} <span class="eap-muted">${esc(pct("approval_complete"))}</span></strong></li></ul></section>
      <section class="eap-panel" aria-labelledby="eapTopT"><h3 class="eap-panel-title" id="eapTopT">Biggest outstanding requirements</h3>
        <p class="eap-muted">Products can have several requirements, so counts overlap.</p>
        ${topBlockers.length ? `<ul class="eap-plain">${topBlockers.map((b) => { const d = M.describeBlocker(b); return `<li><span>${drill(d.label, M.blockerDrilldown(b.code), b.products)}<span class="eap-sub">${esc(d.categoryLabel)}</span></span><strong class="eap-num">${esc(b.products)}</strong></li>`; }).join("")}</ul>
        <button type="button" class="eap-btn eap-btn--secondary" data-nav="outstanding">See all requirements</button>` : `<p class="eap-muted">Nothing is outstanding.</p>`}</section>
      <section class="eap-panel" aria-labelledby="eapClassT"><h3 class="eap-panel-title" id="eapClassT">By system and class</h3>
        <div class="eap-table-scroll"><table class="eap-table eap-table--stack"><thead><tr><th scope="col">System</th><th scope="col">Class</th><th scope="col" class="eap-r">Products</th><th scope="col" class="eap-r">Fully complete</th></tr></thead><tbody>${data.classificationBreakdown.map((r) => `<tr><td data-label="System">${esc(r.system_of_medicine)}</td><td data-label="Class">${esc(r.classification)}</td><td class="eap-r" data-label="Products">${esc(r.total)}</td><td class="eap-r" data-label="Fully complete">${esc(r.fully_complete)}</td></tr>`).join("")}</tbody></table></div></section>
      </div>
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

  function viewTabsHtml(active) {
    return `<div class="eap-tabs eap-viewtabs" role="tablist" aria-label="Licensed products views">${PRODUCT_VIEW_TABS.map((t) => `<button type="button" class="eap-tab${t.id === active ? " active" : ""}" role="tab" data-nav="${t.id}" aria-selected="${t.id === active}" tabindex="${t.id === active ? 0 : -1}">${esc(t.tab)}</button>`).join("")}</div>`;
  }

  function renderListShell(which) {
    const L = S.list;
    L.mode = which;
    const isReview = which === "review";
    const lanes = laneDefs();
    const lane = lanes.find((l) => l.id === S.reviewLane) || lanes[0];
    if (isReview && lane.filters) L.filters = { ...M.emptyFilters(), search: L.filters.search, ...lane.filters };
    view().innerHTML = `<div class="eap-view" data-view="${which}">
      <div class="eap-view-head"><div><h2 id="eapViewTitle" class="visually-hidden">${isReview ? "Review" : "Licensed products"}</h2>
        <p class="eap-muted" id="eapListSub">${isReview ? "Products that need a person to verify or approve something. Open one to go straight to the section." : "Every licensed product, with its status, three portal stages and next step."}</p></div></div>
      ${viewTabsHtml(which)}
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
    syncSession();
    const op = beginOp("inventory");
    L.status = "loading";
    L.error = null;
    paintList();
    const cursor = L.cursors[L.page] ?? null;
    try {
      const out = await listRunner.run((signal) => api.fetchInventory(L.filters, { limit: L.pageSize, afterProductId: cursor }, { signal }));
      if (out === STALE || !sameSession(op)) return;
      L.data = out;
      L.status = "ready";
      for (const it of out.items) S.serverStatus.set(it.product_id, { overall: it.overall_status, next: it.next_required_action, asOf: out.asOf });
      if (L.page + 1 < L.cursors.length) L.cursors.length = L.page + 1;
      if (out.nextCursor != null) L.cursors[L.page + 1] = out.nextCursor;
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
    const next = M.describeNextAction(it.next_required_action, it);
    const doc = W.documentsStateOf(it);
    const checked = S.list.selected.has(it.product_id);
    const docBadge = doc.supportRequired ? badge(doc.support.label === "Verified" ? "Documents verified" : doc.support.label, doc.support.tone) : badge(doc.approved.label, doc.approved.tone);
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
    if (!requireEditor("preparing review rows")) return;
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
            if (!requireEditor("preparing review rows")) {
              c.close({ restoreFocus: true });
              return;
            }
            if (isBusy()) return; // a double click must not start a second request
            const op = beginOp("prepare");
            const reason = c.q("#eapPrepReason").value;
            const fingerprint = prepareFingerprint(ids, reason);
            const unlock = acquireLock(op);
            if (!unlock) return;
            const key = keys.keyFor(fingerprint);
            c.setBusy(true);
            c.q("#eapPrepOut").innerHTML = loadingHtml("Preparing\u2026 please wait.");
            try {
              const res = await api.prepareStageRows({ productIds: ids, reason, idempotencyKey: key });
              releaseKey(op, fingerprint);
              if (!sameSession(op)) {
                c.close({ restoreFocus: false });
                return;
              }
              for (const id of res.eligible) S.list.selected.delete(id);
              c.setBusy(false);
              showPrepareResult(c, res);
              invalidate({ scopes: ALL_SCOPES });
              void flushRefresh({ now: true });
            } catch (err) {
              if (!sameSession(op)) {
                c.close({ restoreFocus: false });
                return;
              }
              c.setBusy(false);
              const info = await describeError(err, "prepare");
              if (!sameSession(op)) {
                c.close({ restoreFocus: false });
                return;
              }
              const unknown = !err?.sqlstate && err?.name === "ProgrammeRequestError";
              if (!unknown) releaseKey(op, fingerprint);
              c.q("#eapPrepOut").innerHTML = errorBlockHtml(info, "", unknown ? `<p class="eap-muted">The outcome is unknown. Pressing the button again repeats exactly this request with the same key, so it cannot create duplicates.</p>` : "");
              if (unknown) invalidate({ scopes: ALL_SCOPES });
            } finally {
              unlock();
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

  function showPrepareResult(c, res) {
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
      const next = M.describeNextAction(item.next_required_action, item);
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
        if (!requireEditor("preparing review rows")) return;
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
      <div class="eap-view-head"><div><h2 id="eapViewTitle" class="visually-hidden">Outstanding requirements</h2><p class="eap-muted">Every requirement that is stopping products from being complete, with what to do about it. A product can have several, so counts overlap.</p></div></div>
      ${viewTabsHtml("outstanding")}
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
    body.innerHTML = `${summaryStaleHtml()}<p class="eap-muted" role="status">${rows.length} ${rows.length === 1 ? "requirement" : "requirements"} \u00b7 as of ${esc(M.formatIst(data.asOf))}</p>
      <div class="eap-table-scroll"><table class="eap-table eap-table--stack"><thead><tr><th scope="col">Area</th><th scope="col">Requirement</th><th scope="col">What to do</th><th scope="col" class="eap-r">Products</th><th scope="col"><span class="eap-sr-only">Action</span></th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td data-label="Area">${badge(r.d.categoryLabel, r.d.tone)}</td><th scope="row" data-label="Requirement">${esc(r.d.label)}<code class="eap-code">${esc(r.category)}:${esc(r.code)}</code></th><td data-label="What to do">${esc(r.d.action)}</td><td class="eap-r" data-label="Products"><strong>${esc(r.products)}</strong></td><td><button type="button" class="eap-btn eap-btn--secondary eap-btn--sm" data-eap-drill='${esc(JSON.stringify(M.blockerDrilldown(r.code)))}'>View products</button></td></tr>`).join("")}</tbody></table></div>`;
  }

  /* ---- activity ---- */
  function renderActivityShell() {
    view().innerHTML = `<div class="eap-view" data-view="activity">
      <div class="eap-view-head"><div><h2 id="eapViewTitle" class="visually-hidden">Activity</h2><p class="eap-muted">Recent changes you are allowed to read. Read-only.</p></div></div>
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
        if (S.view === "overview") jobs.push(loadSummary({ quiet: true }).then(() => loadBoard()));
        else if (S.view === "outstanding") jobs.push(loadSummary({ quiet: true }));
        else if (S.view === "products" || S.view === "review") {
          if (want.has("summary") || want.has("stale")) jobs.push(loadSummary({ quiet: true }));
          if (S.view === "review" && S.reviewLane === "stale") jobs.push(loadStaleLane());
          else if (want.has("inventory")) jobs.push(loadList());
        } else if (S.view === "activity") jobs.push(loadActivity());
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
    S.ws = { productId: null, token: ++wsToken, status: "idle", data: null, error: null, dirty: false, doc: newDocState() };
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
    if (S.ws.doc?.attempt?.outcome && (!S.lock || S.lock.op.kind === "reconcile-support-document")) reclassifyAttempt();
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
      else stat.innerHTML = `${error ? `<p class="eap-inline-msg eap-inline-msg--warning" role="status">The latest read failed. What is shown below is from ${esc(M.formatIst(data.asOf))} and may be out of date. Actions that depend on it are switched off until it is refreshed.</p>` : ""}${error ? errorBlockHtml(error, "retry-workspace") : ""}${W.statusSummaryHtml(data, { ...tools, freshness: `As of ${M.formatIst(data.asOf)}${status === "loading" ? " \u2013 refreshing\u2026" : error ? " \u2013 NOT refreshed" : S.ws.dirty ? " \u2013 a change was just made; refreshing\u2026" : ""}` })}
        <section class="eap-card"><h3>Outstanding for this product</h3>${W.blockersHtml(data)}</section>
        <section class="eap-card"><h3>Portal stages</h3>${W.stageMatrixHtml(data, tools)}</section>${W.techDrawerHtml(data)}`;
    }
    const docs = $("eapWsDocs");
    if (docs) {
      if (!data) docs.innerHTML = status === "loading" ? loadingHtml("Loading documents\u2026") : error ? errorBlockHtml(error, "retry-workspace") : "";
      else docs.innerHTML = W.documentsHtml(data, docUi());
    }
    const hist = $("tab-history");
    if (hist && !hist.hidden) {
      hist.innerHTML = data ? `<div class="section-card">${W.historyHtml(data, { stageReview: host.getStageReview?.() || [], userId: currentUserId() })}</div>` : status === "loading" ? loadingHtml("Loading history\u2026") : error ? errorBlockHtml(error, "retry-workspace") : "";
    }
    const badges = $("workspaceBadges");
    if (badges && id) {
      badges.querySelector("#eapHeaderStatus")?.remove();
      const o = data ? M.describeOverallStatus(data.overall_status) : null;
      const next = data ? M.describeNextAction(data.next_required_action, data) : null;
      badges.insertAdjacentHTML("afterbegin", `<span id="eapHeaderStatus" class="eap-header-status">${o ? badge(o.label, o.tone, { title: o.help }) : status === "error" ? badge("Server status unavailable", "neutral") : badge("Checking server status\u2026", "neutral")}${next ? `<span class="eap-header-next">Next: ${esc(next.label)}</span>` : ""}</span>`);
    }
  }

  /* ---- documents controller ----
   * The single canonical source of document identity is the latest authenticated product readiness response:
   * attachment_status.shelf_life_support_document (state) with attachment_status.supporting_document_detail (identity and
   * provenance). Every action is decided from that in-memory snapshot (which is a view of the response, not an alternate
   * authority) and re-decided at the moment it is dispatched. Nothing is remembered between page loads and no document
   * identity is ever guessed. The server re-checks every verify and replacement (SUPPORT_DOCUMENT_NOT_CURRENT /
   * STALE_ROW_VERSION), so a stale view can only be refused, never applied. */
  const LEGACY_KEY_PREFIX = "eaushadhi.supportDocHint.v1";

  /** Older versions of this page kept a per-tab hint in sessionStorage. It is deleted on sight and never read. */
  function purgeLegacyHintKeys() {
    try {
      for (const k of Object.keys(window.sessionStorage)) if (k.startsWith(LEGACY_KEY_PREFIX)) window.sessionStorage.removeItem(k);
    } catch {
      /* storage may be unavailable; there is nothing to read from it either way */
    }
  }

  function newDocState() {
    return { phase: "idle", reason: "", file: null, inspect: null, message: "", messageTone: "info", knownUploads: [], attempt: null };
  }

  function docUi() {
    const fresh = S.ws.status === "ready" && !S.ws.error && !S.ws.dirty;
    return { roles: roles(), canEdit: canEdit(), fresh, userId: currentUserId(), doc: S.ws.doc, busy: isBusy() };
  }

  /**
   * The single dispatch-time gate for every document mutation. Markup is never trusted: a hidden or stale button that
   * reaches a handler is refused here for the same reasons the page would not have drawn it.
   */
  function documentGate(op, action) {
    syncSession();
    if (!sameWorkspace(op)) return { ok: false, why: "The product changed, so nothing was sent." };
    if (!(canEdit() && currentUserId())) return { ok: false, why: "You have view-only access, so nothing was sent." };
    if (!S.ws.data || !docUi().fresh) return { ok: false, why: "The server status on this page is not up to date, so nothing was sent. Refresh the status and try again." };
    const view = M.supportDocumentView(S.ws.data);
    if (action === "register" && !view.canRegister) {
      const why = view.identityConflict
        ? "This product has a licence identity conflict, so no document can be registered or replaced until it is resolved. Nothing was sent."
        : view.mode === "unavailable"
          ? "The document details are unavailable or do not agree with the status, so nothing was sent. Refresh the status."
          : "A document cannot be registered for this product, so nothing was sent.";
      return { ok: false, why };
    }
    if (action === "verify" && !view.canVerify) return { ok: false, why: "The current document cannot be byte-checked in its present state, so nothing was sent. Refresh the status." };
    return { ok: true, view };
  }

  function setDocMessage(d, tone, message, phase) {
    if (!d) return;
    d.messageTone = tone;
    d.message = message;
    if (phase) d.phase = phase;
  }

  async function onFileChosen(file) {
    const doc = S.ws.doc;
    const tok = S.ws.token;
    if (doc.attempt) return; // the request under way must not be edited
    doc.file = file || null;
    doc.inspect = null;
    doc.message = "";
    doc.phase = "idle";
    paintWorkspace();
    if (!file) return;
    const inspect = await inspectSupportPdf(file);
    if (tok !== S.ws.token || doc.file !== file) return; // another product or another file was chosen meanwhile
    doc.inspect = inspect;
    paintWorkspace();
  }

  function isExistsError(err) {
    const o = err?.original || {};
    const text = `${err?.message || ""} ${o.message || ""} ${o.error || ""}`;
    return /already exists|duplicate|resource already exists/i.test(text) || [err?.status, err?.statusCode, o.status, o.statusCode].some((v) => String(v) === "409");
  }

  /** What the page may conclude from a fresh read about a registration request whose answer was lost. Evidence only. */
  function classifyAttempt(input, view) {
    if (!view || view.mode === "unavailable") return { kind: "UNAVAILABLE" };
    if (view.identityConflict) return { kind: "BLOCKED" };
    const cur = view.mode === "current" ? view.current : null;
    if (cur && cur.asset_id !== input.expectedCurrentAssetId && cur.original_file_name === input.originalFileName && cur.claimed_sha256 === input.contentSha256 && cur.file_size_bytes === input.fileSizeBytes) {
      return { kind: "OBSERVED", assetId: cur.asset_id };
    }
    const sameBase = input.expectedCurrentAssetId == null ? view.mode === "missing" : cur?.asset_id === input.expectedCurrentAssetId;
    return sameBase ? { kind: "REPLAYABLE" } : { kind: "COMPETING" };
  }

  /** Judge the frozen request again against the latest read. A failed, stale or dirty read is "unavailable": nothing may be sent on it. */
  function reclassifyAttempt() {
    const att = S.ws.doc?.attempt;
    if (!att) return;
    const readOk = S.ws.status === "ready" && !S.ws.error && S.ws.data && !S.ws.dirty;
    att.outcome = classifyAttempt(att.input, readOk ? M.supportDocumentView(S.ws.data) : null);
    if (att.outcome.kind === "OBSERVED") keys.release(att.fingerprint);
  }

  async function reconcileAttempt() {
    const doc = S.ws.doc;
    const att = doc.attempt;
    if (!att || isBusy()) return;
    const op = beginOp("reconcile-support-document");
    const unlock = acquireLock(op);
    if (!unlock) return;
    paintWorkspace();
    try {
      await loadWorkspaceReadiness();
    } finally {
      unlock();
    }
    if (!sameWorkspace(op) || S.ws.doc.attempt !== att) return;
    reclassifyAttempt();
    paintWorkspace();
  }

  function closeAttempt() {
    const doc = S.ws.doc;
    const att = doc.attempt;
    if (!att || !att.outcome || att.outcome.kind === "REPLAYABLE" || att.outcome.kind === "UNAVAILABLE") return;
    keys.release(att.fingerprint);
    doc.attempt = null;
    setDocMessage(doc, "info", "The request was closed. Nothing further will be sent for it.", "idle");
    paintWorkspace();
  }

  const REPLAY_REFUSAL = Object.freeze({
    OBSERVED: "The server already shows this file as the current document, so the request was not sent again. You can close it.",
    COMPETING: "The current document is no longer the one this request was prepared for, so it was not sent again. Close the request and start again from the document the server shows now.",
    BLOCKED: "This product has a licence identity conflict, so the request was not sent again.",
    UNAVAILABLE: "The status could not be read cleanly, so the request was not sent again. Refresh the status first.",
  });

  const statusIsClean = () => S.ws.status === "ready" && !S.ws.error && !!S.ws.data && !S.ws.dirty;

  async function registerFlow({ replay = false } = {}) {
    if (!requireEditor("adding a document")) return;
    const doc = S.ws.doc;
    if (isBusy()) return;
    const op = beginOp("register-support-document");
    const productId = op.productId;
    const gate = documentGate(op, "register");
    if (!gate.ok) {
      setDocMessage(doc, "warning", gate.why, "error");
      paintWorkspace();
      return;
    }
    let att = doc.attempt;
    if (replay) {
      if (!att) return;
      // The verdict stored when the request was frozen is not trusted: judge it again against the latest clean read, now.
      att.outcome = classifyAttempt(att.input, gate.view);
      if (att.outcome.kind === "OBSERVED") releaseKey(op, att.fingerprint);
      if (att.outcome.kind !== "REPLAYABLE") {
        setDocMessage(doc, "warning", REPLAY_REFUSAL[att.outcome.kind] || REPLAY_REFUSAL.UNAVAILABLE, "error");
        paintWorkspace();
        return;
      }
    } else {
      if (att) return; // a request is waiting for an answer: it must be resolved, not duplicated
      if (!doc.file || !doc.inspect?.ok || String(doc.reason || "").trim().length < 10) return;
      const input = Object.freeze({
        productId,
        originalFileName: doc.file.name,
        mimeType: "application/pdf",
        fileSizeBytes: doc.file.size,
        contentSha256: doc.inspect.sha256,
        expectedCurrentAssetId: gate.view.expectedAssetId, // null ONLY for a proven first registration, otherwise the exact current id
        reason: String(doc.reason).trim(),
      });
      const fingerprint = registerFingerprint(input);
      att = { input, path: supportDocumentStoragePath(productId, input.originalFileName), fingerprint, key: keys.keyFor(fingerprint), outcome: null, file: doc.file };
    }
    const input = att.input;
    const mine = () => (sameWorkspace(op) ? S.ws.doc : null);
    const known = (doc.knownUploads || []).some((k) => k.path === att.path && k.sha256 === input.contentSha256 && k.size === input.fileSizeBytes);
    const unlock = acquireLock(op);
    if (!unlock) return;
    try {
      if (!replay && !known) {
        Object.assign(doc, { phase: "uploading", message: "Uploading the file\u2026", messageTone: "info" });
        paintWorkspace();
        try {
          await uploadApprovedProductCopyObject(att.path, att.file, "application/pdf"); // governed bucket call; upsert is false so nothing is overwritten
          const d = mine();
          if (d) d.knownUploads = [...(d.knownUploads || []), { path: att.path, sha256: input.contentSha256, size: input.fileSizeBytes }];
        } catch (err) {
          releaseKey(op, att.fingerprint);
          const d = mine();
          if (!d) return;
          d.phase = "error";
          d.messageTone = isExistsError(err) ? "warning" : "danger";
          d.message = isExistsError(err)
            ? "A file with this name is already stored for this product. It was not replaced and was not used, because this page cannot tell whose file it is and will not register something it did not upload. Rename your file and choose it again."
            : "The file could not be uploaded, so nothing was registered. Check the connection and try again.";
          return;
        }
        if (!sameSession(op)) return;
      }
      // The upload took time. Re-decide from the latest snapshot; the request is only sent against the exact document it was prepared for.
      if (!replay) {
        const g2 = documentGate(op, "register");
        if (!g2.ok || g2.view.expectedAssetId !== input.expectedCurrentAssetId) {
          releaseKey(op, att.fingerprint);
          const d = mine();
          if (d) setDocMessage(d, "warning", `${g2.ok ? "The current document changed while the file was uploading." : g2.why} The file is stored but nothing was registered. Check the status and choose \u201cRegister the stored file\u201d if it is still wanted.`, "error");
          return;
        }
      }
      const d1 = mine();
      if (d1) Object.assign(d1, { phase: "registering", message: replay ? "Sending the same request again\u2026" : "Registering the file\u2026", messageTone: "info", attempt: replay ? d1.attempt : null });
      paintWorkspace();
      let res;
      try {
        res = await api.registerSupportingDocument({ ...input, storagePath: att.path, idempotencyKey: att.key });
      } catch (err) {
        if (!sameSession(op)) return;
        const info = await describeError(err, "register-support-document");
        if (!sameSession(op)) return; // the account changed while the error was being classified: nothing of it may reach the new user
        const unknown = err?.name !== "ProgrammeInputError" && (err?.name === "ProgrammeContractError" || (!err?.sqlstate && err?.name === "ProgrammeRequestError"));
        const d = mine();
        if (unknown) {
          // The answer was lost or malformed. Freeze exactly what was asked; nothing about it may change.
          if (d) {
            d.attempt = att;
            att.outcome = null;
            setDocMessage(d, "warning", `${info.title}. The outcome is not known: the file may or may not have been registered. The status is being re-read. Do not choose the file again.${info.reference ? ` Reference: ${info.reference}.` : ""}`, "error");
          }
          unlock(); // hand the lock to the reconciliation that follows, which takes its own lease
          await reconcileAttempt();
          return;
        }
        releaseKey(op, att.fingerprint);
        if (d) {
          d.attempt = null;
          setDocMessage(d, "danger", `${info.title}. ${info.action}${info.reference ? ` Reference: ${info.reference}.` : ""}${info.class === "STALE_ROW_VERSION" ? " The current document changed since this page last read it. The status is being reloaded; check it before registering again." : ""}`, "error");
        }
        if (info.class === "STALE_ROW_VERSION" && sameWorkspace(op)) {
          invalidate({ productId, scopes: ["workspace"] });
          await flushRefresh({ now: true });
        }
        return;
      }
      releaseKey(op, att.fingerprint);
      if (!sameSession(op)) return;
      const d = mine();
      if (d) {
        d.attempt = null;
        d.file = null;
        d.inspect = null;
        setDocMessage(d, "info", "The server accepted the registration. Reading the current document\u2026", "registered");
      }
      // The response is not an authority for which document is current: re-read the canonical product readiness.
      invalidate({ productId, scopes: ["workspace", "summary", "inventory", "worklist", "outstanding", "activity", "stale"] });
      await flushRefresh({ now: true });
      const d2 = mine();
      if (d2) {
        const v2 = statusIsClean() ? M.supportDocumentView(S.ws.data) : null;
        const cur = v2?.mode === "current" ? v2.current : null;
        const sameAsset = !!cur && cur.asset_id === res.assetId;
        const sameMeta = sameAsset && cur.original_file_name === input.originalFileName && cur.claimed_sha256 === input.contentSha256 && cur.file_size_bytes === input.fileSizeBytes;
        if (sameMeta) {
          // Worded from the canonical state the server reports now, never from an assumption about what a new registration is.
          const tail = v2.stateCode === "REGISTERED_UNVERIFIED" ? " It does not count as verified until the byte check succeeds." : "";
          setDocMessage(d2, v2.stateCode === "REGISTERED_UNVERIFIED" || v2.stateCode === "VERIFIED" ? "success" : "warning", `${res.replayed ? "The server already had this exact request. " : ""}The server shows ${cur.original_file_name || "the file"} (document ${cur.asset_id}) as the current document. Its status is \u201c${v2.state.label}\u201d.${tail}`, "registered");
        } else if (sameAsset) {
          setDocMessage(d2, "warning", `The registration was accepted for document ${res.assetId}, but the server shows a different file name, size or fingerprint for it than the one that was sent. Check the current document before doing anything else.`, "registered");
        } else if (cur) {
          setDocMessage(d2, "warning", `The registration was accepted for document ${res.assetId}, but the server now shows document ${cur.asset_id} as current. Check the current document before doing anything else.`, "registered");
        } else {
          setDocMessage(d2, "warning", "The registration was accepted, but a clean re-read of the status could not confirm which document is current. Refresh the status before relying on it.", "registered");
        }
      }
    } finally {
      unlock();
      paintWorkspace();
    }
  }

  async function verifyFlow(trigger) {
    if (!requireEditor("the byte check")) return;
    if (isBusy()) return;
    const op = beginOp("verify-support-document");
    const productId = op.productId;
    const gate = documentGate(op, "verify");
    if (!gate.ok) {
      setDocMessage(S.ws.doc, "warning", gate.why, "error");
      paintWorkspace();
      return;
    }
    const target = { assetId: gate.view.current.asset_id, name: gate.view.current.original_file_name, claimed: gate.view.current.claimed_sha256, size: gate.view.current.file_size_bytes };
    const ok = await confirmDialog({
      title: "Run byte check?",
      returnFocus: trigger,
      confirmLabel: "Run byte check",
      bodyHtml: `<p>The server will download <strong>${esc(target.name || `document ${target.assetId}`)}</strong>, confirm it is a PDF, and compare its size and fingerprint with what was registered. You do not need the original file on this computer.</p><p>The result is recorded permanently and attributed to you. It does not enter anything on the portal.</p>`,
    });
    if (!ok || !sameSession(op) || isBusy()) return;
    // The dialog can outlive the workspace, the permission or the document. Decide again, against the same exact document.
    const g2 = documentGate(op, "verify");
    if (!g2.ok || g2.view.current.asset_id !== target.assetId) {
      if (sameWorkspace(op)) {
        setDocMessage(S.ws.doc, "warning", `${g2.ok ? "The current document changed while the confirmation was open." : g2.why} The byte check was not started.`, "error");
        paintWorkspace();
      }
      return;
    }
    const mine = () => (sameWorkspace(op) ? S.ws.doc : null);
    const unlock = acquireLock(op);
    if (!unlock) return;
    const d0 = mine();
    if (d0) Object.assign(d0, { phase: "verifying", message: "Checking the stored file\u2026", messageTone: "info" });
    paintWorkspace();
    let message = "";
    let announceIt = false;
    try {
      let out;
      let threw = false;
      try {
        out = await api.verifySupportingDocument({
          productId,
          assetId: target.assetId,
          expectedUserId: op.userId, // the token is looked up for the actor who started the check
          // Revalidated after the token lookup returns and immediately before the request leaves: the account, the product and the
          // exact document must still be the ones the user confirmed.
          authorize: async () => {
            const g3 = documentGate(op, "verify");
            return g3.ok && g3.view.current.asset_id === target.assetId;
          },
        });
      } catch (err) {
        threw = err?.name !== "ProgrammeInputError" ? "unknown" : "input";
        out = { kind: threw === "input" ? "BAD_REQUEST" : "UNKNOWN_OUTCOME", refresh: threw === "unknown", recordedOutcome: threw === "input" ? "NONE" : "UNKNOWN" };
      }
      if (!sameSession(op)) return;
      const copy = M.describeVerifyOutcome(out);
      const recordedVerified = (out.kind === "VERIFIED_BYTES" || out.kind === "ALREADY_CHECKED") && out.integrityStatus === "VERIFIED_BYTES";
      if (out.refresh) {
        invalidate({ productId, scopes: ["workspace", "summary", "inventory", "worklist", "outstanding", "stale"] });
        await flushRefresh({ now: true });
      }
      let tone = copy.tone;
      message = `${copy.title}. ${copy.message}`;
      let success = false;
      if (sameWorkspace(op) && out.refresh) {
        const readOk = statusIsClean();
        const v2 = readOk ? M.supportDocumentView(S.ws.data) : null;
        if (recordedVerified) {
          const same = v2?.mode === "current" && v2.current.asset_id === target.assetId;
          if (!readOk) {
            tone = "warning";
            message = "The check reported success, but the status could not be cleanly re-read, so it is not confirmed. Refresh the status before relying on it.";
          } else if (!same) {
            tone = "warning";
            message = v2?.mode === "current" ? `The check applied to document ${target.assetId}, which has since been replaced by document ${v2.current.asset_id}. The current document has not been verified by this check.` : "The check reported success, but the refreshed status does not show that document as current. It is not confirmed.";
          } else if (v2.stateCode !== "VERIFIED") {
            tone = "warning";
            message = "The check reported success, but the refreshed server status does not confirm this document as verified. Refresh the status before relying on it.";
          } else if (v2.provenance !== "trusted") {
            // The server status says verified, but there is no matching record of the check to attribute to this request.
            tone = "warning";
            message = `${copy.title}. The server shows this document as verified, but the record of the check is not available to this page, so this page cannot confirm that this request produced it. The status is shown as the server reports it.`;
          } else {
            success = true;
            tone = "success";
            message = `${copy.title}. The server now shows ${v2.current.original_file_name || `document ${target.assetId}`} as verified, with the check recorded by ${W.actorLabel(v2.verified.byUserId, currentUserId())}.`;
          }
        } else if (out.kind === "UNKNOWN_OUTCOME" || threw === "unknown") {
          tone = "warning";
          message = `The byte check request did not return a result, so it is not known whether it was recorded. The status was re-read${readOk ? ` and now reads ${v2?.state?.label || "unavailable"} for the current document` : ", but that read also failed"}. Do not assume it passed or failed.`;
        }
      }
      const d = mine();
      if (d) {
        setDocMessage(d, tone, message, success ? "registered" : "error");
        announceIt = true; // only a result that belongs to the product still on screen is announced
      }
    } finally {
      unlock();
      paintWorkspace();
      if (message && announceIt) announce(message);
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
      else if (k === "replay") void registerFlow({ replay: true });
      else if (k === "reconcile") void reconcileAttempt();
      else if (k === "close-attempt") closeAttempt();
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

  function paintStaleLane() {
    const note = $("eapStaleLane");
    if (!note || S.view !== "review" || S.reviewLane !== "stale") return;
    note.hidden = false;
    const sm = S.summary;
    $("eapListBody").innerHTML = "";
    $("eapCountLine").textContent = "";
    $("eapPager").innerHTML = "";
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
      : `<p class="eap-muted">No product has changed since approval (server data as of ${esc(M.formatIst(sm.data.asOf))}).</p>`}`;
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
    else if (name === "retry-workspace") void loadWorkspaceReadiness();
    else if (name === "retry-stale") void loadStaleLane();
    else if (name === "refresh-worklist-status") void loadWorklistStatus();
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
      if (!S.list.selectMode && !requireEditor("selecting products to prepare")) return;
      S.list.selectMode = !S.list.selectMode;
      if (!S.list.selectMode) S.list.selected.clear();
      paintToolbarActions();
      paintList();
    } else if (name === "clear-selection") {
      S.list.selected.clear();
      paintSelectionBar();
      paintList();
    } else if (name === "open-prepare") {
      if (!requireEditor("preparing review rows")) return;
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
      if (S.ws.doc.attempt) return; // the request under way is frozen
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
    S.ws.doc = newDocState();
    keys.clear();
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
    S.list.selected.clear();
    S.list.cursors = [null];
    S.list.page = 0;
    S.activity = { status: "idle", data: null, error: null };
    S.staleLane = { status: "idle", error: null };
    S.serverStatus.clear();
    S.wl = emptyWorklistStatus();
    S.dirty.clear();
    S.lock = null;
    S.sessionUser = currentUserId();
    purgeLegacyHintKeys();
    resetWorkspace();
    keys.clear();
    paintWorkspace();
    annotateWorklist();
  }

  async function start() {
    if (S.started) return;
    S.started = true;
    purgeLegacyHintKeys();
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
