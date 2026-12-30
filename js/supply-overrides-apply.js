/* Supply Overrides: what an Apply or Undo result means, in words the user can act on.
 *
 * Pure functions, so they can be tested without a browser. The database decides everything: it checks the permission,
 * applies or undoes in one transaction and sets the plan status. The page sends one request and reports the answer.
 */

/** Months up to and including the current one stop being planned after this day of the month (same day as the server). */
const FROZEN_AFTER_DAY = 25;

const count = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Row returned by apply_manual_plan_set: {inserted_count, updated_count, deactivated_count}. */
export function readApplyResult(data) {
  const row = Array.isArray(data) ? data[0] : data;
  return {
    added: count(row?.inserted_count),
    updated: count(row?.updated_count),
    removed: count(row?.deactivated_count),
  };
}

/** First month that is still being planned, as YYYY-MM-01. */
export function firstPlannedMonth(today = new Date()) {
  const shift = today.getDate() > FROZEN_AFTER_DAY ? 1 : 0;
  const d = new Date(today.getFullYear(), today.getMonth() + shift, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

export function applySuccessMessage(data, { firstPlanMonth, today } = {}) {
  const { added, updated, removed } = readApplyResult(data);
  const changes = [
    added && `${added} added`,
    updated && `${updated} updated`,
    removed && `${removed} removed`,
  ].filter(Boolean);
  const text = changes.length
    ? `Plan applied. Overrides: ${changes.join(", ")}.`
    : "Plan applied. Every quantity already matched the system, so no override was needed.";
  const past =
    firstPlanMonth && firstPlanMonth < firstPlannedMonth(today)
      ? " Past months of this plan were left unchanged."
      : "";
  return text + past;
}

export function undoSuccessMessage(data) {
  const removed = count(Array.isArray(data) ? data[0] : data);
  return removed
    ? `Undo complete. ${plural(removed, "override")} removed; the plan is back to draft.`
    : "Undo complete. This plan had no overrides to remove; it is back to draft.";
}

/**
 * Explain a failed request.
 * outcome "unchanged": the database refused or cancelled it, and a cancelled request changes nothing.
 * outcome "unknown": the answer was lost on the way, so the plan status must be read again.
 */
export function describeFailure(error, httpStatus) {
  const code = String(error?.code || "");
  const status = Number(httpStatus ?? error?.status) || 0;
  const said = String(error?.message || "").trim();
  const hint = String(error?.hint || "").trim();
  const unchanged = (message) => ({ outcome: "unchanged", message });

  if (code === "57014")
    return unchanged(
      "The server took too long and cancelled the request. Nothing was changed. Try again in a few minutes; if it happens again, tell the administrator.",
    );
  if (code === "55P03" || code === "40P01" || code === "40001")
    return unchanged(
      "Someone else is changing the same data. Nothing was changed. Try again in a minute.",
    );
  if (code === "PGRST301" || code === "PGRST303" || status === 401)
    return unchanged(
      "Your sign-in has expired. Nothing was changed. Sign in again and retry.",
    );
  if (code === "42501")
    return unchanged(
      "You need Edit permission for Supply Overrides to do this. Nothing was changed. Ask the administrator for access.",
    );
  // Raised by our own functions for the user to read: empty plan, wrong months, unplanned or traded products, deleted plan.
  if (["22023", "P0002", "55000", "23514"].includes(code) && said)
    return unchanged(
      [said, hint, hint.includes("Nothing was") ? "" : "Nothing was changed."]
        .filter(Boolean)
        .join(" "),
    );
  // Any other answer from the database or its API. A dropped database connection or a browser error is not an answer.
  if (/^([0-9A-Z]{5}|PGRST\d+)$/.test(code) && !/^(08|57P|PGRST001)/.test(code))
    return unchanged(
      `The server could not complete the request. Nothing was changed. Tell the administrator and quote error ${code}.`,
    );
  return {
    outcome: "unknown",
    message: "The connection was lost before the server answered.",
  };
}

/** After a lost answer: what the re-read plan status tells us. `after` is null when it could not be read. */
export function resolveUnknownOutcome(kind, before, after) {
  const lost = "The connection was lost before the server answered.";
  if (!after)
    return {
      ok: false,
      message: `${lost} The result could not be checked. When you are back online, reopen this page and look at the plan status.`,
    };
  const wanted = kind === "undo" ? "draft" : "applied";
  const done =
    after.status === wanted &&
    (before?.status !== wanted || before?.updatedAt !== after.updatedAt);
  if (done)
    return {
      ok: true,
      message:
        kind === "undo"
          ? "The connection dropped, but the undo was completed; the plan is back to draft."
          : "The connection dropped, but the plan was applied.",
    };
  return {
    ok: false,
    message: `${lost} The plan shows no change so far. Wait a minute and try again; repeating it is safe.`,
  };
}
