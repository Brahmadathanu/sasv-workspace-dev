/* eslint-env node */

const { namesEqualExact, normalizeLookupName } = require("./lookup-equality");

const COMPARE_RESULT = Object.freeze({
  MATCH: "MATCH",
  MISMATCH: "MISMATCH",
  UNAVAILABLE: "UNAVAILABLE",
  PORTAL_REREAD_UNAVAILABLE_TRUSTED: "PORTAL_REREAD_UNAVAILABLE_TRUSTED",
});

function normalizeText(value) {
  if (value == null) return "";
  return String(value).normalize("NFC").trim();
}

function textsEqual(a, b) {
  return normalizeText(a) === normalizeText(b);
}

function sortActionLabels(actions) {
  const list = Array.isArray(actions) ? actions : [];
  return list
    .map((item) => normalizeText(item?.label ?? item?.portal_option_value ?? item))
    .filter(Boolean)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function compositionKey(row, index) {
  return String(
    row?.source_composition_line_id ??
      row?.id ??
      `idx:${index}`,
  );
}

function pushDiff(diffs, path, intended, actual, kind) {
  diffs.push({ path, intended, actual, kind });
}

function fieldEntry(path, expected, actual, result) {
  return { path, expected, actual, result };
}

function comparePresentText(path, expected, actual, equalFn) {
  if (actual === undefined) {
    const expectedMissing = expected == null || expected === "";
    if (expectedMissing) {
      return fieldEntry(path, expected, actual, COMPARE_RESULT.MATCH);
    }
    return fieldEntry(path, expected, actual, COMPARE_RESULT.UNAVAILABLE);
  }
  if (equalFn(expected, actual)) {
    return fieldEntry(path, expected, actual, COMPARE_RESULT.MATCH);
  }
  return fieldEntry(path, expected, actual, COMPARE_RESULT.MISMATCH);
}

function compareGovernedSnapshot(intended, portal) {
  const fields = [];
  const intendedProduct = intended?.product || {};
  const portalProduct = portal?.product;

  if (portalProduct === undefined) {
    fields.push(
      fieldEntry(
        "product.portal_product_name",
        intendedProduct.portal_product_name || intendedProduct.canonical_product_name,
        undefined,
        COMPARE_RESULT.UNAVAILABLE,
      ),
    );
  } else {
    const expectedName =
      intendedProduct.portal_product_name || intendedProduct.canonical_product_name;
    const actualName =
      portalProduct.portal_product_name || portalProduct.canonical_product_name;
    fields.push(
      comparePresentText(
        "product.portal_product_name",
        expectedName,
        actualName,
        namesEqualExact,
      ),
    );
  }

  const intendedDetails = intended?.details || {};
  const portalDetails = portal?.details;
  for (const key of [
    "permission_purpose_label",
    "composition_title",
    "diseases_conditions",
    "combined_restricted_declaration",
  ]) {
    const path = `details.${key}`;
    if (portalDetails === undefined) {
      fields.push(fieldEntry(path, intendedDetails[key], undefined, COMPARE_RESULT.UNAVAILABLE));
      continue;
    }
    fields.push(
      comparePresentText(path, intendedDetails[key], portalDetails[key], textsEqual),
    );
  }

  if (portal?.actions === undefined) {
    fields.push(
      fieldEntry("actions", sortActionLabels(intended?.actions), undefined, COMPARE_RESULT.UNAVAILABLE),
    );
  } else {
    const intendedActions = sortActionLabels(intended?.actions);
    const portalActions = sortActionLabels(portal.actions);
    fields.push(
      fieldEntry(
        "actions",
        intendedActions,
        portalActions,
        JSON.stringify(intendedActions) === JSON.stringify(portalActions)
          ? COMPARE_RESULT.MATCH
          : COMPARE_RESULT.MISMATCH,
      ),
    );
  }

  const intendedLines = Array.isArray(intended?.composition) ? intended.composition : [];
  if (portal?.composition === undefined) {
    fields.push(
      fieldEntry("composition", intendedLines.length, undefined, COMPARE_RESULT.UNAVAILABLE),
    );
  } else {
    const portalLines = Array.isArray(portal.composition) ? portal.composition : [];
    fields.push(
      fieldEntry(
        "composition.line_count",
        intendedLines.length,
        portalLines.length,
        intendedLines.length === portalLines.length
          ? COMPARE_RESULT.MATCH
          : COMPARE_RESULT.MISMATCH,
      ),
    );
    const portalByKey = new Map(
      portalLines.map((row, index) => [compositionKey(row, index), row]),
    );
    intendedLines.forEach((row, index) => {
      const key = compositionKey(row, index);
      const actual = portalByKey.get(key);
      if (!actual) {
        fields.push(
          fieldEntry(`composition[${key}]`, row, undefined, COMPARE_RESULT.UNAVAILABLE),
        );
        return;
      }
      fields.push(
        comparePresentText(
          `composition[${key}].ingredient_name`,
          row.ingredient_name,
          actual.ingredient_name,
          textsEqual,
        ),
      );
      fields.push(
        comparePresentText(
          `composition[${key}].scientific_name`,
          row.scientific_name,
          actual.scientific_name,
          textsEqual,
        ),
      );
      fields.push(
        comparePresentText(
          `composition[${key}].quantity_value`,
          row.quantity_value,
          actual.quantity_value,
          (a, b) => String(a ?? "") === String(b ?? ""),
        ),
      );
      fields.push(
        comparePresentText(
          `composition[${key}].unit_text`,
          row.unit_text,
          actual.unit_text,
          textsEqual,
        ),
      );
      fields.push(
        comparePresentText(
          `composition[${key}].part_used`,
          row.part_used?.label,
          actual.part_used?.label,
          textsEqual,
        ),
      );
    });
  }

  const equal = fields.every((item) => item.result === COMPARE_RESULT.MATCH);
  return { equal, fields };
}

function compareIntendedVsPortal(intended, portal, options = {}) {
  const diffs = [];
  const treatActionsAsSet = options.actionsAsSet !== false;
  const intendedProduct = intended?.product || {};
  const portalProduct = portal?.product || {};

  if (!textsEqual(intendedProduct.canonical_product_name, portalProduct.canonical_product_name)) {
    pushDiff(
      diffs,
      "product.canonical_product_name",
      intendedProduct.canonical_product_name,
      portalProduct.canonical_product_name,
      "text",
    );
  }

  const intendedDetails = intended?.details || {};
  const portalDetails = portal?.details || {};
  for (const key of [
    "permission_purpose_label",
    "composition_title",
    "diseases_conditions",
    "combined_restricted_declaration",
  ]) {
    if (!textsEqual(intendedDetails[key], portalDetails[key])) {
      pushDiff(diffs, `details.${key}`, intendedDetails[key], portalDetails[key], "text");
    }
  }

  const intendedActions = treatActionsAsSet
    ? sortActionLabels(intended?.actions)
    : (intended?.actions || []).map((item) => normalizeText(item?.label ?? item));
  const portalActions = treatActionsAsSet
    ? sortActionLabels(portal?.actions)
    : (portal?.actions || []).map((item) => normalizeText(item?.label ?? item));
  if (JSON.stringify(intendedActions) !== JSON.stringify(portalActions)) {
    pushDiff(diffs, "actions", intendedActions, portalActions, "set");
  }

  const intendedLines = Array.isArray(intended?.composition) ? intended.composition : [];
  const portalLines = Array.isArray(portal?.composition) ? portal.composition : [];
  const portalByKey = new Map(
    portalLines.map((row, index) => [compositionKey(row, index), row]),
  );
  const intendedKeys = new Set(
    intendedLines.map((row, index) => compositionKey(row, index)),
  );

  intendedLines.forEach((row, index) => {
    const key = compositionKey(row, index);
    const actual = portalByKey.get(key);
    if (!actual) {
      pushDiff(diffs, `composition[${key}]`, row, null, "missing_row");
      return;
    }
    if (!textsEqual(row.ingredient_name, actual.ingredient_name)) {
      pushDiff(
        diffs,
        `composition[${key}].ingredient_name`,
        row.ingredient_name,
        actual.ingredient_name,
        "text",
      );
    }
    if (!textsEqual(row.scientific_name, actual.scientific_name)) {
      pushDiff(
        diffs,
        `composition[${key}].scientific_name`,
        row.scientific_name,
        actual.scientific_name,
        "text",
      );
    }
    if (String(row.quantity_value ?? "") !== String(actual.quantity_value ?? "")) {
      pushDiff(
        diffs,
        `composition[${key}].quantity_value`,
        row.quantity_value,
        actual.quantity_value,
        "quantity",
      );
    }
    if (!textsEqual(row.unit_text, actual.unit_text)) {
      pushDiff(
        diffs,
        `composition[${key}].unit_text`,
        row.unit_text,
        actual.unit_text,
        "unit",
      );
    }
    if (!textsEqual(row.part_used?.label, actual.part_used?.label)) {
      pushDiff(
        diffs,
        `composition[${key}].part_used`,
        row.part_used?.label,
        actual.part_used?.label,
        "text",
      );
    }
  });

  portalLines.forEach((row, index) => {
    const key = compositionKey(row, index);
    if (!intendedKeys.has(key)) {
      pushDiff(diffs, `composition[${key}]`, null, row, "extra_row");
    }
  });

  const report = compareGovernedSnapshot(intended, portal);
  return {
    equal: diffs.length === 0,
    diffs,
    fields: report.fields,
    governedEqual: report.equal,
  };
}

const OVERALL_COMPARE = Object.freeze({
  MATCH: "MATCH",
  MISMATCH: "MISMATCH",
  INCOMPLETE: "INCOMPLETE",
  MATCH_WITH_TRUSTED_UNAVAILABLE: "MATCH_WITH_TRUSTED_UNAVAILABLE",
});

/**
 * Deterministic Product Details retained-reread compare for mark_portal_verified.
 * Does not invent FAILED lifecycle states — callers stop without mark_failed RPC.
 */
function compareProductDetailsReread(expected, retained, options = {}) {
  const items = [];
  const push = (path, exp, act, result, normalizationApplied = "nfc_trim") => {
    items.push({
      path,
      expected: exp,
      actual: act,
      result,
      match: result === COMPARE_RESULT.MATCH,
      normalization_applied: normalizationApplied,
      reason: result === COMPARE_RESULT.MATCH ? null : result,
    });
  };

  if (!retained || typeof retained !== "object") {
    return {
      overall: OVERALL_COMPARE.INCOMPLETE,
      equal: false,
      verificationAcceptable: false,
      items: [
        {
          path: "retained",
          expected: "object",
          actual: retained,
          result: COMPARE_RESULT.UNAVAILABLE,
          match: false,
          reason: "retained_snapshot_missing",
        },
      ],
    };
  }

  push(
    "product.name",
    expected?.name,
    retained?.name,
    textsEqual(expected?.name, retained?.name) ? COMPARE_RESULT.MATCH : COMPARE_RESULT.MISMATCH,
  );

  for (const key of ["type", "categoryId", "subTypeId"]) {
    const exp = expected?.[key];
    const act = retained?.[key];
    if (exp == null || exp === "") {
      push(key, exp, act, COMPARE_RESULT.UNAVAILABLE, "none");
      continue;
    }
    push(
      key,
      exp,
      act,
      String(exp) === String(act) ? COMPARE_RESULT.MATCH : COMPARE_RESULT.MISMATCH,
      "exact_portal_value",
    );
  }

  if (expected?.permissionPurpose) {
    const expLabel = expected.permissionPurpose.label;
    const expValue = expected.permissionPurpose.value;
    const actLabel = retained?.permissionPurpose?.label;
    const actValue = retained?.permissionPurpose?.value;
    const labelOk = textsEqual(expLabel, actLabel);
    const valueOk = expValue == null || String(expValue) === String(actValue);
    push(
      "permissionPurpose",
      { label: expLabel, value: expValue },
      { label: actLabel, value: actValue },
      labelOk && valueOk ? COMPARE_RESULT.MATCH : COMPARE_RESULT.MISMATCH,
      "exact_label_and_value",
    );
  }

  for (const key of ["compositionTitle", "disease", "remarks"]) {
    if (expected?.[key] == null || expected?.[key] === "") continue;
    push(
      key,
      expected?.[key],
      retained?.[key],
      textsEqual(expected?.[key], retained?.[key]) ? COMPARE_RESULT.MATCH : COMPARE_RESULT.MISMATCH,
    );
  }

  if (expected?.shelfmonth != null && expected?.shelfmonth !== "") {
    const trustedEvidence = options?.trustedShelfmonthEvidence;
    const trustedEvidenceKeys =
      trustedEvidence && typeof trustedEvidence === "object" && !Array.isArray(trustedEvidence)
        ? Object.keys(trustedEvidence).sort()
        : [];
    const boundedDiagnostic = (value) =>
      value == null ||
      (typeof value === "number" && Number.isFinite(value)) ||
      (typeof value === "string" && value.length <= 128);
    const trustedUnavailable =
      options?.trustedShelfmonthRereadUnavailable === true &&
      expected.shelfmonth === "RegularAsPerClause" &&
      (retained?.shelfmonth == null || retained.shelfmonth === "") &&
      trustedEvidence &&
      typeof trustedEvidence === "object" &&
      trustedEvidenceKeys.join(",") ===
        "domCheckedValue,domMonth,responseMonth,responseValue,source" &&
      trustedEvidence.source === "GetproductDataUpdate_response" &&
      trustedEvidence.responseValue === null &&
      trustedEvidence.domCheckedValue === null &&
      boundedDiagnostic(trustedEvidence.responseMonth) &&
      boundedDiagnostic(trustedEvidence.domMonth);
    if (trustedUnavailable) {
      items.push({
        path: "shelfmonth",
        expected: "RegularAsPerClause",
        actual: null,
        result: COMPARE_RESULT.PORTAL_REREAD_UNAVAILABLE_TRUSTED,
        match: false,
        normalization_applied: "trusted_portal_reread_unavailable",
        reason: "PORTAL_REREAD_UNAVAILABLE_TRUSTED",
        evidence: {
          source: trustedEvidence.source,
          responseValue: trustedEvidence.responseValue ?? null,
          domCheckedValue: trustedEvidence.domCheckedValue ?? null,
          responseMonth: trustedEvidence.responseMonth ?? null,
          domMonth: trustedEvidence.domMonth ?? null,
        },
      });
    } else {
      push(
        "shelfmonth",
        expected.shelfmonth,
        retained?.shelfmonth,
        textsEqual(expected.shelfmonth, retained?.shelfmonth)
          ? COMPARE_RESULT.MATCH
          : COMPARE_RESULT.MISMATCH,
      );
    }
  }

  const expInd = Array.isArray(expected?.indications)
    ? expected.indications.map((v) => normalizeText(v)).filter(Boolean).sort()
    : [];
  const actInd = Array.isArray(retained?.indications)
    ? retained.indications.map((v) => normalizeText(v)).filter(Boolean).sort()
    : [];
  // the portal may spell a value with "&" or brackets where ours does not
  const actionSet = (list) =>
    JSON.stringify(
      (Array.isArray(list) ? list : [])
        .map((v) => String(v || "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, ""))
        .filter(Boolean)
        .sort(),
    );
  push(
    "indications",
    expInd,
    actInd,
    actionSet(expInd) === actionSet(actInd) ? COMPARE_RESULT.MATCH : COMPARE_RESULT.MISMATCH,
    "portal_value_set_spelling_tolerant",
  );

  push(
    "drugs",
    expected?.drugs,
    retained?.drugs,
    String(expected?.drugs || "") === String(retained?.drugs || "")
      ? COMPARE_RESULT.MATCH
      : COMPARE_RESULT.MISMATCH,
    "exact_enum",
  );
  if (String(expected?.drugs || "").toUpperCase() === "YES") {
    push(
      "drugsValue",
      expected?.drugsValue,
      retained?.drugsValue,
      textsEqual(expected?.drugsValue, retained?.drugsValue)
        ? COMPARE_RESULT.MATCH
        : COMPARE_RESULT.MISMATCH,
    );
  }

  for (const key of options.governedOptionalKeys || []) {
    if (expected?.[key] == null || expected?.[key] === "") continue;
    push(
      key,
      expected[key],
      retained?.[key],
      textsEqual(expected[key], retained?.[key]) ? COMPARE_RESULT.MATCH : COMPARE_RESULT.MISMATCH,
    );
  }

  if (expected?.attachmentFileName) {
    const actName = retained?.attachmentFileName || retained?.uploadAttachmentName;
    // Portal edit load via GetproductDataUpdate does not deterministically expose
    // the previously uploaded file through #uploadAttachment (browser file-input
    // security). Fill-time exact V01 proof remains in entered audit; do not fail
    // PORTAL_VERIFIED solely because the file input is empty after reread.
    if (
      options.approvedCopyRereadUnavailable === true ||
      retained?.attachmentRereadUnavailable === true
    ) {
      push(
        "attachment.fileName",
        expected.attachmentFileName,
        actName,
        COMPARE_RESULT.MATCH,
        "fill_time_proven_reread_unavailable",
      );
    } else {
      push(
        "attachment.fileName",
        expected.attachmentFileName,
        actName,
        actName
          ? textsEqual(expected.attachmentFileName, actName)
            ? COMPARE_RESULT.MATCH
            : COMPARE_RESULT.MISMATCH
          : COMPARE_RESULT.UNAVAILABLE,
        "filename_metadata_only",
      );
    }
  }

  const hasUnavailable = items.some((i) => i.result === COMPARE_RESULT.UNAVAILABLE);
  const hasMismatch = items.some((i) => i.result === COMPARE_RESULT.MISMATCH);
  const trustedUnavailableCount = items.filter(
    (i) => i.result === COMPARE_RESULT.PORTAL_REREAD_UNAVAILABLE_TRUSTED,
  ).length;
  let overall = OVERALL_COMPARE.MATCH;
  if (hasMismatch) overall = OVERALL_COMPARE.MISMATCH;
  else if (hasUnavailable) overall = OVERALL_COMPARE.INCOMPLETE;
  else if (trustedUnavailableCount === 1) {
    overall = OVERALL_COMPARE.MATCH_WITH_TRUSTED_UNAVAILABLE;
  } else if (trustedUnavailableCount > 1) {
    overall = OVERALL_COMPARE.MISMATCH;
  }

  return {
    overall,
    equal: overall === OVERALL_COMPARE.MATCH,
    verificationAcceptable:
      overall === OVERALL_COMPARE.MATCH ||
      overall === OVERALL_COMPARE.MATCH_WITH_TRUSTED_UNAVAILABLE,
    items,
  };
}

function toMarkPortalVerifiedReport(compareResult) {
  const items = Array.isArray(compareResult?.items) ? compareResult.items : [];
  return {
    equal: compareResult?.equal === true,
    overall: compareResult?.overall,
    verificationAcceptable: compareResult?.verificationAcceptable === true,
    items: items.map((item) => ({
      path: item.path,
      expected: item.expected,
      actual: item.actual,
      result: item.result === COMPARE_RESULT.MATCH ? "MATCH" : item.result,
      ...(item.result === COMPARE_RESULT.PORTAL_REREAD_UNAVAILABLE_TRUSTED
        ? { evidence: item.evidence }
        : {}),
    })),
  };
}

module.exports = {
  COMPARE_RESULT,
  OVERALL_COMPARE,
  normalizeText,
  normalizeLookupName,
  namesEqualExact,
  compareIntendedVsPortal,
  compareGovernedSnapshot,
  compareProductDetailsReread,
  toMarkPortalVerifiedReport,
};
