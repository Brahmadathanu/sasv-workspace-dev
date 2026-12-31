// Classical products: the portal takes one "AS PER TEXT" row pointing to a book. This module holds that
// book reference (saved by one person, approved by another) and the screen parts that go with it.
// Until the database offers the reading, load() returns null and every screen stays as before.
import { supabase } from "./supabaseClient.js";
import { docButton, docInfo } from "./eaushadhi-documents-ui.js";
import { portalRow } from "./eaushadhi-portal-cards.js";

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const ERROR_TEXT = {
  FOUR_EYES_SAME_PERSON: "You saved this reference. A different approver must approve it.",
  APPROVER_ROLE_REQUIRED: "Only a colleague with the Approver role can approve this.",
  APPROVED_RECORD_LOCKED: "This reference is approved. Reopen it before changing it.",
  PORTAL_ENTRY_UNSETTLED: "A portal entry is still in progress. Compare with the portal first.",
  ALREADY_ON_PORTAL: "This is already on the portal. Reopen the product first.",
  INVALID_REFERENCE: "Choose a book from the list.",
};
export function classicalErrorText(error) {
  const message = String(error?.message || "");
  const known = Object.keys(ERROR_TEXT).find((code) => message.includes(code));
  return known ? ERROR_TEXT[known] : message || "That did not work. Refresh and try again.";
}

export async function loadClassicalReference(productId) {
  try {
    const { data, error } = await supabase.rpc("rpc_eaushadhi_classical_reference_get", { p_product_id: Number(productId) });
    if (error || data?.classical !== true) return null;
    const session = await supabase.auth.getSession();
    return { ...data, userId: session?.data?.session?.user?.id || null };
  } catch {
    return null;
  }
}

async function write(name, args) {
  const { error } = await supabase.rpc(name, args);
  if (error) throw error;
}
export const saveClassicalReference = (ref, optionId) => write("rpc_eaushadhi_classical_reference_save",
  { p_product_id: ref.product_id, p_reference_option_id: Number(optionId), p_expected_row_version: ref.record?.row_version ?? null });
export const approveClassicalReference = (ref) => write("rpc_eaushadhi_classical_reference_approve",
  { p_product_id: ref.product_id, p_expected_row_version: ref.record.row_version });
export const reopenClassicalReference = (ref, reason) => write("rpc_eaushadhi_classical_reference_reopen",
  { p_product_id: ref.product_id, p_expected_row_version: ref.record.row_version, p_reason: reason });

/** none | review | approved */
export function classicalStanding(ref) {
  if (!ref?.record) return "none";
  return ref.record.review_status === "VERIFIED" ? "approved" : "review";
}

const STANDING = { none: ["neutral", "Not confirmed"], review: ["info", "Waiting for approval"], approved: ["success", "Approved"] };
export const classicalSelectedId = (ref) => String(ref.draftOptionId ?? ref.record?.reference_option_id ?? ref.suggested_option_id ?? "");
const optionLabel = (ref, id) => ref.options?.find((o) => String(o.id) === String(id))?.label || "";

const ENTRY_INFO = "For a classical product the portal takes one row. Only the book changes from product to product; the other fields are locked to what the portal itself fills in. A book may already be picked: check it before saving. One person saves it and another approves it.";

/** A field the portal fills in itself: shown like any field, never typed in. */
const locked = (key, label, value) => `<div class="form-field"><label for="eaClassical-${key}">${label}</label><input id="eaClassical-${key}" class="sasv-control" type="text" value="${esc(value)}" readonly></div>`;

/** The whole Composition tab of a classical product: the one row the portal gets. */
export function classicalEntryHtml(ref, { canWrite, isApprover, busy, onPortal, portalAction = "" }) {
  const standing = classicalStanding(ref);
  const [tone, label] = STANDING[standing];
  const selected = classicalSelectedId(ref);
  const record = ref.record;
  const changed = Boolean(record) && selected !== String(record.reference_option_id);
  const fixed = standing === "approved" || onPortal;
  const off = busy ? " disabled" : "";
  const actions = [];
  if (!onPortal && canWrite && standing === "approved") actions.push(docButton("eaClassicalReopen", "Reopen", "replace", { attrs: ` data-classical="reopen"${off}` }));
  if (!fixed && canWrite && (!record || changed)) actions.push(docButton("eaClassicalSave", "Save for review", "save", { primary: true, attrs: ` data-classical="save"${selected ? off : ' disabled data-force-disabled="true"'}` }));
  if (!fixed && standing === "review" && !changed && isApprover) actions.push(docButton("eaClassicalApprove", "Approve", "check", { primary: true, attrs: ` data-classical="approve"${off}` }));
  if (portalAction) actions.push(portalAction);
  const who = (id) => (id && id === ref.userId ? "you" : "a colleague");
  const by = !record ? "" : record.approved_by
    ? `Saved by ${who(record.saved_by)} \u00b7 approved by ${who(record.approved_by)}`
    : `Saved by ${who(record.saved_by)}`;
  return `<section class="section-card ea-classical-entry" aria-labelledby="eaClassicalTitle">
    <header class="ea-classical-head"><h3 id="eaClassicalTitle">Portal entry</h3>${docInfo("Portal entry", ENTRY_INFO)}<span class="status-chip status-chip--${tone}">${label}</span></header>
    <div class="ea-classical-fields">
      ${locked("type", "Ingredient type", "ACTIVE INGREDIENTS")}
      ${locked("name", "Ingredient name", "AS PER TEXT")}
      ${locked("botanical", "Botanical name", "AS PER TEXT")}
      <div class="form-field"><label for="eaClassicalReference">Reference</label>
        <select id="eaClassicalReference" class="sasv-control" data-edit-action="true"${fixed || !canWrite ? ' disabled data-force-disabled="true"' : ""}>
          <option value="">Choose a book</option>${(ref.options || []).map((o) => `<option value="${esc(o.id)}"${String(o.id) === selected ? " selected" : ""}>${esc(o.label)}</option>`).join("")}
        </select></div>
      ${locked("form", "Ingredient form", "AS PER TEXT")}
      ${locked("part", "Part used", "-")}
      ${locked("quantity", "Quantity", "AS PER TEXT")}
      ${locked("unit", "Unit", "NA")}
    </div>
    <footer class="ea-classical-foot"><span class="ea-classical-by">${esc(by)}</span><div class="ea-classical-actions">${actions.join("")}</div></footer>
  </section>`;
}

/** The rows of the Composition entry card on the Overview. */
export function classicalPortalRows(ref, { onPortal, found = false, waitingFor = null }) {
  const standing = classicalStanding(ref);
  const book = standing === "none" ? "" : optionLabel(ref, ref.record.reference_option_id);
  return portalRow(Boolean(book), "Book reference", book || "Not saved")
    + portalRow(standing === "approved", "Approval", standing === "approved" ? "Approved" : standing === "review" ? "Waiting" : "To do")
    + (waitingFor ? portalRow(false, waitingFor[0], waitingFor[1]) : "")
    + portalRow(onPortal, "Row on the portal", onPortal ? "Done" : found ? "Found, to confirm" : "To enter");
}

export function classicalCardStates(ref) {
  const standing = classicalStanding(ref);
  const row = (title, done, yes, no) => ({ title, state: done ? "done" : "todo", label: done ? yes : no });
  return [
    row("Book reference", standing !== "none", "Chosen", "Not chosen"),
    row("Saved for review", standing !== "none", "Saved", "Not saved"),
    row("Approved", standing === "approved", "Approved", "Not approved"),
  ];
}
