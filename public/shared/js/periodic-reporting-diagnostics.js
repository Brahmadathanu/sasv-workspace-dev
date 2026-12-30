// Periodic Management Reporting: "Records to complete" (on screen only).
// Renders the server's own diagnostic groups (EI_EXCEPTION_DIAGNOSTICS_V1) in plain words. The server decides which groups exist, their titles, remedies and counts;
// this module only validates the shape and presents it. It derives no figure, calls nothing and is never part of a document, a PDF or a share image.
import { esc } from "./periodic-reporting-charts.js?v=20261230-pr41";
import { hasPayload, num, fmtInt, fmtDate, indTerms } from "./periodic-reporting-contract.js?v=20261230-pr41";
import { STAGE_NAME } from "./periodic-reporting-model.js?v=20261230-pr41";
import { RM_PRIORITY_CAUSE } from "./periodic-reporting-evidence.js?v=20261230-pr41";

export const DIAGNOSTICS_SECTION = "exception_diagnostics";
export const DIAGNOSTICS_CONTRACT = "EI_EXCEPTION_DIAGNOSTICS_V1";
const SHOW = 5;
const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const monthLabel = (m) => { const x = /^(\d{4})-(\d{2})/.exec(String(m || "")); return x && +x[2] >= 1 && +x[2] <= 12 ? `${MON[+x[2] - 1]} ${x[1]}` : String(m || "an unknown month"); };
export const REVIEW_TEXT = Object.freeze({
  DUPLICATE_IDENTITY: "the same item is recorded twice for the month",
  UOM_MISMATCH: "the unit recorded in Tally differs from the item's unit",
  ALIAS_OVERLAP: "an old and a current Tally name are both recorded",
  PARTIAL_ALIASES: "only some of the item's Tally names are recorded",
  QUANTITY_MISSING: "a quantity is missing",
});
const SOURCE_LABEL = Object.freeze({ consumables: "Indirect Materials & Utilities", fuel: "IND fuel" });
const reviewText = (r) => REVIEW_TEXT[r] || "the record needs review";
const plural = (n, one, many) => `${fmtInt(n)} ${n === 1 ? one : many}`;

/** { state, groups } from the section as the server returned it. state: "ok" | "none" | "unavailable"; never throws. */
export function diagnosticsModel(section) {
  if (!section) return { state: "unavailable", groups: [], reason: "" };
  const st = section.status;
  if (st === "WITHHELD" || st === "NOT_APPLICABLE") return { state: "withheld", groups: [] };
  if (st === "UNAVAILABLE" || st === "COMING_SOON" || !hasPayload(section)) return { state: "unavailable", groups: [], reason: "" };
  const d = obj(section.data);
  if (!d || !Array.isArray(d.groups) || (d.contract !== undefined && d.contract !== DIAGNOSTICS_CONTRACT)) return { state: "unavailable", groups: [], reason: "The list was not in the expected form, so it is not shown." };
  const count = num(d.group_count);
  if (count !== null && count !== d.groups.length) return { state: "unavailable", groups: [], reason: "The list did not agree with its own count, so it is not shown." };
  const groups = [];
  for (const g of d.groups) {
    const n = obj(g) ? num(g.item_count) : null;
    if (!obj(g) || !g.code || !g.title || n === null || !Array.isArray(g.items)) return { state: "unavailable", groups: [], reason: "A group in the list was incomplete, so the list is not shown." };
    groups.push({ code: String(g.code), kind: String(g.kind || ""), title: indTerms(g.title), remedy: g.remedy ? indTerms(g.remedy) : "", responsibility: g.responsibility ? String(g.responsibility) : "", count: n,
      processing: g.code === "MATERIAL_EVIDENCE_UNAVAILABLE", indirect: /^IND_/.test(String(g.code)), fy: g.code === "IND_FY_CLOSE_PENDING", items: g.items.filter(obj) });
  }
  groups.sort((a, b) => Number(b.processing) - Number(a.processing) || Number(b.indirect) - Number(a.indirect)); // stable: the server's order is kept inside each part
  return { state: groups.length ? "ok" : "none", groups };
}

/** One plain sentence per item, from the fields the server supplied. */
export function itemLine(g, it) {
  switch (g.code) {
    case "IND_FY_CLOSE_PENDING": {
      const miss = num(it.missing_items), exp = num(it.expected_items), conf = num(it.conflict_items), jobs = num(it.active_jobs);
      return `${monthLabel(it.month)} for ${it.company || "the closed financial year"}: ${miss === null || exp === null ? "some items are" : `${fmtInt(miss)} of ${fmtInt(exp)} items are`} not recorded yet${conf ? `; ${plural(conf, "item has", "items have")} records to review` : ""}${jobs ? `; ${plural(jobs, "request is", "requests are")} in progress` : ""}.${it.company_reachability === "UNVERIFIED" ? " Access to that Tally company has not been confirmed." : ""}`;
    }
    case "IND_RETIRED_NAME_REAPPEARED": {
      const q = num(it.qty);
      return `${it.name || "An item"}: the former Tally name "${it.source_name || "unknown"}" is back in current stock${q === null ? "" : ` (${fmtInt(q)})`}; the item is held back until this is resolved.`;
    }
    case "IND_CONSUMPTION_EVIDENCE_CONFLICT": {
      const by = new Map();
      for (const c of Array.isArray(it.conflicts) ? it.conflicts : []) { if (!obj(c)) continue; const k = c.review; by.set(k, (by.get(k) || 0) + 1); }
      const parts = [...by].map(([r, n]) => `${plural(n, "month", "months")}: ${reviewText(r)}`);
      return `${it.name || "An item"}: ${parts.length ? parts.join("; ") : "records need review"}.`;
    }
    case "IND_CONSUMPTION_MONTHS_MISSING": return `${monthLabel(it.month)} has not been imported.`;
    case "IND_STOCK_STALE": return `${SOURCE_LABEL[it.source] || "Stock"}: last recorded ${it.latest_as_of ? fmtDate(String(it.latest_as_of).slice(0, 10)) : "on an unrecorded date"}.`;
    default: break;
  }
  if (g.indirect && it.name) {
    const o = num(it.history_observed_months), miss = Array.isArray(it.missing_months) ? it.missing_months.length : null;
    return `${it.name}${it.uom ? ` (${it.uom})` : ""}: ${o === null ? "history incomplete" : `${fmtInt(o)} of 12 months of use recorded`}${miss ? `; missing ${miss <= 3 ? it.missing_months.map(monthLabel).join(", ") : `${fmtInt(miss)} months`}` : ""}.`;
  }
  if (it.product_name || it.batch_number) return `${it.product_name || "Product"}${it.batch_number ? ` · batch ${it.batch_number}` : ""}${it.stage ? ` · ${stageName(it.stage)}` : ""}`;
  return String(it.name || it.key || "Record");
}

// The worklist: what to do first, then who or what it applies to. A line is "name" and "problem"; nothing is assigned or invented beyond the server's fields.
function itemParts(g, it) {
  if (it.product_name || it.batch_number) {
    const review = [it.rm_review ? "raw-material evidence to review" : "", it.pm_review ? "packing evidence to review" : ""].filter(Boolean).join("; ");
    return [`${it.product_name || "Product"}${it.batch_number ? ` · batch ${it.batch_number}` : ""}`, [it.stage ? stageName(it.stage) : "", review].filter(Boolean).join(" · ")];
  }
  if (g.code === "RM_STOCK_RECORD" && it.name) return [`${it.name}${it.uom ? ` (${it.uom})` : ""}`, [RM_PRIORITY_CAUSE[it.cause] || "", num(it.batches) === null ? "" : `affects ${plural(num(it.batches), "batch", "batches")}`].filter(Boolean).join(" · ")];
  const line = itemLine(g, it), at = line.indexOf(": ");
  return at > 0 ? [line.slice(0, at + 1), line.slice(at + 2)] : [line, ""];
}
const stageName = (s) => STAGE_NAME[String(s).trim().replace(/\s+/g, "_").toUpperCase()] || String(s).replace(/_/g, " ");
const rowsHtml = (parts) => `<ul class="pr-work">${parts.map(([h, d]) => `<li><b>${esc(h)}</b>${d ? `<span>${esc(d)}</span>` : ""}</li>`).join("")}</ul>`;
function groupHtml(g) {
  // the months-missing group reads best as one line, not one line per month
  const parts = g.code === "IND_CONSUMPTION_MONTHS_MISSING" && g.items.length ? [["Not imported: " + g.items.map((i) => monthLabel(i.month)).join(", ") + ".", ""]] : g.items.map((it) => itemParts(g, it));
  const first = parts.slice(0, SHOW), rest = parts.slice(SHOW);
  const short = g.code !== "IND_CONSUMPTION_MONTHS_MISSING" && g.count > parts.length ? `<p class="pr-fine">Listed: ${fmtInt(parts.length)} of ${fmtInt(g.count)}.</p>` : "";
  return `<article class="pr-diag${g.fy ? " pr-diag-fy" : ""}" data-diag-group="${esc(g.code)}"><header><h4>${esc(g.title)}</h4><span class="pr-chip">${esc(fmtInt(g.count))}</span></header>`
    + (g.processing ? `<p class="pr-diag-fix"><b>What to do:</b> Nothing is missing. Wait for the update to finish, then generate the report again.</p>` : g.remedy ? `<p class="pr-diag-fix"><b>What to do:</b> ${esc(g.remedy)}</p>` : "")
    + (first.length ? rowsHtml(first) : "") + (rest.length ? `<details class="pr-more-items"><summary>Show ${fmtInt(rest.length)} more</summary>${rowsHtml(rest)}</details>` : "") + short
    + (g.responsibility ? `<p class="pr-fine">Responsible: ${esc(g.responsibility)}</p>` : "") + `</article>`;
}

const SECTIONS = [
  ["recipe", "Recipe and packing records", (g) => /^MISSING_(RECIPE|PACKING)/.test(g.code)],
  ["stock", "Stock and issue records", (g) => ["RM_STOCK_RECORD", "ISSUE_RECONCILIATION", "PACKAGED_HOLDING_STOCK_RECONCILIATION"].includes(g.code)],
  ["ind", "Indirect Materials &amp; Utilities (IND)", (g) => g.indirect],
  ["queue", "Production queue evidence", (g) => /^QUEUE_/.test(g.code)],
  ["other", "Other records", () => true],
];
/** Residual bulk is a disposition decision, not a missing record; it comes from the report's own current material assessment. */
function residualGroup(rows) {
  if (!rows?.length) return "";
  return `<h4 class="pr-diag-h">Residual bulk awaiting a decision</h4><div class="pr-diag-grid"><article class="pr-diag" data-diag-group="RESIDUAL_BULK"><header><h4>Bulk below the smallest active pack</h4><span class="pr-chip">${esc(fmtInt(rows.length))}</span></header><p class="pr-diag-fix"><b>What to do:</b> Decide the disposition of the residual bulk. It is not a stock shortage.</p>${rowsHtml(rows.map((r) => [`${r.product || "Product"} · batch ${r.batch}`, r.stage || ""]))}</article></div>`;
}

/** The panel body. Never a document or share-image fragment. */
export function diagnosticsHtml(model, { loading = false, error = null, idle = false, residual = [] } = {}) {
  if (idle) return `<p class="pr-note">Shows what still needs to be recorded or corrected today, as the system holds it. It is not part of the report, the PDF or the share image.</p><button type="button" class="pr-btn" data-act="diag">Show records to complete</button>`;
  if (loading) return `<div class="pr-skel" aria-busy="true"><i></i><i></i><i></i></div>`;
  if (error) return `<p class="pr-state pr-state-unavail"><b>Unavailable.</b> ${esc(error)}</p>`;
  if (model.state === "withheld") return "";
  if (model.state === "unavailable") return `<p class="pr-state pr-state-unavail"><b>Unavailable.</b> ${esc(model.reason || "The list of records to complete could not be read just now.")}</p>`;
  if (model.state === "none" && !residual.length) return `<p class="pr-state pr-state-ok">Nothing needs completing right now.</p>`;
  const proc = model.groups.filter((g) => g.processing), left = model.groups.filter((g) => !g.processing);
  const taken = new Set();
  const sections = SECTIONS.map(([id, title, match]) => { const gs = left.filter((g) => !taken.has(g) && match(g)); gs.forEach((g) => taken.add(g)); return { id, title, gs }; }).filter((x) => x.gs.length);
  const summary = `<ul class="pr-diag-sum" aria-label="Summary">${left.map((g) => `<li><b>${esc(fmtInt(g.count))}</b><span>${esc(g.title)}</span></li>`).join("")}${residual.length ? `<li><b>${esc(fmtInt(residual.length))}</b><span>Residual bulk awaiting a decision</span></li>` : ""}</ul>`;
  return summary + (proc.length ? `<h4 class="pr-diag-h">Still being updated (no action needed)</h4><div class="pr-diag-grid">${proc.map(groupHtml).join("")}</div>` : "")
    + sections.map((x) => `<h4 class="pr-diag-h">${x.title}</h4><div class="pr-diag-grid">${x.gs.map(groupHtml).join("")}</div>`).join("")
    + residualGroup(residual)
    + `<p class="pr-note">Records as they stand today, not results for the report period; shown on screen only, not part of the report, the PDF or the share image. One batch can appear under more than one heading.</p>`;
}

/** The number of genuine gaps (still-processing groups are not gaps), or null when the list has not been read. */
export const gapCount = (model) => (model && model.state === "ok" ? model.groups.filter((g) => !g.processing).length : model && model.state === "none" ? 0 : null);

/** The compact button at the end of the Materials Inventory card (screen only). */
export function diagnosticsButton(diag, model) {
  if (!diag || (model && model.state === "withheld")) return "";
  const n = gapCount(model);
  return `<div class="pr-diag-open pr-screen-only"><button type="button" class="pr-btn" data-act="diag" aria-haspopup="dialog" id="prDiagBtn">Records to complete${n ? ` <span class="pr-chip">${esc(fmtInt(n))}</span>` : ""}</button></div>`;
}

/** The accessible in-page dialog (a full-screen sheet on narrow devices). Closed by the cross, Escape or the backdrop (the controller wires them). */
export function diagnosticsDialogHtml(model, opts = {}) {
  const body = diagnosticsHtml(model || { state: "unavailable", groups: [] }, { loading: opts.loading, error: opts.error, residual: opts.residual || [] }) + (opts.unassessed || "");
  return `<div class="ps-ov ps-ov-full" data-act="ov-close" data-ov="diag"><section class="ps-dlg ps-dlg-diag" role="dialog" aria-modal="true" aria-labelledby="prDiagTitle" tabindex="-1"><header class="ps-dh"><div><h2 id="prDiagTitle">Records to complete</h2><p>Materials · as the system holds them today</p></div><button type="button" class="pr-btn pr-ic" data-act="ov-close" data-ov-x="1" aria-label="Close" title="Close"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg><span class="pr-bl">Close</span></button></header><div class="ps-db">${body}</div></section></div>`;
}
