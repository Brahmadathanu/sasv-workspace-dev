// Periodic Management Reporting — management report composition (daily, weekly, monthly).
// Builds HTML strings from a document of sections (the complete on-demand report or the restricted preview). One composition feeds three outputs:
// the screen/A4 report, the portrait share cards and the annexures. It displays server figures; it derives none.
import { KINDS, SECTION_LABELS, statusInfo, reasonLabel, scopeLabel, fmtDate, fmtInstant, periodLabel } from "./periodic-reporting-contract.js?v=20261230-pr40";
import { esc } from "./periodic-reporting-charts.js?v=20261230-pr40";
import { briefingHtml, dashboardHtml } from "./periodic-reporting-brief.js?v=20261230-pr40";
import { story } from "./periodic-reporting-story.js?v=20261230-pr40";
import * as M from "./periodic-reporting-model.js?v=20261230-pr40";
import * as E from "./periodic-reporting-evidence.js?v=20261230-pr40";
import { diagnosticsModel, diagnosticsButton } from "./periodic-reporting-diagnostics.js?v=20261230-pr40";
import { readinessHtml } from "./periodic-reporting-readiness.js?v=20261230-pr40";
import { detailHtml } from "./periodic-reporting-detail.js?v=20261230-pr40";











// ---- evidence register ---------------------------------------------------------------------------------------------------------------
export function evidenceTable(doc) {
  const rows = M.evidenceRegister(doc, SECTION_LABELS);
  return `<div class="pr-tablewrap"><table class="pr-tbl pr-tbl-ev"><thead><tr><th>Section</th><th>Status</th><th>Scope</th><th>Period / date</th><th>Source</th><th>Retrieved</th></tr></thead><tbody>${rows.map((r) => `<tr data-act="row"><td data-l="Section">${esc(r.label)}</td><td data-l="Status"><span class="ps-st ps-st-${esc(r.tone)}"><i></i>${esc(statusInfo(r.status).label)}</span></td><td data-l="Scope">${esc(scopeLabel(r.scope))}</td><td data-l="Period / date">${r.from || r.to ? esc(r.from === r.to ? fmtDate(r.to) : `${fmtDate(r.from)} – ${fmtDate(r.to)}`) : "Latest"}</td><td data-l="Source">${esc(r.source || "—")}${r.reason ? `<small>${esc(reasonLabel(r.reason))}</small>` : ""}</td><td data-l="Retrieved">${esc(fmtInstant(r.retrieved))}</td></tr>`).join("")}</tbody></table></div>`;
}



// The on-screen report: the same briefing cards as the share image (at a glance), what needs attention, then each lens's supporting visuals folded
// under one heading, then the source notes. Restricted previews keep the gated areas, under the same header.
// "Records to complete": a compact button at the end of the Materials Inventory card (every diagnostic group concerns materials or their planning records); the list opens in a dialog the controller draws. Screen only.
export function diagnosticsModelOf(ctx) { return ctx?.diag?.state === "done" ? diagnosticsModel(ctx.diag.section) : null; }
// The readiness strip: what the material evidence is doing and what to do; shown only when it is not current. A fresh check (ctx.ready) replaces the report's own reading.
export function readinessStrip(doc, ctx) {
  const ev = E.independentEvidence(doc);
  const own = ev.status === "STALE" ? ev.readiness : null, r = ctx?.ready?.reading || own;
  if (!r) return "";
  const rr = ctx?.ready?.reading && ctx.ready.reading.kind === "READY" && own ? { ...r, kind: "READY_AFTER", headline: "The material evidence is now current.", detail: "", action: "Generate the report again to include it.", tone: "ok", wait: false, attention: false } : r;
  if (rr.kind === "READY") return "";
  return readinessHtml(rr, { checking: !!ctx?.ready?.checking, cooldown: ctx?.ready?.cooldown || 0, supported: ctx?.ready?.supported !== false, canRequest: ctx?.ready?.canRequest === true, esc });
}
export function screenHtml(doc, ctx = {}) {
  const v = story(doc, ctx), btn = diagnosticsButton(ctx.diag, diagnosticsModelOf(ctx)), strip = readinessStrip(doc, ctx);
  const wrap = (cls, inner) => `<article class="pr-doc pr-story ps-screen pr-kind-${esc(doc.kind)} ${cls}" data-report="${esc(doc.report_id || "")}">${strip}${inner}</article>`;
  if (doc.generation_state === "PREVIEW" || !["sales", "production_summary", "pipeline", "finished_goods", "materials", "material_shortages", "finance"].some((k) => M.sec(doc, k))) return wrap("ps-gated", v.areas.join(""));
  const det = {}; for (const id of ["sales", "production", "fg", "materials", "finance"]) if (detailHtml(doc, id)) det[id] = true;
  return wrap("", dashboardHtml(doc, det, btn));
}
// Source notes and data status: a reference view for the report's preparers, after the annexures. It is not part of the report or any export.
export function sourceNotesHtml(doc) {
  const n = M.evidenceRegister(doc, SECTION_LABELS).length;
  return `<div class="ps-src"><section class="ps-card ps-wide-card"><header class="ps-ch"><h2>How to read these figures</h2><span class="ps-asof">For reference. Not part of the report or its exports</span></header><div class="ps-cb"><ul class="ps-notes-l"><li>Sales are observed, mapped billed amounts; comparisons are shown as reported by the source and are not a certified measure.</li><li>Production figures are recorded receipts, filling and transfers. A receipt is not evidence that a batch is complete.</li><li>Collections, payments and realised profitability are not yet included.</li></ul></div></section><details class="ps-drawer ps-narrow"><summary>How to read these figures</summary><p class="ps-note">For reference. Not part of the report or its exports.</p><ul class="ps-notes-l"><li>Sales are observed, mapped billed amounts; comparisons are shown as reported by the source and are not a certified measure.</li><li>Production figures are recorded receipts, filling and transfers. A receipt is not evidence that a batch is complete.</li><li>Collections, payments and realised profitability are not yet included.</li></ul></details><section class="ps-card ps-tbl-card"><header class="ps-ch"><h2>Data status by section</h2><span class="ps-asof">${n} sections</span></header><div class="ps-cb"><div class="ps-tbwrap">${evidenceTable(doc)}</div></div></section></div>`;
}

export function infographicCard(doc, ctx = {}) {
  const k = KINDS[doc.kind];
  return { id: "infographic", title: `${k.title} infographic`, html: briefingHtml(doc, { exportedAt: ctx.exportedAt || null }) };
}

// The PDF dossier: the executive briefing first, then narrative analytical sections, then the annexures.
// The complete detail follows in the annexures.
export function dossierHtml(doc, ctx = {}) {
  if (doc.kind === "wip") return screenHtml(doc, ctx);
  const v = story(doc, ctx, { narrate: true });
  const k = KINDS[doc.kind];
  return `<article class="pr-doc pd-doc pr-kind-${esc(doc.kind)}" data-report="${esc(doc.report_id || "")}"><div class="pd-block">${briefingHtml(doc, { cls: "pd-brief", footer: false })}</div><div class="pd-break"></div><header class="pd-h pd-block"><h1>${esc(k.title)}: analysis</h1><p>${esc(periodLabel(doc.kind, doc.to))}. Each section sets out what the figures show for the period, with the supporting charts and comparisons. Complete detail and reconciliations are in the annexures.</p></header>${v.areas.join("")}</article>`;
}
