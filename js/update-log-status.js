import { supabase } from "../public/shared/js/supabaseClient.js";
import { installHomeNavigation } from "../public/shared/js/sasv-home-nav.js";
import { requireAuthAndPermission } from "../public/shared/js/appAuth.js";
import { bootstrapApp } from "../public/shared/js/appBootstrap.js";
/* global confirmDatePlugin, flatpickr */

/**
 * Base Flatpickr configuration shared across date inputs.
 */
const fpBase = {
  dateFormat: "d-m-Y",
  allowInput: true,
  clickOpens: true,
  plugins: [
    confirmDatePlugin({
      showTodayButton: true,
      showClearButton: true,
      showConfirmButton: false,
      todayText: "Today",
      clearText: "Clear",
    }),
  ],
};

/**
 * Parse a string in "DD-MM-YYYY" format into a Date object.
 * @param {string} s - The date string.
 * @returns {Date}
 */
const parseDMY = (s) => {
  const [d, m, y] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};

/**
 * Format a Date object into "DD-MM-YYYY" string.
 * @param {Date} d - The date to format.
 * @returns {string}
 */
const formatDMY = (d) =>
  `${String(d.getDate()).padStart(2, "0")}-${String(d.getMonth() + 1).padStart(
    2,
    "0",
  )}-${d.getFullYear()}`;

/**
 * Attach an input mask to a text field so that only digits and hyphens
 * can be entered, formatted as DD-MM-YYYY.
 * @param {HTMLInputElement} el
 */
const attachMask = (el) => {
  el.addEventListener("input", () => {
    let v = el.value.replace(/\D/g, "").slice(0, 8);
    if (v.length > 2) v = v.slice(0, 2) + "-" + v.slice(2);
    if (v.length > 5) v = v.slice(0, 5) + "-" + v.slice(5);
    el.value = v;
  });
};

/**
 * Fetch all rows for a Supabase query using ranged pagination.
 * Accepts a query builder (e.g. supabase.from(...).select(...)) and
 * returns combined results across multiple ranged requests.
 * @param {object} q - Supabase query builder
 * @param {number} batchSize - rows per request
 * @returns {Promise<{data:Array, error:object|null}>}
 */
async function fetchAllQuery(q, batchSize = 200) {
  let from = 0;
  const all = [];
  while (true) {
    const { data, error } = await q.range(from, from + batchSize - 1);
    if (error) return { data: all, error };
    if (!data || data.length === 0) break;
    all.push(...data);
    if (data.length < batchSize) break;
    from += batchSize;
  }
  return { data: all, error: null };
}

// ── Integrated row model (WORK_LOG + FG_BULK_CURRENT_LOCATION) ───────────────

const ROW_TYPE_WORK_LOG = "WORK_LOG";
const ROW_TYPE_FG_BULK_CURRENT_LOCATION = "FG_BULK_CURRENT_LOCATION";
const FG_BULK_STORAGE_ACTIVITY = "FG bulk storage";
const FG_BULK_RPC_PAGE_SIZE = 200;
const FG_BULK_MAX_ROWS = 500;

const sortCollator = new Intl.Collator("en", {
  numeric: true,
  sensitivity: "base",
});

function isFgBulkStorageActivity(activity) {
  return (
    String(activity || "")
      .trim()
      .toLowerCase() === "fg bulk storage"
  );
}

function normalizeWorkLogRow(r) {
  return {
    row_type: ROW_TYPE_WORK_LOG,
    id: r.id,
    log_date: r.log_date,
    item: r.item,
    batch_number: r.batch_number,
    batch_size: r.batch_size,
    batch_uom: r.batch_uom,
    section_id: r.section_id,
    plant_id: r.plant_id,
    activity: r.activity,
    status: r.status,
    due_date: r.due_date,
  };
}

function normalizeFgBulkRow(r) {
  return {
    row_type: ROW_TYPE_FG_BULK_CURRENT_LOCATION,
    source_key: r.source_key ?? "",
    product_id: r.product_id ?? null,
    item: r.item,
    batch_number: r.batch_number,
    activity: FG_BULK_STORAGE_ACTIVITY,
    status: "In Storage",
    qty: r.qty_base ?? r.qty ?? null,
    uom: r.uom ?? "",
    section_id: r.section_id ?? null,
    subsection_id: r.subsection_id ?? null,
    area_id: r.area_id ?? null,
    plant_id: r.plant_id ?? null,
    section_name: r.section_name ?? "",
    subsection_name: r.subsection_name ?? "",
    area_name: r.area_name ?? "",
    plant_name: r.plant_name ?? "",
  };
}

function shouldLoadFgBulkRows() {
  const statusFilter = (sStatusFilter?.value || "").trim();
  if (statusFilter === "Doing" || statusFilter === "On Hold") return false;

  const activityFilter = (sActivity?.value || "").trim();
  if (activityFilter && !isFgBulkStorageActivity(activityFilter)) return false;

  if (sLogDate?.value) return false;
  if (sOverdue?.checked) return false;

  return true;
}

function applyFgBulkLocationFilters(rows) {
  let out = rows;
  if (sSection?.value) {
    out = out.filter(
      (r) => String(r.section_id ?? "") === String(sSection.value),
    );
  }
  if (sSub?.value) {
    out = out.filter(
      (r) => String(r.subsection_id ?? "") === String(sSub.value),
    );
  }
  if (sArea?.value) {
    out = out.filter((r) => String(r.area_id ?? "") === String(sArea.value));
  }
  return out;
}

function fmtQtyDisplay(v) {
  if (v === null || v === undefined || v === "") return "";
  const n = Number(v);
  if (Number.isNaN(n)) return String(v);
  return n.toLocaleString(undefined, { maximumFractionDigits: 4 });
}

function escAttr(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;");
}

function plantLabelForRow(row) {
  if (row.row_type === ROW_TYPE_FG_BULK_CURRENT_LOCATION) {
    return row.plant_name || "";
  }
  return plantMap[row.plant_id] || "";
}

function sortMergedRows(rows) {
  const typeOrder = {
    [ROW_TYPE_WORK_LOG]: 0,
    [ROW_TYPE_FG_BULK_CURRENT_LOCATION]: 1,
  };
  rows.sort((a, b) => {
    const it = a.item.localeCompare(b.item, undefined, { sensitivity: "base" });
    if (it) return it;
    const bn = String(a.batch_number ?? "").localeCompare(
      String(b.batch_number ?? ""),
      undefined,
      { numeric: true },
    );
    if (bn) return bn;
    const pl = sortCollator.compare(plantLabelForRow(a), plantLabelForRow(b));
    if (pl) return pl;
    const to = typeOrder[a.row_type] - typeOrder[b.row_type];
    if (to) return to;
    if (
      a.row_type === ROW_TYPE_WORK_LOG &&
      b.row_type === ROW_TYPE_WORK_LOG &&
      a.log_date &&
      b.log_date
    ) {
      return new Date(a.log_date) - new Date(b.log_date);
    }
    return 0;
  });
}

function openFgBulkTransfer(item, batch) {
  const url = new URL("fg-bulk-internal-transfer.html", window.location.href);
  if (item) url.searchParams.set("item", item);
  if (batch) url.searchParams.set("bn", batch);
  const absUrl = url.toString();
  if (window.app?.openModuleUrl) {
    window.app.openModuleUrl(absUrl, { width: 1200, height: 800 });
  } else {
    window.open(absUrl, "_blank", "noopener");
  }
}

function renderWorkLogRow(row) {
  const act = row.activity.toLowerCase().trim();
  const allowStorage = ["intermediate storage", "fg bulk storage"].includes(
    act,
  );

  return `
    <tr data-row-type="${ROW_TYPE_WORK_LOG}">
      <td>${new Date(row.log_date).toLocaleDateString("en-GB")}</td>
      <td>${row.item}</td>
      <td>${row.batch_number}</td>
      <td>${row.batch_size ?? ""}</td>
      <td>${row.batch_uom ?? ""}</td>
      <td>${sectionMap[row.section_id] || ""}</td>
      <td>${plantMap[row.plant_id] || ""}</td>
      <td>${row.activity}</td>
      <td>
        <select class="statSel"
        data-id="${row.id}"
        data-act="${row.activity}"
        data-item="${row.item}"
        data-bn="${row.batch_number}"
        data-prev-status="${row.status}">
  <option value="Doing"      ${row.status === "Doing" ? "selected" : ""} ${
    allowStorage ? "disabled" : ""
  }>Doing</option>
  <option value="On Hold"    ${row.status === "On Hold" ? "selected" : ""} ${
    allowStorage ? "disabled" : ""
  }>On Hold</option>
  <option value="In Storage" ${row.status === "In Storage" ? "selected" : ""} ${
    allowStorage ? "" : "disabled"
  }>In Storage</option>
  <option value="Done"       ${
    row.status === "Done" ? "selected" : ""
  }>Done</option>
</select>
      </td>
      <td>
        <a href="#" class="save-link" data-id="${row.id}">Save</a>
      </td>
    </tr>`;
}

function renderFgBulkCurrentLocationRow(row) {
  return `
    <tr class="fg-bulk-active-row"
        data-row-type="${ROW_TYPE_FG_BULK_CURRENT_LOCATION}"
        data-source-key="${escAttr(row.source_key)}">
      <td>Current</td>
      <td>${row.item}</td>
      <td>${row.batch_number}</td>
      <td>${fmtQtyDisplay(row.qty)}</td>
      <td>${row.uom}</td>
      <td>${row.section_name || ""}</td>
      <td>${row.plant_name || ""}</td>
      <td>${FG_BULK_STORAGE_ACTIVITY} <span class="fg-storage-badge" title="Ledger-backed current stock location">Current stock</span></td>
      <td>In Storage</td>
      <td>
        <a href="#" class="transfer-link open-transfer-link"
           data-item="${escAttr(row.item)}"
           data-bn="${escAttr(row.batch_number)}"
           title="Open FG Bulk Internal Transfer for this item and batch">Open Transfer</a>
      </td>
    </tr>`;
}

function renderStatusRow(row) {
  if (row.row_type === ROW_TYPE_FG_BULK_CURRENT_LOCATION) {
    return renderFgBulkCurrentLocationRow(row);
  }
  return renderWorkLogRow(row);
}

function wireStatusTableActions() {
  document.querySelectorAll(".save-link").forEach((a) => {
    a.onclick = (e) => {
      e.preventDefault();
      const sel = document.querySelector(`.statSel[data-id="${a.dataset.id}"]`);
      if (!sel) return;
      saveStatus(a.dataset.id, sel);
    };
  });

  document.querySelectorAll(".open-transfer-link").forEach((a) => {
    a.onclick = (e) => {
      e.preventDefault();
      openFgBulkTransfer(a.dataset.item || "", a.dataset.bn || "");
    };
  });
}

function renderStatusTable(rows) {
  bodyTbl.replaceChildren();
  rows.forEach((row) => {
    bodyTbl.insertAdjacentHTML("beforeend", renderStatusRow(row));
  });
  wireStatusTableActions();
}

async function loadWorkLogRows() {
  const activityFilter = (sActivity?.value || "").trim();
  if (activityFilter && isFgBulkStorageActivity(activityFilter)) {
    return [];
  }

  let q = supabase
    .from("daily_work_log")
    .select(
      "id,log_date,item,batch_number,batch_size,batch_uom,section_id,plant_id,activity,status,due_date",
    )
    .in("status", ["Doing", "On Hold", "In Storage"])
    .not("activity", "ilike", "fg bulk storage");

  const filter = (sStatusFilter.value || "").trim();
  if (["Doing", "On Hold", "In Storage"].includes(filter)) {
    q = q.eq("status", filter);
  }

  if (sLogDate.value) {
    const [dd, mm, yyyy] = sLogDate.value
      .split("-")
      .map((n) => n.padStart(2, "0"));
    q = q.eq("log_date", `${yyyy}-${mm}-${dd}`);
  }
  if (sSection.value) q = q.eq("section_id", sSection.value);
  if (sSub.value) q = q.eq("subsection_id", sSub.value);
  if (sArea.value) q = q.eq("area_id", sArea.value);
  if (sItem.value) q = q.eq("item", sItem.value);
  if (sBN.value) q = q.eq("batch_number", sBN.value);
  if (activityFilter) q = q.eq("activity", activityFilter);
  if (sOverdue.checked) {
    const today = new Date().toISOString().slice(0, 10);
    q = q.lt("due_date", today);
  }

  const { data, error } = await fetchAllQuery(q, 500);
  if (error) {
    console.error("loadWorkLogRows error:", error);
    return [];
  }

  return (data || [])
    .filter((r) => !isFgBulkStorageActivity(r.activity))
    .map(normalizeWorkLogRow);
}

async function loadCurrentFgBulkLocations() {
  if (!shouldLoadFgBulkRows()) return [];

  const itemFilter = (sItem?.value || "").trim() || null;
  const batchFilter = (sBN?.value || "").trim() || null;
  const all = [];
  let offset = 0;
  let totalCount = null;

  while (all.length < FG_BULK_MAX_ROWS) {
    const { data, error } = await supabase.rpc(
      "rpc_fg_bulk_internal_transfer_source_page",
      {
        p_item_filter: itemFilter,
        p_batch_filter: batchFilter,
        p_limit: FG_BULK_RPC_PAGE_SIZE,
        p_offset: offset,
      },
    );

    if (error) {
      console.error("loadCurrentFgBulkLocations:", error);
      return [];
    }

    const rows = Array.isArray(data) ? data : [];
    if (!rows.length) break;

    if (totalCount === null && rows[0]?.total_count != null) {
      totalCount = Number(rows[0].total_count);
    }

    all.push(...rows.map(normalizeFgBulkRow));
    offset += rows.length;

    if (rows.length < FG_BULK_RPC_PAGE_SIZE) break;
    if (totalCount !== null && offset >= totalCount) break;
  }

  if (all.length >= FG_BULK_MAX_ROWS) {
    console.warn(
      `[update-log-status] FG bulk current-location rows truncated at ${FG_BULK_MAX_ROWS}`,
    );
    all.length = FG_BULK_MAX_ROWS;
  }

  return applyFgBulkLocationFilters(all);
}

function ensureFgBulkStorageActivityOption() {
  if (!sActivity) return;
  const exists = Array.from(sActivity.options).some((o) =>
    isFgBulkStorageActivity(o.value),
  );
  if (!exists) {
    const opt = document.createElement("option");
    opt.value = FG_BULK_STORAGE_ACTIVITY;
    opt.textContent = FG_BULK_STORAGE_ACTIVITY;
    sActivity.appendChild(opt);
  }
}

// Loading overlay (blur + spinner) -------------------------------------------------
let loadingOverlay = null;
let loadingText = null;
let loadingCount = 0;

function createLoadingOverlay() {
  if (loadingOverlay) return;
  // container
  loadingOverlay = document.createElement("div");
  loadingOverlay.id = "__dwla_loading_overlay";
  loadingOverlay.style.position = "fixed";
  loadingOverlay.style.inset = "0";
  loadingOverlay.style.display = "none";
  loadingOverlay.style.alignItems = "center";
  loadingOverlay.style.justifyContent = "center";
  loadingOverlay.style.zIndex = "9999";
  loadingOverlay.style.backdropFilter = "blur(4px)";
  loadingOverlay.style.background = "rgba(255,255,255,0.6)";

  // inner box
  const box = document.createElement("div");
  box.style.display = "flex";
  box.style.flexDirection = "column";
  box.style.alignItems = "center";
  box.style.padding = "20px";
  box.style.borderRadius = "8px";
  box.style.boxShadow = "0 6px 18px rgba(0,0,0,0.12)";
  box.style.background = "rgba(255,255,255,0.9)";

  // spinner
  const spinner = document.createElement("div");
  spinner.className = "__dwla_spinner";
  spinner.style.width = "48px";
  spinner.style.height = "48px";
  spinner.style.border = "6px solid #e0e0e0";
  spinner.style.borderTop = "6px solid #1976d2";
  spinner.style.borderRadius = "50%";
  spinner.style.animation = "__dwla_spin 1s linear infinite";

  // text
  loadingText = document.createElement("div");
  loadingText.style.marginTop = "12px";
  loadingText.style.fontSize = "14px";
  loadingText.style.color = "#333";
  loadingText.textContent = "Loading...";

  box.appendChild(spinner);
  box.appendChild(loadingText);
  loadingOverlay.appendChild(box);
  document.body.appendChild(loadingOverlay);

  // append minimal keyframes style
  const st = document.createElement("style");
  st.textContent = `@keyframes __dwla_spin{from{transform:rotate(0)}to{transform:rotate(360deg)}}`;
  document.head.appendChild(st);
}

function showLoading(msg) {
  createLoadingOverlay();
  loadingCount = Math.max(0, loadingCount) + 1;
  if (loadingText && msg) loadingText.textContent = msg;
  if (loadingOverlay) loadingOverlay.style.display = "flex";
}

function hideLoading() {
  loadingCount = Math.max(0, loadingCount - 1);
  if (loadingCount <= 0 && loadingOverlay) {
    loadingOverlay.style.display = "none";
    loadingCount = 0;
  }
}

const plantMap = {};

const sectionMap = {};

let skuActSet = new Set();

async function loadSkuActivities() {
  showLoading("Loading activity types...");
  const { data, error } = await fetchAllQuery(
    supabase
      .from("event_type_lkp")
      .select("label")
      .eq("active", true)
      .eq("affects_bottled_stock", 1),
    500,
  ); // adjust to true if boolean
  hideLoading();

  if (error) {
    console.error("loadSkuActivities error:", error);
    skuActSet = new Set();
    return;
  }
  skuActSet = new Set(
    (data || [])
      .map((r) => (r.label || "").trim().toLowerCase())
      .filter(Boolean),
  );
}

const $ = (sel) => document.querySelector(sel);

let bodyTbl;
let sLogDate,
  sSection,
  sSub,
  sArea,
  sItem,
  sBN,
  sActivity,
  sStatusFilter,
  sOverdue,
  clearBtn;

let doneModal, doneForm, doneCompletedOn, doneQtySection, doneLabRefSec;
let doneSkuSec, doneSkuBody, doneTransSec, doneTransBody;
let doneCancel, doneJust, doneNew;

let doneJuiceSection, donePutamSection;
let doneJuiceOrDecoction, doneSpecify;
let doneCountSaravam, doneFuel, doneFuelUnder, doneFuelOver;
let doneCompletedOnSection;

let confirmModal, confirmText, confirmYes, confirmNo;

let storageModal,
  storageForm,
  storageQty,
  storageUom,
  storageCancel,
  storageSave;

/**
 * Show an element by setting its display to 'flex'.
 * @param {HTMLElement} el
 */
function show(el) {
  el.style.display = "flex";
}

/**
 * Hide an element by setting its display to 'none'.
 * @param {HTMLElement} el
 */
function hide(el) {
  el.style.display = "none";
}

/**
 * Display a confirmation modal with the given message,
 * and resolve to true/false based on user choice.
 * @param {string} msg
 * @returns {Promise<boolean>}
 */
async function askConfirm(msg) {
  confirmText.textContent = msg;
  show(confirmModal);
  return new Promise((res) => {
    confirmYes.onclick = () => {
      hide(confirmModal);
      res(true);
    };
    confirmNo.onclick = () => {
      hide(confirmModal);
      res(false);
    };
  });
}

/**
 * Remove any existing packaging events and their SKUs for a given logId.
 * @param {number|string} logId
 */
// eslint-disable-next-line no-unused-vars
async function clearPackaging(logId) {
  const { data } = await supabase
    .from("packaging_events")
    .select("id")
    .eq("work_log_id", logId);
  if (data.length) {
    const ids = data.map((x) => x.id);
    await supabase.from("event_skus").delete().in("packaging_event_id", ids);
    await supabase.from("packaging_events").delete().in("id", ids);
  }
}

/**
 * Populate a <select> element with an array of row objects.
 * @param {HTMLSelectElement} sel
 * @param {Array<Object>} rows
 * @param {string} vKey - object key for option value
 * @param {string} tKey - object key for option text
 * @param {string} ph - placeholder text
 */
function populate(sel, rows, vKey, tKey, ph) {
  sel.innerHTML =
    `<option value="">${ph}</option>` +
    rows.map((r) => `<option value="${r[vKey]}">${r[tKey]}</option>`).join("");
}

/**
 * Reset and disable the Area and Batch Number filters.
 */
function resetAreaBN() {
  populate(sArea, [], "", "", "Area");
  sArea.disabled = true;
  resetBN();
}

/**
 * Reset and disable the Batch Number filter.
 */
function resetBN() {
  sBN.innerHTML = '<option value="">BN</option>';
  sBN.disabled = true;
}

/**
 * Configure, prefill, and show/hide the Done‐modal sections.
 * @param {string} activity
 * @param {string} item
 * @param {string} batch
 * @param {string|number} id   // record ID
 */
/**
 * Configure, prefill, and show/hide the Done-modal sections based on activity.
 * @param {string} activity
 * @param {string} item
 * @param {string} batch
 * @param {string|number} id     // record ID
 */
async function configureDoneModal(activity, item, batch, id) {
  const act = activity.toLowerCase().trim();

  console.debug("configureDoneModal", {
    activity,
    act,
    id,
    skuActSetSize: skuActSet.size,
  });

  // 1) Fetch existing Done-fields
  const { data: rec, error: recErr } = await supabase
    .from("daily_work_log")
    .select(
      `
      completed_on,
      qty_after_process,
      qty_uom,
      lab_ref_number,
      sku_breakdown
    `,
    )
    .eq("id", id)
    .single();
  if (recErr) console.error("Prefill error:", recErr);
  console.debug("configureDoneModal: rec.sku_breakdown", rec?.sku_breakdown);

  // 2) Hide all optional panels
  [
    doneLabRefSec,
    doneSkuSec,
    doneTransSec,
    doneQtySection,
    doneJuiceSection,
    donePutamSection,
  ].forEach((el) => (el.style.display = "none"));
  doneSkuBody.innerHTML = "";
  doneTransBody.innerHTML = "";

  // 3) Show & prefill the right panel(s)
  if (act === "finished goods quality assessment") {
    doneLabRefSec.style.display = "flex";
    document.getElementById("doneLabRef").value = rec?.lab_ref_number || "";
  } else if (skuActSet.has(act)) {
    // SKU breakdown
    doneSkuSec.style.display = "block";
    const { data: prod } = await supabase
      .from("products")
      .select("id")
      .eq("item", item)
      .single();
    if (prod) {
      // Load product SKUs and any existing packaging_event → event_skus
      const [{ data: skus }, { data: pe }] = await Promise.all([
        supabase
          .from("product_skus")
          .select("id,pack_size,uom")
          .eq("product_id", prod.id)
          .eq("is_active", true)
          .order("pack_size"),
        supabase
          .from("packaging_events")
          .select("id")
          .eq("work_log_id", id)
          .maybeSingle(),
      ]);

      console.debug("configureDoneModal: fetched skus/packaging_event", {
        skus,
        pe,
      });

      let existing = [];
      if (pe?.id) {
        const { data: ex, error: exErr } = await supabase
          .from("event_skus")
          .select("sku_id,count")
          .eq("packaging_event_id", pe.id);
        if (exErr) console.error("event_skus lookup error:", exErr);
        existing = ex || [];
      }

      skus.forEach((s) => {
        const prev = existing.find((e) => e.sku_id === s.id);
        const valAttr = prev ? ` value="${prev.count}"` : "";
        doneSkuBody.insertAdjacentHTML(
          "beforeend",
          `
          <tr>
            <td>${s.pack_size}</td>
            <td>${s.uom}</td>
            <td>
              <input type="number" min="0"${valAttr}
                     data-sku-id="${s.id}"
                     data-pack-size="${s.pack_size}"
                     data-uom="${s.uom}">
            </td>
          </tr>`,
        );
      });

      console.debug("configureDoneModal: rendered skus", {
        rendered: skus.length,
        existing: existing.length,
      });

      // If there are no product SKUs, log a warning (server-side data likely missing/disabled)
      if (!skus.length) {
        console.warn(
          "configureDoneModal: no active product_skus for product",
          prod.id,
        );
      } else {
        // If there were no event_skus stored, fall back to legacy sku_breakdown
        if (!existing.length && rec?.sku_breakdown) {
          console.debug(
            "configureDoneModal: falling back to rec.sku_breakdown",
            rec.sku_breakdown,
          );
          rec.sku_breakdown.split(";").forEach((entry) => {
            const [ps, uom, , cnt] = entry.trim().split(" ");
            const inp = doneSkuBody.querySelector(
              `input[data-pack-size="${ps}"][data-uom="${uom}"]`,
            );
            if (inp) inp.value = cnt;
          });
        }
      }
    }
  } else if (act === "transfer to fg store") {
    // Transfer table
    doneTransSec.style.display = "block";
    const { data } = await supabase
      .from("bottled_stock_on_hand")
      .select("sku_id,pack_size,uom,on_hand")
      .eq("batch_number", batch);
    data.forEach((r) => {
      doneTransBody.insertAdjacentHTML(
        "beforeend",
        `
        <tr>
          <td>${r.pack_size}</td>
          <td>${r.uom}</td>
          <td>${r.on_hand}</td>
          <td>
            <input type="number"
                   min="0"
                   max="${r.on_hand}"
                   data-sku-id="${r.sku_id}"
                   data-pack-size="${r.pack_size}"
                   data-uom="${r.uom}">
          </td>
        </tr>`,
      );
    });
    // prefill transfer counts
    if (rec?.sku_breakdown) {
      rec.sku_breakdown.split(";").forEach((entry) => {
        const [ps, uom, , cnt] = entry.trim().split(" ");
        const inp = doneTransBody.querySelector(
          `input[data-pack-size="${ps}"][data-uom="${uom}"]`,
        );
        if (inp) inp.value = cnt;
      });
    }
  } else if (/stock\s*transfer/i.test(act)) {
    // Stock Transfer → we collect Storage Qty in a separate modal; hide qty panel here
    doneQtySection.style.display = "none";
  } else {
    // Post-process qty/UOM
    doneQtySection.style.display = "flex";
    document.getElementById("doneQty").value = rec?.qty_after_process ?? "";
    document.getElementById("doneUOM").value = rec?.qty_uom || "";
  }

  // 4) Prefill Completed On
  if (rec?.completed_on) {
    doneCompletedOn.value = formatDMY(new Date(rec.completed_on));
  }
}

/**
 * Prompt the Done modal and return the user's choice plus entered values.
 * @param {string} activity
 * @param {string} item
 * @param {string} batch
 * @param {string} id
 * @returns {Promise<{
 *   choice: string,
 *   completedOn: string,
 *   rows: Array<{skuId:number,packSize:string,uom:string,count:number}>,
 *   qty: number|null,
 *   uom: string|null,
 *   labRef: string|null
 * }>}
 */
async function promptDone(activity, item, batch, id) {
  doneForm.reset();
  // Default Completed On to today
  doneCompletedOn.value = formatDMY(new Date());
  await configureDoneModal(activity, item, batch, id);
  show(doneModal);

  return new Promise((res) => {
    doneCancel.onclick = () => {
      hide(doneModal);
      res({ choice: "cancel" });
    };

    const finish = async (choice) => {
      // 1) always require Completed On
      if (!doneCompletedOn.value) {
        await askConfirm("Please enter Completed On date.");
        return;
      }

      // 2) Lab Ref if shown
      if (
        doneLabRefSec.style.display !== "none" &&
        !document.querySelector("#doneLabRef").value.trim()
      ) {
        await askConfirm("Please enter Lab Ref Number.");
        return;
      }

      // 3) Post‑processing if shown
      if (doneQtySection.style.display !== "none") {
        if (
          !document.querySelector("#doneQty").value ||
          !document.querySelector("#doneUOM").value
        ) {
          if (
            !(await askConfirm(
              "Qty After Process & UOM not entered. Continue?",
            ))
          )
            return;
        }
      }

      // 4) SKU breakdown if shown
      if (doneSkuSec.style.display !== "none") {
        const anySku = Array.from(doneSkuBody.querySelectorAll("input")).some(
          (i) => +i.value > 0,
        );
        if (!anySku) {
          await askConfirm("Enter at least one SKU count greater than zero.");
          return;
        }
      }

      // 5) Transfer if shown
      if (doneTransSec.style.display !== "none") {
        const inputs = Array.from(doneTransBody.querySelectorAll("input"));
        if (!inputs.some((i) => +i.value > 0)) {
          await askConfirm("Enter at least one Transfer Qty > 0.");
          return;
        }
        for (let inp of inputs) {
          if (+inp.value > +inp.max) {
            await askConfirm(`Cannot exceed on-hand (${inp.max}).`);
            return;
          }
        }
      }

      // all good → hide & resolve
      const completedOn = doneCompletedOn.value;
      const labRef =
        document.querySelector("#doneLabRef")?.value.trim() || null;
      let rows = [];
      const actL = activity.toLowerCase().trim();

      if (skuActSet.has(actL)) {
        rows = Array.from(doneSkuBody.querySelectorAll("input"))
          .map((i) => ({
            skuId: +i.dataset.skuId,
            packSize: i.dataset.packSize,
            uom: i.dataset.uom,
            count: +i.value,
          }))
          .filter((r) => r.count > 0);
      } else if (actL === "transfer to fg store") {
        rows = Array.from(doneTransBody.querySelectorAll("input"))
          .map((i) => ({
            skuId: +i.dataset.skuId,
            packSize: i.dataset.packSize,
            uom: i.dataset.uom,
            count: +i.value,
          }))
          .filter((r) => r.count > 0);
      }
      const qty = Number(document.querySelector("#doneQty")?.value) || null;
      const uom = document.querySelector("#doneUOM")?.value || null;

      hide(doneModal);
      res({ choice, completedOn, rows, qty, uom, labRef });
    };

    doneJust.onclick = () => finish("just");
    doneNew.onclick = () => finish("new");
  });
}

/**
 * Configure and hide/show the Doing‐modal sections, and prefill existing values.
 */
async function configureDoingModal(activity, item, batch, id) {
  // Reset & hide Done‐only panels
  doneForm.reset();
  doneCompletedOnSection.style.display = "none";
  [doneLabRefSec, doneSkuSec, doneTransSec, doneQtySection].forEach(
    (el) => (el.style.display = "none"),
  );

  // Show only the relevant Doing panels
  const act = activity.toLowerCase().trim();
  doneJuiceSection.style.display = /juice|grinding|kashayam/.test(act)
    ? "flex"
    : "none";
  donePutamSection.style.display = /putam|gaja putam|seelamann/.test(act)
    ? "flex"
    : "none";

  // Pull the current values for these fields from the DB
  const { data: rec, error } = await supabase
    .from("daily_work_log")
    .select(
      "juice_or_decoction,specify,count_of_saravam,fuel,fuel_under,fuel_over",
    )
    .eq("id", id)
    .single();
  if (!error && rec) {
    doneJuiceOrDecoction.value = rec.juice_or_decoction || "";
    doneSpecify.value = rec.specify || "";
    doneCountSaravam.value = rec.count_of_saravam ?? "";
    doneFuel.value = rec.fuel || "";
    doneFuelUnder.value = rec.fuel_under || "";
    doneFuelOver.value = rec.fuel_over || "";
  }
}

/**
 * Prompt the modal for Doing-transition fields (Juice/Putam).
 * @param {string} activity
 * @param {string} item
 * @param {string} batch
 * @param {string} prevStatus
 * @returns {Promise<{choice: string}>}
 */
/**
 * Prompt the Doing modal, prefill existing values, and return the user's choice.
 * @param {string} activity
 * @param {string} item
 * @param {string} batch
 * @param {number|string} id    // log record ID
 * @returns {Promise<{choice: string}>}
 */
async function promptDoing(activity, item, batch, id) {
  // Configure & prefill the Doing-only panels
  await configureDoingModal(activity, item, batch, id);

  // Show the modal
  show(doneModal);

  // Return a promise that resolves when the user clicks Cancel/Just Save/Save & New
  return new Promise((res) => {
    doneCancel.onclick = () => {
      hide(doneModal);
      res({ choice: "cancel" });
    };
    const finish = async () => {
      // Juice/Decoction panel?
      if (doneJuiceSection.style.display !== "none") {
        if (!doneJuiceOrDecoction.value) {
          await askConfirm("Please select Juice/Decoction type.");
          return;
        }
        if (!doneSpecify.value.trim()) {
          await askConfirm("Please enter Specify field.");
          return;
        }
      }

      // Putam panel?
      if (donePutamSection.style.display !== "none") {
        if (!doneCountSaravam.value) {
          await askConfirm("Please enter Count of Saravam.");
          return;
        }
        if (!doneFuel.value) {
          await askConfirm("Please select Fuel Type.");
          return;
        }
        if (!doneFuelUnder.value.trim()) {
          await askConfirm("Please enter Fuel Under.");
          return;
        }
        if (!doneFuelOver.value.trim()) {
          await askConfirm("Please enter Fuel Over.");
          return;
        }
      }

      // all good → hide & resolve
      hide(doneModal);
      res({ choice: "ok" });
    };
    doneJust.onclick = finish;
    doneNew.onclick = finish;
  });
}

/**
 * Prompt user for Storage Qty + UOM.
 * @returns {Promise<{choice:string,storageQty:number,storageUom:string}>}
 */
function promptStorage() {
  storageForm.reset();
  show(storageModal);
  return new Promise((res) => {
    storageCancel.onclick = () => {
      hide(storageModal);
      res({ choice: "cancel" });
    };
    storageSave.onclick = async () => {
      if (!storageQty.value || !storageUom.value) {
        await askConfirm("Please enter both Storage Qty and UOM.");
        return;
      }
      hide(storageModal);
      res({
        choice: "save",
        storageQty: Number(storageQty.value),
        storageUom: storageUom.value,
      });
    };
  });
}

/**
 * Handle saving status changes, including prompting for Done or Doing transitions.
 * @param {string|number} id
 * @param {HTMLSelectElement} sel
 */
async function saveStatus(id, sel) {
  const newStat = sel.value.trim();
  const { act: activity, item, bn, prevStatus } = sel.dataset;
  const actL = activity.toLowerCase().trim();
  const isStockTransfer = /stock\s*transfer/i.test(actL);

  // Helper to call RPC with explicit payload and handle response
  async function callRpcAndHandle(payload) {
    console.log("[update-log-status] RPC payload", payload);
    const { data, error } = await supabase.rpc(
      "rpc_update_daily_work_log_status",
      payload,
    );
    console.log("[update-log-status] RPC result", data, error);
    if (!error && !data) {
      console.warn("[update-log-status] RPC returned no data");
    }
    if (error) {
      console.error("RPC error:", error);
      alert(
        `Could not update record ${id} to ${payload.p_new_status}:\n${
          error.message || JSON.stringify(error)
        }`,
      );
      sel.value = prevStatus;
      return false;
    }
    return true;
  }

  if (newStat === "Done") {
    const r = await promptDone(activity, item, bn, id);
    if (r.choice === "cancel") {
      sel.value = prevStatus;
      return;
    }

    // Ask for Storage Qty/UOM only for Stock Transfer
    let storageData = null;
    if (isStockTransfer) {
      storageData = await promptStorage();
      if (storageData.choice === "cancel") {
        sel.value = prevStatus;
        return;
      }
    }

    // ── PRE-FLIGHT FG BULK STOCK CHECK (client-side) ─────────────────────
    if (skuActSet.has(actL)) {
      const totalUnits = r.rows.reduce(
        (sum, x) => sum + (Number(x.packSize) || 0) * (Number(x.count) || 0),
        0,
      );

      const { data: prod, error: prodErr } = await supabase
        .from("products")
        .select("conversion_to_base, uom_base")
        .eq("item", item)
        .maybeSingle();
      if (prodErr) console.error("Product lookup error:", prodErr);

      const factor = Number(prod?.conversion_to_base) || 1;
      const totalBaseQty = totalUnits * factor;

      const { data: bulk, error: bulkErr } = await supabase
        .from("fg_bulk_stock")
        .select("qty_on_hand")
        .eq("item", item)
        .eq("bn", bn)
        .maybeSingle();
      if (bulkErr) console.error("FG stock lookup error:", bulkErr);

      if (bulk) {
        const available = Number(bulk.qty_on_hand) || 0;
        const EPS = 0.001;

        if (totalBaseQty > available + EPS) {
          stockWarningText.textContent =
            `Cannot mark Done: packaging ${totalBaseQty.toFixed(3)} ${prod?.uom_base || ""} ` +
            `> available ${available.toFixed(3)} ${prod?.uom_base || ""} in FG bulk stock.`;
          show(stockWarningModal);
          sel.value = prevStatus;
          return;
        }
      }
    }

    // Build RPC payload
    let isoDate = null;
    if (r.completedOn) {
      const [d, m, y] = r.completedOn.split("-").map(Number);
      isoDate = new Date(y, m - 1, d).toISOString().slice(0, 10);
    }

    const sku_breakdown =
      skuActSet.has(actL) || actL === "transfer to fg store"
        ? (r.rows || [])
            .map((x) => `${x.packSize} ${x.uom} x ${x.count}`)
            .join("; ")
        : null;

    const payload = {
      p_id: Number(id),
      p_new_status: "Done",
      p_completed_on: isoDate,
      p_qty_after_process:
        skuActSet.has(actL) || actL === "transfer to fg store"
          ? null
          : (r.qty ?? null),
      p_qty_uom:
        skuActSet.has(actL) || actL === "transfer to fg store"
          ? null
          : (r.uom ?? null),
      p_lab_ref_number:
        actL === "finished goods quality assessment"
          ? (r.labRef ?? null)
          : null,
      p_sku_breakdown: sku_breakdown,
      p_storage_qty: storageData ? storageData.storageQty : null,
      p_storage_qty_uom: storageData ? storageData.storageUom : null,
      p_juice_or_decoction: null,
      p_specify: null,
      p_count_of_saravam: null,
      p_fuel: null,
      p_fuel_under: null,
      p_fuel_over: null,
    };

    const ok = await callRpcAndHandle(payload);
    if (!ok) return;

    if (r.choice === "new") {
      window.location.href = `add-log-entry.html?item=${encodeURIComponent(
        item,
      )}&bn=${encodeURIComponent(bn)}`;
      return;
    }

    await loadStatus();
    return;
  }

  if (newStat === "Doing") {
    // Do NOT call clearPackaging here per refactor requirements

    if (
      /juice|grinding|kashayam/.test(actL) ||
      /putam|gaja putam|seelamann/.test(actL)
    ) {
      const r = await promptDoing(activity, item, bn, id);
      if (r.choice === "cancel") {
        sel.value = prevStatus;
        return;
      }

      const payload = {
        p_id: Number(id),
        p_new_status: "Doing",
        p_completed_on: null,
        p_qty_after_process: null,
        p_qty_uom: null,
        p_lab_ref_number: null,
        p_sku_breakdown: null,
        p_storage_qty: null,
        p_storage_qty_uom: null,
        p_juice_or_decoction: /juice|grinding|kashayam/.test(actL)
          ? doneJuiceOrDecoction.value || null
          : null,
        p_specify: /juice|grinding|kashayam/.test(actL)
          ? doneSpecify.value || null
          : null,
        p_count_of_saravam: /putam|gaja putam|seelamann/.test(actL)
          ? doneCountSaravam.value
            ? Number(doneCountSaravam.value)
            : null
          : null,
        p_fuel: /putam|gaja putam|seelamann/.test(actL)
          ? doneFuel.value || null
          : null,
        p_fuel_under: /putam|gaja putam|seelamann/.test(actL)
          ? doneFuelUnder.value || null
          : null,
        p_fuel_over: /putam|gaja putam|seelamann/.test(actL)
          ? doneFuelOver.value || null
          : null,
      };

      const ok = await callRpcAndHandle(payload);
      if (!ok) return;
      await loadStatus();
      return;
    } else {
      const payload = {
        p_id: Number(id),
        p_new_status: "Doing",
        p_completed_on: null,
        p_qty_after_process: null,
        p_qty_uom: null,
        p_lab_ref_number: null,
        p_sku_breakdown: null,
        p_storage_qty: null,
        p_storage_qty_uom: null,
        p_juice_or_decoction: null,
        p_specify: null,
        p_count_of_saravam: null,
        p_fuel: null,
        p_fuel_under: null,
        p_fuel_over: null,
      };

      const ok = await callRpcAndHandle(payload);
      if (!ok) return;
      await loadStatus();
      return;
    }
  }

  // ── In Storage branch ────────────────────────────────────────────────────
  if (newStat === "In Storage") {
    const r = await promptStorage();
    if (r.choice === "cancel") {
      sel.value = prevStatus;
      return;
    }

    const payload = {
      p_id: Number(id),
      p_new_status: "In Storage",
      p_completed_on: null,
      p_qty_after_process: null,
      p_qty_uom: null,
      p_lab_ref_number: null,
      p_sku_breakdown: null,
      p_storage_qty: r.storageQty,
      p_storage_qty_uom: r.storageUom,
      p_juice_or_decoction: null,
      p_specify: null,
      p_count_of_saravam: null,
      p_fuel: null,
      p_fuel_under: null,
      p_fuel_over: null,
    };

    const ok = await callRpcAndHandle(payload);
    if (!ok) return;
    await loadStatus();
    return;
  }

  // On Hold & other transitions (no clearPackaging, single RPC)
  {
    const payload = {
      p_id: Number(id),
      p_new_status: newStat,
      p_completed_on: null,
      p_qty_after_process: null,
      p_qty_uom: null,
      p_lab_ref_number: null,
      p_sku_breakdown: null,
      p_storage_qty: null,
      p_storage_qty_uom: null,
      p_juice_or_decoction: null,
      p_specify: null,
      p_count_of_saravam: null,
      p_fuel: null,
      p_fuel_under: null,
      p_fuel_over: null,
    };

    const ok = await callRpcAndHandle(payload);
    if (!ok) return;
    await loadStatus();
    return;
  }
}

/**
 * Load and render the status table based on current filters.
 */
async function loadStatus() {
  bodyTbl.replaceChildren();
  showLoading("Loading status...");
  try {
    const [workRows, fgBulkRows] = await Promise.all([
      loadWorkLogRows(),
      loadCurrentFgBulkLocations(),
    ]);

    const merged = [...workRows, ...fgBulkRows];
    sortMergedRows(merged);
    renderStatusTable(merged);
  } finally {
    hideLoading();
  }
}

/**
 * Initialize DOM references, event handlers, and load initial data.
 */
let stockWarningModal, stockWarningOk, stockWarningText;

async function init() {
  bodyTbl = $("#statusBody");
  sLogDate = $("#sLogDate");
  sSection = $("#sSection");
  sSub = $("#sSub");
  sArea = $("#sArea");
  sItem = $("#sItem");
  sBN = $("#sBN");
  sActivity = $("#sActivity");
  sStatusFilter = $("#sStatusFilter");
  sOverdue = $("#sOverdue");
  clearBtn = $("#clearStatus");

  const toggleAdvanced = $("#toggleAdvanced");
  const advancedFilters = $("#advancedFilters");

  doneModal = $("#doneModal");
  doneForm = $("#doneForm");
  doneCompletedOn = $("#doneCompletedOn");
  doneCompletedOnSection = $("#doneCompletedOn").closest(".form-row");
  doneQtySection = $("#doneQtySection");
  doneLabRefSec = $("#doneLabRefSection");
  doneSkuSec = $("#doneSkuSection");
  doneSkuBody = $("#doneSkuTable tbody");
  doneTransSec = $("#doneTransSection");
  doneTransBody = $("#doneTransTable tbody");
  doneCancel = $("#doneCancel");
  doneJust = $("#doneJust");
  doneNew = $("#doneNew");

  doneJuiceSection = $("#doneJuiceSection");
  donePutamSection = $("#donePutamSection");
  doneJuiceOrDecoction = $("#doneJuiceOrDecoction");
  doneSpecify = $("#doneSpecify");
  doneCountSaravam = $("#doneCountSaravam");
  doneFuel = $("#doneFuel");
  doneFuelUnder = $("#doneFuelUnder");
  doneFuelOver = $("#doneFuelOver");

  confirmModal = $("#confirmModal");
  confirmText = $("#confirmText");
  confirmYes = $("#confirmYes");
  confirmNo = $("#confirmNo");

  storageModal = $("#storageModal");
  storageForm = $("#storageForm");
  storageQty = $("#storageQty");
  storageUom = $("#storageUom");
  storageCancel = $("#storageCancel");
  storageSave = $("#storageSave");

  stockWarningModal = $("#stockWarningModal");
  stockWarningOk = $("#stockWarningOk");
  stockWarningText = $("#stockWarningText");

  stockWarningOk.onclick = () => {
    hide(stockWarningModal);
  };

  const _pl = await fetchAllQuery(
    supabase.from("plant_machinery").select("id,plant_name"),
    500,
  );
  const pl = _pl.data;
  const plErr = _pl.error;
  if (!plErr) pl.forEach((p) => (plantMap[p.id] = p.plant_name));

  const _secs = await fetchAllQuery(
    supabase.from("sections").select("id,section_name").order("section_name"),
    500,
  );
  const secs = _secs.data;
  const secsErr = _secs.error;
  if (!secsErr) {
    secs.forEach((s) => (sectionMap[s.id] = s.section_name));
    populate(sSection, secs, "id", "section_name", "Section");
  }

  const _items = await fetchAllQuery(
    supabase
      .from("bmr_details")
      .select("item")
      .eq("lifecycle_status", "ACTIVE")
      .order("item"),
    500,
  );
  const itemsRaw = _items.data;
  const itemsErr = _items.error;
  if (!itemsErr) {
    const uniqueItems = Array.from(new Set(itemsRaw.map((r) => r.item))).map(
      (i) => ({ item: i }),
    );
    populate(sItem, uniqueItems, "item", "item", "Item");
  }

  // Fetch all activities for Doing/On Hold
  const _acts = await fetchAllQuery(
    supabase
      .from("daily_work_log")
      .select("activity")
      .in("status", ["Doing", "On Hold", "In Storage"])
      .order("activity"),
    500,
  );
  const allActs = _acts.data;
  const actsErr = _acts.error;

  if (!actsErr) {
    const uniqueActs = Array.from(new Set(allActs.map((r) => r.activity)))
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }))
      .map((a) => ({ activity: a }));

    populate(sActivity, uniqueActs, "activity", "activity", "Activity");
    ensureFgBulkStorageActivityOption();
  } else {
    ensureFgBulkStorageActivityOption();
  }

  sActivity.addEventListener("change", loadStatus);
  sStatusFilter.addEventListener("change", loadStatus);

  installHomeNavigation({ target: "index.html" }); // delegated; also bound early by the page

  sSection.addEventListener("change", () => {
    (async () => {
      if (!sSection.value) {
        populate(sSub, [], "", "", "Sub-section");
        sSub.disabled = true;
      } else {
        const _subs = await fetchAllQuery(
          supabase
            .from("subsections")
            .select("id,subsection_name")
            .eq("section_id", sSection.value)
            .order("subsection_name"),
          500,
        );
        const subs = _subs.data;
        populate(sSub, subs, "id", "subsection_name", "Sub-section");
        sSub.disabled = false;
      }
      resetAreaBN();
      loadStatus();
    })();
  });

  sSub.addEventListener("change", () => {
    (async () => {
      if (!sSub.value) {
        resetAreaBN();
      } else {
        const _areas = await fetchAllQuery(
          supabase
            .from("areas")
            .select("id,area_name")
            .eq("section_id", sSection.value)
            .eq("subsection_id", sSub.value)
            .order("area_name"),
          500,
        );
        const areas = _areas.data;
        populate(sArea, areas, "id", "area_name", "Area");
        sArea.disabled = false;
        resetBN();
      }
      loadStatus();
    })();
  });

  sArea.addEventListener("change", () => {
    resetBN();
    loadStatus();
  });

  sItem.addEventListener("change", () => {
    (async () => {
      if (!sItem.value) {
        resetBN();
      } else {
        const _bns = await fetchAllQuery(
          supabase
            .from("bmr_details")
            .select("bn", { distinct: true })
            .eq("item", sItem.value)
            .eq("lifecycle_status", "ACTIVE")
            .order("bn"),
          500,
        );
        const bns = _bns.data;
        populate(
          sBN,
          bns.map((r) => ({ bn: r.bn })),
          "bn",
          "bn",
          "BN",
        );
        sBN.disabled = false;
      }
      loadStatus();
    })();
  });

  sBN.addEventListener("change", loadStatus);
  sOverdue.addEventListener("change", loadStatus);

  clearBtn.addEventListener("click", () => {
    [sSection, sSub, sArea, sItem, sBN, sActivity, sStatusFilter].forEach(
      (x) => (x.value = ""),
    );
    [sSub, sArea, sBN].forEach((x) => (x.disabled = true));
    sOverdue.checked = false;
    sLogDate.value = "";
    advancedFilters.style.display = "none";
    toggleAdvanced.textContent = "Advanced ▾";

    loadStatus();
  });

  toggleAdvanced.addEventListener("click", () => {
    const isOpen = advancedFilters.style.display === "flex";
    advancedFilters.style.display = isOpen ? "none" : "flex";
    toggleAdvanced.textContent = isOpen ? "Advanced ▾" : "Advanced ▴";
  });

  attachMask(sLogDate);
  flatpickr(sLogDate, fpBase);
  sLogDate.addEventListener("change", loadStatus);

  attachMask(doneCompletedOn);
  flatpickr(doneCompletedOn, { ...fpBase, maxDate: "today" });
  doneCompletedOn.addEventListener("blur", () => {
    const d = parseDMY(doneCompletedOn.value);
    const today = new Date();
    if (+d > +today) doneCompletedOn.value = formatDMY(today);
  });

  await loadSkuActivities();
  await loadStatus();
}

document.addEventListener("DOMContentLoaded", async () => {
  const boot = await bootstrapApp({ loginPage: "login.html" });
  if (!boot.ok) return;
  console.log("[update-log-status] bootstrap passed");

  // Auth & permission gate: ensure active session and module view permission
  const gate = await requireAuthAndPermission(
    "module:update-log-status",
    "view",
  );
  if (!gate.ok) return;
  console.log("[update-log-status] auth gate passed");
  init();
});
