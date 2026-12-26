import { CLASS_DIMENSIONS, KYC_ROUTE, INCOMPLETE_KYC_ROUTE, KYC_TOOLS_ROUTE, isKycRoute, classificationArgs, changeClassification, collectBillPages, debtorError } from "./ei-debtor-contract.js?kyc=4";
import { classificationFields, swapFields } from "./ei-debtor-workspace.js?kyc=11";
import {
  emptyCapabilities, capabilitiesFromResponse, canLens, canSource, canEnterKyc, kycOnly, hasAnyAccess, landingTab, visibleTabIds, workspaceRights,
  capabilitySignature, lostRights, isPermissionDenied,
} from "./ei-capabilities.js?ei-r8=2";
import { supabase } from "./supabaseClient.js";
import { renderOperationalStock } from "./operational-stock.js?v=20261211-stock";
import { Platform } from "./platform.js";
import { mountModuleHome } from "./sasv-module-chrome.js";
import { iconHtml } from "./ui-icons.js";
import {
  PP_MODES, PP_DEFAULT_MODE, PP_RPC, PP_LOOKUP_RPC, PP_PAGE_SIZE, PP_PERIODS, PP_LEVELS, PP_SEARCH_MAX, PP_SEARCH_DEBOUNCE, ppRoute, ppHash, ppModeOf, ppPeriodRange, ppScopeError, ppScopeKey, ppArgs, ppLookupArgs, ppNoFilters, ppFilterArgs, ppFilterCount, ppIsScoped, ppSearchText, ppHierarchy, ppLevelOptions, ppCascade, ppLevelName, productLabel, skuLabel, packText, BOOK_SCOPE_REASONS, humanise, reconStatus, issueCodeLabel,
  evidenceLabel, measureLabel, PP_COVERAGE_LABELS, pipelineStateLabel, planStatusLabel, PLAN_STATUS_LABELS, coverageText, costReference, summaryModel, groupBatches, yieldText,
  skuRowModel, exceptionModel, exceptionReason, pipelineRow, pipelineTotals, exportState, ppExportCsv, alertDrill, ALERT_BASIS_LABELS,
} from "./ei-production-model.js?ei-prod=2";
import { ALERT_KINDS, ALERT_AREA_LENS, STATUS_TEXT, STATUS_GROUPS, REASON_GROUPS, alertsPresentation, alertAreaId, alertCounts, alertPeriods, applyPeriod, filterAlerts, alertAreas, alertDenominator, topAttention } from "./ei-alerts-model.js?ei-alerts=6";
import {
  LENSES,
  lensFromHash,
  hasValue,
  analyzeInventorySummary,
  inventoryCanonicalAvailable,
  sanitizeInventoryFilter,
  INVENTORY_CANONICAL_FILTERS,
  analyzeSalesSummary,
  financeBars,
  pipelineBars,
  monthlyTrend, facilityBars, subsetShare, alertSegments, fgStatusSegments, materialFgBars,
  mergeRows, listIsDone, exportLoadedScopeLine, recordCardModel, inlineBarPct,
  overviewNarrative,
  alertsViewModel,
  shouldResetPage,
  inventoryCoverage,
  classifyApiError,
  HISTORY_GROUPS,
  HISTORY_SORTS,
  isMonthGrouping,
  COVERAGE_LABELS,
  ELIGIBILITY_LABELS,
  ACTIVITY_LABELS,
  label as labelOf,
  pivotMonthGrid,
  buildPageCsv,
  HIERARCHY_LEVELS,
  emptyHierarchy,
  hierarchyOptions,
  reconcileHierarchy,
  hierarchyArgs,
  hierarchyActive,
  hierarchyLabels,
  exportScopeLine,
  refreshJobModel,
  refreshFreshnessModel,
  facilityModel,
  freshnessModel,
  FRESHNESS_GROUP_LABELS,
  activityParts,
  AGE_MAX_BOUNDS, ageLabels, parseAgeBounds, parseAgeInt,
  DEFAULT_SALES_VIEW, salesRoute, salesHash, salesViewList, SALES_FILTER_SUPPORT, salesFilterDisclosure,
  HISTORY_DIMENSIONS, HISTORY_LAYOUTS, layoutsFor, normalizeLayout, historyGroupArg,
  lineChartModel, formatAxisINR,
  TERRITORY_GROUPS, TERRITORY_PERIODS, PRODUCT_SORTS, territoryGroupKind, isClassGroup, CLASS_GROUPS, classPath, classLabelParts, CLASS_EXPORT_COLUMNS, ASSIGNED_KEYS, ASSIGNED_LABELS, emptyAssigned, assignedOptions, reconcileAssigned,
  territoryFilters, territoryArgs, ATTRIBUTION_STATUS_LABELS, ATTRIBUTION_STATUS_ORDER, COVERAGE_PCT_LABELS, RESIDUAL_LABELS, residualState, EXPORT_CAP, exportCompleteScopeLine,
  LB_PERIODS, LB_SIZES, LB_METRICS, lbMetric, isCompleteSet, isLimitExceeded, rankRows, QUADRANT_CELLS, QUADRANT_DEFAULTS, quadrantModel,
  STOCK_MODES, INV_FLAGS, inventoryRowFlags, inventoryRowStatus, inventoryTopShare, categoryShares, FG_COVER, fgRowStatus, locationCover, FG_LOCATIONS, fgLocationTotals, buildContextCsv, INV_EXPORT_COLUMNS, FG_EXPORT_COLUMNS, exportIsComplete,
  locationCoverIsNumeric, fgDataGaps, fgRowAvailability, fgReconciliation, inventorySourceDates, invExportColumns, verifyExportPages,
  INVENTORY_CATEGORY_LABELS,
  LENS_ICONS, PRD_MODES, PRD_GROUPS, PRD_CMP, PRD_SORTS, prdSortsFor, prdSortNeedsComplete, prdSortServer, prdCmpField, PRD_STATUS_LABELS, TERR_PERF, terrPerfKey, terrPerfCounts, PRD_STATUS_DIRECTION, prdStatus, prdCompleteStats, PRD_GROUP_CELLS, prdConcentration, prdRowGroup, FIN_DIRECTIONS, finBalanceDirection, finSignedValue, prdTopShare, prdRunningTotals, prdSortComplete,
  parseThreshold, territoryDrill, REVIEW_DEFAULTS, REVIEW_PERIOD, REVIEW_STATE_LABELS, salesReviewIndicators, reviewSummary, parseSalesParams, trendReview, seasonalityNote, comparisonSeries, niceScale, historyMonthRows, historyKpiStats, monthKeysBetween,
  fractionHtml, cellKind, columnAlign, columnSemantic,
  HEALTH_VIEWS, HEALTH_VIEW_IDS, COVERAGE_FILTERS, coverageCalendar, coverageFilter, refreshChronology, refreshStateChips, reconciliationModel, facilitySegments, ATTRIBUTION_KIND,
  EXC_CATEGORIES, EXC_CATEGORY_IDS, excRegisterFilters, excCategoryFromParams, DECLINE_SORTS, declineRegister, attributionModel, ATTRIBUTION_KIND_LABELS,
} from "./executive-intelligence-model.js?ei-r8=24";

const MODULE_ID = "executive-mis-dashboard";

let DATA_REFRESH_TIME = null;
let ACTIVE_INFO_BUTTON = null;
let ACTIVE_POPOVER = null;
let POPOVER_OPENED_BY_HOVER = false;
// The server's effective capability contract (ei_capabilities), read at sign-in, session restore, account switch, re-entry and on any
// denial. It is the only permission input: hiding lenses or controls is a convenience, and every server contract enforces its own
// authorisation, so a denied or unavailable response fails closed and denied data is never shown as zero.
let CAPS = emptyCapabilities();
let CAPS_STATE = "checking"; // checking | ok | denied | unavailable | error
let CAPS_USER = "";
let CAPS_READ_AT = 0;
// Periodic Reporting is a lens of its own, offered to people who can use at least two analytical lenses (it spans Finance, Sales and Production); the server RPCs remain the authority.
const can = (tabId) => (tabId === "periodic" ? visibleTabIds(CAPS).length >= 2 : canLens(CAPS, tabId));
const source = (section) => canSource(CAPS, section);
const rights = () => workspaceRights(CAPS);
let KYC_HASH = isKycRoute(window.location.hash) ? window.location.hash : "";
let ACTIVE_TAB = KYC_HASH ? "finance" : lensFromHash(window.location.hash);
let kycDialog;
let financeClassificationChanged = false;
let financeLookups;
let financeClass = { partition: "all" };
let stopBillMore;
const financeClassArgs = () => classificationArgs(financeClass);
const financeClassActive = () => Object.keys(financeClassArgs()).length > 0;
const financeGroupScope = () => financeClassActive() ? "receivables" : LISTS.finance.st.filter;

async function readDebtorRpc(name, args) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data;
}
let FINANCE_LAST_FOCUS = null;
// ONE shared live pipeline response (v_mis_batch_pipeline) feeds the three headline production count cards AND the
// Production lens. It is deliberately NOT a tab request key: a tab switch must never discard it. status: idle | loading | ok | error.
let LIVE_PIPELINE = { status: "idle", data: null, asOf: null, message: "" };
let LIVE_PIPELINE_INFLIGHT = null;
let LAST_SUMMARY_ROW = null;
// Canonical inventory summary for the Overview (same view and same analysis as the Materials Inventory lens).
let OVERVIEW_TREND = { status: "idle", data: null };
let OVERVIEW_CLASS = { status: "idle", data: null };
let OVERVIEW_INV = { status: "idle", data: null, asOf: null, message: "" };
// Executive-summary snapshot (mv_mis_executive_summary). status: idle | loading | ok | empty | error. Own latest-wins key.
let SUMMARY_STATE = { status: "idle", row: null, message: "" };
const LIVE_PIPELINE_REUSE_MS = 30000;

// ---------------------------------------------------------------------------
// Async request-state guards (MIS-C1).
// Every server query takes a token from beginRequest(key). Only the holder of
// the latest token for that key may touch state, DOM or the loading mask; an
// older completion is dropped. invalidateTabRequests() (tab switch / refresh)
// retires every in-flight tab query so none can repaint a different panel.
// ---------------------------------------------------------------------------
const REQUEST_SEQ = Object.create(null);
const TAB_REQUEST_KEYS = [
  "finance:summary",
  "finance:age-sum",
  "finance:class",
  "overview:class",
  "finance:page",
  "finance:modal",
  "sales:summary",
  "sales:page",
  "inventory:summary",
  "inventory:page",
  "inventory:an",
  "inventory:top",
  "fg:summary",
  "fg:page",
  "fg:an",
  ...PP_MODES.map((m) => `pp:${m.id}`),
  "pp:export",
  "overview:inventory",
  "sales:dims",
  "sales:cmp",
  "sales:hist",
  "sales:terr",
  "sales:sumt",
  "sales:lb",
  "sales:lt",
  "sales:sumh",
  "sales:sumrt",
  "sales:sumns",
  "sales:excs",
  "sales:attr",
  "sales:export",
  "sales:exc",
  "sales:cov",
  "sales:refresh",
  "sales:fac",
  "alerts",
];
let ACTIVE_TAB_FAILED = false;

function beginRequest(key) {
  REQUEST_SEQ[key] = (REQUEST_SEQ[key] || 0) + 1;
  return REQUEST_SEQ[key];
}

function isLatestRequest(key, token) {
  return REQUEST_SEQ[key] === token;
}

function invalidateTabRequests() {
  TAB_REQUEST_KEYS.forEach((key) => beginRequest(key));
  disposeAllMore();
}

// A rejected/thrown request must still settle into the error state rather
// than leaving the loading mask up forever.
async function settle(promise) {
  let result;
  try {
    result = await promise;
  } catch (e) {
    result = { data: null, error: e instanceof Error ? e : new Error(String(e)) };
  }
  if (result?.error) noteDenial(result.error);
  return result;
}

function errorMessage(error) {
  return (error && error.message) || "See console for details.";
}

// Re-render a toolbar after a page load, except while the user is typing in
// its search box: rebuilding it would steal focus and overwrite characters
// typed after the request was sent.
function renderToolbarUnlessTyping(searchInputId, renderFn) {
  if (document.activeElement?.id === searchInputId) return;
  // A keyboard user who just used a toolbar button keeps focus on it across the re-render.
  const activeId = document.activeElement?.tagName === "BUTTON" ? document.activeElement.id : "";
  renderFn();
  if (activeId && document.activeElement?.id !== activeId) document.getElementById(activeId)?.focus?.();
}

function renderTableState(prefix, { loading, error, loadingText, emptyText, errorText, retryKey }) {
  if (loading) {
    return `<div class="${prefix}-status" role="status">${escapeHtml(loadingText)}</div>`;
  }
  if (error) {
    return `<div class="${prefix}-status error" role="alert">${escapeHtml(errorText)} ${escapeHtml(error)}${
      retryKey
        ? ` <button type="button" class="mis-retry-btn" data-mis-retry="${escapeHtml(retryKey)}">Retry</button>`
        : ""
    }</div>`;
  }
  return `<div class="${prefix}-empty">${escapeHtml(emptyText)}</div>`;
}

const $ = (id) => document.getElementById(id);
const statusArea = $("statusArea");
const refreshBtn = $("refreshBtn");
const lastRefreshed = $("lastRefreshed");
const detailTabs = $("detailTabs");
const lensRail = $("lensRail");
const lensRailToggle = $("lensRailToggle");
const lensScrim = $("lensScrim");
const lensSheet = $("lensSheet");
const lensSheetList = $("lensSheetList");
const lensSelBtn = $("lensSelBtn");
const tabPanel = $("tabPanel");
const financeModalOverlay = $("financeModalOverlay");
const financeModalTitle = $("financeModalTitle");
const financeModalSubtitle = $("financeModalSubtitle");
const financeModalContent = $("financeModalContent");
const financeModalClose = $("financeModalClose");

function setStatus(message, type = "info") {
  if (!statusArea) return;
  statusArea.textContent = message;
  statusArea.className = `status ${type}`;
  statusArea.style.display = "block";
}

function clearStatus() {
  if (!statusArea) return;
  statusArea.textContent = "";
  statusArea.className = "status";
  statusArea.style.display = "none";
}

function formatCurrencyINR(value) {
  if (value == null || value === "") return "-";
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(n);
}

function formatNumberIN(value) {
  if (value == null || value === "") return "-";
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  return new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: 2,
  }).format(n);
}

function formatIntegerIN(value) {
  if (value == null || value === "") return "-";
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  return new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: 0,
  }).format(n);
}

function formatDateIN(value) {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(d);
}

function formatDateTimeIN(value) {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  const day = new Intl.DateTimeFormat("en-IN", { day: "2-digit" }).format(d);
  const month = new Intl.DateTimeFormat("en-IN", { month: "short" }).format(d);
  const year = new Intl.DateTimeFormat("en-IN", { year: "numeric" }).format(d);
  const time = new Intl.DateTimeFormat("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  })
    .format(d)
    .toUpperCase();
  return `${day}-${month}-${year} ${time}`;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function sourceText(value, label = "Source date") {
  return value ? `${label}: ${formatDateIN(value)}` : "";
}

function relativeTimeLabel(value) {
  if (!value) return "Not loaded";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "Data refreshed";
  const elapsedMin = Math.floor((Date.now() - d.getTime()) / 60000);
  if (elapsedMin < 1) return "Data refreshed";
  if (elapsedMin < 60) return `${elapsedMin}m ago`;
  const elapsedHr = Math.floor(elapsedMin / 60);
  if (elapsedHr < 24) return `${elapsedHr}h ago`;
  return `${Math.floor(elapsedHr / 24)}d ago`;
}

// ---- permission contract (ei_capabilities) ----------------------------------------------------------------------------
// One read of the server's effective capability contract. Entry, lenses, source sections and specialised rights all come from it;
// no second permission lookup exists. A failed or malformed read never opens the module.
let CAPS_INFLIGHT = null;
const ALL_REQUEST_KEYS = ["summary", "pipeline", "overview:trend", "overview:inventory"];
function retireAllRequests() {
  [...new Set([...TAB_REQUEST_KEYS, ...ALL_REQUEST_KEYS, ...Object.keys(REQUEST_SEQ)])].forEach((key) => beginRequest(key));
  LIVE_PIPELINE_INFLIGHT = null;
  disposeAllMore();
}

// Forget locally held data for rights that are gone ("all" on an account switch). In-flight work is invalidated first so a late
// response cannot repopulate a lens the account may no longer read.
function discardData(lost) {
  retireAllRequests();
  const all = lost === "all";
  const gone = (id) => all || lost.has(id) || lost.has("entry");
  const reset = (key, filter) => { const L = LISTS[key]; L.st = newListState(filter); L.sum = { status: "idle", data: null, error: "" }; };
  SUMMARY_STATE = { status: "idle", row: null, message: "" };
  LAST_SUMMARY_ROW = null;
  DATA_REFRESH_TIME = null;
  LIVE_PIPELINE = { status: "idle", data: null, asOf: null, message: "" };
  OVERVIEW_INV = { status: "idle", data: null, asOf: null, message: "" };
  OVERVIEW_TREND = { status: "idle", data: null };
  OVERVIEW_CLASS = { status: "idle", data: null };
  if (gone("finance") || gone("source:finance")) {
    reset("finance", "payables");
    financeClass = { partition: "all" };
    financeLookups = null;
    AGE.sum = { status: "idle", data: null, error: "", missing: false };
    CLS.on = false; CLS.st = { status: "idle", data: null, error: "" };
    AGE_DETAIL.clear();
    closeFinanceModal();
    if (AGE_DLG) closeAgeingDialog({ restoreFocus: false });
    if (AGE_BRK) closeAgeBreakdown({ restoreFocus: false });
  }
  if (gone("control:finance_export") && !all) $("financeExportStatus")?.replaceChildren();
  if (gone("inventory") || gone("source:materials")) { reset("inventory", "all"); XS.inventory = xsFresh().inventory; }
  if (gone("finished-goods") || gone("source:finished_goods")) { reset("fg", "all"); XS.fg = xsFresh().fg; }
  if (gone("sales") || gone("source:sales")) {
    reset("sales", null);
    SX.res = freshSalesResults();
    SX.tdims = null;
    SX.more = { hist: idleMore(), terr: idleMore(), exc: idleMore(), prow: idleMore() };
    SX.loadedAt = null;
    SX.productsStale = "all";
    SX.scroll = {};
  }
  if (gone("production") || gone("source:production")) PP = ppFresh();
  if (gone("alerts") || [...lost].length) { ALERTS = { status: "idle", data: null, message: "", asOf: null }; ALERTS_INFLIGHT = null; } // alert rows follow the underlying lens rights
  if (all || [...lost].some((id) => id.startsWith("specialized:") || id === "entry")) {
    financeLookups = null;
    if (kycDialog?.open) kycDialog.close();
  }
  closeAllFilterDrawers();
  closeKpiPopover();
  tabPanel?.replaceChildren();
}

async function readCapabilities() {
  const r = await settle(supabase.rpc("ei_capabilities"));
  return capabilitiesFromResponse(r.data, r.error);
}

// Refresh the capability contract and reconcile the screen with it. Sign-in, session restore, account switch, re-entry and any
// permission denial all come through here. Concurrent callers share one read. `initial` fails closed on any error; a later read that
// fails (offline, timeout) keeps what was granted rather than blanking the module, because the server enforces every request anyway.
function refreshCapabilities({ initial = false } = {}) {
  if (CAPS_INFLIGHT) return CAPS_INFLIGHT;
  CAPS_INFLIGHT = (async () => {
    try {
      const { data: { session } = {} } = await settle(supabase.auth.getSession());
      const userId = session?.user?.id || "";
      const result = userId ? await readCapabilities() : { status: "denied", caps: emptyCapabilities() };
      if (!initial && (result.status === "error" || result.status === "unavailable") && userId && userId === CAPS_USER) return { changed: false, status: result.status };
      const before = CAPS;
      const switched = !!CAPS_USER && userId !== CAPS_USER;
      const changed = switched || CAPS_STATE !== result.status || capabilitySignature(before) !== capabilitySignature(result.caps);
      if (changed && !initial) discardData(switched || result.status !== "ok" ? "all" : lostRights(before, result.caps));
      CAPS = result.caps;
      CAPS_STATE = result.status;
      CAPS_USER = userId;
      CAPS_READ_AT = Date.now();
      return { changed, status: result.status };
    } finally {
      CAPS_INFLIGHT = null;
    }
  })();
  return CAPS_INFLIGHT;
}

// Called whenever the contract changed after first load: show the denied screen, or land on a permitted lens and reload.
function reconcileAccess() {
  const body = document.body;
  body.classList.toggle("ei-kyc-only", kycOnly(CAPS));
  if (!hasAnyAccess(CAPS)) {
    body.classList.add("mis-denied");
    if (kycDialog?.open) kycDialog.close();
    setStatus(CAPS_STATE === "error" ? "Could not verify your access to this module. Please refresh the page or try again shortly." : "You do not have permission to view this module.", "error");
    renderDetailTabs();
    return false;
  }
  body.classList.remove("mis-denied");
  clearStatus();
  if (kycOnly(CAPS)) ACTIVE_TAB = "kyc";
  else if (ACTIVE_TAB === "kyc" || !can(ACTIVE_TAB)) ACTIVE_TAB = landingTab(CAPS, can(lensFromHash(window.location.hash)) ? lensFromHash(window.location.hash) : "overview");
  renderDetailTabs();
  updateFreshnessIndicator();
  return true;
}

// Entry point used after a change of rights: renders what is permitted and loads only that.
async function startAccessibleView() {
  if (!reconcileAccess()) return;
  if (can("overview") || (can("finance") && ACTIVE_TAB === "finance")) return loadExecutiveSummary();
  if (can("finance")) loadExecutiveSummary({ reloadLens: false });
  return loadActiveTab();
}

let CAPS_RECHECK = 0;
async function recheckAccess({ force = false } = {}) {
  if (CAPS_STATE === "checking") return;
  if (!force && Date.now() - CAPS_READ_AT < 20000) return;
  const { changed } = await refreshCapabilities();
  if (changed) await startAccessibleView();
}
// A permission refusal from a request: refetch the contract once (coalesced), invalidate in-flight work and drop data for lost rights.
function noteDenial(error) {
  if (!isPermissionDenied(error) || CAPS_STATE === "checking") return;
  const now = Date.now();
  if (now - CAPS_RECHECK < 5000) return;
  CAPS_RECHECK = now;
  recheckAccess({ force: true });
}

const FMT = {
  currency: (v) => formatCurrencyINR(v),
  integer: (v) => formatIntegerIN(v),
  date: (v) => formatDateIN(v),
};

// A missing figure is a word, never "0" or "-" that could be read as a value.
function orWord(value, formatter, word = "Unavailable") {
  return hasValue(value) ? formatter(value) : word;
}

// Executive-summary snapshot. Independent latest-wins key ("summary"); the active lens never waits for it.
async function loadExecutiveSummary({ reloadLens = true } = {}) {
  // Overview readers use the executive summary snapshot; a Finance-only reader gets the Finance position from its own guarded view.
  // Nobody else requests either, so no denied total is ever fetched or shown as zero.
  const overview = can("overview");
  if (!overview && !can("finance")) { if (reloadLens) loadActiveTab(); return; }
  const token = beginRequest("summary");
  try {
    if (refreshBtn) refreshBtn.disabled = true;
    closeKpiPopover();
    clearStatus();
    SUMMARY_STATE = { status: "loading", row: null, message: "" };
    updateFreshnessIndicator();
    // Refresh = one new live pipeline request (supersedes any older one) running beside the snapshot read.
    // A summary-only retry does not touch the pipeline.
    if (reloadLens) { loadLivePipeline({ force: true }); if (ACTIVE_TAB === "alerts" && can("alerts")) loadAlertsSource({ force: true }); if (ACTIVE_TAB === "overview") { loadOverviewInventory({ force: true }); loadOverviewTrend({ force: true }); loadOverviewClass({ force: true }); if (can("alerts")) loadAlertsSource({ force: true }); } }
    else loadLivePipeline();
    if (ACTIVE_TAB === "overview") renderOverview();
    else if (reloadLens) loadActiveTab();
    else renderSummaryConsumers();

    const { data: raw, error } = await settle(overview
      ? supabase.from("mv_mis_executive_summary").select("*").eq("mis_summary_id", 1).single()
      : supabase.from("v_mis_financial_position").select("*").single());
    if (!isLatestRequest("summary", token)) return;
    const data = raw && !overview
      ? { financial_position_date: raw.report_date, payables_sundry_creditors: raw.payables_sundry_creditors, receivables_sundry_debtors: raw.receivables_sundry_debtors, net_sundry_position: raw.net_sundry_position }
      : raw;

    if (error && error.code === "PGRST116") {
      SUMMARY_STATE = { status: "empty", row: null, message: "No MIS executive summary data is available." };
    } else if (error) {
      console.error("[MIS] executive summary load failed", error);
      SUMMARY_STATE = { status: "error", row: null, message: errorMessage(error) };
      if (ACTIVE_TAB === "overview") ACTIVE_TAB_FAILED = true;
    } else if (!data) {
      SUMMARY_STATE = { status: "empty", row: null, message: "No MIS executive summary data is available." };
    } else {
      LAST_SUMMARY_ROW = data;
      SUMMARY_STATE = { status: "ok", row: data, message: "" };
      DATA_REFRESH_TIME = data.mv_refreshed_at ? new Date(data.mv_refreshed_at) : null;
    }
    updateFreshnessIndicator();
    renderSummaryConsumers();
  } finally {
    if (refreshBtn) refreshBtn.disabled = false;
  }
}

// Canonical inventory summary for the Overview: own latest-wins key, reused for 30 s like the shared pipeline.
function loadOverviewInventory({ force = false } = {}) {
  if (!can("overview") || !source("materials")) return Promise.resolve();
  if (!force && OVERVIEW_INV.status === "ok" && OVERVIEW_INV.asOf && Date.now() - OVERVIEW_INV.asOf.getTime() < LIVE_PIPELINE_REUSE_MS) return Promise.resolve();
  const token = beginRequest("overview:inventory");
  OVERVIEW_INV = { status: "loading", data: null, asOf: null, message: "" };
  renderOverview();
  return (async () => {
    const { data, error } = await settle(supabase.from("v_mis_inventory_tab_summary").select("*").single());
    if (!isLatestRequest("overview:inventory", token)) return;
    OVERVIEW_INV = error || !data ? { status: "error", data: null, asOf: null, message: errorMessage(error) } : { status: "ok", data, asOf: new Date(), message: "" };
    renderOverview();
  })();
}

// Overview sales trend: ONE bounded call on the existing authorised history contract (12 months, group = month), reused from the same
// request each time the Overview opens inside the reuse window; drawn only when the whole month series arrives in that response.
// The 12-month, whole-business monthly history. Overview and Summary build it here, so identical requests share one cached answer.
function histMonthlyArgs(anchor = "") {
  return { p_months: 12, p_group: "month", p_sort: "key", p_limit: 50, p_offset: 0, ...(anchor ? { p_anchor: anchor } : {}) };
}
function loadOverviewTrend({ force = false } = {}) {
  if (!can("overview") || !source("sales")) return Promise.resolve();
  if (!force && (OVERVIEW_TREND.status === "ok" || OVERVIEW_TREND.status === "loading")) return Promise.resolve();
  const token = beginRequest("overview:trend");
  OVERVIEW_TREND = { status: "loading", data: null };
  return (async () => {
    const { data, error } = await sxCached("ei_sales_history", histMonthlyArgs(), { force });
    if (!isLatestRequest("overview:trend", token)) return;
    OVERVIEW_TREND = error || !data || typeof data !== "object" ? { status: "unavailable", data: null } : { status: "ok", data };
    if (ACTIVE_TAB === "overview") renderOverview();
  })();
}
function overviewTrendHtml() {
  if (OVERVIEW_TREND.status === "idle" || OVERVIEW_TREND.status === "loading") return `<div class="ei-bars-note" role="status">Loading monthly sales...</div>`;
  const t = OVERVIEW_TREND.status === "ok" ? monthlyTrend(OVERVIEW_TREND.data, { group: "month" }) : { reason: "unavailable" };
  const link = `<button type="button" class="ei-text-link ei-inline-link" data-lens-link="sales" data-focus-key="link-sales-trend">Sales Performance</button>`;
  if (!t.months) return `<div class="ei-bars-note">No monthly trend is drawn here (the full month series was not available). Matched periods and history are on ${link}.</div>`;
  return `${trendHtml(t, { compact: true, label: "Monthly sales, last 12 months", format: formatCurrencyINR, unit: "* partial month; gaps are not zero. Recorded sales.", asOf: `To ${formatDateIN(OVERVIEW_TREND.data.anchor)}` })}<div class="ei-bars-note">Matched periods and exports: ${link}.</div>`;
}

function renderSummaryConsumers() {
  if (ACTIVE_TAB === "overview") renderOverview();
  else if (ACTIVE_TAB === "finance") renderFinanceMetrics();
}

function livePipelineValue(field) {
  if (LIVE_PIPELINE.status === "ok" && LIVE_PIPELINE.data) return formatIntegerIN(LIVE_PIPELINE.data[field]);
  return LIVE_PIPELINE.status === "error" ? "Unavailable" : "Loading...";
}

function livePipelineSource() {
  if (LIVE_PIPELINE.status === "ok" && LIVE_PIPELINE.asOf) return `Live, loaded ${formatDateTimeIN(LIVE_PIPELINE.asOf)}`;
  return LIVE_PIPELINE.status === "error" ? "Live pipeline unavailable" : "Live pipeline loading";
}

// Repaint the Overview production group from the one live pipeline state object (the Production lens reads ei_production_performance instead).
function renderLivePipelineConsumers() {
  if (ACTIVE_TAB === "overview") renderOverview();
}

// Single reader of v_mis_batch_pipeline. Concurrent callers share one in-flight promise; `force` (refresh/retry) starts a new request
// that supersedes any older one; a late older response can never overwrite a newer one (own latest-wins key, tab-independent).
function loadLivePipeline({ force = false } = {}) {
  if (!source("production")) return Promise.resolve();
  if (!force) {
    if (LIVE_PIPELINE_INFLIGHT) return LIVE_PIPELINE_INFLIGHT;
    if (LIVE_PIPELINE.status === "ok" && LIVE_PIPELINE.asOf && Date.now() - LIVE_PIPELINE.asOf.getTime() < LIVE_PIPELINE_REUSE_MS) return Promise.resolve();
  }
  const token = beginRequest("pipeline");
  LIVE_PIPELINE = { status: "loading", data: null, asOf: null, message: "" }; updateFreshnessIndicator();
  renderLivePipelineConsumers();
  const run = (async () => {
    const { data, error } = await settle(
      // Explicit six-field projection of the cheap live pipeline view. The legacy
      // v_mis_production_tab_summary (position x pipeline) is not queried: it times out (57014).
      supabase.from("v_mis_batch_pipeline").select(PRODUCTION_COUNT_FIELDS.join(",")).single(),
    );
    if (!isLatestRequest("pipeline", token)) return;
    if (error || !data) {
      console.error("[MIS] Live pipeline load failed", error);
      LIVE_PIPELINE = { status: "error", data: null, asOf: null, message: errorMessage(error) }; updateFreshnessIndicator();
      if (ACTIVE_TAB === "production") ACTIVE_TAB_FAILED = true;
    } else {
      LIVE_PIPELINE = { status: "ok", data, asOf: new Date(), message: "" }; updateFreshnessIndicator();
    }
    renderLivePipelineConsumers();
  })();
  const tracked = run.finally(() => { if (LIVE_PIPELINE_INFLIGHT === tracked) LIVE_PIPELINE_INFLIGHT = null; });
  LIVE_PIPELINE_INFLIGHT = tracked;
  return tracked;
}

// ---------------------------------------------------------------------------
// Overview: management narrative, reporting context, grouped domain indicators and
// real same-unit comparisons. No targets, trends or month-on-month claims exist
// in the source, so none are drawn.
// ---------------------------------------------------------------------------
function indicatorCard(card, index) {
  const info = encodeURIComponent(
    JSON.stringify({ title: card.title, note: card.note, source: card.source, detail: card.detail }),
  );
  return `
    <article class="kpi-card ${card.state || ""}">
      <div class="kpi-title">${escapeHtml(card.title)}</div>
      <div class="kpi-value">${escapeHtml(card.value)}</div>
      ${card.basis ? `<div class="kpi-basis">${escapeHtml(card.basis)}</div>` : ""}
      ${card.bar ? `<div class="kpi-bar">${dbar(card.bar.pct, card.bar.note)}</div>` : ""}
      <button class="kpi-info-btn" type="button" aria-label="Show details for ${escapeHtml(card.title)}" aria-expanded="false" data-kpi-index="${index}" data-kpi-info="${info}" data-focus-key="kpi-${index}">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line>
        </svg>
      </button>
    </article>`;
}

// ---- R5 visual intelligence renderers: lightweight HTML/CSS, theme tokens only, text equivalent on every mark ----------------------
// A chart is titled, states its unit/basis (and as-of when known) and never relies on colour alone: every row carries its value as text.
function chartHead(title, asOf) {
  return title ? `<div class="ei-chart-head"><span class="ei-chart-title">${escapeHtml(title)}</span>${asOf ? `<span class="ei-asof">${escapeHtml(asOf)}</span>` : ""}</div>` : "";
}
// Inline data bar: the figure stays text beside it; the bar only adds relative size (never a second copy of the number).
const dbar = (pct, tip) => (pct === null || pct === undefined ? "" : `<span class="ei-dbar" role="img" aria-label="${escapeHtml(tip)}" title="${escapeHtml(tip)}"><span style="width:${pct}%"></span></span>`);
function barsHtml(series, { label, format, unit, title = "", asOf = "" }) {
  if (!series) return "";
  return `
    <figure class="ei-chart">
    ${chartHead(title || label, asOf)}
    <ul class="ei-bars" aria-label="${escapeHtml(label)}">
      ${series.rows
        .map((r) => {
          const text = r.pct === null ? r.missing || "Not available" : format(r.signed ?? r.value);
          return `<li class="ei-bar-row${r.pct === null ? " ei-bar-gap" : ""}" title="${escapeHtml(`${r.label}: ${text}`)}"><span class="ei-bar-label">${escapeHtml(r.label)}</span><span class="ei-bar-track" aria-hidden="true">${r.pct === null ? "" : `<span class="ei-bar-fill" style="width:${r.pct}%"></span>`}</span><span class="ei-bar-value">${escapeHtml(text)}</span></li>`;
        })
        .join("")}
    </ul>
    ${unit ? `<figcaption class="ei-bars-note">${escapeHtml(unit)}</figcaption>` : ""}
    </figure>`;
}

// A subset drawn inside its parent (e.g. overdue within work in process): visibly a part, never an additional stage.
function subsetHtml(share, { label, parent, part, unit }) {
  if (!share) return "";
  const text = `${formatIntegerIN(share.total)} ${parent}; ${formatIntegerIN(share.subset)} ${part} (${share.pct}%)`;
  return `<figure class="ei-chart">${chartHead(label)}
    <div class="ei-subset" role="img" aria-label="${escapeHtml(`${label}: ${text}`)}"><span class="ei-subset-track" aria-hidden="true"><span class="ei-subset-part" style="width:${share.pct}%"></span></span><span class="ei-subset-text">${escapeHtml(text)}</span></div>
    ${unit ? `<figcaption class="ei-bars-note">${escapeHtml(unit)}</figcaption>` : ""}</figure>`;
}

// Disjoint counts as one stacked bar with a text legend (counts, never colour only).
function segmentsHtml(series, { label, unit, noun = "items", cls = {} }) {
  if (!series) return "";
  const text = series.rows.map((r) => `${r.label} ${formatIntegerIN(r.value)}`).join(", ");
  return `<figure class="ei-chart">${chartHead(label)}
    <div class="ei-seg" role="img" aria-label="${escapeHtml(`${label}: ${text} of ${formatIntegerIN(series.total)} ${noun}`)}">${series.rows.filter((r) => r.value > 0).map((r) => `<span class="ei-seg-part ei-seg-${escapeHtml(cls[r.key] || "a")}" style="flex:${r.value} 1 0" title="${escapeHtml(`${r.label}: ${formatIntegerIN(r.value)}`)}"></span>`).join("")}</div>
    <ul class="ei-seg-legend">${series.rows.map((r) => `<li><span class="ei-seg-key ei-seg-${escapeHtml(cls[r.key] || "a")}" aria-hidden="true"></span>${escapeHtml(r.label)} <b>${escapeHtml(formatIntegerIN(r.value))}</b></li>`).join("")}</ul>
    ${unit ? `<figcaption class="ei-bars-note">${escapeHtml(unit)}</figcaption>` : ""}</figure>`;
}

// Complete chronological monthly columns. Missing months are labelled gaps, unavailable months are hollow, the anchor month is
// marked partial. Signed values are drawn from a shared zero line.
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthName = (k) => `${MONTH_SHORT[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}`;
const INSIGHT_ICONS = { finance: "calculator", sales: "chart", inventory: "package", production: "factory", alerts: "activity" };
// Finance glyph: the INR currency sign, drawn inline in the shared ui-icons stroke grammar (24 grid, 2px round strokes, currentColor).
// The shared icon registry is deliberately untouched; every other lens keeps its registry glyph.
const iconInr = (size = 18) => `<svg class="sasv-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 4h12"/><path d="M6 9h12"/><path d="M8.5 4a5 5 0 0 1 0 10H6l9.5 6"/></svg>`;
const lensIconHtml = (id, size = 18) => (id === "finance" ? iconInr(size) : iconHtml(LENS_ICONS[id] || "layout-grid", size));
// Uniform tile anatomy: lead (what), hero figure, caption (one line), meta (as-at). Parsed from the narrative sentence; every word stays
// available (title attribute carries the full sentence) and unrecognised sentences fall back to the generic split below.
function insightTile(text) {
  const cap1 = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const tile = (lead, fig, cap, meta) => `<span class="ei-insight-lead">${escapeHtml(lead)}</span> <strong class="ei-insight-figure">${escapeHtml(fig)}</strong> <span class="ei-insight-cap">${escapeHtml(cap)}</span> <span class="ei-insight-meta">${escapeHtml(meta)}</span>`;
  let m = /^Net sundry position is (-?₹[\d,]+(?:\.\d+)?): (.+?)(?: \(position (.+?)\))?\.$/.exec(text);
  if (m) return tile("Net sundry position", m[1], cap1(m[2]), m[3] ? "Position " + m[3] : "Current position");
  m = /^Month-to-date sales are (-?₹[\d,]+(?:\.\d+)?)(?: up to (.+?))?\.$/.exec(text);
  if (m) return tile("Month-to-date sales", m[1], "Month to date", m[2] ? "To " + m[2] : "Latest sales date");
  m = /^Stock on hand: materials (known value )?(-?₹[\d,]+(?:\.\d+)?)( \(not a certified total\))?(?:; finished goods (-?₹[\d,]+(?:\.\d+)?))?(?: \(report (.+?)\))?\.$/.exec(text);
  if (m) return tile(m[1] ? "Materials known value" : "Materials stock value", m[2], [m[3] ? "(not a certified total)" : "", m[4] ? "finished goods " + m[4] : ""].filter(Boolean).map((x, i) => (i ? x : cap1(x))).join(" · ") || "Materials only", m[5] ? "Report " + m[5] : "Current position");
  m = /^(\d[\d,]*) batch(?:es)? in Work in Process now(?:, (.+?))? \(live\)\.$/.exec(text);
  if (m) return tile("Batches in Work in Process", m[1], m[2] ? cap1(m[2]) : "None beyond the expected window", "Live");
  return insightHtml(text);
}
// Split a narrative sentence around its first key figure: lead-in, hero figure, remainder. Reading order and every word are unchanged.
function insightHtml(text) {
  const m = /(-?₹[\d,]+(?:\.\d+)?)|^(\d[\d,]*)(?= batch)/.exec(text);
  if (!m) return `<span class="ei-insight-rest">${escapeHtml(text)}</span>`;
  const fig = m[0], pre = text.slice(0, m.index).trim(), post = text.slice(m.index + fig.length);
  return `${pre ? `<span class="ei-insight-lead">${escapeHtml(pre)}</span> ` : ""}<strong class="ei-insight-figure">${escapeHtml(fig)}</strong> <span class="ei-insight-rest">${escapeHtml(post.replace(/^[s:;,]+/, ""))}</span>`;
}
const INSIGHT_LABELS = { finance: "Finance", sales: "Sales", inventory: "Stock", production: "Production", alerts: "Alerts" };
// Bold the money amounts and the leading count in an already-escaped sentence (presentation only; the words are unchanged).
const emphasiseFigures = (html) => html.replace(/(-?₹[\d,]+(?:\.\d+)?)/g, "<strong>$1</strong>").replace(/^(\d[\d,]*)(?= batch)/, "<strong>$1</strong>");
// Presentation helpers for the Overview cards. Pure formatting of figures the cards already hold.
function compositionHtml(parts, { title, fmt, unit }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  if (!(total > 0) || parts.length < 2) return "";
  const pct = (v) => Math.round((v / total) * 1000) / 10;
  const text = parts.map((p) => `${p.label} ${fmt(p.value)} (${pct(p.value)}%)`).join(", ");
  return `<figure class="ei-chart"${unit ? ` title="${escapeHtml(unit)}"` : ""}>${chartHead(title)}
    <div class="ei-seg" role="img" aria-label="${escapeHtml(title + ": " + text)}">${parts.filter((p) => p.value > 0).map((p) => `<span class="ei-seg-part ei-seg-${p.cls}" style="width:${pct(p.value)}%" title="${escapeHtml(p.label + ": " + fmt(p.value))}"></span>`).join("")}</div>
    <ul class="ei-seg-legend ei-seg-legend-rows">${parts.map((p) => `<li><span class="ei-seg-key ei-seg-${p.cls}" aria-hidden="true"></span> <span class="ei-seg-name">${escapeHtml(p.label)}</span> <b>${escapeHtml(fmt(p.value))}</b> <em>${pct(p.value)}%</em></li>`).join("")}</ul>
    ${unit ? `<figcaption class="ei-bars-note">${escapeHtml(unit)}</figcaption>` : ""}</figure>`;
}
function receivablesCoverHtml(row, note = "") {
  const rec = Math.abs(Number(row.receivables_sundry_debtors)), pay = Math.abs(Number(row.payables_sundry_creditors));
  if (!Number.isFinite(rec) || !Number.isFinite(pay) || !(pay > 0) || row.receivables_sundry_debtors === null || row.payables_sundry_creditors === null) return "";
  const cover = Math.round((rec / pay) * 1000) / 10;
  const w = Math.min(100, cover);
  const tip = `Receivables cover ${cover}% of payables`;
  return `<figure class="ei-chart">${chartHead("Receivables cover of payables")}
    <div class="ei-cover" role="img" aria-label="${escapeHtml(tip)}"><span class="ei-cover-track" aria-hidden="true"><span class="ei-cover-fill" style="width:${w}%"></span></span><b class="ei-cover-value">${cover}%</b></div>
    <figcaption class="ei-bars-note"${note ? ` title="Receivables as a share of payables; 100% is fully covered."` : ""}>${note || "Receivables as a share of payables; 100% is fully covered."}</figcaption></figure>`;
}
function overdueMeterHtml(share) {
  if (!share) return "";
  const tip = `${share.pct}% of work in process batches are beyond the expected window`;
  return `<figure class="ei-chart" title="Share of work in process beyond the expected production window (a subset of that stage).">${chartHead("Work in process running late")}
    <div class="ei-cover ei-cover-late" role="img" aria-label="${escapeHtml(tip)}"><span class="ei-cover-track" aria-hidden="true"><span class="ei-cover-fill" style="width:${Math.min(100, share.pct)}%"></span></span><b class="ei-cover-value">${share.pct}%</b></div>
    <figcaption class="ei-bars-note">Share of work in process beyond the expected window.</figcaption></figure>`;
}
// Smooth line (monotone cubic, Fritsch-Carlson): passes through every point and never overshoots, so a month is never drawn above its peak or below
// its low. Returns one cubic segment per pair of neighbouring points: [x0, y0, c1x, c1y, c2x, c2y, x1, y1].
function smoothSegments(pts) {
  const n = pts.length, dx = [], m = [], t = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) { dx[i] = pts[i + 1][0] - pts[i][0] || 1; m[i] = (pts[i + 1][1] - pts[i][1]) / dx[i]; }
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
    const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b;
    if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
  }
  return pts.slice(0, -1).map((p, i) => { const q = pts[i + 1], h = dx[i]; return [p[0], p[1], p[0] + h / 3, p[1] + (t[i] * h) / 3, q[0] - h / 3, q[1] - (t[i + 1] * h) / 3, q[0], q[1]]; });
}
const curveF = (v) => Number(v).toFixed(1);
const curveD = (c) => `M${curveF(c[0])} ${curveF(c[1])} C${curveF(c[2])} ${curveF(c[3])} ${curveF(c[4])} ${curveF(c[5])} ${curveF(c[6])} ${curveF(c[7])}`;
const curveAreaD = (pts, base) => `M${curveF(pts[0][0])} ${curveF(base)} L${curveF(pts[0][0])} ${curveF(pts[0][1])} ${smoothSegments(pts).map((c) => `C${curveF(c[2])} ${curveF(c[3])} ${curveF(c[4])} ${curveF(c[5])} ${curveF(c[6])} ${curveF(c[7])}`).join(" ")} L${curveF(pts[pts.length - 1][0])} ${curveF(base)} Z`;
let TREND_SEQ = 0;
function trendHtml(t, { label, format, unit, asOf = "", compact = false }) {
  if (!t || !t.months?.length) return "";
  // R8: the plot keeps its own aspect ratio (no stretching: points stay round, strokes stay constant), points sit on the month columns
  // below them, and the line carries a soft area, a labelled peak and the latest complete month. Every mark still has its text equivalent.
  const W = 600, H = compact ? 108 : 168, top = 12, bottom = H - 18, n = t.months.length;
  const range = t.hi - t.lo || 1;
  const x = (i) => ((i + 0.5) * W) / n;
  const y = (v) => top + ((t.hi - v) / range) * (bottom - top);
  const gid = "eiTrendFill" + ++TREND_SEQ;
  const points = t.months.map((m, i) => {
    const name = monthName(m.key) + (m.partial ? " (partial month, to the anchor date)" : "");
    const value = m.state === "ok" ? format(m.value) : m.state === "unavailable" ? "Unavailable" + (m.reported !== null ? "; source-reported " + format(m.reported) : "") : "No sales recorded for selected period";
    return { m, i, name, value, x: x(i), y: m.state === "ok" ? y(m.value) : null };
  });
  const valued = t.months.filter((m) => m.state === "ok");
  const complete = valued.filter((m) => !m.partial);
  const peak = valued.reduce((a, m) => (a === null || m.value > a.value ? m : a), null);
  const low = complete.reduce((a, m) => (a === null || m.value < a.value ? m : a), null);
  const latest = complete.length ? complete[complete.length - 1] : null;
  // Continuous runs of valued months: a gap breaks the line and the area (a missing month is never drawn as zero).
  const runs = [];
  let cur = [];
  for (const p of points) { if (p.y === null) { if (cur.length) runs.push(cur); cur = []; } else cur.push(p); }
  if (cur.length) runs.push(cur);
  const area = runs.filter((r) => r.length > 1).map((r) => `<path class="ei-line-area" d="${curveAreaD(r.map((p) => [p.x, p.y]), bottom)}" fill="url(#${gid})"/>`).join("");
  const segments = runs.filter((r) => r.length > 1).map((r) => smoothSegments(r.map((p) => [p.x, p.y])).map((c, i) => `<path class="ei-line-segment${r[i].m.partial || r[i + 1].m.partial ? " ei-line-partial" : ""}" d="${curveD(c)}"/>`).join("")).join("");
  const marks = points.map((p) => {
    const desc = escapeHtml(p.name + ": " + p.value);
    if (p.y === null) return `<text class="ei-line-gap" x="${p.x}" y="${bottom - 6}" text-anchor="middle" tabindex="0" role="img" aria-label="${desc}"><title>${desc}</title>${p.m.state === "missing" ? "–" : "n/a"}</text>`;
    const isPeak = peak && p.m.key === peak.key;
    return `<circle class="ei-line-point${p.m.partial ? " ei-line-point-partial" : ""}${isPeak ? " ei-line-point-peak" : ""}" cx="${p.x}" cy="${p.y}" r="${isPeak ? 6 : 4.5}" tabindex="0" role="img" aria-label="${desc}"><title>${desc}</title></circle>`;
  }).join("");
  const grid = [0, 1, 2, 3].map((k) => { const gy = top + (k * (bottom - top)) / 3; return `<line class="ei-line-grid" x1="0" x2="${W}" y1="${gy}" y2="${gy}"/>`; }).join("");
  const zero = t.lo < 0 && t.hi > 0 ? `<line class="ei-line-grid ei-line-zero" x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}"/>` : "";
  const labels = points.map((p) => `<li class="ei-col-label"><span>${escapeHtml(MONTH_SHORT[Number(p.m.key.slice(5, 7)) - 1])}${p.m.partial ? "*" : ""}</span></li>`).join("");
  const values = points.map((p) => `<li>${escapeHtml(p.name)}: ${escapeHtml(p.value)}</li>`).join("");
  const gaps = t.months.length - valued.length;
  const stat = (k, m) => (m ? `<li><span>${k} · ${escapeHtml(monthName(m.key))}</span><b>${escapeHtml(format(m.value))}</b></li>` : "");
  const summary = monthName(t.months[0].key) + " to " + monthName(t.months[t.months.length - 1].key) + (gaps ? " · " + gaps + " month(s) without a value (shown as gaps, not zero)" : "");
  return `<figure class="ei-chart ei-trend">${chartHead(label, asOf)}
    <svg class="ei-line-plot" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="group" aria-label="${escapeHtml(label)}">
      <defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--ei-trend, var(--mis-accent));stop-opacity:.22"/><stop offset="1" style="stop-color:var(--ei-trend, var(--mis-accent));stop-opacity:0"/></linearGradient></defs>
      ${grid}${zero}${area}${segments}${marks}
    </svg><ol class="ei-cols" aria-hidden="true">${labels}</ol>
    <ul class="ei-trend-stats">${stat("Latest", latest)}${stat("Peak", peak)}${stat("Lowest", low)}</ul>
    <div class="ei-trend-summary">${escapeHtml(summary)}</div>
    <details class="ei-trend-values"><summary>Monthly values</summary><ul>${values}</ul></details>
    ${unit ? `<figcaption class="ei-bars-note">${escapeHtml(unit)}</figcaption>` : ""}</figure>`;
}

// ---- infinite scroll plumbing ------------------------------------------------------------------------------------------------------
// One IntersectionObserver per scroll container, rooted at the actual scroll container (the table wrap). A failed chunk disarms the
// observer and shows Retry for that same chunk; without IntersectionObserver a keyboard-accessible Load more button is shown instead.
const MORE_OBS = new Map();
function disposeMore(key) { MORE_OBS.get(key)?.disconnect(); MORE_OBS.set(key, null); }
function disposeAllMore() { MORE_OBS.forEach((o) => o?.disconnect()); MORE_OBS.clear(); }
function moreHtml(key, { loading, error, done }) {
  if (done) return "";
  const noObserver = typeof IntersectionObserver !== "function";
  const inner = error
    ? `<span>Could not load more. ${escapeHtml(error)}</span> <button type="button" class="mis-retry-btn" data-more-retry="${key}">Retry</button>`
    : loading ? `<span class="table-loading-spinner" aria-hidden="true"></span> Loading more...`
    : noObserver ? `<button type="button" class="mis-retry-btn" data-more-retry="${key}">Load more</button>` : "";
  return `<div class="ei-more${error ? " error" : ""}" data-more="${key}" role="status">${inner}</div>`;
}
function armMore(root, key, load, scrollerOverride) {
  disposeMore(key);
  const sentinel = root?.querySelector(`[data-more="${key}"]`);
  if (!sentinel || sentinel.classList.contains("error") || typeof IntersectionObserver !== "function") return;
  // The scroll root is the list wrap where it scrolls (desktop) and the tab panel where the panel is the single scroller (phones).
  const oy = getComputedStyle(root).overflowY;
  const scroller = scrollerOverride || (oy === "auto" || oy === "scroll" ? root : root.closest("#tabPanel") || root);
  const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) load(); }, { root: scroller, rootMargin: "160px", threshold: 0 });
  io.observe(sentinel);
  MORE_OBS.set(key, io);
}
window.addEventListener("pagehide", disposeAllMore);

// ---- compact record cards + in-page detail dialog -------------------------------------------------------------------------------
// At phone width (<= 640px, the module's phone breakpoint) an ordinary record table is REPLACED (never duplicated) by compact cards:
// title, secondary identity, one primary measure, a few key values and a critical status only. Every field of the record stays reachable
// in a detail dialog built from the same rendered cells (no new request, no information loss). The desktop table is unchanged and the
// month grid stays a contained scrolling matrix. Finance parties keep their existing bill drilldown.
const CARD_META = {
  finance: { title: "Party", sub: ["Group"], measure: "Outstanding", chips: ["Bills", "Signed Balance"] },
  "finance-age": { title: "Party", sub: ["Group"], measure: "Outstanding", chips: ["Bills", "Oldest (days)"] },
  inventory: { title: "Item", sub: ["Category"], measure: "Stock value", chips: ["Quantity", "Average rate"], status: "Status" },
  fg: { title: "Item", sub: ["Pack"], measure: "Stock Value", chips: ["Stock", "MOS"], status: "Status" },
  "Finished goods distribution": { title: "Item", sub: ["Pack"], measure: "Stock Value", chips: ["IK", "KKD", "OK", "Overall"] },
  "Largest materials by value": { title: "Item", measure: "Stock value", chips: ["Share", "Cumulative"] },
  sales: { title: "Product", measure: "MTD billed sales", chips: ["SKUs", "MTD billed units"] },
  "Period comparison": { title: "Period", sub: ["Dates"], measure: "Sales value", chips: ["Net billed packages"], status: "Coverage" },
  "Trailing window totals": { title: "Window", measure: "Sales value", chips: ["Months observed", "Average per month"] },
  "Sales history": { title: 0, sub: ["Month"], measure: "Sales value", chips: ["Net billed packages"], status: "Coverage" },
  "Sales by month": { title: 0, measure: "Sales value", chips: ["vs previous month", "Net billed packages"], status: "Coverage" },
  "Products sales": { title: 0, measure: "Sales value", chips: ["Billed packages"] },
  "Products growth": { title: 0, measure: "Sales value", chips: ["Change", "Growth"], status: "Status" },
  "Products portfolio": { title: 0, measure: "Sales value", chips: ["Share of sales", "Cumulative share"], status: "Group" },
  "Territory ranking": { title: 0, measure: "Sales value", chips: ["Share of sales", "Growth"], status: "Performance" },
  "Matched periods": { title: "Period", measure: "Sales value", chips: ["Billed packages"] },
  "Contribution by selling region": { title: "Selling region", measure: "Sales value", chips: ["Share of sales"] },
  "Attribution exceptions": { title: "Partition", measure: "Sales value", chips: ["Share of sales"] },
  "Attribution partitions": { title: "Partition", measure: "Sales value", chips: ["Customer entries"] },
  "Sales exceptions": { title: "Product", sub: ["Pack", "SKU"], measure: "Net billed packages", chips: ["Eligibility now"], status: "Activity this month" },
  "Net returns register": { title: "Product", sub: ["Pack", "SKU"], measure: "Net billed packages", chips: ["Eligibility now"], status: "Activity this month" },
  "No recorded sales register": { title: "Product", sub: ["Pack", "SKU"], chips: ["Eligibility now", "Master status"] },
  "Material decline register": { title: "Product", measure: "Change", chips: ["Decline", "Sales this month", "Year-ago sales"] },
  "Daily coverage": { title: "Date", measure: "Mapped rows", chips: ["Raw rows", "Missing amounts"], status: "State" },
  "Facility sales by classification scope": { title: "Scope", measure: "Billed value", chips: ["Rows"] },
  "Management alerts": { title: "Check", sub: ["Business area"], measure: "Findings", status: "Status" },
  "Business alerts": { title: "Check", sub: ["Business area"], measure: "Findings", status: "Status" },
  "Data integrity": { title: "Check", sub: ["Business area"], measure: "Findings", status: "Status" },
  "Other checks": { title: "Check", sub: ["Business area"], measure: "Findings", status: "Status" },
  "Production batches": { title: "Product", sub: ["Batch"], measure: "Recorded output", chips: ["Yield efficiency", "Reference value"], status: "Evidence" },
  "Filling and packing records": { title: "Product", sub: ["Date", "Batch"], measure: "Packs", chips: ["Operation"], status: "Evidence" },
  "Production pipeline": { title: "Product", sub: ["Batch"], measure: "Bulk value", chips: ["Stage"] },
  "Production exceptions": { title: "Product", sub: ["Date", "Batch"], measure: "Quantity", chips: ["Record"], status: "Reason" },
};
const phoneMQ = window.matchMedia ? window.matchMedia("(max-width: 640px)") : null;
const isPhoneCards = () => !!phoneMQ?.matches;
function cardMetaFor(t) {
  if (t.classList.contains("ei-grid")) return null; // genuine matrix
  if (t.classList.contains("finance-table")) return t.closest("#financePartyTableWrap") ? (t.classList.contains("finance-age-table") ? CARD_META["finance-age"] : CARD_META.finance) : null;
  if (t.classList.contains("inventory-table")) return CARD_META.inventory;
  if (t.classList.contains("fg-table")) return t.getAttribute("aria-label") === "Finished goods distribution" ? CARD_META["Finished goods distribution"] : CARD_META.fg;
  if (t.classList.contains("sales-table")) return CARD_META.sales;
  return CARD_META[t.getAttribute("aria-label")] || null;
}
const flat = (t) => t.replace(/\s+/g, " ").trim();
const cardText = (td) => { const c = td.cloneNode(true); c.querySelectorAll(".ei-cell-sub, [data-card-skip]").forEach((e) => e.remove()); return flat(c.textContent); }; // the cell's own value; its small note stays in the detail view
const cardNote = (td) => flat(Array.from(td.querySelectorAll(".ei-cell-sub")).map((e) => e.textContent).join(" "));
function cardHtml(m, i, kycAlert) {
  const chips = m.chips.filter((c) => c.value).map((c) => `<span class="ei-rc-chip"><i>${escapeHtml(c.label)}</i> ${c.ic ? `<span class="ei-rc-ic${c.icc ? ` prd-st-${c.icc}` : ""}">${c.ic}</span>` : ""}${escapeHtml(c.value)}</span>`).join("");
  const tone = (m.dirHtml.match(/fin-dir-(pay|receive|reverse)/) || [])[1] || PRD_STATUS_DIRECTION[m.statusKey] || "";
  return `<li class="ei-rc${tone ? ` ei-rc-t-${tone}` : ""}"><button type="button" class="ei-rc-btn" data-rc="${i}" ${kycAlert ? 'aria-haspopup="dialog" aria-label="Open unclassified Debtor KYC"' : `aria-haspopup="dialog" aria-label="${escapeHtml(`Details for ${m.title}`)}"`}>
    <span class="ei-rc-top"><span class="ei-rc-title">${escapeHtml(m.title)}</span>${m.measure ? `<span class="ei-rc-measure"><b>${escapeHtml(m.measure.value)}</b>${m.dirHtml || `<i class="ei-rc-cap">${escapeHtml(m.measure.label)}</i>`}</span>` : ""}<span class="ei-rc-go" aria-hidden="true">&rsaquo;</span></span>
    ${m.dirHtml && !m.measure ? `<span class="ei-rc-dir">${m.dirHtml}</span>` : ""}
    ${m.sub.length ? `<span class="ei-rc-sub">${escapeHtml(m.sub.join(" · "))}</span>` : ""}
    ${chips || m.status ? `<span class="ei-rc-meta">${chips}${m.status ? `<span class="ei-rc-status${m.statusKey && PRD_STATUS_DIRECTION[m.statusKey] ? ` prd-st-${PRD_STATUS_DIRECTION[m.statusKey]}` : ""}">${prdDirIcon(m.statusKey, 12)}${escapeHtml(m.status)}</span>` : ""}</span>` : ""}</button></li>`;
}
function cardifyTable(t) {
  if (!isPhoneCards() || !t.isConnected) return;
  const meta = cardMetaFor(t);
  const head = t.tHead?.rows[0];
  if (!meta || !head) return;
  const keep = Array.from(head.cells).map((c) => !c.classList.contains("ei-det-cell")); // a row's own Details button is replaced by the card itself
  const labels = Array.from(head.cells).filter((c, i) => keep[i]).map((c) => c.textContent.trim());
  const rows = Array.from(t.tBodies[0]?.rows || []);
  if (!rows.length || rows.some((r) => r.cells.length !== keep.length)) return; // placeholder rows stay as they are
  const recs = rows.map((tr) => ({ xrow: tr.getAttribute("data-x-i") ?? tr.getAttribute("data-x-top") ?? "", xkind: tr.hasAttribute("data-x-top") ? "top" : "row", party: tr.getAttribute("data-party-index"), kycAlert: !!tr.querySelector('[data-route="unclassified"]'), alk: tr.getAttribute("data-alert") || "", pp: tr.getAttribute("data-pp-i"), act: tr.getAttribute("data-sx-act") || "", cells: Array.from(tr.cells).filter((td, i) => keep[i]).map((td) => ({ text: cardText(td), note: cardNote(td), html: td.innerHTML, sk: td.getAttribute("data-prd-status") || "", dir: td.querySelector("[data-fin-dir]")?.outerHTML || "", ic: td.querySelector("svg.prd-dir")?.outerHTML || "", icc: (td.querySelector("svg.prd-dir")?.closest(".prd-st")?.className.match(/prd-st-(up|down|flat)/) || [])[1] || "" })) }));
  const models = recs.map((r) => {
    const m = recordCardModel(labels, r.cells.map((c) => c.text), meta);
    const tn = r.cells[labels.indexOf(typeof meta.title === "number" ? labels[meta.title] : meta.title)]?.note;
    m.statusKey = r.cells.find((c) => c.sk)?.sk || "";
    m.dirHtml = r.cells.find((c) => c.dir)?.dir || "";
    for (const ch of m.chips) { const c = r.cells[labels.indexOf(ch.label)]; if (c && c.ic) { ch.ic = c.ic; ch.icc = c.icc; } } // direction marks survive table-to-card conversion
    if (tn) m.sub.push(tn); // e.g. an item's classification stays visible under its name
    return m;
  });
  const list = document.createElement("ul");
  list.className = "ei-rc-list";
  list.setAttribute("aria-label", t.getAttribute("aria-label") || meta.title || "Records");
  list.innerHTML = models.map((model, index) => cardHtml(model, index, recs[index].kycAlert)).join("");
  if (meta.measure && !models.some((x) => x.dirHtml)) list.setAttribute("data-measure", `Amounts show ${meta.measure.toLowerCase()}`);
  list.__rc = { labels, recs, models };
  t.replaceWith(list);
}
const CARD_TABLES = ".finance-table, .sales-table, .inventory-table, .fg-table, .ei-table";
function applyRecordCards(root = document) { if (isPhoneCards()) root.querySelectorAll(CARD_TABLES).forEach(cardifyTable); }
if (typeof MutationObserver === "function") {
  let queued = false;
  new MutationObserver((muts) => {
    if (queued || !isPhoneCards() || !muts.some((m) => m.addedNodes.length)) return;
    queued = true;
    queueMicrotask(() => { queued = false; applyRecordCards(); });
  }).observe(document.body, { childList: true, subtree: true });
}

// ---- display-only presentation pass: column alignment convention and a smaller fractional part --------------------------------------------
// Runs over the rendered DOM only. It never touches data, sorting, requests or exports (CSV is built from the rows, not from this markup):
//   names, descriptions, classifications  -> left;   money, quantities, percentages, ratios -> right (tabular figures, no wrapping)
//   dates and compact status badges       -> centre;  action buttons and compact icon columns -> centre; headers follow their column.
// A column is classified from the explicit `num` class the renderers already set, otherwise from the content of its cells (`columnAlign`).
// The fractional part of a figure (the ".50" of "₹1,24,560.50") is wrapped in `.ei-frac` and drawn at 80% of the integer part.
const EI_TABLES = "table.ei-table, table.finance-table, table.inventory-table, table.fg-table, table.sales-table";
const EI_FIGURES = ".ei-metric-value, .sd-hero-v, .sd-stat-v:not(:has(.sd-top, .prd-kname)), .kpi-value, .prd-kdelta, .prd-cmp b, .prd-li-fig, .sx-lb-fig b";
function eiFractionIn(el) {
  if (!el) return;
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement?.closest(".ei-frac, button, script, style") ? NodeFilter.FILTER_REJECT : /\d\.\d/.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
  const hits = [];
  while (w.nextNode()) hits.push(w.currentNode);
  hits.forEach((n) => { const t = document.createElement("template"); t.innerHTML = fractionHtml(escapeHtml(n.nodeValue)); n.replaceWith(t.content); });
}
function eiPresentTable(t) {
  const head = t.tHead?.rows[0];
  const body = t.tBodies[0];
  if (!head || !body) return;
  const n = head.cells.length;
  const rows = Array.from(body.rows).filter((r) => r.cells.length === n); // headers are classified even when no data row is present (empty, filtered-out or unavailable)
  const sample = rows.slice(0, 40);
  Array.from(head.cells).forEach((th, i) => {
    const cells = sample.map((r) => r.cells[i]);
    const label = flat(th.textContent);
    // 1 renderer-declared (class on the header or on the column's cells), 2 header semantics, 3 structure (actions, badges, leading name column), 4 content fallback
    const explicit = th.classList.contains("num") || cells.some((c) => c.classList.contains("num"));
    const semantic = columnSemantic(label);
    const actionCol = (!label || th.classList.contains("ei-det-cell")) && cells.every((c) => c.querySelector("button, a"));
    const badgeCol = cells.length > 0 && cells.some((c) => c.querySelector(".ei-badge")) && cells.every((c) => !c.textContent.trim() || (c.querySelector(".ei-badge") && flat(c.textContent).length <= 16));
    let kind;
    if (actionCol) kind = "ctr";
    else if (explicit) kind = "num";
    else if (semantic) kind = semantic;
    else if (badgeCol) kind = "ctr";
    else if (i === 0) kind = "text";
    else kind = columnAlign(cells.map((c) => cellKind(c.textContent)));
    if (kind === "date") kind = "ctr";
    const cls = kind === "num" ? "col-num" : kind === "ctr" ? "col-ctr" : "";
    [th, ...rows.map((r) => r.cells[i])].forEach((c) => { if (c.dataset.ca === cls) return; c.classList.remove("col-num", "col-ctr"); if (cls) c.classList.add(cls); c.dataset.ca = cls; });
    if (cls === "col-num") rows.forEach((r) => { const c = r.cells[i]; if (!c.dataset.nf) { eiFractionIn(c); c.dataset.nf = "1"; } });
  });
}
function eiPresent(root = document) {
  root.querySelectorAll(EI_TABLES).forEach(eiPresentTable);
  root.querySelectorAll(EI_FIGURES).forEach((e) => { if (!e.dataset.nf) { eiFractionIn(e); e.dataset.nf = "1"; } });
}
if (typeof MutationObserver === "function") {
  let queued = false;
  new MutationObserver((muts) => {
    if (queued || !muts.some((m) => m.addedNodes.length)) return;
    queued = true;
    queueMicrotask(() => { queued = false; eiPresent(); });
  }).observe(document.body, { childList: true, subtree: true });
}

let REC_OPEN = null; // { overlay, trigger, list, index }
function recOverlay() {
  let o = document.getElementById("eiRecOverlay");
  if (o) return o;
  o = document.createElement("div");
  o.id = "eiRecOverlay";
  o.className = "ei-rec-overlay";
  o.hidden = true;
  o.innerHTML = `<div class="ei-rec-dialog" role="dialog" aria-modal="true" aria-labelledby="eiRecTitle"><header class="ei-rec-head"><h3 id="eiRecTitle" class="ei-rec-title"></h3><button type="button" class="ei-drawer-close" data-rec-close aria-label="Close details">${iconHtml("close", 16)}</button></header><dl id="eiRecBody" class="ei-rec-body"></dl><div id="eiRecHost" class="prd-modal-host" hidden></div></div>`;
  document.body.appendChild(o);
  return o;
}
// The shared in-page dialog also hosts Products' own panels (row details with actions, company totals, insights): one host element, emptied on every open and close.
function recHostReset(overlay) {
  const host = overlay.querySelector("#eiRecHost");
  host.hidden = true; host.innerHTML = "";
  overlay.querySelector("#eiRecBody").hidden = false;
  overlay.querySelector(".ei-rec-dialog").classList.remove("is-wide", "prd-dlg");
  SX.prd.modal = "";
}
function openPanelDialog({ title, trigger, wide = false, rows = null, hostHtml = "" }) {
  const overlay = recOverlay();
  if (REC_OPEN) closeRecordDetails({ restoreFocus: false });
  recHostReset(overlay);
  overlay.querySelector("#eiRecTitle").textContent = title;
  const dl = overlay.querySelector("#eiRecBody");
  dl.innerHTML = rows ? rows.map(([k, v]) => `<div class="ei-rec-row"><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`).join("") : "";
  dl.hidden = !rows;
  const host = overlay.querySelector("#eiRecHost");
  host.innerHTML = hostHtml; host.hidden = !hostHtml;
  overlay.querySelector(".ei-rec-dialog").classList.toggle("is-wide", wide);
  overlay.querySelector(".ei-rec-dialog").classList.add("prd-dlg");
  overlay.hidden = false;
  document.body.classList.add("ei-sheet-open");
  REC_OPEN = { overlay, trigger, list: null, index: -1, pushed: false };
  try { history.pushState({ eiRec: 1 }, ""); REC_OPEN.pushed = true; } catch { /* history unavailable */ }
  overlay.querySelector("[data-rec-close]").focus();
}
function openRecordDetails(btn) {
  const list = btn.closest(".ei-rc-list");
  const i = Number(btn.getAttribute("data-rc"));
  const rc = list?.__rc;
  if (!rc || !rc.recs[i]) return;
  if (rc.recs[i].alk) { openAlertDetail(rc.recs[i].alk, btn); return; }
  if (rc.recs[i].kycAlert) { openDebtorKyc(INCOMPLETE_KYC_ROUTE, btn); return; }
  if (rc.recs[i].pp != null && rc.recs[i].pp !== "") { ppOpenDetail(Number(rc.recs[i].pp), btn); return; }
  if (rc.recs[i].xrow !== "" && rc.recs[i].xrow != null) {
    const lens = list.closest("[data-x-lens]")?.getAttribute("data-x-lens") || ACTIVE_STOCK();
    openStockDetail(lens, rc.recs[i].xkind === "top" ? XS_TOP_ROWS[Number(rc.recs[i].xrow)] : LISTS[lens].st.rows[Number(rc.recs[i].xrow)], btn);
    return;
  }
  if (rc.recs[i].party != null && list.closest("#financePartyTableWrap")) { const row = LISTS.finance.st.rows[Number(rc.recs[i].party)]; if (row) openFinancePartyDetails(row); return; }
  const overlay = recOverlay();
  const m = rc.models[i];
  recHostReset(overlay);
  overlay.querySelector("#eiRecTitle").textContent = m.title;
  overlay.querySelector("#eiRecBody").innerHTML = rc.recs[i].cells.map((c, k) => `<div class="ei-rec-row"><dt>${escapeHtml(rc.labels[k] || "")}</dt><dd>${c.html}</dd></div>`).join("");
  { const host = overlay.querySelector("#eiRecHost"); const g = goHtml(actsOf({ getAttribute: () => rc.recs[i].act })); host.innerHTML = g; host.hidden = !g; }
  overlay.hidden = false;
  document.body.classList.add("ei-sheet-open");
  REC_OPEN = { overlay, trigger: btn, list, index: i, pushed: false };
  try { history.pushState({ eiRec: 1 }, ""); REC_OPEN.pushed = true; } catch { /* history unavailable */ }
  overlay.querySelector("[data-rec-close]").focus();
}
function closeRecordDetails({ restoreFocus = true, fromPop = false } = {}) {
  if (!REC_OPEN) return;
  const { overlay, trigger, pushed } = REC_OPEN;
  const list = REC_OPEN.list, index = REC_OPEN.index;
  REC_OPEN = null;
  overlay.hidden = true;
  recHostReset(overlay);
  if (!document.querySelector(".ei-drawer.open")) document.body.classList.remove("ei-sheet-open");
  if (pushed && !fromPop) { try { history.back(); } catch { /* ignore */ } }
  if (restoreFocus) (trigger?.isConnected ? trigger : document.querySelector(`.ei-rc-btn[data-rc="${index}"]`))?.focus?.({ preventScroll: true });
  void list;
}
document.addEventListener("click", (ev) => {
  const t = ev.target;
  const card = t.closest?.(".ei-rc-btn");
  if (card) { openRecordDetails(card); return; }
  if (!REC_OPEN) return;
  if (t.closest("[data-rec-close]") || t === REC_OPEN.overlay) { closeRecordDetails(); return; }
  if (t.closest("#eiRecOverlay [data-hist-drill]")) { handleSalesClick(ev); closeRecordDetails({ restoreFocus: false }); }
  const alertGoBtn = t.closest("#eiRecOverlay [data-alert-go]");
  if (alertGoBtn) { const key = alertGoBtn.getAttribute("data-alert-go"); closeRecordDetails({ restoreFocus: false, fromPop: true }); alertGo(key); } // fromPop: no history.back(), which would race the navigation that alertGo starts
});
document.addEventListener("keydown", (ev) => {
  if (!REC_OPEN) return;
  if (ev.key === "Escape") { ev.stopImmediatePropagation(); closeRecordDetails(); }
  else if (ev.key === "Tab") trapTab(REC_OPEN.overlay.querySelector(".ei-rec-dialog"), ev);
}, true);
window.addEventListener("popstate", () => { if (REC_OPEN) closeRecordDetails({ fromPop: true }); });
document.addEventListener("click", (ev) => {
  const r = ev.target.closest?.("[data-more-retry]");
  if (!r) return;
  const key = r.getAttribute("data-more-retry");
  if (key === "pp") ppLoad(PP.mode, { more: true });
  else if (LISTS[key]) loadList(key, { append: true, retry: true });
  else sxLoadMore(key, { retry: true });
});

// Breakpoint crossing: records are re-rendered by their own renderers from the state already held (no request).
function rerenderRecords() {
  closeRecordDetails({ restoreFocus: false });
  const list = { finance: "finance", inventory: "inventory", "finished-goods": "fg" }[ACTIVE_TAB] || "";
  if (ACTIVE_TAB === "sales" && SX.view === "products") renderPrd("all");
  else if (ACTIVE_TAB === "sales" && SX.view === "territory") renderTerr("all");
  else if (ACTIVE_TAB === "sales" && SX.view === "exceptions") renderExc("all");
  else if (ACTIVE_TAB === "sales" && SX.view === "health") renderHealth("all");
  else if (list && LISTS[list].st.rows.length) renderListTable(list);
  else if (ACTIVE_TAB === "sales") sxSlotsFor(SX.view).forEach((sl) => SX_RENDER[sl] && renderSalesResults(sl));
  else if (ACTIVE_TAB === "production") ppRenderView();
  else if (ACTIVE_TAB === "alerts") renderAlertsLens();
}
phoneMQ?.addEventListener?.("change", rerenderRecords);

function overviewGroup({ id, title, lens, lensLabel, asOf, cards, extra = "", viz = "" }) {
  return `
    <section class="ei-group" data-domain="${id}" aria-labelledby="eiGroup-${id}">
      <header class="ei-group-head">
        <h3 class="ei-group-title" id="eiGroup-${id}">${escapeHtml(title)}</h3>
        ${asOf ? `<span class="ei-asof">${escapeHtml(asOf)}</span>` : ""}
        ${can(lens) ? `<button type="button" class="ei-link" data-lens-link="${lens}" data-focus-key="link-${lens}" aria-label="Open ${escapeHtml(lensLabel)}">${escapeHtml(lensLabel)}<span aria-hidden="true"> &rsaquo;</span></button>` : ""}
      </header>
      <div class="ei-indicators">${cards}</div>
      <div class="ei-viz">${viz}</div>
      ${extra}
    </section>`;
}

function buildOverviewCards(row) {
  const st = SUMMARY_STATE.status;
  const snap = (v, fmt) => (st === "loading" || st === "idle" ? "Loading..." : st === "ok" ? orWord(v, fmt) : "Unavailable");
  const r = row || {};
  const financialDate = sourceText(r.financial_position_date, "Financial position");
  const salesDate = sourceText(r.sales_position_date, "Sales position");
  const inventoryDate = sourceText(r.report_generated_date, "Report generated");
  const productionDate = sourceText(r.production_report_month_start, "Production month");
  const invA = OVERVIEW_INV.status === "ok" ? analyzeInventorySummary(OVERVIEW_INV.data) : null;
  const invCov = invA?.state === "ok" ? inventoryCoverage(invA, FMT) : null;
  const invValue = OVERVIEW_INV.status === "loading" || OVERVIEW_INV.status === "idle" ? "Loading..." : invA?.state === "ok" ? orWord(invA.knownValue, formatCurrencyINR) : "Unavailable";
  const invBasis = invCov ? (invCov.certified ? "Current position" : "Known value, not certified") : "Current position";
  const pipeOk = LIVE_PIPELINE.status === "ok" && LIVE_PIPELINE.data;
  const overdue = pipeOk ? Number(LIVE_PIPELINE.data.overdue_work_in_process_batch_count) : NaN;
  let i = 0;
  // Integrated comparison: a thin bar inside the indicator that already carries the figure (no separate chart repeating the numbers).
  const bars = {};
  const fb = financeBars(r);
  if (fb) { bars["Receivables — Sundry Debtors"] = { pct: fb.rows[0].pct, note: "Magnitude vs payables" }; bars["Payables — Sundry Creditors"] = { pct: fb.rows[1].pct, note: "Magnitude vs receivables" }; }
  const mf = materialFgBars(r, invA?.state === "ok" ? invA.knownValue : null);
  if (mf && mf.rows.every((x) => x.pct !== null)) { bars["Materials Stock Value"] = { pct: mf.rows[0].pct, note: "Size vs finished goods; different bases, never added" }; bars["Finished Goods Inventory Value"] = { pct: mf.rows[1].pct, note: "Size vs materials; different bases, never added" }; }
  const lp = LIVE_PIPELINE.status === "ok" ? LIVE_PIPELINE.data : null;
  const pb = lp ? pipelineBars(lp) : null;
  if (pb) bars["Work in Process Batches"] = { pct: pb.rows[0].pct, note: "Stage size vs FG bulk and bottled; stages do not overlap" };
  const ss = lp ? subsetShare(lp.work_in_process_batch_count, lp.overdue_work_in_process_batch_count) : null;
  if (ss) bars["Overdue Work in Process Batches"] = { pct: ss.pct, note: `${ss.pct}% of work in process (a subset, not a stage)` };
  const c = (card) => indicatorCard({ ...card, bar: bars[card.title] }, i++);
  return {
    finance: [
      c({ title: "Payables — Sundry Creditors", value: snap(r.payables_sundry_creditors, formatCurrencyINR), basis: "Current position", note: "Outstanding balance under Sundry Creditors as per latest Tally outstanding snapshot.", source: financialDate, detail: "Financial liability position from Sundry Creditors." }),
      c({ title: "Receivables — Sundry Debtors", value: snap(r.receivables_sundry_debtors, formatCurrencyINR), basis: "Current position", note: "Outstanding balance under Sundry Debtors as per latest Tally outstanding snapshot.", source: financialDate, detail: "Financial asset position from Sundry Debtors." }),
      c({ title: "Net Sundry Position", value: snap(r.net_sundry_position, formatCurrencyINR), basis: "Current position", note: "Receivables minus Payables. Negative value means payables exceed receivables.", source: financialDate, detail: "Calculation: Sundry Debtors minus Sundry Creditors.", state: st === "ok" && Number(r.net_sundry_position) < 0 ? "caution" : "" }),
    ].join(""),
    sales: [
      c({ title: "Month-to-Date Sales", value: snap(r.sales_value_month_to_date, formatCurrencyINR), basis: "Month to date", note: "Sales from first day of the month up to latest available sales date.", source: salesDate, detail: "Month-to-date sales value for the current reporting month." }),
    ].join(""),
    stock: [
      source("materials") && c({ title: "Materials Stock Value", value: invValue, basis: invBasis, note: `Canonical manufacturing materials valuation (Raw Material, Packing Material, Indirect Materials & Utilities), the same figure and coverage as the Materials Inventory lens. ${invCov ? invCov.detail + "." : ""}`, source: inventoryDate, detail: "Known values exclude rows without a usable valuation; when coverage is incomplete this is not a certified total.", state: invA?.state === "ok" && !invA.certified ? "caution" : "" }),
      source("finished_goods") && c({ title: "Finished Goods Inventory Value", value: snap(r.fg_inventory_value_overall, formatCurrencyINR), basis: "Current position", note: "Finished goods stock value from Inside Kerala, Kozhikode, and Outside Kerala stock.", source: inventoryDate, detail: "Overall finished goods inventory value across included locations." }),
    ].filter(Boolean).join(""),
    live: [
      c({ title: "Active Pipeline Batches", value: livePipelineValue("active_pipeline_batch_count"), basis: "Live now", note: "Batches currently in Not Initiated, Work in Process, Finished Goods Bulk, or Bottled Stock stages. Live count: same source as the Production Performance lens.", source: livePipelineSource(), detail: "Live count of active batches in the production pipeline (not the executive-summary snapshot)." }),
      c({ title: "Work in Process Batches", value: livePipelineValue("work_in_process_batch_count"), basis: "Live now", note: "Batches currently in Work in Process stage. Live count: same source as the Production Performance lens.", source: livePipelineSource(), detail: "Live subset of active pipeline batches currently in WIP (not the executive-summary snapshot)." }),
      c({ title: "Overdue Work in Process Batches", value: livePipelineValue("overdue_work_in_process_batch_count"), basis: "Live now", note: "Work in Process batches running beyond the expected production window. Live count: same source as the Production Performance lens.", source: livePipelineSource(), detail: "Live count. Positive values need operational follow-up.", state: pipeOk && overdue > 0 ? "caution" : "" }),
    ].join(""),
    flow: [
      c({ title: "Transferred to Finished Goods Value", value: snap(r.transferred_to_finished_goods_value, formatCurrencyINR), basis: "Snapshot period flow", note: "Executive-summary SNAPSHOT of production value moved into finished goods. A separate source from the Production Performance Tally book figure; the two are not expected to match.", source: productionDate, detail: "Source: executive summary (materialized view). Compare with the Tally book value in Production Performance only as a different basis." }),
    ].join(""),
  };
}

function withFocusRestore(fn) {
  const key = document.activeElement?.getAttribute?.("data-focus-key");
  fn();
  if (key) tabPanel?.querySelector(`[data-focus-key="${key}"]`)?.focus?.({ preventScroll: true });
}

function renderOverview() {
  if (!tabPanel || ACTIVE_TAB !== "overview") return;
  withFocusRestore(() => {
    closeKpiPopover();
    const st = SUMMARY_STATE;
    const row = st.status === "ok" ? st.row : null;
    const cards = buildOverviewCards(row);
    const invAnalysis = OVERVIEW_INV.status === "ok" ? analyzeInventorySummary(OVERVIEW_INV.data) : null;
    const NARRATIVE_SOURCE = { finance: "finance", sales: "sales", inventory: "materials", production: "production", "finished-goods": "finished_goods" };
    // Only authorised source sections are narrated; a denied section is absent, never a zero.
    const narrative = overviewNarrative(row, LIVE_PIPELINE, FMT, invAnalysis).filter((n) => source(NARRATIVE_SOURCE[n.lens] || n.lens));
    // R8.10: each domain card carries one visual that adds information the indicator rows do not already show, drawn from figures already
    // loaded (no new request). Finance: how far receivables cover payables. Stock: composition of the known materials value. Production:
    // where batches sit across stages and what share of work in process is overdue. Sales: the monthly line.
    const pipeData = LIVE_PIPELINE.status === "ok" ? LIVE_PIPELINE.data : null;
    const vizFinance = row ? receivablesCoverHtml(row, overviewClassNote()) : "";
    const vizStock = invAnalysis?.state === "ok" ? compositionHtml(invAnalysis.groups.filter((g) => g.known !== null && g.known > 0).map((g, i) => ({ label: g.label, value: g.known, cls: ["d", "b", "e"][i] || "e" })), { title: "Materials by category", fmt: formatCurrencyINR, unit: "Known materials value; finished goods use another basis." }) : "";
    const stageSeries = pipeData ? pipelineBars(pipeData) : null;
    const overdueShare = pipeData ? subsetShare(pipeData.work_in_process_batch_count, pipeData.overdue_work_in_process_batch_count) : null;
    const vizProduction = stageSeries ? compositionHtml(stageSeries.rows.map((r, i) => ({ label: r.label, value: r.value, cls: ["d", "b", "e"][i] })), { title: "Batches by stage", fmt: formatIntegerIN, unit: "Distinct stages; Not Initiated batches are not included." }) + overdueMeterHtml(overdueShare) : "";
    const banner =
      st.status === "error"
        ? `<div class="ei-state error" role="alert">Executive summary could not be loaded. ${escapeHtml(st.message)} <button type="button" class="mis-retry-btn" data-mis-retry="summary">Retry</button></div>`
        : st.status === "empty"
          ? `<div class="ei-state" role="status">${escapeHtml(st.message)}</div>`
          : st.status === "loading" || st.status === "idle"
            ? `<div class="ei-state" role="status"><span class="table-loading-spinner" aria-hidden="true"></span> Loading executive summary...</div>`
            : "";
    tabPanel.setAttribute("aria-busy", st.status === "loading" ? "true" : "false");
    tabPanel.innerHTML = `
      <div class="ei-overview">
        <h2 class="ei-sr">Overview</h2>
        ${banner}
        ${
          narrative.length
            ? `<section class="ei-narrative ei-exec-summary" aria-labelledby="eiExecTitle"><h3 class="ei-exec-title" id="eiExecTitle">Executive Summary</h3><ul class="ei-insights">${narrative
                .map((n) => `<li class="ei-insight" data-domain="${n.lens}"><span class="ei-insight-chip" aria-hidden="true">${n.lens === "finance" ? iconInr(16) : iconHtml(INSIGHT_ICONS[n.lens] || "chart", { size: 16 })}</span><span class="ei-insight-tag">${escapeHtml(INSIGHT_LABELS[n.lens] || n.lens)}</span><a href="#${n.lens}" class="ei-text-link" data-lens-link="${n.lens}" title="${escapeHtml(n.text)}">${insightTile(n.text)}</a></li>`)
                .join("")}</ul></section>`
            : ""
        }
        <div class="ei-groups" id="kpiGrid" aria-live="polite">
          ${source("finance") ? overviewGroup({ id: "finance", viz: vizFinance, title: "Finance", lens: "finance", lensLabel: "Finance", asOf: row?.financial_position_date ? `Position ${formatDateIN(row.financial_position_date)}` : "", cards: cards.finance, extra: `<div class="ei-bars-note">Bars compare the size of the two balances; the signed figures are shown.</div>` }) : ""}
          ${source("sales") ? overviewGroup({ id: "sales", title: "Sales", lens: "sales", lensLabel: "Sales Performance", asOf: row?.sales_position_date ? `To ${formatDateIN(row.sales_position_date)}` : "", cards: cards.sales, viz: overviewTrendHtml() }) : ""}
          ${(source("materials") || source("finished_goods")) ? overviewGroup({ id: "stock", viz: vizStock, title: "Stock on hand", lens: "inventory", lensLabel: "Materials Inventory", asOf: row?.report_generated_date ? `Report ${formatDateIN(row.report_generated_date)}` : "", cards: cards.stock, extra: `<div class="ei-bars-note">Bars compare size only: materials and finished goods are different valuation bases and are never added.</div>${can("finished-goods") ? `<button type="button" class="ei-link ei-link-inline" data-lens-link="finished-goods" data-focus-key="link-finished-goods">Finished Goods <span aria-hidden="true">&rsaquo;</span></button>` : ""}` }) : ""}
          ${source("production") ? overviewGroup({ id: "production", viz: vizProduction, title: "Production", lens: "production", lensLabel: "Production Performance", asOf: LIVE_PIPELINE.status === "ok" && LIVE_PIPELINE.asOf ? `Live ${formatDateTimeIN(LIVE_PIPELINE.asOf)}` : "", cards: cards.live + cards.flow, extra: `<div class="ei-bars-note">Bars: stage size against FG bulk and bottled stock (stages do not overlap); the overdue bar is its share of work in process, a subset.</div>` }) : ""}
          ${can("alerts") ? `<section class="ei-group" data-domain="alerts" aria-labelledby="eiGroup-alerts">
            <header class="ei-group-head">
              <h3 class="ei-group-title" id="eiGroup-alerts">Management alerts</h3>
              ${can("alerts") ? `<button type="button" class="ei-link" data-lens-link="alerts" data-focus-key="link-alerts">Management Alerts<span aria-hidden="true"> &rsaquo;</span></button>` : ""}
            </header>
            ${alertsPreviewHtml()}
          </section>` : ""}
        </div>
      </div>`;
  });
}

// ---- consolidated data freshness (header) -----------------------------------------------------------------------------
// One indicator carries what the Overview used to repeat in a muted line: snapshot generation, live client-load time and source
// refresh timestamps. It only reflects data this page has already loaded (no extra request, nothing executive for sales-only).
function freshInput() {
  return {
    executive: can("overview") && ["finance", "sales", "materials", "finished_goods", "production"].every(source),
    productionSource: source("production"),
    summary: { status: SUMMARY_STATE.status, at: DATA_REFRESH_TIME, message: SUMMARY_STATE.message },
    pipeline: { status: LIVE_PIPELINE.status, asOf: LIVE_PIPELINE.asOf },
    sales: { loadedAt: SX.loadedAt, status: SX.res?.dims?.status, refresh: SX.res?.refresh },
  };
}
let FRESH_PANEL = null;
function freshValue(r) {
  if (r.value) return formatDateTimeIN(r.value);
  return r.state === "loading" ? "Loading..." : r.state === "error" ? "Unavailable (could not be loaded)" : "Not available";
}
function freshPanelHtml(m) {
  return `<h2 class="ei-fresh-title" id="eiFreshTitle">Data freshness</h2>
    ${m.groups.map((g) => `<section class="ei-fresh-group" aria-label="${escapeHtml(FRESHNESS_GROUP_LABELS[g.kind])}"><h3>${escapeHtml(FRESHNESS_GROUP_LABELS[g.kind])}</h3><dl>${g.rows.map((r) => `<div class="ei-fresh-row ei-fresh-${r.state}"><dt>${escapeHtml(r.label)}</dt><dd>${escapeHtml(freshValue(r))}</dd></div>`).join("")}</dl></section>`).join("")}
    <p class="ei-fresh-note">Times describe when data was generated or read; they do not show that the underlying import is complete.</p>`;
}
function positionFreshPanel() {
  if (!FRESH_PANEL || !lastRefreshed) return;
  const margin = 12;
  const r = lastRefreshed.getBoundingClientRect();
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const width = Math.min(360, vw - margin * 2);
  FRESH_PANEL.style.width = `${width}px`;
  const left = Math.max(margin, Math.min(r.right - width, vw - width - margin));
  const below = vh - r.bottom - margin - 8;
  const above = r.top - margin - 8;
  const openUp = below < Math.min(FRESH_PANEL.scrollHeight, 240) && above > below;
  const room = Math.max(120, openUp ? above : below);
  FRESH_PANEL.style.maxHeight = `${room}px`;
  const h = Math.min(FRESH_PANEL.scrollHeight, room);
  FRESH_PANEL.style.left = `${left}px`;
  FRESH_PANEL.style.top = `${Math.max(margin, openUp ? r.top - h - 8 : r.bottom + 8)}px`;
}
function closeFreshPanel({ restoreFocus = false } = {}) {
  if (FRESH_PANEL) { FRESH_PANEL.remove(); FRESH_PANEL = null; }
  lastRefreshed?.setAttribute("aria-expanded", "false");
  if (restoreFocus) lastRefreshed?.focus?.();
}
function toggleFreshPanel() {
  if (FRESH_PANEL) return closeFreshPanel({ restoreFocus: true });
  closeKpiPopover();
  FRESH_PANEL = document.createElement("div");
  FRESH_PANEL.id = "eiFreshPanel";
  FRESH_PANEL.className = "ei-fresh-panel";
  FRESH_PANEL.setAttribute("role", "dialog");
  FRESH_PANEL.setAttribute("aria-labelledby", "eiFreshTitle");
  FRESH_PANEL.innerHTML = freshPanelHtml(freshnessModel(freshInput()));
  document.body.appendChild(FRESH_PANEL);
  lastRefreshed.setAttribute("aria-expanded", "true");
  positionFreshPanel();
}
function updateFreshnessIndicator() {
  if (!lastRefreshed) return;
  const m = freshnessModel(freshInput());
  const label = lastRefreshed.querySelector(".ei-fresh-label");
  const text = m.state === "loading" ? "Loading..." : m.state === "error" ? (m.fallbackAt ? relativeTimeLabel(m.fallbackAt) : "Unavailable") : m.fallbackAt ? relativeTimeLabel(m.fallbackAt) : "Not loaded";
  if (label) label.textContent = text;
  lastRefreshed.dataset.state = m.state;
  const aria = `Data freshness: ${text}${m.state === "error" ? " (some data could not be loaded)" : ""}. Show details.`;
  lastRefreshed.setAttribute("aria-label", aria);
  if (FRESH_PANEL) { FRESH_PANEL.innerHTML = freshPanelHtml(m); positionFreshPanel(); }
}

function closeKpiPopover() {
  if (ACTIVE_INFO_BUTTON) {
    ACTIVE_INFO_BUTTON.setAttribute("aria-expanded", "false");
  }
  if (ACTIVE_POPOVER) {
    ACTIVE_POPOVER.remove();
  }
  ACTIVE_INFO_BUTTON = null;
  ACTIVE_POPOVER = null;
  POPOVER_OPENED_BY_HOVER = false;
}

function positionKpiPopover(button, popover) {
  const margin = 12;
  const rect = button.getBoundingClientRect();
  const width = Math.min(280, window.innerWidth - margin * 2);
  popover.style.width = `${width}px`;
  const height = popover.offsetHeight;
  let left = rect.right - width;
  let top = rect.bottom + 8;
  left = Math.max(margin, Math.min(left, window.innerWidth - width - margin));
  if (top + height > window.innerHeight - margin) {
    top = rect.top - height - 8;
  }
  top = Math.max(margin, Math.min(top, window.innerHeight - height - margin));
  popover.style.left = `${left}px`;
  popover.style.top = `${top}px`;
}

function openKpiPopover(button, toggle = true) {
  const raw = button.getAttribute("data-kpi-info");
  if (!raw) return;

  let info;
  try {
    info = JSON.parse(decodeURIComponent(raw));
  } catch (e) {
    console.warn("[MIS] KPI popover parse failed", e);
    return;
  }

  if (ACTIVE_INFO_BUTTON === button && toggle) {
    // A click right after a hover-open pins the popover instead of
    // immediately closing the one the pointer just opened.
    if (POPOVER_OPENED_BY_HOVER) {
      POPOVER_OPENED_BY_HOVER = false;
      return;
    }
    closeKpiPopover();
    return;
  }
  if (ACTIVE_INFO_BUTTON === button) return;

  closeKpiPopover();

  const popover = document.createElement("div");
  popover.className = "kpi-popover";
  popover.setAttribute("role", "dialog");
  popover.innerHTML = `
    <div class="kpi-popover-title">${escapeHtml(info.title)}</div>
    <div class="kpi-popover-row">
      <span class="kpi-popover-label">Explanation</span>
      ${escapeHtml(info.note)}
    </div>
    ${
      info.source
        ? `<div class="kpi-popover-row"><span class="kpi-popover-label">Source date</span>${escapeHtml(info.source)}</div>`
        : ""
    }
    ${
      info.detail
        ? `<div class="kpi-popover-row"><span class="kpi-popover-label">Calculation / interpretation</span>${escapeHtml(info.detail)}</div>`
        : ""
    }
  `;
  document.body.appendChild(popover);
  button.setAttribute("aria-expanded", "true");
  ACTIVE_INFO_BUTTON = button;
  ACTIVE_POPOVER = popover;
  POPOVER_OPENED_BY_HOVER = !toggle;
  positionKpiPopover(button, popover);
}

// Lens navigation. Compact tabs on wide screens; on narrow screens an always-reachable select. Both reflect ACTIVE_TAB.
// The URL hash is kept in step with replaceState so Back/Home semantics are unchanged (no extra history entries).
const visibleLenses = () => LENSES.filter((l) => can(l.id));

// ---- primary lens navigation chooser (R8 shell): icon rail drawer (700-1099 px) and bottom sheet (< 700 px) ---------------------------------
// The rail itself is #detailTabs. The drawer is the same nav, opened over the content; the sheet is a listbox opened from the selector button.
const LENS_OPEN = { kind: "", trigger: null };
const ICON_MENU = `<svg class="sasv-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>`;
function renderLensChooser() {
  const cur = LENSES.find((l) => l.id === ACTIVE_TAB) || visibleLenses()[0];
  if (lensRailToggle && !lensRailToggle.firstChild) lensRailToggle.innerHTML = ICON_MENU;
  if (lensSelBtn && cur) lensSelBtn.innerHTML = `${lensIconHtml(cur.id, 18)}<span class="ei-lenssel-name">${escapeHtml(cur.label)}</span>${iconHtml("chevron-down", 16)}`;
  if (lensSelBtn && cur) lensSelBtn.setAttribute("aria-label", `Lens: ${cur.label}, ${visibleLenses().findIndex((l) => l.id === cur.id) + 1} of ${visibleLenses().length}. Change lens`);
  if (lensSheetList) {
    lensSheetList.innerHTML = visibleLenses().map((l) => `<li role="option" id="lensOpt-${l.id}" data-lens="${l.id}" aria-selected="${l.id === ACTIVE_TAB}" tabindex="-1">${lensIconHtml(l.id, 18)}<span>${escapeHtml(l.label)}</span></li>`).join("");
  }
}
function setLensNav(kind, open, { restoreFocus = true } = {}) {
  const was = LENS_OPEN.kind;
  if (!open && !was) return;
  if (open && was && was !== kind) setLensNav(was, false, { restoreFocus: false });
  const isDrawer = kind === "drawer";
  if (open) { LENS_OPEN.kind = kind; LENS_OPEN.trigger = document.activeElement; } else LENS_OPEN.kind = "";
  if (isDrawer) {
    lensRail?.classList.toggle("is-open", !!open);
    lensRailToggle?.setAttribute("aria-expanded", String(!!open));
    lensRailToggle?.setAttribute("aria-label", open ? "Hide lens names" : "Show lens names");
  } else {
    if (lensSheet) lensSheet.hidden = !open;
    lensSelBtn?.setAttribute("aria-expanded", String(!!open));
  }
  if (lensScrim) lensScrim.hidden = !open;
  if (open) {
    const target = isDrawer ? lensRail?.querySelector(".pill.active, .pill") : lensSheetList?.querySelector('[aria-selected="true"], [role="option"]');
    target?.focus?.({ preventScroll: true });
    if (!isDrawer && target) lensSheetList.querySelectorAll("[role=option]").forEach((o) => o.setAttribute("tabindex", o === target ? "0" : "-1"));
  } else if (restoreFocus) {
    const back = isDrawer ? lensRailToggle : lensSelBtn;
    (back && back.offsetParent !== null ? back : LENS_OPEN.trigger)?.focus?.({ preventScroll: true });
  }
}
const lensNavReset = () => { if (LENS_OPEN.kind) setLensNav(LENS_OPEN.kind, false, { restoreFocus: false }); };
function lensNavKeys(ev) {
  const kind = LENS_OPEN.kind;
  if (!kind) return false;
  const root = kind === "drawer" ? lensRail : lensSheet;
  if (ev.key === "Escape") { ev.preventDefault(); setLensNav(kind, false); return true; }
  if (ev.key === "Tab" && root) {
    const f = [...root.querySelectorAll('button, [role="option"]')].filter((e) => e.offsetParent !== null);
    if (!f.length) return false;
    const first = f[0], last = f[f.length - 1];
    if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); return true; }
    if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); return true; }
    return false;
  }
  if (kind === "sheet") {
    const opts = [...lensSheetList.querySelectorAll("[role=option]")];
    const i = opts.indexOf(document.activeElement);
    const go = (n) => { opts.forEach((o, k) => o.setAttribute("tabindex", k === n ? "0" : "-1")); opts[n]?.focus(); };
    if (ev.key === "ArrowDown") { ev.preventDefault(); go(i < 0 ? 0 : (i + 1) % opts.length); return true; }
    if (ev.key === "ArrowUp") { ev.preventDefault(); go(i <= 0 ? opts.length - 1 : i - 1); return true; }
    if (ev.key === "Home") { ev.preventDefault(); go(0); return true; }
    if (ev.key === "End") { ev.preventDefault(); go(opts.length - 1); return true; }
    if ((ev.key === "Enter" || ev.key === " ") && i >= 0) { ev.preventDefault(); chooseLens(opts[i].getAttribute("data-lens")); return true; }
    if (ev.key.length === 1 && /\S/.test(ev.key) && !ev.ctrlKey && !ev.metaKey && !ev.altKey) { // type-ahead on the lens name
      const k = ev.key.toLowerCase();
      const from = i < 0 ? 0 : i + 1;
      const n = [...opts.slice(from), ...opts.slice(0, from)].find((o) => o.textContent.trim().toLowerCase().startsWith(k));
      if (n) { ev.preventDefault(); go(opts.indexOf(n)); return true; }
    }
  }
  return false;
}
function chooseLens(id) {
  const kind = LENS_OPEN.kind;
  const changed = id !== ACTIVE_TAB;
  if (kind) setLensNav(kind, false, { restoreFocus: false });
  selectTab(id);
  if (kind) (changed ? $(`lensTab-${id}`) || lensSelBtn : kind === "drawer" ? lensRailToggle : lensSelBtn)?.focus?.({ preventScroll: true });
}

function renderDetailTabs() {
  const kycButton = $("openDebtorKyc");
  if (kycButton) kycButton.hidden = !canEnterKyc(CAPS); // header control: every lens; needs only a Debtor KYC right, never Finance
  document.body.classList.toggle("ei-sales-only", visibleLenses().length === 1 && visibleLenses()[0].id === "sales" && !canEnterKyc(CAPS));
  document.body.classList.toggle("ei-single-lens", visibleLenses().length <= 1);
  document.body.classList.toggle("ei-kyc-only", kycOnly(CAPS));
  if (detailTabs) {
    detailTabs.innerHTML = visibleLenses().map(
      (tab) => `
      <button
        type="button"
        class="pill ${tab.id === ACTIVE_TAB ? "active" : ""}"
        data-tab="${tab.id}"
        id="lensTab-${tab.id}"
        role="tab"
        aria-label="${escapeHtml(tab.label)}"
        title="${escapeHtml(tab.label)}"
        aria-selected="${tab.id === ACTIVE_TAB ? "true" : "false"}"
        ${tab.id === ACTIVE_TAB ? 'aria-current="page"' : ""}
        aria-controls="tabPanel"
        tabindex="${tab.id === ACTIVE_TAB ? "0" : "-1"}"
      >${lensIconHtml(tab.id, 20)}<span class="ei-rail-lb">${escapeHtml(tab.label)}</span></button>`,
    ).join("");
  }
  renderLensChooser();
  if (tabPanel) {
    tabPanel.setAttribute("role", "tabpanel");
    tabPanel.setAttribute("aria-labelledby", `lensTab-${ACTIVE_TAB}`);
  }
  try {
    if (ACTIVE_TAB === "sales" && can("sales")) salesSyncFromHash(); // a #sales/<view> link or reload lands on that view
    if (ACTIVE_TAB === "production" && can("production")) ppSyncFromHash(); // a #production/<mode> link or reload lands on that mode
    const want = KYC_HASH && ACTIVE_TAB === "finance" ? KYC_HASH : ACTIVE_TAB === "sales" ? salesHash(SX.view) : ACTIVE_TAB === "production" ? ppHash(PP.mode) : `#${ACTIVE_TAB}`;
    if (window.location.hash !== want) window.history.replaceState(null, "", want);
  } catch {
    /* hash sync is a convenience only */
  }
}

function lensHeadHtml(title, asOfHtml = "") {
  return `<div class="ei-lens-head"><h2 class="ei-sr">${escapeHtml(title)}</h2>${asOfHtml ? `<div class="ei-asof-row">${asOfHtml}</div>` : ""}</div>`;
}

// KYC-only accounts have no analytical lens: the page shows a plain Debtor KYC home and opens the workspace from it. Nothing else loads.
function renderKycHome() {
  if (!tabPanel) return;
  tabPanel.classList.remove("production-panel", "overview-panel");
  tabPanel.removeAttribute("aria-busy");
  if (!canEnterKyc(CAPS)) { tabPanel.replaceChildren(); return; }
  tabPanel.innerHTML = `<div class="ei-lens ei-kyc-home">${lensHeadHtml("Debtor KYC")}
    <section class="ei-kyc-home-card" aria-label="Debtor KYC">
      <h3 class="ei-section-title">Debtor KYC</h3>
      <p>Review and maintain debtor classification and KYC profiles. Outstanding balances, bills and exports appear only for accounts that also have Finance access.</p>
      <button type="button" class="ei-ctl ei-primary" data-act="open-kyc" data-route="all">Open Debtor KYC</button>
    </section></div>`;
  if (KYC_HASH && !kycDialog?.open) openDebtorKyc(KYC_HASH, $("openDebtorKyc"));
}

// Re-entry: permissions can change while the page is open. Re-read the contract when the person returns, and when the signed-in
// account changes. Rights lost are discarded; rights gained appear without reloading the page.
function watchAccess() {
  const back = () => { if (document.visibilityState !== "hidden") recheckAccess(); };
  document.addEventListener("visibilitychange", back);
  window.addEventListener("pageshow", back);
  window.addEventListener("online", () => recheckAccess({ force: true }));
  try {
    supabase.auth.onAuthStateChange?.((event, session) => {
      if (event === "TOKEN_REFRESHED" || event === "INITIAL_SESSION") return;
      if (event === "SIGNED_OUT" || (session?.user?.id || "") !== CAPS_USER) recheckAccess({ force: true });
    });
  } catch { /* the visibility and denial paths still apply */ }
}

// Single entry point for (re)loading the active tab. Retires every in-flight
// tab query first so a late response can never repaint the wrong panel.
function loadActiveTab() {
  // Strict permission isolation: a sales-only session can only ever load the Sales lens, whatever the hash or a stale call says.
  // Strict isolation: only a permitted lens (or the KYC-only home) ever loads, whatever the hash or a stale call says.
  if (ACTIVE_TAB !== "kyc" && !can(ACTIVE_TAB)) ACTIVE_TAB = kycOnly(CAPS) ? "kyc" : landingTab(CAPS) || "kyc";
  if (ACTIVE_TAB === "kyc") { renderKycHome(); return Promise.resolve(); }
  if (!hasAnyAccess(CAPS)) return Promise.resolve();
  if (ACTIVE_TAB !== "periodic") PERIODIC?.unmountPeriodicLens();
  SX.filtersOpen = false; SX.sortOpen = false; SX.navOpen = false;
  document.body.classList.remove("ei-sheet-lock");
  ACTIVE_TAB_FAILED = false;
  invalidateTabRequests();
  cancelPendingSearches();
  closeAllFilterDrawers();
  tabPanel?.classList.toggle("overview-panel", ACTIVE_TAB === "overview");
  tabPanel?.removeAttribute("aria-busy");
  if (ACTIVE_TAB === "overview") {
    renderOverview();
    // Reuses the shared live response when fresh; never a private duplicate request.
    return Promise.all([loadLivePipeline(), loadOverviewInventory(), loadOverviewTrend(), loadOverviewClass(), can("alerts") ? loadAlertsSource() : Promise.resolve()]);
  }
  if (ACTIVE_TAB === "finance") {
    // Without Overview there is no executive summary; the Finance position then comes from the Finance view itself.
    if (!can("overview") && SUMMARY_STATE.status === "idle") loadExecutiveSummary({ reloadLens: false });
    if (financeClassificationChanged || AGE.sum.status === "loading") {
      AGE.sum = { status: "idle" };
      financeClassificationChanged = false;
    }
    const loading = loadFinanceTab();
    if (KYC_HASH && !kycDialog?.open) openDebtorKyc(KYC_HASH, $("openDebtorKyc"));
    return loading;
  }
  if (ACTIVE_TAB === "sales") return loadSalesTab();
  if (ACTIVE_TAB === "inventory") return loadInventoryTab();
  if (ACTIVE_TAB === "finished-goods") return loadFinishedGoodsTab();
  if (ACTIVE_TAB === "production") return loadProductionTab();
  if (ACTIVE_TAB === "periodic") return loadPeriodicLens();
  return loadAlertsLens();
}

// Periodic Reporting: its modules load on first use and mount into the lens panel; nothing is requested until Generate Report.
let PERIODIC = null;
async function loadPeriodicLens() {
  const tab = ACTIVE_TAB;
  if (!PERIODIC && tabPanel) tabPanel.innerHTML = `<div class="ei-state" role="status"><span class="table-loading-spinner" aria-hidden="true"></span> Loading Periodic Reporting...</div>`;
  try { PERIODIC ||= await import("./periodic-reporting.js?v=20261226-pr36"); }
  catch (e) { console.error("[MIS] periodic reporting failed to load", e); if (tabPanel) tabPanel.innerHTML = `<div class="ei-state error" role="alert">Periodic Reporting could not be loaded. Check your connection and choose the lens again.</div>`; ACTIVE_TAB_FAILED = true; return; }
  if (ACTIVE_TAB !== tab || !tabPanel) return;
  await PERIODIC.mountPeriodicLens(tabPanel);
}
function renderActiveTab() {
  renderDetailTabs();
  return loadActiveTab();
}

// Choosing the tab that is already showing is a no-op (no duplicate request)
// unless its last load failed, in which case it acts as a retry.
function selectTab(tabId) {
  if (!visibleLenses().length) return;
  const next = visibleLenses().some((l) => l.id === tabId) ? tabId : visibleLenses()[0].id;
  if (next === ACTIVE_TAB && !ACTIVE_TAB_FAILED) {
    return;
  }
  const retry = next === ACTIVE_TAB && ACTIVE_TAB === "overview" && SUMMARY_STATE.status === "error";
  ACTIVE_TAB = next;
  renderDetailTabs();
  if (retry) {
    loadExecutiveSummary();
    return;
  }
  loadActiveTab();
}

function openFinanceLayer(title, { trigger = document.activeElement, workspace = false, onClose } = {}) {
  const el = document.createElement("dialog");
  el.className = `modal-window finance-modal ei-kyc-dialog${workspace ? " ei-kyc-workspace" : ""}`;
  el.setAttribute("aria-label", title);
  el.innerHTML = `<header class="modal-header finance-modal-header">
    <h2 class="finance-modal-title">${escapeHtml(title)}</h2>
    <button type="button" class="modal-close-btn finance-modal-close" aria-label="Close" title="Close" autofocus>${ICON_X}</button>
    </header><div class="modal-content finance-modal-body ei-kyc-dialog-body"></div>`;
  const closeButton = el.querySelector("button");
  const previousFocus = document.activeElement;
  el.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (button && el.contains(button)) button.focus({ preventScroll: true });
  }, { capture: true });
  closeButton.onclick = () => el.close();
  el.addEventListener("click", (event) => {
    if (event.target !== el || el.querySelector(".ei-kyc-tools-open")) return;
    const box = el.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) el.close();
  });
  el.addEventListener("keydown", (event) => {
    if (event.key === "Tab") {
      event.stopPropagation();
      trapTab(el, event);
    }
    if (event.key === "Escape") event.stopPropagation();
  });
  el.addEventListener("close", () => {
    el.remove();
    onClose?.();
    const top = [...document.querySelectorAll("dialog[open]")].at(-1);
    const active = document.activeElement;
    if (active?.isConnected && active !== previousFocus && active !== document.body && (!top || top.contains(active))) return;
    if (trigger?.isConnected && (!top || top.contains(trigger))) trigger.focus({ preventScroll: true });
    else top?.querySelector('[role="tab"][aria-selected="true"], .modal-close-btn')?.focus({ preventScroll: true });
  }, { once: true });
  document.body.append(el);
  el.showModal();
  closeButton.focus({ preventScroll: true });
  return { el, body: el.lastElementChild };
}

// Debtor KYC is its own module. The EI shortcut navigates to the standalone page (debtor-kyc.html, same folder in the PWA and in Electron), exactly as
// the launcher does; it never embeds a duplicate. The page re-reads the one capability contract itself and its HOME button returns to the launcher.
function openDebtorKyc(hash) {
  if (!canEnterKyc(CAPS)) return;
  closeAllFilterDrawers();
  closeKpiPopover();
  KYC_HASH = "";
  if (isKycRoute(window.location.hash)) window.history.replaceState(null, "", `#${ACTIVE_TAB}`); // Back returns to this lens, not to a KYC deep link
  const target = hash === INCOMPLETE_KYC_ROUTE ? "#unclassified" : hash === KYC_TOOLS_ROUTE ? "#tools" : "";
  window.location.assign(`./debtor-kyc.html${target}`);
}

function setTableLoading(
  shellSelector,
  isLoading,
  message = "Loading data...",
) {
  const shell = document.querySelector(shellSelector);
  if (!shell) return;

  let mask = shell.querySelector(".table-loading-mask");

  if (isLoading) {
    if (!mask) {
      mask = document.createElement("div");
      mask.className = "table-loading-mask";
      mask.setAttribute("role", "status");
      shell.appendChild(mask);
    }

    mask.innerHTML = `
      <div class="table-loading-card">
        <span class="table-loading-spinner" aria-hidden="true"></span>
        <span>${escapeHtml(message)}</span>
      </div>
    `;
    mask.hidden = false;
    shell.setAttribute("aria-busy", "true");
  } else {
    if (mask) mask.hidden = true;
    shell.removeAttribute("aria-busy");
  }
}

// ---------------------------------------------------------------------------
// Server-paged lenses (Finance, Sales Performance, Materials Inventory, Finished Goods).
// One generic implementation: per-list state, a latest-wins page request and a latest-wins summary request.
// All search, filter and paging happens on the server; the browser never scans or filters history.
// ---------------------------------------------------------------------------
function newListState(filter) {
  return { filter, search: "", page: 1, size: 25, offset: 0, total: 0, rows: [], loading: false, error: "", done: false, more: { loading: false, error: "" } };
}

const metric = ({ label, value, sub = "", state = "", title = "", bar = null }) => `
  <div class="ei-metric ${state}"${title ? ` title="${escapeHtml(title)}"` : ""}>
    <div class="ei-metric-label">${escapeHtml(label)}</div>
    <div class="ei-metric-value">${escapeHtml(value)}</div>
    ${sub ? `<div class="ei-metric-sub">${escapeHtml(sub)}</div>` : ""}
    ${bar ? dbar(bar.pct, bar.note) : ""}
  </div>`;

const summaryState = (L, loadingText) =>
  L.sum.status === "loading" || L.sum.status === "idle"
    ? `<div class="ei-state" role="status"><span class="table-loading-spinner" aria-hidden="true"></span> ${escapeHtml(loadingText)}</div>`
    : L.sum.status === "error"
      ? `<div class="ei-state error" role="alert">${escapeHtml(L.errorText)} ${escapeHtml(L.sum.error)} <button type="button" class="mis-retry-btn" data-mis-retry="${L.retryKey}">Retry</button></div>`
      : "";

function financeMetricsHtml() {
  const st = SUMMARY_STATE;
  if (st.status === "loading" || st.status === "idle") {
    return `<div class="ei-state" role="status"><span class="table-loading-spinner" aria-hidden="true"></span> Loading position...</div>`;
  }
  if (st.status !== "ok") {
    return `<div class="ei-state ${st.status === "error" ? "error" : ""}" role="${st.status === "error" ? "alert" : "status"}">Outstanding position is unavailable${st.message ? `: ${escapeHtml(st.message)}` : "."} ${st.status === "error" ? `<button type="button" class="mis-retry-btn" data-mis-retry="summary">Retry</button>` : ""}</div>`;
  }
  const r = st.row;
  const fbars = financeBars(r);
  const date = r.financial_position_date ? `Outstanding position ${formatDateIN(r.financial_position_date)}` : "Outstanding position";
  return `
    <div class="ei-asof-row"><span>${escapeHtml(date)}</span><span>Signed Tally balances</span></div>
    <div class="ei-metrics">
      ${metric({ label: "Payables — Sundry Creditors", value: orWord(r.payables_sundry_creditors, formatCurrencyINR), bar: fbars && { pct: fbars.rows[1].pct, note: "Magnitude vs receivables" } })}
      ${metric({ label: "Receivables — Sundry Debtors", value: orWord(r.receivables_sundry_debtors, formatCurrencyINR), bar: fbars && { pct: fbars.rows[0].pct, note: "Magnitude vs payables" } })}
      ${metric({ label: "Net Sundry Position", value: orWord(r.net_sundry_position, formatCurrencyINR), sub: "Receivables minus payables", state: Number(r.net_sundry_position) < 0 ? "caution" : "" })}
    </div>`;
}

function renderFinanceMetrics() {
  const host = $("financeMetrics");
  if (host) host.innerHTML = financeMetricsHtml();
}

function basisDetails(lines) {
  const items = lines.filter(Boolean);
  if (!items.length) return "";
  return `<details class="ei-basis"><summary>Basis and definitions</summary><ul>${items.map((l) => `<li>${escapeHtml(l)}</li>`).join("")}</ul></details>`;
}

function salesSummaryHtml(L) {
  const wait = summaryState(L, "Loading sales summary...");
  if (wait) return wait;
  const m = analyzeSalesSummary(L.sum.data);
  if (m.state !== "ok") return `<div class="ei-state ei-state-unavailable" role="status">No mapped sales dates are available yet, so no sales figures are shown.</div>`;
  const period = m.monthStart ? `${formatDateIN(m.monthStart)} to ${formatDateIN(m.uptoDate)}` : `to ${formatDateIN(m.uptoDate)}`;
  const n = (v) => orWord(v, formatNumberIN, "Not reported");
  const c = (v) => orWord(v, formatCurrencyINR, "Not reported");
  return `
    <div class="ei-asof-row"><span>Latest mapped sales day <b>${escapeHtml(formatDateIN(m.latestDate))}</b></span><span>Month to date ${escapeHtml(period)}</span></div>
    <div id="salesPos" class="ei-metrics-host" aria-label="Latest day and month to date"><div class="ei-metrics">
      ${metric({ label: "Latest day: billed sales value", value: c(m.latest.value), sub: `Actual units ${n(m.latest.units)} · Billed units ${n(m.latest.billed)}` })}
      ${metric({ label: "Month to date: billed sales value", value: c(m.mtd.value), sub: `Actual units ${n(m.mtd.units)} · Billed units ${n(m.mtd.billed)}` })}
      ${metric({ label: "Average per sales day", value: c(m.avgPerDay), sub: m.days != null ? `over ${formatIntegerIN(m.days)} sales days in the month` : "", state: "info", title: "Month-to-date billed sales divided by the days in the month that have mapped sales" })}
      ${metric({ label: "Products sold", value: n(m.products), sub: `SKUs sold ${n(m.skus)}`, state: "info" })}
    </div></div>
    ${basisDetails([
      "Month to date runs from the first day of the latest mapped sales month to the latest mapped sales date; it does not use today's date.",
      "Billed sales value is the signed billed amount, so returns reduce it. Actual units and billed units are separate source measures and can differ.",
      "Average per sales day divides month-to-date billed sales by the days in the month that have mapped sales. In the product table, each product's average divides by the days that product itself sold.",
      "The position cards above describe the whole business. Region, godown, product hierarchy, active-SKU and as-of filters, search and sort apply to the product table below and are applied by the server; a product or SKU filter does not apply here. No historical series or comparison with earlier periods is shown on this view.",
    ])}`;
}

// ---------------------------------------------------------------------------
// R8 Materials Inventory and Finished Goods lenses (modes, scope, registers, analysis panels, details, export).
// Both lenses describe CURRENT STOCK POSITIONS. The installed contracts (summary view + paged RPC) are always used first. A single
// optional server extension (one scope-analytics RPC per lens that evolves the same paged RPC) is detected by presence only; when it is
// absent nothing is estimated from loaded pages and the features that need it are labelled unavailable. No fixture is a runtime fallback.
// Candidate contracts: docs/executive-intelligence-r2/candidates/materials-finished-goods-r8/
// ---------------------------------------------------------------------------
const xsRes = () => ({ status: "idle", data: null, error: "" });
const XS_RPC = { inventory: { an: "get_mis_inventory_scope_analytics" }, fg: { an: "get_mis_finished_goods_scope_analytics" } };
const xsFresh = () => ({
  inventory: { mode: "stock", cap: "idle", sort: "value_desc", exception: "all", sub: "", group: "", subgroup: "", an: xsRes(), top: xsRes(), topCat: "all", exporting: false, note: "" },
  fg: { mode: "stock", cap: "idle", sort: "priority", location: "all", an: xsRes(), wb: xsRes(), exporting: false, note: "" },
});
let XS = xsFresh();
const xsCap = (p) => XS[p].cap === "ok";
const xsAn = (p) => (xsCap(p) && XS[p].an.status === "ok" ? XS[p].an.data : null);
const XS_SORTS = {
  inventory: [["value_desc", "Stock value, high to low"], ["value_asc", "Stock value, low to high"], ["qty_desc", "Quantity, high to low"], ["qty_asc", "Quantity, low to high"], ["rate_desc", "Average rate, high to low"], ["name_asc", "Item name, A to Z"]],
  fg: [["priority", "Cover priority (default)"], ["value_desc", "Stock value, high to low"], ["stock_desc", "Stock, high to low"], ["forecast_desc", "Forecast, high to low"], ["mos_asc", "Cover, low to high"], ["mos_desc", "Cover, high to low"], ["name_asc", "Item name, A to Z"]],
};
// Column header -> sort values (first click = first value, second click = second)
const XS_HEAD_SORT = {
  inventory: { Item: ["name_asc"], Quantity: ["qty_desc", "qty_asc"], "Average rate": ["rate_desc"], "Stock value": ["value_desc", "value_asc"] },
  fg: { Item: ["name_asc"], Stock: ["stock_desc"], Forecast: ["forecast_desc"], MOS: ["mos_asc", "mos_desc"], "Stock Value": ["value_desc"] },
};
const XS_INFO = {
  inventoryValue: { note: "Stock value is quantity multiplied by the average rate, summed over items with a usable rate. Rows without one are excluded, not counted as zero.", detail: "Current stock position from the canonical stock view. Not a period flow, a movement history or a certified physical count." },
  inventoryItems: { note: "Items with a stock row. Zero quantity is a source observation, not proof of a shortage or of physical absence.", detail: "Counts are source rows when duplicate or missing item identities exist." },
  review: { note: "Items the source data cannot value or classify cleanly: no usable rate, unclassified, duplicate or missing identity.", detail: "These are data-quality points to review, not stock decisions." },
  category: { note: "The category with the largest known value and its share of the known total.", detail: "Shares are shown only when every category value is known and non-negative." },
  compose: { note: "Known stock value by canonical category and each category's share of the known total.", detail: "Shares are drawn only when every category value is known and non-negative. Select a category to open its items in Stock." },
  fgCover: { note: "SKUs by months of stock; each SKU is in exactly one status.", detail: "\"Cover not available\" covers stock or forecast that is unavailable and an explicit zero forecast; the register status says which. Zero stock is confirmed zero, and without demand evidence it is not called a shortage. There is no target stock level here, so stock above 6 months is not called excess. Select a status to open those SKUs in Stock." },
  fgRecon: { note: "Reported godown stock by classification, whole business; not affected by search or filters.", detail: "Manufactured active stock plus held traded stock (shown with its manufactured / traded split), inactive manufactured residual stock and other manufacturing unit stock are kept separate and added up against the total the stock source reports. Other manufacturing unit products are not SASV products: they have no SASV SKU, are not missing SKU mappings and are left out of SASV demand coverage. Inactive SKU stock is also outside active coverage." },
  excQty: { note: "Quantity and valuation checks, most serious first.", detail: "Negative, missing and zero quantities and items whose value cannot be calculated. Select a flagged row to open those items in Stock." },
  excId: { note: "Category and identity checks.", detail: "Items outside the canonical categories and rows that cannot be matched to a single item. Select a flagged row to open those items in Stock." },
  sub: { note: "Known stock value by subcategory, in the category colours.", detail: "Select a subcategory to open its items in Stock. Subcategories with no stock rows are not listed." },
  top: { note: "Share of the known stock value held by the largest items, in value order.", detail: "The denominator is the known signed stock value, so negative balances reduce it. Items without a usable value are excluded." },
  fgSkus: { note: "SKUs in the current finished goods stock position.", detail: "A SKU is one product pack. Stock is the current position; transfers into finished goods are period flows on Production Performance." },
  fgValue: { note: "Stock value of the commercial finished goods position: active manufactured SASV SKUs plus held traded stock, across IK, KKD and OK.", detail: "Shown only when the stock of every SKU and location is known. Held traded stock counts whether or not its SKUs are commercially active; it excludes inactive manufactured SKUs and other manufacturing units (see the reconciliation in Coverage). The valuation basis (cost, selling rate or MRP) is not stated by the source, so this is not described as cost or retail value." },
  fgZero: { note: "SKUs whose stock is confirmed zero in every location.", detail: "Zero comes from an accepted, reconciled stock source. A SKU with zero stock and no forecast has no demand evidence, so it is not called a shortage; a missing stock figure is counted as unavailable, not as zero." },
  fgBelow1: { note: "SKUs with stock whose months of stock (stock divided by forecast) is below 1.", detail: "Months of stock needs a forecast. A SKU with stock and a missing or zero forecast has no cover figure and is not in this count." },
};
const xsInfoBtn = (title, info) => sdInfoBtn(title, info.note, "", info.detail);
const xsKpi = (label, value, sub, info) => prdKpi(label, value, sub, info);
const xsMoney = (v, word = "Not available") => (hasValue(v) ? formatCurrencyINR(v) : word);
const xsPct = (v) => (hasValue(v) ? `${formatNumberIN(Math.round(Number(v) * 10) / 10)}%` : "");
const xsNoun = (n, one, many) => `${formatIntegerIN(n)} ${Number(n) === 1 ? one : many}`;
const xsMissing = (error) => /PGRST202|42883|could not find the function|does not exist|schema cache/i.test(`${error?.code || ""} ${error?.message || ""}`);
const xsLoadingHtml = (t) => `<div class="ei-state" role="status"><span class="table-loading-spinner" aria-hidden="true"></span> ${escapeHtml(t)}</div>`;
const xsErrorHtml = (t, detail, what) => `<div class="ei-state error" role="alert">${escapeHtml(t)} ${escapeHtml(detail || "")} ${xsRetryBtn(what)}</div>`;
const xsRetryBtn = (what) => `<button type="button" class="mis-retry-btn" data-x-retry="${what}">Retry</button>`;

// ---- scope ---------------------------------------------------------------------------------------------------------
function xsExtraArgs(p) {
  const x = XS[p];
  if (p === "inventory") return { p_sort: x.sort, p_exception: x.exception, p_subcategory_id: x.sub ? Number(x.sub) : null, p_group_id: x.group ? Number(x.group) : null, p_subgroup_id: x.subgroup ? Number(x.subgroup) : null };
  return { p_sort: x.sort, p_location: x.location };
}
const xsPageArgs = (p, st, base) => (xsCap(p) ? { ...base, ...xsExtraArgs(p) } : base);
function xsScopeArgs(p) {
  const st = LISTS[p].st;
  if (p === "inventory") { const { p_sort: _s, ...rest } = xsExtraArgs(p); return { p_source_kind: st.filter, p_search: st.search, ...rest }; }
  const { p_sort: _s, ...rest } = xsExtraArgs(p);
  return { p_mos_filter: st.filter, p_search: st.search, ...rest };
}
// Everything that narrows the register, as removable chips: [key, text]
function xsScopeChips(p) {
  const L = LISTS[p], x = XS[p], out = [];
  if (p === "inventory") {
    if (L.st.filter !== "all") out.push(["filter", `Category: ${INVENTORY_CANONICAL_FILTERS.find((f) => f.value === L.st.filter)?.label || L.st.filter}`]);
    if (x.exception !== "all") out.push(["exception", `Review: ${INV_EXCEPTIONS.find((e) => e.value === x.exception)?.label || x.exception}`]);
    const dims = xsAn(p)?.dimensions || {};
    const nm = (list, id) => (list || []).find((r) => String(r.id) === String(id))?.name || `#${id}`;
    if (x.sub) out.push(["sub", `Subcategory: ${nm(dims.subcategories, x.sub)}`]);
    if (x.group) out.push(["group", `Group: ${nm(dims.groups, x.group)}`]);
    if (x.subgroup) out.push(["subgroup", `Subgroup: ${nm(dims.subgroups, x.subgroup)}`]);
  } else {
    if (L.st.filter !== "all") out.push(["filter", `Cover: ${fgFilterOptions().find((f) => f.value === L.st.filter)?.label || L.st.filter}`]);
    if (x.location !== "all") out.push(["location", `Stock held in: ${FG_LOCATIONS.find((l) => l.key === x.location)?.label || x.location}`]);
  }
  if (L.st.search) out.push(["search", `Search: ${L.st.search}`]);
  return out;
}
const xsScoped = (p) => xsScopeChips(p).length > 0;
function xsChipsHtml(p) {
  const chips = xsScopeChips(p);
  if (!chips.length) return "";
  return `<div class="sx-chips xs-chips" role="group" aria-label="Applied scope">${chips.map(([k, t]) => `<span class="sx-chip">${escapeHtml(t)}<button type="button" class="sx-chip-x" data-x-clear="${k}" data-x-lens="${p}" aria-label="Remove filter: ${escapeHtml(t)}">${X_CHIP}</button></span>`).join("")}${chips.length > 1 ? `<button type="button" class="sx-chip sx-chip-btn" data-x-clear="all" data-x-lens="${p}">Reset all</button>` : ""}</div>`;
}
function xsClear(p, key) {
  const L = LISTS[p], x = XS[p];
  const all = key === "all";
  const flt = key === "filters";
  if (all || flt || key === "filter") L.st.filter = L.defaultFilter;
  if (all || key === "search") L.st.search = "";
  if (p === "inventory") {
    if (all || flt || key === "exception") x.exception = "all";
    if (all || flt || key === "sub") { x.sub = ""; x.group = ""; x.subgroup = ""; }
    if (key === "group") { x.group = ""; x.subgroup = ""; }
    if (key === "subgroup") x.subgroup = "";
  } else if (all || flt || key === "location") x.location = "all";
  xsScopeChanged(p);
}
// One reset path for every scope change: paging restarts, scope-bound analytics are retired and re-requested, controls redraw.
function xsScopeChanged(p, { keepMode = true, focus = "" } = {}) {
  const L = LISTS[p], x = XS[p];
  L.st.page = 1;
  closeAllFilterDrawers();
  x.an = xsRes();
  beginRequest(`${p}:an`);
  x.note = "";
  renderListSummary(p);
  const search = $(`${p}Search`);
  if (search && search.value !== L.st.search) search.value = L.st.search;
  renderListToolbar(p);
  renderStockChips(p);
  if (focus) $(focus)?.focus?.();
  loadList(p);
  if (x.cap !== "absent") xsLoadAnalytics(p);
  if (p === "fg" && x.mode === "coverage") xsLoadWhole();
  void keepMode;
}
function renderStockChips(p) {
  const host = $(`${p}Chips`);
  if (host) host.innerHTML = xsChipsHtml(p);
}

// ---- requests ------------------------------------------------------------------------------------------------------
async function xsLoadAnalytics(p, { force = false } = {}) {
  const x = XS[p], key = `${p}:an`;
  if (!can(p === "fg" ? "finished-goods" : p)) return;
  if (x.cap === "absent" && !force) return;
  const token = beginRequest(key);
  x.an = { status: "loading", data: null, error: "" };
  renderStockParts(p);
  const { data, error } = await settle(supabase.rpc(XS_RPC[p].an, xsScopeArgs(p)));
  if (!isLatestRequest(key, token)) return;
  if (error) {
    if (xsMissing(error)) { x.cap = "absent"; x.an = xsRes(); }
    else { x.an = { status: "error", data: null, error: errorMessage(error) }; }
  } else if (!data || typeof data !== "object" || Array.isArray(data)) {
    x.an = { status: "error", data: null, error: "The server returned an unexpected scope analysis." };
  } else {
    const first = x.cap !== "ok";
    x.cap = "ok";
    x.an = { status: "ok", data, error: "" };
    if (p === "fg" && x.mode === "coverage") xsLoadWhole();
    if (first) { const needsRows = x.sort !== XS_DEFAULT_SORT[p] || xsExtraNeedsRows(p); if (needsRows) loadList(p); }
  }
  renderToolbarUnlessTyping(`${p}Search`, () => renderListToolbar(p));
  renderStockParts(p);
}
const XS_DEFAULT_SORT = { inventory: "value_desc", fg: "priority" };
const xsExtraNeedsRows = (p) => (p === "inventory" ? XS.inventory.exception !== "all" || !!XS.inventory.sub : XS.fg.location !== "all");
// Installed contract only: the exact top items of the whole business (or one category), from the server's value order.
async function xsLoadTop() {
  const x = XS.inventory, key = "inventory:top";
  if (!can("inventory") || xsCap("inventory")) return;
  const token = beginRequest(key);
  x.top = { status: "loading", data: null, error: "" };
  renderStockParts("inventory");
  const { data, error } = await settle(supabase.rpc(LISTS.inventory.rpc, { p_source_kind: x.topCat, p_search: "", p_limit: 10, p_offset: 0 }));
  if (!isLatestRequest(key, token)) return;
  x.top = error ? { status: "error", data: null, error: errorMessage(error) } : { status: "ok", data: Array.isArray(data) ? data : [], error: "" };
  renderStockParts("inventory");
}
// Whole-business analytics for the stock reconciliation. It never carries the search or a filter: when the register is unfiltered the
// scope analytics ARE the whole business, otherwise one separate unfiltered request is made (lazily, in Coverage only).
async function xsLoadWhole({ force = false } = {}) {
  const x = XS.fg, key = "fg:wb";
  if (!can("finished-goods") || !xsCap("fg") || !xsScoped("fg")) return;
  if (!force && (x.wb.status === "loading" || x.wb.status === "ok")) return;
  const token = beginRequest(key);
  x.wb = { status: "loading", data: null, error: "" };
  renderStockParts("fg");
  const { data, error } = await settle(supabase.rpc(XS_RPC.fg.an, { p_mos_filter: "all", p_search: "", p_location: "all" }));
  if (!isLatestRequest(key, token)) return;
  x.wb = error ? { status: "error", data: null, error: errorMessage(error) } : data && typeof data === "object" && !Array.isArray(data) ? { status: "ok", data, error: "" } : { status: "error", data: null, error: "The server returned an unexpected whole-business analysis." };
  renderStockParts("fg");
}
function fgWhole() {
  const x = XS.fg;
  if (!xsScoped("fg")) { const an = xsAn("fg"); return an ? { state: "ok", data: an } : { state: x.an.status === "error" ? "error" : "loading" }; }
  return x.wb.status === "ok" ? { state: "ok", data: x.wb.data } : { state: x.wb.status === "error" ? "error" : "loading" };
}
function xsEnsure(p) {
  if (p === "fg" && XS.fg.mode === "coverage" && xsCap("fg")) xsLoadWhole();
  const x = XS[p];
  if (x.cap !== "absent" && x.an.status === "idle") xsLoadAnalytics(p);
  if (p === "inventory" && x.mode === "analysis" && !xsCap(p) && x.top.status === "idle") xsLoadTop();
}
function renderStockParts(p) {
  if (ACTIVE_TAB !== (p === "fg" ? "finished-goods" : p)) return;
  renderListSummary(p);
  renderStockChips(p);
  if (isPanelMode(p)) renderListTable(p);
}
const isPanelMode = (p) => (p === "inventory" ? XS.inventory.mode !== "stock" : XS.fg.mode === "coverage");

// ---- modes ---------------------------------------------------------------------------------------------------------
// The same tab strip as the Sales views: ANALYSE for the analytical views, REVIEW for the exceptions view (Finished Goods has no review view).
function stockBarHtml(p) {
  const tab = (m) => `<button type="button" role="tab" class="sx-tab${m.value === XS[p].mode ? " active" : ""}" id="${p}Mode-${m.value}" data-x-mode="${m.value}" data-x-lens="${p}" aria-selected="${m.value === XS[p].mode}" aria-controls="${p}Panel" tabindex="${m.value === XS[p].mode ? "0" : "-1"}" title="${escapeHtml(m.purpose)}">${escapeHtml(m.label)}</button>`;
  const modes = STOCK_MODES[p];
  const review = modes.filter((m) => m.value === "exceptions"), analyse = modes.filter((m) => m.value !== "exceptions");
  const group = (cap, list) => (list.length ? `<span class="sx-seg-group" role="presentation">${review.length ? `<span class="sx-seg-cap" aria-hidden="true">${cap}</span>` : ""}${list.map(tab).join("")}</span>` : "");
  return `<div class="xs-bar"><div class="sx-seg xs-tabs" id="${p}Modes" role="tablist" aria-label="${escapeHtml(LISTS[p].title)} views">${group("Analyse", analyse)}${group("Review", review)}</div></div>`;
}
function xsSetMode(p, mode, { focus = true } = {}) {
  const x = XS[p];
  if (!STOCK_MODES[p].some((m) => m.value === mode) || mode === x.mode) return;
  x.mode = mode;
  renderListShell(p);
  xsEnsure(p);
  if (focus) $(`${p}Mode-${mode}`)?.focus?.({ preventScroll: true });
}
// A drill-through always lands in the Stock register with the matching server filter applied.
function xsDrill(p, kind, value) {
  const L = LISTS[p], x = XS[p];
  if (p === "inventory") {
    if (kind === "category") L.st.filter = sanitizeInventoryFilter(value, true);
    else if (kind === "exception" && xsCap(p)) x.exception = value;
    else if (kind === "subcategory" && xsCap(p)) { x.sub = String(value); x.group = ""; x.subgroup = ""; L.st.filter = "all"; }
    else return;
  } else if (kind === "status") L.st.filter = fgFilterOptions().some((o) => o.value === value) ? value : L.defaultFilter;
  else if (kind === "location" && xsCap(p)) x.location = value;
  else return;
  x.mode = "stock";
  renderListShell(p);
  xsScopeChanged(p);
}

// ---- figures (one normalised view of the installed summary or the scope analytics) ------------------------------------
function invFigures() {
  const L = LISTS.inventory;
  const an = xsAn("inventory");
  if (xsCap("inventory") && !an) return { state: XS.inventory.an.status === "error" ? "error" : "loading" };
  if (an?.scope) {
    const s = an.scope;
    const groups = (an.by_category || []).map((g) => ({ code: g.code, label: g.label || INVENTORY_CATEGORY_LABELS[g.code] || g.code, count: hasValue(g.rows) ? Number(g.rows) : null, known: hasValue(g.known_value) ? Number(g.known_value) : null, gaps: hasValue(g.no_usable_rate) ? Number(g.no_usable_rate) : null }));
    return { state: "ok", scoped: xsScoped("inventory"), source: "scope", rows: s.rows, valued: s.valued_rows, known: hasValue(s.known_value) ? Number(s.known_value) : null, zero: s.zero_quantity, negative: s.negative_quantity, missingQty: s.missing_quantity, gaps: s.no_usable_rate, unclassified: s.unclassified, dup: s.duplicate_identity_rows, missingId: s.missing_identity_rows, groups, rowWord: Number(s.duplicate_identity_rows) > 0 || Number(s.missing_identity_rows) > 0 ? "source rows" : "items", asOf: an.as_of || null, sourceDates: an.source_dates || null, reportDate: an.report_date || null, certified: false };
  }
  if (L.sum.status !== "ok") return { state: L.sum.status };
  const a = analyzeInventorySummary(L.sum.data);
  if (a.state !== "ok") return { state: "unavailable" };
  return { state: "ok", scoped: false, source: "summary", rows: a.totalRows, valued: a.valuedRows, known: a.knownValue, zero: a.zeroQty, negative: null, missingQty: null, gaps: a.gapTotal, unclassified: a.unclassified.count, dup: a.dup, missingId: a.missingId, groups: a.groups.map((g) => ({ code: g.code, label: g.label, count: g.count, known: g.known, gaps: g.gaps })), rowWord: a.rowWord, asOf: null, reportDate: L.sum.data?.report_date || null, certified: a.certified, a };
}
function fgFigures() {
  const L = LISTS.fg;
  const an = xsAn("fg");
  if (xsCap("fg") && !an) return { state: XS.fg.an.status === "error" ? "error" : "loading" };
  if (an?.scope) {
    const s = an.scope, sv = s.stock_value || {}, su = s.stock_units || {}, fu = s.forecast_units || {};
    const flat = { stock_value_overall: sv.overall, stock_value_ik: sv.ik, stock_value_kkd: sv.kkd, stock_value_ok: sv.ok, stock_units_ik: su.ik, stock_units_kkd: su.kkd, stock_units_ok: su.ok, stock_units_overall: su.overall, forecast_units_ik: fu.ik, forecast_units_kkd: fu.kkd, forecast_units_ok: fu.ok };
    return { state: "ok", scoped: xsScoped("fg"), source: "scope", skus: s.skus, withStock: s.skus_with_stock, value: sv.overall, flat, statuses: an.statuses || null, byOrigin: s.stock_value_by_origin || null, skusTraded: hasValue(s.skus_traded) ? Number(s.skus_traded) : null, gaps: fgDataGaps(s), forecastTotal: fu.overall, stockUnits: su.overall, asOf: an.as_of || null, reportDate: an.report_date || null };
  }
  if (L.sum.status !== "ok") return { state: L.sum.status };
  const s = L.sum.data;
  if (!s) return { state: "missing" };
  return { state: "ok", scoped: false, source: "summary", skus: s.sku_count, withStock: null, value: s.stock_value_overall, flat: s, statuses: null, summary: s, asOf: null, reportDate: s.report_date || null };
}
const xsScopeText = (f) => (f.source === "scope" ? (f.scoped ? "Current selection · figures follow the search and filters" : "Whole business · figures follow the search and filters") : "Whole business · search and filters change the register only");
const xsScopeTag = (f) => (f.scoped ? "Current selection" : "Whole business");
const xsWhen = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "").trim()) ? formatDateIN(v) : formatDateTimeIN(v));
function xsAsOf(f, scopedText, extra = "", noteDetail = "") {
  // The same pill as the Sales as-of control, read-only here (a stock snapshot has no date picker); the scope and per-source dates are in its info popover.
  let label = "As of", value = "", detail = "";
  if (f.sourceDates) {
    const sd = inventorySourceDates(f.sourceDates);
    if (sd.state === "common") value = formatDateIN(sd.common);
    else if (sd.state === "differs") {
      label = "Snapshots";
      value = sd.earliest === sd.latest ? formatDateIN(sd.latest) : `${formatDateIN(sd.earliest)} to ${formatDateIN(sd.latest)}`;
      detail = `Snapshot dates differ by source: ${sd.entries.map((e) => `${e.label} ${e.date ? formatDateIN(e.date) : "not reported"}`).join("; ")}.`;
    } else { label = "Report date"; value = f.reportDate ? formatDateIN(f.reportDate) : "Current"; detail = "Snapshot dates are not reported by the stock source."; }
  } else if (f.asOf) value = xsWhen(f.asOf);
  else { label = "Report date"; value = f.reportDate ? formatDateIN(f.reportDate) : "Current"; detail = "The stock source records no as-at date."; }
  const info = sdInfoBtn("Scope", scopedText, "", [detail, noteDetail].filter(Boolean).join(" "));
  return `<div class="sx-ctls xs-ctls" data-n="1"><span class="sx-chip sx-chip-info sx-chip-date sx-ctl sx-ctl-asof xs-asof-pill" title="${escapeHtml(label === "As of" ? "Stock snapshot date" : label)}"><span class="sx-ctl-l">${escapeHtml(label)}</span><b>${escapeHtml(value)}</b>${info}</span>${extra}</div>`;
}
// A one-line data-completeness note for finished goods: missing observations are named, never counted as zero.
function fgGapsHtml(f) {
  const g = f.gaps;
  if (!g) return "";
  const chip = (text, detail) => `<span class="sx-chip xs-cov-chip" role="status">${escapeHtml(text)}${sdInfoBtn("Source coverage", text, "", detail)}</span>`;
  if (!g.reported) return chip("Completeness not confirmed", "Counts of missing stock and forecast observations are not reported by the server, so completeness cannot be confirmed.");
  if (g.complete) return chip("Every location reported", "Every SKU has a stock and a forecast observation in each location.");
  const parts = [];
  if (g.stockCells) parts.push(`Stock observations unavailable: ${formatIntegerIN(g.stockCells)} SKU-locations`);
  if (g.forecastCells) parts.push(`${xsNoun(g.forecastCells, "SKU-location", "SKU-locations")} without a forecast`);
  return chip(parts.join(" · "), "These observations are not in the source yet. They are shown as unavailable, never as zero, and totals that depend on them are not shown. Everything else is reported in full.");
}

// ---- Materials: KPI strip ------------------------------------------------------------------------------------------
function inventorySummaryHtml(L) {
  const wait = summaryState(L, "Loading materials summary...");
  const f = invFigures();
  if (f.state === "unavailable") {
    return `<div class="ei-state ei-state-unavailable" role="status"><b>Canonical materials valuation is unavailable.</b> The server has not supplied the canonical category and valuation fields, so category values and coverage are not shown and are not estimated. Item rows below are the source rows as supplied; category filters are switched off.</div>`;
  }
  if (f.state === "loading" && !wait) return xsLoadingHtml("Loading the scope figures…");
  if (f.state === "error" && !wait) return xsErrorHtml("The scope figures could not be loaded.", XS.inventory.an.error, "an-inventory");
  if (f.state !== "ok") return wait || "";
  const x = XS.inventory;
  const word = f.rowWord;
  const cats = categoryShares(f.groups);
  const lead = [...cats.rows].filter((g) => hasValue(g.known)).sort((a, b) => Number(b.known) - Number(a.known))[0];
  const known = f.known !== null ? formatCurrencyINR(f.known) : "Not available";
  const cov = f.valued != null && f.rows != null ? `${formatIntegerIN(f.valued)} of ${formatIntegerIN(f.rows)} ${word} valued` : "";
  const attn = [f.gaps, f.unclassified, f.dup, f.missingId, f.negative].filter(hasValue).reduce((a, v) => a + Number(v), 0);
  const attnParts = [hasValue(f.gaps) && Number(f.gaps) ? `${formatIntegerIN(f.gaps)} no usable rate` : "", hasValue(f.negative) && Number(f.negative) ? `${formatIntegerIN(f.negative)} negative` : "", hasValue(f.unclassified) && Number(f.unclassified) ? `${formatIntegerIN(f.unclassified)} unclassified` : "", hasValue(f.dup) && Number(f.dup) ? `${formatIntegerIN(f.dup)} duplicate` : "", hasValue(f.missingId) && Number(f.missingId) ? `${formatIntegerIN(f.missingId)} no id` : ""].filter(Boolean);
  let cells;
  const itemsCell = xsKpi(`${word === "items" ? "Items" : "Source rows"}`, f.rows != null ? formatIntegerIN(f.rows) : "Not available", hasValue(f.zero) ? `${formatIntegerIN(f.zero)} with zero quantity` : "", XS_INFO.inventoryItems);
  const valueCell = xsKpi(f.certified ? "Stock value" : "Known stock value", known, cov || "Current position", XS_INFO.inventoryValue);
  const reviewCell = xsKpi("Needs review", f.rows != null ? formatIntegerIN(attn) : "Not available", attnParts.join(" · ") || "Nothing flagged", XS_INFO.review);
  const catCell = xsKpi("Largest category", lead ? escapeHtml(lead.label) : "Not available", lead ? `${xsMoney(lead.known)}${lead.share != null ? ` · ${xsPct(lead.share)} of known value` : ""}` : "", XS_INFO.category);
  if (x.mode === "analysis") {
    const top = xsTopFigures();
    const t10 = top.state === "ok" ? xsPct(top.topShare) : top.state === "loading" ? `<span class="prd-wait" role="status">Loading…</span>` : "Not available";
    cells = [valueCell, catCell, xsKpi(`Top ${top.n || 10} items`, t10, top.state === "ok" ? `of known stock value${top.excluded ? ` · ${formatIntegerIN(top.excluded)} without a positive value left out` : ""}` : "", XS_INFO.top),
      xsKpi("Without a usable value", hasValue(f.gaps) ? formatIntegerIN(f.gaps) : "Not reported", hasValue(f.gaps) ? "Left out of the value, not zero" : "Needs the server extension", INV_EXC_INFO.no_rate)];
  } else if (x.mode === "exceptions") {
    const chk = [f.negative, f.gaps, f.missingQty, f.zero, f.unclassified, f.dup, f.missingId];
    const nFlag = chk.filter((v) => hasValue(v) && Number(v) > 0).length, nKnown = chk.filter(hasValue).length;
    cells = [itemsCell,
      xsKpi("Checks with findings", nKnown ? `${nFlag} of ${nKnown}` : "Not reported", nKnown ? `${nKnown - nFlag} clear${nKnown < chk.length ? ` · ${chk.length - nKnown} not reported` : ""}` : "Needs the server extension", XS_INFO.review),
      xsKpi("Left out of the value", hasValue(f.gaps) ? formatIntegerIN(f.gaps) : "Not reported", "No usable rate, not counted as zero", INV_EXC_INFO.no_rate)];
  } else cells = [valueCell, itemsCell, reviewCell, catCell];
  const tag = xsScopeTag(f);
  return `${xsAsOf(f, xsScopeText(f))}
    <section class="sd-panel sd-sum prd-kpis xs-kpis" role="group" aria-label="${escapeHtml(`${tag} materials figures`)}"><div class="sd-sum-body">${cells.join("")}</div></section>`;
}
const INV_EXC_INFO = {
  zero: { note: "Items with zero recorded quantity.", detail: "Zero is an observation of the stock source. It does not prove a shortage, and it is not verified physical absence while the inventory movement recovery is in progress." },
  negative: { note: "Items whose recorded quantity is below zero.", detail: "A negative balance usually means issues were recorded before receipts. Its value is signed and reduces the known total." },
  missing_quantity: { note: "Items with no recorded quantity.", detail: "No value can be shown for them." },
  no_rate: { note: "Items holding stock whose average rate is missing or not positive.", detail: "Their value is unavailable and is excluded from the known total, not counted as zero." },
  unclassified: { note: "Items without a canonical category.", detail: "They are outside Raw Material, Packing Material and Indirect Materials & Utilities." },
  duplicate: { note: "Rows that share one item identity with another row.", detail: "Counts become source rows rather than items while duplicates exist." },
  missing_identity: { note: "Rows without an item id.", detail: "They cannot be matched to the item master." },
};
const INV_EXCEPTIONS = [
  { value: "all", label: "All items" }, { value: "negative_quantity", label: "Negative quantity" }, { value: "zero_quantity", label: "Zero quantity" }, { value: "missing_quantity", label: "Quantity missing" },
  { value: "no_usable_rate", label: "No usable rate" }, { value: "unclassified", label: "Unclassified" }, { value: "duplicate_identity", label: "Duplicate identity" }, { value: "missing_identity", label: "Missing identity" },
];

// ---- Materials: top items ------------------------------------------------------------------------------------------
function xsTopFigures() {
  const x = XS.inventory;
  const an = xsAn("inventory");
  let rows, state;
  if (an) { rows = an.top || []; state = "ok"; }
  else { state = x.top.status === "ok" ? "ok" : x.top.status === "error" ? "error" : "loading"; rows = x.top.data || []; }
  if (state !== "ok") return { state, rows: [], n: 10 };
  const f = invFigures();
  // Denominator: the known signed value of the SAME scope (whole business / one category / the current selection).
  let denom = f.known;
  if (!an && x.topCat !== "all") denom = f.groups.find((g) => g.code === x.topCat)?.known ?? null;
  const t = inventoryTopShare(rows.slice(0, 10), denom);
  return { ...t, state: t.state === "ok" ? "ok" : t.state === "none" ? "none" : "nodenominator", n: Math.min(10, rows.length) || 10, denom };
}

// ---- Materials: panels ---------------------------------------------------------------------------------------------
function inventoryPanelHtml() {
  const x = XS.inventory;
  const f = invFigures();
  if (f.state === "error") return xsErrorHtml("The scope analysis could not be loaded.", x.an.error, "an-inventory");
  if (f.state !== "ok") return `<div class="inventory-status" role="status">Loading…</div>`;
  const anErr = x.an.status === "error" ? xsErrorHtml("The scope analysis could not be loaded; installed whole-business figures are shown.", x.an.error, "an-inventory") : "";
  if (x.mode === "exceptions") return anErr + inventoryExceptionsHtml(f);
  return anErr + inventoryAnalysisHtml(f);
}
function xsBarRows(items, { max, fmt, drill, lens, compact = false }) {
  return `<ul class="xs-bars${compact ? " xs-bars-compact" : ""}">${items.map((r) => {
    const w = hasValue(r.value) && max > 0 ? Math.max(0, Math.min(100, (Number(r.value) / max) * 100)) : 0;
    const inner = `<span class="xs-bar-l">${escapeHtml(r.label)}${compact && r.sub ? `<small>${escapeHtml(r.sub)}</small>` : ""}</span><span class="xs-bar-t" aria-hidden="true"><i class="${r.cls || ""}" style="width:${w.toFixed(1)}%"></i></span><span class="xs-bar-v">${escapeHtml(fmt(r))}</span>${r.sub && !compact ? `<span class="xs-bar-s">${escapeHtml(r.sub)}</span>` : ""}`;
    return `<li>${drill && r.drill ? `<button type="button" class="xs-bar-row" data-x-drill="${escapeHtml(r.drill)}" data-x-lens="${lens}" aria-label="${escapeHtml(`${r.label}: ${fmt(r)}${r.sub ? `, ${r.sub}` : ""}. Show these in the register`)}">${inner}</button>` : `<div class="xs-bar-row">${inner}</div>`}</li>`;
  }).join("")}</ul>`;
}
function inventoryAnalysisHtml(f) {
  const x = XS.inventory;
  const an = xsAn("inventory");
  const cats = categoryShares(f.groups);
  const scope = xsScopeTag(f).toLowerCase();
  const pct1 = (v) => (v != null ? xsPct(v) : "");
  // A: where the value sits. One proportional bar, a legend that drills into Stock, then the subcategories.
  const segs = cats.shareState === "ok" ? cats.rows.filter((g) => g.share > 0) : [];
  const bar = segs.length ? `<div class="xs-comp" role="img" aria-label="${escapeHtml(segs.map((g) => `${g.label} ${pct1(g.share)}`).join(", "))}">${segs.map((g) => `<i class="xs-c-${g.code}" style="width:${g.share.toFixed(2)}%" title="${escapeHtml(`${g.label}: ${pct1(g.share)}`)}"></i>`).join("")}</div>` : "";
  const legend = `<ul class="xs-cat-lg">${cats.rows.map((g) => {
    const inner = `<i class="xs-sw xs-c-${g.code}" aria-hidden="true"></i><span class="xs-cat-n">${escapeHtml(g.label)}<small>${g.count != null ? `${formatIntegerIN(g.count)} ${f.rowWord}${g.gaps ? ` · ${formatIntegerIN(g.gaps)} without a usable rate` : ""}` : ""}</small></span><b>${escapeHtml(xsMoney(g.known))}</b><em>${escapeHtml(g.share != null ? pct1(g.share) : "")}</em>`;
    return `<li>${g.count !== 0 ? `<button type="button" class="xs-cat-row" data-x-drill="category:${escapeHtml(g.code)}" data-x-lens="inventory" aria-label="${escapeHtml(`${g.label}: ${xsMoney(g.known)}${g.share != null ? `, ${pct1(g.share)}` : ""}. Show these in Stock`)}">${inner}</button>` : `<div class="xs-cat-row">${inner}</div>`}</li>`;
  }).join("")}</ul>`;
  const shareNote = cats.shareState === "ok" ? "" : `<p class="ei-note">Shares are not drawn because a category value is missing or negative.</p>`;
  let subHtml = "";
  if (an?.by_subcategory?.length) {
    const all = an.by_subcategory, shown = all;
    const mx = Math.max(0, ...all.map((s2) => Number(s2.known_value) || 0));
    subHtml = `<div class="xs-subhead"><h4 class="xs-h4">By subcategory</h4>${xsInfoBtn("By subcategory", XS_INFO.sub)}</div>${xsBarRows(shown.map((s2) => ({ label: s2.label, value: s2.known_value, cls: `xs-c-${s2.category_code}`, sub: `${formatIntegerIN(s2.rows)} ${f.rowWord}`, drill: s2.rows ? `subcategory:${s2.id}` : "" })), { max: mx, fmt: (r) => xsMoney(r.value), drill: true, lens: "inventory", compact: true })}`;
  }
  const gapsN = hasValue(f.gaps) ? Number(f.gaps) : 0;
  const gapsLink = gapsN > 0 ? `${formatIntegerIN(gapsN)} left out, no usable value · <button type="button" class="ei-text-link ei-inline-link" data-x-mode="exceptions" data-x-lens="inventory">Review</button>` : "";
  const panelA = sdPanel("Where the value sits", XS_INFO.compose, `${bar}${legend}${shareNote}${subHtml}`, { aside: gapsLink || escapeHtml(scope) });
  // B: concentration in the largest items.
  const top = xsTopFigures();
  const tabs = an ? "" : `<div class="sx-seg xs-seg" role="group" aria-label="Largest items in">${INVENTORY_CANONICAL_FILTERS.map((c) => `<button type="button" class="sx-tab${x.topCat === c.value ? " active" : ""}" data-x-topcat="${c.value}" aria-pressed="${x.topCat === c.value}">${escapeHtml(c.value === "all" ? "All" : c.value)}</button>`).join("")}</div>`;
  let topHtml;
  if (top.state === "loading") topHtml = `<div class="ei-state" role="status"><span class="table-loading-spinner" aria-hidden="true"></span> Loading the largest items…</div>`;
  else if (top.state === "error") topHtml = `<div class="ei-state error" role="alert">The largest items could not be loaded. ${escapeHtml(x.top.error)} ${xsRetryBtn("top")}</div>`;
  else if (top.state === "none") topHtml = `<div class="ei-state ei-state-unavailable" role="status">No item has a positive stock value in this scope.</div>`;
  else {
    XS_TOP_ROWS = top.rows;
    const catCode = (r) => (/^raw/i.test(r.category_label || "") ? "RM" : /^pack/i.test(r.category_label || "") ? "PM" : /^ind|^cons|^fuel/i.test(r.category_label || "") ? "IND" : "");
    const head = top.state === "ok" ? "" : `<p class="xs-conc-head">Shares are not shown because the known stock value of this scope is not positive.</p>`;
    topHtml = `${head}<table class="ei-table ei-detail-table xs-top" aria-label="Largest materials by value"><thead><tr><th scope="col" class="num">#</th>${th("Item")}${th("Stock value", true)}${th("Share", true, "Share of the known stock value of the same scope")}${th("Cumulative", true, "Running total share down the ranking")}</tr></thead><tbody>${top.rows.map((r, i) => `<tr class="prd-row" data-x-top="${i}" tabindex="0" aria-haspopup="dialog"><td class="num">${i + 1}</td><td class="xs-item" title="${escapeHtml(`${r.item_name || ""} · ${r.category_label || "Unclassified"}`)}"><i class="xs-sw xs-c-${catCode(r)}" aria-hidden="true"></i>${escapeHtml(r.item_name || "-")}</td><td class="num">${escapeHtml(formatCurrencyINR(r.stock_value))}</td><td class="num">${r.share != null ? escapeHtml(xsPct(r.share)) : "Not available"}</td><td class="num">${r.cumulative != null ? `<span class="prd-share"><span class="prd-share-t">${escapeHtml(xsPct(r.cumulative))}</span><span class="prd-share-track" aria-hidden="true"><i style="width:${Math.min(100, r.cumulative).toFixed(1)}%"></i></span></span>` : "Not available"}</td></tr>`).join("")}</tbody></table>${top.excluded ? `<p class="ei-note">${formatIntegerIN(top.excluded)} without a positive value left out.</p>` : ""}`;
  }
  const panelB = sdPanel("Largest items", XS_INFO.top, `${tabs}${topHtml}`, { aside: top.state === "ok" ? `<b>${escapeHtml(xsPct(top.topShare))}</b> of known value in the top ${formatIntegerIN(top.rows.length)}` : "" });
  const limits = an ? "" : `<p class="ei-note xs-limits">Subcategory breakdowns, totals that follow the search and filters, and exception lists need a server extension that is not installed. Nothing here is estimated from loaded pages.</p>`;
  return `<div class="xs-panel xs-an"><div class="xs-an-grid">${panelA}${panelB}</div>${limits}</div>`;
}
function inventoryExceptionsHtml(f) {
  const cap = xsCap("inventory");
  const total = hasValue(f.rows) && Number(f.rows) > 0 ? Number(f.rows) : 0;
  const row = (label, n, info, tone, filter) => {
    const known = hasValue(n), num = known ? Number(n) : 0, flagged = known && num > 0;
    const w = flagged && total ? Math.max(3, Math.min(100, (num / total) * 100)) : 0;
    const figure = !known ? `<span class="xs-ex-n xs-ex-na">Not reported</span>` : flagged ? `<span class="xs-ex-n">${formatIntegerIN(num)}</span>` : `<span class="xs-ex-n xs-ex-clear"><span aria-hidden="true">&#10003;</span> Clear</span>`;
    const body = `<i class="xs-dot xs-t-${flagged ? tone : "ok"}" aria-hidden="true"></i><span class="xs-ex-t"><b>${escapeHtml(label)}</b><small>${escapeHtml(info.note)}</small></span><span class="xs-ex-bar" aria-hidden="true"><i class="xs-t-${tone}" style="width:${w.toFixed(1)}%"></i></span>${figure}`;
    const aria = known ? `${label}: ${flagged ? formatIntegerIN(num) : "none"}` : `${label}: not reported`;
    return flagged && cap && filter
      ? `<li><button type="button" class="xs-ex-row" data-x-drill="exception:${filter}" data-x-lens="inventory" title="${escapeHtml(info.detail)}" aria-label="${escapeHtml(`${aria}. Show these items in Stock`)}">${body}<span class="xs-ex-go" aria-hidden="true">&rsaquo;</span></button></li>`
      : `<li><div class="xs-ex-row xs-ex-static${flagged ? "" : " xs-ex-quiet"}" title="${escapeHtml(info.detail)}" aria-label="${escapeHtml(aria)}">${body}<span class="xs-ex-go" aria-hidden="true"></span></div></li>`;
  };
  const qty = [
    ["Negative quantity", f.negative, INV_EXC_INFO.negative, "danger", "negative_quantity"],
    ["No usable rate", f.gaps, INV_EXC_INFO.no_rate, "warn", "no_usable_rate"],
    ["Quantity missing", f.missingQty, INV_EXC_INFO.missing_quantity, "warn", "missing_quantity"],
    ["Zero quantity", f.zero, INV_EXC_INFO.zero, "info", "zero_quantity"],
  ];
  const ident = [
    ["Unclassified", f.unclassified, INV_EXC_INFO.unclassified, "warn", "unclassified"],
    ["Duplicate identity rows", f.dup, INV_EXC_INFO.duplicate, "warn", "duplicate_identity"],
    ["Missing item id", f.missingId, INV_EXC_INFO.missing_identity, "warn", "missing_identity"],
  ];
  const flaggedN = (list) => list.filter((r) => hasValue(r[1]) && Number(r[1]) > 0).length;
  const aside = (list) => `${flaggedN(list)} of ${list.length} flagged`;
  const identClear = ident.every((r) => hasValue(r[1]) && Number(r[1]) === 0);
  const list = (rows) => `<ul class="xs-ex-list">${rows.map((r) => row(...r)).join("")}</ul>`;
  const clean = [f.negative, f.gaps, f.unclassified, f.dup, f.missingId].every((v) => hasValue(v) && Number(v) === 0);
  const panelQ = sdPanel("Quantity and value", XS_INFO.excQty, list(qty), { aside: aside(qty) });
  const panelI = sdPanel("Classification and identity", XS_INFO.excId, `${list(ident)}${identClear ? `<p class="xs-ex-ok" role="status">Every item has a category and a unique item id.</p>` : ""}`, { aside: aside(ident) });
  return `<div class="xs-panel xs-an"><div class="xs-an-grid xs-ex-grid">${panelQ}${panelI}</div>
    ${clean ? `<p class="ei-note" role="status">No quantity, valuation, classification or identity point is flagged in this scope.</p>` : ""}
    <p class="ei-note">Zero quantity is an observation of the stock source, not proof of a shortage, and the inventory movement recovery is still in progress. ${cap ? "Select a flagged row to open those items in Stock." : "Lists of the affected items, negative and missing quantities need a server extension that is not installed; the counts above are the installed summary."}</p></div>`;
}

// ---- Materials: register -------------------------------------------------------------------------------------------
const xsToneBadge = (s, extra = "") => `<span class="xs-badge xs-t-${s.tone}"${s.note ? ` title="${escapeHtml(s.note)}"` : ""}><i aria-hidden="true"></i>${escapeHtml(s.label)}${extra}</span>`;
function xsSortHead(p, label, num, title) {
  const spec = XS_HEAD_SORT[p][label];
  const x = XS[p];
  if (!spec || !xsCap(p)) return th(label, num, title);
  const active = spec.indexOf(x.sort);
  const next = spec[(active + 1) % spec.length];
  const cur = active >= 0;
  const dir = cur ? (x.sort.endsWith("_asc") ? "ascending" : "descending") : "none";
  return `<th class="${num ? "num " : ""}xs-sortable" scope="col" aria-sort="${dir}"${title ? ` title="${escapeHtml(title)}"` : ""}><button type="button" class="xs-sort" data-x-sort="${next}" data-x-lens="${p}">${escapeHtml(label)}<span class="xs-sort-ind" aria-hidden="true">${cur ? (dir === "ascending" ? "▲" : "▼") : ""}</span></button></th>`;
}
function inventoryTableHtml(rows) {
  const hasUom = rows.some((r) => r.uom);
  return `<table class="inventory-table ei-detail-table" aria-label="Materials stock" data-card-title="1">
    <thead><tr>${xsSortHead("inventory", "Item")}${th("Category")}${xsSortHead("inventory", "Quantity", true)}${xsSortHead("inventory", "Average rate", true)}${xsSortHead("inventory", "Stock value", true, "Quantity x average rate; unavailable when the quantity is unknown or the rate is missing or not positive")}${th("Status")}</tr></thead>
    <tbody>${rows.map((row, i) => {
      const flags = inventoryRowFlags(row);
      const s = flags[0];
      const uom = hasUom && row.uom ? ` <span class="xs-uom">${escapeHtml(row.uom)}</span>` : "";
      return `<tr class="prd-row" data-x-i="${i}" tabindex="0" aria-haspopup="dialog">
        <td class="xs-item" title="${escapeHtml(row.item_name || "")}">${escapeHtml(row.item_name || "-")}<span class="xs-code" data-card-skip>${escapeHtml(row.code || "No code")}</span></td>
        <td>${escapeHtml(row.category_label || "Unclassified")}</td>
        <td class="num">${escapeHtml(orWord(row.qty_value, formatNumberIN))}${uom}</td>
        <td class="num">${escapeHtml(orWord(row.avg_rate_value, formatCurrencyINR, "No rate"))}</td>
        <td class="num">${escapeHtml(orWord(row.stock_value, formatCurrencyINR))}</td>
        <td>${s.key === "ok" ? "" : `${xsToneBadge(s)}${flags.length > 1 ? ` <span class="xs-more" title="${escapeHtml(flags.map((x) => x.label).join(", "))}">+${flags.length - 1}</span>` : ""}`}</td>
      </tr>`;
    }).join("")}</tbody></table>`;
}

// ---- Finished goods: filters ---------------------------------------------------------------------------------------
function fgFilterOptions() {
  const base = [{ value: "all", label: "All" }, { value: "zero_stock", label: "Zero stock" }, { value: "below_1_month", label: "Below 1 month" }, { value: "one_to_three_months", label: "1 to 3 months" }];
  if (xsCap("fg")) return [...base, { value: "three_to_six_months", label: "3 to 6 months" }, { value: "above_6_months", label: "Above 6 months" }, { value: "cover_unavailable", label: "Cover not available" }, { value: "negative_stock", label: "Negative stock" }, { value: "shaded", label: "Same IK/OK MRP" }];
  return [...base, { value: "above_6_months", label: "Above 6 months" }, { value: "normal", label: "Normal (3 to 6 months, or no cover figure)" }, { value: "shaded", label: "Same IK/OK MRP" }];
}

// ---- Finished goods: KPI strip ---------------------------------------------------------------------------------------
function fgSummaryHtml(L) {
  const wait = summaryState(L, "Loading finished goods summary...");
  const f = fgFigures();
  if (f.state === "missing") return `<div class="ei-state ei-state-unavailable" role="status">No finished goods summary is available.</div>`;
  if (f.state === "loading" && !wait) return xsLoadingHtml("Loading the scope figures…");
  if (f.state === "error" && !wait) return xsErrorHtml("The scope figures could not be loaded.", XS.fg.an.error, "an-fg");
  if (f.state !== "ok") return wait || "";
  const s = f.summary || {};
  const st = f.statuses;
  const sc = (k) => st?.find((r) => r.key === k)?.skus;
  const zero = st ? sc("ZERO_STOCK") : s.zero_stock_sku_count;
  const below = st ? sc("BELOW_1_MONTH") : s.below_1_month_cover_count;
  const noCover = st ? sc("COVER_UNAVAILABLE") : null;
  const valueSub = f.source === "scope" && !hasValue(f.value) ? "Incomplete: some stock is unavailable" : "Manufactured active + held traded · IK, KKD, OK";
  const cells = [
    xsKpi("SKUs", orWord(f.skus, formatIntegerIN), f.withStock != null ? `${formatIntegerIN(f.withStock)} hold stock${f.skusTraded ? ` · ${formatIntegerIN(f.skusTraded)} traded` : ""}` : "Product packs in the position", XS_INFO.fgSkus),
    xsKpi("Stock value", orWord(f.value, formatCurrencyINR, "Not available"), valueSub, XS_INFO.fgValue),
    xsKpi("Zero stock", orWord(zero, formatIntegerIN), "Confirmed zero in every location", XS_INFO.fgZero),
    xsKpi("Below 1 month cover", orWord(below, formatIntegerIN), hasValue(noCover) && Number(noCover) ? `${formatIntegerIN(noCover)} more without a cover figure` : "SKUs with stock, cover under 1 month", XS_INFO.fgBelow1),
  ];
  return `${xsAsOf(f, xsScopeText(f), fgGapsHtml(f), "Period transfers into finished goods are reported in Production Performance.")}
    <section class="sd-panel sd-sum prd-kpis xs-kpis" role="group" aria-label="${escapeHtml(`${xsScopeTag(f)} finished goods figures`)}"><div class="sd-sum-body">${cells.join("")}</div></section>`;
}

// ---- Finished goods: coverage --------------------------------------------------------------------------------------
function fgCoverageSegments() {
  const f = fgFigures();
  if (f.state !== "ok") return null;
  if (f.statuses) {
    const rows = FG_COVER.map((c) => { const r = f.statuses.find((x) => x.key === c.key); return r ? { key: c.key, label: c.label, tone: c.tone, count: Number(r.skus), value: hasValue(r.stock_value) ? Number(r.stock_value) : null, filter: c.filter } : null; }).filter(Boolean);
    const sum = rows.reduce((a, r) => a + r.count, 0);
    return { rows, total: Number(f.skus), exact: sum === Number(f.skus), source: "scope", withValue: true };
  }
  const s = f.summary;
  if (!s || !["sku_count", "zero_stock_sku_count", "below_1_month_cover_count", "above_6_month_cover_count"].every((k) => hasValue(s[k]))) return null;
  const has13 = hasValue(s.one_to_three_month_cover_count);
  const listed = Number(s.zero_stock_sku_count) + Number(s.below_1_month_cover_count) + Number(s.above_6_month_cover_count) + (has13 ? Number(s.one_to_three_month_cover_count) : 0);
  const rest = Number(s.sku_count) - listed;
  if (rest < 0) return null;
  const rows = [
    { key: "ZERO_STOCK", label: "Zero stock", tone: "danger", count: Number(s.zero_stock_sku_count), filter: "zero_stock" },
    { key: "BELOW_1_MONTH", label: "Below 1 month", tone: "warn", count: Number(s.below_1_month_cover_count), filter: "below_1_month" },
    ...(has13 ? [{ key: "ONE_TO_THREE_MONTHS", label: "1 to 3 months", tone: "info", count: Number(s.one_to_three_month_cover_count), filter: "" }] : []),
    { key: "ABOVE_6_MONTHS", label: "Above 6 months", tone: "high", count: Number(s.above_6_month_cover_count), filter: "above_6_months" },
    { key: "OTHER", label: has13 ? "Other" : "Other (1 to 6 months or no cover figure)", tone: "muted", count: rest, filter: "", note: "SKUs not in the four statuses above: cover of 3 to 6 months, no cover figure, or 1 to 3 months held only in OK. The installed summary does not split them." },
  ];
  return { rows, total: Number(s.sku_count), exact: true, source: "summary", withValue: false };
}
function fgCoverageHtml() {
  const f0 = fgFigures();
  if (f0.state === "error") return xsErrorHtml("The scope analysis could not be loaded.", XS.fg.an.error, "an-fg");
  if (f0.state === "loading") return xsLoadingHtml("Loading the cover statuses…");
  const seg = fgCoverageSegments();
  if (!seg) return `<div class="ei-state ei-state-unavailable" role="status">Cover statuses are not available from the summary, so no chart is drawn.</div>`;
  const an = XS.fg.an;
  const err = an.status === "error" ? xsErrorHtml("The scope analysis could not be loaded; installed whole-business figures are shown.", an.error, "an-fg") : "";
  const total = seg.total;
  const bar = seg.exact && total > 0 ? `<div class="xs-stack" role="img" aria-label="${escapeHtml(`SKUs by cover status: ${seg.rows.map((r) => `${r.label} ${formatIntegerIN(r.count)}`).join(", ")}`)}">${seg.rows.filter((r) => r.count > 0).map((r) => `<span class="xs-seg xs-t-${r.tone}" style="flex:${r.count} 1 0" title="${escapeHtml(`${r.label}: ${formatIntegerIN(r.count)} SKUs`)}"></span>`).join("")}</div>` : "";
  const list = `<ul class="xs-legend">${seg.rows.map((r) => {
    const pct = total > 0 ? xsPct((r.count / total) * 100) : "";
    const drill = r.filter && r.count > 0 && fgFilterOptions().some((o) => o.value === r.filter);
    const inner = `<span class="xs-lg-l"><i class="xs-dot xs-t-${r.tone}" aria-hidden="true"></i>${escapeHtml(r.label)}${r.note ? ` ${xsInfoBtn(r.label, { note: r.note, detail: "" })}` : ""}</span><span class="xs-lg-n">${formatIntegerIN(r.count)}</span><span class="xs-lg-p">${pct}</span>${seg.withValue ? `<span class="xs-lg-v">${escapeHtml(xsMoney(r.value, "Not available"))}</span>` : ""}<span class="xs-lg-go" aria-hidden="true">${drill ? "&rsaquo;" : ""}</span>`;
    return `<li>${drill ? `<button type="button" class="xs-lg-row" data-x-drill="status:${r.filter}" data-x-lens="fg" aria-label="${escapeHtml(`${r.label}: ${formatIntegerIN(r.count)} SKUs${pct ? `, ${pct}` : ""}. Show these SKUs in the register`)}">${inner}</button>` : `<div class="xs-lg-row">${inner}</div>`}</li>`;
  }).join("")}</ul>`;
  const note = seg.source === "summary"
    ? "Whole business. The installed summary counts SKUs per status; stock value per status, the 3 to 6 month and no-cover split, and totals that follow the search need the server extension."
    : `${xsScoped("fg") ? "Current selection." : "Whole business."} Each SKU is in one status.`;
  const gapNote = ""; // the data-completeness note already sits above the figures (renderListSummary)
  const cardA = sdPanel("SKUs by months of stock", XS_INFO.fgCover, `${bar}${seg.exact ? "" : `<p class="ei-note" role="alert">The statuses do not add up to the SKU total, so no chart is drawn.</p>`}<div class="xs-lg-head" aria-hidden="true"><span></span><span>SKUs</span><span>Share</span>${seg.withValue ? "<span>Stock value</span>" : ""}<span></span></div>${list}<p class="ei-note">${escapeHtml(note)}${seg.rows.some((r) => r.filter && r.count > 0) ? " Select a › row to open it in Stock." : ""}</p>`, { aside: `${formatIntegerIN(total)} SKUs` });
  return `<div class="xs-panel xs-an">${err}<div class="xs-an-grid xs-cov-grid">${cardA}${seg.source === "scope" ? fgReconHtml() : ""}</div></div>`;
}
// ---- Finished goods: whole-business stock reconciliation ---------------------------------------------------------------
const FG_RECON_CLS = { active: "ok", inactive: "warn", other: "info", unclassified: "danger" };
function fgReconHtml() {
  const x = XS.fg;
  const card = (body) => `<div class="xs-recon" aria-label="Whole-business stock reconciliation">${sdPanel("Stock reconciliation", XS_INFO.fgRecon, body, { aside: "whole business · not affected by search or filters" })}</div>`;
  const w = fgWhole();
  if (w.state === "loading") return card(xsLoadingHtml("Loading the whole-business reconciliation…"));
  if (w.state === "error") return card(xsErrorHtml("The reconciliation could not be loaded.", x.wb.error || x.an.error, "wb-fg"));
  const ev = w.data?.whole_business_stock_evidence;
  if (!ev) return card(`<div class="ei-state ei-state-unavailable" role="status">The server does not report whole-business stock evidence, so stock held outside active SASV SKUs is not shown and no reconciliation is attempted.</div>`);
  const r = fgReconciliation(ev, w.data?.scope?.stock_value?.overall, w.data?.scope?.stock_value_by_origin);
  const show = r.parts.filter((p) => p.key !== "unclassified" || p.value === null || Number(p.value) !== 0 || Number(p.rows) > 0);
  const money = (v) => (v === null ? "Unavailable" : formatCurrencyINR(v));
  const rowsTxt = (p) => (p.key === "active" || p.rows === null || p.rows === 0 ? "" : `${formatIntegerIN(p.rows)} stock ${Number(p.rows) === 1 ? "line" : "lines"}`);
  // The origin split sits on its own line under the commercial line, so a long label never competes with the figures.
  const split = (p) => (p.key === "active" && r.origin.manufactured !== null && r.origin.traded !== null ? `<span class="xs-rc-split">Manufactured ${escapeHtml(money(r.origin.manufactured))} + traded ${escapeHtml(money(r.origin.traded))}</span>` : "");
  const stack = r.stackable ? `<div class="xs-stack" role="img" aria-label="${escapeHtml(`Reported godown stock by classification: ${show.filter((p) => p.value > 0).map((p) => `${p.label} ${formatCurrencyINR(p.value)}`).join(", ")}`)}">${show.filter((p) => p.value > 0).map((p) => `<span class="xs-seg xs-t-${FG_RECON_CLS[p.key]}" style="flex:${p.value} 1 0" title="${escapeHtml(`${p.label}: ${formatCurrencyINR(p.value)}`)}"></span>`).join("")}</div>` : "";
  const lines = show.map((p) => `<li class="xs-rc-row"><span class="xs-lg-l"><i class="xs-dot xs-t-${FG_RECON_CLS[p.key]}" aria-hidden="true"></i>${escapeHtml(p.label)} ${xsInfoBtn(p.label, { note: p.note, detail: "" })}${split(p)}</span><span class="xs-lg-v">${escapeHtml(money(p.value))}</span><span class="xs-rc-s">${escapeHtml(rowsTxt(p))}${r.stackable && p.value > 0 && r.total > 0 ? `${rowsTxt(p) ? " · " : ""}${escapeHtml(xsPct((p.value / r.total) * 100))}` : ""}</span></li>`).join("");
  const diff = r.calculable
    ? (r.reconciled ? `<span class="xs-badge xs-t-ok"><i aria-hidden="true"></i>Reconciled</span> <span class="xs-rc-d">Components add up to the reported total.</span>` : `<span class="xs-badge xs-t-danger"><i aria-hidden="true"></i>Difference ${escapeHtml(formatCurrencyINR(r.difference))}</span> <span class="xs-rc-d">The components do not add up to the reported total; the source needs review.</span>`)
    : `<span class="xs-badge xs-t-muted"><i aria-hidden="true"></i>Not calculated</span> <span class="xs-rc-d">${escapeHtml(`Evidence is incomplete: ${r.reasons.join("; ") || "the source did not report enough"}.`)}</span>`;
  return card(`${stack}
    <ul class="xs-rc">${lines}<li class="xs-rc-row xs-rc-total"><span class="xs-lg-l">Total reported godown stock</span><span class="xs-lg-v">${escapeHtml(money(r.total))}</span><span class="xs-rc-s">${ev.as_of ? escapeHtml(`as at ${xsWhen(ev.as_of)}`) : ""}</span></li></ul>
    <p class="xs-rc-diff" role="status">${diff}</p>
    ${r.originConsistent === false || r.originSumsToActive === false ? `<p class="ei-note" role="status">The origin split does not agree with the reported traded stock or the commercial total; treat the split as unconfirmed.</p>` : ""}
    <p class="ei-note">Traded stock is held for resale, is part of the commercial position and has no manufacturing cover. Other manufacturing unit products are not SASV products and are outside SASV demand coverage.</p>`);
}

// ---- Finished goods: register + distribution --------------------------------------------------------------------------
function fgLocationHtml() {
  const f = fgFigures();
  if (f.state !== "ok") return "";
  const t = fgLocationTotals(f.flat);
  if (!t) return "";
  const hasFc = t.rows.some((r) => r.forecast !== null);
  const detail = `IK, KKD and OK are the stock source's own locations; IK is reported separately from KKD.${t.reconciles ? "" : " Shares are not shown because a location value is unavailable or the locations do not add up to the overall value."}${hasFc ? "" : " Forecast by location needs the server extension."} Units are mixed pack units and are shown per location only.`;
  const tile = (r) => {
    const drill = xsCap("fg") && r.value !== null;
    const sub = [r.units !== null ? `${formatNumberIN(r.units)} units` : "", hasFc && r.forecast !== null ? `forecast ${formatNumberIN(r.forecast)}` : ""].filter(Boolean).join(" · ");
    const w = r.value !== null && t.max > 0 ? Math.max(0, Math.min(100, (Number(r.value) / t.max) * 100)) : 0;
    const body = `<span class="xs-lt-l">${escapeHtml(r.label)}</span><span class="xs-lt-v">${escapeHtml(xsMoney(r.value))}</span><span class="xs-lt-s">${r.share != null ? escapeHtml(xsPct(r.share)) : ""}</span><span class="xs-lt-b" aria-hidden="true"><i class="xs-loc-${r.key}" style="width:${w.toFixed(1)}%"></i></span><span class="xs-lt-u">${escapeHtml(sub)}</span>`;
    return drill
      ? `<button type="button" class="xs-lt xs-lt-${r.key}" title="${escapeHtml(sub)}" data-x-drill="location:${r.key}" data-x-lens="fg" aria-label="${escapeHtml(`${r.label}: ${xsMoney(r.value)}${r.units !== null ? `, ${formatNumberIN(r.units)} units` : ""}. Show these SKUs in Stock`)}">${body}<span class="xs-lt-go" aria-hidden="true">&rsaquo;</span></button>`
      : `<div class="xs-lt xs-lt-${r.key} xs-lt-static" title="${escapeHtml(sub)}">${body}</div>`;
  };
  return `<section class="xs-loc" aria-label="Stock value by location"><div class="xs-loc-head"><b>Stock value by location</b><small>${escapeHtml(xsScopeTag(f).toLowerCase())}</small>${xsInfoBtn("Stock value by location", { note: "Stock value of the selected SKUs in each stock location.", detail })}</div><div class="xs-lt-row">${t.rows.map(tile).join("")}</div></section>`;
}
const HEAT_SHORT = { unreported: "Unavailable", negative: "Negative", none: "Zero stock", noforecast: "No forecast", zeroforecast: "Zero forecast", nocover: "No cover" };
// Months of stock for a SKU row, or the reason there is none (a missing or zero forecast is not a cover figure of zero).
function fgMosText(row, k = "overall") {
  if (hasValue(row[`mos_${k}`])) return formatNumberIN(row[`mos_${k}`]);
  const st = row[`stock_${k}`], fc = row[`forecast_${k}`];
  if (!hasValue(st)) return "Stock unavailable";
  if (!hasValue(fc)) return row.is_traded_product === true ? "Not applicable (traded)" : "Forecast unavailable";
  if (Number(fc) <= 0) return "Zero forecast";
  return "Not calculated";
}
// Origin of the displayed SKUs: one bounded read of the existing authorised products table (id, is_traded_product) for the distinct
// product ids shown or exported. The register RPC carries no origin flag. Unknown (absent, denied or failed) stays unknown: it is never
// inferred from COVER_UNAVAILABLE and never defaulted.
const FG_ORIGIN_CHUNK = 150;
async function fgAttachOrigin(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const ids = [...new Set(list.map((r) => Number(r?.product_id)).filter((n) => Number.isFinite(n)))];
  if (!ids.length) return;
  const known = new Map();
  for (let i = 0; i < ids.length; i += FG_ORIGIN_CHUNK) {
    const r = await settle(supabase.from("products").select("id,is_traded_product").in("id", ids.slice(i, i + FG_ORIGIN_CHUNK)));
    if (r.error || !Array.isArray(r.data)) return; // denied or failed: origin stays unknown for every row
    for (const x of r.data) if (typeof x.is_traded_product === "boolean") known.set(Number(x.id), x.is_traded_product);
  }
  for (const row of list) { const f = known.get(Number(row?.product_id)); if (typeof f === "boolean") row.is_traded_product = f; }
}
function heatCell(row, k) {
  const c = locationCover(row[`stock_${k}`], row[`forecast_${k}`], row[`mos_${k}`]);
  const txt = locationCoverIsNumeric(c) ? formatNumberIN(c.mos) : HEAT_SHORT[c.key] || c.label;
  return `<td class="xs-heat-cell"><span class="xs-heat xs-h-${c.band}" title="${escapeHtml(`${c.label}${c.stock !== null ? ` · stock ${formatNumberIN(c.stock)}` : ""}${hasValue(row[`forecast_${k}`]) ? ` · forecast ${formatNumberIN(row[`forecast_${k}`])}` : " · forecast unavailable"}`)}"><b>${escapeHtml(txt)}</b></span></td>`;
}
function fgTableHtml(rows) {
  const dist = XS.fg.mode === "distribution";
  const name = (row) => `<td class="xs-item" title="${escapeHtml([row.item, pack(row), row.classification].filter(Boolean).join(" · "))}">${escapeHtml(row.item || "-")}${pack(row) ? `<span class="xs-code" data-card-skip>${escapeHtml(pack(row))}</span>` : ""}${row.is_traded_product === true ? `<span class="xs-code" data-card-skip title="Traded product (bought-in goods)">Traded</span>` : ""}</td>`;
  const pack = (row) => [row.pack_size, row.uom].filter((v) => v != null && String(v).trim() !== "").join(" ");
  if (dist) {
    return `<div class="xs-heat-legend" aria-label="Months of stock per location" title="Months of stock per location. Unavailable, zero and missing-forecast cells are not zero months.">${[["b1", "Below 1"], ["b2", "1 to 3"], ["b3", "3 to 6"], ["b4", "Above 6"], ["none", "Zero stock (confirmed)"], ["x", "Stock unavailable"], ["nocover", "Forecast unavailable or zero"]].map(([b, t]) => `<span><i class="xs-heat xs-h-${b}" aria-hidden="true"></i>${t}</span>`).join("")}</div>
    <table class="fg-table ei-detail-table xs-dist" aria-label="Finished goods distribution"><thead><tr>${th("Item")}<th scope="col" class="xs-packcol">Pack</th>${th("IK", true)}${th("KKD", true)}${th("OK", true)}${th("Overall", true)}${th("Stock Value", true)}</tr></thead>
    <tbody>${rows.map((row, i) => `<tr class="prd-row" data-x-i="${i}" tabindex="0" aria-haspopup="dialog">${name(row)}<td class="xs-packcol">${escapeHtml(pack(row) || "-")}</td>${heatCell(row, "ik")}${heatCell(row, "kkd")}${heatCell(row, "ok")}${heatCell(row, "overall")}<td class="num">${escapeHtml(orWord(row.stock_value_overall, formatCurrencyINR, "Unavailable"))}</td></tr>`).join("")}</tbody></table>`;
  }
  return `<table class="fg-table ei-detail-table" aria-label="Finished goods stock"><thead><tr>${xsSortHead("fg", "Item")}<th scope="col" class="xs-packcol">Pack</th>${xsSortHead("fg", "Stock", true)}${xsSortHead("fg", "Forecast", true)}${xsSortHead("fg", "MOS", true, "Months of stock: stock divided by forecast")}${xsSortHead("fg", "Stock Value", true)}${th("Status")}</tr></thead>
    <tbody>${rows.map((row, i) => { const s = fgRowStatus(row); return `<tr class="prd-row" data-x-i="${i}" tabindex="0" aria-haspopup="dialog">${name(row)}<td class="xs-packcol">${escapeHtml(pack(row) || "-")}</td><td class="num">${escapeHtml(orWord(row.stock_overall, formatNumberIN, "Unavailable"))}</td><td class="num">${escapeHtml(orWord(row.forecast_overall, formatNumberIN, row.is_traded_product === true ? "Not applicable" : "Unavailable"))}</td><td class="num">${escapeHtml(fgMosText(row))}</td><td class="num">${escapeHtml(orWord(row.stock_value_overall, formatCurrencyINR, "Unavailable"))}</td><td>${xsToneBadge(s)}</td></tr>`; }).join("")}</tbody></table>`;
}

// ---- details ---------------------------------------------------------------------------------------------------------
function openStockDetail(p, row, trigger) {
  if (!row) return;
  if (p === "inventory") {
    const s = inventoryRowFlags(row);
    const sub = formatInventoryClassification(row);
    const f = invFigures();
    const pairs = [
      ["Code", row.code || "Not recorded"], ["Category", row.category_label || "Unclassified"], ["Classification", sub || "Not recorded"], ["Source", row.source_label || "Not recorded"],
      ["Quantity used for valuation", `${orWord(row.qty_value, formatNumberIN)}${row.uom ? ` ${row.uom}` : ""}`], ["Unit", row.uom ? `${row.uom} (the item's canonical default unit)` : xsCap("inventory") ? "Not recorded for this item" : "Not reported by the installed contract"],
      ["Average rate", orWord(row.avg_rate_value, formatCurrencyINR, "No rate")], ["Stock value", orWord(row.stock_value, formatCurrencyINR)],
      ["Value basis", "Quantity x average rate. Unavailable (not zero) when the quantity is unknown or the rate is missing or not positive."],
      ["Status", s.map((x) => `${x.label}: ${x.note}`).join(" ")],
      ["Position", (() => { const d = f.sourceDates && row.source_kind ? f.sourceDates[row.source_kind] : null; return d ? `${row.source_label || "Source"} stock snapshot as at ${formatDateIN(d)}` : f.asOf ? `As at ${xsWhen(f.asOf)}` : f.reportDate ? `Report date ${formatDateIN(f.reportDate)}; the snapshot date of this source is not reported` : "Current stock position"; })()],
      ["Movement history", "Not shown here. This is the current position only."],
    ];
    const stockId = Number(row.inv_stock_item_id);
    const hasStockId = Number.isSafeInteger(stockId) && stockId > 0;
    openPanelDialog({
      title: row.item_name || "Material", trigger, rows: pairs,
      hostHtml: hasStockId ? '<p class="ei-note" data-operational-stock role="status"></p>' : "",
    });
    if (hasStockId) {
      const stock = REC_OPEN.overlay.querySelector("[data-operational-stock]");
      void renderOperationalStock(stock, "executive-mis-dashboard", stockId);
    }
    return;
  }
  const s = fgRowStatus(row);
  const fig = fgFigures();
  const whole = hasValue(row.stock_value_overall) ? Number(row.stock_value_overall) : null;
  const locRow = (l) => {
    const c = locationCover(row[`stock_${l.key}`], row[`forecast_${l.key}`], row[`mos_${l.key}`]);
    const v = hasValue(row[`stock_value_${l.key}`]) ? Number(row[`stock_value_${l.key}`]) : null;
    const share = whole && whole > 0 && v !== null && v >= 0 ? Math.min(100, (v / whole) * 100) : null;
    return `<tr><th scope="row" title="${escapeHtml(l.note)}">${l.label}</th><td class="num">${escapeHtml(orWord(row[`stock_${l.key}`], formatNumberIN, "Unavailable"))}</td><td class="num">${escapeHtml(orWord(row[`forecast_${l.key}`], formatNumberIN, "Unavailable"))}</td><td><span class="xs-heat xs-h-${c.band}"><b>${escapeHtml(locationCoverIsNumeric(c) ? formatNumberIN(c.mos) : c.label)}</b></span></td><td class="num">${escapeHtml(orWord(v, formatCurrencyINR, "Unavailable"))}${share !== null ? `<span class="prd-share-track xs-track" aria-hidden="true"><i style="width:${share.toFixed(1)}%"></i></span>` : ""}</td></tr>`;
  };
  const packText = [row.pack_size, row.uom].filter((v) => v != null && String(v).trim() !== "").join(" ");
  const stat = (k, v, cls = "") => `<div class="xs-dstat ${cls}"><span>${k}</span><b>${escapeHtml(v)}</b></div>`;
  const asAt = fig.asOf ? `Stock position as at ${xsWhen(fig.asOf)}.` : fig.reportDate ? `Report date ${formatDateIN(fig.reportDate)}; the stock source records no as-at date.` : "";
  const noteLine = `Pack units. Months of stock is stock divided by forecast. A missing figure is unavailable, not zero; a location with zero stock or no usable forecast has no cover figure, and totals appear only when every location is known. ${asAt}`;
  const meta = [row.sku_id != null ? `SKU ${row.sku_id}` : "", row.product_id != null ? `product ${row.product_id}` : "", row.shade_flag === true ? "Same IK and OK MRP" : ""].filter(Boolean).join(" · ");
  const html = `<div class="xs-dhead xs-t-${s.tone}"><span class="xs-dstatus"><i aria-hidden="true"></i>${escapeHtml(s.label)}</span>${packText ? `<span class="xs-dpack">${escapeHtml(packText)}</span>` : ""}${row.classification ? `<span class="xs-dclass">${escapeHtml(row.classification)}</span>` : ""}</div>
    <div class="xs-dstats">${stat("Stock", orWord(row.stock_overall, formatNumberIN, "Unavailable"))}${stat("Forecast", orWord(row.forecast_overall, formatNumberIN, "Unavailable"))}${stat("Months of stock", fgMosText(row), `xs-t-${s.tone} xs-dtone`)}${stat("Stock value", orWord(row.stock_value_overall, formatCurrencyINR, "Unavailable"), "xs-dval")}</div>
    <p class="prd-kicker xs-dkick">By location</p>
    <table class="xs-loc-tbl" aria-label="Stock by location"><thead><tr><th scope="col">Location</th><th scope="col" class="num">Stock</th><th scope="col" class="num">Forecast</th><th scope="col">Months of stock</th><th scope="col" class="num">Stock value</th></tr></thead><tbody>${FG_LOCATIONS.map(locRow).join("")}</tbody></table>
    <p class="xs-dmeta-line">${escapeHtml(noteLine)}</p>${meta ? `<p class="xs-dmeta-line">${escapeHtml(meta)}</p>` : ""}`;
  openPanelDialog({ title: row.item || "SKU", trigger, wide: true, hostHtml: html });
}
let XS_TOP_ROWS = [];

// ---- export (complete filtered scope only, from the server; never from loaded pages) -----------------------------------
const XS_EXPORT_NAME = { inventory: "materials-stock", fg: "finished-goods-stock" };
// The API returns at most about 1,000 rows per response, and the paged RPC serves at most 100 rows a page, so a complete export is read as
// bounded, deterministically ordered pages (stable sort, identity tie-breaks) under ONE frozen scope. It is accepted only after it is verified:
// the same stated total on every page, full pages, unique identities, a count equal to the total, a scope fingerprint (snapshot dates,
// counts, known value) that is identical before and after, and a value total equal to the server's scope analytics. Otherwise no file.
const XS_EXPORT_PAGE = 100, XS_EXPORT_PARALLEL = 4;
const xsFingerprint = (p, an) => (p === "inventory"
  ? JSON.stringify([an?.as_of ?? null, an?.source_dates ?? null, an?.scope?.rows ?? null, an?.scope?.known_value ?? null])
  : JSON.stringify([an?.as_of ?? null, an?.scope?.skus ?? null, an?.scope?.stock_value?.overall ?? null, an?.scope?.missing_stock_cells ?? null, an?.scope?.missing_forecast_cells ?? null]));
async function xsExport(p) {
  const x = XS[p], L = LISTS[p];
  if (!xsCap(p) || x.exporting) return;
  x.exporting = true;
  x.note = "Preparing the export…";
  renderStockExportState(p);
  // Freeze everything that defines the scope, so a later filter change cannot mix into this file.
  const frozen = { chips: xsScopeChips(p).map(([, t]) => t).join("; ") || "Whole business", mode: STOCK_MODES[p].find((m) => m.value === x.mode)?.label || "", sort: (XS_SORTS[p].find(([v]) => v === x.sort) || [])[1] || x.sort };
  const pageArgs = L.args({ ...L.st, offset: 0, size: XS_EXPORT_PAGE });
  const scopeArgs = xsScopeArgs(p);
  const fail = (msg) => { throw Object.assign(new Error(msg), { xsExport: true }); };
  const settleOk = async (call, what) => { const r = await settle(call); if (r.error) { if (isPermissionDenied(r.error)) fail("Export is not permitted for this account."); fail(`${what}: ${errorMessage(r.error)}`); } return r.data; };
  try {
    const before = await settleOk(supabase.rpc(XS_RPC[p].an, scopeArgs), "The scope figures could not be read");
    const first = await settleOk(supabase.rpc(L.rpc, { ...pageArgs, p_offset: 0 }), "The first page could not be read");
    const total = Array.isArray(first) && first[0] ? Number(first[0].total_rows) : 0;
    if (!Array.isArray(first) || !first.length || !Number.isFinite(total) || total <= 0) fail("No rows match the current scope, so no file was created.");
    if (total > EXPORT_CAP) fail(`More than ${formatIntegerIN(EXPORT_CAP)} rows match. Narrow the scope with the search or a filter and export again.`);
    const offsets = []; for (let o = XS_EXPORT_PAGE; o < total; o += XS_EXPORT_PAGE) offsets.push(o);
    const pages = [first];
    for (let i = 0; i < offsets.length; i += XS_EXPORT_PARALLEL) {
      x.note = `Reading page ${Math.min(i + 1 + XS_EXPORT_PARALLEL, offsets.length + 1)} of ${offsets.length + 1}…`;
      renderStockExportState(p);
      const got = await Promise.all(offsets.slice(i, i + XS_EXPORT_PARALLEL).map((o) => settleOk(supabase.rpc(L.rpc, { ...pageArgs, p_offset: o }), `A page of the export could not be read (rows from ${o + 1})`)));
      pages.push(...got);
    }
    const v = verifyExportPages(pages, { total, pageSize: XS_EXPORT_PAGE, key: L.key });
    if (!v.ok) fail(`${v.reason} No file was created.`);
    const after = await settleOk(supabase.rpc(XS_RPC[p].an, scopeArgs), "The scope figures could not be re-read");
    if (xsFingerprint(p, before) !== xsFingerprint(p, after)) fail("The stock source changed while the export was being read, so the pages may not belong together. No file was created; try again.");
    const expectedRows = p === "inventory" ? after?.scope?.rows : after?.scope?.skus;
    if (hasValue(expectedRows) && Number(expectedRows) !== v.rows.length) fail(`The export holds ${formatIntegerIN(v.rows.length)} rows but the scope has ${formatIntegerIN(expectedRows)}. No file was created.`);
    const known = p === "inventory" ? after?.scope?.known_value : after?.scope?.stock_value?.overall;
    const valueKey = p === "inventory" ? "stock_value" : "stock_value_overall";
    const vals = v.rows.filter((r) => hasValue(r[valueKey]));
    const sum = vals.reduce((acc, r) => acc + Number(r[valueKey]), 0);
    if (hasValue(known) ? Math.abs(sum - Number(known)) > 0.5 : p === "inventory" && vals.length > 0) fail("The exported values do not add up to the server's scope total. No file was created.");
    const fig = p === "inventory" ? { sourceDates: after?.source_dates, asOf: after?.as_of, reportDate: after?.report_date } : { asOf: after?.as_of, reportDate: after?.report_date };
    let when;
    if (p === "inventory") {
      const sd = inventorySourceDates(fig.sourceDates);
      when = sd.state === "common" ? `Stock snapshot as at ${sd.common}` : sd.state === "differs" ? `Stock snapshot dates differ by source: ${sd.entries.map((e) => `${e.label} ${e.date || "not reported"}`).join(", ")}` : `Report date ${fig.reportDate || "unknown"} (snapshot dates not reported)`;
    } else when = fig.asOf ? `Stock position as at ${String(fig.asOf).slice(0, 10)}` : `Report date ${fig.reportDate || "unknown"} (the stock source records no as-at date)`;
    const gaps = p === "fg" ? fgDataGaps(after?.scope) : null;
    const lines = [`${L.title} - current stock position (export of the complete filtered scope)`, `Mode: ${frozen.mode}`, `Scope: ${frozen.chips}`, `Sort: ${frozen.sort}`, when,
      `Rows: ${v.rows.length} of ${total} matching, read in ${pages.length} ordered page${pages.length === 1 ? "" : "s"}; scope verified identical before and after`,
      gaps ? (gaps.reported ? `Missing observations: stock unavailable for ${gaps.stockCells} and forecast unavailable for ${gaps.forecastCells} SKU-locations` : "Missing observations: not reported by the server") : "",
      "Values are native numbers in INR or the SKU's pack units; a blank cell is not available, never zero"];
    if (p === "fg") await fgAttachOrigin(v.rows);
    const csv = buildContextCsv(lines, p === "inventory" ? invExportColumns(fig.sourceDates) : FG_EXPORT_COLUMNS, v.rows);
    downloadCsv(`${XS_EXPORT_NAME[p]}-${new Date().toISOString().slice(0, 10)}.csv`, csv);
    x.note = `Exported all ${formatIntegerIN(v.rows.length)} rows that match the current scope.`;
  } catch (e) {
    x.note = e?.xsExport ? (/^Export is not permitted/.test(e.message) ? `${e.message} No file was created.` : /No file was created|No rows match|Narrow the scope/.test(e.message) ? e.message : `Export failed: ${e.message} No file was created.`) : `Export failed: ${errorMessage(e)} No file was created.`;
  }
  x.exporting = false;
  renderStockExportState(p);
}
function renderStockExportState(p) {
  const el = $(`${p}ExportStatus`);
  if (el) el.textContent = XS[p].note || "";
  const b = $(`${p}ExportBtn`);
  if (b) b.disabled = XS[p].exporting;
}

// ---- toolbar pieces ----------------------------------------------------------------------------------------------------
function stockToolbarExtraHtml(p) {
  const x = XS[p];
  if (isPanelMode(p)) return "";
  const cap = xsCap(p);
  const exp = cap ? `<button type="button" id="${p}ExportBtn" class="ei-ctl fin-age-btn ei-export-btn" data-x-export="${p}" aria-label="Export all matching rows as CSV" title="Export all matching rows as CSV">${iconHtml("download", { size: 16 })}<span class="fin-age-btn-label">Export</span></button>` : "";
  return exp;
}
const XS_SORT_SHORT = { value_desc: "Highest value", value_asc: "Lowest value", qty_desc: "Highest quantity", qty_asc: "Lowest quantity", rate_desc: "Highest rate", name_asc: "Name A to Z", priority: "Cover priority", stock_desc: "Highest stock", forecast_desc: "Highest forecast", mos_asc: "Lowest cover", mos_desc: "Highest cover" };
const xsSortIcon = (v) => (/_asc$/.test(v) && v !== "name_asc" ? ICON_SORT.value_asc : v === "name_asc" || v === "priority" ? ICON_SORT.key : ICON_SORT.value_desc);
// The Sales sort control (button + popover / phone sheet), driven by the stock sort values.
function stockSortHtml(p) {
  if (!xsCap(p) || isPanelMode(p)) return "";
  const x = XS[p], cur = x.sort, open = !!x.sortOpen;
  const lab = XS_SORT_SHORT[cur] || cur;
  return `<div id="${p}SortHost" class="ei-sorthost${open ? " is-open" : ""}">
    <button type="button" class="ei-ctl ei-ctl-sort" id="${p}SortBtn" data-x-sortbtn="${p}" title="Sort: ${escapeHtml(lab)}" aria-label="Sort, currently ${escapeHtml(lab)}" aria-haspopup="dialog" aria-expanded="${open}" aria-controls="${p}SortPanel">${xsSortIcon(cur)}<span class="ei-ctl-text">${escapeHtml(lab)}</span></button>
    <div id="${p}SortPanel" class="ei-sort-panel ei-pop" role="dialog" aria-label="Sort the register">
      <div class="ei-filter-sheet-head"><strong>Sort</strong><button type="button" class="ei-ctl ei-ctl-close" data-x-sortclose="${p}" aria-label="Close sort" title="Close">${ICON_X}</button></div>
      <ul class="ei-sort-list">${XS_SORTS[p].map(([v, t]) => `<li><label><input type="radio" name="${p}SortRadio" value="${v}"${v === cur ? " checked" : ""} /> ${xsSortIcon(v)}<span>${escapeHtml(t)}</span></label></li>`).join("")}</ul>
    </div></div>`;
}
function setStockSortOpen(p, open, { restoreFocus = false } = {}) {
  XS[p].sortOpen = !!open;
  renderListToolbar(p);
  document.body.classList.toggle("ei-sheet-lock", !!open && isPhoneFilters());
  if (open) $(`${p}SortPanel`)?.querySelector("input:checked,input")?.focus?.();
  else if (restoreFocus) $(`${p}SortBtn`)?.focus?.();
}
function xsRowCountText(p) {
  const st = LISTS[p].st;
  if (st.error || (!st.rows.length && st.loading)) return "";
  return `${formatIntegerIN(st.rows.length)} of ${formatIntegerIN(st.total)}`;
}
function syncStockRowCount(p) { const el = $(`${p}RowCount`); if (el) el.textContent = xsRowCountText(p); }
function stockFilterSections(p) {
  const L = LISTS[p], x = XS[p];
  if (p === "inventory") {
    const f = inventoryFilterConfig();
    const sections = [{ title: f.title, name: "inventoryFilter", options: f.options, value: L.st.filter, note: f.note }];
    if (xsCap(p)) {
      sections.push({ title: "Review", name: "inventoryX-exception", options: INV_EXCEPTIONS, value: x.exception });
      const d = xsAn(p)?.dimensions;
      if (d) {
        const cat = L.st.filter;
        const subs = (d.subcategories || []).filter((s) => cat === "all" || s.category_code === cat);
        const groups = (d.groups || []).filter((g) => !x.sub || String(g.subcategory_id) === String(x.sub));
        const subg = (d.subgroups || []).filter((g) => !x.group || String(g.group_id) === String(x.group));
        sections.push({ title: "Classification", selects: [["sub", "Subcategory", subs, x.sub], ["group", "Group", groups, x.group], ["subgroup", "Subgroup", subg, x.subgroup]] });
      }
    }
    return sections;
  }
  const sections = [{ title: "Months of stock", name: "fgFilter", options: fgFilterOptions(), value: L.st.filter }];
  if (xsCap(p)) sections.push({ title: "Stock held in", name: "fgX-location", options: [{ value: "all", label: "Any location" }, ...FG_LOCATIONS.map((l) => ({ value: l.key, label: `${l.label} (stock above zero)` }))], value: x.location });
  return sections;
}
function stockDrawerBodyHtml(p) {
  const foot = `<div class="ei-filter-foot xs-drawer-foot"><button type="button" class="mis-retry-btn" data-x-clear="filters" data-x-lens="${p}"${stockActiveFilters(p) ? "" : " disabled"}>Reset</button><button type="button" class="mis-retry-btn ei-primary" data-act="drawer-close" data-list="${p}">Done</button></div>`;
  return stockFilterSections(p).map((s, i) => s.selects
    ? `<fieldset class="xs-fs"><legend class="${p}-filter-section-title">${escapeHtml(s.title)}</legend>${s.selects.map(([key, label, opts, cur]) => `<label class="xs-field"><span>${escapeHtml(label)}</span><select name="${p}X-${key}" data-x-hier="${key}"${opts.length ? "" : " disabled"}><option value="">All</option>${opts.map((o) => `<option value="${escapeHtml(String(o.id))}"${String(o.id) === String(cur) ? " selected" : ""}>${escapeHtml(o.name)}</option>`).join("")}</select></label>`).join("")}</fieldset>`
    : `<div class="${p}-filter-section-title${i ? " xs-sec-title" : ""}">${escapeHtml(s.title)}</div><ul class="${p}-filter-list">${s.options.map((o) => `<li><label><input type="radio" name="${s.name}" value="${escapeHtml(o.value)}" ${s.value === o.value ? "checked" : ""} ${o.disabled ? "disabled" : ""} /> ${escapeHtml(o.label)}</label></li>`).join("")}</ul>${s.note ? `<div class="ei-drawer-note">${escapeHtml(s.note)}</div>` : ""}`).join("") + foot;
}
function stockActiveFilters(p) { return xsScopeChips(p).filter(([k]) => k !== "search").length; }
// A change inside the drawer: radios named inventoryX-* / fgX-* and the classification selects
function stockDrawerChange(ev) {
  const t = ev.target;
  const m = /^(inventory|fg)X-([a-z]+)$/.exec(t?.name || "");
  if (!m) return false;
  const [, p, key] = m, x = XS[p];
  if (p === "inventory") {
    if (key === "exception") x.exception = INV_EXCEPTIONS.some((e) => e.value === t.value) ? t.value : "all";
    else if (key === "sub") { x.sub = t.value; x.group = ""; x.subgroup = ""; }
    else if (key === "group") { x.group = t.value; x.subgroup = ""; }
    else if (key === "subgroup") x.subgroup = t.value;
    else return true;
  } else if (key === "location") x.location = ["all", ...FG_LOCATIONS.map((l) => l.key)].includes(t.value) ? t.value : "all";
  else return true;
  const keep = ["sub", "group", "subgroup"].includes(key);
  xsScopeChanged(p, { focus: keep ? "" : `${p}FilterBtn` });
  if (keep) { openFilterDrawer(p); }
  return true;
}
function stockClick(ev) {
  const t = ev.target;
  const mode = t.closest("[data-x-mode]");
  if (mode) { xsSetMode(mode.getAttribute("data-x-lens"), mode.getAttribute("data-x-mode")); return true; }
  const drill = t.closest("[data-x-drill]");
  if (drill) { const [kind, ...v] = drill.getAttribute("data-x-drill").split(":"); xsDrill(drill.getAttribute("data-x-lens"), kind, v.join(":")); return true; }
  const clr = t.closest("[data-x-clear]");
  if (clr) { const p = clr.getAttribute("data-x-lens"); const ck = clr.getAttribute("data-x-clear"); xsClear(p, ck); if (ck === "filters") setTimeout(() => openFilterDrawer(p), 0); return true; }
  const sb = t.closest("[data-x-sortbtn]");
  if (sb) { const p = sb.getAttribute("data-x-sortbtn"); setStockSortOpen(p, !XS[p].sortOpen); return true; }
  const sc = t.closest("[data-x-sortclose]");
  if (sc) { setStockSortOpen(sc.getAttribute("data-x-sortclose"), false, { restoreFocus: true }); return true; }
  const srt = t.closest("[data-x-sort]");
  if (srt) { const p = srt.getAttribute("data-x-lens"); XS[p].sort = srt.getAttribute("data-x-sort"); xsSorted(p); return true; }
  const exp = t.closest("[data-x-export]");
  if (exp) { xsExport(exp.getAttribute("data-x-export")); return true; }
  const rt = t.closest("[data-x-retry]");
  if (rt) { const k = rt.getAttribute("data-x-retry"); if (k === "top") xsLoadTop(); else if (k === "wb-fg") xsLoadWhole({ force: true }); else xsLoadAnalytics(k.replace("an-", ""), { force: true }); return true; }
  const tc = t.closest("[data-x-topcat]");
  if (tc) { XS.inventory.topCat = tc.getAttribute("data-x-topcat"); XS.inventory.top = xsRes(); beginRequest("inventory:top"); renderStockParts("inventory"); xsLoadTop(); return true; }
  const topRow = t.closest("tr[data-x-top]");
  if (topRow && !t.closest("a, button, input, select")) { const r = XS_TOP_ROWS[Number(topRow.getAttribute("data-x-top"))]; if (r) openStockDetail("inventory", { ...r, code: r.code, item_name: r.item_name, stock_value: r.stock_value, category_label: r.category_label, source_label: r.source_label }, topRow); return true; }
  const row = t.closest("tr[data-x-i]");
  if (row && !t.closest("a, button, input, select")) { const p = row.closest("[data-x-lens]")?.getAttribute("data-x-lens") || ACTIVE_STOCK(); openStockDetail(p, LISTS[p].st.rows[Number(row.getAttribute("data-x-i"))], row); return true; }
  const kn = t.closest(".xs-kpis .prd-kname");
  if (kn) { const o = kn.classList.toggle("is-open"); kn.setAttribute("aria-expanded", String(o)); return true; }
  return false;
}
const ACTIVE_STOCK = () => (ACTIVE_TAB === "finished-goods" ? "fg" : "inventory");
function xsSorted(p) {
  const L = LISTS[p];
  L.st.page = 1;
  const wrap = $(L.wrapId);
  if (wrap) wrap.scrollTop = 0;
  renderListToolbar(p);
  loadList(p);
}
function stockKeys(ev) {
  const row = ev.target.closest?.("tr[data-x-i], tr[data-x-top]");
  if (row && (ev.key === "Enter" || ev.key === " ") && ev.target === row) { ev.preventDefault(); row.click(); return true; }
  const t = ev.target.closest?.("[data-x-mode]");
  if (!t || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(ev.key)) return false;
  const tabs = [...t.parentElement.querySelectorAll("[data-x-mode]")];
  const i = tabs.indexOf(t);
  const n = ev.key === "Home" ? 0 : ev.key === "End" ? tabs.length - 1 : (i + (ev.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
  ev.preventDefault();
  xsSetMode(t.getAttribute("data-x-lens"), tabs[n].getAttribute("data-x-mode"));
  return true;
}

function financeBasisHtml(L) {
  const note = L.sum.status === "ok" ? L.sum.data?.finance_scope_note : "";
  return basisDetails([note, "Signed amount is the original Tally balance. The MIS total is calculated from signed balances, not by adding every absolute bill line.", "Balance direction (To pay, To receive, Excess paid / advance, Excess received / advance, Settled) comes from the party group and the original signed balance, not the absolute amount. A reverse balance can include an advance or a credit adjustment; it is not necessarily a verified excess payment or receipt. In an age range the figure is the net of the selected bills, not the full party account."]);
}

const finParse = (data) => {
  if (Array.isArray(data)) {
    const t = data[0]?.total_rows ?? data[0]?.total_count;
    return { rows: data, total: Number(t ?? data.length) || 0 };
  }
  const rows = data?.rows || [];
  return { rows, total: Number(data?.total_rows ?? data?.total_count ?? rows.length) || 0 };
};
const arrParse = (data) => {
  const rows = Array.isArray(data) ? data : [];
  return { rows, total: Number(rows[0]?.total_rows ?? rows.length) || 0 };
};

function inventoryFilterConfig() {
  const L = LISTS.inventory;
  const canon = L.sum.status === "ok" ? inventoryCanonicalAvailable(L.sum.data) : null;
  return {
    title: "Material category",
    ariaLabel: "Materials filters",
    options: INVENTORY_CANONICAL_FILTERS.map((f) => ({ ...f, disabled: canon === false && f.value !== "all" })),
    note: canon === false ? "Category filters need the canonical inventory contract, which is not available yet." : "",
  };
}

// ---------------------------------------------------------------------------
// Finance ageing (R8.17). Optional analysis mode of the Finance lens: outstanding bills are aged from the bill date to an as-of date and
// grouped into owner-chosen day bands; an optional age range keeps only bills inside it. The party table and the band summary come from
// two read-only server contracts (see docs/executive-intelligence-r2/FINANCE_AGEING_SERVER_SPEC.md); when they are not installed the lens
// says so and shows no ageing figures. The existing outstanding position, party page and bill view are untouched while ageing is off.
// ---------------------------------------------------------------------------
// Ageing is always from the ORIGINAL BILL DATE (Tally can also age by payment due date; Executive Intelligence does not). Presentation only.
const AGE_BASIS_LABEL = "Ageing basis: Bill date";
const AGE_BASIS_NOTE = "Ageing is calculated from the original bill date to the selected ageing reference date, not from the payment due date.";
const ageBasisHtml = () => `<span class="fin-age-basis" tabindex="0" role="note" title="${escapeHtml(AGE_BASIS_NOTE)}" aria-label="${escapeHtml(`${AGE_BASIS_LABEL}. ${AGE_BASIS_NOTE}`)}">${escapeHtml(AGE_BASIS_LABEL)}${iconHtml("info", { size: 12 })}</span>`;
const AGE_RPC_PAGE = "get_mis_finance_ageing_party_page";
const AGE_RPC_SUMMARY = "get_mis_finance_ageing_summary";
const AGE_PRESETS = [[30, 60, 90], [15, 30, 60, 90], [30, 60, 90, 180], [45, 90, 180, 365]];
const AGE_MISSING_TEXT = "Ageing analysis needs a server contract that is not installed yet, so no ageing figures are shown.";
const AGE = { on: false, open: false, asOf: "", bounds: [30, 60, 90], min: null, max: null, error: "", sum: { status: "idle", data: null, error: "", missing: false } };
const ageMissing = (err) => /PGRST202|42883|could not find the function|does not exist/i.test(`${err?.code || ""} ${err?.message || ""}`);
const todayISO = () => new Date().toISOString().slice(0, 10);
const ageAsOf = () => AGE.asOf || String(SUMMARY_STATE.row?.financial_position_date || "").slice(0, 10) || todayISO();
const ageArgs = () => ({ p_as_of: AGE.asOf || null, p_basis: "bill_date", p_bounds: AGE.bounds, p_age_min: AGE.min, p_age_max: AGE.max });
const AGE_BAND_STEPS = { 2: [0, 4], 3: [0, 2, 4], 4: [0, 1, 2, 4], 5: [0, 1, 2, 3, 4], 6: [0, 1, 2, 3, 4, 5] };
const ageBandClass = (i, n) => `fin-age-b${(AGE_BAND_STEPS[n] || AGE_BAND_STEPS[6])[i] ?? 0}`;

function ageingControlsHtml() {
  const n = AGE.bounds.length + 1;
  return `<button id="financeAgeBtn" type="button" class="ei-ctl fin-age-btn${AGE.on ? " is-active" : ""}" data-act="age-toggle" data-list="finance" aria-pressed="${AGE.on}" aria-expanded="${AGE.open}" aria-label="Ageing analysis" title="Ageing analysis (basis: bill date)">
    ${iconHtml("calendar", { size: 16 })}<span class="fin-age-btn-label">Ageing${AGE.on ? `: ${n} bands` : ""}</span></button>`;
}
// The settings open as an in-page dialog (a full-page dialog on phones), like the other overlays, so the table below never moves.
const ageingPanelHtml = () => "";

// ---------------------------------------------------------------------------
// Finance classification analysis. A compact analytical view of receivables, grouped by the CURRENT ACTIVE debtor classification, from the
// canonical read-only server function ei_finance_classification_breakdown. It reuses the Finance filters, search and (when on) ageing
// settings; it adds no data source of its own and never aggregates or infers in the browser. It replaces the ledger within the same content
// region (no extra row, no second scroll region); a group drills back to the canonical ledger through the existing classification filter.
// ---------------------------------------------------------------------------
const CLS_RPC = "ei_finance_classification_breakdown";
const CLS_DIMS = CLASS_DIMENSIONS.map(([key, label]) => [key.replace(/_id$/, ""), label, key]);
const CLS_SORTS = [["outstanding", "Outstanding"], ["share", "Share"], ["name", "Name"], ["bills", "Bills"], ["age", "Oldest age"]];
const CLS = { on: false, dimension: "region", sort: "outstanding", dir: "desc", st: { status: "idle", data: null, error: "" } };
const classAvailable = () => can("finance") && financeGroupScope() === "receivables";
function classControlHtml() {
  if (!can("finance")) return "";
  return `<button id="financeClassBtn"${classAvailable() ? "" : " hidden"} type="button" class="ei-ctl fin-age-btn fin-class-btn${CLS.on ? " is-active" : ""}" data-act="class-toggle" data-list="finance" aria-pressed="${CLS.on}" aria-label="Classification analysis" title="Classification analysis">${iconHtml("layers", { size: 16 })}</button>`;
}
const classArgs = () => ({
  p_dimension: CLS.dimension, p_search: LISTS.finance.st.search, p_partition: "all", ...financeClassArgs(),
  p_as_of: AGE.on ? AGE.asOf || null : null, p_bounds: AGE.bounds, p_age_min: AGE.on ? AGE.min : null, p_age_max: AGE.on ? AGE.max : null,
});
function syncClassView() {
  const host = $("financeClassView"), wrap = $("financePartyTableWrap");
  if (!host || !wrap) return;
  host.hidden = !CLS.on;
  wrap.hidden = CLS.on;
  if (CLS.on) renderClassView();
}
function enterClassView() {
  if (!classAvailable()) return;
  CLS.on = true;
  CLS.st = { status: "idle", data: null, error: "" };
  renderFinanceAgeing();
  renderListToolbar("finance");
  syncClassView();
  loadClassView();
}
function leaveClassView() {
  CLS.on = false;
  beginRequest("finance:class");
  CLS.st = { status: "idle", data: null, error: "" };
  renderFinanceAgeing();
  if ((AGE.on || financeClassActive()) && AGE.sum.status === "idle") loadAgeingSummary();
  renderListToolbar("finance");
  syncClassView();
}
async function loadClassView() {
  if (!CLS.on) return;
  const token = beginRequest("finance:class");
  CLS.st = { status: "loading", data: null, error: "" };
  renderClassView();
  const { data, error } = await settle(supabase.rpc(CLS_RPC, classArgs()));
  if (!isLatestRequest("finance:class", token) || !CLS.on) return;
  if (error) {
    const denied = error.code === "42501" || error.status === 403;
    CLS.st = { status: denied ? "denied" : "error", data: null, error: denied ? "Your account does not have permission to view this analysis." : error.code === "22023" ? "These filters cannot be analysed together. Adjust the filters and try again." : errorMessage(error) };
  } else if (!data || typeof data !== "object" || !Array.isArray(data.groups) || !data.totals) {
    CLS.st = { status: "error", data: null, error: "The server returned an unexpected response." };
  } else CLS.st = { status: "ok", data, error: "" };
  renderClassView();
}
// Parents of a drilled group, from the canonical lookup contract only: each record carries its own parent keys; Godown is set only when
// exactly one active coverage link serves the district (every classified debtor in that district then has that godown, so the ledger
// is not narrowed). Nothing else is inferred.
function classParents(lookups, key, id) {
  const find = (list, v) => (lookups?.[list] || []).find((row) => String(row.id) === String(v));
  const out = {};
  let area = key === "area_id" ? find("areas", id) : null;
  if (area) out.district_id = String(area.district_id);
  const district = find("districts", out.district_id ?? (key === "district_id" ? id : null));
  if (district) {
    out.state_id = String(district.state_id); out.region_id = String(district.region_id);
    const godowns = (lookups.coverage || []).filter((l) => l.is_active && String(l.district_id) === String(district.id) && find("godowns", l.godown_id)?.region_id === district.region_id);
    if (godowns.length === 1) out.godown_id = String(godowns[0].godown_id);
  }
  const godown = key === "godown_id" ? find("godowns", id) : null;
  if (godown) out.region_id = String(godown.region_id);
  const state = key === "state_id" ? find("states", id) : null;
  if (state) out.region_id = String(state.region_id);
  return out;
}
async function drillClassGroup(gid) {
  const dim = CLS_DIMS.find(([d]) => d === CLS.st.data?.dimension) || CLS_DIMS.find(([d]) => d === CLS.dimension);
  if (!dim) return;
  if (gid !== "" && ["godown_id", "state_id", "district_id", "area_id"].includes(dim[2]) && !financeLookups) {
    try { financeLookups = await readDebtorRpc("ei_debtor_lookups"); } catch { /* parents then stay unset; the filter itself still applies */ }
    if (!CLS.on) return; // left the view while the lookups loaded
  }
  const base = financeClass.partition === "unclassified" ? { partition: "all" } : financeClass;
  financeClass = gid === "" ? { partition: "unclassified" } : { ...changeClassification(base, dim[2], gid, financeLookups, false), ...(financeLookups ? classParents(financeLookups, dim[2], gid) : {}) };
  CLS.on = false;
  beginRequest("finance:class");
  CLS.st = { status: "idle", data: null, error: "" };
  syncClassView();
  commitFinanceFilters();
  renderListToolbar("finance");
  $("financeClassBtn")?.focus();
}
const classNum = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const classPct = (v) => { const n = classNum(v); return n === null ? "–" : `${(Math.round(n * 10) / 10).toLocaleString("en-IN")}%`; };
function sortedClassGroups(groups) {
  const val = { outstanding: (g) => classNum(g.outstanding), share: (g) => classNum(g.share_percent), name: (g) => String(g.group_label || "").toLowerCase(), bills: (g) => classNum(g.bill_count), age: (g) => classNum(g.oldest_age) }[CLS.sort] || ((g) => classNum(g.outstanding));
  const sign = CLS.dir === "desc" ? -1 : 1;
  return [...groups].sort((a, b) => {
    const x = val(a), y = val(b);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1; // missing values always last
    return (x < y ? -1 : x > y ? 1 : 0) * sign || String(a.group_label).localeCompare(String(b.group_label));
  });
}
function classGroupHtml(g, labels, top) {
  const gid = g.group_id === null || g.group_id === undefined ? "" : String(g.group_id);
  const name = g.group_label || (gid === "" ? "Unclassified" : "Group");
  const share = classNum(g.share_percent);
  const w = share === null ? 0 : Math.max(0, Math.min(100, share));
  const amts = Array.isArray(g.bucket_amounts) ? g.bucket_amounts : [], cnts = Array.isArray(g.bucket_bill_counts) ? g.bucket_bill_counts : [];
  const match = amts.length === labels.length;
  const buckets = match ? labels.map((l, i) => `<li><span>${escapeHtml(l)} days</span><b>${escapeHtml(formatCurrencyINR(amts[i]))}</b><em>${escapeHtml(formatIntegerIN(cnts[i] ?? 0))} bills</em></li>`).join("") : `<li>The ageing bands returned do not match the bands asked for.</li>`;
  const age = (v) => (classNum(v) === null ? "–" : `${formatIntegerIN(Math.round(Number(v)))} days`);
  const undated = classNum(g.undated_count) ? `<li><span>No usable bill date</span><b>${escapeHtml(formatCurrencyINR(g.undated_amount))}</b><em>${escapeHtml(formatIntegerIN(g.undated_count))} bills</em></li>` : "";
  return `<li class="fin-class-row${gid === "" ? " is-unclassified" : ""}" data-group-id="${escapeHtml(gid)}">
    <div class="fin-class-main">
      <button type="button" class="ei-text-link fin-class-name" data-act="class-drill" data-list="finance" data-gid="${escapeHtml(gid)}" title="Show these debtors in the ledger" aria-label="Show ${escapeHtml(name)} in the ledger">${escapeHtml(name)}</button>
      <b class="fin-class-amt">${escapeHtml(formatCurrencyINR(g.outstanding))}</b>
      <span class="fin-class-share" title="Signed net as a share of the total; may be negative or exceed 100% where credits offset">
        <span class="fin-class-bar" aria-hidden="true"><span style="width:${w}%"></span></span><span class="fin-class-pct">${escapeHtml(classPct(g.share_percent))}</span></span>
    </div>
    <div class="fin-class-counts"><span>${escapeHtml(formatIntegerIN(g.bill_count))} bills</span><span>${escapeHtml(formatIntegerIN(g.ledger_count))} ledgers</span><span>${escapeHtml(formatIntegerIN(g.debtor_count))} debtors</span><span>Oldest ${escapeHtml(age(g.oldest_age))}</span></div>
    <details class="fin-class-detail"><summary>Ageing detail</summary>
      <p class="fin-class-sub">Signed ${escapeHtml(formatCurrencyINR(g.signed_amount))} · average age ${escapeHtml(age(g.weighted_age))}</p>
      <ul class="fin-class-buckets">${buckets}${undated}</ul></details>
  </li>`;
}
function classViewHtml() {
  const st = CLS.st;
  if (st.status === "idle" || st.status === "loading") return `<div class="ei-state" role="status"><span class="table-loading-spinner" aria-hidden="true"></span> Loading classification analysis...</div>`;
  if (st.status === "denied") return `<div class="ei-state error" role="alert">${escapeHtml(st.error)}</div>`;
  if (st.status === "error") return `<div class="ei-state error" role="alert">${escapeHtml(st.error)} <button type="button" class="mis-retry-btn" data-act="class-retry" data-list="finance">Retry</button></div>`;
  const d = st.data, t = d.totals || {};
  const labels = ageLabels((Array.isArray(d.bounds) && d.bounds.length ? d.bounds : AGE.bounds).map(Number));
  const range = AGE.on && (AGE.min !== null || AGE.max !== null) ? ` · bills aged ${AGE.min ?? 0}${AGE.max !== null ? `–${AGE.max}` : "+"} days only` : "";
  const basis = `<div class="ei-asof-row"><span>Receivables as of ${escapeHtml(d.report_date ? formatDateIN(d.report_date) : "–")}</span><span>Current active classification</span><span>${ageBasisHtml()} · to ${escapeHtml(d.age_as_of ? formatDateIN(d.age_as_of) : "–")}${escapeHtml(range)}</span></div>`;
  const totals = `<p class="fin-class-total"><span>Outstanding <b>${escapeHtml(formatCurrencyINR(t.outstanding))}</b></span><span>Classified <b>${escapeHtml(formatCurrencyINR(t.classified_amount))}</b></span><span>Unclassified <b>${escapeHtml(formatCurrencyINR(t.unclassified_amount))}</b></span><span>${escapeHtml(formatIntegerIN(t.bill_count))} bills · ${escapeHtml(formatIntegerIN(t.ledger_count))} ledgers · ${escapeHtml(formatIntegerIN(t.debtor_count))} debtors</span></p>`;
  const groups = sortedClassGroups(d.groups);
  return `${basis}${totals}${groups.length ? `<ul class="fin-class-list">${groups.map((g) => classGroupHtml(g, labels)).join("")}</ul>` : `<div class="ei-state ei-state-unavailable" role="status">No receivables match this scope.</div>`}`;
}
function renderClassView() {
  const host = $("financeClassView");
  if (!host || !CLS.on) return;
  const open = [...host.querySelectorAll("details[open]")].map((el) => el.closest("[data-group-id]")?.getAttribute("data-group-id"));
  const top = host.scrollTop;
  const opt = (list, cur) => list.map(([v, l]) => `<option value="${escapeHtml(v)}"${v === cur ? " selected" : ""}>${escapeHtml(l)}</option>`).join("");
  host.innerHTML = `<div class="fin-class-controls">
    <label>Group by <select name="classDimension" aria-label="Group by">${opt(CLS_DIMS, CLS.dimension)}</select></label>
    <label>Sort <select name="classSort" aria-label="Sort groups">${opt(CLS_SORTS, CLS.sort)}</select></label>
    <button type="button" class="ei-ctl fin-class-dir" data-act="class-sort-dir" data-list="finance" aria-label="${CLS.dir === "desc" ? "Descending; switch to ascending" : "Ascending; switch to descending"}" title="${CLS.dir === "desc" ? "Descending" : "Ascending"}">${iconHtml(CLS.dir === "desc" ? "chevron-down" : "chevron-up", { size: 14 })}</button>
  </div>${classViewHtml()}`;
  host.querySelectorAll("[data-group-id]").forEach((el) => { if (open.includes(el.getAttribute("data-group-id"))) el.querySelector("details")?.setAttribute("open", ""); });
  host.scrollTop = top;
  const active = document.activeElement;
  if (active && active.tagName === "BODY") host.querySelector("select")?.focus?.();
}
// Overview: one compact classified / unclassified line in the existing Finance chart caption (no new card, no extra height).
function loadOverviewClass({ force = false } = {}) {
  if (!can("overview") || !can("finance") || !source("finance")) return Promise.resolve();
  if (!force && (OVERVIEW_CLASS.status === "ok" || OVERVIEW_CLASS.status === "loading")) return Promise.resolve();
  const token = beginRequest("overview:class");
  OVERVIEW_CLASS = { status: "loading", data: null };
  return (async () => {
    const { data, error } = await settle(supabase.rpc(CLS_RPC, { p_dimension: "region" }));
    if (!isLatestRequest("overview:class", token)) return;
    OVERVIEW_CLASS = error || !data?.totals ? { status: "unavailable", data: null } : { status: "ok", data };
    if (ACTIVE_TAB === "overview") renderOverview();
  })();
}
function overviewClassNote() {
  const t = OVERVIEW_CLASS.status === "ok" ? OVERVIEW_CLASS.data.totals : null;
  if (!t || classNum(t.classified_amount) === null || classNum(t.unclassified_amount) === null) return "";
  return `Classified ${escapeHtml(formatCurrencyINR(t.classified_amount))} · Unclassified ${escapeHtml(formatCurrencyINR(t.unclassified_amount))}${can("finance") ? ` · <button type="button" class="ei-text-link ei-inline-link" data-lens-link="finance" data-class-open data-focus-key="link-finance-class">Analysis</button>` : ""}`;
}

function financeExportControlHtml() {
  if (!CAPS.controls.finance_export) return ""; // Export needs the Export right as well as Finance
  // Same size and label treatment as the Ageing control beside it; the label is visually hidden on phones.
  return `<button id="financeExportBtn" type="button" class="ei-ctl fin-age-btn ei-export-btn" aria-label="Export bills" title="Export bills" data-act="bill-export" data-list="finance">
    ${iconHtml("download", { size: 16 })}<span class="fin-age-btn-label">Export</span></button>`;
}
let AGE_DLG = null; // { overlay, trigger }
function ageBandSummaryText(text) {
  const b = parseAgeBounds(text);
  return b.error ? "" : `Bands: ${ageLabels(b.bounds).join(" · ")} days`;
}
function ageingDialogHtml() {
  const posDate = String(SUMMARY_STATE.row?.financial_position_date || "").slice(0, 10);
  const presets = AGE_PRESETS.map((b) => `<button type="button" class="fin-age-preset${b.join() === AGE.bounds.join() ? " is-active" : ""}" data-act="age-preset" data-bounds="${b.join(",")}" aria-pressed="${b.join() === AGE.bounds.join()}">${escapeHtml(b.join(" · "))}</button>`).join("");
  return `
    <div class="modal-window fin-age-dialog" role="dialog" aria-modal="true" aria-labelledby="financeAgeTitle">
      <div class="modal-header">
        <div><h2 id="financeAgeTitle" class="finance-modal-title">Ageing analysis</h2><div class="finance-modal-subtitle">Group the outstanding bills by how long they have been open.</div></div>
        <button type="button" class="modal-close-btn" data-act="age-close" aria-label="Close ageing settings" title="Close">${ICON_X}</button>
      </div>
      <div class="modal-content fin-age-body">
        <section class="fin-age-step" aria-labelledby="financeAgeStep1">
          <h3 id="financeAgeStep1"><span aria-hidden="true">1</span>Ageing as of</h3>
          <div class="fin-age-row"><input id="financeAgeAsOf" type="date" value="${escapeHtml(AGE.asOf || ageAsOf())}" aria-label="Ageing as of date" />${posDate ? `<button type="button" class="fin-age-link" data-act="age-asof-position" data-date="${escapeHtml(posDate)}">Use position date (${escapeHtml(formatDateIN(posDate))})</button>` : ""}</div>
          <p class="fin-age-hint">This sets the date each bill's age is measured to. It does not change the outstanding position, which stays as at ${posDate ? escapeHtml(formatDateIN(posDate)) : "the latest position date"}.</p>
        </section>
        <section class="fin-age-step" aria-labelledby="financeAgeStep2">
          <h3 id="financeAgeStep2"><span aria-hidden="true">2</span>Age bands (days)</h3>
          <div class="fin-age-presets" role="group" aria-label="Band presets">${presets}</div>
          <label class="fin-age-label" for="financeAgeBounds">Or enter your own limits, separated by commas (up to ${AGE_MAX_BOUNDS})</label>
          <input id="financeAgeBounds" type="text" inputmode="numeric" autocomplete="off" value="${escapeHtml(AGE.bounds.join(", "))}" placeholder="30, 60, 90" aria-describedby="financeAgeBandHint" />
          <p id="financeAgeBandHint" class="fin-age-bands" aria-live="polite">${escapeHtml(ageBandSummaryText(AGE.bounds.join(",")))}</p>
        </section>
        <section class="fin-age-step" aria-labelledby="financeAgeStep3">
          <h3 id="financeAgeStep3"><span aria-hidden="true">3</span>Only bills aged <em>(optional)</em></h3>
          <div class="fin-age-range-in"><input id="financeAgeMin" type="number" min="0" step="1" inputmode="numeric" value="${AGE.min ?? ""}" placeholder="from" aria-label="Minimum age in days" /><i>to</i><input id="financeAgeMax" type="number" min="0" step="1" inputmode="numeric" value="${AGE.max ?? ""}" placeholder="to" aria-label="Maximum age in days" /><i>days</i></div>
          <p class="fin-age-hint">Leave empty to include every bill. Both limits are inclusive. Bills without a usable date are always kept and shown separately.</p>
        </section>
        <div id="financeAgeError" class="fin-age-error" role="alert">${escapeHtml(AGE.error)}</div>
        <p class="fin-age-note"><b>${escapeHtml(AGE_BASIS_LABEL)}.</b> ${escapeHtml(AGE_BASIS_NOTE)} Age is days from the bill date to the as-of date. A bill dated after the as-of date counts as current. Credit lines keep their sign; amounts are shown in the direction of each party's net balance.</p>
      </div>
      <div class="fin-age-footer">
        ${AGE.on ? `<button type="button" class="ei-ctl fin-age-off" data-act="age-reset">Turn off ageing</button>` : "<span></span>"}
        <span class="fin-age-footer-main"><button type="button" class="ei-ctl" data-act="age-close">Cancel</button><button type="button" class="ei-ctl fin-age-apply" data-act="age-apply">Apply ageing</button></span>
      </div>
    </div>`;
}
function openAgeingDialog() {
  if (AGE_DLG) return;
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay fin-age-overlay";
  overlay.innerHTML = ageingDialogHtml();
  document.body.appendChild(overlay);
  AGE_DLG = { overlay, trigger: document.activeElement };
  AGE.open = true; AGE.error = "";
  $("financeAgeBtn")?.setAttribute("aria-expanded", "true");
  const dlg = overlay.querySelector(".fin-age-dialog");
  overlay.addEventListener("mousedown", (ev) => { if (ev.target === overlay) closeAgeingDialog(); });
  overlay.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-act]");
    if (!b) return;
    switch (b.getAttribute("data-act")) {
      case "age-close": closeAgeingDialog(); break;
      case "age-apply": applyAgeingSettings(); break;
      case "age-reset": resetAgeing(); break;
      case "age-asof-position": { const i = $("financeAgeAsOf"); if (i) i.value = b.getAttribute("data-date") || ""; break; }
      case "age-preset": {
        const input = $("financeAgeBounds");
        if (input) input.value = String(b.getAttribute("data-bounds") || "").split(",").join(", ");
        overlay.querySelectorAll(".fin-age-preset").forEach((x) => { x.classList.toggle("is-active", x === b); x.setAttribute("aria-pressed", String(x === b)); });
        const p = $("financeAgeBandHint"); if (p) p.textContent = ageBandSummaryText(input?.value);
        break;
      }
      default:
    }
  });
  overlay.addEventListener("input", (ev) => {
    if (ev.target.id !== "financeAgeBounds") return;
    const p = $("financeAgeBandHint");
    const t = ev.target.value;
    if (p) p.textContent = parseAgeBounds(t).error ? parseAgeBounds(t).error : ageBandSummaryText(t);
    overlay.querySelectorAll(".fin-age-preset").forEach((x) => { const on = String(x.getAttribute("data-bounds")).split(",").join() === String(t).split(/[\s,;]+/).filter(Boolean).join(); x.classList.toggle("is-active", on); x.setAttribute("aria-pressed", String(on)); });
  });
  overlay.addEventListener("keydown", (ev) => {
    if (ev.key === "Tab") trapTab(dlg, ev);
    else if (ev.key === "Enter" && ev.target.matches("input:not([type=date])")) { ev.preventDefault(); applyAgeingSettings(); }
  });
  setTimeout(() => { if (AGE_DLG) document.body.classList.add("ei-sheet-open"); }, 0); // after the opening click has finished its outside-click handlers
  dlg.querySelector(".modal-close-btn").focus({ preventScroll: true });
}
function closeAgeingDialog({ restoreFocus = true } = {}) {
  if (!AGE_DLG) return;
  const { overlay, trigger } = AGE_DLG;
  AGE_DLG = null;
  AGE.open = false; AGE.error = "";
  overlay.remove();
  document.body.classList.remove("ei-sheet-open");
  const btn = $("financeAgeBtn");
  btn?.setAttribute("aria-expanded", "false");
  if (restoreFocus) (btn || (trigger && document.contains(trigger) ? trigger : null))?.focus?.();
}
function renderFinanceAgeing() {
  const host = $("financeAgeing");
  if (host) host.innerHTML = financeAgeingHtml();
}
function financeAgeingHtml() {
  if (CLS.on || (!AGE.on && !financeClassActive())) return ""; // the analytic view carries its own ageing detail
  const s = AGE.sum;
  if (s.status === "idle" || s.status === "loading") return `<div class="ei-state" role="status"><span class="table-loading-spinner" aria-hidden="true"></span> Loading ageing...</div>`;
  if (s.status === "error") return `<div class="ei-state ${s.missing ? "ei-state-unavailable" : "error"}" role="${s.missing ? "status" : "alert"}">${escapeHtml(s.missing ? AGE_MISSING_TEXT : `Ageing could not be loaded. ${s.error}`)}${s.missing ? "" : ` <button type="button" class="mis-retry-btn" data-act="age-retry" data-list="finance">Retry</button>`}</div>`;
  const d = s.data || {};
  if (!AGE.on) return d.filtered_receivables ? `<div class="ei-asof-row"><span>Filtered receivables</span><strong>${escapeHtml(formatCurrencyINR(d.filtered_receivables.total_amount))}</strong></div>` : "";
  const all = Array.isArray(d) ? d : d.groups || [];
  const want = LISTS.finance.st.filter;
  const groups = financeClassActive() ? [...all] : all.filter((g) => want === "all" || g.group === want);
  if (d.filtered_receivables && financeClassActive()) groups.push({ ...d.filtered_receivables, group: "filtered", label: "Filtered receivables" });
  const bounds = (Array.isArray(d.bounds) && d.bounds.length ? d.bounds : AGE.bounds).map(Number);
  const labels = ageLabels(bounds);
  const asOf = d.as_of || ageAsOf();
  if (!groups.length) return `<div class="ei-state ei-state-unavailable" role="status">No ageing figures were returned for this scope.</div>`;
  const range = AGE.min !== null || AGE.max !== null ? ` · bills aged ${AGE.min ?? 0}${AGE.max !== null ? `–${AGE.max}` : "+"} days only` : "";
  AGE_DETAIL.clear();
  return `<section class="fin-ageing" aria-label="Ageing summary">
    <header class="fin-ageing-head"><h3 class="fin-ageing-title">Ageing</h3><span class="ei-asof">As of ${escapeHtml(formatDateIN(asOf))} · ${ageBasisHtml()}${escapeHtml(range)}</span></header>
    <div class="fin-ageing-groups">${groups.map((g) => ageGroupHtml(g, labels)).join("")}</div>
  </section>`;
}
const AGE_DETAIL = new Map(); // group key -> { name, html, asOf } for the breakdown dialog
function ageGroupHtml(g, labels) {
  const amts = Array.isArray(g.bucket_amounts) ? g.bucket_amounts.map((v) => (v === null || v === undefined ? null : Number(v))) : [];
  const cnts = Array.isArray(g.bucket_bill_counts) ? g.bucket_bill_counts : [];
  const name = g.label || g.group || "Group";
  if (amts.length !== labels.length) return `<div class="ei-state error" role="alert">${escapeHtml(name)}: the ageing bands returned do not match the bands asked for.</div>`;
  const total = g.total_amount !== null && g.total_amount !== undefined ? Number(g.total_amount) : amts.reduce((a, v) => a + (v || 0), 0);
  const pos = amts.reduce((a, v) => a + Math.max(0, v || 0), 0);
  const cls = (i) => ageBandClass(i, labels.length);
  const money = (v) => (v === null ? "–" : formatCurrencyINR(v));
  const pct = (v) => (pos > 0 && v > 0 ? `${Math.round((v / pos) * 1000) / 10}%` : "–");
  const hasUndated = Number(g.undated_bill_count) > 0 || Number(g.undated_amount || 0) !== 0;
  // Slim distribution bar (positive balances only; credit bands and zero totals are stated in the table, never drawn as negative length).
  const bar = pos > 0 ? amts.map((v, i) => (v > 0 ? `<span class="fin-age-seg ${cls(i)}" style="width:${(v / pos) * 100}%" title="${escapeHtml(`${labels[i]} days: ${money(v)}`)}"></span>` : "")).join("") : "";
  const barAria = escapeHtml(`${name}: ${labels.map((l, i) => `${l} days ${money(amts[i])}`).join(", ")}`);
  const bth = (l, i) => `<th scope="col" class="num ${cls(i)}"><i class="fin-age-key" aria-hidden="true"></i>${escapeHtml(l)}</th>`;
  const table = `<table class="fin-age-mini fin-age-mini-h">
      <thead><tr><th scope="col">Age (days)</th>${labels.map(bth).join("")}${hasUndated ? `<th scope="col" class="num fin-age-und">No date</th>` : ""}</tr></thead>
      <tbody>
        <tr><th scope="row">Outstanding</th>${amts.map((v) => `<td class="num${v !== null && v < 0 ? " fin-age-neg" : ""}">${escapeHtml(money(v))}</td>`).join("")}${hasUndated ? `<td class="num fin-age-und">${escapeHtml(money(Number(g.undated_amount)))}</td>` : ""}</tr>
        <tr><th scope="row">Share</th>${amts.map((v) => `<td class="num">${pct(v)}</td>`).join("")}${hasUndated ? `<td class="num fin-age-und">–</td>` : ""}</tr>
        <tr><th scope="row">Bills</th>${amts.map((_, i) => `<td class="num">${cnts[i] != null ? escapeHtml(formatIntegerIN(cnts[i])) : "–"}</td>`).join("")}${hasUndated ? `<td class="num fin-age-und">${g.undated_bill_count != null ? escapeHtml(formatIntegerIN(g.undated_bill_count)) : "–"}</td>` : ""}</tr>
      </tbody></table>`;
  // Narrow screens: the same figures as a vertical band list (one row per band).
  const tableV = `<table class="fin-age-mini fin-age-mini-v"><thead><tr><th scope="col">Age (days)</th><th scope="col" class="num">Outstanding</th><th scope="col" class="num">Share</th><th scope="col" class="num">Bills</th></tr></thead><tbody>${labels.map((l, i) => `<tr><th scope="row"><i class="fin-age-key ${cls(i)}" aria-hidden="true"></i>${escapeHtml(l)}</th><td class="num${amts[i] !== null && amts[i] < 0 ? " fin-age-neg" : ""}">${escapeHtml(money(amts[i]))}</td><td class="num">${pct(amts[i])}</td><td class="num">${cnts[i] != null ? escapeHtml(formatIntegerIN(cnts[i])) : "–"}</td></tr>`).join("")}${hasUndated ? `<tr class="fin-age-und"><th scope="row">No date</th><td class="num">${escapeHtml(money(Number(g.undated_amount)))}</td><td class="num">–</td><td class="num">${g.undated_bill_count != null ? escapeHtml(formatIntegerIN(g.undated_bill_count)) : "–"}</td></tr>` : ""}</tbody></table>`;
  const stat = (k, v) => (v ? `<li><span class="fin-chip-lab">${escapeHtml(k)}</span><b>${escapeHtml(v)}</b></li>` : "");
  const stats = [
    stat("Total outstanding", formatCurrencyINR(total)),
    stat("Oldest bill", g.oldest_age_days != null ? `${formatIntegerIN(g.oldest_age_days)} days` : ""),
    stat("Average age", g.weighted_avg_age_days != null ? `${formatIntegerIN(Math.round(Number(g.weighted_avg_age_days)))} days` : ""),
    stat("Parties", g.party_count != null ? formatIntegerIN(g.party_count) : ""),
    stat("Bills", g.bill_count != null ? formatIntegerIN(g.bill_count) : ""),
    hasUndated ? stat("Not aged (no usable date)", money(Number(g.undated_amount))) : "",
  ].join("");
  AGE_DETAIL.set(g.group || name, {
    name,
    html: `<ul class="fin-age-stats" aria-label="Ageing figures">${stats}</ul>
      <div class="fin-age-bar fin-age-bar-lg" role="img" aria-label="${barAria}">${bar}</div>
      ${table}${tableV}
      <p class="fin-age-meta">Average age is weighted by amount. Credit bands are shown in the table with their sign and are not drawn in the bar.</p>`,
  });
  return `<div class="fin-age-group" data-group="${escapeHtml(g.group || "")}">
    <button type="button" class="fin-age-row" data-act="age-detail" data-group="${escapeHtml(g.group || name)}" aria-haspopup="dialog" aria-label="Open ageing breakdown for ${escapeHtml(name)}">
      <span class="fin-age-name">${escapeHtml(name)}</span><b class="fin-age-total">${escapeHtml(formatCurrencyINR(total))}</b><span class="fin-age-go" aria-hidden="true">Breakdown <i></i></span>
      <span class="fin-age-bar" role="img" aria-label="${barAria}">${bar}</span>
    </button>
  </div>`;
}
let AGE_BRK = null; // { overlay, trigger }
function openAgeBreakdown(key) {
  const d = AGE_DETAIL.get(key);
  if (!d || AGE_BRK) return;
  const asOf = AGE.sum.data?.as_of || ageAsOf();
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay fin-age-overlay fin-brk-overlay";
  overlay.innerHTML = `<div class="modal-window fin-age-dialog fin-brk-dialog" role="dialog" aria-modal="true" aria-labelledby="financeBrkTitle">
    <div class="modal-header"><div><h2 id="financeBrkTitle" class="finance-modal-title">${escapeHtml(d.name)}</h2><div class="finance-modal-subtitle">Ageing as of ${escapeHtml(formatDateIN(asOf))} · ${escapeHtml(AGE_BASIS_LABEL)}</div></div>
      <button type="button" class="modal-close-btn" data-act="brk-close" aria-label="Close ageing breakdown" title="Close">${ICON_X}</button></div>
    <div class="modal-content fin-brk-body">${d.html}</div></div>`;
  document.body.appendChild(overlay);
  AGE_BRK = { overlay, trigger: document.activeElement };
  setTimeout(() => { if (AGE_BRK) document.body.classList.add("ei-sheet-open"); }, 0);
  overlay.addEventListener("mousedown", (ev) => { if (ev.target === overlay) closeAgeBreakdown(); });
  overlay.addEventListener("click", (ev) => { if (ev.target.closest('[data-act="brk-close"]')) closeAgeBreakdown(); });
  overlay.addEventListener("keydown", (ev) => { if (ev.key === "Tab") trapTab(overlay.querySelector(".fin-brk-dialog"), ev); });
  overlay.querySelector(".modal-close-btn")?.focus?.();
}
function closeAgeBreakdown({ restoreFocus = true } = {}) {
  if (!AGE_BRK) return;
  const { overlay, trigger } = AGE_BRK;
  AGE_BRK = null;
  overlay.remove();
  document.body.classList.remove("ei-sheet-open");
  if (restoreFocus && trigger && document.contains(trigger)) trigger.focus?.();
}
async function loadAgeingSummary() {
  if (!AGE.on && !financeClassActive()) return;
  const token = beginRequest("finance:age-sum");
  AGE.sum = { status: "loading", data: null, error: "", missing: false };
  renderFinanceAgeing();
  const { data, error } = await settle(supabase.rpc(AGE_RPC_SUMMARY, { ...(AGE.on ? ageArgs() : {}), ...financeClassArgs() }));
  if (!isLatestRequest("finance:age-sum", token) || (!AGE.on && !financeClassActive())) return;
  AGE.sum = error ? { status: "error", data: null, error: errorMessage(error), missing: ageMissing(error) } : { status: "ok", data: data || null, error: "", missing: false };
  renderFinanceAgeing();
}
function reloadFinanceAgeing() {
  closeAgeBreakdown({ restoreFocus: false });
  const L = LISTS.finance;
  L.st.rows = []; L.st.total = 0; L.st.done = false;
  renderListToolbar("finance");
  renderFinanceAgeing();
  loadAgeingSummary();
  loadList("finance");
}
function applyAgeingSettings() {
  const b = parseAgeBounds($("financeAgeBounds")?.value);
  const mn = parseAgeInt($("financeAgeMin")?.value), mx = parseAgeInt($("financeAgeMax")?.value);
  const asOf = $("financeAgeAsOf")?.value || "";
  const err = b.error || mn.error || mx.error || (mn.value !== null && mx.value !== null && mn.value > mx.value ? "The minimum age cannot be greater than the maximum age." : "") || (asOf && !Number.isFinite(Date.parse(asOf)) ? "Enter a valid as-of date." : "");
  if (err) { AGE.error = err; const e = $("financeAgeError"); if (e) e.textContent = err; return; }
  closeAgeingDialog({ restoreFocus: false });
  Object.assign(AGE, { on: true, open: false, error: "", bounds: b.bounds, min: mn.value, max: mx.value, asOf: asOf === String(SUMMARY_STATE.row?.financial_position_date || "").slice(0, 10) ? "" : asOf });
  reloadFinanceAgeing();
}
function resetAgeing() {
  closeAgeingDialog({ restoreFocus: false });
  const wasOn = AGE.on;
  Object.assign(AGE, { on: false, open: false, error: "", min: null, max: null, asOf: "", bounds: [30, 60, 90], sum: { status: "idle", data: null, error: "", missing: false } });
  beginRequest("finance:age-sum");
  if (wasOn) reloadFinanceAgeing(); else renderListToolbar("finance");
}
function ageTableHtml(rows) {
  const labels = ageLabels(AGE.bounds);
  const cell = (v) => (v === null || v === undefined || Number(v) === 0 ? `<td class="num fin-age-zero">–</td>` : `<td class="num">${escapeHtml(formatCurrencyINR(v))}</td>`);
  return `<table class="finance-table finance-age-table">
    <thead><tr>${th("Party")}${th("Group")}${th("Bills", true)}${labels.map((l, i) => `<th class="num ${ageBandClass(i, labels.length)}" data-band title="Outstanding aged ${escapeHtml(l)} days" scope="col">${escapeHtml(l)}</th>`).join("")}${th("Outstanding", true, "Net of the selected bills for the age range, with the party's balance direction")}${th("Oldest (days)", true)}${th("Avg age (days)", true)}</tr></thead>
    <tbody>
      ${rows.map((row, index) => {
        const a = Array.isArray(row.bucket_amounts) && row.bucket_amounts.length === labels.length ? row.bucket_amounts : null;
        return `<tr data-party-index="${index}" tabindex="0" aria-haspopup="dialog" aria-label="View outstanding bills for ${escapeHtml(row.party_name || "party")}">
          <td>${escapeHtml(row.party_name || "-")}</td><td>${escapeHtml(row.mis_group_name || "-")}</td>
          <td class="num">${escapeHtml(formatIntegerIN(row.bill_count))}</td>
          ${a ? a.map(cell).join("") : labels.map(() => `<td class="num fin-age-zero" title="Bands returned do not match the bands asked for">n/a</td>`).join("")}
          <td class="num fin-amt-cell">${finMagnitudeHtml(row)}</td>
          <td class="num">${row.oldest_age_days != null ? escapeHtml(formatIntegerIN(row.oldest_age_days)) : "–"}</td>
          <td class="num">${row.weighted_avg_age_days != null ? escapeHtml(formatIntegerIN(Math.round(Number(row.weighted_avg_age_days)))) : "–"}</td>
        </tr>`;
      }).join("")}
    </tbody>
  </table>`;
}

// Products filters (ei_sales_mtd_product_page): anchor, selling region and godown, the four hierarchy ids, active-only and the server sort.
const productFilterArgs = () => ({ p_anchor: SX.anchor || null, p_region: intOrNull(SX.region), p_godown: intOrNull(SX.godown), ...hierarchyArgs(SX.hier), p_active_only: SX.activeOnly, p_sort: SX.prod.sort });
const LISTS = {
  finance: {
    p: "finance", title: "Finance", noun: "parties", get rpc() { return AGE.on ? AGE_RPC_PAGE : "get_mis_finance_party_page"; }, wrapId: "financePartyTableWrap",
    shell: ".finance-table-shell", loadingMsg: "Loading finance parties...", retryKey: "finance",
    summaryTable: "v_mis_finance_tab_summary", summarySelect: "finance_scope_note", errorText: "Finance basis note could not be loaded.",
    placeholder: "Search party or group", st: newListState("payables"), sum: { status: "idle", data: null, error: "" },
    args: (st) => ({ p_group_filter: financeGroupScope(), p_search: st.search, p_limit: st.size, p_offset: st.offset, ...(AGE.on ? ageArgs() : {}), ...financeClassArgs() }),
    parse: finParse, summaryHtml: financeBasisHtml, key: (r) => `${r.party_name}|${r.mis_group_name}`,
    filterConfig: () => ({
      title: "Outstanding Group", ariaLabel: "Finance filters",
      options: [
        { value: "payables", label: "Payables — Sundry Creditors" },
        { value: "receivables", label: "Receivables — Sundry Debtors" },
        { value: "all", label: "All" },
      ],
    }),
    activeFilters: (st) => (st.filter === "all" ? 0 : 1) + Object.keys(financeClassArgs()).length, defaultFilter: "payables",
    emptyText: "No parties found for this scope.", loadErrText: "Failed to load finance parties.", loadingText: "Loading parties...",
  },
  sales: {
    p: "sales", title: "Sales Performance", noun: "products", rpc: "ei_sales_mtd_product_page", wrapId: "salesProductTableWrap",
    shell: ".sales-table-shell", loadingMsg: "Loading sales products...", retryKey: "sales",
    summaryTable: "v_ei_sales_mtd_summary", summarySelect: "*", errorText: "Sales summary could not be loaded.",
    host: () => $("salesView"), placeholder: "Search product", st: newListState(null), sum: { status: "idle", data: null, error: "" },
    args: (st) => ({ p_search: st.search, p_limit: st.size, p_offset: st.offset, ...productFilterArgs() }),
    parse: arrParse, summaryHtml: salesSummaryHtml, key: (r) => String(r.product_id ?? r.product_name),
    emptyText: "No products found.", loadErrText: "Failed to load sales products.", loadingText: "Preparing sales table...",
    onSummary() { renderSalesScope(); },
  },
  inventory: {
    p: "inventory", title: "Materials Inventory", noun: "items", rpc: "get_mis_inventory_item_page", wrapId: "inventoryItemTableWrap",
    shell: ".inventory-table-shell", loadingMsg: "Loading inventory items...", retryKey: "inventory",
    summaryTable: "v_mis_inventory_tab_summary", summarySelect: "*", errorText: "Materials summary could not be loaded.",
    placeholder: "Search item, code, or classification", st: newListState("all"), sum: { status: "idle", data: null, error: "" },
    args: (st) => xsPageArgs("inventory", st, { p_source_kind: st.filter, p_search: st.search, p_limit: st.size, p_offset: st.offset }),
    onScope: () => {},
    parse: arrParse, summaryHtml: inventorySummaryHtml, filterConfig: inventoryFilterConfig, key: (r) => `${r.inv_stock_item_id ?? r.code ?? r.item_name}|${r.source_kind ?? ""}`,
    activeFilters: () => stockActiveFilters("inventory"), defaultFilter: "all",
    emptyText: "No items found.", loadErrText: "Failed to load inventory items.", loadingText: "Preparing inventory table...",
    // Called once the summary arrives: a non-canonical contract can never leave a category filter applied.
    onSummary(L) {
      const canon = L.sum.status === "ok" ? inventoryCanonicalAvailable(L.sum.data) : null;
      const safe = sanitizeInventoryFilter(L.st.filter, canon);
      if (safe !== L.st.filter) {
        L.st.filter = safe;
        L.st.page = 1;
        renderListToolbar("inventory");
        loadList("inventory");
      }
    },
  },
  fg: {
    p: "fg", title: "Finished Goods", noun: "SKUs", rpc: "get_mis_finished_goods_sku_page", wrapId: "fgSkuTableWrap",
    shell: ".fg-table-shell", loadingMsg: "Loading Finished Goods SKUs...", retryKey: "finished-goods",
    summaryTable: "v_mis_finished_goods_tab_summary", summarySelect: "*", errorText: "Finished goods summary could not be loaded.",
    placeholder: "Search SKU, item, or classification", st: newListState("all"), sum: { status: "idle", data: null, error: "" },
    args: (st) => xsPageArgs("fg", st, { p_mos_filter: st.filter, p_search: st.search, p_limit: st.size, p_offset: st.offset }),
    parse: arrParse, summaryHtml: fgSummaryHtml, key: (r) => String(r.sku_id ?? `${r.item}|${r.pack_size}|${r.uom}`),
    filterConfig: () => ({ title: "Months of stock", ariaLabel: "Finished Goods filters", options: fgFilterOptions() }),
    activeFilters: () => stockActiveFilters("fg"), defaultFilter: "all",
    emptyText: "No SKUs found.", loadErrText: "Failed to load Finished Goods SKUs.", loadingText: "Preparing Finished Goods table...",
  },
};

// Canonical control glyphs: the shared ui-icons stroke grammar (filter / search / close). `sort` is not in the shared set, so it is drawn
// in the same grammar here (shared component untouched).
const GLYPH = (name, size = 16) => iconHtml(name, size);
const ICON_SORT = { value_desc: `<svg class="sasv-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4v16"/><path d="m3 16 4 4 4-4"/><path d="M14 6h7M14 12h5M14 18h3"/></svg>`, value_asc: `<svg class="sasv-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 20V4"/><path d="m3 8 4-4 4 4"/><path d="M14 6h3M14 12h5M14 18h7"/></svg>`, key: `<svg class="sasv-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h10M4 12h7M4 17h4"/><path d="m16 15 3 3 3-3"/><path d="M19 6v12"/></svg>` };
const ICON_X = `<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18" stroke="currentColor" stroke-width="2" stroke-linecap="round"></line><line x1="6" y1="6" x2="18" y2="18" stroke="currentColor" stroke-width="2" stroke-linecap="round"></line></svg>`;
const ICON_FILTER_LEGACY = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon></svg>`;

function listToolbarHtml(L) {
  const p = L.p;
  if ((p === "inventory" || p === "fg") && isPanelMode(p) && !xsCap(p)) return ""; // nothing in this mode would follow a search or filter
  const st = L.st;
  const f = L.filterConfig ? L.filterConfig() : null;
  const active = L.activeFilters ? L.activeFilters(st) : 0;
  const filter = f
    ? `
      <div id="${p}FilterWrapper" class="${p}-filter-wrapper" data-list="${p}">
        <button id="${p}FilterBtn" type="button" class="${p}-filter-btn ${active ? `${p}-filter-btn--active` : ""}" title="Filters" aria-label="Filters" aria-haspopup="dialog" aria-expanded="false" aria-controls="${p}FilterDrawer" data-act="filter-toggle" data-list="${p}">
          ${GLYPH("filter")}
          <span class="${p}-filter-badge" style="${active ? "" : "display:none"}">${active || ""}</span>
        </button>
        <div id="${p}FilterDrawer" class="${p}-filter-drawer" role="dialog" aria-label="${escapeHtml(f.ariaLabel)}">
          <div class="ei-drawer-head"><span class="ei-drawer-title">${escapeHtml(f.title)}</span>
            <button type="button" class="ei-drawer-close" data-act="drawer-close" data-list="${p}" aria-label="Close filters" title="Close">${ICON_X}</button></div>
          ${p === "inventory" || p === "fg" ? stockDrawerBodyHtml(p) : `<div class="${p}-filter-section-title">${escapeHtml(f.title)}</div>
          <ul class="${p}-filter-list">
            ${f.options.map((o) => `<li><label><input type="radio" name="${p}Filter" value="${escapeHtml(o.value)}" ${st.filter === o.value ? "checked" : ""} ${o.disabled ? "disabled" : ""} /> ${escapeHtml(o.label)}</label></li>`).join("")}
          </ul>
          ${p === "finance" ? `<div id="financeClassFields"></div>` : ""}
          ${f.note ? `<div class="ei-drawer-note">${escapeHtml(f.note)}</div>` : ""}`}
        </div>
      </div>`
    : "";
  // Canonical order: filter, (sort where the contract has one), search. Lists page server-side in a fixed order, so no sort is offered.
  return `
    <div class="${p}-toolbar ei-toolbar">
      ${filter}${p === "inventory" || p === "fg" ? stockSortHtml(p) : ""}
      <div class="${p}-search-wrap ei-searchbox">
        <span class="ei-search-icon" aria-hidden="true">${GLYPH("search", 14)}</span>
        <input id="${p}Search" type="text" value="${escapeHtml(st.search)}" placeholder="${escapeHtml(L.placeholder)}" aria-label="${escapeHtml(L.placeholder)}" />
        <button id="${p}SearchClear" type="button" class="input-clear-btn" title="Clear search" aria-label="Clear search" data-act="search-clear" data-list="${p}" style="${st.search ? "" : "display:none"}">${ICON_X}</button>${(p === "inventory" || p === "fg") && !isPanelMode(p) ? `<span id="${p}RowCount" class="ei-searchcount" role="status" aria-live="polite">${xsRowCountText(p)}</span>` : ""}
      </div>
      ${p === "finance" ? classControlHtml() + ageingControlsHtml() + financeExportControlHtml() + `<span id="financeRowCount" class="ei-rowcount" role="status" aria-live="polite" aria-label="Matching parties">${financeRowCountHtml()}</span>` : p === "sales" ? salesExportBtnHtml("prod", "Export all matching rows as CSV") : p === "inventory" || p === "fg" ? stockToolbarExtraHtml(p) : ""}
    </div>
    ${p === "inventory" || p === "fg" ? `<p id="${p}ExportStatus" class="ei-note" role="status">${escapeHtml(XS[p].note || "")}</p>` : ""}
    ${p === "finance" ? `${ageingPanelHtml()}<p id="financeExportStatus" class="ei-note" role="status"></p>` : ""}`;
}

function renderListToolbar(p) {
  const host = $(`${p}Toolbar`);
  if (host && !filterDrawerOf(p).drawer?.classList.contains("open")) host.innerHTML = listToolbarHtml(LISTS[p]);
}

function renderListSummary(p) {
  const L = LISTS[p];
  const el = $(`${p}ScopeNote`);
  if (el) el.innerHTML = L.summaryHtml(L);
}

function renderListShell(p) {
  const L = LISTS[p];
  const host = L.host ? L.host() : tabPanel;
  if (!host) return;
  const stock = p === "inventory" || p === "fg";
  host.innerHTML = stock ? `
    <div class="ei-lens ei-lens-${p} xs xs-${p}" data-x-lens="${p}">
      ${lensHeadHtml(L.title)}
      ${stockBarHtml(p)}
      <div id="${p}ScopeNote" class="${p}-scope-note ei-scope"></div>
      <div id="${p}Chips">${xsChipsHtml(p)}</div>
      <div id="${p}Toolbar"></div>
      <div class="${p}-table-shell" id="${p}Panel" role="tabpanel" aria-labelledby="${p}Mode-${XS[p].mode}">
        <div id="${L.wrapId}" class="${p}-table-wrap" data-x-lens="${p}"></div>
      </div>
    </div>` : `
    <div class="ei-lens ei-lens-${p}">
      ${L.host ? "" : lensHeadHtml(L.title)}
      ${p === "finance" ? `<div id="financeMetrics" class="ei-metrics-host"></div><div id="financeAgeing" class="fin-ageing-host"></div>` : ""}
      ${p === "sales" ? `<div id="salesProdAnalysis"></div>` : ""}
      <div id="${p}ScopeNote" class="${p}-scope-note ei-scope"></div>
      <div id="${p}Toolbar"></div>
      <div class="${p}-table-shell">
        <div id="${L.wrapId}" class="${p}-table-wrap"${p === "finance" && CLS.on ? " hidden" : ""}></div>
        ${p === "finance" ? `<div id="financeClassView" class="finance-table-wrap fin-class-view"${CLS.on ? "" : " hidden"}></div>` : ""}
      </div>
    </div>`;
  if (p === "finance") { renderFinanceMetrics(); renderFinanceAgeing(); if ((AGE.on || financeClassActive()) && AGE.sum.status === "idle") loadAgeingSummary(); }
  renderListSummary(p);
  renderListToolbar(p);
  renderListTable(p);
  if (p === "finance") syncClassView();
  if (p === "sales") renderProdAnalysisShell();
}

async function loadListTab(p) {
  if (!tabPanel) return;
  if (!can(p === "fg" ? "finished-goods" : p)) return; // each list lens needs its own view right
  const L = LISTS[p];
  L.st.rows = [];
  L.st.total = 0;
  L.st.loading = true;
  L.st.error = "";
  L.sum = { status: "loading", data: null, error: "" };
  renderListShell(p);
  if (p === "inventory" || p === "fg") xsEnsure(p);
  await Promise.all([loadListSummary(p), loadList(p)]);
}

async function loadListSummary(p) {
  const L = LISTS[p];
  const token = beginRequest(`${p}:summary`);
  const r = await settle(supabase.from(L.summaryTable).select(L.summarySelect).single());
  if (!isLatestRequest(`${p}:summary`, token)) return;
  if (r.error) {
    console.error(`[MIS] ${L.title} summary load failed`, r.error);
    L.sum = { status: "error", data: null, error: errorMessage(r.error) };
  } else {
    L.sum = { status: "ok", data: r.data || null, error: "" };
  }
  renderListSummary(p);
  renderToolbarUnlessTyping(`${p}Search`, () => renderListToolbar(p));
  L.onSummary?.(L);
}

// Incremental retrieval over the installed offset/limit contract (deterministic server ORDER BY, total in every row). One request in
// flight per list; a reset (filter, search, lens change) advances the same latest-wins token so an older chunk is ignored.
async function loadList(p, { append = false, retry = false } = {}) {
  const L = LISTS[p];
  const st = L.st;
  const key = `${p}:page`;
  if (append) {
    if (st.loading || st.more.loading || st.done || (st.more.error && !retry)) return;
    st.more = { loading: true, error: "" };
    st.offset = st.rows.length;
  } else {
    st.offset = 0;
    st.done = false;
    st.more = { loading: false, error: "" };
    st.loading = true;
    st.error = "";
    if (p === "finance") { syncFinanceRowCount(); if (CLS.on) loadClassView(); }
  }
  const token = beginRequest(key);
  if (append) renderListTable(p);
  else {
    if (!st.rows.length) renderListTable(p);
    setTableLoading(L.shell, true, L.loadingMsg);
  }

  const { data, error } = await settle(supabase.rpc(L.rpc, L.args(st)));
  if (!isLatestRequest(key, token)) return; // a newer query owns the state

  if (!append) { setTableLoading(L.shell, false); st.loading = false; }
  if (p === "finance" && error && !append) st.error = errorMessage(error);
  if (p === "finance" && !append) syncFinanceRowCount();
  if (error) {
    console.error(`[MIS] ${L.title} page load failed`, error);
    if (append) {
      st.more = { loading: false, error: errorMessage(error) }; // earlier rows stay; Retry asks for the same chunk again
    } else {
      st.rows = [];
      st.total = 0;
      st.error = p === "finance" && AGE.on && ageMissing(error) ? AGE_MISSING_TEXT : errorMessage(error);
      ACTIVE_TAB_FAILED = true;
    }
    renderListTable(p);
    return;
  }
  const parsed = L.parse(data);
  if (p === "fg") { await fgAttachOrigin(parsed.rows); if (!isLatestRequest(key, token)) return; }
  const merged = append ? mergeRows(st.rows, parsed.rows, L.key) : { rows: parsed.rows, added: parsed.rows.length };
  if (!append) st.resetScroll = true; // a new query starts at the top; appends keep the position
  st.rows = merged.rows;
  st.total = parsed.total;
  st.more = { loading: false, error: "" };
  if (p === "finance") syncFinanceRowCount();
  st.done = listIsDone({ held: st.rows.length, total: parsed.total, chunk: parsed.rows.length, size: st.size, added: merged.added });
  if (!append) renderToolbarUnlessTyping(`${p}Search`, () => renderListToolbar(p));
  renderListTable(p);
}

let PENDING_FOCUS_ID = "";
function restorePendingFocus() {
  if (!PENDING_FOCUS_ID) return;
  const el = $(PENDING_FOCUS_ID);
  PENDING_FOCUS_ID = "";
  el?.focus?.();
}

function setListFilter(p, value) {
  const L = LISTS[p];
  const canon = p === "inventory" && L.sum.status === "ok" ? inventoryCanonicalAvailable(L.sum.data) : null;
  L.st.filter = p === "inventory" ? sanitizeInventoryFilter(value, canon) : value || L.defaultFilter;
  L.st.page = 1;
  if (p === "finance") {
    // Choosing Creditors or All clears every classification value and omits its arguments in the same step; the drawer stays open.
    if (value !== "receivables") financeClass = { partition: "all" };
    commitFinanceFilters();
    return;
  }
  if (p === "inventory" || p === "fg") { PENDING_FOCUS_ID = `${p}FilterBtn`; xsScopeChanged(p); restorePendingFocus(); return; }
  closeAllFilterDrawers();
  renderListToolbar(p);
  if (p === "finance") { renderFinanceAgeing(); if (AGE.on) loadAgeingSummary(); }
  PENDING_FOCUS_ID = `${p}FilterBtn`;
  restorePendingFocus();
  loadList(p);
}

function setListSearch(p, value) {
  const next = String(value || "").trim();
  const L = LISTS[p];
  if (next === L.st.search) return;
  L.st.search = next;
  L.st.page = 1;
  if (p === "inventory" || p === "fg") { xsScopeChanged(p); return; }
  loadList(p);
}

function clearListSearch(p) {
  const L = LISTS[p];
  L.st.search = "";
  L.st.page = 1;
  renderListToolbar(p);
  $(`${p}Search`)?.focus?.();
  if (p === "inventory" || p === "fg") { xsScopeChanged(p); $(`${p}Search`)?.focus?.(); return; }
  loadList(p);
}

// ---- tables -------------------------------------------------------------------------------------------------------
const th = (label, num, title) => `<th${num ? ' class="num"' : ""}${title ? ` title="${escapeHtml(title)}"` : ""} scope="col">${escapeHtml(label)}</th>`;

function renderListTable(p) {
  const L = LISTS[p];
  const wrap = $(L.wrapId);
  if (!wrap) return;
  if ((p === "inventory" || p === "fg") && isPanelMode(p)) {
    disposeMore(p);
    wrap.innerHTML = p === "inventory" ? inventoryPanelHtml() : fgCoverageHtml();
    applyRecordCards(wrap);
    return;
  }
  if (!L.st.rows.length) {
    disposeMore(p);
    wrap.innerHTML = renderTableState(p, {
      loading: L.st.loading, error: L.st.error, loadingText: L.loadingText,
      emptyText: L.st.search ? `No ${L.noun} match "${L.st.search}".` : L.emptyText,
      errorText: L.loadErrText, retryKey: L.retryKey,
    });
    return;
  }
  const top = L.st.resetScroll ? 0 : wrap.scrollTop; // appends and detail returns never jump the scroll position
  L.st.resetScroll = false;
  wrap.innerHTML = (p === "fg" && XS.fg.mode === "distribution" ? fgLocationHtml() : "") + TABLES[p](L.st.rows);
  if (p === "inventory" || p === "fg") syncStockRowCount(p);
  if (p === "finance") bindFinanceRows(wrap);
  applyRecordCards(wrap);
  wrap.insertAdjacentHTML("beforeend", moreHtml(p, { ...L.st.more, done: L.st.done }));
  wrap.scrollTop = top;
  armMore(wrap, p, () => loadList(p, { append: true }));
}

function bindFinanceRows(wrap) {
  const rows = LISTS.finance.st.rows;
  wrap.querySelectorAll("tbody tr").forEach((tr) => {
    const open = () => {
      const row = rows[Number(tr.getAttribute("data-party-index"))];
      if (row) openFinancePartyDetails(row);
    };
    tr.addEventListener("click", open);
    tr.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        open();
      }
    });
  });
}

function formatMosStatusLabel(value) {
  switch (value) {
    case "ZERO_STOCK": return "Zero Stock";
    case "BELOW_1_MONTH": return "Below 1 Month";
    case "ONE_TO_THREE_MONTHS": return "1 to 3 Months";
    case "ABOVE_6_MONTHS": return "Above 6 Months";
    case "NORMAL": return "Normal";
    default: return value || "-";
  }
}

function formatInventoryClassification(row) {
  return [row.subcategory_label, row.group_label, row.subgroup_label]
    .filter((value) => value != null && String(value).trim() !== "")
    .join(" › ");
}

// Signed share cell: exact text always; a restrained bar only when the share is a meaningful 0..100 value (never clipped, never for negative, over-100 or unavailable).
function prdShareHtml(v, { bar = true } = {}) {
  if (!hasValue(v) || !Number.isFinite(Number(v))) return `<span class="prd-share">Not available</span>`;
  const n = Number(v);
  const showBar = bar && n >= 0 && n <= 100;
  return `<span class="prd-share${n < 0 ? " is-neg" : ""}"><span class="prd-share-t">${escapeHtml(contributionText(v))}</span>${showBar ? `<span class="prd-share-track" aria-hidden="true"><i style="width:${n}%"></i></span>` : ""}</span>`;
}
const PRD_GROUP_ICON = { lead: "growing", slow: "declining", emerging: "growing", watch: "declining" };
const prdGroupLabel = (k) => PRD_GROUP_CELLS.find((x) => x.key === k).label;
const prdPeriodsText = (d) => { const f = prdCmpField(SX.prd.cmp); return d ? `Current ${periodSpan(periodOf(d, "CURRENT"))} against ${periodSpan(periodOf(d, f.m === "year_ago" ? "YEAR_AGO" : "PRECEDING"))} (${f.name})` : ""; };
// ---- Finance balance direction: one presentation for the registers, cards and party details (see finBalanceDirection in the model) ----
const FIN_ICON = { out: '<line x1="7" y1="17" x2="17" y2="7"/><polyline points="8 7 17 7 17 16"/>', in: '<line x1="17" y1="7" x2="7" y2="17"/><polyline points="16 17 7 17 7 8"/>', swap: '<polyline points="17 3 21 7 17 11"/><line x1="21" y1="7" x2="9" y2="7"/><polyline points="7 21 3 17 7 13"/><line x1="3" y1="17" x2="15" y2="17"/>', zero: '<polyline points="5 12.5 10 17.5 19 7.5"/>', none: '<circle cx="12" cy="12" r="8"/><line x1="12" y1="8" x2="12" y2="12.5"/><line x1="12" y1="16" x2="12.01" y2="16"/>' };
function finDirIcon(dir, size = 13) {
  return `<svg class="sasv-icon fin-dir-ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${FIN_ICON[dir.icon]}</svg>`;
}
// Compact, never colour alone: icon + short text. The long label and caveat sit in the tooltip and the page note.
const finDirHtml = (row, { long = false } = {}) => {
  const d = finBalanceDirection(row?.mis_group_name, row?.signed_outstanding_tally_value);
  return `<span class="fin-dir fin-dir-${d.tone}" data-card-skip data-fin-dir="${d.key}" title="${escapeHtml(`${d.label}. ${d.note}`)}">${finDirIcon(d)}<span>${escapeHtml(long ? d.label : d.short)}</span></span>`;
};
const finMagnitudeHtml = (row) => `<div class="fin-amt"><span class="fin-amt-v">${escapeHtml(formatCurrencyINR(row.outstanding_amount_mis_value))}</span>${finDirHtml(row)}</div>`;
const FIN_DIR_NOTE = "Direction comes from the party group and the original signed Tally balance, not the absolute amount. A reverse balance can include an advance or a credit adjustment; it is not necessarily a verified excess payment or receipt.";
const TABLES = {
  finance: (rows) => AGE.on ? ageTableHtml(rows) : `
    <table class="finance-table">
      <thead><tr>${th("Party")}${th("Group")}${th("Bills", true)}${th("Outstanding", true, "Absolute outstanding amount with its balance direction")}${th("Signed Balance", true)}</tr></thead>
      <tbody>
        ${rows.map((row, index) => `
          <tr data-party-index="${index}" tabindex="0" aria-haspopup="dialog" aria-label="View outstanding bills for ${escapeHtml(row.party_name || "party")}">
            <td>${escapeHtml(row.party_name || "-")}</td>
            <td>${escapeHtml(row.mis_group_name || "-")}</td>
            <td class="num">${escapeHtml(formatIntegerIN(row.bill_count))}</td>
            <td class="num fin-amt-cell">${finMagnitudeHtml(row)}</td>
            <td class="num">${escapeHtml(formatCurrencyINR(row.signed_outstanding_tally_value))}</td>
          </tr>`).join("")}
      </tbody>
    </table>`,
  sales: (rows) => `
    <table class="sales-table ei-detail-table">
      <thead><tr>${thx("Product")}${thx("SKUs", { num: true })}${thx("MTD billed sales", { num: true })}${thx("MTD actual units", { num: true })}${thx("MTD billed units", { num: true, opt: true })}${thx("Latest day sales", { num: true })}${thx("Latest day units", { num: true, opt: true })}${thx("Avg per product sales day", { num: true, opt: true, title: "Month-to-date billed sales divided by the days this product had sales" })}${thDet}</tr></thead>
      <tbody>
        ${rows.map((row) => `
          <tr${rowDlg()}>
            <td>${escapeHtml(row.product_name || "-")}</td>
            <td class="num">${escapeHtml(formatIntegerIN(row.sku_count))}</td>
            <td class="num">${escapeHtml(orWord(row.sales_value, formatCurrencyINR, "Not reported"))}</td>
            <td class="num">${escapeHtml(orWord(row.sales_units, formatNumberIN, "Not reported"))}</td>
            <td class="num ei-opt">${escapeHtml(orWord(row.billed_units, formatNumberIN, "Not reported"))}</td>
            <td class="num">${escapeHtml(orWord(row.latest_day_sales_value, formatCurrencyINR, "No sales"))}</td>
            <td class="num ei-opt">${escapeHtml(orWord(row.latest_day_sales_units, formatNumberIN, "No sales"))}</td>
            <td class="num ei-opt">${escapeHtml(orWord(row.average_daily_sales_value, formatCurrencyINR, "Not reported"))}</td>
            ${tdDet(row.product_name || "product")}
          </tr>`).join("")}
      </tbody>
    </table>`,
  inventory: inventoryTableHtml,
  fg: fgTableHtml,
};

const loadFinanceTab = () => loadListTab("finance");
const loadInventoryTab = () => loadListTab("inventory");
const loadFinishedGoodsTab = () => loadListTab("fg");

// ---------------------------------------------------------------------------
// Sales Performance (R3). Capability-gated read-only analytics over the installed ei_sales_* contracts, presented (R8) as six views in two
// groups (R8): Analyse (Summary, Products, History, Territory) and Review (Exceptions, Data Health). Every slot is its own latest-wins
// request (keys sales:*), invalidated on a lens switch, so a late response can never repaint another view/lens. Field names are the SQL
// result keys; the browser never aggregates, infers coverage or substitutes reported for certified. A filter that a view's contract cannot
// honour is DISCLOSED on that view (whole-business figures); it is never simulated in the browser.
// ---------------------------------------------------------------------------
const salesViews = () => salesViewList(can("sales"));
const idleRes = () => ({ status: "idle", data: null, message: "" });
const freshSalesResults = () => ({ dims: idleRes(), cmp: idleRes(), sumt: idleRes(), sumh: idleRes(), lt: idleRes(), sumrt: idleRes(), sumns: idleRes(), hist: idleRes(), terr: idleRes(), exc: idleRes(), excs: idleRes(), attr: idleRes(), cov: idleRes(), refresh: idleRes(), fac: idleRes(), lb: idleRes(), pscope: idleRes(), tscope: idleRes(), ttop: idleRes(), tfull: idleRes(), prow: idleRes(), ptop: idleRes(), pfull: idleRes(), prowc: idleRes(), pwb: idleRes(), rvdec: idleRes(), rvret: idleRes(), rvnos: idleRes() });
const idleMore = () => ({ loading: false, error: "", done: false });
const SX = {
  loadedAt: null, view: DEFAULT_SALES_VIEW, anchor: "", region: "", godown: "", activeOnly: false, notice: "", hier: emptyHierarchy(), facMonths: 1,
  filtersOpen: false, sortOpen: false, navOpen: false, productsStale: "all", itemView: "", histBasis: "",
  hist: { dim: "month", layout: "chart", months: 12, sort: "value_desc", search: "", size: 50, product: "", sku: "", measure: "value", group: "product", itemName: "" },
  terr: { group: "region", period: "mtd", from: "", to: "", sort: "value_desc", search: "", size: 50, shown: 50, assigned: emptyAssigned(), cmp: "year_ago", fTrend: "", fPerf: "", pin: "", trail: [], menuOpen: false },
  prd: { modal: "", mode: "sales", group: "product", period: "mtd", cmp: "year_ago", sort: "value_desc", search: "", size: 50, shown: 50, product: "", productName: "", fStatus: "", fGroup: "", pin: "", wbOpen: false, foldOpen: false },
  rv: { declinePct: REVIEW_DEFAULTS.declinePct, declineMinAbs: REVIEW_DEFAULTS.declineMinAbs, focus: false },
  hx: { left: null }, // heat map sideways scroll position (null until first painted)
  tdims: null, // canonical Territory lookups, requested with the first Territory response of a session
  sum: { period: "mtd", pdim: "product", tdim: "selling_region" },
  exc: { search: "", size: 50, shown: 50, eligibility: "", activity: "", cat: "decline", dsort: "delta", pin: "" },
  health: { view: "coverage", period: "mtd", kind: "", search: "" },
  scroll: {},
  res: freshSalesResults(),
  more: { hist: idleMore(), terr: idleMore(), exc: idleMore(), prow: idleMore() },
};
const SX_KEYS = { dims: "sales:dims", cmp: "sales:cmp", sumt: "sales:sumt", sumh: "sales:sumh", lt: "sales:lt", sumrt: "sales:sumrt", sumns: "sales:sumns", hist: "sales:hist", terr: "sales:terr", exc: "sales:exc", excs: "sales:excs", attr: "sales:attr", cov: "sales:cov", refresh: "sales:refresh", fac: "sales:fac", lb: "sales:lb", pscope: "sales:pscope", tscope: "sales:tscope", ttop: "sales:ttop", tfull: "sales:tfull", prow: "sales:prow", ptop: "sales:ptop", pfull: "sales:pfull", prowc: "sales:prowc", pwb: "sales:pwb", rvdec: "sales:rvdec", rvret: "sales:rvret", rvnos: "sales:rvnos" };
// Analytical slots share the cached, de-duplicated, sequenced request path (sxCached).
const SX_CACHED = new Set(["tscope", "ttop", "tfull", "lb", "lt", "sumt", "sumh", "sumrt", "sumns", "pscope", "ptop", "pfull", "prowc", "rvdec", "rvret", "rvnos", "excs", "attr"]);
const intOrNull = (v) => (v === "" || v == null || !Number.isFinite(Number(v)) ? null : Math.trunc(Number(v)));
const sxView = () => salesViews().find((v) => v.id === SX.view) || salesViews()[0];

function salesCommonArgs() {
  return { p_anchor: SX.anchor || null, p_region: intOrNull(SX.region), p_godown: intOrNull(SX.godown) };
}
// Hierarchy ids (p_category, p_subcategory, p_group_id, p_subgroup). NOT the history `p_group` grouping choice.
const hierArgs = () => hierarchyArgs(SX.hier);
// History and Territory both read ei_sales_history: p_group is derived from (dimension, layout) in one place (historyGroupArg).
const histArgs = (st) => ({
  ...salesCommonArgs(), p_months: st.months, p_group: historyGroupArg(st.dim, st.layout), p_product: intOrNull(SX.hist.product), p_sku: intOrNull(SX.hist.sku),
  p_active_only: SX.activeOnly, p_search: st.search || null, p_sort: st.sort, p_limit: st.size, p_offset: 0, ...hierArgs(),
});
// Exact parameter lists of the INSTALLED contracts (migration 20261126102211_executive_intelligence_r3_r4_reporting_parity.sql, final
// signatures); nothing else is sent. Comparison, window totals, history and exceptions accept the four hierarchy ids; coverage, refresh
// status and dimensions take none; the facility contract takes only anchor and months.
// Territory filters. Selling geography is the transaction's own region and godown (the shared Region/Godown filters); assigned
// classification, Debtor Type and the product filters are sent as the contract's p_filters keys, only when set.
const terrFilters = (assigned = true) => territoryFilters({ assigned: assigned ? SX.terr.assigned : {}, sellingRegion: SX.region, sellingGodown: SX.godown, hier: SX.hier, product: SX.hist.product, sku: SX.hist.sku, activeOnly: SX.activeOnly });
const terrBase = (period, extra) => ({ period, anchor: SX.anchor, ...extra });
const SX_CALLS = {
  dims: () => ["ei_sales_dimensions", {}],
  cmp: () => ["ei_sales_comparison", { p_anchor: SX.anchor || null, p_region: null, p_godown: null, p_product: null, p_sku: null, p_active_only: false, ...hierarchyArgs(emptyHierarchy()) }],
  sumh: () => ["ei_sales_history", histMonthlyArgs(SX.anchor)],
  sumrt: () => reviewCalls(emptyScope(), SX.anchor).returns,
  sumns: () => reviewCalls(emptyScope(), SX.anchor).nosales,
  sumt: () => ["ei_sales_territory", territoryArgs(terrBase(SX.sum.period, { group: "all", filters: {}, limit: 1 }))],
  hist: () => ["ei_sales_history", histArgs(SX.hist)],
  terr: () => ["ei_sales_territory", territoryArgs(terrScope({ sort: terrSortServer(), search: SX.terr.search, limit: SX.terr.size, exportAll: terrClientRows(), dimensions: !SX.tdims }))],
  tscope: () => ["ei_sales_territory", territoryArgs(terrScope({ group: "all", limit: 1 }))],
  ttop: () => ["ei_sales_territory", territoryArgs(terrScope({ sort: "value_desc", limit: 6 }))],
  tfull: () => ["ei_sales_territory", territoryArgs(terrScope({ sort: "value_desc", exportAll: true }))],
  exc: () => ["ei_sales_exceptions", excArgs()],
  excs: () => ["ei_sales_territory", territoryArgs({ period: "mtd", anchor: excAnchor(), group: "status", filters: territoryFilters({ sellingRegion: SX.region, sellingGodown: SX.godown, hier: SX.hier }), limit: 20 })],
  attr: () => ["ei_sales_territory", territoryArgs(terrBase(SX.health.period, { group: "status", filters: {}, limit: 20 }))],
  cov: () => ["ei_sales_coverage", { p_anchor: SX.anchor || null }],
  refresh: () => ["ei_sales_refresh_status", {}],
  fac: () => ["ei_facility_sales_scope", { p_anchor: SX.anchor || null, p_months: SX.facMonths }],
  lb: () => ["ei_sales_territory", territoryArgs({ group: SX.sum.pdim, period: SX.sum.period, anchor: SX.anchor, filters: {}, sort: "value_desc", limit: 7 })],
  lt: () => ["ei_sales_territory", territoryArgs({ group: SX.sum.tdim, period: SX.sum.period, anchor: SX.anchor, filters: {}, sort: "value_desc", limit: 7 })],
  pscope: () => ["ei_sales_territory", territoryArgs(prdBase({ group: "all", limit: 1 }))],
  prow: () => ["ei_sales_territory", territoryArgs(prdBase({ group: SX.prd.group, sort: prdSortServer(SX.prd.sort), search: SX.prd.search, limit: SX.prd.size }))],
  ptop: () => ["ei_sales_territory", territoryArgs(prdBase({ group: SX.prd.group, sort: "value_desc", limit: 6 }))],
  pfull: () => ["ei_sales_territory", territoryArgs(prdBase({ group: SX.prd.group, sort: "value_desc", exportAll: true }))],
  prowc: () => ["ei_sales_territory", territoryArgs(prdBase({ group: SX.prd.group, sort: "value_desc", search: SX.prd.search, exportAll: true }))],
  rvdec: () => reviewCalls(reviewScope(), excAnchor()).decline,
  rvret: () => reviewCalls(reviewScope(), excAnchor()).returns,
  rvnos: () => reviewCalls(reviewScope(), excAnchor()).nosales,
};
const excArgs = () => ({ ...salesCommonArgs(), p_anchor: SX.anchor || SX.exc.pin || null, p_search: SX.exc.search || null, p_limit: SX.exc.size, p_offset: 0, ...hierArgs(), p_eligibility: excEff().eligibility || null, p_activity: excEff().activity || null });
const sxPageSize = (slot) => (slot === "exc" ? SX.exc.size : slot === "terr" ? SX.terr.size : slot === "prow" ? SX.prd.size : SX.hist.size);

async function sxFetch(slot, { force = false } = {}) {
  const key = SX_KEYS[slot];
  const token = beginRequest(key);
  if (SX.more[slot]) SX.more[slot] = idleMore(); // a reset advances the same token: an older chunk is ignored
  SX.res[slot] = { status: "loading", data: null, message: "" };
  if (slot === "hist") SX.hx.left = null;
  renderSalesResults(slot);
  const [rpc, args] = SX_CALLS[slot]();
  if (!args) { // an incomplete custom window requests nothing
    SX.res[slot] = { status: "needs-input", data: null, message: "Choose a start and an end date (start on or before end) to see this period." };
    renderSalesResults(slot);
    return;
  }
  const { data, error } = await (SX_CACHED.has(slot) ? sxCached(rpc, args, { force }) : settle(supabase.rpc(rpc, args)));
  if (!isLatestRequest(key, token)) return;
  if (error) {
    const status = classifyApiError(error);
    if (status !== "unavailable") console.error(`[MIS] ${rpc} failed`, error);
    SX.res[slot] = { status, data: null, message: errorMessage(error) };
    if (status === "error") ACTIVE_TAB_FAILED = true;
    if (slot === "terr" && !SX.tdims) renderSalesFilters(); // the Customer territory lookups did not load: say so and offer Retry in the drawer
  } else if (data && typeof data === "object" && !Array.isArray(data)) {
    SX.res[slot] = { status: "ok", data, message: "" };
    if (slot === "pscope" && !SX.anchor && data.anchor) SX.prd.pin = String(data.anchor).slice(0, 10); // the resolved anchor is pinned across pages and complete sets
    if (slot === "tscope" && !SX.anchor && data.anchor) SX.terr.pin = String(data.anchor).slice(0, 10);
    if (EXC_SLOTS.has(slot) && !SX.anchor && !SX.exc.pin && data.anchor) SX.exc.pin = String(data.anchor).slice(0, 10); // the first resolved date is reused by the other checks
    if (slot === "terr" && data.dimensions && typeof data.dimensions === "object") { SX.tdims = data.dimensions; renderSalesFilters(); }
    SX.loadedAt = new Date();
  } else {
    SX.res[slot] = { status: "error", data: null, message: "The server returned an unexpected response." };
  }
  renderSalesResults(slot);
  if (slot !== "dims") renderSalesScope(); // the as-of chip names the date the server actually used
  updateFreshnessIndicator();
  if (slot === "dims") {
    // A remembered hierarchy choice the server no longer lists is dropped; anything already loaded with it is reloaded.
    const r = SX.res.dims.status === "ok" ? reconcileHierarchy(SX.res.dims.data, SX.hier) : { sel: SX.hier, cleared: [] };
    if (r.cleared.length) {
      SX.hier = r.sel;
      SX.notice = `${r.cleared.map((k) => HIERARCHY_LEVELS.find((l) => l.key === k).label).join(", ")} filter cleared because it is no longer a valid choice.`;
      sxInvalidateFilterDependents();
      renderSalesFilters();
      renderSalesScope();
      return sxEnsureView();
    }
    renderSalesFilters();
    renderSalesScope();
  }
}

const SX_ROW_KEY = { hist: (r) => `${r.dimension_id}|${r.month ?? ""}`, terr: (r) => String(r.key ?? "(unresolved)"), prow: (r) => String(r.key ?? "(unresolved)"), exc: (r) => String(r.sku_id) };
// Done for the first chunk is derived from what the server reported; later chunks record it explicitly.
function sxMoreState(slot) {
  const m = SX.more[slot];
  const d = SX.res[slot].data;
  const held = d?.rows?.length || 0;
  return { ...m, done: m.done || (!m.loading && (held < sxPageSize(slot) || (hasValue(d?.total) && held >= Number(d.total)))) };
}
async function sxLoadMore(slot, { retry = false } = {}) {
  const res = SX.res[slot];
  const m = SX.more[slot];
  if (!m || res.status !== "ok" || !Array.isArray(res.data?.rows) || m.loading || sxMoreState(slot).done || (m.error && !retry)) return;
  const key = SX_KEYS[slot];
  const token = beginRequest(key);
  SX.more[slot] = { loading: true, error: "", done: false };
  renderSalesResults(slot);
  const [rpc, args] = SX_CALLS[slot]();
  if (!args) { SX.more[slot] = { loading: false, error: "", done: true }; renderSalesResults(slot); return; }
  args.p_offset = res.data.rows.length;
  const { data, error } = await settle(supabase.rpc(rpc, args));
  if (!isLatestRequest(key, token)) return; // filters, search, sort or lens changed meanwhile
  if (error || !data || !Array.isArray(data.rows)) {
    SX.more[slot] = { loading: false, error: error ? errorMessage(error) : "The server returned an unexpected response.", done: false };
  } else {
    const merged = mergeRows(res.data.rows, data.rows, SX_ROW_KEY[slot]);
    res.data = { ...res.data, rows: merged.rows, total: data.total };
    SX.more[slot] = { loading: false, error: "", done: listIsDone({ held: merged.rows.length, total: data.total, chunk: data.rows.length, size: sxPageSize(slot), added: merged.added }) };
    SX.loadedAt = new Date();
  }
  renderSalesResults(slot);
}

// Data each view reads. Products reads through the list engine (summary view + product page); Data Health loads its facility section
// only once that section is opened (the facility contract is the slow one).
const sxSlotsFor = (view) => ({
  summary: ["cmp", "lb", "lt", "sumt", "sumns"], history: ["hist"], territory: ["terr"], exceptions: ["exc", "excs", "rvdec", "rvret", "rvnos"],
  health: ["cov", "refresh", "attr", ...(hlView() === "facility" ? ["fac"] : [])], products: [],
}[view] || []);

function sxEnsureView() {
  if (SX.view === "products") return prdEnsure();
  if (SX.view === "territory") return terrEnsure();
  if (SX.view === "summary") return sxLoadSummary();
  if (SX.view === "exceptions") return excEnsure();
  if (SX.view === "health") return hlEnsure();
  return Promise.all(sxSlotsFor(SX.view).filter((s) => SX.res[s].status === "idle").map((s) => sxFetch(s)));
}
function sxInvalidateFilterDependents() {
  ["cmp", "sumt", "sumh", "lt", "sumrt", "sumns", "lb", "pscope", "prow", "ptop", "pfull", "prowc", "rvdec", "rvret", "rvnos", "hist", "terr", "tscope", "ttop", "tfull", "exc", "excs", "attr", "cov", "fac"].forEach((s) => { SX.res[s] = idleRes(); beginRequest(SX_KEYS[s]); });
  SX.prd.pin = ""; SX.prd.shown = SX.prd.size; SX.more.prow = idleMore();
  SX.terr.pin = ""; SX.terr.shown = SX.terr.size; SX.more.terr = idleMore();
  SX.exc.pin = ""; SX.exc.shown = SX.exc.size; SX.more.exc = idleMore();
}

// URL hash <-> view. A legacy route (#sales/overview, /mtd, /facility, /coverage) lands on its new home.
function salesSyncFromHash() {
  const r = salesRoute(window.location.hash);
  if (!r) return false;
  const id = r.view && salesViews().some((v) => v.id === r.view) ? r.view : null;
  if (id) { SX.view = id; salesApplyParams(parseSalesParams(window.location.hash), id); }
  if (r.section && HEALTH_VIEW_IDS.includes(r.section)) SX.health.view = r.section;
  return !!id;
}
// Deep-link parameters (whitelisted and validated by parseSalesParams) set analysis choices only; they never add a permission and are
// ignored outside the view they belong to. The affected slots are reset so the next ensure reloads them.
function salesApplyParams(p, view) {
  if (!p || !Object.keys(p).length) return;
  const reset = (...slots) => slots.forEach((x) => { SX.res[x] = idleRes(); beginRequest(SX_KEYS[x]); });
  if (view === "exceptions") {
    const q = { ...p };
    if (q.eligibility && !Object.keys(ELIGIBILITY_LABELS).includes(q.eligibility)) delete q.eligibility;
    if (q.activity && !Object.keys(ACTIVITY_LABELS).includes(q.activity)) delete q.activity;
    const c = excCategoryFromParams(q);
    if (c) { SX.exc.cat = c.cat; if (c.cat === "register") { SX.exc.eligibility = c.eligibility; SX.exc.activity = c.activity; } SX.exc.shown = SX.exc.size; reset("exc"); }
  } else if (view === "territory") {
    if (p.group) { SX.terr.group = p.group; SX.terr.trail = []; reset("terr", "ttop", "tfull"); }
    if (p.period && SX.terr.period !== p.period) { SX.terr.period = p.period; SX.terr.trail = []; reset("terr", "tscope", "ttop", "tfull"); }
  }
}
function salesWriteHash({ push = false } = {}) {
  const want = salesHash(SX.view);
  try {
    if (window.location.hash === want) return;
    if (push) window.history.pushState(null, "", want);
    else window.history.replaceState(null, "", want);
  } catch { /* hash sync is a convenience only */ }
}

function loadSalesLens() {
  if (!tabPanel) return Promise.resolve();
  SX.res = freshSalesResults();
  SX.tdims = null;
  SX.more = { hist: idleMore(), terr: idleMore(), exc: idleMore(), prow: idleMore() };
  SX.prd.pin = ""; SX.prd.shown = SX.prd.size;
  SX.terr.pin = ""; SX.terr.shown = SX.terr.size; SX.terr.trail = [];
  SX.productsStale = "all";
  SX.filtersOpen = false; SX.sortOpen = false; SX.navOpen = false;
  { const keep = sxKeyOf("ei_sales_history", histMonthlyArgs()).slice(0, -1); const kept = [...SXC.map].filter(([k]) => k.startsWith(keep)); SXC.map.clear(); kept.forEach(([k, v]) => SXC.map.set(k, v)); } // the shared monthly history stays within its TTL
  salesSyncFromHash();
  if (!salesViews().some((v) => v.id === SX.view)) SX.view = DEFAULT_SALES_VIEW;
  renderSalesShell();
  salesWriteHash();
  return Promise.all([sxFetch("dims"), sxEnsureView()]);
}

// ---- shell: navigation, scope, tools, notices, view ---------------------------------------------------------------------
const ICON_CHEV = `<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_CHECK = `<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false"><path d="M5 12l5 5 9-10" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function salesNavHtml() {
  const views = salesViews();
  const groups = [...new Set(views.map((v) => v.group))];
  const cur = sxView();
  const idx = views.findIndex((v) => v.id === cur.id) + 1;
  const tabs = groups.map((g) => `<span class="sx-seg-group" role="presentation"><span class="sx-seg-cap" aria-hidden="true">${escapeHtml(g)}</span>${views.filter((v) => v.group === g).map((v) => {
    const on = v.id === cur.id;
    return `<button type="button" role="tab" id="salesTab-${v.id}" class="sx-tab${on ? " active" : ""}" data-sales-view="${v.id}" aria-selected="${on}" aria-controls="salesView" tabindex="${on ? "0" : "-1"}">${escapeHtml(v.label)}</button>`;
  }).join("")}</span>`).join("");
  const options = groups.map((g) => `<li class="sx-sheet-group" role="presentation">${escapeHtml(g)}</li>${views.filter((v) => v.group === g).map((v) => {
    const on = v.id === cur.id;
    return `<li role="option" id="salesOpt-${v.id}" class="sx-opt${on ? " active" : ""}" data-sales-opt="${v.id}" aria-selected="${on}" tabindex="-1"><span class="sx-opt-txt"><b>${escapeHtml(v.label)}</b><small>${escapeHtml(v.purpose)}</small></span>${on ? ICON_CHECK : ""}</li>`;
  }).join("")}`).join("");
  return `
    <div class="sx-seg" id="salesTabs" role="tablist" aria-label="Sales views">${tabs}</div>
    <div class="sx-sel" id="salesSel">
      <button type="button" class="sx-sel-btn" id="salesNavBtn" aria-haspopup="listbox" aria-expanded="${SX.navOpen}" aria-controls="salesNavList" aria-label="Sales view: ${escapeHtml(cur.label)}, ${escapeHtml(cur.group)} group, ${idx} of ${views.length}. Change view">
        <span class="sx-sel-txt"><small>${escapeHtml(cur.group)}</small><b>${escapeHtml(cur.label)}</b></span>${ICON_CHEV}
      </button>
      <div class="sx-sheet" id="salesNavSheet"${SX.navOpen ? "" : " hidden"}>
        <div class="sx-sheet-head"><strong id="salesNavTitle">Sales views</strong><button type="button" class="ei-ctl ei-ctl-close" id="salesNavClose" aria-label="Close view list" title="Close">${ICON_X}</button></div>
        <ul class="sx-list" id="salesNavList" role="listbox" aria-labelledby="salesNavTitle">${options}</ul>
      </div>
    </div>`;
}

function renderSalesShell() {
  tabPanel.innerHTML = `
    <div class="ei-lens sx-lens">
      ${lensHeadHtml("Sales Performance")}
      <div class="sx-top">
        <div class="sx-nav" id="salesNav">${salesNavHtml()}</div>
        <div class="sx-tools" id="salesCtlBar"><div id="salesFilters" class="ei-filters"></div><div id="salesToolExtra" class="ei-toolextra"></div></div>
        <div class="sx-scope" id="salesScope" aria-label="Scope of this view"></div>
      </div>
      <div id="salesNotice" class="ei-notice-host"></div>
      <div id="salesView" class="ei-view sx-body" role="tabpanel" aria-labelledby="salesTab-${sxView().id}" tabindex="-1"></div>
    </div>
    <div class="sx-backdrop" id="salesBackdrop" hidden></div>`;
  renderSalesFilters();
  renderSalesScope();
  renderSalesViewShell();
}
function renderSalesNav() {
  const host = $("salesNav");
  if (!host) return;
  host.innerHTML = salesNavHtml();
  $("salesView")?.setAttribute("aria-labelledby", `salesTab-${sxView().id}`);
}

// What each view's toolbar carries, in the canonical order: filter, sort, search, then export. Products brings its own list toolbar.
const SX_TOOLS = {
  summary: {}, products: { filter: true, sort: "prd", search: "prd", exp: "prd" }, history: { filter: true, sort: "hist", search: "hist", exp: "hist" },
  territory: { filter: true, sort: "terr", search: "terr", exp: "terr" }, exceptions: { filter: true, search: "exc", exp: "exc" }, health: { filter: true, exp: "cov" },
};
const sxTools = () => { const t = SX_TOOLS[SX.view] || {}; if (SX.view === "health") return { filter: true, search: "cov", exp: "cov", idle: hlView() !== "coverage" }; return SX.view === "exceptions" ? { ...t, exp: SX.exc.cat === "decline" ? "excd" : "exc", idle: SX.exc.cat === "attribution" } : t; };
const SX_SORT_OWNER = () => (SX.view === "territory" ? SX.terr : SX.view === "products" ? SX.prd : SX.hist);
const sxSortOptions = () => (SX.view === "products" ? prdSortsFor(SX.prd.mode) : SX.view === "territory" ? TERR_SORTS : HISTORY_SORTS);
const isPhoneFilters = () => !!window.matchMedia?.("(max-width: 640px)").matches;
const isNarrowNav = () => !!window.matchMedia?.("(max-width: 700px)").matches;

// Data Health: the one filter (which returned days to show) lives in the same drawer as the other views, just before the search field.
function renderHealthFilters(bar, host) {
  const idle = hlView() !== "coverage";
  const n = SX.health.kind ? 1 : 0;
  const open = !!SX.filtersOpen && !idle;
  bar.hidden = false; bar.classList.remove("sx-tools-lite"); bar.classList.add("sx-tools-full"); host.hidden = false;
  host.classList.toggle("is-open", open);
  const focusId = document.activeElement?.id && host.contains(document.activeElement) ? document.activeElement.id : "";
  host.innerHTML = `
    <button type="button" class="ei-ctl ei-ctl-filter${n ? " is-active" : ""}" id="salesFilterToggle" title="${idle ? "Filters are not used in this view" : `Filters${n ? ` (${n} active)` : ""}`}" aria-label="Filters${n ? `, ${n} active` : ""}" aria-haspopup="dialog" aria-expanded="${open}" aria-controls="salesFilterFields"${idle ? " disabled" : ""}>${GLYPH("filter", 16)}${n ? `<span class="ei-ctl-badge" aria-hidden="true">${n}</span>` : ""}</button>
    <div id="salesFilterFields" class="ei-filter-fields ei-pop" role="dialog" aria-labelledby="salesFilterTitle" tabindex="-1">
      <div class="ei-filter-sheet-head"><strong id="salesFilterTitle" tabindex="-1">Filters</strong><button type="button" class="ei-ctl ei-ctl-close" id="salesFilterClose" aria-label="Close filters" title="Close">${ICON_X}</button></div>
      <section class="ei-filter-sec" aria-label="Daily coverage"><h3 class="ei-filter-group">Daily coverage <small>(returned days)</small></h3><div class="ei-filter-grid">
        <label class="ei-field"><span>Show</span><select id="hlCovState">${COVERAGE_FILTERS.map((o) => `<option value="${o.value}"${o.value === SX.health.kind ? " selected" : ""}>${escapeHtml(o.label)}</option>`).join("")}</select></label></div>
        <p class="ei-field-note">Applies to the register, the calendar highlight and the export. Counts are for the returned days only.</p></section>
      <div class="ei-filter-foot"><button type="button" class="mis-retry-btn" id="salesFilterReset">Reset</button><button type="button" class="mis-retry-btn ei-primary" id="salesFilterDone">Done</button></div>
    </div>`;
  if (focusId) $(focusId)?.focus?.({ preventScroll: true });
  fitSalesPopover();
  renderSalesNotice();
}
function renderSalesFilters() {
  const tools = sxTools();
  const bar = $("salesCtlBar");
  const host = $("salesFilters");
  if (!host || !bar) return;
  if (SX.view === "health") return renderHealthFilters(bar, host);
  const show = SALES_FILTER_SUPPORT[SX.view] || [];
  const drawerKeys = show.filter((k) => k !== "anchor"); // the as-of date is a scope control (pill above), not a drawer filter
  const prdFilterSec = SX.view === "products" && (SX.prd.mode === "growth" || SX.prd.mode === "portfolio") ? SX.prd.mode : "";
  const hasFilter = !!tools.filter && (drawerKeys.length > 0 || !!prdFilterSec);
  const hasSearch = !!tools.search;
  const hasAny = hasFilter || hasSearch || !!tools.exp;
  bar.hidden = !hasAny;
  bar.classList.toggle("sx-tools-lite", hasAny && !hasSearch);
  bar.classList.toggle("sx-tools-full", hasSearch);
  host.hidden = !hasFilter;
  if (!hasFilter) { host.innerHTML = ""; host.classList.remove("is-open"); return; }
  const focusId = document.activeElement?.id && host.contains(document.activeElement) ? document.activeElement.id : "";
  const dims = SX.res.dims;
  const ok = dims.status === "ok";
  const d = ok ? dims.data : {};
  const regions = Array.isArray(d.regions) ? d.regions : [];
  const godowns = (Array.isArray(d.godowns) ? d.godowns : []).filter((g) => !SX.region || String(g.region_id) === String(SX.region));
  const opts = (rows, current, all) => `<option value="">${escapeHtml(all)}</option>${rows.map((r) => `<option value="${escapeHtml(r.id)}"${String(r.id) === String(current) ? " selected" : ""}>${escapeHtml(r.name || r.code)}</option>`).join("")}`;
  const dis = ok ? "" : " disabled";
  const hierSelect = (l) => {
    const rows = ok ? hierarchyOptions(d, SX.hier, l.key) : [];
    const blocked = ok && l.parent && !SX.hier[l.parent[0]];
    return `<label class="ei-field"><span>${escapeHtml(l.label)}</span><select id="salesHier-${l.key}"${dis}${blocked ? " disabled" : ""}>${opts(rows, SX.hier[l.key], ok ? l.all : "Unavailable")}</select></label>`;
  };
  const n = sxChips().filter(([k]) => k !== "anchor" && (show.includes(k.split(":")[0]) || k.startsWith("prd:") || k.startsWith("terr:"))).length; // the date never counts as an active filter
  const open = !!SX.filtersOpen;
  host.classList.toggle("is-open", open);
  const territory = show.includes("region") || show.includes("godown");
  const tdims = SX.tdims;
  const terrRes = SX.res.terr;
  const terrFailed = !tdims && terrRes && !["idle", "loading", "ok"].includes(terrRes.status);
  const assignedSelect = (k) => {
    const rows = assignedOptions(tdims, SX.terr.assigned, k);
    const blocked = (k === "district" && !SX.terr.assigned.state) || (k === "area" && !SX.terr.assigned.district);
    const off = !tdims || blocked || (!rows.length && !SX.terr.assigned[k]);
    // A level whose parent is chosen but which has no configured children says so; a parent not yet chosen simply leaves the field disabled.
    const none = tdims && !blocked && !rows.length && !SX.terr.assigned[k];
    const first = !tdims ? (terrFailed ? "Unavailable" : "Loading...") : none ? "None configured" : `Any ${ASSIGNED_LABELS[k].toLowerCase().replace("ut", "UT")}`;
    return `<label class="ei-field"><span>${escapeHtml(ASSIGNED_LABELS[k])}</span><select id="salesAssigned-${k}"${off ? " disabled" : ""}>${opts(rows, SX.terr.assigned[k], first)}</select></label>`;
  };
  const enumOpts = (labels, current, all) => `<option value="">${escapeHtml(all)}</option>${Object.keys(labels).map((k) => `<option value="${k}"${k === current ? " selected" : ""}>${escapeHtml(labels[k])}</option>`).join("")}`;
  host.innerHTML = `
    <button type="button" class="ei-ctl ei-ctl-filter${n ? " is-active" : ""}" id="salesFilterToggle" title="Filters${n ? ` (${n} active)` : ""}" aria-label="Filters${n ? `, ${n} active` : ""}" aria-haspopup="dialog" aria-expanded="${open}" aria-controls="salesFilterFields">${GLYPH("filter", 16)}${n ? `<span class="ei-ctl-badge" aria-hidden="true">${n}</span>` : ""}</button>
    <div id="salesFilterFields" class="ei-filter-fields ei-pop" role="dialog" aria-labelledby="salesFilterTitle" tabindex="-1">
      <div class="ei-filter-sheet-head"><strong id="salesFilterTitle" tabindex="-1">Filters</strong><button type="button" class="ei-ctl ei-ctl-close" id="salesFilterClose" aria-label="Close filters" title="Close">${ICON_X}</button></div>
      ${territory ? `<section class="ei-filter-sec" aria-label="Selling location"><h3 class="ei-filter-group">Selling location</h3><div class="ei-filter-grid">
      <label class="ei-field"><span>Selling region</span><select id="salesRegion"${dis}>${opts(regions, SX.region, ok ? "All regions" : "Unavailable")}</select></label>
      <label class="ei-field"><span>Selling godown</span><select id="salesGodown"${dis}>${opts(godowns, SX.godown, ok ? "All godowns" : "Unavailable")}</select></label></div></section>` : ""}
      ${show.includes("assigned") ? `<section class="ei-filter-sec" aria-label="Customer territory, current valid KYC"><h3 class="ei-filter-group">Customer territory <small>(current valid KYC)</small></h3><div class="ei-filter-grid">${ASSIGNED_KEYS.map(assignedSelect).join("")}</div>${terrFailed ? `<p class="ei-field-note" role="status">Customer territory lookups did not load. <button type="button" class="mis-retry-btn" data-sales-retry="terr">Retry</button></p>` : ""}</section>` : ""}
      ${SX.view === "territory" ? `<section class="ei-filter-sec" aria-label="Trend"><h3 class="ei-filter-group">Trend <small>(register only)</small></h3><div class="ei-filter-grid">
      <label class="ei-field"><span>Against ${escapeHtml(labelOf(Object.fromEntries(CMP_OPTIONS), SX.terr.cmp).toLowerCase())}</span><select id="terrFTrend"><option value="">Any trend</option>${["growing", "declining", "nochange", "notcomparable"].map((k) => `<option value="${k}"${SX.terr.fTrend === k ? " selected" : ""}>${escapeHtml(PRD_STATUS_LABELS[k])}</option>`).join("")}</select></label></div>
      <p class="ei-field-note">Uses the complete matching set, so it shows every matching row at once. Follows the Compare with choice; applies to the register and its export, not to the figures above.</p></section>` : ""}
      ${show.includes("exc") && SX.exc.cat === "register" ? `<section class="ei-filter-sec"><h3 class="ei-filter-group">SKU register state</h3><div class="ei-filter-grid">
      <label class="ei-field"><span>Eligibility now</span><select id="salesExcElig">${enumOpts(ELIGIBILITY_LABELS, SX.exc.eligibility, "Any eligibility")}</select></label>
      <label class="ei-field"><span>Activity this month</span><select id="salesExcAct">${enumOpts(ACTIVITY_LABELS, SX.exc.activity, "Exceptions only (default)")}</select></label></div></section>` : ""}
      ${prdFilterSec ? `<section class="ei-filter-sec" aria-label="${prdFilterSec === "growth" ? "Growth status" : "Portfolio group"}"><h3 class="ei-filter-group">${prdFilterSec === "growth" ? "Growth" : "Portfolio"} <small>(register only)</small></h3><div class="ei-filter-grid">
      ${prdFilterSec === "growth" ? `<label class="ei-field"><span>Status</span><select id="prdFStatus"><option value="">Any status</option>${["growing", "declining", "nochange", "notcomparable", "comparison_only", "unavailable"].map((k) => `<option value="${k}"${SX.prd.fStatus === k ? " selected" : ""}>${escapeHtml(PRD_STATUS_LABELS[k])}</option>`).join("")}</select></label>`
        : `<label class="ei-field"><span>Group</span><select id="prdFGroup"><option value="">Any group</option>${PRD_GROUP_CELLS.map((x) => `<option value="${x.key}"${SX.prd.fGroup === x.key ? " selected" : ""}>${escapeHtml(x.label)}</option>`).join("")}<option value="none"${SX.prd.fGroup === "none" ? " selected" : ""}>Not grouped</option></select></label>`}</div>
      <p class="ei-field-note">Uses the complete matching set. Applies to the register and its export, not to the figures above.</p></section>` : ""}
      ${show.includes("hier") || show.includes("active") ? `<section class="ei-filter-sec"><h3 class="ei-filter-group">Product</h3><div class="ei-filter-grid">${show.includes("hier") ? HIERARCHY_LEVELS.map(hierSelect).join("") : ""}${show.includes("active") ? `<label class="ei-check"><input type="checkbox" id="salesActive"${SX.activeOnly ? " checked" : ""} /> Active SKUs only <span class="ei-asof">(current master)</span></label>` : ""}</div></section>` : ""}
      <div class="ei-filter-foot"><button type="button" class="mis-retry-btn" id="salesFilterReset">Reset</button><button type="button" class="mis-retry-btn ei-primary" id="salesFilterDone">Done</button></div>
    </div>`;
  if (focusId) $(focusId)?.focus?.({ preventScroll: true });
  fitSalesPopover();
  renderSalesNotice();
}

// Filter popover (desktop, bounded under its button) / full-page sheet (phone). Escape, Done, outside click and the close glyph close it
// and focus returns to the toggle. Opening moves focus to the sheet title, never to the first input: a date input would launch the
// native picker on touch devices.
// The desktop popover is bounded to the room under its button, so every field (including Customer territory) is reachable on a short window.
function fitSalesPopover() {
  const f = $("salesFilterFields");
  if (!f) return;
  if (!SX.filtersOpen || isPhoneFilters()) { f.style.maxHeight = ""; return; }
  f.style.maxHeight = `${Math.max(220, Math.min(720, Math.floor(window.innerHeight - f.getBoundingClientRect().top - 12)))}px`;
}
window.addEventListener("resize", () => { if (SX.filtersOpen) fitSalesPopover(); });
function setSalesFiltersOpen(open, { restoreFocus = false } = {}) {
  SX.filtersOpen = !!open;
  if (open) { SX.sortOpen = false; setSalesNavOpen(false); }
  const host = $("salesFilters");
  if (!host) return;
  host.classList.toggle("is-open", SX.filtersOpen);
  fitSalesPopover();
  $("salesFilterToggle")?.setAttribute("aria-expanded", String(SX.filtersOpen));
  document.body.classList.toggle("ei-sheet-lock", (SX.filtersOpen || SX.sortOpen) && isPhoneFilters());
  if (SX.filtersOpen) {
    renderSalesSort();
    const t = $("salesFilterTitle");
    (t && t.offsetParent ? t : $("salesFilterFields"))?.focus?.({ preventScroll: true });
  }
  else if (restoreFocus) $("salesFilterToggle")?.focus?.();
}

// ---- canonical sort control (History and Territory: the contracts with a server sort) ------------------------------------------------
function renderSalesSort() {
  const host = $("salesSortHost");
  if (!host) return;
  const h = SX_SORT_OWNER();
  const opts = sxSortOptions();
  const cur = opts.find((o) => o.value === h.sort) || opts[0];
  const dir = h.sort === "value_desc" ? "highest first" : h.sort === "value_asc" ? "lowest first" : "by name / month";
  host.classList.toggle("is-open", !!SX.sortOpen);
  host.innerHTML = `
    <button type="button" class="ei-ctl ei-ctl-sort" id="salesSortBtn" title="Sort: ${escapeHtml(cur.label)}" aria-label="Sort, currently ${escapeHtml(cur.label)} (${dir})" aria-haspopup="dialog" aria-expanded="${!!SX.sortOpen}" aria-controls="salesSortPanel" data-sort-state="${escapeHtml(h.sort)}">${ICON_SORT[h.sort] || ICON_SORT.key}<span class="ei-ctl-text">${escapeHtml(cur.label)}</span></button>
    <div id="salesSortPanel" class="ei-sort-panel ei-pop" role="dialog" aria-label="Sort ${escapeHtml(sxView().label.toLowerCase())}">
      <div class="ei-filter-sheet-head"><strong>Sort</strong><button type="button" class="ei-ctl ei-ctl-close" id="salesSortClose" aria-label="Close sort" title="Close">${ICON_X}</button></div>
      <ul class="ei-sort-list">${opts.map((o) => `<li><label><input type="radio" name="salesSort" value="${o.value}"${o.value === h.sort ? " checked" : ""} /> ${ICON_SORT[o.value] || ICON_SORT.key}<span>${escapeHtml(o.label)}</span></label></li>`).join("")}</ul>
    </div>`;
}
function setSalesSortOpen(open, { restoreFocus = false } = {}) {
  SX.sortOpen = !!open;
  if (open) { if (SX.filtersOpen) setSalesFiltersOpen(false); setSalesNavOpen(false); }
  renderSalesSort();
  document.body.classList.toggle("ei-sheet-lock", (SX.filtersOpen || SX.sortOpen) && isPhoneFilters());
  if (SX.sortOpen) $("salesSortPanel")?.querySelector("input:checked,input")?.focus?.();
  else if (restoreFocus) $("salesSortBtn")?.focus?.();
}
const searchboxHtml = (id, value, placeholder, label) => `<div class="ei-searchbox"><span class="ei-search-icon" aria-hidden="true">${GLYPH("search", 14)}</span><input id="${id}" type="text" value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}" aria-label="${escapeHtml(label)}" autocomplete="off" /></div>`;
const salesExportBtnHtml = (kind, label) => `<button type="button" id="salesExportBtn" class="ei-ctl fin-age-btn ei-export-btn" data-sales-export="${kind}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">${iconHtml("download", { size: 16 })}<span class="fin-age-btn-label">Export</span></button>`;

function renderSalesToolExtra() {
  const host = $("salesToolExtra");
  if (!host) return;
  const t = sxTools();
  const parts = [];
  if (t.sort) parts.push(`<div id="salesSortHost" class="ei-sorthost"></div>`);
  if (t.search === "hist") parts.push(searchboxHtml("salesHistSearch", SX.hist.search, "Search name or id", "Search history by name or id"));
  if (t.search === "prd") parts.push(searchboxHtml("salesPrdSearch", SX.prd.search, `Search ${prdGroup().label.toLowerCase()}`, `Search ${prdGroup().plural} by name`).replace(/<\/div>$/, `<span id="prdRowCount" class="ei-searchcount" role="status" aria-live="polite"></span></div>`));
  if (t.search === "terr") parts.push(searchboxHtml("salesTerrSearch", SX.terr.search, `Search ${terrGroupLabel().toLowerCase()}`, "Search territory by name or key").replace(/<\/div>$/, `<span id="terrRowCount" class="ei-searchcount" role="status" aria-live="polite"></span></div>`));
  if (t.search === "cov") {
    let box = searchboxHtml("salesCovSearch", SX.health.search, "Search date", "Search the daily coverage register by date");
    if (t.idle) box = box.replace("<input ", '<input disabled title="Search is not used in this view" ').replace(/placeholder="[^"]*"/, 'placeholder="Not used in this view"');
    parts.push(box.replace(/<\/div>$/, '<span id="hlRowCount" class="ei-searchcount" role="status" aria-live="polite"></span></div>'));
  }
  if (t.search === "exc") {
    let box = searchboxHtml("salesExcSearch", SX.exc.search, SX.exc.cat === "decline" ? "Search product" : "Search product or SKU id", SX.exc.cat === "decline" ? "Search declining products by name" : "Search exceptions by product or SKU id");
    if (t.idle) box = box.replace("<input ", '<input disabled title="Search is not used in this view" ').replace(/placeholder="[^"]*"/, 'placeholder="Not used in this view"');
    parts.push(box.replace(/<\/div>$/, '<span id="excRowCount" class="ei-searchcount" role="status" aria-live="polite"></span></div>'));
  }
  if (t.exp) parts.push(t.idle ? salesExportBtnHtml(t.exp, "Export is not used in this view").replace("<button ", "<button disabled ") : salesExportBtnHtml(t.exp, t.exp === "cov" ? "Export loaded rows as CSV" : "Export all matching rows as CSV"));
  host.innerHTML = parts.join("");
  if (t.sort) renderSalesSort();
}

// ---- scope: what this view shows, which filters apply, and which cannot ---------------------------------------------------------
const sxActive = () => ({ anchor: !!SX.anchor, region: !!SX.region, godown: !!SX.godown, hier: hierarchyActive(SX.hier) > 0, active: SX.activeOnly, item: !!(SX.hist.product || SX.hist.sku), assigned: ASSIGNED_KEYS.some((k) => SX.terr.assigned[k]), exc: !!(SX.exc.eligibility || SX.exc.activity) });
function sxChips() {
  const dims = SX.res.dims.status === "ok" ? SX.res.dims.data : null;
  const nm = (rows, id) => { const r = (rows || []).find((x) => String(x.id) === String(id)); return r && (r.name || r.code) ? r.name || r.code : `#${id}`; };
  const out = [];
  if (SX.anchor) out.push(["anchor", `As of ${formatDateIN(SX.anchor)}`]);
  if (SX.region) out.push(["region", `Selling region: ${nm(dims?.regions, SX.region)}`]);
  if (SX.godown) out.push(["godown", `Selling godown: ${nm(dims?.godowns, SX.godown)}`]);
  HIERARCHY_LEVELS.forEach((l) => { if (SX.hier[l.key]) out.push([`hier:${l.key}`, `${l.label}: ${nm(dims?.[l.dims], SX.hier[l.key])}`]); });
  const tn = (key, rows) => nm(rows, SX.terr.assigned[key]);
  const AK = { region: "regions", assigned_godown: "godowns", state: "states", district: "districts", area: "areas", debtor_type: "debtor_types" };
  ASSIGNED_KEYS.forEach((k) => { if (SX.terr.assigned[k]) out.push([`assigned:${k}`, `${ASSIGNED_LABELS[k]}: ${tn(k, SX.tdims?.[AK[k]])}`]); });
  if (SX.view === "exceptions" && SX.exc.cat === "register" && SX.exc.eligibility) out.push(["exc:eligibility", `Eligibility: ${labelOf(ELIGIBILITY_LABELS, SX.exc.eligibility)}`]);
  if (SX.view === "exceptions" && SX.exc.cat === "register" && SX.exc.activity) out.push(["exc:activity", `Activity: ${labelOf(ACTIVITY_LABELS, SX.exc.activity)}`]);
  if (SX.view === "products" && SX.prd.mode === "growth" && SX.prd.fStatus) out.push(["prd:status", `Status: ${PRD_STATUS_LABELS[SX.prd.fStatus] || SX.prd.fStatus}`]);
  if (SX.view === "products" && SX.prd.mode === "portfolio" && SX.prd.fGroup) out.push(["prd:group", `Group: ${SX.prd.fGroup === "none" ? "Not grouped" : (PRD_GROUP_CELLS.find((x) => x.key === SX.prd.fGroup) || {}).label || SX.prd.fGroup}`]);
  if (SX.view === "territory" && SX.terr.fPerf) out.push(["terr:perf", `Performance: ${terrPerfLabel(SX.terr.fPerf)}`]);
  if (SX.view === "territory" && SX.terr.fTrend) out.push(["terr:trend", `Trend: ${PRD_STATUS_LABELS[SX.terr.fTrend] || SX.terr.fTrend} vs ${labelOf(Object.fromEntries(CMP_OPTIONS), SX.terr.cmp).toLowerCase()}`]);
  if (SX.view === "health" && SX.health.kind) out.push(["hl:kind", `Show: ${(COVERAGE_FILTERS.find((o) => o.value === SX.health.kind) || {}).label || SX.health.kind}`]);
  if (SX.activeOnly) out.push(["active", "Active SKUs only"]);
  if (SX.hist.product) out.push(["item", SX.hist.itemName ? `Product: ${SX.hist.itemName}` : `Product #${SX.hist.product}`]);
  if (SX.hist.sku) out.push(["item-sku", SX.hist.itemName ? `SKU: ${SX.hist.itemName}` : `SKU #${SX.hist.sku}`]);
  return out;
}
const chipField = (k) => (k === "item-sku" ? "item" : k.split(":")[0]);
function sxAsOf() {
  const r = SX.res;
  const d = r.cmp.data?.anchor || r.hist.data?.anchor || r.terr.data?.anchor || r.exc.data?.anchor || r.cov.data?.anchor || r.fac.data?.anchor;
  return d ? formatDateIN(d) : SX.anchor ? formatDateIN(SX.anchor) : "latest mapped day";
}
function sxProductsDate() {
  const L = LISTS.sales;
  const m = L.sum.status === "ok" ? analyzeSalesSummary(L.sum.data) : null;
  return m && m.state === "ok" && m.latestDate ? formatDateIN(m.latestDate) : "";
}
const X_CHIP = `<svg viewBox="0 0 24 24" width="10" height="10" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>`;
// ONE as-of control for every dated Sales view (the Summary pill, reused): the canonical state is SX.anchor ("" = latest mapped day);
// the shown value is the pinned date or the resolved latest day; bounds are the mapped range; "Latest" returns to the default.
function sxAnchorIso() {
  const r = SX.res;
  const dd = r.dims.status === "ok" ? r.dims.data : {};
  const v = SX.anchor || SX.exc.pin || r.pscope.data?.anchor || r.tscope.data?.anchor || r.hist.data?.anchor || r.terr.data?.anchor || r.exc.data?.anchor || r.cov.data?.anchor || r.fac.data?.anchor || r.cmp.data?.latest_mapped_date || dd.last_mapped_date || "";
  return String(v).slice(0, 10);
}
function asOfPill({ info = "", disabled = false, title = "Change the as-of date" } = {}) {
  const dd = SX.res.dims.status === "ok" ? SX.res.dims.data : {};
  const iso = disabled ? "" : sxAnchorIso();
  return `<span class="sx-chip sx-chip-info sx-chip-date sx-ctl sx-ctl-asof" title="${escapeHtml(title)}"><label class="sx-ctl-lab"><span class="sx-ctl-l">As of</span><input type="date" id="salesAnchor" value="${escapeHtml(iso)}"${dd.first_mapped_date ? ` min="${escapeHtml(dd.first_mapped_date)}"` : ""}${dd.last_mapped_date ? ` max="${escapeHtml(dd.last_mapped_date)}"` : ""} aria-label="As-of date (latest mapped day when empty)"${disabled ? " disabled" : ""} /></label>${SX.anchor && !disabled ? `<button type="button" class="sx-ctl-latest" data-sx-latest aria-label="Use the latest mapped date" title="Use the latest mapped date">Latest</button>` : ""}${info}</span>`;
}
function renderSalesScope() {
  const host = $("salesScope");
  if (!host) return;
  const ok = SALES_FILTER_SUPPORT[SX.view] || [];
  const applied = sxChips().filter(([k]) => k !== "anchor" && (ok.includes(chipField(k)) || chipField(k) === "prd" || chipField(k) === "terr" || chipField(k) === "hl")); // the date is a scope control (the pill), never a filter chip
  const parts = [];
  // The leading chip states the basis of the view. Where it already carries the as-of date, the anchor filter is not repeated as a chip.
  if (SX.view === "products") {
    const sel = (id, label, opts, cur, tip) => `<label class="sx-chip sx-chip-info sx-chip-date sx-ctl" title="${escapeHtml(tip)}"><span class="sx-ctl-l">${escapeHtml(label)}</span> <select id="${id}" aria-label="${escapeHtml(label)}">${opts.map(([v, l]) => `<option value="${escapeHtml(v)}"${v === cur ? " selected" : ""}>${escapeHtml(l)}</option>`).join("")}</select></label>`;
    // One evenly distributed control row (As of, Period, [Compare with], Show): equal-width cells on desktop and tablet, a two-column grid on phones.
    const ctl = [asOfPill({ info: sdInfoBtn("Scope", PRD_INFO.scope.note, "", PRD_INFO.scope.detail) })];
    ctl.push(sel("salesPrdPeriod", "Period", LB_PERIODS.map((x) => [x.value, x.label]), SX.prd.period, "Period for every figure, row and export on this page"));
    if (SX.prd.mode !== "sales") ctl.push(sel("salesPrdCmp", "Compare with", PRD_CMP.map((x) => [x.value, x.label]), SX.prd.cmp, "Earlier period for change and growth"));
    ctl.push(sel("salesPrdGroup", "Show", PRD_GROUPS.map((x) => [x.value, x.label]), SX.prd.group, "Rows are products or individual SKUs"));
    parts.push(`<div class="sx-ctls" data-n="${ctl.length}">${ctl.join("")}</div>`);
  }
  else if (SX.view === "history") {
    // The same evenly distributed row as Products: As of, Show (the grouping), Period (months back from the as-of month), Layout.
    const sel = (id, label, opts, cur, tip, off = false) => `<label class="sx-chip sx-chip-info sx-chip-date sx-ctl" title="${escapeHtml(tip)}"><span class="sx-ctl-l">${escapeHtml(label)}</span> <select id="${id}" aria-label="${escapeHtml(label)}"${off ? " disabled" : ""}>${opts.map(([v, l]) => `<option value="${escapeHtml(v)}"${String(v) === String(cur) ? " selected" : ""}>${escapeHtml(l)}</option>`).join("")}</select></label>`;
    const h = SX.hist;
    const ctl = [asOfPill({ info: sdInfoBtn("Scope", HIST_INFO.scope.note, "", HIST_INFO.scope.detail) })];
    ctl.push(sel("salesHistMonths", "Period", Array.from({ length: 12 }, (_, i) => i + 1).map((n) => [n, n === 1 ? "1 month" : `${n} months`]), h.months, "How many calendar months, ending with the as-of month, are shown"));
    if (h.dim !== "month") ctl.push(sel("salesHistDim", "Group by", HISTORY_DIMENSIONS.filter((g) => g.value !== "month").map((g) => [g.value, g.label]), h.dim, "Group the history by a product level or SKU"));
    parts.push(`<div class="sx-ctls" data-n="${ctl.length}">${ctl.join("")}</div>`);
  }
  else if (SX.view === "territory") {
    // The same evenly distributed row as Products and History: As of, Period, [From, To], Compare with, Group by.
    const custom = SX.terr.period === "custom"; // an explicit From/To range is authoritative; the date is not in use
    const t = SX.terr;
    const sel = (id, label, opts, cur, tip) => `<label class="sx-chip sx-chip-info sx-chip-date sx-ctl" title="${escapeHtml(tip)}"><span class="sx-ctl-l">${escapeHtml(label)}</span> <select id="${id}" aria-label="${escapeHtml(label)}">${opts.map(([v, l]) => `<option value="${escapeHtml(v)}"${v === cur ? " selected" : ""}>${escapeHtml(l)}</option>`).join("")}</select></label>`;
    const date = (id, label, v) => `<label class="sx-chip sx-chip-info sx-chip-date sx-ctl" title="${escapeHtml(label)} of the custom period"><span class="sx-ctl-l">${escapeHtml(label)}</span> <input type="date" id="${id}" value="${escapeHtml(v)}" aria-label="${escapeHtml(label)} date" /></label>`;
    const ctl = [asOfPill({ info: sdInfoBtn("Scope", TERR_INFO.scope.note, "", TERR_INFO.scope.detail), ...(custom ? { disabled: true, title: "The custom From/To range is in use, so the as-of date does not apply" } : {}) })];
    ctl.push(sel("salesTerrPeriod", "Period", TERRITORY_PERIODS.map((x) => [x.value, x.label]), t.period, "Period for every figure, row and export on this page"));
    if (custom) ctl.push(date("salesTerrFrom", "From", t.from), date("salesTerrTo", "To", t.to));
    ctl.push(sel("salesTerrCmp", "Compare with", CMP_OPTIONS, t.cmp, "Earlier period for change and growth"));
    parts.push(`<div class="sx-ctls" data-n="${ctl.length}">${ctl.join("")}</div>`);
  }
  else if (SX.view === "health") {
    // Attribution, coverage and facility sections are date-dependent (they take the anchor); refresh status is always the latest run.
    const sel = (id, label, opts, cur, tip) => `<label class="sx-chip sx-chip-info sx-chip-date sx-ctl" title="${escapeHtml(tip)}"><span class="sx-ctl-l">${escapeHtml(label)}</span> <select id="${id}" aria-label="${escapeHtml(label)}">${opts.map(([v, l]) => `<option value="${escapeHtml(v)}"${String(v) === String(cur) ? " selected" : ""}>${escapeHtml(l)}</option>`).join("")}</select></label>`;
    const ctl = [asOfPill({ title: "Applies to coverage, attribution and facility. Refresh status always shows the latest run." })];
    if (hlView() === "attribution") ctl.push(sel("salesAttrPeriod", "Period", TERRITORY_PERIODS.filter((x) => x.value !== "custom").map((x) => [x.value, x.label]), SX.health.period, "Period for the attribution coverage and reconciliation"));
    if (hlView() === "facility") ctl.push(sel("salesFacMonths", "Months", Array.from({ length: 12 }, (_, i) => [i + 1, i + 1 === 1 ? "1 month" : `${i + 1} months`]), SX.facMonths, "Months, ending with the as-of month, for the facility classification"));
    parts.push(`<div class="sx-ctls" data-n="${ctl.length}">${ctl.join("")}</div>`);
  }
  else if (SX.view === "summary") {
    const sumCtl = [asOfPill()];
    sumCtl.push(`<label class="sx-chip sx-chip-info sx-chip-date sx-ctl" title="Period for the leaderboards and the customer and top-group figures"><span class="sx-ctl-l">Period</span> <select id="salesSumPeriod" aria-label="Period">${TERRITORY_PERIODS.filter((x) => x.value !== "custom").map((x) => `<option value="${x.value}"${x.value === SX.sum.period ? " selected" : ""}>${escapeHtml(x.label)}</option>`).join("")}</select></label>`);
    parts.push(`<div class="sx-ctls" data-n="2">${sumCtl.join("")}</div>`);
  } else {
    const custom = SX.view === "territory" && SX.terr.period === "custom"; // an explicit From/To range is authoritative; the date is not in use
    parts.push(`<div class="sx-ctls" data-n="1">${asOfPill(custom ? { disabled: true, title: "The custom From/To range is in use, so the as-of date does not apply" } : {})}</div>`);
  }
  const shown = applied;
  shown.forEach(([k, t]) => parts.push(`<span class="sx-chip">${escapeHtml(t)}<button type="button" class="sx-chip-x" data-sx-clear="${escapeHtml(k)}" aria-label="Remove filter: ${escapeHtml(t)}">${X_CHIP}</button></span>`));
  if (SX.view === "products" && SX.prd.product) parts.push(`<span class="sx-chip">Product: ${escapeHtml(SX.prd.productName || `#${SX.prd.product}`)}<button type="button" class="sx-chip-x" data-sx-clear="prd-product" aria-label="Remove filter: Product ${escapeHtml(SX.prd.productName || SX.prd.product)}">${X_CHIP}</button></span>`);
  if (applied.length + (SX.view === "products" && SX.prd.product ? 1 : 0) > 1) parts.push(`<button type="button" class="sx-chip sx-chip-btn" data-sx-clear="all">Reset all</button>`);
  const focusId = host.contains(document.activeElement) ? document.activeElement.id : ""; // a re-render must not drop keyboard focus
  host.classList.toggle("prd-scope", parts.length > 0);
  host.innerHTML = parts.join("");
  if (focusId) document.getElementById(focusId)?.focus?.();
  renderSalesNotice();
}
function renderSalesNotice() {
  const host = $("salesNotice");
  if (!host) return;
  const dims = SX.res.dims;
  const unsupported = SX.view === "summary" ? [] : salesFilterDisclosure(SX.view, sxActive());
  const dimsDown = SX.view !== "products" && SX.view !== "health" && SX.view !== "summary" && dims.status !== "ok" && dims.status !== "idle" && dims.status !== "loading";
  host.innerHTML = `
    ${SX.notice ? `<div class="ei-filter-note" role="status">${escapeHtml(SX.notice)}</div>` : ""}
    ${unsupported.length ? `<div class="ei-filter-note sx-disclose" role="status"><span><b>${escapeHtml(unsupported.join(", "))}</b> ${SX.view === "products" && unsupported.includes("Product or SKU") ? "was chosen in History or Territory and is not applied on Products (use a row's View SKUs here)." : "was set in another view and is not applied here."}</span>${[["item", SX.hist.product], ["item-sku", SX.hist.sku]].filter(([, v]) => v && unsupported.includes("Product or SKU")).map(([k]) => ` <button type="button" class="mis-retry-btn" data-sx-clear="${k}">Clear</button>`).join("")}</div>` : ""}
    ${dimsDown ? `<div class="ei-filter-note" role="status">Region, godown, hierarchy and date bounds are unavailable (${escapeHtml(dims.status === "unavailable" ? "contract not installed yet" : dims.message || dims.status)}); views run unfiltered. <button type="button" class="mis-retry-btn" data-sales-retry="dims">Retry</button></div>` : ""}`;
}

// ---- view shells ------------------------------------------------------------------------------------------------------------
const histOptsHtml = (kind) => {
  const st = kind === "terr" ? SX.terr : SX.hist;
  const pre = kind === "terr" ? "salesTerr" : "salesHist";
  const dimsList = kind === "terr" ? TERRITORY_DIMENSIONS : HISTORY_DIMENSIONS;
  const layouts = layoutsFor(st.dim);
  const layoutOpts = st.dim === "month" ? [{ value: "chart", label: "Chart and list" }] : HISTORY_LAYOUTS;
  return `<div class="sx-opts">
    <label class="ei-field"><span>Group by</span><select id="${pre}Dim">${dimsList.map((g) => `<option value="${g.value}"${g.value === st.dim ? " selected" : ""}>${escapeHtml(g.label)}</option>`).join("")}</select></label>
    <label class="ei-field"><span>Months</span><select id="${pre}Months">${Array.from({ length: 12 }, (_, i) => i + 1).map((n) => `<option value="${n}"${n === st.months ? " selected" : ""}>${n}</option>`).join("")}</select></label>
    <label class="ei-field"><span>Layout</span><select id="${pre}Layout"${layouts.length < 2 ? " disabled" : ""}>${layoutOpts.map((l) => `<option value="${l.value}"${l.value === normalizeLayout(st.dim, st.layout) ? " selected" : ""}>${escapeHtml(l.label)}</option>`).join("")}</select></label>
  </div>`;
};

function renderSalesViewShell() {
  const host = $("salesView");
  if (!host) return;
  renderSalesToolExtra();
  host.classList.toggle("sx-body-list", false);
  const hxPinned = SX.view === "history";
  host.classList.toggle("sx-body-scroll", SX.view !== "products" && SX.view !== "territory" && SX.view !== "exceptions" && SX.view !== "health" && !hxPinned);
  host.classList.toggle("sx-body-prd", SX.view === "products" || SX.view === "territory" || SX.view === "exceptions" || SX.view === "health" || hxPinned); // Products and Territory: only the register scrolls (desktop, tablet); phones scroll the panel
  const v = SX.view;
  if (v === "summary") host.innerHTML = `<div id="salesSumDash" class="sd"></div>`;
  else if (v === "history") host.innerHTML = `<div id="salesHistTabs" class="hx-tabs-wrap">${histTabsHtml()}</div><div id="salesHistResults" class="hx"></div>${basisDetails(BASIS.history)}`; // the controls live in the shared scope row (renderSalesScope)
  else if (v === "territory") { host.innerHTML = terrShellHtml(); renderTerr("all"); return; }
  else if (v === "exceptions") { host.innerHTML = excShellHtml(); renderExc("all"); return; }
  else if (v === "health") { host.innerHTML = hlShellHtml(); renderHealth("all"); return; }
  else if (v === "products") { host.innerHTML = prdShellHtml(); renderPrd("all"); return; }
  sxSlotsFor(v).forEach((s) => renderSalesResults(s));
}

function territoryBasisHtml() {
  return `<p class="sx-basis-line"><b>Assigned</b> groups (region, godown, state, district, area, debtor type) use each customer's <b>current valid active KYC</b>; a KYC edit can move historical sales between groups. <b>Selling</b> geography is where the sale was billed, taken from the voucher. Debtor type is independent of geography.</p>
    <p class="sx-basis-line">Attribution is partial where customers are not yet mapped or classified: those entries stay in scope as unresolved groups and are listed under Attribution coverage. Nothing is allocated from godown coverage or outstanding balances.</p>`;
}

const BASIS = {
  summary: [
    "Each period runs from its month start to the same elapsed calendar day, capped at that month's end. A comparison percentage is only shown when the server has a positive prior value and a complete current value.",
    "Quantities are net package counts, not physical quantity; different units are never added. ASP is sales value divided by the net package count shown in its column header.",
    "A blank figure means a measure was missing in the source for that period; it is not zero. Import coverage is not independently verified.",
    "Active-SKU filtering uses the current SKU master (current master).",
    "Windows are the preceding complete calendar months before the anchor month. A window is only valued when every month is present and no source amount is missing or zero-ambiguous; otherwise sales value is unavailable.",
    "The source-reported amount is the source's own sum, shown for reference and never substituted for sales value.",
    "ASP is the window sales value divided by net packages, never an average of monthly ratios.",
  ],
  history: [
    "Sales value is only shown when every contributing source amount is present and unambiguous. Otherwise it is Unavailable; the source-reported amount beside it is the source's own sum.",
    "Quantities are net package counts and are never added across different units. Category, subcategory, group and subgroup filters narrow by the product's current place in the product hierarchy; the Group by choice is a grouping, not a filter.",
  ],
  territory: [
    "Territory reads the canonical ei_sales_territory contract. Sales value is signed (returns reduce it); the absolute value is the source's absolute billed amount. A missing measure stays unrecorded; a missing period means no observations.",
    "Growth, change and contribution are calculated by the server. Growth needs a positive signed baseline and both observations; contribution is signed and uses the positive current eligible-scope value before assigned filters. ASP needs positive net packages.",
    "Performance compares each row's growth with the growth of the whole scope for the same compared period: ahead (at least as fast), behind (slower) or declining (fell). It is a viewing rule, not a target, and unresolved rows are not rated.",
    "Calendar comparisons can span different numbers of dates at month end. Purchasing customers are distinct canonical customers with a positive quantity or value in the group.",
  ],
  exceptions: [
    "“No recorded rows” means nothing was found in the mapped data for that SKU and period. Import coverage is not independently verified, so this is not proof of zero sales.",
    "Sales offset by returns, missing measures and no recorded rows are different situations and are kept apart.",
  ],
  health: [
    "A recorded job status describes the last run for that day. It is not proof that the import was complete.",
    "Raw and mapped counts are compared per day; a difference is reported as a mismatch, never explained away.",
    "The job status is the latest run of the monthly sales refresh job as recorded by the database scheduler. A finished run shows that a run completed; it does not show that the source import was complete or that figures are correct.",
    "Closed months in history come from the monthly aggregate and the anchor month from daily data. A difference between the two aggregates is reported as is and is not explained away.",
    "Each voucher row is assigned to exactly one scope. Conflicts are excluded from product scope.",
    "Billed value is only shown when no row in that scope is missing an amount; otherwise it is Unavailable and the source's own reported sum is shown separately as the source-reported amount.",
    "Unresolved godown is a separate diagnostic across scopes, not a classification scope. Classification assignment and approval are not available on this page.",
  ],
};

// ---- result states -------------------------------------------------------------------------------------------------
function sxState(res, what, slot) {
  if (res.status === "idle" || res.status === "loading") return `<div class="ei-state sx-skel" role="status"><span class="table-loading-spinner" aria-hidden="true"></span> Loading ${escapeHtml(what)}...</div>`;
  if (res.status === "ok") return "";
  const text = {
    unavailable: `${what} is not available on this server yet: the Executive Intelligence sales contract is not installed. Nothing is estimated in its place.`,
    denied: `Your account does not have access to ${what}.`,
    expired: "Your session has expired or could not be verified. Sign in again, then retry.",
    invalid: `The server rejected these filters: ${res.message}`,
    timeout: `${what} took longer than the server allows. Narrow the period or the filters, then retry. The server limit is not changed from this page.`,
    "needs-input": res.message,
    error: `${what} could not be loaded. ${res.message}`,
  }[res.status];
  const retry = res.status === "denied" || res.status === "unavailable" || res.status === "needs-input" ? "" : ` <button type="button" class="mis-retry-btn" data-sales-retry="${slot}">Retry</button>`;
  return `<div class="ei-state ${res.status === "unavailable" || res.status === "needs-input" ? "ei-state-unavailable" : "error"}" role="${res.status === "unavailable" || res.status === "needs-input" ? "status" : "alert"}">${escapeHtml(text)}${retry}</div>`;
}

const money = (v, word = "Unavailable") => orWord(v, formatCurrencyINR, word);
const qty = (v, word = "Unavailable") => orWord(v, formatNumberIN, word);
const pct = (v) => (hasValue(v) ? `${Number(v) > 0 ? "+" : ""}${formatNumberIN(v)}%` : "Not available");
const periodLabel = { CURRENT: "Month to date", PREVIOUS_MONTH: "Previous month, same days", PREVIOUS_YEAR: "Previous year, same days" };
const dateRange = (a, b) => (a && b ? `${formatDateIN(a)} to ${formatDateIN(b)}` : "-");
const covText = (c) => labelOf(COVERAGE_LABELS, c);
const thx = (label, { num = false, opt = false, title = "", mid = false } = {}) => `<th class="${[num ? "num" : "", opt ? "ei-opt" : "", mid ? "terr-mid" : ""].filter(Boolean).join(" ")}"${title ? ` title="${escapeHtml(title)}"` : ""} scope="col">${escapeHtml(label)}</th>`;
// Row actions live in the row's own in-page dialog (a card on narrow screens): a row opens its measures and, where it has any, a "Go to" list. No per-row buttons.
const thDet = "";
const tdDet = () => "";
const rowDlg = (acts = []) => ` class="sx-row" tabindex="0" data-sx-row aria-haspopup="dialog"${acts.length ? ` data-sx-act="${escapeHtml(JSON.stringify(acts))}"` : ""}`;
const goHtml = (acts) => (acts && acts.length ? `<p class="prd-kicker">Go to</p><div class="prd-gos">${acts.map((a) => `<button type="button" class="prd-go" ${a.attr}="${escapeHtml(String(a.id))}"><span class="prd-go-i" aria-hidden="true">${GLYPH(a.icon, 18)}</span><span class="prd-go-t"><b>${escapeHtml(a.t)}</b><small>${escapeHtml(a.s)}</small></span><span class="prd-go-c" aria-hidden="true">&rsaquo;</span></button>`).join("")}</div>` : "");
const actsOf = (el) => { try { return JSON.parse(el.getAttribute("data-sx-act") || "[]"); } catch { return []; } };

// ---- Summary -------------------------------------------------------------------------------------------------------
function periodPairs(p, d) {
  return [
    ["Period", periodLabel[p.label] || labelOf({}, p.label)], ["Dates", dateRange(p.start_date, p.end_date)], ["Sales value", money(p.sales_value)],
    ["Net actual packages", qty(p.actual_packages)], ["Net billed packages", qty(p.billed_packages)],
    ["ASP per actual package", `${money(p.asp_actual_package, "Not available")} (sales value divided by net actual packages)`], ["ASP per billed package", `${money(p.asp_billed_package, "Not available")} (sales value divided by net billed packages)`],
    ["Observed days", formatIntegerIN(p.observed_dates)], ["Coverage", covText(p.coverage)],
    ["Return rows", hasValue(p.negative_rows) ? formatIntegerIN(p.negative_rows) : "None recorded"],
    ["Latest mapped day", formatDateIN(d.latest_mapped_date)],
  ];
}

// ---- History (monthly line chart, ranked/monthly lists, month grid) ----------------------------------------------------------------------
// momByKey (Monthly view only): month key -> historyMonthRows() entry. The same helper as the register decides whether a change exists, so an invalid
// comparison (missing, unavailable or partial month, non-positive base for the percentage) is exported as "Not available", never as zero.
function historyColumns(momByKey = null) {
  const monthly = isMonthGrouping(historyGroupArg(SX.hist.dim, SX.hist.layout));
  return [
    { label: SX.hist.dim === "month" ? "Scope" : "Name", get: (r) => r.dimension_name },
    ...(monthly ? [{ label: "Month", get: (r) => r.month }] : []),
    { label: "Sales value", get: (r) => (hasValue(r.sales_value) ? r.sales_value : "Unavailable") },
    { label: "Source-reported amount", get: (r) => r.source_reported_amount },
    { label: "Net actual packages", get: (r) => (hasValue(r.actual_packages) ? r.actual_packages : "Unavailable") },
    { label: "Net billed packages", get: (r) => (hasValue(r.billed_packages) ? r.billed_packages : "Unavailable") },
    { label: "ASP per actual package", get: (r) => r.asp_actual_package },
    { label: "ASP per billed package", get: (r) => r.asp_billed_package },
    { label: "Coverage", get: (r) => covText(r.coverage) },
    ...(momByKey ? [
      { label: "Change vs previous month", get: (r) => { const m = momByKey.get(String(r.month || "").slice(0, 7)); return m && m.mom ? m.mom.delta : "Not available"; } },
      { label: "Change vs previous month %", get: (r) => { const m = momByKey.get(String(r.month || "").slice(0, 7)); return m && m.mom && m.mom.pct !== null ? m.mom.pct : "Not available"; } },
    ] : []),
  ];
}
// One ranked/monthly table for History and Territory: the primary measures are columns, the rest open from Details.
function rankedTableHtml(rows, { slot, label, nameLabel, monthly, acts, ariaLabel, anchorKey = "" }) {
  return `<div class="ei-table-wrap"><table class="ei-table ei-detail-table" aria-label="${escapeHtml(ariaLabel)}">
      <thead><tr>${thx(nameLabel)}${monthly ? thx("Month") : ""}${thx("Sales value", { num: true })}${thx("Net billed packages", { num: true })}${thx("ASP per billed package", { num: true })}${thx("Coverage")}${thx("Source-reported amount", { num: true, opt: true })}${thx("Net actual packages", { num: true, opt: true })}${thx("ASP per actual package", { num: true, opt: true })}</tr></thead>
      <tbody>${rows.map((r) => `<tr${rowDlg(acts ? acts(r) : [])}>
        <td>${escapeHtml(r.dimension_name || "Unmapped")}</td>
        ${monthly ? `<td class="hx-mcell">${escapeHtml(r.month ? monthName(String(r.month).slice(0, 7)) : "-")}${anchorKey && r.month && String(r.month).slice(0, 7) === anchorKey ? ` <span class="hx-tag hx-tag-partial" title="Month to the as-of date, not a complete month">to date</span>` : ""}</td>` : ""}
        <td class="num">${hasValue(r.sales_value) ? `${escapeHtml(formatCurrencyINR(r.sales_value))}` : `Unavailable${Number(r.ambiguous_amount_groups) > 0 ? `<div class="ei-cell-sub">${escapeHtml(formatIntegerIN(r.ambiguous_amount_groups))} ambiguous source group${Number(r.ambiguous_amount_groups) === 1 ? "" : "s"}</div>` : ""}`}</td>
        <td class="num">${escapeHtml(qty(r.billed_packages))}</td>
        <td class="num">${escapeHtml(money(r.asp_billed_package, "Not available"))}</td>
        <td>${escapeHtml(covText(r.coverage))}</td>
        <td class="num ei-reported ei-opt">${escapeHtml(money(r.source_reported_amount, "None"))}</td>
        <td class="num ei-opt">${escapeHtml(qty(r.actual_packages))}</td>
        <td class="num ei-opt">${escapeHtml(money(r.asp_actual_package, "Not available"))}</td>
      </tr>`).join("")}</tbody></table>${moreHtml(slot, sxMoreState(slot))}</div>`;
}
// ---- History grid as a colour-assisted heatmap -------------------------------------------------------------------------------------------
// Figures stay visible in every cell; colour only adds magnitude and sign. The scale is the cells LOADED on this page (stated in the legend), never a global rank.
const prevMonthKey = (k) => { let [y, m] = k.split("-").map(Number); m === 1 ? (y--, (m = 12)) : m--; return `${y}-${String(m).padStart(2, "0")}`; };
function gridHtml(rows, slot, { anchorKey = "" } = {}) {
  const g = pivotMonthGrid(rows);
  const measure = SX.hist.measure === "mom" ? "mom" : "value";
  const mk = (m) => m.slice(0, 7);
  const partialHd = (m) => anchorKey && mk(m) === anchorKey;
  const cellOf = (r, m) => r.cells[g.months.find((x) => mk(x) === m)] || null;
  const valOf = (c) => (c && hasValue(c.sales_value) ? Number(c.sales_value) : null);
  // MoM per cell: adjacent complete months, both returned with a value, positive earlier month.
  const momOf = (r, m) => {
    if (m === anchorKey) return { note: "Partial month, not compared" };
    const c = cellOf(r, m), p = cellOf(r, prevMonthKey(m));
    if (!c) return { note: "Not returned for this page" };
    if (valOf(c) === null) return { note: "No recorded value" };
    if (!p) return { note: "Earlier month not returned" };
    if (valOf(p) === null) return { note: "Earlier month has no recorded value" };
    if (!(valOf(p) > 0)) return { note: "Earlier month not positive", delta: valOf(c) - valOf(p) };
    return { pct: ((valOf(c) - valOf(p)) / valOf(p)) * 100, delta: valOf(c) - valOf(p) };
  };
  const all = [];
  g.rows.forEach((r) => g.months.forEach((m) => {
    if (partialHd(m)) return;
    const v = measure === "value" ? valOf(r.cells[m]) : momOf(r, mk(m)).pct;
    if (v !== null && v !== undefined) all.push(v);
  }));
  // A few outliers must not wash out every other cell: with ten or more cells the deepest shade starts at the 90th percentile of absolute values.
  const abs = all.map(Math.abs).sort((x, y) => x - y);
  const maxAll = abs.length ? abs[abs.length - 1] : 0;
  const maxAbs = abs.length >= 10 ? abs[Math.floor((abs.length - 1) * 0.9)] || maxAll : maxAll;
  const capped = maxAbs < maxAll;
  const tint = (v, kind) => {
    if (!maxAbs || v === 0) return "";
    const a = Math.round(10 + Math.min(1, Math.abs(v) / maxAbs) * 48);
    const c = v > 0 ? "var(--mis-accent)" : "var(--mis-warning)"; // the module accent (teal) for rises and positives, amber for falls and negatives
    return ` style="background:color-mix(in srgb, ${c} ${a}%, var(--mis-surface))"`;
  };
  const body = g.rows.map((r) => `<tr><th scope="row" class="hx-name" title="${escapeHtml(r.name || "Unmapped")}"><span>${escapeHtml(r.name || "Unmapped")}</span></th>${g.months.map((m) => {
    const part = partialHd(m) ? " hx-partial" : "";
    const c = r.cells[m];
    if (measure === "value") {
      if (!c) return `<td class="num ei-missing hx-nr${part}" title="Not returned for this page; not zero" aria-label="${escapeHtml(`${monthName(mk(m))}: not returned for this page`)}">—</td>`;
      if (!hasValue(c.sales_value)) return `<td class="num hx-miss${part}" title="Measure missing from the source; not zero" aria-label="${escapeHtml(`${monthName(mk(m))}: no recorded value`)}">${escapeHtml(hasValue(c.source_reported_amount) ? `${formatCurrencyINR(c.source_reported_amount)} reported` : "Unavailable")}</td>`;
      const v = Number(c.sales_value);
      const lab = `${monthName(mk(m))}: ${formatCurrencyINR(v)}${v === 0 ? " (actual zero)" : v < 0 ? " (negative)" : ""}${part ? " (partial month)" : ""}`;
      return `<td class="num${v === 0 ? " hx-zero" : ""}${part}"${part ? "" : tint(v, "value")} title="${escapeHtml(lab)}" aria-label="${escapeHtml(lab)}">${escapeHtml(formatCurrencyINR(v))}</td>`;
    }
    const mo = momOf(r, mk(m));
    if (mo.pct === undefined) return `<td class="num ei-missing hx-nr${part}" title="${escapeHtml(mo.note)}" aria-label="${escapeHtml(`${monthName(mk(m))}: ${mo.note}`)}">—</td>`;
    const lab = `${monthName(mk(m))}: ${pct(mo.pct)} on ${monthName(prevMonthKey(mk(m)))}`;
    return `<td class="num${mo.pct === 0 ? " hx-zero" : ""}"${tint(mo.pct, "mom")} title="${escapeHtml(`${lab}; change ${formatCurrencyINR(mo.delta)}`)}" aria-label="${escapeHtml(lab)}">${mo.pct === 0 ? "" : mo.pct > 0 ? "&#9650; " : "&#9660; "}${escapeHtml(pct(mo.pct).replace(/^[+-]/, ""))}</td>`;
  }).join("")}</tr>`).join("");
  // One compact toolbar: the measure selector, a colour ramp with its end values, three small swatches, the loaded-row count and an information button.
  // The long explanations live in the information dialog (SX.hxInfo); the Basis dialog keeps the scope totals and period.
  const sw = (cls, t) => `<li><i class="hx-sw ${cls}"></i>${t}</li>`;
  const swList = measure === "value"
    ? `${sw("hx-sw-pos", "Positive: a deeper teal shade is a larger value")}${sw("hx-sw-neg", "Negative: a deeper amber shade is a larger loss")}${sw("hx-sw-zero", "Actual zero")}${sw("hx-sw-miss", "Measure missing from the source (not zero)")}${sw("hx-sw-nr", "&mdash; not returned for this page (not zero)")}${anchorKey ? sw("hx-sw-part", "Dashed edge: partial month to the as-of date, not shaded") : ""}`
    : `${sw("hx-sw-up", "&#9650; Rise: a deeper teal shade is a larger rise")}${sw("hx-sw-dn", "&#9660; Fall: a deeper amber shade is a larger fall")}${sw("hx-sw-zero", "0% change")}${sw("hx-sw-nr", "&mdash; no valid comparison (hover the cell for the reason)")}`;
  const scale = maxAbs ? (measure === "value" ? `Shade deepens from 0 to ${formatCurrencyINR(maxAbs)}${capped ? " (the 90th percentile of the loaded cells; larger values share the deepest shade)" : " (the largest loaded value)"}.` : `Shade deepens from 0% to ${formatNumberIN(maxAbs)}% ${capped ? "(the 90th percentile of the loaded cells; larger changes share the deepest shade)" : "(the largest loaded change)"}.`) : "No valid cell to scale.";
  const hasNeg = all.some((v) => v < 0), hasPos = all.some((v) => v > 0);
  const endTxt = (v) => (measure === "value" ? sdCompact(v) : `${formatNumberIN(v)}%`);
  const cap = capped ? "≥ " : "";
  const ramp = !maxAbs ? `<span class="hx-scale-none">No valid cell to scale</span>`
    : `<span class="hx-scale-end">${hasNeg ? `${cap}−${escapeHtml(endTxt(maxAbs))}` : "0"}</span><i class="hx-ramp${hasNeg && hasPos ? " is-div" : hasNeg ? " is-neg" : ""}" aria-hidden="true"></i><span class="hx-scale-end">${hasPos || !hasNeg ? `${cap}${escapeHtml(measure === "value" ? "" : "+")}${escapeHtml(endTxt(maxAbs))}` : "0"}</span>`;
  const btn = (v, l) => `<button type="button" class="hx-seg-b${measure === v ? " is-on" : ""}" data-hx-measure="${v}" aria-pressed="${measure === v}">${l}</button>`;
  SX.hxInfo = `<p class="prd-kicker">Colour scale</p><p class="ei-note">${escapeHtml(scale)} Figures stay in every cell; colour only adds size and sign.</p>
    <p class="prd-kicker">Reading the cells</p><ul class="hx-legend">${swList}</ul>
    <p class="prd-kicker">Rows and months</p><p class="ei-note">The ${formatIntegerIN(g.rows.length)} rows are those loaded on this page, not a ranking of every group; months are those returned for them, and the scale uses only these cells.</p>
    <p class="prd-kicker">Month-on-month</p><p class="ei-note">Needs two adjacent complete months that both have a value, and a positive earlier month. The partial as-of month is never compared.</p>`;
  const nm = formatIntegerIN(g.rows.length);
  return `<div class="hx-heat-bar"><div class="hx-seg" role="group" aria-label="Grid measure">${btn("value", "Sales value")}${btn("mom", "MoM change")}</div>
      <button type="button" class="kpi-info-btn hx-info-btn" data-hx-info aria-haspopup="dialog" aria-label="How to read the heat map" title="How to read the heat map">${GLYPH("info", 15)}</button>
      <div class="hx-scale" role="group" aria-label="Colour scale, ${escapeHtml(measure === "value" ? "sales value" : "month-on-month change")}">${ramp}<ul class="hx-mini" aria-label="Cell markers"><li title="Actual zero"><i class="hx-sw hx-sw-zero"></i>0</li><li title="Measure missing, not zero"><i class="hx-sw hx-sw-miss"></i>Missing</li><li title="Not returned or not comparable"><i class="hx-sw hx-sw-nr"></i>&mdash;</li></ul></div>
      <span class="hx-heat-count" title="Rows loaded on this page, not a ranking of every group">${nm} row${g.rows.length === 1 ? "" : "s"}</span>
      <span class="hx-scroll-hint" aria-hidden="true" hidden>&#8596; scroll</span></div>
    <div class="hx-heat-frame"><div class="ei-table-wrap ei-grid-wrap hx-heat-wrap" data-hx-scroll tabindex="0" role="region" aria-label="Month grid for the rows loaded on this page; scroll sideways for more months"><table class="ei-table ei-grid hx-heat" aria-label="Month grid for the rows loaded on this page">
      <thead><tr>${th("Name")}${g.months.map((m) => th(monthName(mk(m)).replace(" 20", " ’") + (partialHd(m) ? " *" : ""), true, partialHd(m) ? "Month to the as-of date, not a complete month" : monthName(mk(m)))).join("")}</tr></thead>
      <tbody>${body}</tbody></table>${moreHtml(slot, sxMoreState(slot))}</div></div>`;
}
// The heat map scrolls inside its own region. After each render the sideways position is restored; the first time on a narrow screen it opens at the
// latest months (the first column is frozen, so earlier months are one swipe back). A hint and edge shadows appear only while the matrix overflows.
function hxEnhance(host) {
  const wrap = host?.querySelector?.("[data-hx-scroll]");
  if (!wrap) return;
  const hint = host.querySelector(".hx-scroll-hint");
  const paint = () => {
    const over = wrap.scrollWidth - wrap.clientWidth > 2;
    const frame = wrap.parentElement;
    frame.classList.toggle("can-left", over && wrap.scrollLeft > 2);
    frame.classList.toggle("can-right", over && wrap.scrollLeft < wrap.scrollWidth - wrap.clientWidth - 2);
    if (hint) hint.hidden = !over;
  };
  if (SX.hx.left === null) { SX.hx.left = isPhoneFilters() ? wrap.scrollWidth : 0; }
  wrap.scrollLeft = SX.hx.left;
  wrap.addEventListener("scroll", () => { SX.hx.left = wrap.scrollLeft; paint(); }, { passive: true });
  paint();
  if (typeof ResizeObserver === "function") new ResizeObserver(paint).observe(wrap);
}
function hxOpenInfo(trigger) { openPanelDialog({ title: "How to read the heat map", trigger, hostHtml: SX.hxInfo || "" }); }
const exportNote = () => `<p id="salesExportStatus" class="ei-note" role="status"></p>`;

const HIST_INFO = {
  scope: { note: "Every figure, chart, row and export on this page follows the as-of date, number of months, grouping and filters shown.", detail: "Months are calendar months ending with the as-of month. Closed months come from the shared monthly aggregate; the as-of month is read from daily data up to the as-of date, so it is a partial month and is never compared with a complete one. Selling region, godown, hierarchy and product filters apply here." },
  latest: { note: "Billed sales after returns for the latest complete month, and its change against the month before.", detail: "Month-on-month change is shown only between two complete months that both carry a recorded value, and the percentage only when the earlier month is positive. A partial, missing or unavailable month produces no change." },
  average: { note: "Simple average of sales value over the complete months that have a recorded value.", detail: "Months without a recorded value and the partial as-of month are left out, never counted as zero. The count is shown beneath the figure." },
  peak: { note: "Highest complete month in the period, with the lowest for reference.", detail: "Compared across complete months with a recorded value only. No seasonality is implied: a seasonal pattern needs at least 24 comparable months." },
  mtd: { note: "Sales in the as-of month up to the as-of date.", detail: "A partial month. It is not comparable with complete months and carries no change figure." },
  scopeTotal: { note: "Server total for everything matching the scope, not the rows on this page.", detail: "Sales value is the signed billed amount where every source amount is unambiguous; source-reported is shown separately. Nothing here is added up from the page." },
  packages: { note: "Net billed packages for the whole scope.", detail: "Net package counts, not physical quantity; packages of different pack sizes are never added as volume." },
  groups: { note: "Source groups behind the scope total, and how many have an ambiguous amount.", detail: "An ambiguous amount group has no single reliable billed amount, so its value is left out of sales value." },
  rows: { note: "How many rows the server holds for this grouping and how many are loaded.", detail: "Rows load in pages; search, sort and export use the complete matching set on the server." },
};
const histMomHtml = (r) => (r.mom ? growthHtml(r.mom.pct, r.mom.delta) : `<span class="hx-na">${escapeHtml(r.momNote || "Not compared")}</span>`);
const hxStat = (label, value, sub, info) => `<div class="hx-st"><span class="hx-st-l">${escapeHtml(label)}${sdInfoBtn(label, info.note, "", info.detail)}</span><span class="hx-st-v">${value}</span>${sub ? `<span class="hx-st-s">${sub}</span>` : ""}</div>`;
function histKpisHtml(d, trend, group, rowsLoaded) {
  const stt = d.scope_total && typeof d.scope_total === "object" ? d.scope_total : null;
  const cells = [];
  const st = trend.months ? historyKpiStats(trend) : null;
  if (trend.months && st) {
    const L = st.latest;
    const momSub = L.mom ? `<span class="hx-mom ${L.mom.delta > 0 ? "up" : L.mom.delta < 0 ? "dn" : ""}">${L.mom.delta > 0 ? "&#9650; " : L.mom.delta < 0 ? "&#9660; " : ""}${escapeHtml(L.mom.pct !== null ? pct(L.mom.pct) : formatCurrencyINR(L.mom.delta))}</span> vs ${escapeHtml(monthName(L.mom.prevKey))}` : escapeHtml(L.momNote || "No earlier month to compare");
    cells.push(hxStat("Latest month", escapeHtml(formatCurrencyINR(L.value)), `${escapeHtml(monthName(L.key))} · ${momSub}`, HIST_INFO.latest));
    cells.push(hxStat("Monthly average", escapeHtml(formatCurrencyINR(Math.round(st.average))), `${escapeHtml(formatIntegerIN(st.completeCount))} complete month${st.completeCount === 1 ? "" : "s"}${st.left ? ` · ${escapeHtml(formatIntegerIN(st.left))} left out` : ""}`, HIST_INFO.average));
    cells.push(hxStat("Highest month", escapeHtml(formatCurrencyINR(st.hi.value)), st.completeCount > 1 ? `${escapeHtml(monthName(st.hi.key))} · low ${escapeHtml(monthName(st.lo.key))} ${escapeHtml(sdCompact(st.lo.value))}` : escapeHtml(monthName(st.hi.key)), HIST_INFO.peak));
    const last = trend.months[trend.months.length - 1];
    const anchorKey = String(d.anchor || "").slice(0, 7);
    cells.push(last && last.key === anchorKey
      ? hxStat("Month to date", last.state === "ok" ? escapeHtml(formatCurrencyINR(last.value)) : last.state === "unavailable" ? "Unavailable" : "No sales recorded", `${escapeHtml(monthName(last.key))} · to ${escapeHtml(formatDateIN(d.anchor))} · partial`, HIST_INFO.mtd)
      : hxStat("Month to date", "Not available", "The as-of month is outside this period", HIST_INFO.mtd));
  } else if (stt) {
    cells.push(hxStat("Sales value", hasValue(stt.sales_value) ? escapeHtml(formatCurrencyINR(stt.sales_value)) : "Unavailable", "Scope total, not this page", { note: HIST_INFO.scopeTotal.note, detail: `${HIST_INFO.scopeTotal.detail} Source-reported amount for the scope: ${money(stt.source_reported_amount, "none")}.` }));
    cells.push(hxStat("Billed packages", escapeHtml(qty(stt.billed_packages, "Not recorded")), `actual ${escapeHtml(qty(stt.actual_packages, "not recorded"))}`, HIST_INFO.packages));
    cells.push(hxStat("Source groups", escapeHtml(orWord(stt.source_groups, formatIntegerIN, "Unknown")), Number(stt.ambiguous_amount_groups) > 0 ? `${escapeHtml(formatIntegerIN(stt.ambiguous_amount_groups))} ambiguous` : "none ambiguous", HIST_INFO.groups));
    cells.push(hxStat("Rows", `${escapeHtml(formatIntegerIN(rowsLoaded))}<span class="hx-of"> of ${escapeHtml(orWord(d.total, formatIntegerIN, "unknown"))}</span>`, `${isMonthGrouping(group) ? "group × month rows" : "groups"} loaded`, HIST_INFO.rows));
  }
  return cells.length ? `<section class="hx-stats hx-kpis" role="group" aria-label="History figures">${cells.join("")}</section>` : "";
}
// ---- History navigation: four named views, one control each. "Monthly" is all sales by month; the other three group the sales (Group by) ------------------
const HIST_VIEWS = [
  ["ledger", "Monthly", "Sales for every calendar month, all groups together"],
  ["ranked", "Ranking", "Groups ranked by their total over the period"],
  ["list", "Month list", "Each group's sales month by month, as a list"],
  ["grid", "Heat map", "Groups by month, shaded by value or by month-on-month change"],
];
const histViewNow = () => (SX.hist.dim === "month" ? "ledger" : SX.hist.layout === "monthly" ? "list" : SX.hist.layout === "grid" ? "grid" : "ranked");
function histTabsHtml() {
  const cur = histViewNow();
  const tabs = HIST_VIEWS.map(([v, l, tip]) => `<button type="button" role="tab" class="sx-tab${v === cur ? " active" : ""}" data-hist-view="${v}" aria-selected="${v === cur}" tabindex="${v === cur ? 0 : -1}" title="${escapeHtml(tip)}">${escapeHtml(l)}</button>`).join("");
  return `<div class="prd-bar"><div class="sx-seg prd-seg hx-tabs" role="tablist" aria-label="History views">${tabs}</div><div class="prd-bar-acts"><button type="button" class="ei-ctl prd-panel-btn" data-hist-basis aria-haspopup="dialog" title="What these figures cover and what they do not">${GLYPH("layers", 16)}<span>Basis</span></button></div></div>`;
}
function histOpenBasis(trigger) {
  const tip = (HIST_VIEWS.find((x) => x[0] === histViewNow()) || HIST_VIEWS[0])[2];
  openPanelDialog({ title: "Basis and limits", trigger, hostHtml: `<p class="prd-kicker">This view</p><p class="ei-note">${escapeHtml(tip)}.</p>${SX.histBasis || ""}` });
}
function histSetView(v) {
  if (v === "ledger") setHistState(SX.hist, { dim: "month" });
  else setHistState(SX.hist, { dim: SX.hist.dim === "month" ? SX.hist.group || "product" : SX.hist.dim, layout: v === "list" ? "monthly" : v });
  if (SX.hist.dim !== "month") SX.hist.group = SX.hist.dim;
  renderSalesScope(); renderSalesViewShell(); return void sxFetch("hist");
}
// Monthly ledger (All sales): one row per calendar month with its status, the figure beside a magnitude bar, and the change on the month before beside a
// diverging bar. Months the server did not return stay as rows ("No observations"); nothing is estimated and no chart repeats the Overview trend.
function historyLedgerHtml(trend, rows, anchor) {
  const byKey = new Map(rows.map((r) => [String(r.month || "").slice(0, 7), r]));
  const list = historyMonthRows(trend).slice().reverse();
  const k = historyKpiStats(trend);
  const maxV = Math.max(0, ...list.filter((m) => m.status === "complete" || m.status === "partial").map((m) => Math.abs(m.value)));
  const maxP = Math.max(0, ...list.filter((m) => m.mom && m.mom.pct !== null).map((m) => Math.abs(m.mom.pct)));
  const tags = (m) => " " + (k && m.key === k.hi.key ? `<span class="hx-tag hx-tag-hi" title="Highest complete month in this period">Highest</span>` : "") + (m.status === "partial" ? `<span class="hx-tag hx-tag-partial" title="Month to the as-of date, not a complete month">To ${escapeHtml(formatDateIN(anchor))}</span>` : m.status === "unavailable" ? `<span class="hx-tag hx-tag-gap">Unavailable</span>` : m.status === "missing" ? `<span class="hx-tag hx-tag-gap">No observations</span>` : "");
  return `<div class="ei-table-wrap hx-mlist"><table class="ei-table ei-detail-table hx-ledger" aria-label="Sales by month">
    <thead><tr>${thx("Month")}${thx("Sales value", { num: true })}${thx("vs previous month", { num: true, title: "Only between two complete months with a recorded value" })}${thx("Net billed packages", { num: true })}${thx("ASP per billed package", { num: true })}${thx("Coverage")}${thx("Source-reported amount", { num: true, opt: true })}${thx("Net actual packages", { num: true, opt: true })}${thx("ASP per actual package", { num: true, opt: true })}</tr></thead>
    <tbody>${list.map((m) => {
      const r = byKey.get(m.key) || null;
      const has = m.status === "complete" || m.status === "partial";
      const w = has && maxV > 0 && m.value !== 0 ? Math.max(2, Math.round((Math.abs(m.value) / maxV) * 100)) : 0; // a genuine zero has no fill; any non-zero value keeps a visible sliver
      const sales = m.status === "missing" ? `<span class="hx-na">No sales recorded</span>` : m.status === "unavailable" ? `Unavailable${m.reported !== null ? `<div class="ei-cell-sub">Source-reported ${escapeHtml(formatCurrencyINR(m.reported))}</div>` : ""}${r && Number(r.ambiguous_amount_groups) > 0 ? `<div class="ei-cell-sub">${escapeHtml(formatIntegerIN(r.ambiguous_amount_groups))} ambiguous source group${Number(r.ambiguous_amount_groups) === 1 ? "" : "s"}</div>` : ""}` : `${escapeHtml(formatCurrencyINR(m.value))}<span class="hx-bar" aria-hidden="true"><i class="${m.status === "partial" ? "part" : m.value < 0 ? "neg" : ""}" style="width:${w}%"></i></span>`;
      const dv = m.mom && m.mom.pct !== null && maxP > 0 ? Math.max(1, Math.round((Math.abs(m.mom.pct) / maxP) * 50)) : 0;
      const mom = m.mom ? `${growthHtml(m.mom.pct, m.mom.delta)}${m.mom.pct !== null && m.mom.pct !== 0 ? `<span class="hx-div" aria-hidden="true"><i class="${m.mom.pct >= 0 ? "up" : "dn"}" style="width:${dv}%"></i></span>` : ""}` : `<span class="hx-na">${escapeHtml(m.momNote || "Not compared")}</span>`;
      return `<tr${rowDlg()} class="sx-row hx-row-${m.status}"><td class="hx-mcell">${escapeHtml(monthName(m.key))}${tags(m)}</td><td class="num">${sales}</td><td class="num">${mom}</td>
        <td class="num">${r ? escapeHtml(qty(r.billed_packages)) : "&mdash;"}</td><td class="num">${r ? escapeHtml(money(r.asp_billed_package, "Not available")) : "&mdash;"}</td><td>${r ? escapeHtml(covText(r.coverage)) : "&mdash;"}</td><td class="num ei-reported ei-opt">${r ? escapeHtml(money(r.source_reported_amount, "None")) : "Not recorded"}</td><td class="num ei-opt">${r ? escapeHtml(qty(r.actual_packages, "Not recorded")) : "Not recorded"}</td><td class="num ei-opt">${r ? escapeHtml(money(r.asp_actual_package, "Not available")) : "Not available"}</td></tr>`;
    }).join("")}</tbody></table></div>`;
}

// Authoritative scope totals for the Basis dialog, shown in EVERY History view (the Monthly figures strip carries month statistics instead). Every value is the
// server's scope_total or coverage field, formatted only; nothing is added up from the rows on this page. The scope total includes the as-of (partial) month.
function histScopeBasisHtml(d) {
  const stt = d.scope_total && typeof d.scope_total === "object" ? d.scope_total : null;
  const li = (l, v) => `<li><span>${escapeHtml(l)}</span><strong>${v}</strong></li>`;
  const cov = d.coverage ? covText(d.coverage) : "";
  if (!stt) return `<p class="prd-kicker">Scope total</p><p class="ei-note">The server returned no scope total for this response${cov ? `. Coverage: ${escapeHtml(cov)}` : ""}.</p>`;
  const items = [
    li("Sales value", hasValue(stt.sales_value) ? escapeHtml(formatCurrencyINR(stt.sales_value)) : "Unavailable"),
    li("Source-reported amount", escapeHtml(money(stt.source_reported_amount, "None"))),
    li("Net billed packages", escapeHtml(qty(stt.billed_packages, "Not recorded"))),
    li("Net actual packages", escapeHtml(qty(stt.actual_packages, "Not recorded"))),
    li("Source groups", escapeHtml(orWord(stt.source_groups, formatIntegerIN, "Unknown"))),
    li("Ambiguous-amount groups", escapeHtml(orWord(stt.ambiguous_amount_groups, formatIntegerIN, "Unknown"))),
    ...(cov ? [li("Coverage", escapeHtml(cov))] : []),
  ];
  return `<p class="prd-kicker">Scope total (server)</p><ul class="hx-basis-list">${items.join("")}</ul><p class="ei-note">Includes the as-of month to ${escapeHtml(formatDateIN(d.anchor))}, which is partial. Signed billed amount where every source amount is unambiguous; the source-reported amount is shown separately and is not a substitute. Taken from the server for the whole scope, never added up from the rows shown.</p>`;
}
function historyResultsHtml(res) {
  const wait = sxState(res, "Sales history", "hist");
  if (wait) return wait;
  const d = res.data;
  const rows = Array.isArray(d.rows) ? d.rows : [];
  if (d.coverage === "NO_MAPPED_DATA") return `<div class="ei-state ei-state-unavailable" role="status">No mapped sales data is available.</div>`;
  const group = historyGroupArg(SX.hist.dim, SX.hist.layout);
  const monthly = isMonthGrouping(group);
  const anchorKey = String(d.anchor || "").slice(0, 7);
  const seasonal0 = SX.hist.dim === "month" ? seasonalityNote(Math.max(0, monthKeysBetween(d.start_date, d.anchor).length)) : "";
  SX.histBasis = `${histScopeBasisHtml(d)}<p class="prd-kicker">Period</p><p class="ei-note">${escapeHtml(dateRange(d.start_date, d.anchor))}</p><p class="prd-kicker">Basis</p><p class="ei-note">Closed months come from the shared monthly aggregate; the as-of month is read from daily data, so it is partial and never compared with a complete month.</p>${seasonal0 ? `<p class="ei-note">${escapeHtml(seasonal0)}</p>` : ""}`;
  const basis = "";
  const trend = monthlyTrend(d, { group, search: SX.hist.search, minMonths: 1, allowEmpty: true });
  const kpis = histKpisHtml(d, trend, group, rows.length);
  const visuals = !trend.months && SX.hist.dim === "month" ? `<div class="ei-note">No monthly ledger is drawn: it needs the full month series in one response, and the current page or search does not give that.</div>` : "";
  if (!rows.length) return `${kpis}${basis}<div class="ei-state ei-state-unavailable" role="status">${SX.hist.search ? `No rows match "${escapeHtml(SX.hist.search)}".` : "The server returned no rows for these filters."}</div>`;
  const body = trend.months && SX.hist.dim === "month"
    ? historyLedgerHtml(trend, rows, d.anchor)
    : SX.hist.dim !== "month" && SX.hist.layout === "grid" && monthly
      ? gridHtml(rows, "hist", { anchorKey })
      : rankedTableHtml(rows, {
        slot: "hist", nameLabel: SX.hist.dim === "month" ? "Scope" : "Name", monthly, ariaLabel: "Sales history", anchorKey,
        acts: SX.hist.dim === "product" ? (r) => [{ attr: "data-hist-drill", id: r.dimension_id, icon: "layers", t: "View SKUs", s: "Every SKU of this product" }] : null,
      });
  return `${kpis}${basis}${visuals}${body}${exportNote()}`;
}

// ---- Territory (ei_sales_territory) ---------------------------------------------------------------------------------------------------
// Every figure below is returned by the server: values (signed), comparisons, growth (null when there is no positive baseline), contribution,
// attribution coverage and residuals. The browser formats them; it does not add, derive or fill anything.
const signedMoney = (v, word = "Not recorded") => (hasValue(v) ? formatCurrencyINR(v) : word);
const contributionText = (v) => (hasValue(v) ? `${formatNumberIN(v)}%` : "Not available");
function growthHtml(growth, delta, { base = true } = {}) {
  if (!base) return `<span class="sx-delta">No observations</span>`;
  const g = hasValue(growth) ? `<span class="sx-delta ${Number(growth) === 0 ? "" : Number(growth) > 0 ? "up" : "dn"}">${Number(growth) === 0 ? "" : Number(growth) > 0 ? "&#9650; " : "&#9660; "}${escapeHtml(pct(growth))}</span>` : `<span class="sx-delta">Growth not available</span>`;
  return `${g}${hasValue(delta) ? `<div class="ei-cell-sub">Change ${escapeHtml(formatCurrencyINR(delta))}</div>` : ""}`;
}
const measureOf = (r, k) => (r && r[k] && typeof r[k] === "object" ? r[k] : null);
const periodOf = (d, key) => (Array.isArray(d.periods) ? d.periods.find((p) => p.key === key) : null) || null;
const periodSpan = (p) => (p ? dateRange(p.from, p.to) : "-");
const cust = (m) => (m && hasValue(m.purchasing_customers) ? `${formatIntegerIN(m.purchasing_customers)} purchasing${hasValue(m.mapped_customers) ? ` of ${formatIntegerIN(m.mapped_customers)} mapped` : ""}` : "Not recorded");
function territoryRowName(r) {
  const unresolved = r.key === null || r.key === undefined;
  return `${unresolved ? "" : sdPathHtml(r)}${escapeHtml(r.label || (unresolved ? "Unresolved" : String(r.key)))}${unresolved ? `<div class="ei-cell-sub">Not resolved to a group (kept in scope)</div>` : ""}`;
}
// Attribution coverage and reconciliation of ONE period (shared by Territory and Data Health). Percentages and residuals are the server's;
// null is shown as undefined/unknown, never as zero, and a partition absent from the map means no matching entries.
function attributionHtml(p) {
  if (!p) return `<div class="ei-state ei-state-unavailable" role="status">The server returned no attribution figures for this period.</div>`;
  const cov = p.coverage_pct && typeof p.coverage_pct === "object" ? p.coverage_pct : {};
  const covRows = Object.keys(COVERAGE_PCT_LABELS).map((k) => `<div class="ei-dl-row"><dt>${escapeHtml(COVERAGE_PCT_LABELS[k])}</dt><dd>${hasValue(cov[k]) ? `${escapeHtml(formatNumberIN(cov[k]))}%` : "Undefined (no denominator)"}</dd></div>`).join("");
  const st = p.scope_statuses && typeof p.scope_statuses === "object" ? p.scope_statuses : {};
  const keys = [...ATTRIBUTION_STATUS_ORDER.filter((k) => st[k]), ...Object.keys(st).filter((k) => !ATTRIBUTION_STATUS_ORDER.includes(k))];
  const parts = keys.length ? `<div class="ei-table-wrap"><table class="ei-table ei-detail-table" aria-label="Attribution partitions"><thead><tr>${thx("Partition")}${thx("Sales value", { num: true })}${thx("Customer entries", { num: true })}${thx("Mapped customers", { num: true, opt: true })}${thx("Billed packages", { num: true, opt: true })}${thDet}</tr></thead><tbody>${keys.map((k) => { const m = st[k] || {}; return `<tr><td>${escapeHtml(ATTRIBUTION_STATUS_LABELS[k] || k.replace(/_/g, " ").toLowerCase())}</td><td class="num">${escapeHtml(signedMoney(m.sales_value))}</td><td class="num">${escapeHtml(orWord(m.customer_entries, formatIntegerIN, "Not recorded"))}</td><td class="num ei-opt">${escapeHtml(orWord(m.mapped_customers, formatIntegerIN, "Not recorded"))}</td><td class="num ei-opt">${escapeHtml(qty(m.billed_packages, "Not recorded"))}</td>${tdDet(ATTRIBUTION_STATUS_LABELS[k] || k)}</tr>`; }).join("")}</tbody></table></div><p class="ei-note">A partition that is not listed has no matching entries.</p>` : `<p class="ei-note">No attribution partitions were returned.</p>`;
  const rs = p.residual && typeof p.residual === "object" ? p.residual : {};
  const resRows = Object.keys(RESIDUAL_LABELS).map((k) => { const v = rs[k]; const state = residualState(v); return `<div class="ei-dl-row"><dt>${escapeHtml(RESIDUAL_LABELS[k])}</dt><dd class="${state === "residual" ? "ei-job-warn" : ""}">${state === "reconciled" ? "Reconciled exactly (residual 0)" : state === "unknown" ? "Unknown (not zero)" : `Residual ${escapeHtml(k.includes("packages") ? formatNumberIN(v) : formatCurrencyINR(v))}`}</dd></div>`; }).join("");
  const sc = p.scope || {}, at = p.attribution || {};
  return `<p class="ei-note">${escapeHtml(periodSpan(p))} · classification is the current valid active KYC; KYC edits can move historical sales between groups. Period figures describe what was observed and do not certify import completeness.</p>
    <dl class="ei-dl">${covRows}
      <div class="ei-dl-row"><dt>Eligible scope</dt><dd>${escapeHtml(signedMoney(sc.sales_value))} over ${escapeHtml(orWord(sc.parent_rows, formatIntegerIN, "unknown"))} sales rows (${escapeHtml(orWord(sc.attributed_parent_rows, formatIntegerIN, "unknown"))} attributed)</dd></div>
      <div class="ei-dl-row"><dt>Customer entries</dt><dd>${escapeHtml(orWord(at.customer_entries, formatIntegerIN, "Not recorded"))} · mapped ${escapeHtml(orWord(at.mapped_entries, formatIntegerIN, "Not recorded"))} · classified ${escapeHtml(orWord(at.classified_entries, formatIntegerIN, "Not recorded"))}</dd></div>
      <div class="ei-dl-row"><dt>Source ledgers</dt><dd>${escapeHtml(orWord(at.source_ledgers, formatIntegerIN, "Not recorded"))} · mapped ${escapeHtml(orWord(at.mapped_ledgers, formatIntegerIN, "Not recorded"))}</dd></div>
    </dl>${parts}<h4 class="sx-sub-title">Reconciliation against the authoritative sales rows</h4><dl class="ei-dl">${resRows}</dl>`;
}
function attrSummaryLine(p) {
  const c = p?.coverage_pct || {};
  return `${hasValue(c.absolute_sales_attributed) ? `${formatNumberIN(c.absolute_sales_attributed)}% of absolute sales attributed` : "Attribution coverage undefined"} · ${hasValue(c.absolute_sales_classified) ? `${formatNumberIN(c.absolute_sales_classified)}% classified` : "classification coverage undefined"}`;
}
// ---- Summary dashboard (R8 refinement): a light, glanceable page. Bounded, sequenced requests (comparison and monthly trend first;
// top groups, purchasing customers and two review counts afterwards). Nothing here filters, drills or exports: detail lives in Products,
// History, Territory and Exceptions. A request that fails shows one quiet line, never a technical warning.
// Cards and information popovers reuse the Overview pieces (kpi-card, kpi-info-btn, the shared KPI popover).
const SD_QUIET = "Detailed comparison unavailable here. See Territory or History.";
const sdOk = (s) => SX.res[s].status === "ok" && SX.res[s].data && typeof SX.res[s].data === "object";
const sdWaiting = (s) => SX.res[s].status === "idle" || SX.res[s].status === "loading";
const sdQuiet = (slot, text = SD_QUIET) => `<p class="sd-quiet" role="status">${escapeHtml(text)} <a class="ei-text-link" href="#sales/territory">Territory</a> &middot; <a class="ei-text-link" href="#sales/history">History</a>${SX.res[slot].status === "denied" || SX.res[slot].status === "unavailable" ? "" : ` <button type="button" class="sd-retry" data-sales-retry="${slot}">Retry</button>`}</p>`;
const sdSkel = (h = 64) => `<div class="sd-skel" style="min-height:${h}px" role="status" aria-label="Loading"></div>`;
let SD_INFO_SEQ = 0;
const sdInfoBtn = (title, note, source = "", detail = "") => `<button class="kpi-info-btn" type="button" aria-label="Show details for ${escapeHtml(title)}" aria-expanded="false" data-kpi-index="sd${++SD_INFO_SEQ}" data-kpi-info="${encodeURIComponent(JSON.stringify({ title, note, source, detail }))}" data-focus-key="sd-info-${SD_INFO_SEQ}"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg></button>`;
const sdDelta = (v) => {
  if (!hasValue(v)) return `<span class="sd-delta">n/a</span>`;
  const n = Number(v);
  return `<span class="sd-delta ${n === 0 ? "" : n > 0 ? "up" : "dn"}">${n === 0 ? "" : n > 0 ? "&#9650; " : "&#9660; "}${escapeHtml(pct(v))}</span>`;
};
const sdDots = `<span class="sd-dots">&hellip;</span>`;
const sdPanel = (title, info, body, { aside = "" } = {}) => `<section class="sd-panel" aria-label="${escapeHtml(title)}"><header class="sd-panel-head"><h3 class="sd-panel-title">${escapeHtml(title)}</h3>${sdInfoBtn(title, info.note, info.source, info.detail)}${aside ? `<span class="sd-aside">${aside}</span>` : ""}</header><div class="sd-panel-body">${body}</div></section>`;
// Summary headline: one hero figure (sales to date with its two comparisons as pills) beside three concise stats. Server figures only.
// The summary headline is always month to date; Purchasing customers, Top and Best growth follow the Period chip, so they name it when it is not MTD.
const sdPerTag = () => ({ ytd: "YTD", rolling_12: "Rolling 12 mo" }[SX.sum.period] || "");
const sdPerTitle = (t) => (sdPerTag() ? `${t} · ${sdPerTag()}` : t);
const sdPill = (v, tag, tip) => {
  if (!hasValue(v)) return `<span class="sd-pill" title="${escapeHtml(`${tag}: no comparison available`)}">${escapeHtml(tag)} n/a</span>`;
  const n = Number(v);
  return `<span class="sd-pill ${n === 0 ? "" : n > 0 ? "up" : "dn"}" title="${escapeHtml(tip)}">${n === 0 ? "" : n > 0 ? "&#9650;" : "&#9660;"} ${escapeHtml(pct(v).replace(/^[+-]/, ""))} <em>${escapeHtml(tag)}</em></span>`;
};
const sdStat = (title, value, sub, info, extra = "") => `<div class="sd-stat"><div class="sd-stat-l"><span>${escapeHtml(title)}</span>${sdInfoBtn(title, info.note, info.source, info.detail)}</div><div class="sd-stat-r"><span class="sd-stat-v">${value}</span>${extra}<span class="sd-stat-s">${sub || ""}</span></div></div>`;
function sdKpisHtml() {
  if (sdWaiting("cmp")) return `<section class="sd-panel sd-sum" aria-label="Sales summary"><div class="sd-sum-body">${sdSkel(46)}</div></section>`;
  if (!sdOk("cmp") || SX.res.cmp.data.coverage === "NO_MAPPED_DATA" || !Array.isArray(SX.res.cmp.data.periods) || !SX.res.cmp.data.periods.length) return sdQuiet("cmp", "Sales figures are unavailable right now.");
  const d = SX.res.cmp.data;
  const cur = d.periods.find((p) => !/^PREVIOUS/.test(String(p.label))) || d.periods[0];
  const ya = d.periods.find((p) => p.label === "PREVIOUS_YEAR"), pm = d.periods.find((p) => p.label === "PREVIOUS_MONTH");
  const to = formatDateIN(cur.end_date || d.latest_mapped_date);
  const full = money(cur.sales_value);
  const heroInfo = { note: "Sales value from the start of the month to the latest mapped day, with growth against the same calendar days last year and last month.", source: `To ${to}`, detail: "Matched calendar days; growth is shown only when the baseline is positive. Calculated by the server from mapped sales. Import coverage is not independently verified." };
  const yaTip = `vs same days last year${ya && hasValue(ya.sales_value) ? ` (${formatCurrencyINR(ya.sales_value)})` : ""}`;
  const pmTip = `vs same days last month${pm && hasValue(pm.sales_value) ? ` (${formatCurrencyINR(pm.sales_value)})` : ""}`;
  const hero = `<div class="sd-hero"><div class="sd-stat-l"><span>Sales, month to date</span>${sdInfoBtn("Sales, month to date", heroInfo.note, heroInfo.source, heroInfo.detail)}</div><div class="sd-hero-v" title="${escapeHtml(full)}">${hasValue(cur.sales_value) ? escapeHtml(sdCompact(cur.sales_value)) : "&ndash;"}</div><div class="sd-hero-p">${sdPill(d.yoy_pct, "YoY", yaTip)}${sdPill(d.mom_pct, "MoM", pmTip)}</div></div>`;
  const r = sdOk("sumt") && Array.isArray(SX.res.sumt.data.rows) ? SX.res.sumt.data.rows[0] : null;
  const c = r ? measureOf(r, "current") : null;
  const buying = c && hasValue(c.purchasing_customers) ? Number(c.purchasing_customers) : null, mapped = c && hasValue(c.mapped_customers) ? Number(c.mapped_customers) : null;
  const bar = buying !== null && mapped > 0 ? `<div class="sd-meter" aria-hidden="true"><i style="width:${Math.min(100, Math.round((buying / mapped) * 100))}%"></i></div>` : "";
  const cust = sdStat(sdPerTitle("Purchasing customers"), sdWaiting("sumt") ? sdDots : buying !== null ? escapeHtml(formatIntegerIN(buying)) : "&ndash;", mapped !== null ? `of ${escapeHtml(formatIntegerIN(mapped))} mapped` : "", { note: "Distinct customers with a purchase in the selected period.", source: sdPeriodLabel(), detail: "Counted by the server over canonical customers with a positive quantity or value." }, bar);
  const dimWord = sdDimLabel(SD_PDIMS, SX.sum.pdim).toLowerCase();
  const top = sdOk("lb") && Array.isArray(SX.res.lb.data.rows) ? SX.res.lb.data.rows.find((x) => x.key !== null && x.key !== undefined) : null;
  const topCard = sdStat(sdPerTitle(`Top ${dimWord}`), sdWaiting("lb") ? sdDots : top ? `<span class="sd-top">${escapeHtml(top.label || String(top.key))}</span>` : "&ndash;", top ? `${escapeHtml(contributionText(top.contribution_pct))} of sales` : "", { note: `The ${dimWord} with the highest sales value in the selected period.`, source: sdPeriodLabel(), detail: "Ranked and apportioned by the server." });
  const lead = sdBoardRows("lb").filter((x) => !sdIsUnresolved(x)).slice(0, 6);
  const bg = lead.filter((x) => hasValue(x.year_ago_growth_pct)).sort((x, y) => Number(y.year_ago_growth_pct) - Number(x.year_ago_growth_pct))[0];
  const growth = sdStat(sdPerTitle(`Best growth, top ${lead.length || 6}`), sdWaiting("lb") ? sdDots : bg ? `<span class="sd-top">${escapeHtml(bg.label || String(bg.key))}</span>` : "&ndash;", bg ? `${sdPill(bg.year_ago_growth_pct, "YoY", "Growth against the same days last year")}` : "", { note: `The ${dimWord} with the highest growth against the same days last year, among the ${lead.length || 6} leading ${dimWord}s by sales only.`, source: sdPeriodLabel(), detail: "This is not a ranking across the whole business: groups outside the leading sales rows are not compared. Only groups with a positive year-ago baseline count; growth is calculated by the server." });
  return `<section class="sd-panel sd-sum" aria-label="Sales summary"><div class="sd-sum-body">${hero}${cust}${topCard}${growth}</div></section>`;
}
// Matched-period comparison (replaces the 12-month line, which Overview already carries and History now owns as columns). Same figures as the headline
// pills, server periods only: current month to date, the same calendar days last month and last year. A bar is drawn only for a recorded value.
function sdTrendHtml() {
  const title = "Matched-period comparison";
  const info = { note: "Sales from the start of the month to the as-of day, against the same calendar days last month and last year.", source: "", detail: "Each period runs from its month start to the same elapsed day, capped at that month's end. Change is shown only when the earlier period has a positive recorded value (the percentage is the server's). A period with no recorded sales has no bar and no change; it is never read as zero. For a month-by-month view see History." };
  if (sdWaiting("cmp")) return sdPanel(title, info, sdSkel(150));
  const d = SX.res.cmp.data;
  if (!sdOk("cmp") || !d || !Array.isArray(d.periods) || !d.periods.length) return sdPanel(title, info, sdQuiet("cmp", "Comparison unavailable here."));
  const cur = d.periods.find((x) => x.label === "CURRENT") || d.periods[0];
  const rows = [[cur, "This month", null], [d.periods.find((x) => x.label === "PREVIOUS_MONTH"), "Same days last month", d.mom_pct], [d.periods.find((x) => x.label === "PREVIOUS_YEAR"), "Same days last year", d.yoy_pct]];
  const vals = rows.map(([x]) => (x && hasValue(x.sales_value) ? Number(x.sales_value) : null));
  const max = Math.max(0, ...vals.filter((v) => v !== null).map(Math.abs));
  const curV = vals[0];
  const body = rows.map(([x, label, g], i) => {
    const v = vals[i];
    const span = x ? dateRange(x.start_date, x.end_date) : "Not returned";
    const w = v !== null && v !== 0 && max > 0 ? Math.max(2, Math.round((Math.abs(v) / max) * 100)) : 0; // a genuine zero has no fill
    const base = i > 0 && v !== null && v > 0;
    const delta = base && curV !== null ? curV - v : null;
    const chg = i === 0 ? `<span class="sdc-na">Current period</span>` : base && hasValue(g) ? `<span class="sx-delta ${Number(g) === 0 ? "" : Number(g) > 0 ? "up" : "dn"}">${Number(g) === 0 ? "" : Number(g) > 0 ? "&#9650; " : "&#9660; "}${escapeHtml(pct(g).replace(/^[+-]/, ""))}</span>${delta !== null ? `<span class="sdc-abs">${delta < 0 ? "-" : "+"}${escapeHtml(formatCurrencyINR(Math.abs(delta)))}</span>` : ""}` : `<span class="sdc-na">${v === null ? "No recorded sales" : "No positive base"}</span>`;
    return `<li class="sdc-row"><div class="sdc-head"><span class="sdc-l">${escapeHtml(label)}</span><span class="sdc-d">${escapeHtml(span)}</span></div><div class="sdc-bar" aria-hidden="true">${v !== null ? `<i class="${i === 0 ? "cur" : "ref"}${v < 0 ? " neg" : ""}" style="width:${w}%"></i>` : ""}</div><div class="sdc-v" title="${escapeHtml(v !== null ? formatCurrencyINR(v) : "No recorded sales")}">${v !== null ? escapeHtml(formatCurrencyINR(v)) : "No recorded sales"}</div><div class="sdc-c">${chg}</div></li>`;
  }).join("");
  return sdPanel(title, info, `<ul class="sdc-list">${body}</ul><p class="sd-cap">Month by month: <a class="ei-text-link" href="#sales/history">History</a></p>`);
}
// Leaderboards: ONE generic panel for two data sources. The grouping dropdown only picks which dimension the next request asks for
// (server-ranked by value, six leading rows plus one spare row to expose an unresolved group); nothing else is preloaded.
const SD_PDIMS = [["category", "Category"], ["subcategory", "Subcategory"], ["group", "Group"], ["subgroup", "Subgroup"], ["product", "Product"], ["sku", "SKU"]];
const SD_TDIMS = [["selling_region", "Selling region", "Sales location"], ["selling_godown", "Selling godown", "Sales location"], ["region", "Customer region", "Customer classification"], ["assigned_godown", "Customer godown", "Customer classification"], ["state", "State", "Customer classification"], ["district", "District", "Customer classification"], ["area", "Area", "Customer classification"], ["debtor_type", "Debtor Type", "Customer classification"]];
// Options grouped under headings when a list carries them: Sales location = where the sale was made (transaction); Customer classification = the customer's current valid active KYC.
const sdOptionsHtml = (dims, cur) => {
  const opt = ([v, l]) => `<option value="${v}"${v === cur ? " selected" : ""}>${escapeHtml(l)}</option>`;
  if (!dims.some((d) => d[2])) return dims.map(opt).join("");
  const groups = [];
  dims.forEach((d) => { let g = groups.find((x) => x[0] === d[2]); if (!g) groups.push((g = [d[2], []])); g[1].push(d); });
  return groups.map(([g, list]) => `<optgroup label="${escapeHtml(g)}">${list.map(opt).join("")}</optgroup>`).join("");
};
const sdDimLabel = (list, v) => (list.find((x) => x[0] === v) || [v, v])[1];
const sdPeriodLabel = () => (TERRITORY_PERIODS.find((x) => x.value === SX.sum.period) || {}).label || "";
const sdIsUnresolved = (r) => r.key === null || r.key === undefined;
// Classification rows carry the server-resolved trail (classification_path); show the parents as a muted prefix, the row's own name unchanged.
const sdPathHtml = (r) => { const { prefix } = classLabelParts(r); return prefix ? `<span class="sd-path">${escapeHtml(prefix)}</span>` : ""; };
const sdFullName = (r) => classPath(r) || r.label || String(r.key);
function sdBoardRows(slot) {
  const rows = sdOk(slot) && Array.isArray(SX.res[slot].data.rows) ? SX.res[slot].data.rows : [];
  return rows.filter((r) => measureOf(r, "current") && hasValue(measureOf(r, "current").sales_value));
}
// Leaderboard visual: a share ribbon over a ranked list. The ribbon's segments are the server's contribution % per group (the pale remainder is
// everything not shown, never computed here); each row repeats its segment's tint, a slim bar sized against the largest row, a compact value
// (full value on hover) and the share. One calm colour family (the theme accent); names wrap rather than truncate. Geometry only: the browser
// adds nothing and invents no remainder or denominator.
const sdTint = (i, n) => `color-mix(in srgb, var(--mis-accent) ${Math.round(100 - (i * 58) / Math.max(1, n - 1))}%, var(--mis-surface))`;
const SD_NEUTRAL = "color-mix(in srgb, var(--mis-muted) 45%, var(--mis-surface))";
const sdVal = (r) => Number(measureOf(r, "current").sales_value);
const sdName = (r) => r.label || String(r.key);
// Indian compact money: crore / lakh, whole rupees below a lakh. Presentation only; the full figure is in the tooltip.
function sdCompact(v) {
  const n = Number(v), a = Math.abs(n), sign = n < 0 ? "-" : "";
  if (a >= 1e7) return `${sign}₹${(a / 1e7).toFixed(2)} Cr`;
  if (a >= 1e5) return `${sign}₹${(a / 1e5).toFixed(2)} L`;
  return `${sign}₹${Math.round(a).toLocaleString("en-IN")}`;
}
function sdRankHtml(rows, unres) {
  const list = unres ? [...rows, unres] : rows;
  const mx = Math.max(...list.map((r) => Math.abs(sdVal(r))), 1);
  const color = (r, i) => (unres && r === unres ? SD_NEUTRAL : sdTint(i, rows.length));
  const segs = list.filter((r) => hasValue(r.contribution_pct) && Number(r.contribution_pct) > 0);
  const ribbon = segs.length ? `<div class="sd-ribbon" aria-hidden="true">${segs.map((r) => `<i style="width:${Math.min(100, Number(r.contribution_pct)).toFixed(2)}%;background:${color(r, list.indexOf(r))}" title="${escapeHtml(`${unres && r === unres ? "Unresolved" : sdName(r)}: ${contributionText(r.contribution_pct)}`)}"></i>`).join("")}</div>` : "";
  const li = list.map((r, i) => {
    const v = sdVal(r), un = unres && r === unres, name = un ? "Unresolved" : sdName(r), full = un ? name : sdFullName(r);
    return `<li class="sd-rk-row" title="${escapeHtml(`${full}: ${formatCurrencyINR(v)} (${contributionText(r.contribution_pct)})`)}"><span class="sd-rk-dot" style="background:${color(r, i)}"></span><span class="sd-rk-n">${un ? "" : sdPathHtml(r)}${escapeHtml(name)}</span><span class="sd-rk-t" aria-hidden="true"><i class="${v < 0 ? "neg" : ""}" style="width:${Math.max(3, Math.round((Math.abs(v) / mx) * 100))}%;background:${v < 0 ? "var(--mis-warning)" : color(r, i)}"></i></span><span class="sd-rk-v">${escapeHtml(sdCompact(v))}<small>${escapeHtml(contributionText(r.contribution_pct))}</small></span></li>`;
  }).join("");
  return `${ribbon}<ul class="sd-rank">${li}</ul>`;
}
function sdBoardHtml({ slot, selId, dims, cur, title, noun, coverage = false }) {
  const label = sdDimLabel(dims, cur);
  const info = { note: `Sales value and share of sales for the leading ${label.toLowerCase()} groups in the selected period.`, source: sdPeriodLabel(), detail: "Server-ranked by value; shares are calculated by the server. The ribbon shows each group's share of the whole, and the pale remainder is everything not listed. Row bars are sized against the largest row. Values are shown in lakh and crore; hover a row for the full figure. The grouping choice changes this panel only." };
  const aside = `<label class="sd-per"><span class="sx-sr">Group ${escapeHtml(noun)} by</span><select id="${selId}" aria-label="Group ${escapeHtml(noun)} by">${sdOptionsHtml(dims, cur)}</select></label>`;
  if (sdWaiting(slot)) return sdPanel(title, info, sdSkel(150), { aside });
  if (!sdOk(slot)) return sdPanel(title, info, sdQuiet(slot), { aside });
  const all = sdBoardRows(slot);
  const rows = all.filter((r) => !sdIsUnresolved(r)).slice(0, 6);
  const unres = all.find(sdIsUnresolved);
  if (!rows.length && !unres) return sdPanel(title, info, `<p class="sd-quiet">No sales recorded for this period.</p>`, { aside });
  const cp = coverage ? periodOf(SX.res[slot].data, "CURRENT")?.coverage_pct : null;
  const cov = cp && hasValue(cp.absolute_sales_attributed) ? `${formatNumberIN(cp.absolute_sales_attributed)}% attributed${hasValue(cp.absolute_sales_classified) ? ` · ${formatNumberIN(cp.absolute_sales_classified)}% classified` : ""}` : "";
  return sdPanel(title, info, `${sdRankHtml(rows, unres)}${cov ? `<p class="sd-cap sd-unres">${escapeHtml(cov)}</p>` : ""}`, { aside });
}
const sdProductBoardHtml = () => sdBoardHtml({ slot: "lb", selId: "salesSumPDim", dims: SD_PDIMS, cur: SX.sum.pdim, title: "Product performance", noun: "products" });
const sdTerritoryBoardHtml = () => sdBoardHtml({ slot: "lt", selId: "salesSumTDim", dims: SD_TDIMS, cur: SX.sum.tdim, title: "Territory performance", noun: "territory", coverage: true });
function sdMoversHtml() {
  const title = "Movers vs last year";
  const info = { note: "Among the top groups shown, the change in sales against the same days last year.", source: "", detail: "Ordered by the size of the change. Growth is shown only when the year-ago baseline is positive." };
  if (sdWaiting("lb")) return sdPanel(title, info, sdSkel(110));
  if (!sdOk("lb")) return sdPanel(title, info, sdQuiet("lb"));
  const mv = sdBoardRows("lb").filter((r) => !sdIsUnresolved(r)).slice(0, 6).filter((r) => hasValue(r.year_ago_growth_pct)).sort((a, b) => Math.abs(Number(b.year_ago_delta) || 0) - Math.abs(Number(a.year_ago_delta) || 0)).slice(0, 4);
  if (!mv.length) return sdPanel(title, info, `<p class="sd-quiet">No year-ago comparison available.</p>`);
  return sdPanel(title, info, `<ul class="sd-list">${mv.map((r) => `<li><span class="sd-l-n">${sdPathHtml(r)}${escapeHtml(r.label || String(r.key))}</span>${sdDelta(r.year_ago_growth_pct)}</li>`).join("")}</ul><p class="sd-cap">Among the leading ${escapeHtml(sdDimLabel(SD_PDIMS, SX.sum.pdim).toLowerCase())}s by sales${sdPerTag() ? ` · ${sdPerTag()}` : ""}</p>`);
}
function sdReviewHtml() {
  const title = "Review";
  const info = { note: "An uncertified analytical observation. Net returns and sales declines are assessed in Management Alerts.", source: "", detail: "From the Sales exceptions contract. Open Exceptions for the list; open Management Alerts for the server's published assessments." };
  if (sdWaiting("sumns")) return sdPanel(title, info, sdSkel(80));
  const items = salesReviewIndicators({ decline: idleRes(), attribution: idleRes(), returns: idleRes(), nosales: SX.res.sumns, thr: reviewThr() }).filter((it) => it.id === "nosales");
  const live = items.filter((it) => ["finding", "partial", "clear"].includes(it.state));
  if (!live.length) return sdPanel(title, info, sdQuiet("sumns", "Review counts unavailable here."));
  return sdPanel(title, info, `<ul class="sd-list">${live.map((it) => `<li><span class="sd-l-n">${escapeHtml(it.label)}</span><b class="${it.state === "clear" ? "" : "sd-flag"}">${it.state === "clear" ? "None" : `${it.state === "partial" ? "&ge; " : ""}${escapeHtml(formatIntegerIN(it.count))}`}</b></li>`).join("")}</ul><p class="sd-cap"><a class="ei-text-link" href="#sales/exceptions">Open Exceptions</a></p>`);
}
function summaryDashHtml() {
  closeKpiPopover();
  return `${sdKpisHtml()}<div class="sd-row2">${sdTrendHtml()}${sdProductBoardHtml()}${sdTerritoryBoardHtml()}</div><div class="sd-grid sd-grid-b">${sdMoversHtml()}${sdReviewHtml()}</div>`;
}
// Strictly sequenced, one request at a time (the 12-month history is the slowest, so it follows the KPI and leaderboard reads). A view change stops the chain.
async function sxLoadSummary() {
  const idle = (s) => SX.res[s].status === "idle";
  if (idle("cmp")) await sxFetch("cmp");
  for (const s of ["lb", "lt", "sumt", "sumns"]) {
    if (SX.view !== "summary") return;
    if (idle(s)) await sxFetch(s);
  }
}
// ---- Exceptions (R8): a management investigation workspace --------------------------------------------------------------------------------
// Five independent categories, each with its own unit and evidence: Material decline (products, complete matched-date product set, client thresholds),
// Net returns and No recorded sales (SKUs, server-filtered paginated register), Customer attribution (absolute-sales coverage and unresolved partitions)
// and the general SKU register (every eligibility and activity state). Counts of unlike units, and money, are never added into an overall figure or score.
const EXC_SLOTS = new Set(["exc", "excs", "rvdec", "rvret", "rvnos"]);
const EXC_RELEVANT = { decline: ["rvdec"], returns: ["exc", "rvret"], nosales: ["exc", "rvnos"], register: ["exc"], attribution: ["excs"] };
const EXC_ORDER = {
  decline: ["rvdec", "rvret", "rvnos", "excs"], returns: ["exc", "rvret", "rvdec", "rvnos", "excs"], nosales: ["exc", "rvnos", "rvdec", "rvret", "excs"],
  register: ["exc", "rvdec", "rvret", "rvnos", "excs"], attribution: ["excs", "rvdec", "rvret", "rvnos"],
};
const EXC_INFO = {
  decline: "Products whose month-to-date sales fell against the same dates a year earlier by at least the percentage and the rupee amount in Thresholds. Needs a positive year-ago baseline.",
  returns: "SKUs whose net billed packages are below zero this month (returns outweighed billed sales).",
  nosales: "SKUs that are listed now but have no sales rows in the mapped data this month.",
  attribution: "How much absolute sales value is attributed, mapped and classified, and which partitions are still unresolved.",
  register: "Every SKU by eligibility now and activity this month, including the states the other checks leave out.",
};
const EXC_MEANING = {
  NET_RETURNS: "Returns outweighed billed sales in the period (net billed packages below zero). This is recorded activity only; it does not establish a cause, a product defect or customer dissatisfaction.",
  BILLED_SALES_OFFSET_BY_RETURNS: "Billed sales and returns were both recorded and cancel exactly, so net billed packages are zero.",
  ZERO_NET_BILLED_OTHER_ACTIVITY: "Rows were recorded but net billed packages are zero without a billed sale offset by a return.",
  MISSING_MEASURES: "At least one recorded row lacks a quantity or an amount, so the net figure may be incomplete.",
  NO_RECORDED_SALES_COVERAGE_UNCERTIFIED: "No sales rows were found in the mapped data for this SKU and period. That is not a verified zero: import coverage is not certified. It does not show a stock-out, zero demand or a reason to stop selling the product.",
  NET_POSITIVE_BILLED: "Net billed packages are above zero.",
};
const EXC_KIND_HELP = {
  identity: "The sale could not be tied to a customer identity. Resolve it in the customer or source ledger data.",
  mapping: "The customer exists in the source but is not linked, or its link is inactive. Resolve it in Data Health attribution.",
  kyc: "The customer is linked but its current valid KYC classification is incomplete, missing or invalid. Resolve it in Debtor KYC.",
  other: "A partition reported by the server that is not one of the known kinds.",
};
const excEff = () => excRegisterFilters(SX.exc.cat, SX.exc);
// The four tile requests keep the chosen date (or the latest mapped day) so they share the cache with Summary and Management Alerts; only the paged SKU register
// reuses the date the first response resolved, so its pages cannot drift to another day.
const excAnchor = () => SX.anchor || "";
const excThr = () => ({ declinePct: SX.rv.declinePct, declineMinAbs: SX.rv.declineMinAbs });
const excItems = () => salesReviewIndicators({ decline: SX.res.rvdec, returns: SX.res.rvret, nosales: SX.res.rvnos, attribution: SX.res.excs, thr: excThr() });
const excCatLabel = (c = SX.exc.cat) => (EXC_CATEGORIES.find((x) => x.id === c) || EXC_CATEGORIES[0]).label;
const excHealthOk = () => salesViews().some((v) => v.id === "health");
let EXC_DEC = [];
let EXC_SKU = [];

// ---- sequenced loading: the open category first, then the rest of the tiles; one request at a time, stale answers ignored by token ----------------
let EXC_BUSY = null;
let EXC_DIRTY = false;
async function excStep() {
  for (const s of EXC_ORDER[SX.exc.cat] || EXC_ORDER.decline) {
    if (SX.view !== "exceptions" || EXC_DIRTY) return;
    if (SX.res[s].status === "idle") await sxFetch(s);
  }
}
function excEnsure() {
  if (SX.view !== "exceptions") return Promise.resolve();
  if (EXC_BUSY) { EXC_DIRTY = true; return EXC_BUSY; }
  EXC_BUSY = (async () => { do { EXC_DIRTY = false; await excStep(); } while (EXC_DIRTY && SX.view === "exceptions"); })().finally(() => { EXC_BUSY = null; });
  return EXC_BUSY;
}
function excSetCat(cat, { focus = false } = {}) {
  if (!EXC_CATEGORY_IDS.includes(cat)) return;
  const changed = cat !== SX.exc.cat;
  SX.exc.cat = cat;
  if (changed) {
    SX.exc.shown = SX.exc.size;
    SX.res.exc = idleRes(); beginRequest(SX_KEYS.exc); SX.more.exc = idleMore();
    closeRecordDetails({ restoreFocus: false, fromPop: true });
    renderSalesFilters(); renderSalesToolExtra(); renderSalesScope();
  }
  renderExc("all");
  if (focus) $(`excTab-${cat}`)?.focus?.({ preventScroll: true });
  const r = $("salesExcResults"); if (r) r.scrollTop = 0;
  excEnsure();
}

// ---- tiles: one per category, each with its own unit; selecting one opens its register ---------------------------------------------------------------
const EXC_SLOT_OF = { decline: "rvdec", returns: "rvret", nosales: "rvnos", attribution: "excs" };
const EXC_SHORT = { decline: "Decline", returns: "Returns", nosales: "No sales", attribution: "Customers", register: "SKUs" };
// ---- view tabs (the History / Products pattern): one view per kind of exception, each with its own measures --------------------------------------------
function excTabsHtml() {
  const by = Object.fromEntries(excItems().map((i) => [i.id, i]));
  return EXC_CATEGORIES.map((c) => {
    const on = SX.exc.cat === c.id;
    const it = by[c.id];
    const say = it ? `${c.label}, ${it.state === "unavailable" ? "unavailable" : it.state === "loading" ? "loading" : id2text(c.id, it)}` : c.label;
    return `<button type="button" role="tab" id="excTab-${c.id}" class="sx-tab exc-tab${on ? " active" : ""}" data-exc-cat="${c.id}" aria-selected="${on}" aria-controls="salesExcResults" aria-label="${escapeHtml(say)}" tabindex="${on ? 0 : -1}" title="${escapeHtml(EXC_INFO[c.id])}"><span class="exc-w" aria-hidden="true">${escapeHtml(c.label)}</span><span class="exc-s" aria-hidden="true">${escapeHtml(EXC_SHORT[c.id])}</span></button>`;
  }).join("");
}
function id2text(id, it) {
  const st = REVIEW_STATE_LABELS[it.state].toLowerCase();
  return id === "attribution" ? `${formatNumberIN(it.classifiedPct)} percent classified, ${st}` : `${formatIntegerIN(it.count)} ${EXC_CATEGORIES.find((c) => c.id === id).unit}, ${st}`;
}
function excRetryHtml(by) {
  const bad = Object.keys(EXC_SLOT_OF).filter((k) => by[k] && by[k].state === "unavailable");
  if (!bad.length) return "";
  return `<div class="exc-head" role="status"><span class="exc-chip is-warn">${bad.length} check${bad.length === 1 ? "" : "s"} unavailable, so no all-clear is implied</span>${bad.map((k) => `<button type="button" class="exc-chip" data-sales-retry="${EXC_SLOT_OF[k]}">Retry ${escapeHtml(excCatLabel(k).toLowerCase())}</button>`).join("")}</div>`;
}
// ---- measures of the open view, in the approved KPI card anatomy (label, info, figure, note) ----------------------------------------------------------------
const EXC_KPI_INFO = {
  flagged: { note: "Products that fell by at least the percentage and rupee thresholds against the same dates last year.", detail: "Counted over the complete product set; thresholds are initial analytical defaults, not approved targets. Products without a positive year-ago baseline are not assessed." },
  change: { note: "The combined signed change in sales value of the flagged products only.", detail: "A sum of the flagged products' changes against the same dates last year. It is not the change of the whole business." },
  largest: { note: "The flagged product with the largest rupee decline.", detail: "Ranked by signed change in sales value; ties by name." },
  notassessed: { note: "Products that cannot be compared with last year, so are neither flagged nor cleared.", detail: "No positive year-ago baseline, or no comparable change. They are not treated as zero." },
  returns: { note: "SKUs whose net billed packages are below zero this month.", detail: "Net billed packages are a count of packs, not rupees. Recorded activity only; no cause is implied." },
  listed: { note: "How many of these SKUs are listed now.", detail: "Eligibility is from the current SKU master, not what was listed historically." },
  unlisted: { note: "SKUs that are inactive or not listed now.", detail: "Still shown because they recorded activity or are in the filtered set." },
  nosales: { note: "Listed SKUs with no sales rows in the mapped data this month.", detail: "Not a verified zero (a recorded row with zero quantity), not unavailable data, and not proof of a stock-out or zero demand." },
  through: { note: "The latest day the check covers.", detail: "The as-of date, or the latest mapped sales day when none is chosen." },
  reading: { note: "Import coverage for these SKUs.", detail: "Import coverage is not certified. Check Data Health coverage before drawing a conclusion." },
  classified: { note: "Share of absolute sales value classified by current valid KYC.", detail: "KYC edits can move historical sales between partitions. Undefined means there is no denominator, which is not zero or complete." },
  mapped: { note: "Share of absolute sales value mapped to a customer record.", detail: "Server figure over the scope." },
  attributed: { note: "Share of absolute sales value attributed to a customer.", detail: "Server figure over the scope." },
  unresolved: { note: "Partitions that are not classified, grouped by the kind of problem.", detail: "Partitions, not customers: counts are customer entries. Unresolved sales stay inside the scope totals." },
  skus: { note: "SKUs matching the current eligibility and activity filters.", detail: "Server total for the filtered set; the register search narrows the rows only." },
  state: { note: "The most common activity state in the filtered set.", detail: "From the server's activity counts for the current filters." },
};
function excKpisHtml() {
  const cat = SX.exc.cat;
  const by = Object.fromEntries(excItems().map((i) => [i.id, i]));
  const wait = `<span class="prd-wait" role="status">Loading…</span>`;
  const na = `<span class="prd-na">Unavailable</span>`;
  const nameBtn = (name) => `<button type="button" class="prd-kname" aria-expanded="false" title="${escapeHtml(name)}" aria-label="${escapeHtml(`${name}. Show the full name`)}">${escapeHtml(name)}</button>`;
  const K = (label, value, sub, key) => prdKpi(label, value, sub, EXC_KPI_INFO[key]);
  const cnt = (it) => (it.state === "loading" ? wait : it.state === "unavailable" ? na : escapeHtml(formatIntegerIN(it.count)) + (it.state === "partial" ? "+" : ""));
  const exc = SX.res.exc;
  const ed = exc.status === "ok" && exc.data.coverage !== "NO_MAPPED_DATA" ? exc.data : null;
  const edWait = exc.status === "idle" || exc.status === "loading" ? wait : na;
  let cells = [];
  if (cat === "decline") {
    const it = by.decline, r = SX.res.rvdec;
    const g = r.status === "ok" && r.data.coverage !== "NO_MAPPED_DATA" && isCompleteSet(r.data) ? declineRegister(r.data, excThr()) : null;
    const top = g && g.rows.length ? g.rows.slice().sort((a, b) => a.delta - b.delta || cmpStr(a, b))[0] : null;
    const waiting = it.state === "loading";
    cells = [
      K("Products flagged", g ? escapeHtml(formatIntegerIN(g.matched)) : waiting ? wait : na, g ? `of ${escapeHtml(formatIntegerIN(g.assessed))} assessed` : "", "flagged"),
      K("Combined change", g ? (g.impact !== null ? `<span class="exc-neg">${escapeHtml(signedMoney(g.impact))}</span>` : "None") : waiting ? wait : na, g && g.impact !== null ? "vs same dates last year" : "", "change"),
      K("Largest decline", g ? (top ? nameBtn(top.label || String(top.key)) : "None") : waiting ? wait : na, top ? `<span class="prd-kdelta exc-neg">${escapeHtml(signedDelta(top.delta))}</span> ${escapeHtml(pct(top.pct))}` : "", "largest"),
      K("Not assessed", g ? `<button type="button" class="exc-linkfig" data-exc-panel="notassessed" aria-haspopup="dialog">${escapeHtml(formatIntegerIN(g.notAssessed.length))}</button>` : waiting ? wait : na, g ? "no valid year-ago baseline" : "", "notassessed"),
    ];
  } else if (cat === "returns") {
    const ec = ed && ed.eligibility_counts && typeof ed.eligibility_counts === "object" ? ed.eligibility_counts : null;
    const listed = ec ? Number(ec.CURRENT_ELIGIBLE || 0) : null;
    const other = ec ? Number(ec.INACTIVE_CURRENT_MASTER || 0) + Number(ec.NOT_CURRENTLY_LISTED || 0) : null;
    cells = [K("SKUs with net returns", cnt(by.returns), "this month", "returns"), K("Listed now", ec ? escapeHtml(formatIntegerIN(listed)) : edWait, "current-eligible", "listed"), K("Inactive or not listed", ec ? escapeHtml(formatIntegerIN(other)) : edWait, ec && Number(ec.ELIGIBILITY_UNKNOWN || 0) > 0 ? `${escapeHtml(formatIntegerIN(ec.ELIGIBILITY_UNKNOWN))} unknown (excluded)` : "current eligibility", "unlisted")];
  } else if (cat === "nosales") {
    const it = by.nosales;
    const rv = SX.res.rvnos.status === "ok" ? SX.res.rvnos.data : null;
    cells = [K("Listed SKUs, no sales rows", cnt(it), "this month", "nosales"), K("Data through", rv && rv.anchor ? escapeHtml(formatDateIN(rv.anchor)) : it.state === "loading" ? wait : na, "latest mapped day", "through"), K("Import coverage", "Not certified", excHealthOk() ? `<a class="ei-text-link" href="#sales/health/coverage">Check data coverage</a>` : "coverage not certified", "reading")];
  } else if (cat === "attribution") {
    const r = SX.res.excs;
    const m = r.status === "ok" && r.data.coverage !== "NO_MAPPED_DATA" ? attributionModel(r.data) : null;
    const meter = (x) => (x.pct === null ? "" : `<span class="exc-mini" role="img" aria-label="${escapeHtml(`${x.label}: ${formatNumberIN(x.pct)} percent`)}"><i style="width:${Math.max(0, Math.min(100, x.pct))}%"></i></span>`);
    const pk = (x, key) => K(x.label.split(" ")[0] === "Classified" ? "Classified" : x.key === "mapped" ? "Mapped" : "Attributed", x.pct === null ? "Undefined" : escapeHtml(`${formatNumberIN(x.pct)}%`), `${x.abs !== null ? `${escapeHtml(formatCurrencyINR(x.abs))} absolute` : "no denominator"}${meter(x)}`, key);
    if (!m) { const msg = r.status === "idle" || r.status === "loading" ? wait : na; cells = [K("Classified", msg, "", "classified"), K("Mapped", msg, "", "mapped"), K("Attributed", msg, "", "attributed"), K("Unresolved", msg, "", "unresolved")]; }
    else cells = [pk(m.meters[2], "classified"), pk(m.meters[1], "mapped"), pk(m.meters[0], "attributed"), K("Unresolved", escapeHtml(formatIntegerIN(m.rows.length)), "partitions, kept in scope", "unresolved")];
  } else {
    const ac = ed && ed.activity_counts && typeof ed.activity_counts === "object" ? ed.activity_counts : null;
    const topKey = ac ? Object.keys(ac).sort((a, b) => Number(ac[b]) - Number(ac[a]) || (a < b ? -1 : 1))[0] : null;
    const listed = ed && ed.eligibility_counts ? Number(ed.eligibility_counts.CURRENT_ELIGIBLE || 0) : null;
    cells = [K("SKUs matching", ed && hasValue(ed.total) ? escapeHtml(formatIntegerIN(ed.total)) : edWait, "current filters", "skus"), K("Most common state", ed ? (topKey ? escapeHtml(activityParts(topKey, ACTIVITY_LABELS).label) : "None") : edWait, topKey ? `${escapeHtml(formatIntegerIN(ac[topKey]))} SKUs` : "", "state"), K("Listed now", listed !== null ? escapeHtml(formatIntegerIN(listed)) : edWait, "current-eligible", "listed")];
  }
  return `${excRetryHtml(by)}<section class="sd-panel sd-sum prd-kpis exc-kpis" role="group" aria-label="${escapeHtml(excCatLabel())} figures"><div class="sd-sum-body">${cells.join("")}</div></section>`;
}
const cmpStr = (a, b) => (String(a.label ?? "") < String(b.label ?? "") ? -1 : String(a.label ?? "") > String(b.label ?? "") ? 1 : 0);
// ---- bar: evidence dates ---------------------------------------------------------------------------------------------------------------------------
function excEvidenceText() {
  const cat = SX.exc.cat;
  const fmt = (d) => (d ? formatDateIN(d) : "");
  if (cat === "decline") { const d = SX.res.rvdec.status === "ok" ? SX.res.rvdec.data : null; const c = d && periodOf(d, "CURRENT"), y = d && periodOf(d, "YEAR_AGO"); return c ? `Month to date ${periodSpan(c)}${y ? ` against ${periodSpan(y)}` : ""}` : "Month to date against the same dates a year earlier"; }
  if (cat === "attribution") { const d = SX.res.excs.status === "ok" ? SX.res.excs.data : null; const c = d && periodOf(d, "CURRENT"); return c ? `Month to date ${periodSpan(c)} · current KYC` : "Month to date · current KYC"; }
  const d = SX.res.exc.status === "ok" ? SX.res.exc.data : null;
  return d && d.anchor ? `Month to date ${fmt(d.start_date)} to ${fmt(d.anchor)} · eligibility from the current SKU master` : "Month to date · eligibility from the current SKU master";
}
const EXC_ICON_SET = `<svg class="sasv-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="17" x2="20" y2="17"/><circle cx="9" cy="7" r="2.4" fill="var(--mis-surface)"/><circle cx="15" cy="17" r="2.4" fill="var(--mis-surface)"/></svg>`;
function excShellHtml() {
  return `<div class="prd exc" id="exc">
    <div class="prd-bar"><div class="sx-seg prd-seg hx-tabs exc-tabs" id="excTiles" role="tablist" aria-label="Exception views"></div>
      <div class="prd-bar-acts">
        <button type="button" class="ei-ctl prd-panel-btn" data-exc-panel="settings" aria-haspopup="dialog" title="Decline thresholds (initial analytical defaults)">${EXC_ICON_SET}<span>Thresholds</span></button>
        <button type="button" class="ei-ctl prd-panel-btn" data-exc-panel="basis" aria-haspopup="dialog" title="What these checks cover and what they do not">${GLYPH("info", 16)}<span>Basis</span></button>
      </div></div>
    <div id="excPanel">
      <div class="exc-ev" id="excEvidence" role="status"></div>
      <div id="excKpis"></div>
      <div id="excHead"></div>
      <div class="prd-grid"><div class="prd-reg"><div id="salesExcResults" role="tabpanel" aria-label="Review register"></div></div></div>
    </div></div>`;
}
function renderExc(slot) {
  if (SX.view !== "exceptions") return;
  const set = (id, html) => { const el = $(id); if (el) el.innerHTML = html; };
  const full = !slot || slot === "all";
  const body = full || (EXC_RELEVANT[SX.exc.cat] || []).includes(slot);
  const sc = salesScroller();
  const top = sc?.scrollTop || 0;
  const fid = document.activeElement?.id && $("exc")?.contains(document.activeElement) ? document.activeElement.id : ""; // a refresh never drops keyboard focus
  set("excTiles", excTabsHtml());
  { const tb = document.querySelector("#exc [data-exc-panel=settings]"); if (tb) tb.hidden = SX.exc.cat !== "decline"; }
  set("excKpis", excKpisHtml());
  if (full || body) {
    set("excEvidence", escapeHtml(excEvidenceText()));
    set("excHead", excHeadHtml());
    const host = $("salesExcResults");
    if (host) {
      host.innerHTML = excBodyHtml();
      applyRecordCards(host);
      paintLines(host);
      disposeMore("exc"); disposeMore("excd");
      const sentinel = host.querySelector("[data-more]");
      if (sentinel) { if (sentinel.getAttribute("data-more") === "exc") armMore(host, "exc", () => sxLoadMore("exc"), sc); else armMore(host, "excd", () => { SX.exc.shown += SX.exc.size; renderExc("body"); }, sc); }
    }
    excCountUpdate();
  }
  if (fid) $(fid)?.focus?.({ preventScroll: true });
  if (sc) sc.scrollTop = top;
}
function excCountUpdate() {
  const el = $("excRowCount");
  if (!el) return;
  const cat = SX.exc.cat;
  if (cat === "decline") { const d = SX.res.rvdec; if (d.status !== "ok" || !isCompleteSet(d.data)) { el.textContent = ""; return; } const g = declineRegister(d.data, excThr(), { sort: SX.exc.dsort, search: SX.exc.search }); el.textContent = `${formatIntegerIN(Math.min(SX.exc.shown, g.shown))} of ${formatIntegerIN(g.shown)}`; return; }
  const d = SX.res.exc;
  el.textContent = d.status === "ok" && hasValue(d.data?.total) ? `${formatIntegerIN(d.data.rows.length)} of ${formatIntegerIN(d.data.total)}` : "";
}

// ---- head: the compact controls and honest caveats of the open category ------------------------------------------------------------------------------
function excHeadHtml() {
  const cat = SX.exc.cat;
  const thr = excThr();
  if (cat === "decline") {
    const r = SX.res.rvdec;
    if (r.status !== "ok" || !isCompleteSet(r.data)) return "";
    const bits = [`<button type="button" class="exc-chip" data-exc-panel="settings" title="Change the thresholds">Decline ≥ ${escapeHtml(formatNumberIN(thr.declinePct))}% and ≥ ${escapeHtml(formatCurrencyINR(thr.declineMinAbs))}</button>`];
    bits.push(`<label class="exc-sort"><span>Order</span><select id="excDSort" aria-label="Order the decline register">${DECLINE_SORTS.map((o) => `<option value="${o.value}"${o.value === SX.exc.dsort ? " selected" : ""}>${escapeHtml(o.label)}</option>`).join("")}</select></label>`);
    return `<div class="exc-head">${bits.join("")}</div>`;
  }
  if (cat === "attribution") return "";
  const r = SX.res.exc;
  if (r.status !== "ok" || r.data.coverage === "NO_MAPPED_DATA") return "";
  const d = r.data;
  const segs = (counts, labels, key) => { const ks = Object.keys(counts || {}).filter((k) => Number(counts[k]) > 0); return ks.length ? `<div class="exc-seg" role="img" aria-label="${escapeHtml(key)} mix">${ks.map((k) => `<i data-k="${escapeHtml(k)}" style="flex:${Number(counts[k])}" title="${escapeHtml(labelOf(labels, k))}: ${escapeHtml(formatIntegerIN(counts[k]))}"></i>`).join("")}</div>` : ""; };
  const chips = (counts, labels) => Object.keys(counts || {}).map((k) => `<span class="sx-chip exc-key" data-k="${escapeHtml(k)}"><i aria-hidden="true"></i>${escapeHtml(labelOf(labels, k))} <b>${escapeHtml(formatIntegerIN(counts[k]))}</b></span>`).join("");
  const counts = cat === "register" ? `<div class="sx-counts exc-mix" aria-label="Counts for the current filters"><div class="exc-mix-r"><span class="sx-counts-h">Eligibility</span>${segs(d.eligibility_counts, ELIGIBILITY_LABELS, "Eligibility")}${chips(d.eligibility_counts, ELIGIBILITY_LABELS) || '<span class="ei-note">none</span>'}</div><div class="exc-mix-r"><span class="sx-counts-h">Activity</span>${segs(d.activity_counts, ACTIVITY_LABELS, "Activity")}${chips(d.activity_counts, ACTIVITY_LABELS) || '<span class="ei-note">none</span>'}</div></div>` : "";
  const states = (on) => [["none", "∅", "No recorded rows", "No sales rows found in the mapped data"], ["zero", "0", "Verified zero", "A recorded row with zero quantity"], ["na", "!", "Unavailable", "The measure or request could not be read"], ["off", "–", "Inactive or unlisted", "Not current-eligible, so outside this check"]].map(([k, g, t, tip]) => `<span class="exc-state${k === on ? " is-on" : ""}" title="${escapeHtml(tip)}"><b aria-hidden="true">${g}</b>${escapeHtml(k === on ? `${t} · not a verified zero` : t)}</span>`).join("");
  const link = cat === "returns" ? `<button type="button" class="exc-chip" data-exc-cat="register" data-exc-set="BILLED_SALES_OFFSET_BY_RETURNS" title="Open the SKU register on sales offset by returns">Sales offset by returns, in the SKU register</button>`
    : cat === "nosales" ? `${states("none")}${excHealthOk() ? `<a class="exc-chip" href="#sales/health/coverage" title="Daily coverage in Data Health">Check data coverage</a>` : ""}` : "";
  return `<div class="exc-head">${link}</div>${counts}`;
}

// ---- body ------------------------------------------------------------------------------------------------------------------------------------------------
function excBodyHtml() {
  const cat = SX.exc.cat;
  if (cat === "decline") return excDeclineHtml();
  if (cat === "attribution") return excAttributionHtml();
  return excSkuHtml();
}
const excBar = (v, max, cls = "") => (max > 0 && Number.isFinite(v) ? `<span class="exc-databar ${cls}" aria-hidden="true"><i style="width:${Math.max(2, Math.round((v / max) * 100))}%"></i></span>` : "");
const excFig = (v, word) => (hasValue(v) ? formatCurrencyINR(v) : word);
function excDeclineHtml() {
  const r = SX.res.rvdec;
  const wait = sxState(r, "product sales", "rvdec");
  if (wait) return wait;
  const d = r.data;
  if (d.coverage === "NO_MAPPED_DATA") return `<div class="ei-state ei-state-unavailable" role="status">No mapped sales data is available.</div>`;
  const retry = ` <button type="button" class="mis-retry-btn" data-sales-retry="rvdec">Retry</button>`;
  if (isLimitExceeded(d)) return `<div class="ei-state ei-state-unavailable" role="status">The product set is larger than the server export limit (${escapeHtml(formatIntegerIN(EXPORT_CAP))}), so decline could not be assessed. Narrow the scope in the filter drawer. This is not an all-clear.</div>`;
  if (!isCompleteSet(d)) return `<div class="ei-state ei-state-unavailable" role="status">The server did not return the complete product set, so the decline register is not shown rather than listing a partial set. This is not an all-clear.${retry}</div>`;
  const g = declineRegister(d, excThr(), { sort: SX.exc.dsort, search: SX.exc.search });
  EXC_DEC = g.rows;
  if (!g.matched) return `<div class="ei-state ei-state-unavailable" role="status">No assessed product declined by at least ${escapeHtml(formatNumberIN(excThr().declinePct))}% and ${escapeHtml(formatCurrencyINR(excThr().declineMinAbs))} against the same dates last year (${escapeHtml(formatIntegerIN(g.assessed))} assessed${g.notAssessed.length ? `, ${escapeHtml(formatIntegerIN(g.notAssessed.length))} could not be assessed` : ""}). Thresholds are initial analytical defaults.</div>`;
  if (!g.rows.length) return `<div class="ei-state ei-state-unavailable" role="status">No matching product for "${escapeHtml(SX.exc.search)}".</div>`;
  const shown = g.rows.slice(0, SX.exc.shown);
  const maxDelta = Math.max(...g.rows.map((x) => Math.abs(x.delta)));
  const head = `${thx("Product")}${thx("Sales this month", { num: true })}${thx("Year-ago sales", { num: true })}${thx("Change", { num: true, title: "Signed change in sales value against the same dates last year" })}${thx("Decline", { num: true })}${thx("Share of sales", { num: true, opt: true })}`;
  const body = shown.map((x, i) => `<tr class="prd-row" data-exc-row="${i}" tabindex="0" aria-haspopup="dialog">
      <td><span class="exc-name">${escapeHtml(x.label || String(x.key))}</span><div class="prd-act" data-card-skip><button type="button" class="sx-detail-btn" data-exc-go="terr:${i}">Territory</button><button type="button" class="sx-detail-btn" data-exc-go="hist:${i}">History</button><button type="button" class="sx-detail-btn" data-exc-go="prod:${i}">Products</button></div></td>
      <td class="num">${escapeHtml(excFig(x.current, "No sales this period"))}</td><td class="num">${escapeHtml(excFig(x.baseline, "Not recorded"))}</td>
      <td class="num"><span class="exc-neg">${escapeHtml(signedDelta(x.delta))}</span>${excBar(Math.abs(x.delta), maxDelta)}</td><td class="num"><span class="exc-neg">${escapeHtml(pct(x.pct))}</span></td>
      <td class="num ei-opt">${escapeHtml(contributionText(x.row.contribution_pct))}</td></tr>`).join("");
  return `<div class="ei-table-wrap"><table class="ei-table ei-detail-table" aria-label="Material decline register"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>${moreHtml("excd", { loading: false, error: "", done: shown.length >= g.rows.length })}</div>${exportNote()}`;
}
const ELIG_NOW = (r) => labelOf(ELIGIBILITY_LABELS, r.eligibility);
function excSkuHtml() {
  const cat = SX.exc.cat;
  const res = SX.res.exc;
  const wait = sxState(res, "SKU activity", "exc");
  if (wait) return wait;
  const d = res.data;
  const rows = Array.isArray(d.rows) ? d.rows : [];
  if (d.coverage === "NO_MAPPED_DATA") return `<div class="ei-state ei-state-unavailable" role="status">No mapped sales data is available.</div>`;
  if (!rows.length) return `<div class="ei-state ei-state-unavailable" role="status">${SX.exc.search ? `No SKU matches "${escapeHtml(SX.exc.search)}".` : cat === "returns" ? "The server reported no SKU with net returns for this scope." : cat === "nosales" ? "The server reported no listed SKU without recorded sales for this scope." : "The server reported no SKU rows for these filters."}</div>`;
  EXC_SKU = rows;
  const pack = (r) => [r.pack_size, r.uom].filter((v) => v != null && v !== "").join(" ") || "-";
  const maxNet = Math.max(0, ...rows.map((r) => (hasValue(r.net_billed) && Number(r.net_billed) < 0 ? Math.abs(Number(r.net_billed)) : 0)));
  const net = (r) => (hasValue(r.net_billed) ? `<span class="${Number(r.net_billed) < 0 ? "exc-neg" : ""}">${escapeHtml(formatNumberIN(r.net_billed))}</span>${Number(r.net_billed) < 0 ? excBar(Math.abs(Number(r.net_billed)), maxNet) : ""}` : escapeHtml("No rows"));
  const act = (r) => { const a = activityParts(r.activity_state, ACTIVITY_LABELS); return `<div class="ei-activity-box"><span class="ei-activity-label">${escapeHtml(a.label)}</span>${a.note ? `<div class="ei-cell-sub">${escapeHtml(a.note)}</div>` : ""}</div>`; };
  const go = (i) => `<div class="prd-act" data-card-skip><button type="button" class="sx-detail-btn" data-exc-go="hist:${i}">History</button><button type="button" class="sx-detail-btn" data-exc-go="terr:${i}">Territory</button><button type="button" class="sx-detail-btn" data-exc-go="prod:${i}">Products</button></div>`;
  let head, body, label;
  if (cat === "nosales") {
    label = "No recorded sales register";
    head = `${thx("Product")}${thx("SKU")}${thx("Pack")}${thx("Eligibility now")}${thx("Master status")}`;
    body = rows.map((r, i) => `<tr class="prd-row" data-exc-row="${i}" tabindex="0" aria-haspopup="dialog"><td><span class="exc-name">${escapeHtml(r.product_name || "-")}</span>${go(i)}</td><td>${escapeHtml(r.sku_id)}</td><td>${escapeHtml(pack(r))}</td><td>${escapeHtml(ELIG_NOW(r))}</td><td>${escapeHtml(r.is_active === true ? "Active" : r.is_active === false ? "Inactive" : "Unknown")}</td></tr>`).join("");
  } else {
    label = cat === "returns" ? "Net returns register" : "Sales exceptions";
    head = `${thx("Product")}${thx("SKU")}${thx("Pack")}${thx("Eligibility now")}${thx("Activity this month")}${thx("Net billed packages", { num: true, title: "Net billed packages (a count of packs, not an amount in rupees)" })}${thx("Sales rows", { num: true, opt: true })}${thx("Return rows", { num: true, opt: true })}${thx("Rows missing a measure", { num: true, opt: true })}`;
    body = rows.map((r, i) => `<tr class="prd-row" data-exc-row="${i}" tabindex="0" aria-haspopup="dialog"><td><span class="exc-name">${escapeHtml(r.product_name || "-")}</span>${go(i)}</td><td>${escapeHtml(r.sku_id)}</td><td>${escapeHtml(pack(r))}</td><td>${escapeHtml(ELIG_NOW(r))}</td><td class="ei-activity">${act(r)}</td>
      <td class="num">${net(r)}</td><td class="num ei-opt">${escapeHtml(orWord(r.positive_rows, formatIntegerIN, "No rows"))}</td><td class="num ei-opt">${escapeHtml(orWord(r.return_rows, formatIntegerIN, "No rows"))}</td><td class="num ei-opt">${escapeHtml(orWord(r.missing_rows, formatIntegerIN, "No rows"))}</td></tr>`).join("");
  }
  return `<div class="ei-table-wrap"><table class="ei-table ei-detail-table" aria-label="${label}"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>${moreHtml("exc", sxMoreState("exc"))}</div>${exportNote()}`;
}
function excAttributionHtml() {
  const r = SX.res.excs;
  const wait = sxState(r, "attribution coverage", "excs");
  if (wait) return wait;
  const d = r.data;
  const m = d.coverage === "NO_MAPPED_DATA" ? null : attributionModel(d);
  if (!m) return `<div class="ei-state ei-state-unavailable" role="status">No mapped sales data is available for attribution coverage.</div>`;
  const stack = m.rows.some((x) => x.absolute > 0) ? `<div class="exc-stack" role="img" aria-label="Unresolved partitions by absolute sales value">${m.rows.filter((x) => x.absolute > 0).map((x) => `<i data-kind="${x.kind}" style="flex:${x.absolute}" title="${escapeHtml(`${ATTRIBUTION_STATUS_LABELS[x.key] || x.key}: ${signedMoney(x.absolute)}`)}"></i>`).join("")}</div><div class="exc-legend">${[...new Set(m.rows.map((x) => x.kind))].map((k) => `<span class="exc-key" data-kind="${k}"><i aria-hidden="true"></i>${escapeHtml(ATTRIBUTION_KIND_LABELS[k])}</span>`).join("")}</div>` : "";
  const scope = `<p class="exc-scope">Scope this month: ${escapeHtml(signedMoney(m.scopeSales))} signed · ${escapeHtml(signedMoney(m.scopeAbsolute))} absolute. Unresolved sales stay inside these totals.</p>`;
  const kycOk = canEnterKyc(CAPS) && CAPS.specialized.kyc.view;
  const links = [excHealthOk() ? `<a class="exc-chip" href="#sales/health/attribution">Data Health attribution</a>` : "", kycOk ? `<a class="exc-chip" href="${INCOMPLETE_KYC_ROUTE}" data-act="open-kyc" data-route="unclassified" aria-haspopup="dialog">Debtor KYC: incomplete</a>` : ""].filter(Boolean).join("");
  const head = `${thx("Partition")}${thx("Sales value", { num: true })}${thx("Absolute sales value", { num: true })}${thx("Share of sales", { num: true })}${thx("Customer entries", { num: true, opt: true })}${thx("Billed packages", { num: true, opt: true })}`;
  EXC_ATTR = m.rows;
  const body = m.rows.map((x, i) => `<tr class="prd-row" data-exc-row="${i}" tabindex="0" aria-haspopup="dialog"><td><span class="exc-name">${escapeHtml(ATTRIBUTION_STATUS_LABELS[x.key] || String(x.key).replace(/_/g, " ").toLowerCase())}</span><div class="ei-cell-sub">${escapeHtml(ATTRIBUTION_KIND_LABELS[x.kind])}</div></td>
    <td class="num">${escapeHtml(signedMoney(x.sales))}</td><td class="num">${escapeHtml(signedMoney(x.absolute))}</td><td class="num">${escapeHtml(contributionText(x.share))}</td><td class="num ei-opt">${escapeHtml(orWord(x.entries, formatIntegerIN, "Not recorded"))}</td><td class="num ei-opt">${escapeHtml(qty(x.packages, "Not recorded"))}</td></tr>`).join("");
  const table = m.rows.length
    ? `<div class="ei-table-wrap"><table class="ei-table ei-detail-table" aria-label="Attribution exceptions"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`
    : `<div class="ei-state ei-state-unavailable" role="status">${m.defined && m.classifiedPct >= 100 ? "The server reports no unresolved attribution partitions for this scope." : "No unresolved partitions were returned, but classification coverage is not complete or is undefined, so this is not an all-clear."}</div>`;
  return `${scope}${stack}${links ? `<div class="exc-head">${links}</div>` : ""}${table}`;
}
let EXC_ATTR = [];

// ---- row dialogs and investigation routes ---------------------------------------------------------------------------------------------------------------
const excLi = (l, v) => `<li><span>${escapeHtml(l)}</span> <strong>${escapeHtml(v)}</strong></li>`;
const excGoBtn = (attr, icon, title, sub) => `<button type="button" class="prd-go" ${attr}><span class="prd-go-i" aria-hidden="true">${GLYPH(icon, 18)}</span><span class="prd-go-t"><b>${title}</b><small>${sub}</small></span><span class="prd-go-c" aria-hidden="true">&rsaquo;</span></button>`;
function excOpenRow(tr) {
  const i = Number(tr.getAttribute("data-exc-row"));
  const cat = SX.exc.cat;
  if (cat === "decline") {
    const x = EXC_DEC[i]; if (!x) return;
    const d = SX.res.rvdec.data, c = periodOf(d, "CURRENT"), y = periodOf(d, "YEAR_AGO"), t = excThr();
    const html = `<p class="prd-kicker">Against the same dates last year</p><ul class="hx-basis-list">
      ${excLi("Sales this month", excFig(x.current, "No sales this period"))}${excLi("Same dates last year", excFig(x.baseline, "Not recorded"))}${excLi("Change", signedDelta(x.delta))}${excLi("Decline", pct(x.pct))}${excLi("Share of sales", contributionText(x.row.contribution_pct))}
      ${c ? excLi("This period", periodSpan(c)) : ""}${y ? excLi("Year-ago period", periodSpan(y)) : ""}${excLi("Threshold met", `at least ${formatNumberIN(t.declinePct)}% and ${formatCurrencyINR(t.declineMinAbs)}`)}</ul>
      <p class="ei-note">The thresholds are initial analytical defaults, not approved targets. This shows what changed, not why: it does not indicate a cause, a stock-out or a recommendation.</p>
      <p class="prd-kicker">Investigate</p><div class="prd-gos">${excGoBtn(`data-exc-go="terr:${i}"`, "external", "Territory", "Regions ranked for this product")}${excGoBtn(`data-exc-go="hist:${i}"`, "chart", "Monthly history", "Sales month by month for this product")}${excGoBtn(`data-exc-go="prod:${i}"`, "layers", "Products", "The SKUs of this product")}</div>`;
    openPanelDialog({ title: x.label || String(x.key), trigger: tr, hostHtml: html });
    return;
  }
  if (cat === "attribution") {
    const x = EXC_ATTR[i]; if (!x) return;
    const kycOk = canEnterKyc(CAPS) && CAPS.specialized.kyc.view;
    const html = `<p class="prd-kicker">${escapeHtml(ATTRIBUTION_KIND_LABELS[x.kind])}</p><p class="ei-note">${escapeHtml(EXC_KIND_HELP[x.kind])}</p><ul class="hx-basis-list">
      ${excLi("Sales value (signed)", signedMoney(x.sales))}${excLi("Absolute sales value", signedMoney(x.absolute))}${excLi("Share of sales", contributionText(x.share))}${excLi("Customer entries", hasValue(x.entries) ? formatIntegerIN(x.entries) : "Not recorded")}${excLi("Mapped customers", hasValue(x.mapped) ? formatIntegerIN(x.mapped) : "Not recorded")}${excLi("Billed packages", qty(x.packages, "Not recorded"))}</ul>
      <p class="ei-note">These sales stay inside the scope totals. The current contract reports partitions only, not individual debtors.</p>
      ${excHealthOk() || (x.kind === "kyc" && kycOk) ? `<p class="prd-kicker">Investigate</p><div class="prd-gos">${excHealthOk() ? `<a class="prd-go" href="#sales/health/attribution"><span class="prd-go-i" aria-hidden="true">${GLYPH("alert-triangle", 18)}</span><span class="prd-go-t"><b>Data Health attribution</b><small>Coverage and reconciliation</small></span><span class="prd-go-c" aria-hidden="true">&rsaquo;</span></a>` : ""}${x.kind === "kyc" && kycOk ? `<a class="prd-go" href="${INCOMPLETE_KYC_ROUTE}" data-act="open-kyc" data-route="unclassified"><span class="prd-go-i" aria-hidden="true">${GLYPH("shield-check", 18)}</span><span class="prd-go-t"><b>Debtor KYC: incomplete</b><small>Classify the affected customers</small></span><span class="prd-go-c" aria-hidden="true">&rsaquo;</span></a>` : ""}</div>` : ""}`;
    openPanelDialog({ title: ATTRIBUTION_STATUS_LABELS[x.key] || String(x.key), trigger: tr, hostHtml: html });
    return;
  }
  const r = EXC_SKU[i]; if (!r) return;
  const a = activityParts(r.activity_state, ACTIVITY_LABELS);
  const pack = [r.pack_size, r.uom].filter((v) => v != null && v !== "").join(" ") || "-";
  const html = `<p class="prd-kicker">${escapeHtml(a.label)}</p><p class="ei-note">${escapeHtml(EXC_MEANING[r.activity_state] || "")}</p><ul class="hx-basis-list">
    ${excLi("Product", r.product_name || "-")}${excLi("SKU", String(r.sku_id))}${excLi("Pack", pack)}${excLi("Eligibility now", ELIG_NOW(r))}${excLi("Master status", r.is_active === true ? "Active" : r.is_active === false ? "Inactive" : "Unknown")}
    ${excLi("Net billed packages", hasValue(r.net_billed) ? formatNumberIN(r.net_billed) : "No rows recorded")}${excLi("Recorded rows", orWord(r.recorded_rows, formatIntegerIN, "No rows recorded"))}${excLi("Sales rows", orWord(r.positive_rows, formatIntegerIN, "No rows recorded"))}${excLi("Return rows", orWord(r.return_rows, formatIntegerIN, "No rows recorded"))}${excLi("Rows missing a measure", orWord(r.missing_rows, formatIntegerIN, "No rows recorded"))}</ul>
    <p class="ei-note">Net billed packages are a count of packs, not an amount in rupees. Eligibility is from the current SKU master, not what was listed historically.</p>
    <p class="prd-kicker">Investigate</p><div class="prd-gos">${excGoBtn(`data-exc-go="hist:${i}"`, "chart", "Monthly history", "Sales month by month for this SKU")}${excGoBtn(`data-exc-go="terr:${i}"`, "external", "Territory", "Regions ranked for this SKU")}${excGoBtn(`data-exc-go="prod:${i}"`, "layers", "Products", "Every SKU of this product")}${r.activity_state === "NO_RECORDED_SALES_COVERAGE_UNCERTIFIED" && excHealthOk() ? excGoBtn(`data-exc-go="cov:${i}"`, "alert-triangle", "Data coverage", "Daily raw and mapped rows in Data Health") : ""}</div>`;
  openPanelDialog({ title: `${r.product_name || "SKU"} · ${pack}`, trigger: tr, hostHtml: html });
}
function excGo(spec) {
  const [kind, idx] = String(spec).split(":");
  const i = Number(idx);
  const cat = SX.exc.cat;
  let key, name, sku = false, product;
  if (cat === "decline") { const x = EXC_DEC[i]; if (!x) return; key = String(x.key); name = x.label || key; product = key; }
  else { const r = EXC_SKU[i]; if (!r) return; key = String(r.sku_id); sku = true; product = String(r.product_id); name = `${r.product_name || "SKU"}${r.pack_size ? ` ${r.pack_size}${r.uom ? ` ${r.uom}` : ""}` : ""}`; }
  closeRecordDetails({ restoreFocus: false, fromPop: true });
  if (kind === "terr") return void sxApplyPatch(sku ? { sku: key, product: "", name, nextGroup: "region", period: "mtd" } : { product: key, sku: "", name, nextGroup: "region", period: "mtd" }, { view: "territory", notice: `Filtered to ${name}; Territory ranks regions for it.` });
  if (kind === "hist") { setHistState(SX.hist, { dim: "month" }); return void sxApplyPatch(sku ? { sku: key, product: "", name } : { product: key, sku: "", name }, { view: "history", notice: `Showing the month-by-month history of ${name}. Remove the chip to return to all sales.` }); }
  if (kind === "prod") {
    SX.prd.product = product; SX.prd.productName = sku ? String(EXC_SKU[i]?.product_name || "") : name; SX.prd.group = "sku"; SX.prd.pin = "";
    SX.notice = `Showing the SKUs of ${SX.prd.productName || "the selected product"}. Remove the product chip to return to all products.`;
    sxInvalidateFilterDependents();
    return void selectSalesView("products");
  }
  if (kind === "cov") return void selectSalesView("health", { section: "coverage" });
}
// ---- settings, not-assessed and basis dialogs -----------------------------------------------------------------------------------------------------------------
function excSettingsHtml() {
  return `<div class="exc-set"><label class="ei-field"><span>Decline of at least (%)</span><input type="number" id="salesRvPct" min="1" max="100" step="1" value="${escapeHtml(SX.rv.declinePct)}" inputmode="decimal" /></label>
    <label class="ei-field"><span>and signed decrease of at least (INR)</span><input type="number" id="salesRvMin" min="0" step="1000" value="${escapeHtml(SX.rv.declineMinAbs)}" inputmode="numeric" /></label>
    <p class="ei-field-note" id="excSetNote" role="status"></p>
    <button type="button" class="mis-retry-btn" data-exc-reset>Reset to defaults (${escapeHtml(REVIEW_DEFAULTS.declinePct)}% and ${escapeHtml(formatCurrencyINR(REVIEW_DEFAULTS.declineMinAbs))})</button>
    <p class="ei-note">Both must be met. These are initial analytical defaults, not approved business targets. They apply to the decline register, its tile and its export on this page; Management Alerts always use the defaults.</p></div>`;
}
function excSetThreshold(id, el) {
  const pctField = id === "salesRvPct";
  const v = parseThreshold(el.value, null, pctField ? { min: 1, max: 100 } : { min: 0, max: 1e12 });
  const note = $("excSetNote");
  if (v === null) { el.setAttribute("aria-invalid", "true"); if (note) note.textContent = pctField ? "Enter a percentage from 1 to 100." : "Enter an amount of zero or more."; return; }
  el.removeAttribute("aria-invalid"); if (note) note.textContent = "";
  if (pctField) SX.rv.declinePct = v; else SX.rv.declineMinAbs = v;
  SX.exc.shown = SX.exc.size;
  renderExc("all");
}
function excNotAssessedHtml() {
  const r = SX.res.rvdec;
  if (r.status !== "ok" || !isCompleteSet(r.data)) return `<p class="ei-note">Not available until the complete product set has loaded.</p>`;
  const g = declineRegister(r.data, excThr());
  const noBase = g.notAssessed.filter((n) => !hasValue(n.row.year_ago_growth_pct)).length;
  const noChange = g.notAssessed.length - noBase;
  const cap = 200;
  const stat = (v, l, tip) => `<div class="exc-na-stat" title="${escapeHtml(tip)}"><b>${escapeHtml(formatIntegerIN(v))}</b><span>${escapeHtml(l)}</span></div>`;
  const money = (m) => (m && hasValue(m.sales_value) ? formatCurrencyINR(m.sales_value) : null);
  const rows = g.notAssessed.slice(0, cap).map((n) => {
    const cur = money(measureOf(n.row, "current")), ya = money(measureOf(n.row, "year_ago"));
    const why = !hasValue(n.row.year_ago_growth_pct) ? "No year-ago baseline" : "No comparable change";
    return `<li class="exc-na-row"><span class="exc-na-name">${escapeHtml(n.row.label || String(n.row.key))}</span><span class="exc-na-vals"><i>This month</i> ${escapeHtml(cur || "No sales")} <i>Year ago</i> ${escapeHtml(ya || "No sales")}</span><span class="exc-chip is-warn" title="${escapeHtml(n.reason)}">${escapeHtml(why)}</span></li>`;
  }).join("");
  return `<div class="exc-na-stats">${stat(noBase, "No positive year-ago baseline", "Growth is not defined without a positive baseline")}${noChange ? stat(noChange, "No comparable change", "The change against year ago is not available") : ""}${g.unresolved ? stat(g.unresolved, "Unresolved groups", "Sales not tied to a product stay in the totals") : ""}</div>
    <p class="ei-note">Neither flagged nor cleared, and never treated as zero.</p>
    ${rows ? `<ul class="exc-na-list" aria-label="Products not assessed">${rows}</ul>` : ""}${g.notAssessed.length > cap ? `<p class="ei-note">and ${escapeHtml(formatIntegerIN(g.notAssessed.length - cap))} more.</p>` : ""}`;
}
function excBasisHtml() {
  const items = excItems();
  const ev = items.map((it) => `<li><span>${escapeHtml(it.label)}</span><strong>${escapeHtml(it.evidence.anchor ? `as of ${formatDateIN(it.evidence.anchor)}${it.evidence.from && it.evidence.to ? `, ${dateRange(it.evidence.from, it.evidence.to)}` : ""}` : "not loaded")} · ${escapeHtml(REVIEW_STATE_LABELS[it.state])}</strong></li>`).join("");
  const dates = new Set(items.map((it) => it.evidence.anchor).filter(Boolean));
  const thr = excThr();
  const defs = [
    `Material decline: month to date against the same dates one year earlier, by product, from the complete product set. A product is flagged when its sales fell by at least ${formatNumberIN(thr.declinePct)}% AND at least ${formatCurrencyINR(thr.declineMinAbs)} against a positive year-ago baseline. These are initial analytical defaults, not approved targets. Products without a positive baseline cannot be assessed.`,
    "Net returns, No recorded sales and the SKU register come from the server's SKU activity classification. Net billed packages are a net count of packs, not rupees. Eligibility is from the current SKU master, not what was listed historically.",
    "No recorded sales means no sales rows were found in the mapped data. It is not a verified zero (a verified zero is a recorded row with zero quantity), not unavailable data, and not proof of a stock-out, zero demand or that a product should be stopped. Inactive and not currently listed SKUs are kept out of this check.",
    "Customer attribution: coverage is the share of absolute sales value attributed, mapped and classified by the current valid active KYC. KYC edits can move historical sales between partitions. Unresolved sales stay in the scope totals. The contract reports partitions, not debtors.",
    "Each check has its own unit (products, SKUs, partitions). They are never added together and no overall count or severity score is made. A check that is unavailable or partial is never an all-clear.",
    "Import coverage is not independently verified; figures describe what was observed. Management Alerts show the server's own published assessments with the server's thresholds; this workspace lets you explore other thresholds and is analytical, not an alert. No cause, stock-out, profitability or promotion recommendation is implied.",
  ];
  return `<p class="prd-kicker">Evidence for each check</p><ul class="hx-basis-list">${ev}</ul>${dates.size > 1 ? `<p class="ei-note">The checks were read at different times and resolve different dates; they are not one snapshot.</p>` : ""}<p class="prd-kicker">Definitions</p><ul class="hx-basis-list">${defs.map((l) => `<li><span>${escapeHtml(l)}</span></li>`).join("")}</ul>`;
}
function excOpenPanel(kind, trigger) {
  if (kind === "settings") openPanelDialog({ title: "Decline thresholds", trigger, hostHtml: excSettingsHtml() });
  else if (kind === "notassessed") openPanelDialog({ title: "Products not assessed", trigger, wide: true, hostHtml: excNotAssessedHtml() });
  else openPanelDialog({ title: "Basis and limits", trigger, wide: true, hostHtml: excBasisHtml() });
}
function excAction(t) {
  const cat = t.closest("[data-exc-cat]");
  if (cat) {
    const set = cat.getAttribute("data-exc-set");
    if (set) { SX.exc.activity = set; SX.exc.eligibility = ""; }
    excSetCat(cat.getAttribute("data-exc-cat"), { focus: !set && !!cat.closest("#excTiles") });
    return true;
  }
  const go = t.closest("[data-exc-go]");
  if (go) { excGo(go.getAttribute("data-exc-go")); return true; }
  const pn = t.closest("[data-exc-panel]");
  if (pn) { excOpenPanel(pn.getAttribute("data-exc-panel"), pn); return true; }
  if (t.closest("[data-exc-reset]")) { SX.rv.declinePct = REVIEW_DEFAULTS.declinePct; SX.rv.declineMinAbs = REVIEW_DEFAULTS.declineMinAbs; const a = $("salesRvPct"), b = $("salesRvMin"); if (a) { a.value = SX.rv.declinePct; a.removeAttribute("aria-invalid"); } if (b) { b.value = SX.rv.declineMinAbs; b.removeAttribute("aria-invalid"); } const n = $("excSetNote"); if (n) n.textContent = ""; SX.exc.shown = SX.exc.size; renderExc("all"); return true; }
  const rw = t.closest("tr[data-exc-row]");
  if (rw && !t.closest("a, button, input, select")) { excOpenRow(rw); return true; }
  return false;
}
function excKeys(ev) {
  const row = ev.target.closest?.("tr[data-exc-row]");
  if (row && (ev.key === "Enter" || ev.key === " ") && ev.target === row) { ev.preventDefault(); excOpenRow(row); return true; }
  const tab = ev.target.closest?.("#excTiles [data-exc-cat]");
  if (tab && ["ArrowLeft", "ArrowRight", "Home", "End"].includes(ev.key)) {
    const tabs = [...$("excTiles").querySelectorAll("[data-exc-cat]")];
    const i = tabs.indexOf(tab);
    const n = ev.key === "Home" ? 0 : ev.key === "End" ? tabs.length - 1 : (i + (ev.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    ev.preventDefault();
    excSetCat(tabs[n].getAttribute("data-exc-cat"), { focus: true });
    return true;
  }
  return false;
}
// Row actions and threshold fields also live inside the detail dialog (appended to the page body, outside the lens panel).
document.addEventListener("click", (ev) => {
  if (ev.target.closest?.("#eiRecOverlay [data-exc-go], #eiRecOverlay [data-exc-reset]")) excAction(ev.target);
});
document.addEventListener("change", (ev) => {
  const id = ev.target?.id;
  if ((id === "salesRvPct" || id === "salesRvMin") && ev.target.closest?.("#eiRecOverlay")) excSetThreshold(id, ev.target);
});
// ---- export of the verified complete decline register (no new request): same thresholds, search and order as the screen ---------------------------------
function exportDecline() {
  const say = (text) => { const el = $("salesExportStatus"); if (el) el.textContent = text; };
  const r = SX.res.rvdec;
  if (r.status !== "ok" || r.data.coverage === "NO_MAPPED_DATA" || !isCompleteSet(r.data)) { say("The complete product set has not been verified, so nothing was exported."); return; }
  const d = r.data, t = excThr();
  const g = declineRegister(d, t, { sort: SX.exc.dsort, search: SX.exc.search });
  if (!g.rows.length) { say("No product matches the current thresholds and search, so no file was produced."); return; }
  const c = periodOf(d, "CURRENT"), y = periodOf(d, "YEAR_AGO");
  const cols = [
    { label: "Product", get: (x) => x.label ?? x.key }, { label: "Product id", get: (x) => x.key }, { label: "Sales this month (INR)", get: (x) => (hasValue(x.current) ? x.current : "No sales this period") },
    { label: "Year-ago sales (INR)", get: (x) => (hasValue(x.baseline) ? x.baseline : "Not recorded") }, { label: "Change vs year ago (INR, signed)", get: (x) => x.delta }, { label: "Decline vs year ago %", get: (x) => x.pct },
    { label: "Share of sales %", get: (x) => (hasValue(x.row.contribution_pct) ? x.row.contribution_pct : "Not available") },
  ];
  const filters = [...salesExportFilters(), `Decline of at least ${t.declinePct}% and INR ${t.declineMinAbs} (initial analytical defaults)`];
  if (SX.exc.search) filters.push(`Search: ${SX.exc.search}`);
  const scope = exportCompleteScopeLine({ title: "material decline register", rows: g.rows.length, total: g.matched, exportScope: d.export_scope, anchor: d.anchor || "", period: `month to date ${periodSpan(c)} against ${periodSpan(y)}`, group: "product", sort: (DECLINE_SORTS.find((o) => o.value === SX.exc.dsort) || DECLINE_SORTS[0]).label, filters, note: `${g.notAssessed.length} products could not be assessed (no positive year-ago baseline or change) and are not listed; ${g.assessed} assessed` });
  downloadCsv("executive-intelligence-material-decline-complete.csv", buildPageCsv(cols, g.rows, scope));
  say(`Exported all ${formatIntegerIN(g.rows.length)} matching products, in the same order.`);
}

// ---- Data Health (R8): a data assurance workspace --------------------------------------------------------------------------------------------
// Four views over the installed contracts, each with its own figures, one visual and a register or detail: Daily coverage, Freshness (refresh),
// Attribution (coverage and reconciliation) and Facility scope. It reports what was recorded; it never scores, certifies or says "healthy". A day or a
// job with no reported problem is not evidence of completeness, and an exactly-zero residual only means that measure reconciled for that scope.
const HL_SLOTS = new Set(["cov", "refresh", "attr", "fac"]);
const HL_RELEVANT = { coverage: ["cov"], refresh: ["refresh"], attribution: ["attr"], facility: ["fac"] };
const HL_ORDER = { coverage: ["cov", "refresh", "attr"], refresh: ["refresh", "cov", "attr"], attribution: ["attr", "cov", "refresh"], facility: ["fac", "cov", "refresh", "attr"] };
const hlView = () => (HEALTH_VIEW_IDS.includes(SX.health.view) ? SX.health.view : "coverage");
const hlViewLabel = (v = hlView()) => (HEALTH_VIEWS.find((x) => x.id === v) || HEALTH_VIEWS[0]).label;
let HL_DAYS = [];
let HL_PARTS = [];
let HL_FAC = [];
const COV_FLAG = { MAPPING_COUNT_MISMATCH: "bad", NO_MAPPED_ROWS: "bad", MISSING_AMOUNTS: "warn" };
const fmtWhen = (v) => (v ? formatDateTimeIN(v) : "Unavailable");
const HL_INFO = {
  through: { note: "The latest day with mapped sales rows.", detail: "Mapped means resolved to a SKU and godown for product analytics. It is the latest mapped day, not proof that every earlier day is complete." },
  rawday: { note: "The latest day with raw voucher rows.", detail: "Raw voucher rows are every recorded sales voucher line before mapping." },
  observed: { note: "How many distinct dates have raw rows and how many have mapped rows.", detail: "Two separate counts of dates; they are not added. A date with no row is a missing observation, not a zero day." },
  flagged: { note: "Days in the returned window that the server reports a difference for.", detail: "Counted over the days the server returned, not the whole history. A day without a flag has no difference reported, which does not show it is complete." },
  job: { note: "The latest run of the monthly sales refresh job, as the database scheduler recorded it.", detail: "A succeeded run shows that a run finished. It does not show that the source import or any amount is complete or correct." },
  finished: { note: "When the latest run of the refresh job finished.", detail: "Operational evidence; independent of the as-of date." },
  month: { note: "The latest month held in the monthly aggregate.", detail: "An older aggregate month is not by itself a defect: the daily source covers the current month." },
  diff: { note: "Daily reported amount minus monthly reported amount, signed.", detail: "Both amounts are the source's own sums for the same month scope. Not available is not zero." },
  facRows: { note: "Every recorded voucher row in the window, including rows whose godown is unresolved.", detail: "A different scope from eligible product sales; the two totals are not expected to match and no gap between them is derived." },
  facValue: { note: "Billed value over the facility voucher rows.", detail: "Shown only when no row is missing an amount; otherwise Unavailable and the source-reported amount is shown separately." },
  facGodown: { note: "Voucher rows whose godown is not resolved.", detail: "An independent diagnostic that can overlap a classification scope, so it is never added to another count." },
  facReview: { note: "Rows in the unclassified or classification-conflict scopes.", detail: "These need classification review; they are not product-analytics figures." },
};
const HL_RATIO_SHORT = { absolute_sales_classified: "Classified", absolute_sales_mapped: "Mapped", absolute_sales_attributed: "Attributed", parents_attributed: "Sales rows attributed", source_ledgers_mapped: "Ledgers mapped" };
const HL_RATIO_ORDER = ["absolute_sales_classified", "absolute_sales_mapped", "absolute_sales_attributed", "parents_attributed", "source_ledgers_mapped"];

// ---- loading: the open view first; the facility contract (the slow one) only when its view is opened --------------------------------------------------
let HL_BUSY = null;
let HL_DIRTY = false;
async function hlStep() {
  for (const s of HL_ORDER[hlView()]) {
    if (SX.view !== "health" || HL_DIRTY) return;
    if (SX.res[s].status === "idle") await sxFetch(s);
  }
}
function hlEnsure() {
  if (SX.view !== "health") return Promise.resolve();
  if (HL_BUSY) { HL_DIRTY = true; return HL_BUSY; }
  HL_BUSY = (async () => { do { HL_DIRTY = false; await hlStep(); } while (HL_DIRTY && SX.view === "health"); })().finally(() => { HL_BUSY = null; });
  return HL_BUSY;
}
function hlSetView(v, { focus = false } = {}) {
  if (!HEALTH_VIEW_IDS.includes(v)) return;
  const changed = v !== SX.health.view;
  SX.health.view = v;
  if (changed) { closeRecordDetails({ restoreFocus: false, fromPop: true }); renderSalesFilters(); renderSalesToolExtra(); renderSalesScope(); }
  renderHealth("all");
  if (focus) $(`hlTab-${v}`)?.focus?.({ preventScroll: true });
  const b = $("hlBody"); if (b) b.scrollTop = 0;
  hlEnsure();
}

// ---- tabs, status line, shell ----------------------------------------------------------------------------------------------------------------------
function hlTabsHtml() {
  return HEALTH_VIEWS.map((v) => {
    const on = hlView() === v.id;
    return `<button type="button" role="tab" id="hlTab-${v.id}" class="sx-tab exc-tab${on ? " active" : ""}" data-hl-view="${v.id}" aria-selected="${on}" aria-controls="hlBody" aria-label="${escapeHtml(v.label)}" tabindex="${on ? 0 : -1}" title="${escapeHtml(v.tip)}"><span class="exc-w" aria-hidden="true">${escapeHtml(v.label)}</span><span class="exc-s" aria-hidden="true">${escapeHtml(v.short)}</span></button>`;
  }).join("");
}
// Headline of what the server reports. Never a "healthy" signal: completeness is not inferred.
function hlStatusHtml() {
  const { cov, refresh } = SX.res;
  const bits = [];
  if (cov.status === "ok" && cov.data?.latest_mapped_date) bits.push(`<b>Data through ${escapeHtml(formatDateIN(cov.data.latest_mapped_date))}</b>`);
  else if (cov.status === "loading" || cov.status === "idle") bits.push(`<b>Loading data status...</b>`);
  else bits.push(`<b>Data coverage ${cov.status === "unavailable" ? "is not available on this server yet" : "could not be loaded"}</b>`);
  const sub = [];
  if (refresh.status === "ok") {
    const job = refreshJobModel(refresh.data);
    const fr = refreshFreshnessModel(refresh.data);
    if (job.state !== "unavailable" && job.state !== "missing") sub.push(`Latest refresh job: ${job.label}`);
    const order = { daily_newer: "daily source loaded after the monthly aggregate", monthly_newer: "monthly aggregate loaded after the daily source", same: "daily and monthly sources loaded together" }[fr.order];
    if (order) sub.push(order);
  }
  if (cov.status === "ok" && cov.data?.coverage !== "NO_MAPPED_DATA" && Array.isArray(cov.data?.days) && cov.data.days.length) {
    const flagged = cov.data.days.filter((r) => COV_FLAG[r.state]).length;
    sub.push(flagged ? `${formatIntegerIN(flagged)} day${flagged === 1 ? "" : "s"} flagged by the server` : "no days flagged by the server");
  }
  sub.push("import coverage not independently verified");
  return `${bits.join("")} <span>· ${escapeHtml(sub.join(" · "))}</span>`;
}
const HL_PURPOSE = {
  coverage: "Which days have data, and whether raw and mapped row counts agree.",
  refresh: "When the sources were last loaded, and what the monthly refresh job recorded.",
  attribution: "How much of the sales value can be traced to a customer and classified, and whether it reconciles to the sales rows.",
  facility: "Every recorded voucher row by classification scope, including rows outside product analytics.",
};
function hlActsHtml() {
  const btn = (attr, icon, label, title, tag = "button", href = "") => (tag === "a" ? `<a class="ei-ctl prd-panel-btn" href="${href}" title="${escapeHtml(title)}">${GLYPH(icon, 16)}<span>${escapeHtml(label)}</span></a>` : `<button type="button" class="ei-ctl prd-panel-btn" ${attr} aria-haspopup="dialog" title="${escapeHtml(title)}">${GLYPH(icon, 16)}<span>${escapeHtml(label)}</span></button>`);
  const more = hlView() === "attribution" ? `${btn('data-hl-panel="scope"', "layers", "Scope details", "Eligible scope, customer entries and source ledgers")}${excHealthOkSales() ? btn("", "external", "Exceptions", "Open the unresolved partitions in Exceptions", "a", "#sales/exceptions?review=attribution") : ""}` : "";
  return `${more}${btn('data-hl-panel="basis"', "info", "Basis", "What these diagnostics cover and what they do not")}`;
}
const excHealthOkSales = () => salesViews().some((v) => v.id === "exceptions");
function hlShellHtml() {
  return `<div class="prd hl" id="hl">
    <div class="prd-bar"><div class="sx-seg prd-seg hx-tabs exc-tabs" id="hlTabs" role="tablist" aria-label="Data Health views"></div>
      <div class="prd-bar-acts" id="hlActs"></div></div>
    <div id="hlPanel">
      <p class="hl-purpose" id="hlPurpose"></p>
      <div class="exc-ev" id="salesHealthStatus" role="status"></div>
      <div id="hlKpis"></div>
      <div id="hlHead"></div>
      <div class="prd-grid"><div class="prd-reg"><div id="hlBody" role="tabpanel" aria-label="Data Health detail"></div></div></div>
    </div></div>`;
}
function renderHealth(slot) {
  if (SX.view !== "health") return;
  const set = (id, html) => { const el = $(id); if (el) el.innerHTML = html; };
  const full = !slot || slot === "all";
  const v = hlView();
  const body = full || (HL_RELEVANT[v] || []).includes(slot);
  const sc = salesScroller();
  const top = sc?.scrollTop || 0;
  const fid = document.activeElement?.id && $("hl")?.contains(document.activeElement) ? document.activeElement.id : "";
  set("hlTabs", hlTabsHtml());
  set("hlPurpose", escapeHtml(HL_PURPOSE[v]));
  set("hlActs", hlActsHtml());
  set("salesHealthStatus", hlStatusHtml());
  { const el = $("salesHealthStatus"); if (el) el.title = el.textContent; }
  set("hlKpis", hlKpisHtml());
  if (full || body) { set("hlHead", hlHeadHtml()); const host = $("hlBody"); if (host) { host.innerHTML = hlBodyHtml(); applyRecordCards(host); paintLines(host); } hlCountUpdate(); }
  if (fid) $(fid)?.focus?.({ preventScroll: true });
  if (sc) sc.scrollTop = top;
}
function hlCountUpdate() {
  const el = $("hlRowCount");
  if (!el) return;
  const d = SX.res.cov;
  if (hlView() !== "coverage" || d.status !== "ok" || !Array.isArray(d.data?.days)) { el.textContent = ""; return; }
  el.textContent = `${formatIntegerIN(coverageFilter(d.data.days, { kind: SX.health.kind, search: SX.health.search }).length)} of ${formatIntegerIN(d.data.days.length)}`;
}

// ---- figures of the open view (the approved KPI card anatomy) -------------------------------------------------------------------------------------------
function hlKpisHtml() {
  const v = hlView();
  const wait = `<span class="prd-wait" role="status">Loading…</span>`;
  const na = `<span class="prd-na">Unavailable</span>`;
  const K = (label, value, sub, key) => prdKpi(label, value, sub, HL_INFO[key]);
  const st = (res) => (res.status === "idle" || res.status === "loading" ? wait : na);
  let cells = [];
  if (v === "coverage") {
    const r = SX.res.cov, d = r.status === "ok" && r.data.coverage !== "NO_MAPPED_DATA" ? r.data : null;
    if (!d) cells = [K("Data through", st(r), "", "through"), K("Latest raw voucher day", st(r), "", "rawday"), K("Observed dates", st(r), "", "observed"), K("Flagged days", st(r), "", "flagged")];
    else {
      const cal = coverageCalendar(d.days);
      const later = d.latest_raw_date && d.latest_mapped_date && String(d.latest_raw_date) > String(d.latest_mapped_date);
      cells = [K("Data through", d.latest_mapped_date ? escapeHtml(formatDateIN(d.latest_mapped_date)) : "Not reported", "latest mapped day", "through"),
        K("Latest raw voucher day", d.latest_raw_date ? escapeHtml(formatDateIN(d.latest_raw_date)) : "Not reported", later ? "later than the latest mapped day" : "", "rawday"),
        K("Observed dates", `${escapeHtml(orWord(d.observed_raw_dates, formatIntegerIN, "Not reported"))} raw · ${escapeHtml(orWord(d.observed_mapped_dates, formatIntegerIN, "Not reported"))} mapped`, "dates with rows, not added", "observed"),
        K("Flagged days", `<button type="button" class="exc-linkfig" data-hl-filter="flagged" aria-label="Show the ${cal.counts.flagged} flagged days">${escapeHtml(formatIntegerIN(cal.counts.flagged))}</button>`, `of ${escapeHtml(formatIntegerIN(cal.counts.returned))} returned days`, "flagged")];
    }
  } else if (v === "refresh") {
    const r = SX.res.refresh;
    if (r.status !== "ok") cells = [K("Refresh job", st(r), "", "job"), K("Last finished", st(r), "", "finished"), K("Latest monthly aggregate", st(r), "", "month"), K("Daily minus monthly", st(r), "", "diff")];
    else {
      const d = r.data, job = refreshJobModel(d);
      const unavailable = job.state === "unavailable" || job.state === "missing";
      const fin = unavailable ? "Unavailable" : job.finishedAt ? fmtWhen(job.finishedAt) : job.status === "running" ? "Still running" : "Unavailable";
      cells = [K("Refresh job", escapeHtml(unavailable ? "Status unavailable" : job.label), job.active === false ? "schedule inactive" : job.active === true ? "schedule active" : "schedule not reported", "job"),
        K("Last finished", escapeHtml(fin), job.startedAt ? `started ${escapeHtml(fmtWhen(job.startedAt))}` : "", "finished"),
        K("Latest monthly aggregate", escapeHtml(d.monthly_latest_month ? formatDateIN(d.monthly_latest_month) : "Unavailable"), d.daily_last_date_in_month ? `last daily date in it ${escapeHtml(formatDateIN(d.daily_last_date_in_month))}` : "", "month"),
        K("Daily minus monthly", hasValue(d.amount_difference) ? `<span class="${Number(d.amount_difference) < 0 ? "exc-neg" : ""}">${escapeHtml(signedDelta(d.amount_difference))}</span>` : "Not available", "reported amounts, same month", "diff")];
    }
  } else if (v === "attribution") {
    const r = SX.res.attr;
    const m = r.status === "ok" && r.data.coverage !== "NO_MAPPED_DATA" ? reconciliationModel(periodOf(r.data, "CURRENT")) : null;
    if (!m) cells = HL_RATIO_ORDER.map((k) => prdKpi(HL_RATIO_SHORT[k], r.status === "ok" ? na : st(r), "", { note: COVERAGE_PCT_LABELS[k], detail: "Server coverage figure for the period and scope shown. Undefined means no denominator, which is not zero or complete." }));
    else cells = HL_RATIO_ORDER.map((k) => { const x = m.ratios.find((q) => q.key === k); const bar = x.pct === null ? "" : `<span class="exc-mini" role="img" aria-label="${escapeHtml(`${x.label}: ${formatNumberIN(x.pct)} percent`)}"><i style="width:${Math.max(0, Math.min(100, x.pct))}%"></i></span>`; return prdKpi(HL_RATIO_SHORT[k], x.pct === null ? "Undefined" : escapeHtml(`${formatNumberIN(x.pct)}%`), `${x.pct === null ? "no denominator" : x.abs !== null ? `${escapeHtml(formatCurrencyINR(x.abs))} absolute` : ""}${bar}`, { note: x.label, detail: "Server coverage figure for the period and scope shown, using the current valid active KYC. Undefined means no denominator, which is not zero or complete." }); });
  } else {
    const r = SX.res.fac;
    const m = r.status === "ok" ? facilityModel(r.data) : null;
    const f = m && m.state === "ok" ? m.facility : null;
    if (!f) cells = [K("Facility rows", r.status === "ok" ? na : st(r), "", "facRows"), K("Facility billed value", r.status === "ok" ? na : st(r), "", "facValue"), K("Unresolved godown rows", r.status === "ok" ? na : st(r), "", "facGodown"), K("Needs classification review", r.status === "ok" ? na : st(r), "", "facReview")];
    else {
      const n = (x) => orWord(x, formatIntegerIN, "Unavailable");
      cells = [K("Facility rows", escapeHtml(n(f.recorded)), "every voucher row", "facRows"), K("Facility billed value", escapeHtml(money(f.billed, "Unavailable")), f.missing > 0 ? `${escapeHtml(formatIntegerIN(f.missing))} rows missing an amount` : "no missing amounts", "facValue"),
        K("Unresolved godown rows", escapeHtml(n(f.unresolvedGodown)), "independent diagnostic", "facGodown"), K("Needs classification review", m.reviewRowCount === null ? "Unavailable" : escapeHtml(formatIntegerIN(m.reviewRowCount)), m.review.length ? m.review.map((x) => `${escapeHtml(x.label)}: ${escapeHtml(n(x.recorded))}`).join(" · ") : "none in these scopes", "facReview")];
    }
  }
  return `<section class="sd-panel sd-sum prd-kpis exc-kpis hl-kpis" role="group" aria-label="${escapeHtml(hlViewLabel())} figures"><div class="sd-sum-body">${cells.join("")}</div></section>`;
}

// ---- head: the one visual and the controls of the open view ---------------------------------------------------------------------------------------------
function hlHeadHtml() {
  const v = hlView();
  if (v === "coverage") return hlCoverageHead();
  if (v === "refresh") return hlRefreshHead();
  if (v === "attribution") return hlAttributionHead();
  return hlFacilityHead();
}
const HL_KIND_LABEL = { recorded: "No difference reported", missing: "Missing amounts", mismatch: "Counts differ", nomapped: "No mapped rows", noraw: "No raw rows" };
function hlCoverageHead() {
  const r = SX.res.cov;
  if (r.status !== "ok" || r.data.coverage === "NO_MAPPED_DATA") return "";
  const cal = coverageCalendar(r.data.days);
  if (!cal.cells.length) return "";
  const mon = (iso) => ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(iso.slice(5, 7)) - 1];
  const kind = SX.health.kind;
  const hit = (d) => !kind || (kind === "flagged" ? d.flagged : d.kind === kind);
  let prevMonth = "";
  const cells = cal.cells.map((c) => {
    const m = c.date.slice(0, 7);
    const sep = m !== prevMonth ? `<li class="hl-mon" aria-hidden="true">${mon(c.date)}</li>` : "";
    prevMonth = m;
    const dn = Number(c.date.slice(8));
    if (c.type === "gap") return `${sep}<li><span class="hl-day is-gap${kind ? " is-dim" : ""}" role="img" aria-label="${escapeHtml(`${formatDateIN(c.date)}: no observation returned`)}" title="${escapeHtml(`${formatDateIN(c.date)}: no observation returned (not zero, not success)`)}"><b>${dn}</b></span></li>`;
    const d = c.day;
    const t = `${formatDateIN(c.date)}: ${covText(d.state)}`;
    return `${sep}<li><button type="button" class="hl-day ${d.flag || "plain"}${hit(d) ? "" : " is-dim"}" data-hl-day="${escapeHtml(c.date)}" aria-label="${escapeHtml(t)}" title="${escapeHtml(t)}" aria-haspopup="dialog"><b>${dn}</b></button></li>`;
  }).join("");
  return `<section class="hl-calbox" aria-label="Returned days" title="Counts are for the returned days only. No difference reported is not completeness."><ol class="hl-cal${kind ? " is-filtered" : ""}">${cells}</ol><span class="hl-scope">Hatched: no observation · returned days only</span></section>`;
}
function hlRefreshHead() {
  const r = SX.res.refresh;
  if (r.status !== "ok") return "";
  const d = r.data, job = refreshJobModel(d), chron = refreshChronology(d);
  const chips = refreshStateChips(job).map((c) => `<span class="exc-chip hl-state hl-${c.tone}"><i class="hl-sw ${c.tone}" aria-hidden="true"></i>${escapeHtml(c.label)}</span>`).join("");
  const rows = chron.events.map((e) => `<li class="hl-ev"><span class="hl-ev-l">${escapeHtml(e.label)}</span><span class="hl-track" aria-hidden="true"><i style="left:${e.pct.toFixed(1)}%"></i></span><span class="hl-ev-t">${escapeHtml(formatDateTimeIN(e.at))}</span></li>`).join("");
  const missing = chron.unavailable.map((e) => `<li class="hl-ev is-na"><span class="hl-ev-l">${escapeHtml(e.label)}</span><span class="hl-track" aria-hidden="true"></span><span class="hl-ev-t">Unavailable</span></li>`).join("");
  const mo = hasValue(d.monthly_reported_amount) ? Number(d.monthly_reported_amount) : null, da = hasValue(d.daily_reported_amount) ? Number(d.daily_reported_amount) : null;
  const max = Math.max(0, mo ?? 0, da ?? 0);
  const bar = (label, v) => `<div class="hl-amt"><span>${escapeHtml(label)}</span><span class="hl-amt-b" aria-hidden="true">${v !== null && v >= 0 && max > 0 ? `<i style="width:${Math.max(2, (v / max) * 100)}%"></i>` : ""}</span><b>${escapeHtml(money(v, "Not available"))}</b></div>`;
  const diff = hasValue(d.amount_difference) ? Number(d.amount_difference) : null;
  return `<div class="hl-pair"><section class="hl-card" aria-label="Load chronology"><h4 class="hl-h">Load chronology <span>order of the recorded timestamps</span></h4><div class="hl-chips">${chips}</div><ol class="hl-chron">${rows}${missing}</ol></section>
    <section class="hl-card" aria-label="Reported amounts"><h4 class="hl-h">Reported amounts <span>same month scope</span></h4>${bar("Monthly", mo)}${bar("Daily", da)}<p class="hl-diff">Daily minus monthly <b class="${diff !== null && diff < 0 ? "exc-neg" : ""}">${diff === null ? "Not available" : escapeHtml(signedDelta(diff))}</b></p></section></div>`;
}
function hlAttributionHead() {
  const r = SX.res.attr;
  if (r.status !== "ok" || r.data.coverage === "NO_MAPPED_DATA") return "";
  const cur = periodOf(r.data, "CURRENT");
  const m = reconciliationModel(cur);
  if (!m) return "";
  const rows = (Array.isArray(r.data.rows) ? r.data.rows : []).filter((x) => x && x.current && Number(x.current.absolute_sales_value) > 0);
  const kindOf = (k) => (k === "CLASSIFIED" ? "ok" : ATTRIBUTION_KIND[k] || "other");
  const stack = rows.length ? `<div class="exc-stack" role="img" aria-label="Sales by attribution status, absolute value">${rows.map((x) => `<i data-kind="${kindOf(x.key)}" style="flex:${Number(x.current.absolute_sales_value)}" title="${escapeHtml(`${ATTRIBUTION_STATUS_LABELS[x.key] || x.label || x.key}: ${signedMoney(x.current.absolute_sales_value)}`)}"></i>`).join("")}</div><div class="exc-legend">${[...new Set(rows.map((x) => kindOf(x.key)))].map((k) => `<span class="exc-key" data-kind="${k}"><i aria-hidden="true"></i>${escapeHtml(k === "ok" ? "Classified" : ATTRIBUTION_KIND_LABELS[k])}</span>`).join("")}</div>` : "";
  return `${stack}${hlReconLine(m)}`;
}
const hlResCard = (x) => {
  const txt = x.state === "reconciled" ? "Residual 0" : x.state === "unknown" ? "Unknown, not zero" : `Residual ${x.key.includes("packages") ? formatNumberIN(x.value) : formatCurrencyINR(x.value)}`;
  const note = x.state === "reconciled" ? "reconciled for this measure and scope" : x.state === "unknown" ? "cannot be reconciled" : "does not reconcile";
  return `<div class="hl-res hl-${x.state}"><span>${escapeHtml(x.label)}</span><b>${escapeHtml(txt)}</b><small>${escapeHtml(note)}</small></div>`;
};
// Reconciliation in one line: all measures at zero says so (for those measures only); anything else is named in place.
function hlReconLine(m) {
  const bad = m.residuals.filter((x) => x.state !== "reconciled");
  const n = m.residuals.length;
  const inline = bad.map((x) => `<span class="exc-chip is-warn">${escapeHtml(x.label)}: ${escapeHtml(x.state === "unknown" ? "unknown, not zero" : `residual ${x.key.includes("packages") ? formatNumberIN(x.value) : formatCurrencyINR(x.value)}`)}</span>`).join("");
  return `<div class="hl-recon${bad.length ? " is-open" : ""}" role="group" aria-label="Reconciliation against the authoritative sales rows"><span class="hl-recon-t"><b>Reconciliation</b> ${bad.length ? `${bad.length} of ${n} measures need attention` : `residual 0 on all ${n} measures, for those measures only`}</span>${inline}<button type="button" class="mis-retry-btn" data-hl-panel="recon" aria-haspopup="dialog">All measures</button></div>`;
}
function hlFacilityHead() {
  const r = SX.res.fac;
  if (r.status !== "ok") return "";
  const m = facilityModel(r.data);
  const seg = facilitySegments(m);
  if (!seg) return "";
  return `<div class="exc-seg hl-fseg" role="img" aria-label="Voucher rows by classification scope">${seg.rows.map((x) => `<i data-k="${escapeHtml(x.key)}" style="flex:${x.value}" title="${escapeHtml(`${x.label}: ${formatIntegerIN(x.value)} rows`)}"></i>`).join("")}</div>
    <div class="exc-legend">${seg.rows.map((x) => `<span class="exc-key" data-k="${escapeHtml(x.key)}"><i aria-hidden="true"></i>${escapeHtml(x.label)} ${escapeHtml(formatIntegerIN(x.value))}</span>`).join("")}</div>`;
}

// ---- body: the register or detail of the open view ----------------------------------------------------------------------------------------------------------
function hlBodyHtml() {
  const v = hlView();
  if (v === "coverage") return `<div id="salesCov">${hlCoverageBody()}</div>`;
  if (v === "refresh") return `<div id="salesRefresh">${hlRefreshBody()}</div>`;
  if (v === "attribution") return `<div id="salesAttr">${hlAttributionBody()}</div>`;
  return `<div id="salesFac">${hlFacilityBody()}</div>`;
}
function hlCoverageBody() {
  const res = SX.res.cov;
  const wait = sxState(res, "Data coverage", "cov");
  if (wait) return wait;
  const d = res.data;
  if (d.coverage === "NO_MAPPED_DATA") return `<div class="ei-state ei-state-unavailable" role="status">No mapped sales data is available.</div>`;
  const all = Array.isArray(d.days) ? d.days : [];
  const days = coverageFilter(all, { kind: SX.health.kind, search: SX.health.search });
  HL_DAYS = days;
  if (!all.length) return `<div class="ei-state ei-state-unavailable" role="status">The server returned no daily rows.</div>`;
  if (!days.length) return `<div class="ei-state ei-state-unavailable" role="status">No returned day matches the filter${SX.health.search ? ` "${escapeHtml(SX.health.search)}"` : ""}.</div>`;
  const body = days.map((r, i) => `<tr class="prd-row" data-hl-row="${i}" tabindex="0" aria-haspopup="dialog">
      <td><span class="exc-name">${escapeHtml(formatDateIN(r.transaction_date))}</span></td>
      <td class="num">${escapeHtml(orWord(r.raw_rows, formatIntegerIN, "None"))}</td><td class="num">${escapeHtml(orWord(r.mapped_rows, formatIntegerIN, "None"))}</td>
      <td class="num ei-opt">${escapeHtml(orWord(r.distinct_source_keys, formatIntegerIN, "None"))}</td><td class="num">${escapeHtml(orWord(r.missing_amount_rows, formatIntegerIN, "None"))}</td>
      <td class="ei-opt">${escapeHtml(r.latest_job_status || "No job recorded")}</td><td class="ei-opt">${escapeHtml(r.latest_job_finished_at ? formatDateTimeIN(r.latest_job_finished_at) : "-")}</td>
      <td><span class="hl-chip ${r.flag || "plain"}"><i aria-hidden="true"></i>${escapeHtml(covText(r.state))}</span></td></tr>`).join("");
  return `<div class="ei-table-wrap"><table class="ei-table ei-detail-table" aria-label="Daily coverage"><thead><tr>${thx("Date")}${thx("Raw rows", { num: true })}${thx("Mapped rows", { num: true })}${thx("Source keys", { num: true, opt: true })}${thx("Missing amounts", { num: true })}${thx("Last ETL job", { opt: true })}${thx("Job finished", { opt: true })}${thx("State")}</tr></thead><tbody>${body}</tbody></table></div>
    <p id="salesExportStatus" class="ei-note" role="status">Export covers ${days.length !== all.length ? `the ${formatIntegerIN(days.length)} filtered days of ${formatIntegerIN(all.length)} returned` : `all ${formatIntegerIN(all.length)} returned days`}.</p>`;
}
const hlRow = (k, v, cls = "") => `<div class="ei-dl-row"><dt>${escapeHtml(k)}</dt><dd${cls ? ` class="${cls}"` : ""}>${escapeHtml(v)}</dd></div>`;
function hlRefreshBody() {
  const res = SX.res.refresh;
  const wait = sxState(res, "Source refresh status", "refresh");
  if (wait) return wait;
  const d = res.data;
  const job = refreshJobModel(d);
  const fr = refreshFreshnessModel(d);
  const order = { daily_newer: "Daily source was loaded after the monthly aggregate", monthly_newer: "Monthly aggregate was loaded after the latest daily source", same: "Daily and monthly sources were loaded at the same time", unknown: "Load order cannot be determined" }[fr.order];
  const jobBlock = job.state === "unavailable" || job.state === "missing"
    ? `<dl class="ei-dl">${hlRow("Refresh job", "Status unavailable. No success is inferred.")}</dl>`
    : `<dl class="ei-dl">${hlRow("Monthly refresh job", job.label, `ei-job-${job.tone}`)}${job.active === false ? hlRow("Schedule", "Job is not active") : ""}${hlRow("Last started", fmtWhen(job.startedAt))}${hlRow("Last finished", job.finishedAt ? fmtWhen(job.finishedAt) : job.status === "running" ? "Still running" : "Unavailable")}</dl>`;
  return `<div class="hl-detail"><section aria-label="Refresh job">${jobBlock}</section>
    <section aria-label="Daily and monthly freshness"><dl class="ei-dl">${hlRow("Latest monthly aggregate month", d.monthly_latest_month ? formatDateIN(d.monthly_latest_month) : "Unavailable")}${hlRow("Monthly source last loaded", fmtWhen(d.monthly_source_max_inserted_at))}${hlRow("Daily source last loaded", fmtWhen(d.daily_source_max_inserted_at))}${hlRow("Load order", order)}${hlRow("Last daily date in that month", d.daily_last_date_in_month ? formatDateIN(d.daily_last_date_in_month) : "Unavailable")}${hlRow("Monthly reported amount", money(d.monthly_reported_amount))}${hlRow("Daily reported amount", money(d.daily_reported_amount))}${hlRow("Difference (daily minus monthly)", money(d.amount_difference, "Not available"))}</dl></section></div>
`;
}
function hlAttributionBody() {
  const res = SX.res.attr;
  const wait = sxState(res, "Attribution coverage", "attr");
  if (wait) return wait;
  const d = res.data;
  if (d.coverage === "NO_MAPPED_DATA") return `<div class="ei-state ei-state-unavailable" role="status">No mapped sales data is available.</div>`;
  const cur = periodOf(d, "CURRENT");
  if (!cur) return `<div class="ei-state ei-state-unavailable" role="status">The server returned no attribution figures for this period.</div>`;
  const st = cur.scope_statuses && typeof cur.scope_statuses === "object" ? cur.scope_statuses : {};
  const keys = [...ATTRIBUTION_STATUS_ORDER.filter((k) => st[k]), ...Object.keys(st).filter((k) => !ATTRIBUTION_STATUS_ORDER.includes(k))];
  const absOf = (k) => { const x = (Array.isArray(d.rows) ? d.rows : []).find((q) => q && q.key === k); return x && x.current ? x.current.absolute_sales_value : null; };
  HL_PARTS = keys.map((k) => ({ key: k, m: st[k] || {}, abs: absOf(k) }));
  if (!keys.length) return `<div class="ei-state ei-state-unavailable" role="status">No attribution partitions were returned.</div>`;
  const body = HL_PARTS.map((x, i) => `<tr class="prd-row" data-hl-row="${i}" tabindex="0" aria-haspopup="dialog"><td><span class="exc-name">${escapeHtml(ATTRIBUTION_STATUS_LABELS[x.key] || x.key.replace(/_/g, " ").toLowerCase())}</span></td><td class="num">${escapeHtml(signedMoney(x.m.sales_value))}</td><td class="num ei-opt">${escapeHtml(signedMoney(x.abs))}</td><td class="num">${escapeHtml(orWord(x.m.customer_entries, formatIntegerIN, "Not recorded"))}</td><td class="num ei-opt">${escapeHtml(orWord(x.m.mapped_customers, formatIntegerIN, "Not recorded"))}</td><td class="num ei-opt">${escapeHtml(qty(x.m.billed_packages, "Not recorded"))}</td></tr>`).join("");
  return `<div class="ei-table-wrap"><table class="ei-table ei-detail-table" aria-label="Attribution partitions"><thead><tr>${thx("Partition")}${thx("Sales value", { num: true })}${thx("Absolute sales value", { num: true, opt: true })}${thx("Customer entries", { num: true })}${thx("Mapped customers", { num: true, opt: true })}${thx("Billed packages", { num: true, opt: true })}</tr></thead><tbody>${body}</tbody></table></div>
    <p class="ei-note">${escapeHtml(periodSpan(cur))} · current valid active KYC. Customer counts are per partition and are not added. A partition that is not listed has no entries.</p>`;
}
function hlFacilityBody() {
  const res = SX.res.fac;
  const wait = sxState(res, "Facility sales classification", "fac");
  if (wait) return wait;
  const m = facilityModel(res.data);
  if (m.state === "no-data") return `<div class="ei-state ei-state-unavailable" role="status">No raw sales vouchers are available, so no facility classification is shown.</div>`;
  if (m.state !== "ok") return `<div class="ei-state error" role="alert">The server returned an unrecognised facility response. Nothing is estimated in its place.</div>`;
  HL_FAC = m.rows;
  const n = (v) => orWord(v, formatIntegerIN, "Unavailable");
  const fbar = facilityBars(m);
  const pctOf = (r) => fbar?.rows[m.rows.indexOf(r)]?.pct ?? null;
  const body = m.rows.map((r, i) => `<tr class="prd-row${r.review ? " ei-review-row" : ""}" data-hl-row="${i}" tabindex="0" aria-haspopup="dialog"><td><span class="exc-name">${escapeHtml(r.label)}</span>${r.inProductAnalytics ? `<div class="ei-cell-sub">Counted in product analytics when the godown is also resolved</div>` : ""}${r.review ? `<div class="ei-cell-sub">Needs classification review</div>` : ""}</td>
      <td class="num">${escapeHtml(n(r.recorded))}</td><td class="num ei-opt">${escapeHtml(n(r.missing))}</td><td class="num">${escapeHtml(money(r.billed, r.missing > 0 ? "Unavailable (amounts missing)" : "Unavailable"))}${dbar(pctOf(r), "Billed value, size against the other scopes")}</td>
      <td class="num ei-opt ei-reported">${escapeHtml(money(r.reported, "None"))}</td><td class="num ei-opt">${escapeHtml(n(r.unresolvedGodown))}</td></tr>`).join("");
  return `<div class="ei-table-wrap"><table class="ei-table ei-detail-table" aria-label="Facility sales by classification scope"><thead><tr>${thx("Scope")}${thx("Rows", { num: true })}${thx("Missing amounts", { num: true, opt: true })}${thx("Billed value", { num: true })}${thx("Source-reported amount", { num: true, opt: true })}${thx("Unresolved godown rows", { num: true, opt: true })}</tr></thead><tbody>${body || `<tr><td colspan="6">The server returned no scope rows.</td></tr>`}</tbody></table></div>
    <p class="ei-note">${escapeHtml(formatDateIN(m.startDate))} to anchor ${escapeHtml(formatDateIN(m.anchor))} · latest raw voucher day ${escapeHtml(formatDateIN(m.latestRawDate))} · each voucher row is classified once; facility rows and eligible product sales have different scopes and are not compared</p>`;
}

// ---- row dialogs, basis and actions ------------------------------------------------------------------------------------------------------------------------------
function hlOpenRow(tr) {
  const i = Number(tr.getAttribute("data-hl-row"));
  const v = hlView();
  if (v === "coverage") return hlOpenDay(HL_DAYS[i], tr);
  if (v === "attribution") {
    const x = HL_PARTS[i]; if (!x) return;
    const kind = ATTRIBUTION_KIND[x.key] || "other";
    const html = `<p class="prd-kicker">${escapeHtml(x.key === "CLASSIFIED" ? "Classified" : ATTRIBUTION_KIND_LABELS[kind])}</p><p class="ei-note">${escapeHtml(x.key === "CLASSIFIED" ? "These sales are classified by the current valid active KYC." : EXC_KIND_HELP[kind])}</p><ul class="hx-basis-list">${excLi("Sales value (signed)", signedMoney(x.m.sales_value))}${excLi("Absolute sales value", signedMoney(x.abs))}${excLi("Customer entries", hasValue(x.m.customer_entries) ? formatIntegerIN(x.m.customer_entries) : "Not recorded")}${excLi("Mapped customers", hasValue(x.m.mapped_customers) ? formatIntegerIN(x.m.mapped_customers) : "Not recorded")}${excLi("Billed packages", qty(x.m.billed_packages, "Not recorded"))}${excLi("Analytical rows", hasValue(x.m.analytical_rows) ? formatIntegerIN(x.m.analytical_rows) : "Not recorded")}</ul><p class="ei-note">Customer counts belong to this partition only and are not added across partitions.</p>${x.key !== "CLASSIFIED" ? `<p class="prd-kicker">Investigate</p><div class="prd-gos"><a class="prd-go" href="#sales/exceptions?review=attribution"><span class="prd-go-i" aria-hidden="true">${GLYPH("alert-triangle", 18)}</span><span class="prd-go-t"><b>Exceptions</b><small>Unresolved partitions and where to act</small></span><span class="prd-go-c" aria-hidden="true">&rsaquo;</span></a></div>` : ""}`;
    openPanelDialog({ title: ATTRIBUTION_STATUS_LABELS[x.key] || x.key, trigger: tr, hostHtml: html });
    return;
  }
  const r = HL_FAC[i]; if (!r) return;
  const n = (x) => orWord(x, formatIntegerIN, "Unavailable");
  const html = `<ul class="hx-basis-list">${excLi("Voucher rows", n(r.recorded))}${excLi("Rows missing an amount", n(r.missing))}${excLi("Billed value", money(r.billed, r.missing > 0 ? "Unavailable (amounts missing)" : "Unavailable"))}${excLi("Source-reported amount", money(r.reported, "None"))}${excLi("Rows with unresolved godown", n(r.unresolvedGodown))}</ul>
    <p class="ei-note">${r.review ? "This scope needs classification review; it is not a product-analytics figure. " : r.inProductAnalytics ? "Counted in product analytics when the godown is also resolved. " : ""}Unresolved godown is an independent diagnostic that can overlap this scope. Amounts are rupees; row counts are not.</p>`;
  openPanelDialog({ title: r.label, trigger: tr, hostHtml: html });
}
function hlOpenDay(r, trigger) {
  if (!r) return;
  const n = (x) => orWord(x, formatIntegerIN, "None recorded");
  const meaning = { mismatch: "Raw and mapped row counts differ for this day, as the server reports. The difference is shown, not explained.", nomapped: "Raw rows exist but none are mapped for this day.", missing: "Some rows on this day have no amount.", noraw: "No raw rows were found for this day. That is not a verified zero.", recorded: "The server reports no difference for this day. That does not show the day is complete." }[r.kind];
  const html = `<p class="prd-kicker">${escapeHtml(covText(r.state))}</p><p class="ei-note">${escapeHtml(meaning)}</p><ul class="hx-basis-list">${excLi("Raw rows", n(r.raw_rows))}${excLi("Mapped rows", n(r.mapped_rows))}${excLi("Raw minus mapped rows", r.rawMinusMapped === null ? "Not available" : formatIntegerIN(r.rawMinusMapped))}${excLi("Distinct source keys", n(r.distinct_source_keys))}${excLi("Rows missing an amount", n(r.missing_amount_rows))}${excLi("Last ETL job", r.latest_job_status || "No job recorded")}${excLi("Job finished", r.latest_job_finished_at ? formatDateTimeIN(r.latest_job_finished_at) : "Not recorded")}</ul>`;
  openPanelDialog({ title: formatDateIN(r.transaction_date), trigger, hostHtml: html });
}
function hlBasisHtml() {
  const defs = [
    "Data Health reports what the server recorded about source coverage, freshness, attribution and facility classification. It does not score or certify the data: no overall health or completeness is claimed.",
    "A day with no reported difference is not complete, and matching raw and mapped counts do not prove the source is complete. A date with no row is a missing observation, never zero.",
    "A succeeded refresh job shows that a run finished, not that amounts are correct. Operational timestamps (loads, job runs) are independent of the as-of date; an older monthly aggregate is not by itself a defect because the daily source covers the current month.",
    "Attribution coverage and reconciliation use the current valid active KYC; KYC edits can move historical sales between partitions. An exactly-zero residual means that measure reconciled for that scope only; unknown is not zero.",
    "Facility rows are every voucher row, each classified once. Eligible product sales need a resolved SKU and godown, so the two totals have different scopes and no gap between them is derived. Unresolved godown rows overlap the classification scopes and are not added to them.",
    ...BASIS.health,
  ];
  return `<ul class="hx-basis-list">${defs.map((l) => `<li><span>${escapeHtml(l)}</span></li>`).join("")}</ul>`;
}
function hlOpenPanel(kind, trigger) {
  if (kind === "scope") {
    const r = SX.res.attr;
    openPanelDialog({ title: "Scope and customer entries", trigger, wide: true, hostHtml: r.status === "ok" ? attributionHtml(periodOf(r.data, "CURRENT")) : `<p class="ei-note">Not available.</p>` });
  } else if (kind === "recon") {
    const r = SX.res.attr;
    const m = r.status === "ok" ? reconciliationModel(periodOf(r.data, "CURRENT")) : null;
    openPanelDialog({ title: "Reconciliation", trigger, hostHtml: m ? `<p class="ei-note">Each measure is compared with the authoritative sales rows for this period and scope. Residual 0 means that measure reconciled; unknown is not zero.</p><div class="hl-resgrid">${m.residuals.map(hlResCard).join("")}</div>` : `<p class="ei-note">Not available.</p>` });
  } else openPanelDialog({ title: "Basis and limits", trigger, wide: true, hostHtml: hlBasisHtml() });
}
function hlAction(t) {
  const vw = t.closest("[data-hl-view]");
  if (vw) { hlSetView(vw.getAttribute("data-hl-view"), { focus: !!vw.closest("#hlTabs") }); return true; }
  const pn = t.closest("[data-hl-panel]");
  if (pn) { hlOpenPanel(pn.getAttribute("data-hl-panel"), pn); return true; }
  const fl = t.closest("[data-hl-filter]");
  if (fl) { SX.health.kind = fl.getAttribute("data-hl-filter"); renderSalesFilters(); renderSalesScope(); renderHealth("cov"); return true; }
  const dy = t.closest("[data-hl-day]");
  if (dy) { const iso = dy.getAttribute("data-hl-day"); const r = coverageFilter(SX.res.cov.data?.days || []).find((x) => x.date === iso); hlOpenDay(r, dy); return true; }
  const rw = t.closest("tr[data-hl-row]");
  if (rw && !t.closest("a, button, input, select")) { hlOpenRow(rw); return true; }
  return false;
}
function hlKeys(ev) {
  const row = ev.target.closest?.("tr[data-hl-row]");
  if (row && (ev.key === "Enter" || ev.key === " ") && ev.target === row) { ev.preventDefault(); hlOpenRow(row); return true; }
  const tab = ev.target.closest?.("#hlTabs [data-hl-view]");
  if (tab && ["ArrowLeft", "ArrowRight", "Home", "End"].includes(ev.key)) {
    const tabs = [...$("hlTabs").querySelectorAll("[data-hl-view]")];
    const i = tabs.indexOf(tab);
    const n = ev.key === "Home" ? 0 : ev.key === "End" ? tabs.length - 1 : (i + (ev.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    ev.preventDefault();
    hlSetView(tabs[n].getAttribute("data-hl-view"), { focus: true });
    return true;
  }
  return false;
}
// ---- coverage export: all returned days (the original behaviour) or, when a filter or search is on, the filtered rows with the scope disclosed ----
function hlCoverageCols() {
  return [
    { label: "Date", get: (r) => r.transaction_date }, { label: "Raw rows", get: (r) => r.raw_rows }, { label: "Mapped rows", get: (r) => r.mapped_rows }, { label: "Source keys", get: (r) => r.distinct_source_keys },
    { label: "Missing amounts", get: (r) => r.missing_amount_rows }, { label: "Last ETL job", get: (r) => r.latest_job_status || "No job recorded" }, { label: "Job finished", get: (r) => r.latest_job_finished_at || "" }, { label: "State", get: (r) => covText(r.state) },
  ];
}
function exportCoverage() {
  const d = SX.res.cov.data;
  const all = Array.isArray(d?.days) ? d.days : [];
  if (SX.res.cov.status !== "ok" || !all.length) return;
  const filtered = !!(SX.health.kind || SX.health.search);
  const rows = filtered ? coverageFilter(all, { kind: SX.health.kind, search: SX.health.search }) : all;
  const say = (t) => { const el = $("salesExportStatus"); if (el) el.textContent = t; };
  if (!rows.length) { say("No returned day matches the filter, so no file was produced."); return; }
  const f = [SX.anchor ? `As of ${SX.anchor}` : ""];
  if (filtered) { if (SX.health.kind) f.push(`Show: ${(COVERAGE_FILTERS.find((o) => o.value === SX.health.kind) || {}).label}`); if (SX.health.search) f.push(`Search: ${SX.health.search}`); }
  const scope = exportLoadedScopeLine({ title: filtered ? "sales daily coverage (filtered)" : "sales daily coverage", rowsLoaded: rows.length, total: all.length, anchor: d.latest_mapped_date, filters: f.filter(Boolean), note: `${filtered ? `FILTERED: ${rows.length} of the ${all.length} returned days, newest first; ` : "all returned days; "}state is as reported by the server; not a completeness certificate` });
  downloadCsv(filtered ? "executive-intelligence-sales-coverage-filtered-rows.csv" : "executive-intelligence-sales-coverage-loaded-rows.csv", buildPageCsv(hlCoverageCols(), rows, scope));
  say(`Exported ${formatIntegerIN(rows.length)} of ${formatIntegerIN(all.length)} returned days${filtered ? " (filtered)" : ""}.`);

}

// ---- History line chart (R8) -----------------------------------------------------------------------------------------------------------
// Built in JS at the container's pixel width so type and strokes never scale with a viewBox. Monetary axis with round ticks; no area fill;
// the baseline is disclosed when it is not zero; partial months are hollow and dashed; a month without a value is a gap marked "x", never zero.
const LC = { seq: 0, reg: new Map(), ro: null, timer: 0 };
function salesLineChartHtml(trend, { label, asOf, area = false, hideStats = false }) {
  const id = `lc${++LC.seq}`;
  LC.reg.set(id, { trend, area });
  const model = lineChartModel(trend);
  const valued = trend.months.filter((m) => m.state === "ok");
  const complete = valued.filter((m) => !m.partial);
  const partial = valued.find((m) => m.partial);
  const latest = complete[complete.length - 1] || null;
  const peak = complete.reduce((a, m) => (a === null || m.value > a.value ? m : a), null);
  const low = complete.reduce((a, m) => (a === null || m.value < a.value ? m : a), null);
  const stat = (k, m) => (m ? `<li><span>${k} · ${escapeHtml(monthName(m.key))}</span><b>${escapeHtml(formatCurrencyINR(m.value))}</b></li>` : "");
  const values = trend.months.map((m) => `<li>${escapeHtml(monthName(m.key))}${m.partial ? " (partial month, to the anchor date)" : ""}: ${escapeHtml(m.state === "ok" ? formatCurrencyINR(m.value) : m.state === "unavailable" ? `Unavailable${m.reported !== null ? `; source-reported ${formatCurrencyINR(m.reported)}` : ""}` : "No sales recorded for selected period")}</li>`).join("");
  const gaps = model ? model.gaps : 0;
  const summary = `${monthName(trend.months[0].key)} to ${monthName(trend.months[trend.months.length - 1].key)}${gaps ? ` · ${gaps} month(s) without a value (gaps, not zero)` : ""}${model?.single ? " · one month has a value" : ""}`;
  return `<figure class="ei-chart ei-lc">${chartHead(label, asOf)}
    <div class="ei-lc-plot" data-lc="${id}" role="group" aria-label="${escapeHtml(`${label}. ${summary}`)}"></div>
    <ul class="ei-lc-legend" aria-hidden="true"><li><i class="k-line"></i>Complete month</li><li><i class="k-part"></i>Partial month, to the anchor date</li><li><i class="k-gap">&times;</i>No value (a gap, never zero)</li></ul>
    <ul class="ei-lc-stats"${hideStats ? " hidden" : ""}><li class="ei-lc-stat-note">Complete months only</li>${stat("Latest", latest)}${stat("Peak", peak)}${stat("Lowest", low)}${partial ? `<li><span>${escapeHtml(monthName(partial.key))} to date (partial)</span><b>${escapeHtml(formatCurrencyINR(partial.value))}</b></li>` : ""}</ul>
    <p class="ei-bars-note">Chronological complete calendar months from the shared monthly aggregate; the anchor month is partial.</p>
    <p class="ei-lc-axis">${escapeHtml(summary)}${model && model.baselineNonZero ? ` · The value axis starts at ${escapeHtml(formatAxisINR(model.scale.min))}, not zero.` : ""}</p>
    <details class="ei-trend-values"><summary>Monthly values (text)</summary><ul>${values}</ul></details>
  </figure>`;
}
function paintLine(el) {
  const spec = LC.reg.get(el.getAttribute("data-lc"));
  const W = Math.floor(el.clientWidth);
  if (!spec || W < 90) return;
  const { trend, area, compact } = spec;
  const model = lineChartModel(trend, { width: W });
  if (!model) { el.innerHTML = ""; return; }
  const H = compact ? (W < 420 ? 130 : 138) : W < 420 ? 170 : W < 760 ? 200 : 230;
  const tickTxt = model.scale.ticks.map(formatAxisINR);
  const padL = Math.ceil(Math.max(...tickTxt.map((t) => t.length)) * 7.2) + 10, padR = 14, padT = 14, padB = 24;
  const pw = W - padL - padR, ph = H - padT - padB, n = trend.months.length;
  const { min, max } = model.scale;
  const x = (i) => padL + ((i + 0.5) * pw) / n;
  const y = (v) => padT + ((max - v) / (max - min)) * ph;
  const name = (m) => monthName(m.key) + (m.partial ? " (partial month, to the anchor date)" : "");
  const txt = (m) => (m.state === "ok" ? formatCurrencyINR(m.value) : m.state === "unavailable" ? "Unavailable" + (m.reported !== null ? `; source-reported ${formatCurrencyINR(m.reported)}` : "") : "No sales recorded for selected period");
  const grid = model.scale.ticks.map((t, k) => `<line class="lc-grid${t === 0 && min < 0 ? " lc-zero" : ""}" x1="${padL}" x2="${W - padR}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}"/><text class="lc-tick" x="${padL - 6}" y="${(y(t) + 4).toFixed(1)}" text-anchor="end">${escapeHtml(tickTxt[k])}</text>`).join("");
  // History keeps straight segments; the Summary chart (area flag) is the smooth, shaded variant.
  let segs;
  if (area) {
    const lcRuns = []; { let r = []; trend.months.forEach((m, i) => { if (m.state === "ok") r.push({ x: x(i), y: y(m.value), part: !!m.partial }); else { if (r.length) lcRuns.push(r); r = []; } }); if (r.length) lcRuns.push(r); }
    segs = lcRuns.filter((r) => r.length > 1).map((r) => smoothSegments(r.map((p) => [p.x, p.y])).map((c, i) => `<path class="lc-seg${r[i].part || r[i + 1].part ? " lc-seg-part" : ""}" fill="none" d="${curveD(c)}"/>`).join("")).join("");
  } else {
    segs = trend.months.slice(1).map((m, i) => {
      const a = trend.months[i];
      if (a.state !== "ok" || m.state !== "ok") return "";
      return `<line class="lc-seg${a.partial || m.partial ? " lc-seg-part" : ""}" x1="${x(i).toFixed(1)}" y1="${y(a.value).toFixed(1)}" x2="${x(i + 1).toFixed(1)}" y2="${y(m.value).toFixed(1)}"/>`;
    }).join("");
  }
  const complete = trend.months.filter((m) => m.state === "ok" && !m.partial);
  const peak = complete.reduce((a, m) => (a === null || m.value > a.value ? m : a), null);
  const marks = trend.months.map((m, i) => {
    const d = escapeHtml(`${name(m)}: ${txt(m)}`);
    if (m.state !== "ok") return `<text class="lc-gap" x="${x(i).toFixed(1)}" y="${(padT + ph - 6).toFixed(1)}" text-anchor="middle" tabindex="0" role="img" aria-label="${d}"><title>${d}</title>&times;</text>`;
    const isPeak = peak && m.key === peak.key && model.valued > 1;
    return `${isPeak ? `<circle class="lc-ring" cx="${x(i).toFixed(1)}" cy="${y(m.value).toFixed(1)}" r="7"/>` : ""}<circle class="lc-pt${m.partial ? " lc-pt-part" : ""}" cx="${x(i).toFixed(1)}" cy="${y(m.value).toFixed(1)}" r="${m.partial ? 4 : 3.5}" tabindex="0" role="img" aria-label="${d}"><title>${d}</title></circle>`;
  }).join("");
  const step = Math.max(1, Math.ceil(36 / (pw / n))); // thin by the real column width so month labels never touch
  const labels = trend.months.map((m, i) => {
    const show = i === n - 1 || (i % step === 0 && n - 1 - i >= step);
    return show ? `<text class="lc-xl" x="${x(i).toFixed(1)}" y="${H - 6}" text-anchor="middle">${escapeHtml(MONTH_SHORT[Number(m.key.slice(5, 7)) - 1])}${m.partial ? "*" : ""}</text>` : "";
  }).join("");
  // Optional soft shading under each unbroken run of valued months (a gap breaks it; a missing month is never drawn as zero).
  let shade = "", defs = "";
  if (area) {
    const gid = `lcg${el.getAttribute("data-lc")}`;
    const runs = []; let run = [];
    trend.months.forEach((m, i) => { if (m.state === "ok") run.push([x(i), y(m.value)]); else { if (run.length) runs.push(run); run = []; } });
    if (run.length) runs.push(run);
    const base = y(Math.max(min, Math.min(0, max)));
    defs = `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--mis-info, var(--mis-accent));stop-opacity:.22"/><stop offset="1" style="stop-color:var(--mis-info, var(--mis-accent));stop-opacity:0"/></linearGradient></defs>`;
    shade = runs.filter((r) => r.length > 1).map((r) => `<path class="lc-area" d="${curveAreaD(r, base)}" fill="url(#${gid})"/>`).join("");
  }
  el.innerHTML = `<svg class="lc-svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" focusable="false">${defs}${grid}${shade}${segs}${marks}${labels}</svg>`;
}
function paintLines(root) {
  LC.ro?.disconnect();
  const els = [...(root || document).querySelectorAll("[data-lc]")];
  els.forEach(paintLine);
  if (typeof ResizeObserver === "function" && els.length) {
    LC.ro = new ResizeObserver(() => { clearTimeout(LC.timer); LC.timer = setTimeout(() => document.querySelectorAll("[data-lc]").forEach(paintLine), 60); });
    els.forEach((e) => LC.ro.observe(e));
  }
}

// ---- results dispatch ----------------------------------------------------------------------------------------------------------------
const SX_RENDER = {
  cmp: ["salesSumDash", summaryDashHtml], sumh: ["salesSumDash", summaryDashHtml], sumt: ["salesSumDash", summaryDashHtml], sumrt: ["salesSumDash", summaryDashHtml], sumns: ["salesSumDash", summaryDashHtml],
  lb: ["salesSumDash", summaryDashHtml], lt: ["salesSumDash", summaryDashHtml], hist: ["salesHistResults", historyResultsHtml],
};
const SX_VIEW_OF_SLOT = { lt: "summary", sumh: "summary", sumrt: "summary", sumns: "summary", lb: "summary", rvdec: "exceptions", rvret: "exceptions", rvnos: "exceptions", pscope: "products", prow: "products", ptop: "products", pfull: "products", prowc: "products", pwb: "products", cmp: "summary", sumt: "summary", hist: "history", terr: "territory", tscope: "territory", ttop: "territory", tfull: "territory", exc: "exceptions", excs: "exceptions", attr: "health", cov: "health", refresh: "health", fac: "health" };
// The one vertical scroller of the active view: the view body where it scrolls (desktop, tablet), the tab panel on phones.
function salesScroller() {
  const b = $("salesView");
  const oy = b ? getComputedStyle(b).overflowY : "";
  if (b && (oy === "auto" || oy === "scroll")) return b;
  const reg = SX.view === "products" ? $("prdReg") : SX.view === "territory" ? $("salesTerrResults") : SX.view === "exceptions" ? $("salesExcResults") : SX.view === "health" ? $("hlPanel") : null; // Products and Territory: the register is the one scroller where the view body is pinned
  if (reg) { const ry = getComputedStyle(reg).overflowY; if (ry === "auto" || ry === "scroll") return reg; }
  return tabPanel;
}
function renderSalesResults(slot) {
  if (PRD_SLOTS.has(slot)) return renderPrd(slot);
  if (TERR_SLOTS.has(slot)) return renderTerr(slot);
  if (EXC_SLOTS.has(slot)) return renderExc(slot);
  if (HL_SLOTS.has(slot)) return renderHealth(slot);
  const r = SX_RENDER[slot];
  if (!r || SX_VIEW_OF_SLOT[slot] !== SX.view) return;
  const host = $(r[0]);
  if (!host) return;
  const sc = salesScroller();
  const top = sc?.scrollTop || 0; // appends and re-renders never jump the scroll position
  host.innerHTML = r[1](SX.res[slot]);
  applyRecordCards(host);
  paintLines(host);
  if (slot === "hist") hxEnhance(host);
  if (sc) sc.scrollTop = top;
  const wrap = host.querySelector(".ei-table-wrap");
  if (SX.more[slot] && wrap) armMore(wrap, slot, () => sxLoadMore(slot), sc); else disposeMore(slot);
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Sales Intelligence: rankings, product analysis, review indicators, trend and territory comparisons (presentation over server results).
// One cached, de-duplicated and SEQUENCED request path (sxCached) serves every analytical slot and the two embeds (Overview, Management
// Alerts): identical scoped requests are answered once, expensive complete-set requests never run concurrently, and nothing here raises the
// server timeout (a 57014 is reported with a retry). Ranking by value is server-sorted; every other metric ranks only over the complete
// ALL_FILTERED result (never a first page). The browser does not aggregate financial values or invent a denominator.
// ---------------------------------------------------------------------------------------------------------------------------------
const SXC = { map: new Map(), inflight: Object.create(null), queue: Promise.resolve() };
const SXC_TTL = 5 * 60 * 1000;
const sxKeyOf = (rpc, args) => `${rpc}|${JSON.stringify(args)}`;
function sxCached(rpc, args, { force = false } = {}) {
  const key = sxKeyOf(rpc, args);
  const hit = SXC.map.get(key);
  if (!force && hit && Date.now() - hit.at < SXC_TTL) return Promise.resolve(hit.res);
  if (!force && SXC.inflight[key]) return SXC.inflight[key];
  const run = SXC.queue.then(async () => {
    const res = await settle(supabase.rpc(rpc, args));
    if (!res.error) SXC.map.set(key, { at: Date.now(), res });
    return res;
  });
  SXC.queue = run.catch(() => {});
  const p = run.finally(() => { if (SXC.inflight[key] === p) delete SXC.inflight[key]; });
  SXC.inflight[key] = p;
  return p;
}
function sxToRes(rpc, { data, error }) {
  if (error) {
    const status = classifyApiError(error);
    if (status !== "unavailable") console.error(`[MIS] ${rpc} failed`, error);
    return { status, data: null, message: errorMessage(error) };
  }
  return data && typeof data === "object" && !Array.isArray(data) ? { status: "ok", data, message: "" } : { status: "error", data: null, message: "The server returned an unexpected response." };
}
const emptyScope = () => ({ region: "", godown: "", hier: emptyHierarchy() });
const reviewScope = () => ({ region: SX.region, godown: SX.godown, hier: SX.hier });
// The bounded canonical requests behind every review indicator (Sales Exceptions and Management Alerts use exactly these):
// decline = one complete product set (matched year-ago values); returns / no-sales = SKU totals from Exceptions; attribution = coverage.
function reviewCalls(scope, anchor) {
  const filters = territoryFilters({ sellingRegion: scope.region, sellingGodown: scope.godown, hier: scope.hier });
  const ex = (eligibility, activity) => ({ p_anchor: anchor || null, p_region: intOrNull(scope.region), p_godown: intOrNull(scope.godown), p_search: null, p_limit: 1, p_offset: 0, ...hierarchyArgs(scope.hier), p_eligibility: eligibility, p_activity: activity });
  return {
    decline: ["ei_sales_territory", territoryArgs({ group: "product", period: REVIEW_PERIOD, anchor, filters, sort: "value_desc", limit: 200, exportAll: true })],
    returns: ["ei_sales_exceptions", ex(null, "NET_RETURNS")],
    nosales: ["ei_sales_exceptions", ex("CURRENT_ELIGIBLE", "NO_RECORDED_SALES_COVERAGE_UNCERTIFIED")],
    attribution: ["ei_sales_territory", territoryArgs({ group: "status", period: REVIEW_PERIOD, anchor, filters, limit: 20 })],
  };
}

// ---- shared pieces --------------------------------------------------------------------------------------------------------------
const CMP_OPTIONS = [["year_ago", "Year ago"], ["preceding", "Preceding period"]];
const limitNote = (cur) => `<p class="ei-note sx-limit">${cur ? `${escapeHtml(attrSummaryLine(cur))} · ` : ""}Import coverage is not independently verified; figures describe what was observed. <a class="ei-text-link" href="#sales/health/attribution">Open Data Health</a></p>`;
function rankSummaryLine(rk, { total, direction, n, metric, complete }) {
  const of = complete || !hasValue(total) ? rk.eligible : Number(total);
  const bits = [`${direction === "bottom" ? "Bottom" : "Top"} ${Math.min(n, rk.eligible)} of ${formatIntegerIN(of)} ranked by ${lbMetric(metric).label.toLowerCase()}`];
  if (rk.excluded) bits.push(`${formatIntegerIN(rk.excluded)} without an observation or a positive baseline for this measure are excluded, not ranked as zero`);
  if (rk.unresolved) bits.push(`${formatIntegerIN(rk.unresolved)} unresolved group excluded`);
  if (!complete) bits.push("ranked by the server over the whole matching set");
  return bits.join(" · ");
}
function setNotComplete(d) {
  return isLimitExceeded(d)
    ? `The matching set is larger than the server export limit (${formatIntegerIN(EXPORT_CAP)}), so this ranking is not shown. Narrow the scope in the filter drawer.`
    : "The server did not return the complete matching set, so this ranking is not shown rather than ranking a partial page.";
}

// ---- drill-through (rankings, Territory rows, review candidates) ------------------------------------------------------------------
function sxApplyPatch(patch, { view, notice }) {
  SX.terr.trail = []; // a jump from another view, or a fresh drill, starts a new path (terrDrillRow restores the path it extends)
  if (patch.hier) SX.hier = patch.hier;
  if (patch.region !== undefined) { SX.region = patch.region; if (patch.godown === undefined) SX.godown = ""; }
  if (patch.godown !== undefined) SX.godown = patch.godown;
  if (patch.product !== undefined) SX.hist.product = patch.product;
  if (patch.sku !== undefined) SX.hist.sku = patch.sku;
  if (patch.name !== undefined) SX.hist.itemName = patch.name || "";
  if (patch.product || patch.sku) SX.itemView = view || SX.view; // the product scope belongs to the view it was opened for
  if (patch.assigned) SX.terr.assigned = patch.assigned;
  if (patch.nextGroup) SX.terr.group = patch.nextGroup;
  if (patch.period) SX.terr.period = patch.period;
  SX.notice = notice || "";
  sxInvalidateFilterDependents();
  renderSalesFilters();
  renderSalesScope();
  if (view === SX.view) { renderSalesViewShell(); return sxEnsureView(); }
  return selectSalesView(view);
}

// ---- Products (R8): ONE scoped model (period, as-of, comparison, filters) over ei_sales_territory groups all / product / sku -------------------------
// Every KPI, row, panel and export follows the same scope. The server's `total` counts keys across the current, preceding and year-ago periods, so
// it is only ever described as "rows"; current product/SKU counts, growth counts, extremes and quadrants come from the verified COMPLETE set.
// Sales, Growth and Portfolio are presentations of one scope; a complete set is requested lazily, never approximated, never retried automatically.
const PRD_SLOTS = new Set(["pscope", "prow", "ptop", "pfull", "prowc", "pwb"]);
let PRD_ROWS = new Map();
const prdGroup = () => PRD_GROUPS.find((g) => g.value === SX.prd.group) || PRD_GROUPS[0];
const prdFilters = () => territoryFilters({ sellingRegion: SX.region, sellingGodown: SX.godown, hier: SX.hier, product: SX.prd.product, activeOnly: SX.activeOnly });
const prdAnchor = () => SX.anchor || SX.prd.pin || "";
const prdBase = (extra) => ({ period: SX.prd.period, anchor: prdAnchor(), filters: prdFilters(), ...extra });
const prdClientSort = () => prdSortNeedsComplete(SX.prd.sort);
// Status (Growth) and Group (Portfolio) are viewing filters over the COMPLETE matching set, applied in the browser to the register and its export only.
const prdFilterActive = () => (SX.prd.mode === "growth" && !!SX.prd.fStatus) || (SX.prd.mode === "portfolio" && !!SX.prd.fGroup);
const prdClientRows = () => prdClientSort() || prdFilterActive();
function prdViewRows(rows) {
  const cur = (r) => { const c = measureOf(r, "current"); return c && hasValue(c.sales_value) ? Number(c.sales_value) : null; };
  let o = rows;
  if (prdClientSort()) o = prdSortComplete(rows, SX.prd.sort, SX.prd.cmp);
  else if (SX.prd.sort === "value_asc") o = rows.slice().sort((a, b) => { const x = cur(a), y = cur(b); if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1; return x - y; });
  if (SX.prd.mode === "growth" && SX.prd.fStatus) o = o.filter((r) => prdStatus(r, SX.prd.cmp) === SX.prd.fStatus);
  else if (SX.prd.mode === "portfolio" && SX.prd.fGroup) o = o.filter((r) => (prdRowGroup(r, SX.prd.cmp) || "none") === SX.prd.fGroup);
  return o;
}
const prdPeriodLabel = () => (LB_PERIODS.find((x) => x.value === SX.prd.period) || {}).label || "Period";
// Small inline direction mark (existing 24px stroke icon style). Only growing, declining and unchanged rows get one; the visible status text always accompanies it.
const PRD_DIR_PATHS = { up: '<line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/>', down: '<line x1="12" y1="5" x2="12" y2="19"/><polyline points="19 12 12 19 5 12"/>', flat: '<line x1="5" y1="12" x2="19" y2="12"/>' };
function prdDirIcon(statusKey, size = 14) {
  const d = PRD_STATUS_DIRECTION[statusKey];
  return d ? `<svg class="sasv-icon prd-dir prd-dir-${d}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${PRD_DIR_PATHS[d]}</svg>` : "";
}
const PRD_INFO = {
  scope: { note: "Every figure, row and export on this page follows the as-of date, period, comparison and filters shown above.", detail: "Month to date starts on the 1st of the as-of month; the as-of date is the latest mapped sales day unless chosen. Selling region and godown are where the sale was made, not the customer's assigned region. Search narrows the register only." },
  salesValue: { note: "Billed sales after returns, for the period and filters shown. Returns reduce it.", detail: "Signed billed amount (sales_value). A missing source amount is shown as Not recorded, never as zero." },
  customers: { note: "Customers linked to a debtor record who bought in this period.", detail: "Distinct mapped canonical debtor IDs with a positive actual or billed quantity or signed value on at least one entry. It is not all customers or people: sales not yet linked to a debtor record are not counted. Not available for individual products or SKUs." },
  billed: { note: "Billed packages are what was invoiced; actual packages are what was supplied. They can differ.", detail: "Net package counts. Packages of different pack sizes are not the same physical volume and are never added as volume." },
  asp: { note: "Sales value divided by net billed packages.", detail: "Shown only when net billed packages are above zero; otherwise Not available." },
  contribution: { note: "How much of all sales this row carries: its sales value as a percentage of the total sales value in the same scope, before any search.", detail: "Signed: returns can make it negative. Computed by the server and only when the scope's eligible total is positive; otherwise Not available." },
  change: { note: "How much sales changed against the compared period, and by what percentage.", detail: "Same dates one year earlier (or the period just before). Growth needs a positive earlier value; otherwise it is Not comparable, not zero. A product with no sales in this period is shown as No sales this period, never as zero." },
  status: { note: "Growing, Declining, No change, Not comparable or No sales this period.", detail: "Not comparable means the earlier period has no positive sales to compare with. No sales this period means it sold only in the compared period." },
  growCount: { note: "How many rows grew and how many declined.", detail: "Counted over the complete matching set (not the rows loaded so far). No change, Not comparable and No sales this period are counted separately; unresolved rows are excluded." },
  gain: { note: "The largest rise in sales value against the compared period.", detail: "Largest positive change among resolved rows with sales in both periods, from the complete matching set." },
  concentration: { note: "How few products carry most of the sales: the fewest products that together make up 80% of sales value.", detail: "Products are taken from the highest sales value down until their shares of sales add up to 80%. Only products with positive sales in this period count; the shares are the server's signed contribution over the complete matching set. Viewing figure, not a target." },
  top: { note: "The share of all sales carried by the leading rows.", detail: "Sum of the server's signed contribution for the top valid rows by value, from a request that ignores search. Unresolved and comparison-only rows are skipped. If fewer than five valid rows exist, the actual number is shown." },
  group: { note: "Core means a product carries at least 2% of sales; small means less. Growing means growth of 0% or more; declining means below 0%.", detail: "Viewing settings, not targets. Rows without a positive comparison, without a current sale or without a valid contribution are not placed in a group." },
  running: { note: "Share of sales carried by this row and every higher-selling row above it. For example, 62% at row 10 means the top 10 products together carry 62% of sales.", detail: "Cumulative total of the signed share of sales in highest-value order. Shown only for the highest-value order with no search and valid contributions; it is not a coverage figure." },
  counts: { note: "How many rows the server returned for this scope.", detail: "The server's row count spans the current, previous and year-ago periods, so it can include products that sold only in a compared period." },
  wb: { note: "Whole-business position at the latest mapped sales day. Filters, period and as-of date do not change it.", detail: "From the existing month-to-date summary view; the same figures the Products page showed before." },
};
// ---- complete-set access -------------------------------------------------------------------------------------------------------------
function prdFull() {
  const r = SX.res.pfull;
  if (r.status !== "ok") return { ok: false, status: r.status, message: r.message };
  if (!isCompleteSet(r.data)) return { ok: false, status: "incomplete", message: setNotComplete(r.data) };
  return { ok: true, rows: r.data.rows };
}
const prdFullWait = () => {
  const f = prdFull();
  if (f.ok) return null;
  if (f.status === "idle" || f.status === "loading") return `<span class="prd-wait" role="status">Loading…</span>`;
  const msg = f.status === "incomplete" ? "Not available for this scope" : f.status === "timeout" ? "Took longer than the server allows" : f.status === "denied" ? "Not permitted" : "Not available";
  return `<span class="prd-na">${escapeHtml(msg)}</span>${f.status === "incomplete" || f.status === "denied" ? (f.status === "incomplete" ? ` <small>${escapeHtml(f.message)}</small>` : "") : ` <button type="button" class="mis-retry-btn" data-sales-retry="pfull">Retry</button>`}`;
};
// ---- KPI strip -----------------------------------------------------------------------------------------------------------------------
// Same anatomy as the accepted Sales Summary strip (sd-panel > sd-sum-body > sd-stat: caption with information button, figure, small basis line).
const prdKpi = (label, value, sub, info) => `<div class="ei-metric sd-stat"><div class="ei-metric-label sd-stat-l"><span>${escapeHtml(label)}</span>${sdInfoBtn(label, info.note, "", info.detail)}</div><div class="sd-stat-r"><div class="ei-metric-value sd-stat-v">${value}</div>${sub ? `<div class="ei-metric-sub sd-stat-s" title="${String(sub).replace(/<[^>]*>/g, "").replace(/"/g, "&quot;")}">${sub}</div>` : ""}</div></div>`;
function prdKpisHtml() {
  const sc = SX.res.pscope;
  const wait = sxState(sc, "Sales figures", "pscope");
  if (wait) return wait;
  const d = sc.data;
  if (d.coverage === "NO_MAPPED_DATA") return `<div class="ei-state ei-state-unavailable" role="status">No mapped sales data is available, so no figures are shown.</div>`;
  const row = (d.rows || [])[0] || null;
  const c = measureOf(row, "current");
  const cur = periodOf(d, "CURRENT");
  const f = prdCmpField(SX.prd.cmp);
  const span = escapeHtml(periodSpan(cur));
  const money_ = (v, w = "Not recorded") => escapeHtml(signedMoney(v, w));
  const g = prdGroup();
  const mode = SX.prd.mode;
  const cells = [];
  const salesValue = prdKpi("Sales value", c ? money_(c.sales_value) : "No sales recorded", `${escapeHtml(prdPeriodLabel())} · ${span}`, PRD_INFO.salesValue);
  if (mode === "sales") {
    cells.push(salesValue,
      prdKpi("Mapped purchasing customers", c && hasValue(c.purchasing_customers) ? escapeHtml(formatIntegerIN(c.purchasing_customers)) : "Not recorded", c && hasValue(c.mapped_customers) ? `of ${escapeHtml(formatIntegerIN(c.mapped_customers))} mapped customers` : "Customers linked to a debtor record", PRD_INFO.customers),
      prdKpi("Billed packages", c ? escapeHtml(qty(c.billed_packages, "Not recorded")) : "No sales recorded", `Actual packages ${escapeHtml(c ? qty(c.actual_packages, "not recorded") : "not recorded")}`, PRD_INFO.billed),
      prdKpi("Average selling value", row && hasValue(row.asp_billed_package) ? escapeHtml(formatCurrencyINR(row.asp_billed_package)) : "Not available", "per billed package", PRD_INFO.asp));
  } else if (mode === "growth") {
    const full = prdFull();
    const st = full.ok ? prdCompleteStats(full.rows, SX.prd.cmp) : null;
    const wait2 = full.ok ? null : prdFullWait();
    const cmpP = periodOf(d, f.m === "year_ago" ? "YEAR_AGO" : "PRECEDING");
    const chg = { note: PRD_INFO.change.note, detail: `${PRD_INFO.change.detail} Current period: ${periodSpan(cur)}. Compared period: ${periodSpan(cmpP)}.` };
    const cnt = (k) => formatIntegerIN(st.statuses[k]);
    const extra = st ? [st.statuses.unavailable ? `Not recorded ${cnt("unavailable")}` : "", st.unresolved ? `Unresolved ${formatIntegerIN(st.unresolved)}` : ""].filter(Boolean) : [];
    const gainName = st && st.gain ? st.gain.label || String(st.gain.key) : "";
    cells.push(salesValue,
      prdKpi(`Change vs ${f.short.toLowerCase()}`, row && hasValue(row[f.d]) ? money_(row[f.d]) : "Not comparable", row && hasValue(row[f.g]) ? `${escapeHtml(pct(row[f.g]))} · against ${escapeHtml(periodSpan(periodOf(d, f.m === "year_ago" ? "YEAR_AGO" : "PRECEDING")))}` : "Growth not available (no positive earlier value)", chg),
      prdKpi(`${g.plural[0].toUpperCase()}${g.plural.slice(1)} growing · declining`, st ? `<span class="prd-kdir prd-st-up">${prdDirIcon("growing", 16)}<span class="prd-sr">Growing </span>${cnt("growing")}</span><span class="prd-kdir prd-st-down">${prdDirIcon("declining", 16)}<span class="prd-sr">Declining </span>${cnt("declining")}</span>` : wait2, st ? [`No change ${cnt("nochange")}`, `Not comparable ${cnt("notcomparable")}`, `No sales this period ${cnt("comparison_only")}`, ...extra].map(escapeHtml).join(" · ") : "", PRD_INFO.growCount),
      prdKpi("Largest gain", st ? (st.gain ? `<button type="button" class="prd-kname" aria-expanded="false" title="${escapeHtml(gainName)}" aria-label="${escapeHtml(`${gainName}. Show the full name`)}">${escapeHtml(gainName)}</button>` : "None") : wait2, st && st.gain ? `<span class="prd-kdelta prd-st-up">+${escapeHtml(signedMoney(st.gain[f.d]).replace(/^\+/, ""))}</span> change against ${escapeHtml(f.name)}` : "", PRD_INFO.gain));
  } else {
    const t = SX.res.ptop;
    const top = t.status === "ok" ? prdTopShare(t.data.rows, 5) : null;
    const tw = t.status === "ok" ? null : t.status === "idle" || t.status === "loading" ? `<span class="prd-wait" role="status">Loading…</span>` : `<span class="prd-na">Not available</span> <button type="button" class="mis-retry-btn" data-sales-retry="ptop">Retry</button>`;
    const full = prdFull();
    const st = full.ok ? prdCompleteStats(full.rows, SX.prd.cmp) : null;
    const wait2 = full.ok ? null : prdFullWait();
    const lead = top && top.rows[0] ? (top.rows[0].label || String(top.rows[0].key)) : "";
    const grpInfo = { note: PRD_INFO.group.note, detail: `${PRD_INFO.group.detail} ${prdPeriodsText(d)}.` };
    const conc = st ? prdConcentration(full.rows, 80) : null;
    const concVal = !conc ? wait2 : conc.state === "ok" ? `<span class="prd-kconc">${formatIntegerIN(conc.count)}</span><span class="prd-kconc-of"> of ${formatIntegerIN(conc.total)}</span>` : conc.state === "none" ? "None" : conc.state === "notreached" ? "Not reached" : "Not available";
    const concSub = !conc ? "" : conc.state === "ok" ? `${escapeHtml(g.plural)} that together carry ${escapeHtml(formatNumberIN(conc.share))}% of sales` : conc.state === "notreached" ? `Selling ${escapeHtml(g.plural)} add up to ${escapeHtml(formatNumberIN(conc.share))}% only` : `Fewest ${escapeHtml(g.plural)} carrying 80% of sales`;
    const grpPair = st ? ["lead", "watch"].map((k) => { const ic = k === "lead" ? "growing" : "declining"; return `<span class="prd-kdir prd-st-${ic === "growing" ? "up" : "down"}" data-prd-grp="${k}">${prdDirIcon(ic, 16)}<span class="prd-sr">${escapeHtml(PRD_GROUP_CELLS.find((x) => x.key === k).label)} </span>${formatIntegerIN(st.quad.cells[k].length)}</span>`; }).join("") : wait2;
    cells.push(
      prdKpi(`${g.plural[0].toUpperCase()}${g.plural.slice(1)} making 80% of sales`, concVal, concSub, PRD_INFO.concentration),
      prdKpi(top && top.count ? `Top ${top.count} ${g.plural}` : `Top ${g.plural}`, top ? (top.state === "ok" ? `${escapeHtml(formatNumberIN(top.share))}%` : top.state === "none" ? "None" : "Not available") : tw, top ? "Share of sales" : "", PRD_INFO.top),
      prdKpi(`Largest ${g.label.toLowerCase()}`, top ? (lead ? `<button type="button" class="prd-kname" aria-expanded="false" title="${escapeHtml(lead)}" aria-label="${escapeHtml(`${lead}. Show the full name`)}">${escapeHtml(lead)}</button>` : "None") : tw, top && top.rows[0] ? `<span class="prd-kdelta">${escapeHtml(contributionText(top.rows[0].contribution_pct))}</span> of sales` : "", PRD_INFO.top),
      prdKpi("Core growing · Small declining", grpPair, "Core: ≥ 2% of sales · growing: growth ≥ 0%", grpInfo));
  }
  return `<section class="sd-panel sd-sum prd-kpis" role="group" aria-label="${escapeHtml(`${PRD_MODES.find((m) => m.value === mode).label} figures`)}"><div class="sd-sum-body">${cells.join("")}</div></section>`;
}
// ---- register ------------------------------------------------------------------------------------------------------------------------
const prdCur = (r) => measureOf(r, "current");
const prdNoCur = "No sales this period";
function prdCols(mode, ctx) {
  const f = prdCmpField(SX.prd.cmp);
  const g = prdGroup();
  const growthRaw = (r) => { const s = prdStatus(r, SX.prd.cmp); return s === "growing" || s === "declining" || s === "nochange" ? r[f.g] : PRD_STATUS_LABELS[s]; };
  const growthText = (r) => { const s = prdStatus(r, SX.prd.cmp); return s === "growing" || s === "declining" || s === "nochange" ? pct(r[f.g]) : PRD_STATUS_LABELS[s]; };
  const name = { label: g.label, text: (r) => r.label || (r.key === null || r.key === undefined ? "Unresolved" : String(r.key)), csv: (r) => r.label ?? (r.key === null || r.key === undefined ? "Unresolved" : r.key) };
  const val = { label: "Sales value", num: true, text: (r) => { const c = prdCur(r); return c ? signedMoney(c.sales_value, "Not recorded") : prdNoCur; }, csv: (r) => { const c = prdCur(r); return c ? (hasValue(c.sales_value) ? c.sales_value : "Not recorded") : prdNoCur; } };
  const contrib = (opt = false) => ({ label: "Share of sales", num: true, opt, text: (r) => (prdCur(r) ? contributionText(r.contribution_pct) : prdNoCur), csv: (r) => (prdCur(r) ? (hasValue(r.contribution_pct) ? r.contribution_pct : "Not available") : prdNoCur) });
  const curNum = (k, label, opt, word = "Not recorded") => ({ label, num: true, opt, text: (r) => { const c = prdCur(r); return c ? qty(c[k], word) : prdNoCur; }, csv: (r) => { const c = prdCur(r); return c ? (hasValue(c[k]) ? c[k] : word) : prdNoCur; } });
  const statusCol = { label: "Status", attr: (r) => ` data-prd-status="${prdStatus(r, SX.prd.cmp)}"`, html: (r) => { const k = prdStatus(r, SX.prd.cmp); const d = PRD_STATUS_DIRECTION[k]; return `<span class="prd-st${d ? ` prd-st-${d}` : ""}">${prdDirIcon(k, 14)}<span>${escapeHtml(PRD_STATUS_LABELS[k])}</span></span>`; }, text: (r) => PRD_STATUS_LABELS[prdStatus(r, SX.prd.cmp)], csv: (r) => PRD_STATUS_LABELS[prdStatus(r, SX.prd.cmp)] };
  if (mode === "sales") return [name, val, contrib(), curNum("billed_packages", "Billed packages"), { label: "Average value per package", num: true, text: (r) => (prdCur(r) ? money(r.asp_billed_package, "Not available") : prdNoCur), csv: (r) => (prdCur(r) ? (hasValue(r.asp_billed_package) ? r.asp_billed_package : "Not available") : prdNoCur) },
    curNum("actual_packages", "Actual packages", true), { label: "Mapped purchasing customers", num: true, opt: true, text: (r) => { const c = prdCur(r); return c ? (hasValue(c.purchasing_customers) ? formatIntegerIN(c.purchasing_customers) : "Not recorded") : prdNoCur; }, csv: (r) => { const c = prdCur(r); return c ? (hasValue(c.purchasing_customers) ? c.purchasing_customers : "Not recorded") : prdNoCur; } },
    { label: "Absolute sales value", num: true, opt: true, text: (r) => { const c = prdCur(r); return c ? signedMoney(c.absolute_sales_value, "Not recorded") : prdNoCur; }, csv: (r) => { const c = prdCur(r); return c ? (hasValue(c.absolute_sales_value) ? c.absolute_sales_value : "Not recorded") : prdNoCur; } }, curNum("observed_days", "Observed days", true)];
  if (mode === "growth") return [name, val, { label: f.short, num: true, text: (r) => { const b = measureOf(r, f.m); return b ? signedMoney(b.sales_value, "Not recorded") : "No sales in that period"; }, csv: (r) => { const b = measureOf(r, f.m); return b ? (hasValue(b.sales_value) ? b.sales_value : "Not recorded") : "No sales in that period"; } },
    { label: "Change", num: true, text: (r) => (prdCur(r) && hasValue(r[f.d]) ? signedMoney(r[f.d]) : prdCur(r) ? "Not comparable" : prdNoCur), csv: (r) => (prdCur(r) && hasValue(r[f.d]) ? r[f.d] : prdCur(r) ? "Not comparable" : prdNoCur) },
    { label: "Growth", num: true, text: growthText, csv: growthRaw }, statusCol, contrib(true)];
  const grpText = (r) => { const k = prdRowGroup(r, SX.prd.cmp); if (k) return PRD_GROUP_CELLS.find((x) => x.key === k).label; const s = prdStatus(r, SX.prd.cmp); return s === "growing" || s === "declining" || s === "nochange" ? "Not grouped" : PRD_STATUS_LABELS[s]; };
  const share = { ...contrib(), html: (r) => (prdCur(r) ? prdShareHtml(r.contribution_pct) : escapeHtml(prdNoCur)) };
  const cols = [name, val, share];
  if (ctx.running) cols.push({ label: "Cumulative share", num: true, html: (r, i) => { const v = ctx.running[i]; return v === null || v === undefined ? "–" : prdShareHtml(v); }, text: (r, i) => (ctx.running[i] === null || ctx.running[i] === undefined ? "–" : `${formatNumberIN(ctx.running[i])}%`), csv: (r, i) => (ctx.running[i] === null || ctx.running[i] === undefined ? "" : ctx.running[i]) });
  const growthCol = { label: "Growth", num: true, title: prdPeriodsText(SX.res.pscope.status === "ok" ? SX.res.pscope.data : null), text: growthText, csv: growthRaw, html: (r) => { const s = prdStatus(r, SX.prd.cmp); const dd = PRD_STATUS_DIRECTION[s]; return dd ? `<span class="prd-st prd-st-${dd}">${prdDirIcon(s, 13)}<span>${escapeHtml(growthText(r))}</span></span>` : escapeHtml(growthText(r)); } };
  const groupCol = { label: "Group", text: grpText, csv: grpText, attr: (r) => { const k = prdRowGroup(r, SX.prd.cmp); return k ? ` data-prd-status="${Number(r[f.g]) === 0 ? "nochange" : PRD_GROUP_ICON[k]}"` : ""; }, html: (r) => { const k = prdRowGroup(r, SX.prd.cmp); const ik = k ? (Number(r[f.g]) === 0 ? "nochange" : PRD_GROUP_ICON[k]) : ""; return k ? `<span class="prd-st prd-grp prd-st-${PRD_STATUS_DIRECTION[ik]}" data-prd-grp="${k}">${prdDirIcon(ik, 13)}<span>${escapeHtml(grpText(r))}</span></span>` : `<span class="prd-grp-none">${escapeHtml(grpText(r))}</span>`; } };
  cols.push(growthCol, groupCol);
  return cols;
}
const prdRunning = () => {
  if (SX.prd.mode !== "portfolio" || SX.prd.sort !== "value_desc" || SX.prd.search || prdFilterActive()) return null;
  const r = SX.res.prow;
  return r.status === "ok" && Array.isArray(r.data?.rows) ? prdRunningTotals(r.data.rows) : null;
};
// Rows for the register: server pages (value orders) or the complete set sorted in the browser (every other order).
function prdRegisterRows() {
  const client = prdClientRows();
  const res = client ? SX.res.prowc : SX.res.prow;
  if (res.status !== "ok") return { res, rows: null };
  if (client) {
    if (!isCompleteSet(res.data)) return { res, rows: null, incomplete: setNotComplete(res.data) };
    const sorted = prdViewRows(res.data.rows);
    return { res, rows: sorted.slice(0, SX.prd.shown), all: sorted.length, client: true };
  }
  return { res, rows: res.data.rows, all: res.data.total, client: false };
}
function prdRegHtml() {
  const g = prdGroup();
  const rr = prdRegisterRows();
  const slot = prdClientRows() ? "prowc" : "prow";
  if (rr.incomplete) return `<div class="ei-state ei-state-unavailable" role="status">${escapeHtml(rr.incomplete)}</div>`;
  if (!rr.rows) return sxState(rr.res, g.plural, slot) || "";
  const d = rr.res.data;
  if (d.coverage === "NO_MAPPED_DATA") return `<div class="ei-state ei-state-unavailable" role="status">No mapped sales data is available.</div>`;
  if (!rr.rows.length) return `<div class="ei-state ei-state-unavailable" role="status">${SX.prd.search ? `No ${g.plural} match "${escapeHtml(SX.prd.search)}".` : prdFilterActive() ? `No ${g.plural} match the ${SX.prd.mode === "growth" ? "status" : "group"} filter.` : "The server returned no rows for these filters."}</div>`;
  const running = prdRunning();
  const cols = prdCols(SX.prd.mode, { running });
  PRD_ROWS = new Map(rr.rows.filter((r) => r.key !== null && r.key !== undefined).map((r) => [String(r.key), r]));
  const head = cols.map((c) => thx(c.label, { num: !!c.num, opt: !!c.opt, title: c.title || "" })).join("");
  const body = rr.rows.map((r, i) => {
    const resolved = r.key !== null && r.key !== undefined;
    const acts = resolved ? `<div class="prd-act" data-card-skip>${SX.prd.group === "product" ? `<button type="button" class="sx-detail-btn" data-prd-skus="${escapeHtml(String(r.key))}">View SKUs</button>` : ""}<button type="button" class="sx-detail-btn" data-prd-terr="${escapeHtml(String(r.key))}">Territory</button></div>` : "";
    const tds = cols.map((c, k) => {
      if (k === 0) return `<td>${territoryRowName(r)}${acts}</td>`;
      return `<td class="${[c.num ? "num" : "", c.opt ? "ei-opt" : ""].filter(Boolean).join(" ")}"${c.attr ? c.attr(r) : ""}>${c.html ? c.html(r, i) : escapeHtml(c.text(r, i))}</td>`;
    }).join("");
    return `<tr${resolved ? ` class="prd-row" data-prd-row="${escapeHtml(String(r.key))}" data-prd-i="${i}" tabindex="0" aria-haspopup="dialog"` : ""}>${tds}</tr>`;
  }).join("");
  const more = rr.client ? moreHtml("prowc", { loading: false, error: "", done: rr.rows.length >= rr.all }) : moreHtml("prow", sxMoreState("prow"));
  return `<div class="ei-table-wrap"><table class="ei-table ei-detail-table" aria-label="Products ${SX.prd.mode}"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>${more}</div>`;
}
// The row counter lives inside the search field; its tooltip carries the notes that used to sit in a footer line.
function prdCountUpdate() {
  const el = $("prdRowCount");
  if (!el) return;
  const rr = prdRegisterRows();
  if (!rr.rows) { el.textContent = ""; el.removeAttribute("title"); return; }
  const g = prdGroup();
  const total = rr.all ?? rr.rows.length;
  el.textContent = `${formatIntegerIN(rr.rows.length)} of ${formatIntegerIN(total)}`;
  let t = `${formatIntegerIN(rr.rows.length)} of ${formatIntegerIN(total)} ${g.plural} listed${SX.prd.search ? " (matching the search)" : ""}.`;
  const full = prdFull();
  if (full.ok) t += ` ${formatIntegerIN(prdCompleteStats(full.rows, SX.prd.cmp).active)} ${g.plural} have recorded sales this period.`;
  if (SX.prd.mode !== "sales") t += ` The list can include ${g.plural} that sold only in the compared period.`;
  if (SX.prd.mode === "portfolio" && !prdRunning()) t += " Cumulative share is shown for the highest-value order without a search.";
  el.title = t;
}
// ---- supporting panels ---------------------------------------------------------------------------------------------------------------
const prdList = (items, { fig, sub }) => `<ol class="prd-list">${items.map((r) => `<li><span class="prd-li-name" title="${escapeHtml(r.label || String(r.key))}">${escapeHtml(r.label || String(r.key))}</span><span class="prd-li-fig">${escapeHtml(fig(r))}</span>${sub ? `<small>${escapeHtml(sub(r))}</small>` : ""}</li>`).join("")}</ol>`;
function prdSideHtml() {
  const g = prdGroup();
  const f = prdCmpField(SX.prd.cmp);
  const mode = SX.prd.mode;
  const topBody = () => {
    const t = SX.res.ptop;
    if (t.status === "idle" || t.status === "loading") return `<p class="ei-note" role="status">Loading…</p>`;
    if (t.status !== "ok") return `<p class="ei-note">Not available. <button type="button" class="mis-retry-btn" data-sales-retry="ptop">Retry</button></p>`;
    const top = prdTopShare(t.data.rows, 5);
    if (!top.count) return `<p class="ei-note">No ${g.plural} with sales in this scope.</p>`;
    return prdList(top.rows, { fig: (r) => signedMoney(prdCur(r).sales_value), sub: (r) => `${contributionText(r.contribution_pct)} of sales` }) + `<p class="ei-note">Ranked by sales value in the whole scope, ignoring the register search. Shares are signed.</p>` + (top.count < 5 ? `<p class="ei-note">Only ${top.count} valid ${top.count === 1 ? g.label.toLowerCase() : g.plural} in this scope.</p>` : "");
  };
  if (mode === "sales") return sdPanel(`Leading ${g.plural}`, PRD_INFO.top, topBody());
  const full = prdFull();
  const fullWait = prdFullWait();
  if (mode === "growth") {
    const st = full.ok ? prdCompleteStats(full.rows, SX.prd.cmp) : null;
    const note = `<p class="ei-note">Ranked by change in sales value against ${f.name}, not by growth %. Rows with no sales this period and unresolved rows are left out.</p>`;
    const body = (list, none) => (st ? (list.length ? prdList(list.slice(0, 5), { fig: (r) => signedMoney(r[f.d]), sub: (r) => (hasValue(r[f.g]) ? `${pct(r[f.g])} growth` : "Growth % not comparable") }) : `<p class="ei-note">${none}</p>`) : `<p class="ei-note">${fullWait}</p>`);
    const sc = SX.res.pscope.status === "ok" ? SX.res.pscope.data : null;
    const rng = sc ? `<p class="ei-note">Current ${escapeHtml(periodSpan(periodOf(sc, "CURRENT")))} against ${escapeHtml(periodSpan(periodOf(sc, f.m === "year_ago" ? "YEAR_AGO" : "PRECEDING")))}.</p>` : "";
    const cnts = st ? `<ul class="prd-stcounts">${["growing", "declining", "nochange", "notcomparable", "comparison_only", "unavailable"].map((k) => `<li><span class="prd-st${PRD_STATUS_DIRECTION[k] ? ` prd-st-${PRD_STATUS_DIRECTION[k]}` : ""}">${prdDirIcon(k, 14)}<span>${escapeHtml(PRD_STATUS_LABELS[k])}</span></span><b>${formatIntegerIN(st.statuses[k])}</b></li>`).join("")}<li><span class="prd-st"><span>Unresolved</span></span><b>${formatIntegerIN(st.unresolved)}</b></li></ul>` : `<p class="ei-note">${fullWait}</p>`;
    return sdPanel(`Largest gains · ${g.plural}`, PRD_INFO.gain, body(st ? st.gains : [], "No rise against the compared period.") + note) + sdPanel(`Largest declines · ${g.plural}`, PRD_INFO.gain, body(st ? st.declines : [], "No decline against the compared period.")) + sdPanel(`Status counts · ${g.plural}`, PRD_INFO.growCount, cnts + rng);
  }
  let quad;
  if (full.ok) {
    const st = prdCompleteStats(full.rows, SX.prd.cmp);
    const q = st.quad;
    const sc2 = SX.res.pscope.status === "ok" ? SX.res.pscope.data : null;
    const cell = (k, up) => `<td class="prd-mx-c prd-mx-${k}" data-prd-grp="${k}"><span class="prd-mx-n prd-st-${up ? "up" : "down"}">${prdDirIcon(up ? "growing" : "declining", 15)}<b>${formatIntegerIN(q.cells[k].length)}</b></span><small>${escapeHtml(g.plural)}</small></td>`;
    const ex = q.excluded;
    const exRows = [["Unresolved (no group key)", ex.unresolved], ["No sales this period (compared period only)", ex.noCurrent], ["No comparable growth (no positive earlier value, or value not recorded)", ex.noGrowth], ["No valid contribution", ex.noContribution]];
    quad = `<table class="prd-mx" aria-label="Growth against share, counts of ${escapeHtml(g.plural)}"><thead><tr><td></td><th scope="col">Core<small>≥ 2% of sales</small></th><th scope="col">Small<small>&lt; 2% of sales</small></th></tr></thead>
      <tbody><tr><th scope="row">Growing or steady<small>growth ≥ 0%</small></th>${cell("lead", true)}${cell("emerging", true)}</tr>
      <tr><th scope="row">Declining<small>growth &lt; 0%</small></th>${cell("slow", false)}${cell("watch", false)}</tr></tbody></table>
      <p class="ei-note prd-mx-basis"><b>${formatIntegerIN(q.placed)}</b> of ${formatIntegerIN(q.total)} ${escapeHtml(g.plural)} placed. Each row is counted once; the rest are not placed:</p>
      <ul class="prd-stcounts prd-mx-ex">${exRows.map(([l, n]) => `<li><span>${escapeHtml(l)}</span><b>${formatIntegerIN(n)}</b></li>`).join("")}</ul>
      <p class="ei-note">${escapeHtml(prdPeriodsText(sc2))}${sc2 ? ". " : ""}Thresholds (2% share, 0% growth) are viewing settings, not targets; no market share is implied. Share is of total sales value, so returns can make it negative.</p>`;
  } else quad = `<p class="ei-note">${fullWait}</p>`;
  return sdPanel(`Growth and share · ${g.plural}`, PRD_INFO.group, quad) + sdPanel(`Leading ${g.plural}`, PRD_INFO.top, topBody());
}
// ---- whole-business position (separate, on demand, never affected by the filters) --------------------------------------------------------
function prdWbBodyHtml() {
  const r = SX.res.pwb;
  if (r.status === "idle") return "";
  if (r.status === "loading") return `<div class="ei-state" role="status"><span class="table-loading-spinner" aria-hidden="true"></span> Loading whole-business position...</div>`;
  if (r.status !== "ok") return `<div class="ei-state error" role="alert">The whole-business position could not be loaded. ${escapeHtml(r.message)} <button type="button" class="mis-retry-btn" data-prd-wb-retry>Retry</button></div>`;
  const m = analyzeSalesSummary(r.data);
  if (m.state !== "ok") return `<div class="ei-state ei-state-unavailable" role="status">No mapped sales dates are available yet, so no sales figures are shown.</div>`;
  const period = m.monthStart ? `${formatDateIN(m.monthStart)} to ${formatDateIN(m.uptoDate)}` : `to ${formatDateIN(m.uptoDate)}`;
  const n = (v) => orWord(v, formatNumberIN, "Not reported");
  const c = (v) => orWord(v, formatCurrencyINR, "Not reported");
  return `<div class="ei-asof-row"><span>Latest mapped sales day <b>${escapeHtml(formatDateIN(m.latestDate))}</b></span><span>Month to date ${escapeHtml(period)}</span></div>
    <div class="ei-metrics">
      ${metric({ label: "Latest sales day", value: c(m.latest.value), sub: `Actual units ${n(m.latest.units)} · Billed units ${n(m.latest.billed)}` })}
      ${metric({ label: "Month to date", value: c(m.mtd.value), sub: `Actual units ${n(m.mtd.units)} · Billed units ${n(m.mtd.billed)}` })}
      ${metric({ label: "Average per sales day", value: c(m.avgPerDay), sub: m.days != null ? `over ${formatIntegerIN(m.days)} sales days in the month` : "", state: "info", title: "Month-to-date billed sales divided by the days in the month that have mapped sales" })}
      ${metric({ label: "Products sold", value: n(m.products), sub: `SKUs sold ${n(m.skus)}`, state: "info" })}
    </div>
    <p class="prd-modal-note">Company-wide: ignores this page's filters. Billed sales, so returns reduce them. Month to date runs to the latest mapped day.</p>`;
}
async function prdFetchWb({ force = false } = {}) {
  if (!force && SX.res.pwb.status !== "idle") return;
  const token = beginRequest("sales:pwb");
  SX.res.pwb = { status: "loading", data: null, message: "" };
  renderPrd("pwb");
  const r = await settle(supabase.from("v_ei_sales_mtd_summary").select("*").single());
  if (!isLatestRequest("sales:pwb", token)) return;
  SX.res.pwb = r.error ? { status: classifyApiError(r.error), data: null, message: errorMessage(r.error) } : { status: "ok", data: r.data || null, message: "" };
  renderPrd("pwb");
}
// ---- shell and rendering -------------------------------------------------------------------------------------------------------------
function prdShellHtml() {
  const modes = PRD_MODES.map((m) => `<button type="button" role="tab" class="sx-tab${m.value === SX.prd.mode ? " active" : ""}" id="prdMode-${m.value}" data-prd-mode="${m.value}" aria-selected="${m.value === SX.prd.mode}" aria-controls="prdPanel" tabindex="${m.value === SX.prd.mode ? "0" : "-1"}" title="${escapeHtml(m.purpose)}">${escapeHtml(m.label)}</button>`).join("");
  return `<div class="prd" id="prd">
    <div class="prd-bar"><div class="sx-seg prd-seg" id="prdModes" role="tablist" aria-label="Products analysis">${modes}</div>
      <div class="prd-bar-acts">
        <button type="button" class="ei-ctl prd-panel-btn" id="prdInsBtn" data-prd-panel="insights" aria-haspopup="dialog" title="Rankings and groupings for the current selection">${GLYPH("chart", 16)}<span>Insights</span></button>
        <button type="button" class="ei-ctl prd-panel-btn" id="prdWbBtn" data-prd-panel="wb" aria-haspopup="dialog" title="Company-wide sales for the latest day and month to date; ignores this page's filters">${GLYPH("layers", 16)}<span>Company totals</span></button>
      </div></div>
    <div id="prdPanel" role="tabpanel" aria-labelledby="prdMode-${SX.prd.mode}">
      <div id="prdKpis"></div>
      <div class="prd-grid" id="prdGrid"><div class="prd-reg"><div id="prdReg"></div></div></div>
    </div></div>`;
}
function renderPrd(slot) {
  if (SX.view !== "products") return;
  const set = (id, html) => { const el = $(id); if (el) el.innerHTML = html; };
  const parts = { pscope: ["kpis"], ptop: ["kpis", "side"], pfull: ["kpis", "side", "reg", "foot"], prow: ["reg", "foot"], prowc: ["reg", "foot"], pwb: ["wb"], side: ["side"], all: ["kpis", "wb", "reg", "foot", "side"] }[slot || "all"] || [];
  const sc = salesScroller();
  const top = sc?.scrollTop || 0;
  if (parts.includes("kpis")) set("prdKpis", prdKpisHtml());
  if (parts.includes("wb")) set("prdWbBody", prdWbBodyHtml());
  if (parts.includes("reg")) {
    set("prdReg", prdRegHtml());
    const host = $("prdReg");
    applyRecordCards(host);
    disposeMore("prow"); disposeMore("prowc");
    const sentinel = host?.querySelector("[data-more]");
    if (sentinel) {
      if (sentinel.getAttribute("data-more") === "prow") armMore(host, "prow", () => sxLoadMore("prow"), sc);
      else armMore(host, "prowc", () => { SX.prd.shown += SX.prd.size; renderPrd("prowc"); }, sc);
    }
  }
  if (parts.includes("foot")) prdCountUpdate();
  if (parts.includes("side")) set("prdSide", prdSideHtml());
  if (sc) sc.scrollTop = top;
}
// Sequenced, single-flight loading: scope first (it pins the anchor), then the register, then what the mode and layout need. A change made
// while a run is in progress marks it dirty and the same run loops once more; requests never overlap and stale answers are ignored by token.
let PRD_BUSY = null;
let PRD_DIRTY = false;
async function prdStep() {
  const live = () => SX.view === "products";
  const need = (slot) => SX.res[slot].status === "idle";
  if (!live()) return;
  if (need("pscope")) await sxFetch("pscope");
  if (!live() || PRD_DIRTY) return;
  const regSlot = prdClientRows() ? "prowc" : "prow";
  if (need(regSlot)) await sxFetch(regSlot);
  if (!live() || PRD_DIRTY) return;
  const mode = SX.prd.mode;
  const wantTop = mode === "portfolio" || (mode === "sales" && SX.prd.modal === "insights");
  if (wantTop && need("ptop")) await sxFetch("ptop");
  if (!live() || PRD_DIRTY) return;
  if ((mode === "growth" || mode === "portfolio") && need("pfull")) await sxFetch("pfull");
  if (SX.prd.modal === "wb" && need("pwb")) await prdFetchWb();
}
function prdEnsure() {
  if (SX.view !== "products") return Promise.resolve();
  if (PRD_BUSY) { PRD_DIRTY = true; return PRD_BUSY; }
  PRD_BUSY = (async () => { do { PRD_DIRTY = false; await prdStep(); } while (PRD_DIRTY && SX.view === "products"); })().finally(() => { PRD_BUSY = null; });
  return PRD_BUSY;
}
function prdSetMode(mode) {
  if (!PRD_MODES.some((m) => m.value === mode) || mode === SX.prd.mode) return;
  SX.prd.mode = mode;
  if (!prdSortsFor(mode).some((s) => s.value === SX.prd.sort)) { SX.prd.sort = "value_desc"; SX.res.prow = idleRes(); SX.res.prowc = idleRes(); beginRequest(SX_KEYS.prow); SX.more.prow = idleMore(); }
  SX.prd.shown = SX.prd.size;
  renderSalesFilters();
  renderSalesToolExtra();
  renderSalesScope();
  const host = $("salesView");
  if (host) { host.innerHTML = prdShellHtml(); }
  renderPrd("all");
  prdEnsure();
}
function prdReset({ keepPin = true } = {}) {
  ["pscope", "prow", "ptop", "pfull", "prowc"].forEach((s) => { SX.res[s] = idleRes(); beginRequest(SX_KEYS[s]); });
  SX.more.prow = idleMore();
  SX.prd.shown = SX.prd.size;
  if (!keepPin) SX.prd.pin = "";
}
// A new scope, sort or search starts the register from its first row (otherwise the old scroll offset would trigger the next page at once).
const prdRegTop = () => { const r = $("prdReg"); if (r) r.scrollTop = 0; };
function prdScopeChanged({ keepPin = false } = {}) {
  prdRegTop();
  prdReset({ keepPin });
  renderSalesScope();
  renderPrd("all");
  prdEnsure();
}
function prdFilterChanged() {
  prdRegTop();
  SX.prd.shown = SX.prd.size;
  SX.res.prow = idleRes(); SX.res.prowc = idleRes(); beginRequest(SX_KEYS.prow); beginRequest(SX_KEYS.prowc); SX.more.prow = idleMore();
  renderSalesFilters(); renderSalesScope(); renderPrd("all"); prdEnsure();
}
function prdSortChanged() {
  prdRegTop();
  SX.prd.shown = SX.prd.size;
  if (prdClientRows()) { SX.res.prowc = idleRes(); beginRequest(SX_KEYS.prowc); } else { SX.res.prow = idleRes(); beginRequest(SX_KEYS.prow); SX.more.prow = idleMore(); }
  renderPrd("all");
  prdEnsure();
}
const debouncedPrdSearch = debounce((v) => {
  const n = String(v || "").trim();
  if (n === SX.prd.search) return;
  SX.prd.search = n;
  prdRegTop();
  SX.prd.shown = SX.prd.size;
  SX.res.prow = idleRes(); SX.res.prowc = idleRes(); beginRequest(SX_KEYS.prow); beginRequest(SX_KEYS.prowc); SX.more.prow = idleMore();
  renderSalesScope();
  renderPrd("all");
  prdEnsure();
}, 250);
function prdOpenPanel(kind, trigger) {
  const wb = kind === "wb";
  openPanelDialog({ title: wb ? "Company totals" : `Insights`, trigger, wide: !wb, hostHtml: wb ? `<div id="prdWbBody" class="prd-wb-body"></div>` : `<div id="prdSide" class="prd-side"></div>` });
  SX.prd.modal = kind;
  if (wb) { renderPrd("pwb"); prdFetchWb(); } else { renderPrd("side"); prdEnsure(); }
}
// A row opens its details and actions in the in-page dialog (the table itself carries no per-row buttons).
function prdOpenRow(tr) {
  const key = tr.getAttribute("data-prd-row");
  const row = PRD_ROWS.get(String(key));
  if (!row) return;
  const i = Number(tr.getAttribute("data-prd-i"));
  const cols = prdCols(SX.prd.mode, { running: prdRunning() });
  const g = prdGroup();
  // The register already shows this row's measures; the dialog adds what it does not: both comparisons side by side, and where to go next.
  const cmpTile = (c) => {
    const f = prdCmpField(c.value);
    const b = measureOf(row, f.m);
    const has = prdCur(row) && hasValue(row[f.d]);
    const gr = prdCur(row) && hasValue(row[f.g]) ? pct(row[f.g]) : "Growth not comparable";
    const pr = SX.res.pscope.status === "ok" ? periodSpan(periodOf(SX.res.pscope.data, c.value === "year_ago" ? "YEAR_AGO" : "PRECEDING")) : "";
    const sk = prdStatus(row, c.value);
    return `<div class="prd-cmp${c.value === SX.prd.cmp ? " is-selected" : ""}"><span class="prd-cmp-l">${escapeHtml(c.label)}${c.value === SX.prd.cmp ? " (selected)" : ""}</span>${pr && pr !== "-" ? `<small class="prd-cmp-r">${escapeHtml(pr)}</small>` : ""}<b>${escapeHtml(b ? signedMoney(b.sales_value, "Not recorded") : "No sales in that period")}</b><small class="prd-st${PRD_STATUS_DIRECTION[sk] ? ` prd-st-${PRD_STATUS_DIRECTION[sk]}` : ""}">${prdDirIcon(sk, 13)}<span>${escapeHtml(has ? `${signedMoney(row[f.d])} change · ${gr}` : gr)} · ${escapeHtml(PRD_STATUS_LABELS[sk])}</span></small></div>`;
  };
  const go = (attr, icon, title, sub) => `<button type="button" class="prd-go" ${attr}="${escapeHtml(String(key))}"><span class="prd-go-i" aria-hidden="true">${GLYPH(icon, 18)}</span><span class="prd-go-t"><b>${title}</b><small>${sub}</small></span><span class="prd-go-c" aria-hidden="true">&rsaquo;</span></button>`;
  const html = `<p class="prd-kicker">Compared with</p><div class="prd-cmps">${PRD_CMP.map(cmpTile).join("")}</div>
    <p class="prd-kicker">Go to</p><div class="prd-gos">${g.value === "product" ? go("data-prd-skus", "layers", "View SKUs", "Every SKU of this product") : ""}${go("data-prd-hist", "chart", "Monthly history", `Sales month by month for this ${escapeHtml(g.label.toLowerCase())}`)}${go("data-prd-terr", "external", "Territory", `Regions ranked for this ${escapeHtml(g.label.toLowerCase())}`)}</div>`;
  openPanelDialog({ title: cols[0].text(row, i), trigger: tr, hostHtml: html });
}
function prdAction(t) {
  const kn = t.closest(".prd-kname");
  if (kn) { const o = kn.classList.toggle("is-open"); kn.setAttribute("aria-expanded", String(o)); return true; }
  const m = t.closest("[data-prd-mode]");
  if (m) { prdSetMode(m.getAttribute("data-prd-mode")); $(`prdMode-${SX.prd.mode}`)?.focus?.({ preventScroll: true }); return true; }
  const sk = t.closest("[data-prd-skus]");
  if (sk) {
    const key = sk.getAttribute("data-prd-skus");
    const row = PRD_ROWS.get(key);
    closeRecordDetails({ restoreFocus: false, fromPop: true });
    SX.prd.product = String(key);
    SX.prd.productName = row?.label || "";
    SX.prd.group = "sku";
    SX.notice = `Showing the SKUs of ${row?.label || "the selected product"}. Remove the product chip to return to all products.`;
    renderSalesNotice();
    prdScopeChanged({ keepPin: true });
    return true;
  }
  const tr = t.closest("[data-prd-terr]");
  if (tr) {
    const key = tr.getAttribute("data-prd-terr");
    const row = PRD_ROWS.get(key);
    closeRecordDetails({ restoreFocus: false, fromPop: true }); // never history.back() here: it would undo the view change that follows
    sxApplyPatch(SX.prd.group === "sku" ? { sku: key, product: "", name: row?.label, nextGroup: "region", period: SX.prd.period } : { product: key, sku: "", name: row?.label, nextGroup: "region", period: SX.prd.period }, { view: "territory", notice: `Filtered to ${row?.label || key}; Territory ranks regions for it.` });
    selectSalesView("territory");
    return true;
  }
  const ph = t.closest("[data-prd-hist]");
  if (ph) {
    const key = ph.getAttribute("data-prd-hist");
    const row = PRD_ROWS.get(key);
    closeRecordDetails({ restoreFocus: false, fromPop: true });
    setHistState(SX.hist, { dim: "month" });
    sxApplyPatch(SX.prd.group === "sku" ? { sku: key, product: "", name: row?.label } : { product: key, sku: "", name: row?.label }, { view: "history", notice: `Showing the month-by-month history of ${row?.label || key}. Remove the chip to return to all sales.` });
    return true;
  }
  const pb = t.closest("[data-prd-panel]");
  if (pb) { prdOpenPanel(pb.getAttribute("data-prd-panel"), pb); return true; }
  const rw = t.closest("tr[data-prd-row]");
  if (rw && !t.closest("a, button, input, select")) { prdOpenRow(rw); return true; }
  if (t.closest("[data-prd-count]")) { sxFetch("pfull"); return true; }
  if (t.closest("[data-prd-wb-retry]")) { prdFetchWb({ force: true }); return true; }
  return false;
}
function prdChange(ev) {
  const id = ev.target.id;
  const v = ev.target.value;
  if (id === "salesPrdPeriod") { if (!LB_PERIODS.some((x) => x.value === v)) return; SX.prd.period = v; }
  else if (id === "salesPrdCmp") { if (!PRD_CMP.some((x) => x.value === v)) return; SX.prd.cmp = v; SX.prd.shown = SX.prd.size; renderSalesScope(); renderPrd("all"); return; } // every response already carries both comparisons: no new request
  else if (id === "salesPrdGroup") { if (!PRD_GROUPS.some((x) => x.value === v)) return; SX.prd.group = v; if (v === "product") { SX.prd.product = ""; SX.prd.productName = ""; } }
  else return;
  prdScopeChanged({ keepPin: id === "salesPrdGroup" });
}
function prdKeys(ev) {
  const row = ev.target.closest?.("tr[data-prd-row]");
  if (row && (ev.key === "Enter" || ev.key === " ") && ev.target === row) { ev.preventDefault(); prdOpenRow(row); return true; }
  const t = ev.target.closest?.("#prdModes [data-prd-mode]");
  if (!t || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(ev.key)) return false;
  const tabs = [...$("prdModes").querySelectorAll("[data-prd-mode]")];
  const i = tabs.indexOf(t);
  const n = ev.key === "Home" ? 0 : ev.key === "End" ? tabs.length - 1 : (i + (ev.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
  ev.preventDefault();
  prdSetMode(tabs[n].getAttribute("data-prd-mode"));
  $(`prdMode-${SX.prd.mode}`)?.focus?.();
  return true;
}
// Row actions also live inside the phone detail dialog (appended to the page body, outside the lens panel).
document.addEventListener("click", (ev) => {
  const t = ev.target;
  if (t.closest?.("#eiRecOverlay [data-prd-skus], #eiRecOverlay [data-prd-terr], #eiRecOverlay [data-prd-hist]")) prdAction(t);
  // Retry and count controls inside the Company totals / Insights dialogs (the dialog is outside the lens panel)
  else if (t.closest?.("#eiRecOverlay [data-prd-wb-retry], #eiRecOverlay [data-prd-count]")) prdAction(t);
  else if (t.closest?.("#eiRecOverlay [data-sales-retry]")) { const r = t.closest("[data-sales-retry]"); sxFetch(r.getAttribute("data-sales-retry"), { force: true }); }
});
// ---- Sales review indicators (Exceptions panel and Management Alerts share one derivation and one renderer) -------------------------------
const REVIEW_SLOT = { decline: "rvdec", returns: "rvret", nosales: "rvnos", attribution: "excs" };
function reviewItemHtml(it, { retry = false, max = 5, drillCandidates = false } = {}) {
  const lead = it.state === "finding" || it.state === "partial" || it.state === "clear"
    ? (it.id === "attribution"
      ? `${formatNumberIN(it.classifiedPct)}% of absolute sales classified${it.attributedPct === null ? "" : ` · ${formatNumberIN(it.attributedPct)}% attributed`} · ${formatIntegerIN(it.count)} unresolved partition${it.count === 1 ? "" : "s"}`
      : it.state === "clear" ? `No ${it.unit} matched` : `${it.state === "partial" ? "At least " : ""}${formatIntegerIN(it.count)} ${it.unit}`)
    : "";
  const ev = it.evidence || {};
  const evidence = ev.anchor || ev.from ? `Evidence anchor ${ev.anchor ? formatDateIN(ev.anchor) : "not reported"}${ev.from && ev.to ? ` · period ${dateRange(ev.from, ev.to)}` : ""}` : "Evidence date not available";
  const cands = it.id === "decline" && (it.state === "finding" || it.state === "partial") && it.items.length
    ? `<ul class="sx-rv-list">${it.items.slice(0, max).map((r) => `<li>${drillCandidates ? `<button type="button" class="sx-lb-name" data-rv-product="${escapeHtml(r.key)}" title="Rank territories for this product">${escapeHtml(r.label)}</button>` : escapeHtml(r.label)} <small>${escapeHtml(signedMoney(r.year_ago_delta))} (${escapeHtml(pct(r.year_ago_growth_pct))}) vs year ago</small></li>`).join("")}</ul>${it.items.length > max ? `<p class="ei-note">and ${formatIntegerIN(it.items.length - max)} more; the ${formatIntegerIN(it.items.length)} are all in this review.</p>` : ""}` : "";
  const na = it.id === "decline" && it.notAssessed ? `<p class="ei-note">${formatIntegerIN(it.notAssessed)} product${it.notAssessed === 1 ? " has" : "s have"} no positive year-ago baseline and could not be assessed (not treated as zero).</p>` : "";
  const why = it.why ? `<p class="ei-note">${escapeHtml(it.why)}</p>` : "";
  const cls = it.state === "finding" ? "review" : it.state === "clear" ? "clear" : "unavailable";
  return `<li class="sx-rv-item" data-rv="${it.id}" data-state="${it.state}">
    <div class="sx-rv-head"><span class="ei-badge ei-badge-${cls}">${escapeHtml(REVIEW_STATE_LABELS[it.state])}</span><b>${escapeHtml(it.label)}</b><span class="sx-rv-count">${escapeHtml(lead)}</span></div>
    <p class="sx-rv-meta"><span>Threshold: ${escapeHtml(it.threshold)}</span><span>Basis: ${escapeHtml(it.basis)}</span><span>${escapeHtml(evidence)}</span><span>Review priority: ${escapeHtml(it.priority)}</span></p>
    ${why}${cands}${na}
    <p class="sx-rv-act"><a class="ei-text-link" href="${escapeHtml(it.link)}">Open in Sales</a>${retry && (it.state === "unavailable") ? ` <button type="button" class="mis-retry-btn" data-sales-retry="${REVIEW_SLOT[it.id]}">Retry</button>` : ""}</p></li>`;
}
function reviewListHtml(items, opts = {}) {
  const s = reviewSummary(items);
  const parts = [`${s.checks} checks`, `${s.finding} for review`, `${s.clear} with no findings`, ...(s.partial ? [`${s.partial} partial`] : []), `${s.unavailable} unavailable`, ...(s.loading ? [`${s.loading} loading`] : [])];
  return `<p class="ei-note sx-rv-sum">${escapeHtml(parts.join(" · "))}. Counts use different units (products, SKUs, partitions) and are not added. Unavailable and partial checks are never an all-clear.</p>
    <ul class="sx-rv">${items.map((it) => reviewItemHtml(it, opts)).join("")}</ul>`;
}
const reviewThr = () => ({ declinePct: SX.rv.declinePct, declineMinAbs: SX.rv.declineMinAbs });

// ---- History: trend review ---------------------------------------------------------------------------------------------------------

// ---- Territory (R8): ONE scoped model (period, as-of, comparison, filters) over ei_sales_territory ------------------------------------------------
// Same anatomy as Products: scope controls, a KPI strip, one register, and Insights / Attribution / Basis dialogs. The scope total, the leading row and the
// customer figures come from the server (group "all" and a value-ordered top request); gains, declines and counts come from the verified COMPLETE set.
// Nothing global is read from a paginated page, and distinct customer counts are never added across rows.
const TERR_SLOTS = new Set(["terr", "tscope", "ttop", "tfull"]);
const TERR_NOUN = { region: "region", assigned_godown: "godown", state: "state or UT", district: "district", area: "area", debtor_type: "debtor type", selling_region: "selling region", selling_godown: "selling godown", category: "category", subcategory: "subcategory", group: "group", subgroup: "subgroup", product: "product", sku: "SKU", month: "month" };
// The next geographical level a row can be opened into (besides products). Valid parent-child steps only; Debtor type is independent of geography.
const TERR_CHILD = { region: "state", state: "district", district: "area", assigned_godown: "district", selling_region: "selling_godown", debtor_type: "region" };
const TERR_SORTS = Object.freeze([
  { value: "value_desc", label: "Highest value" }, { value: "value_asc", label: "Lowest value" }, { value: "key", label: "Name / month" },
  { value: "gain_desc", label: "Largest gain", complete: true }, { value: "gain_asc", label: "Largest decline", complete: true },
  { value: "growth_desc", label: "Highest growth %", complete: true }, { value: "growth_asc", label: "Lowest growth %", complete: true },
]);
const terrSortNeedsComplete = (s) => !!TERR_SORTS.find((o) => o.value === s)?.complete;
// Growth orders and the trend filter need every matching row, so they ask the server for the complete set and order it here; value and name orders are the server's.
const terrClientRows = () => terrSortNeedsComplete(SX.terr.sort) || !!SX.terr.fTrend || !!SX.terr.fPerf;
const terrSortServer = () => (terrSortNeedsComplete(SX.terr.sort) ? "value_desc" : SX.terr.sort);
// Territory views (the Products / History tab pattern): what the rows are. The Show control in the scope row picks the level inside the view.
const TERR_KINDS = Object.freeze([
  { value: "assigned", label: "Customer territory", short: "Customers", first: "region", tip: "Where customers are assigned (current valid KYC)" },
  { value: "selling", label: "Selling location", short: "Selling", first: "selling_region", tip: "Where the sale was billed" },
  { value: "product", label: "Product", short: "Product", first: "product", tip: "Which products sold, by hierarchy level" },
  { value: "time", label: "Monthly", short: "Monthly", first: "month", tip: "Sales month by month in the period" },
]);
const terrKindNow = () => territoryGroupKind(SX.terr.group) || "assigned";
const terrAnchor = () => SX.anchor || SX.terr.pin || "";
const terrScope = (extra) => ({ group: SX.terr.group, period: SX.terr.period, from: SX.terr.from, to: SX.terr.to, anchor: terrAnchor(), filters: terrFilters(true), ...extra });
const terrGroupLabel = (g = SX.terr.group) => (TERRITORY_GROUPS.find((x) => x.value === g) || {}).label || "Group";
const terrNoun = (g = SX.terr.group) => TERR_NOUN[g] || "row";
const terrPeriodLabel = () => (TERRITORY_PERIODS.find((x) => x.value === SX.terr.period) || {}).label || "Period";
let TERR_ROWS = [];
const TERR_INFO = {
  scope: { note: "Every figure, row and export on this page follows the as-of date, period, comparison and filters shown above.", detail: "Month to date starts on the 1st of the as-of month. Selling region and godown are where the sale was billed; Customer territory (region, godown, state, district, area, debtor type) is each customer's current valid active KYC. They are independent filters, and the selling godown is not necessarily the customer's assigned godown. Search narrows the register only." },
  salesValue: { note: "Billed sales after returns for the whole scope, including sales not yet resolved to a territory.", detail: "Server scope total (signed billed amount). A missing source amount is shown as Not recorded, never as zero. Unresolved customers stay in this total and appear as their own row." },
  change: { note: "How much the scope's sales changed against the compared period, and by what percentage.", detail: "Same dates one year earlier, or the period just before. Growth needs a positive earlier value; otherwise it is Not comparable, not zero." },
  leader: { note: "The row with the highest sales value in the scope, and its share of all sales.", detail: "Taken from a server-ranked request over the whole scope that ignores the register search. Unresolved rows are never named as the leader. The share is the server's signed contribution." },
  gain: { note: "The largest rise in sales value against the compared period.", detail: "Largest positive change among resolved rows with sales in both periods, from the complete matching set. If the set is too large to verify it is not shown." },
  customers: { note: "Customers linked to a debtor record who bought in this period, across the whole scope.", detail: "Distinct mapped canonical debtor IDs with a positive quantity or value. This is a scope figure from the server: customer counts of individual rows overlap and are never added together. Sales not yet linked to a debtor record are not counted." },
  perf: { note: "How the row's growth compares with the growth of the whole scope.", detail: "Ahead of scope: non-declining sales (including no change) with growth at least as high as the whole scope, using zero as the minimum benchmark. Behind scope: non-declining sales below positive scope growth. Declining: sales fell, even if the scope fell faster. Not comparable: no valid row growth or no valid scope growth for a non-declining row; its own Growth remains visible. A viewing rule, not a target. Counts and the filter use the complete matching set." },
  share: { note: "Each row's sales value as a percentage of the total in the same scope, before any search.", detail: "Signed server figure; returns can make it negative. It uses the eligible total before assigned-territory filters, so a filtered view shows its share of the broader scope." },
  status: { note: "Growing, Declining, No change, Not comparable or No sales this period.", detail: "Not comparable means the earlier period has no positive sales to compare with. No sales this period means the row sold only in the compared period." },
};
const terrCurNum = (r, k, word = "Not recorded") => { const c = prdCur(r); return c ? qty(c[k], word) : prdNoCur; };
const signedDelta = (v) => (hasValue(v) ? `${Number(v) > 0 ? "+" : ""}${formatCurrencyINR(v)}` : "Not available");
// ---- complete-set access -------------------------------------------------------------------------------------------------------------
function terrFull() {
  const r = SX.res.tfull;
  if (SX.terr.group === "month") return { ok: false, status: "na", message: "" };
  if (r.status !== "ok") return { ok: false, status: r.status, message: r.message };
  if (!isCompleteSet(r.data)) return { ok: false, status: "incomplete", message: setNotComplete(r.data) };
  return { ok: true, rows: r.data.rows };
}
function terrFullWait() {
  const f = terrFull();
  if (f.ok) return null;
  if (f.status === "na") return `<span class="prd-na">Not applicable to months</span>`;
  if (f.status === "idle" || f.status === "loading") return `<span class="prd-wait" role="status">Loading…</span>`;
  const msg = f.status === "incomplete" ? "Not available for this scope" : f.status === "timeout" ? "Took longer than the server allows" : f.status === "denied" ? "Not permitted" : "Not available";
  return `<span class="prd-na">${escapeHtml(msg)}</span>${f.status === "incomplete" ? ` <small>${escapeHtml(f.message)}</small>` : f.status === "denied" ? "" : ` <button type="button" class="mis-retry-btn" data-sales-retry="tfull">Retry</button>`}`;
}
// ---- KPI strip -----------------------------------------------------------------------------------------------------------------------
// Growth of the whole scope against the compared period: the server's figure for the "all" request (null when it has no positive earlier value).
function terrScopeGrowth() {
  const sc = SX.res.tscope;
  const row = sc.status === "ok" ? (sc.data.rows || [])[0] : null;
  const v = row ? row[prdCmpField(SX.terr.cmp).g] : null;
  return hasValue(v) ? Number(v) : null;
}
const terrPerfOf = (r) => terrPerfKey(r, SX.terr.cmp, terrScopeGrowth());
const terrPerfLabel = (key) => (TERR_PERF.find((p) => p.key === key) || {}).label || "";
const terrPerfChip = (key) => (key === "unresolved" ? `<span class="terr-pf terr-pf-nc">Unresolved</span>` : `<span class="terr-pf terr-pf-${key}"><i aria-hidden="true"></i>${escapeHtml(terrPerfLabel(key))}</span>`);
// ---- headline tiles: few words, large figures --------------------------------------------------------------------------------------------
function terrKpisHtml() {
  const sc = SX.res.tscope;
  if (sc.status === "needs-input") return "";
  const wait = sxState(sc, "Territory figures", "tscope");
  if (wait) return wait;
  const d = sc.data;
  if (d.coverage === "NO_MAPPED_DATA") return `<div class="ei-state ei-state-unavailable" role="status">No mapped sales data is available, so no figures are shown.</div>`;
  const row = (d.rows || [])[0] || null;
  const c = measureOf(row, "current");
  const cur = periodOf(d, "CURRENT");
  const f = prdCmpField(SX.terr.cmp);
  const cmpP = periodOf(d, f.m === "year_ago" ? "YEAR_AGO" : "PRECEDING");
  const noun = terrNoun();
  const nameBtn = (name) => `<button type="button" class="prd-kname" aria-expanded="false" title="${escapeHtml(name)}" aria-label="${escapeHtml(`${name}. Show the full name`)}">${escapeHtml(name)}</button>`;
  const t = SX.res.ttop;
  const top = t.status === "ok" ? prdTopShare(t.data.rows, 1) : null;
  const tw = t.status === "ok" ? null : t.status === "idle" || t.status === "loading" ? `<span class="prd-wait" role="status">Loading…</span>` : `<span class="prd-na">Not available</span> <button type="button" class="mis-retry-btn" data-sales-retry="ttop">Retry</button>`;
  const lead = top && top.rows[0] ? top.rows[0] : null;
  const full = terrFull();
  const st = full.ok ? prdCompleteStats(full.rows, SX.terr.cmp) : null;
  const gainName = st && st.gain ? st.gain.label || String(st.gain.key) : "";
  const g = row && hasValue(row[f.g]) ? Number(row[f.g]) : null;
  const gDir = g === null ? "" : g > 0 ? "up" : g < 0 ? "down" : "flat";
  const growthChip = g === null ? `<span class="terr-sub">No comparison</span>` : `<span class="prd-st prd-st-${gDir}">${prdDirIcon(g > 0 ? "growing" : g < 0 ? "declining" : "nochange", 14)}<b>${escapeHtml(pct(g))}</b></span><span class="terr-sub">${row && hasValue(row[f.d]) ? `${escapeHtml(signedDelta(row[f.d]))} vs ${escapeHtml(f.short.toLowerCase())}` : ""}</span>`;
  const salesInfo = { note: TERR_INFO.salesValue.note, detail: `${TERR_INFO.salesValue.detail} Current period: ${periodSpan(cur)}. Compared period: ${periodSpan(cmpP)}. ${TERR_INFO.change.detail}` };
  const cells = [
    prdKpi("Sales value", c ? escapeHtml(signedMoney(c.sales_value, "Not recorded")) : "No sales recorded", growthChip, salesInfo),
    prdKpi(SX.terr.group === "month" ? "Highest month" : `Leading ${noun}`, top ? (lead ? nameBtn(lead.label || String(lead.key)) : "None") : tw, top && lead ? `<span class="prd-kdelta">${escapeHtml(contributionText(lead.contribution_pct))}</span> of sales` : "", TERR_INFO.leader),
    prdKpi("Largest gain", SX.terr.group === "month" ? `<span class="prd-na">Not applicable to months</span>` : st ? (st.gain ? nameBtn(gainName) : "None") : terrFullWait(), st && st.gain ? `<span class="prd-kdelta prd-st-up">${escapeHtml(signedDelta(st.gain[f.d]))}</span>` : "", TERR_INFO.gain),
    prdKpi("Purchasing customers", c && hasValue(c.purchasing_customers) ? escapeHtml(formatIntegerIN(c.purchasing_customers)) : "Not recorded", c && hasValue(c.mapped_customers) ? `of ${escapeHtml(formatIntegerIN(c.mapped_customers))} mapped` : "", TERR_INFO.customers),
  ];
  return `<section class="sd-panel sd-sum prd-kpis terr-kpis" role="group" aria-label="Territory figures"><div class="sd-sum-body">${cells.join("")}</div></section>`;
}
// Attribution limits that need management attention: one badge on the Attribution button (the details are in its dialog). Assigned groupings only, where
// unresolved customers become their own row; the scope total always includes them.
function terrAttnInfo() {
  const sc = SX.res.tscope;
  if (sc.status !== "ok" || territoryGroupKind(SX.terr.group) !== "assigned") return null;
  const cur = periodOf(sc.data, "CURRENT");
  const cov = cur && cur.coverage_pct && typeof cur.coverage_pct === "object" ? cur.coverage_pct : null;
  if (!cov) return null;
  const cls = cov.absolute_sales_classified, att = cov.absolute_sales_attributed;
  const bits = [];
  let badge = "";
  if (!hasValue(cls)) { bits.push("Classification coverage is undefined for this scope."); badge = "?"; }
  else if (Number(cls) < 100) { bits.push(`${formatNumberIN(cls)}% of absolute sales is classified by current KYC; the rest stays in the total as unresolved rows.`); badge = `${formatNumberIN(cls)}%`; }
  if (hasValue(att) && Number(att) < 100) { bits.push(`${formatNumberIN(att)}% is attributed to a customer.`); if (!badge) badge = `${formatNumberIN(att)}%`; }
  return bits.length ? { badge, text: bits.join(" ") } : null;
}
function terrAttrBtnHtml() {
  const a = terrAttnInfo();
  return `${GLYPH("layers", 16)}<span>Attribution</span>${a ? `<b class="terr-badge" title="${escapeHtml(a.text)}">${escapeHtml(a.badge)}</b>` : ""}`;
}
// Performance pills: how many rows are ahead of, behind or below the whole scope. Counts come from the verified complete set; a pill filters the register.
function terrPerfHtml() {
  if (SX.terr.group === "month") return "";
  const full = terrFull();
  if (!full.ok) return "";
  const k = terrPerfCounts(full.rows, SX.terr.cmp, terrScopeGrowth());
  const on = SX.terr.fPerf;
  const pill = (key, label, n, cls) => `<button type="button" class="terr-pill${on === key ? " is-on" : ""} ${cls}" data-terr-perf="${key}" aria-pressed="${on === key}"${n === 0 ? " disabled" : ""}><i aria-hidden="true"></i><span>${escapeHtml(label)}</span><b>${formatIntegerIN(n)}</b></button>`;
  return `<div class="terr-perf" role="group" aria-label="Performance against the whole scope">${TERR_PERF.map((p) => pill(p.key, terrPerfLabel(p.key), k[p.key], `terr-pf-${p.key}`)).join("")}${k.unresolved ? `<span class="terr-pill-note" title="Sales not resolved to a group stay in the total and are not rated">+ ${formatIntegerIN(k.unresolved)} unresolved</span>` : ""}</div>`;
}
// ---- level and drill path --------------------------------------------------------------------------------------------------------------
function terrSnapshot() {
  return { group: SX.terr.group, groupLabel: terrGroupLabel(), assigned: { ...SX.terr.assigned }, region: SX.region, godown: SX.godown, hier: { ...SX.hier }, product: SX.hist.product, sku: SX.hist.sku, itemName: SX.hist.itemName };
}
// One navigator for what the rows are: a single button names the current view and level and opens a grouped menu of every level. The drill path
// (Back and the crumbs) sits beside it; the scope controls (As of, Period, Compare with) stay in the shared scope row.
function terrNavHtml() {
  const kind = TERR_KINDS.find((k) => k.value === terrKindNow());
  const open = !!SX.terr.menuOpen;
  const groups = TERR_KINDS.map((k) => `<div class="terr-menu-g" role="group" aria-label="${escapeHtml(k.label)}"><p class="terr-menu-h">${escapeHtml(k.label)}<small>${escapeHtml(k.tip)}</small></p>${TERRITORY_GROUPS.filter((g) => g.kind === k.value).map((g) => `<button type="button" role="option" class="terr-opt${g.value === SX.terr.group ? " is-on" : ""}" data-terr-level="${g.value}" aria-selected="${g.value === SX.terr.group}" tabindex="-1"><span>${escapeHtml(g.label)}</span>${g.value === SX.terr.group ? ICON_CHECK : ""}</button>`).join("")}</div>`).join("");
  const here = kind.value === "time" ? "" : `<span class="terr-nav-sep" aria-hidden="true">›</span><b>${escapeHtml(terrGroupLabel())}</b>`;
  return `<div class="terr-nav"><button type="button" class="terr-nav-btn" id="terrNavBtn" aria-haspopup="listbox" aria-expanded="${open}" aria-controls="terrMenu" aria-label="Rows shown: ${escapeHtml(kind.label)}, ${escapeHtml(terrGroupLabel())}. Change"><span class="terr-nav-k">${escapeHtml(kind.label)}</span>${here}${ICON_CHEV}</button><div class="terr-menu" id="terrMenu" role="listbox" aria-label="Rows to show"${open ? "" : " hidden"}>${groups}</div></div>`;
}
function terrLevelHtml() {
  const trail = SX.terr.trail;
  const gl = terrGroupLabel();
  const nav = terrNavHtml();
  if (!trail.length) return nav;
  const items = [`<button type="button" class="terr-crumb" data-terr-back="0" title="Return to all ${escapeHtml(trail[0].snap.groupLabel.toLowerCase())}">All ${escapeHtml(trail[0].snap.groupLabel.toLowerCase())}</button>`];
  trail.forEach((t, k) => items.push(k < trail.length - 1 ? `<button type="button" class="terr-crumb" data-terr-back="${k + 1}" title="Return to ${escapeHtml(t.label)}">${escapeHtml(t.label)}</button>` : `<span class="terr-crumb is-here" title="${escapeHtml(t.label)}">${escapeHtml(t.label)}</span>`));
  items.push(`<span class="terr-crumb is-level" aria-current="location">${escapeHtml(gl)}</span>`);
  return `${nav}<div class="terr-path"><button type="button" class="terr-back" data-terr-back="${trail.length - 1}" aria-label="Back to ${escapeHtml(trail.length > 1 ? trail[trail.length - 2].label : `all ${trail[0].snap.groupLabel.toLowerCase()}`)}">${GLYPH("chevron-left", 16)}<span>Back</span></button><nav class="terr-crumbs" aria-label="Drill path"><ol>${items.map((x) => `<li>${x}</li>`).join("")}</ol></nav></div>`;
}
function terrRestore(idx) {
  const t = SX.terr.trail[idx];
  if (!t) return;
  const s = t.snap;
  closeRecordDetails({ restoreFocus: false, fromPop: true });
  SX.terr.trail = SX.terr.trail.slice(0, idx);
  SX.terr.group = s.group; SX.terr.assigned = { ...s.assigned }; SX.region = s.region; SX.godown = s.godown; SX.hier = { ...s.hier };
  SX.hist.product = s.product; SX.hist.sku = s.sku; SX.hist.itemName = s.itemName;
  SX.notice = "";
  sxInvalidateFilterDependents();
  renderSalesFilters(); renderSalesScope(); renderSalesViewShell();
  sxEnsureView();
}
function terrDrillRow(i, mode = "next") {
  const row = TERR_ROWS[Number(i)];
  const group = SX.res.terr.data?.group || SX.terr.group;
  const patch = territoryDrill(group, row, SX.tdims, SX.res.dims.status === "ok" ? { ...SX.res.dims.data, godowns: SX.tdims?.godowns || SX.res.dims.data?.godowns } : null);
  if (!patch || (mode === "sub" && !TERR_CHILD[group])) { closeRecordDetails({ restoreFocus: false, fromPop: true }); SX.notice = "This row cannot be opened further (unresolved, month, or lookups not loaded)."; renderSalesNotice(); return; }
  if (mode === "sub") patch.nextGroup = TERR_CHILD[group];
  const label = row.label || String(row.key);
  const keep = [...SX.terr.trail, { snap: terrSnapshot(), label }];
  closeRecordDetails({ restoreFocus: false, fromPop: true });
  sxApplyPatch(patch, { view: "territory", notice: `Opened ${label}: ${terrGroupLabel(patch.nextGroup).toLowerCase()} within it are shown. Use Back or the path to return to the broader scope.` });
  SX.terr.trail = keep;
  renderTerr("level");
}
// ---- register ------------------------------------------------------------------------------------------------------------------------
function terrRegCols() {
  const f = prdCmpField(SX.terr.cmp);
  const growthText = (r) => { const s = prdStatus(r, SX.terr.cmp); return s === "growing" || s === "declining" || s === "nochange" ? pct(r[f.g]) : PRD_STATUS_LABELS[s]; };
  const name = { label: terrGroupLabel(), text: (r) => r.label || (r.key === null || r.key === undefined ? "Unresolved" : String(r.key)), csv: (r) => r.label ?? (r.key === null || r.key === undefined ? "Unresolved" : r.key) };
  const val = { label: "Sales value", num: true, text: (r) => { const c = prdCur(r); return c ? signedMoney(c.sales_value, "Not recorded") : prdNoCur; } };
  const share = { label: "Share of sales", num: true, title: TERR_INFO.share.note, text: (r) => (prdCur(r) ? contributionText(r.contribution_pct) : prdNoCur), html: (r) => (prdCur(r) ? prdShareHtml(r.contribution_pct) : escapeHtml(prdNoCur)) };
  // Growth: the direction mark and percentage, with the signed change beneath (a note, not a figure of its own).
  const growth = { label: "Growth", num: true, title: `Against ${f.name}`, text: growthText, attr: (r) => ` data-prd-status="${prdStatus(r, SX.terr.cmp)}"`, html: (r) => {
    const s = prdStatus(r, SX.terr.cmp); const dd = PRD_STATUS_DIRECTION[s];
    const sub = prdCur(r) && hasValue(r[f.d]) ? `<div class="ei-cell-sub">${escapeHtml(signedDelta(r[f.d]))}</div>` : "";
    return `${dd ? `<span class="prd-st prd-st-${dd}">${prdDirIcon(s, 13)}<span>${escapeHtml(growthText(r))}</span></span>` : escapeHtml(growthText(r))}${sub}`;
  } };
  const perf = { label: "Performance", title: TERR_INFO.perf.note, text: (r) => (r.key === null || r.key === undefined ? "Unresolved" : terrPerfLabel(terrPerfOf(r))), html: (r) => terrPerfChip(r.key === null || r.key === undefined ? "unresolved" : terrPerfOf(r)) };
  const customers = { label: "Purchasing customers", num: true, opt: true, mid: true, text: (r) => { const c = prdCur(r); return c ? (hasValue(c.purchasing_customers) ? formatIntegerIN(c.purchasing_customers) : "Not recorded") : prdNoCur; } };
  const opt = (label, k, word) => ({ label, num: true, opt: true, text: (r) => terrCurNum(r, k, word) });
  return [name, val, share, growth, perf, customers, opt("Billed packages", "billed_packages"),
    { label: "Average value per package", num: true, opt: true, text: (r) => (prdCur(r) ? money(r.asp_billed_package, "Not available") : prdNoCur) },
    opt("Actual packages", "actual_packages"),
    { label: "Absolute sales value", num: true, opt: true, text: (r) => { const c = prdCur(r); return c ? signedMoney(c.absolute_sales_value, "Not recorded") : prdNoCur; } },
    opt("Observed days", "observed_days")];
}
// Complete-set order and the trend / performance filters, in the browser, for the register and its export only.
function terrViewRows(rows) {
  let o = rows;
  if (terrSortNeedsComplete(SX.terr.sort)) o = prdSortComplete(rows, SX.terr.sort, SX.terr.cmp);
  if (SX.terr.fTrend) o = o.filter((r) => prdStatus(r, SX.terr.cmp) === SX.terr.fTrend);
  if (SX.terr.fPerf) { const sg = terrScopeGrowth(); o = o.filter((r) => terrPerfKey(r, SX.terr.cmp, sg) === SX.terr.fPerf); }
  return o;
}
function terrRegisterRows() {
  const res = SX.res.terr;
  if (res.status !== "ok") return { res, rows: null };
  const d = res.data;
  const all = Array.isArray(d.rows) ? d.rows : [];
  if (terrClientRows()) {
    if (!isCompleteSet(d)) return { res, rows: null, incomplete: setNotComplete(d) };
    const sorted = terrViewRows(all);
    return { res, rows: sorted.slice(0, SX.terr.shown), all: sorted.length, client: true };
  }
  return { res, rows: all, all: d.total, client: false };
}
function terrRegHtml() {
  const rr = terrRegisterRows();
  if (rr.incomplete) return `<div class="ei-state ei-state-unavailable" role="status">${escapeHtml(rr.incomplete)}</div>`;
  if (!rr.rows) return sxState(rr.res, "Territory sales", "terr") || "";
  const d = rr.res.data;
  if (d.coverage === "NO_MAPPED_DATA") return `<div class="ei-state ei-state-unavailable" role="status">No mapped sales data is available.</div>`;
  const group = d.group || SX.terr.group;
  if (!rr.rows.length) return `<div class="ei-state ei-state-unavailable" role="status">${SX.terr.fPerf ? `No rows are rated "${escapeHtml(terrPerfLabel(SX.terr.fPerf))}".` : SX.terr.fTrend ? `No rows are ${PRD_STATUS_LABELS[SX.terr.fTrend].toLowerCase()} against ${labelOf(Object.fromEntries(CMP_OPTIONS), SX.terr.cmp).toLowerCase()}.` : SX.terr.search ? `No rows match "${escapeHtml(SX.terr.search)}".` : "The server returned no rows for these filters."}</div>`;
  TERR_ROWS = rr.rows;
  const cols = terrRegCols();
  const canDrill = group !== "month";
  const toRegions = group === "product" || group === "sku" || territoryGroupKind(group) === "product";
  const nextLabel = TERR_CHILD[group] ? terrGroupLabel(TERR_CHILD[group]) : toRegions ? "Regions" : "Products";
  const head = cols.map((c, k) => thx(c.label, { num: !!c.num, opt: !!c.opt, mid: !!c.mid, title: k === 0 && canDrill ? `Select a name to open ${nextLabel}; select anywhere else on a row for its details` : c.title || "" })).join("");
  const body = rr.rows.map((r, i) => {
    const resolved = r.key !== null && r.key !== undefined;
    const acts = resolved && canDrill ? `<div class="prd-act" data-card-skip><button type="button" class="sx-detail-btn" data-terr-drill="${i}">${group === "product" || group === "sku" || territoryGroupKind(group) === "product" ? "Open regions" : "Open products"}</button>${TERR_CHILD[group] ? `<button type="button" class="sx-detail-btn" data-terr-sub="${i}">Open ${escapeHtml(terrGroupLabel(TERR_CHILD[group]))}</button>` : ""}</div>` : "";
    const tds = cols.map((c, k) => {
      if (k === 0) return `<td>${resolved && canDrill && !isPhoneCards() ? `<button type="button" class="terr-name" data-terr-go="${i}" title="${escapeHtml(`Open ${nextLabel} for ${classPath(r) || r.label || r.key}`)}">${sdPathHtml(r)}${escapeHtml(r.label || String(r.key))}</button>` : territoryRowName(r)}${acts}</td>`;
      return `<td class="${[c.num ? "num" : "", c.opt ? "ei-opt" : "", c.mid ? "terr-mid" : ""].filter(Boolean).join(" ")}"${c.attr ? c.attr(r) : ""}>${c.html ? c.html(r, i) : escapeHtml(c.text(r, i))}</td>`;
    }).join("");
    return `<tr class="prd-row" data-terr-row="${i}" tabindex="0" aria-haspopup="dialog">${tds}</tr>`;
  }).join("");
  const more = rr.client ? moreHtml("terrc", { loading: false, error: "", done: rr.rows.length >= rr.all }) : moreHtml("terr", sxMoreState("terr"));
  return `<div class="ei-table-wrap"><table class="ei-table ei-detail-table" aria-label="Territory ranking"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>${more}</div>${exportNote()}`;
}
function terrCountUpdate() {
  const el = $("terrRowCount");
  if (!el) return;
  const rr = terrRegisterRows();
  if (!rr.rows) { el.textContent = ""; el.removeAttribute("title"); return; }
  const total = rr.all ?? rr.rows.length;
  el.textContent = `${formatIntegerIN(rr.rows.length)} of ${formatIntegerIN(total)}`;
  let t = `${formatIntegerIN(rr.rows.length)} of ${formatIntegerIN(total)} rows listed${SX.terr.search ? " (matching the search)" : ""}.`;
  if (rr.client) t += " Showing the complete matching set in the chosen order.";
  t += " The row count spans the current, previous and year-ago periods, so it can include rows that sold only in a compared period.";
  el.title = t;
}
// ---- Insights, attribution and basis dialogs --------------------------------------------------------------------------------------------
function terrSideHtml() {
  const f = prdCmpField(SX.terr.cmp);
  const noun = terrNoun();
  const group = SX.terr.group;
  const topBody = () => {
    const t = SX.res.ttop;
    if (group === "month") return `<p class="ei-note">Ranking is not applicable to months.</p>`;
    if (t.status === "idle" || t.status === "loading") return `<p class="ei-note" role="status">Loading…</p>`;
    if (t.status !== "ok") return `<p class="ei-note">Not available. <button type="button" class="mis-retry-btn" data-sales-retry="ttop">Retry</button></p>`;
    const top = prdTopShare(t.data.rows, 5);
    if (!top.count) return `<p class="ei-note">No ${noun} rows with sales in this scope.</p>`;
    return prdList(top.rows, { fig: (r) => signedMoney(prdCur(r).sales_value), sub: (r) => `${contributionText(r.contribution_pct)} of sales` }) + `<p class="ei-note">Ranked by sales value over the whole scope, ignoring the register search. Shares are signed server figures.${top.count < 5 ? ` Only ${top.count} valid row${top.count === 1 ? "" : "s"} in this scope.` : ""}</p>`;
  };
  const full = terrFull();
  const st = full.ok ? prdCompleteStats(full.rows, SX.terr.cmp) : null;
  const wait = terrFullWait();
  const listBody = (list, none) => (st ? (list.length ? prdList(list.slice(0, 5), { fig: (r) => signedDelta(r[f.d]), sub: (r) => (hasValue(r[f.g]) ? `${pct(r[f.g])} growth` : "Growth % not comparable") }) : `<p class="ei-note">${none}</p>`) : `<p class="ei-note">${wait || ""}</p>`);
  const sc = SX.res.tscope.status === "ok" ? SX.res.tscope.data : null;
  const rng = sc ? `<p class="ei-note">Current ${escapeHtml(periodSpan(periodOf(sc, "CURRENT")))} against ${escapeHtml(periodSpan(periodOf(sc, f.m === "year_ago" ? "YEAR_AGO" : "PRECEDING")))}.</p>` : "";
  const cnts = st ? `<ul class="prd-stcounts">${["growing", "declining", "nochange", "notcomparable", "comparison_only", "unavailable"].map((k) => `<li><span class="prd-st${PRD_STATUS_DIRECTION[k] ? ` prd-st-${PRD_STATUS_DIRECTION[k]}` : ""}">${prdDirIcon(k, 14)}<span>${escapeHtml(PRD_STATUS_LABELS[k])}</span></span><b>${formatIntegerIN(st.statuses[k])}</b></li>`).join("")}<li><span class="prd-st"><span>Unresolved</span></span><b>${formatIntegerIN(st.unresolved)}</b></li></ul>` : `<p class="ei-note">${wait || ""}</p>`;
  // Customer reach: each row's own distinct count, ranked; the counts overlap between rows and are never added.
  const reach = st ? full.rows.filter((r) => r.key !== null && r.key !== undefined && prdCur(r) && hasValue(prdCur(r).purchasing_customers)).sort((a, b) => Number(prdCur(b).purchasing_customers) - Number(prdCur(a).purchasing_customers) || String(a.label ?? "").localeCompare(String(b.label ?? ""))) : [];
  const reachBody = !st ? `<p class="ei-note">${wait || ""}</p>` : reach.length ? prdList(reach.slice(0, 5), { fig: (r) => `${formatIntegerIN(prdCur(r).purchasing_customers)} customers`, sub: (r) => (hasValue(prdCur(r).mapped_customers) ? `of ${formatIntegerIN(prdCur(r).mapped_customers)} mapped` : "mapped count not recorded") }) + `<p class="ei-note">Each count is distinct within its own row. Counts overlap between rows, so they are not added up.</p>` : `<p class="ei-note">No customer counts were recorded for these rows.</p>`;
  const panels = [sdPanel("Leading rows", TERR_INFO.leader, topBody())];
  if (group !== "month") panels.push(sdPanel("Largest gains", TERR_INFO.gain, listBody(st ? st.gains : [], "No rise against the compared period.") + `<p class="ei-note">Ranked by change in sales value against ${escapeHtml(f.name)}, not by growth %. Rows with no sales this period and unresolved rows are left out.</p>`), sdPanel("Largest declines", TERR_INFO.gain, listBody(st ? st.declines : [], "No decline against the compared period.")), sdPanel("Trend counts", TERR_INFO.status, cnts + rng), sdPanel("Customer reach", TERR_INFO.customers, reachBody));
  return panels.join("");
}
function terrBasisDialogHtml() {
  const sc = SX.res.tscope.status === "ok" ? SX.res.tscope.data : null;
  const cur = sc ? periodOf(sc, "CURRENT") : null;
  const kind = territoryGroupKind(SX.terr.group);
  const basis = kind === "assigned" ? "Assigned by current valid active KYC; KYC edits can move historical sales between groups." : kind === "selling" ? "Selling geography from the transaction itself." : kind === "product" ? "Product hierarchy from the current Sales master." : "Current period only.";
  return `<p class="prd-kicker">This view</p><p class="ei-note">${escapeHtml(basis)}${cur ? ` ${escapeHtml(attrSummaryLine(cur))}.` : ""}</p>
    ${territoryBasisHtml()}<p class="prd-kicker">Definitions</p><ul class="hx-basis-list">${BASIS.territory.map((l) => `<li><span>${escapeHtml(l)}</span></li>`).join("")}</ul>`;
}
function terrOpenPanel(kind, trigger) {
  if (kind === "attr") {
    const sc = SX.res.tscope;
    const cur = sc.status === "ok" ? periodOf(sc.data, "CURRENT") : null;
    openPanelDialog({ title: "Attribution coverage", trigger, wide: true, hostHtml: sc.status === "ok" ? attributionHtml(cur) : `<p class="ei-note">${sc.status === "idle" || sc.status === "loading" ? "Loading…" : "Not available for this scope."}</p>` });
  } else if (kind === "basis") openPanelDialog({ title: "Basis and limits", trigger, hostHtml: terrBasisDialogHtml() });
  else { openPanelDialog({ title: "Insights", trigger, wide: true, hostHtml: `<div id="terrSide" class="prd-side"></div>` }); renderTerr("side"); terrEnsure(); }
}
// A row opens its details and actions in the in-page dialog (the table itself carries no per-row buttons).
function terrOpenRow(tr) {
  const i = Number(tr.getAttribute("data-terr-row"));
  const row = TERR_ROWS[i];
  if (!row) return;
  const group = SX.res.terr.data?.group || SX.terr.group;
  const resolved = row.key !== null && row.key !== undefined;
  const c = prdCur(row);
  const sc = SX.res.tscope.status === "ok" ? SX.res.tscope.data : null;
  const cmpTile = (o) => {
    const f = prdCmpField(o.value);
    const b = measureOf(row, f.m);
    const has = c && hasValue(row[f.d]);
    const gr = c && hasValue(row[f.g]) ? pct(row[f.g]) : "Growth not comparable";
    const pr = sc ? periodSpan(periodOf(sc, o.value === "year_ago" ? "YEAR_AGO" : "PRECEDING")) : "";
    const sk = prdStatus(row, o.value);
    return `<div class="prd-cmp${o.value === SX.terr.cmp ? " is-selected" : ""}"><span class="prd-cmp-l">${escapeHtml(o.label)}${o.value === SX.terr.cmp ? " (selected)" : ""}</span>${pr && pr !== "-" ? `<small class="prd-cmp-r">${escapeHtml(pr)}</small>` : ""}<b>${escapeHtml(b ? signedMoney(b.sales_value, "Not recorded") : "No sales in that period")}</b><small class="prd-st${PRD_STATUS_DIRECTION[sk] ? ` prd-st-${PRD_STATUS_DIRECTION[sk]}` : ""}">${prdDirIcon(sk, 13)}<span>${escapeHtml(has ? `${signedDelta(row[o.value === "year_ago" ? "year_ago_delta" : "preceding_delta"])} change · ${gr}` : gr)} · ${escapeHtml(PRD_STATUS_LABELS[sk])}</span></small></div>`;
  };
  const li = (l, v) => `<li><span>${escapeHtml(l)}</span><strong>${escapeHtml(v)}</strong></li>`;
  const measures = c ? [
    li("Sales value", signedMoney(c.sales_value, "Not recorded")), li("Share of sales", contributionText(row.contribution_pct)),
    li("Purchasing customers", hasValue(c.purchasing_customers) ? `${formatIntegerIN(c.purchasing_customers)}${hasValue(c.mapped_customers) ? ` of ${formatIntegerIN(c.mapped_customers)} mapped` : ""}` : "Not recorded"),
    li("Billed packages", qty(c.billed_packages, "Not recorded")), li("Actual packages", qty(c.actual_packages, "Not recorded")),
    li("Average value per billed package", money(row.asp_billed_package, "Not available")), li("Average value per actual package", money(row.asp_actual_package, "Not available")),
    li("Absolute sales value", signedMoney(c.absolute_sales_value, "Not recorded")), li("Observed days", hasValue(c.observed_days) ? formatIntegerIN(c.observed_days) : "Not recorded"),
  ].join("") : li("Sales value", prdNoCur);
  const go = (attr, icon, title, sub) => `<button type="button" class="prd-go" ${attr}="${i}"><span class="prd-go-i" aria-hidden="true">${GLYPH(icon, 18)}</span><span class="prd-go-t"><b>${title}</b><small>${sub}</small></span><span class="prd-go-c" aria-hidden="true">&rsaquo;</span></button>`;
  const child = TERR_CHILD[group];
  const toProducts = group === "product" || group === "sku" || territoryGroupKind(group) === "product";
  const gos = resolved && group !== "month"
    ? `${go("data-terr-drill", "layers", toProducts ? "Regions" : "Products", toProducts ? `Regions that sold this ${escapeHtml(terrNoun(group))}` : `Products sold in this ${escapeHtml(terrNoun(group))}`)}${child ? go("data-terr-sub", "external", escapeHtml(terrGroupLabel(child)), `${escapeHtml(terrGroupLabel(child))} within this ${escapeHtml(terrNoun(group))}`) : ""}`
    : "";
  const unresolvedNote = !resolved ? `<p class="prd-kicker">Attribution</p><p class="ei-note">These sales are not resolved to a group, so they cannot be opened further. They stay in the scope total.</p><div class="prd-gos"><button type="button" class="prd-go" data-terr-attr><span class="prd-go-i" aria-hidden="true">${GLYPH("alert-triangle", 18)}</span><span class="prd-go-t"><b>Attribution coverage</b><small>How much of the scope is attributed and classified</small></span><span class="prd-go-c" aria-hidden="true">&rsaquo;</span></button></div>` : "";
  const html = `<p class="prd-kicker">Compared with</p><div class="prd-cmps">${PRD_CMP.map(cmpTile).join("")}</div>
    <p class="prd-kicker">This period</p><ul class="hx-basis-list">${measures}</ul>
    ${unresolvedNote}${gos ? `<p class="prd-kicker">Go to</p><div class="prd-gos">${gos}</div>` : ""}`;
  openPanelDialog({ title: row.label || (resolved ? String(row.key) : "Unresolved"), trigger: tr, hostHtml: html });
}
function terrMenu(open, { focus = false } = {}) {
  SX.terr.menuOpen = !!open;
  renderTerr("level");
  if (open && focus) ($("terrMenu")?.querySelector('[aria-selected="true"]') || $("terrMenu")?.querySelector("[data-terr-level]"))?.focus?.({ preventScroll: true });
  else if (!open && focus) $("terrNavBtn")?.focus?.({ preventScroll: true });
}
function terrSetLevel(v) {
  SX.terr.menuOpen = false;
  if (!TERRITORY_GROUPS.some((g) => g.value === v) || v === SX.terr.group) { renderTerr("level"); $("terrNavBtn")?.focus?.({ preventScroll: true }); return; }
  SX.terr.group = v; SX.terr.trail = [];
  terrRegTop(); terrReset({ scope: false });
  renderSalesScope(); renderSalesToolExtra(); renderTerr("all");
  $("terrNavBtn")?.focus?.({ preventScroll: true });
  terrEnsure();
}
function terrAction(t) {
  const pf = t.closest("[data-terr-perf]");
  if (pf) { const k = pf.getAttribute("data-terr-perf"); SX.terr.fPerf = SX.terr.fPerf === k ? "" : k; terrRegChanged(); return true; }
  const lv = t.closest("[data-terr-level]");
  if (lv) { terrSetLevel(lv.getAttribute("data-terr-level")); return true; }
  const go = t.closest("[data-terr-go]");
  if (go) { const i = go.getAttribute("data-terr-go"); terrDrillRow(i, TERR_CHILD[SX.res.terr.data?.group || SX.terr.group] ? "sub" : "next"); return true; }
  if (t.closest("#terrNavBtn")) { terrMenu(!SX.terr.menuOpen, { focus: !SX.terr.menuOpen }); return true; }
  const sub = t.closest("[data-terr-sub]");
  if (sub) { terrDrillRow(sub.getAttribute("data-terr-sub"), "sub"); return true; }
  const dr = t.closest("[data-terr-drill]");
  if (dr) { terrDrillRow(dr.getAttribute("data-terr-drill"), "next"); return true; }
  const bk = t.closest("[data-terr-back]");
  if (bk) { terrRestore(Number(bk.getAttribute("data-terr-back"))); return true; }
  const at = t.closest("[data-terr-attr]");
  if (at) { terrOpenPanel("attr", at); return true; }
  const pb = t.closest("[data-terr-panel]");
  if (pb) { terrOpenPanel(pb.getAttribute("data-terr-panel"), pb); return true; }
  const rw = t.closest("tr[data-terr-row]");
  if (rw && !t.closest("a, button, input, select")) { terrOpenRow(rw); return true; }
  return false;
}
function terrKeys(ev) {
  if (SX.terr.menuOpen && ev.key === "Escape" && ev.target.closest?.(".terr-nav")) { ev.preventDefault(); ev.stopPropagation(); terrMenu(false, { focus: true }); return true; }
  const opt = ev.target.closest?.("#terrMenu [data-terr-level]");
  if (opt && ["ArrowUp", "ArrowDown", "Home", "End"].includes(ev.key)) {
    const opts = [...$("terrMenu").querySelectorAll("[data-terr-level]")];
    const i = opts.indexOf(opt);
    const n = ev.key === "Home" ? 0 : ev.key === "End" ? opts.length - 1 : (i + (ev.key === "ArrowDown" ? 1 : -1) + opts.length) % opts.length;
    ev.preventDefault();
    opts[n].focus();
    return true;
  }
  const row = ev.target.closest?.("tr[data-terr-row]");
  if (row && (ev.key === "Enter" || ev.key === " ") && ev.target === row) { ev.preventDefault(); terrOpenRow(row); return true; }
  return false;
}
// A click outside the navigator closes its menu.
document.addEventListener("click", (ev) => { if (SX.terr.menuOpen && !ev.target.closest?.(".terr-nav")) terrMenu(false); });
// Row actions also live inside the phone detail dialog (appended to the page body, outside the lens panel).
document.addEventListener("click", (ev) => {
  if (ev.target.closest?.("#eiRecOverlay [data-terr-drill], #eiRecOverlay [data-terr-sub], #eiRecOverlay [data-terr-attr]")) terrAction(ev.target);
});
// ---- shell, rendering and loading -----------------------------------------------------------------------------------------------------------
function terrShellHtml() {
  SX.terr.menuOpen = false;
  const attrWarn = terrAttnInfo() ? " is-warn" : "";
  return `<div class="prd terr" id="terr">
    <div class="prd-bar"><div class="terr-level" id="terrLevel">${terrLevelHtml()}</div>
      <div class="prd-bar-acts">
        <button type="button" class="ei-ctl prd-panel-btn" data-terr-panel="insights" aria-haspopup="dialog" title="Leaders, gains, declines and customer reach for the current selection">${GLYPH("chart", 16)}<span>Insights</span></button>
        <button type="button" class="ei-ctl prd-panel-btn${attrWarn}" id="terrAttrBtn" data-terr-panel="attr" aria-haspopup="dialog" title="How much of the scope is attributed to a customer and classified">${terrAttrBtnHtml()}</button>
        <button type="button" class="ei-ctl prd-panel-btn" data-terr-panel="basis" aria-haspopup="dialog" title="What these figures cover and what they do not">${GLYPH("info", 16)}<span>Basis</span></button>
      </div></div>
    <div id="terrPanel">
      <div id="terrKpis"></div>
      <div id="terrPerf"></div>
      <div class="prd-grid" id="terrGrid"><div class="prd-reg"><div id="salesTerrResults"></div></div></div>
    </div></div>`;
}
function renderTerr(slot) {
  if (SX.view !== "territory") return;
  const set = (id, html) => { const el = $(id); if (el) el.innerHTML = html; };
  const parts = { tscope: ["kpis", "attn", "perf", "reg"], ttop: ["kpis", "side"], tfull: ["kpis", "side", "perf"], terr: ["reg", "foot"], side: ["side"], level: ["level"], foot: ["foot"], perf: ["perf"], all: ["kpis", "attn", "perf", "level", "reg", "foot", "side"] }[slot || "all"] || [];
  const sc = salesScroller();
  const top = sc?.scrollTop || 0;
  if (parts.includes("kpis")) set("terrKpis", terrKpisHtml());
  if (parts.includes("attn")) { set("terrAttrBtn", terrAttrBtnHtml()); $("terrAttrBtn")?.classList.toggle("is-warn", !!terrAttnInfo()); }
  if (parts.includes("perf")) set("terrPerf", terrPerfHtml());
  if (parts.includes("level")) set("terrLevel", terrLevelHtml());
  if (parts.includes("reg")) {
    set("salesTerrResults", terrRegHtml());
    const host = $("salesTerrResults");
    applyRecordCards(host);
    disposeMore("terr"); disposeMore("terrc");
    const sentinel = host?.querySelector("[data-more]");
    if (sentinel) {
      if (sentinel.getAttribute("data-more") === "terr") armMore(host, "terr", () => sxLoadMore("terr"), sc);
      else armMore(host, "terrc", () => { SX.terr.shown += SX.terr.size; renderTerr("reg"); }, sc);
    }
  }
  if (parts.includes("foot")) terrCountUpdate();
  if (parts.includes("side")) set("terrSide", terrSideHtml());
  if (sc) sc.scrollTop = top;
}
// Sequenced, single-flight loading: scope total first (it pins the anchor), then the register, then the leader and the complete set. A change made while a
// run is in progress marks it dirty and the same run loops once more; requests never overlap and stale answers are ignored by token.
let TERR_BUSY = null;
let TERR_DIRTY = false;
async function terrStep() {
  const live = () => SX.view === "territory";
  const need = (slot) => SX.res[slot].status === "idle";
  if (!live()) return;
  if (need("tscope")) await sxFetch("tscope");
  if (!live() || TERR_DIRTY) return;
  if (need("terr")) await sxFetch("terr");
  if (!live() || TERR_DIRTY) return;
  if (need("ttop")) await sxFetch("ttop");
  if (!live() || TERR_DIRTY || SX.terr.group === "month") return; // gains, declines and counts are not defined for months
  if (need("tfull")) await sxFetch("tfull");
}
function terrEnsure() {
  if (SX.view !== "territory") return Promise.resolve();
  if (TERR_BUSY) { TERR_DIRTY = true; return TERR_BUSY; }
  TERR_BUSY = (async () => { do { TERR_DIRTY = false; await terrStep(); } while (TERR_DIRTY && SX.view === "territory"); })().finally(() => { TERR_BUSY = null; });
  return TERR_BUSY;
}
const terrResetSlots = (...slots) => slots.forEach((s) => { SX.res[s] = idleRes(); beginRequest(SX_KEYS[s]); });
// scope = the period, dates, filters or anchor changed (everything reloads); otherwise only the grouping and what depends on it.
function terrReset({ scope = true } = {}) {
  terrResetSlots(...(scope ? ["tscope"] : []), "terr", "ttop", "tfull");
  SX.more.terr = idleMore();
  SX.terr.shown = SX.terr.size;
  if (scope) SX.terr.pin = "";
}
const terrRegTop = () => { const r = $("salesTerrResults"); if (r) r.scrollTop = 0; };
function terrScopeChanged() { terrRegTop(); terrReset({ scope: true }); renderSalesScope(); renderTerr("all"); terrEnsure(); }
function terrGroupChanged() { terrRegTop(); terrReset({ scope: false }); renderSalesScope(); renderSalesToolExtra(); renderTerr("all"); terrEnsure(); }
function terrRegChanged() { terrRegTop(); terrResetSlots("terr"); SX.more.terr = idleMore(); SX.terr.shown = SX.terr.size; renderSalesFilters(); renderSalesScope(); renderTerr("reg"); renderTerr("foot"); renderTerr("perf"); terrEnsure(); }

// ---- navigation ------------------------------------------------------------------------------------------------------------------
function setSalesNavOpen(open, { restoreFocus = false } = {}) {
  SX.navOpen = !!open;
  const sheet = $("salesNavSheet");
  const btn = $("salesNavBtn");
  if (!sheet || !btn) return;
  if (SX.navOpen) { if (SX.filtersOpen) setSalesFiltersOpen(false); if (SX.sortOpen) setSalesSortOpen(false); }
  sheet.hidden = !SX.navOpen;
  btn.setAttribute("aria-expanded", String(SX.navOpen));
  const bd = $("salesBackdrop");
  if (bd) bd.hidden = !(SX.navOpen && isPhoneFilters());
  document.body.classList.toggle("ei-sheet-lock", (SX.navOpen || SX.filtersOpen || SX.sortOpen) && isPhoneFilters());
  if (SX.navOpen) $(`salesOpt-${SX.view}`)?.focus?.({ preventScroll: true });
  else if (restoreFocus) btn.focus();
}

const salesScrollTop = () => salesScroller()?.scrollTop || 0;
function selectSalesView(id, { push = true, section = null } = {}) {
  if (!salesViews().some((v) => v.id === id)) return Promise.resolve();
  if (section && id === "health" && HEALTH_VIEW_IDS.includes(section)) SX.health.view = section;
  const changed = id !== SX.view;
  const focusTab = changed && document.activeElement?.closest?.("#salesTabs");
  const focusSel = changed && document.activeElement?.closest?.("#salesSel");
  if (changed && (SX.hist.product || SX.hist.sku) && SX.itemView && SX.itemView !== id) { // leaving the view that owns the product scope: it never silently narrows another view
    SX.hist.product = ""; SX.hist.sku = ""; SX.hist.itemName = ""; SX.itemView = "";
    sxInvalidateFilterDependents();
  }
  if (changed) {
    SX.scroll[SX.view] = salesScrollTop();
    SX.view = id;
    SX.filtersOpen = false; SX.sortOpen = false; SX.navOpen = false;
    document.body.classList.remove("ei-sheet-lock");
    cancelPendingSearches();
    closeRecordDetails({ restoreFocus: false });
    renderSalesNav();
    renderSalesFilters();
    renderSalesScope();
    renderSalesViewShell();
    if (focusTab) $(`salesTab-${id}`)?.focus?.({ preventScroll: true });
    else if (focusSel) $("salesNavBtn")?.focus?.({ preventScroll: true });
    const bd = $("salesBackdrop");
    if (bd) bd.hidden = true;
  } else if (section && id === "health") renderSalesViewShell();
  salesWriteHash({ push: push && changed });
  const p = sxEnsureView();
  if (changed) {
    const top = SX.scroll[id] || 0;
    Promise.resolve(p).then(() => { const sc = salesScroller(); if (sc) sc.scrollTop = top; });
  }
  return p;
}

function handleSalesKey(ev) {
  const t = ev.target;
  { const sr = ev.target.closest?.("tr[data-sx-row]"); if (sr && ev.target === sr && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); openRowDetail(sr); return true; } }
  if (prdKeys(ev)) return true;
  if (terrKeys(ev)) return true;
  if (excKeys(ev)) return true;
  if (hlKeys(ev)) return true;
  if (t.closest?.("#salesTabs")) {
    const keys = ["ArrowRight", "ArrowLeft", "Home", "End"];
    if (!keys.includes(ev.key)) return false;
    const tabs = [...$("salesTabs").querySelectorAll(".sx-tab")];
    const i = tabs.indexOf(document.activeElement);
    if (i < 0) return false;
    ev.preventDefault();
    const next = ev.key === "Home" ? 0 : ev.key === "End" ? tabs.length - 1 : (i + (ev.key === "ArrowRight" || ev.key === "ArrowDown" ? 1 : -1) + tabs.length) % tabs.length;
    tabs.forEach((b, k) => b.setAttribute("tabindex", k === next ? "0" : "-1"));
    tabs[next].focus();
    return true;
  }
  if (t.id === "salesNavBtn" && (ev.key === "ArrowDown" || ev.key === "ArrowUp")) { ev.preventDefault(); setSalesNavOpen(true); return true; }
  if (t.closest?.("#salesNavList")) {
    const opts = [...$("salesNavList").querySelectorAll(".sx-opt")];
    const i = opts.indexOf(document.activeElement);
    if (ev.key === "Tab") { ev.preventDefault(); setSalesNavOpen(false, { restoreFocus: true }); return true; }
    if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); setSalesNavOpen(false, { restoreFocus: true }); return true; }
    if (ev.key === "Enter" || ev.key === " ") {
      ev.preventDefault();
      const id = document.activeElement?.getAttribute?.("data-sales-opt");
      setSalesNavOpen(false, { restoreFocus: true });
      if (id) selectSalesView(id);
      return true;
    }
    let next = -1;
    if (ev.key === "ArrowDown") next = (i + 1) % opts.length;
    else if (ev.key === "ArrowUp") next = (i - 1 + opts.length) % opts.length;
    else if (ev.key === "Home") next = 0;
    else if (ev.key === "End") next = opts.length - 1;
    else if (ev.key.length === 1 && /\S/.test(ev.key)) {
      const c = ev.key.toLowerCase();
      const start = i + 1;
      next = [...opts.slice(start), ...opts.slice(0, start)].findIndex((o) => o.textContent.trim().toLowerCase().startsWith(c));
      next = next < 0 ? -1 : (start + next) % opts.length;
    }
    if (next >= 0) { ev.preventDefault(); opts[next].focus(); return true; }
  }
  return false;
}

// ---- details dialog (the existing in-page record dialog) ------------------------------------------------------------------------------
function openSalesDetail(trigger, title, pairs, actionsHtml = "") {
  const overlay = recOverlay();
  recHostReset(overlay);
  { const host = overlay.querySelector("#eiRecHost"); host.innerHTML = actionsHtml; host.hidden = !actionsHtml; }
  overlay.querySelector("#eiRecTitle").textContent = title;
  overlay.querySelector("#eiRecBody").innerHTML = pairs.map(([k, v]) => `<div class="ei-rec-row"><dt>${escapeHtml(k)}</dt><dd>${v}</dd></div>`).join("");
  overlay.hidden = false;
  document.body.classList.add("ei-sheet-open");
  REC_OPEN = { overlay, trigger, list: null, index: -1, pushed: false };
  try { history.pushState({ eiRec: 1 }, ""); REC_OPEN.pushed = true; } catch { /* history unavailable */ }
  overlay.querySelector("[data-rec-close]").focus();
}
function openRowDetail(btn) {
  const tr = btn.closest("tr");
  const table = tr?.closest("table");
  if (!tr || !table) return;
  const heads = [...table.tHead.rows[0].cells];
  const pairs = [];
  [...tr.cells].forEach((td, i) => {
    if (td.classList.contains("ei-det-cell")) return;
    const c = td.cloneNode(true);
    c.querySelectorAll(".ei-dbar").forEach((e) => e.remove());
    pairs.push([heads[i]?.textContent.trim() || "", c.innerHTML]);
  });
  openSalesDetail(btn, flat(tr.cells[0].textContent) || "Details", pairs.filter(([k]) => k), goHtml(actsOf(tr)));
}

// ---- export (loaded rows only; the scope is stated in the file and on screen) ------------------------------------------------------------
function downloadCsv(name, csv) {
  const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function salesExportFilters() {
  const dims = SX.res.dims.status === "ok" ? SX.res.dims.data : null;
  const name = (rows, id) => { const r = (rows || []).find((x) => String(x.id) === String(id)); return r && (r.name || r.code) ? r.name || r.code : `#${id}`; };
  return [
    SX.region && `Region: ${name(dims?.regions, SX.region)}`,
    SX.godown && `Godown: ${name(dims?.godowns, SX.godown)}`,
    ...hierarchyLabels(dims, SX.hier),
    SX.activeOnly && "Active SKUs only (current master)",
    SX.hist.product && `Product #${SX.hist.product}`,
    SX.hist.sku && `SKU #${SX.hist.sku}`,
  ].filter(Boolean);
}
function exportStatus(rows, total) {
  const el = $("salesExportStatus") || $("salesNotice");
  const text = rows >= total
    ? `Exported all ${formatIntegerIN(rows)} rows that match the current scope.`
    : `Exported the ${formatIntegerIN(rows)} rows loaded so far, out of ${formatIntegerIN(total)}. The other rows are not in this file; keep scrolling to load them before exporting again.`;
  if (el && el.id === "salesExportStatus") el.textContent = text;
  else if (el) { const p = document.createElement("p"); p.className = "ei-note"; p.setAttribute("role", "status"); p.textContent = text; el.appendChild(p); }
}
// ---- complete export: one server statement returns the whole filtered set in sort order (capped), so the file never depends on scrolling ----
const NAMED = (rows, id) => { const r = (rows || []).find((x) => String(x.id) === String(id)); return r && (r.name || r.code) ? r.name || r.code : `#${id}`; };
function exportFilterLines(kind) {
  const lines = salesExportFilters();
  if (kind === "terr") ASSIGNED_KEYS.forEach((k) => { if (SX.terr.assigned[k]) lines.push(`${ASSIGNED_LABELS[k]} (current KYC): ${NAMED(SX.tdims?.[{ region: "regions", assigned_godown: "godowns", state: "states", district: "districts", area: "areas", debtor_type: "debtor_types" }[k]], SX.terr.assigned[k])}`); });
  if (kind === "exc") { const ef = excEff(); lines.push(`Check: ${excCatLabel()}`); if (ef.eligibility) lines.push(`Eligibility: ${labelOf(ELIGIBILITY_LABELS, ef.eligibility)}`); if (ef.activity) lines.push(`Activity: ${labelOf(ACTIVITY_LABELS, ef.activity)}`); }
  const search = kind === "terr" ? SX.terr.search : kind === "exc" ? SX.exc.search : kind === "hist" ? SX.hist.search : kind === "prd" ? SX.prd.search : "";
  if (kind === "prd" && SX.prd.product) lines.push(`Product: ${SX.prd.productName || `#${SX.prd.product}`}`);
  if (search) lines.push(`Search: ${search}`);
  return lines;
}
const terrCols = (group) => {
  const m = (k, f) => (r) => { const x = r[k]; return x && hasValue(x[f]) ? x[f] : x ? "Not recorded" : "No observations"; };
  return [
    { label: (TERRITORY_GROUPS.find((g) => g.value === group) || {}).label || "Group", get: (r) => r.label ?? (r.key === null ? "Unresolved" : r.key) }, { label: "Key", get: (r) => (r.key === null || r.key === undefined ? "(unresolved)" : r.key) },
    ...(isClassGroup(group) ? CLASS_EXPORT_COLUMNS.map(([label, k], i) => ({ label, get: (r) => (r[k] !== null && r[k] !== undefined && r[k] !== "" ? r[k] : i > 0 && i - 1 > CLASS_GROUPS.indexOf(group) ? "" : "Not available") })) : []), // levels below the grouping do not apply (blank); a missing level at or above it is unavailable
    { label: "Sales value (signed)", get: m("current", "sales_value") }, { label: "Absolute sales value", get: m("current", "absolute_sales_value") }, { label: "Actual packages", get: m("current", "actual_packages") },
    { label: "Billed packages", get: m("current", "billed_packages") }, { label: "Purchasing customers", get: m("current", "purchasing_customers") }, { label: "Mapped customers", get: m("current", "mapped_customers") },
    { label: "Share of sales %", get: (r) => (hasValue(r.contribution_pct) ? r.contribution_pct : "Not available") },
    { label: "Preceding sales value", get: m("preceding", "sales_value") }, { label: "Change vs preceding", get: (r) => (hasValue(r.preceding_delta) ? r.preceding_delta : "Not available") }, { label: "Growth vs preceding %", get: (r) => (hasValue(r.preceding_growth_pct) ? r.preceding_growth_pct : "Not available") },
    { label: "Year-ago sales value", get: m("year_ago", "sales_value") }, { label: "Change vs year ago", get: (r) => (hasValue(r.year_ago_delta) ? r.year_ago_delta : "Not available") }, { label: "Growth vs year ago %", get: (r) => (hasValue(r.year_ago_growth_pct) ? r.year_ago_growth_pct : "Not available") },
    { label: "Performance vs scope", get: (r) => (r.key === null || r.key === undefined ? "Unresolved" : terrPerfLabel(terrPerfOf(r))) },
    { label: "ASP per actual package", get: (r) => (hasValue(r.asp_actual_package) ? r.asp_actual_package : "Not available") }, { label: "ASP per billed package", get: (r) => (hasValue(r.asp_billed_package) ? r.asp_billed_package : "Not available") },
  ];
};
let EXPORTING = false;
async function exportSalesComplete(kind) {
  if (EXPORTING) return;
  const spec = {
    prd: () => ["ei_sales_territory", territoryArgs(prdBase({ group: SX.prd.group, sort: prdSortServer(SX.prd.sort), search: SX.prd.search, exportAll: true }))],
    hist: () => ["ei_sales_history", { ...histArgs(SX.hist), p_offset: 0, p_export: true }],
    terr: () => ["ei_sales_territory", territoryArgs(terrScope({ sort: terrSortServer(), search: SX.terr.search, exportAll: true }))],
    exc: () => ["ei_sales_exceptions", { ...excArgs(), p_export: true }],
  }[kind];
  if (!spec) return;
  const [rpc, args] = spec();
  const say = (text) => { const el = $("salesExportStatus"); if (el) el.textContent = text; else { const n = $("salesNotice"); if (n) { n.querySelector(".sx-export-note")?.remove(); const p = document.createElement("p"); p.className = "ei-note sx-export-note"; p.setAttribute("role", "status"); p.textContent = text; n.appendChild(p); } } };
  if (!args) { say("Choose both custom dates before exporting."); return; }
  const btn = $("salesExportBtn") || document.querySelector("[data-sales-export]");
  EXPORTING = true; if (btn) btn.disabled = true;
  say("Preparing the complete export…");
  try {
    const { data, error } = await settle(supabase.rpc(rpc, args));
    if (error) {
      const st = classifyApiError(error);
      say(st === "timeout" ? "The export took longer than the server allows. Narrow the period or filters and try again." : st === "denied" ? "Your account does not have access to this export." : `The export could not be completed. ${errorMessage(error)}`);
      return;
    }
    const rows = Array.isArray(data?.rows) ? data.rows : null;
    if (!data || !rows) { say("The server returned an unexpected response, so nothing was exported."); return; }
    if ((kind === "prd" || kind === "exc") && data.export_scope !== "LIMIT_EXCEEDED" && !isCompleteSet(data)) { say("The server did not return the complete matching set, so nothing was exported."); return; }
    if (kind === "exc" && data.coverage === "NO_MAPPED_DATA") { say("No mapped sales data is available, so nothing was exported."); return; }
    if (data.export_scope === "LIMIT_EXCEEDED") { say(`More than ${formatIntegerIN(EXPORT_CAP)} rows match, so no file was produced. Narrow the filters or search and export again.`); return; }
    if (kind === "terr") { if (!isCompleteSet(data)) { say("The server did not return the complete matching set, so nothing was exported."); return; } if (terrClientRows()) rows.splice(0, rows.length, ...terrViewRows(rows)); } // the same order and trend filter as the register
    if (!rows.length) { say("Nothing matches the current scope, so no file was produced."); return; }
    const filters = exportFilterLines(kind);
    const total = hasValue(data.total) ? Number(data.total) : rows.length;
    let cols, title, note, anchor = data.anchor || data.rows?.[0]?.report_date || "", period = "", group = "", sort = "", file;
    if (kind === "terr") {
      const cur = periodOf(data, "CURRENT"), pre = periodOf(data, "PRECEDING"), ya = periodOf(data, "YEAR_AGO");
      cols = terrCols(SX.terr.group); title = "sales by territory"; file = "territory";
      period = `${SX.terr.period}: current ${periodSpan(cur)}, preceding ${periodSpan(pre)}, year ago ${periodSpan(ya)}`; group = SX.terr.group; sort = TERR_SORTS.find((o) => o.value === SX.terr.sort)?.label || SX.terr.sort;
      note = `${territoryGroupKind(SX.terr.group) === "assigned" ? "classification basis current valid active KYC" : "selling geography from the transaction"}; ${attrSummaryLine(cur)}`;
    } else if (kind === "hist") {
      const g = historyGroupArg(SX.hist.dim, SX.hist.layout);
      const exTrend = SX.hist.dim === "month" ? monthlyTrend(data, { group: "month", search: SX.hist.search, minMonths: 1, allowEmpty: true }) : null;
      cols = historyColumns(SX.hist.dim === "month" ? new Map(exTrend && exTrend.months ? historyMonthRows(exTrend).map((m) => [m.key, m]) : []) : null); title = "sales history"; file = "history"; group = g; sort = SX.hist.sort; period = `${SX.hist.months} months`; note = "closed months from the monthly aggregate; the anchor month from daily data";
    } else if (kind === "exc") {
      cols = [
        { label: "Product", get: (r) => r.product_name }, { label: "SKU", get: (r) => r.sku_id }, { label: "Pack", get: (r) => [r.pack_size, r.uom].filter((v) => v != null && v !== "").join(" ") },
        { label: "Eligibility now", get: (r) => labelOf(ELIGIBILITY_LABELS, r.eligibility) }, { label: "Activity this month", get: (r) => labelOf(ACTIVITY_LABELS, r.activity_state) },
        { label: "Net billed packages (a count of packs, not rupees)", get: (r) => (hasValue(r.net_billed) ? r.net_billed : "No rows") }, { label: "Master status", get: (r) => (r.is_active === true ? "Active" : r.is_active === false ? "Inactive" : "Unknown") }, { label: "Sales rows", get: (r) => (hasValue(r.positive_rows) ? r.positive_rows : "No rows") },
        { label: "Return rows", get: (r) => (hasValue(r.return_rows) ? r.return_rows : "No rows") }, { label: "Rows missing a measure", get: (r) => (hasValue(r.missing_rows) ? r.missing_rows : "No rows") },
      ];
      title = `sales exceptions: ${excCatLabel().toLowerCase()}`; file = SX.exc.cat === "register" ? "exceptions" : `exceptions-${SX.exc.cat}`; period = "month to date"; sort = "product name, SKU"; note = "eligibility from the current SKU master";
    } else {
      // Products: the visible mode's columns, in the visible order, for the complete matching set (client orders re-apply the same comparator).
      const mode = SX.prd.mode;
      const f = prdCmpField(SX.prd.cmp);
      const cur = periodOf(data, "CURRENT"), pre = periodOf(data, "PRECEDING"), ya = periodOf(data, "YEAR_AGO");
      rows.splice(0, rows.length, ...prdViewRows(rows));
      const running = mode === "portfolio" && SX.prd.sort === "value_desc" && !SX.prd.search && !prdFilterActive() ? prdRunningTotals(rows) : null;
      const idx = new Map(rows.map((r, i) => [r, i]));
      cols = [{ label: "Key", get: (r) => (r.key === null || r.key === undefined ? "(unresolved)" : r.key) }, ...prdCols(mode, { running }).map((c) => ({ label: c.label, get: (r) => c.csv(r, idx.get(r)) }))];
      title = `sales ${prdGroup().plural} (${mode})`; file = `products-${mode}`; anchor = data.anchor || SX.anchor || "";
      period = `${prdPeriodLabel()}: current ${periodSpan(cur)}, preceding ${periodSpan(pre)}, year ago ${periodSpan(ya)}`; group = SX.prd.group; sort = PRD_SORTS.find((o) => o.value === SX.prd.sort)?.label || SX.prd.sort;
      note = `selling geography from the transaction; comparison ${f.name}; contribution and counts before any search; signed net values; packages are not physical volume; ${attrSummaryLine(cur)}`;
    }
    const scope = exportCompleteScopeLine({ title, rows: rows.length, total, exportScope: data.export_scope, anchor, period, group, sort, filters, note });
    downloadCsv(`executive-intelligence-${file}-complete.csv`, buildPageCsv(cols, rows, scope));
    say(`Exported all ${formatIntegerIN(rows.length)} rows that match the current scope, in the same order.`);
  } finally {
    EXPORTING = false;
    const b2 = $("salesExportBtn") || document.querySelector("[data-sales-export]");
    if (b2) b2.disabled = false;
  }
}
function exportSalesPage(kind) {
  if (kind === "excd") return exportDecline();
  if (kind === "cov") return exportCoverage();
  return exportSalesComplete(kind);
}

// ---- interaction ---------------------------------------------------------------------------------------------------------------------------
const debouncedSalesHistSearch = debounce((v) => { const n = String(v || "").trim(); if (n === SX.hist.search) return; SX.hist.search = n; sxFetch("hist"); }, 250);
const debouncedSalesTerrSearch = debounce((v) => { const n = String(v || "").trim(); if (n === SX.terr.search) return; SX.terr.search = n; terrRegTop(); terrResetSlots("terr"); SX.more.terr = idleMore(); SX.terr.shown = SX.terr.size; renderTerr("all"); terrEnsure(); }, 250);
const debouncedSalesExcSearch = debounce((v) => { const n = String(v || "").trim(); if (n === SX.exc.search) return; SX.exc.search = n; SX.exc.shown = SX.exc.size; if (SX.exc.cat === "decline") { renderExc("rvdec"); return; } sxFetch("exc"); }, 250);

function salesFilterChanged() {
  SX.terr.trail = []; // a manual change of scope ends a drill path
  if (SX.view === "products") { sxInvalidateFilterDependents(); renderSalesFilters(); renderSalesToolExtra(); renderSalesScope(); renderSalesViewShell(); return void prdEnsure(); }
  sxInvalidateFilterDependents();
  renderSalesFilters();
  renderSalesScope();
  renderSalesViewShell();
  sxEnsureView();
}
function clearSalesFilter(key) {
  if (key === "all") {
    Object.assign(SX, { region: "", godown: "", activeOnly: false, notice: "", hier: emptyHierarchy() }); // the as-of date is scope, not a filter: it survives a reset
    SX.hist.product = ""; SX.hist.sku = ""; SX.hist.itemName = ""; SX.itemView = ""; SX.prd.product = ""; SX.prd.productName = "";
    SX.prd.fStatus = ""; SX.prd.fGroup = ""; SX.terr.fTrend = "";
    SX.health.kind = ""; SX.health.search = "";
    SX.terr.assigned = emptyAssigned(); SX.exc.eligibility = ""; SX.exc.activity = ""; SX.terr.trail = []; SX.terr.fPerf = "";
  } else if (key === "prd-product") { SX.prd.product = ""; SX.prd.productName = ""; SX.prd.group = "product"; }
  else if (key === "hl:kind") { SX.health.kind = ""; renderSalesFilters(); renderSalesScope(); return void renderHealth("cov"); }
  else if (key === "terr:perf") { SX.terr.fPerf = ""; return void terrRegChanged(); }
  else if (key === "terr:trend") { SX.terr.fTrend = ""; return void terrRegChanged(); }
  else if (key === "prd:status" || key === "prd:group") { if (key === "prd:status") SX.prd.fStatus = ""; else SX.prd.fGroup = ""; return void prdFilterChanged(); }
  else if (key === "anchor") SX.anchor = "";
  else if (key === "region") SX.region = "";
  else if (key === "godown") SX.godown = "";
  else if (key === "active") SX.activeOnly = false;
  else if (key.startsWith("assigned:")) { const k = key.slice(9); SX.terr.assigned = reconcileAssigned(SX.tdims, { ...SX.terr.assigned, [k]: "" }, k).sel; }
  else if (key === "exc:eligibility") SX.exc.eligibility = "";
  else if (key === "exc:activity") SX.exc.activity = "";
  else if (key === "item") { SX.hist.product = ""; SX.hist.itemName = ""; }
  else if (key === "item-sku") { SX.hist.sku = ""; SX.hist.itemName = ""; }
  else if (key.startsWith("hier:")) {
    const k = key.slice(5);
    const r = reconcileHierarchy(SX.res.dims.status === "ok" ? SX.res.dims.data : null, { ...SX.hier, [k]: "" }, k);
    SX.hier = r.sel;
  }
  SX.notice = "";
  salesFilterChanged();
}
function setHistState(st, patch) {
  Object.assign(st, patch);
  st.layout = normalizeLayout(st.dim, st.layout);
}
function handleSalesChange(ev) {
  const id = ev.target?.id;
  if (id === "salesAnchor") {
    const d = SX.res.dims.status === "ok" ? SX.res.dims.data : {};
    const v = ev.target.value;
    if (v && ((d.first_mapped_date && v < d.first_mapped_date) || (d.last_mapped_date && v > d.last_mapped_date))) {
      SX.anchor = ""; SX.notice = `As-of date ${formatDateIN(v)} is outside the mapped range ${formatDateIN(d.first_mapped_date)} to ${formatDateIN(d.last_mapped_date)}, so the latest mapped day is used.`;
    } else { SX.anchor = v || ""; SX.notice = ""; }
  } else if (id === "salesRegion") {
    SX.region = ev.target.value; SX.notice = "";
    const gd = (SX.res.dims.data?.godowns || []).find((g) => String(g.id) === String(SX.godown));
    if (gd && SX.region && String(gd.region_id) !== String(SX.region)) SX.godown = "";
  } else if (id === "salesGodown") { SX.godown = ev.target.value; SX.notice = ""; }
  else if (id === "salesActive") SX.activeOnly = !!ev.target.checked;
  else if (id && id.startsWith("salesAssigned-")) {
    const key = id.slice("salesAssigned-".length);
    if (!ASSIGNED_KEYS.includes(key)) return;
    const r = reconcileAssigned(SX.tdims, { ...SX.terr.assigned, [key]: ev.target.value }, key);
    SX.terr.assigned = r.sel;
    SX.notice = r.cleared.length ? `${r.cleared.map((k) => ASSIGNED_LABELS[k]).join(", ")} cleared because the level above changed.` : "";
  } else if (id === "salesExcElig") SX.exc.eligibility = ev.target.value;
  else if (id === "salesExcAct") SX.exc.activity = ev.target.value;
  else if (id === "salesSumPeriod") { SX.sum.period = ev.target.value; ["sumt", "lb", "lt"].forEach((x) => { SX.res[x] = idleRes(); beginRequest(SX_KEYS[x]); }); return void sxEnsureView(); }
  else if (id === "salesSumPDim" || id === "salesSumTDim") { const p = id === "salesSumPDim"; const v = ev.target.value; if (!(p ? SD_PDIMS : SD_TDIMS).some((d) => d[0] === v)) return; if (p) SX.sum.pdim = v; else SX.sum.tdim = v; const x = p ? "lb" : "lt"; SX.res[x] = idleRes(); beginRequest(SX_KEYS[x]); return void sxEnsureView(); }
  else if (id === "salesAttrPeriod") { SX.health.period = ev.target.value; SX.res.attr = idleRes(); beginRequest(SX_KEYS.attr); return void sxEnsureView(); }
  else if (/^salesPrd(Period|Cmp|Group)$/.test(id || "")) return void prdChange(ev);
  else if (id === "terrFTrend") { SX.terr.fTrend = ev.target.value; return void terrRegChanged(); }
  else if (id === "prdFStatus" || id === "prdFGroup") { if (id === "prdFStatus") SX.prd.fStatus = ev.target.value; else SX.prd.fGroup = ev.target.value; return void prdFilterChanged(); }
  else if (id === "salesTerrPeriod") { if (!TERRITORY_PERIODS.some((p) => p.value === ev.target.value)) return; SX.terr.period = ev.target.value; return void terrScopeChanged(); }
  else if (id === "salesTerrFrom" || id === "salesTerrTo") { SX.terr[id === "salesTerrFrom" ? "from" : "to"] = ev.target.value; return void terrScopeChanged(); }
  else if (id === "salesRvPct" || id === "salesRvMin") return void excSetThreshold(id, ev.target);
  else if (id === "hlCovState") { SX.health.kind = COVERAGE_FILTERS.some((o) => o.value === ev.target.value) ? ev.target.value : ""; renderSalesFilters(); renderSalesScope(); return void renderHealth("cov"); }
  else if (id === "excDSort") { if (!DECLINE_SORTS.some((o) => o.value === ev.target.value)) return; SX.exc.dsort = ev.target.value; SX.exc.shown = SX.exc.size; return void renderExc("all"); }
  else if (id === "salesTerrCmp") { if (!CMP_OPTIONS.some((o) => o[0] === ev.target.value)) return; SX.terr.cmp = ev.target.value; SX.terr.shown = SX.terr.size; renderSalesFilters(); renderSalesScope(); return void renderTerr("all"); } // every response already carries both comparisons: no new request
  else if (id === "salesFacMonths") { SX.facMonths = Math.min(12, Math.max(1, Number(ev.target.value) || 1)); return void sxFetch("fac"); }
  else if (id && id.startsWith("salesHier-")) {
    // Cascading hierarchy: a choice clears every level below it, then the request is refreshed.
    const key = id.slice("salesHier-".length);
    if (!HIERARCHY_LEVELS.some((l) => l.key === key)) return;
    const next = { ...SX.hier, [key]: ev.target.value };
    const r = reconcileHierarchy(SX.res.dims.status === "ok" ? SX.res.dims.data : null, next, key);
    SX.hier = r.sel;
    SX.notice = r.cleared.length ? `${r.cleared.map((k) => HIERARCHY_LEVELS.find((l) => l.key === k).label).join(", ")} cleared because the level above changed.` : "";
  } else if (id === "salesHistDim") { setHistState(SX.hist, { dim: ev.target.value, layout: SX.hist.layout }); SX.hist.group = SX.hist.dim; renderSalesScope(); renderSalesViewShell(); return void sxFetch("hist"); }
  else if (id === "salesHistMonths") { SX.hist.months = Math.min(12, Math.max(1, Number(ev.target.value) || 12)); renderSalesScope(); return void sxFetch("hist"); }
  else if (id === "salesHistLayout") { setHistState(SX.hist, { layout: ev.target.value }); renderSalesScope(); return void sxFetch("hist"); }
  else return;
  salesFilterChanged();
}

function handleSalesClick(ev) {
  const t = ev.target;
  const view = t.closest("[data-sales-view]");
  if (view) { selectSalesView(view.getAttribute("data-sales-view")); return true; }
  if (t.closest("#salesNavBtn")) { setSalesNavOpen(!SX.navOpen); return true; }
  if (t.closest("#salesNavClose") || t.id === "salesBackdrop") { setSalesNavOpen(false, { restoreFocus: true }); return true; }
  const opt = t.closest("[data-sales-opt]");
  if (opt) { const id = opt.getAttribute("data-sales-opt"); setSalesNavOpen(false, { restoreFocus: true }); selectSalesView(id); return true; }
  if (t.closest("[data-sx-latest]")) { SX.anchor = ""; SX.notice = ""; salesFilterChanged(); return true; }
  const clr = t.closest("[data-sx-clear]");
  if (clr) { clearSalesFilter(clr.getAttribute("data-sx-clear")); return true; }
  const det = t.closest("[data-sx-detail]");
  if (det) {
    const [slot, i] = det.getAttribute("data-sx-detail").split(":");
    const d = SX.res[slot]?.data;
    const p = slot === "cmp" ? d?.periods?.[Number(i)] : null;
    if (p) openSalesDetail(det, periodLabel[p.label] || "Period", periodPairs(p, d).map(([k, v]) => [k, escapeHtml(v)]));
    return true;
  }
  if (t.closest("[data-sx-rowdet]")) { openRowDetail(t.closest("[data-sx-rowdet]")); return true; }
  const sxr = t.closest("tr[data-sx-row]");
  if (sxr && !t.closest("a, button, input, select")) { openRowDetail(sxr); return true; }
  if (t.closest("[data-hx-info]")) { hxOpenInfo(t.closest("[data-hx-info]")); return true; }
  if (t.closest("[data-hist-basis]")) { histOpenBasis(t.closest("[data-hist-basis]")); return true; }
  const hv = t.closest("[data-hist-view]");
  if (hv) { histSetView(hv.getAttribute("data-hist-view")); return true; }
  const mb = t.closest("[data-hx-measure]");
  if (mb) { SX.hist.measure = mb.getAttribute("data-hx-measure") === "mom" ? "mom" : "value"; renderSalesResults("hist"); return true; }
  const retry = t.closest("[data-sales-retry]");
  if (retry) { sxFetch(retry.getAttribute("data-sales-retry"), { force: true }); return true; }
  if (prdAction(t)) return true;
  if (terrAction(t)) return true;
  if (excAction(t)) return true;
  if (hlAction(t)) return true;
  const rvp = t.closest("[data-rv-product]");
  if (rvp) { sxApplyPatch({ product: rvp.getAttribute("data-rv-product"), sku: "", nextGroup: "region", period: "mtd" }, { view: "territory", notice: "Filtered to the selected product; Territory ranks regions for it." }); return true; }
  const drill = t.closest("[data-hist-drill]");
  if (drill) { const id = drill.getAttribute("data-hist-drill"); SX.hist.product = id; SX.hist.itemName = (SX.res.hist.data?.rows || []).find((r) => String(r.dimension_id) === String(id))?.dimension_name || ""; SX.itemView = "history"; setHistState(SX.hist, { dim: "sku", layout: "ranked" }); salesFilterChanged(); return true; }
  if (t.closest("#salesFilterToggle")) { setSalesFiltersOpen(!SX.filtersOpen); return true; }
  if (t.closest("#salesFilterClose") || t.closest("#salesFilterDone")) { setSalesFiltersOpen(false, { restoreFocus: true }); return true; }
  if (t.closest("#salesSortBtn")) { setSalesSortOpen(!SX.sortOpen); return true; }
  if (t.closest("#salesSortClose")) { setSalesSortOpen(false, { restoreFocus: true }); return true; }
  if (t.closest("#salesFilterReset")) { if (SX.view === "health") { SX.health.kind = ""; SX.health.search = ""; renderSalesFilters(); renderSalesToolExtra(); renderSalesScope(); renderHealth("cov"); return true; } clearSalesFilter("all"); return true; }
  const exp = t.closest("[data-sales-export]");
  if (exp) { exportSalesPage(exp.getAttribute("data-sales-export")); return true; }
  return false;
}

const loadSalesTab = () => loadSalesLens();

// ---------------------------------------------------------------------------
// Management Alerts (R8, canonical). ei_management_alerts() is the one source and the server owns every assessment: its kind, area, title,
// unit, explanation, comparison, exposure, denominator, entities, deep link and publication. The page arranges those rows and applies no
// business rule of its own (no classification, wording table, threshold, materiality, ranking or money total). Two independent status
// concepts are kept apart: the business state (REVIEW / CLEAR / UNAVAILABLE) and the publication of that assessment (PUBLISHED / MISSING /
// STALE / REFRESH_FAILED). One shared reader serves the Alerts lens, the Overview card and the originating lenses.
// ---------------------------------------------------------------------------
let ALERTS = { status: "idle", data: null, message: "", asOf: null };
const ALERTS_REUSE_MS = 120000; // a published assessment changes at most every few minutes; the cached read is reused for two
const alertKycOk = () => canEnterKyc(CAPS) && !!CAPS.specialized?.kyc?.view;
const alertDrillOf = (it) => alertDrill(it.deepLink, { canLens: (l) => can(l), canKyc: alertKycOk });
const ALERT_LENS_AREAS = Object.freeze({ sales: "SALES", finance: "FINANCE", inventory: "MATERIALS", "finished-goods": "FINISHED_GOODS", production: "PRODUCTION" });

// One reader for every consumer. Concurrent callers share one in-flight request, a fresh answer is reused, `force` (Refresh View or Retry)
// supersedes older requests, and its own latest-wins key keeps a late response from overwriting a newer one. Refresh View only retrieves
// the latest published assessment; the server computes nothing on this read.
let ALERTS_INFLIGHT = null;
let AL = alFresh();
function loadAlertsSource({ force = false } = {}) {
  if (!can("alerts")) { ALERTS = { status: "denied", data: null, message: "", asOf: null }; renderAlertsConsumers(); return Promise.resolve(); } // never requested without the Alerts right
  if (!force) {
    if (ALERTS_INFLIGHT) return ALERTS_INFLIGHT;
    if (ALERTS.status === "ok" && ALERTS.asOf && Date.now() - ALERTS.asOf.getTime() < ALERTS_REUSE_MS) return Promise.resolve();
  }
  const token = beginRequest("alerts-src");
  ALERTS = { status: "loading", data: null, message: "", asOf: null };
  renderAlertsConsumers();
  const run = (async () => {
    const { data, error } = await settle(supabase.rpc("ei_management_alerts"));
    if (!isLatestRequest("alerts-src", token)) return;
    if (error) {
      const status = classifyApiError(error);
      if (status !== "unavailable") console.error("[MIS] ei_management_alerts failed", error);
      ALERTS = { status, data: null, message: errorMessage(error), asOf: null };
      if (status === "error" && ACTIVE_TAB === "alerts") ACTIVE_TAB_FAILED = true;
    } else {
      ALERTS = data && typeof data === "object" && !Array.isArray(data) ? { status: "ok", data, message: "", asOf: new Date() } : { status: "error", data: null, message: "The server returned an unexpected response.", asOf: null };
    }
    renderAlertsConsumers();
  })();
  const tracked = run.finally(() => { if (ALERTS_INFLIGHT === tracked) ALERTS_INFLIGHT = null; });
  ALERTS_INFLIGHT = tracked;
  return tracked;
}
function renderAlertsConsumers() {
  if (ACTIVE_TAB === "alerts") renderAlertsLens();
  else if (ACTIVE_TAB === "overview") renderOverview();
}
function loadAlertsLens() {
  if (!tabPanel || !can("alerts")) return Promise.resolve();
  renderAlertsLens();
  return loadAlertsSource();
}

// Presentation is computed once per response (and per capability signature), not on every render, search keystroke or lens switch.
let AL_MEMO = null;
function alertPresented() {
  const sig = [alertKycOk(), ...Object.keys(ALERT_LENS_AREAS).map((l) => can(l)), can("production")].join();
  if (AL_MEMO && AL_MEMO.src === ALERTS && AL_MEMO.sig === sig) return AL_MEMO.v;
  const vm = alertsViewModel(ALERTS);
  const v = vm.state === "ok" || vm.state === "empty" ? { vm, ...alertsPresentation(vm, alertDrillOf) } : { vm, items: [], summary: null };
  AL_MEMO = { src: ALERTS, sig, v };
  return v;
}
const AL_TONE = { attention: "review", opportunity: "opportunity", clear: "clear", unavailable: "unavailable" };
const alAreaIcon = (id, size = 16) => lensIconHtml(ALERT_AREA_LENS[id] || "alerts", size);
const alStatusBadge = (it) => { const st = STATUS_TEXT[it.status] || STATUS_TEXT.source; return `<span class="ei-badge ei-badge-${st.tone}" title="${escapeHtml((!it.delivery || it.delivery === "PUBLISHED") && it.evidenceDetail?.explanation && it.status === "source" ? it.evidenceDetail.explanation : st.note)}">${escapeHtml(st.label)}</span>`; };
function alertGo(key) {
  const it = alertPresented().items.find((x) => x.key === key);
  const drill = it && it.drill;
  if (!drill) return;
  if (drill.kind === "stock") { XS[drill.lens].mode = drill.mode; selectTab(drill.lens); focusLensPanel(); return; }
  if (drill.kind === "kyc") { openDebtorKyc(INCOMPLETE_KYC_ROUTE, document.activeElement); return; }
  window.location.hash = drill.hash; // the lens and its mode come from the route; the destination applies its own permission checks
}
// Open Management Alerts on a partition / area / status filter (the Overview card and the lens strips).
function alertsOpenWith(filter) {
  AL = { ...alFresh(), ...filter };
  selectTab("alerts");
  if (ACTIVE_TAB === "alerts") renderAlertsLens();
  focusLensPanel();
}
const alKindWith = (items, test) => (items.some((x) => x.kind === "business" && test(x)) ? "business" : items.some((x) => x.kind === "integrity" && test(x)) ? "integrity" : items.find(test)?.kind || "business");


// ---- Overview card: the same canonical rows as the lens --------------------------------------------------------------------------
function alertDonutHtml(s) {
  const seg = [["review", s.attention], ["opportunity", s.opportunity], ["unavailable", s.unavailable], ["clear", s.clear]].filter(([, n]) => n > 0);
  let off = 0;
  const arcs = seg.map(([k, n]) => {
    const pctv = (n / s.total) * 100;
    const el = `<circle class="al-arc al-arc-${k}" cx="21" cy="21" r="15.915" pathLength="100" stroke-dasharray="${pctv.toFixed(3)} ${(100 - pctv).toFixed(3)}" stroke-dashoffset="${(-off).toFixed(3)}"></circle>`;
    off += pctv;
    return el;
  }).join("");
  return `<svg class="al-donut-svg" viewBox="0 0 42 42" role="img" aria-label="${escapeHtml(`${s.attention} of ${s.total} assessments need attention; ${s.opportunity} opportunities; ${s.unavailable} unavailable; ${s.clear} with no findings`)}"><circle class="al-arc-track" cx="21" cy="21" r="15.915"></circle>${arcs}</svg>`;
}
const AL_STATE_CHIPS = Object.freeze([["attention", "Needs attention", "review"], ["opportunity", "Opportunities", "opportunity"], ["unavailable", "Unavailable", "unavailable"], ["clear", "No findings", "clear"]]);
function alReasonText(c) {
  const parts = REASON_GROUPS.map(([id, label]) => [c[id], label.toLowerCase()]).filter(([n]) => n > 0).map(([n, label]) => `${formatIntegerIN(n)} ${label}`);
  return parts.join(", ");
}
function alertsPreviewHtml() {
  const vm = alertsViewModel(ALERTS);
  const msg = (cls, text, retry) => `<div class="ei-viz al-prev al-prev-${cls}"><p class="ei-unavailable">${escapeHtml(text)}${retry ? ` <button type="button" class="mis-retry-btn" data-mis-retry="alerts">Retry</button>` : ""}</p></div>`;
  if (vm.state === "loading") return `<div class="ei-viz al-prev" role="status"><span class="table-loading-spinner" aria-hidden="true"></span> Loading alerts...</div>`;
  if (vm.state === "denied") return msg("denied", "Management Alerts are not available to your account.");
  if (vm.state === "expired") return msg("error", "Your session has expired. Sign in again, then retry.", true);
  if (vm.state === "error") return msg("error", "Alerts could not be loaded. No alert figures are shown, and none are implied.", true);
  if (vm.state === "unavailable") return msg("unavailable", "No governed alert source is available yet. No alert figures are shown, and none are implied.");
  if (vm.state === "empty") return msg("unavailable", "The alert source reported no checks. This does not mean there is nothing to review.");
  const { items, summary: s } = alertPresented();
  const chips = AL_STATE_CHIPS.map(([id, label, tone]) => { const n = s[id]; return `<button type="button" class="al-qc al-qc-${tone}" data-al-card-state="${id}"${n === 0 ? " disabled" : ""} title="${escapeHtml(id === "unavailable" && n > 0 ? `${n} ${n === 1 ? "assessment" : "assessments"} could not be assessed (${alReasonText(s)}). They are never counted as clear.` : `Open ${label.toLowerCase()} in Management Alerts`)}" aria-label="${escapeHtml(`${label}: ${n} ${n === 1 ? "assessment" : "assessments"}. Open in Management Alerts`)}"><i aria-hidden="true"></i><span>${escapeHtml(label)}</span><b>${formatIntegerIN(n)}</b><em class="al-chev" aria-hidden="true">›</em></button>`; }).join("");
  const kindRow = (id, label) => {
    const k = s.byKind[id];
    if (!k.total) return "";
    const extra = id === "business" && k.opportunity ? `, ${formatIntegerIN(k.opportunity)} ${k.opportunity === 1 ? "opportunity" : "opportunities"}` : "";
    return `<li><button type="button" class="al-prev-grp" data-al-card-kind="${id}" aria-label="${escapeHtml(`${label}: ${k.attention} of ${k.total} assessments need attention${extra}. Open in Management Alerts`)}"><span>${escapeHtml(label)}</span><b class="${k.attention ? "is-review" : ""}">${formatIntegerIN(k.attention)}</b><small>of ${formatIntegerIN(k.total)}</small><em class="al-chev" aria-hidden="true">›</em></button></li>`;
  };
  const groups = [kindRow("business", "Business alerts"), kindRow("integrity", "Data integrity"), kindRow("other", "Other checks")].join("");
  const top = topAttention(items, 2);
  const topList = top.length ? `<ul class="al-prev-top" aria-label="Assessments needing attention, in the server's order">${top.map((x) => `<li><button type="button" class="al-prev-item" data-al-card-item="${escapeHtml(x.key)}"><span>${escapeHtml(x.title)}</span><b>${escapeHtml(alIsCmp(x) ? alCmpText(x) : x.figure.text)}</b><em class="al-chev" aria-hidden="true">›</em></button></li>`).join("")}</ul>` : "";
  const note = s.attention === 0 ? (vm.partial ? "The catalogue is partial, so this is not an all-clear for the business." : "Nothing was found within the scope these checks cover.") : "";
  const evid = s.latestEvidence ? `Evidence to ${formatDateIN(s.latestEvidence)}` : "";
  return `<div class="ei-viz al-prev"><div class="al-prev-main"><div class="al-donut-fig">${alertDonutHtml(s)}<div class="al-donut-c"><b class="al-donut-n al-prev-n">${formatIntegerIN(s.attention)}</b><span>of ${formatIntegerIN(s.total)}</span></div></div>
    <div class="al-prev-side"><p class="al-prev-head"><b>${formatIntegerIN(s.attention)}</b> of ${formatIntegerIN(s.total)} assessments need attention</p>
    <div class="al-qcs" role="group" aria-label="Open assessments by status">${chips}</div></div></div>
    ${groups ? `<ul class="al-prev-grps">${groups}</ul>` : ""}${topList}
    ${note || evid ? `<p class="al-prev-note">${escapeHtml([note, evid].filter(Boolean).join(" · "))}</p>` : ""}</div>`;
}

// ---- the lens ----------------------------------------------------------------------------------------------------------------------
const AL_PERIOD_LABELS = Object.freeze({ MTD: "Month to date", FYTD: "Financial year to date" });
const AL_INTRO = Object.freeze({
  business: "What management may need to act on, from sales, receivables, finished goods and production. Each assessment is published by the server; nothing is calculated on this page.",
  integrity: "Whether the records behind the figures can be relied on, such as missing identity, evidence, attribution or classification.",
  other: "Assessments the server reports that are not classified as a business alert or a data integrity check.",
});
function alFresh() { return { tab: null, statuses: [], reasons: [], areas: [], q: "", open: false, period: "" }; }
function alTabsOf(p) {
  const tabs = ALERT_KINDS.map(([id, label]) => [id, label]);
  if (p.items.some((x) => x.kind === "other")) tabs.push(["other", "Other checks"]);
  return tabs;
}
function alTabOf(p) {
  const tabs = alTabsOf(p);
  if (tabs.some(([id]) => id === AL.tab)) return AL.tab;
  return tabs.find(([id]) => p.items.some((x) => x.kind === id))?.[0] || "business";
}
// The rows one tab shows: its kind, with the chosen comparison period applied (a period family shows one period at a time).
function alView(p = alertPresented()) {
  const tab = alTabOf(p);
  const tabItems = p.items.filter((x) => x.kind === tab);
  const periods = alertPeriods(tabItems);
  const period = periods.length ? (periods.includes(AL.period) ? AL.period : periods[0]) : "";
  return { p, tab, tabItems, periods, period, rows: applyPeriod(tabItems, period) };
}
const alFilterCount = () => AL.statuses.length + AL.reasons.length + AL.areas.length;
const alFiltered = (rows) => {
  const q = AL.q.trim().toLowerCase();
  return filterAlerts(rows, { statuses: AL.statuses, reasons: AL.reasons, areas: AL.areas }).filter((x) => !q || `${x.title} ${x.areaLabel}`.toLowerCase().includes(q));
};
const alToggle = (arr, v) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
const alDl = (pairs) => pairs.filter(([, v]) => v).map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`).join("");
const alWhen = (v) => (v ? xsWhen(v) : "");
const alHuman = (v) => (v ? String(v).toLowerCase().replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) : "");
const ADDITIVITY = Object.freeze({
  NON_ADDITIVE_ACROSS_GRAINS_AND_PERIODS: "Monetary effects overlap across entity levels and periods. They must not be added together.",
  OVERLAPPING_AGE_BANDS_AND_DEBTOR_EXPOSURE: "Age bands and debtor exposures overlap: the over-180-day bills are part of the over-90-day bills. Do not add them.",
  SUBSET_OF_LONG_AGED_EXPOSURE: "These debtors' exposure is part of the long-aged receivables. Do not add it to them.",
});
// What is shown under a row title: the server's own comparison or exposure, never a derived or summed figure.
function alSubOf(it) {
  if (it.group !== "attention" && it.group !== "opportunity") return "";
  const c = it.comparison;
  if (c && c.absolute_change !== null) {
    const prior = /PRIOR_YEAR/.test(String(it.scope?.assessment_basis || "")) ? "same period last year" : "the comparison period";
    return `${formatCurrencyINR(c.absolute_change)}${c.percentage_change !== null ? ` (${pct(c.percentage_change)})` : ""} vs ${prior}`;
  }
  if (it.exposureAmount !== null) return `Exposure ${formatCurrencyINR(it.exposureAmount)}`;
  return "";
}
// Presentation modes (server-supplied): an overall comparison leads with the financial change; every other mode leads with its count.
const alIsPublished = (it) => !it.delivery || it.delivery === "PUBLISHED";
const alIsCmp = (it) => it.presentationMode === "OVERALL_FINANCIAL_COMPARISON" && alIsPublished(it) && it.state !== "UNAVAILABLE" && !!it.comparison && it.comparison.absolute_change !== null;
const alCmpText = (it) => `${formatCurrencyINR(it.comparison.absolute_change)}${it.comparison.percentage_change !== null ? ` (${pct(it.comparison.percentage_change)})` : ""}`;
function alFigureCell(it) {
  if (alIsCmp(it)) return `<b class="al-fig">${escapeHtml(formatCurrencyINR(it.comparison.absolute_change))}</b>${it.comparison.percentage_change !== null ? ` <span class="al-of">(${escapeHtml(pct(it.comparison.percentage_change))})</span>` : ""}`;
  if (it.figure.n === null) return `<span class="al-fig al-fig-na">Not available</span>`;
  return alCountHtml(it, "");
}
// Controlled server codes shown as words. SKU_GODOWN is a position (one SKU in one godown), never a SKU count; the godown codes use the
// names the Finished Goods lens already uses.
const AL_WORDS = Object.freeze({ SKU_GODOWN: "SKU and godown positions", HO_IK: "IK", HO_OK: "OK", KKD: "KKD" });
const alWord = (v) => (v ? AL_WORDS[String(v).toUpperCase()] || alHuman(v).replace(/Sku/g, "SKU").replace(/Inr/g, "INR").toLowerCase().replace(/^./, (c) => c.toUpperCase()) : "");
const alGodownLine = (g, it) => {
  const n = (k) => (typeof g[k] === "number" ? formatIntegerIN(g[k]) : null);
  const bits = [n("forecast_positions") ? `${n("forecast_positions")} with demand` : "", n("stock_positions") ? `${n("stock_positions")} with stock evidence` : "", n("unobserved_positions") ? `${n("unobserved_positions")} without` : "", /zero/.test(it.key) && n("explicit_zero_positions") ? `${n("explicit_zero_positions")} explicit zero` : "", /low/.test(it.key) && n("low_positions") ? `${n("low_positions")} low cover` : "", /excess/.test(it.key) && n("excess_positions") ? `${n("excess_positions")} excess cover` : ""].filter(Boolean);
  return `<li>${escapeHtml(alWord(g.godown_code))} <small>${escapeHtml(bits.join(" · "))}</small></li>`;
};
// "1 of 25 organizations" where the server supplies the assessed population, otherwise "10 WIP batches". One line, no wrapping.
function alCountHtml(it, suffix) {
  const d = alertDenominator(it);
  const unit = d !== null ? it.unit?.plural || it.figure.unit : it.figure.unit;
  return `<b class="al-fig">${escapeHtml(formatIntegerIN(it.figure.n))}</b>${d !== null ? ` <span class="al-of">of ${escapeHtml(formatIntegerIN(d))}</span>` : ""} <span class="al-unit">${escapeHtml(unit)}${suffix}</span>`;
}
function alEntityLine(e, it) {
  const id = ["entity_id", "debtor_id", "id", "product_id"].map((k) => e[k]).find((v) => v !== undefined && v !== null);
  const path = Array.isArray(e.classification_path) ? e.classification_path.filter(Boolean).join(" / ") : "";
  const name = ["entity_name", "name", "label", "debtor_name"].map((k) => e[k]).find((v) => v) || path;
  const parts = [];
  if (hasValue(e.exposure)) parts.push(formatCurrencyINR(e.exposure));
  if (hasValue(e.absolute_change)) parts.push(`${formatCurrencyINR(e.absolute_change)}${hasValue(e.percentage_change) ? ` (${pct(e.percentage_change)})` : ""}`);
  if (hasValue(e.bill_count)) parts.push(`${formatIntegerIN(e.bill_count)} ${Number(e.bill_count) === 1 ? "bill" : "bills"}`);
  const lead = name ? String(name) : `${alWord(e.entity_type || it.scope?.entity_scope || "Reference").replace(/s$/i, "")} ${id ?? ""}`.trim();
  return `<li>${escapeHtml(lead)}${parts.length ? ` <small>${escapeHtml(parts.join(" · "))}</small>` : ""}</li>`;
}
const isObjLike = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
function alDetailInner(it) {
  const st = STATUS_TEXT[it.status] || STATUS_TEXT.source;
  const published = !it.delivery || it.delivery === "PUBLISHED";
  const d = alertDenominator(it);
  const top = `<p class="al-dlg-top"><span class="al-area-tag">${alAreaIcon(it.area, 14)}<span>${escapeHtml(it.areaLabel)}</span></span><span class="al-pill al-pill-${st.tone}" title="${escapeHtml(st.note)}">${escapeHtml(st.label)}</span><span class="al-area-tag al-kind-tag"><span>${escapeHtml(it.kindLabel)}</span></span></p>`;
  const why = published && it.evidenceDetail?.explanation ? it.evidenceDetail.explanation : st.note;
  const prior = /PRIOR_YEAR/.test(String(it.scope?.assessment_basis || "")) ? "same period last year" : "the comparison period";
  const fig = alIsCmp(it)
    ? `<p class="al-dlg-fig"><span class="al-figure">${alFigureCell(it)}</span><span class="al-sub">${escapeHtml(`${formatCurrencyINR(it.comparison.current_value)} this period vs ${formatCurrencyINR(it.comparison.previous_value)} ${prior}`)}</span></p>`
    : it.figure.n === null
    ? `<p class="al-dlg-fig"><span class="al-figure al-fig-na"><b class="al-fig">Not available</b></span><span class="al-sub">${escapeHtml(why)}</span></p>`
    : `<p class="al-dlg-fig"><span class="al-figure">${alCountHtml(it, d !== null ? " assessed" : "")}</span>${alSubOf(it) ? `<span class="al-sub">${escapeHtml(alSubOf(it))}</span>` : ""}</p>`;
  const c = it.comparison;
  const flagged = c ? `${c.threshold_percentage !== null ? `${formatNumberIN(c.threshold_percentage)}% or more` : ""}${c.threshold_percentage !== null && c.threshold_absolute !== null ? " and " : ""}${c.threshold_absolute !== null ? `${formatCurrencyINR(c.threshold_absolute)} or more` : ""}` : "";
  const cmp = c && published && c.current_value !== null
    ? `<dl class="al-dlg-dl al-cmp">${alIsCmp(it) ? "" : `<div><dt>This period</dt><dd>${escapeHtml(formatCurrencyINR(c.current_value))}</dd></div><div><dt>Same period last year</dt><dd>${escapeHtml(formatCurrencyINR(c.previous_value))}</dd></div><div><dt>Change</dt><dd>${escapeHtml(formatCurrencyINR(c.absolute_change))}${c.percentage_change !== null ? ` (${escapeHtml(pct(c.percentage_change))})` : ""}</dd></div>`}<div><dt>Flagged when</dt><dd>${escapeHtml(flagged)}</dd></div></dl>` : "";
  const exposure = it.exposureAmount !== null && published ? alDl([["Receivable exposure", `${formatCurrencyINR(it.exposureAmount)}${it.exposureBasis?.basis ? ` (${alHuman(it.exposureBasis.basis).toLowerCase()})` : ""}`]]) : "";
  const add = ADDITIVITY[it.metrics?.additivity] || (it.metrics?.additivity ? alHuman(it.metrics.additivity) : "");
  const ents = published && it.entities.length ? `<p class="al-dlg-h">Selected affected entities (up to five; not the complete list)</p><ul class="sx-rv-list">${it.entities.map((e) => alEntityLine(e, it)).join("")}</ul>` : "";
  const prev = it.evidenceDate && it.delivery && it.delivery !== "PUBLISHED";
  const r = it.refresh, s = it.scope || {};
  const evid = alDl([
    [prev ? "Previous evidence date" : "Evidence date", it.evidenceDate ? formatDateIN(it.evidenceDate) : ""],
    ["Source evidence date", s.source_evidence_date && s.source_evidence_date !== it.evidenceDate ? formatDateIN(s.source_evidence_date) : ""],
    ["Assessment date", s.assessment_date ? formatDateIN(s.assessment_date) : ""],
    [s.period ? `Assessment period (${AL_PERIOD_LABELS[String(s.period).toUpperCase()] || s.period})` : "Assessment period", s.period_start && s.period_end ? dateRange(s.period_start, s.period_end) : ""],
    ["Compared with", s.comparison_start && s.comparison_end ? dateRange(s.comparison_start, s.comparison_end) : ""],
    ["Population", alWord(s.entity_scope)], ["Godowns", Array.isArray(s.godown_codes) ? s.godown_codes.map(alWord).join(", ") : ""], ["Assessed population", alIsCmp(it) && d !== null ? `${formatIntegerIN(d)} ${d === 1 ? it.unit?.singular || "" : it.unit?.plural || ""}`.trim() : ""], ["Completeness", published && it.evidenceDetail?.explanation ? "" : alHuman(s.completeness)],
    ["Reasons", published && it.evidenceDetail?.reasonCodes.length ? it.evidenceDetail.reasonCodes.map(alHuman).join("; ") : ""], ["Next scheduled refresh", published && it.evidenceDetail?.expectedNextRefreshAt ? alWhen(it.evidenceDetail.expectedNextRefreshAt) : ""], ...(published && it.evidenceDetail ? Object.entries(it.evidenceDetail.counts).map(([k, v]) => [alHuman(k), formatIntegerIN(v)]) : []), ["Assessment basis", alHuman(s.basis || s.assessment_basis)],
    ["Computed", alWhen(r?.computedAt)], ["Published", alWhen(r?.publishedAt)], ["Valid until", alWhen(r?.validUntil)],
    ["Last update attempt", r?.lastAttemptAt ? `${alWhen(r.lastAttemptAt)}${r.lastAttemptStatus ? ` (${alHuman(r.lastAttemptStatus).toLowerCase()})` : ""}` : ""],
    ["Evidence basis", it.evidenceBasis ? ALERT_BASIS_LABELS[it.evidenceBasis] || alHuman(it.evidenceBasis) : ""],
  ]);
  const gods = published && Array.isArray(it.metrics?.godowns) && it.metrics.godowns.length ? `<p class="al-dlg-h">By godown</p><ul class="sx-rv-list">${it.metrics.godowns.filter(isObjLike).map((g) => alGodownLine(g, it)).join("")}</ul>` : "";
  const main = published && it.state !== "UNAVAILABLE"
    ? alDl([["What this shows", it.summary], ["Why it matters", it.implication], ["What to review next", it.nextStep], ["Note on the count", it.findingsNote], ["Not to be added", add]])
    : alDl([["What this shows", it.summary], ["Status", why], ["What to review next", published ? it.nextStep : ""]]);
  const go = it.drill ? `<p class="al-dlg-go"><button type="button" class="al-go" data-alert-go="${escapeHtml(it.key)}">${escapeHtml(it.drill.label)}</button></p>` : "";
  return `${top}${fig}<dl class="al-dlg-dl">${main}</dl>${exposure ? `<dl class="al-dlg-dl">${exposure}</dl>` : ""}${cmp}${ents}${evid ? `<details class="al-evid"><summary>Evidence and publication</summary><dl class="al-dlg-dl">${evid}</dl>${gods}</details>` : ""}${go}`;
}
function openAlertDetail(key, trigger) {
  const it = alertPresented().items.find((x) => x.key === key);
  if (!it) return;
  openPanelDialog({ title: it.title, trigger, hostHtml: `<div class="al-dlg" data-alert-detail="${escapeHtml(it.key)}">${alDetailInner(it)}</div>` });
}
function alRowHtml(it) {
  return `<tr class="al-tr al-t-${AL_TONE[it.group]}" data-alert="${escapeHtml(it.key)}" data-state="${escapeHtml(it.state)}" data-status="${escapeHtml(it.status)}" data-delivery="${escapeHtml(it.delivery || "")}" data-kind="${escapeHtml(it.kind)}" data-area="${escapeHtml(it.area)}" tabindex="0" aria-haspopup="dialog">
    <td><span class="al-title"><i class="al-dot" aria-hidden="true"></i>${escapeHtml(it.title)}</span></td>
    <td>${escapeHtml(it.areaLabel)}</td>
    <td>${alStatusBadge(it)}</td>
    <td class="num al-figure${it.figure.n === null ? " al-fig-na" : ""}">${alFigureCell(it)}</td></tr>`;
}
function alTableHtml(v) {
  const shown = alFiltered(v.rows);
  const active = alFilterCount() > 0 || AL.q.trim() !== "";
  const label = alTabsOf(v.p).find(([id]) => id === v.tab)?.[1] || "Management alerts";
  const table = shown.length
    ? `<div class="ei-table-wrap al-reg-wrap"><table class="ei-table al-table" aria-label="${escapeHtml(label)}"><thead><tr><th>Check</th><th>Business area</th><th>Status</th><th class="num">Findings</th></tr></thead><tbody>${shown.map(alRowHtml).join("")}</tbody></table></div>`
    : `<div class="ei-state ei-state-unavailable" role="status">No checks match the selected filters. <button type="button" class="al-reset" data-al-reset>Clear filters</button></div>`;
  return { table, count: `${formatIntegerIN(shown.length)} of ${formatIntegerIN(v.rows.length)}`, active };
}
function alPeriodHtml(v) {
  if (!v.periods.length) return "";
  const opts = v.periods.map((per) => {
    return `<option value="${escapeHtml(per)}"${per === v.period ? " selected" : ""}>${escapeHtml(AL_PERIOD_LABELS[per] || per)}</option>`;
  }).join("");
  return `<div class="sx-ctls al-ctls" data-n="1"><label class="sx-chip sx-chip-info sx-chip-date sx-ctl" title="Choose the comparison period for the Sales assessments"><span class="sx-ctl-l">Comparison</span> <select id="alPeriod" aria-label="Comparison period">${opts}</select></label></div>`;
}
function alToolsHtml(v) {
  const n = alFilterCount();
  const rows = v.rows;
  const cnt = (f) => rows.filter(f).length;
  const areas = alertAreas(rows);
  const check = (attr, val, on, label, count) => `<label class="ei-check"><input type="checkbox" ${attr}="${escapeHtml(val)}"${on ? " checked" : ""}><span>${escapeHtml(label)}${count === undefined ? "" : ` <b>${formatIntegerIN(count)}</b>`}</span></label>`;
  const reasons = REASON_GROUPS.filter(([id]) => cnt((x) => x.status === id) > 0 || AL.reasons.includes(id));
  const t = alTableHtml(v);
  return `${alPeriodHtml(v)}<div class="al-toolbar ei-toolbar">
    <div id="alFilters" class="ei-filters${AL.open ? " is-open" : ""}">
      <button type="button" class="ei-ctl ei-ctl-filter${n ? " is-active" : ""}" id="alFilterToggle" title="Filters${n ? ` (${n} active)` : ""}" aria-label="Filters${n ? `, ${n} active` : ""}" aria-haspopup="dialog" aria-expanded="${AL.open}" aria-controls="alFilterFields">${GLYPH("filter", 16)}${n ? `<span class="ei-ctl-badge" aria-hidden="true">${n}</span>` : ""}</button>
      <div id="alFilterFields" class="ei-filter-fields ei-pop" role="dialog" aria-labelledby="alFilterTitle" tabindex="-1">
        <div class="ei-filter-sheet-head"><strong id="alFilterTitle" tabindex="-1">Filters</strong><button type="button" class="ei-ctl ei-ctl-close" id="alFilterClose" aria-label="Close filters" title="Close">${ICON_X}</button></div>
        <section class="ei-filter-sec" aria-label="Status"><h3 class="ei-filter-group">Status</h3><div class="al-checks">${STATUS_GROUPS.filter(([id]) => id !== "opportunity" || v.tab === "business").map(([id, label]) => check("data-al-fs", id, AL.statuses.includes(id), label, cnt((x) => x.group === id))).join("")}</div></section>
        ${reasons.length ? `<section class="ei-filter-sec" aria-label="Why unavailable"><h3 class="ei-filter-group">Why unavailable</h3><div class="al-checks">${reasons.map(([id, label]) => check("data-al-fr", id, AL.reasons.includes(id), label, cnt((x) => x.status === id))).join("")}</div></section>` : ""}
        <section class="ei-filter-sec" aria-label="Business area"><h3 class="ei-filter-group">Business area</h3><div class="al-checks">${areas.map((m) => check("data-al-fa", m.id, AL.areas.includes(m.id), m.label, m.n)).join("")}</div></section>
        <div class="ei-filter-foot"><button type="button" class="mis-retry-btn" id="alFilterReset"${n ? "" : " disabled"}>Reset</button><button type="button" class="mis-retry-btn ei-primary" id="alFilterDone">Done</button></div>
      </div>
    </div>
    <div class="al-search-wrap ei-searchbox"><span class="ei-search-icon" aria-hidden="true">${GLYPH("search", 14)}</span>
      <input id="alSearch" type="search" value="${escapeHtml(AL.q)}" maxlength="60" placeholder="Search checks or business area" aria-label="Search checks by title or business area" autocomplete="off" enterkeyhint="search" /><span id="alCount" class="ei-searchcount" role="status" aria-live="polite" title="Checks shown of all checks in this view">${t.count}</span></div>
  </div>
  <div id="alReg">${t.table}</div>`;
}
const AL_TILE_INFO = Object.freeze({
  attention: { note: "Assessments where the server found items that management should look at.", detail: "A count of assessments, not of affected records. Different checks count different things, so these are never added into a score." },
  opportunity: { note: "Qualifying positive movements, such as product sales growth.", detail: "For review only. An opportunity is not counted as a problem." },
  unavailable: { note: "Assessments with no usable result: still awaiting publication, expired, not updated, or without enough source evidence.", detail: "Never read as clear: nothing is known about these checks." },
  clear: { note: "Assessments that found nothing within the scope and evidence they cover.", detail: "The catalogue is partial, so this is not an all-clear for the business." },
  areas: { note: "Business areas with at least one assessment that needs attention.", detail: "Counted from the assessments on this tab." },
});
function alKpisHtml(v) {
  const c = alertCounts(v.tabItems);
  const of = `of ${formatIntegerIN(c.total)} ${c.total === 1 ? "assessment" : "assessments"}`;
  const areas = new Set(v.tabItems.filter((x) => x.group === "attention").map((x) => x.area)).size;
  const lim = alReasonText(c);
  const cells = v.tab === "business"
    ? [prdKpi("Need attention", formatIntegerIN(c.attention), of, AL_TILE_INFO.attention), prdKpi("Opportunities", formatIntegerIN(c.opportunity), "positive movements", AL_TILE_INFO.opportunity),
      prdKpi("Unavailable", formatIntegerIN(c.unavailable), lim || "not counted as clear", AL_TILE_INFO.unavailable), prdKpi("No findings", formatIntegerIN(c.clear), "within scope assessed", AL_TILE_INFO.clear)]
    : [prdKpi("Need review", formatIntegerIN(c.attention), of, AL_TILE_INFO.attention), prdKpi("Unavailable", formatIntegerIN(c.unavailable), lim || "not counted as clear", AL_TILE_INFO.unavailable),
      prdKpi("No findings", formatIntegerIN(c.clear), "within scope assessed", AL_TILE_INFO.clear), prdKpi("Areas to review", formatIntegerIN(areas), "business areas", AL_TILE_INFO.areas)];
  return `<section class="sd-panel sd-sum prd-kpis xs-kpis al-kpis" role="group" aria-label="Assessment summary"><div class="sd-sum-body">${cells.join("")}</div></section>`;
}
function alBasisHtml() {
  const vm = alertsViewModel(ALERTS), p = alertPresented(), v = alView(p);
  const fresh = [vm.servedAt ? `Retrieved ${xsWhen(vm.servedAt)}` : "", vm.generatedAt ? `Latest computation ${xsWhen(vm.generatedAt)}` : ""].filter(Boolean).join(" · ");
  const lines = [vm.partial ? "This is a partial catalogue. “No findings” means nothing was found within the scope and evidence that check covers; it is not an all-clear for the business." : "", "Counts are of assessments, not of affected records, and different checks count different things (bills, debtors, SKUs, batches), so they are never added together. Money from different checks or periods can overlap and is never summed here.", "An assessment can be published yet unavailable because its source evidence is insufficient; or it can still await publication, need an update, or have failed its last update. These are shown separately and none is read as clear.", fresh ? `${fresh}. Each assessment carries its own evidence date and publication times; open a check to see them.` : "", "Only checks for the data you are permitted to view are listed, so an absent check is not a clear result. Review only: this lens has no acknowledgement or other action controls. Open takes you to the matching view, which applies its own access checks."].filter(Boolean);
  return `<p class="prd-kicker">This view</p><p class="ei-note">${escapeHtml(AL_INTRO[v.tab] || "")}</p><p class="prd-kicker">Basis</p><ul class="hx-basis-list">${lines.map((l) => `<li><span>${escapeHtml(l)}</span></li>`).join("")}</ul>`;
}
function alertsBodyHtml(vm, p) {
  const v = alView(p);
  const tabs = alTabsOf(p).map(([id, label]) => `<button type="button" role="tab" id="alTab-${id}" class="sx-tab${v.tab === id ? " active" : ""}" data-al-tab="${id}" aria-selected="${v.tab === id}" aria-controls="alView" tabindex="${v.tab === id ? "0" : "-1"}">${escapeHtml(label)}</button>`).join("");
  const evid = p.summary.latestEvidence ? `Evidence to ${formatDateIN(p.summary.latestEvidence)}` : "";
  const fresh = [vm.servedAt ? `Retrieved ${xsWhen(vm.servedAt)}` : "", vm.generatedAt ? `Latest computation ${xsWhen(vm.generatedAt)}` : ""].filter(Boolean).join(" · ");
  const body = v.tabItems.length
    ? `${alKpisHtml(v)}${alToolsHtml(v)}`
    : `<div class="ei-state ei-state-unavailable" role="status">${v.tab === "business" ? "No business alerts are available to your account yet. This is not an all-clear." : "The server reported no data integrity checks. This is not an all-clear."}</div>`;
  return `
      <div class="xs-bar al-bar"><div class="sx-seg xs-tabs al-tabs" role="tablist" aria-label="Management alert views">${tabs}</div><div class="prd-bar-acts">${evid ? `<span class="al-evchip" title="${escapeHtml(fresh)}">${escapeHtml(evid)}</span>` : ""}<button type="button" class="ei-ctl prd-panel-btn" data-al-basis aria-haspopup="dialog" title="What these assessments cover and what they do not">${GLYPH("info", 16)}<span>Basis</span></button></div></div>
      <div id="alView" role="tabpanel" aria-labelledby="alTab-${v.tab}" class="al-view">${body}</div>`;
}
function alAfterRender() {
  document.body.classList.toggle("ei-sheet-lock", AL.open && isPhoneFilters() && ACTIVE_TAB === "alerts");
  const f = $("alFilterFields");
  if (f && AL.open && !isPhoneFilters()) { f.style.left = "0px"; const r = f.getBoundingClientRect(); if (r.right > window.innerWidth - 12) f.style.left = `${Math.min(0, window.innerWidth - 12 - r.right)}px`; f.style.maxHeight = `${Math.max(200, Math.min(520, Math.floor(window.innerHeight - f.getBoundingClientRect().top - 12)))}px`; }
}
function alSetOpen(open, { restoreFocus = false } = {}) {
  AL.open = !!open; renderAlertsLens();
  if (AL.open) { const t = $("alFilterTitle"); (t && t.offsetParent ? t : $("alFilterFields"))?.focus?.({ preventScroll: true }); }
  else if (restoreFocus) $("alFilterToggle")?.focus?.();
}
function alRefreshRegister() {
  const h = $("alReg"), c = $("alCount");
  if (!h || !c) { renderAlertsLens(); return; }
  const t = alTableHtml(alView());
  h.innerHTML = t.table; c.textContent = t.count;
  applyRecordCards(h);
}
function alKeys(ev) {
  if (ev.key === "Escape" && AL.open) { ev.preventDefault(); alSetOpen(false, { restoreFocus: true }); return; }
  const row = ev.target.closest?.("tr[data-alert]");
  if (row && (ev.key === "Enter" || ev.key === " ") && ev.target === row) { ev.preventDefault(); openAlertDetail(row.getAttribute("data-alert"), row); return; }
  const tabs = ev.target.closest?.(".al-tabs");
  if (tabs && ["ArrowRight", "ArrowLeft", "Home", "End"].includes(ev.key)) {
    const btns = [...tabs.querySelectorAll("[data-al-tab]")]; const i = btns.indexOf(document.activeElement); if (i < 0) return;
    ev.preventDefault();
    const n = ev.key === "Home" ? 0 : ev.key === "End" ? btns.length - 1 : (i + (ev.key === "ArrowRight" ? 1 : -1) + btns.length) % btns.length;
    AL = { ...alFresh(), tab: btns[n].getAttribute("data-al-tab") }; renderAlertsLens(); tabPanel?.querySelector(`[data-al-tab="${AL.tab}"]`)?.focus?.({ preventScroll: true });
  }
}
// Every click on the alert surfaces (Overview card, lens strips, the lens itself). Returns true when it handled the click.
function alClick(ev) {
  const t = ev.target;
  const card = t.closest("[data-al-card-state], [data-al-card-kind], [data-al-card-item]");
  if (card) {
    const items = alertPresented().items;
    const s = card.getAttribute("data-al-card-state"), k = card.getAttribute("data-al-card-kind"), key = card.getAttribute("data-al-card-item");
    if (key) { const it = items.find((x) => x.key === key); if (it) alertsOpenWith({ tab: it.kind, areas: [it.area], statuses: ["attention"], period: it.period }); }
    else if (k) alertsOpenWith({ tab: k });
    else alertsOpenWith({ tab: alKindWith(items, (x) => x.group === s), statuses: s ? [s] : [] });
    return true;
  }
  if (ACTIVE_TAB !== "alerts") return false;
  const tab = t.closest("[data-al-tab]");
  if (tab) { AL = { ...alFresh(), tab: tab.getAttribute("data-al-tab") }; renderAlertsLens(); tabPanel?.querySelector(`[data-al-tab="${AL.tab}"]`)?.focus?.({ preventScroll: true }); return true; }
  const basis = t.closest("[data-al-basis]");
  if (basis) { openPanelDialog({ title: "Basis and limits", trigger: basis, wide: true, hostHtml: alBasisHtml() }); return true; }
  if (t.closest("#alFilterToggle")) { alSetOpen(!AL.open, { restoreFocus: true }); return true; }
  if (t.closest("#alFilterClose, #alFilterDone")) { alSetOpen(false, { restoreFocus: true }); return true; }
  if (t.closest("#alFilterReset")) { AL = { ...alFresh(), tab: AL.tab, period: AL.period, open: true, q: AL.q }; renderAlertsLens(); return true; }
  if (t.closest("[data-al-reset]")) { AL = { ...alFresh(), tab: AL.tab, period: AL.period, open: AL.open }; renderAlertsLens(); return true; }
  if (AL.open && !t.closest("#alFilters")) { AL.open = false; renderAlertsLens(); }
  const row = t.closest("tr[data-alert]");
  if (row && !t.closest("a, button, input, select")) { openAlertDetail(row.getAttribute("data-alert"), row); return true; }
  return false;
}
function alChange(ev) {
  const t = ev.target;
  if (ACTIVE_TAB === "alerts" && t?.id === "alPeriod") { AL.period = t.value; renderAlertsLens(); $("alPeriod")?.focus?.({ preventScroll: true }); return true; }
  if (ACTIVE_TAB !== "alerts" || !t?.matches?.("[data-al-fs], [data-al-fr], [data-al-fa]")) return false;
  if (t.hasAttribute("data-al-fs")) AL.statuses = alToggle(AL.statuses, t.getAttribute("data-al-fs"));
  else if (t.hasAttribute("data-al-fr")) AL.reasons = alToggle(AL.reasons, t.getAttribute("data-al-fr"));
  else AL.areas = alToggle(AL.areas, t.getAttribute("data-al-fa"));
  const sel = t.hasAttribute("data-al-fs") ? `[data-al-fs="${t.getAttribute("data-al-fs")}"]` : t.hasAttribute("data-al-fr") ? `[data-al-fr="${t.getAttribute("data-al-fr")}"]` : `[data-al-fa="${t.getAttribute("data-al-fa")}"]`;
  renderAlertsLens(); tabPanel.querySelector(sel)?.focus?.({ preventScroll: true });
  return true;
}

function renderAlertsLens() {
  if (!tabPanel || ACTIVE_TAB !== "alerts") return;
  const vm = alertsViewModel(ALERTS);
  let body;
  if (vm.state === "loading") body = `<div class="ei-state" role="status"><span class="table-loading-spinner" aria-hidden="true"></span> Loading alerts...</div>`;
  else if (vm.state === "ok") body = alertsBodyHtml(vm, alertPresented());
  else if (vm.state === "empty") body = `<div class="ei-state ei-state-unavailable" role="status">${escapeHtml(vm.title)}. The absence of rows does not mean there is nothing to review.</div>`;
  else {
    body = `<div class="ei-state ${vm.state === "unavailable" ? "ei-state-unavailable" : "error"}" role="${vm.state === "unavailable" ? "status" : "alert"}"><h3 class="ei-section-title" id="eiAlertsTitle">${escapeHtml(vm.title)}</h3><p>${escapeHtml(vm.body)}</p>${vm.state === "error" || vm.state === "expired" ? `<button type="button" class="mis-retry-btn" data-mis-retry="alerts">Retry</button>` : ""}</div>`;
  }
  tabPanel.innerHTML = `
    <div class="ei-lens ei-lens-alerts">
      ${lensHeadHtml("Management Alerts")}
      <section class="ei-alerts al" aria-label="Management alerts">
        ${body}
      </section>
    </div>`;
  alAfterRender();
}

// Production Performance (R8). ONE canonical source: ei_production_performance (five modes). The lens never loads a legacy production
// valuation, count view or evidence report. Request state is per mode and per scope: a mode already loaded for the current scope is not
// requested again, the Pipeline ignores the period, and a failed request waits for an explicit Retry (no automatic retry loop).
// ---------------------------------------------------------------------------
// The Overview group still reads these live counts; the Production lens itself does not.
const PRODUCTION_COUNT_FIELDS = Object.freeze([
  "active_pipeline_batch_count",
  "work_in_process_batch_count",
  "overdue_work_in_process_batch_count",
  "finished_goods_bulk_batch_count",
  "bottled_stock_batch_count",
  "total_canonical_batch_count",
]);

function istToday() {
  // YYYY-MM-DD in Asia/Kolkata (en-CA formats as ISO).
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

const ppRes = () => ({ status: "idle", data: null, rows: [], message: "", sig: "", more: false, moreError: "" });
const ppFresh = () => ({
  mode: PP_DEFAULT_MODE, period: "month", from: "", to: "", product: "", productName: "", search: "", searchText: "", filters: ppNoFilters(), draftNote: "",
  hier: { status: "idle", rows: [], message: "" },
  res: Object.fromEntries(PP_MODES.map((m) => [m.id, ppRes()])), navOpen: false, filtersOpen: false, exporting: false, note: "",
});
let PP = ppFresh();
const ppSig = (mode = PP.mode) => ppScopeKey(mode, PP);
const ppCur = () => PP.res[PP.mode];
const ppLive = (mode) => (PP.res[mode].sig === ppSig(mode) && (PP.res[mode].status !== "ok" || Date.now() - (PP.res[mode].at || 0) < PP_TTL) ? PP.res[mode] : null); // a result is only current when its scope key matches
const ppToday = () => istToday();
const ppKpi = (label, value, sub, info) => xsKpi(label, escapeHtml(value), sub ? escapeHtml(sub) : "", info);
const PP_TTL = 5 * 60 * 1000; // a loaded result is reused for five minutes within the same scope
const ppQty = (v, uom) => (hasValue(v) ? `${formatNumberIN(v)}${uom ? ` ${uom}` : ""}` : "Unavailable");
const ppProductLabel = (id, name) => productLabel(id, name);
const PP_INFO = {
  scope: { note: "Records dated within the period, up to its end date.", detail: "Receipts, filling and transfers use the dates the records carry. Records without a date cannot be placed in a period; they stay visible in Exceptions." },
  pipeline: { note: "Where every batch stands today. The period does not apply.", detail: "The pipeline is a current position: it uses today's stock and movement records, whatever period is chosen above." },
  receipts: { note: "Bulk quantity recorded into finished-goods bulk stock, by unit.", detail: "Kg, L and Nos are different units and are never added together. Reversed receipts net to zero." },
  batches: { note: "Batches identified from the receipts in the period.", detail: "A batch is counted once however many receipts it has." },
  filling: { note: "Packs recorded as filled from bulk into finished packs.", detail: "Filling and finished-goods transfer are separate operations with separate counts; later labelling and cartoning are not counted here." },
  transfer: { note: "Packs recorded as transferred into finished goods.", detail: "A different operation from filling. The two are never added together." },
  reference: { note: "Bulk receipts priced at the approved costing reference. A reference value, not a book or sales amount.", detail: "Only receipts whose batch, unit and rate are all verified are valued. A covered subtotal is labelled with how many receipts it covers." },
  tally: { note: "Accounting value of the finished-goods transfer as recorded in Tally.", detail: "The Tally transfer value is reported independently of the production reference valuation and has not been reconciled against it. It is never combined with the receipt or reference values." },
  plans: { note: "Production plan headers that overlap the period, with their status.", detail: "An applied header alone does not make a frozen target. Plan achievement is not shown until a comparable approved target exists." },
  yield: { note: "Cumulative qualified receipts against the standard finished yield (corrected batch size less process loss).", detail: "A batch measure: it is read once per batch, not added across its receipt rows. It can exceed 100%." },
  evidence: { note: "Records whose source evidence needs review.", detail: "Includes receipt lineage, batch record and unit findings, SKU classification, date and missing-line findings, and filling records without a verified bulk receipt." },
};

// ---- requests -----------------------------------------------------------------------------------------------------------------------
function ppSetRange(period) {
  PP.period = period;
  if (period !== "custom") { const r = ppPeriodRange(period, ppToday()); PP.from = r.from; PP.to = r.to; }
}
async function ppLoad(mode, { more = false, force = false } = {}) {
  if (!can("production") || !tabPanel) return;
  const sig = ppSig(mode), key = `pp:${mode}`, cur = PP.res[mode];
  if (!more && !force && cur.sig === sig && (cur.status === "ok" || cur.status === "loading")) return;
  if (more && (cur.sig !== sig || cur.status !== "ok" || !cur.more)) return;
  if (mode !== "pipeline") {
    const err = ppScopeError({ from: PP.from, to: PP.to, today: ppToday() });
    if (err) { PP.res[mode] = { ...ppRes(), status: "invalid", message: err, sig }; ppRender(); return; }
  }
  const token = beginRequest(key);
  const offset = more ? cur.rows.length : 0;
  if (more) { cur.moreError = ""; cur.loadingMore = true; } else PP.res[mode] = { ...ppRes(), status: "loading", sig };
  ppRender();
  const { data, error } = await settle(supabase.rpc(PP_RPC, ppArgs(mode, PP, { offset, limit: mode === "pipeline" ? 100 : PP_PAGE_SIZE })));
  if (!isLatestRequest(key, token) || ppSig(mode) !== sig) return;
  const r = PP.res[mode];
  if (error) {
    const status = classifyApiError(error);
    if (status === "error" || status === "timeout") console.error("[MIS] ei_production_performance failed", error);
    if (more) { r.loadingMore = false; r.moreError = errorMessage(error); }
    else PP.res[mode] = { ...ppRes(), status, message: errorMessage(error), sig };
    if (status === "error" && mode === PP.mode) ACTIVE_TAB_FAILED = true;
  } else if (!data || typeof data !== "object" || Array.isArray(data) || data.mode !== mode || !Array.isArray(data.rows)) {
    if (more) { r.loadingMore = false; r.moreError = "The server returned an unexpected page."; }
    else PP.res[mode] = { ...ppRes(), status: "error", message: "The server returned an unexpected response.", sig };
  } else {
    const seen = new Set(more ? r.rows.map((x) => x.row_key) : []);
    const rows = more ? [...r.rows, ...data.rows.filter((x) => !seen.has(x.row_key))] : data.rows;
    PP.res[mode] = { status: "ok", data, rows, message: "", sig, at: Date.now(), more: !!data.has_more && rows.length < Number(data.total_rows), moreError: "", loadingMore: false };
    if (PP.product && !PP.productName) { const hit = rows.find((x) => String(x.product_id) === PP.product && x.product_name); if (hit) { PP.productName = hit.product_name; ppRenderChips(); } }
  }
  ppRender();
}
// Classification hierarchy for the cascading selectors: one read of the canonical product lookup (distinct master paths). Product search
// itself is always server-side on the main RPC; nothing is filtered on the client.
async function ppLoadHier({ force = false } = {}) {
  if (!can("production") || !tabPanel) return;
  if (!force && (PP.hier.status === "ok" || PP.hier.status === "loading")) return;
  const token = beginRequest("pp:hier");
  PP.hier = { status: "loading", rows: [], message: "" };
  if (ACTIVE_TAB === "production") ppRenderTools();
  const { data, error } = await settle(supabase.rpc(PP_LOOKUP_RPC, ppLookupArgs()));
  if (!isLatestRequest("pp:hier", token)) return;
  if (error) {
    const status = classifyApiError(error);
    if (status === "error" || status === "timeout") console.error("[MIS] ei_production_product_lookup failed", error);
    PP.hier = { status: status === "unavailable" || status === "denied" ? status : "error", rows: [], message: errorMessage(error) };
  } else if (!data || typeof data !== "object" || !Array.isArray(data.hierarchy)) {
    PP.hier = { status: "error", rows: [], message: "The server returned an unexpected classification list." };
  } else PP.hier = { status: "ok", rows: ppHierarchy(data.hierarchy), message: "" };
  if (ACTIVE_TAB === "production") ppRenderTools();
}
function ppEnsure() { const m = PP.mode, r = PP.res[m]; if (r.status === "idle" || r.sig !== ppSig(m) || (r.status === "ok" && !ppLive(m))) ppLoad(m, { force: true }); }
function ppScopeChanged({ focus = "" } = {}) {
  PP.note = ""; PP.filtersOpen = false; PP.draftNote = ""; document.body.classList.remove("ei-sheet-lock");
  ppRenderChrome();
  ppEnsure();
  if (focus) $(focus)?.focus?.({ preventScroll: true });
}

// ---- shell ------------------------------------------------------------------------------------------------------------------------------
function ppSyncFromHash() {
  const r = ppRoute(window.location.hash);
  if (!r) return;
  if (r.mode) PP.mode = r.mode;
  if (r.product) { PP.product = r.product; PP.productName = ""; }
}
function ppWriteHash({ push = false } = {}) {
  const want = ppHash(PP.mode);
  try { if (window.location.hash === want) return; window.history[push ? "pushState" : "replaceState"](null, "", want); } catch { /* hash sync is a convenience only */ }
}
function loadProductionTab() {
  if (!can("production") || !tabPanel) return Promise.resolve();
  const keep = Object.fromEntries(Object.entries(PP.res).map(([k, v]) => [k, v.status === "loading" ? ppRes() : v])); // a request retired by the tab switch must not stay "loading"
  PP = { ...ppFresh(), res: keep, product: PP.product, productName: PP.productName, search: PP.search, searchText: PP.searchText, filters: PP.filters, hier: PP.hier.status === "loading" ? { status: "idle", rows: [], message: "" } : PP.hier, period: PP.period, from: PP.from, to: PP.to, mode: PP.mode };
  if (!PP.from || !PP.to) ppSetRange(PP.period);
  ppSyncFromHash();
  tabPanel.innerHTML = `
    <div class="ei-lens ei-lens-production sx-lens xs pp">
      ${lensHeadHtml("Production Performance")}
      <div class="sx-top">
        <div class="sx-nav" id="ppNav"></div>
        <div class="sx-tools sx-tools-full" id="ppTools"></div>
        <div class="sx-scope" id="ppScope" aria-label="Scope of this view"></div>
      </div>
      <div id="ppChips"></div>
      <div id="ppNotice"></div>
      <div id="ppView" class="ei-view pp-view" role="tabpanel" tabindex="-1" aria-live="polite"></div>
    </div>
    <div class="sx-backdrop" id="ppBackdrop" hidden></div>`;
  ppWriteHash();
  ppRenderChrome();
  ppRenderView();
  ppEnsure();
  ppLoadHier();
  return Promise.resolve();
}
function ppRender() { if (ACTIVE_TAB !== "production" || !$("ppView")) return; ppRenderTools(); ppRenderScope(); ppRenderView(); }
function ppRenderChrome() { if (ACTIVE_TAB !== "production" || !$("ppNav")) return; ppRenderNav(); ppRenderTools(); ppRenderScope(); ppRenderChips(); ppRenderView(); }

function ppNavHtml() {
  const groups = [...new Set(PP_MODES.map((m) => m.group))];
  const cur = ppModeOf(PP.mode);
  const idx = PP_MODES.findIndex((m) => m.id === cur.id) + 1;
  const tabs = groups.map((g) => `<span class="sx-seg-group" role="presentation"><span class="sx-seg-cap" aria-hidden="true">${escapeHtml(g)}</span>${PP_MODES.filter((m) => m.group === g).map((m) => {
    const on = m.id === cur.id;
    return `<button type="button" role="tab" id="ppTab-${m.id}" class="sx-tab${on ? " active" : ""}" data-pp-mode="${m.id}" aria-selected="${on}" aria-controls="ppView" tabindex="${on ? "0" : "-1"}">${escapeHtml(m.label)}</button>`;
  }).join("")}</span>`).join("");
  const options = groups.map((g) => `<li class="sx-sheet-group" role="presentation">${escapeHtml(g)}</li>${PP_MODES.filter((m) => m.group === g).map((m) => {
    const on = m.id === cur.id;
    return `<li role="option" id="ppOpt-${m.id}" class="sx-opt${on ? " active" : ""}" data-pp-opt="${m.id}" aria-selected="${on}" tabindex="-1"><span class="sx-opt-txt"><b>${escapeHtml(m.label)}</b><small>${escapeHtml(m.purpose)}</small></span>${on ? ICON_CHECK : ""}</li>`;
  }).join("")}`).join("");
  return `
    <div class="sx-seg" id="ppTabs" role="tablist" aria-label="Production views">${tabs}</div>
    <div class="sx-sel" id="ppSel">
      <button type="button" class="sx-sel-btn" id="ppNavBtn" aria-haspopup="listbox" aria-expanded="${PP.navOpen}" aria-controls="ppNavList" aria-label="Production view: ${escapeHtml(cur.label)}, ${escapeHtml(cur.group)} group, ${idx} of ${PP_MODES.length}. Change view">
        <span class="sx-sel-txt"><small>${escapeHtml(cur.group)}</small><b>${escapeHtml(cur.label)}</b></span>${ICON_CHEV}
      </button>
      <div class="sx-sheet" id="ppNavSheet"${PP.navOpen ? "" : " hidden"}>
        <div class="sx-sheet-head"><strong id="ppNavTitle">Production views</strong><button type="button" class="ei-ctl ei-ctl-close" id="ppNavClose" aria-label="Close view list" title="Close">${ICON_X}</button></div>
        <ul class="sx-list" id="ppNavList" role="listbox" aria-labelledby="ppNavTitle">${options}</ul>
      </div>
    </div>`;
}
function ppRenderNav() { const h = $("ppNav"); if (h) { h.innerHTML = ppNavHtml(); $("ppView")?.setAttribute("aria-labelledby", `ppTab-${PP.mode}`); } }
function ppSetNavOpen(open, { restoreFocus = false } = {}) {
  PP.navOpen = !!open;
  const sheet = $("ppNavSheet"), btn = $("ppNavBtn");
  if (!sheet || !btn) return;
  if (PP.navOpen && PP.filtersOpen) ppSetFiltersOpen(false);
  sheet.hidden = !PP.navOpen;
  btn.setAttribute("aria-expanded", String(PP.navOpen));
  const bd = $("ppBackdrop"); if (bd) bd.hidden = !(PP.navOpen && isPhoneFilters());
  document.body.classList.toggle("ei-sheet-lock", (PP.navOpen || PP.filtersOpen) && isPhoneFilters());
  if (PP.navOpen) $(`ppOpt-${PP.mode}`)?.focus?.({ preventScroll: true });
  else if (restoreFocus) btn.focus();
}
function ppSetMode(mode, { push = true, focus = "" } = {}) {
  if (!PP_MODES.some((m) => m.id === mode)) return;
  const changed = mode !== PP.mode;
  PP.mode = mode; PP.navOpen = false; PP.filtersOpen = false; PP.draftNote = ""; PP.note = "";
  document.body.classList.remove("ei-sheet-lock");
  if (changed) ppWriteHash({ push });
  ppRenderChrome();
  ppEnsure();
  if (focus) $(focus)?.focus?.({ preventScroll: true });
}

// Toolbar, in the canonical order: Filters | product-name search | export. The drawer carries the classification scope; the search is
// always visible. Everything is applied by the server: the client never filters a page of rows.
function ppRenderTools() {
  const host = $("ppTools");
  if (!host) return;
  const n = ppFilterCount(PP.filters) + (PP.product ? 1 : 0);
  const open = !!PP.filtersOpen;
  const r = ppLive(PP.mode);
  const canExport = r && r.status === "ok" && r.data && Number(r.data.total_rows) > 0 && PP.mode !== "summary";
  const active = host.contains(document.activeElement) ? document.activeElement : null;
  const focusId = active?.id || "";
  const caret = active?.id === "ppSearch" ? [active.selectionStart, active.selectionEnd] : null;
  const draft = PP.filters;
  const h = PP.hier, hOk = h.status === "ok";
  const levelSelect = (l) => {
    const cur = draft[l.key] ?? "";
    const opts = hOk ? ppLevelOptions(h.rows, draft, l.key) : [];
    if (hOk && cur !== "" && !opts.some((o) => o.id === cur)) opts.push({ id: cur, name: `Unlisted (ID ${cur})` });
    const first = hOk ? l.all : h.status === "loading" || h.status === "idle" ? "Loading…" : "Unavailable";
    return `<label class="ei-field"><span>${escapeHtml(l.label)}</span><select id="ppF-${l.key}" data-pp-level="${l.key}"${hOk ? "" : " disabled"}><option value="">${escapeHtml(first)}</option>${opts.map((o) => `<option value="${escapeHtml(o.id)}"${o.id === cur ? " selected" : ""}>${escapeHtml(o.name)}</option>`).join("")}</select></label>`;
  };
  const hierNote = h.status === "error" ? `<p class="ei-field-note" role="status">The classifications could not be loaded. <button type="button" class="mis-retry-btn" data-pp-hier-retry>Retry</button></p>`
    : h.status === "unavailable" ? `<p class="ei-field-note" role="status">Classification filters are not available on this server yet.</p>`
    : h.status === "denied" ? `<p class="ei-field-note" role="status">You do not have permission to list product classifications.</p>` : "";
  const canReset = n > 0;
  host.hidden = false;
  host.innerHTML = `
    <div id="ppFilters" class="ei-filters${open ? " is-open" : ""}">
      <button type="button" class="ei-ctl ei-ctl-filter${n ? " is-active" : ""}" id="ppFilterToggle" title="Filters${n ? ` (${n} active)` : ""}" aria-label="Filters${n ? `, ${n} active` : ""}" aria-haspopup="dialog" aria-expanded="${open}" aria-controls="ppFilterFields">${GLYPH("filter", 16)}${n ? `<span class="ei-ctl-badge" aria-hidden="true">${n}</span>` : ""}</button>
      <div id="ppFilterFields" class="ei-filter-fields ei-pop" role="dialog" aria-labelledby="ppFilterTitle" tabindex="-1">
        <div class="ei-filter-sheet-head"><strong id="ppFilterTitle" tabindex="-1">Filters</strong><button type="button" class="ei-ctl ei-ctl-close" id="ppFilterClose" aria-label="Close filters" title="Close">${ICON_X}</button></div>
        <section class="ei-filter-sec" aria-label="Product"><h3 class="ei-filter-group">Product</h3>
          <div class="ei-filter-grid">${PP_LEVELS.map(levelSelect).join("")}</div>
          ${hierNote}
          <p class="ei-field-note" id="ppLevelNote" role="status">${escapeHtml(PP.draftNote)}</p>
          ${PP.product ? `<p class="ei-field-note">Also narrowed to ${escapeHtml(PP.productName || productLabel(PP.product))}, opened from a row. Reset removes it.</p>` : ""}</section>
        <div class="ei-filter-foot"><button type="button" class="mis-retry-btn" id="ppFilterReset"${canReset ? "" : " disabled"}>Reset</button><button type="button" class="mis-retry-btn ei-primary" id="ppFilterDone">Done</button></div>
      </div>
    </div>
    <div class="ei-toolextra">
      <div class="pp-search-wrap ei-searchbox">
        <span class="ei-search-icon" aria-hidden="true">${GLYPH("search", 14)}</span>
        <input id="ppSearch" type="search" value="${escapeHtml(PP.searchText)}" maxlength="${PP_SEARCH_MAX}" placeholder="Search product name" aria-label="Search products by name" autocomplete="off" enterkeyhint="search" />
        <button id="ppSearchClear" type="button" class="input-clear-btn" title="Clear search" aria-label="Clear search" data-pp-search-clear style="${PP.searchText ? "" : "display:none"}">${ICON_X}</button>
      </div>
      ${PP.mode === "summary" ? "" : `<button type="button" id="ppExportBtn" class="ei-ctl fin-age-btn ei-export-btn" data-pp-export aria-label="Export all matching rows as CSV" title="${canExport ? "Export all matching rows as CSV" : "Export is available once the rows have loaded"}"${canExport && !PP.exporting ? "" : " disabled"}>${iconHtml("download", { size: 16 })}<span class="fin-age-btn-label">${PP.exporting ? "Exporting…" : "Export"}</span></button>`}
    </div>`;
  if (focusId) {
    const el = $(focusId);
    el?.focus?.({ preventScroll: true });
    if (caret && el && el.id === "ppSearch" && caret[0] !== null) { try { el.setSelectionRange(caret[0], caret[1]); } catch { /* a search input always accepts a range */ } }
  }
  ppFitPopover();
}
function ppFitPopover() {
  const f = $("ppFilterFields");
  if (!f) return;
  if (!PP.filtersOpen || isPhoneFilters()) { f.style.maxHeight = ""; f.style.left = ""; return; }
  f.style.left = "0px"; // opens from the Filters button, then is shifted so the whole panel stays inside the viewport
  const rect = f.getBoundingClientRect(), pad = 12;
  if (rect.right > window.innerWidth - pad) f.style.left = `${Math.min(0, window.innerWidth - pad - rect.right)}px`;
  const again = f.getBoundingClientRect();
  if (again.left < pad) f.style.left = `${parseFloat(f.style.left) + (pad - again.left)}px`;
  f.style.maxHeight = `${Math.max(200, Math.min(520, Math.floor(window.innerHeight - f.getBoundingClientRect().top - 12)))}px`;
}
window.addEventListener("resize", () => { if (PP.filtersOpen) ppFitPopover(); });
function ppSetFiltersOpen(open, { restoreFocus = false } = {}) {
  PP.filtersOpen = !!open;
  PP.draftNote = "";
  if (open && PP.navOpen) ppSetNavOpen(false);
  ppRenderTools();
  document.body.classList.toggle("ei-sheet-lock", (PP.navOpen || PP.filtersOpen) && isPhoneFilters());
  if (PP.filtersOpen) { const t = $("ppFilterTitle"); (t && t.offsetParent ? t : $("ppFilterFields"))?.focus?.({ preventScroll: true }); }
  else if (restoreFocus) $("ppFilterToggle")?.focus?.();
}
// Like the Sales filters, a classification choice applies at once and the drawer stays open until Done: compatible selections stay, only
// lower levels the new choice excludes are cleared (with a notice). The server read is latest-wins.
function ppSetLevel(key, value) {
  const { sel, cleared } = ppCascade(PP.hier.rows, PP.filters, key, value);
  PP.filters = sel;
  PP.draftNote = cleared.length ? `${cleared.join(" and ")} cleared: not part of the chosen ${PP_LEVELS.find((l) => l.key === key).label.toLowerCase()}.` : "";
  PP.note = "";
  ppRenderChrome();
  ppEnsure();
  $(`ppF-${key}`)?.focus?.({ preventScroll: true });
}
function ppResetScope() {
  PP.filters = ppNoFilters(); PP.product = ""; PP.productName = ""; PP.draftNote = ""; PP.note = "";
  ppRenderChrome();
  ppEnsure();
  $("ppFilterDone")?.focus?.({ preventScroll: true });
}
// Product-name search: server-side, debounced; the latest request wins through the scope key and request tokens.
const debouncedPpSearch = debounce((v) => ppCommitSearch(v), PP_SEARCH_DEBOUNCE);
function ppCommitSearch(v) {
  const next = ppSearchText(v);
  PP.searchText = String(v ?? "");
  if (next === PP.search) return;
  PP.search = next;
  ppScopeChanged();
}
function ppSearchInput(v) {
  PP.searchText = String(v ?? "");
  const b = $("ppSearchClear"); if (b) b.style.display = PP.searchText ? "" : "none";
  debouncedPpSearch(v);
}
function ppClearSearch() {
  debouncedPpSearch.cancel();
  PP.searchText = ""; PP.search = "";
  ppScopeChanged({ focus: "ppSearch" });
}
// Readable scope for chips, empty states and the export header.
function ppScopeParts() {
  const parts = [];
  if (PP.product) parts.push({ key: "product", label: `Product: ${PP.productName || productLabel(PP.product)}`, file: `Product: ${PP.productName || "not named"} (ID ${PP.product})` });
  if (PP.search) parts.push({ key: "search", label: `Name contains: ${PP.search}`, file: `Product name contains: ${PP.search}` });
  for (const l of PP_LEVELS) {
    const v = PP.filters[l.key];
    if (v === "" || v === undefined) continue;
    const name = ppLevelName(PP.hier.rows, PP.filters, l.key) || (v === "0" ? "Unclassified" : `ID ${v}`);
    parts.push({ key: l.key, label: `${l.label}: ${name}`, file: `${l.label}: ${name}` });
  }
  return parts;
}

function ppRenderScope() {
  const host = $("ppScope");
  if (!host) return;
  const sel = (id, label, opts, cur, tip) => `<label class="sx-chip sx-chip-info sx-chip-date sx-ctl" title="${escapeHtml(tip)}"><span class="sx-ctl-l">${escapeHtml(label)}</span> <select id="${id}" aria-label="${escapeHtml(label)}">${opts.map(([v, l]) => `<option value="${escapeHtml(v)}"${v === cur ? " selected" : ""}>${escapeHtml(l)}</option>`).join("")}</select></label>`;
  const date = (id, label, v, max) => `<label class="sx-chip sx-chip-info sx-chip-date sx-ctl" title="${escapeHtml(label)} of the period"><span class="sx-ctl-l">${escapeHtml(label)}</span> <input type="date" id="${id}" value="${escapeHtml(v)}" max="${escapeHtml(max)}" aria-label="${escapeHtml(label)} date" /></label>`;
  const pipeline = PP.mode === "pipeline";
  const ctl = pipeline
    ? [`<span class="sx-chip sx-chip-info sx-chip-date sx-ctl sx-ctl-asof" title="Current position"><span class="sx-ctl-l">Position</span><b>Today, ${escapeHtml(formatDateIN(ppToday()))}</b>${sdInfoBtn("Current position", PP_INFO.pipeline.note, "", PP_INFO.pipeline.detail)}</span>`]
    : [sel("ppPeriod", "Period", PP_PERIODS.map((p) => [p.value, p.label]), PP.period, "Choose a period, or Custom to set the dates"), date("ppFrom", "From", PP.from, ppToday()), date("ppTo", "To", PP.to, ppToday())];
  const r = ppLive(PP.mode);
  const focusId = host.contains(document.activeElement) ? document.activeElement.id : "";
  host.innerHTML = `<div class="sx-ctls" data-n="${ctl.length}">${ctl.join("")}</div>`;
  if (focusId) document.getElementById(focusId)?.focus?.();
  ppRenderChips();
}
function ppRenderChips() {
  const host = $("ppChips");
  if (!host) return;
  const parts = ppScopeParts().filter((x) => x.key !== "search");
  host.innerHTML = parts.length ? `<div class="sx-chips xs-chips" role="group" aria-label="Applied scope">${parts.map((x) => `<span class="sx-chip">${escapeHtml(x.label)}<button type="button" class="sx-chip-x" data-pp-clear="${escapeHtml(x.key)}" aria-label="Remove filter: ${escapeHtml(x.label)}">${X_CHIP}</button></span>`).join("")}</div>` : "";
}

// ---- view ---------------------------------------------------------------------------------------------------------------------------
const ppStateText = { denied: "You do not have permission to view Production Performance.", expired: "Your session has expired. Sign in again, then retry.", unavailable: "Production Performance is not available on this server yet.", invalid: "This scope or page is not valid.", timeout: "The request took too long. Narrow the period or product, then retry.", error: "Production Performance could not be loaded." };
function ppStateHtml(r) {
  if (r.status === "idle" || r.status === "loading") return `<div class="ei-state" role="status"><span class="table-loading-spinner" aria-hidden="true"></span> Loading ${escapeHtml(ppModeOf(PP.mode).label.toLowerCase())}…</div>`;
  const retry = ["error", "timeout", "expired"].includes(r.status) ? ` <button type="button" class="mis-retry-btn" data-pp-retry>Retry</button>` : "";
  const detail = r.status === "invalid" ? r.message : r.status === "error" ? r.message : "";
  return `<div class="ei-state ${r.status === "unavailable" || r.status === "denied" ? "ei-state-unavailable" : "error"}" role="${r.status === "unavailable" || r.status === "denied" ? "status" : "alert"}"><b>${escapeHtml(ppStateText[r.status] || ppStateText.error)}</b> ${escapeHtml(detail)}${retry}</div>`;
}
const ppKpis = (cells, label, { stack = false } = {}) => `<section class="sd-panel sd-sum prd-kpis xs-kpis${stack ? " pp-kpis-stack" : ""}" role="group" aria-label="${escapeHtml(label)}"><div class="sd-sum-body">${cells.join("")}</div></section>`;
const ppBadge = (st, extra = "") => `<span class="xs-badge xs-t-${st.tone === "caution" ? "warn" : st.tone === "review" ? "warn" : st.tone === "clear" ? "ok" : st.tone === "unavailable" ? "muted" : st.tone}"><i aria-hidden="true"></i>${escapeHtml(st.label)}${extra}</span>`;
// Rows load as the table is scrolled (the shared sentinel, like the other registers): no button, no row-count note; a failed chunk shows Retry.
const ppMoreHtml = (r) => (r.more || r.moreError ? moreHtml("pp", { loading: !!r.loadingMore, error: r.moreError || "", done: false }) : "");
// Evidence in one narrow cell: a single marker with a count, the reasons in its tooltip and accessible name (full wording in the record dialog).
const ppEvidenceMark = (reasons, { skipCard = false } = {}) => (reasons.length ? `<span class="pp-ev" tabindex="0" data-n="${reasons.length > 1 ? reasons.length : ""}" title="${escapeHtml(reasons.join("; "))}"><i aria-hidden="true"></i><span class="sx-sr"${skipCard ? " data-card-skip" : ""}>${escapeHtml(reasons.join("; "))}</span></span>` : "");
const ppWrapScrolls = () => !!window.matchMedia?.("(min-width: 641px) and (min-height: 620px)").matches;
const ppCostText = (cost) => (cost.available ? `Reference values use the approved costing reference of ${cost.valuationDate ? formatDateIN(cost.valuationDate) : "a date not reported"} (run ${cost.runId}). They are not book, sales or Tally amounts.` : "No approved costing reference was available, so reference values are unavailable (not zero).");
function ppCostNote(cost) {
  return cost.available ? `<p class="ei-note pp-costnote">Reference values use the approved costing reference of ${escapeHtml(cost.valuationDate ? formatDateIN(cost.valuationDate) : "a date not reported")} (run ${escapeHtml(String(cost.runId))}). They are not book, sales or Tally amounts.</p>` : `<p class="ei-note pp-costnote">No approved costing reference was available, so reference values are unavailable (not zero).</p>`;
}
function ppRenderView() {
  const host = $("ppView");
  if (!host) return;
  const r = ppLive(PP.mode) || ppCur();
  const mode = PP.mode;
  let html;
  if (!ppLive(mode) || r.status !== "ok") html = ppStateHtml(ppLive(mode) || { status: "loading" });
  else html = { summary: ppSummaryHtml, manufacturing: ppManufacturingHtml, "filling-packing": ppFillingHtml, pipeline: ppPipelineHtml, exceptions: ppExceptionsHtml }[mode](r);
  const scroller = host.querySelector(".ei-table-wrap");
  const top = scroller ? scroller.scrollTop : 0;
  host.innerHTML = html;
  const again = host.querySelector(".ei-table-wrap");
  if (again && top) again.scrollTop = top;
  const cur = ppLive(mode) || ppCur();
  if (again && cur && cur.status === "ok" && cur.more && !cur.moreError && !cur.loadingMore) armMore(again, "pp", () => ppLoad(PP.mode, { more: true }), ppWrapScrolls() ? again : tabPanel);
  else disposeMore("pp");
}

function ppSummaryHtml(r) {
  const s = summaryModel(r.data);
  const ref = s.reference, tally = s.tally;
  const refSub = ref.amount === null ? `Unavailable${ref.observed ? ` · ${formatIntegerIN(ref.observed)} receipts observed` : ""}` : `${ref.status.key === "PARTIAL" ? "Covered subtotal" : "At reference"}${s.cost.available && s.cost.valuationDate ? ` · ${formatDateIN(s.cost.valuationDate)}` : ""}`;
  const cells = [
    ppKpi("Batches with receipts", s.identifiedBatches === null ? "Unavailable" : formatIntegerIN(s.identifiedBatches), "Distinct BMR batches", PP_INFO.batches),
    ppKpi("Filling", s.filling ? `${formatIntegerIN(s.filling.packs)} packs` : "None recorded", s.filling ? `${formatIntegerIN(s.filling.lines)} SKU lines` : "No filling records in the period", PP_INFO.filling),
    ppKpi("FG transfers", s.transfer ? `${formatIntegerIN(s.transfer.packs)} packs` : "None recorded", s.transfer ? `${formatIntegerIN(s.transfer.lines)} SKU lines` : "No transfer records in the period", PP_INFO.transfer),
    ppKpi("Bulk at reference value", ref.amount === null ? "Unavailable" : formatCurrencyINR(ref.amount), refSub, PP_INFO.reference),
  ];
  const receiptRows = s.receipts.length
    ? `<table class="ei-table pp-mini" aria-label="Receipts by unit"><thead><tr>${th("Unit")}${th("Recorded quantity", true)}${th("Receipts", true)}${th("Batches", true)}</tr></thead><tbody>${s.receipts.map((x) => `<tr><td>${escapeHtml(x.uom || "No unit")}</td><td class="num">${escapeHtml(x.qty === null ? "Unavailable" : formatNumberIN(x.qty))}</td><td class="num">${escapeHtml(x.count === null ? "-" : formatIntegerIN(x.count))}</td><td class="num">${escapeHtml(x.batches === null ? "-" : formatIntegerIN(x.batches))}</td></tr>`).join("")}</tbody></table>`
    : `<p class="ei-note">No bulk receipts were recorded in the period.</p>`;
  const valueRow = (label, amount, status, lines, { info = "", code = "" } = {}) => `<li class="pp-val"${code ? ` data-recon-status="${escapeHtml(code)}"` : ""}><div class="pp-val-h"><span class="pp-val-n"><b>${escapeHtml(label)}</b>${info}</span><span class="pp-val-a">${escapeHtml(amount === null ? "Unavailable" : formatCurrencyINR(amount))}</span></div><div class="pp-val-s">${status}${lines.map((l) => `<span>${escapeHtml(l)}</span>`).join("")}</div></li>`;
  const refCover = ref.observed !== null ? `${formatIntegerIN(ref.valued ?? 0)} of ${formatIntegerIN(ref.observed)} receipt groups valued` : "";
  const values = `<ul class="pp-vals">
    ${valueRow("Bulk receipts at approved reference", ref.amount, ppBadge(ref.status), [refCover, s.cost.available ? `Costing reference ${s.cost.valuationDate ? formatDateIN(s.cost.valuationDate) : "date not reported"} · run ${s.cost.runId}` : "No approved costing reference"].filter(Boolean))}
    ${tally && tally.scopeReason ? valueRow("Tally book transfer value", null, ppBadge({ label: "Unavailable for this scope", tone: "muted" }), [BOOK_SCOPE_REASONS[tally.scopeReason] || humanise(tally.scopeReason), "Clear the product search and filters to see the all-products book amount."]) : tally ? valueRow("Tally book transfer value", tally.amount, tally.status.key === "NOT_CHECKED_BY_BOOK_TOTAL" ? "" : ppBadge(tally.status), [...(tally.status.key === "NOT_CHECKED_BY_BOOK_TOTAL" ? ["Accounting value as recorded in Tally."] : []), tally.snapshot ? `Book snapshot ${formatDateIN(tally.snapshot)}` : "No snapshot in range", tally.lines !== null ? `${formatIntegerIN(tally.lines)} voucher lines` : ""].filter(Boolean), { info: xsInfoBtn("Tally book transfer value", PP_INFO.tally), code: tally.status.key }) : valueRow("Tally book transfer value", null, ppBadge(reconStatus("UNAVAILABLE")), ["No book snapshot is available for this scope"])}
  </ul><p class="ei-note">Reference values, book amounts and issued-material values are different measures and are never added. Unit quantities are never converted into rupees here.</p>`;
  const plans = s.plans.length
    ? `<ul class="pp-plans">${s.plans.map((p) => `<li><b>${escapeHtml(p.month ? formatDateIN(p.month).replace(/^\d+ /, "") : p.from ? formatDateIN(p.from) : "Plan")}</b><span>${escapeHtml(p.from && p.to ? `${formatDateIN(p.from)} to ${formatDateIN(p.to)}` : "")}</span>${ppBadge({ label: planStatusLabel(p.current), tone: p.current === "DRAFT" ? "muted" : "info" })}${p.asOf === "UNVERIFIED_AS_OF" ? `<span class="pp-plan-note">${escapeHtml(PLAN_STATUS_LABELS.UNVERIFIED_AS_OF)}</span>` : ""}</li>`).join("")}</ul>`
    : `<p class="ei-note">No production plan header overlaps this period.</p>`;
  const planBody = `${plans}<p class="ei-note pp-noach">Plan achievement is not shown: no comparable frozen plan target exists for this period, and an applied or draft header alone is not one. Receipts and book amounts are never presented as plan completion.</p>`;
  return `<section class="pp-sum">
    ${ppKpis(cells, "Production summary figures")}${ppCostNote(s.cost)}
    <div class="xs-an"><div class="xs-an-grid pp-grid">
      ${sdPanel("Bulk receipts by unit", PP_INFO.receipts, receiptRows)}
      ${sdPanel("Value references", PP_INFO.reference, values)}
    </div></div>
    ${sdPanel("Production plans", PP_INFO.plans, planBody)}
    <p class="ei-note">Batch identity, completion and plan achievement are not certified by these records. Missing evidence is shown as unavailable, never as zero.</p>
  </section>`;
}

// ---- Manufacturing --------------------------------------------------------------------------------------------------------------------
let PP_ROWS = []; // rows behind the visible table, indexed by data-pp-i (display order)
const ppProductCell = (id, name) => `<span class="pp-id${name ? "" : " pp-unresolved"}">${escapeHtml(ppProductLabel(id, name))}</span>`;
const ppPackCell = (x) => (x.sku === null ? "No SKU" : packText(x.packSize, x.packUom) || skuLabel(x.sku, x.skuName, x.packSize, x.packUom));
const ppEmptyScope = () => (ppIsScoped(PP) ? " in the selected scope" : "");
function ppManufacturingHtml(r) {
  const cost = costReference(r.data.cost_reference);
  const batches = groupBatches(r.rows);
  PP_ROWS = batches;
  const recorded = new Map(); let refVal = null, refQ = 0, refO = 0;
  for (const b of batches) { b.receipts.forEach((x) => { if (x.qty !== null) recorded.set(x.uom, (recorded.get(x.uom) || 0) + x.qty); }); if (b.refValue !== null) refVal = (refVal ?? 0) + b.refValue; refQ += b.refQualified; refO += b.refObserved; }
  const qtyText = recorded.size ? [...recorded].map(([u, q]) => ppQty(q, u)).join(" · ") : "Unavailable";
  const partial = r.more;
  const cells = [
    ppKpi("Batches", formatIntegerIN(batches.length), `${formatIntegerIN(r.data.total_rows)} receipt rows${partial ? " · loaded rows" : ""}`, PP_INFO.batches),
    xsKpi("Recorded receipts", recorded.size ? `<span class="pp-ul">${[...recorded].map(([u, q]) => `<span><b>${escapeHtml(formatNumberIN(q))}</b> ${escapeHtml(u || "")}</span>`).join("")}</span>` : "Unavailable", `By unit${partial ? " · loaded rows" : ""}`, PP_INFO.receipts),
    ppKpi("Receipts at reference", refVal === null ? "Unavailable" : formatCurrencyINR(refVal), `${partial ? "Loaded rows · " : ""}${refVal === null ? "No receipt could be valued" : refQ < refO ? `${formatIntegerIN(refQ)} of ${formatIntegerIN(refO)} receipts valued` : "Every receipt valued"}${cost.available && cost.valuationDate ? ` · ${formatDateIN(cost.valuationDate)}` : ""}`, PP_INFO.reference),
  ];
  const head = `<tr>${th("Batch")}${th("Product")}${th("Receipts", true, "Quantity recorded into FG bulk in the period")}${th("Corrected size", true, "Corrected batch size from the batch record")}${th("Standard yield", true, "Corrected batch size less the applicable process loss")}${th("Recorded output", true, "Cumulative qualified receipts for the batch, through the end date")}${th("Yield efficiency", true, "Recorded output against the standard finished yield")}${th("Reference value", true, "INR at the approved costing reference")}${th("Evidence")}</tr>`;
  const body = batches.map((b, i) => {
    const y = yieldText(b);
    const unit = b.uom ? ` ${b.uom}` : "";
    const periodQty = [...new Set(b.receipts.map((x) => x.uom))].map((u) => ppQty(b.receipts.filter((x) => x.uom === u && x.qty !== null).reduce((a, x) => a + x.qty, 0), u)).join(" · ");
    const issues = b.states.filter((s) => s !== "RECORDED");
    return `<tr class="prd-row" data-pp-i="${i}" tabindex="0" aria-haspopup="dialog">
      <td class="pp-batch">${escapeHtml(b.batchNumber || "No batch number")}</td>
      <td class="pp-prod">${escapeHtml(ppProductLabel(b.productId, b.productName))}</td>
      <td class="num">${escapeHtml(b.recorded === null ? "Unavailable" : periodQty)}</td>
      <td class="num">${escapeHtml(b.correctedSize === null ? "Unavailable" : `${formatNumberIN(b.correctedSize)}${unit}`)}</td>
      <td class="num">${escapeHtml(b.standardFinished === null ? "Unavailable" : `${formatNumberIN(b.standardFinished)}${unit}`)}</td>
      <td class="num">${escapeHtml(b.cumulative === null ? "Unavailable" : `${formatNumberIN(b.cumulative)}${unit}`)}</td>
      <td class="num" title="${escapeHtml(y.why)}">${escapeHtml(y.text)}</td>
      <td class="num">${escapeHtml(b.refValue === null ? "Unavailable" : formatCurrencyINR(b.refValue))}</td>
      <td class="pp-evc">${ppEvidenceMark([...(b.bmrId === null ? ["No batch record"] : []), ...issues.map(evidenceLabel)])}</td></tr>`;
  }).join("");
  return `${ppKpis(cells, "Manufacturing figures", { stack: true })}${basisDetails([ppCostText(cost), "Each batch appears once. Recorded output, corrected size, standard yield and efficiency are batch measures read once, not added across receipt rows. Efficiency can exceed 100%. Completion is not certified by receipts."])}
    ${batches.length ? `<div class="ei-table-wrap pp-wrap"><table class="ei-table ei-detail-table pp-table" aria-label="Production batches"><thead>${head}</thead><tbody>${body}</tbody></table>${ppMoreHtml(r)}</div>` : `<div class="ei-state ei-state-unavailable" role="status">No bulk receipts were recorded in this period${ppEmptyScope()}.</div>`}`;
}

// ---- Filling & Packing ----------------------------------------------------------------------------------------------------------------
function ppFillingHtml(r) {
  const rows = r.rows.map(skuRowModel);
  PP_ROWS = rows;
  const sum = (m) => rows.filter((x) => x.measure === m && x.state === "RECORDED" && x.packs !== null);
  const fill = sum("FILLING"), tr = sum("FG_TRANSFER");
  const review = rows.filter((x) => x.state !== "RECORDED" || x.coverage === "BULK_RECEIPT_UNVERIFIED").length;
  const partial = r.more;
  const cells = [
    ppKpi("SKU lines", formatIntegerIN(r.data.total_rows), "Event and SKU records in the period", PP_INFO.filling),
    ppKpi("Filling", `${formatIntegerIN(fill.reduce((a, x) => a + x.packs, 0))} packs`, `${partial ? "Loaded rows · " : ""}${formatIntegerIN(fill.length)} SKU lines`, PP_INFO.filling),
    ppKpi("FG transfers", `${formatIntegerIN(tr.reduce((a, x) => a + x.packs, 0))} packs`, `${partial ? "Loaded rows · " : ""}${formatIntegerIN(tr.length)} SKU lines`, PP_INFO.transfer),
    ppKpi("Evidence to review", formatIntegerIN(review), partial ? "In the loaded rows" : "Missing or unverified evidence", PP_INFO.evidence),
  ];
  const head = `<tr>${th("Date")}${th("Product")}${th("SKU")}${th("Batch")}${th("Operation")}${th("Packs", true)}${th("Evidence")}</tr>`;
  const body = rows.map((x, i) => `<tr class="prd-row" data-pp-i="${i}" tabindex="0" aria-haspopup="dialog">
      <td>${escapeHtml(x.date ? formatDateIN(x.date) : "No date")}</td><td>${ppProductCell(x.product, x.productName)}</td><td title="${escapeHtml(x.skuName)}">${escapeHtml(ppPackCell(x))}</td><td>${escapeHtml(x.batch || "No batch")}</td>
      <td>${escapeHtml(measureLabel(x.measure))}</td><td class="num">${escapeHtml(x.packs === null ? "Unavailable" : formatIntegerIN(x.packs))}</td>
      <td class="pp-evc">${ppEvidenceMark([...(x.state !== "RECORDED" ? [evidenceLabel(x.state)] : []), ...(x.coverage === "BULK_RECEIPT_UNVERIFIED" && x.state === "RECORDED" ? [PP_COVERAGE_LABELS.BULK_RECEIPT_UNVERIFIED] : [])])}</td></tr>`).join("");
  return `${ppKpis(cells, "Filling and packing figures", { stack: true })}${basisDetails(["Filling and finished-goods transfer are separate operations and are never added together. Later labelling and cartoning appear as other operations and are not counted. Only recorded lines are summed; lines needing evidence review are listed, not counted."])}
    ${rows.length ? `<div class="ei-table-wrap pp-wrap"><table class="ei-table ei-detail-table pp-table" aria-label="Filling and packing records"><thead>${head}</thead><tbody>${body}</tbody></table>${ppMoreHtml(r)}</div>` : `<div class="ei-state ei-state-unavailable" role="status">No filling or packing records were found in this period${ppEmptyScope()}.</div>`}`;
}

// ---- Pipeline --------------------------------------------------------------------------------------------------------------------------
function ppPipelineHtml(r) {
  const cost = costReference(r.data.cost_reference);
  const rows = r.rows.map(pipelineRow);
  PP_ROWS = rows;
  const t = pipelineTotals(rows, r.data.total_rows);
  const where = t.complete ? "All batches" : `Loaded batches (${formatIntegerIN(t.loaded)} of ${formatIntegerIN(t.total)})`;
  const SHORT = { WIP: "WIP", WORK_IN_PROCESS: "WIP", FG_BULK: "bulk", BULK: "bulk", BOTTLED: "bottled", MIXED: "mixed", TRANSFERRED: "transferred", TRANSFERRED_ONLY: "transferred", NOT_INITIATED: "not started" };
  const stageName = (st) => SHORT[String(st).toUpperCase()] || pipelineStateLabel(st).toLowerCase();
  const stageText = t.states.length ? t.states.map((x) => `${formatIntegerIN(x.count)} ${stageName(x.state)}`).join(" · ") : "None loaded";
  const cells = [
    ppKpi("Batches", formatIntegerIN(t.total), "Each product and batch once, mixed stages included", PP_INFO.pipeline),
    ppKpi("By stage", stageText.split(" · ").slice(0, 2).join(" · ") || "None", `${t.complete ? "All batches" : where}${t.states.length > 2 ? `: ${stageText.split(" · ").slice(2).join(" · ")}` : ""}`, { note: "How many of the loaded batches are in each stage.", detail: "A mixed batch is one batch in its own group; its stock is counted once." }),
    ppKpi("Bulk at reference value", t.bulkValue.amount === null ? "Unavailable" : formatCurrencyINR(t.bulkValue.amount), `${t.complete ? "" : "Loaded batches · "}${t.bulkValue.observed ? `${formatIntegerIN(t.bulkValue.valued)} of ${formatIntegerIN(t.bulkValue.observed)} bulk batches valued` : "No bulk stock"}${cost.available && cost.valuationDate ? ` · ${formatDateIN(cost.valuationDate)}` : ""}`, PP_INFO.reference),
    ppKpi("Packed stock at reference", t.packedValue.amount === null ? "Unavailable" : formatCurrencyINR(t.packedValue.amount), `${t.complete ? "" : "Loaded batches · "}${t.packedValue.observed ? `${formatIntegerIN(t.packedValue.valued)} of ${formatIntegerIN(t.packedValue.observed)} SKU lines valued` : "No packed stock"}${cost.available && cost.valuationDate ? ` · ${formatDateIN(cost.valuationDate)}` : ""}`, { note: "Bottled stock at approved SKU prime cost. Separate from the bulk value.", detail: "A mixed batch's bulk and packed stock are valued separately and never combined or double-counted." }),
  ];
  const issue = (q) => {
    if (q.state === "unavailable") {
      const label = reconStatus(q.status.key || "UNAVAILABLE").label;
      const why = [label, ...q.codes.map(issueCodeLabel)].join(". ");
      return `<span class="pp-na" title="${escapeHtml(why)}">${escapeHtml(/pending/i.test(label) ? "Pending" : label)}</span><span class="sx-sr" data-card-skip> ${escapeHtml(why)}</span>`;
    }
    if (q.state !== "partial") return escapeHtml(formatCurrencyINR(q.amount));
    const note = [q.status.key === "PARTIAL" ? "Partially reconciled" : q.status.label, coverageText(q)].filter(Boolean).join(" · ");
    return `${escapeHtml(formatCurrencyINR(q.amount))} ${ppEvidenceMark([note], { skipCard: true })}`;
  };
  const head = `<tr>${th("Batch")}${th("Product")}${th("Stage")}${th("Bulk on hand", true)}${th("Bottled", true)}${th("Bulk value", true, "Bulk stock at the approved reference (INR)")}${th("Packed value", true, "Bottled stock at approved SKU prime cost (INR)")}${th("RM issued", true, "Gross recorded raw-material issues at approved rates (INR)")}${th("PM issued", true, "Gross recorded packing-material issues at approved rates (INR)")}</tr>`;
  const body = rows.map((x, i) => `<tr class="prd-row" data-pp-i="${i}" tabindex="0" aria-haspopup="dialog">
      <td class="pp-batch">${escapeHtml(x.batch || "No batch number")}</td><td class="pp-prod">${escapeHtml(ppProductLabel(x.productId, x.product))}</td>
      <td>${escapeHtml(pipelineStateLabel(x.state))}</td>
      <td class="num">${x.bulkQty === null ? `<span class="pp-na" title="The source reports no bulk stock figure for this batch">Not reported</span>` : escapeHtml(ppQty(x.bulkQty, x.uom))}</td>
      <td class="num">${x.bottledUnits === null ? `<span class="pp-na" title="The source reports no bottled stock figure for this batch">Not reported</span>` : escapeHtml(`${formatIntegerIN(x.bottledUnits)} packs`)}</td>
      <td class="num">${escapeHtml(x.bulkQty !== null && x.bulkQty > 0 ? (x.bulkValue === null ? "Unavailable" : formatCurrencyINR(x.bulkValue)) : "No bulk stock")}</td>
      <td class="num">${x.packed.observed ? issue(x.packed) : "No packed stock"}</td>
      <td class="num">${issue(x.rm)}</td><td class="num">${issue(x.pm)}</td></tr>`).join("");
  return `${ppKpis(cells, "Pipeline figures", { stack: true })}${basisDetails([ppCostText(cost), "The pipeline is today's position, independent of the period. Bulk value, packed-stock value and recorded issue values are different measures and are never added. Issue values are gross recorded issues; returns and reversals are not yet reconciled."])}
    ${rows.length ? `<div class="ei-table-wrap pp-wrap"><table class="ei-table ei-detail-table pp-table" aria-label="Production pipeline"><thead>${head}</thead><tbody>${body}</tbody></table>${ppMoreHtml(r)}</div>` : `<div class="ei-state ei-state-unavailable" role="status">No batches are in the pipeline${ppEmptyScope()}.</div>`}`;
}

// ---- Exceptions ------------------------------------------------------------------------------------------------------------------------
function ppExceptionsHtml(r) {
  const rows = r.rows.map(exceptionModel);
  PP_ROWS = rows;
  const rec = rows.filter((x) => x.kind === "receipt").length, sku = rows.filter((x) => x.kind === "sku" && x.coverage !== "BULK_RECEIPT_UNVERIFIED" || x.kind === "sku" && x.state !== "RECORDED" && x.state !== "REVERSED").length;
  const unv = rows.filter((x) => x.coverage === "BULK_RECEIPT_UNVERIFIED" && (x.state === "RECORDED" || x.state === "REVERSED")).length;
  const partial = r.more;
  const cells = [
    ppKpi("Records to review", formatIntegerIN(r.data.total_rows), `From ${formatIntegerIN(r.data.observed_receipt_groups ?? 0)} receipt groups and ${formatIntegerIN(r.data.observed_sku_rows ?? 0)} SKU rows observed`, PP_INFO.evidence),
    ppKpi("Receipt findings", formatIntegerIN(rec), `${partial ? "Loaded rows · " : ""}Lineage, batch record, unit or date`, PP_INFO.evidence),
    ppKpi("SKU findings", formatIntegerIN(sku), `${partial ? "Loaded rows · " : ""}Classification, date or missing line`, PP_INFO.evidence),
    ppKpi("Filling without bulk receipt", formatIntegerIN(unv), `${partial ? "Loaded rows · " : ""}No verified receipt by the filling date`, PP_INFO.evidence),
  ];
  const head = `<tr>${th("Date")}${th("Record")}${th("Batch")}${th("Product")}${th("Quantity", true)}${th("Reason")}</tr>`;
  const body = rows.map((x, i) => `<tr class="prd-row" data-pp-i="${i}" tabindex="0" aria-haspopup="dialog">
      <td>${escapeHtml(x.date ? formatDateIN(x.date) : "No date")}</td><td>${escapeHtml(x.kind === "receipt" ? "Bulk receipt" : measureLabel(x.measure))}</td><td class="pp-batch">${escapeHtml(x.batch || "No batch")}</td><td class="pp-prod">${ppProductCell(x.product, x.productName)}</td>
      <td class="num">${escapeHtml(x.qty === null ? "Unavailable" : `${formatNumberIN(x.qty)}${x.uom ? ` ${x.uom}` : ""}`)}</td><td><span class="xs-badge xs-t-warn"><i aria-hidden="true"></i>${escapeHtml(exceptionReason(x))}</span></td></tr>`).join("");
  return `${ppKpis(cells, "Exception figures", { stack: true })}${basisDetails(["Records without a date cannot be placed in a period and are always listed. A clear result covers only the checks above, not the whole business."])}
    ${rows.length ? `<div class="ei-table-wrap pp-wrap"><table class="ei-table ei-detail-table pp-table" aria-label="Production exceptions"><thead>${head}</thead><tbody>${body}</tbody></table>${ppMoreHtml(r)}</div>` : `<div class="ei-state ei-state-unavailable" role="status">${Number(r.data.observed_receipt_groups ?? 0) + Number(r.data.observed_sku_rows ?? 0) > 0 ? "No records need review in the checked scope." : "No production records were observed in this period, so nothing was checked."}</div>`}`;
}

// ---- row details ---------------------------------------------------------------------------------------------------------------------
function ppOpenDetail(i, trigger) {
  const x = PP_ROWS[i];
  if (!x) return;
  const dl = (pairs) => `<dl class="pp-dl">${pairs.filter(([, v]) => v !== "" && v !== null && v !== undefined).map(([k, v]) => `<div class="ei-rec-row"><dt>${escapeHtml(k)}</dt><dd>${v}</dd></div>`).join("")}</dl>`;
  const e = escapeHtml;
  const mode = PP.mode;
  const productId = mode === "manufacturing" ? x.productId : mode === "pipeline" ? x.productId : x.product;
  const productName = mode === "pipeline" ? x.product : mode === "manufacturing" ? x.productName : x.productName || "";
  let title = "Details", body = "";
  if (mode === "manufacturing") {
    const y = yieldText(x);
    title = `Batch ${x.batchNumber || "without a number"}`;
    body = dl([["Product", e(ppProductLabel(x.productId, x.productName))], ["Batch record", x.bmrId !== null ? `BMR ${e(String(x.bmrId))}${x.lifecycle ? ` · ${e(humanise(x.lifecycle))}` : ""}` : "No unique batch record matches"],
      ["Corrected batch size", e(x.correctedSize === null ? "Unavailable" : `${formatNumberIN(x.correctedSize)} ${x.uom}`)], ["Process loss", e(x.lossPct === null ? "No applicable standard" : `${formatNumberIN(x.lossPct)}%`)],
      ["Standard finished yield", e(x.standardFinished === null ? "Unavailable" : `${formatNumberIN(x.standardFinished)} ${x.uom}`)], ["Recorded output (cumulative)", e(x.cumulative === null ? "Unavailable" : `${formatNumberIN(x.cumulative)} ${x.uom}`)],
      ["Yield efficiency", `${e(y.text)}${y.why ? `<br><small>${e(y.why)}</small>` : ""}`], ["Plan", e(x.planStatus ? `${planStatusLabel(x.planStatus)}${x.planned !== null ? ` · planned size ${formatNumberIN(x.planned)} ${x.uom}` : ""}` : "No plan mapping")], ["Completion", "Not certified by receipts"],
      ["Consistency", x.consistent ? "" : "Batch measures differ between receipt rows; review the source"]])
      + `<p class="prd-kicker">Receipts (${x.receipts.length})</p><div class="ei-table-wrap"><table class="ei-table" aria-label="Receipts of this batch"><thead><tr>${th("Date")}${th("Quantity", true)}${th("Reference value", true)}${th("Evidence")}</tr></thead><tbody>${x.receipts.map((rc) => `<tr><td>${e(rc.date ? formatDateIN(rc.date) : rc.evidenceDate ? formatDateIN(rc.evidenceDate) : "No date")}</td><td class="num">${e(ppQty(rc.qty, rc.uom))}</td><td class="num">${e(rc.refValue === null ? "Unavailable" : formatCurrencyINR(rc.refValue))}</td><td>${e(evidenceLabel(rc.state))}</td></tr>`).join("")}</tbody></table></div>`;
  } else if (mode === "filling-packing") {
    title = `${measureLabel(x.measure)} · ${x.batch || "no batch"}`;
    body = dl([["Date", e(x.date ? formatDateIN(x.date) : "No date")], ["Product", e(ppProductLabel(x.product, x.productName))], ["SKU", e(x.sku === null ? "No SKU" : skuLabel(x.sku, x.skuName, x.packSize, x.packUom))], ["Pack", e(packText(x.packSize, x.packUom))], ["Batch", e(x.batch || "No batch")], ["Operation", e(measureLabel(x.measure))], ["Event type", e(x.event || "Not recorded")],
      ["Packs", e(x.packs === null ? "Unavailable" : formatIntegerIN(x.packs))], ["Evidence", e(evidenceLabel(x.state))], ["Bulk evidence", e(x.coverage ? PP_COVERAGE_LABELS[x.coverage] || humanise(x.coverage) : "Not applicable")], ["Record", e(x.eventId !== null ? `Packaging event ${x.eventId}` : x.workLog !== null ? `Work log ${x.workLog}` : "")]]);
  } else if (mode === "pipeline") {
    title = `${x.batch || "Batch"} · ${ppProductLabel(x.productId, x.product)}`;
    const cost = x.issueCost;
    const q = (m, label) => [label, m.state === "unavailable" ? `${e(reconStatus(m.status.key || "UNAVAILABLE").label)}${m.codes.length ? `<br><small>${m.codes.map((c) => e(issueCodeLabel(c))).join("<br>")}</small>` : ""}` : `${e(formatCurrencyINR(m.amount))}<br><small>${e(m.status.label)}${coverageText(m) ? ` · ${e(coverageText(m))}` : ""}${m.latest ? ` · latest voucher ${e(formatDateIN(m.latest))}` : ""}</small>`];
    body = dl([["Stage", e(pipelineStateLabel(x.state))], ["Stage sources", x.sources.length > 1 ? e(x.sources.map(pipelineStateLabel).join(", ")) : ""], ["Batch record", x.bmrId !== null ? `BMR ${e(String(x.bmrId))}` : "Not uniquely resolved"],
      ["Corrected batch size", e(x.size === null ? "Unavailable" : `${formatNumberIN(x.size)} ${x.sizeUom}`)], ["Bulk on hand", e(x.bulkQty === null ? "Unavailable" : ppQty(x.bulkQty, x.uom))], ["Bottled on hand", e(x.bottledUnits === null ? "Unavailable" : `${formatIntegerIN(x.bottledUnits)} packs (${ppQty(x.bottledQty, x.uom)})`)],
      ["Bulk reference value", e(x.bulkQty !== null && x.bulkQty > 0 ? (x.bulkValue === null ? "Unavailable" : formatCurrencyINR(x.bulkValue)) : "No bulk stock")], q(x.packed, "Packed-stock reference"), q(x.rm, "RM issued (gross, recorded)"), q(x.pm, "PM issued (gross, recorded)"),
      ["Costing reference", e(cost.available ? `${cost.valuationDate ? formatDateIN(cost.valuationDate) : "Date not reported"} · run ${cost.runId}` : "No approved costing reference")],
      ["WIP", e(x.wipStarted ? `Started ${formatDateIN(x.wipStarted)}${x.wipDue ? ` · due ${formatDateIN(x.wipDue)}` : ""}` : "")], ["Last bulk update", e(x.lastBulk ? formatDateIN(x.lastBulk) : "")], ["Last transfer", e(x.lastTransfer ? formatDateIN(x.lastTransfer) : "")]]);
  } else {
    title = x.kind === "receipt" ? "Bulk receipt" : measureLabel(x.measure);
    body = dl([["Date", e(x.date ? formatDateIN(x.date) : "No date")], ["Product", e(ppProductLabel(x.product, x.productName))], ["SKU", e(x.kind === "sku" && x.sku !== null ? skuLabel(x.sku, x.skuName, x.packSize, x.packUom) : "")], ["Batch", e(x.batch || "No batch")], ["Quantity", e(x.qty === null ? "Unavailable" : `${formatNumberIN(x.qty)}${x.uom ? ` ${x.uom}` : ""}`)], ["Batch record", x.bmr !== null && x.bmr !== undefined ? `BMR ${e(String(x.bmr))}` : ""], ["Reason", e(exceptionReason(x))]]);
  }
  openPanelDialog({ title, trigger, wide: mode === "manufacturing" || mode === "pipeline", hostHtml: body });
}

// ---- export (one request for the whole filtered set; the file and the screen share one scope) -----------------------------------------
async function ppExport() {
  const mode = PP.mode, sig = ppSig(mode);
  if (PP.exporting || mode === "summary" || !can("production")) return;
  PP.exporting = true; PP.note = "Preparing the export…"; ppRenderTools(); ppRenderNotice();
  const token = beginRequest("pp:export");
  const { data, error } = await settle(supabase.rpc(PP_RPC, ppArgs(mode, PP, { exportAll: true, limit: PP_PAGE_SIZE })));
  PP.exporting = false;
  if (!isLatestRequest("pp:export", token) || ppSig(mode) !== sig) { PP.note = ""; ppRenderTools(); ppRenderNotice(); return; }
  if (error) PP.note = `The export could not be produced: ${errorMessage(error)}`;
  else {
    const st = exportState(data);
    if (!st.ok) PP.note = st.reason;
    else {
      const lines = [...(ppScopeParts().length ? ppScopeParts().map((x) => x.file) : ["All products"]), mode === "pipeline" ? "Current position (period does not apply)" : `Period: ${PP.from} to ${PP.to}`];
      downloadCsv(`production-${mode}-${(data.as_of_date || ppToday())}.csv`, ppExportCsv(mode, data, st.rows, { scopeLines: lines }));
      PP.note = `Exported all ${formatIntegerIN(st.rows.length)} rows that match the current scope.`;
    }
  }
  ppRenderTools(); ppRenderNotice();
}
function ppRenderNotice() { const h = $("ppNotice"); if (h) h.innerHTML = PP.note ? `<p class="ei-note" role="status">${escapeHtml(PP.note)}</p>` : ""; }

// ---- events ----------------------------------------------------------------------------------------------------------------------------
function ppChange(ev) {
  const t = ev.target;
  if (t.matches?.("[data-pp-level]")) { ppSetLevel(t.getAttribute("data-pp-level"), t.value); return true; }
  if (t.id === "ppPeriod") { ppSetRange(t.value); ppScopeChanged({ focus: "ppPeriod" }); return true; }
  if (t.id === "ppFrom" || t.id === "ppTo") {
    if (t.id === "ppFrom") PP.from = t.value; else PP.to = t.value;
    PP.period = "custom";
    ppScopeChanged({ focus: t.id });
    return true;
  }
  return false;
}
function ppClick(ev) {
  const t = ev.target;
  const mode = t.closest("[data-pp-mode]"); if (mode) { ppSetMode(mode.getAttribute("data-pp-mode"), { focus: `ppTab-${mode.getAttribute("data-pp-mode")}` }); return true; }
  const opt = t.closest("[data-pp-opt]"); if (opt) { const id = opt.getAttribute("data-pp-opt"); ppSetNavOpen(false); ppSetMode(id, { focus: "ppNavBtn" }); return true; }
  if (t.closest("#ppNavBtn")) { ppSetNavOpen(!PP.navOpen); return true; }
  if (t.closest("#ppNavClose") || t.id === "ppBackdrop") { ppSetNavOpen(false, { restoreFocus: true }); return true; }
  if (t.closest("#ppFilterToggle")) { ppSetFiltersOpen(!PP.filtersOpen); return true; }
  if (t.closest("#ppFilterClose") || t.closest("#ppFilterDone")) { ppSetFiltersOpen(false, { restoreFocus: true }); return true; }
  if (t.closest("#ppFilterReset")) { ppResetScope(); return true; }
  if (t.closest("[data-pp-hier-retry]")) { ppLoadHier({ force: true }); return true; }
  if (t.closest("[data-pp-search-clear]")) { ppClearSearch(); return true; }
  const clr = t.closest("[data-pp-clear]");
  if (clr) { const k = clr.getAttribute("data-pp-clear"); if (k === "product") { PP.product = ""; PP.productName = ""; } else if (k in PP.filters) PP.filters = { ...PP.filters, [k]: "" }; ppScopeChanged({ focus: "ppView" }); return true; }
  if (t.closest("[data-pp-export]")) { ppExport(); return true; }
  if (t.closest("[data-pp-retry]")) { ppLoad(PP.mode, { force: true }); return true; }
  if (t.closest("[data-pp-more]")) { ppLoad(PP.mode, { more: true }); return true; }
  const row = t.closest("tr[data-pp-i]"); if (row) { ppOpenDetail(Number(row.getAttribute("data-pp-i")), row); return true; }
  if (PP.filtersOpen && !t.closest("#ppFilters")) ppSetFiltersOpen(false);
  return false;
}
function ppKeys(ev) {
  const t = ev.target;
  const row = t.closest?.("tr[data-pp-i]");
  if (row && t === row && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); ppOpenDetail(Number(row.getAttribute("data-pp-i")), row); return true; }
  if (ev.key === "Escape") {
    if (PP.navOpen) { ev.preventDefault(); ppSetNavOpen(false, { restoreFocus: true }); return true; }
    if (PP.filtersOpen) { ev.preventDefault(); ppSetFiltersOpen(false, { restoreFocus: true }); return true; }
  }
  if (t.id === "ppSearch" && ev.key === "Enter") { ev.preventDefault(); debouncedPpSearch.cancel(); ppCommitSearch(t.value); return true; }
  if (t.closest?.("#ppTabs")) {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(ev.key)) return false;
    const tabs = [...$("ppTabs").querySelectorAll(".sx-tab")];
    const i = tabs.indexOf(document.activeElement);
    if (i < 0) return false;
    ev.preventDefault();
    const next = ev.key === "Home" ? 0 : ev.key === "End" ? tabs.length - 1 : (i + (ev.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    tabs.forEach((b, k) => b.setAttribute("tabindex", k === next ? "0" : "-1"));
    tabs[next].focus();
    return true;
  }
  if (t.id === "ppNavBtn" && (ev.key === "ArrowDown" || ev.key === "ArrowUp")) { ev.preventDefault(); ppSetNavOpen(true); return true; }
  if (t.closest?.("#ppNavList")) {
    const opts = [...$("ppNavList").querySelectorAll(".sx-opt")];
    const i = opts.indexOf(document.activeElement);
    if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); const id = document.activeElement?.getAttribute?.("data-pp-opt"); ppSetNavOpen(false); if (id) ppSetMode(id, { focus: "ppNavBtn" }); return true; }
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") { ev.preventDefault(); opts[(Math.max(i, 0) + (ev.key === "ArrowDown" ? 1 : opts.length - 1)) % opts.length]?.focus(); return true; }
  }
  return false;
}
window.addEventListener("popstate", () => { if (ACTIVE_TAB === "production" && $("ppView")) { const r = ppRoute(window.location.hash); if (r?.mode && r.mode !== PP.mode) ppSetMode(r.mode, { push: false }); } });

// ---------------------------------------------------------------------------
// Filter drawers: anchored popover on wide screens, full-page sheet on phones (CSS decides). One implementation for all
// lenses: focus moves in on open and back to the trigger on close; Escape closes the topmost layer only.
// ---------------------------------------------------------------------------
const FILTER_LISTS = ["finance", "inventory", "fg"];
const isPhoneSheet = () => !!window.matchMedia?.("(max-width: 640px)").matches;

function filterDrawerOf(p) {
  return { drawer: $(`${p}FilterDrawer`), btn: $(`${p}FilterBtn`) };
}

function openFilterDrawerList() {
  return FILTER_LISTS.find((p) => filterDrawerOf(p).drawer?.classList.contains("open")) || "";
}

function closeFilterDrawer(p, { restoreFocus = false } = {}) {
  const { drawer, btn } = filterDrawerOf(p);
  if (!drawer || !btn) return;
  const hadFocus = drawer.contains(document.activeElement);
  drawer.classList.remove("open");
  btn.setAttribute("aria-expanded", "false");
  if (!openFilterDrawerList()) document.body.classList.remove("ei-sheet-open");
  if (restoreFocus || hadFocus) btn.focus();
}

function closeAllFilterDrawers(exceptP = "") {
  FILTER_LISTS.forEach((p) => {
    if (p !== exceptP) closeFilterDrawer(p);
  });
}

function openFilterDrawer(p) {
  const { drawer, btn } = filterDrawerOf(p);
  if (!drawer || !btn) return;
  closeAllFilterDrawers(p);
  drawer.classList.add("open");
  if (p === "finance") renderFinanceClassFields();
  btn.setAttribute("aria-expanded", "true");
  const sheet = isPhoneSheet();
  drawer.setAttribute("aria-modal", sheet ? "true" : "false");
  document.body.classList.toggle("ei-sheet-open", sheet);
  (drawer.querySelector('input[type="radio"]:checked:not(:disabled)') || drawer.querySelector("input:not(:disabled)") || drawer.querySelector("button"))?.focus?.();
}

function toggleFilterDrawer(p) {
  const { drawer } = filterDrawerOf(p);
  if (!drawer) return;
  if (drawer.classList.contains("open")) closeFilterDrawer(p, { restoreFocus: true });
  else openFilterDrawer(p);
}

const DEBOUNCED_SEARCH = Object.fromEntries(
  Object.keys(LISTS).map((p) => [p, debounce((value) => setListSearch(p, value), 250)]),
);

function isFinanceModalOpen() {
  return !!financeModalOverlay && !financeModalOverlay.classList.contains("hidden");
}

// Finance classification filters (Debtors only). Every selection applies at once: one change commits one reset of paging and one
// refresh of the list, the ageing summary and the row count. Stale responses are ignored by the existing latest-wins request keys.
const financeDebtors = () => LISTS.finance.st.filter === "receivables";

async function renderFinanceClassFields() {
  const host = $("financeClassFields");
  if (!host) return;
  if (!financeLookups) {
    host.textContent = "Loading classification filters…";
    try { financeLookups = await readDebtorRpc("ei_debtor_lookups"); }
    catch (error) {
      if (host.isConnected) host.innerHTML = `<p role="alert">${escapeHtml(debtorError(error))}</p><button class="ei-ctl" type="button" data-act="finance-class-retry">Retry</button>`;
      return;
    }
    if (!host.isConnected) return;
  }
  const debtors = financeDebtors();
  swapFields(host, `<fieldset class="ei-class-fieldset" ${debtors ? "" : "disabled"}><legend>Debtor classification</legend>
    <div class="ei-kyc-grid">
    <label class="ei-field">Classification status<select name="partition" aria-label="Classification status" ${debtors ? "" : "disabled"}>${["all", "classified", "unclassified"].map((key) =>
      `<option value="${key}" ${financeClass.partition === key ? "selected" : ""}>${key[0].toUpperCase() + key.slice(1)}</option>`).join("")}</select></label>
    ${classificationFields(escapeHtml, financeLookups, financeClass, { disabled: !debtors || financeClass.partition === "unclassified" })}
    </div>${debtors ? "" : '<p class="ei-class-note">Classification applies to debtors only. Choose Receivables — Sundry Debtors to use it.</p>'}</fieldset>
    <div class="ei-drawer-actions"><button class="ei-ctl" type="button" data-act="finance-clear">Clear all</button></div>`);
  showSelectedClass(host);
}

// A selection whose option list is empty (e.g. a district with several serving godowns) still shows the applied value, never a blank.
function showSelectedClass(host) {
  for (const [key, , list, name] of CLASS_DIMENSIONS) {
    const sel = host.querySelector(`select[name="${key}"]`), v = financeClass[key];
    if (!sel || !v || [...sel.options].some((o) => o.value === String(v))) continue;
    const row = (financeLookups?.[list] || []).find((r) => String(r.id) === String(v));
    if (!row) continue;
    sel.add(new Option(row[name], String(v), true, true));
    sel.disabled = financeClass.partition === "unclassified" || !financeDebtors();
  }
}

function syncFinanceBadge() {
  const L = LISTS.finance;
  const active = L.activeFilters(L.st);
  const btn = $("financeFilterBtn");
  btn?.classList.toggle("finance-filter-btn--active", !!active);
  const badge = btn?.querySelector(".finance-filter-badge");
  if (badge) { badge.textContent = active || ""; badge.style.display = active ? "" : "none"; }
}

// Total rows matching the current filters and search (from the server, never the number loaded). While a new query is running or has
// failed the previous figure is not shown as current.
function financeRowCountHtml() {
  const st = LISTS.finance.st;
  if (st.error) return `<span title="The count could not be loaded">–</span>`;
  if (st.loading) return `<span title="Counting matching parties">…</span>`;
  const word = st.total === 1 ? "party" : "parties";
  return `<span class="ei-rowcount-num">${escapeHtml(formatIntegerIN(st.total))}</span><span class="ei-rowcount-word"> ${word}</span>`;
}
function syncFinanceRowCount() {
  const el = $("financeRowCount");
  if (!el) return;
  el.innerHTML = financeRowCountHtml();
  const st = LISTS.finance.st;
  el.setAttribute("aria-label", st.error ? "Count unavailable" : st.loading ? "Counting matching parties" : `${formatIntegerIN(st.total)} matching ${st.total === 1 ? "party" : "parties"}`);
}

// One commit for any change of the Finance drawer selections.
function commitFinanceFilters() {
  LISTS.finance.st.page = 1;
  if (CLS.on && !classAvailable()) leaveClassView();
  const classBtn = $("financeClassBtn"); // the toolbar is not rebuilt while the drawer is open
  if (classBtn) classBtn.hidden = !classAvailable();
  if (AGE.on || financeClassActive()) loadAgeingSummary();
  else { beginRequest("finance:age-sum"); renderFinanceAgeing(); }
  syncFinanceBadge();
  renderFinanceClassFields();
  loadList("finance");
}

function changeFinanceClass(name, value) {
  if (!financeDebtors()) return;
  financeClass = name === "partition"
    ? value === "unclassified" ? { partition: value } : { ...financeClass, partition: value }
    : changeClassification(financeClass, name, value, financeLookups, false);
  commitFinanceFilters();
}

function clearFinanceFilters() {
  const L = LISTS.finance;
  L.st.filter = L.defaultFilter;
  financeClass = { partition: "all" };
  $("financeFilterDrawer")?.querySelectorAll('input[name="financeFilter"]').forEach((radio) => { radio.checked = radio.value === L.st.filter; });
  commitFinanceFilters();
}

const billScope = (row) => ({
  p_group_filter: row ? (row.mis_group_name.includes("Debtors") ? "receivables" : "payables") : financeGroupScope(),
  p_party: row?.party_name ?? null,
  ...(AGE.on ? ageArgs() : {}),
  ...financeClassArgs(),
});

async function exportFinanceBills(button, row) {
  if (!CAPS.controls.finance_export) return;
  button.disabled = true;
  const status = row ? $("financeBillStatus") : $("financeExportStatus");
  if (status) status.textContent = "Preparing export…";
  try {
    const scope = billScope(row);
    const search = row ? "" : LISTS.finance.st.search;
    const { rows: bills, date } = await collectBillPages(readDebtorRpc, scope);
    const query = search.toLocaleLowerCase("en-IN");
    const rows = query ? bills.filter((bill) => [bill.party_name, bill.mis_group_name].some((value) =>
      String(value ?? "").toLocaleLowerCase("en-IN").includes(query))) : bills;
    if (!rows.length) { if (status) status.textContent = "No bills in this scope."; return; }
    const columns = [
      ["Group", "mis_group_name"], ["Party", "party_name"], ["Bill date", "bill_date_text"], ["Bill reference", "bill_ref"],
      ["Age (days)", "age_days"], ["Bucket index", "bucket_no"], ["Tally signed", "outstanding_amount_tally_value"],
      ["Company oriented", "company_amount"], ["Party oriented", "party_amount"],
    ].map(([label, key]) => ({ label, get: (bill) => bill[key] }));
    const filters = CLASS_DIMENSIONS.filter(([key]) => scope[`p_${key}`]).map(([key, label, list, name]) => {
      const id = scope[`p_${key}`];
      return `${label} ${financeLookups?.[list]?.find((item) => item.id === id)?.[name] ?? id}`;
    });
    const description = [scope.p_party, search && `Search ${search}`, scope.p_partition, ...filters, scope.p_as_of && `Ageing as of ${scope.p_as_of}`, (scope.p_age_min != null || scope.p_age_max != null) && `Age ${scope.p_age_min ?? "any"} to ${scope.p_age_max ?? "any"} days plus undated`].filter(Boolean).join(" · ");
    downloadCsv("finance-outstanding-bills.csv", buildPageCsv(columns, rows, `Snapshot ${date} · ${scope.p_group_filter} · ${rows.length} bills · ${AGE_BASIS_LABEL} (original bill date, not payment due date)${description ? ` · ${description}` : ""}`));
    if (status) status.textContent = "Export ready.";
  } catch (error) {
    if (status) status.textContent = error instanceof Error ? error.message : debtorError(error);
  } finally { button.disabled = false; }
}

function financeBillBands(row, labels) {
  if (!Array.isArray(row.bucket_amounts) || row.bucket_amounts.length !== labels.length) return "";
  const amounts = row.bucket_amounts.map(Number);
  const counts = row.bucket_bill_counts || [];
  const positive = amounts.reduce((sum, value) => sum + Math.max(value, 0), 0);
  const undatedCount = Number(row.bill_count) - counts.reduce((sum, count) => sum + Number(count), 0);
  const money = (v) => escapeHtml(formatCurrencyINR(v));
  const bills = (n) => `${escapeHtml(formatIntegerIN(n))} ${Number(n) === 1 ? "bill" : "bills"}`;
  const line = (label, value, count, css, share = "–") => `<tr><th scope="row"><i class="fin-age-key ${css}" aria-hidden="true"></i>${escapeHtml(label)}</th><td class="num fin-bs-amt">${money(value)}</td><td class="num fin-bs-share">${share}</td><td class="num fin-bs-n">${bills(count)}</td></tr>`;
  const bands = labels.map((label, index) => line(label + " days", amounts[index], counts[index], ageBandClass(index, labels.length),
    positive && amounts[index] > 0 ? `${Math.round(amounts[index] / positive * 1000) / 10}%` : "–"));
  if (undatedCount > 0) bands.push(line("No usable date", row.undated_amount, undatedCount, "fin-age-chip-undated"));
  return `<table class="fin-band-sum" aria-label="Bands for this party"><thead><tr><th scope="col">Age band</th><th scope="col" class="num">Outstanding</th><th scope="col" class="num">Share</th><th scope="col" class="num">Bills</th></tr></thead><tbody>${bands.join("")}</tbody></table>`;
}

function openFinancePartyDetails(row) {
  if (!can("finance")) return;
  if (!financeModalContent) return;
  stopBillMore?.();
  const token = beginRequest("finance:modal");
  if (!isFinanceModalOpen()) FINANCE_LAST_FOCUS = document.activeElement;
  setTimeout(() => { if (isFinanceModalOpen()) document.body.classList.add("ei-sheet-open"); }, 0);
  const about = $("financeModalAbout");
  if (about) about.open = !window.matchMedia?.("(max-width: 640px)").matches;
  $("financeModalAboutExtra").textContent = AGE.on ? `${AGE_BASIS_LABEL}: aged from the original bill date to ${formatDateIN(ageAsOf())}, not from the payment due date. Bills with no usable date remain in the selected range.` : "";
  financeModalOverlay.classList.remove("hidden");
  financeModalOverlay.setAttribute("aria-hidden", "false");
  financeModalTitle.textContent = row.party_name || "—";
  { const fd = finBalanceDirection(row.mis_group_name, row.signed_outstanding_tally_value);
    financeModalSubtitle.innerHTML = `${escapeHtml(row.mis_group_name || "—")} | ${escapeHtml(formatCurrencyINR(row.outstanding_amount_mis_value))} ${finDirHtml(row, { long: true })}${AGE.on ? ` | aged as of ${escapeHtml(formatDateIN(ageAsOf()))}` : ""}<span class="fin-dir-scope">${escapeHtml(AGE.on ? "Party position in the selected age range is the net of the selected bills, not the full party account. " : "")}${escapeHtml(finSignedValue(row.signed_outstanding_tally_value) === null ? "" : `Signed balance ${formatCurrencyINR(row.signed_outstanding_tally_value)}. `)}${escapeHtml(fd.tone === "reverse" ? FIN_DIR_NOTE : "")}</span>`; }
  const aged = AGE.on;
  const labels = ageLabels(AGE.bounds);
  const scope = billScope(row);
  financeModalContent.innerHTML = `<div class="ei-kyc-actions">${CAPS.controls.finance_export ? `<button type="button" class="ei-ctl" id="financeBillExport">Export bills</button>` : ""}<span id="financeBillStatus" role="status"></span></div>
    <p id="financeBillTotals"></p><div id="financeBillBands">${aged ? financeBillBands(row, labels) : ""}</div>
    <div class="finance-table-wrap fin-bill-table"><table class="finance-table finance-modal-table ${aged ? "is-aged" : "is-plain"}">
    <colgroup><col class="fm-date"><col class="fm-ref">${aged ? '<col class="fm-age"><col class="fm-band">' : ""}<col class="fm-amt"><col class="fm-amt"></colgroup>
    <thead><tr>${th("Bill date")}${th("Bill ref")}${aged ? th("Age (days)", true) + th("Band") : ""}${th("Tally Signed Amount", true)}${th(aged ? "Party Amount" : "Line Absolute Amount", true)}</tr></thead><tbody></tbody></table></div>
    <ul class="fin-bill-cards" aria-label="Outstanding bills"></ul><div id="financeBillMore" role="status"></div>`;
  const billExport = $("financeBillExport");
  if (billExport) billExport.onclick = (event) => exportFinanceBills(event.currentTarget, row);
  const status = $("financeBillMore");
  const tbody = financeModalContent.querySelector(".fin-bill-table tbody"); // the band summary has its own tbody: bills never go there
  const cards = financeModalContent.querySelector(".fin-bill-cards"); // not the first <ul>: the band summary must never receive bill cards
  const observed = new Set();
  let offset = 0, total = Infinity, date, busy = false, retries = 0;
  const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting && !status.querySelector("button")) next(); });
  stopBillMore = () => observer.disconnect();
  const next = async () => {
    if (busy || offset >= total || !isLatestRequest("finance:modal", token)) return;
    busy = true;
    status.textContent = "Loading bills…";
    try {
      const page = await readDebtorRpc("get_mis_finance_bill_page", { ...scope, p_limit: 100, p_offset: offset });
      if (!isLatestRequest("finance:modal", token)) return;
      const pageDate = page.rows[0]?.report_date;
      if (offset && (pageDate !== date || Number(page.total_rows) !== total || page.rows.some((bill) => observed.has(bill.bill_id)))) {
        if (++retries > 2) throw new Error("The outstanding snapshot is changing. Retry.");
        offset = 0; total = Infinity; date = null;
        observed.clear(); tbody.replaceChildren(); cards.replaceChildren(); $("financeBillBands").replaceChildren();
        busy = false;
        return next();
      }
      if (!offset) {
        date = pageDate;
        total = Number(page.total_rows);
        $("financeBillTotals").textContent = page.groups.map((group) => `${group.bill_count} bills · party total ${formatCurrencyINR(group.party_amount)} · company-oriented total ${formatCurrencyINR(group.company_amount)}`).join(" · ");
      }
      for (const bill of page.rows) {
        if (observed.has(bill.bill_id)) continue;
        observed.add(bill.bill_id);
        const age = bill.age_days ?? "—";
        const band = bill.bucket_no == null ? "No usable date" : labels[bill.bucket_no] ?? "—";
        const signed = escapeHtml(formatCurrencyINR(bill.outstanding_amount_tally_value));
        const amount = escapeHtml(formatCurrencyINR(aged ? bill.party_amount : bill.outstanding_amount_abs_line_value));
        const ref = escapeHtml(bill.bill_ref || "—");
        const billDate = escapeHtml(bill.bill_date_text || "—");
        tbody.insertAdjacentHTML("beforeend", `<tr><td>${billDate}</td><td>${ref}</td>${aged ? `<td class="num">${escapeHtml(age)}</td><td>${escapeHtml(band)}</td>` : ""}<td class="num">${signed}</td><td class="num">${amount}</td></tr>`);
        cards.insertAdjacentHTML("beforeend", `<li class="fin-bill-card"><div class="fin-bill-top"><b>${ref}</b><span>${aged ? amount : signed}</span></div><div class="fin-bill-sub"><span>${billDate}</span>${aged ? `<span>${escapeHtml(age)} · ${escapeHtml(band)}</span>` : ""}</div><div class="fin-bill-line"><span>${aged ? "Tally signed" : "Line absolute amount"}</span><span>${aged ? signed : amount}</span></div></li>`);
      }
      offset += page.rows.length;
      status.textContent = total ? `${offset} of ${total} bills` : "No bills in this scope.";
      if (offset >= total) observer.disconnect();
      else { observer.unobserve(status); observer.observe(status); }
    } catch (error) {
      if (!isLatestRequest("finance:modal", token)) return;
      retries = 0;
      status.innerHTML = `${escapeHtml(debtorError(error))} <button type="button" class="ei-ctl">Retry</button>`;
      status.querySelector("button").onclick = next;
    } finally { busy = false; }
  };
  observer.observe(status);
  financeModalClose?.focus();
  next();
}

function closeFinanceModal() {
  if (!financeModalOverlay || !isFinanceModalOpen()) return;
  beginRequest("finance:modal");
  stopBillMore?.();
  if (financeModalOverlay.contains(document.activeElement)) {
    document.activeElement.blur();
  }
  financeModalOverlay.classList.add("hidden");
  financeModalOverlay.setAttribute("aria-hidden", "true");
  document.body.classList.remove("ei-sheet-open");
  if (financeModalContent) financeModalContent.innerHTML = "";
  if (FINANCE_LAST_FOCUS && document.contains(FINANCE_LAST_FOCUS)) {
    FINANCE_LAST_FOCUS.focus?.();
  } else {
    // The table may have been re-rendered while the modal was open.
    ($("financeSearch") || tabPanel)?.focus?.();
  }
  FINANCE_LAST_FOCUS = null;
}

function focusLensPanel() {
  if (!tabPanel) return;
  tabPanel.setAttribute("tabindex", "-1");
  tabPanel.focus({ preventScroll: false });
}

function trapTab(container, ev) {
  const focusable = [
    ...container.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'),
  ].filter((el) => el.offsetParent !== null && el.tabIndex >= 0);
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (!container.contains(document.activeElement)) {
    ev.preventDefault();
    first.focus();
  } else if (ev.shiftKey && document.activeElement === first) {
    ev.preventDefault();
    last.focus();
  } else if (!ev.shiftKey && document.activeElement === last) {
    ev.preventDefault();
    first.focus();
  }
}

function wireEvents() {
  // Sales-only users never request executive data; refresh just reloads their lens.
  // Refresh re-reads the capability contract first, then reloads only what is permitted.
  refreshBtn?.addEventListener("click", async () => {
    const { changed } = await refreshCapabilities();
    if (changed) { await startAccessibleView(); return; }
    if (ACTIVE_TAB === "kyc") return;
    // Explicit refresh invalidates Production mode caches and supersedes any in-flight read.
    if (ACTIVE_TAB === "production" && can("production")) {
      for (const m of PP_MODES) {
        beginRequest(`pp:${m.id}`);
        PP.res[m.id] = ppRes();
      }
      PP.note = "";
      ppLoadHier({ force: true });
      return ppLoad(PP.mode, { force: true });
    }
    return can("overview") || can("finance") ? loadExecutiveSummary() : loadActiveTab();
  });
  // Same lifecycle as Stock Checker: shared glyph/label/a11y via mountModuleHome, then Platform.goHome (PWA and Electron).
  const homeBtn = $("homeBtn");
  if (homeBtn) {
    mountModuleHome(homeBtn);
    homeBtn.addEventListener("click", () => Platform.goHome());
  }
  const freshIcon = lastRefreshed?.querySelector(".ei-fresh-icon");
  if (freshIcon) freshIcon.innerHTML = iconHtml("database", 16); // shared glyph; shown (icon only) at <=520px
  detailTabs?.addEventListener("click", (ev) => {
    const btn = ev.target.closest(".pill");
    if (!btn) return;
    chooseLens(btn.getAttribute("data-tab"));
  });
  lensRailToggle?.addEventListener("click", () => setLensNav("drawer", LENS_OPEN.kind !== "drawer"));
  lensSelBtn?.addEventListener("click", () => setLensNav("sheet", LENS_OPEN.kind !== "sheet"));
  $("lensSheetClose")?.addEventListener("click", () => setLensNav("sheet", false));
  lensScrim?.addEventListener("click", () => setLensNav(LENS_OPEN.kind, false));
  lensSheetList?.addEventListener("click", (ev) => { const o = ev.target.closest("[data-lens]"); if (o) chooseLens(o.getAttribute("data-lens")); });
  document.addEventListener("keydown", (ev) => { if (LENS_OPEN.kind) lensNavKeys(ev); });
  window.addEventListener("resize", lensNavReset);
  // Roving tabindex: arrows move focus between lens tabs; Enter/Space (native button) selects.
  detailTabs?.addEventListener("keydown", (ev) => {
    const keys = ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "Home", "End"];
    if (!keys.includes(ev.key)) return;
    const tabs = [...detailTabs.querySelectorAll(".pill")];
    const i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    ev.preventDefault();
    const next = ev.key === "Home" ? 0 : ev.key === "End" ? tabs.length - 1 : (i + (ev.key === "ArrowRight" || ev.key === "ArrowDown" ? 1 : -1) + tabs.length) % tabs.length;
    tabs.forEach((t, k) => t.setAttribute("tabindex", k === next ? "0" : "-1"));
    tabs[next].focus();
  });
  window.addEventListener("hashchange", () => {
    const hash = window.location.hash;
    if (isKycRoute(hash) && canEnterKyc(CAPS)) {
      KYC_HASH = hash;
      if (ACTIVE_TAB === "finance" || ACTIVE_TAB === "kyc") openDebtorKyc(hash, $("openDebtorKyc"));
      else if (can("finance")) selectTab("finance");
      else { ACTIVE_TAB = "kyc"; renderDetailTabs(); loadActiveTab(); }
      return;
    }
    KYC_HASH = "";
    kycDialog?.close();
    const next = lensFromHash(hash);
    if (next === "sales" && ACTIVE_TAB === "sales") {
      const r = salesRoute(hash);
      if (r?.view) { salesApplyParams(parseSalesParams(hash), r.view); renderSalesFilters(); renderSalesScope(); renderSalesViewShell(); selectSalesView(r.view, { push: false, section: r.section }); }
      return;
    }
    if (next !== ACTIVE_TAB && visibleLenses().some((l) => l.id === next)) selectTab(next);
    else if (next !== ACTIVE_TAB) renderDetailTabs();
  });
  tabPanel?.addEventListener("input", (ev) => { if (ACTIVE_TAB === "alerts" && ev.target?.id === "alSearch") { AL.q = ev.target.value; alRefreshRegister(); } });
  tabPanel?.addEventListener("change", (ev) => {
    if (alChange(ev)) return;
    if (ACTIVE_TAB === "sales" && /^(prdFStatus|prdFGroup|terrFTrend|excDSort|hlCovState)$|^sales(Anchor|Region|Godown|Active|FacMonths|Hier-(category|subcategory|group|subgroup)|Assigned-[a-z_]+|ExcElig|ExcAct|SumPeriod|SumPDim|SumTDim|AttrPeriod|Hist(Dim|Months|Layout)|Terr(Period|From|To|Cmp)|Prd(Period|Cmp|Group)|Lb(Dim|Metric|Dir|N|Period|Cmp)|Pa(Group|Period|Metric|N|Cmp|Growth|Share)|Rv(Pct|Min))$/.test(ev.target?.id || "")) {
      handleSalesChange(ev);
      return;
    }
    if (ACTIVE_TAB === "sales" && ev.target?.name === "salesSort") {
      const v = ev.target.value;
      const owner = SX_SORT_OWNER();
      if (sxSortOptions().some((o) => o.value === v) && v !== owner.sort) { owner.sort = v; if (owner === SX.prd) prdSortChanged(); else if (owner === SX.terr) { terrRegTop(); terrResetSlots("terr"); SX.more.terr = idleMore(); SX.terr.shown = SX.terr.size; renderTerr("all"); terrEnsure(); } else sxFetch("hist"); }
      setSalesSortOpen(false, { restoreFocus: true });
      return;
    }
    if (ACTIVE_TAB === "production" && ppChange(ev)) return;
    if (ev.target.name === "classDimension" || ev.target.name === "classSort") {
      if (ev.target.name === "classSort") { CLS.sort = ev.target.value; renderClassView(); } else { CLS.dimension = ev.target.value; loadClassView(); }
      return;
    }
    if (ev.target.closest("#financeClassFields")) {
      changeFinanceClass(ev.target.name, ev.target.value);
      return;
    }
    if ((ACTIVE_TAB === "inventory" || ACTIVE_TAB === "finished-goods") && stockDrawerChange(ev)) return;
    if (ev.target?.matches?.("input[name$='SortRadio']")) { const p = ev.target.name.replace("SortRadio", ""); if (XS[p] && XS_SORTS[p].some(([v]) => v === ev.target.value)) { XS[p].sort = ev.target.value; XS[p].sortOpen = false; document.body.classList.remove("ei-sheet-lock"); xsSorted(p); } return; }
    if (ev.target?.matches?.("[data-x-sortsel]")) { const p = ev.target.getAttribute("data-x-sortsel"); if (XS_SORTS[p].some(([v]) => v === ev.target.value)) { XS[p].sort = ev.target.value; xsSorted(p); } return; }
    const m = /^(finance|inventory|fg)Filter$/.exec(ev.target?.name || "");
    if (m) setListFilter(m[1], ev.target.value);
  });
  $("openDebtorKyc")?.addEventListener("click", (ev) => { ev.preventDefault(); openDebtorKyc(KYC_ROUTE, ev.currentTarget); });
  tabPanel?.addEventListener("click", (ev) => {
    if (alClick(ev)) return;
    if (ACTIVE_TAB === "sales" && handleSalesClick(ev)) return;
    if ((ACTIVE_TAB === "inventory" || ACTIVE_TAB === "finished-goods") && stockClick(ev)) return;
    if (ACTIVE_TAB === "production" && ppClick(ev)) return;
    const alertBtn = ev.target.closest("[data-alert-go]");
    if (alertBtn) { alertGo(alertBtn.getAttribute("data-alert-go")); return; }
    const retryBtn = ev.target.closest("[data-mis-retry]");
    if (retryBtn) {
      const retryKey = retryBtn.getAttribute("data-mis-retry");
      if (retryKey === "summary") loadExecutiveSummary({ reloadLens: false });
      else if (retryKey === "alerts") loadAlertsSource({ force: true });
      else loadActiveTab();
      return;
    }
    const link = ev.target.closest("[data-lens-link]");
    if (link) {
      ev.preventDefault();
      if (link.hasAttribute("data-class-open") && can("finance")) { LISTS.finance.st.filter = "receivables"; CLS.on = true; CLS.st = { status: "idle", data: null, error: "" }; }
      selectTab(link.getAttribute("data-lens-link"));
      focusLensPanel();
      return;
    }
    const kpiBtn = ev.target.closest(".kpi-info-btn");
    if (kpiBtn) {
      ev.stopPropagation();
      openKpiPopover(kpiBtn);
      return;
    }
    const act = ev.target.closest("[data-act]");
    if (!act) return;
    const p = act.getAttribute("data-list");
    switch (act.getAttribute("data-act")) {
      case "open-kyc":
        if (act.matches("a") && (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey)) break;
        ev.preventDefault();
        openDebtorKyc(act.dataset.route === "unclassified" ? INCOMPLETE_KYC_ROUTE : KYC_ROUTE, act);
        break;
      case "finance-class-retry": renderFinanceClassFields(); break;
      case "finance-clear": clearFinanceFilters(); break;
      case "bill-export": exportFinanceBills(act); break;
      case "filter-toggle":
        ev.stopPropagation();
        toggleFilterDrawer(p);
        break;
      case "drawer-close":
        closeFilterDrawer(p, { restoreFocus: true });
        break;
      case "search-clear":
        clearListSearch(p);
        break;
      case "age-toggle":
        ev.stopPropagation();
        if (AGE_DLG) closeAgeingDialog(); else openAgeingDialog();
        break;
      case "age-retry": loadAgeingSummary(); break;
      case "class-toggle": if (CLS.on) leaveClassView(); else enterClassView(); $("financeClassBtn")?.focus(); break;
      case "class-retry": loadClassView(); break;
      case "class-sort-dir": CLS.dir = CLS.dir === "desc" ? "asc" : "desc"; renderClassView(); break;
      case "class-drill": drillClassGroup(act.getAttribute("data-gid")); break;
      case "age-detail": openAgeBreakdown(act.getAttribute("data-group")); break;
      default:
    }
  });
  tabPanel?.addEventListener("keydown", (ev) => { if (ACTIVE_TAB === "production") ppKeys(ev); else if (ACTIVE_TAB === "alerts") alKeys(ev); else if (ACTIVE_TAB === "sales") handleSalesKey(ev); else if ((ACTIVE_TAB === "inventory" || ACTIVE_TAB === "finished-goods") && stockKeys(ev)) return; });
  tabPanel?.addEventListener("input", (ev) => {
    if (ev.target?.id === "ppSearch") return ppSearchInput(ev.target.value);
    if (ev.target?.id === "salesHistSearch") return debouncedSalesHistSearch(ev.target.value);
    if (ev.target?.id === "salesPrdSearch") return debouncedPrdSearch(ev.target.value);
    if (ev.target?.id === "salesTerrSearch") return debouncedSalesTerrSearch(ev.target.value);
    if (ev.target?.id === "salesExcSearch") return debouncedSalesExcSearch(ev.target.value);
    if (ev.target?.id === "salesCovSearch") { SX.health.search = String(ev.target.value || "").trim(); renderHealth("cov"); return; }
    const m = /^(finance|sales|inventory|fg)Search$/.exec(ev.target?.id || "");
    if (!m) return;
    const clearBtn = $(`${m[1]}SearchClear`);
    if (clearBtn) clearBtn.style.display = ev.target.value ? "" : "none";
    DEBOUNCED_SEARCH[m[1]](ev.target.value);
  });
  // R8.11: on pointer devices an info popover lives only while the pointer is on the icon or the popover, or the icon holds keyboard focus;
  // leaving or blurring closes it (Escape too). On touch (no hover) a tap pins it until an outside tap, as before.
  const canHover = () => !!window.matchMedia?.("(hover: hover)").matches;
  let popoverLeaveTimer = null;
  const maybeCloseHoverPopover = () => {
    clearTimeout(popoverLeaveTimer);
    popoverLeaveTimer = setTimeout(() => {
      if (!ACTIVE_POPOVER || !canHover()) return;
      if (ACTIVE_INFO_BUTTON?.matches(":hover") || ACTIVE_POPOVER.matches(":hover")) return;
      closeKpiPopover();
    }, 140);
  };
  tabPanel?.addEventListener("mouseout", (ev) => { if (ev.target.closest?.(".kpi-info-btn")) maybeCloseHoverPopover(); });
  document.addEventListener("mouseout", (ev) => { if (ACTIVE_POPOVER && ev.target.closest?.(".kpi-popover")) maybeCloseHoverPopover(); });
  tabPanel?.addEventListener("focusout", (ev) => {
    if (!ACTIVE_POPOVER || !ev.target.closest?.(".kpi-info-btn")) return;
    if (ACTIVE_POPOVER.contains(ev.relatedTarget)) return;
    if (canHover() && ACTIVE_INFO_BUTTON?.matches(":hover")) return; // the pointer is still on the icon: mouseout will close it
    closeKpiPopover();
  });
  tabPanel?.addEventListener("mouseover", (ev) => {
    if (!window.matchMedia?.("(hover: hover)").matches) return;
    const btn = ev.target.closest?.(".kpi-info-btn");
    if (!btn) return;
    clearTimeout(popoverLeaveTimer);
    openKpiPopover(btn, false);
  });
  lastRefreshed?.addEventListener("click", (ev) => { ev.stopPropagation(); toggleFreshPanel(); });
  document.addEventListener("click", (ev) => { if (FRESH_PANEL && !FRESH_PANEL.contains(ev.target) && !lastRefreshed.contains(ev.target)) closeFreshPanel(); });
  document.addEventListener("click", (ev) => {
    // Sales filter and sort popovers: an outside click closes them (the phone sheets cover the page, so this only matters on desktop).
    // composedPath() is captured at dispatch, so a control that re-rendered itself while handling this click still counts as inside.
    const path = ev.composedPath ? ev.composedPath() : [];
    if (SX.navOpen && !path.includes($("salesSel"))) setSalesNavOpen(false);
    if (SX.filtersOpen && !path.includes($("salesFilters"))) setSalesFiltersOpen(false);
    if (SX.sortOpen && !path.includes($("salesSortHost"))) setSalesSortOpen(false);
    ["inventory", "fg"].forEach((p) => { if (XS[p].sortOpen && !path.some((n) => n.id === `${p}SortHost`)) setStockSortOpen(p, false); });
  });
  document.addEventListener("click", (ev) => {
    // Desktop: a click outside an open filter popover closes it. (The phone sheet covers the page.)
    // composedPath() is captured at dispatch: a control the drawer re-rendered while handling this click (Clear all) still counts as inside.
    const inPath = ev.composedPath ? ev.composedPath() : [];
    FILTER_LISTS.forEach((p) => {
      const wrap = $(`${p}FilterWrapper`);
      if (wrap && !wrap.contains(ev.target) && !inPath.includes(wrap)) closeFilterDrawer(p);
    });
    if (!ACTIVE_POPOVER) return;
    if (ACTIVE_POPOVER.contains(ev.target)) return;
    if (ACTIVE_INFO_BUTTON && ACTIVE_INFO_BUTTON.contains(ev.target)) return;
    closeKpiPopover();
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Tab") {
      if (FRESH_PANEL) { if (!FRESH_PANEL.contains(document.activeElement) && document.activeElement !== lastRefreshed) closeFreshPanel(); return; }
      if (isFinanceModalOpen()) {
        trapTab(financeModalOverlay, ev);
        return;
      }
      if (SX.navOpen && $("salesNavSheet") && isPhoneFilters()) { trapTab($("salesNavSheet"), ev); return; }
      if (SX.filtersOpen && $("salesFilterFields") && isPhoneFilters()) { trapTab($("salesFilterFields"), ev); return; }
      if (SX.sortOpen && $("salesSortPanel") && isPhoneFilters()) { trapTab($("salesSortPanel"), ev); return; }
      const open = openFilterDrawerList();
      if (open && isPhoneSheet()) trapTab(filterDrawerOf(open).drawer, ev);
      return;
    }
    if (ev.key !== "Escape") return;
    if (AGE_BRK) { closeAgeBreakdown(); return; }
    if (AGE_DLG) { closeAgeingDialog(); return; }
    if (FRESH_PANEL) { closeFreshPanel({ restoreFocus: true }); return; }
    // Escape closes the topmost layer only: bill-detail modal, then a filter drawer/sheet, then an info popover.
    if (isFinanceModalOpen()) {
      closeFinanceModal();
      return;
    }
    if (SX.navOpen) { setSalesNavOpen(false, { restoreFocus: true }); return; }
    if (SX.sortOpen) { setSalesSortOpen(false, { restoreFocus: true }); return; }
    { const op = ["inventory", "fg"].find((p) => XS[p].sortOpen); if (op) { setStockSortOpen(op, false, { restoreFocus: true }); return; } }
    if (SX.filtersOpen) {
      setSalesFiltersOpen(false, { restoreFocus: true });
      return;
    }
    const open = openFilterDrawerList();
    if (open) {
      closeFilterDrawer(open, { restoreFocus: true });
      return;
    }
    closeKpiPopover();
  });
  financeModalClose?.addEventListener("click", closeFinanceModal);
  financeModalOverlay?.addEventListener("click", (ev) => {
    if (ev.target === financeModalOverlay) closeFinanceModal();
  });
  window.addEventListener("resize", closeKpiPopover);
  window.addEventListener("resize", positionFreshPanel);
  window.addEventListener("scroll", (ev) => { if (FRESH_PANEL && !FRESH_PANEL.contains(ev.target)) closeFreshPanel(); }, { passive: true, capture: true });
  window.addEventListener("resize", () => document.body.classList.toggle("ei-sheet-lock", (SX.filtersOpen || SX.sortOpen || SX.navOpen) && isPhoneFilters()));
  window.addEventListener("scroll", closeKpiPopover, { passive: true });
  setInterval(updateFreshnessIndicator, 60000);
}

function debounce(fn, wait) {
  let timer = null;
  const debounced = function (...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), wait);
  };
  debounced.cancel = () => clearTimeout(timer);
  return debounced;
}

// A debounced search typed just before a tab switch must not fire into the
// next panel; the rebuilt toolbar renders from committed state anyway.
function cancelPendingSearches() {
  Object.values(DEBOUNCED_SEARCH).forEach((d) => d.cancel());
  debouncedSalesHistSearch.cancel();
  debouncedSalesTerrSearch.cancel();
  debouncedPrdSearch.cancel();
  debouncedSalesExcSearch.cancel();
  debouncedPpSearch.cancel();
}

(async function init() {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) {
    if (Platform.isElectron) window.location.href = "/login.html";
    else Platform.goHome();
    return;
  }

  // Sign-in / session restore: the one capability read decides everything. Any failure leaves the module closed.
  await refreshCapabilities({ initial: true });
  wireEvents();
  watchAccess();
  if (!hasAnyAccess(CAPS)) {
    // Deny by default. Access is decided server-side; the client only reflects the result and never loads module data without it.
    document.body.classList.add("mis-denied");
    setStatus(
      CAPS_STATE === "error" || CAPS_STATE === "unavailable"
        ? "Could not verify your access to this module. Please refresh the page or try again shortly."
        : "You do not have permission to view this module.",
      "error",
    );
    return;
  }
  const hashTab = lensFromHash(window.location.hash);
  if (KYC_HASH) ACTIVE_TAB = can("finance") ? "finance" : "kyc";
  else ACTIVE_TAB = kycOnly(CAPS) ? "kyc" : can(hashTab) && /^#[a-z-]/i.test(window.location.hash) ? hashTab : landingTab(CAPS);
  document.body.classList.remove("mis-denied");
  renderDetailTabs();
  updateFreshnessIndicator();
  if (can("overview") || (can("finance") && ACTIVE_TAB === "finance")) { await loadExecutiveSummary(); return; }
  clearStatus();
  await loadActiveTab();
})();
