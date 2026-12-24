/**
 * Product workspace renderers for the server readiness projection: status header, stage matrix, all outstanding
 * requirements, documents lane, and per-product history. Pure string builders (no network, no state) so they are
 * unit-testable and reusable by both the workspace tabs and the quick-status dialog.
 *
 * Authority: every status here is read from the server projection. Preparation readiness is never presented as
 * permission to execute; execution_authorized and the trusted preflight are shown separately.
 */
import { esc, badge, pill } from "./eaushadhi-programme-dom.js";
import {
  actorCanAct,
  describeBlocker,
  describeDocumentState,
  describeHistoryState,
  describeNextAction,
  describeOverallStatus,
  WORKSPACE_TAB_LABEL,
  formatIst,
  humanizeCode,
  rolesSummary,
  stageList,
  supportDocumentView,
} from "./eaushadhi-programme-model.js";

const AREA_ORDER = ["IDENTITY", "EXECUTION", "MISSING_DATA", "STALE", "PENDING_VERIFICATION", "PENDING_APPROVAL", "IN_FLIGHT"];

export function allBlockers(item) {
  // Product-level blockers already contain the union of attachment + stage blockers; nothing is hidden or deduplicated away.
  return (item?.blockers || []).map(describeBlocker);
}

export function blockersByArea(item) {
  const groups = new Map();
  for (const b of allBlockers(item)) {
    const key = b.category || "OTHER";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(b);
  }
  const keys = [...groups.keys()].sort((a, z) => {
    const ia = AREA_ORDER.indexOf(a);
    const iz = AREA_ORDER.indexOf(z);
    return (ia < 0 ? 99 : ia) - (iz < 0 ? 99 : iz);
  });
  return keys.map((k) => ({ category: k, label: groups.get(k)[0].categoryLabel, tone: groups.get(k)[0].tone, items: groups.get(k) }));
}

export function blockersHtml(item, { empty = "Nothing is outstanding for this product." } = {}) {
  const groups = blockersByArea(item);
  if (!groups.length) return `<p class="eap-muted">${esc(empty)}</p>`;
  return groups
    .map(
      (g) => `<section class="eap-blocker-group" aria-label="${esc(g.label)}">
        <h4 class="eap-blocker-head">${badge(g.label, g.tone)}<span class="eap-muted">${g.items.length} ${g.items.length === 1 ? "requirement" : "requirements"}</span></h4>
        <ul class="eap-blocker-list">${g.items
          .map((b) => `<li><span class="eap-blocker-name">${esc(b.label)}</span><span class="eap-blocker-action">${esc(b.action)}</span>${b.tab && WORKSPACE_TAB_LABEL[b.tab] ? `<button type="button" class="eap-link eap-blocker-go" data-eap-open-tab="${esc(b.tab)}">Go to ${esc(WORKSPACE_TAB_LABEL[b.tab])}</button>` : ""}<code class="eap-code" title="Technical code">${esc(b.category)}:${esc(b.code)}</code></li>`)
          .join("")}</ul>
      </section>`,
    )
    .join("");
}

export function actorLine(actionInfo, roles, { portalAvailable }) {
  const verdict = actorCanAct(actionInfo.needs, roles, { portalAvailable });
  if (actionInfo.needs == null) return "";
  const who = { edit: "an editor", approve: "an approver who did not save these sections", portal: "an editor using the SASV desktop app" }[actionInfo.needs] || "a colleague";
  const you = verdict.allowed === true ? "You can do this." : verdict.allowed === false ? "You cannot do this." : "Your role could not be checked.";
  return `<p class="eap-who"><strong>Who can act:</strong> ${esc(who)}. <span>${esc(you)}${verdict.reason ? ` ${esc(verdict.reason)}` : ""}</span></p>`;
}

const TAB_NAME = { details: "Product Details", composition: "Composition", qc: "QC Register", documents: "Documents", evidence: "Documents", readiness: "Readiness", history: "History" };

export function statusSummaryHtml(item, { roles = null, portalAvailable = false } = {}) {
  const next = describeNextAction(item.next_required_action, item);
  const goName = TAB_NAME[next.tab];
  const verdict = next.needs == null ? null : actorCanAct(next.needs, roles, { portalAvailable });
  const note = verdict && verdict.allowed !== true ? `${verdict.allowed === false ? "You cannot do this" : "Your role could not be checked"}${verdict.reason ? `: ${verdict.reason}` : ""}` : "";
  const action = goName ? `<button type="button" class="eap-btn eap-btn--primary" data-eap-open-tab="${esc(next.tab)}">Open ${esc(goName)}</button>` : "";
  return `<section class="eap-group eap-status-card" data-testid="server-status" aria-labelledby="eapNextT">
    <header class="eap-group-head"><h3 class="eap-group-title" id="eapNextT">Next step</h3></header>
    <div class="eap-next-row">
      <p class="eap-next-label"${next.detail ? ` title="${esc(next.detail)}"` : ""}>${esc(next.label)}</p>
      ${note ? `<span class="eap-next-note">${esc(note)}</span>` : ""}
      ${action ? `<span class="eap-next-actions">${action}</span>` : ""}
    </div>
  </section>`;
}

/** The product-level line under the title: ID and identity (only when it needs attention). */
export function productStripValues(item) {
  const id = item?.licence_identity || {};
  return {
    id: item ? String(item.product_id) : "",
    identity: item && id.identity_ok !== true ? (id.identity_ok === false ? "Identity needs resolving" : "Identity not available") : "",
    identityTone: id.identity_ok === false ? "danger" : "neutral",
  };
}

/**
 * Kanban board for the Overview: one lane per portal stage plus Documents. Each lane lists that stage's pipeline steps
 * (preparation, validation, approval, portal, portal entry) and the requirements still outstanding against it, so a
 * product reads left to right as "where it stands" and "what blocks it". Requirements that belong to no lane
 * (readiness, identity) get their own lane, shown only when there are any.
 */
const LANE_OF_TAB = { details: "details", composition: "composition", qc: "qc", documents: "documents", evidence: "documents" };

/** Square tick / cross boxes (inline SVG, drawn in currentColor so tone comes from CSS). */
function boxIcon(kind) {
  const mark = kind === "ok" ? '<path d="M4.5 8.3l2.3 2.3 4.7-5"/>' : '<path d="M5.2 5.2l5.6 5.6M10.8 5.2l-5.6 5.6"/>';
  return `<svg class="eap-box eap-box--${kind}" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><rect x=".75" y=".75" width="14.5" height="14.5" rx="3.5"/>${mark}</svg>`;
}

/** Small round "i" button. The details live behind it (opened by the page), not in the row text. */
function infoButton(label, info) {
  if (!info) return "";
  return `<button type="button" class="eap-info-btn" aria-label="${esc(`Details: ${label}`)}" aria-expanded="false" data-eap-info data-info-title="${esc(label)}" data-info-action="${esc(info.action || "")}" data-info-area="${esc(info.area || "")}" data-info-code="${esc(info.code || "")}"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 7.2v3.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" fill="none"/><circle cx="8" cy="5" r=".9" fill="currentColor"/></svg></button>`;
}

/** A checklist row: a ticked box when the item is in place, a crossed box when it is outstanding. Just the name; details sit behind the info button. */
function itemRow({ kind, label, sub = "", state = "", info = null, hidden = "", compact = false }) {
  return `<li class="eap-chk${compact ? " eap-chk--c" : ""}" data-state="${kind}">${boxIcon(kind)}${hidden ? `<span class="eap-visually-hidden">${esc(hidden)}</span>` : ""}<span class="eap-chk-main">${esc(label)}${sub ? `<span class="eap-rowitem-sub">${esc(sub)}</span>` : ""}</span>${state ? `<span class="eap-chk-state">${esc(state)}</span>` : ""}${infoButton(label, info)}</li>`;
}

function requirementRow(b) {
  return itemRow({ kind: b.tone === "danger" ? "bad" : "warn", label: b.label, info: { action: b.action, area: b.categoryLabel, code: b.code }, hidden: "Outstanding: " });
}

/** What each stage needs, in plain short names, and the server requirement codes that mean it is not in place yet. */
const STAGE_ITEMS = {
  details: [
    ["Pharmacological action", ["ACTIONS_MISSING", "PHARMACOLOGICAL_ACTION_MISSING"]],
    ["Diseases and conditions", ["DISEASES_CONDITIONS_MISSING"]],
    ["Dosage form", ["DOSAGE_FORM_MISSING"]],
    ["Medicine class", ["MEDICINE_CLASS_MISSING"]],
    ["Sub type", ["SUBTYPE_MISSING"]],
    ["Classification", ["CLASSIFICATION_REVIEW_INCOMPLETE"]],
    ["Controlled declaration", ["CONTROLLED_DECLARATION_UNVERIFIED"]],
    ["Details review", ["DETAILS_REVIEW_INCOMPLETE"]],
  ],
  composition: [
    ["Source", ["SOURCE_RESOLUTION_MISSING", "COMPOSITION_SOURCE_MISSING"]],
    ["Formulation", ["APPROVED_FORMULATION_MISSING"]],
    ["Title", ["COMPOSITION_TITLE_MISSING"]],
    ["Lines", ["COMPOSITION_LINES_NOT_SEEDED", "COMPOSITION_REVIEW_NOT_SEEDED", "COMPOSITION_LINE_OPTIONS_INCOMPLETE"]],
    ["Terminology", ["TERMINOLOGY_MAPPING_MISSING", "TERMINOLOGY_MAPPING_CANDIDATE_ONLY"]],
  ],
  qc: [
    ["QC preparation", ["QC_PREPARATION_MISSING"]],
    ["QC fields", ["QC_FIELDS_INCOMPLETE"]],
    ["Dates", ["QC_DATES_INVALID_OR_MISSING", "QC_DATE_BASIS_MISSING_OR_NOT_ALLOWED"]],
    ["Laboratory evidence", ["QC_OUT_LAB_EVIDENCE_MISSING"]],
    ["Test report", ["QC_REPORT_EVIDENCE_NOT_BOUND"]],
    ["QC readiness", ["QC_READINESS_NOT_MET"]],
  ],
};

/**
 * Compact tick list for a stage. A box is ticked only when the server reports no requirement against that item AND the stage
 * data is prepared; until then it stays crossed, because "nothing reported" is not "filled in". Requirements that match no
 * item (awaiting verification, stale approval and so on) are listed after them by name, so nothing the server reports is hidden.
 */
function itemRowsFor(defs, reqs, { compact = true } = {}) {
  const used = new Set();
  const rows = defs.map(([label, codes, ok]) => {
    const hit = reqs.filter((b) => codes.includes(b.code));
    hit.forEach((b) => used.add(b));
    const kind = hit.length ? (hit.some((b) => b.tone === "danger") ? "bad" : "warn") : ok ? "ok" : "warn";
    const info = hit.length
      ? { action: hit.map((b) => `${b.label}. ${b.action}`).join(" "), area: hit[0].categoryLabel, code: hit.map((b) => b.code).join(", ") }
      : kind === "warn" ? { action: "Nothing is reported against this item, but this stage has not been marked prepared yet, so it is not counted as in place.", area: "Not confirmed", code: "" } : null;
    return itemRow({ kind, label, info, hidden: kind === "ok" ? "In place: " : "Outstanding: ", compact });
  });
  const rest = reqs.filter((b) => !used.has(b)).map((b) => itemRow({ kind: b.tone === "danger" ? "bad" : "warn", label: b.label, info: { action: b.action, area: b.categoryLabel, code: b.code }, hidden: "Outstanding: ", compact }));
  return [...rows, ...rest];
}

function stageItemRows(tab, prepared, reqs) {
  return itemRowsFor((STAGE_ITEMS[tab] || []).map(([label, codes]) => [label, codes, prepared]), reqs);
}

/** Narrow pipeline: one segment per step, in the order the work happens. */
function stepsHtml(s, entryRule = "") {
  const entryOk = s.dataReady && s.authorized;
  const kind = (info, done) => (done ? "done" : info.tone === "danger" ? "bad" : info.tone === "warning" ? "warn" : "todo");
  const steps = [
    ["Prepare", "Preparation", kind(s.preparation, s.preparation.tone === "success"), `${s.preparation.label} (${s.counts.complete ?? 0}/${s.counts.required ?? 0} items)`],
    ["Validate", "Validation", kind(s.validation, s.validation.tone === "success"), s.validation.label],
    ["Approve", "Approval", kind(s.approval, s.approval.tone === "success"), s.approval.label],
    ["Enter", "Portal entry", kind({ tone: s.dataReady && !s.authorized ? "warning" : "neutral" }, entryOk), `${s.dataReady ? "Data ready" : "Not ready"}, ${s.authorized ? "authorised" : "not authorised"}. ${s.entryNote}${entryRule}`],
    ["Verify", "Verified on portal", kind(s.portal, s.portalVerified), s.portal.label],
  ];
  return `<ol class="eap-steps">${steps.map(([short, full, st, text]) => `<li class="eap-step" data-state="${st}" title="${esc(`${full}: ${text}`)}"><span class="eap-step-bar" aria-hidden="true"></span><span class="eap-step-name" aria-hidden="true">${esc(short)}</span><span class="eap-visually-hidden">${esc(`${full}: ${text}`)}</span></li>`).join("")}</ol>`;
}

function laneHtml({ key, name, tab, summary, steps, rows, reqs, stageRows = null, grid = true }) {
  const link = tab ? `<button type="button" class="eap-link" data-eap-open-tab="${esc(tab)}">Open<span aria-hidden="true"> \u203a</span></button>` : "";
  const list = stageRows ? stageRows : [...rows, ...reqs.map(requirementRow)];
  const body = list.length ? list.join("") : itemRow({ kind: "ok", label: "Nothing outstanding" });
  return `<section class="eap-group eap-lane" data-lane-key="${esc(key)}" aria-labelledby="eapLane-${esc(key)}">
    <header class="eap-group-head"><h3 class="eap-group-title" id="eapLane-${esc(key)}">${esc(name)}</h3>${summary ? `<span class="eap-asof">${esc(summary)}</span>` : ""}${link}</header>
    <div class="eap-lane-body">${steps || ""}<ul class="eap-chklist${stageRows && grid ? " eap-chklist--grid" : ""}">${body}</ul></div>
  </section>`;
}

export function boardHtml(item, { portalAvailable = false } = {}) {
  const entryRule = ` Being ready is not permission to enter: entry also needs authorisation for this product, a trusted preflight and the SASV desktop app.${portalAvailable ? "" : " This web version shows status only."}`;
  const buckets = { details: [], composition: [], qc: [], documents: [], other: [] };
  for (const b of allBlockers(item)) (buckets[LANE_OF_TAB[b.tab]] || buckets.other).push(b);
  const lanes = stageList(item).map((s) => ({
    key: s.tab,
    name: s.label,
    tab: s.tab,
    summary: "",
    steps: stepsHtml(s, entryRule),
    rows: [],
    reqs: buckets[s.tab] || [],
    stageRows: stageItemRows(s.tab, s.preparation.tone === "success", buckets[s.tab] || []),
  }));
  const d = documentsStateOf(item);
  const docDefs = [["Approved product copy", ["APPROVED_PRODUCT_COPY_MISSING", "ATTACHMENT_INTEGRITY_UNVERIFIED"], d.approved.tone === "success" || d.approved.code === "REGISTERED", d.approved.label]];
  if (d.supportRequired) docDefs.push(["Shelf-life support", ["SHELF_LIFE_SUPPORT_DOCUMENT_MISSING", "SHELF_LIFE_SUPPORT_DOCUMENT_INTEGRITY_FAILED", "SHELF_LIFE_SUPPORT_DOCUMENT_BYTES_UNVERIFIED"], d.support.tone === "success", d.support.label]);
  lanes.push({ key: "documents", name: "Documents", tab: "documents", summary: "", steps: "", rows: [], reqs: [], stageRows: itemRowsFor(docDefs, buckets.documents, { compact: false }), grid: false });
  // Licence and portal: the things that sit around the three data stages. Each row ticks when nothing is reported against it.
  const o = buckets.other;
  const licenceDefs = [
    ["Licence identity", o.filter((b) => b.category === "IDENTITY").map((b) => b.code), true],
    ["Portal outcome reconciled", o.filter((b) => b.category === "EXECUTION").map((b) => b.code), true],
    ["Portal check up to date", o.filter((b) => ["SOURCE_CHANGED_AFTER_PORTAL_VERIFICATION", "QC_PORTAL_VERIFICATION_PENDING"].includes(b.code) || b.category === "STALE").map((b) => b.code), true],
    ["No portal run in progress", o.filter((b) => b.category === "IN_FLIGHT" || b.code === "ACTIVE_RUN").map((b) => b.code), true],
  ];
  lanes.push({ key: "licence", name: "Licence and portal", tab: "readiness", summary: "", steps: "", rows: [], reqs: [], stageRows: itemRowsFor(licenceDefs, o, { compact: false }), grid: false });
  return `<div class="eap-board" role="group" aria-label="Where this product stands and what is outstanding">${lanes.map(laneHtml).join("")}</div>`;
}

function stageCell(info) {
  return pill(info.label, info.tone);
}

export function stageMatrixHtml(item, { portalAvailable = false } = {}) {
  const stages = stageList(item);
  if (!stages.length) return `<p class="eap-muted">Stage information is not available.</p>`;
  const rows = stages
    .map(
      (s) => `<tr data-stage="${esc(s.stage)}">
      <th scope="row" data-label="Stage"><button type="button" class="eap-link" data-eap-open-tab="${esc(s.tab)}">${esc(s.label)}</button></th>
      <td data-label="Preparation">${stageCell(s.preparation)}<span class="eap-sub">${esc(s.counts.complete ?? 0)}/${esc(s.counts.required ?? 0)} items</span></td>
      <td data-label="Validation">${stageCell(s.validation)}</td>
      <td data-label="Approval">${stageCell(s.approval)}${s.counts.inReview ? `<span class="eap-sub">${esc(s.counts.inReview)} in review</span>` : ""}</td>
      <td data-label="Portal">${stageCell(s.portal)}${s.portalVerifiedAt ? `<span class="eap-sub">${esc(formatIst(s.portalVerifiedAt))}</span>` : ""}${s.activeRunId ? `<span class="eap-sub">Run in progress</span>` : ""}</td>
      <td data-label="Portal entry">${s.dataReady ? pill("Data ready", "info") : pill("Not ready", "neutral")} ${s.authorized ? pill("Authorised", "success") : pill("Not authorised", "warning")}<span class="eap-sub">${esc(s.entryNote)}</span>${s.provisionalLaboratory ? `<span class="eap-sub">Laboratory selection is provisional: ready for filling only.</span>` : ""}</td>
    </tr>`,
    )
    .join("");
  return `<div class="eap-table-scroll"><table class="eap-table eap-table--stack" aria-label="Portal stages"><thead><tr><th scope="col">Stage</th><th scope="col">Preparation</th><th scope="col">Validation</th><th scope="col">Approval</th><th scope="col">Portal</th><th scope="col">Portal entry</th></tr></thead><tbody>${rows}</tbody></table></div>
  <p class="eap-muted eap-note">Being ready is not permission to enter. Entry also needs authorisation for this product, a trusted preflight, and the SASV desktop app.${portalAvailable ? "" : " This web version shows status only: open the product in the SASV desktop app (Windows) to enter data on the portal."}</p>`;
}

/* ---------------------------------- documents ---------------------------------- */

export function documentsStateOf(item) {
  const a = item.attachment_status || {};
  return {
    required: a.required_count,
    complete: a.complete_count,
    approved: describeDocumentState(a.approved_product_copy === "REGISTERED" ? "REGISTERED" : a.approved_product_copy === "INTEGRITY_UNVERIFIED" ? "INTEGRITY_UNVERIFIED" : a.approved_product_copy === "MISSING" ? "MISSING" : a.approved_product_copy),
    supportCode: a.shelf_life_support_document,
    support: describeDocumentState(a.shelf_life_support_document),
    // The server's own document state decides whether a support document is part of the requirement. Nothing is derived
    // from the classification text (an unknown classification must never read as Classical).
    supportRequired: a.shelf_life_support_document != null && a.shelf_life_support_document !== "NOT_REQUIRED",
  };
}

const CONFLICT_CODES = Object.freeze({ LICENSED_CLASSIFICATION_CONFLICT: "classification", LICENSED_SYSTEM_OF_MEDICINE_CONFLICT: "system of medicine" });

export function identityConflictKinds(item) {
  const kinds = [];
  for (const b of item?.blockers || []) if (b?.category === "IDENTITY" && CONFLICT_CODES[b.code]) kinds.push(CONFLICT_CODES[b.code]);
  return kinds;
}

/** "you" for the signed-in user, otherwise a neutral description. The raw audit id is only ever shown in technical detail. */
export function actorLabel(userId, currentUserId) {
  if (userId == null) return "Not recorded";
  return currentUserId && userId === currentUserId ? "you" : "a colleague";
}

const shortDigest = (v) => (v ? `${String(v).slice(0, 12)}\u2026` : "Not recorded");

function evidenceHtml(v, ui) {
  const c = v.current;
  const me = ui.userId || null;
  const when = (x) => (x ? esc(formatIst(x)) : "Not recorded");
  const registered = c.registered_by_user_id || c.registered_at
    ? `${esc(actorLabel(c.registered_by_user_id, me))}${c.registered_at ? `, ${when(c.registered_at)}` : ""}`
    : "Not recorded";
  let verification;
  if (v.stateCode === "VERIFIED" && v.provenance === "trusted") {
    verification = `${badge("Verified", "success")} by ${esc(actorLabel(v.verified.byUserId, me))}, ${when(v.verified.at)}. Checked size ${esc(formatBytes(v.verified.sizeBytes))}, digest ${esc(shortDigest(v.verified.sha256))}.`;
  } else if (v.stateCode === "VERIFIED") {
    verification = `${badge("Verified (server status)", "success")} The server reports this document as verified, but the evidence of who checked it, when, and the checked size and digest is not available. This page does not fill it in.`;
  } else {
    verification = `${badge("Not verified", "neutral")} No trusted byte check is recorded for this file.`;
  }
  const tech = JSON.stringify(
    {
      asset_id: c.asset_id,
      claimed_sha256: c.claimed_sha256,
      registered_by_user_id: c.registered_by_user_id,
      verified_by_user_id: v.stateCode === "VERIFIED" ? c.verified_by_user_id : null,
      verified_sha256: v.stateCode === "VERIFIED" ? c.verified_sha256 : null,
      verified_size_bytes: v.stateCode === "VERIFIED" ? c.verified_size_bytes : null,
    },
    null,
    2,
  );
  return `<div class="eap-doc-evidence" data-testid="doc-identity">
    <dl class="eap-facts eap-facts--doc">
      <div><dt>Current file</dt><dd data-testid="doc-name">${c.original_file_name ? esc(c.original_file_name) : "Name not recorded"}</dd></div>
      <div><dt>Size</dt><dd>${c.file_size_bytes == null ? "Not recorded" : esc(formatBytes(c.file_size_bytes))}</dd></div>
      <div><dt>Fingerprint (SHA-256)</dt><dd><code class="eap-code" title="First 12 characters; the full value is under technical details">${esc(shortDigest(c.claimed_sha256))}</code></dd></div>
      <div><dt>Registered</dt><dd>${registered}</dd></div>
      <div><dt>Byte check</dt><dd>${verification}</dd></div>
    </dl>
    <details class="eap-tech" data-testid="doc-tech"><summary>Technical details for this document</summary>
      <p class="eap-muted">Document ${esc(c.asset_id)}. Audit ids and full digests as the server recorded them.</p>
      <pre class="eap-pre" tabindex="0">${esc(tech)}</pre></details>
  </div>`;
}

function historyListHtml(v) {
  const rows = v.history || [];
  const body = rows.length
    ? `<ul class="eap-timeline" data-testid="doc-history-list">${rows
        .map(
          (h) => `<li><span>${h.original_file_name ? esc(h.original_file_name) : "Name not recorded"} <span class="eap-muted">(document ${esc(h.asset_id)})</span></span><span>${esc(describeHistoryState(h.last_state))} \u00b7 registered ${h.registered_at ? esc(formatIst(h.registered_at)) : "not recorded"}${h.superseded_at ? ` \u00b7 replaced ${esc(formatIst(h.superseded_at))}` : " \u00b7 replacement date not recorded"}</span></li>`,
        )
        .join("")}</ul>`
    : `<p class="eap-muted" data-testid="doc-history-empty">No earlier versions of this document are recorded.</p>`;
  return `<section class="eap-doc-history" aria-label="Earlier versions" data-testid="doc-history"><h5>Earlier versions</h5>${body}
    <p class="eap-muted eap-note">Up to the 20 most recent earlier versions are listed. They are history only: they cannot be checked, replaced or reopened here, and they are never deleted.</p></section>`;
}

function conflictHtml(item) {
  const kinds = identityConflictKinds(item);
  const what = kinds.length ? `${kinds.join(" and ")} conflict in the licence records` : "an identity conflict";
  return `<div class="eap-inline-msg eap-inline-msg--danger" role="alert" data-testid="doc-identity-conflict"><strong>New documents cannot be registered for this product.</strong> The server reports ${esc(what)}. Correct the licensed product record so it has exactly one classification and one system of medicine, then refresh. Nothing is lost; any existing document stays as it is.</div>`;
}

/**
 * @param {object} item  validated readiness (full product readiness only)
 * @param {object} ui    { roles, canEdit, fresh, userId, doc:{file,inspect,reason,phase,message,messageTone,knownUploads,attempt}, busy }
 */
export function documentsHtml(item, ui = {}) {
  const d = documentsStateOf(item);
  const v = supportDocumentView(item);
  const qcReport = (item.qc_register?.blockers || []).some((b) => b.code === "QC_REPORT_EVIDENCE_NOT_BOUND");
  let supportCard;
  const heading = `<h4 id="eapDocSupportT">Shelf-life support document</h4>`;
  if (v.mode === "not-required") {
    supportCard = `<section class="eap-doc-card" aria-labelledby="eapDocSupportT" data-testid="support-card" data-support-mode="not-required">${heading}${badge("Not required", "neutral")}<p class="eap-muted">The server reports that this product does not need a shelf-life support document (Classical).</p>${v.history.length ? historyListHtml(v) : ""}</section>`;
  } else if (v.mode === "unavailable") {
    supportCard = `<section class="eap-doc-card" aria-labelledby="eapDocSupportT" data-testid="support-card" data-support-mode="unavailable" data-support-reason="${esc(v.reason)}">${heading}
      <p>${badge("Details unavailable", "warning")} ${v.stateCode ? badge(v.state.label, v.state.tone, { title: "Document status as the server reports it" }) : ""}</p>
      <div class="eap-inline-msg eap-inline-msg--warning" role="status" data-testid="support-unavailable"><strong>${esc(v.copy.title)}.</strong> ${esc(v.copy.help)}${v.applies === null ? "" : ""} No document can be added or checked from here until this is resolved.
        <button type="button" class="eap-btn eap-btn--secondary eap-btn--sm" data-eap-act="retry-workspace">Refresh the status</button></div></section>`;
  } else {
    supportCard = `<section class="eap-doc-card" aria-labelledby="eapDocSupportT" data-testid="support-card" data-support-mode="${esc(v.mode)}">
        <h4 id="eapDocSupportT">Shelf-life support document <span class="eap-muted">(required for Proprietary products)</span></h4>
        <p>${badge(d.support.label, d.support.tone)}</p>
        <p class="eap-muted">${esc(d.support.help)}</p>
        ${v.mode === "current" ? evidenceHtml(v, ui) : `<p class="eap-muted" data-testid="doc-identity">No document is registered for this product.</p>`}
        ${supportActionsHtml(item, v, d, ui)}
        ${historyListHtml(v)}
      </section>`;
  }
  return `<div class="eap-docs" data-testid="documents">
    <p class="eap-muted">${esc(d.complete ?? "?")} of ${esc(d.required ?? "?")} required documents are complete according to the server.</p>
    <section class="eap-doc-card" aria-labelledby="eapDocApprovedT"><h4 id="eapDocApprovedT">Approved product copy</h4>
      <p>${badge(d.approved.label, d.approved.tone)}</p>
      <p class="eap-muted">${esc(d.approved.help)} A registered digest is not a trusted byte check.</p>
      <p class="eap-muted eap-note">Choose, upload and open the approved copy with the controls further down this tab.</p></section>
    ${supportCard}
    <section class="eap-doc-card" aria-labelledby="eapDocQcT"><h4 id="eapDocQcT">QC test report</h4>
      <p>${qcReport ? badge("Not bound yet", "warning") : badge("No report blocker reported", "neutral")}</p>
      <p class="eap-muted">The QC test report is a separate document, reserved, registered and byte-checked in the QC Register tab.</p>
      <button type="button" class="eap-btn eap-btn--secondary" data-eap-open-tab="qc">Open QC Register</button></section>
  </div>`;
}

function attemptHtml(att, ui) {
  const i = att.input;
  const o = att.outcome;
  const exp = i.expectedCurrentAssetId == null ? "no current document" : `current document ${i.expectedCurrentAssetId}`;
  const verdict = !o
    ? "The server's answer to this request is not known yet. Check the server status; do not choose the file again."
    : o.kind === "OBSERVED"
      ? "The server now shows this exact file (same name, size and fingerprint) as the current document. It is registered but not verified."
      : o.kind === "REPLAYABLE"
        ? "The server does not show this file as current and the current document is still the one this request was made against, so the exact same request can be sent again. It cannot create a duplicate."
        : o.kind === "BLOCKED"
          ? "This product now has a licence identity conflict, so this request cannot be sent. Close it; nothing was changed."
        : o.kind === "COMPETING"
          ? "A different document is now current. This request will not be sent again. Close it and start a new attempt if you still want to replace the current document."
          : "The server status could not be read, so this request cannot be resolved yet. Check the server status again.";
  const canReplay = Boolean(o && o.kind === "REPLAYABLE") && ui.fresh !== false && ui.canEdit === true && !ui.busy;
  const canClose = Boolean(o && o.kind !== "REPLAYABLE" && o.kind !== "UNAVAILABLE");
  return `<div class="eap-inline-msg eap-inline-msg--warning" role="status" data-testid="doc-attempt">
    <strong>A registration request is waiting for an answer.</strong>
    <ul class="eap-problems"><li>File: ${esc(i.originalFileName)} (${esc(formatBytes(i.fileSizeBytes))}, fingerprint ${esc(shortDigest(i.contentSha256))})</li><li>Made against: ${esc(exp)}</li><li>Reason: ${esc(i.reason)}</li></ul>
    <p>${esc(verdict)}</p>
    <div class="eap-actions">
      <button type="button" class="eap-btn eap-btn--secondary" data-eap-doc="reconcile" ${ui.busy ? "disabled" : ""}>Check the server status</button>
      <button type="button" class="eap-btn eap-btn--primary" data-eap-doc="replay" ${canReplay ? "" : "disabled"}>Send the same request again</button>
      ${canClose ? `<button type="button" class="eap-btn eap-btn--quiet" data-eap-doc="close-attempt">Close this request</button>` : ""}
    </div></div>`;
}

function supportActionsHtml(item, v, d, ui) {
  const doc = ui.doc || {};
  const parts = [];
  const canEdit = ui.canEdit === true;
  const fresh = ui.fresh !== false;
  const busy = Boolean(ui.busy) || (doc.phase && !["idle", "registered", "error"].includes(doc.phase));
  if (v.identityConflict) parts.push(conflictHtml(item));
  if (!canEdit) {
    parts.push(`<p class="eap-disabled-reason" role="note">You have view-only access, so documents cannot be added or checked. Ask an editor to do this.</p>`);
    if (doc.message) parts.push(messageHtml(doc));
    return parts.join("");
  }
  if (!fresh) {
    parts.push(`<p class="eap-inline-msg eap-inline-msg--warning" role="status">The server status above is not up to date, so documents cannot be changed or checked until it is refreshed. <button type="button" class="eap-btn eap-btn--secondary eap-btn--sm" data-eap-act="retry-workspace">Refresh the status</button></p>`);
  }
  if (doc.attempt) parts.push(attemptHtml(doc.attempt, ui));
  if (v.stateCode === "VERIFIED") parts.push(`<p class="eap-muted">This document is the current one. To replace it, choose a new file below; the current file stays as history.</p>`);
  const locked = Boolean(doc.attempt);
  const regAllowed = v.canRegister && fresh && !locked;
  if (v.canRegister) {
    const insp = doc.inspect;
    const known = doc.file && insp?.ok && (doc.knownUploads || []).some((k) => k.path === `supporting-document/${item.product_id}/${doc.file.name}` && k.sha256 === insp.sha256 && k.size === doc.file.size);
    const fileLine = doc.file
      ? `<p class="eap-file" data-testid="chosen-file"><strong>${esc(doc.file.name)}</strong> \u00b7 ${esc(formatBytes(doc.file.size))}${insp?.ok ? ` \u00b7 fingerprint ${esc(insp.sha256.slice(0, 12))}\u2026` : ""}</p>${insp && !insp.ok ? `<ul class="eap-problems" role="alert">${insp.problems.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : ""}`
      : `<p class="eap-muted">No file chosen.</p>`;
    const reason = String(doc.reason || "");
    const reasonOk = reason.trim().length >= 10;
    const ready = Boolean(doc.file && insp?.ok && reasonOk && regAllowed);
    const need = locked ? "A registration request is waiting for an answer (above)." : !fresh ? "Refresh the server status first." : !doc.file ? "Choose a PDF first." : !insp?.ok ? "The chosen file cannot be used." : !reasonOk ? "Enter a reason of at least 10 characters." : "";
    parts.push(`<div class="eap-upload">
    <label class="eap-btn eap-btn--secondary eap-file-btn" for="eapSupportFile">Choose PDF\u2026</label>
    <input id="eapSupportFile" class="eap-sr-only" type="file" accept="application/pdf,.pdf" ${busy || !regAllowed ? "disabled" : ""} />
    ${fileLine}
    <label class="eap-field"><span>Why is this document being ${v.mode === "current" ? "replaced" : "added"}? (at least 10 characters)</span>
      <textarea id="eapSupportReason" rows="2" maxlength="500" ${busy || locked ? "disabled" : ""}>${esc(reason)}</textarea></label>
    <div class="eap-actions">
      <button type="button" class="eap-btn eap-btn--primary" data-eap-doc="register" ${ready && !busy ? "" : "disabled"} aria-describedby="eapSupportNeed">${busy ? "Working\u2026" : known ? "Register the stored file" : v.mode === "current" ? "Upload and replace" : "Upload and register"}</button>
    </div>
    <p id="eapSupportNeed" class="eap-disabled-reason">${esc(ready ? "" : need)}</p>
    <p class="eap-muted eap-note">Uploading and registering are two steps. A new file is stored under its own name and never replaces an existing one; it is only registered after the upload succeeds. Registering does not verify it.${v.mode === "current" ? " Replacing keeps the current file as history and is refused by the server if the current document changed meanwhile." : ""}</p>
  </div>`);
  }
  if (v.canVerify) {
    const canCheck = fresh && !busy && !locked;
    parts.push(`<div class="eap-verify">
      <h5>Byte check</h5>
      <p class="eap-muted">The server downloads the stored file, confirms it is a PDF, and records its size and fingerprint against your name. You do not need the original file. A registered file alone does not count until this check succeeds.</p>
      <button type="button" class="eap-btn eap-btn--primary" data-eap-doc="verify" ${canCheck ? "" : "disabled"} aria-describedby="eapVerifyNeed">Run byte check\u2026</button>
      <p id="eapVerifyNeed" class="eap-disabled-reason">${esc(canCheck ? "" : !fresh ? "Refresh the server status first." : locked ? "A registration request is waiting for an answer." : "")}</p>
    </div>`);
  }
  if (doc.message) parts.push(messageHtml(doc));
  return parts.join("");
}

function messageHtml(doc) {
  return `<div class="eap-inline-msg eap-inline-msg--${esc(doc.messageTone || "info")}" role="${doc.messageTone === "danger" ? "alert" : "status"}" data-testid="doc-message">${doc.messageHtml || esc(doc.message)}</div>`;
}

export function formatBytes(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v < 0) return "unknown size";
  if (v < 1024) return `${v} bytes`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KiB`;
  return `${(v / 1024 / 1024).toFixed(2)} MiB`;
}

/* ---------------------------------- history ---------------------------------- */

export function historyHtml(item, { stageReview = [], serverGap = true, userId = null } = {}) {
  const sv = supportDocumentView(item);
  const supportLines = [];
  if (sv.mode === "current") {
    const c = sv.current;
    supportLines.push([`Current: ${c.original_file_name || "name not recorded"} registered`, `${actorLabel(c.registered_by_user_id, userId)}${c.registered_at ? `, ${formatIst(c.registered_at)}` : ""}`]);
    supportLines.push(["Byte check", sv.provenance === "trusted" ? `by ${actorLabel(sv.verified.byUserId, userId)}, ${formatIst(sv.verified.at)}` : sv.stateCode === "VERIFIED" ? "Verified according to the server; evidence not available" : "Not verified"]);
  }
  for (const h of sv.history || []) supportLines.push([`Earlier: ${h.original_file_name || "name not recorded"} (${describeHistoryState(h.last_state)})`, h.registered_at ? formatIst(h.registered_at) : "Date not recorded"]);
  const stampRows = [
    ["Product Details verified on portal", item.evidence_timestamps?.product_details_portal_verified_at],
    ["Composition verified on portal", item.evidence_timestamps?.composition_portal_verified_at],
    ["QC Register verified on portal", item.evidence_timestamps?.qc_register_portal_verified_at],
  ];
  const stages = stageList(item);
  const reviews = (stageReview || [])
    .filter((r) => r && (r.saved_at || r.saved_by_name))
    .map((r) => ({ stage: humanizeCode(r.stage), item: r.item_key && r.item_key !== "-" ? ` (${esc(r.item_key)})` : "", status: humanizeCode(r.review_status), by: r.saved_by_me ? "you" : r.saved_by_name || "a colleague", at: r.saved_at }))
    .sort((a, z) => String(z.at || "").localeCompare(String(a.at || "")));
  return `<div class="eap-history" data-testid="history">
    <p class="eap-muted">Read-only. Shown from data you are authorised to see. Times are in IST.</p>
    <section class="eap-card"><h4>Portal verification</h4>
      <ul class="eap-timeline">${stampRows.map(([label, at]) => `<li><span>${esc(label)}</span><span>${at ? esc(formatIst(at)) : "Not verified"}</span></li>`).join("")}</ul></section>
    <section class="eap-card"><h4>Latest portal run outcome</h4>
      <ul class="eap-timeline">${stages.map((s) => `<li><span>${esc(s.label)}</span><span>${s.lastOutcome ? esc(humanizeCode(s.lastOutcome)) : "No portal run recorded"}${s.activeRunId ? " (run in progress)" : ""}</span></li>`).join("")}</ul></section>
    <section class="eap-card" data-testid="history-support"><h4>Shelf-life support document</h4>
      ${sv.mode === "unavailable" ? `<p class="eap-muted">${esc(sv.copy.title)}: document evidence is unavailable right now.</p>` : supportLines.length ? `<ul class="eap-timeline">${supportLines.map(([a, b]) => `<li><span>${esc(a)}</span><span>${esc(b)}</span></li>`).join("")}</ul>` : `<p class="eap-muted">${sv.mode === "not-required" ? "Not required for this product." : "No document has been registered."}</p>`}</section>
    <section class="eap-card"><h4>Saved for review</h4>
      ${reviews.length ? `<ul class="eap-timeline">${reviews.map((r) => `<li><span>${esc(r.stage)}${r.item} \u2013 ${esc(r.status)}</span><span>by ${esc(r.by)}${r.at ? `, ${esc(formatIst(r.at))}` : ""}</span></li>`).join("")}</ul>` : `<p class="eap-muted">No sections have been saved for review.</p>`}</section>
    ${serverGap ? `<p class="eap-muted eap-note">A complete audit log is not available yet: the server has no read endpoint for the audit trail. The entries above are the per-product evidence you are authorised to read today (portal times, saved sections and the supporting-document versions), not a full history. Audit records are never edited or removed.</p>` : ""}
    ${item.asOf ? `<p class="eap-muted">Server data as of ${esc(formatIst(item.asOf))}.</p>` : ""}
  </div>`;
}
