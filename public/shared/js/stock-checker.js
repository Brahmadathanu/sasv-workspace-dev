/***************************************************************************
 * stock-checker.js — SASV Stock Checker (Primary + Quick + Drawers)
 * Drop-in, refactored & robust (Electron + PWA)
 ***************************************************************************/
import { supabase } from "./supabaseClient.js";
import { mountModuleHome } from "./sasv-module-chrome.js";
import { installHomeNavigation } from "./sasv-home-nav.js";

// ─────────────────────────── Config (adjust paths if needed) ───────────────────────────
const PDF_LOAD_MODE = "auto"; // "auto" | "umd" | "esm"
const PDF_UMD_PATHS = {
  jsPDF: "/libs/jspdf.umd.min.js",
  autoTable: "/libs/jspdf.plugin.autotable.min.js",
};
// ESM fallback (previously referenced but never defined, which turned any UMD miss into a ReferenceError).
const PDF_ESM_PATHS = {
  jsPDF: "https://cdn.jsdelivr.net/npm/jspdf@2.5.1/+esm",
  autoTable: "https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.3/+esm",
};

/* global __sc_isDragging: true, __sc_ignoreNextClick: true, __sc_mouseDown: true,
   elTotalValue: true, elToggleValue: true, elValueModal: true, elValueModalClose: true, elValueBody: true,
   elValueSnapshot: true, elRowModal: true, elRowModalClose: true, __pdfExporting: true */

/* exported elRowHeader, elRowClassif, elRowQty, elRowValue, elRowFooter, elRowModal, elRowModalClose */
/* exported elTotalValue, elToggleValue, elValueModal, elValueModalClose, elValueBody, elValueSnapshot */

let elRowHeader, elRowClassif, elRowQty, elRowValue, elRowFooter;
/* eslint no-unused-vars: ["error", { "varsIgnorePattern": "^(elRowHeader|elRowClassif|elRowQty|elRowValue|elRowFooter|elTotalValue|elToggleValue|elValueModal|elValueModalClose|elValueBody|elValueSnapshot)$" }] */
// Module-scope runtime flags used across event handlers. Declared here to
// avoid ReferenceErrors when listeners run before other initialization.
// Ensure these runtime flags exist on `window` so other modules / listeners
// referencing them don't throw ReferenceError. Use `??` to avoid clobbering
// any prior value set by other scripts.
window.__sc_mouseDown = window.__sc_mouseDown ?? false;
window.__sc_isDragging = window.__sc_isDragging ?? false;
window.__sc_ignoreNextClick = window.__sc_ignoreNextClick ?? false;
window.__sc_toastTimeout = window.__sc_toastTimeout ?? null;
window.__pdfExporting = window.__pdfExporting ?? false;

/* eslint no-empty: "off" */

function $(id) {
  return document.getElementById(id);
}
function setMsg(msg) {
  const el = $("sc-msg");
  if (!el) return;
  // If message is empty, hide the overlay so it doesn't block clicks
  // on table rows (the overlay is absolutely positioned over the table).
  if (!msg) {
    el.textContent = "";
    try {
      el.style.display = "none";
      el.style.pointerEvents = "none";
    } catch {
      /* ignore */
    }
  } else {
    el.textContent = msg;
    try {
      el.style.display = "block";
      el.style.pointerEvents = "auto";
    } catch {
      /* ignore */
    }
  }
}
function fmtInt(n) {
  return (n ?? 0).toLocaleString("en-IN");
}
// traded rows carry no manufacturing demand/cover: show "—", never an artificial 0
const isTradedRow = (r) => !!r && r.is_traded_product === true;
const isInactiveSkuRow = (r) => !!r && r.sku_is_active === false;
function originTagsHtml(r) {
  let h = "";
  if (isTradedRow(r)) h += '<span class="sc-tag sc-tag-traded" title="Traded product (bought-in goods)">Traded</span>';
  if (isInactiveSkuRow(r)) h += '<span class="sc-tag sc-tag-inactive" title="SKU is not commercially active; stock is held">Inactive SKU</span>';
  return h;
}
const dmdInt = (r, v) => (isTradedRow(r) && v == null ? "—" : fmtInt(v));
const mosDash = (r, v) => (isTradedRow(r) && v == null ? "—" : fmt3(v));
function fmt3(n) {
  return n == null ? "" : Number(n).toFixed(3);
}
function fmtINR(n, decimals = 2) {
  if (n == null || n === "" || isNaN(Number(n))) return "—";
  return (
    "₹ " +
    Number(n).toLocaleString("en-IN", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    })
  );
}
function fmtRate(n) {
  if (n == null || n === "" || isNaN(Number(n))) return "—";
  return (
    "₹ " +
    Number(n).toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}
function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}
// Simple debounce helper
function debounce(fn, wait = 100) {
  let t = null;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn.apply(this, args), wait);
  };
}
// Returns true when any filter is active
function filtersAreActive() {
  try {
    if (selectedProductId) return true;
    if (state.pack_size) return true;
    if (state.uom) return true;
    if (state.quick?.mosLt3 || state.quick?.raso || state.quick?.samples)
      return true;
    if (state.category_id) return true;
    if (state.sub_category_id && state.sub_category_id.length) return true;
    if (state.product_group_id && state.product_group_id.length) return true;
    if (state.sub_group_id && state.sub_group_id.length) return true;
    if (state.ex) {
      if ((state.ex.cats || []).length) return true;
      if ((state.ex.subcats || []).length) return true;
      if ((state.ex.pgroups || []).length) return true;
      if ((state.ex.sgroups || []).length) return true;
    }
    if (state.mos) {
      for (const k of ["ik", "kkd", "ok", "ov"]) {
        if (state.mos[k]?.en) return true;
      }
    }
  } catch (err) {
    void err;
  }
  return false;
}

function updateFiltersButtonState() {
  try {
    const btn = document.getElementById("sc-filters-btn");
    if (!btn) return;
    const active = filtersAreActive();

    // Do not mark the drawer toggles as active for simple text-entry
    // filters: Item (`selectedProductId`) and Pack Size (`state.pack_size`).
    // These are quick inline filters and shouldn't trigger the drawer
    // UI to appear as "filters active".
    const itemOrPackActive = !!(
      (selectedProductId && String(selectedProductId).trim()) ||
      (state.pack_size && String(state.pack_size).trim())
    );

    const activeForDrawerButtons = active && !itemOrPackActive;

    // Primary filters button: reflect only non-item/pack filters so the
    // drawer state isn't misleading when user types in Item/Pack Size.
    btn.classList.toggle("filters-active", activeForDrawerButtons);
    btn.setAttribute("aria-pressed", String(activeForDrawerButtons));

    // But keep the Reset button enabled whenever any filter is active
    // (including Item/Pack Size) so behaviour of Reset remains intuitive.
    try {
      const reset = document.getElementById("sc-clear");
      if (reset) reset.disabled = !active;
    } catch (err) {
      void err;
    }

    // Also update the explode options button so it highlights when either
    // non-item/pack filters are active OR any explode option is enabled.
    try {
      const exBtn = document.getElementById("explode-details-btn");
      if (exBtn) {
        const es = [
          document.getElementById("explode-stock"),
          document.getElementById("explode-demand"),
          document.getElementById("explode-mos"),
          document.getElementById("toggle-value"),
        ];
        const anyExplode = es.some(
          (e) => !!(e && e.type === "checkbox" && e.checked),
        );
        exBtn.classList.toggle(
          "filters-active",
          activeForDrawerButtons || anyExplode,
        );
      }
    } catch (err) {
      void err;
    }
  } catch {
    void 0;
  }
}

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
function csvEscape(v) {
  if (v == null) return "";
  const s = String(v);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

// Build filters payload for RPC `stock_checker_query` from current UI state
function buildStockCheckerFiltersPayload() {
  const payload = {};
  payload.product_id = selectedProductId || null;
  // origin filter: absent = all; 'exclude' = manufactured only; 'only' = traded only (server contract, not boolean)
  if (state.origin === "traded") payload.traded = "only";
  else if (state.origin === "manufactured") payload.traded = "exclude";
  payload.pack_size =
    state.pack_size && state.pack_size !== "" ? state.pack_size : null;
  payload.uom = state.uom && state.uom !== "" ? state.uom : null;
  payload.quick = {
    mosLt3: !!(state.quick && state.quick.mosLt3),
    raso: !!(state.quick && state.quick.raso),
    capsTabs: !!(state.quick && state.quick.capsTabs),
    samples: !!(state.quick && state.quick.samples),
  };

  payload.category_id =
    state.category_id && state.category_id !== "" ? state.category_id : null;
  payload.sub_category_id = Array.isArray(state.sub_category_id)
    ? state.sub_category_id
    : state.sub_category_id && state.sub_category_id !== ""
      ? state.sub_category_id
      : null;
  payload.product_group_id = Array.isArray(state.product_group_id)
    ? state.product_group_id
    : state.product_group_id && state.product_group_id !== ""
      ? state.product_group_id
      : null;
  payload.sub_group_id = Array.isArray(state.sub_group_id)
    ? state.sub_group_id
    : state.sub_group_id && state.sub_group_id !== ""
      ? state.sub_group_id
      : null;

  payload.ex = {
    cats: Array.isArray(state.ex?.cats) ? state.ex.cats : [],
    subcats: Array.isArray(state.ex?.subcats) ? state.ex.subcats : [],
    pgroups: Array.isArray(state.ex?.pgroups) ? state.ex.pgroups : [],
    sgroups: Array.isArray(state.ex?.sgroups) ? state.ex.sgroups : [],
  };

  // MOS rules: keep same shape as state (en/op/v1/v2/notNull)
  payload.mos = { ik: null, kkd: null, ok: null, ov: null };
  for (const k of ["ik", "kkd", "ok", "ov"]) {
    const r = state.mos?.[k] || {
      en: false,
      op: "gt",
      v1: "",
      v2: "",
      notNull: false,
    };
    payload.mos[k] = {
      en: !!r.en,
      op: r.op || "gt",
      v1: r.v1 !== undefined && r.v1 !== "" ? r.v1 : null,
      v2: r.v2 !== undefined && r.v2 !== "" ? r.v2 : null,
      notNull: !!r.notNull,
    };
  }

  return payload;
}

// --- Preset management for quick chips that map to advanced exclusions ---
// Tracks ids added by presets so we can safely remove only those later.
const __presetManaged = {
  capsTabs: new Set(),
};

function unionIds(existing, incoming) {
  const s = new Set((existing || []).map((x) => String(x)));
  (incoming || []).forEach((id) => s.add(String(id)));
  return Array.from(s);
}

function subtractIds(existing, removable) {
  const rem = new Set((removable || []).map((x) => String(x)));
  return (existing || []).filter((id) => !rem.has(String(id)));
}

async function computeCapsTabsExcludedIds() {
  // Returns array of ids (strings) that should be excluded to implement
  // the Caps/Tabs preset (i.e. all product groups except the allowed names).
  const allowed = new Set(["capsule / tablet", "mathirai / vatakam"]);

  // Prefer to derive ids from existing advanced exclusion select if present
  const sel = document.getElementById("ex-pgroup");
  if (sel && sel.options && sel.options.length) {
    const excluded = new Set();
    for (const opt of Array.from(sel.options)) {
      if (!opt || opt.value === "") continue;
      let ids = [];
      try {
        ids = JSON.parse(opt.dataset.ids || "[]");
      } catch {
        ids = [opt.value];
      }
      const label = String(opt.textContent || opt.value || "")
        .trim()
        .toLowerCase();
      if (allowed.has(label)) {
        // keep allowed ids — do nothing
      } else {
        ids.forEach((id) => excluded.add(String(id)));
      }
    }
    return Array.from(excluded);
  }

  // Fallback: query product_groups from server
  try {
    const { data, error } = await supabase
      .from("product_groups")
      .select("id, group_name")
      .order("group_name");
    if (error || !Array.isArray(data)) return [];
    const out = [];
    for (const r of data) {
      try {
        const nm = String(r.group_name ?? "")
          .trim()
          .toLowerCase();
        if (!allowed.has(nm)) out.push(String(r.id));
      } catch {
        void 0;
      }
    }
    return out;
  } catch {
    return [];
  }
}

function syncExPgroupUI() {
  try {
    const sel = document.getElementById("ex-pgroup");
    if (!sel) return;
    const list = document.getElementById("ex-pgroup-list");
    const btn = document.querySelector(
      '.multi-btn[data-target="ex-pgroup-list"]',
    );

    const selSet = new Set(
      (state.ex && state.ex.pgroups ? state.ex.pgroups : []).map(String),
    );
    // update hidden <select> options selection and select._selectedIds
    Array.from(sel.options || []).forEach((opt) => {
      try {
        const ids = JSON.parse(opt.dataset.ids || "[]");
        opt.selected = (ids || []).some((id) => selSet.has(String(id)));
      } catch {
        opt.selected = selSet.has(String(opt.value));
      }
    });
    try {
      sel._selectedIds = new Set(Array.from(selSet));
    } catch {
      /* ignore */
    }

    // update visible checkbox list if present — options and items share order
    if (list) {
      const checks = Array.from(
        list.querySelectorAll('input[type="checkbox"]'),
      );
      const opts = Array.from(sel.options || []).filter((o) => o.value !== "");
      for (let i = 0; i < opts.length; i++) {
        const opt = opts[i];
        const cb = checks[i];
        if (!cb) continue;
        cb.checked = opt.selected;
      }
    }

    if (btn && typeof btn._updateText === "function") {
      try {
        btn._updateText();
      } catch {
        void 0;
      }
    }
  } catch {
    /* defensive no-op */
  }
}

async function applyCapsTabsPreset(enable) {
  try {
    if (enable) {
      const excludedIds = await computeCapsTabsExcludedIds();
      // remember what we added so we can remove them later
      __presetManaged.capsTabs = new Set((excludedIds || []).map(String));
      state.ex = state.ex || {
        cats: [],
        subcats: [],
        pgroups: [],
        sgroups: [],
      };
      state.ex.pgroups = unionIds(state.ex.pgroups || [], excludedIds || []);
      // sync UI
      syncExPgroupUI();
    } else {
      const toRemove = Array.from(__presetManaged.capsTabs || []);
      state.ex = state.ex || {
        cats: [],
        subcats: [],
        pgroups: [],
        sgroups: [],
      };
      state.ex.pgroups = subtractIds(state.ex.pgroups || [], toRemove || []);
      __presetManaged.capsTabs = new Set();
      syncExPgroupUI();
    }
  } catch (err) {
    console.error("applyCapsTabsPreset failed", err);
    throw err;
  }
}

// ────────────── jsPDF / autoTable loader & guards ──────────────
function ensurePdfReady(quiet = false) {
  const hasJsPDF = !!(window.jspdf && window.jspdf.jsPDF);
  const hasAutoV2 = !!(window.jspdf && window.jspdf.autoTable);
  const hasAutoV3 = !!window.jspdf?.jsPDF?.API?.autoTable;
  const ok = hasJsPDF && (hasAutoV2 || hasAutoV3);
  if (!ok && !quiet) setMsg("PDF engine not loaded yet. Please try again in a second.");
  return ok;
}
function runAutoTable(doc, opts) {
  if (typeof doc.autoTable === "function") {
    doc.autoTable(opts); // v3 style on doc
  } else if (typeof window.jspdf?.autoTable === "function") {
    window.jspdf.autoTable(doc, opts); // v2 UMD style
  } else {
    throw new Error("autoTable plugin not found");
  }
}
let __pdfLoading = null;
async function loadScriptUMD(src) {
  await new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.defer = true;
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error("Failed to load script: " + src));
    document.head.appendChild(s);
  });
}
/**
 * Load jsPDF + autoTable on demand (export actions only). Never throws: resolves true when ready, false otherwise.
 * A failed attempt clears its cached promise so the next export click retries from scratch.
 */
async function loadPdfEngine() {
  if (ensurePdfReady(true)) return true;
  if (!__pdfLoading) {
    __pdfLoading = (async () => {
      try {
        if (PDF_LOAD_MODE === "umd" || PDF_LOAD_MODE === "auto") {
          try {
            await loadScriptUMD(PDF_UMD_PATHS.jsPDF);
            await loadScriptUMD(PDF_UMD_PATHS.autoTable);
          } catch (err) {
            console.warn("[stock-checker] UMD PDF load failed", err);
          }
        }
        // If still not ready (or forced ESM), try ESM paths
        if (
          !ensurePdfReady(true) &&
          (PDF_LOAD_MODE === "esm" || PDF_LOAD_MODE === "auto")
        ) {
          const jspdfMod = await import(/* @vite-ignore */ PDF_ESM_PATHS.jsPDF);
          await import(/* @vite-ignore */ PDF_ESM_PATHS.autoTable);
          if (!window.jspdf) window.jspdf = {};
          window.jspdf.jsPDF = jspdfMod.jsPDF;
        }
      } catch (err) {
        console.warn("[stock-checker] PDF engine failed to load", err);
      } finally {
        __pdfLoading = null; // allow retry after failure; success is detected via ensurePdfReady()
      }
      return ensurePdfReady(true);
    })();
  }
  const ok = await __pdfLoading;
  if (!ok)
    setMsg("PDF engine could not be loaded. Check your connection and try the export again.");
  return ok;
}

// ---- Quick-chip helpers ----
function setChip(btn, pressed) {
  if (!btn) return;
  btn.setAttribute("aria-pressed", String(pressed));
  btn.classList.toggle("is-active", pressed);
}
function toggleChip(btn, stateKey) {
  if (!btn) return;
  const now = btn.getAttribute("aria-pressed") === "true";
  const next = !now;
  setChip(btn, next);
  if (stateKey === "mosLt3") state.quick.mosLt3 = next;
  if (stateKey === "raso") state.quick.raso = next;
  if (stateKey === "capsTabs") state.quick.capsTabs = next;
  if (stateKey === "samples") state.quick.samples = next;
  page = 1;
  runQuery();
}

/* ---------------- Stock Checker: Click-drag selection + Copy (namespaced) ---------------- */
// Non-invasive selection module: uses visible DOM rows (`tr[data-row-idx]`) and td index mapping.
// Features: click-drag rectangle selection, Ctrl/Cmd+C to copy selected cells (with header), floating Copy button.
(function scSelectionModule() {
  const SC_SELECTION_DEBUG = false;

  const selectionController = {
    mode: "idle", // idle | pointer | keyboard | mobile-select
    focusCell: null, // { r, cidx }
    anchor: null, // { r, cidx }
    range: null, // { r1, c1, r2, c2 }
    pointerId: null,
    pointerStart: null, // { x, y }
    isDragging: false,
    mobileSelectEnabled: false,
    mobileRangePending: false,
  };

  function scSel_dbg(...args) {
    if (!SC_SELECTION_DEBUG) return;
    try {
      console.debug("[SCSEL]", ...args);
    } catch {}
  }

  // Column mapping (left-to-right). Compute dynamically from table headers when possible.
  let SC_COLS = [];

  function scSel_computeCols() {
    try {
      const table = document.getElementById("sc-table");
      let cols = [];
      if (table) {
        const ths = Array.from(table.querySelectorAll("thead th"));
        if (ths.length) {
          cols = ths.map((th) =>
            (
              th.dataset.sortCol ||
              th.dataset.col ||
              th.textContent ||
              ""
            ).trim(),
          );
        }
      }
      // fallback: infer from first rendered row
      if (!cols.length) {
        const first = document.querySelector("tr[data-row-idx]");
        if (first) {
          const tds = Array.from(first.children).filter(
            (n) => n.tagName === "TD",
          );
          cols = tds.map((td, i) => {
            // prefer explicit data-col or data-key if present
            const d =
              td.dataset &&
              (td.dataset.col || td.dataset.key || td.dataset.valueKey);
            if (d) return d;
            // try to use class name as a readable key
            const cls = td.className || "";
            if (cls) return cls.split(" ")[0];
            return `col_${i}`;
          });
        }
      }
      // final fallback: sensible defaults matching typical render order
      if (!cols.length) {
        cols = [
          "category_name",
          "sub_category_name",
          "product_group_name",
          "sub_group_name",
          "item",
          "pack_size",
          "uom",
          "stock_ik",
          "stock_kkd",
          "stock_ok",
          "stock_overall",
          "forecast_ik",
          "forecast_kkd",
          "forecast_ok",
          "forecast_overall",
          "mos_ik",
          "mos_kkd",
          "mos_ok",
          "mos_overall",
          "product_id",
          "sku_id",
        ];
      }
      SC_COLS = cols;
    } catch (err) {
      // do not throw — keep previous mapping if any
      console.error("scSel_computeCols failed", err);
    }
  }

  // (legacy multi-range helpers removed; single rectangular selection model in use)

  // Map a td to coord {r, cidx, ckey, td}
  function scSel_getCoordFromTd(td) {
    if (!td) return null;
    const tr = td.closest("tr[data-row-idx]");
    if (!tr) return null;
    const r = Number(tr.dataset.rowIdx);
    const tds = Array.from(tr.children).filter((n) => n.tagName === "TD");
    const cidx = tds.indexOf(td);
    const ckey = SC_COLS[cidx] || `col_${cidx}`;
    return { r, cidx, ckey, td };
  }

  function scSel_clear() {
    selectionController.anchor = null;
    selectionController.focusCell = null;
    selectionController.range = null;
    selectionController.mobileRangePending = false;
    renderSelection();
    scSel_hideCopyBtn();
  }

  function scSel_selectRect(a, b) {
    if (!a || !b) return;
    selectionController.anchor = a;
    selectionController.focusCell = b;
    const nr = scSel_normRange({ a: a, b: b });
    selectionController.range = nr;
    renderSelection();
  }
  function scSel_clearVisuals() {
    document
      .querySelectorAll("td.sc-cell-selected, td.sc-cell-focused")
      .forEach((el) =>
        el.classList.remove("sc-cell-selected", "sc-cell-focused"),
      );
    scSel_clearOverlays();
  }

  function scSel_validateSelection() {
    try {
      const rg = selectionController.range;
      if (!rg) return true;
      const { r1, r2, c1, c2 } = scSel_normRange(rg);
      const rows = document.querySelectorAll("tr[data-row-idx]");
      const maxR = rows.length ? Math.max(0, rows.length - 1) : -1;
      const maxC = SC_COLS && SC_COLS.length ? SC_COLS.length - 1 : -1;
      if (r1 < 0 || r2 < r1 || c1 < 0 || c2 < c1) return false;
      if (r1 > maxR || r2 > maxR) return false;
      if (c1 > maxC || c2 > maxC) return false;
      return true;
    } catch (err) {
      void err;
      return false;
    }
  }

  function scSel_onTableMutations() {
    scSel_dbg("table mutated — recomputing cols and validating selection");
    // Clear visuals to avoid painting stale classes while remapping
    scSel_clearVisuals();
    scSel_computeCols();
    if (!scSel_validateSelection()) {
      scSel_dbg("selection invalid after mutation — clearing");
      selectionController.anchor = null;
      selectionController.focusCell = null;
      selectionController.range = null;
      scSel_hideCopyBtn();
      scSel_clearOverlays();
      return;
    }
    renderSelection();
  }

  // overlay host for continuous rectangle borders
  let scSel_overlayHost = null;
  function scSel_ensureOverlayHost() {
    if (scSel_overlayHost) return scSel_overlayHost;
    const wrap = document.querySelector(".table-wrap") || document.body;
    try {
      if (!wrap.style.position) wrap.style.position = "relative";
    } catch (err) {
      void err;
    }
    const host = document.createElement("div");
    host.className = "sc-sel-overlay-host";
    host.style.position = "absolute";
    host.style.left = "0";
    host.style.top = "0";
    host.style.right = "0";
    host.style.bottom = "0";
    host.style.pointerEvents = "none";
    host.style.zIndex = "50";
    wrap.appendChild(host);
    scSel_overlayHost = host;
    return host;
  }

  // Toast host for selection/copy feedback (separate from global #sc-msg)
  let scSel_toastHost = null;
  function scSel_ensureToastHost() {
    if (scSel_toastHost) return scSel_toastHost;
    const wrap = document.querySelector(".table-wrap") || document.body;
    try {
      if (!wrap.style.position) wrap.style.position = "relative";
    } catch {}
    const host = document.createElement("div");
    host.className = "sc-sel-toast-host";
    host.style.position = "absolute";
    host.style.top = "8px";
    host.style.right = "8px";
    host.style.zIndex = "12020";
    host.style.pointerEvents = "none";
    wrap.appendChild(host);
    scSel_toastHost = host;
    return host;
  }

  let scSel_toastTimer = null;
  function scSel_showToast(msg, duration = 1400) {
    try {
      const host = scSel_ensureToastHost();
      // reuse single toast element
      let toast = host.querySelector(".sc-sel-toast");
      if (!toast) {
        toast = document.createElement("div");
        toast.className = "sc-sel-toast";
        host.appendChild(toast);
      }
      toast.textContent = String(msg || "");
      toast.style.opacity = "1";
      if (scSel_toastTimer) clearTimeout(scSel_toastTimer);
      scSel_toastTimer = setTimeout(() => {
        try {
          toast.style.transition = "opacity 220ms ease";
          toast.style.opacity = "0";
          setTimeout(() => {
            try {
              toast.remove();
            } catch {}
          }, 260);
        } catch {}
      }, duration);
    } catch {
      /* ignore */
    }
  }

  function scSel_clearOverlays() {
    if (!scSel_overlayHost) return;
    scSel_overlayHost.innerHTML = "";
  }

  function scSel_drawOverlayForRange(nr) {
    const aTd = scSel_getTd({ r: nr.r1, cidx: nr.c1 });
    const bTd = scSel_getTd({ r: nr.r2, cidx: nr.c2 });
    if (!aTd || !bTd) return;
    const host = scSel_ensureOverlayHost();
    const wrap = document.querySelector(".table-wrap") || document.body;
    // getBoundingClientRect is viewport-based. To compute coordinates
    // relative to the wrapper's content box (which may be scrolled), we
    // subtract the wrapper rect and then add wrapper scroll offsets.
    const wrapRect = wrap.getBoundingClientRect();
    const r1 = aTd.getBoundingClientRect();
    const r2 = bTd.getBoundingClientRect();
    const leftV = Math.min(r1.left, r2.left);
    const topV = Math.min(r1.top, r2.top);
    const rightV = Math.max(r1.right, r2.right);
    const bottomV = Math.max(r1.bottom, r2.bottom);
    // Convert viewport to wrapper-local coordinates and account for scroll
    const left = Math.round(leftV - wrapRect.left + (wrap.scrollLeft || 0));
    const top = Math.round(topV - wrapRect.top + (wrap.scrollTop || 0));
    const right = Math.round(rightV - wrapRect.left + (wrap.scrollLeft || 0));
    const bottom = Math.round(bottomV - wrapRect.top + (wrap.scrollTop || 0));
    const box = document.createElement("div");
    box.className = "sc-sel-box";
    box.style.position = "absolute";
    box.style.left = `${left}px`;
    box.style.top = `${top}px`;
    box.style.width = `${Math.max(0, right - left)}px`;
    box.style.height = `${Math.max(0, bottom - top)}px`;
    host.appendChild(box);
  }

  function scSel_getTd(coord) {
    if (!coord) return null;
    const tr = document.querySelector(`tr[data-row-idx="${coord.r}"]`);
    if (!tr) return null;
    const tds = Array.from(tr.children).filter((n) => n.tagName === "TD");
    return tds[coord.cidx] || null;
  }

  function scSel_normRange(rg) {
    try {
      // Expect either {r1,r2,c1,c2} or [{r,cidx},{r,cidx}] or {a:{r,cidx},b:{r,cidx}} or a single point
      if (!rg) return { r1: 0, r2: -1, c1: 0, c2: -1 };
      if (Array.isArray(rg) && rg.length === 2) {
        const a = rg[0];
        const b = rg[1];
        const r1 = Math.min(a.r, b.r);
        const r2 = Math.max(a.r, b.r);
        const c1 = Math.min(a.cidx, b.cidx);
        const c2 = Math.max(a.cidx, b.cidx);
        return { r1, r2, c1, c2 };
      }
      if (rg.a && rg.b) {
        const a = rg.a;
        const b = rg.b;
        const r1 = Math.min(a.r, b.r);
        const r2 = Math.max(a.r, b.r);
        const c1 = Math.min(a.cidx, b.cidx);
        const c2 = Math.max(a.cidx, b.cidx);
        return { r1, r2, c1, c2 };
      }
      if (
        rg.r1 !== undefined &&
        rg.r2 !== undefined &&
        rg.c1 !== undefined &&
        rg.c2 !== undefined
      ) {
        const r1 = Math.min(rg.r1, rg.r2);
        const r2 = Math.max(rg.r1, rg.r2);
        const c1 = Math.min(rg.c1, rg.c2);
        const c2 = Math.max(rg.c1, rg.c2);
        return { r1, r2, c1, c2 };
      }
      if (rg.r !== undefined && rg.cidx !== undefined) {
        return { r1: rg.r, r2: rg.r, c1: rg.cidx, c2: rg.cidx };
      }
    } catch {
      /* ignore */
    }
    return { r1: 0, r2: -1, c1: 0, c2: -1 };
  }

  // Central selection rendering entry point
  function renderSelection() {
    scSel_dbg("renderSelection", {
      mode: selectionController.mode,
      focusCell: selectionController.focusCell,
      anchor: selectionController.anchor,
      range: selectionController.range,
    });
    scSel_clearVisuals();
    scSel_clearOverlays();
    const rg = selectionController.range;
    if (!rg) return scSel_hideCopyBtn();
    const { r1, r2, c1, c2 } = scSel_normRange(rg);

    // Determine whether this is a single-cell selection
    const isSingle = r1 === r2 && c1 === c2;

    // For multi-cell selection draw the outer overlay box; for single-cell
    // selection rely on the focused-cell visual to avoid duplicate boxes.
    if (!isSingle) scSel_drawOverlayForRange({ r1, r2, c1, c2 });

    try {
      if (isSingle) {
        const active = scSel_getTd(selectionController.focusCell);
        if (active) active.classList.add("sc-cell-focused");
      }
      for (let rr = r1; rr <= r2; rr++) {
        const tr = document.querySelector(`tr[data-row-idx="${rr}"]`);
        if (!tr) continue;
        const tds = Array.from(tr.children).filter((n) => n.tagName === "TD");
        for (let cc = c1; cc <= c2; cc++) {
          const td = tds[cc];
          if (!td) continue;
          if (!isSingle) td.classList.add("sc-cell-selected");
        }
      }
    } catch {
      /* ignore */
    }
    scSel_showCopyBtn();
  }

  function scSel_escapeMdCell(s) {
    return String(s ?? "")
      .replaceAll("|", "\\|")
      .replaceAll("\n", " ")
      .trim();
  }

  // multi-range grouping removed — clipboard builders use a single rectangular range

  // Markdown pretty table helpers
  function scSel_pad(s, n) {
    const str = String(s ?? "");
    return str.length >= n ? str : str + " ".repeat(n - str.length);
  }

  function scSel_mdTable(rows) {
    if (!rows || !rows.length) return "";
    const widths = rows[0].map((_, i) =>
      Math.max(...rows.map((r) => String(r[i] ?? "").length)),
    );
    const header = `| ${rows[0].map((c, i) => scSel_pad(c, widths[i])).join(" | ")} |`;
    const sep = `| ${widths.map((w) => "-".repeat(Math.max(3, w))).join(" | ")} |`;
    const body = rows
      .slice(1)
      .map(
        (r) => `| ${r.map((c, i) => scSel_pad(c, widths[i])).join(" | ")} |`,
      );
    return [header, sep, ...body].join("\n");
  }

  // Utility: return selected rectangle values based on current selectionController.range
  function getSelectedRectValues() {
    const rg = selectionController.range;
    if (!rg) return null;
    const { r1, r2, c1, c2 } = scSel_normRange(rg);
    const cols = [];
    for (let c = c1; c <= c2; c++) cols.push(c);
    const headers = cols.map((c) => SC_COLS[c] || `C${c}`);
    const rows = [];
    for (let r = r1; r <= r2; r++) {
      const tr = document.querySelector(`tr[data-row-idx="${r}"]`);
      if (!tr) continue;
      const tds = Array.from(tr.children).filter((n) => n.tagName === "TD");
      const vals = cols.map((c) => {
        const td = tds[c];
        if (!td) return "";
        return td.dataset?.value ? td.dataset.value : td.textContent.trim();
      });
      rows.push(vals);
    }
    return { headers, rows };
  }

  function buildTSVFromRect(rect) {
    if (!rect) return "";
    const lines = [];
    lines.push(rect.headers.join("\t"));
    for (const r of rect.rows) {
      lines.push(r.join("\t"));
    }
    return lines.join("\n");
  }

  function buildMarkdownFromRect(rect) {
    if (!rect) return "";
    const mdRows = [rect.headers.map((h) => scSel_escapeMdCell(h))];
    for (const r of rect.rows) mdRows.push(r.map((c) => scSel_escapeMdCell(c)));
    return scSel_mdTable(mdRows);
  }

  async function copyTextToClipboard(text, okMsg) {
    if (!text) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
      }
      // Use lightweight selection toast instead of the legacy #sc-msg overlay
      scSel_showToast(okMsg || "Copied selection.");
    } catch (err) {
      console.error("Copy failed", err);
      scSel_showToast("Copy failed.");
    }
  }

  /* Legacy clipboard helpers removed — new DOM-driven pipeline in use */

  function scSel_copyTSV() {
    scSel_dbg("copyTSV", { range: selectionController.range });
    const rect = getSelectedRectValues();
    const text = buildTSVFromRect(rect);
    copyTextToClipboard(text, "Copied TSV (header included).");
  }

  function scSel_copyMD() {
    scSel_dbg("copyMD", { range: selectionController.range });
    const rect = getSelectedRectValues();
    const text = buildMarkdownFromRect(rect);
    copyTextToClipboard(text, "Copied Markdown table.");
  }

  let scSel_copyMenu = null;
  function scSel_showCopyBtn() {
    if (scSel_copyMenu) {
      scSel_copyMenu.style.display = "flex";
      return;
    }

    scSel_copyMenu = document.createElement("div");
    scSel_copyMenu.className = "sc-copy-float-menu";
    scSel_copyMenu.setAttribute("role", "group");
    scSel_copyMenu.setAttribute("aria-label", "Selection actions");
    scSel_copyMenu.setAttribute("aria-hidden", "false");

    const btnTSV = document.createElement("button");
    btnTSV.className = "sc-copy-float";
    btnTSV.type = "button";
    btnTSV.textContent = "Copy TSV";
    btnTSV.title = "Copy selection as TSV (best for Excel)";
    btnTSV.setAttribute("aria-label", "Copy TSV");
    btnTSV.addEventListener("click", scSel_copyTSV);

    const btnMD = document.createElement("button");
    btnMD.className = "sc-copy-float";
    btnMD.type = "button";
    btnMD.textContent = "Copy MD";
    btnMD.title = "Copy selection as Markdown table (best for chat/docs)";
    btnMD.setAttribute("aria-label", "Copy Markdown");
    btnMD.addEventListener("click", scSel_copyMD);

    scSel_copyMenu.appendChild(btnTSV);
    scSel_copyMenu.appendChild(btnMD);

    // On narrow screens, append to the table wrapper so the menu is positioned
    // relative to the table and doesn't obstruct top toolbar controls.
    try {
      const isSmall =
        (window.innerWidth || document.documentElement.clientWidth) <= 520;
      if (isSmall) {
        const wrap = document.querySelector(".table-wrap");
        if (wrap) {
          if (!wrap.style.position)
            wrap.style.position = wrap.style.position || "relative";
          wrap.appendChild(scSel_copyMenu);
        } else {
          document.body.appendChild(scSel_copyMenu);
        }
      } else {
        document.body.appendChild(scSel_copyMenu);
      }
    } catch {
      document.body.appendChild(scSel_copyMenu);
    }
  }

  function scSel_hideCopyBtn() {
    if (!scSel_copyMenu) return;
    scSel_copyMenu.style.display = "none";
    try {
      scSel_copyMenu.setAttribute("aria-hidden", "true");
    } catch {
      /* ignore */
    }
  }

  let scSel_pointerDown = false;
  let scSel_abort = null;
  let scSel_gridInitDone = false;
  // Mobile Select uses taps for selection while native pan-x/pan-y remains active.
  // Movement beyond this threshold is treated as scrolling, not a cell tap.
  const SC_SEL_TOUCH_MOVE_THRESHOLD = 8;
  let scSel_touchStart = null;

  function scSel_cancelLongPress() {
    // no-op: long-press heuristics removed in favor of explicit mobile toggle
  }

  function scSel_setSelectingMode(on) {
    try {
      window.__sc_selectingCells = !!on;
      const wrap =
        document.querySelector(".table-wrap") ||
        document.getElementById("sc-body");
      if (wrap && wrap.style) {
        wrap.style.touchAction = on ? "none" : "pan-x pan-y";
      }
      document.body.style.userSelect = on ? "none" : "";
    } catch {
      /* ignore */
    }
  }

  function scSel_onPointerDown(ev) {
    // Only proceed for primary button when using mouse
    try {
      if (ev.pointerType === "mouse" && ev.button !== 0) return;
    } catch {
      /* ignore */
    }

    // If other UI is dragging, avoid starting selection
    try {
      if (typeof __sc_isDragging !== "undefined" && __sc_isDragging) return;
    } catch {
      /* ignore */
    }

    const td =
      ev.target?.closest?.("td") ||
      document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.("td");
    const coord = td ? scSel_getCoordFromTd(td) : null;
    if (!coord) return;

    scSel_dbg("pointerdown", { pointerType: ev.pointerType, coord });

    // Modifier-aware selection behaviour
    const clicked = { r: coord.r, cidx: coord.cidx };

    // ── TOUCH GATING ──────────────────────────────────────────────────────────
    // Touch selection is tap-based. Never capture or suppress touch here:
    // native horizontal/vertical scrolling must remain available in Select mode.
    const sc_pt = ev.pointerType || (ev.touches ? "touch" : "mouse");
    if (sc_pt === "touch") {
      if (!selectionController.mobileSelectEnabled) {
        return;
      }
      scSel_touchStart = {
        pointerId: ev.pointerId,
        x: ev.clientX,
        y: ev.clientY,
        coord: { r: coord.r, cidx: coord.cidx },
        moved: false,
      };
      return;
    }
    // ── END TOUCH GATING ──────────────────────────────────────────────────────

    // For mouse/pen treat as immediate selection; prevent row handlers.
    scSel_setSelectingMode(true);

    // SHIFT+click: extend active range from anchor
    if (ev.shiftKey && selectionController.anchor) {
      try {
        ev.preventDefault();
        ev.stopPropagation();
      } catch {}
      selectionController.focusCell = clicked;
      scSel_selectRect(
        selectionController.anchor,
        selectionController.focusCell,
      );
      try {
        __sc_ignoreNextClick = true;
      } catch {}
      setTimeout(() => {
        try {
          __sc_ignoreNextClick = false;
        } catch {}
      }, 250);
      setTimeout(() => scSel_setSelectingMode(false), 0);
      return;
    }

    // CTRL/CMD+click: collapse selection to single cell (disable multi-range)
    if (ev.ctrlKey || ev.metaKey) {
      try {
        ev.preventDefault();
        ev.stopPropagation();
      } catch {}
      selectionController.anchor = clicked;
      selectionController.focusCell = clicked;
      selectionController.range = scSel_normRange(clicked);
      renderSelection();
      try {
        __sc_ignoreNextClick = true;
      } catch {}
      setTimeout(() => {
        try {
          __sc_ignoreNextClick = false;
        } catch {}
      }, 250);
      setTimeout(() => scSel_setSelectingMode(false), 0);
      return;
    }

    // NORMAL click: prepare for drag/replace selection with single-cell active range

    // Capture pointer so move/up continue even if pointer leaves element
    try {
      if (ev.target && typeof ev.target.setPointerCapture === "function")
        ev.target.setPointerCapture(ev.pointerId);
    } catch {
      /* ignore */
    }

    // Focus the grid wrapper so keyboard navigation is scoped here
    try {
      const gw =
        document.getElementById("sc-grid-wrap") ||
        document.querySelector(".table-wrap");
      if (gw && typeof gw.focus === "function") gw.focus();
    } catch {
      /* ignore */
    }

    ev.preventDefault();
    ev.stopPropagation();

    scSel_pointerDown = true;
    selectionController.anchor = clicked;
    selectionController.focusCell = clicked;
    selectionController.range = scSel_normRange(clicked);
    renderSelection();
    document.body.style.userSelect = "none";
  }

  function scSel_onPointerMove(ev) {
    // ── TOUCH MOVE GATING ─────────────────────────────────────────────────────
    const sc_pt_mv = ev.pointerType || "mouse";
    if (sc_pt_mv === "touch") {
      if (
        scSel_touchStart &&
        selectionController.mobileSelectEnabled &&
        (scSel_touchStart.pointerId == null ||
          scSel_touchStart.pointerId === ev.pointerId)
      ) {
        const dx = ev.clientX - scSel_touchStart.x;
        const dy = ev.clientY - scSel_touchStart.y;
        if (
          Math.hypot(dx, dy) > SC_SEL_TOUCH_MOVE_THRESHOLD
        ) {
          scSel_touchStart.moved = true;
        }
      }
      // Never prevent touch movement; the table must pan in both directions.
      return;
    }

    // If selection is active, expand range
    if (scSel_pointerDown) {
      // Mouse/pen drag selection suppresses native text selection.
      try {
        ev.preventDefault();
      } catch {
        /* ignore */
      }
      const td = document
        .elementFromPoint(ev.clientX, ev.clientY)
        ?.closest?.("td");
      const coord = td ? scSel_getCoordFromTd(td) : null;
      if (!coord) return;
      // Expand current anchor -> pointer
      if (!selectionController.anchor) selectionController.anchor = coord;
      scSel_selectRect(selectionController.anchor, {
        r: coord.r,
        cidx: coord.cidx,
      });
      return;
    }
  }

  function scSel_onPointerUp(ev) {
    scSel_dbg("pointerup", {
      pointerDown: scSel_pointerDown,
      mobileEnabled: selectionController.mobileSelectEnabled,
    });
    const sc_pt_up = ev.pointerType || "mouse";
    if (sc_pt_up === "touch") {
      const touchStart = scSel_touchStart;
      scSel_touchStart = null;
      if (
        !touchStart ||
        touchStart.moved ||
        !selectionController.mobileSelectEnabled
      ) {
        return;
      }
      try {
        const td =
          ev.target?.closest?.("td") ||
          document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.("td");
        const rawCoord = td ? scSel_getCoordFromTd(td) : touchStart.coord;
        if (!rawCoord) return;
        const tapped = { r: rawCoord.r, cidx: rawCoord.cidx };

        if (
          selectionController.mobileRangePending &&
          selectionController.anchor
        ) {
          // Second tap completes a rectangular range from the first tap.
          scSel_selectRect(selectionController.anchor, tapped);
          selectionController.mobileRangePending = false;
        } else {
          // First tap starts a new range and selects a single cell.
          selectionController.anchor = tapped;
          selectionController.focusCell = tapped;
          selectionController.range = scSel_normRange(tapped);
          selectionController.mobileRangePending = true;
          renderSelection();
        }
        window.__sc_selectingCells = false;
        __sc_ignoreNextClick = true;
        setTimeout(() => {
          __sc_ignoreNextClick = false;
        }, 350);
      } catch {
        /* ignore */
      }
      return;
    }

    if (!scSel_pointerDown) return;

    // End selection drag
    scSel_pointerDown = false;
    scSel_touchStart = null;
    // Release pointer capture if possible
    try {
      if (
        ev &&
        ev.target &&
        typeof ev.target.releasePointerCapture === "function"
      )
        ev.target.releasePointerCapture(ev.pointerId);
    } catch {
      /* ignore */
    }
    // Restore native interaction after mouse/pen selection.
    document.body.style.userSelect = "";
    scSel_setSelectingMode(false);
    // Allow row handlers to work again on next tick
    setTimeout(() => {
      window.__sc_selectingCells = false;
    }, 0);
  }

  function scSel_onPointerCancel() {
    scSel_dbg("pointercancel");
    scSel_pointerDown = false;
    scSel_touchStart = null;
    scSel_cancelLongPress();
    document.body.style.userSelect = "";
    scSel_setSelectingMode(false);
  }

  function scSel_onDocPointerDown(ev) {
    try {
      if (scSel_pointerDown) return; // don't clear while actively selecting
      if (window.__sc_selectingCells) return;
      const t = ev.target;
      if (!t) return;
      // If click is inside table or the copy menu, do not clear
      if (
        t.closest &&
        (t.closest("#sc-table") || t.closest(".sc-copy-float-menu"))
      )
        return;
      scSel_clear();
    } catch {
      /* ignore */
    }
  }

  // attach handlers to table body when available
  function scSel_attach() {
    // ensure column mapping is current before attaching
    scSel_computeCols();

    const localBody = document.getElementById("sc-body");
    if (!localBody) return;
    // Prevent duplicate listeners
    if (scSel_abort) scSel_abort.abort();
    scSel_abort = new AbortController();
    const { signal } = scSel_abort;
    scSel_dbg("scSel_attach: listeners attached (signal created)");

    // Ensure grid wrapper is focusable and exposed as the grid owner
    const gridWrap =
      document.getElementById("sc-grid-wrap") ||
      document.querySelector(".table-wrap") ||
      document.getElementById("sc-body");
    if (gridWrap && !scSel_gridInitDone) {
      try {
        if (!gridWrap.id) gridWrap.id = "sc-grid-wrap";
        gridWrap.tabIndex = gridWrap.tabIndex >= 0 ? gridWrap.tabIndex : 0;
        gridWrap.setAttribute("role", "grid");
        gridWrap.setAttribute("aria-label", "Stock Checker results");
        scSel_gridInitDone = true;
      } catch {
        /* ignore */
      }
    }

    localBody.addEventListener("pointerdown", scSel_onPointerDown, {
      signal,
      passive: false,
    });
    document.addEventListener("pointermove", scSel_onPointerMove, {
      signal,
      passive: false,
      capture: true,
    });
    document.addEventListener("pointerup", scSel_onPointerUp, {
      signal,
      passive: true,
      capture: true,
    });
    document.addEventListener("pointercancel", scSel_onPointerCancel, {
      signal,
      passive: false,
      capture: true,
    });
    // Clear selection when user clicks/taps outside the table or copy menu
    document.addEventListener("pointerdown", scSel_onDocPointerDown, {
      signal,
      passive: true,
      capture: true,
    });

    function scSel_clampCoord(coord) {
      try {
        const rows = document.querySelectorAll("tr[data-row-idx]");
        const maxR = Math.max(0, rows.length - 1);
        const maxC = Math.max(
          0,
          SC_COLS && SC_COLS.length ? SC_COLS.length - 1 : 0,
        );
        return {
          r: Math.max(0, Math.min(maxR, coord.r)),
          cidx: Math.max(0, Math.min(maxC, coord.cidx)),
        };
      } catch {
        return coord;
      }
    }

    function scSel_scrollIntoView(coord) {
      const td = scSel_getTd(coord);
      if (!td) return;
      try {
        td.scrollIntoView({ block: "nearest", inline: "nearest" });
      } catch {
        /* ignore */
      }
    }

    document.addEventListener(
      "keydown",
      (e) => {
        // Copy
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
          const hasSel =
            !!selectionController.range || !!selectionController.anchor;
          if (hasSel) {
            e.preventDefault();
            scSel_copyTSV();
          }
          return;
        }

        // Clear
        if (e.key === "Escape") {
          scSel_clear();
          return;
        }

        // Navigation keys — only handle arrows when the grid owns focus
        const arrows = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];
        if (!arrows.includes(e.key)) return;

        function scSel_gridOwnsFocus() {
          try {
            const wrap = document.getElementById("sc-grid-wrap");
            const active = document.activeElement;
            return !!(
              wrap &&
              active &&
              (active === wrap || wrap.contains(active))
            );
          } catch {
            return false;
          }
        }

        if (!scSel_gridOwnsFocus()) return;

        // Determine starting point
        let current =
          selectionController.focusCell || selectionController.anchor;
        if (!current) return;
        e.preventDefault();

        const delta = { r: 0, cidx: 0 };
        if (e.key === "ArrowUp") delta.r = -1;
        if (e.key === "ArrowDown") delta.r = 1;
        if (e.key === "ArrowLeft") delta.cidx = -1;
        if (e.key === "ArrowRight") delta.cidx = 1;

        const next = scSel_clampCoord({
          r: current.r + delta.r,
          cidx: current.cidx + delta.cidx,
        });

        if (e.shiftKey && selectionController.anchor) {
          selectionController.focusCell = next;
          selectionController.range = scSel_normRange({
            a: selectionController.anchor,
            b: selectionController.focusCell,
          });
          renderSelection();
        } else {
          // Move without shift collapses selection to single cell (Excel-like)
          selectionController.anchor = next;
          selectionController.focusCell = next;
          selectionController.range = scSel_normRange(next);
          renderSelection();
        }
        scSel_scrollIntoView(next);
      },
      { signal },
    );

    // keep columns mapping up-to-date when the table/headers change
    try {
      scSel_setupObserver();
    } catch {
      void 0;
    }
  }

  // MutationObserver to recompute SC_COLS when the table structure or headers change
  let scSel_observer = null;
  function scSel_setupObserver() {
    const tbl = document.getElementById("sc-table");
    if (!tbl) return;
    if (scSel_observer) scSel_observer.disconnect();
    scSel_observer = new MutationObserver(
      debounce(scSel_onTableMutations, 120),
    );
    // Observe structural changes; keep attribute watch minimal to avoid churn
    scSel_observer.observe(tbl, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-row-idx", "data-col", "data-key", "data-value"],
    });
  }

  // inject minimal CSS
  (function injectCss() {
    const s = document.createElement("style");
    s.textContent = `
      /* Selection visuals (single system) */
      td.sc-cell-selected { background: rgba(59, 130, 246, 0.10); }
      td.sc-cell-focused { outline: 2px solid rgba(37,99,235,1); outline-offset: -2px; }
      /* Ensure native focus outlines don't produce duplicate highlights */
      .table-wrap:focus { outline: none; }
      td:focus { outline: none; }
      .sc-sel-overlay-host { position: absolute; left:0;top:0;right:0;bottom:0;pointer-events:none; }
      .sc-sel-box { box-sizing: border-box; border: 2px solid rgba(59,130,246,0.95); border-radius: 2px; }
      /* Mobile-only Select toggle visibility */
      .sc-mobile-only { display: none; }
      @media (max-width: 520px) {
        .sc-mobile-only { display: inline-flex; margin-left: 8px; }
      }
      /* Quieter copy action group: subtle, compact, secondary-style */
      .sc-copy-float-menu {
        display: inline-flex;
        gap: 6px;
        align-items: center;
        background: rgba(255,255,255,0.85);
        border: 1px solid rgba(148,163,184,0.45);
        padding: 6px;
        border-radius: 8px;
        box-shadow: 0 4px 10px rgba(2,6,23,0.06);
        backdrop-filter: blur(4px);
        font-size: 13px;
      }
      /* Default: fixed, bottom-right but visually low-contrast */
      .sc-copy-float-menu { position: fixed; right: 12px; bottom: 12px; z-index: 12010; }
      button.sc-copy-float {
        appearance: none;
        -webkit-appearance: none;
        border: 1px solid transparent;
        background: transparent;
        color: rgba(15,23,42,0.9);
        padding: 6px 8px;
        border-radius: 6px;
        cursor: pointer;
        font-weight: 600;
        line-height: 1;
      }
      button.sc-copy-float[disabled] { opacity: 0.5; cursor: default; }
      button.sc-copy-float:hover, button.sc-copy-float:focus {
        background: rgba(2,6,23,0.04);
        border-color: rgba(148,163,184,0.6);
        outline: none;
      }
      /* Slightly more muted primary look for small screens: show as compact pill inside table area */
      @media (max-width: 520px) {
        .sc-copy-float-menu { position: absolute; top: 48px; right: 8px; bottom: auto; z-index: 9999; background: rgba(255,255,255,0.92); }
        button.sc-copy-float { padding: 5px 7px; font-size: 12px; }
      }
      /* Selection/copy toast (ERP-style) */
      .sc-sel-toast-host { position: absolute; top: 8px; right: 8px; z-index: 12020; pointer-events: none; }
      .sc-sel-toast { pointer-events: auto; display: inline-block; background: rgba(255,255,255,0.98); border: 1px solid rgba(15,23,42,0.06); padding: 8px 10px; border-radius: 8px; box-shadow: 0 6px 18px rgba(2,6,23,0.08); color: rgba(15,23,42,0.9); font-size: 13px; }
    `;
    document.head.appendChild(s);
  })();

  // Avoid referencing outer `elBody` (TDZ). Lookup DOM node and retry attaching.
  // Expose a small API for other modules to control mobile selection and to observe controller
  try {
    window.scSelection = window.scSelection || {};
    window.scSelection.controller = selectionController;
    window.scSelection.disableActive = function () {
      try {
        scSel_pointerDown = false;
      } catch {
        /* ignore */
      }
      try {
        scSel_cancelLongPress();
      } catch {
        /* ignore */
      }
      try {
        scSel_setSelectingMode(false);
      } catch {
        /* ignore */
      }
    };
    window.scSelection.isMobileEnabled = function () {
      return !!selectionController.mobileSelectEnabled;
    };
    window.scSelection.setMobileEnabled = function (v) {
      selectionController.mobileSelectEnabled = !!v;
    };
    window.scSelection.clear = function () {
      scSel_dbg("API clear() called");
      try {
        scSel_clear();
      } catch {
        /* ignore */
      }
    };
    window.scSelection.debug = SC_SELECTION_DEBUG;
    window.scSelection.log = scSel_dbg;
    // Expose toast helper so legacy callers can show selection toasts safely
    window.scSelection.showToast = function (msg, duration) {
      try {
        scSel_showToast(msg, duration);
      } catch {
        /* ignore */
      }
    };
  } catch {
    /* ignore */
  }
  // Clean up transient selection state on blur/visibility change so selection
  // doesn't get stuck after app switches or navigation events.
  try {
    window.addEventListener("blur", () => {
      scSel_dbg("window blur — cancelling transient selection state");
      scSel_pointerDown = false;
      scSel_touchStart = null;
      scSel_setSelectingMode(false);
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible") {
        scSel_dbg(
          "visibilitychange -> hidden — cancelling transient selection state",
        );
        scSel_pointerDown = false;
        scSel_touchStart = null;
        scSel_setSelectingMode(false);
      }
    });
  } catch {
    /* ignore */
  }
  scSel_attach();
  setTimeout(scSel_attach, 300);
  // also attempt to set up observer shortly after init
  setTimeout(() => {
    try {
      scSel_setupObserver();
    } catch {
      void 0;
    }
  }, 400);
})();
// Use names directly for filtering (mirrors SQL)
const RASO_NAMES = [
  "Bhasmam",
  "Chendooram",
  "Chunnam",
  "Kalimbu",
  "Karpam",
  "Karuppu",
  "Ksharam",
  "Kuzhambu (Siddha)",
  "Louham",
  "Mai",
  "Mandooram",
  "Mathirai",
  "Mezhuku",
  "Parpam",
  "Pasai",
  "Pathangam",
  "Patru",
  "Podi",
  "Rasam",
  "Sindooram",
  "Vennei",
];

/* ───────────────────── DOM refs ───────────────────── */
let elItemSel, elPackSize, elUOM;
let drawerCat, drawerSubcat, drawerPgroup, drawerSgroup;

// Unmapped modal refs (declare here so linters know these exist)
let elUnmappedModal, elUnmappedModalClose, elUnmappedBody, elUnmappedCount;

// Filters modal refs (needed across init)
let elFiltersBtn, elFiltersModal, elFiltersModalClose, elFiltersModalBody;
let elFiltersApply, elFiltersCancel;
let closeFiltersModalFn = null;

let elExport, elExportPDF, elHome, elClear;
let elCount, elUpdated, elPrev, elNext, elPage, elLoadedCount;
let elTable, elBody;
let elResults, elCardsWrap, elCardsList;

// DOM refs for value/total UI (assigned in init)
let elTotalValue, elToggleValue;
let elValueModal, elValueModalClose, elValueBody, elValueSnapshot;

// Row modal refs (declared at module scope so assignments in init work)
let elRowModal, elRowModalClose;

let elQfMosLt3, elQfRaso, elQfCapsTabs, elQfSamples;

// Advanced drawer controls
let exCat, exSubcat, exPgroup, exSgroup;

let mosIkEn, mosIkOp, mosIkV1, mosIkV2, mosIkNN;
let mosKkdEn, mosKkdOp, mosKkdV1, mosKkdV2, mosKkdNN;
let mosOkEn, mosOkOp, mosOkV1, mosOkV2, mosOkNN;
let mosOvEn, mosOvOp, mosOvV1, mosOvV2, mosOvNN;

let advApply, advCount;

/* ─────────────────────────── State ─────────────────────────── */
const PAGE_SIZE = 50;
const scNarrowMedia = window.matchMedia("(max-width: 520px)");
let __scPresentationMobileSelect = false;
let __totalCount = 0;
let __hasMore = false;
let __queryLoading = false;
let __queryGen = 0;
let __scrollObserversWired = false;
const BASE_VISIBLE_COLS = 15;
function visibleCols() {
  try {
    return BASE_VISIBLE_COLS + (state?.showValue ? 4 : 0);
  } catch {
    return BASE_VISIBLE_COLS;
  }
}
let page = 1;

// Client-side last fetched rows (kept for responsive UI actions)
let __lastRows = [];
// Last totals object returned by RPC (value aggregates etc.)
// totals cache removed — totals are read directly from RPC responses
// remember element focused before opening modals so we can restore focus
let __lastFocusBeforeRowModal = null;
let __rowModalScrollLocked = false;
let __rowModalPrevBodyOverflow = "";
let __rowModalPrevHtmlOverflow = "";

function lockRowModalPageScroll() {
  if (__rowModalScrollLocked) return;
  try {
    __rowModalPrevBodyOverflow = document.body
      ? document.body.style.overflow
      : "";
    __rowModalPrevHtmlOverflow = document.documentElement
      ? document.documentElement.style.overflow
      : "";
    if (document.body) document.body.style.overflow = "hidden";
    if (document.documentElement)
      document.documentElement.style.overflow = "hidden";
    __rowModalScrollLocked = true;
  } catch {
    void 0;
  }
}

function unlockRowModalPageScroll() {
  if (!__rowModalScrollLocked) return;
  try {
    if (document.body) document.body.style.overflow = __rowModalPrevBodyOverflow;
    if (document.documentElement)
      document.documentElement.style.overflow = __rowModalPrevHtmlOverflow;
  } catch {
    void 0;
  }
  __rowModalScrollLocked = false;
  __rowModalPrevBodyOverflow = "";
  __rowModalPrevHtmlOverflow = "";
}
let __lastFocusBeforeValueModal = null;

let selectedProductId = "";

const state = {
  origin: "all",
  pack_size: "",
  uom: "",
  quick: { mosLt3: false, raso: false, capsTabs: false, samples: false },
  category_id: "",
  sub_category_id: "",
  product_group_id: "",
  sub_group_id: "",
  ex: { cats: [], subcats: [], pgroups: [], sgroups: [] },
  mos: {
    ik: { en: false, op: "gt", v1: "", v2: "", notNull: false },
    kkd: { en: false, op: "gt", v1: "", v2: "", notNull: false },
    ok: { en: false, op: "gt", v1: "", v2: "", notNull: false },
    ov: { en: false, op: "gt", v1: "", v2: "", notNull: false },
  },
  sort: { col: "", dir: "" },
};

let __advExInitDone = false;

/* ── Row modal controller (module-scope so renderRows + init can both use them) ── */
function renderRowModal(row) {
  if (!row) return;

  function kvRow(label, value) {
    const text =
      value == null || value === "" ? "" : String(value).trim();
    if (!text) return "";
    return (
      `<div class="sc-row-kv-row">` +
      `<span class="sc-row-kv-label">${escapeHtml(label)}</span>` +
      `<span class="sc-row-kv-value">${escapeHtml(text)}</span>` +
      `</div>`
    );
  }

  function kvSection(title, rowsHtml) {
    if (!rowsHtml) return "";
    return (
      `<div class="sc-row-kv">` +
      `<div class="sc-row-kv-title">${escapeHtml(title)}</div>` +
      rowsHtml +
      `</div>`
    );
  }

  function ledgerTable(title, locations) {
    const body = locations
      .map(
        (loc, idx) =>
          `<tr${idx === locations.length - 1 ? ' class="sc-row-ledger-total"' : ""}>` +
          `<th scope="row">${escapeHtml(loc.label)}</th>` +
          `<td>${loc.value}</td>` +
          `</tr>`,
      )
      .join("");
    return (
      `<div class="sc-row-ledger-block">` +
      `<div class="sc-row-ledger-title">${escapeHtml(title)}</div>` +
      `<table class="sc-row-ledger">` +
      `<tbody>${body}</tbody>` +
      `</table></div>`
    );
  }

  // ── Item title ──────────────────────────────────────────────────────────────
  if (elRowHeader) {
    const itemName = escapeHtml(row.item || row.item_name || "");
    elRowHeader.innerHTML = `<div class="sc-row-title">${itemName}${originTagsHtml(row)}</div>`;
  }

  // ── Identity + classification (key-value rows) ─────────────────────────────
  if (elRowClassif) {
    const identityRows =
      kvRow("Pack Size", row.pack_size != null ? String(row.pack_size) : "") +
      kvRow("UOM", row.uom || "") +
      kvRow("SKU", row.sku_id != null ? String(row.sku_id) : "") +
      (row.mrp_ik != null ? kvRow("MRP IK", fmtRate(row.mrp_ik)) : "") +
      (row.mrp_ok != null ? kvRow("MRP OK", fmtRate(row.mrp_ok)) : "") +
      (row.shade_flag ? kvRow("Shade", "Yes") : "");

    const classifRows =
      kvRow("Category", row.category_name || "") +
      kvRow("Sub-category", row.sub_category_name || "") +
      kvRow("Product Group", row.product_group_name || "") +
      kvRow("Sub-group", row.sub_group_name || "");

    elRowClassif.innerHTML =
      kvSection("Item", identityRows) + kvSection("Classification", classifRows);
  }

  // ── Stock / Demand / MOS — separate vertical tables ─────────────────────────
  if (elRowQty) {
    const stIK = Number(row.stock_ik) || 0;
    const stKKD = Number(row.stock_kkd) || 0;
    const stOK = Number(row.stock_ok) || 0;
    const stockOverall = stIK + stKKD + stOK;

    const fIK = Number(row.forecast_ik) || 0;
    const fKKD = Number(row.forecast_kkd) || 0;
    const fOK = Number(row.forecast_ok) || 0;
    const forecastOverall = fIK + fKKD + fOK;

    elRowQty.innerHTML =
      `<div class="sc-row-ledger-stack">` +
      ledgerTable("Stock", [
        { label: "IK", value: fmtInt(stIK) },
        { label: "OK", value: fmtInt(stOK) },
        { label: "KKD", value: fmtInt(stKKD) },
        { label: "Overall", value: fmtInt(stockOverall) },
      ]) +
      ledgerTable("Demand", [
        { label: "IK", value: dmdInt(row, row.forecast_ik) },
        { label: "OK", value: dmdInt(row, row.forecast_ok) },
        { label: "KKD", value: dmdInt(row, row.forecast_kkd) },
        { label: "Overall", value: isTradedRow(row) && row.forecast_ik == null && row.forecast_kkd == null && row.forecast_ok == null ? "—" : fmtInt(forecastOverall) },
      ]) +
      ledgerTable("MOS", [
        { label: "IK", value: mosDash(row, row.mos_ik) },
        { label: "OK", value: mosDash(row, row.mos_ok) },
        { label: "KKD", value: mosDash(row, row.mos_kkd) },
        { label: "Overall", value: mosDash(row, row.mos_overall) },
      ]) +
      `</div>`;
  }

  // ── Rate / Value — separate vertical tables (Rate first) ────────────────────
  if (elRowValue) {
    elRowValue.innerHTML =
      `<div class="sc-row-ledger-stack">` +
      ledgerTable("Rate", [
        { label: "IK", value: fmtRate(row.rate_ik) },
        { label: "OK", value: fmtRate(row.rate_ok) },
        { label: "KKD", value: fmtRate(row.rate_kkd) },
        { label: "Overall", value: fmtRate(row.rate_overall) },
      ]) +
      ledgerTable("Value", [
        { label: "IK", value: fmtINR(row.stock_value_ik) },
        { label: "OK", value: fmtINR(row.stock_value_ok) },
        { label: "KKD", value: fmtINR(row.stock_value_kkd) },
        { label: "Overall", value: fmtINR(row.stock_value_overall) },
      ]) +
      `</div>`;
  }

  // ── Footer: cleared (MRP/shade moved into Item section) ─────────────────────
  if (elRowFooter) {
    elRowFooter.innerHTML = "";
    const footerEl = elRowFooter.closest(".sc-modal-footer");
    if (footerEl) footerEl.style.display = "none";
  }
}

function openRowModal(row, triggerEl) {
  if (!elRowModal) return;
  __lastFocusBeforeRowModal =
    triggerEl instanceof HTMLElement
      ? triggerEl
      : document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
  renderRowModal(row);
  elRowModal.style.display = "flex";
  elRowModal.setAttribute("aria-hidden", "false");
  lockRowModalPageScroll();
  try {
    const closeBtn =
      elRowModal.querySelector("button[id$='-close']") || elRowModalClose;
    if (closeBtn && typeof closeBtn.focus === "function") {
      closeBtn.focus();
    } else {
      const panel = elRowModal.querySelector(".sc-modal-panel");
      if (panel) {
        panel.tabIndex = panel.tabIndex >= 0 ? panel.tabIndex : -1;
        panel.focus();
      }
    }
  } catch {
    void 0;
  }
}

/* Lightweight DOM-ready helper */
function onReady(fn) {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", fn);
  } else {
    setTimeout(fn, 0);
  }
}

/* ─────────────────────────── Init ─────────────────────────── */
onReady(init);

async function init() {
  try {
    // HOME first, independent of PDF/data/filters (PDF engine now loads only when an export needs it).
    installHomeNavigation();
    mountModuleHome($("homeBtn"));

    // 0) Grab DOM refs
    elItemSel = $("sc-item");
    elPackSize = $("sc-packsize");
    elUOM = $("sc-uom");
    // inline clear buttons for Item and Pack Size
    const elItemClearBtn = $("sc-item-clear");
    const elPackClearBtn = $("sc-packsize-clear");

    drawerCat = $("drawer-cat");
    drawerSubcat = $("drawer-subcat");
    drawerPgroup = $("drawer-pgroup");
    drawerSgroup = $("drawer-sgroup");

    elExport = $("sc-export");
    elExportPDF = $("sc-export-pdf");
    const elDownload = $("sc-download");
    const elExportModal = $("sc-export-modal");
    const elExportModalClose = $("sc-export-modal-close");
    elHome = $("homeBtn");
    elClear = $("sc-clear");

    elUpdated = $("sc-updated");
    elPrev = $("sc-prev");
    elNext = $("sc-next");
    elPage = $("sc-page");
    elLoadedCount = $("sc-loaded-count");
    // elCount removed; we display SKU count inside the Value modal instead

    // New UI elements
    elTotalValue = $("sc-total-value");
    elToggleValue = $("toggle-value");
    elValueModal = $("sc-value-modal");
    elValueModalClose = $("sc-value-modal-close");
    elValueBody = $("sc-value-body-content");
    elValueSnapshot = $("sc-value-snapshot");
    // Unmapped modal refs
    elUnmappedModal = $("sc-unmapped-modal");
    elUnmappedModalClose = $("sc-unmapped-modal-close");
    elUnmappedBody = $("sc-unmapped-body-content");
    elUnmappedCount = $("sc-unmapped-modal-count");

    // Value pill wiring handled in the async totals handler below.

    elRowModal = $("sc-row-modal");
    elRowModalClose = $("sc-row-modal-close");
    elRowHeader = $("sc-row-header");
    elRowClassif = $("sc-row-classif");
    elRowQty = $("sc-row-qty");
    elRowValue = $("sc-row-value");
    elRowFooter = $("sc-row-footer-info");

    elTable = $("sc-table");
    elBody = $("sc-body");
    elResults = $("sc-results");
    elCardsWrap = $("sc-cards-wrap");
    elCardsList = $("sc-cards-list");

    // Add drag/scroll detection on the table body to avoid opening modals while scrolling
    if (elBody) {
      elBody.addEventListener(
        "touchstart",
        function () {
          __sc_isDragging = false;
        },
        { passive: true },
      );
      elBody.addEventListener(
        "touchmove",
        function () {
          __sc_isDragging = true;
        },
        { passive: true },
      );
      elBody.addEventListener(
        "touchend",
        function () {
          setTimeout(() => (__sc_isDragging = false), 50);
        },
        { passive: true },
      );

      elBody.addEventListener(
        "mousedown",
        function () {
          __sc_mouseDown = true;
          __sc_isDragging = false;
        },
        { passive: true },
      );
      elBody.addEventListener(
        "mousemove",
        function () {
          if (__sc_mouseDown) __sc_isDragging = true;
        },
        { passive: true },
      );
      elBody.addEventListener(
        "mouseup",
        function () {
          __sc_mouseDown = false;
          setTimeout(() => (__sc_isDragging = false), 50);
        },
        { passive: true },
      );
    }

    elQfMosLt3 = $("qf-moslt3");
    elQfRaso = $("qf-raso");
    elQfCapsTabs = $("qf-capstabs");
    elQfSamples = $("qf-samples");

    // Advanced
    exCat = $("ex-cat");
    exSubcat = $("ex-subcat");
    exPgroup = $("ex-pgroup");
    exSgroup = $("ex-sgroup");

    // MOS controls (advanced filters) - wire DOM refs so v2 can be hidden when not needed
    mosIkOp = $("mosik-op");
    mosIkV1 = $("mosik-v1");
    mosIkV2 = $("mosik-v2");
    mosIkNN = $("mosik-nnull");

    mosKkdOp = $("moskkd-op");
    mosKkdV1 = $("moskkd-v1");
    mosKkdV2 = $("moskkd-v2");
    mosKkdNN = $("moskkd-nnull");

    mosOkOp = $("mosok-op");
    mosOkV1 = $("mosok-v1");
    mosOkV2 = $("mosok-v2");
    mosOkNN = $("mosok-nnull");

    mosOvOp = $("mosov-op");
    mosOvV1 = $("mosov-v1");
    mosOvV2 = $("mosov-v2");
    mosOvNN = $("mosov-nnull");

    // Snapshot status: professional inline detail with adaptive width/position
    if (elUpdated) {
      const margin = 8;
      const MIN_WIDTH = 160;
      const PREFERRED_MIN = 180;
      const MAX_WIDTH = 420;

      function hideStatusDetail(statusDetail) {
        try {
          if (!statusDetail) return;
          statusDetail.style.display = "none";
          statusDetail.style.position = "";
          statusDetail.style.left = "";
          statusDetail.style.top = "";
          statusDetail.style.width = "";
          statusDetail.style.maxWidth = "";
          statusDetail.style.boxSizing = "";
          statusDetail.style.zIndex = "";
        } catch {
          void 0;
        }
      }

      function positionStatusDetail(statusDetail) {
        try {
          if (!statusDetail || !elUpdated) return;
          // Ensure detail is visible and detached from ancestor clipping
          if (statusDetail.parentElement !== document.body)
            document.body.appendChild(statusDetail);
          statusDetail.style.display = "block";
          statusDetail.style.position = "absolute";
          statusDetail.style.boxSizing = "border-box";
          statusDetail.style.zIndex = 9999;

          const rect = elUpdated.getBoundingClientRect();
          const vw = Math.max(
            document.documentElement.clientWidth || 0,
            window.innerWidth || 0,
          );
          const scrollX = window.scrollX || window.pageXOffset || 0;
          const scrollY = window.scrollY || window.pageYOffset || 0;

          const availableRight = Math.max(0, vw - rect.right - margin);
          const availableLeft = Math.max(0, rect.left - margin);

          // Choose side: prefer right, fall back to left if right is too small
          let side = "right";
          if (availableRight < PREFERRED_MIN && availableLeft >= PREFERRED_MIN)
            side = "left";
          else if (availableRight < MIN_WIDTH && availableLeft >= MIN_WIDTH)
            side = "left";
          else if (availableRight < MIN_WIDTH && availableLeft < MIN_WIDTH)
            side = availableLeft > availableRight ? "left" : "right";

          let avail = side === "right" ? availableRight : availableLeft;
          // Let content define natural width when it fits the available space
          statusDetail.style.width = "auto";
          const natural = Math.ceil(
            Math.max(
              statusDetail.scrollWidth || 0,
              statusDetail.getBoundingClientRect().width || 0,
            ),
          );
          const cap = Math.min(MAX_WIDTH, vw - margin * 2);
          let width;
          if (natural && natural <= cap && (!avail || natural <= avail)) {
            // content fits — use natural width (no enforced MIN_WIDTH)
            width = natural;
          } else {
            // fallback to adaptive sizing based on available space
            width = Math.min(
              cap,
              Math.max(PREFERRED_MIN, avail || PREFERRED_MIN),
            );
            if (avail && avail < PREFERRED_MIN)
              width = Math.max(MIN_WIDTH, avail);
            width = Math.min(width, cap);
          }

          // Compute left coordinate
          let left;
          if (side === "right") {
            left = rect.left + scrollX;
            if (left + width > vw + scrollX - margin)
              left = vw + scrollX - width - margin;
            if (left < margin + scrollX) left = margin + scrollX;
          } else {
            left = rect.right + scrollX - width;
            if (left < margin + scrollX) left = margin + scrollX;
            if (left + width > vw + scrollX - margin)
              left = vw + scrollX - width - margin;
          }

          const top = rect.bottom + scrollY + 6;

          statusDetail.style.left = left + "px";
          statusDetail.style.top = top + "px";
          statusDetail.style.width = width + "px";
          statusDetail.style.maxWidth =
            Math.min(MAX_WIDTH, vw - margin * 2) + "px";
        } catch {
          // fallback: show inline
          try {
            statusDetail.style.position = "";
            statusDetail.style.display = "block";
          } catch {
            void 0;
          }
        }
      }

      // Add professional status expansion on click
      elUpdated.addEventListener("click", (ev) => {
        try {
          ev.preventDefault();
          const expanded = elUpdated.classList.toggle("sc-status-expanded");
          elUpdated.setAttribute("aria-expanded", String(expanded));
          const statusDetail = document.getElementById("sc-status-detail");
          if (!statusDetail) return;
          if (expanded) {
            positionStatusDetail(statusDetail);
          } else {
            hideStatusDetail(statusDetail);
          }
        } catch {
          void 0;
        }
      });

      elUpdated.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          elUpdated.click();
        }
      });

      // Close status detail when clicking outside
      document.addEventListener("click", (ev) => {
        try {
          if (!elUpdated) return;
          const statusDetail = document.getElementById("sc-status-detail");
          // If click is inside the snapshot control or status detail, don't close
          if (elUpdated.contains(ev.target)) return;
          if (statusDetail && statusDetail.contains(ev.target)) return;

          // Close if currently expanded
          if (elUpdated.classList.contains("sc-status-expanded")) {
            elUpdated.classList.remove("sc-status-expanded");
            elUpdated.setAttribute("aria-expanded", "false");
            if (statusDetail) hideStatusDetail(statusDetail);
          }
        } catch {
          void 0;
        }
      });

      // Reposition while open on resize/scroll
      const repositionDebounced = debounce(() => {
        try {
          const statusDetail = document.getElementById("sc-status-detail");
          if (
            statusDetail &&
            elUpdated.classList.contains("sc-status-expanded")
          )
            positionStatusDetail(statusDetail);
        } catch {
          void 0;
        }
      }, 120);
      window.addEventListener("resize", repositionDebounced);
      window.addEventListener("scroll", repositionDebounced, { passive: true });
    }

    advApply = $("adv-apply");
    // advClear removed from markup; no element to reference
    advCount = $("adv-count");

    // Dynamic table offset: compute and set CSS variable so the table card
    // fills remaining viewport space and vertical scroll is inside the card.
    const tableWrap = document.querySelector(".table-wrap");
    function computeTableOffset() {
      if (!tableWrap) return;
      const rect = tableWrap.getBoundingClientRect();
      const top = Math.max(0, Math.round(rect.top));
      const gutter = 18; // small breathing room below filters
      const offset = top + gutter;
      // Set CSS variable (legacy) and also set inline max-height on the
      // .table-wrap so we precisely control vertical space and avoid a
      // persistent page-level scrollbar.
      document.documentElement.style.setProperty(
        "--sc-table-offset",
        offset + "px",
      );
      try {
        const available = Math.max(160, window.innerHeight - offset - 8); // keep a small bottom gap
        tableWrap.style.maxHeight = available + "px";
      } catch {
        // ignore in non-browser contexts
      }
    }
    const debouncedComputeTableOffset = debounce(computeTableOffset, 120);

    // Initial compute after layout stabilises
    setTimeout(computeTableOffset, 80);
    // Recompute on resize / orientation change
    window.addEventListener("resize", debouncedComputeTableOffset);
    window.addEventListener("orientationchange", debouncedComputeTableOffset);

    // Recompute when drawers toggle (details elements open/close)
    document
      .querySelectorAll("details.drawer")
      .forEach((d) =>
        d.addEventListener("toggle", () => setTimeout(computeTableOffset, 60)),
      );

    // Wire export buttons early
    elExport && elExport.addEventListener("click", exportCSV);
    // #sc-export-pdf is a non-toggling section heading (kept for disable-during-PDF).
    // Coverage choices are always visible in #sc-export-drawer.
    const ensureExportDrawerVisible = () => {
      const dr = $("sc-export-drawer");
      if (!dr) return;
      dr.style.display = "flex";
      dr.setAttribute("aria-hidden", "false");
      if (elExportPDF) elExportPDF.setAttribute("aria-expanded", "true");
    };
    ensureExportDrawerVisible();

    // Open export modal (accessible: manage focus and inertness)
    if (elDownload && elExportModal) {
      const setModalInert = (on) => {
        try {
          // modern browsers support inert property
          elExportModal.inert = !!on;
        } catch {
          // ignore if not supported
        }
      };

      const closeExportModal = () => {
        // If focus is inside the modal, move it back to the trigger first
        try {
          const active = document.activeElement;
          if (active && elExportModal.contains(active)) {
            if (typeof active.blur === "function") active.blur();
            elDownload.focus();
          }
        } catch {
          /* ignore focus errors */
        }
        setModalInert(true);
        elExportModal.style.display = "none";
        elExportModal.setAttribute("aria-hidden", "true");
        elDownload.setAttribute("aria-expanded", "false");
      };

      elDownload.addEventListener("click", (ev) => {
        ev.preventDefault();
        setModalInert(false);
        elExportModal.style.display = "flex";
        elExportModal.setAttribute("aria-hidden", "false");
        elDownload.setAttribute("aria-expanded", "true");
        ensureExportDrawerVisible();
        // Focus primary action if present, otherwise the close button
        setTimeout(() => {
          const primary = $("sc-export");
          if (primary) primary.focus();
          else elExportModalClose?.focus();
        }, 20);
      });

      // Close button: blur and return focus to trigger before hiding
      elExportModalClose?.addEventListener("click", (ev) => {
        ev.preventDefault();
        closeExportModal();
      });

      // click backdrop to close
      elExportModal?.addEventListener("click", (ev) => {
        if (
          ev.target &&
          ev.target.classList &&
          ev.target.classList.contains("sc-modal-backdrop")
        ) {
          closeExportModal();
        }
      });

      // escape key
      document.addEventListener("keydown", (ev) => {
        if (
          ev.key === "Escape" &&
          elExportModal &&
          elExportModal.style.display !== "none"
        ) {
          closeExportModal();
        }
      });
      // ------------- Value modal and Row modal wiring -------------
      // Toggle value columns — support either a button or checkbox input
      if (elToggleValue) {
        const bindShowValue = () => {
          // read state from input if it's a checkbox, otherwise toggle
          const isInput =
            elToggleValue.tagName === "INPUT" &&
            elToggleValue.type === "checkbox";
          if (isInput) state.showValue = !!elToggleValue.checked;
          else state.showValue = !state.showValue;
          elToggleValue.setAttribute("aria-pressed", String(!!state.showValue));
          elToggleValue.classList.toggle("active", !!state.showValue);
          // update label text when element is not a simple chip label
          try {
            if (!isInput)
              elToggleValue.textContent = state.showValue
                ? "Hide Value"
                : "Show Value";
          } catch {
            /* ignore */
          }
          // Toggle CSS class on table for better layout control
          if (elTable)
            elTable.classList.toggle("show-value", !!state.showValue);
          const tableWrap = document.querySelector(".table-wrap");
          if (tableWrap)
            tableWrap.classList.toggle("show-value", !!state.showValue);
          presentResultRows(__lastRows || []);
          // reflect state back to checkbox if needed
          if (isInput)
            elToggleValue.setAttribute(
              "aria-pressed",
              String(!!state.showValue),
            );
        };
        if (elToggleValue.tagName === "INPUT")
          elToggleValue.addEventListener("change", bindShowValue);
        else elToggleValue.addEventListener("click", bindShowValue);
      }

      // Total value pill click: open modal and compute totals when needed
      if (elTotalValue) {
        elTotalValue.addEventListener("click", async () => {
          // remember prior focus so we can restore it on close
          __lastFocusBeforeValueModal =
            document.activeElement instanceof HTMLElement
              ? document.activeElement
              : null;
          if (!elValueModal) return;
          elValueModal.style.display = "flex";
          elValueModal.setAttribute("aria-hidden", "false");
          elValueBody.textContent = "Calculating…";
          try {
            // Always fetch fresh totals & count from the server so SKU count
            // reflects database state rather than client-side cached rows.
            const filters = buildStockCheckerFiltersPayload();
            const { data, error } = await supabase.rpc("stock_checker_query", {
              p_filters: filters,
              p_page: 1,
              p_page_size: 1,
            });
            if (error) throw error;
            const totals = (data && data.totals) || null;
            // no artificial zero: a missing totals object is shown as unavailable
            const t = totals || {
              value_ik: null,
              value_kkd: null,
              value_ok: null,
              value_overall: null,
              snapshot_date: null,
            };
            // Display authoritative SKU count returned by RPC (fall back to cached rows)
            const cnt =
              (data && (data.count ?? data.total ?? null)) ??
              (Array.isArray(__lastRows) ? __lastRows.length : 0);
            const top = document.getElementById("sc-value-modal-count");
            if (top) {
              top.textContent = `Product SKUs: ${fmtInt(cnt)} nos`;
              /* Presentation (colour/weight) owned by sasv-stock-checker.css */
            }
            elValueBody.innerHTML = `
              <div>IK: <strong>${fmtINR(t.value_ik)}</strong></div>
              <div>KKD: <strong>${fmtINR(t.value_kkd)}</strong></div>
              <div>OK: <strong>${fmtINR(t.value_ok)}</strong></div>
              <div style="margin-top:8px">Overall: <strong>${fmtINR(
                t.value_overall,
              )}</strong></div>
              <div id="sc-value-origin-split" style="margin-top:6px">Manufactured: <strong>${fmtINR(
                t.value_manufactured,
              )}</strong> · Traded: <strong>${fmtINR(t.value_traded)}</strong></div>
            `;
            // Unmapped Stock card — matches other value cards; SVG-only details button opens modal
            try {
              const unmappedCard = document.createElement("div");
              unmappedCard.id = "sc-value-unmapped";
              unmappedCard.style.marginTop = "12px";
              unmappedCard.style.gridColumn = "1 / -1";
              unmappedCard.innerHTML =
                '<div style="display:flex;align-items:center;justify-content:space-between">' +
                '<div><strong style="font-weight:600">Unmapped Stock (not included above):</strong> <span id="sc-value-unmapped-amt">Calculating…</span></div>' +
                '<button type="button" class="sc-btn sc-btn-icon" aria-label="Open unmapped details" id="sc-value-unmapped-detail"' +
                ' style="background:#ecf8ef;border-radius:999px;color:#1b8a3b;padding:4px;border:1px solid rgba(27,138,59,0.12);width:28px;height:28px;display:inline-flex;align-items:center;justify-content:center;font-size:12px">' +
                '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
                '<circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="1.2" fill="none"/>' +
                '<path d="M12 8h.01" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
                '<path d="M11.5 11h1v5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
                "</svg></button></div>";
              elValueBody.appendChild(unmappedCard);

              // Update amount text asynchronously via server aggregate RPC
              (async () => {
                try {
                  const { data: agg, error: aggErr } = await supabase.rpc(
                    "unmapped_aggregate",
                    { p_filters: filters },
                  );
                  if (aggErr) throw aggErr;
                  const total = agg && (agg.total_value ?? agg.total ?? 0);
                  const amt = document.getElementById("sc-value-unmapped-amt");
                  if (amt) amt.textContent = fmtINR(total);
                } catch (e) {
                  const amt = document.getElementById("sc-value-unmapped-amt");
                  if (amt) amt.textContent = "Failed to load";
                  console.error("unmapped_aggregate RPC failed:", e);
                }
              })();

              // Wire SVG-only detail button to open modal
              const detailBtn = unmappedCard.querySelector(
                "#sc-value-unmapped-detail",
              );
              if (detailBtn) {
                detailBtn.addEventListener("click", async (ev) => {
                  ev.stopPropagation();
                  if (!elUnmappedModal) return;
                  elUnmappedModal.style.display = "flex";
                  elUnmappedModal.setAttribute("aria-hidden", "false");
                  if (elUnmappedBody) elUnmappedBody.textContent = "Loading…";
                  try {
                    const { data: rpcData, error: rpcErr } = await supabase.rpc(
                      "unmapped_rows",
                      {
                        p_filters: filters,
                        p_page: 1,
                        p_page_size: 1500,
                        p_sort_col: "item",
                        p_sort_dir: "asc",
                      },
                    );
                    if (rpcErr) throw rpcErr;
                    let rows = (rpcData && rpcData.rows) || [];
                    // local sort state for the unmapped modal (keeps export in-sync)
                    let unmappedSortCol = "tally_item_name";
                    let unmappedSortDir = "asc";
                    const totalCount =
                      (rpcData && (rpcData.count ?? 0)) || rows.length;
                    if (!Array.isArray(rows) || rows.length === 0) {
                      if (elUnmappedBody)
                        elUnmappedBody.textContent = "No unmapped stock found.";
                      if (elUnmappedCount)
                        elUnmappedCount.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center"><div>0 rows</div><div id="sc-unmapped-modal-total" style="font-weight:700">${fmtINR(0)}</div></div>`;
                      return;
                    }

                    // compute total unmapped value (prefer overall if present)
                    let unmappedTotal = 0;
                    try {
                      for (const r of rows) {
                        const v =
                          r.stock_value_overall ??
                          r.stock_value ??
                          r.stock_value_ik ??
                          0;
                        unmappedTotal += Number(v || 0);
                      }
                    } catch {
                      unmappedTotal = 0;
                    }
                    if (elUnmappedCount)
                      elUnmappedCount.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center"><div>${fmtInt(totalCount)} rows</div><div id="sc-unmapped-modal-total" style="font-weight:700">${fmtINR(unmappedTotal)}</div></div>`;

                    // Build ERP-styled toolbar (search removed by request)
                    const toolbar = document.createElement("div");
                    toolbar.className = "sc-unmapped-toolbar";
                    toolbar.innerHTML = `<div class="left"><strong class="muted">Unmapped Stock</strong></div>
                      <div class="actions">
                        <button id="sc-unmapped-export" class="sc-btn">Export CSV</button>
                      </div>`;

                    // Prepare table wrapper
                    const tableWrap = document.createElement("div");
                    tableWrap.className = "sc-unmapped-table-wrap";

                    // Canonical unmapped columns (v_unmapped_stock_today)
                    const rawKeys = Object.keys(rows[0] || {});
                    const unmappedColDefs = [
                      { key: "as_of_date", label: "AS OF DATE", cls: "col-compact" },
                      {
                        key: "tally_item_name",
                        label: "TALLY ITEM NAME",
                        cls: "col-name",
                      },
                      { key: "qty_units", label: "QTY UNITS", cls: "col-num" },
                      { key: "stock_value", label: "STOCK VALUE", cls: "col-num" },
                      {
                        key: "missing_godown_map",
                        label: "MISSING GODOWN MAP",
                        cls: "col-compact",
                      },
                      {
                        key: "missing_sku_map",
                        label: "MISSING SKU MAP",
                        cls: "col-compact",
                      },
                    ];
                    // Resolve each canonical key; allow known aliases if view/RPC differs
                    const unmappedKeyAliases = {
                      tally_item_name: ["tally_item_name", "item", "item_name"],
                      stock_value: [
                        "stock_value",
                        "stock_value_overall",
                        "value",
                      ],
                      qty_units: ["qty_units", "qty", "quantity"],
                      as_of_date: ["as_of_date", "as_of", "snapshot_date"],
                      missing_godown_map: [
                        "missing_godown_map",
                        "missing_godown",
                      ],
                      missing_sku_map: ["missing_sku_map", "missing_sku"],
                    };
                    const resolvedKeys = [];
                    const keySourceByResolved = {};
                    for (const def of unmappedColDefs) {
                      const aliases = unmappedKeyAliases[def.key] || [def.key];
                      const found = aliases.find((a) => rawKeys.includes(a));
                      if (found) {
                        resolvedKeys.push(found);
                        keySourceByResolved[found] = def.key;
                      }
                    }
                    const keys = resolvedKeys;
                    const unmappedLabelByKey = Object.fromEntries(
                      keys.map((k) => {
                        const canon = keySourceByResolved[k] || k;
                        const def = unmappedColDefs.find((d) => d.key === canon);
                        return [
                          k,
                          def?.label ||
                            String(k).replace(/_/g, " ").toUpperCase(),
                        ];
                      }),
                    );
                    const unmappedClassByKey = Object.fromEntries(
                      keys.map((k) => {
                        const canon = keySourceByResolved[k] || k;
                        const def = unmappedColDefs.find((d) => d.key === canon);
                        return [k, def?.cls || "col-compact"];
                      }),
                    );
                    const nameSortKey = keys.find(
                      (k) => (keySourceByResolved[k] || k) === "tally_item_name",
                    );
                    if (nameSortKey) unmappedSortCol = nameSortKey;

                    // Helper to format cell values by column name
                    const formatCell = (k, v) => {
                      if (v == null) return "";
                      const canon = keySourceByResolved[k] || k;
                      if (
                        canon === "missing_godown_map" ||
                        canon === "missing_sku_map"
                      ) {
                        if (v === true || v === "true" || v === "t" || v === 1)
                          return "Yes";
                        if (
                          v === false ||
                          v === "false" ||
                          v === "f" ||
                          v === 0
                        )
                          return "No";
                        return String(v);
                      }
                      if (canon === "stock_value" || /value/i.test(k))
                        return fmtINR(v);
                      if (/rate|mrp|price/i.test(k)) return fmtRate(v);
                      if (
                        canon === "qty_units" ||
                        /qty|stock|count|nos|quantity|units/i.test(k)
                      )
                        return fmtInt(v);
                      return String(v);
                    };

                    // Render function (can be reused for filtering)
                    function renderTable(rowsToRender) {
                      const table = document.createElement("table");
                      table.className = "erp-table sc-table";
                      // header
                      const thead = document.createElement("thead");
                      const trh = document.createElement("tr");
                      for (const k of keys) {
                        const th = document.createElement("th");
                        th.textContent =
                          unmappedLabelByKey[k] ||
                          String(k).replace(/_/g, " ").toUpperCase();
                        th.dataset.col = k;
                        th.className = unmappedClassByKey[k] || "col-compact";
                        // attach sort metadata and indicator
                        th.dataset.sortCol = k;
                        th.tabIndex = 0;
                        let ind = th.querySelector(".sc-sort-indicator");
                        if (!ind) {
                          ind = document.createElement("span");
                          ind.className = "sc-sort-indicator";
                          ind.setAttribute("aria-hidden", "true");
                          th.appendChild(ind);
                        }

                        const caretSvg = (dir) => {
                          if (!dir) return "";
                          if (dir === "asc") {
                            return `<svg width="12" height="12" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path fill="currentColor" d="M7.41 15.41L12 10.83l4.59 4.58L18 14l-6-6-6 6z"/></svg>`;
                          }
                          return `<svg width="12" height="12" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path fill="currentColor" d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6z"/></svg>`;
                        };

                        const updateVisual = () => {
                          th.classList.remove("sort-asc", "sort-desc");
                          const cur =
                            unmappedSortCol === k ? unmappedSortDir : "";
                          if (cur === "asc") {
                            th.classList.add("sort-asc");
                            ind.innerHTML = caretSvg("asc");
                            th.setAttribute("aria-sort", "ascending");
                          } else if (cur === "desc") {
                            th.classList.add("sort-desc");
                            ind.innerHTML = caretSvg("desc");
                            th.setAttribute("aria-sort", "descending");
                          } else {
                            ind.innerHTML = "";
                            th.setAttribute("aria-sort", "none");
                          }
                        };

                        const cycle = async (ev) => {
                          ev && ev.preventDefault && ev.preventDefault();
                          const col = k;
                          if (!col) return;
                          if (unmappedSortCol === col) {
                            if (unmappedSortDir === "asc")
                              unmappedSortDir = "desc";
                            else if (unmappedSortDir === "desc") {
                              unmappedSortCol = "";
                              unmappedSortDir = "";
                            } else {
                              unmappedSortCol = col;
                              unmappedSortDir = "asc";
                            }
                          } else {
                            unmappedSortCol = col;
                            unmappedSortDir = "asc";
                          }

                          // fetch sorted rows from server and re-render
                          try {
                            const { data: rpcData2, error: rpcErr2 } =
                              await supabase.rpc("unmapped_rows", {
                                p_filters: filters,
                                p_page: 1,
                                p_page_size: 1500,
                                p_sort_col: unmappedSortCol || null,
                                p_sort_dir: unmappedSortDir || null,
                              });
                            if (rpcErr2) throw rpcErr2;
                            rows = (rpcData2 && rpcData2.rows) || [];
                            const totalCount2 =
                              (rpcData2 && (rpcData2.count ?? 0)) ||
                              rows.length;
                            // recompute unmapped total
                            let unmappedTotal2 = 0;
                            try {
                              for (const r of rows) {
                                const v =
                                  r.stock_value_overall ??
                                  r.stock_value ??
                                  r.stock_value_ik ??
                                  0;
                                unmappedTotal2 += Number(v || 0);
                              }
                            } catch {
                              unmappedTotal2 = 0;
                            }
                            if (elUnmappedCount)
                              elUnmappedCount.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center"><div>${fmtInt(totalCount2)} rows</div><div id="sc-unmapped-modal-total" style="font-weight:700">${fmtINR(unmappedTotal2)}</div></div>`;
                            renderTable(rows);
                          } catch (err) {
                            console.error(
                              "Failed to fetch sorted unmapped rows:",
                              err,
                            );
                          }
                          // update visuals for all header cells after state change
                          Array.from(trh.querySelectorAll("th")).forEach(
                            (tth) => {
                              try {
                                const indEl =
                                  tth.querySelector(".sc-sort-indicator");
                                const c = tth.dataset.sortCol || "";
                                if (indEl) {
                                  if (
                                    unmappedSortCol === c &&
                                    unmappedSortDir
                                  ) {
                                    indEl.innerHTML = caretSvg(
                                      unmappedSortDir === "desc"
                                        ? "desc"
                                        : "asc",
                                    );
                                    tth.classList.add(
                                      unmappedSortDir === "desc"
                                        ? "sort-desc"
                                        : "sort-asc",
                                    );
                                    tth.setAttribute(
                                      "aria-sort",
                                      unmappedSortDir === "desc"
                                        ? "descending"
                                        : "ascending",
                                    );
                                  } else {
                                    indEl.innerHTML = "";
                                    tth.classList.remove(
                                      "sort-asc",
                                      "sort-desc",
                                    );
                                    tth.setAttribute("aria-sort", "none");
                                  }
                                }
                              } catch {
                                void 0;
                              }
                            },
                          );
                        };

                        th.addEventListener("click", cycle);
                        th.addEventListener("keydown", (ev) => {
                          if (ev.key === "Enter" || ev.key === " ") cycle(ev);
                        });
                        updateVisual();
                        trh.appendChild(th);
                      }
                      thead.appendChild(trh);
                      table.appendChild(thead);
                      // body
                      const tbody = document.createElement("tbody");
                      for (const r of rowsToRender) {
                        const tr = document.createElement("tr");
                        for (const k of keys) {
                          const td = document.createElement("td");
                          td.dataset.col = k;
                          td.className = unmappedClassByKey[k] || "col-compact";
                          const raw = r[k];
                          const formatted = formatCell(k, raw);
                          const canon = keySourceByResolved[k] || k;
                          if (
                            canon === "stock_value" ||
                            canon === "qty_units" ||
                            /value|rate|mrp|qty|units/i.test(k)
                          ) {
                            td.innerHTML = `<span class="num">${escapeHtml(formatted)}</span>`;
                          } else if (canon === "tally_item_name") {
                            td.innerHTML = `<span class="sc-unmapped-item">${escapeHtml(formatted)}</span>`;
                          } else if (
                            canon === "missing_godown_map" ||
                            canon === "missing_sku_map"
                          ) {
                            td.innerHTML = `<span class="sc-unmapped-flag">${escapeHtml(formatted)}</span>`;
                          } else {
                            td.textContent = formatted;
                          }
                          tr.appendChild(td);
                        }
                        tbody.appendChild(tr);
                      }
                      table.appendChild(tbody);
                      // clear and append
                      tableWrap.innerHTML = "";
                      tableWrap.appendChild(table);
                    }

                    // Initialize content
                    if (elUnmappedBody) {
                      elUnmappedBody.innerHTML = "";
                      elUnmappedBody.appendChild(toolbar);
                      elUnmappedBody.appendChild(tableWrap);
                    }
                    renderTable(rows);

                    // Search input removed; client-side free-text filtering disabled.

                    // Wire export CSV — uses current `rows` (keeps current sort)
                    const exp = document.getElementById("sc-unmapped-export");
                    if (exp) {
                      exp.addEventListener("click", () => {
                        try {
                          const lines = [
                            keys
                              .map((k) =>
                                csvEscape(
                                  unmappedLabelByKey[k] ||
                                    String(k).replace(/_/g, " ").toUpperCase(),
                                ),
                              )
                              .join(","),
                          ];
                          for (const r of rows) {
                            const row = keys.map((k) => csvEscape(r[k]));
                            lines.push(row.join(","));
                          }
                          const csv = lines.join("\n");
                          const blob = new Blob([csv], {
                            type: "text/csv;charset=utf-8;",
                          });
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement("a");
                          a.href = url;
                          a.download = `unmapped_stock_${new Date().toISOString().slice(0, 10)}.csv`;
                          document.body.appendChild(a);
                          a.click();
                          a.remove();
                          URL.revokeObjectURL(url);
                        } catch (e) {
                          console.error("Export failed", e);
                        }
                      });
                    }
                  } catch (err) {
                    if (elUnmappedBody)
                      elUnmappedBody.textContent =
                        "Failed to load unmapped stock.";
                    console.error(
                      "Failed to fetch v_unmapped_stock_today rows:",
                      err,
                    );
                  }
                });
              }
            } catch {
              /* ignore UI placement errors */
            }
            if (elValueSnapshot)
              elValueSnapshot.textContent = t.snapshot_date
                ? `Snapshot: ${new Date(t.snapshot_date).toLocaleString()}`
                : "";
          } catch (err) {
            console.error(err);
            elValueBody.textContent = "Failed to compute totals.";
          }
        });

        // Close handlers: close button, backdrop click, escape
        elValueModalClose?.addEventListener("click", (ev) => {
          ev.preventDefault();
          closeValueModal();
        });
        elValueModal?.addEventListener("click", (ev) => {
          if (
            ev.target &&
            ev.target.classList &&
            ev.target.classList.contains("sc-modal-backdrop")
          )
            closeValueModal();
        });
        document.addEventListener("keydown", (ev) => {
          if (
            ev.key === "Escape" &&
            elValueModal &&
            elValueModal.style.display !== "none"
          )
            closeValueModal();
        });

        // Close function for unmapped modal
        function closeUnmappedModal() {
          if (!elUnmappedModal) return;
          try {
            const active = document.activeElement;
            if (
              active &&
              elUnmappedModal.contains(active) &&
              typeof active.blur === "function"
            )
              active.blur();
          } catch {
            void 0;
          }
          elUnmappedModal.style.display = "none";
          elUnmappedModal.setAttribute("aria-hidden", "true");
          try {
            const trigger = document.getElementById("sc-value-unmapped-detail");
            if (trigger && typeof trigger.focus === "function") trigger.focus();
            else elTotalValue?.focus?.();
          } catch {
            void 0;
          }
        }

        // Unmapped modal close handlers
        elUnmappedModalClose?.addEventListener("click", (ev) => {
          ev.preventDefault();
          closeUnmappedModal();
        });
        elUnmappedModal?.addEventListener("click", (ev) => {
          if (
            ev.target &&
            ev.target.classList &&
            ev.target.classList.contains("sc-modal-backdrop")
          )
            closeUnmappedModal();
        });
        document.addEventListener("keydown", (ev) => {
          if (
            ev.key === "Escape" &&
            elUnmappedModal &&
            elUnmappedModal.style.display !== "none"
          )
            closeUnmappedModal();
        });
      }

      // Row modal close / backdrop / escape
      function closeRowModal() {
        if (!elRowModal) return;
        try {
          // if a descendant still has focus, blur it first to avoid aria-hidden on focused element
          const active = document.activeElement;
          if (
            active &&
            elRowModal.contains(active) &&
            typeof active.blur === "function"
          )
            active.blur();
        } catch {
          void 0;
        }
        elRowModal.style.display = "none";
        elRowModal.setAttribute("aria-hidden", "true");
        unlockRowModalPageScroll();
        try {
          if (
            __lastFocusBeforeRowModal &&
            typeof __lastFocusBeforeRowModal.focus === "function"
          ) {
            __lastFocusBeforeRowModal.focus();
          } else {
            // fallback: focus table body or count pill
            elBody?.focus?.();
            elCount?.focus?.();
          }
        } catch {
          void 0;
        }
        __lastFocusBeforeRowModal = null;
      }
      elRowModalClose?.addEventListener("click", (ev) => {
        ev.preventDefault();
        closeRowModal();
      });
      elRowModal?.addEventListener("click", (ev) => {
        if (
          ev.target &&
          ev.target.classList &&
          ev.target.classList.contains("sc-modal-backdrop")
        )
          closeRowModal();
      });
      document.addEventListener("keydown", (ev) => {
        if (
          ev.key === "Escape" &&
          elRowModal &&
          elRowModal.style.display !== "none"
        )
          closeRowModal();
      });

      // Value modal close / backdrop / escape
      function closeValueModal() {
        if (!elValueModal) return;
        try {
          const active = document.activeElement;
          if (
            active &&
            elValueModal.contains(active) &&
            typeof active.blur === "function"
          )
            active.blur();
        } catch {
          void 0;
        }
        elValueModal.style.display = "none";
        elValueModal.setAttribute("aria-hidden", "true");
        try {
          if (
            __lastFocusBeforeValueModal &&
            typeof __lastFocusBeforeValueModal.focus === "function"
          ) {
            __lastFocusBeforeValueModal.focus();
          } else {
            elTotalValue?.focus?.();
          }
        } catch {
          void 0;
        }
        __lastFocusBeforeValueModal = null;
      }
      elValueModalClose?.addEventListener("click", (ev) => {
        ev.preventDefault();
        closeValueModal();
      });
      elValueModal?.addEventListener("click", (ev) => {
        if (
          ev.target &&
          ev.target.classList &&
          ev.target.classList.contains("sc-modal-backdrop")
        )
          closeValueModal();
      });
      document.addEventListener("keydown", (ev) => {
        if (
          ev.key === "Escape" &&
          elValueModal &&
          elValueModal.style.display !== "none"
        )
          closeValueModal();
      });
      // Filters modal: move filters into a centered modal to save space on demand
      elFiltersBtn = $("sc-filters-btn");
      elFiltersModal = $("sc-filters-modal");
      elFiltersModalClose = $("sc-filters-modal-close");
      elFiltersModalBody = $("sc-filters-modal-body");
      elFiltersApply = $("sc-filters-apply");
      elFiltersCancel = $("sc-filters-cancel");

      // Will be set to close function when modal wiring happens (assigned to outer-scoped variable)
      // closeFiltersModalFn declared in outer scope above

      const filterNodeIds = [
        "sc-filters",
        "drawer-classification",
        "drawer-advanced",
      ];
      window.__origFilterPlacement = window.__origFilterPlacement || {};

      function moveFiltersToModal() {
        if (!elFiltersModalBody) return;
        filterNodeIds.forEach((id) => {
          const el = $(id);
          if (!el) return;
          // remember original parent and nextSibling for precise restore
          if (!window.__origFilterPlacement[id]) {
            window.__origFilterPlacement[id] = {
              parent: el.parentNode,
              nextSibling: el.nextSibling,
            };
          }
          elFiltersModalBody.appendChild(el);
        });
        // recompute table offset since top layout changed
        try {
          if (typeof debouncedComputeTableOffset === "function")
            debouncedComputeTableOffset();
        } catch {
          void 0;
        }
      }

      function restoreFiltersFromModal() {
        filterNodeIds.forEach((id) => {
          const el = $(id);
          const orig = window.__origFilterPlacement[id];
          if (!el || !orig || !orig.parent) return;
          // If the original nextSibling is still present append before it,
          // otherwise append to the original parent.
          try {
            if (
              orig.nextSibling &&
              orig.nextSibling.parentNode === orig.parent
            ) {
              orig.parent.insertBefore(el, orig.nextSibling);
            } else {
              orig.parent.appendChild(el);
            }
          } catch {
            // best-effort: try append
            try {
              orig.parent.appendChild(el);
            } catch {
              void 0;
            }
          }
          delete window.__origFilterPlacement[id];
        });
        try {
          if (typeof debouncedComputeTableOffset === "function")
            debouncedComputeTableOffset();
        } catch {
          void 0;
        }
      }

      if (elFiltersBtn && elFiltersModal) {
        const setFiltersModalInert = (on) => {
          try {
            elFiltersModal.inert = !!on;
          } catch {
            void 0;
          }
        };

        elFiltersBtn.addEventListener("click", (ev) => {
          ev.preventDefault();
          // Move filters into the modal and open it
          moveFiltersToModal();
          // ensure Reset button state reflects current filters
          try {
            updateFiltersButtonState();
          } catch {
            void 0;
          }
          setFiltersModalInert(false);
          elFiltersModal.style.display = "flex";
          elFiltersModal.setAttribute("aria-hidden", "false");
          setTimeout(() => {
            const first =
              $("sc-item") ||
              elFiltersModalBody.querySelector("input,select,button");
            if (first && typeof first.focus === "function") first.focus();
          }, 20);
        });

        const closeFiltersModal = () => {
          // If focus is inside, blur then return focus to trigger
          try {
            const active = document.activeElement;
            if (active && elFiltersModal.contains(active)) {
              if (typeof active.blur === "function") active.blur();
              elFiltersBtn.focus();
            }
          } catch {
            void 0;
          }
          // restore filters to original position
          restoreFiltersFromModal();
          setFiltersModalInert(true);
          elFiltersModal.style.display = "none";
          elFiltersModal.setAttribute("aria-hidden", "true");
        };

        // expose for other handlers (quick chips) to close modal
        try {
          closeFiltersModalFn = closeFiltersModal;
        } catch {
          void 0;
        }

        elFiltersModalClose?.addEventListener("click", (ev) => {
          ev.preventDefault();
          closeFiltersModal();
        });

        elFiltersCancel?.addEventListener("click", (ev) => {
          ev.preventDefault();
          closeFiltersModal();
        });

        elFiltersModal?.addEventListener("click", (ev) => {
          if (
            ev.target &&
            ev.target.classList &&
            ev.target.classList.contains("sc-modal-backdrop")
          ) {
            closeFiltersModal();
          }
        });

        elFiltersApply?.addEventListener("click", (ev) => {
          ev.preventDefault();
          // move filters back then apply
          restoreFiltersFromModal();
          // read advanced state (was previously done by inner advApply)
          try {
            readAdvancedState();
            const n = countAdvancedActive();
            if (advCount) {
              if (n > 0) {
                advCount.style.display = "";
                advCount.textContent = `Advanced • ${n}`;
              } else {
                advCount.style.display = "none";
              }
            }
          } catch {
            void 0;
          }
          setFiltersModalInert(true);
          elFiltersModal.style.display = "none";
          elFiltersModal.setAttribute("aria-hidden", "true");
          elFiltersBtn.focus();
          page = 1;
          runQuery();
        });

        document.addEventListener("keydown", (ev) => {
          if (
            ev.key === "Escape" &&
            elFiltersModal &&
            elFiltersModal.style.display !== "none"
          ) {
            closeFiltersModal();
          }
        });
        // Ensure Reset button also closes the filters modal after clearing.
        // Use a deferred call so `clearAll()` (other listener) runs first.
        elClear &&
          elClear.addEventListener("click", () => {
            setTimeout(() => {
              try {
                if (elFiltersModal && elFiltersModal.style.display !== "none")
                  closeFiltersModal();
              } catch {
                try {
                  // best-effort fallback
                  restoreFiltersFromModal();
                  if (elFiltersModal) {
                    elFiltersModal.style.display = "none";
                    elFiltersModal.setAttribute("aria-hidden", "true");
                  }
                } catch {
                  void 0;
                }
              }
            }, 0);
          });
      }
    }
    // wire drawer buttons if present
    const drGod = $("sc-export-godowns");
    const drReg = $("sc-export-region");
    const drHO = $("sc-export-ho");
    if (Object.keys(window.__origFilterPlacement || {}).length === 0)
      runQuery();
    if (drGod)
      drGod.addEventListener("click", async () => {
        try {
          await exportCoveragePDF();
        } finally {
          const d = $("sc-export-drawer");
          if (d) {
            d.style.display = "flex";
            d.setAttribute("aria-hidden", "false");
            elExportPDF?.setAttribute("aria-expanded", "true");
          }
        }
      });
    if (drReg)
      drReg.addEventListener("click", async () => {
        try {
          await exportCoveragePDFRegion();
        } finally {
          const d = $("sc-export-drawer");
          if (d) {
            d.style.display = "flex";
            d.setAttribute("aria-hidden", "false");
            elExportPDF?.setAttribute("aria-expanded", "true");
          }
        }
      });
    if (drHO)
      drHO.addEventListener("click", async () => {
        try {
          await exportCoveragePDFHODepot();
        } finally {
          const d = $("sc-export-drawer");
          if (d) {
            d.style.display = "flex";
            d.setAttribute("aria-hidden", "false");
            elExportPDF?.setAttribute("aria-expanded", "true");
          }
        }
      });

    // Explode controls (show/hide full groups). No persistence; default collapsed.
    const btnExplodeStock = $("explode-stock");
    const btnExplodeDemand = $("explode-demand");
    const btnExplodeMos = $("explode-mos");
    const tbl = $("sc-table");
    // Drawer toggle button: keep details accessible via button
    const btnExplodeDetails = $("explode-details-btn");
    const explodeModal = $("sc-explode-modal");
    const explodeModalClose = $("sc-explode-modal-close");
    let __lastFocusBeforeExplodeModal = null;
    if (btnExplodeDetails && explodeModal) {
      btnExplodeDetails.addEventListener("click", () => {
        __lastFocusBeforeExplodeModal =
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        explodeModal.style.display = "flex";
        explodeModal.setAttribute("aria-hidden", "false");
        // focus first checkbox inside modal for keyboard users
        explodeModal
          .querySelector(".explode-controls input[type=checkbox]")
          ?.focus();
      });
    }

    // Mobile-only Select mode toggle — bind to the static button in HTML
    try {
      const btnMobileSelect = document.getElementById(
        "sc-mobile-select-toggle",
      );
      if (btnMobileSelect) {
        // Use both click and touchend for reliable iPhone/PWA toggle
        const handleSelectToggle = (ev) => {
          try {
            ev.preventDefault();
          } catch {
            /* ignore */
          }
          const now = btnMobileSelect.getAttribute("aria-pressed") === "true";
          setMobileSelectMode(!now);
        };
        btnMobileSelect.addEventListener("click", handleSelectToggle, {
          passive: false,
        });
      }
    } catch {
      /* ignore */
    }

    try {
      if (typeof scNarrowMedia.addEventListener === "function") {
        scNarrowMedia.addEventListener("change", onScNarrowMediaChange);
      } else if (typeof scNarrowMedia.addListener === "function") {
        scNarrowMedia.addListener(onScNarrowMediaChange);
      }
    } catch {
      void 0;
    }

    function closeExplodeModal() {
      try {
        const active = document.activeElement;
        if (active && typeof active.blur === "function") active.blur();
      } catch {
        void 0;
      }
      if (explodeModal) {
        explodeModal.style.display = "none";
        explodeModal.setAttribute("aria-hidden", "true");
      }
      try {
        if (
          __lastFocusBeforeExplodeModal &&
          typeof __lastFocusBeforeExplodeModal.focus === "function"
        ) {
          __lastFocusBeforeExplodeModal.focus();
        } else {
          btnExplodeDetails?.focus?.();
        }
      } catch {
        void 0;
      }
      __lastFocusBeforeExplodeModal = null;
    }
    explodeModalClose?.addEventListener("click", (ev) => {
      ev.preventDefault();
      closeExplodeModal();
    });
    explodeModal?.addEventListener("click", (ev) => {
      if (
        ev.target &&
        ev.target.classList &&
        ev.target.classList.contains("sc-modal-backdrop")
      )
        closeExplodeModal();
    });
    document.addEventListener("keydown", (ev) => {
      if (
        ev.key === "Escape" &&
        explodeModal &&
        explodeModal.style.display !== "none"
      )
        closeExplodeModal();
    });

    function toggleExplode(btn, cls) {
      if (!btn || !tbl) return;
      const isInput = btn.tagName === "INPUT" && btn.type === "checkbox";
      let next;
      if (isInput) {
        // for checkbox inputs the checked property reflects the new state
        next = !!btn.checked;
        btn.setAttribute("aria-pressed", String(next));
        btn.classList.toggle("is-active", next);
      } else {
        const now = btn.getAttribute("aria-pressed") === "true";
        next = !now;
        btn.setAttribute("aria-pressed", String(next));
        btn.classList.toggle("is-active", next);
      }
      if (next) tbl.classList.add(cls);
      else tbl.classList.remove(cls);
      // Adjust table offset after layout changes so the table height stays
      // within the viewport. Use a small timeout to let CSS class changes settle.
      setTimeout(() => {
        try {
          // debouncedComputeTableOffset may be available from init; prefer it
          if (typeof debouncedComputeTableOffset === "function")
            debouncedComputeTableOffset();
          else if (typeof computeTableOffset === "function")
            computeTableOffset();
        } catch {
          /* ignore */
        }
      }, 60);
      // Update drawer button appearance when any explode option is active
      try {
        updateExplodeButtonState();
      } catch {
        /* ignore */
      }
    }

    function updateExplodeButtonState() {
      try {
        const els = [
          btnExplodeStock,
          btnExplodeDemand,
          btnExplodeMos,
          $("toggle-value"),
        ];
        const any = els.some((el) => {
          if (!el) return false;
          if (el.tagName === "INPUT" && el.type === "checkbox")
            return !!el.checked;
          return el.getAttribute("aria-pressed") === "true";
        });
        if (btnExplodeDetails)
          btnExplodeDetails.classList.toggle("filters-active", any);
      } catch {
        /* ignore */
      }
    }

    btnExplodeStock &&
      (function () {
        if (btnExplodeStock.tagName === "INPUT")
          btnExplodeStock.addEventListener("change", () =>
            toggleExplode(btnExplodeStock, "explode-stock-active"),
          );
        else
          btnExplodeStock.addEventListener("click", () =>
            toggleExplode(btnExplodeStock, "explode-stock-active"),
          );
      })();
    btnExplodeDemand &&
      (function () {
        if (btnExplodeDemand.tagName === "INPUT")
          btnExplodeDemand.addEventListener("change", () =>
            toggleExplode(btnExplodeDemand, "explode-demand-active"),
          );
        else
          btnExplodeDemand.addEventListener("click", () =>
            toggleExplode(btnExplodeDemand, "explode-demand-active"),
          );
      })();
    btnExplodeMos &&
      (function () {
        if (btnExplodeMos.tagName === "INPUT")
          btnExplodeMos.addEventListener("change", () =>
            toggleExplode(btnExplodeMos, "explode-mos-active"),
          );
        else
          btnExplodeMos.addEventListener("click", () =>
            toggleExplode(btnExplodeMos, "explode-mos-active"),
          );
      })();

    // Ensure drawer button reflects any initial state
    try {
      updateExplodeButtonState();
    } catch {
      /* ignore */
    }

    // Infinite scroll (replaces Prev/Next paginator)
    try {
      wireInfiniteScroll();
    } catch {
      void 0;
    }

    // Navigation — canonical HOME glyph via ui-icons / mountModuleHome
    if (elHome) mountModuleHome(elHome); // click handled by the canonical delegated HOME binder
    elClear && elClear.addEventListener("click", clearAll);

    // Primary filters
    if (elPackSize) {
      elPackSize.addEventListener("input", () => {
        // Enforce digits-only for pack size (handles typing and paste)
        const raw = elPackSize.value || "";
        const cleaned = raw.replace(/[^0-9]/g, "");
        if (cleaned !== raw) {
          // attempt to preserve caret position
          const delta = raw.length - cleaned.length;
          const caret = (elPackSize.selectionStart || 0) - delta;
          elPackSize.value = cleaned;
          try {
            elPackSize.setSelectionRange(caret, caret);
          } catch {
            void 0;
          }
        }
        state.pack_size = (elPackSize.value || "").trim();
        autoFillUOM();
        page = 1;
        runQuery();
      });
      // show/hide packsize clear button
      if (elPackClearBtn) {
        const toggle = () => {
          elPackClearBtn.style.display = elPackSize.value ? "flex" : "none";
        };
        elPackSize.addEventListener("input", toggle);
        elPackClearBtn.addEventListener("click", () => {
          elPackSize.value = "";
          state.pack_size = "";
          elPackClearBtn.style.display = "none";
          autoFillUOM();
          page = 1;
          runQuery();
          elPackSize.focus();
        });
        // init visibility
        toggle();
      }
    }

    // Item clear button wiring
    if (elItemSel && elItemClearBtn) {
      const toggleIt = () => {
        elItemClearBtn.style.display = elItemSel.value ? "flex" : "none";
      };
      elItemSel.addEventListener("input", toggleIt);
      elItemClearBtn.addEventListener("click", () => {
        if (typeof elItemSel._clear === "function") elItemSel._clear();
        else elItemSel.value = "";
        selectedProductId = "";
        // ensure UOM is cleared when item is cleared
        autoFillUOM();
        elItemClearBtn.style.display = "none";
        page = 1;
        runQuery();
        elItemSel.focus();
      });
      // init visibility
      toggleIt();
    }

    if (elQfMosLt3) {
      elQfMosLt3.addEventListener("click", () => {
        toggleChip(elQfMosLt3, "mosLt3");
        try {
          if (typeof closeFiltersModalFn === "function") closeFiltersModalFn();
        } catch {
          void 0;
        }
      });
      setChip(elQfMosLt3, state.quick.mosLt3 === true);
    }
    if (elQfRaso) {
      elQfRaso.addEventListener("click", () => {
        toggleChip(elQfRaso, "raso");
        try {
          if (typeof closeFiltersModalFn === "function") closeFiltersModalFn();
        } catch {
          void 0;
        }
      });
      setChip(elQfRaso, state.quick.raso === true);
    }
    if (elQfCapsTabs) {
      elQfCapsTabs.addEventListener("click", async () => {
        console.debug && console.debug("qf-capstabs clicked");
        // compute next state and update visual + state
        const now = elQfCapsTabs.getAttribute("aria-pressed") === "true";
        const next = !now;
        setChip(elQfCapsTabs, next);
        state.quick = state.quick || {};
        state.quick.capsTabs = next;
        try {
          await applyCapsTabsPreset(next);
        } catch (err) {
          console.error(err);
          setMsg("Failed to apply Caps/Tabs preset");
        }
        page = 1;
        try {
          if (typeof closeFiltersModalFn === "function") closeFiltersModalFn();
        } catch {
          void 0;
        }
        await runQuery();
      });
      setChip(elQfCapsTabs, state.quick.capsTabs === true);
    }
    if (elQfSamples) {
      elQfSamples.addEventListener("click", () => {
        toggleChip(elQfSamples, "samples");
        try {
          if (typeof closeFiltersModalFn === "function") closeFiltersModalFn();
        } catch {
          void 0;
        }
      });
      setChip(elQfSamples, state.quick.samples === true);
    }
    {
      const elOrigin = $("sc-origin");
      if (elOrigin) {
        elOrigin.value = state.origin || "all";
        elOrigin.addEventListener("change", () => {
          state.origin = elOrigin.value === "traded" || elOrigin.value === "manufactured" ? elOrigin.value : "all";
          page = 1;
          runQuery(); // superseded in-flight responses are discarded by the generation guard in runQuery
        });
      }
    }

    wireClassificationFilters();
    await populateDrawerClassificationFilters();
    await populateAdvancedExclusions();
    initItemAutocomplete();
    wireAdvanced();

    // Attach column header sorting handlers (client-side)
    try {
      attachHeaderSorting();
      attachMobileSorting();
    } catch {
      void 0;
    }

    updateStockSnapshotLabel();
    await runQuery();
  } catch (err) {
    console.error(err);
    setMsg(err.message || String(err));
  }
}

/* ───────────────────── Tom Select (Item) ───────────────────── */
function initItemAutocomplete() {
  if (!elItemSel) return;

  const listEl = document.getElementById("sc-item-list");
  let q = "";
  let loading = false;
  let pageNo = 1;
  let hasMore = false;
  let items = [];
  let activeIndex = -1;

  function clearList() {
    if (!listEl) return;
    listEl.innerHTML = "";
    listEl.hidden = true;
    items = [];
    pageNo = 1;
    hasMore = false;
    activeIndex = -1;
  }

  async function fetchPage(query, page) {
    loading = true;
    try {
      const from = (page - 1) * PAGE_SIZE;
      const to = page * PAGE_SIZE - 1;
      const { data, error } = await supabase
        .from("products")
        .select("id,item")
        .ilike("item", `%${query}%`)
        .order("item", { ascending: true })
        .range(from, to);
      if (error) {
        console.error("Item load failed:", error.message);
        return [];
      }
      return data || [];
    } finally {
      loading = false;
    }
  }

  function render() {
    if (!listEl) return;
    let html = "";
    if ((items || []).length > 0) {
      html = items
        .map(
          (it, idx) =>
            `<div class="ac-item" role="option" data-id="${escapeHtml(
              it.id,
            )}" data-idx="${idx}" aria-selected="${
              idx === activeIndex
            }">${escapeHtml(it.item)}</div>`,
        )
        .join("");
    } else if (loading) {
      html = `<div class="ac-loading"><span class="ac-spinner" aria-hidden="true"></span><span>Loading…</span></div>`;
    } else if (q) {
      html = `<div class="ac-item" role="option" aria-selected="false">No results for "${escapeHtml(
        q,
      )}"</div>`;
    }
    listEl.innerHTML = html;
    listEl.hidden = !loading && !(items || []).length && !q;
  }

  async function loadMore() {
    if (loading || (!hasMore && pageNo > 1 && items.length > 0)) return;
    const data = await fetchPage(q, pageNo);
    if (data.length) {
      items = items.concat(data);
      hasMore = data.length === PAGE_SIZE;
      pageNo += 1;
    } else {
      hasMore = false;
    }
    render();
  }

  const doSearch = debounce(async (term) => {
    q = String(term || "").trim();
    items = [];
    pageNo = 1;
    hasMore = false;
    activeIndex = -1;
    if (!q) {
      clearList();
      return;
    }
    // load first page
    const data = await fetchPage(q, pageNo);
    items = data || [];
    hasMore = (data || []).length === PAGE_SIZE;
    pageNo = 2;
    render();
  }, 220);

  // input handlers
  elItemSel.addEventListener("input", (ev) => {
    const v = ev.target.value;
    doSearch(v);
    // If user cleared the field by typing (or via other means), ensure
    // selectedProductId is cleared and the main table is restored.
    if (!v || !String(v).trim()) {
      if (selectedProductId) selectedProductId = "";
      page = 1;
      runQuery();
    }
  });

  // Backspace acts as a full-clear shortcut: clear the field immediately
  // and restore the unfiltered table (prevents letter-by-letter editing
  // from leaving filters partially applied).
  elItemSel.addEventListener("keydown", (ev) => {
    try {
      if (ev.key === "Backspace" && elItemSel.value && elItemSel.value.length) {
        ev.preventDefault();
        elItemSel.value = "";
        selectedProductId = "";
        clearList();
        page = 1;
        runQuery();
      }
    } catch {
      /* ignore */
    }
  });

  elItemSel.addEventListener("focus", () => {
    if (items.length) {
      document.getElementById("sc-item-list").hidden = false;
    }
  });

  elItemSel.addEventListener("keydown", (ev) => {
    const list = listEl;
    if (!list) return;
    const visibleItems = list.querySelectorAll(".ac-item[role=option]");
    if (ev.key === "ArrowDown") {
      ev.preventDefault();
      activeIndex = Math.min(activeIndex + 1, visibleItems.length - 1);
      scrollIntoViewIfNeeded(visibleItems[activeIndex]);
      render();
    } else if (ev.key === "ArrowUp") {
      ev.preventDefault();
      activeIndex = Math.max(activeIndex - 1, 0);
      scrollIntoViewIfNeeded(visibleItems[activeIndex]);
      render();
    } else if (ev.key === "Enter") {
      if (activeIndex >= 0 && visibleItems[activeIndex]) {
        ev.preventDefault();
        const el = visibleItems[activeIndex];
        selectItem(el.dataset.id, el.textContent || el.innerText);
      }
    } else if (ev.key === "Escape") {
      clearList();
    }
  });

  function scrollIntoViewIfNeeded(el) {
    if (!el) return;
    const p = el.parentElement;
    const r = el.getBoundingClientRect();
    const pr = p.getBoundingClientRect();
    if (r.top < pr.top) p.scrollTop -= pr.top - r.top + 6;
    else if (r.bottom > pr.bottom) p.scrollTop += r.bottom - pr.bottom + 6;
  }

  listEl?.addEventListener("click", (ev) => {
    const it = ev.target.closest(".ac-item");
    if (!it) return;
    selectItem(it.dataset.id, it.textContent || it.innerText);
  });

  listEl?.addEventListener(
    "scroll",
    debounce(() => {
      if (!listEl) return;
      const nearBottom =
        listEl.scrollTop + listEl.clientHeight >= listEl.scrollHeight - 40;
      if (nearBottom && hasMore && !loading) {
        loadMore();
      }
    }, 120),
  );

  function selectItem(id, label) {
    selectedProductId = id || "";
    elItemSel.value = label || "";
    clearList();
    page = 1;
    runQuery();
    if (state.pack_size) autoFillUOM();
    setTimeout(() => {
      elPackSize?.focus();
      elPackSize?.select();
    }, 0);
  }

  // click outside closes
  document.addEventListener("click", (ev) => {
    if (!elItemSel) return;
    if (ev.target === elItemSel || ev.target.closest?.(".autocomplete")) return;
    clearList();
  });

  // expose a small API on element for clearing if other code expects it
  elItemSel._clear = () => {
    elItemSel.value = "";
    selectedProductId = "";
    clearList();
  };
}

/* ─────────────────── Classification filters ─────────────────── */
function wireClassificationFilters() {
  if (!drawerCat || !drawerSubcat || !drawerPgroup || !drawerSgroup) return;

  // (resetBelow helper removed — unused; classification listeners are wired
  // in populateDrawerClassificationFilters() to avoid duplicate bindings)
  // Classification listeners are wired in populateDrawerClassificationFilters()
  // to avoid duplicate bindings. This function exists for backward
  // compatibility and intentionally does not attach change handlers here.
}

// Populate and wire up classification filters in the drawer
async function populateDrawerClassificationFilters() {
  if (!drawerCat || !drawerSubcat || !drawerPgroup || !drawerSgroup) return;
  function fillSelect(select, rows, valueKey, labelKey) {
    select.innerHTML = '<option value="">All</option>';
    (rows || []).forEach((row) => {
      const opt = document.createElement("option");
      opt.value = row[valueKey];
      opt.textContent = row[labelKey];
      select.appendChild(opt);
    });
  }

  // Build a checkbox-dropdown UI that mirrors a hidden <select multiple>
  function buildMultiFromSelect(selectId, listId, buttonText) {
    const sel = document.getElementById(selectId);
    const list = document.getElementById(listId);
    if (!sel || !list) return;

    // render header with bulk action controls
    list.innerHTML = "";
    const hdr = document.createElement("div");
    hdr.className = "mc-header";
    const hdrTitle = document.createElement("div");
    hdrTitle.className = "mc-title";
    hdrTitle.textContent = buttonText || "";

    const hdrActions = document.createElement("div");
    hdrActions.className = "mc-actions";

    const btnAll = document.createElement("button");
    btnAll.type = "button";
    btnAll.className = "mc-bulk-btn";
    btnAll.textContent = "All";

    const btnNone = document.createElement("button");
    btnNone.type = "button";
    btnNone.className = "mc-bulk-btn";
    btnNone.textContent = "None";

    const btnInvert = document.createElement("button");
    btnInvert.type = "button";
    btnInvert.className = "mc-bulk-btn";
    btnInvert.textContent = "Invert";

    const hdrClose = document.createElement("button");
    hdrClose.type = "button";
    hdrClose.className = "mc-close-btn";
    hdrClose.textContent = "✕";
    hdrClose.addEventListener("click", (ev) => {
      ev.stopPropagation();
      list.hidden = true;
    });

    hdrActions.appendChild(btnAll);
    hdrActions.appendChild(btnNone);
    hdrActions.appendChild(btnInvert);
    hdrActions.appendChild(hdrClose);

    hdr.appendChild(hdrTitle);
    hdr.appendChild(hdrActions);
    list.appendChild(hdr);

    // helper to parse underlying ids from option.dataset.ids
    const getUnderlyingIds = (opt) => {
      try {
        const arr = JSON.parse(opt.dataset.ids || "[]");
        return Array.isArray(arr) ? arr.map(String) : [];
      } catch {
        return [];
      }
    };

    // ensure a Set of raw selected ids exists on the hidden select
    if (!(sel._selectedIds instanceof Set)) {
      sel._selectedIds = new Set();
      Array.from(sel.options).forEach((opt) => {
        if (opt.selected)
          getUnderlyingIds(opt).forEach((id) =>
            sel._selectedIds.add(String(id)),
          );
      });
    }

    // Build item rows with checkboxes linked to options
    const itemRows = [];
    Array.from(sel.options).forEach((opt) => {
      if (opt.value === "") return; // skip placeholder
      const item = document.createElement("div");
      item.className = "mc-item";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = !!opt.selected;
      const lbl = document.createElement("label");
      lbl.textContent = opt.textContent;
      item.appendChild(cb);
      item.appendChild(lbl);
      list.appendChild(item);
      itemRows.push({ item, cb, lbl, opt });
    });

    const parent = list.parentElement;
    const btn = parent?.querySelector(".multi-btn");

    // count badge removed — no helpers required

    function syncOptionFromCheckbox(opt, checked) {
      const ids = getUnderlyingIds(opt);
      opt.selected = checked;
      if (checked) ids.forEach((id) => sel._selectedIds.add(String(id)));
      else ids.forEach((id) => sel._selectedIds.delete(String(id)));
    }

    function setAllChecked(checked) {
      itemRows.forEach(({ cb, opt }) => {
        cb.checked = checked;
        syncOptionFromCheckbox(opt, checked);
      });
      updateButtonText();
      try {
        if (Object.keys(window.__origFilterPlacement || {}).length === 0)
          updateFiltersButtonState();
      } catch {
        void 0;
      }
    }

    function invertChecked() {
      itemRows.forEach(({ cb, opt }) => {
        const next = !cb.checked;
        cb.checked = next;
        syncOptionFromCheckbox(opt, next);
      });
      updateButtonText();
      try {
        if (Object.keys(window.__origFilterPlacement || {}).length === 0)
          updateFiltersButtonState();
      } catch {
        void 0;
      }
    }

    // wire checkbox change handlers
    itemRows.forEach(({ cb, opt }) => {
      cb.addEventListener("change", () => {
        syncOptionFromCheckbox(opt, cb.checked);
        updateButtonText();
        try {
          if (Object.keys(window.__origFilterPlacement || {}).length === 0)
            updateFiltersButtonState();
        } catch {
          void 0;
        }
      });
    });

    // bulk action handlers
    btnAll.addEventListener("click", (ev) => {
      ev.stopPropagation();
      setAllChecked(true);
    });
    btnNone.addEventListener("click", (ev) => {
      ev.stopPropagation();
      setAllChecked(false);
    });
    btnInvert.addEventListener("click", (ev) => {
      ev.stopPropagation();
      invertChecked();
    });

    function updateButtonText() {
      if (!btn) return;
      const selectedLabels = itemRows
        .filter((x) => x.cb.checked)
        .map((x) => x.opt.textContent);
      const total = itemRows.length;
      if (selectedLabels.length === 0) {
        btn.textContent = buttonText || "";
      } else if (selectedLabels.length === 1) {
        btn.textContent = selectedLabels[0];
      } else if (selectedLabels.length === total) {
        btn.textContent = "All selected";
      } else {
        btn.textContent = `${selectedLabels.length} selected`;
      }
    }

    // wire trigger button (guard to avoid duplicate handlers)
    if (btn) {
      btn._updateText = () => {
        updateButtonText();
      };
      btn.textContent = buttonText || btn.textContent;
      if (!btn.dataset.mcBound) {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          document.querySelectorAll(".multi-list").forEach((l) => {
            if (l !== list) l.hidden = true;
          });
          list.hidden = !list.hidden;
        });
        btn.dataset.mcBound = "1";
      }
    }

    // prevent clicks inside list from closing it
    list.addEventListener("click", (ev) => ev.stopPropagation());

    // initial button text (badge intentionally disabled)
    updateButtonText();
  }

  // Build label -> [ids] map and fill a hidden <select> with unique visible labels
  function buildLabelToIdsMap(rows, labelKey, idKey = "id") {
    const map = {};
    (rows || []).forEach((row) => {
      const label = normalize(row[labelKey]);
      const id = normalize(row[idKey]);
      if (!label || !id) return;
      map[label] = map[label] || [];
      if (!map[label].includes(id)) map[label].push(id);
    });
    return map;
  }

  function fillMultiUnique(select, rows, valueKey, labelKey) {
    // Example: Ayurveda + Siddha both have sub-category "Classical".
    // Advanced Exclude shows one checkbox: "Classical". Checking it
    // excludes both underlying sub-category ids (both are added to
    // select._selectedIds). This keeps the UI simple while preserving
    // correct exclusion semantics internally.
    if (!select) return {};
    // preserve previously selected raw ids if present
    const prevSelectedIds =
      select._selectedIds instanceof Set
        ? new Set(select._selectedIds)
        : new Set(
            Array.from(select.selectedOptions || []).map((o) =>
              String(o.value),
            ),
          );

    const labelToIds = buildLabelToIdsMap(rows, labelKey, valueKey);
    select.innerHTML = "";

    Object.keys(labelToIds)
      .sort((a, b) => a.localeCompare(b))
      .forEach((label) => {
        const ids = labelToIds[label];
        const opt = document.createElement("option");
        // option value is visible label (deduped)
        opt.value = label;
        opt.textContent = label;
        opt.dataset.ids = JSON.stringify(ids);
        // mark selected if any underlying id was previously selected
        opt.selected = ids.some((id) => prevSelectedIds.has(String(id)));
        select.appendChild(opt);
      });

    // store raw selected id set for sync operations
    select._selectedIds = prevSelectedIds;
    return labelToIds;
  }

  // Helper utilities for dedupe, mapping and scoping
  const normalize = (v) => String(v ?? "").trim();

  // Example: Ayurveda + Siddha both have sub-category "Classical".
  // The dropdown shows one "Classical" (no duplicates), but selecting it
  // without a Category selected will map to both underlying ids. If a
  // Category is selected, the scope narrows and the same visible label
  // will map only to ids under that Category.
  //
  // We dedupe visually to keep the UI tidy; internal state may still
  // contain multiple ids for one visible label (stored as scalar or
  // array) so filters represent the union of matching rows.
  function buildNameToIdsMap(rows, labelKey, idKey = "id") {
    const map = {};
    (rows || []).forEach((row) => {
      const name = normalize(row[labelKey]);
      const id = normalize(row[idKey]);
      if (!name || !id) return;
      map[name] = map[name] || [];
      if (!map[name].includes(id)) map[name].push(id);
    });
    return map;
  }

  function fillUniqueNameSelect(select, rows, labelKey) {
    select.innerHTML = '<option value="">All</option>';
    const seen = new Set();
    (rows || []).forEach((row) => {
      const name = normalize(row[labelKey]);
      if (!name || seen.has(name)) return;
      seen.add(name);
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = name;
      select.appendChild(opt);
    });
  }

  function toStateValue(ids) {
    if (!ids || !ids.length) return "";
    return ids.length === 1 ? ids[0] : ids.slice();
  }

  // Scoped filtering helpers
  const getFilteredSubcatsByCategory = (catId) =>
    catId
      ? allSubcats.filter((s) => String(s.category_id) === String(catId))
      : allSubcats.slice();

  // Compute scoped rows and maps based on current state and visible selections
  function getScopedRows() {
    const scoped = {};
    // scopedSubcats: depends on category
    scoped.scopedSubcats = getFilteredSubcatsByCategory(
      state.category_id || "",
    );

    // build map for scopedSubcats to determine selected subcat ids for current visible name
    const scopedSubcatMap = buildNameToIdsMap(
      scoped.scopedSubcats,
      "subcategory_name",
      "id",
    );
    const currentSubcatVisible = drawerSubcat.value || "";
    const selectedSubcatIds =
      currentSubcatVisible && scopedSubcatMap[currentSubcatVisible]
        ? scopedSubcatMap[currentSubcatVisible].slice()
        : [];

    // scopedPgroups: if subcat selected, only groups under those subcats; otherwise groups under scopedSubcats
    const pgroupsBase = selectedSubcatIds.length
      ? allPgroups.filter((p) =>
          selectedSubcatIds.includes(String(p.sub_category_id)),
        )
      : allPgroups.filter((p) =>
          scoped.scopedSubcats
            .map((s) => String(s.id))
            .includes(String(p.sub_category_id)),
        );
    scoped.scopedPgroups = pgroupsBase;

    const scopedPgroupMap = buildNameToIdsMap(
      scoped.scopedPgroups,
      "group_name",
      "id",
    );
    const currentPgroupVisible = drawerPgroup.value || "";
    const selectedPgroupIds =
      currentPgroupVisible && scopedPgroupMap[currentPgroupVisible]
        ? scopedPgroupMap[currentPgroupVisible].slice()
        : [];

    // scopedSgroups: if pgroup selected, only sub-groups under those pgroups; otherwise all sgroups under scopedPgroups
    const sgroupsBase = selectedPgroupIds.length
      ? allSgroups.filter((s) =>
          selectedPgroupIds.includes(String(s.product_group_id)),
        )
      : allSgroups.filter((s) =>
          scoped.scopedPgroups
            .map((p) => String(p.id))
            .includes(String(s.product_group_id)),
        );
    scoped.scopedSgroups = sgroupsBase;

    return scoped;
  }

  // Render function: rebuild maps and refill visible selects from current scope
  function renderClassificationScopes() {
    const scoped = getScopedRows();

    // Rebuild maps scoped to current parent selection
    subcatNameToIds = buildNameToIdsMap(
      scoped.scopedSubcats,
      "subcategory_name",
      "id",
    );
    pgroupNameToIds = buildNameToIdsMap(
      scoped.scopedPgroups,
      "group_name",
      "id",
    );
    sgroupNameToIds = buildNameToIdsMap(
      scoped.scopedSgroups,
      "sub_group_name",
      "id",
    );

    // Refill selects (unique visible labels)
    // Preserve current visible selection when still present, otherwise clear
    const prevSubVisible = drawerSubcat.value || "";
    fillUniqueNameSelect(
      drawerSubcat,
      scoped.scopedSubcats,
      "subcategory_name",
    );
    if (
      prevSubVisible &&
      Array.from(drawerSubcat.options).some((o) => o.value === prevSubVisible)
    ) {
      drawerSubcat.value = prevSubVisible;
    } else {
      drawerSubcat.value = "";
      state.sub_category_id = "";
    }

    const prevPVisible = drawerPgroup.value || "";
    fillUniqueNameSelect(drawerPgroup, scoped.scopedPgroups, "group_name");
    if (
      prevPVisible &&
      Array.from(drawerPgroup.options).some((o) => o.value === prevPVisible)
    ) {
      drawerPgroup.value = prevPVisible;
    } else {
      drawerPgroup.value = "";
      state.product_group_id = "";
    }

    const prevSVisible = drawerSgroup.value || "";
    fillUniqueNameSelect(drawerSgroup, scoped.scopedSgroups, "sub_group_name");
    if (
      prevSVisible &&
      Array.from(drawerSgroup.options).some((o) => o.value === prevSVisible)
    ) {
      drawerSgroup.value = prevSVisible;
    } else {
      drawerSgroup.value = "";
      state.sub_group_id = "";
    }
  }

  // 1) Categories
  const { data: cats, error: catErr } = await supabase
    .from("categories")
    .select("id, category_name")
    .order("category_name");
  if (catErr) console.error("Error fetching categories:", catErr);
  fillSelect(drawerCat, cats, "id", "category_name");

  // Prefetch all sub-categories, product groups and sub-groups so we
  // can populate every select upfront and filter client-side on changes.
  let allSubcats = [];
  let allPgroups = [];
  let allSgroups = [];
  try {
    const [subRes, pgRes, sgRes] = await Promise.all([
      supabase
        .from("sub_categories")
        .select("id, subcategory_name, category_id")
        .order("subcategory_name"),
      supabase
        .from("product_groups")
        .select("id, group_name, sub_category_id")
        .order("group_name"),
      supabase
        .from("sub_groups")
        .select("id, sub_group_name, product_group_id")
        .order("sub_group_name"),
    ]);
    if (subRes.error)
      console.error("Error fetching subcategories:", subRes.error);
    if (pgRes.error)
      console.error("Error fetching product groups:", pgRes.error);
    if (sgRes.error) console.error("Error fetching sub-groups:", sgRes.error);
    allSubcats = subRes.data || [];
    allPgroups = pgRes.data || [];
    allSgroups = sgRes.data || [];
  } catch (err) {
    console.error("Error prefetching classification lists:", err);
  }

  // Scoped name -> ids maps (kept as module-scope variables for handlers)
  let subcatNameToIds = {};
  let pgroupNameToIds = {};
  let sgroupNameToIds = {};

  // Populate all selects initially (show unique visible labels)
  // Use the generic helpers to fill unique visible names once data is fetched below.
  // initial render of classification scopes from the fetched master lists
  try {
    renderClassificationScopes();
  } catch (err) {
    void err;
  }

  // Also populate advanced exclusion selects (hidden) and build checkbox UIs
  try {
    const exCatEl = document.getElementById("ex-cat");
    const exSubcatEl = document.getElementById("ex-subcat");
    const exPgroupEl = document.getElementById("ex-pgroup");
    const exSgroupEl = document.getElementById("ex-sgroup");
    if (exCatEl && cats) {
      // categories are usually unique, but use the same helper for consistency
      fillMultiUnique(exCatEl, cats, "id", "category_name");
      buildMultiFromSelect(
        "ex-cat",
        "ex-cat-list",
        "Select categories to exclude",
      );
    }
    if (exSubcatEl && allSubcats) {
      fillMultiUnique(exSubcatEl, allSubcats, "id", "subcategory_name");
      buildMultiFromSelect(
        "ex-subcat",
        "ex-subcat-list",
        "Select sub-categories to exclude",
      );
    }
    if (exPgroupEl && allPgroups) {
      fillMultiUnique(exPgroupEl, allPgroups, "id", "group_name");
      buildMultiFromSelect(
        "ex-pgroup",
        "ex-pgroup-list",
        "Select groups to exclude",
      );
    }
    if (exSgroupEl && allSgroups) {
      fillMultiUnique(exSgroupEl, allSgroups, "id", "sub_group_name");
      buildMultiFromSelect(
        "ex-sgroup",
        "ex-sgroup-list",
        "Select sub-groups to exclude",
      );
    }
  } catch {
    void 0;
  }

  // Close any open multi-lists when clicking outside (one-time wire)
  try {
    if (!window.__mcWired) {
      document.addEventListener("click", (ev) => {
        // if click is inside an open multi-list or on its button, do nothing
        if (
          ev.target.closest &&
          (ev.target.closest(".multi-list") || ev.target.closest(".multi-btn"))
        )
          return;
        document
          .querySelectorAll(".multi-list")
          .forEach((l) => (l.hidden = true));
      });
      // allow Escape to close open multi-lists
      document.addEventListener("keydown", (ev) => {
        if (ev.key === "Escape")
          document
            .querySelectorAll(".multi-list")
            .forEach((l) => (l.hidden = true));
      });
      window.__mcWired = true;
    }
  } catch {
    void 0;
  }

  // Wire change handlers once — they reference the scoped maps/rows above
  if (!window.__classificationWired) {
    // Category change narrows downstream scopes and clears child selection
    drawerCat.addEventListener("change", () => {
      const catId = drawerCat.value || "";
      state.category_id = catId;
      // clear downstream selections
      state.sub_category_id = "";
      state.product_group_id = "";
      state.sub_group_id = "";
      // clear visible child selects so render will rebuild from parent scope
      drawerSubcat.value = "";
      drawerPgroup.value = "";
      drawerSgroup.value = "";
      // rebuild scoped maps and visible selects
      renderClassificationScopes();
      page = 1;
      if (Object.keys(window.__origFilterPlacement || {}).length === 0) {
        runQuery();
        updateFiltersButtonState();
      }
    });

    // Sub-category change: map visible name -> ids (within current category scope)
    drawerSubcat.addEventListener("change", () => {
      const selName = drawerSubcat.value || "";
      const ids =
        selName && subcatNameToIds[selName]
          ? subcatNameToIds[selName].slice()
          : [];
      state.sub_category_id = toStateValue(ids);
      // clear downstream
      state.product_group_id = "";
      state.sub_group_id = "";
      drawerPgroup.value = "";
      drawerSgroup.value = "";
      // rebuild downstream scopes from this selection
      renderClassificationScopes();
      page = 1;
      if (Object.keys(window.__origFilterPlacement || {}).length === 0) {
        runQuery();
        updateFiltersButtonState();
      }
    });

    // Product-group change: map visible name -> ids (within current subcat/category scope)
    drawerPgroup.addEventListener("change", () => {
      const selName = drawerPgroup.value || "";
      const ids =
        selName && pgroupNameToIds[selName]
          ? pgroupNameToIds[selName].slice()
          : [];
      state.product_group_id = toStateValue(ids);
      // clear downstream
      state.sub_group_id = "";
      drawerSgroup.value = "";
      // rebuild scoped sub-groups
      renderClassificationScopes();
      page = 1;
      if (Object.keys(window.__origFilterPlacement || {}).length === 0)
        runQuery();
    });

    // Sub-group change: map visible name -> ids; do not touch parents
    drawerSgroup.addEventListener("change", () => {
      const selName = drawerSgroup.value || "";
      const ids =
        selName && sgroupNameToIds[selName]
          ? sgroupNameToIds[selName].slice()
          : [];
      state.sub_group_id = toStateValue(ids);
      page = 1;
      if (Object.keys(window.__origFilterPlacement || {}).length === 0) {
        runQuery();
        updateFiltersButtonState();
      }
    });

    window.__classificationWired = true;
  }
}

async function populateAdvancedExclusions() {
  if (__advExInitDone) return;
  __advExInitDone = true;

  const normalize = (v) => String(v ?? "").trim();

  const getSel = (el) => {
    if (!el) return [];
    if (el._selectedIds instanceof Set) return Array.from(el._selectedIds);
    return Array.from(el.selectedOptions || []).map((o) => String(o.value));
  };

  const dedupeById = (rows) => {
    const seen = new Set();
    const out = [];
    for (const r of rows || []) {
      const id = String(r.id);
      if (!seen.has(id)) {
        seen.add(id);
        out.push(r);
      }
    }
    return out;
  };

  const disable = (els, on = true) => {
    (Array.isArray(els) ? els : [els]).forEach((el) => {
      if (el) el.disabled = !!on;
    });
  };

  const fillMulti = (select, rows, valueKey, labelKey) => {
    if (!select) return;
    const prev =
      select._selectedIds instanceof Set
        ? new Set(select._selectedIds)
        : new Set(
            Array.from(select.selectedOptions).map((o) => String(o.value)),
          );

    // build label -> ids map (deduped)
    const labelToIds = {};
    dedupeById(rows).forEach((row) => {
      const label = normalize(row[labelKey]);
      const id = String(row[valueKey]);
      if (!label || !id) return;
      labelToIds[label] = labelToIds[label] || [];
      if (!labelToIds[label].includes(id)) labelToIds[label].push(id);
    });

    select.innerHTML = "";
    Object.keys(labelToIds)
      .sort((a, b) => a.localeCompare(b))
      .forEach((label) => {
        const ids = labelToIds[label];
        const opt = document.createElement("option");
        opt.value = label;
        opt.textContent = label;
        opt.dataset.ids = JSON.stringify(ids);
        opt.selected = ids.some((id) => prev.has(String(id)));
        select.appendChild(opt);
      });

    select._selectedIds = prev;
  };

  const loadCats = async () => {
    const { data, error } = await supabase
      .from("categories")
      .select("id, category_name")
      .order("category_name");
    if (error) throw error;
    return data;
  };

  const loadSubcats = async (catIds) => {
    let q = supabase
      .from("sub_categories")
      .select("id, subcategory_name, category_id")
      .order("subcategory_name");
    if (catIds?.length) q = q.in("category_id", catIds);
    const { data, error } = await q;
    if (error) throw error;
    return data;
  };

  const loadPgroups = async (subcatIds) => {
    let q = supabase
      .from("product_groups")
      .select("id, group_name, sub_category_id")
      .order("group_name");
    if (subcatIds?.length) q = q.in("sub_category_id", subcatIds);
    const { data, error } = await q;
    if (error) throw error;
    return data;
  };

  const loadSgroups = async (pgroupIds) => {
    let q = supabase
      .from("sub_groups")
      .select("id, sub_group_name, product_group_id")
      .order("sub_group_name");
    if (pgroupIds?.length) q = q.in("product_group_id", pgroupIds);
    const { data, error } = await q;
    if (error) throw error;
    return data;
  };

  disable([exCat, exSubcat, exPgroup, exSgroup], true);
  try {
    const [cats, subs, grps, sgrp] = await Promise.all([
      loadCats(),
      loadSubcats([]),
      loadPgroups([]),
      loadSgroups([]),
    ]);
    fillMulti(exCat, cats, "id", "category_name");
    fillMulti(exSubcat, subs, "id", "subcategory_name");
    fillMulti(exPgroup, grps, "id", "group_name");
    fillMulti(exSgroup, sgrp, "id", "sub_group_name");
  } finally {
    disable([exCat, exSubcat, exPgroup, exSgroup], false);
  }

  exCat.onchange = async () => {
    disable([exSubcat, exPgroup, exSgroup], true);
    const subs = await loadSubcats(getSel(exCat));
    fillMulti(exSubcat, subs, "id", "subcategory_name");
    const pg = await loadPgroups(getSel(exSubcat));
    fillMulti(exPgroup, pg, "id", "group_name");
    const sg = await loadSgroups(getSel(exPgroup));
    fillMulti(exSgroup, sg, "id", "sub_group_name");
    disable([exSubcat, exPgroup, exSgroup], false);
  };

  exSubcat.onchange = async () => {
    disable([exPgroup, exSgroup], true);
    const pg = await loadPgroups(getSel(exSubcat));
    fillMulti(exPgroup, pg, "id", "group_name");
    const sg = await loadSgroups(getSel(exPgroup));
    fillMulti(exSgroup, sg, "id", "sub_group_name");
    disable([exPgroup, exSgroup], false);
  };

  exPgroup.onchange = async () => {
    disable(exSgroup, true);
    const sg = await loadSgroups(getSel(exPgroup));
    fillMulti(exSgroup, sg, "id", "sub_group_name");
    disable(exSgroup, false);
  };
}

/* ───────────────────── Advanced drawer ───────────────────── */
function wireAdvanced() {
  const wireBetween = (opSel, v2) => {
    if (!opSel || !v2) return;
    const toggle = () => {
      const isBetween = String(opSel.value || "").toLowerCase() === "between";
      try {
        v2.style.display = isBetween ? "" : "none";
      } catch {
        void 0;
      }
      try {
        // find the corresponding v1 within same .mos-row
        const row =
          opSel.closest && opSel.closest(".mos-row")
            ? opSel.closest(".mos-row")
            : opSel.parentElement;
        const v1 = row
          ? row.querySelector('input[type="number"][id$="-v1"]')
          : null;
        if (v1) v1.placeholder = isBetween ? "Min" : "Value";
        if (v2) {
          v2.placeholder = isBetween ? "Max" : "";
          if (!isBetween) v2.value = "";
        }
      } catch {
        void 0;
      }
    };
    opSel.addEventListener("change", toggle);
    // ensure initial state
    setTimeout(toggle, 0);
  };

  wireBetween(mosIkOp, mosIkV2);
  wireBetween(mosKkdOp, mosKkdV2);
  wireBetween(mosOkOp, mosOkV2);
  wireBetween(mosOvOp, mosOvV2);

  // Wire MOS inputs so changes update the advanced count and filters button state
  function bindMosEvents(opEl, v1El, v2El, nnEl) {
    if (!opEl && !v1El) return;
    const notify = debounce(() => {
      try {
        readAdvancedState();
        const n = countAdvancedActive();
        if (advCount) {
          if (n > 0) {
            advCount.style.display = "";
            advCount.textContent = `Advanced • ${n}`;
          } else {
            advCount.style.display = "none";
          }
        }
        if (Object.keys(window.__origFilterPlacement || {}).length === 0)
          updateFiltersButtonState();
      } catch {
        void 0;
      }
    }, 160);

    [opEl, v1El, v2El, nnEl].forEach((el) => {
      if (!el) return;
      el.addEventListener("input", notify);
      el.addEventListener("change", notify);
    });
    // initialize state from current inputs
    notify();
  }

  bindMosEvents(mosIkOp, mosIkV1, mosIkV2, mosIkNN);
  bindMosEvents(mosKkdOp, mosKkdV1, mosKkdV2, mosKkdNN);
  bindMosEvents(mosOkOp, mosOkV1, mosOkV2, mosOkNN);
  bindMosEvents(mosOvOp, mosOvV1, mosOvV2, mosOvNN);

  if (advApply) {
    advApply.addEventListener("click", () => {
      readAdvancedState();
      const n = countAdvancedActive();
      if (advCount) {
        if (n > 0) {
          advCount.style.display = "";
          advCount.textContent = `Advanced • ${n}`;
        } else {
          advCount.style.display = "none";
        }
      }
      page = 1;
      runQuery();
    });
  }

  // advClear button removed from HTML; advanced reset handled by modal-level Reset/Apply
}

function readAdvancedState() {
  state.ex.cats = getMultiSelectedIds(exCat);
  state.ex.subcats = getMultiSelectedIds(exSubcat);
  state.ex.pgroups = getMultiSelectedIds(exPgroup);
  state.ex.sgroups = getMultiSelectedIds(exSgroup);

  const getMosRule = (opEl, v1El, v2El, nnEl) => {
    const op = opEl?.value ?? "gt";
    const v1 = v1El?.value ?? "";
    const v2 = v2El?.value ?? "";
    const en = v1 !== "" || (op === "between" && v2 !== "");
    return { en, op, v1, v2, notNull: !!nnEl?.checked };
  };

  state.mos.ik = getMosRule(mosIkOp, mosIkV1, mosIkV2, mosIkNN);
  state.mos.kkd = getMosRule(mosKkdOp, mosKkdV1, mosKkdV2, mosKkdNN);
  state.mos.ok = getMosRule(mosOkOp, mosOkV1, mosOkV2, mosOkNN);
  state.mos.ov = getMosRule(mosOvOp, mosOvV1, mosOvV2, mosOvNN);
}

function countAdvancedActive() {
  let c = 0;
  c += state.ex.cats.length ? 1 : 0;
  c += state.ex.subcats.length ? 1 : 0;
  c += state.ex.pgroups.length ? 1 : 0;
  c += state.ex.sgroups.length ? 1 : 0;
  ["ik", "kkd", "ok", "ov"].forEach((k) => {
    if (state.mos[k].en) c++;
  });
  return c;
}

// Shared helper to read underlying selected ids from deduped multi-selects
function getMultiSelectedIds(selectEl) {
  if (!selectEl) return [];
  if (selectEl._selectedIds instanceof Set)
    return Array.from(selectEl._selectedIds);
  return Array.from(selectEl.selectedOptions || []).map((o) => String(o.value));
}

async function updateStockSnapshotLabel() {
  if (!elUpdated) return;

  try {
    const { data, error } = await supabase
      .from("sku_stock_snapshot")
      .select("as_of_date")
      .order("as_of_date", { ascending: false })
      .limit(1);

    if (error || !data || !data.length) {
      // No snapshot data available
      const labelEl = elUpdated.querySelector(".sc-snapshot-label");
      if (labelEl) labelEl.textContent = "No snapshot data";
      elUpdated.className =
        elUpdated.className.replace(/snapshot-\w+/g, "") + " snapshot-stale";

      // Update status detail
      const statusDetail = document.getElementById("sc-status-detail");
      if (statusDetail) {
        statusDetail.textContent = "No stock snapshot data available";
      }
      return;
    }

    const asOfDate = data[0].as_of_date;
    const snapshotDate = new Date(asOfDate);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    snapshotDate.setHours(0, 0, 0, 0);

    const diffMs = today - snapshotDate;
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

    const labelEl = elUpdated.querySelector(".sc-snapshot-label");
    const statusDetail = document.getElementById("sc-status-detail");

    let statusClass = "snapshot-fresh";
    let statusText = "";
    let detailText = "";

    if (diffDays === 0) {
      statusText = "Today";
      detailText = `Stock snapshot: ${snapshotDate.toLocaleDateString()} (today)`;
      statusClass = "snapshot-fresh";
    } else if (diffDays === 1) {
      statusText = "Yesterday";
      detailText = `Stock snapshot: ${snapshotDate.toLocaleDateString()} (1 day ago)`;
      statusClass = "snapshot-warning";
    } else if (diffDays > 1 && diffDays <= 7) {
      statusText = `${diffDays}d ago`;
      detailText = `Stock snapshot: ${snapshotDate.toLocaleDateString()} (${diffDays} days ago)`;
      statusClass = "snapshot-warning";
    } else {
      statusText = `${diffDays}d ago`;
      detailText = `Stock snapshot: ${snapshotDate.toLocaleDateString()} (${diffDays} days ago) - Data may be outdated`;
      statusClass = "snapshot-stale";
    }

    if (labelEl) labelEl.textContent = statusText;
    if (statusDetail) statusDetail.textContent = detailText;

    // Update CSS classes for styling
    elUpdated.className =
      elUpdated.className.replace(/snapshot-\w+/g, "") + " " + statusClass;
    elUpdated.setAttribute("aria-label", detailText);
  } catch (err) {
    console.error("Failed to update stock snapshot label:", err);
    const labelEl = elUpdated.querySelector(".sc-snapshot-label");
    if (labelEl) labelEl.textContent = "Error";
  }
}
async function autoFillUOM() {
  // Clear UOM display unless we have both product and pack size to lookup
  state.uom = "";
  if (!selectedProductId || !state.pack_size) {
    if (elUOM) elUOM.textContent = "";
    return;
  }

  // Show placeholder while resolving
  if (elUOM) elUOM.textContent = "—";

  const { data, error } = await supabase
    .from("v_stock_checker")
    .select("uom")
    .eq("product_id", selectedProductId)
    .eq("pack_size", state.pack_size)
    .limit(1);

  if (!error && data && data.length) {
    const uom = data[0].uom || "";
    if (elUOM) elUOM.textContent = uom || "—";
    state.uom = uom;
  }
}

/* ───────────────────── Sorting helpers (client-side) ───────────────────── */
function computeDerivedFields(rows) {
  if (!Array.isArray(rows)) return;
  for (const r of rows) {
    // numeric-safe helpers
    const stIK = Number(r.stock_ik) || 0;
    const stKKD = Number(r.stock_kkd) || 0;
    const stOK = Number(r.stock_ok) || 0;
    r.stock_overall = stIK + stKKD + stOK;

    const fIK = Number(r.forecast_ik) || 0;
    const fKKD = Number(r.forecast_kkd) || 0;
    const fOK = Number(r.forecast_ok) || 0;
    r.demand_overall = fIK + fKKD + fOK;

    const mosIK =
      r.mos_ik == null || r.mos_ik === "" ? Infinity : Number(r.mos_ik);
    const mosKKD =
      r.mos_kkd == null || r.mos_kkd === "" ? Infinity : Number(r.mos_kkd);
    const mosOK =
      r.mos_ok == null || r.mos_ok === "" ? Infinity : Number(r.mos_ok);
    const mosOV =
      r.mos_overall == null || r.mos_overall === ""
        ? Infinity
        : Number(r.mos_overall);
    r.minMOS = Math.min(mosIK, mosKKD, mosOK, mosOV);

    // shortage: use reorder_level if present, else 0
    const reorder = Number(r.reorder_level || r.reorder || 0) || 0;
    r.shortage = Math.max(0, reorder - (r.stock_overall || 0));

    // quick flag (RASO) - use sub_group_name membership if available
    try {
      r.isRaso =
        (r.sub_group_name && RASO_NAMES.includes(String(r.sub_group_name))) ||
        !!r.is_raso ||
        false;
    } catch {
      r.isRaso = false;
    }

    // demand ratio (guard)
    r.demandRatio =
      r.demand_overall && r.stock_overall
        ? r.demand_overall / Math.max(1, r.stock_overall)
        : 0;

    // riskScore: composite (higher = more urgent)
    // weights: mos 0.45, shortage 0.30, demand 0.20, flag 0.05
    const mosRisk = isFinite(r.minMOS)
      ? (100 - clamp(r.minMOS, 0, 100)) / 100
      : 1; // 0..1
    const shortRisk = r.shortage
      ? Math.min(1, r.shortage / (r.shortage + 10))
      : 0; // 0..1
    const demandRisk = Math.min(1, r.demandRatio); // 0..1
    const flagRisk = r.isRaso ? 1 : 0;
    r.riskScore =
      mosRisk * 0.45 + shortRisk * 0.3 + demandRisk * 0.2 + flagRisk * 0.05;
    // keep numeric-friendly copies
    r._risk = Number(r.riskScore || 0);
  }
}

// legacy client-side compare helpers removed — server-side sorting is used

function attachHeaderSorting() {
  if (!elTable) return;
  const ths = Array.from(elTable.querySelectorAll("thead th"));
  ths.forEach((th) => {
    const col = th.dataset.sortCol || th.dataset.col || "";
    th.setAttribute("role", "button");
    th.tabIndex = 0;
    // ensure a visible caret indicator inside the header for tri-state
    let ind = th.querySelector(".sc-sort-indicator");
    if (!ind) {
      ind = document.createElement("span");
      ind.className = "sc-sort-indicator";
      ind.setAttribute("aria-hidden", "true");
      th.appendChild(ind);
    }
    // visual styling is provided by shared CSS (`css/shared-ui.css`)
    const caretSvg = (dir) => {
      // dir: 'asc' | 'desc'
      if (!dir) return "";
      if (dir === "asc") {
        return `<svg width="12" height="12" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path fill="currentColor" d="M7.41 15.41L12 10.83l4.59 4.58L18 14l-6-6-6 6z"/></svg>`;
      }
      return `<svg width="12" height="12" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path fill="currentColor" d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6z"/></svg>`;
    };

    const updateVisual = () => {
      th.classList.remove("sort-asc", "sort-desc");
      const cur = state.sort && state.sort.col === col ? state.sort.dir : "";
      if (cur === "asc") {
        th.classList.add("sort-asc");
        ind.innerHTML = caretSvg("asc");
        th.setAttribute("aria-sort", "ascending");
      } else if (cur === "desc") {
        th.classList.add("sort-desc");
        ind.innerHTML = caretSvg("desc");
        th.setAttribute("aria-sort", "descending");
      } else {
        ind.innerHTML = "";
        th.setAttribute("aria-sort", "none");
      }
    };

    const cycle = (ev) => {
      ev && ev.preventDefault && ev.preventDefault();
      if (!col) return;
      // tri-state: asc -> desc -> none
      if (state.sort.col === col) {
        if (state.sort.dir === "asc") state.sort.dir = "desc";
        else if (state.sort.dir === "desc") state.sort = { col: "", dir: "" };
        else state.sort = { col: col, dir: "asc" };
      } else {
        state.sort = { col: col, dir: "asc" };
      }
      // reset to first page and request server-side sorted results
      page = 1;
      refreshMobileSortControls();
      runQuery();
      // update visuals for all headers
      ths.forEach((t) => {
        const indEl = t.querySelector(".sc-sort-indicator");
        if (indEl) {
          const c = t.dataset.sortCol || t.dataset.col || "";
          if (state.sort.col === c && state.sort.dir) {
            indEl.innerHTML = caretSvg(
              state.sort.dir === "desc" ? "desc" : "asc",
            );
            t.classList.add(
              state.sort.dir === "desc" ? "sort-desc" : "sort-asc",
            );
            t.setAttribute(
              "aria-sort",
              state.sort.dir === "desc" ? "descending" : "ascending",
            );
          } else {
            indEl.innerHTML = "";
            t.classList.remove("sort-asc", "sort-desc");
            t.setAttribute("aria-sort", "none");
          }
        }
      });
    };

    th.addEventListener("click", cycle);
    th.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") cycle(ev);
    });
    updateVisual();
  });
}

/* ───────────────────── Narrow-screen presentation ───────────────────── */
function isNarrowViewport() {
  return !!scNarrowMedia.matches;
}

function isMobileSelectActive() {
  try {
    if (
      window.scSelection &&
      typeof window.scSelection.isMobileEnabled === "function"
    ) {
      return window.scSelection.isMobileEnabled();
    }
  } catch {
    void 0;
  }
  return !!__scPresentationMobileSelect;
}

function getResultsPresentationMode() {
  if (!isNarrowViewport()) return "table";
  return isMobileSelectActive() ? "table" : "cards";
}

function applyResultsViewMode() {
  const mode = getResultsPresentationMode();
  if (elResults) {
    elResults.classList.remove("sc-view-table", "sc-view-cards");
    elResults.classList.add(
      mode === "cards" ? "sc-view-cards" : "sc-view-table",
    );
  }
  if (elCardsWrap) {
    const showCards = mode === "cards";
    elCardsWrap.hidden = !showCards;
    elCardsWrap.setAttribute("aria-hidden", String(!showCards));
  }
}

function updateValuePillLabel() {
  if (!elTotalValue) return;
  const textSpan = elTotalValue.querySelector?.(".sc-pill-text");
  if (!textSpan) return;
  if (isNarrowViewport()) {
    textSpan.textContent = "Value";
  } else {
    textSpan.textContent = elTotalValue.dataset.valueText || "Value: —";
  }
}

function refreshSortHeaderVisuals() {
  if (!elTable) return;
  const ths = Array.from(elTable.querySelectorAll("thead th"));
  ths.forEach((th) => {
    const col = th.dataset.sortCol || th.dataset.col || "";
    const indEl = th.querySelector(".sc-sort-indicator");
    th.classList.remove("sort-asc", "sort-desc");
    if (state.sort && state.sort.col === col && state.sort.dir) {
      th.classList.add(
        state.sort.dir === "desc" ? "sort-desc" : "sort-asc",
      );
      th.setAttribute(
        "aria-sort",
        state.sort.dir === "desc" ? "descending" : "ascending",
      );
      if (indEl) {
        const caretSvg = (dir) => {
          if (!dir) return "";
          if (dir === "asc") {
            return `<svg width="12" height="12" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path fill="currentColor" d="M7.41 15.41L12 10.83l4.59 4.58L18 14l-6-6-6 6z"/></svg>`;
          }
          return `<svg width="12" height="12" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path fill="currentColor" d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6z"/></svg>`;
        };
        indEl.innerHTML = caretSvg(
          state.sort.dir === "desc" ? "desc" : "asc",
        );
      }
    } else {
      th.setAttribute("aria-sort", "none");
      if (indEl) indEl.innerHTML = "";
    }
  });
  refreshMobileSortControls();
}

function refreshMobileSortControls() {
  const sortCol = document.getElementById("sc-mobile-sort-col");
  const sortDir = document.getElementById("sc-mobile-sort-dir");
  if (!sortCol || !sortDir) return;

  if (sortCol.dataset.optionsReady !== "true" && elTable) {
    const headers = Array.from(elTable.querySelectorAll("thead th"));
    headers.forEach((th) => {
      const col = th.dataset.sortCol || th.dataset.col || "";
      if (!col) return;
      const option = document.createElement("option");
      const labelSource = th.cloneNode(true);
      labelSource
        .querySelectorAll?.(".sc-sort-indicator")
        .forEach((indicator) => indicator.remove());
      option.value = col;
      option.textContent = (labelSource.textContent || col)
        .trim()
        .replace(/\s+/g, " ");
      sortCol.appendChild(option);
    });
    sortCol.dataset.optionsReady = "true";
  }

  const activeCol = state.sort?.col || "";
  const activeDir = state.sort?.dir || "";
  sortCol.value = activeCol;
  sortDir.disabled = !activeCol;
  sortDir.textContent = activeDir === "desc" ? "↓" : "↑";
  const directionLabel = !activeCol
    ? "Choose a sort field"
    : activeDir === "desc"
      ? "Sort ascending"
      : "Sort descending";
  sortDir.setAttribute("aria-label", directionLabel);
  sortDir.title = directionLabel;
}

function attachMobileSorting() {
  const sortCol = document.getElementById("sc-mobile-sort-col");
  const sortDir = document.getElementById("sc-mobile-sort-dir");
  if (!sortCol || !sortDir || sortCol.dataset.bound === "true") return;

  sortCol.dataset.bound = "true";
  refreshMobileSortControls();

  sortCol.addEventListener("change", () => {
    const col = sortCol.value || "";
    state.sort = col ? { col, dir: "asc" } : { col: "", dir: "" };
    page = 1;
    refreshSortHeaderVisuals();
    runQuery();
  });

  sortDir.addEventListener("click", () => {
    if (!state.sort?.col) return;
    state.sort.dir = state.sort.dir === "desc" ? "asc" : "desc";
    page = 1;
    refreshSortHeaderVisuals();
    runQuery();
  });
}

function onScNarrowMediaChange() {
  updateValuePillLabel();
  if (!scNarrowMedia.matches && isMobileSelectActive()) {
    setMobileSelectMode(false);
  }
  applyResultsViewMode();
  if (isNarrowViewport() && Array.isArray(__lastRows) && __lastRows.length) {
    renderCardRows(__lastRows);
  } else if (elCardsList) {
    elCardsList.innerHTML = "";
  }
}

function setMobileSelectMode(enabled) {
  const btnMobileSelect = document.getElementById("sc-mobile-select-toggle");
  const on = !!enabled;
  __scPresentationMobileSelect = on;
  try {
    if (window.scSelection && window.scSelection.controller) {
      window.scSelection.controller.mobileSelectEnabled = on;
    }
    if (typeof window.scSelection?.setMobileEnabled === "function") {
      window.scSelection.setMobileEnabled(on);
    }
  } catch {
    void 0;
  }
  if (btnMobileSelect) {
    btnMobileSelect.setAttribute("aria-pressed", String(on));
    btnMobileSelect.classList.toggle("is-active", on);
    btnMobileSelect.textContent = on ? "Selecting" : "Select";
  }
  try {
    const wrap =
      document.querySelector("#sc-results .table-wrap") ||
      document.querySelector(".table-wrap") ||
      document.getElementById("sc-body");
    if (wrap) {
      wrap.classList.toggle("sc-mobile-select-active", on);
      // Mobile selection is tap-based; scrolling remains available in both modes.
      wrap.style.touchAction = "pan-x pan-y";
    }
  } catch {
    void 0;
  }
  if (!on) {
    try {
      if (
        window.scSelection &&
        typeof window.scSelection.disableActive === "function"
      ) {
        window.scSelection.disableActive();
      }
    } catch {
      void 0;
    }
    try {
      if (
        window.scSelection &&
        typeof window.scSelection.clear === "function"
      ) {
        window.scSelection.clear();
      }
    } catch {
      void 0;
    }
    document.body.style.userSelect = "";
  }
  applyResultsViewMode();
}

function renderCardStatus(kind, message) {
  if (!elCardsList || !isNarrowViewport()) return;
  const msgs = {
    loading: "Loading…",
    empty: "No rows found for the selected filters.",
    error: message || "Error loading data.",
  };
  const text = msgs[kind] || message || "";
  elCardsList.innerHTML = `<div class="sc-result-card sc-result-card--status" role="status">${escapeHtml(text)}</div>`;
}

function buildResultCard(r, i) {
  const alt = i % 2 === 1 ? " sc-result-card--alt" : "";
  const name = escapeHtml(r.item || "");
  const pack = escapeHtml(String(r.pack_size ?? ""));
  const uom = escapeHtml(r.uom || "");
  const label = name || "item";
  return `<article class="sc-result-card${alt}" role="button" tabindex="0" data-row-idx="${i}" aria-label="Open details for ${label}">
    <svg class="sc-result-card-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" focusable="false">
      <polyline points="9 6 15 12 9 18"></polyline>
    </svg>
    <div class="sc-result-card-line1">
      <span class="sc-result-card-name">${name}</span>${originTagsHtml(r)}
      ${pack ? `<span class="sc-result-card-pack">${pack}</span>` : ""}
      ${uom ? `<span class="sc-result-card-uom">${uom}</span>` : ""}
    </div>
    <div class="sc-result-card-line2"><span class="sc-result-card-k">Stock:</span> IK - ${fmtInt(r.stock_ik)} || OK - ${fmtInt(r.stock_ok)} || KKD - ${fmtInt(r.stock_kkd)}</div>
    <div class="sc-result-card-line-demand"><span class="sc-result-card-k">Demand:</span> IK - ${dmdInt(r, r.forecast_ik)} || OK - ${dmdInt(r, r.forecast_ok)} || KKD - ${dmdInt(r, r.forecast_kkd)}</div>
    <div class="sc-result-card-line3"><span class="sc-result-card-k">MOS:</span> IK - ${mosDash(r, r.mos_ik)} || OK - ${mosDash(r, r.mos_ok)} || KKD - ${mosDash(r, r.mos_kkd)}</div>
  </article>`;
}

function wireCardInteractions() {
  if (!elCardsList) return;
  elCardsList.querySelectorAll(".sc-result-card:not(.sc-result-card--status)").forEach((card) => {
    const openForCard = (ev) => {
      try {
        ev.preventDefault();
        ev.stopPropagation();
      } catch {
        void 0;
      }
      let idx = NaN;
      try {
        if (card.dataset && card.dataset.rowIdx !== undefined) {
          idx = Number(card.dataset.rowIdx);
        }
      } catch {
        void 0;
      }
      if (!Number.isFinite(idx)) return;
      if (!Array.isArray(__lastRows) || idx >= __lastRows.length) return;
      openRowModal(
        __lastRows[idx],
        card instanceof HTMLElement ? card : null,
      );
    };
    card.addEventListener("click", openForCard, { passive: false });
    card.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") openForCard(ev);
    });
  });
}

function renderCardRows(rows) {
  if (!elCardsList) return;
  if (!Array.isArray(rows) || !rows.length) {
    renderCardStatus("empty");
    return;
  }
  elCardsList.innerHTML = rows.map((r, i) => buildResultCard(r, i)).join("");
  wireCardInteractions();
}

function presentResultRows(rows) {
  renderRows(rows);
  if (isNarrowViewport()) {
    if (!rows || !rows.length) {
      renderCardStatus("empty");
    } else {
      renderCardRows(rows);
    }
  } else if (elCardsList) {
    elCardsList.innerHTML = "";
  }
  applyResultsViewMode();
  refreshSortHeaderVisuals();
}

function updateLoadedCountLabel() {
  if (!elLoadedCount) return;
  const loaded = Array.isArray(__lastRows) ? __lastRows.length : 0;
  const total = Number(__totalCount) || 0;
  if (!total && !loaded) {
    elLoadedCount.textContent = "";
    return;
  }
  elLoadedCount.textContent = total
    ? `Showing ${fmtInt(loaded)} of ${fmtInt(total)}`
    : `Showing ${fmtInt(loaded)}`;
}

function setScrollSentinelText(text) {
  ["sc-table-sentinel", "sc-cards-sentinel"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text || "";
  });
}

async function loadMoreRows() {
  if (__queryLoading || !__hasMore) return;
  page += 1;
  await runQuery({ append: true });
}

function wireInfiniteScroll() {
  if (__scrollObserversWired) return;
  __scrollObserversWired = true;

  const tableWrap = document.querySelector("#sc-results .table-wrap");
  if (tableWrap) {
    tableWrap.addEventListener(
      "scroll",
      () => {
        if (getResultsPresentationMode() !== "table") return;
        if (__queryLoading || !__hasMore) return;
        const nearBottom =
          tableWrap.scrollTop + tableWrap.clientHeight >=
          tableWrap.scrollHeight - 100;
        if (nearBottom) loadMoreRows();
      },
      { passive: true },
    );
  }

  const cardsSentinel = document.getElementById("sc-cards-sentinel");
  if (cardsSentinel && typeof IntersectionObserver === "function") {
    const io = new IntersectionObserver(
      (entries) => {
        const hit = entries.some((e) => e.isIntersecting);
        if (!hit) return;
        if (getResultsPresentationMode() !== "cards") return;
        loadMoreRows();
      },
      { root: null, rootMargin: "120px", threshold: 0 },
    );
    io.observe(cardsSentinel);
  }
}

/* ───────────────────── Query ───────────────────── */
async function runQuery(opts = {}) {
  const append = !!opts.append;
  if (append && __queryLoading) return;
  const gen = append ? __queryGen : ++__queryGen;
  __queryLoading = true;
  try {
    setMsg("");
    if (!append) {
      page = page || 1;
      if (elBody)
        elBody.innerHTML = `<tr><td colspan="${visibleCols()}">Loading…</td></tr>`;
      if (isNarrowViewport()) renderCardStatus("loading");
      setScrollSentinelText("");
    } else {
      setScrollSentinelText("Loading more…");
    }

    const filters = buildStockCheckerFiltersPayload();

    const { data, error } = await supabase.rpc("stock_checker_query", {
      p_filters: filters,
      p_page: page,
      p_page_size: PAGE_SIZE,
      p_sort_col: state.sort && state.sort.col ? state.sort.col : null,
      p_sort_dir: state.sort && state.sort.dir ? state.sort.dir : null,
    });

    if (error) throw error;

    // A newer non-append query superseded this one
    if (gen !== __queryGen) return;

    let rows = (data && data.rows) || [];
    const total = (data && (data.count ?? data.total ?? 0)) || 0;
    const totals = (data && data.totals) || null;
    const snapshot_date =
      data && data.snapshot_date ? data.snapshot_date : null;

    __totalCount = total;

    if (append) {
      __lastRows = (__lastRows || []).concat(
        Array.isArray(rows) ? rows : [],
      );
    } else {
      __lastRows = Array.isArray(rows) ? rows.slice() : [];
    }

    try {
      computeDerivedFields(__lastRows);
    } catch (e) {
      console.error("Derived fields error", e);
    }

    presentResultRows(__lastRows);

    if (!append && elTable && elTable.parentElement) {
      elTable.parentElement.scrollTop = 0;
    }

    __hasMore = __lastRows.length < total && rows.length > 0;
    if (!rows.length && append) {
      // reached end
      __hasMore = false;
      page = Math.max(1, page - 1);
    }

    updateLoadedCountLabel();
    setScrollSentinelText(__hasMore ? "" : "");

    // Update total value pill from totals returned by RPC
    try {
      if (elTotalValue) {
        const textSpan = elTotalValue.querySelector?.(".sc-pill-text");
        if (
          totals &&
          (totals.value_overall != null || totals.value_overall === 0)
        ) {
          elTotalValue.dataset.valueText = `Value: ${fmtINR(totals.value_overall)}`;
          elTotalValue.title = `Manufactured ${fmtINR(totals.value_manufactured)} · Traded ${fmtINR(totals.value_traded)}`;
        } else if (!append) {
          elTotalValue.dataset.valueText = `Value: —`;
        }
        updateValuePillLabel();
        if (!textSpan && !isNarrowViewport()) {
          elTotalValue.textContent =
            elTotalValue.dataset.valueText || "Value: —";
        }
      }
    } catch {
      void 0;
    }

    // Update snapshot label from RPC if present, otherwise fallback
    if (snapshot_date) {
      try {
        const asOf = new Date(snapshot_date);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        asOf.setHours(0, 0, 0, 0);
        const diffMs = today - asOf;
        const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
        const labelEl =
          elUpdated && elUpdated.querySelector(".sc-snapshot-label");
        const statusDetail = document.getElementById("sc-status-detail");
        let statusClass = "snapshot-fresh";
        let statusText = "";
        let detailText = "";
        if (diffDays === 0) {
          statusText = "Today";
          detailText = `Stock snapshot: ${asOf.toLocaleDateString()} (today)`;
          statusClass = "snapshot-fresh";
        } else if (diffDays === 1) {
          statusText = "Yesterday";
          detailText = `Stock snapshot: ${asOf.toLocaleDateString()} (1 day ago)`;
          statusClass = "snapshot-warning";
        } else if (diffDays > 1 && diffDays <= 7) {
          statusText = `${diffDays}d ago`;
          detailText = `Stock snapshot: ${asOf.toLocaleDateString()} (${diffDays} days ago)`;
          statusClass = "snapshot-warning";
        } else {
          statusText = `${diffDays}d ago`;
          detailText = `Stock snapshot: ${asOf.toLocaleDateString()} (${diffDays} days ago) - Data may be outdated`;
          statusClass = "snapshot-stale";
        }
        if (labelEl) labelEl.textContent = statusText;
        if (statusDetail) statusDetail.textContent = detailText;
        if (elUpdated) {
          elUpdated.className =
            elUpdated.className.replace(/snapshot-\w+/g, "") +
            " " +
            statusClass;
          elUpdated.setAttribute("aria-label", detailText);
        }
      } catch (err) {
        console.error("Failed to update snapshot from RPC", err);
      }
    } else if (!append) {
      try {
        updateStockSnapshotLabel();
      } catch {
        void 0;
      }
    }

    if ((!rows || rows.length === 0) && !append) {
      elBody.innerHTML = `<tr><td colspan="${visibleCols()}">No rows found for the selected filters.</td></tr>`;
      if (isNarrowViewport()) renderCardStatus("empty");
    }

    try {
      updateFiltersButtonState();
    } catch {
      void 0;
    }
  } catch (err) {
    console.error(err);
    setMsg(err.message || String(err));
    if (append) {
      page = Math.max(1, page - 1);
      setScrollSentinelText("Could not load more");
    } else {
      if (elBody)
        elBody.innerHTML = `<tr><td colspan="${visibleCols()}">Error loading data.</td></tr>`;
      if (isNarrowViewport())
        renderCardStatus("error", err.message || String(err));
      applyResultsViewMode();
    }
    try {
      updateFiltersButtonState();
    } catch {
      void 0;
    }
  } finally {
    if (gen === __queryGen) __queryLoading = false;
  }
}

/* ───────────────────── Render ───────────────────── */
function renderRows(rows) {
  if (!elBody) return;
  elBody.innerHTML = rows
    .map((r, i) => {
      // compute row-wise overall aggregates (safely treat null/undefined as 0)
      const stIK = Number(r.stock_ik) || 0;
      const stKKD = Number(r.stock_kkd) || 0;
      const stOK = Number(r.stock_ok) || 0;
      const stockOverall = stIK + stKKD + stOK;

      const fIK = Number(r.forecast_ik) || 0;
      const fKKD = Number(r.forecast_kkd) || 0;
      const fOK = Number(r.forecast_ok) || 0;
      const forecastOverall = fIK + fKKD + fOK;
      const fAllNull = isTradedRow(r) && r.forecast_ik == null && r.forecast_kkd == null && r.forecast_ok == null;

      return `
    <tr data-row-idx="${i}">
      <td class="col-item" style="text-align:left">
        <div class="sc-item-inner">
        <button type="button" class="sc-btn sc-row-details" title="Details" aria-label="Details" data-row-idx="${i}">
          <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="1.2"/><path d="M12 8h.01" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M11.5 11h1v5h-1z" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
        <span class="sc-item-name">${escapeHtml(r.item || "")}</span>${originTagsHtml(r)}
        </div>
      </td>
      <td class="col-meta" style="text-align:center">${escapeHtml(
        String(r.pack_size ?? ""),
      )}</td>
      <td class="col-meta" style="text-align:center">${escapeHtml(
        r.uom || "",
      )}</td>
      <td class="col-stock" style="text-align:center" data-value="${Number(r.stock_ik) || 0}">${fmtInt(r.stock_ik)}</td>
      <td class="col-stock" style="text-align:center" data-value="${Number(r.stock_kkd) || 0}">${fmtInt(
        r.stock_kkd,
      )}</td>
      <td class="col-stock" style="text-align:center" data-value="${Number(r.stock_ok) || 0}">${fmtInt(r.stock_ok)}</td>
      <td class="col-overall" style="text-align:center" data-value="${Number(stockOverall) || 0}">${fmtInt(
        stockOverall,
      )}</td>
      ${
        state.showValue
          ? `
      <td class="col-value" style="text-align:center" data-value="${Number(r.stock_value_ik) || 0}">${fmtINR(
        r.stock_value_ik,
      )}</td>
      <td class="col-value" style="text-align:center" data-value="${Number(r.stock_value_kkd) || 0}">${fmtINR(
        r.stock_value_kkd,
      )}</td>
      <td class="col-value" style="text-align:center" data-value="${Number(r.stock_value_ok) || 0}">${fmtINR(
        r.stock_value_ok,
      )}</td>
      <td class="col-value" style="text-align:center" data-value="${Number(r.stock_value_overall) || 0}">${fmtINR(
        r.stock_value_overall,
      )}</td>
      `
          : ""
      }
      <td class="col-demand" style="text-align:center" data-value="${Number(r.forecast_ik) || 0}">${dmdInt(r, r.forecast_ik)}</td>
      <td class="col-demand" style="text-align:center" data-value="${Number(r.forecast_kkd) || 0}">${dmdInt(r, r.forecast_kkd)}</td>
      <td class="col-demand" style="text-align:center" data-value="${Number(r.forecast_ok) || 0}">${dmdInt(r, r.forecast_ok)}</td>
      <td class="col-overall" style="text-align:center" data-value="${Number(forecastOverall) || 0}">${fAllNull ? "—" : fmtInt(forecastOverall)}</td>
      <td class="col-mos" style="text-align:center" data-value="${Number(r.mos_ik) || 0}">${mosDash(r, r.mos_ik)}</td>
      <td class="col-mos" style="text-align:center" data-value="${Number(r.mos_kkd) || 0}">${mosDash(r, r.mos_kkd)}</td>
      <td class="col-mos" style="text-align:center" data-value="${Number(r.mos_ok) || 0}">${mosDash(r, r.mos_ok)}</td>
      <td class="col-overall" style="text-align:center" data-value="${Number(r.mos_overall) || 0}">${mosDash(r, r.mos_overall)}</td>
    </tr>`;
    })
    .join("");

  // iOS-friendly row selection — require double-tap/click to open modal
  Array.from(elBody.querySelectorAll("tr")).forEach((tr) => {
    function showTapToast() {
      try {
        // Use the unified selection toast (if available) so guidance doesn't
        // appear under the copy menu at bottom-right. Fall back to legacy
        // page message if the selection toast isn't exposed.
        if (
          window.scSelection &&
          typeof window.scSelection.showToast === "function"
        ) {
          window.scSelection.showToast("Tap 'Details' to see more", 1200);
        } else {
          setMsg("Tap 'Details' to see more");
        }
      } catch {
        /* ignore */
      }
    }

    function handleSelect(e) {
      try {
        // Don't apply row highlight for modifier-assisted spreadsheet selection
        if (e && (e.shiftKey || e.ctrlKey || e.metaKey)) return;
        // If the cell-selection module is active, don't run row selection handlers
        if (window.__sc_selectingCells) return;
        // If mobile Select mode is enabled, make row handlers inert
        try {
          if (
            window.scSelection &&
            window.scSelection.controller &&
            window.scSelection.controller.mobileSelectEnabled
          )
            return;
        } catch {}
        if (window.__sc_isDragging || __sc_isDragging) {
          __sc_isDragging = false;
          return;
        }
      } catch {
        /* ignore */
      }
      // Do not apply legacy row highlight classes — selection ownership is
      // handled by the cell-selection subsystem. Keep only the helper toast
      // to direct users to the explicit Details button.
      showTapToast();
    }

    // click handler (desktop)
    tr.addEventListener(
      "click",
      function (e) {
        if (__sc_ignoreNextClick) {
          __sc_ignoreNextClick = false;
          return;
        }
        handleSelect(e);
      },
      { passive: true },
    );

    // touchend handler (mobile)
    tr.addEventListener(
      "touchend",
      function (e) {
        // if dragging, ignore
        if (__sc_isDragging) {
          __sc_isDragging = false;
          __sc_ignoreNextClick = true;
          setTimeout(() => (__sc_ignoreNextClick = false), 300);
          return;
        }
        handleSelect(e);
        // prevent the following synthetic click from firing action again
        __sc_ignoreNextClick = true;
        setTimeout(() => (__sc_ignoreNextClick = false), 400);
      },
      { passive: true },
    );

    // track pointer movement to detect drag/scroll gestures
    tr.addEventListener(
      "touchmove",
      function () {
        __sc_isDragging = true;
      },
      { passive: true },
    );
    tr.addEventListener(
      "mousemove",
      function () {
        if (__sc_mouseDown) __sc_isDragging = true;
      },
      { passive: true },
    );
    // reset drag flag shortly after end to allow subsequent clicks
    tr.addEventListener(
      "mouseup",
      function () {
        setTimeout(() => (__sc_isDragging = false), 50);
      },
      { passive: true },
    );
    tr.addEventListener(
      "touchend",
      function () {
        setTimeout(() => (__sc_isDragging = false), 50);
      },
      { passive: true },
    );
    // Removed per-td touch handlers to avoid mobile yellow-row highlighting
    // and conflicts with the rectangular cell selection UX.
    // Attach explicit Details button handler (single-tap opens modal)
    const btn = tr.querySelector(".sc-row-details");
    if (btn) {
      const openForRow = (ev) => {
        try {
          ev.preventDefault();
          ev.stopPropagation();
        } catch (err) {
          void err;
        }
        // Prefer the dataset on the event target (button) to avoid stale
        // closure issues if DOM was re-rendered. Fall back to the row attr.
        const src = (ev && (ev.currentTarget || ev.target)) || null;
        let idx = NaN;
        try {
          if (src && src.dataset && src.dataset.rowIdx !== undefined)
            idx = Number(src.dataset.rowIdx);
        } catch {
          /* ignore */
        }
        if (!Number.isFinite(idx)) {
          idx = Number(tr.getAttribute("data-row-idx"));
        }
        if (!Number.isFinite(idx) || idx < 0) {
          console.warn("openForRow: invalid row index", idx, tr);
          return;
        }
        if (!Array.isArray(__lastRows) || idx >= __lastRows.length) {
          console.warn(
            "openForRow: row index out of range",
            idx,
            Array.isArray(__lastRows) ? __lastRows.length : 0,
          );
          return;
        }
        const r = __lastRows[idx];
        try {
          const trigger = src instanceof HTMLElement ? src : null;
          openRowModal(r, trigger);
        } catch (err) {
          console.error("openForRow error", err, { idx, r });
        }
      };
      btn.addEventListener("click", openForRow, { passive: false });
      btn.addEventListener("touchend", openForRow, { passive: false });
    }
  });
}

/* ───────────────────── Export CSV ───────────────────── */
async function exportCSV() {
  try {
    setMsg("");
    // Use RPC to fetch pages so export matches the table exactly
    const filters = buildStockCheckerFiltersPayload();
    const PAGE = 500; // RPC page size
    const CAP = 20000;
    let out = [];
    let exportTotals = null;
    let p = 1;
    while (out.length < CAP) {
      const { data, error } = await supabase.rpc("stock_checker_query", {
        p_filters: filters,
        p_page: p,
        p_page_size: PAGE,
        p_sort_col: state.sort && state.sort.col ? state.sort.col : null,
        p_sort_dir: state.sort && state.sort.dir ? state.sort.dir : null,
      });
      if (error) throw error;
      const rows = (data && data.rows) || [];
      if (p === 1 && data && data.totals) exportTotals = data.totals;
      if (!rows || !rows.length) break;
      out = out.concat(rows);
      if (rows.length < PAGE) break;
      p++;
    }

    const rows = out;
    if (!rows.length) {
      setMsg("No rows to export.");
      return;
    }

    const headers = [
      "Category",
      "Sub-category",
      "Group",
      "Sub-group",
      "Item",
      "Pack Size",
      "UOM",
      "Stock IK",
      "Stock KKD",
      "Stock OK",
      "Stock (overall)",
      "Demand IK",
      "Demand KKD",
      "Demand OK",
      "Demand (overall)",
      "MOS IK",
      "MOS KKD",
      "MOS OK",
      "MOS overall",
      "Product ID",
      "SKU ID",
      "Value IK",
      "Value KKD",
      "Value OK",
      "Value Overall",
      "Rate IK",
      "Rate KKD",
      "Rate OK",
      "Rate Overall",
      "Origin",
      "SKU status",
    ];
    const csv = [
      headers.join(","),
      ...rows.map((r) =>
        [
          r.category_name,
          r.sub_category_name,
          r.product_group_name,
          r.sub_group_name,
          r.item,
          r.pack_size,
          r.uom,
          r.stock_ik,
          r.stock_kkd,
          r.stock_ok,
          // compute overalls for CSV too (treat null as 0)
          (Number(r.stock_ik) || 0) +
            (Number(r.stock_kkd) || 0) +
            (Number(r.stock_ok) || 0),
          r.forecast_ik,
          r.forecast_kkd,
          r.forecast_ok,
          isTradedRow(r) && r.forecast_ik == null && r.forecast_kkd == null && r.forecast_ok == null
            ? ""
            : (Number(r.forecast_ik) || 0) +
              (Number(r.forecast_kkd) || 0) +
              (Number(r.forecast_ok) || 0),
          r.mos_ik,
          r.mos_kkd,
          r.mos_ok,
          r.mos_overall,
          r.product_id,
          r.sku_id,
          r.stock_value_ik,
          r.stock_value_kkd,
          r.stock_value_ok,
          r.stock_value_overall,
          r.rate_ik,
          r.rate_kkd,
          r.rate_ok,
          r.rate_overall,
          r.is_traded_product === true ? "Traded" : r.is_traded_product === false ? "Manufactured" : "",
          r.sku_is_active === false ? "Inactive" : r.sku_is_active === true ? "Active" : "",
        ]
          .map(csvEscape)
          .join(","),
      ),
      ...(exportTotals
        ? [
            "",
            ["Total value (server)", "overall", exportTotals.value_overall, "manufactured", exportTotals.value_manufactured, "traded", exportTotals.value_traded].map(csvEscape).join(","),
          ]
        : []),
    ].join("\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `stock_checker_export_${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    URL.revokeObjectURL(url);
    a.remove();
  } catch (err) {
    console.error(err);
    setMsg("Export failed: " + (err.message || String(err)));
  }
}

// Manufacturing coverage documents never include traded products (no forecast or cover applies to bought-in goods).
// Origin comes from the authorised products read; if it cannot be read the document is not produced (never silently unfiltered).
async function fetchTradedProductIds() {
  const { data, error } = await supabase
    .from("products")
    .select("id")
    .eq("is_traded_product", true);
  if (error) throw error;
  return (data || []).map((r) => Number(r.id)).filter((n) => Number.isFinite(n));
}
function withoutTraded(query, tradedIds) {
  return tradedIds.length ? query.not("product_id", "in", `(${tradedIds.join(",")})`) : query;
}

/* ───────────────────── Export Coverage PDF (page break at 'SIDDHA') ───────────────────── */
async function exportCoveragePDF() {
  if (__pdfExporting) return;
  __pdfExporting = true;
  const btn = $("sc-export-pdf");
  if (btn) btn.disabled = true;

  try {
    setMsg("");
    if (!(await loadPdfEngine())) return; // sets its own failure message; next click retries

    // 1) FETCH DATA
    const sel =
      "category_name,product_group_name,sub_group_name," +
      "item,pack_size," +
      "stock_ik,forecast_ik,mos_ik," +
      "stock_kkd,forecast_kkd,mos_kkd," +
      "stock_ok,forecast_ok,mos_ok," +
      "shade_flag";

    const tradedIds = await fetchTradedProductIds();
    const { data: rows, error } = await withoutTraded(supabase.from("v_stock_checker").select(sel), tradedIds)
      .order("category_name")
      .order("product_group_name")
      .order("sub_group_name")
      .order("item")
      .order("pack_size")
      .limit(20000);

    if (error) throw error;
    const records = (rows || []).filter((r) => r && r.item);

    // 2) CONSTANTS / HELPERS
    const HEAD = [
      "SN",
      "ITEM PACK",
      "STOCK\nIK",
      "DEMAND\nIK",
      "MOS\nIK",
      "STOCK\nKKD",
      "DEMAND\nKKD",
      "MOS\nKKD",
      "STOCK\nOK",
      "DEMAND\nOK",
      "MOS\nOK",
    ];
    const I = (v) => (v == null ? "" : Number(v).toFixed(0));
    const M = (v) => (v == null ? "" : Number(v).toFixed(2));
    const itemPack = (r) =>
      `${(r.item || "").trim()}_${String(r.pack_size ?? "").trim()}`;
    const isSiddha = (cat) =>
      String(cat || "")
        .trim()
        .toUpperCase() === "SIDDHA";

    // Build one unified body creator so both tables look the same.
    function buildBody(recs) {
      const body = [];
      let prevCat = null;
      let prevSub = null;
      let sn = 0;

      for (const r of recs) {
        const cat = r.category_name || "";
        const sub = r.sub_group_name || "";

        // Category header, also resets SN
        if (cat !== prevCat) {
          body.push([{ content: String(cat).toUpperCase(), _h: "cat" }]);
          prevCat = cat;
          prevSub = null;
          sn = 0;
        }

        // Sub-group header
        if (sub !== prevSub) {
          body.push([{ content: sub, _h: "sub" }]);
          prevSub = sub;
        }

        const shade = r.shade_flag === true;
        body.push([
          { content: ++sn, __shade: shade },
          { content: itemPack(r), __shade: shade },
          I(r.stock_ik),
          I(r.forecast_ik),
          M(r.mos_ik),
          I(r.stock_kkd),
          I(r.forecast_kkd),
          M(r.mos_kkd),
          I(r.stock_ok),
          I(r.forecast_ok),
          M(r.mos_ok),
        ]);
      }
      return body;
    }

    // 3) SPLIT at first 'SIDDHA'
    let splitIdx = records.findIndex((r) => isSiddha(r.category_name));
    if (splitIdx < 0) splitIdx = records.length; // no SIDDHA → single table

    const partA = records.slice(0, splitIdx); // before SIDDHA
    const partB = records.slice(splitIdx); // SIDDHA and after

    const doc = new window.jspdf.jsPDF({ unit: "pt", format: "a4" });
    const margin = { l: 36, r: 36, t: 56, b: 48 };
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();

    const TITLE = "STOCK COVERAGE REPORT";
    const ORG = "Santhigiri Ayurveda Siddha Vaidyasala";
    const today = new Date().toLocaleDateString("en-GB");

    const drawHeaderFooter = () => {
      // header
      doc.setFont("helvetica", "bold").setFontSize(10);
      doc.text(TITLE, margin.l, margin.t - 26, { baseline: "bottom" });
      doc.setFont("helvetica", "normal");
      doc.text(today, pageW - margin.r, margin.t - 26, {
        align: "right",
        baseline: "bottom",
      });

      // footer
      const y = pageH - 16;
      doc.text(ORG, margin.l, y, { baseline: "bottom" });
      doc.text(
        `Page ${doc.internal.getCurrentPageInfo().pageNumber}`,
        pageW - margin.r,
        y,
        { align: "right", baseline: "bottom" },
      );
    };

    const W_SN = 24;
    const W_PACK = 150;
    const columnStyles = {
      0: { cellWidth: W_SN, halign: "center" },
      1: { cellWidth: W_PACK, halign: "left", overflow: "linebreak" },
    };

    const didParseCell = ({ section, row, cell }) => {
      if (section !== "body" || !row || !cell) return;

      // Expand category/sub headers across all columns
      if (
        Array.isArray(row.raw) &&
        row.raw.length === 1 &&
        row.raw[0] &&
        row.raw[0]._h
      ) {
        cell.colSpan = HEAD.length;
        cell.styles.fontStyle = "bold";
        cell.styles.halign = "left";
        cell.styles.fillColor = [255, 255, 255];
        return;
      }

      // Shading for data rows (marked in first two cells)
      const shaded =
        Array.isArray(row.raw) &&
        ((row.raw[0] && row.raw[0].__shade === true) ||
          (row.raw[1] && row.raw[1].__shade === true));
      if (shaded) cell.styles.fillColor = [235, 235, 235];
    };

    function renderTable(body) {
      runAutoTable(doc, {
        head: [HEAD],
        body,
        margin,
        startY: margin.t + 2,
        tableWidth: "auto",
        theme: "grid",
        styles: {
          fontSize: 8.5,
          halign: "center",
          valign: "middle",
          lineColor: [0, 0, 0],
          lineWidth: 0.5,
          textColor: [0, 0, 0],
          cellPadding: { top: 2, bottom: 2, left: 3, right: 3 },
          overflow: "visible",
        },
        headStyles: {
          fontStyle: "bold",
          fontSize: 7.5,
          fillColor: [255, 255, 255],
          textColor: [0, 0, 0],
          lineColor: [0, 0, 0],
          lineWidth: 0.5,
          overflow: "linebreak",
        },
        bodyStyles: { fillColor: [255, 255, 255] },
        columnStyles,
        showHead: "everyPage",
        rowPageBreak: "avoid",
        didParseCell,
        didDrawPage: drawHeaderFooter,
      });
    }

    // 4) RENDER
    if (partA.length > 0) {
      renderTable(buildBody(partA));
    }

    if (partB.length > 0) {
      if (partA.length > 0) doc.addPage(); // force new page exactly at SIDDHA
      renderTable(buildBody(partB));
    }

    // 5) SAVE
    doc.save(
      `Stock_Coverage_Report_${new Date().toISOString().slice(0, 10)}.pdf`,
    );
  } catch (err) {
    console.error(err);
    setMsg("PDF export failed: " + (err.message || String(err)));
  } finally {
    __pdfExporting = false;
    if (btn) btn.disabled = false;
  }
}

// Aggregated region report: IK + KKD combined into IK columns
async function exportCoveragePDFRegion() {
  if (__pdfExporting) return;
  __pdfExporting = true;
  const btn = $("sc-export-region");
  if (btn) btn.disabled = true;

  try {
    setMsg("");
    if (!(await loadPdfEngine())) return; // sets its own failure message; next click retries

    // 1) FETCH DATA (same fields)
    const sel =
      "category_name,product_group_name,sub_group_name," +
      "item,pack_size," +
      "stock_ik,forecast_ik,mos_ik," +
      "stock_kkd,forecast_kkd,mos_kkd," +
      "stock_ok,forecast_ok,mos_ok," +
      "shade_flag";

    const tradedIds = await fetchTradedProductIds();
    const { data: rows, error } = await withoutTraded(supabase.from("v_stock_checker").select(sel), tradedIds)
      .order("category_name")
      .order("product_group_name")
      .order("sub_group_name")
      .order("item")
      .order("pack_size")
      .limit(20000);

    if (error) throw error;
    const records = (rows || []).filter((r) => r && r.item);

    // 2) BUILD HEAD and helpers (aggregated)
    const HEAD = [
      "SN",
      "ITEM PACK",
      "STOCK\nIK",
      "DEMAND\nIK",
      "MOS\nIK",
      "STOCK\nOK",
      "DEMAND\nOK",
      "MOS\nOK",
    ];
    const I = (v) => (v == null ? "" : Number(v).toFixed(0));
    const M = (v) => (v == null ? "" : Number(v).toFixed(2));
    const itemPack = (r) =>
      `${(r.item || "").trim()}_${String(r.pack_size ?? "").trim()}`;
    const isSiddha = (cat) =>
      String(cat || "")
        .trim()
        .toUpperCase() === "SIDDHA";

    function buildBodyAgg(recs) {
      const body = [];
      let prevCat = null;
      let prevSub = null;
      let sn = 0;

      for (const r of recs) {
        const cat = r.category_name || "";
        const sub = r.sub_group_name || "";

        if (cat !== prevCat) {
          body.push([{ content: String(cat).toUpperCase(), _h: "cat" }]);
          prevCat = cat;
          prevSub = null;
          sn = 0;
        }

        if (sub !== prevSub) {
          body.push([{ content: sub, _h: "sub" }]);
          prevSub = sub;
        }

        const shade = r.shade_flag === true;

        // Aggregate IK + KKD into IK columns
        const stockIK = (Number(r.stock_ik) || 0) + (Number(r.stock_kkd) || 0);
        const forecastIK =
          (Number(r.forecast_ik) || 0) + (Number(r.forecast_kkd) || 0);
        // Compute MOS IK as a ratio of aggregated stock/demand; guard zero/blank demand
        const mosIK = forecastIK > 0 ? stockIK / forecastIK : null;

        body.push([
          { content: ++sn, __shade: shade },
          { content: itemPack(r), __shade: shade },
          I(stockIK),
          I(forecastIK),
          M(mosIK),
          I(r.stock_ok),
          I(r.forecast_ok),
          M(r.mos_ok),
        ]);
      }
      return body;
    }

    // 3) split at SIDDHA (same as original)
    let splitIdx = records.findIndex((r) => isSiddha(r.category_name));
    if (splitIdx < 0) splitIdx = records.length;

    const partA = records.slice(0, splitIdx);
    const partB = records.slice(splitIdx);

    const doc = new window.jspdf.jsPDF({ unit: "pt", format: "a4" });
    const margin = { l: 36, r: 36, t: 56, b: 48 };
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();

    const TITLE = "STOCK COVERAGE REPORT (REGION AGG)";
    const ORG = "Santhigiri Ayurveda Siddha Vaidyasala";
    const today = new Date().toLocaleDateString("en-GB");

    const drawHeaderFooter = () => {
      doc.setFont("helvetica", "bold").setFontSize(10);
      doc.text(TITLE, margin.l, margin.t - 26, { baseline: "bottom" });
      doc.setFont("helvetica", "normal");
      doc.text(today, pageW - margin.r, margin.t - 26, {
        align: "right",
        baseline: "bottom",
      });

      const y = pageH - 16;
      doc.text(ORG, margin.l, y, { baseline: "bottom" });
      doc.text(
        `Page ${doc.internal.getCurrentPageInfo().pageNumber}`,
        pageW - margin.r,
        y,
        { align: "right", baseline: "bottom" },
      );
    };

    const W_SN = 24;
    const W_PACK = 150;
    const columnStyles = {
      0: { cellWidth: W_SN, halign: "center" },
      1: { cellWidth: W_PACK, halign: "left", overflow: "linebreak" },
    };

    const didParseCell = ({ section, row, cell }) => {
      if (section !== "body" || !row || !cell) return;
      if (
        Array.isArray(row.raw) &&
        row.raw.length === 1 &&
        row.raw[0] &&
        row.raw[0]._h
      ) {
        cell.colSpan = HEAD.length;
        cell.styles.fontStyle = "bold";
        cell.styles.halign = "left";
        cell.styles.fillColor = [255, 255, 255];
        return;
      }

      const shaded =
        Array.isArray(row.raw) &&
        ((row.raw[0] && row.raw[0].__shade === true) ||
          (row.raw[1] && row.raw[1].__shade === true));
      if (shaded) cell.styles.fillColor = [235, 235, 235];
    };

    function renderTable(body) {
      runAutoTable(doc, {
        head: [HEAD],
        body,
        margin,
        startY: margin.t + 2,
        tableWidth: "auto",
        theme: "grid",
        styles: {
          fontSize: 8.5,
          halign: "center",
          valign: "middle",
          lineColor: [0, 0, 0],
          lineWidth: 0.5,
          textColor: [0, 0, 0],
          cellPadding: { top: 2, bottom: 2, left: 3, right: 3 },
          overflow: "visible",
        },
        headStyles: {
          fontStyle: "bold",
          fontSize: 7.5,
          fillColor: [255, 255, 255],
          textColor: [0, 0, 0],
          lineColor: [0, 0, 0],
          lineWidth: 0.5,
          overflow: "linebreak",
        },
        bodyStyles: { fillColor: [255, 255, 255] },
        columnStyles,
        showHead: "everyPage",
        rowPageBreak: "avoid",
        didParseCell,
        didDrawPage: drawHeaderFooter,
      });
    }

    if (partA.length > 0) {
      renderTable(buildBodyAgg(partA));
    }

    if (partB.length > 0) {
      if (partA.length > 0) doc.addPage();
      renderTable(buildBodyAgg(partB));
    }

    doc.save(
      `Stock_Coverage_Report_Region_${new Date()
        .toISOString()
        .slice(0, 10)}.pdf`,
    );
  } catch (err) {
    console.error(err);
    setMsg("PDF export failed: " + (err.message || String(err)));
  } finally {
    __pdfExporting = false;
    if (btn) btn.disabled = false;
  }
}

// HO Depot report: Godown-level without considering KKD depot values
async function exportCoveragePDFHODepot() {
  if (__pdfExporting) return;
  __pdfExporting = true;
  const btn = $("sc-export-ho");
  if (btn) btn.disabled = true;

  try {
    setMsg("");
    if (!(await loadPdfEngine())) return; // sets its own failure message; next click retries

    // 1) FETCH DATA (same fields as others)
    const sel =
      "category_name,product_group_name,sub_group_name," +
      "item,pack_size," +
      "stock_ik,forecast_ik,mos_ik," +
      "stock_kkd,forecast_kkd,mos_kkd," +
      "stock_ok,forecast_ok,mos_ok," +
      "shade_flag";

    const tradedIds = await fetchTradedProductIds();
    const { data: rows, error } = await withoutTraded(supabase.from("v_stock_checker").select(sel), tradedIds)
      .order("category_name")
      .order("product_group_name")
      .order("sub_group_name")
      .order("item")
      .order("pack_size")
      .limit(20000);

    if (error) throw error;
    const records = (rows || []).filter((r) => r && r.item);

    // 2) HEAD and helpers: omit KKD entirely, compute MOS IK without KKD influence
    const HEAD = [
      "SN",
      "ITEM PACK",
      "STOCK\nIK",
      "DEMAND\nIK",
      "MOS\nIK",
      "STOCK\nOK",
      "DEMAND\nOK",
      "MOS\nOK",
    ];
    const I = (v) => (v == null ? "" : Number(v).toFixed(0));
    const M = (v) => (v == null ? "" : Number(v).toFixed(2));
    const itemPack = (r) =>
      `${(r.item || "").trim()}_${String(r.pack_size ?? "").trim()}`;
    const isSiddha = (cat) =>
      String(cat || "")
        .trim()
        .toUpperCase() === "SIDDHA";

    function buildBodyHO(recs) {
      const body = [];
      let prevCat = null;
      let prevSub = null;
      let sn = 0;

      for (const r of recs) {
        const cat = r.category_name || "";
        const sub = r.sub_group_name || "";

        if (cat !== prevCat) {
          body.push([{ content: String(cat).toUpperCase(), _h: "cat" }]);
          prevCat = cat;
          prevSub = null;
          sn = 0;
        }

        if (sub !== prevSub) {
          body.push([{ content: sub, _h: "sub" }]);
          prevSub = sub;
        }

        const shade = r.shade_flag === true;

        // IK only (no KKD influence)
        const stockIK = Number(r.stock_ik) || 0;
        const forecastIK = Number(r.forecast_ik) || 0;
        const mosIK = forecastIK > 0 ? stockIK / forecastIK : null;

        body.push([
          { content: ++sn, __shade: shade },
          { content: itemPack(r), __shade: shade },
          I(stockIK),
          I(forecastIK),
          M(mosIK),
          I(r.stock_ok),
          I(r.forecast_ok),
          M(r.mos_ok),
        ]);
      }
      return body;
    }

    // 3) split at SIDDHA (same behavior)
    let splitIdx = records.findIndex((r) => isSiddha(r.category_name));
    if (splitIdx < 0) splitIdx = records.length;

    const partA = records.slice(0, splitIdx);
    const partB = records.slice(splitIdx);

    const doc = new window.jspdf.jsPDF({ unit: "pt", format: "a4" });
    const margin = { l: 36, r: 36, t: 56, b: 48 };
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();

    const TITLE = "STOCK COVERAGE REPORT - HO DEPOT";
    const ORG = "Santhigiri Ayurveda Siddha Vaidyasala";
    const today = new Date().toLocaleDateString("en-GB");

    const drawHeaderFooter = () => {
      doc.setFont("helvetica", "bold").setFontSize(10);
      doc.text(TITLE, margin.l, margin.t - 26, { baseline: "bottom" });
      doc.setFont("helvetica", "normal");
      doc.text(today, pageW - margin.r, margin.t - 26, {
        align: "right",
        baseline: "bottom",
      });

      const y = pageH - 16;
      doc.text(ORG, margin.l, y, { baseline: "bottom" });
      doc.text(
        `Page ${doc.internal.getCurrentPageInfo().pageNumber}`,
        pageW - margin.r,
        y,
        { align: "right", baseline: "bottom" },
      );
    };

    const W_SN = 24;
    const W_PACK = 150;
    const columnStyles = {
      0: { cellWidth: W_SN, halign: "center" },
      1: { cellWidth: W_PACK, halign: "left", overflow: "linebreak" },
    };

    const didParseCell = ({ section, row, cell }) => {
      if (section !== "body" || !row || !cell) return;

      if (
        Array.isArray(row.raw) &&
        row.raw.length === 1 &&
        row.raw[0] &&
        row.raw[0]._h
      ) {
        cell.colSpan = HEAD.length;
        cell.styles.fontStyle = "bold";
        cell.styles.halign = "left";
        cell.styles.fillColor = [255, 255, 255];
        return;
      }

      const shaded =
        Array.isArray(row.raw) &&
        ((row.raw[0] && row.raw[0].__shade === true) ||
          (row.raw[1] && row.raw[1].__shade === true));
      if (shaded) cell.styles.fillColor = [235, 235, 235];
    };

    function renderTable(body) {
      runAutoTable(doc, {
        head: [HEAD],
        body,
        margin,
        startY: margin.t + 2,
        tableWidth: "auto",
        theme: "grid",
        styles: {
          fontSize: 8.5,
          halign: "center",
          valign: "middle",
          lineColor: [0, 0, 0],
          lineWidth: 0.5,
          textColor: [0, 0, 0],
          cellPadding: { top: 2, bottom: 2, left: 3, right: 3 },
          overflow: "visible",
        },
        headStyles: {
          fontStyle: "bold",
          fontSize: 7.5,
          fillColor: [255, 255, 255],
          textColor: [0, 0, 0],
          lineColor: [0, 0, 0],
          lineWidth: 0.5,
          overflow: "linebreak",
        },
        bodyStyles: { fillColor: [255, 255, 255] },
        columnStyles,
        showHead: "everyPage",
        rowPageBreak: "avoid",
        didParseCell,
        didDrawPage: drawHeaderFooter,
      });
    }

    if (partA.length > 0) {
      renderTable(buildBodyHO(partA));
    }

    if (partB.length > 0) {
      if (partA.length > 0) doc.addPage();
      renderTable(buildBodyHO(partB));
    }

    doc.save(
      `Stock_Coverage_Report_HO_Depot_${new Date()
        .toISOString()
        .slice(0, 10)}.pdf`,
    );
  } catch (err) {
    console.error(err);
    setMsg("PDF export failed: " + (err.message || String(err)));
  } finally {
    __pdfExporting = false;
    if (btn) btn.disabled = false;
  }
}

/* ────────────── CLEAR (for PWA HOME) ────────────── */
function clearAll() {
  if (elItemSel) {
    if (typeof elItemSel._clear === "function") elItemSel._clear();
    else elItemSel.value = "";
  }
  selectedProductId = "";

  if (elPackSize) elPackSize.value = "";
  if (elUOM) elUOM.textContent = "";

  if (drawerCat) drawerCat.value = "";
  if (drawerSubcat) drawerSubcat.value = "";
  if (drawerPgroup) drawerPgroup.value = "";
  if (drawerSgroup) drawerSgroup.value = "";

  setChip(elQfMosLt3, false);
  setChip(elQfRaso, false);
  state.quick = { mosLt3: false, raso: false };
  state.origin = "all";
  { const o = document.getElementById("sc-origin"); if (o) o.value = "all"; }

  const classifDrawer = $("drawer-classification");
  const advDrawer = $("drawer-advanced");
  if (classifDrawer) {
    if (typeof classifDrawer.open !== "undefined") classifDrawer.open = false;
    classifDrawer.removeAttribute("open");
  }
  if (advDrawer) {
    if (typeof advDrawer.open !== "undefined") advDrawer.open = false;
    advDrawer.removeAttribute("open");
  }

  [exCat, exSubcat, exPgroup, exSgroup].forEach((sel) => {
    if (!sel) return;
    Array.from(sel.options).forEach((o) => (o.selected = false));
    try {
      if (sel._selectedIds instanceof Set) sel._selectedIds.clear();
    } catch {
      void 0;
    }
  });
  // If multi-checkbox dropdowns exist, uncheck their checkboxes and
  // refresh the trigger button text so the UI reflects cleared selects.
  try {
    document.querySelectorAll(".multi-btn").forEach((btn) => {
      try {
        const tgt = btn.dataset.target;
        if (tgt) {
          const list = document.getElementById(tgt);
          if (list)
            list
              .querySelectorAll('input[type="checkbox"]')
              .forEach((cb) => (cb.checked = false));
          // derive select id by removing -list suffix (ex-cat-list -> ex-cat)
          const selId = tgt.replace(/-list$/, "");
          const sel = document.getElementById(selId);
          if (sel) {
            // ensure underlying select has no selected options (already done above)
          }
        }
        if (typeof btn._updateText === "function") btn._updateText();
      } catch {
        void 0;
      }
    });
  } catch {
    void 0;
  }
  [mosIkEn, mosOkEn, mosOvEn, mosKkdEn].forEach(
    (el) => el && (el.checked = false),
  );
  [mosIkOp, mosOkOp, mosOvOp, mosKkdOp].forEach((el) => {
    if (!el) return;
    try {
      el.value = "gt";
      // Programmatic value change should also notify listeners so placeholders
      // and v2 visibility update via wireBetween()
      el.dispatchEvent(new Event("change", { bubbles: true }));
    } catch {
      try {
        el.value = "gt";
      } catch {
        void 0;
      }
    }
  });
  [
    mosIkV1,
    mosOkV1,
    mosOvV1,
    mosIkV2,
    mosOkV2,
    mosOvV2,
    mosKkdV1,
    mosKkdV2,
  ].forEach((el) => el && (el.value = ""));
  [mosIkNN, mosOkNN, mosOvNN, mosKkdNN].forEach(
    (el) => el && (el.checked = false),
  );
  if (advCount) advCount.style.display = "none";

  Object.assign(state, {
    origin: "all",
    pack_size: "",
    uom: "",
    category_id: "",
    sub_category_id: "",
    product_group_id: "",
    sub_group_id: "",
    ex: { cats: [], subcats: [], pgroups: [], sgroups: [] },
    mos: {
      ik: { en: false, op: "gt", v1: "", v2: "", notNull: false },
      kkd: { en: false, op: "gt", v1: "", v2: "", notNull: false },
      ok: { en: false, op: "gt", v1: "", v2: "", notNull: false },
      ov: { en: false, op: "gt", v1: "", v2: "", notNull: false },
    },
    quick: { mosLt3: false, raso: false, capsTabs: false, samples: false },
  });

  setChip(elQfMosLt3, false);
  setChip(elQfRaso, false);
  setChip(elQfCapsTabs, false);
  setChip(elQfSamples, false);

  // clear any preset-managed ids so Clear truly resets UI state
  try {
    __presetManaged.capsTabs = new Set();
    syncExPgroupUI();
  } catch {
    void 0;
  }

  page = 1;
  runQuery();
}
