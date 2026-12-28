/* eslint-env node */

/**
 * Read-only duplicate guard for Karpooradi Product Details create.
 * Uses LoadProductDataforLegacy blank-search full-list coverage + local exact
 * classification — never visible-page inference alone.
 */

const { classifyLookupMatches, namesEqualExact, normalizeLookupName } = require("./lookup-equality");
const { EXPECTED_PORTAL_PRODUCT_NAME } = require("./product-details-field-map");

/** Upper bound for full-list refetch (pageno=0, length=TotalCount). */
const MAX_LIST_ROWS = 500;

/** Bound retained list-row edit HTML (never execute). */
const MAX_EDIT_HTML_CHARS = 8000;

const DUPLICATE_OUTCOME = Object.freeze({
  NONE: "NONE",
  EXACT_ONE: "EXACT_ONE",
  AMBIGUOUS: "AMBIGUOUS",
  SEARCH_INCOMPLETE: "SEARCH_INCOMPLETE",
  COVERAGE_UNPROVEN: "COVERAGE_UNPROVEN",
});

const FORBIDDEN_PORTAL_PRODUCT_IDS = Object.freeze(["0", "-1", "262"]);

/**
 * Bound string-only edit HTML from a list row. Never evaluates HTML/JS.
 * @param {unknown} edit
 * @returns {string|null}
 */
function boundEditHtml(edit) {
  if (typeof edit !== "string") return null;
  if (!edit) return "";
  return edit.length > MAX_EDIT_HTML_CHARS ? edit.slice(0, MAX_EDIT_HTML_CHARS) : edit;
}

/**
 * Parse hidden hid* input values from edit HTML via regex only.
 * Requires exactly one hid* element that yields a non-blank value.
 * @param {unknown} edit
 * @returns {{ ok: boolean, reason?: string, values: string[], portalProductId?: string|null }}
 */
function extractHidValuesFromEditHtml(edit) {
  if (typeof edit !== "string") {
    return { ok: false, reason: "edit_missing", values: [] };
  }
  if (!edit.trim()) {
    return { ok: false, reason: "edit_blank", values: [] };
  }

  const hidIds = [];
  const idRe = /id\s*=\s*['"](hid\d+)['"]/gi;
  let idMatch;
  while ((idMatch = idRe.exec(edit)) !== null) {
    hidIds.push(idMatch[1]);
  }
  if (hidIds.length === 0) {
    return { ok: false, reason: "hid_input_missing", values: [] };
  }

  const values = [];
  for (const hidId of hidIds) {
    const escaped = hidId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const reValueAfterId = new RegExp(
      `id\\s*=\\s*['"]${escaped}['"][^>]*value\\s*=\\s*['"]([^'"]*)['"]`,
      "i",
    );
    const reValueBeforeId = new RegExp(
      `value\\s*=\\s*['"]([^'"]*)['"][^>]*id\\s*=\\s*['"]${escaped}['"]`,
      "i",
    );
    const m = edit.match(reValueAfterId) || edit.match(reValueBeforeId);
    if (!m) {
      return { ok: false, reason: "hid_value_missing", values: [] };
    }
    values.push(String(m[1]).trim());
  }

  if (values.length !== 1) {
    return { ok: false, reason: "hid_value_count_not_one", values };
  }

  const portalProductId = values[0];
  if (!portalProductId) {
    return { ok: false, reason: "hid_value_blank", values };
  }
  if (FORBIDDEN_PORTAL_PRODUCT_IDS.includes(portalProductId)) {
    return { ok: false, reason: "hid_value_forbidden", values, portalProductId };
  }

  return { ok: true, values, portalProductId };
}

/**
 * Source-proven EXACT_ONE portal product id from edit HTML hid* only.
 * Never treats top-level row.id / row.product_id as authoritative.
 * @param {object|null|undefined} match
 */
function deriveExactOnePortalProductId(match) {
  if (!match || typeof match !== "object") {
    return { ok: false, reason: "match_missing", portalProductId: null, values: [] };
  }
  return extractHidValuesFromEditHtml(match.edit);
}

/**
 * Normalize one list row while preserving bounded edit HTML for hid* recovery.
 */
function normalizeListRow(row) {
  if (row == null) return { name: "", edit: null };
  if (typeof row === "string") return { name: row, edit: null };
  if (Array.isArray(row)) return { name: String(row[1] || row[0] || ""), edit: null };
  const edit = boundEditHtml(row.edit);
  const out = {
    name: String(row.name || row.product_name || row.ProductName || ""),
    edit,
  };
  // Retain top-level ids only as non-authoritative diagnostics.
  if (row.id != null) out.id = row.id;
  else if (row.product_id != null) out.id = row.product_id;
  if (row.product_id != null) out.product_id = row.product_id;
  return out;
}

/**
 * Portal business-failure detector for list responses.
 * Fail closed on status 0 / "0" / false / "false".
 */
function isPortalListBusinessFailure(payload) {
  if (!payload || typeof payload !== "object") return false;
  const status = payload.status;
  if (status === 0 || status === false) return true;
  if (status == null) return false;
  const text = String(status).trim().toLowerCase();
  return text === "0" || text === "false";
}

function transportSearchIsBlank(res) {
  if (res?.transportSearchBlank === true) return true;
  if (Object.prototype.hasOwnProperty.call(res || {}, "transportSearch")) {
    return String(res.transportSearch ?? "").trim() === "";
  }
  return false;
}

/**
 * @param {object} searchResponse
 */
function assessSearchCoverage(searchResponse, expectedName = EXPECTED_PORTAL_PRODUCT_NAME) {
  const res = searchResponse && typeof searchResponse === "object" ? searchResponse : null;
  if (!res) {
    return { ok: false, outcome: DUPLICATE_OUTCOME.SEARCH_INCOMPLETE, reason: "missing_search_response" };
  }
  const source = String(res.source || "").toLowerCase();
  if (!source || !/loadproductdataforlegacy/.test(source)) {
    return {
      ok: false,
      outcome: DUPLICATE_OUTCOME.SEARCH_INCOMPLETE,
      reason: "search_source_not_loadproductdataforlegacy",
    };
  }
  if (!transportSearchIsBlank(res)) {
    return {
      ok: false,
      outcome: DUPLICATE_OUTCOME.SEARCH_INCOMPLETE,
      reason: "transport_search_not_blank",
    };
  }
  if (res.localExactEvaluation !== true) {
    return {
      ok: false,
      outcome: DUPLICATE_OUTCOME.SEARCH_INCOMPLETE,
      reason: "local_exact_evaluation_not_asserted",
    };
  }
  const targetName = res.targetName || res.searchTerm || expectedName;
  if (!expectedName || !namesEqualExact(normalizeLookupName(targetName), expectedName)) {
    return {
      ok: false,
      outcome: DUPLICATE_OUTCOME.SEARCH_INCOMPLETE,
      reason:
        expectedName === EXPECTED_PORTAL_PRODUCT_NAME
          ? "target_name_not_karpooradi"
          : "target_name_mismatch",
    };
  }
  if (!Array.isArray(res.rows)) {
    return {
      ok: false,
      outcome: DUPLICATE_OUTCOME.SEARCH_INCOMPLETE,
      reason: "rows_missing",
    };
  }
  const total =
    res.totalCount == null || res.totalCount === ""
      ? null
      : Number(res.totalCount);
  if (!Number.isFinite(total) || total < 0) {
    return {
      ok: false,
      outcome: DUPLICATE_OUTCOME.COVERAGE_UNPROVEN,
      reason: "total_count_unavailable",
    };
  }
  if (res.coverageComplete !== true) {
    return {
      ok: false,
      outcome: DUPLICATE_OUTCOME.COVERAGE_UNPROVEN,
      reason: res.reason || "result_page_incomplete_vs_total_count",
      totalCount: total,
      rowCount: res.rows.length,
    };
  }
  if (total === 0 && res.rows.length !== 0) {
    return {
      ok: false,
      outcome: DUPLICATE_OUTCOME.COVERAGE_UNPROVEN,
      reason: "total_zero_with_rows",
      totalCount: total,
      rowCount: res.rows.length,
    };
  }
  if (res.rows.length > total) {
    return {
      ok: false,
      outcome: DUPLICATE_OUTCOME.COVERAGE_UNPROVEN,
      reason: "rows_exceed_total_count",
      totalCount: total,
      rowCount: res.rows.length,
    };
  }
  if (total > 0 && res.rows.length !== total) {
    return {
      ok: false,
      outcome: DUPLICATE_OUTCOME.COVERAGE_UNPROVEN,
      reason: "result_page_incomplete_vs_total_count",
      totalCount: total,
      rowCount: res.rows.length,
    };
  }
  return { ok: true, totalCount: total, rows: res.rows, targetName };
}

function evaluateDuplicateGuard(searchResponse, expectedName = EXPECTED_PORTAL_PRODUCT_NAME) {
  const coverage = assessSearchCoverage(searchResponse || {}, expectedName);
  if (!coverage.ok) {
    return {
      ok: false,
      outcome: coverage.outcome,
      reason: coverage.reason,
      matches: [],
      totalCount: coverage.totalCount,
      rowCount: coverage.rowCount,
      message:
        coverage.outcome === DUPLICATE_OUTCOME.COVERAGE_UNPROVEN
          ? "Duplicate search coverage is unproven; refusing create."
          : "Duplicate search is incomplete; refusing create.",
    };
  }

  const classified = classifyLookupMatches(coverage.rows, expectedName);
  if (classified.outcome === "NONE") {
    return {
      ok: true,
      outcome: DUPLICATE_OUTCOME.NONE,
      matches: [],
      totalCount: coverage.totalCount,
      message:
        coverage.totalCount === 0
          ? "Blank-list coverage proved empty catalog; no exact-name match."
          : `Blank-list coverage complete; no exact-name match for ${expectedName}.`,
    };
  }
  if (classified.outcome === "EXACT_ONE") {
    const match = classified.matches[0] || null;
    const idParse = deriveExactOnePortalProductId(match);
    const matches = classified.matches.map((row, index) => {
      if (index !== 0 || !row || typeof row !== "object") return row;
      if (!idParse.ok) return row;
      return { ...row, portalProductId: idParse.portalProductId };
    });
    return {
      ok: false,
      outcome: DUPLICATE_OUTCOME.EXACT_ONE,
      matches,
      totalCount: coverage.totalCount,
      portalProductId: idParse.ok ? idParse.portalProductId : null,
      portalProductIdParse: {
        ok: idParse.ok === true,
        reason: idParse.reason || null,
      },
      message: idParse.ok
        ? "Exact portal product already exists; refusing duplicate create."
        : "Exact portal name match found, but hid* portal product id is unproven; refusing create.",
    };
  }
  return {
    ok: false,
    outcome: DUPLICATE_OUTCOME.AMBIGUOUS,
    matches: classified.matches,
    totalCount: coverage.totalCount,
    message: "Ambiguous exact-name matches; refusing create.",
  };
}

/**
 * Normalize LoadProductDataforLegacy list response into duplicate-guard input.
 * Accepts DataTable-style TotalCount / aaData payloads only.
 * Does not set coverageComplete from a single page alone for non-zero catalogs
 * unless rows.length === TotalCount.
 */
function normalizeLoadProductDataforLegacyResponse(raw, targetName) {
  const resolvedTarget = targetName || EXPECTED_PORTAL_PRODUCT_NAME;
  const payload = raw && typeof raw === "object" ? raw : null;
  if (!payload) {
    return {
      source: "LoadProductDataforLegacy",
      mechanism: "datatable_list_post",
      transportSearch: "",
      transportSearchBlank: true,
      targetName: resolvedTarget,
      localExactEvaluation: true,
      totalCount: null,
      rows: null,
      coverageComplete: false,
      reason: "response_not_object",
    };
  }
  if (isPortalListBusinessFailure(payload)) {
    return {
      source: "LoadProductDataforLegacy",
      mechanism: "datatable_list_post",
      transportSearch: "",
      transportSearchBlank: true,
      targetName: resolvedTarget,
      localExactEvaluation: true,
      totalCount: null,
      rows: null,
      coverageComplete: false,
      reason: "portal_business_failure",
      portalStatus: payload.status,
      portalMessage: payload.message != null ? String(payload.message) : null,
    };
  }
  const rowsRaw = Array.isArray(payload.aaData)
    ? payload.aaData
    : Array.isArray(payload.statusData)
      ? payload.statusData
      : Array.isArray(payload.data)
        ? payload.data
        : Array.isArray(payload.rows)
          ? payload.rows
          : null;
  const totalCount =
    payload.TotalCount != null
      ? Number(payload.TotalCount)
      : payload.iTotalRecords != null
        ? Number(payload.iTotalRecords)
        : payload.totalCount != null
          ? Number(payload.totalCount)
          : null;
  const rows = Array.isArray(rowsRaw) ? rowsRaw.map(normalizeListRow) : null;
  const finiteTotal = Number.isFinite(totalCount) ? totalCount : null;
  const coverageComplete =
    finiteTotal != null &&
    Array.isArray(rows) &&
    ((finiteTotal === 0 && rows.length === 0) ||
      (finiteTotal > 0 && rows.length === finiteTotal));
  return {
    source: "LoadProductDataforLegacy",
    mechanism: "datatable_list_post",
    transportSearch: "",
    transportSearchBlank: true,
    targetName: resolvedTarget,
    localExactEvaluation: true,
    totalCount: finiteTotal,
    rows,
    coverageComplete,
  };
}

/**
 * Query params for the proven read-only list endpoint (portal DataTable path).
 * Transport search defaults to blank. targetName is never written into search.
 */
function buildLoadProductDataforLegacyListParams(transportSearchOrOptions, options = {}) {
  let transportSearch = "";
  let opts = options;
  if (
    transportSearchOrOptions != null &&
    typeof transportSearchOrOptions === "object" &&
    !Array.isArray(transportSearchOrOptions)
  ) {
    opts = transportSearchOrOptions;
    transportSearch =
      opts.transportSearch != null ? String(opts.transportSearch) : "";
  } else if (typeof transportSearchOrOptions === "string") {
    // Legacy callers passed searchTerm as first arg — ignore as transport; blank only.
    transportSearch = "";
    opts = options;
  }
  return {
    pageno: opts.pageno != null ? Number(opts.pageno) : 0,
    length: opts.length != null ? Number(opts.length) : 10,
    search: String(transportSearch),
    order: opts.order || "1,null",
    licenseid: opts.licenseid != null ? String(opts.licenseid) : "",
  };
}

/**
 * Build the relative list URL with encoded query parameters.
 */
function buildLoadProductDataforLegacyListUrl(
  baseRelativeUrl = "../admin/LoadProductDataforLegacy",
  params = {},
) {
  const base = String(baseRelativeUrl || "../admin/LoadProductDataforLegacy");
  const qs = new URLSearchParams();
  qs.set("pageno", String(params.pageno != null ? params.pageno : 0));
  qs.set("length", String(params.length != null ? params.length : 10));
  qs.set("search", String(params.search != null ? params.search : ""));
  qs.set("order", String(params.order != null ? params.order : "1,null"));
  qs.set("licenseid", String(params.licenseid != null ? params.licenseid : ""));
  const sep = base.includes("?") ? "&" : "?";
  return `${base}${sep}${qs.toString()}`;
}

/** @deprecated Use buildLoadProductDataforLegacyListParams — list inputs are query params, not body. */
function buildLoadProductDataforLegacyListBody(transportSearchOrOptions, options = {}) {
  return buildLoadProductDataforLegacyListParams(transportSearchOrOptions, options);
}

module.exports = {
  MAX_LIST_ROWS,
  MAX_EDIT_HTML_CHARS,
  DUPLICATE_OUTCOME,
  FORBIDDEN_PORTAL_PRODUCT_IDS,
  isPortalListBusinessFailure,
  assessSearchCoverage,
  evaluateDuplicateGuard,
  boundEditHtml,
  extractHidValuesFromEditHtml,
  deriveExactOnePortalProductId,
  normalizeListRow,
  normalizeLoadProductDataforLegacyResponse,
  buildLoadProductDataforLegacyListParams,
  buildLoadProductDataforLegacyListUrl,
  buildLoadProductDataforLegacyListBody,
};
