// Periodic Management Reporting: readiness of the material evidence, in plain words, from the server's own status (MATERIAL_READINESS_SERVING_V1).
// ONE reading of that status serves the headline, the detail view, the PDF, the infographic and the screen's "Check again", so the wording never differs between surfaces.
// Nothing is estimated: the state, the times and the counts are exactly what the server supplied. The report is never blocked by this module; it only says what is true.
import { fmtInstant } from "./periodic-reporting-contract.js?v=20261225-pr31";

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
const when = (v) => { try { return v ? fmtInstant(v) : ""; } catch { return ""; } };

/** The kinds, in the order a reader should think of them. wait: the condition clears by itself (regenerate after it); attention: someone has to act. */
export const READINESS = Object.freeze({
  READY: { tone: "ok", wait: false, attention: false, short: "Current" },
  UPDATING: { tone: "wait", wait: true, attention: false, short: "Updating" },
  QUEUED: { tone: "wait", wait: true, attention: false, short: "Refresh queued" },
  RUNNING: { tone: "wait", wait: true, attention: false, short: "Refreshing" },
  NEW_DAY: { tone: "wait", wait: true, attention: false, short: "Awaiting today's assessment" },
  FAILED: { tone: "warn", wait: true, attention: false, short: "Last refresh failed" },
  FAILED_REPEATEDLY: { tone: "warn", wait: false, attention: true, short: "Refresh keeps failing" },
  STALLED: { tone: "warn", wait: false, attention: true, short: "Automatic refresh not running" },
  AGED: { tone: "wait", wait: true, attention: false, short: "Older than a day" },
  NEVER: { tone: "wait", wait: true, attention: false, short: "Not assessed yet" },
  UNKNOWN: { tone: "unknown", wait: false, attention: false, short: "Status unavailable" },
});

// What changed, in words, from the server's own attribution (changed_inputs). Unknown keys are not guessed at: they are named generally.
const INPUT_WORDS = { pipeline: "production stages", stock: "stock", stock_items: "stock records", definitions: "definitions", master: "planning records", assessment_date: "the day",
  "snapshots.public.tally_rm_stock_snapshot": "raw-material stock", "snapshots.public.tally_plm_stock_snapshot": "packing-material stock", "snapshots.public.tally_ind_stock_snapshot": "indirect-material stock",
  "snapshots.public.sku_stock_snapshot": "finished-goods stock", "snapshots.public.tally_rm_pm_issues_snapshot": "issue records", "snapshots.app_private.mv_tally_fg_transfer_snapshot_latest": "transfer records" };
export function changedWhat(detail) {
  const a = obj(detail) && Array.isArray(detail.changed_inputs) ? detail.changed_inputs : [];
  const w = [...new Set(a.map((k) => INPUT_WORDS[String(k)] || "source records"))];
  return w.length ? w.join(", ") : "";
}
/** What the server says about when the next refresh may start (its own throttle), in words; "" when it did not say. */
export function nextAttemptWords(s) { const t = obj(s) && s.next_eligible_attempt_at ? when(s.next_eligible_attempt_at) : ""; return t ? `The next refresh can start at ${t}.` : ""; }
/** The plain answer to a refresh request (request_state is the server's own account of what happened to it). */
export function requestOutcome(data) {
  const st = obj(data) ? String(data.request_state || "") : "", at = obj(data) && data.request_next_eligible_at ? when(data.request_next_eligible_at) : "";
  switch (st) {
    case "QUEUED_FOR_NEXT_MINUTE_TICK": return { tone: "ok", text: "Refresh requested. It starts within about a minute." };
    case "ALREADY_QUEUED": return { tone: "ok", text: "A refresh is already queued. It starts within about a minute." };
    case "REFRESH_RUNNING": return { tone: "ok", text: "A refresh is running now. Check again in a minute." };
    case "ALREADY_CURRENT": return { tone: "ok", text: "The material evidence is already current." };
    case "TOO_SOON": return { tone: "warn", text: `A refresh was attempted a few minutes ago, so another cannot be requested yet${at ? ` (next possible at ${at})` : ""}.` };
    default: return null;
  }
}
/**
 * The reading of one status object (the server's `freshness`, or the answer of ei_material_readiness_status_v1): { kind, short, headline, detail, action, wait, attention, tone, asOf }.
 * `evidenceCurrent` true is the only READY: a state the module does not recognise is UNKNOWN, never a positive reading.
 */
export function readinessOf(status) {
  const s = obj(status);
  if (!s) return build("UNKNOWN", { headline: "The state of the material evidence could not be read.", detail: "Generate the report again in a few minutes.", action: "" });
  const state = String(s.freshness_state || s.state || "");
  const asOf = s.calculated_at || s.last_success_at || null, stamp = when(asOf);
  const health = obj(s.operational_health) || {};
  const failures = Number(s.consecutive_failures) || 0;
  const requested = !!s.refresh_requested_at && (!s.last_attempt_at || s.refresh_requested_at > s.last_attempt_at);
  const running = s.refresh_in_progress === true;
  if (state === "CURRENT" && s.evidence_current === true) return build("READY", { headline: stamp ? `Material evidence is current (assessed ${stamp}).` : "Material evidence is current.", detail: "", action: "", asOf });
  if (running) return build("RUNNING", { headline: "The material evidence is being refreshed now.", detail: s.refresh_running_since ? `It started at ${when(s.refresh_running_since)} and takes under a minute.` : "This takes under a minute.", action: "Wait a minute, then generate the report again.", asOf });
  switch (state) {
    case "NOT_ESTABLISHED": return build("NEVER", { headline: "The material evidence has not been assessed yet.", detail: health.tick_ok === false ? "The automatic refresh is not running." : "The first assessment is due automatically.", action: health.tick_ok === false ? "Ask the system administrator to check the automatic refresh." : "Wait a few minutes, then generate the report again.", asOf });
    case "STALE_REFRESH_FAILED": return failures >= 3
      ? build("FAILED_REPEATEDLY", { headline: `The material evidence could not be refreshed ${failures} times in a row.`, detail: `The last good assessment${stamp ? ` (${stamp})` : ""} is not shown as current.`, action: "Report this to the system administrator.", asOf })
      : build("FAILED", { headline: "The last refresh of the material evidence did not complete.", detail: `It is retried automatically every 15 minutes. ${nextAttemptWords(s)} The last good assessment${stamp ? ` (${stamp})` : ""} is not shown as current.`, action: "Wait about 15 minutes, then generate the report again.", asOf });
    case "STALE_SOURCE_CHANGED": return requested
      ? build("QUEUED", { headline: "A refresh of the material evidence has been requested.", detail: "It starts within about a minute. The earlier assessment is not shown as current.", action: "Wait a few minutes, then generate the report again.", asOf })
      : build("UPDATING", { headline: "Source records changed after the last material assessment.", detail: `${changedWhat(s.source_changed_detail) ? `Changed: ${changedWhat(s.source_changed_detail)}. ` : ""}Stock, issue or stage records were updated${s.source_changed_at ? ` at ${when(s.source_changed_at)}` : ""}; the assessment${stamp ? ` of ${stamp}` : ""} is not shown as current until it is refreshed. ${nextAttemptWords(s)}`, action: "This normally clears within about 30 minutes. Wait, then generate the report again.", asOf });
    case "STALE_DATE": return build("NEW_DAY", { headline: "Today's material assessment has not run yet.", detail: `The latest assessment${stamp ? ` (${stamp})` : ""} is from an earlier day.`, action: "It runs automatically within minutes of the day starting. Wait, then generate the report again.", asOf });
    case "STALE_AGE": return health.tick_ok === false || health.scheduled_refresh_ok === false
      ? build("STALLED", { headline: "The automatic refresh of the material evidence is not running.", detail: `The latest assessment${stamp ? ` (${stamp})` : ""} is more than a day old and is not shown as current.`, action: "Report this to the system administrator.", asOf })
      : build("AGED", { headline: "The material assessment is more than a day old.", detail: `The latest assessment${stamp ? ` (${stamp})` : ""} is not shown as current.`, action: "A scheduled refresh is due. Wait, then generate the report again.", asOf });
    default: return build("UNKNOWN", { headline: "The state of the material evidence could not be read.", detail: "", action: "Generate the report again in a few minutes.", asOf });
  }
}
function build(kind, x) { return { kind, ...READINESS[kind], ...x }; }

/** One line for the exports: what the report can and cannot say about the material evidence. null when it is current (nothing to qualify). */
export const readinessNote = (r) => (!r || r.kind === "READY" ? null : `Material evidence is not current: ${r.headline.replace(/\.$/, "")}. ${r.action || ""}`.trim());

/** The screen strip: status, one action sentence and, for a waiting state, the Check-again button. cooldown: seconds before the next check; checked: the answer of the last check. */
export const canRequestRefresh = (r) => !!r && ["UPDATING", "FAILED", "AGED"].includes(r.kind);
export function readinessHtml(r, { checking = false, cooldown = 0, supported = true, canRequest = false, esc }) {
  if (!r || r.kind === "READY") return "";
  const btn = r.wait && supported ? `<button type="button" class="pr-btn pr-ready-chk" data-act="ready-check"${checking || cooldown > 0 ? " disabled" : ""}>${checking ? "Checking…" : cooldown > 0 ? `Check again in ${cooldown}s` : "Check again"}</button>` : "";
  const req = supported && canRequest && canRequestRefresh(r) ? `<button type="button" class="pr-btn pr-ready-req" data-act="ready-request"${checking ? " disabled" : ""}>Refresh now</button>` : "";
  return `<div class="pr-ready pr-ready-${r.tone}" role="status" data-readiness="${esc(r.kind)}"><p><b>${esc(r.headline)}</b> ${esc(r.detail)}</p><p class="pr-ready-do">${r.attention ? "Needs attention: " : r.wait ? "Please wait: " : ""}${esc(r.action)}</p><div class="pr-ready-btns">${btn}${req}</div></div>`;
}
