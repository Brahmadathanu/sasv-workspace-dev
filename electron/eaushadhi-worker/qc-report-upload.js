/* eslint-env node */

const { ERROR_KINDS, WorkerError, workerError } = require("./errors");
const { FIRST_CONTROLLED_PRODUCT_ID } = require("./product-lock");
const { validateAccessToken } = require("./validate");

const QC_PREPARATION_READ_RPC = "rpc_eaushadhi_qc_preparation_read_v1";
const QC_REPORT_LIST_RPC = "rpc_eaushadhi_qc_report_read_v1";
const QC_PREPARATION_SOURCE_KEY = "manual-qc:262:primary";
// Canonical server naming (EA-CANON Stage 1): EAUSHADHI_P<id>_<NAME>_STABILITY_REPORT_S<study>_V<version>.pdf under stability-report/<product>/<prep>/.
// TEMPORARY: the pre-migration P0262 form is still accepted so this worker also runs against a server that has not been migrated yet.
// Retirement condition: production holds the legacy-named P0262 report object; remove the legacy alternative when that asset is relabelled to the canonical name. The server remains the authority for names and paths.
const QC_REPORT_CANONICAL_FILENAME_RE = /^EAUSHADHI_P[0-9]{1,6}_[A-Z0-9_]{1,80}_STABILITY_REPORT_S[0-9]{2}_V[0-9]{2}\.pdf$/;
const QC_REPORT_LEGACY_FILENAME_RE = /^EAUSHADHI_P0262_KARPOORADI_THAILAM_QC_TEST_REPORT_V[0-9]{2}\.pdf$/;
const QC_REPORT_FILENAME_RE = {
  test: (value) => QC_REPORT_CANONICAL_FILENAME_RE.test(value) || QC_REPORT_LEGACY_FILENAME_RE.test(value),
};
const QC_REPORT_MAX_BYTES = 2 * 1024 * 1024;
const QC_REPORT_STATUSES = new Set(["RESERVED", "REGISTERED", "REVOKED"]);

function assertReportProduct(productId) {
  const id = typeof productId === "number" ? productId : Number(productId);
  if (!Number.isInteger(id) || id !== FIRST_CONTROLLED_PRODUCT_ID) {
    throw workerError(
      ERROR_KINDS.PRODUCT_NOT_ALLOWED,
      "QC test report upload accepts only product 262.",
    );
  }
  return id;
}

function assertRpc(callRpc) {
  if (typeof callRpc !== "function") {
    throw workerError(ERROR_KINDS.CRASH, "Server RPC adapter is missing.");
  }
}

function toReportError(error) {
  if (error instanceof WorkerError) return error;
  const status = Number(error?.status || error?.statusCode || 0);
  const code = String(error?.code || error?.errcode || "");
  if (status === 401 || status === 403 || code === "42501" || code === "PGRST301") {
    return workerError(ERROR_KINDS.AUTHORIZATION, "Not authorized for e-Aushadhi automation.");
  }
  if (code === "40001") {
    return workerError(ERROR_KINDS.STALE, "Stale reservation — reload and retry");
  }
  if (code === "P0002") {
    return workerError(
      ERROR_KINDS.STALE,
      "Server copy changed — reload to compare; nothing was overwritten.",
    );
  }
  if (code === "23505") {
    return workerError(ERROR_KINDS.STALE, "This reservation is already registered.");
  }
  if (code === "22023" || code === "23514") {
    return workerError(ERROR_KINDS.CONTRACT_INCOMPLETE, "QC test report was not accepted.");
  }
  return workerError(ERROR_KINDS.CRASH, "QC test report upload failed.");
}

function assertReportRows(data) {
  if (!Array.isArray(data)) {
    throw workerError(ERROR_KINDS.CONTRACT_INCOMPLETE, "QC test report list was not accepted.");
  }
  return data.map((item) => {
    const versionNo = item?.version_no;
    const status = item?.status;
    const fileName = item?.expected_file_name;
    if (
      typeof versionNo !== "number"
      || !Number.isInteger(versionNo)
      || versionNo <= 0
      || !QC_REPORT_STATUSES.has(status)
      || typeof fileName !== "string"
      || !QC_REPORT_FILENAME_RE.test(fileName)
    ) {
      throw workerError(ERROR_KINDS.CONTRACT_INCOMPLETE, "QC test report list was not accepted.");
    }
    return item;
  });
}

async function listQcReports({ productId, accessToken, callRpc } = {}) {
  const id = assertReportProduct(productId);
  const token = validateAccessToken(accessToken);
  assertRpc(callRpc);
  let data;
  try {
    data = await callRpc(token, QC_REPORT_LIST_RPC, { p_product_id: id });
  } catch (error) {
    throw toReportError(error);
  }
  return {
    ok: true,
    operation: "qc-report-list",
    productId: id,
    reports: assertReportRows(data),
    mutated: false,
  };
}

module.exports = {
  QC_PREPARATION_READ_RPC,
  QC_REPORT_LIST_RPC,
  QC_PREPARATION_SOURCE_KEY,
  QC_REPORT_FILENAME_RE,
  QC_REPORT_MAX_BYTES,
  listQcReports,
};
