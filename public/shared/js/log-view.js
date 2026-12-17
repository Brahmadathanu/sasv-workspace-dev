/* global flatpickr, confirmDatePlugin, TomSelect */

import { supabase } from "./supabaseClient.js";
import { installHomeNavigation } from "./sasv-home-nav.js";
import { bootstrapApp } from "./appBootstrap.js";
import { requireAuthAndPermission } from "./appAuth.js";

/* ── Flatpickr base config -------------------------------------------------- */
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

const toISODate = (s) => {
  const [d, m, y] = s.split("-");
  return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
};

/* Simple mask that inserts “-” while typing */
const attachMask = (el) =>
  el.addEventListener("input", () => {
    let v = el.value.replace(/\D/g, "").slice(0, 8);
    if (v.length > 2) v = v.slice(0, 2) + "-" + v.slice(2);
    if (v.length > 5) v = v.slice(0, 5) + "-" + v.slice(5);
    el.value = v;
  });

/* ── Short DOM helper ------------------------------------------------------- */
const $ = (s) => document.querySelector(s);

/* ── Element refs ----------------------------------------------------------- */
const fDate = $("#filterDate");
const fSection = $("#filterSection");
const fSub = $("#filterSubsection");
const fArea = $("#filterArea");
const fPlant = $("#filterPlant");
const fItem = $("#filterItem");
const fBN = $("#filterBN");
const fAct = $("#filterActivity");
const fStatus = $("#filterStatus");
const clearBtn = $("#clearFilters");

const toggleAdvanced = $("#toggleAdvanced");
const filtersAdvanced = $("#filtersAdvanced");

const dlCsv = $("#downloadCsv");
const dlPdf = $("#downloadPdf");

const tbody = $("#logsTableBody");
const overlay = $("#viewOverlay");
const detailBody = $("#detailTable");
const btnClose = $("#closeView");

/* ── Helpers ---------------------------------------------------------------- */
const show = (el) =>
  (el.style.display = el.tagName === "TABLE" ? "table" : "flex");
const hide = (el) => (el.style.display = "none");

const fmtDate = (v) => (v ? new Date(v).toLocaleDateString("en-GB") : "—");

/* YYYYMMDD stamp for filenames */
const todayStamp = () => {
  const d = new Date();
  return (
    String(d.getDate()).padStart(2, "0") +
    String(d.getMonth() + 1).padStart(2, "0") +
    d.getFullYear()
  );
};

const populate = (sel, rows, valKey, txtKey, ph) =>
  (sel.innerHTML =
    `<option value="">${ph}</option>` +
    rows
      .map((r) => `<option value="${r[valKey]}">${r[txtKey]}</option>`)
      .join(""));

/* Section-name cache (for table render) */
const sectionMap = {};

/* Transfer-history page-level lookup: makeBatchItemKey → transfer row[] */
let movementLookup = {};

/* ════════════════════════════════════════════════════════════════════════
   TRANSFER-HISTORY HELPERS
   ════════════════════════════════════════════════════════════════════════ */

/** Canonical lookup key combining item and batch_number */
const makeBatchItemKey = (item, batchNumber) =>
  `${(item || "").trim()}||${String(batchNumber || "").trim()}`;

/** Null-safe, trimmed string */
const normaliseText = (v) => (v != null ? String(v).trim() : "");

/** Return true when activity denotes FG bulk storage (case-insensitive) */
function isFgBulkStorageActivity(activity) {
  return normaliseText(activity).toLowerCase() === "fg bulk storage";
}

/** Decide whether to show movement badge for a given log row */
function shouldShowMovementBadge(logRow, transferRows) {
  if (!logRow) return false;
  const hasTransfers = Array.isArray(transferRows) && transferRows.length > 0;
  return isFgBulkStorageActivity(logRow.activity) && hasTransfers;
}

/**
 * Build a readable location string from the four location name parts.
 * Null / empty parts are omitted; parts are joined with " / ".
 */
// formatLocationLine removed (superseded by formatLocationBlock)

/**
 * Render location as a multi-line block (each non-empty part on its own line).
 * Returns an HTML string safe for insertion into a table cell.
 */
function formatLocationBlock(sectionName, subsectionName, areaName, plantName) {
  const parts = [sectionName, subsectionName, areaName, plantName]
    .map(normaliseText)
    .filter(Boolean);
  if (!parts.length) return "—";
  const inner = parts.map((p) => `<div>${p}</div>`).join("");
  return `<div class="loc-block">${inner}</div>`;
}

/**
 * Fetch transfer-history rows for the given set of log rows in a single
 * batched Supabase query. Returns [] on error (non-fatal by design).
 */
async function fetchTransferHistoryForVisibleRows(logRows) {
  if (!logRows.length) return [];

  // Collect distinct item+BN pairs from the page
  const seen = new Set();
  const pairs = [];
  for (const r of logRows) {
    const key = makeBatchItemKey(r.item, r.batch_number);
    if (!seen.has(key)) {
      seen.add(key);
      pairs.push({ item: r.item, batch_number: r.batch_number });
    }
  }
  if (!pairs.length) return [];

  // Fetch using IN on both item and batch_number, then post-filter to guard
  // against false positives from the cross-product of two IN clauses.
  const items = [...new Set(pairs.map((p) => p.item))];
  const batchNums = [...new Set(pairs.map((p) => String(p.batch_number)))];

  const { data, error } = await supabase
    .from("v_fg_bulk_transfer_history")
    .select(
      "id,transfer_date,item,batch_number,qty,uom," +
        "from_section_name,from_subsection_name,from_area_name,from_plant_name," +
        "to_section_name,to_subsection_name,to_area_name,to_plant_name," +
        "remarks,created_by",
    )
    .in("item", items)
    .in("batch_number", batchNums)
    .order("transfer_date", { ascending: true });

  if (error) {
    console.error("[view-logs] Transfer history batch fetch error:", error);
    return [];
  }

  const pairSet = new Set(
    pairs.map((p) => makeBatchItemKey(p.item, p.batch_number)),
  );
  return (data || []).filter((r) =>
    pairSet.has(makeBatchItemKey(r.item, r.batch_number)),
  );
}

/** Build a lookup map: makeBatchItemKey → transfer row array */
function buildTransferHistoryLookup(transferRows) {
  const map = {};
  for (const r of transferRows) {
    const key = makeBatchItemKey(r.item, r.batch_number);
    if (!map[key]) map[key] = [];
    map[key].push(r);
  }
  return map;
}

/** Return the cached transfer rows for one log row (empty array if none). */
function getTransferRowsForLogRow(logRow, lookup) {
  return lookup[makeBatchItemKey(logRow.item, logRow.batch_number)] || [];
}

/** Return the <td> HTML for the Movement column of a main-table row. */
function renderMovementBadge(logRow, xferRows) {
  if (!shouldShowMovementBadge(logRow, xferRows))
    return `<td class="movement-cell">—</td>`;
  return `<td class="movement-cell"><span class="movement-badge transferred">Transferred</span></td>`;
}

/**
 * Build the HTML for the "FG Bulk Transfer History" section in the modal.
 * Returns "" when there are no rows.
 */
function renderTransferHistorySection(xferRows) {
  if (!xferRows.length) return "";

  const rowsHtml = xferRows
    .map((r) => {
      const fromHtml = formatLocationBlock(
        r.from_section_name,
        r.from_subsection_name,
        r.from_area_name,
        r.from_plant_name,
      );
      const toHtml = formatLocationBlock(
        r.to_section_name,
        r.to_subsection_name,
        r.to_area_name,
        r.to_plant_name,
      );
      return `
        <tr>
          <td>${fmtDate(r.transfer_date)}</td>
          <td>${normaliseText(r.qty)}</td>
          <td>${normaliseText(r.uom)}</td>
          <td>${fromHtml}</td>
          <td>${toHtml}</td>
          <td>${normaliseText(r.remarks)}</td>
        </tr>`;
    })
    .join("");

  return `
    <div class="modal-section" id="transferHistorySection">
      <h4 class="modal-section-heading">FG Bulk Transfer History</h4>
      <table class="transfer-history-table">
        <thead>
          <tr>
            <th>Date</th><th>Qty</th><th>UOM</th>
            <th>From</th><th>To</th><th>Remarks</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>`;
}

/**
 * Insert the transfer-history section into the modal, replacing any
 * previous instance.
 */
function appendTransferHistoryToModal(xferRows) {
  clearTransferHistorySection();
  const html = renderTransferHistorySection(xferRows);
  if (!html) return;
  const actions = document.querySelector(".modal-box .modal-actions");
  if (actions) {
    actions.insertAdjacentHTML("beforebegin", html);
  } else {
    document.querySelector(".modal-box")?.insertAdjacentHTML("beforeend", html);
  }
}

/** Remove any existing transfer-history section from the modal. */
function clearTransferHistorySection() {
  document.getElementById("transferHistorySection")?.remove();
}

/* ─── Render-race guard ──────────────────────────────────────────────── */
/* Every time we start a new table refresh we bump this number. Only the
   request that finishes _last_ is allowed to update the DOM.            */
let queryVersion = 0;
// Pagination state
let currentPage = 0;
let perPage = 25;
let totalRows = null; // null = unknown

/* ── Initial bootstrap ------------------------------------------------------ */
let bootStarted = false;
async function boot() {
  if (bootStarted) return; // idempotent: DOMContentLoaded and the dynamic-import path may both reach here
  bootStarted = true;
  installHomeNavigation(); // HOME is live before bootstrap/auth/data
  const result = await bootstrapApp({ loginPage: "login.html" });
  if (!result.ok) return;

  const gate = await requireAuthAndPermission("module:view-logs", "view");
  if (!gate.ok) return;

  console.log("[view-logs] bootstrap passed");
  console.log("[view-logs] auth gate passed");

  await init();
}
// The reviewer entry imports this module dynamically after async access checks, i.e. usually AFTER DOMContentLoaded.
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot, { once: true });
} else {
  boot();
}

async function init() {
  // HOME → Hub home if in Hub, otherwise Workspace home
  installHomeNavigation(); // idempotent: canonical delegated HOME (also bound early by the page)

  /* Date picker + mask */
  attachMask(fDate);
  flatpickr(fDate, fpBase);
  fDate.addEventListener("change", () => {
    currentPage = 0;
    loadTable();
  });

  /* Close details modal */
  btnClose.onclick = () => hide(overlay);

  /* Clear filters */
  clearBtn.onclick = () => {
    currentPage = 0;
    // 1) Reset native filter values
    [fDate, fSection, fSub, fArea, fStatus].forEach((el) => (el.value = ""));

    // 2) Reset Tom Select fields using Tom Select API (except BN)
    itemTomSelect.clear();
    activityTomSelect.clear();

    // 2b) Explicitly disable Plant (Tom Select + native)
    setPlantEnabled(false);

    fPlant.value = "";

    // 3) Reset BN dropdown to empty and disable
    populate(fBN, [], "", "", "BN");
    fBN.disabled = true;

    // 4) Disable cascading selects (Sub-section, Area)
    [fSub, fArea].forEach((el) => (el.disabled = true));

    // 5) Repopulate dependents
    cascadeSub();
    cascadeArea();
    loadBNs();
    loadPlants();
    updatePlantEnabled(); // ensure final state is consistent

    // 6) Collapse advanced filters and reset toggle text
    filtersAdvanced.style.display = "none";
    toggleAdvanced.textContent = "Advanced ▾";

    // 7) Reload the table
    loadTable();
  };

  // ─── Wire up Advanced ▾/▴ toggle ────────────────────────────────────
  toggleAdvanced.onclick = () => {
    const isOpen = filtersAdvanced.style.display === "flex";
    filtersAdvanced.style.display = isOpen ? "none" : "flex";
    toggleAdvanced.textContent = isOpen ? "Advanced ▾" : "Advanced ▴";
  };

  /* Export links */
  dlCsv.addEventListener("click", exportCsv);
  dlPdf.addEventListener("click", exportPdf);

  /* Section lookup + populate */
  const { data: secs } = await supabase
    .from("sections")
    .select("id,section_name")
    .order("section_name");

  if (secs)
    secs.forEach((s) => {
      sectionMap[s.id] = s.section_name;
    });
  populate(fSection, secs || [], "id", "section_name", "Section");

  /* Cascading wiring */
  fSection.onchange = () => {
    currentPage = 0;
    cascadeSub();
    cascadeArea();
    loadBNs();
    updatePlantEnabled();
    loadPlants();
    loadTable();
  };
  fSub.onchange = () => {
    currentPage = 0;
    cascadeArea();
    updatePlantEnabled();
    loadPlants();
    loadTable();
  };
  fArea.onchange = () => {
    currentPage = 0;
    updatePlantEnabled();
    loadPlants();
    loadTable();
  };
  fPlant.onchange = () => {
    currentPage = 0;
    loadTable();
  };

  fBN.onchange = () => {
    currentPage = 0;
    loadTable();
  };
  fAct.onchange = () => {
    currentPage = 0;
    loadTable();
  };
  fStatus.onchange = () => {
    currentPage = 0;
    loadTable();
  };

  /* First pass */
  cascadeSub();
  cascadeArea();
  updatePlantEnabled();
  await loadPlants();

  await loadTable();

  // Wire pagination controls
  const prevBtn = document.getElementById("logsPrev");
  const nextBtn = document.getElementById("logsNext");
  const perSel = document.getElementById("logsPerPage");
  if (prevBtn)
    prevBtn.addEventListener("click", () => {
      if (currentPage > 0) loadTable(currentPage - 1);
    });
  if (nextBtn)
    nextBtn.addEventListener("click", () => {
      loadTable(currentPage + 1);
    });
  if (perSel) {
    perSel.value = String(perPage);
    perSel.addEventListener("change", () => {
      perPage = Number(perSel.value) || 25;
      currentPage = 0;
      loadTable(0);
    });
  }
}

function renderPagination() {
  const prevBtn = document.getElementById("logsPrev");
  const nextBtn = document.getElementById("logsNext");
  const info = document.getElementById("logsPageInfo");
  const perSel = document.getElementById("logsPerPage");
  const rowsOnPage = tbody.rows.length;

  if (!info) return;

  const pageNum = currentPage + 1;

  if (typeof totalRows === "number") {
    const totalPages = Math.max(1, Math.ceil(totalRows / perPage));
    info.textContent = `Page ${pageNum} of ${totalPages}`;
    if (prevBtn) prevBtn.disabled = currentPage <= 0;
    if (nextBtn) nextBtn.disabled = currentPage >= totalPages - 1;
  } else {
    // Unknown total: show page number and disable Next if fewer rows than page size
    info.textContent = `Page ${pageNum}`;
    if (prevBtn) prevBtn.disabled = currentPage <= 0;
    if (nextBtn) nextBtn.disabled = rowsOnPage < perPage;
  }

  if (perSel) perSel.value = String(perPage);
  // Ensure the table wrapper height is adjusted after pagination updates
  adjustLogsTableHeight();
}

// Adjust the logs table wrapper height so the table fills available viewport
// space and introduces an internal vertical scrollbar when necessary.
function adjustLogsTableHeight() {
  const wrap = document.getElementById("logsTableWrap");
  const pagination = document.getElementById("logsPagination");
  if (!wrap) return;

  // Compute available vertical space from top of wrapper to bottom of viewport,
  // but reserve space for the pagination controls and a small gap.
  const wrapRect = wrap.getBoundingClientRect();
  const paginationHeight = pagination
    ? pagination.getBoundingClientRect().height
    : 0;
  const gap = 16; // small breathing room
  const avail = Math.max(
    120,
    window.innerHeight - wrapRect.top - paginationHeight - gap - 24,
  );
  wrap.style.maxHeight = avail + "px";
}

// Recompute layout on resize
window.addEventListener("resize", () => {
  adjustLogsTableHeight();
});

// ========== AUTOCOMPLETE FOR ITEM FIELD ==========

// Helper function: fetch matching items from Supabase
async function fetchItemsFromSupabase(query) {
  const q = query || "";
  let sbQuery = supabase
    .from("daily_work_log")
    .select("item", { distinct: true })
    .ilike("item", `%${q}%`)
    .order("item", { ascending: true })
    .limit(100);

  // Optional: add other filters here if needed

  const { data, error } = await sbQuery;
  if (error) {
    console.error("Supabase item fetch error:", error);
    return [];
  }

  // Debug: raw rows returned by Supabase
  console.debug("fetchItemsFromSupabase raw:", data);

  // Trim, remove empty and dedupe (preserve alphabetical order)
  const seen = new Set();
  const items = [];
  (data || []).forEach((r) => {
    const it = (r.item || "").trim();
    if (!it) return;
    if (!seen.has(it)) {
      seen.add(it);
      items.push({ item: it });
    }
  });

  console.debug("fetchItemsFromSupabase deduped:", items);
  return items;
}

// Initialize Tom Select for the Item filter
const itemTomSelect = new TomSelect("#filterItem", {
  valueField: "item",
  labelField: "item",
  searchField: ["item"],
  // Preload top items and also fetch on input. Previously the code returned
  // early for empty queries which meant the list was empty until the user
  // typed — making it hard to see or discover certain items.
  preload: true,
  load: function (query, callback) {
    // Allow empty query (preload) as well as typed queries
    const q = query || "";
    fetchItemsFromSupabase(q).then((items) => {
      callback(items);
    });
  },
  maxOptions: 100,
  create: false,
});

// When Item changes, reload BN dropdown and table
fItem.addEventListener("change", () => {
  currentPage = 0;
  loadBNs();
  activityTomSelect.clear();
  loadTable();
});
fBN.addEventListener("change", () => {
  currentPage = 0;
  activityTomSelect.clear();
  loadTable();
});

// Load BN options for the selected item
async function loadBNs() {
  // If no item is selected, clear and disable BN dropdown
  if (!fItem.value) {
    populate(fBN, [], "", "", "BN");
    fBN.disabled = true;
    return;
  }
  // Fetch unique BNs for the selected item
  const { data, error } = await supabase
    .from("daily_work_log")
    .select("batch_number", { distinct: true })
    .eq("item", fItem.value)
    .order("batch_number", { ascending: true });
  if (error) {
    console.error("BN fetch error", error);
    populate(fBN, [], "", "", "BN");
    fBN.disabled = true;
    return;
  }
  const uniqueBNs = [
    ...new Set((data || []).map((r) => r.batch_number).filter(Boolean)),
  ].map((bn) => ({ bn }));
  populate(fBN, uniqueBNs, "bn", "bn", "BN");
  fBN.disabled = !uniqueBNs.length;
}

// Load Plant/Machinery options into the native <select>
async function loadPlants() {
  // Only load if enabled by higher filters
  if (fPlant.disabled) return;

  let q = supabase
    .from("plant_machinery")
    .select("id, plant_name, area_id, status")
    .eq("status", "O")
    .order("plant_name", { ascending: true });

  if (fArea.value) {
    q = q.eq("area_id", fArea.value);
  }
  // else: show all operational plants

  const { data, error } = await q;
  if (error) {
    console.error("Plant load error:", error);
    fPlant.innerHTML = `<option value="">Plant / Machinery</option>`;
    return;
  }

  const opts = [
    `<option value="">Plant / Machinery</option>`,
    ...(data || []).map(
      (r) => `<option value="${r.id}">${r.plant_name}</option>`,
    ),
  ];
  fPlant.innerHTML = opts.join("");
}

// Helper: fetch matching Activity from Supabase based on current filters and input
async function fetchActivitiesFromSupabase(query) {
  let sbQuery = supabase
    .from("daily_work_log")
    .select("activity", { distinct: true })
    .ilike("activity", `%${query}%`)
    .limit(20);

  // Apply filters for Item and BN
  if (fItem.value) sbQuery = sbQuery.eq("item", fItem.value);
  if (fBN.value) sbQuery = sbQuery.eq("batch_number", fBN.value);

  const { data, error } = await sbQuery;
  if (error) {
    console.error("Supabase Activity fetch error:", error);
    return [];
  }
  return [...new Set((data || []).map((r) => r.activity).filter(Boolean))].map(
    (activity) => ({ activity: activity }),
  );
}

const activityTomSelect = new TomSelect("#filterActivity", {
  valueField: "activity",
  labelField: "activity",
  searchField: ["activity"],
  load: function (query, callback) {
    if (!query.length) return callback();
    fetchActivitiesFromSupabase(query).then((acts) => {
      callback(acts);
    });
  },
  maxOptions: 20,
  create: false,
});

document.getElementById("filterActivity").addEventListener("change", loadTable);

/* ── Cascades --------------------------------------------------------------- */
function cascadeSub() {
  if (!fSection.value) {
    // Section cleared → clear Sub & Area and disable both
    populate(fSub, [], "", "", "Sub-section");
    fSub.disabled = true;

    populate(fArea, [], "", "", "Area");
    fArea.disabled = true;

    updatePlantEnabled(); // ← also disables Plant
  } else {
    supabase
      .from("subsections")
      .select("id,subsection_name")
      .eq("section_id", fSection.value)
      .order("subsection_name")
      .then(({ data }) => {
        populate(fSub, data || [], "id", "subsection_name", "Sub-section");
        fSub.disabled = !data || !data.length;
        updatePlantEnabled(); // ← might enable Plant if Section chosen
      });
  }
}

function cascadeArea() {
  if (!fSub.value) {
    // Sub-section cleared → clear Area and disable it
    populate(fArea, [], "", "", "Area");
    fArea.disabled = true;
    updatePlantEnabled(); // ← reassess Plant enabled state
  } else {
    supabase
      .from("areas")
      .select("id,area_name")
      .eq("section_id", fSection.value) // honor current Section
      .eq("subsection_id", fSub.value)
      .order("area_name")
      .then(({ data }) => {
        populate(fArea, data || [], "id", "area_name", "Area");
        fArea.disabled = !data || !data.length;
        updatePlantEnabled(); // ← might enable Plant if Area now chosen
      });
  }
}

// === Plant enable/disable for native <select> ===//
function setPlantEnabled(enabled) {
  fPlant.disabled = !enabled;
  if (!enabled) {
    fPlant.innerHTML = `<option value="">Plant / Machinery</option>`;
    fPlant.value = "";
  }
}

function updatePlantEnabled() {
  const shouldEnable = Boolean(fSection.value || fSub.value || fArea.value);
  setPlantEnabled(shouldEnable);
}

// start disabled until a higher filter (Section/Sub/Area) is chosen
setPlantEnabled(false);

/* ── Main table refresh ----------------------------------------------------- */
async function loadTable(page = currentPage) {
  /* ensure current page state */
  currentPage = page || 0;

  /* 1️⃣ – stamp THIS request and mark it as “latest so far” */
  const myVersion = ++queryVersion; // bump the global counter

  /* 2️⃣ – Detect whether any filter is active (unchanged) */
  // Filters are read below when building the query; we don't branch on them for pagination.

  /* 3️⃣ – Build the Supabase query (unchanged) */
  let q = supabase.from("daily_work_log").select(
    `
      id,
      log_date,
      item,
      batch_number,
      batch_size,
      batch_uom,
      section_id,
      activity,
      plant_id,
      status,
      created_at,
      plant_machinery(plant_name)
    `,
    { count: "exact" },
  );

  if (fDate.value) q = q.eq("log_date", toISODate(fDate.value));
  if (fSection.value) q = q.eq("section_id", fSection.value);
  if (fSub.value) q = q.eq("subsection_id", fSub.value);
  if (fArea.value) q = q.eq("area_id", fArea.value);
  if (fPlant.value) {
    q = q.eq("plant_id", fPlant.value);
  }

  if (fItem.value) q = q.eq("item", fItem.value);
  if (fBN.value) q = q.eq("batch_number", fBN.value);
  if (fAct.value) q = q.eq("activity", fAct.value);
  if (fStatus.value) q = q.eq("status", fStatus.value);

  q = q
    .order("log_date", { ascending: false })
    .order("created_at", { ascending: false });

  // Pagination: use range-based paging on the server
  const start = currentPage * perPage;
  const end = start + perPage - 1;

  // Request exact count where supported so we can render page numbers
  q = q.range(start, end);

  /* 4️⃣ – Run the query (requesting count via select options if supported) */
  // Note: to get `count` from Supabase you'd normally call select(..., { count: 'exact' })
  // but because we've already built `q` from .from(...).select(...) above, we'll
  // request the page and rely on returned data length to control pagination.
  const { data, error, count } = await q;
  if (error) {
    console.error(error);
    return;
  }

  /* 5️⃣ – ABANDON if a newer request has started meanwhile */
  if (myVersion !== queryVersion) return;

  /* 6️⃣ – We are still the newest ➜ clear and render */
  const rows = data ? data.slice() : [];

  // Update pagination total if server returned a count
  if (typeof count === "number") {
    totalRows = count;
  } else {
    // If count not available, infer whether this is the last page by rows length
    if (rows.length < perPage) {
      totalRows = currentPage * perPage + rows.length;
    } else if (currentPage === 0 && rows.length === 0) {
      totalRows = 0;
    } else {
      totalRows = null; // unknown
    }
  }

  // Natural-order sort (unchanged)
  const coll = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
  rows.sort((a, b) => {
    let diff = new Date(a.log_date) - new Date(b.log_date);
    if (diff) return diff;
    diff = new Date(a.created_at) - new Date(b.created_at);
    if (diff) return diff;
    diff = a.item.localeCompare(b.item, undefined, { sensitivity: "base" });
    if (diff) return diff;
    diff = a.batch_number
      .toString()
      .localeCompare(b.batch_number.toString(), undefined, { numeric: true });
    if (diff) return diff;
    const sa = sectionMap[a.section_id] || "";
    const sb = sectionMap[b.section_id] || "";
    diff = sa.localeCompare(sb, undefined, { sensitivity: "base" });
    if (diff) return diff;
    const pa = a.plant_machinery?.plant_name || "";
    const pb = b.plant_machinery?.plant_name || "";
    return coll.compare(pa, pb);
  });

  /* Batch-fetch transfer history for this page (non-fatal).
     Runs BEFORE clearing the DOM to avoid a flash of an empty table. */
  movementLookup = {};
  if (rows.length) {
    try {
      const xferRows = await fetchTransferHistoryForVisibleRows(rows);
      movementLookup = buildTransferHistoryLookup(xferRows);
    } catch (err) {
      console.error("[view-logs] Movement lookup failed:", err);
      // Non-fatal — movement badges simply won't appear this page load.
    }
  }

  /* Check version again: a new request may have fired during the async
     transfer-history fetch above. If so, abort — the newer request owns
     the DOM. */
  if (myVersion !== queryVersion) return;

  /* Safe to clear and render */
  tbody.replaceChildren();

  rows.forEach((r) => {
    const plantName = r.plant_machinery?.plant_name || "";
    const sectionName = sectionMap[r.section_id] || "";
    const xferRows = getTransferRowsForLogRow(r, movementLookup);
    tbody.insertAdjacentHTML(
      "beforeend",
      `
      <tr>
        <td>${fmtDate(r.log_date)}</td>
        <td>${r.item}</td>
        <td>${r.batch_number}</td>
        <td>${r.batch_size ?? ""}</td>
        <td>${r.batch_uom ?? ""}</td>
        <td>${sectionName}</td>
        <td>${plantName}</td>
        <td>${r.activity}</td>
        <td>${r.status ?? ""}</td>
        ${renderMovementBadge(r, xferRows)}
        <td><a href="#" class="view-link" data-id="${r.id}">View</a></td>
      </tr>
    `,
    );
  });

  // Attach View links
  document
    .querySelectorAll(".view-link")
    .forEach((a) => a.addEventListener("click", showDetails));

  // Render pagination UI (buttons / page info)
  renderPagination();
}

// Helper: fetch ALL logs with stable pagination (replaces your fetchAllLogs)
async function fetchAllLogs() {
  const pageSize = 1000; // Supabase default cap
  let page = 0;
  const all = [];

  while (true) {
    const from = page * pageSize;
    const to = from + pageSize - 1;

    const { data, error } = await supabase
      .from("daily_work_log")
      .select(
        `
        log_date,
        item,
        batch_number,
        batch_size,
        batch_uom,
        section_id,
        activity,
        plant_id,
        status,
        created_at,
        id,
        plant_machinery(plant_name)
      `,
      )
      // Use a stable, deterministic ordering for pagination:
      .order("log_date", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false }) // tie-breaker to avoid misses/dupes
      .range(from, to);

    if (error) {
      console.error("Fetch all logs error:", error);
      break;
    }

    if (!data || data.length === 0) break;

    all.push(...data);

    if (data.length < pageSize) break; // last page reached
    page += 1;
  }

  return all;
}

/* ── Export: CSV (visible table rows) --------------------------------------- */
async function exportCsv() {
  // Table header labels (skip Action column)
  const headers = [
    "Date",
    "Item",
    "BN",
    "Batch Size",
    "UOM",
    "Section",
    "Plant / Machinery",
    "Activity",
    "Status",
  ]
    .map((h) => `"${h}"`)
    .join(",");

  // Check if any filter is active
  const hasFilter = Boolean(
    fDate.value ||
    fSection.value ||
    fSub.value ||
    fArea.value ||
    fPlant.value ||
    fItem.value ||
    fBN.value ||
    fAct.value ||
    fStatus.value,
  );

  let rowsData;

  if (!hasFilter) {
    // No filters: fetch all from DB
    rowsData = await fetchAllLogs();
  } else {
    // Filters applied: use current visible rows
    rowsData = [...tbody.rows].map((tr) => {
      // slice(0, -2) drops the Movement badge and Action columns
      const cells = [...tr.cells].slice(0, -2);
      return cells.map((td) => td.textContent.trim());
    });
  }

  // Prepare CSV data
  const csvRows = [];
  if (!hasFilter) {
    // For full DB, format data
    for (const r of rowsData) {
      csvRows.push(
        [
          fmtDate(r.log_date),
          r.item,
          r.batch_number,
          r.batch_size ?? "",
          r.batch_uom ?? "",
          sectionMap[r.section_id] || "",
          r.plant_machinery?.plant_name || "",
          r.activity,
          r.status ?? "",
        ]
          .map((v) => `"${String(v).replace(/"/g, '""')}"`)
          .join(","),
      );
    }
  } else {
    // For visible, already processed above
    csvRows.push(
      ...rowsData.map((rowArr) =>
        rowArr.map((txt) => `"${txt.replace(/"/g, '""')}"`).join(","),
      ),
    );
  }

  const csv = [headers, ...csvRows].join("\r\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${todayStamp()}_daily_work_logs.csv`;
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// Build a human-readable filter summary string for PDF/filenames/etc.
function buildFilterSummary() {
  const bits = [];

  // Date (already dd-mm-yyyy in input)
  if (fDate.value) bits.push(`Date: ${fDate.value}`);

  // Section / Sub / Area (use option text if present)
  if (fSection.value) {
    const secName =
      sectionMap[fSection.value] ||
      fSection.options[fSection.selectedIndex]?.text ||
      fSection.value;
    bits.push(`Section: ${secName}`);
  }
  if (fSub.value) {
    const subText = fSub.options[fSub.selectedIndex]?.text || fSub.value;
    bits.push(`Sub-section: ${subText}`);
  }
  if (fArea.value) {
    const areaText = fArea.options[fArea.selectedIndex]?.text || fArea.value;
    bits.push(`Area: ${areaText}`);
  }

  // Plant (safe to read option text too)
  if (fPlant.value) {
    const plantText =
      document.querySelector("#filterPlant option:checked")?.text ||
      fPlant.value;
    bits.push(`Plant: ${plantText}`);
  }

  // Item / BN / Activity / Status (Tom Selects store strings as values)
  if (fItem.value) bits.push(`Item: ${fItem.value}`);
  if (fBN.value) bits.push(`BN: ${fBN.value}`);
  if (fAct.value) bits.push(`Activity: ${fAct.value}`);
  if (fStatus.value) bits.push(`Status: ${fStatus.value}`);

  return bits;
}

/* ── Export: PDF (visible table rows) --------------------------------------- */
async function exportPdf() {
  const jsPDFCtor = window.jspdf?.jsPDF || window.jspdf?.jsPDF || window.jsPDF;
  if (!jsPDFCtor) {
    console.error("jsPDF not found. Did the script load?");
    return;
  }

  const doc = new jsPDFCtor({
    orientation: "landscape",
    unit: "pt",
    format: "a4",
  });
  const pw = doc.internal.pageSize.getWidth();
  const ph = doc.internal.pageSize.getHeight();

  doc
    .setFont("helvetica", "normal")
    .setFontSize(10)
    .text("Gurucharanam Saranam", pw / 2, 30, { align: "center" });
  doc
    .setFont("helvetica", "bold")
    .setFontSize(12)
    .text("Santhigiri Ayurveda Siddha Vaidyasala", pw / 2, 50, {
      align: "center",
    });
  doc
    .setFont("helvetica", "bold")
    .setFontSize(14)
    .text(
      `DAILY WORK LOGS AS ON ${new Date().toLocaleDateString("en-GB")}`,
      pw / 2,
      75,
      { align: "center" },
    );

  // Check filters
  const hasFilter = Boolean(
    fDate.value ||
    fSection.value ||
    fSub.value ||
    fArea.value ||
    fPlant.value ||
    fItem.value ||
    fBN.value ||
    fAct.value ||
    fStatus.value,
  );

  let data = [];

  if (!hasFilter) {
    // No filters: fetch all logs
    const allRows = await fetchAllLogs();
    data = allRows.map((r) => ({
      date: fmtDate(r.log_date),
      item: r.item,
      bn: r.batch_number,
      size: r.batch_size ?? "",
      uom: r.batch_uom ?? "",
      section: sectionMap[r.section_id] || "",
      plant: r.plant_machinery?.plant_name || "",
      act: r.activity,
      status: r.status ?? "",
    }));
  } else {
    // Filters: use visible
    data = [...tbody.rows].map((tr) => {
      const c = [...tr.cells];
      return {
        date: c[0].textContent.trim(),
        item: c[1].textContent.trim(),
        bn: c[2].textContent.trim(),
        size: c[3].textContent.trim(),
        uom: c[4].textContent.trim(),
        section: c[5].textContent.trim(),
        plant: c[6].textContent.trim(),
        act: c[7].textContent.trim(),
        status: c[8].textContent.trim(),
      };
    });
  }

  // Build a clean summary line and wrap to page width
  const filtBits = buildFilterSummary();
  let tableStartY = 95; // default if no filters

  if (filtBits.length) {
    doc.setFont("helvetica", "normal").setFontSize(9);

    // Join with separators and wrap to available width
    const summary = filtBits.join("  |  ");
    const wrapped = doc.splitTextToSize(summary, pw - 80); // 40pt margin on both sides

    // Print each wrapped line centered
    let y = 88;
    wrapped.forEach((line) => {
      doc.text(line, pw / 2, y, { align: "center" });
      y += 12; // line height
    });

    tableStartY = y + 5; // push table down below the summary
  }

  doc.autoTable({
    startY: tableStartY,
    margin: { left: 40, right: 40 },
    theme: "grid",
    columns: [
      { header: "Date", dataKey: "date" },
      { header: "Item", dataKey: "item" },
      { header: "BN", dataKey: "bn" },
      { header: "Batch Size", dataKey: "size" },
      { header: "UOM", dataKey: "uom" },
      { header: "Section", dataKey: "section" },
      { header: "Plant / Machinery", dataKey: "plant" },
      { header: "Activity", dataKey: "act" },
      { header: "Status", dataKey: "status" },
    ],
    body: data,
    styles: {
      font: "helvetica",
      fontSize: 9,
      halign: "center",
      valign: "middle",
      cellPadding: 3,
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      textColor: [0, 0, 0],
    },
    headStyles: {
      font: "helvetica",
      fontStyle: "bold",
      fontSize: 9,
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      lineWidth: 0.25,
      halign: "center",
    },
    columnStyles: {
      item: { halign: "left" },
      section: { halign: "left" },
      plant: { halign: "left" },
      act: { halign: "left" },
    },
    rowPageBreak: "avoid",

    didParseCell: (data) => {
      if (data.section === "head") {
        data.cell.styles.fontStyle = "bold";
      }
    },
    willDrawCell: (data) => {
      if (data.section === "head") {
        doc.setFont("helvetica", "bold");
      } else {
        doc.setFont("helvetica", "normal");
      }
    },
    didDrawPage: () => {
      doc.setFont("Helvetica", "normal").setFontSize(9);
      doc.text(`Page ${doc.internal.getNumberOfPages()}`, pw - 40, ph - 10, {
        align: "right",
      });
    },
  });

  doc.save(`${todayStamp()}_daily_work_logs.pdf`);
}

/* ── Details modal ---------------------------------------------------------- */
async function showDetails(e) {
  e.preventDefault();
  const id = e.currentTarget.dataset.id;

  const { data: log, error } = await supabase
    .from("daily_work_log")
    .select(
      `
      *,sections(section_name),subsections(subsection_name),
      areas(area_name),plant_machinery(plant_name)
    `,
    )
    .eq("id", id)
    .single();
  if (error) return console.error(error);

  detailBody.innerHTML = "";
  const rows = [
    ["Date", fmtDate(log.log_date)],
    ["Section", log.sections?.section_name],
    ["Sub-section", log.subsections?.subsection_name],
    ["Area", log.areas?.area_name],
    ["Plant / Machinery", log.plant_machinery?.plant_name],
    ["Item", log.item],
    ["Batch #", log.batch_number],
    ["Batch Size", log.batch_size],
    ["Batch UOM", log.batch_uom],
    ["Activity", log.activity],
    ["Juice/Decoction", log.juice_or_decoction],
    ["Specify", log.specify],
    ["RM Juice Qty", log.rm_juice_qty], // NEW
    ["RM Juice UOM", log.rm_juice_uom], // NEW
    ["Count Saravam", log.count_of_saravam],
    ["Fuel", log.fuel],
    ["Fuel Under", log.fuel_under],
    ["Fuel Over", log.fuel_over],
    ["Started On", fmtDate(log.started_on)],
    ["Due Date", fmtDate(log.due_date)],
    ["Status", log.status],
    ["Completed On", fmtDate(log.completed_on)],
    ["Qty After Process", log.qty_after_process],
    ["UOM After", log.qty_uom],
    ["Lab Ref Number", log.lab_ref_number],
    ["SKU Breakdown", log.sku_breakdown],
    ["Storage Qty", log.storage_qty], // NEW
    ["Storage UOM", log.storage_qty_uom], // NEW
    ["Remarks", log.remarks],
    ["Uploaded By", log.uploaded_by],
    ["Created At", fmtDate(log.created_at)],
  ];

  rows.forEach(([lbl, val]) => {
    if (val !== null && val !== undefined && val !== "") {
      detailBody.insertAdjacentHTML(
        "beforeend",
        `<tr><th>${lbl}</th><td>${val}</td></tr>`,
      );
    }
  });

  // Render FG Bulk Transfer History section (non-fatal addition)
  clearTransferHistorySection();
  try {
    const key = makeBatchItemKey(log.item, log.batch_number);
    // Use the cached page lookup when available; fall back to a focused fetch.
    let xferRows = movementLookup[key];
    if (xferRows === undefined) {
      const { data: xData, error: xErr } = await supabase
        .from("v_fg_bulk_transfer_history")
        .select(
          "id,transfer_date,item,batch_number,qty,uom," +
            "from_section_name,from_subsection_name,from_area_name,from_plant_name," +
            "to_section_name,to_subsection_name,to_area_name,to_plant_name," +
            "remarks,created_by",
        )
        .eq("item", log.item)
        .eq("batch_number", String(log.batch_number))
        .order("transfer_date", { ascending: true });
      if (xErr) {
        console.error("[view-logs] Transfer history modal fetch error:", xErr);
        xferRows = [];
      } else {
        xferRows = xData || [];
      }
    }
    appendTransferHistoryToModal(xferRows);
  } catch (err) {
    console.error("[view-logs] Transfer history modal error:", err);
    // Non-fatal — log entry details are still shown correctly.
  }

  show(overlay);
}
