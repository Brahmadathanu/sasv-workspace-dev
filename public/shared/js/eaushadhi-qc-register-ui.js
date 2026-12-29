/**
 * QC Register screen (all products, web and desktop). Uses only the canonical server RPCs through eaushadhi-qc-register.js.
 * One study per product, shown as cards. The first "Save study" is pressed by a person; after that changes save by themselves.
 * Nothing is written just by opening the tab. Every action is a button with data-qcr="<action>"; the server decides readiness,
 * permission, locking and reopening.
 */
import { lockedCard, note, portalCard, portalRow } from "./eaushadhi-portal-cards.js";
import { reportStoragePath, TONE_CLASS } from "./eaushadhi-documents.js";
import {
  NA_CODE, DATE_BASIS, FACT_KEYS, FACT_LABELS, ACCELERATED_MONTHS, CROSS_SECTIONAL_TEXT, protocolCode, protocolChoices, draftFromPayload, payloadFromDraft,
  hasStudyEvidence, switchImpact, describeStudy, sourceKeyFor, emptyFactEvidence, factEvidenceProblem, withReportBinding, withStudyDefaults, newStudyDraft, qcCardStates, missingForApproval, reportNeedsBinding, qcMessage, isStale,
} from "./eaushadhi-qc-register.js";

const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const chip = (tone, label) => `<span class="status-chip ${esc(TONE_CLASS[tone] || "gray")}">${esc(label)}</span>`;
const REOPEN_CONFIRM_WORD = "REOPEN";
const CROSS = "CROSS_SECTIONAL";
const CROSS_LABEL = "Cross Sectional Approach (API Vol VIII)";
const REOPEN_REASON = "Reopened to correct the approved QC Register study.";
const AUTOSAVE_MS = 900;

const svg = (body) => `<svg class="ea-doc-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
const ICONS = {
  view: svg('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>'),
  documents: svg('<path d="M5 12h14M13 6l6 6-6 6"/>'),
  save: svg('<path d="M5 3h11l3 3v15H5zM8 3v5h7V3M8 21v-7h8v7"/>'),
  approve: svg('<polyline points="20 6 9 17 4 12"/>'),
  reopen: svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>'),
  cancel: svg('<path d="M18 6 6 18M6 6l12 12"/>'),
};
/** Icon and words on wide screens; the icon alone on narrow ones, the words kept for screen readers. */
const qcrButton = (action, label, icon, { primary = false, attrs = "", hint = true } = {}) =>
  `<button type="button" class="icon-btn with-label ea-doc-btn ${primary ? "primary ea-btn ea-btn--primary" : "ea-btn ea-btn--secondary"}" data-qcr="${action}"${hint ? ` title="${esc(label)}"` : ""}${attrs}>${ICONS[icon]}<span class="ea-doc-btn-label">${esc(label)}</span></button>`;

export function createQcRegisterUi({ api, host, canWrite, toast, onChanged = () => {}, confirmDiscard = async () => true, onOpenDocuments = () => {}, onOpenReport = null, onLoaded = () => {}, approvalBlock = () => "", portal = null, portalRule = null }) {
  const S = { notYet: false, productId: null, loading: false, error: "", data: null, selected: null, draft: {}, ack: false, verifyOpen: false, facts: emptyFactEvidence(),
    attest: false, reopenOpen: false, reopenReason: REOPEN_REASON, reopenWord: "", busy: false, notice: "", dirty: false, token: 0, labsFailed: false, labsBusy: false,
    saveState: "", edits: 0 };
  let timer = null;
  let saving = false;

  const study = () => (S.data?.state?.studies || []).find((x) => x.preparation_id === S.selected) || null;
  const prep = () => (S.data?.preparations || []).find((x) => x.preparation_id === S.selected) || null;
  const productClass = () => S.data?.state?.product_class || "";
  const options = () => S.data?.options || [];
  const code = () => protocolCode(options(), S.draft.testing_protocol_term_id);
  const savedDraft = () => draftFromPayload(prep()?.draft_payload);
  const verified = () => prep()?.preparation_status === "VERIFIED";
  const frozen = () => S.data?.state?.canonical_freeze?.frozen === true;
  /** While the document system is being switched over the server refuses every change; the screen is read-only, not a row of buttons that fail. */
  const writable = () => canWrite() && !S.busy && !frozen();
  const editable = () => canWrite() && !frozen() && !verified();
  const reopenReady = () => S.reopenReason.trim().length >= 10 && S.reopenWord === REOPEN_CONFIRM_WORD && writable();
  const impactNow = () => (S.selected === "new" ? null : switchImpact({ from: protocolCode(options(), savedDraft().testing_protocol_term_id), to: code(),
    hasEvidence: hasStudyEvidence(savedDraft(), Boolean(study()?.latest_report)), hasReport: Boolean(study()?.latest_report) }));

  const missing = () => missingForApproval(S.draft, code(), study());
  const needsBinding = () => S.selected !== "new" && code() !== NA_CODE && reportNeedsBinding(savedDraft(), study());
  const blockedBy = () => (S.selected === "new" ? "" : approvalBlock(S.selected) || "");
  const canApprove = () => writable() && !S.dirty && !needsBinding() && missing().length === 0 && !blockedBy();

  function cancelAutosave() { if (timer) clearTimeout(timer); timer = null; }

  function pick(id) {
    cancelAutosave();
    S.selected = id;
    S.draft = id === "new" ? newStudyDraft(options(), productClass()) : savedDraft();
    S.ack = false; S.verifyOpen = false; S.reopenOpen = false; S.reopenReason = REOPEN_REASON; S.reopenWord = ""; S.attest = false; S.facts = emptyFactEvidence();
    S.dirty = false; S.notice = ""; S.saveState = "";
  }

  async function load(productId, { keepSelection = true } = {}) {
    const token = ++S.token;
    S.productId = productId; S.loading = true; S.error = ""; if (!S.data) paint();
    try {
      const data = await api.load(productId);
      if (token !== S.token) return;
      S.data = data; S.labsFailed = data.labsFailed === true;
      const ids = (data.state?.studies || []).map((x) => x.preparation_id);
      const designated = data.state?.designation?.preparation_id;
      const keep = keepSelection && S.selected && ids.includes(S.selected);
      // one study per product: the one used for portal entry
      if (!keep) pick(ids.includes(designated) ? designated : ids[0] || "new"); else if (!S.dirty) S.draft = savedDraft();
    } catch (e) {
      console.warn("[eaushadhi] QC Register load failed", e?.message || e);
      if (token === S.token) { S.error = qcMessage(e, "The QC Register could not be loaded. Reload the page."); S.notYet = e?.notYet === true; }
    } finally {
      if (token === S.token) { S.loading = false; paint(); onLoaded(); }
    }
  }

  async function guarded(fn, { success } = {}) {
    if (!writable()) return;
    S.busy = true; paint();
    try {
      const result = await fn();
      if (result?.ok === false) {
        S.notice = result.message || "The action could not be completed.";
        toast?.(S.notice, "error");
      } else { if (success) { toast?.(success, "success"); S.notice = ""; } await load(S.productId); onChanged(); }
    } catch (e) {
      // the real outcome is shown and the authoritative state is re-read; a failure is never reported as a success
      S.notice = qcMessage(e);
      toast?.(S.notice, "error");
      if (isStale(e)) { S.dirty = false; await load(S.productId); }
    } finally { S.busy = false; paint(); }
  }

  async function writeStudy() {
    const productId = S.productId;
    const selected = S.selected;
    const edits = S.edits;
    let payload = payloadFromDraft(S.draft, options());
    if (code() !== NA_CODE) payload = withReportBinding(payload, study());
    const r = await api.save({ productId, preparationId: selected === "new" ? null : selected, sourceKey: selected === "new" ? sourceKeyFor(productId, S.data.preparations) : prep().source_key,
      rowVersion: prep()?.row_version ?? 0, payload });
    if (S.productId !== productId) return false;
    S.selected = r.preparation_id;
    if (S.edits === edits) S.dirty = false;
    S.ack = false;
    return true;
  }

  async function autosave() {
    timer = null;
    if (saving) { schedule(); return; }
    if (!S.dirty || S.selected === "new" || !editable() || S.busy) return;
    if (impactNow()?.needsAck && !S.ack) return;
    saving = true; S.saveState = "saving"; paintSaveState();
    try {
      if (await writeStudy()) {
        await load(S.productId);
        S.saveState = S.dirty ? "unsaved" : "saved";
        onChanged();
        if (S.dirty) schedule();
      }
    } catch (e) {
      S.saveState = "failed"; S.notice = qcMessage(e); toast?.(S.notice, "error");
      if (isStale(e)) { S.dirty = false; await load(S.productId); }
    } finally { saving = false; paint(); }
  }

  function schedule() {
    cancelAutosave();
    if (S.selected === "new" || !editable()) return;
    timer = setTimeout(() => { void autosave(); }, AUTOSAVE_MS);
  }

  const actions = {
    save: () => guarded(async () => (await writeStudy()) ? { ok: true } : { ok: false }, { success: "Study saved." }),
    "verify-open": () => {
      S.verifyOpen = true; S.attest = false;
      S.facts = emptyFactEvidence({ crossSectional: code() === "OTHER" && S.draft.other_testing_protocol_text === CROSS_SECTIONAL_TEXT });
      paint();
    },
    "open-report": () => {
      const path = reportStoragePath(S.productId, S.selected, study()?.latest_report);
      if (path) void onOpenReport?.(path);
    },
    "verify-cancel": () => { S.verifyOpen = false; paint(); },
    verify: () => guarded(async () => {
      const na = code() === NA_CODE;
      await api.verify({ preparationId: S.selected, rowVersion: prep().row_version, attest: S.attest, naStudy: na, facts: S.facts });
      S.verifyOpen = false; S.attest = false; return { ok: true };
    }, { success: "Study approved." }),
    "reopen-open": () => { S.reopenOpen = true; S.reopenReason = REOPEN_REASON; S.reopenWord = ""; paint(); },
    "reopen-cancel": () => { S.reopenOpen = false; paint(); },
    reopen: () => guarded(async () => {
      if (!reopenReady() && !S.busy) return { ok: false, message: "Give a reason and type REOPEN." };
      await api.reopen({ preparationId: S.selected, rowVersion: prep().row_version, reason: S.reopenReason, confirmWord: S.reopenWord });
      S.reopenOpen = false; S.reopenWord = ""; return { ok: true };
    }, { success: "Study reopened for editing." }),
    reload: () => load(S.productId, { keepSelection: true }),
    "reload-labs": async () => {
      S.labsBusy = true; paint();
      try { const r = await api.loadLabs(); S.data.labs = r.labs; S.labsFailed = r.failed; } finally { S.labsBusy = false; paint(); }
    },
  };

  const off = (applies) => (editable() && applies ? "" : " disabled");
  function input(label, id, applies, { type = "text", span = "", extra = "", note = "" } = {}) {
    return `<label class="form-field ${span}"><span>${esc(label)}${note ? ` <span class="qcr-own">${esc(note)}</span>` : ""}</span><input class="sasv-control" type="${type}" data-qcr-field="${id}" value="${esc(S.draft[id])}"${extra}${off(applies)}></label>`;
  }
  function notes(label, id, applies) {
    return `<label class="form-field"><span>${esc(label)} <span class="qcr-own">Not sent to portal</span></span><textarea class="sasv-control" rows="2" data-qcr-field="${id}"${off(applies)}>${esc(S.draft[id])}</textarea></label>`;
  }
  /** Explanations live behind the card title's info icon (same popover as Product Details). */
  const tip = (title, text) => (text ? `<button type="button" class="eap-info-btn ea-card-info" aria-label="About ${esc(title)}" aria-expanded="false" data-eap-info data-info-title="${esc(title)}" data-info-action="${esc(text)}"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 7.2v3.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" fill="none"/><circle cx="8" cy="5" r=".9" fill="currentColor"/></svg></button>` : "");
  const head = (title, info, beside = "", actionsHtml = "") => `<div class="ux6-section-head"><div class="section-title-row"><h3 class="section-title">${esc(title)}</h3>${beside}${tip(title, info)}</div>${actionsHtml}</div>`;
  const card = (title, body, info = "") => `<section class="section-card">${head(title, info)}${body}</section>`;

  function saveStateHtml() {
    const label = { saving: "Saving\u2026", saved: "Saved", failed: "Save failed", unsaved: "Unsaved changes" }[S.saveState] || "";
    return `<span class="ea-autosave is-${esc(S.saveState || "idle")}" data-qcr-save-state role="status"${label ? "" : " hidden"}>${esc(label)}</span>`;
  }
  function paintSaveState() { const el = host()?.querySelector("[data-qcr-save-state]"); if (el) el.outerHTML = saveStateHtml(); }

  function statusChip() {
    if (S.selected === "new") return chip("neutral", "Not saved yet");
    const d = describeStudy(study(), S.data.state.designation);
    return chip(d.status.tone, d.status.label === "Verified" ? "Approved" : d.status.label);
  }

  /** The value the approver is confirming, as a person reads it. */
  function factValue(key) {
    const d = S.draft;
    const day = (v) => String(v || "").replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3-$2-$1");
    if (key === "testing_protocol") return code() === "OTHER" ? d.other_testing_protocol_text : options().find((o) => String(o.term_id) === String(d.testing_protocol_term_id))?.label;
    if (key === "batches") return String(d.batches || "").split(",").filter(Boolean).join(", ");
    if (key === "shelf_life_months") return d.shelf_life_months ? `${d.shelf_life_months} months` : "";
    return day(d[key]);
  }

  function factRow(k) {
    const f = S.facts[k];
    const label = FACT_LABELS[k];
    return `<li class="qcr-fact"><span class="qcr-fact-name">${esc(label)}</span><span class="qcr-fact-value">${esc(factValue(k) || "\u2014")}</span>
      <label class="qcr-fact-src"><input type="checkbox" data-qcr-fact="${k}" data-prop="supported_by_report"${f.supported_by_report ? " checked" : ""}> In the report</label>
      ${f.supported_by_report ? "" : `<input class="sasv-control qcr-fact-note" data-qcr-fact="${k}" data-prop="evidence_note" aria-label="${esc(label)}: where it comes from" placeholder="Where it comes from" value="${esc(f.evidence_note)}">`}</li>`;
  }

  function verifyPanel(na) {
    if (!S.verifyOpen) return "";
    return `<dialog class="qcr-approve" data-qcr-dialog aria-labelledby="qcrApproveTitle"><h4 class="qcr-approve-title" id="qcrApproveTitle">Approve this study</h4>
      ${na ? `<p class="muted-note">Confirms that 'Not applicable' is correct for this Classical product.</p>`
        : `<ul class="qcr-facts">${FACT_KEYS.map(factRow).join("")}</ul>`}
      <label class="qcr-attest"><input type="checkbox" data-qcr-attest${S.attest ? " checked" : ""}> I have checked these ${na ? "details" : "against the stability report"}.</label>
      ${!na && S.attest && factEvidenceProblem(S.facts) ? `<p class="muted-note">${esc(factEvidenceProblem(S.facts))}</p>` : ""}
      ${S.notice ? `<p class="muted-note" role="alert">${esc(S.notice)}</p>` : ""}
      <div class="qcr-approve-actions">${qcrButton("verify-cancel", "Cancel", "cancel", { hint: false })}
      ${qcrButton("verify", "Approve study", "approve", { primary: true, hint: false, attrs: ` data-edit-action="true"${S.attest && (na || !factEvidenceProblem(S.facts)) && writable() ? "" : " disabled"}` })}</div></dialog>`;
  }

  function reopenPanel() {
    if (!S.reopenOpen) return "";
    return `<div class="qcr-panel"><h4 class="section-title">Reopen this study</h4>
      <p class="muted-note">The study can then be edited, and must be approved again. The person who approved it cannot reopen it.</p>
      <label class="form-field"><span>Reason for reopening</span><textarea class="sasv-control" rows="2" data-qcr-reason>${esc(S.reopenReason)}</textarea></label>
      <label class="form-field"><span>Type ${REOPEN_CONFIRM_WORD} to confirm</span><input class="sasv-control" type="text" autocomplete="off" spellcheck="false" data-qcr-word value="${esc(S.reopenWord)}"></label>
      <div class="action-row"><button type="button" class="icon-btn with-label primary ea-btn ea-btn--primary" data-qcr="reopen" data-edit-action="true"${reopenReady() ? "" : " disabled"}>Reopen study</button>
      <button type="button" class="icon-btn with-label ea-btn ea-btn--secondary" data-qcr="reopen-cancel">Cancel</button></div></div>`;
  }

  function protocolCard() {
    const c = code();
    const isNew = S.selected === "new";
    const isCross = c === "OTHER" && S.draft.other_testing_protocol_text === CROSS_SECTIONAL_TEXT;
    const choices = protocolChoices(options(), productClass());
    const other = choices.find((o) => o.code === "OTHER");
    const selected = isCross ? CROSS : String(S.draft.testing_protocol_term_id || "");
    const rows = (other ? [{ term_id: CROSS, label: CROSS_LABEL }] : []).concat(choices);
    const current = options().find((o) => String(o.term_id) === selected);
    if (current && !rows.includes(current) && !choices.includes(current)) rows.push(current);
    const impact = impactNow();
    return `<section class="section-card${verified() ? " is-verified" : ""}" id="qcRegister">
      ${head("Testing protocol", c === NA_CODE ? "Classical product: no stability study is needed, so the fields below are not used." : "Choose the type of study. Fields that do not apply to it stay switched off.")}
      <div class="form-grid">
        <label class="form-field"><span>Type of study</span><select class="sasv-control" data-qcr-field="testing_protocol_term_id"${off(true)}><option value="">Choose protocol</option>
          ${rows.map((o) => `<option value="${esc(o.term_id)}"${String(o.term_id) === selected ? " selected" : ""}>${esc(o.label)}</option>`).join("")}</select></label>
        ${input("Other testing protocol", "other_testing_protocol_text", c === "OTHER" && !isCross)}
      </div>
      ${impact ? `<p class="muted-note qcr-switch">${esc(impact.text)}</p>${impact.needsAck ? `<label><input type="checkbox" data-qcr-ack${S.ack ? " checked" : ""}> I understand.</label>` : ""}` : ""}
      </section>`;
  }

  /** Status and actions for the whole study: the last card of the form. */
  function studyBar() {
    const isNew = S.selected === "new";
    const c = code();
    const gaps = missing();
    const bind = needsBinding();
    const button = (action, label, icon, primary, enabled) => qcrButton(action, label, icon, { primary, attrs: ` data-edit-action="true"${enabled ? "" : " disabled"}` });
    const buttons = frozen() ? "" : [
      isNew || (bind && !verified()) ? button("save", "Save study", "save", true, writable() && Boolean(c)) : "",
      !isNew && !verified() ? button("verify-open", "Approve", "approve", !bind, canApprove()) : "",
      !isNew && verified() ? button("reopen-open", "Reopen", "reopen", false, writable()) : "",
    ].join("");
    const info = verified() ? "Approved and locked. To change it, a different approver reopens it."
      : "Save study saves all the cards, and you can save before everything is filled in. After that, changes save by themselves. A different person from the one who saved the study approves it.";
    // only what needs attention now stays on the card
    const note = frozen() ? "Changes are paused for a few minutes while the document system is being switched over. You can read everything here; nothing needs to be done."
      : verified() || isNew ? ""
      : bind ? "The checked report is not yet part of the saved study. Press Save study."
      : S.saveState === "failed" ? "The latest change is not saved." : blockedBy();
    return `<section class="section-card${verified() ? " is-verified" : ""}" data-testid="qcr-bar">
      ${head("Study", info, statusChip() + saveStateHtml(), `<div class="ux6-section-actions"><div class="action-row">${buttons}</div></div>`)}
      <p class="muted-note" data-qcr-missing${!verified() && !frozen() && gaps.length ? "" : " hidden"}>${missingText(gaps)}</p>
      ${note ? `<p class="muted-note"${frozen() ? ' role="status"' : ""}>${esc(note)}</p>` : ""}
      ${S.notice ? `<p class="muted-note" role="status" aria-live="polite">${esc(S.notice)}</p>` : ""}
      ${verifyPanel(c === NA_CODE)}${reopenPanel()}</section>`;
  }
  const missingText = (gaps) => esc(`Still needed before approval (${gaps.length}): ${gaps.join(", ")}.`);

  function cards() {
    const c = code();
    const applies = Boolean(c) && c !== NA_CODE;
    const labs = S.data?.labs || [];
    const lab = S.draft.portal_laboratory_candidate || "";
    const names = labs.map((l) => l.label);
    if (lab && !names.includes(lab)) names.push(lab);
    const st = study();
    const report = c === NA_CODE ? "Stability report not required" : S.selected === "new" || !st ? "Report missing" : describeStudy(st, S.data.state.designation).report.label;
    const radio = (value, label) => `<label><input type="radio" name="qcrMode" data-qcr-field="quality_control_mode" value="${value}"${S.draft.quality_control_mode === value ? " checked" : ""}${off(applies)}> ${label}</label>`;
    return [
      card("Study period", `<div class="form-grid qcr-grid-3">
          ${input("Study start date", "study_start_date", applies, { type: "date" })}
          ${input("Study end date", "study_end_date", applies, { type: "date" })}
          ${input("Report date", "report_date", applies, { type: "date" })}
          ${input("Shelf life (months)", "shelf_life_months", applies && !ACCELERATED_MONTHS[c], { extra: ' inputmode="numeric"' })}
          <label class="form-field qcr-span-2"><span>How the dates were taken</span><select class="sasv-control" data-qcr-field="date_basis"${off(applies)}><option value="">Not chosen</option><option value="${DATE_BASIS}"${S.draft.date_basis === DATE_BASIS ? " selected" : ""}>Operator-reviewed manufacturing span</option></select></label>
        </div>`),
      card("Batches and laboratory", `<div class="form-grid qcr-grid-2">
          ${input("Batch numbers (comma-separated, no spaces)", "batches", applies, { span: "form-span-2" })}
          <fieldset class="form-field qcr-mode"><legend>Laboratory status</legend>${radio("IN", "In-house")} ${radio("OUT", "Outside lab")}</fieldset>
          <label class="form-field"><span>Laboratory on the portal</span><select class="sasv-control" data-qcr-field="portal_laboratory_candidate"${off(applies)}><option value="">Choose laboratory</option>${names.map((n) => `<option value="${esc(n)}"${n === lab ? " selected" : ""}>${esc(n)}</option>`).join("")}</select>
            ${S.labsFailed ? `<span class="muted-note" role="alert">The list of laboratories could not be loaded. <button type="button" class="icon-btn with-label ea-btn ea-btn--secondary" data-qcr="reload-labs"${S.labsBusy ? " disabled" : ""}>${S.labsBusy ? "Loading\u2026" : "Try again"}</button></span>` : ""}</label>
          ${input("Report issued by", "source_report_issuer", applies, { note: "Not sent to portal" })}
          ${input("Laboratory approval number", "source_report_approval_no", applies, { note: "Not sent to portal" })}
        </div>`),
      card("Evidence notes", `<div class="qcr-notes">${notes("Notes on the dates", "date_evidence_note", applies)}${notes("Notes on the report date", "report_date_evidence_note", applies)}${notes("Other notes on the report", "report_evidence_note", applies)}</div>`),
      // The report is collected ONCE, in the Documents tab. This register only shows what the server says about it and points there.
      card("Stability report", `<div class="qcr-report-row" data-testid="qcr-report-reference"><p class="muted-note">${esc(report)}</p>
          ${c === NA_CODE ? "" : onOpenReport && study()?.latest_report?.expected_file_name ? qcrButton("open-report", "View report", "view") : qcrButton("open-documents", "Open Documents", "documents")}</div>`,
        c === NA_CODE ? "A Not applicable study needs no report." : "The report file is added and checked in the Documents tab."),
    ].join("");
  }

  /** The portal steps belong to one study only: the approved one chosen for portal entry. Desktop app only. */
  function portalHtml() {
    if (!portal) return "";
    const title = "QC Register entry";
    const rule = portalRule?.() || {};
    if (rule.notNeeded) return portalCard({ title, state: "notneeded", rows: portalRow(true, "Classical product, regular shelf life", "Not needed"), body: note("Nothing to enter in the portal's QC Register for this product.") });
    if (!portal.available()) return lockedCard({ title, text: "Save the stability study on the portal.", button: "Check page" });
    const approved = S.selected !== "new" && verified() && !S.dirty;
    const chosen = S.data.state?.designation?.preparation_id === S.selected;
    if (!approved || !chosen) return portalCard({ title, rows: portalRow(approved, "Study approved and saved") + portalRow(chosen, "This study chosen for portal entry") });
    if (code() === NA_CODE) return portalCard({ title, body: note(rule.accessSought ? "'Apply for access of shelf life' is chosen, so the portal needs a real stability study." : "A 'Not applicable' study is not entered on the portal.") });
    portal.show(S.productId, S.selected, prep()?.row_version);
    return portal.html();
  }

  function paint() {
    const el = host();
    if (!el) return;
    if (S.loading && !S.data) { el.innerHTML = card("QC Register", `<p class="muted-note">Loading\u2026</p>`); return; }
    if (S.error && !S.data) { el.innerHTML = card("QC Register", `<p class="muted-note">${esc(S.error)}</p>${S.notYet ? "" : `<button type="button" class="icon-btn with-label ea-btn ea-btn--secondary" data-qcr="reload">Try again</button>`}`); return; }
    if (!S.data || !S.selected) return;
    // an autosave redraws the cards; keep the person's place
    const active = typeof document !== "undefined" ? document.activeElement : null;
    const keep = active && el.contains(active) && active.dataset?.qcrField ? { field: active.dataset.qcrField, value: active.value, at: active.selectionStart } : null;
    const ticked = active && el.contains(active) && active.type === "checkbox" ? (active.dataset.qcrFact ? `[data-qcr-fact="${active.dataset.qcrFact}"]` : "") : "";
    el.innerHTML = protocolCard() + cards() + studyBar() + portalHtml();
    const dialog = el.querySelector?.("[data-qcr-dialog]");
    if (dialog?.showModal) {
      dialog.showModal();
      // Escape closes this pop-up only, not the product window behind it
      dialog.addEventListener("keydown", (e) => { if (e.key === "Escape") e.stopPropagation(); });
      dialog.addEventListener("cancel", (e) => { e.preventDefault(); actions["verify-cancel"](); });
      if (ticked) dialog.querySelector(ticked)?.focus({ preventScroll: true });
    }
    if (keep) {
      const next = [...el.querySelectorAll(`[data-qcr-field="${keep.field}"]`)].find((n) => n.type !== "radio" || n.value === keep.value);
      if (next && !next.disabled) { next.focus({ preventScroll: true }); if (keep.at != null) { try { next.setSelectionRange(keep.at, keep.at); } catch { /* not a text field */ } } }
    }
  }

  /** Typing never repaints (that would drop focus and swallow the click on the button); the confirm buttons are updated in place. */
  function syncButtons() {
    const el = host();
    const verifyBtn = el?.querySelector('[data-qcr="verify"]');
    if (verifyBtn) verifyBtn.disabled = !(S.attest && (code() === NA_CODE || !factEvidenceProblem(S.facts)) && writable());
    const reopenBtn = el?.querySelector('[data-qcr="reopen"]');
    if (reopenBtn) reopenBtn.disabled = !reopenReady();
    const approveBtn = el?.querySelector('[data-qcr="verify-open"]');
    if (approveBtn) approveBtn.disabled = !canApprove();
    const list = el?.querySelector("[data-qcr-missing]");
    if (list) { const gaps = missing(); list.textContent = `Still needed before approval (${gaps.length}): ${gaps.join(", ")}.`; list.hidden = verified() || frozen() || !gaps.length; }
  }

  function setProtocol(value) {
    const cross = value === CROSS;
    const term = cross ? String(options().find((o) => o.code === "OTHER")?.term_id ?? "") : value;
    let draft = { ...S.draft, testing_protocol_term_id: term };
    const next = protocolCode(options(), term);
    if (cross) draft.other_testing_protocol_text = CROSS_SECTIONAL_TEXT;
    else if (draft.other_testing_protocol_text === CROSS_SECTIONAL_TEXT) delete draft.other_testing_protocol_text;
    // defaults only start a study; they never overwrite one that already has details
    if (!hasStudyEvidence(savedDraft(), Boolean(study()?.latest_report))) draft = withStudyDefaults(draft, next);
    else if (ACCELERATED_MONTHS[next]) draft.shelf_life_months = ACCELERATED_MONTHS[next];
    S.draft = draft; S.ack = false;
  }

  function edited() { S.dirty = true; S.edits += 1; if (S.selected !== "new") S.saveState = "unsaved"; paintSaveState(); syncButtons(); }

  function onClick(event) {
    const step = event.target.closest("[data-qcp]");
    if (step && host()?.contains(step)) { portal?.click(step.dataset.qcp); return; }
    const btn = event.target.closest("[data-qcr]");
    if (!btn || !host()?.contains(btn)) return;
    const name = btn.dataset.qcr;
    if (name === "open-documents") { onOpenDocuments(S.productId); return; }
    const fn = actions[name];
    if (fn) void fn();
  }
  function onInput(event) {
    const t = event.target;
    if (t.dataset?.qcpTick) { portal?.tick(t.dataset.qcpTick, t.checked); return; }
    if (t.dataset?.qcrField) {
      const k = t.dataset.qcrField;
      if (!editable()) return;
      const before = S.draft[k];
      if (k === "testing_protocol_term_id") {
        if (event.type !== "change") return;
        setProtocol(t.value); edited(); paint(); schedule(); return;
      }
      if (before !== t.value) { S.draft[k] = t.value; edited(); }
      // save once the person has finished with the field, not on every keystroke
      if (event.type === "change") schedule(); else cancelAutosave();
    } else if (t.dataset?.qcrFact) {
      const f = S.facts[t.dataset.qcrFact];
      if (t.dataset.prop === "supported_by_report") { if (f.supported_by_report !== t.checked) { f.supported_by_report = t.checked; paint(); } } else { f[t.dataset.prop] = t.value; syncButtons(); }
    } else if (t.dataset?.qcrAttest !== undefined) { S.attest = t.checked; syncButtons(); }
    else if (t.dataset?.qcrAck !== undefined) { if (S.ack !== t.checked) { S.ack = t.checked; paint(); schedule(); } }
    else if (t.dataset?.qcrReason !== undefined) { S.reopenReason = t.value; syncButtons(); }
    else if (t.dataset?.qcrWord !== undefined) { S.reopenWord = t.value; syncButtons(); }
  }

  let bound = null;
  return {
    state: S,
    mount(productId) {
      const el = host();
      if (!Number.isInteger(productId) || productId <= 0) { if (el) el.innerHTML = ""; return; }
      if (el && bound !== el) { el.addEventListener("click", onClick); el.addEventListener("input", onInput); el.addEventListener("change", onInput); bound = el; }
      if (S.productId !== productId) { cancelAutosave(); Object.assign(S, { data: null, selected: null, notice: "", draft: {}, dirty: false, saveState: "" }); void load(productId, { keepSelection: false }); }
      else paint();
    },
    reload: () => load(S.productId),
    /** Redraws after the portal panel changes. */
    paintPortal: () => { if (S.data && !S.verifyOpen && !S.reopenOpen) paint(); },
    cardStates: (productId) => (S.productId === productId ? qcCardStates(S.data) : null),
    hasUnsaved: () => S.dirty === true,
    repaint: () => { if (S.data && !S.verifyOpen && !S.reopenOpen) paint(); },
  };
}
