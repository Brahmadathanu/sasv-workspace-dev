// js/wip-stock.js
/* eslint-env browser */
/* global flatpickr, confirmDatePlugin, TomSelect */

import { supabase } from "./supabaseClient.js";
import { installHomeNavigation } from "./sasv-home-nav.js";

/* ══════════════════════════════════════════════════════════════
   1.  HELPER FUNCTIONS
   ══════════════════════════════════════════════════════════════ */
const fmtDate = (iso) => (iso ? iso.split("-").reverse().join("/") : "—");

const todayStamp = () => {
  const d = new Date();
  return (
    String(d.getDate()).padStart(2, "0") +
    String(d.getMonth() + 1).padStart(2, "0") +
    d.getFullYear()
  );
};

const show = (el) => {
  el.style.display = el.tagName === "TABLE" ? "table" : "flex";
};
const hide = (el) => {
  el.style.display = "none";
};

/* ─── FLATPICKR & INPUT-MASK FOR DD-MM-YYYY ─────────────────── */
// Base date-picker options
const fpBase = () => ({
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
});

// Enforce digit-hyphen mask on an <input>
function attachMask(el) {
  el.addEventListener("input", () => {
    let v = el.value.replace(/\D/g, "").slice(0, 8);
    if (v.length > 2) v = v.slice(0, 2) + "-" + v.slice(2);
    if (v.length > 5) v = v.slice(0, 5) + "-" + v.slice(5);
    el.value = v;
  });
}

/* --- render-race guard -------------------------------------- */
let tableVersion = 0; // bump every time we start a new refresh
// Pagination state
let currentPage = 1;
const pageSize = 20;
let filteredRows = [];
let allRows = []; // last successfully loaded + de-duplicated dataset
let loadState = "idle"; // idle | loading | ready | failed
let exportReady = false; // true only when filteredRows reflects a successful, complete load
const PAGE_FETCH = 1000; // PostgREST page size used to guarantee completeness beyond the 1000-row cap
const MAX_FETCH_PAGES = 50;

/* ══════════════════════════════════════════════════════════════
   2.  DOM REFERENCES
   ══════════════════════════════════════════════════════════════ */
const fSection = document.getElementById("filterSection");
const fSub = document.getElementById("filterSubsection");
const fArea = document.getElementById("filterArea");
const fItem = document.getElementById("filterItem");
const fBN = document.getElementById("filterBN");
const fOverdue = document.getElementById("filterOverdue");
const btnClear = document.getElementById("clearFilters");

const downloadCsv = document.getElementById("downloadCsv");
const downloadPdf = document.getElementById("downloadPdf");

const tbody = document.getElementById("wipTableBody");

const overlay = document.getElementById("wipOverlay");
const closeWip = document.getElementById("closeWip");
const detailBody = document.getElementById("detailTable");
const statusBox = document.getElementById("wipStatus");
const statusMsg = document.getElementById("wipStatusMsg");
const retryBtn = document.getElementById("wipRetry");

/* ══════════════════════════════════════════════════════════════
   3.  GENERIC SELECT “POPULATE” HELPER
   ══════════════════════════════════════════════════════════════ */
function populate(sel, rows, vKey, tKey, placeholder) {
  sel.innerHTML = `<option value="">${placeholder}</option>`;
  rows.forEach((r) => {
    const opt = document.createElement("option");
    opt.value = r[vKey];
    opt.textContent = r[tKey];
    sel.append(opt);
  });
}

/* ══════════════════════════════════════════════════════════════
   4.  FILTER-LIST LOADERS
   ══════════════════════════════════════════════════════════════ */
async function loadSections() {
  const { data, error } = await supabase
    .from("sections")
    .select("id,section_name")
    .order("section_name");
  if (error) {
    console.error(error);
    return;
  }
  populate(fSection, data, "id", "section_name", "Section");
}

async function loadSubsections() {
  if (!fSection.value) {
    populate(fSub, [], "", "", "Sub-section");
    fSub.disabled = true;
    return;
  }
  const { data, error } = await supabase
    .from("subsections")
    .select("id,subsection_name")
    .eq("section_id", fSection.value)
    .order("subsection_name");
  if (error) {
    console.error(error);
    return;
  }
  populate(fSub, data, "id", "subsection_name", "Sub-section");
  fSub.disabled = false;
}

async function loadAreas() {
  if (!fSection.value || !fSub.value) {
    populate(fArea, [], "", "", "Area");
    fArea.disabled = true;
    return;
  }
  const { data, error } = await supabase
    .from("areas")
    .select("id,area_name")
    .eq("section_id", fSection.value)
    .eq("subsection_id", fSub.value)
    .order("area_name");
  if (error) {
    console.error(error);
    return;
  }
  populate(fArea, data, "id", "area_name", "Area");
  fArea.disabled = false;
}

async function loadBNs() {
  if (!fItem.value) {
    populate(fBN, [], "", "", "BN");
    fBN.disabled = true;
    return;
  }
  const { data, error } = await supabase
    .from("daily_work_log")
    .select("batch_number", { distinct: true })
    .eq("item", fItem.value)
    .order("batch_number");
  if (error) {
    console.error(error);
    return;
  }
  const unique = [...new Set(data.map((r) => r.batch_number))].map((bn) => ({
    bn,
  }));
  populate(fBN, unique, "bn", "bn", "BN");
  fBN.disabled = false;
}

/* ══════════════════════════════════════════════════════════════
   5.  MAIN TABLE RENDER (WITH DE-DUPLICATION)
   ══════════════════════════════════════════════════════════════ */

const esc = (v) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/* ── user-facing state: loading / empty / failure (+ Retry) ── */
function setState(kind, message) {
  loadState = kind;
  exportReady = kind === "ready";
  if (!statusBox) return;
  statusBox.hidden = kind === "ready" && !message;
  statusBox.dataset.state = kind;
  if (statusMsg) statusMsg.textContent = message || "";
  if (retryBtn) retryBtn.hidden = kind !== "failed";
  [downloadCsv, downloadPdf].forEach((a) => {
    if (!a) return;
    a.setAttribute("aria-disabled", String(!exportReady));
    a.style.opacity = exportReady ? "" : "0.5";
  });
}

/** Fetch every matching row (existing WIP query + semantics), paging past the PostgREST 1000-row cap. */
async function fetchAllWipRows(isStale) {
  const out = [];
  for (let page = 0; page < MAX_FETCH_PAGES; page++) {
    const from = page * PAGE_FETCH;
    const { data, error } = await supabase
      .from("daily_work_log")
      .select(
        `id, log_date, section_id, subsection_id, area_id,
      item, batch_number, batch_size, batch_uom,
      activity, started_on, due_date`
      )
      .or(
        "status.eq.Doing," +
          'and(status.eq."In Storage",activity.eq."Intermediate storage")'
      )
      .order("id", { ascending: true })
      .range(from, from + PAGE_FETCH - 1);
    if (error) throw error;
    if (isStale()) return null;
    out.push(...(data || []));
    if (!data || data.length < PAGE_FETCH) return out;
  }
  throw new Error("WIP dataset exceeded the safe page limit; refusing to show a partial list.");
}

function dedupe(raw) {
  const uniq = new Map();
  raw.forEach((r) => {
    const key = [r.item, r.batch_number, r.batch_size, r.batch_uom, r.activity].join("|");
    if (!uniq.has(key)) {
      uniq.set(key, { ...r });
    } else {
      const ex = uniq.get(key);
      if (r.started_on && (!ex.started_on || r.started_on < ex.started_on))
        ex.started_on = r.started_on;
      if (r.due_date && (!ex.due_date || r.due_date < ex.due_date))
        ex.due_date = r.due_date;
    }
  });
  return Array.from(uniq.values());
}

/** Load from the database, then paint. Latest call wins; failures never leave a silent blank table. */
async function renderTable() {
  const myVersion = ++tableVersion;
  const stale = () => myVersion !== tableVersion;
  setState("loading", "Loading WIP stock…");
  tbody.innerHTML = "";
  document.getElementById("pagination").innerHTML = "";
  document.getElementById("rowCount").textContent = "";
  filteredRows = [];
  let raw;
  try {
    raw = await fetchAllWipRows(stale);
  } catch (error) {
    if (stale()) return;
    console.error("loadStatus error:", error);
    allRows = [];
    setState("failed", "Could not load WIP stock. Check your connection and try again.");
    return;
  }
  if (raw === null || stale()) return;
  allRows = dedupe(raw);
  paint();
}

/** Apply filters to the loaded dataset and render the current page (no network). */
function paint() {
  let rows = allRows.slice();
  // Apply filters
  const dateFilter = document.getElementById("sLogDate").value;
  const actFilter = document.getElementById("sActivity").value;
  const todayISO = new Date().toISOString().slice(0, 10);
  rows = rows.filter((r) => {
    if (dateFilter) {
      const [dd, mm, yyyy] = dateFilter.split("-");
      if (r.log_date !== `${yyyy}-${mm}-${dd}`) return false;
    }
    if (actFilter && r.activity !== actFilter) return false;
    if (fOverdue.checked && (!r.due_date || r.due_date >= todayISO))
      return false;
    if (fSection.value && r.section_id !== +fSection.value) return false;
    if (fSub.value && r.subsection_id !== +fSub.value) return false;
    if (fArea.value && r.area_id !== +fArea.value) return false;
    if (fItem.value && r.item !== fItem.value) return false;
    if (fBN.value && r.batch_number !== fBN.value) return false;
    return true;
  });
  // Sort
  rows.sort((a, b) => {
    if (fOverdue.checked) {
      const da = new Date(a.due_date),
        db = new Date(b.due_date);
      if (da - db) return da - db;
    } else {
      const la = new Date(a.log_date),
        lb = new Date(b.log_date);
      if (la - lb) return la - lb;
    }
    const ci = a.item.localeCompare(b.item);
    if (ci) return ci;
    return a.activity.localeCompare(b.activity);
  });
  // Store filtered rows for export (only valid after a successful load)
  filteredRows = rows;
  tbody.innerHTML = "";
  document.getElementById("rowCount").textContent = `${rows.length} rows`;
  setState(
    "ready",
    rows.length
      ? ""
      : allRows.length
        ? "No WIP entries match the current filters."
        : "No WIP entries are currently recorded (successful query, zero rows)."
  );
  // Pagination
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  if (currentPage > totalPages) currentPage = totalPages;
  const startIdx = (currentPage - 1) * pageSize;
  const endIdx = startIdx + pageSize;
  const pageRows = rows.slice(startIdx, endIdx);
  // Render rows
  pageRows.forEach((r) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${fmtDate(r.log_date)}</td>
      <td>${esc(r.item)}</td>
      <td>${esc(r.batch_number)}</td>
      <td>${esc(r.batch_size)}</td>
      <td>${esc(r.batch_uom)}</td>
      <td>${esc(r.activity)}</td>
      <td>${fmtDate(r.started_on)}</td>
      <td>${fmtDate(r.due_date)}</td>
      <td><a href="#" class="view-link" data-id="${esc(r.id)}">View</a></td>
    `;
    tbody.append(tr);
  });
  // Wire up “View” links
  tbody.querySelectorAll(".view-link").forEach((a) => {
    a.removeEventListener("click", showDetails);
    a.addEventListener("click", showDetails);
  });
  // Render pagination controls
  renderPagination(totalPages);
}
function renderPagination(totalPages) {
  const pag = document.getElementById("pagination");
  pag.innerHTML = "";
  if (totalPages <= 1) return;
  const prev = document.createElement("button");
  prev.textContent = "Prev";
  prev.disabled = currentPage === 1;
  prev.onclick = () => {
    currentPage--;
    paint();
  };
  pag.appendChild(prev);
  for (let i = 1; i <= totalPages; i++) {
    const btn = document.createElement("button");
    btn.textContent = i;
    btn.disabled = i === currentPage;
    btn.onclick = () => {
      currentPage = i;
      paint();
    };
    pag.appendChild(btn);
  }
  const next = document.createElement("button");
  next.textContent = "Next";
  next.disabled = currentPage === totalPages;
  next.onclick = () => {
    currentPage++;
    paint();
  };
  pag.appendChild(next);
}

/* ══════════════════════════════════════════════════════════════
   6.  “VIEW” MODAL
   ══════════════════════════════════════════════════════════════ */
async function showDetails(evt) {
  evt.preventDefault();
  const id = evt.currentTarget.dataset.id;

  const { data: d, error } = await supabase
    .from("daily_work_log")
    .select(
      `
      *, sections(section_name),
         subsections(subsection_name),
         areas(area_name)
    `
    )
    .eq("id", id)
    .single();
  if (error) {
    console.error(error);
    return;
  }

  detailBody.innerHTML = "";
  const fields = [
    ["Date", fmtDate(d.log_date)],
    ["Section", d.sections?.section_name],
    ["Sub-section", d.subsections?.subsection_name],
    ["Area", d.areas?.area_name],
    ["Item", d.item],
    ["Batch #", d.batch_number],
    ["Batch Size", d.batch_size],
    ["Batch UOM", d.batch_uom],
    ["Activity", d.activity],
    ["Juice/Decoction", d.juice_or_decoction],
    ["Specify", d.specify],
    ["RM Juice Qty", d.rm_juice_qty],
    ["RM Juice UOM", d.rm_juice_uom],
    ["Count Saravam", d.count_of_saravam],
    ["Fuel", d.fuel],
    ["Fuel Under", d.fuel_under],
    ["Fuel Over", d.fuel_over],
    ["Started On", fmtDate(d.started_on)],
    ["Due Date", fmtDate(d.due_date)],
    ["Status", d.status],
    ["Completed On", fmtDate(d.completed_on)],
    ["Qty After Process", d.qty_after_process],
    ["UOM After", d.qty_uom],
    ["Lab Ref Number", d.lab_ref_number],
    ["SKU Breakdown", d.sku_breakdown],
    ["Storage Qty", d.storage_qty],
    ["Storage UOM", d.storage_qty_uom],
    ["Remarks", d.remarks],
    ["Uploaded By", d.uploaded_by],
    ["Created At", fmtDate(d.created_at)],
  ];

  detailBody.innerHTML = "";
  fields.forEach(([lbl, val]) => {
    if (val !== null && val !== undefined && val !== "") {
      detailBody.insertAdjacentHTML(
        "beforeend",
        `<tr><th>${lbl}</th><td>${val}</td></tr>`
      );
    }
  });

  show(overlay);
}

/* ══════════════════════════════════════════════════════════════
   7.  EXPORTS
   ══════════════════════════════════════════════════════════════ */
function exportBlocked() {
  if (exportReady) return false;
  alert(
    loadState === "loading"
      ? "WIP stock is still loading. Please try the export again in a moment."
      : "Export is unavailable because the latest WIP stock refresh did not complete. Use Retry first."
  );
  return true;
}

function exportCsv() {
  if (exportBlocked()) return;
  const headers = [
    "Date",
    "Item",
    "BN",
    "Size",
    "UOM",
    "Activity",
    "Started On",
    "Due On",
  ];
  const rows = filteredRows.map((r) =>
    [
      fmtDate(r.log_date),
      r.item,
      r.batch_number,
      r.batch_size ?? "",
      r.batch_uom ?? "",
      r.activity,
      fmtDate(r.started_on),
      fmtDate(r.due_date),
    ]
      .map((val) => `"${String(val).replace(/"/g, '""')}"`)
      .join(",")
  );
  const csv = [headers.map((h) => `"${h}"`).join(","), ...rows].join("\r\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), {
    href: url,
    download: `${todayStamp()}_wip_stock.csv`,
  });
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/* --------------  PDF (rows won't split across pages) --- */
function exportPdf() {
  if (exportBlocked()) return;
  if (!window.jspdf?.jsPDF) {
    alert("The PDF library could not be loaded. CSV export is still available; reload the page to retry PDF.");
    return;
  }
  const { jsPDF } = window.jspdf;
  const totalRows = filteredRows.length; // number to print
  const doc = new jsPDF({ unit: "pt", format: "a4" });

  const pw = doc.internal.pageSize.getWidth();
  const ph = doc.internal.pageSize.getHeight();
  const leftMargin = 40;
  const rightMargin = 40;
  const tableTopY = 110; // where the table will start

  /* ── Header block ───────────────────────────────────── */
  doc
    .setFont("Helvetica", "normal")
    .setFontSize(10)
    .text("Gurucharanam Saranam", pw / 2, 30, { align: "center" });

  doc
    .setFont("Helvetica", "bold")
    .setFontSize(12)
    .text("Santhigiri Ayurveda Siddha Vaidyasala", pw / 2, 55, {
      align: "center",
    });

  doc
    .setFont("Helvetica", "bold")
    .setFontSize(14)
    .text(
      `WIP SOH AS ON ${new Date().toLocaleDateString("en-GB")}`,
      pw / 2,
      85,
      { align: "center" }
    );

  /* ── Row-count label ────────────────────────────────── */
  doc
    .setFont("Helvetica", "bold")
    .setFontSize(10)
    .text(`${totalRows} ROWS`, pw - rightMargin, tableTopY - 12, {
      align: "right",
    });

  /* ── Table ──────────────────────────────────────────── */
  const head = [
    "Date",
    "Item",
    "BN",
    "Size",
    "UOM",
    "Activity",
    "Started On",
    "Due On",
  ];
  const body = filteredRows.map((r) => [
    fmtDate(r.log_date),
    r.item,
    r.batch_number,
    r.batch_size ?? "",
    r.batch_uom ?? "",
    r.activity,
    fmtDate(r.started_on),
    fmtDate(r.due_date),
  ]);

  doc.autoTable({
    startY: tableTopY,
    head: [head],
    body,
    theme: "grid",
    margin: { left: leftMargin, right: rightMargin, top: 40, bottom: 40 },
    rowPageBreak: "avoid",
    styles: {
      font: "Helvetica",
      fontStyle: "normal",
      fontSize: 10,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.5,
      halign: "center",
      valign: "middle",
      overflow: "linebreak",
    },
    headStyles: {
      font: "Helvetica",
      fontStyle: "bold",
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.5,
    },
    columnStyles: { 0: { halign: "left" } },
    willDrawCell: (d) =>
      doc.setFont("Helvetica", d.section === "head" ? "bold" : "normal"),
    didDrawPage: () => {
      doc
        .setFont("Helvetica", "normal")
        .setFontSize(10)
        .text(
          `Page ${doc.internal.getNumberOfPages()}`,
          pw - rightMargin,
          ph - 10,
          { align: "right" }
        );
    },
  });

  doc.save(`${todayStamp()}_wip_stock.pdf`);
}

/* ══════════════════════════════════════════════════════════════
   8.  CLEAR FILTERS
   ══════════════════════════════════════════════════════════════ */
function clearAll() {
  // Reset the new filters
  document.getElementById("sLogDate").value = "";
  document.getElementById("sActivity").value = "";

  // Reset Section → Sub → Area → Item → BN
  [fSection, fSub, fArea, fItem, fBN].forEach((sel) => {
    sel.value = "";
    // only Section and Item stay enabled
    sel.disabled = sel !== fSection && sel !== fItem;
  });

  // Reset Overdue checkbox
  fOverdue.checked = false;

  // Re-render
  renderTable();
}

/* ══════════════════════════════════════════════════════════════
   TOM SELECT  (Item  +  Activity)
   ══════════════════════════════════════════════════════════════ */

/* ---------- Item (Tom Select) -------------------------------- */
async function fetchItemsTS(q) {
  const { data, error } = await supabase
    .from("daily_work_log")
    .select("item", { distinct: true })
    .ilike("item", `%${q}%`)
    .limit(20);

  if (error) {
    console.error("Item fetch", error);
    return [];
  }

  return [...new Set(data.map((r) => r.item).filter(Boolean))].map((item) => ({
    item,
  }));
}

/* ---------- Activity (Tom Select) ---------------------------- */
async function fetchActsTS(q) {
  let sb = supabase
    .from("daily_work_log")
    .select("activity", { distinct: true })
    .ilike("activity", `%${q}%`)
    .limit(20);

  const itm = document.getElementById("filterItem").value;
  const bn = document.getElementById("filterBN").value;
  if (itm) sb = sb.eq("item", itm);
  if (bn) sb = sb.eq("batch_number", bn);

  const { data, error } = await sb;
  if (error) {
    console.error("Activity fetch", error);
    return [];
  }
  return [...new Set(data.map((r) => r.activity).filter(Boolean))].map(
    (activity) => ({ activity })
  );
}

function initEnhancedSelects() {
const itemTS = new TomSelect("#filterItem", {
  valueField: "item",
  labelField: "item",
  searchField: ["item"],
  load: (q, cb) => (q ? fetchItemsTS(q).then(cb) : cb()),
  maxOptions: 20,
  create: false,
});

/* when an Item is actually chosen (click **or** Enter) */
itemTS.on("item_add", async () => {
  await loadBNs(); // repopulate BN list (enables #filterBN)
  renderTable(); // refresh the grid

  // release focus and move to BN
  itemTS.control_input.blur();
  itemTS.blur();
  requestAnimationFrame(() => {
    const bn = document.getElementById("filterBN");
    if (!bn.disabled) bn.focus();
  });
});


// instantiate without assigning to avoid "assigned but never used"
new TomSelect("#sActivity", {
  valueField: "activity",
  labelField: "activity",
  searchField: ["activity"],
  load: (q, cb) => (q ? fetchActsTS(q).then(cb) : cb()),
  maxOptions: 20,
  create: false,
});
}

/* ══════════════════════════════════════════════════════════════
   9.  INITIALISATION  (idempotent; safe whether or not DOMContentLoaded has fired)
   ══════════════════════════════════════════════════════════════ */
let initStarted = false;

function setupOptionalControls() {
  // Each optional enhancement is isolated: a missing vendor library or filter-list failure never blocks the table.
  const sLogDate = document.getElementById("sLogDate");
  try {
    attachMask(sLogDate);
    flatpickr(sLogDate, fpBase());
  } catch (e) {
    console.warn("[wip-stock] date picker unavailable", e);
  }
  try {
    initEnhancedSelects();
  } catch (e) {
    console.warn("[wip-stock] searchable filters unavailable", e);
  }
  loadSections().catch((e) => console.warn("[wip-stock] section filter unavailable", e));
}

function init() {
  if (initStarted) return;
  initStarted = true;
  installHomeNavigation(); // HOME first: independent of data, filters and exports
  const toggleAdvanced = document.getElementById("toggleAdvanced");
  const advancedFilters = document.getElementById("advancedFilters");
  const sLogDate = document.getElementById("sLogDate");
  const sActivity = document.getElementById("sActivity");

  closeWip.onclick = () => hide(overlay);
  downloadCsv.onclick = exportCsv;
  downloadPdf.onclick = exportPdf;
  if (retryBtn) retryBtn.onclick = () => renderTable();

  btnClear.onclick = () => {
    clearAll();
    advancedFilters.style.display = "none";
    toggleAdvanced.textContent = "Advanced ▾";
  };
  toggleAdvanced.onclick = () => {
    const isOpen = advancedFilters.style.display === "flex";
    advancedFilters.style.display = isOpen ? "none" : "flex";
    toggleAdvanced.textContent = isOpen ? "Advanced ▾" : "Advanced ▴";
  };

  fSub.disabled = fArea.disabled = fBN.disabled = true;

  // Filters re-query (latest request wins via tableVersion).
  sLogDate.addEventListener("change", renderTable);
  sActivity.addEventListener("change", renderTable);
  fSection.onchange = async () => {
    await loadSubsections();
    fArea.innerHTML = '<option value="">Area</option>';
    fArea.disabled = true;
    renderTable();
  };
  fSub.onchange = async () => {
    await loadAreas();
    renderTable();
  };
  fArea.onchange = renderTable;
  fItem.onchange = async () => {
    await loadBNs();
    renderTable();
  };
  fBN.onchange = renderTable;
  fOverdue.onchange = renderTable;

  // First paint BEFORE any optional dependency is touched.
  renderTable();
  setupOptionalControls();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init, { once: true });
} else {
  init();
}
