/**
 * QC Register screen (all products, web and desktop). Uses only the canonical server RPCs through eaushadhi-qc-register.js.
 * Every action is a button with data-qcr="<action>"; nothing here decides readiness, permission or ordering: the server does.
 */
import { TONE_CLASS } from "./eaushadhi-documents.js";
import {
  NA_CODE, DATE_BASIS, FACT_KEYS, FACT_LABELS, protocolCode, protocolChoices, draftFromPayload, payloadFromDraft, hasStudyEvidence,
  switchImpact, describeStudy, sourceKeyFor, emptyFactEvidence, factEvidenceProblem, withReportBinding, qcMessage, isStale,
} from "./eaushadhi-qc-register.js";

const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const chip = (tone, label) => `<span class="status-chip ${esc(TONE_CLASS[tone] || "gray")}">${esc(label)}</span>`;

export function createQcRegisterUi({ api, host, canWrite, toast, onChanged = () => {}, confirmDiscard = async () => true }) {
  const S = { notYet: false, productId: null, loading: false, error: "", data: null, selected: null, draft: {}, ack: false, verifyOpen: false, facts: emptyFactEvidence(),
    attest: false, reopenOpen: false, reopenReason: "", designateOpen: false, designateReason: "", busy: false, notice: "", dirty: false, token: 0, labsFailed: false, labsBusy: false };

  const study = () => (S.data?.state?.studies || []).find((x) => x.preparation_id === S.selected) || null;
  const prep = () => (S.data?.preparations || []).find((x) => x.preparation_id === S.selected) || null;
  const productClass = () => S.data?.state?.product_class || "";
  const options = () => S.data?.options || [];
  const code = () => protocolCode(options(), S.draft.testing_protocol_term_id);
  const verified = () => prep()?.preparation_status === "VERIFIED";
  const frozen = () => S.data?.state?.canonical_freeze?.frozen === true;
  /** While the document system is being switched over the server refuses every change (save, verify, reopen, designate, upload); the screen is read-only, not a row of buttons that fail. */
  const writable = () => canWrite() && !S.busy && !frozen();
  const DESIGNATE_MIN = 10;

  function pick(id) {
    S.selected = id;
    const p = prep();
    S.draft = id === "new" ? { testing_protocol_term_id: "" } : draftFromPayload(p?.draft_payload);
    S.ack = false; S.verifyOpen = false; S.reopenOpen = false; S.designateOpen = false; S.designateReason = ""; S.attest = false; S.facts = emptyFactEvidence(); S.dirty = false; S.notice = "";
  }

  async function load(productId, { keepSelection = true } = {}) {
    const token = ++S.token;
    S.productId = productId; S.loading = true; S.error = ""; paint();
    try {
      const data = await api.load(productId);
      if (token !== S.token) return;
      S.data = data; S.labsFailed = data.labsFailed === true;
      const ids = (data.state?.studies || []).map((x) => x.preparation_id);
      const designated = data.state?.designation?.preparation_id;
      const keep = keepSelection && S.selected && (S.selected === "new" || ids.includes(S.selected));
      if (!keep) pick(designated || ids[0] || "new"); else if (S.selected !== "new" && !S.dirty) pick(S.selected);
    } catch (e) {
      console.warn("[eaushadhi] QC Register load failed", e?.message || e);
      if (token === S.token) { S.error = qcMessage(e, "The QC Register could not be loaded. Reload the page."); S.notYet = e?.notYet === true; }
    } finally {
      if (token === S.token) { S.loading = false; paint(); }
    }
  }

  async function guarded(fn, { success } = {}) {
    if (!writable() && !(fn && fn.allowWhenFrozen)) return;
    S.busy = true; paint();
    try {
      const result = await fn();
      if (result?.ok === false) {
        // the real outcome is shown and the authoritative state is re-read; a failure is never reported as a success
        S.notice = result.message || "The action could not be completed.";
        toast?.(S.notice, "error");
        if (result.stale || result.refresh) await load(S.productId);
      } else { const m = result?.message || success; if (m) { S.notice = m; toast?.(m, "success"); } await load(S.productId); onChanged(); }
    } catch (e) {
      S.notice = qcMessage(e);
      toast?.(S.notice, "error");
      if (isStale(e)) { S.dirty = false; await load(S.productId); }
    } finally { S.busy = false; paint(); }
  }

  /** Leaving the study being edited (another study, a new study, another product) asks first when there are unsaved changes. */
  async function okToLeave() {
    if (!S.dirty) return true;
    const ok = await confirmDiscard();
    if (ok) S.dirty = false;
    return ok;
  }

  const actions = {
    select: async (id) => { if (id === S.selected) return; if (!(await okToLeave())) return; pick(id); paint(); },
    "add-study": async () => { if (!(await okToLeave())) return; pick("new"); paint(); },
    save: () => guarded(async () => {
      const impact = switchImpact({ from: protocolCode(options(), draftFromPayload(prep()?.draft_payload).testing_protocol_term_id), to: code(),
        hasEvidence: hasStudyEvidence(draftFromPayload(prep()?.draft_payload), Boolean(study()?.latest_report)), hasReport: Boolean(study()?.latest_report) });
      if (impact?.needsAck && !S.ack) { S.notice = "Tick the confirmation under the protocol first."; return { ok: false, message: S.notice }; }
      let payload = payloadFromDraft(S.draft, options());
      if (code() !== NA_CODE) payload = withReportBinding(payload, study());
      const r = await api.save({ productId: S.productId, preparationId: S.selected === "new" ? null : S.selected, sourceKey: S.selected === "new" ? sourceKeyFor(S.productId, S.data.preparations) : prep().source_key,
        rowVersion: prep()?.row_version ?? 0, payload });
      S.selected = r.preparation_id; S.dirty = false; S.ack = false;
      return { ok: true };
    }, { success: "Study saved." }),
    "verify-open": () => { S.verifyOpen = true; paint(); },
    "verify-cancel": () => { S.verifyOpen = false; paint(); },
    verify: () => guarded(async () => {
      const na = code() === NA_CODE;
      await api.verify({ preparationId: S.selected, rowVersion: prep().row_version, attest: S.attest, naStudy: na, facts: S.facts });
      S.verifyOpen = false; S.attest = false; return { ok: true };
    }, { success: "Study verified." }),
    "reopen-open": () => { S.reopenOpen = true; paint(); },
    "reopen-cancel": () => { S.reopenOpen = false; paint(); },
    reopen: () => guarded(async () => {
      await api.reopen({ preparationId: S.selected, rowVersion: prep().row_version, reason: S.reopenReason });
      S.reopenOpen = false; S.reopenReason = ""; return { ok: true };
    }, { success: "Study reopened for editing." }),
    "designate-open": () => { S.designateOpen = true; paint(); },
    "designate-cancel": () => { S.designateOpen = false; S.designateReason = ""; paint(); },
    designate: () => guarded(async () => {
      const reason = S.designateReason.trim();
      if (reason.length < DESIGNATE_MIN) return { ok: false, message: `Write the reason for the change (at least ${DESIGNATE_MIN} characters).` };
      const r = await api.designate({ productId: S.productId, preparationId: S.selected, designationSeq: S.data.state.designation?.designation_seq ?? 0, reason });
      if (r.ok) { S.designateOpen = false; S.designateReason = ""; }
      return r.ok ? { ok: true } : { ok: false, message: r.message, stale: true };
    }, { success: "This study will now be used for portal entry." }),
    reload: () => load(S.productId, { keepSelection: true }),
    "reload-labs": async () => {
      S.labsBusy = true; paint();
      try { const r = await api.loadLabs(); S.data.labs = r.labs; S.labsFailed = r.failed; } finally { S.labsBusy = false; paint(); }
    },
  };

  async function onFile(file) {
    await guarded(async () => {
      const p = prep();
      const r = await api.uploadReport({ productId: S.productId, preparationId: S.selected, rowVersion: p.row_version, file, limits: S.data.state.limits });
      if (!r.ok) return r;
      // uploaded: success only if the byte check really succeeded; otherwise show the verifier's outcome and re-read the evidence state
      return r.verification?.ok && r.verification?.verified ? { ok: true, message: r.message } : { ok: false, refresh: true, message: r.message };
    });
  }
  async function checkReport() {
    // eligibility comes from the server (latest_report.can_check); the button is only drawn when it is true, this guards a stale screen
    const id = study()?.latest_report?.reservation_id;
    const canCheck = study()?.latest_report?.can_check === true;
    await guarded(async () => {
      if (!id || !canCheck) return { ok: false, refresh: true, message: "There is no uploaded report that can be checked right now." };
      const r = await api.docs.verifyDocument({ productId: S.productId, reservationId: id });
      if (r.ok && r.verified) return { ok: true, message: r.message };
      return { ok: false, refresh: true, message: r.message };
    });
  }

  function field(label, id, value, extra = "", span = "") {
    return `<label class="form-field ${span}">${esc(label)}<input data-qcr-field="${id}" value="${esc(value)}"${extra}${writable() && !verified() ? "" : " disabled"}></label>`;
  }

  function list() {
    const studies = S.data?.state?.studies || [];
    const des = S.data?.state?.designation;
    if (!studies.length) return `<p class="muted-note">No study has been entered for this product yet.</p>`;
    return `<ul class="qcr-studies" role="list">${studies.map((st) => {
      const d = describeStudy(st, des);
      const sel = st.preparation_id === S.selected;
      const protoLabel = st.protocol === NA_CODE ? "Not applicable" : options().find((o) => o.code === st.protocol)?.label || "No protocol chosen";
      return `<li class="qcr-study${sel ? " is-selected" : ""}">
        <button type="button" class="qcr-study-main" data-qcr="select" data-id="${esc(st.preparation_id)}" aria-pressed="${sel}">
          <span class="qcr-study-title">${esc(d.title)}${d.designated ? ` ${chip("success", "Used for portal entry")}` : ""}</span>
          <span class="muted-note">${esc(protoLabel)}</span>
          <span class="qcr-study-chips">${chip(d.status.tone, d.status.label)} ${chip(d.report.tone, d.report.label)}</span>
        </button>
        ${sel && !d.designated && !frozen() ? (d.canDesignate
          ? (S.designateOpen ? `<div class="qcr-panel"><h4 class="section-title">Use this study for portal entry</h4>
              <p class="muted-note">${des ? "This replaces the study now used for portal entry. " : ""}Say why, so the change can be understood later.</p>
              <label class="form-field">Reason (at least ${DESIGNATE_MIN} characters)<textarea data-qcr-designate-reason>${esc(S.designateReason)}</textarea></label>
              <div class="action-row"><button type="button" class="icon-btn with-label primary ea-btn ea-btn--primary" data-qcr="designate" data-edit-action="true"${S.designateReason.trim().length >= DESIGNATE_MIN && writable() ? "" : " disabled"}>Use this study</button>
              <button type="button" class="icon-btn with-label ea-btn ea-btn--secondary" data-qcr="designate-cancel">Cancel</button></div></div>`
            : `<button type="button" class="icon-btn with-label ea-btn ea-btn--secondary" data-qcr="designate-open" data-edit-action="true"${writable() ? "" : " disabled"}>Use this study for portal entry</button>`)
          : `<p class="muted-note">${esc(d.designateBlockedWhy)}</p>`) : ""}
      </li>`;
    }).join("")}</ul>`;
  }

  function editor() {
    const isNew = S.selected === "new";
    const c = code();
    const na = c === NA_CODE;
    const choices = protocolChoices(options(), productClass());
    const dis = writable() && !verified() ? "" : " disabled";
    const before = draftFromPayload(prep()?.draft_payload);
    const impact = isNew ? null : switchImpact({ from: protocolCode(options(), before.testing_protocol_term_id), to: c, hasEvidence: hasStudyEvidence(before, Boolean(study()?.latest_report)), hasReport: Boolean(study()?.latest_report) });
    const st = study();
    const labs = S.data?.labs || [];
    const body = na
      ? `<div class="qcr-na"><p><strong>Stability report not required</strong></p><p class="muted-note">This is a Classical product, so the portal needs only the "N/A" choice. No dates, batches or report are entered.</p></div>`
      : `<div class="form-grid">
          ${c === "OTHER" ? field("Other testing protocol", "other_testing_protocol_text", S.draft.other_testing_protocol_text, "", "form-span-2") : ""}
          <label class="form-field">Study start date<input type="date" data-qcr-field="study_start_date" value="${esc(S.draft.study_start_date)}"${dis}></label>
          <label class="form-field">Study end date<input type="date" data-qcr-field="study_end_date" value="${esc(S.draft.study_end_date)}"${dis}></label>
          <label class="form-field">Report date<input type="date" data-qcr-field="report_date" value="${esc(S.draft.report_date)}"${dis}></label>
          <label class="form-field">How the dates were taken
            <select data-qcr-field="date_basis"${dis}><option value="">Not chosen</option><option value="${DATE_BASIS}"${S.draft.date_basis === DATE_BASIS ? " selected" : ""}>Operator-reviewed manufacturing span</option></select></label>
          ${field("Shelf life (months)", "shelf_life_months", S.draft.shelf_life_months, ' inputmode="numeric"')}
          ${field("Batch numbers (comma-separated, no spaces)", "batches", S.draft.batches, "", "form-span-2")}
          <fieldset class="form-field"><legend class="meta-label">Laboratory status</legend>
            <label><input type="radio" name="qcrMode" data-qcr-field="quality_control_mode" value="IN"${S.draft.quality_control_mode === "IN" ? " checked" : ""}${dis}> In-house</label>
            <label><input type="radio" name="qcrMode" data-qcr-field="quality_control_mode" value="OUT"${S.draft.quality_control_mode === "OUT" ? " checked" : ""}${dis}> Outside lab</label></fieldset>
          <label class="form-field form-span-2">Laboratory on the portal
            <select data-qcr-field="portal_laboratory_candidate"${dis}><option value="">Choose laboratory</option>${labs.map((l) => `<option value="${esc(l.label)}"${l.label === S.draft.portal_laboratory_candidate ? " selected" : ""}>${esc(l.label)}</option>`).join("")}${S.draft.portal_laboratory_candidate && !labs.some((l) => l.label === S.draft.portal_laboratory_candidate) ? `<option value="${esc(S.draft.portal_laboratory_candidate)}" selected>${esc(S.draft.portal_laboratory_candidate)}</option>` : ""}</select>
            ${S.labsFailed ? `<span class="muted-note" role="alert">The list of laboratories could not be loaded, so none can be chosen yet. <button type="button" class="icon-btn with-label ea-btn ea-btn--secondary" data-qcr="reload-labs"${S.labsBusy ? " disabled" : ""}>${S.labsBusy ? "Loading\u2026" : "Try again"}</button></span>`
              : !labs.length ? `<span class="muted-note">No laboratories are set up to choose from yet.</span>` : ""}</label>
          ${field("Report issued by", "source_report_issuer", S.draft.source_report_issuer)}
          ${field("Laboratory approval number", "source_report_approval_no", S.draft.source_report_approval_no)}
          <label class="form-field form-span-2">Notes on the dates<textarea data-qcr-field="date_evidence_note"${dis}>${esc(S.draft.date_evidence_note)}</textarea></label>
          <label class="form-field form-span-2">Notes on the report date<textarea data-qcr-field="report_date_evidence_note"${dis}>${esc(S.draft.report_date_evidence_note)}</textarea></label>
          <label class="form-field form-span-2">Other notes on the report<textarea data-qcr-field="report_evidence_note"${dis}>${esc(S.draft.report_evidence_note)}</textarea></label>
        </div>`;
    const reportBlock = na || isNew ? "" : frozen() ? `<div class="qcr-report"><h4 class="section-title">Stability report</h4><p class="muted-note">${esc(describeStudy(st, S.data.state.designation).report.label)}.</p></div>` : `<div class="qcr-report"><h4 class="section-title">Stability report</h4>
        <p class="muted-note">${esc(describeStudy(st, S.data.state.designation).report.label)}. PDF only, up to ${Math.floor((S.data.state.limits?.max_bytes || 2097152) / 1048576)} MB. Save the study first, then upload.</p>
        <div class="action-row">
          <button type="button" class="icon-btn with-label ea-btn ea-btn--secondary" data-qcr="choose-report" data-edit-action="true"${writable() && !verified() ? "" : " disabled"}>${st?.latest_report ? "Replace report" : "Choose report"}</button>
          ${st?.report_state === "REGISTERED_UNVERIFIED" && st?.latest_report?.can_check === true ? `<button type="button" class="icon-btn with-label primary ea-btn ea-btn--primary" data-qcr="check-report" data-edit-action="true"${writable() ? "" : " disabled"}>Check file</button>` : ""}
        </div><input type="file" accept="application/pdf,.pdf" hidden data-qcr-file></div>`;
    const verifyPanel = S.verifyOpen ? `<div class="qcr-panel"><h4 class="section-title">Verify this study</h4>
        ${na ? `<p class="muted-note">Confirms that 'Not applicable' is correct for this Classical product.</p>`
          : `<p class="muted-note">For each fact, give the page of the report that supports it, or say why it is not in the report.</p>${FACT_KEYS.map((k) => {
            const f = S.facts[k];
            return `<div class="qcr-fact"><strong>${esc(FACT_LABELS[k])}</strong>
              <label><input type="checkbox" data-qcr-fact="${k}" data-prop="supported_by_report"${f.supported_by_report ? " checked" : ""}> Supported by the report</label>
              <input data-qcr-fact="${k}" data-prop="${f.supported_by_report ? "source_reference" : "evidence_note"}" placeholder="${f.supported_by_report ? "Page or section" : "Why it is not in the report"}" value="${esc(f.supported_by_report ? f.source_reference : f.evidence_note)}"></div>`; }).join("")}`}
        <label><input type="checkbox" data-qcr-attest${S.attest ? " checked" : ""}> I have checked these details against the source document.</label>
        <div class="action-row"><button type="button" class="icon-btn with-label primary ea-btn ea-btn--primary" data-qcr="verify" data-edit-action="true"${S.attest && (na || !factEvidenceProblem(S.facts)) && writable() ? "" : " disabled"}>Verify study</button>
        <button type="button" class="icon-btn with-label ea-btn ea-btn--secondary" data-qcr="verify-cancel">Cancel</button></div>
        ${!na && S.attest && factEvidenceProblem(S.facts) ? `<p class="muted-note">${esc(factEvidenceProblem(S.facts))}</p>` : ""}</div>` : "";
    const reopenPanel = S.reopenOpen ? `<div class="qcr-panel"><h4 class="section-title">Reopen this study</h4>
        <p class="muted-note">Reopening lets you edit the study again and needs it to be verified again afterwards.</p>
        <label class="form-field">Reason (at least 10 characters)<textarea data-qcr-reason>${esc(S.reopenReason)}</textarea></label>
        <div class="action-row"><button type="button" class="icon-btn with-label primary ea-btn ea-btn--primary" data-qcr="reopen" data-edit-action="true"${S.reopenReason.trim().length >= 10 && writable() ? "" : " disabled"}>Reopen study</button>
        <button type="button" class="icon-btn with-label ea-btn ea-btn--secondary" data-qcr="reopen-cancel">Cancel</button></div></div>` : "";
    return `<section class="section-card"><h4 class="section-title">${isNew ? "New study" : esc(describeStudy(st, S.data.state.designation).title)}</h4>
      ${verified() ? `<p class="muted-note">Verified. To change it, reopen the study.</p>` : ""}
      <label class="form-field">Testing protocol
        <select data-qcr-field="testing_protocol_term_id"${dis}><option value="">Choose protocol</option>
          ${choices.map((o) => `<option value="${esc(o.term_id)}"${String(o.term_id) === String(S.draft.testing_protocol_term_id) ? " selected" : ""}>${esc(o.label)}</option>`).join("")}</select></label>
      ${productClass() === "PROPRIETARY" ? `<p class="muted-note">Proprietary products always need a stability study and its report.</p>` : ""}
      ${impact ? `<p class="muted-note qcr-switch">${esc(impact.text)}</p>${impact.needsAck ? `<label><input type="checkbox" data-qcr-ack${S.ack ? " checked" : ""}> I understand.</label>` : ""}` : ""}
      ${c ? body : ""}${reportBlock}
      ${frozen() ? "" : `<div class="action-row">
        <button type="button" class="icon-btn with-label primary ea-btn ea-btn--primary" data-qcr="save" data-edit-action="true"${writable() && !verified() && c ? "" : " disabled"}>Save study</button>
        ${!isNew && !verified() ? `<button type="button" class="icon-btn with-label ea-btn ea-btn--secondary" data-qcr="verify-open" data-edit-action="true"${writable() && !S.dirty ? "" : " disabled"}>Verify…</button>` : ""}
        ${!isNew && verified() ? `<button type="button" class="icon-btn with-label ea-btn ea-btn--secondary" data-qcr="reopen-open" data-edit-action="true"${writable() ? "" : " disabled"}>Reopen…</button>` : ""}
      </div>`}${S.dirty && !isNew && !frozen() ? `<p class="muted-note">You have unsaved changes. Save before verifying.</p>` : ""}
      ${verifyPanel}${reopenPanel}</section>`;
  }

  function paint() {
    const el = host();
    if (!el) return;
    if (S.loading && !S.data) { el.innerHTML = `<section class="section-card"><h3 class="section-title">QC Register</h3><p class="muted-note">Loading\u2026</p></section>`; return; }
    if (S.error && !S.data) { el.innerHTML = `<section class="section-card"><h3 class="section-title">QC Register</h3><p class="muted-note">${esc(S.error)}</p>${S.notYet ? "" : `<button type="button" class="icon-btn with-label ea-btn ea-btn--secondary" data-qcr="reload">Try again</button>`}</section>`; return; }
    if (!S.data) return;
    const isFrozen = frozen();
    el.innerHTML = `<section class="section-card qcr" id="qcRegister"><h3 class="section-title">QC Register</h3>
      <p class="muted-note">${productClass() === "CLASSICAL" ? "Classical product: a stability report is not required when 'Not applicable' is chosen." : productClass() === "PROPRIETARY" ? "Proprietary product: a stability study and its report are required." : "Confirm the product type before choosing 'Not applicable'."}</p>
      ${isFrozen ? `<p class="muted-note" role="status">Changes are paused for a few minutes while the document system is being switched over. You can read everything here; nothing needs to be done.</p>` : ""}
      ${S.notice ? `<p class="muted-note" role="status" aria-live="polite">${esc(S.notice)}</p>` : ""}
      ${list()}
      ${S.selected !== "new" && !frozen() ? `<div class="action-row"><button type="button" class="icon-btn with-label ea-btn ea-btn--secondary" data-qcr="add-study" data-edit-action="true"${writable() ? "" : " disabled"}>Add another study</button></div>` : ""}
    </section>${S.selected ? editor() : ""}`;
  }

  /** Typing never repaints (that would drop focus and swallow the click on the button); the two confirm buttons are updated in place. */
  function syncButtons() {
    const el = host();
    const verifyBtn = el?.querySelector('[data-qcr="verify"]');
    if (verifyBtn) verifyBtn.disabled = !(S.attest && (code() === NA_CODE || !factEvidenceProblem(S.facts)) && writable());
    const desBtn = el?.querySelector('[data-qcr="designate"]');
    if (desBtn) desBtn.disabled = !(S.designateReason.trim().length >= DESIGNATE_MIN && writable());
    const reopenBtn = el?.querySelector('[data-qcr="reopen"]');
    if (reopenBtn) reopenBtn.disabled = !(S.reopenReason.trim().length >= 10 && writable());
  }

  function onClick(event) {
    const btn = event.target.closest("[data-qcr]");
    if (!btn || !host()?.contains(btn)) return;
    const name = btn.dataset.qcr;
    if (name === "choose-report") { host().querySelector("[data-qcr-file]")?.click(); return; }
    if (name === "check-report") { void checkReport(); return; }
    const fn = actions[name];
    if (fn) void fn(btn.dataset.id);
  }
  function onInput(event) {
    const t = event.target;
    if (t.dataset?.qcrField) {
      const k = t.dataset.qcrField;
      S.draft[k] = t.value; S.dirty = true;
      if (k === "testing_protocol_term_id") { S.ack = false; paint(); }
      else if (t.type === "radio") paint();
    } else if (t.dataset?.qcrFact) {
      const f = S.facts[t.dataset.qcrFact];
      if (t.dataset.prop === "supported_by_report") { f.supported_by_report = t.checked; paint(); } else { f[t.dataset.prop] = t.value; syncButtons(); }
    } else if (t.dataset?.qcrAttest !== undefined) { S.attest = t.checked; syncButtons(); }
    else if (t.dataset?.qcrAck !== undefined) { S.ack = t.checked; paint(); }
    else if (t.dataset?.qcrDesignateReason !== undefined) { S.designateReason = t.value; syncButtons(); }
    else if (t.dataset?.qcrReason !== undefined) { S.reopenReason = t.value; syncButtons(); }
    else if (t.hasAttribute?.("data-qcr-file") && event.type === "change") { const f = t.files?.[0]; t.value = ""; if (f) void onFile(f); }
  }

  let bound = null;
  return {
    state: S,
    mount(productId) {
      const el = host();
      if (!Number.isInteger(productId) || productId <= 0) { if (el) el.innerHTML = ""; return; }
      if (el && bound !== el) { el.addEventListener("click", onClick); el.addEventListener("input", onInput); el.addEventListener("change", onInput); bound = el; }
      if (S.productId !== productId) { Object.assign(S, { data: null, selected: null, notice: "", draft: {}, dirty: false }); void load(productId, { keepSelection: false }); }
      else paint();
    },
    reload: () => load(S.productId),
    hasUnsaved: () => S.dirty === true,
  };
}
