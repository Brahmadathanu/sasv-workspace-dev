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
  describeNextAction,
  describeOverallStatus,
  WORKSPACE_TAB_LABEL,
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

export function statusSummaryHtml(item, { roles = null, portalAvailable = false, changes = null } = {}) {
  // a reopened product already says what to do in its banner; an unrecorded portal result is recorded by Finish changes
  if (changes && item.next_required_action === "RECONCILE_PORTAL_OUTCOME") return "";
  const next = describeNextAction(item.next_required_action, item);
  const goName = TAB_NAME[next.tab];
  const verdict = next.needs == null ? null : actorCanAct(next.needs, roles, { portalAvailable });
  const note = verdict && verdict.allowed !== true ? `${verdict.allowed === false ? "You cannot do this" : "Your role could not be checked"}${verdict.reason ? `: ${verdict.reason}` : ""}` : "";
  const action = goName ? `<button type="button" class="eap-btn eap-btn--primary" data-eap-open-tab="${esc(next.tab)}" aria-label="Open ${esc(goName)}" title="Open ${esc(goName)}"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><path d="M3 8h9M8.5 4.5L12 8l-3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"></path></svg><span class="eap-btn-text">Open ${esc(goName)}</span></button>` : "";
  return `<section class="eap-group eap-status-card" data-testid="server-status" aria-label="Next step">
    <div class="eap-next-row">
      <p class="eap-next-label"${next.detail ? ` title="${esc(next.detail)}"` : ""}><span class="eap-visually-hidden">Next step: </span>${esc(next.label)}</p>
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
  // "Enter" means the data is on the government portal; before that, it lights once entry is authorised
  const entered = s.portalVerified || s.portal.code === "SAVE_CONFIRMED_PENDING_VERIFICATION";
  const entryOk = entered || (s.dataReady && s.authorized);
  const kind = (info, done) => (done ? "done" : info.tone === "danger" ? "bad" : info.tone === "warning" ? "warn" : "todo");
  const steps = [
    ["Prepare", "Preparation", kind(s.preparation, s.preparation.tone === "success"), `${s.preparation.label} (${s.counts.complete ?? 0}/${s.counts.required ?? 0} items)`],
    ["Validate", "Validation", kind(s.validation, s.validation.tone === "success"), s.validation.label],
    ["Approve", "Approval", kind(s.approval, s.approval.tone === "success"), s.approval.label],
    ["Enter", "Portal entry", kind({ tone: s.dataReady && !s.authorized ? "warning" : "neutral" }, entryOk), entered ? "Entered on the government portal." : `${s.dataReady ? "Data ready" : "Not ready"}, ${s.authorized ? "authorised" : "not authorised"}. ${s.entryNote}${entryRule}`],
    ["Verify", "Verified on portal", kind(s.portal, s.portalVerified), s.portal.label],
  ];
  return `<ol class="eap-steps">${steps.map(([short, full, st, text]) => `<li class="eap-step" data-state="${st}" title="${esc(`${full}: ${text}`)}"><span class="eap-step-bar" aria-hidden="true"></span><span class="eap-step-name" aria-hidden="true">${esc(short)}</span><span class="eap-visually-hidden">${esc(`${full}: ${text}`)}</span></li>`).join("")}</ol>`;
}

function laneHtml({ key, name, tab, summary, steps, rows, reqs, stageRows = null, grid = true, changed = false }) {
  const link = tab ? `<button type="button" class="eap-link" data-eap-open-tab="${esc(tab)}">Open<span aria-hidden="true"> \u203a</span></button>` : "";
  const list = stageRows ? stageRows : [...rows, ...reqs.map(requirementRow)];
  const body = list.length ? list.join("") : itemRow({ kind: "ok", label: "Nothing outstanding" });
  return `<section class="eap-group eap-lane" data-lane-key="${esc(key)}" aria-labelledby="eapLane-${esc(key)}">
    <header class="eap-group-head"><h3 class="eap-group-title" id="eapLane-${esc(key)}">${esc(name)}</h3>${changed ? `<span class="eap-changed">Changed</span>` : ""}${summary ? `<span class="eap-asof">${esc(summary)}</span>` : ""}${link}</header>
    <div class="eap-lane-body">${steps || ""}<ul class="eap-chklist${stageRows && grid ? " eap-chklist--grid" : ""}">${body}</ul></div>
  </section>`;
}

/** Which recorded change belongs to which Overview row, and to which card. */
const CHANGED_ROWS = { "Portal Classification": "classification", "Regulatory purpose": "purpose", "Product description": "description",
  "Pharmacological action": "actions", "Portal entry fields": "portal_fields", "Controlled declarations": "declarations",
  "Approved product copy": "files", "Stability report": "files" };
const CHANGED_LANES = { details: ["classification", "purpose", "description", "declarations", "actions", "portal_fields"], composition: ["composition"], qc: ["qc"], documents: ["files"] };

function markChanged(lanes, changes) {
  if (!changes) return lanes;
  return lanes.map((lane) => ((CHANGED_LANES[lane.key] || []).some((k) => changes[k]) ? { ...lane, changed: true } : lane));
}

/** The Product Details lane lists the same seven cards, with the same standing, as the Product Details tab. */
function cardRows(cards, reqs, changes = null) {
  const kind = { done: "ok", waiting: "warn", todo: "warn", attention: "bad" };
  // while reopened, an untouched entry is not waiting for anyone: Finish changes gives its approval back
  // these three share one approval: changing any of them, or the portal text, means approving all of them again
  const shared = ["Regulatory purpose", "Product description", "Controlled declarations"];
  const sharedChanged = changes && ["details", "portal_text", "purpose", "description", "declarations"].some((k) => changes[k]);
  const untouched = (c) => changes && ((c.label === "To approve" && CHANGED_ROWS[c.title] && !changes[CHANGED_ROWS[c.title]] && !(shared.includes(c.title) && sharedChanged))
    || (c.title === "Approved" && c.state !== "done" && !changes.composition)
    || (c.title === "Approval" && c.label === "To approve" && changes.qc_was_approved && !changes.qc && !changes.files));
  const rows = cards.map((c) => (untouched(c) ? { ...c, state: "done", label: "Unchanged" } : c))
    .map((c) => itemRow({ kind: kind[c.state] || "warn", label: c.title, state: changes?.[c.title === "Approval" ? "qc" : CHANGED_ROWS[c.title]] ? `Changed \u00b7 ${c.label}` : c.label, hidden: c.state === "done" ? "In place: " : "Outstanding: " }));
  return [...rows, ...reqs.map(requirementRow)];
}

/**
 * The Composition lane shows its line counts, plus only what those counts do not already say: the title belongs to the Product
 * Details lane, an unapproved formulation is the "Approved" count, and a missing terminology mapping is first of all a line
 * without a source reference. Once every reference is set, a mapping still missing means the book has no portal name yet.
 */
function compositionRows(cards, reqs, changes = null) {
  const done = (title) => cards.some((c) => c.title === title && c.state === "done");
  const mapping = ["TERMINOLOGY_MAPPING_MISSING", "TERMINOLOGY_MAPPING_CANDIDATE_ONLY"];
  const repeated = ["COMPOSITION_LINE_OPTIONS_INCOMPLETE", "COMPOSITION_TITLE_MISSING", "COMPOSITION_AWAITING_REVIEW", "COMPOSITION_AWAITING_APPROVER", ...mapping];
  if (!done("Approved")) repeated.push("APPROVED_FORMULATION_MISSING");
  if (cards.some((c) => c.label === "No lines yet")) repeated.push("SOURCE_RESOLUTION_MISSING", "COMPOSITION_SOURCE_MISSING", "COMPOSITION_LINES_NOT_SEEDED", "COMPOSITION_REVIEW_NOT_SEEDED", "COMPOSITION_NOT_ENTERED");
  const extra = done("Source reference") && reqs.some((b) => mapping.includes(b.code))
    ? [{ title: "Reference portal name", state: "todo", label: "Missing" }]
    : [];
  return cardRows([...cards, ...extra], reqs.filter((b) => !repeated.includes(b.code)), changes);
}

/** The second file of the Documents tab: not asked of classical products; otherwise the standing the QC Register already shows. */
function stabilityFile(item, qcCards) {
  if (String(item?.classification || "").toLowerCase() === "classical") return { title: "Stability report", state: "done", label: "Not needed", checked: true };
  const card = (qcCards || []).find((c) => c.title === "Stability report");
  return card ? { ...card, checked: card.state === "done" } : { title: "Stability report", state: "todo", label: "Missing", checked: false };
}

/** The two files as rows and the same step bar as the data lanes. A file has no approval of its own, so that step follows entry. */
function documentsLane(item, qcCards, reqs, stages, changes = null, copyState = null) {
  // the Documents tab's own reading of the file, when the page has it, so the two never disagree
  const approved = copyState || documentsStateOf(item).approved;
  const uploaded = approved.tone === "success" || approved.code === "REGISTERED";
  const report = stabilityFile(item, qcCards);
  const files = [{ title: "Approved product copy", state: uploaded ? "done" : "todo", label: approved.label, checked: approved.tone === "success" }, report];
  const prepared = uploaded && report.state === "done";
  const checked = prepared && files.every((f) => f.checked);
  const onPortal = stages.length > 0 && stages.every((s) => s.portalVerified);
  const entered = stages.length > 0 && stages.every((s) => s.portalVerified || s.portal.code === "SAVE_CONFIRMED_PENDING_VERIFICATION");
  const steps = [
    ["Prepare", "Files uploaded", prepared],
    ["Validate", "Files checked", checked],
    ["Approve", "Approval (the files are approved with the product's entries)", checked && stages.length > 0 && stages.every((s) => s.approval.tone === "success")],
    ["Enter", "Portal entry", entered],
    ["Verify", "Verified on portal", onPortal],
  ];
  return {
    key: "documents", name: "Documents", tab: "documents", summary: "", rows: [], reqs: [], grid: false,
    steps: `<ol class="eap-steps">${steps.map(([short, full, ok]) => `<li class="eap-step" data-state="${ok ? "done" : "todo"}" title="${esc(`${full}: ${ok ? "done" : "not yet"}`)}"><span class="eap-step-bar" aria-hidden="true"></span><span class="eap-step-name" aria-hidden="true">${esc(short)}</span><span class="eap-visually-hidden">${esc(`${full}: ${ok ? "done" : "not yet"}`)}</span></li>`).join("")}</ol>`,
    stageRows: cardRows(files, reqs.filter((b) => !["APPROVED_PRODUCT_COPY_MISSING", "ATTACHMENT_INTEGRITY_UNVERIFIED"].includes(b.code)), changes),
  };
}

export function boardHtml(item, { portalAvailable = false, detailsCards = null, compositionCards = null, qcCards = null, changes = null, copyState = null } = {}) {
  const entryRule = ` Being ready is not permission to enter: entry also needs authorisation for this product, a trusted preflight and the SASV desktop app.${portalAvailable ? "" : " This web version shows status only."}`;
  const buckets = { details: [], composition: [], qc: [], documents: [], other: [] };
  for (const b of allBlockers(item)) (buckets[LANE_OF_TAB[b.tab]] || buckets.other).push(b);
  // an untouched card of a reopened product is not waiting for an approval or a revision
  for (const lane of ["details", "composition", ...(changes?.qc_was_approved && !changes.files ? ["qc"] : [])]) {
    if (changes && ![...CHANGED_LANES[lane], ...(lane === "details" ? ["details", "portal_text"] : [])].some((k) => changes[k])) buckets[lane] = buckets[lane].filter((b) => !/AWAITING_(APPROVER|REVIEW)|REVISION_OPEN/.test(b.code));
  }
  // While reopened, everything is set back to "in review" (and a draft formulation opened) until Finish changes. A part nobody
  // has touched still stands as it was, so its step bar says so, like its rows do.
  const STEP_KEYS = { details: [...CHANGED_LANES.details, "details", "portal_text"], composition: ["composition"], ...(changes?.qc_was_approved ? { qc: ["qc", "files"] } : {}) };
  const kept = { tone: "success", label: "Unchanged since reopening" };
  const stages = stageList(item).map((s) => (changes && STEP_KEYS[s.tab] && !STEP_KEYS[s.tab].some((k) => changes[k]) ? { ...s, preparation: kept, validation: kept, approval: kept } : s));
  const lanes = stages.map((s) => ({
    key: s.tab,
    name: s.label,
    tab: s.tab,
    summary: "",
    steps: stepsHtml(s, entryRule),
    rows: [],
    reqs: buckets[s.tab] || [],
    stageRows: s.tab === "details" && detailsCards
      // requirements the seven cards already show are not repeated; anything else the server reports is still listed
      ? cardRows(detailsCards, (buckets.details || []).filter((b) => !STAGE_ITEMS.details.some(([, codes]) => codes.includes(b.code))), changes)
      : s.tab === "composition" && compositionCards
        ? compositionRows(compositionCards, buckets.composition || [], changes)
        : s.tab === "qc" && qcCards
        ? cardRows(qcCards, (buckets.qc || []).filter((b) => !/^QC_AWAITING_/.test(b.code) && !STAGE_ITEMS.qc.some(([, codes]) => codes.includes(b.code))), changes)
        : stageItemRows(s.tab, s.preparation.tone === "success", buckets[s.tab] || []),
    grid: !((s.tab === "details" && detailsCards) || (s.tab === "composition" && compositionCards) || (s.tab === "qc" && qcCards)),
  }));
  lanes.push(documentsLane(item, qcCards, buckets.documents, stages, changes, copyState));
  // Licence and portal: the things that sit around the three data stages. Each row ticks when nothing is reported against it.
  const o = buckets.other;
  const licenceDefs = [
    ["Licence identity", o.filter((b) => b.category === "IDENTITY").map((b) => b.code), true],
    ["Portal outcome reconciled", o.filter((b) => b.category === "EXECUTION").map((b) => b.code), true],
    ["Portal check up to date", o.filter((b) => ["SOURCE_CHANGED_AFTER_PORTAL_VERIFICATION", "QC_PORTAL_VERIFICATION_PENDING"].includes(b.code) || b.category === "STALE").map((b) => b.code), true],
    ["No portal run in progress", o.filter((b) => b.category === "IN_FLIGHT" || b.code === "ACTIVE_RUN").map((b) => b.code), true],
  ];
  let licenceRows = itemRowsFor(licenceDefs, o, { compact: false });
  const execution = o.filter((b) => b.category === "EXECUTION");
  if (changes && execution.length && execution.every((b) => b.code === "AMBIGUOUS_SAVE_UNRECONCILED")) {
    licenceRows[1] = itemRow({ kind: "warn", label: "Portal result to record", info: { action: "An earlier save by the desktop app was not confirmed. Check the portal, then press Finish changes: it records that you checked.", area: "Portal", code: "" }, hidden: "Outstanding: " });
  }
  lanes.push({ key: "licence", name: "Licence and portal", tab: "readiness", summary: "", steps: "", rows: [], reqs: [], stageRows: licenceRows, grid: false });
  return `<div class="eap-board" role="group" aria-label="Where this product stands and what is outstanding">${markChanged(lanes, changes).map(laneHtml).join("")}</div>`;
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

export function formatBytes(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v < 0) return "unknown size";
  if (v < 1024) return `${v} bytes`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KiB`;
  return `${(v / 1024 / 1024).toFixed(2)} MiB`;
}

/* ---------------------------------- history ---------------------------------- */

export function historyHtml(item, { stageReview = [], serverGap = true, userId = null } = {}) {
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
    ${serverGap ? `<p class="eap-muted eap-note">A complete audit log is not available yet: the server has no read endpoint for the audit trail. The entries above are the per-product evidence you are authorised to read today (portal times, saved sections and the supporting-document versions), not a full history. Audit records are never edited or removed.</p>` : ""}
    ${item.asOf ? `<p class="eap-muted">Server data as of ${esc(formatIst(item.asOf))}.</p>` : ""}
  </div>`;
}
