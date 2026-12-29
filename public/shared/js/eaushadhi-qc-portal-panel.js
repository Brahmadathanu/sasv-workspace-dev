/**
 * QC Register portal entry (desktop app only): the steps that put the approved study chosen for portal entry on the government
 * portal. The desktop worker does every portal action and the server decides whether each one is allowed; this panel only shows
 * the steps and asks for confirmation. Save presses the portal's Submit once, and only after that confirmation.
 */

import { portalButton, portalCard } from "./eaushadhi-portal-cards.js";

const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const LAB_ACK_NOTE = "Accepted in QC Register: the laboratory on the portal is a provisional selection and is not stated to be the report issuer.";
export const DATE_ACK_NOTE = "Accepted in QC Register: the value taken from other records is suitable for the portal field.";

const FIELD_LABELS = Object.freeze({
  typeOfStudy: "Type of study", startDate: "Study start date", endDate: "Study end date", reportDate: "Report date",
  batchNo: "Batch numbers", duration: "Shelf life (months)", labName: "Laboratory", qualityCntrl: "Laboratory status",
});

const BLOCKERS = Object.freeze({
  PRODUCT_DETAILS_NOT_PORTAL_VERIFIED: "Product Details are not yet verified on the portal.",
  COMPOSITION_NOT_PORTAL_VERIFIED: "Composition is not yet verified on the portal.",
  PROTOCOL_MAPPING_MISSING: "This type of study has no matching portal choice yet.",
  PROTOCOL_MAPPING_NOT_VERIFIED: "The portal choice for this type of study is not yet confirmed.",
  STUDY_START_NOT_FLAGGED_DERIVED: "The study start date needs to be confirmed as taken from the batch records.",
  LAB_DECISION_MISSING: "No laboratory choice is recorded for this study.",
  FACT_ACCEPTANCE_MISSING_STUDY_START_DATE: "The study start date is not printed in the report and still needs confirming.",
});

export function blockerText(code, readiness) {
  if (/^READINESS_/.test(code)) {
    const reasons = (readiness?.reasons || []).map((r) => BLOCKERS[r] || r.replace(/_/g, " ").toLowerCase());
    return reasons.length ? reasons.join(" ") : "This study is not ready for the portal.";
  }
  return BLOCKERS[code] || code.replace(/_/g, " ").toLowerCase();
}

const AWAITING = ["SAVE_AMBIGUOUS", "SAVE_UNAUTHORIZED"];
const ROW_DONE = ["ROW_VERIFIED_DOCUMENT_NOT_VERIFIED", "FULLY_VERIFIED"];

export function createQcPortalPanel({ available, preflight, execute, token, reportFile, confirm, canWrite, errorText, repaint, connected = () => true }) {
  const fresh = (key = "") => ({ key, loading: false, data: null, error: "", notice: "", busy: false, checked: false, dry: null, file: null,
    labAck: false, dateAck: false, listAck: false, saveOn: false });
  let S = fresh();

  const run = () => S.data?.runs?.[0] || null;
  const needsLab = () => S.data?.readiness?.status === "READY_PROVISIONAL";
  const needsDate = () => (S.data?.context?.derived_facts || []).length > 0;
  const acked = () => (!needsLab() || S.labAck) && (!needsDate() || S.dateAck);

  async function load() {
    const mine = S;
    mine.loading = true; mine.error = ""; repaint();
    try {
      const jwt = await token();
      const result = await preflight(mine.productId, jwt, { preparationId: mine.preparationId });
      if (result?.ok === false) throw new Error(result.message || "The portal entry status could not be read.");
      mine.data = result;
      const status = await execute(mine.productId, jwt, { action: "nativeSaveStatus", preparationId: mine.preparationId });
      mine.saveOn = status?.buildAuthorized === true;
    } catch (error) {
      mine.error = errorText(error);
    } finally {
      mine.loading = false;
      if (mine === S) repaint();
    }
  }

  /** Points the panel at one study. `version` changes whenever the saved study changes, which throws the trial fill away. */
  function show(productId, preparationId, version) {
    const key = `${productId}:${preparationId}:${version}`;
    if (S.key === key) return;
    S = Object.assign(fresh(key), { productId, preparationId });
    void Promise.resolve().then(load);
  }

  async function send(command, { reload = true } = {}) {
    const mine = S;
    mine.busy = true; mine.notice = ""; repaint();
    try {
      const jwt = await token();
      const result = await execute(mine.productId, jwt, { preparationId: mine.preparationId, userConfirmed: true, ...command });
      if (mine !== S) return null;
      mine.notice = result?.display?.text || result?.banner || result?.message || "";
      return result;
    } catch (error) {
      mine.notice = errorText(error);
      return null;
    } finally {
      mine.busy = false;
      if (mine === S) { repaint(); if (reload) void load(); }
    }
  }

  const acks = () => ({ provisionalAck: needsLab() && S.labAck, provisionalNote: LAB_ACK_NOTE, derivedAck: needsDate() && S.dateAck, derivedNote: DATE_ACK_NOTE });

  async function withFile() {
    const mine = S;
    if (!mine.file) mine.file = await reportFile(mine.preparationId);
    return { filename: mine.file.name, bytes: mine.file.bytes };
  }

  const actions = {
    check: async () => {
      let file;
      try { file = await withFile(); } catch (error) { S.notice = errorText(error); repaint(); return; }
      const result = await send({ action: "inspect", ...file }, { reload: false });
      if (result) { S.checked = result.ok === true; repaint(); }
    },
    trial: async () => {
      if (!S.checked || !acked()) return;
      const result = await send({ action: "dryRun", ...acks(), ...(await withFile()) });
      if (result) { S.dry = result; repaint(); }
    },
    save: async () => {
      const dry = S.dry;
      if (dry?.outcome !== "DRY_RUN_PASS" || !acked() || !S.saveOn) return;
      const fields = S.data?.fill_fields || {};
      const values = Object.entries(FIELD_LABELS).filter(([k]) => fields[k]).map(([k, label]) => `${label}: ${fields[k]}`).join("; ");
      const ok = await confirm({
        title: "Save this study to the portal",
        message: `The app fills the portal form, attaches ${S.file?.name || "the report"} and presses Submit once. ${values}.`,
        okLabel: "Save to portal",
        idPrefix: "qcPortalSaveConfirm",
      });
      if (ok !== true) return;
      const file = await withFile();
      await send({ action: "nativeSaveConfirm", runId: dry.report?.run_id || "", fingerprint: dry.report?.fingerprint || "", ...acks(), ...file });
      S.dry = null;
    },
    verify: () => send({ action: "verify", runId: run()?.run_id }),
    unknown: () => send({ action: "recover" }),
    found: () => resolve("FOUND_SAVED", "found on the portal list"),
    missing: () => resolve("NOT_SAVED", "not on the portal list"),
  };

  function resolve(resolution, words) {
    if (!S.listAck) return null;
    return send({ action: "resolve", runId: run()?.run_id, resolution, attest: true, note: `Portal QC list checked by hand: this study was ${words}.` });
  }

  const ICON_OF = { check: "search", trial: "clear", save: "save", verify: "check", unknown: "search", found: "check", missing: "search" };
  const button = (action, label, enabled, primary) => portalButton({ icon: ICON_OF[action], label, enabled, primary, data: `data-qcp="${action}"` });
  const step = (n, title, done, body) => `<li class="qcp-step${done ? " is-done" : ""}"><span class="qcp-mark" aria-hidden="true">${done ? "\u2713" : n}</span><div class="qcp-text">${esc(title)}${body.note ? `<p class="muted-note">${esc(body.note)}</p>` : ""}${body.extra || ""}</div><div class="qcp-actions">${body.buttons || ""}</div></li>`;
  const tick = (name, on, label) => `<label class="qcr-attest"><input type="checkbox" data-qcp-tick="${name}"${on ? " checked" : ""}> ${esc(label)}</label>`;

  function steps() {
    const status = String(run()?.run_status || "");
    const free = canWrite() === true && !S.busy && !S.loading;
    const online = free && connected(); // the steps that work on the portal page need its browser
    if (ROW_DONE.includes(status)) return `<p class="muted-note">This study is saved on the portal and the row has been read back.</p>`;
    if (AWAITING.includes(status)) {
      return `<p class="muted-note">The app cannot tell whether the row was saved. Open the QC list on the portal, look for this study, then record what you see.</p>
        ${tick("listAck", S.listAck, "I checked the portal list for this product.")}
        <div class="qcp-actions">${button("found", "It is on the list", free && S.listAck)}${button("missing", "It is not on the list", free && S.listAck)}</div>`;
    }
    if (status === "SAVE_CONFIRMED") return `<ol class="qcp-steps">${step(4, "Read the saved row back", false, { buttons: button("verify", "Confirm row", online, true) })}</ol>`;
    if (status === "SAVE_FOUND_UNAUTHORIZED" || status === "ROW_MISMATCH" || status === "DOCUMENT_MISMATCH") {
      return `<p class="muted-note">The row on the portal does not match what was approved. Check it on the portal before doing anything else.</p>`;
    }
    const blockers = S.data.blockers || [];
    if (blockers.length) return `<p class="muted-note">Before this can go to the portal:</p><ul class="qcp-blockers">${blockers.map((b) => `<li>${esc(blockerText(b, S.data.readiness))}</li>`).join("")}</ul>`;
    const trialPassed = S.dry?.outcome === "DRY_RUN_PASS";
    const ticks = `${needsLab() ? tick("labAck", S.labAck, "I accept the laboratory on the portal as a provisional selection.") : ""}${needsDate() ? tick("dateAck", S.dateAck, "I accept the date taken from other records.") : ""}`;
    const saveNote = !S.saveOn ? "Saving to the portal is switched off in this app." : trialPassed ? "" : "Available after a trial fill passes.";
    return `<ol class="qcp-steps">
      ${step(1, "Check the portal page", S.checked, { note: connected() ? "Open Add QC Register for this product on the portal first." : "Connect the portal browser first (top of the page).", buttons: button("check", S.checked ? "Check again" : "Check page", online, !S.checked) })}
      ${step(2, "Trial fill, then clear (nothing saved)", trialPassed, { note: S.file ? `Report: ${S.file.name}` : "", extra: ticks, buttons: button("trial", "Trial fill", online && S.checked && acked(), S.checked && !trialPassed) })}
      ${step(3, "Save to portal", false, { note: saveNote, buttons: button("save", "Save to portal", online && trialPassed && acked() && S.saveOn, trialPassed) })}
      ${step(4, "Read the saved row back", false, { note: "After saving." })}
    </ol>${status === "SAVE_ARMED" && !trialPassed ? `<div class="qcp-actions">${button("unknown", "A save was interrupted", online)}</div>` : ""}`;
  }

  return {
    available,
    show,
    html() {
      if (!available() || !S.key) return "";
      const body = S.error ? `<p class="muted-note" role="alert">${esc(S.error)}</p>` : !S.data ? `<p class="muted-note">Loading\u2026</p>` : steps();
      const done = ROW_DONE.includes(String(run()?.run_status || ""));
      return portalCard({ title: "QC Register entry", cls: "qcp-card", state: done ? "done" : "next", body: `${body}${S.notice ? `<p class="muted-note" role="status">${esc(S.notice)}</p>` : ""}` });
    },
    click(name) { const fn = actions[name]; if (fn && !S.busy) void fn(); },
    tick(name, on) { if (["labAck", "dateAck", "listAck"].includes(name) && S[name] !== on) { S[name] = on; repaint(); } },
    reset() { S = fresh(); },
  };
}
