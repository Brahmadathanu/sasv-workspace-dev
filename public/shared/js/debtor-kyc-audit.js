// Audit history for the Debtor KYC workspace: ONE reader of the canonical ei_debtor_audit_page, used inline by the profile, the master
// records and the commercial policies. Nothing is requested until the panel is shown, and only for an entity the caller was allowed to list.
import { esc, stateBox, when } from "./debtor-kyc-ui.js?v=20261215-kyc10";
import { debtorError } from "./ei-debtor-contract.js?kyc=4";

export const DEBTOR_AUDIT = [["ei_debtor", "Identity"], ["ei_debtor_alias", "Aliases"], ["ei_debtor_classification", "Classification"], ["ei_debtor_kyc", "KYC profile"]];
export const MASTER_AUDIT = { state: "ei_debtor_state", district: "ei_debtor_district", coverage: "ei_debtor_godown_district", area: "ei_debtor_area", type: "ei_debtor_type" };
const PAGE = 25;
const show = (value) => value === null || value === undefined || value === "" ? "—" : typeof value === "object" ? JSON.stringify(value) : String(value);

// The fields that actually differ between two audited records (the audit rows hold whole records).
export function changedFields(oldRecord, newRecord) {
  const before = oldRecord && typeof oldRecord === "object" ? oldRecord : {};
  const after = newRecord && typeof newRecord === "object" ? newRecord : {};
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((key) => JSON.stringify(before[key] ?? null) !== JSON.stringify(after[key] ?? null))
    .map((key) => ({ key, from: before[key], to: after[key] }));
}

// Completed classifications resolve State through the audited district; drafts carry draft_state_id.
const derivedState = (row, lookups) => {
  const record = row.new_record || row.old_record;
  if (row.entity_name !== "ei_debtor_classification" || !record) return "";
  const stateId = record.state_id ?? record.draft_state_id ?? lookups?.districts?.find((item) => String(item.id) === String(record.district_id))?.state_id;
  const name = stateId ? lookups?.states?.find((item) => String(item.id) === String(stateId))?.state_name : "";
  return name ? `<p class="kyc-audit-note">State / UT: ${esc(name)}</p>` : "";
};

// host: element to fill. entities: [[entityName, label]] the caller may list. Returns { dispose }.
export function mountHistory(host, { read, entities, id, lookups, title = "History" }) {
  let entity = entities[0]?.[0], offset = 0, total = Infinity, busy = false, gone = false, token = 0;
  host.innerHTML = `<section class="kyc-history" aria-label="${esc(title)}">
    ${entities.length > 1 ? `<div class="kyc-seg" role="tablist" aria-label="History of">${entities.map(([key, label]) => `<button type="button" role="tab" data-entity="${esc(key)}" aria-selected="${key === entity}">${esc(label)}</button>`).join("")}</div>` : ""}
    <div data-events class="kyc-events"></div><div data-more></div></section>`;
  const list = host.querySelector("[data-events]"), more = host.querySelector("[data-more]");
  async function next() {
    if (busy || gone || offset >= total) return;
    busy = true; const mine = token;
    more.innerHTML = stateBox("Loading history…", "loading");
    try {
      const data = await read("ei_debtor_audit_page", { p_entity: entity, p_id: id, p_limit: PAGE, p_offset: offset });
      if (gone || mine !== token) return;
      total = Number(data.total_rows) || 0;
      const rows = data.rows || [];
      offset = rows.length ? offset + rows.length : total;
      list.insertAdjacentHTML("beforeend", rows.map((row) => {
        const diff = changedFields(row.old_record, row.new_record);
        return `<details class="kyc-event" data-op="${esc(String(row.operation || "").toUpperCase())}"><summary><b>${esc(row.operation)}</b><span>${esc(when(row.event_at))}</span><em>${esc(row.reason || "")}</em></summary>
          <div class="kyc-event-body"><p class="kyc-audit-note">By ${esc(row.actor_user_id || "—")}</p>${derivedState(row, lookups)}
          ${diff.length ? `<table class="kyc-diff"><thead><tr><th>Field</th><th>Previous</th><th>Current</th></tr></thead><tbody>${diff.map((d) => `<tr><th scope="row">${esc(d.key.replace(/_/g, " "))}</th><td>${esc(show(d.from))}</td><td>${esc(show(d.to))}</td></tr>`).join("")}</tbody></table>` : '<p class="kyc-audit-note">No field values differ.</p>'}</div></details>`;
      }).join(""));
      more.innerHTML = offset >= total ? (total ? `<div class="kyc-end">${total} ${total === 1 ? "event" : "events"}</div>` : stateBox("No history recorded.")) : `<button type="button" class="kyc-btn" data-more-btn>Load older events (${total - offset} more)</button>`;
      const btn = more.querySelector("[data-more-btn]"); if (btn) btn.onclick = next;
    } catch (error) {
      if (gone || mine !== token) return;
      more.innerHTML = stateBox(`${esc(debtorError(error))} <button type="button" class="kyc-btn" data-retry>Retry</button>`, "error");
      more.querySelector("[data-retry]").onclick = next;
    } finally { busy = false; }
  }
  host.querySelectorAll("[data-entity]").forEach((button) => button.addEventListener("click", () => {
    if (button.dataset.entity === entity) return;
    entity = button.dataset.entity; offset = 0; total = Infinity; token++; busy = false; list.replaceChildren();
    host.querySelectorAll("[data-entity]").forEach((b) => b.setAttribute("aria-selected", String(b === button)));
    next();
  }));
  next();
  return { dispose() { gone = true; host.replaceChildren(); } };
}
