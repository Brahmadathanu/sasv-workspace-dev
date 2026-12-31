/**
 * The per-product portal lifecycle as the screens show it: one line saying where the product stands, the one or two actions that
 * fit that stage, and what each action asks for. The server enforces every rule (approver, different person, confirmation word);
 * this module only words them. Pure: no DOM lookups and no network.
 */
const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** "open" | "started" | "entered" | "verified" | "update" | "submitted". Unknown status reads as "open" only when the row has none. */
export function portalStage(queueStatus, status) {
  const entry = String(status?.entry_status ?? queueStatus ?? "").trim().toUpperCase();
  if (!entry || entry === "NOT_STARTED") return "open";
  if (entry === "SUBMITTED") return "submitted";
  if (entry === "PORTAL_VERIFIED") return status?.update_required_at ? "update" : "verified";
  return entry === "ENTERED" ? "entered" : "started";
}

const svg = (body) => `<svg class="eap-portal-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
const ICONS = {
  reopen: svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>'),
  checked: svg('<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>'),
  submitted: svg('<path d="M22 2 11 13M22 2l-7 20-4-9-9-4z"/>'),
  referback: svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>'),
};

export const PORTAL_ACTIONS = Object.freeze({
  reopen: {
    prefill: "Reopened to correct the product record.",
    label: "Reopen product", title: "Reopen this product", rpc: "rpc_eaushadhi_product_reopen_v1", word: "REOPEN", textParam: "p_reason", textLabel: "Reason for reopening",
    check: [],
    then: ["Every tab opens for editing, including the files.", "Entries you do not change keep their approval when you finish.", "Only changed entries are approved again.", "The person who approved the product cannot reopen it."],
    done: "Product reopened.",
  },
  checked: {
    prefill: "Corrected the portal by hand and checked that it matches the approved record, including the QC Register row and its report.",
    prefillOpen: "Changes made and approved here. The product is not yet on the portal.",
    thenOpen: ["Entries you did not change get their approval back.", "The product locks.", "Changed entries must be approved first.", "Permission to enter the portal has to be given again."],
    label: "Finish changes", title: "Finish changes", rpc: "rpc_eaushadhi_portal_update_confirm_v1", word: "", textParam: "p_note", textLabel: "What you checked on the portal",
    check: ["The portal is corrected by hand.", "It matches what is approved here.", "The QC Register row and its report are included."],
    then: ["Entries you did not change get their approval back.", "The product locks."],
    done: "Changes finished. The product is locked again.",
  },
  submitted: {
    label: "Record Submitted", title: "Record the portal Submit", rpc: "rpc_eaushadhi_portal_submit_record_v1", word: "SUBMITTED", textParam: "", textLabel: "", date: true,
    check: ["You pressed Submit for this product on the portal."],
    then: ["The product stays closed unless the authority refers it back."],
    done: "Recorded as submitted.",
  },
  referback: {
    prefill: "Referred back by the authority. The remarks shown on the portal are to be attended to.",
    label: "Record Referred back", title: "Record a Refer Back", rpc: "rpc_eaushadhi_portal_referback_record_v1", word: "", textParam: "p_remarks", textLabel: "What the authority asked for",
    check: ["The portal shows that the authority referred this product back."],
    then: [],
    done: "Recorded as referred back.",
  },
});

/** One line per stage. The actions sit on the Overview tab only: one place to reopen the product and one to finish. */
export function portalBanner(stage, { status = null, approved = false, reopened = false, tab = "" } = {}) {
  const day = (v) => String(v || "").slice(0, 10).split("-").reverse().join("-");
  const overview = tab === "overview";
  const model = (chip, tone, text, actions = []) => ({ chip, tone, text, actions: overview ? actions : [] });
  const where = overview ? "" : " on the Overview tab";
  const unlock = `Locked. To change anything, press Reopen product${where}.`;
  if (stage === "submitted") return model("Submitted", "neutral", `Submitted on the portal${status?.submitted_at ? ` on ${day(status.submitted_at)}` : ""}. It stays closed unless the authority refers it back.`, ["referback"]);
  if (stage === "entered") return model("Locked", "neutral", "Entered on the portal. Verify it there before anything can be reopened.");
  if (stage === "started") return model("Locked", "neutral", "Portal entry has started for this product.");
  if (reopened) return model("Reopened", "warn", stage === "update"
    ? `Make and approve the changes, correct the portal by hand, then press Finish changes${where}.`
    : `Make and approve the changes, then press Finish changes${where}.`, ["checked"]);
  if (stage === "update") return model("Portal needs update", "warn", `Correct the portal by hand, then press Finish changes${where}. To change anything else, press Reopen product first.`, ["reopen", "checked"]);
  if (stage === "verified") return model("Locked", "neutral", unlock, ["reopen", "submitted"]);
  return approved ? model("Approved", "neutral", unlock, ["reopen"]) : null;
}

/** Why this person cannot reopen, as the server reports it; empty when they can. */
export const REOPEN_BLOCKS = Object.freeze({
  REOPEN_SAME_PERSON: "You approved this product, so another approver must reopen it.",
  APPROVER_ROLE_REQUIRED: "Only an approver can reopen this product.",
});

export function portalBannerHtml(banner, { canWrite = false, reopenBlock = "" } = {}) {
  if (!banner) return "";
  const why = banner.actions.includes("reopen") ? REOPEN_BLOCKS[reopenBlock] || "" : "";
  const text = why ? `${banner.text.startsWith("Locked.") ? "Locked." : banner.text} ${why}` : banner.text;
  const off = (a) => (a === "reopen" && why ? " disabled" : "");
  const buttons = canWrite && banner.actions.length
    ? `<span class="eap-portal-actions">${banner.actions.map((a) => `<button type="button" class="ea-btn eap-portal-btn" data-portal-action="${a}"${off(a)} title="${esc(off(a) ? why : PORTAL_ACTIONS[a].label)}" aria-label="${esc(PORTAL_ACTIONS[a].label)}">${ICONS[a]}<span class="eap-portal-label">${esc(PORTAL_ACTIONS[a].label)}</span></button>`).join("")}</span>`
    : "";
  const info = `<button type="button" class="eap-info-btn eap-portal-info" aria-label="About ${esc(banner.chip)}" aria-expanded="false" data-eap-info data-info-title="${esc(banner.chip)}" data-info-action="${esc(text)}">i</button>`;
  return `<span class="eap-portal-chip" data-tone="${banner.tone}">${esc(banner.chip)}</span>${info}<span class="eap-portal-text">${esc(text)}</span>${buttons}`;
}

export function portalActionReady(key, draft) {
  const a = PORTAL_ACTIONS[key];
  if (!a) return false;
  if (a.word && draft.word !== a.word) return false;
  if (a.textParam && String(draft.reason || "").trim().length < 10) return false;
  return !a.date || /^\d{4}-\d{2}-\d{2}$/.test(draft.date || "");
}

export function portalActionArgs(key, { productId, rowVersion, draft }) {
  const a = PORTAL_ACTIONS[key];
  const args = { p_product_id: Number(productId), p_expected_row_version: Number(rowVersion) };
  if (a.textParam) args[a.textParam] = String(draft.reason || "").trim();
  if (a.date) args.p_submitted_on = draft.date;
  if (a.word) args.p_confirm = draft.word;
  return args;
}

export function portalDialogHtml(key, draft, today, { onPortal = true } = {}) {
  const a = PORTAL_ACTIONS[key];
  const text = a.textParam ? `<div class="form-field"><label for="fldReopenReason">${esc(a.textLabel)}</label>
      <textarea id="fldReopenReason" class="sasv-control" rows="3" data-edit-action="true" required>${esc(draft.reason || "")}</textarea></div>` : "";
  const date = a.date ? `<div class="form-field"><label for="fldPortalDate">Date you pressed Submit</label>
      <input id="fldPortalDate" class="sasv-control" type="date" max="${esc(today)}" data-edit-action="true" value="${esc(draft.date || "")}"></div>` : "";
  const word = a.word ? `<div class="form-field"><label for="fldReopenWord">Type ${a.word} to confirm</label>
      <input id="fldReopenWord" class="sasv-control" type="text" autocomplete="off" spellcheck="false" data-edit-action="true" value="${esc(draft.word || "")}"></div>` : "";
  const open = !onPortal && a.thenOpen;
  const list = (title, items) => (items?.length ? `<section class="ea-act-block"><h3 class="ea-act-title">${title}</h3><ul class="ea-act-list">${items.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></section>` : "");
  return `<div class="ea-act">${list("Before you confirm", open ? [] : a.check)}${list("What happens", open || a.then)}${text}${date}${word}<p class="ea-act-role">Needs the Approver role.</p></div>`;
}
