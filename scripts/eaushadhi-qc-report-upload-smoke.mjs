import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// The desktop app no longer COLLECTS a report: the stability report is collected once, in the Documents tab, through the canonical lifecycle
// (public/shared/js/eaushadhi-documents.js). What remains of the desktop module is the READ of the report list that automation uses.
const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const upload = require(join(root, "electron/eaushadhi-worker/qc-report-upload.js"));
const { ERROR_KINDS } = require(join(root, "electron/eaushadhi-worker/errors.js"));
const { QC_REPORT_LIST_RPC, listQcReports } = upload;

const TOKEN = `report-token-${"b".repeat(24)}`;
const PREP_ID = "d5b425c3-486f-465d-96eb-b1f9d3565e63";
let failed = 0;
function assert(cond, msg) { if (!cond) { failed += 1; console.error("FAIL", msg); } else console.log("OK", msg); }
const read = (relative) => readFileSync(join(root, relative), "utf8");

async function expectFailure(run, kind) {
  try { await run(); } catch (error) {
    assert(error?.kind === kind, `failure kind ${kind} (${error?.kind})`);
    assert(!String(error?.message || "").includes(TOKEN), "failure message does not include the token");
    return;
  }
  assert(false, `expected failure ${kind}`);
}

// --- the one thing left: reading the report list (retrieval for automation)
for (const productId of [261, "261"]) {
  const calls = [];
  await expectFailure(() => listQcReports({ productId, accessToken: TOKEN, callRpc: async (...a) => { calls.push(a); return []; } }), ERROR_KINDS.PRODUCT_NOT_ALLOWED);
  assert(calls.length === 0, "a wrong product makes no report RPC call");
}
await expectFailure(() => listQcReports({ productId: 262, accessToken: "short", callRpc: async () => [] }), ERROR_KINDS.AUTHORIZATION);
{
  const row = { reservation_id: "11111111-1111-4111-8111-111111111111", preparation_id: PREP_ID, version_no: 1, status: "REGISTERED", integrity_status: "VERIFIED_BYTES",
    expected_file_name: "EAUSHADHI_P0262_KARPOORADI_THAILAM_QC_TEST_REPORT_V01.pdf", expected_storage_path: `qc-test-report/262/${PREP_ID}/EAUSHADHI_P0262_KARPOORADI_THAILAM_QC_TEST_REPORT_V01.pdf`,
    bucket: "eaushadhi-evidence", extension: "pdf" };
  const seen = [];
  const out = await listQcReports({ productId: 262, accessToken: TOKEN, callRpc: async (token, name, args) => { seen.push({ name, args }); return [row]; } }).then((r) => r, (e) => ({ error: e }));
  assert(seen.length === 1 && seen[0].name === QC_REPORT_LIST_RPC && seen[0].args.p_product_id === 262, "the list is one read of the server's report list");
  assert(!out.error ? out.ok === true && out.mutated === false : /./.test(String(out.error?.message || "")), "the list never mutates");
}

// --- the retired collection route is gone from every layer
for (const name of ["reserveQcReport", "registerQcReport", "verifyQcReportBytes"]) {
  assert(upload[name] === undefined, `the desktop module no longer exports ${name}`);
  for (const f of ["electron/eaushadhi-worker/ipc.js", "preload.js", "public/shared/js/eaushadhi-review-worker-client.js", "public/shared/js/eaushadhi-review-control.js"]) {
    assert(!read(f).includes(name), `${f} does not mention ${name}`);
  }
}
for (const channel of ["qc-report-reserve", "qc-report-register", "qc-report-verify-bytes"]) {
  assert(!read("electron/eaushadhi-worker/ipc.js").includes(channel) && !read("preload.js").includes(channel), `no IPC channel ${channel}`);
}
assert(!read("public/shared/js/eaushadhi-review-api.js").includes("uploadQcReportObject"), "no second report upload path in the review API");
const control = read("public/shared/js/eaushadhi-review-control.js");
for (const gone of ["qcTestReportCardHtml", "btnQcReportUpload", "fldQcReportFile", "btnQcReportReserveNew", "btnQcReportCopyName", "executeQcReportUpload", "submitQcReportUpload"]) {
  assert(!control.includes(gone), `the duplicate QC Test Report mechanism is gone (${gone})`);
}
const docsUi = read("public/shared/js/eaushadhi-documents-ui.js");
assert(control.includes("createStabilityReportUi") && docsUi.includes("api.uploadStabilityReport") && !/uploadStabilityReport/.test(read("public/shared/js/eaushadhi-qc-register-ui.js")), "the Documents tab collects the report through the canonical lifecycle (one shared card module)");
assert(!/data-qcr="(choose|check)-report"|data-qcr-file/.test(read("public/shared/js/eaushadhi-qc-register-ui.js")), "the QC Register has no report upload or check control");

// --- unchanged safety properties
const edge = read("supabase/functions/eaushadhi-qc-report-verify/index.ts").replace(/\r\n/g, "\n");
assert(/record_byte_check_v1/.test(edge), "the edge function records the byte check through the one recorder");
assert(!/SERVICE_ROLE_KEY[^\n]*console\.(log|error)/.test(edge), "the edge function never logs the service key");
for (const f of ["electron/eaushadhi-worker/qc-report-upload.js", "electron/eaushadhi-worker/ipc.js", "preload.js", "public/shared/js/eaushadhi-review-control.js", "public/shared/js/eaushadhi-documents.js"]) {
  assert(!/service_role|SERVICE_ROLE/.test(read(f)), `${f} has no service role string`);
}

if (failed) { console.error(`\n${failed} qc report assertion(s) failed`); process.exit(1); }
console.log("\neaushadhi-qc-report-upload-smoke: all assertions passed");
