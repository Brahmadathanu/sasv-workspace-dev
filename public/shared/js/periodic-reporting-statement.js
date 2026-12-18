// Periodic Reporting — Manufacturing Inventory Statement (the fourth report).
// Two separate things, never mixed:
//   OFFICIAL  sections.wip.data, contract BANK_MANUFACTURING_CLOSE_V1: a Finance-approved month-end close, issued by the server only when qualified.
//             It is the only source of a bank total and the only thing that may be exported.
//   TRIAL     ei_periodic_manufacturing_trial_v1, contract MANUFACTURING_CURRENT_POSITION_TRIAL_V1: the CURRENT observation, not a closing position.
//             bank_issue_allowed is false and bank_total is null. It is shown on screen as internal evidence; it has no total, no export, no PDF.
// This module formats and lays out. It performs no rate lookup, no conversion, no summation and no rounding other than exact decimal display of the
// server's own tokens. Every figure is an exact decimal token; null is unknown and is never shown as zero.
import { tokenOf, fmtToken, fmtDate, fmtInstant, periodLabel } from "./periodic-reporting-contract.js?v=20261218-pr13";
import { esc } from "./periodic-reporting-charts.js?v=20261218-pr13";
import { PdfDoc } from "./periodic-reporting-pdf.js?v=20261218-pr13";

export const BANK_CONTRACT = "BANK_MANUFACTURING_CLOSE_V1";
export const TRIAL_CONTRACT = "MANUFACTURING_CURRENT_POSITION_TRIAL_V1";
export const STAGES = Object.freeze([["WIP", "Work in process"], ["FG_BULK", "Finished bulk"], ["BOTTLED", "Bottled stock"]]);
export const STAGE_TOKENS = Object.freeze(STAGES.map((s) => s[0]));
export const stageLabel = (t) => (STAGES.find((s) => s[0] === t) || [, String(t || "Unknown stage").replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase())])[1];
export const SUBSTAGE_LABEL = Object.freeze({ RM_COMPLETE: "Raw material complete", RM_PENDING: "Raw material pending", BULK: "Bulk", PACKED: "Packed" });
export const DEFAULT_STAGES = Object.freeze([...STAGE_TOKENS]);

/** The seven non-empty combinations in canonical order (the server's own order is WIP, FG_BULK, BOTTLED). */
export function stageCombinations() {
  const out = [];
  for (let m = 1; m < 8; m++) out.push(STAGE_TOKENS.filter((_, i) => m & (1 << i)));
  return out;
}
/** A selection in canonical order, or null when it is empty, contains an unknown token or repeats one. Callers never send anything else. */
export function normalizeStages(list) {
  if (!Array.isArray(list) || !list.length) return null;
  if (list.some((x) => !STAGE_TOKENS.includes(x)) || new Set(list).size !== list.length) return null;
  return STAGE_TOKENS.filter((t) => list.includes(t));
}
export const scopeText = (selected) => {
  const s = normalizeStages(selected); if (!s) return "No stage selected";
  const out = STAGE_TOKENS.filter((t) => !s.includes(t));
  return `${s.map(stageLabel).join(", ")}${out.length ? ` only · excluded: ${out.map(stageLabel).join(", ")}` : " · complete manufacturing inventory"}`;
};

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
const tok = (v) => (v === null || v === undefined || v === "" ? null : tokenOf(v));
const isTok = (v) => { const t = tok(v); return t !== null && /^-?\d+(\.\d+)?$/.test(t); };
const money = (v) => (isTok(v) ? fmtToken(tok(v), 2) : "—");
const qty = (v) => (isTok(v) ? fmtToken(tok(v), 3) : "—");
const text = (v) => (v === null || v === undefined || v === "" ? "—" : String(v));

// ---- the official statement ----------------------------------------------------------------------------------------------------------------
/** { state: "OK" | "NOT_AVAILABLE" | "INVALID", why, data, selected, excluded }. OK only for a qualified, bank-issuable, internally consistent close for exactly the requested stages. */
export function officialStatement(doc, requested) {
  const want = normalizeStages(requested);
  const s = doc?.sections?.wip, d = obj(s?.data);
  if (!d) return { state: "NOT_AVAILABLE", why: "The server returned no manufacturing statement for this month." };
  if (d.contract !== BANK_CONTRACT) return { state: "INVALID", why: "The server did not return the bank manufacturing close contract." };
  if (d.qualified !== true || d.bank_issue_allowed !== true) return { state: "NOT_AVAILABLE", why: "The server has not qualified this close for bank issue." };
  const sel = normalizeStages(d.selected_stages), exc = normalizeStages(d.excluded_stages) || (Array.isArray(d.excluded_stages) && d.excluded_stages.length === 0 ? [] : null);
  if (!sel || !want || sel.join() !== want.join()) return { state: "INVALID", why: "The statement does not cover the stages that were requested." };
  if (exc === null || exc.join() !== STAGE_TOKENS.filter((t) => !sel.includes(t)).join()) return { state: "INVALID", why: "The excluded stages do not match the selection." };
  const rows = Array.isArray(d.rows) ? d.rows.filter(obj) : null;
  if (!rows || rows.length !== d.rows.length) return { state: "INVALID", why: "The statement rows were not supplied." };
  const totals = obj(d.stage_totals);
  if (!totals || Object.keys(totals).sort().join() !== sel.slice().sort().join() || !Object.values(totals).every(isTok) || !isTok(d.bank_total_exact) || !isTok(d.bank_total)) return { state: "INVALID", why: "The stage totals or the bank total were not supplied exactly." };
  if (rows.some((r) => !sel.includes(r.stage) || !isTok(r.value_exact) || !isTok(r.quantity))) return { state: "INVALID", why: "A statement row is outside the selection or has no exact quantity or value." };
  for (const k of ["period_end", "cutoff", "source_revision", "rate_run_id", "finance_approval_reference", "approved_at", "evidence_digest"]) if (d[k] === null || d[k] === undefined || d[k] === "") return { state: "INVALID", why: "The approval evidence of the close is incomplete." };
  return { state: "OK", data: d, selected: sel, excluded: exc, rows, totals };
}
/** Rows grouped stage, then product, in the server's order. */
export function groupRows(rows, selected) {
  const out = [];
  for (const st of selected) {
    const mine = rows.filter((r) => r.stage === st), products = [];
    for (const r of mine) {
      const key = `${r.product_id ?? ""}|${r.product_name ?? ""}`;
      let g = products.find((x) => x.key === key); if (!g) products.push(g = { key, name: r.product_name || (r.product_id != null ? `Product ${r.product_id}` : "Product not identified"), rows: [] });
      g.rows.push(r);
    }
    out.push({ stage: st, label: stageLabel(st), products, count: mine.length });
  }
  return out;
}
const detailOf = (r) => [r.sku_name ? `SKU ${r.sku_name}` : null, r.batch_number ? `Batch ${r.batch_number}` : null, r.substage ? SUBSTAGE_LABEL[r.substage] || String(r.substage).replace(/_/g, " ").toLowerCase() : null].filter(Boolean).join(" · ");
export const ROUNDING_NOTE = "Quantities are shown to 3 decimals and rates and values to 2, rounded from the exact figures of the approved close. Stage totals are the exact subtotals and the bank total is the server's rounded total; the sum of the rounded lines can differ by rounding. No rate, conversion or adjustment is applied on this device.";

export function officialHtml(doc, requested) {
  const st = officialStatement(doc, requested);
  if (st.state !== "OK") return unavailableHtml(st);
  const d = st.data, groups = groupRows(st.rows, st.selected);
  const meta = [["Period", periodLabel("wip", d.period_end)], ["Closing position", fmtDate(d.period_end)], ["Cutoff", fmtInstant(d.cutoff)], ["Source revision", text(d.source_revision)], ["Rate run", text(d.rate_run_id)], ["Finance approval", text(d.finance_approval_reference)], ["Approved by", text(d.finance_approver_reference)], ["Approved at", fmtInstant(d.approved_at)], ["Evidence digest", text(d.evidence_digest)]];
  const head = `<header class="pw-head"><div class="pw-org">SASV · Production</div><h1>Manufacturing Inventory Statement</h1><p class="pw-asat">Month of <b>${esc(periodLabel("wip", d.period_end))}</b> · closing position at <b>${esc(fmtDate(d.period_end))}</b></p><p class="pw-scope"><b>Scope:</b> ${esc(scopeText(st.selected))}</p><dl class="pw-meta">${meta.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl></header>`;
  const tables = groups.map((g) => `<section class="pw-stage"><h2>${esc(g.label)} <small>${g.count} line${g.count === 1 ? "" : "s"} · stage total ₹ ${esc(money(st.totals[g.stage]))}</small></h2><div class="pw-tablewrap"><table class="pw-tbl pw-stmt"><thead><tr><th class="pw-item">Product and detail</th><th class="pw-uom">UOM</th><th class="n">Quantity</th><th class="n">Rate</th><th>Basis</th><th class="n">Pending RM value</th><th class="n">Value</th></tr></thead><tbody>${g.products.map((p) => `<tr class="pw-prod"><th colspan="7" scope="colgroup">${esc(p.name)}</th></tr>${p.rows.map((r) => `<tr><td class="pw-item">${esc(detailOf(r) || "—")}</td><td class="pw-uom">${esc(text(r.uom))}</td><td class="n">${esc(qty(r.quantity))}</td><td class="n">${esc(money(r.rate))}</td><td>${esc(text(r.rate_basis).replace(/_/g, " ").toLowerCase())}</td><td class="n">${esc(money(r.pending_rm_value))}</td><td class="n">${esc(money(r.value_exact))}</td></tr>`).join("")}`).join("")}</tbody></table></div></section>`).join("");
  const totals = `<section class="pw-totals"><h2>Totals</h2><table class="pw-tbl"><tbody>${st.selected.map((t) => `<tr><td>${esc(stageLabel(t))}: exact subtotal</td><td class="n">₹ ${esc(fmtToken(tok(st.totals[t]), 2))}</td></tr>`).join("")}<tr class="pw-total"><td>Bank total (rounded by the server)</td><td class="n">₹ ${esc(money(d.bank_total))}</td></tr><tr><td>Exact total before rounding</td><td class="n">${esc(tok(d.bank_total_exact))}</td></tr></tbody></table></section>`;
  return `<article class="pw-doc" data-report="${esc(doc.report_id || "")}">${head}${tables}${totals}<footer class="pw-foot"><p>${esc(ROUNDING_NOTE)}</p></footer></article>`;
}
export function unavailableHtml(st, { denied = false } = {}) {
  const why = denied ? "Your permissions do not include the manufacturing statement." : st?.why || "The statement is not available.";
  return `<section class="pw-gate" role="status"><div class="pw-gate-ic" aria-hidden="true">⛔</div><div><h2>${denied ? "Not permitted" : "The Manufacturing Inventory Statement cannot be issued yet"}</h2><p><b>${esc(why)}</b></p><p>The server issues the bank statement only for a month with a Finance-approved, reconciled close. Nothing is estimated on this device.</p></div></section>`;
}
/** The message for a refusal of the official call: 55000 = no approved close, 42501 = no permission. */
export function refusalMessage(code) {
  if (code === "55000") return "Finance-approved month-end inventory not yet available.";
  if (code === "42501") return "You do not have permission for the manufacturing statement.";
  return null;
}

// ---- the official PDF (landscape A4, vector text, repeating header, page numbers). Only a qualified close can produce one. ---------------------
export function officialPdf(doc, requested) {
  const st = officialStatement(doc, requested);
  if (st.state !== "OK") throw new Error("The statement is not qualified by the server; no PDF is produced.");
  const d = st.data, groups = groupRows(st.rows, st.selected);
  const pdf = new PdfDoc({ title: `SASV Manufacturing Inventory Statement ${d.period_end}`, subject: `Manufacturing inventory ${d.period_end}` });
  const PW = 841.89, PH = 595.28, M = 28, ink = "#14263b", rowH = 13.4;
  const colW = [250, 36, 74, 62, 90, 80, 90], sc = (PW - 2 * M) / colW.reduce((a, b) => a + b, 0), cw = colW.map((x) => x * sc);
  const x0 = (i) => M + cw.slice(0, i).reduce((a, b) => a + b, 0);
  // lay out lines first so the page count is known
  const lines = [];
  lines.push({ t: "scope" });
  for (const g of groups) {
    lines.push({ t: "stage", g });
    for (const p of g.products) { lines.push({ t: "prod", p }); for (const r of p.rows) lines.push({ t: "row", r }); }
    lines.push({ t: "stagetotal", g });
  }
  lines.push({ t: "total" });
  const top = 110, usable = PH - top - 40, perPage = Math.floor(usable / rowH);
  const pages = []; for (let i = 0; i < lines.length; i += perPage) pages.push(lines.slice(i, i + perPage));
  const total = Math.max(1, pages.length);
  const header = (pg, n) => {
    pg.text(M, 32, "SASV · Production", { size: 8, bold: true, color: "#1d5c4d" });
    pg.text(M, 50, "Manufacturing Inventory Statement", { size: 15, bold: true, color: ink });
    pg.text(M, 63, `Month of ${periodLabel("wip", d.period_end)} · closing position ${fmtDate(d.period_end)} · cutoff ${fmtInstant(d.cutoff)} · values in INR`, { size: 7.5, color: "#55606e" });
    pg.text(M, 74, `Scope: ${scopeText(st.selected)}`, { size: 7.5, bold: true, color: ink, maxW: PW - 2 * M });
    pg.text(M, 85, `Source revision ${text(d.source_revision)} · rate run ${text(d.rate_run_id)} · Finance approval ${text(d.finance_approval_reference)} (${text(d.finance_approver_reference)}) at ${fmtInstant(d.approved_at)} · digest ${text(d.evidence_digest)}`, { size: 6.2, color: "#55606e", maxW: PW - 2 * M });
    pg.rect(M, 94, PW - 2 * M, 14, { fill: ink });
    ["Product and detail", "UOM", "Quantity", "Rate", "Basis", "Pending RM", "Value"].forEach((h, i) => pg.text(i < 2 || i === 4 ? x0(i) + 3 : x0(i) + cw[i] - 3, 104, h, { size: 7.2, bold: true, color: "#ffffff", align: i < 2 || i === 4 ? "left" : "right" }));
    pg.line(M, PH - 30, PW - M, PH - 30, { color: "#b9b2a3", lw: 0.4 });
    pg.text(M, PH - 19, `Qualified bank statement · generated ${fmtInstant(new Date().toISOString())}`, { size: 7, color: "#55606e" });
    pg.text(PW - M, PH - 19, `Page ${n} of ${total}`, { size: 7.5, bold: true, align: "right", color: ink });
  };
  (pages.length ? pages : [[]]).forEach((slice, pi) => {
    const pg = pdf.addPage(PW, PH); header(pg, pi + 1);
    slice.forEach((ln, i) => {
      const y = top + i * rowH, ty = y + 9.4;
      if (ln.t === "stage") { pg.rect(M, y, PW - 2 * M, rowH, { fill: "#e6f0ec" }); pg.text(M + 3, ty, `${ln.g.label} · ${ln.g.count} line${ln.g.count === 1 ? "" : "s"}`, { size: 8, bold: true }); }
      else if (ln.t === "prod") pg.text(M + 6, ty, ln.p.name, { size: 7.6, bold: true, maxW: PW - 2 * M - 12 });
      else if (ln.t === "row") { const r = ln.r; if (i % 2) pg.rect(M, y, PW - 2 * M, rowH, { fill: "#f6f3ec" });
        pg.text(x0(0) + 12, ty, detailOf(r) || "—", { size: 7, maxW: cw[0] - 15 }); pg.text(x0(1) + 3, ty, text(r.uom), { size: 7 });
        pg.text(x0(2) + cw[2] - 3, ty, qty(r.quantity), { size: 7, align: "right" }); pg.text(x0(3) + cw[3] - 3, ty, money(r.rate), { size: 7, align: "right" });
        pg.text(x0(4) + 3, ty, text(r.rate_basis).replace(/_/g, " ").toLowerCase(), { size: 6.6, maxW: cw[4] - 6 }); pg.text(x0(5) + cw[5] - 3, ty, money(r.pending_rm_value), { size: 7, align: "right" });
        pg.text(x0(6) + cw[6] - 3, ty, money(r.value_exact), { size: 7, align: "right" }); }
      else if (ln.t === "stagetotal") { pg.line(M, y, PW - M, y, { color: ink, lw: 0.5 }); pg.text(M + 3, ty, `${ln.g.label}: exact subtotal`, { size: 7.6, bold: true }); pg.text(x0(6) + cw[6] - 3, ty, money(st.totals[ln.g.stage]), { size: 7.8, bold: true, align: "right" }); }
      else if (ln.t === "total") { pg.rect(M, y, PW - 2 * M, rowH + 3, { fill: "#14263b" }); pg.text(M + 3, ty + 1.5, "Bank total (rounded by the server)", { size: 8.4, bold: true, color: "#ffffff" }); pg.text(x0(6) + cw[6] - 3, ty + 1.5, money(d.bank_total), { size: 8.6, bold: true, color: "#ffffff", align: "right" }); pg.text(x0(5) + cw[5] - 3, ty + 1.5, `exact ${tok(d.bank_total_exact)}`, { size: 6.2, color: "#cfd8e3", align: "right" }); }
    });
    if (pi === (pages.length || 1) - 1) pg.text(M, Math.min(PH - 38, top + slice.length * rowH + 22), ROUNDING_NOTE, { size: 6.4, color: "#55606e", maxW: PW - 2 * M });
  });
  return pdf.toBytes();
}

// ---- the current-position trial (screen only) ------------------------------------------------------------------------------------------------
/** { state: "OK" | "INVALID", why, data }. A trial that claims a bank total or issue right is refused outright, never displayed. */
export function trialStatement(res, requested) {
  const d = obj(res);
  if (!d) return { state: "INVALID", why: "The server returned no trial." };
  if (d.contract !== TRIAL_CONTRACT) return { state: "INVALID", why: "The server did not return the current-position trial contract." };
  if (d.bank_issue_allowed !== false || (d.bank_total !== null && d.bank_total !== undefined) || d.scope !== "CURRENT_OBSERVATION_NOT_CLOSING_POSITION") return { state: "INVALID", why: "The trial carried a bank total or an issue right it must not have, so it is not shown." };
  const want = normalizeStages(requested);
  const rows = Array.isArray(d.rows) ? d.rows.filter(obj) : [];
  if (want && rows.some((r) => !want.includes(r.stage))) return { state: "INVALID", why: "The trial contained a stage that was not requested." };
  return { state: "OK", data: d, rows, summary: Array.isArray(d.summary) ? d.summary.filter(obj) : [], selected: want };
}
const cnt = (v) => (v === null || v === undefined ? "—" : String(tokenOf(v)));
const evid = (v) => (v === null || v === undefined || v === "" ? "—" : String(v).replace(/_/g, " ").toLowerCase());
export function trialHtml(res, requested) {
  const t = trialStatement(res, requested);
  if (t.state !== "OK") return `<section class="pw-gate" role="alert"><div class="pw-gate-ic" aria-hidden="true">⛔</div><div><h2>The trial cannot be shown</h2><p><b>${esc(t.why)}</b></p></div></section>`;
  const d = t.data, run = obj(d.run) || {}, sel = t.selected || STAGE_TOKENS;
  const banner = `<p class="pw-banner" role="alert">INTERNAL CURRENT-POSITION TRIAL — a current observation, not a closing position. It carries no bank total and cannot be issued, saved or exported.</p>`;
  const head = `<header class="pw-head"><div class="pw-org">SASV · Production</div><h1>Manufacturing inventory: current-position trial</h1><p class="pw-asat">Observed <b>${esc(d.observed_at ? fmtInstant(d.observed_at) : d.observed_date ? fmtDate(d.observed_date) : "at an unstated time")}</b>, whatever month is selected above.</p><p class="pw-scope"><b>Scope:</b> ${esc(scopeText(sel))}</p><dl class="pw-meta"><div><dt>Rate run</dt><dd>${esc(text(d.rate_run_id))}</dd></div><div><dt>Rate run valuation date</dt><dd>${esc(run.valuation_date ? fmtDate(run.valuation_date) : "—")}</dd></div><div><dt>Rate run status</dt><dd>${esc(evid(run.overall_status))}</dd></div><div><dt>Approved run</dt><dd>${esc(text(run.approved_run_id))}${run.designation_matches === false ? " (this run is not the approved one)" : ""}</dd></div><div><dt>Bank total</dt><dd>None: a trial has no bank total</dd></div></dl></header>`;
  const sum = t.summary.length ? `<section><h2>Readiness by stage</h2><div class="pw-tablewrap"><table class="pw-tbl"><thead><tr><th>Stage</th><th class="n">Components</th><th class="n">Exact batch identity</th><th class="n">Draft reference rate</th><th class="n">Current ledger match</th><th class="n">Residual allocation needed</th><th class="n">Full-batch reference only</th></tr></thead><tbody>${t.summary.map((s) => `<tr><td>${esc(stageLabel(s.stage))}</td><td class="n">${esc(cnt(s.component_rows))}</td><td class="n">${esc(cnt(s.exact_identity_rows))}</td><td class="n">${esc(cnt(s.reference_rate_rows))}</td><td class="n">${esc(cnt(s.current_ledger_matched_rows))}</td><td class="n">${esc(cnt(s.residual_allocation_rows))}</td><td class="n">${esc(cnt(s.full_batch_reference_rows))}</td></tr>`).join("")}</tbody></table></div><p class="pr-fine">A draft reference rate is not a qualified rate. Counts are the server's; none is added into a value here.</p></section>` : `<p class="pr-note">The server returned no stage summary.</p>`;
  const rows = t.rows.length ? `<section><h2>Current observation by component (${esc(String(t.rows.length))})</h2><div class="pw-tablewrap"><table class="pw-tbl"><thead><tr><th>Stage</th><th class="pw-item">Product and batch</th><th>Quantity evidence</th><th class="n">Observed remaining</th><th class="n">Full-batch reference</th><th>UOM</th><th class="n">Draft reference rate</th></tr></thead><tbody>${t.rows.map((r) => `<tr><td>${esc(stageLabel(r.stage))}</td><td class="pw-item">${esc(`${r.product_name || (r.product_id != null ? `Product ${r.product_id}` : "—")}${r.batch_number ? ` · ${r.batch_number}` : ""}${r.sku_id ? ` · SKU ${r.sku_id}` : ""}`)}</td><td>${esc(evid(r.quantity_evidence))}</td><td class="n">${esc(qty(r.observed_remaining_qty))}</td><td class="n">${esc(qty(r.full_batch_reference_qty))}</td><td>${esc(text(r.quantity_uom || r.uom))}</td><td class="n">${esc(money(r.draft_reference_rate))}</td></tr>`).join("")}</tbody></table></div><p class="pr-fine">Observed remaining quantity and full-batch reference quantity mean different things; a dash is unknown, not zero.</p></section>` : `<p class="pr-note">No component rows were returned for the selected stages. That is a current observation of nothing to list, not a valuation of zero.</p>`;
  const ex = Array.isArray(d.transfer_exceptions) ? d.transfer_exceptions.filter(obj) : [], neg = Array.isArray(d.negative_packed_evidence) ? d.negative_packed_evidence.filter(obj) : [];
  const exc = `<section><h2>Exceptions to resolve</h2><ul class="pw-exc"><li>Negative bulk keys: ${esc(cnt(d.negative_bulk_keys))}</li><li>Negative packed SKU-batch keys: ${esc(cnt(d.negative_packed_sku_batch_keys))}${neg.length ? ` (${neg.map((n) => esc(`${n.product_id ?? "?"}/${n.batch_number ?? "?"}/SKU ${n.sku_id ?? "?"}: ${tok(n.signed_packs) ?? "—"}`)).join("; ")})` : ""}</li><li>Positive bulk outside the active pipeline: ${esc(cnt(d.positive_bulk_keys_outside_pipeline))}</li><li>Finished-goods transfer exceptions this month: ${esc(String(ex.length))}${ex.length ? ` (${ex.map((e) => esc(`${e.transfer_date ? fmtDate(e.transfer_date) : "?"} · ${e.batch_number ?? "?"} · ${evid(e.recon_status)}`)).join("; ")})` : ""}</li></ul></section>`;
  return `<article class="pw-doc pw-diag" data-trial="1">${head}${banner}${sum}${rows}${exc}</article>`;
}
