/**
 * Offline Karpooradi Product Details execution smokes.
 * No Edge. No live portal. No mutating lifecycle RPC network calls.
 */
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const referenceMigration = readFileSync(
  join(root, "supabase/migrations/20260923115648_eaushadhi_reference_mapping_composition_bootstrap.sql"),
  "utf8",
);

const {
  FIRST_CONTROLLED_PRODUCT_ID,
  EXPECTED_PORTAL_PRODUCT_NAME,
  assessProductDetailsPreflight,
  assessProductDetailsResumePreflight,
  assessExactOneIdentityRecoveryPreflight,
  executeProductDetails,
  executeProductDetailsResume,
  planResumeAction,
  assertPageGuards,
} = require(join(root, "electron/eaushadhi-worker/product-details-executor.js"));
const {
  EXPECTED_APPROVED_COPY_NAME,
  PORTAL_SHELFMONTH_ROUTE_VALUES,
  assessRequiredFieldGate,
  buildFillPlan,
  indicationValues,
  resolvePermissionPurposeByExactLabel,
  rejectKuzhambuSubtype,
} = require(join(root, "electron/eaushadhi-worker/product-details-field-map.js"));
const {
  createInPageFillScript,
  CONTROL_READY_TIMEOUT_MS,
  CONTROL_READY_POLL_MS,
} = require(join(root, "electron/eaushadhi-worker/portal-dom-fill.js"));
const {
  evaluateDuplicateGuard,
  DUPLICATE_OUTCOME,
  MAX_LIST_ROWS,
  normalizeLoadProductDataforLegacyResponse,
  buildLoadProductDataforLegacyListParams,
  buildLoadProductDataforLegacyListUrl,
  buildLoadProductDataforLegacyListBody,
  isPortalListBusinessFailure,
} = require(join(root, "electron/eaushadhi-worker/portal-duplicate-guard.js"));
const {
  createInPageDuplicateSearchProbe,
  sanitizeRecoveryCompareMismatches,
} = require(join(root, "electron/eaushadhi-worker/product-details-trusted.js"));
const {
  resolveApprovedProductCopyFile,
  filenameMatchesGoverned,
  approvedCopyCacheRoot,
} = require(join(root, "electron/eaushadhi-worker/approved-copy-resolve.js"));
const {
  compareProductDetailsReread,
  toMarkPortalVerifiedReport,
  OVERALL_COMPARE,
} = require(join(root, "electron/eaushadhi-worker/compare.js"));
const { classifySaveOutcome, SAVE_OUTCOME, createSaveMutex, parseSaveProductDataBusiness, createInPageSaveOnceScript } = require(
  join(root, "electron/eaushadhi-worker/portal-save-observe.js"),
);
const {
  PRODUCT_DETAILS_LIVE_ARM,
  isProductDetailsLiveArmedFor,
} = require(join(root, "electron/eaushadhi-worker/product-details-live-arm.js"));
const {
  buildProductDetailsLiveAdapters,
  createInPageRereadScript,
  prepareApprovedCopyFilePayload,
  APPROVED_COPY_MIME_TYPE,
  RUN_BEGIN_RPC,
  MARK_ENTERED_RPC,
  MARK_PORTAL_VERIFIED_RPC,
} = require(join(root, "electron/eaushadhi-worker/product-details-live-adapters.js"));
const { CHANNELS } = require(join(root, "electron/eaushadhi-worker/ipc.js"));


let failed = 0;
function assert(cond, msg) {
  if (!cond) {
    failed += 1;
    console.error("FAIL", msg);
  } else {
    console.log("OK", msg);
  }
}

assert(
  /return v_payload \|\| jsonb_build_object\('content_hash', v_hash\)/.test(referenceMigration),
  "reference migration preserves flat worker_content_get payload plus content_hash",
);
assert(
  !/return jsonb_build_object\('payload',\s*v_payload/.test(referenceMigration),
  "reference migration does not wrap worker_content_get under payload",
);

const GOVERNANCE_OVERRIDES = Object.freeze({
  remarks: "smoke-governed-remarks",
  shelfmonth: "RegularAsPerClause",
});

function baseContent(extra = {}) {
  const base = {
    content_hash: "hash-karpooradi-smoke-1",
    entry_status: "NOT_STARTED",
    versions: { workflow_row_version: 7 },
    product: {
      portal_product_name: "Karpooradi Thailam",
      canonical_product_name: "Karpooradi Thailam",
    },
    classification: {
      product_type: { portal_option_value: "1", label: "Ayurveda" },
      product_category: { portal_option_value: "10", label: "Thailam" },
      product_subtype: { portal_option_value: "31", label: "-" },
    },
    details: {
      permission_purpose_label: "Regular",
      composition_title: "For 10 mL",
      diseases_conditions: "Sandhirujah, Śōpham",
      combined_restricted_declaration: "NO",
      portal_remarks: null,
      portal_shelfmonth_route: null,
    },
    actions: [{ portal_option_value: "99", label: "Musculoskeletal System (Bones &Joints)" }],
    evidence: {
      approved_product_copy_present: true,
      original_file_name: EXPECTED_APPROVED_COPY_NAME,
    },
  };
  return {
    ...base,
    ...extra,
    product: { ...base.product, ...(extra.product || {}) },
    classification: { ...base.classification, ...(extra.classification || {}) },
    details: { ...base.details, ...(extra.details || {}) },
    evidence: { ...base.evidence, ...(extra.evidence || {}) },
    actions: extra.actions || base.actions,
  };
}

function blankListEvidence(extra = {}) {
  return {
    source: "LoadProductDataforLegacy",
    mechanism: "datatable_list_post",
    transportSearch: "",
    transportSearchBlank: true,
    targetName: "Karpooradi Thailam",
    localExactEvaluation: true,
    totalCount: 0,
    rows: [],
    coverageComplete: true,
    pageFetches: 1,
    usedGlobalWindowFn: false,
    ...extra,
  };
}

const noneDuplicate = blankListEvidence();

const readyPage = {
  workerState: "READY",
  origin: "https://www.e-aushadhi.gov.in",
  path: "/admin/addproductforlegacy",
  actiontype: "add",
  hiddenId: "",
  staleEditState: false,
  saveDataAvailable: true,
};

assert(FIRST_CONTROLLED_PRODUCT_ID === 262, "product lock is 262");
assert(EXPECTED_PORTAL_PRODUCT_NAME === "Karpooradi Thailam", "portal name lock");
assert(
  EXPECTED_APPROVED_COPY_NAME ===
    "EAUSHADHI_P0262_KARPOORADI_THAILAM_APPROVED_PRODUCT_COPY_V01.pdf",
  "approved PDF name lock",
);

const kuzhambu = rejectKuzhambuSubtype({
  classification: { product_subtype: { portal_option_value: "X", label: "Kuzhambu" } },
});
assert(kuzhambu.ok === false, "Kuzhambu subtype is rejected");

const gateBlocked = assessRequiredFieldGate(baseContent());
assert(gateBlocked.ok === false, "1A: missing portal remarks/shelfmonth blocks gate");
assert(
  gateBlocked.code === "FIELD_GOVERNANCE_INCOMPLETE",
  "1A code is FIELD_GOVERNANCE_INCOMPLETE",
);
assert(
  (gateBlocked.blockers || []).some((b) => b.key === "remarks"),
  "1. null remarks blocks",
);
assert(
  (gateBlocked.blockers || []).some((b) => b.key === "shelfmonth"),
  "3. null shelfmonth blocks",
);
assert(
  !(gateBlocked.blockers || []).some((b) => b.key === "month"),
  "7. month does not block ADD",
);
assert(
  !(gateBlocked.blockers || []).some((b) => b.key === "countryApplicable"),
  "9. countryApplicable does not block Regular",
);
assert(
  !(gateBlocked.blockers || []).some((b) => b.key === "countryId"),
  "9. countryId does not block Regular",
);

const blankRemarks = assessRequiredFieldGate(
  baseContent({ details: { portal_remarks: "   ", portal_shelfmonth_route: "RegularAsPerClause" } }),
);
assert(blankRemarks.ok === false, "2. blank remarks blocks");
assert((blankRemarks.blockers || []).some((b) => b.key === "remarks"), "blank remarks blocker key");

const invalidShelf = assessRequiredFieldGate(
  baseContent({
    details: { portal_remarks: "ok", portal_shelfmonth_route: "NotARealRoute" },
  }),
);
assert(invalidShelf.ok === false, "4. invalid shelfmonth blocks");
assert((invalidShelf.blockers || []).some((b) => b.key === "shelfmonth"), "invalid shelfmonth blocker key");

const regularClause = assessRequiredFieldGate(
  baseContent({
    details: { portal_remarks: "Portal remarks", portal_shelfmonth_route: "RegularAsPerClause" },
  }),
);
assert(regularClause.ok === true, "5. RegularAsPerClause passes field governance");

const applyAccess = assessRequiredFieldGate(
  baseContent({
    details: {
      portal_remarks: "Portal remarks",
      portal_shelfmonth_route: "Applyforaccessofshelflife",
    },
  }),
);
assert(applyAccess.ok === true, "6. Applyforaccessofshelflife passes field governance");

const monthPlan = buildFillPlan(
  baseContent({ details: { portal_remarks: "x", portal_shelfmonth_route: "RegularAsPerClause" } }),
);
const monthField = (monthPlan.fields || []).find((f) => f.key === "month");
assert(monthField?.fill === false && monthField?.skipped === true, "8. month is not DOM-filled");

const exportOnlyBlocked = assessRequiredFieldGate(
  baseContent({
    details: {
      permission_purpose_label: "Export Only",
      portal_remarks: "Portal remarks",
      portal_shelfmonth_route: "RegularAsPerClause",
    },
  }),
);
assert(exportOnlyBlocked.ok === false, "11. Export Only remains fail-closed for country fields");
assert(
  (exportOnlyBlocked.blockers || []).some((b) => b.key === "countryApplicable"),
  "Export Only blocks countryApplicable",
);

const regularPlan = buildFillPlan(
  baseContent({ details: { portal_remarks: "Exact remarks", portal_shelfmonth_route: "RegularAsPerClause" } }),
);
const countryField = (regularPlan.fields || []).find((f) => f.key === "countryApplicable");
assert(countryField?.fill === false && countryField?.skipped === true, "10. country fields are not DOM-filled for Regular");
assert(
  (regularPlan.fields || []).find((f) => f.key === "remarks")?.expected === "Exact remarks",
  "12. remarks fills exactly from portal_remarks",
);
assert(
  (regularPlan.fields || []).find((f) => f.key === "shelfmonth")?.expected === "RegularAsPerClause",
  "12. shelfmonth uses exact enum token",
);
assert(
  PORTAL_SHELFMONTH_ROUTE_VALUES.includes("RegularAsPerClause") &&
    PORTAL_SHELFMONTH_ROUTE_VALUES.includes("Applyforaccessofshelflife"),
  "shelfmonth enum lock",
);
assert(createInPageFillScript().includes('input[name="shelfmonth"]'), "13. shelfmonth checks exact radio");

const gatePass = assessRequiredFieldGate(baseContent(), {
  fieldGovernanceOverrides: GOVERNANCE_OVERRIDES,
});
assert(gatePass.ok === true, "harness overrides can pass field gate offline only");

const permZero = resolvePermissionPurposeByExactLabel("For Sale", [
  { label: "For Export", value: "1" },
]);
assert(permZero.code === "PERMISSION_LABEL_ZERO_MATCH", "2B zero match fails");
const permMulti = resolvePermissionPurposeByExactLabel("For Sale", [
  { label: "For Sale", value: "1" },
  { label: "For Sale", value: "2" },
]);
assert(permMulti.code === "PERMISSION_LABEL_MULTIPLE_MATCH", "2B multi match fails");
const permOk = resolvePermissionPurposeByExactLabel("For Sale", [
  { label: "For Sale", value: "7" },
]);
assert(permOk.ok === true && permOk.resolvedPortalValue === "7", "2B exact unique label resolves");

assert(MAX_LIST_ROWS === 500, "MAX_LIST_ROWS is 500");

assert(
  evaluateDuplicateGuard(
    blankListEvidence({
      totalCount: 5,
      rows: [{ name: "Other" }],
      coverageComplete: false,
    }),
  ).outcome === DUPLICATE_OUTCOME.COVERAGE_UNPROVEN,
  "visible-page incompleteness vs TotalCount is COVERAGE_UNPROVEN",
);
assert(
  evaluateDuplicateGuard({
    transportSearchBlank: true,
    targetName: "Karpooradi Thailam",
    localExactEvaluation: true,
    totalCount: 0,
    rows: [],
    coverageComplete: true,
  }).outcome === DUPLICATE_OUTCOME.SEARCH_INCOMPLETE,
  "missing LoadProductDataforLegacy source is SEARCH_INCOMPLETE",
);
assert(
  evaluateDuplicateGuard(
    blankListEvidence({
      totalCount: 1,
      rows: [
        {
          name: "Karpooradi Thailam",
          id: "9001",
          edit: '<input type="hidden" id="hid1" value="9001" />',
        },
      ],
      coverageComplete: true,
    }),
  ).outcome === DUPLICATE_OUTCOME.EXACT_ONE,
  "exact one duplicate refuses create",
);
assert(
  evaluateDuplicateGuard(noneDuplicate).outcome === DUPLICATE_OUTCOME.NONE,
  "coverage-proven empty catalog is NONE",
);
assert(
  evaluateDuplicateGuard(
    blankListEvidence({
      totalCount: 3,
      rows: [
        { name: "Other A", id: 1 },
        { name: "Other B", id: 2 },
        { name: "Other C", id: 3 },
      ],
    }),
  ).outcome === DUPLICATE_OUTCOME.NONE,
  "nonzero catalog with zero exact Karpooradi is NONE",
);
assert(
  evaluateDuplicateGuard(
    blankListEvidence({
      totalCount: 2,
      rows: [
        { name: "Karpooradi Thailam", id: 1 },
        { name: "Karpooradi Thailam", id: 2 },
      ],
    }),
  ).outcome === DUPLICATE_OUTCOME.AMBIGUOUS,
  "two exact Karpooradi matches are AMBIGUOUS",
);
assert(
  evaluateDuplicateGuard(
    blankListEvidence({
      totalCount: 2,
      rows: [
        { name: "Karpooradi Thailam Extra", id: 1 },
        { name: "X Karpooradi Thailam", id: 2 },
      ],
    }),
  ).outcome === DUPLICATE_OUTCOME.NONE,
  "substring / near-match names are not exact duplicates",
);
assert(
  isPortalListBusinessFailure({ status: 0 }) === true &&
    isPortalListBusinessFailure({ status: "0" }) === true &&
    isPortalListBusinessFailure({ status: false }) === true &&
    isPortalListBusinessFailure({ status: "false" }) === true &&
    isPortalListBusinessFailure({ status: "1" }) === false,
  "portal business-failure helper covers 0/false variants",
);

{
  const freshAdd = assertPageGuards({
    workerState: "READY",
    origin: "https://www.e-aushadhi.gov.in",
    path: "/admin/addproductforlegacy",
    actiontype: "add",
    hiddenId: "preset-nonempty",
    staleEditState: false,
    saveDataAvailable: true,
  });
  assert(freshAdd.ok === true, "fresh Add with nonempty hiddenId passes page guards");
  assert(freshAdd.code !== "STALE_PRODUCT_ID", "fresh Add does not raise STALE_PRODUCT_ID");
}

{
  const editPage = assertPageGuards({
    workerState: "READY",
    origin: "https://www.e-aushadhi.gov.in",
    path: "/admin/addproductforlegacy",
    actiontype: "Edit",
    hiddenId: "9001",
    staleEditState: false,
    saveDataAvailable: true,
  });
  assert(editPage.ok === false && editPage.code === "NOT_ADD_MODE", "genuine Edit => NOT_ADD_MODE");
}

{
  const staleEdit = assertPageGuards({
    workerState: "READY",
    origin: "https://www.e-aushadhi.gov.in",
    path: "/admin/addproductforlegacy",
    actiontype: "add",
    hiddenId: "9001",
    staleEditState: true,
    saveDataAvailable: true,
  });
  assert(
    staleEdit.ok === false && staleEdit.code === "STALE_EDIT_STATE",
    "staleEditState true => STALE_EDIT_STATE",
  );
}

const listParams = buildLoadProductDataforLegacyListParams({
  length: 10,
  licenseid: "L1",
});
assert(listParams.search === "", "list params default transport search is blank");
assert(listParams.pageno === 0, "list params default pageno is 0");
assert(listParams.length === 10, "list params default length is 10");
assert(listParams.order === "1,null", "list params default order is 1,null");
const listUrl = buildLoadProductDataforLegacyListUrl("../admin/LoadProductDataforLegacy", listParams);
assert(listUrl.includes("LoadProductDataforLegacy?"), "list URL uses query string");
assert(/[?&]pageno=0(?:&|$)/.test(listUrl), "list URL encodes pageno=0");
assert(/[?&]length=10(?:&|$)/.test(listUrl), "list URL encodes length");
assert(/[?&]search=(?:&|$)/.test(listUrl) || listUrl.includes("search="), "list URL encodes blank search");
assert(!listUrl.includes("Karpooradi"), "list URL does not put governed target into search");
assert(
  /[?&]order=1%2Cnull(?:&|$)/.test(listUrl) || /[?&]order=1,null(?:&|$)/.test(listUrl),
  "list URL encodes order=1,null",
);
assert(/[?&]licenseid=L1(?:&|$)/.test(listUrl), "list URL encodes licenseid");
assert(
  buildLoadProductDataforLegacyListBody("Karpooradi Thailam", { length: 10 }).search === "",
  "legacy first-arg searchTerm is ignored for transport; search stays blank",
);
assert(
  buildLoadProductDataforLegacyListBody({}).pageno === 0 &&
    buildLoadProductDataforLegacyListBody({}).order === "1,null",
  "deprecated listBody helper inherits native pageno/order defaults",
);

const normalizedList = normalizeLoadProductDataforLegacyResponse(
  { TotalCount: 0, aaData: [] },
  "Karpooradi Thailam",
);
assert(normalizedList.mechanism === "datatable_list_post", "normalize marks datatable list mechanism");
assert(normalizedList.transportSearchBlank === true, "normalize asserts blank transport");
assert(normalizedList.targetName === "Karpooradi Thailam", "normalize keeps local targetName");
assert(normalizedList.localExactEvaluation === true, "normalize asserts local exact evaluation");
assert(normalizedList.coverageComplete === true, "empty TotalCount=0 coverage is complete");
assert(
  evaluateDuplicateGuard(normalizedList).outcome === DUPLICATE_OUTCOME.NONE,
  "{ TotalCount, aaData } complete zero result => NONE",
);

{
  const liveShape = normalizeLoadProductDataforLegacyResponse(
    {
      TotalCount: 0,
      data: [],
      message: "Data Load Successfully",
      status: "1",
    },
    "Karpooradi Thailam",
  );
  assert(Array.isArray(liveShape.rows) && liveShape.rows.length === 0, "live-success shape maps data[] rows");
  assert(liveShape.totalCount === 0, "live-success shape maps TotalCount");
  assert(
    evaluateDuplicateGuard(liveShape).outcome === DUPLICATE_OUTCOME.NONE,
    "proven live-success TotalCount/data/status=1 => NONE",
  );
}

{
  const portalFail = normalizeLoadProductDataforLegacyResponse(
    {
      status: "0",
      message: "Something went wrong",
    },
    "Karpooradi Thailam",
  );
  const portalFailOutcome = evaluateDuplicateGuard(portalFail);
  assert(
    portalFailOutcome.outcome === DUPLICATE_OUTCOME.SEARCH_INCOMPLETE ||
      portalFailOutcome.outcome === DUPLICATE_OUTCOME.COVERAGE_UNPROVEN,
    "portal status=0 response => fail-closed",
  );
  assert(portalFailOutcome.outcome !== DUPLICATE_OUTCOME.NONE, "portal status=0 response never NONE");
}
assert(
  evaluateDuplicateGuard(
    normalizeLoadProductDataforLegacyResponse({ status: 0, message: "fail" }, "Karpooradi Thailam"),
  ).outcome !== DUPLICATE_OUTCOME.NONE,
  "portal status numeric 0 => never NONE",
);
assert(
  evaluateDuplicateGuard(
    normalizeLoadProductDataforLegacyResponse({ status: false }, "Karpooradi Thailam"),
  ).outcome !== DUPLICATE_OUTCOME.NONE,
  "portal status false => never NONE",
);

const probeSrc = createInPageDuplicateSearchProbe.toString();
assert(!/LoadProductDataforLegacy\s*\(/.test(probeSrc), "probe source never invokes LoadProductDataforLegacy(");
assert(probeSrc.includes("../admin/LoadProductDataforLegacy"), "probe posts proven admin list endpoint");
assert(probeSrc.includes("datatable_list_post"), "probe labels datatable list mechanism");
assert(probeSrc.includes('getElementById("licenseid")'), "probe reads DOM #licenseid");
assert(
  !/licenseid\s*=\s*window\.licenseId/.test(probeSrc),
  "probe does not prefer window.licenseId as license authority",
);
assert(probeSrc.includes('contentType: "application/json"'), "probe sets application/json contentType");
assert(!probeSrc.includes("application/x-www-form-urlencoded"), "probe does not use form-urlencoded body");
assert(probeSrc.includes("pageno: 0"), "probe baseParams use pageno 0");
assert(probeSrc.includes('order: "1,null"'), "probe baseParams use order 1,null");
assert(probeSrc.includes('search: ""'), "probe uses blank transport search");
assert(!/\bpageno:\s*[1-9]/.test(probeSrc), "probe has no pageno>0 production logic");
assert(probeSrc.includes("maxListRows = 500") || probeSrc.includes("500"), "probe encodes MAX_LIST_ROWS=500");
assert(probeSrc.includes("transportSearchBlank"), "probe asserts transportSearchBlank");
assert(probeSrc.includes("localExactEvaluation"), "probe asserts localExactEvaluation");
assert(probeSrc.includes("targetName"), "probe carries local targetName");
{
  const posts = [];
  const fakeDoc = {
    getElementById(id) {
      if (id === "licenseid") return { value: "DOM-LIC-7" };
      return null;
    },
  };
  const prevJq = globalThis.jQuery;
  const prevLic = globalThis.licenseId;
  const prevFn = globalThis.LoadProductDataforLegacy;
  const prevDoc = globalThis.document;
  const prevWindow = globalThis.window;
  globalThis.document = fakeDoc;
  globalThis.licenseId = "WINDOW-LIC-SHOULD-NOT-WIN";
  globalThis.LoadProductDataforLegacy = () => {
    throw new Error("global LoadProductDataforLegacy must not be called");
  };
  globalThis.window = globalThis;
  globalThis.jQuery = {
    ajax({ url, type, data, contentType, dataType, success }) {
      posts.push({ url, type, data, contentType, dataType });
      const parsed = new URL(String(url), "https://www.e-aushadhi.gov.in/admin/addproductforlegacy");
      assert(parsed.searchParams.get("search") === "", "mock list transport search is blank");
      const length = Number(parsed.searchParams.get("length") || 10);
      const all = [
        { name: "Other Product", id: 1 },
        { name: "Karpooradi Thailam", id: 2 },
      ];
      success({
        TotalCount: all.length,
        aaData: all.slice(0, length),
        status: "1",
      });
    },
  };
  let probeResult;
  try {
    probeResult = await createInPageDuplicateSearchProbe()("Karpooradi Thailam");
  } finally {
    globalThis.jQuery = prevJq;
    globalThis.licenseId = prevLic;
    globalThis.LoadProductDataforLegacy = prevFn;
    globalThis.document = prevDoc;
    globalThis.window = prevWindow;
  }
  assert(posts.length >= 1, "DataTable list POST was issued without global LoadProductDataforLegacy call");
  assert(posts.every((p) => p.type === "POST"), "duplicate list requests are POST");
  assert(
    posts.every((p) => String(p.url).includes("LoadProductDataforLegacy?")),
    "jQuery path uses query URL",
  );
  assert(
    posts.every((p) => /[?&]pageno=0(?:&|$)/.test(String(p.url))),
    "duplicate-search URL includes encoded pageno=0",
  );
  assert(
    posts.every((p) => /[?&]length=/.test(String(p.url))),
    "duplicate-search URL includes encoded length",
  );
  assert(
    posts.every((p) => {
      const u = new URL(String(p.url), "https://www.e-aushadhi.gov.in/admin/x");
      return u.searchParams.get("search") === "";
    }),
    "transport search query is blank",
  );
  assert(
    posts.every((p) => !String(p.url).includes("Karpooradi")),
    "governed target name is not in transport search URL",
  );
  assert(
    posts.every(
      (p) =>
        /[?&]order=1%2Cnull(?:&|$)/.test(String(p.url)) ||
        /[?&]order=1,null(?:&|$)/.test(String(p.url)),
    ),
    "duplicate-search URL includes encoded order=1,null",
  );
  assert(
    posts.every((p) => String(p.url).includes("licenseid=DOM-LIC-7")),
    "license source is DOM #licenseid value",
  );
  assert(
    posts.every((p) => !String(p.url).includes("WINDOW-LIC")),
    "window.licenseId is not used as license authority",
  );
  assert(
    posts.every((p) => p.data === undefined || p.data === null),
    "POST request contains no business fields in body",
  );
  assert(
    posts.every((p) => p.contentType === "application/json"),
    "jQuery contentType is application/json",
  );
  assert(probeResult.usedGlobalWindowFn === false, "probe reports global window fn unused");
  assert(probeResult.mechanism === "datatable_list_post", "probe result uses datatable mechanism");
  assert(probeResult.transportSearchBlank === true, "probe asserts blank transport");
  assert(probeResult.targetName === "Karpooradi Thailam", "probe keeps local targetName");
  assert(probeResult.localExactEvaluation === true, "probe asserts local exact evaluation");
  assert(probeResult.coverageComplete === true, "one-page full coverage completes");
  const guarded = evaluateDuplicateGuard(probeResult);
  assert(guarded.outcome === DUPLICATE_OUTCOME.EXACT_ONE, "exact single match => EXACT_ONE");
  assert(guarded.totalCount === 2, "TotalCount is catalog size, not exact-match count");
}

{
  const posts = [];
  const fakeDoc = {
    getElementById(id) {
      if (id === "licenseid") return { value: "DOM-COV-3" };
      return null;
    },
  };
  const prevJq = globalThis.jQuery;
  const prevDoc = globalThis.document;
  const prevWindow = globalThis.window;
  const prevFn = globalThis.LoadProductDataforLegacy;
  globalThis.document = fakeDoc;
  globalThis.window = globalThis;
  globalThis.LoadProductDataforLegacy = () => {
    throw new Error("global LoadProductDataforLegacy must not be called");
  };
  globalThis.jQuery = {
    ajax({ url, type, data, contentType, success }) {
      posts.push({ url, type, data, contentType });
      const parsed = new URL(String(url), "https://www.e-aushadhi.gov.in/admin/addproductforlegacy");
      const length = Number(parsed.searchParams.get("length") || 10);
      const all = [
        { name: "Karpooradi Thailam", id: 2 },
        { name: "Other Oil", id: 3 },
      ];
      if (posts.length === 1) {
        success({
          TotalCount: all.length,
          data: all.slice(0, 1),
          message: "Data Load Successfully",
          status: "1",
        });
        return;
      }
      success({
        TotalCount: all.length,
        data: all.slice(0, length),
        message: "Data Load Successfully",
        status: "1",
      });
    },
  };
  let coverageProbe;
  try {
    coverageProbe = await createInPageDuplicateSearchProbe()("Karpooradi Thailam");
  } finally {
    globalThis.jQuery = prevJq;
    globalThis.document = prevDoc;
    globalThis.window = prevWindow;
    globalThis.LoadProductDataforLegacy = prevFn;
  }
  assert(posts.length === 2, "incomplete first page triggers exactly one full refetch");
  const first = new URL(String(posts[0].url), "https://www.e-aushadhi.gov.in/admin/addproductforlegacy");
  const second = new URL(String(posts[1].url), "https://www.e-aushadhi.gov.in/admin/addproductforlegacy");
  assert(first.searchParams.get("pageno") === "0", "coverage first request pageno=0");
  assert(second.searchParams.get("pageno") === "0", "coverage refetch pageno remains 0");
  assert(first.searchParams.get("order") === "1,null", "coverage first request order=1,null");
  assert(second.searchParams.get("order") === "1,null", "coverage refetch order remains 1,null");
  assert(first.searchParams.get("search") === "", "coverage first search blank");
  assert(second.searchParams.get("search") === "", "coverage refetch search blank");
  assert(first.searchParams.get("licenseid") === "DOM-COV-3", "coverage first licenseid from DOM");
  assert(second.searchParams.get("licenseid") === "DOM-COV-3", "coverage refetch licenseid unchanged");
  assert(first.searchParams.get("length") === "10", "coverage first length=10");
  assert(second.searchParams.get("length") === "2", "coverage refetch length=TotalCount");
  assert(
    posts.every((p) => p.data === undefined || p.data === null),
    "coverage refetch posts have no business body",
  );
  assert(coverageProbe.coverageComplete === true, "coverage refetch completes when full page returned");
  assert(coverageProbe.pageFetches === 2, "coverage probe reports two page fetches");
  assert(
    evaluateDuplicateGuard(coverageProbe).outcome === DUPLICATE_OUTCOME.EXACT_ONE,
    "coverage-complete catalog with one exact Karpooradi => EXACT_ONE",
  );
}

{
  const posts = [];
  const prevJq = globalThis.jQuery;
  const prevDoc = globalThis.document;
  const prevWindow = globalThis.window;
  globalThis.document = {
    getElementById(id) {
      if (id === "licenseid") return { value: "DOM-BOUND" };
      return null;
    },
  };
  globalThis.window = globalThis;
  globalThis.jQuery = {
    ajax({ url, success }) {
      posts.push(url);
      success({
        TotalCount: MAX_LIST_ROWS + 1,
        data: [{ name: "Other", id: 1 }],
        status: "1",
      });
    },
  };
  let overBound;
  try {
    overBound = await createInPageDuplicateSearchProbe()("Karpooradi Thailam");
  } finally {
    globalThis.jQuery = prevJq;
    globalThis.document = prevDoc;
    globalThis.window = prevWindow;
  }
  assert(posts.length === 1, "TotalCount over MAX_LIST_ROWS does not refetch");
  assert(overBound.coverageComplete === false, "over-bound coverage is incomplete");
  assert(overBound.reason === "total_count_over_bound", "over-bound reason recorded");
  assert(
    evaluateDuplicateGuard(overBound).outcome !== DUPLICATE_OUTCOME.NONE,
    "over-bound partial catalog never NONE",
  );
}

{
  const posts = [];
  const prevJq = globalThis.jQuery;
  const prevDoc = globalThis.document;
  const prevWindow = globalThis.window;
  globalThis.document = {
    getElementById(id) {
      if (id === "licenseid") return { value: "DOM-CHANGED" };
      return null;
    },
  };
  globalThis.window = globalThis;
  globalThis.jQuery = {
    ajax({ url, success }) {
      posts.push(url);
      if (posts.length === 1) {
        success({
          TotalCount: 3,
          data: [{ name: "A", id: 1 }],
          status: "1",
        });
        return;
      }
      success({
        TotalCount: 4,
        data: [
          { name: "A", id: 1 },
          { name: "B", id: 2 },
          { name: "C", id: 3 },
          { name: "D", id: 4 },
        ],
        status: "1",
      });
    },
  };
  let changed;
  try {
    changed = await createInPageDuplicateSearchProbe()("Karpooradi Thailam");
  } finally {
    globalThis.jQuery = prevJq;
    globalThis.document = prevDoc;
    globalThis.window = prevWindow;
  }
  assert(posts.length === 2, "changed TotalCount still issues full refetch");
  assert(changed.coverageComplete === false, "changed TotalCount coverage incomplete");
  assert(changed.reason === "total_count_changed", "changed TotalCount reason recorded");
  assert(
    evaluateDuplicateGuard(changed).outcome !== DUPLICATE_OUTCOME.NONE,
    "changed TotalCount never NONE",
  );
}

{
  const posts = [];
  const prevJq = globalThis.jQuery;
  const prevDoc = globalThis.document;
  const prevWindow = globalThis.window;
  globalThis.document = {
    getElementById(id) {
      if (id === "licenseid") return { value: "DOM-INCOMPLETE" };
      return null;
    },
  };
  globalThis.window = globalThis;
  globalThis.jQuery = {
    ajax({ url, success }) {
      posts.push(url);
      if (posts.length === 1) {
        success({
          TotalCount: 3,
          data: [{ name: "A", id: 1 }],
          status: "1",
        });
        return;
      }
      success({
        TotalCount: 3,
        data: [{ name: "A", id: 1 }, { name: "B", id: 2 }],
        status: "1",
      });
    },
  };
  let incomplete;
  try {
    incomplete = await createInPageDuplicateSearchProbe()("Karpooradi Thailam");
  } finally {
    globalThis.jQuery = prevJq;
    globalThis.document = prevDoc;
    globalThis.window = prevWindow;
  }
  assert(incomplete.coverageComplete === false, "incomplete second rows coverage incomplete");
  assert(incomplete.reason === "full_refetch_incomplete", "incomplete second rows reason recorded");
  assert(
    evaluateDuplicateGuard(incomplete).outcome !== DUPLICATE_OUTCOME.NONE,
    "incomplete second rows never NONE",
  );
}

{
  const posts = [];
  const prevJq = globalThis.jQuery;
  const prevDoc = globalThis.document;
  const prevWindow = globalThis.window;
  globalThis.document = {
    getElementById(id) {
      if (id === "licenseid") return { value: "DOM-MISSING-ROWS" };
      return null;
    },
  };
  globalThis.window = globalThis;
  globalThis.jQuery = {
    ajax({ url, success }) {
      posts.push(url);
      if (posts.length === 1) {
        success({
          TotalCount: 2,
          data: [{ name: "A", id: 1 }],
          status: "1",
        });
        return;
      }
      success({
        TotalCount: 2,
        status: "1",
      });
    },
  };
  let missingRows;
  try {
    missingRows = await createInPageDuplicateSearchProbe()("Karpooradi Thailam");
  } finally {
    globalThis.jQuery = prevJq;
    globalThis.document = prevDoc;
    globalThis.window = prevWindow;
  }
  assert(missingRows.coverageComplete === false, "missing second rows coverage incomplete");
  assert(missingRows.reason === "rows_missing", "missing second rows reason recorded");
  assert(
    evaluateDuplicateGuard(missingRows).outcome !== DUPLICATE_OUTCOME.NONE,
    "missing second rows never NONE",
  );
}

{
  for (const status of [0, "0", false, "false"]) {
    const prevJq = globalThis.jQuery;
    const prevDoc = globalThis.document;
    const prevWindow = globalThis.window;
    globalThis.document = {
      getElementById(id) {
        if (id === "licenseid") return { value: "DOM-BIZ-FAIL" };
        return null;
      },
    };
    globalThis.window = globalThis;
    globalThis.jQuery = {
      ajax({ success }) {
        success({ status, message: "Something went wrong" });
      },
    };
    let bizFail;
    try {
      bizFail = await createInPageDuplicateSearchProbe()("Karpooradi Thailam");
    } finally {
      globalThis.jQuery = prevJq;
      globalThis.document = prevDoc;
      globalThis.window = prevWindow;
    }
    assert(bizFail.coverageComplete === false, `portal status=${String(status)} coverage incomplete`);
    assert(bizFail.reason === "portal_business_failure", `portal status=${String(status)} reason`);
    assert(
      evaluateDuplicateGuard(bizFail).outcome !== DUPLICATE_OUTCOME.NONE,
      `portal status=${String(status)} never NONE`,
    );
  }
}

{
  const fetches = [];
  const prevFetch = globalThis.fetch;
  const prevJq = globalThis.jQuery;
  const prevDoc = globalThis.document;
  const prevWindow = globalThis.window;
  const prevFn = globalThis.LoadProductDataforLegacy;
  const prevLoc = globalThis.location;
  globalThis.jQuery = undefined;
  globalThis.location = {
    href: "https://www.e-aushadhi.gov.in/admin/addproductforlegacy",
  };
  globalThis.document = {
    getElementById(id) {
      if (id === "licenseid") return { value: "DOM-FETCH-9" };
      return null;
    },
  };
  globalThis.window = globalThis;
  globalThis.LoadProductDataforLegacy = () => {
    throw new Error("global LoadProductDataforLegacy must not be called");
  };
  globalThis.fetch = async (url, opts = {}) => {
    fetches.push({ url: String(url), opts });
    return {
      ok: true,
      async json() {
        return { TotalCount: 0, aaData: [], status: "1" };
      },
    };
  };
  let fetchProbe;
  try {
    fetchProbe = await createInPageDuplicateSearchProbe()("Karpooradi Thailam");
  } finally {
    globalThis.fetch = prevFetch;
    globalThis.jQuery = prevJq;
    globalThis.document = prevDoc;
    globalThis.window = prevWindow;
    globalThis.LoadProductDataforLegacy = prevFn;
    globalThis.location = prevLoc;
  }
  assert(fetches.length >= 1, "fetch fallback issued list POST");
  assert(fetches.every((f) => f.opts.method === "POST"), "fetch fallback method is POST");
  assert(
    fetches.every((f) => f.url.includes("LoadProductDataforLegacy?")),
    "fetch fallback uses same query URL",
  );
  assert(
    fetches.every((f) => /[?&]pageno=0(?:&|$)/.test(f.url)),
    "fetch fallback uses pageno=0",
  );
  assert(
    fetches.every(
      (f) => /[?&]order=1%2Cnull(?:&|$)/.test(f.url) || /[?&]order=1,null(?:&|$)/.test(f.url),
    ),
    "fetch fallback uses order=1,null",
  );
  assert(
    fetches.every((f) => {
      const u = new URL(f.url, "https://www.e-aushadhi.gov.in/admin/x");
      return u.searchParams.get("search") === "";
    }),
    "fetch fallback transport search is blank",
  );
  assert(
    fetches.every((f) => f.url.includes("licenseid=DOM-FETCH-9")),
    "fetch fallback license comes from DOM #licenseid",
  );
  assert(
    fetches.every((f) => f.opts.body === undefined || f.opts.body === null || f.opts.body === ""),
    "fetch fallback has no form/business body",
  );
  assert(
    fetches.every(
      (f) =>
        f.opts.headers &&
        String(f.opts.headers["Content-Type"] || "").includes("application/json"),
    ),
    "fetch fallback uses application/json content type",
  );
  assert(
    fetches.every((f) => !String(f.opts.headers?.["Content-Type"] || "").includes("form-urlencoded")),
    "fetch fallback does not use form-urlencoded",
  );
  assert(fetchProbe.transportSearchBlank === true, "fetch fallback asserts blank transport");
  assert(fetchProbe.targetName === "Karpooradi Thailam", "fetch fallback keeps targetName");
  assert(
    evaluateDuplicateGuard(fetchProbe).outcome === DUPLICATE_OUTCOME.NONE,
    "fetch fallback zero complete result => NONE",
  );
}

{
  const failed = evaluateDuplicateGuard(
    blankListEvidence({
      coverageComplete: false,
      totalCount: null,
      rows: null,
      reason: "list_request_failed",
    }),
  );
  assert(
    failed.outcome === DUPLICATE_OUTCOME.SEARCH_INCOMPLETE ||
      failed.outcome === DUPLICATE_OUTCOME.COVERAGE_UNPROVEN,
    "request failure => fail-closed",
  );
  assert(failed.outcome !== DUPLICATE_OUTCOME.NONE, "request failure is not NONE");
}

{
  const malformed = evaluateDuplicateGuard(
    blankListEvidence({
      coverageComplete: false,
      totalCount: null,
      rows: null,
      reason: "malformed_response",
    }),
  );
  assert(
    malformed.outcome === DUPLICATE_OUTCOME.SEARCH_INCOMPLETE ||
      malformed.outcome === DUPLICATE_OUTCOME.COVERAGE_UNPROVEN,
    "malformed response => fail-closed, never NONE",
  );
  assert(malformed.outcome !== DUPLICATE_OUTCOME.NONE, "malformed response is not NONE");
}

assert(
  evaluateDuplicateGuard(
    blankListEvidence({
      totalCount: 2,
      rows: [{ name: "Karpooradi Thailam" }],
      coverageComplete: false,
    }),
  ).outcome === DUPLICATE_OUTCOME.COVERAGE_UNPROVEN,
  "incomplete page vs total => COVERAGE_UNPROVEN",
);
assert(
  evaluateDuplicateGuard(
    blankListEvidence({
      totalCount: 0,
      rows: [{ name: "X" }],
      coverageComplete: true,
    }),
  ).outcome === DUPLICATE_OUTCOME.COVERAGE_UNPROVEN,
  "TotalCount=0 with nonempty rows => blocked",
);
assert(
  evaluateDuplicateGuard(
    blankListEvidence({
      totalCount: 1,
      rows: [{ name: "A" }, { name: "B" }],
      coverageComplete: true,
    }),
  ).outcome === DUPLICATE_OUTCOME.COVERAGE_UNPROVEN,
  "rows > TotalCount => blocked",
);

assert(filenameMatchesGoverned(EXPECTED_APPROVED_COPY_NAME), "exact V01 approved filename passes");
assert(
  filenameMatchesGoverned("EAUSHADHI_P0262_KARPOORADI_THAILAM_APPROVED_PRODUCT_COPY_V00.pdf") === false,
  "V00 approved filename fails",
);
assert(
  filenameMatchesGoverned("EAUSHADHI_P0262_KARPOORADI_THAILAM_APPROVED_PRODUCT_COPY_V02.pdf") === false,
  "V02 approved filename fails",
);
assert(
  filenameMatchesGoverned(
    "EAUSHADHI_P0262_KARPOORADI_THAILAM_APPROVED_PRODUCT_COPY_V01_backup.pdf",
  ) === false,
  "backup suffix approved filename fails",
);
assert(
  filenameMatchesGoverned("EAUSHADHI_P0262_KARPOORADI_THAILAM_APPROVED_PRODUCT_COPY_V01.docx") ===
    false,
  "different extension approved filename fails",
);
assert(
  filenameMatchesGoverned("KARPOORADI_THAILAM_APPROVED_PRODUCT_COPY") === false,
  "substring KARPOORADI_THAILAM_APPROVED_PRODUCT_COPY fails",
);

{
  const failResolver = await resolveApprovedProductCopyFile({
    productId: 262,
    accessToken: "tok",
    userDataPath: join(root, ".tmp-smoke-userdata"),
    evidence: {
      approved_product_copy_present: true,
      original_file_name: EXPECTED_APPROVED_COPY_NAME,
    },
    callRpc: async () => {
      throw new Error("rpc failed");
    },
  });
  assert(failResolver.ok === false, "resolver failure fails closed");
}

{
  const wrongName = await resolveApprovedProductCopyFile({
    productId: 262,
    accessToken: "tok",
    userDataPath: join(root, ".tmp-smoke-userdata"),
    evidence: {
      approved_product_copy_present: true,
      original_file_name: "wrong.pdf",
    },
    callRpc: async () => ({
      original_file_name: "wrong.pdf",
      storage_bucket: "eaushadhi-evidence",
      storage_path: "x/wrong.pdf",
    }),
  });
  assert(
    wrongName.ok === false && wrongName.code === "APPROVED_COPY_NAME_MISMATCH",
    "wrong approved filename is blocked",
  );
}

{
  const rendererPath = await resolveApprovedProductCopyFile({
    productId: 262,
    accessToken: "tok",
    userDataPath: join(root, ".tmp-smoke-userdata"),
    evidence: {
      approved_product_copy_present: true,
      original_file_name: EXPECTED_APPROVED_COPY_NAME,
    },
    rendererLocalPath: "C:\\\\Users\\\\evil\\\\file.pdf",
    callRpc: async () => ({
      original_file_name: EXPECTED_APPROVED_COPY_NAME,
      storage_bucket: "eaushadhi-evidence",
      storage_path: "ok.pdf",
    }),
  });
  assert(
    rendererPath.ok === false && rendererPath.code === "RENDERER_PATH_REJECTED",
    "renderer path cannot satisfy file resolution",
  );
}

{
  const fs = require("fs");
  const pathMod = require("path");
  const serverClient = require(join(root, "electron/eaushadhi-worker/server-client.js"));
  const cacheRoot = approvedCopyCacheRoot(join(root, ".tmp-smoke-userdata-approved"));
  const origCreate = serverClient.createUserScopedClient;
  const origFetch = globalThis.fetch;
  serverClient.createUserScopedClient = () => ({
    storage: {
      from() {
        return {
          async createSignedUrl() {
            return { data: { signedUrl: "https://example.test/approved.pdf" }, error: null };
          },
        };
      },
    },
    async removeAllChannels() {},
  });
  globalThis.fetch = async () => ({
    ok: true,
    async arrayBuffer() {
      return Buffer.from("%PDF-1.4 smoke");
    },
  });
  let resolvedA;
  let resolvedB;
  try {
    const commonArgs = {
      productId: 262,
      accessToken: "tok",
      userDataPath: join(root, ".tmp-smoke-userdata-approved"),
      evidence: {
        approved_product_copy_present: true,
        original_file_name: EXPECTED_APPROVED_COPY_NAME,
        storage_bucket: "eaushadhi-evidence",
        storage_path: "p/ok.pdf",
      },
      callRpc: async () => ({
        original_file_name: EXPECTED_APPROVED_COPY_NAME,
        storage_bucket: "eaushadhi-evidence",
        storage_path: "p/ok.pdf",
      }),
    };
    resolvedA = await resolveApprovedProductCopyFile(commonArgs);
    resolvedB = await resolveApprovedProductCopyFile(commonArgs);
    assert(resolvedA.ok === true, "approved-copy resolve succeeds with mocked download");
    assert(resolvedB.ok === true, "second approved-copy resolve succeeds");
    assert(
      pathMod.basename(resolvedA.localPath) === EXPECTED_APPROVED_COPY_NAME,
      "resolved local path basename equals exact governed V01 filename",
    );
    assert(
      pathMod.basename(resolvedB.localPath) === EXPECTED_APPROVED_COPY_NAME,
      "second resolve also preserves exact governed basename",
    );
    assert(
      pathMod.dirname(resolvedA.localPath) !== pathMod.dirname(resolvedB.localPath),
      "two resolutions use distinct parent directories",
    );
    assert(
      pathMod.basename(resolvedA.localPath) === pathMod.basename(resolvedB.localPath),
      "distinct dirs share the same exact basename",
    );
    assert(
      resolvedA.localPath.startsWith(cacheRoot) && resolvedB.localPath.startsWith(cacheRoot),
      "local paths remain inside approved-copy cache root",
    );
    assert(fs.existsSync(resolvedA.localPath), "resolved file exists before cleanup");
    const dirA = pathMod.dirname(resolvedA.localPath);
    resolvedA.cleanup();
    assert(!fs.existsSync(resolvedA.localPath), "cleanup removes downloaded file");
    assert(!fs.existsSync(dirA), "cleanup removes unique directory");
    resolvedB.cleanup();
    assert(!fs.existsSync(resolvedB.localPath), "second cleanup removes file");
  } finally {
    serverClient.createUserScopedClient = origCreate;
    globalThis.fetch = origFetch;
    if (resolvedA?.cleanup) {
      try {
        resolvedA.cleanup();
      } catch {
        // ignore
      }
    }
    if (resolvedB?.cleanup) {
      try {
        resolvedB.cleanup();
      } catch {
        // ignore
      }
    }
  }

  const nameMismatch = await resolveApprovedProductCopyFile({
    productId: 262,
    accessToken: "tok",
    userDataPath: join(root, ".tmp-smoke-userdata-approved"),
    evidence: {
      approved_product_copy_present: true,
      original_file_name: "EAUSHADHI_P0262_KARPOORADI_THAILAM_APPROVED_PRODUCT_COPY_V00.pdf",
    },
    callRpc: async () => ({
      original_file_name: "EAUSHADHI_P0262_KARPOORADI_THAILAM_APPROVED_PRODUCT_COPY_V00.pdf",
      storage_bucket: "eaushadhi-evidence",
      storage_path: "p/bad.pdf",
    }),
  });
  assert(
    nameMismatch.ok === false && nameMismatch.code === "APPROVED_COPY_NAME_MISMATCH",
    "filename mismatch still rejected",
  );
}

{
  const okResolve = await resolveApprovedProductCopyFile({
    productId: 262,
    accessToken: "tok",
    userDataPath: join(root, ".tmp-smoke-userdata"),
    evidence: {
      approved_product_copy_present: true,
      original_file_name: EXPECTED_APPROVED_COPY_NAME,
      storage_bucket: "eaushadhi-evidence",
      storage_path: "p/ok.pdf",
    },
    callRpc: async (name) => {
      assert(name === "rpc_eaushadhi_approved_product_copy_get", "resolver uses approved_product_copy_get");
      return {
        original_file_name: EXPECTED_APPROVED_COPY_NAME,
        storage_bucket: "eaushadhi-evidence",
        storage_path: "p/ok.pdf",
      };
    },
  });
  // Without mocking supabase signed URL, download stage fails closed — still not metadata-only success.
  assert(okResolve.ok === false, "resolver does not succeed on metadata alone without downloadable artifact");
  assert(okResolve.code !== "APPROVED_COPY_METADATA_MISSING", "failure is past metadata gate");
}

const lockedOut = assessProductDetailsPreflight({
  productId: 999,
  content: baseContent(),
  contentHash: "x",
  duplicateSearch: noneDuplicate,
});
assert(lockedOut.ok !== true, "another product without its own approved data does not pass preflight");

const previewBlocked = assessProductDetailsPreflight({
  productId: 262,
  content: baseContent(),
  contentHash: "hash-karpooradi-smoke-1",
  duplicateSearch: noneDuplicate,
  pageState: readyPage,
  reviewStatus: "VERIFIED",
  classificationVerified: true,
  isReadyForEntry: true,
});
assert(previewBlocked.ok === false, "production content without overrides keeps Start blocked");
assert(
  previewBlocked.preview.startEnabled === false,
  "Start disabled when FIELD_GOVERNANCE_INCOMPLETE",
);
assert(
  (previewBlocked.preview.blockers || []).includes("FIELD_GOVERNANCE_INCOMPLETE"),
  "preview lists FIELD_GOVERNANCE_INCOMPLETE",
);

const resumeContinuePlan = planResumeAction({
  entryStatus: "IN_PROGRESS",
  activeRunCount: 1,
  activeRun: { run_status: "RUNNING" },
  duplicateOutcome: DUPLICATE_OUTCOME.NONE,
});
assert(resumeContinuePlan.mayCreate === false, "resume never auto-creates");
assert(
  resumeContinuePlan.action === "CONTINUE_EXISTING_RUN",
  "IN_PROGRESS + 1 RUNNING + NONE => CONTINUE_EXISTING_RUN",
);
assert(resumeContinuePlan.resumeEnabled === true, "continue path enables resume");

const exactOnePlan = planResumeAction({
  activeRunCount: 1,
  duplicateOutcome: DUPLICATE_OUTCOME.EXACT_ONE,
});
assert(
  exactOnePlan.action === "READ_ONLY_RECONCILE_EXACT_ONE",
  "exact-one duplicate => READ_ONLY_RECONCILE_EXACT_ONE",
);
assert(exactOnePlan.resumeEnabled === true, "exact-one reconcile enables resume");

const inProgressStartBlocked = assessProductDetailsPreflight({
  productId: 262,
  content: baseContent({ entry_status: "IN_PROGRESS" }),
  contentHash: "hash-karpooradi-smoke-1",
  duplicateSearch: noneDuplicate,
  pageState: readyPage,
  reviewStatus: "VERIFIED",
  classificationVerified: true,
  isReadyForEntry: true,
  authorityMode: true,
  entryStatus: "IN_PROGRESS",
  fieldGovernanceOverrides: GOVERNANCE_OVERRIDES,
  allowTestFieldGovernanceOverrides: true,
});
assert(inProgressStartBlocked.ok === false, "IN_PROGRESS without resume blocks ordinary start");
assert(
  inProgressStartBlocked.code === "ENTRY_NOT_STARTABLE",
  "IN_PROGRESS start preflight => ENTRY_NOT_STARTABLE",
);

const resumeRunId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const resumeBaseInput = {
  productId: 262,
  content: baseContent({ entry_status: "IN_PROGRESS" }),
  contentHash: "hash-karpooradi-smoke-1",
  finalContentHash: "hash-karpooradi-smoke-1",
  workflowRowVersion: 7,
  entryStatus: "IN_PROGRESS",
  activeRunCount: 1,
  activeRun: {
    run_id: resumeRunId,
    run_status: "RUNNING",
    start_content_hash: "hash-karpooradi-smoke-1",
  },
  duplicateSearch: noneDuplicate,
  pageState: readyPage,
  reviewStatus: "VERIFIED",
  classificationVerified: true,
  // After run_begin, ordinary is_ready_for_entry is false (NOT_STARTED-only).
  isReadyForEntry: false,
  resumeSourceReady: true,
  compositionReviewComplete: true,
  classificationReviewComplete: true,
  dossierReady: true,
  openBlockers: 0,
  openPortalIssues: 0,
  authorityMode: true,
  userConfirmed: true,
  fieldGovernanceOverrides: GOVERNANCE_OVERRIDES,
  allowTestFieldGovernanceOverrides: true,
  permissionOptions: [{ label: "Regular", value: "7" }],
  approvedFileName: EXPECTED_APPROVED_COPY_NAME,
};

const resumePreflightOk = assessProductDetailsResumePreflight(resumeBaseInput);
assert(resumePreflightOk.ok === true, "continue resume preflight passes offline");
assert(resumePreflightOk.code === "RESUME_PREFLIGHT_PASS", "resume preflight code is RESUME_PREFLIGHT_PASS");
assert(resumePreflightOk.preview?.resumeEnabled === true, "resume preflight preview enables resume");
assert(
  resumePreflightOk.preview?.startEnabled !== true,
  "resume preflight keeps Start disabled",
);

{
  const notReadyOrdinary = assessProductDetailsPreflight({
    ...resumeBaseInput,
    entryStatus: "NOT_STARTED",
    content: baseContent({ entry_status: "NOT_STARTED" }),
    isReadyForEntry: false,
    authorityMode: true,
  });
  assert(notReadyOrdinary.code === "NOT_READY", "ordinary Start still requires isReadyForEntry=true");

  const compositionBlocked = assessProductDetailsResumePreflight({
    ...resumeBaseInput,
    compositionReviewComplete: false,
    resumeSourceReady: false,
  });
  assert(
    compositionBlocked.code === "COMPOSITION_REVIEW_INCOMPLETE",
    "composition incomplete blocks resume",
  );

  const dossierBlocked = assessProductDetailsResumePreflight({
    ...resumeBaseInput,
    dossierReady: false,
    resumeSourceReady: false,
  });
  assert(dossierBlocked.code === "DOSSIER_NOT_READY", "dossier not ready blocks resume");

  const blockersBlocked = assessProductDetailsResumePreflight({
    ...resumeBaseInput,
    openBlockers: 1,
    resumeSourceReady: false,
  });
  assert(blockersBlocked.code === "OPEN_BLOCKERS", "open blockers block resume");

  const portalIssuesBlocked = assessProductDetailsResumePreflight({
    ...resumeBaseInput,
    openPortalIssues: 2,
    resumeSourceReady: false,
  });
  assert(portalIssuesBlocked.code === "OPEN_PORTAL_ISSUES", "open portal issues block resume");

  const classBlocked = assessProductDetailsResumePreflight({
    ...resumeBaseInput,
    classificationVerified: false,
  });
  assert(
    classBlocked.code === "CLASSIFICATION_NOT_VERIFIED",
    "classification not verified blocks resume",
  );

  const hashDrift = assessProductDetailsResumePreflight({
    ...resumeBaseInput,
    contentHashMatchesRunStart: false,
  });
  assert(hashDrift.code === "CONTENT_HASH_DRIFT", "content hash drift blocks resume");
}
const resumeNoActiveRun = assessProductDetailsResumePreflight({
  ...resumeBaseInput,
  activeRunCount: 0,
  activeRun: null,
});
assert(resumeNoActiveRun.ok === false, "activeRunCount 0 blocks resume preflight");
assert(
  resumeNoActiveRun.code === "ACTIVE_RUN_INVALID",
  "zero active runs => ACTIVE_RUN_INVALID",
);

const resumeAmbiguousRuns = planResumeAction({ activeRunCount: 2, activeRun: { run_status: "RUNNING" } });
assert(
  resumeAmbiguousRuns.action === "STOP_ACTIVE_RUN_AMBIGUOUS",
  "activeRunCount > 1 blocks resume plan",
);
const resumeAmbiguousPreflight = assessProductDetailsResumePreflight({
  ...resumeBaseInput,
  activeRunCount: 2,
});
assert(resumeAmbiguousPreflight.ok === false, "assessProductDetailsResumePreflight blocks >1 active run");

{
  const PROVEN_HID =
    "MTIzNDU2NzgxMjM0NTY3ODEyMzQ1Njc4MTIzNG8atnUB3i77xOliuhhG1VsNyCEv7W0";
  const exactOneAmbiguousDup = {
    source: "LoadProductDataforLegacy",
    mechanism: "datatable_list_post",
    transportSearch: "",
    transportSearchBlank: true,
    targetName: "Karpooradi Thailam",
    localExactEvaluation: true,
    totalCount: 1,
    coverageComplete: true,
    rows: [
      {
        name: "Karpooradi Thailam",
        edit: `<button class="edit_productdata">Edit</button><input type="hidden" id="hid1" value="${PROVEN_HID}" />`,
      },
    ],
  };
  const recoveryResumeInput = {
    ...resumeBaseInput,
    content: baseContent({
      entry_status: "IN_PROGRESS",
      details: {
        permission_purpose_label: "Regular",
        composition_title: "For 10 mL",
        diseases_conditions: "Sandhirujah, Śōpham",
        combined_restricted_declaration: "NO",
        portal_remarks: GOVERNANCE_OVERRIDES.remarks,
        portal_shelfmonth_route: GOVERNANCE_OVERRIDES.shelfmonth,
      },
    }),
    activeRun: {
      ...resumeBaseInput.activeRun,
      last_save_outcome: "AMBIGUOUS",
      last_save_observed_at: "2026-09-20T00:00:00Z",
      portal_product_ref: null,
    },
    duplicateSearch: exactOneAmbiguousDup,
    contentHashMatchesRunStart: true,
    fieldGovernanceOverrides: null,
    allowTestFieldGovernanceOverrides: false,
  };
  const ordinaryResumeBlocked = assessProductDetailsResumePreflight({
    ...recoveryResumeInput,
    resume: true,
  });
  assert(
    ordinaryResumeBlocked.ok === false,
    "AMBIGUOUS+EXACT_ONE ordinary Resume preflight blocked",
  );
  assert(
    ordinaryResumeBlocked.code === "AMBIGUOUS_SAVE_EXACT_ONE_REQUIRES_IDENTITY_RECOVERY",
    "ordinary Resume blocked with AMBIGUOUS_SAVE_EXACT_ONE_REQUIRES_IDENTITY_RECOVERY",
  );
  const recoveryPreflight = assessExactOneIdentityRecoveryPreflight(recoveryResumeInput);
  assert(
    recoveryPreflight.ok === true,
    "identity recovery preflight proceeds despite ordinary Resume blocked",
  );
  assert(
    recoveryPreflight.code === "RECOVERY_PREFLIGHT_PASS",
    "identity recovery preflight pass code",
  );
  assert(
    recoveryPreflight.fieldGate?.ok === true && Boolean(recoveryPreflight.fillPlan),
    "recovery preflight produces fieldGate/fillPlan without resumeEnabled",
  );
  assert(
    recoveryPreflight.ordinaryResumeBlocked === true,
    "recovery preflight keeps ordinary Resume documented as blocked",
  );
}
const mutex = createSaveMutex();
const saveOk = classifySaveOutcome({
  invoked: true,
  invokeCount: 1,
  httpOk: true,
  businessSuccess: true,
  portalProductId: "7788",
  hiddenIdBefore: null,
  hiddenIdAfter: "7788",
});
assert(saveOk.outcome === SAVE_OUTCOME.SUCCESS, "joint Save success classified");
const saveAmb = classifySaveOutcome({
  invoked: true,
  invokeCount: 1,
  httpOk: true,
  businessSuccess: false,
  portalProductId: null,
});
assert(saveAmb.outcome === SAVE_OUTCOME.AMBIGUOUS, "ambiguous Save classified");

// Audit: stale hidden #id provenance
{
  const staleHidden = classifySaveOutcome({
    invoked: true,
    invokeCount: 1,
    httpOk: true,
    businessSuccess: true,
    portalProductId: null,
    hiddenIdBefore: "ABC",
    hiddenIdAfter: "ABC",
  });
  assert(staleHidden.outcome === SAVE_OUTCOME.AMBIGUOUS, "A: unchanged stale hidden id => AMBIGUOUS");
  assert(staleHidden.reason === "hidden_id_not_newly_established", "A: hidden_id_not_newly_established");

  const newFromNull = classifySaveOutcome({
    invoked: true,
    invokeCount: 1,
    httpOk: true,
    businessSuccess: true,
    portalProductId: null,
    hiddenIdBefore: null,
    hiddenIdAfter: "7788",
  });
  assert(newFromNull.outcome === SAVE_OUTCOME.SUCCESS, "B: null→7788 newly established hidden id => SUCCESS");
  assert(newFromNull.portalProductId === "7788", "B: portal id is newly established after id");

  const changedHidden = classifySaveOutcome({
    invoked: true,
    invokeCount: 1,
    httpOk: true,
    businessSuccess: true,
    portalProductId: null,
    hiddenIdBefore: "ABC",
    hiddenIdAfter: "7788",
  });
  assert(changedHidden.outcome === SAVE_OUTCOME.SUCCESS, "C: ABC→7788 newly established => SUCCESS");

  const responseWins = classifySaveOutcome({
    invoked: true,
    invokeCount: 1,
    httpOk: true,
    businessSuccess: true,
    portalProductId: "7788",
    hiddenIdBefore: "ABC",
    hiddenIdAfter: "7788",
  });
  assert(responseWins.outcome === SAVE_OUTCOME.SUCCESS, "D: response id + matching after => SUCCESS");

  const mismatchIds = classifySaveOutcome({
    invoked: true,
    invokeCount: 1,
    httpOk: true,
    businessSuccess: true,
    portalProductId: "7788",
    hiddenIdBefore: null,
    hiddenIdAfter: "9999",
  });
  assert(mismatchIds.outcome === SAVE_OUTCOME.AMBIGUOUS, "E: response vs after mismatch => AMBIGUOUS");

  const noNewId = classifySaveOutcome({
    invoked: true,
    invokeCount: 1,
    httpOk: true,
    businessSuccess: true,
    portalProductId: null,
    hiddenIdBefore: null,
    hiddenIdAfter: null,
  });
  assert(noNewId.outcome === SAVE_OUTCOME.AMBIGUOUS, "F: no response id and no new hidden id => AMBIGUOUS");

  const internalId = classifySaveOutcome({
    invoked: true,
    invokeCount: 1,
    httpOk: true,
    businessSuccess: true,
    portalProductId: "262",
    hiddenIdBefore: null,
    hiddenIdAfter: "262",
  });
  assert(internalId.outcome !== SAVE_OUTCOME.SUCCESS, "G: literal internal 262 never SUCCESS");
}

let saveCalls = 0;
let markFailedCalls = 0;
let markPortalVerifiedArgs = null;
let runBeginCalls = 0;
let sentStartContext = null;

const successInput = {
  productId: 262,
  content: baseContent(),
  contentHash: "hash-karpooradi-smoke-1",
  finalContentHash: "hash-karpooradi-smoke-1",
  workflowRowVersion: 7,
  payloadHash: "payload-1",
  duplicateSearch: noneDuplicate,
  pageState: readyPage,
  entryStatus: "NOT_STARTED",
  reviewStatus: "VERIFIED",
  classificationVerified: true,
  isReadyForEntry: true,
  userConfirmed: true,
  fieldGovernanceOverrides: GOVERNANCE_OVERRIDES,
  allowTestFieldGovernanceOverrides: true,
  permissionOptions: [{ label: "Regular", value: "7" }],
  approvedFileName: EXPECTED_APPROVED_COPY_NAME,
};

assert(
  JSON.stringify(
    indicationValues({ actions: [{ portal_option_value: " 99 ", label: "Display label differs" }] }),
  ) === JSON.stringify(["99"]),
  "indications derive exclusively from trimmed portal option values",
);
assert(
  indicationValues({ actions: [{ label: "Label-only indication" }] }).length === 0,
  "indication labels are never accepted as governed portal values",
);
{
  const missingIndicationValue = assessRequiredFieldGate(
    baseContent({ actions: [{ label: "Label-only indication" }] }),
    {
      fieldGovernanceOverrides: GOVERNANCE_OVERRIDES,
      allowTestFieldGovernanceOverrides: true,
      permissionOptions: [{ label: "Regular", value: "7" }],
    },
  );
  assert(
    missingIndicationValue.ok === false &&
      missingIndicationValue.blockers.some(
        (blocker) => blocker.code === "INDICATION_PORTAL_VALUE_MISSING",
      ),
    "missing governed indication portal value fail-closes the field gate",
  );
}

const success = await executeProductDetails(successInput, {
  runBegin: async (args) => {
      sentStartContext = args?.startContext;
    runBeginCalls += 1;
    return { run_id: "run-smoke-1", workflow_row_version: 7 };
  },
  fillForm: async () => ({ ok: true }),
  saveOnce: async () => {
    saveCalls += 1;
    return {
      invoked: true,
      invokeCount: 1,
      httpOk: true,
      businessSuccess: true,
      portalProductId: "7788",
      hiddenIdBefore: null,
      hiddenIdAfter: "7788",
    };
  },
  markEntered: async () => ({ ok: true, workflow_row_version: 8 }),
  reread: async () => ({
    name: "Karpooradi Thailam",
    type: "1",
    categoryId: "10",
    subTypeId: "31",
    permissionPurpose: { label: "Regular", value: "7" },
    compositionTitle: "For 10 mL",
    disease: "Sandhirujah, Śōpham",
    indications: ["99"],
    drugs: "NO",
    remarks: GOVERNANCE_OVERRIDES.remarks,
    shelfmonth: GOVERNANCE_OVERRIDES.shelfmonth,
    attachmentFileName: EXPECTED_APPROVED_COPY_NAME,
  }),
  markPortalVerified: async (args) => {
    markPortalVerifiedArgs = args;
    return { ok: true };
  },
  markFailed: async () => {
    markFailedCalls += 1;
  },
});

assert(success.ok === true, "mocked MATCH path reaches PORTAL_VERIFIED");
assert(success.code === "PORTAL_VERIFIED", "terminal code is PORTAL_VERIFIED");
assert(success.compositionExecuted === false, "Composition never executed");
assert(success.submitProductExecuted === false, "submitProduct never executed");
assert(success.inventedFailureRpcCalled === false, "no invented failure RPC on success");
assert(runBeginCalls === 1, "run_begin called once via mock");
assert(
  sentStartContext?.save_authorization?.confirmed === true &&
    sentStartContext.save_authorization.typed_confirmation === "SAVE PRODUCT 262",
  "the confirm button sends the save confirmation the server asks for",
);
assert(saveCalls === 1, "SaveData invoked exactly once");
assert(
  markPortalVerifiedArgs?.expectedWorkflowRowVersion === 8,
  "Start markPortalVerified uses ENTERED row version (not begin version 7)",
);
assert(
  markPortalVerifiedArgs?.compareReport?.equal === true,
  "mark_portal_verified receives equal compare report",
);
assert(
  Array.isArray(markPortalVerifiedArgs?.compareReport?.items) &&
    markPortalVerifiedArgs.compareReport.items.length > 0,
  "mark_portal_verified compare report has items",
);

{
  let startSaveCalls = 0;
  let startEnteredCalls = 0;
  let startPortalCalls = 0;
  const startFillFail = await executeProductDetails(successInput, {
    runBegin: async () => ({ run_id: "run-fill-fail", workflow_row_version: 7 }),
    fillForm: async () => {
      throw new Error("APPROVED_COPY_NOT_APPLIED");
    },
    saveOnce: async () => {
      startSaveCalls += 1;
      throw new Error("saveOnce must not run after fill failure");
    },
    markEntered: async () => {
      startEnteredCalls += 1;
      throw new Error("markEntered must not run after fill failure");
    },
    markPortalVerified: async () => {
      startPortalCalls += 1;
      throw new Error("markPortalVerified must not run after fill failure");
    },
  });
  assert(
    startFillFail.ok === false && startFillFail.code === "APPROVED_COPY_NOT_APPLIED",
    "Start fill attachment failure returns structured code, not thrown IPC failure",
  );
  assert(startSaveCalls === 0, "Start attachment failure: SaveData called zero times");
  assert(startEnteredCalls === 0, "Start attachment failure: markEntered called zero times");
  assert(startPortalCalls === 0, "Start attachment failure: markPortalVerified called zero times");
  assert(startFillFail.runBegun === true, "Start fill failure occurs after run_begin");
}

{
  let resumeSaveCalls = 0;
  let resumeEnteredCalls = 0;
  let resumePortalCalls = 0;
  const resumeFillFail = await executeProductDetailsResume(resumeBaseInput, {
    runResume: async () => ({ run_id: resumeRunId, workflow_row_version: 6 }),
    fillForm: async () => {
      throw new Error("APPROVED_COPY_NOT_APPLIED");
    },
    saveOnce: async () => {
      resumeSaveCalls += 1;
      throw new Error("saveOnce must not run after resume fill failure");
    },
    markEntered: async () => {
      resumeEnteredCalls += 1;
      throw new Error("markEntered must not run after resume fill failure");
    },
    markPortalVerified: async () => {
      resumePortalCalls += 1;
      throw new Error("markPortalVerified must not run after resume fill failure");
    },
  });
  assert(
    resumeFillFail.ok === false && resumeFillFail.code === "APPROVED_COPY_NOT_APPLIED",
    "Resume attachment failure returns APPROVED_COPY_NOT_APPLIED",
  );
  assert(resumeSaveCalls === 0, "Resume attachment failure: SaveData called zero times");
  assert(resumeEnteredCalls === 0, "Resume attachment failure: markEntered called zero times");
  assert(resumePortalCalls === 0, "Resume attachment failure: markPortalVerified called zero times");
  assert(resumeFillFail.runId === resumeRunId, "Resume attachment failure preserves same existing run");
  assert(resumeFillFail.runBegun === false, "Resume attachment failure never calls run_begin");
  assert(resumeFillFail.runResumed === true, "Resume attachment failure keeps runResumed");
}

{
  const liveAdaptersSrc = readFileSync(
    join(root, "electron/eaushadhi-worker/product-details-live-adapters.js"),
    "utf8",
  );
  assert(
    liveAdaptersSrc.includes("requireEntryTarget(") &&
      liveAdaptersSrc.includes("proof.name !== approvedCopyName"),
    "exact attachment proof remains strict equality",
  );
  assert(
    !liveAdaptersSrc.includes(".endsWith(") && !liveAdaptersSrc.includes(".includes(EXPECTED"),
    "attachment proof is not weakened to substring/endsWith",
  );
  assert(
    !/setInputFiles\(\s*localPath\s*\)/.test(liveAdaptersSrc),
    "path-mode setInputFiles(localPath) is no longer used for approved Product Copy",
  );
  assert(
    liveAdaptersSrc.includes("prepareApprovedCopyFilePayload") &&
      liveAdaptersSrc.includes("fs.readFileSync") &&
      liveAdaptersSrc.includes('mimeType: APPROVED_COPY_MIME_TYPE') &&
      liveAdaptersSrc.includes("name: approvedCopyName"),
    "approved copy uses FilePayload name+mimeType+buffer from trusted Node",
  );
  assert(
    APPROVED_COPY_MIME_TYPE === "application/pdf",
    "approved copy MIME type is application/pdf",
  );
}

{
  const fs = require("fs");
  const pathMod = require("path");
  const os = require("os");
  const tmpRoot = fs.mkdtempSync(pathMod.join(os.tmpdir(), "sasv-filepayload-"));
  const goodPath = pathMod.join(tmpRoot, "payload-source.bin");
  fs.writeFileSync(goodPath, Buffer.from("%PDF-1.4 filepayload-smoke"));
  const emptyPath = pathMod.join(tmpRoot, "empty.bin");
  fs.writeFileSync(emptyPath, Buffer.alloc(0));
  const missingPath = pathMod.join(tmpRoot, "missing-never-created.bin");

  const payload = prepareApprovedCopyFilePayload(goodPath);
  assert(payload.name === EXPECTED_APPROVED_COPY_NAME, "FilePayload name is exact V01 governed filename");
  assert(payload.mimeType === "application/pdf", "FilePayload mimeType is application/pdf");
  assert(Buffer.isBuffer(payload.buffer) && payload.buffer.length > 0, "FilePayload buffer is non-empty");
  assert(
    pathMod.basename(goodPath) !== EXPECTED_APPROVED_COPY_NAME,
    "smoke source path basename differs from governed name (proves no basename fallback)",
  );

  let missingCode = null;
  try {
    prepareApprovedCopyFilePayload(missingPath);
  } catch (error) {
    missingCode = error.code || error.message;
  }
  assert(missingCode === "APPROVED_COPY_LOCAL_FILE_MISSING", "missing local file => APPROVED_COPY_LOCAL_FILE_MISSING");

  let emptyCode = null;
  try {
    prepareApprovedCopyFilePayload(emptyPath);
  } catch (error) {
    emptyCode = error.code || error.message;
  }
  assert(emptyCode === "APPROVED_COPY_LOCAL_FILE_EMPTY", "empty local file => APPROVED_COPY_LOCAL_FILE_EMPTY");

  let capturedPayload = null;
  let proofName = EXPECTED_APPROVED_COPY_NAME;
  let proofLength = 1;
  const page = {
    evaluate: async (fnOrArg, maybeArg) => {
      // First call: in-page fill script factory
      if (maybeArg && maybeArg.source) return { filled: ["txtProductName"] };
      // Second call: browser file-input proof
      return {
        length: proofLength,
        name: proofName,
        type: "application/pdf",
      };
    },
    $: async () => ({
      setInputFiles: async (arg) => {
        capturedPayload = arg;
      },
    }),
  };
  const adapters = buildProductDetailsLiveAdapters({
    page,
    callRpc: async () => ({}),
    authority: { productId: 262, approvedLocalPath: goodPath },
    log: () => {},
  });
  const fillOk = await adapters.fillForm({
    fillPlan: { fields: [{ key: "uploadAttachment", fill: true }] },
  });
  assert(capturedPayload != null, "Playwright setInputFiles received a payload object");
  assert(
    typeof capturedPayload === "object" && !Array.isArray(capturedPayload),
    "setInputFiles receives FilePayload object, not a path string",
  );
  assert(capturedPayload.name === EXPECTED_APPROVED_COPY_NAME, "Playwright FilePayload name exact V01");
  assert(capturedPayload.mimeType === "application/pdf", "Playwright FilePayload mimeType application/pdf");
  assert(
    Buffer.isBuffer(capturedPayload.buffer) && capturedPayload.buffer.length > 0,
    "Playwright FilePayload buffer non-empty",
  );
  assert(fillOk.approvedCopyProof?.applied === true, "successful FilePayload attachment proves applied");
  assert(
    fillOk.approvedCopyProof?.fileName === EXPECTED_APPROVED_COPY_NAME,
    "browser file input proof: files[0].name === exact V01 filename",
  );

  // Proof mismatch
  proofName = "WRONG.pdf";
  let proofMismatch = null;
  try {
    await adapters.fillForm({
      fillPlan: { fields: [{ key: "uploadAttachment", fill: true }] },
    });
  } catch (error) {
    proofMismatch = error.code || error.message;
  }
  assert(proofMismatch === "APPROVED_COPY_NOT_APPLIED", "attachment proof mismatch => APPROVED_COPY_NOT_APPLIED");
  proofName = EXPECTED_APPROVED_COPY_NAME;

  // setInputFiles failure
  const pageSetFail = {
    evaluate: async (fnOrArg, maybeArg) => {
      if (maybeArg && maybeArg.source) return { filled: [] };
      return { length: 1, name: EXPECTED_APPROVED_COPY_NAME, type: "application/pdf" };
    },
    $: async () => ({
      setInputFiles: async () => {
        throw new Error("playwright_setInputFiles_boom");
      },
    }),
  };
  const adaptersSetFail = buildProductDetailsLiveAdapters({
    page: pageSetFail,
    callRpc: async () => ({}),
    authority: { productId: 262, approvedLocalPath: goodPath },
    log: () => {},
  });
  let setFailCode = null;
  try {
    await adaptersSetFail.fillForm({
      fillPlan: { fields: [{ key: "uploadAttachment", fill: true }] },
    });
  } catch (error) {
    setFailCode = error.code || error.message;
  }
  assert(
    setFailCode === "APPROVED_COPY_SET_INPUT_FILES_FAILED",
    "setInputFiles failure => APPROVED_COPY_SET_INPUT_FILES_FAILED",
  );

  // Structured executor mapping + SaveData=0
  for (const code of [
    "APPROVED_COPY_LOCAL_FILE_MISSING",
    "APPROVED_COPY_LOCAL_FILE_EMPTY",
    "APPROVED_COPY_LOCAL_FILE_READ_FAILED",
    "APPROVED_COPY_SET_INPUT_FILES_FAILED",
    "APPROVED_COPY_NOT_APPLIED",
  ]) {
    let saveCalls = 0;
    let enteredCalls = 0;
    let portalCalls = 0;
    const result = await executeProductDetailsResume(resumeBaseInput, {
      runResume: async () => ({ run_id: resumeRunId, workflow_row_version: 6 }),
      fillForm: async () => {
        const err = new Error(code);
        err.code = code;
        throw err;
      },
      saveOnce: async () => {
        saveCalls += 1;
      },
      markEntered: async () => {
        enteredCalls += 1;
      },
      markPortalVerified: async () => {
        portalCalls += 1;
      },
    });
    assert(result.ok === false && result.code === code, `Resume maps ${code} structured (not IPC)`);
    assert(saveCalls === 0, `${code}: SaveData = 0`);
    assert(enteredCalls === 0, `${code}: markEntered = 0`);
    assert(portalCalls === 0, `${code}: markPortalVerified = 0`);
    assert(result.runId === resumeRunId, `${code}: same existing run preserved`);
    assert(result.runBegun === false, `${code}: no second run_begin`);
  }

  // Successful FilePayload attachment allows execution to progress to save layer
  let saveReached = 0;
  let markEnteredReached = 0;
  let markPortalReached = 0;
  const progressToSave = await executeProductDetailsResume(resumeBaseInput, {
    runResume: async () => ({ run_id: resumeRunId, workflow_row_version: 6 }),
    fillForm: async () => ({
      approvedCopyProof: { applied: true, fileName: EXPECTED_APPROVED_COPY_NAME },
    }),
    saveOnce: async () => {
      saveReached += 1;
      return {
        invoked: true,
        invokeCount: 1,
        httpOk: true,
        businessSuccess: true,
        portalProductId: "7788",
        hiddenIdBefore: null,
        hiddenIdAfter: "7788",
      };
    },
    markEntered: async () => {
      markEnteredReached += 1;
      return { ok: true, workflow_row_version: 7 };
    },
    reread: async () => ({
      name: "Karpooradi Thailam",
      type: "1",
      categoryId: "10",
      subTypeId: "31",
      permissionPurpose: { label: "Regular", value: "7" },
      compositionTitle: "For 10 mL",
      disease: "Sandhirujah, Śōpham",
      indications: ["99"],
      drugs: "NO",
      remarks: GOVERNANCE_OVERRIDES.remarks,
      shelfmonth: GOVERNANCE_OVERRIDES.shelfmonth,
      attachmentFileName: EXPECTED_APPROVED_COPY_NAME,
    }),
    markPortalVerified: async () => {
      markPortalReached += 1;
      return { ok: true };
    },
  });
  assert(saveReached === 1, "successful FilePayload attachment allows progress to save layer");
  assert(markEnteredReached === 1, "markEntered unchanged after successful FilePayload path");
  assert(markPortalReached === 1, "portal verification unchanged after successful FilePayload path");
  assert(progressToSave.runId === resumeRunId, "successful FilePayload resume preserves same run");
  assert(progressToSave.runBegun !== true, "successful FilePayload resume does not call run_begin");

  // Temp cleanup lifecycle (trusted finally)
  const trustedSrc = readFileSync(
    join(root, "electron/eaushadhi-worker/product-details-trusted.js"),
    "utf8",
  );
  assert(
    trustedSrc.includes("invokeApprovedCopyCleanup") &&
      trustedSrc.includes("approvedCopyCleanup") &&
      /finally\s*\{[\s\S]*invokeApprovedCopyCleanup/.test(trustedSrc),
    "temp approved-copy cleanup occurs after trusted execution/failure",
  );
  assert(
    /"approvedCopyCleanup"/.test(trustedSrc) &&
      trustedSrc.indexOf('"approvedCopyCleanup"') <
        trustedSrc.indexOf("function sanitizeRendererCommand"),
    "approvedCopyCleanup is renderer-forbidden",
  );

  try {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  } catch {
    // ignore
  }
}

{
  const fillSrc = createInPageFillScript();
  assert(
    fillSrc.includes("waitForExactSelectOption") && fillSrc.includes("waitForExactVisibleRadio"),
    "fill script defines exact-target wait helpers",
  );
  assert(
    fillSrc.includes("isExactRadioTargetReady") &&
      fillSrc.includes("collectExactValueRadios") &&
      fillSrc.includes("resolveUniqueExactReadyRadio"),
    "fill script defines uniqueness-before-readiness shelf radio helpers",
  );
  assert(
    !/\.offsetParent\b/.test(fillSrc),
    "fill script no longer uses offsetParent for shelf radio readiness/fill",
  );
  assert(
    fillSrc.includes("#permissionPurpose") &&
      /waitForExactSelectOption\(\s*'#permissionPurpose'/.test(fillSrc),
    "Permission Purpose exact wait targets #permissionPurpose (not purposeApply)",
  );
  assert(
    !/waitForExactSelectOption\(\s*'#purposeApply'/.test(fillSrc) &&
      !/waitForExactSelectOption\(\s*"#purposeApply"/.test(fillSrc),
    "purposeApply is not used as Permission Purpose select",
  );
  assert(
    fillSrc.includes("waitRequiredDependentControls") &&
      fillSrc.includes("PORTAL_PERMISSION_PURPOSE_TARGET_NOT_READY") &&
      fillSrc.includes("PORTAL_PERMISSION_PURPOSE_TARGET_AMBIGUOUS") &&
      fillSrc.includes("PORTAL_SHELFLIFE_TARGET_NOT_READY") &&
      fillSrc.includes("PORTAL_SHELFLIFE_TARGET_AMBIGUOUS"),
    "fill script waits for exact governed targets with structured codes",
  );
  assert(
    !fillSrc.includes("waitForSelectOptions"),
    "generic waitForSelectOptions is no longer used for permission readiness",
  );
  assert(
    CONTROL_READY_TIMEOUT_MS === 8000 && CONTROL_READY_POLL_MS === 50,
    "bounded control readiness timeout is 8s with ~50ms poll",
  );
  assert(
    GOVERNANCE_OVERRIDES.shelfmonth === "RegularAsPerClause",
    "exact governed shelfmonth route remains unchanged",
  );
  const liveAdaptersSrcUnchanged = readFileSync(
    join(root, "electron/eaushadhi-worker/product-details-live-adapters.js"),
    "utf8",
  );
  assert(
    liveAdaptersSrcUnchanged.includes("prepareApprovedCopyFilePayload") &&
      !/setInputFiles\(\s*localPath\s*\)/.test(liveAdaptersSrcUnchanged),
    "FilePayload implementation unchanged",
  );
  assert(
    liveAdaptersSrcUnchanged.includes("proof.name !== approvedCopyName"),
    "attachment strict proof unchanged",
  );
  const executorSrc = readFileSync(
    join(root, "electron/eaushadhi-worker/product-details-executor.js"),
    "utf8",
  );
  assert(
    executorSrc.includes("PORTAL_PERMISSION_PURPOSE_TARGET_NOT_READY") &&
      executorSrc.includes("permissionPurpose match count") &&
      executorSrc.includes("shelfmonth match count"),
    "legacy match-count failures map to structured target codes (not FILL_FORM_FAILED)",
  );

  function makeOption(value, label) {
    return { value: String(value), textContent: String(label), label: String(label) };
  }
  function makeSelect(id, options) {
    return {
      id,
      options: options.slice(),
      value: "",
      dispatchEvent() {},
    };
  }
  function makeRadio(
    value,
    {
      hidden = false,
      disabled = false,
      disconnected = false,
      display = null,
      visibility = null,
      offsetParentNull = false,
      id = "",
    } = {},
  ) {
    const cssDisplay = display != null ? display : hidden ? "none" : "block";
    const cssVisibility = visibility != null ? visibility : "visible";
    return {
      tagName: "INPUT",
      type: "radio",
      id: String(id || ""),
      name: "shelfmonth",
      value: String(value),
      checked: false,
      disabled,
      hidden: hidden === true,
      isConnected: disconnected ? false : true,
      offsetParent: offsetParentNull || hidden ? null : {},
      __display: cssDisplay,
      __visibility: cssVisibility,
      dispatchEvent() {},
    };
  }
  function makeFileInput() {
    return { id: "uploadAttachment", type: "file", files: [] };
  }

  function installFakeDom(state) {
    const prevDocument = globalThis.document;
    const prevWindow = globalThis.window;
    const prevEvent = globalThis.Event;
    globalThis.Event = class FakeEvent {
      constructor(type, init) {
        this.type = type;
        this.bubbles = Boolean(init?.bubbles);
      }
    };
    globalThis.document = {
      querySelector(sel) {
        if (typeof state.query === "function") return state.query(sel);
        return null;
      },
      querySelectorAll(sel) {
        if (typeof state.queryAll === "function") return state.queryAll(sel);
        const one = this.querySelector(sel);
        return one ? [one] : [];
      },
    };
    globalThis.window = {
      getComputedStyle(el) {
        return {
          display: el && el.__display != null ? el.__display : "block",
          visibility: el && el.__visibility != null ? el.__visibility : "visible",
        };
      },
    };
    return () => {
      globalThis.document = prevDocument;
      globalThis.window = prevWindow;
      globalThis.Event = prevEvent;
    };
  }

  async function runFill(plan) {
    // eslint-disable-next-line no-new-func
    const fill = new Function(createInPageFillScript())();
    return fill(plan);
  }

  {
    const indicationSelect = makeSelect("indications", [
      makeOption("99", "Label deliberately differs from value"),
      makeOption("101", "Second indication"),
    ]);
    const restore = installFakeDom({
      query(sel) {
        return sel === "select#indications" ? indicationSelect : null;
      },
    });
    try {
      const result = await runFill({
        classificationSteps: [],
        fields: [{ key: "indications", fill: true, expected: ["99"] }],
      });
      assert(result.filled.includes("indications"), "fill applies governed indication values");
      assert(
        indicationSelect.options[0].selected === true &&
          indicationSelect.options[1].selected !== true,
        "fill selects only the exact matching indication option.value",
      );
    } finally {
      restore();
    }
  }

  {
    const indicationSelect = makeSelect("indications", [
      makeOption("not-99", "99"),
    ]);
    const restore = installFakeDom({
      query(sel) {
        return sel === "select#indications" ? indicationSelect : null;
      },
    });
    let code = null;
    try {
      await runFill({
        classificationSteps: [],
        fields: [{ key: "indications", fill: true, expected: ["99"] }],
      });
    } catch (error) {
      code = error.code || error.message;
    } finally {
      restore();
    }
    assert(
      code === "PORTAL_INDICATION_OPTION_NOT_READY",
      "fill never accepts a visible indication label as an option value fallback",
    );
  }

  const dependentPlan = {
    controlReadyTimeoutMs: 400,
    classificationSteps: [],
    fields: [
      { key: "permissionPurpose", fill: true, expected: "Regular" },
      { key: "shelfmonth", fill: true, expected: "RegularAsPerClause" },
      { key: "uploadAttachment", fill: true },
    ],
  };

  function shelfDom(perm, radios, upload) {
    return {
      query(sel) {
        if (sel === "#permissionPurpose") return perm;
        if (sel === "#uploadAttachment") return upload;
        if (sel === 'input[name="shelfmonth"]') return radios[0] || null;
        return null;
      },
      queryAll(sel) {
        if (sel === 'input[name="shelfmonth"]') return radios.slice();
        return [];
      },
    };
  }

  // 1. permission select exists with only --Select-- => NOT ready
  {
    const perm = makeSelect("permissionPurpose", [makeOption("", "--Select--")]);
    const restore = installFakeDom(shelfDom(perm, [], null));
    let code = null;
    try {
      await runFill({
        ...dependentPlan,
        fields: [{ key: "permissionPurpose", fill: true, expected: "Regular" }],
      });
    } catch (error) {
      code = error.code || error.message;
    } finally {
      restore();
    }
    assert(
      code === "PORTAL_PERMISSION_PURPOSE_TARGET_NOT_READY",
      "permission select with only --Select-- => TARGET_NOT_READY",
    );
  }

  // 2. placeholder first, Regular appears later => waits then succeeds
  {
    const perm = makeSelect("permissionPurpose", [makeOption("", "--Select--")]);
    const shelf = makeRadio("RegularAsPerClause");
    const upload = makeFileInput();
    const restore = installFakeDom(shelfDom(perm, [shelf], upload));
    try {
      setTimeout(() => {
        perm.options = [makeOption("", "--Select--"), makeOption("7", "Regular")];
      }, 80);
      const result = await runFill(dependentPlan);
      assert(
        result.permission?.label === "Regular" && result.filled.includes("permissionPurpose"),
        "placeholder first, Regular appears later: waits then succeeds",
      );
    } finally {
      restore();
    }
  }

  // 3. exactly one Regular => succeeds
  {
    const perm = makeSelect("permissionPurpose", [makeOption("7", "Regular")]);
    const shelf = makeRadio("RegularAsPerClause");
    const upload = makeFileInput();
    const restore = installFakeDom(shelfDom(perm, [shelf], upload));
    try {
      const result = await runFill(dependentPlan);
      assert(
        result.permission?.value === "7" && result.filled.includes("permissionPurpose"),
        "exactly one Regular => succeeds",
      );
    } finally {
      restore();
    }
  }

  // 4. duplicate Regular options => TARGET_AMBIGUOUS
  {
    const perm = makeSelect("permissionPurpose", [
      makeOption("7", "Regular"),
      makeOption("8", "Regular"),
    ]);
    const restore = installFakeDom(shelfDom(perm, [], null));
    let code = null;
    try {
      await runFill({
        ...dependentPlan,
        fields: [{ key: "permissionPurpose", fill: true, expected: "Regular" }],
      });
    } catch (error) {
      code = error.code || error.message;
    } finally {
      restore();
    }
    assert(
      code === "PORTAL_PERMISSION_PURPOSE_TARGET_AMBIGUOUS",
      "duplicate Regular options => TARGET_AMBIGUOUS",
    );
  }

  // 5. Regular never appears => TARGET_NOT_READY, SaveData = 0
  {
    const perm = makeSelect("permissionPurpose", [makeOption("", "--Select--")]);
    const restore = installFakeDom(shelfDom(perm, [], null));
    let code = null;
    try {
      await runFill({
        ...dependentPlan,
        fields: [{ key: "permissionPurpose", fill: true, expected: "Regular" }],
      });
    } catch (error) {
      code = error.code || error.message;
    } finally {
      restore();
    }
    assert(
      code === "PORTAL_PERMISSION_PURPOSE_TARGET_NOT_READY",
      "Regular never appears => TARGET_NOT_READY",
    );
    let saveCalls = 0;
    const mapped = await executeProductDetailsResume(resumeBaseInput, {
      runResume: async () => ({ run_id: resumeRunId, workflow_row_version: 6 }),
      fillForm: async () => {
        const err = new Error("PORTAL_PERMISSION_PURPOSE_TARGET_NOT_READY");
        err.code = "PORTAL_PERMISSION_PURPOSE_TARGET_NOT_READY";
        throw err;
      },
      saveOnce: async () => {
        saveCalls += 1;
      },
      markEntered: async () => {
        throw new Error("markEntered must not run");
      },
      markPortalVerified: async () => {
        throw new Error("markPortalVerified must not run");
      },
    });
    assert(
      mapped.code === "PORTAL_PERMISSION_PURPOSE_TARGET_NOT_READY" && saveCalls === 0,
      "TARGET_NOT_READY permission: SaveData = 0",
    );
    assert(mapped.code !== "FILL_FORM_FAILED", "no generic FILL_FORM_FAILED for permission target failure");
    assert(mapped.runBegun === false && mapped.runId === resumeRunId, "no second run_begin; same run preserved");
  }

  // 6. shelf radio exists CSS-hidden with RegularAsPerClause => NOT ready
  {
    const perm = makeSelect("permissionPurpose", [makeOption("7", "Regular")]);
    const hidden = makeRadio("RegularAsPerClause", { hidden: true });
    const restore = installFakeDom(shelfDom(perm, [hidden], null));
    let code = null;
    try {
      await runFill({
        ...dependentPlan,
        fields: [
          { key: "permissionPurpose", fill: true, expected: "Regular" },
          { key: "shelfmonth", fill: true, expected: "RegularAsPerClause" },
        ],
      });
    } catch (error) {
      code = error.code || error.message;
    } finally {
      restore();
    }
    assert(
      code === "PORTAL_SHELFLIFE_TARGET_NOT_READY",
      "CSS-hidden RegularAsPerClause radio => TARGET_NOT_READY",
    );
  }

  // 7. CSS-hidden first, becomes ready later => waits then succeeds
  {
    const perm = makeSelect("permissionPurpose", [makeOption("7", "Regular")]);
    const shelf = makeRadio("RegularAsPerClause", { hidden: true });
    const upload = makeFileInput();
    const restore = installFakeDom(shelfDom(perm, [shelf], upload));
    try {
      setTimeout(() => {
        shelf.hidden = false;
        shelf.__display = "block";
        shelf.__visibility = "visible";
        shelf.offsetParent = {};
      }, 80);
      const result = await runFill(dependentPlan);
      assert(
        result.filled.includes("shelfmonth") && shelf.checked === true,
        "CSS-hidden first, becomes ready later: waits then succeeds",
      );
    } finally {
      restore();
    }
  }

  // 8. exactly one visible enabled RegularAsPerClause => succeeds
  {
    const perm = makeSelect("permissionPurpose", [makeOption("7", "Regular")]);
    const shelf = makeRadio("RegularAsPerClause");
    const upload = makeFileInput();
    const restore = installFakeDom(shelfDom(perm, [shelf], upload));
    try {
      const result = await runFill(dependentPlan);
      assert(
        result.filled.includes("shelfmonth") &&
          shelf.value === "RegularAsPerClause" &&
          shelf.checked === true,
        "exactly one visible enabled RegularAsPerClause => succeeds",
      );
    } finally {
      restore();
    }
  }

  // A. offsetParent null but CSS-ready exact radio => readiness passes (false-negative class)
  {
    const perm = makeSelect("permissionPurpose", [makeOption("7", "Regular")]);
    const shelf = makeRadio("RegularAsPerClause", {
      id: "regular",
      offsetParentNull: true,
      hidden: false,
      display: "block",
      visibility: "visible",
    });
    assert(shelf.offsetParent === null, "fixture A has offsetParent null");
    const upload = makeFileInput();
    const restore = installFakeDom(shelfDom(perm, [shelf], upload));
    try {
      const result = await runFill(dependentPlan);
      assert(
        result.filled.includes("shelfmonth") &&
          shelf.checked === true &&
          shelf.value === "RegularAsPerClause",
        "A: offsetParent-null but CSS-ready RegularAsPerClause passes and is checked",
      );
    } finally {
      restore();
    }
  }

  // C. exact target disabled => NOT_READY
  {
    const perm = makeSelect("permissionPurpose", [makeOption("7", "Regular")]);
    const shelf = makeRadio("RegularAsPerClause", { disabled: true });
    const restore = installFakeDom(shelfDom(perm, [shelf], null));
    let code = null;
    try {
      await runFill({
        ...dependentPlan,
        fields: [
          { key: "permissionPurpose", fill: true, expected: "Regular" },
          { key: "shelfmonth", fill: true, expected: "RegularAsPerClause" },
        ],
      });
    } catch (error) {
      code = error.code || error.message;
    } finally {
      restore();
    }
    assert(code === "PORTAL_SHELFLIFE_TARGET_NOT_READY", "C: disabled exact radio => NOT_READY");
    assert(shelf.checked !== true, "C: disabled exact radio is not selected");
  }

  // 9. duplicate visible exact radios => TARGET_AMBIGUOUS
  {
    const perm = makeSelect("permissionPurpose", [makeOption("7", "Regular")]);
    const a = makeRadio("RegularAsPerClause");
    const b = makeRadio("RegularAsPerClause");
    const restore = installFakeDom(shelfDom(perm, [a, b], null));
    let code = null;
    try {
      await runFill({
        ...dependentPlan,
        fields: [
          { key: "permissionPurpose", fill: true, expected: "Regular" },
          { key: "shelfmonth", fill: true, expected: "RegularAsPerClause" },
        ],
      });
    } catch (error) {
      code = error.code || error.message;
    } finally {
      restore();
    }
    assert(code === "PORTAL_SHELFLIFE_TARGET_AMBIGUOUS", "duplicate visible exact radios => TARGET_AMBIGUOUS");
  }

  // D2. two exact-value candidates, one ready + one not ready => still AMBIGUOUS
  {
    const perm = makeSelect("permissionPurpose", [makeOption("7", "Regular")]);
    const ready = makeRadio("RegularAsPerClause", { id: "regular" });
    const notReady = makeRadio("RegularAsPerClause", { id: "regular-hidden", hidden: true });
    const restore = installFakeDom(shelfDom(perm, [ready, notReady], null));
    let code = null;
    let msg = "";
    try {
      await runFill({
        ...dependentPlan,
        fields: [
          { key: "permissionPurpose", fill: true, expected: "Regular" },
          { key: "shelfmonth", fill: true, expected: "RegularAsPerClause" },
        ],
      });
    } catch (error) {
      code = error.code || error.message;
      msg = String(error && error.message || "");
    } finally {
      restore();
    }
    assert(
      code === "PORTAL_SHELFLIFE_TARGET_AMBIGUOUS",
      "D2: one-ready + one-not-ready exact duplicates => AMBIGUOUS",
    );
    assert(/exactValueCount=2/.test(msg), "D2: diagnostics report exactValueCount=2");
    assert(ready.checked !== true && notReady.checked !== true, "D2: neither duplicate selected");
  }

  // E. wrong governed value only (Applyforaccessofshelflife) => NOT_READY, never selected
  {
    const perm = makeSelect("permissionPurpose", [makeOption("7", "Regular")]);
    const wrong = makeRadio("Applyforaccessofshelflife", { id: "applyaccess" });
    const restore = installFakeDom(shelfDom(perm, [wrong], null));
    let code = null;
    try {
      await runFill({
        ...dependentPlan,
        fields: [
          { key: "permissionPurpose", fill: true, expected: "Regular" },
          { key: "shelfmonth", fill: true, expected: "RegularAsPerClause" },
        ],
      });
    } catch (error) {
      code = error.code || error.message;
    } finally {
      restore();
    }
    assert(code === "PORTAL_SHELFLIFE_TARGET_NOT_READY", "E: Applyforaccessofshelflife only => NOT_READY");
    assert(wrong.checked !== true, "E: Applyforaccessofshelflife never selected");
  }

  // K. one exact candidate becomes two during polling => AMBIGUOUS, never pick arbitrarily
  {
    const perm = makeSelect("permissionPurpose", [makeOption("7", "Regular")]);
    const first = makeRadio("RegularAsPerClause", { id: "regular", hidden: true });
    const radios = [first];
    const restore = installFakeDom(shelfDom(perm, radios, null));
    let code = null;
    try {
      setTimeout(() => {
        first.hidden = false;
        first.__display = "block";
        first.__visibility = "visible";
        radios.push(makeRadio("RegularAsPerClause", { id: "regular-dup" }));
      }, 80);
      await runFill({
        ...dependentPlan,
        fields: [
          { key: "permissionPurpose", fill: true, expected: "Regular" },
          { key: "shelfmonth", fill: true, expected: "RegularAsPerClause" },
        ],
      });
    } catch (error) {
      code = error.code || error.message;
    } finally {
      restore();
    }
    assert(
      code === "PORTAL_SHELFLIFE_TARGET_AMBIGUOUS",
      "K: exact candidate becomes duplicate during poll => AMBIGUOUS",
    );
    assert(first.checked !== true, "K: never picks the first candidate after ambiguity appears");
  }

  // J. scope isolation: Permission Purpose path unchanged; helper is radio-only
  {
    const permFnStart = fillSrc.indexOf("function waitForExactSelectOption");
    const radioReadyStart = fillSrc.indexOf("function isExactRadioTargetReady");
    assert(permFnStart >= 0 && radioReadyStart > permFnStart, "J: helper ordering intact");
    const permFnBody = fillSrc.slice(permFnStart, radioReadyStart);
    assert(
      !permFnBody.includes("isExactRadioTargetReady") && !/\.offsetParent\b/.test(permFnBody),
      "J: waitForExactSelectOption does not use shelf radio readiness helper or offsetParent",
    );
    assert(
      /waitForExactSelectOption\(\s*'#permissionPurpose',\s*permissionField\.expected/.test(fillSrc),
      "J: Permission Purpose still waits on #permissionPurpose with expected Regular label",
    );
  }

  // 10. exact visible shelf target never appears => TARGET_NOT_READY, SaveData = 0
  {
    const perm = makeSelect("permissionPurpose", [makeOption("7", "Regular")]);
    const restore = installFakeDom(shelfDom(perm, [], null));
    let code = null;
    try {
      await runFill({
        ...dependentPlan,
        fields: [
          { key: "permissionPurpose", fill: true, expected: "Regular" },
          { key: "shelfmonth", fill: true, expected: "RegularAsPerClause" },
        ],
      });
    } catch (error) {
      code = error.code || error.message;
    } finally {
      restore();
    }
    assert(
      code === "PORTAL_SHELFLIFE_TARGET_NOT_READY",
      "exact visible shelf target never appears => TARGET_NOT_READY",
    );
    let saveCalls = 0;
    const mapped = await executeProductDetailsResume(resumeBaseInput, {
      runResume: async () => ({ run_id: resumeRunId, workflow_row_version: 6 }),
      fillForm: async () => {
        const err = new Error("PORTAL_SHELFLIFE_TARGET_NOT_READY");
        err.code = "PORTAL_SHELFLIFE_TARGET_NOT_READY";
        throw err;
      },
      saveOnce: async () => {
        saveCalls += 1;
      },
    });
    assert(
      mapped.code === "PORTAL_SHELFLIFE_TARGET_NOT_READY" && saveCalls === 0,
      "shelf TARGET_NOT_READY: SaveData = 0",
    );
    assert(mapped.code !== "FILL_FORM_FAILED", "no generic FILL_FORM_FAILED for shelf target failure");
    assert(
      !String(mapped.message || "").includes("approvedCopy") && saveCalls === 0,
      "H: shelf NOT_READY never reaches SaveData / approved-copy continuation",
    );
  }

  // 11. legacy match-count messages map to structured codes
  {
    let saveCalls = 0;
    const legacyPerm = await executeProductDetailsResume(resumeBaseInput, {
      runResume: async () => ({ run_id: resumeRunId, workflow_row_version: 6 }),
      fillForm: async () => {
        throw new Error("permissionPurpose match count 0");
      },
      saveOnce: async () => {
        saveCalls += 1;
      },
    });
    assert(
      legacyPerm.code === "PORTAL_PERMISSION_PURPOSE_TARGET_NOT_READY" && saveCalls === 0,
      "legacy permissionPurpose match count 0 maps to TARGET_NOT_READY not FILL_FORM_FAILED",
    );
    saveCalls = 0;
    const legacyShelf = await executeProductDetailsResume(resumeBaseInput, {
      runResume: async () => ({ run_id: resumeRunId, workflow_row_version: 6 }),
      fillForm: async () => {
        throw new Error("shelfmonth match count 0 for RegularAsPerClause");
      },
      saveOnce: async () => {
        saveCalls += 1;
      },
    });
    assert(
      legacyShelf.code === "PORTAL_SHELFLIFE_TARGET_NOT_READY" && saveCalls === 0,
      "legacy shelfmonth match count 0 maps to TARGET_NOT_READY not FILL_FORM_FAILED",
    );
  }

  // 12. successful exact target readiness reaches FilePayload attachment stage
  {
    let attachmentStageReached = false;
    let saveCalls = 0;
    const result = await executeProductDetailsResume(resumeBaseInput, {
      runResume: async () => ({ run_id: resumeRunId, workflow_row_version: 6 }),
      fillForm: async () => {
        attachmentStageReached = true;
        return {
          filled: ["permissionPurpose", "shelfmonth"],
          approvedCopyProof: { applied: true, fileName: EXPECTED_APPROVED_COPY_NAME },
        };
      },
      saveOnce: async () => {
        saveCalls += 1;
        return {
          invoked: true,
          invokeCount: 1,
          httpOk: true,
          businessSuccess: true,
          portalProductId: "7788",
          hiddenIdBefore: null,
          hiddenIdAfter: "7788",
        };
      },
      markEntered: async () => ({ ok: true, workflow_row_version: 7 }),
      reread: async () => ({
        name: "Karpooradi Thailam",
        type: "1",
        categoryId: "10",
        subTypeId: "31",
        permissionPurpose: { label: "Regular", value: "7" },
        compositionTitle: "For 10 mL",
        disease: "Sandhirujah, Śōpham",
        indications: ["99"],
        drugs: "NO",
        remarks: GOVERNANCE_OVERRIDES.remarks,
        shelfmonth: GOVERNANCE_OVERRIDES.shelfmonth,
        attachmentFileName: EXPECTED_APPROVED_COPY_NAME,
      }),
      markPortalVerified: async () => ({ ok: true }),
    });
    assert(
      attachmentStageReached === true && saveCalls === 1,
      "successful exact target readiness reaches FilePayload attachment then SaveData once",
    );
    assert(result.runId === resumeRunId && result.runBegun !== true, "same existing run; no second run_begin");
  }
}

{
  let resumeRunBeginCalls = 0;
  let resumeRunResumeCalls = 0;
  let resumeSaveCalls = 0;
  let resumeMarkEnteredArgs = null;
  let resumeMarkPortalVerifiedArgs = null;
  const resumeHasRunBegin = await executeProductDetailsResume(resumeBaseInput, {
    runBegin: async () => {
      resumeRunBeginCalls += 1;
      return { run_id: resumeRunId };
    },
    runResume: async () => ({ run_id: resumeRunId, workflow_row_version: 7 }),
  });
  assert(resumeHasRunBegin.code === "RESUME_HAS_RUN_BEGIN", "runBegin adapter => RESUME_HAS_RUN_BEGIN");
  assert(resumeRunBeginCalls === 0, "runBegin never invoked when structurally refused");
  assert(resumeHasRunBegin.mutated === false, "RESUME_HAS_RUN_BEGIN does not mutate");

  const resumeDrift = await executeProductDetailsResume(
    {
      ...resumeBaseInput,
      finalContentHash: "drifted-after-start",
      activeRun: {
        ...resumeBaseInput.activeRun,
        start_content_hash: "hash-karpooradi-smoke-1",
      },
    },
    {
      runResume: async () => {
        throw new Error("must not resume on drift");
      },
    },
  );
  assert(resumeDrift.code === "CONTENT_HASH_DRIFT", "resume content hash drift before mutation");
  assert(resumeDrift.mutated === false, "hash drift resume does not mutate");

  const ambiguousDuplicate = blankListEvidence({
    totalCount: 2,
    rows: [{ name: "Karpooradi Thailam", id: "9001" }, { name: "Karpooradi Thailam", id: "9002" }],
  });
  let ambiguousMutated = false;
  const resumeAmbiguousExec = await executeProductDetailsResume(
    {
      ...resumeBaseInput,
      duplicateSearch: ambiguousDuplicate,
    },
    {
      runResume: async () => {
        ambiguousMutated = true;
        return { run_id: resumeRunId };
      },
      fillForm: async () => {
        ambiguousMutated = true;
      },
    },
  );
  assert(resumeAmbiguousExec.ok === false, "ambiguous duplicate blocks resume execute");
  assert(ambiguousMutated === false, "ambiguous duplicate execute does not mutate");

  const noAttachment = await executeProductDetailsResume(resumeBaseInput, {
    runResume: async () => ({ run_id: resumeRunId, workflow_row_version: 7 }),
    fillForm: async () => ({ ok: true }),
  });
  assert(
    noAttachment.code === "APPROVED_COPY_NOT_APPLIED",
    "fillForm without approved proof => APPROVED_COPY_NOT_APPLIED",
  );

  // Resume path also requires the trusted AMBIGUOUS marker before SAVE_AMBIGUOUS.
  {
    let resumeAmbSaves = 0;
    let resumeAmbEntered = 0;
    const resumeAmbAdapters = (markSaveAmbiguous) => ({
      runResume: async () => ({ run_id: resumeRunId, workflow_row_version: 6 }),
      fillForm: async () => ({
        filled: ["permissionPurpose"],
        approvedCopyProof: { applied: true, fileName: EXPECTED_APPROVED_COPY_NAME },
      }),
      saveOnce: async () => {
        resumeAmbSaves += 1;
        return {
          invoked: true,
          invokeCount: 1,
          httpOk: true,
          businessSuccess: null,
          portalProductId: null,
        };
      },
      markEntered: async () => {
        resumeAmbEntered += 1;
        return { ok: true, workflow_row_version: 7 };
      },
      ...(markSaveAmbiguous ? { markSaveAmbiguous } : {}),
    });

    const resumeMarkerCalls = [];
    const resumeAmb = await executeProductDetailsResume(
      resumeBaseInput,
      resumeAmbAdapters(async (args) => {
        resumeMarkerCalls.push(args);
        return { ok: true };
      }),
    );
    assert(resumeAmb.code === "SAVE_AMBIGUOUS", "resume ambiguous save stops");
    assert(resumeAmb.markerOk === true, "resume ambiguous save marks the run");
    assert(resumeMarkerCalls.length === 1, "resume marker called exactly once");
    assert(
      resumeMarkerCalls[0]?.runId === resumeRunId,
      "resume marker uses the existing server run_id",
    );
    assert(
      resumeMarkerCalls[0]?.saveEvidence?.outcome === "AMBIGUOUS",
      "resume marker evidence carries AMBIGUOUS outcome",
    );
    assert(resumeAmbSaves === 1, "resume ambiguous save does not retry SaveData");
    assert(resumeAmbEntered === 0, "resume ambiguous save never marks ENTERED");

    resumeAmbSaves = 0;
    resumeAmbEntered = 0;
    const resumeMarkerMissing = await executeProductDetailsResume(
      resumeBaseInput,
      resumeAmbAdapters(null),
    );
    assert(
      resumeMarkerMissing.code === "SAVE_AMBIGUOUS_MARKER_MISSING",
      "resume missing marker adapter fails closed",
    );
    assert(resumeAmbSaves === 1, "resume missing marker does not retry SaveData");
    assert(resumeAmbEntered === 0, "resume missing marker never marks ENTERED");
  }
  assert(noAttachment.runResumed === true, "run_resume may succeed before attachment proof fails");

  assert(
    filenameMatchesGoverned("WRONG_NAME.pdf") === false,
    "wrong approved copy name fails governed filename match",
  );

  resumeRunResumeCalls = 0;
  resumeSaveCalls = 0;
  resumeMarkEnteredArgs = null;
  resumeMarkPortalVerifiedArgs = null;
  const resumeSuccess = await executeProductDetailsResume(resumeBaseInput, {
    runResume: async (args) => {
      resumeRunResumeCalls += 1;
      assert(args.runId === resumeRunId, "runResume receives exact runId");
      return { run_id: resumeRunId, workflow_row_version: 7 };
    },
    fillForm: async () => ({
      ok: true,
      approvedCopyProof: { applied: true, fileName: EXPECTED_APPROVED_COPY_NAME },
    }),
    saveOnce: async () => {
      resumeSaveCalls += 1;
      return {
        invoked: true,
        invokeCount: 1,
        httpOk: true,
        businessSuccess: true,
        portalProductId: "7788",
        hiddenIdBefore: null,
        hiddenIdAfter: "7788",
      };
    },
    markEntered: async (args) => {
      resumeMarkEnteredArgs = args;
      return { ok: true, workflow_row_version: 8 };
    },
    reread: async () => ({
      name: "Karpooradi Thailam",
      type: "1",
      categoryId: "10",
      subTypeId: "31",
      permissionPurpose: { label: "Regular", value: "7" },
      compositionTitle: "For 10 mL",
      disease: "Sandhirujah, Śōpham",
      indications: ["99"],
      drugs: "NO",
      remarks: GOVERNANCE_OVERRIDES.remarks,
      shelfmonth: GOVERNANCE_OVERRIDES.shelfmonth,
      attachmentFileName: EXPECTED_APPROVED_COPY_NAME,
    }),
    markPortalVerified: async (args) => {
      resumeMarkPortalVerifiedArgs = args;
      return { ok: true };
    },
  });
  assert(resumeSuccess.ok === true, "CONTINUE resume path reaches PORTAL_VERIFIED");
  assert(resumeSuccess.code === "PORTAL_VERIFIED", "resume terminal code is PORTAL_VERIFIED");
  assert(resumeSuccess.compositionExecuted === false, "resume success never executes Composition");
  assert(resumeSuccess.submitProductExecuted === false, "resume success never executes submitProduct");
  assert(resumeSuccess.runBegun === false, "resume path never calls run_begin");
  assert(resumeSuccess.runResumed === true, "resume path reports runResumed");
  assert(resumeRunResumeCalls === 1, "runResume called exactly once");
  assert(resumeSaveCalls === 1, "resume CONTINUE calls saveOnce once");
  assert(resumeMarkEnteredArgs?.runId === resumeRunId, "markEntered uses same runId");
  assert(resumeMarkPortalVerifiedArgs?.runId === resumeRunId, "markPortalVerified uses same runId");
  assert(
    resumeMarkPortalVerifiedArgs?.expectedWorkflowRowVersion === 8,
    "Resume markPortalVerified uses ENTERED row version (not resume version 7)",
  );

  const exactOneDuplicate = blankListEvidence({
    totalCount: 1,
    rows: [
      {
        name: "Karpooradi Thailam",
        id: "9001",
        edit: '<input type="hidden" id="hid1" value="9001" />',
      },
    ],
  });
  let exactOneSaveCalls = 0;
  let exactOnePortalArgs = null;
  const exactOneResume = await executeProductDetailsResume(
    {
      ...resumeBaseInput,
      duplicateSearch: exactOneDuplicate,
    },
    {
      runResume: async () => ({ run_id: resumeRunId, workflow_row_version: 7 }),
      saveOnce: async () => {
        exactOneSaveCalls += 1;
        throw new Error("saveOnce must not run on EXACT_ONE reconcile");
      },
      markEntered: async () => ({ ok: true, workflow_row_version: 8 }),
      reread: async () => ({
        name: "Karpooradi Thailam",
        type: "1",
        categoryId: "10",
        subTypeId: "31",
        permissionPurpose: { label: "Regular", value: "7" },
        compositionTitle: "For 10 mL",
        disease: "Sandhirujah, Śōpham",
        indications: ["99"],
        drugs: "NO",
        remarks: GOVERNANCE_OVERRIDES.remarks,
        shelfmonth: GOVERNANCE_OVERRIDES.shelfmonth,
        attachmentFileName: EXPECTED_APPROVED_COPY_NAME,
      }),
      markPortalVerified: async (args) => {
        exactOnePortalArgs = args;
        return { ok: true };
      },
    },
  );
  assert(exactOneResume.ok === true, "EXACT_ONE reconcile can complete without Save");
  assert(exactOneSaveCalls === 0, "EXACT_ONE reconcile does not call saveOnce");
  assert(
    exactOnePortalArgs?.expectedWorkflowRowVersion === 8,
    "EXACT_ONE markPortalVerified uses ENTERED returned row version",
  );
}

const drift = await executeProductDetails(
  { ...successInput, finalContentHash: "drifted" },
  {
    runBegin: async () => {
      runBeginCalls += 1;
      return { run_id: "x" };
    },
  },
);
assert(drift.code === "CONTENT_HASH_DRIFT", "content hash drift refuses run_begin");
assert(drift.runBegun === false, "drift never begins run");

saveCalls = 0;
markFailedCalls = 0;
const saveFail = await executeProductDetails(successInput, {
  runBegin: async () => ({ run_id: "run-fail-1", workflow_row_version: 7 }),
  fillForm: async () => ({ ok: true }),
  saveOnce: async () => {
    saveCalls += 1;
    return {
      invoked: true,
      invokeCount: 1,
      httpOk: false,
      businessSuccess: false,
      portalProductId: null,
    };
  },
  markFailed: async () => {
    markFailedCalls += 1;
  },
});
assert(saveFail.ok === false, "Save failure stops");
assert(saveFail.inventedFailureRpcCalled === false, "no invented mark_failed RPC on Save failure");
assert(markFailedCalls === 0, "markFailed adapter never invoked by executor");
assert(saveCalls === 1, "failed Save still one-shot");
assert(saveFail.requiresReadOnlyReconciliation === true, "failure requires read-only reconcile");

const mismatch = await executeProductDetails(successInput, {
  runBegin: async () => ({ run_id: "run-mm-1", workflow_row_version: 7 }),
  fillForm: async () => ({ ok: true }),
  saveOnce: async () => ({
    invoked: true,
    invokeCount: 1,
    httpOk: true,
    businessSuccess: true,
    portalProductId: "7788",
    hiddenIdBefore: null,
    hiddenIdAfter: "7788",
  }),
  markEntered: async () => ({ ok: true, workflow_row_version: 8 }),
  reread: async () => ({
    name: "Wrong Name",
    type: "1",
    categoryId: "10",
    subTypeId: "31",
    permissionPurpose: { label: "Regular", value: "7" },
    compositionTitle: "For 10 mL",
    disease: "Sandhirujah, Śōpham",
    indications: ["99"],
    drugs: "NO",
    remarks: GOVERNANCE_OVERRIDES.remarks,
    shelfmonth: GOVERNANCE_OVERRIDES.shelfmonth,
    attachmentFileName: EXPECTED_APPROVED_COPY_NAME,
  }),
  markPortalVerified: async () => {
    throw new Error("should not mark portal verified on mismatch");
  },
});
assert(mismatch.code === "COMPARE_MISMATCH", "mismatch does not mark portal_verified");
assert(mismatch.compareResult?.overall === OVERALL_COMPARE.MISMATCH, "overall MISMATCH");

// --- ENTERED workflow row-version propagation regressions ---
{
  let startPortalArgs = null;
  let startPortalCalls = 0;
  const startRowPropagation = await executeProductDetails(
    { ...successInput, workflowRowVersion: 6 },
    {
      runBegin: async () => ({ run_id: "run-rv-start", workflow_row_version: 6 }),
      fillForm: async () => ({ ok: true }),
      saveOnce: async () => ({
        invoked: true,
        invokeCount: 1,
        httpOk: true,
        businessSuccess: true,
        portalProductId: "7788",
        hiddenIdBefore: null,
        hiddenIdAfter: "7788",
      }),
      markEntered: async () => ({ ok: true, workflow_row_version: 7 }),
      reread: async () => ({
        name: "Karpooradi Thailam",
        type: "1",
        categoryId: "10",
        subTypeId: "31",
        permissionPurpose: { label: "Regular", value: "7" },
        compositionTitle: "For 10 mL",
        disease: "Sandhirujah, Śōpham",
        indications: ["99"],
        drugs: "NO",
        remarks: GOVERNANCE_OVERRIDES.remarks,
        shelfmonth: GOVERNANCE_OVERRIDES.shelfmonth,
        attachmentFileName: EXPECTED_APPROVED_COPY_NAME,
      }),
      markPortalVerified: async (args) => {
        startPortalCalls += 1;
        startPortalArgs = args;
        return { ok: true };
      },
    },
  );
  assert(startRowPropagation.ok === true, "Start row-version regression reaches PORTAL_VERIFIED");
  assert(startPortalCalls === 1, "Start portal verified called once");
  assert(
    startPortalArgs?.expectedWorkflowRowVersion === 7,
    "Start: begin=6 entered=7 => portal verified receives 7",
  );

  let resumePortalArgs = null;
  const resumeRowPropagation = await executeProductDetailsResume(resumeBaseInput, {
    runResume: async () => ({ run_id: resumeRunId, workflow_row_version: 6 }),
    fillForm: async () => ({
      ok: true,
      approvedCopyProof: { applied: true, fileName: EXPECTED_APPROVED_COPY_NAME },
    }),
    saveOnce: async () => ({
      invoked: true,
      invokeCount: 1,
      httpOk: true,
      businessSuccess: true,
      portalProductId: "7788",
      hiddenIdBefore: null,
      hiddenIdAfter: "7788",
    }),
    markEntered: async () => ({ ok: true, workflow_row_version: 7 }),
    reread: async () => ({
      name: "Karpooradi Thailam",
      type: "1",
      categoryId: "10",
      subTypeId: "31",
      permissionPurpose: { label: "Regular", value: "7" },
      compositionTitle: "For 10 mL",
      disease: "Sandhirujah, Śōpham",
      indications: ["99"],
      drugs: "NO",
      remarks: GOVERNANCE_OVERRIDES.remarks,
      shelfmonth: GOVERNANCE_OVERRIDES.shelfmonth,
      attachmentFileName: EXPECTED_APPROVED_COPY_NAME,
    }),
    markPortalVerified: async (args) => {
      resumePortalArgs = args;
      return { ok: true };
    },
  });
  assert(resumeRowPropagation.ok === true, "Resume row-version regression reaches PORTAL_VERIFIED");
  assert(
    resumePortalArgs?.expectedWorkflowRowVersion === 7,
    "Resume: resume=6 entered=7 => portal verified receives 7",
  );
  assert(resumePortalArgs?.runId === resumeRunId, "Resume row-version path keeps same run_id");

  let missingVersionPortalCalls = 0;
  const missingEnteredVersion = await executeProductDetails(successInput, {
    runBegin: async () => ({ run_id: "run-rv-missing", workflow_row_version: 6 }),
    fillForm: async () => ({ ok: true }),
    saveOnce: async () => ({
      invoked: true,
      invokeCount: 1,
      httpOk: true,
      businessSuccess: true,
      portalProductId: "7788",
      hiddenIdBefore: null,
      hiddenIdAfter: "7788",
    }),
    markEntered: async () => ({ ok: true }),
    reread: async () => {
      throw new Error("reread must not run when ENTERED row version unproven");
    },
    markPortalVerified: async () => {
      missingVersionPortalCalls += 1;
      throw new Error("markPortalVerified must not run when ENTERED row version unproven");
    },
  });
  assert(
    missingEnteredVersion.code === "ENTERED_ROW_VERSION_UNPROVEN",
    "missing entered workflow row version fail-closes",
  );
  assert(missingVersionPortalCalls === 0, "missing entered version does not call markPortalVerified");

  const executorSrcRv = readFileSync(
    join(root, "electron/eaushadhi-worker/product-details-executor.js"),
    "utf8",
  );
  assert(
    !/workflow_row_version\s*\+\s*1|workflowRowVersion\s*\+\s*1/.test(executorSrcRv),
    "executor does not client-side +1 workflow row version",
  );
  assert(
    executorSrcRv.includes("ENTERED_ROW_VERSION_UNPROVEN"),
    "executor defines ENTERED_ROW_VERSION_UNPROVEN fail-closed code",
  );
  assert(
    executorSrcRv.includes("extractEnteredWorkflowRowVersion"),
    "executor uses extractEnteredWorkflowRowVersion helper",
  );
}

const compareMatch = compareProductDetailsReread(
  {
    name: "Karpooradi Thailam",
    type: "1",
    categoryId: "10",
    subTypeId: "31",
    permissionPurpose: { label: "Regular", value: "7" },
    compositionTitle: "For 10 mL",
    disease: "Sandhirujah, Śōpham",
    indications: ["99"],
    drugs: "NO",
    remarks: GOVERNANCE_OVERRIDES.remarks,
    shelfmonth: GOVERNANCE_OVERRIDES.shelfmonth,
    attachmentFileName: EXPECTED_APPROVED_COPY_NAME,
  },
  {
    name: "Karpooradi Thailam",
    type: "1",
    categoryId: "10",
    subTypeId: "31",
    permissionPurpose: { label: "Regular", value: "7" },
    compositionTitle: "For 10 mL",
    disease: "Sandhirujah, Śōpham",
    indications: ["99"],
    drugs: "NO",
    remarks: GOVERNANCE_OVERRIDES.remarks,
    shelfmonth: GOVERNANCE_OVERRIDES.shelfmonth,
    attachmentFileName: null,
    attachmentRereadUnavailable: true,
  },
  { approvedCopyRereadUnavailable: true },
);
assert(compareMatch.overall === OVERALL_COMPARE.MATCH, "14. remarks/shelfmonth compare on reread MATCH");
assert(toMarkPortalVerifiedReport(compareMatch).equal === true, "portal_verified report equal");

{
  const evidence = {
    source: "GetproductDataUpdate_response",
    responseValue: null,
    domCheckedValue: null,
    responseMonth: -1,
    domMonth: "-1",
  };
  const special = compareProductDetailsReread(
    { name: "Karpooradi Thailam", type: "1", categoryId: "10", subTypeId: "31", shelfmonth: "RegularAsPerClause", indications: [], drugs: "NO" },
    { name: "Karpooradi Thailam", type: "1", categoryId: "10", subTypeId: "31", shelfmonth: null, indications: [], drugs: "NO" },
    { trustedShelfmonthRereadUnavailable: true, trustedShelfmonthEvidence: evidence },
  );
  assert(special.equal === false, "trusted unavailable compare remains truthfully equal=false");
  assert(
    special.overall === OVERALL_COMPARE.MATCH_WITH_TRUSTED_UNAVAILABLE &&
      special.verificationAcceptable === true,
    "trusted unavailable compare has distinct acceptable overall result",
  );
  const report = toMarkPortalVerifiedReport(special);
  const shelfItem = report.items.find((item) => item.path === "shelfmonth");
  assert(
    report.equal === false &&
      report.overall === "MATCH_WITH_TRUSTED_UNAVAILABLE" &&
      shelfItem?.result === "PORTAL_REREAD_UNAVAILABLE_TRUSTED" &&
      JSON.stringify(shelfItem.evidence) === JSON.stringify(evidence),
    "mark report preserves the special result and exact bounded evidence",
  );
  const strict = compareProductDetailsReread(
    { name: "Karpooradi Thailam", type: "1", categoryId: "10", subTypeId: "31", shelfmonth: "RegularAsPerClause", indications: [], drugs: "NO" },
    { name: "Karpooradi Thailam", type: "1", categoryId: "10", subTypeId: "31", shelfmonth: null, indications: [], drugs: "NO" },
  );
  assert(
    strict.overall === OVERALL_COMPARE.MISMATCH && strict.verificationAcceptable === false,
    "default shelfmonth compare remains strict",
  );
}

{
  const expected = {
    name: "Karpooradi Thailam",
    type: "1",
    categoryId: "10",
    subTypeId: "31",
    indications: ["99", "101"],
    drugs: "NO",
  };
  const reordered = compareProductDetailsReread(expected, {
    name: "Karpooradi Thailam",
    type: "1",
    categoryId: "10",
    subTypeId: "31",
    indications: ["101", "99"],
    indicationLabels: ["Different display label", "Another label"],
    drugs: "NO",
  });
  assert(reordered.overall === OVERALL_COMPARE.MATCH, "indication values compare as an order-independent exact set");
  assert(
    reordered.items.find((item) => item.path === "indications")?.normalization_applied ===
      "exact_portal_value_set_sorted",
    "indication compare reports exact portal-value set normalization",
  );
  const labelInsteadOfValue = compareProductDetailsReread(expected, {
    name: "Karpooradi Thailam",
    type: "1",
    categoryId: "10",
    subTypeId: "31",
    indications: ["Different display label", "Another label"],
    drugs: "NO",
  });
  assert(
    labelInsteadOfValue.overall === OVERALL_COMPARE.MISMATCH,
    "indication labels cannot satisfy the retained portal-value contract",
  );
}

{
  const unsafeItems = Array.from({ length: 16 }, (_, index) => ({
    path: index === 0 ? "indications" : "remarks",
    expected:
      index === 0
        ? Array.from({ length: 20 }, (_unused, i) => String(i))
        : index === 4
          ? "x".repeat(400)
          : `expected-${index}`,
    actual:
      index === 1
        ? "<script>alert(1)</script>"
        : index === 2
          ? "https://example.invalid/secret"
          : index === 3
            ? "C:\\Users\\person\\secret.pdf"
            : { nested: { secret: "must not escape" } },
    result: "MISMATCH",
  }));
  unsafeItems.push({ path: "candidateId", expected: "x", actual: "y", result: "MISMATCH" });
  unsafeItems.push({ path: "remarks", expected: "x", actual: "x", result: "MATCH" });
  const bounded = sanitizeRecoveryCompareMismatches({ items: unsafeItems });
  assert(bounded.length === 12, "recovery mismatch diagnostics are capped at 12 items");
  assert(
    bounded.every(
      (item) =>
        JSON.stringify(Object.keys(item).sort()) ===
        JSON.stringify(["actual", "expected", "path", "result"]),
    ),
    "recovery mismatch diagnostics expose only bounded contract keys",
  );
  assert(bounded[0].expected.length === 12, "recovery mismatch arrays are capped at 12 values");
  assert(
    bounded[4].expected.length === 257 && bounded[4].expected.endsWith("…"),
    "recovery mismatch strings are truncated to the bounded display limit",
  );
  assert(
    bounded[1].actual === "[REDACTED]" &&
      bounded[2].actual === "[REDACTED]" &&
      bounded[3].actual === "[REDACTED]",
    "recovery mismatch diagnostics redact HTML, URLs, and absolute paths",
  );
  assert(
    bounded.slice(4).every((item) => item.actual === "[UNAVAILABLE]"),
    "recovery mismatch diagnostics do not expose arbitrary nested objects",
  );
  assert(!bounded.some((item) => item.path === "candidateId"), "non-whitelisted mismatch paths are omitted");
  assert(bounded.every((item) => item.result !== "MATCH"), "recovery diagnostics include non-MATCH items only");
}

{
  const emptyFileInput = compareProductDetailsReread(
    {
      name: "Karpooradi Thailam",
      type: "120",
      categoryId: "278",
      subTypeId: "274",
      drugs: "NO",
      attachmentFileName: EXPECTED_APPROVED_COPY_NAME,
    },
    {
      name: "Karpooradi Thailam",
      type: "120",
      categoryId: "278",
      subTypeId: "274",
      drugs: "NO",
      indications: [],
      attachmentFileName: null,
      attachmentRereadUnavailable: true,
    },
    { approvedCopyRereadUnavailable: true },
  );
  assert(
    emptyFileInput.overall === OVERALL_COMPARE.MATCH,
    "approved-copy reread unavailable does not false-fail MATCH",
  );
  const attachItem = emptyFileInput.items.find((i) => i.path === "attachment.fileName");
  assert(
    attachItem?.normalization_applied === "fill_time_proven_reread_unavailable",
    "approved-copy marked fill-time proven when reread unavailable",
  );
}

assert(
  CHANNELS.PRODUCT_DETAILS_PREVIEW === "eaushadhi-worker:product-details-preview",
  "preview IPC channel exists",
);
assert(
  CHANNELS.PRODUCT_DETAILS_START === "eaushadhi-worker:product-details-start",
  "start IPC channel exists",
);
assert(
  !Object.values(CHANNELS).some((name) => /evaluate|execute|run-script/i.test(name)),
  "no generic evaluate IPC",
);

const indexSrc = readFileSync(join(root, "electron/eaushadhi-worker/index.js"), "utf8");
assert(
  PRODUCT_DETAILS_LIVE_ARM.enabled === true && isProductDetailsLiveArmedFor(262) === true,
  "Phase B live arm is enabled for product 262",
);
assert(
  indexSrc.includes("isProductDetailsLiveArmedFor") &&
    indexSrc.includes("buildProductDetailsLiveAdapters"),
  "index wires live arm gate and adapter builder",
);
assert(!indexSrc.includes("rpc_eaushadhi_worker_run_begin"), "index source does not embed run_begin RPC name");
assert(!/mark_entered|mark_portal_verified/.test(indexSrc), "index source does not embed mark_* RPC names");
assert(indexSrc.includes("runTrustedProductDetailsPreview"), "preview uses trusted orchestration");
assert(indexSrc.includes("runTrustedProductDetailsStart"), "start uses trusted orchestration");
assert(
  indexSrc.includes("reconcileAmbiguousSaveProductDetailsExecution") &&
    indexSrc.includes("runTrustedAmbiguousSaveReconcile"),
  "index exposes reconcileAmbiguousSaveProductDetailsExecution via trusted orchestration",
);
assert(
  indexSrc.includes("rebasePortalProjectionProductDetailsExecution") &&
    indexSrc.includes("runTrustedPortalProjectionRebase"),
  "index exposes rebasePortalProjectionProductDetailsExecution via trusted orchestration",
);
assert(
  !/mark_save_ambiguous|rebase_portal_projection/.test(indexSrc),
  "index source does not embed reconcile/rebase RPC names",
);
{
  const reconcileWrapper = indexSrc.slice(
    indexSrc.indexOf("async function reconcileAmbiguousSaveProductDetailsExecution"),
    indexSrc.indexOf("async function requireViewPermission"),
  );
  assert(
    (reconcileWrapper.match(/sanitizeRendererCommand\(rawOptions\)/g) || []).length === 3,
    "reconcile, rebase, and exact-one recovery wrappers all sanitize renderer options",
  );
  assert(
    !/rawOptions\./.test(reconcileWrapper) && !/\.\.\.rawOptions/.test(reconcileWrapper),
    "reconcile/rebase/recovery wrappers never read raw renderer options directly",
  );
  assert(
    reconcileWrapper.includes("recoverAmbiguousSaveExactOneProductDetailsExecution") &&
      reconcileWrapper.includes("runTrustedAmbiguousSaveExactOneRecovery"),
    "index exposes recoverAmbiguousSaveExactOneProductDetailsExecution via trusted orchestration",
  );
}
assert(indexSrc.includes("resolveApprovedProductCopyFile"), "index wires trusted approved-copy resolver");
assert(!indexSrc.includes("evidence?.approved_product_copy_present === true"), "index no longer treats metadata alone as resolved");
assert(!indexSrc.includes("options.adapters"), "index does not accept renderer adapters");
assert(!indexSrc.includes("options.content"), "index does not accept renderer content");
assert(!indexSrc.includes("source-analyzer"), "executor wiring does not touch source-analyzer");
assert(
  !require("fs")
    .readFileSync(join(root, "electron/eaushadhi-worker/product-details-trusted.js"), "utf8")
    .includes("window.LoadProductDataforLegacy("),
  "trusted duplicate path never calls window.LoadProductDataforLegacy(",
);

const trustedSrc = readFileSync(
  join(root, "electron/eaushadhi-worker/product-details-trusted.js"),
  "utf8",
);
assert(trustedSrc.includes("LIVE_EXECUTION_NOT_ARMED"), "trusted start returns LIVE_EXECUTION_NOT_ARMED");
assert(trustedSrc.includes("fieldGovernanceOverrides"), "trusted module names override key to reject");
assert(trustedSrc.includes("RENDERER_FORBIDDEN_OPTION_KEYS"), "forbidden renderer keys are listed");

const ipcSrc = readFileSync(join(root, "electron/eaushadhi-worker/ipc.js"), "utf8");
assert(
  ipcSrc.includes("userConfirmed: payload?.userConfirmed === true"),
  "IPC start forwards only userConfirmed",
);
assert(
  ipcSrc.includes("PRODUCT_DETAILS_RESUME") || ipcSrc.includes("product-details-resume"),
  "IPC defines PRODUCT_DETAILS_RESUME channel",
);
assert(
  /product-details-resume[\s\S]*userConfirmed: payload\?\.userConfirmed === true/.test(ipcSrc),
  "IPC resume forwards only userConfirmed",
);
assert(
  /product-details-preview[\s\S]*previewProductDetailsExecution\(productId, accessToken, \{\}\)/.test(
    ipcSrc,
  ),
  "IPC preview forwards empty options object",
);
assert(
  CHANNELS.PRODUCT_DETAILS_RECONCILE_AMBIGUOUS ===
    "eaushadhi-worker:product-details-reconcile-ambiguous",
  "IPC defines PRODUCT_DETAILS_RECONCILE_AMBIGUOUS channel",
);
assert(
  CHANNELS.PRODUCT_DETAILS_REBASE_PORTAL === "eaushadhi-worker:product-details-rebase-portal",
  "IPC defines PRODUCT_DETAILS_REBASE_PORTAL channel",
);
assert(
  /reconcileAmbiguousSaveProductDetailsExecution\(productId, accessToken, \{\s*userConfirmed: payload\?\.userConfirmed === true,/.test(
    ipcSrc,
  ),
  "IPC reconcile forwards only userConfirmed",
);
assert(
  /rebasePortalProjectionProductDetailsExecution\(productId, accessToken, \{\s*userConfirmed: payload\?\.userConfirmed === true,/.test(
    ipcSrc,
  ),
  "IPC rebase forwards only userConfirmed",
);

const preloadSrc = readFileSync(join(root, "preload.js"), "utf8");
assert(preloadSrc.includes("previewProductDetails:"), "preload exposes previewProductDetails");
assert(preloadSrc.includes("startProductDetails:"), "preload exposes startProductDetails");
assert(preloadSrc.includes("resumeProductDetails:"), "preload exposes resumeProductDetails");
assert(
  preloadSrc.includes("reconcileAmbiguousSaveProductDetails:"),
  "preload exposes reconcileAmbiguousSaveProductDetails",
);
assert(
  preloadSrc.includes("rebasePortalProjectionProductDetails:"),
  "preload exposes rebasePortalProjectionProductDetails",
);
assert(
  /reconcileAmbiguousSaveProductDetails:[\s\S]*?userConfirmed: options\?\.userConfirmed === true/.test(
    preloadSrc,
  ),
  "preload reconcile forwards only explicit userConfirmed",
);
assert(
  /rebasePortalProjectionProductDetails:[\s\S]*?userConfirmed: options\?\.userConfirmed === true/.test(
    preloadSrc,
  ),
  "preload rebase forwards only explicit userConfirmed",
);
{
  // Preload must forward productId / accessToken / userConfirmed only.
  const reconcileBlock = preloadSrc.slice(
    preloadSrc.indexOf("reconcileAmbiguousSaveProductDetails:"),
    preloadSrc.indexOf("previewComposition:"),
  );
  assert(
    !/(runId|run_id|contentHash|workflowRowVersion|duplicateSearch|saveEvidence|reconciliationEvidence|save_outcome)/.test(
      reconcileBlock,
    ),
    "preload reconcile/rebase forward no governance or evidence fields",
  );
}
assert(
  preloadSrc.includes("userConfirmed: options?.userConfirmed === true"),
  "preload start sends only userConfirmed",
);
assert(
  /resumeProductDetails:[\s\S]*userConfirmed: options\?\.userConfirmed === true/.test(preloadSrc),
  "preload resume sends only userConfirmed",
);
assert(!preloadSrc.includes("...(options"), "preload does not spread renderer options");
assert(!/evaluate\s*:/.test(preloadSrc), "preload does not expose evaluate");

const controlSrc = readFileSync(join(root, "public/shared/js/eaushadhi-review-control.js"), "utf8");
assert(controlSrc.includes("Start Product Details"), "Review UI has Start Product Details");
assert(controlSrc.includes("btnWorkerProductDetailsResume"), "Review UI has Resume Product Details button");
assert(controlSrc.includes("productDetailsConfirmBackdrop"), "Review UI has productDetailsConfirm modal");
assert(controlSrc.includes("resumeWorkerProductDetails"), "Review UI imports resumeWorkerProductDetails");
{
  const startFn = controlSrc.slice(
    controlSrc.indexOf("async function submitWorkerProductDetailsStart"),
    controlSrc.indexOf("async function submitWorkerProductDetailsResume"),
  );
  assert(
    !startFn.includes("window.confirm"),
    "Start flow does not use window.confirm",
  );
}
assert(controlSrc.includes("will NOT add Composition"), "warning mentions no Composition");
assert(!controlSrc.includes("submitProduct"), "UI does not reference submitProduct");
assert(!/Enter Product/.test(controlSrc), "UI does not expose Enter Product");
assert(
  !controlSrc.includes("contentHash: state.workerProductDetailsPreview"),
  "UI does not send preview contentHash on Start",
);
assert(
  !controlSrc.includes("entryStatus: state.queueRow"),
  "UI does not send queue entryStatus on Preview",
);

const {
  sanitizeRendererCommand,
  RENDERER_FORBIDDEN_OPTION_KEYS,
  runTrustedProductDetailsPreview,
  runTrustedProductDetailsStart,
  collectAuthoritativeProductDetailsContext,
  buildTrustedExecutorInput,
} = require(join(root, "electron/eaushadhi-worker/product-details-trusted.js"));

const malicious = {
  content: baseContent({
    details: {
      portal_remarks: "hacked",
      portal_shelfmonth_route: "RegularAsPerClause",
    },
  }),
  remarks: "hacked",
  portal_remarks: "hacked",
  shelfmonth: "Applyforaccessofshelflife",
  portal_shelfmonth_route: "Applyforaccessofshelflife",
  contentHash: "forged-hash",
  workflowRowVersion: 999,
  entryStatus: "NOT_STARTED",
  reviewStatus: "VERIFIED",
  classificationVerified: true,
  isReadyForEntry: true,
  duplicateSearch: noneDuplicate,
  pageState: readyPage,
  permissionOptions: [{ label: "Regular", value: "7" }],
  fieldGovernanceOverrides: GOVERNANCE_OVERRIDES,
  adapters: {
    runBegin: async () => {
      throw new Error("renderer adapter must never run");
    },
  },
  userConfirmed: true,
};
const sanitized = sanitizeRendererCommand(malicious);
assert(sanitized.userConfirmed === true, "sanitize keeps userConfirmed");
const rendererShelfmonthFlag = sanitizeRendererCommand({
  userConfirmed: true,
  allowTrustedShelfmonthUnavailable: true,
});
assert(
  !Object.hasOwn(rendererShelfmonthFlag, "allowTrustedShelfmonthUnavailable"),
  "renderer cannot arm trusted shelfmonth reread-unavailable mode",
);
const resumeSpoof = sanitizeRendererCommand({
  run_id: resumeRunId,
  workflowRowVersion: 999,
  contentHash: "forged-hash",
  userConfirmed: true,
});
assert(resumeSpoof.forbiddenPresent.includes("run_id"), "sanitize strips run_id");
assert(
  resumeSpoof.forbiddenPresent.includes("workflowRowVersion"),
  "sanitize strips workflowRowVersion",
);
assert(resumeSpoof.forbiddenPresent.includes("contentHash"), "sanitize strips contentHash");
assert(
  sanitized.forbiddenPresent.includes("content") &&
    sanitized.forbiddenPresent.includes("adapters") &&
    sanitized.forbiddenPresent.includes("fieldGovernanceOverrides") &&
    sanitized.forbiddenPresent.includes("portal_remarks") &&
    sanitized.forbiddenPresent.includes("portal_shelfmonth_route") &&
    sanitized.forbiddenPresent.includes("remarks") &&
    sanitized.forbiddenPresent.includes("shelfmonth"),
  "15. renderer spoof cannot override remarks/shelfmonth",
);
assert(
  RENDERER_FORBIDDEN_OPTION_KEYS.includes("duplicateSearch") &&
    RENDERER_FORBIDDEN_OPTION_KEYS.includes("pageState"),
  "forbidden key list covers duplicateSearch and pageState",
);

const noOverrideExec = await executeProductDetails(
  {
    ...successInput,
    fieldGovernanceOverrides: GOVERNANCE_OVERRIDES,
    allowTestFieldGovernanceOverrides: false,
  },
  {
    runBegin: async () => {
      throw new Error("must not begin when overrides stripped");
    },
  },
);
assert(
  noOverrideExec.ok === false && noOverrideExec.code === "FIELD_GOVERNANCE_INCOMPLETE",
  "production execute ignores fieldGovernanceOverrides without test flag",
);

let mutatingRpcNames = [];
let permissionEditFlags = [];
let saveDataCalls = 0;
const authoritativeContent = baseContent({
  entry_status: "NOT_STARTED",
  product: {
    portal_product_name: "Karpooradi Thailam",
    canonical_product_name: "Karpooradi Thailam",
    review_status: "VERIFIED",
  },
  classification: {
    review_status: "VERIFIED",
    is_verified: true,
    product_type: { portal_option_value: "1", label: "Ayurveda" },
    product_category: { portal_option_value: "10", label: "Thailam" },
    product_subtype: { portal_option_value: "31", label: "-" },
  },
  is_ready_for_entry: true,
});

function makeTrustedDeps(overrides = {}) {
  return {
    productId: 262,
    liveArmed: false,
    page: {
      evaluate: async (fn, arg) => {
        if (typeof fn === "function" && fn.constructor.name === "AsyncFunction") {
          return blankListEvidence();
        }
        const result = fn(arg);
        if (result && result.origin) return { ...readyPage, ...result, workerState: undefined };
        if (Array.isArray(result)) return [{ label: "Regular", value: "7" }];
        return result;
      },
    },
    callRpc: async (name, args) => {
      mutatingRpcNames.push(name);
      if (name === "rpc_eaushadhi_require_permission") {
        permissionEditFlags.push(args?.p_edit);
        return { ok: true };
      }
      if (name === "rpc_eaushadhi_worker_preflight") {
        return {
          workflow_row_version: 7,
          entry_status: "NOT_STARTED",
          is_ready_for_entry: true,
          review_status: "VERIFIED",
          eligible: true,
          composition_review_complete: true,
          classification_review_complete: true,
          dossier_ready: true,
          open_blockers: 0,
          open_portal_issues: 0,
          active_run_count: 0,
          active_run: null,
          portal_product_ref: null,
        };
      }
      if (name === "rpc_eaushadhi_worker_content_get") {
        assert(args.p_product_id === 262, "content_get uses product 262");
        return authoritativeContent;
      }
      throw new Error(`unexpected rpc ${name}`);
    },
    getWorkerState: () => "READY",
    measurePageState: async () => ({ ok: true, pageState: readyPage }),
    searchDuplicates: async () => ({ ok: true, searchResponse: noneDuplicate }),
    enumeratePermissionOptions: async () => ({
      ok: true,
      options: [{ label: "Regular", value: "7" }],
    }),
    resolveApprovedCopy: async () => ({ ok: true }),
    buildAdapters: async () => {
      throw new Error("adapters must not build while disarmed");
    },
    ...overrides,
  };
}

mutatingRpcNames = [];
permissionEditFlags = [];
const trustedPreview = await runTrustedProductDetailsPreview(makeTrustedDeps());
assert(trustedPreview.liveArmed === false, "trusted preview reports liveArmed false");
assert(
  trustedPreview.preview?.startEnabled !== true,
  "trusted preview keeps Start disabled while disarmed / incomplete governance",
);
assert(
  (trustedPreview.preview?.blockers || []).includes("FIELD_GOVERNANCE_INCOMPLETE") ||
    trustedPreview.code === "FIELD_GOVERNANCE_INCOMPLETE" ||
    (trustedPreview.fieldGate && trustedPreview.fieldGate.ok === false),
  "authoritative preview still surfaces required-field blockers",
);
assert(
  mutatingRpcNames.every(
    (n) =>
      n === "rpc_eaushadhi_require_permission" ||
      n === "rpc_eaushadhi_worker_preflight" ||
      n === "rpc_eaushadhi_worker_content_get",
  ),
  "trusted preview only uses read-only RPCs",
);
assert(!mutatingRpcNames.includes("rpc_eaushadhi_worker_run_begin"), "preview never run_begin");
assert(
  permissionEditFlags.length >= 1 && permissionEditFlags.every((v) => v === false),
  "Preview permission RPC uses p_edit=false",
);

{
  const { computeResumeSourceReady } = require(join(
    root,
    "electron/eaushadhi-worker/product-details-trusted.js",
  ));
  assert(
    computeResumeSourceReady({
      reviewStatus: "VERIFIED",
      compositionReviewComplete: true,
      classificationReviewComplete: true,
      dossierReady: true,
      openBlockers: 0,
      openPortalIssues: 0,
    }) === true,
    "computeResumeSourceReady true when source gates pass",
  );
  assert(
    computeResumeSourceReady({
      reviewStatus: "VERIFIED",
      compositionReviewComplete: true,
      classificationReviewComplete: true,
      dossierReady: true,
      openBlockers: 0,
      openPortalIssues: 0,
      // entry_status / is_ready_for_entry intentionally absent
    }) === true,
    "computeResumeSourceReady ignores is_ready_for_entry / entry_status",
  );

  mutatingRpcNames = [];
  const inProgressContent = baseContent({
    entry_status: "IN_PROGRESS",
    product: {
      portal_product_name: "Karpooradi Thailam",
      canonical_product_name: "Karpooradi Thailam",
      review_status: "VERIFIED",
    },
    classification: {
      review_status: "VERIFIED",
      is_verified: true,
      product_type: { portal_option_value: "1", label: "Ayurveda" },
      product_category: { portal_option_value: "10", label: "Thailam" },
      product_subtype: { portal_option_value: "31", label: "-" },
    },
    details: {
      portal_remarks: GOVERNANCE_OVERRIDES.remarks,
      portal_shelfmonth_route: GOVERNANCE_OVERRIDES.shelfmonth,
    },
    is_ready_for_entry: false,
  });
  const resumePreview = await runTrustedProductDetailsPreview(
    makeTrustedDeps({
      liveArmed: true,
      callRpc: async (name, args) => {
        mutatingRpcNames.push(name);
        if (name === "rpc_eaushadhi_require_permission") return { ok: true };
        if (name === "rpc_eaushadhi_worker_preflight") {
          return {
            workflow_row_version: 6,
            entry_status: "IN_PROGRESS",
            is_ready_for_entry: false,
            review_status: "VERIFIED",
            eligible: false,
            composition_review_complete: true,
            classification_review_complete: true,
            dossier_ready: true,
            open_blockers: 0,
            open_portal_issues: 0,
            active_run_count: 1,
            active_run: {
              run_id: resumeRunId,
              run_status: "RUNNING",
              start_content_hash: "hash-karpooradi-smoke-1",
              start_payload_hash: "payload-1",
              current_workflow_row_version: 6,
              portal_product_ref: null,
              started_at: "2026-09-19T00:00:00Z",
            },
            portal_product_ref: null,
          };
        }
        if (name === "rpc_eaushadhi_worker_content_get") {
          return {
            ...inProgressContent,
            content_hash: "hash-karpooradi-smoke-1",
          };
        }
        throw new Error(`unexpected rpc ${name}`);
      },
      resolveApprovedCopy: async () => ({
        ok: true,
        localPath: "C:\\tmp\\EAUSHADHI_P0262_KARPOORADI_THAILAM_APPROVED_PRODUCT_COPY_V01.pdf",
        fileName: EXPECTED_APPROVED_COPY_NAME,
      }),
    }),
  );
  assert(
    resumePreview.code === "RESUME_PREFLIGHT_PASS",
    "IN_PROGRESS + isReadyForEntry=false => RESUME_PREFLIGHT_PASS (not ENTRY_NOT_STARTABLE)",
  );
  assert(resumePreview.ok === true, "resume preview ok is true");
  assert(resumePreview.preview?.startEnabled !== true, "resume preview keeps Start disabled");
  assert(resumePreview.preview?.resumeEnabled === true, "resume preview enables Resume");
  assert(
    String(resumePreview.message || "").includes("Interrupted") ||
      String(resumePreview.preview?.resumeMessage || "").includes("Interrupted"),
    "resume preview exposes interrupted-run human message",
  );
  assert(!mutatingRpcNames.includes("rpc_eaushadhi_worker_run_begin"), "resume preview never run_begin");
}

const forgedPreview = await runTrustedProductDetailsPreview({
  ...makeTrustedDeps({ requireEditPermission: true }),
  content: { forged: true },
  reviewStatus: "VERIFIED",
  fieldGovernanceOverrides: GOVERNANCE_OVERRIDES,
  p_edit: true,
  requireEditPermission: true,
});
assert(
  forgedPreview.authority?.requireEditPermission === false ||
    forgedPreview.fieldGate?.ok === false ||
    (forgedPreview.preview?.blockers || []).includes("FIELD_GOVERNANCE_INCOMPLETE"),
  "renderer-style requireEditPermission cannot force preview into edit mode",
);
permissionEditFlags = [];
await runTrustedProductDetailsPreview(
  makeTrustedDeps({ requireEditPermission: true, p_edit: true }),
);
assert(
  permissionEditFlags.every((v) => v === false),
  "renderer cannot override preview p_edit to true via deps",
);
assert(
  forgedPreview.fieldGate?.ok === false ||
    (forgedPreview.preview?.blockers || []).includes("FIELD_GOVERNANCE_INCOMPLETE"),
  "renderer-style overrides cannot clear remarks/country/month blockers via trusted preview",
);

mutatingRpcNames = [];
permissionEditFlags = [];
saveDataCalls = 0;
const trustedStart = await runTrustedProductDetailsStart(makeTrustedDeps(), {
  userConfirmed: true,
  ...malicious,
  requireEditPermission: false,
  p_edit: false,
});
assert(trustedStart.code === "LIVE_EXECUTION_NOT_ARMED", "trusted start remains disarmed");
assert(trustedStart.runBegun !== true, "disarmed start never begins run");
assert(trustedStart.inventedFailureRpcCalled === false, "disarmed start invents no failure RPC");
assert(!mutatingRpcNames.includes("rpc_eaushadhi_worker_run_begin"), "start never run_begin while disarmed");
assert(saveDataCalls === 0, "no SaveData while disarmed");
assert(
  permissionEditFlags.length >= 1 && permissionEditFlags.every((v) => v === true),
  "Start permission RPC uses p_edit=true",
);
assert(trustedStart.requireEditPermission === true, "start result records requireEditPermission true");
assert(
  RENDERER_FORBIDDEN_OPTION_KEYS.includes("requireEditPermission") &&
    RENDERER_FORBIDDEN_OPTION_KEYS.includes("p_edit"),
  "renderer cannot supply requireEditPermission/p_edit through sanitize allowlist",
);

{
  let beginCalls = 0;
  permissionEditFlags = [];
  const denied = await runTrustedProductDetailsStart(
    makeTrustedDeps({
      liveArmed: true,
      callRpc: async (name, args) => {
        mutatingRpcNames.push(name);
        if (name === "rpc_eaushadhi_require_permission") {
          permissionEditFlags.push(args?.p_edit);
          throw new Error("edit permission denied");
        }
        throw new Error(`unexpected rpc ${name}`);
      },
      buildAdapters: async () => ({
        runBegin: async () => {
          beginCalls += 1;
          return { run_id: "should-not-run" };
        },
      }),
    }),
    { userConfirmed: true },
  );
  assert(denied.code === "PERMISSION_DENIED", "denied edit permission blocks Start");
  assert(denied.runBegun !== true, "edit denial never begins run");
  assert(beginCalls === 0, "no run_begin after edit-permission denial");
  assert(
    permissionEditFlags.length === 1 && permissionEditFlags[0] === true,
    "denied Start still requested p_edit=true",
  );
  assert(!mutatingRpcNames.includes("rpc_eaushadhi_worker_run_begin"), "edit denial never calls run_begin RPC");
}

const missingAuthority = await collectAuthoritativeProductDetailsContext({
  productId: 262,
  callRpc: async (name) => {
    if (name === "rpc_eaushadhi_require_permission") return { ok: true };
    if (name === "rpc_eaushadhi_worker_preflight") return {};
    throw new Error("should stop before content_get without version");
  },
  getWorkerState: () => "READY",
});
assert(
  missingAuthority.ok === false && missingAuthority.code === "AUTHORITATIVE_EVIDENCE_MISSING",
  "unknown/missing governance fails closed",
);

const authorityOk = await collectAuthoritativeProductDetailsContext(makeTrustedDeps());
assert(authorityOk.ok === true, "authoritative collection succeeds with trusted deps");

{
  const depsNoResolver = makeTrustedDeps();
  delete depsNoResolver.resolveApprovedCopy;
  const blocked = await collectAuthoritativeProductDetailsContext(depsNoResolver);
  assert(
    blocked.ok === false && (blocked.missing || []).includes("approved_copy_resolver"),
    "metadata present but resolver missing is blocked",
  );
}

{
  const depsFail = makeTrustedDeps({
    resolveApprovedCopy: async () => ({ ok: false, code: "APPROVED_COPY_DOWNLOAD_FAILED" }),
  });
  const blocked = await collectAuthoritativeProductDetailsContext(depsFail);
  assert(
    blocked.ok === false && (blocked.missing || []).includes("approved_copy"),
    "metadata present but resolver fails is blocked",
  );
}

{
  const depsOk = makeTrustedDeps({
    resolveApprovedCopy: async () => ({
      ok: true,
      localPath: join(root, ".tmp-smoke-userdata", "resolved.pdf"),
      fileName: EXPECTED_APPROVED_COPY_NAME,
    }),
  });
  const ok = await collectAuthoritativeProductDetailsContext(depsOk);
  assert(ok.ok === true && ok.approvedResolved === true, "successful trusted resolver sets approvedResolved");
}
const trustedInput = buildTrustedExecutorInput(authorityOk, { userConfirmed: true });
assert(
  !Object.prototype.hasOwnProperty.call(trustedInput, "fieldGovernanceOverrides") ||
    trustedInput.allowTestFieldGovernanceOverrides === false,
  "trusted executor input does not enable governance overrides",
);
assert(trustedInput.authorityMode === true, "trusted executor input is authorityMode");
assert(trustedInput.reviewStatus === "VERIFIED", "reviewStatus comes from server content/preflight");
assert(trustedInput.classificationVerified === true, "classificationVerified is explicit true");
assert(trustedInput.isReadyForEntry === true, "isReadyForEntry is explicit true");
assert(trustedInput.entryStatus === "NOT_STARTED", "entryStatus is explicit from server");

const unknownGov = assessProductDetailsPreflight({
  productId: 262,
  content: baseContent(),
  contentHash: "x",
  authorityMode: true,
  // intentionally omit review/classification/ready/entry/page/duplicate
});
assert(
  unknownGov.code === "ENTRY_STATUS_UNKNOWN" ||
    unknownGov.code === "WORKFLOW_STATUS_UNKNOWN" ||
    unknownGov.code === "PAGE_STATE_UNKNOWN" ||
    unknownGov.code === "DUPLICATE_SEARCH_UNKNOWN",
  "authorityMode does not default-true VERIFIED/READY/NOT_STARTED",
);

// --- Preview controlled-page wiring + stage-failure hardening ---
{
  const depsFnMatch = indexSrc.match(
    /function buildProductDetailsTrustedDeps\([\s\S]*?\n  \}/,
  );
  assert(Boolean(depsFnMatch), "buildProductDetailsTrustedDeps function present");
  const depsFn = depsFnMatch[0];
  assert(depsFn.includes("const activePage = controlledPage"), "deps snapshot controlledPage as activePage");
  assert(!/\bpage\s*\|\|\s*null/.test(depsFn), "deps do not reference undeclared bare page || null");
  assert(!/measureConnectedPageState\(\{\s*page\s*,/.test(depsFn), "measurePageState does not pass bare page");
  assert(!/runLiveDuplicateSearch\(\s*page\s*,/.test(depsFn), "searchDuplicates does not pass bare page");
  assert(
    !/enumerateLivePermissionOptions\(\s*page\s*\)/.test(depsFn),
    "enumeratePermissionOptions does not pass bare page",
  );
  assert(depsFn.includes("page: activePage"), "deps page property uses activePage");
  assert(
    depsFn.includes("measureConnectedPageState({ page: activePage, workerState })"),
    "measurePageState wires activePage",
  );
  assert(
    depsFn.includes("runLiveDuplicateSearch(activePage, searchTerm)"),
    "searchDuplicates wires activePage",
  );
  assert(
    depsFn.includes("enumerateLivePermissionOptions(activePage)"),
    "enumeratePermissionOptions wires activePage",
  );
  assert(indexSrc.includes("PRODUCT_DETAILS_PREVIEW_FAILED"), "preview outer boundary code present");
  assert(
    indexSrc.includes('phase: "product-details-preview"'),
    "preview unexpected failures log product-details-preview phase",
  );
}

{
  const diagCalls = [];
  const pageProbeFail = await runTrustedProductDetailsPreview(
    makeTrustedDeps({
      measurePageState: async () => {
        throw new Error("evaluate boom secret-token-xyz");
      },
      reportPreviewStageFailure: (payload) => {
        diagCalls.push(payload);
      },
    }),
  );
  assert(pageProbeFail.code === "PAGE_PROBE_FAILED", "page-state probe throw => PAGE_PROBE_FAILED");
  assert(pageProbeFail.preview?.startEnabled !== true, "page probe failure keeps Start disabled");
  assert(diagCalls.length === 1, "page probe diagnostic callback invoked once");
  assert(
    diagCalls[0]?.stage === "page_state" && diagCalls[0]?.code === "PAGE_PROBE_FAILED",
    "page probe diagnostic receives stage/code",
  );
  assert(
    !JSON.stringify(pageProbeFail).includes("secret-token-xyz"),
    "page probe failure does not leak raw exception text",
  );
  assert(pageProbeFail.liveArmed === false, "page probe failure reports liveArmed false");
}

{
  const diagCalls = [];
  const dupFail = await runTrustedProductDetailsPreview(
    makeTrustedDeps({
      searchDuplicates: async () => {
        throw new Error("duplicate evaluate boom bearer abc");
      },
      reportPreviewStageFailure: (payload) => {
        diagCalls.push(payload);
      },
    }),
  );
  assert(dupFail.code === "DUPLICATE_SEARCH_FAILED", "duplicate-search throw => DUPLICATE_SEARCH_FAILED");
  assert(dupFail.preview?.startEnabled !== true, "duplicate search failure keeps Start disabled");
  assert(diagCalls.length === 1, "duplicate search diagnostic callback invoked once");
  assert(
    diagCalls[0]?.stage === "duplicate_search" &&
      diagCalls[0]?.code === "DUPLICATE_SEARCH_FAILED",
    "duplicate search diagnostic receives stage/code",
  );
  assert(
    !JSON.stringify(dupFail).includes("bearer abc"),
    "duplicate search failure does not leak raw exception text",
  );
}

{
  const diagCalls = [];
  const permFail = await runTrustedProductDetailsPreview(
    makeTrustedDeps({
      enumeratePermissionOptions: async () => {
        throw new Error("permission evaluate boom");
      },
      reportPreviewStageFailure: (payload) => {
        diagCalls.push(payload);
      },
    }),
  );
  assert(
    permFail.code === "PERMISSION_OPTIONS_FAILED",
    "permission enumeration throw => PERMISSION_OPTIONS_FAILED",
  );
  assert(permFail.preview?.startEnabled !== true, "permission options failure keeps Start disabled");
  assert(diagCalls.length === 1, "permission options diagnostic callback invoked once");
  assert(
    diagCalls[0]?.stage === "permission_options" &&
      diagCalls[0]?.code === "PERMISSION_OPTIONS_FAILED",
    "permission options diagnostic receives stage/code",
  );
}

{
  const diagCalls = [];
  const copyThrow = await runTrustedProductDetailsPreview(
    makeTrustedDeps({
      resolveApprovedCopy: async () => {
        throw new Error("resolver explode signedUrl=https://evil/x");
      },
      reportPreviewStageFailure: (payload) => {
        diagCalls.push(payload);
      },
    }),
  );
  assert(
    copyThrow.code === "APPROVED_COPY_RESOLUTION_FAILED",
    "approved-copy resolver throw => APPROVED_COPY_RESOLUTION_FAILED",
  );
  assert(copyThrow.preview?.startEnabled !== true, "approved-copy throw keeps Start disabled");
  assert(diagCalls.length === 1, "approved-copy diagnostic callback invoked once");
  assert(
    diagCalls[0]?.stage === "approved_copy" &&
      diagCalls[0]?.code === "APPROVED_COPY_RESOLUTION_FAILED",
    "approved-copy diagnostic receives stage/code",
  );
  assert(
    !JSON.stringify(copyThrow).includes("signedUrl") &&
      !JSON.stringify(copyThrow).includes("https://evil"),
    "approved-copy throw does not leak signed URL",
  );
}

{
  const diagThrowPreview = await runTrustedProductDetailsPreview(
    makeTrustedDeps({
      measurePageState: async () => {
        throw new Error("probe still fails");
      },
      reportPreviewStageFailure: () => {
        throw new Error("diagnostic callback must not break preview");
      },
    }),
  );
  assert(
    diagThrowPreview.code === "PAGE_PROBE_FAILED",
    "diagnostic callback throw still returns PAGE_PROBE_FAILED",
  );
  assert(
    diagThrowPreview.preview?.startEnabled !== true,
    "diagnostic callback throw keeps Start disabled",
  );
}

{
  assert(
    RENDERER_FORBIDDEN_OPTION_KEYS.includes("reportPreviewStageFailure"),
    "reportPreviewStageFailure is renderer-forbidden",
  );
  const forgedDiag = sanitizeRendererCommand({
    reportPreviewStageFailure: () => {
      throw new Error("renderer must never inject diagnostics");
    },
    userConfirmed: true,
  });
  assert(
    forgedDiag.forbiddenPresent.includes("reportPreviewStageFailure"),
    "sanitize marks reportPreviewStageFailure as forbidden",
  );
  assert(
    !Object.prototype.hasOwnProperty.call(forgedDiag, "reportPreviewStageFailure"),
    "sanitize does not forward reportPreviewStageFailure",
  );
  assert(
    indexSrc.includes("reportPreviewStageFailure:") &&
      indexSrc.includes('phase: "product-details-preview"'),
    "index wires trusted reportPreviewStageFailure into deps only",
  );
  assert(
    /product-details-preview[\s\S]*previewProductDetailsExecution\(productId, accessToken, \{\}\)/.test(
      ipcSrc,
    ),
    "IPC preview still forwards empty options (no diagnostic callback from renderer)",
  );
}

{
  const copyReturnFail = await runTrustedProductDetailsPreview(
    makeTrustedDeps({
      resolveApprovedCopy: async () => ({
        ok: false,
        code: "APPROVED_COPY_DOWNLOAD_FAILED",
        message: "Approved copy download HTTP 403.",
      }),
    }),
  );
  assert(
    copyReturnFail.code === "AUTHORITATIVE_EVIDENCE_MISSING" &&
      (copyReturnFail.missing || []).includes("approved_copy"),
    "structured resolver {ok:false} keeps AUTHORITATIVE_EVIDENCE_MISSING semantics",
  );
  assert(
    copyReturnFail.code !== "APPROVED_COPY_RESOLUTION_FAILED",
    "structured resolver return is not remapped to APPROVED_COPY_RESOLUTION_FAILED",
  );
}

{
  const fs = require("fs");
  const origMkdir = fs.mkdirSync;
  fs.mkdirSync = () => {
    throw new Error("EACCES /secret/user/path/approved-cache");
  };
  let cacheFail;
  try {
    cacheFail = await resolveApprovedProductCopyFile({
      productId: 262,
      accessToken: "tok",
      userDataPath: join(root, ".tmp-smoke-userdata"),
      evidence: {
        approved_product_copy_present: true,
        original_file_name: EXPECTED_APPROVED_COPY_NAME,
      },
      callRpc: async () => ({
        original_file_name: EXPECTED_APPROVED_COPY_NAME,
        storage_bucket: "eaushadhi-evidence",
        storage_path: "p/ok.pdf",
      }),
    });
  } finally {
    fs.mkdirSync = origMkdir;
  }
  assert(
    cacheFail.ok === false && cacheFail.code === "APPROVED_COPY_CACHE_FAILED",
    "approved-copy cache mkdir failure => APPROVED_COPY_CACHE_FAILED",
  );
  assert(
    !JSON.stringify(cacheFail).includes("/secret/user/path") &&
      !JSON.stringify(cacheFail).includes("EACCES"),
    "approved-copy cache failure does not expose filesystem details",
  );
}

{
  const { createEaushadhiWorker } = require(join(root, "electron/eaushadhi-worker/index.js"));
  const worker = createEaushadhiWorker({
    getUserDataPath: () => join(root, ".tmp-smoke-userdata"),
    // Factory rpcCall signature matches callWorkerRpc(accessToken, name, args).
    callRpc: async (_accessToken, name) => {
      if (name === "rpc_eaushadhi_require_permission") return { ok: true };
      if (name === "rpc_eaushadhi_worker_preflight") {
        return {
          workflow_row_version: 7,
          entry_status: "NOT_STARTED",
          is_ready_for_entry: true,
          review_status: "VERIFIED",
        };
      }
      if (name === "rpc_eaushadhi_worker_content_get") {
        // Proxy throws on post-await property access. `then` must be undefined so
        // await does not treat the result as a thenable inside the RPC try/catch.
        return new Proxy(
          {},
          {
            get(_target, prop) {
              if (prop === "then") return undefined;
              throw new Error("unexpected-secret-token-xyz bearer leak");
            },
          },
        );
      }
      throw new Error(`unexpected rpc ${name}`);
    },
  });
  const outer = await worker.previewProductDetailsExecution(262, "a".repeat(20));
  assert(
    outer.code === "PRODUCT_DETAILS_PREVIEW_FAILED",
    "unexpected outer preview failure => PRODUCT_DETAILS_PREVIEW_FAILED",
  );
  assert(outer.message === "Product Details preview failed in the worker.", "outer preview uses safe message");
  assert(outer.preview?.startEnabled === false, "outer preview failure keeps Start disabled");
  assert(
    Array.isArray(outer.preview?.blockers) &&
      outer.preview.blockers.includes("PRODUCT_DETAILS_PREVIEW_FAILED"),
    "outer preview blockers include PRODUCT_DETAILS_PREVIEW_FAILED",
  );
  assert(
    !JSON.stringify(outer).includes("secret-token") &&
      !JSON.stringify(outer).includes("bearer leak") &&
      outer.message !== "Worker IPC failed.",
    "outer preview failure is not generic Worker IPC failed and leaks no secrets",
  );
}

{
  mutatingRpcNames = [];
  const validPreview = await runTrustedProductDetailsPreview(makeTrustedDeps());
  assert(validPreview.liveArmed === false, "valid trusted preview keeps liveArmed false");
  assert(
    validPreview.code === "FIELD_GOVERNANCE_INCOMPLETE" ||
      validPreview.ok === false ||
      (validPreview.preview?.blockers || []).includes("FIELD_GOVERNANCE_INCOMPLETE") ||
      (validPreview.preview?.blockers || []).includes("LIVE_EXECUTION_NOT_ARMED"),
    "valid trusted preview still reaches normal assessment",
  );
  assert(
    !mutatingRpcNames.includes("rpc_eaushadhi_worker_run_begin") &&
      !mutatingRpcNames.includes("rpc_eaushadhi_worker_mark_entered") &&
      !mutatingRpcNames.includes("rpc_eaushadhi_worker_mark_portal_verified"),
    "Preview never calls run_begin / mark_entered / mark_portal_verified",
  );
}

{
  const forgedAuthority = await runTrustedProductDetailsPreview({
    ...makeTrustedDeps(),
    content: baseContent({
      details: {
        portal_remarks: "forged-remarks",
        portal_shelfmonth_route: "RegularAsPerClause",
      },
    }),
    reviewStatus: "VERIFIED",
    classificationVerified: true,
    isReadyForEntry: true,
    fieldGovernanceOverrides: GOVERNANCE_OVERRIDES,
    pageState: readyPage,
    duplicateSearch: noneDuplicate,
  });
  assert(
    forgedAuthority.fieldGate?.ok === false ||
      (forgedAuthority.preview?.blockers || []).includes("FIELD_GOVERNANCE_INCOMPLETE") ||
      forgedAuthority.code === "FIELD_GOVERNANCE_INCOMPLETE",
    "renderer-supplied authority keys remain ignored on trusted preview",
  );
}

const concurrentFirst = mutex.runExclusive(async () => {
  await new Promise((r) => setTimeout(r, 40));
  return "a";
});
await new Promise((r) => setTimeout(r, 5));
const concurrentSecond = await mutex.runExclusive(async () => "b");
const concurrentFirstResult = await concurrentFirst;
assert(concurrentFirstResult === "a", "save mutex first caller runs");
assert(concurrentSecond?.code === "SAVE_MUTEX_BUSY", "save mutex blocks concurrent execution");

// --- Phase B live arm (pilot list) focused coverage ---
{
  assert(
    PRODUCT_DETAILS_LIVE_ARM.productIds === undefined,
    "the arm has no built-in product list",
  );
  assert(FIRST_CONTROLLED_PRODUCT_ID === 262, "FIRST_CONTROLLED_PRODUCT_ID remains 262");
  assert(isProductDetailsLiveArmedFor(999) === true && isProductDetailsLiveArmedFor(0) === false, "a second product is armed too; the server decides readiness");
  assert(isProductDetailsLiveArmedFor(262) === true, "262 is armed when enabled=true");

  let adapterBuildOk = false;
  let adapterBuildError = null;
  try {
    const adapters = buildProductDetailsLiveAdapters({
      page: { evaluate: async () => null, $: async () => null },
      authority: { productId: 262 },
      callRpc: async () => {
        throw new Error("adapter construction must not call portal/RPC");
      },
    });
    adapterBuildOk =
      adapters &&
      typeof adapters.runBegin === "function" &&
      typeof adapters.fillForm === "function" &&
      typeof adapters.saveOnce === "function" &&
      typeof adapters.markEntered === "function" &&
      typeof adapters.reread === "function" &&
      typeof adapters.markPortalVerified === "function";
  } catch (error) {
    adapterBuildError = error;
  }
  assert(adapterBuildOk === true && adapterBuildError == null, "live adapters construct under offline mocks when armed");
  assert(adapterBuildError == null, "no portal call is made during adapter-construction test");

  {
    const adapters = buildProductDetailsLiveAdapters({
      page: {
        evaluate: async () => ({
          ok: false,
          reason: "SHELFMONTH_REREAD_UNPROVEN",
          portalProductId: "must-not-escape",
          hiddenId: "must-not-escape",
          rawResponse: { token: "must-not-escape" },
          shelfmonthEvidence: {
            source: "forged-source",
            responseValue: null,
            domCheckedValue: "RegularAsPerClause",
            responseMonth: -1,
            domMonth: "-1",
            extra: "must-not-escape",
          },
        }),
        $: async () => null,
      },
      authority: { productId: 262 },
      callRpc: async () => {
        throw new Error("structured reread failure must not call RPC");
      },
    });
    let structuredError = null;
    try {
      await adapters.reread({ portalProductId: "9001" });
    } catch (error) {
      structuredError = error;
    }
    assert(
      structuredError?.code === "SHELFMONTH_REREAD_UNPROVEN",
      "live adapter preserves structured shelfmonth reread failure code",
    );
    assert(
      JSON.stringify(Object.keys(structuredError?.shelfmonthEvidence || {}).sort()) ===
        JSON.stringify(["domCheckedValue", "domMonth", "responseMonth", "responseValue", "source"]),
      "live adapter propagates bounded shelfmonth evidence only",
    );
    assert(
      !Object.hasOwn(structuredError || {}, "portalProductId") &&
        !Object.hasOwn(structuredError || {}, "hiddenId") &&
        !JSON.stringify(structuredError?.shelfmonthEvidence).includes("must-not-escape"),
      "structured adapter error carries no raw reread result or identifiers",
    );
  }

  const liveAdapterSrc = readFileSync(
    join(root, "electron/eaushadhi-worker/product-details-live-adapters.js"),
    "utf8",
  );
  assert(liveAdapterSrc.includes(RUN_BEGIN_RPC), "live adapters declare run_begin RPC");
  assert(liveAdapterSrc.includes(MARK_ENTERED_RPC), "live adapters declare mark_entered RPC");
  assert(liveAdapterSrc.includes(MARK_PORTAL_VERIFIED_RPC), "live adapters declare mark_portal_verified RPC");
  assert(liveAdapterSrc.includes('mode === "resume"'), "live adapters branch on resume mode");
  assert(/if \(mode === "resume"\)[\s\S]*runResume/.test(liveAdapterSrc), "resume mode exposes runResume");
  assert(liveAdapterSrc.includes("APPROVED_COPY_NOT_APPLIED"), "fillForm enforces APPROVED_COPY_NOT_APPLIED");
  assert(
    !/setInputFiles\(\s*localPath\s*\)/.test(liveAdapterSrc),
    "live adapters no longer path-mode setInputFiles(localPath)",
  );
  assert(
    liveAdapterSrc.includes("prepareApprovedCopyFilePayload") &&
      liveAdapterSrc.includes("uploadAttachment_set_filepayload"),
    "live adapters apply approved copy via FilePayload",
  );
  assert(liveAdapterSrc.includes("GetproductDataUpdate"), "reread uses GetproductDataUpdate");
  assert(!/submitProduct\s*\(/.test(liveAdapterSrc), "live adapters never call submitProduct(");
  assert(!/composition/i.test(liveAdapterSrc) || liveAdapterSrc.includes("compositionTitle"), "no Composition mutation adapter");
  assert(createInPageRereadScript().includes("GetproductDataUpdate"), "reread script names GetproductDataUpdate");
  assert(createInPageSaveOnceScript().includes("window.SaveData"), "save script uses page-native SaveData");
  assert(!createInPageSaveOnceScript().includes("http.request"), "save script is not Node HTTP");

  const parsedOk = parseSaveProductDataBusiness({
    status: "1",
    message: "Saved",
    id: "99001",
  });
  assert(parsedOk.businessSuccess === true && parsedOk.portalProductId === "99001", "business success + response id parsed");

  const parsedFail = parseSaveProductDataBusiness({
    status: "0",
    message: "Something went wrong",
  });
  assert(parsedFail.businessFailure === true, "business failure parsed from status 0");

  const noId = classifySaveOutcome({
    invoked: true,
    invokeCount: 1,
    httpOk: true,
    businessSuccess: true,
    portalProductId: null,
    hiddenIdBefore: null,
    hiddenIdAfter: null,
  });
  assert(noId.outcome === SAVE_OUTCOME.AMBIGUOUS, "business success without portal id is not SUCCESS");

  const httpOnly = classifySaveOutcome({
    invoked: true,
    invokeCount: 1,
    httpOk: true,
    businessSuccess: null,
    portalProductId: null,
  });
  assert(httpOnly.outcome === SAVE_OUTCOME.AMBIGUOUS, "HTTP success without business success is not ENTERED-eligible");

  const bizFail = classifySaveOutcome({
    invoked: true,
    invokeCount: 1,
    httpOk: true,
    businessSuccess: false,
    businessFailure: true,
    portalProductId: null,
  });
  assert(bizFail.outcome === SAVE_OUTCOME.FAILURE, "portal business failure classified FAILURE");

  const joint = classifySaveOutcome({
    invoked: true,
    invokeCount: 1,
    httpOk: true,
    businessSuccess: true,
    portalProductId: "88001",
    hiddenIdBefore: null,
    hiddenIdAfter: "88001",
  });
  assert(joint.outcome === SAVE_OUTCOME.SUCCESS, "business success + proven id => SUCCESS");

  let markEnteredCalls = 0;
  const noPortalIdRun = await executeProductDetails(successInput, {
    runBegin: async () => ({ run_id: "run-noid-1", workflow_row_version: 7 }),
    fillForm: async () => ({ ok: true }),
    saveOnce: async () => ({
      invoked: true,
      invokeCount: 1,
      httpOk: true,
      businessSuccess: true,
      portalProductId: null,
      hiddenIdBefore: "STALE-PREEXISTING",
      hiddenIdAfter: "STALE-PREEXISTING",
    }),
    markEntered: async () => {
      markEnteredCalls += 1;
    },
  });
  assert(noPortalIdRun.ok === false, "stale hidden id does not complete");
  assert(markEnteredCalls === 0, "stale hidden id never marks ENTERED");
  assert(noPortalIdRun.requiresReadOnlyReconciliation === true, "missing portal id requires reconcile");

  markEnteredCalls = 0;
  let fakeIdMarkerCalls = [];
  const fakeInternalId = await executeProductDetails(successInput, {
    runBegin: async () => ({ run_id: "run-fake-262", workflow_row_version: 7 }),
    fillForm: async () => ({ ok: true }),
    saveOnce: async () => ({
      invoked: true,
      invokeCount: 1,
      httpOk: true,
      businessSuccess: true,
      portalProductId: "262",
      hiddenIdBefore: null,
      hiddenIdAfter: "262",
    }),
    markSaveAmbiguous: async (args) => {
      fakeIdMarkerCalls.push(args);
      return { ok: true };
    },
    markEntered: async () => {
      markEnteredCalls += 1;
    },
  });
  assert(
    fakeInternalId.code === "SAVE_AMBIGUOUS" || fakeInternalId.code === "PORTAL_ID_UNPROVEN",
    "internal product id 262 cannot satisfy portal id",
  );
  assert(markEnteredCalls === 0, "renderer/internal 262 id never marks ENTERED");

  let saveRetry = 0;
  let ambMarkerCalls = [];
  const ambiguousOrder = [];
  const ambSave = await executeProductDetails(successInput, {
    runBegin: async () => ({ run_id: "run-amb-1", workflow_row_version: 7 }),
    fillForm: async () => {
      ambiguousOrder.push("fill-complete");
      return { ok: true };
    },
    saveOnce: async () => {
      ambiguousOrder.push("save-once");
      saveRetry += 1;
      return {
        invoked: true,
        invokeCount: 1,
        httpOk: true,
        businessSuccess: null,
        portalProductId: null,
        hiddenIdBefore: null,
        hiddenIdAfter: null,
      };
    },
    markSaveAmbiguous: async (args) => {
      ambiguousOrder.push("ambiguous-evidence");
      ambMarkerCalls.push(args);
      return { ok: true };
    },
  });
  assert(ambSave.code === "SAVE_AMBIGUOUS", "ambiguous save stops");
  assert(saveRetry === 1, "ambiguous save does not retry SaveData");
  assert(ambSave.requiresReadOnlyReconciliation === true, "ambiguous save requires reconcile");
  assert(ambSave.markerOk === true, "ambiguous save reports marker written");
  assert(ambSave.lastSaveOutcome === "AMBIGUOUS", "ambiguous save reports lastSaveOutcome");
  assert(
    ambiguousOrder.join(",") === "fill-complete,save-once,ambiguous-evidence",
    "fill completes before SaveData and ambiguous evidence is created only afterward",
  );

  // AMBIGUOUS marker: trusted ids only, exactly once, bounded evidence.
  assert(ambMarkerCalls.length === 1, "markSaveAmbiguous called exactly once");
  {
    const call = ambMarkerCalls[0] || {};
    assert(call.runId === "run-amb-1", "marker uses server run_id from run_begin");
    assert(
      call.expectedWorkflowRowVersion === 7,
      "marker uses trusted workflow row version",
    );
    assert(
      call.expectedContentHash === "hash-karpooradi-smoke-1",
      "marker uses trusted content hash",
    );
    const evidence = call.saveEvidence || {};
    assert(evidence.outcome === "AMBIGUOUS", "marker evidence carries AMBIGUOUS outcome");
    assert(typeof evidence.reason === "string" && evidence.reason.length > 0, "marker evidence carries classifier reason");
    assert(evidence.invokeCount === 1, "marker evidence carries invokeCount");
    assert(evidence.httpOk === true, "marker evidence carries httpOk category");
    const evidenceKeys = Object.keys(evidence);
    assert(
      !evidenceKeys.some((k) => /html|cookie|token|body|header|response/i.test(k)),
      "marker evidence carries no html/cookie/token/body fields",
    );
    assert(
      !/<|document\.|Set-Cookie|Bearer /i.test(JSON.stringify(evidence)),
      "marker evidence has no markup, cookie or bearer material",
    );
  }

  // Missing marker adapter is fail-closed: never reported as plain SAVE_AMBIGUOUS.
  let noMarkerSaves = 0;
  let noMarkerEntered = 0;
  const missingMarker = await executeProductDetails(successInput, {
    runBegin: async () => ({ run_id: "run-amb-missing", workflow_row_version: 7 }),
    fillForm: async () => ({ ok: true }),
    saveOnce: async () => {
      noMarkerSaves += 1;
      return {
        invoked: true,
        invokeCount: 1,
        httpOk: true,
        businessSuccess: null,
        portalProductId: null,
      };
    },
    markEntered: async () => {
      noMarkerEntered += 1;
    },
  });
  assert(
    missingMarker.code === "SAVE_AMBIGUOUS_MARKER_MISSING",
    "missing markSaveAmbiguous adapter fails closed",
  );
  assert(missingMarker.markerOk === false, "missing marker reports markerOk false");
  assert(noMarkerSaves === 1, "missing marker never retries SaveData");
  assert(noMarkerEntered === 0, "missing marker never marks ENTERED");
  assert(
    missingMarker.requiresReadOnlyReconciliation === true,
    "missing marker requires read-only reconcile",
  );
  assert(
    missingMarker.inventedFailureRpcCalled === false,
    "missing marker invents no failure RPC",
  );

  // Marker failure is fail-closed with no SaveData retry and no ENTERED.
  let failMarkerSaves = 0;
  let failMarkerEntered = 0;
  let failMarkerCalls = 0;
  const markerFailed = await executeProductDetails(successInput, {
    runBegin: async () => ({ run_id: "run-amb-fail", workflow_row_version: 7 }),
    fillForm: async () => ({ ok: true }),
    saveOnce: async () => {
      failMarkerSaves += 1;
      return {
        invoked: true,
        invokeCount: 1,
        httpOk: true,
        businessSuccess: null,
        portalProductId: null,
      };
    },
    markSaveAmbiguous: async () => {
      failMarkerCalls += 1;
      throw new Error("mark_save_ambiguous rejected");
    },
    markEntered: async () => {
      failMarkerEntered += 1;
    },
  });
  assert(
    markerFailed.code === "SAVE_AMBIGUOUS_MARKER_FAILED",
    "marker throw => SAVE_AMBIGUOUS_MARKER_FAILED",
  );
  assert(failMarkerCalls === 1, "failed marker is not retried");
  assert(failMarkerSaves === 1, "marker failure never retries SaveData");
  assert(failMarkerEntered === 0, "marker failure never marks ENTERED");
  assert(markerFailed.markerOk === false, "marker failure reports markerOk false");
  assert(
    markerFailed.requiresReadOnlyReconciliation === true,
    "marker failure requires read-only reconcile",
  );
  assert(
    markerFailed.inventedFailureRpcCalled === false,
    "marker failure invents no failure RPC",
  );

  let order = [];
  await executeProductDetails(successInput, {
    runBegin: async () => {
      order.push("run_begin");
      return { run_id: "run-order-1", workflow_row_version: 7 };
    },
    fillForm: async () => {
      order.push("fill");
      return { ok: true };
    },
    saveOnce: async () => {
      order.push("save");
      return {
        invoked: true,
        invokeCount: 1,
        httpOk: true,
        businessSuccess: true,
        portalProductId: "9001",
        hiddenIdBefore: null,
        hiddenIdAfter: "9001",
      };
    },
    markEntered: async () => {
      order.push("entered");
      return { ok: true, workflow_row_version: 8 };
    },
    reread: async () => {
      order.push("reread");
      return {
        name: "Karpooradi Thailam",
        type: "1",
        categoryId: "10",
        subTypeId: "31",
        permissionPurpose: { label: "Regular", value: "7" },
        compositionTitle: "For 10 mL",
        disease: "Sandhirujah, Śōpham",
        indications: ["99"],
        drugs: "NO",
        remarks: GOVERNANCE_OVERRIDES.remarks,
        shelfmonth: GOVERNANCE_OVERRIDES.shelfmonth,
        attachmentFileName: null,
        attachmentRereadUnavailable: true,
      };
    },
    markPortalVerified: async () => {
      order.push("verified");
      return { ok: true };
    },
  });
  assert(
    order.join(",") === "run_begin,fill,save,entered,reread,verified",
    "run_begin precedes first DOM mutation and retained reread precedes PORTAL_VERIFIED",
  );

  // Deterministic reread completion (offline harness around in-page script)
  {
    const rereadSrc = createInPageRereadScript();
    assert(rereadSrc.includes("reread_load_timeout"), "reread script has bounded load timeout");
    assert(rereadSrc.includes("reread_requested_id_mismatch"), "reread script proves requested id");
    assert(rereadSrc.includes("GetproductDataUpdate"), "reread observes GetproductDataUpdate");
    assert(!rereadSrc.includes("setTimeout(r, 400)"), "reread no longer relies on fixed 400ms sleep alone");

    async function runRereadHarness({
      settleDelayMs,
      httpStatus,
      returnedHiddenId,
      requestedId,
      indicationOptions = [],
      responseData = { shelfmonth: "RegularAsPerClause", month: -1 },
      responseAsText = false,
      domShelfmonth = null,
      domMonth = "-1",
      allowTrustedShelfmonthUnavailable = false,
    }) {
      const prev = {
        XMLHttpRequest: globalThis.XMLHttpRequest,
        document: globalThis.document,
        window: globalThis.window,
        fetch: globalThis.fetch,
      };
      class FakeXHR {
        open(_m, url) {
          this.__sasvRereadUrl = url;
        }
        addEventListener(evt, cb) {
          this[`_${evt}`] = cb;
        }
        send() {
          setTimeout(() => {
            this.status = httpStatus;
            if (responseAsText) {
              this.response = null;
              this.responseText = JSON.stringify(responseData);
            } else {
              this.response = responseData;
              this.responseText = "";
            }
            if (this._loadend) this._loadend();
          }, settleDelayMs);
        }
      }
      globalThis.XMLHttpRequest = FakeXHR;
      globalThis.document = {
        querySelector(sel) {
          if (sel === "#id") return { value: returnedHiddenId };
          if (sel === "#name") return { value: "Karpooradi Thailam" };
          if (sel === "#type") return { value: "120" };
          if (sel === "#categoryId") return { value: "278" };
          if (sel === "#subTypeId") return { value: "274" };
          if (sel === "#permissionPurpose") {
            return {
              value: "7",
              selectedIndex: 0,
              options: [{ textContent: "Regular" }],
            };
          }
          if (sel === "#compositionTitle") return { value: "For 10 mL" };
          if (sel === "#disease") return { value: "Sandhirujah, Śōpham" };
          if (sel === "#drugsValue") return { value: "" };
          if (sel === "#remarks") return { value: "x" };
          if (sel === "#month") return { value: domMonth };
          if (sel === "#actiontype" || sel === '[name="actiontype"]') return { value: "edit" };
          if (sel === 'input[name="shelfmonth"]:checked') {
            return domShelfmonth == null ? null : { value: domShelfmonth };
          }
          if (sel === "select#indications") return { options: indicationOptions };
          return null;
        },
        getElementById(id) {
          if (id === "drug_no") return { checked: true };
          if (id === "drug_yes") return { checked: false };
          if (id === "id") return { value: returnedHiddenId };
          return null;
        },
      };
      globalThis.window = {
        GetproductDataUpdate() {
          const xhr = new FakeXHR();
          xhr.open("POST", "../admin/GetproductDataUpdate");
          xhr.send();
        },
      };
      try {
        // eslint-disable-next-line no-new-func
        const fn = new Function(`${rereadSrc}; return __sasvRereadProductDetails;`)();
        return await fn(requestedId, allowTrustedShelfmonthUnavailable);
      } finally {
        globalThis.XMLHttpRequest = prev.XMLHttpRequest;
        globalThis.document = prev.document;
        globalThis.window = prev.window;
        globalThis.fetch = prev.fetch;
      }
    }

    const slowOk = await runRereadHarness({
      settleDelayMs: 120,
      httpStatus: 200,
      returnedHiddenId: "9001",
      requestedId: "9001",
    });
    assert(slowOk.ok === true, "slow async GetproductDataUpdate is awaited to completion");
    assert(slowOk.hiddenId === "9001", "requested portal id proven on reread snapshot");
    assert(
      slowOk.shelfmonth === "RegularAsPerClause" &&
        slowOk.retained.shelfmonth === "RegularAsPerClause",
      "XHR response object supplies authoritative RegularAsPerClause",
    );
    assert(
      slowOk.shelfmonthEvidence?.responseValue === "RegularAsPerClause" &&
        slowOk.shelfmonthEvidence?.domCheckedValue === null,
      "unchecked DOM radio remains diagnostic while response authority succeeds",
    );

    const applyAccess = await runRereadHarness({
      settleDelayMs: 20,
      httpStatus: 200,
      returnedHiddenId: "9001",
      requestedId: "9001",
      responseData: { shelfmonth: "Applyforaccessofshelflife", month: 12 },
    });
    assert(
      applyAccess.ok === true && applyAccess.shelfmonth === "Applyforaccessofshelflife",
      "XHR response object supplies authoritative Applyforaccessofshelflife",
    );

    const responseTextValue = await runRereadHarness({
      settleDelayMs: 20,
      httpStatus: 200,
      returnedHiddenId: "9001",
      requestedId: "9001",
      responseAsText: true,
    });
    assert(
      responseTextValue.ok === true && responseTextValue.shelfmonth === "RegularAsPerClause",
      "XHR JSON responseText supplies authoritative shelfmonth",
    );

    for (const [label, responseData] of [
      ["null", { shelfmonth: null, month: -1 }],
      ["blank", { shelfmonth: "  ", month: -1 }],
      ["absent", { month: -1 }],
      ["numeric", { shelfmonth: 1, month: -1 }],
      ["object", { shelfmonth: { value: "RegularAsPerClause" }, month: -1 }],
      ["unknown", { shelfmonth: "regularasperclause", month: -1 }],
    ]) {
      const unproven = await runRereadHarness({
        settleDelayMs: 20,
        httpStatus: 200,
        returnedHiddenId: "9001",
        requestedId: "9001",
        responseData,
        domShelfmonth: "RegularAsPerClause",
        domMonth: "-1",
      });
      assert(
        unproven.ok === false && unproven.reason === "SHELFMONTH_REREAD_UNPROVEN",
        `${label} response shelfmonth fails closed`,
      );
      assert(
        JSON.stringify(Object.keys(unproven.shelfmonthEvidence).sort()) ===
          JSON.stringify(["domCheckedValue", "domMonth", "responseMonth", "responseValue", "source"]),
        `${label} failure exposes bounded shelfmonth evidence only`,
      );
      assert(
        !Object.hasOwn(unproven, "response") &&
          !Object.hasOwn(unproven, "responseText") &&
          !JSON.stringify(unproven).includes("arbitrary-secret"),
        `${label} failure exposes no raw response body`,
      );
    }

    const monthAlone = await runRereadHarness({
      settleDelayMs: 20,
      httpStatus: 200,
      returnedHiddenId: "9001",
      requestedId: "9001",
      responseData: { month: -1, arbitrary: "arbitrary-secret" },
      domShelfmonth: "RegularAsPerClause",
      domMonth: "-1",
    });
    assert(
      monthAlone.reason === "SHELFMONTH_REREAD_UNPROVEN" &&
        monthAlone.shelfmonthEvidence?.responseMonth === -1 &&
        monthAlone.shelfmonthEvidence?.domMonth === "-1",
      "month=-1 and a checked DOM radio remain diagnostic and never infer shelfmonth",
    );
    const recoveryOnlyUnavailable = await runRereadHarness({
      settleDelayMs: 20,
      httpStatus: 200,
      returnedHiddenId: "9001",
      requestedId: "9001",
      responseData: { shelfmonth: null, month: -1 },
      domShelfmonth: null,
      domMonth: "-1",
      allowTrustedShelfmonthUnavailable: true,
    });
    assert(
      recoveryOnlyUnavailable.ok === true &&
        recoveryOnlyUnavailable.shelfmonth === null &&
        recoveryOnlyUnavailable.shelfmonthRereadUnavailable === true &&
        recoveryOnlyUnavailable.loadedHiddenId === "9001",
      "recovery-only reread returns a null shelfmonth snapshot only after HTTP and exact id proof",
    );
    assert(
      JSON.stringify(Object.keys(recoveryOnlyUnavailable.shelfmonthEvidence).sort()) ===
        JSON.stringify(["domCheckedValue", "domMonth", "responseMonth", "responseValue", "source"]),
      "recovery-only reread exposes exact five-key shelfmonth evidence",
    );

    const selectedIndications = await runRereadHarness({
      settleDelayMs: 20,
      httpStatus: 200,
      returnedHiddenId: "9001",
      requestedId: "9001",
      indicationOptions: [
        { selected: true, value: "101", textContent: "Second label" },
        { selected: false, value: "777", textContent: "Unselected label" },
        { selected: true, value: "99", textContent: "First label" },
      ],
    });
    assert(
      JSON.stringify(selectedIndications.indications) === JSON.stringify(["101", "99"]),
      "reread snapshots selected indication option values",
    );
    assert(
      JSON.stringify(selectedIndications.indicationLabels) ===
        JSON.stringify(["Second label", "First label"]),
      "reread keeps indication labels as diagnostics only",
    );

    const timedOut = await runRereadHarness({
      settleDelayMs: 20000,
      httpStatus: 200,
      returnedHiddenId: "9001",
      requestedId: "9001",
    });
    assert(timedOut.ok === false && timedOut.reason === "reread_load_timeout", "timeout => reread failure");

    const wrongId = await runRereadHarness({
      settleDelayMs: 20,
      httpStatus: 200,
      returnedHiddenId: "1111",
      requestedId: "9001",
    });
    assert(
      wrongId.ok === false && wrongId.reason === "reread_requested_id_mismatch",
      "wrong returned id => reread failure",
    );

    async function runFetchReread({ cloneReject = false, responseData }) {
      const prev = {
        XMLHttpRequest: globalThis.XMLHttpRequest,
        document: globalThis.document,
        window: globalThis.window,
      };
      let originalConsumed = false;
      let cloneCalls = 0;
      class IdleXHR {}
      IdleXHR.prototype.open = function() {};
      IdleXHR.prototype.send = function() {};
      globalThis.XMLHttpRequest = IdleXHR;
      globalThis.document = {
        querySelector(sel) {
          if (sel === "#id") return { value: "9001" };
          if (sel === "#name") return { value: "Karpooradi Thailam" };
          if (sel === "#type") return { value: "120" };
          if (sel === "#categoryId") return { value: "278" };
          if (sel === "#subTypeId") return { value: "274" };
          if (sel === "#permissionPurpose") {
            return { value: "7", selectedIndex: 0, options: [{ textContent: "Regular" }] };
          }
          if (sel === "#compositionTitle") return { value: "For 10 mL" };
          if (sel === "#disease") return { value: "Sandhirujah" };
          if (sel === "#drugsValue") return { value: "" };
          if (sel === "#remarks") return { value: "x" };
          if (sel === "#month") return { value: "-1" };
          if (sel === "#actiontype" || sel === '[name="actiontype"]') return { value: "edit" };
          if (sel === 'input[name="shelfmonth"]:checked') return null;
          if (sel === "select#indications") return { options: [] };
          return null;
        },
        getElementById(id) {
          if (id === "drug_no") return { checked: true };
          if (id === "drug_yes") return { checked: false };
          if (id === "id") return { value: "9001" };
          return null;
        },
      };
      const response = {
        ok: true,
        status: 200,
        clone() {
          cloneCalls += 1;
          return {
            async json() {
              if (cloneReject) throw new Error("clone parse failed");
              return responseData;
            },
          };
        },
        async json() {
          originalConsumed = true;
          return responseData;
        },
      };
      globalThis.window = {
        fetch: async () => response,
        GetproductDataUpdate() {
          void globalThis.window
            .fetch("../admin/GetproductDataUpdate")
            .then((res) => res.json());
        },
      };
      try {
        // eslint-disable-next-line no-new-func
        const fn = new Function(`${rereadSrc}; return __sasvRereadProductDetails;`)();
        const result = await fn("9001");
        await new Promise((resolve) => setTimeout(resolve, 0));
        return { result, originalConsumed, cloneCalls };
      } finally {
        globalThis.XMLHttpRequest = prev.XMLHttpRequest;
        globalThis.document = prev.document;
        globalThis.window = prev.window;
      }
    }

    const fetchOk = await runFetchReread({
      responseData: { shelfmonth: "RegularAsPerClause", month: -1 },
    });
    assert(fetchOk.cloneCalls === 1, "fetch observer inspects exactly one response clone");
    assert(fetchOk.originalConsumed === true, "fetch observer leaves the original response consumable");
    assert(
      fetchOk.result.ok === true && fetchOk.result.shelfmonth === "RegularAsPerClause",
      "fetch clone supplies authoritative shelfmonth",
    );

    const fetchParseFail = await runFetchReread({
      cloneReject: true,
      responseData: { shelfmonth: "RegularAsPerClause", month: -1 },
    });
    assert(fetchParseFail.originalConsumed === true, "clone parse failure does not alter portal response consumption");
    assert(
      fetchParseFail.result.reason === "SHELFMONTH_REREAD_UNPROVEN",
      "fetch clone parse failure leaves shelfmonth unproven",
    );
  }

  let fillBeforeBegin = false;
  const blockedPreflight = await executeProductDetails(
    {
      ...successInput,
      duplicateSearch: blankListEvidence({
        totalCount: 1,
        rows: [{ name: "Karpooradi Thailam" }],
      }),
    },
    {
      runBegin: async () => {
        throw new Error("run_begin must not run");
      },
      fillForm: async () => {
        fillBeforeBegin = true;
      },
    },
  );
  assert(blockedPreflight.runBegun === false, "duplicate at Start blocks before run_begin");
  assert(fillBeforeBegin === false, "duplicate at Start blocks before DOM mutation");

  const wrongOrigin = assertPageGuards({
    ...readyPage,
    origin: "https://evil.example",
  });
  assert(wrongOrigin.ok === false && wrongOrigin.code === "WRONG_ORIGIN", "wrong origin blocks before run_begin");

  const wrongPath = assertPageGuards({
    ...readyPage,
    path: "/admin/other",
  });
  assert(wrongPath.ok === false && wrongPath.code === "WRONG_PATH", "wrong path blocks before run_begin");

  const editMode = assertPageGuards({
    ...readyPage,
    actiontype: "edit",
  });
  assert(editMode.ok === false && editMode.code === "NOT_ADD_MODE", "Edit mode blocks before run_begin");

  const liveArmedInject = sanitizeRendererCommand({
    liveArmed: true,
    portalProductId: "999",
    productIds: [262],
    userConfirmed: true,
  });
  assert(liveArmedInject.userConfirmed === true, "sanitize keeps userConfirmed only");
  assert(
    liveArmedInject.forbiddenPresent.includes("liveArmed") &&
      liveArmedInject.forbiddenPresent.includes("portalProductId"),
    "renderer cannot inject live arm or portal product id",
  );

  const fillSrc = createInPageFillScript();
  assert(fillSrc.includes("setSelectByValue"), "fill script uses exact select value sets");
  assert(
    fillSrc.includes("PORTAL_INDICATION_OPTION_NOT_READY"),
    "fill fails closed when an expected indication option value is unavailable",
  );
  assert(
    fillSrc.includes("PORTAL_INDICATION_VALUE_MISMATCH"),
    "fill verifies the exact selected indication value set",
  );
  assert(
    !fillSrc.includes("wanted.indexOf(String(o.textContent"),
    "fill never falls back from indication values to visible labels",
  );
  assert(!/submitProduct/.test(fillSrc), "fill script has no submitProduct");
  assert(!/SaveComposition|addcomposition/i.test(fillSrc), "fill script has no Composition mutation");

  assert(planResumeAction({ runStatus: "ENTERED" }).mayCreate === false, "resume mayCreate false after ENTERED");
  assert(
    !/SUBMITTED|mark_submitted|submitProduct\s*\(/.test(
      readFileSync(join(root, "electron/eaushadhi-worker/product-details-executor.js"), "utf8"),
    ),
    "SUBMITTED / submitProduct unreachable from executor",
  );

  const controlSrcPhaseA = readFileSync(
    join(root, "public/shared/js/eaushadhi-review-control.js"),
    "utf8",
  );
  assert(controlSrcPhaseA.includes("Will NOT add Composition"), "UI confirm mentions no Composition");
  assert(controlSrcPhaseA.includes("Will NOT final-submit"), "UI confirm mentions no final-submit");
  assert(
    controlSrcPhaseA.includes("Product ${FIRST_CONTROLLED_PRODUCT_ID}"),
    "UI confirm mentions Product 262 via FIRST_CONTROLLED_PRODUCT_ID",
  );
  assert(
    controlSrcPhaseA.includes("Will attach the checked approved product copy held in the system") && !controlSrcPhaseA.includes("PRODUCT_DETAILS_APPROVED_COPY_V01"),
    "UI confirm mentions the governed approved copy attachment without a hard-coded file name",
  );
  assert(
    controlSrcPhaseA.includes("openProductDetailsConfirmModal"),
    "UI uses governed modal instead of window.confirm",
  );
  const recoverySubmitSource = controlSrcPhaseA.slice(
    controlSrcPhaseA.indexOf("async function submitWorkerRecoverExactOneIdentity"),
    controlSrcPhaseA.indexOf("async function submitWorkerPortalProjectionRebase"),
  );
  assert(
    recoverySubmitSource.includes("openProductDetailsConfirmModal") &&
      /mode:\s*["']recover["']/.test(recoverySubmitSource),
    "recovery uses the in-page governed confirmation modal",
  );
  assert(!recoverySubmitSource.includes("window.confirm"), "recovery does not use a browser confirm dialog");
  assert(
    recoverySubmitSource.includes("userConfirmed: true"),
    "confirmed recovery submits the trusted recovery request once",
  );
  assert(
    controlSrcPhaseA.includes("Recover Saved Portal Identity") &&
      controlSrcPhaseA.includes("Confirm & Recover"),
    "recovery modal has explicit recovery title and primary action",
  );
  for (const requiredCopy of [
    "${escapeHtml(selectedEntryProductName())}</strong> already exists in e-Aushadhi.",
    "No Save will occur.",
    "The existing portal record will be reread and adopted only if all governed Product Details fields match exactly.",
    "No Composition or final Submit will occur.",
  ]) {
    assert(controlSrcPhaseA.includes(requiredCopy), `recovery modal preserves exact copy: ${requiredCopy}`);
  }
  assert(
    controlSrcPhaseA.includes('"Resume & Continue"') &&
      controlSrcPhaseA.includes('"Confirm & Start"') &&
      controlSrcPhaseA.includes("An interrupted Product Details run was detected."),
    "existing Start and Resume modal behavior remains present",
  );
  assert(
    controlSrcPhaseA.includes(
      '$("productDetailsConfirmClose")?.addEventListener("click", () => closeProductDetailsConfirm(false))',
    ) &&
      controlSrcPhaseA.includes(
        '$("productDetailsConfirmCancel")?.addEventListener("click", () => closeProductDetailsConfirm(false))',
      ) &&
      controlSrcPhaseA.includes(
        'if (event.target.id === "productDetailsConfirmBackdrop") closeProductDetailsConfirm(false)',
      ) &&
      /productDetailsConfirmDialog[\s\S]*event\.key === "Escape"[\s\S]*closeProductDetailsConfirm\(false\)/.test(
        controlSrcPhaseA,
      ),
    "close, Cancel, backdrop, and Escape resolve the modal false before any recovery call",
  );
  assert(
    controlSrcPhaseA.includes("workerExactOneRecoveryMismatchHtml") &&
      controlSrcPhaseA.includes("formatRecoveryMismatchValue"),
    "renderer provides compact mismatch diagnostics",
  );
}

// --- Trusted ambiguous-save reconcile + portal projection rebase -----------
{
  const {
    runTrustedAmbiguousSaveReconcile,
    runTrustedPortalProjectionRebase,
    REBASE_PORTAL_PROJECTION_RPC,
    PORTAL_TEXT_GET_RPC,
  } = require(join(root, "electron/eaushadhi-worker/product-details-trusted.js"));

  const ambRunId = "11111111-2222-3333-4444-555555555555";
  const ambContent = baseContent({
    entry_status: "IN_PROGRESS",
    content_hash: "hash-karpooradi-smoke-1",
    product: {
      portal_product_name: "Karpooradi Thailam",
      canonical_product_name: "Karpooradi Thailam",
      review_status: "VERIFIED",
    },
    classification: {
      review_status: "VERIFIED",
      is_verified: true,
      product_type: { portal_option_value: "1", label: "Ayurveda" },
      product_category: { portal_option_value: "10", label: "Thailam" },
      product_subtype: { portal_option_value: "31", label: "-" },
    },
    details: {
      portal_remarks: GOVERNANCE_OVERRIDES.remarks,
      portal_shelfmonth_route: GOVERNANCE_OVERRIDES.shelfmonth,
    },
    is_ready_for_entry: false,
  });

  function makeReconcileDeps({
    portalText = { portal_review_status: "VERIFIED", selected_portal_text: "Sandhirujah" },
    duplicateSearch = noneDuplicate,
    activeRunCount = 1,
    rebaseReturn = {
      run_id: ambRunId,
      workflow_row_version: 7,
      content_hash: "hash-karpooradi-smoke-1",
    },
    rebaseThrows = null,
    rpcLog = [],
    // After rebase RPC succeeds, subsequent authority collection can be overridden.
    afterRebase = null,
  } = {}) {
    let rebaseCompleted = false;
    return makeTrustedDeps({
      liveArmed: true,
      searchDuplicates: async () => {
        if (rebaseCompleted && afterRebase?.duplicateSearch) {
          return { ok: true, searchResponse: afterRebase.duplicateSearch };
        }
        if (rebaseCompleted && afterRebase?.searchDuplicatesThrows) {
          throw new Error(afterRebase.searchDuplicatesThrows);
        }
        return { ok: true, searchResponse: duplicateSearch };
      },
      callRpc: async (name, args) => {
        rpcLog.push({ name, args });
        if (name === "rpc_eaushadhi_require_permission") return { ok: true };
        if (name === "rpc_eaushadhi_worker_preflight") {
          if (rebaseCompleted && afterRebase?.preflightThrows) {
            throw new Error(afterRebase.preflightThrows);
          }
          if (rebaseCompleted && afterRebase?.preflight) {
            return afterRebase.preflight;
          }
          return {
            workflow_row_version: 7,
            entry_status: "IN_PROGRESS",
            is_ready_for_entry: false,
            review_status: "VERIFIED",
            composition_review_complete: true,
            classification_review_complete: true,
            dossier_ready: true,
            open_blockers: 0,
            open_portal_issues: 0,
            active_run_count: activeRunCount,
            active_run:
              activeRunCount === 1
                ? {
                    run_id: ambRunId,
                    run_status: "RUNNING",
                    start_content_hash: "hash-karpooradi-smoke-1",
                    current_workflow_row_version: 7,
                    portal_product_ref: null,
                  }
                : null,
            portal_product_ref: null,
          };
        }
        if (name === "rpc_eaushadhi_worker_content_get") {
          if (rebaseCompleted && afterRebase?.contentThrows) {
            throw new Error(afterRebase.contentThrows);
          }
          if (rebaseCompleted && afterRebase?.content) {
            return afterRebase.content;
          }
          return ambContent;
        }
        if (name === PORTAL_TEXT_GET_RPC) return portalText;
        if (name === REBASE_PORTAL_PROJECTION_RPC) {
          if (rebaseThrows) throw new Error(rebaseThrows);
          rebaseCompleted = true;
          return rebaseReturn;
        }
        throw new Error(`unexpected rpc ${name}`);
      },
      buildAdapters: async () => {
        throw new Error("reconcile/rebase must never build adapters");
      },
    });
  }

  assert(
    PORTAL_TEXT_GET_RPC === "rpc_eaushadhi_product_portal_text_get",
    "trusted reconcile reads the portal projection via portal_text_get",
  );
  assert(
    REBASE_PORTAL_PROJECTION_RPC === "rpc_eaushadhi_worker_run_rebase_portal_projection",
    "trusted rebase calls rpc_eaushadhi_worker_run_rebase_portal_projection",
  );

  // Reconcile is read-only: no fill, no Save, no run_begin / run_resume.
  {
    const rpcLog = [];
    const reconcile = await runTrustedAmbiguousSaveReconcile(
      makeReconcileDeps({ rpcLog }),
      { userConfirmed: true },
    );
    assert(reconcile.ok === true, "reconcile with duplicate NONE succeeds");
    assert(reconcile.duplicateOutcome === "NONE", "reconcile reports duplicate NONE");
    assert(reconcile.coverageComplete === true, "reconcile proves duplicate coverage");
    assert(reconcile.rebaseEligible === true, "duplicate NONE makes rebase eligible");
    assert(reconcile.runId === ambRunId, "reconcile reports the existing run_id");
    assert(reconcile.workflowRowVersion === 7, "reconcile reports trusted row version");
    assert(reconcile.mutated === false, "reconcile never mutates");
    assert(
      reconcile.filled === false && reconcile.saved === false,
      "reconcile performs no fill and no Save",
    );
    const names = rpcLog.map((c) => c.name);
    assert(
      !names.some((n) => /run_begin|run_resume|mark_entered|mark_portal_verified|rebase/.test(n)),
      "reconcile calls no run_begin / run_resume / mark_* / rebase RPC",
    );
    assert(names.includes(PORTAL_TEXT_GET_RPC), "reconcile proves portal projection via RPC");
    assert(
      rpcLog
        .filter((c) => c.name === "rpc_eaushadhi_require_permission")
        .every((c) => c.args?.p_edit === false),
      "reconcile stays on read-only permission",
    );
  }

  // Unverified portal projection blocks reconcile.
  {
    const blocked = await runTrustedAmbiguousSaveReconcile(
      makeReconcileDeps({
        portalText: { portal_review_status: "DRAFT", selected_portal_text: "Sandhirujah" },
      }),
      { userConfirmed: true },
    );
    assert(
      blocked.ok === false && blocked.code === "PORTAL_PROJECTION_NOT_VERIFIED",
      "reconcile blocked while portal projection is not VERIFIED",
    );
    assert(blocked.rebaseEligible === false, "unverified projection is not rebase eligible");
  }

  // Exact duplicate blocks reconcile and keeps rebase unavailable.
  {
    const exactOne = blankListEvidence({
      totalCount: 1,
      rows: [
        {
          name: "Karpooradi Thailam",
          id: "9001",
          edit: '<input type="hidden" id="hid1" value="9001" />',
        },
      ],
    });
    const blocked = await runTrustedAmbiguousSaveReconcile(
      makeReconcileDeps({ duplicateSearch: exactOne }),
      { userConfirmed: true },
    );
    assert(
      blocked.ok === false && blocked.code === "RECONCILE_DUPLICATE_NOT_NONE",
      "reconcile blocked when an exact duplicate exists",
    );
    assert(blocked.rebaseEligible === false, "exact duplicate is not rebase eligible");
  }

  assert(
    (await runTrustedAmbiguousSaveReconcile(makeReconcileDeps(), {})).code ===
      "USER_CONFIRMATION_REQUIRED",
    "reconcile requires explicit user confirmation",
  );

  // Rebase: single mutating RPC, bounded evidence, same run_id, no resume.
  {
    const rpcLog = [];
    const rebase = await runTrustedPortalProjectionRebase(makeReconcileDeps({ rpcLog }), {
      userConfirmed: true,
    });
    assert(rebase.ok === true, "rebase succeeds after duplicate NONE");
    assert(rebase.code === "PORTAL_PROJECTION_REBASED", "rebase reports rebased code");
    assert(rebase.rebased === true, "rebase reports rebased true");
    assert(rebase.resumeAvailable === true, "rebase leaves Resume available");
    assert(rebase.runResumed !== true, "rebase never resumes the run itself");
    assert(rebase.runId === ambRunId, "rebase preserves the same run_id");
    assert(rebase.contentHash === "hash-karpooradi-smoke-1", "rebase refreshes content hash");

    const names = rpcLog.map((c) => c.name);
    assert(
      !names.some((n) => /run_begin/.test(n)),
      "rebase never calls run_begin",
    );
    assert(
      !names.some((n) => /run_resume|mark_entered|mark_portal_verified|mark_save_ambiguous/.test(n)),
      "rebase never calls run_resume or mark_* RPCs",
    );
    const rebaseCalls = rpcLog.filter((c) => c.name === REBASE_PORTAL_PROJECTION_RPC);
    assert(rebaseCalls.length === 1, "rebase calls the rebase RPC exactly once");
    const args = rebaseCalls[0].args || {};
    assert(args.p_run_id === ambRunId, "rebase sends the authoritative run_id");
    assert(args.p_expected_workflow_row_version === 7, "rebase sends trusted row version");
    const evidence = args.p_reconciliation_evidence || {};
    assert(
      evidence.source === "LoadProductDataforLegacy" &&
        evidence.duplicate_outcome === "NONE" &&
        evidence.coverage_complete === true,
      "rebase evidence carries only proven duplicate-search facts",
    );
    assert(
      !Object.prototype.hasOwnProperty.call(evidence, "save_outcome"),
      "rebase evidence has no save_outcome key",
    );
    assert(
      Object.keys(evidence).length === 3,
      "rebase evidence is exactly source + duplicate_outcome + coverage_complete",
    );
  }

  // A different returned run_id is refused rather than adopted.
  {
    const mismatch = await runTrustedPortalProjectionRebase(
      makeReconcileDeps({ rebaseReturn: { run_id: "99999999-0000-0000-0000-000000000000" } }),
      { userConfirmed: true },
    );
    assert(
      mismatch.ok === false && mismatch.code === "REBASE_RUN_ID_MISMATCH",
      "rebase refuses a different returned run_id",
    );
    assert(mismatch.rebased === false, "run_id mismatch does not claim rebased");
  }

  // Server rejection surfaces structured, never as a silent success.
  {
    const failedRebase = await runTrustedPortalProjectionRebase(
      makeReconcileDeps({ rebaseThrows: "run is not marked AMBIGUOUS" }),
      { userConfirmed: true },
    );
    assert(
      failedRebase.ok === false && failedRebase.code === "REBASE_PORTAL_PROJECTION_FAILED",
      "server-enforced rebase rejection is structured",
    );
    assert(
      failedRebase.resumeAvailable === false,
      "failed rebase does not offer Resume",
    );
  }

  // Post-rebase authority refresh must fail closed (no pre-rebase hash fallback).
  {
    const rpcLog = [];
    const refreshFalse = await runTrustedPortalProjectionRebase(
      makeReconcileDeps({
        rpcLog,
        afterRebase: {
          preflight: {
            workflow_row_version: null,
            entry_status: "IN_PROGRESS",
            active_run_count: 1,
            active_run: {
              run_id: ambRunId,
              run_status: "RUNNING",
              start_content_hash: "hash-karpooradi-smoke-1",
            },
          },
        },
      }),
      { userConfirmed: true },
    );
    assert(
      refreshFalse.ok === false && refreshFalse.code === "REBASE_AUTHORITY_REFRESH_FAILED",
      "refresh ok:false after rebase fails closed",
    );
    assert(refreshFalse.resumeAvailable === false, "refresh ok:false does not advertise Resume");
    assert(refreshFalse.rebased !== true, "refresh ok:false does not claim rebased success");
    assert(
      rpcLog.filter((c) => c.name === REBASE_PORTAL_PROJECTION_RPC).length === 1,
      "refresh ok:false does not retry rebase",
    );
    assert(
      !rpcLog.some((c) => /run_begin|run_resume/.test(c.name)),
      "refresh ok:false never calls run_begin/run_resume",
    );
  }

  {
    const rpcLog = [];
    const refreshThrow = await runTrustedPortalProjectionRebase(
      makeReconcileDeps({
        rpcLog,
        afterRebase: { preflightThrows: "authority probe failed after rebase" },
      }),
      { userConfirmed: true },
    );
    assert(
      refreshThrow.ok === false && refreshThrow.code === "REBASE_AUTHORITY_REFRESH_FAILED",
      "refresh throw after rebase fails closed",
    );
    assert(refreshThrow.resumeAvailable === false, "refresh throw does not advertise Resume");
    assert(
      rpcLog.filter((c) => c.name === REBASE_PORTAL_PROJECTION_RPC).length === 1,
      "refresh throw does not retry rebase",
    );
  }

  {
    const multi = await runTrustedPortalProjectionRebase(
      makeReconcileDeps({
        afterRebase: {
          preflight: {
            workflow_row_version: 7,
            entry_status: "IN_PROGRESS",
            is_ready_for_entry: false,
            review_status: "VERIFIED",
            composition_review_complete: true,
            classification_review_complete: true,
            dossier_ready: true,
            open_blockers: 0,
            open_portal_issues: 0,
            active_run_count: 2,
            active_run: null,
            portal_product_ref: null,
          },
        },
      }),
      { userConfirmed: true },
    );
    assert(
      multi.ok === false && multi.code === "REBASE_AUTHORITY_REFRESH_FAILED",
      "refreshed active run count not exactly 1 fails closed",
    );
    assert(multi.resumeAvailable === false, "multi active run does not advertise Resume");
  }

  {
    const wrongRun = await runTrustedPortalProjectionRebase(
      makeReconcileDeps({
        afterRebase: {
          preflight: {
            workflow_row_version: 7,
            entry_status: "IN_PROGRESS",
            is_ready_for_entry: false,
            review_status: "VERIFIED",
            composition_review_complete: true,
            classification_review_complete: true,
            dossier_ready: true,
            open_blockers: 0,
            open_portal_issues: 0,
            active_run_count: 1,
            active_run: {
              run_id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
              run_status: "RUNNING",
              start_content_hash: "hash-karpooradi-smoke-1",
              current_workflow_row_version: 7,
              portal_product_ref: null,
            },
            portal_product_ref: null,
          },
        },
      }),
      { userConfirmed: true },
    );
    assert(
      wrongRun.ok === false && wrongRun.code === "REBASE_AUTHORITY_REFRESH_FAILED",
      "refreshed run_id mismatch fails closed",
    );
    assert(wrongRun.resumeAvailable === false, "run_id mismatch does not advertise Resume");
  }

  {
    const entered = await runTrustedPortalProjectionRebase(
      makeReconcileDeps({
        afterRebase: {
          preflight: {
            workflow_row_version: 7,
            entry_status: "ENTERED",
            is_ready_for_entry: false,
            review_status: "VERIFIED",
            composition_review_complete: true,
            classification_review_complete: true,
            dossier_ready: true,
            open_blockers: 0,
            open_portal_issues: 0,
            active_run_count: 1,
            active_run: {
              run_id: ambRunId,
              run_status: "RUNNING",
              start_content_hash: "hash-karpooradi-smoke-1",
              current_workflow_row_version: 7,
              portal_product_ref: null,
            },
            portal_product_ref: null,
          },
          content: baseContent({
            entry_status: "ENTERED",
            content_hash: "hash-karpooradi-smoke-1",
            product: {
              portal_product_name: "Karpooradi Thailam",
              canonical_product_name: "Karpooradi Thailam",
              review_status: "VERIFIED",
            },
            classification: {
              review_status: "VERIFIED",
              is_verified: true,
              product_type: { portal_option_value: "1", label: "Ayurveda" },
              product_category: { portal_option_value: "10", label: "Thailam" },
              product_subtype: { portal_option_value: "31", label: "-" },
            },
            details: {
              portal_remarks: GOVERNANCE_OVERRIDES.remarks,
              portal_shelfmonth_route: GOVERNANCE_OVERRIDES.shelfmonth,
            },
            is_ready_for_entry: false,
          }),
        },
      }),
      { userConfirmed: true },
    );
    assert(
      entered.ok === false && entered.code === "REBASE_AUTHORITY_REFRESH_FAILED",
      "refreshed entry status not IN_PROGRESS fails closed",
    );
    assert(entered.resumeAvailable === false, "non-IN_PROGRESS refresh does not advertise Resume");
  }

  {
    const missingHash = await runTrustedPortalProjectionRebase(
      makeReconcileDeps({
        afterRebase: {
          content: baseContent({
            entry_status: "IN_PROGRESS",
            content_hash: "",
            product: {
              portal_product_name: "Karpooradi Thailam",
              canonical_product_name: "Karpooradi Thailam",
              review_status: "VERIFIED",
            },
            classification: {
              review_status: "VERIFIED",
              is_verified: true,
              product_type: { portal_option_value: "1", label: "Ayurveda" },
              product_category: { portal_option_value: "10", label: "Thailam" },
              product_subtype: { portal_option_value: "31", label: "-" },
            },
            details: {
              portal_remarks: GOVERNANCE_OVERRIDES.remarks,
              portal_shelfmonth_route: GOVERNANCE_OVERRIDES.shelfmonth,
            },
            is_ready_for_entry: false,
          }),
        },
      }),
      { userConfirmed: true },
    );
    assert(
      missingHash.ok === false && missingHash.code === "REBASE_AUTHORITY_REFRESH_FAILED",
      "refreshed content hash missing fails closed",
    );
    assert(missingHash.resumeAvailable === false, "missing hash does not advertise Resume");
  }

  {
    const hashMismatch = await runTrustedPortalProjectionRebase(
      makeReconcileDeps({
        rebaseReturn: {
          run_id: ambRunId,
          workflow_row_version: 7,
          content_hash: "hash-from-rebase-rpc",
        },
      }),
      { userConfirmed: true },
    );
    assert(
      hashMismatch.ok === false && hashMismatch.code === "REBASE_AUTHORITY_REFRESH_FAILED",
      "rebase RPC hash vs refreshed hash mismatch fails closed",
    );
    assert(hashMismatch.resumeAvailable === false, "hash mismatch does not advertise Resume");
    assert(hashMismatch.rebased !== true, "hash mismatch does not claim rebased success");
  }

  // Rebase needs exactly one active run.
  {
    const noRun = await runTrustedPortalProjectionRebase(
      makeReconcileDeps({ activeRunCount: 0 }),
      { userConfirmed: true },
    );
    assert(
      noRun.ok === false && noRun.code === "ACTIVE_RUN_INVALID",
      "rebase requires exactly one active run",
    );
    assert(noRun.rebased === false, "no active run never rebases");
  }

  assert(
    (await runTrustedPortalProjectionRebase(makeReconcileDeps(), {})).code ===
      "USER_CONFIRMATION_REQUIRED",
    "rebase requires explicit user confirmation",
  );

  // Renderer cannot forge run ids, duplicate evidence or a save outcome.
  {
    const forged = sanitizeRendererCommand({
      userConfirmed: true,
      run_id: "forged-run",
      runId: "forged-run",
      duplicateSearch: noneDuplicate,
      save_outcome: "SUCCESS",
      last_save_outcome: "SUCCESS",
      lastSaveOutcome: "SUCCESS",
      saveEvidence: { html: "<b>x</b>" },
      reconciliationEvidence: { duplicate_outcome: "NONE" },
      rebaseEvidence: { coverage_complete: true },
      markSaveAmbiguous: () => {},
      duplicate_outcome: "NONE",
      coverage_complete: true,
    });
    assert(Object.keys(forged).length === 3, "sanitize returns only the allowed command shape");
    assert(forged.userConfirmed === true, "sanitize keeps userConfirmed for reconcile/rebase");
    for (const key of [
      "run_id",
      "runId",
      "duplicateSearch",
      "save_outcome",
      "last_save_outcome",
      "lastSaveOutcome",
      "saveEvidence",
      "reconciliationEvidence",
      "rebaseEvidence",
      "markSaveAmbiguous",
      "duplicate_outcome",
      "coverage_complete",
    ]) {
      assert(
        forged.forbiddenPresent.includes(key) && forged[key] === undefined,
        `sanitize strips forged ${key}`,
      );
    }
  }

  // Durable ambiguous-save recovery visibility from trusted Preview.
  {
    const {
      deriveAmbiguousSaveRecoverable,
      runTrustedProductDetailsPreview: previewForRecovery,
      sanitizeRendererCommand,
    } = require(join(root, "electron/eaushadhi-worker/product-details-trusted.js"));

    const recoveryRunId = "f558a1ef-6d93-4214-afa7-2e92d84d7c81";
    const recoveryContent = baseContent({
      entry_status: "IN_PROGRESS",
      content_hash: "hash-karpooradi-smoke-1",
      product: {
        portal_product_name: "Karpooradi Thailam",
        canonical_product_name: "Karpooradi Thailam",
        review_status: "VERIFIED",
      },
      classification: {
        review_status: "VERIFIED",
        is_verified: true,
        product_type: { portal_option_value: "1", label: "Ayurveda" },
        product_category: { portal_option_value: "10", label: "Thailam" },
        product_subtype: { portal_option_value: "31", label: "-" },
      },
      details: {
        portal_remarks: GOVERNANCE_OVERRIDES.remarks,
        portal_shelfmonth_route: GOVERNANCE_OVERRIDES.shelfmonth,
      },
      is_ready_for_entry: false,
    });

    function makeRecoveryDeps({
      lastSaveOutcome = "AMBIGUOUS",
      runStatus = "RUNNING",
      entryStatus = "IN_PROGRESS",
      activeRunCount = 1,
      workflowPortalRef = null,
      runPortalRef = null,
      includeActiveRun = true,
      preflightThrows = null,
      duplicateSearch = noneDuplicate,
      pageState = readyPage,
      rpcLog = [],
    } = {}) {
      return makeTrustedDeps({
        liveArmed: false,
        measurePageState: async () => ({ ok: true, pageState }),
        searchDuplicates: async () => ({ ok: true, searchResponse: duplicateSearch }),
        resolveApprovedCopy: async () => ({
          ok: true,
          localPath:
            "C:\\tmp\\EAUSHADHI_P0262_KARPOORADI_THAILAM_APPROVED_PRODUCT_COPY_V01.pdf",
          fileName: EXPECTED_APPROVED_COPY_NAME,
        }),
        callRpc: async (name, args) => {
          rpcLog.push({ name, args });
          if (name === "rpc_eaushadhi_require_permission") return { ok: true };
          if (name === "rpc_eaushadhi_worker_preflight") {
            if (preflightThrows) throw new Error(preflightThrows);
            return {
              workflow_row_version: 6,
              entry_status: entryStatus,
              is_ready_for_entry: false,
              review_status: "VERIFIED",
              composition_review_complete: true,
              classification_review_complete: true,
              dossier_ready: true,
              open_blockers: 0,
              open_portal_issues: 0,
              portal_product_ref: workflowPortalRef,
              active_run_count: activeRunCount,
              active_run:
                includeActiveRun && activeRunCount === 1
                  ? {
                      run_id: recoveryRunId,
                      run_status: runStatus,
                      start_content_hash: "hash-karpooradi-smoke-1",
                      start_payload_hash: "payload-1",
                      current_workflow_row_version: 6,
                      portal_product_ref: runPortalRef,
                      started_at: "2026-09-20T00:00:00Z",
                      last_save_outcome: lastSaveOutcome,
                      last_save_observed_at: "2026-09-20T01:00:00Z",
                    }
                  : null,
            };
          }
          if (name === "rpc_eaushadhi_worker_content_get") {
            return {
              ...recoveryContent,
              entry_status: entryStatus,
              content_hash: "hash-karpooradi-smoke-1",
            };
          }
          throw new Error(`unexpected rpc ${name}`);
        },
      });
    }

    assert(
      deriveAmbiguousSaveRecoverable({
        preflightObtained: true,
        activeRunCount: 1,
        entryStatus: "IN_PROGRESS",
        workflowPortalRef: null,
        activeRun: {
          run_status: "RUNNING",
          last_save_outcome: "AMBIGUOUS",
          portal_product_ref: null,
        },
      }) === true,
      "deriveAmbiguousSaveRecoverable true for RUNNING+AMBIGUOUS+IN_PROGRESS",
    );
    assert(
      deriveAmbiguousSaveRecoverable({
        preflightObtained: false,
        activeRunCount: 1,
        entryStatus: "IN_PROGRESS",
        workflowPortalRef: null,
        activeRun: {
          run_status: "RUNNING",
          last_save_outcome: "AMBIGUOUS",
          portal_product_ref: null,
        },
      }) === false,
      "derive requires successfully obtained preflight",
    );
    assert(
      deriveAmbiguousSaveRecoverable({
        preflightObtained: true,
        activeRunCount: 1,
        entryStatus: "IN_PROGRESS",
        workflowPortalRef: null,
        activeRun: {
          run_status: "RUNNING",
          last_save_outcome: "SUCCESS",
          portal_product_ref: null,
        },
      }) === false,
      "non-AMBIGUOUS last_save_outcome is not recoverable",
    );
    assert(
      deriveAmbiguousSaveRecoverable({
        preflightObtained: true,
        activeRunCount: 2,
        entryStatus: "IN_PROGRESS",
        workflowPortalRef: null,
        activeRun: {
          run_status: "RUNNING",
          last_save_outcome: "AMBIGUOUS",
          portal_product_ref: null,
        },
      }) === false,
      ">1 active run is not recoverable",
    );
    assert(
      deriveAmbiguousSaveRecoverable({
        preflightObtained: true,
        activeRunCount: 0,
        entryStatus: "IN_PROGRESS",
        workflowPortalRef: null,
        activeRun: null,
      }) === false,
      "no active run is not recoverable",
    );
    assert(
      deriveAmbiguousSaveRecoverable({
        preflightObtained: true,
        activeRunCount: 1,
        entryStatus: "ENTERED",
        workflowPortalRef: null,
        activeRun: {
          run_status: "RUNNING",
          last_save_outcome: "AMBIGUOUS",
          portal_product_ref: null,
        },
      }) === false,
      "ENTERED workflow is not ambiguous-save recoverable",
    );
    assert(
      deriveAmbiguousSaveRecoverable({
        preflightObtained: true,
        activeRunCount: 1,
        entryStatus: "IN_PROGRESS",
        workflowPortalRef: null,
        activeRun: {
          run_status: "ENTERED",
          last_save_outcome: "AMBIGUOUS",
          portal_product_ref: null,
        },
      }) === false,
      "ENTERED run_status is not ambiguous-save recoverable",
    );
    assert(
      deriveAmbiguousSaveRecoverable({
        preflightObtained: true,
        activeRunCount: 1,
        entryStatus: "IN_PROGRESS",
        workflowPortalRef: "999",
        activeRun: {
          run_status: "RUNNING",
          last_save_outcome: "AMBIGUOUS",
          portal_product_ref: null,
        },
      }) === false,
      "workflow portal ref blocks recovery",
    );
    assert(
      deriveAmbiguousSaveRecoverable({
        preflightObtained: true,
        activeRunCount: 1,
        entryStatus: "IN_PROGRESS",
        workflowPortalRef: null,
        activeRun: {
          run_status: "RUNNING",
          last_save_outcome: "AMBIGUOUS",
          portal_product_ref: "999",
        },
      }) === false,
      "run portal ref blocks recovery",
    );

    const recoveryRpcLog = [];
    const recoveryPreview = await previewForRecovery(
      makeRecoveryDeps({ rpcLog: recoveryRpcLog }),
    );
    assert(
      recoveryPreview.ambiguousSaveRecoverable === true &&
        recoveryPreview.preview?.ambiguousSaveRecoverable === true,
      "Preview exposes durable ambiguousSaveRecoverable after AMBIGUOUS preflight",
    );
    assert(
      !recoveryRpcLog.some((c) =>
        /run_begin|run_resume|mark_entered|mark_portal|SaveData|rebase/i.test(c.name),
      ),
      "recovery Preview never mutates run / SaveData / rebase",
    );

    const provenHid =
      "MTIzNDU2NzgxMjM0NTY3ODEyMzQ1Njc4MTIzNG8atnUB3i77xOliuhhG1VsNyCEv7W0";
    const exactOneRecoveryDuplicate = blankListEvidence({
      totalCount: 1,
      rows: [
        {
          name: EXPECTED_PORTAL_PRODUCT_NAME,
          edit: `<button class="edit_productdata">Edit</button><input type="hidden" id="hid1" value="${provenHid}" />`,
        },
      ],
    });
    const recoveryReadyRpcLog = [];
    const recoveryReadyPreview = await previewForRecovery(
      makeRecoveryDeps({
        duplicateSearch: exactOneRecoveryDuplicate,
        rpcLog: recoveryReadyRpcLog,
      }),
    );
    assert(
      recoveryReadyPreview.ok === true &&
        recoveryReadyPreview.code === "RECOVERY_PREFLIGHT_PASS",
      "AMBIGUOUS+EXACT_ONE Preview routes to recovery preflight, not Start preflight",
    );
    assert(
      recoveryReadyPreview.preview?.startEnabled === false,
      "recovery-ready Preview keeps Start disabled",
    );
    assert(
      recoveryReadyPreview.preview?.resumeEnabled === false,
      "recovery-ready Preview keeps ordinary Resume disabled",
    );
    assert(
      recoveryReadyPreview.resumePlan?.code ===
        "AMBIGUOUS_SAVE_EXACT_ONE_REQUIRES_IDENTITY_RECOVERY" &&
        recoveryReadyPreview.preview?.ordinaryResumeBlockCode ===
          "AMBIGUOUS_SAVE_EXACT_ONE_REQUIRES_IDENTITY_RECOVERY",
      "recovery-ready Preview preserves ordinary Resume block code",
    );
    assert(
      recoveryReadyPreview.ambiguousSaveExactOneRecoverable === true &&
        recoveryReadyPreview.preview?.ambiguousSaveExactOneRecoverable === true,
      "trusted exact-one recovery flag is true only after recovery preflight passes",
    );
    assert(
      recoveryReadyRpcLog.filter((c) => c.name === "rpc_eaushadhi_worker_preflight")
        .length === 1 &&
        recoveryReadyRpcLog.filter((c) => c.name === "rpc_eaushadhi_worker_content_get")
          .length === 1,
      "recovery Preview collects authoritative preflight/content context once",
    );
    assert(
      !recoveryReadyRpcLog.some((c) =>
        /run_begin|run_resume|adopt|mark_|SaveData|fill|upload/i.test(c.name),
      ),
      "recovery-ready Preview performs no SaveData/run/adoption/mark/fill/upload mutation",
    );

    const incompleteCoverage = await previewForRecovery(
      makeRecoveryDeps({
        duplicateSearch: {
          ...exactOneRecoveryDuplicate,
          coverageComplete: false,
          totalCount: 2,
        },
      }),
    );
    assert(
      incompleteCoverage.ok === false &&
        incompleteCoverage.ambiguousSaveExactOneRecoverable === false,
      "incomplete duplicate coverage remains blocked from recovery",
    );

    const malformedHid = await previewForRecovery(
      makeRecoveryDeps({
        duplicateSearch: blankListEvidence({
          totalCount: 1,
          rows: [
            {
              name: EXPECTED_PORTAL_PRODUCT_NAME,
              edit: '<button class="edit_productdata">Edit</button><input type="hidden" id="hid1" value="0" />',
            },
          ],
        }),
      }),
    );
    assert(
      malformedHid.ok === false && malformedHid.ambiguousSaveExactOneRecoverable === false,
      "malformed hid remains blocked from recovery",
    );

    const multipleMatches = await previewForRecovery(
      makeRecoveryDeps({
        duplicateSearch: blankListEvidence({
          totalCount: 2,
          rows: [
            { name: EXPECTED_PORTAL_PRODUCT_NAME, edit: `<input id="hid1" value="${provenHid}" />` },
            { name: EXPECTED_PORTAL_PRODUCT_NAME, edit: `<input id="hid2" value="${provenHid}A" />` },
          ],
        }),
      }),
    );
    assert(
      multipleMatches.ok === false && multipleMatches.ambiguousSaveExactOneRecoverable === false,
      "multiple exact matches remain blocked from recovery",
    );

    const staleEditPreview = await previewForRecovery(
      makeRecoveryDeps({
        duplicateSearch: exactOneRecoveryDuplicate,
        pageState: { ...readyPage, staleEditState: true },
      }),
    );
    assert(
      staleEditPreview.code === "STALE_EDIT_STATE" &&
        staleEditPreview.ambiguousSaveExactOneRecoverable === false,
      "recovery Preview reports stale Edit page-guard code",
    );

    const nonAddPreview = await previewForRecovery(
      makeRecoveryDeps({
        duplicateSearch: exactOneRecoveryDuplicate,
        pageState: { ...readyPage, actiontype: "edit" },
      }),
    );
    assert(
      nonAddPreview.code === "NOT_ADD_MODE" &&
        nonAddPreview.ambiguousSaveExactOneRecoverable === false,
      "recovery Preview reports non-Add page-guard code",
    );

    const noMarker = await previewForRecovery(
      makeRecoveryDeps({ lastSaveOutcome: null }),
    );
    assert(
      noMarker.ambiguousSaveRecoverable === false &&
        noMarker.preview?.ambiguousSaveRecoverable === false,
      "missing durable marker keeps recovery flag false",
    );

    const preflightFail = await previewForRecovery(
      makeRecoveryDeps({ preflightThrows: "preflight down" }),
    );
    assert(
      preflightFail.ambiguousSaveRecoverable === false,
      "preflight failure keeps durable recovery flag false",
    );

    const forgedCmd = sanitizeRendererCommand({
      userConfirmed: true,
      lastSaveOutcome: "AMBIGUOUS",
      last_save_outcome: "AMBIGUOUS",
      save_outcome: "AMBIGUOUS",
      ambiguousSaveRecoverable: true,
    });
    assert(
      forgedCmd.lastSaveOutcome === undefined &&
        forgedCmd.last_save_outcome === undefined &&
        forgedCmd.save_outcome === undefined,
      "sanitize strips forged save-outcome recovery keys",
    );
    assert(
      forgedCmd.ambiguousSaveRecoverable === undefined,
      "sanitize does not accept renderer ambiguousSaveRecoverable",
    );
  }

  const previewSubmitSource = controlSrc.slice(
    controlSrc.indexOf("async function submitWorkerProductDetailsPreview"),
    controlSrc.indexOf("async function submitWorkerProductDetailsStart"),
  );
  assert(
    previewSubmitSource.includes('result?.code === "RECOVERY_PREFLIGHT_PASS"') &&
      previewSubmitSource.includes('showToast("Recovery preview ready.", "success")'),
    "renderer treats trusted recovery-ready Preview as success",
  );

  // Client-side transliteration must stay out of the portal fill path.
  {
    const fillPathSrc = createInPageFillScript();
    assert(
      !/\u015A|\u015B|transliterat/i.test(fillPathSrc),
      "fill script has no client-side transliteration helper",
    );
    assert(
      !/replace\([^)]*\u015A[^)]*\)/.test(fillPathSrc),
      "fill script does not rewrite diacritics into ASCII digraphs",
    );
    const dbFillSrc = readFileSync(
      join(root, "electron/eaushadhi-worker/portal-dom-fill.js"),
      "utf8",
    );
    assert(
      !/transliterat/i.test(dbFillSrc),
      "portal-dom-fill has no transliteration helper",
    );
  }
}

if (failed) {
  console.error(`\n${failed} assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll Product Details execution smokes passed (offline).");
