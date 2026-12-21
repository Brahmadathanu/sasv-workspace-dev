/**
 * Product workspace renderers for the server readiness projection: status header, stage matrix, all outstanding
 * requirements, documents lane, and per-product history. Pure string builders (no network, no state) so they are
 * unit-testable and reusable by both the workspace tabs and the quick-status dialog.
 *
 * Authority: every status here is read from the server projection. Preparation readiness is never presented as
 * permission to execute; execution_authorized and the trusted preflight are shown separately.
 */
import { esc, badge } from "./eaushadhi-programme-dom.js";
import {
  actorCanAct,
  describeBlocker,
  describeDocumentState,
  describeNextAction,
  describeOverallStatus,
  formatIst,
  humanizeCode,
  rolesSummary,
  stageList,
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
          .map((b) => `<li><span class="eap-blocker-name">${esc(b.label)}</span><span class="eap-blocker-action">${esc(b.action)}</span><code class="eap-code" title="Technical code">${esc(b.category)}:${esc(b.code)}</code></li>`)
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

export function statusSummaryHtml(item, { roles = null, portalAvailable = false, freshness = "" } = {}) {
  const overall = describeOverallStatus(item.overall_status);
  const next = describeNextAction(item.next_required_action);
  const id = item.licence_identity || {};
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

function stageCell(info) {
  return `${badge(info.label, info.tone)}`;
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
      <td data-label="Portal entry">${s.dataReady ? badge("Data ready", "info") : badge("Not ready", "neutral")} ${s.authorized ? badge("Authorised", "success") : badge("Not authorised", "warning")}<span class="eap-sub">${esc(s.entryNote)}</span>${s.provisionalLaboratory ? `<span class="eap-sub">Laboratory selection is provisional: ready for filling only.</span>` : ""}</td>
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
    isProprietary: String(item.classification || "").toLowerCase() === "proprietary",
  };
}

/**
 * @param {object} item  validated readiness
 * @param {object} ui    { roles, canEdit, registered:{assetId,fileName}|null, doc:{file,inspect,reason,phase,message,messageTone,uploaded}, busy }
 */
export function documentsHtml(item, ui = {}) {
  const d = documentsStateOf(item);
  const qcReport = (item.qc_register?.blockers || []).some((b) => b.code === "QC_REPORT_EVIDENCE_NOT_BOUND");
  const canEdit = ui.canEdit === true;
  const supportCard = !d.isProprietary
    ? `<section class="eap-doc-card" aria-labelledby="eapDocSupportT"><h4 id="eapDocSupportT">Shelf-life support document</h4>${badge("Not required", "neutral")}<p class="eap-muted">Classical products do not need a shelf-life support document.</p></section>`
    : `<section class="eap-doc-card" aria-labelledby="eapDocSupportT" data-testid="support-card">
        <h4 id="eapDocSupportT">Shelf-life support document <span class="eap-muted">(required for Proprietary products)</span></h4>
        <p>${badge(d.support.label, d.support.tone)}</p>
        <p class="eap-muted">${esc(d.support.help)}</p>
        ${supportActionsHtml(d, ui, canEdit)}
        <p class="eap-muted eap-note">Earlier versions stay on the server as history and are never overwritten or deleted. This page cannot list them because the server offers no read endpoint for them yet.</p>
      </section>`;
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

function supportActionsHtml(d, ui, canEdit) {
  const doc = ui.doc || {};
  const hint = ui.registered;
  const code = d.supportCode;
  const parts = [];
  if (!canEdit) {
    parts.push(`<p class="eap-disabled-reason" role="note">You have view-only access, so documents cannot be added or checked. Ask an editor to do this.</p>`);
    return parts.join("");
  }
  const busy = Boolean(ui.busy) || (doc.phase && !["idle", "registered", "error"].includes(doc.phase));
  const fresh = ui.fresh !== false;
  const identityKnown = ui.identityKnown === true;
  if (!fresh) {
    parts.push(`<p class="eap-inline-msg eap-inline-msg--warning" role="status">The server status above is not up to date, so documents cannot be changed or checked until it is refreshed. <button type="button" class="eap-btn eap-btn--secondary eap-btn--sm" data-eap-act="retry-workspace">Refresh the status</button></p>`);
  }
  if (code === "VERIFIED") {
    parts.push(`<p class="eap-muted">This document is verified. To replace it, choose a new file below; the verified file stays as history.</p>`);
  }
  if (code !== "MISSING" && code !== "NOT_REQUIRED") {
    parts.push(hint
      ? `<p class="eap-muted" data-testid="doc-identity">Recorded in this browser tab: <strong>${esc(hint.fileName || "a file")}</strong> (registered by you). The server confirms it is still the current file when you run the byte check or replace it.</p>`
      : `<p class="eap-disabled-reason" data-testid="doc-identity" role="note">The page cannot tell which file is registered: the server reports the status but not the file itself, and this tab did not register it. Checking or replacing it from here is not available until the server can report the current document. Nothing is lost; earlier versions are kept.</p>`);
  }
  const insp = doc.inspect;
  const fileLine = doc.file
    ? `<p class="eap-file" data-testid="chosen-file"><strong>${esc(doc.file.name)}</strong> \u00b7 ${esc(formatBytes(doc.file.size))}${insp?.ok ? ` \u00b7 fingerprint ${esc(insp.sha256.slice(0, 12))}\u2026` : ""}</p>${insp && !insp.ok ? `<ul class="eap-problems" role="alert">${insp.problems.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : ""}`
    : `<p class="eap-muted">No file chosen.</p>`;
  const reason = String(doc.reason || "");
  const reasonOk = reason.trim().length >= 10;
  const canRegister = fresh && (identityKnown || code === "MISSING");
  const ready = Boolean(doc.file && insp?.ok && reasonOk && canRegister);
  const need = !canRegister ? (fresh ? "Replacing is not available until the current document can be identified." : "Refresh the server status first.") : !doc.file ? "Choose a PDF first." : !insp?.ok ? "The chosen file cannot be used." : !reasonOk ? "Enter a reason of at least 10 characters." : "";
  parts.push(`<div class="eap-upload">
    <label class="eap-btn eap-btn--secondary eap-file-btn" for="eapSupportFile">Choose PDF\u2026</label>
    <input id="eapSupportFile" class="eap-sr-only" type="file" accept="application/pdf,.pdf" ${busy || !canRegister ? "disabled" : ""} />
    ${fileLine}
    <label class="eap-field"><span>Why is this document being added? (at least 10 characters)</span>
      <textarea id="eapSupportReason" rows="2" maxlength="500" ${busy ? "disabled" : ""}>${esc(reason)}</textarea></label>
    <div class="eap-actions">
      <button type="button" class="eap-btn eap-btn--primary" data-eap-doc="register" ${ready && !busy ? "" : "disabled"} aria-describedby="eapSupportNeed">${busy ? "Working\u2026" : "Upload and register"}</button>
      ${doc.uploaded && doc.phase === "error" && !busy ? `<button type="button" class="eap-btn eap-btn--secondary" data-eap-doc="register-stored" ${ready ? "" : "disabled"}>Register the stored file</button>` : ""}
      ${doc.unknown && !busy ? `<button type="button" class="eap-btn eap-btn--secondary" data-eap-act="retry-workspace">Check the server status</button><button type="button" class="eap-btn eap-btn--secondary" data-eap-doc="register-stored" ${ready ? "" : "disabled"}>Try the same request again</button>` : ""}
    </div>
    <p id="eapSupportNeed" class="eap-disabled-reason">${esc(ready ? "" : need)}</p>
    <p class="eap-muted eap-note">Uploading and registering are two steps. A new file is stored under its own name and never replaces an existing one; it is only registered after the upload succeeds. Registering does not verify it.</p>
  </div>`);
  if (code === "REGISTERED_UNVERIFIED" || code === "OBJECT_CHANGED" || (hint && code !== "VERIFIED")) {
    const canCheck = Boolean(hint?.assetId) && fresh && code !== "MISSING";
    const why = !hint ? "Not available until the current document can be identified (see above)." : !fresh ? "Refresh the server status first." : "";
    parts.push(`<div class="eap-verify">
      <h5>Byte check</h5>
      <p class="eap-muted">The server downloads the stored file, confirms it is a PDF, and records its size and fingerprint against your name. You do not need the original file. A registered file alone does not count until this check succeeds.</p>
      <button type="button" class="eap-btn eap-btn--primary" data-eap-doc="verify" ${canCheck && !busy ? "" : "disabled"} aria-describedby="eapVerifyNeed">Run byte check\u2026</button>
      <p id="eapVerifyNeed" class="eap-disabled-reason">${esc(canCheck ? "" : why)}</p>
    </div>`);
  }
  if (doc.message) parts.push(`<div class="eap-inline-msg eap-inline-msg--${esc(doc.messageTone || "info")}" role="${doc.messageTone === "danger" ? "alert" : "status"}">${doc.messageHtml || esc(doc.message)}</div>`);
  return parts.join("");
}

export function formatBytes(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v < 0) return "unknown size";
  if (v < 1024) return `${v} bytes`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KiB`;
  return `${(v / 1024 / 1024).toFixed(2)} MiB`;
}

/* ---------------------------------- history ---------------------------------- */

export function historyHtml(item, { stageReview = [], serverGap = true } = {}) {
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
    <section class="eap-card"><h4>Saved for review</h4>
      ${reviews.length ? `<ul class="eap-timeline">${reviews.map((r) => `<li><span>${esc(r.stage)}${r.item} \u2013 ${esc(r.status)}</span><span>by ${esc(r.by)}${r.at ? `, ${esc(formatIst(r.at))}` : ""}</span></li>`).join("")}</ul>` : `<p class="eap-muted">No sections have been saved for review.</p>`}</section>
    ${serverGap ? `<p class="eap-muted eap-note">A full change history for this product is not available yet: the server has no read endpoint for the audit trail. The entries above are all that you are authorised to read today. Audit records are never edited or removed.</p>` : ""}
    ${item.asOf ? `<p class="eap-muted">Server data as of ${esc(formatIst(item.asOf))}.</p>` : ""}
  </div>`;
}
