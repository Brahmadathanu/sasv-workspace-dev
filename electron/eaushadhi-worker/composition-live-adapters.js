/* eslint-env node */

const { normalizeCompositionReread, normalizeNativeCompositionList } = require("./composition-native-normalizer");

const EXPECTED_ORIGIN = "https://www.e-aushadhi.gov.in";
const EXPECTED_ROUTE = "/admin/addcomposition";
const LIST_INITIAL_LENGTH = 10;
const LIST_MAX_ROWS = 50;
const REFERENCE_WAIT_MS = 15000;
const BASE_OPTION_WAIT_MS = 15000;
const SAVE_OBSERVE_TIMEOUT_MS = 8000;
const SAVE_ENDPOINT_PATH = "/admin/SaveCompositionData";

function rpcArgs(input) {
  return Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));
}

function buildCompositionLiveAdapters({ productId: rawProductId, page, callRpc, getWorkerState, liveArmed, log } = {}) {
  const localProductId = Number(rawProductId);
  if (!Number.isSafeInteger(localProductId) || localProductId <= 0) throw new Error("COMPOSITION_PRODUCT_REQUIRED");
  if (!page || typeof page.evaluate !== "function") throw new Error("COMPOSITION_PAGE_UNAVAILABLE");
  if (typeof callRpc !== "function") throw new Error("COMPOSITION_RPC_UNAVAILABLE");
  const writeLog = typeof log === "function" ? log : () => {};

  async function pageIdentity(preflight, requireSaveCapability) {
    const state = typeof getWorkerState === "function" ? getWorkerState() : null;
    if (state !== "READY") return { ok: false, code: "WORKER_NOT_READY" };
    const measured = await page.evaluate(({ expectedOrigin, expectedRoute }) => {
      const url = new URL(window.location.href);
      const read = (selector) => {
        const el = document.querySelector(selector);
        const value = el && (el.value ?? el.getAttribute("value"));
        return { present: Boolean(el), value: value == null ? "" : String(value).trim() };
      };
      return {
        origin: url.origin,
        route: url.pathname.toLowerCase(),
        productid: read("#productid"),
        producthid: read("#producthid"),
        id: read("#id"),
        actiontype: read("#actiontype"),
        saveAvailable: typeof window.SaveData === "function",
        expectedOrigin,
        expectedRoute,
      };
    }, { expectedOrigin: EXPECTED_ORIGIN, expectedRoute: EXPECTED_ROUTE });
    const expectedRef = String(preflight?.portal_product_ref ?? "").trim();
    const productid = String(measured.productid?.value ?? "").trim();
    const producthid = String(measured.producthid?.value ?? "").trim();
    const actiontype = String(measured.actiontype?.value ?? "").trim();
    const id = String(measured.id?.value ?? "").trim();
    const field = (source) => ({
      present: source?.present === true,
      length: String(source?.value ?? "").trim().length,
      blank: String(source?.value ?? "").trim().length === 0,
    });
    const diagnostics = {
      productid: field(measured.productid),
      producthid: field(measured.producthid),
      id: { ...field(measured.id), classification: !measured.id?.present ? "MISSING" : !id ? "BLANK" : id === "0" ? "ZERO" : id === "-1" ? "NEGATIVE_ONE" : "NONBLANK" },
      actiontype: field(measured.actiontype),
      actionMode: !measured.actiontype?.present ? "MISSING" : !actiontype ? "BLANK" : actiontype === "add" ? "ADD" : /^(edit|update)$/i.test(actiontype) ? "EDIT_OR_UPDATE" : "OTHER",
      productidEqualsServerPortalRef: Boolean(productid && expectedRef && productid === expectedRef),
      producthidEqualsServerPortalRef: Boolean(producthid && expectedRef && producthid === expectedRef),
      productidEqualsLocalProductId: productid === String(localProductId),
      producthidEqualsLocalProductId: producthid === String(localProductId),
      productidEqualsProducthid: Boolean(productid && producthid && productid === producthid),
      nativeSaveAvailable: measured.saveAvailable === true,
    };
    if (measured.origin !== EXPECTED_ORIGIN) return { ok: false, code: "COMPOSITION_WRONG_ORIGIN", diagnostics };
    if (measured.route !== EXPECTED_ROUTE) return { ok: false, code: "COMPOSITION_WRONG_ROUTE", diagnostics };
    if (!measured.productid?.present || !productid) return { ok: false, code: "COMPOSITION_PRODUCT_TOKEN_MISSING", diagnostics };
    if (!diagnostics.productidEqualsServerPortalRef) return { ok: false, code: "COMPOSITION_PORTAL_TOKEN_MISMATCH", diagnostics };
    if (requireSaveCapability && actiontype !== "add") return { ok: false, code: "COMPOSITION_MUTATION_MODE_NOT_ADD", diagnostics };
    if (requireSaveCapability && measured.saveAvailable !== true) return { ok: false, code: "COMPOSITION_NATIVE_SAVE_UNAVAILABLE", diagnostics };
    return {
      ok: true,
      transportToken: productid,
      diagnostics,
      evidence: {
        actualRoute: measured.route,
        expectedRoute: EXPECTED_ROUTE,
        actualProductId: String(localProductId),
        expectedProductId: String(localProductId),
        actualPortalProductRef: productid,
        expectedPortalProductRef: expectedRef,
      },
    };
  }

  async function requestList(portalProductRef, length) {
    return page.evaluate(async ({ portalProductRef: token, length: boundedLength }) => {
      const params = new URLSearchParams({
        pageno: "0", length: String(boundedLength), search: "", order: "1,null", productid: token,
      });
      try {
        const response = await fetch(`../admin/LoadCompositionData?${params.toString()}`, {
          method: "POST", credentials: "same-origin", headers: { "X-Requested-With": "XMLHttpRequest" },
        });
        const data = await response.json();
        const rows = data?.Data ?? data?.data ?? data?.aaData ?? data?.rows ?? [];
        const totalRaw = data?.TotalCount ?? data?.totalCount ?? data?.recordsTotal ?? rows.length;
        return {
          settled: true,
          success: response.ok && Array.isArray(rows),
          httpStatus: response.status,
          page: 0,
          requestedLength: boundedLength,
          totalCount: Number(totalRaw),
          rows: Array.isArray(rows) ? rows : [],
        };
      } catch {
        return { settled: true, success: false, page: 0, requestedLength: boundedLength, totalCount: null, rows: [] };
      }
    }, { portalProductRef, length });
  }

  async function requestReread(id) {
    return page.evaluate(async (rowId) => {
      try {
        const response = await fetch("../admin/GetCompositionDataUpdate", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
          body: JSON.stringify({ id: rowId }),
        });
        const payload = await response.json();
        const data = payload?.Data ?? payload?.data ?? payload;
        return { settled: true, success: response.ok && data && typeof data === "object", httpStatus: response.status, data };
      } catch {
        return { settled: true, success: false, data: null };
      }
    }, id);
  }

  async function captureCompleteList(portalProductRef) {
    let native = await requestList(portalProductRef, LIST_INITIAL_LENGTH);
    if (!native.settled || !native.success || !Number.isInteger(native.totalCount) || native.totalCount < 0) {
      return { settled: true, success: false, coverageComplete: false, rows: [], code: "LIST_REQUEST_FAILED" };
    }
    if (native.totalCount > LIST_MAX_ROWS) {
      return { settled: true, success: true, coverageComplete: false, rows: [], totalCount: native.totalCount, code: "LIST_COVERAGE_LIMIT_EXCEEDED" };
    }
    if (native.rows.length !== native.totalCount && native.totalCount <= LIST_MAX_ROWS) {
      native = await requestList(portalProductRef, Math.max(native.totalCount, 1));
    }
    if (
      !native.settled || !native.success || native.page !== 0 ||
      native.requestedLength < native.totalCount || native.rows.length !== native.totalCount
    ) return { settled: true, success: false, coverageComplete: false, rows: [], code: "LIST_COVERAGE_INCOMPLETE" };
    const parsedIds = [];
    const rereads = [];
    const { parseNativeCompositionRowId } = require("./composition-native-normalizer");
    for (const row of native.rows) {
      const parsed = parseNativeCompositionRowId(row);
      if (!parsed.ok) return { settled: true, success: false, coverageComplete: false, rows: [], code: parsed.code };
      parsedIds.push(parsed.rowId);
      const reread = await requestReread(parsed.rowId);
      if (!reread.settled || !reread.success) return { settled: true, success: false, coverageComplete: false, rows: [], code: "LIST_REREAD_FAILED" };
      rereads.push(reread.data);
    }
    const normalized = normalizeNativeCompositionList({
      rows: native.rows, rereads, totalCount: native.totalCount, requestedLength: native.requestedLength,
    });
    if (!normalized.ok) return { settled: true, success: false, coverageComplete: false, rows: [], code: normalized.code };
    return {
      settled: true,
      success: true,
      coverageComplete: true,
      page: 0,
      requestedLength: native.requestedLength,
      totalCount: native.totalCount,
      rowIds: parsedIds,
      rows: normalized.rows,
    };
  }

  async function loadAuthority({ requireEditPermission = false, requireSaveCapability = false } = {}) {
    const permission = await callRpc("rpc_eaushadhi_require_permission", { p_edit: requireEditPermission === true });
    if (permission == null) return { ok: false, code: "COMPOSITION_PERMISSION_DENIED" };
    const preflight = await callRpc("rpc_eaushadhi_composition_execution_preflight", { p_product_id: localProductId });
    if (!preflight || typeof preflight !== "object") return { ok: false, code: "COMPOSITION_PREFLIGHT_MISSING" };
    const content = await callRpc("rpc_eaushadhi_worker_content_get", {
      p_product_id: localProductId,
      p_expected_workflow_row_version: Number(preflight.workflow_row_version),
    });
    const identity = await pageIdentity(preflight, requireSaveCapability === true);
    if (!identity.ok) return { ok: false, code: identity.code, message: "Could not open this product's Composition page. Open it on the portal, then try again.", pageIdentityDiagnostics: identity.diagnostics || null };
    const portalListEvidence = await captureCompleteList(identity.transportToken);
    if (!portalListEvidence.coverageComplete) {
      return { ok: false, code: portalListEvidence.code || "LIST_COVERAGE_INCOMPLETE", message: "Complete Composition list was not proven." };
    }
    return { ok: true, preflight, content, pageIdentityEvidence: identity.evidence, pageIdentityDiagnostics: identity.diagnostics, portalListEvidence };
  }

  async function fillTarget(target) {
    const fields = {
      ingredientName: target?.ingredient_name,
      scientificName: target?.scientific_name,
      ingredientType: target?.ingredient_type?.portal_option_value,
      ingredientForm: target?.ingredient_form?.portal_option_value,
      partUsed: target?.part_used?.portal_option_value,
      quantity: target?.quantity_value,
      measurement: target?.measurement?.portal_option_value,
      reference: target?.reference?.portal_value,
    };
    if (Object.values(fields).some((value) => value == null || String(value).trim() === "")) throw new Error("TARGET_PROJECTION_INCOMPLETE");
    const result = await page.evaluate(async ({ fields: values, waitMs }) => {
      // which field stopped the fill, and what its list held, for the worker log
      let stoppedAt = null;
      const seen = (selectors, value) => {
        const el = selectors.map((s) => document.querySelector(s)).find(Boolean);
        stoppedAt = { field: selectors[0], present: Boolean(el), disabled: Boolean(el?.disabled), options: el?.options ? el.options.length : null, wanted: String(value), has: Boolean(el?.options && [...el.options].some((o) => String(o.value) === String(value))) };
      };
      try {
      const one = (selectors) => selectors.map((s) => document.querySelector(s)).find(Boolean) || null;
      const text = (selectors, value) => {
        const el = one(selectors); if (!el) throw new Error("FIELD_MISSING");
        // the portal fills "AS PER TEXT" itself, and its typing rule on Quantity would delete the letters again
        if (String(value) === "AS PER TEXT") { el.value = String(value); return; }
        el.value = String(value); el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true }));
      };
      // the portal locks Form of Ingredients itself; a locked list is fine only when it already holds the approved value
      const lockedAsWanted = (el, selectors, value) => selectors.includes("#ingredientFormId") && el.disabled && el.value === String(value);
      const select = (selectors, value) => {
        const el = one(selectors); if (!el) throw new Error("SELECT_MISSING");
        if (lockedAsWanted(el, selectors, value)) return el;
        if (el.disabled) { seen(selectors, value); throw new Error("SELECT_VALUE_UNPROVEN"); }
        const options = [...el.options].filter((o) => String(o.value) === String(value));
        if (options.length !== 1 || !String(value) || String(value) === "-1") { seen(selectors, value); throw new Error("SELECT_VALUE_UNPROVEN"); }
        el.value = String(value); el.dispatchEvent(new Event("change", { bubbles: true })); return el;
      };
      const waitForSelect = async (selectors, value) => {
        const end = Date.now() + waitMs;
        while (Date.now() < end) {
          const el = one(selectors);
          const options = el ? [...el.options].filter((o) => String(o.value) === String(value)) : [];
          if (el && (!el.disabled || lockedAsWanted(el, selectors, value)) && String(value) && String(value) !== "-1" && options.length === 1) return el;
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        seen(selectors, value);
        throw new Error("BASE_OPTION_NOT_READY");
      };
      const typeSelectors = ["#ddlType1", "#ingredientTypeId", "select[name='ingredientTypeId']"];
      const formSelectors = ["#ddlForm1", "#ingredientFormId", "select[name='ingredientFormId']"];
      const partSelectors = ["#ddlPart1", "#partuseId", "select[name='partuseId']"];
      const unitSelectors = ["#ddlUnit1", "#unitId", "select[name='unitId']"];
      await Promise.all([
        waitForSelect(typeSelectors, values.ingredientType),
        waitForSelect(formSelectors, values.ingredientForm),
        waitForSelect(partSelectors, values.partUsed),
        waitForSelect(unitSelectors, values.measurement),
      ]);
      select(typeSelectors, values.ingredientType);
      const reference = one(["#ddlRef1", "#referenceId", "select[name='referenceId']"]);
      const end = Date.now() + waitMs;
      let referenceReady = false;
      while (Date.now() < end) {
        if (reference && !reference.disabled && [...reference.options].filter((o) => String(o.value) === String(values.reference)).length === 1) {
          referenceReady = true;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      if (!referenceReady) { seen(["#referenceId", "#ddlRef1"], values.reference); throw new Error("REFERENCE_OPTION_NOT_READY"); }
      select(["#ddlRef1", "#referenceId", "select[name='referenceId']"], values.reference);
      text(["#txtIng1", "#ingredientName", "input[name='ingredientName']"], values.ingredientName);
      text(["#txtBotanical1", "#botanicalName", "input[name='botanicalName']"], values.scientificName);
      select(formSelectors, values.ingredientForm);
      select(partSelectors, values.partUsed);
      text(["#txtQty1", "#quantity", "input[name='quantity']"], values.quantity);
      select(unitSelectors, values.measurement);
      return { ok: true };
      } catch (error) {
        return { ok: false, code: String(error?.message || "COMPOSITION_FILL_FAILED"), stoppedAt };
      }
    }, { fields, waitMs: Math.max(REFERENCE_WAIT_MS, BASE_OPTION_WAIT_MS) });
    if (!result?.ok) {
      writeLog({ phase: "composition-fill", productId: localProductId, error: `${result?.code} ${JSON.stringify(result?.stoppedAt || null)}` });
      throw new Error(result?.code || "COMPOSITION_FILL_FAILED");
    }
    return result;
  }

  async function verifyFilledTarget(target, expectedPortalProductRef) {
    const expected = {
      ingredientName: String(target?.ingredient_name ?? "").normalize("NFC").trim(),
      scientificName: String(target?.scientific_name ?? "").normalize("NFC").trim(),
      ingredientType: String(target?.ingredient_type?.portal_option_value ?? "").trim(),
      ingredientForm: String(target?.ingredient_form?.portal_option_value ?? "").trim(),
      partUsed: String(target?.part_used?.portal_option_value ?? "").trim(),
      quantity: String(target?.quantity_value ?? "").replace(/\.0+$/, "").trim(),
      measurement: String(target?.measurement?.portal_option_value ?? "").trim(),
      reference: String(target?.reference?.portal_value ?? "").trim(),
    };
    if (Object.values(expected).some((value) => !value)) return { ok: false, code: "TARGET_PROJECTION_INCOMPLETE" };
    const preflight = { portal_product_ref: expectedPortalProductRef };
    const identity = await pageIdentity(preflight, true);
    if (!identity.ok) return identity;
    const checked = await page.evaluate(({ expected: values }) => {
      const one = (selectors) => selectors.map((s) => document.querySelector(s)).find(Boolean) || null;
      const read = (selectors) => String(one(selectors)?.value ?? "").normalize("NFC").trim();
      const canonicalQuantity = (value) => {
        if (value === "AS PER TEXT") return value;
        if (!/^\+?\d+(?:\.\d+)?$/.test(value)) return null;
        const [whole, fraction = ""] = value.replace(/^\+/, "").split(".");
        const integer = whole.replace(/^0+(?=\d)/, "") || "0";
        const decimal = fraction.replace(/0+$/, "");
        return decimal ? `${integer}.${decimal}` : integer;
      };
      const actual = {
        ingredientName: read(["#txtIng1", "#ingredientName", "input[name='ingredientName']"]),
        scientificName: read(["#txtBotanical1", "#botanicalName", "input[name='botanicalName']"]),
        ingredientType: read(["#ddlType1", "#ingredientTypeId", "select[name='ingredientTypeId']"]),
        ingredientForm: read(["#ddlForm1", "#ingredientFormId", "select[name='ingredientFormId']"]),
        partUsed: read(["#ddlPart1", "#partuseId", "select[name='partuseId']"]),
        quantity: read(["#txtQty1", "#quantity", "input[name='quantity']"]),
        measurement: read(["#ddlUnit1", "#unitId", "select[name='unitId']"]),
        reference: read(["#ddlRef1", "#referenceId", "select[name='referenceId']"]),
      };
      const selectProofs = {
        ingredientType: ["#ddlType1", "#ingredientTypeId", "select[name='ingredientTypeId']"],
        ingredientForm: ["#ddlForm1", "#ingredientFormId", "select[name='ingredientFormId']"],
        partUsed: ["#ddlPart1", "#partuseId", "select[name='partuseId']"],
        measurement: ["#ddlUnit1", "#unitId", "select[name='unitId']"],
        reference: ["#ddlRef1", "#referenceId", "select[name='referenceId']"],
      };
      const unprovenSelects = Object.entries(selectProofs).filter(([key, selectors]) => {
        const el = one(selectors);
        // Form of Ingredients is locked by the portal after filling: accept it only holding the approved value
        const locked = el?.disabled && !(key === "ingredientForm" && el.value === values[key]);
        return !el || locked || !values[key] || values[key] === "-1" || [...el.options].filter((option) => String(option.value) === values[key]).length !== 1;
      }).map(([key]) => key);
      if (unprovenSelects.length) {
        return { ok: false, code: "POST_FILL_SELECT_MISMATCH", diagnostics: { mismatchFields: unprovenSelects.slice(0, 5) } };
      }
      const mismatches = Object.keys(values).filter((key) =>
        key === "quantity"
          ? canonicalQuantity(actual[key]) !== canonicalQuantity(values[key])
          : actual[key] !== values[key],
      );
      return mismatches.length
        ? { ok: false, code: "POST_FILL_FIELD_MISMATCH", diagnostics: { mismatchFields: mismatches.slice(0, 8) } }
        : { ok: true, code: "POST_FILL_VERIFIED" };
    }, { expected });
    if (!checked?.ok) {
      // which fields the last check before Save refused, for the worker log (names only)
      writeLog({ phase: "composition-check", productId: localProductId, error: `${checked?.code} ${JSON.stringify(checked?.diagnostics || null)}` });
    }
    return checked;
  }

  async function invokeSaveOnce(runId) {
    if (liveArmed !== true) return { invoked: false, invokeCount: 0, settled: true, noMutationProven: true };
    writeLog({ phase: "composition-save", runId, productId: localProductId });
    // the portal refuses a second save from the same page load, so the next line starts on a reloaded page
    await page.evaluate(() => { window.__sasvSaved = true; });
    const capability = await page.evaluate(() => ({
      actionMode: String(document.querySelector("#actiontype")?.value ?? document.querySelector("input[name='actiontype']")?.value ?? ""),
      saveAvailable: typeof window.SaveData === "function",
    }));
    if (capability.actionMode !== "add") {
      return { invoked: false, invokeCount: 0, settled: true, noMutationProven: true, rejectionReason: "NATIVE_ACTION_MODE_NOT_ADD" };
    }
    if (capability.saveAvailable !== true) {
      return { invoked: false, invokeCount: 0, settled: true, noMutationProven: true, rejectionReason: "NATIVE_SAVE_UNAVAILABLE" };
    }

    const matchingRequests = [];
    const matchingResponses = [];
    const isNativeSave = (request) => {
      try {
        const url = new URL(request.url());
        return request.method() === "POST" && url.origin === EXPECTED_ORIGIN && url.pathname === SAVE_ENDPOINT_PATH;
      } catch {
        return false;
      }
    };
    const onRequest = (request) => {
      if (isNativeSave(request)) matchingRequests.push(request);
    };
    const onResponse = (response) => {
      if (isNativeSave(response.request())) matchingResponses.push(response);
    };
    page.on("request", onRequest);
    page.on("response", onResponse);

    let invocation;
    try {
      invocation = await page.evaluate(() => {
        const actionMode = String(document.querySelector("#actiontype")?.value ?? document.querySelector("input[name='actiontype']")?.value ?? "");
        if (actionMode !== "add" || typeof window.SaveData !== "function") {
          return { invoked: false, returnedFalse: false };
        }
        const returned = window.SaveData();
        return { invoked: true, returnedFalse: returned === false };
      });
      const deadline = Date.now() + SAVE_OBSERVE_TIMEOUT_MS;
      while (Date.now() < deadline && matchingResponses.length === 0 && matchingRequests.length <= 1) {
        if (invocation?.returnedFalse === true && matchingRequests.length === 0) break;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      if (matchingResponses.length > 0) await new Promise((resolve) => setTimeout(resolve, 50));
    } finally {
      page.off("request", onRequest);
      page.off("response", onResponse);
    }

    if (invocation?.invoked !== true) {
      return { invoked: false, invokeCount: 0, settled: true, noMutationProven: true, rejectionReason: "NATIVE_ACTION_MODE_NOT_ADD" };
    }
    if (invocation.returnedFalse === true && matchingRequests.length === 0) {
      return {
        invoked: true, invokeCount: 1, settled: true, transportSuccess: false,
        businessSuccess: false, responseParsed: false, matchingRequestCount: 0,
        noMutationProven: true, rejectionReason: "NATIVE_SAVE_VALIDATION_REJECTED",
      };
    }
    if (matchingRequests.length !== 1 || matchingResponses.length !== 1) {
      return {
        invoked: true, invokeCount: 1, settled: false, transportSuccess: false,
        businessSuccess: false, responseParsed: false, matchingRequestCount: matchingRequests.length,
      };
    }
    const response = matchingResponses[0];
    let payload;
    let responseParsed = false;
    try {
      const raw = await response.text();
      if (raw.length <= 8192) {
        payload = JSON.parse(raw);
        responseParsed = payload != null && typeof payload === "object";
      }
    } catch {
      responseParsed = false;
    }
    return {
      invoked: true,
      invokeCount: 1,
      settled: true,
      transportSuccess: response.ok() === true,
      httpStatus: response.status(),
      responseParsed,
      businessSuccess: responseParsed && String(payload.status) === "1",
      matchingRequestCount: 1,
    };
  }

  async function rereadRow(rowId) {
    const native = await requestReread(rowId);
    if (!native.settled || !native.success) return { ok: false, code: "REREAD_FAILED" };
    const normalized = normalizeCompositionReread(native.data, rowId);
    return normalized.ok
      ? { ok: true, row: normalized.row, evidence: native.data }
      : normalized;
  }

  return {
    loadAuthority,
    recheckMutationIdentity: (portalProductRef) => pageIdentity(
      { portal_product_ref: portalProductRef },
      true,
    ),
    fillTarget,
    verifyFilledTarget,
    invokeSaveOnce,
    rereadRow,
    armRun: (args) => callRpc("rpc_eaushadhi_composition_run_arm", rpcArgs({
      p_product_id: args.productId,
      p_target_source_composition_line_id: args.targetSourceCompositionLineId,
      p_expected_workflow_row_version: args.expectedWorkflowRowVersion,
      p_expected_content_hash: args.expectedContentHash,
      p_expected_stage_row_version: args.expectedStageRowVersion,
      p_page_identity_evidence: args.pageIdentityEvidence,
      p_before_list_evidence: args.beforeListEvidence,
      p_planner_report: args.plannerReport,
    })),
    recordSave: (args) => callRpc("rpc_eaushadhi_composition_run_record_save", {
      p_run_id: args.runId,
      p_expected_stage_row_version: args.expectedStageRowVersion,
      p_expected_content_hash: args.expectedContentHash,
      p_outcome: args.outcome,
      p_save_evidence: args.saveEvidence,
    }),
    verifyRow: (args) => callRpc("rpc_eaushadhi_composition_run_verify_row", {
      p_run_id: args.runId,
      p_expected_stage_row_version: args.expectedStageRowVersion,
      p_expected_content_hash: args.expectedContentHash,
      p_after_list_evidence: args.afterListEvidence,
      p_reread_evidence: args.rereadEvidence,
      p_planner_report: args.plannerReport,
      p_resolved_portal_row_id: args.resolvedPortalRowId,
    }),
    markStageVerified: (args) => callRpc("rpc_eaushadhi_composition_stage_mark_portal_verified", {
      p_product_id: args.productId,
      p_expected_stage_row_version: args.expectedStageRowVersion,
      p_expected_workflow_row_version: args.expectedWorkflowRowVersion,
      p_expected_content_hash: args.expectedContentHash,
      p_final_list_evidence: args.finalListEvidence,
      p_planner_report: args.plannerReport,
    }),
  };
}

module.exports = {
  EXPECTED_ORIGIN,
  EXPECTED_ROUTE,
  LIST_INITIAL_LENGTH,
  LIST_MAX_ROWS,
  buildCompositionLiveAdapters,
};
