import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { QC_PORTAL_CONTRACT, NATIVE_SAVE_AUTHORIZED } = require(join(root, "electron/eaushadhi-worker/qc-register-portal-contract.js"));
const { createQcPrepRunExecutor } = require(join(root, "electron/eaushadhi-worker/qc-prep-run-executor.js"));
const controlSrc = readFileSync(join(root, "public/shared/js/eaushadhi-review-control.js"), "utf8");
const swSrc = readFileSync(join(root, "public/sw.js"), "utf8");

const PREP = "d5b425c3-486f-465d-96eb-b1f9d3565e63";
const BASIS = "Study start date 01-10-2021 derived by the operator as the earliest batch manufacturing date among batches 3369, 4896, 2434, 3250, 3738, 4601, 5201 stated on the NUPAL certificate of analysis / QC test report (EAUSHADHI_P0262_KARPOORADI_THAILAM_QC_TEST_REPORT_V01.pdf). The report does not state a study start date.";
const PREFILL = "I acknowledge HARIDEV FORMULATIONS is an internal provisional portal laboratory selection; NUPAL is the report issuer; legal identity and portal eligibility are not verified.";
const TYPED = "Operator typed this acknowledgement and it must stay.";
const preflight = {
  blockers: [],
  readiness: { status: "READY_PROVISIONAL", readiness_tuple: "t".repeat(64) },
  fill_fields: {
    typeOfStudy: "Cross Sectional Approach (API Vol VIII Page No:226)",
    startDate: "2021-10-01",
    endDate: "2025-01-04",
    reportDate: "2025-01-04",
    batchNo: "3369,4896,2434,3250,3738,4601,5201",
    duration: "36",
    labName: "HARIDEV FORMULATIONS",
    qualityCntrl: "Out",
  },
  context: {
    product_id: 262,
    report_issuer: "New Udaya Pharmacy & Ayurvedic Laboratories (NUPAL)",
    laboratory_label: "HARIDEV FORMULATIONS",
    report_filename: "EAUSHADHI_P0262_KARPOORADI_THAILAM_QC_TEST_REPORT_V01.pdf",
    derived_facts: [{ fact: "study_start_date", acceptance_id: 29, basis_note: BASIS }],
  },
  runs: [{ run_id: "fc0cd11f-f844-4f2b-a225-070321849788", run_status: "SAVE_ARMED", save_outcome: null }],
};

let failed = 0;
function assert(condition, message) {
  if (!condition) {
    failed += 1;
    console.error(`FAIL ${message}`);
    return;
  }
  console.log(`OK ${message}`);
}

function extractFunction(src, name) {
  const start = src.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`missing ${name}`);
  let i = src.indexOf("{", start);
  let depth = 0;
  let mode = "code";
  const templateAt = [];
  for (; i < src.length; i += 1) {
    const ch = src[i];
    const next = src[i + 1];
    if (mode === "line") {
      if (ch === "\n") mode = "code";
      continue;
    }
    if (mode === "block") {
      if (ch === "*" && next === "/") {
        mode = "code";
        i += 1;
      }
      continue;
    }
    if (mode === "'" || mode === '"') {
      if (ch === "\\") { i += 1; continue; }
      if (ch === mode) mode = "code";
      continue;
    }
    if (mode === "`") {
      if (ch === "\\") { i += 1; continue; }
      if (ch === "`") mode = "code";
      else if (ch === "$" && next === "{") {
        templateAt.push(depth);
        mode = "code";
        depth += 1;
        i += 1;
      }
      continue;
    }
    if (ch === "/" && next === "/") { mode = "line"; i += 1; continue; }
    if (ch === "/" && next === "*") { mode = "block"; i += 1; continue; }
    if (ch === "'" || ch === '"' || ch === "`") { mode = ch; continue; }
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (templateAt.length && depth === templateAt[templateAt.length - 1]) {
        templateAt.pop();
        mode = "`";
      } else if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error(`unclosed ${name}`);
}


function noteField(html) {
  const start = html.indexOf('id="qcFillDerivedNote"');
  return html.slice(start, html.indexOf("</textarea>", start));
}






const networkAt = swSrc.indexOf("eaushadhi-review-");
const cacheFirstAt = swSrc.indexOf("// Static → cache-first");
const networkBranch = swSrc.slice(networkAt, cacheFirstAt);
const reviewPath = "/shared/js/eaushadhi-review-control.js";
assert(/const CACHE_NAME = "hub-cache-v397"/.test(swSrc), "service worker cache is v391 (current release; v390 pin updated for #208)");
assert(networkAt > 0 && networkAt < cacheFirstAt && networkBranch.includes('fetch(req, { cache: "no-store" })'), "the review renderer is in the network-first branch");
assert(/\/shared\/js\/eaushadhi-review-.*\.js$/.test(reviewPath) && /\/shared\/js\/eaushadhi-.*\.js$/.test(reviewPath), "the review-control path matches the network-first rules");
assert(!swSrc.slice(cacheFirstAt).includes("eaushadhi-review-control.js"), "the cache-first fallback does not name the review renderer");

const spies = { click: 0, saveData: 0, recordSave: 0 };
const guard = createQcPrepRunExecutor({
  live: {
    async pageIdentity() {
      return { origin: QC_PORTAL_CONTRACT.origin, route: QC_PORTAL_CONTRACT.route, saveControl: { id: "save_btn" } };
    },
    async evaluate() { spies.click += 1; },
    saveData() { spies.saveData += 1; },
  },
});
let guardError = null;
try {
  await guard.performGuardedNativeSave({
    productId: 262,
    accessToken: `qc-fill-token-${"c".repeat(20)}`,
    preparationId: PREP,
    callRpc: async (_token, name) => {
      if (String(name).includes("record_save")) spies.recordSave += 1;
      return {};
    },
  });
} catch (error) {
  guardError = error;
}
assert(guardError?.code === "NATIVE_SAVE_DISABLED" && spies.click === 0 && spies.saveData === 0 && spies.recordSave === 0 && NATIVE_SAVE_AUTHORIZED === false, "guarded Save still cannot click");

if (failed) {
  console.error(`D7.2.2 smoke failed ${failed}`);
  process.exit(1);
}
console.log("D7.2.2 smoke passed");
