// public/shared/js/procurement-execution-console.js
import { supabase, inventoryPreviewReady } from "./supabaseClient.js";
import { describeOperationalStock, fetchOperationalStock, renderOperationalStock } from "./operational-stock.js?v=20261211-stock";
import { Platform } from "./platform.js";
import { mountModuleHome } from "./sasv-module-chrome.js";
// Versioned specifier: public/sw.js is protected on client PRs (release PR only), so the
// cache-first path for a new module is made safe by bumping this suffix on every edit.
import { createModalStack } from "./pec-modal-stack.js?v=20261124b";
// Purchase Allocations lens (core + V1 adapter + controller). Versioned for the same reason as above.
import { initPurchaseAllocationsLens } from "./pec-purchase-allocations.js?v=20261230-names3";
import { createItemNames, DEFAULT_NAME_MODE, NAME_MODES } from "./pec-item-names.js?v=20261230-names3";
import { rememberRecent, wireRecentEntries } from "./pec-recent-entries.js?v=20261230-names3";

// Single owner of dialog stacking + Escape dismissal (see pec-modal-stack.js).
const modalStack = createModalStack();

// ─── Module access (direct URL + read-only) ─────────────────────────────────
const MODULE_ID = "procurement-execution-console";
const MODULE_TARGET = `module:${MODULE_ID}`;
// One item-name view for the whole console: Name / Name (Alias) / Alias (display only).
const itemNames = createItemNames({
  moduleId: MODULE_ID,
  esc: (s) => esc(s),
  transientZ: (el) => modalStack.transientZ(el),
});
const inventoryPreviewMode = new URLSearchParams(window.location.search).get("inventoryPreview");
// Explicit read-only preview (?inventoryPreview=canonical): writers are disabled.
const canonicalInventoryPreview = inventoryPreviewMode === "canonical";
// Production default (C1): canonical consumption readers for the review panels. "?inventoryPreview=legacy" is the client rollback switch.
const canonicalConsumption = inventoryPreviewMode !== "legacy";

const accessState = {
  userId: null,
  canView: false,
  canEdit: false,
  loaded: false,
};

function setStatus(message, type = "info") {
  const el = qs("statusArea");
  if (!el) return;
  el.textContent = message || "";
  el.hidden = !message;
  el.classList.remove("error", "success", "info");
  if (message) el.classList.add(type);
}

function canAccessModule() {
  return Boolean(accessState.canView || accessState.canEdit);
}

function canWriteModule() {
  return !canonicalInventoryPreview && Boolean(accessState.canEdit);
}

function canPerformEditAction(actionLabel = "This action") {
  if (canWriteModule()) return true;
  toast(`${actionLabel} is not available with read-only access.`, "error");
  return false;
}

function markEditAction(el, reason = "Read-only access") {
  if (!el) return;
  el.dataset.editAction = "true";
  if (!el.dataset.originalTitle) {
    el.dataset.originalTitle = el.getAttribute("title") || "";
  }
  if (!el.dataset.viewOnlyReason) {
    el.dataset.viewOnlyReason = reason;
  }
}

function applyPermissionUi() {
  const hasAccess = canAccessModule();
  const canEdit = canWriteModule();

  document.body.classList.toggle("view-only-mode", hasAccess && !canEdit);

  const banner = qs("viewOnlyBanner");
  if (banner) {
    banner.hidden = !(hasAccess && !canEdit);
    if (canonicalInventoryPreview) banner.textContent = "Inventory review · Read only";
  }

  const moreActions = qs("prSecondaryActions");
  if (moreActions) {
    // View-only users get no menu of writer actions at all (not merely disabled items).
    if (!canEdit) moreActions.open = false;
    moreActions.hidden = !canEdit;
  }

  document.querySelectorAll("[data-edit-action='true']").forEach((el) => {
    if (
      !(
        el instanceof HTMLButtonElement ||
        el instanceof HTMLInputElement ||
        el instanceof HTMLSelectElement ||
        el instanceof HTMLTextAreaElement
      )
    ) {
      return;
    }

    if (!el.dataset.permissionTracked) {
      el.dataset.permissionTracked = "true";
      el.dataset.originalDisabled = String(el.disabled);
      el.dataset.originalTitle = el.getAttribute("title") || "";
    }

    if (!canEdit) {
      el.disabled = true;
      el.setAttribute("aria-disabled", "true");
      el.setAttribute("title", el.dataset.viewOnlyReason || "Read-only access");
      return;
    }

    el.setAttribute("aria-disabled", String(el.disabled));

    const originalTitle = el.dataset.originalTitle || "";
    if (originalTitle) {
      el.setAttribute("title", originalTitle);
    } else if (!el.disabled) {
      el.removeAttribute("title");
    }
  });
}

async function loadAccessState() {
  accessState.userId = null;
  accessState.canView = false;
  accessState.canEdit = false;
  accessState.loaded = false;

  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();

  if (sessionError || !session?.user?.id) {
    throw sessionError || new Error("No active session");
  }

  accessState.userId = session.user.id;
  const uid = accessState.userId;
  let found = null;

  try {
    const { data: perms, error } = await supabase.rpc("get_user_permissions", {
      p_user_id: uid,
    });
    if (!error && Array.isArray(perms)) {
      const hit = perms.find((r) => r?.target === MODULE_TARGET);
      if (hit) found = hit;
    }
  } catch {
    // fall through
  }

  if (!found) {
    try {
      const { data: canonicalRows } = await supabase
        .from("user_permissions_canonical")
        .select("can_view, can_edit")
        .eq("user_id", uid)
        .eq("target", MODULE_TARGET)
        .limit(1);
      if (Array.isArray(canonicalRows) && canonicalRows.length) {
        found = canonicalRows[0];
      }
    } catch {
      // fail closed
    }
  }

  if (found) {
    accessState.canView = Boolean(found.can_view);
    accessState.canEdit = Boolean(found.can_edit);
  }

  accessState.loaded = true;
}

// ─── Governed PEC read transports (no direct SELECT on Procurement views) ────
const ERP_QTY_DECIMALS = 3;
const DEFAULT_PAGE_SIZE = 30;

function asRpcRows(data) {
  return Array.isArray(data) ? data : [];
}

async function rpcPecPrHeaders() {
  const { data, error } = await supabase.rpc("proc_pec_pr_headers");
  if (error) throw error;
  return asRpcRows(data);
}

async function rpcPecPrLines(prId) {
  const { data, error } = await supabase.rpc("proc_pec_pr_lines", {
    p_pr_id: Number(prId),
  });
  if (error) throw error;
  return asRpcRows(data);
}

async function rpcPecIndentHeaders() {
  const { data, error } = await supabase.rpc("proc_pec_indent_headers");
  if (error) throw error;
  return asRpcRows(data);
}

async function rpcPecIndentLines(indentId) {
  const { data, error } = await supabase.rpc("proc_pec_indent_lines", {
    p_indent_id: Number(indentId),
  });
  if (error) throw error;
  return asRpcRows(data);
}

async function rpcPecBuylistMaterialClassOptions() {
  const { data, error } = await supabase.rpc(
    "proc_pec_buylist_material_class_options",
  );
  if (error) throw error;
  return asRpcRows(data);
}

async function rpcPecBuylistRmScopeOptions() {
  const { data, error } = await supabase.rpc(
    "proc_pec_buylist_rm_scope_options",
  );
  if (error) throw error;
  return asRpcRows(data);
}

async function rpcPecSourcingDecisions(indentId) {
  const { data, error } = await supabase.rpc("proc_pec_sourcing_decisions", {
    p_indent_id: indentId == null ? null : Number(indentId),
  });
  if (error) throw error;
  return asRpcRows(data);
}

async function rpcPecVendorDetails(vendorIds) {
  const ids = Array.isArray(vendorIds)
    ? vendorIds
        .map((id) => Number(id))
        .filter((id) => Number.isFinite(id) && id > 0)
    : [];
  const { data, error } = await supabase.rpc("proc_pec_vendor_details", {
    p_vendor_ids: ids.length ? ids : null,
  });
  if (error) throw error;
  return asRpcRows(data);
}

function compareNumAsc(a, b) {
  return Number(a || 0) - Number(b || 0);
}

function compareNumDesc(a, b) {
  return Number(b || 0) - Number(a || 0);
}

function compareStrAsc(a, b) {
  return String(a ?? "").localeCompare(String(b ?? ""));
}

// ─── PEC-PAGING: live server-paged read contracts (draft server PR #323) ─────
// Paged RPCs return [{ row_data, total_count }]; an empty page is [] (no total).
// Filters are always sent to the server BEFORE paging; never filtered in JS.
const PEC_PAGE_LIMIT_MAX = 200;
const PEC_EXPORT_MAX_ROWS = 50000;

function unpackPagedRows(data) {
  const list = Array.isArray(data) ? data : [];
  return {
    rows: list.map((r) => (r && r.row_data !== undefined ? r.row_data : r)),
    total: list.length ? Number(list[0].total_count) || 0 : 0,
  };
}

function clampPageLimit(limit) {
  const n = Math.floor(Number(limit) || DEFAULT_PAGE_SIZE);
  return Math.min(PEC_PAGE_LIMIT_MAX, Math.max(1, n));
}

let pecRequestCounter = 0;

/** Strip anything that looks like a credential before a message is stored, shown or logged. */
function pecSanitizeMessage(message) {
  return String(message ?? "")
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(\.[A-Za-z0-9_-]*)?/g, "[token]")
    .replace(/(bearer|apikey|api_key|authorization|token|password)\s*[:=]?\s*\S+/gi, "$1 [redacted]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}

/**
 * Classify a failed RPC so the UI can say what actually happened:
 *   abort   - the request was cancelled (superseded requests are dropped before this is shown)
 *   network - no HTTP response (offline, DNS, iOS "Load failed", timeout)
 *   auth    - 401/403, expired JWT, permission denied
 *   server  - 5xx or a database timeout/cancel
 *   client  - other 4xx (bad request, contract mismatch)
 */
function pecClassifyError(error, status) {
  const msg = String(error?.message ?? error ?? "");
  const code = String(error?.code ?? "");
  const http = Number(status) || 0;
  if (error?.name === "AbortError" || /\babort(ed)?\b/i.test(msg)) return "abort";
  if (http === 401 || http === 403 || code === "PGRST301" || code === "42501" || /jwt|not authenticated|permission denied/i.test(msg)) return "auth";
  if (http >= 500 || /^5\d/.test(code) || code === "57014" || /statement timeout|canceling statement/i.test(msg)) return "server";
  if (http === 0 || /failed to fetch|load failed|network|timed? ?out|offline/i.test(msg)) return "network";
  return "client";
}

/** Message safe to show: sanitized diagnostics message when available. */
const pecErrText = (e) => e?.pecDiag?.message ?? pecSanitizeMessage(e?.message ?? e);

function pecDescribeError(error, { requestId, rpc, status }) {
  const err = error instanceof Error ? error : new Error(String(error?.message ?? error ?? "Request failed"));
  if (error && !(error instanceof Error)) {
    err.name = error.name || err.name;
    err.code = error.code;
  }
  err.pecDiag = {
    requestId,
    rpc,
    status: Number(status) || 0,
    code: String(error?.code ?? "") || null,
    kind: pecClassifyError(error, status),
    message: pecSanitizeMessage(error?.message ?? error),
  };
  return err;
}

async function rpcPecPaged(name, params, signal = null) {
  const requestId = `pec-${Date.now().toString(36)}-${++pecRequestCounter}`;
  let res;
  try {
    const query = supabase.rpc(name, params);
    res = await (signal && typeof query?.abortSignal === "function" ? query.abortSignal(signal) : query);
  } catch (thrown) {
    throw pecDescribeError(thrown, { requestId, rpc: name, status: 0 });
  }
  const { data, error } = res;
  if (error) throw pecDescribeError(error, { requestId, rpc: name, status: res.status ?? 0 });
  return unpackPagedRows(data);
}

/** Non-paged JSON-object RPC (e.g. the Purchase Allocations summary) with the same diagnostics as rpcPecPaged. */
async function rpcPecJson(name, params, signal = null) {
  const requestId = `pec-${Date.now().toString(36)}-${++pecRequestCounter}`;
  let res;
  try {
    const query = supabase.rpc(name, params);
    res = await (signal && typeof query?.abortSignal === "function" ? query.abortSignal(signal) : query);
  } catch (thrown) {
    throw pecDescribeError(thrown, { requestId, rpc: name, status: 0 });
  }
  if (res.error) throw pecDescribeError(res.error, { requestId, rpc: name, status: res.status ?? 0 });
  return res.data;
}

function rpcPecPrHeadersPaged({ status, classId, q, limit, offset, signal }) {
  return rpcPecPaged(
    "proc_pec_pr_headers_filtered_paged",
    {
      p_status: status || null,
      p_material_class_id: classId ? Number(classId) : null,
      p_q: q || null,
      p_limit: clampPageLimit(limit),
      p_offset: offset,
    },
    signal,
  );
}

function rpcPecIndentHeadersPaged({ status, classId, q, limit, offset, signal }) {
  return rpcPecPaged(
    "proc_pec_indent_headers_filtered_paged",
    {
      p_status: status || null,
      p_material_class_id: classId ? Number(classId) : null,
      p_q: q || null,
      p_limit: clampPageLimit(limit),
      p_offset: offset,
    },
    signal,
  );
}

function rpcPecExcessAuditPaged({ limit, offset, signal }) {
  return rpcPecPaged(
    "proc_pec_excess_acceptance_audit_paged",
    { p_limit: clampPageLimit(limit), p_offset: offset },
    signal,
  );
}


// ─── PEC-R2: bounded, server-backed incremental feed (replaces numbered pagers) ──
// One mechanism for PR, Indents, Excess, Audit and Vendor-wise: pages of
// `pageSize` rows come from the paged RPCs (never the whole table), filters are
// snapshotted at reset, responses of a superseded reset are dropped (latest
// wins + abort), duplicate keys are skipped, the offset advances by what the
// server returned, and loading stops at PEC_FEED_MAX_ROWS with an honest
// message. A visible "Load more" button is always available (keyboard /
// screen-reader / no-scroll-event fallback); scrolling near the bottom
// auto-loads the next page.
const PEC_FEED_MAX_ROWS = 1000;
const PEC_FEED_NEAR_PX = 240;
/** One automatic retry for transient failures (network / 5xx / unexpected abort); then an honest error + Retry. */
const PEC_FEED_AUTO_RETRIES = 1;
const PEC_FEED_RETRY_DELAY_MS = 700;
const pecIsTransientError = (e) => ["abort", "network", "server"].includes(e?.pecDiag?.kind);

/**
 * Footer shown under every incremental list: status text + an always-available
 * "Load more"/"Retry" button. Shared by the feeds and the Action Queue.
 */
function createFeedFooter({ scrollId, onMore, onRetry }) {
  let el = null;
  const host = () => (scrollId && typeof qs === "function" ? qs(scrollId) : null);
  function ensure() {
    const sc = host();
    if (!sc) return null;
    if (el && el.isConnected && el.parentElement === sc) return el;
    el = document.createElement("div");
    el.className = "pec-feed-footer";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    el.innerHTML =
      '<span class="pec-feed-status"></span><button type="button" class="pec-load-more" hidden></button>';
    el.querySelector("button").addEventListener("click", () => {
      if (el.dataset.mode === "retry") onRetry();
      else onMore();
    });
    sc.appendChild(el);
    return el;
  }
  return {
    element: () => el,
    /** st: { loaded, total, loading, error, ended, capped, loadedOnce } */
    paint(st) {
      const node = ensure();
      if (!node) return;
      const status = node.querySelector(".pec-feed-status");
      const btn = node.querySelector("button");
      const loaded = st.loaded;
      node.hidden = !st.loadedOnce && !st.loading && !st.error;
      let text = "";
      let btnText = "";
      node.dataset.mode = "";
      if (st.error && loaded > 0) {
        text = "Couldn't load more rows.";
        btnText = "Retry";
        node.dataset.mode = "retry";
      } else if (st.loading && loaded > 0) {
        text = "Loading more…";
      } else if (st.capped) {
        text = `Showing the first ${loaded} of ${st.total}. Narrow the search or filters to see the rest (exports include every matching row).`;
      } else if (!st.ended && loaded > 0) {
        text = `Showing ${loaded} of ${st.total}`;
        btnText = "Load more";
      } else if (loaded > 0) {
        text = loaded === 1 ? "End of list" : `End of list · ${loaded} shown`;
      }
      status.textContent = text;
      btn.textContent = btnText;
      btn.hidden = !btnText;
      btn.disabled = Boolean(st.loading);
      if (btnText) {
        btn.setAttribute(
          "aria-label",
          btnText === "Retry" ? "Retry loading more rows" : `Load more rows (${loaded} of ${st.total} shown)`,
        );
      } else btn.removeAttribute("aria-label");
    },
  };
}

function createFeed(cfg) {
  let seq = 0;
  let ctrl = null;
  let scrollBound = null;
  const f = {
    rows: [],
    total: 0,
    offset: 0,
    keys: new Set(),
    loading: false,
    error: null,
    ended: false,
    capped: false,
    loadedOnce: false,
    params: null,
  };
  const pageSize = () => clampPageLimit(cfg.pageSize ? cfg.pageSize() : DEFAULT_PAGE_SIZE);
  const scrollEl = () => (cfg.scrollId && typeof qs === "function" ? qs(cfg.scrollId) : null);
  const footer = createFeedFooter({
    scrollId: cfg.scrollId,
    onMore: () => feed.loadMore(),
    onRetry: () => feed.retry(),
  });

  function paint() {
    footer.paint({
      loaded: f.rows.length,
      total: f.total,
      loading: f.loading,
      error: f.error,
      ended: f.ended,
      capped: f.capped,
      loadedOnce: f.loadedOnce,
    });
    const sc = scrollEl();
    if (sc && scrollBound !== sc) {
      sc.addEventListener("scroll", onScroll, { passive: true });
      scrollBound = sc;
    }
  }

  function nearBottom() {
    const sc = scrollEl();
    const el = footer.element();
    if (!sc || !el || sc.offsetParent === null) return false;
    return el.getBoundingClientRect().top <= sc.getBoundingClientRect().bottom + PEC_FEED_NEAR_PX;
  }
  let raf = 0;
  function maybeFill() {
    if (raf || typeof requestAnimationFrame !== "function") return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (!f.ended && !f.capped && !f.loading && !f.error && f.loadedOnce && nearBottom()) feed.loadMore();
    });
  }
  function onScroll() {
    maybeFill();
  }

  async function load(first) {
    const mine = seq;
    f.loading = true;
    f.error = null;
    paint();
    let attempts = 0;
    try {
      let page;
      for (;;) {
        attempts += 1;
        ctrl = typeof AbortController === "function" ? new AbortController() : null;
        const myCtrl = ctrl;
        try {
          page = await cfg.fetchPage({
            offset: f.offset,
            limit: pageSize(),
            signal: myCtrl?.signal || null,
            params: f.params,
            first,
          });
          break;
        } catch (error) {
          if (mine !== seq) return;
          if (attempts <= PEC_FEED_AUTO_RETRIES && pecIsTransientError(error)) {
            await new Promise((r) => setTimeout(r, PEC_FEED_RETRY_DELAY_MS));
            if (mine !== seq) return; // superseded while waiting
            continue;
          }
          throw error;
        }
      }
      if (mine !== seq) return;
      f.total = page.total;
      f.offset += page.rows.length;
      for (const row of page.rows) {
        const key = cfg.keyOf(row);
        if (f.keys.has(key)) continue;
        f.keys.add(key);
        f.rows.push(row);
      }
      if (!page.rows.length || f.offset >= f.total) f.ended = true;
      else if (f.rows.length >= PEC_FEED_MAX_ROWS) f.capped = true;
      f.loadedOnce = true;
    } catch (error) {
      if (mine !== seq) return;
      if (error?.pecDiag) error.pecDiag.attempts = attempts;
      if (error?.pecDiag) console.warn("[PEC] load failed", { feed: cfg.name, ...error.pecDiag });
      f.error = error;
    } finally {
      if (mine === seq) {
        f.loading = false;
        ctrl = null;
      }
    }
    if (mine !== seq) return;
    cfg.onUpdate(f, { first });
    paint();
    maybeFill();
  }

  const feed = {
    state: f,
    /** New filters/search: drop everything, scroll to top, load page 1. */
    reset() {
      seq += 1;
      ctrl?.abort();
      f.rows = [];
      f.keys = new Set();
      f.offset = 0;
      f.total = 0;
      f.ended = false;
      f.capped = false;
      f.error = null;
      f.loading = false;
      f.loadedOnce = false;
      f.params = cfg.snapshotParams ? cfg.snapshotParams() : null;
      const sc = scrollEl();
      if (sc) sc.scrollTop = 0;
      return load(true);
    },
    /** First page already fetched elsewhere (Vendor-wise): adopt it. */
    seed(rows, total, params = null) {
      seq += 1;
      ctrl?.abort();
      f.keys = new Set();
      f.rows = [];
      for (const row of rows) {
        const key = cfg.keyOf(row);
        if (f.keys.has(key)) continue;
        f.keys.add(key);
        f.rows.push(row);
      }
      f.offset = rows.length;
      f.total = total;
      f.error = null;
      f.loading = false;
      f.params = params;
      f.ended = !rows.length || f.offset >= total;
      f.capped = !f.ended && f.rows.length >= PEC_FEED_MAX_ROWS;
      f.loadedOnce = true;
      paint();
      maybeFill();
    },
    loadMore() {
      if (f.loading || f.ended || f.capped || !f.loadedOnce) return Promise.resolve();
      return load(false);
    },
    retry() {
      f.error = null;
      return load(!f.rows.length);
    },
    /** Mark the list as fully loaded by a non-paged path (split-only). */
    complete(rows) {
      seq += 1;
      ctrl?.abort();
      f.rows = rows;
      f.keys = new Set(rows.map(cfg.keyOf));
      f.offset = rows.length;
      f.total = rows.length;
      f.ended = true;
      f.capped = false;
      f.error = null;
      f.loading = false;
      f.loadedOnce = true;
      paint();
    },
    paint,
    fill: maybeFill,
  };
  return feed;
}

let prLineAll = [];
let prLineFiltered = [];
let prLinePageSize = 50;
let prLineVisibleCount = 0;
let prLineFilterValue = "all";
let pendingPrQtyFocusLineId = null;
let iLineQuery = "";
let iLineFilter = "all";
const iLinePageSize = 75;
let iLineVisibleCount = 0;
let iLineFilteredRows = [];
let aqRawRows = [];
let aqRows = [];
let aqOffset = 0;
let aqPageSize = 75;
let aqHasMore = true;
let aqLoading = false;
let aqLoadingMore = false;
let aqTotalCount = 0;
let aqSelectedOnly = false;
let aqUnselectedOnly = false;
let aqGroupMode = "none";
let aqRequestSeq = 0;
let aqIndentOptionsLoaded = false;
let aqSearchDebounceMs = 500;

const state = {
  tab: "pr",
  // shared pagination for PR / Indents / Excess / Excess Audit
  pageSize: DEFAULT_PAGE_SIZE,
  // action queue
  rows: [],
  selected: null,
  actionLoaded: false,
  // PR tab
  prRows: [],
  selectedPr: null,
  prLinesRows: [],
  // indents tab
  indentsRows: [],
  selectedIndent: null,
  currentIndentId: null,
  indentLinesRows: [],
  selectedIndentLine: null,
  // excess tab
  excessTotalCount: 0,
  excessRows: [],
  excessAuditTotalCount: 0,
  excessAuditRows: [],
  excessModal: null,
  excessFilters: {
    materialClassId: "",
    datePreset: "30d",
    dateFrom: "",
    dateTo: "",
    minQty: 0,
    vendorQ: "",
    itemQ: "",
    unmappedOnly: false,
  },
  // vendor-wise buylist tab
  vwl: {
    pageSize: 75,
    totalCount: null,
    search: "",
    vendorFilterKey: "",
    vendorFilterOptions: [],
    rows: [],
    splitRows: [],
    splitLookup: {},
    loaded: false,
  },
  // vendor tab
  vendorPage: 0,
  vendorPageSize: 75,
  vendorQuery: "",
  vendorLoading: false,
  vendorsRows: [],
  vendorTotalCount: null,
  vendorList: [],
};

state.vwlFilters = state.vwlFilters || {
  materialClassId: "",
  materialClassCode: "",
  rmScope: "",
  rateStatus: "",
  assignmentStatus: "",
  splitOnly: false,
};

state.vwlMaterialClassOptions = state.vwlMaterialClassOptions || [];
state.vwlRmScopeOptions = state.vwlRmScopeOptions || [];
state.vwlSplitReview = state.vwlSplitReview || null;
state.vwlBreakdownRow = state.vwlBreakdownRow || null;

state.vendorLookup = state.vendorLookup || {
  recent: [],
  byId: new Map(),
  requestSeq: 0,
};

state.vendorModal = state.vendorModal || {
  row: null,
  selectedVendorId: null,
  selectedVendorName: "",
  selectedSource: null,
  suggestedVendors: [],
  suggestedVendorIds: new Set(),
  selectedSuggestedRate: null,
  searchRows: [],
  searchRequestSeq: 0,
  searchDebounceTimer: null,
  origin: "action-queue", // "action-queue" | "indent" (PEC-ERP-C2)
  saving: false,
};

let vwlSplitActionConfirmResolve = null;

// Column headers for the PDF/CSV/TSV requisition form (single source of truth)
const INDENT_REQUISITION_HEADERS = [
  "SN",
  "Category",
  "Material Description",
  "Brand / Part No",
  "UOM",
  "Qty. Requested",
  "Qty. in Stock",
  "Qty. to be Purchased",
  "Unit Price",
  "Preferred Supplier Name",
  "Remarks",
];

function qs(id) {
  return document.getElementById(id);
}

function moveFocusOutsideModal(backdrop, candidates = []) {
  if (!backdrop) return;
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !backdrop.contains(active)) return;

  for (const el of candidates) {
    if (!(el instanceof HTMLElement)) continue;
    if (!document.contains(el)) continue;
    if (
      el.matches(":disabled") ||
      el.getAttribute("aria-disabled") === "true"
    ) {
      continue;
    }
    try {
      el.focus();
    } catch {
      // no-op
    }
    if (!backdrop.contains(document.activeElement)) return;
  }

  active.blur();
  if (!backdrop.contains(document.activeElement)) return;

  const body = document.body;
  const hadTabIndex = body.hasAttribute("tabindex");
  if (!hadTabIndex) body.setAttribute("tabindex", "-1");
  body.focus();
  if (!hadTabIndex) body.removeAttribute("tabindex");
}

function hideModalBackdrop(backdrop, candidates = []) {
  if (!backdrop) return;
  moveFocusOutsideModal(backdrop, [...candidates, qs("homeBtn")]);
  backdrop.classList.remove("show");
  backdrop.setAttribute("aria-hidden", "true");
}

let lastFocusedBeforeGeneratePrModal = null;
let lastFocusedBeforePrViewModal = null;
let lastFocusedBeforePrRebuildModal = null;
let lastFocusedBeforeDetailModal = null;

function ensureIconBtnA11y(id, label) {
  const el = document.getElementById(id);
  if (!el) return;
  if (!el.getAttribute("aria-label")) el.setAttribute("aria-label", label);
  if (!el.getAttribute("title")) el.setAttribute("title", label);
}

// ─── PEC-ERP-C1: shared presentation helpers (no business logic) ────────────

/**
 * Render a single full-width status row (empty / error / loading) into a
 * table body. Presentation only; callers decide when to use it.
 * @param {HTMLElement|null} tbody
 * @param {number} colspan
 * @param {"empty"|"error"|"loading"} kind
 * @param {string} title
 * @param {string} [detail]
 */
/** Honest, actionable load-error state: says what failed (network / session / server / request),
 *  shows sanitized diagnostics and offers Retry. Never blames the search or filters. */
function renderFeedErrorState(tbody, colspan, subject, error, onRetry) {
  const d = error?.pecDiag || {};
  const text = {
    network: ["could not be loaded — network problem.", "Check the connection, then retry."],
    auth: ["could not be loaded — session problem.", "Your session may have expired. Sign in again, then retry."],
    server: ["could not be loaded — the server did not complete the request.", "This is usually temporary. Retry in a moment."],
    client: ["could not be loaded — the request was rejected.", "Retry; if it persists, report the diagnostics below."],
    abort: ["loading was interrupted.", "Retry to load the list."],
  }[d.kind] || ["could not be loaded.", "Retry to load the list."];
  renderTableStateRow(tbody, colspan, "error", `${subject} ${text[0]}`, text[1]);
  const td = tbody.querySelector("td");
  if (!td) return;
  if (d.rpc) {
    const diag = document.createElement("span");
    diag.className = "pec-error-diag";
    diag.dataset.pecDiag = "1";
    diag.textContent = [d.rpc, d.status ? `HTTP ${d.status}` : "no response", d.code ? `code ${d.code}` : null, `req ${d.requestId}`, d.attempts > 1 ? `${d.attempts} attempts` : null].filter(Boolean).join(" · ");
    td.appendChild(diag);
  }
  if (onRetry) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pec-load-more pec-error-retry";
    btn.textContent = "Retry";
    btn.addEventListener("click", () => onRetry());
    td.appendChild(btn);
  }
}

function renderTableStateRow(tbody, colspan, kind, title, detail = "") {
  if (!tbody) return;
  tbody.innerHTML = "";
  const tr = document.createElement("tr");
  tr.className = "pec-table-state-row";
  const td = document.createElement("td");
  td.colSpan = colspan;
  td.className = `pec-table-state is-${kind}`;
  td.setAttribute("role", kind === "error" ? "alert" : "status");
  const t = document.createElement("span");
  t.className = "pec-table-state-title";
  t.textContent = title;
  td.appendChild(t);
  if (detail) {
    const d = document.createElement("span");
    d.textContent = detail;
    td.appendChild(d);
  }
  tr.appendChild(td);
  tbody.appendChild(tr);
}

/**
 * Wide screens: show a visible text label beside the icon on action buttons.
 * Narrow screens: CSS hides the label; aria-label/title remain for a11y.
 * Skips pager, clear and close controls, which are icon-only by SASV design.
 */
const PEC_ICON_ONLY_IDS = new Set(["workflowGuideBtn"]);
function applyResponsiveActionLabels(root = document) {
  const skip = /(Prev|Next)$/;
  root
    .querySelectorAll(".icon-btn, .pec-filter-btn")
    .forEach((btn) => {
      if (!(btn instanceof HTMLElement)) return;
      if (btn.classList.contains("modal-close-btn")) return;
      if (btn.classList.contains("with-label")) return;
      if (btn.querySelector(".pec-action-label, .btn-label")) return;
      if (PEC_ICON_ONLY_IDS.has(btn.id)) return;
      if (skip.test(btn.id || "")) return;
      // Prefer the short tooltip text over a longer descriptive aria-label.
      // Visible label drops explanatory parentheticals kept in the tooltip,
      // e.g. "Close Strict (only if fully satisfied)" -> "Close Strict".
      const label = (
        btn.getAttribute("title") ||
        btn.getAttribute("aria-label") ||
        ""
      )
        .replace(/\s*\(.*\)\s*$/, "")
        .trim();
      if (!label || /page$/i.test(label) || /^clear\b/i.test(label)) return;
      const span = document.createElement("span");
      span.className = "pec-action-label";
      span.textContent = label;
      btn.appendChild(span);
      btn.classList.add("has-action-label");
    });
}

/**
 * Buttons are also created/re-rendered after boot (status actions, modal
 * button upgrades via toIconBtn). Re-apply labels (idempotent) after DOM
 * changes, coalesced to one pass per animation frame.
 */
function observeResponsiveActionLabels() {
  if (typeof MutationObserver !== "function" || !document.body) return;
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      applyResponsiveActionLabels();
      applyRowCards();
      mirrorLensCount();
    });
  }).observe(document.body, { childList: true, subtree: true });
}

/**
 * Narrow screens show every data table row as a labelled card (pure CSS on
 * `table.pec-card-table`, one mechanism for all lists). Each cell gets its
 * column heading as `data-label`; rows that open a detail are made keyboard
 * reachable (Enter/Space activate them like a click).
 */
/** "2027-01-01" or "2027-01" → "Jan 2027". */
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function monthLabel(iso) {
  const [, y, m] = /^(\d{4})-(\d{2})/.exec(String(iso ?? "")) || [];
  return MONTH_NAMES[Number(m) - 1] ? `${MONTH_NAMES[Number(m) - 1]} ${y}` : "";
}
/** The planning horizon as people read it: "Jan 2027 - Mar 2027". */
function horizonLabel(start, end) {
  return [monthLabel(start), monthLabel(end)].filter(Boolean).join(" - ");
}

/**
 * Compact ERP record card (≤640px, one CSS mechanism in the shared stylesheet).
 * Field priority per list is declared here by column heading, not by CSS position:
 *   title  = the record identifier (first line, bold)
 *   status = status/band pill, trailing the title (label suppressed, name kept in title attr)
 *   key    = the one decisive number, trailing the title
 *   sub    = a second line without label (context that explains the title)
 *   note   = long free text on its own full-width line
 *   aux    = low-frequency fields, shown at the end
 *   field  = cells holding inputs/selects/buttons (label stacked above the control)
 *   meta   = everything else: inline "Label value" pairs (default)
 */
const PEC_CARD_ROLES = {
  prTbody: { "PR Number": "title", Status: "status", "Eff. From": "meta", Horizon: "meta", Class: "meta", Scope: "meta", Lines: "meta" },
  iTbody: { "Indent Number": "title", Status: "status", "Indent ID": "aux" },
  vwlTbody: { Item: "title", Amount: "key", "Vendor / Local Purchase": "sub" },
  aqTbody: { Item: "title", "Qty Pending": "key", Band: "status", "Indent#": "sub" },
  eTbody: { Item: "title", "Net Unalloc": "key", Voucher: "sub" },
  paMaterialTbody: { Material: "title", Status: "status", Unallocated: "key", "Matching indent": "meta" },
  paVendorTbody: { Supplier: "title", Unallocated: "key" },
  prLinesTbody: { Item: "title", "Final Qty": "key", Reason: "note" },
  iLinesTbody: { Item: "title", Remaining: "key", "#": "aux" },
  eAuditTbody: { Item: "title", "Accepted Qty": "key", Reason: "note" },
  vwlBdTbody: { "Indent #": "title", Status: "status", Amount: "key" },
};

function applyRowCards(root = document) {
  root.querySelectorAll("table.erp-table").forEach((table) => {
    const heads = [...table.querySelectorAll("thead th")]
      .filter((th) => !th.hidden)
      .map((th) => th.textContent.replace(/\s+/g, " ").trim());
    table.classList.add("pec-card-table");
    const roles = PEC_CARD_ROLES[table.querySelector("tbody")?.id] || null;
    table.querySelectorAll("tbody > tr").forEach((tr) => {
      if (tr.classList.contains("pec-table-state-row")) return;
      let i = 0;
      for (const td of tr.children) {
        if (td.tagName !== "TD") continue;
        if (!td.dataset.label && heads[i] !== undefined) td.dataset.label = heads[i];
        if (!td.dataset.role) {
          let role = roles ? roles[td.dataset.label] : i === 0 ? "title" : "";
          if (!role) role = td.querySelector("input, select, textarea") ? "field" : "meta";
          td.dataset.role = role;
          if (role === "status") td.title = td.dataset.label || "";
        }
        i += td.colSpan > 1 ? td.colSpan : 1;
      }
      const clickable = tr.style.cursor === "pointer" || tr.classList.contains("clickable-row");
      if (clickable && !tr.hasAttribute("tabindex")) {
        tr.tabIndex = 0;
        tr.dataset.pecRow = "1";
      }
    });
  });
}

/** Narrow screens: the lens selector doubles as the title, so it also shows the active lens' count. */
function mirrorLensCount() {
  const el = qs("procTabCount");
  if (!el) return;
  const live = document.querySelector(".tab-panel.active .pec-lens-count");
  const text = (live?.textContent || "").trim();
  if (el.textContent !== text) el.textContent = text;
}

/** The one open/close trigger for every filter panel (lenses, line toolbars, Excess). */
function bindFilterTrigger(btnId, drawerId, focusId) {
  const btn = qs(btnId);
  const drawer = qs(drawerId);
  if (!btn || !drawer || btn._pecFilterBound) return;
  btn._pecFilterBound = true;
  btn.setAttribute("aria-controls", drawerId);
  btn.setAttribute("aria-haspopup", "dialog");
  drawer._ownerBtn = btn;
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleFilterDrawerFrom(btn, drawer, focusId ? qs(focusId) : null);
  });
}

/** Open/close a filter panel anchored to `btn`. Shared by every trigger of that panel (e.g. a lens's filter button
 *  and its selected-period indicator), so there is exactly one panel, one state and one open/close path. */
function toggleFilterDrawerFrom(btn, drawer, focusEl = null) {
  if (!btn || !drawer) return;
  if (drawer.classList.contains("open") && drawer._ownerBtn === btn) {
    closeFloatingFilterDrawer(btn, drawer);
  } else {
    closeVendorBuylistDrawers?.(null);
    openFloatingFilterDrawer(btn, drawer, focusEl);
  }
}

function wireFilterTriggers() {
  [
    ["aqFilterBtn", "aqFilterDrawer"],
    ["prFilterBtn", "prFilterDrawer"],
    ["iFilterBtn", "iFilterDrawer"],
    ["vwlFilterBtn", "vwlFilterDrawer"],
    ["eFilterBtn", "eFilterPanel"],
    ["paFilterBtn", "paFilterDrawer"],
    ["prLineFilterBtn", "prLineFilterDrawer", "prLineFilterSelect"],
    ["iLineFilterBtn", "iLineFilterDrawer", "iLineFilterSelect"],
  ].forEach(([b, d, f]) => bindFilterTrigger(b, d, f));
}

// ── Item names: one panel and one setting, opened from every lens or dialog that lists items ──
const ITEM_NAME_BTN_IDS = ["vwlNameBtn", "aqNameBtn", "paNameBtn", "eNameBtn", "prLineNameBtn", "iLineNameBtn"];

function syncItemNameControls() {
  const mode = itemNames.mode();
  qs("pecNameViewSeg")?.querySelectorAll("[data-pec-name-mode]").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.pecNameMode === mode));
  });
  ITEM_NAME_BTN_IDS.map(qs).forEach((btn) => {
    if (!btn) return;
    btn.setAttribute("aria-label", `Item names: showing ${itemNames.modeLabel()}`);
    btn.classList.toggle("pec-filter-btn--active", mode !== DEFAULT_NAME_MODE);
  });
}

function wireItemNameView() {
  itemNames.install();
  modalStack.registerTransientSource(() => [itemNames.openInfo()].filter(Boolean));
  const drawer = qs("pecNameViewDrawer");
  const seg = qs("pecNameViewSeg");
  if (!drawer || !seg) return;
  seg.innerHTML = NAME_MODES.map(([mode, label]) =>
    `<button type="button" class="pa-seg-btn" data-pec-name-mode="${mode}" aria-pressed="false">${esc(label)}</button>`).join("");
  seg.addEventListener("click", (e) => {
    const b = e.target.closest("[data-pec-name-mode]");
    if (b) itemNames.setMode(b.dataset.pecNameMode);
  });
  qs("pecNameViewReset")?.addEventListener("click", () => itemNames.setMode(DEFAULT_NAME_MODE));
  ITEM_NAME_BTN_IDS.map(qs).forEach((btn) => btn?.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleFilterDrawerFrom(btn, drawer, seg.querySelector('[aria-pressed="true"]'));
  }));
  itemNames.onChange(() => {
    syncItemNameControls();
    refreshIndPlanNames();
  });
  syncItemNameControls();
}

/** On-device search also matches aliases: if they arrive while a search is active, filter once more. */
function refilterWhenAliasesArrive(rows, refilter) {
  void itemNames.ensure((rows || []).map((r) => r.stock_item_id)).then((learned) => {
    if (learned) refilter();
  });
}

function wireRowKeyboardActivation() {
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const tr = e.target instanceof Element ? e.target.closest("tr[data-pec-row]") : null;
    if (!tr || e.target !== tr) return; // never hijack keys inside inputs/buttons in the row
    e.preventDefault();
    tr.click();
  });
}

/** WAI-ARIA tabs wiring for the five lenses (roles, selection, arrow keys). */
function applyTabAria(activeTab) {
  const tabs = Array.from(document.querySelectorAll(".tabs .tab-btn[data-tab]"));
  tabs.forEach((b) => {
    b.setAttribute("role", "tab");
    b.setAttribute("type", "button");
    b.setAttribute("aria-controls", `tab-${b.dataset.tab}`);
    if (!b.id) b.id = `tabbtn-${b.dataset.tab}`;
    const on = b.dataset.tab === activeTab;
    b.setAttribute("aria-selected", on ? "true" : "false");
    b.tabIndex = on ? 0 : -1;
  });
  document.querySelectorAll(".tab-panel").forEach((p) => {
    p.setAttribute("role", "tabpanel");
    const btn = document.getElementById(`tabbtn-${p.id.replace(/^tab-/, "")}`);
    if (btn) p.setAttribute("aria-labelledby", btn.id);
  });
}

function wireTabKeyboard() {
  const list = document.querySelector(".tabs");
  if (!list || list.dataset.pecKeys === "1") return;
  list.dataset.pecKeys = "1";
  list.addEventListener("keydown", (e) => {
    const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keys.includes(e.key)) return;
    const tabs = Array.from(list.querySelectorAll(".tab-btn[data-tab]"));
    const i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    let n = i;
    if (e.key === "ArrowRight") n = (i + 1) % tabs.length;
    if (e.key === "ArrowLeft") n = (i - 1 + tabs.length) % tabs.length;
    if (e.key === "Home") n = 0;
    if (e.key === "End") n = tabs.length - 1;
    tabs[n].focus();
    tabs[n].click();
  });
}

// ─── Icon helper ─────────────────────────────────────────────────────────────
const _svgPaths = {
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  refresh:
    '<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
  arrowRight:
    '<line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>',
  wand: '<path d="M15 4V2"/><path d="M15 16v-2"/><path d="M8 9h2"/><path d="M20 9h2"/><path d="M17.8 11.8 19 13"/><path d="M15 9h0"/><path d="M17.8 6.2 11 5"/><path d="M3 21l9-9"/><path d="M12.2 6.2 11 5"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  document:
    '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/>',
  download:
    '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
  checkCircle:
    '<circle cx="12" cy="12" r="10"/><polyline points="9 12 11 14 15 10"/>',
  alertTriangle:
    '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  lockCheck:
    '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/><polyline points="10 16 12 18 15 15"/>',
};

function iconSvg(name, size = 14) {
  const paths = _svgPaths[name] ?? "";
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" style="vertical-align:-2px;margin-right:4px">${paths}</svg>`;
}

function svgIcon(name, size = 16) {
  const paths = _svgPaths[name] ?? "";
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

function toIconBtn(btn, variant, label, iconName) {
  if (!btn) return;
  btn.type = "button";
  btn.classList.add("icon-btn", variant);
  btn.setAttribute("title", label);
  btn.setAttribute("aria-label", label);
  btn.innerHTML = svgIcon(iconName);
}

function upgradePrModalButtons(row) {
  const isDraft = row?.status === "draft";
  toIconBtn(qs("btnPrActivate"), "primary", "Activate PR", "arrowRight");
  toIconBtn(
    qs("btnPrClosePr"),
    "danger",
    isDraft ? "Cancel PR" : "Close PR",
    "x",
  );
  toIconBtn(qs("btnPrCreateIndent"), "primary", "Create Indent", "arrowRight");
  toIconBtn(qs("btnPrExportMenu"), "primary", "Export Form", "download");
  applyPermissionUi();
}

async function requireSession() {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) window.location.href = "../../login.html";
  return Boolean(session);
}

let purchaseAllocationsLens = null;
function getPurchaseAllocationsLens() {
  if (!purchaseAllocationsLens) {
    purchaseAllocationsLens = initPurchaseAllocationsLens({
      qs, esc, toast, createFeed, rpcPecPaged, rpcPecJson, hideModalBackdrop, applyRowCards, setTab,
      downloadText, makeExportTimestamp, toggleExportMenu, closeAllExportMenus,
      errText: (e) => pecErrText(e),
      pageSize: () => state.pageSize,
      toggleFilterDrawer: (btn, drawer, focusEl) => toggleFilterDrawerFrom(btn, drawer, focusEl),
      openIndent: (id, number) => jumpToIndent(id, number),
      itemNames,
    });
  }
  return purchaseAllocationsLens;
}

function setTab(tab) {
  closeVendorBuylistDrawers();
  closeAllProcurementFilterDrawers();
  state.tab = tab;
  document
    .querySelectorAll(".tab-btn")
    .forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  document
    .querySelectorAll(".tab-panel")
    .forEach((p) => p.classList.remove("active"));
  qs(`tab-${tab}`).classList.add("active");
  applyTabAria(tab);
  // lazy-load tab data on each visit
  if (tab === "action")
    loadActionQueue({ refreshIndentOptions: !aqIndentOptionsLoaded });
  if (tab === "pr") loadPrHeaders();
  if (tab === "indents") loadIndents();
  if (tab === "purchase-allocations") getPurchaseAllocationsLens().activate();
  if (tab === "excess") {
    loadExcess();
  }
  if (tab === "vendor-buylist") {
    if (!state.vwl.loaded) {
      state.vwl.loaded = true;
      loadVendorBuylist();
    }
  }
}

function fmt(n) {
  if (n === null || n === undefined) return "";
  const x = Number(n);
  if (Number.isNaN(x)) return String(n);
  return x.toLocaleString(undefined, { maximumFractionDigits: 6 });
}

function truncateToDecimals(value, decimals = ERP_QTY_DECIMALS) {
  const num = Number(value);
  if (!Number.isFinite(num)) return NaN;
  const factor = 10 ** Math.max(0, decimals);
  return Math.trunc(num * factor) / factor;
}

function fmtQty(n, decimals = ERP_QTY_DECIMALS) {
  if (n === null || n === undefined || n === "") return "";
  const truncated = truncateToDecimals(n, decimals);
  if (Number.isNaN(truncated)) return String(n);
  return truncated.toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  });
}

function qtyInputValue(n, decimals = ERP_QTY_DECIMALS) {
  const truncated = truncateToDecimals(n, decimals);
  if (Number.isNaN(truncated)) return "";
  return truncated
    .toFixed(decimals)
    .replace(/\.0+$/, "")
    .replace(/(\.\d*?)0+$/, "$1");
}

function formatMoney(n, withCurrency = false) {
  if (n === null || n === undefined || n === "") return "";
  const x = Number(n);
  if (Number.isNaN(x)) return String(n);
  const val = x.toFixed(2);
  return withCurrency ? `₹${val}` : val;
}

const PILL_VARIANTS = [
  "pill-info",
  "pill-success",
  "pill-warning",
  "pill-danger",
  "pill-neutral",
  "pill-band-p1",
  "pill-band-p2",
  "pill-band-p3",
];

function statusPillClass(status) {
  const s = String(status || "").toLowerCase();
  if (["approved", "issued", "active", "open"].includes(s))
    return "pill-success";
  if (["draft", "pending"].includes(s)) return "pill-warning";
  if (["closed", "cancelled", "inactive", "rejected"].includes(s))
    return "pill-neutral";
  return "pill-info";
}

function priorityBandPillClass(band) {
  const b = String(band || "").toUpperCase();
  if (b === "P1") return "pill-band-p1";
  if (b === "P2") return "pill-band-p2";
  if (b === "P3") return "pill-band-p3";
  return "pill-neutral";
}

function setPillVariant(el, variant) {
  if (!el) return;
  el.classList.remove(...PILL_VARIANTS);
  if (variant) el.classList.add(variant);
}

function escapeCsv(value) {
  const s = String(value ?? "");
  if (!/[",\n]/.test(s)) return s;
  return `"${s.replace(/"/g, '""')}"`;
}

function sanitizeTsvValue(value) {
  return String(value ?? "")
    .replace(/[\t\r\n]+/g, " ")
    .trim();
}

function toCsv(rows, headers) {
  const out = [headers.join(",")];
  rows.forEach((row) => {
    out.push(headers.map((h) => escapeCsv(row[h] ?? "")).join(","));
  });
  return out.join("\n");
}

function toTsv(rows, headers) {
  const out = [headers.join("\t")];
  rows.forEach((row) => {
    out.push(headers.map((h) => sanitizeTsvValue(row[h] ?? "")).join("\t"));
  });
  return out.join("\n");
}

function downloadText(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function makeExportTimestamp() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${y}${m}${day}_${hh}${mm}`;
}

function normalize(value) {
  return String(value ?? "")
    .toLowerCase()
    .trim();
}

function canonicalMaterialClassCode(value) {
  // Inbound compatibility only: retired packing-material code PLM maps to canonical PM.
  const code = String(value ?? "").trim().toUpperCase();
  return code === "PLM" ? "PM" : code;
}

function canonicalMaterialClassText(value) {
  return String(value ?? "").replace(/\bPLM\b/g, "PM");
}

function displayMaterialClassCode(code) {
  return canonicalMaterialClassCode(code);
}

function normalizeRmProcurementMode(row) {
  const raw = String(
    row?.rm_procurement_mode ?? row?.stock_item_rm_procurement_mode ?? "",
  )
    .trim()
    .toLowerCase();

  if (["jit_procured", "jit", "just_in_time"].includes(raw)) {
    return "jit";
  }

  if (
    [
      "stock_required",
      "normal",
      "regular",
      "stock",
      "stocked",
      "non_jit",
    ].includes(raw)
  ) {
    return "normal";
  }

  return raw || "";
}

function focusElementIfPossible(el) {
  if (!(el instanceof HTMLElement) || !document.contains(el)) return;
  requestAnimationFrame(() => {
    if (!document.contains(el)) return;
    el.focus({ preventScroll: true });
  });
}

function findControlledTrigger(panel) {
  const panelId = panel?.id;
  if (!panelId) return panel?._ownerBtn ?? panel?._triggerBtn ?? null;
  try {
    return (
      panel?._ownerBtn ??
      panel?._triggerBtn ??
      document.querySelector('[aria-controls="' + CSS.escape(panelId) + '"]')
    );
  } catch {
    return panel?._ownerBtn ?? panel?._triggerBtn ?? null;
  }
}

function configureDisclosureTrigger(
  btnId,
  panelId,
  { hasPopup = "dialog" } = {},
) {
  const btn = qs(btnId);
  if (!(btn instanceof HTMLElement)) return;
  if (panelId) btn.setAttribute("aria-controls", panelId);
  if (!btn.hasAttribute("aria-expanded")) {
    btn.setAttribute("aria-expanded", "false");
  }
  if (hasPopup) btn.setAttribute("aria-haspopup", hasPopup);
  if (
    btn instanceof HTMLButtonElement &&
    (!btn.getAttribute("type") || btn.getAttribute("type") === "submit")
  ) {
    btn.type = "button";
  }
}

function configureStaticDisclosureTriggers() {
  [
    ["aqFilterBtn", "aqFilterDrawer", "dialog"],
    ["prFilterBtn", "prFilterDrawer", "dialog"],
    ["iFilterBtn", "iFilterDrawer", "dialog"],
    ["vwlFilterBtn", "vwlFilterDrawer", "dialog"],
    ["eFilterBtn", "eFilterPanel", "dialog"],
    ["paFilterBtn", "paFilterDrawer", "dialog"],
    ["prLineFilterBtn", "prLineFilterDrawer", "dialog"],
    ["iLineFilterBtn", "iLineFilterDrawer", "dialog"],
    ["vwlExportBtn", "vwlExportMenu", "menu"],
    ["btnIndentResyncMenu", "iResyncMenu", "menu"],
    ["btnIExportMenu", "iExportMenu", "menu"],
    ["btnPrExportMenu", "prExportMenu", "menu"],
    ["btnPaExportMenu", "paExportMenu", "menu"],
  ].forEach(([btnId, panelId, hasPopup]) =>
    configureDisclosureTrigger(btnId, panelId, { hasPopup }),
  );
}

let procurementOverlayA11yBound = false;

const FILTER_DRAWER_SELECT_INTERACT_MS = 750;

function markFilterDrawerSelectInteraction(drawer) {
  if (!(drawer instanceof HTMLElement)) return;
  drawer._selectInteractUntil = Date.now() + FILTER_DRAWER_SELECT_INTERACT_MS;
}

function isFilterDrawerSelectInteractionGrace(drawer) {
  if (!(drawer instanceof HTMLElement)) return false;
  return (
    typeof drawer._selectInteractUntil === "number" &&
    Date.now() < drawer._selectInteractUntil
  );
}

function shouldKeepFilterDrawerOpen(drawer, event) {
  if (!(drawer instanceof HTMLElement)) return false;
  const target = event?.target;

  if (target instanceof Element) {
    if (drawer.contains(target)) return true;
    const ownerBtn = findControlledTrigger(drawer);
    if (ownerBtn?.contains(target)) return true;
  }

  // Native <select> option menus render outside the DOM tree.
  return isFilterDrawerSelectInteractionGrace(drawer);
}

function bindFilterDrawerSelectGuards() {
  document.querySelectorAll(".pec-filter-drawer").forEach((drawer) => {
    if (drawer._selectGuardBound) return;
    drawer._selectGuardBound = true;
    drawer.addEventListener("mousedown", (e) => {
      const select =
        e.target instanceof HTMLSelectElement
          ? e.target
          : e.target instanceof Element
            ? e.target.closest("select")
            : null;
      if (select && drawer.contains(select)) {
        markFilterDrawerSelectInteraction(drawer);
      }
    });
  });
}

function closeProcurementFilterDrawer(drawer, { restoreFocus = false } = {}) {
  if (!drawer) return false;
  const ownerBtn = findControlledTrigger(drawer);
  const wasOpen = drawer.classList.contains("open");
  closeFloatingFilterDrawer(ownerBtn, drawer, { restoreFocus });
  return wasOpen;
}

function closeAllProcurementFilterDrawers({
  exceptId = null,
  restoreFocus = false,
} = {}) {
  let closed = false;
  document.querySelectorAll(".pec-filter-drawer.open").forEach((drawer) => {
    if (exceptId && drawer.id === exceptId) return;
    if (closeProcurementFilterDrawer(drawer, { restoreFocus })) {
      closed = true;
    }
  });
  return closed;
}

function wireProcurementOverlayA11y() {
  if (procurementOverlayA11yBound) return;
  procurementOverlayA11yBound = true;

  bindFilterDrawerSelectGuards();

  document.addEventListener(
    "click",
    (e) => {
      if (!(e.target instanceof Element)) return;

      document.querySelectorAll(".pec-filter-drawer.open").forEach((drawer) => {
        if (shouldKeepFilterDrawerOpen(drawer, e)) return;
        closeProcurementFilterDrawer(drawer, { restoreFocus: false });
      });

      if (!e.target.closest(".export-menu")) {
        closeAllExportMenus();
      }
    },
    true,
  );

  // Escape for drawers/menus is dispatched by the modal stack so that only the
  // layer that is visually on top is dismissed (no competing handlers).
  modalStack.registerTransientSource(() =>
    [...document.querySelectorAll(".pec-filter-drawer.open")].map((drawer) => ({
      // Floating drawers may be re-parented to <body>; ownership follows the trigger.
      owner: (findControlledTrigger(drawer) || drawer).closest(".modal-backdrop"),
      close: () => closeProcurementFilterDrawer(drawer, { restoreFocus: true }),
    })),
  );
  modalStack.registerTransientSource(() =>
    [...document.querySelectorAll(".export-menu.open")].map((menu) => ({
      owner: (findControlledTrigger(menu) || menu).closest(".modal-backdrop"),
      close: () => closeAllExportMenus({ restoreFocus: true }),
    })),
  );
}

function prClassText(row) {
  return (
    canonicalMaterialClassText(row?.material_class_display) ||
    [
      canonicalMaterialClassCode(row?.material_class_code),
      canonicalMaterialClassText(row?.material_class_label),
    ]
      .filter(Boolean)
      .join(" - ") ||
    (row?.material_class_id ? `Class ID: ${row.material_class_id}` : "—")
  );
}

function normalizePrRmScopeLabel(raw) {
  const v = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (v === "normal") return "Normal RM";
  if (v === "jit") return "JIT RM";
  if (v === "all") return "All RM";
  return "";
}

function prScopeText(row) {
  const explicit =
    String(row?.rm_scope_label ?? "").trim() ||
    normalizePrRmScopeLabel(row?.rm_scope) ||
    normalizePrRmScopeLabel(row?.generation_filters?.rm_scope);
  if (explicit) return explicit;

  const classCode = canonicalMaterialClassCode(row?.material_class_code);
  const classLabel = String(
    canonicalMaterialClassText(row?.material_class_label) || "",
  ).trim();
  const classDisplay = String(
    canonicalMaterialClassText(row?.material_class_display) || "",
  ).trim();

  if (classCode === "PM") {
    return classLabel || classDisplay || "Packing Material";
  }
  if (classCode === "RM") {
    return classLabel || classDisplay || "Raw Material";
  }
  if (classCode) {
    return classLabel || classDisplay || classCode;
  }
  return "—";
}

function extractRpcId(payload) {
  if (payload == null) return null;
  if (typeof payload === "number") return payload;
  if (Array.isArray(payload)) {
    for (const item of payload) {
      const id = extractRpcId(item);
      if (id != null) return id;
    }
    return null;
  }
  if (typeof payload === "object") {
    const keys = ["new_pr_id", "pr_id", "indent_id", "id"];
    for (const k of keys) {
      const v = payload[k];
      if (typeof v === "number") return v;
      if (typeof v === "string" && v.trim() && !Number.isNaN(Number(v))) {
        return Number(v);
      }
    }
  }
  if (
    typeof payload === "string" &&
    payload.trim() &&
    !Number.isNaN(Number(payload))
  ) {
    return Number(payload);
  }
  return null;
}

function updateExportButtonStates() {
  // AQ export button lives in the detail modal — enable when rows are loaded
  const aqBtn = qs("btnAqExportMenu");
  if (aqBtn) aqBtn.disabled = (state.rows || []).length === 0;

  // Indent export button lives in the indent view modal — keep enabled once an indent is selected.
  // Individual export actions already validate whether lines are available.
  const iBtn = qs("btnIExportMenu");
  if (iBtn) iBtn.disabled = !state.selectedIndent;
  updateIndentExportActionStates();
}

function updateIndentExportActionStates() {
  const hasIndent = !!state.selectedIndent;
  const isApproved = state.selectedIndent?.status === "approved";
  const pdfBtn = qs("btnIExportDropdownPdf");
  const csvBtn = qs("btnIExportDropdownCsv");
  const tsvBtn = qs("btnIExportDropdownTsv");

  if (pdfBtn) {
    pdfBtn.disabled = !isApproved;
    pdfBtn.setAttribute("aria-disabled", String(!isApproved));
    pdfBtn.title = isApproved
      ? "Export PDF"
      : hasIndent
        ? "PDF export is available only for approved indents."
        : "Select an indent first.";
  }
  if (csvBtn) {
    csvBtn.disabled = !hasIndent;
    csvBtn.setAttribute("aria-disabled", String(!hasIndent));
  }
  if (tsvBtn) {
    tsvBtn.disabled = !hasIndent;
    tsvBtn.setAttribute("aria-disabled", String(!hasIndent));
  }
}

function closeAllExportMenus({ exceptId = null, restoreFocus = false } = {}) {
  let closed = false;

  document.querySelectorAll(".export-menu.open").forEach((menu) => {
    if (exceptId && menu.id === exceptId) return;
    const btn = findControlledTrigger(menu);
    menu.classList.remove("open");
    menu._triggerBtn = null;
    if (btn) btn.setAttribute("aria-expanded", "false");
    if (restoreFocus && btn) focusElementIfPossible(btn);
    closed = true;
  });

  if (closeVendorBuylistDrawers(exceptId, { restoreFocus })) {
    closed = true;
  }

  return closed;
}

function closeVendorBuylistDrawers(
  exceptId = null,
  { restoreFocus = false } = {},
) {
  let closed = false;

  // Export UI only. Filter drawer follows the same pec-filter-drawer pattern as other tabs.
  if (exceptId !== "vwlExportDrawer") {
    const el = qs("vwlExportDrawer");
    if (el) {
      const wasOpen =
        el.classList.contains("open") ||
        el.classList.contains("show") ||
        el.classList.contains("active") ||
        !el.hasAttribute("hidden");
      el.classList.remove("open", "show", "active");
      el.setAttribute("hidden", "hidden");
      const btn = qs("vwlExportBtn");
      if (btn) btn.setAttribute("aria-expanded", "false");
      if (restoreFocus && wasOpen && btn) focusElementIfPossible(btn);
      if (wasOpen) closed = true;
    }
  }

  if (exceptId !== "vwlExportMenu") {
    const menu = qs("vwlExportMenu");
    const btn = qs("vwlExportBtn");
    const wasOpen = menu?.classList.contains("open");
    menu?.classList.remove("open");
    if (btn) btn.setAttribute("aria-expanded", "false");
    if (restoreFocus && wasOpen && btn) focusElementIfPossible(btn);
    if (wasOpen) closed = true;
  }

  return closed;
}

function toggleExportMenu(menuId, btnEl) {
  const menu = qs(menuId);
  if (!menu || !btnEl) return;

  menu._triggerBtn = btnEl;
  btnEl.setAttribute("aria-controls", menuId);
  btnEl.setAttribute("aria-haspopup", btnEl.getAttribute("aria-haspopup") || "menu");

  const isOpen = menu.classList.contains("open");
  if (isOpen) {
    closeAllExportMenus({ restoreFocus: true });
    return;
  }

  closeAllExportMenus({ exceptId: menuId });
  menu.classList.add("open");
  btnEl.setAttribute("aria-expanded", "true");
  const dd = menu.querySelector(".export-dropdown");
  // Some menus are un-hidden by their click handler right AFTER this call, so
  // measure on the next frame, when the dropdown really has a box.
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => clampExportDropdownToViewport(dd));
  else clampExportDropdownToViewport(dd);
}

// The dropdown is anchored to the right edge of its button; on narrow screens
// the button can sit near the left edge and the menu would be cut off
// (found at 320px in Vendor-wise). Keep it fully inside the viewport.
function clampExportDropdownToViewport(dd) {
  if (!(dd instanceof HTMLElement)) return;
  dd.style.left = "";
  dd.style.right = "0";
  const vw = document.documentElement.clientWidth;
  let r = dd.getBoundingClientRect();
  if (!r.width) return; // not displayed (yet)
  if (r.left >= 8) return;
  dd.style.right = "auto";
  dd.style.left = "0";
  r = dd.getBoundingClientRect();
  if (r.right > vw - 8) dd.style.left = `${-(r.right - (vw - 8))}px`;
}

const PEC_SHEET_MQ = "(max-width: 640px)";
const pecIsSheetViewport = () => window.matchMedia?.(PEC_SHEET_MQ).matches === true;

/** Default value of a filter control = its markup default, used by the generic Clear. */
function resetFilterControl(el) {
  let changed = false;
  if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) {
    if (el.checked !== el.defaultChecked) { el.checked = el.defaultChecked; changed = true; }
  } else if (el instanceof HTMLSelectElement) {
    const def = [...el.options].find((o) => o.defaultSelected) || el.options[0];
    if (def && el.value !== def.value) { el.value = def.value; changed = true; }
  } else if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    if (el.value !== el.defaultValue) { el.value = el.defaultValue; changed = true; }
  }
  if (changed) {
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }
}

/**
 * One filter panel anatomy for every lens and every nested modal:
 *   header (title + Close)  ·  scrollable sections  ·  footer (Clear + Done).
 * Built once per drawer from the existing markup; filters still apply live through the
 * original change handlers (server-side filtering, latest-wins and reset are untouched).
 */
function enhanceFilterDrawer(drawer) {
  if (!drawer || drawer.dataset.pecEnhanced === "1") return;
  drawer.dataset.pecEnhanced = "1";
  const legacyTitle = drawer.querySelector(":scope > .pec-filter-drawer-title");
  const title = (legacyTitle?.textContent || drawer.getAttribute("aria-label") || "Filters").replace(/\s+/g, " ").trim();
  legacyTitle?.remove();
  const head = document.createElement("div");
  head.className = "pec-filter-drawer-head";
  head.innerHTML = '<h3 class="pec-filter-drawer-title"></h3><button type="button" class="modal-close-btn pec-filter-close" aria-label="Close filters" title="Close"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>';
  head.querySelector("h3").textContent = title;
  head.querySelector("h3").tabIndex = -1;
  const body = document.createElement("div");
  body.className = "pec-filter-drawer-body";
  [...drawer.childNodes].forEach((n) => body.appendChild(n));
  const foot = document.createElement("div");
  foot.className = "pec-filter-actions";
  const legacyClear = body.querySelector(".pec-filter-clear-btn");
  const clear = legacyClear || document.createElement("button");
  if (!legacyClear) { clear.type = "button"; clear.className = "pec-filter-clear-btn"; }
  clear.textContent = "Clear";
  body.querySelector(".pec-filter-actions")?.remove();
  // Draft-and-apply panels (data-pec-footer="apply"): footer is Reset + Apply filters. Apply fires a cancelable
  // "pec-filter-apply" event (the owner validates and commits); close / Escape / outside click discard the draft.
  const applyMode = drawer.dataset.pecFooter === "apply";
  const viewMode = drawer.dataset.pecFooter === "view"; // a display setting, not a filter: applies at once
  if (applyMode || viewMode) clear.textContent = "Reset";
  if (viewMode) head.querySelector(".pec-filter-close").setAttribute("aria-label", "Close");
  const done = document.createElement("button");
  done.type = "button";
  done.className = "pec-filter-done-btn";
  done.textContent = applyMode ? "Apply filters" : "Done";
  foot.append(clear, done);
  drawer.append(head, body, foot);
  drawer.setAttribute("aria-modal", "false");
  const close = () => closeProcurementFilterDrawer(drawer, { restoreFocus: true });
  head.querySelector(".pec-filter-close").addEventListener("click", close);
  done.addEventListener("click", () => {
    if (applyMode && !drawer.dispatchEvent(new CustomEvent("pec-filter-apply", { cancelable: true }))) return;
    close();
  });
  if (!legacyClear) {
    clear.addEventListener("click", () => {
      body.querySelectorAll("select, input, textarea").forEach(resetFilterControl);
    });
  }
  drawer.addEventListener("keydown", (e) => {
    if (e.key !== "Tab" || !drawer.classList.contains("is-sheet")) return;
    const f = [...drawer.querySelectorAll("button, select, input, textarea, [tabindex]:not([tabindex='-1'])")].filter((x) => !x.disabled && x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    const heading = drawer.querySelector(".pec-filter-drawer-head h3");
    if (e.shiftKey && (document.activeElement === first || document.activeElement === heading)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
}

function syncFilterSheetState() {
  const sheetOpen = !!document.querySelector(".pec-filter-drawer.open.is-sheet");
  document.body.classList.toggle("pec-sheet-open", sheetOpen);
}

function positionFloatingFilterDrawer(btn, drawer) {
  // Portaled to <body>: layer it from the modal stack (above its owner, below any later dialog).
  const drawerZ = modalStack.transientZ(btn);
  drawer.style.setProperty("--pec-transient-z", String(drawerZ));
  if (!btn || !drawer) return;
  if (pecIsSheetViewport()) {
    // Phones: a full-viewport sheet (CSS); no anchored geometry.
    ["position", "left", "right", "top", "bottom", "maxHeight", "zIndex"].forEach((k) => { drawer.style[k] = ""; });
    drawer.classList.add("is-sheet");
    syncFilterSheetState();
    return;
  }
  drawer.classList.remove("is-sheet");
  syncFilterSheetState();
  const rect = btn.getBoundingClientRect();
  const isInsideModal = !!btn.closest(".modal");
  drawer.style.position = "fixed";
  drawer.style.right = "auto";
  drawer.style.bottom = "auto";
  drawer.style.zIndex = String(drawerZ);

  const margin = 4;
  const dropW = drawer.offsetWidth || 220;

  let left = rect.left;
  if (left + dropW > window.innerWidth - margin) {
    left = Math.max(margin, rect.right - dropW);
  }

  let top = rect.bottom + margin;
  if (!isInsideModal) {
    const dropH = drawer.offsetHeight || 220;
    if (top + dropH > window.innerHeight - margin) {
      const up = rect.top - margin - dropH;
      if (up >= margin) top = up;
    }
  }

  if (isInsideModal) {
    const availableBelow = Math.max(140, window.innerHeight - top - margin);
    drawer.style.maxHeight = `${Math.floor(availableBelow)}px`;
  } else {
    drawer.style.maxHeight = "";
  }

  drawer.style.left = `${Math.round(left)}px`;
  drawer.style.top = `${Math.round(top)}px`;
}

function stopFloatingFilterDrawerTracking(drawer) {
  if (!drawer) return;
  if (typeof drawer._stopFollowPosition === "function") {
    drawer._stopFollowPosition();
    drawer._stopFollowPosition = null;
  }
}

function startFloatingFilterDrawerTracking(btn, drawer) {
  if (!btn || !drawer) return;
  stopFloatingFilterDrawerTracking(drawer);

  let rafId = 0;
  const tick = () => {
    if (!drawer.classList.contains("open")) {
      rafId = 0;
      return;
    }
    positionFloatingFilterDrawer(btn, drawer);
    rafId = requestAnimationFrame(tick);
  };

  rafId = requestAnimationFrame(tick);
  drawer._stopFollowPosition = () => {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  };
}

function openFloatingFilterDrawer(btn, drawer, focusEl) {
  if (!btn || !drawer) return;
  document.querySelectorAll(".pec-filter-drawer.open").forEach((d) => {
    if (d !== drawer) closeFloatingFilterDrawer(null, d);
  });

  if (!drawer._portalPlaceholder) {
    drawer._portalPlaceholder = document.createComment("pec-filter-drawer");
  }
  if (drawer.parentNode !== document.body) {
    const parent = drawer.parentNode;
    if (parent) {
      drawer._portalParent = parent;
      parent.insertBefore(drawer._portalPlaceholder, drawer);
      document.body.appendChild(drawer);
    }
  }

  enhanceFilterDrawer(drawer);
  drawer._ownerBtn = btn;
  drawer.dispatchEvent(new CustomEvent("pec-filter-open", { detail: { trigger: btn } })); // owner re-syncs its draft from applied state
  drawer.classList.add("open");
  btn.setAttribute("aria-expanded", "true");
  positionFloatingFilterDrawer(btn, drawer);
  startFloatingFilterDrawerTracking(btn, drawer);
  if (drawer.classList.contains("is-sheet")) {
    // Phones: never focus a data control on open (iOS opens a focused native <select> picker at once).
    // The sheet heading takes focus; the user reaches the first field with Tab / a tap.
    drawer.querySelector(".pec-filter-drawer-head h3")?.focus?.({ preventScroll: true });
  } else {
    const firstControl = drawer.querySelector(".pec-filter-drawer-body select, .pec-filter-drawer-body input");
    (focusEl || firstControl)?.focus?.();
  }
}

function closeFloatingFilterDrawer(btn, drawer, options = {}) {
  if (!drawer) return;
  const { restoreFocus = false } = options;
  const ownerBtn = btn || drawer._ownerBtn || findControlledTrigger(drawer);
  drawer.classList.remove("open", "is-sheet");
  if (ownerBtn) ownerBtn.setAttribute("aria-expanded", "false");
  stopFloatingFilterDrawerTracking(drawer);
  syncFilterSheetState();

  if (
    drawer._portalPlaceholder &&
    drawer._portalPlaceholder.parentNode instanceof Node
  ) {
    drawer._portalPlaceholder.parentNode.insertBefore(
      drawer,
      drawer._portalPlaceholder,
    );
    drawer._portalPlaceholder.remove();
    drawer._portalPlaceholder = null;
  }
  drawer._portalParent = null;
  drawer._ownerBtn = null;

  if (restoreFocus && ownerBtn) {
    focusElementIfPossible(ownerBtn);
  }
}

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function setLoading(active) {
  const panel = qs("mainPanel");
  if (!panel) return;
  panel.style.opacity = active ? "0.6" : "";
  panel.style.pointerEvents = active ? "none" : "";
}

function setModalProcessing(backdropId, active, text = "Processing…") {
  const backdrop = qs(backdropId);
  if (!backdrop) return;
  const modal = backdrop.querySelector(":scope > .modal");
  if (!modal) return;

  let mask = modal.querySelector(":scope > .modal-processing-mask");
  if (active) {
    if (!mask) {
      mask = document.createElement("div");
      mask.className = "modal-processing-mask";
      mask.style.cssText =
        "position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(15,23,42,.18);backdrop-filter:blur(1px);z-index:20;";
      mask.innerHTML =
        '<div style="display:flex;align-items:center;gap:8px;background:var(--panel-bg,#fff);border:1px solid var(--border,#e5e7eb);border-radius:10px;padding:8px 12px;font-size:13px;box-shadow:0 8px 22px rgba(0,0,0,.16)"><span class="spinner tiny"></span><span class="modal-processing-text"></span></div>';
      modal.style.position = modal.style.position || "relative";
      modal.appendChild(mask);
    }
    const txt = mask.querySelector(".modal-processing-text");
    if (txt) txt.textContent = text;
    return;
  }

  mask?.remove();
}

const tabLoadingControlStates = new WeakMap();

function isTabPanelLoadingControl(control) {
  if (
    !(
      control instanceof HTMLButtonElement ||
      control instanceof HTMLInputElement ||
      control instanceof HTMLSelectElement ||
      control instanceof HTMLTextAreaElement
    )
  ) {
    return false;
  }

  if (
    control instanceof HTMLInputElement &&
    control.classList.contains("pec-search-input")
  ) {
    return false;
  }

  return true;
}

function setTabPanelControlsLoading(panel, active) {
  if (!(panel instanceof HTMLElement)) return;

  if (active) {
    panel._pecControlsLoadingDepth = (panel._pecControlsLoadingDepth || 0) + 1;
    if (panel._pecControlsLoadingDepth > 1) return;

    panel.querySelectorAll("button, input, select, textarea").forEach((control) => {
      if (!isTabPanelLoadingControl(control)) return;

      if (!tabLoadingControlStates.has(control)) {
        tabLoadingControlStates.set(control, {
          disabled: control.disabled,
          ariaDisabled: control.getAttribute("aria-disabled"),
        });
      }
      control.disabled = true;
      control.setAttribute("aria-disabled", "true");
    });
    return;
  }

  panel._pecControlsLoadingDepth = Math.max(
    0,
    (panel._pecControlsLoadingDepth || 0) - 1,
  );
  if (panel._pecControlsLoadingDepth > 0) return;

  panel.querySelectorAll("button, input, select, textarea").forEach((control) => {
    if (!isTabPanelLoadingControl(control)) return;

    const previous = tabLoadingControlStates.get(control);
    if (!previous) return;

    control.disabled = previous.disabled;
    if (previous.ariaDisabled == null) {
      control.removeAttribute("aria-disabled");
    } else {
      control.setAttribute("aria-disabled", previous.ariaDisabled);
    }
    tabLoadingControlStates.delete(control);
  });
}

function resetTabPanelLoadingState(tabName) {
  const panel = qs(`tab-${tabName}`);
  if (!panel) return;

  panel._pecControlsLoadingDepth = 0;
  panel._pecTableLoadingDepth = 0;
  panel.setAttribute("aria-busy", "false");
  panel.classList.remove("is-table-loading");

  panel.querySelectorAll(".card .table-scroll").forEach((area) => {
    if (!(area instanceof HTMLElement)) return;
    area.classList.remove("loading");
    area.querySelector(":scope > .table-loading-mask")?.remove();
  });

  panel.querySelectorAll("button, input, select, textarea").forEach((control) => {
    if (!isTabPanelLoadingControl(control)) {
      if (
        control instanceof HTMLInputElement &&
        control.classList.contains("pec-search-input")
      ) {
        control.disabled = false;
        control.removeAttribute("aria-disabled");
      }
      return;
    }

    const previous = tabLoadingControlStates.get(control);
    if (!previous) return;

    control.disabled = previous.disabled;
    if (previous.ariaDisabled == null) {
      control.removeAttribute("aria-disabled");
    } else {
      control.setAttribute("aria-disabled", previous.ariaDisabled);
    }
    tabLoadingControlStates.delete(control);
  });
}

function setTabTableLoading(tabName, active, loadingText = "Loading...") {
  const panel = qs(`tab-${tabName}`);
  if (!panel) return;

  if (active) {
    panel._pecTableLoadingDepth = (panel._pecTableLoadingDepth || 0) + 1;
  } else {
    panel._pecTableLoadingDepth = Math.max(
      0,
      (panel._pecTableLoadingDepth || 0) - 1,
    );
  }

  const isLoading = (panel._pecTableLoadingDepth || 0) > 0;
  panel.setAttribute("aria-busy", isLoading ? "true" : "false");
  panel.classList.toggle("is-table-loading", isLoading);
  setTabPanelControlsLoading(panel, active);

  const scrollAreas = panel.querySelectorAll(".card .table-scroll");
  if (!scrollAreas.length) return;

  scrollAreas.forEach((area) => {
    if (!(area instanceof HTMLElement)) return;

    if (isLoading) {
      area.classList.add("loading");
      let mask = area.querySelector(":scope > .table-loading-mask");
      if (!mask) {
        mask = document.createElement("div");
        mask.className = "table-loading-mask";
        mask.innerHTML =
          '<span class="table-loading-spinner" aria-hidden="true"></span><span></span>';
        area.appendChild(mask);
      }
      const textEl = mask.querySelector("span:last-child");
      if (textEl) textEl.textContent = loadingText;
      return;
    }

    area.classList.remove("loading");
    area.querySelector(":scope > .table-loading-mask")?.remove();
  });
}

function toast(msg, type = "info") {
  const c = qs("toastContainer");
  if (!c) return;
  const div = document.createElement("div");
  div.textContent = msg;
  const palette =
    type === "error"
      ? {
          bg: "var(--toast-error-bg, #fef2f2)",
          color: "var(--toast-error-text, #991b1b)",
          border: "var(--toast-error-border, #fca5a5)",
        }
      : type === "success"
        ? {
            bg: "var(--toast-success-bg, #f0fdf4)",
            color: "var(--toast-success-text, #166534)",
            border: "var(--toast-success-border, #86efac)",
          }
        : {
            bg: "var(--toast-info-bg, #eff6ff)",
            color: "var(--toast-info-text, #1e40af)",
            border: "var(--toast-info-border, #bfdbfe)",
          };
  div.style.cssText = `background:${palette.bg};color:${palette.color};border:1px solid ${palette.border};padding:10px 14px;border-radius:10px;font-size:13px;pointer-events:auto;box-shadow:0 2px 8px rgba(0,0,0,.2);opacity:1;transition:opacity .4s;`;
  c.appendChild(div);
  setTimeout(() => {
    div.style.opacity = "0";
  }, 3000);
  setTimeout(() => div.remove(), 3500);
}

let hardDeleteResolve = null;
let hardDeleteOnConfirm = null;

function closeHardDeleteModal(result = false) {
  const backdrop = qs("hardDeleteModalBackdrop");
  if (!backdrop) return;
  hideModalBackdrop(backdrop, [qs("workflowGuideBtn")]);
  const resolve = hardDeleteResolve;
  hardDeleteResolve = null;
  hardDeleteOnConfirm = null;
  if (typeof resolve === "function") resolve(result);
}

async function submitHardDeleteConfirm() {
  if (!canPerformEditAction("Delete")) return;
  const confirmText = (qs("hardDeleteConfirmText")?.value || "").trim();
  if (confirmText !== "DELETE") {
    toast('Type "DELETE" to confirm.', "error");
    qs("hardDeleteConfirmText")?.focus();
    return;
  }
  if (typeof hardDeleteOnConfirm !== "function") {
    closeHardDeleteModal(false);
    return;
  }

  const reason = (qs("hardDeleteReason")?.value || "").trim() || null;
  const hdBackdrop = qs("hardDeleteModalBackdrop");
  setLoading(true);
  // In-flight delete: Escape must not dismiss the dialog (nor anything beneath it).
  if (hdBackdrop) hdBackdrop.dataset.pecEscape = "protect";
  try {
    await hardDeleteOnConfirm(reason);
    if (hdBackdrop) delete hdBackdrop.dataset.pecEscape;
    closeHardDeleteModal(true);
  } catch (err) {
    toast(err?.message || "Delete failed.", "error");
  } finally {
    if (hdBackdrop) delete hdBackdrop.dataset.pecEscape;
    setLoading(false);
  }
}

async function confirmHardDelete({ title, message, onConfirm }) {
  if (!canPerformEditAction("Delete")) return false;
  const backdrop = qs("hardDeleteModalBackdrop");
  if (!backdrop) return false;

  qs("hardDeleteTitle").textContent = title;
  qs("hardDeleteMessage").textContent = message;
  qs("hardDeleteConfirmText").value = "";
  qs("hardDeleteReason").value = "";
  hardDeleteOnConfirm = onConfirm;

  backdrop.classList.add("show");
  backdrop.setAttribute("aria-hidden", "false");
  setTimeout(() => qs("hardDeleteConfirmText")?.focus(), 0);

  return new Promise((resolve) => {
    hardDeleteResolve = resolve;
  });
}

function wireHardDeleteControls() {
  qs("btnHardDeleteClose")?.addEventListener("click", () =>
    closeHardDeleteModal(false),
  );
  qs("btnHardDeleteCancel")?.addEventListener("click", () =>
    closeHardDeleteModal(false),
  );
  qs("btnHardDeleteConfirm")?.addEventListener(
    "click",
    submitHardDeleteConfirm,
  );
  qs("hardDeleteModalBackdrop")?.addEventListener("click", (e) => {
    if (e.target.id === "hardDeleteModalBackdrop") {
      closeHardDeleteModal(false);
    }
  });
  qs("hardDeleteConfirmText")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submitHardDeleteConfirm();
    }
  });
}

// ─── Detail modal helpers ────────────────────────────────────────────────────

function fmtValue(v) {
  if (v === null || v === undefined) return "-";
  const n = Number(v);
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (!Number.isNaN(n) && typeof v !== "string") {
    return n.toLocaleString(undefined, { maximumFractionDigits: 6 });
  }
  return esc(String(v));
}

/** Markup built by this module (never server data) that a key/value table may show unescaped. */
class PecHtml {
  constructor(html) {
    this.html = html;
  }
}

function toHtmlTableFromPairs(pairs) {
  if (!pairs.length) return '<span class="muted">—</span>';
  const rows = pairs
    .map(
      ([k, v]) =>
        `<tr><td class="key">${esc(k)}</td><td>${v instanceof PecHtml ? v.html : fmtValue(v)}</td></tr>`,
    )
    .join("");
  return `<table class="kv-table">${rows}</table>`;
}

function parseEvidence(evidence) {
  if (!evidence || !Array.isArray(evidence) || !evidence.length) {
    return '<span class="muted">No evidence.</span>';
  }
  const rows = evidence
    .map((e) => {
      const source = esc(e.source ?? e.source_system ?? "-");
      const meta = e.meta ?? e;
      const metaStr = Object.entries(meta)
        .filter(([k]) => k !== "source" && k !== "source_system")
        .map(([k, v]) => `${esc(k)}: ${fmtValue(v)}`)
        .join(" · ");
      return `<tr><td class="key">${source}</td><td>${metaStr || "-"}</td></tr>`;
    })
    .join("");
  return `<table class="kv-table">${rows}</table>`;
}

function isVendorAssignmentCleared(row) {
  const cleared = row?.vendor_assignment_cleared;
  return cleared === true || String(cleared) === "true";
}

function getActionQueueAssignedVendorLabel(row) {
  if (isVendorAssignmentCleared(row)) return "UNASSIGNED";
  return row?.resolved_vendor_name || "";
}

function hasActionQueueResolvedVendor(row) {
  if (isVendorAssignmentCleared(row)) return false;
  return Boolean(
    row?.resolved_vendor_name ||
      row?.selected_vendor_id ||
      row?.has_selected_vendor,
  );
}

function isActionQueueRatePending(row) {
  if (!hasActionQueueResolvedVendor(row)) return false;
  const rate = row?.resolved_rate;
  return rate == null || rate === "";
}

function getActionQueueRateDisplay(row) {
  if (isVendorAssignmentCleared(row) || !hasActionQueueResolvedVendor(row)) {
    return {
      text: "—",
      isPill: false,
      pillClass: "",
      isPending: false,
    };
  }

  const rate = row?.resolved_rate;
  if (rate != null && rate !== "") {
    return {
      text: fmt(rate),
      isPill: false,
      pillClass: "",
      isPending: false,
    };
  }

  return {
    text: "Pending",
    isPill: true,
    pillClass: "pill-warning",
    isPending: true,
  };
}

function renderActionQueueRateCell(row) {
  const display = getActionQueueRateDisplay(row);
  if (display.isPill) {
    return `<span class="pill ${display.pillClass}" title="Rate pending">Pending</span>`;
  }
  return esc(display.text);
}

function renderActionQueueVendorCell(row) {
  if (isVendorAssignmentCleared(row)) {
    return '<span class="pill pill-neutral" title="Vendor assignment cleared">UNASSIGNED</span>';
  }
  const label = getActionQueueAssignedVendorLabel(row);
  return esc(label || "-");
}

function openDetailModal(row) {
  lastFocusedBeforeDetailModal =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
  state.selected = row;

  // header
  qs("detailModalTitle").innerHTML =
    `${esc(row.indent_number ?? "")} — ${itemNames.html(row.stock_item_id, row.stock_item_name)}`;
  qs("detailBand").textContent = `Band: ${row.priority_band_final ?? "-"}`;
  qs("detailBand").style.display = row.priority_band_final ? "" : "none";
  setPillVariant(
    qs("detailBand"),
    priorityBandPillClass(row.priority_band_final),
  );
  const stock = document.createElement("span");
  stock.setAttribute("role", "status");
  qs("detailMos").replaceChildren(stock);
  qs("detailMos").title = "";
  qs("detailMos").style.display = "";
  setPillVariant(qs("detailMos"), "pill-neutral");
  void renderOperationalStock(stock, "procurement-execution-console", row.stock_item_id);
  qs("detailLead").textContent = `Lead: ${row.lead_time_days ?? 0} d`;
  qs("detailLead").style.display = row.lead_time_days != null ? "" : "none";
  setPillVariant(qs("detailLead"), "pill-neutral");

  // flags
  const hasSelectedF =
    !isVendorAssignmentCleared(row) &&
    Boolean(row.has_selected_vendor || row.selected_vendor_id);
  const hasRatePendingF = isActionQueueRatePending(row);
  const hasExcessF = Boolean(row.has_net_excess);
  const mosRiskLowF =
    row.mos_risk_low != null
      ? Boolean(row.mos_risk_low)
      : Number(row.mos_months ?? 999) < 1;
  const flagsEl = qs("detailFlags");
  if (flagsEl) {
    flagsEl.innerHTML = [
      hasSelectedF
        ? '<span class="pill pill-flag pill-success" title="Selected vendor exists">S</span>'
        : "",
      hasRatePendingF
        ? '<span class="pill pill-flag pill-warning" title="Rate pending">P</span>'
        : "",
      hasExcessF
        ? '<span class="pill pill-flag pill-warning" title="Has net excess">E</span>'
        : "",
      mosRiskLowF
        ? '<span class="pill pill-flag pill-danger" title="Low cover in the recorded priority assessment">!</span>'
        : "",
    ]
      .filter(Boolean)
      .join(" ");
  }

  // summary table
  qs("detailSummary").innerHTML = toHtmlTableFromPairs(
    [
      ["Indent #", row.indent_number],
      ["Item", row.stock_item_name ? new PecHtml(itemNames.html(row.stock_item_id, row.stock_item_name)) : null],
      ["Class", canonicalMaterialClassCode(row.material_class_code)],
      ["UOM", row.uom_code],
      ["Requested Qty", row.requested_qty ?? row.indent_qty],
      ["Allocated Qty", row.allocated_qty],
      ["Remaining Qty", row.remaining_qty],
      ["Priority Band", row.priority_band_final],
      ["Priority Score", row.priority_score_system],
      ["Lead Time (days)", row.lead_time_days],
      ["Indent Date", row.indent_date],
      ["Approved Date", row.approved_date],
      ["Status", row.status],
    ].filter(([, v]) => v !== undefined && v !== null && v !== ""),
  );

  // priority factors table
  const why = row.priority_why ?? {};
  const priorityPairs = [];
  if (why.components && typeof why.components === "object") {
    for (const [k, v] of Object.entries(why.components)) {
      priorityPairs.push([k, v]);
    }
  }
  [
    ["aging_days", why.aging_days ?? row.aging_days],
    ["stock_qty", why.stock_qty ?? row.stock_qty],
    ["avg_monthly_6m", why.avg_monthly_6m ?? row.avg_monthly_6m],
    ["prod_pull_score", why.prod_pull_score ?? row.prod_pull_score],
    ["net_excess_qty", why.net_excess_qty ?? row.net_excess_qty],
  ].forEach(([k, v]) => {
    if (v !== undefined && v !== null) priorityPairs.push([k, v]);
  });
  qs("detailPriority").innerHTML = toHtmlTableFromPairs(priorityPairs);

  // vendor decision table
  const recName =
    row.recommended_vendor_name ??
    (row.recommended_vendor_id ? `ID ${row.recommended_vendor_id}` : null);
  const selName =
    row.selected_vendor_name ??
    (row.selected_vendor_id ? `ID ${row.selected_vendor_id}` : null);

  const vendorPairs = [];
  if (isVendorAssignmentCleared(row)) {
    vendorPairs.push(["Resolved Vendor", "UNASSIGNED"], ["Resolved Rate", "—"]);
  } else {
    const resolvedName = row.resolved_vendor_name || selName;
    if (resolvedName) vendorPairs.push(["Resolved Vendor", resolvedName]);

    if (hasActionQueueResolvedVendor(row)) {
      const resolvedRateDisplay =
        row.resolved_rate != null && row.resolved_rate !== ""
          ? fmt(row.resolved_rate)
          : "Rate pending";
      vendorPairs.push(["Resolved Rate", resolvedRateDisplay]);
    }

    if (recName) vendorPairs.push(["Recommended Vendor", recName]);
    if (row.recommended_rate != null && row.recommended_rate !== "") {
      vendorPairs.push(["Recommended Rate", row.recommended_rate]);
    }
    if (selName) vendorPairs.push(["Selected Vendor", selName]);
    if (row.selected_vendor_id || row.selected_vendor_name) {
      const selectedRateDisplay =
        row.selected_rate != null && row.selected_rate !== ""
          ? fmt(row.selected_rate)
          : row.selected_vendor_id || row.selected_vendor_name
            ? "Rate pending"
            : null;
      if (selectedRateDisplay != null) {
        vendorPairs.push(["Selected Rate", selectedRateDisplay]);
      }
    }
    if (row.selection_reason) {
      vendorPairs.push(["Selection Reason", row.selection_reason]);
    }
  }
  qs("detailVendor").innerHTML = toHtmlTableFromPairs(vendorPairs);

  const actionHint = qs("detailActionHint");
  if (actionHint) {
    if (isVendorAssignmentCleared(row)) {
      actionHint.textContent =
        "No vendor is assigned. Use Recommend or Select to assign a vendor.";
    } else if (isActionQueueRatePending(row)) {
      actionHint.textContent =
        "Vendor is assigned; rate is pending. Use Select vendor to enter the confirmed rate when available.";
    } else if (row.selected_vendor_id || row.selected_vendor_name) {
      actionHint.textContent =
        "A vendor is already selected for this line. Use Recommend only if you want a fresh suggestion, or Select to change the final choice.";
    } else if (row.recommended_vendor_id || row.recommended_vendor_name) {
      actionHint.textContent =
        "Review the recommendation first, then apply Select vendor if the suggestion is acceptable.";
    } else {
      actionHint.textContent =
        "No vendor has been selected yet. Use Recommend to generate a suggestion or Select to choose a vendor manually.";
    }
  }

  // evidence list
  qs("detailEvidenceList").innerHTML = parseEvidence(row.l1_evidence);

  const recBtn = qs("btnDetailRecommend");
  const selBtn = qs("btnDetailSelectVendor");
  const clearBtn = qs("btnDetailClearSelectedVendor");
  const jumpBtn = qs("btnDetailJumpIndent");
  const hasSelectedVendor = Boolean(
    row.has_selected_vendor || row.selected_vendor_id,
  );
  const canClear = canClearSelectedVendor(row);

  if (recBtn) {
    recBtn.disabled = !canWriteModule() || !row.indent_line_id;
    if (!canWriteModule()) recBtn.title = "Read-only access";
  }
  if (selBtn) {
    selBtn.disabled = !canWriteModule() || !row.indent_line_id;
    if (!canWriteModule()) selBtn.title = "Read-only access";
  }
  if (clearBtn) {
    if (!hasSelectedVendor) {
      clearBtn.style.display = "none";
      clearBtn.disabled = true;
    } else {
      clearBtn.style.display = "";
      clearBtn.disabled = !canClear;
      clearBtn.title = canClear
        ? "Clear Vendor Assignment"
        : "This indent is not editable.";
      clearBtn.setAttribute(
        "aria-label",
        canClear ? "Clear Vendor Assignment" : "This indent is not editable.",
      );
    }
  }
  if (jumpBtn) jumpBtn.disabled = !row.indent_id;

  // open
  const backdrop = qs("detailModalBackdrop");
  backdrop.classList.add("show");
  backdrop.setAttribute("aria-hidden", "false");
  // scroll body back to top
  const body = qs("detailModalBody");
  if (body) body.scrollTop = 0;
  // focus close button
  requestAnimationFrame(() => qs("btnDetailClose")?.focus());
  applyPermissionUi();
}

function closeDetailModal() {
  const backdrop = qs("detailModalBackdrop");
  hideModalBackdrop(backdrop, [lastFocusedBeforeDetailModal, qs("fSearch")]);
  lastFocusedBeforeDetailModal = null;
  closeAllExportMenus();
}

// Keep renderDetail as alias so any future callers still work
function renderDetail(row) {
  openDetailModal(row);
}

// ─── Tab count badges ───────────────────────────────────────────────────────

function updateTabCount(id, n) {
  const el = qs(id);
  if (!el) return;
  el.textContent = n > 0 ? String(n) : "";
}

async function refreshAllTabCounts() {
  // The tab-count badge elements (#tabCountIndents/#tabCountPr/#tabCountExcess)
  // do not exist in the current markup (nor on main), so these counts were never
  // shown; skip the probes entirely instead of paying for invisible reads (the
  // Excess count is a windowed query over ~13k rows). If badges are added, the
  // counts below follow the lens' ACTIVE filters.
  if (!["tabCountIndents", "tabCountPr", "tabCountExcess"].some((id) => qs(id))) {
    return;
  }
  // Counts come from total_count of a 1-row page, not from full-table reads.
  const [indents, pr, excess] = await Promise.allSettled([
    rpcPecIndentHeadersPaged({ limit: 1, offset: 0 }),
    rpcPecPrHeadersPaged({ limit: 1, offset: 0 }),
    // Badge meaning: rows matching the Excess lens' ACTIVE filters (default:
    // last 30 days) - identical to the lens total; loadExcess keeps it in sync.
    rpcPecPaged(
      "proc_pec_purchase_excess_filtered_paged",
      buildExcessRpcParams({ limit: 1, offset: 0 }),
    ),
  ]);
  if (indents.status === "fulfilled")
    updateTabCount("tabCountIndents", indents.value.total);
  if (pr.status === "fulfilled") updateTabCount("tabCountPr", pr.value.total);
  if (excess.status === "fulfilled")
    updateTabCount("tabCountExcess", excess.value.total);
}

// ─── Jump to Indent (Part C) ─────────────────────────────────────────────────

let jumpToIndentSeq = 0;

/**
 * Resolve one indent header by exact id, independent of which page of the
 * server-paged list it sits on. 1) cheap permission-gated paged lookup by the
 * indent number when the caller knows it (exact id match required);
 * 2) fallback: the existing full-header read (PEC VIEW gated, ~tens of rows).
 * Never used for ordinary paging.
 */
async function resolveIndentHeaderById(indentId, indentNumber, isCurrent) {
  const id = Number(indentId);
  if (!Number.isFinite(id) || id <= 0) return null;
  const number = String(indentNumber ?? "").trim();
  if (number) {
    const { rows } = await rpcPecIndentHeadersPaged({
      q: number,
      limit: PEC_PAGE_LIMIT_MAX,
      offset: 0,
    });
    if (!isCurrent()) return null;
    const hit = rows.find((r) => Number(r.indent_id) === id);
    if (hit) return hit;
  }
  const all = await rpcPecIndentHeaders();
  if (!isCurrent()) return null;
  return all.find((r) => Number(r.indent_id) === id) || null;
}

async function jumpToIndent(indentId, indentNumber = "") {
  if (!indentId) return;
  const mine = ++jumpToIndentSeq; // latest navigation wins
  const isCurrent = () => mine === jumpToIndentSeq;
  setTab("indents");
  qs("iStatus").value = "";
  qs("iClass").value = "";
  qs("iSearch").value = "";
  let header = null;
  try {
    [header] = await Promise.all([
      resolveIndentHeaderById(indentId, indentNumber, isCurrent),
      loadIndents(),
    ]);
  } catch (error) {
    if (!isCurrent()) return;
    toast(`Could not open the indent: ${error?.message || error}`, "error");
    return;
  }
  if (!isCurrent()) return; // a newer jump (or navigation) owns the UI
  if (!header) {
    toast(
      `Indent ${indentNumber || `#${indentId}`} was not found or is not accessible.`,
      "error",
    );
    return;
  }
  // Keep the list row object in sync when the indent is on the loaded page.
  const onPage = state.indentsRows.find(
    (r) => Number(r.indent_id) === Number(header.indent_id),
  );
  const row = onPage || header;
  if (onPage) renderIndents();
  openIndentViewModal(row);
}

const aqFooter = createFeedFooter({
  scrollId: "aqScroll",
  onMore: () => {
    if (aqLoading || aqLoadingMore || !aqHasMore) return;
    loadActionQueue({ reset: false, append: true, preserveFocus: false });
  },
  onRetry: () => {},
});

function renderRows() {
  const tbody = qs("aqTbody");
  tbody.innerHTML = "";

  if (!state.rows.length && aqLoadFailed && !aqLoading) {
    renderFeedErrorState(tbody, 7, "Action Queue", aqLastError, () => loadActionQueue({ reset: true, preserveFocus: false }));
  } else if (!state.rows.length && state.actionLoaded && !aqLoading) {
    renderTableStateRow(
      tbody,
      7,
      "empty",
      "No action-queue lines match the current filters.",
      "Clear filters. Lines of a new indent can take a few minutes to appear because this queue is built from published snapshots.",
    );
  }

  for (const row of state.rows) {
    const vendorCell = renderActionQueueVendorCell(row);
    const rateCell = renderActionQueueRateCell(row);

    const tr = document.createElement("tr");
    tr.style.cursor = "pointer";
    tr.innerHTML = `
      <td title="Indent ID: ${esc(row.indent_id ?? "")}">${esc(row.indent_number ?? "")}</td>
      <td title="${esc(canonicalMaterialClassCode(row.material_class_code ?? ""))} | ${esc(row.uom_code ?? "")}">${itemNames.html(row.stock_item_id, row.stock_item_name)}</td>
      <td>${fmt(row.remaining_qty)}</td>
      <td><span class="pill ${priorityBandPillClass(row.priority_band_final)}">${esc(row.priority_band_final ?? "-")}</span></td>
      <td>${fmt(row.priority_score_system)}</td>
      <td>${vendorCell}</td>
      <td>${rateCell}</td>
    `;

    tr.addEventListener("click", () => renderDetail(row));

    tbody.appendChild(tr);
  }

  qs("aqMeta").textContent = `${aqTotalCount} line${aqTotalCount !== 1 ? "s" : ""}`;
  aqFooter.paint({
    loaded: state.rows.length,
    total: aqTotalCount,
    loading: aqLoadingMore,
    error: null,
    ended: !aqHasMore,
    capped: false,
    loadedOnce: Boolean(state.actionLoaded) || state.rows.length > 0,
  });

  updateTabCount("tabCountAction", aqTotalCount);
  updateExportButtonStates();
}

function getActionQueueSelectedState() {
  if (aqSelectedOnly) return "selected";
  if (aqUnselectedOnly) return "unselected";
  return null;
}

function buildActionQueueRpcParams({ offset = 0, limit = aqPageSize } = {}) {
  const indentId = qs("fIndent")?.value || "";
  const band = qs("fBand")?.value || "";
  const cls = qs("fClass")?.value || "";
  const search = (qs("fSearch")?.value || "").trim();
  const needs = qs("fNeeds")?.value || "";

  return {
    p_indent_id: indentId ? Number(indentId) : null,
    p_priority_band: band || null,
    p_material_class_id: cls ? Number(cls) : null,
    p_needs: needs || null,
    p_selected_state: getActionQueueSelectedState(),
    p_group_mode: aqGroupMode || "none",
    p_q: search || null,
    p_limit: limit,
    p_offset: offset,
  };
}

function actionQueueParamsStillCurrent(params) {
  const current = buildActionQueueRpcParams();
  return (
    current.p_indent_id === params.p_indent_id &&
    current.p_priority_band === params.p_priority_band &&
    current.p_material_class_id === params.p_material_class_id &&
    current.p_needs === params.p_needs &&
    current.p_selected_state === params.p_selected_state &&
    current.p_group_mode === params.p_group_mode &&
    current.p_q === params.p_q
  );
}

async function loadActionQueueIndentOptions() {
  const sel = qs("fIndent");
  if (!sel) return true;

  const current = sel.value || "";

  let data;
  try {
    data = await rpcPecIndentHeaders();
  } catch (error) {
    console.error("Failed to load Action Queue indent options", error);
    return false;
  }

  data = (data || [])
    .filter((r) => ["approved", "issued"].includes(String(r.status || "")))
    .filter((r) => Number(r.total_remaining_qty || 0) > 0)
    .sort((a, b) => compareStrAsc(a.indent_number, b.indent_number));

  sel.innerHTML = `<option value="">All Indents</option>`;

  for (const r of data) {
    const opt = document.createElement("option");
    opt.value = String(r.indent_id);
    opt.textContent =
      `${r.indent_number || r.indent_id} - ${r.status || ""} - ` +
      `${fmt(r.total_remaining_qty || 0)} pending`;
    sel.appendChild(opt);
  }

  if ([...sel.options].some((o) => o.value === current)) {
    sel.value = current;
  }

  return true;
}

let aqLoadingDepth = 0;

function bumpActionQueueLoading(active, loadingText = "Loading...") {
  if (active) {
    aqLoadingDepth += 1;
    if (aqLoadingDepth === 1) setActionQueueLoading(true, loadingText);
    return;
  }

  aqLoadingDepth = Math.max(0, aqLoadingDepth - 1);
  if (aqLoadingDepth === 0) setActionQueueLoading(false);
}

function setActionQueueLoading(active, loadingText = "Loading...") {
  const panel = qs("tab-action");
  const searchWrap = qs("fSearch")?.closest(".pec-search-wrap");
  const tableScroll = qs("aqScroll") ?? panel?.querySelector(".card .table-scroll");

  if (panel) {
    panel.setAttribute("aria-busy", active ? "true" : "false");
  }

  if (searchWrap) {
    searchWrap.classList.toggle("is-searching", Boolean(active));
  }

  if (!(tableScroll instanceof HTMLElement)) return;

  if (active) {
    tableScroll.classList.add("loading");
    let mask = tableScroll.querySelector(":scope > .table-loading-mask");
    if (!mask) {
      mask = document.createElement("div");
      mask.className = "table-loading-mask";
      mask.innerHTML =
        '<span class="table-loading-spinner" aria-hidden="true"></span><span></span>';
      tableScroll.appendChild(mask);
    }
    const textEl = mask.querySelector("span:last-child");
    if (textEl) textEl.textContent = loadingText;
    return;
  }

  tableScroll.classList.remove("loading");
  tableScroll.querySelector(":scope > .table-loading-mask")?.remove();
}

function captureActionQueueSearchFocus() {
  const input = qs("fSearch");
  if (!(input instanceof HTMLInputElement)) {
    return { input: null, focused: false, start: null, end: null };
  }

  return {
    input,
    focused: document.activeElement === input,
    start: input.selectionStart,
    end: input.selectionEnd,
  };
}

function restoreActionQueueSearchFocus(snapshot) {
  const { input, focused, start, end } = snapshot || {};
  if (!(input instanceof HTMLInputElement) || !focused) return;
  if (!document.contains(input)) return;
  if (
    document.activeElement !== input &&
    document.activeElement !== document.body
  ) {
    return;
  }

  input.focus({ preventScroll: true });
  if (start != null && end != null) {
    try {
      input.setSelectionRange(start, end);
    } catch {
      // Some input types do not support selection ranges.
    }
  }
}

let aqLoadFailed = false;
let aqLastError = null;

async function loadActionQueue(options = {}) {
  const {
    reset = true,
    append = false,
    refreshIndentOptions = false,
    preserveFocus = true,
  } = options;
  const requestSeq = ++aqRequestSeq;
  const focusSnapshot = preserveFocus
    ? captureActionQueueSearchFocus()
    : { input: null, focused: false, start: null, end: null };
  const isAppend = Boolean(append && !reset);
  let bumpedAqLoading = false;

  if (reset) {
    aqRows = [];
    aqOffset = 0;
    aqHasMore = true;
    aqTotalCount = 0;
    state.rows = [];
    aqLoadingMore = false;
    aqLoading = true;
    renderRows();
    bumpedAqLoading = true;
    bumpActionQueueLoading(true);
  } else if (isAppend) {
    if (aqLoading || aqLoadingMore || !aqHasMore) return;
    aqLoadingMore = true;
    renderRows();
  } else {
    aqLoading = true;
    bumpedAqLoading = true;
    bumpActionQueueLoading(true);
  }

  try {
    if (refreshIndentOptions || !aqIndentOptionsLoaded) {
      const loaded = await loadActionQueueIndentOptions();
      if (loaded) aqIndentOptionsLoaded = true;
    }

    const params = buildActionQueueRpcParams({
      offset: isAppend ? aqOffset : 0,
      limit: aqPageSize,
    });

    const aqRequestId = `pec-${Date.now().toString(36)}-${++pecRequestCounter}`;
    let aqRes;
    try {
      aqRes = await supabase.rpc("proc_procurement_action_queue_paged", params);
    } catch (thrown) {
      aqRes = { data: null, error: thrown, status: 0 }; // fetch rejected (offline, iOS "Load failed")
    }
    const { data, error } = aqRes;
    const aqStatus = aqRes.status ?? 0;

    if (requestSeq !== aqRequestSeq || !actionQueueParamsStillCurrent(params)) {
      return;
    }

    if (error) {
      const described = pecDescribeError(error, { requestId: aqRequestId, rpc: "proc_procurement_action_queue_paged", status: aqStatus });
      console.warn("[PEC] load failed", { feed: "action", ...described.pecDiag });
      toast(`Failed to load Action Queue: ${described.pecDiag.message}`, "error");
      aqLoadFailed = !isAppend;
      aqLastError = isAppend ? aqLastError : described;
      return;
    }

    const rows = (data || []).map((r) => ({
      ...(r.row_data || {}),
      total_count: r.total_count,
    }));

    aqRawRows = rows;
    aqTotalCount = data?.length ? Number(data[0].total_count || 0) : 0;
    aqRows = isAppend ? [...aqRows, ...rows] : rows;
    aqHasMore = aqRows.length < aqTotalCount;
    aqOffset = aqRows.length;
    state.rows = aqRows;
    state.actionLoaded = true;
    aqLoadFailed = false;
    renderRows();
    restoreActionQueueSearchFocus(focusSnapshot);
  } finally {
    if (bumpedAqLoading) bumpActionQueueLoading(false);
    if (requestSeq === aqRequestSeq) {
      aqLoading = false;
      aqLoadingMore = false;
      renderRows();
    }
  }
}

async function doRecommend(indentLineId) {
  if (!canPerformEditAction("Recommend vendor")) return;
  const { error } = await supabase.rpc("proc_indent_recommend_vendor", {
    p_indent_line_id: indentLineId,
  });
  if (error) {
    toast(`Recommend failed: ${error.message}`, "error");
    return;
  }
  await loadActionQueue();
}

function canClearSelectedVendor(row) {
  if (!row) return false;
  if (typeof canWriteModule === "function" && !canWriteModule()) return false;
  const hasSelected = Boolean(row.has_selected_vendor || row.selected_vendor_id);
  if (!hasSelected) return false;
  const status = String(row.status || row.indent_status || "").toLowerCase();
  if (status === "closed" || status === "cancelled") return false;
  return true;
}

function mapClearSelectedVendorError(error) {
  const msg = String(error?.message || error || "").toLowerCase();
  if (
    msg.includes("closed") ||
    msg.includes("cancelled") ||
    msg.includes("not editable")
  ) {
    return "This indent is not editable.";
  }
  if (
    msg.includes("no selected vendor") ||
    msg.includes("not selected") ||
    msg.includes("nothing to clear")
  ) {
    return "No selected vendor exists for this line.";
  }
  return "Could not clear vendor assignment.";
}

let clearSelectedVendorResolve = null;

function closeClearSelectedVendorModal(result = false) {
  const backdrop = qs("clearSelectedVendorModalBackdrop");
  if (!backdrop) return;
  hideModalBackdrop(backdrop, [qs("btnDetailClearSelectedVendor")]);
  const resolve = clearSelectedVendorResolve;
  clearSelectedVendorResolve = null;
  if (typeof resolve === "function") resolve(result);
}

function confirmClearSelectedVendor() {
  const backdrop = qs("clearSelectedVendorModalBackdrop");
  if (!backdrop) return Promise.resolve(false);

  const messageEl = qs("clearSelectedVendorMessage");
  if (messageEl) {
    messageEl.textContent =
      "Clear vendor assignment for this line? This will make the line unassigned until a vendor is selected or recommended again.";
  }

  backdrop.classList.add("show");
  backdrop.setAttribute("aria-hidden", "false");
  setTimeout(() => qs("btnClearSelectedVendorConfirm")?.focus(), 0);

  return new Promise((resolve) => {
    clearSelectedVendorResolve = resolve;
  });
}

function wireClearSelectedVendorModalControls() {
  qs("btnClearSelectedVendorClose")?.addEventListener("click", () =>
    closeClearSelectedVendorModal(false),
  );
  qs("btnClearSelectedVendorCancel")?.addEventListener("click", () =>
    closeClearSelectedVendorModal(false),
  );
  qs("btnClearSelectedVendorConfirm")?.addEventListener("click", () =>
    closeClearSelectedVendorModal(true),
  );
  qs("clearSelectedVendorModalBackdrop")?.addEventListener("click", (e) => {
    if (e.target.id === "clearSelectedVendorModalBackdrop") {
      closeClearSelectedVendorModal(false);
    }
  });
}

async function afterClearSelectedVendorSaved(indentLineId, indentId) {
  await loadActionQueue();

  if (typeof loadVendorBuylist === "function" && state.vwl?.loaded) {
    await reloadVendorBuylist();
  }

  const openIndentId =
    state.currentIndentId || state.selectedIndent?.indent_id || null;
  if (openIndentId && Number(openIndentId) === Number(indentId)) {
    await loadIndentLines(openIndentId);
  }

  if (state.selected?.indent_line_id === indentLineId) {
    const updated = aqRawRows.find(
      (r) => Number(r.indent_line_id) === Number(indentLineId),
    );
    if (updated) openDetailModal(updated);
  }
}

async function clearSelectedVendorForRow(row) {
  if (!canPerformEditAction("Clear vendor assignment")) return;
  if (!canClearSelectedVendor(row)) {
    if (row?.has_selected_vendor || row?.selected_vendor_id) {
      toast("This indent is not editable.", "error");
    } else {
      toast("No selected vendor exists for this line.", "error");
    }
    return;
  }

  const confirmed = await confirmClearSelectedVendor();
  if (!confirmed) return;

  setLoading(true);
  const { error } = await supabase.rpc("proc_indent_clear_vendor_assignment", {
    p_indent_line_id: row.indent_line_id,
  });
  setLoading(false);

  if (error) {
    toast(mapClearSelectedVendorError(error), "error");
    return;
  }

  toast("Vendor assignment cleared. Line is now unassigned.", "success");
  await afterClearSelectedVendorSaved(row.indent_line_id, row.indent_id);
}

function normalizeVendorId(value) {
  const id = Number(value || 0);
  return Number.isFinite(id) && id > 0 ? id : null;
}

function formatSuggestedVendorEvidence(evidence) {
  if (!evidence || !Array.isArray(evidence) || !evidence.length) return "";
  const first = evidence[0] || {};
  const source = first.source ?? first.source_system ?? "";
  if (!source) return "";
  const meta = first.meta ?? first;
  const metaBits = Object.entries(meta)
    .filter(([k]) => k !== "source" && k !== "source_system")
    .slice(0, 2)
    .map(([k, v]) => `${k}: ${v}`)
    .join(" · ");
  return metaBits ? `${source} · ${metaBits}` : String(source);
}

function buildSuggestedVendorsFromRow(row) {
  const options = [];
  const seen = new Set();

  const add = (tag, vendorId, vendorName, rate, evidence) => {
    const id = normalizeVendorId(vendorId);
    if (!id || seen.has(id)) return;
    seen.add(id);
    options.push({
      vendor_id: id,
      display_name: String(vendorName || `Vendor #${id}`),
      rate: rate == null || rate === "" ? null : rate,
      tag,
      evidenceText: formatSuggestedVendorEvidence(evidence),
    });
  };

  add("L1", row?.l1_vendor_id, row?.l1_vendor_name, row?.l1_rate_value, row?.l1_evidence);
  add("L2", row?.l2_vendor_id, row?.l2_vendor_name, row?.l2_rate_value, row?.l2_evidence);
  add("L3", row?.l3_vendor_id, row?.l3_vendor_name, row?.l3_rate_value, row?.l3_evidence);

  return options;
}

function isVendorSelectionReasonRequired({ row, vendorId, rate }) {
  const selectedId = normalizeVendorId(vendorId);
  if (!selectedId) return false;

  if (rate == null) return true;

  const recommendedId = normalizeVendorId(row?.recommended_vendor_id);
  if (!recommendedId) return true;

  return selectedId !== recommendedId;
}

function getVendorSelectionReasonHint({ row, vendorId, rate }) {
  if (!isVendorSelectionReasonRequired({ row, vendorId, rate })) {
    return "Optional unless required by procurement policy.";
  }

  const selectedId = normalizeVendorId(vendorId);
  const recommendedId = normalizeVendorId(row?.recommended_vendor_id);

  if (rate == null) {
    return "Reason is required while the rate is pending.";
  }
  if (!recommendedId) {
    return "Reason is required for a manual vendor assignment.";
  }
  if (selectedId !== recommendedId) {
    return "Reason is required because the selected vendor differs from the recommendation.";
  }
  return "Reason is required for this assignment.";
}

function mapVendorSelectionError(error) {
  const msg = String(error?.message || error || "").toLowerCase();

  if (msg.includes("selected vendor is required")) {
    return "Please select a vendor.";
  }
  if (msg.includes("vendor not found")) {
    return "Vendor not found.";
  }
  if (msg.includes("inactive") && msg.includes("vendor")) {
    return "Selected vendor is inactive.";
  }
  if (
    msg.includes("rate") &&
    (msg.includes("greater than zero") ||
      msg.includes("must be >") ||
      msg.includes("> 0"))
  ) {
    return "Rate must be greater than zero when provided.";
  }
  if (msg.includes("reason is required") && msg.includes("rate pending")) {
    return "Reason is required while the rate is pending.";
  }
  if (
    msg.includes("reason is required") &&
    msg.includes("without recommendation")
  ) {
    return "Reason is required for a manual vendor assignment.";
  }
  if (
    msg.includes("reason is required") &&
    msg.includes("differs from recommended")
  ) {
    return "Reason is required because the selected vendor differs from the recommendation.";
  }
  if (msg.includes("reason") && msg.includes("required")) {
    return "Reason is required for this assignment.";
  }
  if (msg.includes("cannot assign vendor") && msg.includes("status")) {
    return "This indent is not open for vendor assignment.";
  }
  if (msg.includes("indent line not found")) {
    return "Indent line not found.";
  }

  return error?.message || "Could not save vendor selection.";
}

function closeVendorSearchPopover(input, results) {
  if (results) {
    results.innerHTML = "";
    results.classList.remove("show");
  }
  if (input) input.setAttribute("aria-expanded", "false");
}

function renderVendorSearchPopover({ input, results, message, rows, onSelect }) {
  if (!results) return;

  results.innerHTML = "";

  if (message) {
    const li = document.createElement("li");
    li.className = "no-results";
    li.textContent = message;
    results.appendChild(li);
  }

  for (const vendor of rows || []) {
    const li = document.createElement("li");
    li.setAttribute("role", "option");
    li.textContent = vendor.display_name;
    li.addEventListener("mousedown", (e) => {
      e.preventDefault();
      onSelect(vendor);
    });
    results.appendChild(li);
  }

  if (message || (rows && rows.length)) {
    results.classList.add("show");
    input?.setAttribute("aria-expanded", "true");
  } else {
    results.classList.remove("show");
    input?.setAttribute("aria-expanded", "false");
  }
}

function wireVendorSearchCombobox({
  inputId,
  resultsId,
  getRows,
  onSelect,
}) {
  const input = qs(inputId);
  const results = qs(resultsId);
  if (!input || !results) return;

  let highlighted = -1;

  function getOptionEls() {
    return Array.from(results.querySelectorAll("li:not(.no-results)"));
  }

  function setHighlight(idx) {
    const els = getOptionEls();
    if (!els.length) return;
    highlighted = Math.max(0, Math.min(idx, els.length - 1));
    els.forEach((el, i) => {
      if (i === highlighted) {
        el.setAttribute("aria-selected", "true");
        el.scrollIntoView({ block: "nearest" });
      } else {
        el.removeAttribute("aria-selected");
      }
    });
  }

  function handleSelect(vendor) {
    highlighted = -1;
    closeVendorSearchPopover(input, results);
    if (input && vendor?.display_name) {
      input.value = vendor.display_name;
    }
    onSelect(vendor);
  }

  input.addEventListener("blur", () => {
    setTimeout(() => {
      closeVendorSearchPopover(input, results);
      highlighted = -1;
    }, 150);
  });

  input.addEventListener("keydown", (e) => {
    const open = results.classList.contains("show");
    const rows = getRows() || [];
    const els = getOptionEls();

    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open || !els.length) return;
      setHighlight(highlighted < 0 ? 0 : highlighted + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!open || !els.length) return;
      setHighlight(highlighted <= 0 ? els.length - 1 : highlighted - 1);
    } else if (e.key === "Enter") {
      if (open && highlighted >= 0 && rows[highlighted]) {
        e.preventDefault();
        handleSelect(rows[highlighted]);
      }
    } else if (e.key === "Escape") {
      if (open) {
        closeVendorSearchPopover(input, results);
        highlighted = -1;
        e.stopPropagation();
      }
    }
  });

  return { handleSelect };
}

function resetVendorModalTransientUi() {
  const searchInput = qs("aqVendorSearchInput");
  const searchResults = qs("aqVendorSearchResults");
  const manualNotice = qs("aqVendorManualNotice");

  if (searchInput) {
    searchInput.value = "";
    searchInput.setAttribute("aria-expanded", "false");
  }
  closeVendorSearchPopover(searchInput, searchResults);
  if (manualNotice) {
    manualNotice.hidden = true;
    manualNotice.textContent = "";
  }
}

function updateVendorModalSelectionSummary() {
  const summary = qs("aqSelectedVendorSummary");
  const modal = state.vendorModal;
  if (!summary) return;

  if (!modal?.selectedVendorId) {
    summary.hidden = true;
    summary.textContent = "";
    return;
  }

  summary.hidden = false;
  summary.textContent = `Selected: ${modal.selectedVendorName || `Vendor #${modal.selectedVendorId}`}`;
}

function updateVendorModalManualNotice() {
  const notice = qs("aqVendorManualNotice");
  const modal = state.vendorModal;
  if (!notice || !modal) return;

  const selectedId = normalizeVendorId(modal.selectedVendorId);
  if (!selectedId || modal.suggestedVendorIds?.has(selectedId)) {
    notice.hidden = true;
    notice.textContent = "";
    return;
  }

  notice.hidden = false;
  notice.textContent =
    "This vendor is not in the current suggested list for this item. Confirm the reason for the manual assignment.";
}

function updateVendorModalSuggestedSelectionUi() {
  const list = qs("vendorSuggestedList");
  const modal = state.vendorModal;
  if (!list || !modal) return;

  const selectedId = String(modal.selectedVendorId || "");
  list.querySelectorAll("[data-suggested-vendor-id]").forEach((el) => {
    const isSelected =
      selectedId &&
      el.getAttribute("data-suggested-vendor-id") === selectedId &&
      modal.selectedSource === "suggested";
    el.classList.toggle("is-selected", Boolean(isSelected));
  });
}

function updateVendorModalReasonUi() {
  const label = qs("vendorReasonLabel");
  const hint = qs("vendorReasonHint");
  const modal = state.vendorModal;
  if (!label || !hint || !modal?.row) return;

  const rateInput = qs("vendorRate");
  const { value: parsedRate, error: rateError } = parseOptionalPositiveRate(
    rateInput?.value ?? "",
  );
  const effectiveRate = rateError ? null : parsedRate;

  const required = isVendorSelectionReasonRequired({
    row: modal.row,
    vendorId: modal.selectedVendorId,
    rate: effectiveRate,
  });

  label.textContent = required ? "Reason *" : "Reason";
  hint.textContent = getVendorSelectionReasonHint({
    row: modal.row,
    vendorId: modal.selectedVendorId,
    rate: effectiveRate,
  });
}

function applyVendorModalRatePrefill({ preserveUserRate = false } = {}) {
  const rateInput = qs("vendorRate");
  const modal = state.vendorModal;
  if (!rateInput || !modal) return;

  if (preserveUserRate && rateInput.dataset.userEdited === "true") return;

  if (modal.selectedSource === "suggested") {
    rateInput.value =
      modal.selectedSuggestedRate != null && modal.selectedSuggestedRate !== ""
        ? String(modal.selectedSuggestedRate)
        : "";
    rateInput.dataset.userEdited = "false";
    return;
  }

  if (modal.selectedSource === "existing") {
    const existingRate = modal.row?.selected_rate;
    rateInput.value =
      existingRate != null && existingRate !== "" ? String(existingRate) : "";
    rateInput.dataset.userEdited = "false";
    return;
  }

  rateInput.value = "";
  rateInput.dataset.userEdited = "false";
}

function selectVendorModalVendor({
  vendorId,
  vendorName,
  source,
  suggestedRate = null,
  preserveUserRate = false,
}) {
  const modal = state.vendorModal;
  const id = normalizeVendorId(vendorId);
  if (!modal || !id) return;

  modal.selectedVendorId = id;
  modal.selectedVendorName =
    vendorName ||
    getRememberedVendor(id)?.display_name ||
    `Vendor #${id}`;
  modal.selectedSource = source || null;
  modal.selectedSuggestedRate =
    source === "suggested" && suggestedRate != null && suggestedRate !== ""
      ? suggestedRate
      : null;

  rememberVendorLookupRows([
    { vendor_id: id, display_name: modal.selectedVendorName },
  ]);

  updateVendorModalSuggestedSelectionUi();
  updateVendorModalSelectionSummary();
  updateVendorModalManualNotice();
  applyVendorModalRatePrefill({ preserveUserRate });
  updateVendorModalReasonUi();
}

function renderVendorSuggestedList() {
  const list = qs("vendorSuggestedList");
  const empty = qs("vendorSuggestedEmpty");
  const modal = state.vendorModal;
  if (!list || !modal) return;

  const suggested = modal.suggestedVendors || [];
  list.innerHTML = "";

  if (!suggested.length) {
    if (empty) empty.hidden = false;
    return;
  }

  if (empty) empty.hidden = true;

  for (const vendor of suggested) {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "erp-choice-row";
    row.setAttribute("data-suggested-vendor-id", String(vendor.vendor_id));
    row.style.width = "100%";

    const rateLabel =
      vendor.rate != null && vendor.rate !== ""
        ? ` @ ${fmt(vendor.rate)}`
        : "";
    const evidence = vendor.evidenceText
      ? `<span class="erp-choice-desc">${esc(vendor.evidenceText)}</span>`
      : "";

    row.innerHTML = `
      <span aria-hidden="true">•</span>
      <span>
        <strong class="erp-choice-title">${esc(vendor.tag)}: ${esc(vendor.display_name)}${esc(rateLabel)}</strong>
        ${evidence}
      </span>
    `;

    row.addEventListener("click", () => {
      selectVendorModalVendor({
        vendorId: vendor.vendor_id,
        vendorName: vendor.display_name,
        source: "suggested",
        suggestedRate: vendor.rate,
      });
    });

    list.appendChild(row);
  }

  updateVendorModalSuggestedSelectionUi();
}

async function runVendorModalSearch(query) {
  const input = qs("aqVendorSearchInput");
  const results = qs("aqVendorSearchResults");
  const modal = state.vendorModal;
  if (!results || !modal) return;

  const q = String(query ?? "").trim();
  if (q.length < 2) {
    modal.searchRows = [];
    closeVendorSearchPopover(input, results);
    if (q) {
      renderVendorSearchPopover({
        input,
        results,
        message: "Type at least 2 characters to search.",
        rows: [],
        onSelect: () => {},
      });
    }
    return;
  }

  const callSeq = ++modal.searchRequestSeq;
  modal.searchRows = [];
  renderVendorSearchPopover({
    input,
    results,
    message: "Searching…",
    rows: [],
    onSelect: () => {},
  });

  try {
    const { rows, requestSeq } = await searchActiveVendors(q, { limit: 30 });
    if (
      callSeq !== modal.searchRequestSeq ||
      requestSeq !== state.vendorLookup.requestSeq
    ) {
      return;
    }

    modal.searchRows = rows;

    if (!rows.length) {
      renderVendorSearchPopover({
        input,
        results,
        message: "No active vendors found.",
        rows: [],
        onSelect: () => {},
      });
      return;
    }

    renderVendorSearchPopover({
      input,
      results,
      message: "",
      rows,
      onSelect: (vendor) => {
        selectVendorModalVendor({
          vendorId: vendor.vendor_id,
          vendorName: vendor.display_name,
          source: "active_search",
        });
        if (input) input.value = vendor.display_name;
      },
    });
  } catch (error) {
    if (callSeq !== modal.searchRequestSeq) return;
    modal.searchRows = [];
    renderVendorSearchPopover({
      input,
      results,
      message: `Search failed: ${error?.message || error}`,
      rows: [],
      onSelect: () => {},
    });
  }
}

function scheduleVendorModalSearch(query) {
  const modal = state.vendorModal;
  if (!modal) return;

  if (modal.searchDebounceTimer) {
    clearTimeout(modal.searchDebounceTimer);
  }

  modal.searchDebounceTimer = setTimeout(() => {
    modal.searchDebounceTimer = null;
    runVendorModalSearch(query);
  }, 300);
}

// ─── PEC-ERP-C2: immediate vendor selection from the Indents modal ──────────
// Reuses the existing vendor modal and proc_indent_set_vendor_selection. The
// modal row is the live proc_pec_indent_lines row plus parent-indent context.
// Eligibility mirrors the server (draft/approved/issued, PEC Edit); closed and
// cancelled indents never expose the action.
function indentAllowsVendorSelection(indent) {
  const status = String(indent?.status || "").toLowerCase();
  return status === "draft" || status === "approved" || status === "issued";
}

function canSelectVendorForIndent(indent) {
  return canWriteModule() && indentAllowsVendorSelection(indent);
}

function updateIndentVendorSelectAction() {
  const btn = qs("iBtnSelectVendor");
  if (!btn) return;
  const eligible = canSelectVendorForIndent(state.selectedIndent);
  btn.hidden = !eligible;
  // Stays enabled without a selected line so the action is discoverable;
  // activating it then explains "Select a line first".
  btn.disabled = !eligible || Boolean(state.vendorModal?.saving);
  btn.setAttribute("aria-disabled", String(btn.disabled));
}

function buildVendorModalRowFromIndentLine(line, indent) {
  return {
    ...line,
    indent_id: line.indent_id ?? indent.indent_id,
    indent_number: line.indent_number ?? indent.indent_number,
    indent_status: indent.status,
  };
}

function openVendorSelectionForSelectedIndentLine() {
  if (!canPerformEditAction("Select vendor")) return;
  const indent = state.selectedIndent;
  const line = state.selectedIndentLine;
  if (!indentAllowsVendorSelection(indent)) {
    toast(
      "Vendor selection is available only for draft, approved or issued indents.",
      "error",
    );
    return;
  }
  if (!line?.indent_line_id) {
    toast("Select a line first.", "error");
    return;
  }
  openVendorModal(buildVendorModalRowFromIndentLine(line, indent), {
    origin: "indent",
  });
}

// Shown when a save succeeded but the follow-up live line read failed, so the
// operator can tell "saved" apart from "list not refreshed" and retry.
function setIndentLinesRefreshWarning(visible) {
  const box = qs("iLinesRefreshWarning");
  if (box) box.hidden = !visible;
}

async function refreshIndentAfterVendorSelection(indentLineId) {
  const indentId = state.currentIndentId;
  if (!indentId) return;
  state.pendingLineRefresh = { indentId, indentLineId };
  const ok = await loadIndentLines(indentId, {
    preserveView: true,
    selectLineId: indentLineId,
  });
  if (ok === false) {
    setIndentLinesRefreshWarning(true);
    toast(
      "Vendor was saved, but the line list could not be refreshed. Use Reload lines to retry.",
      "error",
    );
    return;
  }
  state.pendingLineRefresh = null;
  try {
    const headers = await rpcPecIndentHeaders();
    const fresh = (headers || []).find(
      (r) => Number(r.indent_id) === Number(indentId),
    );
    if (fresh && state.currentIndentId === indentId) {
      state.selectedIndent = fresh;
      renderIndentModalHeader(fresh);
      updateIndentVendorSelectAction();
    }
  } catch {
    // Header refresh is best-effort; lines are already current.
  }
}

function openVendorModal(row, { origin = "action-queue" } = {}) {
  if (!canPerformEditAction("Select vendor")) return;

  const modal = state.vendorModal;
  if (modal.saving) return;
  modal.origin = origin;
  modal.row = row;
  modal.selectedVendorId = null;
  modal.selectedVendorName = "";
  modal.selectedSource = null;
  modal.selectedSuggestedRate = null;
  modal.searchRequestSeq = 0;

  modal.suggestedVendors = buildSuggestedVendorsFromRow(row);
  if (origin === "indent") {
    // PEC-ERP-C2: the live indent-line read may carry the server's current
    // recommendation. Show exactly that (no L1-L3 or rates are synthesised).
    const recId = normalizeVendorId(row?.recommended_vendor_id);
    if (recId && !modal.suggestedVendors.some((v) => v.vendor_id === recId)) {
      modal.suggestedVendors.push({
        vendor_id: recId,
        display_name: String(row.recommended_vendor_name || `Vendor #${recId}`),
        rate:
          row.recommended_rate == null || row.recommended_rate === ""
            ? null
            : row.recommended_rate,
        tag: "Recommended",
        evidenceText: "",
      });
    }
  }
  const emptyNote = qs("vendorSuggestedEmpty");
  if (emptyNote) {
    emptyNote.textContent =
      origin === "indent"
        ? "No recommendation is available for this line yet. Search for an active vendor below; a reason is required for a manual assignment."
        : "No suggested vendors for this item. Search for an active vendor below.";
  }
  setVendorSaveBusy(false);
  modal.suggestedVendorIds = new Set(
    modal.suggestedVendors.map((v) => v.vendor_id),
  );
  rememberVendorLookupRows(modal.suggestedVendors);

  const backdrop = qs("vendorModalBackdrop");
  backdrop.classList.add("show");
  backdrop.setAttribute("aria-hidden", "false");

  qs("vendorModalItem").innerHTML =
    `${itemNames.html(row.stock_item_id, row.stock_item_name)} (${esc(row.indent_number)})`;

  resetVendorModalTransientUi();
  renderVendorSuggestedList();

  const rateInput = qs("vendorRate");
  const reasonInput = qs("vendorReason");
  if (rateInput) {
    rateInput.value = "";
    rateInput.dataset.userEdited = "false";
  }
  if (reasonInput) reasonInput.value = row.selection_reason || "";

  const existingVendorId = !isVendorAssignmentCleared(row)
    ? normalizeVendorId(row.selected_vendor_id)
    : null;

  if (existingVendorId) {
    const suggested = modal.suggestedVendors.find(
      (v) => v.vendor_id === existingVendorId,
    );
    selectVendorModalVendor({
      vendorId: existingVendorId,
      vendorName:
        row.selected_vendor_name ||
        row.resolved_vendor_name ||
        suggested?.display_name ||
        getRememberedVendor(existingVendorId)?.display_name ||
        "",
      source: suggested ? "suggested" : "existing",
      suggestedRate: suggested?.rate ?? null,
      preserveUserRate: true,
    });
    if (rateInput) {
      rateInput.value =
        row.selected_rate != null && row.selected_rate !== ""
          ? String(row.selected_rate)
          : "";
      rateInput.dataset.userEdited = "false";
    }
    if (!suggested) {
      modal.selectedSource = "existing";
      updateVendorModalManualNotice();
    }
  } else {
    updateVendorModalSelectionSummary();
    updateVendorModalReasonUi();
  }

  applyPermissionUi();
  requestAnimationFrame(() => qs("aqVendorSearchInput")?.focus());
}

function closeVendorModal({ force = false } = {}) {
  const modal = state.vendorModal;
  if (modal?.saving && !force) return; // never drop an in-flight save
  const returnFocus =
    modal?.origin === "indent"
      ? [qs("iBtnSelectVendor"), qs("iLinesTbody")]
      : [qs("btnDetailSelectVendor"), qs("fSearch")];
  if (modal?.searchDebounceTimer) {
    clearTimeout(modal.searchDebounceTimer);
    modal.searchDebounceTimer = null;
  }

  modal.row = null;
  modal.selectedVendorId = null;
  modal.selectedVendorName = "";
  modal.selectedSource = null;
  modal.selectedSuggestedRate = null;
  modal.suggestedVendors = [];
  modal.suggestedVendorIds = new Set();

  const backdrop = qs("vendorModalBackdrop");
  hideModalBackdrop(backdrop, returnFocus);
}

function setVendorSaveBusy(busy) {
  const btn = qs("btnVendorSave");
  if (!btn) return;
  btn.dataset.busy = busy ? "true" : "false";
  btn.setAttribute("aria-busy", busy ? "true" : "false");
  if (busy) {
    btn.disabled = true;
  } else {
    btn.disabled = false;
  }
}

async function saveVendorSelection() {
  if (state.vendorModal?.saving) return; // duplicate-submit guard
  if (!canPerformEditAction("Save vendor selection")) return;

  const modal = state.vendorModal;
  const row = modal?.row;
  if (!row?.indent_line_id) {
    toast("No line selected.", "error");
    return;
  }

  const vendorId = normalizeVendorId(modal.selectedVendorId);
  if (!vendorId) {
    toast("Please select a vendor.", "error");
    return;
  }

  const { value: rate, error: rateError } = parseOptionalPositiveRate(
    qs("vendorRate")?.value ?? "",
  );
  if (rateError) {
    toast(rateError, "error");
    return;
  }

  const reason = (qs("vendorReason")?.value || "").trim() || null;

  if (isVendorSelectionReasonRequired({ row, vendorId, rate }) && !reason) {
    toast(getVendorSelectionReasonHint({ row, vendorId, rate }), "error");
    return;
  }

  const fromIndent = modal.origin === "indent";
  if (fromIndent) {
    // Client-side mirror of the server rule (defence in depth; server decides).
    const indent = state.selectedIndent;
    if (
      !indentAllowsVendorSelection(indent) ||
      Number(indent?.indent_id) !== Number(row.indent_id)
    ) {
      toast(
        "Vendor selection is available only for draft, approved or issued indents.",
        "error",
      );
      return;
    }
  }

  modal.saving = true;
  setVendorSaveBusy(true);
  let error = null;
  try {
    ({ error } = await supabase.rpc("proc_indent_set_vendor_selection", {
      p_indent_line_id: row.indent_line_id,
      p_selected_vendor_id: vendorId,
      p_selected_rate: rate,
      p_reason: reason,
    }));
  } catch (e) {
    error = e;
  } finally {
    modal.saving = false;
    setVendorSaveBusy(false);
  }

  if (error) {
    toast(mapVendorSelectionError(error), "error");
    return;
  }

  closeVendorModal({ force: true });
  toast(
    rate == null ? "Vendor assigned. Rate is pending." : "Vendor and rate assigned.",
    "success",
  );

  if (fromIndent) {
    // Live canonical read first; never wait for the snapshot-dependent views.
    await refreshIndentAfterVendorSelection(row.indent_line_id);
    if (state.actionLoaded) {
      loadActionQueue({ preserveFocus: false }).catch(() => {});
    }
    return;
  }

  await loadActionQueue();

  if (state.currentIndentId) {
    await loadIndentLines(state.currentIndentId);
  }

  if (state.tab === "vendor-buylist" && state.vwl.loaded) {
    await reloadVendorBuylist();
  }

  if (state.selected?.indent_line_id === row.indent_line_id) {
    const updated = aqRawRows.find(
      (r) => Number(r.indent_line_id) === Number(row.indent_line_id),
    );
    if (updated) openDetailModal(updated);
  }
}

function wireVendorModalControls() {
  qs("btnVendorClose")?.addEventListener("click", closeVendorModal);
  qs("btnVendorCancel")?.addEventListener("click", closeVendorModal);
  qs("btnVendorSave")?.addEventListener("click", saveVendorSelection);

  qs("vendorModalBackdrop")?.addEventListener("click", (e) => {
    if (e.target.id === "vendorModalBackdrop") closeVendorModal();
  });

  qs("aqVendorSearchInput")?.addEventListener("input", (e) => {
    scheduleVendorModalSearch(e.target.value);
  });

  wireVendorSearchCombobox({
    inputId: "aqVendorSearchInput",
    resultsId: "aqVendorSearchResults",
    getRows: () => state.vendorModal?.searchRows || [],
    onSelect: (vendor) => {
      selectVendorModalVendor({
        vendorId: vendor.vendor_id,
        vendorName: vendor.display_name,
        source: "active_search",
      });
    },
  });

  qs("vendorRate")?.addEventListener("input", () => {
    const rateInput = qs("vendorRate");
    if (rateInput) rateInput.dataset.userEdited = "true";
    updateVendorModalReasonUi();
  });

  qs("vendorReason")?.addEventListener("input", () => {
    updateVendorModalReasonUi();
  });
}

function wireTabs() {
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => setTab(btn.dataset.tab));
  });
}

function wireLiveSearchInput({ inputId, clearId, onSearch, debounceMs = 220 }) {
  const input = qs(inputId);
  if (!input) return;

  const clearBtn = clearId ? qs(clearId) : null;
  const wrap = input.closest(".pec-search-wrap");
  let requestSeq = 0;

  const setSearching = (active) => {
    if (wrap) wrap.classList.toggle("is-searching", Boolean(active));
  };

  const runSearch = () => {
    const current = ++requestSeq;
    setSearching(true);
    return Promise.resolve(onSearch?.((input.value || "").trim()))
      .catch(() => {
        // Errors are surfaced by caller-specific loaders.
      })
      .finally(() => {
        if (current === requestSeq) setSearching(false);
      });
  };

  let searchTimer = null;
  const cancelScheduledSearch = () => {
    clearTimeout(searchTimer);
    searchTimer = null;
  };
  const runSearchNow = () => {
    cancelScheduledSearch();
    return runSearch();
  };

  const syncClearBtn = () => {
    if (!clearBtn) return;
    clearBtn.style.display = input.value ? "flex" : "none";
  };

  syncClearBtn();

  input.addEventListener("input", () => {
    syncClearBtn();
    cancelScheduledSearch();
    searchTimer = setTimeout(runSearchNow, debounceMs);
  });

  input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    runSearchNow();
  });

  if (clearBtn) {
    clearBtn.addEventListener("click", () => {
      if (!input.value) return;
      input.value = "";
      syncClearBtn();
      runSearchNow();
      input.focus();
    });
  }
}

function wireActionQueueControls() {
  configureStaticDisclosureTriggers();
  wireProcurementOverlayA11y();
  ["fIndent", "fBand", "fClass", "fNeeds"].forEach((id) =>
    qs(id)?.addEventListener("change", () => {
      loadActionQueue({ reset: true, append: false, preserveFocus: false });
    }),
  );

  const searchInput = qs("fSearch");
  const searchClear = qs("fSearchClear");
  let aqSearchTimer = null;

  const syncActionQueueSearchClear = () => {
    if (searchClear) {
      searchClear.style.display = searchInput?.value ? "flex" : "none";
    }
  };

  const runActionQueueSearch = () => {
    if (aqSearchTimer) {
      clearTimeout(aqSearchTimer);
      aqSearchTimer = null;
    }
    loadActionQueue({ reset: true, append: false, preserveFocus: true });
  };

  if (searchInput) {
    syncActionQueueSearchClear();
    searchInput.addEventListener("input", () => {
      syncActionQueueSearchClear();
      if (aqSearchTimer) clearTimeout(aqSearchTimer);
      aqSearchTimer = setTimeout(runActionQueueSearch, aqSearchDebounceMs);
    });
    searchInput.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      runActionQueueSearch();
    });
  }

  searchClear?.addEventListener(
    "click",
    (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();

      if (!searchInput?.value) return;
      searchInput.value = "";
      syncActionQueueSearchClear();
      runActionQueueSearch();
      searchInput.focus({ preventScroll: true });
    },
    true,
  );

  qs("fSelectedOnly")?.addEventListener("change", (e) => {
    aqSelectedOnly = Boolean(e.target.checked);
    if (aqSelectedOnly) {
      aqUnselectedOnly = false;
      if (qs("fUnselectedOnly")) qs("fUnselectedOnly").checked = false;
    }
    loadActionQueue({ reset: true, append: false, preserveFocus: false });
  });
  qs("fUnselectedOnly")?.addEventListener("change", (e) => {
    aqUnselectedOnly = Boolean(e.target.checked);
    if (aqUnselectedOnly) {
      aqSelectedOnly = false;
      if (qs("fSelectedOnly")) qs("fSelectedOnly").checked = false;
    }
    loadActionQueue({ reset: true, append: false, preserveFocus: false });
  });
  qs("fGroupMode")?.addEventListener("change", (e) => {
    aqGroupMode = e.target.value || "none";
    loadActionQueue({ reset: true, append: false, preserveFocus: false });
  });

  qs("aqScroll")?.addEventListener("scroll", () => {
    const scroller = qs("aqScroll");
    if (!(scroller instanceof HTMLElement)) return;
    if (aqLoading || aqLoadingMore || !aqHasMore) return;
    const nearBottom =
      scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 120;
    if (!nearBottom) return;
    loadActionQueue({ reset: false, append: true, preserveFocus: false });
  });

  wireVendorModalControls();

  // detail modal close
  qs("btnDetailClose").addEventListener("click", closeDetailModal);
  qs("btnDetailClose2")?.addEventListener("click", closeDetailModal);
  qs("btnDetailRecommend")?.addEventListener("click", async () => {
    if (!state.selected?.indent_line_id) return;
    await doRecommend(state.selected.indent_line_id);
    await loadActionQueue();
    const updated = aqRawRows.find(
      (r) => r.indent_line_id === state.selected.indent_line_id,
    );
    if (updated) openDetailModal(updated);
  });
  qs("btnDetailSelectVendor")?.addEventListener("click", () => {
    if (!state.selected) return;
    openVendorModal(state.selected);
  });
  qs("btnDetailClearSelectedVendor")?.addEventListener("click", async () => {
    if (!state.selected) return;
    await clearSelectedVendorForRow(state.selected);
  });
  qs("btnDetailJumpIndent")?.addEventListener("click", () => {
    if (!state.selected?.indent_id) return;
    closeDetailModal();
    jumpToIndent(state.selected.indent_id, state.selected.indent_number);
  });
  qs("detailModalBackdrop").addEventListener("click", (e) => {
    if (e.target.id === "detailModalBackdrop") closeDetailModal();
  });
  // Close export dropdowns when clicking outside them
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".export-menu")) closeAllExportMenus();
  });
  // Escape is owned by the modal stack (pec-modal-stack.js): the dialog that is
  // visually on top is the only one dismissed, once per key press. These are the
  // dialogs' existing dismiss functions (cancel/close, never confirm). A closer
  // that refuses (e.g. s4CloseReconciliation while its writer is in flight) still
  // consumes the key, so Escape can never fall through to the dialog underneath.
  modalStack.registerClosers({
    workflowGuideModalBackdrop: closeWorkflowGuideModal,
    detailModalBackdrop: closeDetailModal,
    vendorModalBackdrop: closeVendorModal,
    acceptExcessModalBackdrop: closeAcceptExcessModal,
    eAuditModalBackdrop: closeExcessAuditModal,
    vwlSplitReviewModalBackdrop: closeVwlSplitReviewModal,
    vwlSplitActionConfirmModalBackdrop: () => closeVwlSplitActionConfirmModal(false),
    vwlBreakdownModalBackdrop: closeVwlBreakdownModal,
    indentViewModalBackdrop: closeIndentViewModal,
    prViewModalBackdrop: closePrViewModal,
    s4ReconcileModalBackdrop: s4CloseReconciliation,
    prRebuildModalBackdrop: closePrRebuildModal,
    generatePrModalBackdrop: closeGeneratePrModal,
    s4ReviewModalBackdrop: s4CloseReview,
    indPlanModalBackdrop: closeIndPlanEditor,
    prAddLineModalBackdrop: closePrAddLineModal,
    prSetStatusModalBackdrop: closePrSetStatusModal,
    createIndentModalBackdrop: closeCreateIndentModal,
    indentFromPrModalBackdrop: closeIndentFromPrModal,
    indentActionModalBackdrop: closeIndentActionModal,
    indentAddLineModalBackdrop: closeIndentAddLineModal,
    vendorAcceptModeModalBackdrop: closeVendorAcceptModeModal,
    indentSourcePrModalBackdrop: closeIndentSourcePrModal,
    indentResyncModalBackdrop: closeIndentResyncModal,
    stockPickerModalBackdrop: closeStockItemPicker,
    exportIndentModalBackdrop: closeExportIndentModal,
    hardDeleteModalBackdrop: () => closeHardDeleteModal(false),
    snapshotRefreshModalBackdrop: () => closeSnapshotRefreshModal(false),
    clearSelectedVendorModalBackdrop: () => closeClearSelectedVendorModal(false),
    ccfPreviewModalBackdrop: closeCcfPreview,
    paDrillModalBackdrop: () => (purchaseAllocationsLens
      ? purchaseAllocationsLens.closeDrill()
      : hideModalBackdrop(qs("paDrillModalBackdrop"), [])),
  });
  modalStack.install();
}

// ─── INDENT TAB ───────────────────────────────────────────────────────────────

/**
 * NEW indent lines may only be created on a DRAFT, manual (not PR-linked)
 * indent by an editor. Approved/issued/closed/cancelled indents never accept
 * new lines; PR-linked changes go through PR revision/resync.
 * (Client-side guard only: the server writer is remediated separately.)
 */
function canAddIndentLine(indent) {
  if (!indent) return false;
  if (typeof canWriteModule === "function" && !canWriteModule()) return false;
  if (indent.source_pr_id) return false;
  return String(indent.status || "").toLowerCase() === "draft";
}

/**
 * Separately governed correction of the quantity of an EXISTING line on an
 * approved/issued manual indent (the Edit Line Qty action). Unchanged policy.
 */
function canEditExistingIndentLineQty(indent, line) {
  if (!indent || !line?.indent_line_id) return false;
  if (typeof canWriteModule === "function" && !canWriteModule()) return false;
  if (indent.source_pr_id) return false;
  const status = String(indent.status || "").toLowerCase();
  return status === "approved" || status === "issued";
}

function indentAddLineDeniedMessage(indent) {
  if (indent?.source_pr_id) return getIndentAddLinePrBlockedMessage();
  const status = String(indent?.status || "").toLowerCase();
  if (status === "approved" || status === "issued") {
    return "Approved or issued indents cannot receive new lines. Create a new draft indent or revise the source PR.";
  }
  return "This indent cannot accept new lines in its current status.";
}

function getIndentAddLinePrBlockedMessage() {
  return "Lines for PR-linked indents must be changed through PR revision/resync.";
}

function getIndentMaterialClassPickerFilter(materialClassId) {
  const id = Number(materialClassId);
  if (id === 1) return { column: "is_rm", value: true };
  // Retained server contract: v_stock_item_picker.is_plm (not a user-facing class code).
  if (id === 2) return { column: "is_plm", value: true };
  if (id === 5) return { column: "is_ind", value: true };
  return null;
}

function materialClassIdFromCategoryCode(categoryCode) {
  const code = canonicalMaterialClassCode(categoryCode);
  if (code === "RM") return 1;
  if (code === "PM") return 2;
  if (code === "IND") return 5;
  return null;
}

/**
 * Truthful wording for the server-side guards deployed with the four-gram /
 * internal-material corrections (migrations 20261112*). Returns null when the
 * message is not one of them so callers keep their existing fallback.
 */
function mapPecServerGuardMessage(error) {
  const msg = String(error?.message || error || "").toLowerCase();
  const rules = [
    [/internal finished-bulk\/semi-finished/, "This item is an internal finished-bulk or semi-finished material produced in-house. It cannot be added to, or increased on, a purchase requisition or indent."],
    [/no eligible positive external-procurement/, "Nothing can be indented: after excluding internal finished-bulk/semi-finished materials and zero quantities, this PR has no purchasable lines."],
    [/safe resync manual\/pr quantity or reason collision/, "SAFE resync was blocked and nothing was changed: a manual indent line has the same item and unit as a source-PR line but a different quantity or reason. Align that line with the PR (or revise the PR), or choose Full (destructive reset) after reviewing what it deletes."],
    [/resync allowed only for draft/, "Resync is available only for draft indents."],
    [/source pr must be active/, "The source PR must be active before this indent can be resynced."],
    [/indent has no source_pr_id/, "This indent is not linked to a source PR."],
    [/invalid (p_)?mode/, "The server did not recognise the resync mode. Reload the page and try again."],
    [/rebuild allowed only for draft/, "Rebuild is available only for draft PRs."],
    [/revision can be created only from active pr/, "A PR revision can be created only from an active PR."],
    [/(pr|indent) is not editable in status/, "This document can no longer be edited in its current status."],
    [/reason is required to modify an indent/, "A reason is required to modify an approved or issued indent."],
    [/mrp uom|mrp rollup/, "The server could not convert units for this MRP data (missing or ambiguous UOM factor). Nothing was changed; contact an administrator."],
  ];
  for (const [re, text] of rules) if (re.test(msg)) return text;
  return null;
}

function pecWriterErrorText(prefix, error) {
  return mapPecServerGuardMessage(error) || `${prefix}: ${error?.message || error}`;
}

function mapIndentLineSaveError(error) {
  const guard = mapPecServerGuardMessage(error);
  if (guard) return guard;
  const msg = String(error?.message || error || "").toLowerCase();
  const code = String(error?.code || "");

  if (
    code === "23505" ||
    msg.includes("duplicate") ||
    msg.includes("already exists")
  ) {
    return "This item already exists in the indent. Edit the existing line instead.";
  }
  if (
    msg.includes("quantity") &&
    (msg.includes("<= 0") ||
      msg.includes("greater than zero") ||
      msg.includes("must be >"))
  ) {
    return "Requested quantity must be greater than zero.";
  }
  if (
    msg.includes("pr-linked") ||
    msg.includes("linked to a pr") ||
    (msg.includes("source_pr") && msg.includes("pr"))
  ) {
    return "This indent is linked to a PR. Update the PR and resync instead.";
  }
  if (msg.includes("inactive") && msg.includes("stock")) {
    return "This stock item is inactive and cannot be added.";
  }
  if (
    code === "23503" ||
    msg.includes("foreign key") ||
    msg.includes("violates foreign key")
  ) {
    return "Selected item or UOM is invalid. Please reselect.";
  }

  return error?.message || "Failed to save indent line.";
}

async function afterIndentLineSaved(indentId) {
  await loadIndentLines(indentId);
  await loadIndents();
  const updated = state.indentsRows.find(
    (row) => Number(row.indent_id) === Number(indentId),
  );
  if (updated) {
    state.selectedIndent = updated;
    renderIndentModalHeader(updated);
  }
  if (typeof loadActionQueue === "function") {
    await loadActionQueue();
  }
  if (typeof loadVendorBuylist === "function" && state.vwl?.loaded) {
    await loadVendorBuylist();
  }
}

function setIndentSourcePrBadge(indentRow) {
  const el = qs("indentSourcePrBadge");
  if (!el) return;

  const prNo = indentRow?.source_pr_number || indentRow?.source_pr_no || "";
  const prId = indentRow?.source_pr_id ?? null;

  if (prNo) {
    el.textContent = `Source PR: ${prNo}`;
    el.title = `Source PR ID: ${prId ?? "—"}`;
    setPillVariant(el, "pill-info");
    return;
  }

  if (prId) {
    el.textContent = `Source PR ID: ${prId}`;
    el.title = "Source PR number not loaded";
    setPillVariant(el, "pill-info");
    return;
  }

  el.textContent = "Source PR: —";
  el.title = "";
  setPillVariant(el, "pill-neutral");
}

function updateIndentDraftWorkflowControls(indent) {
  const group = qs("indentDraftWorkflowGroup");
  if (!group) return;
  const isDraft = indent?.status === "draft";
  // display:contents lets the four buttons share the toolbar row with delete/export
  group.style.display = isDraft ? "contents" : "none";

  const hasSourcePr = !!indent?.source_pr_id;
  const openPrBtn = qs("btnIndentOpenPr");
  const createRevBtn = qs("btnIndentCreatePrRevision");
  if (openPrBtn) openPrBtn.disabled = !hasSourcePr;
  if (createRevBtn) createRevBtn.disabled = !hasSourcePr;
}

function renderIndentModalHeader(indent) {
  qs("iLinesTitle").textContent = `Lines — ${indent.indent_number}`;
  qs("indentViewStatus").textContent = indent.status ?? "";
  setPillVariant(qs("indentViewStatus"), statusPillClass(indent.status));
  const metaParts = [];
  if (indent.indent_date) metaParts.push(`Indent date: ${indent.indent_date}`);
  if (indent.approved_date) metaParts.push(`Approved: ${indent.approved_date}`);
  if (indent.material_class_code)
    metaParts.push(`Class: ${displayMaterialClassCode(indent.material_class_code)}`);
  else if (indent.material_class_id)
    metaParts.push(`Class ID: ${indent.material_class_id}`);
  qs("indentViewMeta").textContent = metaParts.join(" · ");

  setIndentSourcePrBadge(indent);

  const hints = {
    draft: indent.source_pr_id
      ? "Draft — use PR revision and Resync for quantity corrections."
      : "Draft manual indent — add lines here, then Approve.",
    approved: "Approved — recommend/accept vendors, then issue to purchase.",
    issued:
      "Issued — fulfilment is in progress. Unselected lines can still be assigned vendors.",
    closed: "Closed — read-only.",
    cancelled: "Cancelled — read-only.",
  };
  let hint = hints[indent.status] ?? "";
  if (indent.source_pr_id && indent.status !== "closed" && indent.status !== "cancelled") {
    hint = `${hint} ${getIndentAddLinePrBlockedMessage()}`.trim();
  }
  qs("indentViewHint").textContent = hint;
  const deleteBtn = qs("btnIndentDeleteDraft");
  if (deleteBtn)
    deleteBtn.style.display = indent.status === "draft" ? "" : "none";
  updateIndentDraftWorkflowControls(indent);
  renderIndentLinesActions(indent);
  updateIndentVendorSelectAction();
}

async function openPrViewModalById(prId) {
  const id = Number(prId || 0);
  if (!id) {
    toast("No source PR linked to this indent.", "error");
    return;
  }
  let data;
  try {
    const rows = await rpcPecPrHeaders();
    data = rows.find((r) => Number(r.pr_id) === id) || null;
  } catch (error) {
    toast(`Unable to open PR: ${error?.message || "PR not found"}`, "error");
    return;
  }
  if (!data) {
    toast("Unable to open PR: PR not found", "error");
    return;
  }
  openPrViewModal(data);
}

async function createIndentPrRevision() {
  if (!canPerformEditAction("Create PR revision")) return;
  const indent = state.selectedIndent;
  if (!indent) {
    toast("Select an indent first.", "error");
    return;
  }
  if (!indent.source_pr_id) {
    toast("This indent has no source PR. Set Source PR first.", "error");
    return;
  }
  if (indent.status !== "draft") {
    toast("PR revision can be created only for draft indents.", "error");
    return;
  }

  const { data, error } = await supabase.rpc(
    "proc_pr_create_revision_from_active",
    {
      p_pr_id: indent.source_pr_id,
      p_notes: `Revision for indent ${indent.indent_number}`,
    },
  );
  if (error) {
    toast(pecWriterErrorText("Create revision failed", error), "error");
    return;
  }

  const newPrId = extractRpcId(data);
  if (!newPrId) {
    toast("Revision created, but returned PR id was not found.", "error");
    return;
  }

  await openPrViewModalById(newPrId);
  toast(
    "Revision PR created (Draft). Edit & Activate it, then set as source PR and resync.",
    "success",
  );
}

async function openIndentSourcePrModal() {
  if (!canPerformEditAction("Set source PR")) return;
  const indent = state.selectedIndent;
  if (!indent) {
    toast("Select an indent first.", "error");
    return;
  }
  const pick = qs("indentSourcePrPick");
  const hint = qs("indentSourcePrModalHint");
  const backdrop = qs("indentSourcePrModalBackdrop");
  if (!pick || !backdrop) return;

  pick.innerHTML = "";
  if (hint) hint.textContent = `Indent: ${indent.indent_number}`;

  let currentSource = null;
  let recent = [];
  try {
    const headers = await rpcPecPrHeaders();
    if (indent.source_pr_id) {
      currentSource =
        headers.find((r) => Number(r.pr_id) === Number(indent.source_pr_id)) ||
        null;
    }
    recent = [...headers]
      .sort((a, b) => compareNumDesc(a.pr_id, b.pr_id))
      .slice(0, 80);
  } catch (error) {
    toast(`Failed to load PR list: ${pecErrText(error)}`, "error");
    return;
  }

  const basePrNo = currentSource?.pr_number
    ? currentSource.pr_number.replace(/\/REV\d+$/i, "")
    : "";
  const all = recent || [];
  const prioritized = [];
  const pushUnique = (row) => {
    if (!row || prioritized.some((x) => x.pr_id === row.pr_id)) return;
    prioritized.push(row);
  };

  pushUnique(currentSource);
  all
    .filter((r) => {
      if (!basePrNo) return false;
      const no = String(r.pr_number || "");
      return no === basePrNo || no.startsWith(`${basePrNo}/REV`);
    })
    .forEach(pushUnique);
  all
    .filter((r) => r.material_class_id === indent.material_class_id)
    .forEach(pushUnique);

  const rows = prioritized.slice(0, 30);
  rows.forEach((pr) => {
    const opt = document.createElement("option");
    opt.value = String(pr.pr_id);
    opt.dataset.status = String(pr.status || "");
    const stamp = pr.effective_from_date ? ` | ${pr.effective_from_date}` : "";
    const marker = pr.pr_id === indent.source_pr_id ? " [Current]" : "";
    opt.textContent = `${pr.pr_number} (${pr.status || "-"})${stamp}${marker}`;
    pick.appendChild(opt);
  });

  if (!rows.length) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "No PRs available";
    pick.appendChild(opt);
  }

  if (indent.source_pr_id) pick.value = String(indent.source_pr_id);
  backdrop.classList.add("show");
  backdrop.setAttribute("aria-hidden", "false");
  requestAnimationFrame(() => qs("indentSourcePrPick")?.focus());
}

function closeIndentSourcePrModal() {
  const bd = qs("indentSourcePrModalBackdrop");
  if (!bd) return;
  hideModalBackdrop(bd, [qs("btnIndentSetSourcePr"), qs("iSearch")]);
}

async function confirmIndentSourcePr() {
  if (!canPerformEditAction("Set source PR")) return;
  const indent = state.selectedIndent;
  if (!indent) {
    toast("Select an indent first.", "error");
    return;
  }
  const pick = qs("indentSourcePrPick");
  const selectedOpt = pick?.options?.[pick.selectedIndex];
  const selectedId = Number(pick?.value || 0);
  if (!selectedId) {
    toast("Select an active PR.", "error");
    return;
  }
  if ((selectedOpt?.dataset?.status || "").toLowerCase() !== "active") {
    toast("Only ACTIVE PR can be set as source.", "error");
    return;
  }

  const { error } = await supabase.rpc("proc_indent_set_source_pr", {
    p_indent_id: indent.indent_id,
    p_pr_id: selectedId,
    p_note: "source switched for resync",
  });
  if (error) {
    toast(pecWriterErrorText("Set source PR failed", error), "error");
    return;
  }

  closeIndentSourcePrModal();
  await loadIndents();
  const fresh = state.indentsRows.find(
    (r) => r.indent_id === state.selectedIndent.indent_id,
  );
  if (fresh) {
    state.selectedIndent = fresh;
    setIndentSourcePrBadge(fresh);
    renderIndentModalHeader(fresh);
  }
  await loadIndentLines(state.selectedIndent.indent_id);
  toast("Source PR updated.", "success");
}

/**
 * Read-only SAFE/RESET collision preview (server contract:
 * proc_indent_resync_collision_preview). Advisory only: the resync writer remains
 * the sole authority, and the server enforces PEC View permission. Nothing is
 * fabricated when the contract is unavailable.
 */
const resyncPreviewState = { token: 0, status: "idle", data: null };

function isSafeResyncCollisionError(error) {
  const msg = String(error?.message || "").toLowerCase();
  return (
    /safe resync manual\/pr quantity or reason collision/.test(msg) ||
    (String(error?.code || "") === "23514" && /collision/.test(msg))
  );
}

function resyncPreviewUnavailable(error) {
  const code = String(error?.code || "");
  const msg = String(error?.message || "").toLowerCase();
  return (
    code === "PGRST202" ||
    code === "42883" ||
    Number(error?.status) === 404 ||
    /could not find the function|does not exist/.test(msg)
  );
}

function updateIndentResyncConfirmState() {
  const bd = qs("indentResyncModalBackdrop");
  const btn = qs("btnIndentResyncConfirm");
  if (!bd || !btn) return;
  const full = bd.dataset.mode === "full";
  const ack = qs("indentResyncResetAck");
  const preview = resyncPreviewState;
  let reason = "";
  if (preview.status === "loading") reason = "Checking for conflicts…";
  else if (!full && preview.status === "ok" && preview.data?.blocked)
    reason = "Resolve the listed conflicts first, or choose Full (destructive reset).";
  else if (full && !ack?.checked) reason = "Tick the confirmation to enable the reset.";
  btn.disabled = Boolean(reason) || !canWriteModule();
  btn.textContent = full ? "Reset indent (destructive)" : "Resync";
  btn.classList.toggle("danger", full);
  btn.title = reason;
}

function renderIndentResyncPreview() {
  const box = qs("indentResyncPreview");
  const bd = qs("indentResyncModalBackdrop");
  const ackRow = qs("indentResyncResetAckRow");
  const ackText = qs("indentResyncResetAckText");
  if (!box || !bd) return;
  const full = bd.dataset.mode === "full";
  const { status, data } = resyncPreviewState;
  box.hidden = false;
  let html = "";
  if (status === "loading") {
    html = `<div class="muted">Checking the indent against its source PR…</div>`;
  } else if (status === "unavailable") {
    html = `<div class="muted">Conflict preview is not available on this server version. The server still checks every Resync and rejects conflicts without changing anything.</div>`;
  } else if (status === "denied") {
    html = `<div class="muted">You do not have permission to preview this indent.</div>`;
  } else if (status === "error") {
    html = `<div class="muted">Conflict preview could not be loaded. The server still checks every Resync.</div>`;
  } else if (status === "ok" && data && data.eligible === false) {
    const why = { not_draft: "Only draft indents can be resynced.", no_source_pr: "This indent has no source PR.", source_pr_not_active: "The source PR must be active." }[data.reason] || "This indent cannot be resynced.";
    html = `<div class="muted">${esc(why)}</div>`;
  } else if (status === "ok" && data) {
    const list = Array.isArray(data.collisions) ? data.collisions : [];
    if (list.length) {
      html += `<div class="pec-resync-note"><strong>${list.length} conflicting manual line${list.length === 1 ? "" : "s"}.</strong> ${full ? "Full reset ignores these and replaces every line." : "Safe resync will be rejected until each is resolved. Nothing is changed."}</div>`;
      html += `<div class="pec-resync-table-wrap"><table class="pec-resync-table"><thead><tr><th>Item</th><th>Indent</th><th>Source PR</th></tr></thead><tbody>`;
      for (const c of list) {
        html += `<tr><td>${itemNames.html(c.stock_item_id, c.item_name ?? `#${c.stock_item_id}`)} <span class="muted">${esc(c.uom_code ?? "")}</span></td>` +
          `<td class="${c.differs_qty ? "pec-diff" : ""}">${esc(fmtQty(c.indent_qty))}<br><span class="muted ${c.differs_reason ? "pec-diff" : ""}">${esc(c.indent_reason ?? "— no reason")}</span></td>` +
          `<td>${esc(fmtQty(c.pr_qty))}<br><span class="muted">${esc(c.pr_reason ?? "— no reason")}</span></td></tr>`;
      }
      html += `</tbody></table></div>`;
    } else {
      html += `<div class="muted">No conflicting manual lines. Safe resync updates PR-mapped lines and keeps independent manual lines.</div>`;
    }
    if (full) {
      html += `<div class="pec-resync-note pec-resync-destructive"><strong>Full reset deletes all ${esc(String(data.reset_consequence_delete_all_lines ?? "?"))} current line(s), including ${esc(String(data.reset_consequence_manual_lines_lost ?? "?"))} manual/unmapped line(s), and rebuilds the indent from the source PR. This cannot be undone.</strong></div>`;
    }
  }
  if (!html && full) {
    html = `<div class="pec-resync-note pec-resync-destructive"><strong>Full reset deletes every current line on this indent, including manual lines, and rebuilds it from the source PR. This cannot be undone.</strong></div>`;
  }
  box.innerHTML = html;
  if (ackRow) {
    ackRow.hidden = !full;
    if (ackText && full) {
      const n = status === "ok" && data?.eligible !== false ? data.reset_consequence_delete_all_lines : null;
      ackText.textContent = n != null
        ? `I understand all ${n} line(s) will be deleted and rebuilt from the source PR.`
        : "I understand every current line will be deleted and rebuilt from the source PR.";
    }
  }
  updateIndentResyncConfirmState();
}

async function loadIndentResyncPreview(indent) {
  const token = ++resyncPreviewState.token;
  resyncPreviewState.status = "loading";
  resyncPreviewState.data = null;
  renderIndentResyncPreview();
  if (!canAccessModule() || !indent) {
    resyncPreviewState.status = "denied";
    renderIndentResyncPreview();
    return;
  }
  let res;
  try {
    res = await supabase.rpc("proc_indent_resync_collision_preview", { p_indent_id: indent.indent_id });
  } catch (e) {
    res = { data: null, error: { message: String(e?.message || e) } };
  }
  if (token !== resyncPreviewState.token) return; // modal closed / indent changed
  if (res.error) {
    resyncPreviewState.status = resyncPreviewUnavailable(res.error)
      ? "unavailable"
      : /permission denied|not authori[sz]ed|access denied/i.test(String(res.error.message || "")) ? "denied" : "error";
  } else if (res.data && typeof res.data === "object" && !Array.isArray(res.data) && "eligible" in res.data) {
    resyncPreviewState.status = "ok";
    resyncPreviewState.data = res.data;
  } else {
    resyncPreviewState.status = "unavailable"; // never invent preview data
  }
  renderIndentResyncPreview();
}

function openIndentResyncModal(mode) {
  if (!canPerformEditAction("Resync indent")) return;
  const indent = state.selectedIndent;
  if (!indent) {
    toast("Select an indent first.", "error");
    return;
  }
  const normalized = mode === "full" ? "full" : "safe";
  const bd = qs("indentResyncModalBackdrop");
  const text = qs("indentResyncModeText");
  bd.dataset.mode = normalized;
  const ack = qs("indentResyncResetAck");
  if (ack) ack.checked = false;
  const conflict = qs("indentResyncConflict");
  if (conflict) { conflict.hidden = true; conflict.textContent = ""; }
  if (text) {
    text.textContent =
      normalized === "full"
        ? "Full (destructive): every indent line is deleted and rebuilt from the source PR. Manual lines you added are removed."
        : "Safe: lines mapped to the source PR are synced to its final quantities. Manual lines you added are kept; one that clashes with a PR line is never overwritten silently.";
  }
  bd.classList.add("show");
  bd.setAttribute("aria-hidden", "false");
  loadIndentResyncPreview(indent);
}

function closeIndentResyncModal() {
  const bd = qs("indentResyncModalBackdrop");
  if (!bd) return;
  resyncPreviewState.token++; // discard any in-flight preview
  hideModalBackdrop(bd, [qs("btnIndentResyncSafe"), qs("iSearch")]);
}

async function confirmIndentResync() {
  if (!canPerformEditAction("Resync indent")) return;
  const indent = state.selectedIndent;
  const bd = qs("indentResyncModalBackdrop");
  if (!indent || !bd) {
    toast("Select an indent first.", "error");
    return;
  }
  const mode = bd.dataset.mode === "full" ? "reset" : "safe";
  const isFull = mode === "reset";
  // Full reset is destructive: never proceed without the explicit acknowledgement.
  if (isFull && !qs("indentResyncResetAck")?.checked) {
    toast("Confirm the destructive reset first.", "error");
    return;
  }
  const uiModeLabel = isFull ? "Full" : "Safe";

  const { error } = await supabase.rpc("proc_indent_resync_from_pr", {
    p_indent_id: indent.indent_id,
    p_mode: mode,
  });
  if (error) {
    if (!isFull && isSafeResyncCollisionError(error)) {
      const conflict = qs("indentResyncConflict");
      if (conflict) {
        conflict.hidden = false;
        conflict.textContent = mapPecServerGuardMessage(error);
      }
      toast("Safe resync blocked — nothing was changed.", "error");
      loadIndentResyncPreview(indent); // refresh the conflict list
      return;
    }
    toast(pecWriterErrorText("Resync failed", error), "error");
    return;
  }

  closeIndentResyncModal();
  await loadIndents();
  const fresh = state.indentsRows.find(
    (r) => r.indent_id === state.selectedIndent.indent_id,
  );
  if (fresh) {
    state.selectedIndent = fresh;
    setIndentSourcePrBadge(fresh);
    renderIndentModalHeader(fresh);
  }
  await loadIndentLines(state.selectedIndent.indent_id);
  toast(`Indent resynced (${uiModeLabel}).`, "success");
}

function openIndentViewModal(row) {
  state.selectedIndent = row;
  state.currentIndentId = row?.indent_id ?? null;
  state.selectedIndentLine = null;
  state.indentLinesRows = [];
  updateExportButtonStates();
  renderIndentModalHeader(row);
  updateIndentVendorSelectAction();
  state.pendingLineRefresh = null;
  setIndentLinesRefreshWarning(false);
  setIndentSourcePrBadge(row);
  const btnEditQty = qs("iBtnEditLineQty");
  if (btnEditQty) btnEditQty.disabled = true;
  qs("iLinesEmpty").style.display = "";
  qs("iLinesEmpty").textContent = "Loading lines…";
  qs("iLinesTable").style.display = "none";
  qs("iLinesTbody").innerHTML = "";
  const backdrop = qs("indentViewModalBackdrop");
  backdrop.classList.add("show");
  backdrop.setAttribute("aria-hidden", "false");
  requestAnimationFrame(() => qs("btnIndentViewClose")?.focus());
  loadIndentLines(row.indent_id);
}

function closeIndentViewModal() {
  closeProcurementFilterDrawer(qs("iLineFilterDrawer"));
  state.currentIndentId = null;
  hideModalBackdrop(qs("indentViewModalBackdrop"), [qs("iSearch")]);
  closeAllExportMenus();
  // Opened from Purchase Allocations? Return there (filters, mode, date and scroll preserved).
  purchaseAllocationsLens?.onIndentViewClosed();
}

function openVendorAcceptModeModal(indentArg) {
  if (!canPerformEditAction("Recommend and accept vendors")) return;
  const indent = indentArg || state.selectedIndent;

  if (!indent?.indent_id) {
    toast("Select an indent first.", "error");
    return;
  }

  if (!["approved", "issued"].includes(indent.status)) {
    toast(
      "Vendor recommendation is available only for approved or issued indents.",
      "error",
    );
    return;
  }

  const backdrop = qs("vendorAcceptModeModalBackdrop");
  if (!backdrop) return;

  backdrop.dataset.indentId = String(indent.indent_id);
  qs("vendorAcceptModeItem").textContent = formatIndentContextRef(indent.indent_number);

  const defaultMode = backdrop.querySelector(
    'input[name="vendorAcceptMode"][value="false"]',
  );
  if (defaultMode) defaultMode.checked = true;

  backdrop.classList.add("show");
  backdrop.setAttribute("aria-hidden", "false");
  requestAnimationFrame(() => defaultMode?.focus());
}

/** Subdued dialog context, e.g. "Indent #161" (numeric numbers) or "Indent IND-26-103". */
function formatIndentContextRef(indentNumber) {
  const n = String(indentNumber ?? "").trim();
  if (!n) return "";
  return /^\d+$/.test(n) ? `Indent #${n}` : `Indent ${n}`;
}

function closeVendorAcceptModeModal() {
  hideModalBackdrop(qs("vendorAcceptModeModalBackdrop"), [
    qs("btnIndentRecommendAcceptVendors"),
    qs("iSearch"),
  ]);
}

async function confirmVendorAcceptMode() {
  if (!canPerformEditAction("Recommend and accept vendors")) return;
  const backdrop = qs("vendorAcceptModeModalBackdrop");
  const indentId = Number(backdrop?.dataset.indentId || 0);
  const clearSelectedInactive =
    backdrop?.querySelector('input[name="vendorAcceptMode"]:checked')?.value ===
    "true";

  if (!indentId) {
    toast("Select an indent first.", "error");
    return;
  }

  const indent =
    state.indentsRows?.find((r) => Number(r.indent_id) === indentId) ||
    state.selectedIndent;

  closeVendorAcceptModeModal();
  await recommendAndAcceptVendorsForIndent(indent, { clearSelectedInactive });
}

async function recommendAndAcceptVendorsForIndent(indentArg, options = null) {
  const indent = indentArg || state.selectedIndent;

  if (!options || typeof options.clearSelectedInactive !== "boolean") {
    if (!canPerformEditAction("Recommend and accept vendors")) return;
    openVendorAcceptModeModal(indent);
    return;
  }

  if (!canPerformEditAction("Recommend and accept vendors")) return;

  if (!indent?.indent_id) {
    toast("Select an indent first.", "error");
    return;
  }

  if (!["approved", "issued"].includes(indent.status)) {
    toast(
      "Vendor recommendation is available only for approved or issued indents.",
      "error",
    );
    return;
  }

  const clearSelectedInactive = options.clearSelectedInactive;

  const btn = qs("btnIndentRecommendAcceptVendors");

  try {
    if (btn) {
      btn.disabled = true;
    }
    setModalProcessing(
      "indentViewModalBackdrop",
      true,
      "Recommending and accepting vendors…",
    );

    let totalRecommended = 0;
    let totalAccepted = 0;
    let totalStaleCleared = 0;
    let totalInactiveSelectionsCleared = 0;
    let remainingUnselected = null;
    let batchesRun = 0;

    const batchSize = 25;
    const maxBatches = 20;

    for (let i = 0; i < maxBatches; i += 1) {
      batchesRun += 1;
      setModalProcessing(
        "indentViewModalBackdrop",
        true,
        `Processing batch ${batchesRun}…`,
      );

      const { data, error } = await supabase.rpc(
        "proc_indent_recommend_and_accept_vendors_step",
        {
          p_indent_id: indent.indent_id,
          p_limit: batchSize,
          p_reason: clearSelectedInactive
            ? "Recommended and accepted after clearing inactive selected vendors from indent modal"
            : "Recommended and accepted system L1 vendor from indent modal",
          p_clear_selected_inactive: clearSelectedInactive,
        },
      );

      if (error) throw error;

      const row = Array.isArray(data) ? data[0] : data;

      const candidateBatch = Number(row?.candidate_batch_count || 0);
      const recommended = Number(row?.recommended_count || 0);
      const accepted = Number(row?.accepted_count || 0);
      const staleCleared = Number(row?.stale_recommendations_cleared || 0);
      const inactiveSelectionsCleared = Number(
        row?.inactive_selections_cleared || 0,
      );
      remainingUnselected = Number(row?.remaining_open_unselected_count || 0);

      totalRecommended += recommended;
      totalAccepted += accepted;
      totalStaleCleared += staleCleared;
      totalInactiveSelectionsCleared += inactiveSelectionsCleared;

      if (remainingUnselected <= 0) break;
      if (
        candidateBatch === 0 &&
        accepted === 0 &&
        staleCleared === 0 &&
        inactiveSelectionsCleared === 0
      ) {
        break;
      }

      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    toast(
      `Vendor action completed. Accepted: ${totalAccepted}. ` +
        `Recommended: ${totalRecommended}. ` +
        `Inactive recommendations cleared: ${totalStaleCleared}. ` +
        `Inactive selected vendors cleared: ${totalInactiveSelectionsCleared}. ` +
        `Remaining unselected: ${remainingUnselected ?? "—"}.`,
      "success",
    );

    await loadIndents();

    const updated = state.indentsRows?.find(
      (r) => Number(r.indent_id) === Number(indent.indent_id),
    );

    if (updated) {
      state.selectedIndent = updated;
      renderIndentModalHeader(updated);
    }

    await loadIndentLines(indent.indent_id);

    if (typeof loadActionQueue === "function") {
      await loadActionQueue();
    }

    if (typeof reloadVendorBuylist === "function") {
      await reloadVendorBuylist();
    }
  } catch (e) {
    console.error("Recommend & accept vendors failed", e);
    toast(`Recommend & accept vendors failed: ${e.message || e}`, "error");
  } finally {
    setModalProcessing("indentViewModalBackdrop", false);

    if (btn) {
      btn.disabled = false;
    }
  }
}

function renderIndentLinesActions(indent) {
  // show/hide action buttons in the static iLinesActions toolbar
  const container = qs("iLinesActions");
  if (!container) return;
  // Remove old dynamic buttons (legacy), keep the static ones
  container
    .querySelectorAll("button.dynamic-action")
    .forEach((b) => b.remove());

  const btnAddLine = qs("iBtnAddLine");
  const btnEditQty = qs("iBtnEditLineQty");
  const isDraft = indent?.status === "draft";
  const canAdd = canAddIndentLine(indent);
  const isPrLinked = !!indent?.source_pr_id;
  const blockedMsg = getIndentAddLinePrBlockedMessage();

  if (btnAddLine) {
    if (canAdd) {
      btnAddLine.style.display = "";
      btnAddLine.disabled = false;
      btnAddLine.title = "Add Line";
      btnAddLine.setAttribute("aria-label", "Add Line");
    } else if (isPrLinked && isDraft) {
      btnAddLine.style.display = "";
      btnAddLine.disabled = true;
      btnAddLine.title = blockedMsg;
      btnAddLine.setAttribute("aria-label", blockedMsg);
    } else {
      btnAddLine.style.display = "none";
      btnAddLine.disabled = false;
      btnAddLine.title = "Add Line";
      btnAddLine.setAttribute("aria-label", "Add Line");
    }
  }

  if (btnEditQty) {
    btnEditQty.style.display = isDraft ? "none" : "";
    btnEditQty.disabled = !state.selectedIndentLine || isDraft;
  }

  // Status action buttons (approve / issue / close) — rendered dynamically
  // Remove previously injected status buttons
  container.querySelectorAll("button.status-action").forEach((b) => b.remove());
  container
    .querySelectorAll("button.vendor-bulk-action")
    .forEach((b) => b.remove());

  const makeIcon = (label, act, iconName, variant = "primary", id = "") => {
    const b = document.createElement("button");
    b.type = "button";
    b.classList.add("icon-btn", variant, "status-action");
    if (id) b.id = id;
    b.setAttribute("title", label);
    b.setAttribute("aria-label", label);
    b.innerHTML = svgIcon(iconName);
    b.addEventListener("click", () => openIndentActionModal(indent, act));
    markEditAction(b);
    container.appendChild(b);
  };
  const makeVendorBulkButton = () => {
    const b = document.createElement("button");
    b.type = "button";
    b.id = "btnIndentRecommendAcceptVendors";
    b.classList.add("icon-btn", "primary", "vendor-bulk-action");
    b.title = "Recommend & Accept Vendors";
    b.setAttribute(
      "aria-label",
      "Recommend and accept vendors for this indent",
    );

    b.innerHTML = `
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" stroke-width="2" stroke-linecap="round"
        stroke-linejoin="round" aria-hidden="true">
        <path d="M20 6 9 17l-5-5"></path>
      </svg>
    `;

    b.addEventListener("click", () =>
      recommendAndAcceptVendorsForIndent(indent),
    );
    markEditAction(b);
    container.appendChild(b);
  };

  const s = indent.status;
  if (s === "approved" || s === "issued") {
    makeVendorBulkButton();
  }
  if (s === "draft") makeIcon("Approve", "approve", "check", "primary");
  if (s === "approved") {
    makeIcon(
      "Issue to Purchase (mark as issued)",
      "issue",
      "send",
      "primary",
      "btnIndentIssue",
    );
  }
  if (s === "approved" || s === "issued") {
    makeIcon(
      "Close Strict (only if fully satisfied)",
      "close_strict",
      "lockCheck",
      "primary",
      "btnIndentCloseStrict",
    );
    makeIcon(
      "Close with Override (force close with reason)",
      "close_override",
      "alertTriangle",
      "danger",
      "btnIndentCloseOverride",
    );
  }
  applyPermissionUi();
}

function canonicalIndentLineSortNo(value) {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === "string") {
    const text = value.trim();
    if (!/^[1-9]\d*$/.test(text)) return null;
    const numeric = Number(text);
    if (!Number.isSafeInteger(numeric) || numeric <= 0 || String(numeric) !== text) {
      return null;
    }
    return numeric;
  }
  return null;
}

function formatIndentLineSortLabel(sortNo) {
  const serial = canonicalIndentLineSortNo(sortNo);
  return serial == null ? "unavailable" : String(serial);
}

function formatIndentWithSerial(indentNumber, sortNo) {
  const indentText = String(indentNumber ?? "").trim();
  const indent = indentText || "-";
  return `${indent} (${formatIndentLineSortLabel(sortNo)})`;
}

function createIndentLineRow(row) {
  const tr = document.createElement("tr");
  tr.style.cursor = "pointer";
  if (state.selectedIndentLine?.indent_line_id === row.indent_line_id) {
    tr.style.background = "rgba(10,100,200,.06)";
  }
  const recVendor = esc(row.recommended_vendor_name ?? "-");
  const recRate =
    row.recommended_rate != null ? fmt(row.recommended_rate) : "-";
  const selVendor = esc(row.selected_vendor_name ?? "-");
  const selRate = row.selected_rate != null ? fmt(row.selected_rate) : "-";
  const resolvedVendor = row.resolved_vendor_name
    ? esc(row.resolved_vendor_name)
    : "&mdash;";
  const resolvedRate =
    row.resolved_rate != null ? fmt(row.resolved_rate) : "&mdash;";
  tr.innerHTML = `
      <td style="text-align:center">${esc(formatIndentLineSortLabel(row.indent_line_sort_no))}</td>
      <td>${itemNames.html(row.stock_item_id, row.stock_item_name)}</td>
      <td>${esc(displayMaterialClassCode(row.material_class_code ?? ""))}</td>
      <td>${esc(row.uom_code ?? "")}</td>
      <td>${fmt(row.requested_qty)}</td>
      <td>${fmt(row.allocated_qty)}</td>
      <td>${fmt(row.remaining_qty)}</td>
      <td>${resolvedVendor}</td>
      <td>${resolvedRate}</td>
      <td>${recVendor}</td>
      <td>${recRate}</td>
      <td>${selVendor}</td>
      <td>${selRate}</td>
    `;
  const selectThisLine = () => {
    state.selectedIndentLine = row;
    const btnEditQty = qs("iBtnEditLineQty");
    if (btnEditQty)
      btnEditQty.disabled = state.selectedIndent?.status === "draft";
    tr.parentElement
      ?.querySelectorAll("tr")
      .forEach((r) => {
        r.style.background = "";
        r.removeAttribute("aria-selected");
      });
    tr.style.background = "rgba(10,100,200,.06)";
    tr.setAttribute("aria-selected", "true");
    updateIndentVendorSelectAction();
  };
  tr.tabIndex = 0;
  if (state.selectedIndentLine?.indent_line_id === row.indent_line_id) {
    tr.setAttribute("aria-selected", "true");
  }
  tr.addEventListener("click", selectThisLine);
  tr.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    selectThisLine();
  });
  return tr;
}

function renderIndentLines(rows) {
  const empty = qs("iLinesEmpty");
  const table = qs("iLinesTable");
  const tbody = qs("iLinesTbody");
  tbody.innerHTML = "";
  if (!rows.length) {
    empty.style.display = "";
    empty.textContent = "No lines for this indent.";
    table.style.display = "none";
    return;
  }
  empty.style.display = "none";
  table.style.display = "";
  rows.forEach((row) => {
    tbody.appendChild(createIndentLineRow(row));
  });
}

const indentLinesFooter = createFeedFooter({
  scrollId: "iLinesScroll",
  onMore: () => {
    const total = iLineFilteredRows.length;
    if (!total || iLineVisibleCount >= total) return;
    iLineVisibleCount = Math.min(iLineVisibleCount + iLinePageSize, total);
    renderIndentLinesInfinite({ appendOnly: true });
  },
  onRetry: () => {},
});

function updateIndentLinesCountUi(total) {
  const shown = total ? Math.min(iLineVisibleCount, total) : 0;
  indentLinesFooter.paint({ loaded: shown, total, loading: false, error: null, ended: shown >= total, capped: false, loadedOnce: total > 0 });
}

function resetIndentLinesInfiniteScroll(resetScrollTop = true) {
  iLineVisibleCount = Math.max(0, iLinePageSize);
  if (!resetScrollTop) return;
  const scroller = qs("iLinesScroll");
  if (scroller) scroller.scrollTop = 0;
}

function renderIndentLinesInfinite(options = {}) {
  const { appendOnly = false } = options;
  const empty = qs("iLinesEmpty");
  const table = qs("iLinesTable");
  const tbody = qs("iLinesTbody");
  const total = iLineFilteredRows.length;
  if (iLineVisibleCount <= 0) {
    iLineVisibleCount = Math.max(0, iLinePageSize);
  }
  const shown = total ? Math.min(iLineVisibleCount, total) : 0;
  const rows = shown ? iLineFilteredRows.slice(0, shown) : [];

  if (!total) {
    empty.style.display = "";
    empty.textContent = state.indentLinesRows.length
      ? "No matching lines."
      : "No lines for this indent.";
    table.style.display = "none";
    tbody.innerHTML = "";
    updateIndentLinesCountUi(0);
    return;
  }

  empty.style.display = "none";
  table.style.display = "";

  const shouldAppend =
    appendOnly &&
    tbody.children.length > 0 &&
    tbody.children.length < rows.length;
  if (!shouldAppend) {
    renderIndentLines(rows);
  } else {
    const startAt = tbody.children.length;
    rows.slice(startAt).forEach((row) => {
      tbody.appendChild(createIndentLineRow(row));
    });
  }

  updateIndentLinesCountUi(total);
}

function maybeLoadMoreIndentLines() {
  const scroller = qs("iLinesScroll");
  if (!scroller) return;
  const total = iLineFilteredRows.length;
  if (!total || iLineVisibleCount >= total) return;
  const nearBottom =
    scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 80;
  if (!nearBottom) return;
  iLineVisibleCount = Math.min(iLineVisibleCount + iLinePageSize, total);
  renderIndentLinesInfinite({ appendOnly: true });
}

function syncIndentLineFilterBadge() {
  const badge = qs("iLineFilterBadge");
  const btn = qs("iLineFilterBtn");
  if (badge) {
    badge.style.display = iLineFilter && iLineFilter !== "all" ? "" : "none";
  }
  if (btn) {
    btn.classList.toggle("pec-filter-btn--active", iLineFilter !== "all");
  }
}

function applyIndentLineFiltersAndRender() {
  const all = state.indentLinesRows || [];
  let rows = all;

  if (iLineQuery) {
    rows = rows.filter((r) => {
      const hay = [
        r.stock_item_name,
        itemNames.aliasText(r.stock_item_id),
        r.stock_item_code,
        r.source_stock_item_code,
        r.code,
        r.uom_code,
        r.material_class_code,
        canonicalMaterialClassCode(r.material_class_code),
        r.material_class_label,
        canonicalMaterialClassText(r.material_class_label),
        r.source_category_label,
        r.source_subcategory_label,
        String(r.stock_item_id ?? ""),
        String(r.uom_id ?? ""),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(iLineQuery);
    });
  }

  if (iLineFilter === "remaining_only") {
    rows = rows.filter((r) => Number(r.remaining_qty || 0) > 0);
  } else if (iLineFilter === "allocated_only") {
    rows = rows.filter((r) => Number(r.allocated_qty || 0) > 0);
  } else if (iLineFilter === "zero_requested") {
    rows = rows.filter((r) => Number(r.requested_qty || 0) === 0);
  }
  iLineFilteredRows = rows;
  resetIndentLinesInfiniteScroll(true);
  renderIndentLinesInfinite();
}

let indentLinesLoadSeq = 0;

async function loadIndentLines(
  indentId,
  { preserveView = false, selectLineId = null } = {},
) {
  const loadSeq = ++indentLinesLoadSeq;
  const prevVisible = iLineVisibleCount;
  const prevScroll = qs("iLinesScroll")?.scrollTop || 0;
  setLoading(true);
  let data;
  try {
    data = await rpcPecIndentLines(indentId);
    data = [...data].sort((a, b) => {
      const bySort = compareNumAsc(a.indent_line_sort_no, b.indent_line_sort_no);
      if (bySort !== 0) return bySort;
      return compareNumAsc(a.indent_line_id, b.indent_line_id);
    });
  } catch (error) {
    // A superseded load must neither clear the newer load's indicator nor
    // report a failure for a view the operator has already left.
    if (loadSeq !== indentLinesLoadSeq) return true;
    setLoading(false);
    toast(`Failed to load indent lines: ${pecErrText(error)}`, "error");
    return false;
  }
  if (loadSeq !== indentLinesLoadSeq) return true;
  setLoading(false);
  // Another indent opened meanwhile owns the UI.
  if (state.currentIndentId !== indentId) {
    return true;
  }
  setIndentLinesRefreshWarning(false);
  state.indentLinesRows = data || [];
  const loadedIndentLines = state.indentLinesRows;
  refilterWhenAliasesArrive(loadedIndentLines, () => {
    if (iLineQuery && state.indentLinesRows === loadedIndentLines) applyIndentLineFiltersAndRender();
  });
  if (selectLineId != null) {
    state.selectedIndentLine =
      state.indentLinesRows.find(
        (r) => Number(r.indent_line_id) === Number(selectLineId),
      ) || null;
  }
  if (preserveView) {
    applyIndentLineFiltersAndRender();
    iLineVisibleCount = Math.min(
      Math.max(prevVisible, iLinePageSize),
      iLineFilteredRows.length,
    );
    renderIndentLinesInfinite();
    const scroller = qs("iLinesScroll");
    if (scroller) scroller.scrollTop = prevScroll;
    updateIndentVendorSelectAction();
    updateExportButtonStates();
    return true;
  }
  iLineQuery = "";
  iLineFilter = "all";
  iLineVisibleCount = 0;
  iLineFilteredRows = [];
  const searchInput = qs("iLineSearch");
  const searchClear = qs("iLineSearchClear");
  const filterSelect = qs("iLineFilterSelect");
  const filterDrawer = qs("iLineFilterDrawer");
  const filterBtn = qs("iLineFilterBtn");
  if (searchInput) searchInput.value = "";
  if (searchClear) searchClear.style.display = "none";
  if (filterSelect) filterSelect.value = "all";
  if (filterDrawer) filterDrawer.classList.remove("open");
  if (filterBtn) filterBtn.setAttribute("aria-expanded", "false");
  syncIndentLineFilterBadge();
  applyIndentLineFiltersAndRender();
  updateIndentVendorSelectAction();
  updateExportButtonStates();
  return true;
}

// PEC-ERP-C1: show a separate "Indent Date" column only when the governed read
// contract (proc_pec_indent_headers) actually supplies `indent_date`. No value
// is ever inferred from approved_date or any other field.
function indentRowsProvideIndentDate(rows) {
  return (rows || []).some(
    (r) => r && Object.prototype.hasOwnProperty.call(r, "indent_date"),
  );
}

function renderIndents() {
  const tbody = qs("iTbody");
  tbody.innerHTML = "";
  const showIndentDate = indentRowsProvideIndentDate(state.indentsRows);
  const dateTh = qs("iThIndentDate");
  if (dateTh) dateTh.hidden = !showIndentDate;
  const indentColCount = showIndentDate ? 7 : 6;
  if (!state.indentsRows.length) {
    const failed = indentsFeed.state.error;
    if (failed) renderFeedErrorState(tbody, indentColCount, "Indents", failed, () => indentsFeed.retry());
    else renderTableStateRow(tbody, indentColCount, "empty", "No indents match the current filters.", "Clear the search or filters to see all indents.");
  }
  for (const row of state.indentsRows) {
    const tr = document.createElement("tr");
    tr.style.cursor = "pointer";
    if (state.selectedIndent?.indent_id === row.indent_id) {
      tr.style.background = "rgba(10,100,200,.06)";
    }
    tr.innerHTML = `
      <td>${esc(String(row.indent_id ?? ""))}</td>
      <td>${esc(row.indent_number ?? "")}</td>
      ${showIndentDate ? `<td class="pec-date-cell">${esc(row.indent_date ?? "")}</td>` : ""}
      <td class="pec-date-cell">${esc(row.approved_date ?? "")}</td>
      <td><span class="pill ${statusPillClass(row.status)}">${esc(row.status ?? "")}</span></td>
      <td>${esc(displayMaterialClassCode(row.material_class_code ?? ""))}</td>
      <td>${fmt(row.line_count ?? "")}</td>
    `;
    tr.addEventListener("click", () => {
      openIndentViewModal(row);
      renderIndents();
    });
    tbody.appendChild(tr);
  }
  const total = Number.isFinite(state.indentsTotal) ? state.indentsTotal : state.indentsRows.length;
  qs("iMeta").textContent = `${total} indent${total !== 1 ? "s" : ""}`;
  updateTabCount("tabCountIndents", total);
  updateExportButtonStates();
}

const indentsFeed = createFeed({
  name: "indents",
  scrollId: "iScroll",
  pageSize: () => state.pageSize,
  snapshotParams: () => ({
    status: qs("iStatus").value,
    classId: qs("iClass").value,
    q: (qs("iSearch").value || "").trim(),
  }),
  fetchPage: ({ params, limit, offset, signal }) =>
    rpcPecIndentHeadersPaged({ ...params, limit, offset, signal }),
  keyOf: (r) => r.indent_id,
  onUpdate: (f) => {
    state.indentsRows = f.rows;
    state.indentsTotal = f.total;
    if (f.error && !f.rows.length) {
      toast(`Failed to load indents: ${pecErrText(f.error)}`, "error");
    }
    renderIndents();
  },
});

async function loadIndents() {
  setTabTableLoading("indents", true);
  try {
    await indentsFeed.reset();
  } finally {
    setTabTableLoading("indents", false);
  }
}

function openIndentActionModal(indent, action) {
  const actionLabels = {
    approve: "Approve indent",
    issue: "Issue indent",
    recommend_accept: "Recommend and accept vendors",
    close_strict: "Close indent",
    close_override: "Close indent with override",
  };
  if (!canPerformEditAction(actionLabels[action] || "This action")) return;
  const backdrop = qs("indentActionModalBackdrop");
  backdrop.classList.add("show");
  backdrop.setAttribute("aria-hidden", "false");
  const titles = {
    approve: "Approve Indent",
    issue: "Issue Indent",
    recommend_accept: "Recommend & Accept Vendors",
    close_strict: "Close Indent (Strict)",
    close_override: "Close Indent with Override",
  };
  const explain = {
    approve:
      "Confirming will mark this indent as approved with the selected approval date.",
    issue:
      "Confirming will mark this indent as issued and allow purchase fulfilment to proceed.",
    recommend_accept:
      "Confirming will open inactive vendor handling options before recommending and accepting available system L1 vendors for this indent.",
    close_strict:
      "Confirming will attempt strict close. This succeeds only when all lines are fully satisfied.",
    close_override:
      "Confirming will force-close this indent using your override reason and bypass strict completion checks.",
  };
  qs("indentActionTitle").textContent = titles[action] ?? "Confirm Action";
  qs("indentActionItem").textContent = formatIndentContextRef(indent.indent_number);
  qs("indentActionExplain").textContent =
    explain[action] ?? "Please review this action before confirming.";
  qs("indentApproveDateRow").style.display = action === "approve" ? "" : "none";
  qs("indentOverrideReasonRow").style.display =
    action === "close_override" ? "" : "none";
  if (action === "approve") {
    qs("indentApproveDate").value = new Date().toISOString().slice(0, 10);
  }
  qs("indentOverrideReason").value = "";
  backdrop.dataset.indentId = String(indent.indent_id);
  backdrop.dataset.action = action;
  const focusTarget =
    action === "approve"
      ? qs("indentApproveDate")
      : action === "close_override"
        ? qs("indentOverrideReason")
        : qs("btnIndentActionConfirm");
  requestAnimationFrame(() => focusTarget?.focus());
}

function closeIndentActionModal() {
  const backdrop = qs("indentActionModalBackdrop");
  hideModalBackdrop(backdrop, [qs("iSearch")]);
}

async function confirmIndentAction() {
  const backdrop = qs("indentActionModalBackdrop");
  const indentId = Number(backdrop.dataset.indentId);
  const action = backdrop.dataset.action;
  const actionLabels = {
    approve: "Approve indent",
    issue: "Issue indent",
    recommend_accept: "Recommend and accept vendors",
    close_strict: "Close indent",
    close_override: "Close indent with override",
  };
  if (!canPerformEditAction(actionLabels[action] || "This action")) return;
  let error;
  if (action === "approve") {
    const approvedDate = qs("indentApproveDate").value;
    if (!approvedDate) {
      toast("Approval date is required.", "error");
      return;
    }
    ({ error } = await supabase.rpc("proc_indent_set_status", {
      p_indent_id: indentId,
      p_status: "approved",
      p_approved_date: approvedDate,
    }));
  } else if (action === "issue") {
    ({ error } = await supabase.rpc("proc_indent_issue", {
      p_indent_id: indentId,
    }));
  } else if (action === "close_strict") {
    ({ error } = await supabase.rpc("proc_indent_close_strict", {
      p_indent_id: indentId,
    }));
  } else if (action === "close_override") {
    const reason = (qs("indentOverrideReason").value || "").trim();
    if (!reason) {
      toast("Override reason is required.", "error");
      return;
    }
    ({ error } = await supabase.rpc("proc_indent_close_with_override", {
      p_indent_id: indentId,
      p_reason: reason,
    }));
  } else if (action === "recommend_accept") {
    closeIndentActionModal();
    const indent =
      state.indentsRows.find((r) => Number(r.indent_id) === indentId) ||
      state.selectedIndent;
    await recommendAndAcceptVendorsForIndent(indent);
    return;
  }
  if (error) {
    toast(`Action failed: ${error.message}`, "error");
    return;
  }
  toast("Action completed.", "success");
  closeIndentActionModal();
  await loadIndents();
  if (state.selectedIndent?.indent_id === indentId) {
    // Refresh the selected indent data and update modal header
    const updated = state.indentsRows.find((r) => r.indent_id === indentId);
    if (updated) {
      state.selectedIndent = updated;
      renderIndentModalHeader(updated);
    }
    await loadIndentLines(indentId);
  }
}

function getSnapshotStageCount(statusRow, stageCode) {
  const stages = Array.isArray(statusRow?.stages) ? statusRow.stages : [];
  const stage = stages.find((s) => s.stage_code === stageCode);
  return stage?.row_count ?? null;
}

function formatStagedSnapshotRefreshToast(statusRow) {
  const vendorCount = getSnapshotStageCount(statusRow, "01_VENDOR_CANDIDATES");
  const balanceCount = getSnapshotStageCount(statusRow, "02_INDENT_BALANCES");
  const priorityCount = getSnapshotStageCount(statusRow, "03_PRIORITY_SNAPSHOT");

  const parts = [];

  if (vendorCount != null) {
    parts.push(
      `Vendor candidates: ${Number(vendorCount).toLocaleString("en-IN")}`,
    );
  }

  if (balanceCount != null) {
    parts.push(
      `Indent balances: ${Number(balanceCount).toLocaleString("en-IN")}`,
    );
  }

  if (priorityCount != null) {
    parts.push(`Priorities: ${Number(priorityCount).toLocaleString("en-IN")}`);
  }

  return parts.length
    ? `Procurement snapshots refreshed. ${parts.join(". ")}.`
    : "Procurement snapshots refreshed.";
}

async function getSnapshotRefreshStatus(runId) {
  const { data, error } = await supabase.rpc(
    "proc_get_snapshot_refresh_status",
    {
      p_run_id: runId,
    },
  );

  if (error) throw error;

  return Array.isArray(data) ? data[0] : data;
}

const SNAPSHOT_REFRESH_POLL_INTERVAL_MS = 15_000;
const SNAPSHOT_REFRESH_POLL_MAX_MS = 12 * 60 * 1_000;

function normalizeSnapshotRefreshStatus(statusRow) {
  return String(statusRow?.status || "")
    .trim()
    .toUpperCase();
}

/**
 * Status-only observation of a server-owned snapshot refresh run.
 * Does not call the stage processor — cron advances stages.
 * Throws only on status RPC/network failure.
 */
async function pollSnapshotRefreshUntilDone(
  runId,
  onStatus,
  initialStatusRow = null,
) {
  const startedAt = Date.now();
  let statusRow = initialStatusRow;

  const emit = (row) => {
    if (typeof onStatus === "function" && row) onStatus(row);
  };

  if (statusRow) {
    emit(statusRow);
    const initial = normalizeSnapshotRefreshStatus(statusRow);
    if (initial === "SUCCESS") {
      return { outcome: "SUCCESS", statusRow };
    }
    if (initial === "FAILED") {
      return { outcome: "FAILED", statusRow };
    }
  }

  while (Date.now() - startedAt < SNAPSHOT_REFRESH_POLL_MAX_MS) {
    await new Promise((resolve) =>
      setTimeout(resolve, SNAPSHOT_REFRESH_POLL_INTERVAL_MS),
    );

    statusRow = await getSnapshotRefreshStatus(runId);
    emit(statusRow);

    const status = normalizeSnapshotRefreshStatus(statusRow);
    if (status === "SUCCESS") {
      return { outcome: "SUCCESS", statusRow };
    }
    if (status === "FAILED") {
      return { outcome: "FAILED", statusRow };
    }
  }

  return {
    outcome: "CLIENT_POLL_BOUND",
    statusRow: statusRow || initialStatusRow || null,
  };
}

function showProcSnapshotRefreshOverlay() {
  const overlay = qs("procSnapshotRefreshOverlay");
  if (!overlay) return;
  overlay.hidden = false;
  overlay.classList.add("is-visible");
}

function hideProcSnapshotRefreshOverlay() {
  const overlay = qs("procSnapshotRefreshOverlay");
  if (!overlay) return;
  overlay.classList.remove("is-visible");
  overlay.hidden = true;
}

function renderProcSnapshotRefreshStages(statusRow) {
  const wrap = qs("procSnapshotRefreshStages");
  const msg = qs("procSnapshotRefreshMessage");
  if (!wrap) return;

  const stages = Array.isArray(statusRow?.stages) ? statusRow.stages : [];

  const fallbackStages = [
    {
      stage_code: "01_VENDOR_CANDIDATES",
      stage_label: "Refresh vendor candidate snapshot",
      status: "PENDING",
    },
    {
      stage_code: "02_INDENT_BALANCES",
      stage_label: "Refresh indent line balance snapshot",
      status: "PENDING",
    },
    {
      stage_code: "03_PRIORITY_SNAPSHOT",
      stage_label: "Refresh indent line priority snapshot",
      status: "PENDING",
    },
    {
      stage_code: "04_FINAL_STATUS_CHECK",
      stage_label: "Final snapshot status check",
      status: "PENDING",
    },
  ];

  const rows = stages.length ? stages : fallbackStages;

  wrap.innerHTML = rows
    .map((stage) => {
      const status = String(stage.status || "PENDING").toUpperCase();
      const count =
        stage.row_count == null
          ? ""
          : `${Number(stage.row_count).toLocaleString("en-IN")} rows`;

      const detail = count || stage.message || "";

      return `
        <div class="pec-refresh-stage" data-status="${esc(status)}">
          <div class="pec-refresh-stage-main">
            <span class="pec-refresh-stage-label">${esc(stage.stage_label || stage.stage_code || "")}</span>
            <span class="pec-refresh-stage-detail">${esc(detail)}</span>
          </div>
          <span class="pec-refresh-stage-pill">${esc(status)}</span>
        </div>
      `;
    })
    .join("");

  if (msg) {
    msg.textContent = statusRow?.message || "Refresh is running...";
  }
}

let snapshotRefreshResolve = null;

function closeSnapshotRefreshModal(result = false) {
  const backdrop = qs("snapshotRefreshModalBackdrop");
  if (!backdrop) return;
  hideModalBackdrop(backdrop, [qs("btnRefreshProcurementSnapshots")]);
  const resolve = snapshotRefreshResolve;
  snapshotRefreshResolve = null;
  if (typeof resolve === "function") resolve(result);
}

function confirmSnapshotRefresh() {
  const backdrop = qs("snapshotRefreshModalBackdrop");
  if (!backdrop) return Promise.resolve(false);

  backdrop.classList.add("show");
  backdrop.setAttribute("aria-hidden", "false");
  setTimeout(() => qs("btnSnapshotRefreshConfirm")?.focus(), 0);

  return new Promise((resolve) => {
    snapshotRefreshResolve = resolve;
  });
}

function setProcSnapshotRefreshBusy(isBusy) {
  const btn = document.getElementById("btnRefreshProcurementSnapshots");
  if (!btn) return;

  btn.dataset.busy = isBusy ? "true" : "false";

  const canEdit =
    typeof canWriteModule === "function" ? canWriteModule() : true;

  btn.disabled = Boolean(isBusy) || !canEdit;

  btn.setAttribute("aria-busy", isBusy ? "true" : "false");
}

function unlockProcurementUiAfterSnapshotRefresh() {
  setProcSnapshotRefreshBusy(false);
  ["action", "pr", "indents", "vendor-buylist", "excess"].forEach(
    resetTabPanelLoadingState,
  );
  aqLoadingDepth = 0;
  setActionQueueLoading(false);
  document.querySelectorAll(".pec-search-wrap.is-searching").forEach((wrap) => {
    wrap.classList.remove("is-searching");
  });
}

async function reloadTabsAfterSnapshotRefresh(activeTab = state.tab) {
  const loaders = {
    action: () => loadActionQueue({ refreshIndentOptions: false }),
    pr: () => loadPrHeaders(),
    indents: () => loadIndents(),
    "vendor-buylist": () => loadVendorBuylist(),
  };

  const snapshotTabs = ["action", "indents", "vendor-buylist"];
  const ordered = [
    ...(loaders[activeTab] ? [activeTab] : []),
    ...snapshotTabs.filter((tab) => tab !== activeTab),
  ];

  for (const tab of ordered) {
    try {
      await loaders[tab]();
    } catch (err) {
      console.warn(`Post-snapshot reload failed for ${tab}`, err);
    }
  }
}

async function refreshProcurementSnapshotsManually() {
  if (!canPerformEditAction("Refresh procurement snapshots")) return;

  const btn = document.getElementById("btnRefreshProcurementSnapshots");

  // Guard against a duplicate click while a refresh is already running.
  if (btn?.dataset.busy === "true") return;

  const ok = await confirmSnapshotRefresh();
  if (!ok) return;

  let runStarted = false;
  let lastKnownStatus = null;

  try {
    setProcSnapshotRefreshBusy(true);

    showProcSnapshotRefreshOverlay();
    renderProcSnapshotRefreshStages(null);

    const { data, error } = await supabase.rpc(
      "proc_request_snapshot_refresh",
      {
        p_request_source: "manual_ui",
      },
    );

    if (error) {
      const err = new Error(
        error.message || "Unable to request a procurement snapshot refresh.",
      );
      err.code = "REQUEST_FAILED";
      throw err;
    }

    const requestRow = Array.isArray(data) ? data[0] : data;
    const runId = requestRow?.run_id;

    if (!runId) {
      const err = new Error("Refresh request did not return a run_id.");
      err.code = "REQUEST_FAILED";
      throw err;
    }

    runStarted = true;

    let initialStatus;
    try {
      initialStatus = await getSnapshotRefreshStatus(runId);
    } catch (statusErr) {
      const err = new Error(
        "Unable to check the refresh status right now. The server refresh may still be continuing.",
      );
      err.code = "STATUS_POLL_FAILED";
      err.cause = statusErr;
      throw err;
    }

    lastKnownStatus = initialStatus;
    renderProcSnapshotRefreshStages(initialStatus);

    let pollResult;
    try {
      pollResult = await pollSnapshotRefreshUntilDone(
        runId,
        (row) => {
          lastKnownStatus = row;
          renderProcSnapshotRefreshStages(row);
        },
        initialStatus,
      );
    } catch (statusErr) {
      const err = new Error(
        "Unable to check the refresh status right now. The server refresh may still be continuing.",
      );
      err.code = "STATUS_POLL_FAILED";
      err.cause = statusErr;
      err.statusRow = lastKnownStatus;
      throw err;
    }

    const { outcome, statusRow } = pollResult;
    lastKnownStatus = statusRow || lastKnownStatus;

    if (outcome === "SUCCESS") {
      renderProcSnapshotRefreshStages(statusRow);
      toast(formatStagedSnapshotRefreshToast(statusRow), "success");
      hideProcSnapshotRefreshOverlay();

      void reloadTabsAfterSnapshotRefresh(state.tab).catch((reloadErr) => {
        console.warn(
          "Snapshot refresh succeeded but post-refresh reload failed",
          reloadErr,
        );
        toast(
          "Snapshots refreshed, but one or more sections could not reload automatically.",
          "info",
        );
      });
      return;
    }

    if (outcome === "FAILED") {
      renderProcSnapshotRefreshStages(statusRow);
      const msg =
        statusRow?.message ||
        "Server snapshot refresh run failed. Check the stage details above.";
      const msgEl = qs("procSnapshotRefreshMessage");
      if (msgEl) msgEl.textContent = msg;
      toast(msg, "error");
      return;
    }

    // CLIENT_POLL_BOUND — server may still be running; not a failure.
    if (lastKnownStatus) {
      renderProcSnapshotRefreshStages(lastKnownStatus);
    }
    const continuingMsg =
      "Refresh is continuing on the server. You can check again later; starting Manual Refresh again will reconnect to the active refresh if it is still running.";
    const msgEl = qs("procSnapshotRefreshMessage");
    if (msgEl) msgEl.textContent = continuingMsg;
    toast(continuingMsg, "info");
  } catch (err) {
    console.error("Snapshot refresh observation failed", err);

    if (err?.statusRow || lastKnownStatus) {
      renderProcSnapshotRefreshStages(err.statusRow || lastKnownStatus);
    }

    const msgEl = qs("procSnapshotRefreshMessage");
    let msg;

    if (err?.code === "STATUS_POLL_FAILED") {
      msg =
        err.message ||
        "Unable to check the refresh status right now. The server refresh may still be continuing.";
    } else if (err?.code === "REQUEST_FAILED") {
      msg =
        err.message || "Unable to request a procurement snapshot refresh.";
    } else if (runStarted) {
      msg =
        "Unable to check the refresh status right now. The server refresh may still be continuing.";
    } else {
      msg =
        err?.message || "Unable to request a procurement snapshot refresh.";
    }

    if (msgEl) msgEl.textContent = msg;
    toast(msg, "error");
  } finally {
    unlockProcurementUiAfterSnapshotRefresh();
  }
}

function wireSnapshotRefreshModalControls() {
  qs("btnSnapshotRefreshClose")?.addEventListener("click", () =>
    closeSnapshotRefreshModal(false),
  );
  qs("btnSnapshotRefreshCancel")?.addEventListener("click", () =>
    closeSnapshotRefreshModal(false),
  );
  qs("btnSnapshotRefreshConfirm")?.addEventListener("click", () =>
    closeSnapshotRefreshModal(true),
  );
  qs("snapshotRefreshModalBackdrop")?.addEventListener("click", (e) => {
    if (e.target.id === "snapshotRefreshModalBackdrop") {
      closeSnapshotRefreshModal(false);
    }
  });

  qs("procSnapshotRefreshOverlay")?.addEventListener("click", (e) => {
    if (e.target.id === "procSnapshotRefreshOverlay") {
      hideProcSnapshotRefreshOverlay();
    }
  });
}

function wireProcurementSnapshotRefreshButton() {
  wireSnapshotRefreshModalControls();

  const btn = document.getElementById("btnRefreshProcurementSnapshots");
  if (!btn) return;

  if (btn.dataset.wired === "true") return;
  btn.dataset.wired = "true";

  btn.addEventListener("click", refreshProcurementSnapshotsManually);
}

function wireIndentControls() {
  qs("iStatus").addEventListener("change", () => {
    loadIndents();
  });
  qs("iClass").addEventListener("change", () => {
    loadIndents();
  });
  wireLiveSearchInput({
    inputId: "iSearch",
    clearId: "iSearchClear",
    onSearch: () => {
      loadIndents();
    },
  });

  const iLineFilterBtn = qs("iLineFilterBtn");
  const iLineFilterDrawer = qs("iLineFilterDrawer");
  const iLineFilterSelect = qs("iLineFilterSelect");
  const iLinesScroll = qs("iLinesScroll");

  wireLiveSearchInput({
    inputId: "iLineSearch",
    clearId: "iLineSearchClear",
    onSearch: (query) => {
      iLineQuery = String(query || "")
        .trim()
        .toLowerCase();
      applyIndentLineFiltersAndRender();
    },
    debounceMs: 150,
  });


  iLineFilterSelect?.addEventListener("change", () => {
    iLineFilter = iLineFilterSelect.value;
    syncIndentLineFilterBadge();
    applyIndentLineFiltersAndRender();
  });
  if (iLinesScroll && iLinesScroll.dataset.boundInfinite !== "1") {
    iLinesScroll.dataset.boundInfinite = "1";
    iLinesScroll.addEventListener("scroll", () => {
      maybeLoadMoreIndentLines();
    });
  }

  qs("btnIndentActionClose")?.addEventListener("click", closeIndentActionModal);
  qs("btnIndentActionCancel").addEventListener("click", closeIndentActionModal);
  qs("btnIndentActionConfirm").addEventListener("click", confirmIndentAction);
  qs("indentActionModalBackdrop").addEventListener("click", (e) => {
    if (e.target.id === "indentActionModalBackdrop") closeIndentActionModal();
  });
  qs("btnVendorAcceptModeClose")?.addEventListener(
    "click",
    closeVendorAcceptModeModal,
  );
  qs("btnVendorAcceptModeCancel")?.addEventListener(
    "click",
    closeVendorAcceptModeModal,
  );
  qs("btnVendorAcceptModeConfirm")?.addEventListener(
    "click",
    confirmVendorAcceptMode,
  );
  qs("vendorAcceptModeModalBackdrop")?.addEventListener("click", (e) => {
    if (e.target.id === "vendorAcceptModeModalBackdrop")
      closeVendorAcceptModeModal();
  });

  // Indent view modal close
  qs("btnIndentViewClose").addEventListener("click", closeIndentViewModal);
  qs("indentViewModalBackdrop").addEventListener("click", (e) => {
    if (e.target.id === "indentViewModalBackdrop") closeIndentViewModal();
  });

  // New Draft Indent
  qs("iBtnNewDraft").addEventListener("click", openCreateIndentModal);
  // Create from PR
  qs("iBtnFromPR").addEventListener("click", openIndentFromPrModal);
  // Add Line
  qs("iBtnReloadIndentLines")?.addEventListener("click", async () => {
    const pending = state.pendingLineRefresh;
    const indentId = pending?.indentId ?? state.currentIndentId;
    if (!indentId) return;
    const btn = qs("iBtnReloadIndentLines");
    if (btn) btn.disabled = true;
    const ok = await loadIndentLines(indentId, {
      preserveView: true,
      selectLineId: pending?.indentLineId ?? null,
    });
    if (btn) btn.disabled = false;
    if (ok !== false) state.pendingLineRefresh = null;
  });
  qs("iBtnSelectVendor")?.addEventListener(
    "click",
    openVendorSelectionForSelectedIndentLine,
  );
  qs("iBtnAddLine").addEventListener("click", () => {
    if (!state.selectedIndent) {
      toast("Select an indent first.", "error");
      return;
    }
    if (!canAddIndentLine(state.selectedIndent)) {
      toast(indentAddLineDeniedMessage(state.selectedIndent), "error");
      return;
    }
    openIndentAddLineModal(null);
  });
  // Edit Line Qty
  const btnEditLineQty = qs("iBtnEditLineQty");
  if (btnEditLineQty) {
    btnEditLineQty.addEventListener("click", () => {
      if (!state.selectedIndentLine) {
        toast("Select a line first.", "error");
        return;
      }
      if (state.selectedIndent?.status === "draft") {
        toast(
          "Draft indent quantities are corrected via PR revision + resync.",
          "error",
        );
        return;
      }
      if (!canEditExistingIndentLineQty(state.selectedIndent, state.selectedIndentLine)) {
        toast("This line's quantity cannot be corrected on this indent.", "error");
        return;
      }
      openIndentAddLineModal(state.selectedIndentLine);
    });
  }

  qs("btnIndentOpenPr")?.addEventListener("click", async () => {
    if (!state.selectedIndent?.source_pr_id) {
      toast("No source PR linked to this indent.", "error");
      return;
    }
    await openPrViewModalById(state.selectedIndent.source_pr_id);
  });
  qs("btnIndentCreatePrRevision")?.addEventListener(
    "click",
    createIndentPrRevision,
  );
  qs("btnIndentSetSourcePr")?.addEventListener(
    "click",
    openIndentSourcePrModal,
  );
  qs("btnIndentDeleteDraft")?.addEventListener("click", async () => {
    const indent = state.selectedIndent;
    if (!indent) {
      toast("Select an indent first.", "error");
      return;
    }
    const confirmed = await confirmHardDelete({
      title: "Delete Draft Indent?",
      message:
        "This will permanently delete the draft Indent and all its lines. This cannot be undone.",
      onConfirm: async (reason) => {
        const { error } = await supabase.rpc("proc_indent_delete_draft", {
          p_indent_id: indent.indent_id,
          p_reason: reason,
        });
        if (error) throw new Error(error.message);
      },
    });
    if (!confirmed) return;
    toast("Draft Indent deleted.", "success");
    state.selectedIndent = null;
    state.selectedIndentLine = null;
    state.indentLinesRows = [];
    closeIndentViewModal();
    await loadIndents();
  });
  qs("btnIndentResyncMenu")?.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleExportMenu("iResyncMenu", qs("btnIndentResyncMenu"));
  });
  qs("btnIndentResyncSafe")?.addEventListener("click", () => {
    closeAllExportMenus();
    openIndentResyncModal("safe");
  });
  qs("btnIndentResyncFull")?.addEventListener("click", () => {
    closeAllExportMenus();
    openIndentResyncModal("full");
  });

  qs("btnIndentSourcePrClose")?.addEventListener(
    "click",
    closeIndentSourcePrModal,
  );
  qs("btnIndentSourcePrCancel")?.addEventListener(
    "click",
    closeIndentSourcePrModal,
  );
  qs("btnIndentSourcePrConfirm")?.addEventListener(
    "click",
    confirmIndentSourcePr,
  );
  qs("indentSourcePrModalBackdrop")?.addEventListener("click", (e) => {
    if (e.target.id === "indentSourcePrModalBackdrop")
      closeIndentSourcePrModal();
  });

  qs("btnIndentResyncClose")?.addEventListener(
    "click",
    closeIndentResyncModal,
  );
  qs("btnIndentResyncCancel")?.addEventListener(
    "click",
    closeIndentResyncModal,
  );
  qs("btnIndentResyncConfirm")?.addEventListener("click", confirmIndentResync);
  qs("indentResyncResetAck")?.addEventListener("change", updateIndentResyncConfirmState);
  qs("indentResyncModalBackdrop")?.addEventListener("click", (e) => {
    if (e.target.id === "indentResyncModalBackdrop") closeIndentResyncModal();
  });
  // Indent view export dropdown (PDF / CSV / TSV)
  qs("btnIExportMenu").addEventListener("click", (e) => {
    e.stopPropagation();
    toggleExportMenu("iExportMenu", qs("btnIExportMenu"));
  });
  qs("btnIExportDropdownPdf").addEventListener("click", () => {
    closeAllExportMenus();
    if (!state.selectedIndent) {
      toast("Select an indent first.", "error");
      return;
    }
    if (state.selectedIndent.status !== "approved") {
      toast("PDF export is available only for approved indents.", "error");
      return;
    }
    openExportIndentModal();
  });
  qs("btnIExportDropdownCsv").addEventListener("click", async () => {
    closeAllExportMenus();
    if (!state.selectedIndent) {
      toast("Select an indent first.", "error");
      return;
    }
    try {
      const { rows } = await buildIndentRequisitionRows(
        state.selectedIndent.indent_id,
      );
      if (!rows.length) {
        toast("No lines to export.", "error");
        return;
      }
      const stamp = makeExportTimestamp();
      const base = `indent_${state.selectedIndent.indent_number || "lines"}_${stamp}`;
      downloadText(
        `${base}.csv`,
        toCsv(rows, INDENT_REQUISITION_HEADERS),
        "text/csv;charset=utf-8;",
      );
      toast(`CSV exported (${rows.length} rows).`, "success");
    } catch (err) {
      toast(`CSV export failed: ${err.message}`, "error");
    }
  });
  qs("btnIExportDropdownTsv").addEventListener("click", async () => {
    closeAllExportMenus();
    if (!state.selectedIndent) {
      toast("Select an indent first.", "error");
      return;
    }
    try {
      const { rows } = await buildIndentRequisitionRows(
        state.selectedIndent.indent_id,
      );
      if (!rows.length) {
        toast("No lines to export.", "error");
        return;
      }
      const stamp = makeExportTimestamp();
      const base = `indent_${state.selectedIndent.indent_number || "lines"}_${stamp}`;
      downloadText(
        `${base}.tsv`,
        toTsv(rows, INDENT_REQUISITION_HEADERS),
        "text/tab-separated-values;charset=utf-8;",
      );
      toast(`TSV exported (${rows.length} rows).`, "success");
    } catch (err) {
      toast(`TSV export failed: ${err.message}`, "error");
    }
  });
  qs("btnExportIndentClose")?.addEventListener("click", closeExportIndentModal);
  qs("btnExpCancel").addEventListener("click", closeExportIndentModal);
  qs("exportIndentModalBackdrop").addEventListener("click", (e) => {
    if (e.target.id === "exportIndentModalBackdrop") closeExportIndentModal();
  });
  qs("btnExpExportPdf").addEventListener("click", exportIndentToPdf);
  wireExportRecentEntries();
}

function openWorkflowGuideModal() {
  const bd = qs("workflowGuideModalBackdrop");
  if (!bd) return;
  bd.classList.add("show");
  bd.setAttribute("aria-hidden", "false");
  requestAnimationFrame(() => qs("btnWorkflowGuideClose")?.focus());
}

function closeWorkflowGuideModal() {
  const bd = qs("workflowGuideModalBackdrop");
  if (!bd) return;
  hideModalBackdrop(bd, [qs("workflowGuideBtn")]);
}

function wireGlobalHeaderControls() {
  qs("workflowGuideBtn")?.addEventListener("click", openWorkflowGuideModal);
  qs("btnWorkflowGuideClose")?.addEventListener(
    "click",
    closeWorkflowGuideModal,
  );
  qs("workflowGuideModalBackdrop")?.addEventListener("click", (e) => {
    if (e.target.id === "workflowGuideModalBackdrop") closeWorkflowGuideModal();
  });
}

// ─── EXPORT / PRINT INDENT ───────────────────────────────────────────────────

/**
 * Shared data-fetch for the requisition table (PDF, CSV, TSV).
 * Returns { pdfLines, rows } where:
 *   pdfLines – named-prop objects used by the PDF renderer
 *   rows     – object-keyed rows aligned to INDENT_REQUISITION_HEADERS (for CSV/TSV)
 */
async function buildIndentRequisitionRows(indentId) {
  // 1. Indent lines
  let lines;
  try {
    lines = await rpcPecIndentLines(indentId);
    lines = [...lines].sort((a, b) => {
      const bySort = compareNumAsc(a.indent_line_sort_no, b.indent_line_sort_no);
      if (bySort !== 0) return bySort;
      return compareNumAsc(a.indent_line_id, b.indent_line_id);
    });
  } catch (lErr) {
    throw lErr;
  }

  if (!lines || lines.length === 0) return { pdfLines: [], rows: [] };

  // 2. Sourcing decisions (indent-scoped)
  const lineIds = new Set(lines.map((l) => Number(l.indent_line_id)));
  let decisionMap = {};
  try {
    const decisions = await rpcPecSourcingDecisions(indentId);
    (decisions ?? []).forEach((d) => {
      const lineId = Number(d.indent_line_id);
      if (!lineIds.has(lineId)) return;
      decisionMap[d.indent_line_id] = d;
    });
  } catch (dErr) {
    throw dErr;
  }

  // 3. Vendor names
  const vendorIds = [
    ...new Set(
      Object.values(decisionMap).flatMap((d) =>
        [d.selected_vendor_id, d.recommended_vendor_id].filter(Boolean),
      ),
    ),
  ];
  let vendorMap = {};
  if (vendorIds.length) {
    try {
      const vendors = await rpcPecVendorDetails(vendorIds);
      (vendors ?? []).forEach(
        (v) => (vendorMap[v.vendor_id] = v.display_name),
      );
    } catch {
      // Soft-fail: optional enrichment must not abort export.
    }
  }

  // 4. Item category labels
  const itemIds = [...new Set(lines.map((l) => l.stock_item_id))];
  let itemCatMap = {};
  if (itemIds.length) {
    const { data: items } = await supabase
      .from("v_inv_stock_item_with_class")
      .select("stock_item_id,code,category_label,subcategory_label,group_label")
      .in("stock_item_id", itemIds);
    (items ?? []).forEach(
      (i) =>
        (itemCatMap[i.stock_item_id] = {
          code: i.code,
          category:
            i.subcategory_label || i.group_label || i.category_label || "",
        }),
    );
  }

  // 5. Current stock
  let stockMap = {};
  if (itemIds.length) {
    const { data: stocks } = await supabase
      .from("v_stock_current_by_item")
      .select("inv_stock_item_id,qty_on_hand,source_kind")
      .in("inv_stock_item_id", itemIds);
    // Retained server contract: v_stock_current_by_item.source_kind includes "plm".
    const ORDER = ["rm", "plm", "consumables"];
    (stocks ?? []).forEach((s) => {
      const cur = stockMap[s.inv_stock_item_id];
      if (!cur) {
        stockMap[s.inv_stock_item_id] = s;
      } else {
        const curIdx = ORDER.indexOf(cur.source_kind ?? "");
        const newIdx = ORDER.indexOf(s.source_kind ?? "");
        if (newIdx !== -1 && (curIdx === -1 || newIdx < curIdx)) {
          stockMap[s.inv_stock_item_id] = s;
        }
      }
    });
  }

  const operationalStock = await fetchOperationalStock("procurement-execution-console", itemIds);
  await itemNames.ensure(itemIds);

  // Build canonical pdfLines (named props for PDF renderer)
  const pdfLines = lines.map((l) => {
    const dec = decisionMap[l.indent_line_id] ?? {};
    const vendorId = dec.selected_vendor_id ?? dec.recommended_vendor_id;
    const unitPriceRaw = dec.selected_rate ?? dec.recommended_rate;
    const cat = itemCatMap[l.stock_item_id] ?? {};
    const stock = describeOperationalStock(
      operationalStock.get(Number(l.stock_item_id)),
      stockMap[l.stock_item_id]?.qty_on_hand,
    );
    return {
      category:
        cat.category ||
        canonicalMaterialClassText(l.material_class_label) ||
        "",
      materialDescription: itemNames.text(l.stock_item_id, l.stock_item_name ?? ""),
      uom: l.uom_code ?? String(l.uom_id ?? ""),
      qtyRequested: fmtFixed(l.requested_qty ?? "", 2),
      qtyInStock: stock.qty == null ? "" : fmtFixed(stock.qty, 3),
      qtyToPurchase: fmtFixed(l.remaining_qty ?? l.requested_qty ?? "", 2),
      unitPrice:
        unitPriceRaw !== null && unitPriceRaw !== undefined
          ? fmtFixed(unitPriceRaw, 2)
          : "",
      unitPriceCsv:
        unitPriceRaw !== null && unitPriceRaw !== undefined
          ? formatMoney(unitPriceRaw)
          : "",
      preferredSupplier: vendorId ? (vendorMap[vendorId] ?? "") : "",
      remarks: [l.manual_reason, `Company-wide stock: ${stock.status}. MOS ${stock.mosText}`]
        .filter(Boolean).join(" · "),
    };
  });

  // Build object rows keyed by INDENT_REQUISITION_HEADERS (for CSV/TSV)
  const rows = pdfLines.map((line, idx) => ({
    SN: String(idx + 1),
    Category: line.category || "",
    "Material Description": line.materialDescription || "",
    "Brand / Part No": "-",
    UOM: line.uom || "",
    "Qty. Requested": line.qtyRequested || "",
    "Qty. in Stock": line.qtyInStock || "",
    "Qty. to be Purchased": line.qtyToPurchase || "",
    "Unit Price": line.unitPriceCsv || "",
    "Preferred Supplier Name": line.preferredSupplier || "",
    Remarks: line.remarks,
  }));

  return { pdfLines, rows };
}

function openExportIndentModal() {
  if (!state.selectedIndent) return;
  const row = state.selectedIndent;
  const classCode = canonicalMaterialClassCode(row.material_class_code);
  qs("expReqNo").value = row.indent_number ?? "";
  qs("expReqType").value =
    canonicalMaterialClassText(row.material_class_label) ||
    classCode ||
    "All";
  qs("expReqDate").value = new Date().toISOString().slice(0, 10);
  qs("expDeptUnit").value = "SHRO / SASV";
  qs("expLocation").value =
    classCode === "PM"
      ? "Packing Material Store, SASV"
      : "Raw Material Store, SASV";
  qs("expRequestedBy").value = "";
  qs("expContactDetails").value = "";
  const bd = qs("exportIndentModalBackdrop");
  bd.classList.add("show");
  bd.setAttribute("aria-hidden", "false");
  requestAnimationFrame(() => qs("expDeptUnit")?.focus());
}

function closeExportIndentModal() {
  hideModalBackdrop(qs("exportIndentModalBackdrop"), [qs("btnIExportMenu")]);
}

/** Recent "Requested By" / "Contact Details" entries: this device only, per signed-in user. */
const recentEntryKey = (field) => `pec.recent.${field}.${accessState.userId || "unknown"}`;

function wireExportRecentEntries() {
  wireRecentEntries(qs("expRequestedBy"), qs("expRequestedByRecent"), () => recentEntryKey("requestedBy"));
  wireRecentEntries(qs("expContactDetails"), qs("expContactDetailsRecent"), () => recentEntryKey("contactDetails"));
}

/** Soft-fail logo loader for PR PDF (white matte avoids transparent PNG → black). */
function loadPrPdfLogoAsDataUrl(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const MAX_DIM = 300;
        const scale = Math.min(
          1,
          MAX_DIM / img.naturalWidth,
          MAX_DIM / img.naturalHeight,
        );
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const c = canvas.getContext("2d");
        c.fillStyle = "#ffffff";
        c.fillRect(0, 0, canvas.width, canvas.height);
        c.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve({
          dataUrl: canvas.toDataURL("image/jpeg", 0.92),
          nw: canvas.width,
          nh: canvas.height,
        });
      } catch (e) {
        console.warn("[PR PDF] Canvas draw failed for logo:", e);
        resolve(null);
      }
    };
    img.onerror = () => {
      console.warn("[PR PDF] Logo not found:", src);
      resolve(null);
    };
    img.src = src;
  });
}

async function exportIndentToPdf() {
  if (!state.selectedIndent) return;

  /* global jspdf */
  if (typeof jspdf === "undefined") {
    toast("PDF library not available. Please reload the page.", "error");
    return;
  }

  const indentId = state.selectedIndent.indent_id;
  const deptUnit = qs("expDeptUnit").value.trim();
  const location = qs("expLocation").value.trim();
  const indentNumber = qs("expReqNo").value.trim();
  const reqDate = qs("expReqDate").value;
  const reqType = qs("expReqType").value.trim();
  const requestedBy = qs("expRequestedBy").value.trim();
  const contactDetails = qs("expContactDetails").value.trim();
  const reqNoPart = indentNumber || "-";
  const reqDatePart = String(reqDate || "").trim() || "-";
  const reqNoAndDate = `${reqNoPart}  /  ${reqDatePart}`;

  const btn = qs("btnExpExportPdf");
  btn.disabled = true;
  btn.textContent = "Generating\u2026";

  try {
    // Fetch all requisition data via shared function (same source as CSV/TSV)
    const { pdfLines } = await buildIndentRequisitionRows(indentId);

    if (!pdfLines.length) {
      toast("No lines in this indent. Cannot export.", "error");
      return;
    }

    const logoInfo = await loadPrPdfLogoAsDataUrl(
      "./assets/santhigiri-logo.png",
    );

    // Generate PDF using jsPDF
    const { jsPDF } = jspdf;
    const doc = new jsPDF({
      unit: "mm",
      format: "a4",
      orientation: "landscape",
    });

    const pageWidth = doc.internal.pageSize.getWidth();
    const margin = 10;
    const FOOTER_H = 12;
    // One-line band on pages 2+ only. Page 1 still starts the table at HEADER_H.
    const CONT_HEADER_H = 14;
    const contact = contactDetails;

    // Context for header/footer drawing
    const ctx = {
      margin,
      pageWidth: doc.internal.pageSize.getWidth(),
      deptUnit,
      location,
      indentNumber,
      reqDate,
      reqType,
      requestedBy,
      contact,
      reqNoAndDate,
      logoInfo,
    };

    function buildHeaderLayoutEngine(doc, ctx) {
      const margin = ctx.margin;
      const pageW = ctx.pageWidth;

      // Three equal columns for management metadata layout
      const colGap = 8;
      const colW = (pageW - margin * 2 - colGap * 2) / 3;
      const col1X = margin;
      const col2X = margin + colW + colGap;
      const col3X = margin + 2 * (colW + colGap);

      // Inside each column: label | : | value (tab stop)
      const labelW = 38;
      const colonX = labelW + 2;
      const valueX = colonX + 4;
      const valueW = Math.max(8, colW - valueX);

      const metaFont = 9;
      const metaLH = 5.2;
      const rowGap = 1.2;

      function wrap(text, maxW) {
        const s = String(text ?? "").trim();
        if (!s) return ["-"];
        return doc.splitTextToSize(s, maxW);
      }

      function drawKV(x, y, label, value) {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(metaFont);
        doc.text(String(label), x, y, { align: "left" });

        // Colon aligned in a fixed vertical line
        doc.text(":", x + colonX, y, { align: "left" });

        doc.setFont("helvetica", "normal");
        const lines = wrap(value, valueW);
        doc.text(lines, x + valueX, y);

        return lines.length * metaLH;
      }

      function measureKV(value) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(metaFont);
        const lines = wrap(value, valueW);
        return lines.length * metaLH;
      }

      function drawTriple(
        y,
        c1Label,
        c1Val,
        c2Label,
        c2Val,
        c3Label,
        c3Val,
      ) {
        const h1 = drawKV(col1X, y, c1Label, c1Val);
        const h2 = drawKV(col2X, y, c2Label, c2Val);
        const h3 = drawKV(col3X, y, c3Label, c3Val);
        return y + Math.max(h1, h2, h3) + rowGap;
      }

      function measureTriple(y, c1Val, c2Val, c3Val) {
        const h1 = measureKV(c1Val);
        const h2 = measureKV(c2Val);
        const h3 = measureKV(c3Val);
        return y + Math.max(h1, h2, h3) + rowGap;
      }

      function drawTitleBlock(y) {
        const titleTopY = y;

        function centered(text, yPos, font, size) {
          doc.setFont("times", font);
          doc.setFontSize(size);
          const w = doc.getTextWidth(text);
          doc.text(text, (pageW - w) / 2, yPos);
        }

        // Logo: top-right, flush with table/content right edge
        if (ctx.logoInfo) {
          const maxW = 22;
          const maxH = 15;
          const aspect = ctx.logoInfo.nw / ctx.logoInfo.nh;
          let lW = maxW;
          let lH = lW / aspect;
          if (lH > maxH) {
            lH = maxH;
            lW = lH * aspect;
          }
          const logoX = pageW - margin - lW;
          const logoY = Math.max(margin - 2, titleTopY - 4);
          doc.addImage(ctx.logoInfo.dataUrl, "JPEG", logoX, logoY, lW, lH);
        }

        centered("Gurucharanam Saranam", y, "italic", 11);
        y += 7.0;
        centered("Santhigiri Ashram", y, "bold", 11);
        y += 9.0;
        centered("PURCHASE REQUISITION FORM", y, "bold", 17);
        y += 11.0;

        // Subtle divider under title block
        doc.setDrawColor(0);
        doc.setLineWidth(0.15);
        doc.line(ctx.margin, y - 4, ctx.pageWidth - ctx.margin, y - 4);

        // Breathing room after the divider before metadata grid
        y += 2;

        return y;
      }

      function measureTitleBlock(y) {
        y += 7.0;
        y += 9.0;
        y += 11.0;
        y += 2;
        return y;
      }

      function sectionTitleBottom(yAfterMeta) {
        // Horizontal rule → centered section title → tight pad before table
        const lineY = yAfterMeta + 1;
        const titleY = lineY + 6.5;
        return titleY + 3.5;
      }

      function drawHeader(_doc = doc, _ctx = ctx) {
        let y = _ctx.margin;

        y = drawTitleBlock(y);
        y = drawTriple(
          y,
          "Dept/Unit",
          _ctx.deptUnit,
          "Location",
          _ctx.location,
          "Req No & Date",
          _ctx.reqNoAndDate,
        );
        y = drawTriple(
          y,
          "Requisition Type",
          _ctx.reqType,
          "Requested By",
          _ctx.requestedBy,
          "Contact",
          _ctx.contact,
        );

        const lineY = y + 1;
        _doc.setDrawColor(0);
        _doc.setLineWidth(0.15);
        _doc.line(_ctx.margin, lineY, _ctx.pageWidth - _ctx.margin, lineY);

        const titleY = lineY + 6.5;
        _doc.setFont("helvetica", "bold");
        _doc.setFontSize(13);
        _doc.text("MATERIAL DETAILS", _ctx.pageWidth / 2, titleY, {
          align: "center",
        });

        // Table starts just under the section title (no large white gap)
        return titleY + 3.5;
      }

      function measureHeader(_doc = doc, _ctx = ctx) {
        void _doc;
        let y = _ctx.margin;

        y = measureTitleBlock(y);
        y = measureTriple(
          y,
          _ctx.deptUnit,
          _ctx.location,
          _ctx.reqNoAndDate,
        );
        y = measureTriple(y, _ctx.reqType, _ctx.requestedBy, _ctx.contact);

        return sectionTitleBottom(y);
      }

      return { drawHeader, measureHeader };
    }

    const headerEngine = buildHeaderLayoutEngine(doc, ctx);

    // Exact header bottom (no extra whitespace above table)
    const HEADER_H = headerEngine.measureHeader(doc, ctx);

    // Helper: Draw footer with page numbers
    const drawPageFooter = (doc, ctx, pageNo, totalPages) => {
      const { margin, pageWidth } = ctx;
      const ph = doc.internal.pageSize.getHeight();
      doc.setFontSize(7).setFont("helvetica", "normal").setTextColor(100);
      doc.text(
        `Page ${pageNo} of ${totalPages}`,
        pageWidth - margin - 10,
        ph - 5,
        {
          align: "right",
        },
      );
      if (ctx.indentNumber) {
        doc.text(`PR: ${ctx.indentNumber}`, margin, ph - 5);
      }
    };

    // Pages 2..N: Dept/Unit | Location | Req No & Date, same wording as page 1 row 1.
    function drawContinuationHeader(doc, ctx) {
      const bandMargin = ctx.margin;
      const pageW = ctx.pageWidth;
      const thirdW = (pageW - bandMargin * 2) / 3;
      const segmentMax = Math.max(8, thirdW - 2);
      const textY = bandMargin + 4;
      const fontSize = 8.5;

      function truncateContinuationText(text, maxWidth) {
        const value = String(text ?? "").trim() || "-";
        doc.setFont("helvetica", "normal");
        doc.setFontSize(fontSize);
        if (doc.getTextWidth(value) <= maxWidth) return value;
        const ellipsis = "\u2026";
        let line = String(
          doc.splitTextToSize(value, Math.max(1, maxWidth))[0] || "",
        );
        const ellipsisWidth = doc.getTextWidth(ellipsis);
        while (
          line.length > 0 &&
          doc.getTextWidth(line) + ellipsisWidth > maxWidth
        ) {
          line = line.slice(0, -1);
        }
        return `${line.replace(/\s+$/, "")}${ellipsis}`;
      }

      function drawSegment(anchorX, align, label, value) {
        const labelText = `${label}: `;
        doc.setFont("helvetica", "bold");
        doc.setFontSize(fontSize);
        const labelW = doc.getTextWidth(labelText);
        const valueText = truncateContinuationText(
          value,
          Math.max(4, segmentMax - labelW),
        );
        doc.setFont("helvetica", "normal");
        doc.setFontSize(fontSize);
        const valueW = doc.getTextWidth(valueText);
        const total = labelW + valueW;
        let x = anchorX;
        if (align === "center") x = anchorX - total / 2;
        else if (align === "right") x = anchorX - total;
        doc.setFont("helvetica", "bold");
        doc.setFontSize(fontSize);
        doc.text(labelText, x, textY);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(fontSize);
        doc.text(valueText, x + labelW, textY);
      }

      doc.setTextColor(0);
      drawSegment(bandMargin, "left", "Dept/Unit", ctx.deptUnit);
      drawSegment(pageW / 2, "center", "Location", ctx.location);
      drawSegment(
        pageW - bandMargin,
        "right",
        "Req No & Date",
        ctx.reqNoAndDate,
      );

      const ruleY = bandMargin + CONT_HEADER_H - 3;
      doc.setDrawColor(0);
      doc.setLineWidth(0.15);
      doc.line(bandMargin, ruleY, pageW - bandMargin, ruleY);
    }

    function formatHeaderLabel(label, maxWidthMm) {
      const text = String(label || "").trim();
      if (!text) return "";
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      const usableWidth = Math.max(4, maxWidthMm - 2.5);
      if (doc.getTextWidth(text) <= usableWidth) return text;

      const preferredBreaks = {
        "Brand / Part No": ["Brand /", "Part No"],
        "Qty. Requested": ["Qty.", "Requested"],
        "Qty. in Stock": ["Qty. in", "Stock"],
        "Qty. to Purchase": ["Qty. to", "Purchase"],
        "Unit Price": ["Unit", "Price"],
        "Preferred Supplier": ["Preferred", "Supplier"],
        "Material Description": ["Material", "Description"],
      };
      if (preferredBreaks[text]) return preferredBreaks[text].join("\n");

      const words = text.split(/\s+/).filter(Boolean);
      if (words.length <= 1) return text;
      let best = text;
      let bestScore = Number.POSITIVE_INFINITY;
      for (let i = 1; i < words.length; i += 1) {
        const left = words.slice(0, i).join(" ");
        const right = words.slice(i).join(" ");
        const leftW = doc.getTextWidth(left);
        const rightW = doc.getTextWidth(right);
        if (leftW <= usableWidth && rightW <= usableWidth) {
          const score = Math.abs(leftW - rightW);
          if (score < bestScore) {
            bestScore = score;
            best = `${left}\n${right}`;
          }
        }
      }
      return best;
    }

    // Build table data
    const tableHead = [
      [
        "SN",
        "Category",
        "Material Description",
        "Brand / Part No",
        "UOM",
        "Qty. Requested",
        "Qty. in Stock",
        "Qty. to Purchase",
        "Unit Price",
        "Preferred Supplier",
        "Remarks",
      ],
    ];

    const tableBody = pdfLines.map((line, idx) => [
      String(idx + 1),
      line.category || "",
      line.materialDescription || "",
      "-",
      line.uom || "",
      line.qtyRequested || "",
      line.qtyInStock || "",
      line.qtyToPurchase || "",
      line.unitPrice || "",
      line.preferredSupplier || "",
      line.remarks || "",
    ]);

    // Keep SN as a fixed code column so row numbers never wrap.
    const availableWidth = ctx.pageWidth - ctx.margin * 2;
    const snColWidth = 9;
    const remainingWidth = availableWidth - snColWidth;
    const weights = [
      2.2, // Category
      6.6, // Material Description
      1.4, // Brand/Part No
      1.0, // UOM
      1.6, // Qty Requested
      1.6, // Qty in Stock
      1.8, // Qty to Purchase
      1.6, // Unit Price
      3.8, // Preferred Supplier
      2.3, // Remarks
    ];
    const weightSum = weights.reduce((a, b) => a + b, 0);
    const colW = [
      snColWidth,
      ...weights.map((w) => (remainingWidth * w) / weightSum),
    ];

    const columnStyles = {
      0: {
        cellWidth: colW[0],
        halign: "center",
        overflow: "visible",
        cellPadding: { top: 1.4, right: 0.6, bottom: 1.4, left: 0.6 },
      },
      1: { cellWidth: colW[1] },
      2: { cellWidth: colW[2] },
      3: { cellWidth: colW[3], halign: "center" },
      4: { cellWidth: colW[4], halign: "center" },
      5: {
        cellWidth: colW[5],
        halign: "right",
        overflow: "visible",
        cellPadding: { top: 1.4, right: 1, bottom: 1.4, left: 0.6 },
      },
      6: {
        cellWidth: colW[6],
        halign: "right",
        overflow: "visible",
        cellPadding: { top: 1.4, right: 1, bottom: 1.4, left: 0.6 },
      },
      7: {
        cellWidth: colW[7],
        halign: "right",
        overflow: "visible",
        cellPadding: { top: 1.4, right: 1, bottom: 1.4, left: 0.6 },
      },
      8: {
        cellWidth: colW[8],
        halign: "right",
        overflow: "visible",
        cellPadding: { top: 1.4, right: 1, bottom: 1.4, left: 0.6 },
      },
      9: { cellWidth: colW[9] },
      10: { cellWidth: colW[10] },
    };

    tableHead[0] = tableHead[0].map((label, index) =>
      formatHeaderLabel(label, colW[index]),
    );

    // Draw table. Column headers repeat on later pages, below the continuation band.
    // Page 1 keeps startY: HEADER_H (margin.top applies only after the first page).
    headerEngine.drawHeader(doc, ctx);

    doc.autoTable({
      theme: "grid",
      showHead: "everyPage",
      head: tableHead,
      body: tableBody,
      startY: HEADER_H,
      margin: {
        top: margin + CONT_HEADER_H,
        left: margin,
        right: margin,
        bottom: FOOTER_H,
      },
      styles: {
        fontSize: 7.6,
        cellPadding: 1.45,
        overflow: "linebreak",
        valign: "middle",
        lineWidth: 0.2,
        lineColor: 0,
        textColor: 0,
      },
      headStyles: {
        fillColor: [245, 245, 245],
        textColor: 0,
        fontStyle: "bold",
        lineWidth: 0.2,
        lineColor: 0,
        fontSize: 7.6,
        halign: "center",
        valign: "middle",
      },
      columnStyles,
      didDrawPage: (data) => {
        if (data.pageNumber > 1) drawContinuationHeader(doc, ctx);
      },
    });

    // Signature block on last page; add new page if insufficient space.
    // autoTable didDrawPage does not run for a page added only for signatures.
    const tablePages = doc.internal.getNumberOfPages();
    doc.setPage(tablePages);
    const pageHeight = doc.internal.pageSize.getHeight();
    let sigY = doc.lastAutoTable.finalY + 16;
    if (sigY + 28 > pageHeight - FOOTER_H) {
      doc.addPage("a4", "landscape");
      drawContinuationHeader(doc, ctx);
      sigY = margin + CONT_HEADER_H + 20;
    }

    const colWidth = (pageWidth - 2 * margin) / 3;
    doc.setDrawColor(0).setLineWidth(0.2);
    doc.line(margin, sigY, margin + colWidth - 5, sigY);
    doc.line(margin + colWidth + 5, sigY, margin + 2 * colWidth, sigY);
    doc.line(margin + 2 * colWidth + 5, sigY, pageWidth - margin, sigY);

    doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(0);
    const sigCenters = [
      margin + colWidth / 2,
      margin + colWidth + colWidth / 2,
      margin + 2 * colWidth + colWidth / 2,
    ];
    const sigBlocks = [
      ["Prepared / Requested By", "Designation"],
      ["Verified By", "Supervisor / Floor Manager"],
      ["Approved By", "Unit Head / Manager"],
    ];
    sigBlocks.forEach(([title, subtitle], i) => {
      doc.text(title, sigCenters[i], sigY + 4, { align: "center" });
      doc.text(subtitle, sigCenters[i], sigY + 8.5, { align: "center" });
    });

    // Stamp the footer once, after every page (including a signature page) exists.
    const finalTotalPages = doc.internal.getNumberOfPages();
    for (let i = 1; i <= finalTotalPages; i++) {
      doc.setPage(i);
      drawPageFooter(doc, ctx, i, finalTotalPages);
    }

    // Save PDF
    doc.save(`${indentNumber || "PR"}.pdf`);
    rememberRecent(recentEntryKey("requestedBy"), requestedBy);
    rememberRecent(recentEntryKey("contactDetails"), contactDetails);

    toast("PDF exported successfully", "success");
    closeExportIndentModal();
  } catch (err) {
    toast(`Export error: ${err.message}`, "error");
  } finally {
    btn.disabled = false;
    btn.innerHTML = `${iconSvg("document")}Export PDF`;
  }
}

// ─── INDENT CREATION ─────────────────────────────────────────────────────────

function openCreateIndentModal() {
  if (!canPerformEditAction("Create indent")) return;
  const backdrop = qs("createIndentModalBackdrop");
  backdrop.classList.add("show");
  backdrop.setAttribute("aria-hidden", "false");
  requestAnimationFrame(() => qs("ciIndentNumber")?.focus());
  qs("ciIndentDate").value = new Date().toISOString().slice(0, 10);
  qs("ciIndentNumber").value = "";
  qs("ciMaterialClass").value = "";
  qs("ciNotes").value = "";
}

function closeCreateIndentModal() {
  hideModalBackdrop(qs("createIndentModalBackdrop"), [qs("iBtnNewDraft")]);
}

async function saveCreateIndent() {
  if (!canPerformEditAction("Create indent")) return;
  const indentDate = qs("ciIndentDate").value;
  if (!indentDate) {
    toast("Indent date is required.", "error");
    return;
  }
  const indentNumber = (qs("ciIndentNumber").value || "").trim() || null;
  const materialClassIdRaw = qs("ciMaterialClass").value;
  const materialClassId = materialClassIdRaw
    ? Number(materialClassIdRaw)
    : null;
  const notes = (qs("ciNotes").value || "").trim() || null;

  setLoading(true);
  const { data, error } = await supabase.rpc("proc_indent_create", {
    p_indent_number: indentNumber,
    p_indent_date: indentDate,
    p_material_class_id: materialClassId,
    p_generation_filters: null,
    p_notes: notes,
  });
  setLoading(false);
  if (error) {
    toast(pecWriterErrorText("Create indent failed", error), "error");
    return;
  }
  toast(
    "Indent created. Action Queue recommendations and the Vendor-wise Buying List are built from published snapshots and may not show its lines yet. Manual vendor selection is not affected.",
    "success",
  );
  closeCreateIndentModal();
  await loadIndents();
  // Auto-select the new indent (by indent_id returned from RPC or first row)
  const newId = data?.indent_id ?? data;
  if (newId) {
    const found = state.indentsRows.find((r) => r.indent_id === newId);
    if (found) {
      renderIndents();
      openIndentViewModal(found);
    }
  }
}

async function openIndentFromPrModal(options = {}) {
  if (!canPerformEditAction("Create indent from PR")) return;
  const { preselectedPrId = null } = options;
  // Load active PRs
  setLoading(true);
  let data;
  try {
    data = await rpcPecPrHeaders();
    data = (data || [])
      .filter((pr) => String(pr.status || "") === "active")
      .sort((a, b) => compareStrAsc(a.pr_number, b.pr_number));
  } catch (error) {
    setLoading(false);
    toast(`Failed to load PRs: ${pecErrText(error)}`, "error");
    return;
  }
  setLoading(false);

  const pick = qs("ifpPrPick");
  pick.innerHTML = "";
  for (const pr of data || []) {
    const opt = document.createElement("option");
    opt.value = String(pr.pr_id);
    opt.textContent = `${pr.pr_number} | ${pr.effective_from_date ?? ""} | Class: ${prClassText(pr)} | Scope: ${prScopeText(pr)}`;
    pick.appendChild(opt);
  }
  if (!pick.options.length) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "No active PRs found";
    pick.appendChild(opt);
  }
  if (preselectedPrId) {
    pick.value = String(preselectedPrId);
  }
  qs("ifpIndentNumber").value = "";
  const backdrop = qs("indentFromPrModalBackdrop");
  backdrop.classList.add("show");
  backdrop.setAttribute("aria-hidden", "false");
  requestAnimationFrame(() => qs("ifpPrPick")?.focus());
}

function closeIndentFromPrModal() {
  hideModalBackdrop(qs("indentFromPrModalBackdrop"), [qs("iBtnFromPR")]);
}

async function saveIndentFromPr() {
  if (!canPerformEditAction("Create indent from PR")) return;
  const prId = Number(qs("ifpPrPick").value || 0);
  if (!prId) {
    toast("Select a PR.", "error");
    return;
  }
  const indentNumber = (qs("ifpIndentNumber").value || "").trim() || null;
  setLoading(true);
  const { data, error } = await supabase.rpc("proc_indent_create_from_pr", {
    p_pr_id: prId,
    p_indent_number: indentNumber,
  });
  setLoading(false);
  if (error) {
    toast(pecWriterErrorText("Create from PR failed", error), "error");
    return;
  }
  toast(
    "Indent created from PR. Action Queue recommendations and the Vendor-wise Buying List are built from published snapshots and may not show its lines yet. Manual vendor selection is not affected.",
    "success",
  );
  closeIndentFromPrModal();
  if (qs("prViewModalBackdrop")?.classList.contains("show")) {
    closePrViewModal();
  }
  await loadIndents();
  const newId = data?.indent_id ?? data;
  if (newId) {
    const found = state.indentsRows.find((r) => r.indent_id === newId);
    if (found) {
      renderIndents();
      openIndentViewModal(found);
    }
  }
}

// ─── INDENT LINE ADD / EDIT ───────────────────────────────────────────────────

// ─── Stock Item Picker ────────────────────────────────────────────────────────

function debounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

async function fetchUomCode(uomId) {
  if (!uomId) return "—";
  const { data } = await supabase
    .from("inv_uom")
    .select("code")
    .eq("id", uomId)
    .single();
  return data?.code ?? String(uomId);
}

let _pickerOnSelect = null;
let _pickerClassFilter = null;

function openStockItemPicker({ materialClassId, onSelect }) {
  _pickerOnSelect = onSelect;
  _pickerClassFilter = materialClassId || null;
  qs("stockPickerSearch").value = "";
  qs("stockPickerStatus").textContent = "Type to search…";
  qs("stockPickerTable").style.display = "none";
  qs("stockPickerTbody").innerHTML = "";
  const backdrop = qs("stockPickerModalBackdrop");
  backdrop.classList.add("show");
  backdrop.setAttribute("aria-hidden", "false");
  setTimeout(() => qs("stockPickerSearch").focus(), 50);
}
void openStockItemPicker;

function closeStockItemPicker() {
  hideModalBackdrop(qs("stockPickerModalBackdrop"));
}

// Item pickers: name, code or Tally alias. The text is quoted, so commas and brackets in it are
// searched for rather than read as filter syntax. Without the alias answer it is a name/code search.
async function itemPickerFilter(q, { idCol, nameCol, codeCol, classId }) {
  const like = `"%${q.replace(/["\\]/g, "\\$&")}%"`;
  const terms = [`${nameCol}.ilike.${like}`, `${codeCol}.ilike.${like}`];
  try {
    const { data, error } = await supabase.rpc("proc_pec_item_ids_by_alias", {
      p_q: q,
      p_material_class_id: classId ? Number(classId) : null,
    });
    if (!error && Array.isArray(data) && data.length) terms.push(`${idCol}.in.(${data.map(Number).join(",")})`);
  } catch { /* name and code still work */ }
  return terms.join(",");
}
const CLASSED_ITEM_COLS = { idCol: "stock_item_id", nameCol: "name", codeCol: "code" };

async function runStockPickerSearch(query) {
  const status = qs("stockPickerStatus");
  const q = (query || "").trim();
  if (q.length < 1) {
    status.textContent = "Type to search…";
    qs("stockPickerTable").style.display = "none";
    return;
  }
  status.textContent = "Searching…";
  let req = supabase
    .from("v_inv_stock_item_with_class")
    .select(
      [
        "stock_item_id",
        "code",
        "name",
        "default_uom_id",
        "active",
        "category_id",
        "category_code",
        "category_label",
      ].join(","),
    )
    .eq("active", true)
    .or(await itemPickerFilter(q, { ...CLASSED_ITEM_COLS, classId: _pickerClassFilter }))
    .order("name", { ascending: true })
    .limit(50);
  if (_pickerClassFilter) req = req.eq("category_id", _pickerClassFilter);
  const { data, error } = await req;
  if (error) {
    status.textContent = `Error: ${error.message}`;
    return;
  }
  const rows = data || [];
  status.textContent = `${rows.length} result${rows.length !== 1 ? "s" : ""}`;
  const tbody = qs("stockPickerTbody");
  tbody.innerHTML = "";
  if (rows.length === 0) {
    qs("stockPickerTable").style.display = "none";
    return;
  }
  qs("stockPickerTable").style.display = "";
  for (const item of rows) {
    const classLabel =
      displayMaterialClassCode(item.category_code) ||
      (item.category_id === 1
        ? "RM"
        : item.category_id === 2
          ? "PM"
          : item.category_id === 5
            ? "IND"
            : String(item.category_id ?? ""));
    const tr = document.createElement("tr");
    tr.style.cursor = "pointer";
    tr.innerHTML = `<td><b>${esc(item.code ?? "")}</b></td><td>${itemNames.html(item.stock_item_id, item.name)}</td><td>${esc(classLabel)}</td>`;
    tr.addEventListener("click", () => {
      closeStockItemPicker();
      if (_pickerOnSelect)
        _pickerOnSelect({
          stock_item_id: item.stock_item_id,
          code: item.code,
          name: item.name,
          default_uom_id: item.default_uom_id,
          category_id: item.category_id,
          category_code: item.category_code,
          category_label: item.category_label,
        });
    });
    tbody.appendChild(tr);
  }
}

function wireAddPrLineItemSearch() {
  const input = qs("prAddLineItemSearch");
  const results = qs("prAddLineItemResults");
  const backdrop = qs("prAddLineModalBackdrop");
  if (!input || !results || !backdrop) return;

  let _timer = null;
  let searchSeq = 0;
  let currentItems = [];
  let highlighted = -1;

  function getOptionEls() {
    return Array.from(results.querySelectorAll("li:not(.no-results)"));
  }

  function setHighlight(idx) {
    const els = getOptionEls();
    if (!els.length) return;
    highlighted = Math.max(0, Math.min(idx, els.length - 1));
    els.forEach((el, i) => {
      if (i === highlighted) {
        el.setAttribute("aria-selected", "true");
        el.scrollIntoView({ block: "nearest" });
      } else {
        el.removeAttribute("aria-selected");
      }
    });
  }

  async function selectItem(item) {
    searchSeq += 1;
    backdrop.dataset.stockItemId = String(item.stock_item_id);
    backdrop.dataset.uomId = String(item.default_uom_id ?? "");
    input.value = `${item.code} — ${itemNames.text(item.stock_item_id, item.name)}`;
    currentItems = [];
    highlighted = -1;
    results.innerHTML = "";
    results.classList.remove("show");
    input.setAttribute("aria-expanded", "false");
    qs("prAddLineUomText").textContent = await fetchUomCode(
      item.default_uom_id,
    );
  }

  async function doSearch(q) {
    q = (q || "").trim();
    highlighted = -1;
    currentItems = [];
    if (q.length < 1) {
      results.innerHTML = "";
      results.classList.remove("show");
      input.setAttribute("aria-expanded", "false");
      return;
    }
    const seq = searchSeq;
    const classVal = qs("prAddLineClass").value || null;
    const filter = await itemPickerFilter(q, { ...CLASSED_ITEM_COLS, classId: classVal });
    if (seq !== searchSeq) return;
    let req = supabase
      .from("v_inv_stock_item_with_class")
      .select(
        "stock_item_id,code,name,default_uom_id,category_code,category_id",
      )
      .eq("active", true)
      .or(filter)
      .order("name", { ascending: true })
      .limit(50);
    if (classVal) req = req.eq("category_id", Number(classVal));
    const { data, error } = await req;
    await itemNames.ensure((data || []).map((r) => r.stock_item_id));
    if (seq !== searchSeq) return; // a newer search, a choice or a class change has started
    results.innerHTML = "";
    if (error) {
      const li = document.createElement("li");
      li.className = "no-results";
      li.textContent = `Error: ${error.message}`;
      results.appendChild(li);
      results.classList.add("show");
      input.setAttribute("aria-expanded", "true");
      return;
    }
    const rows = data || [];
    if (rows.length === 0) {
      const li = document.createElement("li");
      li.className = "no-results";
      li.textContent = "No items found";
      results.appendChild(li);
      results.classList.add("show");
      input.setAttribute("aria-expanded", "true");
      return;
    }
    currentItems = rows;
    rows.forEach((item, idx) => {
      const classLabel =
        canonicalMaterialClassCode(item.category_code) ||
        String(item.category_id ?? "");
      const li = document.createElement("li");
      li.setAttribute("role", "option");
      li.dataset.idx = String(idx);
      li.innerHTML = `<b>${esc(item.code ?? "")}</b> \u2014 ${esc(itemNames.text(item.stock_item_id, item.name))} <span style="font-size:11px">${esc(classLabel)}</span>`;
      li.addEventListener("mousedown", (e) => {
        e.preventDefault();
        selectItem(item);
      });
      results.appendChild(li);
    });
    results.classList.add("show");
    input.setAttribute("aria-expanded", "true");
  }

  input.addEventListener("input", (e) => {
    clearTimeout(_timer);
    searchSeq += 1;
    backdrop.dataset.stockItemId = "";
    backdrop.dataset.uomId = "";
    qs("prAddLineUomText").textContent = "\u2014";
    _timer = setTimeout(() => doSearch(e.target.value), 250);
  });

  input.addEventListener("blur", () => {
    setTimeout(() => {
      results.classList.remove("show");
      input.setAttribute("aria-expanded", "false");
      highlighted = -1;
    }, 150);
  });

  input.addEventListener("keydown", (e) => {
    const open = results.classList.contains("show");
    const els = getOptionEls();

    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open || !els.length) return;
      setHighlight(highlighted < 0 ? 0 : highlighted + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!open || !els.length) return;
      setHighlight(highlighted <= 0 ? els.length - 1 : highlighted - 1);
    } else if (e.key === "Enter") {
      if (open && highlighted >= 0 && currentItems[highlighted]) {
        e.preventDefault();
        selectItem(currentItems[highlighted]);
      }
    } else if (e.key === "Escape") {
      if (open) {
        results.classList.remove("show");
        input.setAttribute("aria-expanded", "false");
        highlighted = -1;
        e.stopPropagation(); // close dropdown only; don't bubble to modal handler
      }
      // dropdown already closed → let ESC bubble to the modal ESC handler
    }
  });

  qs("prAddLineClass")?.addEventListener("change", () => {
    searchSeq += 1;
    backdrop.dataset.stockItemId = "";
    backdrop.dataset.uomId = "";
    input.value = "";
    currentItems = [];
    highlighted = -1;
    results.innerHTML = "";
    results.classList.remove("show");
    qs("prAddLineUomText").textContent = "\u2014";
  });
}

function wireAddIndentLineItemSearch() {
  const input = qs("ialItemSearch");
  const results = qs("ialItemResults");
  const helper = qs("ialItemHelper");
  const backdrop = qs("indentAddLineModalBackdrop");
  if (!input || !results || !backdrop) return;

  let timer = null;
  let searchSeq = 0;
  let currentItems = [];
  let highlighted = -1;

  function getOptionEls() {
    return Array.from(results.querySelectorAll("li:not(.no-results)"));
  }

  function setHighlight(idx) {
    const els = getOptionEls();
    if (!els.length) return;
    highlighted = Math.max(0, Math.min(idx, els.length - 1));
    els.forEach((el, i) => {
      if (i === highlighted) {
        el.setAttribute("aria-selected", "true");
        el.scrollIntoView({ block: "nearest" });
      } else {
        el.removeAttribute("aria-selected");
      }
    });
  }

  async function selectItem(item) {
    if (!item.default_uom_id) {
      toast("This stock item has no default UOM and cannot be added.", "error");
      return;
    }

    searchSeq += 1;
    backdrop.dataset.stockItemId = String(item.stock_item_id);
    backdrop.dataset.uomId = String(item.default_uom_id);
    backdrop.dataset.uomCode = item.default_uom_code || "";

    const code = item.stock_item_code ?? "";
    const name = itemNames.text(item.stock_item_id, item.stock_item_name);
    input.value = code ? `${code} — ${name}` : name;

    currentItems = [];
    highlighted = -1;
    results.innerHTML = "";
    results.classList.remove("show");
    input.setAttribute("aria-expanded", "false");

    qs("ialUomText").textContent =
      item.default_uom_code ||
      (await fetchUomCode(item.default_uom_id));

    const indentClass = state.selectedIndent?.material_class_id ?? null;
    const selectedClass = qs("ialMaterialClass").value || "";
    const materialClassId =
      indentClass ||
      (selectedClass ? Number(selectedClass) : null) ||
      materialClassIdFromCategoryCode(item.category_code);

    if (materialClassId) {
      backdrop.dataset.materialClassId = String(materialClassId);
      if (!indentClass && selectedClass) {
        qs("ialMaterialClass").value = String(materialClassId);
      }
    }

    if (indentClass || selectedClass || materialClassId) {
      qs("ialMaterialClass").disabled = true;
    }

    if (helper) helper.textContent = "Item selected, UOM auto-filled.";
  }

  async function doSearch(q) {
    q = (q || "").trim();
    highlighted = -1;
    currentItems = [];
    if (q.length < 1) {
      results.innerHTML = "";
      results.classList.remove("show");
      input.setAttribute("aria-expanded", "false");
      return;
    }

    const indentClass = state.selectedIndent?.material_class_id ?? null;
    const classVal = indentClass || qs("ialMaterialClass").value || null;
    if (!classVal) {
      results.innerHTML = "";
      const li = document.createElement("li");
      li.className = "no-results";
      li.textContent = "Select a material class first.";
      results.appendChild(li);
      results.classList.add("show");
      input.setAttribute("aria-expanded", "true");
      return;
    }

    const seq = searchSeq;
    const filter = await itemPickerFilter(q, { idCol: "stock_item_id", nameCol: "stock_item_name", codeCol: "stock_item_code", classId: classVal });
    if (seq !== searchSeq) return;
    let req = supabase
      .from("v_stock_item_picker")
      .select(
        // Retained server contract columns: is_plm is not a user-facing class code.
        "stock_item_id,stock_item_code,stock_item_name,default_uom_id,default_uom_code,category_code,is_rm,is_plm,is_ind",
      )
      .eq("active", true)
      .or(filter)
      .order("stock_item_name", { ascending: true })
      .limit(50);

    const classFilter = getIndentMaterialClassPickerFilter(classVal);
    if (classFilter) req = req.eq(classFilter.column, classFilter.value);

    const { data, error } = await req;
    await itemNames.ensure((data || []).map((r) => r.stock_item_id));
    if (seq !== searchSeq) return; // a newer search, a choice or a class change has started
    results.innerHTML = "";
    if (error) {
      const li = document.createElement("li");
      li.className = "no-results";
      li.textContent = `Error: ${error.message}`;
      results.appendChild(li);
      results.classList.add("show");
      input.setAttribute("aria-expanded", "true");
      return;
    }
    const rows = data || [];
    if (rows.length === 0) {
      const li = document.createElement("li");
      li.className = "no-results";
      li.textContent = "No items found";
      results.appendChild(li);
      results.classList.add("show");
      input.setAttribute("aria-expanded", "true");
      return;
    }
    currentItems = rows;
    rows.forEach((item, idx) => {
      const classLabel = canonicalMaterialClassCode(item.category_code ?? "");
      const li = document.createElement("li");
      li.setAttribute("role", "option");
      li.dataset.idx = String(idx);
      li.innerHTML = `<b>${esc(item.stock_item_code ?? "")}</b> — ${esc(itemNames.text(item.stock_item_id, item.stock_item_name))} <span style="font-size:11px">${esc(classLabel)}</span>`;
      li.addEventListener("mousedown", (e) => {
        e.preventDefault();
        selectItem(item);
      });
      results.appendChild(li);
    });
    results.classList.add("show");
    input.setAttribute("aria-expanded", "true");
  }

  input.addEventListener("input", (e) => {
    if (input.disabled) return;
    clearTimeout(timer);
    searchSeq += 1;
    backdrop.dataset.stockItemId = "";
    backdrop.dataset.uomId = "";
    backdrop.dataset.uomCode = "";
    backdrop.dataset.materialClassId = "";
    qs("ialUomText").textContent = "—";
    if (helper) helper.textContent = "Type to search and pick a stock item.";
    timer = setTimeout(() => doSearch(e.target.value), 250);
  });

  input.addEventListener("blur", () => {
    setTimeout(() => {
      results.classList.remove("show");
      input.setAttribute("aria-expanded", "false");
      highlighted = -1;
    }, 150);
  });

  input.addEventListener("keydown", (e) => {
    if (input.disabled) return;
    const open = results.classList.contains("show");
    const els = getOptionEls();

    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open || !els.length) return;
      setHighlight(highlighted < 0 ? 0 : highlighted + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!open || !els.length) return;
      setHighlight(highlighted <= 0 ? els.length - 1 : highlighted - 1);
    } else if (e.key === "Enter") {
      if (open && highlighted >= 0 && currentItems[highlighted]) {
        e.preventDefault();
        selectItem(currentItems[highlighted]);
      }
    } else if (e.key === "Escape") {
      if (open) {
        results.classList.remove("show");
        input.setAttribute("aria-expanded", "false");
        highlighted = -1;
        e.stopPropagation();
      }
    }
  });

  qs("ialMaterialClass")?.addEventListener("change", () => {
    if (input.disabled) return;
    searchSeq += 1;
    backdrop.dataset.stockItemId = "";
    backdrop.dataset.uomId = "";
    backdrop.dataset.uomCode = "";
    backdrop.dataset.materialClassId = "";
    input.value = "";
    currentItems = [];
    highlighted = -1;
    results.innerHTML = "";
    results.classList.remove("show");
    input.setAttribute("aria-expanded", "false");
    qs("ialUomText").textContent = "—";
    if (helper) helper.textContent = "Type to search and pick a stock item.";
  });
}

function wireStockItemPicker() {
  qs("btnStockPickerClose").addEventListener("click", closeStockItemPicker);
  qs("btnIndentAddLineClose")?.addEventListener("click", closeIndentAddLineModal);
  qs("stockPickerModalBackdrop").addEventListener("click", (e) => {
    if (e.target.id === "stockPickerModalBackdrop") closeStockItemPicker();
  });
  qs("stockPickerSearch").addEventListener(
    "input",
    debounce((e) => runStockPickerSearch(e.target.value), 250),
  );
}

function openIndentAddLineModal(existingLine) {
  if (!canPerformEditAction(existingLine ? "Edit indent line" : "Add indent line")) return;
  const backdrop = qs("indentAddLineModalBackdrop");
  const indent = state.selectedIndent;
  if (!existingLine && !canAddIndentLine(indent)) {
    toast(indentAddLineDeniedMessage(indent), "error");
    return;
  }
  if (existingLine && !canEditExistingIndentLineQty(indent, existingLine)) {
    toast("This line's quantity cannot be corrected on this indent.", "error");
    return;
  }

  const itemInput = qs("ialItemSearch");
  const itemResults = qs("ialItemResults");
  const itemHelper = qs("ialItemHelper");
  const needsReason =
    indent && (indent.status === "approved" || indent.status === "issued");
  qs("ialReasonReq").style.display = needsReason ? "" : "none";
  qs("ialTitle").textContent = existingLine
    ? "Edit Line Qty"
    : "Add Indent Line";

  // Material class: derive from indent if set, else show selector
  const indentClass = indent?.material_class_id ?? null;
  const classRow = qs("ialClassRow");
  const classSelect = qs("ialMaterialClass");
  if (indentClass) {
    classRow.style.display = "none";
    classSelect.value = String(indentClass);
    classSelect.disabled = true;
  } else {
    classRow.style.display = "";
    classSelect.value = "";
    classSelect.disabled = false;
  }

  // Reset state
  backdrop.dataset.stockItemId = "";
  backdrop.dataset.uomId = "";
  backdrop.dataset.uomCode = "";
  backdrop.dataset.materialClassId = "";
  backdrop.dataset.existingLineId = "";
  itemInput.value = "";
  itemInput.disabled = false;
  itemInput.setAttribute("aria-expanded", "false");
  itemResults.innerHTML = "";
  itemResults.classList.remove("show");
  qs("ialUomText").textContent = "—";
  qs("ialQty").value = "";
  qs("ialReason").value = "";
  if (itemHelper)
    itemHelper.textContent = indentClass
      ? "Type to search and pick a stock item."
      : "Select material class, then search for a stock item.";

  if (existingLine) {
    // In edit mode: lock item, only allow qty change
    backdrop.dataset.stockItemId = String(existingLine.stock_item_id ?? "");
    backdrop.dataset.uomId = String(existingLine.uom_id ?? "");
    backdrop.dataset.uomCode = existingLine.uom_code ?? "";
    backdrop.dataset.materialClassId = String(
      existingLine.material_class_id ??
        indent?.material_class_id ??
        materialClassIdFromCategoryCode(existingLine.material_class_code) ??
        "",
    );
    backdrop.dataset.existingLineId = String(existingLine.indent_line_id ?? "");
    const itemCode = existingLine.stock_item_code ?? existingLine.code ?? "";
    const itemName = itemNames.text(existingLine.stock_item_id, existingLine.stock_item_name);
    itemInput.value = itemCode
      ? `${itemCode} — ${itemName}`
      : itemName || `Item #${existingLine.stock_item_id}`;
    itemInput.disabled = true;
    itemInput.setAttribute("aria-expanded", "false");
    qs("ialUomText").textContent = existingLine.uom_code ?? "—";
    qs("ialQty").value = existingLine.requested_qty ?? "";
    qs("ialMaterialClass").disabled = true;
    if (itemHelper)
      itemHelper.textContent = "Item locked in edit mode; UOM shown.";
  }

  backdrop.classList.add("show");
  backdrop.setAttribute("aria-hidden", "false");

  if (!existingLine) {
    setTimeout(() => itemInput.focus(), 50);
  }
}

function closeIndentAddLineModal() {
  hideModalBackdrop(qs("indentAddLineModalBackdrop"), [qs("iBtnAddLine")]);
}

async function saveIndentAddLine() {
  if (!canPerformEditAction("Save indent line")) return;
  if (!state.selectedIndent) {
    toast("No indent selected.", "error");
    return;
  }
  const backdrop = qs("indentAddLineModalBackdrop");
  // Two distinct operations share this modal; each is checked on its own rule
  // at SAVE time too (a stale/forced modal can never create a new line on an
  // approved/issued indent).
  const existingLineId = Number(backdrop.dataset.existingLineId || 0);
  if (existingLineId) {
    const line = state.selectedIndentLine;
    if (
      !canEditExistingIndentLineQty(state.selectedIndent, line) ||
      Number(line.indent_line_id) !== existingLineId ||
      Number(backdrop.dataset.stockItemId) !== Number(line.stock_item_id) ||
      Number(backdrop.dataset.uomId) !== Number(line.uom_id)
    ) {
      toast("This line's quantity cannot be corrected on this indent.", "error");
      return;
    }
  } else if (!canAddIndentLine(state.selectedIndent)) {
    toast(indentAddLineDeniedMessage(state.selectedIndent), "error");
    return;
  }

  const indentId = state.selectedIndent.indent_id;
  const stockItemId = Number(backdrop.dataset.stockItemId || "0");
  const uomId = Number(backdrop.dataset.uomId || "0");
  const qty = Number((qs("ialQty").value || "").trim());
  const reason = (qs("ialReason").value || "").trim() || null;

  const indentClass = state.selectedIndent.material_class_id ?? null;
  const materialClassId = Number(
    indentClass ||
      backdrop.dataset.materialClassId ||
      qs("ialMaterialClass").value ||
      0,
  );

  if (!materialClassId) {
    toast("Material class is required.", "error");
    return;
  }
  if (!stockItemId) {
    toast("Select a stock item.", "error");
    return;
  }
  if (!uomId) {
    toast("UOM could not be determined. Re-select the stock item.", "error");
    return;
  }
  if (!qty || qty <= 0) {
    toast("Requested quantity must be greater than zero.", "error");
    return;
  }
  const needsReason =
    state.selectedIndent.status === "approved" ||
    state.selectedIndent.status === "issued";
  if (needsReason && !reason) {
    toast("Reason is required for approved/issued indents.", "error");
    return;
  }

  setLoading(true);
  const { error } = await supabase.rpc("proc_indent_add_line", {
    p_indent_id: indentId,
    p_material_class_id: materialClassId,
    p_stock_item_id: stockItemId,
    p_uom_id: uomId,
    p_requested_qty: qty,
    p_reason: reason,
  });
  setLoading(false);
  if (error) {
    toast(mapIndentLineSaveError(error), "error");
    return;
  }
  toast("Line added to indent.", "success");
  closeIndentAddLineModal();
  state.selectedIndentLine = null;
  const btnEditQty = qs("iBtnEditLineQty");
  if (btnEditQty) btnEditQty.disabled = true;
  await afterIndentLineSaved(indentId);
}

// ─── PR TAB ───────────────────────────────────────────────────────────────────

function renderPrHeaders() {
  const tbody = qs("prTbody");
  tbody.innerHTML = "";
  if (!state.prRows.length) {
    const failed = prFeed.state.error;
    if (failed) renderFeedErrorState(tbody, 7, "Purchase requisitions", failed, () => prFeed.retry());
    else renderTableStateRow(tbody, 7, "empty", "No purchase requisitions match the current filters.", "Clear the search or filters, or generate a draft PR.");
  }
  for (const row of state.prRows) {
    const tr = document.createElement("tr");
    tr.style.cursor = "pointer";
    if (state.selectedPr?.pr_id === row.pr_id) {
      tr.style.background = "rgba(10,100,200,.06)";
    }
    const horizonStr = horizonLabel(row.horizon_start_month, row.horizon_end_month);
    tr.innerHTML = `
      <td>${esc(row.pr_number ?? "")}</td>
      <td><span class="pill ${statusPillClass(row.status)}">${esc(row.status ?? "")}</span></td>
      <td>${esc(row.effective_from_date ?? "")}</td>
      <td>${esc(horizonStr)}</td>
      <td>${esc(prClassText(row))}</td>
      <td>${esc(prScopeText(row))}</td>
      <td>${fmt(row.line_count ?? "")}</td>
    `;
    tr.addEventListener("click", () => {
      openPrViewModal(row);
      renderPrHeaders();
    });
    tbody.appendChild(tr);
  }
  const total = Number.isFinite(state.prTotal) ? state.prTotal : state.prRows.length;
  qs("prMeta").textContent = `${total} PR${total !== 1 ? "s" : ""}`;
  updateTabCount("tabCountPr", total);
}

const prFeed = createFeed({
  name: "pr",
  scrollId: "prScroll",
  pageSize: () => state.pageSize,
  snapshotParams: () => ({
    status: qs("prFilterStatus").value,
    classId: qs("prFilterClass").value,
    q: (qs("prSearch").value || "").trim(),
  }),
  fetchPage: ({ params, limit, offset, signal }) =>
    rpcPecPrHeadersPaged({ ...params, limit, offset, signal }),
  keyOf: (r) => r.pr_id,
  onUpdate: (f) => {
    state.prRows = f.rows;
    state.prTotal = f.total;
    if (f.error && !f.rows.length) {
      toast(`Failed to load PRs: ${pecErrText(f.error)}`, "error");
    }
    renderPrHeaders();
  },
});

async function loadPrHeaders() {
  setTabTableLoading("pr", true);
  try {
    await prFeed.reset();
  } finally {
    setTabTableLoading("pr", false);
  }
}

function renderPrLineRowHtml(row, isDraft) {
  const isEditable = isDraft && canWriteModule();
  const requestedQtyNum = Number(row.requested_qty || 0);
  const deltaQtyNum = Number(row.manual_delta_qty || 0);
  const finalQtyNum = requestedQtyNum + deltaQtyNum;
  const reasonText = row.manual_reason ?? "";
  return `
    <tr data-pr-line-id="${esc(row.pr_line_id)}" ${isEditable ? "" : 'class="locked-row"'}>
      <td>${itemNames.html(row.stock_item_id, row.stock_item_name ?? row.stock_item_code ?? row.code ?? String(row.stock_item_id ?? ""))}</td>
      <td>${esc(
        displayMaterialClassCode(row.material_class_code) ||
          row.category_label ||
          row.subcategory_label ||
          "",
      )}</td>
      <td>${esc(row.uom_code ?? "")}</td>
      <td>${fmtQty(row.system_suggested_qty)}</td>
      <td>${fmtQty(requestedQtyNum)}</td>
      <td data-col="delta">${fmtQty(deltaQtyNum)}</td>
      <td>
        ${
          isEditable
            ? `<input
                class="pr-line-inline-input qty"
                type="number"
                min="0"
                step="any"
                data-field="final_qty"
                data-line-id="${esc(row.pr_line_id)}"
                data-requested="${esc(requestedQtyNum)}"
                data-old="${esc(qtyInputValue(finalQtyNum))}"
                value="${esc(qtyInputValue(finalQtyNum))}"
              />`
            : `<span>${fmtQty(finalQtyNum)}</span>`
        }
      </td>
      <td>
        ${
          isEditable
            ? `<input
                class="pr-line-inline-input reason"
                type="text"
                data-field="reason"
                data-line-id="${esc(row.pr_line_id)}"
                data-old="${esc(reasonText)}"
                value="${esc(reasonText)}"
                placeholder="Reason (optional)"
              />`
            : `<span>${esc(reasonText)}</span>`
        }
      </td>
    </tr>`;
}

// Detail-line lists are bounded per document (one read), revealed in steps; the
// footer gives the same accessible "Load more" fallback as the server feeds.
const prLinesFooter = createFeedFooter({
  scrollId: "prLinesScroll",
  onMore: () => {
    const total = prLineFiltered.length;
    if (!total || prLineVisibleCount >= total) return;
    prLineVisibleCount = Math.min(prLineVisibleCount + prLinePageSize, total);
    renderPrLinesPage({ appendOnly: true });
  },
  onRetry: () => {},
});

function updatePrLinePagingUi(total) {
  const shown = total ? Math.min(prLineVisibleCount, total) : 0;
  prLinesFooter.paint({ loaded: shown, total, loading: false, error: null, ended: shown >= total, capped: false, loadedOnce: total > 0 });
}

function resetPrLinesInfiniteScroll(resetScrollTop = true) {
  prLineVisibleCount = Math.max(0, prLinePageSize);
  if (!resetScrollTop) return;
  const scroller = qs("prLinesScroll");
  if (scroller) scroller.scrollTop = 0;
}

function maybeLoadMorePrLines() {
  const scroller = qs("prLinesScroll");
  if (!scroller) return;
  const total = prLineFiltered.length;
  if (!total || prLineVisibleCount >= total) return;
  const nearBottom =
    scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 80;
  if (!nearBottom) return;
  prLineVisibleCount = Math.min(prLineVisibleCount + prLinePageSize, total);
  renderPrLinesPage({ appendOnly: true });
}

function renderPrLinesPage(options = {}) {
  const { appendOnly = false } = options;
  const empty = qs("prLinesEmpty");
  const table = qs("prLinesTable");
  const tbody = qs("prLinesTbody");
  const isDraft = state.selectedPr?.status === "draft";
  const total = prLineFiltered.length;
  if (prLineVisibleCount <= 0) {
    prLineVisibleCount = Math.max(0, prLinePageSize);
  }
  const shown = total ? Math.min(prLineVisibleCount, total) : 0;
  const rows = shown ? prLineFiltered.slice(0, shown) : [];
  if (!total) {
    empty.style.display = "";
    empty.textContent = prLineAll.length
      ? "No matching lines."
      : "No lines for this PR.";
    table.style.display = "none";
    tbody.innerHTML = "";
    updatePrLinePagingUi(0);
    return;
  }
  empty.style.display = "none";
  table.style.display = "";
  const shouldAppend =
    appendOnly &&
    tbody.children.length > 0 &&
    tbody.children.length < rows.length &&
    Array.isArray(rows);
  if (shouldAppend) {
    const startAt = tbody.children.length;
    const appendRows = rows.slice(startAt);
    if (appendRows.length) {
      tbody.insertAdjacentHTML(
        "beforeend",
        appendRows.map((row) => renderPrLineRowHtml(row, isDraft)).join(""),
      );
    }
  } else {
    tbody.innerHTML = rows
      .map((row) => renderPrLineRowHtml(row, isDraft))
      .join("");
  }

  if (pendingPrQtyFocusLineId) {
    requestAnimationFrame(() => {
      const target = document.querySelector(
        `.pr-line-inline-input.qty[data-line-id="${pendingPrQtyFocusLineId}"]`,
      );
      if (target instanceof HTMLInputElement) {
        target.focus();
        target.select();
        target.scrollIntoView({ block: "nearest" });
      }
      pendingPrQtyFocusLineId = null;
    });
  }
  updatePrLinePagingUi(total);
}

function setInlineCellSaving(inputEl, saving) {
  if (!(inputEl instanceof HTMLInputElement)) return;
  inputEl.classList.toggle("is-saving", saving);
  if (saving) {
    inputEl.dataset.wasDisabled = inputEl.disabled ? "1" : "0";
    inputEl.disabled = true;
  } else if (inputEl.dataset.wasDisabled !== "1") {
    inputEl.disabled = false;
  }
}

async function commitFinalQty(
  prLineId,
  requestedQty,
  newFinalQty,
  currentReason,
) {
  if (!canWriteModule()) return;
  const row = prLineAll.find((item) => Number(item.pr_line_id) === prLineId);
  if (!row) return;
  const delta = Number(newFinalQty) - Number(requestedQty || 0);
  let reasonText = (currentReason || "").trim();
  const reasonInput = document.querySelector(
    `.pr-line-inline-input.reason[data-line-id="${prLineId}"]`,
  );
  if (delta === 0) {
    reasonText = "";
    if (reasonInput) reasonInput.value = "";
  } else if (!reasonText || pecIsAutoAdjustmentReason(reasonText)) {
    // Neutral, truthful default (previous -> new final quantity). A reason the operator typed
    // themselves is never replaced; an earlier auto-derived one is refreshed to the real change.
    const oldFinal = Number(row.requested_qty || 0) + Number(row.manual_delta_qty || 0);
    reasonText = pecManualAdjustmentReason(oldFinal, newFinalQty);
    if (reasonInput) reasonInput.value = reasonText;
  }
  // Use correct DB param names: p_manual_reason instead of p_reason
  const { error } = await supabase.rpc("proc_pr_set_manual_delta", {
    p_pr_line_id: prLineId,
    p_manual_delta_qty: delta,
    p_manual_reason: reasonText,
  });
  if (error) throw error;
  row.manual_delta_qty = delta;
  row.final_requested_qty = Number(newFinalQty);
  row.manual_reason = reasonText;
}

async function commitReason(prLineId, reasonText) {
  if (!canWriteModule()) return;
  const row = prLineAll.find((item) => Number(item.pr_line_id) === prLineId);
  if (!row) return;
  const currentDelta = Number(row.manual_delta_qty || 0);
  // If only the reason changed (final qty unchanged), call proc_pr_set_manual_reason
  if (!currentDelta) {
    const { error } = await supabase.rpc("proc_pr_set_manual_reason", {
      p_pr_line_id: prLineId,
      p_reason: (reasonText || "").trim(),
    });
    if (error) throw error;
    row.manual_reason = (reasonText || "").trim();
    return;
  }
  // If delta is nonzero, update both delta and reason (for completeness)
  const { error } = await supabase.rpc("proc_pr_set_manual_delta", {
    p_pr_line_id: prLineId,
    p_manual_delta_qty: currentDelta,
    p_manual_reason: (reasonText || "").trim(),
  });
  if (error) throw error;
  row.manual_reason = (reasonText || "").trim();
}

function setPrActiveQtyRow(inputEl) {
  const tbody = qs("prLinesTbody");
  if (!tbody) return;
  tbody
    .querySelectorAll("tr.pr-active-qty-row")
    .forEach((row) => row.classList.remove("pr-active-qty-row"));
  if (!(inputEl instanceof HTMLInputElement)) return;
  if (inputEl.dataset.field !== "final_qty") return;
  const row = inputEl.closest("tr");
  if (row) row.classList.add("pr-active-qty-row");
}

function focusAdjacentPrFinalQty(currentInput, direction) {
  if (!(currentInput instanceof HTMLInputElement)) return;
  if (currentInput.dataset.field !== "final_qty") return;
  const currentLineId = Number(currentInput.dataset.lineId || "0");
  if (
    !currentLineId ||
    !Array.isArray(prLineFiltered) ||
    !prLineFiltered.length
  ) {
    return;
  }

  const currentIndex = prLineFiltered.findIndex(
    (row) => Number(row.pr_line_id) === currentLineId,
  );
  if (currentIndex < 0) return;

  const targetIndex = currentIndex + direction;
  if (targetIndex < 0 || targetIndex >= prLineFiltered.length) return;

  const targetLineId = Number(prLineFiltered[targetIndex]?.pr_line_id || "0");
  if (!targetLineId) return;
  pendingPrQtyFocusLineId = targetLineId;

  if (targetIndex >= prLineVisibleCount) {
    prLineVisibleCount = Math.min(prLineFiltered.length, targetIndex + 1);
    renderPrLinesPage({ appendOnly: true });
  }

  requestAnimationFrame(() => {
    const target = document.querySelector(
      `.pr-line-inline-input.qty[data-line-id="${targetLineId}"]`,
    );
    if (target instanceof HTMLInputElement) {
      target.focus();
      target.select();
      target.scrollIntoView({ block: "nearest" });
      pendingPrQtyFocusLineId = null;
    }
  });
}

function wirePrLineTableActions() {
  const tbody = qs("prLinesTbody");
  if (!tbody || tbody.dataset.bound === "1") return;
  tbody.dataset.bound = "1";

  // --- Filter drawer (matches main pec-filter-* pattern) ---
  const filterBtn = qs("prLineFilterBtn");
  const filterDrawer = qs("prLineFilterDrawer");
  const filterSelect = qs("prLineFilterSelect");
  const filterBadge = qs("prLineFilterBadge");
  function syncPrLineFilterBadge() {
    const active = prLineFilterValue !== "all";
    if (filterBadge) filterBadge.style.display = active ? "" : "none";
    if (filterBtn) filterBtn.classList.toggle("pec-filter-btn--active", active);
  }


  if (filterSelect) {
    filterSelect.value = prLineFilterValue;
    filterSelect.addEventListener("change", () => {
      prLineFilterValue = filterSelect.value;
      syncPrLineFilterBadge();
      applyPrLineFiltersAndRender();
    });
  }
  const commitInlineEdit = async (inputEl) => {
    if (!(inputEl instanceof HTMLInputElement)) return false;
    if (inputEl.disabled) return false;
    if (!canPerformEditAction("Edit PR line")) return false;
    const rowId = Number(inputEl.dataset.lineId || "0");
    const field = inputEl.dataset.field || "";
    const row = prLineAll.find((item) => Number(item.pr_line_id) === rowId);
    if (!row || !field) return false;

    const oldValue = inputEl.dataset.old ?? "";
    const newValue = inputEl.value.trim();
    if (normalize(oldValue) === normalize(newValue)) return true;

    try {
      setInlineCellSaving(inputEl, true);
      if (field === "final_qty") {
        const newFinalQty = Number(newValue);
        if (!newValue || Number.isNaN(newFinalQty) || newFinalQty < 0) {
          throw new Error("Enter a valid final qty.");
        }
        const requestedQty = Number(
          inputEl.dataset.requested || row.requested_qty || 0,
        );
        const rowEl = inputEl.closest("tr");
        const reasonInput = rowEl?.querySelector('input[data-field="reason"]');
        const reasonText =
          reasonInput instanceof HTMLInputElement
            ? reasonInput.value.trim()
            : "";
        // commitFinalQty handles auto-fill/auto-clear of reason based on delta
        await commitFinalQty(rowId, requestedQty, newFinalQty, reasonText);
        inputEl.value = qtyInputValue(newFinalQty);
        inputEl.dataset.old = qtyInputValue(newFinalQty);
        // Sync reason input's data-old so change-detection stays accurate
        if (reasonInput instanceof HTMLInputElement) {
          reasonInput.dataset.old = reasonInput.value;
        }
      } else if (field === "reason") {
        await commitReason(rowId, newValue);
        inputEl.dataset.old = newValue;
      }
      renderPrLinesPage();
      return true;
    } catch (err) {
      inputEl.value = oldValue;
      const message = err?.message || "Save failed.";
      toast(message, "error");
      return false;
    } finally {
      setInlineCellSaving(inputEl, false);
    }
  };

  // Prefill the neutral Reason as soon as the quantity changes; never overwrite a typed reason.
  tbody.addEventListener("input", (e) => {
    const inputEl = e.target.closest('input[data-field="final_qty"]');
    if (!inputEl || !inputEl.value.trim()) return;
    const reasonInput = inputEl.closest("tr")?.querySelector('input[data-field="reason"]');
    const newFinal = Number(inputEl.value);
    if (!(reasonInput instanceof HTMLInputElement) || Number.isNaN(newFinal) || newFinal < 0) return;
    const current = reasonInput.value.trim();
    if (current && !pecIsAutoAdjustmentReason(current)) return;
    const requested = Number(inputEl.dataset.requested || 0);
    reasonInput.value = newFinal === requested
      ? ""
      : pecManualAdjustmentReason(Number(inputEl.dataset.old || 0), newFinal);
  });

  tbody.addEventListener("focusin", (e) => {
    const inputEl = e.target.closest("input[data-field]");
    if (!inputEl) return;
    inputEl.dataset.old = inputEl.value;
    setPrActiveQtyRow(inputEl);
  });

  tbody.addEventListener("focusout", (e) => {
    const inputEl = e.target.closest("input[data-field]");
    if (!inputEl) return;
    commitInlineEdit(inputEl);
    requestAnimationFrame(() => setPrActiveQtyRow(document.activeElement));
  });

  tbody.addEventListener("keydown", async (e) => {
    const inputEl = e.target.closest("input[data-field]");
    if (!inputEl) return;
    if (e.key === "Enter") {
      e.preventDefault();
      const isFinalQty = inputEl.dataset.field === "final_qty";
      const dir = e.shiftKey ? -1 : 1;
      if (isFinalQty) {
        const ok = await commitInlineEdit(inputEl);
        if (ok) {
          focusAdjacentPrFinalQty(inputEl, dir);
        }
      } else {
        inputEl.blur();
      }
    } else if (e.key === "Escape") {
      e.stopPropagation(); // cancel the inline edit only; never dismiss the PR modal around it
      inputEl.value = inputEl.dataset.old ?? "";
      inputEl.blur();
    }
  });
}

function applyPrLineFiltersAndRender() {
  const searchRaw = (qs("prLineSearch")?.value ?? "").toLowerCase().trim();
  const filter = prLineFilterValue || "all";

  prLineFiltered = prLineAll.filter((row) => {
    // Search filter
    if (searchRaw) {
      const haystack = [
        row.stock_item_name ?? "",
        itemNames.aliasText(row.stock_item_id),
        row.stock_item_code ?? "",
        displayMaterialClassCode(row.material_class_code ?? ""),
        row.category_label ?? "",
        row.subcategory_label ?? "",
        row.group_label ?? "",
        row.subgroup_label ?? "",
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(searchRaw)) return false;
    }

    // Category/type filter
    if (filter === "edited_only") {
      const delta = Number(row.manual_delta_qty || 0);
      if (!delta && !row.manual_reason) return false;
    } else if (filter === "zero_suggested") {
      if (Number(row.system_suggested_qty ?? 0) !== 0) return false;
    } else if (filter === "nonzero_suggested") {
      if (Number(row.system_suggested_qty ?? 0) === 0) return false;
    } else if (filter === "jit_only") {
      const mode = normalizeRmProcurementMode(row);
      if (mode !== "jit") return false;
    } else if (filter === "normal_only") {
      const mode = normalizeRmProcurementMode(row);
      if (mode !== "normal") return false;
    }

    return true;
  });

  resetPrLinesInfiniteScroll(true);
  renderPrLinesPage();
}

async function loadPrLines(prId) {
  if (!prId) return;
  setLoading(true);
  let data;
  try {
    data = await rpcPecPrLines(prId);
    data = [...data].sort((a, b) => {
      const bySort = compareNumAsc(a.line_sort_no, b.line_sort_no);
      if (bySort !== 0) return bySort;
      return compareNumAsc(a.pr_line_id, b.pr_line_id);
    });
  } catch (error) {
    setLoading(false);
    toast(`Failed to load PR lines: ${pecErrText(error)}`, "error");
    return;
  }
  setLoading(false);
  prLineAll = data || [];
  state.prLinesRows = prLineAll;
  const loadedPrLines = prLineAll;
  refilterWhenAliasesArrive(loadedPrLines, () => {
    // never redraw under a quantity that is being typed
    const editing = qs("prLinesTbody")?.contains(document.activeElement);
    if (qs("prLineSearch")?.value.trim() && prLineAll === loadedPrLines && !editing) applyPrLineFiltersAndRender();
  });
  resetPrLinesInfiniteScroll(true);
  applyPrLineFiltersAndRender();
}

function openPrRebuildModal() {
  if (!canPerformEditAction("Rebuild PR from MRP")) return;
  if (!state.selectedPr || state.selectedPr.status !== "draft") return;
  lastFocusedBeforePrRebuildModal =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
  const backdrop = qs("prRebuildModalBackdrop");
  qs("prRebuildMode").value = "safe";
  backdrop.dataset.prId = String(state.selectedPr.pr_id);
  qs("prViewModalBackdrop").inert = true;
  backdrop.inert = false;
  backdrop.classList.add("show");
  backdrop.setAttribute("aria-hidden", "false");
  qs("prRebuildMode")?.focus();
}

function closePrRebuildModal() {
  const backdrop = qs("prRebuildModalBackdrop");
  moveFocusOutsideModal(backdrop, [
    lastFocusedBeforePrRebuildModal,
    qs("btnPrRebuildFromMrp"),
    qs("btnPrViewClose"),
  ]);
  backdrop.inert = true;
  backdrop.classList.remove("show");
  backdrop.setAttribute("aria-hidden", "true");
  qs("prViewModalBackdrop").inert = false;
}

async function confirmPrRebuildFromMrp() {
  if (!canPerformEditAction("Rebuild PR from MRP")) return;
  const backdrop = qs("prRebuildModalBackdrop");
  const prId = Number(backdrop.dataset.prId);
  const mode = qs("prRebuildMode").value || "safe";
  setLoading(true);
  const { error } = await supabase.rpc("proc_pr_rebuild_from_mrp", {
    p_pr_id: prId,
    p_mode: mode,
  });
  setLoading(false);
  if (error) {
    toast(pecWriterErrorText("Rebuild failed", error), "error");
    return;
  }
  toast("Rebuilt from MRP", "success");
  closePrRebuildModal();
  // requestAnimationFrame(() => {
  //   refreshPrLines();
  // });
  if (state.selectedPr?.pr_id) {
    requestAnimationFrame(() => loadPrLines(state.selectedPr.pr_id));
  }
}

function setPrSecondaryInfoOpen(open) {
  const meta = qs("prDetailMeta");
  const toggle = qs("prTitleToggle");
  if (meta) meta.hidden = !open;
  if (toggle) {
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
    toggle.title = open ? "Hide PR details" : "Show PR details";
  }
}

function setExcessHelpOpen(open) {
  const help = qs("eHelp");
  const btn = qs("eHelpBtn");
  if (help) help.classList.toggle("open", open);
  if (btn) btn.setAttribute("aria-expanded", open ? "true" : "false");
}

function refreshPrViewModal(row) {
  state.selectedPr = row;
  upgradePrModalButtons(row);
  qs("prLinesTitle").textContent = row.pr_number ?? "";
  qs("prDetailStatus").textContent = row.status ?? "";
  setPillVariant(qs("prDetailStatus"), statusPillClass(row.status));
  const horizonStr = horizonLabel(row.horizon_start_month, row.horizon_end_month);
  const metaParts = [];
  if (row.effective_from_date)
    metaParts.push(`Eff. from: ${row.effective_from_date}`);
  if (horizonStr) metaParts.push(`Horizon: ${horizonStr}`);
  metaParts.push(`Class: ${prClassText(row)}`);
  metaParts.push(`Scope: ${prScopeText(row)}`);
  qs("prDetailMeta").textContent = metaParts.join(" \u00b7 ");
  setPrSecondaryInfoOpen(false); // compact header: PR number + status; details on demand
  const isDraft = row.status === "draft";
  const isActive = row.status === "active";
  const isTerminal = row.status === "closed" || row.status === "cancelled";
  const btnActivate = qs("btnPrActivate");
  const btnClose = qs("btnPrClosePr");
  const btnAddLine = qs("btnPrAddLine");
  const btnRebuild = qs("btnPrRebuildFromMrp");
  const btnS4Reconcile = qs("btnPrS4Reconcile");
  if(btnS4Reconcile) btnS4Reconcile.style.display =
    row.status === "draft" && !pecIsFrozenEvidencePr(row) ? "" : "none";
  const btnCreateIndent = qs("btnPrCreateIndent");
  const btnDeleteDraft = qs("btnPrDeleteDraft");
  const moreMenu = qs("prSecondaryActions");
  if (moreMenu) {
    moreMenu.open = false; // switching/reloading a PR always collapses More actions
    moreMenu.style.display = isTerminal ? "none" : "";
    moreMenu.hidden = !canWriteModule();
  }
  const lockPill = qs("prLineLockPill");
  if (btnActivate) btnActivate.style.display = isDraft ? "" : "none";
  if (btnClose) {
    btnClose.style.display = isTerminal ? "none" : "";
    const closeLabel = isDraft ? "Cancel PR" : "Close PR";
    btnClose.setAttribute("title", closeLabel);
    btnClose.setAttribute("aria-label", closeLabel);
  }
  if (btnAddLine) btnAddLine.style.display = isDraft ? "" : "none";
  if (btnRebuild) btnRebuild.style.display = isDraft ? "" : "none";
  if (btnCreateIndent) btnCreateIndent.style.display = isActive ? "" : "none";
  if (btnDeleteDraft) btnDeleteDraft.style.display = isDraft ? "" : "none";
  if (lockPill) lockPill.style.display = isDraft ? "none" : "";
  // Set lifecycle hint
  const prHints = {
    draft: "Draft — edit lines, then Activate to proceed.",
    active: "",
    closed: "Closed — read-only.",
    cancelled: "Cancelled — read-only.",
  };
  const hintEl = qs("prDetailHint");
  if (hintEl) hintEl.textContent = prHints[row.status] ?? "";
  applyPermissionUi();
}

function openPrViewModal(row, options = {}) {
  const { reloadLines = true } = options;
  lastFocusedBeforePrViewModal =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
  refreshPrViewModal(row);
  const prLineSearch = qs("prLineSearch");
  const prLineSearchClear = qs("prLineSearchClear");
  const prLineFilter = qs("prLineFilter");
  const prLinePageSizeEl = qs("prLinePageSize");
  if (prLineSearch) prLineSearch.value = "";
  if (prLineSearchClear) prLineSearchClear.style.display = "none";
  if (prLineFilter) prLineFilter.value = "all";
  if (prLinePageSizeEl) prLinePageSizeEl.value = "50";
  prLinePageSize = 50;
  prLineVisibleCount = 0;
  prLineAll = [];
  prLineFiltered = [];
  qs("prLinesEmpty").style.display = "";
  qs("prLinesTable").style.display = "none";
  qs("prLinesTbody").innerHTML = "";
  prLineFilterValue = "all";
  const _filterSel = qs("prLineFilterSelect");
  if (_filterSel) _filterSel.value = "all";
  const _filterBadge = qs("prLineFilterBadge");
  if (_filterBadge) _filterBadge.style.display = "none";
  qs("prLineFilterBtn")?.classList.remove("pec-filter-btn--active");
  qs("prLineFilterDrawer")?.classList.remove("open");
  const backdrop = qs("prViewModalBackdrop");
  backdrop.inert = false;
  backdrop.classList.add("show");
  backdrop.setAttribute("aria-hidden", "false");
  qs("btnPrViewClose")?.focus();
  if (reloadLines) {
    loadPrLines(row.pr_id);
  } else {
    applyPrLineFiltersAndRender();
  }
}

function toSafeFilenamePart(value, fallback = "export") {
  const raw = String(value ?? "").trim();
  const cleaned = raw.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "");
  return cleaned || fallback;
}

function buildPrFormExportRows(pr) {
  const lines = Array.isArray(prLineFiltered) ? prLineFiltered : [];
  const horizonStr = horizonLabel(pr.horizon_start_month, pr.horizon_end_month) || "—";
  const classText = prClassText(pr);
  const scopeText = prScopeText(pr);

  const tableRows = lines.map((row, i) => ({
    sn: i + 1,
    item: itemNames.text(row.stock_item_id, row.stock_item_name ?? String(row.stock_item_id ?? "")),
    materialClass: canonicalMaterialClassCode(row.material_class_code ?? ""),
    uom: row.uom_code ?? "",
    systemSuggested: fmtQty(row.system_suggested_qty),
    requested: fmtQty(row.requested_qty),
    delta: fmtQty(row.manual_delta_qty),
    finalRequested: fmtQty(row.final_requested_qty),
    reason: row.manual_reason ?? "",
  }));

  return {
    horizonStr,
    classText,
    scopeText,
    tableRows,
    generatedAt: new Date().toLocaleString(),
  };
}

/** Aliases first, then the (synchronous) export of the PR that is still open. */
async function exportPrFormWithNames(exportForm) {
  const pr = state.selectedPr;
  if (!pr) return;
  await itemNames.ensure((prLineFiltered || []).map((row) => row.stock_item_id));
  if (state.selectedPr === pr) exportForm(pr);
}

function exportPrFormCsv(pr) {
  const { tableRows, classText, scopeText } = buildPrFormExportRows(pr);
  if (!tableRows.length) {
    toast("No PR lines available to export.", "error");
    return;
  }

  const rows = tableRows.map((row) => ({
    PR_Number: pr.pr_number ?? "",
    Material_Class: classText,
    Scope: scopeText,
    SN: row.sn,
    Item: row.item,
    Class: row.materialClass,
    UOM: row.uom,
    Sys_Suggested: row.systemSuggested,
    Requested: row.requested,
    Delta: row.delta,
    Final: row.finalRequested,
    Reason: row.reason,
  }));
  const headers = [
    "PR_Number",
    "Material_Class",
    "Scope",
    "SN",
    "Item",
    "Class",
    "UOM",
    "Sys_Suggested",
    "Requested",
    "Delta",
    "Final",
    "Reason",
  ];

  const stamp = makeExportTimestamp();
  const namePart = toSafeFilenamePart(pr.pr_number, `pr_${pr.pr_id ?? "form"}`);
  downloadText(
    `${namePart}_${stamp}.csv`,
    toCsv(rows, headers),
    "text/csv;charset=utf-8;",
  );
  toast("PR CSV exported.", "success");
}

function exportPrFormPdf(pr) {
  if (typeof jspdf === "undefined") {
    toast("PDF library not available. Please reload the page.", "error");
    return;
  }

  const { horizonStr, classText, scopeText, tableRows, generatedAt } =
    buildPrFormExportRows(pr);
  if (!tableRows.length) {
    toast("No PR lines available to export.", "error");
    return;
  }

  try {
    const { jsPDF } = jspdf;
    const doc = new jsPDF({
      unit: "mm",
      format: "a4",
      orientation: "portrait",
    });

    const margin = 12;
    let y = 14;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.text(`Purchase Requisition: ${pr.pr_number ?? ""}`, margin, y);

    y += 6;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text(
      `Status: ${pr.status ?? ""} | Effective from: ${pr.effective_from_date ?? "—"} | Horizon: ${horizonStr}`,
      margin,
      y,
    );

    y += 4.5;
    doc.text(
      `Material Class: ${classText} | Scope: ${scopeText} | Generated: ${generatedAt}`,
      margin,
      y,
    );

    if (pr.notes) {
      y += 4.5;
      const notes = doc.splitTextToSize(`Notes: ${String(pr.notes)}`, 180);
      doc.text(notes, margin, y);
      y += notes.length * 3.8;
    }

    doc.autoTable({
      head: [
        [
          "#",
          "Item",
          "Class",
          "UOM",
          "Sys. Sug.",
          "Requested",
          "Delta",
          "Final",
          "Reason",
        ],
      ],
      body: tableRows.map((row) => [
        String(row.sn),
        String(row.item ?? ""),
        String(row.materialClass ?? ""),
        String(row.uom ?? ""),
        String(row.systemSuggested ?? ""),
        String(row.requested ?? ""),
        String(row.delta ?? ""),
        String(row.finalRequested ?? ""),
        String(row.reason ?? ""),
      ]),
      startY: y + 4,
      margin: { left: margin, right: margin },
      tableWidth: "auto",
      styles: {
        fontSize: 7.6,
        cellPadding: 1.6,
        lineColor: [60, 60, 60],
        lineWidth: 0.1,
        textColor: [20, 20, 20],
        overflow: "linebreak",
        valign: "middle",
      },
      headStyles: {
        fillColor: false,
        textColor: [20, 20, 20],
        lineColor: [60, 60, 60],
        lineWidth: 0.1,
        fontStyle: "bold",
        valign: "middle",
        minCellHeight: 7,
      },
      rowPageBreak: "avoid",
      theme: "grid",
      columnStyles: {
        0: { halign: "center", cellWidth: 8 },
        1: { cellWidth: 41 },
        2: { cellWidth: 14 },
        3: { cellWidth: 12 },
        4: { halign: "right", cellWidth: 16 },
        5: { halign: "right", cellWidth: 18 },
        6: { halign: "right", cellWidth: 14 },
        7: { halign: "right", cellWidth: 14 },
        8: { cellWidth: 41 },
      },
    });

    const pageCount = doc.internal.getNumberOfPages();
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(90, 90, 90);
    for (let pageNum = 1; pageNum <= pageCount; pageNum += 1) {
      doc.setPage(pageNum);
      doc.text(
        `Page ${pageNum} of ${pageCount}`,
        pageWidth - margin,
        pageHeight - 6,
        { align: "right" },
      );
    }

    const stamp = makeExportTimestamp();
    const namePart = toSafeFilenamePart(
      pr.pr_number,
      `pr_${pr.pr_id ?? "form"}`,
    );
    doc.save(`${namePart}_${stamp}.pdf`);
    toast("PR PDF exported.", "success");
  } catch (err) {
    toast(`Failed to export PR PDF: ${err.message || err}`, "error");
  }
}

// PEC S4: read-only consumption-coverage review for saved PRs.
// This surface deliberately contains no quantity-writing action.
let ccfPreviewRows = [];
let ccfPreviewRequestSeq = 0;
let ccfPreviewPrId = null;

function ccfPreviewNumber(n) {
  if (n === null || n === undefined || n === "") return "—";
  const value = Number(n);
  return Number.isFinite(value) ? fmtQty(value) : "—";
}

function renderCcfPreview() {
  const tbody = qs("ccfPreviewTbody");
  const summary = qs("ccfPreviewSummary");
  if (!tbody || !summary) return;
  const mode = qs("ccfPreviewFilter")?.value || "gaps";
  const gap = (row) => Number(row.illustrative_increment || 0) > 0;
  const zero = (row) => Number(row.mrp_suggested_qty || 0) === 0 &&
      Number(row.usage_12m || 0) > 0;
  const rows = ccfPreviewRows.filter(row =>
    mode === "all" || (mode === "zero" ? zero(row) : gap(row)));
  const countZero = ccfPreviewRows.filter(zero).length;
  const countGap = ccfPreviewRows.filter(gap).length;
  const isFrozen = pecIsFrozenEvidencePr(state.selectedPr);
  summary.textContent = canonicalConsumption && !isFrozen
    ? `${ccfPreviewRows.length} PR lines · ${ccfPreviewRows.filter(row => row.usage_12m == null).length} with consumption withheld · Physical stock pending reconciliation.`
    : window.matchMedia("(max-width: 680px)").matches
    ? `${ccfPreviewRows.length} materials · ${countZero} with usage but zero MRP · ${countGap} with a suggested addition. Review only.`
    : isFrozen
      ? `${ccfPreviewRows.length} frozen evidence rows · ${countZero} zero-MRP materials with usage · ${countGap} suggested additions above the original MRP. Original generation evidence, not a purchase approval; adjust the draft separately if needed.`
      : `${ccfPreviewRows.length} PR lines examined · ${countZero} zero-MRP lines with recorded usage · ${countGap} illustrative additions. All suggested figures require source/anchor review; no PR quantities have been changed.`;
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="9" class="muted">No matching rows. Change the filter to inspect all PR lines.</td></tr>';
    return;
  }
  // A separate compact mobile representation avoids nine permanently
  // expanded table columns. Full numeric provenance remains accessible.
  if (window.matchMedia("(max-width: 680px)").matches) {
    tbody.innerHTML = rows.map(row => {
      const itemName = itemNames.html(row.stock_item_id, row.stock_item_name || String(row.stock_item_id));
      const gate = esc(row.review_state || "REVIEW_REQUIRED");
      const n = (value) => esc(ccfPreviewNumber(value));
      const detailAction = "Review only";
      const evidence = row.months_with_usage == null && row.consumption_status
        ? `Consumption status ${esc(row.consumption_status)}.`
        : `Recorded in ${Number(row.months_with_usage || 0)} months; monthly average ${n(row.calendar_monthly_average)}; last use ${esc(row.latest_usage_month || "none")}; stock as-of ${esc(row.stock_as_of || "unknown")}.`;
      const uom = esc(row.uom_code || "—");
      return `<tr class="pec-ccf-compact-row"><td colspan="9"><div class="pec-ccf-compact-card">
        <div class="pec-ccf-compact-top"><strong>${itemName} <span class="pec-s4-item-uom">· ${uom}</span></strong><span class="pec-ccf-compact-gate">${gate}</span></div>
        <div class="pec-ccf-compact-main"><span class="lbl">Suggested additional Qty</span><span class="val">${n(row.illustrative_ccf_floor)}<span class="uom">${uom}</span></span></div>
        <details class="pec-ccf-compact-details"><summary>Supporting numbers</summary>
          <dl class="pec-ccf-compact-dl">
            <dt>MRP qty</dt><dd>${n(row.mrp_suggested_qty)}</dd>
            <dt>Existing PR final</dt><dd>${n(row.pr_effective_qty)}</dd>
            <dt>12m usage</dt><dd>${n(row.usage_12m)}</dd>
            <dt>Stock</dt><dd>${n(row.stock_on_hand)}</dd>
            <dt>Open indents</dt><dd>${n(row.outstanding_indent_qty)}</dd>
            <dt>Increase vs MRP</dt><dd>${n(row.illustrative_increment)}</dd>
          </dl>
          <p>${evidence}</p>
          <p>Illustrative · review only. MRP and consumption plans are alternatives, not additive.</p>
          <p>${detailAction}</p>
        </details>
      </div></td></tr>`;
    }).join("");
    return;
  }
  tbody.innerHTML = rows.map(row => {
    const evidence = row.months_with_usage == null && row.consumption_status
      ? `Consumption status ${row.consumption_status}`
      : `12m recorded in ${Number(row.months_with_usage || 0)} months · average ${ccfPreviewNumber(row.calendar_monthly_average)}/month · last ${row.latest_usage_month || "none"} · stock as-of ${row.stock_as_of || "unknown"}`;
    const action = "Review only";
    return `<tr>
      <td><strong>${itemNames.html(row.stock_item_id, row.stock_item_name || String(row.stock_item_id))}</strong>
        <span class="muted pec-ccf-desktop-evidence">${esc(row.uom_code || "—")} · ${esc(evidence)}</span>
        <details class="pec-ccf-item-evidence"><summary>${esc(row.uom_code || "—")} · Evidence</summary><span>${esc(evidence)}</span></details></td>
      <td>${esc(ccfPreviewNumber(row.mrp_suggested_qty))}</td>
      <td>${esc(ccfPreviewNumber(row.pr_effective_qty))}</td>
      <td>${esc(ccfPreviewNumber(row.usage_12m))}</td>
      <td>${esc(ccfPreviewNumber(row.stock_on_hand))}</td>
      <td>${esc(ccfPreviewNumber(row.outstanding_indent_qty))}</td>
      <td><strong>${esc(ccfPreviewNumber(row.illustrative_ccf_floor))}</strong> ${esc(row.uom_code || "")}
        <span class="muted">Illustrative · review only</span>
        <span class="muted">Increase vs MRP: ${esc(ccfPreviewNumber(row.illustrative_increment))}</span></td>
      <td>${esc(row.review_state || "REVIEW_REQUIRED")}</td>
      <td>${action}</td>
    </tr>`;
  }).join("");
}

async function openCcfPreview() {
  const pr = state.selectedPr;
  if (!pr?.pr_id || !qs("prViewModalBackdrop")?.classList.contains("show")) return;
  const backdrop = qs("ccfPreviewModalBackdrop");
  if (!backdrop) return;
  ccfPreviewPrId = pr.pr_id;
  ccfPreviewRows = [];
  const seq = ++ccfPreviewRequestSeq;
  qs("ccfPreviewFilter").value = canonicalConsumption ? "all" : "gaps";
  qs("ccfPreviewPrContext").textContent = `${pr.pr_number || ""} · ${pr.status || ""} · ${horizonLabel(pr.horizon_start_month, pr.horizon_end_month) || "?"}`;
  qs("ccfPreviewSummary").textContent = "Retrieving read-only consumption, stock and approved-indent evidence…";
  qs("ccfPreviewTbody").innerHTML = "";
  backdrop.classList.add("show");
  backdrop.setAttribute("aria-hidden", "false");
  qs("btnCcfPreviewClose")?.focus();
  let result;
  try {
    result = pecIsFrozenEvidencePr(pr)
      ? await supabase.rpc("proc_pec_s4_pr_evidence", { p_pr_id: Number(pr.pr_id) })
      : await supabase.rpc(
          canonicalConsumption ? "proc_pec_ccf_pr_canonical_preview" : "proc_pec_ccf_pr_preview",
          { p_pr_id: Number(pr.pr_id) },
        );
  } catch (error) {
    result = { data: null, error };
  }
  if (seq !== ccfPreviewRequestSeq || !backdrop.classList.contains("show") ||
      Number(ccfPreviewPrId) !== Number(pr.pr_id)) return;
  if (result.error) {
    qs("ccfPreviewSummary").textContent = `Requirement review unavailable: ${pecErrText(result.error)}`;
    return;
  }
  ccfPreviewRows = Array.isArray(result.data) ? (pecIsFrozenEvidencePr(pr)
    ? result.data.map(e => ({
        ...e,
        mrp_suggested_qty:e.frozen_mrp_qty,
        pr_effective_qty:e.frozen_recommended_qty,
        usage_12m:e.usage_12m,
        months_with_usage:e.positive_months,
        calendar_monthly_average:Number(e.usage_12m || 0)/12,
        latest_usage_month:"12 completed calendar months",
        stock_on_hand:e.stock_qty,stock_as_of:e.stock_as_of,
        outstanding_indent_qty:e.outstanding_indent_qty,
        illustrative_ccf_floor:e.frozen_recommended_qty,
        illustrative_increment:Math.max(0,Number(e.frozen_recommended_qty || 0)-Number(e.frozen_mrp_qty || 0)),
        review_state:e.decision,
        stock_item_name:e.stock_item_name
      }))
    : result.data) : [];
  renderCcfPreview();
}

function closeCcfPreview() {
  ++ccfPreviewRequestSeq; // latest response never re-opens a closed review
  ccfPreviewPrId = null;
  ccfPreviewRows = [];
  const backdrop = qs("ccfPreviewModalBackdrop");
  if (backdrop) hideModalBackdrop(backdrop, [qs("btnPrCoveragePreview")]);
}

function closePrMoreMenu(opts = {}) {
  const menu = qs("prSecondaryActions");
  if (!menu || !menu.open) return;
  menu.open = false;
  if (opts.restoreFocus) menu.querySelector("summary")?.focus();
}
// One local disclosure; document listeners exist only while the menu is open
// (added/removed on toggle), so no always-on global handler is introduced.
function wirePrMoreMenu() {
  const menu = qs("prSecondaryActions");
  if (!menu || menu.dataset.moreWired === "1") return;
  menu.dataset.moreWired = "1";
  const summary = menu.querySelector("summary");
  const onPointerDown = (e) => {
    if (!menu.contains(e.target)) closePrMoreMenu();
  };
  // Escape is dispatched by the modal stack (transient layer owned by the PR modal),
  // so the menu closes first and never swallows an Escape meant for another dialog.
  modalStack.registerTransientSource(() =>
    menu.open
      ? [{ owner: menu.closest(".modal-backdrop"), close: () => closePrMoreMenu({ restoreFocus: true }) }]
      : [],
  );
  menu.addEventListener("toggle", () => {
    summary?.setAttribute("aria-expanded", String(menu.open));
    if (menu.open) {
      document.addEventListener("pointerdown", onPointerDown, true);
    } else {
      document.removeEventListener("pointerdown", onPointerDown, true);
    }
  });
  // Only a definite move of focus to another element closes (a null
  // relatedTarget occurs for Safari button clicks and must not drop the click).
  menu.addEventListener("focusout", (e) => {
    if (menu.open && e.relatedTarget instanceof Node && !menu.contains(e.relatedTarget)) {
      closePrMoreMenu();
    }
  });
  menu.querySelector(".pec-pr-secondary-options")?.addEventListener("click", (e) => {
    if (!(e.target instanceof Element) || !e.target.closest("button")) return;
    closePrMoreMenu();
    setTimeout(() => {
      const a = document.activeElement;
      if (!a || a === document.body) summary?.focus();
    }, 0);
  });
}

function closePrViewModal() {
  closePrMoreMenu();
  if (qs("ccfPreviewModalBackdrop")?.classList.contains("show")) closeCcfPreview();
  closeProcurementFilterDrawer(qs("prLineFilterDrawer"));
  const backdrop = qs("prViewModalBackdrop");
  moveFocusOutsideModal(backdrop, [
    lastFocusedBeforePrViewModal,
    qs("prSearch"),
    qs("btnGeneratePr"),
    qs("homeBtn"),
  ]);
  backdrop.inert = true;
  backdrop.classList.remove("show");
  backdrop.setAttribute("aria-hidden", "true");
}

// S4 authoritative generation and reconciliation use the same server plan.
// A stale UI preview is never authority; the writer recomputes and snapshots.
let s4PlanRows = null;
let s4PlanSignature = "";
let s4PlanRequestSeq = 0;
let s4Generating = false;
let s4Reconciling = false;
let s4ReconcilePr = null;
let s4ReconcileEvidence = null;
let s4ReconRequestSeq = 0;

// Issue #502: standard, editable reason defaults. They are ordinary text: never auto-submitted,
// never pre-checking an attestation, never overwriting text the user has edited.
const PEC_REASON_TEMPLATES = Object.freeze({
  notesNormal: "Procurement requirement prepared for the selected planning period using MRP and consumption-based estimates, considering verified stock and outstanding procurement commitments.",
  notesPlan: "Procurement requirement prepared for the selected planning period from the stock-netted production plan, considering outstanding procurement commitments.",
  notesIndPlan: "Indirect material requirement prepared from the monthly operational plan for the selected period, considering verified stock and outstanding procurement commitments.",
  notesIndHybrid: "Indirect material requirement prepared from the monthly operational plan and consumption-based estimates for the selected period, considering verified stock and outstanding procurement commitments.",
  indPlanReason: "Monthly operational requirement entered for indirect material planning.",
  notesJit: "Just-in-time procurement requirement based on planned production demand for the selected period. Quantities are subject to review against existing procurement commitments and applicable supplier constraints.",
  reconcile: "Reconcile untouched draft PR lines with updated consumption-based requirements, preserving existing manual adjustments and retaining flagged items for separate review.",
  addLine: "Additional procurement requirement identified during the purchase requisition review.",
  statusActive: "PR activated for indent creation.",
  statusClosed: "PR closed by user request.",
  statusCancelled: "PR cancelled by user request.",
});
function pecApplyReasonTemplate(el, text) {
  if (!(el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement)) return;
  el.value = text;
  el.dataset.pecTemplate = text;
  el.dataset.pecUserEdited = "false";
}
function pecWireReasonField(el) {
  if (!el || el.dataset.pecReasonWired === "1") return;
  el.dataset.pecReasonWired = "1";
  el.addEventListener("input", () => {
    el.dataset.pecUserEdited = el.value !== (el.dataset.pecTemplate || "") ? "true" : "false";
    if (el.id === "prNotes") pecSyncNotesTemplate();
  });
}
function pecAddLineReason(value) {
  return String(value ?? "").trim() || PEC_REASON_TEMPLATES.addLine;
}
// Wording matches the server fallback in proc_pr_set_manual_delta.
const PEC_AUTO_ADJUSTMENT_RE = /^Manual quantity adjustment during PR review: .+ to .+\.$/;
function pecIsAutoAdjustmentReason(text) {
  return PEC_AUTO_ADJUSTMENT_RE.test(String(text ?? "").trim());
}
function pecManualAdjustmentReason(oldFinal, newFinal) {
  return `Manual quantity adjustment during PR review: ${Number(oldFinal)} to ${Number(newFinal)}.`;
}
function pecNotesTemplateForRoute() {
  const p = s4ParametersForGenerate();
  const hybrid = p.p_method === "hybrid";
  if (p.p_class === 5) return hybrid ? PEC_REASON_TEMPLATES.notesIndHybrid : PEC_REASON_TEMPLATES.notesIndPlan;
  if (pecIsJitRoute(p) && !hybrid) return PEC_REASON_TEMPLATES.notesJit;
  return hybrid ? PEC_REASON_TEMPLATES.notesNormal : PEC_REASON_TEMPLATES.notesPlan;
}
const PEC_NOTES_TEMPLATE_KEYS = ["notesNormal","notesPlan","notesJit","notesIndPlan","notesIndHybrid"];
// Swap the notes default when the route changes, but only if the user has not edited it; if they
// have, keep their text and offer (not force) the new suggested wording.
function pecSyncNotesTemplate() {
  const el = qs("prNotes");
  if (!el) return;
  const desired = pecNotesTemplateForRoute();
  const edited = el.dataset.pecUserEdited === "true";
  const hint = qs("prNotesTemplateHint");
  if (!edited || !el.value.trim()) {
    if (el.value !== desired) pecApplyReasonTemplate(el, desired);
    if (hint) hint.hidden = true;
    return;
  }
  const isOtherTemplate = PEC_NOTES_TEMPLATE_KEYS.some((k) => PEC_REASON_TEMPLATES[k] === el.value.trim());
  if (hint) hint.hidden = el.value.trim() === desired || isOtherTemplate;
  if (isOtherTemplate && el.value.trim() !== desired) pecApplyReasonTemplate(el, desired);
}

// S5 (issue #508): one planning flow for RM Normal, RM JIT, PM and IND. Two real methods
// (plan | hybrid); the history comparison is a separate, informational switch that never
// changes a quantity. Class, scope and method are validated by the server, not by this client.
let s5ServerSignature = "";          // plan_signature returned by the last review
let s5ConfirmedServerSignature = ""; // the signature the operator actually confirmed
function pecDefaultPlanMethod(cls, scope) {
  if (cls === 1) return scope === "jit" ? "plan" : "hybrid"; // RM Normal / RM All = hybrid, RM JIT = plan
  if (cls === 5) return "plan";                              // IND = operational plan
  return "hybrid";                                           // PM (and unselected) = hybrid
}
function s4CompareHistory() {
  const el = qs("genS4Compare");
  return el ? el.checked : true;
}
function s4ParametersForGenerate() {
  const start = monthToFirstDate(qs("prHorizonStart")?.value);
  const end = monthToFirstDate(qs("prHorizonEnd")?.value);
  const raw = qs("prMaterialClass")?.value;
  const cls = raw ? Number(raw) : null;
  const scope = cls === 1 ? (qs("prRmScope")?.value || "normal") : "normal";
  const method = qs("prPlanMethod")?.value === "hybrid" ? "hybrid" : "plan";
  return { p_start: start, p_end: end, p_class: cls, p_rm_scope: scope,
           p_method: method, p_compare_history: s4CompareHistory() };
}
function s4Signature(p) { return JSON.stringify(p); }
function s4CurrentSignature() { return s4Signature(s4ParametersForGenerate()); }
// S4 and S5 PRs both carry frozen per-item evidence; neither may be reconciled or rebuilt from MRP.
function pecIsFrozenEvidencePr(pr) {
  const gf = pr?.generation_filters;
  return Boolean(gf?.s4_mode || gf?.s5_mode);
}
function pecIsJitRoute(p) { return p.p_class === 1 && p.p_rm_scope === "jit"; }
function pecMethodLabel(m) { return m === "hybrid" ? "Plan + Historical Consumption" : "Plan-based requirement"; }
function pecMethodHelp(p) {
  const hybrid = p.p_method === "hybrid";
  if (p.p_class === 5) {
    return hybrid
      ? "Takes the higher of your monthly IND plan and the last 12 completed months of consumption, each adjusted for stock, then nets outstanding indents. The two are never added together."
      : "Uses your monthly IND plan, adjusted for available stock and outstanding indents. Missing months are flagged for review.";
  }
  if (pecIsJitRoute(p)) {
    return hybrid
      ? "Takes the higher of the stock-netted production plan and the last 12 completed months of consumption, so history-only JIT materials can appear. The two are never added together."
      : "JIT materials are bought as needed. Uses the stock-netted production plan only: stock mapping is not required and materials that appear only in history are not added.";
  }
  return hybrid
    ? "Takes the higher of two separately stock-netted figures: the production plan (MRP) and the last 12 completed months of consumption projected over the period. They are never added together."
    : "Uses the production plan (MRP), which is already net of stock. Historical consumption does not raise the quantity.";
}
function pecCompareHint(p) {
  return p.p_method === "hybrid"
    ? "History already drives this quantity and is always shown. This switch only adds a side-by-side comparison; quantities never change."
    : "Shows what history suggests beside the plan. Switching it on or off never changes a quantity.";
}
// Default planning method follows the route until the operator chooses one explicitly.
function pecSyncPlanMethod() {
  const sel = qs("prPlanMethod");
  if (!sel) return;
  const p = s4ParametersForGenerate();
  if (sel.dataset.userChosen !== "true") sel.value = pecDefaultPlanMethod(p.p_class, p.p_rm_scope);
  const q = s4ParametersForGenerate();
  const help = qs("prPlanMethodHelp");
  if (help) help.textContent = q.p_class ? pecMethodHelp(q) : "Choose a material class to see how the quantity is calculated.";
  const indBtn = qs("btnIndPlanEditor");
  if (indBtn) indBtn.hidden = q.p_class !== 5;
}
function pecSyncRouteUi() {
  pecSyncPlanMethod();
  pecSyncNotesTemplate();
}
function s4Summary(rows) {
  const auto = rows.filter(x => x.gate === "AUTO_ELIGIBLE");
  return {
    total: rows.length, auto: auto.length, review: rows.length - auto.length,
    positive: auto.filter(x => Number(x.recommended_qty)>0).length,
    zeroMrp: auto.filter(x => Number(x.mrp_net_qty)===0 &&
      Number(x.recommended_qty)>0).length,
    consumptionOnly: rows.filter(x => x.consumption_only).length
  };
}
function s4GateLabel(r) {
  if (r.gate === "AUTO_ELIGIBLE") return "Auto-eligible";
  const t = String(r.gate || "REVIEW").toLowerCase().replace(/_/g, " ")
    .replace(/\b(moq|uom|mrp)\b/g, (m) => m.toUpperCase());
  return "Review required · " + t.charAt(0).toUpperCase() + t.slice(1);
}
function s4RenderExceptions(rows, targetId) {
  const target=qs(targetId);if(!target)return;
  const searchId=targetId==="genS4PreviewExceptions" ? "genS4ItemSearch":"s4ReconcileItemSearch";
  const query=(qs(searchId)?.value||"").toLocaleLowerCase().trim();
  const toSearch=(r)=>[` ${r.stock_item_name || ""} ${itemNames.aliasText(r.stock_item_id)} ${r.stock_item_id || ""} ${r.uom_code || ""} ${r.gate || ""} ${s4GateLabel(r)}`]
    .join(" ").toLocaleLowerCase();
  const matched=rows.filter(r=>!query || toSearch(r).includes(query))
    .sort((a,b)=>{
      const rank=r=>r.gate!=="AUTO_ELIGIBLE" ? 0 :
        Number(r.mrp_net_qty)===0 && Number(r.recommended_qty)>0 ? 1 :
        Number(r.recommended_qty)>Number(r.mrp_net_qty) ? 2 : 3;
      return rank(a)-rank(b) || String(a.stock_item_name).localeCompare(String(b.stock_item_name));
    });
  const display=matched.slice(0,50);
  const q=(v)=>v===null||v===undefined||v==="" ? "—" : fmtQty(Number(v));
  target.innerHTML=`<p class="pec-s4-count-note">${matched.length} matched items · showing first ${display.length}${matched.length>display.length?" — search to narrow":""}</p>`+
    display.map(r=>{
      const review=r.gate!=="AUTO_ELIGIBLE";
      const suggested=r.recommended_qty==null ? "Review required" : q(r.recommended_qty);
      const zeroMrp=!review && Number(r.mrp_net_qty)===0 && Number(r.recommended_qty)>0;
      const ev=[
        `<p>MRP qty ${esc(q(r.mrp_net_qty||0))} · Suggested ${esc(suggested)} ${esc(r.uom_code||"")}</p>`,
        r.usage_12m!=null ? `<p>12-month usage ${esc(q(r.usage_12m))}</p>` : "",
        r.planned_gross_qty!=null ? `<p>Operational plan ${esc(q(r.planned_gross_qty))} (${esc(String(r.plan_months ?? 0))} of ${esc(String(r.coverage_months ?? ""))} months entered)</p>` : "",
        r.period_consumption!=null ? `<p>Projected consumption for the period ${esc(q(r.period_consumption))}</p>` : "",
        r.consumption_gap_vs_mrp!=null ? `<p>Historical consumption above MRP (informational) ${esc(q(r.consumption_gap_vs_mrp))}</p>` : "",
        r.stock_qty!=null ? `<p>Stock ${esc(q(r.stock_qty))}</p>` : "",
        r.outstanding_indent_qty!=null ? `<p>Open indents ${esc(q(r.outstanding_indent_qty))}</p>` : "",
        `<p>Gate ${esc(r.gate||"REVIEW")}</p>`
      ].join("");
      return `<div class="pec-s4-item">
        <div class="pec-s4-item-top">
          <span class="pec-s4-item-name">${itemNames.html(r.stock_item_id, r.stock_item_name||String(r.stock_item_id))}
            <span class="pec-s4-item-uom">· ${esc(r.uom_code||"—")}</span></span>
          <span class="pec-s4-item-qty">${esc(suggested)}<small>Suggested</small></span>
        </div>
        <div class="pec-s4-item-sub">
          <span class="pec-s4-badge ${review?"is-review":"is-auto"}">${esc(s4GateLabel(r))}</span>
          ${zeroMrp?'<span class="pec-s4-badge">Zero MRP</span>':""}
          ${r.consumption_only?'<span class="pec-s4-badge">Consumption-only</span>':""}
        </div>
        <details><summary>Evidence</summary>${ev}</details>
      </div>`;
    }).join("");
}

// Requirement review confirmation. The confirmed signature covers every
// parameter the server plan depends on (months, class, RM scope). PR number,
// effective-from and notes do not enter proc_pec_s4_new_pr_plan and are
// validated separately by the writer path; changing them never reuses a plan
// computed for different plan parameters.
let s4ReviewConfirmedSig = "";
let s4ReviewConfirmedSummary = null;
function s4InvalidatePreview(opts = {}) {
  ++s4PlanRequestSeq;
  s4PlanRows=null;s4PlanSignature="";
  s4ReviewConfirmedSig="";s4ReviewConfirmedSummary=null;
  s5ServerSignature="";s5ConfirmedServerSignature="";
  if(qs("genS4Acknowledged"))qs("genS4Acknowledged").checked=false;
  const rv=qs("s4ReviewModalBackdrop");
  if(!opts.keepModal && rv?.classList.contains("show")){
    hideModalBackdrop(rv,[qs("btnGenS4Preview")]);
  }
  s4RenderReviewStatus();
  s4UpdateReviewReady();
  s4UpdateGenerateReady();
}
function s4RenderReviewStatus() {
  const confirmed=Boolean(s4ReviewConfirmedSig && s4ReviewConfirmedSummary);
  const status=qs("genS4ReviewStatus");
  if(status)status.hidden=!confirmed;
  if(qs("btnGenS4Preview"))qs("btnGenS4Preview").hidden=confirmed;
  if(qs("genS4ReviewHint"))qs("genS4ReviewHint").hidden=confirmed;
  if(confirmed){
    const sm=s4ReviewConfirmedSummary;
    qs("genS4ReviewStatusText").textContent=
      `Requirements reviewed · ${sm.total} materials (${sm.auto} auto-eligible, ${sm.review} review-required)`;
  }
}
function s4UpdateReviewReady() {
  const btn=qs("btnS4ReviewConfirm");
  if(!btn)return;
  btn.disabled = !s4PlanRows ||
    s4PlanSignature !== s4CurrentSignature() ||
    !qs("genS4Acknowledged")?.checked;
}
function s4UpdateGenerateReady() {
  const btn=qs("btnGenPrConfirm");
  if(!btn)return;
  btn.disabled = !canWriteModule() || s4Generating || !s4PlanRows ||
    !s4ReviewConfirmedSig || !s5ConfirmedServerSignature ||
    s5ConfirmedServerSignature !== s5ServerSignature ||
    s4ReviewConfirmedSig !== s4PlanSignature ||
    s4PlanSignature !== s4CurrentSignature();
}
function s4CloseReview() {
  // Back / Close / Escape / backdrop: never approves anything. The plan is
  // discarded so reopening cannot reuse stale acceptance.
  ++s4PlanRequestSeq;
  s4PlanRows=null;s4PlanSignature="";
  s4ReviewConfirmedSig="";s4ReviewConfirmedSummary=null;
  s5ServerSignature="";s5ConfirmedServerSignature="";
  if(qs("genS4Acknowledged"))qs("genS4Acknowledged").checked=false;
  s4RenderReviewStatus();
  hideModalBackdrop(qs("s4ReviewModalBackdrop"),[qs("btnGenS4Preview")]);
  s4UpdateReviewReady();
  s4UpdateGenerateReady();
}
function s4ConfirmReview() {
  if(!s4PlanRows || s4PlanSignature!==s4CurrentSignature() ||
     !qs("genS4Acknowledged")?.checked)return;
  s4ReviewConfirmedSig=s4PlanSignature;
  s5ConfirmedServerSignature=s5ServerSignature;
  s4ReviewConfirmedSummary=s4Summary(s4PlanRows);
  s4RenderReviewStatus();
  hideModalBackdrop(qs("s4ReviewModalBackdrop"),
    [qs("btnGenS4ReviewAgain"),qs("btnGenS4Preview")]);
  s4UpdateReviewReady();
  s4UpdateGenerateReady();
}
function pecHistoryGap(r) {
  if (r.consumption_gap_vs_mrp != null) return Number(r.consumption_gap_vs_mrp) || 0;
  if (r.stock_netted_consumption != null && r.mrp_net_qty != null) {
    return Math.max(0, Number(r.stock_netted_consumption) - Number(r.mrp_net_qty));
  }
  return 0;
}
async function s4PreviewForGenerate() {
  const params=s4ParametersForGenerate();
  if(!params.p_class){
    toast("Select a material class (RM, PM or IND) before reviewing the requirement.","error");
    return;
  }
  if(!params.p_start || !params.p_end) {
    toast("Select both planning months before reviewing the requirement.","error");
    return;
  }
  const signature=s4CurrentSignature();
  s4InvalidatePreview({keepModal:true});          // clears any earlier confirmation
  const seq=++s4PlanRequestSeq;                   // latest request wins
  const modal=qs("s4ReviewModalBackdrop");
  const classLabel=params.p_class===1?"RM":params.p_class===2?"PM":"IND";
  const scopeLabel=params.p_class===1?(params.p_rm_scope==="jit"?" (JIT Only)":params.p_rm_scope==="all"?" (All)":" (Normal)"):"";
  qs("s4ReviewContext").textContent=
    `${horizonLabel(params.p_start, params.p_end)} · ${classLabel}${scopeLabel}`;
  qs("s4ReviewMethodNote").textContent=`Method: ${pecMethodLabel(params.p_method)}`;
  qs("s4ReviewMethodHelpText").textContent=pecMethodHelp(params);
  qs("genS4CompareHint").textContent=pecCompareHint(params);
  qs("genS4PreviewSummary").textContent="Checking plan, stock, consumption and outstanding indents…";
  qs("genS4ReviewCounts").textContent="";
  qs("genS4PreviewExceptions").textContent="";
  if(qs("s4ReviewMethodHelp"))qs("s4ReviewMethodHelp").open=false;
  if(qs("genS4ItemSearch"))qs("genS4ItemSearch").value="";
  modal.classList.add("show");modal.setAttribute("aria-hidden","false");
  modal.querySelector(".modal")?.focus();
  const result=await supabase.rpc("proc_pec_s5_review_plan",params);
  if(seq!==s4PlanRequestSeq || !modal.classList.contains("show") ||
    !qs("generatePrModalBackdrop")?.classList.contains("show") ||
    signature!==s4CurrentSignature())return;
  const data=result.data;
  const rows=Array.isArray(data?.rows)?data.rows:null;
  if(result.error || !rows || !data?.plan_signature){
    qs("genS4PreviewSummary").textContent=
      `Review unavailable: ${pecErrText(result.error || {message:"No review returned"})}`;
    s4UpdateReviewReady();
    return;
  }
  if(!rows.length){
    qs("genS4PreviewSummary").textContent=params.p_class===5 && params.p_method==="plan"
      ? "No operational plan entries for these months yet. Use “Operational planned requirement (IND)…” to enter the monthly quantities, then review again."
      : "No planning candidates for this class, method and period.";
    s4UpdateReviewReady();
    return;
  }
  s4PlanRows=rows;s4PlanSignature=signature;s5ServerSignature=data.plan_signature;
  const sum=s4Summary(rows);
  const netted=rows.filter(r=>Number(r.outstanding_indent_qty)>0).length;
  const hybrid=params.p_method==="hybrid";
  const raised=rows.filter(r=>r.consumption_only || pecHistoryGap(r)>0).length;
  qs("genS4PreviewSummary").textContent=
    `${sum.total} materials · ${sum.auto} auto-eligible · ${sum.review} need review · ${netted} with open indent commitments. No indent will be created.`;
  qs("genS4ReviewCounts").innerHTML=
    `<div><b>${sum.auto}</b><span>Auto-eligible</span></div>`+
    `<div class="is-review${sum.review===0?" is-zero":""}"><b>${sum.review}</b><span>Review required</span></div>`+
    `<div><b>${netted}</b><span>Netted vs open indents</span></div>`+
    `<div><b>${(hybrid||params.p_compare_history)?raised:"—"}</b><span>${hybrid?"Raised by history":params.p_compare_history?"Above plan in history":"Comparison off"}</span></div>`;
  s4RenderExceptions(rows,"genS4PreviewExceptions");
  refilterWhenAliasesArrive(rows,()=>{
    if(qs("genS4ItemSearch")?.value.trim() && s4PlanRows===rows)s4RenderExceptions(rows,"genS4PreviewExceptions");
  });
  s4UpdateReviewReady();
  s4UpdateGenerateReady();
}

// ── S5: IND "Operational Planned Requirement" editor ─────────────────────────
// Monthly operator plan for indirect materials. All reads/writes go through the guarded
// RPCs (list = View, set = Edit); there is no direct table access and nothing is saved
// until an Editor presses Save. It is NOT production MRP and never derives numbers from history.
let indPlanItems = null;
let indPlanEntries = [];
let indPlanSeq = 0;
let indPlanSaving = false;
function indPlanHorizon() {
  const start = monthToFirstDate(qs("prHorizonStart")?.value);
  const end = monthToFirstDate(qs("prHorizonEnd")?.value);
  return start && end && /^\d{4}-\d{2}-\d{2}$/.test(start) && /^\d{4}-\d{2}-\d{2}$/.test(end) ? { start, end } : null;
}
function indPlanMonths(h) {
  const out = [];
  let [y, m] = h.start.split("-").map(Number);
  const [ey, em] = h.end.split("-").map(Number);
  while ((y < ey || (y === ey && m <= em)) && out.length < 12) {
    out.push(`${y}-${String(m).padStart(2, "0")}-01`);
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}
function indPlanCurrentMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}
async function indPlanLoadItems() {
  if (indPlanItems) return indPlanItems;
  const { data, error } = await supabase
    .from("v_inv_stock_item_with_class")
    .select("stock_item_id,code,name,default_uom_id")
    .eq("active", true).eq("category_id", 5)
    .order("name", { ascending: true }).limit(500);
  if (error) throw error;
  indPlanItems = data || [];
  return indPlanItems;
}
function indPlanEntryFor(itemId, month) {
  return indPlanEntries.find((e) => Number(e.stock_item_id) === Number(itemId) &&
    String(e.month_start).slice(0, 10) === month) || null;
}
function indPlanRender() {
  const list = qs("indPlanList");
  const h = indPlanHorizon();
  if (!list || !h) return;
  const months = indPlanMonths(h);
  const current = indPlanCurrentMonth();
  const byItem = new Map();
  indPlanEntries.forEach((e) => {
    if (!byItem.has(e.stock_item_id)) byItem.set(e.stock_item_id, { name: e.stock_item_name, uom: e.uom_code });
  });
  if (!byItem.size) {
    list.innerHTML = '<p class="muted">No entries for these months yet. Add the first one below; nothing is saved until you press Save.</p>';
    return;
  }
  list.innerHTML = [...byItem.entries()]
    .sort((a, b) => String(a[1].name).localeCompare(String(b[1].name)))
    .map(([id, it]) => `<div class="pec-ind-plan-item"><strong>${itemNames.html(id, it.name || String(id))}</strong>
      <span>· ${esc(it.uom || "—")}</span>
      <div class="pec-ind-plan-months">${months.map((m) => {
        const e = indPlanEntryFor(id, m);
        const lbl = monthLabel(m);
        const text = e ? `${lbl}: ${fmtQty(Number(e.planned_qty))}${e.is_active ? "" : " (off)"}` : `${lbl}: missing`;
        const cls = !e ? "is-missing" : e.is_active ? "" : "is-off";
        return `<button type="button" class="pec-ind-plan-chip ${cls}" data-ind-item="${Number(id)}" data-ind-month="${m}" ${m < current ? "disabled" : ""}
          data-ind-name="${esc(it.name || "")}" data-ind-state="${esc(text)}${m < current ? " (past month, read-only)" : ""}">${esc(text)}</button>`;
      }).join("")}</div></div>`).join("");
  refreshIndPlanNames();
}
/** Names that cannot hold markup: month-chip labels and the material list. The selected value is kept. */
function refreshIndPlanNames() {
  qs("indPlanList")?.querySelectorAll("[data-ind-state]").forEach((chip) => {
    chip.setAttribute("aria-label", `${itemNames.text(chip.dataset.indItem, chip.dataset.indName)} ${chip.dataset.indState}`);
  });
  const items = new Map((indPlanItems || []).map((i) => [String(i.stock_item_id), i]));
  [...(qs("indPlanItem")?.options || [])].forEach((option) => {
    const i = items.get(option.value);
    if (i) option.textContent = indPlanItemLabel(i);
  });
}
const indPlanItemLabel = (i) => itemNames.text(i.stock_item_id, i.name || i.code || String(i.stock_item_id));
function indPlanFillForm(itemId, month) {
  const e = indPlanEntryFor(itemId, month);
  qs("indPlanQty").value = e ? String(e.planned_qty) : "";
  qs("indPlanActive").checked = e ? Boolean(e.is_active) : true;
  const reason = qs("indPlanReason");
  if (e && e.reason) { reason.value = e.reason; reason.dataset.pecTemplate = ""; reason.dataset.pecUserEdited = "true"; }
  else pecApplyReasonTemplate(reason, PEC_REASON_TEMPLATES.indPlanReason);
  qs("indPlanFormTitle").textContent = e ? "Change entry" : "Add an entry";
}
async function indPlanOnItemChange() {
  const item = (indPlanItems || []).find((x) => Number(x.stock_item_id) === Number(qs("indPlanItem").value));
  qs("indPlanUom").textContent = item?.default_uom_id ? `(${await fetchUomCode(item.default_uom_id)})` : "";
  indPlanPrefillFromSelection();
}
function indPlanPrefillFromSelection() {
  indPlanFillForm(Number(qs("indPlanItem").value), qs("indPlanMonth").value);
}
function indPlanSelect(itemId, month) {
  qs("indPlanItem").value = String(itemId);
  qs("indPlanMonth").value = month;
  void indPlanOnItemChange();
  qs("indPlanQty")?.focus();
}
async function indPlanReload() {
  const h = indPlanHorizon();
  if (!h) return;
  const seq = ++indPlanSeq;
  const { data, error } = await supabase.rpc("proc_pec_ind_list_planned_requirements", { p_start: h.start, p_end: h.end });
  if (seq !== indPlanSeq || !qs("indPlanModalBackdrop")?.classList.contains("show")) return;
  if (error) {
    qs("indPlanStatus").textContent = `Could not load the plan: ${pecErrText(error)}`;
    return;
  }
  indPlanEntries = Array.isArray(data) ? data : [];
  indPlanRender();
  void itemNames.ensure(indPlanEntries.map((e) => e.stock_item_id)).then(refreshIndPlanNames);
}
async function openIndPlanEditor() {
  const h = indPlanHorizon();
  if (!h) { toast("Select the planning months first.", "error"); return; }
  const modal = qs("indPlanModalBackdrop");
  const months = indPlanMonths(h);
  const current = indPlanCurrentMonth();
  qs("indPlanContext").textContent = horizonLabel(h.start, h.end);
  qs("indPlanStatus").textContent = "Loading the operational plan…";
  qs("indPlanError").textContent = "";
  qs("indPlanList").textContent = "";
  const monthSel = qs("indPlanMonth");
  const editable = months.filter((m) => m >= current);
  monthSel.innerHTML = editable.map((m) => `<option value="${m}">${esc(monthLabel(m))}</option>`).join("");
  const writable = canWriteModule() && editable.length > 0;
  ["indPlanItem", "indPlanMonth", "indPlanQty", "indPlanActive", "indPlanReason"].forEach((id) => { qs(id).disabled = !writable; });
  modal.classList.add("show");
  modal.setAttribute("aria-hidden", "false");
  modal.querySelector(".modal")?.focus();
  try {
    const items = await indPlanLoadItems();
    qs("indPlanItem").innerHTML = '<option value="">Select material…</option>' +
      items.map((i) => `<option value="${Number(i.stock_item_id)}">${esc(indPlanItemLabel(i))}</option>`).join("");
    void itemNames.ensure(items.map((i) => i.stock_item_id)).then(refreshIndPlanNames);
  } catch (err) {
    qs("indPlanStatus").textContent = `Could not load IND materials: ${pecErrText(err)}`;
    return;
  }
  indPlanFillForm(0, monthSel.value);
  await indPlanReload();
  qs("indPlanStatus").textContent = writable
    ? "Select a month chip or choose a material and month below. Entries are saved only when you press Save."
    : "Read-only: an Editor is needed to change the operational plan.";
}
function closeIndPlanEditor() {
  if (indPlanSaving) return;
  ++indPlanSeq;
  hideModalBackdrop(qs("indPlanModalBackdrop"), [qs("btnIndPlanEditor")]);
}
async function saveIndPlanEntry() {
  if (indPlanSaving || !canPerformEditAction("Save operational plan")) return;
  const itemId = Number(qs("indPlanItem").value);
  const month = qs("indPlanMonth").value;
  const rawQty = qs("indPlanQty").value.trim();
  const qty = Number(rawQty);
  const reason = qs("indPlanReason").value.trim();
  const err = qs("indPlanError");
  err.textContent = "";
  if (!itemId) { err.textContent = "Select a material."; return; }
  if (!month) { err.textContent = "Select a month."; return; }
  if (!rawQty || Number.isNaN(qty) || qty < 0) { err.textContent = "Enter a planned quantity of 0 or more."; return; }
  if (reason.length < 10) { err.textContent = "Enter a reason of at least 10 characters."; return; }
  indPlanSaving = true;
  qs("btnIndPlanSave").disabled = true;
  const { error } = await supabase.rpc("proc_pec_ind_set_planned_requirement", {
    p_stock_item_id: itemId, p_month_start: month, p_gross_required_qty: qty,
    p_reason: reason, p_is_active: qs("indPlanActive").checked,
  });
  indPlanSaving = false;
  qs("btnIndPlanSave").disabled = !canWriteModule();
  if (error) { err.textContent = pecWriterErrorText("Operational plan was not saved", error); return; }
  toast("Operational planned requirement saved.", "success");
  // The plan changed, so any earlier review of it is no longer valid.
  s4InvalidatePreview({ keepModal: false });
  await indPlanReload();
  qs("indPlanStatus").textContent = `Saved ${new Date().toLocaleTimeString()}. The change is recorded in the server audit trail. Review the requirements again before generating.`;
}

async function s4OpenReconciliation() {
  const pr=state.selectedPr;
  if(!pr || pr.status!=="draft" || !canPerformEditAction("Reconcile consumption coverage")) return;
  if(pecIsFrozenEvidencePr(pr)){
    toast("Frozen planning evidence already exists for this draft. A second reconciliation is not allowed.","error");
    return;
  }
  const modal=qs("s4ReconcileModalBackdrop");
  s4ReconcilePr=pr;
  s4ReconcileEvidence=null;
  const seq=++s4ReconRequestSeq;
  pecApplyReasonTemplate(qs("s4ReconcileReason"),PEC_REASON_TEMPLATES.reconcile);
  if(qs("s4ReconcileItemSearch"))qs("s4ReconcileItemSearch").value="";
  qs("s4ReconcileAcknowledged").checked=false;
  qs("s4ReconcileError").textContent="";
  qs("s4ReconcileSummary").textContent="Checking source evidence before draft reconciliation…";
  qs("s4ReconcileExceptions").textContent="";
  modal.classList.add("show");modal.setAttribute("aria-hidden","false");
  s4UpdateReconcileReady();
  const params={
    p_start:pr.horizon_start_month,p_end:pr.horizon_end_month,
    p_class:pr.material_class_id,
    p_rm_scope:pr.generation_filters?.rm_scope || "normal"
  };
  const result=await supabase.rpc("proc_pec_s4_new_pr_plan",params);
  if(seq!==s4ReconRequestSeq || !modal.classList.contains("show"))return;
  if(result.error || !Array.isArray(result.data)||!result.data.length){
    qs("s4ReconcileError").textContent=pecErrText(result.error || {message:"No planning materials"});
    return;
  }
  s4ReconcileEvidence=result.data;
  const sum=s4Summary(result.data);
  qs("s4ReconcileSummary").textContent=
    `${pr.pr_number}: ${sum.total} materials, ${sum.positive} positive eligible suggestions, ${sum.zeroMrp} zero-MRP additions and ${sum.review} exceptions. Untouched draft lines only; all prior edits preserved. This is an audited one-time operation.`;
  s4RenderExceptions(result.data,"s4ReconcileExceptions");
  refilterWhenAliasesArrive(result.data,()=>{
    if(qs("s4ReconcileItemSearch")?.value.trim() && s4ReconcileEvidence===result.data)s4RenderExceptions(result.data,"s4ReconcileExceptions");
  });
  s4UpdateReconcileReady();
}
function s4UpdateReconcileReady() {
  const b=qs("btnS4ReconcileConfirm");if(!b)return;
  b.disabled=!canWriteModule() || s4Reconciling || !s4ReconcilePr ||
    !s4ReconcileEvidence || !qs("s4ReconcileAcknowledged")?.checked ||
    (qs("s4ReconcileReason")?.value || "").trim().length<20;
}
function s4CloseReconciliation() {
  if(s4Reconciling)return;
  ++s4ReconRequestSeq;s4ReconcilePr=null;s4ReconcileEvidence=null;
  hideModalBackdrop(qs("s4ReconcileModalBackdrop"),[qs("btnPrS4Reconcile")]);
}
async function s4ApplyReconciliation() {
  if(!s4ReconcilePr || !s4ReconcileEvidence || !qs("s4ReconcileAcknowledged")?.checked ||
    (qs("s4ReconcileReason")?.value || "").trim().length<20 ||
    !canPerformEditAction("Reconcile draft PR"))return;
  s4Reconciling=true;s4UpdateReconcileReady();
  const pr=s4ReconcilePr;
  const result=await supabase.rpc("proc_pec_s4_reconcile_draft",{
    p_pr_id:pr.pr_id,p_expected_updated_at:pr.updated_at,
    p_reason:qs("s4ReconcileReason").value.trim(),p_confirm:true
  });
  s4Reconciling=false;
  if(result.error){
    qs("s4ReconcileError").textContent=
      pecWriterErrorText("S4 reconciliation was not applied",result.error);
    s4UpdateReconcileReady();return;
  }
  const receipt=result.data || {};
  s4CloseReconciliation();
  toast(`S4 reconciled: ${receipt.updated_untouched_lines || 0} untouched lines updated; ${receipt.added_missing_lines || 0} missing items added. Review exceptions before activation.`,"success");
  await loadPrHeaders();
  await loadPrLines(pr.pr_id);
  closePrViewModal(); // refresh the header from the new list before reopening
}

// Next PR number is a suggestion only. The existing unique index on
// proc_pr_header.pr_number remains authoritative on concurrent creates.
let prNumberSuggestionSeq = 0;

function suggestNextPrNumber(rows, year) {
  const y = String(year || "");
  if (!/^\d{4}$/.test(y)) return "";
  let highest = 0;
  const pattern = new RegExp("^PR-" + y + "-(\\d+)$", "i");
  for (const row of rows || []) {
    const m = pattern.exec(String(row?.pr_number || "").trim());
    if (m) {
      const n = Number(m[1]);
      if (Number.isSafeInteger(n) && n > highest) highest = n;
    }
  }
  const next = highest + 1;
  return `PR-${y}-${String(next).padStart(2, "0")}`;
}

async function updateGeneratePrNumberSuggestion() {
  const input = qs("prNewNumber");
  const hint = qs("prNumberHint");
  const seq = ++prNumberSuggestionSeq;
  const backdrop = qs("generatePrModalBackdrop");
  if (!input || !backdrop?.classList.contains("show") ||
      input.dataset.prUserEdited === "true") return;
  const year = (qs("prEffectiveFrom")?.value || "").slice(0, 4);
  if (hint) hint.textContent = "Checking the next available PR number…";
  try {
    // Unfiltered and read-only: the paged PR lens may omit older or filtered PRs.
    const headers = await rpcPecPrHeaders();
    if (seq !== prNumberSuggestionSeq || !backdrop.classList.contains("show") ||
        input.dataset.prUserEdited === "true") return;
    const suggested = suggestNextPrNumber(headers, year);
    if (suggested) {
      input.value = suggested;
      if (hint) hint.textContent = "Suggested from existing PRs. You may edit it. A duplicate number is rejected when generating.";
    } else if (hint) {
      hint.textContent = "Enter a PR number manually.";
    }
  } catch {
    if (seq !== prNumberSuggestionSeq || !backdrop.classList.contains("show") ||
        input.dataset.prUserEdited === "true") return;
    if (hint) hint.textContent = "Could not suggest a number. Enter one manually.";
  }
}

function openGeneratePrModal() {
  if (!canPerformEditAction("Generate PR")) return;
  s4InvalidatePreview();
  lastFocusedBeforeGeneratePrModal =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
  qs("prEffectiveFrom").value = new Date().toISOString().slice(0, 10);
  qs("prNewNumber").value = "";
  qs("prNewNumber").dataset.prUserEdited = "false";
  qs("prHorizonStart").value = "";
  qs("prHorizonEnd").value = "";
  qs("prMaterialClass").value = "";
  qs("prRmScope").value = "normal";
  qs("prRmScopeRow").style.display = "none";
  if (qs("prPlanMethod")) qs("prPlanMethod").dataset.userChosen = "false";
  pecSyncPlanMethod();
  pecApplyReasonTemplate(qs("prNotes"), pecNotesTemplateForRoute());
  if (qs("prNotesTemplateHint")) qs("prNotesTemplateHint").hidden = true;
  const backdrop = qs("generatePrModalBackdrop");
  backdrop.classList.add("show");
  backdrop.setAttribute("aria-hidden", "false");
  qs("prNewNumber")?.focus();
  void updateGeneratePrNumberSuggestion();
}

function updateGeneratePrRmScopeVisibility() {
  const materialClassId = Number(qs("prMaterialClass").value || 0);
  const rmScopeRow = qs("prRmScopeRow");
  if (!rmScopeRow) return;
  rmScopeRow.style.display = materialClassId === 1 ? "" : "none";
}

function closeGeneratePrModal() {
  if (qs("indPlanModalBackdrop")?.classList.contains("show")) closeIndPlanEditor();
  s4InvalidatePreview();
  ++prNumberSuggestionSeq; // discard an in-flight suggestion after dismissal
  const backdrop = qs("generatePrModalBackdrop");
  const active = document.activeElement;
  if (active instanceof HTMLElement && backdrop.contains(active)) {
    const fallback = qs("btnGeneratePr");
    if (
      lastFocusedBeforeGeneratePrModal instanceof HTMLElement &&
      document.contains(lastFocusedBeforeGeneratePrModal)
    ) {
      lastFocusedBeforeGeneratePrModal.focus();
    } else if (fallback) {
      fallback.focus();
    } else {
      active.blur();
    }
  }
  hideModalBackdrop(backdrop, [
    lastFocusedBeforeGeneratePrModal,
    qs("btnGeneratePr"),
  ]);
}

async function createIndentFromSelectedPr() {
  if (!canPerformEditAction("Create indent from PR")) return;
  if (!state.selectedPr) {
    toast("No PR selected.", "error");
    return;
  }
  if (state.selectedPr.status !== "active") {
    toast("PR must be active to create an indent.", "error");
    return;
  }
  await openIndentFromPrModal({ preselectedPrId: state.selectedPr.pr_id });
}

function monthToFirstDate(monthStr) {
  // Accepts "YYYY-MM" or "YYYY-MM-01"
  if (!monthStr) return null;
  const s = String(monthStr).trim();
  if (/^\d{4}-\d{2}$/.test(s)) return `${s}-01`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  return s; // fallback, will error if invalid
}

async function generateDraftPr() {
  if (!canPerformEditAction("Generate PR")) return;
  const prNumber = (qs("prNewNumber").value || "").trim();
  if (!prNumber) {
    toast("PR Number is required.", "error");
    return;
  }
  const effectiveFrom = qs("prEffectiveFrom").value;
  if (!effectiveFrom) {
    toast("Effective From date is required.", "error");
    return;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom)) {
    toast("Effective From must be a full date (YYYY-MM-DD).", "error");
    return;
  }
  const horizonStartRaw = qs("prHorizonStart").value || null;
  const horizonEndRaw = qs("prHorizonEnd").value || null;

  const horizonStart = monthToFirstDate(horizonStartRaw);
  const horizonEnd = monthToFirstDate(horizonEndRaw);
  const params = s4ParametersForGenerate();
  const materialClassId = params.p_class;
  if (!materialClassId) {
    toast("Select a material class (RM, PM or IND).", "error");
    return;
  }
  const notes = (qs("prNotes").value || "").trim() || null;
  const genFilters = { run: new Date().toISOString().slice(0, 10).replaceAll("-", "") };

  if (!s4PlanRows || s4PlanSignature !== s4CurrentSignature() ||
      !s4ReviewConfirmedSig || s4ReviewConfirmedSig !== s4PlanSignature ||
      !s5ConfirmedServerSignature || s5ConfirmedServerSignature !== s5ServerSignature) {
    toast("Review and confirm the requirements before generating.","error");
    return;
  }
  if (s4Generating) return;
  s4Generating=true;s4UpdateGenerateReady();
  setLoading(true);
  const { data: s5Receipt, error } = await supabase.rpc("proc_pec_s5_generate_pr", {
    p_pr_number: prNumber,
    p_effective_from_date: effectiveFrom, // must be YYYY-MM-DD
    p_horizon_start_month: horizonStart,
    p_horizon_end_month: horizonEnd,
    p_material_class_id: materialClassId,
    p_rm_scope: params.p_rm_scope,
    p_method: params.p_method,
    p_compare_history: params.p_compare_history,
    p_generation_filters: genFilters,
    p_notes: notes,
    p_expected_plan_signature: s5ConfirmedServerSignature,
    p_confirm: true,
  });
  setLoading(false);
  s4Generating=false;
  if (error) {
    // A changed plan (stock, indents, IND entries) is not an error to push through: review again.
    if (/changed since review|refresh and reconfirm/i.test(`${error?.message || ""}`)) {
      s4InvalidatePreview();
      toast("The plan changed since you reviewed it. Review the requirements again before generating.", "error");
      return;
    }
    s4UpdateGenerateReady();
    toast(pecWriterErrorText("Generate PR failed", error), "error");
    return;
  }
  s4UpdateGenerateReady();
  toast(`Draft PR generated (${pecMethodLabel(params.p_method)}): ${s5Receipt?.auto_evidenced_lines || 0} evidenced lines, ${s5Receipt?.review_required_lines || 0} items requiring review.`, "success");
  closeGeneratePrModal();
  // Reload list
  await loadPrHeaders();
}

function openPrAddLineModal() {
  if (!canPerformEditAction("Add PR line")) return;
  const backdrop = qs("prAddLineModalBackdrop");
  qs("prAddLineClass").value = "";
  backdrop.dataset.stockItemId = "";
  backdrop.dataset.uomId = "";
  const searchInput = qs("prAddLineItemSearch");
  const resultsList = qs("prAddLineItemResults");
  if (searchInput) {
    searchInput.value = "";
    searchInput.setAttribute("aria-expanded", "false");
  }
  if (resultsList) {
    resultsList.innerHTML = "";
    resultsList.classList.remove("show");
  }
  qs("prAddLineUomText").textContent = "—";
  qs("prAddLineQty").value = "";
  pecApplyReasonTemplate(qs("prAddLineReason"), PEC_REASON_TEMPLATES.addLine);
  backdrop.inert = false;
  backdrop.classList.add("show");
  backdrop.setAttribute("aria-hidden", "false");
  setTimeout(() => searchInput?.focus(), 50);
}

function closePrAddLineModal() {
  const backdrop = qs("prAddLineModalBackdrop");
  moveFocusOutsideModal(backdrop, [
    qs("btnPrAddLine"),
    qs("btnPrViewClose"),
    qs("btnGeneratePr"),
  ]);
  backdrop.inert = true;
  backdrop.classList.remove("show");
  backdrop.setAttribute("aria-hidden", "true");
}

async function savePrAddLine() {
  if (!canPerformEditAction("Add PR line")) return;
  if (!state.selectedPr) {
    toast("No PR selected.", "error");
    return;
  }
  const prId = Number(state.selectedPr.pr_id || 0);
  if (!prId) {
    toast("Invalid PR selection.", "error");
    return;
  }
  const backdrop = qs("prAddLineModalBackdrop");
  const stockItemId = Number(backdrop.dataset.stockItemId || "0");
  const uomId = Number(backdrop.dataset.uomId || "0");
  const qty = Number((qs("prAddLineQty").value || "").trim());
  const reason = pecAddLineReason(qs("prAddLineReason").value);
  const materialClassRaw = qs("prAddLineClass").value;
  const materialClassId = materialClassRaw ? Number(materialClassRaw) : null;
  if (!stockItemId) {
    toast("Select a stock item.", "error");
    return;
  }
  if (!uomId) {
    toast("UOM could not be determined. Re-select the stock item.", "error");
    return;
  }
  if (!qty || qty <= 0) {
    toast("Enter a valid requested qty.", "error");
    return;
  }
  setLoading(true);
  const { error } = await supabase.rpc("proc_pr_add_line", {
    p_pr_id: prId,
    p_material_class_id: materialClassId,
    p_stock_item_id: stockItemId,
    p_uom_id: uomId,
    p_requested_qty: qty,
    p_reason: reason,
  });
  setLoading(false);
  if (error) {
    toast(pecWriterErrorText("Add line failed", error), "error");
    return;
  }
  toast("Line added.", "success");
  closePrAddLineModal();

  await loadPrHeaders();
  await loadPrLines(prId);

  const updatedRow =
    state.prRows.find((row) => Number(row.pr_id) === prId) || state.selectedPr;
  if (updatedRow && qs("prViewModalBackdrop")?.classList.contains("show")) {
    refreshPrViewModal(updatedRow);
    applyPrLineFiltersAndRender();
  }
}

function openPrSetStatusModal(row, targetStatus) {
  const statusLabels = {
    active: "Activate PR",
    closed: "Close PR",
    cancelled: "Cancel PR",
  };
  if (!canPerformEditAction(statusLabels[targetStatus] || "Change PR status")) return;
  const backdrop = qs("prSetStatusModalBackdrop");
  const titles = {
    active: "Activate PR",
    closed: "Close PR",
    cancelled: "Cancel PR",
  };
  qs("prSetStatusTitle").textContent =
    titles[targetStatus] ?? "Change PR Status";
  qs("prSetStatusItem").textContent = row.pr_number;
  pecApplyReasonTemplate(qs("prSetStatusNote"),
    { active: PEC_REASON_TEMPLATES.statusActive, closed: PEC_REASON_TEMPLATES.statusClosed,
      cancelled: PEC_REASON_TEMPLATES.statusCancelled }[targetStatus] || "");
  backdrop.inert = false;
  backdrop.dataset.prId = String(row.pr_id);
  backdrop.dataset.targetStatus = targetStatus;
  backdrop.classList.add("show");
  backdrop.setAttribute("aria-hidden", "false");
}

function closePrSetStatusModal() {
  const backdrop = qs("prSetStatusModalBackdrop");
  moveFocusOutsideModal(backdrop, [
    qs("btnPrClosePr"),
    qs("btnPrViewClose"),
    qs("btnGeneratePr"),
  ]);
  backdrop.inert = true;
  backdrop.classList.remove("show");
  backdrop.setAttribute("aria-hidden", "true");
}

async function confirmPrSetStatus() {
  const backdrop = qs("prSetStatusModalBackdrop");
  const targetStatus = backdrop.dataset.targetStatus;
  const statusLabels = {
    active: "Activate PR",
    closed: "Close PR",
    cancelled: "Cancel PR",
  };
  if (!canPerformEditAction(statusLabels[targetStatus] || "Change PR status")) return;
  const prId = Number(backdrop.dataset.prId);
  const note = (qs("prSetStatusNote").value || "").trim() || null;
  setLoading(true);
  const { error } = await supabase.rpc("proc_pr_set_status", {
    p_pr_id: prId,
    p_status: targetStatus,
    p_note: note,
  });
  setLoading(false);
  if (error) {
    toast(`Status change failed: ${error.message}`, "error");
    return;
  }
  const currentPr =
    state.selectedPr?.pr_id === prId
      ? state.selectedPr
      : state.prRows.find((row) => Number(row.pr_id) === prId) || null;
  if (currentPr) {
    currentPr.status = targetStatus;
  }
  if (state.selectedPr?.pr_id === prId) {
    state.selectedPr.status = targetStatus;
  }
  state.prRows.forEach((row) => {
    if (Number(row.pr_id) === prId) row.status = targetStatus;
  });

  toast(`PR status set to ${targetStatus}.`, "success");
  closePrSetStatusModal();
  await loadPrHeaders();
  if (state.selectedPr?.pr_id === prId) {
    await loadPrLines(prId);
  }

  const updatedRow =
    state.prRows.find((row) => Number(row.pr_id) === prId) ||
    (state.selectedPr?.pr_id === prId ? state.selectedPr : null);
  if (updatedRow && qs("prViewModalBackdrop")?.classList.contains("show")) {
    refreshPrViewModal(updatedRow);
    applyPrLineFiltersAndRender();
  }
}

function wirePrControls() {
  qs("prTitleToggle")?.addEventListener("click", () => {
    setPrSecondaryInfoOpen(qs("prDetailMeta")?.hidden !== false);
  });
  qs("btnGeneratePr").addEventListener("click", openGeneratePrModal);
  qs("btnGenS4Preview")?.addEventListener("click",s4PreviewForGenerate);
  qs("btnGenS4ReviewAgain")?.addEventListener("click",s4PreviewForGenerate);
  qs("genS4Compare")?.addEventListener("change",()=>{
    if(qs("s4ReviewModalBackdrop")?.classList.contains("show"))s4PreviewForGenerate();
    else s4InvalidatePreview();
  });
  ["prNotes","s4ReconcileReason","prAddLineReason","prSetStatusNote"].forEach(id=>pecWireReasonField(qs(id)));
  qs("btnPrNotesUseTemplate")?.addEventListener("click",()=>{
    pecApplyReasonTemplate(qs("prNotes"),pecNotesTemplateForRoute());
    pecSyncNotesTemplate();
  });
  ["prMaterialClass","prRmScope"].forEach(id=>qs(id)?.addEventListener("change",pecSyncRouteUi));
  qs("prPlanMethod")?.addEventListener("change",()=>{
    qs("prPlanMethod").dataset.userChosen="true";
    pecSyncRouteUi();
  });
  qs("btnIndPlanEditor")?.addEventListener("click",openIndPlanEditor);
  qs("btnIndPlanClose")?.addEventListener("click",closeIndPlanEditor);
  qs("btnIndPlanDone")?.addEventListener("click",closeIndPlanEditor);
  qs("btnIndPlanSave")?.addEventListener("click",saveIndPlanEntry);
  qs("indPlanItem")?.addEventListener("change",indPlanOnItemChange);
  qs("indPlanMonth")?.addEventListener("change",indPlanPrefillFromSelection);
  qs("indPlanForm")?.addEventListener("submit",(e)=>{e.preventDefault();saveIndPlanEntry();});
  qs("indPlanList")?.addEventListener("click",(e)=>{
    const chip=e.target.closest("button[data-ind-item]");
    if(chip)indPlanSelect(Number(chip.dataset.indItem),chip.dataset.indMonth);
  });
  qs("indPlanModalBackdrop")?.addEventListener("click",(e)=>{
    if(e.target.id==="indPlanModalBackdrop")closeIndPlanEditor();
  });
  pecWireReasonField(qs("indPlanReason"));
  qs("prHorizonStart")?.addEventListener("change",pecSyncPlanMethod);
  qs("btnS4ReviewBack")?.addEventListener("click",s4CloseReview);
  qs("btnS4ReviewClose")?.addEventListener("click",s4CloseReview);
  qs("btnS4ReviewConfirm")?.addEventListener("click",s4ConfirmReview);
  qs("s4ReviewModalBackdrop")?.addEventListener("click",e=>{
    if(e.target.id==="s4ReviewModalBackdrop")s4CloseReview();
  });
  wirePrMoreMenu();
  qs("genS4ItemSearch")?.addEventListener("input",()=>{
    if(s4PlanRows)s4RenderExceptions(s4PlanRows,"genS4PreviewExceptions");
  });
  qs("s4ReconcileItemSearch")?.addEventListener("input",()=>{
    if(s4ReconcileEvidence)s4RenderExceptions(s4ReconcileEvidence,"s4ReconcileExceptions");
  });
  qs("genS4Acknowledged")?.addEventListener("change",s4UpdateReviewReady);
  ["prHorizonStart","prHorizonEnd","prMaterialClass","prRmScope","prPlanMethod"].forEach(id=>{
    qs(id)?.addEventListener("change",()=>s4InvalidatePreview());
    qs(id)?.addEventListener("input",()=>{ if(s4ReviewConfirmedSig||s4PlanRows)s4InvalidatePreview(); });
  });
  qs("btnPrS4Reconcile")?.addEventListener("click",s4OpenReconciliation);
  qs("btnS4ReconcileClose")?.addEventListener("click",s4CloseReconciliation);
  qs("btnS4ReconcileCancel")?.addEventListener("click",s4CloseReconciliation);
  qs("s4ReconcileReason")?.addEventListener("input",s4UpdateReconcileReady);
  qs("s4ReconcileAcknowledged")?.addEventListener("change",s4UpdateReconcileReady);
  qs("btnS4ReconcileConfirm")?.addEventListener("click",s4ApplyReconciliation);
  qs("s4ReconcileModalBackdrop")?.addEventListener("click",e=>{
    if(e.target.id==="s4ReconcileModalBackdrop")s4CloseReconciliation();
  });
  // PR detail modal
  qs("btnPrViewClose").addEventListener("click", closePrViewModal);
  qs("btnPrCoveragePreview")?.addEventListener("click", openCcfPreview);
  qs("btnCcfPreviewClose")?.addEventListener("click", closeCcfPreview);
  qs("btnCcfPreviewDone")?.addEventListener("click", closeCcfPreview);
  qs("ccfPreviewFilter")?.addEventListener("change", renderCcfPreview);
  // The preview can be opened at desktop width then rotated/resized to mobile.
  // Re-render the compact rows at the breakpoint instead of stretching the
  // already-created nine-cell desktop table into oversized mobile cards.
  window.matchMedia("(max-width: 680px)").addEventListener("change", () => {
    if (qs("ccfPreviewModalBackdrop")?.classList.contains("show")) {
      renderCcfPreview();
    }
  });
  qs("ccfPreviewModalBackdrop")?.addEventListener("click", (event) => {
    if (event.target.id === "ccfPreviewModalBackdrop") closeCcfPreview();
  });
  qs("btnPrExportMenu")?.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleExportMenu("prExportMenu", qs("btnPrExportMenu"));
  });
  qs("btnPrExportPdf")?.addEventListener("click", () => {
    closeAllExportMenus();
    void exportPrFormWithNames(exportPrFormPdf);
  });
  qs("btnPrExportCsv")?.addEventListener("click", () => {
    closeAllExportMenus();
    void exportPrFormWithNames(exportPrFormCsv);
  });
  wirePrLineTableActions();
  wireLiveSearchInput({
    inputId: "prLineSearch",
    clearId: "prLineSearchClear",
    onSearch: () => {
      applyPrLineFiltersAndRender();
    },
    debounceMs: 150,
  });
  qs("prLineFilter")?.addEventListener("change", () => {
    applyPrLineFiltersAndRender();
  });
  qs("prLinePageSize")?.addEventListener("change", () => {
    const sizeVal = Number(qs("prLinePageSize")?.value || "50");
    prLinePageSize = Number.isFinite(sizeVal) && sizeVal > 0 ? sizeVal : 50;
    applyPrLineFiltersAndRender();
  });
  qs("prLinesScroll")?.addEventListener("scroll", () => {
    maybeLoadMorePrLines();
  });
  qs("prViewModalBackdrop").addEventListener("click", (e) => {
    if (e.target.id === "prViewModalBackdrop") closePrViewModal();
  });
  // Generate PR modal buttons
  qs("btnGenPrCancel").addEventListener("click", closeGeneratePrModal);
  qs("btnGenPrClose").addEventListener("click", closeGeneratePrModal);
  qs("btnGenPrConfirm").addEventListener("click", generateDraftPr);
  qs("prNewNumber").addEventListener("input", () => {
    qs("prNewNumber").dataset.prUserEdited = "true";
    ++prNumberSuggestionSeq;
    const hint = qs("prNumberHint");
    if (hint) hint.textContent = "Custom PR number. Uniqueness is checked when generating.";
  });
  qs("prEffectiveFrom").addEventListener("change", () => {
    if (qs("prNewNumber").dataset.prUserEdited !== "true") {
      void updateGeneratePrNumberSuggestion();
    }
  });
  qs("prMaterialClass").addEventListener(
    "change",
    updateGeneratePrRmScopeVisibility,
  );
  qs("generatePrModalBackdrop").addEventListener("click", (e) => {
    if (e.target.id === "generatePrModalBackdrop") closeGeneratePrModal();
  });
  ["prFilterStatus", "prFilterClass"].forEach((id) =>
    qs(id).addEventListener("change", () => {
      loadPrHeaders();
    }),
  );
  wireLiveSearchInput({
    inputId: "prSearch",
    clearId: "prSearchClear",
    onSearch: () => {
      loadPrHeaders();
    },
  });

  // PR lines header actions
  qs("btnPrAddLine").addEventListener("click", () => {
    if (!state.selectedPr) {
      toast("Select a PR first.", "error");
      return;
    }
    if (state.selectedPr.status !== "draft") {
      toast("Locked after activation.", "error");
      return;
    }
    openPrAddLineModal();
  });
  qs("btnPrRebuildFromMrp").addEventListener("click", () => {
    if (!state.selectedPr || state.selectedPr.status !== "draft") return;
    openPrRebuildModal();
  });
  qs("btnPrDeleteDraft")?.addEventListener("click", async () => {
    const pr = state.selectedPr;
    if (!pr) {
      toast("Select a PR first.", "error");
      return;
    }
    const confirmed = await confirmHardDelete({
      title: "Delete Draft PR?",
      message:
        "This will permanently delete the draft PR and all its lines. This cannot be undone.",
      onConfirm: async (reason) => {
        const { error } = await supabase.rpc("proc_pr_delete_draft", {
          p_pr_id: pr.pr_id,
          p_reason: reason,
        });
        if (error) throw new Error(error.message);
      },
    });
    if (!confirmed) return;
    toast("Draft PR deleted.", "success");
    state.selectedPr = null;
    state.prLinesRows = [];
    closePrViewModal();
    await loadPrHeaders();
  });
  qs("btnPrActivate").addEventListener("click", () => {
    if (!state.selectedPr) return;
    openPrSetStatusModal(state.selectedPr, "active");
  });
  qs("btnPrClosePr").addEventListener("click", () => {
    if (!state.selectedPr) return;
    const targetStatus =
      state.selectedPr.status === "draft" ? "cancelled" : "closed";
    openPrSetStatusModal(state.selectedPr, targetStatus);
  });
  qs("btnPrCreateIndent").addEventListener("click", createIndentFromSelectedPr);
  qs("btnPrAddLineClose")?.addEventListener("click", closePrAddLineModal);
  qs("btnPrAddLineCancel").addEventListener("click", closePrAddLineModal);
  qs("btnPrAddLineSave").addEventListener("click", savePrAddLine);
  qs("prAddLineModalBackdrop").addEventListener("click", (e) => {
    if (e.target.id === "prAddLineModalBackdrop") closePrAddLineModal();
  });
  qs("btnPrRebuildCancel").addEventListener("click", closePrRebuildModal);
  qs("btnPrRebuildClose").addEventListener("click", closePrRebuildModal);
  qs("btnPrRebuildConfirm").addEventListener("click", confirmPrRebuildFromMrp);
  qs("prRebuildModalBackdrop").addEventListener("click", (e) => {
    if (e.target.id === "prRebuildModalBackdrop") closePrRebuildModal();
  });
  qs("btnPrSetStatusClose")?.addEventListener("click", closePrSetStatusModal);
  qs("btnPrSetStatusCancel").addEventListener("click", closePrSetStatusModal);
  qs("btnPrSetStatusConfirm").addEventListener("click", confirmPrSetStatus);
  qs("prSetStatusModalBackdrop").addEventListener("click", (e) => {
    if (e.target.id === "prSetStatusModalBackdrop") closePrSetStatusModal();
  });

  // Indent creation modals
  qs("btnCreateIndentClose")?.addEventListener("click", closeCreateIndentModal);
  qs("btnCiCancel").addEventListener("click", closeCreateIndentModal);
  qs("btnCiCreate").addEventListener("click", saveCreateIndent);
  qs("createIndentModalBackdrop").addEventListener("click", (e) => {
    if (e.target.id === "createIndentModalBackdrop") closeCreateIndentModal();
  });
  qs("btnIndentFromPrClose")?.addEventListener("click", closeIndentFromPrModal);
  qs("btnIfpCancel").addEventListener("click", closeIndentFromPrModal);
  qs("btnIfpCreate").addEventListener("click", saveIndentFromPr);
  qs("indentFromPrModalBackdrop").addEventListener("click", (e) => {
    if (e.target.id === "indentFromPrModalBackdrop") closeIndentFromPrModal();
  });

  // Indent add/edit line modal
  qs("btnIalCancel").addEventListener("click", closeIndentAddLineModal);
  qs("btnIalSave").addEventListener("click", saveIndentAddLine);
  qs("indentAddLineModalBackdrop").addEventListener("click", (e) => {
    if (e.target.id === "indentAddLineModalBackdrop") closeIndentAddLineModal();
  });
}

// ─── EXCESS TAB ───────────────────────────────────────────────────────────────

function renderExcess() {
  const tbody = qs("eTbody");
  tbody.innerHTML = "";
  if (!state.excessRows.length) {
    const failed = excessFeed.state.error;
    if (failed) renderFeedErrorState(tbody, 8, "Excess purchases", failed, () => excessFeed.retry());
    else if (excessFeed.state.loading || !excessFeed.state.loadedOnce) tbody.innerHTML = "";
    else renderTableStateRow(tbody, 8, "empty", "No excess purchases match the current filters.", "Widen the date range or clear filters.");
  }
  for (const row of state.excessRows) {
    const tr = document.createElement("tr");
    tr.classList.add("clickable-row");
    tr.style.cursor = "pointer";
    tr.innerHTML = `
      <td>
        <div>${esc(row.voucher_number ?? "")}</div>
        <div class="muted">${esc(row.voucher_date ?? "")}</div>
      </td>
      <td>${itemNames.html(row.stock_item_id, row.stock_item_name)}</td>
      <td>${esc(displayMaterialClassCode(row.material_class_code ?? ""))}</td>
      <td>${fmt(row.purchase_qty)}</td>
      <td>${fmt(row.allocated_qty)}</td>
      <td>${fmt(row.unallocated_qty)}</td>
      <td>${fmt(row.accepted_qty)}</td>
      <td>${fmt(row.net_unallocated_qty)}</td>
    `;
    tr.addEventListener("click", () => {
      openExcessPurchaseModal(row);
    });
    tbody.appendChild(tr);
  }
  const total = state.excessTotalCount;
  qs("eMeta").textContent = `${total} line${total !== 1 ? "s" : ""}`;
  const sum = qs("eSummary");
  if (sum) sum.textContent = getExcessFilterSummary();
  updateTabCount("tabCountExcess", total);
}

function formatIsoDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getExcessDateRange() {
  const preset = state.excessFilters.datePreset || "30d";
  const today = new Date();
  const end = formatIsoDate(today);
  if (preset === "custom") {
    return {
      from: state.excessFilters.dateFrom || "",
      to: state.excessFilters.dateTo || "",
      label:
        state.excessFilters.dateFrom || state.excessFilters.dateTo
          ? `${state.excessFilters.dateFrom || "…"} to ${state.excessFilters.dateTo || "…"}`
          : "custom range",
    };
  }
  if (preset === "7d") {
    const from = new Date(today);
    from.setDate(today.getDate() - 7);
    return { from: formatIsoDate(from), to: end, label: "last 7 days" };
  }
  if (preset === "fy") {
    const from = new Date(today);
    from.setDate(today.getDate() - 365);
    return { from: formatIsoDate(from), to: end, label: "last 365 days" };
  }
  const from = new Date(today);
  from.setDate(today.getDate() - 30);
  return { from: formatIsoDate(from), to: end, label: "last 30 days" };
}

function getExcessFilterSummary() {
  const parts = [];
  const filters = state.excessFilters;
  if (filters.materialClassId) parts.push(filters.materialClassId);
  const dateRange = getExcessDateRange();
  if (filters.datePreset !== "custom" || dateRange.from || dateRange.to) {
    parts.push(dateRange.label);
  }
  if (Number(filters.minQty) > 0) parts.push(`min ${Number(filters.minQty)}`);
  if (filters.vendorQ) parts.push(`vendor: '${filters.vendorQ}'`);
  if (filters.itemQ) parts.push(`item: '${filters.itemQ}'`);
  if (filters.unmappedOnly) parts.push("unmapped only");
  const quickSearch = (qs("eSearch")?.value || "").trim();
  if (quickSearch) parts.push(`search: '${quickSearch}'`);
  return parts.join(" • ");
}

function applyExcessFilterChange(patch = {}) {
  Object.assign(state.excessFilters, patch);
  syncExcessFilterBadge();
  loadExcess();
}

function getExcessActiveFilterCount() {
  const filters = state.excessFilters || {};
  let count = 0;
  if (filters.materialClassId) count += 1;
  if ((filters.datePreset || "30d") !== "30d") count += 1;
  if (filters.dateFrom) count += 1;
  if (filters.dateTo) count += 1;
  if (Number(filters.minQty || 0) > 0) count += 1;
  if ((filters.vendorQ || "").trim()) count += 1;
  if ((filters.itemQ || "").trim()) count += 1;
  if (filters.unmappedOnly) count += 1;
  return count;
}

function syncExcessFilterBadge() {
  const badge = qs("eFilterBadge");
  const btn = qs("eFilterBtn");
  if (!btn) return;
  const count = getExcessActiveFilterCount();
  if (badge) {
    badge.textContent = String(count);
    badge.style.display = count > 0 ? "" : "none";
  }
  btn.classList.toggle("pec-filter-btn--active", count > 0);
}

// One builder for every Excess read (table page AND tab badge) so they can
// never disagree: active/default filters incl. the preset date range.
function buildExcessRpcParams(opts) {
  const { limit, offset } = opts;
  const search = (qs("eSearch")?.value || "").trim();
  const filters = state.excessFilters;
  const dateRange = getExcessDateRange();
  const minQty = Number(filters.minQty) || 0;
  return {
    p_q: search || null,
    p_material_class_code: filters.materialClassId
      ? canonicalMaterialClassCode(filters.materialClassId)
      : null,
    p_date_from: dateRange.from || null,
    p_date_to: dateRange.to || null,
    p_min_qty: minQty > 0 ? minQty : null,
    p_vendor_q: filters.vendorQ || null,
    p_item_q: filters.itemQ || null,
    p_unmapped_only: Boolean(filters.unmappedOnly),
    p_limit: clampPageLimit(limit),
    p_offset: offset,
  };
}

const excessFeed = createFeed({
  name: "excess",
  scrollId: "eScroll",
  pageSize: () => state.pageSize,
  // Filters/search/date range are snapshotted at reset; later pages reuse them.
  snapshotParams: () => buildExcessRpcParams({ limit: 1, offset: 0 }),
  fetchPage: ({ params, limit, offset, signal }) =>
    rpcPecPaged(
      "proc_pec_purchase_excess_filtered_paged",
      { ...params, p_limit: clampPageLimit(limit), p_offset: offset },
      signal,
    ),
  keyOf: (r) => r.purchase_fact_id ?? `${r.voucher_number}|${r.stock_item_id}|${r.voucher_date}`,
  onUpdate: (f) => {
    state.excessRows = f.rows;
    state.excessTotalCount = f.total;
    if (f.error && !f.rows.length) {
      toast(`Failed to load excess purchases: ${pecErrText(f.error)}`, "error");
    }
    renderExcess();
  },
});

async function loadExcess() {
  setTabTableLoading("excess", true);
  try {
    await excessFeed.reset();
  } finally {
    setTabTableLoading("excess", false);
  }
}

function renderExcessAudit() {
  const tbody = qs("eAuditTbody");
  tbody.innerHTML = "";
  if (!state.excessAuditRows.length) {
    const failed = excessAuditFeed.state.error;
    renderTableStateRow(
      tbody,
      5,
      failed ? "error" : "empty",
      failed ? "Acceptance audit could not be loaded." : "No excess acceptances recorded.",
      failed ? "Close and reopen the audit to retry." : "",
    );
  }
  for (const row of state.excessAuditRows) {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${esc(row.accepted_at ?? row.created_at ?? "")}</td>
      <td>${itemNames.html(row.stock_item_id, row.stock_item_name)}</td>
      <td>${fmt(row.accepted_qty)}</td>
      <td>${esc(row.reason ?? "")}</td>
      <td>${esc(row.accepted_by ?? row.user_email ?? "")}</td>
    `;
    tbody.appendChild(tr);
  }
  const total = state.excessAuditTotalCount;
  qs("eAuditMeta").textContent = `${total} line${total !== 1 ? "s" : ""}`;
}

const excessAuditFeed = createFeed({
  name: "excessAudit",
  scrollId: "eAuditScroll",
  pageSize: () => state.pageSize,
  fetchPage: ({ limit, offset, signal }) => rpcPecExcessAuditPaged({ limit, offset, signal }),
  keyOf: (r) => r.audit_id ?? r.acceptance_id ?? r.id ?? `${r.accepted_at}|${r.stock_item_name}|${r.accepted_qty}|${r.reason}`,
  onUpdate: (f) => {
    state.excessAuditRows = f.rows;
    state.excessAuditTotalCount = f.total;
    if (f.error && !f.rows.length) {
      toast(`Failed to load acceptance audit: ${pecErrText(f.error)}`, "error");
    }
    renderExcessAudit();
  },
});

async function loadExcessAuditPaged() {
  await excessAuditFeed.reset();
}

function openExcessAuditModal() {
  const backdrop = qs("eAuditModalBackdrop");
  if (!backdrop) return;
  backdrop.removeAttribute("inert");
  backdrop.classList.add("show");
  backdrop.setAttribute("aria-hidden", "false");
  loadExcessAuditPaged();
}

function closeExcessAuditModal() {
  const backdrop = qs("eAuditModalBackdrop");
  if (!backdrop) return;
  backdrop.setAttribute("inert", "");
  hideModalBackdrop(backdrop, [qs("eAuditBtn"), qs("eSearch")]);
}

function updateExcessAcceptState() {
  const row = state.excessModal || {};
  const max = Number(row.net_unallocated_qty || 0);
  const qty = Number(qs("excessAcceptQty")?.value || 0);
  const reason = (qs("excessAcceptReason")?.value || "").trim();
  const ok = qty > 0 && qty <= max && reason.length >= 10;
  const btn = qs("btnExcessAccept");
  if (!btn) return;
  if (!canWriteModule()) {
    btn.disabled = true;
    btn.setAttribute("title", "Read-only access");
    return;
  }
  btn.disabled = !ok;
  if (ok) {
    btn.removeAttribute("title");
  }
}

function openExcessPurchaseModal(row) {
  const backdrop = qs("acceptExcessModalBackdrop");
  backdrop.classList.add("show");
  backdrop.setAttribute("aria-hidden", "false");
  requestAnimationFrame(() => qs("excessAcceptQty")?.focus());
  state.excessModal = row;

  const subtitleParts = [];
  subtitleParts.push(`Fact #${row.purchase_fact_id ?? "—"}`);
  if (row.voucher_date) subtitleParts.push(String(row.voucher_date));
  if (row.vendor_display_name && String(row.vendor_display_name).trim()) {
    subtitleParts.push(String(row.vendor_display_name).trim());
  }
  qs("excessModalSub").textContent = subtitleParts.join(" • ");
  qs("excessItemValue").innerHTML =
    itemNames.html(row.stock_item_id, String(row.stock_item_name ?? "").trim()) || "—";
  qs("excessItemCodeValue").textContent =
    row.stock_item_code && String(row.stock_item_code).trim()
      ? String(row.stock_item_code).trim()
      : "—";
  qs("excessUomValue").textContent =
    row.uom_code && String(row.uom_code).trim()
      ? String(row.uom_code).trim()
      : "—";
  qs("excessPurchaseQtyValue").textContent =
    row.purchase_qty == null ? "—" : fmt(row.purchase_qty);
  qs("excessAllocatedQtyValue").textContent =
    row.allocated_qty == null ? "—" : fmt(row.allocated_qty);
  qs("excessNetUnallocValue").textContent =
    row.net_unallocated_qty == null ? "—" : fmt(row.net_unallocated_qty);
  qs("excessAcceptMax").textContent =
    row.net_unallocated_qty == null ? "—" : fmt(row.net_unallocated_qty);
  const max = Number(row.net_unallocated_qty || 0);
  qs("excessAcceptQty").value = max > 0 ? String(max) : "0";
  qs("excessAcceptQty").max = String(max);
  qs("excessAcceptReason").value = "";
  backdrop.dataset.purchaseFactId = String(row.purchase_fact_id);
  backdrop.dataset.maxQty = String(max);
  updateExcessAcceptState();
  applyPermissionUi();
}

function closeAcceptExcessModal() {
  const backdrop = qs("acceptExcessModalBackdrop");
  state.excessModal = null;
  hideModalBackdrop(backdrop, [qs("eSearch")]);
}

async function saveAcceptExcess() {
  if (!canPerformEditAction("Accept excess purchase")) return;
  const backdrop = qs("acceptExcessModalBackdrop");
  const purchaseFactId = Number(backdrop.dataset.purchaseFactId);
  const maxQty = Number(backdrop.dataset.maxQty);
  const qty = Number(qs("excessAcceptQty").value || 0);
  const reason = (qs("excessAcceptReason").value || "").trim();
  if (Number.isNaN(qty) || qty <= 0) {
    toast("Enter a valid quantity greater than zero.", "error");
    return;
  }
  if (qty > maxQty) {
    toast(`Quantity cannot exceed max unallocated (${fmt(maxQty)}).`, "error");
    return;
  }
  if (reason.length < 10) {
    toast("Reason is required (minimum 10 characters).", "error");
    return;
  }
  const { error } = await supabase.rpc("proc_indent_accept_excess", {
    p_purchase_fact_id: purchaseFactId,
    p_accept_qty: qty,
    p_reason: reason,
  });
  if (error) {
    toast(`Accept excess failed: ${error.message}`, "error");
    return;
  }
  toast("Excess accepted.", "success");
  closeAcceptExcessModal();
  await loadExcess();
  if (qs("eAuditModalBackdrop")?.classList.contains("show")) {
    await loadExcessAuditPaged();
  }
}

function wireExcessControls() {
  qs("eHelpBtn")?.addEventListener("click", () => {
    setExcessHelpOpen(!qs("eHelp")?.classList.contains("open"));
  });
  wireLiveSearchInput({
    inputId: "eSearch",
    clearId: "eSearchClear",
    onSearch: () => {
      loadExcess();
    },
  });
  const applyExcessFilterSearchVendor = debounce((value) => {
    applyExcessFilterChange({ vendorQ: value.trim() });
  }, 250);
  const applyExcessFilterSearchItem = debounce((value) => {
    applyExcessFilterChange({ itemQ: value.trim() });
  }, 250);


  syncExcessFilterBadge();

  qs("eFMaterialClass")?.addEventListener("change", (e) => {
    applyExcessFilterChange({ materialClassId: e.target.value });
  });
  qs("eFDatePreset")?.addEventListener("change", (e) => {
    applyExcessFilterChange({ datePreset: e.target.value });
  });
  qs("eFDateFrom")?.addEventListener("change", (e) => {
    applyExcessFilterChange({ dateFrom: e.target.value, datePreset: "custom" });
  });
  qs("eFDateTo")?.addEventListener("change", (e) => {
    applyExcessFilterChange({ dateTo: e.target.value, datePreset: "custom" });
  });
  qs("eFMinQty")?.addEventListener("input", (e) => {
    applyExcessFilterChange({ minQty: Number(e.target.value || 0) });
  });
  qs("eFVendorQ")?.addEventListener("input", (e) => {
    applyExcessFilterSearchVendor(e.target.value || "");
  });
  qs("eFItemQ")?.addEventListener("input", (e) => {
    applyExcessFilterSearchItem(e.target.value || "");
  });
  qs("eFUnmappedOnly")?.addEventListener("change", (e) => {
    applyExcessFilterChange({ unmappedOnly: e.target.checked });
  });

  qs("btnAcceptExcessCancel").addEventListener("click", closeAcceptExcessModal);
  qs("btnAcceptExcessClose")?.addEventListener("click", closeAcceptExcessModal);
  qs("btnExcessAccept").addEventListener("click", saveAcceptExcess);
  qs("excessAcceptQty").addEventListener("input", updateExcessAcceptState);
  qs("excessAcceptReason").addEventListener("input", updateExcessAcceptState);
  qs("acceptExcessModalBackdrop").addEventListener("click", (e) => {
    if (e.target.id === "acceptExcessModalBackdrop") closeAcceptExcessModal();
  });

  qs("eAuditBtn")?.addEventListener("click", openExcessAuditModal);
  qs("btnEAuditClose")?.addEventListener("click", closeExcessAuditModal);
  qs("eAuditModalBackdrop")?.addEventListener("click", (e) => {
    if (e.target.id === "eAuditModalBackdrop") closeExcessAuditModal();
  });
}

function showLoadingMask(message = "Loading...") {
  setTabTableLoading("vendor-buylist", true, message);
}

function hideLoadingMask() {
  setTabTableLoading("vendor-buylist", false);
}

function toastError(prefix, error) {
  const msg = error?.message || String(error || "Unknown error");
  toast(`${prefix}: ${msg}`, "error");
}

function fmtFixed(n, digits = 2) {
  if (n === null || n === undefined || n === "") return "";
  const x = Number(n);
  if (Number.isNaN(x)) return String(n);
  return x.toLocaleString(undefined, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

const CANONICAL_RATE_STATUSES = new Set([
  "with_rate",
  "rate_pending",
  "mixed_rate",
  "not_applicable",
]);

function isAssignedRateRow(row) {
  const status = String(row?.assignment_status ?? "").toLowerCase();
  if (status === "assigned") return true;
  if (status === "unassigned") return false;
  if (row?.has_vendor === true || String(row?.has_vendor) === "true") return true;
  if (row?.has_vendor === false || String(row?.has_vendor) === "false")
    return false;
  if (row?.vendor_id != null && row?.vendor_id !== "") return true;
  return false;
}

function getVwlOperationalBucketKey(row) {
  const explicit = String(row?.vendor_bucket_key ?? "").trim();
  if (explicit) return explicit;

  if (!isAssignedRateRow(row)) return "UNASSIGNED";

  const vendorId = normalizeVendorId(row?.vendor_id);
  return vendorId ? `VENDOR:${vendorId}` : "UNASSIGNED";
}

function getVwlOperationalBucketName(row) {
  const explicit = String(row?.vendor_bucket_name ?? "").trim();
  if (explicit) return explicit;

  if (getVwlOperationalBucketKey(row) === "UNASSIGNED") {
    return "UNASSIGNED";
  }

  return String(row?.vendor_name ?? "").trim() || "UNASSIGNED";
}

function getVwlOperationalBucketType(row) {
  const explicit = String(row?.vendor_bucket_type ?? "").trim();
  if (explicit) return explicit;

  const key = getVwlOperationalBucketKey(row);
  if (key === "UNASSIGNED") return "UNASSIGNED";
  if (key === "LOCAL_PURCHASE") return "LOCAL_PURCHASE";
  return "ACTUAL_VENDOR";
}

function getVwlOperationalFilterValue(row) {
  const type = getVwlOperationalBucketType(row);
  const key = getVwlOperationalBucketKey(row);

  if (type === "LOCAL_PURCHASE" || key === "LOCAL_PURCHASE") {
    return "bucket:LOCAL_PURCHASE";
  }

  if (type === "UNASSIGNED" || key === "UNASSIGNED") {
    return "bucket:UNASSIGNED";
  }

  const vendorId = normalizeVendorId(row?.vendor_id);
  return vendorId ? `vendor:${vendorId}` : "bucket:UNASSIGNED";
}

function getVwlOperationalRowKey(row) {
  return [
    getVwlOperationalBucketKey(row),
    row?.material_class_id ?? "",
    row?.stock_item_id ?? "",
    row?.uom_id ?? "",
  ].join("|");
}

function matchesVwlOperationalFilter(row, filterValue) {
  const selected = String(filterValue ?? "").trim();
  if (!selected) return true;
  return getVwlOperationalFilterValue(row) === selected;
}

function buildVwlOperationalFilterOptions(rows) {
  const byValue = new Map();

  for (const row of rows || []) {
    const value = getVwlOperationalFilterValue(row);
    const type = getVwlOperationalBucketType(row);
    const label = getVwlOperationalBucketName(row);

    if (!value || byValue.has(value)) continue;

    byValue.set(value, {
      value,
      label,
      type,
    });
  }

  return [...byValue.values()].sort((a, b) => {
    const rank = (type) => {
      if (type === "LOCAL_PURCHASE") return 0;
      if (type === "ACTUAL_VENDOR") return 1;
      if (type === "UNASSIGNED") return 2;
      return 3;
    };

    const rankDiff = rank(a.type) - rank(b.type);
    if (rankDiff !== 0) return rankDiff;

    return a.label.localeCompare(b.label);
  });
}

// Options for ALL rows matching the upstream filters (server-side) -> same
// shape as buildVwlOperationalFilterOptions: { value, label, type }.
function normalizeVwlServerFilterOptions(rows) {
  return (rows || [])
    .filter((r) => r && r.filter_value)
    .map((r) => ({
      value: String(r.filter_value),
      label: String(r.filter_label || r.filter_value),
      type: String(r.filter_type || ""),
    }));
}

function populateVwlOperationalVendorFilter(rows, presetOptions = null) {
  const select = qs("vwlVendorFilter");
  if (!select) return;

  const current = state.vwl.vendorFilterKey || "";

  const options = presetOptions || buildVwlOperationalFilterOptions(rows);
  state.vwl.vendorFilterOptions = options;

  select.innerHTML =
    '<option value="">All Vendors / Local Purchase</option>';

  for (const optionRow of options) {
    const option = document.createElement("option");
    option.value = optionRow.value;
    option.textContent = optionRow.label;
    option.dataset.bucketType = optionRow.type;
    select.appendChild(option);
  }

  const stillAvailable = [...select.options].some(
    (option) => option.value === current,
  );

  if (stillAvailable) {
    select.value = current;
  } else {
    select.value = "";
    state.vwl.vendorFilterKey = "";
  }
}

function normalizeRateStatus(row) {
  const explicit = String(row?.rate_status ?? "").trim();
  if (CANONICAL_RATE_STATUSES.has(explicit)) return explicit;

  if (!isAssignedRateRow(row)) return "not_applicable";

  const rate = row?.rate_value;
  if (rate == null || rate === "") return "rate_pending";

  const numericRate = Number(rate);
  if (Number.isFinite(numericRate) && numericRate > 0) return "with_rate";

  return "rate_pending";
}

function getRateStatusLabel(status) {
  switch (status) {
    case "with_rate":
      return "Rate available";
    case "rate_pending":
      return "Rate pending";
    case "mixed_rate":
      return "Mixed rates";
    case "not_applicable":
      return "Not applicable";
    default:
      return status || "—";
  }
}

function parseOptionalPositiveRate(value) {
  const text = String(value ?? "").trim();
  if (!text) return { value: null, error: null };

  const parsed = Number(text);
  if (!Number.isFinite(parsed)) {
    return { value: null, error: "Rate must be a valid number." };
  }
  if (parsed <= 0) {
    return { value: null, error: "Rate must be greater than zero." };
  }
  return { value: parsed, error: null };
}

function fmtOptionalFixed(value, digits = 2) {
  if (value == null || value === "") return null;
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  return fmtFixed(numeric, digits);
}

function getVwlRateDisplay(row) {
  const status = normalizeRateStatus(row);
  const display = {
    status,
    rateText: "—",
    amountText: "—",
    rateIsPill: false,
    ratePillClass: "",
  };

  switch (status) {
    case "with_rate": {
      const rateText = fmtOptionalFixed(row?.rate_value, 2);
      const amountText = fmtOptionalFixed(row?.total_amount, 2);
      display.rateText = rateText ?? "—";
      display.amountText = amountText ?? "—";
      break;
    }
    case "rate_pending":
      display.rateText = "Pending";
      display.amountText = "—";
      display.rateIsPill = true;
      display.ratePillClass = "pill-warning";
      break;
    case "mixed_rate": {
      const amountText = fmtOptionalFixed(row?.total_amount, 2);
      display.rateText = "Mixed";
      display.amountText = amountText ?? "—";
      display.rateIsPill = true;
      display.ratePillClass = "pill-neutral";
      break;
    }
    case "not_applicable":
    default:
      display.rateText = "—";
      display.amountText = "—";
      break;
  }

  return display;
}

function getVwlBreakdownLineDisplay(line) {
  const status = normalizeRateStatus({
    rate_status: line?.rate_status,
    assignment_status: line?.assignment_status,
    rate_value: line?.rate_value,
    has_vendor: line?.assignment_status === "assigned",
  });

  const display = {
    status,
    rateText: "—",
    amountText: "—",
    statusLabel: getRateStatusLabel(status),
    rateIsPill: false,
    ratePillClass: "",
  };

  switch (status) {
    case "with_rate": {
      display.rateText = fmtOptionalFixed(line?.rate_value, 2) ?? "—";
      display.amountText = fmtOptionalFixed(line?.line_amount, 2) ?? "—";
      break;
    }
    case "rate_pending":
      display.rateText = "Pending";
      display.amountText = "—";
      display.rateIsPill = true;
      display.ratePillClass = "pill-warning";
      break;
    case "mixed_rate": {
      display.rateText = "Mixed";
      display.amountText = fmtOptionalFixed(line?.line_amount, 2) ?? "—";
      display.rateIsPill = true;
      display.ratePillClass = "pill-neutral";
      break;
    }
    case "not_applicable":
    default:
      display.rateText = "—";
      display.amountText = "—";
      break;
  }

  return display;
}

function renderVwlRateCellContent(display) {
  if (display.rateIsPill) {
    return `<span class="pill ${display.ratePillClass}">${esc(display.rateText)}</span>`;
  }
  return esc(display.rateText);
}

function getExportRateStatus(row) {
  return normalizeRateStatus(row);
}

function getExportRateStatusLabel(status) {
  return getRateStatusLabel(status);
}

function getExportAssignmentStatusLabel(row) {
  const status = String(row?.assignment_status ?? "").trim().toLowerCase();
  if (status === "assigned") return "Assigned";
  if (status === "unassigned") return "Unassigned";
  return getExportRateStatus(row) === "not_applicable" ? "Unassigned" : "Assigned";
}

function getExportNumericRate(row) {
  if (getExportRateStatus(row) !== "with_rate") return "";
  return fmtOptionalFixed(row?.rate_value, 2) ?? "";
}

function getExportNumericAmount(row) {
  const status = getExportRateStatus(row);
  if (status !== "with_rate" && status !== "mixed_rate") return "";
  return fmtOptionalFixed(row?.total_amount, 2) ?? "";
}

function isValuationComplete(row) {
  const status = getExportRateStatus(row);
  return status === "with_rate" || status === "mixed_rate";
}

function getExportKnownAmount(row) {
  if (!isValuationComplete(row)) return null;
  const amount = row?.total_amount;
  if (amount == null || amount === "") return null;
  const numeric = Number(amount);
  return Number.isFinite(numeric) ? numeric : null;
}

function getVwlTerminalBucketRank(row) {
  const key = getVwlOperationalBucketKey(row);

  if (key === "LOCAL_PURCHASE") return 1;
  if (key === "UNASSIGNED") return 2;

  return 0;
}

function compareVwlTerminalBucketRows(a, b) {
  const rankDiff =
    getVwlTerminalBucketRank(a) - getVwlTerminalBucketRank(b);

  if (rankDiff !== 0) return rankDiff;

  return (
    getVwlOperationalBucketName(a).localeCompare(
      getVwlOperationalBucketName(b),
      undefined,
      { sensitivity: "base" },
    ) ||
    String(a?.stock_item_name ?? "").localeCompare(
      String(b?.stock_item_name ?? ""),
      undefined,
      { sensitivity: "base" },
    ) ||
    String(a?.uom_code ?? "").localeCompare(
      String(b?.uom_code ?? ""),
      undefined,
      { sensitivity: "base" },
    )
  );
}

function mapVendorBuylistExportRow(row) {
  const status = getExportRateStatus(row);
  return {
    Vendor: getVwlOperationalBucketName(row),
    "Material Class":
      canonicalMaterialClassText(row.material_class_display) ||
      canonicalMaterialClassText(row.material_class_label) ||
      canonicalMaterialClassCode(row.material_class_code) ||
      "",
    "RM Scope": row.rm_scope_label || row.rm_scope || "",
    Item: itemNames.text(row.stock_item_id, row.stock_item_name ?? ""),
    UOM: row.uom_code ?? "",
    "Total Qty to Buy": row.total_qty_to_buy ?? "",
    Rate: getExportNumericRate(row),
    Amount: getExportNumericAmount(row),
    "Rate Status": getExportRateStatusLabel(status),
    "Assignment Status": getExportAssignmentStatusLabel(row),
    "Indent Breakdown": breakdownToCompactText(row.indent_breakdown, row),
  };
}

const VWL_EXPORT_HEADERS = [
  "Vendor",
  "Material Class",
  "RM Scope",
  "Item",
  "UOM",
  "Total Qty to Buy",
  "Rate",
  "Amount",
  "Rate Status",
  "Assignment Status",
  "Indent Breakdown",
];

function computeVwlExportTotals(rows) {
  let knownGrandTotal = 0;
  let pendingRateRowCount = 0;
  let unassignedRowCount = 0;
  let mixedRateRowCount = 0;

  for (const row of rows || []) {
    const status = getExportRateStatus(row);
    const known = getExportKnownAmount(row);
    if (known != null) knownGrandTotal += known;
    if (status === "rate_pending") pendingRateRowCount += 1;
    if (status === "not_applicable") unassignedRowCount += 1;
    if (status === "mixed_rate") mixedRateRowCount += 1;
  }

  return {
    knownGrandTotal,
    pendingRateRowCount,
    unassignedRowCount,
    mixedRateRowCount,
  };
}

function buildVwlPdfFilterParts(rows) {
  const totals = computeVwlExportTotals(rows);
  const hasOperationalVendorFilter = Boolean(
    String(state.vwl.vendorFilterKey || "").trim(),
  );
  const vendorFilter = pdfSafeText(
    qs("vwlVendorFilter")?.selectedOptions?.[0]?.textContent || "",
  );
  const searchFilter = pdfSafeText(qs("vwlSearch")?.value || "");
  const materialClassFilter = pdfSafeText(
    qs("vwlMaterialClassFilter")?.selectedOptions?.[0]?.textContent || "",
  );
  const rmScopeFilter = pdfSafeText(
    qs("vwlRmScopeFilter")?.selectedOptions?.[0]?.textContent || "",
  );
  const rateStatusFilter = pdfSafeText(
    qs("vwlRateStatusFilter")?.selectedOptions?.[0]?.textContent || "",
  );
  const assignmentFilter = pdfSafeText(
    qs("vwlAssignmentStatusFilter")?.selectedOptions?.[0]?.textContent || "",
  );

  const vendorNames = new Set(
    (rows || []).map((r) => getVwlPdfVendorName(r) || "Unassigned Vendor"),
  );

  const parts = [
    hasOperationalVendorFilter && vendorFilter
      ? `Vendor: ${vendorFilter}`
      : "Vendor: All",
    searchFilter ? `Search: ${searchFilter}` : "Search: None",
    materialClassFilter && materialClassFilter !== "All Material Classes"
      ? `Material class: ${materialClassFilter}`
      : "",
    rmScopeFilter && rmScopeFilter !== "All RM Scope"
      ? `RM scope: ${rmScopeFilter}`
      : "",
    rateStatusFilter && rateStatusFilter !== "All Rate Status"
      ? `Rate status: ${rateStatusFilter}`
      : "",
    assignmentFilter && assignmentFilter !== "All Assignment Status"
      ? `Assignment: ${assignmentFilter}`
      : "",
    state.vwlFilters?.splitOnly ? "Split vendor rows only: Yes" : "",
    `Vendors: ${vendorNames.size}`,
    `Rows: ${rows.length}`,
    totals.pendingRateRowCount > 0
      ? `Known value total: Rs. ${pdfOptionalMoney(totals.knownGrandTotal, "0.00")}`
      : `Grand total: Rs. ${pdfOptionalMoney(totals.knownGrandTotal, "0.00")}`,
    totals.pendingRateRowCount > 0
      ? `Awaiting rate: ${totals.pendingRateRowCount} item row(s)`
      : "",
    totals.mixedRateRowCount > 0
      ? `Mixed rates: ${totals.mixedRateRowCount} item row(s); amounts are complete from indent-level rates.`
      : "",
    totals.unassignedRowCount > 0
      ? `Unassigned: ${totals.unassignedRowCount} item row(s)`
      : "",
  ];

  return parts.filter(Boolean);
}

function normalizeVendorLookupRow(row) {
  const vendorId = Number(
    row?.vendor_id ?? row?.id ?? row?.vendorId ?? 0,
  );
  const displayName =
    row?.display_name ??
    row?.vendor_name ??
    row?.vendor_display_name ??
    "";
  if (!vendorId || !displayName) return null;
  return { vendor_id: vendorId, display_name: String(displayName) };
}

function rememberVendorLookupRows(rows) {
  const lookup = state.vendorLookup;
  if (!lookup?.byId) return;

  for (const raw of rows || []) {
    const row = normalizeVendorLookupRow(raw);
    if (!row) continue;
    lookup.byId.set(row.vendor_id, row);
  }

  const merged = [...(lookup.byId.values() || [])].sort((a, b) =>
    String(a.display_name).localeCompare(String(b.display_name)),
  );
  lookup.recent = merged.slice(0, 200);
}

function getRememberedVendor(vendorId) {
  const id = Number(vendorId || 0);
  if (!id) return null;
  return state.vendorLookup?.byId?.get(id) ?? null;
}

async function searchActiveVendors(query, { limit = 30 } = {}) {
  const lookup = state.vendorLookup;
  const requestSeq = ++lookup.requestSeq;
  const normalizedQuery = String(query ?? "").trim();

  let rows = [];

  try {
    const { data, error } = await supabase.rpc("proc_vendor_lookup", {
      p_q: normalizedQuery || null,
      p_active_only: true,
      p_vendor_type: null,
      p_limit: limit,
    });

    if (error) throw error;

    rows = (Array.isArray(data) ? data : [])
      .map(normalizeVendorLookupRow)
      .filter(Boolean);
  } catch (error) {
    if (!normalizedQuery) return { rows: [], requestSeq };
    throw error;
  }

  const deduped = [];
  const seen = new Set();
  for (const row of rows) {
    if (seen.has(row.vendor_id)) continue;
    seen.add(row.vendor_id);
    deduped.push(row);
  }

  deduped.sort((a, b) =>
    String(a.display_name).localeCompare(String(b.display_name)),
  );

  if (requestSeq === lookup.requestSeq) {
    rememberVendorLookupRows(deduped);
  }

  return { rows: deduped, requestSeq };
}

function normalizeVwlBreakdown(raw) {
  const parsed =
    typeof raw === "string"
      ? (() => {
          try {
            return JSON.parse(raw);
          } catch {
            return [];
          }
        })()
      : raw;

  if (!Array.isArray(parsed)) return [];
  return parsed.map((entry) => ({
    indent_number:
      entry?.indent_number ??
      entry?.indent_no ??
      entry?.indent ??
      entry?.indentNumber ??
      entry?.indent_id ??
      "-",
    indent_id: entry?.indent_id ?? null,
    indent_line_id: entry?.indent_line_id ?? null,
    indent_line_sort_no: canonicalIndentLineSortNo(entry?.indent_line_sort_no),
    qty_to_buy:
      entry?.qty_to_buy ??
      entry?.qty ??
      entry?.remaining_qty ??
      entry?.qtyToBuy ??
      0,
    uom_code: entry?.uom_code ?? entry?.uom ?? "",
    rate_value: entry?.rate_value ?? null,
    line_amount: entry?.line_amount ?? null,
    rate_status: entry?.rate_status ?? null,
    assignment_status: entry?.assignment_status ?? null,
    actual_vendor_id:
      entry?.actual_vendor_id ?? entry?.vendor_id ?? null,
    actual_vendor_name:
      entry?.actual_vendor_name ?? entry?.vendor_name ?? "",
    actual_vendor_type:
      entry?.actual_vendor_type ?? entry?.vendor_type ?? null,
    vendor_bucket_key: entry?.vendor_bucket_key ?? null,
    vendor_bucket_name: entry?.vendor_bucket_name ?? null,
    vendor_bucket_type: entry?.vendor_bucket_type ?? null,
    rm_scope: entry?.rm_scope ?? null,
    rm_scope_label: entry?.rm_scope_label ?? null,
  }));
}

function getVwlActualVendorName(line) {
  const name = String(line?.actual_vendor_name ?? "").trim();
  if (name) return name;

  const vendorId = normalizeVendorId(line?.actual_vendor_id);
  if (vendorId) return `Vendor #${vendorId}`;

  return "UNASSIGNED";
}

function getVwlActualVendorMeta(line) {
  const type = String(line?.actual_vendor_type ?? "")
    .trim()
    .toUpperCase();

  if (type === "LOCAL_VARIABLE_SUPPLIER") {
    return "Local variable supplier";
  }

  if (type === "REGULAR_SUPPLIER") {
    return "Regular supplier";
  }

  if (type === "UNCLASSIFIED") {
    return "Unclassified supplier";
  }

  return "";
}

function renderVwlActualVendorCell(line) {
  const name = getVwlActualVendorName(line);
  const meta = getVwlActualVendorMeta(line);
  const isUnassigned = name === "UNASSIGNED";

  return `
    <div class="vwl-actual-vendor">
      <span class="${
        isUnassigned
          ? "vwl-actual-vendor-unassigned"
          : "vwl-actual-vendor-name"
      }">${esc(name)}</span>
      ${
        meta
          ? `<span class="vwl-actual-vendor-meta">${esc(meta)}</span>`
          : ""
      }
    </div>
  `;
}

function breakdownToCompactText(raw, row = {}) {
  const parts = normalizeVwlBreakdown(raw).map((b) => {
    const qty = Number(b.qty_to_buy || 0).toLocaleString("en-IN", {
      maximumFractionDigits: 3,
    });
    const uom = b.uom_code || row.uom_code || row.uom || "";
    const indent = formatIndentWithSerial(
      b.indent_number,
      b.indent_line_sort_no,
    );
    return `${qty}${uom ? " " + uom : ""} [${indent}]`;
  });
  return parts.join("; ");
}

function updateVendorBuylistPager() {
  // Count only (numbered pagination was replaced by the incremental feed).
  const { rows, totalCount } = state.vwl;
  const count = qs("vwlMeta");
  const total = Number.isFinite(totalCount) ? totalCount : rows.length;
  if (count) {
    count.textContent = total ? `${total} line${total !== 1 ? "s" : ""}` : "0 lines";
  }
}

function closeVwlBreakdownModal() {
  const backdrop = qs("vwlBreakdownModalBackdrop");
  if (!backdrop) return;
  backdrop.setAttribute("inert", "");
  hideModalBackdrop(backdrop, [qs("vwlTbody"), qs("vwlSearch")]);
  state.vwlBreakdownRow = null;
}

function openVwlBreakdown(row) {
  const backdrop = qs("vwlBreakdownModalBackdrop");
  const title = qs("vwlBdTitle");
  const sub = qs("vwlBdSub");
  const tbody = qs("vwlBdTbody");
  const splitCallout = qs("vwlBdSplitCallout");
  const splitMessage = qs("vwlBdSplitMessage");
  if (!backdrop || !title || !sub || !tbody) return;

  state.vwlBreakdownRow = row;

  title.innerHTML = `${esc(getVwlOperationalBucketName(row))} - ${itemNames.html(row.stock_item_id, row.stock_item_name ?? "-")}`;
  sub.textContent = `Total Qty to Buy: ${fmt(row.total_qty_to_buy)} ${row.uom_code ?? ""}`;

  const splitMeta = getVwlSplitMeta(row);
  if (splitCallout && splitMessage) {
    if (splitMeta) {
      const bucketCount = splitMeta.vendorBucketCount ?? "-";
      splitMessage.textContent = `This item is split across ${bucketCount} vendor bucket${bucketCount !== 1 ? "s" : ""}. Review consolidation.`;
      splitCallout.hidden = false;
    } else {
      splitCallout.hidden = true;
      splitMessage.textContent = "";
    }
  }

  const breakdown = normalizeVwlBreakdown(row.indent_breakdown);
  tbody.innerHTML = "";
  if (!breakdown.length) {
    tbody.innerHTML =
      '<tr><td colspan="6" class="muted">No indent breakdown.</td></tr>';
  } else {
    for (const item of breakdown) {
      const lineDisplay = getVwlBreakdownLineDisplay(item);
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${esc(formatIndentWithSerial(item.indent_number, item.indent_line_sort_no))}</td>
        <td>${renderVwlActualVendorCell(item)}</td>
        <td class="num">${esc(fmt(item.qty_to_buy))}</td>
        <td class="num">${renderVwlRateCellContent(lineDisplay)}</td>
        <td class="num">${esc(lineDisplay.amountText)}</td>
        <td>${esc(lineDisplay.statusLabel)}</td>
      `;
      tbody.appendChild(tr);
    }
  }

  backdrop.removeAttribute("inert");
  backdrop.classList.add("show");
  backdrop.setAttribute("aria-hidden", "false");
}

function renderVendorBuylistTable() {
  const tbody = qs("vwlTbody");
  if (!tbody) return;
  tbody.innerHTML = "";

  if (!state.vwl.rows.length) {
    tbody.innerHTML =
      '<tr><td colspan="7" class="muted">No rows found.</td></tr>';
    return;
  }

  for (const row of state.vwl.rows) {
    const indentCount = normalizeVwlBreakdown(row.indent_breakdown).length;
    const isSplit = isVwlSplitRow(row);
    const tr = document.createElement("tr");
    tr.classList.add("clickable-row");
    if (isSplit) tr.classList.add("vwl-row-split");
    tr.dataset.vwlRowKey = getVwlOperationalRowKey(row);

    const itemName = itemNames.html(row.stock_item_id, row.stock_item_name ?? "-");
    const itemCell = isSplit
      ? `${itemName} <span class="pill pill-warning" title="Split across multiple vendor buckets">Split vendor</span>`
      : itemName;

    const rateDisplay = getVwlRateDisplay(row);

    tr.innerHTML = `
      <td>${esc(getVwlOperationalBucketName(row))}</td>
      <td>${itemCell}</td>
      <td>${esc(row.uom_code ?? "-")}</td>
      <td class="num">${esc(fmt(row.total_qty_to_buy))}</td>
      <td class="num">${renderVwlRateCellContent(rateDisplay)}</td>
      <td class="num">${esc(rateDisplay.amountText)}</td>
      <td><button type="button" class="linklike" data-act="bd">${indentCount} indent${indentCount !== 1 ? "s" : ""}</button></td>
    `;

    tr.addEventListener("click", () => openVwlBreakdown(row));
    tr.querySelector('[data-act="bd"]')?.addEventListener("click", (e) => {
      e.stopPropagation();
      openVwlBreakdown(row);
    });

    tbody.appendChild(tr);
  }
}

async function loadVendorBuylistFilterOptions() {
  const [classRows, rmRows] = await Promise.all([
    rpcPecBuylistMaterialClassOptions(),
    rpcPecBuylistRmScopeOptions(),
  ]);

  state.vwlMaterialClassOptions = [...(classRows || [])].sort((a, b) =>
    compareStrAsc(
      canonicalMaterialClassCode(a.material_class_code),
      canonicalMaterialClassCode(b.material_class_code),
    ),
  );
  state.vwlRmScopeOptions = [...(rmRows || [])].sort((a, b) =>
    compareStrAsc(a.rm_scope_label, b.rm_scope_label),
  );

  populateVwlMaterialClassFilter();
  populateVwlRmScopeFilter();
  refreshVwlRmScopeAvailability();
}

function populateVwlMaterialClassFilter() {
  const sel = qs("vwlMaterialClassFilter");
  if (!sel) return;

  const current = state.vwlFilters?.materialClassId || sel.value || "";

  sel.innerHTML = '<option value="">All Material Classes</option>';

  (state.vwlMaterialClassOptions || []).forEach((row) => {
    const opt = document.createElement("option");
    opt.value = String(row.material_class_id ?? "");
    opt.dataset.code = canonicalMaterialClassCode(row.material_class_code || "");
    opt.textContent =
      canonicalMaterialClassText(row.material_class_display) ||
      `${canonicalMaterialClassCode(row.material_class_code || "")} - ${canonicalMaterialClassText(row.material_class_label || "")}`.trim();
    sel.appendChild(opt);
  });

  sel.value = current;
  state.vwlFilters.materialClassId = sel.value || "";
  state.vwlFilters.materialClassCode = canonicalMaterialClassCode(
    sel.selectedOptions?.[0]?.dataset?.code || "",
  );
}

function populateVwlRmScopeFilter() {
  const sel = qs("vwlRmScopeFilter");
  if (!sel) return;

  const current = state.vwlFilters?.rmScope || sel.value || "";

  sel.innerHTML = '<option value="">All RM Scope</option>';

  (state.vwlRmScopeOptions || []).forEach((row) => {
    const opt = document.createElement("option");
    opt.value = row.rm_scope || "";
    opt.textContent = row.rm_scope_label || row.rm_scope || "";
    sel.appendChild(opt);
  });

  sel.value = current;
}

function getSelectedVwlMaterialClassCode() {
  const sel = qs("vwlMaterialClassFilter");
  return canonicalMaterialClassCode(
    sel?.selectedOptions?.[0]?.dataset?.code || "",
  );
}

function refreshVwlRmScopeAvailability() {
  const rmSel = qs("vwlRmScopeFilter");
  if (!rmSel) return;

  const isRm = getSelectedVwlMaterialClassCode().toUpperCase() === "RM";

  rmSel.disabled = !isRm;

  if (!isRm) {
    rmSel.value = "";
    state.vwlFilters.rmScope = "";
  }
}

function getVwlActiveFilterCount() {
  const filters = state.vwlFilters || {};
  let count = 0;
  if ((state.vwl.vendorFilterKey || "").trim()) count += 1;
  if ((filters.materialClassId || "").trim()) count += 1;
  if ((filters.rmScope || "").trim()) count += 1;
  if ((filters.rateStatus || "").trim()) count += 1;
  if ((filters.assignmentStatus || "").trim()) count += 1;
  if (filters.splitOnly) count += 1;
  return count;
}

function syncVwlFilterBadge() {
  const badge = qs("vwlFilterBadge");
  const btn = qs("vwlFilterBtn");
  if (!btn) return;

  const count = getVwlActiveFilterCount();
  if (badge) {
    badge.textContent = String(count);
    badge.style.display = count > 0 ? "" : "none";
  }
  btn.classList.toggle("pec-filter-btn--active", count > 0);
}

function buildVwlRpcFilterParams() {
  const f = state.vwlFilters || {};
  const q =
    qs("vwlSearch")?.value?.trim() ||
    state.vendorBuylistSearch ||
    state.vwl.search ||
    "";

  return {
    p_material_class_id: f.materialClassId ? Number(f.materialClassId) : null,
    p_rm_scope: f.rmScope || null,
    p_rate_status: f.rateStatus || null,
    p_assignment_status: f.assignmentStatus || null,
    p_q: q || null,
  };
}

function pickRpcField(row, ...keys) {
  if (!row) return null;
  for (const key of keys) {
    const val = row[key];
    if (val !== undefined && val !== null && val !== "") return val;
  }
  return null;
}

function asRpcArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function buildVwlSplitKey(row) {
  const mc = pickRpcField(row, "material_class_id") ?? "";
  const si = pickRpcField(row, "stock_item_id", "item_id") ?? "";
  const uom = pickRpcField(row, "uom_id") ?? "";
  return `${mc}|${si}|${uom}`;
}

function buildVwlSplitLookup(rows) {
  const lookup = {};
  for (const row of rows || []) {
    const key = buildVwlSplitKey(row);
    if (!key || key === "||") continue;
    lookup[key] = {
      vendorBucketCount: pickRpcField(
        row,
        "vendor_bucket_count",
        "vendor_count",
        "bucket_count",
      ),
      totalQty: pickRpcField(
        row,
        "total_qty_to_buy",
        "total_qty",
        "total_quantity",
      ),
      hasUnassigned: Boolean(
        pickRpcField(
          row,
          "has_unassigned_vendor",
          "has_unassigned",
          "unassigned_exists",
        ),
      ),
      itemName: pickRpcField(row, "stock_item_name", "item_name"),
      uomCode: pickRpcField(row, "uom_code", "uom"),
      materialClassId: pickRpcField(row, "material_class_id"),
      stockItemId: pickRpcField(row, "stock_item_id", "item_id"),
      uomId: pickRpcField(row, "uom_id"),
    };
  }
  return lookup;
}

function getVwlSplitMeta(row) {
  const key = buildVwlSplitKey(row);
  return state.vwl.splitLookup?.[key] ?? null;
}

function isVwlSplitRow(row) {
  return Boolean(getVwlSplitMeta(row));
}

function mapVwlSplitActionError(error) {
  const msg = String(error?.message || error || "").toLowerCase();
  if (msg.includes("vendor") && msg.includes("required")) {
    return "Vendor is required.";
  }
  if (msg.includes("vendor not found")) {
    return "Vendor not found.";
  }
  if (msg.includes("inactive") && msg.includes("vendor")) {
    return "Vendor is inactive.";
  }
  if (
    msg.includes("rate") &&
    (msg.includes("greater than zero") ||
      msg.includes("must be >") ||
      msg.includes("> 0"))
  ) {
    return "Rate must be greater than zero when provided.";
  }
  if (msg.includes("reason") && msg.includes("required")) {
    return "Reason is required.";
  }
  if (msg.includes("stock item not found")) {
    return "Stock item not found.";
  }
  if (msg.includes("uom not found")) {
    return "UOM not found.";
  }
  if (msg.includes("material class not found")) {
    return "Material class not found.";
  }
  if (msg.includes("no affected") || msg.includes("no lines")) {
    return "No affected lines.";
  }
  return error?.message || "Could not complete vendor consolidation.";
}

function buildSuggestedVendorsFromPreview(preview) {
  const candidates = asRpcArray(
    pickRpcField(preview, "candidate_vendors", "vendors", "vendor_candidates"),
  );
  const seen = new Set();
  const rows = [];

  for (const vendor of candidates) {
    const vendorId = normalizeVendorId(pickRpcField(vendor, "vendor_id", "id"));
    if (!vendorId || seen.has(vendorId)) continue;
    seen.add(vendorId);

    const displayName =
      pickRpcField(vendor, "vendor_name", "display_name", "vendor_display_name") ||
      `Vendor #${vendorId}`;
    const rate = pickRpcField(vendor, "rate_value", "rate", "selected_rate");
    const evidenceRaw = pickRpcField(
      vendor,
      "evidence",
      "evidence_rows",
      "l1_evidence",
    );
    const evidenceText =
      pickRpcField(vendor, "evidence_text", "source", "evidence_label") ||
      formatSuggestedVendorEvidence(asRpcArray(evidenceRaw));

    rows.push({
      vendor_id: vendorId,
      display_name: String(displayName),
      rate: rate == null || rate === "" ? null : rate,
      evidenceText: evidenceText ? String(evidenceText) : "",
    });
  }

  return rows;
}

function renderVwlSplitPreviewLineRate(line, vendorName) {
  const rate = pickRpcField(
    line,
    "rate_value",
    "rate",
    "resolved_rate",
    "selected_rate",
    "current_rate",
  );
  const resolvedName = String(vendorName ?? "").trim();
  const hasVendor =
    resolvedName &&
    resolvedName !== "-" &&
    resolvedName.toUpperCase() !== "UNASSIGNED";

  if (rate != null && rate !== "") {
    const numeric = Number(rate);
    if (Number.isFinite(numeric) && numeric > 0) {
      return esc(fmtFixed(rate, 2));
    }
  }

  if (hasVendor) {
    return '<span class="pill pill-warning">Pending</span>';
  }
  return esc("—");
}

function syncVwlSplitVendorPickHidden() {
  const pick = qs("vwlSplitVendorPick");
  const review = state.vwlSplitReview;
  if (!pick || !review) return;
  pick.value = review.selectedVendorId
    ? String(review.selectedVendorId)
    : "";
}

function resetVwlSplitVendorSearchUi() {
  const searchInput = qs("vwlSplitVendorSearchInput");
  const searchResults = qs("vwlSplitVendorSearchResults");
  const manualNotice = qs("vwlSplitManualVendorNotice");

  if (searchInput) {
    searchInput.value = "";
    searchInput.setAttribute("aria-expanded", "false");
  }
  closeVendorSearchPopover(searchInput, searchResults);
  if (manualNotice) {
    manualNotice.hidden = true;
    manualNotice.textContent = "";
  }
}

function updateVwlSplitSelectedVendorSummary() {
  const summary = qs("vwlSplitSelectedVendorSummary");
  const review = state.vwlSplitReview;
  if (!summary || !review) return;

  if (!review.selectedVendorId) {
    summary.hidden = true;
    summary.textContent = "";
    return;
  }

  summary.hidden = false;
  summary.textContent = `Selected: ${review.selectedVendorName || `Vendor #${review.selectedVendorId}`}`;
}

function updateVwlSplitManualVendorNotice() {
  const notice = qs("vwlSplitManualVendorNotice");
  const review = state.vwlSplitReview;
  if (!notice || !review) return;

  const selectedId = normalizeVendorId(review.selectedVendorId);
  if (!selectedId || review.suggestedVendorIds?.has(selectedId)) {
    notice.hidden = true;
    notice.textContent = "";
    return;
  }

  notice.hidden = false;
  notice.textContent =
    "This vendor is not in the current suggested list for this item. Confirm the reason for the manual assignment.";
}

function updateVwlSplitSuggestedSelectionUi() {
  const list = qs("vwlSplitSuggestedList");
  const review = state.vwlSplitReview;
  if (!list || !review) return;

  const selectedId = String(review.selectedVendorId || "");
  list.querySelectorAll("[data-split-suggested-vendor-id]").forEach((el) => {
    const isSelected =
      selectedId &&
      el.getAttribute("data-split-suggested-vendor-id") === selectedId &&
      review.selectedVendorSource === "suggested";
    el.classList.toggle("is-selected", Boolean(isSelected));
  });
}

function updateVwlSplitConsolidateReasonHint() {
  const hint = qs("vwlSplitConsolidateReasonHint");
  const rateInput = qs("vwlSplitVendorRate");
  if (!hint) return;

  const { value: rate, error: rateError } = parseOptionalPositiveRate(
    rateInput?.value ?? "",
  );
  const base =
    "Reason is required for applying this vendor across the qualifying open lines.";

  if (!rateError && rate == null) {
    hint.textContent = `${base} The vendor will be assigned and the rate will remain pending.`;
  } else {
    hint.textContent = base;
  }
}

function applyVwlSplitRatePrefill({ preserveUserRate = false } = {}) {
  const rateInput = qs("vwlSplitVendorRate");
  const review = state.vwlSplitReview;
  if (!rateInput || !review) return;

  if (preserveUserRate && rateInput.dataset.userEdited === "true") return;

  if (review.selectedVendorSource === "suggested") {
    rateInput.value =
      review.selectedSuggestedRate != null && review.selectedSuggestedRate !== ""
        ? String(review.selectedSuggestedRate)
        : "";
    rateInput.dataset.userEdited = "false";
    return;
  }

  rateInput.value = "";
  rateInput.dataset.userEdited = "false";
}

function selectVwlSplitVendor({
  vendorId,
  vendorName,
  source,
  suggestedRate = null,
  preserveUserRate = false,
}) {
  const review = state.vwlSplitReview;
  const id = normalizeVendorId(vendorId);
  if (!review || !id) return;

  review.selectedVendorId = id;
  review.selectedVendorName =
    vendorName ||
    getRememberedVendor(id)?.display_name ||
    `Vendor #${id}`;
  review.selectedVendorSource = source || null;
  review.selectedSuggestedRate =
    source === "suggested" && suggestedRate != null && suggestedRate !== ""
      ? suggestedRate
      : null;

  rememberVendorLookupRows([
    { vendor_id: id, display_name: review.selectedVendorName },
  ]);

  syncVwlSplitVendorPickHidden();
  updateVwlSplitSuggestedSelectionUi();
  updateVwlSplitSelectedVendorSummary();
  updateVwlSplitManualVendorNotice();
  applyVwlSplitRatePrefill({ preserveUserRate });
  updateVwlSplitConsolidateReasonHint();
}

function renderVwlSplitSuggestedList() {
  const list = qs("vwlSplitSuggestedList");
  const empty = qs("vwlSplitSuggestedEmpty");
  const review = state.vwlSplitReview;
  if (!list || !review) return;

  const suggested = review.suggestedVendors || [];
  list.innerHTML = "";

  if (!suggested.length) {
    if (empty) empty.hidden = false;
    return;
  }

  if (empty) empty.hidden = true;

  for (const vendor of suggested) {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "erp-choice-row";
    row.setAttribute("data-split-suggested-vendor-id", String(vendor.vendor_id));
    row.style.width = "100%";

    const rateLabel =
      vendor.rate != null && vendor.rate !== ""
        ? ` @ ${fmt(vendor.rate)}`
        : "";
    const evidence = vendor.evidenceText
      ? `<span class="erp-choice-desc">${esc(vendor.evidenceText)}</span>`
      : "";

    row.innerHTML = `
      <span aria-hidden="true">•</span>
      <span>
        <strong class="erp-choice-title">${esc(vendor.display_name)}${esc(rateLabel)}</strong>
        ${evidence}
      </span>
    `;

    row.addEventListener("click", () => {
      selectVwlSplitVendor({
        vendorId: vendor.vendor_id,
        vendorName: vendor.display_name,
        source: "suggested",
        suggestedRate: vendor.rate,
      });
    });

    list.appendChild(row);
  }

  updateVwlSplitSuggestedSelectionUi();
}

async function runVwlSplitVendorSearch(query) {
  const input = qs("vwlSplitVendorSearchInput");
  const results = qs("vwlSplitVendorSearchResults");
  const review = state.vwlSplitReview;
  if (!results || !review) return;

  const q = String(query ?? "").trim();
  if (q.length < 2) {
    review.searchRows = [];
    closeVendorSearchPopover(input, results);
    if (q) {
      renderVendorSearchPopover({
        input,
        results,
        message: "Type at least 2 characters to search.",
        rows: [],
        onSelect: () => {},
      });
    }
    return;
  }

  const callSeq = ++review.searchRequestSeq;
  review.searchRows = [];
  renderVendorSearchPopover({
    input,
    results,
    message: "Searching…",
    rows: [],
    onSelect: () => {},
  });

  try {
    const { rows, requestSeq } = await searchActiveVendors(q, { limit: 30 });
    if (
      callSeq !== review.searchRequestSeq ||
      requestSeq !== state.vendorLookup.requestSeq
    ) {
      return;
    }

    review.searchRows = rows;

    if (!rows.length) {
      renderVendorSearchPopover({
        input,
        results,
        message: "No active vendors found.",
        rows: [],
        onSelect: () => {},
      });
      return;
    }

    renderVendorSearchPopover({
      input,
      results,
      message: "",
      rows,
      onSelect: (vendor) => {
        selectVwlSplitVendor({
          vendorId: vendor.vendor_id,
          vendorName: vendor.display_name,
          source: "active_search",
        });
        if (input) input.value = vendor.display_name;
      },
    });
  } catch (error) {
    if (callSeq !== review.searchRequestSeq) return;
    review.searchRows = [];
    renderVendorSearchPopover({
      input,
      results,
      message: `Search failed: ${error?.message || error}`,
      rows: [],
      onSelect: () => {},
    });
  }
}

function scheduleVwlSplitVendorSearch(query) {
  const review = state.vwlSplitReview;
  if (!review) return;

  if (review.searchDebounceTimer) {
    clearTimeout(review.searchDebounceTimer);
  }

  review.searchDebounceTimer = setTimeout(() => {
    review.searchDebounceTimer = null;
    runVwlSplitVendorSearch(query);
  }, 300);
}

function isVwlSplitSelectedVendorStillValid(review) {
  const id = normalizeVendorId(review?.selectedVendorId);
  if (!id) return false;
  if (review.selectedVendorSource === "active_search") return true;
  return Boolean(review.suggestedVendorIds?.has(id));
}

function buildVwlSplitConsolidateConfirmMessage(review, rate) {
  const preview = review?.preview;
  const itemName = itemNames.text(
    review?.stockItemId,
    pickRpcField(preview, "stock_item_name", "item_name", review?.itemName) ||
      "this item",
  );
  const uomCode =
    pickRpcField(preview, "uom_code", "uom", review?.uomCode) || "-";
  const vendorName = review?.selectedVendorName || "the selected vendor";
  const lineCount = pickRpcField(preview, "affected_line_count", "line_count");
  const indentCount = pickRpcField(
    preview,
    "affected_indent_count",
    "indent_count",
  );
  const counts = [];
  if (lineCount != null && lineCount !== "") {
    counts.push(`Affected lines: ${fmt(lineCount)}`);
  }
  if (indentCount != null && indentCount !== "") {
    counts.push(`Affected indents: ${fmt(indentCount)}`);
  }
  const countSuffix = counts.length ? ` ${counts.join(". ")}.` : "";

  if (rate != null) {
    return `This will apply ${vendorName} at ${fmt(rate)} to all qualifying open lines for ${itemName} / ${uomCode}.${countSuffix}`;
  }

  return `This will assign ${vendorName} to all qualifying open lines for ${itemName} / ${uomCode}. The rate will remain pending.${countSuffix}`;
}

function closeVwlSplitReviewModal() {
  const review = state.vwlSplitReview;
  if (review?.searchDebounceTimer) {
    clearTimeout(review.searchDebounceTimer);
    review.searchDebounceTimer = null;
  }

  const backdrop = qs("vwlSplitReviewModalBackdrop");
  if (!backdrop) return;
  hideModalBackdrop(backdrop, [qs("vwlTbody"), qs("btnVwlBdReviewSplit")]);
  backdrop.setAttribute("inert", "");
  state.vwlSplitReview = null;
}

function closeVwlSplitActionConfirmModal(result = false) {
  const backdrop = qs("vwlSplitActionConfirmModalBackdrop");
  if (!backdrop) {
    const resolve = vwlSplitActionConfirmResolve;
    vwlSplitActionConfirmResolve = null;
    if (typeof resolve === "function") resolve(result);
    return;
  }
  hideModalBackdrop(backdrop, [qs("btnVwlSplitApply")]);
  backdrop.setAttribute("inert", "");
  const resolve = vwlSplitActionConfirmResolve;
  vwlSplitActionConfirmResolve = null;
  if (typeof resolve === "function") resolve(result);
}

function confirmVwlSplitAction(message) {
  const backdrop = qs("vwlSplitActionConfirmModalBackdrop");
  const messageEl = qs("vwlSplitActionConfirmMessage");
  if (!backdrop) return Promise.resolve(window.confirm(message));

  if (messageEl) messageEl.textContent = message;
  backdrop.classList.add("show");
  backdrop.setAttribute("aria-hidden", "false");
  backdrop.removeAttribute("inert");
  setTimeout(() => qs("btnVwlSplitActionConfirm")?.focus(), 0);

  return new Promise((resolve) => {
    vwlSplitActionConfirmResolve = resolve;
  });
}

async function afterVwlSplitActionSuccess(message) {
  toast(message || "Changes applied.", "success");
  closeVwlSplitReviewModal();
  closeVwlBreakdownModal();
  await reloadVendorBuylist();
  if (typeof loadActionQueue === "function") {
    await loadActionQueue();
  }
}

// Latest-wins guard for Vendor-wise Buying List loads (PEC-VWL-R1).
let vwlLoadSeq = 0;
let vwlLoadAbort = null;

function withVwlAbortSignal(query, signal) {
  return signal && typeof query?.abortSignal === "function"
    ? query.abortSignal(signal)
    : query;
}

// Returns true when the lookup was applied, false when it failed or was
// superseded. A failure is flagged (never silently presented as "no splits").
async function refreshVwlSplitLookup({
  signal = null,
  params = null,
  isCurrent = () => true,
} = {}) {
  try {
    const { data, error } = await withVwlAbortSignal(
      supabase.rpc(
        "proc_vendorwise_buylist_split_items",
        params || buildVwlRpcFilterParams(),
      ),
      signal,
    );
    if (error) throw error;
    if (!isCurrent()) return false;
    state.vwl.splitRows = data || [];
    state.vwl.splitLookup = buildVwlSplitLookup(state.vwl.splitRows);
    state.vwl.splitLookupFailed = false;
    return true;
  } catch (e) {
    if (!isCurrent()) return false;
    console.warn("Failed to load split-vendor lookup", e);
    state.vwl.splitRows = [];
    state.vwl.splitLookup = {};
    state.vwl.splitLookupFailed = true;
    return false;
  }
}

function setVwlSplitActionMode(mode) {
  const review = state.vwlSplitReview;
  if (!review) return;
  review.actionMode = mode;

  const consolidatePanel = qs("vwlSplitConsolidatePanel");
  const clearPanel = qs("vwlSplitClearPanel");
  const applyBtn = qs("btnVwlSplitApply");
  const noteEl = qs("vwlSplitActionNote");

  if (consolidatePanel) consolidatePanel.hidden = mode !== "consolidate";
  if (clearPanel) clearPanel.hidden = mode !== "clear";

  if (noteEl) {
    noteEl.textContent =
      mode === "consolidate"
        ? "Choose a vendor to apply across all qualifying open lines for this item/UOM."
        : "This will make all qualifying open lines for this item/UOM unassigned.";
  }

  if (applyBtn) {
    applyBtn.textContent =
      mode === "consolidate" ? "Apply vendor" : "Clear assignments";
    applyBtn.classList.toggle("primary", mode === "consolidate");
    applyBtn.classList.toggle("secondary", mode === "clear");
  }

  document.querySelectorAll('input[name="vwlSplitActionMode"]').forEach((el) => {
    if (el instanceof HTMLInputElement) {
      el.checked = el.value === mode;
    }
  });

  document
    .querySelectorAll(".vwl-split-review-modal .erp-choice-row[data-vwl-split-mode]")
    .forEach((row) => {
      row.classList.toggle(
        "is-selected",
        row.getAttribute("data-vwl-split-mode") === mode,
      );
    });

  applyPermissionUi();
}

function renderVwlSplitReviewModal() {
  const review = state.vwlSplitReview;
  const preview = review?.preview;
  if (!review || !preview) return;

  const previousVendorId = review.selectedVendorId;
  const previousVendorName = review.selectedVendorName;
  const previousVendorSource = review.selectedVendorSource;
  const previousSuggestedRate = review.selectedSuggestedRate;

  const itemName = pickRpcField(
    preview,
    "stock_item_name",
    "item_name",
    review.itemName,
  );
  const uomCode = pickRpcField(preview, "uom_code", "uom", review.uomCode);
  const lineCount = pickRpcField(preview, "affected_line_count", "line_count");
  const indentCount = pickRpcField(
    preview,
    "affected_indent_count",
    "indent_count",
  );
  const totalQty = pickRpcField(preview, "total_qty", "total_qty_to_buy");

  const itemNameEl = qs("vwlSplitReviewItemName");
  itemNames.paint(itemNameEl, review.stockItemId, itemName ?? "-");

  const refEl = qs("vwlSplitReviewRef");
  if (refEl) {
    const qtyLabel = `${fmt(totalQty ?? "-")}${uomCode ? ` ${uomCode}` : ""}`;
    refEl.textContent = `UOM: ${uomCode ?? "-"} | Total Qty: ${qtyLabel} | Affected Lines: ${fmt(lineCount ?? "-")} | Affected Indents: ${fmt(indentCount ?? "-")}`;
  }

  const affectedLines = asRpcArray(
    pickRpcField(preview, "affected_lines", "lines", "open_lines"),
  );
  const linesTbody = qs("vwlSplitReviewLinesTbody");
  if (linesTbody) {
    linesTbody.innerHTML = affectedLines.length
      ? affectedLines
          .map((line) => {
            const indentNo = pickRpcField(line, "indent_number", "indent_no");
            const qty = pickRpcField(
              line,
              "qty",
              "qty_to_buy",
              "remaining_qty",
              "requested_qty",
            );
            const vendorName = pickRpcField(
              line,
              "current_vendor_name",
              "resolved_vendor_name",
              "selected_vendor_name",
              "recommended_vendor_name",
              "vendor_name",
            );
            const qtyLabel = `${fmt(qty ?? "-")}${uomCode ? ` ${uomCode}` : ""}`;
            const rateCell = renderVwlSplitPreviewLineRate(line, vendorName);
            return `<tr>
              <td>${esc(indentNo ?? "-")}</td>
              <td>${esc(vendorName ?? "UNASSIGNED")}</td>
              <td class="num">${esc(qtyLabel)}</td>
              <td class="num">${rateCell}</td>
            </tr>`;
          })
          .join("")
      : '<tr><td colspan="4" class="muted">No affected lines.</td></tr>';
  }

  review.suggestedVendors = buildSuggestedVendorsFromPreview(preview);
  review.suggestedVendorIds = new Set(
    review.suggestedVendors.map((v) => v.vendor_id),
  );
  rememberVendorLookupRows(review.suggestedVendors);

  const vendorPick = qs("vwlSplitVendorPick");
  if (vendorPick) {
    vendorPick.innerHTML = '<option value="">Select vendor…</option>';
    review.suggestedVendors.forEach((vendor) => {
      const opt = document.createElement("option");
      opt.value = String(vendor.vendor_id);
      opt.textContent = vendor.display_name;
      vendorPick.appendChild(opt);
    });
  }

  renderVwlSplitSuggestedList();

  if (
    previousVendorId &&
    isVwlSplitSelectedVendorStillValid({
      selectedVendorId: previousVendorId,
      selectedVendorSource: previousVendorSource,
      suggestedVendorIds: review.suggestedVendorIds,
    })
  ) {
    review.selectedVendorId = previousVendorId;
    review.selectedVendorName = previousVendorName;
    review.selectedVendorSource = previousVendorSource;
    review.selectedSuggestedRate = previousSuggestedRate;
    syncVwlSplitVendorPickHidden();
    updateVwlSplitSuggestedSelectionUi();
    updateVwlSplitSelectedVendorSummary();
    updateVwlSplitManualVendorNotice();
  } else {
    review.selectedVendorId = null;
    review.selectedVendorName = "";
    review.selectedVendorSource = null;
    review.selectedSuggestedRate = null;
    syncVwlSplitVendorPickHidden();
    updateVwlSplitSelectedVendorSummary();
    updateVwlSplitManualVendorNotice();
  }

  const rateInput = qs("vwlSplitVendorRate");
  if (rateInput && rateInput.dataset.userEdited !== "true") {
    applyVwlSplitRatePrefill({ preserveUserRate: false });
  }

  updateVwlSplitConsolidateReasonHint();
  setVwlSplitActionMode(review.actionMode || "consolidate");
  applyPermissionUi();

  const modalBody = document.querySelector(
    "#vwlSplitReviewModalBackdrop .erp-modal-body",
  );
  if (modalBody) modalBody.scrollTop = 0;
}

async function loadVwlSplitPreview(includeCleared = false) {
  const review = state.vwlSplitReview;
  if (!review?.stockItemId || !review?.uomId) return;

  const materialClassId =
    review.materialClassId ||
    (state.vwlFilters.materialClassId
      ? Number(state.vwlFilters.materialClassId)
      : null);

  const { data, error } = await supabase.rpc(
    "proc_preview_same_item_vendor_action",
    {
      p_material_class_id: materialClassId,
      p_stock_item_id: Number(review.stockItemId),
      p_uom_id: Number(review.uomId),
      p_include_cleared: Boolean(includeCleared),
    },
  );

  if (error) throw error;

  review.preview = Array.isArray(data) ? data[0] : data;
  review.materialClassId =
    pickRpcField(review.preview, "material_class_id") || materialClassId;
  renderVwlSplitReviewModal();
}

function getVwlSplitPreviewIncludeCleared() {
  return Boolean(
    qs("vwlSplitConsolidateIncludeCleared")?.checked ||
      qs("vwlSplitClearIncludeCleared")?.checked,
  );
}

async function reloadVwlSplitPreviewFromCheckboxes() {
  try {
    await loadVwlSplitPreview(getVwlSplitPreviewIncludeCleared());
  } catch (err) {
    toast(mapVwlSplitActionError(err), "error");
  }
}

async function openVwlSplitReviewModal(row) {
  const stockItemId = pickRpcField(row, "stock_item_id", "item_id");
  const uomId = pickRpcField(row, "uom_id");
  if (!stockItemId || !uomId) {
    toast("Split item is missing stock item or UOM.", "error");
    return;
  }

  state.vwlSplitReview = {
    stockItemId,
    uomId,
    materialClassId: pickRpcField(row, "material_class_id"),
    itemName: pickRpcField(row, "stock_item_name", "item_name"),
    uomCode: pickRpcField(row, "uom_code", "uom"),
    actionMode: "consolidate",
    selectedVendorId: null,
    selectedVendorName: "",
    selectedVendorSource: null,
    selectedSuggestedRate: null,
    suggestedVendors: [],
    suggestedVendorIds: new Set(),
    searchRows: [],
    searchRequestSeq: 0,
    searchDebounceTimer: null,
    preview: null,
  };

  qs("vwlSplitConsolidateReason").value = "";
  qs("vwlSplitClearReason").value = "";
  if (qs("vwlSplitConsolidateIncludeCleared"))
    qs("vwlSplitConsolidateIncludeCleared").checked = false;
  if (qs("vwlSplitClearIncludeCleared"))
    qs("vwlSplitClearIncludeCleared").checked = false;
  if (qs("vwlSplitVendorRate")) {
    qs("vwlSplitVendorRate").value = "";
    qs("vwlSplitVendorRate").dataset.userEdited = "false";
  }

  resetVwlSplitVendorSearchUi();
  updateVwlSplitSelectedVendorSummary();
  updateVwlSplitConsolidateReasonHint();

  setVwlSplitActionMode("consolidate");

  const backdrop = qs("vwlSplitReviewModalBackdrop");
  backdrop.removeAttribute("inert");
  backdrop.classList.add("show");
  backdrop.setAttribute("aria-hidden", "false");

  try {
    await loadVwlSplitPreview(false);
  } catch (e) {
    closeVwlSplitReviewModal();
    toast(mapVwlSplitActionError(e), "error");
  }
}

async function submitVwlConsolidateVendor() {
  if (!canPerformEditAction("Consolidate vendor assignment")) return;

  const review = state.vwlSplitReview;
  if (!review?.stockItemId || !review?.uomId) return;

  const vendorId = normalizeVendorId(review.selectedVendorId);
  const { value: rate, error: rateError } = parseOptionalPositiveRate(
    qs("vwlSplitVendorRate")?.value ?? "",
  );
  const reason = (qs("vwlSplitConsolidateReason")?.value || "").trim();
  const includeCleared = Boolean(
    qs("vwlSplitConsolidateIncludeCleared")?.checked,
  );

  if (!vendorId) {
    toast("Vendor is required.", "error");
    return;
  }
  if (rateError) {
    toast(rateError, "error");
    return;
  }
  if (!reason) {
    toast("Reason is required.", "error");
    return;
  }

  const confirmed = await confirmVwlSplitAction(
    buildVwlSplitConsolidateConfirmMessage(review, rate),
  );
  if (!confirmed) return;

  setLoading(true);
  try {
    const { data, error } = await supabase.rpc(
      "proc_apply_vendor_to_same_item_lines",
      {
        p_material_class_id: review.materialClassId
          ? Number(review.materialClassId)
          : null,
        p_stock_item_id: Number(review.stockItemId),
        p_uom_id: Number(review.uomId),
        p_vendor_id: vendorId,
        p_rate_value: rate,
        p_reason: reason,
        p_include_cleared: includeCleared,
      },
    );
    if (error) throw error;

    const result = Array.isArray(data) ? data[0] : data;
    const successMessage =
      rate == null
        ? result?.message || "Vendor applied. Rate is pending."
        : result?.message || "Vendor and rate applied.";
    await afterVwlSplitActionSuccess(successMessage);
  } catch (e) {
    toast(mapVwlSplitActionError(e), "error");
  } finally {
    setLoading(false);
  }
}

function wireVwlSplitConsolidateControls() {
  qs("vwlSplitVendorSearchInput")?.addEventListener("input", (e) => {
    scheduleVwlSplitVendorSearch(e.target.value);
  });

  wireVendorSearchCombobox({
    inputId: "vwlSplitVendorSearchInput",
    resultsId: "vwlSplitVendorSearchResults",
    getRows: () => state.vwlSplitReview?.searchRows || [],
    onSelect: (vendor) => {
      selectVwlSplitVendor({
        vendorId: vendor.vendor_id,
        vendorName: vendor.display_name,
        source: "active_search",
      });
    },
  });

  qs("vwlSplitVendorRate")?.addEventListener("input", () => {
    const rateInput = qs("vwlSplitVendorRate");
    if (rateInput) rateInput.dataset.userEdited = "true";
    updateVwlSplitConsolidateReasonHint();
  });
}

async function submitVwlSplitApply() {
  const mode = state.vwlSplitReview?.actionMode || "consolidate";
  if (mode === "clear") {
    await submitVwlClearVendorAssignments();
  } else {
    await submitVwlConsolidateVendor();
  }
}

async function submitVwlClearVendorAssignments() {
  if (!canPerformEditAction("Clear vendor assignments")) return;

  const review = state.vwlSplitReview;
  if (!review?.stockItemId || !review?.uomId) return;

  const reason = (qs("vwlSplitClearReason")?.value || "").trim() || null;
  const includeCleared = Boolean(qs("vwlSplitClearIncludeCleared")?.checked);

  const confirmed = await confirmVwlSplitAction(
    "This will make all qualifying open lines for this item/UOM unassigned.",
  );
  if (!confirmed) return;

  setLoading(true);
  try {
    const { data, error } = await supabase.rpc(
      "proc_clear_vendor_assignment_for_same_item_lines",
      {
        p_material_class_id: review.materialClassId
          ? Number(review.materialClassId)
          : null,
        p_stock_item_id: Number(review.stockItemId),
        p_uom_id: Number(review.uomId),
        p_reason: reason,
        p_include_cleared: includeCleared,
      },
    );
    if (error) throw error;

    const result = Array.isArray(data) ? data[0] : data;
    await afterVwlSplitActionSuccess(
      result?.message || "Vendor assignments cleared for qualifying lines.",
    );
  } catch (e) {
    toast(mapVwlSplitActionError(e), "error");
  } finally {
    setLoading(false);
  }
}

function sortVendorBuylistRows(rows) {
  return [...(rows || [])].sort((a, b) => {
    const bucketCompare = getVwlOperationalBucketName(a).localeCompare(
      getVwlOperationalBucketName(b),
    );
    if (bucketCompare !== 0) return bucketCompare;

    const itemCompare = String(a?.stock_item_name || "").localeCompare(
      String(b?.stock_item_name || ""),
    );
    if (itemCompare !== 0) return itemCompare;

    const uomCompare = String(a?.uom_code || "").localeCompare(
      String(b?.uom_code || ""),
    );
    if (uomCompare !== 0) return uomCompare;

    return String(a?.vendor_name || "").localeCompare(
      String(b?.vendor_name || ""),
    );
  });
}

/**
 * Complete retrieval through the paged contract. The unpaged
 * proc_vendorwise_buylist_filtered is silently capped by PostgREST max_rows
 * (1000 in this repo's supabase/config.toml and the Supabase default), which
 * would yield an INCOMPLETE purchasing list; pages of <=200 are never capped.
 * Completeness is verified against total_count; any mismatch aborts.
 */
async function fetchAllVendorBuylistPagedRows({
  signal = null,
  params = null,
  operationalFilter = "",
} = {}) {
  const base = params || buildVwlRpcFilterParams();
  const rows = [];
  const seenKeys = new Set();
  let total = null;
  for (let offset = 0; offset <= 100000; offset += PEC_PAGE_LIMIT_MAX) {
    const page = await rpcPecPaged(
      "proc_vendorwise_buylist_operational_paged",
      {
        ...base,
        p_operational_filter: operationalFilter || null,
        p_limit: PEC_PAGE_LIMIT_MAX,
        p_offset: offset,
      },
      signal,
    );
    if (total === null) {
      total = page.total;
      if (total > PEC_EXPORT_MAX_ROWS) {
        const err = new Error(
          `Export has ${total} rows, above the safe limit of ${PEC_EXPORT_MAX_ROWS}. Narrow the filters and export again; nothing was truncated.`,
        );
        err.pecExportTooLarge = true;
        throw err;
      }
    }
    if (total !== null && page.rows.length && page.total !== total) {
      throw new Error(
        `Incomplete retrieval: vendor-wise total changed from ${total} to ${page.total} while loading; nothing was exported. Please retry.`,
      );
    }
    if (!page.rows.length) break;
    for (const row of page.rows) {
      const key = getVwlOperationalRowKey(row);
      if (!getVwlOperationalBucketKey(row) || row?.material_class_id == null ||
          row?.stock_item_id == null || row?.uom_id == null || seenKeys.has(key)) {
        throw new Error(
          "Incomplete retrieval: missing or repeated vendor/item/UOM group across pages; nothing was exported. Please retry.",
        );
      }
      seenKeys.add(key);
      rows.push(row);
    }
    if (rows.length >= total) break;
  }
  if ((total ?? 0) !== rows.length) {
    throw new Error(
      `Incomplete retrieval (${rows.length} of ${total ?? 0} rows); nothing was exported. The list changed while loading - please retry.`,
    );
  }
  return rows;
}

const vwlFeed = createFeed({
  name: "vwl",
  scrollId: "vwlScroll",
  pageSize: () => state.vwl.pageSize || 75,
  keyOf: (row) => getVwlOperationalRowKey(row),
  fetchPage: ({ params, limit, offset, signal }) =>
    rpcPecPaged(
      "proc_vendorwise_buylist_operational_paged",
      {
        ...params.base,
        p_operational_filter: params.operationalFilter || null,
        p_limit: clampPageLimit(limit),
        p_offset: offset,
      },
      signal,
    ),
  onUpdate: (f) => {
    state.vwl.rows = f.rows;
    state.vwl.totalCount = f.total;
    if (f.error && f.rows.length) {
      toast(`Couldn't load more rows: ${pecErrText(f.error)}`, "error");
    }
    renderVendorBuylistTable();
    updateVendorBuylistPager();
  },
});

async function loadVendorBuylist() {
  // Latest call wins: supersede (abort) any in-flight load so typing cannot
  // accumulate requests or let an older response overwrite a newer one.
  const seq = ++vwlLoadSeq;
  vwlLoadAbort?.abort();
  const ctrl =
    typeof AbortController === "function" ? new AbortController() : null;
  vwlLoadAbort = ctrl;
  const signal = ctrl?.signal || null;
  const isCurrent = () => seq === vwlLoadSeq;

  showLoadingMask();
  try {
    if (!state.vwlMaterialClassOptions?.length) {
      await loadVendorBuylistFilterOptions();
      if (!isCurrent()) return;
    }

    const params = buildVwlRpcFilterParams();
    const splitPromise = refreshVwlSplitLookup({ signal, params, isCurrent });

    // "Split only" has no server filter parameter yet (DEFER), so that one mode
    // keeps the legacy complete read + client filter. Every other mode is
    // filtered AND paged by the server.
    if (state.vwlFilters.splitOnly) {
      const rawRows = await fetchAllVendorBuylistPagedRows({ signal, params });
      if (!isCurrent()) return;
      await splitPromise;
      if (!isCurrent()) return;
      if (state.vwl.splitLookupFailed) {
        throw new Error(
          "Split-vendor information could not be loaded; cannot apply 'split only'.",
        );
      }
      let rows = sortVendorBuylistRows(rawRows);
      populateVwlOperationalVendorFilter(rows);
      state.vwl.optionsSig = null; // options came from the full read, not the options RPC
      rows = rows.filter(isVwlSplitRow);
      const vendorFilterKey = String(state.vwl.vendorFilterKey || "").trim();
      if (vendorFilterKey) {
        rows = rows.filter((row) =>
          matchesVwlOperationalFilter(row, vendorFilterKey),
        );
      }
      // Fully retrieved (no server split filter): show them all, nothing left to page.
      vwlFeed.complete(rows);
      state.vwl.totalCount = rows.length;
      state.vwl.rows = rows;
      renderVendorBuylistTable();
      updateVendorBuylistPager();
      syncVwlFilterBadge();
      return;
    }

    splitPromise.then((applied) => {
      if (!isCurrent()) return;
      if (applied) renderVendorBuylistTable();
      else if (state.vwl.splitLookupFailed)
        toast("Split-vendor markers are unavailable right now.", "error");
    });

    // Dropdown options cover ALL rows matching the upstream filters. They are
    // refetched only when those filters change (or on an explicit reload),
    // never for a page or vendor-choice change; fetched BEFORE the page so a
    // vendor choice that no longer exists is cleared before it is sent.
    const optionsSig = JSON.stringify(params);
    if (state.vwl.optionsSig !== optionsSig) {
      const { data: optData, error: optError } = await withVwlAbortSignal(
        supabase.rpc("proc_vendorwise_buylist_operational_options", params),
        signal,
      );
      if (optError) throw optError;
      if (!isCurrent()) return;
      populateVwlOperationalVendorFilter(
        null,
        normalizeVwlServerFilterOptions(optData),
      );
      state.vwl.optionsSig = optionsSig;
    }

    const pageSize = Number(state.vwl.pageSize) || 75;
    const operationalFilter = String(state.vwl.vendorFilterKey || "").trim();
    const first = await rpcPecPaged(
      "proc_vendorwise_buylist_operational_paged",
      {
        ...params,
        p_operational_filter: operationalFilter || null,
        p_limit: clampPageLimit(pageSize),
        p_offset: 0,
      },
      signal,
    );
    if (!isCurrent()) return;

    // Server order is authoritative (assigned first, UNASSIGNED last); no
    // client re-sort. Later pages come from the feed with these same filters.
    vwlFeed.seed(first.rows, first.total, { base: params, operationalFilter });
    state.vwl.totalCount = first.total;
    state.vwl.rows = vwlFeed.state.rows;
    renderVendorBuylistTable();
    updateVendorBuylistPager();
    syncVwlFilterBadge();
  } catch (e) {
    if (!isCurrent()) return; // superseded or aborted: not a failure
    toastError("Failed to load vendor-wise list", e);
    state.vwl.totalCount = 0;
    state.vwl.rows = [];
    const tbody = qs("vwlTbody");
    if (tbody)
      renderFeedErrorState(tbody, 7, "Vendor-wise Buying List", e?.pecDiag ? e : pecDescribeError(e, { requestId: "n/a", rpc: "", status: 0 }), () => loadVendorBuylist());
    updateVendorBuylistPager();
  } finally {
    if (vwlLoadAbort === ctrl) vwlLoadAbort = null;
    hideLoadingMask();
  }
}

async function reloadVendorBuylist() {
  state.vwl.optionsSig = null; // data may have changed: refresh options too
  await loadVendorBuylist();
}

function makeDateStamp() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}${m}${day}`;
}

async function fetchAllVendorBuylistRows() {
  // Same upstream filters + operational vendor choice as the visible list, but
  // every page (completeness verified), never just the visible page.
  let rows = sortVendorBuylistRows(
    await fetchAllVendorBuylistPagedRows({
      operationalFilter: String(state.vwl.vendorFilterKey || "").trim(),
    }),
  );

  if (state.vwlFilters.splitOnly) {
    rows = rows.filter(isVwlSplitRow);
  }

  const vendorFilterKey = String(state.vwl.vendorFilterKey || "").trim();
  if (vendorFilterKey) {
    rows = rows.filter((row) =>
      matchesVwlOperationalFilter(row, vendorFilterKey),
    );
  }

  if (rows.length > PEC_EXPORT_MAX_ROWS) {
    const err = new Error(
      `Export has ${rows.length} rows, above the safe limit of ${PEC_EXPORT_MAX_ROWS}. Narrow the filters and export again; nothing was truncated.`,
    );
    err.pecExportTooLarge = true;
    throw err;
  }
  return rows;
}

async function exportVendorBuylist(format) {
  showLoadingMask("Preparing export…");
  try {
    const rows = await fetchAllVendorBuylistRows();
    if (!rows.length) {
      toast("No rows to export for current filters.", "error");
      return;
    }

    await itemNames.ensure(rows.map((row) => row.stock_item_id));
    const sortedRows = [...rows].sort(compareVwlTerminalBucketRows);
    const mapped = sortedRows.map(mapVendorBuylistExportRow);
    const stamp = makeDateStamp();
    if (format === "tsv") {
      downloadText(
        `VENDOR_WISE_BUYLIST_${stamp}.tsv`,
        toTsv(mapped, VWL_EXPORT_HEADERS),
        "text/tab-separated-values;charset=utf-8;",
      );
      return;
    }

    downloadText(
      `VENDOR_WISE_BUYLIST_${stamp}.csv`,
      toCsv(mapped, VWL_EXPORT_HEADERS),
      "text/csv;charset=utf-8;",
    );
  } catch (e) {
    toastError("Failed to export vendor-wise buy list", e);
  } finally {
    hideLoadingMask();
  }
}

function getJsPdfApi() {
  const api = window.jspdf || window.jsPDF || null;
  return api?.jsPDF || api || null;
}

function pdfSafeText(value) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

function pdfOptionalMoney(value, fallback = "—") {
  if (value == null || value === "") return fallback;
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return numeric.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function pdfQty(value) {
  const n = Number(value || 0);
  return n.toLocaleString("en-IN", {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  });
}

function pdfDateStamp() {
  const d = new Date();
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("");
}

function getVwlPdfVendorName(row) {
  return pdfSafeText(getVwlOperationalBucketName(row));
}

function getVwlPdfItemName(row) {
  return pdfSafeText(
    row.stock_item_name || row.item_name || row.item || row.stock_item || "",
  );
}

function getVwlPdfQty(row) {
  const qty =
    row.total_qty_to_buy ?? row.qty_to_buy ?? row.remaining_qty ?? row.qty;
  if (qty == null || qty === "") return 0;
  const numeric = Number(qty);
  return Number.isFinite(numeric) ? numeric : 0;
}

function getVwlPdfRateCell(row) {
  const status = getExportRateStatus(row);
  switch (status) {
    case "with_rate":
      return pdfOptionalMoney(row?.rate_value, "—");
    case "rate_pending":
      return "Pending";
    case "mixed_rate":
      return "Mixed";
    case "not_applicable":
    default:
      return "—";
  }
}

function getVwlPdfAmountCell(row) {
  const status = getExportRateStatus(row);
  if (status === "with_rate" || status === "mixed_rate") {
    return pdfOptionalMoney(row?.total_amount, "—");
  }
  return "—";
}

const VWL_PDF_METADATA_PREFERRED_FONT_SIZE = 8;
const VWL_PDF_METADATA_MIN_FONT_SIZE = 6.5;
const VWL_PDF_METADATA_LINE_GAP = 2;
const VWL_PDF_METADATA_TABLE_GAP = 6;

function drawVwlPdfMetadata(
  doc,
  text,
  {
    left,
    right,
    y,
    preferredFontSize = VWL_PDF_METADATA_PREFERRED_FONT_SIZE,
    minimumFontSize = VWL_PDF_METADATA_MIN_FONT_SIZE,
    lineGap = VWL_PDF_METADATA_LINE_GAP,
  } = {},
) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const leftMargin = left ?? 30;
  const rightMargin = right ?? 30;
  const startY = y ?? 0;
  const usableWidth = pageWidth - leftMargin - rightMargin;
  const safeText = pdfSafeText(text);

  if (!safeText) return startY;

  const savedFontSize = doc.getFontSize();
  doc.setFont("helvetica", "normal");
  doc.setTextColor(0);

  let fontSize = preferredFontSize;
  let lines = [safeText];

  while (fontSize >= minimumFontSize) {
    doc.setFontSize(fontSize);
    if (doc.getTextWidth(safeText) <= usableWidth) {
      lines = [safeText];
      break;
    }
    if (fontSize <= minimumFontSize) {
      lines = doc.splitTextToSize(safeText, usableWidth);
      break;
    }
    fontSize -= 0.25;
  }

  if (!lines.length) lines = [safeText];

  doc.setFontSize(fontSize);
  let currentY = startY;
  const lineHeight = fontSize * 1.15 + lineGap;

  for (const line of lines) {
    doc.text(String(line), leftMargin, currentY);
    currentY += lineHeight;
  }

  doc.setFontSize(savedFontSize);
  return currentY + VWL_PDF_METADATA_TABLE_GAP;
}

function buildVwlPdfVendorGroupSummary(vendorRows) {
  let knownValueSubtotal = 0;
  let pendingRateRowCount = 0;
  let unassignedRowCount = 0;
  let mixedRateRowCount = 0;

  for (const row of vendorRows || []) {
    const status = getExportRateStatus(row);
    const known = getExportKnownAmount(row);
    if (known != null) knownValueSubtotal += known;
    if (status === "rate_pending") pendingRateRowCount += 1;
    if (status === "not_applicable") unassignedRowCount += 1;
    if (status === "mixed_rate") mixedRateRowCount += 1;
  }

  const rateColParts = [];
  if (mixedRateRowCount > 0) {
    rateColParts.push(`Mixed rates: ${mixedRateRowCount} item row(s)`);
  }
  if (unassignedRowCount > 0) {
    rateColParts.push(`Unassigned: ${unassignedRowCount} item row(s)`);
  }

  const amountFormatted =
    knownValueSubtotal > 0
      ? `Rs. ${pdfOptionalMoney(knownValueSubtotal, "0.00")}`
      : "";

  let amountCol = "";
  if (pendingRateRowCount > 0) {
    amountCol = amountFormatted
      ? `${amountFormatted} · Awaiting rate: ${pendingRateRowCount}`
      : `Awaiting rate: ${pendingRateRowCount}`;
  } else if (amountFormatted) {
    amountCol = amountFormatted;
  }

  return {
    rateCol: rateColParts.join(" · "),
    amountCol,
  };
}

function formatVwlIndentSplitEntry(x, row) {
  const qty = Number(x.qty_to_buy || 0).toLocaleString("en-IN", {
    maximumFractionDigits: 3,
  });
  const uom = pdfSafeText(x.uom_code || row.uom_code || row.uom || "");
  const indent = pdfSafeText(x.indent_number || x.indent_id || "");
  if (!indent) return "";
  const indentLabel = pdfSafeText(
    formatIndentWithSerial(indent, x.indent_line_sort_no),
  );
  return `${qty}${uom ? " " + uom : ""} [${indentLabel}]`;
}

function formatVwlIndentSplit(row) {
  const raw = row.indent_breakdown || row.indent_split || "";

  if (Array.isArray(raw)) {
    return raw.map((x) => formatVwlIndentSplitEntry(x, row)).filter(Boolean).join("; ");
  }

  const text = pdfSafeText(raw);
  if (!text) return "";

  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) {
      return parsed
        .map((x) => formatVwlIndentSplitEntry(x, row))
        .filter(Boolean)
        .join("; ");
    }
  } catch (_) {
    // fall through to old text parser
  }

  const parts = text
    .split(/[;|]/)
    .map((p) => pdfSafeText(p))
    .filter(Boolean);

  const formatted = parts.map((part) => {
    let indent = "";
    let qty = "";

    if (part.includes(":")) {
      const pieces = part.split(":");
      indent = pdfSafeText(pieces[0]);
      qty = pdfSafeText(pieces.slice(1).join(":"));
    } else if (part.includes(" - ")) {
      const pieces = part.split(" - ");
      indent = pdfSafeText(pieces[0]);
      qty = pdfSafeText(pieces.slice(1).join(" - "));
    } else {
      return part;
    }

    if (!indent || !qty) return part;

    return `${qty} [${indent}]`;
  });

  const out = formatted.join("; ");
  return out.length <= 120 ? out : out.slice(0, 117) + "...";
}

function buildVendorBuylistPdfFileName() {
  return `VENDOR_WISE_BUYING_LIST_${pdfDateStamp()}.pdf`;
}

async function exportVendorBuylistPdf() {
  const JsPDF = getJsPdfApi();

  if (!JsPDF) {
    toast(
      "PDF export library is not loaded. Please check jsPDF loading.",
      "error",
    );
    return;
  }

  showLoadingMask("Preparing Vendor-wise PDF...");
  try {
    toast("Preparing Vendor-wise PDF export...", "info");
    const rows = await fetchAllVendorBuylistRows();

    if (!rows?.length) {
      toast(
        "No vendor-wise buying list rows available for PDF export.",
        "error",
      );
      return;
    }

    const doc = new JsPDF({
      orientation: "portrait",
      unit: "pt",
      format: "a4",
      compress: true,
    });

    if (typeof doc.autoTable !== "function") {
      toast(
        "PDF table plugin is not loaded. Please check jsPDF AutoTable loading.",
        "error",
      );
      return;
    }

    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    /*
      Keep left/right margins visually equal.
      AutoTable width is fixed below so it does not leave a larger right gap.
    */
    const marginX = 30;
    const tableWidth = pageWidth - marginX * 2;
    const generatedOn = new Date().toLocaleString("en-IN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

    function drawVwlPdfFooter() {
      const pageNo = doc.internal.getCurrentPageInfo().pageNumber;

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(0);

      /*
          Generated date/time moved to left footer.
        */
      doc.text(`Generated: ${generatedOn}`, marginX, pageHeight - 14);

      doc.text(`Page ${pageNo}`, pageWidth - marginX, pageHeight - 14, {
        align: "right",
      });
    }

    const groups = new Map();
    rows.forEach((r) => {
      const bucketKey = getVwlOperationalBucketKey(r);
      const bucketName = getVwlOperationalBucketName(r) || "Unassigned Vendor";
      if (!groups.has(bucketKey)) {
        groups.set(bucketKey, { name: bucketName, rows: [] });
      }
      groups.get(bucketKey).rows.push(r);
    });

    await itemNames.ensure(rows.map((r) => r.stock_item_id));

    const vendorNames = [...groups.keys()].sort((a, b) => {
      const rowA = groups.get(a)?.rows?.[0];
      const rowB = groups.get(b)?.rows?.[0];
      if (!rowA || !rowB) return 0;
      return compareVwlTerminalBucketRows(rowA, rowB);
    });

    const exportTotals = computeVwlExportTotals(rows);
    const body = [];

    vendorNames.forEach((bucketKey) => {
      const group = groups.get(bucketKey) || { name: "-", rows: [] };
      const vendorRows = group.rows || [];
      const vendorName = group.name;
      const groupSummary = buildVwlPdfVendorGroupSummary(vendorRows);

      body.push([
        "",
        vendorName,
        "",
        "",
        groupSummary.rateCol,
        groupSummary.amountCol,
        "",
      ]);

      vendorRows
        .slice()
        .sort((a, b) =>
          getVwlPdfItemName(a).localeCompare(getVwlPdfItemName(b)),
        )
        .forEach((r, idx) => {
          body.push([
            String(idx + 1),
            pdfSafeText(itemNames.text(r.stock_item_id, getVwlPdfItemName(r))),
            pdfSafeText(r.uom_code || r.uom || ""),
            pdfQty(getVwlPdfQty(r)),
            getVwlPdfRateCell(r),
            getVwlPdfAmountCell(r),
            formatVwlIndentSplit(r),
          ]);
        });
    });

    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(0);
    doc.text("Santhigiri Ayurveda Siddha Vaidyasala", marginX, 30);

    doc.setFontSize(10);
    doc.text("Vendor-wise Buying List", marginX, 46);

    doc.setFont("helvetica", "normal");
    doc.setTextColor(0);

    const filterLine = buildVwlPdfFilterParts(rows).join("   |   ");
    const tableStartY = drawVwlPdfMetadata(doc, filterLine, {
      left: marginX,
      right: marginX,
      y: 58,
      preferredFontSize: VWL_PDF_METADATA_PREFERRED_FONT_SIZE,
      minimumFontSize: VWL_PDF_METADATA_MIN_FONT_SIZE,
      lineGap: VWL_PDF_METADATA_LINE_GAP,
    });

    doc.autoTable({
      startY: tableStartY,
      margin: { left: marginX, right: marginX, bottom: 28 },
      tableWidth,
      theme: "grid",
      head: [
        ["SN", "Item", "UOM", "Qty to Buy", "Rate", "Amount", "Indent Split"],
      ],
      body,
      styles: {
        font: "helvetica",
        fontSize: 7.1,
        cellPadding: 2,
        overflow: "linebreak",
        valign: "middle",
        lineColor: [0, 0, 0],
        lineWidth: 0.1,
        textColor: [0, 0, 0],
        fillColor: false,
      },
      headStyles: {
        fillColor: false,
        textColor: [0, 0, 0],
        fontStyle: "bold",
        fontSize: 7.4,
        halign: "center",
        valign: "middle",
        lineColor: [0, 0, 0],
        lineWidth: 0.1,
      },
      bodyStyles: {
        textColor: [0, 0, 0],
        fillColor: false,
        lineColor: [0, 0, 0],
        lineWidth: 0.1,
        valign: "middle",
      },
      alternateRowStyles: {
        fillColor: false,
      },
      columnStyles: {
        0: { cellWidth: 24, halign: "center", valign: "middle" },
        1: { cellWidth: 185, valign: "middle" },
        2: { cellWidth: 34, halign: "center", valign: "middle" },
        3: { cellWidth: 62, halign: "right", valign: "middle" },
        4: { cellWidth: 58, halign: "right", valign: "middle" },
        5: { cellWidth: 66, halign: "right", valign: "middle" },
        6: {
          cellWidth: tableWidth - 24 - 185 - 34 - 62 - 58 - 66,
          halign: "left",
          valign: "middle",
        },
      },
      didParseCell: function (data) {
        /*
          Vendor rows are detected by blank SN, blank UOM, blank Qty.
          Use medium weight by using bold only for vendor name and amount,
          but no background fill and no merged cells.
        */
        if (
          data.section === "body" &&
          data.row.raw &&
          data.row.raw[0] === "" &&
          data.row.raw[2] === "" &&
          data.row.raw[3] === ""
        ) {
          data.cell.styles.fontStyle = "bold";
          data.cell.styles.fillColor = false;
          data.cell.styles.textColor = [0, 0, 0];
          data.cell.styles.lineColor = [0, 0, 0];
          data.cell.styles.lineWidth = 0.1;
          data.cell.styles.valign = "middle";

          /*
            Keep vendor row visually lighter by reducing font size slightly.
          */
          data.cell.styles.fontSize = 7.0;
        }

        if (data.section === "head") {
          data.cell.styles.halign = "center";
          data.cell.styles.valign = "middle";
        }

        if (data.section === "body") {
          data.cell.styles.valign = "middle";
        }
      },
      didDrawPage: function () {
        drawVwlPdfFooter();
      },
    });

    let finalY = doc.lastAutoTable?.finalY || 100;

    if (finalY > pageHeight - 85) {
      doc.addPage();
      drawVwlPdfFooter();
      finalY = 50;
    }

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);

    const signY = finalY + 28;

    doc.text("Prepared by:", marginX, signY);
    doc.line(marginX + 62, signY, marginX + 170, signY);

    doc.text("Checked by:", marginX + 200, signY);
    doc.line(marginX + 260, signY, marginX + 370, signY);

    doc.text("Approved by:", marginX + 400, signY);
    doc.line(marginX + 465, signY, pageWidth - marginX, signY);

    doc.save(buildVendorBuylistPdfFileName());

    toast(
      exportTotals.pendingRateRowCount > 0
        ? `Vendor-wise PDF exported. Known value total: Rs. ${pdfOptionalMoney(exportTotals.knownGrandTotal, "0.00")}. Awaiting rate: ${exportTotals.pendingRateRowCount} item row(s).`
        : "Vendor-wise PDF exported.",
      "success",
    );
  } catch (e) {
    console.error("Vendor-wise PDF export failed", e);
    toast(`Vendor-wise PDF export failed: ${e.message || e}`, "error");
  } finally {
    hideLoadingMask();
  }
}

function wireVendorBuylistControls() {
  qs("vwlFilterBtn")?.addEventListener(
    "click",
    () => {
      closeVendorBuylistDrawers();
    },
    true,
  );

  wireLiveSearchInput({
    inputId: "vwlSearch",
    clearId: "vwlSearchClear",
    debounceMs: 250,
    onSearch: (query) => {
      state.vwl.search = query;
      syncVwlFilterBadge();
      loadVendorBuylist();
    },
  });

  qs("vwlVendorFilter")?.addEventListener("change", (e) => {
    state.vwl.vendorFilterKey = e.target.value || "";
    syncVwlFilterBadge();
    loadVendorBuylist();
  });

  qs("vwlMaterialClassFilter")?.addEventListener("change", () => {
    const sel = qs("vwlMaterialClassFilter");
    state.vwlFilters.materialClassId = sel?.value || "";
    state.vwlFilters.materialClassCode = canonicalMaterialClassCode(
      sel?.selectedOptions?.[0]?.dataset?.code || "",
    );

    refreshVwlRmScopeAvailability();
    syncVwlFilterBadge();
    loadVendorBuylist();
  });

  qs("vwlRmScopeFilter")?.addEventListener("change", () => {
    state.vwlFilters.rmScope = qs("vwlRmScopeFilter")?.value || "";
    syncVwlFilterBadge();
    loadVendorBuylist();
  });

  qs("vwlRateStatusFilter")?.addEventListener("change", () => {
    state.vwlFilters.rateStatus = qs("vwlRateStatusFilter")?.value || "";
    syncVwlFilterBadge();
    loadVendorBuylist();
  });

  qs("vwlAssignmentStatusFilter")?.addEventListener("change", () => {
    state.vwlFilters.assignmentStatus =
      qs("vwlAssignmentStatusFilter")?.value || "";
    syncVwlFilterBadge();
    loadVendorBuylist();
  });

  qs("vwlShowSplitOnly")?.addEventListener("change", (e) => {
    state.vwlFilters.splitOnly = Boolean(e.target.checked);
    syncVwlFilterBadge();
    loadVendorBuylist();
  });


  qs("vwlExportBtn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    closeProcurementFilterDrawer(qs("vwlFilterDrawer"));
    closeVendorBuylistDrawers("vwlExportDrawer");
    const drawer = qs("vwlExportDrawer");
    const menu = qs("vwlExportMenu");
    const willOpen = !menu?.classList.contains("open");
    toggleExportMenu("vwlExportMenu", qs("vwlExportBtn"));
    if (drawer) {
      if (willOpen) drawer.removeAttribute("hidden");
      else drawer.setAttribute("hidden", "hidden");
    }
  });
  qs("vwlExportPdf")?.addEventListener("click", () => {
    closeAllExportMenus();
    exportVendorBuylistPdf();
  });
  qs("vwlExportCsv")?.addEventListener("click", () => {
    exportVendorBuylist("csv");
    closeAllExportMenus();
  });
  qs("vwlExportTsv")?.addEventListener("click", () => {
    exportVendorBuylist("tsv");
    closeAllExportMenus();
  });

  const vwlClearFilterBtn =
    qs("vwlFilterClear") || qs("vwlClearFilters") || qs("btnVwlClearFilters");
  vwlClearFilterBtn?.addEventListener("click", () => {
    state.vwlFilters.materialClassId = "";
    state.vwlFilters.materialClassCode = "";
    state.vwlFilters.rmScope = "";
    state.vwlFilters.rateStatus = "";
    state.vwlFilters.assignmentStatus = "";
    state.vwlFilters.splitOnly = false;
    state.vwl.vendorFilterKey = "";

    if (qs("vwlMaterialClassFilter")) qs("vwlMaterialClassFilter").value = "";
    if (qs("vwlRmScopeFilter")) qs("vwlRmScopeFilter").value = "";
    if (qs("vwlRateStatusFilter")) qs("vwlRateStatusFilter").value = "";
    if (qs("vwlAssignmentStatusFilter"))
      qs("vwlAssignmentStatusFilter").value = "";
    if (qs("vwlShowSplitOnly")) qs("vwlShowSplitOnly").checked = false;
    if (qs("vwlVendorFilter")) qs("vwlVendorFilter").value = "";

    refreshVwlRmScopeAvailability();
    syncVwlFilterBadge();
    loadVendorBuylist();
  });

  syncVwlFilterBadge();

  qs("btnVwlBdClose")?.addEventListener("click", closeVwlBreakdownModal);
  qs("vwlBreakdownModalBackdrop")?.addEventListener("click", (e) => {
    if (e.target.id === "vwlBreakdownModalBackdrop") closeVwlBreakdownModal();
  });
  qs("btnVwlBdReviewSplit")?.addEventListener("click", (e) => {
    e.stopPropagation();
    const row = state.vwlBreakdownRow;
    if (!row) return;
    closeVwlBreakdownModal();
    openVwlSplitReviewModal(row);
  });

  qs("btnVwlSplitReviewClose")?.addEventListener("click", closeVwlSplitReviewModal);
  qs("btnVwlSplitReviewCancel")?.addEventListener("click", closeVwlSplitReviewModal);
  qs("vwlSplitReviewModalBackdrop")?.addEventListener("click", (e) => {
    if (e.target.id === "vwlSplitReviewModalBackdrop") closeVwlSplitReviewModal();
  });
  document.querySelectorAll('input[name="vwlSplitActionMode"]').forEach((el) => {
    el.addEventListener("change", (e) => {
      if (e.target.checked) setVwlSplitActionMode(e.target.value);
    });
  });
  wireVwlSplitConsolidateControls();
  qs("vwlSplitConsolidateIncludeCleared")?.addEventListener("change", () => {
    reloadVwlSplitPreviewFromCheckboxes();
  });
  qs("vwlSplitClearIncludeCleared")?.addEventListener("change", () => {
    reloadVwlSplitPreviewFromCheckboxes();
  });
  qs("btnVwlSplitApply")?.addEventListener("click", submitVwlSplitApply);
  qs("btnVwlSplitActionConfirmClose")?.addEventListener("click", () =>
    closeVwlSplitActionConfirmModal(false),
  );
  qs("btnVwlSplitActionConfirmCancel")?.addEventListener("click", () =>
    closeVwlSplitActionConfirmModal(false),
  );
  qs("btnVwlSplitActionConfirm")?.addEventListener("click", () =>
    closeVwlSplitActionConfirmModal(true),
  );
  qs("vwlSplitActionConfirmModalBackdrop")?.addEventListener("click", (e) => {
    if (e.target.id === "vwlSplitActionConfirmModalBackdrop") {
      closeVwlSplitActionConfirmModal(false);
    }
  });
}

(async function main() {
  // HOME first: usable while the session/access checks are pending and in access-denied / error states.
  mountModuleHome(document.getElementById("homeBtn"));
  document
    .getElementById("homeBtn")
    ?.addEventListener("click", () => Platform.goHome());

  if (!(canonicalInventoryPreview ? await inventoryPreviewReady() : await requireSession())) return;

  try {
    await loadAccessState();
  } catch (err) {
    console.error(err);
    setStatus("Unable to verify Procurement Execution Console access.", "error");
    const panel = qs("mainPanel");
    if (panel) panel.hidden = true;
    return;
  }

  if (!canAccessModule()) {
    setStatus(
      "You do not have permission to open Procurement Execution Console.",
      "error",
    );
    const panel = qs("mainPanel");
    if (panel) panel.hidden = true;
    return;
  }

  applyPermissionUi();

  // Safety pass: ensure key icon buttons expose tooltip + label
  ensureIconBtnA11y("btnRefresh", "Refresh");
  ensureIconBtnA11y("iBtnRefresh", "Refresh");
  ensureIconBtnA11y("iBtnNewDraft", "New draft indent");
  ensureIconBtnA11y("iBtnFromPR", "Create indent from PR");
  ensureIconBtnA11y("btnExportPdf", "Export PDF");
  ensureIconBtnA11y("btnExportTsv", "Export TSV");
  ensureIconBtnA11y("btnExportCsv", "Export CSV");
  ensureIconBtnA11y("btnRefreshProcurementSnapshots", "Refresh procurement snapshots");
  ensureIconBtnA11y("prBtnPrev", "Previous page");
  ensureIconBtnA11y("prBtnNext", "Next page");
  ensureIconBtnA11y("iBtnPrev", "Previous page");
  ensureIconBtnA11y("iBtnNext", "Next page");
  ensureIconBtnA11y("eBtnPrev", "Previous page");
  ensureIconBtnA11y("eBtnNext", "Next page");
  ensureIconBtnA11y("vwlPrev", "Previous page");
  ensureIconBtnA11y("vwlNext", "Next page");
  ensureIconBtnA11y("vwlExportBtn", "Export");
  ensureIconBtnA11y("vBtnPrev", "Previous page");
  ensureIconBtnA11y("vBtnNext", "Next page");
  ensureIconBtnA11y("btnAqExportMenu", "Export options");
  ensureIconBtnA11y("btnIExportMenu", "Export options");

  wireGlobalHeaderControls();
  wireProcurementSnapshotRefreshButton();
  wireTabs();
  wireTabKeyboard();
  applyResponsiveActionLabels();
  applyRowCards();
  wireRowKeyboardActivation();
  wireFilterTriggers();
  wireItemNameView();
  observeResponsiveActionLabels();
  wireStockItemPicker();
  wireAddPrLineItemSearch();
  wireAddIndentLineItemSearch();
  wireActionQueueControls();
  wireVendorBuylistControls();
  wireIndentControls();
  wireExcessControls();
  wirePrControls();
  wireHardDeleteControls();
  wireClearSelectedVendorModalControls();
  setTab(state.tab);
  updateExportButtonStates();
  refreshAllTabCounts();
  applyPermissionUi();
})();







