/**
 * Supply Batch Plan — client presentation of the server's WIP chronology.
 *
 * The canonical classification lives in the database view
 * v_batch_plan_batches_status (migration 20261211155701). This module NEVER
 * compares dates or derives ordering; it only validates that the server
 * contract is present and well-formed, maps server statuses to concise
 * human-readable wording, tallies counts and decides whether application is
 * gated. Anything it cannot positively verify is "unavailable", never "clear".
 *
 * is_wip / map_status remain operational indicators and are deliberately not
 * inputs to any chronology outcome here.
 */

export const CHRONOLOGY_SELECT_COLUMNS = [
  "batch_id",
  "product_id",
  "product_name",
  "month_start",
  "batch_no_seq",
  "batch_size",
  "source_rule",
  "map_status",
  "mapped_bn",
  "mapped_size",
  "bmr_id",
  "is_wip",
  "size_mismatch_label",
  "bmr_linked_at",
  "commenced_on",
  "commencement_log_id",
  "commencement_activity",
  "commencement_evidence_quality",
  "chronology_status",
  "chronology_conflict",
  "chronology_review_required",
].join(",");

/** Pre-chronology projection, used only to keep the table readable if the new columns are unavailable. */
export const LEGACY_SELECT_COLUMNS =
  "batch_id,product_id,product_name,month_start,batch_no_seq,batch_size,source_rule,map_status,mapped_bn,mapped_size,bmr_id,is_wip,size_mismatch_label";

export const CHRONOLOGY_REQUIRED_FIELDS = [
  "chronology_status",
  "chronology_conflict",
  "chronology_review_required",
];

/** Kinds drive styling and gating. */
export const KIND = Object.freeze({
  VALID: "valid",
  CONFLICT: "conflict",
  REVIEW: "review",
  NO_EVIDENCE: "no-evidence",
  UNMAPPED: "unmapped",
  UNAVAILABLE: "unavailable",
});

const STATUS_KIND = Object.freeze({
  UNMAPPED: KIND.UNMAPPED,
  VALID: KIND.VALID,
  CONFLICT: KIND.CONFLICT,
  REVIEW_SAME_DAY: KIND.REVIEW,
  REVIEW_MISSING_MAPPING: KIND.REVIEW,
  REVIEW_MISSING_COMMENCEMENT: KIND.REVIEW,
  REVIEW_IDENTITY: KIND.REVIEW,
  NO_COMMENCEMENT_EVIDENCE: KIND.NO_EVIDENCE,
});

export const SUPPORTED_CHRONOLOGY_STATUSES = Object.freeze(
  Object.keys(STATUS_KIND),
);

const REVIEW_REASON = Object.freeze({
  REVIEW_SAME_DAY:
    "Work and mapping fall on the same day, so their order cannot be confirmed.",
  REVIEW_MISSING_MAPPING: "The mapping date is missing or invalid.",
  REVIEW_MISSING_COMMENCEMENT:
    "Recorded work has an incomplete or contradictory start date.",
  REVIEW_IDENTITY:
    "Work records cannot be reliably tied to this product and batch number.",
});

const BADGE = Object.freeze({
  [KIND.VALID]: "Mapped before work began",
  [KIND.CONFLICT]: "Work began before mapping",
  [KIND.REVIEW]: "Evidence review needed",
  [KIND.NO_EVIDENCE]: "No work recorded yet",
  [KIND.UNMAPPED]: "Not mapped",
  [KIND.UNAVAILABLE]: "Check unavailable",
});

const IST = "Asia/Kolkata";

/** Display-only date formatting (no ordering decisions). */
export function formatEvidenceDate(value) {
  if (value == null || value === "") return "";
  const s = String(value);
  // date-only server value (commenced_on): keep the calendar day verbatim
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  const d = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)) : new Date(s);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: m ? "UTC" : IST,
  }).format(d);
}

export function escapeHtml(value) {
  const map = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  };
  return String(value ?? "").replace(/[&<>"']/g, (c) => map[c]);
}

/**
 * Validate that a row carries a well-formed chronology contract.
 * Returns null when valid, or a short reason when it must be treated as unavailable.
 */
export function chronologyContractProblem(row) {
  if (!row || typeof row !== "object") return "no row";
  for (const f of CHRONOLOGY_REQUIRED_FIELDS) {
    if (!(f in row) || row[f] === undefined || row[f] === null)
      return `missing ${f}`;
  }
  const status = row.chronology_status;
  if (typeof status !== "string" || !(status in STATUS_KIND))
    return "unrecognised chronology status";
  if (
    typeof row.chronology_conflict !== "boolean" ||
    typeof row.chronology_review_required !== "boolean"
  )
    return "malformed chronology flags";
  // The booleans must agree with the status; a disagreement is a contract fault, not a result.
  if (row.chronology_conflict !== (status === "CONFLICT"))
    return "conflict flag disagrees with status";
  if (row.chronology_review_required !== (STATUS_KIND[status] === KIND.REVIEW))
    return "review flag disagrees with status";
  return null;
}

/** Compact evidence for one row; plain text (escape before inserting into HTML). */
export function evidenceParts(row) {
  const parts = [];
  const linked = formatEvidenceDate(row?.bmr_linked_at);
  const began = formatEvidenceDate(row?.commenced_on);
  if (linked) parts.push(`Mapped ${linked}`);
  if (began) {
    const act = row.commencement_activity
      ? ` – ${String(row.commencement_activity).trim()}`
      : "";
    const log = row.commencement_log_id
      ? ` (log #${row.commencement_log_id})`
      : "";
    parts.push(`Work recorded ${began}${act}${log}`);
  }
  return parts;
}

/** Classify one server row for display. Pure mapping of server output. */
export function classifyRow(row, headerStatus) {
  const problem = chronologyContractProblem(row);
  if (problem) {
    return {
      kind: KIND.UNAVAILABLE,
      badge: BADGE[KIND.UNAVAILABLE],
      reason: "Chronology could not be verified for this batch.",
      evidence: [],
      status: null,
    };
  }
  const status = row.chronology_status;
  const kind = STATUS_KIND[status];
  const evidence = evidenceParts(row);
  let reason = "";
  switch (kind) {
    case KIND.CONFLICT:
      reason =
        headerStatus === "applied" || headerStatus === "archived"
          ? "Recorded work started before this batch was mapped. This is a historical exception and does not change the plan's applied status."
          : "Recorded work started before this batch was mapped. Re-check the mapping before the plan is applied.";
      break;
    case KIND.REVIEW:
      reason = REVIEW_REASON[status];
      break;
    case KIND.VALID:
      reason = row.is_wip
        ? "In progress, and work began after mapping."
        : "Work began after mapping.";
      break;
    case KIND.NO_EVIDENCE:
      reason = "No commencement has been recorded for this batch.";
      break;
    case KIND.UNMAPPED:
      reason = "Not yet mapped to a BMR.";
      break;
    default:
      break;
  }
  return { kind, badge: BADGE[kind], reason, evidence, status };
}

/** Independent size mismatch; unrelated to chronology. */
export function sizeMismatchOf(row) {
  const label = row?.size_mismatch_label;
  return typeof label === "string" && label.trim() !== "" ? label.trim() : null;
}

/**
 * Tally a result set. `rows` null/undefined (query failure) or any malformed /
 * duplicated row makes the whole summary unavailable.
 */
export function summarizeChronology(rows, { queryFailed = false } = {}) {
  const s = {
    available: false,
    total: 0,
    valid: 0,
    conflict: 0,
    review: 0,
    noEvidence: 0,
    unmapped: 0,
    unavailableRows: 0,
    duplicateRows: 0,
    sizeMismatch: 0,
    sizeAvailable: true,
    wip: 0,
    reason: "",
  };
  if (queryFailed || !Array.isArray(rows)) {
    s.reason = "the chronology query did not return";
    return s;
  }
  s.total = rows.length;
  const seen = new Set();
  for (const r of rows) {
    if (r && r.batch_id != null) {
      if (seen.has(r.batch_id)) s.duplicateRows += 1;
      seen.add(r.batch_id);
    }
    if (r?.is_wip === true) s.wip += 1;
    if (!r || !("size_mismatch_label" in r)) s.sizeAvailable = false;
    else if (sizeMismatchOf(r)) s.sizeMismatch += 1;
    const c = classifyRow(r);
    switch (c.kind) {
      case KIND.VALID:
        s.valid += 1;
        break;
      case KIND.CONFLICT:
        s.conflict += 1;
        break;
      case KIND.REVIEW:
        s.review += 1;
        break;
      case KIND.NO_EVIDENCE:
        s.noEvidence += 1;
        break;
      case KIND.UNMAPPED:
        s.unmapped += 1;
        break;
      default:
        s.unavailableRows += 1;
    }
  }
  if (s.unavailableRows > 0) {
    s.reason = "some batches returned no usable chronology";
  } else if (s.duplicateRows > 0) {
    s.reason = "more than one row was returned for a batch";
  } else {
    s.available = true;
  }
  return s;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * Decide the chronology gate for a plan header.
 * state: pass | blocked | review | unavailable | historical-pass | historical-note
 * `allowsApply` is true only for a verified, exception-free draft/submitted plan.
 */
export function chronologyGate(summary, headerStatus) {
  const historical = headerStatus === "applied" || headerStatus === "archived";
  if (!summary || !summary.available) {
    return {
      state: "unavailable",
      allowsApply: false,
      historical,
      title: "Chronology unavailable",
      message: `Commencement chronology could not be verified${
        summary?.reason ? ` (${summary.reason})` : ""
      }. Application stays blocked until it loads.`,
    };
  }
  const bits = [];
  if (summary.conflict)
    bits.push(
      `${plural(summary.conflict, "batch", "batches")} began before mapping`,
    );
  if (summary.review)
    bits.push(
      `${plural(summary.review, "batch needs", "batches need")} evidence review`,
    );
  if (historical) {
    if (!bits.length) {
      return {
        state: "historical-pass",
        allowsApply: false,
        historical,
        title: "Chronology consistent",
        message: "No batch began before it was mapped.",
      };
    }
    return {
      state: "historical-note",
      allowsApply: false,
      historical,
      title: "Historical exceptions",
      message: `${bits.join("; ")}. Recorded for information only: this plan stays ${headerStatus} and needs no reapplication.`,
    };
  }
  if (summary.conflict) {
    return {
      state: "blocked",
      allowsApply: false,
      historical,
      title: "Work began before mapping",
      message: `${bits.join("; ")}. Resolve before applying.`,
    };
  }
  if (summary.review) {
    return {
      state: "review",
      allowsApply: false,
      historical,
      title: "Evidence review needed",
      message: `${bits.join("; ")}. Resolve before applying.`,
    };
  }
  return {
    state: "pass",
    allowsApply: true,
    historical,
    title: "Chronology clear",
    message:
      summary.noEvidence > 0
        ? `No conflicts. ${plural(summary.noEvidence, "batch has", "batches have")} no recorded work yet.`
        : "No conflicts.",
  };
}

/** One-line banner text for the Batches tab. */
export function chronologyBannerText(summary, headerStatus) {
  const gate = chronologyGate(summary, headerStatus);
  if (!summary?.available) return { gate, text: gate.message };
  const parts = [];
  if (summary.conflict) parts.push(`${summary.conflict} began before mapping`);
  if (summary.review) parts.push(`${summary.review} need evidence review`);
  if (summary.valid) parts.push(`${summary.valid} mapped before work began`);
  if (summary.noEvidence) parts.push(`${summary.noEvidence} no work recorded`);
  if (summary.unmapped) parts.push(`${summary.unmapped} not mapped`);
  const counts = parts.join(" · ");
  const lead =
    gate.historical && (summary.conflict || summary.review)
      ? `Plan stays ${headerStatus}; exceptions are for information. `
      : "";
  return { gate, text: `${lead}${counts}` };
}

/** Parse a PostgREST/Postgres error into text a planner can act on. */
export function describeServerError(error) {
  if (!error) return "";
  const msg = String(error.message || error.details || error.hint || "").trim();
  const code = error.code ? ` (${error.code})` : "";
  if (error.code === "40001")
    return "The plan was changing at the same time. Please try again.";
  if (error.code === "23P01")
    return "Another applied plan already covers this period.";
  return msg ? `${msg}${code}` : `Request failed${code}`;
}
