/**
 * e-Aushadhi Review & Control — helper smoke.
 */
import {
  AUTOSAVE_DEBOUNCE_MS,
  PROVENANCE,
  QUEUE_FILTERS,
  QUEUE_RENDER_CHUNK,
  actionsDirty,
  applyCombinedRestrictedDeclaration,
  CANONICAL_PROMOTE_NOTES,
  CANONICAL_VERIFY_NOTES,
  canPromoteFormulation,
  canVerifyActionSet,
  canVerifyClassification,
  canVerifyCompositionLine,
  canVerifyProductDetails,
  canVerifyProductWorkflow,
  canCorrectWorkingSourceLine,
  canEditReviewedSection,
  canReopenReviewedSection,
  canSubmitSourceResolution,
  canSubmitPostEntryIngredientFormReconcile,
  canSubmitWorkingSourceCorrection,
  classificationDirty,
  classificationDraftFromReview,
  classificationSuggestionCopy,
  classificationVerifyPendingCopy,
  CLASSIFICATION_SUBTYPE_INDEPENDENCE_NOTE,
  clearIncompatibleClassificationChildren,
  classifyRpcError,
  combinedRestrictedDeclarationState,
  composeActionsDraft,
  detailsDraftFromReview,
  detailsDirty,
  DOCUMENT_PURPOSE,
  ERROR_KIND,
  effectiveOptionId,
  eligibleIngredientFormReconcileOptions,
  evidenceFileExtension,
  evidenceFileNameMatchesExpected,
  evidenceFileTypeMatchesExtension,
  filterCompositionLines,
  filterQueueRows,
  formatIssueDetails,
  formatRawQuantityDisplay,
  formatShowingCount,
  formatVerifiedTotal,
  governedCopyUploadReady,
  isNonstandardQuantityText,
  isVerifiedStatus,
  isFillEligibleClassificationOption,
  isEligibleIngredientFormReconcileOption,
  issuesForLine,
  lineDirty,
  lineDraftFromRow,
  lineHasBlockerOrError,
  lineHasDefaultSuggestion,
  lineHasLiveIssue,
  lineHasResolvableSourceIssue,
  lineSelectionsComplete,
  neverMapInternalDosageToPortalSubtype,
  selectableClassificationOptions,
  resolveClassificationSubtypeMode,
  matchesQueueFilter,
  mergePreservedLineDraft,
  nextQueueRenderCount,
  nextRequiredAction,
  nextRovingIndex,
  openErrorOrBlockerCount,
  parseOptionalNumericQuantity,
  preEntryReopenAvailability,
  postEntryIngredientFormReconcileAvailability,
  POST_ENTRY_COMPOSITION_RECONCILIATION_V1_PRODUCT_ID,
  PRE_ENTRY_REOPEN_STARTED_REASON,
  PRE_ENTRY_REOPEN_STATUS_UNAVAILABLE_REASON,
  productDetailsVerifyPendingCopy,
  provenanceLabel,
  proposeQuantityText,
  resetQueueRenderCount,
  resolveFieldProvenance,
  shouldAppendQueueChunk,
  shouldApplyPromoteNotesDefault,
  shouldApplyVerifyNotesDefault,
  shouldSyncQuantityText,
  snapshotQueueView,
  suggestionFieldMode,
  summarizeVerifyReviewedLines,
  syncWorkingSourceQuantityDraft,
  toggleVocabActionDraft,
  validateEvidenceFile,
  verifyProductUnavailableReason,
  verifyReviewedConfirmLabel,
  verifyReviewedEmptyGuidance,
  visibleQueueRows,
  workingSourceChanges,
} from "../public/shared/js/eaushadhi-review-helpers.js";

let failed = 0;

function assert(cond, msg) {
  if (!cond) {
    failed += 1;
    console.error("FAIL", msg);
  } else {
    console.log("OK", msg);
  }
}

const dummyBasis = {
  basis: "latest_resolution_plus_historical_portal_mapping",
  ingredient_type: { mode: "DUMMY_REVIEW_DEFAULT", rule: "DEFAULT_ACTIVE_INGREDIENTS_WHEN_UNRESOLVED" },
  ingredient_form: { mode: "DUMMY_REVIEW_DEFAULT" },
  part_used: { mode: "DUMMY_REVIEW_DEFAULT" },
};

const exactBasis = {
  basis: "latest_resolution_plus_historical_portal_mapping",
  ingredient_type: { mode: "HISTORICAL_PORTAL_MAPPING" },
  measurement_unit: { mode: "SOURCE_UNIT_MATCH" },
};

assert(QUEUE_FILTERS.some((item) => item.id === "ayurveda"), "Ayurveda filter exists");
assert(QUEUE_FILTERS.some((item) => item.id === "classical"), "Classical filter exists");

assert(
  resolveFieldProvenance({
    reviewStatus: "VERIFIED",
    selectedId: 1,
    suggestedId: 2,
    suggestionBasis: dummyBasis,
    fieldKey: "ingredient_type",
  }) === PROVENANCE.VERIFIED,
  "verified wins over dummy/manual",
);

assert(
  resolveFieldProvenance({
    reviewStatus: "PENDING",
    selectedId: 9,
    suggestedId: 2,
    suggestionBasis: dummyBasis,
    fieldKey: "ingredient_type",
  }) === PROVENANCE.MANUALLY_CHANGED,
  "selected != suggested is manually changed",
);

assert(
  resolveFieldProvenance({
    reviewStatus: "PENDING",
    selectedId: 2,
    suggestedId: 2,
    suggestionBasis: dummyBasis,
    fieldKey: "ingredient_type",
  }) === PROVENANCE.DEFAULT_SUGGESTION,
  "DUMMY_REVIEW_DEFAULT uses suggestion_basis not labels",
);

assert(
  resolveFieldProvenance({
    reviewStatus: "IN_REVIEW",
    selectedId: 4,
    suggestedId: 4,
    suggestionBasis: exactBasis,
    fieldKey: "ingredient_type",
  }) === PROVENANCE.EXACT_SUGGESTION,
  "non-dummy mode is exact suggestion",
);

assert(
  resolveFieldProvenance({
    reviewStatus: "PENDING",
    selectedId: null,
    suggestedId: null,
    suggestionBasis: dummyBasis,
    fieldKey: "measurement_unit",
  }) === PROVENANCE.NO_SUGGESTION,
  "missing suggested id is no suggestion",
);

assert(
  suggestionFieldMode(JSON.stringify(dummyBasis), "ingredient_form") ===
    "DUMMY_REVIEW_DEFAULT",
  "suggestion_basis JSON string is parsed",
);

assert(provenanceLabel(PROVENANCE.DEFAULT_SUGGESTION) === "Default suggestion", "provenance label");

const queue = [
  {
    product_id: 1,
    product_name: "Dasamularishtam",
    system_label: "Ayurveda",
    medicine_class_label: "Classical",
    review_status: "PENDING",
    open_blockers: 2,
    is_ready_for_entry: false,
  },
  {
    product_id: 2,
    product_name: "Amukkara Chooranam",
    system_label: "Siddha",
    medicine_class_label: "Proprietary",
    review_status: "IN_REVIEW",
    open_blockers: 0,
    is_ready_for_entry: false,
  },
  {
    product_id: 3,
    product_name: "Ready Oil",
    system_label: "Ayurveda",
    medicine_class_label: "Proprietary",
    review_status: "VERIFIED",
    open_blockers: 0,
    is_ready_for_entry: true,
  },
];

assert(matchesQueueFilter(queue[0], "ayurveda"), "Ayurveda filter matches system_label");
assert(matchesQueueFilter(queue[1], "siddha"), "Siddha filter matches system_label");
assert(matchesQueueFilter(queue[0], "classical"), "Classical filter matches medicine class");
assert(matchesQueueFilter(queue[1], "proprietary"), "Proprietary filter matches medicine class");
assert(matchesQueueFilter(queue[0], "blocked"), "Blocked filter uses open_blockers");
assert(matchesQueueFilter(queue[2], "ready"), "Ready filter uses is_ready_for_entry");
assert(filterQueueRows(queue, { search: "amukkara" }).length === 1, "search by product name");
assert(
  filterQueueRows(queue, { reviewLens: "pending", systemLens: "ayurveda", classLens: "classical" })
    .map((row) => row.product_id)
    .join(",") === "1",
  "combined review/system/class filters",
);
assert(
  filterQueueRows(queue, { reviewLens: "verified", systemLens: "siddha" }).length === 0,
  "combined lenses can empty the queue",
);
assert(formatVerifiedTotal(4, 12) === "4 / 12", "verified/total format");
assert(QUEUE_RENDER_CHUNK === 40, "queue chunk size is 40");
assert(resetQueueRenderCount(133) === 40, "reset render count uses first chunk");
assert(resetQueueRenderCount(12) === 12, "reset render count does not exceed filtered total");
assert(nextQueueRenderCount(0, 133) === 40, "first chunk from empty count");
assert(nextQueueRenderCount(40, 133) === 80, "render next chunk");
assert(nextQueueRenderCount(120, 133) === 133, "final chunk is remainder");
assert(visibleQueueRows(Array.from({ length: 133 }, (_, i) => i), 40).length === 40, "visible slice length");
assert(
  visibleQueueRows([1, 2, 3], 40).join(",") === "1,2,3",
  "visible slice does not invent rows",
);
assert(formatShowingCount(40, 133) === "Showing 40 of 133", "showing count copy");
assert(
  shouldAppendQueueChunk({ scrollTop: 900, clientHeight: 200, scrollHeight: 1000 }) === true,
  "near-bottom append",
);
assert(
  shouldAppendQueueChunk({ scrollTop: 0, clientHeight: 200, scrollHeight: 1000 }) === false,
  "not near bottom",
);
const preserved = snapshotQueueView({
  search: "oil",
  reviewLens: "pending",
  systemLens: "ayurveda",
  classLens: "classical",
  renderedCount: 80,
  scrollTop: 420,
});
assert(preserved.renderedCount === 80 && preserved.scrollTop === 420, "queue view snapshot keeps scroll/chunk");
assert(
  nextRequiredAction({ reviewStatus: "PENDING" }).label === "Next: Review Product Details",
  "next action: details",
);
assert(
  nextRequiredAction({
    reviewStatus: "VERIFIED",
    queueRow: { composition_review_complete: false, composition_lines: 4, verified_lines: 1 },
  }).label === "Next: Review Composition",
  "next action: composition",
);
assert(
  nextRequiredAction({
    reviewStatus: "VERIFIED",
    queueRow: { composition_review_complete: true },
    evidence: { pharmacological_action_present: false },
  }).label === "Next: Review Pharmacological Action",
  "next action: pharmacological action",
);
assert(
  nextRequiredAction({
    reviewStatus: "VERIFIED",
    queueRow: { composition_review_complete: true },
    evidence: {
      pharmacological_action_present: true,
      approved_product_copy_present: false,
    },
  }).label === "Next: Approved Product Copy pending",
  "next action: product copy",
);
assert(
  nextRequiredAction({
    reviewStatus: "VERIFIED",
    queueRow: { composition_review_complete: true, is_ready_for_entry: false },
    evidence: {
      pharmacological_action_present: true,
      approved_product_copy_present: true,
      approved_formulation_present: false,
    },
  }).label === "Next: Promote verified formulation when eligible",
  "next action: promote",
);

assert(nextRovingIndex(0, 6, "ArrowRight") === 1, "roving next");
assert(nextRovingIndex(5, 6, "ArrowRight", { wrap: true }) === 0, "roving wrap");
assert(nextRovingIndex(5, 6, "ArrowRight", { wrap: false }) === 5, "roving clamp");
assert(nextRovingIndex(2, 6, "Home") === 0, "roving home");
assert(nextRovingIndex(2, 6, "End") === 5, "roving end");

const dummyLine = {
  source_composition_line_id: 10,
  raw_ingredient_name: "Asvagandha",
  raw_scientific_name: "Withania somnifera",
  raw_part_used: "Tuberous Root",
  source_row_no: 12,
  review_status: "PENDING",
  suggestion_basis: dummyBasis,
};
const verifiedLine = {
  source_composition_line_id: 11,
  raw_ingredient_name: "Guggulu",
  raw_scientific_name: "Commiphora",
  raw_part_used: "Resin",
  source_row_no: 13,
  review_status: "VERIFIED",
  suggestion_basis: exactBasis,
};
const liveIssues = [
  { source_composition_line_id: 10, severity: "ERROR", status: "OPEN" },
];
assert(lineHasDefaultSuggestion(dummyLine) === true, "dummy suggestion_basis is default suggestion");
assert(lineHasDefaultSuggestion(verifiedLine) === false, "historical mapping is not default suggestion");
assert(lineHasLiveIssue(liveIssues, 10) === true, "open error counts as issue");
assert(
  filterCompositionLines([dummyLine, verifiedLine], liveIssues, { search: "withania" }).length === 1,
  "composition search scientific name",
);
assert(
  filterCompositionLines([dummyLine, verifiedLine], liveIssues, { reviewLens: "verified" }).length === 1,
  "composition review lens",
);
assert(
  filterCompositionLines([dummyLine, verifiedLine], liveIssues, { attention: "issues" }).length === 1,
  "composition issues attention",
);
assert(
  filterCompositionLines([dummyLine, verifiedLine], liveIssues, {
    search: "asvagandha",
    reviewLens: "verified",
    attention: "issues",
  }).length === 0,
  "combined composition filters can match none",
);
assert(
  filterCompositionLines([dummyLine, verifiedLine], liveIssues, {
    attention: "default_suggestions",
  }).length === 1,
  "default suggestion attention filter",
);

const issues = [
  { source_composition_line_id: 10, severity: "BLOCKER", status: "OPEN" },
  { source_composition_line_id: 10, severity: "WARNING", status: "OPEN" },
  { source_composition_line_id: 11, severity: "ERROR", status: "OPEN" },
];
assert(issuesForLine(issues, 10).length === 2, "line-linked issues");
assert(lineHasBlockerOrError(issues, 10) === true, "blocker flags composition row");
assert(openErrorOrBlockerCount(issues) === 2, "error/blocker count ignores warnings");
assert(
  formatIssueDetails({ raw_unit_text: "µL", message: "portal option missing" }).includes("µL"),
  "issue details expose useful keys",
);

assert(effectiveOptionId(null, 88) === "88", "effective option prefers selected then suggested");
assert(
  lineSelectionsComplete({
    ingredientTypeOptionId: 1,
    ingredientFormOptionId: 2,
    partUsedOptionId: 3,
    measurementOptionId: 4,
  }),
  "complete line selections",
);

const review = {
  selected_permission_purpose_term_id: null,
  suggested_permission_purpose_term_id: 5,
  selected_composition_title: "Title",
  selected_diseases_conditions_text: "Fever",
  selected_contains_bhang: false,
  review_notes: "",
  row_version: 3,
};
const draft = detailsDraftFromReview(review);
assert(draft.permissionPurposeTermId === "5", "details draft uses suggested purpose when selected empty");
assert(detailsDirty({ ...draft, compositionTitle: "X" }, draft) === true, "details dirty detect");

const lineRow = {
  source_composition_line_id: 10,
  selected_ingredient_type_option_id: null,
  suggested_ingredient_type_option_id: 2,
  selected_ingredient_form_option_id: 3,
  suggested_ingredient_form_option_id: 3,
  selected_part_used_option_id: 4,
  suggested_part_used_option_id: 4,
  selected_measurement_option_id: 5,
  suggested_measurement_option_id: 5,
  review_notes: "",
  row_version: 1,
};
const lineDraft = lineDraftFromRow(lineRow);
assert(lineDraft.ingredientTypeOptionId === "2", "line draft prefills suggested");
assert(lineDirty({ ...lineDraft, reviewNotes: "check" }, lineDraft), "line dirty notes");
assert(actionsDirty(["A", "B"], ["A", "B"]) === false, "actions not dirty");
assert(actionsDirty(["B", "A"], ["A", "B"]) === true, "action order is dirty");

const merged = mergePreservedLineDraft(
  { ...lineRow, row_version: 8 },
  { ...lineDraft, ingredientTypeOptionId: "99", rowVersion: 1 },
);
assert(merged.preserved === true, "stale merge preserves local draft");
assert(merged.draft.rowVersion === 8, "stale merge takes server row version");
assert(merged.draft.ingredientTypeOptionId === "99", "stale merge keeps local selection");

assert(
  canPromoteFormulation({
    canEdit: true,
    productReviewStatus: "VERIFIED",
    compositionReviewComplete: true,
    verifiedLines: 4,
    compositionLines: 4,
    openBlockers: 0,
    errorOrBlockerIssueCount: 0,
    approvedFormulationPresent: false,
    workflowRowVersion: 6,
  }) === true,
  "promote gate true when prerequisites hold",
);
assert(
  canPromoteFormulation({
    canEdit: true,
    productReviewStatus: "VERIFIED",
    compositionReviewComplete: true,
    openBlockers: 0,
    errorOrBlockerIssueCount: 1,
    approvedFormulationPresent: false,
    workflowRowVersion: 6,
  }) === false,
  "promote gate false when live ERROR/BLOCKER issues exist",
);
const verifyEligibleBase = {
  canEdit: true,
  compositionReviewComplete: true,
  verifiedLines: 3,
  compositionLines: 3,
  openBlockers: 0,
  workflowRowVersion: 1,
  dossierReady: true,
  entryStatus: "NOT_STARTED",
  reviewStatus: "PENDING",
};
assert(
  canVerifyProductWorkflow({
    ...verifyEligibleBase,
    openBlockers: 1,
  }) === false,
  "product verify gated by blockers",
);
assert(
  canVerifyProductWorkflow({
    ...verifyEligibleBase,
    dossierReady: false,
  }) === false,
  "product verify unavailable when dossier_ready is false despite complete composition",
);
assert(
  canVerifyProductWorkflow(verifyEligibleBase) === true,
  "product verify eligible when dossier is ready, composition complete, entry not started, and review pending",
);
assert(
  canVerifyProductWorkflow({
    ...verifyEligibleBase,
    reviewStatus: "VERIFIED",
  }) === false,
  "product verify unavailable after overall review_status VERIFIED even if READY is false",
);
assert(
  canVerifyProductWorkflow({
    ...verifyEligibleBase,
    reviewStatus: "VERIFIED",
  }) === false,
  "product verify unavailable after overall review_status VERIFIED even if READY is true",
);
assert(
  canVerifyProductWorkflow({
    ...verifyEligibleBase,
    entryStatus: "IN_PROGRESS",
  }) === false,
  "product verify unavailable after portal entry has started",
);
assert(
  /dossier|Product Details|Approved Product Copy/i.test(
    verifyProductUnavailableReason({
      ...verifyEligibleBase,
      dossierReady: false,
    }),
  ),
  "unavailable reason names incomplete dossier when dossier_ready is false",
);
assert(
  /already internally verified/i.test(
    verifyProductUnavailableReason({
      ...verifyEligibleBase,
      reviewStatus: "VERIFIED",
    }),
  ),
  "unavailable reason names already internally verified",
);
assert(
  /portal entry/i.test(
    verifyProductUnavailableReason({
      ...verifyEligibleBase,
      entryStatus: "IN_PROGRESS",
    }),
  ),
  "unavailable reason names portal entry already started",
);

assert(classifyRpcError({ code: "42501", message: "Nope" }).kind === ERROR_KIND.AUTHORIZATION, "auth error class");
assert(classifyRpcError({ code: "40001", message: "Review row changed" }).kind === ERROR_KIND.STALE, "stale error class");
assert(
  classifyRpcError({ message: "Open ERROR/BLOCKER reconciliation issue prevents formulation promotion" }).kind ===
    ERROR_KIND.BLOCKER,
  "blocker error class",
);
assert(
  classifyRpcError({ message: "All four portal dropdown selections are required before line verification" }).kind ===
    ERROR_KIND.VALIDATION,
  "validation error class",
);
assert(classifyRpcError({ message: "Failed to fetch" }).kind === ERROR_KIND.NETWORK, "network error class");
assert(
  !/could not choose a best candidate function/i.test(
    classifyRpcError({
      message: "Could not choose a best candidate function between: public.rpc_eaushadhi_save_line_review",
    }).userMessage,
  ),
  "raw postgres ambiguity is not shown as the user message",
);
assert(
  classifyRpcError({
    message: "Could not choose a best candidate function between: public.rpc_eaushadhi_save_line_review",
  }).userMessage.includes("server could not complete"),
  "raw database errors map to a generic server message",
);

assert(formatRawQuantityDisplay("100 mg", "mg") === "100 mg", "quantity already includes unit");
assert(formatRawQuantityDisplay("1.07 g", "g") === "1.07 g", "decimal quantity already includes unit");
assert(formatRawQuantityDisplay("100", "mg") === "100 mg", "numeric quantity plus separate unit");
assert(formatRawQuantityDisplay("q.s.", null) === "q.s.", "quantity without unit");
assert(
  canSubmitSourceResolution({ confirmIdentity: false, confirmPartUsed: false }) === false,
  "source resolve requires an explicit confirmation",
);
assert(
  canSubmitSourceResolution({ confirmIdentity: true, confirmPartUsed: false }) === true,
  "identity confirmation is enough",
);
assert(
  lineHasResolvableSourceIssue(
    [{ source_composition_line_id: 20, issue_code: "SOURCE_SCIENTIFIC_IDENTITY_MISSING", status: "OPEN" }],
    20,
  ) === true,
  "scientific identity missing is resolvable",
);
assert(
  lineHasResolvableSourceIssue(
    [{ source_composition_line_id: 20, issue_code: "PORTAL_OPTION_MISSING", status: "OPEN" }],
    20,
  ) === false,
  "unrelated issue codes do not show source resolve",
);

assert(parseOptionalNumericQuantity("q.s.") == null, "no numeric parsing for q.s.");
assert(parseOptionalNumericQuantity("200") === 200, "bare numeric quantity parses");
assert(parseOptionalNumericQuantity("200 mg") == null, "quantity-with-unit is not parsed as numeric");
assert(isNonstandardQuantityText("q.s.") === true, "q.s. is nonstandard quantity text");
assert(isNonstandardQuantityText("up to 100%") === true, "licensed range text is nonstandard");
assert(proposeQuantityText(200, "mg") === "200 mg", "simple numeric plus unit proposes display text");
assert(
  shouldSyncQuantityText({
    quantityText: "",
    numericValue: 200,
    unitText: "mg",
  }) === true,
  "blank quantity text may sync from numeric and unit",
);
assert(
  shouldSyncQuantityText({
    quantityText: "q.s.",
    numericValue: 200,
    unitText: "mg",
  }) === false,
  "q.s. quantity text is not overwritten",
);
assert(
  syncWorkingSourceQuantityDraft(
    { raw_quantity_text: "100 mg", raw_quantity_value: 200, raw_unit_text: "mg", lastAutoQuantityText: "100 mg" },
    "raw_quantity_value",
  ).raw_quantity_text === "200 mg",
  "previously auto-derived quantity text updates with numeric edits",
);
assert(
  workingSourceChanges(
    { raw_ingredient_name: "X", raw_scientific_name: "A", raw_part_used: "Seed", raw_quantity_text: "100 mg", raw_quantity_value: 100, raw_unit_text: "mg" },
    { raw_ingredient_name: "Y", raw_scientific_name: "A", raw_part_used: "Seed", raw_quantity_text: "200 mg", raw_quantity_value: 200, raw_unit_text: "mg" },
  ).map((item) => item.key).join(",") === "raw_ingredient_name,quantity",
  "preview reports only changed working-source fields",
);
assert(
  canCorrectWorkingSourceLine({ reviewStatus: "VERIFIED", approvedFormulationPresent: false }) === false,
  "verified lines are not directly correctable",
);
assert(
  canSubmitWorkingSourceCorrection({
    ingredientName: "Jatikka",
    correctionReason: "Wrong quantity in working source",
    numericQuantity: 200,
    hasChanges: true,
  }) === true,
  "source correction requires ingredient, reason, and a change",
);
assert(
  canSubmitWorkingSourceCorrection({
    ingredientName: "Jatikka",
    correctionReason: "Wrong quantity",
    hasChanges: false,
  }) === false,
  "source correction is blocked when nothing changed",
);

assert(AUTOSAVE_DEBOUNCE_MS >= 700 && AUTOSAVE_DEBOUNCE_MS <= 1000, "autosave debounce is 700-1000ms");
assert(isVerifiedStatus("VERIFIED") === true, "verified status helper");
assert(canEditReviewedSection("VERIFIED") === false, "verified rows are not editable");
assert(
  canReopenReviewedSection({ reviewStatus: "VERIFIED", canEdit: true }) === true,
  "reopen is available on verified rows",
);
assert(
  canReopenReviewedSection({ reviewStatus: "IN_REVIEW", canEdit: true }) === false,
  "reopen is not used for in-review rows",
);

const reopenReady = preEntryReopenAvailability({
  reviewStatus: "VERIFIED",
  canEdit: true,
  entryStatus: "NOT_STARTED",
});
assert(reopenReady.visible === true && reopenReady.enabled === true && reopenReady.reason == null, "explicit NOT_STARTED permits pre-entry reopen");
assert(
  preEntryReopenAvailability({ reviewStatus: "VERIFIED", canEdit: true, entryStatus: " not_started " }).enabled === true,
  "explicit normalized NOT_STARTED permits pre-entry reopen",
);
for (const entryStatus of ["PORTAL_VERIFIED", "IN_PROGRESS", "ENTERED", "SUBMITTED", "OTHER"]) {
  const result = preEntryReopenAvailability({ reviewStatus: "VERIFIED", canEdit: true, entryStatus });
  assert(result.visible === true && result.enabled === false, `${entryStatus} disables pre-entry reopen`);
  assert(result.reason === PRE_ENTRY_REOPEN_STARTED_REASON, `${entryStatus} uses post-entry reason`);
}
for (const entryStatus of [null, undefined, "", "   "]) {
  const result = preEntryReopenAvailability({ reviewStatus: "VERIFIED", canEdit: true, entryStatus });
  assert(result.visible === true && result.enabled === false, "missing entry status fails closed");
  assert(result.reason === PRE_ENTRY_REOPEN_STATUS_UNAVAILABLE_REASON, "missing entry status has accurate reason");
}
assert(
  preEntryReopenAvailability({ reviewStatus: "IN_REVIEW", canEdit: true, entryStatus: "NOT_STARTED" }).visible === false,
  "non-verified review does not expose reopen",
);
assert(
  preEntryReopenAvailability({ reviewStatus: "VERIFIED", canEdit: false, entryStatus: "NOT_STARTED" }).enabled === false,
  "view-only user cannot reopen",
);

assert(POST_ENTRY_COMPOSITION_RECONCILIATION_V1_PRODUCT_ID === 262, "post-entry reconciliation is explicitly Product 262 only");
for (const entryStatus of ["IN_PROGRESS", "ENTERED", "PORTAL_VERIFIED"]) {
  const result = postEntryIngredientFormReconcileAvailability({
    productId: 262, reviewStatus: "VERIFIED", canEdit: true, entryStatus,
    lineRowVersion: 4, workflowRowVersion: 8,
  });
  assert(result.visible === true && result.enabled === true, `${entryStatus} permits eligible post-entry reconciliation`);
}
for (const entryStatus of ["NOT_STARTED", "SUBMITTED", "UNKNOWN", "", null, undefined]) {
  const result = postEntryIngredientFormReconcileAvailability({
    productId: 262, reviewStatus: "VERIFIED", canEdit: true, entryStatus,
    lineRowVersion: 4, workflowRowVersion: 8,
  });
  assert(result.visible === false && result.enabled === false, `${String(entryStatus)} fails closed for post-entry reconciliation`);
}
for (const override of [
  { productId: 261 }, { reviewStatus: "IN_REVIEW" }, { canEdit: false },
  { lineRowVersion: null }, { lineRowVersion: 0 },
  { workflowRowVersion: null }, { workflowRowVersion: 0 },
]) {
  const result = postEntryIngredientFormReconcileAvailability({
    productId: 262, reviewStatus: "VERIFIED", canEdit: true,
    entryStatus: "PORTAL_VERIFIED", lineRowVersion: 4, workflowRowVersion: 8,
    ...override,
  });
  assert(result.enabled === false, `post-entry reconciliation rejects ${JSON.stringify(override)}`);
}

const ingredientFormOptions = [
  { portal_option_id: 64, external_id: "60", label: "LIQUID KWATH", domain_code: "INGREDIENT_FORM", is_active: true },
  { portal_option_id: 65, external_id: "61", label: "OIL", domain_code: "INGREDIENT_FORM", is_active: false },
  { portal_option_id: 66, external_id: "62", label: "WRONG DOMAIN", domain_code: "PART_USED", is_active: true },
  { portal_option_id: 67, external_id: "", label: "BLANK EXTERNAL", domain_code: "INGREDIENT_FORM", is_active: true },
  { portal_option_id: 68, external_id: "-1", label: "UNUSABLE", domain_code: "INGREDIENT_FORM", is_active: true },
  { portal_option_id: 69, external_id: "65", label: "-", domain_code: "INGREDIENT_FORM", is_active: true },
];
assert(isEligibleIngredientFormReconcileOption(ingredientFormOptions[0]) === true, "active governed Ingredient Form option is eligible");
for (const option of ingredientFormOptions.slice(1)) {
  assert(isEligibleIngredientFormReconcileOption(option) === false, `unusable Ingredient Form option ${option.portal_option_id} is excluded`);
}
assert(eligibleIngredientFormReconcileOptions(ingredientFormOptions).length === 1, "Ingredient Form reconciliation catalog is narrowly filtered");
const reconciliationAvailability = postEntryIngredientFormReconcileAvailability({
  productId: 262, reviewStatus: "VERIFIED", canEdit: true,
  entryStatus: "PORTAL_VERIFIED", lineRowVersion: 4, workflowRowVersion: 8,
});
assert(canSubmitPostEntryIngredientFormReconcile({ availability: reconciliationAvailability, currentIngredientFormOptionId: 20, targetIngredientFormOptionId: 20, reason: "Reason" }) === false, "no-op Ingredient Form reconciliation cannot submit");
assert(canSubmitPostEntryIngredientFormReconcile({ availability: reconciliationAvailability, currentIngredientFormOptionId: 20, targetIngredientFormOptionId: -1, reason: "Reason" }) === false, "invalid Ingredient Form target cannot submit");
assert(canSubmitPostEntryIngredientFormReconcile({ availability: reconciliationAvailability, currentIngredientFormOptionId: 20, targetIngredientFormOptionId: 64, reason: " " }) === false, "blank reconciliation reason cannot submit");
assert(canSubmitPostEntryIngredientFormReconcile({ availability: reconciliationAvailability, currentIngredientFormOptionId: 20, targetIngredientFormOptionId: 64, reason: "Governed correction" }) === true, "changed governed target with reason can submit");

const completeDraft = {
  ingredientTypeOptionId: 1,
  ingredientFormOptionId: 2,
  partUsedOptionId: 3,
  measurementOptionId: 4,
};
const verifySummary = summarizeVerifyReviewedLines(
  [
    { source_composition_line_id: 1, review_status: "IN_REVIEW", raw_reference_text: "Licensed book, p. 1" },
    { source_composition_line_id: 2, review_status: "PENDING" },
    { source_composition_line_id: 3, review_status: "IN_REVIEW" },
    { source_composition_line_id: 4, review_status: "IN_REVIEW", raw_reference_text: "Licensed book, p. 1" },
    { source_composition_line_id: 5, review_status: "VERIFIED" },
  ],
  new Map([
    ["1", completeDraft],
    ["3", completeDraft],
    ["4", { ingredientTypeOptionId: 1 }],
  ]),
  [{ source_composition_line_id: 3, severity: "ERROR", status: "OPEN" }],
);
assert(verifySummary.eligible.join(",") === "1", "only complete in-review lines are eligible");
assert(verifySummary.pending === 1, "PENDING excluded from verify reviewed");
assert(verifySummary.blocking === 1, "ERROR/BLOCKER excluded from verify reviewed");
assert(verifySummary.incomplete === 1, "incomplete mapping excluded from verify reviewed");
assert(verifyReviewedConfirmLabel(0) === "No lines eligible", "zero eligible uses non-actionable confirm label");
assert(
  verifyReviewedEmptyGuidance(0).includes("No ingredient lines are eligible yet"),
  "zero eligible shows pending-line guidance",
);
// WP-07 UX-2 (four-eyes): the bulk action is worded "Approve"; the count is still kept.
assert(verifyReviewedConfirmLabel(2) === "Approve 2 reviewed lines", "positive eligible keeps count in confirm label");

const completeDetails = {
  permissionPurposeTermId: 9,
  compositionTitle: "Asvagandhadi Lehyam",
  diseasesConditions: "General debility",
  containsBhang: false,
  containsOpium: false,
  containsOtherNarcotic: false,
  containsScheduleE1: false,
  containsSelfGeneratedAlcohol: false,
};
assert(canVerifyProductDetails(completeDetails) === true, "complete product details can verify");
assert(
  canVerifyProductDetails({
    ...completeDetails,
    permissionPurposeTermId: null,
    diseasesConditions: "",
    containsBhang: null,
    containsOpium: null,
    containsOtherNarcotic: null,
    containsScheduleE1: null,
    containsSelfGeneratedAlcohol: null,
  }) === false,
  "incomplete product details cannot verify",
);
assert(
  productDetailsVerifyPendingCopy({
    ...completeDetails,
    permissionPurposeTermId: null,
    diseasesConditions: "",
    containsBhang: null,
    containsOpium: null,
    containsOtherNarcotic: null,
    containsScheduleE1: null,
    containsSelfGeneratedAlcohol: null,
  }) ===
    "Verification pending: Permission Purpose, Diseases / Conditions and Restricted-ingredient declaration requires review.",
  "product details helper lists missing required inputs",
);
assert(
  combinedRestrictedDeclarationState(completeDetails) === "no",
  "all false restricted declarations are combined No",
);
assert(
  combinedRestrictedDeclarationState({ ...completeDetails, containsOpium: true }) === "yes",
  "any true restricted declaration is combined Yes",
);
assert(
  combinedRestrictedDeclarationState({
    containsBhang: null,
    containsOpium: false,
    containsOtherNarcotic: false,
    containsScheduleE1: false,
    containsSelfGeneratedAlcohol: false,
  }) === "unreviewed",
  "null remaining declarations stay unreviewed",
);
assert(
  applyCombinedRestrictedDeclaration({ containsBhang: true }, true).containsBhang === true,
  "generic Yes does not invent a restricted-ingredient reason",
);
assert(
  applyCombinedRestrictedDeclaration({ containsBhang: null }, false).containsBhang === false &&
    applyCombinedRestrictedDeclaration({ containsOpium: true }, false).containsOpium === false,
  "combined No sets all underlying declarations to false",
);

const vocabTwo = [{ label: "Rasayana" }, { label: "Balya" }];
assert(
  composeActionsDraft(vocabTwo, toggleVocabActionDraft(["Rasayana"], "Balya", true)).join(",") ===
    "Rasayana,Balya",
  "multiple vocabulary actions can be selected together",
);

assert(
  canVerifyCompositionLine({
    draft: completeDraft,
    issues: [],
    lineId: 1,
    reviewStatus: "IN_REVIEW",
  }) === true,
  "completed mapping is eligible to verify",
);
assert(
  canVerifyCompositionLine({
    draft: lineDraftFromRow({
      source_composition_line_id: 8,
      suggested_ingredient_type_option_id: 1,
      suggested_ingredient_form_option_id: 2,
      suggested_part_used_option_id: 3,
      suggested_measurement_option_id: 4,
    }),
    issues: [],
    lineId: 8,
    reviewStatus: "IN_REVIEW",
  }) === true,
  "default suggestions remain eligible for explicit verify",
);
assert(
  canVerifyCompositionLine({
    draft: { ingredientTypeOptionId: 1 },
    issues: [],
    lineId: 9,
    reviewStatus: "IN_REVIEW",
  }) === false,
  "incomplete mapping is not eligible",
);
assert(
  canVerifyCompositionLine({
    draft: completeDraft,
    issues: [{ source_composition_line_id: 10, severity: "ERROR", status: "OPEN" }],
    lineId: 10,
    reviewStatus: "IN_REVIEW",
  }) === false,
  "open ERROR excludes line verify",
);
assert(
  canVerifyCompositionLine({
    draft: completeDraft,
    issues: [{ source_composition_line_id: 11, severity: "BLOCKER", status: "OPEN" }],
    lineId: 11,
    reviewStatus: "IN_REVIEW",
  }) === false,
  "open BLOCKER excludes line verify",
);
assert(
  canVerifyCompositionLine({
    draft: completeDraft,
    issues: [],
    lineId: 12,
    reviewStatus: "IN_REVIEW",
    saveStatus: "failed",
  }) === false,
  "failed autosave excludes line verify",
);
assert(canVerifyActionSet({ actions: ["Rasayana"], reviewStatus: "IN_REVIEW" }) === true, "valid action set can verify");
assert(canVerifyActionSet({ actions: [], reviewStatus: "IN_REVIEW" }) === false, "empty action set cannot verify");
assert(
  canVerifyActionSet({ actions: ["Rasayana", ""], reviewStatus: "IN_REVIEW" }) === false,
  "blank action wording cannot verify",
);
assert(
  canVerifyActionSet({ actions: ["Rasayana"], reviewStatus: "VERIFIED" }) === false,
  "verified action set cannot verify again",
);
assert(
  canVerifyActionSet({ actions: ["Rasayana"], reviewStatus: "IN_REVIEW", saveStatus: "stale" }) === false,
  "stale action autosave cannot verify",
);
assert(
  validateEvidenceFile({ type: "application/pdf", size: 1024 }).ok === true,
  "pdf evidence file is accepted",
);
assert(
  validateEvidenceFile({ type: "application/pdf", size: 21 * 1024 * 1024 }).ok === false,
  "oversize evidence file is rejected",
);
assert(
  validateEvidenceFile({ type: "text/plain", size: 10 }).ok === false,
  "disallowed evidence mime is rejected",
);

const expectedPdf = "EAUSHADHI_P0262_KARPOORADI_THAILAM_APPROVED_PRODUCT_COPY_V01.pdf";
assert(DOCUMENT_PURPOSE.APPROVED_PRODUCT_COPY === "APPROVED_PRODUCT_COPY", "document purpose is Approved Product Copy");
assert(evidenceFileExtension({ name: "label.PDF" }) === "pdf", "pdf extension is lowercased");
assert(evidenceFileExtension({ name: "label.jpg" }) === "jpg", "jpg extension is preserved");
assert(evidenceFileExtension({ name: "label.jpeg" }) === "jpeg", "jpeg extension is distinct from jpg");
assert(evidenceFileExtension({ name: "label.png" }) === "png", "png extension is preserved");
assert(evidenceFileExtension({ name: "label.JPG" }) === "jpg", "jpg extension is lowercased");
assert(evidenceFileExtension({ name: "label" }) === "", "missing suffix is unsupported");
assert(evidenceFileExtension({ name: "label.gif" }) === "", "unsupported suffix is rejected");
assert(evidenceFileTypeMatchesExtension({ name: "label.pdf", type: "application/pdf" }) === true, "pdf MIME matches pdf suffix");
assert(evidenceFileTypeMatchesExtension({ name: "label.png", type: "image/png" }) === true, "png MIME matches png suffix");
assert(evidenceFileTypeMatchesExtension({ name: "label.jpg", type: "image/jpeg" }) === true, "jpeg MIME matches jpg suffix");
assert(evidenceFileTypeMatchesExtension({ name: "label.jpeg", type: "image/jpeg" }) === true, "jpeg MIME matches jpeg suffix");
assert(evidenceFileTypeMatchesExtension({ name: "label.jpg", type: "application/pdf" }) === false, "pdf MIME does not match jpg suffix");
assert(evidenceFileTypeMatchesExtension({ name: "label.png", type: "image/jpeg" }) === false, "jpeg MIME does not match png suffix");
assert(evidenceFileTypeMatchesExtension({ name: "label.jpg", type: "image/png" }) === false, "png MIME does not match jpg suffix");
assert(evidenceFileTypeMatchesExtension({ name: "label.jpeg", type: "image/png" }) === false, "png MIME does not match jpeg suffix");
assert(evidenceFileTypeMatchesExtension({ name: "label.pdf", type: "image/jpeg" }) === false, "jpeg MIME does not match pdf suffix");
assert(evidenceFileTypeMatchesExtension({ name: "label.pdf", type: "" }) === false, "missing MIME is incoherent");
assert(evidenceFileTypeMatchesExtension({ name: "label", type: "application/pdf" }) === false, "missing extension is incoherent");
assert(evidenceFileNameMatchesExpected(expectedPdf, expectedPdf) === true, "exact filename match is accepted");
assert(evidenceFileNameMatchesExpected(expectedPdf.toUpperCase(), expectedPdf) === false, "case mismatch is rejected");
assert(
  evidenceFileNameMatchesExpected(expectedPdf.replace("V01", "V1"), expectedPdf) === false,
  "one-character mismatch is rejected",
);
assert(evidenceFileNameMatchesExpected(` ${expectedPdf}`, expectedPdf) === false, "whitespace mismatch is rejected");
assert(
  evidenceFileNameMatchesExpected(expectedPdf.replace(".pdf", " (1).pdf"), expectedPdf) === false,
  "copy-suffix mismatch is rejected",
);

const matchContract = {
  expected_file_name: expectedPdf,
  expected_storage_path: "approved-product-copy/262/EAUSHADHI_P0262_KARPOORADI_THAILAM_APPROVED_PRODUCT_COPY_V01.pdf",
};
const matchFile = { name: expectedPdf, type: "application/pdf", size: 1024 };
assert(governedCopyUploadReady({ file: matchFile, contract: matchContract }) === true, "matching filename can upload");
assert(
  governedCopyUploadReady({
    file: { ...matchFile, name: "wrong.pdf" },
    contract: matchContract,
  }) === false,
  "filename mismatch cannot upload",
);
assert(governedCopyUploadReady({ file: matchFile, contract: null }) === false, "missing contract cannot upload");
assert(
  governedCopyUploadReady({
    file: matchFile,
    contract: { expected_file_name: expectedPdf, expected_storage_path: "" },
  }) === false,
  "contract without storage path cannot upload",
);
assert(
  governedCopyUploadReady({
    file: { name: expectedPdf, type: "text/plain", size: 10 },
    contract: matchContract,
  }) === false,
  "MIME validation still blocks governed upload",
);
assert(
  governedCopyUploadReady({
    file: {
      name: expectedPdf.replace(".pdf", ".png"),
      type: "image/jpeg",
      size: 1024,
    },
    contract: {
      expected_file_name: expectedPdf.replace(".pdf", ".png"),
      expected_storage_path: "approved-product-copy/262/EAUSHADHI_P0262_KARPOORADI_THAILAM_APPROVED_PRODUCT_COPY_V01.png",
    },
  }) === false,
  "MIME/extension mismatch cannot upload even with expected filename",
);

assert(
  shouldApplyPromoteNotesDefault({
    formulationPromoted: false,
    promotionEligible: true,
    notes: "",
    origin: "unset",
  }) === true,
  "eligible blank notes receive the default",
);
assert(
  shouldApplyPromoteNotesDefault({
    formulationPromoted: false,
    promotionEligible: true,
    notes: "Custom notes",
    origin: "user",
  }) === false,
  "user custom notes are retained",
);
assert(
  shouldApplyPromoteNotesDefault({
    formulationPromoted: false,
    promotionEligible: true,
    notes: "",
    origin: "user",
  }) === false,
  "user-cleared notes remain blank",
);
assert(
  shouldApplyPromoteNotesDefault({
    formulationPromoted: true,
    promotionEligible: false,
    notes: "",
    origin: "unset",
  }) === false,
  "already promoted does not receive a default",
);
assert(
  CANONICAL_PROMOTE_NOTES ===
    "Promoted after complete e-Aushadhi Product Details and Composition review.",
  "canonical promotion notes omit pharmacological-action claim",
);

assert(
  shouldApplyVerifyNotesDefault({
    alreadyVerified: false,
    verificationEligible: true,
    notes: "",
    origin: "unset",
  }) === true,
  "eligible blank verification notes receive the default",
);
assert(
  shouldApplyVerifyNotesDefault({
    alreadyVerified: false,
    verificationEligible: true,
    notes: "Custom verification notes",
    origin: "user",
  }) === false,
  "user custom verification notes are retained",
);
assert(
  shouldApplyVerifyNotesDefault({
    alreadyVerified: false,
    verificationEligible: true,
    notes: "",
    origin: "user",
  }) === false,
  "user-cleared verification notes remain blank",
);
assert(
  shouldApplyVerifyNotesDefault({
    alreadyVerified: false,
    verificationEligible: true,
    notes: "",
    origin: "user",
  }) === false,
  "rerender does not regenerate verification notes after user clear",
);
assert(
  shouldApplyVerifyNotesDefault({
    alreadyVerified: false,
    verificationEligible: canVerifyProductWorkflow({
      ...verifyEligibleBase,
      dossierReady: false,
    }),
    notes: "",
    origin: "unset",
  }) === false,
  "canonical verify notes do not auto-fill when dossier_ready is false",
);
assert(
  shouldApplyVerifyNotesDefault({
    alreadyVerified: false,
    verificationEligible: canVerifyProductWorkflow(verifyEligibleBase),
    notes: "",
    origin: "unset",
  }) === true,
  "canonical verify notes auto-fill when dossier is ready and review is pending",
);
assert(
  shouldApplyVerifyNotesDefault({
    alreadyVerified: true,
    verificationEligible: false,
    notes: "",
    origin: "unset",
  }) === false,
  "already verified products do not receive a verification default",
);
assert(
  shouldApplyVerifyNotesDefault({
    alreadyVerified: true,
    verificationEligible: canVerifyProductWorkflow({
      ...verifyEligibleBase,
      reviewStatus: "VERIFIED",
    }),
    notes: "",
    origin: "unset",
  }) === false,
  "VERIFIED-but-not-READY products do not receive a verification default",
);
assert(
  CANONICAL_VERIFY_NOTES ===
    "Internally verified after completion of Product Details, Pharmacological Action, Composition, Approved Formulation and Approved Product Copy review.",
  "canonical internal verification notes list the completed review stages",
);

const karpooradiClassification = {
  product_id: 262,
  review_status: "PENDING",
  selected_subtype_mode: "UNRESOLVED",
  suggested_product_type_option_id: 120,
  suggested_product_type_label: "Ayurvedic Proprietary Medicine",
  selected_product_type_option_id: null,
  suggested_product_category_option_id: 278,
  suggested_product_category_label: "Taila (Oil)",
  selected_product_category_option_id: null,
  suggested_product_subtype_option_id: null,
  suggested_product_subtype_label: null,
  selected_product_subtype_option_id: null,
  review_notes: null,
  row_version: 1,
};
const classDraft = classificationDraftFromReview(karpooradiClassification);
// WP-07 UX-5 Goal 4: with a Product Type chosen, Approve/hint require the scoped
// Category and Sub Type option lists to be loaded. These are loaded lists, so the
// gap rules below are exercised as before.
const loadedScopedOptions = {
  categoryOptions: [{ portal_option_id: 278, label: "Taila (Oil)", fill_eligible: true }],
  subtypeOptions: [{ portal_option_id: 266, label: "Balya", fill_eligible: true }],
};
assert(classDraft.productTypeOptionId === "120", "Type suggestion seeds draft without Verify");
assert(classDraft.productCategoryOptionId === "278", "Category suggestion seeds draft without Verify");
assert(classDraft.productSubtypeOptionId == null, "Sub Type remains UNRESOLVED without invention");
assert(classDraft.subtypeMode === "UNRESOLVED", "draft subtype mode stays UNRESOLVED");
assert(classDraft.reviewStatus === "PENDING", "PENDING classification remains editable draft");
assert(
  canVerifyClassification(classDraft, { canEdit: true, saveStatus: "" }) === false,
  "UNRESOLVED cannot Verify",
);
assert(
  /not yet resolved/i.test(classificationVerifyPendingCopy(classDraft, loadedScopedOptions)),
  "UNRESOLVED verify copy names unresolved subtype",
);
assert(
  canVerifyClassification(
    { ...classDraft, productCategoryOptionId: null },
    { canEdit: true },
  ) === false,
  "missing Category cannot Verify",
);
assert(
  canVerifyClassification(
    { ...classDraft, subtypeMode: "OPTION", productSubtypeOptionId: null },
    { canEdit: true },
  ) === false,
  "missing Sub Type cannot Verify",
);
assert(
  canVerifyClassification(
    {
      ...classDraft,
      subtypeMode: "OPTION",
      productSubtypeOptionId: "266",
      reviewStatus: "IN_REVIEW",
    },
    { canEdit: true, saveStatus: "", ...loadedScopedOptions },
  ) === true,
  "valid OPTION classification can Verify in mocked contract test",
);
assert(
  canVerifyClassification(
    {
      ...classDraft,
      subtypeMode: "OPTION",
      productSubtypeOptionId: "266",
      reviewStatus: "VERIFIED",
    },
    { canEdit: true },
  ) === false,
  "VERIFIED locks verification",
);
assert(
  canEditReviewedSection("PENDING") === true && canEditReviewedSection("IN_REVIEW") === true,
  "PENDING / IN_REVIEW classification stays editable",
);
assert(canEditReviewedSection("VERIFIED") === false, "VERIFIED locks fields");
assert(
  neverMapInternalDosageToPortalSubtype("Kuzhambu") == null,
  "internal Kuzhambu never auto-maps",
);
assert(
  neverMapInternalDosageToPortalSubtype("Taila") == null,
  "internal dosage labels never auto-map to portal subtype",
);
const classOptions = [
  { portal_option_id: 266, label: "Balya", fill_eligible: true },
  { portal_option_id: 274, label: "-", fill_eligible: false },
  { portal_option_id: 999, label: "Hidden", fill_eligible: false },
  { portal_option_id: 1000, label: "Blank", fill_eligible: true },
];
assert(isFillEligibleClassificationOption(classOptions[0]) === true, "fill_eligible OPTION selectable");
assert(isFillEligibleClassificationOption(classOptions[1]) === false, '"-" excluded / disabled');
assert(isFillEligibleClassificationOption(classOptions[2]) === false, "fill_eligible=false excluded");
assert(isFillEligibleClassificationOption(classOptions[3]) === false, "BLANK label not selectable");
assert(
  selectableClassificationOptions(classOptions).map((o) => o.portal_option_id).join(",") === "266",
  "only fill-eligible non-dash options remain",
);
const cleared = clearIncompatibleClassificationChildren({
  productTypeOptionId: "120",
  productCategoryOptionId: "278",
  productSubtypeOptionId: "266",
  categoryOptions: [{ portal_option_id: 999, label: "Other", fill_eligible: true }],
  subtypeOptions: [{ portal_option_id: 888, label: "OtherSub", fill_eligible: true }],
});
assert(cleared.productCategoryOptionId == null, "incompatible Category cleared");
assert(cleared.productSubtypeOptionId == null, "incompatible Sub Type cleared");
assert(cleared.subtypeMode === "UNRESOLVED", "cleared subtype returns UNRESOLVED");
assert(
  resolveClassificationSubtypeMode({
    subtypeMode: "BLANK",
    preserveBlank: true,
  }) === "BLANK",
  "server BLANK can be preserved until operator edit",
);
assert(
  resolveClassificationSubtypeMode({
    subtypeMode: "BLANK",
    preserveBlank: false,
  }) === "UNRESOLVED",
  "editable BLANK recovers to UNRESOLVED without trapping",
);
assert(
  resolveClassificationSubtypeMode({
    subtypeMode: "BLANK",
    productSubtypeOptionId: "266",
    preserveBlank: false,
  }) === "OPTION",
  "operator can move BLANK -> OPTION using genuine fill-eligible subtype",
);
assert(
  canVerifyClassification(
    { ...classDraft, subtypeMode: "BLANK" },
    { canEdit: true },
  ) === false,
  "BLANK cannot Verify",
);
const validClassDraft = {
  ...classDraft,
  subtypeMode: "OPTION",
  productSubtypeOptionId: "266",
  reviewStatus: "IN_REVIEW",
};
assert(
  canVerifyClassification(validClassDraft, { canEdit: true, saveStatus: "saving" }) === false,
  "classification autosave saving disables Verify",
);
assert(
  canVerifyClassification(validClassDraft, { canEdit: true, saveStatus: "saved", ...loadedScopedOptions }) === true,
  "after successful save status becomes saved, valid classification Verify becomes enabled",
);
assert(
  canVerifyClassification(validClassDraft, { canEdit: true, saveStatus: "failed" }) === false,
  "failed autosave disables Verify",
);
assert(
  canVerifyClassification(validClassDraft, { canEdit: true, saveStatus: "stale" }) === false,
  "stale autosave disables Verify",
);
assert(
  /Saving classification/.test(
    classificationVerifyPendingCopy(validClassDraft, { saveStatus: "saving" }),
  ),
  "saving status shows classification verify guidance",
);
const blankRow = {
  product_id: 1,
  review_status: "IN_REVIEW",
  selected_subtype_mode: "BLANK",
  suggested_product_type_option_id: 120,
  selected_product_type_option_id: 120,
  suggested_product_category_option_id: 278,
  selected_product_category_option_id: 278,
  suggested_product_subtype_option_id: null,
  selected_product_subtype_option_id: null,
  row_version: 2,
};
const blankDraft = classificationDraftFromReview(blankRow);
assert(blankDraft.subtypeMode === "BLANK", "server BLANK draft mirrors BLANK until recovery");
assert(blankDraft.productTypeOptionId === "120", "editable BLANK keeps Product Type draft");
assert(blankDraft.productCategoryOptionId === "278", "editable BLANK keeps Category draft");
assert(
  neverMapInternalDosageToPortalSubtype("Kuzhambu") == null,
  "Kuzhambu remains non-derived",
);
const suggestions = classificationSuggestionCopy(karpooradiClassification);
assert(
  suggestions.productType === "Ayurvedic Proprietary Medicine",
  "Karpooradi type suggestion provenance visible",
);
assert(suggestions.productCategory === "Taila (Oil)", "Karpooradi category suggestion provenance visible");
assert(
  /not yet resolved/i.test(suggestions.productSubtype),
  "Karpooradi subtype shows no suggestion / not yet resolved",
);
assert(
  /Kuzhambu/.test(CLASSIFICATION_SUBTYPE_INDEPENDENCE_NOTE),
  "independence note states Kuzhambu is not reused",
);
assert(
  classificationDirty(
    { ...classDraft, reviewNotes: "note" },
    classDraft,
  ) === true,
  "notes edits mark classification dirty for serialized autosave",
);
assert(
  canReopenReviewedSection({ reviewStatus: "VERIFIED", canEdit: true }) === true,
  "Reopen requires verified section then reason in UI/RPC",
);

if (failed) {
  console.error(`\n${failed} helper smoke assertion(s) failed`);
  process.exit(1);
}
console.log("\neaushadhi-review-helpers-smoke: all assertions passed");
