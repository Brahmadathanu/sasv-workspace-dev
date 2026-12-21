/**
 * Authoritative worklist status. The legacy worklist shows the older review checklist (and hard-codes Product 262 as
 * DONE after its historic portal save). That is history, not programme completion. Programme completion is only what the
 * deployed server projection says, so every worklist row gets exactly one server answer, or an explicit "not available".
 *
 * Pure logic, no DOM and no network of its own: the adapter is passed in. Nothing here recomputes readiness.
 */
import * as M from "./eaushadhi-programme-model.js";

export const WORKLIST_PAGE_SIZE = 200;
export const WORKLIST_MAX_PAGES = 10;

/**
 * Read the status of every licensed product with bounded keyset paging (at most WORKLIST_MAX_PAGES requests).
 * @returns {{byId: Map<number,{overall:string,next:string|null,asOf:string,blockers:object[]}>, asOf:string|null, total:number, truncated:boolean, pages:number}}
 */
export async function readServerStatusMap(api, { signal, maxPages = WORKLIST_MAX_PAGES } = {}) {
  const byId = new Map();
  let cursor = null;
  let asOf = null;
  let total = 0;
  let pages = 0;
  let truncated = false;
  for (;;) {
    const out = await api.fetchInventory({}, { limit: WORKLIST_PAGE_SIZE, afterProductId: cursor }, { signal });
    pages += 1;
    asOf = asOf || out.asOf;
    total = out.total;
    for (const it of out.items) byId.set(it.product_id, { overall: it.overall_status, next: it.next_required_action, asOf: out.asOf, blockers: it.blockers || [] });
    if (out.nextCursor == null || out.items.length === 0) break;
    if (pages >= maxPages) {
      truncated = true;
      break;
    }
    cursor = out.nextCursor;
  }
  return { byId, asOf, total, truncated, pages };
}

export function emptyWorklistStatus() {
  return { status: "idle", byId: new Map(), asOf: null, total: 0, truncated: false, error: null, dirty: false, userId: null, readAt: null };
}

/**
 * The one answer shown for a worklist row.
 * @param {object} p
 * @param {number} p.productId
 * @param {ReturnType<typeof emptyWorklistStatus>} p.wl
 * @param {boolean} p.legacyDone  the legacy worklist places this product in its Done queue
 * @returns {{state:'ready'|'loading'|'unavailable'|'stale'|'no-record', overall:string|null, label:string, tone:string, detail:string, next:string|null, complete:boolean, legacyConflict:boolean}}
 */
export function rowAuthority({ productId, wl, legacyDone = false }) {
  const rec = wl.byId.get(Number(productId)) || null;
  const stale = wl.byId.size > 0 && (wl.status === "error" || wl.dirty === true);
  let out;
  if (!rec) {
    if (wl.status === "idle" || (wl.status === "loading" && wl.byId.size === 0)) {
      out = { state: "loading", overall: null, label: "Checking server status\u2026", tone: "neutral", detail: "Completion is not confirmed until the server answers.", next: null };
    } else if (wl.status === "error" && wl.byId.size === 0) {
      out = { state: "unavailable", overall: null, label: "Server status unavailable", tone: "warning", detail: "Completion cannot be confirmed right now. Try again.", next: null };
    } else if (wl.truncated) {
      out = { state: "unavailable", overall: null, label: "Server status not read", tone: "warning", detail: "This product is beyond the part of the list that was read. Open it to see its status.", next: null };
    } else {
      out = { state: "no-record", overall: null, label: "No server record", tone: "neutral", detail: "The server does not list this product in the licensed programme.", next: null };
    }
  } else {
    const info = M.describeOverallStatus(rec.overall);
    const complete = rec.overall === "COMPLETE" && !stale;
    if (stale) {
      out = { state: "stale", overall: rec.overall, label: `${info.label} (not refreshed)`, tone: "warning", detail: `Last read ${M.formatIst(rec.asOf)}. It may have changed since. Refresh to confirm.`, next: rec.next };
    } else {
      out = { state: "ready", overall: rec.overall, label: info.label, tone: info.tone, detail: info.help || "", next: rec.next };
    }
    out.complete = complete;
  }
  out.complete = out.complete === true;
  out.legacyConflict = legacyDone === true && !out.complete;
  return out;
}

/** Plain-language line shown under the badge. Historic portal evidence is kept apart from current completion. */
export function rowNote(a, { productId } = {}) {
  if (a.legacyConflict) {
    const lead = Number(productId) === 262
      ? "Earlier portal work is on record for this product, but that is history."
      : "The older checklist shows this as done, but the server has not confirmed it.";
    if (a.state === "ready" && a.next) return `${lead} Next: ${M.describeNextAction(a.next).label}.`;
    return `${lead} ${a.detail}`.trim();
  }
  if (a.state === "ready" && a.next && a.next !== "NONE") return `Next: ${M.describeNextAction(a.next).label}`;
  if (a.state === "ready" && a.complete) return "Nothing outstanding.";
  return a.state === "ready" ? "" : a.detail;
}
