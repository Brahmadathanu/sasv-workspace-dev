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

export function statusSummaryHtml(item, { roles = null, portalAvailable = false, freshness = "" } = {}) {
  const overall = describeOverallStatus(item.overall_status);
  const next = describeNextAction(item.next_required_action, item);
  const id = item.licence_identity || {};
  const goName = TAB_NAME[next.tab];
  const canEdit = actorCanAct("edit", roles, { portalAvailable }).allowed === true;
  const actions = [
    goName ? `<button type="button" class="eap-btn eap-btn--primary" data-eap-open-tab="${esc(next.tab)}">Open ${esc(goName)}</button>` : "",
  ].join("");
  return `<div class="eap-status-card" data-testid="server-status">
    <div class="eap-status-top">
      <div>${badge(overall.label, overall.tone, { title: overall.help })}<p class="eap-muted eap-status-help">${esc(overall.help)}</p></div>
      <div class="eap-fresh" aria-live="polite">${esc(freshness)}</div>
    </div>
    <div class="eap-next">
      <span class="eap-eyebrow">Next step</span>
      <p class="eap-next-label">${esc(next.label)}</p>
      <p class="eap-muted">${esc(next.detail)}</p>
      ${actorLine(next, roles, { portalAvailable })}
      ${actions ? `<div class="eap-next-actions">${actions}</div>` : ""}
    </div>
    <dl class="eap-facts">
      <div><dt>Product ID</dt><dd>${esc(item.product_id)}</dd></div>
      <div><dt>System</dt><dd>${esc(item.system_of_medicine || "Not recorded")}</dd></div>
      <div><dt>Class</dt><dd>${esc(item.classification || "Not recorded")}</dd></div>
      <div><dt>Licence number</dt><dd>Not recorded in this system</dd></div>
      <div><dt>Identity</dt><dd>${id.identity_ok === true ? "Matches the licence record" : id.identity_ok === false ? "Needs resolving" : "Not available"}</dd></div>
      <div><dt>Your access</dt><dd>${esc(rolesSummary(roles))}</dd></div>
    </dl>
  </div>`;
}

/**
 * Kanban board for the Overview: one lane per portal stage plus Documents. Each lane lists that stage's pipeline steps
 * (preparation, validation, approval, portal, portal entry) and the requirements still outstanding against it, so a
 * product reads left to right as "where it stands" and "what blocks it". Requirements that belong to no lane
 * (readiness, identity) get their own lane, shown only when there are any.
 */
const LANE_OF_TAB = { details: "details", composition: "composition", qc: "qc", documents: "documents", evidence: "documents" };

function stepCard(label, info, sub = "") {
  return `<li class="eap-kcard" data-tone="${esc(info.tone)}"><span class="eap-kcard-row"><span class="eap-kcard-k">${esc(label)}${sub ? `<span class="eap-kcard-sub"> ${sub}</span>` : ""}</span>${pill(info.label, info.tone)}</span></li>`;
}

function requirementCard(b) {
  const go = b.tab && WORKSPACE_TAB_LABEL[b.tab] ? `<button type="button" class="eap-link eap-blocker-go" data-eap-open-tab="${esc(b.tab)}">Go to ${esc(WORKSPACE_TAB_LABEL[b.tab])}</button>` : "";
  return `<li class="eap-kcard eap-kcard--req" data-tone="${esc(b.tone)}"><span class="eap-kcard-row"><span class="eap-kcard-title">${esc(b.label)}</span>${pill(b.categoryLabel, b.tone)}</span><span class="eap-kcard-sub">${esc(b.action)}</span><span class="eap-kcard-foot">${go}<code class="eap-code" title="Technical code">${esc(b.category)}:${esc(b.code)}</code></span></li>`;
}

function laneHtml({ key, name, tab, state, pct, steps, reqs }) {
  const attention = reqs.length
    ? `<h4 class="eap-lane-sub">Needs attention <span class="eap-lane-count">${reqs.length}</span></h4><ul class="eap-klist">${reqs.map(requirementCard).join("")}</ul>`
    : `<p class="eap-lane-empty">Nothing outstanding</p>`;
  const head = tab
    ? `<button type="button" class="eap-lane-title" data-eap-open-tab="${esc(tab)}">${esc(name)}<span aria-hidden="true"> \u203a</span></button>`
    : `<span class="eap-lane-title">${esc(name)}</span>`;
  return `<section class="eap-lane" data-lane-key="${esc(key)}" aria-label="${esc(name)}">
    <header class="eap-lane-head">${head}${state ? pill(state.label, state.tone) : ""}</header>
    ${pct == null ? "" : `<span class="eap-tile-meter" role="img" aria-label="${esc(pct)} percent prepared"><i style="width:${pct}%"></i></span>`}
    ${steps.length ? `<ul class="eap-klist">${steps.join("")}</ul>` : ""}${attention}
  </section>`;
}

export function boardHtml(item, { portalAvailable = false } = {}) {
  const buckets = { details: [], composition: [], qc: [], documents: [], other: [] };
  for (const b of allBlockers(item)) (buckets[LANE_OF_TAB[b.tab]] || buckets.other).push(b);
  const lanes = stageList(item).map((s) => {
    const tone = s.portalVerified ? "success" : s.approval.code === "STALE" ? "warning" : s.approval.code === "APPROVED" ? "info" : "neutral";
    const label = s.portalVerified ? "Verified on portal" : s.approval.code === "APPROVED" ? "Approved" : s.approval.label;
    const req = Number(s.counts.required) || 0;
    const done = Number(s.counts.complete) || 0;
    const steps = [
      stepCard("Preparation", s.preparation, `${esc(done)}/${esc(req)} items`),
      stepCard("Validation", s.validation),
      stepCard("Approval", s.approval, s.counts.inReview ? `${esc(s.counts.inReview)} in review` : ""),
      stepCard("Portal", s.portal, `${s.portalVerifiedAt ? esc(formatIst(s.portalVerifiedAt)) : ""}${s.activeRunId ? " Run in progress" : ""}`.trim()),
      `<li class="eap-kcard" data-tone="${s.authorized && s.dataReady ? "success" : "neutral"}"><span class="eap-kcard-row"><span class="eap-kcard-k">Portal entry</span>${s.dataReady ? pill("Data ready", "info") : pill("Not ready", "neutral")}${s.authorized ? pill("Authorised", "success") : pill("Not authorised", "warning")}</span><span class="eap-kcard-sub">${esc(s.entryNote)}</span></li>`,
    ];
    return { key: s.tab, name: s.label, tab: s.tab, state: { label, tone }, pct: req > 0 ? Math.max(0, Math.min(100, Math.round((done / req) * 100))) : 0, steps, reqs: buckets[s.tab] || [] };
  });
  const d = documentsStateOf(item);
  const dc = d.supportRequired ? d.support : d.approved;
  const dreq = Number(d.required) || 0;
  const ddone = Number(d.complete) || 0;
  lanes.push({
    key: "documents",
    name: "Documents",
    tab: "documents",
    state: { label: d.supportRequired && d.support.label === "Verified" ? "Documents verified" : dc.label, tone: dc.tone },
    pct: dreq > 0 ? Math.max(0, Math.min(100, Math.round((ddone / dreq) * 100))) : null,
    steps: [stepCard("Approved product copy", d.approved), ...(d.supportRequired ? [stepCard("Shelf-life support", d.support)] : [])],
    reqs: buckets.documents,
  });
  if (buckets.other.length) lanes.push({ key: "other", name: "Readiness and identity", tab: null, state: null, pct: null, steps: [], reqs: buckets.other });
  return `<div class="eap-board" role="group" aria-label="Where this product stands and what is outstanding">${lanes.map(laneHtml).join("")}</div>
  <p class="eap-muted eap-note eap-board-note">Being ready is not permission to enter. Entry also needs authorisation for this product, a trusted preflight, and the SASV desktop app.${portalAvailable ? "" : " This web version shows status only: open the product in the SASV desktop app (Windows) to enter data on the portal."}</p>`;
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

export function techDetailsText(item) {
  const stage = (s) => ({ stage: s.stage, row_version: s.row_version, content_hash: s.content_hash, active_run_id: s.active_run_id, last_outcome: s.last_outcome, portal_status: s.portal_status, portal_verified_at: s.portal_verified_at, evidence_reference: s.evidence_reference });
  return JSON.stringify(
    {
      product_id: item.product_id,
      as_of: item.asOf ?? null,
      overall_status: item.overall_status,
      next_required_action: item.next_required_action,
      row_version: item.row_version,
      content_hash: item.content_hash,
      evidence_timestamps: item.evidence_timestamps,
      stages: [stage(item.product_details), stage(item.composition), stage(item.qc_register)],
      blockers: (item.blockers || []).map((b) => `${b.category}:${b.code}`),
      attachment_status: { approved_product_copy: item.attachment_status?.approved_product_copy, shelf_life_support_document: item.attachment_status?.shelf_life_support_document },
    },
    null,
    2,
  );
}

export function techDrawerHtml(item) {
  return `<details class="eap-tech"><summary>Technical details (for support)</summary>
    <p class="eap-muted">Run ids, row versions, hashes and raw codes. These do not include sign-in tokens or document contents.</p>
    <pre class="eap-pre" tabindex="0">${esc(techDetailsText(item))}</pre>
    <button type="button" class="eap-btn eap-btn--quiet" data-eap-copy-tech>Copy technical details</button></details>`;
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
