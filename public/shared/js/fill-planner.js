/***************************************************************************
 * fill-planner.js — Fill Planner client (shared Electron + PWA module)
 *
 * One structured request to public.calc_fill_plan; the server response is
 * the sole source of every quantity shown, copied or explained. This file
 * holds no allocation, scoring, bulk-deduction or fallback logic.
 ***************************************************************************/
import { supabase } from "./supabaseClient.js";
import { Platform } from "./platform.js";
import {
  mountModuleHome,
  enhanceSearchableSelect,
  syncSearchableSelect,
} from "./sasv-module-chrome.js";
import {
  MODULE_TARGET,
  REGIONS,
  LIMITS,
  buildRequest,
  buildPlan,
  classifyRpcError,
  classifyWarnings,
  compactPlan,
  isDecisionNote,
  planText,
  workingsSections,
  workingsText,
  rowStatus,
  fmtMos,
  label,
  STATUS_LABEL,
  REVIEW_MOS,
  PlanShapeError,
  safeText,
  compareDecimal,
  RESIDUAL_LABEL,
  forecastMonth,
  coverOf,
} from "./fill-planner-core.js?v=20261216-fp6";

const $ = (id) => document.getElementById(id);
const CALC_TIMEOUT_MS = 60000;
const ACCESS_RECHECK_MS = 30000;

/* ───────────── tiny safe DOM builder (never injects HTML) ───────────── */
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

/* ───────────── elements ───────────── */
const elProd = $("fp-product");
const elBulk = $("fp-bulk");
const elUom = $("fp-uom");
const elBulkErr = $("fp-bulk-err");
const elRun = $("fp-run");
const elReset = $("fp-reset");
const elMsg = $("msg");
const elMain = $("fp-main");
const elPage = $("fp-page");
const elMask = $("fp-mask");
const elAccess = $("fp-access");
const elAccessText = $("fp-access-text");
const elAccessActions = $("fp-access-actions");
const elAccessRetry = $("fp-access-retry");
const elSetup = $("fp-setup");
const elActions = $("fp-actions");
const elMetricsHead = $("fp-metrics-head");
const elMetricsBody = $("fp-metrics-body");
const elMetricsCards = $("fp-metrics-cards");
const elPlanCards = $("fp-plan-cards");
const elDetailCards = $("fp-detail-cards");
const elMetricsNote = $("fp-metrics-note");
const elUrgentBody = $("fp-urgent-body");
const elUrgentDrawer = $("fp-urgent-drawer");
const elUrgentCount = $("fp-urgent-count");
const elUpdated = $("fp-updated");
const elExclCount = $("fp-excl-count");
const elExclClear = $("fp-excl-clear");
const elExclMsg = $("fp-excl-msg");
const elUrgentMsg = $("fp-urgent-msg");
const elResult = $("fp-result");
const elPlanHeading = $("fp-h-plan");
const elStatus = $("fp-status");
const elStale = $("fp-stale");
const elRecon = $("fp-recon");
const elNotes = $("fp-notes");
const elHead = $("fp-head");
const elFoot = $("fp-foot");
const elPrefsLine = $("fp-prefs-line");
const elDetailHead = $("fp-detail-head");
const elDetailBody = $("fp-detail-body");
const elDetail = $("fp-detail");
const elBody = $("fp-body");
const elCopyPlan = $("fp-copy-plan");
const elToasts = $("fp-toasts");
const elMetricsDrawer = $("fp-metrics-drawer");
const elMetricsInfo = $("fp-metrics-info");
const elMetricsErr = $("fp-metrics-err");
const elWorkWrap = $("fp-workings-wrap");
const elWorkings = $("fp-workings");
const elWorkBody = $("fp-workings-body");
const elWorkCopy = $("fp-workings-copy");
const elAsOf = $("fp-asof");

/* text size: three steps, remembered on this device; smaller by default on a phone */
const TEXT_SIZES = ["s", "m", "l"];
const TEXT_KEY = "sasv.fillPlanner.textSize";
let textSize = (() => {
  try {
    const v = localStorage.getItem(TEXT_KEY);
    if (TEXT_SIZES.includes(v)) return v;
  } catch {
    /* storage blocked: fall back to the default */
  }
  return window.innerWidth <= 640 ? "s" : "m";
})();
function applyTextSize() {
  document.documentElement.dataset.fpSize = textSize;
  $("fp-text-down").disabled = textSize === TEXT_SIZES[0];
  $("fp-text-up").disabled = textSize === TEXT_SIZES[TEXT_SIZES.length - 1];
}
function stepTextSize(d) {
  const next = TEXT_SIZES[TEXT_SIZES.indexOf(textSize) + d];
  if (!next) return;
  textSize = next;
  try {
    localStorage.setItem(TEXT_KEY, textSize);
  } catch {
    /* not remembered, still applied */
  }
  applyTextSize();
}
$("fp-text-down").addEventListener("click", () => stepTextSize(-1));
$("fp-text-up").addEventListener("click", () => stepTextSize(1));
applyTextSize();

mountModuleHome($("homeBtn"));
$("homeBtn")?.addEventListener("click", () => Platform.goHome());

/* ───────────── state ───────────── */
const state = {
  userId: null,
  access: "checking", // checking | ok | denied | nosession | error | expired
  lastAccessCheck: 0,
  products: new Map(), // id -> { name, uom }
  productId: "",
  skus: [], // [{ id, label }]
  excluded: new Set(),
  urgentQty: {}, // "skuId:region" -> text typed in the urgent table
  epoch: 0, // bumped whenever a result could belong to a different context
  seq: 0,
  active: null, // token of the in-flight calculation
  busy: false,
  loadSeq: 0,
  mrp: {},
  metrics: null, // { stock, forecast, month } shown in the SKU Metrics matrix
  godowns: null, // godown id -> IK | KKD | OK
  result: null, // { plan, request, text, workings, workingsText, stale }
};

/* ───────────── access guard (module:fill-planner) ───────────── */

async function readPermission(uid) {
  // Canonical module permission. Strict: only an explicit true grants.
  const r = await supabase.rpc("app_has_permission", {
    p_target: MODULE_TARGET,
    p_mode: "view",
  });
  if (!r.error && typeof r.data === "boolean") return r.data;
  if (!r.error && r.data && typeof r.data === "object" && typeof r.data.allowed === "boolean")
    return r.data.allowed;
  const g = await supabase.rpc("get_user_permissions", { p_user_id: uid });
  if (!g.error && Array.isArray(g.data)) {
    const hit = g.data.find((p) => p?.target === MODULE_TARGET);
    return hit ? hit.can_view === true : false;
  }
  throw new Error("permission check unavailable");
}

function showAccess(kind, text, { retry = false } = {}) {
  state.access = kind;
  elMain.hidden = true;
  elAccess.hidden = false;
  elAccess.dataset.state = kind;
  elAccessText.textContent = text;
  elAccessActions.hidden = kind === "checking";
  elAccessRetry.hidden = !retry;
}

async function checkAccess({ silent = false } = {}) {
  if (!silent) showAccess("checking", "Checking access…");
  let session = null;
  try {
    const { data } = await supabase.auth.getSession();
    session = data?.session ?? null;
  } catch {
    session = null;
  }
  if (!session?.user?.id) {
    clearAll("nosession");
    showAccess("nosession", "You are not signed in. Go back to Home to sign in.");
    return false;
  }
  const changedUser = state.userId && state.userId !== session.user.id;
  if (changedUser) clearAll("user-changed");
  state.userId = session.user.id;
  let allowed;
  try {
    allowed = await readPermission(session.user.id);
  } catch {
    // Fail closed: if the grant cannot be confirmed, nothing is shown.
    clearAll("access-error");
    showAccess("error", "Access could not be confirmed. Nothing is shown until it is.", { retry: true });
    return false;
  }
  state.lastAccessCheck = Date.now();
  if (!allowed) {
    clearAll("denied");
    showAccess("denied", "You do not have access to Fill Planner. Ask an administrator to grant the Fill Planner module, or go back to Home.");
    return false;
  }
  state.access = "ok";
  elAccess.hidden = true;
  elMain.hidden = false;
  return true;
}

/* ───────────── calculation mask + busy handling ───────────── */

function setBusy(on) {
  state.busy = on;
  elMask.hidden = !on;
  elPage.toggleAttribute("inert", on);
  elPage.setAttribute("aria-busy", on ? "true" : "false");
  document.body.classList.toggle("fp-busy", on);
  elRun.disabled = on || !state.productId;
}

function nextPaint() {
  return new Promise((resolve) => {
    let done = false;
    const fin = () => {
      if (!done) {
        done = true;
        resolve();
      }
    };
    requestAnimationFrame(() => requestAnimationFrame(fin));
    setTimeout(fin, 80); // background tabs do not run animation frames
  });
}

/* ───────────── reset / clear ───────────── */

function clearResult() {
  state.result = null;
  elResult.hidden = true;
  elWorkWrap.hidden = true;
  elWorkings.open = false;
  elRecon.replaceChildren();
  elNotes.replaceChildren();
  elHead.replaceChildren();
  elBody.replaceChildren();
  elFoot.replaceChildren();
  elPlanCards.replaceChildren();
  elDetailCards.replaceChildren();
  elDetailHead.replaceChildren();
  elDetailBody.replaceChildren();
  elDetail.open = false;
  elWorkBody.replaceChildren();
  elStale.hidden = true;
  elResult.classList.remove("is-stale");
  elCopyPlan.disabled = true;
  elWorkCopy.disabled = true;
}

/** Invalidate everything that could belong to a previous product, user or request. */
function clearAll() {
  state.epoch++;
  state.active = null;
  if (state.busy) setBusy(false);
  clearResult();
  elMsg.textContent = "";
}

function resetOptions() {
  elUrgentDrawer.open = false;
  elMetricsDrawer.open = true;
  state.excluded.clear();
  state.urgentQty = {};
  renderMatrix();
  renderUrgent();
  clearResult();
  elMsg.textContent = "";
  elBulkErr.textContent = "";
}

/* ───────────── products and SKUs ───────────── */

async function loadProducts() {
  elProd.replaceChildren(h("option", { value: "", text: "Loading…" }));
  const { data, error } = await supabase
    .from("products")
    .select("id,item,uom_base,status")
    .eq("status", "Active")
    .order("item");
  if (error) {
    const c = classifyRpcError(error);
    if (c.kind === "denied") {
      clearAll();
      showAccess("denied", c.message);
    } else {
      elMsg.textContent = "Failed to load products. Reload the page to try again.";
    }
    elProd.replaceChildren(h("option", { value: "" }));
    return;
  }
  state.products = new Map();
  const opts = [h("option", { value: "" })];
  for (const p of data || []) {
    const id = String(p.id);
    state.products.set(id, { name: safeText(p.item, 200), uom: safeText(p.uom_base, 20) });
    opts.push(h("option", { value: id, text: safeText(p.item, 200) }));
  }
  elProd.replaceChildren(...opts);
  if (elProd._sasvSearch) syncSearchableSelect(elProd);
  else
    enhanceSearchableSelect(elProd, {
      placeholder: "Select product…",
      allowEmptyOption: true,
      debounceMs: 220,
      clearSelectedOnBackspace: true,
    });
}

async function onProductChange() {
  const id = String(elProd.value || "");
  clearAll();
  state.excluded.clear();
  state.urgentQty = {};
  state.skus = [];
  state.mrp = {};
  state.metrics = null;
  elMetricsNote.textContent = "";
  elMetricsErr.textContent = "";
  elMetricsDrawer.open = true;
  elMetricsInfo.open = false;
  elExclMsg.textContent = "";
  elUrgentMsg.textContent = "";
  elUpdated.hidden = true;
  elUrgentDrawer.open = false;
  state.productId = id;
  const rec = id ? state.products.get(id) : null;
  elUom.textContent = rec?.uom || "";
  elBulkErr.textContent = "";
  renderMatrix();
  renderUrgent();
  elSetup.hidden = !rec;
  elActions.hidden = !rec;
  elRun.disabled = !rec;
  if (!rec) {
    state.productId = "";
    return;
  }
  const mine = ++state.loadSeq;
  const { data, error } = await supabase
    .from("product_skus")
    .select("id, pack_size, uom, is_active, is_sample")
    .eq("product_id", Number(id))
    .eq("is_active", true)
    .eq("is_sample", false) // same eligibility as the server: active, non-sample commercial SKUs
    .order("pack_size");
  if (mine !== state.loadSeq || id !== state.productId) return; // a newer product won
  if (error) {
    elMsg.textContent = "Could not load pack sizes for this product.";
    return;
  }
  state.skus = (data || []).map((s) => ({ id: Number(s.id), label: safeText(`${s.pack_size} ${s.uom}`, 40) }));
  renderMatrix();
  renderUrgent();
  elBulk.focus();
  if (state.skus.length) await loadMetrics(state.skus.map((k) => k.id), mine, id);
}

/* ───────────── SKU Metrics matrix (stock, forecast and cover before filling) ───────────── */

const DEPOTS = ["IK", "KKD", "OK"];
const depotOfGodown = (code) => {
  const c = String(code || "").trim().toUpperCase();
  return c === "HO_IK" ? "IK" : c === "KKD" ? "KKD" : c === "HO_OK" ? "OK" : null;
};
const REGION_NOTE = "IK region = IK depot + KKD; OK region = OK depot. The plan fills per region.";

function snapshotChip(dateText) {
  elUpdated.hidden = false;
  const label = elAsOf;
  let cls = "snapshot-stale";
  let text = "No stock data";
  let detail = "No current stock snapshot found for these pack sizes";
  if (dateText) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const d = new Date(`${dateText}T00:00:00`);
    const days = Math.floor((today - d) / 86400000);
    text = days <= 0 ? "Today" : days === 1 ? "Yesterday" : `${days}d ago`;
    cls = days <= 0 ? "snapshot-fresh" : days <= 7 ? "snapshot-warning" : "snapshot-stale";
    detail = `Stock snapshot: ${dateText}${days > 7 ? " — data may be outdated" : ""}`;
  }
  label.textContent = text;
  elUpdated.className = `sc-snapshot ${cls}`;
  elUpdated.setAttribute("aria-label", detail);
  elUpdated.title = detail;
}

async function loadMetrics(ids, mine, pid) {
  const current = () => mine === state.loadSeq && pid === state.productId;
  elMetricsErr.textContent = "";
  try {
    if (!state.godowns) {
      const { data, error } = await supabase.from("godowns").select("id, code");
      if (error) throw error;
      state.godowns = new Map((data || []).map((g) => [Number(g.id), depotOfGodown(g.code)]));
    }
    const month = forecastMonth();
    const [stockRes, fcRes, mrpRes] = await Promise.all([
      supabase.from("v_sku_stock_current").select("sku_id, godown_id, qty_units, as_of_date").in("sku_id", ids),
      supabase.from("v_forecast_baseline_effective").select("sku_id, godown_id, demand_effective").in("sku_id", ids).eq("month_start", month),
      supabase.from("v_sku_mrp_current").select("sku_id, mrp_ik, mrp_ok").in("sku_id", ids),
    ]);
    if (!current()) return;
    if (stockRes.error || fcRes.error) throw stockRes.error || fcRes.error;
    const stock = {};
    const forecast = {};
    let asOf = "";
    const add = (map, sku, depot, n) => {
      if (!depot) return;
      const m = (map[sku] = map[sku] || {});
      m[depot] = (m[depot] || 0) + (Number.isFinite(Number(n)) ? Number(n) : 0);
    };
    for (const r of stockRes.data || []) {
      add(stock, Number(r.sku_id), state.godowns.get(Number(r.godown_id)), r.qty_units);
      const d = safeText(r.as_of_date, 10);
      if (d > asOf) asOf = d;
    }
    for (const r of fcRes.data || []) add(forecast, Number(r.sku_id), state.godowns.get(Number(r.godown_id)), r.demand_effective);
    state.mrp = {};
    for (const r of mrpRes.data || []) state.mrp[Number(r.sku_id)] = { IK: r.mrp_ik, OK: r.mrp_ok };
    state.metrics = { stock, forecast, month };
    snapshotChip(asOf);
    elMetricsNote.textContent = `${REGION_NOTE} Forecast is the governed monthly forecast for ${month.slice(0, 7)}; MOS = stock ÷ forecast.`;
  } catch {
    if (!current()) return;
    state.metrics = null;
    snapshotChip("");
    elMetricsNote.textContent = REGION_NOTE;
    elMetricsErr.textContent = "Some stock or forecast details could not be loaded. The fill plan itself is not affected.";
  }
  renderMatrix();
}

const numText = (n) => (Number.isInteger(n) ? String(n) : (Math.round(n * 100) / 100).toString());
const rupee = (t) => (t === "—" ? t : `₹${t}`);
const mrpText = (sku, region) => {
  const v = state.mrp?.[sku]?.[region];
  return v === null || v === undefined || !Number.isFinite(Number(v)) ? "—" : String(Number(v));
};

function renderMatrix() {
  const m = state.metrics;
  const grp = (t) => h("th", { scope: "colgroup", colspan: "3", class: "fp-grp", text: t });
  elMetricsHead.replaceChildren(
    h("tr", {}, h("th", { rowspan: "2", scope: "col", text: "SKU" }), h("th", { colspan: "2", scope: "colgroup", class: "fp-grp", text: "MRP" }), grp("Stock"), grp("Forecast / month"), grp("MOS (months)"), h("th", { rowspan: "2", scope: "col", class: "fp-c-incl", text: "Include" })),
    h("tr", {}, ["IK", "OK"].map((d) => h("th", { scope: "col", class: "num", text: d })), [0, 1, 2].flatMap(() => DEPOTS.map((d) => h("th", { scope: "col", class: "num", text: d })))),
  );
  const val = (map, sku, d) => (m && map[sku] && map[sku][d] !== undefined ? map[sku][d] : null);
  const tableRows = [];
  const cardEls = [];
  for (const s of state.skus) {
    const off = state.excluded.has(s.id);
    const stockT = {};
    const fcT = {};
    const mosT = {};
    const mosC = {};
    for (const d of DEPOTS) {
      stockT[d] = m ? numText(val(m.stock, s.id, d) ?? 0) : "—";
      const f = val(m?.forecast || {}, s.id, d);
      fcT[d] = m && f ? numText(f) : "—";
      const c = coverOf(m ? (val(m.stock, s.id, d) ?? 0) : 0, m ? val(m.forecast, s.id, d) : null);
      mosT[d] = m ? fmtMos(c) : "—";
      mosC[d] = c !== null && c < 1 ? "fp-mos-low" : c !== null && c > REVIEW_MOS ? "fp-mos-high" : "";
    }
    const mrpIK = mrpText(s.id, "IK");
    const mrpOK = mrpText(s.id, "OK");
    const mkBox = (cls) => {
      const box = h("input", { type: "checkbox", class: cls, "data-sku": s.id, checked: !off, "aria-label": `Include ${s.label} in the fill` });
      box.checked = !off;
      box.addEventListener("change", () => toggleExclusion(s.id));
      return box;
    };

    /* table row (wide screens) */
    const cell = (label, text, cls) => h("td", { class: "num " + (cls || ""), "data-label": label, text });
    const cells = [cell("MRP IK", mrpIK, "fp-c-mrp"), cell("MRP OK", mrpOK, "fp-c-mrp")];
    for (const d of DEPOTS) cells.push(cell(`Stock ${d}`, stockT[d]));
    for (const d of DEPOTS) cells.push(cell(`Forecast ${d}`, fcT[d]));
    for (const d of DEPOTS) cells.push(cell(`MOS ${d}`, mosT[d], mosC[d]));
    tableRows.push(
      h(
        "tr",
        { class: "fp-m" + (off ? " is-excluded" : ""), "data-metric-sku": s.id },
        h("th", { scope: "row", class: "fp-c-pack" }, s.label, off ? h("span", { class: "fp-badge fp-badge--excl", text: "Excluded" }) : null),
        cells,
        h("td", { class: "fp-c-incl", "data-label": "Include in fill" }, h("label", { class: "fp-incl-label" }, mkBox("fp-incl"), h("span", { class: "fp-incl-text", text: "Include" }))),
      ),
    );

    /* card (narrow screens): title bar, then a small Stock / Forecast / MOS grid by depot */
    const g = (t, cls) => h("span", { class: "fp-mg-h" + (cls ? " " + cls : ""), text: t });
    const gv = (t, cls) => h("span", { class: "fp-mg-v" + (cls ? " " + cls : ""), text: t });
    cardEls.push(
      h(
        "article",
        { class: "fp-card fp-mcard" + (off ? " is-excluded" : ""), "data-metric-card": s.id },
        h(
          "header",
          { class: "fp-card-head" },
          h("span", { class: "fp-card-title" }, s.label, off ? h("span", { class: "fp-badge fp-badge--excl", text: "Excluded" }) : null),
          h("span", { class: "fp-card-sub", text: `MRP ${rupee(mrpIK)} / ${rupee(mrpOK)}` }),
          h("label", { class: "fp-incl-label" }, mkBox("fp-incl-card"), h("span", { class: "fp-incl-text", text: "Include" })),
        ),
        h(
          "div",
          { class: "fp-mgrid" },
          g(""), ...DEPOTS.map((d) => g(d)),
          g("Stock", "fp-mg-row"), ...DEPOTS.map((d) => gv(stockT[d])),
          g("Forecast", "fp-mg-row"), ...DEPOTS.map((d) => gv(fcT[d])),
          g("MOS", "fp-mg-row"), ...DEPOTS.map((d) => gv(mosT[d], mosC[d])),
        ),
      ),
    );
  }
  elMetricsBody.replaceChildren(...(tableRows.length ? tableRows : [h("tr", {}, h("td", { colspan: "13", class: "fp-sku-empty", text: state.productId ? "No active pack sizes." : "" }))]));
  elMetricsCards.replaceChildren(...cardEls);
  const n = state.excluded.size;
  elExclCount.textContent = n ? `${n} left out` : "";
  elExclClear.hidden = n === 0;
  updatePrefsLine();
}

function toggleExclusion(skuId) {
  elExclMsg.textContent = "";
  if (state.busy) return;
  if (state.excluded.has(skuId)) state.excluded.delete(skuId);
  else {
    const s = state.skus.find((x) => x.id === skuId);
    if (urgentOf(skuId).length) {
      elExclMsg.textContent = `${s ? s.label : "This pack size"} has an urgent order. Remove or change the urgent order before excluding it.`;
      renderMatrix();
      return;
    }
    if (state.excluded.size >= LIMITS.exclusions) {
      elExclMsg.textContent = `At most ${LIMITS.exclusions} pack sizes can be excluded.`;
      renderMatrix();
      return;
    }
    state.excluded.add(skuId);
  }
  renderMatrix();
  renderUrgent();
  markStale();
  [...document.querySelectorAll(`#fp-metrics-drawer input[data-sku="${skuId}"]`)].find((b) => b.offsetParent)?.focus(); // the visible one (table or card)
}

elExclClear.addEventListener("click", (e) => {
  e.preventDefault(); // inside the drawer summary: do not toggle it
  e.stopPropagation();
  state.excluded.clear();
  elExclMsg.textContent = "";
  renderMatrix();
  renderUrgent();
  markStale();
});

/* ───────────── urgent orders: SKU × region table ───────────── */

const urgentKey = (sku, region) => `${sku}:${region}`;
const cleanUnits = (v) => String(v ?? "").trim();
/** Urgent entries (any non-blank) for one pack size. */
const urgentOf = (skuId) => Object.keys(REGIONS).filter((r) => cleanUnits(state.urgentQty[urgentKey(skuId, r)]) !== "");
let lastUrgentRefs = [];
const urgentLinesIn = () => {
  lastUrgentRefs = [];
  const lines = [];
  for (const s of state.skus)
    for (const region of Object.keys(REGIONS)) {
      const units = cleanUnits(state.urgentQty[urgentKey(s.id, region)]);
      if (units === "") continue;
      lines.push({ skuId: s.id, region, units, name: `${s.label} ${region}` });
      lastUrgentRefs.push(urgentKey(s.id, region));
    }
  return lines;
};

function updatePrefsLine() {
  const parts = [];
  const ex = state.skus.filter((k) => state.excluded.has(k.id)).map((k) => k.label);
  if (ex.length) parts.push(`Excluded: ${ex.join(", ")}`);
  const urg = [];
  for (const s of state.skus)
    for (const region of Object.keys(REGIONS)) {
      const t = cleanUnits(state.urgentQty[urgentKey(s.id, region)]);
      if (/^[1-9][0-9]*$/.test(t)) urg.push(`${s.label} → ${region} × ${t}`);
    }
  if (urg.length) parts.push(`Urgent: ${urg.join(", ")}`);
  elPrefsLine.hidden = parts.length === 0;
  elPrefsLine.textContent = parts.join(" · ");
  elUrgentCount.textContent = urg.length ? `${urg.length} order${urg.length === 1 ? "" : "s"}` : "";
}

function renderUrgent() {
  const rows = state.skus.map((s) => {
    const off = state.excluded.has(s.id);
    const inp = (region) => {
      const el = h("input", {
        type: "text",
        class: "fp-urg",
        inputmode: "numeric",
        autocomplete: "off",
        placeholder: "0",
        "data-sku": s.id,
        "data-region": region,
        "aria-label": `${s.label} urgent packs, ${region}`,
        value: state.urgentQty[urgentKey(s.id, region)] || "",
        disabled: off,
      });
      el.value = state.urgentQty[urgentKey(s.id, region)] || "";
      el.disabled = off;
      el.addEventListener("input", () => {
        state.urgentQty[urgentKey(s.id, region)] = el.value;
        el.removeAttribute("aria-invalid");
        elUrgentMsg.textContent = "";
        elExclMsg.textContent = "";
        updatePrefsLine();
        markStale();
      });
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          elRun.click();
        }
      });
      return h("td", { class: "num", "data-label": `${region} (Nos)` }, el);
    };
    return h("tr", { class: off ? "is-excluded" : "" }, h("th", { scope: "row", class: "fp-c-pack" }, s.label, off ? h("span", { class: "fp-badge fp-badge--excl", text: "Excluded" }) : null), inp("IK"), inp("OK"));
  });
  elUrgentBody.replaceChildren(...rows);
  updatePrefsLine();
}

/* ───────────── stale handling ───────────── */

function markStale() {
  const r = state.result;
  if (!r || r.stale) return;
  r.stale = true;
  elResult.classList.add("is-stale");
  elStale.hidden = false;
  elCopyPlan.disabled = true;
  elWorkCopy.disabled = true;
}

elBulk.addEventListener("input", () => {
  elBulkErr.textContent = "";
  elBulk.removeAttribute("aria-invalid");
  markStale();
});
elBulk.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    if (!elRun.disabled) elRun.click();
  }
});
elProd.addEventListener("change", () => {
  onProductChange();
});
elReset.addEventListener("click", () => {
  if (state.busy) return;
  resetOptions();
});

/* ───────────── calculate ───────────── */

function withTimeout(builder, ms) {
  const ctl = new AbortController();
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      ctl.abort();
      const e = new Error("timed out");
      e.fillPlannerTimeout = true;
      reject(e);
    }, ms);
  });
  const call = Promise.resolve(builder.abortSignal ? builder.abortSignal(ctl.signal) : builder);
  return Promise.race([call, timeout]).finally(() => clearTimeout(timer));
}

function focusFirstInvalid(errors) {
  const first = errors[0];
  if (!first) return;
  if (first.field === "bulk") elBulk.focus();
  else if (first.field === "product") elProd._sasvSearch?.input?.focus?.();
  else if (first.field === "urgent" && first.line !== undefined) {
    const [sku, region] = String(lastUrgentRefs[first.line] || "").split(":");
    elUrgentBody.querySelector(`[data-sku="${sku}"][data-region="${region}"]`)?.focus();
  }
}

function showValidation(errors) {
  if (errors.some((e) => e.field === "urgent")) elUrgentDrawer.open = true;
  elMsg.textContent = "";
  elBulkErr.textContent = "";
  elUrgentMsg.textContent = "";
  elUrgentBody.querySelectorAll(".fp-urg").forEach((n) => n.removeAttribute("aria-invalid"));
  const general = [];
  const urgentMsgs = [];
  for (const e of errors) {
    if (e.field === "bulk") {
      elBulkErr.textContent = e.message;
      elBulk.setAttribute("aria-invalid", "true");
    } else if (e.field === "urgent") {
      urgentMsgs.push(e.message);
      if (e.line !== undefined) {
        const [sku, region] = String(lastUrgentRefs[e.line] || "").split(":");
        elUrgentBody.querySelector(`[data-sku="${sku}"][data-region="${region}"]`)?.setAttribute("aria-invalid", "true");
      }
    } else general.push(e.message);
  }
  elUrgentMsg.textContent = urgentMsgs.join(" ");
  if (general.length) elMsg.textContent = general.join(" ");
  focusFirstInvalid(errors);
}

elRun.addEventListener("click", calculate);

async function calculate() {
  if (state.busy || state.access !== "ok") return; // duplicate clicks / Enter are ignored
  if (!state.productId) {
    elMsg.textContent = "Choose a product.";
    return;
  }
  const built = buildRequest({
    productId: state.productId,
    bulk: elBulk.value,
    urgentLines: urgentLinesIn(),
    excluded: [...state.excluded],
  });
  if (!built.ok) {
    showValidation(built.errors);
    return;
  }
  showValidation([]);
  elMetricsDrawer.open = false; // the matrix has done its job; the plan takes over

  // New calculation: the previous plan no longer represents the inputs.
  clearResult();
  const token = { seq: ++state.seq, epoch: state.epoch, productId: state.productId };
  state.active = token;
  setBusy(true); // mask is shown BEFORE any asynchronous work starts
  const request = built.request;
  try {
    await nextPaint();
    const { data, error } = await withTimeout(supabase.rpc("calc_fill_plan", request), CALC_TIMEOUT_MS);
    if (isStale(token)) return; // product/user/inputs changed while waiting; discard silently
    if (error) throw error;
    const plan = buildPlan(data, Number(token.productId));
    renderResult(plan, request);
  } catch (err) {
    if (isStale(token)) return;
    await handleFailure(err);
  } finally {
    if (state.active === token) {
      state.active = null;
      setBusy(false);
      afterCalc();
    }
  }
}

const isStale = (token) =>
  state.active !== token || token.epoch !== state.epoch || token.productId !== state.productId;

function afterCalc() {
  if (state.result) {
    elPlanHeading.focus();
  } else if (state.access === "ok" && elMsg.textContent) {
    elMsg.setAttribute("tabindex", "-1");
    elMsg.focus();
  }
}

async function handleFailure(err) {
  clearResult(); // a failure must never look like an empty or successful plan
  if (err instanceof PlanShapeError) {
    elMsg.textContent = `The planner returned a response that could not be used. ${err.message} Nothing was calculated.`;
    return;
  }
  const c = classifyRpcError(err);
  if (c.kind === "denied") {
    clearAll();
    // Re-verify through the canonical check, then show the normal denied state.
    const ok = await checkAccess({ silent: true });
    if (ok) {
      elMsg.textContent = c.message;
      if (state.access === "ok") elMain.hidden = false;
    }
    return;
  }
  if (c.kind === "session") {
    clearAll();
    showAccess("expired", c.message);
    return;
  }
  elMsg.textContent = c.message; // invalid input is shown safely and the form stays editable
}

/* ───────────── render result ───────────── */

function renderResult(plan, request) {
  const text = planText(plan, request);
  const sections = workingsSections(plan, request);
  state.result = { plan, request, text, workings: sections, workingsText: workingsText(sections, plan), stale: false };
  const u = plan.uomBase;
  const t = plan.totals;
  const c = compactPlan(plan);

  elStatus.textContent = label(STATUS_LABEL, plan.status);
  elStatus.dataset.status = plan.status;
  elStale.hidden = true;
  elResult.classList.remove("is-stale");
  elPlanHeading.textContent = `Fill plan — ${plan.item}`;

  /* bulk chips: available / (urgent, automatic) / utilised / residual */
  const hasResidual = compareDecimal(t.residual_bulk, "0") > 0;
  const chip = (k, v, cls, tip) =>
    h("div", { class: "fp-chip" + (cls ? " " + cls : ""), title: tip || null }, h("dt", { text: k }), " ", h("dd", {}, `${v} `, h("span", { class: "fp-unit", text: u })));
  elRecon.replaceChildren(
    chip("Available bulk", t.available_bulk),
    ...(c.hasUrgent ? [chip("Urgent", t.urgent_bulk), chip("Automatic", t.auto_bulk)] : []),
    chip("Utilised", t.used_bulk, "is-key"),
    chip("Residual", t.residual_bulk, hasResidual ? "is-warn" : "", hasResidual ? label(RESIDUAL_LABEL, plan.residualReason) : ""),
  );

  /* notes: only decision-affecting review notes stay on the page */
  const groups = classifyWarnings(plan);
  const noteEl = (g) =>
    h("div", { class: `fp-note-group fp-note--${g.severity}` }, h("strong", { text: g.title }), h("ul", {}, g.items.map((i) => h("li", { text: i }))));
  elNotes.replaceChildren(...groups.filter(isDecisionNote).map(noteEl));

  /* fill plan table: IK, OK, total packs (+ urgent/auto only when urgent orders exist) and bulk */
  const num = (txt, cls) => ({ txt, cls: "num " + (cls || "") + (txt === "0" ? " is-nil" : "") });
  const heads = [["Pack", ""], ["IK", "num"], ["OK", "num"], ["Total packs", "num"]];
  if (c.hasUrgent) heads.push(["Urgent", "num"], ["automatic", "num fp-col-opt"]);
  heads.push([`Bulk (${u})`, "num fp-c-bulk"]);
  elHead.replaceChildren(h("tr", {}, heads.map(([n, k]) => h("th", { scope: "col", class: k, text: n }))));
  const cell = (n) => (n === null ? "—" : String(n));
  const cardEls = [];
  const rowsOut = c.lines.map((l) => {
    const cells = [num(cell(l.ik)), num(cell(l.ok)), num(String(l.total), "fp-c-total")];
    if (c.hasUrgent) cells.push(num(String(l.urgent)), num(String(l.auto), "fp-col-opt"));
    const tds = cells.map((x, i) => h("td", { class: x.cls, "data-label": heads[i + 1][0], text: x.txt }));
    tds.push(h("td", { class: "num fp-c-bulk", "data-label": heads[heads.length - 1][0], text: l.base }));
    const reviewBadge = () => (l.review && !l.excluded ? h("span", { class: "fp-review", title: "Projected stock above 12 months — review", text: " ⚠ review" }) : null);
    const exclBadge = () => (l.excluded ? h("span", { class: "fp-badge fp-badge--excl", text: "Excluded" }) : null);

    /* card (narrow screens): title bar with the pack total, then labelled quantities and the bulk */
    const stat = (k, v) => h("span", { class: "fp-ps" }, h("span", { class: "fp-ps-k", text: k }), h("span", { class: "fp-ps-v", text: v }));
    cardEls.push(
      h(
        "article",
        { class: ["fp-card", "fp-pcard", l.excluded ? "is-excluded" : "", l.review && !l.excluded ? "is-review" : ""].join(" ").trim(), "data-card-sku": l.sku_id },
        h("header", { class: "fp-card-head" }, h("span", { class: "fp-card-title" }, l.label, exclBadge(), reviewBadge()), h("span", { class: "fp-card-total" }, h("span", { class: "fp-ps-k", text: "Total packs" }), " ", h("b", { text: String(l.total) }))),
        h(
          "div",
          { class: "fp-pgrid" },
          stat("IK", cell(l.ik)), stat("OK", cell(l.ok)),
          ...(c.hasUrgent ? [stat("Urgent", String(l.urgent)), stat("Automatic", String(l.auto))] : []),
          stat(`Bulk (${u})`, l.base),
        ),
      ),
    );
    return h(
      "tr",
      { class: ["fp-r", l.excluded ? "is-excluded" : "", l.total === 0 ? "is-zero" : "", l.review && !l.excluded ? "is-review" : ""].join(" ").trim(), "data-row-sku": l.sku_id },
      h("th", { scope: "row", class: "fp-c-pack" }, l.label, exclBadge(), reviewBadge()),
      tds,
    );
  });
  elBody.replaceChildren(...rowsOut);
  cardEls.push(h("article", { class: "fp-card fp-pcard fp-pcard--total" }, h("header", { class: "fp-card-head" }, h("span", { class: "fp-card-title", text: "Total" }), h("span", { class: "fp-card-total" }, h("span", { class: "fp-ps-k", text: `Bulk (${u})` }), " ", h("b", { text: c.totals.base })))));
  elPlanCards.replaceChildren(...cardEls);
  /* Total row: only the bulk is totalled. Packs of different sizes are never added together. */
  const blanks = heads.slice(1, -1).map(([n, k]) => h("td", { class: k, "data-label": n }));
  elFoot.replaceChildren(h("tr", { class: "fp-sub" }, h("th", { scope: "row", text: "Total" }), blanks, h("td", { class: "num fp-c-bulk", "data-label": heads[heads.length - 1][0], text: c.totals.base })));

  /* detail drawer: stock, demand and cover by region */
  const dcols = ["Pack", "Region", "Stock", "Forecast / mo", "12-mo avg", "Demand used", "MOS now", "Urgent", "Auto", "MOS after", "Status"];
  elDetailHead.replaceChildren(h("tr", {}, dcols.map((n, i) => h("th", { scope: "col", class: i >= 2 && i <= 9 ? "num" : "", text: n }))));
  const qty = (n) => (Number.isInteger(n) ? String(n) : (Math.round(n * 100) / 100).toFixed(2)); // display only
  const drows = [];
  const dcards = [];
  for (const s of plan.skus) {
    for (const r of s.rows) {
      const review = r.post_mos !== null && r.post_mos > REVIEW_MOS;
      const cs = (k, v, cls) => h("span", { class: "fp-cs" }, h("span", { class: "fp-ps-k", text: k }), h("span", { class: "fp-ps-v" + (cls ? " " + cls : ""), text: v }));
      dcards.push(
        h(
          "article",
          { class: ["fp-card", "fp-dcard", r.excluded ? "is-excluded" : "", review ? "is-review" : ""].join(" ").trim() },
          h("header", { class: "fp-card-head" }, h("span", { class: "fp-card-title" }, r.label, " ", h("span", { class: "fp-region", "data-region": r.region_code, text: r.region_code })), h("span", { class: "fp-status-pill" + (r.excluded ? " is-excl" : r.urgent > 0 || r.auto > 0 ? " is-filled" : ""), text: rowStatus(r) })),
          h(
            "div",
            { class: "fp-cgrid" },
            cs("Stock", String(r.stock)), cs("Forecast / mo", r.forecast_missing ? "—" : qty(r.effective)), cs("12-mo avg", qty(r.avg12)), cs("Demand used", qty(r.demand)),
            cs("MOS now", fmtMos(r.pre_mos)), cs("Urgent", String(r.urgent)), cs("Auto", String(r.auto)), cs("MOS after", fmtMos(r.post_mos) + (review ? " ⚠" : ""), review ? "fp-review" : ""),
          ),
        ),
      );
      drows.push(
        h(
          "tr",
          { class: ["fp-r", r.excluded ? "is-excluded" : "", review ? "is-review" : ""].join(" ").trim() },
          h("td", { class: "fp-c-pack", text: r.label }),
          h("td", {}, h("span", { class: "fp-region", "data-region": r.region_code, text: r.region_code })),
          h("td", { class: "num", text: String(r.stock) }),
          h("td", { class: "num", text: r.forecast_missing ? "—" : qty(r.effective) }),
          h("td", { class: "num", text: qty(r.avg12) }),
          h("td", { class: "num", text: qty(r.demand) }),
          h("td", { class: "num", text: fmtMos(r.pre_mos) }),
          h("td", { class: "num", text: String(r.urgent) }),
          h("td", { class: "num", text: String(r.auto) }),
          h("td", { class: "num" + (review ? " fp-review" : ""), text: fmtMos(r.post_mos) + (review ? " ⚠" : "") }),
          h("td", {}, h("span", { class: "fp-status-pill" + (r.excluded ? " is-excl" : r.urgent > 0 || r.auto > 0 ? " is-filled" : ""), text: rowStatus(r) })),
        ),
      );
    }
  }
  elDetailBody.replaceChildren(...drows);
  elDetailCards.replaceChildren(...dcards);
  $("fp-detail-sub").textContent = plan.targetMos === null ? "by pack size and region" : `by pack size and region · target cover ${fmtMos(plan.targetMos)} months`;

  /* workings: one block per section; "name = expression = value" lines are split for reading, the copied text is identical */
  const eqLine = (l) => {
    const parts = l.split(" = ");
    if (parts.length < 2) return h("li", { class: "fp-note-line", "data-line": l, text: l });
    return h("li", { class: "fp-eq", "data-line": l }, h("span", { class: "fp-eq-name", text: parts[0] }), h("span", { class: "fp-eq-expr", text: parts.slice(1, -1).join(" = ") }), h("span", { class: "fp-eq-val", text: parts[parts.length - 1] }));
  };
  elWorkBody.replaceChildren(
    ...state.result.workings.map((s) =>
      h("section", { class: "fp-work-sec", "data-sec": s.id }, h("h3", { text: s.title }), h("ul", {}, s.lines.map(eqLine))),
    ),
  );

  elResult.hidden = false;
  elWorkWrap.hidden = false;
  elCopyPlan.disabled = false;
  elWorkCopy.disabled = false;
}

/* ───────────── copy ───────────── */

function toast(message, kind = "ok") {
  const t = h("div", { class: `fp-toast fp-toast--${kind}`, text: message });
  while (elToasts.children.length >= 3) elToasts.firstElementChild.remove();
  elToasts.append(t);
  setTimeout(() => t.remove(), kind === "ok" ? 3000 : 6000);
}

async function copyText(text, doneMessage) {
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
    else {
      const ta = h("textarea", { "aria-hidden": "true", class: "sr-only" });
      ta.value = text;
      document.body.append(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      if (!ok) throw new Error("copy blocked");
    }
    toast(doneMessage, "ok");
  } catch {
    toast("Copy failed. Select the text and copy it manually.", "error");
  }
}
elCopyPlan.addEventListener("click", () => {
  if (state.result && !state.result.stale) copyText(state.result.text, "Fill plan copied.");
});
elWorkCopy.addEventListener("click", () => {
  if (state.result && !state.result.stale) copyText(state.result.workingsText, "Calculation workings copied.");
});

/* ───────────── session, access and lifecycle events ───────────── */

elAccessRetry.addEventListener("click", async () => {
  if (await checkAccess()) await loadProducts();
});
$("fp-access-home").addEventListener("click", () => Platform.goHome());

supabase.auth.onAuthStateChange?.((event, session) => {
  if (event === "SIGNED_OUT") {
    clearAll();
    state.userId = null;
    state.productId = "";
    state.products = new Map();
    elProd.replaceChildren(h("option", { value: "" }));
    if (elProd._sasvSearch) syncSearchableSelect(elProd);
    elBulk.value = "";
    showAccess("nosession", "You have signed out.");
    Platform.goHome();
  } else if (event === "SIGNED_IN" && session?.user?.id && state.userId && session.user.id !== state.userId) {
    // A different user must never see the previous user's inputs or plan.
    clearAll();
    elBulk.value = "";
    checkAccess().then((ok) => ok && loadProducts());
  }
});

async function revalidate() {
  if (document.visibilityState !== "visible") return;
  if (state.busy || Date.now() - state.lastAccessCheck < ACCESS_RECHECK_MS) return;
  if (state.access === "checking") return;
  const before = state.access;
  const ok = await checkAccess({ silent: true });
  if (ok && before !== "ok") await loadProducts();
}
document.addEventListener("visibilitychange", revalidate);
window.addEventListener("focus", revalidate);

/* ───────────── boot ───────────── */
(async function init() {
  setBusy(false);
  elRun.disabled = true;
  clearResult();
  if (await checkAccess()) await loadProducts();
})();
